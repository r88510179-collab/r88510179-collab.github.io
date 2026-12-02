// W1 end to end, against a disposable local PostgreSQL only (PG* must name a loopback or socket server whose client
// tools are PostgreSQL 18). Every run here is a rehearsal: the synthetic source (the live-shaped replica, and for the
// final schema the real W3 and C3 scripts) is made inside the test server as the database neondb and removed again;
// production is never named. The server must be one that can be thrown away: a leftover neondb database and a
// leftover pool_platform_alerts_sender role (the browser suite's G2 check leaves one) are DROPPED first.
// Needs psql, pg_dump, pg_restore, age, age-keygen and tar.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {EXIT,REHEARSAL_CANARIES,runCommercialBackup} from '../../ops/backup/commercial-backup.mjs';
import {FILES,assertLoopbackTarget,parseSums,sumsText} from '../../ops/backup/backup-core.mjs';

assertLoopbackTarget(process.env);
const admin={PATH:process.env.PATH,HOME:os.homedir(),PGHOST:process.env.PGHOST||'',PGPORT:process.env.PGPORT||'5432',PGUSER:process.env.PGUSER||'postgres',
  PGDATABASE:process.env.PGDATABASE||'postgres',PGSSLMODE:'disable',...(process.env.PGPASSWORD?{PGPASSWORD:process.env.PGPASSWORD}:{})};
const psql=(sql,database=admin.PGDATABASE)=>execFileSync('psql',['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-d',database,'-c',sql],{env:admin,encoding:'utf8'}).trim();
psql('DROP DATABASE IF EXISTS neondb WITH (FORCE)');
psql('DROP ROLE IF EXISTS pool_platform_alerts_sender');
const clusterState=()=>psql(`SELECT (SELECT string_agg(datname,',' ORDER BY datname) FROM pg_database)||' | '||
  (SELECT string_agg(rolname,',' ORDER BY rolname) FROM pg_roles WHERE rolname NOT LIKE 'pg\\_%')`);
const work=fs.mkdtempSync(path.join(os.tmpdir(),'commercial-backup-test-'));
// The keeper's key, as the owner holds it: here only so the test can prove the stored package opens with it alone.
const keeperFile=path.join(work,'keeper.txt');
execFileSync('age-keygen',['-o',keeperFile],{stdio:'ignore'});
const keeper=execFileSync('age-keygen',['-y',keeperFile],{encoding:'utf8'}).trim();
test.after(()=>fs.rmSync(work,{recursive:true,force:true}));

async function rehearse(name,options={}){
  const store=path.join(work,name,'store'),evidence=path.join(work,name,'evidence'),workRoot=path.join(work,name,'tmp');
  for(const dir of [store,workRoot])fs.mkdirSync(dir,{recursive:true});
  const outcome=await runCommercialBackup({target:'rehearsal',keeperRecipients:[keeper],storeDir:store,evidenceDir:evidence,workRoot,
    drill:{mode:'loopback',env:admin},env:{PATH:process.env.PATH,HOME:os.homedir()},...options});
  return{...outcome,store,workRoot};
}
const nothingLeft=outcome=>{
  assert.deepEqual(fs.readdirSync(outcome.store),[],'nothing is stored');
  assert.deepEqual(fs.readdirSync(outcome.workRoot),[],'no working copy is left');
  assert.notEqual(outcome.evidence.cleanup.drill_key_destroyed,false);
};

test('a rehearsal passes end to end, leaves only the package and its evidence, and the package opens with the keeper\'s key alone',async()=>{
  const before=clusterState();
  const outcome=await rehearse('pass');
  const e=outcome.evidence;
  assert.equal(outcome.result,'PASS',e.error);
  assert.equal(outcome.exitCode,EXIT.PASS);
  assert.deepEqual(e.steps.map(s=>`${s.step}:${s.status}`),['request','tools','store folder','drill server','synthetic source','target','export',
    'package','unpack','restore drill','store'].map(step=>`${step}:PASS`));
  assert.deepEqual([e.drill.result,e.drill.differences,e.drill.database_dropped],['PASS',[],true]);
  assert.deepEqual([e.drill.tables_compared,e.drill.rows_compared],[e.backup.tables,e.backup.rows]);
  assert.deepEqual([e.backup.tables,e.backup.schemas],[15,['pool_platform_private','public']],'production\'s tables today');
  assert.ok(e.backup.identity_rows>0);
  assert.equal(e.package.age_recipients,2,'the keeper and this run\'s key');
  assert.deepEqual([e.cleanup.drill_key_destroyed,e.cleanup.working_copies_removed,e.cleanup.synthetic_source_removed],[true,true,true]);
  assert.equal(clusterState(),before,'databases and roles are as they were');
  assert.deepEqual(fs.readdirSync(outcome.workRoot),[],'no working copy is left');
  const stored=fs.readdirSync(outcome.store);
  assert.deepEqual(stored,[e.package.name]);
  assert.match(stored[0],/^commercial-rehearsal-today-\d{8}T\d{6}Z-\d+\.tar\.gz\.age$/);
  const evidenceText=fs.readFileSync(outcome.evidenceFile,'utf8');
  assert.equal(JSON.parse(evidenceText).result,'PASS');
  for(const secret of ['AGE-SECRET-KEY',...REHEARSAL_CANARIES,'@rehearsal.invalid'])assert.ok(!evidenceText.includes(secret),secret);
  // Opened as the owner would, with the keeper's key: the backup directory, its archive and its identity map.
  const opened=path.join(work,'pass','opened');
  fs.mkdirSync(opened);
  execFileSync('sh',['-c','age -d -i "$1" "$2" | tar -xzf - -C "$3"','sh',keeperFile,path.join(outcome.store,stored[0]),opened]);
  const dir=path.join(opened,stored[0].replace(/\.tar\.gz\.age$/,''));
  assert.deepEqual(fs.readdirSync(dir).sort(),['SHA256SUMS','database.dump.age','identity-users.csv.age','manifest.json','schema.sql']);
  const listing=execFileSync('sh',['-c','age -d -i "$1" "$2" | pg_restore --list','sh',keeperFile,path.join(dir,'database.dump.age')],{encoding:'utf8'});
  assert.match(listing,/TABLE DATA public pool_platform_weeks/);
  assert.doesNotMatch(listing,/neon_auth/);
  const identity=execFileSync('age',['-d','-i',keeperFile,path.join(dir,'identity-users.csv.age')],{encoding:'utf8'});
  assert.equal(identity.split('\n')[0],'id,email,email_verified,name,created_at,banned');
  for(const canary of REHEARSAL_CANARIES)assert.ok(!identity.includes(canary),canary);
  // Any other key opens nothing: this run's key is gone, and a stranger's never could.
  const stranger=path.join(work,'stranger.txt');
  execFileSync('age-keygen',['-o',stranger],{stdio:'ignore'});
  assert.notEqual(spawnSync('age',['-d','-i',stranger,path.join(outcome.store,stored[0])]).status,0);
});

test('the docker drill server: pinned to the local socket, published on loopback only, its password never an argument, removed afterwards',async()=>{
  // A stand-in for the docker command that "runs" the drill server by pointing at the test server.
  const stub=path.join(work,'docker-stub');
  fs.mkdirSync(stub);
  const socket=path.join(stub,'docker.sock'),calls=path.join(stub,'calls.tsv');
  const listener=net.createServer();
  await new Promise(resolve=>listener.listen(socket,resolve));
  fs.writeFileSync(path.join(stub,'docker'),`#!/bin/sh
printf '%s\\t%s\\t%s\\n' "$DOCKER_HOST" "\${POSTGRES_PASSWORD:+set}" "$*" >> '${calls}'
case "$1" in
  context) echo 'unix://${socket}';;
  run) echo 0123456789abcdef;;
  port) echo '127.0.0.1:${admin.PGPORT}'; echo '[::1]:${admin.PGPORT}';;
  image) echo sha256:stub-image;;
  rm) : > '${stub}/removed';;
  container) [ -f '${stub}/removed' ] && exit 1; echo '[{}]';;
  *) exit 2;;
esac
`,{mode:0o755});
  try{
    const outcome=await rehearse('docker',{drill:{mode:'docker',image:'postgres:18'},env:{PATH:`${stub}:${process.env.PATH}`,HOME:os.homedir()}});
    assert.equal(outcome.result,'PASS',outcome.evidence.error);
    assert.deepEqual([outcome.evidence.drill.server,outcome.evidence.drill.image_id,outcome.evidence.cleanup.drill_server_removed],
      ['docker postgres:18','sha256:stub-image',true]);
    const recorded=fs.readFileSync(calls,'utf8').split('\n').filter(Boolean).map(line=>line.split('\t'));
    assert.equal(recorded[0][2],'context inspect --format {{.Endpoints.docker.Host}}');
    assert.ok(recorded.slice(1).every(([host])=>host===`unix://${socket}`),'every later call is pinned to the local socket');
    const started=recorded.find(([, ,args])=>args.startsWith('run '));
    assert.match(started[2],/--publish 127\.0\.0\.1::5432 /);
    assert.match(started[2],/--env POSTGRES_PASSWORD /);
    assert.match(started[2],/--tmpfs \/var\/lib\/postgresql:rw,mode=0755 /,'the restored data is kept in memory, never on a disk volume');
    assert.match(started[2],/--log-driver none /,'no container log on disk (error messages can quote row values)');
    assert.match(started[2],/ postgres:18$/);
    assert.equal(started[1],'set','the password reaches docker through its environment');
    assert.ok(recorded.every(([, ,args])=>!/[0-9a-f]{48}/.test(args)),'no password in any argument');
    assert.ok(recorded.some(([, ,args])=>/^rm --force --volumes pool-restore-drill-[0-9a-f]{10}$/.test(args)));
  }finally{listener.close()}
});

test('a schema the backup does not cover stops the run before anything is exported',async()=>{
  const before=clusterState();
  const outcome=await rehearse('uncovered',{hooks:{afterSource:async source=>{
    psql('CREATE SCHEMA pool_platform_crm; CREATE TABLE pool_platform_crm.contacts(id int)',source.database);
  }}});
  assert.deepEqual([outcome.result,outcome.exitCode],['TARGET',EXIT.TARGET]);
  assert.match(outcome.evidence.error,/schema pool_platform_crm holds 1 table\(s\) that this backup does not cover/);
  assert.ok(!outcome.evidence.steps.some(s=>s.step==='export'));
  nothingLeft(outcome);
  assert.equal(clusterState(),before);
});

test('a role that could write is not accepted as the backup role',async()=>{
  const outcome=await rehearse('writer',{hooks:{afterSource:async source=>{
    psql(`GRANT INSERT ON public.pool_platform_weeks TO ${source.role}`,source.database);
  }}});
  assert.equal(outcome.result,'TARGET');
  assert.match(outcome.evidence.error,/could write to public\.pool_platform_weeks/);
  nothingLeft(outcome);
});

test('a damaged package fails the run: nothing is stored, and this run\'s key and copies are gone',async()=>{
  const outcome=await rehearse('damaged',{hooks:{afterPackage:async file=>{
    const fd=fs.openSync(file,'r+'),at=fs.fstatSync(fd).size-100,byte=Buffer.alloc(1);
    fs.readSync(fd,byte,0,1,at);byte[0]^=0xff;fs.writeSync(fd,byte,0,1,at);fs.closeSync(fd);
  }}});
  assert.equal(outcome.result,'FAIL');
  assert.deepEqual(outcome.evidence.steps.at(-1).step,'unpack');
  assert.equal(outcome.evidence.cleanup.drill_key_destroyed,true);
  nothingLeft(outcome);
});

test('a package whose content differs from the export is caught before the drill, even with matching checksums',async()=>{
  const outcome=await rehearse('altered',{hooks:{afterUnpack:async dir=>{
    const file=path.join(dir,FILES.manifest),manifest=JSON.parse(fs.readFileSync(file,'utf8'));
    manifest.tables[0].rows+=1;
    fs.writeFileSync(file,`${JSON.stringify(manifest,null,1)}\n`);
    const sums=parseSums(fs.readFileSync(path.join(dir,FILES.sums),'utf8'));
    sums.set(FILES.manifest,crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
    fs.writeFileSync(path.join(dir,FILES.sums),sumsText([...sums].map(([name,sha256])=>({name,sha256}))));
  }}});
  assert.equal(outcome.result,'FAIL');
  assert.match(outcome.evidence.error,/manifest\.json in the package differs from the export/);
  assert.ok(!outcome.evidence.steps.some(s=>s.step==='restore drill'));
  nothingLeft(outcome);
});

test('a package never replaces a file already in the folder',async()=>{
  const fixed=new Date('2026-11-29T12:00:00Z');
  const store=path.join(work,'exists','store'),name=`commercial-rehearsal-today-20261129T120000Z-${process.pid}.tar.gz.age`;
  fs.mkdirSync(store,{recursive:true});
  fs.writeFileSync(path.join(store,name),'an earlier backup');
  const outcome=await rehearse('exists',{now:()=>fixed});
  assert.equal(outcome.result,'FAIL');
  assert.match(outcome.evidence.error,/already in the folder: nothing is overwritten/);
  assert.equal(fs.readFileSync(path.join(store,name),'utf8'),'an earlier backup');
  assert.deepEqual(fs.readdirSync(store),[name]);
});

const WORKSPACE_TABLES=['pool_platform_workspace_entry_audit','pool_platform_workspace_entry_created','pool_platform_workspace_invite_audit',
  'pool_platform_workspace_staff','pool_platform_workspace_staff_audit','pool_platform_workspace_staff_invites'].map(name=>`public.${name}`);
const ALERTS_TABLES=['announcements','audit_log','check_requests','checks','cursor','deliveries','devices','events','preferences','runs','settings','tests']
  .map(name=>`pool_platform_alerts.${name}`);

test('the final schema (after W3 and C3) is backed up whole, by a role made before W3 and updated after each release, still least-privileged',async()=>{
  const before=clusterState();
  let privileges;
  const outcome=await rehearse('final',{rehearsal:{shape:'final',refreshRole:true},hooks:{afterSource:async source=>{
    const can=(object,privilege,kind='table')=>psql(`SELECT has_${kind}_privilege('${source.role}','${object}','${privilege}')`,source.database);
    privileges={readsWorkspace:can('public.pool_platform_workspace_staff','SELECT'),readsDevices:can('pool_platform_alerts.devices','SELECT'),
      writesDevices:can('pool_platform_alerts.devices','INSERT'),callsHousekeeping:can('pool_platform_alerts.housekeeping()','EXECUTE','function'),
      readsSessions:can('neon_auth.session','SELECT'),member:psql(`SELECT count(*) FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='${source.role}'`)};
  }}});
  const e=outcome.evidence;
  assert.equal(outcome.result,'PASS',e.error);
  assert.deepEqual(privileges,{readsWorkspace:'t',readsDevices:'t',writesDevices:'f',callsHousekeeping:'f',readsSessions:'f',member:'0'});
  assert.deepEqual(e.source.schemas,[{schema:'neon_auth',tables:5},{schema:'pool_platform_alerts',tables:12},{schema:'pool_platform_private',tables:1},
    {schema:'public',tables:20}]);
  assert.deepEqual([e.backup.tables,e.drill.tables_compared,e.drill.differences],[33,33,[]]);
  assert.deepEqual(e.backup.schemas,['pool_platform_alerts','pool_platform_private','public']);
  assert.equal(e.rehearsal.role_updated_after_each_release,true);
  assert.equal(clusterState(),before,'the replica, the sender role and the backup role are gone again');
  // Opened with the keeper's key: every Workspace and Pool Alerts table is in the backup's manifest.
  const stored=fs.readdirSync(outcome.store)[0],opened=path.join(work,'final','opened');
  fs.mkdirSync(opened);
  execFileSync('sh',['-c','age -d -i "$1" "$2" | tar -xzf - -C "$3"','sh',keeperFile,path.join(outcome.store,stored),opened]);
  const manifest=JSON.parse(fs.readFileSync(path.join(opened,stored.replace(/\.tar\.gz\.age$/,''),'manifest.json'),'utf8'));
  const tables=manifest.tables.map(t=>t.table);
  for(const table of [...WORKSPACE_TABLES,...ALERTS_TABLES])assert.ok(tables.includes(table),table);
  assert.ok(manifest.roles.includes('pool_platform_alerts_sender'),'the sender role is named, so a restore can recreate its grants');
});

test('without the update after W3 and C3 the export is refused, naming every table the role cannot read',async()=>{
  const outcome=await rehearse('stale-role',{rehearsal:{shape:'final',refreshRole:false}});
  assert.deepEqual([outcome.result,outcome.exitCode],['TARGET',EXIT.TARGET]);
  for(const table of [...WORKSPACE_TABLES,...ALERTS_TABLES])assert.ok(outcome.evidence.error.includes(table),table);
  assert.match(outcome.evidence.error,/run backup-role\.sql again: it brings the role up to date and keeps its password/);
  assert.ok(!outcome.evidence.steps.some(s=>s.step==='export'));
  nothingLeft(outcome);
});

test('backup-role.sql brings a backup role up to date but refuses to adopt a role of any other shape',async()=>{
  let refusedRun,stranger;
  const outcome=await rehearse('wrong-shape',{hooks:{afterSource:async source=>{
    stranger=`pool_platform_stranger_${process.pid}`;
    psql(`CREATE ROLE ${stranger} LOGIN NOBYPASSRLS`);
    const {backupRoleScript}=await import('../../ops/backup/commercial-backup.mjs');
    refusedRun=spawnSync('psql',['-X','-q','-v','ON_ERROR_STOP=1','-d',source.database,'-f','-'],
      {env:{...admin,PGOPTIONS:'-c role=neondb_owner'},input:backupRoleScript(stranger),encoding:'utf8'});
    refusedRun.grants=psql(`SELECT count(*) FROM information_schema.role_table_grants WHERE grantee='${stranger}'`,source.database);
    psql(`DROP ROLE ${stranger}`);
  }}});
  assert.equal(outcome.result,'PASS',outcome.evidence.error);
  assert.notEqual(refusedRun.status,0);
  assert.match(refusedRun.stderr,/exists but is not a backup role as this script creates it/);
  assert.equal(refusedRun.grants,'0','nothing was granted to it');
});

test('the phone route end to end: the hook task claims a request and returns at once; the background run answers it and closes it',async()=>{
  const root=path.join(work,'phone');
  const bin=path.join(root,'bin'),store=path.join(root,'Commercial Pool Backups'),evidence=path.join(root,'evidence');
  for(const dir of [bin,store])fs.mkdirSync(dir,{recursive:true});
  // A stand-in for gh: one open request from the owner, and a log of every comment and close.
  const issue={number:41,title:'Commercial backup request',user:{login:'r88510179-collab'},author_association:'OWNER',state:'open',
    created_at:new Date(Date.now()-60000).toISOString(),body:'### Operation\n\nRehearsal (synthetic data, no production)\n\n### Confirmation\n\n_No response_\n'};
  fs.writeFileSync(path.join(root,'issue.json'),JSON.stringify(issue));
  fs.writeFileSync(path.join(bin,'gh'),`#!/bin/sh
log='${root}/gh.log'
case "$*" in
  *"issues?state=open"*) if [ -f '${root}/closed' ]; then echo '[]'; else printf '[%s]\\n' "$(cat '${root}/issue.json')"; fi;;
  *"--method POST"*) printf 'comment\\t%s\\n' "$(cat | tr '\\n' ' ')" >> "$log"; echo '{}';;
  *"--method PATCH"*) printf 'close\\t%s\\n' "$(cat)" >> "$log"; : > '${root}/closed'; echo '{}';;
  *"/issues/41"*) cat '${root}/issue.json';;
  *) echo "unexpected gh $*" >&2; exit 1;;
esac
`,{mode:0o755});
  // A stand-in for docker that "runs" each drill server by pointing at the test server.
  const socket=path.join(root,'docker.sock');
  const listener=net.createServer();
  await new Promise(resolve=>listener.listen(socket,resolve));
  fs.writeFileSync(path.join(bin,'docker'),`#!/bin/sh
case "$1" in
  context) echo 'unix://${socket}';;
  run) echo 0123456789abcdef; rm -f '${root}/removed';;
  port) echo '127.0.0.1:${admin.PGPORT}';;
  image) echo sha256:stub-image;;
  rm) : > '${root}/removed';;
  container) [ -f '${root}/removed' ] && exit 1; echo '[{}]';;
  *) exit 2;;
esac
`,{mode:0o755});
  const config=path.join(root,'config.json');
  fs.writeFileSync(config,JSON.stringify({keeper_age_recipients:[keeper],store_dir:store,evidence_dir:evidence,pg_bin:null,
    drill:{mode:'docker',image:'postgres:18'},requests:{repository:'r88510179-collab/smokke-dashboard',owner_login:'r88510179-collab'}}),{mode:0o600});
  const script=path.join(path.dirname(new URL(import.meta.url).pathname),'../../ops/backup/backup-requests.mjs');
  const env={PATH:`${bin}:${process.env.PATH}`,HOME:root};
  try{
    const started=Date.now();
    const look=spawnSync(process.execPath,[script,'--once','--detach','--config',config],{env,encoding:'utf8'});
    assert.equal(look.status,0,look.stdout+look.stderr);
    assert.ok(Date.now()-started<15000,'the hook task returns quickly');
    assert.deepEqual(JSON.parse(look.stdout.trim()),{task:'commercial-backup-requests',status:'started',request:41,result:null,answered:0});
    assert.equal(look.stdout.trim().split('\n').length,1,'exactly one line for the hook');
    // The background run: wait for its close.
    const ghLog=path.join(root,'gh.log');
    for(let waited=0;!(fs.existsSync(ghLog)&&/^close/m.test(fs.readFileSync(ghLog,'utf8')));waited+=500){
      assert.ok(waited<240000,'the background run finished');
      await new Promise(resolve=>setTimeout(resolve,500));
    }
    const lines=fs.readFileSync(ghLog,'utf8').trim().split('\n');
    assert.match(lines[0],/^comment\t\{"body":"Started: rehearsal on synthetic data/);
    assert.match(lines[1],/\*\*Rehearsal: PASS\*\* · request #41/);
    assert.match(lines[1],/production\\u0027s schema today: the W1 export|production's schema today: the W1 export/);
    assert.match(lines[1],/final schema: after W3 and C3, backup role updated after each/);
    assert.ok(!/\/tmp\/|@rehearsal\.invalid|AGE-SECRET/.test(lines[1]),'no local path, address or key in the answer');
    assert.match(lines[2],/^close\t\{"state":"closed","state_reason":"completed"\}/);
    for(let waited=0;fs.existsSync(path.join(evidence,'requests.lock'));waited+=200){
      assert.ok(waited<10000,'the background run releases the lock');
      await new Promise(resolve=>setTimeout(resolve,200));
    }
    assert.equal(JSON.parse(fs.readFileSync(path.join(evidence,'requests-state.json'),'utf8')).handled['41'].status,'done');
    assert.deepEqual(fs.readdirSync(store),[],'a rehearsal never writes into the production folder');
    // The next look finds nothing to do and starts nothing.
    const again=spawnSync(process.execPath,[script,'--once','--detach','--config',config],{env,encoding:'utf8'});
    assert.equal(JSON.parse(again.stdout.trim()).status,'idle');
  }finally{listener.close()}
});

test('the Mac setup, run twice: the first sets everything up and rehearses; the second changes nothing; production untouched without authorization',async()=>{
  const {runSetup}=await import('../../ops/mac/setup.mjs');
  const {Readable,Writable}=await import('node:stream');
  const home=path.join(work,'mac-home'),bin=path.join(work,'mac-bin'),calls=path.join(work,'mac-calls.log');
  const store=path.join(home,'Library','CloudStorage','GoogleDrive-owner','My Drive','Commercial Pool Backups');
  for(const dir of [store,bin])fs.mkdirSync(dir,{recursive:true});
  const hold=JSON.stringify({schema:'smokke/commercial-backup-hold/v1',scope:'commercial-production-export',state:'HOLD',since:'2026-10-30',authorization:null});
  const dashboardOps='/home/user/smokke-dashboard/ops';
  const stub=(name,body)=>fs.writeFileSync(path.join(bin,name),`#!/bin/sh\necho "${name} $*" >> '${calls}'\n${body}\n`,{mode:0o755});
  stub('gh',`case "$*" in
  "api user --jq .login") echo r88510179-collab;;
  *commercial-backup-hold.json*) printf '%s\\n' '${hold}';;
  *"issues?state=open"*) echo '[]';;
  "repo clone r88510179-collab/smokke-dashboard "*) mkdir -p "$4/.git" && cp -R '${dashboardOps}' "$4/ops";;
  *) exit 1;;
esac`);
  stub('npm',`mkdir -p "$3/node_modules/playwright" "$3/node_modules/.bin"
printf '{"name":"playwright","version":"1.63.0"}' > "$3/node_modules/playwright/package.json"
echo 'module.exports={};' > "$3/node_modules/playwright/index.js"
printf '#!/bin/sh\\necho "playwright $*" >> "${calls}"\\n' > "$3/node_modules/.bin/playwright"; chmod 755 "$3/node_modules/.bin/playwright"`);
  stub('launchctl','exit 0');
  stub('crontab','exit 1');
  const socket=path.join(work,'mac-docker.sock');
  const listener=net.createServer();
  await new Promise(resolve=>listener.listen(socket,resolve));
  stub('docker',`case "$1" in
  context) echo 'unix://${socket}';;
  run) echo 0123456789abcdef; rm -f '${work}/mac-removed';;
  port) echo '127.0.0.1:${admin.PGPORT}';;
  image) echo sha256:stub-image;;
  rm) : > '${work}/mac-removed';;
  container) [ -f '${work}/mac-removed' ] && exit 1; echo '[{}]';;
  version) echo 27.0.0;;
  *) exit 2;;
esac`);
  const env={PATH:`${bin}:${process.env.PATH}`,HOME:home,POOL_PLATFORM_SETUP_PLATFORM:'darwin'};
  const run=async answers=>{
    let output='';
    const io=(await import('../../ops/mac/setup.mjs')).makeIO({input:Readable.from(answers.map(line=>`${line}\n`)),
      output:new Writable({write(chunk,_encoding,done){output+=chunk;done()}})});
    try{const {results}=await runSetup({io,env,home});return{results,output,by:Object.fromEntries(results.map(r=>[r.step,r.status]))}}
    finally{io.close()}
  };
  try{
    // First run: the keeper's public key, Enter at the production question, n for G2.
    const first=await run([keeper,'','n']);
    assert.deepEqual(first.by,{checkout:'ok',tools:'ok',GitHub:'ok','W1 configuration':'changed','G2 browser tools':'changed',Docker:'ok',
      readiness:'ok',rehearsal:'changed','phone requests':'changed','production access':'waiting',G2:'waiting'},first.output);
    assert.match(first.output,/PASS: the W1 export as production is today, and the final schema after W3 and C3/);
    assert.match(first.output,/scheduled the maintenance hook's monitor path every 15 minutes/);
    assert.match(first.output,/Production export: HOLD \(on hold since 2026-10-30\)/);
    assert.ok(!first.output.includes('AGE-SECRET-KEY'));
    const P=(await import('../../ops/mac/setup.mjs')).pathsFor(home);
    const config=JSON.parse(fs.readFileSync(P.config,'utf8'));
    assert.deepEqual([config.keeper_age_recipients,config.store_dir,config.requests.owner_login],[[keeper],store,'r88510179-collab']);
    assert.equal(fs.statSync(P.config).mode&0o777,0o600);
    assert.equal(fs.statSync(P.task).mode&0o777,0o700);
    assert.ok(!fs.existsSync(path.join(home,'.pgpass')),'no production credential without authorization');
    assert.deepEqual(fs.readdirSync(store),[],'nothing in the production folder');
    // The monitor path runs once, as launchd would: the hook runs its helpers and the request task (heartbeat).
    const wrapper=path.join(home,'.config','smokke-maintenance','monitor-path.sh');
    const hook=spawnSync('/bin/sh',[wrapper],{env,encoding:'utf8'});
    assert.match(hook.stdout,/smokke-hook: task commercial-backup-requests: \{"task":"commercial-backup-requests","status":"idle"/);
    // Second run: Enter at the production question, n for G2. Nothing changes.
    const configBefore=fs.readFileSync(P.config,'utf8'),bootstraps=fs.readFileSync(calls,'utf8').split('launchctl bootstrap').length;
    const second=await run(['','n']);
    assert.deepEqual(second.by,{checkout:'ok',tools:'ok',GitHub:'ok','W1 configuration':'ok','G2 browser tools':'ok',Docker:'ok',
      readiness:'ok',rehearsal:'ok','phone requests':'ok','production access':'waiting',G2:'waiting'},second.output);
    assert.match(second.output,/registered with your maintenance runner; last check 0 minute\(s\) ago/);
    assert.match(second.output,/passed .* UTC for this version/);
    assert.equal(fs.readFileSync(P.config,'utf8'),configBefore);
    assert.equal(fs.readFileSync(calls,'utf8').split('launchctl bootstrap').length,bootstraps,'no second schedule');
    assert.doesNotMatch(fs.readFileSync(calls,'utf8'),/neondb_owner|ep-still-recipe/,'production was never contacted');
  }finally{listener.close()}
});

test('production\'s path: a role made by the reviewed original script (blob 05220053) is brought up to date by the current one after W3 and C3',async()=>{
  // The exact script that created pool_platform_backup on Commercial production on 2026-11-28.
  const original=execFileSync('git',['cat-file','blob','05220053f6555fd1ef543a97bc64e026ece4635c'],{encoding:'utf8'});
  assert.match(original,/already exists: remove it with backup-role-drop\.sql first/,'the original refuses an existing role, so updates need the current script');
  const outcome=await rehearse('original-role',{rehearsal:{shape:'final',refreshRole:true,initialRoleSql:original}});
  assert.equal(outcome.result,'PASS',outcome.evidence.error);
  assert.deepEqual([outcome.evidence.backup.tables,outcome.evidence.drill.differences],[33,[]]);
});
