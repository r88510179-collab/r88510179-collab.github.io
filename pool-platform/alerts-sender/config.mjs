// Configuration of the Commercial Pool Alerts sender. Everything comes from the deployment's protected environment;
// nothing secret is in source. The database itself says which environment it is and which VAPID public key browsers
// subscribed with, and the sender refuses to work when either differs from its own (app.mjs guard).
export const SENDER_ROLE = 'pool_platform_alerts_sender';
const HEX64 = /^[0-9a-f]{64}$/;
const B64URL = /^[A-Za-z0-9_-]+$/;

function required(env, name) {
  const value = env[name];
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Missing required setting ${name}`);
  return value.trim();
}
function plainHttps(value, name) {
  let url;
  try { url = new URL(value); } catch { throw new Error(`${name} is not a URL`); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error(`${name} must be a plain https URL`);
  return url.href.replace(/\/$/, '');
}
function optionalDigest(env, name) {
  const value = env[name];
  if (value === undefined || value === '') return null;
  if (!HEX64.test(value)) throw new Error(`${name} must be a lowercase SHA-256 hex digest`);
  return value;
}

export function parseOrigins(list) {
  const origins = String(list || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!origins.length) throw new Error('At least one app origin is required');
  for (const origin of origins) {
    let url;
    try { url = new URL(origin); } catch { throw new Error(`Invalid app origin ${origin}`); }
    if (url.protocol !== 'https:' || url.origin !== origin) throw new Error(`App origin must be an exact https origin: ${origin}`);
  }
  return [...new Set(origins)];
}

export function loadConfig(env) {
  const environment = required(env, 'POOL_ALERTS_ENV');
  if (!['production', 'staging', 'test'].includes(environment)) throw new Error('POOL_ALERTS_ENV must be production, staging or test');
  const databaseUrl = required(env, 'POOL_ALERTS_DATABASE_URL');
  let db;
  try { db = new URL(databaseUrl); } catch { throw new Error('POOL_ALERTS_DATABASE_URL is not a URL'); }
  if (!['postgres:', 'postgresql:'].includes(db.protocol)) throw new Error('POOL_ALERTS_DATABASE_URL must be a postgres URL');
  if (decodeURIComponent(db.username) !== SENDER_ROLE) throw new Error(`The sender must connect as ${SENDER_ROLE}, never as an owner`);
  const authUrl = plainHttps(required(env, 'NEON_AUTH_URL'), 'NEON_AUTH_URL');
  const origins = parseOrigins(required(env, 'APP_ORIGINS'));
  const publicKey = required(env, 'VAPID_PUBLIC_KEY'), privateKey = required(env, 'VAPID_PRIVATE_KEY');
  if (!B64URL.test(publicKey) || Buffer.from(publicKey, 'base64url').length !== 65) throw new Error('VAPID_PUBLIC_KEY must be a 65-byte base64url P-256 key');
  if (!B64URL.test(privateKey) || Buffer.from(privateKey, 'base64url').length !== 32) throw new Error('VAPID_PRIVATE_KEY must be a 32-byte base64url key');
  const subject = required(env, 'VAPID_SUBJECT');
  if (!/^mailto:[^\s@]+@[^\s@]+$/.test(subject) && !/^https:\/\/[^\s]+$/.test(subject)) throw new Error('VAPID_SUBJECT must be a mailto: or https: contact');
  const ownerTokenSha256 = optionalDigest(env, 'OWNER_TOKEN_SHA256'), statusTokenSha256 = optionalDigest(env, 'STATUS_TOKEN_SHA256');
  // The monitor's own token: it may read /v1/status and ask for a dispatch, nothing else (no owner route). It comes from
  // a separate key, so its digest can never be one of the owner's.
  const monitorTokenSha256 = optionalDigest(env, 'MONITOR_TOKEN_SHA256');
  if (monitorTokenSha256 && [ownerTokenSha256, statusTokenSha256].includes(monitorTokenSha256)) {
    throw new Error('MONITOR_TOKEN_SHA256 must differ from the owner and status digests (the monitor holds its own key)');
  }
  return Object.freeze({
    environment, databaseUrl, authUrl,
    jwksUrl: `${authUrl}/.well-known/jwks.json`,
    authOrigin: new URL(authUrl).origin,
    origins: Object.freeze(origins),
    vapid: Object.freeze({publicKey, privateKey, subject}),
    // Deployment switch; sending also needs the database switch (settings.sending_enabled).
    sendingAllowed: env.POOL_ALERTS_SENDING === 'enabled',
    ownerTokenSha256, statusTokenSha256, monitorTokenSha256,
    version: typeof env.POOL_ALERTS_VERSION === 'string' && /^[0-9a-f]{7,40}$/.test(env.POOL_ALERTS_VERSION) ? env.POOL_ALERTS_VERSION : 'unversioned'
  });
}
