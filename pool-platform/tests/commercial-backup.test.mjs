// W1, without a database: the production pin, the hold, every target rule, the configuration's guards, and the
// phone route (request parsing, answers, one run per look, the LaunchAgent). The whole run against a disposable
// PostgreSQL is tests/backup/commercial-backup.suite.mjs (opt-in, like the portable backup's suite).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {APPLICATION_SCHEMAS} from '../ops/backup/backup-core.mjs';
import {CONFIRMATION,EXIT,HOLD_RECORD,MAX_AUTHORIZATION_DAYS,PRODUCTION,STORE_FOLDER,ageRecipientCount,backupRoleScript,detectStoreFolder,
  holdDecision,loadConfig,parseArguments,passFileStatus,productionSourceEnv,runCommercialBackup,targetProblems,validateConfig} from '../ops/backup/commercial-backup.mjs';
import {FORM,OPERATIONS,REQUEST_TITLE,acquireLock,formField,parseRequest,pollOnce,refusalText,resultText,runClaimed,scrubForGitHub}
  from '../ops/backup/backup-requests.mjs';
import {TARGETS} from '../alerts-sender/release-targets.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const backupDir=path.join(here,'../ops/backup');
const KEEPER='age1qyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqszqgpqyqs3290gq';
const temp=prefix=>fs.mkdtempSync(path.join(os.tmpdir(),prefix));
const has=command=>spawnSync(command,['--version'],{stdio:'ignore'}).status===0;

test('production is pinned to the one Commercial branch the release targets name, on its direct endpoint',()=>{
  const db=TARGETS.production.database;
  assert.deepEqual([PRODUCTION.project,PRODUCTION.branch,PRODUCTION.endpoint,PRODUCTION.host,PRODUCTION.database],
    [db.projectId,db.branchId,db.endpointId,db.host,db.database]);
  assert.ok(PRODUCTION.host.startsWith(`${PRODUCTION.endpoint}.`)&&!PRODUCTION.host.includes('-pooler'),'direct, not pooled: a pooler cannot share a snapshot');
  assert.equal(PRODUCTION.role,'pool_platform_backup');
  assert.equal(STORE_FOLDER,'Commercial Pool Backups');
});

test('the caller\'s environment cannot redirect a production export: only the password file location is kept',()=>{
  const env=productionSourceEnv({PATH:'/bin',HOME:'/home/x',PGPASSFILE:'/home/x/.pgpass',PGHOST:'evil.example',PGHOSTADDR:'10.0.0.1',PGUSER:'neondb_owner',
    PGPASSWORD:'never-used',PGSERVICE:'other',PGSERVICEFILE:'/tmp/s',PGOPTIONS:'-c default_transaction_read_only=off',DATABASE_URL:'postgres://x',PGDATABASE:'other'});
  assert.equal(env.PGHOST,PRODUCTION.host);assert.equal(env.PGUSER,'pool_platform_backup');assert.equal(env.PGDATABASE,'neondb');
  assert.equal(env.PGSSLMODE,'verify-full');assert.equal(env.PGPASSFILE,'/home/x/.pgpass');
  for(const name of ['PGPASSWORD','PGHOSTADDR','PGSERVICE','PGSERVICEFILE','PGOPTIONS','DATABASE_URL'])assert.equal(env[name],undefined,name);
});

const authorized=(at,until)=>({schema:HOLD_RECORD.schema,scope:HOLD_RECORD.scope,state:'AUTHORIZED',authorization:{by:'r88510179-collab',at,expires_at:until}});
test('the hold: HOLD, an unknown record or a window that does not include now refuses; only a bounded authorization lets an export start',()=>{
  const now=new Date('2026-11-29T12:00:00Z');
  const hold={schema:HOLD_RECORD.schema,scope:HOLD_RECORD.scope,state:'HOLD',since:'2026-10-30',authorization:null};
  assert.deepEqual([holdDecision(hold,now).authorized,holdDecision(hold,now).reason],[false,'on hold since 2026-10-30']);
  assert.equal(holdDecision(null,now).authorized,false);
  assert.equal(holdDecision({...hold,scope:'personal-export'},now).authorized,false);
  assert.equal(holdDecision({...hold,state:'authorized'},now).authorized,false,'states are exact');
  const ok=holdDecision(authorized('2026-11-29T00:00:00Z','2026-12-01T00:00:00Z'),now);
  assert.equal(ok.authorized,true);assert.match(ok.reason,/^authorized by r88510179-collab until 2026-12-01T00:00:00\.000Z$/);
  assert.match(holdDecision(authorized('2026-11-20T00:00:00Z','2026-11-29T11:59:59Z'),now).reason,/expired/);
  assert.match(holdDecision(authorized('2026-11-30T00:00:00Z','2026-12-01T00:00:00Z'),now).reason,/not started/);
  assert.match(holdDecision(authorized('2026-11-01T00:00:00Z','2026-12-03T00:00:00Z'),now).reason,new RegExp(`at most ${MAX_AUTHORIZATION_DAYS} days`));
  const bad=authorized('2026-11-29T00:00:00Z','2026-12-01T00:00:00Z');bad.authorization.by='someone <img src=x>';
  assert.match(holdDecision(bad,now).reason,/incomplete/);
});

test('a production run is refused before any connection: without the confirmation, and while the hold stands',async()=>{
  const evidenceDir=temp('w1-evidence-');
  try{
    const common={target:'production',keeperRecipients:[KEEPER],storeDir:path.join(evidenceDir,STORE_FOLDER),evidenceDir,binDir:null,
      drill:{mode:'loopback',env:{PGHOST:'127.0.0.1'}},env:{PATH:process.env.PATH,HOME:os.homedir()}};
    let reads=0;
    const unconfirmed=await runCommercialBackup({...common,confirmation:'yes',readHold:async()=>{reads++;return null}});
    assert.deepEqual([unconfirmed.result,unconfirmed.exitCode,reads],['REFUSED',EXIT.REFUSED,0]);
    const held=await runCommercialBackup({...common,confirmation:CONFIRMATION,
      readHold:async()=>({schema:HOLD_RECORD.schema,scope:HOLD_RECORD.scope,state:'HOLD',since:'2026-10-30',authorization:null})});
    assert.deepEqual([held.result,held.exitCode],['HOLD',EXIT.HOLD]);
    assert.deepEqual(held.evidence.steps.map(s=>[s.step,s.status]),[['request','PASS'],['hold','FAIL']],'nothing after the hold ran');
    assert.match(held.evidence.error,/production export refused: on hold since 2026-10-30/);
    const unreadable=await runCommercialBackup({...common,confirmation:CONFIRMATION,readHold:async()=>{throw new Error('HTTP 404')}});
    assert.equal(unreadable.result,'HOLD');assert.match(unreadable.evidence.error,/cannot be read .* so the hold stands/);
    assert.equal(JSON.parse(fs.readFileSync(held.evidenceFile,'utf8')).result,'HOLD');
    assert.equal(fs.statSync(held.evidenceFile).mode&0o777,0o600);
  }finally{fs.rmSync(evidenceDir,{recursive:true,force:true})}
});

const goodFacts=()=>({project:PRODUCTION.project,branch:PRODUCTION.branch,endpoint:PRODUCTION.endpoint,version:'18.7',major:18,database:'neondb',
  user:'pool_platform_backup',read_only:'on',role:{login:true,bypassrls:true,superuser:false,createdb:false,createrole:false,replication:false,memberships:0},
  schemas:[{schema:'neon_auth',tables:9},{schema:'pool_platform_private',tables:1},{schema:'public',tables:14}],unreadable:[],writable:[],provider_secrets:[]});
const production={kind:'production',role:'pool_platform_backup',database:'neondb'};
test('the target rules: production as it is today passes; each deviation is named',()=>{
  assert.deepEqual(targetProblems(goodFacts(),production),[]);
  const problem=(change,pattern,expected=production)=>{
    const facts=goodFacts();change(facts);
    const found=targetProblems(facts,expected);
    assert.ok(found.some(line=>pattern.test(line)),`${pattern} in ${JSON.stringify(found)}`);
  };
  problem(f=>{f.branch='br-other'},/not Commercial production: the server says branch br-other/);
  problem(f=>{f.project='shy-sea-71585123'},/says project shy-sea-71585123/);
  problem(f=>{f.endpoint='ep-other'},/says endpoint ep-other/);
  problem(f=>{f.major=17},/PostgreSQL 17, expected 18/);
  problem(f=>{f.user='neondb_owner'},/connected as neondb_owner, expected the backup role/);
  problem(f=>{f.role.superuser=true},/exactly the attributes backup-role\.sql gives/);
  problem(f=>{f.role.memberships=1},/no memberships/);
  problem(f=>{f.read_only='off'},/not read-only/);
  problem(f=>{f.writable=['public.pool_platform_pools']},/could write to public\.pool_platform_pools/);
  problem(f=>{f.provider_secrets=['session']},/could read Neon Auth's session/);
  problem(f=>{f.unreadable=['public.pool_platform_workspace_staff']},/a table was added after the role was made \(as W3 and C3 do\); run backup-role\.sql again: it brings the role up to date and keeps its password/);
  problem(f=>{f.schemas.push({schema:'pool_platform_crm',tables:3})},/schema pool_platform_crm holds 3 table\(s\) that this backup does not cover/);
  // After C3 the Pool Alerts schema is part of a backup, so it is covered, not refused.
  assert.deepEqual(targetProblems({...goodFacts(),schemas:[...goodFacts().schemas,{schema:'pool_platform_alerts',tables:10}]},production),[]);
  problem(f=>{},/a rehearsal never reads a Neon database/,{kind:'rehearsal',role:'pool_platform_backup'});
  const replica={...goodFacts(),project:'rehearsal-project',branch:'br-rehearsal',endpoint:null};
  assert.deepEqual(targetProblems(replica,{kind:'rehearsal',role:'pool_platform_backup',database:'neondb'}),[],'the replica names itself and is accepted');
  problem(f=>{f.project='rehearsal-project';f.branch='br-rehearsal'},/a rehearsal never reads a Neon database/,{kind:'rehearsal',role:'pool_platform_backup'});
});

test('the configuration holds public keys and paths only, and is refused otherwise',()=>{
  const dir=temp('w1-config-');
  try{
    const good={keeper_age_recipients:[KEEPER],store_dir:path.join(dir,STORE_FOLDER),evidence_dir:path.join(dir,'evidence'),pg_bin:null,
      drill:{mode:'docker',image:'postgres:18'},requests:{repository:'r88510179-collab/smokke-dashboard',owner_login:'r88510179-collab'}};
    assert.equal(validateConfig(good).keeperRecipients[0],KEEPER);
    for(const [change,pattern] of [
      [c=>{c.keeper_age_recipients=['AGE-SECRET-KEY-1QQQQ']},/age public keys/],[c=>{c.keeper_age_recipients=[KEEPER,KEEPER]},/one to three/],
      [c=>{c.store_dir='relative/folder'},/absolute/],[c=>{c.extra=1},/unknown configuration key extra/],
      [c=>{c.drill={mode:'docker',image:'mysql:8'}},/postgres:18/],[c=>{c.requests={repository:'x',owner_login:'y'}},/owner\/name/]]){
      const config=structuredClone(good);change(config);
      assert.throws(()=>validateConfig(config),pattern);
    }
    const file=path.join(dir,'config.json');
    fs.writeFileSync(file,JSON.stringify({...good,note:'AGE-SECRET-KEY-1ABCDEF'}),{mode:0o600});
    assert.throws(()=>loadConfig(file),error=>/PRIVATE key/.test(error.message)&&!error.message.includes('ABCDEF'));
    fs.writeFileSync(file,JSON.stringify(good));fs.chmodSync(file,0o666);
    assert.throws(()=>loadConfig(file),/must not be writable by others/);
    fs.chmodSync(file,0o600);
    assert.equal(loadConfig(file).storeDir,good.store_dir);
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('~/.pgpass: present, private, and with a line for the backup role on the production endpoint',()=>{
  const dir=temp('w1-pgpass-'),file=path.join(dir,'.pgpass');
  try{
    assert.match(passFileStatus({PGPASSFILE:file}).reason,/does not exist/);
    fs.writeFileSync(file,`${PRODUCTION.host}:5432:neondb:pool_platform_backup:s3cret\n`,{mode:0o644});fs.chmodSync(file,0o644);
    assert.match(passFileStatus({PGPASSFILE:file}).reason,/readable by you only/);
    fs.chmodSync(file,0o600);
    const ok=passFileStatus({PGPASSFILE:file});
    assert.equal(ok.ok,true);assert.ok(!JSON.stringify(ok).includes('s3cret'),'the password is never part of the answer');
    fs.writeFileSync(file,'*:*:*:neondb_owner:other\n');
    assert.equal(passFileStatus({PGPASSFILE:file}).ok,false);
    fs.writeFileSync(file,'*:*:*:pool_platform_backup:x\n');
    assert.equal(passFileStatus({PGPASSFILE:file}).ok,true);
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('an age header is counted by its X25519 recipients; a grease stanza is not one, any other kind is refused',{skip:!has('age')&&'age is not installed'},()=>{
  const dir=temp('w1-age-');
  try{
    const keys=[1,2].map(n=>{const file=path.join(dir,`k${n}.txt`);spawnSync('age-keygen',['-o',file],{stdio:'ignore'});return spawnSync('age-keygen',['-y',file],{encoding:'utf8'}).stdout.trim()});
    const file=path.join(dir,'two.age');
    assert.equal(spawnSync('age',['-r',keys[0],'-r',keys[1],'-o',file],{input:'x'}).status,0);
    assert.equal(ageRecipientCount(file),2);
    const header=fs.readFileSync(file,'latin1').split('\n---')[0];
    fs.writeFileSync(path.join(dir,'grease.age'),`${header}\n-> x-grease abc\nZm9v\n--- mac\n`,'latin1');
    assert.equal(ageRecipientCount(path.join(dir,'grease.age')),2);
    fs.writeFileSync(path.join(dir,'scrypt.age'),'age-encryption.org/v1\n-> scrypt c2FsdA 18\nZm9v\n--- mac\n','latin1');
    assert.throws(()=>ageRecipientCount(path.join(dir,'scrypt.age')),/unexpected kind/);
    fs.writeFileSync(path.join(dir,'plain.txt'),'not age');
    assert.throws(()=>ageRecipientCount(path.join(dir,'plain.txt')),/not an age file/);
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('a backup and its role cover the final schemas: the Workspace tables are in public, Pool Alerts has its own schema',()=>{
  assert.deepEqual([...APPLICATION_SCHEMAS],['public','pool_platform_private','pool_platform_alerts']);
  const role=fs.readFileSync(path.join(backupDir,'backup-role.sql'),'utf8'),drop=fs.readFileSync(path.join(backupDir,'backup-role-drop.sql'),'utf8');
  const schemas="ARRAY['public', 'pool_platform_private', 'pool_platform_alerts']";
  assert.equal(role.split(schemas).length-1,2,'granted and verified over the same schemas');
  assert.ok(drop.includes(schemas),'and removed from them');
  assert.match(role,/brought up to date and verified: read-only/);
  assert.doesNotMatch(role,/already exists: remove it/,'running it again updates instead of refusing');
  const alerts=fs.readFileSync(path.join(here,'../migrations/20261127_pool_alerts.sql'),'utf8');
  assert.match(alerts,/CREATE SCHEMA pool_platform_alerts/);
  assert.match(alerts,/REVOKE ALL ON ALL FUNCTIONS IN SCHEMA pool_platform_alerts FROM PUBLIC/,'so the backup role, given USAGE, still calls nothing there');
});

test('the backup role script is used as it is: only its role setting changes, and only to a backup role name',()=>{
  const original=fs.readFileSync(path.join(backupDir,'backup-role.sql'),'utf8');
  const changed=backupRoleScript('pool_platform_rehearsal_ab12cd34');
  assert.equal(changed.replace("'pool_platform_rehearsal_ab12cd34'","'pool_platform_backup'"),original);
  assert.throws(()=>backupRoleScript('neondb_owner'),/unexpected backup role name/);
  assert.throws(()=>backupRoleScript("pool_platform_x'; DROP ROLE x; --"),/unexpected backup role name/);
});

test('the command line takes one mode, and a request number only as digits',()=>{
  assert.equal(parseArguments(['--production','--confirm',CONFIRMATION,'--request','12']).request,12);
  assert.throws(()=>parseArguments(['--rehearsal','--production']),/one mode/);
  assert.throws(()=>parseArguments(['--production','--request','12; rm -rf /']),/issue number/);
  assert.throws(()=>parseArguments([]),/choose a mode/);
});

test('the store folder is found in Google Drive for desktop only when there is exactly one',()=>{
  const home=temp('w1-home-');
  try{
    assert.deepEqual(detectStoreFolder(home),[]);
    const folder=path.join(home,'Library','CloudStorage','GoogleDrive-owner','My Drive',STORE_FOLDER);
    fs.mkdirSync(folder,{recursive:true});
    assert.deepEqual(detectStoreFolder(home),[folder]);
  }finally{fs.rmSync(home,{recursive:true,force:true})}
});

test('W1 code runs only local tools: no network client, no provider API, no connection string',()=>{
  const allowedImports=new Set(['node:crypto','node:fs','node:os','node:path','node:child_process','node:stream/promises','node:url',
    './backup-core.mjs','./portable-backup.mjs','./restore-verify.mjs','./commercial-backup.mjs']);
  const allowedCommands=new Set(['psql','pg_dump','pg_restore','age','age-keygen','tar','docker','gh','git','launchctl']);
  for(const name of ['commercial-backup.mjs','backup-requests.mjs']){
    const code=fs.readFileSync(path.join(backupDir,name),'utf8');
    for(const [,module] of code.matchAll(/^import .* from '([^']+)';$/gm))assert.ok(allowedImports.has(module),`${name} imports ${module}`);
    assert.equal(/\bimport\(|\brequire\(/.test(code),false,`${name} loads a module dynamically`);
    const statements=code.replace(/^\s*\/\/.*$/gm,'');
    assert.equal(/\bfetch\(|XMLHttpRequest|WebSocket|node:https?|node:net\b/.test(statements),false,name);
    assert.equal(/postgres(?:ql)?:\/\/|DATABASE_URL\b(?!',)|console\.neon\.tech|restore_snapshot|set_default_branch/.test(statements.replace(/'DATABASE_URL'/g,'')),false,name);
    for(const [,command] of statements.matchAll(/\b(?:run|spawn)\('([^']+)'/g))assert.ok(allowedCommands.has(command),`${name} runs ${command}`);
    for(const [,command] of statements.matchAll(/tool\(binDir,'([^']+)'\)/g))assert.ok(allowedCommands.has(command),`${name} runs ${command}`);
  }
});

// ---- the phone route ----
const formBody=(operation,confirmation='_No response_')=>`### ${FORM.operation}\n\n${operation}\n\n### ${FORM.confirmation}\n\n${confirmation}\n`;
const issue=(number,overrides={})=>({number,title:REQUEST_TITLE,user:{login:'r88510179-collab'},author_association:'OWNER',
  created_at:'2026-11-29T11:50:00Z',body:formBody('Rehearsal (synthetic data, no production)'),...overrides});
const now=new Date('2026-11-29T12:00:00Z');
test('a request is read from the issue form; anything else is refused or ignored',()=>{
  assert.equal(formField(formBody('Production export (Commercial)',CONFIRMATION),FORM.confirmation),CONFIRMATION);
  assert.equal(formField(formBody('x'),FORM.confirmation),'','"_No response_" is empty');
  const ask=overrides=>parseRequest(issue(1,overrides),{ownerLogin:'r88510179-collab',now});
  assert.deepEqual(ask({}),{operation:'rehearsal',confirmation:null});
  assert.deepEqual(ask({body:formBody('Production export (Commercial)',CONFIRMATION)}),{operation:'production',confirmation:CONFIRMATION});
  assert.match(ask({body:formBody('Production export (Commercial)','yes')}).refuse,/needs the confirmation commercial-production-export/);
  assert.match(ask({user:{login:'someone-else'}}).refuse,/only the repository owner/);
  assert.match(ask({author_association:'COLLABORATOR'}).refuse,/only the repository owner/);
  assert.match(ask({created_at:'2026-11-28T11:00:00Z'}).refuse,/within 24 hours/);
  assert.match(ask({body:formBody('Drop everything')}).refuse,/none of the form's operations/);
  assert.equal(ask({title:'Something else'}),null);
  assert.equal(ask({pull_request:{}}),null);
  assert.deepEqual(Object.values(OPERATIONS).sort(),['production','rehearsal']);
});

test('answers on GitHub name no local path and no address, whatever a message contained',()=>{
  assert.equal(scrubForGitHub("EACCES: permission denied, access '/Users/sam/Library/CloudStorage/GoogleDrive-sam@example.com/My Drive/x'"),
    "EACCES: permission denied, access '<local path>'");
  const text=resultText({result:'FAIL',evidence:{target:'production',steps:[{step:'store',status:'FAIL',detail:'copy failed for /Users/sam/x | y'}],
    cleanup:{drill_key_destroyed:true,working_copies_removed:true,drill_server_removed:true},error:'mail sam@example.com'},evidenceFile:'/Users/sam/pool-backups/evidence/a.evidence.json'},7);
  assert.ok(!/\/Users\/|sam@example\.com/.test(text),text);
  assert.match(text,/^\*\*Commercial backup: FAIL\*\* · production export · request #7/);
  assert.match(text,/Nothing was stored/);
  assert.match(resultText({result:'HOLD',evidence:{target:'production',steps:[],cleanup:{}}},8),/on hold until you authorize it\. Nothing was read or stored\./);
  assert.match(refusalText('only the repository owner can request a Commercial backup'),/^\*\*Not run\.\*\* only the repository owner/);
});

const fakeGitHub=issues=>{
  const calls=[];
  return{calls,listOpenRequests:async()=>issues.filter(i=>!calls.some(c=>c[0]==='close'&&c[1]===i.number)),
    getIssue:async number=>({state:calls.some(c=>c[0]==='close'&&c[1]===number)?'closed':'open',...issues.find(i=>i.number===number)}),
    comment:async(number,body)=>{calls.push(['comment',number,body])},close:async(number,reason)=>{calls.push(['close',number,reason])}};
};
test('one look answers every refusal, runs at most one request, and never runs a request twice',async()=>{
  const dir=temp('w1-poll-'),stateFile=path.join(dir,'state.json');
  try{
    const gh=fakeGitHub([issue(3),issue(1,{user:{login:'someone-else'},author_association:'NONE'}),issue(2,{created_at:'2026-11-29T11:40:00Z'}),
      issue(4,{title:'Unrelated'})]);
    const runs=[];
    const runRequest=async options=>{runs.push(options);return{result:'PASS',exitCode:0,evidence:{target:options.mode,steps:[],cleanup:{}},evidenceFile:null}};
    const first=await pollOnce({ownerLogin:'r88510179-collab',gh,runRequest,stateFile,now:()=>now});
    assert.equal(first.ran,2,'the oldest valid request first');
    assert.deepEqual(runs,[{mode:'rehearsal',confirmation:null,request:2}]);
    assert.ok(gh.calls.some(c=>c[0]==='comment'&&c[1]===1&&/Not run/.test(c[2])));
    assert.ok(gh.calls.some(c=>c[0]==='close'&&c[1]===1&&c[2]==='not_planned'));
    assert.ok(gh.calls.some(c=>c[0]==='close'&&c[1]===2&&c[2]==='completed'));
    assert.ok(!gh.calls.some(c=>c[1]===4),'an unrelated issue is left alone');
    const second=await pollOnce({ownerLogin:'r88510179-collab',gh,runRequest,stateFile,now:()=>now});
    assert.equal(second.ran,3);
    const third=await pollOnce({ownerLogin:'r88510179-collab',gh,runRequest,stateFile,now:()=>now});
    assert.equal(third.ran,null);assert.equal(runs.length,2);
    // An attempt that started and never reported is answered once on the next look.
    const state=JSON.parse(fs.readFileSync(stateFile,'utf8'));state.handled['9']={status:'started',operation:'production'};
    fs.writeFileSync(stateFile,JSON.stringify(state));
    await pollOnce({ownerLogin:'r88510179-collab',gh,runRequest,stateFile,now:()=>now});
    assert.ok(gh.calls.some(c=>c[0]==='comment'&&c[1]===9&&/did not finish/.test(c[2])));
    assert.equal(JSON.parse(fs.readFileSync(stateFile,'utf8')).handled['9'].status,'abandoned');
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('one run at a time: the lock is refused while its process lives and taken over from one that is gone',()=>{
  const dir=temp('w1-lock-'),file=path.join(dir,'requests.lock');
  try{
    assert.equal(acquireLock(file),true);
    assert.equal(acquireLock(file),false,'held by this living process');
    fs.writeFileSync(file,'2147483646\n');
    assert.equal(acquireLock(file),true,'a process that is gone');
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});


test('from the maintenance hook: the oldest request is claimed and handed to a background run, which checks it again before running',async()=>{
  const dir=temp('w1-detach-'),stateFile=path.join(dir,'state.json');
  try{
    const edited=issue(6,{created_at:'2026-11-29T11:55:00Z'});
    const gh=fakeGitHub([issue(5,{body:formBody('Production export (Commercial)',CONFIRMATION)}),edited]);
    const runs=[],workers=[];
    const runRequest=async options=>{runs.push(options);return{result:'HOLD',exitCode:3,evidence:{target:options.mode,steps:[],cleanup:{}},evidenceFile:null}};
    const look=await pollOnce({ownerLogin:'r88510179-collab',gh,runRequest,startWorker:async number=>{workers.push(number)},stateFile,now:()=>now});
    assert.deepEqual([look.started,workers,runs],[5,[5],[]],'the look itself runs nothing');
    assert.ok(gh.calls.some(c=>c[0]==='comment'&&c[1]===5&&/^Started: production export/.test(c[2])));
    assert.equal(JSON.parse(fs.readFileSync(stateFile,'utf8')).handled['5'].status,'claimed');
    const ran=await runClaimed({number:5,ownerLogin:'r88510179-collab',gh,runRequest,stateFile,now:()=>now});
    assert.deepEqual([ran.ran,ran.result,runs],[5,'HOLD',[{mode:'production',confirmation:CONFIRMATION,request:5}]]);
    assert.ok(gh.calls.some(c=>c[0]==='close'&&c[1]===5&&c[2]==='not_planned'),'a refusal by the hold closes as not planned');
    // Changed after it was claimed: read again, refused, never run.
    await pollOnce({ownerLogin:'r88510179-collab',gh,runRequest,startWorker:async number=>{workers.push(number)},stateFile,now:()=>now});
    edited.body=formBody('Production export (Commercial)','yes');
    const refused=await runClaimed({number:6,ownerLogin:'r88510179-collab',gh,runRequest,stateFile,now:()=>now});
    assert.deepEqual([refused.refused,runs.length],[6,1]);
    assert.ok(gh.calls.some(c=>c[0]==='comment'&&c[1]===6&&/needs the confirmation/.test(c[2])));
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('the request check is a hook task, not a schedule: no LaunchAgent, cron or launchctl in it',()=>{
  const code=fs.readFileSync(path.join(backupDir,'backup-requests.mjs'),'utf8').replace(/^\s*\/\/.*$/gm,'');
  assert.doesNotMatch(code,/launchctl|LaunchAgents|StartInterval|crontab/);
  assert.match(code,/detached:true/);
  assert.match(code,/task:'commercial-backup-requests'/);
});
