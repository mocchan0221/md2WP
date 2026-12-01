---
title: "md2WP 機能検証サンプル記事（Markdown → WordPress プレビュー＆ZIP出力）"
slug: "md2wp-feature-demo"
categories:
  - 技術メモ
  - WordPress
tags:
  - Markdown
  - VSCode拡張機能
  - 自動化
eyecatch: "./images/eyecatch.png"
author: "Sample Author"
date: "2026-12-01"
excerpt: "md2WP のプレビュー表示（GFM・コードハイライト・画像・引用・自動目次）およびプリフライトチェック・ZIP エクスポートをまとめて検証できるサンプル記事です。"
status: "pending"
---

この記事は **md2WP** 拡張機能の各種表示・検証・ZIP 出力機能をひと通り確認するためのサンプルです。

## 画像とキャプションの確認

本文中のローカル画像はプレビューで即時表示され、ZIP 出力時に `./images/` へ自動収集・パス正規化されます。

![ワークフロー図](./images/workflow.png "Markdown → プレビュー確認 → post_bundle.zip 出力")

### GFM タスクリストと装飾

**太字**、*斜体*、~~打ち消し線~~、インラインコード `meta.json`、および自動リンク https://wordpress.org/ に対応しています。

- [x] YAML Frontmatter で記事メタデータを記述
- [x] Desktop / Tablet / Mobile ビューポート切替でレスポンシブ確認
- [x] `.md2wp/style.css` / `.md2wp/template.html` で対象サイトの見た目を再現
- [ ] 右上の **Export ZIP** ボタンでバンドル出力を確認

## GFM テーブルの確認

| 出力ファイル | 役割 |
| --- | --- |
| `meta.json` | YAML Frontmatter から抽出した正規化済みメタデータ |
| `content.md` | 画像パスを `./images/<filename>` に統一した本文 Markdown |
| `images/` | アイキャッチおよび本文で実際に参照されているローカル画像のみ |

## シンタックスハイライトとコードブロック除外確認

```typescript
interface PostBundleMeta {
  schemaVersion: '1.0';
  title: string;
  slug: string;
  status: 'pending' | 'draft';
  categories: string[];
  tags: string[];
  eyecatch: string | null;
}

export function getPostsEndpoint(siteUrl: string): string {
  return `${siteUrl.replace(/\/$/, '')}/wp-json/wp/v2/posts`;
}
```

```markdown
<!-- コードブロック内の画像例示はプリフライトでエラーになりません -->
![ダミー画像](./images/does-not-exist.png)
```

> **引用ブロックの確認**：インラインコードに書いた `![ダミー](./images/not-found.png)` も画像参照としては無視されるため、解説記事でも誤検知されません。

## まとめ

1. コマンドパレットから `md2WP: Initialize Workspace Theme (.md2wp)` を実行すると、テーマの雛形を作成できます。
2. `.md2wp/style.css` と `.md2wp/template.html` に対象 WordPress サイトのスタイルを当てて保存すると、プレビューが即座に更新されます。
3. 書き上がったら **Export ZIP** で `meta.json` / `content.md` / `images/` の一式を出力できます。
