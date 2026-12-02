// Owner tool for Commercial Pool Alerts (no database access; it talks to the deployed sender with the owner token).
//   node ops.mjs keys                     new VAPID pair, owner and status tokens (with digests), sender password
//   node ops.mjs health                   is the sender up, which environment and version
//   node ops.mjs status                   devices, deliveries, problems, recent runs (counts only)
//   node ops.mjs notify                   run a delivery cycle now
//   node ops.mjs pause | resume           database sending switch (immediate)
//   node ops.mjs retry-failed             send again what failed (alerts still under the age limit)
// Environment: POOL_ALERTS_URL (the sender's https origin), POOL_ALERTS_OWNER_TOKEN (all but keys and health).
import {randomBytes} from 'node:crypto';
import webpush from 'web-push';
import {sha256Hex} from './auth.mjs';

const ROUTES = {status: ['GET', '/v1/owner/status'], notify: ['POST', '/v1/dispatch'], pause: ['POST', '/v1/owner/pause'],
  resume: ['POST', '/v1/owner/resume'], 'retry-failed': ['POST', '/v1/owner/retry-failed']};

export async function main(argv = process.argv.slice(2), env = process.env, print = console.log, fetcher = fetch) {
  const [command] = argv;
  if (command === 'keys') {
    const vapid = webpush.generateVAPIDKeys();
    const owner = randomBytes(32).toString('base64url'), status = randomBytes(32).toString('base64url');
    print(JSON.stringify({VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey, ownerToken: owner,
      OWNER_TOKEN_SHA256: sha256Hex(owner), statusToken: status, STATUS_TOKEN_SHA256: sha256Hex(status),
      senderPassword: randomBytes(24).toString('base64url')}, null, 2));
    print('Keep these in your password manager. Never commit them or paste them into an issue or chat.');
    return 0;
  }
  const base = String(env.POOL_ALERTS_URL || '').replace(/\/+$/, '');
  if (!/^https:\/\/[a-z0-9.-]+$/.test(base) && !/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error('POOL_ALERTS_URL must be the sender\'s https origin');
  if (command === 'health') {
    const response = await fetcher(`${base}/v1/health`, {signal: AbortSignal.timeout(30000)});
    print(JSON.stringify(await response.json(), null, 2));
    return response.ok ? 0 : 1;
  }
  const route = ROUTES[command];
  if (!route) throw new Error(`Unknown command ${command}. Use keys, health, status, notify, pause, resume or retry-failed.`);
  const token = env.POOL_ALERTS_OWNER_TOKEN;
  if (!token || token.length < 32) throw new Error('POOL_ALERTS_OWNER_TOKEN is required');
  const response = await fetcher(`${base}${route[1]}`, {method: route[0], headers: {Authorization: `Bearer ${token}`,
    ...(route[0] === 'POST' ? {'Content-Type': 'application/json'} : {})}, body: route[0] === 'POST' ? '{}' : undefined,
    signal: AbortSignal.timeout(120000)});
  print(JSON.stringify(await response.json(), null, 2));
  return response.ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().then(code => { process.exitCode = code; }, error => { console.error(error.message); process.exitCode = 2; });
}
