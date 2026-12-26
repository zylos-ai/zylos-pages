// verify {url}: a thread that received a handoff link from another thread of the
// same agent asks this Pages instance whether it handed that link out and the link
// is still usable — without the manage token (which would let it revoke or take
// the handoff), and without changing anything. Each case below is paired with the
// mutation that must turn it red.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { startHandoffControlServer, verifyLink } from '../src/handoff/handoff-control.js';
import { HandoffStore } from '../src/handoff/handoff-store.js';

const BASE = 'https://agent.example/pages';
const CONFIG = { publicBaseUrl: BASE };
const handoffCli = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'src', 'cli', 'secure-handoff.js');

function setup(now = () => 1_000_000) {
  const store = new HandoffStore({ now });
  const reveal = store.createReveal({ value: 'the-secret', ttlMs: 5 * 60_000 });
  const submit = store.create({ ttlMs: 5 * 60_000 });
  return { store, reveal, submit, url: (id) => `${BASE}/handoff/${id}` };
}

// 变异：verify 回包带上 value / manageToken → 红；ok 时不回 kind / expiresAt → 红。
test('verify: a live link this instance handed out is ok, with kind and expiry only', () => {
  const { store, reveal, submit, url } = setup();
  const r = verifyLink(url(reveal.id), store, CONFIG);
  assert.deepEqual(r, { ok: true, kind: 'reveal', state: 'pending', expiresAt: reveal.expiresAt });
  assert.deepEqual(Object.keys(r).sort(), ['expiresAt', 'kind', 'ok', 'state']);
  assert.ok(!JSON.stringify(r).includes('the-secret') && !JSON.stringify(r).includes(reveal.manageToken));
  assert.deepEqual(verifyLink(url(submit.id), store, CONFIG), { ok: true, kind: 'submit', state: 'pending', expiresAt: submit.expiresAt });
});

// 变异：去掉 store.peek 找不到时的 not_found → 红。
test('verify: an id this instance never handed out (or lost on restart) is not_found', () => {
  const { store, url } = setup();
  assert.deepEqual(verifyLink(url('0'.repeat(32)), store, CONFIG), { ok: false, error: 'not_found' });
  // a new process has an empty store: the old link is not_found
  const { reveal } = setup();
  assert.deepEqual(verifyLink(url(reveal.id), new HandoffStore(), CONFIG), { ok: false, error: 'not_found' });
});

// 变异：peek 不判 expiresAt（只看 state）→ 红；verify 改用 _live（会改状态）→ 只读那例红。
test('verify: expired, used and revoked links are refused with their own codes', () => {
  let clock = 1_000_000;
  const { store, reveal, submit, url } = setup(() => clock);
  const other = store.createReveal({ value: 'v2', ttlMs: 5 * 60_000 });
  // used: a reveal link already opened
  store.reveal(reveal.id, store.sessions.get(reveal.id).csrfTokenForRoute);
  assert.deepEqual(verifyLink(url(reveal.id), store, CONFIG), { ok: false, error: 'used', kind: 'reveal', state: 'viewed' });
  // used: a submit link already filled in (state set as the submit route leaves it)
  store.sessions.get(submit.id).state = 'submitted';
  assert.deepEqual(verifyLink(url(submit.id), store, CONFIG), { ok: false, error: 'used', kind: 'submit', state: 'submitted' });
  // a submitted handoff still expires, as _live() judges it (only consumed / viewed / revoked are final)
  clock += 5 * 60_000;
  assert.deepEqual(verifyLink(url(submit.id), store, CONFIG), { ok: false, error: 'expired', kind: 'submit' });
  clock -= 5 * 60_000;
  store.sessions.get(submit.id).state = 'consumed';
  assert.equal(verifyLink(url(submit.id), store, CONFIG).error, 'used');
  // revoked: its own code
  store.revoke(other.id, other.manageToken);
  assert.deepEqual(verifyLink(url(other.id), store, CONFIG), { ok: false, error: 'revoked', kind: 'reveal' });
  // expired: judged against now, even before anything else has noticed
  const late = store.createReveal({ value: 'v3', ttlMs: 60_000 });
  clock += 60_000;
  assert.deepEqual(verifyLink(url(late.id), store, CONFIG), { ok: false, error: 'expired', kind: 'reveal' });
});

// 变异：用字符串前缀比（startsWith(BASE)）→ 红；不查 search / hash / userinfo → 红。
test('verify: compared as a parsed URL; another host, extra path, query, fragment or userinfo fail', () => {
  const { store, reveal } = setup();
  const id = reveal.id;
  const cases = [
    [`https://evil.example/pages/handoff/${id}`, 'foreign_host'],
    [`http://agent.example/pages/handoff/${id}`, 'foreign_host'],
    [`https://agent.example:8443/pages/handoff/${id}`, 'foreign_host'],
    [`https://agent.example.evil.example/pages/handoff/${id}`, 'foreign_host'],
    [`https://agent.example@evil.example/pages/handoff/${id}`, 'foreign_host'],
    [`https://user@agent.example/pages/handoff/${id}`, 'bad_id'],
    [`https://agent.example/pages/handoff/${id}?x=1`, 'bad_id'],
    [`https://agent.example/pages/handoff/${id}#x`, 'bad_id'],
    [`https://agent.example/pages/handoff/${id}/../x`, 'bad_id'],
    [`https://agent.example/pages/handoff/${id}/extra`, 'bad_id'],
    [`https://agent.example/other/handoff/${id}`, 'bad_id'],
    [`https://agent.example/pages/handoff/${id.toUpperCase()}`, 'bad_id'],
    ['not a url', 'bad_id'],
    [undefined, 'bad_id'],
  ];
  for (const [link, error] of cases) assert.deepEqual(verifyLink(link, store, CONFIG), { ok: false, error }, String(link));
  // written differently from the link Pages issued: URL parsing would normalize each of these to the real link, but
  // the receiving thread forwards the string it was given, so anything not character-for-character equal is bad_id
  for (const link of [
    `https://agent.example/pages/x/../handoff/${id}`,
    `https://agent.example/pages/handoff/${id.slice(0, 16)}\n${id.slice(16)}`,
    ` https://agent.example/pages/handoff/${id} `,
    `https://AGENT.EXAMPLE:443/pages/handoff/${id}`,
    `https:\\agent.example\\pages\\handoff\\${id}`,
  ]) {
    assert.deepEqual(verifyLink(link, store, CONFIG), { ok: false, error: 'bad_id' }, JSON.stringify(link));
  }
  // control: the same id under the right prefix is ok
  assert.equal(verifyLink(`${BASE}/handoff/${id}`, store, CONFIG).ok, true);
});

// 变异：去掉 external 那一判 → 红。
test('verify: a publicBaseUrl that is missing, invalid or local is not_external', () => {
  const { store, reveal } = setup();
  for (const config of [{}, { publicBaseUrl: '/pages' }, { publicBaseUrl: 'http://127.0.0.1:3462/pages' }, { publicBaseUrl: 'http://localhost/pages' }]) {
    const local = config.publicBaseUrl && config.publicBaseUrl.startsWith('http') ? `${config.publicBaseUrl}/handoff/${reveal.id}` : `${BASE}/handoff/${reveal.id}`;
    assert.deepEqual(verifyLink(local, store, config), { ok: false, error: 'not_external' }, JSON.stringify(config));
  }
});

// 变异：verify 调 _live()（过期时改状态、删值）或碰 viewedAt → 红。
test('verify changes nothing: status before and after is identical, also for an expired link', () => {
  let clock = 1_000_000;
  const { store, reveal, url } = setup(() => clock);
  const snap = (id) => JSON.stringify({ ...store.sessions.get(id), attempts: [...store.sessions.get(id).attempts] });
  const before = snap(reveal.id);
  verifyLink(url(reveal.id), store, CONFIG);
  assert.equal(snap(reveal.id), before);
  clock += 10 * 60_000; // past expiry
  const beforeExpired = snap(reveal.id);
  assert.equal(verifyLink(url(reveal.id), store, CONFIG).error, 'expired');
  assert.equal(snap(reveal.id), beforeExpired, 'verify did not expire the session or drop its value');
  assert.equal(store.sessions.get(reveal.id).value, 'the-secret', 'the value is still there for the owner path to expire');
});

// 走真的控制 socket 和 CLI：verify 是 0600 本机 socket 上的一个操作，不带 token。
test('verify over the control socket and CLI: ok and refusals, exit code 1 on a refusal', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zylos-pages-verify-'));
  const store = new HandoffStore();
  const control = await startHandoffControlServer({ store, socketPath: path.join(dataDir, 'handoff-control.sock'), config: CONFIG });
  const cli = (request) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [handoffCli], { env: { ...process.env, PAGES_DATA_DIR: dataDir }, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (c) => { out += c; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, body: out ? JSON.parse(out) : null }));
    child.stdin.end(JSON.stringify(request));
  });
  try {
    const created = store.createReveal({ value: 'x', ttlMs: 5 * 60_000 });
    const ok = await cli({ operation: 'verify', url: `${BASE}/handoff/${created.id}` });
    assert.equal(ok.code, 0);
    assert.equal(ok.body.ok, true);
    const forged = await cli({ operation: 'verify', url: `https://evil.example/pages/handoff/${created.id}` });
    assert.deepEqual([forged.code, forged.body], [1, { ok: false, error: 'foreign_host' }]);
  } finally {
    await control.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
