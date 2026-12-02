// Web Push delivery policy: which hosts may be contacted, and what a push service's answer means.
import webpush from 'web-push';

const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /^[a-z0-9-]{1,63}\.notify\.windows\.com$/];
export const RETRY_DELAYS_SECONDS = Object.freeze([30, 120, 600, 1800, 3600]);
export const MAX_ATTEMPTS = 5;

// Defense in depth: the database already refuses other endpoints; the sender never contacts anything else either.
export function allowedEndpoint(endpoint) {
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.port && !url.username && !url.password && PUSH_HOSTS.some(host => host.test(url.hostname));
  } catch { return false; }
}

export function parseRetryAfter(value, nowMs = Date.now()) {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  if (/^\d{1,7}$/.test(text)) return Number(text);
  const at = Date.parse(text);
  return Number.isFinite(at) ? Math.max(0, Math.round((at - nowMs) / 1000)) : null;
}

// status 0 means the request did not complete (network, timeout).
export function classify(status, attempt, retryAfterSeconds = null) {
  if (status >= 200 && status < 300) return {outcome: 'sent', error: null};
  if (status === 404 || status === 410) return {outcome: 'expired', error: `gone-${status}`};
  if (status === 401 || status === 403) return {outcome: 'failed', error: `auth-${status}`};
  if (status === 0 || status === 429 || status >= 500) {
    const error = status === 0 ? 'network' : status === 429 ? 'rate-limited' : `server-${status}`;
    if (attempt >= MAX_ATTEMPTS) return {outcome: 'failed', error: `${error}-exhausted`};
    const base = RETRY_DELAYS_SECONDS[Math.min(Math.max(attempt, 1), RETRY_DELAYS_SECONDS.length) - 1];
    const wait = Math.min(3600, Math.max(base, retryAfterSeconds ?? 0));
    return {outcome: 'retry', error, delaySeconds: wait};
  }
  return {outcome: 'failed', error: `rejected-${status}`};
}

export function createPushSender(vapid, {timeoutMs = 10000, client = webpush} = {}) {
  return async function send(device, payload, {ttl, urgency, topic}) {
    if (!allowedEndpoint(device.endpoint)) return {status: 400, refused: true};
    try {
      const response = await client.sendNotification({endpoint: device.endpoint, keys: {p256dh: device.p256dh, auth: device.auth}},
        JSON.stringify(payload), {vapidDetails: vapid, TTL: ttl, urgency, topic, timeout: timeoutMs});
      return {status: response.statusCode};
    } catch (error) {
      if (Number.isInteger(error?.statusCode)) {
        const headers = error.headers || {};
        return {status: error.statusCode, retryAfter: parseRetryAfter(headers['retry-after'] ?? headers['Retry-After'])};
      }
      return {status: 0};
    }
  };
}
