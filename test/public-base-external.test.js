// Agents must be able to tell whether a link Pages returns can be given to an
// external reader without reading config.json themselves: the file can be cut
// off by a pager, can hold a value that is not an absolute URL, and can differ
// from what the running process loaded until it restarts.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { startHandoffControlServer } from '../src/handoff/handoff-control.js';
import { HandoffStore } from '../src/handoff/handoff-store.js';
import {
  isExternalUrl,
  linkExternality,
  publicBaseState,
} from '../src/lib/public-base-url-guidance.js';

const repoRoot = path.resolve(import.meta.dirname, '..');
const handoffCli = path.join(repoRoot, 'src/cli/secure-handoff.js');
const pagesCli = path.join(repoRoot, 'src/cli/pages.js');

const OK = 'https://agent.example/pages';
const NO_SCHEME = 'agent.example/pages';

function runHandoffCli(dataDir, request) {
  const env = { ...process.env, PAGES_DATA_DIR: dataDir };
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [handoffCli], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(JSON.stringify(request));
  });
}

async function withControl(config, fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zylos-pages-external-'));
  const control = await startHandoffControlServer({
    store: new HandoffStore(),
    socketPath: path.join(dataDir, 'handoff-control.sock'),
    config,
  });
  try {
    await fn(dataDir);
  } finally {
    await control.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

test('isExternalUrl accepts only absolute http(s) URLs', () => {
  assert.equal(isExternalUrl(`${OK}/handoff/x`), true);
  assert.equal(isExternalUrl('http://10.0.0.5:3000/pages/s/x'), true);
  for (const value of ['/pages/handoff/x', `${NO_SCHEME}/handoff/x`, 'ftp://agent.example/x',
    'javascript:alert(1)', '', null, undefined]) {
    assert.equal(isExternalUrl(value), false, `${value} must not be external`);
  }
});

test('publicBaseState separates missing, invalid and ok', () => {
  for (const config of [{}, { publicBaseUrl: null }, { publicBaseUrl: '' }, { publicBaseUrl: '   ' }]) {
    const state = publicBaseState(config);
    assert.equal(state.state, 'missing');
    assert.equal(state.external, false);
    assert.equal(state.value, null);
    assert.match(state.guidance, /publicBaseUrl/);
  }
  for (const value of [NO_SCHEME, 'ftp://agent.example/pages', 'not a url']) {
    const state = publicBaseState({ publicBaseUrl: value });
    assert.equal(state.state, 'invalid', value);
    assert.equal(state.external, false, value);
    assert.equal(state.value, value);
    assert.match(state.guidance, /publicBaseUrl/);
  }
  assert.deepEqual(publicBaseState({ publicBaseUrl: ` ${OK} ` }), { state: 'ok', value: OK, external: true });
});

test('linkExternality names why a link is not external', () => {
  assert.deepEqual(linkExternality(`${OK}/handoff/x`, { publicBaseUrl: OK }), { external: true });
  assert.deepEqual(linkExternality('/pages/handoff/x', {}),
    { external: false, warning: 'public_base_url_missing' });
  assert.deepEqual(linkExternality(`${NO_SCHEME}/handoff/x`, { publicBaseUrl: NO_SCHEME }),
    { external: false, warning: 'public_base_url_invalid' });
});

for (const [name, config, expected] of [
  ['ok', { publicBaseUrl: OK }, { state: 'ok', external: true, value: OK }],
  ['missing', {}, { state: 'missing', external: false, value: null }],
  ['invalid', { publicBaseUrl: NO_SCHEME }, { state: 'invalid', external: false, value: NO_SCHEME }],
]) {
  test(`info over the local client reports ${name} and create/create_reveal flag their links`, async () => {
    await withControl(config, async (dataDir) => {
      const info = await runHandoffCli(dataDir, { operation: 'info' });
      assert.equal(info.code, 0, info.stderr);
      const { publicBase } = JSON.parse(info.stdout);
      assert.equal(publicBase.state, expected.state);
      assert.equal(publicBase.external, expected.external);
      assert.equal(publicBase.value, expected.value);

      for (const [request, key] of [
        [{ operation: 'create', label: 'API token', ttlMs: 60_000 }, 'submitUrl'],
        [{ operation: 'create_reveal', value: 'one-time value', ttlMs: 60_000 }, 'revealUrl'],
      ]) {
        const res = await runHandoffCli(dataDir, request);
        assert.equal(res.code, 0, res.stderr);
        const body = JSON.parse(res.stdout);
        assert.equal(typeof body[key], 'string');
        assert.equal(body.external, expected.external, `${request.operation} external`);
        assert.equal(body.external, isExternalUrl(body[key]), `${request.operation} flag matches its link`);
        if (expected.external) {
          assert.equal('warning' in body, false);
        } else {
          assert.equal(body.warning, `public_base_url_${expected.state}`);
        }
        assert.equal(res.stdout.includes('one-time value'), false, 'create must not echo the value');
      }
    });
  });
}

test('info without a running Pages reports service_unavailable', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zylos-pages-external-none-'));
  try {
    const res = await runHandoffCli(dataDir, { operation: 'info' });
    assert.equal(res.code, 1);
    assert.deepEqual(JSON.parse(res.stderr), { ok: false, error: 'service_unavailable' });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

function shareFixture(config) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'zylos-pages-external-share-'));
  const dataDir = path.join(home, 'data');
  const contentDir = path.join(home, 'zylos/http/public/pages');
  const sourceRoot = path.join(home, 'zylos/components/recruit');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(contentDir, { recursive: true });
  fs.mkdirSync(sourceRoot, { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify({
    contentDir,
    externalFiles: { enabled: true, allowedSources: { recruit: sourceRoot } },
    ...config,
  }, null, 2));
  const source = path.join(sourceRoot, 'page.md');
  fs.writeFileSync(source, '# Page\n');
  return { home, dataDir, source };
}

function pagesCliRun(fixture, args, extraEnv = {}) {
  const env = { ...process.env, HOME: fixture.home, PAGES_DATA_DIR: fixture.dataDir, ...extraEnv };
  if (!('PAGES_BASE_URL' in extraEnv)) delete env.PAGES_BASE_URL;
  const result = spawnSync(process.execPath, [pagesCli, ...args], { cwd: repoRoot, env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout;
}

test('share output flags whether shortUrl is external, in JSON and in text', () => {
  const cases = [
    [{ publicBaseUrl: OK }, {}, { external: true }],
    [{}, {}, { external: false, warning: 'public_base_url_missing' }],
    [{ publicBaseUrl: NO_SCHEME }, {}, { external: false, warning: 'public_base_url_invalid' }],
    [{ publicBaseUrl: OK }, { PAGES_BASE_URL: '/relative' }, { external: false, warning: 'pages_base_url_not_absolute' }],
  ];
  for (const [config, env, expected] of cases) {
    const fixture = shareFixture(config);
    pagesCliRun(fixture, ['register', '--component', 'recruit', '--uri', 'ext/page', '--source', fixture.source, '--json'], env);
    const shared = JSON.parse(pagesCliRun(fixture, ['share', 'ext/page', '--duration', '7d', '--json'], env));
    assert.equal(shared.external, expected.external, JSON.stringify({ config, env }));
    assert.equal(shared.external, isExternalUrl(shared.shortUrl));
    assert.equal(shared.warning, expected.warning);
    const listed = JSON.parse(pagesCliRun(fixture, ['shares', 'ext/page', '--json'], env));
    assert.equal(listed.shares[0].external, expected.external);

    const text = pagesCliRun(fixture, ['share', 'ext/page', '--duration', '7d'], env);
    assert.equal(/Not external/.test(text), !expected.external, text);
    fs.rmSync(fixture.home, { recursive: true, force: true });
  }
});

// End to end with the real service: info reports what the running process
// loaded, so a config edit is not reported until Pages restarts.
function startService(home, dataDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(repoRoot, 'src/index.js')], {
      cwd: repoRoot,
      env: { ...process.env, HOME: home, PAGES_DATA_DIR: dataDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`service did not start\n${out}`)); }, 15_000);
    const onData = (c) => {
      out += c;
      if (out.includes('Server listening')) { clearTimeout(timer); resolve(child); }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (c) => { out += c; });
    child.once('error', reject);
  });
}

function stopService(child) {
  return new Promise((resolve) => {
    if (child.exitCode !== null) return resolve();
    child.once('exit', () => resolve());
    child.kill('SIGTERM');
  });
}

test('info reflects the running process: a config edit shows only after restart', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'zylos-pages-external-svc-'));
  const dataDir = path.join(home, 'zylos/components/pages');
  const contentDir = path.join(home, 'zylos/http/public/pages');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(contentDir, { recursive: true });
  const configPath = path.join(dataDir, 'config.json');
  const base = { enabled: true, port: 0, contentDir, auth: { password: 'scrypt:test:test' } };
  fs.writeFileSync(configPath, JSON.stringify({ ...base, publicBaseUrl: OK }, null, 2));

  let child = await startService(home, dataDir);
  try {
    let info = JSON.parse((await runHandoffCli(dataDir, { operation: 'info' })).stdout);
    assert.equal(info.publicBase.state, 'ok');
    assert.equal(info.publicBase.external, true);

    fs.writeFileSync(configPath, JSON.stringify(base, null, 2));
    await new Promise((r) => setTimeout(r, 300));
    info = JSON.parse((await runHandoffCli(dataDir, { operation: 'info' })).stdout);
    assert.equal(info.publicBase.state, 'ok', 'the running process still uses the value it loaded');

    await stopService(child);
    child = await startService(home, dataDir);
    info = JSON.parse((await runHandoffCli(dataDir, { operation: 'info' })).stdout);
    assert.equal(info.publicBase.state, 'missing', 'after restart the edit applies');
    assert.equal(info.publicBase.external, false);
  } finally {
    await stopService(child);
    fs.rmSync(home, { recursive: true, force: true });
  }
});
