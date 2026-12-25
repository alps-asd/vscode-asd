import * as path from 'path';
import * as vscode from 'vscode';
import { EXPORT_EXTENSIONS, ExportFormat, generate, LabelMode } from './asd';

const CHOICES: (vscode.QuickPickItem & { format: ExportFormat })[] = [
    { label: 'HTML', description: 'Diagram and documentation', format: 'html' },
    { label: 'SVG', description: 'Diagram', format: 'svg' },
    { label: 'Mermaid', description: 'classDiagram for Markdown', format: 'mermaid' },
    { label: 'DOT', description: 'Graphviz source', format: 'dot' }
];

export async function exportDiagram(document: vscode.TextDocument): Promise<void> {
    const choice = await vscode.window.showQuickPick(CHOICES, { placeHolder: 'Export the application state diagram as' });
    if (!choice) {
        return;
    }
    const extension = EXPORT_EXTENSIONS[choice.format];
    const { dir, name } = path.parse(document.uri.fsPath);
    const target = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(path.join(dir, `${name}.${extension}`)),
        filters: { [choice.label]: [extension] }
    });
    if (!target) {
        return;
    }
    const label = vscode.workspace.getConfiguration('alps', document.uri).get<LabelMode>('export.label', 'id');
    const output = await generate(document.getText(), dir, choice.format, label);
    await vscode.workspace.fs.writeFile(target, Buffer.from(output, 'utf8'));
    const open = await vscode.window.showInformationMessage(`Exported ${path.basename(target.fsPath)}`, 'Open');
    if (open) {
        await (choice.format === 'html' || choice.format === 'svg'
            ? vscode.env.openExternal(target)
            : vscode.window.showTextDocument(target));
    }
}
