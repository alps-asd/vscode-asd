import * as path from 'path';
import * as vscode from 'vscode';

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<alps version="1.0"
      xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
      xsi:noNamespaceSchemaLocation="https://alps-io.github.io/schemas/alps.xsd">
  <title></title>

</alps>
`;
const JSON_PROFILE = `{
  "$schema": "https://alps-io.github.io/schemas/alps.json",
  "alps": {
    "title": "",
    "descriptor": [
    ]
  }
}
`;

export async function createAlpsFile(): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0];
    const target = await vscode.window.showSaveDialog({
        defaultUri: folder && vscode.Uri.file(path.join(folder.uri.fsPath, 'alps.xml')),
        filters: { 'ALPS XML': ['xml'], 'ALPS JSON': ['json'] },
        saveLabel: 'Create ALPS File'
    });
    if (!target) {
        return;
    }
    const isJson = target.fsPath.endsWith('.json');
    const content = isJson ? JSON_PROFILE : XML;
    await vscode.workspace.fs.writeFile(target, Buffer.from(content, 'utf8'));
    const document = await vscode.workspace.openTextDocument(target);
    await vscode.languages.setTextDocumentLanguage(document, isJson ? 'alps-json' : 'alps-xml');
    const editor = await vscode.window.showTextDocument(document);
    // Inside the empty title
    const cursor = document.positionAt(isJson ? content.indexOf('"title": "') + 10 : content.indexOf('</title>'));
    editor.selection = new vscode.Selection(cursor, cursor);
}
