import * as fs from 'fs';
import * as path from 'path';
import JSZip from 'jszip';
import { rewriteBodyImagePaths } from '../markdown/images';
import {
  BundleExportResult,
  MetaJson,
  ParsedDocument,
  PreflightOptions,
  PreflightResult,
} from '../types';
import { runPreflight } from './preflight';

export interface BuildBundleOptions {
  defaultStatus?: string;
  preflight?: PreflightResult;
  preflightOptions?: PreflightOptions;
  exportedAt?: Date;
}

export interface BuiltBundle {
  zipBuffer: Buffer;
  meta: MetaJson;
  contentMd: string;
  preflight: PreflightResult;
}

export function deriveFallbackSlug(markdownFilePath: string): string {
  const base = path.parse(markdownFilePath).name;
  const asciiSlug = base
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return asciiSlug || 'post';
}

export function sanitizeZipFilename(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = cleaned || 'post_bundle';
  return base.toLowerCase().endsWith('.zip') ? base : `${base}.zip`;
}

export function resolveOutputFilename(
  pattern: string,
  slug: string,
  markdownFilePath: string,
  now = new Date()
): string {
  const basename = path.parse(markdownFilePath).name;
  const dateStr = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-');

  const rawName = (pattern || '{slug}.zip')
    .replace(/\{slug\}/g, slug)
    .replace(/\{basename\}/g, basename)
    .replace(/\{date\}/g, dateStr);

  return sanitizeZipFilename(rawName);
}

/**
 * Builds the in-memory ZIP archive containing:
 *   - meta.json
 *   - content.md (with local image paths rewritten to ./images/<filename>)
 *   - images/<filename> (all referenced local images)
 */
export async function buildPostBundle(
  parsedDoc: ParsedDocument,
  markdownFilePath: string,
  options: BuildBundleOptions = {}
): Promise<BuiltBundle> {
  const preflight =
    options.preflight ??
    runPreflight(
      parsedDoc,
      markdownFilePath,
      options.preflightOptions ?? {
        requiredFields: ['title'],
        recommendedFields: ['slug', 'categories', 'tags', 'eyecatch'],
      }
    );

  const { frontmatter } = parsedDoc;
  const basename = path.parse(markdownFilePath).name;
  const title = frontmatter.title ?? basename;
  const slug = frontmatter.slug ?? deriveFallbackSlug(markdownFilePath);
  const status = frontmatter.status ?? options.defaultStatus ?? 'pending';

  // Rewrite all local image references in body Markdown to ./images/<filename>
  const rewrittenBody = rewriteBodyImagePaths(
    parsedDoc.body,
    (rawPath) => preflight.rawPathToBundlePath.get(rawPath),
    parsedDoc.bodyStartLine
  );
  const contentMd = rewrittenBody.replace(/\r\n/g, '\n').replace(/^\n+/, '');

  const eyecatchValue = preflight.eyecatchMapping
    ? preflight.eyecatchMapping.bundleRelativePath
    : (frontmatter.eyecatch ?? null);

  const meta: MetaJson = {
    schemaVersion: '1.0',
    title,
    slug,
    status,
    categories: frontmatter.categories,
    tags: frontmatter.tags,
    eyecatch: eyecatchValue,
    author: frontmatter.author ?? null,
    date: frontmatter.date ?? null,
    excerpt: frontmatter.excerpt ?? null,
    images: preflight.imageMappings.map((m) => m.bundleRelativePath),
    exportedAt: (options.exportedAt ?? new Date()).toISOString(),
    sourceFile: path.basename(markdownFilePath),
  };

  if (Object.keys(frontmatter.extra).length > 0) {
    meta.extra = frontmatter.extra;
  }

  const zip = new JSZip();
  zip.file('meta.json', `${JSON.stringify(meta, null, 2)}\n`);
  zip.file('content.md', contentMd.endsWith('\n') ? contentMd : `${contentMd}\n`);

  for (const mapping of preflight.imageMappings) {
    const fileData = fs.readFileSync(mapping.resolvedPath);
    zip.file(mapping.zipEntryPath, fileData);
  }

  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    zipBuffer,
    meta,
    contentMd,
    preflight,
  };
}

export async function exportPostBundleToFile(
  parsedDoc: ParsedDocument,
  markdownFilePath: string,
  targetZipPath: string,
  options: BuildBundleOptions = {}
): Promise<BundleExportResult> {
  const built = await buildPostBundle(parsedDoc, markdownFilePath, options);
  fs.mkdirSync(path.dirname(targetZipPath), { recursive: true });
  fs.writeFileSync(targetZipPath, built.zipBuffer);

  return {
    zipPath: targetZipPath,
    meta: built.meta,
    imageCount: built.preflight.imageMappings.length,
    byteLength: built.zipBuffer.byteLength,
    preflight: built.preflight,
  };
}
