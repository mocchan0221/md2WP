import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdownDocument } from '../src/markdown/frontmatter';

describe('parseMarkdownDocument', () => {
  it('parses standard YAML Frontmatter and computes bodyStartLine', () => {
    const md = [
      '---',
      'title: "テスト記事"',
      'slug: test-article',
      'categories:',
      '  - Tech',
      '  - WordPress',
      'tags: [Markdown, VSCode]',
      'eyecatch: ./images/eyecatch.png',
      'author: Taro',
      'date: 2026-12-01',
      'excerpt: サマリー文',
      'status: draft',
      'custom_field: 42',
      '---',
      '',
      '## 見出し',
      '本文テキスト',
    ].join('\n');

    const result = parseMarkdownDocument(md);
    assert.equal(result.hasFrontmatter, true);
    assert.equal(result.bodyStartLine, 14);
    assert.equal(result.frontmatter.parseError, undefined);
    assert.equal(result.frontmatter.title, 'テスト記事');
    assert.equal(result.frontmatter.slug, 'test-article');
    assert.deepEqual(result.frontmatter.categories, ['Tech', 'WordPress']);
    assert.deepEqual(result.frontmatter.tags, ['Markdown', 'VSCode']);
    assert.equal(result.frontmatter.eyecatch, './images/eyecatch.png');
    assert.equal(result.frontmatter.author, 'Taro');
    assert.equal(result.frontmatter.date, '2026-12-01');
    assert.equal(result.frontmatter.excerpt, 'サマリー文');
    assert.equal(result.frontmatter.status, 'draft');
    assert.deepEqual(result.frontmatter.extra, { custom_field: 42 });
    assert.ok(result.body.includes('## 見出し'));
  });

  it('supports aliases and comma-separated tags/categories with CRLF endings', () => {
    const md =
      '---\r\ntitle: Alias Test\r\ncategory: Blog, Dev\r\ntag: js、ts\r\nfeatured_image: ./cover.jpg\r\ndescription: Short desc\r\n---\r\nBody here';
    const result = parseMarkdownDocument(md);
    assert.deepEqual(result.frontmatter.categories, ['Blog', 'Dev']);
    assert.deepEqual(result.frontmatter.tags, ['js', 'ts']);
    assert.equal(result.frontmatter.eyecatch, './cover.jpg');
    assert.equal(result.frontmatter.excerpt, 'Short desc');
    assert.equal(result.body, 'Body here');
  });

  it('handles Markdown without Frontmatter cleanly', () => {
    const md = '# Heading\n\nParagraph';
    const result = parseMarkdownDocument(md);
    assert.equal(result.hasFrontmatter, false);
    assert.equal(result.bodyStartLine, 0);
    assert.equal(result.frontmatter.parseError, undefined);
    assert.equal(result.body, md);
  });

  it('captures malformed YAML without throwing', () => {
    const md = '---\ntitle: [unclosed\n---\nBody';
    const result = parseMarkdownDocument(md);
    assert.equal(result.hasFrontmatter, true);
    assert.ok(result.frontmatter.parseError?.includes('YAML Frontmatter parse error'));
    assert.equal(result.body, 'Body');
  });

  it('reports unclosed Frontmatter delimiter', () => {
    const md = '---\ntitle: No Closing Fence\nBody';
    const result = parseMarkdownDocument(md);
    assert.equal(result.hasFrontmatter, true);
    assert.ok(result.frontmatter.parseError?.includes('missing a closing'));
  });
});
