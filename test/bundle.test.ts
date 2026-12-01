import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import JSZip from 'jszip';
import { runPreflight } from '../src/export/preflight';
import { exportPostBundleToFile, resolveOutputFilename } from '../src/export/zipExporter';
import { parseMarkdownDocument } from '../src/markdown/frontmatter';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'md2wp-export-test-'));
}

describe('preflight and ZIP bundle export', () => {
  it('exports meta.json, rewritten content.md, and deduplicated images/ into a ZIP', async () => {
    const tmp = makeTempDir();
    const dirA = path.join(tmp, 'assets', 'a');
    const dirB = path.join(tmp, 'assets', 'b');
    fs.mkdirSync(dirA, { recursive: true });
    fs.mkdirSync(dirB, { recursive: true });

    const eyecatchBytes = Buffer.from('FAKE_PNG_EYECATCH');
    const imgABytes = Buffer.from('FAKE_PNG_A');
    const imgBBytes = Buffer.from('FAKE_PNG_B');
    const unusedBytes = Buffer.from('SHOULD_NOT_BE_PACKED');

    fs.writeFileSync(path.join(dirA, 'eyecatch.png'), eyecatchBytes);
    fs.writeFileSync(path.join(dirA, 'shot.png'), imgABytes);
    fs.writeFileSync(path.join(dirB, 'shot.png'), imgBBytes);
    fs.writeFileSync(path.join(dirA, 'unused.png'), unusedBytes);

    const mdPath = path.join(tmp, 'my-post.md');
    const mdContent = [
      '---',
      'title: "ZIP 出力テスト"',
      'slug: zip-export-test',
      'categories: [Dev]',
      'tags: [WordPress, ZIP]',
      'eyecatch: ./assets/a/eyecatch.png',
      'author: Tester',
      'date: 2026-12-01',
      'customNote: "keep-me"',
      '---',
      '',
      '本文開始。',
      '',
      '![Shot A](./assets/a/shot.png)',
      '![Shot A Again](./assets/a/shot.png)',
      '<img src="./assets/b/shot.png" alt="Shot B" />',
      '![External](https://example.com/logo.png)',
      '',
      '```md',
      '![CodeExample](./assets/a/does-not-exist.png)',
      '```',
    ].join('\n');
    fs.writeFileSync(mdPath, mdContent, 'utf8');

    const zipPath = path.join(tmp, 'out', 'zip-export-test.zip');

    try {
      const parsed = parseMarkdownDocument(mdContent);
      const result = await exportPostBundleToFile(parsed, mdPath, zipPath, {
        defaultStatus: 'pending',
      });

      assert.equal(result.preflight.ok, true);
      assert.equal(result.preflight.errors.length, 0);
      assert.equal(result.imageCount, 3);
      assert.ok(fs.existsSync(zipPath));

      const loadedZip = await JSZip.loadAsync(fs.readFileSync(zipPath));
      const entryNames = Object.keys(loadedZip.files).sort();

      assert.deepEqual(entryNames, [
        'content.md',
        'images/',
        'images/eyecatch.png',
        'images/shot-2.png',
        'images/shot.png',
        'meta.json',
      ]);

      const metaStr = await loadedZip.file('meta.json')!.async('string');
      const meta = JSON.parse(metaStr);
      assert.equal(meta.schemaVersion, '1.0');
      assert.equal(meta.title, 'ZIP 出力テスト');
      assert.equal(meta.slug, 'zip-export-test');
      assert.equal(meta.status, 'pending');
      assert.equal(meta.eyecatch, './images/eyecatch.png');
      assert.deepEqual(meta.images, [
        './images/eyecatch.png',
        './images/shot.png',
        './images/shot-2.png',
      ]);
      assert.deepEqual(meta.extra, { customNote: 'keep-me' });

      const contentMd = await loadedZip.file('content.md')!.async('string');
      assert.ok(contentMd.includes('![Shot A](./images/shot.png)'));
      assert.ok(contentMd.includes('![Shot A Again](./images/shot.png)'));
      assert.ok(contentMd.includes('<img src="./images/shot-2.png" alt="Shot B" />'));
      assert.ok(contentMd.includes('![External](https://example.com/logo.png)'));
      assert.ok(contentMd.includes('![CodeExample](./assets/a/does-not-exist.png)'));

      const packedA = await loadedZip.file('images/shot.png')!.async('nodebuffer');
      const packedB = await loadedZip.file('images/shot-2.png')!.async('nodebuffer');
      assert.deepEqual(packedA, imgABytes);
      assert.deepEqual(packedB, imgBBytes);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('reports missing required fields and missing images with line numbers in preflight', () => {
    const tmp = makeTempDir();
    const mdPath = path.join(tmp, 'broken.md');
    const md = [
      '---',
      'slug: Invalid Slug!',
      'eyecatch: ./missing-cover.png',
      '---',
      '',
      'Line 6 text',
      '![Missing](./missing-body.png)',
    ].join('\n');

    try {
      const parsed = parseMarkdownDocument(md);
      const preflight = runPreflight(parsed, mdPath, {
        requiredFields: ['title'],
        recommendedFields: ['slug', 'categories', 'tags', 'eyecatch'],
      });

      assert.equal(preflight.ok, false);
      const errorCodes = preflight.errors.map((e) => e.code);
      assert.ok(errorCodes.includes('REQUIRED_FIELD_MISSING'));
      assert.ok(errorCodes.includes('MISSING_EYECATCH_IMAGE'));
      assert.ok(errorCodes.includes('MISSING_BODY_IMAGE'));

      const bodyErr = preflight.errors.find((e) => e.code === 'MISSING_BODY_IMAGE');
      assert.equal(bodyErr?.line, 7);

      const warnCodes = preflight.warnings.map((w) => w.code);
      assert.ok(warnCodes.includes('SLUG_FORMAT_WARNING'));
      assert.ok(warnCodes.includes('RECOMMENDED_FIELD_MISSING'));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('resolves output filename pattern safely', () => {
    const date = new Date(2026, 11, 1);
    const filename = resolveOutputFilename('{date}_{slug}.zip', 'my-post', '/a/b/draft.md', date);
    assert.equal(filename, '2026-12-01_my-post.zip');
  });
});
