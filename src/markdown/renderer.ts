import MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token.mjs';
import hljs from 'highlight.js';

export interface HeadingItem {
  level: number;
  text: string;
  id: string;
}

export interface RenderMarkdownOptions {
  /** 0-based line offset of body in original .md file (for scroll sync) */
  bodyStartLine?: number;
  /** Optional hook to rewrite image src attributes (e.g. local path -> Webview URI) */
  resolveImageSrc?: (rawSrc: string) => string;
  /** Emit WordPress Gutenberg block classes & figure wrappers (wp-block-*) */
  wordpressBlocks?: boolean;
  /** Convert single '\n' in paragraphs into <br> (defaults to true to match WordPress) */
  breaks?: boolean;
}

export interface RenderedMarkdownResult {
  html: string;
  headings: HeadingItem[];
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Lightweight GFM task list plugin for markdown-it (`- [ ] item` / `- [x] item`).
 */
function taskListPlugin(md: MarkdownIt): void {
  md.core.ruler.after('inline', 'md2wp_task_lists', (state) => {
    const tokens = state.tokens;
    for (let i = 2; i < tokens.length; i++) {
      const token = tokens[i];
      if (token.type !== 'inline' || !token.children || token.children.length === 0) {
        continue;
      }
      const prev = tokens[i - 1];
      const prevPrev = tokens[i - 2];
      if (prev.type !== 'paragraph_open' || prevPrev.type !== 'list_item_open') {
        continue;
      }

      const firstChild = token.children[0];
      if (firstChild.type !== 'text') {
        continue;
      }

      const taskMatch = firstChild.content.match(/^\[([ xX])\]\s+/);
      if (!taskMatch) {
        continue;
      }

      const checked = taskMatch[1].toLowerCase() === 'x';
      firstChild.content = firstChild.content.slice(taskMatch[0].length);

      const checkboxToken = new state.Token('html_inline', '', 0);
      checkboxToken.content = `<input class="task-list-item-checkbox" type="checkbox" disabled${
        checked ? ' checked' : ''
      } /> `;
      token.children.unshift(checkboxToken);

      prevPrev.attrJoin('class', 'task-list-item');
    }
  });
}

function isStandaloneImageParagraph(tokens: Token[], openIndex: number): Token | undefined {
  if (openIndex + 2 >= tokens.length) {
    return undefined;
  }
  const open = tokens[openIndex];
  const inline = tokens[openIndex + 1];
  const close = tokens[openIndex + 2];
  if (
    open.type !== 'paragraph_open' ||
    inline.type !== 'inline' ||
    close.type !== 'paragraph_close' ||
    !inline.children
  ) {
    return undefined;
  }
  // Must be outside of list items/tight paragraphs? Even standalone images inside paragraphs work cleanly
  const nonEmpty = inline.children.filter(
    (c) => !(c.type === 'text' && c.content.trim().length === 0)
  );
  if (nonEmpty.length === 1 && nonEmpty[0].type === 'image') {
    return nonEmpty[0];
  }
  return undefined;
}

function injectSourceLineAttr(token: Token, bodyStartLine: number): void {
  if (token.map && token.map.length > 0) {
    token.attrSet('data-source-line', String(token.map[0] + bodyStartLine));
  }
}

export function renderMarkdownWithMetadata(
  markdownBody: string,
  options: RenderMarkdownOptions = {}
): RenderedMarkdownResult {
  const bodyStartLine = options.bodyStartLine ?? 0;
  const resolveImageSrc = options.resolveImageSrc;
  const wordpressBlocks = options.wordpressBlocks ?? false;
  const headings: HeadingItem[] = [];

  const preClass = wordpressBlocks ? 'wp-block-code hljs' : 'hljs';

  const md = new MarkdownIt({
    html: true,
    linkify: true,
    typographer: false,
    breaks: options.breaks ?? true,
    highlight: (code: string, lang: string): string => {
      const normalizedLang = lang.trim().split(/\s+/)[0].toLowerCase();
      if (normalizedLang && hljs.getLanguage(normalizedLang)) {
        try {
          const highlighted = hljs.highlight(code, {
            language: normalizedLang,
            ignoreIllegals: true,
          }).value;
          return `<pre class="${preClass}"><code class="language-${escapeHtml(normalizedLang)}">${highlighted}</code></pre>`;
        } catch {
          // Fall through to plain escaped code block
        }
      }
      return `<pre class="${preClass}"><code>${escapeHtml(code)}</code></pre>`;
    },
  });

  md.use(taskListPlugin);

  // Extract headings, assign tocN IDs, and optionally apply WordPress Gutenberg block classes
  md.core.ruler.after('md2wp_task_lists', 'md2wp_headings_and_blocks', (state) => {
    const tokens = state.tokens;
    let tocCounter = 0;

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];

      if (token.type === 'heading_open' && i + 1 < tokens.length) {
        const level = Number(token.tag.slice(1));
        const inlineToken = tokens[i + 1];
        if (wordpressBlocks) {
          token.attrJoin('class', 'wp-block-heading');
        }
        if (inlineToken && inlineToken.type === 'inline') {
          const plainText = (inlineToken.children ?? [])
            .filter((child) => child.type === 'text' || child.type === 'code_inline')
            .map((child) => child.content)
            .join('')
            .trim();

          if (level >= 2 && level <= 3 && plainText.length > 0) {
            tocCounter++;
            const id = `toc${tocCounter}`;
            token.attrSet('id', id);
            headings.push({ level, text: plainText, id });
          }
        }
        continue;
      }

      if (!wordpressBlocks) {
        continue;
      }

      if (token.type === 'paragraph_open') {
        const imgToken = isStandaloneImageParagraph(tokens, i);
        if (imgToken) {
          token.tag = 'figure';
          token.attrJoin('class', 'wp-block-image size-large');
          const title = imgToken.attrGet('title');
          const closeToken = tokens[i + 2];
          closeToken.tag = 'figure';
          if (title && title.trim().length > 0) {
            const captionToken = new state.Token('html_inline', '', 0);
            captionToken.content = `<figcaption class="wp-element-caption">${escapeHtml(title.trim())}</figcaption>`;
            tokens[i + 1].children?.push(captionToken);
          }
        } else {
          token.attrJoin('class', 'wp-block-paragraph');
        }
      } else if (token.type === 'bullet_list_open' || token.type === 'ordered_list_open') {
        token.attrJoin('class', 'wp-block-list');
      } else if (token.type === 'blockquote_open') {
        token.attrJoin('class', 'wp-block-quote');
      } else if (token.type === 'hr') {
        token.attrJoin('class', 'wp-block-separator has-alpha-channel-opacity');
      }
    }
  });

  // Add data-source-line to block tokens for preview scroll synchronization
  const blockRuleNames = [
    'paragraph_open',
    'heading_open',
    'bullet_list_open',
    'ordered_list_open',
    'blockquote_open',
    'hr',
  ] as const;

  for (const ruleName of blockRuleNames) {
    const defaultRule =
      md.renderer.rules[ruleName] ??
      ((tokens, idx, opts, _env, self) => self.renderToken(tokens, idx, opts));
    md.renderer.rules[ruleName] = (tokens, idx, opts, env, self) => {
      injectSourceLineAttr(tokens[idx], bodyStartLine);
      return defaultRule(tokens, idx, opts, env, self);
    };
  }

  // Table open/close: optionally wrap in <figure class="wp-block-table">
  const defaultTableOpen =
    md.renderer.rules.table_open ??
    ((tokens, idx, opts, _env, self) => self.renderToken(tokens, idx, opts));
  const defaultTableClose =
    md.renderer.rules.table_close ??
    ((tokens, idx, opts, _env, self) => self.renderToken(tokens, idx, opts));

  md.renderer.rules.table_open = (tokens, idx, opts, env, self) => {
    if (wordpressBlocks) {
      const map = tokens[idx].map;
      const lineAttr = map && map.length > 0 ? ` data-source-line="${map[0] + bodyStartLine}"` : '';
      return `<figure class="wp-block-table"${lineAttr}>${defaultTableOpen(tokens, idx, opts, env, self)}`;
    }
    injectSourceLineAttr(tokens[idx], bodyStartLine);
    return defaultTableOpen(tokens, idx, opts, env, self);
  };

  md.renderer.rules.table_close = (tokens, idx, opts, env, self) => {
    const rendered = defaultTableClose(tokens, idx, opts, env, self);
    return wordpressBlocks ? `${rendered}</figure>` : rendered;
  };

  const defaultFence =
    md.renderer.rules.fence ??
    ((tokens, idx, opts, _env, self) => self.renderToken(tokens, idx, opts));
  md.renderer.rules.fence = (tokens, idx, opts, env, self) => {
    const html = defaultFence(tokens, idx, opts, env, self);
    const map = tokens[idx].map;
    if (map && map.length > 0) {
      const lineAttr = ` data-source-line="${map[0] + bodyStartLine}"`;
      return html.replace(/^<pre\b/, `<pre${lineAttr}`);
    }
    return html;
  };

  // Rewrite image src in Markdown image tokens
  if (resolveImageSrc) {
    const defaultImageRule =
      md.renderer.rules.image ??
      ((tokens, idx, opts, _env, self) => self.renderToken(tokens, idx, opts));
    md.renderer.rules.image = (tokens, idx, opts, env, self) => {
      const token = tokens[idx];
      const srcAttr = token.attrGet('src');
      if (srcAttr) {
        token.attrSet('src', resolveImageSrc(srcAttr));
      }
      return defaultImageRule(tokens, idx, opts, env, self);
    };

    const rewriteHtmlImg = (html: string): string =>
      html.replace(/(<img\b[^>]*?\bsrc\s*=\s*)(["'])([^"']+)\2/gi, (_m, prefix, quote, src) => {
        return `${prefix}${quote}${resolveImageSrc(src)}${quote}`;
      });

    const defaultHtmlBlock =
      md.renderer.rules.html_block ?? ((tokens, idx) => tokens[idx].content);
    md.renderer.rules.html_block = (tokens, idx, opts, env, self) => {
      return rewriteHtmlImg(defaultHtmlBlock(tokens, idx, opts, env, self));
    };

    const defaultHtmlInline =
      md.renderer.rules.html_inline ?? ((tokens, idx) => tokens[idx].content);
    md.renderer.rules.html_inline = (tokens, idx, opts, env, self) => {
      return rewriteHtmlImg(defaultHtmlInline(tokens, idx, opts, env, self));
    };
  }

  const html = md.render(markdownBody);
  return { html, headings };
}

export function renderMarkdownToHtml(
  markdownBody: string,
  options: RenderMarkdownOptions = {}
): string {
  return renderMarkdownWithMetadata(markdownBody, options).html;
}

/**
 * Generates Cocoon-compatible numbered Table of Contents HTML from H2/H3 headings.
 */
export function buildTocHtml(headings: HeadingItem[]): string {
  if (headings.length < 2) {
    return '';
  }

  const items: string[] = [];
  let i = 0;
  while (i < headings.length) {
    const h = headings[i];
    if (h.level === 2) {
      const children: HeadingItem[] = [];
      let j = i + 1;
      while (j < headings.length && headings[j].level > 2) {
        children.push(headings[j]);
        j++;
      }
      const subHtml =
        children.length > 0
          ? `<ol>${children
              .map((c) => `<li><a href="#${escapeHtml(c.id)}">${escapeHtml(c.text)}</a></li>`)
              .join('')}</ol>`
          : '';
      items.push(`<li><a href="#${escapeHtml(h.id)}">${escapeHtml(h.text)}</a>${subHtml}</li>`);
      i = j;
    } else {
      items.push(`<li><a href="#${escapeHtml(h.id)}">${escapeHtml(h.text)}</a></li>`);
      i++;
    }
  }

  return `<div id="toc" class="toc tnt-number toc-center border-element">
  <input type="checkbox" class="toc-checkbox" id="toc-checkbox-1" checked />
  <label class="toc-title" for="toc-checkbox-1">目次</label>
  <div class="toc-content">
    <ol class="toc-list open">${items.join('')}</ol>
  </div>
</div>`;
}
