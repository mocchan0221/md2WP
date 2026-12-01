import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  extractBodyClassesFromTemplate,
  loadThemeBundle,
  renderArticleTemplate,
} from '../src/theme/themeLoader';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'md2wp-theme-test-'));
}

describe('loadThemeBundle & renderArticleTemplate', () => {
  it('falls back to default theme when no settings or .md2wp exist', () => {
    const tmp = makeTempDir();
    const defaultDir = path.join(tmp, 'default-theme');
    fs.mkdirSync(defaultDir, { recursive: true });
    fs.writeFileSync(path.join(defaultDir, 'style.css'), 'body { color: #111; }');
    fs.writeFileSync(path.join(defaultDir, 'template.html'), '<main>{{title}}{{content}}</main>');

    try {
      const bundle = loadThemeBundle({
        workspaceRoot: tmp,
        configuredCssPaths: [],
        configuredTemplatePath: '',
        defaultThemeDir: defaultDir,
      });

      assert.equal(bundle.cssFiles.length, 1);
      assert.equal(bundle.cssFiles[0].source, 'default');
      assert.equal(bundle.templateSource, 'default');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('prefers workspace .md2wp over default, and explicit settings over workspace', () => {
    const tmp = makeTempDir();
    const defaultDir = path.join(tmp, 'default-theme');
    const wsThemeDir = path.join(tmp, '.md2wp');
    const customDir = path.join(tmp, 'custom');
    fs.mkdirSync(defaultDir, { recursive: true });
    fs.mkdirSync(wsThemeDir, { recursive: true });
    fs.mkdirSync(customDir, { recursive: true });

    fs.writeFileSync(path.join(defaultDir, 'style.css'), '/* default */');
    fs.writeFileSync(path.join(defaultDir, 'template.html'), '<div>{{content}}</div>');
    fs.writeFileSync(path.join(wsThemeDir, 'style.css'), '/* workspace */');
    fs.writeFileSync(path.join(wsThemeDir, 'template.html'), '<section>{{content}}</section>');
    fs.writeFileSync(path.join(customDir, 'site.css'), '/* setting */');
    fs.writeFileSync(path.join(customDir, 'post.html'), '<article>{{content}}</article>');

    try {
      const wsBundle = loadThemeBundle({
        workspaceRoot: tmp,
        configuredCssPaths: [],
        configuredTemplatePath: '',
        defaultThemeDir: defaultDir,
      });
      assert.equal(wsBundle.cssFiles[0].source, 'workspace');
      assert.equal(wsBundle.templateSource, 'workspace');

      const settingBundle = loadThemeBundle({
        workspaceRoot: tmp,
        configuredCssPaths: ['custom/site.css', 'custom/missing.css'],
        configuredTemplatePath: 'custom/post.html',
        defaultThemeDir: defaultDir,
      });
      assert.equal(settingBundle.cssFiles.length, 1);
      assert.equal(settingBundle.cssFiles[0].source, 'setting');
      assert.deepEqual(settingBundle.missingCssPaths, ['custom/missing.css']);
      assert.equal(settingBundle.templateSource, 'setting');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('renders conditional blocks and escapes HTML in metadata fields', () => {
    const tpl =
      '<h1>{{title}}</h1>{{#author}}<p>{{author}}</p>{{/author}}{{#eyecatch}}{{eyecatch}}{{/eyecatch}}<div>{{content}}</div>';
    const html = renderArticleTemplate(tpl, {
      frontmatter: {
        title: '<script>alert(1)</script>',
        categories: [],
        tags: [],
        extra: {},
        raw: {},
      },
      contentHtml: '<p>Hello</p>',
      fallbackTitle: 'Fallback',
      stylesHtml: '',
      highlightCss: '',
    });

    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(!html.includes('<p></p>'));
    assert.ok(!html.includes('entry-eyecatch'));
    assert.ok(html.includes('<div><p>Hello</p></div>'));
  });

  it('renders Cocoon-style template with body-class directive, TOC before first H2, dateDots, and category badges', () => {
    const tmp = makeTempDir();
    const tplPath = path.join(tmp, 'template.html');
    const cssPath = path.join(tmp, 'style.css');
    fs.writeFileSync(cssPath, 'body { background: #E8F5E9; }');
    fs.writeFileSync(
      tplPath,
      [
        '<!-- md2wp-body-class: wp-theme-cocoon-master ff-hiragino fz-18px sidebar-right -->',
        '<article>',
        '<h1>{{title}}</h1>',
        '{{cocoonEyecatch}}',
        '<time>{{dateDots}}</time>',
        '<div class="entry-content">{{contentWithToc}}</div>',
        '<div class="cats">{{cocoonCategories}}</div>',
        '</article>',
      ].join('\n')
    );

    try {
      const bundle = loadThemeBundle({
        configuredCssPaths: [],
        configuredTemplatePath: '',
        defaultThemeDir: tmp,
      });

      assert.equal(bundle.cssFiles[0].source, 'default');
      const bodyClasses = extractBodyClassesFromTemplate(bundle.templateContent);
      assert.ok(bodyClasses.includes('wp-theme-cocoon-master'));
      assert.ok(bodyClasses.includes('ff-hiragino'));
      assert.ok(bodyClasses.includes('fz-18px'));
      assert.ok(bodyClasses.includes('sidebar-right'));

      const rendered = renderArticleTemplate(bundle.templateContent, {
        frontmatter: {
          title: '除湿箱テスト',
          slug: 'filament-box',
          categories: ['作品', '技術ブログ'],
          tags: ['3Dプリンター'],
          author: 'ピクトラボ',
          date: '2024-06-10',
          extra: {},
          raw: {},
        },
        contentHtml:
          '<p>導入文</p>\n<h2 id="toc1">紹介</h2>\n<p>本文</p>\n<h2 id="toc2">まとめ</h2>',
        headings: [
          { level: 2, text: '紹介', id: 'toc1' },
          { level: 2, text: 'まとめ', id: 'toc2' },
        ],
        eyecatchUrl: 'webview://eyecatch.png',
        fallbackTitle: 'fallback',
        stylesHtml: '',
        highlightCss: '',
      });

      assert.ok(rendered.includes('2024.06.10'));
      assert.ok(rendered.includes('cat-label-5">作品</span>'));
      assert.ok(rendered.includes('cat-link-9'));
      assert.ok(rendered.includes('id="toc"'));
      // TOC must appear after intro paragraph and before the first <h2>
      assert.ok(rendered.indexOf('<p>導入文</p>') < rendered.indexOf('id="toc"'));
      assert.ok(rendered.indexOf('id="toc"') < rendered.indexOf('<h2 id="toc1">'));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
