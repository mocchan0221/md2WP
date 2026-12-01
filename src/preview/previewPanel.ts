import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { runPreflight } from '../export/preflight';
import { parseMarkdownDocument } from '../markdown/frontmatter';
import { isRemoteImageUrl, resolveLocalImagePath } from '../markdown/images';
import { renderMarkdownWithMetadata } from '../markdown/renderer';
import { getHighlightThemeCss } from '../theme/highlightThemes';
import {
  escapeHtmlText,
  extractBodyClassesFromTemplate,
  loadThemeBundle,
  renderArticleTemplate,
} from '../theme/themeLoader';
import {
  HighlightThemeName,
  PreflightResult,
  ThemeBundle,
  ThemePresetName,
  ViewportMode,
} from '../types';

export interface PreviewConfig {
  preset: ThemePresetName;
  cssPaths: string[];
  templatePath: string;
  highlightTheme: HighlightThemeName;
  breaks: boolean;
  scrollSync: boolean;
  defaultViewport: ViewportMode;
  requiredFields: string[];
  recommendedFields: string[];
}

export function getPreviewConfig(): PreviewConfig {
  const cfg = vscode.workspace.getConfiguration('md2wp');
  return {
    preset: cfg.get<ThemePresetName>('theme.preset', 'pictlab'),
    cssPaths: cfg.get<string[]>('theme.cssPaths', []),
    templatePath: cfg.get<string>('theme.templatePath', ''),
    highlightTheme: cfg.get<HighlightThemeName>('theme.highlightTheme', 'theme'),
    breaks: cfg.get<boolean>('preview.breaks', true),
    scrollSync: cfg.get<boolean>('preview.scrollSync', true),
    defaultViewport: cfg.get<ViewportMode>('preview.defaultViewport', 'desktop'),
    requiredFields: cfg.get<string[]>('export.requiredFields', ['title']),
    recommendedFields: cfg.get<string[]>('export.recommendedFields', [
      'slug',
      'categories',
      'tags',
      'eyecatch',
    ]),
  };
}

export function resolvePresetThemeDir(
  extensionFsPath: string,
  preset: ThemePresetName
): { dir: string; effectivePreset: ThemePresetName } {
  if (preset === 'pictlab') {
    const pictlabDir = path.join(extensionFsPath, 'media', 'themes', 'pictlab');
    if (fs.existsSync(path.join(pictlabDir, 'style.css'))) {
      return { dir: pictlabDir, effectivePreset: 'pictlab' };
    }
  }
  return {
    dir: path.join(extensionFsPath, 'media', 'default-theme'),
    effectivePreset: 'default',
  };
}

export class Md2WpPreviewPanel {
  public static currentPanel: Md2WpPreviewPanel | undefined;
  public static readonly viewType = 'md2wp.preview';

  private readonly panel: vscode.WebviewPanel;
  private readonly extensionUri: vscode.Uri;
  private readonly disposables: vscode.Disposable[] = [];
  private currentDocument: vscode.TextDocument;
  private viewport: ViewportMode;
  private showSidebar = true;
  private updateTimer: NodeJS.Timeout | undefined;
  private onExportRequested: (doc: vscode.TextDocument) => void;

  private constructor(
    panel: vscode.WebviewPanel,
    extensionUri: vscode.Uri,
    document: vscode.TextDocument,
    onExportRequested: (doc: vscode.TextDocument) => void
  ) {
    this.panel = panel;
    this.extensionUri = extensionUri;
    this.currentDocument = document;
    this.viewport = getPreviewConfig().defaultViewport;
    this.onExportRequested = onExportRequested;

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);

    this.panel.webview.onDidReceiveMessage(
      (message) => {
        void this.handleWebviewMessage(message);
      },
      null,
      this.disposables
    );

    this.updateNow();
  }

  public static createOrShow(
    extensionUri: vscode.Uri,
    document: vscode.TextDocument,
    onExportRequested: (doc: vscode.TextDocument) => void
  ): Md2WpPreviewPanel {
    const column = vscode.ViewColumn.Beside;

    if (Md2WpPreviewPanel.currentPanel) {
      Md2WpPreviewPanel.currentPanel.currentDocument = document;
      Md2WpPreviewPanel.currentPanel.updateResourceRoots(document);
      Md2WpPreviewPanel.currentPanel.panel.reveal(column, true);
      Md2WpPreviewPanel.currentPanel.updateNow();
      return Md2WpPreviewPanel.currentPanel;
    }

    const panel = vscode.window.createWebviewPanel(
      Md2WpPreviewPanel.viewType,
      Md2WpPreviewPanel.getPanelTitle(document),
      { viewColumn: column, preserveFocus: true },
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: Md2WpPreviewPanel.computeResourceRoots(extensionUri, document),
      }
    );

    Md2WpPreviewPanel.currentPanel = new Md2WpPreviewPanel(
      panel,
      extensionUri,
      document,
      onExportRequested
    );
    return Md2WpPreviewPanel.currentPanel;
  }

  private static getPanelTitle(document: vscode.TextDocument): string {
    return `md2WP: ${path.basename(document.fileName)}`;
  }

  private static computeResourceRoots(
    extensionUri: vscode.Uri,
    document: vscode.TextDocument
  ): vscode.Uri[] {
    const roots: vscode.Uri[] = [extensionUri];
    const docDir = vscode.Uri.file(path.dirname(document.fileName));
    roots.push(docDir);

    const parentDir = path.dirname(path.dirname(document.fileName));
    if (parentDir && parentDir !== path.dirname(document.fileName)) {
      roots.push(vscode.Uri.file(parentDir));
    }

    if (vscode.workspace.workspaceFolders) {
      for (const folder of vscode.workspace.workspaceFolders) {
        roots.push(folder.uri);
      }
    }

    return roots;
  }

  private updateResourceRoots(document: vscode.TextDocument): void {
    this.panel.webview.options = {
      enableScripts: true,
      localResourceRoots: Md2WpPreviewPanel.computeResourceRoots(this.extensionUri, document),
    };
  }

  public getDocument(): vscode.TextDocument {
    return this.currentDocument;
  }

  public setDocument(document: vscode.TextDocument): void {
    if (this.currentDocument.uri.toString() !== document.uri.toString()) {
      this.currentDocument = document;
      this.updateResourceRoots(document);
    }
    this.scheduleUpdate();
  }

  public scheduleUpdate(delayMs = 150): void {
    if (this.updateTimer) {
      clearTimeout(this.updateTimer);
    }
    this.updateTimer = setTimeout(() => {
      this.updateTimer = undefined;
      this.updateNow();
    }, delayMs);
  }

  public syncScroll(topLine: number): void {
    if (!getPreviewConfig().scrollSync) {
      return;
    }
    void this.panel.webview.postMessage({
      type: 'scrollToLine',
      line: topLine,
    });
  }

  public updateNow(): void {
    const doc = this.currentDocument;
    const config = getPreviewConfig();
    const workspaceFolder = vscode.workspace.getWorkspaceFolder(doc.uri);
    const workspaceRoot =
      workspaceFolder?.uri.fsPath ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const resolvedPreset = resolvePresetThemeDir(this.extensionUri.fsPath, config.preset);
    const defaultThemeDir = resolvedPreset.dir;

    this.panel.title = Md2WpPreviewPanel.getPanelTitle(doc);

    const parsed = parseMarkdownDocument(doc.getText());
    const baseDir = path.dirname(doc.fileName);

    const resolveToWebviewUri = (rawSrc: string): string => {
      if (isRemoteImageUrl(rawSrc)) {
        return rawSrc;
      }
      const absPath = resolveLocalImagePath(rawSrc, baseDir);
      return this.panel.webview.asWebviewUri(vscode.Uri.file(absPath)).toString();
    };

    const rendered = renderMarkdownWithMetadata(parsed.body, {
      bodyStartLine: parsed.bodyStartLine,
      resolveImageSrc: resolveToWebviewUri,
      wordpressBlocks: true,
      breaks: config.breaks,
    });

    const eyecatchUrl = parsed.frontmatter.eyecatch
      ? resolveToWebviewUri(parsed.frontmatter.eyecatch)
      : undefined;

    const themeBundle = loadThemeBundle({
      workspaceRoot,
      configuredCssPaths: config.cssPaths,
      configuredTemplatePath: config.templatePath,
      defaultThemeDir,
    });

    const highlightCss = getHighlightThemeCss(config.highlightTheme);
    const userCssCombined = themeBundle.cssFiles
      .map((f) => `/* Source: ${f.path} */\n${f.content}`)
      .join('\n\n');

    const bodyClasses = extractBodyClassesFromTemplate(themeBundle.templateContent);
    const hasSidebar = /id=["']sidebar["']/i.test(themeBundle.templateContent);

    const fallbackTitle = path.parse(doc.fileName).name;
    const articleHtml = renderArticleTemplate(themeBundle.templateContent, {
      frontmatter: parsed.frontmatter,
      contentHtml: rendered.html,
      headings: rendered.headings,
      eyecatchUrl,
      fallbackTitle,
      stylesHtml: `<style>${userCssCombined}</style>`,
      highlightCss,
    });

    const preflight = runPreflight(parsed, doc.fileName, {
      requiredFields: config.requiredFields,
      recommendedFields: config.recommendedFields,
    });

    this.panel.webview.html = this.buildWebviewHtml({
      articleHtml,
      bodyClasses,
      hasSidebar,
      userCssCombined,
      highlightCss,
      themeBundle,
      preset: resolvedPreset.effectivePreset,
      preflight,
      viewport: this.viewport,
      showSidebar: this.showSidebar,
    });
  }

  private async handleWebviewMessage(message: unknown): Promise<void> {
    if (!message || typeof message !== 'object') {
      return;
    }
    const msg = message as Record<string, unknown>;
    switch (msg.type) {
      case 'exportZip': {
        this.onExportRequested(this.currentDocument);
        break;
      }
      case 'refresh': {
        this.updateNow();
        break;
      }
      case 'setViewport': {
        if (msg.viewport === 'desktop' || msg.viewport === 'tablet' || msg.viewport === 'mobile') {
          this.viewport = msg.viewport;
        }
        break;
      }
      case 'setSidebar': {
        if (typeof msg.show === 'boolean') {
          this.showSidebar = msg.show;
        }
        break;
      }
      case 'revealLine': {
        const line = typeof msg.line === 'number' ? Math.max(0, msg.line - 1) : 0;
        const editor = vscode.window.visibleTextEditors.find(
          (e) => e.document.uri.toString() === this.currentDocument.uri.toString()
        );
        if (editor) {
          const pos = new vscode.Position(line, 0);
          editor.selection = new vscode.Selection(pos, pos);
          editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
        }
        break;
      }
    }
  }

  private buildWebviewHtml(params: {
    articleHtml: string;
    bodyClasses: string;
    hasSidebar: boolean;
    userCssCombined: string;
    highlightCss: string;
    themeBundle: ThemeBundle;
    preset: ThemePresetName;
    preflight: PreflightResult;
    viewport: ViewportMode;
    showSidebar: boolean;
  }): string {
    const nonce = crypto.randomBytes(16).toString('hex');
    const cspSource = this.panel.webview.cspSource;
    const {
      articleHtml,
      bodyClasses,
      hasSidebar,
      userCssCombined,
      highlightCss,
      themeBundle,
      preset,
      preflight,
      viewport,
      showSidebar,
    } = params;

    const themeSourceLabel =
      themeBundle.cssFiles[0]?.source === 'setting'
        ? 'Custom CSS (Settings)'
        : themeBundle.cssFiles[0]?.source === 'workspace'
          ? 'Workspace (.md2wp)'
          : preset === 'pictlab'
            ? 'Preset: ピクトラボ (Cocoon)'
            : 'Default WP Theme';

    const missingWarnings: string[] = [];
    if (themeBundle.missingCssPaths.length > 0) {
      missingWarnings.push(`CSS not found: ${themeBundle.missingCssPaths.join(', ')}`);
    }
    if (themeBundle.missingTemplatePath) {
      missingWarnings.push(`Template not found: ${themeBundle.missingTemplatePath}`);
    }

    const errorCount = preflight.errors.length;
    const warnCount = preflight.warnings.length;
    let statusClass = 'ok';
    let statusLabel = '✓ Preflight OK';
    if (errorCount > 0) {
      statusClass = 'error';
      statusLabel = `✕ ${errorCount} Error${errorCount > 1 ? 's' : ''}${
        warnCount > 0 ? ` / ${warnCount} Warn` : ''
      }`;
    } else if (warnCount > 0) {
      statusClass = 'warn';
      statusLabel = `⚠ ${warnCount} Warning${warnCount > 1 ? 's' : ''}`;
    }

    const issuesHtml =
      preflight.issues.length === 0 && missingWarnings.length === 0
        ? '<div class="md2wp-issue-empty">問題は検出されませんでした。このまま ZIP エクスポートできます。</div>'
        : [
            ...missingWarnings.map(
              (msg) =>
                `<div class="md2wp-issue-item md2wp-issue-warning"><span class="md2wp-issue-badge">THEME</span><span>${escapeHtmlText(msg)}</span></div>`
            ),
            ...preflight.issues.map((issue) => {
              const lineAttr = issue.line ? ` data-line="${issue.line}"` : '';
              const lineTag = issue.line ? `<span class="md2wp-issue-line">L${issue.line}</span>` : '';
              return `<button type="button" class="md2wp-issue-item md2wp-issue-${issue.severity}"${lineAttr}>
                <span class="md2wp-issue-badge">${issue.severity.toUpperCase()}</span>
                <span class="md2wp-issue-msg">${escapeHtmlText(issue.message)}</span>
                ${lineTag}
              </button>`;
            }),
          ].join('');

    const sidebarButtonHtml = hasSidebar
      ? `<button type="button" id="md2wp-sidebar-btn" class="md2wp-icon-btn ${showSidebar ? 'active' : ''}" title="サイドバーの表示切替">Sidebar</button>`
      : '';

    return `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${cspSource} https: http: data:; style-src ${cspSource} 'unsafe-inline'; font-src ${cspSource} https: data:; script-src 'nonce-${nonce}';" />
  <title>md2WP Preview</title>
  <style id="md2wp-base-reset">
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100vh;
      background-color: #e9edf2;
    }
  </style>
  <style id="md2wp-user-theme-css">
    ${userCssCombined}
  </style>
  <style id="md2wp-highlight-css">
    ${highlightCss}
  </style>
  <style id="md2wp-chrome-css">
    /* Protected md2WP Toolbar & Drawer Chrome (loaded after user/WP CSS) */
    .md2wp-toolbar,
    .md2wp-toolbar *,
    .md2wp-issues-drawer,
    .md2wp-issues-drawer * {
      box-sizing: border-box !important;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
      line-height: 1.4 !important;
      letter-spacing: normal !important;
    }
    .md2wp-toolbar {
      position: sticky !important;
      top: 0 !important;
      z-index: 99999 !important;
      display: flex !important;
      flex-wrap: wrap !important;
      align-items: center !important;
      justify-content: space-between !important;
      gap: 8px !important;
      margin: 0 !important;
      padding: 8px 14px !important;
      background: #1e2430 !important;
      color: #e5e7eb !important;
      font-size: 12px !important;
      border-bottom: 1px solid #323a4b !important;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.16) !important;
    }
    .md2wp-toolbar-group {
      display: flex !important;
      align-items: center !important;
      gap: 6px !important;
      flex-wrap: wrap !important;
      margin: 0 !important;
      padding: 0 !important;
    }
    .md2wp-theme-pill {
      padding: 3px 8px !important;
      border-radius: 999px !important;
      background: rgba(255, 255, 255, 0.1) !important;
      color: #cbd5e1 !important;
      font-size: 11px !important;
      margin: 0 !important;
    }
    .md2wp-vp-group {
      display: inline-flex !important;
      border-radius: 6px !important;
      overflow: hidden !important;
      border: 1px solid #3c465b !important;
      margin: 0 !important;
    }
    .md2wp-vp-btn {
      background: transparent !important;
      color: #cbd5e1 !important;
      border: none !important;
      border-radius: 0 !important;
      padding: 4px 9px !important;
      margin: 0 !important;
      cursor: pointer !important;
      font-size: 11px !important;
      font-weight: 500 !important;
      width: auto !important;
    }
    .md2wp-vp-btn:hover {
      background: rgba(255, 255, 255, 0.08) !important;
    }
    .md2wp-vp-btn.active {
      background: #3b82f6 !important;
      color: #ffffff !important;
      font-weight: 600 !important;
    }
    .md2wp-status-btn {
      border: none !important;
      border-radius: 6px !important;
      padding: 4px 10px !important;
      margin: 0 !important;
      font-size: 11px !important;
      font-weight: 600 !important;
      cursor: pointer !important;
      width: auto !important;
    }
    .md2wp-status-btn.ok { background: #14532d !important; color: #bbf7d0 !important; }
    .md2wp-status-btn.warn { background: #78350f !important; color: #fde68a !important; }
    .md2wp-status-btn.error { background: #7f1d1d !important; color: #fecaca !important; }
    .md2wp-action-btn {
      background: #2563eb !important;
      color: #ffffff !important;
      border: none !important;
      border-radius: 6px !important;
      padding: 5px 12px !important;
      margin: 0 !important;
      font-size: 12px !important;
      font-weight: 600 !important;
      cursor: pointer !important;
      width: auto !important;
    }
    .md2wp-action-btn:hover { background: #1d4ed8 !important; }
    .md2wp-icon-btn {
      background: rgba(255, 255, 255, 0.08) !important;
      color: #e5e7eb !important;
      border: 1px solid #3c465b !important;
      border-radius: 6px !important;
      padding: 4px 8px !important;
      margin: 0 !important;
      font-size: 11px !important;
      cursor: pointer !important;
      width: auto !important;
    }
    .md2wp-icon-btn:hover { background: rgba(255, 255, 255, 0.16) !important; }
    .md2wp-icon-btn.active {
      background: rgba(59, 130, 246, 0.28) !important;
      border-color: #3b82f6 !important;
      color: #ffffff !important;
    }
    .md2wp-issues-drawer {
      display: none !important;
      background: #161b24 !important;
      color: #e5e7eb !important;
      border-bottom: 1px solid #323a4b !important;
      padding: 8px 14px !important;
      margin: 0 !important;
      font-size: 12px !important;
      max-height: 220px !important;
      overflow-y: auto !important;
    }
    .md2wp-issues-drawer.open { display: block !important; }
    .md2wp-issue-empty { color: #86efac !important; padding: 4px 0 !important; margin: 0 !important; }
    .md2wp-issue-item {
      width: 100% !important;
      display: flex !important;
      align-items: center !important;
      gap: 8px !important;
      text-align: left !important;
      background: transparent !important;
      border: none !important;
      color: #e5e7eb !important;
      padding: 5px 6px !important;
      margin: 0 !important;
      border-radius: 4px !important;
      cursor: pointer !important;
      font-size: 12px !important;
    }
    .md2wp-issue-item:hover { background: rgba(255, 255, 255, 0.07) !important; }
    .md2wp-issue-badge {
      font-size: 10px !important;
      font-weight: 700 !important;
      padding: 1px 6px !important;
      border-radius: 4px !important;
      flex-shrink: 0 !important;
    }
    .md2wp-issue-error .md2wp-issue-badge { background: #dc2626 !important; color: #fff !important; }
    .md2wp-issue-warning .md2wp-issue-badge { background: #d97706 !important; color: #fff !important; }
    .md2wp-issue-info .md2wp-issue-badge { background: #2563eb !important; color: #fff !important; }
    .md2wp-issue-msg { flex: 1 !important; }
    .md2wp-issue-line { color: #94a3b8 !important; font-size: 11px !important; flex-shrink: 0 !important; }

    .md2wp-stage {
      padding: 20px 16px 64px;
      display: flex;
      justify-content: center;
    }
    .md2wp-canvas {
      width: 100%;
      transition: max-width 0.18s ease;
    }
    .md2wp-canvas[data-viewport="desktop"] { max-width: 1280px; }
    .md2wp-canvas[data-viewport="tablet"] {
      max-width: 768px !important;
      box-shadow: 0 10px 30px rgba(15, 23, 42, 0.16);
      border-radius: 12px;
      overflow: hidden;
    }
    .md2wp-canvas[data-viewport="mobile"] {
      max-width: 375px !important;
      box-shadow: 0 10px 30px rgba(15, 23, 42, 0.2);
      border-radius: 18px;
      overflow: hidden;
    }
    .md2wp-canvas[data-hide-sidebar="true"] #sidebar {
      display: none !important;
    }
    .md2wp-canvas[data-hide-sidebar="true"] #main {
      margin: 0 auto !important;
    }
  </style>
</head>
<body class="${escapeHtmlText(bodyClasses)}">
  <div class="md2wp-toolbar">
    <div class="md2wp-toolbar-group">
      <span class="md2wp-theme-pill" title="Active HP Theme">${escapeHtmlText(themeSourceLabel)}</span>
      <div class="md2wp-vp-group" role="group" aria-label="Viewport size">
        <button type="button" class="md2wp-vp-btn ${viewport === 'desktop' ? 'active' : ''}" data-vp="desktop">Desktop</button>
        <button type="button" class="md2wp-vp-btn ${viewport === 'tablet' ? 'active' : ''}" data-vp="tablet">Tablet</button>
        <button type="button" class="md2wp-vp-btn ${viewport === 'mobile' ? 'active' : ''}" data-vp="mobile">Mobile</button>
      </div>
      ${sidebarButtonHtml}
    </div>
    <div class="md2wp-toolbar-group">
      <button type="button" id="md2wp-status-toggle" class="md2wp-status-btn ${statusClass}">${escapeHtmlText(statusLabel)}</button>
      <button type="button" id="md2wp-refresh-btn" class="md2wp-icon-btn" title="テーマCSSとプレビューを再読み込み">↻ Reload</button>
      <button type="button" id="md2wp-export-btn" class="md2wp-action-btn">Export ZIP</button>
    </div>
  </div>
  <div id="md2wp-issues-drawer" class="md2wp-issues-drawer${errorCount > 0 ? ' open' : ''}">
    ${issuesHtml}
  </div>
  <div class="md2wp-stage">
    <div id="md2wp-canvas" class="md2wp-canvas" data-viewport="${viewport}" data-hide-sidebar="${showSidebar ? 'false' : 'true'}">
      ${articleHtml}
    </div>
  </div>
  <script nonce="${nonce}">
    (function() {
      const vscode = acquireVsCodeApi();
      const canvas = document.getElementById('md2wp-canvas');
      const drawer = document.getElementById('md2wp-issues-drawer');

      document.querySelectorAll('.md2wp-vp-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const vp = btn.getAttribute('data-vp');
          if (!vp || !canvas) return;
          canvas.setAttribute('data-viewport', vp);
          document.querySelectorAll('.md2wp-vp-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          vscode.postMessage({ type: 'setViewport', viewport: vp });
        });
      });

      const sidebarBtn = document.getElementById('md2wp-sidebar-btn');
      if (sidebarBtn && canvas) {
        sidebarBtn.addEventListener('click', () => {
          const currentlyHidden = canvas.getAttribute('data-hide-sidebar') === 'true';
          const nextShow = currentlyHidden;
          canvas.setAttribute('data-hide-sidebar', nextShow ? 'false' : 'true');
          sidebarBtn.classList.toggle('active', nextShow);
          vscode.postMessage({ type: 'setSidebar', show: nextShow });
        });
      }

      const statusBtn = document.getElementById('md2wp-status-toggle');
      if (statusBtn && drawer) {
        statusBtn.addEventListener('click', () => {
          drawer.classList.toggle('open');
        });
      }

      const exportBtn = document.getElementById('md2wp-export-btn');
      if (exportBtn) {
        exportBtn.addEventListener('click', () => {
          vscode.postMessage({ type: 'exportZip' });
        });
      }

      const refreshBtn = document.getElementById('md2wp-refresh-btn');
      if (refreshBtn) {
        refreshBtn.addEventListener('click', () => {
          vscode.postMessage({ type: 'refresh' });
        });
      }

      document.querySelectorAll('.md2wp-issue-item[data-line]').forEach((item) => {
        item.addEventListener('click', () => {
          const line = Number(item.getAttribute('data-line'));
          if (!Number.isNaN(line)) {
            vscode.postMessage({ type: 'revealLine', line });
          }
        });
      });

      window.addEventListener('message', (event) => {
        const msg = event.data;
        if (!msg || msg.type !== 'scrollToLine') return;
        const targetLine = Number(msg.line);
        if (Number.isNaN(targetLine)) return;

        const elements = Array.from(document.querySelectorAll('[data-source-line]'));
        if (elements.length === 0) return;

        let best = elements[0];
        for (const el of elements) {
          const line = Number(el.getAttribute('data-source-line'));
          if (line <= targetLine) {
            best = el;
          } else {
            break;
          }
        }
        const rect = best.getBoundingClientRect();
        const toolbarHeight = 56;
        window.scrollTo({
          top: Math.max(0, window.scrollY + rect.top - toolbarHeight),
          behavior: 'smooth',
        });
      });
    })();
  </script>
</body>
</html>`;
  }

  public dispose(): void {
    Md2WpPreviewPanel.currentPanel = undefined;
    if (this.updateTimer) {
      clearTimeout(this.updateTimer);
      this.updateTimer = undefined;
    }
    this.panel.dispose();
    while (this.disposables.length > 0) {
      const disposable = this.disposables.pop();
      disposable?.dispose();
    }
  }
}
