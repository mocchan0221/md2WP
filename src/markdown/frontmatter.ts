import yaml from 'js-yaml';
import { FrontmatterData, ParsedDocument } from '../types';

const KNOWN_KEYS = new Set([
  'title',
  'slug',
  'categories',
  'category',
  'tags',
  'tag',
  'eyecatch',
  'featured_image',
  'featuredImage',
  'thumbnail',
  'cover',
  'author',
  'date',
  'excerpt',
  'description',
  'status',
]);

function createEmptyFrontmatter(parseError?: string): FrontmatterData {
  return {
    categories: [],
    tags: [],
    extra: {},
    raw: {},
    parseError,
  };
}

function asOptionalString(value: unknown): string | undefined {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getUTCFullYear();
    const month = String(value.getUTCMonth() + 1).padStart(2, '0');
    const day = String(value.getUTCDate()).padStart(2, '0');
    const isMidnightUtc =
      value.getUTCHours() === 0 &&
      value.getUTCMinutes() === 0 &&
      value.getUTCSeconds() === 0 &&
      value.getUTCMilliseconds() === 0;
    return isMidnightUtc ? `${year}-${month}-${day}` : value.toISOString();
  }
  const str = String(value).trim();
  return str.length > 0 ? str : undefined;
}

function asStringArray(value: unknown): string[] {
  if (value === null || value === undefined) {
    return [];
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => asOptionalString(item))
      .filter((item): item is string => Boolean(item));
  }
  if (typeof value === 'string') {
    return value
      .split(/[,、]/)
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
  }
  const single = asOptionalString(value);
  return single ? [single] : [];
}

/**
 * Parses leading YAML Frontmatter from a Markdown string.
 * Supports LF and CRLF line endings and gracefully captures YAML parse errors.
 */
export function parseMarkdownDocument(source: string): ParsedDocument {
  const normalized = source.replace(/^\uFEFF/, '');
  const lines = normalized.split(/\r?\n/);

  if (lines.length === 0 || lines[0].trim() !== '---') {
    return {
      frontmatter: createEmptyFrontmatter(),
      body: normalized,
      bodyStartLine: 0,
      hasFrontmatter: false,
    };
  }

  let closingLineIndex = -1;
  for (let i = 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed === '---' || trimmed === '...') {
      closingLineIndex = i;
      break;
    }
  }

  if (closingLineIndex === -1) {
    return {
      frontmatter: createEmptyFrontmatter('YAML Frontmatter is missing a closing "---" delimiter.'),
      body: normalized,
      bodyStartLine: 0,
      hasFrontmatter: true,
    };
  }

  const yamlText = lines.slice(1, closingLineIndex).join('\n');
  const bodyLines = lines.slice(closingLineIndex + 1);
  // Preserve line mapping: body begins immediately after closing delimiter
  const bodyStartLine = closingLineIndex + 1;
  const body = bodyLines.join('\n');

  if (yamlText.trim().length === 0) {
    return {
      frontmatter: createEmptyFrontmatter(),
      body,
      bodyStartLine,
      hasFrontmatter: true,
    };
  }

  let parsed: unknown;
  try {
    parsed = yaml.load(yamlText);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      frontmatter: createEmptyFrontmatter(`YAML Frontmatter parse error: ${message}`),
      body,
      bodyStartLine,
      hasFrontmatter: true,
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      frontmatter: createEmptyFrontmatter('YAML Frontmatter must be a key-value mapping object.'),
      body,
      bodyStartLine,
      hasFrontmatter: true,
    };
  }

  const raw = parsed as Record<string, unknown>;
  const extra: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!KNOWN_KEYS.has(key)) {
      extra[key] = value;
    }
  }

  const categories = asStringArray(raw.categories ?? raw.category);
  const tags = asStringArray(raw.tags ?? raw.tag);
  const eyecatch = asOptionalString(
    raw.eyecatch ?? raw.featured_image ?? raw.featuredImage ?? raw.thumbnail ?? raw.cover
  );

  const frontmatter: FrontmatterData = {
    title: asOptionalString(raw.title),
    slug: asOptionalString(raw.slug),
    categories,
    tags,
    eyecatch,
    author: asOptionalString(raw.author),
    date: asOptionalString(raw.date),
    excerpt: asOptionalString(raw.excerpt ?? raw.description),
    status: asOptionalString(raw.status),
    extra,
    raw,
  };

  return {
    frontmatter,
    body,
    bodyStartLine,
    hasFrontmatter: true,
  };
}
