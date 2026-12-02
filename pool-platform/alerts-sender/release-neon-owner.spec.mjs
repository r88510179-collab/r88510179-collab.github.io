// Commercial Pool Alerts release as Neon runs it: the owner role is NOT a superuser. Neon's neondb_owner has CREATEROLE,
// and on PostgreSQL 16+ a role it creates (the sender role, the backup role) gives it an ADMIN-only membership: no INHERIT,
// no SET (read on the staging branch, 2026-11-29). release.spec.mjs runs as a superuser and cannot show what that changes;
// this suite does, end to end with the real release.mjs, a Neon API stand-in and the real sender served locally:
//  - stage applies the three migrations, each at its reviewed fingerprint, and the backup role update works as that owner;
//  - an unauthorized change to a role or permission is named (ops/alerts/fingerprint.sql policy_checks) and refused for
//    everything that changes the catalog or turns sending on, while pause and the rollback levels that change no catalog
//    go ahead (a safety operation is never blocked);
//  - rollback --level database reaches the reviewed baseline and removes the sender role (no DROP OWNED, which this owner
//    may not run), and the release stages again.
// Set COMMERCIAL_RELEASE_PG to a superuser URL of a throwaway local cluster (127.0.0.1 or localhost only) on which the
// roles pool_platform_backup and pool_platform_alerts_sender do not exist (both are removed again at the end).
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import pg from 'pg';
import {run} from './release.mjs';
import {loadManifest, fingerprintQuery, randomPassword} from './release-lib.mjs';
import {createApp} from './app.mjs';
import {loadConfig} from './config.mjs';
import {createDb} from './cycle.mjs';

const ADMIN = process.env.COMMERCIAL_RELEASE_PG;
if (!ADMIN || !['127.0.0.1', 'localhost'].includes(new URL(ADMIN).hostname)) throw new Error('Set COMMERCIAL_RELEASE_PG to a disposable local cluster');
const admin = new URL(ADMIN), port = admin.port || '5432';
const DB = 'pool_e2e_neon_owner', OWNER = 'rehearsal_neon_owner', OWNER_PASSWORD = randomPassword();
const url = (database, user = decodeURIComponent(admin.username), password = decodeURIComponent(admin.password)) =>
  `postgresql://${encodeURIComponent(user)}${password ? `:${encodeURIComponent(password)}` : ''}@127.0.0.1:${port}/${database}?sslmode=disable`;
const appDir = fileURLToPath(new URL('../', import.meta.url));
const {manifest} = loadManifest();
const finalFingerprint = manifest.migrations.at(-1).fingerprintAfter;
const asAdmin = async (database, fn) => { const c = new pg.Client({connectionString: url(database)}); await c.connect(); try { return await fn(c); } finally { await c.end(); } };
const sql = text => asAdmin(DB, c => c.query(text));
const fingerprint = async () => {
  const row = (await sql(fingerprintQuery())).rows[0];
  return {schema: String(row.schema).slice('schema_sha256='.length), mode: String(row.backup_mode).slice('backup_acl_mode='.length),
    findings: String(row.findings).slice('policy_findings='.length).split(',').filter(Boolean)};
};
const roleCount = name => asAdmin('postgres', async c => Number((await c.query('SELECT count(*) FROM pg_roles WHERE rolname = $1', [name])).rows[0].count));
const results = [];
const scenario = async (name, fn) => { await fn(); results.push(name); console.log(`ok - ${name}`); };

// ------------------------------------------------------------------------------------------------ the database
// The sender role is cluster-wide and an earlier suite on this cluster (integration.test.mjs) may have left it behind;
// the backup role must not exist (release.spec.mjs makes its own).
if (await roleCount('pool_platform_alerts_sender')) await asAdmin('postgres', c => c.query('DROP ROLE pool_platform_alerts_sender'));
if (await roleCount('pool_platform_backup')) throw new Error('pool_platform_backup exists on this cluster: use a fresh one (or drop it first)');
await asAdmin('postgres', async c => {
  await c.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  if (!Number((await c.query('SELECT count(*) FROM pg_roles WHERE rolname = $1', [OWNER])).rows[0].count)) {
    await c.query(`CREATE ROLE ${OWNER} LOGIN CREATEROLE BYPASSRLS NOSUPERUSER PASSWORD '${OWNER_PASSWORD}'`);
  } else await c.query(`ALTER ROLE ${OWNER} LOGIN CREATEROLE BYPASSRLS NOSUPERUSER PASSWORD '${OWNER_PASSWORD}'`);
  await c.query(`CREATE DATABASE ${DB} OWNER ${OWNER}`);
});
await asAdmin(DB, c => c.query(`ALTER SCHEMA public OWNER TO ${OWNER}`));
const ownerEnv = {...process.env, PGHOST: '127.0.0.1', PGPORT: port, PGUSER: OWNER, PGPASSWORD: OWNER_PASSWORD, PGDATABASE: DB};
const asOwnerFile = file => { try { execFileSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-d', DB, '-f', file], {env: ownerEnv, cwd: join(appDir, 'tests/fixtures'), stdio: ['ignore', 'ignore', 'pipe']}); } catch (e) { throw new Error(`${file}: ${String(e.stderr || e.message)}`); } };
for (const file of ['tests/e2e/final-results-e2e-db-fixture.sql', 'tests/fixtures/deployed/qa-submission-paths-20261112.sql', 'tests/fixtures/commissioner-workspace-schema.sql']) asOwnerFile(join(appDir, file));
const ownerClient = async text => { const c = new pg.Client({connectionString: url(DB, OWNER, OWNER_PASSWORD)}); await c.connect(); try { return await c.query(text); } finally { await c.end(); } };
await ownerClient(`CREATE SCHEMA pool_platform_private;
  CREATE TABLE pool_platform_private.auth_issuer (singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton), issuer text NOT NULL);
  ALTER TABLE pool_platform_private.auth_issuer ENABLE ROW LEVEL SECURITY;
  INSERT INTO pool_platform_private.auth_issuer(issuer) VALUES ('https://ep-rehearsal.neonauth.example.invalid');
  ALTER TABLE neon_auth."user" ADD COLUMN IF NOT EXISTS name text, ADD COLUMN IF NOT EXISTS "createdAt" timestamptz`);
// As on production (where the released application revoked it): no application function is callable through PUBLIC, so
// the backup role's "no application function" check sees the reviewed state.
await ownerClient(`DO $test$ DECLARE f record; BEGIN
    FOR f IN SELECT p.oid::regprocedure AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname IN ('public', 'pool_platform_private') AND p.prorettype <> 'trigger'::regtype
        AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
    LOOP EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f.signature); END LOOP; END $test$`);

// Neon's SQL-over-HTTP endpoint, emulated (as in release.spec.mjs).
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
    try { return {status: 200, body: shape(await c.query({text: body.query, values: body.params, rowMode: 'array'}))}; }
    catch (e) { return {status: 400, body: {message: e.message, code: e.code}}; }
  } finally { await c.end(); }
};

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
function deployLocally(env) {
  const cfg = loadConfig(env);
  const pool = new pg.Pool({connectionString: cfg.databaseUrl, max: 3});
  pool.on('error', () => {});
  pools.push(pool);
  current = createApp({cfg, db: createDb(pool), send: async () => ({status: 201}), verifyJwt: async () => { throw new Error('no member tokens in this rehearsal'); }});
}
const target = Object.freeze({
  app: 'commercial', environment: 'staging', trigger: {name: 'pool-alerts', path: '/v1/cron'}, backupPrefix: 'backup-before-pool-alerts', cron: '13 * * * *', backup: 'required', apps: [],
  database: {projectId: 'rehearsal-project', projectName: 'rehearsal', branchId: 'br-rehearsal-main', endpointId: 'ep-rehearsal', host: `127.0.0.1:${port}`,
    database: DB, ownerRole: OWNER, senderRole: 'pool_platform_alerts_sender', sslmode: 'disable'},
  sender: {projectId: 'rehearsal-project', branchId: 'br-rehearsal-main', slug: 'poolalerts', url: senderUrl, sameProjectAsDatabase: true},
  env: {NEON_AUTH_URL: 'https://ep-rehearsal.neonauth.example.invalid/neondb/auth', APP_ORIGINS: 'https://rehearsal.example.invalid', VAPID_SUBJECT: 'mailto:alerts@example.invalid'}
});
const state = {deployments: [], env: null, triggers: [], branches: [{id: 'br-rehearsal-main', name: 'main', parent_id: null, current_state: 'ready', created_at: '2026-11-01T00:00:00Z'}]};
async function fetcher(input, init = {}) {
  const u = new URL(input), method = init.method || 'GET';
  if (u.origin === senderUrl) { if (state.senderDown) throw new TypeError('fetch failed'); return fetch(input, init); }
  if (u.pathname === '/sql') { const r = await sqlOverHttpOn(init.headers['Neon-Connection-String'], JSON.parse(init.body)); return new Response(JSON.stringify(r.body), {status: r.status}); }
  const path = u.pathname.replace('/api/v2', ''), base = '/projects/rehearsal-project', main = `${base}/branches/br-rehearsal-main`;
  const ok = body => new Response(JSON.stringify(body), {status: 200});
  if (method === 'GET' && path === base) return ok({project: {id: 'rehearsal-project', name: 'rehearsal', compute_time_seconds: 3600}});
  if (method === 'GET' && path === `${base}/branches`) return ok({branches: state.branches});
  if (method === 'POST' && path === `${base}/branches`) {
    const body = JSON.parse(init.body), branch = {id: `br-backup-${state.branches.length}`, name: body.branch.name, parent_id: body.branch.parent_id, current_state: 'ready', created_at: new Date().toISOString()};
    state.branches.push(branch);
    return ok({branch});
  }
  const one = /^\/projects\/rehearsal-project\/branches\/([^/]+)$/.exec(path);
  if (method === 'GET' && one) return ok({branch: state.branches.find(b => b.id === one[1])});
  if (method === 'GET' && path === `${main}/endpoints`) return ok({endpoints: [{id: 'ep-rehearsal', host: `127.0.0.1:${port}`, type: 'read_write'}]});
  if (method === 'GET' && path === `${main}/databases`) return ok({databases: [{name: DB, owner_name: OWNER}]});
  if (method === 'GET' && path === `${main}/roles`) return ok({roles: [{name: OWNER}, {name: 'pool_platform_alerts_sender'}]});
  if (method === 'GET' && path === `${main}/auth`) return ok({base_url: target.env.NEON_AUTH_URL});
  // As on Neon: the release connects as the database owner, which is not a superuser.
  if (method === 'GET' && path === `${base}/connection_uri`) return ok({uri: url(DB, OWNER, OWNER_PASSWORD)});
  if (method === 'POST' && path === `${main}/roles/pool_platform_alerts_sender/reset_password`) {
    const has = await asAdmin('postgres', async c => (await c.query("SELECT rolpassword IS NOT NULL AS has FROM pg_authid WHERE rolname = 'pool_platform_alerts_sender'")).rows[0]?.has);
    if (!has) return new Response(JSON.stringify({message: 'cannot update password for role without password'}), {status: 422});
    const password = randomPassword();
    await asAdmin('postgres', c => c.query(`ALTER ROLE pool_platform_alerts_sender PASSWORD '${password}'`));
    return ok({role: {name: 'pool_platform_alerts_sender', password}});
  }
  const fnPath = `${main}/functions/poolalerts`;
  if (method === 'GET' && path === fnPath) return state.env ? ok({function: {invocation_url: `${senderUrl}/`, current_deployment: {id: state.deployments.length, status: 'completed', environment: Object.keys(state.env).sort()}}})
    : new Response('{"message":"not found"}', {status: 404});
  if (method === 'POST' && path === `${fnPath}/deployments`) {
    const form = await new Response(init.body).formData();
    const environment = JSON.parse(form.get('environment'));
    state.env = {...(state.env || {}), ...environment};
    state.deployments.push({zip: !!form.get('zip'), variables: Object.keys(environment).sort()});
    deployLocally(state.env);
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
const evidenceDir = mkdtempSync(join(tmpdir(), 'commercial-release-neon-owner-'));
const bundle = new URL('./dist/alerts.zip', import.meta.url).pathname;
const release = (...argv) => run([...argv, '--evidence', evidenceDir, '--bundle', bundle], {env, fetcher, targets: {staging: target}, print: () => {}, wait: ms => new Promise(r => setTimeout(r, Math.min(ms, 20)))});
const step = (evidence, name) => evidence.steps.find(s => s.name === name);
const describe = evidence => JSON.stringify(evidence.steps.map(s => `${s.status}:${s.name}${s.note ? ` — ${s.note}` : ''}`));

try {
  await scenario('a Neon-shaped owner (CREATEROLE, not a superuser) stages the three migrations, each at its reviewed fingerprint; it holds only an ADMIN membership in the sender role it created', async () => {
    assert.deepEqual(await fingerprint(), {schema: manifest.fingerprintBefore, mode: 'none', findings: []});
    const staged = await release('stage', '--target', 'staging', '--confirm', 'stage-staging', '--sql', 'http');
    assert.equal(staged.ok, true, describe(staged));
    for (const m of manifest.migrations) assert.equal(step(staged, `migration ${m.id}`).fingerprint, m.fingerprintAfter);
    assert.deepEqual(await fingerprint(), {schema: finalFingerprint, mode: 'none', findings: []});
    const membership = (await sql("SELECT pg_get_userbyid(member) AS member, admin_option, inherit_option, set_option FROM pg_auth_members WHERE roleid = 'pool_platform_alerts_sender'::regrole")).rows;
    assert.deepEqual(membership, [{member: OWNER, admin_option: true, inherit_option: false, set_option: false}]);
    assert.equal((await ownerClient("SELECT pg_has_role('pool_platform_alerts_sender', 'USAGE') AS usage")).rows[0].usage, false, 'the owner cannot act as the sender');
  });

  await scenario('the backup role update as that owner: complete coverage, the same reviewed fingerprint, verify passes', async () => {
    asOwnerFile(join(appDir, 'ops/backup/backup-role.sql'));
    assert.deepEqual(await fingerprint(), {schema: finalFingerprint, mode: 'complete', findings: []});
    const verified = await release('verify', '--target', 'staging');
    assert.equal(step(verified, 'database identity').status, 'ok', describe(verified));
    assert.equal(step(verified, 'catalog').status, 'ok');
  });

  await scenario('an unauthorized change to a role, a permission or the alerts schema is named and refused; each undo gives back the reviewed catalog', async () => {
    const owner0 = OWNER;
    const changes = [
      ['ALTER ROLE pool_platform_backup CONNECTION LIMIT 5', 'ALTER ROLE pool_platform_backup CONNECTION LIMIT 4', ['backup-role-shape']],
      [`ALTER ROLE pool_platform_backup IN DATABASE ${DB} SET statement_timeout = 0`, `ALTER ROLE pool_platform_backup IN DATABASE ${DB} RESET statement_timeout`, ['backup-role-settings']],
      // The backup role made owner of anything (a SECURITY DEFINER function anyone could call as it, a large object).
      [`CREATE SCHEMA zz_ops; CREATE FUNCTION zz_ops.read_devices() RETURNS bigint LANGUAGE sql SECURITY DEFINER AS 'SELECT count(*) FROM pool_platform_alerts.devices';
        ALTER FUNCTION zz_ops.read_devices() OWNER TO pool_platform_backup`, 'DROP SCHEMA zz_ops CASCADE', ['backup-role-owns-objects']],
      ["SET ROLE pool_platform_backup; SELECT lo_from_bytea(0, '\\x00'::bytea); RESET ROLE",
        "SELECT lo_unlink(oid) FROM pg_largeobject_metadata WHERE lomowner = 'pool_platform_backup'::regrole", ['backup-role-owns-objects']],
      // Neon Auth's secrets through a view of public, which the backup role's SELECT on public would reach.
      ['CREATE VIEW public.zz_accounts AS SELECT * FROM neon_auth.account; GRANT SELECT ON public.zz_accounts TO pool_platform_backup',
        'DROP VIEW public.zz_accounts', ['backup-role-reads-auth-secrets-indirectly']],
      // The sender role (EXECUTE only) given data: ownership, a view, a predefined role, a membership, settings for one database.
      ['ALTER TABLE pool_platform_alerts.devices OWNER TO pool_platform_alerts_sender', `ALTER TABLE pool_platform_alerts.devices OWNER TO ${owner0}`,
        ['alerts-ownership', 'sender-role-owns-objects']],
      ['CREATE VIEW public.zz_endpoints AS SELECT endpoint, p256dh, auth FROM pool_platform_alerts.devices; GRANT SELECT ON public.zz_endpoints TO pool_platform_alerts_sender',
        'DROP VIEW public.zz_endpoints', ['sender-role-data-access']],
      // The sender role is NOINHERIT: a plain grant gives it SET ROLE into pg_read_all_data (a membership), one WITH INHERIT
      // TRUE its privileges directly (data access too).
      ['GRANT pg_read_all_data TO pool_platform_alerts_sender', 'REVOKE pg_read_all_data FROM pool_platform_alerts_sender', ['sender-role-membership']],
      ['GRANT pg_read_all_data TO pool_platform_alerts_sender WITH INHERIT TRUE', 'REVOKE pg_read_all_data FROM pool_platform_alerts_sender', ['sender-role-data-access', 'sender-role-membership']],
      ['GRANT pool_platform_alerts_sender TO authenticated', 'REVOKE pool_platform_alerts_sender FROM authenticated', ['sender-role-assumable']],
      [`ALTER ROLE pool_platform_alerts_sender IN DATABASE ${DB} SET statement_timeout = 0`, `ALTER ROLE pool_platform_alerts_sender IN DATABASE ${DB} RESET statement_timeout`, ['sender-role-database-settings']],
      // Found by the independent review of the combined candidate: views over the alerts tables (in the schema, made by
      // its owner, or anywhere else, readable by PUBLIC or the Data API), EXECUTE on another function for the sender,
      // a column grant on a view over Neon Auth's secrets, and a SECURITY DEFINER function in another schema.
      [`SET ROLE ${OWNER}; CREATE VIEW pool_platform_alerts.device_keys AS SELECT endpoint, p256dh, auth FROM pool_platform_alerts.devices;
        GRANT SELECT ON pool_platform_alerts.device_keys TO PUBLIC; RESET ROLE`, 'DROP VIEW pool_platform_alerts.device_keys',
        ['alerts-unreviewed-objects', 'alerts-exposed-through-view']],
      [`SET ROLE ${OWNER}; CREATE VIEW public.zz_device_keys AS SELECT endpoint, p256dh, auth FROM pool_platform_alerts.devices;
        GRANT SELECT ON public.zz_device_keys TO anonymous; RESET ROLE`, 'DROP VIEW public.zz_device_keys', ['alerts-exposed-through-view']],
      [`SET ROLE ${OWNER}; CREATE FUNCTION public.zz_member_emails() RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS 'SELECT count(*) FROM neon_auth."user"';
        REVOKE EXECUTE ON FUNCTION public.zz_member_emails() FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.zz_member_emails() TO pool_platform_alerts_sender; RESET ROLE`,
        'DROP FUNCTION public.zz_member_emails()', ['sender-role-executes-other-functions']],
      [`SET ROLE ${OWNER}; CREATE VIEW public.zz_accounts2 AS SELECT * FROM neon_auth.account; GRANT SELECT ("userId") ON public.zz_accounts2 TO pool_platform_backup; RESET ROLE`,
        'DROP VIEW public.zz_accounts2', ['backup-role-reads-auth-secrets-indirectly']],
      [`SET ROLE ${OWNER}; CREATE SCHEMA zz_helpers; GRANT USAGE ON SCHEMA zz_helpers TO PUBLIC;
        CREATE FUNCTION zz_helpers.accounts() RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS 'SELECT count(*) FROM neon_auth.account'; RESET ROLE`,
        'DROP SCHEMA zz_helpers CASCADE', ['backup-role-executes-definer-function']],
      [`SET ROLE ${OWNER}; CREATE TRIGGER zz_copy BEFORE INSERT ON pool_platform_alerts.devices FOR EACH ROW EXECUTE FUNCTION suppress_redundant_updates_trigger(); RESET ROLE`,
        'DROP TRIGGER zz_copy ON pool_platform_alerts.devices', ['alerts-unreviewed-objects']],
      // Third review round: inheritance and a rule that show the rows elsewhere; CREATE and other grants for the sender
      // (each of which would also stop the rollback's DROP ROLE); default privileges; a definer function reached through a view.
      [`SET ROLE ${OWNER}; CREATE TABLE public.zz_keys(endpoint text, p256dh text, auth text); ALTER TABLE pool_platform_alerts.devices INHERIT public.zz_keys;
        GRANT SELECT ON public.zz_keys TO anonymous; RESET ROLE`,
        `SET ROLE ${OWNER}; ALTER TABLE pool_platform_alerts.devices NO INHERIT public.zz_keys; DROP TABLE public.zz_keys; RESET ROLE`, ['alerts-unreviewed-objects']],
      [`SET ROLE ${OWNER}; CREATE TABLE public.zz_in(x int); CREATE TABLE public.zz_out(endpoint text, p256dh text, auth text);
        CREATE RULE zz_copy AS ON INSERT TO public.zz_in DO ALSO INSERT INTO public.zz_out SELECT endpoint, p256dh, auth FROM pool_platform_alerts.devices; RESET ROLE`,
        `SET ROLE ${OWNER}; DROP TABLE public.zz_in; DROP TABLE public.zz_out; RESET ROLE`, ['alerts-exposed-through-view']],
      ['GRANT CREATE ON SCHEMA public TO pool_platform_alerts_sender', 'REVOKE CREATE ON SCHEMA public FROM pool_platform_alerts_sender',
        ['sender-role-create', 'sender-role-unreviewed-dependencies']],
      [`GRANT CREATE ON DATABASE ${DB} TO pool_platform_alerts_sender`, `REVOKE CREATE ON DATABASE ${DB} FROM pool_platform_alerts_sender`,
        ['sender-role-create', 'sender-role-unreviewed-dependencies']],
      ['GRANT USAGE ON SCHEMA pool_platform_private TO pool_platform_alerts_sender', 'REVOKE USAGE ON SCHEMA pool_platform_private FROM pool_platform_alerts_sender',
        ['sender-role-unreviewed-dependencies']],
      [`SELECT lo_create(424242); GRANT SELECT ON LARGE OBJECT 424242 TO pool_platform_alerts_sender`, 'SELECT lo_unlink(424242)', ['sender-role-unreviewed-dependencies']],
      [`ALTER DEFAULT PRIVILEGES FOR ROLE ${OWNER} IN SCHEMA public GRANT SELECT ON TABLES TO pool_platform_alerts_sender`,
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${OWNER} IN SCHEMA public REVOKE SELECT ON TABLES FROM pool_platform_alerts_sender`, ['sender-role-unreviewed-dependencies']],
      [`ALTER DEFAULT PRIVILEGES FOR ROLE ${OWNER} IN SCHEMA pool_platform_alerts GRANT SELECT ON TABLES TO anonymous`,
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${OWNER} IN SCHEMA pool_platform_alerts REVOKE SELECT ON TABLES FROM anonymous`, ['alerts-acl-default-privileges']],
      [`ALTER DEFAULT PRIVILEGES FOR ROLE ${OWNER} IN SCHEMA public GRANT INSERT ON TABLES TO pool_platform_backup`,
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${OWNER} IN SCHEMA public REVOKE INSERT ON TABLES FROM pool_platform_backup`, ['alerts-acl-default-privileges']],
      [`SET ROLE ${OWNER}; CREATE SCHEMA zz_hidden; CREATE FUNCTION zz_hidden.accounts() RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
          AS 'SELECT count(*) FROM neon_auth.account'; CREATE VIEW public.zz_report AS SELECT zz_hidden.accounts() AS n; GRANT SELECT ON public.zz_report TO pool_platform_backup; RESET ROLE`,
        'DROP SCHEMA zz_hidden CASCADE', ['backup-role-reads-through-definer-view']],
      // Fourth review round: the definer function behind a function with a SQL-standard body (it binds its callee, so no
      // USAGE on the callee's schema is needed), through a view and directly; a view or a rule anyone may use that calls a
      // definer function reading the alerts tables; a global default privilege of the database owner.
      [`SET ROLE ${OWNER}; CREATE SCHEMA zz_hidden; CREATE FUNCTION zz_hidden.accounts() RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
          AS 'SELECT count(*) FROM neon_auth.account'; CREATE SCHEMA zz_w; CREATE FUNCTION zz_w.wrap() RETURNS bigint LANGUAGE sql BEGIN ATOMIC SELECT zz_hidden.accounts(); END;
          CREATE VIEW public.zz_report AS SELECT zz_w.wrap() AS n; GRANT SELECT ON public.zz_report TO pool_platform_backup; RESET ROLE`,
        'DROP VIEW public.zz_report; DROP SCHEMA zz_w CASCADE; DROP SCHEMA zz_hidden CASCADE', ['backup-role-reads-through-definer-view']],
      [`SET ROLE ${OWNER}; CREATE SCHEMA zz_hidden; CREATE FUNCTION zz_hidden.accounts() RETURNS bigint LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
          AS 'SELECT count(*) FROM neon_auth.account'; CREATE SCHEMA zz_w; GRANT USAGE ON SCHEMA zz_w TO PUBLIC; CREATE FUNCTION zz_w.wrap() RETURNS bigint LANGUAGE sql RETURN zz_hidden.accounts(); RESET ROLE`,
        'DROP SCHEMA zz_w CASCADE; DROP SCHEMA zz_hidden CASCADE', ['backup-role-executes-definer-function']],
      [`SET ROLE ${OWNER}; CREATE SCHEMA zz_h; CREATE FUNCTION zz_h.keys() RETURNS SETOF text LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
          AS 'SELECT endpoint FROM pool_platform_alerts.devices'; CREATE VIEW public.zz_v AS SELECT zz_h.keys() AS endpoint; GRANT SELECT ON public.zz_v TO anonymous; RESET ROLE`,
        'DROP VIEW public.zz_v; DROP SCHEMA zz_h CASCADE', ['alerts-exposed-through-definer-call']],
      [`SET ROLE ${OWNER}; CREATE SCHEMA zz_h; CREATE FUNCTION zz_h.keys() RETURNS SETOF text LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog
          AS 'SELECT endpoint FROM pool_platform_alerts.devices'; CREATE TABLE public.zz_in2(x int); CREATE TABLE public.zz_out2(endpoint text);
          CREATE RULE zz_copy2 AS ON INSERT TO public.zz_in2 DO ALSO INSERT INTO public.zz_out2 SELECT zz_h.keys(); RESET ROLE`,
        'DROP TABLE public.zz_in2; DROP TABLE public.zz_out2; DROP SCHEMA zz_h CASCADE', ['alerts-exposed-through-definer-call']],
      [`CREATE ROLE zz_reader NOLOGIN; ALTER DEFAULT PRIVILEGES FOR ROLE ${OWNER} GRANT SELECT ON TABLES TO zz_reader`,
        `ALTER DEFAULT PRIVILEGES FOR ROLE ${OWNER} REVOKE SELECT ON TABLES FROM zz_reader; DROP ROLE zz_reader`, ['alerts-acl-default-privileges']]
    ];
    for (const [change, undo, expected] of changes) {
      await sql(change);
      try {
        const seen = await fingerprint();
        assert.match(seen.schema, /^unreviewed-(backup-acl|role-privileges)$/, change);
        for (const name of expected) assert(seen.findings.includes(name), `${change}: ${name} in ${seen.findings}`);
        const status = await release('status', '--target', 'staging');
        assert.equal(status.ok, false, change);
        const identity = step(status, 'database identity');
        assert(identity, `${change}: ${describe(status)}`);
        assert.equal(identity.status, 'fail', change);
        for (const name of expected) assert(identity.note.includes(name) && identity.findings.includes(name), `${change}: the report names ${name}`);
        assert(step(status, 'sender'), 'status still reports the rest');
      } finally { await sql(undo); }
      assert.deepEqual(await fingerprint(), {schema: finalFingerprint, mode: 'complete', findings: []}, undo);
    }
  });

  await scenario('a backup session\'s temporary table is no finding; an unreachable sender or an unreadable identity pin never blocks pause or the rollback levels that change no catalog', async () => {
    const backup = new pg.Client({connectionString: url(DB)});
    await backup.connect();
    try {
      await backup.query("SET ROLE pool_platform_backup; CREATE TEMP TABLE zz_dump_state(x int); CREATE FUNCTION pg_temp.zz_f() RETURNS int LANGUAGE sql AS 'SELECT 1'");
      assert.deepEqual(await fingerprint(), {schema: finalFingerprint, mode: 'complete', findings: []}, 'a session\'s temporary objects are not kept');
    } finally { await backup.end(); }
    state.senderDown = true;
    try {
      for (const level of ['trigger', 'sender']) {
        const rolled = await release('rollback', '--target', 'staging', '--level', level, '--confirm', 'rollback-staging');
        assert.equal(rolled.ok, true, `${level} with the sender down: ${describe(rolled)}`);
        assert.equal(step(rolled, 'sender').status, 'warn');
        assert.equal(rolled.steps.find(s => s.name === 'pause').status, 'warn', 'the pause it could not send is said');
      }
      assert.equal(state.triggers[0].enabled, false, 'the trigger is off although the sender is down');
      assert.equal(state.env.POOL_ALERTS_SENDING, '', 'and so is the deployment switch');
    } finally { state.senderDown = false; }
    // An object the fingerprint cannot describe (an aggregate with a Pool Alerts name) and a schema the owner may no longer
    // use: both are named, and pause and rollback --level trigger still go ahead.
    for (const [change, undo, finding] of [
      [`SET ROLE ${OWNER}; CREATE AGGREGATE public.pool_platform_alerts_zz(integer) (sfunc = int4pl, stype = integer); RESET ROLE`,
        'DROP AGGREGATE public.pool_platform_alerts_zz(integer)', 'alerts-unreviewed-objects'],
      [`REVOKE USAGE ON SCHEMA pool_platform_private FROM ${OWNER}`, `GRANT USAGE ON SCHEMA pool_platform_private TO ${OWNER}`, null]]) {
      await sql(change);
      try {
        if (finding) assert((await fingerprint()).findings.includes(finding), change);
        for (const args of [['pause', '--confirm', 'pause-staging'], ['rollback', '--level', 'trigger', '--confirm', 'rollback-staging']]) {
          const safe = await release(args[0], '--target', 'staging', ...args.slice(1));
          assert.equal(safe.ok, true, `${change}: ${args[0]}: ${describe(safe)}`);
        }
        const staged = await release('stage', '--target', 'staging', '--confirm', 'stage-staging');
        assert.equal(staged.ok, false, `${change}: stage refused`);
      } finally { await sql(undo); }
      const back = await release('stage', '--target', 'staging', '--confirm', 'stage-staging');
      assert.equal(back.ok, true, describe(back));
    }
    await sql(`REVOKE ALL ON pool_platform_private.auth_issuer FROM ${OWNER}`);
    try {
      const paused = await release('pause', '--confirm', 'pause-staging', '--target', 'staging');
      assert.equal(paused.ok, true, describe(paused));
      assert.equal(step(paused, 'auth issuer').status, 'warn');
      assert.match(step(paused, 'auth issuer').note, /could not be read/);
      const staged = await release('stage', '--target', 'staging', '--confirm', 'stage-staging');
      assert.equal(staged.ok, false);
      assert.equal(staged.steps.at(-1).name, 'auth issuer', describe(staged));
      // resume turns sending on as activate does: it stops at the pin too (even with the local evidence override).
      const resumed = await release('resume', '--target', 'staging', '--confirm', 'resume-staging', '--accept-without-device-evidence', 'rehearsal: no phone');
      assert.equal(resumed.ok, false);
      assert.equal(resumed.steps.at(-1).name, 'auth issuer', describe(resumed));
    } finally { await sql(`GRANT ALL ON pool_platform_private.auth_issuer TO ${OWNER}`); }
    const restored = await release('stage', '--target', 'staging', '--confirm', 'stage-staging');
    assert.equal(restored.ok, true, describe(restored));
    assert.equal(state.triggers[0].enabled, true);
    assert.deepEqual(await fingerprint(), {schema: finalFingerprint, mode: 'complete', findings: []});
  });

  await scenario('with a finding, pause and the rollback levels that change no catalog go ahead; stage, resume and activate are refused and change nothing', async () => {
    await sql('ALTER ROLE pool_platform_backup CONNECTION LIMIT 5');
    try {
      const paused = await release('pause', '--confirm', 'pause-staging', '--target', 'staging');
      assert.equal(paused.ok, true, describe(paused));
      assert.equal(step(paused, 'database identity').status, 'warn');
      assert.match(step(paused, 'database identity').note, /backup-role-shape.*pause goes ahead/);
      for (const level of ['pause', 'trigger', 'sender']) {
        const rolled = await release('rollback', '--target', 'staging', '--level', level, '--confirm', 'rollback-staging');
        assert.equal(rolled.ok, true, `${level}: ${describe(rolled)}`);
        assert.equal(step(rolled, 'database identity').status, 'warn');
      }
      assert.equal(state.triggers[0].enabled, false, 'the trigger was disabled');
      assert.equal(state.env.POOL_ALERTS_SENDING, '', 'the deployment switch is off');
      const deployments = state.deployments.length;
      for (const [operation, extra] of [['stage', []], ['resume', []], ['activate', []]]) {
        const refused = await release(operation, '--target', 'staging', ...extra, '--confirm', `${operation}-staging`);
        assert.equal(refused.ok, false, operation);
        assert.equal(refused.steps.at(-1).name, 'database identity', `${operation} stops at the catalog: ${describe(refused)}`);
        assert.match(refused.steps.at(-1).note, /backup-role-shape/);
      }
      assert.equal(state.deployments.length, deployments, 'no deployment');
      // rollback --level database still pauses, disables the trigger and switches the deployment off, then refuses the catalog.
      const rolledDb = await release('rollback', '--target', 'staging', '--level', 'database', '--confirm', 'rollback-staging');
      assert.equal(rolledDb.ok, false);
      assert.deepEqual(['pause', 'trigger', 'sender'].map(n => rolledDb.steps.filter(s => s.name === n).at(-1)?.status), ['ok', 'ok', 'ok'], describe(rolledDb));
      assert.equal(rolledDb.steps.at(-1).name, 'database identity');
      assert.match(rolledDb.steps.at(-1).note, /during the rollback: .*backup-role-shape/);
      assert.deepEqual((await fingerprint()).schema, 'unreviewed-backup-acl', 'the catalog is untouched');
    } finally { await sql('ALTER ROLE pool_platform_backup CONNECTION LIMIT 4'); }
    const restored = await release('stage', '--target', 'staging', '--confirm', 'stage-staging');
    assert.equal(restored.ok, true, describe(restored));
    assert.equal(state.triggers[0].enabled, true, 'stage enabled the trigger again');
    assert.deepEqual(await fingerprint(), {schema: finalFingerprint, mode: 'complete', findings: []});
  });

  await scenario('rollback --level database as that owner reaches the reviewed baseline and removes the sender role; the release stages again', async () => {
    const rolled = await release('rollback', '--target', 'staging', '--level', 'database', '--confirm', 'rollback-staging');
    assert.equal(rolled.ok, true, describe(rolled));
    for (const m of manifest.migrations) assert.equal(step(rolled, `rollback ${m.id}`).status, 'ok', m.id);
    assert.deepEqual(await fingerprint(), {schema: manifest.fingerprintBefore, mode: 'none', findings: []});
    assert.equal(await roleCount('pool_platform_alerts_sender'), 0, 'the sender role is gone');
    assert.equal(await roleCount('pool_platform_backup'), 1, 'the backup role stays');
    const again = await release('stage', '--target', 'staging', '--confirm', 'stage-staging');
    assert.equal(again.ok, true, describe(again));
    assert.deepEqual(await fingerprint(), {schema: finalFingerprint, mode: 'none', findings: []}, 'staged again in the original no-alerts-grants mode');
  });
} finally {
  senderServer.close();
  await Promise.all(pools.map(p => p.end().catch(() => {})));
  await asAdmin('postgres', async c => {
    await c.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
    for (const role of ['pool_platform_alerts_sender', 'pool_platform_backup', OWNER]) await c.query(`DROP ROLE IF EXISTS ${role}`).catch(e => console.error(`teardown: ${role}: ${e.message}`));
  });
}
console.log(`\n${results.length} of 6 Neon-owner scenarios passed`);
if (results.length !== 6) process.exitCode = 1;
