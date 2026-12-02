// Neon Function entry point (bundled to one dist/index.mjs by `npm run bundle`). Configuration is read once per
// instance; a configuration the guards refuse answers 503 "misconfigured" (the reason is logged, never a secret).
import pg from 'pg';
import {loadConfig} from './config.mjs';
import {createJwtVerifier} from './auth.mjs';
import {createPushSender} from './push.mjs';
import {createDb} from './cycle.mjs';
import {createApp} from './app.mjs';

let app = null, failure = null;

export function buildFromEnv(env, overrides = {}) {
  const cfg = loadConfig(env);
  // A small pool with a short idle timeout, so the database compute can scale to zero between cycles.
  const pool = overrides.pool || new pg.Pool({connectionString: cfg.databaseUrl, max: 3, idleTimeoutMillis: 2000, connectionTimeoutMillis: 10000});
  pool.on?.('error', () => {});
  return createApp({
    cfg,
    db: overrides.db || createDb(pool),
    send: overrides.send || createPushSender(cfg.vapid),
    verifyJwt: overrides.verifyJwt || createJwtVerifier({jwksUrl: cfg.jwksUrl, issuer: cfg.authOrigin, audience: cfg.authOrigin}),
    log: message => console.log(`[pool-platform-alerts] ${message}`)
  });
}

export default {
  async fetch(request) {
    if (!app && !failure) {
      try { app = buildFromEnv(process.env); }
      catch (error) { failure = error; console.error(`[pool-platform-alerts] configuration refused: ${error.message}`); }
    }
    if (failure) {
      return new Response(JSON.stringify({error: 'misconfigured'}), {status: 503,
        headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'}});
    }
    return app.fetch(request);
  }
};
