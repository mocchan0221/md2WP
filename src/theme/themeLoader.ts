import * as fs from 'fs';
import * as path from 'path';
import { buildTocHtml, HeadingItem } from '../markdown/renderer';
import { FrontmatterData, LoadedCssFile, ThemeBundle } from '../types';

export interface LoadThemeOptions {
  workspaceRoot?: string;
  configuredCssPaths: string[];
  configuredTemplatePath: string;
  defaultThemeDir: string;
}

export interface TemplateRenderContext {
  frontmatter: FrontmatterData;
  contentHtml: string;
  headings?: HeadingItem[];
  eyecatchUrl?: string;
  fallbackTitle: string;
  stylesHtml: string;
  highlightCss: string;
}

function resolveFilePath(targetPath: string, workspaceRoot?: string): string {
  if (path.isAbsolute(targetPath)) {
    return path.normalize(targetPath);
  }
  return workspaceRoot ? path.resolve(workspaceRoot, targetPath) : path.resolve(targetPath);
}

function readFileIfExists(filePath: string): string | undefined {
  try {
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      return fs.readFileSync(filePath, 'utf8');
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Loads CSS files and HTML article template following priority:
 * 1. Explicit VSCode settings (`md2wp.theme.cssPaths` / `md2wp.theme.templatePath`)
 * 2. Workspace `.md2wp/style.css` and `.md2wp/template.html`
 * 3. Built-in preset theme directory (`defaultThemeDir`)
 */
export function loadThemeBundle(options: LoadThemeOptions): ThemeBundle {
  const { workspaceRoot, configuredCssPaths, configuredTemplatePath, defaultThemeDir } = options;

  const cssFiles: LoadedCssFile[] = [];
  const missingCssPaths: string[] = [];

  if (configuredCssPaths.length > 0) {
    for (const rawPath of configuredCssPaths) {
      const trimmed = rawPath.trim();
      if (!trimmed) {
        continue;
      }
      const resolved = resolveFilePath(trimmed, workspaceRoot);
      const content = readFileIfExists(resolved);
      if (content !== undefined) {
        cssFiles.push({ path: resolved, content, source: 'setting' });
      } else {
        missingCssPaths.push(trimmed);
      }
    }
  } else if (workspaceRoot) {
    const workspaceCss = path.join(workspaceRoot, '.md2wp', 'style.css');
    const content = readFileIfExists(workspaceCss);
    if (content !== undefined) {
      cssFiles.push({ path: workspaceCss, content, source: 'workspace' });
    }
  }

  if (cssFiles.length === 0) {
    const defaultCssPath = path.join(defaultThemeDir, 'style.css');
    const defaultCss = readFileIfExists(defaultCssPath) ?? '';
    cssFiles.push({ path: defaultCssPath, content: defaultCss, source: 'default' });
  }

  let templatePath = '';
  let templateContent: string | undefined;
  let templateSource: 'setting' | 'workspace' | 'default' = 'default';
  let missingTemplatePath: string | undefined;

  if (configuredTemplatePath.trim().length > 0) {
    const resolved = resolveFilePath(configuredTemplatePath.trim(), workspaceRoot);
    const content = readFileIfExists(resolved);
    if (content !== undefined) {
      templatePath = resolved;
      templateContent = content;
      templateSource = 'setting';
    } else {
      missingTemplatePath = configuredTemplatePath.trim();
    }
  } else if (workspaceRoot) {
    const workspaceTemplate = path.join(workspaceRoot, '.md2wp', 'template.html');
    const content = readFileIfExists(workspaceTemplate);
    if (content !== undefined) {
      templatePath = workspaceTemplate;
      templateContent = content;
      templateSource = 'workspace';
    }
  }

  if (templateContent === undefined) {
    templatePath = path.join(defaultThemeDir, 'template.html');
    templateContent =
      readFileIfExists(templatePath) ??
      '<article class="post-article"><h1 class="entry-title">{{title}}</h1><div class="entry-content">{{content}}</div></article>';
    templateSource = 'default';
  }

  return {
    cssFiles,
    templatePath,
    templateContent,
    templateSource,
    missingCssPaths,
    missingTemplatePath,
  };
}

export function escapeHtmlText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateDots(dateStr?: string): string {
  if (!dateStr) {
    return '';
  }
  const match = dateStr.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!match) {
    return dateStr;
  }
  return `${match[1]}.${match[2].padStart(2, '0')}.${match[3].padStart(2, '0')}`;
}

function getCocoonCategoryClass(categoryName: string): string {
  if (categoryName === '技術ブログ') {
    return 'cat-link-9';
  }
  if (categoryName === 'お知らせ') {
    return 'cat-link-3';
  }
  if (categoryName === '作品') {
    return 'cat-link-5';
  }
  return '';
}

function getCocoonCatLabelClass(categoryName: string): string {
  if (categoryName === '技術ブログ') {
    return 'cat-label-9';
  }
  if (categoryName === 'お知らせ') {
    return 'cat-label-3';
  }
  if (categoryName === '作品') {
    return 'cat-label-5';
  }
  return '';
}

/**
 * Inserts the Cocoon auto-generated TOC right before the first <h2> when present,
 * matching Cocoon's default TOC placement on live WordPress posts.
 */
function insertTocBeforeFirstH2(contentHtml: string, tocHtml: string): string {
  if (!tocHtml) {
    return contentHtml;
  }
  const h2Index = contentHtml.search(/<h2\b/i);
  if (h2Index === -1) {
    return `${tocHtml}\n${contentHtml}`;
  }
  return `${contentHtml.slice(0, h2Index)}${tocHtml}\n${contentHtml.slice(h2Index)}`;
}

const SVG_FOLDER =
  '<svg class="md2wp-svg-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 3A1.5 1.5 0 0 0 0 4.5v8A1.5 1.5 0 0 0 1.5 14h13a1.5 1.5 0 0 0 1.5-1.5v-6A1.5 1.5 0 0 0 14.5 5H7.71l-1.35-1.35A1.5 1.5 0 0 0 5.29 3H1.5z"/></svg>';

const SVG_TAG =
  '<svg class="md2wp-svg-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2a1 1 0 0 1 1-1h4.59a1 1 0 0 1 .7.29l6.42 6.42a1 1 0 0 1 0 1.41l-4.59 4.59a1 1 0 0 1-1.41 0L2.29 7.29A1 1 0 0 1 2 6.59V2zm3 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2z"/></svg>';

/**
 * Extracts optional `<!-- md2wp-body-class: class1 class2 ... -->` directive from a template.
 */
export function extractBodyClassesFromTemplate(templateHtml: string): string {
  const match = templateHtml.match(/<!--\s*md2wp-body-class\s*:\s*([^>]+?)\s*-->/i);
  return match ? match[1].trim() : '';
}

/**
 * Renders the HP HTML template with conditional sections (`{{#key}}...{{/key}}`)
 * and placeholders (`{{title}}`, `{{content}}`, `{{contentWithToc}}`, `{{toc}}`, `{{eyecatch}}`, etc.).
 */
export function renderArticleTemplate(templateHtml: string, ctx: TemplateRenderContext): string {
  const title = ctx.frontmatter.title || ctx.fallbackTitle;
  const primaryCategory = ctx.frontmatter.categories[0] ?? '';

  const categoriesHtml = ctx.frontmatter.categories
    .map((cat) => `<span class="entry-category">${escapeHtmlText(cat)}</span>`)
    .join('');

  const cocoonCategoriesHtml = ctx.frontmatter.categories
    .map((cat) => {
      const extraClass = getCocoonCategoryClass(cat);
      return `<a class="cat-link${extraClass ? ` ${extraClass}` : ''}" href="javascript:void(0)">${SVG_FOLDER}${escapeHtmlText(cat)}</a>`;
    })
    .join('');

  const tagsHtml = ctx.frontmatter.tags
    .map((tag) => `<span class="entry-tag">#${escapeHtmlText(tag)}</span>`)
    .join('');

  const cocoonTagsHtml = ctx.frontmatter.tags
    .map(
      (tag) =>
        `<a class="tag-link border-element" href="javascript:void(0)">${SVG_TAG}${escapeHtmlText(tag)}</a>`
    )
    .join('');

  const eyecatchHtml = ctx.eyecatchUrl
    ? `<figure class="entry-eyecatch"><img src="${escapeHtmlText(ctx.eyecatchUrl)}" alt="${escapeHtmlText(title)}" /></figure>`
    : '';

  const primaryCatLabelHtml = primaryCategory
    ? `<span class="cat-label ${getCocoonCatLabelClass(primaryCategory)}">${escapeHtmlText(primaryCategory)}</span>`
    : '';

  const cocoonEyecatchHtml = ctx.eyecatchUrl
    ? `<div class="eye-catch-wrap"><figure class="eye-catch"><img src="${escapeHtmlText(ctx.eyecatchUrl)}" class="eye-catch-image wp-post-image" alt="${escapeHtmlText(title)}" />${primaryCatLabelHtml}</figure></div>`
    : '';

  const tocHtml = buildTocHtml(ctx.headings ?? []);
  const contentWithTocHtml = insertTocBeforeFirstH2(ctx.contentHtml, tocHtml);
  const dateDots = formatDateDots(ctx.frontmatter.date);

  const truthyMap: Record<string, boolean> = {
    title: Boolean(title),
    slug: Boolean(ctx.frontmatter.slug),
    author: Boolean(ctx.frontmatter.author),
    date: Boolean(ctx.frontmatter.date),
    dateDots: Boolean(dateDots),
    excerpt: Boolean(ctx.frontmatter.excerpt),
    eyecatch: Boolean(ctx.eyecatchUrl),
    categories: ctx.frontmatter.categories.length > 0,
    primaryCategory: Boolean(primaryCategory),
    tags: ctx.frontmatter.tags.length > 0,
    toc: Boolean(tocHtml),
  };

  let rendered = templateHtml;

  // Evaluate simple conditional blocks {{#key}}...{{/key}}
  rendered = rendered.replace(
    /\{\{#(\w+)\}\}([\s\S]*?)\{\{\/\1\}\}/g,
    (_match, key: string, inner: string) => {
      return truthyMap[key] ? inner : '';
    }
  );

  // Replace value placeholders
  const values: Record<string, string> = {
    title: escapeHtmlText(title),
    slug: escapeHtmlText(ctx.frontmatter.slug ?? ''),
    author: escapeHtmlText(ctx.frontmatter.author ?? ''),
    date: escapeHtmlText(ctx.frontmatter.date ?? ''),
    dateDots: escapeHtmlText(dateDots),
    excerpt: escapeHtmlText(ctx.frontmatter.excerpt ?? ''),
    primaryCategory: escapeHtmlText(primaryCategory),
    eyecatchUrl: escapeHtmlText(ctx.eyecatchUrl ?? ''),
    eyecatch: eyecatchHtml,
    cocoonEyecatch: cocoonEyecatchHtml,
    categories: categoriesHtml,
    cocoonCategories: cocoonCategoriesHtml,
    tags: tagsHtml,
    cocoonTags: cocoonTagsHtml,
    toc: tocHtml,
    content: ctx.contentHtml,
    contentWithToc: contentWithTocHtml,
    styles: ctx.stylesHtml,
    highlightCss: ctx.highlightCss,
  };

  rendered = rendered.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    return key in values ? values[key] : match;
  });

  return rendered;
}
