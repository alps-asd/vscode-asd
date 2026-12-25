import * as vscode from 'vscode';
import { LanguageClient, TransportKind } from 'vscode-languageclient/node';
import { createAlpsFile } from './createAlpsFile';
import { exportDiagram } from './exportDiagram';
import { messageOf, Preview } from './preview';

let client: LanguageClient | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
    const register = (command: string, run: (uri?: vscode.Uri) => Promise<void>) =>
        context.subscriptions.push(vscode.commands.registerCommand(command, async (uri?: vscode.Uri) => {
            try {
                await run(uri);
            } catch (error) {
                vscode.window.showErrorMessage(`ALPS: ${messageOf(error)}`);
            }
        }));
    register('extension.renderAsd', uri => withProfile(uri, document => Preview.show(document)));
    register('extension.exportAsd', uri => withProfile(uri, exportDiagram));
    register('extension.createAlpsFile', createAlpsFile);
    context.subscriptions.push({ dispose: () => Preview.disposeAll() });

    const module = context.asAbsolutePath('out/server.js');
    client = new LanguageClient(
        'alpsLanguageServer',
        'ALPS Language Server',
        {
            run: { module, transport: TransportKind.ipc },
            debug: { module, transport: TransportKind.ipc, options: { execArgv: ['--nolazy', '--inspect=6009'] } }
        },
        {
            documentSelector: ['alps-xml', 'alps-json'].flatMap(language => [
                { scheme: 'file', language },
                { scheme: 'untitled', language }
            ])
        }
    );
    await client.start();
}

async function withProfile(
    uri: vscode.Uri | undefined, run: (document: vscode.TextDocument) => Promise<void>
): Promise<void> {
    const document = uri
        ? await vscode.workspace.openTextDocument(uri)
        : vscode.window.activeTextEditor?.document;
    if (!document) {
        vscode.window.showInformationMessage('Open an ALPS profile first.');
        return;
    }
    await run(document);
}

export function deactivate(): Thenable<void> | undefined {
    return client?.stop();
}
