// A season never holds more than the 512 active or eliminated entries the standings can read, however the requests that add
// entries arrive: several creations together, a creation against reactivations, and a mixed crowd. Real PostgreSQL sessions,
// each its own transaction, started together; the first holds its locks for two seconds so the others are certain to be
// waiting behind it. Without the per-season lock taken by create_entry and by update_entry (20261126_commissioner_workspace_
// capacity_and_staff_consent.sql) every request here would count the same number and all of them would be admitted.
//
// This file runs with the Workspace open, on the fixture schema the migrations leave. The same limit with the Workspace
// closed (ops/release/workspace/closed-functions.sql, which close-workspace.sql installs), after it is reopened, and while a
// close or a reopen runs with creations in flight is proved on the release-shaped database, with the release scripts as the
// operator runs them, by tests/workspace-release-rehearsal.test.mjs (PostgreSQL 18 and 17 in CI).
//
// Opt-in, because it loads the fixtures that create cluster-level roles (authenticated, anonymous) and so must not share a
// server with a suite that creates them itself. CI runs it in the sql-security-fixtures job, which expects such a server:
//   POOL_PLATFORM_TEST_CAPACITY=1 PGHOST=127.0.0.1 PGUSER=postgres ... node --test tests/workspace-capacity-concurrency.test.mjs
// Needs a PostgreSQL the PG* variables name (a loopback or socket host only; the database pool_e2e_capacity is dropped and
// created). Skipped otherwise, so npm test never touches a server.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {assertLocalDatabaseHost} from './e2e/e2e-server.mjs';

const here=import.meta.dirname;
const database='pool_e2e_capacity';
const admin=process.env.PGDATABASE||'postgres';
const SKIP=process.env.POOL_PLATFORM_TEST_CAPACITY==='1'&&process.env.PGHOST?false:'set POOL_PLATFORM_TEST_CAPACITY=1 and the PG* variables of a disposable loopback PostgreSQL';
const POOL='b0000000-0000-4000-8000-000000000001',SEASON='c0000000-0000-4000-8000-000000000001';
const psql=(db,args,input)=>execFileSync('psql',['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-d',db,...args],{encoding:'utf8',input,stdio:['pipe','pipe','pipe']});
const sql=text=>psql(database,['-c',text]).trim();
const count=()=>Number(sql(`SELECT count(*) FROM public.pool_platform_entries WHERE season_id='${SEASON}' AND status IN ('active','eliminated')`));

function prepare(){
  assertLocalDatabaseHost();
  psql(admin,['-c',`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`,'-c',`CREATE DATABASE ${database}`]);
  psql(database,['-f',path.join(here,'e2e/final-results-e2e-db-fixture.sql')]);
  psql(database,['-f',path.join(here,'fixtures/deployed/qa-submission-paths-20261112.sql')]);
  psql(database,['-f',path.join(here,'fixtures/commissioner-workspace-schema.sql')]);
  // Two accounts that may add entries: the commissioner, and a Roster assistant.
  sql(`INSERT INTO public.pool_platform_workspace_staff(pool_id,auth_user_id,role,revision) VALUES ('${POOL}','workspace_helper','assistant',1)`);
}
// The season at `active` active entries (3 exist) and `inactive` inactive ones.
function season({active,inactive=0}){
  sql(`INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name,status)
       SELECT '${SEASON}','F'||g,'Filler '||g,'active' FROM generate_series(1,${active-3}) g`);
  if(inactive)sql(`INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name,status)
       SELECT '${SEASON}','I'||g,'Inactive '||g,'inactive' FROM generate_series(1,${inactive}) g`);
}
const entryId=code=>sql(`SELECT id FROM public.pool_platform_entries WHERE season_id='${SEASON}' AND entry_code='${code}'`);
const version=code=>sql(`SELECT to_jsonb(updated_at)#>>'{}' FROM public.pool_platform_entries WHERE season_id='${SEASON}' AND entry_code='${code}'`);

// One request as the Data API makes it: its own transaction (at the isolation level named, if any) as an authenticated subject, held
// open for holdSeconds after its statement. The first query of the transaction, the one that carries the identity, fixes the snapshot
// a REPEATABLE READ or SERIALIZABLE client then keeps while it waits for the season's lock. Resolves with what the statement answered or refused (the first ERROR, if any), and when it finished.
function request(subject,statement,{holdSeconds=0,level=null}={}){
  const script=['\\set VERBOSITY terse',`BEGIN${level?` ISOLATION LEVEL ${level}`:''};`,'SET LOCAL ROLE authenticated;',`SELECT set_config('test.uid','${subject}',true);`,
    `SELECT (${statement})::text;`,...(holdSeconds?[`SELECT pg_sleep(${holdSeconds});`]:[]),'COMMIT;'].join('\n');
  return new Promise(resolve=>{
    const child=spawn('psql',['-X','-q','-A','-t','-d',database,'-f','-'],{env:process.env});
    let out='';child.stdout.on('data',c=>{out+=c});child.stderr.on('data',c=>{out+=c});
    child.on('close',()=>{
      const refused=/ERROR:\s+(\S+)/.exec(out);
      resolve({ok:!refused,refusal:refused?refused[1]:null,out,finished:performance.now()});
    });
    child.stdin.end(script);
  });
}
const create=(subject,code,opts)=>request(subject,`public.pool_platform_create_entry('${SEASON}','${code}','Entry ${code}')`,opts);
const reactivate=(subject,code)=>request(subject,`public.pool_platform_workspace_update_entry('${SEASON}','${entryId(code)}','Entry ${code}','active','${version(code)}','Back in the pool')`);
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const tally=results=>({ok:results.filter(r=>r.ok).length,full:results.filter(r=>r.refusal==='entry_limit_reached').length,
  other:results.filter(r=>!r.ok&&r.refusal!=='entry_limit_reached').map(r=>/ERROR:.*/.exec(r.out)?.[0]??r.out.trim())});

test('several creations arriving together take only the places that are left',{skip:SKIP},async()=>{
  prepare();season({active:510});
  // Two places are free. The first request holds the season for two seconds; three more arrive while it does.
  const first=create('commish_alpha','N1',{holdSeconds:2});
  await pause(300);
  const others=[create('workspace_helper','N2'),create('commish_alpha','N3'),create('workspace_helper','N4')];
  const results=await Promise.all([first,...others]);
  assert.deepEqual(tally(results),{ok:2,full:2,other:[]},results.map(r=>r.out.trim()).join(' | '));
  assert.equal(count(),512,'the season holds exactly its capacity');
  assert.equal(sql(`SELECT count(*) FROM public.pool_platform_workspace_entry_created`),'2','each admitted creation was recorded, each refused one left nothing');
});

test('a creation and reactivations arriving together share the last place',{skip:SKIP},async()=>{
  prepare();season({active:511,inactive:3});
  const first=create('commish_alpha','B1',{holdSeconds:2});
  await pause(300);
  const results=await Promise.all([first,reactivate('commish_alpha','I1'),reactivate('workspace_helper','I2'),reactivate('commish_alpha','I3')]);
  assert.deepEqual(tally(results),{ok:1,full:3,other:[]},results.map(r=>r.out.trim()).join(' | '));
  assert.equal(count(),512);
  // The other way round: a reactivation holds the lock; the creations behind it find the place gone.
  prepare();season({active:511,inactive:2});
  const held=request('commish_alpha',`public.pool_platform_workspace_update_entry('${SEASON}','${entryId('I1')}','Entry I1','active','${version('I1')}','Back in the pool')`,{holdSeconds:2});
  await pause(300);
  const behind=await Promise.all([held,create('workspace_helper','B2'),create('commish_alpha','B3'),reactivate('commish_alpha','I2')]);
  assert.deepEqual(tally(behind),{ok:1,full:3,other:[]},behind.map(r=>r.out.trim()).join(' | '));
  assert.equal(count(),512);
});

test('a full season refuses what would add a place; deactivating is not queued behind a creation and frees one',{skip:SKIP},async()=>{
  prepare();season({active:512,inactive:1});
  const deactivate=code=>request('commish_alpha',`public.pool_platform_workspace_update_entry('${SEASON}','${entryId(code)}','Entry ${code}','inactive','${version(code)}','Leaves the pool')`);
  // At capacity, a creation and a reactivation are told so, at once and together.
  const refused=await Promise.all([reactivate('commish_alpha','I1'),create('workspace_helper','C1')]);
  assert.deepEqual(refused.map(r=>r.refusal),['entry_limit_reached','entry_limit_reached'],refused.map(r=>r.out.trim()).join(' | '));
  assert.equal(count(),512);
  // One place is opened; a creation takes it and holds the season. A deactivation sent meanwhile is answered before that
  // creation commits: it asks for no place, so it takes no turn in the queue for them.
  const opened=await deactivate('F1');
  assert.equal(opened.ok,true,opened.out);
  const holder=create('commish_alpha','C2',{holdSeconds:2});
  await pause(300);
  const [held,leaving]=await Promise.all([holder,deactivate('F2')]);
  assert.equal(held.ok,true,held.out);
  assert.equal(leaving.ok,true,leaving.out);
  assert.ok(held.finished-leaving.finished>1000,`the deactivation was answered ${Math.round(held.finished-leaving.finished)} ms before the creation committed; it should not have waited for it`);
  assert.equal(count(),511,'512, less F1 and F2, plus C2');
  // 511 are active: one place is left, and of three requests arriving together exactly one takes it.
  const after=await Promise.all([create('workspace_helper','C3'),create('commish_alpha','C4'),create('workspace_helper','C5')]);
  assert.deepEqual(tally(after),{ok:1,full:2,other:[]},after.map(r=>r.out.trim()).join(' | '));
  assert.equal(count(),512);
});

test('a crowd mixing creations, reactivations, deactivations and renames neither deadlocks nor overfills',{skip:SKIP},async()=>{
  prepare();season({active:508,inactive:8});
  const rename=code=>request('workspace_helper',`public.pool_platform_workspace_update_entry('${SEASON}','${entryId(code)}','Renamed ${code}','active','${version(code)}','Rename in the crowd')`);
  const deactivate=code=>request('commish_alpha',`public.pool_platform_workspace_update_entry('${SEASON}','${entryId(code)}','Entry ${code}','inactive','${version(code)}','Leaves in the crowd')`);
  const crowd=[create('commish_alpha','D1',{holdSeconds:1}),create('workspace_helper','D2'),create('commish_alpha','D3'),
    reactivate('commish_alpha','I1'),reactivate('workspace_helper','I2'),reactivate('commish_alpha','I3'),
    deactivate('F10'),deactivate('F11'),rename('F20'),rename('F21'),create('workspace_helper','D4'),reactivate('commish_alpha','I4')];
  const results=await Promise.all(crowd);
  const text=results.map(r=>r.out).join('\n');
  assert.doesNotMatch(text,/deadlock/i);
  assert.ok(count()<=512,`the season holds ${count()}`);
  assert.deepEqual(tally(results).other,[],'every request was either admitted or told the season is full');
  // What the season holds is what it started with, plus what was admitted, less what left: nothing admitted twice or lost.
  const admitted=indices=>indices.filter(i=>results[i].ok).length;
  const created=Number(sql(`SELECT count(*) FROM public.pool_platform_workspace_entry_created`));
  assert.equal(created,admitted([0,1,2,10]),'a creation record for each admitted creation, and for no other');
  assert.equal(count(),508+created+admitted([3,4,5,11])-admitted([6,7]),'what is counted is what was admitted, less what was deactivated');
});

// ---- isolation level ---------------------------------------------------------------------------------------------------------
// The guard counts under the statement's snapshot, taken after the season's lock. At READ COMMITTED, the default, every statement
// takes a new snapshot, so a request that waited for the lock sees what the one before it committed. A transaction at REPEATABLE
// READ or SERIALIZABLE keeps the snapshot of its first query, taken BEFORE it waited, and so can count a season as it was and take
// a place that is gone. The guard therefore allows READ COMMITTED only, where a place would be taken, and refuses every other level
// (unsupported_isolation_level), READ UNCOMMITTED included: PostgreSQL runs it as READ COMMITTED but reports it by its own name, and the
// one level that is proved is the one that is allowed. These sessions are the choreography that exposed it: the first holds the
// season's lock and commits the last place; the second opened its transaction, at the level named, before that, and asks for a place
// while it waits.
const LEVELS=['REPEATABLE READ','SERIALIZABLE','READ UNCOMMITTED'];

test('at any level but READ COMMITTED a creation behind the last place is refused, not admitted; at READ COMMITTED it is told the season is full',{skip:SKIP},async()=>{
  for(const level of LEVELS){
    prepare();season({active:511});
    const first=create('commish_alpha','H1',{holdSeconds:2});
    await pause(300);
    const [held,late]=await Promise.all([first,create('workspace_helper','R1',{level})]);
    assert.equal(held.ok,true,held.out);
    assert.equal(count(),512,`${level}: the season holds exactly its capacity (${late.out.trim()})`);
    assert.equal(late.refusal,'unsupported_isolation_level',`${level}: ${late.out}`);
    assert.equal(sql(`SELECT count(*) FROM public.pool_platform_workspace_entry_created`),'1',`${level}: the refused creation left no record`);
  }
  // The same choreography at the supported level, named and by default: the second request's snapshot is new for every statement,
  // so it counts 512.
  for(const level of ['READ COMMITTED',null]){
    prepare();season({active:511});
    const first=create('commish_alpha','H1',{holdSeconds:2});
    await pause(300);
    const [held,late]=await Promise.all([first,create('workspace_helper','R1',{level})]);
    assert.equal(held.ok,true,held.out);
    assert.equal(late.refusal,'entry_limit_reached',`${level??'default'}: ${late.out}`);
    assert.equal(count(),512,`${level??'default'}: the season holds exactly its capacity`);
  }
});

test('at any level but READ COMMITTED a reactivation behind the last place is refused, not admitted',{skip:SKIP},async()=>{
  for(const level of LEVELS){
    prepare();season({active:511,inactive:2});
    const first=create('commish_alpha','H1',{holdSeconds:2});
    await pause(300);
    const [held,late]=await Promise.all([first,request('workspace_helper',`public.pool_platform_workspace_update_entry('${SEASON}','${entryId('I1')}','Entry I1','active','${version('I1')}','Back in the pool')`,{level})]);
    assert.equal(held.ok,true,held.out);
    assert.equal(count(),512,`${level}: the season holds exactly its capacity (${late.out.trim()})`);
    assert.equal(late.refusal,'unsupported_isolation_level',`${level}: ${late.out}`);
    assert.equal(sql(`SELECT status FROM public.pool_platform_entries WHERE season_id='${SEASON}' AND entry_code='I1'`),'inactive',`${level}: the entry stayed inactive`);
  }
  prepare();season({active:511,inactive:2});
  const first=create('commish_alpha','H1',{holdSeconds:2});
  await pause(300);
  const [held,late]=await Promise.all([first,request('workspace_helper',`public.pool_platform_workspace_update_entry('${SEASON}','${entryId('I1')}','Entry I1','active','${version('I1')}','Back in the pool')`,{level:'READ COMMITTED'})]);
  assert.equal(held.ok,true,held.out);
  assert.equal(late.refusal,'entry_limit_reached',late.out);
  assert.equal(count(),512);
});

test('an unsupported level is refused only where a place would be taken, after authority, and a refusal writes nothing',{skip:SKIP},async()=>{
  prepare();season({active:510,inactive:1});
  const rename=(code,level)=>request('commish_alpha',`public.pool_platform_workspace_update_entry('${SEASON}','${entryId(code)}','Renamed ${code}','active','${version(code)}','Rename at ${level}')`,{level});
  const deactivate=(code,level)=>request('commish_alpha',`public.pool_platform_workspace_update_entry('${SEASON}','${entryId(code)}','Entry ${code}','inactive','${version(code)}','Leaves at ${level}')`,{level});
  for(const level of LEVELS){
    const before=sql(`SELECT count(*)||':'||md5(COALESCE(string_agg(to_jsonb(e)::text,'|' ORDER BY e.id::text),'')) FROM public.pool_platform_entries e`);
    const refused=await Promise.all([create('commish_alpha',`Z${level.length}`,{level}),request('commish_alpha',`public.pool_platform_workspace_update_entry('${SEASON}','${entryId('I1')}','Entry I1','active','${version('I1')}','Back in the pool')`,{level})]);
    assert.deepEqual(refused.map(r=>r.refusal),['unsupported_isolation_level','unsupported_isolation_level'],`${level}: ${refused.map(r=>r.out.trim()).join(' | ')}`);
    assert.equal(sql(`SELECT count(*)||':'||md5(COALESCE(string_agg(to_jsonb(e)::text,'|' ORDER BY e.id::text),'')) FROM public.pool_platform_entries e`),before,`${level}: a refusal wrote nothing`);
    // Who may not add an entry is told so, as at READ COMMITTED: the level is not asked about before authority.
    const stranger=await create('nobody_here',`Y${level.length}`,{level});
    assert.equal(stranger.refusal,'commissioner_required',`${level}: ${stranger.out}`);
    // A request that asks for no place is not affected: a rename and a deactivation go through.
    const renamed=await rename('F1',level);assert.equal(renamed.ok,true,`${level}: ${renamed.out}`);
    const left=await deactivate('F2',level);assert.equal(left.ok,true,`${level}: ${left.out}`);
    // Put the season back.
    sql(`UPDATE public.pool_platform_entries SET status='active' WHERE season_id='${SEASON}' AND entry_code='F2'`);
  }
  // READ COMMITTED, named and by default, takes the places that are left.
  const one=await create('commish_alpha','OK1',{level:'READ COMMITTED'});
  const two=await create('workspace_helper','OK2');
  assert.deepEqual([one.ok,two.ok],[true,true],`${one.out} | ${two.out}`);
  assert.equal(count(),512);
});
