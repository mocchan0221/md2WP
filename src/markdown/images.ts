import * as path from 'path';
import { ImageReference } from '../types';

export function isRemoteImageUrl(rawPath: string): boolean {
  const trimmed = rawPath.trim();
  return (
    /^https?:\/\//i.test(trimmed) ||
    /^data:/i.test(trimmed) ||
    /^\/\//.test(trimmed) ||
    /^blob:/i.test(trimmed)
  );
}

/**
 * Strips query string and hash fragment, and decodes URI encoding for local file resolution.
 */
export function resolveLocalImagePath(rawPath: string, baseDir: string): string {
  let clean = rawPath.trim();
  if (clean.startsWith('<') && clean.endsWith('>')) {
    clean = clean.slice(1, -1).trim();
  }
  const withoutFragment = clean.split('#')[0].split('?')[0];
  let decoded = withoutFragment;
  try {
    decoded = decodeURIComponent(withoutFragment);
  } catch {
    decoded = withoutFragment;
  }
  return path.isAbsolute(decoded) ? path.normalize(decoded) : path.resolve(baseDir, decoded);
}

interface TextSegment {
  text: string;
  isCode: boolean;
  startLine: number;
}

/**
 * Splits Markdown text into alternating non-code and code segments so fenced code blocks
 * and inline code spans are never misidentified as image links or mutated during export.
 */
function splitMarkdownByCode(body: string, bodyStartLine: number): TextSegment[] {
  const segments: TextSegment[] = [];
  const lines = body.split(/\r?\n/);

  let inFence = false;
  let fenceChar = '';
  let fenceLength = 0;

  let currentText = '';
  let currentIsCode = false;
  let currentStartLine = bodyStartLine + 1;

  const flush = (nextIsCode: boolean, nextLine: number) => {
    if (currentText.length > 0) {
      segments.push({
        text: currentText,
        isCode: currentIsCode,
        startLine: currentStartLine,
      });
      currentText = '';
    }
    currentIsCode = nextIsCode;
    currentStartLine = nextLine;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lineNumber = bodyStartLine + i + 1;
    const suffix = i < lines.length - 1 ? '\n' : '';

    if (!inFence) {
      const openMatch = line.match(/^[ ]{0,3}(`{3,}|~{3,})/);
      if (openMatch) {
        const marker = openMatch[1];
        const char = marker[0];
        // Backtick info strings cannot contain backticks per CommonMark
        const rest = line.slice(openMatch[0].length);
        if (char !== '`' || !rest.includes('`')) {
          flush(true, lineNumber);
          inFence = true;
          fenceChar = char;
          fenceLength = marker.length;
          currentText += line + suffix;
          continue;
        }
      }
      if (currentIsCode) {
        flush(false, lineNumber);
      }
      // Split inline code spans within non-fenced lines
      const inlineParts = splitInlineCode(line + suffix, lineNumber);
      for (const part of inlineParts) {
        if (part.isCode === currentIsCode) {
          currentText += part.text;
        } else {
          flush(part.isCode, part.startLine);
          currentText += part.text;
        }
      }
    } else {
      currentText += line + suffix;
      const closeRegex = new RegExp(`^[ ]{0,3}${fenceChar}{${fenceLength},}[ \\t]*$`);
      if (closeRegex.test(line)) {
        inFence = false;
        fenceChar = '';
        fenceLength = 0;
        flush(false, lineNumber + 1);
      }
    }
  }

  if (currentText.length > 0) {
    segments.push({
      text: currentText,
      isCode: currentIsCode,
      startLine: currentStartLine,
    });
  }

  return segments;
}

function splitInlineCode(lineText: string, lineNumber: number): TextSegment[] {
  const result: TextSegment[] = [];
  let i = 0;
  let plainStart = 0;

  while (i < lineText.length) {
    if (lineText[i] === '`') {
      let tickEnd = i;
      while (tickEnd < lineText.length && lineText[tickEnd] === '`') {
        tickEnd++;
      }
      const tickCount = tickEnd - i;
      const delimiter = '`'.repeat(tickCount);

      // Search for matching closing run of exact length
      let searchIdx = tickEnd;
      let closeIdx = -1;
      while (searchIdx < lineText.length) {
        const found = lineText.indexOf(delimiter, searchIdx);
        if (found === -1) {
          break;
        }
        const beforeIsTick = found > 0 && lineText[found - 1] === '`';
        const afterIsTick =
          found + tickCount < lineText.length && lineText[found + tickCount] === '`';
        if (!beforeIsTick && !afterIsTick) {
          closeIdx = found;
          break;
        }
        searchIdx = found + 1;
      }

      if (closeIdx !== -1) {
        if (i > plainStart) {
          result.push({
            text: lineText.slice(plainStart, i),
            isCode: false,
            startLine: lineNumber,
          });
        }
        result.push({
          text: lineText.slice(i, closeIdx + tickCount),
          isCode: true,
          startLine: lineNumber,
        });
        i = closeIdx + tickCount;
        plainStart = i;
        continue;
      }

      i = tickEnd;
      continue;
    }
    i++;
  }

  if (plainStart < lineText.length) {
    result.push({
      text: lineText.slice(plainStart),
      isCode: false,
      startLine: lineNumber,
    });
  }

  return result;
}

function countNewlinesBefore(text: string, index: number): number {
  let count = 0;
  for (let i = 0; i < index; i++) {
    if (text[i] === '\n') {
      count++;
    }
  }
  return count;
}

/**
 * Finds all reference labels actually used by Markdown image syntax:
 *   ![alt][label] or ![label][] or ![label]
 */
function findUsedImageRefLabels(segments: TextSegment[]): Set<string> {
  const labels = new Set<string>();
  const fullOrCollapsed = /!\[([^\]]*)\]\[([^\]]*)\]/g;
  const shortcut = /!\[([^\]]+)\](?!\s*[\(\[])/g;

  for (const seg of segments) {
    if (seg.isCode) {
      continue;
    }
    let m: RegExpExecArray | null;
    fullOrCollapsed.lastIndex = 0;
    while ((m = fullOrCollapsed.exec(seg.text)) !== null) {
      const label = (m[2] || m[1]).trim().toLowerCase();
      if (label) {
        labels.add(label);
      }
    }
    shortcut.lastIndex = 0;
    while ((m = shortcut.exec(seg.text)) !== null) {
      const label = m[1].trim().toLowerCase();
      if (label) {
        labels.add(label);
      }
    }
  }
  return labels;
}

// Inline Markdown image: ![alt](<path> "title") or ![alt](path "title")
const MD_INLINE_IMAGE_RE =
  /(!\[[^\]]*\]\(\s*)(<[^>]+>|[^\s\)]+)(\s*(?:"[^"]*"|'[^']*'|\([^)]*\))?\s*\))/g;

// Reference definition: [label]: <path> "title" or [label]: path "title"
const MD_REF_DEF_RE =
  /(^[ ]{0,3}\[([^\]]+)\]:[ \t]*)(<[^>]+>|\S+)([ \t]*(?:"[^"]*"|'[^']*'|\([^)]*\))?[ \t]*$)/gm;

// HTML <img ... src="..." ...>
const HTML_IMG_SRC_RE = /(<img\b[^>]*?\bsrc\s*=\s*)(["'])([^"']+)\2/gi;

function unwrapAngleBrackets(raw: string): { path: string; wrapped: boolean } {
  if (raw.startsWith('<') && raw.endsWith('>')) {
    return { path: raw.slice(1, -1), wrapped: true };
  }
  return { path: raw, wrapped: false };
}

/**
 * Extracts all image references from Markdown body (inline images, reference-style images,
 * and raw HTML <img> tags), skipping fenced and inline code.
 */
export function extractBodyImages(
  body: string,
  baseDir: string,
  bodyStartLine: number
): ImageReference[] {
  const segments = splitMarkdownByCode(body, bodyStartLine);
  const usedImageRefLabels = findUsedImageRefLabels(segments);
  const refs: ImageReference[] = [];

  for (const seg of segments) {
    if (seg.isCode) {
      continue;
    }

    const segRefs: Array<{ offset: number; ref: ImageReference }> = [];
    let match: RegExpExecArray | null;

    MD_INLINE_IMAGE_RE.lastIndex = 0;
    while ((match = MD_INLINE_IMAGE_RE.exec(seg.text)) !== null) {
      const { path: rawPath } = unwrapAngleBrackets(match[2]);
      const line = seg.startLine + countNewlinesBefore(seg.text, match.index);
      const remote = isRemoteImageUrl(rawPath);
      segRefs.push({
        offset: match.index,
        ref: {
          rawPath,
          source: 'markdown',
          resolvedPath: remote ? undefined : resolveLocalImagePath(rawPath, baseDir),
          isRemote: remote,
          line,
        },
      });
    }

    MD_REF_DEF_RE.lastIndex = 0;
    while ((match = MD_REF_DEF_RE.exec(seg.text)) !== null) {
      const label = match[2].trim().toLowerCase();
      if (!usedImageRefLabels.has(label)) {
        continue;
      }
      const { path: rawPath } = unwrapAngleBrackets(match[3]);
      const line = seg.startLine + countNewlinesBefore(seg.text, match.index);
      const remote = isRemoteImageUrl(rawPath);
      segRefs.push({
        offset: match.index,
        ref: {
          rawPath,
          source: 'reference',
          resolvedPath: remote ? undefined : resolveLocalImagePath(rawPath, baseDir),
          isRemote: remote,
          line,
        },
      });
    }

    HTML_IMG_SRC_RE.lastIndex = 0;
    while ((match = HTML_IMG_SRC_RE.exec(seg.text)) !== null) {
      const rawPath = match[3];
      const line = seg.startLine + countNewlinesBefore(seg.text, match.index);
      const remote = isRemoteImageUrl(rawPath);
      segRefs.push({
        offset: match.index,
        ref: {
          rawPath,
          source: 'html',
          resolvedPath: remote ? undefined : resolveLocalImagePath(rawPath, baseDir),
          isRemote: remote,
          line,
        },
      });
    }

    segRefs.sort((a, b) => a.offset - b.offset);
    for (const item of segRefs) {
      refs.push(item.ref);
    }
  }

  return refs;
}

/**
 * Rewrites image paths in Markdown body (inline Markdown images, reference-style images,
 * and raw HTML <img> tags) without modifying anything inside code blocks or inline code.
 */
export function rewriteBodyImagePaths(
  body: string,
  replacer: (rawPath: string) => string | undefined,
  bodyStartLine = 0
): string {
  const segments = splitMarkdownByCode(body, bodyStartLine);
  const usedImageRefLabels = findUsedImageRefLabels(segments);

  const rewritten = segments.map((seg) => {
    if (seg.isCode) {
      return seg.text;
    }

    let text = seg.text;

    text = text.replace(MD_INLINE_IMAGE_RE, (full, prefix: string, rawTarget: string, suffix: string) => {
      const { path: rawPath, wrapped } = unwrapAngleBrackets(rawTarget);
      const next = replacer(rawPath);
      if (!next) {
        return full;
      }
      const formattedTarget = wrapped || /\s/.test(next) ? `<${next}>` : next;
      return `${prefix}${formattedTarget}${suffix}`;
    });

    text = text.replace(
      MD_REF_DEF_RE,
      (full, prefix: string, label: string, rawTarget: string, suffix: string) => {
        if (!usedImageRefLabels.has(label.trim().toLowerCase())) {
          return full;
        }
        const { path: rawPath, wrapped } = unwrapAngleBrackets(rawTarget);
        const next = replacer(rawPath);
        if (!next) {
          return full;
        }
        const formattedTarget = wrapped || /\s/.test(next) ? `<${next}>` : next;
        return `${prefix}${formattedTarget}${suffix}`;
      }
    );

    text = text.replace(HTML_IMG_SRC_RE, (full, prefix: string, quote: string, rawPath: string) => {
      const next = replacer(rawPath);
      if (!next) {
        return full;
      }
      return `${prefix}${quote}${next}${quote}`;
    });

    return text;
  });

  return rewritten.join('');
}
