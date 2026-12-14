#!/usr/bin/env node
/**
 * zylos-pages
 *
 * Markdown-to-HTML rendering component for zylos.
 * Write .md files, get beautiful web pages.
 */

import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.join(process.env.HOME, 'zylos/.env') });

import express from 'express';
import { getConfig, watchConfig, DATA_DIR } from './lib/config.js';
import { initCache } from './cache/pageCache.js';
import { startWatcher, stopWatcher } from './services/watchService.js';
import { securityHeaders } from './security/headers.js';
import { setupAuth } from './security/auth.js';
import { configuredPublicUrl } from './security/request-origin.js';
import { setupCookieBoundary } from './security/cookie-boundary.js';
import { createRateLimiter } from './security/rateLimit.js';
import { setupShareApi } from './routes/share-api.js';
import { setupRawApi } from './routes/raw-api.js';
import { setupStateApi } from './routes/state-api.js';
import { setupAttachmentApi } from './routes/attachment-api.js';
import { cleanupShares } from './sharing/share-manager.js';
import { setupAssetRoute } from './routes/asset.js';
import { setupLogicalAssetRoute } from './routes/logical-assets.js';
import { setupPageApi } from './routes/page-api.js';
import { setupBridgeApi } from './routes/bridge-api.js';
import { setupHandoffRoutes } from './routes/handoff.js';
import { handoffStore } from './handoff/handoff-store.js';
import { startHandoffControlServer } from './handoff/handoff-control.js';
import { publicBaseUrlGuidance, warnIfPublicBaseUrlMissing } from './lib/public-base-url-guidance.js';
import { adminRoute } from './routes/admin.js';
import { pageRoute } from './routes/pages.js';
import { logger } from './utils/logger.js';

// Initialize
console.log(`[pages] Starting...`);
console.log(`[pages] Data directory: ${DATA_DIR}`);

// Load configuration
let config = getConfig();
console.log(`[pages] Config loaded, enabled: ${config.enabled}`);
console.log(`[pages] Content dir: ${config.contentDir}`);
console.log(`[pages] Security: rawHtml=${config.security.allowRawHtml}, maxFileSize=${config.security.maxFileSizeBytes}, maxAttachmentSize=${config.security.maxAttachmentSizeBytes}, timeout=${config.security.renderTimeoutMs}ms`);
console.log(`[pages] Cache: max=${config.cache.maxEntries}, ttl=${config.cache.ttlSeconds}s`);
console.log(`[pages] Owner authentication: ${typeof config.auth?.password === 'string' && config.auth.password.length > 0 ? 'configured' : 'misconfigured (missing password; protected routes return 503)'}`);
console.log(`[pages] Sharing: enabled=${config.sharing?.enabled ?? true}`);
// `sharing.allowPermanent` was removed in 0.7.5 — permanent links are always
// allowed now. Removing the gate LOOSENS behaviour for anyone who had set it
// to false, so say so out loud rather than silently ignoring their setting.
if (config.sharing && 'allowPermanent' in config.sharing) {
  console.warn('[pages] config sharing.allowPermanent is no longer supported and is ignored; permanent share links are always allowed. Remove the key from config.json.');
}

if (!config.enabled) {
  console.log(`[pages] Component disabled in config, exiting.`);
  process.exit(0);
}

const publicBaseUrlMissing = warnIfPublicBaseUrlMissing(config, (guidance) => {
  logger.warn('secure handoff is enabled but publicBaseUrl is not configured', {
    configKey: 'publicBaseUrl',
    guidance,
  });
});
if (!publicBaseUrlMissing && !configuredPublicUrl(config)) {
  logger.warn('publicBaseUrl is invalid; browser writes without Sec-Fetch-Site are rejected', {
    configKey: 'publicBaseUrl',
    guidance: publicBaseUrlGuidance(),
  });
}

let server = null;
let cleanupTimer = null;
let handoffCleanupTimer = null;
let handoffControl = null;

// Watch for config changes
watchConfig((newConfig) => {
  console.log('[pages] Config changed; restart Pages to apply configuration changes.');
  if (!newConfig.enabled) {
    console.log(`[pages] Component disabled, stopping...`);
    shutdown();
  }
});

// Main component logic
async function main() {
  // Initialize cache (render service uses worker_threads — no main-thread init needed)
  initCache({
    maxEntries: config.cache.maxEntries,
    ttlSeconds: config.cache.ttlSeconds,
  });

  // Start file watcher
  startWatcher(config.contentDir);

  // Create Express app
  const app = express();
  app.set('trust proxy', config.proxy?.trust ?? 'loopback');

  // Keep foreign component cookies out of every Pages route, including the
  // public static and handoff routes registered before owner authentication.
  setupCookieBoundary(app);

  // Security headers
  app.use(securityHeaders());

  // Rate limiting
  app.use(createRateLimiter(config.rateLimit));

  // Serve static assets (CSS/JS) — before auth so login page can load them
  const assetsDir = path.join(import.meta.dirname, '..', 'assets');
  const staticOptions = {
    maxAge: '1d',
    immutable: true,
  };
  app.use('/_assets', express.static(assetsDir, staticOptions));

  // One-time handoff forms are public bearer paths. Register them before the
  // owner-auth wall; create/status/consume/revoke remain local helpers only.
  const handoffConfig = { ...config.handoff, publicBaseUrl: config.publicBaseUrl };
  setupHandoffRoutes(app, handoffConfig);
  handoffControl = await startHandoffControlServer({
    config: handoffConfig,
  });

  // Share API routes (after auth — requires authenticated session)
  const sharingConfig = config.sharing || { enabled: true };

  // Cookie-based session authentication
  setupAuth(app, config.auth || {}, sharingConfig, config);

  // Share API routes (after auth — requires authenticated session)
  if (sharingConfig.enabled !== false) {
    setupShareApi(app, sharingConfig, config);
  }
  setupRawApi(app, config);
  setupStateApi(app, config);
  setupAttachmentApi(app, config);
  setupBridgeApi(app, config);
  setupPageApi(app, config);

  // Routes
  app.get('/', adminRoute());
  setupLogicalAssetRoute(app, config);
  setupAssetRoute(app, config);
  app.get('/:slug(*)', pageRoute(config));

  // Error handler
  app.use((err, req, res, _next) => {
    const status = err.statusCode || err.status || 500;
    const safeStatus = status >= 400 && status < 500 ? status : 500;
    const message = safeStatus === 500 ? 'Internal Server Error' : (err.message || 'Bad Request');
    logger[safeStatus === 500 ? 'error' : 'warn']('unhandled error', { err: err.message, path: req.path, status: safeStatus });
    res.status(safeStatus).send(message);
  });

  // Start server
  const port = config.port;
  server = app.listen(port, '127.0.0.1', () => {
    console.log(`[pages] Server listening on 127.0.0.1:${port}`);
    logger.info('server started', { port, contentDir: config.contentDir });
  });

  // Hourly cleanup of expired share SESSIONS only. Share rows themselves are
  // never deleted (see cleanupShares) so that expired and revoked links stay
  // resolvable — `share-info` needs the row to answer which document a link was.
  cleanupTimer = setInterval(() => {
    try { cleanupShares(); } catch (err) {
      logger.error('share cleanup failed', { err: err.message });
    }
  }, 3600_000);
  handoffCleanupTimer = setInterval(() => handoffStore.cleanup(), 60_000);
  handoffCleanupTimer.unref?.();
}

// Graceful shutdown
function shutdown() {
  console.log(`[pages] Shutting down...`);
  stopWatcher();
  if (cleanupTimer) clearInterval(cleanupTimer);
  if (handoffCleanupTimer) clearInterval(handoffCleanupTimer);
  handoffControl?.close();
  if (server) {
    server.close(() => {
      console.log(`[pages] Server closed`);
      process.exit(0);
    });
    // Force close after 5s
    setTimeout(() => process.exit(1), 5000);
  } else {
    process.exit(0);
  }
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Run
main().catch(err => {
  console.error(`[pages] Fatal error:`, err);
  process.exit(1);
});
