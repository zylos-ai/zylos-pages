import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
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
const proxyHost = 'localhost';
const forwardedPrefix = { 'X-Forwarded-Prefix': '/mounted/pages' };
const auth = { password: hashPassword('test-password') };
const sharing = { enabled: true };

async function startServer(t, config) {
  const app = express();
  app.use((req, res, next) => {
    res.setHeader('X-Test-Request-Host', req.headers.host);
    next();
  });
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

async function loginCookie(local) {
  const login = await fetch(`${local}/login`, {
    method: 'POST', redirect: 'manual', body: new URLSearchParams({ password: 'test-password' }),
  });
  assert.equal(login.status, 302);
  return login.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
}

async function writeRequest(url, { method, headers, body }) {
  // Serialize FormData with its boundary, then send with the explicit Host.
  let payload;
  if (body !== undefined) {
    const encoded = new Response(body, { headers });
    payload = Buffer.from(await encoded.arrayBuffer());
    headers = {
      ...headers,
      'Content-Type': encoded.headers.get('content-type'),
      'Content-Length': payload.length,
    };
  }
  const response = await new Promise((resolve, reject) => {
    const outgoing = request(url, { method, headers }, resolve);
    outgoing.once('error', reject);
    outgoing.end(payload);
  });
  const chunks = [];
  for await (const chunk of response) chunks.push(chunk);
  assert.equal(response.headers['x-test-request-host'], proxyHost);
  return { status: response.statusCode, body: Buffer.concat(chunks).toString('utf8') };
}

test('browser mutations behind a Host-rewriting proxy', async t => {
  const sourcePath = path.join(dataDir, 'fixture.html');
  await writeFile(sourcePath, '<!doctype html><title>Fixture</title>');
  const config = { contentDir: dataDir, externalFiles: { allowedSources: { content: dataDir } } };
  const page = registerLogicalPage({
    uri: 'fixture', title: 'Fixture', sourcePath, component: 'content', capabilities: ['state.write'],
  }, config);

  for (const [label, baseUrl, prefix] of [
    ['configured public URL with stripped prefix', publicBaseUrl, forwardedPrefix],
    ['configured public URL without forwarded prefix', publicBaseUrl, {}],
    ['missing public URL', undefined, {}],
    ['invalid public URL', '/mounted/pages', {}],
  ]) {
    await t.test(`share create applies shared rules with ${label}`, async t => {
      const trustedOrigin = baseUrl === publicBaseUrl;
      const local = await startServer(t, { ...config, publicBaseUrl: baseUrl });
      const cookie = await loginCookie(local);
      const cases = [
        ['rejects requests without Metadata or Origin', {}, 403],
        ['rejects Referer alone', { Referer: `${publicOrigin}/home` }, 403],
        ['rejects Origin matching only Host', { Origin: 'http://localhost' }, 403],
        ['rejects a null Origin without Metadata', { Origin: 'null' }, 403],
        ['rejects foreign Origin with forwarded headers', {
          Origin: otherOrigin,
          'X-Forwarded-Host': 'other.example.test', 'X-Forwarded-Proto': 'https',
        }, 403],
        ['rejects a matching host with the wrong scheme', { Origin: publicOrigin.replace('https:', 'http:') }, 403],
        ['rejects a matching host with the wrong port', { Origin: publicOrigin.replace(':8443', '') }, 403],
        ['rejects an Origin value with a path', { Origin: `${publicOrigin}/home` }, 403],
        ['uses only the configured Origin without Metadata', { Origin: publicOrigin }, trustedOrigin ? undefined : 403],
        ['accepts same-origin Metadata through the proxy', { Origin: publicOrigin, 'Sec-Fetch-Site': 'same-origin' }],
        ['accepts same-origin Metadata for a direct browser', { Origin: 'http://localhost', 'Sec-Fetch-Site': 'same-origin' }],
        ...['cross-site', 'same-site', 'none', ''].map(site => [
          `rejects Metadata ${JSON.stringify(site)} despite matching Origin`,
          { Origin: publicOrigin, 'Sec-Fetch-Site': site },
          403,
        ]),
      ];

      for (const [scenario, headers, denied] of cases) {
        await t.test(scenario, async () => {
          const share = json({ slug: 'fixture', duration: '24h' });
          const response = await writeRequest(`${local}/api/share`, {
            method: 'POST', body: share.body,
            headers: { Host: proxyHost, Cookie: cookie, ...prefix, ...share.headers, ...headers },
          });
          assert.equal(response.status, denied ?? 200, response.body);
          if (!denied) {
            const { url, shortUrl, tokenId } = JSON.parse(response.body);
            const shareBase = trustedOrigin ? publicBaseUrl : 'https://localhost/';
            assert.equal(url, `${shareBase}s/${tokenId}`);
            assert.equal(shortUrl, url);
          }
        });
      }
    });
  }

  await t.test('other write routes enforce the shared rules', async t => {
    const local = await startServer(t, { ...config, publicBaseUrl });
    const cookie = await loginCookie(local);
    const routes = [
      ['page update', 'PATCH', `/api/pages/${page.pageId}`, 200, () => json({ title: 'Updated' })],
      ['attachment upload', 'POST', '/api/attachments/fixture/photos', 201, imageUpload],
      ['page state write', 'PUT', '/api/state/fixture/key', 200, () => json({ value: 1 })],
      ['bridge state write', 'POST', `/api/bridge/${page.pageId}`, 200,
        () => json({ operation: 'state.set', input: { key: 'bridge-key', value: 1 } })],
      ['logout', 'POST', '/logout', 302, () => ({})],
    ];
    const cases = [
      ['rejects a request without Metadata or Origin', {}, 403],
      ['rejects cross-site Metadata despite a matching Origin', { Origin: publicOrigin, 'Sec-Fetch-Site': 'cross-site' }, 403],
      ['accepts same-origin Metadata', { Origin: publicOrigin, 'Sec-Fetch-Site': 'same-origin' }],
    ];
    for (const [name, method, route, success, requestBody] of routes) {
      await t.test(name, async t => {
        for (const [scenario, headers, denied] of cases) {
          await t.test(scenario, async () => {
            const { body, headers: bodyHeaders } = requestBody();
            const response = await writeRequest(`${local}${route}`, {
              method, body,
              headers: { Host: proxyHost, Cookie: cookie, ...forwardedPrefix, ...bodyHeaders, ...headers },
            });
            assert.equal(response.status, denied ?? success, response.body);
          });
        }
      });
    }
  });
});
