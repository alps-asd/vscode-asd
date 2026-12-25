import {
    createConnection, ProposedFeatures, TextDocumentPositionParams, TextDocuments, TextDocumentSyncKind
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { complete } from './completion';
import { diagnose } from './diagnostics';
import { definition, hover, references, symbols } from './navigation';
import { formatOf, Profile, ProfileFormat, readProfile } from './profile';

const VALIDATION_DELAY_MS = 300;

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);
const profiles = new Map<string, { version: number; profile: Profile }>();
const timers = new Map<string, NodeJS.Timeout>();

connection.onInitialize(() => ({
    capabilities: {
        textDocumentSync: TextDocumentSyncKind.Incremental,
        completionProvider: { triggerCharacters: ['<', '/', ' ', '"', '\'', '#', '{', ','] },
        definitionProvider: true,
        referencesProvider: true,
        hoverProvider: true,
        documentSymbolProvider: true
    }
}));

function profileOf(document: TextDocument, format: ProfileFormat): Profile {
    const cached = profiles.get(document.uri);
    if (cached?.version === document.version) {
        return cached.profile;
    }
    const profile = readProfile(document.getText(), format);
    profiles.set(document.uri, { version: document.version, profile });
    return profile;
}

/** Runs a request on the document it names, if that is an ALPS profile. */
function onProfile<T>(uri: string, run: (document: TextDocument, profile: Profile, format: ProfileFormat) => T): T | null {
    const document = documents.get(uri);
    const format = document && formatOf(document.languageId);
    return document && format ? run(document, profileOf(document, format), format) : null;
}

function atPosition<T>(
    params: TextDocumentPositionParams,
    run: (document: TextDocument, profile: Profile, offset: number, format: ProfileFormat) => T
): T | null {
    return onProfile(params.textDocument.uri, (document, profile, format) =>
        run(document, profile, document.offsetAt(params.position), format));
}

documents.onDidChangeContent(({ document: { uri } }) => {
    clearTimeout(timers.get(uri));
    timers.set(uri, setTimeout(() => {
        timers.delete(uri);
        onProfile(uri, (document, profile, format) =>
            connection.sendDiagnostics({ uri, diagnostics: diagnose(document, format, profile) }));
    }, VALIDATION_DELAY_MS));
});

documents.onDidClose(({ document: { uri } }) => {
    clearTimeout(timers.get(uri));
    timers.delete(uri);
    profiles.delete(uri);
    connection.sendDiagnostics({ uri, diagnostics: [] });
});

connection.onCompletion(params => atPosition(params, (document, profile, offset, format) =>
    complete(document, format, profile, offset)));
connection.onDefinition(params => atPosition(params, definition));
connection.onReferences(params => atPosition(params, (document, profile, offset) =>
    references(document, profile, offset, params.context.includeDeclaration)));
connection.onHover(params => atPosition(params, (_document, profile, offset) => hover(profile, offset)));
connection.onDocumentSymbol(params => onProfile(params.textDocument.uri, (document, profile) =>
    symbols(document, profile.descriptors)));

documents.listen(connection);
connection.listen();
