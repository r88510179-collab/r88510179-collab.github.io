// Commercial Pool Alerts release automation end to end on a disposable PostgreSQL 18 (run by the Commercial Pool Alerts
// workflow after the SQL fixtures): the real release.mjs against a database built from the fixtures' Commissioner
// Workspace schema (the state production reaches after PR #24), a Neon API stand-in (project, branches, endpoints,
// connection URI, reset_password as Neon does it, functions with Neon's merge semantics, triggers), an emulation of
// Neon's SQL-over-HTTP endpoint (one statement per query, a batch is one transaction, raw text values), and the real
// Commercial sender served locally from whatever environment the release deployed.
// Set COMMERCIAL_RELEASE_PG to a superuser URL of a throwaway local cluster (127.0.0.1 or localhost only).
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtempSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {run, ownerSql} from './release.mjs';
import {loadManifest, fingerprintQuery, randomPassword, fingerprintGuard, withGuard, GUARD_MESSAGE, deriveToken} from './release-lib.mjs';
import {createApp} from './app.mjs';
import {loadConfig} from './config.mjs';
import {createDb} from './cycle.mjs';

const ADMIN = process.env.COMMERCIAL_RELEASE_PG;
if (!ADMIN || !['127.0.0.1', 'localhost'].includes(new URL(ADMIN).hostname)) throw new Error('Set COMMERCIAL_RELEASE_PG to a disposable local cluster');
const admin = new URL(ADMIN), port = admin.port || '5432';
const DB = 'pool_e2e_release';
const url = (database, user = decodeURIComponent(admin.username), password = decodeURIComponent(admin.password)) =>
  `postgresql://${encodeURIComponent(user)}${password ? `:${encodeURIComponent(password)}` : ''}@127.0.0.1:${port}/${database}?sslmode=disable`;
const appDir = fileURLToPath(new URL('../', import.meta.url));
const {manifest} = loadManifest();
const asAdmin = async (database, fn) => { const c = new pg.Client({connectionString: url(database)}); await c.connect(); try { return await fn(c); } finally { await c.end(); } };
const fingerprintOf = () => asAdmin(DB, async c => String((await c.query(fingerprintQuery())).rows[0].schema).slice('schema_sha256='.length));
const senderRoles = () => asAdmin('postgres', async c => Number((await c.query("SELECT count(*) FROM pg_roles WHERE rolname = 'pool_platform_alerts_sender'")).rows[0].count));
const results = [];
const scenario = async (name, fn) => { await fn(); results.push(name); console.log(`ok - ${name}`); };

// ------------------------------------------------------------------------------------------------ the database
// The sender role is cluster-wide: a previous suite on this cluster may have left it behind.
await asAdmin('postgres', async c => {
  await c.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await c.query("DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pool_platform_alerts_sender') THEN DROP ROLE pool_platform_alerts_sender; END IF; END $$");
  await c.query(`CREATE DATABASE ${DB}`);
});
const env0 = {...process.env, PGHOST: '127.0.0.1', PGPORT: port, PGUSER: decodeURIComponent(admin.username), PGPASSWORD: decodeURIComponent(admin.password)};
for (const file of ['tests/e2e/final-results-e2e-db-fixture.sql', 'tests/fixtures/deployed/qa-submission-paths-20261112.sql', 'tests/fixtures/commissioner-workspace-schema.sql']) {
  execFileSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', DB, '-f', join(appDir, file)], {env: env0, cwd: join(appDir, 'tests/fixtures'), stdio: ['ignore', 'ignore', 'pipe']});
}
// The identity pin of the Commercial baseline (tests/release/production-replica-schema.sql), as a NEW QA branch has it: copied
// from its parent, so it names the PARENT's Neon Auth, not this database's own (target.env.NEON_AUTH_URL below).
const PARENT_ORIGIN = 'https://ep-rehearsal-parent.neonauth.example.invalid', OWN_ORIGIN = 'https://ep-rehearsal.neonauth.example.invalid';
await asAdmin(DB, c => c.query(`CREATE SCHEMA pool_platform_private;
  CREATE TABLE pool_platform_private.auth_issuer (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    issuer text NOT NULL CHECK (issuer ~ '^https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?$')
  );
  ALTER TABLE pool_platform_private.auth_issuer ENABLE ROW LEVEL SECURITY;
  INSERT INTO pool_platform_private.auth_issuer(issuer) VALUES ('${PARENT_ORIGIN}')`));

// Neon's SQL-over-HTTP endpoint, emulated.
const sqlOverHttpOn = async (connectionString, body) => {
  const c = new pg.Client({connectionString, types: {getTypeParser: () => value => value}});
  await c.connect();
  const shape = r => ({fields: r.fields.map(f => ({name: f.name})), rows: r.rows});
  try {
    if (body.queries) {
      await c.query('BEGIN');
      try { const out = []; for (const q of body.queries) out.push(shape(await c.query({text: q.query, values: q.params, rowMode: 'array'}))); await c.query('COMMIT'); return {status: 200, body: {results: out}}; }
      catch (e) { await c.query('ROLLBACK'); return {status: 400, body: {message: e.message, code: e.code}}; }
    }
    if (/;\s*\S/.test(body.query.replace(/'[^']*'|\$(\w*)\$[\s\S]*?\$\1\$/g, ''))) return {status: 400, body: {message: 'cannot insert multiple commands into a prepared statement', code: '42601'}};
    try { return {status: 200, body: shape(await c.query({text: body.query, values: body.params, rowMode: 'array'}))}; }
    catch (e) { return {status: 400, body: {message: e.message, code: e.code}}; }
  } finally { await c.end(); }
};
const httpOnly = async (input, init = {}) => {
  const r = await sqlOverHttpOn(init.headers['Neon-Connection-String'], JSON.parse(init.body));
  return new Response(JSON.stringify(r.body), {status: r.status});
};

await scenario('verify before commit: a migration that would not end as the reviewed catalog commits nothing, over TCP and as an HTTP batch', async () => {
  const body = readFileSync(join(appDir, manifest.migrations[0].file), 'utf8');
  for (const transport of ['tcp', 'http']) {
    assert.equal(await fingerprintOf(), manifest.fingerprintBefore);
    const sql = await ownerSql({uri: url(DB), transport, fetcher: httpOnly});
    try {
      await assert.rejects(sql.script(withGuard(body, fingerprintGuard('0'.repeat(64)))),
        e => e.message.includes(GUARD_MESSAGE) && e.message.includes(manifest.migrations[0].fingerprintAfter), `${transport}: the guard names what the catalog would have been`);
      assert.equal(await fingerprintOf(), manifest.fingerprintBefore, `${transport}: nothing was committed`);
      assert.equal(await senderRoles(), 0, `${transport}: not even the role`);
    } finally { await sql.close(); }
  }
});

// ------------------------------------------------------------------------------------------------ stand-ins
let current = null;
const senderServer = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const request = new Request(`http://127.0.0.1${req.url}`, {method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks)});
  const answer = current ? await current.fetch(request) : new Response('{"error":"not deployed"}', {status: 503});
  res.writeHead(answer.status, Object.fromEntries(answer.headers));
  res.end(Buffer.from(await answer.arrayBuffer()));
});
await new Promise(resolve => senderServer.listen(0, '127.0.0.1', resolve));
const senderUrl = `http://127.0.0.1:${senderServer.address().port}`;
const pools = [];
const pushes = [];
function deployLocally(env) {
  const cfg = loadConfig(env);
  const pool = new pg.Pool({connectionString: cfg.databaseUrl, max: 3});
  pool.on('error', () => {});
  pools.push(pool);
  current = createApp({cfg, db: createDb(pool), send: async device => { pushes.push(device.endpoint); return {status: 201}; }, verifyJwt: async () => { throw new Error('no member tokens in this rehearsal'); }});
}
const target = Object.freeze({
  app: 'commercial', environment: 'staging', trigger: {name: 'pool-alerts', path: '/v1/cron'}, backupPrefix: 'backup-before-pool-alerts', cron: '13 * * * *', backup: 'required', apps: [],
  database: {projectId: 'rehearsal-project', projectName: 'rehearsal', branchId: 'br-rehearsal-main', endpointId: 'ep-rehearsal', host: `127.0.0.1:${port}`,
    database: DB, ownerRole: decodeURIComponent(admin.username), senderRole: 'pool_platform_alerts_sender', sslmode: 'disable'},
  sender: {projectId: 'rehearsal-project', branchId: 'br-rehearsal-main', slug: 'poolalerts', url: senderUrl, sameProjectAsDatabase: true},
  env: {NEON_AUTH_URL: 'https://ep-rehearsal.neonauth.example.invalid/neondb/auth', APP_ORIGINS: 'https://rehearsal.example.invalid', VAPID_SUBJECT: 'mailto:alerts@example.invalid'}
});
const state = {deployments: [], env: null, triggers: [], branches: [{id: 'br-rehearsal-main', name: 'main', parent_id: null, current_state: 'ready', created_at: '2026-11-01T00:00:00Z'}], resets: 0, refusals: 0, authMode: 'own'};
async function fetcher(input, init = {}) {
  const u = new URL(input), method = init.method || 'GET';
  if (u.origin === senderUrl) return fetch(input, init);
  if (u.pathname === '/sql') { const r = await sqlOverHttpOn(init.headers['Neon-Connection-String'], JSON.parse(init.body)); return new Response(JSON.stringify(r.body), {status: r.status}); }
  const path = u.pathname.replace('/api/v2', ''), base = '/projects/rehearsal-project', main = `${base}/branches/br-rehearsal-main`;
  const ok = body => new Response(JSON.stringify(body), {status: 200});
  if (method === 'GET' && path === base) return ok({project: {id: 'rehearsal-project', name: 'rehearsal', compute_time_seconds: 3600 * 9}});
  if (method === 'GET' && path === `${base}/branches`) return ok({branches: state.branches});
  if (method === 'POST' && path === `${base}/branches`) {
    const body = JSON.parse(init.body), branch = {id: `br-backup-${state.branches.length}`, name: body.branch.name, parent_id: body.branch.parent_id, current_state: 'ready', created_at: new Date().toISOString()};
    state.branches.push(branch);
    return ok({branch});
  }
  const one = /^\/projects\/rehearsal-project\/branches\/([^/]+)$/.exec(path);
  if (method === 'GET' && one) return ok({branch: state.branches.find(b => b.id === one[1])});
  if (method === 'GET' && path === `${main}/endpoints`) return ok({endpoints: [{id: 'ep-rehearsal', host: `127.0.0.1:${port}`, type: 'read_write'}]});
  if (method === 'GET' && path === `${main}/databases`) return ok({databases: [{name: DB, owner_name: target.database.ownerRole}]});
  if (method === 'GET' && path === `${main}/roles`) return ok({roles: [{name: target.database.ownerRole}, {name: 'pool_platform_alerts_sender'}]});
  // Neon's record of the branch's own Neon Auth (state.authMode 'absent': Neon Auth is not enabled on the branch).
  if (method === 'GET' && path === `${main}/auth`) return state.authMode === 'absent' ? new Response('{"message":"not found"}', {status: 404})
    : ok({auth_provider: 'better_auth', branch_id: 'br-rehearsal-main', db_name: DB, base_url: target.env.NEON_AUTH_URL, jwks_url: `${target.env.NEON_AUTH_URL}/.well-known/jwks.json`});
  if (method === 'GET' && path === `${base}/connection_uri`) return ok({uri: url(DB)});
  if (method === 'POST' && path === `${main}/roles/pool_platform_alerts_sender/reset_password`) {
    // As Neon does: refused (422) for a role that has never had a password, as the role migration 20261127 creates.
    const has = await asAdmin('postgres', async c => (await c.query("SELECT rolpassword IS NOT NULL AS has FROM pg_authid WHERE rolname = 'pool_platform_alerts_sender'")).rows[0]?.has);
    if (!has) { state.refusals++; return new Response(JSON.stringify({message: 'cannot update password for role without password'}), {status: 422}); }
    const password = randomPassword();
    await asAdmin('postgres', c => c.query(`ALTER ROLE pool_platform_alerts_sender PASSWORD '${password}'`));
    state.resets++;
    return ok({role: {name: 'pool_platform_alerts_sender', password}});
  }
  const fnPath = `${main}/functions/poolalerts`;
  if (method === 'GET' && path === fnPath) return state.env ? ok({function: {invocation_url: `${senderUrl}/`, current_deployment: {id: state.deployments.length, status: 'completed', environment: Object.keys(state.env).sort()}}})
    : new Response('{"message":"not found"}', {status: 404});
  if (method === 'POST' && path === `${fnPath}/deployments`) {
    const form = await new Response(init.body).formData();
    const environment = JSON.parse(form.get('environment'));
    state.env = {...(state.env || {}), ...environment}; // Neon merges variables with the previous deployment
    state.deployments.push({zip: !!form.get('zip'), variables: Object.keys(environment).sort()});
    deployLocally(state.env); // a config-only deployment (the rollback's switch-off) restarts it with the merged variables
    return ok({deployment: {id: state.deployments.length}});
  }
  if (method === 'GET' && path === `${main}/triggers`) return ok({triggers: state.triggers});
  if (method === 'POST' && path === `${main}/triggers`) { state.triggers.push({...JSON.parse(init.body), trigger_id: `trig-${state.triggers.length + 1}`, inherited: false}); return ok({trigger: state.triggers.at(-1)}); }
  const trig = /\/triggers\/([^/]+)$/.exec(path);
  if (method === 'PATCH' && trig) { const t = state.triggers.find(x => x.trigger_id === trig[1]); Object.assign(t, JSON.parse(init.body)); return ok({trigger: t}); }
  return new Response(JSON.stringify({message: `unexpected ${method} ${path}`}), {status: 500});
}
const CONTROL = Buffer.alloc(32, 9).toString('base64url'), MONITOR = Buffer.alloc(32, 13).toString('base64url');
const env = {NEON_API_KEY: 'rehearsal-neon-key-not-real', POOL_ALERTS_CONTROL_KEY: CONTROL, POOL_ALERTS_MONITOR_KEY: MONITOR};
const tokenOf = (key, purpose) => deriveToken(key, {app: 'commercial', environment: 'staging', purpose});
const answer = async (path, token, method = 'GET') => (await fetch(`${senderUrl}${path}`, {method, headers: {Authorization: `Bearer ${token}`,
  ...(method === 'POST' ? {'Content-Type': 'application/json'} : {})}, body: method === 'POST' ? '{}' : undefined})).status;
const evidenceDir = mkdtempSync(join(tmpdir(), 'commercial-release-spec-'));
const bundle = new URL('./dist/alerts.zip', import.meta.url).pathname;
const release = (...argv) => run([...argv, '--evidence', evidenceDir, '--bundle', bundle], {env, fetcher, targets: {staging: target}, print: () => {}, wait: ms => new Promise(r => setTimeout(r, Math.min(ms, 20)))});
const names = evidence => evidence.steps.map(s => `${s.status}:${s.name}`);
const settings = () => asAdmin(DB, async c => (await c.query('SELECT environment, vapid_public_key IS NOT NULL AS key, sending_enabled FROM pool_platform_alerts.settings')).rows[0]);

try {
  await scenario('the identity pin: a new QA branch trusts its parent\'s Neon Auth until corrected; preflight and stage say so and change nothing, and the statement they print fixes it', async () => {
    const pin = () => asAdmin(DB, async c => (await c.query('SELECT issuer FROM pool_platform_private.auth_issuer')).rows[0].issuer);
    assert.equal(await pin(), PARENT_ORIGIN, 'as a branch copy leaves it');
    const before = await fingerprintOf();
    const flagged = await release('preflight', '--target', 'staging');
    assert.equal(flagged.ok, false);
    const flag = flagged.steps.find(s => s.name === 'auth issuer');
    assert.deepEqual([flag.status, flag.found, flag.expected], ['fail', PARENT_ORIGIN, OWN_ORIGIN]);
    assert(names(flagged).includes('ok:prerequisite'), 'everything else passes: this is the one thing wrong');
    const refused = await release('stage', '--target', 'staging', '--confirm', 'stage-staging');
    assert.equal(refused.ok, false);
    assert.equal(refused.steps.at(-1).name, 'auth issuer', 'stage stops at the pin');
    assert.deepEqual([state.deployments.length, state.triggers.length, state.branches.length], [0, 0, 1], 'no deployment, trigger or backup branch');
    assert.equal(await fingerprintOf(), before, 'nothing was installed');
    assert.equal(await senderRoles(), 0, 'not even the role');
    // A safety operation is reported on, never blocked.
    const safety = await release('rollback', '--target', 'staging', '--level', 'pause', '--confirm', 'rollback-staging');
    assert.equal(safety.ok, true, JSON.stringify(safety.steps));
    assert.equal(safety.steps.find(s => s.name === 'auth issuer').status, 'warn');
    assert.equal(await pin(), PARENT_ORIGIN, 'the tool reads the pin and never writes it');
    // The owner runs exactly the statement that was printed, on this database; the same checks then pass.
    await asAdmin(DB, c => c.query(flag.correction));
    assert.equal(await pin(), OWN_ORIGIN);
    const ok = await release('preflight', '--target', 'staging');
    assert.equal(ok.ok, true, JSON.stringify(ok.steps));
    assert.equal(ok.steps.find(s => s.name === 'auth issuer').status, 'ok');
    assert.equal(await fingerprintOf(), before, 'the pin is no part of the release catalog');
    // The statement is guarded by the value it replaces: run again against a pin that changed meanwhile, it changes nothing.
    assert.equal((await asAdmin(DB, c => c.query(flag.correction))).rowCount, 0);
    // Neon Auth not enabled on the branch: nothing can be pinned, whatever the row says.
    state.authMode = 'absent';
    try {
      const none = await release('preflight', '--target', 'staging');
      assert.equal(none.ok, false);
      assert.match(none.steps.find(s => s.name === 'auth issuer').note, /Neon Auth is not enabled on this branch/);
    } finally { state.authMode = 'own'; }
  });

  await scenario('preflight before the release: identity, Commissioner Workspace present, nothing installed, no sender; read-only', async () => {
    const e = await release('preflight', '--target', 'staging');
    assert.equal(e.ok, true, JSON.stringify(e.steps));
    assert.deepEqual(e.database.pending, ['20261127', '20261128', '20261129']);
    assert.equal(e.steps.find(s => s.name === 'prerequisite').status, 'ok');
    assert.equal(await fingerprintOf(), manifest.fingerprintBefore);
  });

  await scenario('stage over HTTP: backup, all three migrations verified by fingerprint, environment and VAPID key, Neon-generated password, exact bundle, health, baseline, trigger; group sending stays off', async () => {
    const e = await release('stage', '--target', 'staging', '--confirm', 'stage-staging', '--sql', 'http');
    assert.equal(e.ok, true, JSON.stringify(e.steps, null, 1));
    for (const n of ['ok:backup', 'ok:migration 20261127', 'ok:migration 20261128', 'ok:migration 20261129', 'ok:environment and key', 'ok:sender credentials', 'ok:deployment', 'ok:sender reports this release',
      'ok:sender reaches its database as pool_platform_alerts_sender', 'ok:sender accepts the owner token', 'ok:sender accepts the monitor token (status and dispatch only)',
      'ok:baseline cycle', 'ok:scheduled trigger']) assert(names(e).includes(n), n);
    assert.equal(state.env.MONITOR_TOKEN_SHA256, createHash('sha256').update(tokenOf(MONITOR, 'monitor')).digest('hex'), 'the monitor digest comes from the monitor key');
    const written = readFileSync(e.file, 'utf8');
    for (const secret of [CONTROL, MONITOR, env.NEON_API_KEY, tokenOf(CONTROL, 'owner'), tokenOf(MONITOR, 'monitor')]) assert(!written.includes(secret), 'no secret in the evidence');
    assert.equal(await fingerprintOf(), manifest.migrations.at(-1).fingerprintAfter);
    assert.deepEqual(await settings(), {environment: 'staging', key: true, sending_enabled: false});
    // The fresh role had no password: Neon refused the reset once, a random first password was set, and the reset then
    // gave the password the sender uses (it authenticates: the status probe above passed as pool_platform_alerts_sender).
    assert.deepEqual([state.refusals, state.resets], [1, 1]);
    assert.match(e.steps.find(s => s.name === 'sender credentials').note, /generated by Neon \(reset_password\), after a first random password/);
    assert.deepEqual(state.triggers.map(t => [t.name, t.schedule.cron, t.function_path, t.enabled]), [['pool-alerts', '13 * * * *', '/v1/cron', true]]);
    assert(state.deployments[0].variables.includes('VAPID_PRIVATE_KEY') && state.deployments[0].variables.includes('DATABASE_URL_UNPOOLED'));
    assert.equal(pushes.length, 0, 'nothing was pushed');
  });

  await scenario('stage again over TCP (an interrupted run resumes): nothing applied twice, VAPID kept, one trigger, a fresh password that works', async () => {
    const e = await release('stage', '--target', 'staging', '--confirm', 'stage-staging');
    assert.equal(e.ok, true, JSON.stringify(e.steps, null, 1));
    assert(names(e).includes('skip:migrations'));
    assert(names(e).includes('skip:environment and key'));
    assert.equal(e.steps.find(s => s.name === 'deployment').vapid, 'kept');
    assert(!state.deployments[1].variables.includes('VAPID_PRIVATE_KEY'), 'the key pair is not replaced');
    assert.deepEqual([state.refusals, state.resets], [1, 2], 'the role has a password now: reset directly');
    assert.match(e.steps.find(s => s.name === 'sender credentials').note, /^new database password generated by Neon \(reset_password\);/);
    assert.equal(state.triggers.length, 1);
  });

  await scenario('verify, pause, resume; activate, and resume as well, are refused without passed phone checks on Android and iPhone', async () => {
    const v = await release('verify', '--target', 'staging');
    assert.equal(v.steps.find(s => s.name === 'catalog').status, 'ok');
    assert.equal(v.steps.find(s => s.name === 'sender status').status, 'ok');
    assert.equal(v.steps.find(s => s.name === 'monitor token').status, 'ok', 'verify confirms the scheduled monitor can read the sender');
    // resume turns group sending on exactly as activate does: refused without the phone evidence, here before any was given.
    const unevidenced = await release('resume', '--target', 'staging', '--confirm', 'resume-staging');
    assert.equal(unevidenced.ok, false);
    assert.equal(unevidenced.steps.at(-1).name, 'device acceptance');
    assert.equal((await settings()).sending_enabled, false, 'still off');
    // The rehearsal goes on with the local-only override (the workflow never passes it): a synthetic staging database.
    assert.equal((await release('resume', '--target', 'staging', '--confirm', 'resume-staging', '--accept-without-device-evidence', 'rehearsal: synthetic staging, no phone')).ok, true);
    assert.equal((await settings()).sending_enabled, true);
    assert.equal((await release('pause', '--target', 'staging', '--confirm', 'pause-staging')).ok, true);
    assert.equal((await settings()).sending_enabled, false);
    const refused = await release('activate', '--target', 'staging', '--confirm', 'activate-staging');
    assert.equal(refused.ok, false);
    assert.match(refused.steps.at(-1).note, /one Android phone \(Google push\) and one iPhone \(Apple push\) that each passed a device check of every scenario/);
    assert.equal((await settings()).sending_enabled, false, 'still off');
  });

  await scenario('the monitor token reads status and asks for the scheduled cycle, and opens nothing else; its key derives no owner token', async () => {
    const monitor = tokenOf(MONITOR, 'monitor');
    assert.equal(await answer('/v1/status', monitor), 200, 'health report');
    assert.equal(await answer('/v1/dispatch', monitor, 'POST'), 200, 'safe recovery: the same cycle the scheduled trigger runs');
    for (const [path, method] of [['/v1/owner/status', 'GET'], ['/v1/owner/pause', 'POST'], ['/v1/owner/resume', 'POST'], ['/v1/owner/retry-failed', 'POST']]) {
      assert.equal(await answer(path, monitor, method), 401, `the monitor token never opens ${method} ${path}`);
    }
    for (const purpose of ['owner', 'status']) {
      assert.equal(await answer('/v1/owner/status', tokenOf(MONITOR, purpose)), 401, `the monitor key derives no ${purpose} token`);
      assert.equal(await answer('/v1/status', tokenOf(MONITOR, purpose)), 401);
    }
    assert.equal(await answer('/v1/status', tokenOf(CONTROL, 'monitor')), 401, 'and the control key is not the monitor\'s key');
    assert.equal((await settings()).sending_enabled, false, 'group sending is still off');
    assert.equal(pushes.length, 0, 'nothing was pushed');
  });

  await scenario('staging-event: a synthetic week opens, the trigger captures it and the sender is asked at once', async () => {
    const e = await release('staging-event', '--target', 'staging', '--kind', 'week-open', '--confirm', 'staging-event-staging');
    assert.equal(e.ok, true, JSON.stringify(e.steps, null, 1));
    assert.match(e.steps.find(s => s.name === 'synthetic event').note, /captured as event \d+ \(week_open\)/);
    assert.match(e.steps.find(s => s.name === 'dispatch').note, /group sending paused|sent/);
  });

  await scenario('adopt-tokens (staging only): the sender learns the digests of another control key\'s tokens, never the key; the old tokens stop working', async () => {
    const sha = t => createHash('sha256').update(t).digest('hex');
    const other = Buffer.alloc(32, 3).toString('base64url');
    const token = (key, purpose) => deriveToken(key, {app: 'commercial', environment: 'staging', purpose});
    const otherMonitor = Buffer.alloc(32, 4).toString('base64url');
    const adopt = (key, monitorKey) => release('adopt-tokens', '--target', 'staging', '--owner-sha256', sha(token(key, 'owner')), '--status-sha256', sha(token(key, 'status')),
      '--monitor-sha256', sha(token(monitorKey, 'monitor')), '--confirm', 'adopt-tokens-staging');
    const e = await adopt(other, otherMonitor);
    assert.equal(e.ok, true, JSON.stringify(e.steps, null, 1));
    const status = async key => (await fetch(`${senderUrl}/v1/status`, {headers: {Authorization: `Bearer ${token(key, 'status')}`}})).status;
    assert.deepEqual([await status(other), await status(CONTROL)], [200, 401], 'the other key\'s token works, the old one no longer does');
    assert.deepEqual([await answer('/v1/status', token(otherMonitor, 'monitor')), await answer('/v1/status', token(MONITOR, 'monitor'))], [200, 401], 'the monitor digest too');
    assert(!JSON.stringify(e).includes(token(other, 'owner')), 'no token in the evidence');
    assert.equal((await adopt(CONTROL, MONITOR)).ok, true, 'back to the rehearsal keys for the scenarios that follow');
    assert.deepEqual([await status(CONTROL), await answer('/v1/status', token(MONITOR, 'monitor'))], [200, 200]);
  });

  await scenario('rollback rehearsal over TCP: database level pauses, disables the trigger, stops the sender, removes 20261129, 20261128 then 20261127 exactly; stage restores it all', async () => {
    const e = await release('rollback', '--target', 'staging', '--level', 'database', '--confirm', 'rollback-staging');
    assert.equal(e.ok, true, JSON.stringify(e.steps, null, 1));
    assert.deepEqual(names(e).filter(n => n.includes('rollback 2026')), ['ok:rollback 20261129', 'ok:rollback 20261128', 'ok:rollback 20261127']);
    assert.equal(await fingerprintOf(), manifest.fingerprintBefore);
    assert.equal(await senderRoles(), 0);
    assert.equal(state.triggers[0].enabled, false);
    const again = await release('stage', '--target', 'staging', '--confirm', 'stage-staging');
    assert.equal(again.ok, true, JSON.stringify(again.steps, null, 1));
    assert.equal(await fingerprintOf(), manifest.migrations.at(-1).fingerprintAfter);
    assert.equal(state.triggers[0].enabled, true);
  });
  await scenario('upgrade (staging): the pending migration and the exact bundle as a code-only deployment; no control key; every credential, digest, origin, the schedule and group sending kept', async () => {
    const final = manifest.migrations.at(-1).fingerprintAfter, second = manifest.migrations[1].fingerprintAfter;
    const zipSha = createHash('sha256').update(readFileSync(bundle)).digest('hex');
    const noKey = {...env}; delete noKey.POOL_ALERTS_CONTROL_KEY; delete noKey.POOL_ALERTS_MONITOR_KEY;
    const upgrade = (...extra) => run(['upgrade', '--target', 'staging', '--confirm', 'upgrade-staging', '--evidence', evidenceDir, '--bundle', bundle, ...extra],
      {env: noKey, fetcher, targets: {staging: target}, print: () => {}, wait: ms => new Promise(r => setTimeout(r, Math.min(ms, 20)))});
    // The device-check migration is not there yet, as on staging before this release.
    const rollback = readFileSync(join(appDir, manifest.migrations[2].rollback), 'utf8');
    const owner = await ownerSql({uri: url(DB), transport: 'tcp', fetcher: httpOnly});
    try { await owner.script(withGuard(rollback, fingerprintGuard(second))); } finally { await owner.close(); }
    assert.equal(await fingerprintOf(), second);
    const envBefore = {...state.env}, deploymentsBefore = state.deployments.length, triggersBefore = JSON.stringify(state.triggers), sendingBefore = (await settings()).sending_enabled;
    const wrong = await upgrade('--bundle-sha256', 'f'.repeat(64));
    assert.equal(wrong.ok, false);
    assert.equal(wrong.steps.at(-1).name, 'bundle');
    assert.equal(state.deployments.length, deploymentsBefore, 'a wrong digest deploys nothing');
    assert.equal(await fingerprintOf(), second, 'and migrates nothing');
    const e = await upgrade('--bundle-sha256', zipSha);
    assert.equal(e.ok, true, JSON.stringify(e.steps, null, 1));
    for (const n of ['ok:bundle', 'ok:migration 20261129', 'ok:deployment', 'ok:deployment complete', 'ok:variables', 'ok:sender reports this release', 'skip:owner token', 'ok:group sending', 'ok:trigger']) assert(names(e).includes(n), n);
    assert.equal(await fingerprintOf(), final);
    assert.equal(state.deployments.length, deploymentsBefore + 1);
    assert.deepEqual(state.deployments.at(-1), {zip: true, variables: ['POOL_ALERTS_VERSION']}, 'only the code and its version are sent');
    for (const k of Object.keys(envBefore)) if (k !== 'POOL_ALERTS_VERSION') assert.equal(state.env[k], envBefore[k], `${k} kept`);
    assert.equal(JSON.stringify(state.triggers), triggersBefore, 'the schedule is untouched');
    assert.equal((await settings()).sending_enabled, sendingBefore, 'group sending is untouched');
    // The owner's tokens still work against the upgraded sender, exactly as before.
    assert.equal(await answer('/v1/owner/status', tokenOf(CONTROL, 'owner')), 200);
    assert.equal(await answer('/v1/owner/devices', tokenOf(CONTROL, 'owner')), 200, 'the device-check routes are served');
    const again = await upgrade('--bundle-sha256', zipSha);
    assert.equal(again.ok, true);
    assert(names(again).includes('skip:migrations'), 'nothing pending: nothing migrated');
    const written = readFileSync(e.file, 'utf8');
    for (const secret of [CONTROL, MONITOR, env.NEON_API_KEY]) assert(!written.includes(secret), 'no secret in the evidence');
  });

  // The normal suite above deliberately uses the historical pre-backup catalog.
  // This scenario is a disposable-only regression for production's approved backup role.
  await scenario('approved backup ACL: release operations, unauthorized changes, partial rollback and restage', async () => {
    const final = manifest.migrations.at(-1).fingerprintAfter;
    const first = manifest.migrations[0].fingerprintAfter, second = manifest.migrations[1].fingerprintAfter;
    const zipSha = createHash('sha256').update(readFileSync(bundle)).digest('hex');
    const readFp = () => asAdmin(DB, async c => (await c.query(fingerprintQuery())).rows[0]);
    const mode = async () => (await readFp()).backup_mode;
    const sql = text => asAdmin(DB, c => c.query(text));
    const roleExists = await asAdmin('postgres', async c =>
      (await c.query("SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='pool_platform_backup') AS present")).rows[0].present);
    assert.equal(roleExists, false, 'use a fresh throwaway cluster; do not overwrite another suite\'s role');
    // The legacy stand-in user table has four identity columns; production has six.
    await sql('ALTER TABLE neon_auth."user" ADD COLUMN name text, ADD COLUMN "createdAt" timestamptz');
    // Match the production-shaped backup fixture: no app function EXECUTE through PUBLIC.
    await sql(`DO $test$ DECLARE f record; BEGIN
      FOR f IN SELECT p.oid::regprocedure AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname IN ('public','pool_platform_private','pool_platform_alerts')
        AND p.prorettype<>'trigger'::regtype
        AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')
      LOOP EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f.signature); END LOOP;
      END $test$;`);
    const updateBackup = () => execFileSync('psql', ['-X','-q','-v','ON_ERROR_STOP=1','-d',DB,'-f',
      join(appDir,'ops/backup/backup-role.sql')], {env:env0,stdio:['ignore','ignore','pipe']});
    const assertFinal = async () => {
      assert.equal(await fingerprintOf(), final);
      assert.equal(await mode(), 'backup_acl_mode=complete');
    };
    const op = async (name,...args) => {
      const e=await release(name,'--target','staging',...args);
      assert.equal(e.ok,true,JSON.stringify(e.steps)); return e;
    };
    try {
      updateBackup();
      await assertFinal();
      await op('status');
      const v=await op('verify');
      assert.equal(v.steps.find(s=>s.name==='catalog').status,'ok');
      await op('pause','--confirm','pause-staging');
      await op('resume','--confirm','resume-staging','--accept-without-device-evidence','rehearsal: synthetic staging, no phone');
      await op('pause','--confirm','pause-staging');
      // Synthetic device-check evidence in this disposable database only (activate reads the owner's checks per platform
      // over that platform's push service). Never physical-device acceptance; it exercises the guard, nothing more.
      const refusedActivate = await release('activate','--target','staging','--confirm','activate-staging');
      assert.equal(refusedActivate.ok, false, 'no device checks yet: activate refuses');
      await sql(`WITH inserted AS (
        INSERT INTO pool_platform_alerts.devices(auth_user_id,endpoint,p256dh,auth,status)
        VALUES ('alice','https://fcm.googleapis.com/fcm/send/backup-acl-fixture-1','B'||repeat('A',86),repeat('A',22),'expired'),
               ('alice','https://web.push.apple.com/backup-acl-fixture-2'||repeat('Q',40),'B'||repeat('B',86),repeat('B',22),'expired')
        RETURNING id,endpoint,auth_user_id
      ), s(scenario,kind) AS (VALUES ('test','test'),('release','results_final'),('repeat','results_final'),('correction','results_corrected'))
      INSERT INTO pool_platform_alerts.checks(device_id,auth_user_id,platform,push_service,ack_sha256,scenario,kind,pool_id,season,week,revision,state,requested_by,
          sent_at,received_at,received_repeat,opened_at,owner_result,confirmed_at)
        SELECT i.id,i.auth_user_id,CASE WHEN i.endpoint LIKE 'https://web.push.apple.com/%' THEN 'ios' ELSE 'android' END,
          CASE WHEN i.endpoint LIKE 'https://web.push.apple.com/%' THEN 'apple' ELSE 'fcm' END,encode(sha256(convert_to(i.endpoint||s.scenario,'UTF8')),'hex'),
          s.scenario,s.kind,CASE WHEN s.scenario='test' THEN NULL ELSE 'b0000000-0000-4000-8000-000000000001'::uuid END,
          CASE WHEN s.scenario='test' THEN NULL ELSE 2026 END,CASE WHEN s.scenario='test' THEN NULL ELSE 9 END,CASE WHEN s.scenario='test' THEN NULL ELSE 1 END,
          'sent','owner-token',clock_timestamp(),clock_timestamp(),s.scenario='repeat',clock_timestamp(),'pass',clock_timestamp()
        FROM inserted i CROSS JOIN s`);
      await assertFinal();
      await op('activate','--confirm','activate-staging');
      assert.equal((await settings()).sending_enabled,true);
      await op('pause','--confirm','pause-staging');
      const mutations=[
        ['GRANT UPDATE ON pool_platform_alerts.devices TO pool_platform_backup','REVOKE UPDATE ON pool_platform_alerts.devices FROM pool_platform_backup'],
        ['GRANT SELECT ON pool_platform_alerts.devices TO pool_platform_backup WITH GRANT OPTION','REVOKE GRANT OPTION FOR SELECT ON pool_platform_alerts.devices FROM pool_platform_backup'],
        ['REVOKE SELECT ON pool_platform_alerts.devices FROM pool_platform_backup','GRANT SELECT ON pool_platform_alerts.devices TO pool_platform_backup'],
        ['GRANT USAGE ON SEQUENCE pool_platform_alerts.tests_id_seq TO pool_platform_backup','REVOKE USAGE ON SEQUENCE pool_platform_alerts.tests_id_seq FROM pool_platform_backup'],
        ['GRANT CREATE ON SCHEMA pool_platform_alerts TO pool_platform_backup','REVOKE CREATE ON SCHEMA pool_platform_alerts FROM pool_platform_backup'],
        ['GRANT EXECUTE ON FUNCTION pool_platform_alerts.identity() TO pool_platform_backup','REVOKE EXECUTE ON FUNCTION pool_platform_alerts.identity() FROM pool_platform_backup'],
        ['GRANT SELECT (endpoint) ON pool_platform_alerts.devices TO authenticated','REVOKE SELECT (endpoint) ON pool_platform_alerts.devices FROM authenticated'],
        ['GRANT SELECT ON pool_platform_alerts.devices TO authenticated','REVOKE SELECT ON pool_platform_alerts.devices FROM authenticated'],
        ['GRANT authenticated TO pool_platform_backup','REVOKE authenticated FROM pool_platform_backup'],
        ['GRANT SELECT ON neon_auth.account TO pool_platform_backup','REVOKE SELECT ON neon_auth.account FROM pool_platform_backup'],
        ['ALTER ROLE pool_platform_backup CONNECTION LIMIT 5','ALTER ROLE pool_platform_backup CONNECTION LIMIT 4'],
        // The device-check objects of 20261129: partial coverage, writes, sequence rights, functions, other roles, ownership.
        ['REVOKE SELECT ON pool_platform_alerts.checks FROM pool_platform_backup','GRANT SELECT ON pool_platform_alerts.checks TO pool_platform_backup'],
        ['REVOKE SELECT ON SEQUENCE pool_platform_alerts.checks_id_seq FROM pool_platform_backup','GRANT SELECT ON SEQUENCE pool_platform_alerts.checks_id_seq TO pool_platform_backup'],
        ['GRANT INSERT ON pool_platform_alerts.check_requests TO pool_platform_backup','REVOKE INSERT ON pool_platform_alerts.check_requests FROM pool_platform_backup'],
        ['GRANT USAGE ON SEQUENCE pool_platform_alerts.checks_id_seq TO pool_platform_backup','REVOKE USAGE ON SEQUENCE pool_platform_alerts.checks_id_seq FROM pool_platform_backup'],
        ['GRANT EXECUTE ON FUNCTION pool_platform_alerts.device_code(uuid) TO pool_platform_backup','REVOKE EXECUTE ON FUNCTION pool_platform_alerts.device_code(uuid) FROM pool_platform_backup'],
        ['GRANT EXECUTE ON FUNCTION public.pool_platform_alerts_request_check(text,text) TO pool_platform_backup','REVOKE EXECUTE ON FUNCTION public.pool_platform_alerts_request_check(text,text) FROM pool_platform_backup'],
        ['GRANT EXECUTE ON FUNCTION pool_platform_alerts.recent_checks() TO authenticated','REVOKE EXECUTE ON FUNCTION pool_platform_alerts.recent_checks() FROM authenticated'],
        ['GRANT SELECT ON pool_platform_alerts.checks TO pool_platform_alerts_sender','REVOKE SELECT ON pool_platform_alerts.checks FROM pool_platform_alerts_sender'],
        ['GRANT USAGE ON SCHEMA pool_platform_alerts TO PUBLIC','REVOKE USAGE ON SCHEMA pool_platform_alerts FROM PUBLIC'],
        ['GRANT SELECT (endpoint) ON pool_platform_alerts.devices TO pool_platform_backup','REVOKE SELECT (endpoint) ON pool_platform_alerts.devices FROM pool_platform_backup'],
        ['GRANT pool_platform_backup TO authenticated','REVOKE pool_platform_backup FROM authenticated'],
        ['ALTER ROLE pool_platform_backup INHERIT','ALTER ROLE pool_platform_backup NOINHERIT'],
        ['ALTER ROLE pool_platform_backup SET statement_timeout = 0','ALTER ROLE pool_platform_backup RESET statement_timeout']
      ];
      for(const [change,undo] of mutations) {
        await sql(change);
        try {
          assert.notEqual(await fingerprintOf(),final,change);
          const denied=await release('status','--target','staging');
          assert.equal(denied.ok,false,change);
          assert(denied.steps.some(s=>s.name==='database identity'&&s.status==='fail'),change);
        } finally { await sql(undo); }
        await assertFinal();
      }
      // A grant from another grantor (delegated through a grant option) is not the owner's reviewed grant.
      const owner0 = (await sql("SELECT pg_get_userbyid(relowner) AS o FROM pg_class WHERE oid='pool_platform_alerts.checks'::regclass")).rows[0].o;
      await sql(`CREATE ROLE pool_alerts_acl_helper NOLOGIN; GRANT USAGE ON SCHEMA pool_platform_alerts TO pool_alerts_acl_helper;
        GRANT SELECT ON pool_platform_alerts.checks TO pool_alerts_acl_helper WITH GRANT OPTION`);
      try {
        await sql('SET ROLE pool_alerts_acl_helper; GRANT SELECT ON pool_platform_alerts.checks TO pool_platform_backup; RESET ROLE');
        assert.notEqual(await fingerprintOf(), final, 'a foreign grantor');
        assert.equal((await release('status','--target','staging')).ok, false);
      } finally {
        await sql(`SET ROLE pool_alerts_acl_helper; REVOKE SELECT ON pool_platform_alerts.checks FROM pool_platform_backup; RESET ROLE;
          REVOKE ALL ON pool_platform_alerts.checks FROM pool_alerts_acl_helper CASCADE; REVOKE USAGE ON SCHEMA pool_platform_alerts FROM pool_alerts_acl_helper;
          DROP ROLE pool_alerts_acl_helper`);
      }
      await assertFinal();
      // Ownership handed to the backup role (the BYPASSRLS login could then change the table) is refused, and so is a
      // default privilege that would give a restaged table more than the reviewed SELECT.
      await sql('ALTER TABLE pool_platform_alerts.check_requests OWNER TO pool_platform_backup');
      try { assert.notEqual(await fingerprintOf(), final); assert.equal((await release('status','--target','staging')).ok, false); }
      // Changing the owner rewrites the table's ACL, so the reviewed grant is given again; the fingerprint proves the
      // catalog is then exactly the reviewed one.
      finally { await sql(`ALTER TABLE pool_platform_alerts.check_requests OWNER TO ${owner0}; GRANT SELECT ON pool_platform_alerts.check_requests TO pool_platform_backup`); }
      await assertFinal();
      // Exercise all rollback levels while the exact approved grants remain.
      for(const level of ['pause','trigger','sender']) {
        await op('rollback','--level',level,'--confirm','rollback-staging');
        await assertFinal();
        await op('stage','--confirm','stage-staging');
        await assertFinal();
      }
      // Reapply the follow-ups after only they have been removed. The release wrapper must carry forward coverage
      // transactionally, with no temporary grant revocation: first the device checks alone (stage, then upgrade), then both.
      const rollbackTo = async (index, expected) => {
        const body=readFileSync(join(appDir,manifest.migrations[index].rollback),'utf8');
        const owner=await ownerSql({uri:url(DB),transport:'tcp',fetcher:httpOnly});
        try { await owner.script(withGuard(body,fingerprintGuard(expected,fingerprintQuery(),'complete'))); }
        finally { await owner.close(); }
        assert.equal(await fingerprintOf(),expected);
        assert.equal(await mode(),'backup_acl_mode=complete');
      };
      await rollbackTo(2, second);
      const restaged = await op('stage','--confirm','stage-staging');
      assert(names(restaged).includes('ok:migration 20261129'));
      await assertFinal();
      await rollbackTo(2, second);
      await op('upgrade','--confirm','upgrade-staging','--bundle-sha256',zipSha);
      await assertFinal();
      // A default privilege that would give the restaged tables more than the reviewed SELECT is itself a finding
      // (alerts-acl-default-privileges): stage refuses before the migration, nothing is committed, and once it is removed
      // the database is the reviewed state it was in.
      await rollbackTo(2, second);
      await sql('ALTER DEFAULT PRIVILEGES IN SCHEMA pool_platform_alerts GRANT INSERT ON TABLES TO pool_platform_backup');
      try {
        const refusedStage = await release('stage','--target','staging','--confirm','stage-staging');
        assert.equal(refusedStage.ok, false);
        assert.equal(refusedStage.steps.at(-1).name, 'database identity');
        assert.match(refusedStage.steps.at(-1).note, /alerts-acl-default-privileges/);
        assert(!names(refusedStage).some(n => n.includes('migration 20261129')), 'no migration was tried');
      } finally { await sql('ALTER DEFAULT PRIVILEGES IN SCHEMA pool_platform_alerts REVOKE INSERT ON TABLES FROM pool_platform_backup'); }
      assert.equal(await fingerprintOf(), second, 'nothing committed');
      assert.equal(await mode(),'backup_acl_mode=complete');
      await op('stage','--confirm','stage-staging');
      await assertFinal();
      await rollbackTo(2, second);
      await rollbackTo(1, first);
      await op('stage','--confirm','stage-staging','--sql','http');
      await assertFinal();
      await op('rollback','--level','database','--confirm','rollback-staging');
      assert.equal(await fingerprintOf(),manifest.fingerprintBefore);
      assert.equal(await mode(),'backup_acl_mode=none');
      await op('stage','--confirm','stage-staging');
      assert.equal(await fingerprintOf(),final);
      assert.equal(await mode(),'backup_acl_mode=none');
      updateBackup();
      await assertFinal();
      await op('pause','--confirm','pause-staging');
    } finally {
      await sql('DROP OWNED BY pool_platform_backup; DROP ROLE pool_platform_backup').catch(()=>{});
    }
  });
  console.log(`Commercial Pool Alerts release rehearsal: ${results.length} scenarios passed`);
} finally {
  senderServer.close();
  await Promise.all(pools.map(p => p.end().catch(() => {})));
  await asAdmin('postgres', async c => {
    await c.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    await c.query("DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pool_platform_alerts_sender') THEN DROP ROLE pool_platform_alerts_sender; END IF; END $$");
  }).catch(() => {});
}
