import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';

const dataDir = await mkdtemp(path.join(os.tmpdir(), 'zylos-pages-proxy-origin-'));
process.env.PAGES_DATA_DIR = dataDir;
test.after(() => rm(dataDir, { recursive: true, force: true }));

const { registerLogicalPage } = await import('../src/pages/page-store.js');
const { setupAttachmentApi } = await import('../src/routes/attachment-api.js');
const { setupBridgeApi } = await import('../src/routes/bridge-api.js');
const { setupPageApi } = await import('../src/routes/page-api.js');
const { setupShareApi } = await import('../src/routes/share-api.js');
const { setupStateApi } = await import('../src/routes/state-api.js');
const { hashPassword, setupAuth } = await import('../src/security/auth.js');

const publicOrigin = 'https://pages.example.test:8443';
const publicBaseUrl = `${publicOrigin}/mounted/pages/`;
const otherOrigin = 'https://other.example.test';
const auth = { password: hashPassword('test-password') };
const sharing = { enabled: true };

async function startServer(t, config) {
  const app = express();
  setupAuth(app, auth, sharing, config);
  setupShareApi(app, sharing, config);
  setupPageApi(app, config);
  setupAttachmentApi(app, config);
  setupStateApi(app, config);
  setupBridgeApi(app, config);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

function json(body) {
  return { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

function imageUpload() {
  const bytes = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46);
  const body = new FormData();
  body.append('file', new Blob([bytes], { type: 'image/jpeg' }), 'photo.jpg');
  return { body };
}

test('browser mutations behind a Host-rewriting proxy', async t => {
  const sourcePath = path.join(dataDir, 'fixture.html');
  await writeFile(sourcePath, '<!doctype html><title>Fixture</title>');
  const config = { contentDir: dataDir, externalFiles: { allowedSources: { content: dataDir } } };
  const page = registerLogicalPage({
    uri: 'fixture', title: 'Fixture', sourcePath, component: 'content', capabilities: ['state.write'],
  }, config);

  const routes = [
    ['share create', 'POST', '/api/share', 200, () => json({ slug: 'fixture', duration: '24h' })],
    ['page update', 'PATCH', `/api/pages/${page.pageId}`, 200, () => json({ title: 'Updated' })],
    ['attachment upload', 'POST', '/api/attachments/fixture/photos', 201, imageUpload],
    ['page state write', 'PUT', '/api/state/fixture/key', 200, () => json({ value: 1 })],
    ['bridge state write', 'POST', `/api/bridge/${page.pageId}`, 200,
      () => json({ operation: 'state.set', input: { key: 'bridge-key', value: 1 } })],
    ['logout', 'POST', '/logout', 302, () => ({})],
  ];

  for (const [label, baseUrl] of [['configured public URL', publicBaseUrl], ['direct Host fallback', undefined]]) {
    await t.test(label, async t => {
      const local = await startServer(t, { ...config, publicBaseUrl: baseUrl });
      const login = await fetch(`${local}/login`, {
        method: 'POST', redirect: 'manual', body: new URLSearchParams({ password: 'test-password' }),
      });
      assert.equal(login.status, 302);
      const cookie = login.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
      const host = baseUrl ? 'localhost' : new URL(local).host;
      const origin = baseUrl ? publicOrigin : local;
      const cases = [
        ['rejects requests without Origin or Referer', {}, 403],
        ['rejects a null Origin even with matching Referer', { Origin: 'null', Referer: `${origin}/home` }, 403],
        ['rejects cross-origin requests with forwarded headers', {
          Origin: otherOrigin, Referer: `${origin}/home`,
          'X-Forwarded-Host': 'other.example.test', 'X-Forwarded-Proto': 'https',
        }, 403],
        ['accepts matching Referer alone', { Referer: `${origin}/home` }],
        ['accepts matching Origin', { Origin: origin, 'X-Forwarded-Prefix': '/unexpected' }],
      ];
      if (baseUrl) {
        cases.unshift(['rejects a matching host with the wrong scheme', { Origin: publicOrigin.replace('https:', 'http:') }, 403]);
        cases.unshift(['rejects the proxy Host as an origin', { Origin: 'http://localhost' }, 403]);
      } else {
        cases.push(['matches the Host independently of scheme', { Origin: local.replace('http:', 'https:') }]);
      }

      for (const [name, method, route, success, requestBody] of routes) {
        await t.test(name, async t => {
          for (const [scenario, headers, denied] of cases) {
            // An anonymous logout exercises the same gate without consuming the fixture's session.
            const session = name === 'logout' ? '' : cookie;
            await t.test(scenario, async () => {
              const body = requestBody();
              const response = await fetch(`${local}${route}`, {
                ...body, method, redirect: 'manual', headers: { Host: host, Cookie: session, ...body.headers, ...headers },
              });
              assert.equal(response.status, denied ?? success, await response.clone().text());
              if (name === 'share create' && baseUrl && !denied) {
                const { url, shortUrl, tokenId } = await response.json();
                assert.equal(url, `${publicBaseUrl}s/${tokenId}`);
                assert.equal(shortUrl, url);
              } else {
                await response.arrayBuffer();
              }
            });
          }
        });
      }
    });
  }
});
