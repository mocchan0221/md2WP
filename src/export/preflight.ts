import * as fs from 'fs';
import * as path from 'path';
import { extractBodyImages, isRemoteImageUrl, resolveLocalImagePath } from '../markdown/images';
import {
  FrontmatterData,
  ParsedDocument,
  PreflightIssue,
  PreflightOptions,
  PreflightResult,
  ResolvedImageMapping,
} from '../types';

function isFieldPresent(frontmatter: FrontmatterData, fieldName: string): boolean {
  switch (fieldName) {
    case 'title':
      return Boolean(frontmatter.title && frontmatter.title.trim().length > 0);
    case 'slug':
      return Boolean(frontmatter.slug && frontmatter.slug.trim().length > 0);
    case 'categories':
      return frontmatter.categories.length > 0;
    case 'tags':
      return frontmatter.tags.length > 0;
    case 'eyecatch':
      return Boolean(frontmatter.eyecatch && frontmatter.eyecatch.trim().length > 0);
    case 'author':
      return Boolean(frontmatter.author && frontmatter.author.trim().length > 0);
    case 'date':
      return Boolean(frontmatter.date && frontmatter.date.trim().length > 0);
    case 'excerpt':
      return Boolean(frontmatter.excerpt && frontmatter.excerpt.trim().length > 0);
    case 'status':
      return Boolean(frontmatter.status && frontmatter.status.trim().length > 0);
    default: {
      const value = frontmatter.raw[fieldName];
      if (Array.isArray(value)) {
        return value.length > 0;
      }
      return value !== undefined && value !== null && String(value).trim().length > 0;
    }
  }
}

function sanitizeBundleFilename(originalBasename: string): string {
  const parsed = path.parse(originalBasename);
  const safeName = parsed.name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, '-')
    .trim();
  const safeExt = parsed.ext.replace(/[<>:"/\\|?*\x00-\x1f]/g, '');
  return `${safeName || 'image'}${safeExt}`;
}

function normalizePathKey(resolvedPath: string): string {
  const normalized = path.normalize(resolvedPath);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function allocateUniqueFilename(
  candidateFilename: string,
  usedFilenames: Set<string>
): { filename: string; deduplicated: boolean } {
  const lower = candidateFilename.toLowerCase();
  if (!usedFilenames.has(lower)) {
    usedFilenames.add(lower);
    return { filename: candidateFilename, deduplicated: false };
  }

  const parsed = path.parse(candidateFilename);
  let counter = 2;
  while (true) {
    const next = `${parsed.name}-${counter}${parsed.ext}`;
    if (!usedFilenames.has(next.toLowerCase())) {
      usedFilenames.add(next.toLowerCase());
      return { filename: next, deduplicated: true };
    }
    counter++;
  }
}

export function runPreflight(
  parsedDoc: ParsedDocument,
  markdownFilePath: string,
  options: PreflightOptions
): PreflightResult {
  const issues: PreflightIssue[] = [];
  const baseDir = path.dirname(markdownFilePath);
  const { frontmatter } = parsedDoc;

  // 1. Frontmatter syntax & existence
  if (frontmatter.parseError) {
    issues.push({
      severity: 'error',
      code: 'FRONTMATTER_PARSE_ERROR',
      message: frontmatter.parseError,
      line: 1,
    });
  } else if (!parsedDoc.hasFrontmatter) {
    issues.push({
      severity: 'warning',
      code: 'FRONTMATTER_MISSING',
      message: 'YAML Frontmatter がありません。先頭に `---` ブロックでタイトルやタグを記述すると便利です。',
      line: 1,
    });
  }

  // 2. Required fields
  for (const field of options.requiredFields) {
    if (!isFieldPresent(frontmatter, field)) {
      issues.push({
        severity: 'error',
        code: 'REQUIRED_FIELD_MISSING',
        message: `必須の Frontmatter 項目 "${field}" が未設定です。`,
        line: 1,
      });
    }
  }

  // 3. Recommended fields
  for (const field of options.recommendedFields) {
    if (options.requiredFields.includes(field)) {
      continue;
    }
    if (!isFieldPresent(frontmatter, field)) {
      issues.push({
        severity: 'warning',
        code: 'RECOMMENDED_FIELD_MISSING',
        message: `推奨の Frontmatter 項目 "${field}" が未設定です。`,
        line: 1,
      });
    }
  }

  // 4. Slug format check
  if (frontmatter.slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(frontmatter.slug)) {
    issues.push({
      severity: 'warning',
      code: 'SLUG_FORMAT_WARNING',
      message: `slug "${frontmatter.slug}" は半角英小文字・数字・ハイフンの形式が推奨されます。`,
      line: 1,
    });
  }

  // 5. Empty body check
  if (parsedDoc.body.trim().length === 0) {
    issues.push({
      severity: 'error',
      code: 'EMPTY_BODY',
      message: '記事本文が空です。',
      line: parsedDoc.bodyStartLine + 1,
    });
  }

  // 6. Resolve & verify images (eyecatch + body)
  const imageMappings: ResolvedImageMapping[] = [];
  const resolvedToMapping = new Map<string, ResolvedImageMapping>();
  const rawPathToBundlePath = new Map<string, string>();
  const usedFilenames = new Set<string>();
  const seenRemoteUrls = new Set<string>();

  const registerLocalImage = (
    rawPath: string,
    resolvedPath: string,
    isEyecatch: boolean,
    line?: number
  ): ResolvedImageMapping | undefined => {
    const exists = fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isFile();
    if (!exists) {
      issues.push({
        severity: 'error',
        code: isEyecatch ? 'MISSING_EYECATCH_IMAGE' : 'MISSING_BODY_IMAGE',
        message: isEyecatch
          ? `アイキャッチ画像が見つかりません: ${rawPath}`
          : `本文内の画像が見つかりません: ${rawPath}`,
        line,
        detail: resolvedPath,
      });
      return undefined;
    }

    const key = normalizePathKey(resolvedPath);
    const existing = resolvedToMapping.get(key);
    if (existing) {
      if (isEyecatch) {
        existing.isEyecatch = true;
      }
      rawPathToBundlePath.set(rawPath, existing.bundleRelativePath);
      return existing;
    }

    const sanitized = sanitizeBundleFilename(path.basename(resolvedPath));
    const { filename, deduplicated } = allocateUniqueFilename(sanitized, usedFilenames);
    if (deduplicated) {
      issues.push({
        severity: 'info',
        code: 'DUPLICATE_IMAGE_BASENAME',
        message: `同名の画像ファイルが複数あるため "${filename}" としてリネームして同梱します。`,
        line,
        detail: resolvedPath,
      });
    }

    const mapping: ResolvedImageMapping = {
      rawPath,
      resolvedPath,
      bundleRelativePath: `./images/${filename}`,
      zipEntryPath: `images/${filename}`,
      isEyecatch,
    };
    resolvedToMapping.set(key, mapping);
    rawPathToBundlePath.set(rawPath, mapping.bundleRelativePath);
    imageMappings.push(mapping);
    return mapping;
  };

  let eyecatchMapping: ResolvedImageMapping | undefined;
  if (frontmatter.eyecatch) {
    if (isRemoteImageUrl(frontmatter.eyecatch)) {
      if (!seenRemoteUrls.has(frontmatter.eyecatch)) {
        seenRemoteUrls.add(frontmatter.eyecatch);
        issues.push({
          severity: 'info',
          code: 'REMOTE_EYECATCH',
          message: `アイキャッチ画像は外部URLのため ZIP には同梱されません: ${frontmatter.eyecatch}`,
          line: 1,
        });
      }
    } else {
      const resolved = resolveLocalImagePath(frontmatter.eyecatch, baseDir);
      eyecatchMapping = registerLocalImage(frontmatter.eyecatch, resolved, true, 1);
    }
  }

  const bodyImages = extractBodyImages(parsedDoc.body, baseDir, parsedDoc.bodyStartLine);
  for (const img of bodyImages) {
    if (img.isRemote) {
      if (!seenRemoteUrls.has(img.rawPath)) {
        seenRemoteUrls.add(img.rawPath);
        issues.push({
          severity: 'info',
          code: 'REMOTE_IMAGE',
          message: `外部URLの画像は ZIP には同梱されません: ${img.rawPath}`,
          line: img.line,
        });
      }
      continue;
    }
    if (img.resolvedPath) {
      registerLocalImage(img.rawPath, img.resolvedPath, false, img.line);
    }
  }

  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  const infos = issues.filter((i) => i.severity === 'info');

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    infos,
    issues,
    imageMappings,
    eyecatchMapping,
    rawPathToBundlePath,
  };
}
