import assert from 'node:assert/strict';
import test from 'node:test';
import { htmlArtifactTemplate, pageTemplate } from '../src/templates/pageTemplate.js';

test('article templates link each parent to its full directory path under the Pages mount', () => {
  const options = {
    baseUrl: '/pages',
    title: 'Notes',
    bodyHtml: '<p>Notes</p>',
    slug: 'p/projects/rounds%_/notes',
    tags: [],
    tocItems: [],
    iframeSrc: '/pages/p/projects/rounds%25_/notes?raw=1',
  };

  for (const render of [pageTemplate, htmlArtifactTemplate]) {
    const breadcrumb = render(options).match(/<nav class="breadcrumb article-breadcrumb">([\s\S]*?)<\/nav>/)[1];
    const folders = [...breadcrumb.matchAll(/<a href="([^"]+)" class="breadcrumb-folder auth-only">([^<]+)<\/a>/g)];
    assert.deepEqual(
      folders.map(([, href, label]) => [new URL(href, 'https://example.test').searchParams.get('folder'), label]),
      [['projects', 'projects'], ['projects/rounds%_', 'rounds%_']],
    );
    assert.ok(folders.every(([, href]) => href.startsWith('/pages/?folder=')));
  }
});
