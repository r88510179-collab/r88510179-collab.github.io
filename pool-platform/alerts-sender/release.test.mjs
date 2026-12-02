// Commercial Pool Alerts release automation, unit level: no network, database or Neon. The database steps run end to
// end on PostgreSQL in release.spec.mjs; the real staging rehearsal is recorded in docs/POOL_ALERTS.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {deriveToken, splitSqlScript, scrub, loadManifest, migrationPlan, fingerprintQuery, confirmationFor, fingerprintGuard, withGuard,
  GUARD_MESSAGE, GUARD_MESSAGE_BEFORE, generateVapidKeys, nextCronRun, PINNABLE_ORIGIN, authOrigin, branchAuthBaseUrl, authPinFinding, deviceEvidence,
  BACKUP_GRANT_TRANSITIONS} from './release-lib.mjs';
import {parseArgs, run} from './release.mjs';
import {TARGETS} from './release-targets.mjs';

const KEY = Buffer.alloc(32, 5).toString('base64url');
const FILES = ['migrations/20261127_pool_alerts.sql', 'ops/alerts/rollback-20261127-pool-alerts.sql', 'migrations/20261128_pool_alerts_device_tests.sql',
  'ops/alerts/rollback-20261128-pool-alerts-device-tests.sql', 'migrations/20261129_pool_alerts_device_checks.sql',
  'ops/alerts/rollback-20261129-pool-alerts-device-checks.sql'];
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('tokens are the Personal derivation with app "commercial": the Maintenance Center computes the same ones', () => {
  // Same vectors as smokke-dashboard tests/pool-alerts-ops-api.test.mjs (test key Buffer.alloc(32, 5)).
  assert.equal(deriveToken(KEY, {app: 'commercial', environment: 'production', purpose: 'owner'}), 'MnKe2jSPYJQ4aInWkKw9D-fZOlVbee6dZOWTcVPOzqI');
  assert.equal(deriveToken(KEY, {app: 'commercial', environment: 'staging', purpose: 'status'}), 'vHCC7psgPDswIdtpDYB_KnZXLk254bz8E6PqVwr4Gc0');
  assert.throws(() => deriveToken('short', {app: 'commercial', environment: 'staging', purpose: 'owner'}), /at least 32 random bytes/);
  // The monitor's token comes from its own key: nothing it can derive is a token of the control key.
  const MONITOR_KEY = Buffer.alloc(32, 6).toString('base64url');
  const owners = ['production', 'staging'].flatMap(environment => ['owner', 'status', 'monitor'].map(purpose => deriveToken(KEY, {app: 'commercial', environment, purpose})));
  assert.equal(new Set(owners).size, 6);
  const monitors = ['production', 'staging'].flatMap(environment => ['owner', 'status', 'monitor'].map(purpose => deriveToken(MONITOR_KEY, {app: 'commercial', environment, purpose})));
  assert(!monitors.some(t => owners.includes(t)), 'the monitor key opens nothing the control key does');
});

test('the manifest names the exact Commercial migration files, and plans only reviewed states', () => {
  const {manifest, problems} = loadManifest();
  assert.deepEqual(problems, [], 'every migration and rollback file matches its digest');
  assert.deepEqual(manifest.migrations.map(m => m.id), ['20261127', '20261128', '20261129']);
  assert.deepEqual(migrationPlan(manifest, {fingerprint: manifest.fingerprintBefore}), {state: 'none', pending: ['20261127', '20261128', '20261129']});
  assert.deepEqual(migrationPlan(manifest, {fingerprint: manifest.migrations[0].fingerprintAfter}), {state: '20261127', pending: ['20261128', '20261129']});
  assert.deepEqual(migrationPlan(manifest, {fingerprint: manifest.migrations[1].fingerprintAfter}), {state: '20261128', pending: ['20261129']});
  assert.deepEqual(migrationPlan(manifest, {fingerprint: manifest.migrations[2].fingerprintAfter}), {state: '20261129', pending: []});
  assert.deepEqual(migrationPlan(manifest, {fingerprint: 'f'.repeat(64)}), {state: 'unknown', pending: null});
  const q = fingerprintQuery();
  assert.match(q, /^SELECT \* FROM \(WITH owner_names/);
  assert.match(q, /pool_platform_alerts/);
  const orderings = {'ORDER BY grantee COLLATE "C", privilege_type COLLATE "C")': 1, 'ORDER BY pg_get_constraintdef(k.oid) COLLATE "C")': 1,
    'ORDER BY ix.def COLLATE "C")': 1, 'ORDER BY s COLLATE "C")': 1, 'ORDER BY id COLLATE "C")': 3, 'ORDER BY a.attnum)': 1, 'ORDER BY a.attname::text COLLATE "C")': 1,
    'ORDER BY name COLLATE "C")': 1};
  for (const [clause, count] of Object.entries(orderings)) assert.equal(q.split(clause).length - 1, count, clause);
  assert.equal(q.split('ORDER BY').length - 1, 10, 'no other ordering: the fingerprint does not depend on the database collation');
  // The named policy checks (each a finding when true), reported in the eighth column and never part of a digest.
  for (const name of ['backup-role-shape', 'backup-role-settings', 'backup-role-membership', 'backup-role-assumable', 'backup-role-owns-objects', 'backup-role-create',
    'backup-role-executes-application-function', 'backup-role-can-write', 'backup-role-reads-auth-secrets', 'backup-role-reads-auth-secrets-indirectly',
    'backup-role-executes-definer-function', 'backup-role-reads-through-definer-view', 'alerts-acl-default-privileges', 'alerts-acl-column-grants',
    'alerts-acl-backup-grants', 'alerts-acl-schema', 'alerts-acl-backup-coverage', 'alerts-unreviewed-objects', 'alerts-exposed-through-view',
    'alerts-exposed-through-definer-call', 'alerts-ownership', 'sender-role-create', 'sender-role-unreviewed-dependencies', 'sender-role-owns-objects', 'sender-role-membership',
    'sender-role-assumable', 'sender-role-executes-other-functions', 'sender-role-database-settings', 'sender-role-data-access']) assert(q.includes(`('${name}',`), name);
  assert.match(q, /AS f\(schema, counts, functions, relations, triggers, sender_role, backup_mode, findings\)$/);
  // Sent as one statement over Neon's SQL-over-HTTP: not even a comment may hold a semicolon (the rehearsal's stand-in, like a
  // cautious reading of Neon's endpoint, treats one as a second command).
  assert(!q.replace(/'[^']*'/g, '').includes(';'), 'the fingerprint query holds no semicolon outside its string literals, not even in a comment');
});

test('the guard right after BEGIN says what the catalog IS, the one before COMMIT what it WOULD be; both name the findings and the mode', () => {
  const before = fingerprintGuard('a'.repeat(64), fingerprintQuery(), 'complete', 'before'), after = fingerprintGuard('a'.repeat(64), fingerprintQuery(), 'complete');
  assert(before.includes(GUARD_MESSAGE_BEFORE) && !before.includes(GUARD_MESSAGE));
  assert(after.includes(GUARD_MESSAGE) && !after.includes(GUARD_MESSAGE_BEFORE));
  for (const guard of [before, after]) assert.match(guard, /findings: %/);
  assert.match(before, /before this step the backup ACL mode is %/);
  assert.match(after, /the backup ACL mode would be %/);
  assert.throws(() => fingerprintGuard('a'.repeat(64), fingerprintQuery(), null, 'during'), /before or after/);
});

test('each migration and rollback splits into one HTTP batch and commits only as its reviewed catalog', () => {
  const guard = fingerprintGuard('a'.repeat(64));
  assert(guard.includes(GUARD_MESSAGE));
  assert.match(fingerprintGuard('a'.repeat(64), fingerprintQuery(), 'complete'), /backup_acl_mode=complete/);
  assert.throws(() => fingerprintGuard('a'.repeat(64), fingerprintQuery(), 'invalid'), /Unknown reviewed backup ACL mode/);
  for (const file of FILES) {
    const text = read(file);
    const statements = splitSqlScript(text);
    assert(statements.length >= 3, file);
    assert(!statements.some(s => /^(BEGIN|COMMIT)$/i.test(s.replace(/--[^\n]*/g, '').trim())), `${file}: the batch is the transaction`);
    for (const s of statements) assert(text.includes(s), `${file}: every statement is kept exactly`);
    const guarded = withGuard(text, guard);
    assert.equal(guarded.replace(`${guard}\n`, ''), text, `${file}: otherwise byte for byte`);
    assert.match(guarded, /\$pool_alerts_guard\$;\nCOMMIT;\n$/);
    assert.equal(splitSqlScript(guarded).at(-1).replace(/^(--[^\n]*\n)+/, ''), guard.replace(/;$/, ''));
  }
});

test('evidence never holds a secret; VAPID keys and schedules are well formed', () => {
  const out = scrub({note: 'postgresql://neondb_owner:hunter2hunter2@ep-x.neon.tech/neondb', password: 'abc12345', fine: 'k Sup3rS3cretValue_x1'}, ['Sup3rS3cretValue_x1']);
  assert(!JSON.stringify(out).includes('hunter2') && !JSON.stringify(out).includes('Sup3rS3cret') && out.password === '[redacted]');
  const k = generateVapidKeys();
  assert.equal(Buffer.from(k.publicKey, 'base64url').length, 65);
  assert.equal(Buffer.from(k.privateKey, 'base64url').length, 32);
  assert.match(k.publicKey, /^B[A-Za-z0-9_-]{86}$/, 'the shape pool_platform_alerts.settings accepts');
  assert.equal(nextCronRun('13,43 * * * *', Date.parse('2026-11-27T05:20:00Z')), '2026-11-27T05:43:00.000Z');
});

test('arguments and targets: an operation, a target, nothing unexpected; staging-event never runs on production', () => {
  assert.deepEqual(parseArgs(['preflight', '--target', 'staging']), {operation: 'preflight', options: {target: 'staging'}});
  assert.throws(() => parseArgs(['deploy', '--target', 'production']), /Operation must be one of/);
  assert.throws(() => parseArgs(['status', '--target', 'prod']), /--target must be production or staging/);
  assert.throws(() => parseArgs(['rollback', '--target', 'staging']), /--level must be one of/);
  assert.throws(() => parseArgs(['staging-event', '--target', 'production', '--kind', 'week-open']), /staging only/);
  assert.throws(() => parseArgs(['staging-event', '--target', 'staging', '--kind', 'broadcast']), /--kind must be week-open/);
  assert.equal(confirmationFor('stage', 'production'), 'stage-production');
  assert.throws(() => parseArgs(['adopt-tokens', '--target', 'production', '--owner-sha256', 'a'.repeat(64), '--status-sha256', 'b'.repeat(64)]), /staging only/, 'never production');
  assert.throws(() => parseArgs(['adopt-tokens', '--target', 'staging', '--owner-sha256', 'x', '--status-sha256', 'b'.repeat(64)]), /64 lowercase hex/);
  const adopt = monitor => parseArgs(['adopt-tokens', '--target', 'staging', '--owner-sha256', 'a'.repeat(64), '--status-sha256', 'b'.repeat(64), '--monitor-sha256', monitor]);
  assert.equal(adopt('c'.repeat(64)).options.monitorSha256, 'c'.repeat(64));
  assert.throws(() => adopt('xyz'), /--monitor-sha256 must be 64 lowercase hex/);
  for (const same of ['a', 'b']) assert.throws(() => adopt(same.repeat(64)), /monitor digest must differ/);
  assert.equal(TARGETS.production.database.projectId, 'fancy-brook-65396623');
  assert.equal(TARGETS.production.backup, 'required');
  assert.equal(TARGETS.staging.database.projectId, 'shy-sea-71585123', 'staging is the QA project, never the Commercial one');
  assert.notEqual(TARGETS.staging.database.projectId, TARGETS.production.database.projectId);
  for (const t of Object.values(TARGETS)) {
    assert.match(t.sender.url, new RegExp(`^https://${t.sender.branchId}-poolalerts\\.compute\\.c-\\d+\\.us-east-2\\.aws\\.neon\\.tech$`));
    assert.match(t.env.NEON_AUTH_URL, new RegExp(`^https://${t.database.endpointId}\\.neonauth\\.`), 'the target branch\'s own Neon Auth');
    assert.match(authOrigin(t.env.NEON_AUTH_URL) ?? '', PINNABLE_ORIGIN, 'each target\'s Auth origin is one the identity pin can hold');
  }
  // The hosted staging app reaches the staging sender through its own /api/alerts route: that origin, and only it (a re-stage
  // must not bring back the shared QA site's, which has no route to this sender).
  assert.equal(TARGETS.staging.env.APP_ORIGINS, 'https://pool-platform-alerts-stage-20261127.netlify.app');
  assert.equal(TARGETS.production.env.APP_ORIGINS, 'https://pool-platform-commercial-v1-app.netlify.app', 'production is untouched');
});

test('the identity pin: the database must trust tokens of the Neon Auth its own branch has', () => {
  const own = 'https://ep-own-branch.neonauth.c-8.us-east-2.aws.neon.tech', parent = 'https://ep-parent-branch.neonauth.c-8.us-east-2.aws.neon.tech';
  const read = baseUrl => ({state: 'read', baseUrl: `${baseUrl}/neondb/auth`});
  const finding = ({target = `${own}/neondb/auth`, branch = read(own), pin = {table: true, issuer: own}} = {}) => authPinFinding({targetAuthUrl: target, branch, pin});
  // The Auth origin, whatever path, case or default port the URL is written with.
  assert.equal(authOrigin(`${own.toUpperCase().replace('HTTPS', 'https')}:443/neondb/auth`), own);
  for (const unusable of ['http://ep-x.neonauth.example/neondb/auth', 'https://ep-x.neonauth.example:8443/neondb/auth', 'not a url', '', undefined]) assert.equal(authOrigin(unusable), null, String(unusable));
  assert.equal(branchAuthBaseUrl({base_url: `${own}/neondb/auth`}), `${own}/neondb/auth`);
  assert.equal(branchAuthBaseUrl({integration: {base_url: `${own}/neondb/auth`}}), `${own}/neondb/auth`);
  assert.equal(branchAuthBaseUrl({jwks_url: 'only a jwks url'}), null, 'an answer of another shape is not read as an Auth URL');
  assert.equal(branchAuthBaseUrl(null), null);

  const good = finding();
  assert.equal(good.status, 'ok');
  assert.deepEqual([good.detail.expected, good.detail.found], [own, own]);
  assert(!('correction' in good.detail), 'nothing to correct');

  // The new QA branch: its pin is the parent's. The correction is exact, names both values and guards on the stale one.
  const copied = finding({pin: {table: true, issuer: parent}});
  assert.equal(copied.status, 'fail');
  assert.match(copied.note, new RegExp(`trusts tokens of ${parent}, not of this branch's own Neon Auth ${own}`));
  assert.equal(copied.detail.correction, `UPDATE pool_platform_private.auth_issuer SET issuer = '${own}' WHERE singleton AND issuer = '${parent}'`);
  assert.match(copied.note, /the statement is in the evidence/);

  // Anything that is not a clean match is never an ok.
  assert.equal(finding({pin: {table: true, issuer: `${own}/`}}).status, 'fail', 'the table\'s CHECK refuses a trailing slash, so such a value is a different value');
  assert.equal(finding({pin: {table: true, issuer: null}}).status, 'fail', 'no row at all');
  assert.equal(finding({pin: {table: true, issuer: null}}).detail.correction, undefined, 'no UPDATE can fix an empty table');
  assert.match(finding({pin: {table: true, issuer: null}}).note, /auth_issuer holds no row, so every signed-in call would be refused/, 'said as what it is, not as a value "null"');
  assert.equal(finding({pin: {table: false, issuer: null}}).status, 'warn', 'no baseline yet: the Workspace prerequisite speaks for it');
  // Neon Auth: the target must name the branch's own, which must exist.
  const crossed = finding({target: `${parent}/neondb/auth`, pin: {table: true, issuer: own}});
  assert.equal(crossed.status, 'fail');
  assert.match(crossed.note, new RegExp(`the release target names ${parent}, but this branch's Neon Auth is ${own}`));
  assert.equal(finding({branch: {state: 'absent'}}).status, 'fail');
  assert.match(finding({branch: {state: 'absent'}}).note, /Neon Auth is not enabled on this branch/);
  // Neon's record is the truth about who mints the branch's tokens, never the target's URL: with no Neon Auth on the branch no
  // UPDATE can help (it would point the pin at an Auth that does not exist), and a target and a pin both copied from the
  // parent still get the correction to the branch's own Auth.
  const withoutAuth = finding({branch: {state: 'absent'}, pin: {table: true, issuer: parent}});
  assert.deepEqual([withoutAuth.status, withoutAuth.detail.expected, withoutAuth.detail.correction], ['fail', null, undefined]);
  assert.doesNotMatch(withoutAuth.note, /the statement is in the evidence/);
  const bothCopied = finding({target: `${parent}/neondb/auth`, pin: {table: true, issuer: parent}});
  assert.equal(bothCopied.status, 'fail');
  assert.equal(bothCopied.detail.expected, own, 'the branch\'s own Auth, from Neon\'s record');
  assert.equal(bothCopied.detail.correction, `UPDATE pool_platform_private.auth_issuer SET issuer = '${own}' WHERE singleton AND issuer = '${parent}'`);
  assert.equal(finding({target: 'https://ep-x.neonauth.example:8443/neondb/auth'}).status, 'fail');
  // When Neon's record cannot be read, the target's Auth URL stands in, and the run says so: a warning, and a real mismatch
  // against the target is still a failure.
  const unreadable = finding({branch: {state: 'unreadable', error: 'Neon API GET … answered 500'}});
  assert.equal(unreadable.status, 'warn');
  assert.match(unreadable.note, /could not be read \(Neon API GET … answered 500\); the release target's Auth URL was used/);
  assert.equal(finding({branch: {state: 'unreadable'}, pin: {table: true, issuer: parent}}).status, 'fail');
  assert.equal(finding({branch: {state: 'read', baseUrl: 'https://ep-x.neonauth.example:8443/neondb/auth'}}).status, 'fail', 'an Auth URL that cannot be pinned');
});

// A Neon API and an owner connection in memory. `issuer` is what the database's identity pin holds (default: the target's own
// Neon Auth origin), `branchAuth` what Neon reports as the branch's Neon Auth ('own' | 'absent' | 'broken' | a base URL).
function fakeNeon({target = 'production', fingerprint, workspace = true, functionExists = true, calls = [], issuer = 'own', pinTable = true, branchAuth = 'own', findings = '',
  trigger = false, markedAs = target, catalogError = null}) {
  const {manifest} = loadManifest();
  const t = TARGETS[target];
  const ownOrigin = new URL(t.env.NEON_AUTH_URL).origin;
  const pinned = issuer === 'own' ? ownOrigin : issuer;
  const authRecord = {own: {auth_provider: 'better_auth', branch_id: t.database.branchId, db_name: 'neondb', base_url: t.env.NEON_AUTH_URL, jwks_url: `${t.env.NEON_AUTH_URL}/.well-known/jwks.json`}}[branchAuth]
    ?? (branchAuth === 'absent' ? null : branchAuth === 'broken' ? {auth_provider: 'better_auth'} : {base_url: branchAuth});
  const responses = {
    [`GET /projects/${t.database.projectId}`]: {project: {id: t.database.projectId, name: t.database.projectName, compute_time_seconds: 32104, quota_reset_at: '2026-12-01T00:00:00Z'}},
    [`GET /projects/${t.database.projectId}/branches/${t.database.branchId}`]: {branch: {id: t.database.branchId, current_state: 'ready'}},
    [`GET /projects/${t.database.projectId}/branches/${t.database.branchId}/endpoints`]: {endpoints: [{id: t.database.endpointId, host: t.database.host, type: 'read_write'}]},
    [`GET /projects/${t.database.projectId}/branches/${t.database.branchId}/databases`]: {databases: [{name: 'neondb', owner_name: 'neondb_owner'}]},
    [`GET /projects/${t.database.projectId}/branches/${t.database.branchId}/roles`]: {roles: [{name: 'neondb_owner'}]},
    [`GET /projects/${t.database.projectId}/branches/${t.database.branchId}/auth`]: authRecord,
    [`GET /projects/${t.database.projectId}/connection_uri`]: {uri: `postgresql://neondb_owner:OwnerPassw0rdSecret@${t.database.host}/neondb?sslmode=require`},
    [`GET /projects/${t.database.projectId}/branches`]: {branches: [{id: t.database.branchId, name: 'production'}]},
    [`GET /projects/${t.sender.projectId}/branches/${t.sender.branchId}/functions/${t.sender.slug}`]: functionExists ? {function: {invocation_url: `${t.sender.url}/`, current_deployment: {id: 3, status: 'completed', environment: ['VAPID_PUBLIC_KEY']}}} : null,
    [`GET /projects/${t.sender.projectId}/branches/${t.sender.branchId}/triggers`]: {triggers: trigger ? [{trigger_id: 'trig-1', name: t.trigger.name, inherited: false,
      schedule: {cron: t.cron}, function_path: t.trigger.path, enabled: true}] : []},
    [`PATCH /projects/${t.sender.projectId}/branches/${t.sender.branchId}/triggers/trig-1`]: {trigger: {trigger_id: 'trig-1', enabled: false}},
    [`POST /projects/${t.sender.projectId}/branches/${t.sender.branchId}/functions/${t.sender.slug}/deployments`]: {deployment: {id: 4}}
  };
  const fetcher = async (url, init = {}) => {
    const u = new URL(url), key = `${init.method || 'GET'} ${u.pathname.replace('/api/v2', '')}`;
    calls.push(key);
    if (u.origin === new URL(t.sender.url).origin) return new Response(JSON.stringify({service: 'pool-platform-alerts', environment: target, version: 'a'.repeat(40)}), {status: 200});
    if (!(key in responses)) return new Response('{"message":"unexpected call"}', {status: 500});
    return responses[key] === null ? new Response('{"message":"not found"}', {status: 404}) : new Response(JSON.stringify(responses[key]), {status: 200});
  };
  const installed = fingerprint !== manifest.fingerprintBefore;
  const sqlFactory = async () => ({
    query: async text => {
      calls.push(`SQL ${text.slice(0, 30)}`);
      if (text.includes("to_regclass('pool_platform_private.auth_issuer')")) return [{present: String(pinTable)}];
      if (text.includes('FROM pool_platform_private.auth_issuer')) return [{issuer: pinned}];
      if (text.includes('current_user AS role')) return [{role: 'neondb_owner', database: 'neondb', workspace: String(workspace), data_api_roles: 'true',
        alerts_schema: String(installed), sender_role: installed ? '1' : '0', sender_can_login: installed ? 'false' : null}];
      if (text.includes('FROM pool_platform_alerts.settings s')) return [{environment: markedAs, key_recorded: 'true', vapid_public_key: 'B'.padEnd(87, 'A'), sending_enabled: 'false', cursor: null, devices: '0', latest_event: null}];
      if (text.includes('owner_names') && catalogError) throw new Error(catalogError);
      if (text.includes('owner_names')) return [{schema: `schema_sha256=${fingerprint}`, counts: 'functions=28 relations=15 triggers=2 sender_can_login=false', backup_mode: 'backup_acl_mode=none', findings: `policy_findings=${findings}`}];
      throw new Error(`unexpected SQL ${text.slice(0, 60)}`);
    },
    script: async () => { throw new Error('this test never runs a script'); },
    close: async () => {}
  });
  return {fetcher, sqlFactory, calls};
}
const quiet = () => {};
const git = args => (args[0] === 'rev-parse' ? 'a'.repeat(40) : '');

test('preflight of production today: reads only, and reports that the Commissioner Workspace (PR #24) must be released first', async () => {
  const {manifest} = loadManifest();
  const {fetcher, sqlFactory, calls} = fakeNeon({fingerprint: manifest.fingerprintBefore, workspace: false, functionExists: false});
  const dir = mkdtempSync(join(tmpdir(), 'commercial-release-test-'));
  const evidence = await run(['preflight', '--target', 'production', '--evidence', dir], {env: {NEON_API_KEY: 'neon-api-key-secret-123', POOL_ALERTS_CONTROL_KEY: KEY}, fetcher, sqlFactory, git, print: quiet, wait: async () => {}});
  assert.equal(evidence.ok, true, JSON.stringify(evidence.steps));
  assert.deepEqual(evidence.database.pending, ['20261127', '20261128', '20261129']);
  assert.equal(evidence.steps.find(s => s.name === 'prerequisite').status, 'warn');
  assert.match(evidence.steps.find(s => s.name === 'prerequisite').note, /Commissioner Workspace release \(PR #24\)/);
  assert.equal(evidence.steps.find(s => s.name === 'auth issuer').status, 'ok', 'production\'s pin names production\'s own Neon Auth');
  assert(calls.every(c => c.startsWith('GET ') || c.startsWith('SQL ')), 'only reads');
  assert(!calls.some(c => c.startsWith('SQL ') && !/^SQL (SELECT|WITH)/.test(c)), 'only SELECT statements');
  const written = readFileSync(evidence.file, 'utf8');
  for (const secret of ['neon-api-key-secret-123', KEY, 'OwnerPassw0rdSecret']) assert(!written.includes(secret), `the evidence never holds ${secret.slice(0, 6)}…`);
});

test('stage refuses a database without the Commissioner Workspace before it changes anything', async () => {
  const {manifest} = loadManifest();
  const {fetcher, sqlFactory, calls} = fakeNeon({fingerprint: manifest.fingerprintBefore, workspace: false, functionExists: false});
  const evidence = await run(['stage', '--target', 'production', '--confirm', 'stage-production', '--approved-commit', 'a'.repeat(40), '--bundle-sha256', 'b'.repeat(64)],
    {env: {NEON_API_KEY: 'k'.repeat(20), POOL_ALERTS_CONTROL_KEY: KEY, POOL_ALERTS_MONITOR_KEY: Buffer.alloc(32, 6).toString('base64url')}, fetcher, sqlFactory, git, print: quiet, wait: async () => {}});
  assert.equal(evidence.ok, false);
  assert.equal(evidence.steps.at(-1).name, 'prerequisite');
  assert(!calls.some(c => c.startsWith('POST ') || c.startsWith('PATCH ')), 'no backup, deployment or trigger');
  assert(!calls.some(c => c.startsWith('SQL ') && !/^SQL (SELECT|WITH)/.test(c)), 'no change in the database');
});

test('a change without its exact confirmation, or production without the approved commit, stops before anything is touched', async () => {
  const {manifest} = loadManifest();
  for (const [argv, note] of [
    [['stage', '--target', 'production'], /--confirm stage-production/],
    [['stage', '--target', 'production', '--confirm', 'stage-staging'], /--confirm stage-production/],
    [['activate', '--target', 'staging', '--confirm', 'yes'], /--confirm activate-staging/],
    [['staging-event', '--target', 'staging', '--kind', 'week-open', '--confirm', 'staging-event-production'], /--confirm staging-event-staging/],
    [['rollback', '--target', 'production', '--level', 'database', '--confirm', 'rollback'], /--confirm rollback-production/]]) {
    const {fetcher, sqlFactory, calls} = fakeNeon({fingerprint: manifest.fingerprintBefore});
    const evidence = await run(argv, {env: {NEON_API_KEY: 'k'.repeat(20), POOL_ALERTS_CONTROL_KEY: KEY}, fetcher, sqlFactory, git, print: quiet, wait: async () => {}});
    assert.equal(evidence.ok, false);
    assert.match(evidence.steps[0].note, note);
    assert.deepEqual(calls, [], `${argv.join(' ')}: nothing was contacted`);
  }
  const {fetcher, sqlFactory, calls} = fakeNeon({fingerprint: manifest.fingerprintBefore});
  const noMonitor = await run(['stage', '--target', 'production', '--confirm', 'stage-production', '--approved-commit', 'a'.repeat(40), '--bundle-sha256', 'b'.repeat(64)],
    {env: {NEON_API_KEY: 'k'.repeat(20), POOL_ALERTS_CONTROL_KEY: KEY}, fetcher, sqlFactory, git, print: quiet, wait: async () => {}});
  assert.equal(noMonitor.ok, false);
  assert.match(noMonitor.steps[0].note, /POOL_ALERTS_MONITOR_KEY is required for a production stage/);
  assert.deepEqual(calls, [], 'a missing monitor key stops before Neon is contacted');
  const wrong = await run(['stage', '--target', 'production', '--confirm', 'stage-production', '--approved-commit', 'b'.repeat(40)],
    {env: {NEON_API_KEY: 'k'.repeat(20), POOL_ALERTS_CONTROL_KEY: KEY, POOL_ALERTS_MONITOR_KEY: Buffer.alloc(32, 6).toString('base64url')}, fetcher, sqlFactory, git, print: quiet, wait: async () => {}});
  assert.match(wrong.steps.find(s => s.name === 'approved commit').note, /approved b{40}/);
  assert.deepEqual(calls, [], 'a different commit stops before Neon is contacted');
});

test('a database in no reviewed state, or marked for another environment, is refused; production identities never pass as staging', async () => {
  const unknown = fakeNeon({fingerprint: 'e'.repeat(64)});
  const evidence = await run(['preflight', '--target', 'production'], {env: {NEON_API_KEY: 'k'.repeat(20)}, fetcher: unknown.fetcher, sqlFactory: unknown.sqlFactory, git, print: quiet, wait: async () => {}});
  assert.equal(evidence.ok, false);
  const identity = evidence.steps.find(s => s.name === 'database identity');
  assert.equal(identity.status, 'fail');
  assert.match(identity.note, /matches no reviewed state/);
  assert(evidence.steps.findIndex(s => s.name === 'sender') > evidence.steps.indexOf(identity), 'preflight reports the rest too');
  const {manifest} = loadManifest();
  // A staging target whose database is marked production (a production copy, or the wrong connection) is refused for
  // exactly that, before anything else is read or changed.
  const other = fakeNeon({target: 'staging', fingerprint: manifest.migrations[1].fingerprintAfter, markedAs: 'production'});
  const staged = await run(['preflight', '--target', 'staging'], {env: {NEON_API_KEY: 'k'.repeat(20)}, fetcher: other.fetcher, sqlFactory: other.sqlFactory, git, print: quiet, wait: async () => {}});
  assert.equal(staged.ok, false);
  assert.equal(staged.steps.at(-1).name, 'database identity');
  assert.match(staged.steps.at(-1).note, /the database is marked production, not staging/);
});

test('a role or permission finding is named; pause, backup and the rollback levels that change no catalog go ahead, everything else is refused', async () => {
  const {manifest} = loadManifest();
  const final = manifest.migrations.at(-1).fingerprintAfter;
  const opts = fake => ({env: {NEON_API_KEY: 'k'.repeat(20), POOL_ALERTS_CONTROL_KEY: KEY}, fetcher: fake.fetcher, sqlFactory: fake.sqlFactory, git, print: quiet, wait: async () => {}});
  const read = await run(['status', '--target', 'staging'], opts(fakeNeon({target: 'staging', fingerprint: final, findings: 'backup-role-shape,sender-role-data-access'})));
  const identity = read.steps.find(s => s.name === 'database identity');
  assert.equal(read.ok, false);
  assert.equal(identity.status, 'fail');
  assert.match(identity.note, /backup-role-shape, sender-role-data-access/);
  assert.deepEqual(identity.findings, ['backup-role-shape', 'sender-role-data-access']);
  assert.deepEqual(read.database.policyFindings, ['backup-role-shape', 'sender-role-data-access']);
  for (const [operation, ...extra] of [['stage'], ['upgrade', '--bundle-sha256', 'b'.repeat(64)], ['activate'], ['resume']]) {
    const fake = fakeNeon({target: 'staging', fingerprint: final, findings: 'backup-role-shape'});
    const refused = await run([operation, '--target', 'staging', ...extra, '--confirm', `${operation}-staging`], opts(fake));
    assert.equal(refused.ok, false, operation);
    assert.equal(refused.steps.at(-1).name, 'database identity', operation);
    assert.match(refused.steps.at(-1).note, /backup-role-shape/, operation);
    assert(readOnly(fake.calls), `${operation}: nothing changed`);
  }
  for (const [operation, ...extra] of [['pause'], ['backup'], ['rollback', '--level', 'pause'], ['rollback', '--level', 'trigger'], ['rollback', '--level', 'sender']]) {
    const fake = fakeNeon({target: 'staging', fingerprint: final, findings: 'backup-role-shape', trigger: true});
    const safety = await run([operation, '--target', 'staging', ...extra, '--confirm', `${operation}-staging`], opts(fake));
    const warned = safety.steps.find(s => s.name === 'database identity');
    assert.equal(warned.status, 'warn', operation);
    assert.match(warned.note, /goes ahead: it changes no catalog/, operation);
    assert.equal(safety.ok, true, `${[operation, ...extra].join(' ')}: ${JSON.stringify(safety.steps.filter(s => s.status === 'fail'))}`);
    // It did its own job, and nothing in the database.
    if (extra[1] === 'trigger' || extra[1] === 'sender') assert(fake.calls.some(c => c.startsWith('PATCH ') && c.endsWith('/triggers/trig-1')), `${extra[1]}: trigger disabled`);
    if (extra[1] === 'sender') assert(fake.calls.some(c => c.startsWith('POST ') && c.endsWith('/deployments')), 'sender: deployment switched off');
    assert(!fake.calls.some(c => c.startsWith('SQL ') && !/^SQL (SELECT|WITH)/.test(c)), `${operation}: only reads in the database`);
  }
  // rollback --level database under a finding: pause, trigger and sender first, then the catalog is refused, unchanged.
  const db = fakeNeon({target: 'staging', fingerprint: final, findings: 'backup-role-shape', trigger: true});
  const rolled = await run(['rollback', '--target', 'staging', '--level', 'database', '--confirm', 'rollback-staging'], opts(db));
  assert.equal(rolled.ok, false);
  assert(db.calls.some(c => c.startsWith('PATCH ')) && db.calls.some(c => c.startsWith('POST ') && c.endsWith('/deployments')), 'the lower levels ran');
  assert.match(rolled.steps.at(-1).note, /during the rollback: .*backup-role-shape/);
  assert(!db.calls.some(c => c.startsWith('SQL ') && !/^SQL (SELECT|WITH)/.test(c)), 'no catalog change');
});

test('a catalog that cannot be read is a finding, never an unexpected error: pause and the safety levels go ahead, anything that changes refuses', async () => {
  const {manifest} = loadManifest();
  const final = manifest.migrations.at(-1).fingerprintAfter;
  const opts = fake => ({env: {NEON_API_KEY: 'k'.repeat(20), POOL_ALERTS_CONTROL_KEY: KEY}, fetcher: fake.fetcher, sqlFactory: fake.sqlFactory, git, print: quiet, wait: async () => {}});
  const unreadable = () => fakeNeon({target: 'staging', fingerprint: final, trigger: true, catalogError: 'canceling statement due to lock timeout'});
  const read = await run(['status', '--target', 'staging'], opts(unreadable()));
  const identity = read.steps.find(s => s.name === 'database identity');
  assert.equal(identity.status, 'fail');
  assert.deepEqual(identity.findings, ['catalog-unreadable']);
  assert.match(identity.catalogError, /lock timeout/);
  for (const [operation, ...extra] of [['pause'], ['rollback', '--level', 'trigger']]) {
    const safe = await run([operation, '--target', 'staging', ...extra, '--confirm', `${operation}-staging`], opts(unreadable()));
    assert.equal(safe.ok, true, `${operation}: ${JSON.stringify(safe.steps.filter(s => s.status === 'fail'))}`);
  }
  for (const operation of ['stage', 'activate', 'resume']) {
    const fake = unreadable();
    const refused = await run([operation, '--target', 'staging', '--confirm', `${operation}-staging`], opts(fake));
    assert.equal(refused.steps.at(-1).name, 'database identity', operation);
    assert(readOnly(fake.calls), `${operation}: nothing changed`);
  }
});

// The incident of 2026-11-27: a QA branch made from the Commissioner Workspace rehearsal branch kept that branch's identity pin.
const PARENT_ORIGIN = 'https://ep-wandering-bird-bdymje9r.neonauth.c-8.us-east-2.aws.neon.tech';
const STAGING_OWN_ORIGIN = 'https://ep-polished-dawn-bdd4qwyw.neonauth.c-8.us-east-2.aws.neon.tech';
const readOnly = calls => calls.every(c => c.startsWith('GET ') || c.startsWith('SQL ')) && !calls.some(c => c.startsWith('SQL ') && !/^SQL (SELECT|WITH)/.test(c));
const issuerStep = evidence => evidence.steps.find(s => s.name === 'auth issuer');

test('a new QA branch that kept its parent\'s Neon Auth pin is caught by preflight, with the exact correction, and nothing is changed', async () => {
  const {manifest} = loadManifest();
  const {fetcher, sqlFactory, calls} = fakeNeon({target: 'staging', fingerprint: manifest.fingerprintBefore, functionExists: false, issuer: PARENT_ORIGIN});
  const dir = mkdtempSync(join(tmpdir(), 'commercial-release-test-'));
  const evidence = await run(['preflight', '--target', 'staging', '--evidence', dir], {env: {NEON_API_KEY: 'neon-api-key-secret-123'}, fetcher, sqlFactory, git, print: quiet, wait: async () => {}});
  assert.equal(evidence.ok, false, 'the run fails');
  const step = issuerStep(evidence);
  assert.equal(step.status, 'fail');
  assert.match(step.note, new RegExp(`trusts tokens of ${PARENT_ORIGIN}, not of this branch's own Neon Auth ${STAGING_OWN_ORIGIN}`));
  assert.equal(step.correction, `UPDATE pool_platform_private.auth_issuer SET issuer = '${STAGING_OWN_ORIGIN}' WHERE singleton AND issuer = '${PARENT_ORIGIN}'`);
  assert.deepEqual(evidence.authIssuer, {status: 'fail', expected: STAGING_OWN_ORIGIN, found: PARENT_ORIGIN, targetOrigin: STAGING_OWN_ORIGIN, branchOrigin: STAGING_OWN_ORIGIN, correction: step.correction});
  assert(evidence.steps.some(s => s.name === 'sender') && evidence.steps.some(s => s.name === 'branch headroom'), 'preflight goes on and reports the rest');
  assert(readOnly(calls), 'only reads: the tool never writes the pin');
  const written = readFileSync(evidence.file, 'utf8');
  assert(written.includes(step.correction) && !written.includes('neon-api-key-secret-123'), 'the corrective statement is in the evidence file, no secret is');
  // The same branch once the owner ran that statement: preflight passes and says why.
  const fixed = fakeNeon({target: 'staging', fingerprint: manifest.fingerprintBefore, functionExists: false, issuer: STAGING_OWN_ORIGIN});
  const passing = await run(['preflight', '--target', 'staging', '--evidence', dir], {env: {NEON_API_KEY: 'k'.repeat(20)}, fetcher: fixed.fetcher, sqlFactory: fixed.sqlFactory, git, print: quiet, wait: async () => {}});
  assert.equal(passing.ok, true, JSON.stringify(passing.steps));
  assert.equal(issuerStep(passing).status, 'ok');
  assert.match(issuerStep(passing).note, /trusts tokens of this branch's own Neon Auth/);
});

test('operations that change something stop at a wrong pin before anything is touched; safety operations are never blocked by it', async () => {
  const {manifest} = loadManifest();
  const env = {NEON_API_KEY: 'k'.repeat(20), POOL_ALERTS_CONTROL_KEY: KEY};
  const wrongPin = () => fakeNeon({target: 'staging', fingerprint: manifest.fingerprintBefore, functionExists: false, issuer: PARENT_ORIGIN});
  for (const argv of [['stage', '--target', 'staging', '--confirm', 'stage-staging'],
    ['activate', '--target', 'staging', '--confirm', 'activate-staging'],
    // resume turns sending on as activate does: it stops at the pin too, even with the local override for the evidence.
    ['resume', '--target', 'staging', '--confirm', 'resume-staging', '--accept-without-device-evidence', 'unit test: no phone'],
    ['staging-event', '--target', 'staging', '--kind', 'week-open', '--confirm', 'staging-event-staging'],
    ['verify', '--target', 'staging']]) {
    const {fetcher, sqlFactory, calls} = wrongPin();
    const evidence = await run(argv, {env, fetcher, sqlFactory, git, print: quiet, wait: async () => {}});
    assert.equal(evidence.ok, false, argv[0]);
    assert.equal(issuerStep(evidence).status, 'fail', argv[0]);
    if (argv[0] !== 'verify') assert.equal(evidence.steps.at(-1).name, 'auth issuer', `${argv[0]} stops there`);
    assert(readOnly(calls), `${argv[0]}: no backup, migration, deployment, trigger or write of any kind`);
  }
  // pause, rollback, status, backup and adopt-tokens only warn: stopping them would leave a broken release running.
  for (const argv of [['pause', '--target', 'staging', '--confirm', 'pause-staging'],
    ['rollback', '--target', 'staging', '--level', 'pause', '--confirm', 'rollback-staging'], ['status', '--target', 'staging'], ['backup', '--target', 'staging', '--confirm', 'backup-staging']]) {
    const {fetcher, sqlFactory} = wrongPin();
    const evidence = await run(argv, {env, fetcher, sqlFactory, git, print: quiet, wait: async () => {}});
    assert.equal(issuerStep(evidence).status, 'warn', `${argv[0]}: reported, not blocking`);
    assert.equal(evidence.ok, true, `${argv[0]}: ${JSON.stringify(evidence.steps.filter(s => s.status === 'fail'))}`);
  }
});

test('Neon\'s own record of the branch\'s Auth: missing is a failure, an unreadable answer is a warning, another Auth than the target\'s is a failure', async () => {
  const {manifest} = loadManifest();
  const env = {NEON_API_KEY: 'k'.repeat(20)};
  const preflight = (options, wrap = fetcher => fetcher) => {
    const fake = fakeNeon({target: 'staging', fingerprint: manifest.fingerprintBefore, functionExists: false, ...options});
    return run(['preflight', '--target', 'staging'], {env, fetcher: wrap(fake.fetcher), sqlFactory: fake.sqlFactory, git, print: quiet, wait: async () => {}});
  };
  const absent = await preflight({branchAuth: 'absent'});
  assert.equal(issuerStep(absent).status, 'fail');
  assert.match(issuerStep(absent).note, /Neon Auth is not enabled on this branch/);
  const other = await preflight({branchAuth: `${PARENT_ORIGIN}/neondb/auth`, issuer: PARENT_ORIGIN});
  assert.equal(issuerStep(other).status, 'fail', 'the pin matches Neon\'s Auth, but the release target names another Auth');
  assert.match(issuerStep(other).note, new RegExp(`the release target names ${STAGING_OWN_ORIGIN}, but this branch's Neon Auth is ${PARENT_ORIGIN}`));
  const broken = await preflight({branchAuth: 'broken'});
  assert.equal(issuerStep(broken).status, 'warn');
  assert.equal(broken.ok, true, 'a record of another shape is reported, not guessed at');
  assert.match(issuerStep(broken).note, /the answer names no base_url/);
  const forbidden = await preflight({}, fetcher => (url, init) => (new URL(url).pathname.endsWith('/auth') ? new Response('{"message":"forbidden"}', {status: 403}) : fetcher(url, init)));
  assert.equal(issuerStep(forbidden).status, 'warn');
  assert.match(issuerStep(forbidden).note, /answered 403/);
  const staleWhileUnreadable = await preflight({issuer: PARENT_ORIGIN}, fetcher => (url, init) => (new URL(url).pathname.endsWith('/auth') ? new Response('{"message":"forbidden"}', {status: 403}) : fetcher(url, init)));
  assert.equal(issuerStep(staleWhileUnreadable).status, 'fail', 'even without Neon\'s record, a pin that differs from the target\'s Auth fails');
  const noBaseline = await preflight({pinTable: false});
  assert.equal(issuerStep(noBaseline).status, 'warn');
  assert.match(issuerStep(noBaseline).note, /does not exist/);
});

test('the release workflow, without paid GitHub features: owner only, production from main, each target its own Neon key, no environment', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/commercial-pool-alerts-release.yml', import.meta.url), 'utf8');
  const code = workflow.replace(/^\s*#.*$/gm, '');
  assert.match(code, /^on:\n  workflow_dispatch:/m, 'manual only');
  assert(!/^\s*environment:/m.test(code), 'no GitHub environment (none on a private GitHub Free repository; no reviewers without Enterprise)');
  assert.match(code, /if: github\.actor == github\.repository_owner && github\.triggering_actor == github\.repository_owner/, 'the owner alone');
  assert.match(code, /\[ "\$TARGET" = production \] && \[ "\$REF" != refs\/heads\/main \]/, 'production from main only');
  assert.match(code, /NEON_API_KEY: \$\{\{ inputs\.target == 'production' && secrets\.COMMERCIAL_PRODUCTION_NEON_API_KEY \|\| secrets\.COMMERCIAL_STAGING_NEON_API_KEY \}\}/,
    'a staging run never receives the production key');
  assert(!/secrets\.NEON_API_KEY\b/.test(code), 'no shared Neon key');
  assert.match(code, /POOL_ALERTS_MONITOR_KEY: \$\{\{ secrets\.POOL_ALERTS_MONITOR_KEY \}\}/, 'stage installs the monitor token digest');
  assert.equal(code.match(/secrets\.POOL_ALERTS_CONTROL_KEY/g).length, 2, 'the control key: checked by the guard, passed to the tool, nowhere else');
});

test('activate\'s phone evidence: one phone per platform that passed every scenario within one run, received and opened, over that platform\'s own push service; a computer that says so is refused', () => {
  const t = '2026-11-29T12:00:00Z', now = Date.parse('2026-11-29T12:30:00Z');
  let id = 0;
  const check = (code, platform, pushService, scenario, extra = {}) => ({id: ++id, code, platform, pushService, scenario, state: 'sent', owner_result: 'pass',
    created_at: t, received_at: t, opened_at: t, received_repeat: scenario === 'repeat', ...extra});
  const phone = (code, platform, pushService, extra = {}) => ['test', 'release', 'repeat', 'correction'].map(s => check(code, platform, pushService, s, extra[s] || {}));
  const both = [...phone('AAAA-AAAA', 'android', 'fcm'), ...phone('BBBB-BBBB', 'ios', 'apple')];
  const found = deviceEvidence(both, {environment: 'staging', now});
  assert.equal(found.ok, true);
  assert.deepEqual([found.android.map(p => p.code), found.ios.map(p => p.code)], [['AAAA-AAAA'], ['BBBB-BBBB']]);
  assert.equal(deviceEvidence(both, {environment: 'production', now}).ok, false, 'production also needs the owner\'s statement');
  assert.equal(deviceEvidence(both, {environment: 'production', attestation: '  ', now}).ok, false);
  assert.equal(deviceEvidence(both, {environment: 'production', attestation: 'Pixel 9 (Android 16, Chrome); iPhone 15 (iOS 26, Home Screen app)', now}).ok, true);
  // One run: the four checks of a phone within 60 minutes of one another. Halves of two runs never add up, however they
  // were passed; the newest complete run is the one reported.
  const at = (iso, list) => list.map(c => ({...c, created_at: iso}));
  const twoRuns = [...phone('AAAA-AAAA', 'android', 'fcm'), ...at('2026-11-29T09:00:00Z', phone('BBBB-BBBB', 'ios', 'apple').slice(0, 2)),
    ...at('2026-11-29T11:00:00Z', phone('BBBB-BBBB', 'ios', 'apple').slice(2))];
  assert.equal(deviceEvidence(twoRuns, {environment: 'staging', now}).ok, false, 'test and release at 09:00, repeat and correction at 11:00');
  const later = [...both, ...at('2026-11-29T12:20:00Z', phone('BBBB-BBBB', 'ios', 'apple'))];
  assert.deepEqual(deviceEvidence(later, {environment: 'staging', now}).ios[0].checks, later.slice(-4).map(c => c.id), 'the newest run');
  const withinHour = [...phone('AAAA-AAAA', 'android', 'fcm'), ...phone('BBBB-BBBB', 'ios', 'apple').map((c, i) => ({...c, created_at: new Date(Date.parse(t) + i * 19 * 60000).toISOString()}))];
  assert.equal(deviceEvidence(withinHour, {environment: 'staging', now: Date.parse(t) + 3600000}).ok, true, '57 minutes from the first to the last');
  // Not older than 48 hours here either (the sender's own list is not the only guard), and not from the future.
  assert.equal(deviceEvidence(both, {environment: 'staging', now: Date.parse(t) + 49 * 3600000}).ok, false, 'stale');
  assert.equal(deviceEvidence(both, {environment: 'staging', now: Date.parse(t) - 3600000}).ok, false, 'from the future');
  assert.equal(deviceEvidence(both.map(c => ({...c, created_at: undefined})), {environment: 'staging', now}).ok, false, 'no time');
  // What no server can tell apart: a desktop browser that reports itself as a phone (a Mac's Safari uses Apple's push
  // service). It passes this gate; the owner's statement is what excludes it (the Maintenance Center's "I am holding this
  // phone", and --device-attestation for production). An honest desktop is refused.
  assert.equal(deviceEvidence(both, {environment: 'staging', now}).ok, true, 'indistinguishable from a phone by design: see the attestation');
  const refused = [
    [phone('AAAA-AAAA', 'android', 'fcm'), 'no iPhone'],
    [[...phone('AAAA-AAAA', 'desktop', 'fcm'), ...phone('BBBB-BBBB', 'ios', 'apple')], 'a computer that reports itself as one is not an Android phone'],
    [[...phone('AAAA-AAAA', 'android', 'apple'), ...phone('BBBB-BBBB', 'ios', 'apple')], 'Android over Apple\'s push service is not an Android phone'],
    [[...phone('AAAA-AAAA', 'android', 'fcm'), ...phone('BBBB-BBBB', 'ios', 'fcm')], 'an "iPhone" over Google\'s push service is a browser pretending'],
    [[...phone('AAAA-AAAA', 'android', 'fcm'), ...phone('BBBB-BBBB', 'ios', 'apple', {correction: {opened_at: null}})], 'a scenario never opened'],
    [[...phone('AAAA-AAAA', 'android', 'fcm'), ...phone('BBBB-BBBB', 'ios', 'apple', {release: {received_at: null}})], 'a scenario never reported by the phone'],
    [[...phone('AAAA-AAAA', 'android', 'fcm'), ...phone('BBBB-BBBB', 'ios', 'apple', {repeat: {received_repeat: false}})], 'a repeat not recognised as one'],
    [[...phone('AAAA-AAAA', 'android', 'fcm'), ...phone('BBBB-BBBB', 'ios', 'apple', {test: {owner_result: 'fail'}})], 'the owner failed one'],
    [[...phone('AAAA-AAAA', 'android', 'fcm'), ...phone('BBBB-BBBB', 'ios', 'apple', {test: {owner_result: null}})], 'one without a verdict'],
    [[...phone('AAAA-AAAA', 'android', 'fcm'), ...phone('BBBB-BBBB', 'ios', 'apple', {correction: {state: 'failed'}})], 'one not accepted'],
    [[...phone('AAAA-AAAA', 'android', 'fcm'), ...phone('BBBB-BBBB', 'ios', 'apple').slice(0, 3)], 'an iPhone that passed only three scenarios'],
    [[...phone('AAAA-AAAA', 'android', 'fcm'), ...phone('BBBB-BBBB', 'ios', 'apple').slice(0, 2), ...phone('CCCC-CCCC', 'ios', 'apple').slice(2)], 'two iPhones that each passed half'],
    [[...phone('AAAA-AAAA', 'android', undefined), ...phone('BBBB-BBBB', 'ios', 'apple')], 'no push service reported'],
    [null, 'nothing'], [[null, 7, 'x'], 'junk']];
  for (const [checks, why] of refused) assert.equal(deviceEvidence(checks, {environment: 'staging', now}).ok, false, why);
});

test('backup ACL grant transitions: SELECT only, to the backup role only, on exactly the relations each migration creates', () => {
  const {manifest} = loadManifest();
  assert.deepEqual(Object.keys(BACKUP_GRANT_TRANSITIONS).sort(), ['20261128', '20261129'], '20261127 runs before any Pool Alerts grant can exist');
  for (const [id, grants] of Object.entries(BACKUP_GRANT_TRANSITIONS)) {
    const migration = manifest.migrations.find(m => m.id === id);
    assert(migration, id);
    const text = read(migration.file);
    const created = new Set([...text.matchAll(/CREATE TABLE (pool_platform_alerts\.[a-z_]+)/g)].map(m => m[1]));
    for (const table of [...created]) if (/GENERATED ALWAYS AS IDENTITY/.test(text.split(`CREATE TABLE ${table}`)[1].split(');')[0])) created.add(`${table}_id_seq`);
    const named = new Set();
    for (const grant of grants) {
      const m = /^GRANT SELECT ON (TABLE|SEQUENCE) ([a-z_., ]+) TO pool_platform_backup;$/.exec(grant);
      assert(m, `${id}: ${grant}`);
      for (const rel of m[2].split(',').map(x => x.trim())) named.add(rel);
    }
    assert.deepEqual([...named].sort(), [...created].sort(), `${id}: every relation it creates, and nothing else`);
  }
});

test('upgrade: staging only, the exact bundle digest, its confirmation; refuses before any change when the sender is not set up', async () => {
  assert.throws(() => parseArgs(['upgrade', '--target', 'production', '--bundle-sha256', 'a'.repeat(64)]), /staging only/);
  assert.throws(() => parseArgs(['upgrade', '--target', 'staging']), /--bundle-sha256/);
  assert.throws(() => parseArgs(['upgrade', '--target', 'staging', '--bundle-sha256', 'xyz']), /--bundle-sha256/);
  assert.equal(parseArgs(['upgrade', '--target', 'staging', '--bundle-sha256', 'a'.repeat(64)]).operation, 'upgrade');
  const {manifest} = loadManifest();
  const env = {NEON_API_KEY: 'k'.repeat(20)};
  const noConfirm = await run(['upgrade', '--target', 'staging', '--bundle-sha256', 'a'.repeat(64)], {env, ...fakeNeon({target: 'staging', fingerprint: manifest.migrations[1].fingerprintAfter}), git, print: quiet, wait: async () => {}});
  assert.equal(noConfirm.steps.at(-1).name, 'confirmation');
  for (const functionExists of [false, true]) {
    const calls = [];
    const {fetcher, sqlFactory} = fakeNeon({target: 'staging', fingerprint: manifest.migrations[1].fingerprintAfter, functionExists, calls});
    const e = await run(['upgrade', '--target', 'staging', '--confirm', 'upgrade-staging', '--bundle-sha256', 'a'.repeat(64)], {env, fetcher, sqlFactory, git, print: quiet, wait: async () => {}});
    assert.equal(e.ok, false);
    assert.equal(e.steps.at(-1).name, 'sender', functionExists ? 'a sender without the owner\'s token digests' : 'no sender yet');
    assert(!e.steps.some(s => s.name === 'control key'), 'upgrade never needs the control key');
    assert(calls.every(c => c.startsWith('GET ') || /^SQL (SELECT|WITH)/.test(c)), 'nothing was changed');
  }
});
