// Commercial Pool Alerts release automation: the parts with no network, database or clock of their own, unit-tested in
// release.test.mjs. The operations themselves are in release.mjs. Ported from the Personal Pool's release tool
// (r88510179-collab.github.io nfl-pool/push/release-lib.mjs): the token derivation, SQL splitting, evidence scrubbing,
// manifest, fingerprint guard and schedule helpers are the same; only the files and names are the Commercial ones.
import {createECDH, createHash, createHmac, randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';

export const sha256Hex = data => createHash('sha256').update(data).digest('hex');

// ---------------------------------------------------------------------------------------------------------------
// Credentials. One control key (32+ random bytes, base64url) is kept by the owner as a GitHub environment secret and as
// a server-only Vercel variable of the Maintenance Center (the same key as the Personal Pool's; tokens differ per app). Every token is DERIVED from it, per app, environment and
// purpose, so the release workflow, the Maintenance Center and the monitor compute the same tokens and nothing has to
// be copied around; the sender stores only their SHA-256. A different purpose or environment never yields the same
// token, and the control key cannot be recovered from a token.
// ---------------------------------------------------------------------------------------------------------------
export const APPS = Object.freeze(['personal', 'commercial']);
export const ENVIRONMENTS = Object.freeze(['production', 'staging']);
// owner: every owner route; status: the read-only report; monitor: the report and the dispatch only (the scheduled monitor
// holds a separate monitor key, never the control key).
export const PURPOSES = Object.freeze(['owner', 'status', 'monitor']);
const CONTROL_KEY = /^[A-Za-z0-9_-]{43,512}$/;

export function checkControlKey(value) {
  if (typeof value !== 'string' || !CONTROL_KEY.test(value) || Buffer.from(value, 'base64url').length < 32) {
    throw new Error('POOL_ALERTS_CONTROL_KEY must be at least 32 random bytes in base64url (e.g. node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64url\'))")');
  }
  return value;
}
export function deriveToken(controlKey, {app, environment, purpose}) {
  checkControlKey(controlKey);
  if (!APPS.includes(app) || !ENVIRONMENTS.includes(environment) || !PURPOSES.includes(purpose)) throw new Error('Unknown token');
  return createHmac('sha256', Buffer.from(controlKey, 'base64url')).update(`pool-alerts/v1/${app}/${environment}/${purpose}`).digest('base64url');
}
export const randomPassword = () => randomBytes(30).toString('base64url');

// ---------------------------------------------------------------------------------------------------------------
// SQL scripts over Neon's HTTP endpoint, which runs one statement per query (prepared statements): a migration file is
// split into its statements and sent as ONE batch, which Neon runs in one transaction. The top-level BEGIN and COMMIT
// are dropped (the batch is the transaction); everything else is kept byte for byte. Quotes, identifiers, comments and
// dollar-quoted bodies are honoured; a psql meta-command is refused (it would silently not run). Over TCP (the release
// workflow) the file is sent whole and unsplit; release.spec.mjs proves both give the same catalog.
// ---------------------------------------------------------------------------------------------------------------
export function splitSqlScript(text) {
  const statements = [];
  let start = 0, i = 0;
  const n = text.length;
  const push = end => {
    const statement = text.slice(start, end).trim();
    if (statement && !isOnlyComments(statement)) statements.push(statement);
    start = end + 1;
  };
  while (i < n) {
    const c = text[i], next = text[i + 1];
    if (c === '-' && next === '-') { const eol = text.indexOf('\n', i); i = eol < 0 ? n : eol + 1; continue; }
    if (c === '/' && next === '*') {
      let depth = 1; i += 2;
      while (i < n && depth) { if (text[i] === '/' && text[i + 1] === '*') { depth++; i += 2; } else if (text[i] === '*' && text[i + 1] === '/') { depth--; i += 2; } else i++; }
      if (depth) throw new Error('Unterminated block comment');
      continue;
    }
    if (c === "'" || c === '"') {
      i++;
      for (;;) {
        if (i >= n) throw new Error(`Unterminated ${c === "'" ? 'string' : 'identifier'}`);
        if (text[i] === c) { if (text[i + 1] === c) { i += 2; continue; } i++; break; }
        i++;
      }
      continue;
    }
    if (c === '$' && !/[A-Za-z0-9_]/.test(text[i - 1] || '')) {
      const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(i, i + 80));
      if (tag) {
        const close = text.indexOf(tag[0], i + tag[0].length);
        if (close < 0) throw new Error(`Unterminated dollar-quoted body ${tag[0]}`);
        i = close + tag[0].length;
        continue;
      }
    }
    if (c === '\\' && (i === 0 || text[i - 1] === '\n')) throw new Error('psql meta-commands cannot run over HTTP');
    if (c === ';') { push(i); i++; continue; }
    i++;
  }
  push(n);
  return statements.filter(statement => !/^(BEGIN|COMMIT)$/i.test(stripComments(statement).trim()));
}
function stripComments(statement) { return statement.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, ''); }
function isOnlyComments(statement) { return !stripComments(statement).trim(); }

// ---------------------------------------------------------------------------------------------------------------
// Evidence. Every report the release writes goes through scrub(): any configured secret (and anything derived from
// the control key), credentials inside a URL, and fields whose name says they hold a secret are replaced, so a report
// can be uploaded as a workflow artifact and pasted into a pull request.
// ---------------------------------------------------------------------------------------------------------------
const SECRET_FIELD = /(password|secret|private|token(?!_?sha)|connection.?(string|uri)|^uri$|authorization|control.?key)/i;
export function scrub(value, secrets = []) {
  const known = secrets.filter(s => typeof s === 'string' && s.length >= 8);
  const clean = text => {
    let out = text.replace(/(postgres(?:ql)?:\/\/[^:/@\s]+:)[^@\s]+@/gi, '$1[redacted]@');
    for (const secret of known) if (out.includes(secret)) out = out.split(secret).join('[redacted]');
    return out;
  };
  return JSON.parse(JSON.stringify(value, (key, v) => {
    if (key && SECRET_FIELD.test(key) && v !== null && typeof v !== 'boolean' && typeof v !== 'object') return '[redacted]';
    return typeof v === 'string' ? clean(v) : v;
  }));
}

// ---------------------------------------------------------------------------------------------------------------
// The release manifest (release-manifest.json): the exact migration files of this release, their SHA-256, and the
// catalog fingerprint (ops/alerts/fingerprint.sql) the database must show after each one. CI keeps it honest:
// release.spec.mjs applies them to a fresh disposable database (the fixtures' Commissioner Workspace schema) and
// compares, and release.test.mjs fails when a migration file no longer matches its digest.
// ---------------------------------------------------------------------------------------------------------------
export function loadManifest(url = new URL('./release-manifest.json', import.meta.url), root = new URL('../', import.meta.url)) {
  const manifest = JSON.parse(readFileSync(url, 'utf8'));
  const problems = [];
  for (const m of manifest.migrations) {
    for (const [file, digest] of [[m.file, m.sha256], [m.rollback, m.rollbackSha256]]) {
      const actual = sha256Hex(readFileSync(new URL(file, root)));
      if (actual !== digest) problems.push(`${file}: sha256 ${actual}, manifest ${digest}`);
    }
  }
  return {manifest, problems};
}

// Which migrations a database still needs, from its fingerprint: refuses a database that is part-way or different from
// every reviewed state.
export function migrationPlan(manifest, {fingerprint}) {
  if (fingerprint === manifest.fingerprintBefore) return {state: 'none', pending: manifest.migrations.map(m => m.id)};
  const index = manifest.migrations.findIndex(m => m.fingerprintAfter === fingerprint);
  if (index < 0) return {state: 'unknown', pending: null};
  return {state: manifest.migrations[index].id, pending: manifest.migrations.slice(index + 1).map(m => m.id)};
}

// The next run of a five-field cron expression with only list minutes and "*" elsewhere (what the Pool Alerts triggers
// use), in UTC. Anything else returns null rather than a guess.
export function nextCronRun(cron, from = Date.now()) {
  const parts = String(cron).trim().split(/\s+/);
  if (parts.length !== 5 || parts.slice(1).some(p => p !== '*') || !/^\d{1,2}(,\d{1,2})*$/.test(parts[0])) return null;
  const minutes = parts[0].split(',').map(Number).filter(m => m < 60).sort((a, b) => a - b);
  const base = new Date(from);
  base.setUTCSeconds(0, 0);
  for (let h = 0; h < 25; h++) {
    for (const m of minutes) {
      const at = Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), base.getUTCHours() + h, m);
      if (at > from) return new Date(at).toISOString();
    }
  }
  return null;
}

// Confirmation words for every operation that changes something: the workflow's "confirm" input must be exactly this.
export const confirmationFor = (operation, environment) => `${operation}-${environment}`;

// What activate accepts as phone acceptance: for each of Android and iPhone, ONE phone (by its code) that passed the whole
// acceptance: a passed check of each scenario (test, release, repeat, correction) from the owner's device checks
// (/v1/owner/checks, migrations/20261129), each accepted by the push service, reported shown and opened by the phone itself,
// over that platform's own push service (Android: Google's, iPhone: Apple's), the repeat recognised as a repeat, and the
// owner's verdict pass (the Maintenance Center records passes only when a whole run passed). The four checks of that phone
// must have been sent within one acceptance run: within RUN_WINDOW_MINUTES of one another (a run with the default waiting
// times takes under 30 minutes), so checks of separate runs never add up. Each check must be from the last 48 hours, also
// here and not only in the sender's own list. A phone reporting the other platform's push service, a check never opened,
// or a phone that passed only some scenarios does not count.
// What no server can tell apart: a desktop browser that claims to be a phone. The platform is what the browser reports,
// and a Mac's Safari uses Apple's push service as an iPhone does, desktop Chrome Google's as Android does. Physical
// status therefore rests on the owner's statement: the Maintenance Center's "I am holding this phone" tick for each
// phone, and, for production, --device-attestation naming the phones. Mirrors the Maintenance Center's evidence rules
// (smokke-dashboard public/assets/js/pool-alerts-acceptance-core.js).
export const PHONE_PUSH = Object.freeze({android: 'fcm', ios: 'apple'});
export const ACCEPTANCE_SCENARIOS = Object.freeze(['test', 'release', 'repeat', 'correction']);
export const RUN_WINDOW_MINUTES = 60;
export const EVIDENCE_HOURS = 48;
export function deviceEvidence(checks, {environment, attestation = null, now = Date.now()} = {}) {
  const list = (Array.isArray(checks) ? checks : []).filter(c => c && typeof c === 'object');
  const at = c => Date.parse(c.created_at);
  const fresh = c => Number.isFinite(at(c)) && at(c) <= now + 5 * 60000 && now - at(c) <= EVIDENCE_HOURS * 3600000;
  const good = c => c.state === 'sent' && c.owner_result === 'pass' && !!c.received_at && !!c.opened_at && (c.scenario !== 'repeat' || c.received_repeat === true);
  const phones = platform => {
    const byCode = new Map();
    for (const c of list) {
      if (c.platform !== platform || c.pushService !== PHONE_PUSH[platform] || !good(c) || !fresh(c) || !ACCEPTANCE_SCENARIOS.includes(c.scenario) || typeof c.code !== 'string') continue;
      byCode.set(c.code, [...(byCode.get(c.code) || []), c]);
    }
    const found = [];
    for (const [code, passed] of byCode) {
      // The newest window of RUN_WINDOW_MINUTES (from one passed check onward) that holds a passed check of every scenario.
      const sorted = passed.sort((a, b) => at(b) - at(a));
      for (const first of sorted) {
        const inRun = sorted.filter(c => at(c) >= at(first) && at(c) - at(first) <= RUN_WINDOW_MINUTES * 60000);
        const pick = ACCEPTANCE_SCENARIOS.map(s => inRun.find(c => c.scenario === s));
        if (pick.every(Boolean)) { found.push({code, checks: pick.map(c => c.id)}); break; }
      }
    }
    return found;
  };
  const android = phones('android'), ios = phones('ios');
  const attested = environment !== 'production' || (typeof attestation === 'string' && attestation.trim().length > 0);
  return {ok: android.length > 0 && ios.length > 0 && attested, android, ios, attested};
}

export const CHANGING = Object.freeze(['backup', 'stage', 'upgrade', 'activate', 'pause', 'resume', 'rollback']);

// Backup ACL mode "complete" (ops/alerts/fingerprint.sql): the backup role holds the reviewed SELECT on every Pool Alerts
// table and sequence. A migration that adds relations must keep that true inside its own transaction, or its guard sees
// partial coverage and commits nothing. These are the only grants a release ever adds, per migration: exactly the
// relations that migration creates, SELECT only, to the reviewed backup role. 20261127 never runs in complete mode (before
// it there is no Pool Alerts schema, hence no grant). Nothing else is ever granted, and an invalid ACL is never repaired.
export const BACKUP_GRANT_TRANSITIONS = Object.freeze({
  20261128: Object.freeze(['GRANT SELECT ON TABLE pool_platform_alerts.tests TO pool_platform_backup;',
    'GRANT SELECT ON SEQUENCE pool_platform_alerts.tests_id_seq TO pool_platform_backup;']),
  20261129: Object.freeze(['GRANT SELECT ON TABLE pool_platform_alerts.check_requests, pool_platform_alerts.checks TO pool_platform_backup;',
    'GRANT SELECT ON SEQUENCE pool_platform_alerts.checks_id_seq TO pool_platform_backup;'])
});

// The read-only fingerprint query of ops/alerts/fingerprint.sql, without its psql wrapper.
export function fingerprintQuery(text = readFileSync(new URL('../ops/alerts/fingerprint.sql', import.meta.url), 'utf8')) {
  const start = text.indexOf('WITH owner_names'), end = text.lastIndexOf('FROM parts');
  if (start < 0 || end < 0) throw new Error('fingerprint.sql has an unexpected shape');
  // Named columns (the file's own SELECT leaves them unnamed for psql -At), so every client reads all eight.
  return `SELECT * FROM (${text.slice(start, end + 'FROM parts'.length)}) AS f(schema, counts, functions, relations, triggers, sender_role, backup_mode, findings)`;
}

// ---------------------------------------------------------------------------------------------------------------
// Verify before commit. Every migration and rollback file is one transaction that ends with its own top-level COMMIT.
// The release inserts, just before that COMMIT, a check that the catalog is exactly the reviewed fingerprint: a database
// that would end up in any other state raises inside the transaction and keeps the state it had, so a release can never
// leave a half-reviewed catalog behind. Over HTTP the guard is the last statement of the batch (the batch is the
// transaction). The file itself is otherwise sent unchanged.
// ---------------------------------------------------------------------------------------------------------------
// The guard after a script's last statement says what the catalog WOULD be; the guard right after BEGIN (phase 'before')
// says what it IS, before anything ran. Both name the policy findings (ops/alerts/fingerprint.sql policy_checks) and the
// backup ACL mode they saw.
export const GUARD_MESSAGE = 'pool alerts release: the catalog would be';
export const GUARD_MESSAGE_BEFORE = 'pool alerts release: before this step the catalog is';
export function fingerprintGuard(expected, query = fingerprintQuery(), expectedBackupMode = null, phase = 'after') {
  if (expectedBackupMode !== null && !['none','complete'].includes(expectedBackupMode)) throw new Error('Unknown reviewed backup ACL mode');
  if (!/^[0-9a-f]{64}$/.test(expected || '')) throw new Error('A reviewed fingerprint is 64 lowercase hex digits');
  if (!['before', 'after'].includes(phase)) throw new Error('A guard runs before or after a script');
  if (query.includes('$pool_alerts_guard$')) throw new Error('The fingerprint query must not contain the guard delimiter');
  const message = phase === 'before' ? GUARD_MESSAGE_BEFORE : GUARD_MESSAGE;
  return `DO $pool_alerts_guard$
DECLARE got text; got_mode text; got_findings text;
BEGIN
  SELECT substr(q.schema, 15), q.backup_mode, substr(q.findings, 17) INTO got, got_mode, got_findings FROM (${query}) AS q;
  IF got IS DISTINCT FROM '${expected}' THEN
    RAISE EXCEPTION '${message} %, not the reviewed ${expected} (%, findings: %); nothing was committed', coalesce(got, 'unknown'), got_mode, coalesce(nullif(got_findings, ''), 'none');
  END IF;
  ${expectedBackupMode === null ? '' : `IF got_mode IS DISTINCT FROM 'backup_acl_mode=${expectedBackupMode}' THEN RAISE EXCEPTION '${phase === 'before' ? 'pool alerts release: before this step the backup ACL mode is %, not the reviewed ${expectedBackupMode}' : 'pool alerts release: the backup ACL mode would be %, not the reviewed ${expectedBackupMode}'}; nothing was committed', got_mode; END IF;`}
END
$pool_alerts_guard$;`;
}
export function withGuard(script, guard) {
  const match = /(^|\n)COMMIT;\s*$/.exec(script);
  if (!match) throw new Error('A migration file must end with its own top-level COMMIT;');
  const at = match.index + match[1].length;
  return `${script.slice(0, at)}${guard}\n${script.slice(at)}`;
}

// ---------------------------------------------------------------------------------------------------------------
// The identity pin. A signed-in call reaches this database only when pool_platform_current_user_id() finds BOTH the `iss`
// and the `aud` claim of the caller's Neon Auth token equal (trailing slash removed) to the one origin held in
// pool_platform_private.auth_issuer. Neon sets both claims of a user's token to the origin of the branch's own Auth URL
// (https://<host>, no path, no port), and a new branch copies its parent's row: a new QA branch therefore trusts its
// PARENT's Auth until the row is corrected. Sign-in then works, the token's signature and CORS are fine, and every RPC
// answers auth_required (found on the hosted staging app, 2026-11-27). authPinFinding compares the row with the Auth the
// branch really has. It only reads and never writes the row: the statement it prints is for the owner to run, and for
// production only after the issuer claim of a real token was checked (tests/e2e/signed-in-acceptance-core.mjs runIssuerCheck).
// ---------------------------------------------------------------------------------------------------------------
// The table's own CHECK: a lowercase https host, nothing else.
export const PINNABLE_ORIGIN = /^https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;
export function authOrigin(url) {
  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  return PINNABLE_ORIGIN.test(parsed.origin) ? parsed.origin : null;
}
// The Auth base URL in Neon's integration record of a branch (GET /projects/{project}/branches/{branch}/auth). The record is
// read as flat or nested, and null when it names none, so that an answer of another shape is reported as unreadable, never
// as a mismatch.
export function branchAuthBaseUrl(record) {
  for (const candidate of [record, record?.integration, record?.auth, record?.neon_auth]) {
    if (typeof candidate?.base_url === 'string' && candidate.base_url) return candidate.base_url;
  }
  return null;
}
// targetAuthUrl: the Neon Auth URL the release target names (what the sender is configured with).
// branch: Neon's own record of the branch's Auth: {state: 'read', baseUrl} | {state: 'absent'} (Neon Auth is not enabled)
//   | {state: 'unreadable', error}.
// pin: what the database holds: {table: boolean, issuer: string | null}.
// Returns {status: 'ok' | 'warn' | 'fail', note, detail}; detail never holds a secret (hosts and SQL text only).
export function authPinFinding({targetAuthUrl, branch, pin}) {
  const targetOrigin = authOrigin(targetAuthUrl);
  const branchOrigin = branch?.state === 'read' ? authOrigin(branch.baseUrl) : null;
  const failures = [], warnings = [];
  if (!targetOrigin) failures.push('the release target names no usable Neon Auth origin (https://<host>, no port)');
  if (branch?.state === 'absent') failures.push('Neon Auth is not enabled on this branch');
  else if (branch?.state === 'read' && !branchOrigin) failures.push('Neon reports an Auth URL that a token issuer cannot be pinned to');
  else if (branch?.state !== 'read') warnings.push(`Neon's own record of this branch's Auth could not be read${branch?.error ? ` (${branch.error})` : ''}; the release target's Auth URL was used`);
  if (targetOrigin && branchOrigin && targetOrigin !== branchOrigin) failures.push(`the release target names ${targetOrigin}, but this branch's Neon Auth is ${branchOrigin}`);
  // The branch's own record is the truth about who mints its tokens; the target's URL stands in only when Neon cannot be read.
  const expected = branchOrigin ?? (branch?.state === 'read' || branch?.state === 'absent' ? null : targetOrigin);
  const found = pin?.issuer ?? null;
  let correction = null;
  if (!pin?.table) warnings.push('pool_platform_private.auth_issuer does not exist (the baseline is not installed on this database)');
  else if (pin?.error) failures.push(`pool_platform_private.auth_issuer could not be read (${pin.error})`);
  else if (found === null) failures.push('pool_platform_private.auth_issuer holds no row, so every signed-in call would be refused');
  else if (expected && found !== expected) {
    failures.push(`the database trusts tokens of ${found}, not of this branch's own Neon Auth ${expected}: every signed-in call would be refused (auth_required)`);
    if (PINNABLE_ORIGIN.test(found)) correction = `UPDATE pool_platform_private.auth_issuer SET issuer = '${expected}' WHERE singleton AND issuer = '${found}'`;
  }
  const detail = {expected, found, targetOrigin, branchOrigin, ...(correction ? {correction} : {})};
  if (failures.length) {
    return {status: 'fail', detail, note: `${failures.join('; ')}${correction ? '. The owner corrects the row on this database only (role neondb_owner); the statement is in the evidence' : ''}`};
  }
  if (warnings.length) return {status: 'warn', detail, note: warnings.join('; ')};
  return {status: 'ok', detail, note: `the database trusts tokens of this branch's own Neon Auth (${expected})`};
}

// A new VAPID key pair (P-256), base64url: public 65 bytes uncompressed, private 32 bytes.
export function generateVapidKeys() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {publicKey: ecdh.getPublicKey().toString('base64url'), privateKey: ecdh.getPrivateKey().toString('base64url')};
}
