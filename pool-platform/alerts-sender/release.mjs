// Commercial Pool Alerts guarded release: preflight, backup, stage, upgrade, verify, activate, pause, resume, rollback,
// status, staging-event. The Commercial port of the Personal Pool's release tool (same safeguards, Commercial files and names).
// Run by the "Commercial Pool Alerts release" workflow (.github/workflows/commercial-pool-alerts-release.yml) or by hand:
//   node alerts-sender/release.mjs <operation> --target staging|production [options]
// Options: --confirm <operation>-<target> (every change), --approved-commit <sha> (production stage/activate),
//   --bundle <zip> and --bundle-sha256 <digest> (stage; required for production), --sql tcp|http (default tcp; http for a
//   machine without PostgreSQL egress), --evidence <dir>, --level pause|trigger|sender|database (rollback),
//   --device-attestation "<phones tested>" (production activate and resume), --accept-without-device-evidence "<reason>" (local only),
//   --kind week-open (staging-event).
// upgrade (staging only): the reviewed pending migrations, then the exact reviewed bundle as a code-only deployment that
//   keeps every variable the sender already has (Neon merges variables): the owner's token digests, the VAPID pair, the
//   database password and the origins. It needs no control key, so it never disconnects the owner's Maintenance Center,
//   and it changes neither group sending nor the schedule. Needs --bundle-sha256 and --confirm upgrade-staging.
// Environment: NEON_API_KEY (never printed), POOL_ALERTS_CONTROL_KEY (operations that need tokens), POOL_ALERTS_MONITOR_KEY
// (the scheduled monitor's separate key: stage installs its token digest; required for a production stage).
//
// Order of a Commercial release (docs/POOL_ALERTS.md): the Commissioner Workspace release (PR #24) first, with its own
// approval and deploy lock: stage refuses a database without it. Then stage (backup, migrations 20261127 and 20261128
// verified by fingerprint inside their transactions, environment and VAPID key, sender password, exact bundle, health,
// baseline, trigger; group sending stays off), phone acceptance with the owner's device checks, then activate. The app itself (the
// alert cards, POOL_PLATFORM_ALERTS_SENDER_URL on Netlify) is published only through the Workspace release's procedure:
// this tool never deploys or unlocks the site.
//
// Every step first looks at what is there, so an interrupted run can be run again. Nothing here can send an alert to a
// member (group sending stays off until activate). No secret is printed, logged or written to the evidence (scrub).
import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {TARGETS} from './release-targets.mjs';
import {BACKUP_GRANT_TRANSITIONS, CHANGING, authPinFinding, branchAuthBaseUrl, confirmationFor, deriveToken, deviceEvidence, fingerprintGuard, fingerprintQuery, generateVapidKeys, loadManifest,
  migrationPlan, nextCronRun, randomPassword, scrub, sha256Hex, splitSqlScript, withGuard} from './release-lib.mjs';

const ROOT = new URL('../', import.meta.url);
const API = 'https://console.neon.tech/api/v2';
const OPERATIONS = ['preflight', 'backup', 'stage', 'upgrade', 'verify', 'activate', 'pause', 'resume', 'rollback', 'status', 'staging-event', 'adopt-tokens'];
const ROLLBACK_LEVELS = ['pause', 'trigger', 'sender', 'database'];
const FREE_PLAN_CU_HOURS = 100, FREE_PLAN_BRANCHES = 10;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

export function parseArgs(argv, targets = TARGETS) {
  const [operation, ...rest] = argv;
  const options = {};
  for (let i = 0; i < rest.length; i++) {
    const key = rest[i];
    if (!key.startsWith('--') || rest[i + 1] === undefined) throw new Error(`Unexpected argument ${key}`);
    options[key.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = rest[++i];
  }
  if (!OPERATIONS.includes(operation)) throw new Error(`Operation must be one of ${OPERATIONS.join(', ')}`);
  if (!Object.hasOwn(targets, options.target ?? '')) throw new Error(`--target must be ${Object.keys(targets).join(' or ')}`);
  if (options.sql && !['tcp', 'http'].includes(options.sql)) throw new Error('--sql must be tcp or http');
  if (operation === 'rollback' && !ROLLBACK_LEVELS.includes(options.level)) throw new Error(`--level must be one of ${ROLLBACK_LEVELS.join(', ')}`);
  if (operation === 'staging-event') {
    if (options.target !== 'staging') throw new Error('staging-event runs on staging only');
    if (!['week-open'].includes(options.kind)) throw new Error('--kind must be week-open');
  }
  if (operation === 'upgrade') {
    if (options.target !== 'staging') throw new Error('upgrade runs on staging only (production changes only through stage in a release window, with the owner\'s keys)');
    if (!/^[0-9a-f]{64}$/.test(options.bundleSha256 || '')) throw new Error('upgrade needs --bundle-sha256 with the reviewed bundle digest');
  }
  if (operation === 'adopt-tokens') {
    if (options.target !== 'staging') throw new Error('adopt-tokens runs on staging only (production gets its tokens from the release workflow\'s own key)');
    for (const k of ['ownerSha256', 'statusSha256']) if (!/^[0-9a-f]{64}$/.test(options[k] || '')) throw new Error('--owner-sha256 and --status-sha256 must be 64 lowercase hex digits');
    if (options.ownerSha256 === options.statusSha256) throw new Error('the owner and status digests must differ');
    if (options.monitorSha256 !== undefined && !/^[0-9a-f]{64}$/.test(options.monitorSha256)) throw new Error('--monitor-sha256 must be 64 lowercase hex digits');
    if (options.monitorSha256 !== undefined && [options.ownerSha256, options.statusSha256].includes(options.monitorSha256)) throw new Error('the monitor digest must differ from the owner and status digests');
  }
  return {operation, options};
}

// ------------------------------------------------------------------------------------------------------------- Neon API
export function neonApi({apiKey, fetcher = fetch, base = API, wait = sleep}) {
  if (!apiKey) throw new Error('NEON_API_KEY is required');
  async function call(method, path, {query, body, form} = {}) {
    const url = new URL(base + path);
    for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    for (let attempt = 1; ; attempt++) {
      const response = await fetcher(url, {method, redirect: 'error', signal: AbortSignal.timeout(60000),
        headers: {Authorization: `Bearer ${apiKey}`, Accept: 'application/json', ...(body ? {'Content-Type': 'application/json'} : {})},
        body: form ?? (body ? JSON.stringify(body) : undefined)});
      // Neon answers 423 while another operation on the project is running, and 429/5xx when busy: wait and retry.
      if ([423, 429, 500, 502, 503, 504].includes(response.status) && attempt < 8) { await wait(Math.min(30000, 1000 * 2 ** attempt)); continue; }
      const text = await response.text();
      let data = null;
      try { data = text ? JSON.parse(text) : null; } catch { data = null; }
      if (!response.ok) throw Object.assign(new Error(`Neon API ${method} ${path} answered ${response.status}${data?.message ? `: ${data.message}` : ''}`), {status: response.status});
      return data;
    }
  }
  return {
    call,
    project: id => call('GET', `/projects/${id}`).then(d => d.project),
    branch: (p, b) => call('GET', `/projects/${p}/branches/${b}`).then(d => d.branch),
    branches: p => call('GET', `/projects/${p}/branches`).then(d => d.branches),
    endpoints: (p, b) => call('GET', `/projects/${p}/branches/${b}/endpoints`).then(d => d.endpoints),
    databases: (p, b) => call('GET', `/projects/${p}/branches/${b}/databases`).then(d => d.databases),
    roles: (p, b) => call('GET', `/projects/${p}/branches/${b}/roles`).then(d => d.roles),
    // Neon's record of the branch's own Neon Auth (provider, base URL, JWKS URL, database); null when Neon Auth is not enabled.
    authIntegration: (p, b) => call('GET', `/projects/${p}/branches/${b}/auth`).catch(e => { if (e.status === 404) return null; throw e; }),
    // Neon generates the new password and returns it once; it never travels in SQL text.
    resetRolePassword: (p, b, role) => call('POST', `/projects/${p}/branches/${b}/roles/${role}/reset_password`).then(d => d.role?.password ?? null),
    connectionUri: (p, {branchId, database, role}) => call('GET', `/projects/${p}/connection_uri`,
      {query: {branch_id: branchId, database_name: database, role_name: role, pooled: false}}).then(d => d.uri),
    createBranch: (p, body) => call('POST', `/projects/${p}/branches`, {body}),
    fn: (p, b, slug) => call('GET', `/projects/${p}/branches/${b}/functions/${slug}`).then(d => d.function).catch(e => { if (e.status === 404) return null; throw e; }),
    deploy: (p, b, slug, {zip, environment}) => {
      const form = new FormData();
      if (zip) form.append('zip', new Blob([zip], {type: 'application/zip'}), 'alerts.zip');
      if (zip) form.append('runtime', 'nodejs24');
      form.append('environment', JSON.stringify(environment));
      return call('POST', `/projects/${p}/branches/${b}/functions/${slug}/deployments`, {form});
    },
    triggers: (p, b) => call('GET', `/projects/${p}/branches/${b}/triggers`).then(d => d.triggers),
    createTrigger: (p, b, body) => call('POST', `/projects/${p}/branches/${b}/triggers`, {body}),
    updateTrigger: (p, b, id, body) => call('PATCH', `/projects/${p}/branches/${b}/triggers/${id}`, {body})
  };
}

// ------------------------------------------------------------------------------------------------------------- SQL
// One connection as the database owner. tcp: node-postgres (a migration file goes as one simple query, byte for byte,
// with the fingerprint guard before its COMMIT). http: Neon's SQL-over-HTTP (the statements of a file as one batch).
export async function ownerSql({uri, transport = 'tcp', fetcher = fetch}) {
  if (transport === 'tcp') {
    const {default: pg} = await import('pg');
    const client = new pg.Client({connectionString: uri, statement_timeout: 120000, connectionTimeoutMillis: 20000});
    await client.connect();
    return {
      query: async (text, params = []) => (await client.query(text, params)).rows,
      // On an error the server skips the rest of the file (its COMMIT included); the aborted transaction is rolled back here.
      script: async text => { try { await client.query(text); } catch (error) { await client.query('ROLLBACK').catch(() => {}); throw error; } },
      close: () => client.end()
    };
  }
  const host = new URL(uri).hostname;
  const post = async body => {
    const response = await fetcher(`https://${host}/sql`, {method: 'POST', redirect: 'error', signal: AbortSignal.timeout(120000),
      headers: {'Content-Type': 'application/json', 'Neon-Connection-String': uri, 'Neon-Raw-Text-Output': 'true', 'Neon-Array-Mode': 'true',
        ...(body.queries ? {'Neon-Batch-Isolation-Level': 'ReadCommitted', 'Neon-Batch-Read-Only': 'false', 'Neon-Batch-Deferrable': 'false'} : {})},
      body: JSON.stringify(body)});
    const data = await response.json().catch(() => null);
    if (!response.ok) throw Object.assign(new Error(data?.message || `SQL over HTTP answered ${response.status}`), {code: data?.code});
    return data;
  };
  const objects = result => result.rows.map(row => Object.fromEntries(result.fields.map((f, i) => [f.name, row[i]])));
  return {
    query: async (text, params = []) => objects(await post({query: text, params: params.map(p => (p === null || p === undefined ? null : String(p)))})),
    script: async text => { await post({queries: splitSqlScript(text).map(query => ({query, params: []}))}); },
    close: async () => {}
  };
}

const text = v => (v === null || v === undefined ? null : String(v));
const yes = v => text(v) === 'true' || text(v) === 't';

export async function readDatabase(sql, target) {
  const [identity] = await sql.query(`SELECT current_user AS role, current_database() AS database,
      (to_regclass('public.pool_platform_workspace_staff') IS NOT NULL AND to_regprocedure('public.pool_platform_workspace_role(uuid)') IS NOT NULL
        AND to_regprocedure('public.pool_platform_workspace_text_ok(text)') IS NOT NULL AND to_regclass('public.pool_platform_week_result_revisions') IS NOT NULL)::text AS workspace,
      ((SELECT count(*) FROM pg_roles WHERE rolname IN ('anonymous', 'authenticated')) = 2)::text AS data_api_roles,
      (to_regnamespace('pool_platform_alerts') IS NOT NULL)::text AS alerts_schema,
      (SELECT count(*) FROM pg_roles WHERE rolname = 'pool_platform_alerts_sender')::text AS sender_role,
      (SELECT rolcanlogin FROM pg_roles WHERE rolname = 'pool_platform_alerts_sender')::text AS sender_can_login`);
  const out = {role: identity.role, database: identity.database, workspace: yes(identity.workspace), dataApiRoles: yes(identity.data_api_roles),
    alertsSchema: yes(identity.alerts_schema), senderRole: Number(identity.sender_role) === 1, senderCanLogin: yes(identity.sender_can_login)};
  // The Pool Alerts state rows. If the owner can no longer read them (a table handed to another role, say), the catalog is
  // not as reviewed: that is reported as a finding below, and the fingerprint (catalog tables only) still names the rest.
  let stateError = null;
  if (out.alertsSchema) {
    try {
      const [state] = await sql.query(`SELECT s.environment, (s.vapid_public_key IS NOT NULL)::text AS key_recorded, s.vapid_public_key AS vapid_public_key,
          s.sending_enabled::text AS sending_enabled, (SELECT last_event_id FROM pool_platform_alerts.cursor)::text AS cursor,
          (SELECT count(*) FROM pool_platform_alerts.devices WHERE status = 'active')::text AS devices,
          (SELECT max(id) FROM pool_platform_alerts.events)::text AS latest_event
        FROM pool_platform_alerts.settings s`);
      if (!state) throw new Error('pool_platform_alerts.settings has no row');
      Object.assign(out, {environment: state.environment ?? null, keyRecorded: yes(state.key_recorded), vapidPublicKey: state.vapid_public_key ?? null,
        sendingEnabled: yes(state.sending_enabled), cursor: text(state.cursor), activeDevices: Number(state.devices), latestEvent: text(state.latest_event)});
    } catch (error) {
      stateError = String(error?.message || error).slice(0, 160);
    }
  }
  // The fingerprint reads the catalog only. If even that fails (an object it cannot describe, a schema the owner may no
  // longer use), the failure is a finding like any other, never an unexpected error that would block a safety operation.
  let fp = {}, catalogError = null;
  try { [fp] = await sql.query(fingerprintQuery()); } catch (error) { catalogError = String(error?.message || error).slice(0, 160); }
  const values = Object.values(fp || {}).map(String);
  out.schemaValue = values.find(v => v.startsWith('schema_sha256='))?.slice('schema_sha256='.length) ?? null;
  out.fingerprint = /^[0-9a-f]{64}$/.test(out.schemaValue || '') ? out.schemaValue : null;
  out.catalog = values.find(v => v.startsWith('functions=')) ?? null;
  out.backupAclMode = values.find(v => v.startsWith('backup_acl_mode='))?.slice('backup_acl_mode='.length) ?? 'invalid';
  // The named policy checks that failed (ops/alerts/fingerprint.sql policy_checks): reported, never repaired.
  const findings = values.find(v => v.startsWith('policy_findings='));
  out.policyFindings = catalogError ? ['catalog-unreadable'] : findings === undefined ? ['policy-unreadable'] : findings.slice('policy_findings='.length).split(',').filter(Boolean);
  if (catalogError) out.catalogError = catalogError;
  if (stateError) { out.policyFindings.push('alerts-state-unreadable'); out.stateError = stateError; }
  if (!['none','complete'].includes(out.backupAclMode) || out.policyFindings.length) out.fingerprint = null;
  out.identityOk = out.role === target.database.ownerRole && out.database === target.database.database;
  return out;
}

// Why a catalog matches no reviewed state, in words: the named policy findings when there are any.
function catalogProblem(db) {
  return db.policyFindings?.length ? `roles or permissions not as reviewed: ${db.policyFindings.join(', ')} (ops/alerts/fingerprint.sql policy_checks)`
    : `the Pool Alerts catalog matches no reviewed state of this release (${db.schemaValue ?? 'unreadable'})`;
}

// The identity pin of the database (release-lib.mjs authPinFinding): which Neon Auth origin it trusts tokens of. Reads only.
export async function readAuthPin(sql) {
  // A row (or schema) the owner can no longer read is reported (a failure for whatever changes something), never an
  // unexpected error that would block a safety operation.
  try {
    const [has] = await sql.query(`SELECT (to_regclass('pool_platform_private.auth_issuer') IS NOT NULL)::text AS present`);
    if (!yes(has?.present)) return {table: false, issuer: null};
    const rows = await sql.query('SELECT issuer FROM pool_platform_private.auth_issuer');
    return {table: true, issuer: rows.length === 1 ? text(rows[0].issuer) : null};
  } catch (error) {
    return {table: true, issuer: null, error: String(error?.message || error).slice(0, 120)};
  }
}

// ------------------------------------------------------------------------------------------------------------- sender
async function http(url, {method = 'GET', token, body, fetcher = fetch} = {}) {
  const response = await fetcher(url, {method, redirect: 'error', signal: AbortSignal.timeout(150000),
    headers: {...(token ? {Authorization: `Bearer ${token}`} : {}), ...(body ? {'Content-Type': 'application/json'} : {})},
    body: body ? JSON.stringify(body) : undefined});
  const data = await response.json().catch(() => null);
  return {status: response.status, data};
}

// ------------------------------------------------------------------------------------------------------------- run
export async function run(argv, {env = process.env, fetcher = fetch, print = console.log, now = () => Date.now(), wait = sleep, git, sqlFactory = ownerSql,
  targets = TARGETS} = {}) {
  const {operation, options} = parseArgs(argv, targets);
  const target = targets[options.target];
  const secrets = [env.NEON_API_KEY, env.POOL_ALERTS_CONTROL_KEY, env.POOL_ALERTS_MONITOR_KEY];
  const evidence = {tool: 'pool-platform/alerts-sender/release.mjs', app: 'commercial', operation, target: target.environment, startedAt: new Date(now()).toISOString(), steps: [], ok: false};
  const step = (name, status, detail = {}) => { evidence.steps.push({name, status, ...detail}); print(`${status === 'ok' ? 'ok  ' : status === 'skip' ? 'skip' : status === 'warn' ? 'WARN' : 'FAIL'} ${name}${detail.note ? ` — ${detail.note}` : ''}`); };
  const fail = (name, note, detail = {}) => { step(name, 'fail', {note, ...detail}); throw Object.assign(new Error(note), {stepFailure: true}); };
  const neon = neonApi({apiKey: env.NEON_API_KEY, fetcher, wait});
  const gitRun = git || (args => execFileSync('git', args, {cwd: ROOT, encoding: 'utf8'}).trim());
  const tokens = purpose => {
    const token = deriveToken(env.POOL_ALERTS_CONTROL_KEY, {app: target.app, environment: target.environment, purpose});
    secrets.push(token);
    return token;
  };
  // The scheduled monitor's token comes from its own key (POOL_ALERTS_MONITOR_KEY), never from the control key.
  const monitorToken = () => {
    if (!env.POOL_ALERTS_MONITOR_KEY) return null;
    const token = deriveToken(env.POOL_ALERTS_MONITOR_KEY, {app: target.app, environment: target.environment, purpose: 'monitor'});
    secrets.push(token);
    return token;
  };
  let sql = null;
  try {
    if (CHANGING.includes(operation) && operation !== 'backup' && options.confirm !== confirmationFor(operation, target.environment)) {
      fail('confirmation', `this operation changes ${target.environment}: pass --confirm ${confirmationFor(operation, target.environment)}`);
    }
    if (operation === 'backup' && options.confirm !== confirmationFor('backup', target.environment) && options.confirm !== confirmationFor('stage', target.environment)) {
      fail('confirmation', `pass --confirm ${confirmationFor('backup', target.environment)}`);
    }
    if (operation === 'staging-event' && (target.environment !== 'staging' || options.confirm !== confirmationFor(operation, target.environment))) {
      fail('confirmation', `pass --confirm ${confirmationFor('staging-event', 'staging')} (staging only)`);
    }
    if (operation === 'adopt-tokens' && (target.environment !== 'staging' || options.confirm !== confirmationFor(operation, target.environment))) {
      fail('confirmation', `pass --confirm ${confirmationFor('adopt-tokens', 'staging')} (staging only)`);
    }
    if (operation === 'stage' && target.environment === 'production' && !env.POOL_ALERTS_MONITOR_KEY) {
      fail('monitor key', 'POOL_ALERTS_MONITOR_KEY is required for a production stage (the scheduled monitor\'s own token)');
    }
    if (['stage', 'activate', 'pause', 'resume', 'rollback', 'staging-event'].includes(operation) && !env.POOL_ALERTS_CONTROL_KEY) {
      fail('control key', 'POOL_ALERTS_CONTROL_KEY is required for this operation (the owner and status tokens are derived from it)');
    }

    // ---------------------------------------------------------------- identity and state (every operation)
    const {manifest, problems} = loadManifest();
    if (problems.length) fail('release manifest', 'a migration file differs from the release manifest', {problems});
    step('release manifest', 'ok', {migrations: manifest.migrations.map(m => ({id: m.id, sha256: m.sha256, fingerprintAfter: m.fingerprintAfter}))});
    const head = gitRun(['rev-parse', 'HEAD']);
    evidence.commit = head;
    const needsApproval = target.environment === 'production' && ['stage', 'activate'].includes(operation);
    if (options.approvedCommit || needsApproval) {
      if (!/^[0-9a-f]{40}$/.test(options.approvedCommit || '')) fail('approved commit', 'pass --approved-commit with the full reviewed commit SHA');
      if (options.approvedCommit !== head) fail('approved commit', `checked out ${head}, approved ${options.approvedCommit}`);
      if (gitRun(['status', '--porcelain', '--untracked-files=no'])) fail('approved commit', 'the working tree has changes');
      step('approved commit', 'ok', {commit: head});
    }

    const project = await neon.project(target.database.projectId);
    const branch = await neon.branch(target.database.projectId, target.database.branchId);
    const endpoints = await neon.endpoints(target.database.projectId, target.database.branchId);
    const databases = await neon.databases(target.database.projectId, target.database.branchId);
    const roles = await neon.roles(target.database.projectId, target.database.branchId);
    const endpoint = endpoints.find(e => e.id === target.database.endpointId);
    const neonProblems = [];
    if (project.id !== target.database.projectId || project.name !== target.database.projectName) neonProblems.push('project');
    if (branch.id !== target.database.branchId || branch.current_state !== 'ready') neonProblems.push('branch');
    if (!endpoint || endpoint.host !== target.database.host || endpoint.type !== 'read_write') neonProblems.push('endpoint');
    if (!databases.some(d => d.name === target.database.database && d.owner_name === target.database.ownerRole)) neonProblems.push('database');
    if (!roles.some(r => r.name === target.database.ownerRole)) neonProblems.push('owner role');
    if (neonProblems.length) fail('Neon identity', `Neon does not match ${target.environment}: ${neonProblems.join(', ')}`);
    const cuHours = Math.round((Number(project.compute_time_seconds ?? branch.compute_time_seconds ?? 0) / 3600) * 10) / 10;
    step('Neon identity', 'ok', {project: project.id, branch: branch.id, endpoint: endpoint.id, database: target.database.database,
      computeThisPeriodCuHours: cuHours, quotaResetAt: project.quota_reset_at ?? null});
    if (cuHours >= FREE_PLAN_CU_HOURS * 0.8) step('compute allowance', 'warn', {note: `${cuHours} of ${FREE_PLAN_CU_HOURS} CU-hours used this period`});

    const uri = await neon.connectionUri(target.database.projectId, {branchId: target.database.branchId, database: target.database.database, role: target.database.ownerRole});
    secrets.push(uri, new URL(uri).password);
    sql = await sqlFactory({uri, transport: options.sql || 'tcp', fetcher});
    let db = await readDatabase(sql, target);
    if (!db.identityOk) fail('database identity', `connected as ${db.role} to ${db.database}`);
    let plan = migrationPlan(manifest, db);
    evidence.database = {fingerprint: db.fingerprint, schema: db.schemaValue, backupAclMode: db.backupAclMode, policyFindings: db.policyFindings,
      catalog: db.catalog, migrationState: plan.state, pending: plan.pending, workspace: db.workspace,
      environmentMarker: db.environment ?? null, keyRecorded: db.keyRecorded ?? false, sendingEnabled: db.sendingEnabled ?? null,
      baselineRecorded: db.cursor !== undefined && db.cursor !== null, activeDevices: db.activeDevices ?? 0};
    if (db.environment && db.environment !== target.environment) fail('database identity', `the database is marked ${db.environment}, not ${target.environment}`);
    if (plan.state === 'unknown') {
      // An unreviewed catalog, or a role or permission the policy names, stops whatever would change the catalog or turn
      // sending on. It never blocks a safety operation that changes neither (pause, backup, rollback pause|trigger|sender):
      // those go ahead with a warning. preflight, status and verify report it as a failure and still report the rest.
      const why = catalogProblem(db);
      const detail = {schema: db.schemaValue, backupAclMode: db.backupAclMode, findings: db.policyFindings, ...(db.stateError ? {stateError: db.stateError} : {}),
        ...(db.catalogError ? {catalogError: db.catalogError} : {})};
      // rollback --level database still pauses, disables the trigger and switches the deployment off first (an incident is
      // when it is needed); its own catalog step then refuses, naming the findings.
      const safety = operation === 'pause' || operation === 'backup' || operation === 'rollback';
      if (safety) step('database identity', 'warn', {note: `${why}; ${operation}${operation === 'rollback' ? ` --level ${options.level}` : ''} goes ahead${operation === 'rollback' && options.level === 'database' ? ' with pause, trigger and sender; the catalog is not rolled back' : ': it changes no catalog'}`, ...detail});
      else if (['preflight', 'status', 'verify'].includes(operation)) step('database identity', 'fail', {note: why, ...detail});
      else fail('database identity', why, detail);
    } else step('database identity', 'ok', {role: db.role, database: db.database, migrationState: plan.state, pending: plan.pending, environmentMarker: db.environment ?? null});
    // The Commissioner Workspace (PR #24) decides who belongs to a pool: Pool Alerts is released after it, never instead.
    if (!db.workspace || !db.dataApiRoles) {
      const note = !db.workspace ? 'the Commissioner Workspace release (PR #24) is not live on this database: release it first, through its own approval and deploy lock'
        : 'the Data API roles anonymous and authenticated are missing';
      if (['stage', 'upgrade', 'activate', 'staging-event'].includes(operation)) fail('prerequisite', note);
      step('prerequisite', 'warn', {note: `${note} (stage refuses until then)`});
    } else step('prerequisite', 'ok', {note: 'Commissioner Workspace installed; Data API roles present'});

    // The identity pin: a branch copies its parent's pool_platform_private.auth_issuer, so a NEW QA branch trusts its parent's
    // Neon Auth until the row is corrected (every signed-in call then answers auth_required, although sign-in works). Read-only,
    // never written here. It stops what changes something (stage, activate, staging-event), fails preflight and verify, and only
    // warns for everything else: a safety operation (pause, rollback) is never blocked by it.
    const branchAuth = await neon.authIntegration(target.database.projectId, target.database.branchId).then(
      record => {
        const baseUrl = record ? branchAuthBaseUrl(record) : null;
        return !record ? {state: 'absent'} : baseUrl ? {state: 'read', baseUrl} : {state: 'unreadable', error: 'the answer names no base_url'};
      },
      error => ({state: 'unreadable', error: String(error.message).slice(0, 120)}));
    const pinFinding = authPinFinding({targetAuthUrl: target.env.NEON_AUTH_URL, branch: branchAuth, pin: await readAuthPin(sql)});
    evidence.authIssuer = {status: pinFinding.status, ...pinFinding.detail};
    // resume turns group sending on as activate does, so a wrong or unreadable pin stops it too (independent review).
    const pinStatus = pinFinding.status === 'fail' && !['preflight', 'verify', 'stage', 'upgrade', 'activate', 'resume', 'staging-event'].includes(operation) ? 'warn' : pinFinding.status;
    if (pinStatus === 'fail' && ['stage', 'upgrade', 'activate', 'resume', 'staging-event'].includes(operation)) fail('auth issuer', pinFinding.note, pinFinding.detail);
    step('auth issuer', pinStatus, {note: pinFinding.note, ...pinFinding.detail});

    const fn = await neon.fn(target.sender.projectId, target.sender.branchId, target.sender.slug);
    if (fn && fn.invocation_url && fn.invocation_url.replace(/\/$/, '') !== target.sender.url) fail('sender identity', `the function answers at ${fn.invocation_url}`);
    const triggers = await neon.triggers(target.sender.projectId, target.sender.branchId);
    const trigger = triggers.find(t => t.name === target.trigger.name && !t.inherited) ?? null;
    evidence.sender = {deployed: !!fn, deployment: fn?.current_deployment ? {id: fn.current_deployment.id, status: fn.current_deployment.status,
      createdAt: fn.current_deployment.created_at, variables: fn.current_deployment.environment} : null,
      trigger: trigger ? {cron: trigger.schedule?.cron, path: trigger.function_path, enabled: trigger.enabled, nextRunAt: trigger.next_run_at} : null};
    let health = null;
    if (fn) {
      // A sender that cannot be reached is reported; it never stops what does not need it (rollback trigger and sender
      // levels turn it off through Neon's API, pause and rollback pause say they could not reach it).
      health = await http(`${target.sender.url}/v1/health`, {fetcher}).catch(error => ({status: 0, data: null, error: String(error?.message || error).slice(0, 120)}));
      evidence.sender.health = health.data;
    }
    step('sender', health && health.status !== 200 ? 'warn' : 'ok', {deployed: !!fn, version: health?.data?.version ?? null, environment: health?.data?.environment ?? null,
      trigger: trigger ? `${trigger.schedule?.cron} ${trigger.function_path} ${trigger.enabled ? 'enabled' : 'disabled'}` : 'none',
      ...(health && health.status !== 200 ? {note: `the sender did not answer its health check (${health.status || health.error})`} : {})});
    if (health && health.status === 200 && health.data?.environment !== target.environment) fail('sender identity', `the sender reports ${health.data?.environment}`);

    if (operation === 'preflight' || operation === 'status' || operation === 'verify') {
      const branches = await neon.branches(target.database.projectId);
      evidence.branches = {count: branches.length, limit: FREE_PLAN_BRANCHES};
      if (target.backup === 'required' && branches.length >= FREE_PLAN_BRANCHES) step('branch headroom', 'warn', {note: `${branches.length} of ${FREE_PLAN_BRANCHES} branches: a backup needs one more`});
      else step('branch headroom', 'ok', {branches: branches.length});
    }

    // ---------------------------------------------------------------- operations
    if (operation === 'backup' || operation === 'stage') {
      if (target.backup === 'required') evidence.backup = await ensureBackup({neon, target, head, now, wait, step, fail});
      else step('backup', 'skip', {note: `staging: the parent branch keeps the state before this release (${target.backup})`});
    }

    // Migrations, each verified by fingerprint inside its own transaction (it commits only as the reviewed catalog, in the
    // reviewed backup ACL mode) and again after it committed, before the next one. Shared by stage and upgrade.
    async function applyPending() {
      for (const id of plan.pending) {
        const migration = manifest.migrations.find(m => m.id === id);
        const body = readFileSync(new URL(migration.file, ROOT), 'utf8');
        if (sha256Hex(body) !== migration.sha256) fail(`migration ${id}`, 'file changed since the manifest was checked');
        // With complete backup coverage (the owner's reviewed backup role update), the migration's new relations get
        // exactly the reviewed SELECT inside the migration's own transaction (release-lib.mjs BACKUP_GRANT_TRANSITIONS);
        // never an arbitrary object, and an invalid ACL is never repaired.
        let additionalSql = '';
        if (db.backupAclMode === 'complete') {
          const grants = BACKUP_GRANT_TRANSITIONS[id];
          if (!grants) fail('backup ACL compatibility', `no reviewed backup grant transition for migration ${id}`);
          additionalSql = grants.join('\n');
        }
        const expectedMode = db.backupAclMode;
        await guardedScript({sql, body, expected: migration.fingerprintAfter, name: `migration ${id}`, target, fail,
          before: db.fingerprint, beforeMode: db.backupAclMode, expectedMode, additionalSql});
        db = await readDatabase(sql, target);
        if (db.fingerprint !== migration.fingerprintAfter || db.backupAclMode !== expectedMode) fail(`migration ${id}`, 'the catalog after the migration is not the reviewed one', {fingerprint: db.fingerprint, expected: migration.fingerprintAfter});
        step(`migration ${id}`, 'ok', {fingerprint: db.fingerprint, backupAclMode: db.backupAclMode});
      }
      if (!plan.pending.length) step('migrations', 'skip', {note: `already at ${plan.state}`, fingerprint: db.fingerprint, backupAclMode: db.backupAclMode});
      plan = migrationPlan(manifest, db);
    }

    if (operation === 'upgrade') {
      // Staging only (parseArgs): a sender that stage already set up, keyed to the owner's tokens. Nothing here derives or
      // replaces a credential, so it works without the control key and leaves the owner's Maintenance Center connected.
      if (!fn?.current_deployment) fail('sender', 'the staging sender is not deployed: run stage first');
      const variablesBefore = [...(fn.current_deployment.environment || [])].sort();
      for (const name of ['OWNER_TOKEN_SHA256', 'STATUS_TOKEN_SHA256', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'POOL_ALERTS_DATABASE_URL', 'POOL_ALERTS_VERSION']) {
        if (!variablesBefore.includes(name)) fail('sender', `the deployed sender has no ${name}: run stage (or adopt-tokens) first`);
      }
      if (!(health?.status === 200 && health.data?.ownerTokenConfigured && health.data?.statusTokenConfigured)) fail('sender', 'the sender does not report its owner and status tokens: run stage or adopt-tokens first');
      if (!db.environment || !db.keyRecorded) fail('environment and key', 'the database has no environment or VAPID key yet: run stage first');
      const sendingBefore = db.sendingEnabled, monitorBefore = !!health.data.monitorTokenConfigured;
      const bundlePath = options.bundle || new URL('./dist/alerts.zip', import.meta.url).pathname;
      if (!existsSync(bundlePath)) fail('bundle', `no bundle at ${bundlePath}: run npm run bundle`);
      const zip = readFileSync(bundlePath), zipSha = sha256Hex(zip);
      if (options.bundleSha256 !== zipSha) fail('bundle', `bundle sha256 ${zipSha}, approved ${options.bundleSha256}`);
      step('bundle', 'ok', {bundleSha256: zipSha});
      await applyPending();
      const deployed = await neon.deploy(target.sender.projectId, target.sender.branchId, target.sender.slug, {zip, environment: {POOL_ALERTS_VERSION: head}});
      const deploymentId = deployed?.deployment?.id ?? deployed?.id ?? null;
      step('deployment', 'ok', {bundleSha256: zipSha, deploymentId, sent: ['POOL_ALERTS_VERSION'], kept: 'every other variable (Neon merges variables)'});
      await waitFor('deployment complete', async () => {
        const current = (await neon.fn(target.sender.projectId, target.sender.branchId, target.sender.slug))?.current_deployment;
        return current && (deploymentId === null || current.id === deploymentId) && current.status === 'completed' ? current : null;
      }, {wait, step, fail, timeoutMs: 300000});
      const after = await neon.fn(target.sender.projectId, target.sender.branchId, target.sender.slug);
      if (after?.invocation_url && after.invocation_url.replace(/\/$/, '') !== target.sender.url) fail('sender identity', `the function answers at ${after.invocation_url}, not ${target.sender.url}`);
      const variablesAfter = [...(after?.current_deployment?.environment || [])].sort();
      if (JSON.stringify(variablesAfter) !== JSON.stringify(variablesBefore)) fail('variables', 'the deployment\'s variables changed', {before: variablesBefore, after: variablesAfter});
      step('variables', 'ok', {note: `${variablesAfter.length} variables, the same names as before (values are never readable)`});
      const ready = await waitFor('sender reports this release', async () => {
        const h = await http(`${target.sender.url}/v1/health`, {fetcher}).catch(() => null);
        return h?.status === 200 && h.data?.version === head && h.data?.environment === target.environment && h.data?.ownerTokenConfigured
          && h.data?.statusTokenConfigured && !!h.data?.monitorTokenConfigured === monitorBefore ? h.data : null;
      }, {wait, step, fail, timeoutMs: 300000, consecutive: 4});
      evidence.sender.health = ready;
      if (env.POOL_ALERTS_CONTROL_KEY) {
        const statusToken = tokens('status'), ownerToken = tokens('owner');
        await waitFor('sender accepts the status and owner tokens', async () => {
          const st = await http(`${target.sender.url}/v1/status`, {token: statusToken, fetcher}).catch(() => null);
          const o = await http(`${target.sender.url}/v1/owner/status`, {token: ownerToken, fetcher}).catch(() => null);
          return st?.status === 200 && o?.status === 200 && o.data?.version === head ? true : null;
        }, {wait, step, fail, timeoutMs: 180000, consecutive: 2});
      } else step('owner token', 'skip', {note: 'no control key here (by design): the owner\'s Maintenance Center shows this target connected'});
      db = await readDatabase(sql, target);
      if (db.sendingEnabled !== sendingBefore) fail('group sending', 'group sending changed during the upgrade');
      step('group sending', 'ok', {groupSending: db.sendingEnabled ? 'ON (unchanged)' : 'off (unchanged)'});
      const triggersAfter = await neon.triggers(target.sender.projectId, target.sender.branchId);
      const triggerAfter = triggersAfter.find(t => t.name === target.trigger.name && !t.inherited) ?? null;
      if (!!triggerAfter !== !!trigger || (trigger && (triggerAfter.enabled !== trigger.enabled || triggerAfter.schedule?.cron !== trigger.schedule?.cron))) fail('trigger', 'the schedule changed during the upgrade');
      step('trigger', 'ok', {note: trigger ? `${trigger.schedule?.cron} ${trigger.enabled ? 'enabled' : 'disabled'} (unchanged)` : 'none (unchanged)'});
    }

    if (operation === 'stage') {
      await applyPending();

      // The VAPID pair: kept when both the deployed function and the database already have it (Neon never returns a
      // variable's value, and deployments merge variables), otherwise a new pair for both.
      const keepVapid = !!fn?.current_deployment?.environment?.includes('VAPID_PUBLIC_KEY') && db.keyRecorded;
      const vapid = keepVapid ? null : generateVapidKeys();
      if (vapid) secrets.push(vapid.privateKey);
      if (!db.environment || vapid) {
        await sql.query(`UPDATE pool_platform_alerts.settings SET environment = $1, vapid_public_key = coalesce($2, vapid_public_key),
            updated_at = clock_timestamp(), updated_by = 'release.mjs'`, [target.environment, vapid ? vapid.publicKey : null]);
        step('environment and key', 'ok', {environment: target.environment, vapid: vapid ? 'new pair recorded' : 'kept'});
      } else step('environment and key', 'skip', {note: `already ${db.environment}, VAPID key kept`});

      // Credentials: derived tokens (digests only to the sender) and a new sender database password generated by Neon.
      const owner = tokens('owner'), status = tokens('status'), monitor = monitorToken();
      if (!monitor) step('monitor token', 'warn', {note: 'POOL_ALERTS_MONITOR_KEY not set: the scheduled monitor cannot read this sender'});
      if (!db.senderCanLogin) await sql.query(`ALTER ROLE ${target.database.senderRole} LOGIN`);
      const {password, how} = await senderPassword({neon, sql, target, secrets});
      secrets.push(password);
      step('sender credentials', 'ok', {note: `new database password ${how}; owner and status tokens derived from the control key`});

      // The exact reviewed bundle, then a deployment whose environment is exactly this target's configuration.
      const bundlePath = options.bundle || new URL('./dist/alerts.zip', import.meta.url).pathname;
      if (!existsSync(bundlePath)) fail('bundle', `no bundle at ${bundlePath}: run npm run bundle`);
      const zip = readFileSync(bundlePath), zipSha = sha256Hex(zip);
      if (options.bundleSha256 && options.bundleSha256 !== zipSha) fail('bundle', `bundle sha256 ${zipSha}, approved ${options.bundleSha256}`);
      if (target.environment === 'production' && !options.bundleSha256) fail('bundle', 'pass --bundle-sha256 with the reviewed bundle digest');
      const environment = {...target.env, POOL_ALERTS_ENV: target.environment,
        POOL_ALERTS_DATABASE_URL: `postgresql://${target.database.senderRole}:${password}@${target.database.host}/${target.database.database}?sslmode=${target.database.sslmode ?? 'require'}`,
        OWNER_TOKEN_SHA256: sha256Hex(owner), STATUS_TOKEN_SHA256: sha256Hex(status), POOL_ALERTS_SENDING: 'enabled', POOL_ALERTS_VERSION: head,
        ...(monitor ? {MONITOR_TOKEN_SHA256: sha256Hex(monitor)} : {}),
        ...(vapid ? {VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey} : {}),
        ...(target.sender.sameProjectAsDatabase ? {DATABASE_URL: 'unused', DATABASE_URL_UNPOOLED: 'unused'} : {})};
      const deployed = await neon.deploy(target.sender.projectId, target.sender.branchId, target.sender.slug, {zip, environment});
      const deploymentId = deployed?.deployment?.id ?? deployed?.id ?? null;
      step('deployment', 'ok', {bundleSha256: zipSha, deploymentId, vapid: keepVapid ? 'kept' : 'new pair', variables: Object.keys(environment).sort()});
      await waitFor('deployment complete', async () => {
        const current = (await neon.fn(target.sender.projectId, target.sender.branchId, target.sender.slug))?.current_deployment;
        return current && (deploymentId === null || current.id === deploymentId) && current.status === 'completed' ? current : null;
      }, {wait, step, fail, timeoutMs: 300000});
      const deployedFn = await neon.fn(target.sender.projectId, target.sender.branchId, target.sender.slug);
      if (deployedFn?.invocation_url && deployedFn.invocation_url.replace(/\/$/, '') !== target.sender.url) fail('sender identity', `the function answers at ${deployedFn.invocation_url}, not ${target.sender.url}`);
      // Old and new instances overlap for about a minute after a deployment: each probe must answer four times in a row.
      const ready = await waitFor('sender reports this release', async () => {
        const h = await http(`${target.sender.url}/v1/health`, {fetcher}).catch(() => null);
        return h?.status === 200 && h.data?.version === head && h.data?.environment === target.environment && h.data?.ownerTokenConfigured ? h.data : null;
      }, {wait, step, fail, timeoutMs: 300000, consecutive: 4});
      evidence.sender.health = ready;
      const statusAnswer = await waitFor(`sender reaches its database as ${target.database.senderRole}`, async () => {
        const s = await http(`${target.sender.url}/v1/status`, {token: status, fetcher}).catch(() => null);
        return s?.status === 200 && s.data?.environment === target.environment && s.data?.version === head ? s.data : null;
      }, {wait, step, fail, timeoutMs: 180000, consecutive: 4});
      await waitFor('sender accepts the owner token', async () => {
        const o = await http(`${target.sender.url}/v1/owner/status`, {token: owner, fetcher}).catch(() => null);
        return o?.status === 200 && o.data?.version === head ? true : null;
      }, {wait, step, fail, timeoutMs: 180000, consecutive: 4});
      if (monitor) {
        await waitFor('sender accepts the monitor token (status and dispatch only)', async () => {
          const m = await http(`${target.sender.url}/v1/status`, {token: monitor, fetcher}).catch(() => null);
          // A read-only owner route: the monitor token must be refused there (it never reaches an owner control).
          const refused = await http(`${target.sender.url}/v1/owner/status`, {token: monitor, fetcher}).catch(() => null);
          return m?.status === 200 && refused?.status === 401 ? true : null;
        }, {wait, step, fail, timeoutMs: 180000, consecutive: 2});
      }
      const baseline = await http(`${target.sender.url}/v1/dispatch`, {method: 'POST', token: owner, body: {}, fetcher});
      if (baseline.status !== 200) fail('baseline cycle', `dispatch answered ${baseline.status}`);
      db = await readDatabase(sql, target);
      if (db.cursor === null) fail('baseline cycle', 'no baseline was recorded');
      step('baseline cycle', 'ok', {outcome: baseline.data?.outcome, sent: baseline.data?.sent ?? 0, groupSending: db.sendingEnabled ? 'ON (was already on)' : 'off'});
      if (!db.sendingEnabled && (baseline.data?.sent ?? 0) > 0) fail('baseline cycle', 'something was sent while group sending is off');
      await ensureTrigger({neon, target, step});
      evidence.statusAfter = {sendingConfigured: statusAnswer.sendingConfigured, sendingEnabled: statusAnswer.sendingEnabled};
      step('app setting', 'warn', {note: `Netlify (Functions scope) POOL_PLATFORM_ALERTS_SENDER_URL=${target.sender.url}: set it and publish the app only through the Workspace release's procedure and deploy lock (this tool never deploys the site)`});
    }

    if (operation === 'verify' || operation === 'status') {
      const status = env.POOL_ALERTS_CONTROL_KEY ? await http(`${target.sender.url}/v1/status`, {token: tokens('status'), fetcher}) : null;
      if (status && status.status !== 200) step('sender status', 'fail', {note: `status answered ${status.status}`});
      else if (status) {
        const s = status.data;
        evidence.status = {sendingConfigured: s.sendingConfigured, sendingEnabled: s.sendingEnabled, keyRecorded: s.keyRecorded, devices: s.devices,
          lastOkRunAt: s.lastOkRunAt, lastCronRunAt: s.lastCronRunAt, eventsWaiting: s.eventsWaiting, latency7d: s.latency7d, tests7d: s.tests7d, problems7d: s.problems7d};
        const cronLate = trigger?.enabled && s.lastCronRunAt && now() - Date.parse(s.lastCronRunAt) > 3 * 3600000;
        step('sender status', cronLate ? 'warn' : 'ok', {note: `group sending ${s.sendingEnabled ? 'ON' : 'off'}; last scheduled run ${s.lastCronRunAt ?? 'none'}${cronLate ? ' (late)' : ''}`});
      } else step('sender status', 'skip', {note: 'POOL_ALERTS_CONTROL_KEY not set'});
      const monitor = monitorToken();
      if (monitor) {
        const m = await http(`${target.sender.url}/v1/status`, {token: monitor, fetcher}).catch(() => null);
        step('monitor token', m?.status === 200 ? 'ok' : 'warn', {note: m?.status === 200 ? 'the scheduled monitor can read this sender' : `the sender refused the monitor token (${m?.status ?? 'no answer'})`});
      } else step('monitor token', 'skip', {note: 'POOL_ALERTS_MONITOR_KEY not set'});
      if (trigger) step('trigger', trigger.enabled ? 'ok' : 'warn', {cron: trigger.schedule?.cron, nextRunAt: trigger.next_run_at ?? nextCronRun(trigger.schedule?.cron, now())});
      const expected = manifest.migrations.at(-1).fingerprintAfter;
      if (db.fingerprint !== expected) step('catalog', operation === 'verify' ? 'fail' : 'warn', {note: `at ${plan.state}, release is ${manifest.migrations.at(-1).id}`});
      else step('catalog', 'ok', {fingerprint: db.fingerprint});
      if (operation === 'verify') await verifyApps({target, head, fetcher, step});
    }

    if (operation === 'pause' || operation === 'resume' || operation === 'activate') {
      const owner = tokens('owner');
      // resume turns group sending on exactly as activate does, so it needs the same evidence: otherwise a resume after
      // stage (sending off, no phone accepted) would be an activation without any (independent review, 2026-11-29).
      if (operation === 'activate' || operation === 'resume') {
        // The owner's device checks (Maintenance Center → Pool Alerts → Phone acceptance, or its command-line runner): per
        // platform, a passed check the phone received and opened over that platform's own push service (release-lib.mjs
        // deviceEvidence). A member's own test alerts (tests7d) are reported beside it but no longer suffice: they do not
        // say which platform received them. Which phones they were is also the owner's statement for production.
        const c = await http(`${target.sender.url}/v1/owner/checks`, {token: owner, fetcher});
        if (c.status !== 200) fail('device acceptance', `checks answered ${c.status} (the sender needs the 20261129 device-check release)`);
        const s = await http(`${target.sender.url}/v1/status`, {token: tokens('status'), fetcher});
        const found = deviceEvidence(c.data?.checks, {environment: target.environment, attestation: options.deviceAttestation, now: now()});
        evidence.deviceAcceptance = {android: found.android, ios: found.ios, attestation: options.deviceAttestation ?? null, tests7d: s.data?.tests7d ?? null,
          checks: (c.data?.checks || []).map(k => ({id: k.id, code: k.code, platform: k.platform, pushService: k.pushService, scenario: k.scenario, state: k.state,
            received: !!k.received_at, opened: !!k.opened_at, repeat: k.received_repeat ?? null, verdict: k.owner_result ?? null}))};
        if (!found.ok && !options.acceptWithoutDeviceEvidence) fail('device acceptance', 'needs, in the last 48 hours, one Android phone (Google push) and one iPhone (Apple push) that each passed a device check of every scenario (test, release, repeat, correction), received and opened, all four within one acceptance run (60 minutes), from a Maintenance Center acceptance run, and, for production, --device-attestation naming the phones');
        step('device acceptance', found.ok ? 'ok' : 'warn', found.ok ? {note: `Android ${found.android.map(p => `${p.code} (checks ${p.checks.join(', ')})`).join('; ')}; iPhone ${found.ios.map(p => `${p.code} (checks ${p.checks.join(', ')})`).join('; ')}`}
          : {note: `accepted without full device evidence: ${options.acceptWithoutDeviceEvidence}`});
      }
      const path = operation === 'pause' ? '/v1/owner/pause' : '/v1/owner/resume';
      const answer = await http(`${target.sender.url}${path}`, {method: 'POST', token: owner, body: {note: `${operation} by release workflow ${head.slice(0, 12)}`}, fetcher});
      if (answer.status !== 200) fail(operation, `the sender answered ${answer.status}`);
      step(operation, 'ok', {groupSending: answer.data?.sendingEnabled ? 'ON' : 'off'});
    }

    if (operation === 'staging-event') {
      if (db.environment !== 'staging') fail('staging-event', 'the database is not marked staging');
      // A draft week of the QA data opens for picks (when none is left, a clearly marked synthetic draft week is added to
      // the newest active season first); the capture trigger records it and the sender is asked to deliver at once (to the
      // enrolled QA phones only, and only while group sending is on).
      let [draft] = await sql.query(`SELECT w.id::text AS id FROM public.pool_platform_weeks w WHERE w.status = 'draft' ORDER BY w.week LIMIT 1`);
      if (!draft) {
        [draft] = await sql.query(`WITH s AS (SELECT id FROM public.pool_platform_seasons WHERE status IN ('setup', 'active') ORDER BY created_at DESC LIMIT 1),
            n AS (SELECT s.id AS season_id, coalesce((SELECT max(w.week) FROM public.pool_platform_weeks w WHERE w.season_id = s.id), 0) + 1 AS week FROM s)
          INSERT INTO public.pool_platform_weeks (season_id, week, status, deadline_at, config)
          SELECT season_id, week, 'draft', clock_timestamp() + interval '7 days', '{"stagingSynthetic": true}'::jsonb FROM n WHERE week <= 25
          RETURNING id::text AS id`);
        if (draft) step('synthetic week', 'ok', {note: 'no draft week was left: a marked synthetic draft week was added'});
      }
      if (!draft) fail('staging-event', 'no draft week and no season with room for one in the staging data');
      const [row] = await sql.query(`UPDATE public.pool_platform_weeks SET status = 'open' WHERE id = $1::uuid AND status = 'draft'
          RETURNING id::text AS id, week::text AS week`, [draft.id]);
      if (!row) fail('staging-event', 'the draft week could not be opened');
      const [event] = await sql.query(`SELECT id::text AS id, kind FROM pool_platform_alerts.events WHERE week_id = $1::uuid ORDER BY id DESC LIMIT 1`, [row.id]);
      step('synthetic event', event ? 'ok' : 'fail', {note: event ? `week ${row.week} opened; captured as event ${event.id} (${event.kind})` : `week ${row.week} opened but no event was captured`});
      const dispatched = await http(`${target.sender.url}/v1/dispatch`, {method: 'POST', token: tokens('owner'), body: {}, fetcher});
      step('dispatch', dispatched.status === 200 ? 'ok' : 'fail', {note: dispatched.status === 200 ? `${dispatched.data?.outcome}: ${dispatched.data?.sent ?? 0} sent, ${dispatched.data?.retrying ?? 0} retrying, ${dispatched.data?.failed ?? 0} failed${dispatched.data?.paused ? ' (group sending paused)' : ''}` : `dispatch answered ${dispatched.status}`});
    }

    // Staging only: the sender learns the digests of the owner's own tokens (shown by the Maintenance Center when a sender
    // was keyed with another control key). Digests are not secrets; nothing else changes (Neon merges variables).
    if (operation === 'adopt-tokens') {
      if (!fn) fail('adopt-tokens', 'the staging sender is not deployed: run stage first');
      const deployed = await neon.deploy(target.sender.projectId, target.sender.branchId, target.sender.slug,
        {environment: {OWNER_TOKEN_SHA256: options.ownerSha256, STATUS_TOKEN_SHA256: options.statusSha256,
          ...(options.monitorSha256 ? {MONITOR_TOKEN_SHA256: options.monitorSha256} : {})}});
      const deploymentId = deployed?.deployment?.id ?? deployed?.id ?? null;
      step('token digests', 'ok', {note: 'config-only deployment with the owner\'s token digests', deploymentId});
      await waitFor('deployment complete', async () => {
        const current = (await neon.fn(target.sender.projectId, target.sender.branchId, target.sender.slug))?.current_deployment;
        return current && (deploymentId === null || current.id === deploymentId) && current.status === 'completed' ? current : null;
      }, {wait, step, fail, timeoutMs: 300000});
      await waitFor('sender answers after the change', async () => {
        const h = await http(`${target.sender.url}/v1/health`, {fetcher}).catch(() => null);
        return h?.status === 200 && h.data?.environment === target.environment && h.data?.ownerTokenConfigured && h.data?.statusTokenConfigured
          && (!options.monitorSha256 || h.data?.monitorTokenConfigured) ? true : null;
      }, {wait, step, fail, timeoutMs: 180000, consecutive: 4});
      step('next', 'ok', {note: 'open the Maintenance Center operations page for this staging target: it connects with your control key'});
    }

    if (operation === 'rollback') {
      const owner = tokens('owner');
      const pause = await http(`${target.sender.url}/v1/owner/pause`, {method: 'POST', token: owner, body: {note: 'rollback'}, fetcher}).catch(() => null);
      step('pause', pause?.status === 200 ? 'ok' : 'warn', {note: pause?.status === 200 ? 'group sending off' : 'the sender could not be reached to pause'});
      if (['trigger', 'sender', 'database'].includes(options.level) && trigger) {
        await neon.updateTrigger(target.sender.projectId, target.sender.branchId, trigger.trigger_id, {type: 'schedule', enabled: false});
        step('trigger', 'ok', {note: 'scheduled trigger disabled'});
      }
      if (['sender', 'database'].includes(options.level) && fn) {
        await neon.deploy(target.sender.projectId, target.sender.branchId, target.sender.slug, {environment: {POOL_ALERTS_SENDING: ''}});
        step('sender', 'ok', {note: 'deployment switch off (config-only redeploy; within about a minute)'});
      }
      if (options.level === 'database') {
        if (target.backup === 'required') {
          const backups = (await neon.branches(target.database.projectId)).filter(b => b.name.startsWith(`${target.backupPrefix}-`) && now() - Date.parse(b.created_at) < 7 * 86400000);
          if (!backups.length) fail('database rollback', 'no backup branch of this database in the last 7 days: run backup first');
        }
        for (const migration of [...manifest.migrations].reverse()) {
          db = await readDatabase(sql, target);
          plan = migrationPlan(manifest, db);
          if (plan.state === 'unknown') fail('database identity', `during the rollback: ${catalogProblem(db)}`, {schema: db.schemaValue, findings: db.policyFindings});
          const applied = plan.state !== 'none' && manifest.migrations.findIndex(m => m.id === plan.state) >= manifest.migrations.findIndex(m => m.id === migration.id);
          if (!applied) { step(`rollback ${migration.id}`, 'skip', {note: 'not applied'}); continue; }
          const index = manifest.migrations.findIndex(m => m.id === migration.id);
          const expected = index === 0 ? manifest.fingerprintBefore : manifest.migrations[index - 1].fingerprintAfter;
          const body = readFileSync(new URL(migration.rollback, ROOT), 'utf8');
          if (sha256Hex(body) !== migration.rollbackSha256) fail(`rollback ${migration.id}`, 'file changed since the manifest was checked');
          const expectedMode = index === 0 ? 'none' : db.backupAclMode;
          await guardedScript({sql, body, expected, name: `rollback ${migration.id}`, target, fail,
            before: db.fingerprint, beforeMode: db.backupAclMode, expectedMode});
          db = await readDatabase(sql, target);
          if (db.fingerprint !== expected || db.backupAclMode !== expectedMode) fail(`rollback ${migration.id}`, 'the catalog after the rollback is not the reviewed one');
          step(`rollback ${migration.id}`, 'ok', {fingerprint: db.fingerprint});
        }
      }
    }
    evidence.ok = !evidence.steps.some(s => s.status === 'fail');
  } catch (error) {
    if (!error.stepFailure) evidence.steps.push({name: 'unexpected error', status: 'fail', note: String(error?.message || error).slice(0, 300)});
    evidence.ok = false;
  } finally {
    await sql?.close().catch(() => {});
    evidence.finishedAt = new Date(now()).toISOString();
    const clean = scrub(evidence, secrets);
    const dir = options.evidence || join(tmpdir(), 'pool-alerts-release-evidence');
    mkdirSync(dir, {recursive: true});
    const file = join(dir, `commercial-${target.environment}-${operation}-${clean.startedAt.replace(/[:.]/g, '-')}.json`);
    writeFileSync(file, `${JSON.stringify(clean, null, 2)}\n`);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary(clean));
    print(`${clean.ok ? 'RESULT ok' : 'RESULT FAILED'} · ${operation} ${target.environment} · evidence ${file}`);
    evidence.file = file;
  }
  return evidence;
}

// The sender's new database password. Neon generates it (reset_password), so it never has to travel in SQL text. Neon
// refuses that for a role that has never had a password (the migration creates the role without one: "cannot update
// password for role without password"); such a role first gets a random password with ALTER ROLE (Neon accepts only
// plaintext there), which the reset then replaces at once. If Neon does not list the role at all (404), or still refuses,
// the random password set with ALTER ROLE is the one used.
const NEEDS_FIRST_PASSWORD = Symbol('needs a first password');
export async function senderPassword({neon, sql, target, secrets}) {
  const role = target.database.senderRole;
  const reset = () => neon.resetRolePassword(target.database.projectId, target.database.branchId, role).catch(error => {
    if (error.status === 404) return null;
    if (error.status === 422 && /without password/i.test(error.message)) return NEEDS_FIRST_PASSWORD;
    throw error;
  });
  let password = await reset();
  if (typeof password === 'string' && password) return {password, how: 'generated by Neon (reset_password)'};
  const first = randomPassword();
  secrets.push(first);
  await sql.query(`ALTER ROLE ${role} PASSWORD '${first}'`);
  if (password === NEEDS_FIRST_PASSWORD) {
    password = await reset();
    if (typeof password === 'string' && password) return {password, how: 'generated by Neon (reset_password), after a first random password for a role that had none'};
    return {password: first, how: 'set with ALTER ROLE (Neon did not reset it)'};
  }
  return {password: first, how: 'set with ALTER ROLE (Neon does not list the role)'};
}

// Runs a migration or rollback file with the fingerprint guard before its COMMIT (release-lib.mjs withGuard). When it does
// not commit (the guard, the file's own preconditions or any error), the step fails with what the database still shows.
async function guardedScript({sql, body, expected, name, target, fail, before, beforeMode, expectedMode, additionalSql = ''}) {
  try {
    // Keep the original migration bytes/hash as reviewed. The wrapper verifies the prior
    // state inside the same transaction, then verifies the resulting fingerprint AND ACL mode.
    const begin = /(^|\n)BEGIN;\r?\n/.exec(body);
    if (!begin) throw new Error('A guarded script must begin with a top-level BEGIN');
    const at = begin.index + begin[0].length;
    const prepared = body.slice(0, at) + fingerprintGuard(before, fingerprintQuery(), beforeMode, 'before') + '\n' + body.slice(at);
    const guard = (additionalSql ? additionalSql + '\n' : '') + fingerprintGuard(expected, fingerprintQuery(), expectedMode);
    await sql.script(withGuard(prepared, guard));
  } catch (error) {
    const kept = await readDatabase(sql, target).catch(() => null);
    fail(name, `not committed: ${String(error?.message || error).slice(0, 240)}`, {fingerprint: kept?.fingerprint ?? null, expected});
  }
}

// Polls until the probe answers. With consecutive > 1 it must answer that many times in a row: after a deployment Neon
// serves old and new instances side by side for up to about a minute, and one good answer may come from a new one.
async function waitFor(name, probe, {wait, step, fail, timeoutMs, intervalMs = 5000, consecutive = 1}) {
  const deadline = Date.now() + timeoutMs;
  let streak = 0, value = null;
  for (;;) {
    const answer = await probe();
    streak = answer ? streak + 1 : 0;
    if (answer) value = answer;
    if (streak >= consecutive) { step(name, 'ok'); return value; }
    if (Date.now() > deadline) fail(name, `not reached within ${Math.round(timeoutMs / 1000)} s`);
    await wait(answer ? Math.min(intervalMs, 3000) : intervalMs);
  }
}

async function ensureBackup({neon, target, head, now, wait, step, fail}) {
  const day = new Date(now()).toISOString().slice(0, 10).replace(/-/g, '');
  const name = `${target.backupPrefix}-${day}-${head.slice(0, 7)}`;
  const branches = await neon.branches(target.database.projectId);
  let backup = branches.find(b => b.name === name);
  if (backup) {
    if (backup.parent_id !== target.database.branchId) fail('backup', `${name} exists but was branched from ${backup.parent_id}`);
    step('backup', 'skip', {note: `reusing ${name}`, branch: backup.id});
  } else {
    if (branches.length >= FREE_PLAN_BRANCHES) fail('backup', `the project already has ${branches.length} branches (Free plan limit ${FREE_PLAN_BRANCHES}): delete an old backup branch first`);
    const created = await neon.createBranch(target.database.projectId, {branch: {parent_id: target.database.branchId, name}});
    backup = created.branch;
    step('backup', 'ok', {note: `created ${name} (no compute)`, branch: backup.id});
  }
  const ready = await waitFor('backup ready', async () => {
    const b = await neon.branch(target.database.projectId, backup.id);
    return b.current_state === 'ready' ? b : null;
  }, {wait, step, fail, timeoutMs: 300000, intervalMs: 3000});
  return {branchId: ready.id, name: ready.name, parentId: ready.parent_id, parentLsn: ready.parent_lsn ?? null, parentTimestamp: ready.parent_timestamp ?? null, createdAt: ready.created_at};
}

async function ensureTrigger({neon, target, step}) {
  const triggers = await neon.triggers(target.sender.projectId, target.sender.branchId);
  const named = triggers.filter(t => t.name === target.trigger.name && !t.inherited);
  const want = {type: 'schedule', function_slug: target.sender.slug, function_path: target.trigger.path, schedule: {cron: target.cron}, enabled: true};
  if (named.length > 1) throw new Error(`${named.length} triggers named ${target.trigger.name}: remove the extra ones in the Neon Console`);
  const existing = named[0];
  if (!existing) {
    await neon.createTrigger(target.sender.projectId, target.sender.branchId, {...want, name: target.trigger.name});
    step('scheduled trigger', 'ok', {note: `created ${target.cron} ${target.trigger.path}`});
  } else if (existing.function_slug !== want.function_slug || existing.function_path !== want.function_path || existing.schedule?.cron !== want.schedule.cron || !existing.enabled) {
    await neon.updateTrigger(target.sender.projectId, target.sender.branchId, existing.trigger_id, want);
    step('scheduled trigger', 'ok', {note: 'corrected to the reviewed schedule and enabled'});
  } else step('scheduled trigger', 'skip', {note: `already ${existing.schedule.cron} ${existing.function_path}, next ${existing.next_run_at}`});
}

// Whether each app site serves this commit's alert client (only after the Workspace release published it).
async function verifyApps({target, head, fetcher, step}) {
  const local = readFileSync(new URL('pool-alerts.js', ROOT));
  for (const site of target.apps) {
    const answer = await fetcher(`${site}pool-alerts.js`, {redirect: 'follow', signal: AbortSignal.timeout(20000)}).catch(() => null);
    const body = answer?.ok ? Buffer.from(await answer.arrayBuffer()) : null;
    const same = body && sha256Hex(body) === sha256Hex(local);
    step(`app ${new URL(site).host}`, same ? 'ok' : 'warn', {note: same ? `serves this commit's alert client (${head.slice(0, 12)})` : 'does not serve this commit\'s alert client yet (expected before the app release)'});
  }
}

function summary(evidence) {
  const rows = evidence.steps.map(s => `| ${s.status} | ${s.name} | ${String(s.note ?? '').replace(/\|/g, '/')} |`).join('\n');
  return `## Commercial Pool Alerts ${evidence.operation} · ${evidence.target} · ${evidence.ok ? 'ok' : 'FAILED'}\n\nCommit \`${evidence.commit ?? '?'}\`\n\n| Result | Step | Note |\n|---|---|---|\n${rows}\n\n`;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  run(process.argv.slice(2)).then(evidence => { process.exitCode = evidence.ok ? 0 : 1; }, error => { console.error(`release: ${error.message}`); process.exitCode = 2; });
}
