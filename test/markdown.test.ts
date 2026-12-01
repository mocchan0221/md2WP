import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'path';
import { extractBodyImages, rewriteBodyImagePaths } from '../src/markdown/images';
import { renderMarkdownToHtml } from '../src/markdown/renderer';

describe('Markdown images extraction & rewriting', () => {
  const baseDir = path.resolve('/workspace/posts');

  it('extracts inline, reference-style, and HTML images while skipping code blocks and inline code', () => {
    const body = [
      'Here is an image: ![One](./img/one.png "Title")',
      'Angle path: ![Two](<./img/my photo.jpg>)',
      'HTML img: <img class="hero" src="./img/three.webp" alt="Three" />',
      'Remote: ![CDN](https://example.com/cdn.png)',
      'Ref image: ![RefAlt][ref-img]',
      'Inline code ignored: `![Fake](./img/fake-inline.png)` and `<img src="./img/fake2.png">`',
      '```markdown',
      '![FakeFence](./img/fake-fence.png)',
      '<img src="./img/fake-html-fence.png" />',
      '```',
      '[ref-img]: ./img/four.gif',
      '[normal-link]: ./not-an-image.pdf',
    ].join('\n');

    const refs = extractBodyImages(body, baseDir, 5);
    const rawPaths = refs.map((r) => r.rawPath);

    assert.deepEqual(rawPaths, [
      './img/one.png',
      './img/my photo.jpg',
      './img/three.webp',
      'https://example.com/cdn.png',
      './img/four.gif',
    ]);
    assert.equal(refs[0].line, 6);
    assert.equal(refs[3].isRemote, true);
    assert.equal(refs[3].resolvedPath, undefined);
    assert.equal(refs[0].resolvedPath, path.resolve(baseDir, './img/one.png'));
  });

  it('rewrites only non-code image paths accurately', () => {
    const body = [
      '![One](./a/one.png "caption")',
      '![Space](<./a/my pic.png>)',
      '<img src="./a/two.jpg" width="400">',
      '![Ref][r1]',
      'Inline `![Keep](./a/one.png)`',
      '```md',
      '![KeepFence](./a/one.png)',
      '```',
      '[r1]: ./a/three.png',
    ].join('\n');

    const mapping: Record<string, string> = {
      './a/one.png': './images/one.png',
      './a/my pic.png': './images/my-pic.png',
      './a/two.jpg': './images/two.jpg',
      './a/three.png': './images/three.png',
    };

    const rewritten = rewriteBodyImagePaths(body, (p) => mapping[p]);
    assert.ok(rewritten.includes('![One](./images/one.png "caption")'));
    assert.ok(rewritten.includes('![Space](<./images/my-pic.png>)'));
    assert.ok(rewritten.includes('<img src="./images/two.jpg" width="400">'));
    assert.ok(rewritten.includes('[r1]: ./images/three.png'));
    assert.ok(rewritten.includes('Inline `![Keep](./a/one.png)`'));
    assert.ok(rewritten.includes('![KeepFence](./a/one.png)'));
  });
});

describe('renderMarkdownToHtml', () => {
  it('renders GFM tables, strikethrough, task lists, syntax highlighting, and source lines', () => {
    const md = [
      '## Title',
      '',
      '~~old~~ and **new**',
      '',
      '- [x] Done task',
      '- [ ] Pending task',
      '',
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      '```ts',
      'const x: number = 1;',
      '```',
      '',
      '![Pic](./img/pic.png)',
    ].join('\n');

    const html = renderMarkdownToHtml(md, {
      bodyStartLine: 10,
      resolveImageSrc: (src) => `webview://${src}`,
    });

    assert.ok(html.includes('<h2 id="toc1" data-source-line="10">Title</h2>'));
    assert.ok(html.includes('<s>old</s>'));
    assert.ok(html.includes('class="task-list-item"'));
    assert.ok(html.includes('type="checkbox" disabled checked'));
    assert.ok(html.includes('<table data-source-line="17">'));
    assert.ok(html.includes('class="hljs"'));
    assert.ok(html.includes('class="language-ts"'));
    assert.ok(html.includes('src="webview://./img/pic.png"'));
  });

  it('emits WordPress Gutenberg wp-block-* classes and figure wrappers when wordpressBlocks is true', () => {
    const md = [
      '## 見出し',
      '',
      '本文段落',
      '',
      '![alt](./img/photo.png "キャプション")',
      '',
      '- item 1',
      '',
      '> 引用テキスト',
      '',
      '| A | B |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      '```js',
      'console.log(1);',
      '```',
    ].join('\n');

    const html = renderMarkdownToHtml(md, { wordpressBlocks: true });
    assert.ok(html.includes('<h2 class="wp-block-heading" id="toc1"'));
    assert.ok(html.includes('<p class="wp-block-paragraph"'));
    assert.ok(html.includes('<figure class="wp-block-image size-large"'));
    assert.ok(html.includes('<figcaption class="wp-element-caption">キャプション</figcaption>'));
    assert.ok(html.includes('<ul class="wp-block-list"'));
    assert.ok(html.includes('<blockquote class="wp-block-quote"'));
    assert.ok(html.includes('<figure class="wp-block-table"'));
    assert.ok(html.includes('<pre data-source-line="14" class="wp-block-code hljs"'));
  });

  it('treats single newlines as <br> by default (matching WordPress) and allows breaks: false', () => {
    const md = '1行目\n2行目';
    const defaultHtml = renderMarkdownToHtml(md);
    assert.ok(defaultHtml.includes('1行目<br>\n2行目'));

    const strictHtml = renderMarkdownToHtml(md, { breaks: false });
    assert.ok(!strictHtml.includes('<br>'));
  });
});
