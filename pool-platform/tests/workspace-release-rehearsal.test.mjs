// Commissioner Workspace release rehearsal on a disposable PostgreSQL: the scripts in ops/release/workspace, run
// with psql exactly as the operator runs them, on top of the released Commercial schema. That schema is built here
// the way production got it: the live-shaped replica (tests/release/production-replica-*.sql), then the released
// core's own ops/release/predeploy.sql, with the original invitation functions retired or not (both are states the
// released runbook can leave). It covers what must hold on the day: the right target and the exact released schema
// or nothing; the four migrations in manifest order in one transaction with every existing row unchanged and the
// privileges as reviewed, or a full rollback; the released frontend's calls answering as before; tenant and role
// isolation of every Workspace function; canonical UTC kickoffs still required for final scores; audit history
// that not even its owner can rewrite; a way back that destroys nothing (close, reopen); and a removal that
// returns the exact released schema and refuses while it would destroy a row.
//
// Opt-in, like tests/release-rehearsal.test.mjs:
//   POOL_PLATFORM_TEST_PG_CLUSTER=postgresql://postgres@127.0.0.1:5432/postgres node --test tests/workspace-release-rehearsal.test.mjs
// The cluster must be a loopback server that can be thrown away: the database neondb is DROPPED and re-created.
// The same values are expected on PostgreSQL 17 and 18.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {WORKSPACE_MIGRATIONS} from '../scripts/build-workspace-release.mjs';

const CLUSTER=process.env.POOL_PLATFORM_TEST_PG_CLUSTER||'';
const SKIP=CLUSTER?false:'set POOL_PLATFORM_TEST_PG_CLUSTER to a disposable local superuser URL';
const appDir=path.resolve(import.meta.dirname,'..');
// One MD5 of tests/release/catalog-snapshot.sql (columns, constraints, indexes, triggers, policies, row-level
// security, function bodies and attributes, and what the browser roles may do) for each reviewed state.
const SCHEMA_MD5=Object.freeze({
  // closed: since the capacity guard was kept through a close, create_entry's closed-state body is the released one plus the guard
  // (ops/release/workspace/closed-functions.sql). The guard begins with the isolation rule (only READ COMMITTED may take a place), which
  // is also in the installed create_entry and in update_entry's reactivation, so the installed and closed values moved with it;
  // released is unchanged. Recorded on PostgreSQL 17.12 and 18.7, which agree.
  callable:{released:'73d994fee906f4acea39805a9d3d0f29',installed:'ff0abaa4af46d216c94861f2dfc4ca9b',closed:'efd01efcec9aafaa521d3b69fc036f5a'},
  retired:{released:'9bc9dc71060f7c5608818fb1faf0bd6c',installed:'434f2ac09669a96d1473171b796b749c',closed:'e11cffce5b439e61a90717c101fc25a9'}});
const TARGET=['-v','expected_project=rehearsal-project','-v','expected_branch=br-rehearsal'];
const ISSUER='https://rehearsal-auth.invalid';
const ID=Object.freeze({
  commissioner:'a0000000-0000-4000-8000-000000000001',passwordCommissioner:'a0000000-0000-4000-8000-000000000002',
  one:'a0000000-0000-4000-8000-000000000004',two:'a0000000-0000-4000-8000-000000000005',
  newcomer:'a0000000-0000-4000-8000-000000000011'});
const EMPTY='0:d41d8cd98f00b204e9800998ecf8427e';
const WORKSPACE_TABLES=['public.pool_platform_workspace_staff','public.pool_platform_workspace_staff_audit',
  'public.pool_platform_workspace_entry_audit','public.pool_platform_workspace_invite_audit',
  'public.pool_platform_workspace_entry_created','public.pool_platform_workspace_staff_invites'];
// Append-only: no row is ever changed or removed. (The staff invitations may be claimed or revoked once; see its own check below.)
const AUDIT_TABLES=WORKSPACE_TABLES.slice(1,5);
const WORKSPACE_SCRIPTS=['predeploy.sql','close-workspace.sql','reopen-workspace.sql','remove-workspace.sql','status.sql','verify.sql'];

function neondbUrl(){
  const url=new URL(CLUSTER);
  if(!['127.0.0.1','localhost','::1','[::1]'].includes(url.hostname))throw new Error('the rehearsal only uses a loopback PostgreSQL');
  url.pathname='/neondb';
  return url.href;
}
function psql(url,args,{input,role}={}){
  const run=spawnSync('psql',[url,'-X','-q','-A','-t',...args],{cwd:appDir,input,encoding:'utf8',
    env:{...process.env,...(role?{PGOPTIONS:`-c role=${role}`}:{})}});
  return {code:run.status,out:run.stdout.trim(),err:run.stderr.trim()};
}
// As a superuser of the disposable cluster: setup and readback only.
function admin(sql,url=neondbUrl()){
  const run=psql(url,['-v','ON_ERROR_STOP=1'],{input:sql});
  assert.equal(run.code,0,run.err);
  return run.out;
}
// A release script, as the operator runs it: psql -f, as the role that owns the application.
const core=file=>psql(neondbUrl(),[...TARGET,'-f',`ops/release/${file}`],{role:'neondb_owner'});
const workspace=(file,target=TARGET)=>psql(neondbUrl(),[...target,'-f',`ops/release/workspace/${file}`],{role:'neondb_owner'});
const done=run=>{assert.equal(run.code,0,run.err);return run};
// ops/release/workspace/verify.sql: the read-only proof that the schema is exactly one reviewed state. It passes for
// that state and stops for the other two.
const STATES=['baseline','installed','closed'];
const verify=state=>workspace('verify.sql',[...TARGET,'-v',`state=${state}`]);
function onlyState(state){
  for(const candidate of STATES){
    const run=verify(candidate);
    if(candidate===state){assert.equal(run.code,0,run.err);assert.match(run.err,new RegExp(`reviewed "${state}" state`))}
    else{assert.notEqual(run.code,0,`the schema also passed as ${candidate}`);assert.match(run.err,/workspace_release_(baseline_mismatch|postcondition_failed)/)}
  }
}
const stopped=(run,pattern)=>{assert.notEqual(run.code,0,'the script should have stopped');assert.match(run.err,pattern)};
const snapshotSql=fs.readFileSync(path.join(appDir,'tests/release/catalog-snapshot.sql'),'utf8');
const schemaSnapshot=()=>admin(snapshotSql);
const schemaMd5=()=>admin(`WITH s AS (${snapshotSql}) SELECT md5(snapshot::text) FROM s`);
// What ops/release/workspace/status.sql prints, as the operator would compare it: {item: value}.
function status(){
  const values=Object.fromEntries(done(workspace('status.sql')).out.split('\n').filter(line=>line.includes('|')).map(line=>{
    const at=line.indexOf('|');return [line.slice(0,at),line.slice(at+1)]}));
  const tables=Object.fromEntries(Object.entries(values).filter(([item])=>/^(public|pool_platform_private)\./.test(item)));
  assert.equal(Object.keys(tables).length,21);
  return {values,tables,existing:Object.fromEntries(Object.entries(tables).filter(([item])=>!WORKSPACE_TABLES.includes(item)))};
}
const claims=(sub,{verified=true,iss=ISSUER,aud=ISSUER}={})=>JSON.stringify({sub,emailVerified:verified,iss,aud,role:'authenticated'});
const quote=value=>`'${String(value).replaceAll("'","''")}'`;
// Requests as the Data API makes them: role authenticated (or anonymous) with the token's claims, one statement
// each. All steps share one transaction that is rolled back unless commit is set. A step is {as, sql} (a browser
// request whose value is returned), {as, statement} (sent as it is), or {owner: sql} (as the owning role).
function requests(steps,{commit=false,isolation=null}={}){
  const script=['\\set ON_ERROR_ROLLBACK on','\\set VERBOSITY terse',`BEGIN${isolation?` ISOLATION LEVEL ${isolation}`:''};`];
  steps.forEach((step,i)=>{
    script.push(`\\echo @@${i}`);
    if(step.owner){script.push('SET LOCAL ROLE neondb_owner;',step.owner.trim().replace(/;?$/,';'));return}
    script.push(`SET LOCAL ROLE ${step.as===null?'anonymous':'authenticated'};`,
      `SELECT set_config('request.jwt.claims',${quote(step.as===null?'':step.as)},true) \\gset discard_`,
      step.statement?step.statement.trim().replace(/;?$/,';'):`SELECT (${step.sql})::text;`);
  });
  script.push('\\echo @@end',commit?'COMMIT;':'ROLLBACK;');
  const merged=spawnSync('bash',['-c','psql "$0" -X -q -A -t -f - 2>&1',neondbUrl()],{cwd:appDir,input:script.join('\n'),encoding:'utf8'});
  const chunks=merged.stdout.split(/^@@(?:\d+|end)$/m).slice(1,-1);
  assert.equal(chunks.length,steps.length,merged.stdout);
  return chunks.map(chunk=>{
    const error=/ERROR:\s+(.*)/.exec(chunk);
    return error?{ok:false,error:error[1].trim()}:{ok:true,value:chunk.trim()};
  });
}
// One browser request that stays open: a transaction that makes its call, keeps its locks for holdSeconds, and is
// always rolled back, so the scenario leaves nothing behind. Resolves with the call's answer and when it was given.
function openRequest(as,sql,{holdSeconds=0}={}){
  const script=['\\set VERBOSITY terse','BEGIN;','SET LOCAL ROLE authenticated;',
    `SELECT set_config('request.jwt.claims',${quote(as)},true) \\gset discard_`,`SELECT (${sql})::text;`,
    'SELECT \'@@answered \'||to_char(clock_timestamp(),\'SS.US\');',
    ...(holdSeconds?[`SELECT pg_sleep(${holdSeconds});`]:[]),'ROLLBACK;'].join('\n');
  return new Promise(resolve=>{
    const child=spawn('psql',[neondbUrl(),'-X','-q','-A','-t','-f','-'],{cwd:appDir});
    let out='';child.stdout.on('data',chunk=>{out+=chunk});child.stderr.on('data',chunk=>{out+=chunk});
    child.on('close',()=>{const at=/@@answered (\d+\.\d+)/.exec(out);resolve({out,answeredAt:at?Number(at[1]):null})});
    child.stdin.end(script);
  });
}
// One browser request in a session of its own, as the Data API makes it, that is COMMITTED: its statement, then holdSeconds with its
// locks still held, then COMMIT. Started together, such sessions queue on the locks they share. Resolves with what the statement
// answered or the first thing it refused (the text after ERROR:), and when it finished.
function session(as,sql,{holdSeconds=0,level=null}={}){
  const script=['\\set VERBOSITY terse',`BEGIN${level?` ISOLATION LEVEL ${level}`:''};`,'SET LOCAL ROLE authenticated;',
    `SELECT set_config('request.jwt.claims',${quote(as)},true) \\gset discard_`,`SELECT (${sql})::text;`,
    ...(holdSeconds?[`SELECT pg_sleep(${holdSeconds});`]:[]),'COMMIT;'].join('\n');
  return new Promise(resolve=>{
    const child=spawn('psql',[neondbUrl(),'-X','-q','-A','-t','-f','-'],{cwd:appDir});
    let out='';child.stdout.on('data',chunk=>{out+=chunk});child.stderr.on('data',chunk=>{out+=chunk});
    child.on('close',()=>{const error=/ERROR:\s+(.*)/.exec(out);resolve({ok:!error,refusal:error?error[1].trim():null,out,finished:performance.now()})});
    child.stdin.end(script);
  });
}
// A release script run while other sessions are in flight, as the operator runs it, as the role that owns the application.
const workspaceAsync=file=>new Promise(resolve=>{
  const child=spawn('psql',[neondbUrl(),'-X','-q','-A','-t',...TARGET,'-f',`ops/release/workspace/${file}`],{cwd:appDir,env:{...process.env,PGOPTIONS:'-c role=neondb_owner'}});
  let out='',err='';child.stdout.on('data',chunk=>{out+=chunk});child.stderr.on('data',chunk=>{err+=chunk});
  child.on('close',code=>resolve({code,out:out.trim(),err:err.trim()}));
});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const json=result=>{assert.ok(result.ok,result.error);return JSON.parse(result.value)};
const refused=(result,pattern)=>{assert.equal(result.ok,false,`expected a refusal, got ${result.value}`);assert.match(result.error,pattern)};
const one=sql=>admin(sql);
const count=table=>Number(admin(`SELECT count(*) FROM ${table}`));

for(const legacy of ['retired','callable']){
  test(`Workspace release rehearsal on the released Commercial schema, original invitation functions ${legacy}`,{skip:SKIP},async t=>{
    // ---- the live-shaped replica, before and after the released core ----------------------------------------
    neondbUrl();
    assert.equal(admin("SELECT COALESCE(current_setting('neon.project_id',true),'')",CLUSTER),'','the cluster must not be a Neon compute');
    admin('DROP DATABASE IF EXISTS neondb WITH (FORCE)',CLUSTER);
    admin('CREATE DATABASE neondb',CLUSTER);
    for(const file of ['production-replica-schema.sql','production-replica-data.sql'])
      done(psql(neondbUrl(),['-v','ON_ERROR_STOP=1','--single-transaction','-f',`tests/release/${file}`]));
    const live=schemaSnapshot();
    stopped(workspace('predeploy.sql'),/workspace_release_baseline_mismatch: .*pool_platform_week_result_snapshot\(p_week_id uuid\) is missing/);
    assert.equal(schemaSnapshot(),live,'the Workspace is not installed on a database without the released core');
    done(core('predeploy.sql'));
    if(legacy==='retired')done(core('retire-legacy-invites.sql'));
    const released=schemaSnapshot();
    const expectedMd5=SCHEMA_MD5[legacy];

    const pool=slug=>one(`SELECT id FROM public.pool_platform_pools WHERE slug=${quote(slug)}`);
    const season=slug=>one(`SELECT s.id FROM public.pool_platform_seasons s JOIN public.pool_platform_pools p ON p.id=s.pool_id WHERE p.slug=${quote(slug)} AND s.season=2027`);
    const week=(slug,number)=>one(`SELECT w.id FROM public.pool_platform_weeks w JOIN public.pool_platform_seasons s ON s.id=w.season_id
      JOIN public.pool_platform_pools p ON p.id=s.pool_id WHERE p.slug=${quote(slug)} AND w.week=${number}`);
    const own={pool:pool('neighborhood-pickem'),season:season('neighborhood-pickem'),week:week('neighborhood-pickem',5),
      sibling:pool('neighborhood-survivor'),unclaimed:one("SELECT id FROM public.pool_platform_entries WHERE entry_code='PK-INV-UNB'")};
    const other={pool:pool('second-demo-pickem'),season:season('second-demo-pickem'),week:week('second-demo-pickem',1)};
    other.entry=one(`SELECT id FROM public.pool_platform_entries WHERE season_id='${other.season}' ORDER BY entry_code LIMIT 1`);
    for(const id of [...Object.values(own),...Object.values(other)])assert.match(id,/^[0-9a-f-]{36}$/);

    // What the released frontend asks, for accounts that exist today. Asked before the Workspace, with it
    // installed, and with it closed: the answers must not change (commissioner_context gains one key).
    const FRONTEND_CALLS=[
      [null,'public.pool_platform_list_commissioner_pools()'],
      [claims(ID.commissioner,{verified:false}),'public.pool_platform_list_commissioner_pools()'],
      [claims(ID.passwordCommissioner,{verified:false}),"public.pool_platform_commissioner_context('neighborhood-pickem')"],
      [claims(ID.commissioner),'public.pool_platform_list_commissioner_pools()'],
      [claims(ID.commissioner),"public.pool_platform_commissioner_context('neighborhood-pickem')"],
      [claims(ID.commissioner),"public.pool_platform_commissioner_context('neighborhood-survivor')"],
      [claims(ID.commissioner),"public.pool_platform_commissioner_context('second-demo-pickem')"],
      [claims(ID.commissioner),"public.pool_platform_commissioner_context('no-such-pool')"],
      [claims(ID.commissioner),`public.pool_platform_week_projection_snapshot('${own.week}')`],
      [claims(ID.commissioner),`public.pool_platform_week_result_snapshot('${own.week}')`],
      [claims(ID.commissioner),`public.pool_platform_season_standings_snapshot('${own.pool}',2027)`],
      [claims(ID.commissioner),`public.pool_platform_week_projection_snapshot('${other.week}')`],
      [claims(ID.commissioner),`public.pool_platform_season_standings_snapshot('${other.pool}',2027)`],
      [claims(ID.commissioner),`public.pool_platform_create_entry('${other.season}','X-1','Intruder')`],
      [claims(ID.commissioner),`public.pool_platform_create_entry('${own.season}','x','Too short a code')`],
      [claims(ID.commissioner),`public.pool_platform_create_entry('${own.season}','NEW-1','')`],
      [claims(ID.commissioner),`public.pool_platform_create_email_invite('${own.unclaimed}','not-an-address',168)`],
      [claims(ID.commissioner),`public.pool_platform_create_email_invite('${own.unclaimed}','someone@example.test',0)`],
      [claims(ID.commissioner),`public.pool_platform_create_email_invite('${other.entry}','someone@example.test',168)`],
      [claims(ID.commissioner),`public.pool_platform_create_pool((SELECT tenant_id FROM public.pool_platform_pools WHERE id='${own.pool}'),'ab','pickem')`],
      [claims(ID.commissioner),`public.pool_platform_create_pool((SELECT tenant_id FROM public.pool_platform_pools WHERE id='${own.pool}'),NULL,'pickem')`],
      [claims(ID.commissioner),`public.pool_platform_attest_week_final_results_with_source('${own.week}',0,'{}'::jsonb,repeat('a',64),'Rehearsal: no real result is recorded')`],
      [claims(ID.one),'public.pool_platform_list_participant_pools()'],
      [claims(ID.one),'public.pool_platform_list_commissioner_pools()'],
      [claims(ID.one),"public.pool_platform_participant_context('neighborhood-pickem',2027,7)"],
      [claims(ID.one),"public.pool_platform_commissioner_context('neighborhood-pickem')"],
      [claims(ID.one),`public.pool_platform_week_projection_snapshot('${own.week}')`],
      [claims(ID.one),`public.pool_platform_season_standings_snapshot('${own.pool}',2027)`],
      [claims(ID.one),`public.pool_platform_create_entry('${own.season}','NEW-2','Not a commissioner')`],
      [claims(ID.newcomer),'public.pool_platform_list_commissioner_pools()'],
      [claims(ID.newcomer),"public.pool_platform_commissioner_context('neighborhood-pickem')"],
      [claims(ID.newcomer),`public.pool_platform_season_standings_snapshot('${own.pool}',2027)`],
      [claims(ID.newcomer),`public.pool_platform_week_result_snapshot('${own.week}')`]];
    // The two writes the released commissioner page makes most, by their answer's keys (ids and times differ).
    const FRONTEND_WRITES=[
      [claims(ID.commissioner),`public.pool_platform_create_entry('${own.season}','NEW-3','Rehearsal entry')`],
      [claims(ID.commissioner),`public.pool_platform_create_email_invite('${own.unclaimed}','Invited@Example.test',168)`]];
    const frontendAnswers=()=>{
      const read=requests(FRONTEND_CALLS.map(([as,sql])=>({as,sql}))).map((result,i)=>{
        if(!result.ok)return `refused: ${result.error}`;
        const value=JSON.parse(result.value);
        if(/commissioner_context/.test(FRONTEND_CALLS[i][1])&&value&&typeof value==='object')delete value.workspace_access;
        return value;
      });
      const written=requests(FRONTEND_WRITES.map(([as,sql])=>({as,sql}))).map(result=>result.ok?Object.keys(JSON.parse(result.value)).sort():`refused: ${result.error}`);
      return {read,written};
    };
    // The answers given to the account that holds a pool role in the scenarios below, and to everyone else.
    const staffAnswers=answers=>answers.read.filter((_,i)=>FRONTEND_CALLS[i][0]===claims(ID.newcomer));
    const otherAnswers=answers=>({read:answers.read.filter((_,i)=>FRONTEND_CALLS[i][0]!==claims(ID.newcomer)),written:answers.written});
    let before,releasedAnswers,installed;

    await t.test('the starting point is the released schema, as recorded',()=>{
      assert.equal(schemaMd5(),expectedMd5.released);
      onlyState('baseline');
      stopped(workspace('verify.sql'),/syntax error/);
      stopped(verify('anything'),/workspace_release_postcondition_failed: no expected state was named/);
      before=status();
      assert.deepEqual([before.values.released_core_installed,before.values.workspace_installed,before.values.workspace_functions_a_browser_can_call,
        before.values.pool_platform_functions,before.values.functions_callable_without_sign_in,before.values.original_invitation_functions_callable],
        ['true','false','0','32','0',String(legacy==='callable')]);
      for(const table of WORKSPACE_TABLES)assert.equal(before.tables[table],'absent');
      for(const [table,value] of Object.entries(before.existing))assert.match(value,/^\d+:[0-9a-f]{32}$/,table);
      releasedAnswers=frontendAnswers();
      // The list means something: it holds answers and refusals of each kind the released pages branch on.
      const refusals=releasedAnswers.read.filter(answer=>typeof answer==='string').join('\n');
      for(const code of ['permission denied','auth_required','commissioner_required','season_not_found','week_not_found',
        'invalid_entry_code','invalid_entry_name','invalid_invite_email','invalid_invite_expiry','invalid_pool_name'])assert.match(refusals,new RegExp(code),code);
      assert.ok(releasedAnswers.read.filter(answer=>typeof answer!=='string').length>=12);
      assert.deepEqual(releasedAnswers.written.map(answer=>Array.isArray(answer)),[true,true]);
    });

    await t.test('the wrong project or branch is refused by every script before anything changes',()=>{
      for(const file of WORKSPACE_SCRIPTS)for(const target of [['-v','expected_project=fancy-brook-65396623','-v','expected_branch=br-rehearsal'],
        ['-v','expected_project=rehearsal-project','-v','expected_branch=br-other'],['-v','expected_project=','-v','expected_branch=']])
        stopped(workspace(file,target),/commercial_release_target_mismatch/);
      assert.equal(schemaSnapshot(),released);
    });

    await t.test('a database that is not exactly the released schema is refused, and nothing is applied',()=>{
      const tampered=[
        ["ALTER FUNCTION public.pool_platform_commissioner_context(text) SET search_path TO public, pg_temp",
         "ALTER FUNCTION public.pool_platform_commissioner_context(text) SET search_path TO 'public', 'neon_auth', 'pg_temp'",
         /workspace_release_baseline_mismatch: pool_platform_commissioner_context\(p_pool_slug text\) is not the reviewed function/],
        ["CREATE FUNCTION public.pool_platform_stray() RETURNS integer LANGUAGE sql AS 'SELECT 1'","DROP FUNCTION public.pool_platform_stray()",
         /workspace_release_baseline_mismatch: pool_platform_stray\(\) exists but is not part of this state/],
        ["CREATE TABLE public.pool_platform_stray_table (id integer)","DROP TABLE public.pool_platform_stray_table",
         /workspace_release_baseline_mismatch: tables found are .*pool_platform_stray_table/],
        ["GRANT EXECUTE ON FUNCTION public.pool_platform_current_user_email() TO authenticated","REVOKE EXECUTE ON FUNCTION public.pool_platform_current_user_email() FROM authenticated",
         /workspace_release_baseline_mismatch: pool_platform_current_user_email\(\) has the wrong browser access/],
        ["GRANT EXECUTE ON FUNCTION public.pool_platform_can_read_pool(uuid) TO anonymous","REVOKE EXECUTE ON FUNCTION public.pool_platform_can_read_pool(uuid) FROM anonymous",
         /workspace_release_baseline_mismatch: pool_platform_can_read_pool\(p_pool_id uuid\) is callable without signing in/],
        ["ALTER TABLE public.pool_platform_week_result_revisions DISABLE TRIGGER pool_platform_result_revisions_immutable",
         "ALTER TABLE public.pool_platform_week_result_revisions ENABLE TRIGGER pool_platform_result_revisions_immutable",
         /workspace_release_baseline_mismatch: a trigger is disabled/],
        ["GRANT SELECT ON public.pool_platform_week_result_revisions TO authenticated","REVOKE SELECT ON public.pool_platform_week_result_revisions FROM authenticated",
         /workspace_release_baseline_mismatch: public\.pool_platform_week_result_revisions has the wrong browser read access/],
        ["ALTER TABLE public.pool_platform_entries DISABLE ROW LEVEL SECURITY","ALTER TABLE public.pool_platform_entries ENABLE ROW LEVEL SECURITY",
         /workspace_release_baseline_mismatch: public\.pool_platform_entries has no row-level security/],
        ["CREATE POLICY stray ON public.pool_platform_entries FOR SELECT TO authenticated USING (true)","DROP POLICY stray ON public.pool_platform_entries",
         /workspace_release_baseline_mismatch: the row-level policies are not the nine reviewed read policies/]];
      for(const [change,undo,message] of tampered){
        admin(change);
        const run=workspace('predeploy.sql');
        admin(undo);
        stopped(run,message);
        assert.equal(schemaSnapshot(),released,change);
      }
      assert.deepEqual(status().tables,before.tables);
    });

    await t.test('an original invitation that could still be claimed stops the predeployment; once settled, or retired, it does not',()=>{
      const entry=one("SELECT id FROM public.pool_platform_entries WHERE entry_code='PK-INV-UNB'");
      const token="decode(repeat('ab',32),'hex')";
      admin(`INSERT INTO public.pool_platform_entry_invites(entry_id,token_sha256,expires_at,created_by_auth_user_id)
        VALUES ('${entry}',${token},now()+interval '1 day','${ID.commissioner}')`);
      const run=workspace('predeploy.sql');
      if(legacy==='callable'){
        stopped(run,/workspace_release_predeploy_refused: 1 original invitation\(s\) are outstanding and the original claim function is still callable/);
      }else{
        // Retired: the token cannot be claimed, so the row is harmless and the predeployment is not held up.
        assert.equal(run.code,0,run.err);
        done(workspace('remove-workspace.sql'));
      }
      admin(`DELETE FROM public.pool_platform_entry_invites WHERE token_sha256=${token}`);
      assert.equal(schemaSnapshot(),released);
      assert.deepEqual(status().tables,before.tables);
    });

    await t.test('a privilege the review did not see stops the predeployment and rolls all of it back',()=>{
      // Default privileges like these exist on some hosted databases. The migrations take their new functions and
      // tables away from PUBLIC and authenticated; a grant that arrives another way would reach a role nobody reviewed.
      const hazards=[
        ['GRANT EXECUTE ON FUNCTIONS TO anonymous','REVOKE EXECUTE ON FUNCTIONS FROM anonymous',/workspace_release_postcondition_failed: pool_platform_workspace_\w+\(.*\) is callable without signing in/],
        ['GRANT SELECT ON TABLES TO anonymous','REVOKE SELECT ON TABLES FROM anonymous',/workspace_release_postcondition_failed: public\.pool_platform_workspace_\w+ is reachable without signing in/]];
      for(const [grant,revoke,message] of hazards){
        admin(`ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public ${grant}`);
        const run=workspace('predeploy.sql');
        admin(`ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public ${revoke}`);
        stopped(run,message);
        assert.equal(schemaSnapshot(),released,`${grant}: every statement of the four migrations was rolled back`);
      }
      assert.deepEqual(status().tables,before.tables);
    });

    await t.test('predeployment: the four migrations in manifest order, in one transaction, with every existing row unchanged',()=>{
      const run=done(workspace('predeploy.sql'));
      assert.match(run.err,/schema and privileges are the reviewed "baseline" state: 32 functions, 14 tables, 5 triggers/);
      assert.match(run.err,/schema and privileges are the reviewed "installed" state: 51 functions, 20 tables, 15 triggers/);
      assert.match(run.err,/existing application rows unchanged/);
      assert.equal(schemaMd5(),expectedMd5.installed);
      onlyState('installed');
      installed=schemaSnapshot();
      const after=status();
      assert.deepEqual(after.existing,before.existing,'no row of the fifteen existing tables changed');
      for(const table of WORKSPACE_TABLES)assert.equal(after.tables[table],EMPTY,`${table} is new and empty`);
      assert.deepEqual([after.values.workspace_installed,after.values.workspace_functions_a_browser_can_call,after.values.pool_platform_functions,
        after.values.functions_callable_without_sign_in,after.values.original_invitation_functions_callable],['true','11','51','0',String(legacy==='callable')]);
      stopped(workspace('predeploy.sql'),/workspace_release_baseline_mismatch: .* exists but is not part of this state/);
      stopped(workspace('reopen-workspace.sql'),/workspace_release_postcondition_failed: .* is not the reviewed function/);
      assert.equal(schemaSnapshot(),installed);
      assert.deepEqual(status().tables,after.tables);
    });

    await t.test('removal while nothing has been recorded: exactly the released schema again; and the bundle is the four files',()=>{
      done(workspace('remove-workspace.sql'));
      assert.equal(schemaSnapshot(),released,'the schema is exactly the one the predeployment started from');
      assert.equal(schemaMd5(),expectedMd5.released);
      assert.deepEqual(status().tables,before.tables);
      stopped(workspace('remove-workspace.sql'),/workspace_release_remove_refused: the Workspace is not installed/);
      stopped(workspace('close-workspace.sql'),/workspace_release_close_refused: the Workspace is not installed/);
      stopped(workspace('reopen-workspace.sql'),/workspace_release_postcondition_failed: .* is missing/);
      // The four migration files, each in its own transaction as a disposable database applies them, leave the
      // very schema the bundle leaves in one.
      for(const file of WORKSPACE_MIGRATIONS)done(psql(neondbUrl(),['-v','ON_ERROR_STOP=1','-f',`migrations/${file}`],{role:'neondb_owner'}));
      assert.equal(schemaSnapshot(),installed);
      done(workspace('remove-workspace.sql'));
      assert.equal(schemaSnapshot(),released);
      done(workspace('predeploy.sql'));
      assert.equal(schemaSnapshot(),installed);
      // Removal works from a closed Workspace too, while nothing is recorded: the closed-state create_entry goes with the rest and the
      // released schema, its create_entry included, is exact again.
      done(workspace('close-workspace.sql'));onlyState('closed');
      done(workspace('remove-workspace.sql'));
      assert.equal(schemaSnapshot(),released);
      assert.equal(schemaMd5(),expectedMd5.released);
      onlyState('baseline');
      assert.deepEqual(status().tables,before.tables);
      done(workspace('predeploy.sql'));
      assert.equal(schemaSnapshot(),installed);
    });

    await t.test('the released frontend keeps working against the new schema: its calls answer as before',()=>{
      assert.deepEqual(frontendAnswers(),releasedAnswers);
      const [context]=requests([{as:claims(ID.commissioner),sql:"public.pool_platform_commissioner_context('neighborhood-pickem')"}]);
      assert.deepEqual(json(context).workspace_access,{role:'commissioner',contest_operations:true,manage_staff:true,manage_players:true,review_picks:true},
        'the one addition: what this account may do in the Workspace');
    });

    await t.test('tenant and role isolation hold for every Workspace function',()=>{
      // The stale-write token of an entry, read as the page reads it: from the roster the caller is allowed to see.
      const entryToken=id=>`(SELECT (e->>'updated_at')::timestamptz FROM jsonb_array_elements(public.pool_platform_workspace_roster('${own.season}')->'entries') e WHERE e->>'id'='${id}')`;
      const calls=who=>[
        {as:who,sql:`public.pool_platform_workspace_staff_context('${own.pool}')`},
        {as:who,sql:`public.pool_platform_workspace_set_staff('${own.pool}',NULL,'participant.two@example.test','viewer',0)`},
        {as:who,sql:`public.pool_platform_workspace_roster('${own.season}')`},
        {as:who,sql:`public.pool_platform_workspace_update_entry('${own.season}','${own.unclaimed}','Renamed','active',${entryToken(own.unclaimed)},'Rehearsal: a refused rename')`},
        {as:who,sql:`public.pool_platform_workspace_result_history('${own.week}')`},
        {as:who,sql:`public.pool_platform_workspace_revoke_invite('${own.season}','${own.unclaimed}')`},
        {as:who,sql:`public.pool_platform_workspace_revoke_invite('${own.season}','${own.unclaimed}','${own.pool}')`}];
      for(const result of requests(calls(null)))refused(result,/permission denied/);
      for(const who of [claims(ID.commissioner,{iss:'https://another-auth.invalid'}),claims(ID.commissioner,{aud:'https://another-auth.invalid'}),
        claims(ID.commissioner,{verified:false}),claims(ID.passwordCommissioner,{verified:false}),claims('00000000-0000-4000-8000-000000000000')])
        for(const result of requests(calls(who)))refused(result,/auth_required/);
      // A participant of the pool, and an account with nothing in it: refused everything, and told the same thing.
      for(const who of [claims(ID.one),claims(ID.newcomer)]){
        const [staff,setStaff,roster,update,history,revoke,revokeExpected]=requests(calls(who));
        for(const result of [staff,setStaff,roster,update,revoke,revokeExpected])refused(result,/commissioner_required/);
        refused(history,/week_not_found/);
      }
      // The commissioner of one group against the other group's pool: every id belongs to that other group.
      const foreign=requests([
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_staff_context('${other.pool}')`},
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_set_staff('${other.pool}',NULL,'newcomer@example.test','viewer',0)`},
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_roster('${other.season}')`},
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_update_entry('${other.season}','${other.entry}','Renamed','inactive',now(),'Rehearsal: a refused rename')`},
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_revoke_invite('${other.season}','${other.entry}')`},
        // Ids of the two groups mixed: the season the commissioner manages with the other group's entry.
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_update_entry('${own.season}','${other.entry}','Renamed','inactive',now(),'Rehearsal: a refused rename')`},
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_revoke_invite('${own.season}','${other.entry}')`},
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_result_history('${other.week}')`}]);
      for(const result of foreign.slice(0,7))refused(result,/commissioner_required/);
      refused(foreign[7],/week_not_found/);
      for(const table of WORKSPACE_TABLES)assert.equal(count(table),0,`${table}: a refused call leaves nothing behind`);

      // A commissioner invites an address to a pool role. Nothing is looked up about the address, so the answer is the same for an
      // account that exists, one that was made with a password, a tenant's commissioner and an address nobody has. Rolled back.
      const addresses=['Newcomer@Example.test','no-such-account@example.test','unverified@example.test','commissioner@example.test'];
      const probes=requests(addresses.map(address=>({as:claims(ID.commissioner),sql:`public.pool_platform_workspace_invite_staff('${own.pool}',${quote(address)},'viewer',168)`})));
      assert.deepEqual(probes.map(result=>Object.keys(json(result)).sort()),addresses.map(()=>['expires_at','invite_id']),'one answer for every address');
      for(const table of WORKSPACE_TABLES)assert.equal(count(table),0,`${table}: invitations that were rolled back leave nothing`);

      // The newcomer is given a pool role by invitation to the verified address, which they accept. From here on the steps are kept.
      const [invited,byAddress,stale,noExpiry]=requests([
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_invite_staff('${own.pool}','Newcomer@Example.test','viewer',168)`},
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_set_staff('${own.pool}',NULL,'Newcomer@Example.test','viewer',0)`},
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_set_staff('${own.pool}','${ID.newcomer}',NULL,'assistant',0)`},
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_invite_staff('${own.pool}','Newcomer@Example.test','viewer',0)`}],{commit:true});
      assert.deepEqual(Object.keys(json(invited)).sort(),['expires_at','invite_id']);
      refused(byAddress,/workspace_staff_invitation_required/);
      refused(stale,/workspace_invalid_role_request/);refused(noExpiry,/workspace_invalid_role_request/);
      const inviteId=one(`SELECT id FROM public.pool_platform_workspace_staff_invites WHERE email_normalized='newcomer@example.test' AND revoked_at IS NULL`);
      assert.equal(inviteId,json(invited).invite_id);
      assert.equal(count('public.pool_platform_workspace_staff'),0,'an invitation grants nothing');
      const poolName=one(`SELECT display_name FROM public.pool_platform_pools WHERE id='${own.pool}'`);
      // The invited person sees it, and nothing opens until they accept; nobody else sees it.
      const waiting=requests([
        {as:claims(ID.newcomer),sql:"public.pool_platform_commissioner_context('neighborhood-pickem')"},
        {as:claims(ID.newcomer),sql:'public.pool_platform_workspace_my_staff_invites()'},
        {as:claims(ID.one),sql:'public.pool_platform_workspace_my_staff_invites()'},
        {as:claims(ID.passwordCommissioner,{verified:false}),sql:'public.pool_platform_workspace_my_staff_invites()'}]);
      refused(waiting[0],/commissioner_required/);
      assert.deepEqual(json(waiting[1]).map(item=>[item.id,item.pool_name,item.role]),[[inviteId,poolName,'viewer']]);
      refused(waiting[3],/auth_required/);
      assert.deepEqual(json(waiting[2]),[],'someone else is shown nothing of it');
      // Only the invited, verified person accepts. Anyone else, with this invitation or one that never existed, is told the same.
      const wrong=requests([
        {as:claims(ID.one),sql:`public.pool_platform_workspace_accept_staff_invite('${inviteId}')`},
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_accept_staff_invite('${inviteId}')`},
        {as:claims(ID.newcomer),sql:"public.pool_platform_workspace_accept_staff_invite('00000000-0000-4000-8000-000000000000')"}]);
      for(const result of wrong)refused(result,/^workspace_invite_unavailable$/);
      const unproven=requests([
        {as:null,sql:`public.pool_platform_workspace_accept_staff_invite('${inviteId}')`},
        {as:claims(ID.newcomer,{verified:false}),sql:`public.pool_platform_workspace_accept_staff_invite('${inviteId}')`},
        {as:claims(ID.newcomer,{iss:'https://another-auth.invalid'}),sql:`public.pool_platform_workspace_accept_staff_invite('${inviteId}')`},
        {as:claims(ID.passwordCommissioner,{verified:false}),sql:`public.pool_platform_workspace_accept_staff_invite('${inviteId}')`}]);
      refused(unproven[0],/permission denied/);
      for(const result of unproven.slice(1))refused(result,/auth_required/);
      assert.equal(count('public.pool_platform_workspace_staff'),0,'none of that granted anything');
      const [accepted,again]=requests([
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_accept_staff_invite('${inviteId}')`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_accept_staff_invite('${inviteId}')`}],{commit:true});
      assert.deepEqual(json(accepted),{accepted:true,pool_slug:'neighborhood-pickem',pool_name:poolName,role:'viewer'});
      refused(again,/^workspace_invite_unavailable$/);
      // The one who invited and the one who accepted are both on record; the invitation cannot be used or withdrawn again.
      assert.deepEqual(JSON.parse(one(`SELECT jsonb_build_array(created_by_auth_user_id,claimed_by_auth_user_id,revoked_at IS NULL) FROM public.pool_platform_workspace_staff_invites WHERE id='${inviteId}'`)),
        [ID.commissioner,ID.newcomer,true]);
      refused(requests([{as:claims(ID.commissioner),sql:`public.pool_platform_workspace_revoke_staff_invite('${own.pool}','${inviteId}')`}])[0],/workspace_invite_stale/);
      // A tenant's own commissioner can be invited (nothing is looked up) but cannot take a pool role that adds nothing; and an
      // invitation that is withdrawn cannot be accepted. Both are kept: the first is withdrawn, the second never accepted.
      const [commissionerInvite]=requests([{as:claims(ID.commissioner),sql:`public.pool_platform_workspace_invite_staff('${own.pool}','commissioner@example.test','viewer',168)`}],{commit:true});
      const [atOwn,self,existing]=requests([
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_accept_staff_invite('${json(commissionerInvite).invite_id}')`},
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_set_staff('${own.pool}','${ID.commissioner}',NULL,'viewer',1)`},
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_set_staff('${own.pool}','${ID.passwordCommissioner}',NULL,'viewer',1)`}]);
      refused(atOwn,/workspace_staff_existing_access/);refused(self,/workspace_staff_existing_access/);refused(existing,/workspace_staff_existing_access/);
      const [withdrawn]=requests([{as:claims(ID.commissioner),sql:`public.pool_platform_workspace_revoke_staff_invite('${own.pool}','${json(commissionerInvite).invite_id}')`}],{commit:true});
      assert.deepEqual(json(withdrawn),{changed:true});
      refused(requests([{as:claims(ID.commissioner),sql:`public.pool_platform_workspace_accept_staff_invite('${json(commissionerInvite).invite_id}')`}])[0],/^workspace_invite_unavailable$/);
      // View only: reads this pool, changes nothing, and has nothing in the sibling pool, the other group or the group itself.
      const viewer=requests([
        {as:claims(ID.newcomer),sql:"public.pool_platform_commissioner_context('neighborhood-pickem')"},
        {as:claims(ID.newcomer),sql:'public.pool_platform_list_commissioner_pools()'},
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_roster('${own.season}')`},
        {as:claims(ID.newcomer),sql:"public.pool_platform_commissioner_context('neighborhood-survivor')"},
        {as:claims(ID.newcomer),sql:"public.pool_platform_commissioner_context('second-demo-pickem')"},
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_staff_context('${own.pool}')`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_set_staff('${own.pool}','${ID.newcomer}',NULL,'assistant',1)`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_set_staff('${own.pool}',NULL,'participant.two@example.test','viewer',0)`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_update_entry('${own.season}','${own.unclaimed}','Renamed','active',${entryToken(own.unclaimed)},'Rehearsal: a refused rename')`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_revoke_invite('${own.season}','${own.unclaimed}')`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_create_entry('${own.season}','NEW-4','By a viewer')`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_create_email_invite('${own.unclaimed}','someone@example.test',168)`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_create_pool((SELECT tenant_id FROM public.pool_platform_pools WHERE id='${own.pool}'),'A viewer pool','pickem')`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_create_season('${own.pool}',2031)`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_create_draft_week('${own.season}',17,now()+interval '7 days',NULL)`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_submit_batch('${own.week}','commissioner_import','[]'::jsonb)`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_week_projection_snapshot('${own.week}')`},
        {as:claims(ID.newcomer),statement:"UPDATE public.pool_platform_workspace_staff SET role='assistant'"},
        {as:claims(ID.newcomer),sql:'(SELECT count(*) FROM public.pool_platform_workspace_staff_audit)'},
        {as:claims(ID.newcomer),sql:'(SELECT count(*) FROM public.pool_platform_entries)'},
        {as:claims(ID.newcomer),sql:'(SELECT count(*) FROM public.pool_platform_submissions)'}]);
      assert.deepEqual(json(viewer[0]).workspace_access,{role:'viewer',contest_operations:false,manage_staff:false,manage_players:false,review_picks:false});
      assert.deepEqual(json(viewer[1]).map(item=>item.slug),['neighborhood-pickem'],'only the pool the role is for');
      assert.equal(json(viewer[2]).editable,false);
      for(const result of viewer.slice(3,16))refused(result,/commissioner_required/);
      refused(viewer[16],/week_not_found/);
      refused(viewer[17],/permission denied/);refused(viewer[18],/permission denied/);
      assert.deepEqual([json(viewer[19]),json(viewer[20])],[0,0],'a pool role reads through the Workspace functions only: the tables show it no row');

      // Promoted to Roster assistant with the revision the commissioner saw; an older view of the roles is refused.
      const [old,promoted]=requests([
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_set_staff('${own.pool}','${ID.newcomer}',NULL,'assistant',2)`},
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_set_staff('${own.pool}','${ID.newcomer}',NULL,'assistant',1)`}],{commit:true});
      refused(old,/workspace_staff_stale/);
      assert.deepEqual(json(promoted),{changed:true,revision:2});
      // Roster assistant: the roster and invitations of this pool, and still nothing else.
      const assistant=requests([
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_update_entry('${own.season}','${own.unclaimed}','Renamed in rehearsal','active',${entryToken(own.unclaimed)},'Rehearsal: the assistant renames one entry')`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_update_entry('${own.season}','${own.unclaimed}','Renamed twice','active','2020-01-01T00:00:00Z','Rehearsal: from a view that is out of date')`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_create_email_invite('${own.unclaimed}','Participant.Two@Example.test',168)`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_revoke_invite('${own.season}','${own.unclaimed}','${own.pool}')`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_staff_context('${own.pool}')`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_set_staff('${own.pool}',NULL,'participant.two@example.test','viewer',0)`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_update_entry('${other.season}','${other.entry}','Renamed','inactive',now(),'Rehearsal: a refused rename')`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_create_entry('${season('neighborhood-survivor')}','NEW-5','In the sibling pool')`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_attest_week_final_results_with_source('${own.week}',0,'{}'::jsonb,repeat('a',64),'Rehearsal: no real result is recorded')`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_create_entry('${own.season}','NEW-6','Added by the assistant')`}],{commit:true});
      assert.equal(json(assistant[0]).changed,true);
      refused(assistant[1],/workspace_entry_stale/);
      assert.equal(json(assistant[2]).entry_id,own.unclaimed);
      // An invitation is withdrawn by the id the roster showed for it: any other id is an out-of-date view.
      refused(assistant[3],/workspace_invite_stale/);
      for(const result of assistant.slice(4,8))refused(result,/commissioner_required/);
      refused(assistant[8],/week_not_found/);
      // An entry added by the assistant is on record with who added it; it did not exist before the Workspace and left none.
      assert.equal(json(assistant[9]).entry_code,'NEW-6');
      assert.deepEqual(JSON.parse(one(`SELECT jsonb_agg(jsonb_build_array(e.entry_code,c.actor_auth_user_id)) FROM public.pool_platform_workspace_entry_created c
        JOIN public.pool_platform_entries e ON e.id=c.entry_id`)),[['NEW-6',ID.newcomer]]);
      const grant=one(`SELECT id FROM public.pool_platform_email_invite_grants WHERE entry_id='${own.unclaimed}' AND revoked_at IS NULL`);
      const [direct,revoked]=requests([
        {as:claims(ID.newcomer),sql:'(SELECT count(*) FROM public.pool_platform_email_invite_grants)'},
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_revoke_invite('${own.season}','${own.unclaimed}',(SELECT (e->'invite'->>'id')::uuid
          FROM jsonb_array_elements(public.pool_platform_workspace_roster('${own.season}')->'entries') e WHERE e->>'id'='${own.unclaimed}'))`}],{commit:true});
      refused(direct,/permission denied/);
      assert.deepEqual(json(revoked),{changed:true,revoked:1});

      // The role is removed: every call is refused again, the page's reads included.
      const [removed]=requests([{as:claims(ID.commissioner),sql:`public.pool_platform_workspace_set_staff('${own.pool}','${ID.newcomer}',NULL,NULL,2)`}],{commit:true});
      assert.deepEqual(json(removed),{changed:true,revision:3});
      const gone=requests([
        {as:claims(ID.newcomer),sql:"public.pool_platform_commissioner_context('neighborhood-pickem')"},
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_roster('${own.season}')`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_update_entry('${own.season}','${own.unclaimed}','After removal','active',${entryToken(own.unclaimed)},'Rehearsal: after the role was removed')`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_create_email_invite('${own.unclaimed}','someone@example.test',168)`},
        {as:claims(ID.newcomer),sql:'public.pool_platform_list_commissioner_pools()'}]);
      for(const result of gone.slice(0,4))refused(result,/commissioner_required/);
      assert.deepEqual(json(gone[4]),[]);
      // What was kept: three role changes, one rename and one withdrawn invitation, each with who did it.
      assert.deepEqual(JSON.parse(one(`SELECT jsonb_agg(jsonb_build_array(revision,actor_auth_user_id,previous_role,next_role) ORDER BY revision) FROM public.pool_platform_workspace_staff_audit`)),
        [[1,ID.newcomer,null,'viewer'],[2,ID.commissioner,'viewer','assistant'],[3,ID.commissioner,'assistant',null]]);
      assert.deepEqual(JSON.parse(one(`SELECT jsonb_agg(jsonb_build_array(actor_auth_user_id,previous_name<>next_name,next_name)) FROM public.pool_platform_workspace_entry_audit`)),
        [[ID.newcomer,true,'Renamed in rehearsal']]);
      assert.deepEqual(JSON.parse(one(`SELECT jsonb_agg(jsonb_build_array(actor_auth_user_id,action,grant_id)) FROM public.pool_platform_workspace_invite_audit`)),
        [[ID.newcomer,'revoked',grant]]);
      // A removed role is not handed back: the commissioner may not reassign it, only invite again, and the person accepts as before.
      refused(requests([{as:claims(ID.commissioner),sql:`public.pool_platform_workspace_set_staff('${own.pool}','${ID.newcomer}',NULL,'viewer',3)`}])[0],/workspace_staff_invitation_required/);
      const [again2]=requests([{as:claims(ID.commissioner),sql:`public.pool_platform_workspace_invite_staff('${own.pool}','newcomer@example.test','viewer',168)`}],{commit:true});
      assert.equal(json(requests([{as:claims(ID.newcomer),sql:`public.pool_platform_workspace_accept_staff_invite('${json(again2).invite_id}')`}],{commit:true})[0]).role,'viewer');
      assert.deepEqual(JSON.parse(one(`SELECT jsonb_agg(jsonb_build_array(revision,actor_auth_user_id,previous_role,next_role) ORDER BY revision) FROM public.pool_platform_workspace_staff_audit`)).at(-1),
        [4,ID.newcomer,null,'viewer'],'back in the pool by their own acceptance, at the next revision');
    });

    await t.test('a role change is not starved by a stream of roster requests: it queues, and later requests queue behind it',async()=>{
      // A holds what every roster request takes (the shared pool lock) for four seconds. B, the commissioner's role
      // change, arrives next and must wait for it. C, one more roster request, arrives after B: it has to wait behind B
      // and not slip in beside A, or a steady stream of such requests would keep B waiting for as long as it lasted.
      const commissioner=claims(ID.commissioner);
      const unclaimed=`public.pool_platform_workspace_revoke_invite('${own.season}','${own.unclaimed}')`;
      const a=openRequest(commissioner,unclaimed,{holdSeconds:4});
      await pause(800);
      const b=openRequest(commissioner,`public.pool_platform_workspace_set_staff('${own.pool}','${ID.newcomer}',NULL,'assistant',4)`);
      await pause(800);
      const c=openRequest(commissioner,unclaimed);
      await pause(900);
      const queue=admin(`SELECT string_agg(mode||':'||granted,' ' ORDER BY granted DESC,mode) FROM pg_locks WHERE locktype='advisory' AND objsubid=1`);
      assert.equal(queue,'ShareLock:true ExclusiveLock:false ShareLock:false','the holder is granted; the role change and the later request wait');
      const [first,second,third]=await Promise.all([a,b,c]);
      assert.match(first.out,/"changed": false/);assert.match(second.out,/"changed": true/);assert.match(third.out,/"changed": false/);
      assert.ok(second.answeredAt!==null&&third.answeredAt!==null);
      const seconds=value=>(value+60)%60;
      assert.ok(seconds(third.answeredAt)>=seconds(second.answeredAt),'the role change was answered before the request that arrived after it');
      assert.equal(count('public.pool_platform_workspace_staff_audit'),4,'rolled back: nothing was left behind');
    });

    await t.test('final scores still need a kickoff in the canonical UTC form, with the Workspace installed',()=>{
      const games=JSON.parse(one(`SELECT jsonb_agg(g->>'id') FROM public.pool_platform_weeks w,jsonb_array_elements(w.config->'games') g WHERE w.id='${own.week}'`));
      const finals=quote(JSON.stringify(Object.fromEntries(games.map((id,i)=>[id,{status:'final',away_score:20+i,home_score:10}]))));
      const attempt={as:claims(ID.commissioner),sql:`public.pool_platform_attest_week_final_results_with_source('${own.week}',0,${finals}::jsonb,repeat('a',64),'Rehearsal: no real result is recorded')`};
      const withKickoff=value=>({owner:`UPDATE public.pool_platform_weeks SET config=jsonb_set(config,'{games}',(SELECT jsonb_agg(g||jsonb_build_object('kickoff',${value===null?'NULL':quote(value)}::text)) FROM jsonb_array_elements(config->'games') g)) WHERE id='${own.week}'`});
      refused(requests([attempt])[0],/game_not_started_or_schedule_missing/);
      // Everything PostgreSQL would accept as a timestamp but that cannot verify a kickoff: refused as not a schedule.
      for(const kickoff of ['2026-09-27','yesterday','now','epoch','infinity','-infinity','2026-09-27 17:00:00+00','2026-09-27T13:00:00-04:00',
        '2026-09-27T17:00:00','2026-09-27T17:00:00z','2026-09-27T17:00Z','2026-13-27T17:00:00Z','2026-09-27T24:00:00Z',' 2026-09-27T17:00:00Z']){
        const [,result]=requests([withKickoff(kickoff),attempt]);
        refused(result,/invalid_verified_schedule/);
      }
      refused(requests([withKickoff('2099-09-27T17:00:00Z'),attempt])[1],/game_not_started_or_schedule_missing/);
      // The canonical form, in the past: recorded, and corrected with a reason. Control and direction-override
      // characters in the evidence or the reason are refused, as the released core refused control characters.
      const correction=(reason,reference="'Rehearsal: corrected against the same record'")=>({as:claims(ID.commissioner),
        sql:`public.pool_platform_attest_week_final_results_with_source('${own.week}',1,${finals.replace('"away_score":20','"away_score":3')}::jsonb,repeat('b',64),${reference},${reason})`});
      const [,recorded,control,override,badReference,corrected,history]=requests([withKickoff('2026-09-27T17:00:00.000Z'),attempt,
        correction("'Rehearsal'||chr(10)||'correction'"),correction("'Rehearsal '||chr(8238)||'correction'"),
        correction("'Rehearsal correction of game one'","'Rehearsal '||chr(7)||' evidence line'"),
        correction("'Rehearsal correction of game one'"),
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_result_history('${own.week}')`}]);
      assert.deepEqual([json(recorded).revision,json(recorded).status],[1,'commissioner_attested_not_official']);
      refused(control,/correction_reason_required/);refused(override,/correction_reason_required/);refused(badReference,/invalid_result_source_reference/);
      assert.equal(json(corrected).revision,2);
      assert.deepEqual(json(history).map(item=>item.revision).sort(),[1,2]);
      assert.equal(count('public.pool_platform_week_result_revisions'),0,'the scenario left nothing behind');
    });

    await t.test('audit history cannot be rewritten or removed, by a browser or by the role that owns it',()=>{
      const kept=status().tables;
      for(const table of AUDIT_TABLES){
        assert.ok(count(table)>=1,`${table} holds history to protect`);
        const attempts=requests([
          {owner:`UPDATE ${table} SET actor_auth_user_id='someone-else'`},{owner:`DELETE FROM ${table}`},{owner:`TRUNCATE ${table}`},
          {as:claims(ID.commissioner),statement:`UPDATE ${table} SET actor_auth_user_id='someone-else'`},
          {as:claims(ID.commissioner),statement:`DELETE FROM ${table}`},{as:claims(ID.commissioner),statement:`SELECT count(*) FROM ${table}`},
          {as:claims(ID.commissioner),statement:`INSERT INTO ${table} SELECT * FROM ${table}`},{as:null,statement:`SELECT count(*) FROM ${table}`}],{commit:true});
        for(const result of attempts.slice(0,3))refused(result,/workspace_audit_immutable/);
        for(const result of attempts.slice(3))refused(result,/permission denied/);
      }
      // The staff invitations are claimed or revoked once and are never rewritten, un-claimed, deleted or truncated, by the role that
      // owns them or by a browser, which reads none of them directly. (Both held here are closed: one accepted, one withdrawn.)
      const invites='public.pool_platform_workspace_staff_invites';
      assert.ok(count(invites)>=2,`${invites} holds history to protect`);
      const rewrite=requests([
        {owner:`UPDATE ${invites} SET role='assistant'`},{owner:`UPDATE ${invites} SET email_normalized='someone-else@example.test'`},
        {owner:`UPDATE ${invites} SET claimed_at=NULL,claimed_by_auth_user_id=NULL WHERE claimed_at IS NOT NULL`},
        {owner:`DELETE FROM ${invites}`},{owner:`TRUNCATE ${invites}`},
        {as:claims(ID.commissioner),statement:`UPDATE ${invites} SET role='assistant'`},{as:claims(ID.commissioner),statement:`DELETE FROM ${invites}`},
        {as:claims(ID.commissioner),statement:`SELECT count(*) FROM ${invites}`},
        {as:claims(ID.commissioner),statement:`INSERT INTO ${invites}(pool_id,email_normalized,role,created_by_auth_user_id,expires_at) SELECT pool_id,email_normalized,role,created_by_auth_user_id,expires_at FROM ${invites}`},
        {as:null,statement:`SELECT count(*) FROM ${invites}`}],{commit:true});
      for(const result of rewrite.slice(0,5))refused(result,/workspace_audit_immutable/);
      for(const result of rewrite.slice(5))refused(result,/permission denied/);
      // History outlives what it describes: the entry and the invitation an audit row names cannot be deleted from under it.
      const [entry,grantRow]=requests([{owner:`DELETE FROM public.pool_platform_entries WHERE id='${own.unclaimed}'`},
        {owner:`DELETE FROM public.pool_platform_email_invite_grants WHERE entry_id='${own.unclaimed}'`}],{commit:true});
      refused(entry,/violates foreign key constraint/);refused(grantRow,/violates foreign key constraint/);
      assert.deepEqual(status().tables,kept);
    });

    await t.test('the way back destroys nothing: closed, the released behaviour and every recorded row; reopened, exactly as installed',()=>{
      // A pool role that is in force when the Workspace is closed.
      assert.deepEqual(json(requests([{as:claims(ID.commissioner),sql:`public.pool_platform_workspace_set_staff('${own.pool}','${ID.newcomer}',NULL,'scorekeeper',4)`}],{commit:true})[0]),{changed:true,revision:5});
      assert.equal(json(requests([{as:claims(ID.newcomer),sql:"public.pool_platform_commissioner_context('neighborhood-pickem')"}])[0]).workspace_access.role,'scorekeeper');
      stopped(workspace('remove-workspace.sql'),/workspace_release_remove_refused: rows would be destroyed \(pool_platform_workspace_entry_audit 1, pool_platform_workspace_entry_created 1, pool_platform_workspace_invite_audit 1, pool_platform_workspace_staff 1, pool_platform_workspace_staff_audit 5, pool_platform_workspace_staff_invites 3\)\. Use close-workspace\.sql/);
      const open=status(),openAnswers=frontendAnswers();
      assert.equal(schemaMd5(),expectedMd5.installed);

      const closed=done(workspace('close-workspace.sql'));
      assert.match(closed.err,/schema and privileges are the reviewed "closed" state: 51 functions, 20 tables, 15 triggers/);
      assert.match(closed.err,/existing application rows unchanged/);
      assert.equal(schemaMd5(),expectedMd5.closed);
      onlyState('closed');
      const shut=status();
      assert.deepEqual(shut.tables,open.tables,'no row of any table changed, the Workspace tables and their history included');
      assert.deepEqual([shut.values.workspace_installed,shut.values.workspace_functions_a_browser_can_call,shut.values.pool_platform_functions,
        shut.values.functions_callable_without_sign_in],['true','0','51','0']);
      // The released frontend's calls answer as they did for every account without a pool role; the account with
      // one is answered as it was before the Workspace existed: the role opens nothing any more.
      const closedAnswers=frontendAnswers();
      assert.deepEqual(otherAnswers(closedAnswers),otherAnswers(openAnswers));
      assert.notDeepEqual(staffAnswers(openAnswers),staffAnswers(releasedAnswers),'while open, the pool role did open the pool');
      assert.deepEqual(staffAnswers(closedAnswers),staffAnswers(releasedAnswers));
      const [context,staffContext,staffRoster,staffEntry,commissionerRoster,commissionerStaff]=requests([
        {as:claims(ID.commissioner),sql:"public.pool_platform_commissioner_context('neighborhood-pickem')"},
        {as:claims(ID.newcomer),sql:"public.pool_platform_commissioner_context('neighborhood-pickem')"},
        {as:claims(ID.newcomer),sql:`public.pool_platform_workspace_roster('${own.season}')`},
        {as:claims(ID.newcomer),sql:`public.pool_platform_week_projection_snapshot('${own.week}')`},
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_roster('${own.season}')`},
        {as:claims(ID.commissioner),sql:`public.pool_platform_workspace_set_staff('${own.pool}','${ID.newcomer}',NULL,NULL,5)`}]);
      assert.equal('workspace_access' in json(context),false,'the released function answers');
      refused(staffContext,/commissioner_required/);refused(staffRoster,/permission denied/);refused(staffEntry,/week_not_found/);
      refused(commissionerRoster,/permission denied/);refused(commissionerStaff,/permission denied/);
      for(const table of AUDIT_TABLES)refused(requests([{owner:`DELETE FROM ${table}`}],{commit:true})[0],/workspace_audit_immutable/);
      // Closing again changes nothing; the removal still refuses to destroy the history.
      done(workspace('close-workspace.sql'));
      assert.equal(schemaMd5(),expectedMd5.closed);
      stopped(workspace('remove-workspace.sql'),/workspace_release_remove_refused: rows would be destroyed/);
      stopped(workspace('predeploy.sql'),/workspace_release_baseline_mismatch/);
      assert.deepEqual(status().tables,open.tables);

      const reopened=done(workspace('reopen-workspace.sql'));
      assert.match(reopened.err,/schema and privileges are the reviewed "installed" state: 51 functions, 20 tables, 15 triggers/);
      assert.equal(schemaSnapshot(),installed,'exactly the schema the predeployment left');
      onlyState('installed');
      assert.deepEqual(status().tables,open.tables);
      assert.deepEqual(frontendAnswers(),openAnswers);
      assert.equal(json(requests([{as:claims(ID.newcomer),sql:"public.pool_platform_commissioner_context('neighborhood-pickem')"}])[0]).workspace_access.role,'scorekeeper',
        'the role assigned before the Workspace was closed is in force again');
      stopped(workspace('reopen-workspace.sql'),/workspace_release_postcondition_failed/);
      assert.equal(schemaSnapshot(),installed);
    });

    // ---- the 512-entry limit through a close and a reopen ----------------------------------------------------------------
    // The standings read at most 512 active or eliminated entries of a season and refuse more. The Workspace's create_entry and
    // update_entry keep a season within that. Closing the Workspace puts the released create_entry back, which has none: so
    // close-workspace.sql puts the closed-state body of closed-functions.sql there instead (the released body plus the same guard).
    // Everything in the next subtest is rolled back; the one after it, at the end, commits (nothing runs after it).
    const C=claims(ID.commissioner),A=claims(ID.newcomer);
    const PLACES=`(SELECT count(*) FROM public.pool_platform_entries WHERE season_id='${own.season}' AND status IN ('active','eliminated'))`;
    // Entries added to bring the season to `target` places: owner-made fillers, never reachable by a browser.
    const fillerSql=target=>`INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name,status)
      SELECT '${own.season}','CAP-F'||(g+x.n),'Capacity filler '||(g+x.n),'active'
      FROM (SELECT count(*) AS n FROM public.pool_platform_entries WHERE season_id='${own.season}' AND entry_code LIKE 'CAP-F%') x,
           generate_series(1,GREATEST(0,${target}-${PLACES})) g`;
    const OFF='d0000000-0000-4000-8000-0000000000f1';
    const inactiveSql=`INSERT INTO public.pool_platform_entries(id,season_id,entry_code,display_name,status,updated_at)
      VALUES ('${OFF}','${own.season}','CAP-OFF','Capacity: an inactive entry','inactive','2020-01-01T00:00:00Z')`;
    const makeEntry=(as,code,{season=own.season,name=`Capacity ${code}`}={})=>({as,sql:`public.pool_platform_create_entry('${season}','${code}',${quote(name)})`});
    const reactivation=as=>({as,sql:`public.pool_platform_workspace_update_entry('${own.season}','${OFF}','Capacity: an inactive entry','active','2020-01-01T00:00:00Z','Capacity rehearsal: back in the pool')`});
    const plan=steps=>{const names=Object.keys(steps),results=requests(Object.values(steps));return Object.fromEntries(names.map((name,i)=>[name,results[i]]))};
    const creators='SELECT count(*) FROM public.pool_platform_workspace_entry_created';
    const places=`SELECT ${PLACES}`;
    // The standings the limit protects: they answer for a season of 512 and refuse one above it (standings_pool_too_large).
    const STANDINGS=`public.pool_platform_season_standings_snapshot('${own.pool}',2027)`;
    // A second season of the same pool, holding entries of its own: the limit is per season, not per pool.
    const SIBLING='e0000000-0000-4000-8000-0000000000a1';

    await t.test('the limit holds closed and open, for every kind of caller, and a refusal writes nothing',()=>{
      // One season brought to 510 places (three of them eliminated, as the standings count them) with an inactive and an archived
      // entry beside it, which they do not, then: two creations are admitted and the third is refused;
      // at 512 the same refusal for the commissioner and a Roster assistant alike (where either may add one), and the order in which
      // refusals come; who may not add an entry is told so, not that the season is full; a reactivation takes a place only where
      // it can be asked for; and a place that is freed is taken again.
      const capacity=({seasonStatus='active'}={})=>plan({
        ...(seasonStatus!=='active'?{status:{owner:`UPDATE public.pool_platform_seasons SET status='${seasonStatus}' WHERE id='${own.season}'`}}:{}),
        sibling:{owner:`INSERT INTO public.pool_platform_seasons(id,pool_id,season,status) VALUES ('${SIBLING}','${own.pool}',2026,'active')`},
        siblingEntries:{owner:`INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name,status)
          SELECT '${SIBLING}','CAP-X'||g,'Other season '||g,'active' FROM generate_series(1,6) g`},
        filled:{owner:fillerSql(510)},inactive:{owner:inactiveSql},
        eliminated:{owner:`UPDATE public.pool_platform_entries SET status='eliminated' WHERE season_id='${own.season}' AND entry_code IN ('CAP-F2','CAP-F3','CAP-F4')`},
        archived:{owner:`INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name,status) VALUES ('${own.season}','CAP-ARCH','Capacity: an archived entry','archived')`},
        promoted:{owner:`UPDATE public.pool_platform_workspace_staff SET role='assistant' WHERE pool_id='${own.pool}' AND auth_user_id='${ID.newcomer}'`},
        creatorsBefore:{owner:creators},placesBefore:{owner:places},
        first:makeEntry(C,'CAP-C1'),second:makeEntry(C,'CAP-C2'),third:makeEntry(C,'CAP-C3'),
        full:{owner:places},...(seasonStatus==='active'?{standings:{as:C,sql:STANDINGS}}:{}),
        duplicate:makeEntry(C,'CAP-C1'),badCode:makeEntry(C,'x'),badName:makeEntry(C,'CAP-C4',{name:''}),
        participant:makeEntry(claims(ID.one),'CAP-C5'),assistant:makeEntry(A,'CAP-C6'),otherTenant:makeEntry(C,'CAP-C7',{season:other.season}),
        anonymous:makeEntry(null,'CAP-C8'),
        reactivate:reactivation(C),reactivateByAssistant:reactivation(A),
        stillFull:{owner:places},creatorsAfter:{owner:creators},
        freed:{owner:`UPDATE public.pool_platform_entries SET status='inactive' WHERE season_id='${own.season}' AND entry_code='CAP-F1'`},
        afterFree:makeEntry(C,'CAP-C9'),fullAgain:makeEntry(C,'CAP-C10'),end:{owner:places}});
      const check=(r,state)=>{
        const open=state==='open';
        assert.deepEqual([r.placesBefore.value,r.full.value,r.stillFull.value,r.end.value],['510','512','512','512'],state);
        assert.deepEqual([json(r.first).entry_code,json(r.second).entry_code],['CAP-C1','CAP-C2'],state);
        // Capacity is decided after who may ask and what was asked, and before whether the code is taken.
        for(const name of ['third','duplicate'])refused(r[name],/^entry_limit_reached$/);
        refused(r.badCode,/^invalid_entry_code$/);refused(r.badName,/^invalid_entry_name$/);
        for(const name of ['participant','otherTenant'])refused(r[name],/^commissioner_required$/);
        refused(r.anonymous,/permission denied/);
        // A pool role opens nothing while the Workspace is closed, as before the Workspace existed; open, the Roster assistant is
        // authorized and is held to the same limit as the commissioner.
        refused(r.assistant,open?/^entry_limit_reached$/:/^commissioner_required$/);
        // Reactivating is a way to take a place too: only the Workspace's update_entry does it, and no browser can call that closed.
        for(const name of ['reactivate','reactivateByAssistant'])refused(r[name],open?/^entry_limit_reached$/:/permission denied/);
        // Entries made while closed have no creator on record, as none made before the Workspace existed; open, each has one.
        assert.equal(Number(r.creatorsAfter.value)-Number(r.creatorsBefore.value),open?2:0,`${state}: creator records`);
        assert.equal(json(r.afterFree).entry_code,'CAP-C9',`${state}: a place that was freed is taken again`);
        // The season's standings still answer at 512, which is the limit the guard keeps (see the control below for 513).
        if('standings' in r)assert.ok(Array.isArray(json(r.standings).entries??[]),`${state}: the standings answer at 512`);
        refused(r.fullAgain,/^entry_limit_reached$/);
      };
      check(capacity(),'open');
      done(workspace('close-workspace.sql'));onlyState('closed');
      check(capacity(),'closed');
      // The same again after a second close, which changes nothing, and after the way back.
      done(workspace('close-workspace.sql'));onlyState('closed');
      check(capacity(),'closed');
      done(workspace('reopen-workspace.sql'));onlyState('installed');
      check(capacity(),'open');
      // A season still in setup takes entries too (create_entry accepts setup and active): the limit does not depend on its status.
      check(capacity({seasonStatus:'setup'}),'open');
      done(workspace('close-workspace.sql'));onlyState('closed');
      check(capacity({seasonStatus:'setup'}),'closed');
      done(workspace('reopen-workspace.sql'));onlyState('installed');
      assert.equal(schemaSnapshot(),installed);
    });

    await t.test('closed, the limit needs no Workspace table or function; open, the Workspace body needs them (the control)',()=>{
      // Every table and function the Workspace owns is dropped inside a transaction that is rolled back. The closed body still admits
      // up to 512 and refuses the next, so the guard stands on the released tables and functions alone. With the Workspace open the
      // same transaction cannot add an entry at all: which is why the first result means something.
      const dropped=`DO $drop$ DECLARE r record; BEGIN
        FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                 WHERE n.nspname='public' AND c.relkind='r' AND c.relname LIKE 'pool\\_platform\\_workspace\\_%' LOOP
          EXECUTE format('DROP TABLE public.%I',r.relname); END LOOP;
        FOR r IN SELECT p.oid::regprocedure AS f FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
                 WHERE n.nspname='public' AND p.proname LIKE 'pool\\_platform\\_workspace\\_%' LOOP
          EXECUTE format('DROP FUNCTION %s',r.f); END LOOP;
      END $drop$`;
      const bare=()=>plan({dropped:{owner:dropped},filled:{owner:fillerSql(510)},
        first:makeEntry(C,'CAP-D1'),second:makeEntry(C,'CAP-D2'),third:makeEntry(C,'CAP-D3'),full:{owner:places},
        duplicate:makeEntry(C,'CAP-D1'),participant:makeEntry(claims(ID.one),'CAP-D4')});
      const control=bare();
      assert.equal(control.dropped.ok,true,control.dropped.error);
      refused(control.first,/does not exist/);
      done(workspace('close-workspace.sql'));onlyState('closed');
      const closed=bare();
      assert.equal(closed.dropped.ok,true,closed.dropped.error);
      assert.deepEqual([json(closed.first).entry_code,json(closed.second).entry_code,closed.full.value],['CAP-D1','CAP-D2','512']);
      refused(closed.third,/^entry_limit_reached$/);refused(closed.duplicate,/^entry_limit_reached$/);refused(closed.participant,/^commissioner_required$/);
      // A database closed by an earlier revision of close-workspace.sql has the released create_entry, with no guard. The verifier
      // refuses that state as closed, and running close-workspace.sql again brings it to the reviewed one.
      admin(fs.readFileSync(path.join(appDir,'ops/release/workspace/core-functions.sql'),'utf8').match(/^CREATE OR REPLACE FUNCTION public\.pool_platform_create_entry\([\s\S]*?^\$function\$;$/m)[0]);
      stopped(verify('closed'),/workspace_release_postcondition_failed: pool_platform_create_entry\(p_season_id uuid, p_entry_code text, p_display_name text\) is not the reviewed function/);
      stopped(workspace('reopen-workspace.sql'),/workspace_release_postcondition_failed: pool_platform_create_entry\(.*\) is not the reviewed function/);
      const unguarded=plan({filled:{owner:fillerSql(512)},extra:makeEntry(C,'CAP-D5'),standings:{as:C,sql:STANDINGS}});
      assert.equal(unguarded.extra.ok,true,'the released body has no limit: this is the hazard the closed-state body removes');
      refused(unguarded.standings,/standings_pool_too_large/);
      done(workspace('close-workspace.sql'));onlyState('closed');
      const guarded=plan({filled:{owner:fillerSql(512)},extra:makeEntry(C,'CAP-D5'),standings:{as:C,sql:STANDINGS}});
      refused(guarded.extra,/^entry_limit_reached$/);
      assert.ok(guarded.standings.ok,`the standings answer at 512: ${guarded.standings.error}`);
      done(workspace('reopen-workspace.sql'));onlyState('installed');
      assert.equal(schemaSnapshot(),installed);
    });

    // ---- isolation level ---------------------------------------------------------------------------------------------------
    // The guard counts under the statement's snapshot, taken after the season's lock. That is sound at READ COMMITTED, the default,
    // where every statement takes a new snapshot; a client transaction at REPEATABLE READ or SERIALIZABLE keeps the snapshot of its
    // first query, taken before it waited, and can count a season as it was. Where a place would be taken, both bodies (the
    // Workspace's, and the closed-state one) therefore allow READ COMMITTED only and refuse every other level, READ UNCOMMITTED too
    // (PostgreSQL runs it as READ COMMITTED but reports it by its own name), after authority, validation and the other refusals
    // that do not depend on the count, and before anything is locked or written. The next subtest is the sequential half of that;
    // the concurrent half, which is the defect itself, is in the committed subtest below.
    await t.test('a level other than READ COMMITTED is refused where a place would be taken, closed and open, and a refusal writes nothing',()=>{
      const isolated=(level)=>{
        const steps={filled:{owner:fillerSql(510)},inactive:{owner:inactiveSql},
          creatorsBefore:{owner:creators},placesBefore:{owner:places},
          create:makeEntry(C,'ISO-1'),invalid:makeEntry(C,'x'),badName:makeEntry(C,'ISO-2',{name:''}),
          participant:makeEntry(claims(ID.one),'ISO-3'),otherTenant:makeEntry(C,'ISO-4',{season:other.season}),anonymous:makeEntry(null,'ISO-5'),
          reactivate:reactivation(C),creatorsAfter:{owner:creators},placesAfter:{owner:places}};
        const names=Object.keys(steps),results=requests(Object.values(steps),{isolation:level});
        return Object.fromEntries(names.map((name,i)=>[name,results[i]]));
      };
      const check=(state)=>{
        const open=state==='open';
        for(const level of ['REPEATABLE READ','SERIALIZABLE','READ UNCOMMITTED']){
          const r=isolated(level),label=`${state}, ${level}`;
          assert.equal(r.filled.ok,true,r.filled.error);
          assert.equal(r.placesBefore.value,'510',label);
          // A creation, which always takes a place, is refused for its level; so is a reactivation where the Workspace is open.
          refused(r.create,/^unsupported_isolation_level$/);
          refused(r.reactivate,open?/^unsupported_isolation_level$/:/permission denied/);
          // Authority and validation come first, as at READ COMMITTED: the level is not asked about before who may ask and what.
          refused(r.invalid,/^invalid_entry_code$/);refused(r.badName,/^invalid_entry_name$/);
          for(const name of ['participant','otherTenant'])refused(r[name],/^commissioner_required$/);
          refused(r.anonymous,/permission denied/);
          assert.equal(r.placesAfter.value,'510',`${label}: a refusal wrote nothing`);
          assert.equal(r.creatorsAfter.value,r.creatorsBefore.value,`${label}: and recorded no creator`);
        }
        // READ COMMITTED, named and by default, takes the places that are left.
        for(const level of ['READ COMMITTED',null]){
          const r=isolated(level),label=`${state}, ${level??'default'}`;
          assert.equal(r.create.ok,true,`${label}: ${r.create.error}`);
          assert.equal(json(r.create).entry_code,'ISO-1',label);
          // The creation took the 511th place; open, the reactivation takes the 512th; closed, it is not callable.
          if(open){assert.equal(json(r.reactivate).changed,true,label);assert.equal(r.placesAfter.value,'512',label)}
          else{refused(r.reactivate,/permission denied/);assert.equal(r.placesAfter.value,'511',label)}
        }
      };
      check('open');
      done(workspace('close-workspace.sql'));onlyState('closed');
      check('closed');
      done(workspace('reopen-workspace.sql'));onlyState('installed');
      assert.equal(schemaSnapshot(),installed);
    });

    // Committed rows from here: the season ends full of filler. Once per run (the capacity does not depend on which original
    // invitation functions are installed); each PostgreSQL major has its own CI job.
    if(legacy==='retired')await t.test('simultaneous requests cannot outgrow the limit: open, closed, through a close and through a reopen',async()=>{
      const inactive=()=>one(`SELECT COALESCE(string_agg(entry_code,',' ORDER BY entry_code),'') FROM public.pool_platform_entries WHERE season_id='${own.season}' AND status='inactive'`).split(',').filter(Boolean);
      const setPlaces=target=>{
        const have=Number(one(places));
        if(have<target)one(fillerSql(target));
        if(have>target)one(`UPDATE public.pool_platform_entries SET status='inactive' WHERE id IN (SELECT id FROM public.pool_platform_entries
          WHERE season_id='${own.season}' AND status='active' AND entry_code LIKE 'CAP-%' ORDER BY entry_code DESC LIMIT ${have-target})`);
        assert.equal(Number(one(places)),target);
      };
      let serial=0;
      const make=(as,opts)=>session(as,`public.pool_platform_create_entry('${own.season}','CAP-S${++serial}','Capacity S${serial}')`,opts);
      const reactivate=(as,code,opts)=>session(as,`public.pool_platform_workspace_update_entry('${own.season}',
        '${one(`SELECT id FROM public.pool_platform_entries WHERE season_id='${own.season}' AND entry_code='${code}'`)}',
        '${one(`SELECT display_name FROM public.pool_platform_entries WHERE season_id='${own.season}' AND entry_code='${code}'`)}','active',
        '${one(`SELECT to_jsonb(updated_at)#>>'{}' FROM public.pool_platform_entries WHERE season_id='${own.season}' AND entry_code='${code}'`)}',
        'Capacity rehearsal: back in the pool')`,opts);
      // The first request takes its place and holds the season for three seconds; the rest start while it does and queue behind it.
      const crowd=async(starts,{hold=3,gap=600}={})=>{
        const first=starts[0]({holdSeconds:hold});
        await pause(gap);
        return Promise.all([first,...starts.slice(1).map(start=>start({}))]);
      };
      const tally=results=>({ok:results.filter(r=>r.ok).length,full:results.filter(r=>r.refusal==='entry_limit_reached').length,
        other:results.filter(r=>!r.ok&&r.refusal!=='entry_limit_reached').map(r=>r.refusal)});
      const text=results=>results.map(r=>r.out.trim()).join(' | ');
      // Whoever holds the season's lock key keeps a creation waiting, whichever body answers: the closed-state body takes the very key the
      // Workspace body takes, so a creation in flight across a close or a reopen is one place in one queue. A bare session holds that key
      // for 2.5 seconds; a creation at a full season (nothing can be written) must be refused only after it lets go.
      const keyHeldFor=seconds=>new Promise(resolve=>{
        const child=spawn('psql',[neondbUrl(),'-X','-q','-A','-t','-f','-'],{cwd:appDir});
        child.on('close',resolve);
        child.stdin.end(`BEGIN;\nSELECT pg_advisory_xact_lock(hashtextextended('pool_platform_entries:${own.season}',0));\nSELECT pg_sleep(${seconds});\nCOMMIT;\n`);
      });
      const waitsForTheSeasonKey=async state=>{
        assert.equal(Number(one(places)),512,`${state}: the season is full`);
        const holding=keyHeldFor(2.5);
        await pause(700);
        const started=performance.now();
        const refused=await make(C);
        await holding;
        assert.equal(refused.refusal,'entry_limit_reached',`${state}: ${refused.out}`);
        assert.ok(refused.finished-started>1200,`${state}: the creation was answered after ${Math.round(refused.finished-started)} ms: it did not wait for the season's lock key`);
      };
      const entries="SELECT count(*)||':'||md5(COALESCE(string_agg(to_jsonb(e)::text,'|' ORDER BY e.id::text),'')) FROM public.pool_platform_entries e";
      // The Roster assistant of the scenarios above, kept for good here: authorized while the Workspace is open, nothing while closed.
      const revision=one(`SELECT revision FROM public.pool_platform_workspace_staff WHERE pool_id='${own.pool}' AND auth_user_id='${ID.newcomer}'`);
      assert.equal(json(requests([{as:C,sql:`public.pool_platform_workspace_set_staff('${own.pool}','${ID.newcomer}',NULL,'assistant',${revision})`}],{commit:true})[0]).changed,true);

      // Open, as the control: two places, four creations, two by each account: exactly two are admitted.
      setPlaces(510);
      let results=await crowd([o=>make(C,o),o=>make(A,o),o=>make(C,o),o=>make(A,o)]);
      assert.deepEqual(tally(results),{ok:2,full:2,other:[]},text(results));
      assert.equal(Number(one(places)),512);

      // Closed: the same crowd, by the commissioner alone. Two places, four creations: exactly two. A Roster assistant and a
      // participant, who may not add entries, are refused at once: not queued behind the creation that holds the season.
      done(workspace('close-workspace.sql'));onlyState('closed');
      setPlaces(510);
      const held=make(C,{holdSeconds:3});
      await pause(600);
      const strangers=[make(A),make(claims(ID.one))];
      const queued=[make(C),make(C),make(C)];
      const [holder,...rest]=await Promise.all([held,...strangers,...queued]);
      const [byAssistant,byParticipant,...admitted]=rest;
      for(const result of [byAssistant,byParticipant]){
        assert.equal(result.refusal,'commissioner_required',result.out);
        assert.ok(holder.finished-result.finished>1000,`refused ${Math.round(holder.finished-result.finished)} ms before the creation that held the season committed; authority is checked before the lock`);
      }
      assert.deepEqual(tally([holder,...admitted]),{ok:2,full:2,other:[]},text([holder,...admitted]));
      assert.equal(Number(one(places)),512);
      // Closed and full: six creations at once are all told so, and nothing is written.
      const full=one(entries);
      results=await Promise.all([1,2,3,4,5,6].map(()=>make(C)));
      assert.deepEqual(tally(results),{ok:0,full:6,other:[]},text(results));
      assert.equal(one(entries),full,'a refusal wrote nothing');
      await waitsForTheSeasonKey('closed');
      assert.equal(one(entries),full,'nor did waiting');
      // One place is freed: of four creations arriving together, exactly one takes it.
      setPlaces(511);
      results=await crowd([o=>make(C,o),o=>make(C,o),o=>make(C,o),o=>make(C,o)]);
      assert.deepEqual(tally(results),{ok:1,full:3,other:[]},text(results));
      assert.equal(Number(one(places)),512);

      // Reopened with the season full: creations and reactivations alike are refused.
      done(workspace('reopen-workspace.sql'));onlyState('installed');
      const beforeRefusals=one(entries);
      results=await Promise.all([make(C),make(A),reactivate(C,inactive()[0]),reactivate(A,inactive()[1])]);
      assert.deepEqual(tally(results),{ok:0,full:4,other:[]},text(results));
      assert.equal(one(entries),beforeRefusals,'a refusal wrote nothing');
      await waitsForTheSeasonKey('open');
      assert.equal(one(entries),beforeRefusals,'nor did waiting');
      // Two places are freed: three creations and three reactivations arrive together, and exactly two are admitted, whichever they are.
      setPlaces(510);
      const [firstOff,secondOff,thirdOff]=inactive();
      const createdBefore=Number(one(creators));
      results=await crowd([o=>make(C,o),o=>make(A,o),o=>make(C,o),o=>reactivate(C,firstOff,o),o=>reactivate(A,secondOff,o),o=>reactivate(C,thirdOff,o)]);
      assert.deepEqual(tally(results),{ok:2,full:4,other:[]},text(results));
      assert.doesNotMatch(text(results),/deadlock/i);
      assert.equal(Number(one(places)),512);
      assert.equal(Number(one(creators))-createdBefore,results.slice(0,3).filter(r=>r.ok).length,'a creator record for each admitted creation, and for no other');

      // A close and a reopen while creations are in flight. A creation holds the season; three more queue behind it; and the script
      // starts meanwhile. It waits for the creation that is writing, then runs; the creations that were queued are answered by
      // whichever body is in place when they run. Three places, four creations: exactly three, whatever the order, and no deadlock.
      for(const [script,state] of [['close-workspace.sql','closed'],['reopen-workspace.sql','installed']]){
        setPlaces(509);
        const writing=make(C,{holdSeconds:3});
        await pause(600);
        const waiting=[make(C),make(C),make(C)];
        const switching=pause(400).then(()=>workspaceAsync(script));
        const outcome=await Promise.all([writing,...waiting]);
        const switched=await switching;
        assert.equal(switched.code,0,switched.err);
        assert.deepEqual(tally(outcome),{ok:3,full:1,other:[]},`${script}: ${text(outcome)}`);
        assert.doesNotMatch(text(outcome)+switched.err,/deadlock/i);
        assert.equal(Number(one(places)),512);
        onlyState(state);
      }

      // The defect itself, on real concurrent sessions: a client transaction at REPEATABLE READ or SERIALIZABLE that took its snapshot
      // BEFORE it waited for the season's lock, behind a creation that takes the last place. Counting under that snapshot it would see
      // 511 and take a 513th place. Open and closed alike (the statements are the same in both bodies): it is refused for its level, the
      // season holds 512, and the same choreography at READ COMMITTED is told the season is full. Reactivation too, where it can be asked.
      const behindTheLastPlace=async(state,level,{reactivation=false}={})=>{
        setPlaces(511);
        const off=reactivation?inactive()[0]:null;
        const holder=make(C,{holdSeconds:2});
        await pause(600);
        const late=reactivation?reactivate(C,off,{level}):make(C,{level});
        const [held,second]=await Promise.all([holder,late]);
        assert.equal(held.ok,true,`${state}: ${held.out}`);
        assert.equal(Number(one(places)),512,`${state}, ${level}${reactivation?', reactivating':''}: the season holds exactly its capacity (${second.out.trim()})`);
        return second;
      };
      for(const state of ['installed','closed']){
        if(state==='closed'){done(workspace('close-workspace.sql'));onlyState('closed')}
        const before=one(entries);
        for(const level of ['REPEATABLE READ','SERIALIZABLE']){
          const late=await behindTheLastPlace(state,level);
          assert.equal(late.refusal,'unsupported_isolation_level',`${state}, ${level}: ${late.out}`);
        }
        if(state==='installed'){
          const again=await behindTheLastPlace(state,'REPEATABLE READ',{reactivation:true});
          assert.equal(again.refusal,'unsupported_isolation_level',`${state}, REPEATABLE READ, reactivating: ${again.out}`);
        }
        const control=await behindTheLastPlace(state,'READ COMMITTED');
        assert.equal(control.refusal,'entry_limit_reached',`${state}, READ COMMITTED: ${control.out}`);
        assert.notEqual(one(entries),before,'the holders took their places');
      }
      done(workspace('reopen-workspace.sql'));onlyState('installed');
    });
  });
}
