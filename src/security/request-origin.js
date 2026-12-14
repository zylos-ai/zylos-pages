export function configuredPublicUrl(config) {
  if (!config.publicBaseUrl) return null;
  try {
    const url = new URL(config.publicBaseUrl);
    return ['http:', 'https:'].includes(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

export function matchesOrigin(candidate, expectedOrigin, expectedHost) {
  try {
    const url = new URL(candidate);
    return expectedOrigin ? url.origin === expectedOrigin : Boolean(url.host) && url.host === expectedHost;
  } catch {
    return false;
  }
}

export function isSameOriginRequest(req, config, { allowNullOrigin = false } = {}) {
  const { origin, referer, host } = req.headers;
  // Operator configuration is authoritative when the proxy rewrites Host.
  const expectedOrigin = configuredPublicUrl(config)?.origin;
  if (allowNullOrigin && origin === 'null') {
    return !referer || matchesOrigin(referer, expectedOrigin, host);
  }
  return matchesOrigin(origin || referer, expectedOrigin, host);
}

export function checkJsonCsrf(req, res, config, options) {
  if (isSameOriginRequest(req, config, options)) return true;
  const missing = !req.headers.origin && !req.headers.referer;
  res.status(403).json({
    error: missing ? 'CSRF validation failed: missing Origin/Referer' : 'CSRF validation failed',
  });
  return false;
}
