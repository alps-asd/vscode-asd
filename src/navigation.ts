import { DocumentSymbol, Hover, Location, SymbolKind } from 'vscode-languageserver-types';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { DescriptorNode, flatten, localId, Profile, Span } from './profile';

const within = (span: Span | undefined, offset: number) => !!span && span.start <= offset && offset <= span.end;

/** The descriptor id under the cursor, in an id, href or rt. */
function idAt(profile: Profile, offset: number): string | undefined {
    for (const node of flatten(profile.descriptors)) {
        if (within(node.values.id, offset)) {
            return node.id;
        }
        if (within(node.values.href, offset)) {
            return localId(node.href);
        }
        if (within(node.values.rt, offset)) {
            return localId(node.rt);
        }
    }
    return undefined;
}

function find(profile: Profile, id: string | undefined): DescriptorNode | undefined {
    return id ? flatten(profile.descriptors).find(node => node.id === id) : undefined;
}

const range = (document: TextDocument, span: Span) => ({
    start: document.positionAt(span.start),
    end: document.positionAt(span.end)
});

export function definition(document: TextDocument, profile: Profile, offset: number): Location | null {
    const target = find(profile, idAt(profile, offset));
    return target ? { uri: document.uri, range: range(document, target.values.id) } : null;
}

export function references(
    document: TextDocument, profile: Profile, offset: number, includeDeclaration: boolean
): Location[] {
    const id = idAt(profile, offset);
    if (!id) {
        return [];
    }
    return flatten(profile.descriptors).flatMap(node => [
        ...(includeDeclaration && node.id === id ? [node.values.id] : []),
        ...(localId(node.href) === id ? [node.values.href] : []),
        ...(localId(node.rt) === id ? [node.values.rt] : [])
    ]).map(span => ({ uri: document.uri, range: range(document, span) }));
}

export function hover(profile: Profile, offset: number): Hover | null {
    const target = find(profile, idAt(profile, offset));
    if (!target) {
        return null;
    }
    const lines = [`${target.id} (${target.type})${target.rt ? ` → ${target.rt}` : ''}`];
    if (target.title) {
        lines.push(target.title);
    }
    return { contents: { kind: 'plaintext', value: lines.join('\n') } };
}

export function symbols(document: TextDocument, nodes: DescriptorNode[]): DocumentSymbol[] {
    return nodes.map(node => ({
        name: node.id || node.href || '(descriptor)',
        detail: node.title ?? '',
        kind: node.type === 'semantic' ? SymbolKind.Field : SymbolKind.Method,
        range: range(document, node.span),
        selectionRange: range(document, node.values.id ?? node.values.href ?? node.head),
        children: symbols(document, node.children)
    }));
}
