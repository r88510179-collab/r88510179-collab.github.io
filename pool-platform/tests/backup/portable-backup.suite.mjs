// Portable backup and restore drill, against a disposable PostgreSQL only (the PG* variables must name a loopback
// or socket server whose client tools match its major version). Needs pg_dump, pg_restore and psql; the encrypted
// cases need age and gpg and are skipped where those are not installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {BackupError,FILES,NEVER_EXPORTED,assertLoopbackTarget,compareWithManifest,parseDecryption,parseEncryption,parseSums,
  sumsText,toolVersion} from '../../ops/backup/backup-core.mjs';
import {parseArguments as backupArguments,runBackup} from '../../ops/backup/portable-backup.mjs';
import {parseArguments as drillArguments,runRestoreVerify,verifyStoredFiles} from '../../ops/backup/restore-verify.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const admin=process.env.PGDATABASE||'postgres';
const source=`pool_backup_source_${process.pid}`;
const sourceEnv={...process.env,PGDATABASE:source,PGPASSWORD:process.env.PGPASSWORD||'canary-password-never-printed'};
const work=fs.mkdtempSync(path.join(os.tmpdir(),'portable-backup-test-'));
const has=command=>spawnSync(command,['--version'],{stdio:'ignore'}).status===0;
const psql=(database,sql)=>execFileSync('psql',['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-d',database,'-c',sql],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const CANARIES=['CANARY-SESSION-TOKEN-9f2c','CANARY-OTP-HASH-51aa','CANARY-PRIVATE-JWK-77e0','CANARY-PASSWORD-HASH-c3d1'];

assertLoopbackTarget(process.env);
psql(admin,`DROP DATABASE IF EXISTS ${source} WITH (FORCE)`);
psql(admin,`CREATE DATABASE ${source}`);
execFileSync('psql',['-X','-q','-v','ON_ERROR_STOP=1','-d',source,'-f',path.join(here,'../e2e/final-results-e2e-db-fixture.sql')],{stdio:'pipe'});
// What the base fixture lacks: the private schema, an identity column with a sequence, a row-level policy with a
// grant, attested revisions behind their triggers, and an identity provider schema whose secrets carry canaries.
psql(source,`
CREATE SCHEMA pool_platform_private;
CREATE TABLE pool_platform_private.auth_issuer(singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),issuer text NOT NULL);
INSERT INTO pool_platform_private.auth_issuer(issuer) VALUES ('https://issuer.e2e.invalid');
CREATE TABLE public.pool_platform_submission_audit(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  submission_id uuid NOT NULL REFERENCES public.pool_platform_submissions(id),action text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.pool_platform_submission_audit(submission_id,action)
  SELECT id,'created' FROM public.pool_platform_submissions;
-- Far larger than a pipe buffer and hard to compress, so the archive cannot be handed over in one write: a reader
-- that stops early (pg_restore --list) then really does close its input while the writer still has data.
CREATE TABLE public.pool_platform_bulk_fixture AS
  SELECT g AS id,encode(sha256(g::text::bytea),'hex')||encode(sha256((g*7)::text::bytea),'hex') AS filler FROM generate_series(1,20000) g;
ALTER TABLE public.pool_platform_weeks ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.pool_platform_weeks TO authenticated;
CREATE POLICY pool_platform_week_read ON public.pool_platform_weeks FOR SELECT TO authenticated
  USING (public.pool_platform_is_tenant_commissioner((SELECT p.tenant_id FROM public.pool_platform_seasons s
    JOIN public.pool_platform_pools p ON p.id=s.pool_id WHERE s.id=season_id)));
SELECT set_config('test.uid','commish_alpha',false);
SELECT public.pool_platform_attest_week_final_results_with_source('d0000000-0000-4000-8000-000000000009',0,
  '{"2026_09_JAX_BAL":{"status":"final","away_score":21,"home_score":14},"2026_09_CIN_ATL":{"status":"final","away_score":17,"home_score":17}}',
  repeat('a',64),'Synthetic evidence reference for the backup test');
CREATE SCHEMA neon_auth;
CREATE TABLE neon_auth."user"(id uuid PRIMARY KEY,name text,email text NOT NULL,"emailVerified" boolean NOT NULL,
  image text,"createdAt" timestamptz NOT NULL DEFAULT now(),"updatedAt" timestamptz NOT NULL DEFAULT now(),role text,banned boolean);
INSERT INTO neon_auth."user"(id,name,email,"emailVerified") VALUES
  ('11111111-1111-4111-8111-111111111111','Synthetic One','one@backup-test.invalid',true),
  ('22222222-2222-4222-8222-222222222222','Synthetic, "Two"','two@backup-test.invalid',true),
  ('33333333-3333-4333-8333-333333333333',NULL,'three@backup-test.invalid',false);
CREATE TABLE neon_auth.session(id uuid PRIMARY KEY,token text NOT NULL);
CREATE TABLE neon_auth.verification(id uuid PRIMARY KEY,value text NOT NULL);
CREATE TABLE neon_auth.jwks(id uuid PRIMARY KEY,"privateKey" text NOT NULL);
CREATE TABLE neon_auth.account(id uuid PRIMARY KEY,password text);
INSERT INTO neon_auth.session VALUES (gen_random_uuid(),'${CANARIES[0]}');
INSERT INTO neon_auth.verification VALUES (gen_random_uuid(),'${CANARIES[1]}');
INSERT INTO neon_auth.jwks VALUES (gen_random_uuid(),'${CANARIES[2]}');
INSERT INTO neon_auth.account VALUES (gen_random_uuid(),'${CANARIES[3]}');`);

// The whole source, including what a backup must not read, as one value: unchanged means nothing was written.
const stateOf=database=>psql(database,`SELECT md5(string_agg(x,'|' ORDER BY x)) FROM (
  SELECT c.oid::regclass::text||':'||md5(query_to_xml(format('SELECT * FROM %s t ORDER BY t::text',c.oid::regclass),true,true,'')::text) AS x
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE c.relkind='r' AND n.nspname IN ('public','pool_platform_private','neon_auth')
  UNION ALL SELECT 'functions:'||md5(string_agg(p.proname||md5(p.prosrc)||coalesce(p.proacl::text,''),',' ORDER BY p.proname,p.oid))
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') s`);
const sourceState=()=>stateOf(source);
const clusterState=()=>psql(admin,`SELECT (SELECT string_agg(datname,',' ORDER BY datname) FROM pg_database)
  ||' | '||(SELECT string_agg(rolname,',' ORDER BY rolname) FROM pg_roles WHERE rolname NOT LIKE 'pg\\_%')`);
const everyStoredByte=dir=>Buffer.concat(fs.readdirSync(dir).map(name=>fs.readFileSync(path.join(dir,name))));
const rewriteManifest=(dir,change)=>{
  const file=path.join(dir,FILES.manifest),manifest=JSON.parse(fs.readFileSync(file,'utf8'));
  change(manifest);
  fs.writeFileSync(file,`${JSON.stringify(manifest,null,1)}\n`);
  const sums=parseSums(fs.readFileSync(path.join(dir,FILES.sums),'utf8'));
  sums.set(FILES.manifest,crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
  fs.writeFileSync(path.join(dir,FILES.sums),sumsText([...sums].map(([name,sha256])=>({name,sha256}))));
};
const copyBackup=(from,name)=>{const to=path.join(work,name);fs.cpSync(from,to,{recursive:true});return to};

// The role cases at the end of this file: a database of their own, an owner shaped like the Neon owner role, and
// the role under test. Roles are cluster-wide, so they carry this process id and are removed again.
const roleDb=`pool_backup_role_${process.pid}`,ownerLike=`backup_test_owner_${process.pid}`,backupRole=`pool_platform_backup_t${process.pid}`;
let createdProviderRole=false;

test.after(()=>{
  psql(admin,`DROP DATABASE IF EXISTS ${source} WITH (FORCE)`);
  psql(admin,`DROP DATABASE IF EXISTS ${roleDb} WITH (FORCE)`);
  psql(admin,`DROP ROLE IF EXISTS ${backupRole}`);
  psql(admin,`DROP ROLE IF EXISTS ${ownerLike}`);
  if(createdProviderRole)psql(admin,'DROP ROLE IF EXISTS neon_auth');
  fs.rmSync(work,{recursive:true,force:true});
});

const plainDir=path.join(work,'plain');
let plain;
test('a backup reads one snapshot, writes nothing to the source, and records what it holds',async()=>{
  const before=sourceState();
  const logged=[];
  plain=await runBackup({outDir:plainDir,plaintext:true,label:'unit test',env:sourceEnv,log:line=>logged.push(line)});
  assert.equal(sourceState(),before,'the source is byte-identical after the backup');
  const {manifest}=plain;
  assert.equal(manifest.snapshot.single_snapshot,true);
  assert.deepEqual(manifest.scope.schemas,['pool_platform_private','public']);
  assert.deepEqual(manifest.scope.never_exported,[...NEVER_EXPORTED]);
  const byName=Object.fromEntries(manifest.tables.map(t=>[t.table,t.rows]));
  assert.equal(byName['public.pool_platform_submissions'],3);
  assert.equal(byName['public.pool_platform_week_result_revisions'],1);
  assert.equal(byName['public.pool_platform_week_result_evidence'],1);
  assert.equal(byName['pool_platform_private.auth_issuer'],1);
  assert.equal(Object.keys(byName).some(name=>name.startsWith('neon_auth.')),false);
  assert.ok(manifest.inventory.policies.some(p=>p.name==='pool_platform_week_read'&&p.roles.includes('authenticated')));
  assert.ok(manifest.inventory.triggers.some(t=>t.name==='pool_platform_result_revisions_no_truncate'));
  assert.ok(manifest.inventory.sequences.some(s=>s.sequence.includes('pool_platform_submission_audit')&&Number(s.last_value)===3));
  const wrapper=manifest.inventory.functions.find(f=>f.function.startsWith('public.pool_platform_attest_week_final_results_with_source('));
  assert.deepEqual(wrapper.acl.map(([grantee,privilege])=>`${grantee}:${privilege}`).filter(x=>!x.startsWith(wrapper.owner)),['authenticated:EXECUTE']);
  assert.ok(manifest.roles.includes('authenticated'));
  assert.deepEqual(fs.readdirSync(plainDir).sort(),[FILES.sums,FILES.archive,FILES.identity,FILES.manifest,FILES.schema].sort());
  assert.equal(fs.statSync(plainDir).mode&0o777,0o700);
  for(const name of fs.readdirSync(plainDir))assert.equal(fs.statSync(path.join(plainDir,name)).mode&0o777,0o600,name);
  await verifyStoredFiles(plainDir);
  assert.equal(fs.readFileSync(path.join(plainDir,FILES.archive)).subarray(0,5).toString(),'PGDMP');
  assert.equal(byName['public.pool_platform_bulk_fixture'],20000);
  assert.ok(fs.statSync(path.join(plainDir,FILES.archive)).size>512*1024,'the archive is many pipe buffers long');
  const everything=`${everyStoredByte(plainDir).toString('latin1')}\n${logged.join('\n')}`;
  assert.equal(everything.includes(sourceEnv.PGPASSWORD),false,'no credential in any file or log line');
});

test('identity-provider secrets are never exported; the identity map holds only the mapping columns',()=>{
  const stored=everyStoredByte(plainDir).toString('latin1');
  for(const canary of CANARIES)assert.equal(stored.includes(canary),false,canary);
  const csv=fs.readFileSync(path.join(plainDir,FILES.identity),'utf8').trimEnd().split('\n');
  assert.equal(csv[0],'id,email,email_verified,name,created_at,banned');
  assert.equal(csv.length,4);
  assert.match(csv[2],/^22222222-2222-4222-8222-222222222222,two@backup-test\.invalid,t,"Synthetic, ""Two""",/);
  assert.equal(plain.manifest.scope.identity.rows,3);
  assert.equal(plain.manifest.scope.identity.contains_personal_data,true);
  const schemaSql=fs.readFileSync(path.join(plainDir,FILES.schema),'utf8');
  assert.equal(/CREATE TABLE neon_auth\./.test(schemaSql),false);
});

test('the restore drill passes, restores owners, grants and policies, and leaves the server as it found it',async()=>{
  const before=sourceState(),cluster=clusterState();
  const reportFile=path.join(work,'drill.json');
  const report=await runRestoreVerify({backupDir:plainDir,operator:'unit test',reportFile,env:process.env});
  assert.deepEqual(report.differences,[]);
  assert.equal(report.result,'PASS');
  assert.equal(report.tables_compared,plain.manifest.tables.length);
  assert.equal(report.rows_compared,plain.manifest.tables.reduce((n,t)=>n+t.rows,0));
  assert.equal(report.target.dropped_afterwards,true);
  assert.equal(typeof report.restore_seconds,'number');
  assert.equal(JSON.parse(fs.readFileSync(reportFile,'utf8')).operator,'unit test');
  assert.equal(clusterState(),cluster,'no database and no role is left behind');
  assert.equal(sourceState(),before,'the drill never touched the source');
});

test('a kept drill database really holds the restored rows, the append-only triggers and no provider schema',async()=>{
  const report=await runRestoreVerify({backupDir:plainDir,keep:true,env:process.env});
  const database=report.target.database;
  try{
    assert.equal(report.result,'PASS');
    assert.equal(report.target.dropped_afterwards,false);
    assert.equal(psql(database,`SELECT source_reference FROM public.pool_platform_week_result_evidence`),'Synthetic evidence reference for the backup test');
    assert.equal(psql(database,`SELECT count(*) FROM pg_namespace WHERE nspname IN ('neon_auth','auth')`),'0');
    assert.equal(psql(database,`SELECT has_function_privilege('authenticated','public.pool_platform_attest_week_final_results(uuid,integer,jsonb,text,text)','EXECUTE')`),'f');
    assert.throws(()=>psql(database,'TRUNCATE public.pool_platform_week_result_revisions CASCADE'),/result_revisions_are_append_only/);
    assert.throws(()=>psql(database,'DELETE FROM public.pool_platform_week_result_evidence'),/result_revisions_are_append_only/);
  }finally{
    psql(admin,`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  }
});

test('roles that exist only on the source are created for the drill as NOLOGIN and removed afterwards',async()=>{
  // Roles are cluster-wide, and here the source and the drill share one cluster. So the roles are dropped between
  // the backup and the drill: an owner, a grantee, a policy role and a default-privileges role, as a platform has.
  const database=`pool_backup_roles_${process.pid}`,roles=['backup_test_owner','backup_test_reader','backup_test_platform'];
  const dropAll=()=>{
    psql(admin,`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    for(const role of roles)psql(admin,`DROP ROLE IF EXISTS ${role}`);
  };
  dropAll();
  try{
    for(const role of roles)psql(admin,`CREATE ROLE ${role} NOLOGIN`);
    psql(admin,`CREATE DATABASE ${database}`);
    psql(database,`CREATE TABLE public.pool_platform_weeks(id integer PRIMARY KEY,label text NOT NULL);
      INSERT INTO public.pool_platform_weeks VALUES (1,'one'),(2,'two');
      ALTER TABLE public.pool_platform_weeks OWNER TO backup_test_owner;
      GRANT SELECT ON public.pool_platform_weeks TO backup_test_reader;
      ALTER TABLE public.pool_platform_weeks ENABLE ROW LEVEL SECURITY;
      CREATE POLICY readers ON public.pool_platform_weeks FOR SELECT TO backup_test_reader USING (id>0);
      ALTER DEFAULT PRIVILEGES FOR ROLE backup_test_platform IN SCHEMA public GRANT SELECT ON TABLES TO backup_test_reader;`);
    const dir=path.join(work,'roles');
    const {manifest}=await runBackup({outDir:dir,plaintext:true,identity:'none',env:{...process.env,PGDATABASE:database}});
    assert.deepEqual(manifest.roles.filter(role=>role.startsWith('backup_test_')),[...roles].sort());
    assert.equal(manifest.inventory.default_privileges.length,1);
    assert.equal(manifest.scope.identity,null);
    dropAll();
    const cluster=clusterState();
    assert.equal(cluster.includes('backup_test_'),false);
    const report=await runRestoreVerify({backupDir:dir,env:process.env});
    assert.deepEqual(report.differences,[]);
    assert.equal(report.result,'PASS');
    assert.equal(report.rows_compared,2);
    assert.equal(clusterState(),cluster,'the roles created for the drill are gone again');
  }finally{
    dropAll();
  }
});

test('a damaged, altered or padded backup is refused or reported, never passed',async()=>{
  const damaged=copyBackup(plainDir,'damaged');
  const archive=path.join(damaged,FILES.archive),bytes=fs.readFileSync(archive);
  bytes[bytes.length-20]^=0xff;
  fs.writeFileSync(archive,bytes);
  await assert.rejects(runRestoreVerify({backupDir:damaged,env:process.env}),/does not match SHA256SUMS/);

  const padded=copyBackup(plainDir,'padded');
  fs.writeFileSync(path.join(padded,'extra.sql'),'-- not part of the backup\n');
  await assert.rejects(runRestoreVerify({backupDir:padded,env:process.env}),/exactly the files/);

  const fewerRows=copyBackup(plainDir,'fewer-rows');
  rewriteManifest(fewerRows,m=>{m.tables.find(t=>t.table==='public.pool_platform_submissions').rows=2});
  const rowsReport=await runRestoreVerify({backupDir:fewerRows,env:process.env});
  assert.equal(rowsReport.result,'FAIL');
  assert.match(rowsReport.differences.join('\n'),/public\.pool_platform_submissions: 3 rows restored, 2 in the backup/);

  const otherContent=copyBackup(plainDir,'other-content');
  rewriteManifest(otherContent,m=>{m.tables.find(t=>t.table==='public.pool_platform_entries').sha256='0'.repeat(64)});
  assert.match((await runRestoreVerify({backupDir:otherContent,env:process.env})).differences.join('\n'),/pool_platform_entries: row content differs/);

  const otherGrant=copyBackup(plainDir,'other-grant');
  rewriteManifest(otherGrant,m=>{m.inventory.functions.find(f=>f.function.startsWith('public.pool_platform_attest_week_final_results(')).acl.push(['authenticated','EXECUTE',false])});
  assert.match((await runRestoreVerify({backupDir:otherGrant,env:process.env})).differences.join('\n'),/functions: public\.pool_platform_attest_week_final_results\(.*differs from the backup/);

  const otherPolicy=copyBackup(plainDir,'other-policy');
  rewriteManifest(otherPolicy,m=>{m.inventory.policies=[]});
  assert.match((await runRestoreVerify({backupDir:otherPolicy,env:process.env})).differences.join('\n'),/policies: .*pool_platform_week_read exists after the restore but is not in the backup/);
});

test('a backup written by a newer pg_dump than the pg_restore at hand is refused before anything is created, with the remedy',async()=>{
  const dir=copyBackup(plainDir,'newer-dump');
  rewriteManifest(dir,manifest=>{manifest.source.pg_dump_version='99.1'});
  const cluster=clusterState();
  await assert.rejects(runRestoreVerify({backupDir:dir,env:process.env}),
    error=>error instanceof BackupError
      &&/^pg_restore \S+ is older than the pg_dump that wrote this backup \(99\.1\): use the PostgreSQL 99 client tools \(--pg-bin\)$/.test(error.message));
  assert.equal(clusterState(),cluster,'nothing was created');
});

test('a client tool is asked for its version in the environment it will run in',async()=>{
  // A stand-in for a client wrapper that chooses a version by connection target, as Debian's pg_wrapper does.
  const bin=fs.mkdtempSync(path.join(work,'wrapper-'));
  fs.writeFileSync(path.join(bin,'pg_dump'),'#!/bin/sh\nif [ "$PGHOST" = "remote.invalid" ]; then echo "pg_dump (PostgreSQL) 18.6"; else echo "pg_dump (PostgreSQL) 16.15 (Ubuntu)"; fi\n',{mode:0o755});
  const base={PATH:process.env.PATH};
  assert.deepEqual(await toolVersion(bin,'pg_dump',base),{major:16,text:'16.15'});
  assert.deepEqual(await toolVersion(bin,'pg_dump',{...base,PGHOST:'remote.invalid'}),{major:18,text:'18.6'});
});

test('a restore drill refuses every target that is not on this machine, before connecting',async()=>{
  const nowhere=path.join(work,'no-such-backup'),noTools=path.join(work,'no-tools');
  fs.mkdirSync(noTools);
  for(const [name,env] of Object.entries({
    'a Neon endpoint':{PGHOST:'ep-example-12345678.c-8.us-east-2.aws.neon.tech'},
    'a pooler':{PGHOST:'ep-example-12345678-pooler.c-8.us-east-2.aws.neon.tech'},
    'another host':{PGHOST:'db.internal.example'},
    'a private address':{PGHOST:'10.0.0.5'},
    'two hosts':{PGHOST:'localhost,db.internal.example'},
    'PGHOSTADDR':{PGHOST:'localhost',PGHOSTADDR:'203.0.113.10'},
    'a service file entry':{PGSERVICE:'production'},
    'a connection URL':{PGHOST:'localhost',DATABASE_URL:'postgres://db.internal.example/app'}})){
    // binDir holds no tools: reaching for psql or pg_restore would fail differently, so this proves the order.
    await assert.rejects(runRestoreVerify({backupDir:nowhere,binDir:noTools,env}),
      error=>error instanceof BackupError&&/refusing/.test(error.message),name);
  }
  for(const PGHOST of ['','localhost','127.0.0.1','::1','/var/run/postgresql'])assert.equal(assertLoopbackTarget({PGHOST}),true);
});

test('a backup never overwrites, and encryption is an explicit choice',async()=>{
  await assert.rejects(runBackup({outDir:plainDir,plaintext:true,env:sourceEnv}),/new or empty directory/);
  await assert.rejects(runBackup({outDir:path.join(work,'neither'),env:sourceEnv}),/exactly one/);
  assert.throws(()=>backupArguments(['--out','x']),/choose exactly one/);
  assert.throws(()=>backupArguments(['--out','x','--plaintext','--encrypt','age:age1'+'q'.repeat(58)]),/choose exactly one/);
  assert.throws(()=>backupArguments(['--out','x','--plaintext','--dsn','postgres://secret']),/unknown argument/);
  assert.throws(()=>parseEncryption('age:not-a-key'),/age1/);
  assert.throws(()=>parseEncryption('openssl:secret'),/--encrypt takes/);
  assert.throws(()=>parseDecryption('age:/no/such/identity'),/does not exist/);
  assert.throws(()=>drillArguments([]),/--backup is required/);
  assert.equal(parseEncryption('age:age1'+'q'.repeat(58)).command,'age');
  assert.deepEqual(parseEncryption(`age:age1${'q'.repeat(58)},age1${'p'.repeat(58)}`).args,['-r','age1'+'q'.repeat(58),'-r','age1'+'p'.repeat(58)]);
  for(const bad of [`age:age1${'q'.repeat(58)},age1${'q'.repeat(58)}`,`age:age1${'q'.repeat(58)},`,`age:age1${'q'.repeat(58)},not-a-key`,
    `age:${Array.from('abcde',c=>'age1'+c.repeat(58)).join(',')}`])assert.throws(()=>parseEncryption(bad),/age1/,bad);
  assert.equal(parseEncryption('gpg:0123456789ABCDEF0123456789ABCDEF01234567').command,'gpg');
  // A failed run leaves no partial backup behind.
  const failing=path.join(work,'failing');
  await assert.rejects(runBackup({outDir:failing,plaintext:true,env:{...sourceEnv,PGDATABASE:'no_such_database_for_backup_test'}}));
  assert.deepEqual(fs.readdirSync(failing),[]);
  // Not a pool-platform database: refused rather than "backed up".
  await assert.rejects(runBackup({outDir:path.join(work,'wrong-db'),plaintext:true,env:{...sourceEnv,PGDATABASE:admin}}),/does not look like a pool-platform database/);
});

test('an encryption command that cannot start or refuses is named as the cause, and nothing is left behind',async()=>{
  // The dump then only dies of a broken pipe. The message must name the encryption command, not pg_dump.
  const missing=path.join(work,'sealer-missing');
  await assert.rejects(runBackup({outDir:missing,env:sourceEnv,
    encrypt:{tool:'age',suffix:'.age',command:'age-is-not-installed-here',args:[]}}),/^BackupError: age-is-not-installed-here could not be started \(ENOENT\)$/);
  assert.deepEqual(fs.readdirSync(missing),[]);
  const refusing=path.join(work,'sealer-refusing');
  await assert.rejects(runBackup({outDir:refusing,env:sourceEnv,
    encrypt:{tool:'gpg',suffix:'.gpg',command:process.execPath,args:['-e','process.stderr.write("no public key for that recipient\\n");process.exit(2)']}}),
    /failed: no public key for that recipient$/);
  assert.deepEqual(fs.readdirSync(refusing),[]);
});

test('equivalent expressions compare equal after a reload; a changed one does not',()=>{
  const manifest={tables:[],inventory:{schemas:[],tables:[],indexes:[],functions:[],triggers:[],policies:[],sequences:[],default_privileges:[],
    constraints:[{table:'public.t',name:'c',type:'c',definition:'CHECK ((((a >= 12) AND (a <= 500)) AND (b !~ \'x\'::text)))'}]}};
  const restored=definition=>({fingerprints:[],inventory:{...manifest.inventory,constraints:[{table:'public.t',name:'c',type:'c',definition}]}});
  assert.deepEqual(compareWithManifest(manifest,restored('CHECK (((a >= 12) AND (a <= 500) AND (b !~ \'x\'::text)))')),[]);
  assert.deepEqual(compareWithManifest(manifest,restored('CHECK (((a >= 12) AND (a <= 400) AND (b !~ \'x\'::text)))')),['constraints: public.t:c differs from the backup']);
});

test('the tools only run local PostgreSQL and encryption commands: no network client, no provider API',()=>{
  const allowed=new Set(['node:crypto','node:fs','node:os','node:path','node:child_process','node:stream','node:stream/promises','node:url','./backup-core.mjs']);
  for(const name of ['backup-core.mjs','portable-backup.mjs','restore-verify.mjs']){
    const code=fs.readFileSync(path.join(here,'../../ops/backup',name),'utf8');
    const imports=[...code.matchAll(/^import .* from '([^']+)';$/gm)].map(match=>match[1]);
    assert.ok(imports.length>0,name);
    for(const module of imports)assert.ok(allowed.has(module),`${name} imports ${module}`);
    assert.equal(/\bimport\(|\brequire\(/.test(code),false,`${name} loads a module dynamically`);
    const statements=code.replace(/^\s*\/\/.*$/gm,'');
    assert.equal(/\bfetch\(|XMLHttpRequest|WebSocket|\bconnect\(/.test(statements),false,name);
    assert.equal(/restore_snapshot|set_default_branch|console\.neon\.tech|api\.netlify\.com/i.test(statements),false,name);
  }
});

test('encrypted with age: no plaintext on disk, and the drill decrypts in a stream',{skip:!has('age')&&'age is not installed'},async()=>{
  const identity=path.join(work,'age-identity.txt');
  execFileSync('age-keygen',['-o',identity],{stdio:'pipe'});
  const recipient=/public key: (age1[0-9a-z]+)/.exec(fs.readFileSync(identity,'utf8'))[1];
  const dir=path.join(work,'age');
  const {manifest}=await runBackup({outDir:dir,encrypt:parseEncryption(`age:${recipient}`),env:sourceEnv});
  assert.deepEqual(manifest.encryption,{tool:'age'});
  assert.deepEqual(fs.readdirSync(dir).sort(),[FILES.sums,`${FILES.archive}.age`,`${FILES.identity}.age`,FILES.manifest,FILES.schema].sort());
  const stored=everyStoredByte(dir).toString('latin1');
  assert.equal(stored.includes('PGDMP'),false,'the archive is not stored in the clear');
  for(const secret of ['backup-test.invalid','SYNTHETIC Alice','Synthetic evidence reference',...CANARIES])assert.equal(stored.includes(secret),false,secret);
  const sealed=manifest.files.find(f=>f.name.startsWith(FILES.archive));
  assert.equal(sealed.encrypted,true);
  assert.match(sealed.plaintext_sha256,/^[0-9a-f]{64}$/);
  assert.notEqual(sealed.plaintext_sha256,sealed.sha256);
  await assert.rejects(runRestoreVerify({backupDir:dir,env:process.env}),/is encrypted: pass --decrypt/);
  const report=await runRestoreVerify({backupDir:dir,decrypt:parseDecryption(`age:${identity}`),env:process.env});
  assert.deepEqual(report.differences,[]);
  assert.equal(report.result,'PASS');
  const stranger=path.join(work,'age-stranger.txt');
  execFileSync('age-keygen',['-o',stranger],{stdio:'pipe'});
  const cluster=clusterState();
  await assert.rejects(runRestoreVerify({backupDir:dir,decrypt:parseDecryption(`age:${stranger}`),env:process.env}),/age failed|pg_restore failed/);
  assert.equal(clusterState(),cluster,'a failed drill also leaves nothing behind');
  await assert.rejects(runRestoreVerify({backupDir:plainDir,decrypt:parseDecryption(`age:${identity}`),env:process.env}),/is not encrypted/);
});

test('encrypted with age for two recipients: either key restores it alone, a third key does not',{skip:!has('age')&&'age is not installed'},async()=>{
  // What a cloud job does: the keeper's public key, plus a key made in the job, used for the drill and thrown away.
  const keys=['keeper','job'].map(name=>{
    const file=path.join(work,`age-two-${name}.txt`);
    execFileSync('age-keygen',['-o',file],{stdio:'pipe'});
    return{file,recipient:/public key: (age1[0-9a-z]+)/.exec(fs.readFileSync(file,'utf8'))[1]};
  });
  const dir=path.join(work,'age-two');
  const {manifest}=await runBackup({outDir:dir,encrypt:parseEncryption(`age:${keys.map(key=>key.recipient).join(',')}`),env:sourceEnv});
  assert.deepEqual(manifest.encryption,{tool:'age'});
  assert.equal(everyStoredByte(dir).toString('latin1').includes('PGDMP'),false,'the archive is not stored in the clear');
  for(const key of keys){
    const report=await runRestoreVerify({backupDir:dir,decrypt:parseDecryption(`age:${key.file}`),env:process.env});
    assert.deepEqual([report.result,report.differences],['PASS',[]],key.file);
  }
  const stranger=path.join(work,'age-two-stranger.txt');
  execFileSync('age-keygen',['-o',stranger],{stdio:'pipe'});
  await assert.rejects(runRestoreVerify({backupDir:dir,decrypt:parseDecryption(`age:${stranger}`),env:process.env}),/age failed|pg_restore failed/);
});

test('encrypted with gpg: the drill passes with the matching key',{skip:!has('gpg')&&'gpg is not installed'},async()=>{
  // gpg-agent listens on a socket inside GNUPGHOME, and a socket path is limited to about 100 bytes.
  const home=fs.mkdtempSync(path.join(os.tmpdir().length>40?'/tmp':os.tmpdir(),'gk-'));
  const previous=process.env.GNUPGHOME;
  process.env.GNUPGHOME=home;
  try{
    fs.chmodSync(home,0o700);
    execFileSync('gpg',['--batch','--pinentry-mode','loopback','--passphrase','','--quick-generate-key','backup-test@backup-test.invalid','ed25519','cert','1d'],{stdio:'pipe'});
    const fingerprint=/^fpr:+([0-9A-F]{40}):/m.exec(execFileSync('gpg',['--batch','--with-colons','--list-keys'],{encoding:'utf8'}))[1];
    execFileSync('gpg',['--batch','--pinentry-mode','loopback','--passphrase','','--quick-add-key',fingerprint,'cv25519','encr','1d'],{stdio:'pipe'});
    const dir=path.join(work,'gpg');
    await runBackup({outDir:dir,encrypt:parseEncryption(`gpg:${fingerprint}`),env:sourceEnv});
    assert.equal(everyStoredByte(dir).toString('latin1').includes('PGDMP'),false);
    const report=await runRestoreVerify({backupDir:dir,decrypt:parseDecryption('gpg'),env:process.env});
    assert.deepEqual(report.differences,[]);
    assert.equal(report.result,'PASS');
  }finally{
    spawnSync('gpgconf',['--kill','all'],{stdio:'ignore'});
    if(previous===undefined)delete process.env.GNUPGHOME;else process.env.GNUPGHOME=previous;
    fs.rmSync(home,{recursive:true,force:true});
  }
});

// The role a real backup connects as: ops/backup/backup-role.sql. It is rehearsed in a database of its own whose
// tables belong to a non-superuser shaped like the Neon owner role (CREATEROLE and BYPASSRLS, a member of the role
// that owns the identity provider's schema), because that is who runs the scripts on Neon: a superuser would hide
// every privilege rule they depend on. The backup then connects as the new role, over TCP, with a password.
const roleScript=name=>{
  const text=fs.readFileSync(path.join(here,'../../ops/backup',name),'utf8');
  const setting="SELECT set_config('backup.role', 'pool_platform_backup', true);";
  assert.equal(text.split(setting).length,2,`${name} has exactly one role setting line`);
  assert.equal(/^\\/m.test(text),false,`${name} is plain SQL, with no psql command, so that an SQL editor can run it`);
  return text.replace(setting,`SELECT set_config('backup.role', '${backupRole}', true);`);
};
const asOwner=sql=>spawnSync('psql',['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-d',roleDb],
  {input:`SET SESSION AUTHORIZATION ${ownerLike};\n${sql}`,encoding:'utf8'});
const tcpHost=process.env.PGHOST&&!process.env.PGHOST.startsWith('/')?process.env.PGHOST:'127.0.0.1';
const rolePassword=crypto.randomBytes(24).toString('base64url');
const roleEnv={...process.env,PGHOST:tcpHost,PGDATABASE:roleDb,PGUSER:backupRole,PGPASSWORD:rolePassword};
const asBackupRole=(sql,env=roleEnv)=>spawnSync('psql',['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-c',sql],{env,encoding:'utf8'});
const roleCount=()=>psql(roleDb,`SELECT count(*) FROM pg_roles WHERE rolname='${backupRole}'`);
// These cases connect two ways (the role over TCP, the drill as this file's administrator), and a client wrapper
// that chooses a PostgreSQL version by connection target would give each end different tools. One directory for both.
const serverMajor=psql(admin,`SELECT current_setting('server_version_num')::int/10000`);
const pinnedBin=fs.existsSync(`/usr/lib/postgresql/${serverMajor}/bin/pg_dump`)?`/usr/lib/postgresql/${serverMajor}/bin`:null;
// Every privilege on the application and identity schemas, every role and every membership, with defaults spelled
// out: PostgreSQL stores an object's default privileges explicitly once a grant has been made and revoked, which is
// the same set of privileges.
const privileges=()=>psql(roleDb,`SELECT md5(coalesce(string_agg(x,'|' ORDER BY x),''))||' '||count(*) FROM (
  SELECT 'rel:'||c.oid::regclass||':'||a.grantor::regrole||'>'||CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END||':'||a.privilege_type||':'||a.is_grantable AS x
  FROM pg_class c,aclexplode(coalesce(c.relacl,acldefault(CASE WHEN c.relkind='S' THEN 's'::"char" ELSE 'r'::"char" END,c.relowner))) a
  WHERE c.relkind IN ('r','S','v','m','p','f') AND c.relnamespace IN ('public'::regnamespace,'pool_platform_private'::regnamespace,'neon_auth'::regnamespace)
  UNION ALL SELECT 'schema:'||n.nspname||':'||a.grantor::regrole||'>'||CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END||':'||a.privilege_type||':'||a.is_grantable
  FROM pg_namespace n,aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a WHERE n.nspname IN ('public','pool_platform_private','neon_auth')
  UNION ALL SELECT 'column:'||t.attrelid::regclass||'.'||t.attname||':'||a.grantor::regrole||'>'||CASE WHEN a.grantee=0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END||':'||a.privilege_type
  FROM pg_attribute t,aclexplode(t.attacl) a WHERE t.attacl IS NOT NULL
  UNION ALL SELECT 'role:'||r.rolname||':'||r.rolcanlogin||r.rolsuper||r.rolbypassrls||r.rolcreaterole FROM pg_roles r WHERE r.rolname !~ '^pg_'
  UNION ALL SELECT 'member:'||m.roleid::regrole||'<'||m.member::regrole||':'||m.admin_option FROM pg_auth_members m) s`);
let privilegesBefore;

test('the backup role: created without a password by the tables’ owner, it takes the backup a superuser takes, and the drill passes',async()=>{
  createdProviderRole=psql(admin,`SELECT count(*) FROM pg_roles WHERE rolname='neon_auth'`)==='0';
  psql(admin,`DROP DATABASE IF EXISTS ${roleDb} WITH (FORCE)`);
  // A copy of the source as it stands. A session of an earlier case may still be closing; a template must be idle.
  for(let attempt=1;;attempt++){
    try{psql(admin,`CREATE DATABASE ${roleDb} TEMPLATE ${source}`);break}
    catch(error){
      if(attempt===10||!/being accessed by other users/.test(String(error.stderr)))throw error;
      spawnSync('sleep',['0.3']);
    }
  }
  psql(roleDb,`
    DO $provider$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='neon_auth') THEN CREATE ROLE neon_auth NOLOGIN; END IF; END $provider$;
    CREATE ROLE ${ownerLike} NOLOGIN CREATEROLE BYPASSRLS;
    GRANT neon_auth TO ${ownerLike};
    ALTER DATABASE ${roleDb} OWNER TO ${ownerLike};
    ALTER SCHEMA pool_platform_private OWNER TO ${ownerLike};
    ALTER SCHEMA neon_auth OWNER TO neon_auth;
    DO $owners$ DECLARE r record; BEGIN
      FOR r IN SELECT c.oid::regclass AS relation,n.nspname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
               WHERE c.relkind='r' AND n.nspname IN ('public','pool_platform_private','neon_auth') LOOP
        EXECUTE format('ALTER TABLE %s OWNER TO %I',r.relation,CASE WHEN r.nspname='neon_auth' THEN 'neon_auth' ELSE '${ownerLike}' END);
      END LOOP; END $owners$;`);
  const passwordRequired=asBackupRole('SELECT 1',{...roleEnv,PGUSER:psql(admin,'SELECT session_user'),PGPASSWORD:'deliberately-not-the-password'}).status!==0;

  // The test database's identity stand-in is callable by everyone. On Neon no application function is, and the
  // script refuses to create a role that could call one: nothing is kept.
  const untouched=privileges(),stateUntouched=stateOf(roleDb);
  const refused=asOwner(roleScript('backup-role.sql'));
  assert.notEqual(refused.status,0);
  assert.match(refused.stderr,/verification failed: \S+ could call pool_platform_current_user_id\(\)/);
  assert.equal(roleCount(),'0','a failed verification keeps nothing');
  assert.equal(privileges(),untouched);
  assert.equal(stateOf(roleDb),stateUntouched);
  psql(roleDb,`REVOKE ALL ON FUNCTION public.pool_platform_current_user_id() FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.pool_platform_current_user_id() TO authenticated`);

  privilegesBefore=privileges();
  const stateBefore=stateOf(roleDb);
  const created=asOwner(roleScript('backup-role.sql'));
  assert.equal(created.status,0,created.stderr);
  assert.match(created.stderr,/created without a password and verified: read-only/);
  assert.equal(psql(roleDb,`SELECT rolcanlogin||','||rolbypassrls||','||rolsuper||','||rolcreatedb||','||rolcreaterole||','||rolreplication||','||rolconnlimit
    ||','||(SELECT count(*) FROM pg_auth_members m WHERE m.member=r.oid) FROM pg_roles r WHERE rolname='${backupRole}'`),'true,true,false,false,false,false,4,0');
  // Run again (as after a release), it brings the role up to date: here nothing is new, so nothing changes.
  const privilegesCreated=privileges();
  const again=asOwner(roleScript('backup-role.sql'));
  assert.equal(again.status,0,again.stderr);
  assert.match(again.stderr,/brought up to date and verified: read-only/);
  assert.equal(privileges(),privilegesCreated,'running it again grants nothing new');
  assert.equal(stateOf(roleDb),stateBefore,'creating the role changes no row and no function');
  if(passwordRequired)assert.notEqual(asBackupRole('SELECT 1').status,0,'without a password the role cannot connect');
  // Setting the password is the owner's own step and is never part of the script.
  psql(admin,`ALTER ROLE ${backupRole} PASSWORD '${rolePassword}'`);
  assert.equal(asBackupRole('SELECT current_user').stdout.trim(),backupRole);

  const byRole=await runBackup({outDir:path.join(work,'by-role'),plaintext:true,env:roleEnv,binDir:pinnedBin});
  const byAdmin=await runBackup({outDir:path.join(work,'by-admin'),plaintext:true,env:{...process.env,PGDATABASE:roleDb},binDir:pinnedBin});
  assert.ok(byRole.manifest.tables.length>=10);
  assert.deepEqual(byRole.manifest.tables,byAdmin.manifest.tables,'every table, every row, the same fingerprints');
  assert.deepEqual(byRole.manifest.inventory,byAdmin.manifest.inventory);
  assert.equal(byRole.manifest.scope.identity.rows,3);
  assert.deepEqual(fs.readFileSync(path.join(work,'by-role',FILES.identity)),fs.readFileSync(path.join(work,'by-admin',FILES.identity)));
  for(const canary of CANARIES)assert.equal(everyStoredByte(path.join(work,'by-role')).toString('latin1').includes(canary),false,canary);
  const report=await runRestoreVerify({backupDir:path.join(work,'by-role'),env:process.env,binDir:pinnedBin});
  assert.deepEqual(report.differences,[]);
  assert.equal(report.result,'PASS');
  assert.equal(stateOf(roleDb),stateBefore,'the backup wrote nothing');
});

test('the backup role can change nothing, call nothing, and read nothing of the identity provider beyond six mapping columns',()=>{
  const stateBefore=stateOf(roleDb);
  for(const [sql,pattern] of [
    ["UPDATE public.pool_platform_pools SET display_name='changed'",/permission denied for table pool_platform_pools/],
    ['DELETE FROM public.pool_platform_submissions',/permission denied for table pool_platform_submissions/],
    ['TRUNCATE public.pool_platform_week_result_revisions',/permission denied for table pool_platform_week_result_revisions/],
    ["INSERT INTO pool_platform_private.auth_issuer(issuer) VALUES ('https://changed.invalid')",/permission denied for table auth_issuer/],
    ['CREATE TABLE public.backup_role_probe(i integer)',/permission denied for schema public/],
    ["SELECT nextval('public.pool_platform_submission_audit_id_seq')",/permission denied for sequence pool_platform_submission_audit_id_seq/],
    ['SELECT public.pool_platform_current_user_id()',/permission denied for function pool_platform_current_user_id/],
    ["SELECT public.pool_platform_attest_week_final_results_with_source('d0000000-0000-4000-8000-000000000009',1,'{}'::jsonb,repeat('a',64),'probe')",
      /permission denied for function pool_platform_attest_week_final_results_with_source/],
    ['SELECT token FROM neon_auth.session',/permission denied for table session/],
    ['SELECT value FROM neon_auth.verification',/permission denied for table verification/],
    ['SELECT "privateKey" FROM neon_auth.jwks',/permission denied for table jwks/],
    ['SELECT password FROM neon_auth.account',/permission denied for table account/],
    ['SELECT "updatedAt" FROM neon_auth."user"',/permission denied for table user/],
    ['SELECT * FROM neon_auth."user"',/permission denied for table user/],
    [`SET ROLE ${ownerLike}`,/permission denied to set role/],
    ['CREATE ROLE backup_role_probe',/permission denied to create role/]
  ]){
    const result=asBackupRole(sql);
    assert.notEqual(result.status,0,sql);
    assert.match(result.stderr,pattern,sql);
  }
  assert.equal(asBackupRole('SELECT count(*) FROM (SELECT id,email,"emailVerified",name,"createdAt",banned FROM neon_auth."user") u').stdout.trim(),'3');
  assert.equal(stateOf(roleDb),stateBefore);
});

test('without BYPASSRLS the same role takes no backup: pg_dump stops at the first policy and nothing is written',async()=>{
  psql(admin,`ALTER ROLE ${backupRole} NOBYPASSRLS`);
  try{
    const dir=path.join(work,'under-a-policy');
    await assert.rejects(runBackup({outDir:dir,plaintext:true,env:roleEnv,binDir:pinnedBin}),
      error=>error instanceof BackupError&&/row-level security/.test(error.message));
    assert.deepEqual(fs.existsSync(dir)?fs.readdirSync(dir):[],[]);
  }finally{
    psql(admin,`ALTER ROLE ${backupRole} BYPASSRLS`);
  }
});

test('backup-role-drop.sql removes the role and every grant: privileges, roles and memberships are as they were',()=>{
  const stateBefore=stateOf(roleDb);
  const dropped=asOwner(roleScript('backup-role-drop.sql'));
  assert.equal(dropped.status,0,dropped.stderr);
  assert.match(dropped.stderr,/and its grants removed/);
  assert.equal(roleCount(),'0');
  assert.equal(privileges(),privilegesBefore);
  assert.equal(stateOf(roleDb),stateBefore);
  assert.match(asOwner(roleScript('backup-role-drop.sql')).stderr,/does not exist: nothing to remove/);
  // A role of that name that is not what backup-role.sql creates is left alone.
  psql(admin,`CREATE ROLE ${backupRole} NOLOGIN CREATEROLE`);
  try{
    const other=asOwner(roleScript('backup-role-drop.sql'));
    assert.notEqual(other.status,0);
    assert.match(other.stderr,/is not a backup role as backup-role\.sql creates it/);
    assert.equal(roleCount(),'1');
  }finally{
    psql(admin,`DROP ROLE ${backupRole}`);
  }
});
