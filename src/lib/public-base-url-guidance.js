import { configuredPublicUrl } from '../security/request-origin.js';

export const PUBLIC_BASE_URL_CONFIG_PATH = '~/zylos/components/pages/config.json';
export const PUBLIC_BASE_URL_EXAMPLE = 'https://agent.example/pages';

export function hasConfiguredPublicBaseUrl(config) {
  return typeof config?.publicBaseUrl === 'string' && config.publicBaseUrl.trim().length > 0;
}

export function publicBaseUrlGuidance() {
  return `Set "publicBaseUrl" in ${PUBLIC_BASE_URL_CONFIG_PATH} to the externally reachable absolute Pages base URL (for example, "${PUBLIC_BASE_URL_EXAMPLE}"). This is required when Pages is behind a reverse proxy. Agents must ask the owner for the external URL when it is unknown; do not infer it from forwarded headers.`;
}

export function warnIfPublicBaseUrlMissing(config, warn) {
  if (hasConfiguredPublicBaseUrl(config)) return false;
  warn(publicBaseUrlGuidance());
  return true;
}

// Where a link's host points. `local` hosts (loopback, unspecified, link-local)
// open only on this machine or this link; `private` hosts (RFC 1918 / ULA) may
// open for people on the same network; everything else, including any DNS name
// other than localhost, is `public` in form. Nothing here resolves DNS.
function ipv4Class(text) {
  const parts = text.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  const [a, b] = parts;
  if (a === 127 || a === 0) return 'local';
  if (a === 169 && b === 254) return 'local';
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'private';
  return 'public';
}

function ipv6Class(text) {
  const lower = text.toLowerCase();
  if (lower === '::1' || lower === '::') return 'local';
  // IPv4-mapped (::ffff:a.b.c.d is normalized by URL to ::ffff:xxxx:xxxx)
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
  if (mapped) {
    const hi = parseInt(mapped[1], 16);
    const lo = parseInt(mapped[2], 16);
    return ipv4Class(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  const first = parseInt(lower.split(':')[0] || '0', 16);
  if ((first & 0xffc0) === 0xfe80) return 'local'; // fe80::/10
  if ((first & 0xfe00) === 0xfc00) return 'private'; // fc00::/7
  return 'public';
}

export function hostClass(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[') && host.endsWith(']')) return ipv6Class(host.slice(1, -1));
  if (host === 'localhost' || host.endsWith('.localhost')) return 'local';
  if (/^[0-9.]+$/.test(host)) return ipv4Class(host) ?? 'public';
  return 'public';
}

// The form of a link Pages hands out: { external, warning? }. external:true
// means the link is an absolute http(s) URL in public form; it does not promise
// that every reader can reach it. A relative link or a local host is never
// external; a private host is external but carries public_base_url_private.
function urlForm(value) {
  if (typeof value !== 'string' || value.length === 0) return { absolute: false };
  let url;
  try {
    url = new URL(value);
  } catch {
    return { absolute: false };
  }
  if (!['http:', 'https:'].includes(url.protocol)) return { absolute: false };
  return { absolute: true, host: hostClass(url.hostname) };
}

export function isExternalUrl(value) {
  const form = urlForm(value);
  return form.absolute && form.host !== 'local';
}

const HOST_WARNING = { local: 'public_base_url_local', private: 'public_base_url_private' };

// The publicBaseUrl state of a loaded configuration, for agents that must not
// read config.json themselves: missing (unset or blank), invalid (set, but not an
// absolute http(s) URL) or ok; external and warning follow the host as for links.
export function publicBaseState(config) {
  if (!hasConfiguredPublicBaseUrl(config)) {
    return { state: 'missing', value: null, external: false, guidance: publicBaseUrlGuidance() };
  }
  const value = config.publicBaseUrl.trim();
  if (!configuredPublicUrl(config)) {
    return { state: 'invalid', value, external: false, guidance: publicBaseUrlGuidance() };
  }
  const { host } = urlForm(value);
  if (host === 'public') return { state: 'ok', value, external: true };
  return {
    state: 'ok',
    value,
    external: host !== 'local',
    warning: HOST_WARNING[host],
    ...(host === 'local' ? { guidance: publicBaseUrlGuidance() } : {}),
  };
}

// Fields added to every response that carries a link: whether the link itself is
// external and, when it is not (or is only private), why.
export function linkExternality(url, config) {
  const form = urlForm(url);
  if (form.absolute) {
    if (form.host === 'public') return { external: true };
    return { external: form.host !== 'local', warning: HOST_WARNING[form.host] };
  }
  const { state } = publicBaseState(config);
  return {
    external: false,
    warning: state === 'invalid' ? 'public_base_url_invalid' : 'public_base_url_missing',
  };
}
