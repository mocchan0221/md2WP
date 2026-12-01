# md2WP — WordPress Preview & Bundle Export (VSCode Extension)

WordPress 記事を **Markdown + YAML Frontmatter** で手元執筆し、**任意の WordPress サイトの CSS / HTML テンプレートを当てたリアルタイムプレビュー**と、**プリフライトチェック付き ZIP バンドル出力**を行う VSCode 拡張機能です。

## 主な機能

1. **テンプレートベースのリアルタイム Webview プレビュー** (`md2WP: Open HP Preview` / `Ctrl+Shift+W`)
   - 標準 Markdown + GFM（表・打ち消し線・タスクリスト・自動リンク）+ シンタックスハイライト（`highlight.js`）
   - WordPress Gutenberg 互換のブロッククラス・ラッパー（`wp-block-paragraph`, `wp-block-heading`, `wp-block-list`, `<figure class="wp-block-image">`, `<figure class="wp-block-table">`, `wp-block-quote`, `wp-block-code`）を自動付与
   - ワークスペースの `.md2wp/style.css` / `.md2wp/template.html` または任意パスの CSS / HTML テンプレートを即座に反映（保存時に自動リロード）
   - **Desktop / Tablet (768px) / Mobile (375px)** ビューポート切替・サイドバー表示切替・エディタからのスクロール同期
   - プレビュー上部バーでプリフライト結果（エラー・警告）をリアルタイム表示し、クリックで該当行へジャンプ
2. **プリフライトチェック** (`md2WP: Run Preflight Check`)
   - YAML Frontmatter の構文・必須項目・推奨項目の抜け漏れ検査
   - アイキャッチおよび本文内ローカル画像（Markdown 記法・参照リンク記法・HTML `<img>`）の存在チェック（コードブロック内は誤検出しない）
   - VSCode の「問題 (Problems)」パネルにも診断としてリアルタイム表示
3. **投稿用 ZIP バンドル出力** (`md2WP: Export Post Bundle ZIP`)
   - `meta.json` + `content.md` + `images/` の構成で 1 ファイルにアトミック出力
   - 本文内のローカル画像パスを自動で `./images/<filename>` に正規化（重複参照は 1 枚にまとめ、別フォルダの同名ファイルは自動リネーム）

## 出力される ZIP バンドル仕様

```text
<slug>.zip
├── meta.json        # Frontmatter から抽出した記事メタ情報
├── content.md       # ローカル画像パスを ./images/... に正規化した本文
└── images/
    ├── eyecatch.png # アイキャッチ画像
    └── workflow.png # 本文内で参照されたローカル画像のみ
```

### `meta.json` の例

```json
{
  "schemaVersion": "1.0",
  "title": "記事タイトル",
  "slug": "my-post-slug",
  "status": "pending",
  "categories": ["技術メモ"],
  "tags": ["WordPress", "Markdown"],
  "eyecatch": "./images/eyecatch.png",
  "author": "執筆者名",
  "date": "2026-12-01",
  "excerpt": "記事の抜粋",
  "images": ["./images/eyecatch.png", "./images/workflow.png"],
  "exportedAt": "2026-12-01T14:00:00.000Z",
  "sourceFile": "hello-md2wp.md"
}
```

## 対象 WordPress サイトのスタイル・テンプレートを適用する方法

以下の優先順位で自動的に読み込まれます：

1. **VSCode 設定**：`md2wp.theme.cssPaths`（複数指定可） / `md2wp.theme.templatePath`
2. **ワークスペース規定パス**：`.md2wp/style.css` / `.md2wp/template.html`
   - コマンドパレットから `md2WP: Initialize Workspace Theme (.md2wp)` を実行すると雛形を作成できます。
3. **内蔵デフォルトテーマ**：WordPress 記事風の汎用テーマ

### テンプレートで利用できる機能・プレースホルダー

- **`<body>` クラス指定**：テンプレート先頭に `<!-- md2wp-body-class: single single-post ... -->` と書くと、本番テーマと同じクラス群を `<body>` に自動付与できます。
- **値埋め込み**：`{{title}}`, `{{content}}`, `{{contentWithToc}}`, `{{toc}}`, `{{eyecatch}}`, `{{cocoonEyecatch}}`, `{{eyecatchUrl}}`, `{{categories}}`, `{{cocoonCategories}}`, `{{primaryCategory}}`, `{{tags}}`, `{{cocoonTags}}`, `{{author}}`, `{{date}}`, `{{dateDots}}`, `{{excerpt}}`, `{{slug}}`
- **条件ブロック**：`{{#eyecatch}}...{{/eyecatch}}`, `{{#categories}}...{{/categories}}`, `{{#tags}}...{{/tags}}`, `{{#author}}...{{/author}}`, `{{#date}}...{{/date}}`, `{{#dateDots}}...{{/dateDots}}`, `{{#toc}}...{{/toc}}`, `{{#excerpt}}...{{/excerpt}}`

## 開発・テスト・`.vsix` パッケージ作成

```bash
# 依存インストール
npm install

# 型チェック + テスト + 本番ビルド
npm run check

# 汎用版 .vsix パッケージ生成
npm run package
```

VSCode でこのフォルダを開き **`F5`** を押すと、機能検証サンプル記事 (`sample/hello-md2wp.md`) を開いた Extension Development Host が起動します。

## License

MIT License (see `LICENSE`).
