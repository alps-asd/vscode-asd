import * as path from 'path';
import * as vscode from 'vscode';
import { generateHtml } from './asd';
import { PREVIEW_SCRIPT, RevealMessage } from './previewScript';
import { findDescriptor, formatOf, readProfile } from './profile';

/** The diagram of one profile, redrawn whenever its file changes. */
export class Preview {
    private static readonly open = new Map<string, Preview>();

    static async show(document: vscode.TextDocument): Promise<void> {
        const key = document.uri.toString();
        let preview = Preview.open.get(key);
        if (preview) {
            preview.panel.reveal(undefined, true);
        } else {
            preview = new Preview(document.uri);
            Preview.open.set(key, preview);
        }
        await preview.render(document.getText());
    }

    static disposeAll(): void {
        Preview.open.forEach(preview => preview.panel.dispose());
    }

    private readonly panel: vscode.WebviewPanel;
    private readonly directory: string;
    private latest = 0;

    private constructor(private readonly uri: vscode.Uri) {
        this.directory = path.dirname(uri.fsPath);
        this.panel = vscode.window.createWebviewPanel(
            'alpsRenderer',
            `ASD: ${path.basename(uri.fsPath)}`,
            { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
            {
                enableScripts: true,
                enableFindWidget: true,
                retainContextWhenHidden: true,
                localResourceRoots: [vscode.Uri.file(this.directory)]
            }
        );
        const watcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(vscode.Uri.file(this.directory), path.basename(uri.fsPath))
        );
        const reload = () => this.reload();
        watcher.onDidChange(reload);
        watcher.onDidCreate(reload);
        this.panel.webview.onDidReceiveMessage((message: RevealMessage) => {
            if (message.type === 'reveal') {
                this.reveal(message.id).then(undefined, error => vscode.window.showErrorMessage(`ALPS: ${messageOf(error)}`));
            }
        });
        this.panel.onDidDispose(() => {
            watcher.dispose();
            this.latest = -1;
            Preview.open.delete(uri.toString());
        });
    }

    /** Selects the definition of a descriptor in the editor. */
    private async reveal(id: string): Promise<void> {
        const document = await vscode.workspace.openTextDocument(this.uri);
        const text = document.getText();
        const format = formatOf(document.languageId) ?? (text.trimStart().startsWith('{') ? 'json' : 'xml');
        const span = findDescriptor(readProfile(text, format), id)?.values.id;
        if (!span) {
            vscode.window.setStatusBarMessage(`$(info) ${id} is not defined in ${path.basename(this.uri.fsPath)}`, 5000);
            return;
        }
        const tabs = vscode.window.tabGroups.all.find(group => group.tabs.some(tab =>
            tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === this.uri.toString()));
        await vscode.window.showTextDocument(document, {
            viewColumn: tabs?.viewColumn ?? vscode.ViewColumn.One,
            selection: new vscode.Range(document.positionAt(span.start), document.positionAt(span.end))
        });
    }

    private async reload(): Promise<void> {
        try {
            const bytes = await vscode.workspace.fs.readFile(this.uri);
            await this.render(Buffer.from(bytes).toString('utf8'));
        } catch (error) {
            // Often a half-finished edit: keep the last diagram, the editor marks the mistake
            vscode.window.setStatusBarMessage(`$(warning) ALPS preview not updated: ${messageOf(error)}`, 5000);
        }
    }

    private async render(content: string): Promise<void> {
        const turn = ++this.latest;
        const html = await generateHtml(content, this.directory);
        // A newer render has started, or the panel was closed
        if (turn === this.latest) {
            this.panel.webview.html = this.adapt(html);
        }
    }

    /** Lets the page load its libraries from CDNs and files next to the profile. */
    private adapt(html: string): string {
        const { webview } = this.panel;
        const source = webview.cspSource;
        const csp = [
            `default-src 'none'`,
            `img-src ${source} https: data: blob:`,
            `script-src ${source} https: blob: 'unsafe-inline' 'unsafe-eval'`,
            `style-src ${source} https: 'unsafe-inline'`,
            `font-src ${source} https: data:`,
            `connect-src ${source} https: data: blob:`,
            `worker-src blob:`
        ].join('; ');
        const base = webview.asWebviewUri(vscode.Uri.file(this.directory));
        // The page is always light; without this it takes the text color of a dark editor theme
        const style = '<style>html { color-scheme: light; } body { color: #24292f; }</style>';
        return html.replace(/<head[^>]*>/i, head =>
            `${head}<meta http-equiv="Content-Security-Policy" content="${csp}"><base href="${base}/">${style}<script>${PREVIEW_SCRIPT}</script>`);
    }
}

export function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
