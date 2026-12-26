import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { DATA_DIR } from '../lib/config.js';
import { HANDOFF_MAX_FILE_BYTES, handoffStore } from './handoff-store.js';
import { linkExternality, publicBaseState } from '../lib/public-base-url-guidance.js';

export const HANDOFF_CONTROL_SOCKET = path.join(DATA_DIR, 'handoff-control.sock');
// A create_reveal request may carry files as base64, so the local socket
// accepts the largest encoded total plus room for names and the rest of the JSON.
export const HANDOFF_CONTROL_REQUEST_LIMIT_BYTES = Math.ceil(HANDOFF_MAX_FILE_BYTES / 3) * 4 + 64 * 1024;

function publicBase(config) {
  const configured = config.publicBaseUrl || '/pages';
  return String(configured).replace(/\/+$/, '');
}

const HANDOFF_ID_RE = /^[0-9a-f]{32}$/;

// `verify {url}`: is this a live handoff link this Pages instance handed out?
// For a thread that received a link from another thread of the same agent and
// must not forward a forged one. All checks are here so callers never redo them:
// the configured publicBaseUrl must be external; the link is parsed (another
// origin is foreign_host; a pathname other than <base path>/handoff/<32 hex> is
// bad_id) and then must equal, character for character, the link Pages issues,
// so a query, fragment, userinfo or any other spelling is bad_id too; the
// id is looked up read-only (store.peek). Answers never carry the value, tokens
// or creator, and neither the URL nor the id is logged.
export function verifyLink(url, store, config) {
  const base = publicBaseState(config);
  if (base.state !== 'ok' || !base.external) return { ok: false, error: 'not_external' };
  let link;
  let root;
  try {
    link = new URL(String(url ?? ''));
    root = new URL(base.value);
  } catch {
    return { ok: false, error: 'bad_id' };
  }
  if (link.origin !== root.origin) return { ok: false, error: 'foreign_host' };
  const prefix = `${root.pathname.replace(/\/+$/, '')}/handoff/`;
  if (!link.pathname.startsWith(prefix)) return { ok: false, error: 'bad_id' };
  const id = link.pathname.slice(prefix.length);
  if (!HANDOFF_ID_RE.test(id)) return { ok: false, error: 'bad_id' };
  // The input must be exactly the link Pages hands out: URL parsing normalizes
  // (`x/../`, an embedded newline, surrounding blanks, an upper-case host or an
  // explicit default port, backslashes), and the receiving thread forwards the
  // string it was given, which would then read differently from what was checked.
  if (String(url) !== `${publicBase(config)}/handoff/${id}`) return { ok: false, error: 'bad_id' };
  const seen = store.peek(id);
  if (!seen.found) return { ok: false, error: 'not_found' };
  if (seen.state === 'expired') return { ok: false, error: 'expired', kind: seen.kind };
  if (seen.state === 'revoked') return { ok: false, error: 'revoked', kind: seen.kind };
  // used: a reveal link already opened; a submit link already filled in or taken
  if (seen.state !== (seen.kind === 'reveal' ? 'ready' : 'waiting')) {
    return { ok: false, error: 'used', kind: seen.kind, state: seen.state };
  }
  return { ok: true, kind: seen.kind, state: 'pending', expiresAt: seen.expiresAt };
}

async function removeStaleSocket(socketPath) {
  try {
    const stat = fs.lstatSync(socketPath);
    if (!stat.isSocket()) throw new Error(`Refusing to replace non-socket control path: ${socketPath}`);
  } catch (err) {
    if (err.code === 'ENOENT') return;
    throw err;
  }

  const active = await new Promise((resolve, reject) => {
    const probe = net.createConnection(socketPath);
    probe.once('connect', () => { probe.destroy(); resolve(true); });
    probe.once('error', err => {
      if (err.code === 'ECONNREFUSED') resolve(false);
      else reject(err);
    });
  });
  if (active) throw Object.assign(new Error('Handoff control socket is already active'), { code: 'EADDRINUSE' });
  fs.unlinkSync(socketPath);
}

function safeError(err) {
  const allowed = new Set([
    'aborted', 'consumed', 'expired', 'invalid_accept', 'invalid_label', 'invalid_ttl',
    'invalid_fields', 'invalid_max_bytes', 'invalid_max_files', 'invalid_value', 'not_found', 'revoked', 'unavailable', 'value_too_large',
    'viewed', 'waiting',
  ]);
  const code = allowed.has(err?.code) ? err.code : 'invalid_request';
  return { ok: false, error: code };
}

function send(socket, response) {
  if (!socket.destroyed) socket.end(`${JSON.stringify(response)}\n`);
}

async function dispatch(request, socket, store, config, abortController) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    throw Object.assign(new Error('Invalid request'), { code: 'invalid_request' });
  }
  const { operation, id, manageToken } = request;
  switch (operation) {
    case 'create': {
      const created = store.create({
        ttlMs: request.ttlMs,
        label: request.label,
        fields: request.fields,
        accept: request.accept,
        maxBytes: request.maxBytes,
        maxFiles: request.maxFiles,
      });
      const submitUrl = `${publicBase(config)}/handoff/${created.id}`;
      return {
        ok: true,
        ...created,
        submitUrl,
        ...linkExternality(submitUrl, config),
      };
    }
    case 'create_reveal': {
      const created = store.createReveal({
        value: request.value,
        files: request.files,
        ttlMs: request.ttlMs,
        label: request.label,
      });
      const revealUrl = `${publicBase(config)}/handoff/${created.id}`;
      return {
        ok: true,
        ...created,
        revealUrl,
        ...linkExternality(revealUrl, config),
      };
    }
    case 'info':
      // Read-only: the publicBaseUrl this running process uses (configuration
      // changes apply only after a restart), so agents never read config.json.
      return { ok: true, publicBase: publicBaseState(config) };
    case 'verify':
      return verifyLink(request.url, store, config);
    case 'status':
      return { ok: true, ...store.status(id, manageToken) };
    case 'consume':
      return { ok: true, value: store.consume(id, manageToken) };
    case 'await':
      return {
        ok: true,
        value: await store.awaitAndConsume(id, manageToken, { signal: abortController.signal }),
      };
    case 'await_viewed':
      return {
        ok: true,
        event: await store.awaitViewed(id, manageToken, { signal: abortController.signal }),
      };
    case 'revoke':
      return { ok: true, revoked: store.revoke(id, manageToken) };
    default:
      throw Object.assign(new Error('Invalid operation'), { code: 'invalid_request' });
  }
}

export async function startHandoffControlServer({
  store = handoffStore,
  config = {},
  socketPath = HANDOFF_CONTROL_SOCKET,
} = {}) {
  fs.mkdirSync(path.dirname(socketPath), { recursive: true });
  await removeStaleSocket(socketPath);
  const clients = new Set();

  const server = net.createServer({ allowHalfOpen: true }, socket => {
    clients.add(socket);
    const abortController = new AbortController();
    // Keep raw chunks: decoding each chunk separately could split a multi-byte
    // UTF-8 character now that requests can span many chunks.
    const chunks = [];
    let bytes = 0;
    let rejected = false;

    socket.on('data', chunk => {
      if (rejected) return;
      bytes += chunk.length;
      if (bytes > HANDOFF_CONTROL_REQUEST_LIMIT_BYTES) {
        rejected = true;
        chunks.length = 0;
        send(socket, { ok: false, error: 'request_too_large' });
        return;
      }
      chunks.push(chunk);
    });
    socket.on('end', async () => {
      if (rejected) return;
      try {
        const request = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        chunks.length = 0;
        send(socket, await dispatch(request, socket, store, config, abortController));
      } catch (err) {
        send(socket, safeError(err));
      }
    });
    socket.on('close', () => {
      clients.delete(socket);
      abortController.abort();
    });
    socket.on('error', () => {
      // Errors contain no request fields and are intentionally not logged.
    });
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, () => {
      server.off('error', reject);
      try {
        fs.chmodSync(socketPath, 0o600);
        resolve();
      } catch (err) {
        server.close();
        try { fs.unlinkSync(socketPath); } catch { /* preserve the original chmod error */ }
        reject(err);
      }
    });
  });

  return {
    socketPath,
    close() {
      for (const socket of clients) socket.destroy();
      server.close();
      try { fs.unlinkSync(socketPath); } catch (err) { if (err.code !== 'ENOENT') throw err; }
    },
  };
}
