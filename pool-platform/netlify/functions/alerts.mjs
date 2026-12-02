// The same-origin Pool Alerts routes on Netlify: POST /api/alerts/dispatch, /api/alerts/test and /api/alerts/ack, and
// every other path under /api/alerts, which the core answers with its own 404 or 405. All the behaviour is in
// server/alerts-proxy-core.mjs. Not deployed: the hosting gate and the Pool Alerts release each need the owner's approval
// (docs/POOL_ALERTS.md). Configuration is server-only (POOL_PLATFORM_MODE, POOL_PLATFORM_APP_ORIGIN,
// POOL_PLATFORM_ALERTS_SENDER_URL) and fails closed: without it every request is answered 404.
import {createNetlifyAlertsHandler} from '../../server/alerts-proxy-core.mjs';

export default createNetlifyAlertsHandler(process.env);

// Netlify reads this from the source at build time: plain literals only. /api/alerts and everything under it, with no
// method restricted, so the core answers every method itself. No code-based rate limit: Netlify's Free plan allows two
// rules per project and the two Auth functions hold them (netlify-adapter.test.mjs Q). The core limits each instance
// itself, before the sender is contacted, and the sender and the database keep their own limits.
export const config={
  path:['/api/alerts','/api/alerts/*']
};
