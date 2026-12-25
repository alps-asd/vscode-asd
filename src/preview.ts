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
    private drawn = false;
    private disposed = false;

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
                localResourceRoots: []
            }
        );
        const isProfile = (other: vscode.Uri) => other.toString() === uri.toString();
        // The name is compared, not used as the pattern: it may contain glob characters
        const watcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(vscode.Uri.file(this.directory), '*')
        );
        const onDisk = (changed: vscode.Uri) => {
            // An open document reports the change itself, once it has read the file
            if (isProfile(changed) && !vscode.workspace.textDocuments.some(document => isProfile(document.uri))) {
                this.update(vscode.workspace.openTextDocument(uri));
            }
        };
        const subscriptions = [
            watcher,
            watcher.onDidChange(onDisk),
            watcher.onDidCreate(onDisk),
            vscode.workspace.onDidSaveTextDocument(document => {
                if (isProfile(document.uri)) {
                    this.update(document);
                }
            }),
            vscode.workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
                // Changed, yet not dirty: read again from disk
                if (isProfile(document.uri) && !document.isDirty && contentChanges.length > 0) {
                    this.update(document);
                }
            })
        ];
        this.panel.webview.onDidReceiveMessage((message: RevealMessage) => {
            if (message.type === 'reveal') {
                this.reveal(message.id).then(undefined, error => vscode.window.showErrorMessage(`ALPS: ${messageOf(error)}`));
            }
        });
        this.panel.onDidDispose(() => {
            subscriptions.forEach(subscription => subscription.dispose());
            this.disposed = true;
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

    private async update(document: vscode.TextDocument | Thenable<vscode.TextDocument>): Promise<void> {
        try {
            await this.render((await document).getText());
        } catch (error) {
            if (this.disposed) {
                return;
            }
            // Often a half-finished edit: keep the last diagram, the editor marks the mistake
            vscode.window.setStatusBarMessage(`$(warning) ALPS preview not updated: ${messageOf(error)}`, 5000);
        }
    }

    private async render(content: string): Promise<void> {
        const turn = ++this.latest;
        // A newer render has started, or the panel was closed
        const outdated = () => this.disposed || turn !== this.latest;
        let html: string;
        let drawn = true;
        try {
            html = await generateHtml(content, this.directory);
        } catch (error) {
            if (outdated()) {
                return;
            }
            if (this.drawn) {
                throw error;
            }
            drawn = false;
            // Nothing drawn yet: say why, and wait for the next save
            const reason = messageOf(error).replace(/&/g, '&amp;').replace(/</g, '&lt;');
            html = `<html><head></head><body><h3>The diagram could not be drawn</h3><pre>${reason}</pre></body></html>`;
        }
        if (!outdated()) {
            this.drawn = drawn;
            this.panel.webview.html = this.adapt(html);
        }
    }

    /** Lets the page load its libraries from CDNs, but no local files: it refers to none. */
    private adapt(html: string): string {
        const csp = [
            `default-src 'none'`,
            `img-src https: data: blob:`,
            `script-src https: blob: 'unsafe-inline' 'unsafe-eval'`,
            `style-src https: 'unsafe-inline'`,
            `font-src https: data:`,
            `connect-src https: data: blob:`,
            `worker-src blob:`
        ].join('; ');
        // The page is always light; without this it takes the text color of a dark editor theme
        const style = '<style>html { color-scheme: light; } body { color: #24292f; }</style>';
        return html.replace(/<head[^>]*>/i, head =>
            `${head}<meta http-equiv="Content-Security-Policy" content="${csp}">${style}<script>${PREVIEW_SCRIPT}</script>`);
    }
}

export function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}
