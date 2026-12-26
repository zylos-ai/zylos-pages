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

// Whether a link Pages hands out can be given to someone outside this machine:
// only an absolute http(s) URL can. A relative fallback such as /pages/... opens
// nowhere for an external reader.
export function isExternalUrl(value) {
  if (typeof value !== 'string' || value.length === 0) return false;
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

// The publicBaseUrl state of a loaded configuration, for agents that must not
// read config.json themselves: missing (unset or blank), invalid (set, but not an
// absolute http(s) URL) or ok. Only ok links are external.
export function publicBaseState(config) {
  if (!hasConfiguredPublicBaseUrl(config)) {
    return { state: 'missing', value: null, external: false, guidance: publicBaseUrlGuidance() };
  }
  const value = config.publicBaseUrl.trim();
  if (!configuredPublicUrl(config)) {
    return { state: 'invalid', value, external: false, guidance: publicBaseUrlGuidance() };
  }
  return { state: 'ok', value, external: true };
}

// Fields added to every response that carries a link: whether the link itself is
// external and, when it is not, why.
export function linkExternality(url, config) {
  if (isExternalUrl(url)) return { external: true };
  const { state } = publicBaseState(config);
  return {
    external: false,
    warning: state === 'invalid' ? 'public_base_url_invalid' : 'public_base_url_missing',
  };
}
