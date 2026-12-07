import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { scanPages } from '../src/pages/navigation.js';
import { adminRoute } from '../src/routes/admin.js';
import { htmlArtifactTemplate, injectNavSidebar, injectShareViewer, pageTemplate } from '../src/templates/pageTemplate.js';
import { buildPageTree } from '../src/utils/pageTree.js';

test('buildPageTree returns empty groups for empty input', () => {
  assert.deepEqual(buildPageTree([]), { topLevel: [], folders: [] });
});

test('buildPageTree groups top-level and nested pages', () => {
  const top = { slug: 'about', title: 'About', date: '2026-06-10' };
  const daily = { slug: 'daily-digest/a', title: 'Daily', date: '2026-06-11' };
  const nested = { slug: 'recruit/interview-questions/foo', title: 'Foo', date: '2026-06-12' };

  const tree = buildPageTree([top, daily, nested]);

  assert.deepEqual(tree.topLevel, [top]);
  assert.equal(tree.folders.length, 2);
  assert.deepEqual(tree.folders.map(folder => folder.path), ['daily-digest', 'recruit/interview-questions']);
  assert.equal(tree.folders[1].label, 'recruit / interview-questions');
  assert.deepEqual(tree.folders[1].pages, [nested]);
});

test('buildPageTree sorts folders by path and folder pages by newest date', () => {
  const tree = buildPageTree([
    { slug: 'z/old', title: 'Old', date: '2026-06-01' },
    { slug: 'a/page', title: 'A', date: '2026-06-02' },
    { slug: 'z/new', title: 'New', date: '2026-06-03' },
  ]);

  assert.deepEqual(tree.folders.map(folder => folder.path), ['a', 'z']);
  assert.deepEqual(tree.folders[1].pages.map(page => page.slug), ['z/new', 'z/old']);
});

test('scanPages lists only registered logical pages and preserves directory groups', async () => {
  const contentDir = await mkdtemp(path.join(os.tmpdir(), 'zylos-pages-tree-'));
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'zylos-pages-tree-db-'));
  const sourceRoot = await mkdtemp(path.join(os.tmpdir(), 'zylos-pages-tree-source-'));
  process.env.PAGES_DATA_DIR = dataDir;
  try {
    const config = {
      contentDir,
      externalFiles: {
        allowedSources: {
          source: sourceRoot,
        },
      },
    };
    await writeFile(path.join(contentDir, 'bare.md'), '# Bare filesystem page\n');
    await writeFile(path.join(sourceRoot, 'top.md'), '# Top\n');
    await mkdir(path.join(sourceRoot, 'daily-digest'), { recursive: true });
    await writeFile(path.join(sourceRoot, 'daily-digest', 'a.md'), '# Daily\n');
    await mkdir(path.join(sourceRoot, 'recruit', 'interview-questions'), { recursive: true });
    await writeFile(path.join(sourceRoot, 'recruit', 'interview-questions', 'foo.md'), '# Foo\n');

    const { registerLogicalPage } = await import('../src/pages/page-store.js');
    registerLogicalPage({ uri: 'top', title: 'Top', sourcePath: path.join(sourceRoot, 'top.md'), component: 'source' }, config);
    registerLogicalPage({ uri: 'daily-digest/a', title: 'Daily', sourcePath: path.join(sourceRoot, 'daily-digest', 'a.md'), component: 'source' }, config);
    registerLogicalPage({ uri: 'recruit/interview-questions/foo', title: 'Foo', sourcePath: path.join(sourceRoot, 'recruit', 'interview-questions', 'foo.md'), component: 'source' }, config);

    const pages = await scanPages(contentDir);
    const tree = buildPageTree(pages);

    assert.deepEqual(pages.map(page => page.slug).sort(), [
      'p/daily-digest/a',
      'p/recruit/interview-questions/foo',
      'p/top',
    ]);
    assert.equal(pages.some(page => page.slug === 'bare'), false);
    assert.deepEqual(tree.topLevel.map(page => page.slug), ['p/top']);
    assert.deepEqual(tree.folders.map(folder => folder.path), ['daily-digest', 'recruit/interview-questions']);
  } finally {
    await rm(contentDir, { recursive: true, force: true });
    await rm(dataDir, { recursive: true, force: true });
    await rm(sourceRoot, { recursive: true, force: true });
  }
});

test('sidebar emits a bounded loader and escaped current-page metadata', () => {
  const html = injectNavSidebar('<html><body><!-- NAV_SIDEBAR --></body></html>',
    'p/daily/<script>/a', '/pages', 'Daily <title>');
  assert.match(html, /data-base-url="\/pages"/);
  assert.match(html, /data-current-uri="daily\/&lt;script&gt;\/a"/);
  assert.match(html, /data-current-title="Daily &lt;title&gt;"/);
  assert.match(html, /<ul class="page-nav-list"><\/ul>/);
  assert.doesNotMatch(html, /<details|href="\/pages\/p\//);
});

test('viewer chrome uses inline SVG icons and no emoji theme fallback', async () => {
  const html = pageTemplate({
    title: 'Icons',
    description: '',
    date: '',
    tags: [],
    bodyHtml: '<p>Body</p>',
    tocItems: [],
    baseUrl: '/pages',
    slug: 'icons',
  });
  const css = await readFile(new URL('../assets/style.css', import.meta.url), 'utf8');

  assert.match(html, /<button class="theme-toggle icon-btn" aria-label="Toggle dark mode">/);
  assert.match(html, /<span class="theme-icon theme-icon-moon"><svg class="i"[^>]*stroke="currentColor"/);
  assert.match(html, /<span class="theme-icon theme-icon-sun"><svg class="i"[^>]*stroke="currentColor"/);
  const legacyThemeIconPattern = new RegExp('\\u{1f319}|\\u{2600}\\u{fe0f}|theme-icon' + '::before', 'u');
  assert.doesNotMatch(css, legacyThemeIconPattern);
});

test('admin chrome uses inline SVG theme icons', () => {
  let html = '';
  const handler = adminRoute();
  handler({
    protocol: 'http',
    headers: {},
    get() {
      return 'example.test';
    },
    originalUrl: '/',
    baseUrl: '',
  }, {
    setHeader() {},
    send(body) {
      html = body;
    },
  });

  assert.match(html, /<button class="theme-toggle icon-btn" aria-label="Toggle dark mode">/);
  assert.match(html, /<span class="theme-icon theme-icon-moon"><svg class="i"[^>]*stroke="currentColor"/);
  assert.match(html, /<span class="theme-icon theme-icon-sun"><svg class="i"[^>]*stroke="currentColor"/);
  assert.doesNotMatch(html, /<span class="theme-icon"><\/span>/);
});

test('injectShareViewer marks share pages and exposes attachment edit flag', () => {
  const readOnly = injectShareViewer('<html lang="en"><head></head><body></body></html>');
  assert.match(readOnly, /<html lang="en" data-viewer="share">/);
  assert.doesNotMatch(readOnly, /<script|__PAGES_VIEWER|__PAGES_SHARE_EDITABLE/);

  const editable = injectShareViewer('<html lang="en"><head></head><body></body></html>', {
    canWriteAttachments: true,
  });
  assert.match(editable, /<html lang="en" data-viewer="share" data-share-editable="true">/);
  assert.doesNotMatch(editable, /<script|__PAGES_VIEWER|__PAGES_SHARE_EDITABLE/);
});

test('article breadcrumbs link full parent paths and escape folder labels', () => {
  const options = {
    title: 'Article',
    description: '',
    tags: [],
    bodyHtml: '<p>Body</p>',
    tocItems: [],
    baseUrl: '/pages',
    iframeSrc: '/pages/p/projects/rounds/notes?raw=1',
  };
  const cases = [
    ['p/projects/rounds%_/notes', [
      ['/pages/?folder=projects', 'projects'],
      ['/pages/?folder=projects%2Frounds%25_', 'rounds%_'],
    ]],
    ['safe/<script>/page', [
      ['/pages/?folder=safe', 'safe'],
      ['/pages/?folder=safe%2F%3Cscript%3E', '&lt;script&gt;'],
    ]],
    ['p/top', []],
    ['top', []],
  ];

  for (const render of [pageTemplate, htmlArtifactTemplate]) {
    for (const [slug, expectedFolders] of cases) {
      const html = render({ ...options, slug });
      const [, breadcrumb] = html.match(/<nav class="breadcrumb article-breadcrumb">([\s\S]*?)<\/nav>/);
      assert.match(breadcrumb, /<a href="\/pages\/" class="auth-only">Pages<\/a>/);
      assert.match(breadcrumb, /<span class="current">Article<\/span>/);
      assert.doesNotMatch(breadcrumb, /<script>/);
      const folderLinks = [...breadcrumb.matchAll(/<a href="([^"]+)" class="breadcrumb-folder auth-only">([^<]+)<\/a>/g)];
      assert.deepEqual(folderLinks.map(([, href, label]) => [href, label]), expectedFolders);
      assert.equal((breadcrumb.match(/breadcrumb-folder/g) || []).length, expectedFolders.length);
    }
  }
});
