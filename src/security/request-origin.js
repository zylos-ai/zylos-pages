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

export function isTrustedWriteRequest(req, config) {
  const fetchSite = req.headers['sec-fetch-site'];
  if (fetchSite !== undefined) return fetchSite === 'same-origin';

  const expectedOrigin = configuredPublicUrl(config)?.origin;
  return Boolean(expectedOrigin && req.headers.origin === expectedOrigin);
}

export function checkJsonCsrf(req, res, config) {
  if (isTrustedWriteRequest(req, config)) return true;
  res.status(403).json({ error: 'CSRF validation failed' });
  return false;
}

// Unlock is a public password form with a compatibility exception for opaque webviews.
export function checkShareUnlockCsrf(req, res, config) {
  const { origin, referer, host } = req.headers;
  const expectedOrigin = configuredPublicUrl(config)?.origin;
  const matches = origin === 'null'
    ? !referer || matchesOrigin(referer, expectedOrigin, host)
    : matchesOrigin(origin || referer, expectedOrigin, host);
  if (matches) return true;
  res.status(403).json({
    error: !origin && !referer ? 'CSRF validation failed: missing Origin/Referer' : 'CSRF validation failed',
  });
  return false;
}
