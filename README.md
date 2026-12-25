# Application State Diagram for VS Code

Write [ALPS](http://alps.io/) profiles in Visual Studio Code with a live application state diagram, powered by [app-state-diagram](https://github.com/alps-asd/app-state-diagram) (asd) 2.x. XML and JSON are both supported, and nothing else has to be installed.

## Features

- **Preview:** The asd page beside your profile: state diagram, descriptor table, tag filter, ID/title labels and 3D view. Click a state or transition to jump to its definition in the editor. The diagram is redrawn each time the file is saved, keeping your scroll position and selections.
- **Validation:** The errors, warnings and suggestions of `asd --validate` as you type, at the attribute they are about and linked to their [explanation](https://github.com/alps-asd/app-state-diagram/blob/2.x/docs/issues.md)
- **Export:** HTML, SVG, Mermaid or DOT
- **Completion:** Elements, attributes and keys, descriptor references, and schema.org terms for ids
- **Navigation:** Go to Definition, Find All References, hover and outline for descriptors

## Usage

1. Run **ALPS: Create New ALPS File** from the Command Palette, or open an existing profile.
2. Click the preview icon in the editor title area, or run **ALPS: Open ALPS Preview**.
3. Run **ALPS: Export State Diagram...** to save the diagram.

Files named `alps.xml`, `alps.json`, `*.alps.xml` and `*.alps.json` are recognized. For any other name, choose the language mode "ALPS XML" or "ALPS JSON".

| Setting | Description |
|---------|-------------|
| `alps.export.label` | Text on states and transitions in exported SVG and DOT: `id` (default) or `title` |

## Requirements

- Visual Studio Code 1.82 or higher
- Network access for the preview's styles, label switching and 3D view, which load libraries from CDNs

## Installation

https://marketplace.visualstudio.com/items?itemName=koriym.app-state-diagram

## Development

```bash
npm install
npm test
```

Press F5 in VS Code to try the extension.

---

# 日本語

[ALPS](http://alps.io/)プロファイルを、アプリケーション状態遷移図を見ながら編集できます。[app-state-diagram](https://github.com/alps-asd/app-state-diagram)(asd)2.xを内蔵しており、XMLとJSONの両方に対応しています。ほかのツールのインストールは不要です。

## 機能

- **プレビュー:** 状態遷移図、ディスクリプタ一覧、タグの絞り込み、ID/タイトル表示の切り替え、3D表示を備えたasdのページを横に表示します。状態や遷移をクリックすると、エディタの定義位置へ移動します。ファイルを保存するたびに、スクロール位置や選択を保ったまま更新されます。
- **検証:** `asd --validate`のエラー、警告、提案を、入力中に該当する属性の位置へ表示します。各項目から[解説](https://github.com/alps-asd/app-state-diagram/blob/2.x/docs/issues.md)を開けます。
- **書き出し:** HTML、SVG、Mermaid、DOT
- **補完:** 要素、属性、キー、ディスクリプタへの参照、idに使うschema.orgの用語
- **移動:** ディスクリプタの定義へ移動、参照の検索、ホバー、アウトライン

## 使用方法

1. コマンドパレットで **ALPS: Create New ALPS File** を実行するか、既存のプロファイルを開きます。
2. エディタ右上のプレビューアイコンをクリックするか、**ALPS: Open ALPS Preview** を実行します。
3. 図を保存するには **ALPS: Export State Diagram...** を実行します。

`alps.xml`、`alps.json`、`*.alps.xml`、`*.alps.json`は自動的に認識されます。ほかの名前のファイルでは、言語モードに「ALPS XML」または「ALPS JSON」を選択してください。

SVGとDOTに書き出すラベルは、設定`alps.export.label`で`id`(既定)と`title`から選べます。

## 要件

- Visual Studio Code 1.82以上
- プレビューのスタイル、ラベル切り替え、3D表示はCDNからライブラリを読み込むため、ネットワーク接続が必要です。
