// Caller authentication: a signed-in pool runner's Neon Auth JWT (asks for an immediate cycle), the owner token
// (maintenance) and the read-only status token. Only SHA-256 digests of the two tokens are configured.
import {createHash, timingSafeEqual} from 'node:crypto';

const B64URL = /^[A-Za-z0-9_-]+$/;
const decode = part => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

export function bearerToken(request) {
  const match = /^Bearer ([A-Za-z0-9._~+/=-]{20,4096})$/.exec(request.headers.get('authorization') || '');
  return match ? match[1] : null;
}
export const sha256Hex = text => createHash('sha256').update(text, 'utf8').digest('hex');
export function digestMatches(token, expectedHex) {
  if (typeof token !== 'string' || !expectedHex) return false;
  const actual = Buffer.from(sha256Hex(token), 'hex'), expected = Buffer.from(expectedHex, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// EdDSA (Ed25519) tokens from the Neon Auth JWKS; issuer and audience are the Auth origin. Returns {sub} or null.
export function createJwtVerifier({jwksUrl, issuer, audience, fetcher = fetch, now = () => Date.now(), cacheMs = 600000}) {
  let keys = null, loadedAt = 0, pending = null;
  async function load(force) {
    if (!force && keys && now() - loadedAt < cacheMs) return keys;
    pending ||= (async () => {
      const response = await fetcher(jwksUrl, {headers: {Accept: 'application/json'}, redirect: 'error', signal: AbortSignal.timeout(8000)});
      if (!response.ok) throw new Error(`JWKS unavailable (${response.status})`);
      const body = await response.json();
      if (!Array.isArray(body?.keys)) throw new Error('JWKS malformed');
      keys = body.keys.filter(k => k?.kty === 'OKP' && k.crv === 'Ed25519' && typeof k.x === 'string' && typeof k.kid === 'string');
      loadedAt = now();
      return keys;
    })().finally(() => { pending = null; });
    return pending;
  }
  return async function verify(token) {
    if (typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3 || !parts.every(p => p && B64URL.test(p))) return null;
    let header, claims;
    try { header = decode(parts[0]); claims = decode(parts[1]); } catch { return null; }
    if (header?.alg !== 'EdDSA' || typeof header.kid !== 'string') return null;
    const jwk = (await load(false)).find(k => k.kid === header.kid) || (await load(true)).find(k => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', {kty: 'OKP', crv: 'Ed25519', x: jwk.x}, {name: 'Ed25519'}, false, ['verify']);
    const ok = await crypto.subtle.verify({name: 'Ed25519'}, key, Buffer.from(parts[2], 'base64url'), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;
    const seconds = now() / 1000, audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== issuer || !audiences.includes(audience)) return null;
    if (!Number.isFinite(claims.exp) || claims.exp <= seconds) return null;
    if (Number.isFinite(claims.nbf) && claims.nbf > seconds + 60) return null;
    if (typeof claims.sub !== 'string' || !claims.sub || claims.banned === true) return null;
    return {sub: claims.sub};
  };
}
