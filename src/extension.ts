import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { runPreflight } from './export/preflight';
import {
  deriveFallbackSlug,
  exportPostBundleToFile,
  resolveOutputFilename,
} from './export/zipExporter';
import { parseMarkdownDocument } from './markdown/frontmatter';
import {
  getPreviewConfig,
  Md2WpPreviewPanel,
  resolvePresetThemeDir,
} from './preview/previewPanel';
import { PreflightResult } from './types';

let outputChannel: vscode.OutputChannel;
let diagnosticCollection: vscode.DiagnosticCollection;

function resolveTargetMarkdownDocument(): vscode.TextDocument | undefined {
  const active = vscode.window.activeTextEditor?.document;
  if (active && active.languageId === 'markdown') {
    return active;
  }
  if (Md2WpPreviewPanel.currentPanel) {
    return Md2WpPreviewPanel.currentPanel.getDocument();
  }
  return undefined;
}

function updateDiagnosticsForDocument(doc: vscode.TextDocument): PreflightResult | undefined {
  if (doc.languageId !== 'markdown' || doc.isUntitled) {
    return undefined;
  }
  const config = getPreviewConfig();
  const parsed = parseMarkdownDocument(doc.getText());
  const preflight = runPreflight(parsed, doc.fileName, {
    requiredFields: config.requiredFields,
    recommendedFields: config.recommendedFields,
  });

  const diagnostics: vscode.Diagnostic[] = preflight.issues
    .filter((issue) => issue.severity === 'error' || issue.severity === 'warning')
    .map((issue) => {
      const zeroLine = Math.max(0, Math.min(doc.lineCount - 1, (issue.line ?? 1) - 1));
      const lineRange = doc.lineAt(zeroLine).range;
      const severity =
        issue.severity === 'error'
          ? vscode.DiagnosticSeverity.Error
          : vscode.DiagnosticSeverity.Warning;
      const diag = new vscode.Diagnostic(lineRange, issue.message, severity);
      diag.source = 'md2WP';
      diag.code = issue.code;
      return diag;
    });

  diagnosticCollection.set(doc.uri, diagnostics);
  return preflight;
}

function logPreflightReport(doc: vscode.TextDocument, preflight: PreflightResult): void {
  outputChannel.clear();
  outputChannel.appendLine(`=== md2WP Preflight Report: ${path.basename(doc.fileName)} ===`);
  outputChannel.appendLine(
    `Errors: ${preflight.errors.length} | Warnings: ${preflight.warnings.length} | Info: ${preflight.infos.length} | Local Images: ${preflight.imageMappings.length}`
  );
  outputChannel.appendLine('');

  if (preflight.issues.length === 0) {
    outputChannel.appendLine('✓ 問題は検出されませんでした。');
  } else {
    for (const issue of preflight.issues) {
      const loc = issue.line ? ` (L${issue.line})` : '';
      const detail = issue.detail ? `\n    -> ${issue.detail}` : '';
      outputChannel.appendLine(`[${issue.severity.toUpperCase()}]${loc} ${issue.message}${detail}`);
    }
  }

  if (preflight.imageMappings.length > 0) {
    outputChannel.appendLine('');
    outputChannel.appendLine('同梱される画像:');
    for (const img of preflight.imageMappings) {
      const tag = img.isEyecatch ? ' [eyecatch]' : '';
      outputChannel.appendLine(`  ${img.bundleRelativePath}${tag} <- ${img.resolvedPath}`);
    }
  }
}

async function handleExportZip(doc: vscode.TextDocument): Promise<void> {
  if (doc.isUntitled) {
    void vscode.window.showErrorMessage(
      'ZIP エクスポートの前に、まず Markdown ファイルを保存してください。'
    );
    return;
  }

  if (doc.isDirty) {
    await doc.save();
  }

  const cfg = vscode.workspace.getConfiguration('md2wp');
  const requiredFields = cfg.get<string[]>('export.requiredFields', ['title']);
  const recommendedFields = cfg.get<string[]>('export.recommendedFields', [
    'slug',
    'categories',
    'tags',
    'eyecatch',
  ]);
  const defaultStatus = cfg.get<string>('export.defaultStatus', 'pending');
  const configuredOutputDir = cfg.get<string>('export.outputDir', '').trim();
  const filenamePattern = cfg.get<string>('export.filenamePattern', '{slug}.zip');

  const parsed = parseMarkdownDocument(doc.getText());
  const preflight = runPreflight(parsed, doc.fileName, {
    requiredFields,
    recommendedFields,
  });

  updateDiagnosticsForDocument(doc);
  logPreflightReport(doc, preflight);

  if (!preflight.ok) {
    const action = await vscode.window.showErrorMessage(
      `プリフライトチェックで ${preflight.errors.length} 件のエラーが見つかりました。修正してから再度エクスポートしてください。`,
      { modal: false },
      '詳細を表示',
      'エラーを無視して強制出力'
    );
    if (action === '詳細を表示') {
      outputChannel.show(true);
      return;
    }
    if (action !== 'エラーを無視して強制出力') {
      return;
    }
  } else if (preflight.warnings.length > 0) {
    const action = await vscode.window.showWarningMessage(
      `プリフライトチェックで ${preflight.warnings.length} 件の警告があります。このまま ZIP を出力しますか？`,
      'このまま出力',
      '詳細を表示',
      'キャンセル'
    );
    if (action === '詳細を表示') {
      outputChannel.show(true);
      return;
    }
    if (action !== 'このまま出力') {
      return;
    }
  }

  const slug = parsed.frontmatter.slug ?? deriveFallbackSlug(doc.fileName);
  const suggestedFilename = resolveOutputFilename(filenamePattern, slug, doc.fileName);

  const workspaceFolder = vscode.workspace.getWorkspaceFolder(doc.uri);
  const workspaceRoot =
    workspaceFolder?.uri.fsPath ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

  let targetZipPath: string;
  if (configuredOutputDir.length > 0) {
    const outputDir = path.isAbsolute(configuredOutputDir)
      ? configuredOutputDir
      : path.resolve(workspaceRoot ?? path.dirname(doc.fileName), configuredOutputDir);
    targetZipPath = path.join(outputDir, suggestedFilename);
  } else {
    const defaultUri = vscode.Uri.file(path.join(path.dirname(doc.fileName), suggestedFilename));
    const picked = await vscode.window.showSaveDialog({
      defaultUri,
      filters: { 'ZIP Archive': ['zip'] },
      saveLabel: 'Export Post Bundle ZIP',
    });
    if (!picked) {
      return;
    }
    targetZipPath = picked.fsPath;
  }

  try {
    const result = await exportPostBundleToFile(parsed, doc.fileName, targetZipPath, {
      defaultStatus,
      preflight,
    });

    outputChannel.appendLine('');
    outputChannel.appendLine(`✓ Exported ZIP: ${result.zipPath}`);
    outputChannel.appendLine(
      `  Size: ${(result.byteLength / 1024).toFixed(1)} KB | Images: ${result.imageCount}`
    );

    const picked = await vscode.window.showInformationMessage(
      `投稿用 ZIP を出力しました: ${path.basename(result.zipPath)}（画像 ${result.imageCount} 件 / ${(result.byteLength / 1024).toFixed(1)} KB）`,
      'エクスプローラーで開く',
      'レポートを見る'
    );
    if (picked === 'エクスプローラーで開く') {
      await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(result.zipPath));
    } else if (picked === 'レポートを見る') {
      outputChannel.show(true);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    void vscode.window.showErrorMessage(`ZIP エクスポートに失敗しました: ${msg}`);
  }
}

async function handleInitTheme(extensionUri: vscode.Uri): Promise<void> {
  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!workspaceRoot) {
    void vscode.window.showErrorMessage(
      'ワークスペースフォルダが開かれていません。フォルダを開いてから実行してください。'
    );
    return;
  }

  const targetDir = path.join(workspaceRoot, '.md2wp');
  const config = getPreviewConfig();
  const defaultThemeDir = resolvePresetThemeDir(extensionUri.fsPath, config.preset).dir;
  const files = ['style.css', 'template.html'];

  fs.mkdirSync(targetDir, { recursive: true });
  const created: string[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    const dest = path.join(targetDir, file);
    if (fs.existsSync(dest)) {
      skipped.push(file);
      continue;
    }
    const src = path.join(defaultThemeDir, file);
    fs.copyFileSync(src, dest);
    created.push(file);
  }

  if (created.length > 0) {
    void vscode.window.showInformationMessage(
      `.md2wp/ にテーマテンプレートを作成しました (${created.join(', ')})。本番HPのCSSやHTML構造を反映して編集できます。`
    );
    const cssDoc = await vscode.workspace.openTextDocument(path.join(targetDir, 'style.css'));
    await vscode.window.showTextDocument(cssDoc);
  } else {
    void vscode.window.showInformationMessage(
      `.md2wp/ には既にテーマファイルが存在します (${skipped.join(', ')})。`
    );
  }
}

async function handleCreateSampleArticle(): Promise<void> {
  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!workspaceRoot) {
    void vscode.window.showErrorMessage('ワークスペースフォルダを開いてから実行してください。');
    return;
  }

  const samplePath = path.join(workspaceRoot, 'sample-article.md');
  if (!fs.existsSync(samplePath)) {
    const today = new Date().toISOString().slice(0, 10);
    const content = `---
title: "md2WP サンプル記事"
slug: "md2wp-sample-article"
categories:
  - 技術メモ
tags:
  - WordPress
  - Markdown
  - VSCode
author: "執筆者名"
date: "${today}"
excerpt: "Markdown と本番 HP のスタイルを使ってローカル執筆し、ZIP で入稿するサンプル記事です。"
status: "pending"
---

## はじめに

この記事は **md2WP** 拡張機能でプレビューと ZIP エクスポートを確認するためのサンプルです。

- [x] YAML Frontmatter でメタデータを管理
- [x] 本番 HP の CSS でリアルタイムプレビュー
- [ ] 画像を配置して \`Export Post Bundle ZIP\` を実行

## コードブロックと表の表示

\`\`\`typescript
export function greet(name: string): string {
  return \`Hello, \${name}!\`;
}
\`\`\`

| 項目 | 説明 |
| --- | --- |
| \`meta.json\` | Frontmatter から生成される記事メタ情報 |
| \`content.md\` | 画像パスを \`./images/...\` に正規化した本文 |
| \`images/\` | 記事内で参照されたローカル画像一式 |

> 本番サイトの CSS を \`.md2wp/style.css\` に配置すると、見出しや引用ブロックの見た目がそのまま反映されます。
`;
    fs.writeFileSync(samplePath, content, 'utf8');
  }

  const doc = await vscode.workspace.openTextDocument(samplePath);
  await vscode.window.showTextDocument(doc);
}

export function activate(context: vscode.ExtensionContext): void {
  outputChannel = vscode.window.createOutputChannel('md2WP');
  diagnosticCollection = vscode.languages.createDiagnosticCollection('md2wp');
  context.subscriptions.push(outputChannel, diagnosticCollection);

  // Register Commands
  context.subscriptions.push(
    vscode.commands.registerCommand('md2wp.openPreview', () => {
      const doc = resolveTargetMarkdownDocument();
      if (!doc) {
        void vscode.window.showInformationMessage('Markdown ファイルを開いてから実行してください。');
        return;
      }
      Md2WpPreviewPanel.createOrShow(context.extensionUri, doc, (targetDoc) => {
        void handleExportZip(targetDoc);
      });
      updateDiagnosticsForDocument(doc);
    }),

    vscode.commands.registerCommand('md2wp.exportZip', async () => {
      const doc = resolveTargetMarkdownDocument();
      if (!doc) {
        void vscode.window.showInformationMessage('Markdown ファイルを開いてから実行してください。');
        return;
      }
      await handleExportZip(doc);
    }),

    vscode.commands.registerCommand('md2wp.runPreflight', () => {
      const doc = resolveTargetMarkdownDocument();
      if (!doc) {
        void vscode.window.showInformationMessage('Markdown ファイルを開いてから実行してください。');
        return;
      }
      const preflight = updateDiagnosticsForDocument(doc);
      if (preflight) {
        logPreflightReport(doc, preflight);
        outputChannel.show(true);
      }
    }),

    vscode.commands.registerCommand('md2wp.initTheme', async () => {
      await handleInitTheme(context.extensionUri);
    }),

    vscode.commands.registerCommand('md2wp.createSampleArticle', async () => {
      await handleCreateSampleArticle();
    })
  );

  // Live update on Markdown edit & save
  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document.languageId !== 'markdown') {
        return;
      }
      if (
        Md2WpPreviewPanel.currentPanel &&
        Md2WpPreviewPanel.currentPanel.getDocument().uri.toString() ===
          event.document.uri.toString()
      ) {
        Md2WpPreviewPanel.currentPanel.scheduleUpdate(150);
      }
      updateDiagnosticsForDocument(event.document);
    }),

    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (doc.languageId === 'markdown') {
        if (
          Md2WpPreviewPanel.currentPanel &&
          Md2WpPreviewPanel.currentPanel.getDocument().uri.toString() === doc.uri.toString()
        ) {
          Md2WpPreviewPanel.currentPanel.updateNow();
        }
        updateDiagnosticsForDocument(doc);
        return;
      }

      // Reload preview when a CSS or HTML template file is saved
      if (
        Md2WpPreviewPanel.currentPanel &&
        (doc.fileName.endsWith('.css') || doc.fileName.endsWith('.html'))
      ) {
        Md2WpPreviewPanel.currentPanel.scheduleUpdate(80);
      }
    }),

    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (!editor || editor.document.languageId !== 'markdown') {
        return;
      }
      if (Md2WpPreviewPanel.currentPanel) {
        Md2WpPreviewPanel.currentPanel.setDocument(editor.document);
      }
      updateDiagnosticsForDocument(editor.document);
    }),

    vscode.window.onDidChangeTextEditorVisibleRanges((event) => {
      if (
        !Md2WpPreviewPanel.currentPanel ||
        event.textEditor.document.languageId !== 'markdown' ||
        event.visibleRanges.length === 0
      ) {
        return;
      }
      if (
        Md2WpPreviewPanel.currentPanel.getDocument().uri.toString() !==
        event.textEditor.document.uri.toString()
      ) {
        return;
      }
      const topLine = event.visibleRanges[0].start.line;
      Md2WpPreviewPanel.currentPanel.syncScroll(topLine);
    }),

    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('md2wp') && Md2WpPreviewPanel.currentPanel) {
        Md2WpPreviewPanel.currentPanel.updateNow();
      }
    }),

    vscode.workspace.onDidCloseTextDocument((doc) => {
      diagnosticCollection.delete(doc.uri);
    })
  );

  // Watch .md2wp/ theme files for external edits
  const themeWatcher = vscode.workspace.createFileSystemWatcher('**/.md2wp/*.{css,html}');
  const onThemeFileChanged = () => {
    Md2WpPreviewPanel.currentPanel?.scheduleUpdate(100);
  };
  themeWatcher.onDidChange(onThemeFileChanged);
  themeWatcher.onDidCreate(onThemeFileChanged);
  themeWatcher.onDidDelete(onThemeFileChanged);
  context.subscriptions.push(themeWatcher);

  // Initial diagnostics for currently active markdown editor
  if (vscode.window.activeTextEditor?.document.languageId === 'markdown') {
    updateDiagnosticsForDocument(vscode.window.activeTextEditor.document);
  }
}

export function deactivate(): void {
  Md2WpPreviewPanel.currentPanel?.dispose();
}
