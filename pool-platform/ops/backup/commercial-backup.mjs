#!/usr/bin/env node
// W1: one encrypted backup of Commercial production, verified by an isolated restore, end to end.
//
//   node ops/backup/commercial-backup.mjs --check                 is this Mac ready? (connects to nothing)
//   node ops/backup/commercial-backup.mjs --check-connection      the target checks only, as the backup role (no rows read)
//   node ops/backup/commercial-backup.mjs --rehearsal             the whole run on synthetic data in a disposable server
//   node ops/backup/commercial-backup.mjs --production --confirm commercial-production-export [--request <issue>]
//   node ops/backup/commercial-backup.mjs --setup --keeper <age1… public key> [--store <folder>] [--pg-bin <dir>]
//
// It is the verified portable tooling (portable-backup.mjs, restore-verify.mjs) and the drill-key pattern of
// cloud-backup-and-drill.sh, with what a production export needs around them, in this order:
//   hold     production is refused, before any connection, unless the owner's hold record (smokke-dashboard, main,
//            public/data/commercial-backup-hold.json) is AUTHORIZED for a window that includes now, and the run
//            carries the typed confirmation. The record says HOLD until the owner lifts it.
//   target   the connection is pinned in this file (direct endpoint, database, backup role, TLS verify-full); the
//            caller's PG* variables are dropped, and the password comes from ~/.pgpass only. Before anything is
//            read the server must say it is project/branch/endpoint X on PostgreSQL 18, connected as the backup
//            role with exactly the attributes backup-role.sql gives, unable to write anything or read Neon Auth's
//            secrets, able to read every table of the backup, and holding no table outside what a backup covers.
//   export   portable-backup.mjs, encrypted for the keeper's public key(s) and for a key made for this run.
//   package  one file, commercial-prod-<UTC>-<pid>.tar.gz.age (the name of the existing Drive copies).
//   drill    the package is decrypted with this run's key, unpacked, checked against SHA256SUMS and restored on a
//            disposable PostgreSQL 18 on this machine (Docker, loopback port), where every table's rows, the
//            schema and the permissions (owners, grants, policies, default privileges) must equal the manifest.
//   store    only then is the package copied into the "Commercial Pool Backups" folder (Google Drive for desktop),
//            never over an existing file, and read back byte for byte.
//   cleanup  this run's key is overwritten and deleted, the working copies and the drill server are removed,
//            whatever happened. What remains: the stored package (readable with the keeper's key alone) and
//            the evidence file.
// It never reads, prints or stores a private key or a database password, and calls no provider API.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {APPLICATION_SCHEMAS,BackupError,FILES,assertLoopbackTarget,exited,fileSha256,firstLine,openPlaintext,parseDecryption,
  parseEncryption,settlePipeline,tool,toolVersion} from './backup-core.mjs';
import {runBackup} from './portable-backup.mjs';
import {runRestoreVerify,verifyStoredFiles} from './restore-verify.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const appDir=path.resolve(here,'../..');

// The one database a production run reads. Nothing outside this file can change it.
export const PRODUCTION=Object.freeze({project:'fancy-brook-65396623',branch:'br-hidden-darkness-b55g0j83',endpoint:'ep-still-recipe-b5g7680z',
  host:'ep-still-recipe-b5g7680z.c-7.us-east-2.aws.neon.tech',port:'5432',database:'neondb',role:'pool_platform_backup',serverMajor:18});
export const STORE_FOLDER='Commercial Pool Backups';
export const HOLD_RECORD=Object.freeze({repository:'r88510179-collab/smokke-dashboard',ref:'main',path:'public/data/commercial-backup-hold.json',
  schema:'smokke/commercial-backup-hold/v1',scope:'commercial-production-export'});
export const CONFIRMATION='commercial-production-export';
export const MAX_AUTHORIZATION_DAYS=31;
export const EXIT=Object.freeze({PASS:0,FAIL:1,REFUSED:2,HOLD:3,TARGET:4});
// Schemas that may hold tables without being in the backup: the identity provider's, whose six mapping columns
// are the identity map and whose secrets are never exported.
export const IDENTITY_PROVIDER_SCHEMAS=Object.freeze(['neon_auth']);
export const IDENTITY_COLUMNS='id,email,email_verified,name,created_at,banned';
export const DEFAULT_CONFIG=path.join(os.homedir(),'.config','pool-platform','commercial-backup.json');
export const DRILL_IMAGE=/^postgres:18(?:\.\d+){0,2}(?:-[a-z0-9.]+)?(?:@sha256:[0-9a-f]{64})?$/;
// Where the drill server keeps its data: memory, never a disk volume (see startDrillServer).
export const DRILL_DATA_TMPFS='/var/lib/postgresql:rw,mode=0755';
const RECIPIENT=/^age1[0-9a-z]{58}$/;
const LOGIN=/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

// A refusal is a decision made before anything was exported; its kind is the exit status.
export class Refusal extends BackupError{constructor(kind,message){super(message);this.kind=kind}}
const refused=message=>new Refusal('REFUSED',message);

// --- small process helpers ---------------------------------------------------------------------------------------
export function run(command,args,{env=process.env,input=null,timeoutMs=120000,maxBytes=1<<20}={}){
  return new Promise((resolve,reject)=>{
    const child=spawn(command,args,{env,stdio:[input===null?'ignore':'pipe','pipe','pipe']});
    let out='',err='';
    const timer=setTimeout(()=>child.kill('SIGKILL'),timeoutMs);
    child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
    child.stdout.on('data',chunk=>{if(out.length<maxBytes)out+=chunk});
    child.stderr.on('data',chunk=>{if(err.length<maxBytes)err+=chunk});
    child.on('error',error=>{clearTimeout(timer);reject(new BackupError(`${path.basename(command)} could not be started (${error.code||'error'})`))});
    child.on('close',(code,signal)=>{
      clearTimeout(timer);
      if(code===0)resolve({stdout:out,stderr:err});
      else reject(new BackupError(`${path.basename(command)} failed: ${firstLine(err)||(signal?`stopped (${signal})`:`exit ${code}`)}`));
    });
    if(input!==null){child.stdin.on('error',()=>{});child.stdin.end(input)}
  });
}
const psqlRun=({binDir,env,database,sql})=>run(tool(binDir,'psql'),['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-d',database,'-f','-'],{env,input:sql,timeoutMs:300000});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

// --- an interrupted run --------------------------------------------------------------------------------------------
// What a stopped run (Ctrl-C, a closed terminal, a stopped machine) must not leave behind: its working folders (this
// run's key and its packages) and its drill servers (restored data). Each is registered while it exists;
// cleanUpInterrupted() destroys what is registered, synchronously, and exitOnInterrupt() runs it on SIGINT, SIGTERM and
// SIGHUP before the process ends. A machine that is switched off keeps nothing of a drill server (its data is in memory).
const LIVE={paths:new Set(),drills:new Map()};
export const liveRun=Object.freeze({
  addPath:dir=>{LIVE.paths.add(dir)},removePath:dir=>{LIVE.paths.delete(dir)},
  addDrill:(name,env)=>{LIVE.drills.set(name,env)},removeDrill:name=>{LIVE.drills.delete(name)},
  list:()=>({paths:[...LIVE.paths],drills:[...LIVE.drills.keys()]})
});
function destroyTree(dir){
  const walk=current=>{
    let entries=[];
    try{entries=fs.readdirSync(current,{withFileTypes:true})}catch{return}
    for(const entry of entries){
      const full=path.join(current,entry.name);
      if(entry.isDirectory())walk(full);
      else if(entry.isFile())destroyFile(full);
    }
  };
  walk(dir);
  fs.rmSync(dir,{recursive:true,force:true});
}
export function cleanUpInterrupted(){
  for(const [name,env] of LIVE.drills){
    try{execFileSync('docker',['rm','--force','--volumes',name],{env,stdio:'ignore',timeout:60000})}catch{/* gone already */}
  }
  LIVE.drills.clear();
  for(const dir of LIVE.paths)destroyTree(dir);
  LIVE.paths.clear();
}
export function exitOnInterrupt(write=line=>process.stderr.write(line)){
  for(const [signal,code] of [['SIGINT',130],['SIGTERM',143],['SIGHUP',129]]){
    process.on(signal,()=>{
      write(`\nStopped (${signal}): this run's key, working copies and drill server are being removed.\n`);
      cleanUpInterrupted();
      process.exit(code);
    });
  }
}
const stamp=date=>date.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');

// --- the hold ----------------------------------------------------------------------------------------------------
// The owner's decision, read from the dashboard repository's main branch. Only AUTHORIZED, for this scope, inside a
// window of at most MAX_AUTHORIZATION_DAYS that includes now, lets a production export start.
export function holdDecision(record,now=new Date()){
  const held=reason=>({authorized:false,state:record?.state??null,reason});
  if(!record||typeof record!=='object')return held('the hold record could not be read');
  if(record.schema!==HOLD_RECORD.schema||record.scope!==HOLD_RECORD.scope)return held('the hold record is not the Commercial production export record');
  if(record.state==='HOLD')return held(`on hold${typeof record.since==='string'&&/^\d{4}-\d{2}-\d{2}/.test(record.since)?` since ${record.since.slice(0,10)}`:''}`);
  if(record.state!=='AUTHORIZED')return held('the hold record has an unknown state');
  const authorization=record.authorization??{};
  const at=Date.parse(authorization.at),until=Date.parse(authorization.expires_at);
  if(typeof authorization.by!=='string'||!LOGIN.test(authorization.by)||!Number.isFinite(at)||!Number.isFinite(until))
    return held('the authorization is incomplete: by (a GitHub login), at and expires_at are required');
  if(until<=at||until-at>MAX_AUTHORIZATION_DAYS*86400000)return held(`an authorization window is positive and at most ${MAX_AUTHORIZATION_DAYS} days`);
  if(now.getTime()<at)return held('the authorization has not started yet');
  if(now.getTime()>=until)return held(`the authorization expired at ${new Date(until).toISOString()}`);
  return{authorized:true,state:'AUTHORIZED',reason:`authorized by ${authorization.by} until ${new Date(until).toISOString()}`,
    by:authorization.by,at:new Date(at).toISOString(),expires_at:new Date(until).toISOString()};
}
// Read with the owner's signed-in GitHub CLI (the Mac already uses it); nothing is written.
export async function readHoldWithGh({gh='gh',env=process.env}={}){
  const {stdout}=await run(gh,['api','-H','Accept: application/vnd.github.raw+json',
    `repos/${HOLD_RECORD.repository}/contents/${HOLD_RECORD.path}?ref=${HOLD_RECORD.ref}`],
  {env:{...env,GH_PROMPT_DISABLED:'1',NO_COLOR:'1'},timeoutMs:30000,maxBytes:16384});
  try{return JSON.parse(stdout)}catch{throw new BackupError('the hold record is not JSON')}
}

// --- the connection ----------------------------------------------------------------------------------------------
// Production: only what libpq needs to find the password file is taken from the caller; every other PG* variable
// is dropped, so nothing in a shell can point the export at another server, database or role.
export function productionSourceEnv(env=process.env){
  const kept={};
  for(const name of ['PATH','HOME','USER','LOGNAME','LANG','LC_ALL','TMPDIR','PGPASSFILE'])if(env[name]!==undefined)kept[name]=env[name];
  return{...kept,PGHOST:PRODUCTION.host,PGPORT:PRODUCTION.port,PGDATABASE:PRODUCTION.database,PGUSER:PRODUCTION.role,
    PGSSLMODE:'verify-full',PGSSLROOTCERT:'system',PGCONNECT_TIMEOUT:'30',PGAPPNAME:'pool-platform-commercial-backup'};
}
// The password file libpq will read: it must exist, belong to this user and be private (libpq itself ignores a
// readable one). Only the first four fields of each line are compared; the password field is never kept.
export function passFileStatus(env=process.env,{host=PRODUCTION.host,port=PRODUCTION.port,database=PRODUCTION.database,role=PRODUCTION.role}={}){
  const file=env.PGPASSFILE||path.join(env.HOME||os.homedir(),'.pgpass');
  const stat=fs.statSync(file,{throwIfNoEntry:false});
  if(!stat?.isFile())return{ok:false,reason:'~/.pgpass does not exist'};
  if(stat.mode&0o077)return{ok:false,reason:'~/.pgpass must be readable by you only (chmod 600 ~/.pgpass)'};
  if(typeof process.getuid==='function'&&stat.uid!==process.getuid())return{ok:false,reason:'~/.pgpass belongs to another user'};
  const matches=(field,value)=>field==='*'||field===value;
  const entry=fs.readFileSync(file,'utf8').split('\n').some(line=>{
    if(!line||line.startsWith('#'))return false;
    const fields=line.split(/(?<!\\):/).slice(0,4).map(field=>field.replace(/\\(.)/g,'$1'));
    return fields.length===4&&matches(fields[0],host)&&matches(fields[1],port)&&matches(fields[2],database)&&fields[3]===role;
  });
  return entry?{ok:true,reason:'~/.pgpass has an entry for the backup role'}:{ok:false,reason:`~/.pgpass has no line for ${role} on the production endpoint`};
}

// What the server says about itself, as the connected role, in a read-only session. Catalogs only: no row of any
// table is read here.
const TARGET_FACTS=`SELECT jsonb_build_object(
  'project',nullif(current_setting('neon.project_id',true),''),'branch',nullif(current_setting('neon.branch_id',true),''),
  'endpoint',nullif(current_setting('neon.endpoint_id',true),''),
  'version',current_setting('server_version'),'major',current_setting('server_version_num')::int/10000,
  'database',current_database(),'user',current_user,'read_only',current_setting('transaction_read_only'),
  'role',(SELECT jsonb_build_object('login',r.rolcanlogin,'bypassrls',r.rolbypassrls,'superuser',r.rolsuper,'createdb',r.rolcreatedb,
      'createrole',r.rolcreaterole,'replication',r.rolreplication,
      'memberships',(SELECT count(*) FROM pg_auth_members m WHERE m.member=r.oid)) FROM pg_roles r WHERE r.rolname=current_user),
  'schemas',(SELECT coalesce(jsonb_agg(jsonb_build_object('schema',n.nspname,'tables',t.n) ORDER BY n.nspname),'[]'::jsonb)
      FROM pg_namespace n CROSS JOIN LATERAL (SELECT count(*) AS n FROM pg_class c WHERE c.relnamespace=n.oid AND c.relkind IN ('r','p')) t
      WHERE t.n>0 AND n.nspname !~ '^(pg_|information_schema$)'),
  'unreadable',(SELECT coalesce(jsonb_agg(format('%s.%s',n.nspname,c.relname) ORDER BY n.nspname,c.relname),'[]'::jsonb)
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname IN (${APPLICATION_SCHEMAS.map(schema=>`'${schema}'`).join(',')}) AND c.relkind IN ('r','p','S')
        AND NOT CASE WHEN c.relkind='S' THEN has_sequence_privilege(c.oid,'SELECT') ELSE has_table_privilege(c.oid,'SELECT') END),
  'writable',(SELECT coalesce(jsonb_agg(format('%s.%s',n.nspname,c.relname) ORDER BY n.nspname,c.relname),'[]'::jsonb)
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE c.relkind IN ('r','p','v','m','f') AND n.nspname !~ '^(pg_catalog|information_schema|pg_toast|pg_temp)'
        AND (has_table_privilege(c.oid,'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
             OR has_any_column_privilege(c.oid,'INSERT, UPDATE, REFERENCES'))),
  'provider_secrets',(SELECT coalesce(jsonb_agg(c.relname::text ORDER BY c.relname),'[]'::jsonb) FROM pg_class c
      WHERE c.relnamespace=to_regnamespace('neon_auth') AND c.relkind IN ('r','p','v','m','f','S') AND c.relname<>'user'
        AND has_any_column_privilege(c.oid,'SELECT')))::text`;

export async function readTargetFacts({binDir,env}){
  const readOnly={...env,PGOPTIONS:'-c default_transaction_read_only=on'};
  const {stdout}=await run(tool(binDir,'psql'),['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-c',TARGET_FACTS],{env:readOnly,timeoutMs:90000});
  try{return JSON.parse(stdout.trim())}catch{throw new BackupError('the server did not answer the target checks')}
}

// Every reason the connected server is not the expected target, or the connected role not the backup role. Empty
// means the export may start. Pure, so each rule is tested on its own.
export function targetProblems(facts,expected){
  const problems=[];
  if(expected.kind==='production'){
    for(const key of ['project','branch','endpoint'])
      if(facts[key]!==PRODUCTION[key])problems.push(`this is not Commercial production: the server says ${key} ${facts[key]??'(none)'}, expected ${PRODUCTION[key]}`);
    if(facts.database!==PRODUCTION.database)problems.push(`connected to database ${facts.database}, expected ${PRODUCTION.database}`);
    if(facts.major!==PRODUCTION.serverMajor)problems.push(`the server is PostgreSQL ${facts.major}, expected ${PRODUCTION.serverMajor}`);
  }else if(facts.endpoint||(facts.project??null)!==REHEARSAL_MARKERS.project||(facts.branch??null)!==REHEARSAL_MARKERS.branch){
    // A rehearsal reads only the replica, which names itself; never a Neon compute (one names its endpoint).
    problems.push('a rehearsal never reads a Neon database');
  }
  if(facts.user!==expected.role)problems.push(`connected as ${facts.user}, expected the backup role ${expected.role}`);
  if(expected.database&&facts.database!==expected.database)problems.push(`connected to database ${facts.database}, expected ${expected.database}`);
  if(facts.read_only!=='on')problems.push('the session is not read-only');
  const role=facts.role??{};
  if(!(role.login&&role.bypassrls&&!role.superuser&&!role.createdb&&!role.createrole&&!role.replication&&Number(role.memberships)===0))
    problems.push('the role does not have exactly the attributes backup-role.sql gives (LOGIN, BYPASSRLS, nothing else, no memberships)');
  if(facts.writable?.length)problems.push(`the role could write to ${facts.writable.join(', ')}: use the role backup-role.sql creates`);
  if(facts.provider_secrets?.length)problems.push(`the role could read Neon Auth's ${facts.provider_secrets.join(', ')}: use the role backup-role.sql creates`);
  if(facts.unreadable?.length)problems.push(`the role cannot read ${facts.unreadable.join(', ')}: a table was added after the role was made (as W3 and C3 do); run backup-role.sql again: it brings the role up to date and keeps its password`);
  const covered=new Set([...APPLICATION_SCHEMAS,...IDENTITY_PROVIDER_SCHEMAS]);
  for(const {schema,tables} of facts.schemas??[])
    if(!covered.has(schema))problems.push(`schema ${schema} holds ${tables} table(s) that this backup does not cover: extend the backup's schemas and backup-role.sql before exporting`);
  return problems;
}

// --- the drill server --------------------------------------------------------------------------------------------
// Docker Desktop on this machine, reached through its local socket only: a remote Docker endpoint would mean
// decrypted data restored on another machine. Every docker call is pinned to that socket.
export async function dockerEndpoint(env=process.env){
  const {stdout}=await run('docker',['context','inspect','--format','{{.Endpoints.docker.Host}}'],{env,timeoutMs:20000});
  const endpoint=stdout.trim();
  if(!/^unix:\/\/\/\S+$/.test(endpoint))throw refused('Docker must be this machine\'s Docker Desktop (a local socket), not a remote endpoint');
  const socket=endpoint.slice('unix://'.length);
  const stat=fs.statSync(socket,{throwIfNoEntry:false});
  if(!stat?.isSocket())throw refused('Docker is not running: start Docker Desktop');
  if(typeof process.getuid==='function'&&stat.uid!==process.getuid()&&stat.uid!==0)throw refused('the Docker socket belongs to another user');
  return endpoint;
}
const dockerEnvironment=(env,endpoint)=>{
  const pinned={...env,DOCKER_HOST:endpoint};
  for(const name of ['DOCKER_CONTEXT','DOCKER_TLS','DOCKER_TLS_VERIFY','DOCKER_CERT_PATH'])delete pinned[name];
  return pinned;
};
async function waitForServer({binDir,env,timeoutMs}){
  const deadline=Date.now()+timeoutMs;
  let last='';
  while(Date.now()<deadline){
    try{if((await run(tool(binDir,'psql'),['-X','-q','-A','-t','-c','SELECT 1'],{env,timeoutMs:10000})).stdout.trim()==='1')return}
    catch(error){last=error.message}
    await sleep(1000);
  }
  throw new BackupError(`the drill server did not become ready: ${last}`);
}
export async function startDrillServer({drill,binDir,env,log=()=>{}}){
  if(drill.mode==='loopback'){
    assertLoopbackTarget(drill.env);
    await waitForServer({binDir,env:drill.env,timeoutMs:15000});
    return{kind:'loopback',env:drill.env,stop:async()=>true};
  }
  if(drill.mode!=='docker')throw refused('the drill server is docker or loopback');
  const image=drill.image??'postgres:18';
  if(!DRILL_IMAGE.test(image))throw refused('the drill image must be the official postgres:18 image');
  const endpoint=await dockerEndpoint(env);
  const name=`pool-restore-drill-${crypto.randomBytes(5).toString('hex')}`;
  const password=crypto.randomBytes(24).toString('hex');
  // The password reaches docker through its environment (--env NAME without a value), never its arguments.
  const dockerEnv={...dockerEnvironment(env,endpoint),POSTGRES_PASSWORD:password};
  log(`Starting a disposable PostgreSQL (${image}) on this machine for the restore drill`);
  let started=false;
  const stop=async()=>{
    if(!started){liveRun.removeDrill(name);return true}
    try{await run('docker',['rm','--force','--volumes',name],{env:dockerEnv,timeoutMs:60000})}catch{/* already gone */}
    try{await run('docker',['container','inspect',name],{env:dockerEnv,timeoutMs:20000});return false}catch{liveRun.removeDrill(name);return true}
  };
  try{
    // The server's data directory (postgres:18 keeps it under /var/lib/postgresql) is in memory: the restored rows and
    // their write-ahead log never reach this machine's disk, and nothing of them outlives the container. (On a disk
    // volume they did: a dropped database's rows stay readable in pg_wal, and `docker rm` keeps an anonymous volume.)
    // No container log either: the server's error messages can quote row values, and Docker would keep them on disk.
    liveRun.addDrill(name,dockerEnv);
    await run('docker',['run','--detach','--rm','--name',name,'--label','pool-platform.restore-drill=1','--env','POSTGRES_PASSWORD',
      '--log-driver','none','--tmpfs',DRILL_DATA_TMPFS,'--publish','127.0.0.1::5432',image],{env:dockerEnv,timeoutMs:900000});
    started=true;
    const mapped=/^127\.0\.0\.1:(\d{2,5})$/m.exec((await run('docker',['port',name,'5432/tcp'],{env:dockerEnv,timeoutMs:20000})).stdout);
    if(!mapped)throw new BackupError('docker did not publish the drill server on 127.0.0.1');
    const serverEnv={PATH:env.PATH,HOME:env.HOME,PGHOST:'127.0.0.1',PGPORT:mapped[1],PGUSER:'postgres',PGPASSWORD:password,PGDATABASE:'postgres',
      PGSSLMODE:'disable',PGCONNECT_TIMEOUT:'5'};
    await waitForServer({binDir,env:serverEnv,timeoutMs:120000});
    let imageId=null;
    try{imageId=(await run('docker',['image','inspect','--format','{{.Id}}',image],{env:dockerEnv,timeoutMs:20000})).stdout.trim()||null}catch{/* recorded as unknown */}
    return{kind:'docker',image,imageId,env:serverEnv,stop};
  }catch(error){await stop();throw error}
}

// --- the rehearsal source ----------------------------------------------------------------------------------------
// Synthetic only, and built the way production got (or will get) its schema, inside the disposable drill server:
//   today  the live-shaped replica (tests/release/production-replica-*.sql, read from production's catalog and checked
//          against its function bodies) and the released core's ops/release/predeploy.sql: Commercial production as
//          it is now, the shape of the W1 export;
//   final  then the Workspace's ops/release/workspace/predeploy.sql (W3) and the three Pool Alerts migrations (C3).
// The backup role is made by the real backup-role.sql, as neondb_owner with the attributes production's owner has,
// right after "today"; in "final" the same script runs again after W3 and after C3, as on production (refreshRole
// false shows what a forgotten update does). Neon Auth gets the secret tables production has, holding canaries that
// must never reach a backup.
export const REHEARSAL_SHAPES=Object.freeze(['today','final']);
export const REHEARSAL_DATABASE='neondb';
export const REHEARSAL_MARKERS=Object.freeze({project:'rehearsal-project',branch:'br-rehearsal'});
export const REHEARSAL_CANARIES=Object.freeze(['REHEARSAL-CANARY-SESSION-TOKEN-7d1e','REHEARSAL-CANARY-PRIVATE-JWK-30b9']);
export const POOL_ALERTS_MIGRATIONS=Object.freeze(['20261127_pool_alerts.sql','20261128_pool_alerts_device_tests.sql','20261129_pool_alerts_device_checks.sql']);
const PROVIDER_SECRETS_SQL=`
CREATE TABLE neon_auth.session(id uuid PRIMARY KEY,token text NOT NULL);
CREATE TABLE neon_auth.jwks(id uuid PRIMARY KEY,"privateKey" text NOT NULL);
CREATE TABLE neon_auth.verification(id uuid PRIMARY KEY,value text NOT NULL);
ALTER TABLE neon_auth.session OWNER TO neon_auth;
ALTER TABLE neon_auth.jwks OWNER TO neon_auth;
ALTER TABLE neon_auth.verification OWNER TO neon_auth;
INSERT INTO neon_auth.session VALUES ('33333333-3333-4333-8333-333333333333','${REHEARSAL_CANARIES[0]}');
INSERT INTO neon_auth.jwks VALUES ('44444444-4444-4444-8444-444444444444','${REHEARSAL_CANARIES[1]}');
`;
export function backupRoleScript(role,original=fs.readFileSync(path.join(here,'backup-role.sql'),'utf8')){
  const line="SELECT set_config('backup.role', 'pool_platform_backup', true);";
  if(original.split(line).length!==2)throw new BackupError('backup-role.sql does not have its expected settings line');
  if(!/^pool_platform_[a-z0-9_]{1,40}$/.test(role))throw new BackupError('unexpected backup role name');
  return original.replace(line,`SELECT set_config('backup.role', '${role}', true);`);
}
const ROLE_FACTS=`SELECT coalesce(jsonb_object_agg(r.rolname,jsonb_build_object('createrole',r.rolcreaterole,'bypassrls',r.rolbypassrls,
  'in_neon_auth',EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles g ON g.oid=m.roleid WHERE m.member=r.oid AND g.rolname='neon_auth'))),'{}'::jsonb)::text FROM pg_roles r;`;
async function createRehearsalSource({server,binDir,id,shape='today',refreshRole=true,initialRoleSql=null,log=()=>{}}){
  if(!REHEARSAL_SHAPES.includes(shape))throw refused('a rehearsal shape is today or final');
  const admin=server.env,adminDb=admin.PGDATABASE||'postgres',database=REHEARSAL_DATABASE;
  const role=`pool_platform_rehearsal_${id}`,password=crypto.randomBytes(24).toString('hex');
  const exists=(await psqlRun({binDir,env:admin,database:adminDb,sql:`SELECT count(*) FROM pg_database WHERE datname='${database}';`})).stdout.trim();
  if(exists!=='0')throw refused(`the drill server already has a database named ${database}; a rehearsal never replaces one`);
  // C3 creates its sender role; one left on the server by something else would not be the migration's to change.
  if(shape==='final'&&(await psqlRun({binDir,env:admin,database:adminDb,sql:"SELECT count(*) FROM pg_roles WHERE rolname='pool_platform_alerts_sender';"})).stdout.trim()!=='0')
    throw refused('the drill server already has the role pool_platform_alerts_sender; the final-schema rehearsal needs a server without it');
  const before=JSON.parse((await psqlRun({binDir,env:admin,database:adminDb,sql:ROLE_FACTS})).stdout.trim());
  const created={database,role,shape,extraRoles:[],rolesBefore:before};
  const sqlFile=(file,{asOwner=false,vars=[],single=false}={})=>run(tool(binDir,'psql'),['-X','-q','-v','ON_ERROR_STOP=1',...vars,
    ...(single?['--single-transaction']:[]),'-d',database,'-f',path.join(appDir,file)],
  {env:{...admin,...(asOwner?{PGOPTIONS:'-c role=neondb_owner'}:{})},timeoutMs:600000});
  const asOwnerSql=sql=>psqlRun({binDir,env:{...admin,PGOPTIONS:'-c role=neondb_owner'},database,sql});
  const target=['-v',`expected_project=${REHEARSAL_MARKERS.project}`,'-v',`expected_branch=${REHEARSAL_MARKERS.branch}`];
  await psqlRun({binDir,env:admin,database:adminDb,sql:`CREATE DATABASE ${database};`});
  try{
    log('    building the live-shaped replica and the released core');
    await sqlFile('tests/release/production-replica-schema.sql',{single:true});
    await sqlFile('tests/release/production-replica-data.sql',{single:true});
    // What production's owner role has (catalog read 2026-11-28): CREATEROLE, BYPASSRLS, membership of neon_auth.
    await psqlRun({binDir,env:admin,database,sql:`ALTER ROLE neondb_owner CREATEROLE BYPASSRLS; GRANT neon_auth TO neondb_owner;${PROVIDER_SECRETS_SQL}`});
    await sqlFile('ops/release/predeploy.sql',{asOwner:true,vars:target});
    // The role as production's was made (initialRoleSql: an earlier reviewed version of the script), or by this one.
    await asOwnerSql(backupRoleScript(role,initialRoleSql??undefined));
    // The password exists only for this run, in memory and in this one statement sent on standard input.
    await psqlRun({binDir,env:admin,database,sql:`ALTER ROLE ${role} PASSWORD '${password}';`});
    if(shape==='final'){
      log('    W3: the Workspace predeployment');
      await sqlFile('ops/release/workspace/predeploy.sql',{asOwner:true,vars:target});
      if(refreshRole)await asOwnerSql(backupRoleScript(role));
      log('    C3: the Pool Alerts migrations');
      for(const file of POOL_ALERTS_MIGRATIONS)await sqlFile(`migrations/${file}`,{asOwner:true});
      if(refreshRole)await asOwnerSql(backupRoleScript(role));
    }
  }catch(error){await dropRehearsalSource({server,binDir,created}).catch(()=>{});throw error}
  finally{
    const after=JSON.parse((await psqlRun({binDir,env:admin,database:adminDb,sql:ROLE_FACTS}).catch(()=>({stdout:'{}'}))).stdout.trim());
    created.extraRoles=Object.keys(after).filter(name=>!(name in before)&&name!==role);
  }
  return{...created,env:{...admin,PGDATABASE:database,PGUSER:role,PGPASSWORD:password}};
}
async function dropRehearsalSource({server,binDir,created}){
  const admin=server.env,adminDb=admin.PGDATABASE||'postgres';
  await psqlRun({binDir,env:admin,database:adminDb,sql:`DROP DATABASE IF EXISTS ${created.database} WITH (FORCE);`});
  for(const role of [created.role,...created.extraRoles])
    await psqlRun({binDir,env:admin,database:adminDb,sql:`DROP ROLE IF EXISTS "${role}";`});
  // A role that existed before keeps the attributes it had (a shared test cluster may hold neondb_owner already).
  const owner=created.rolesBefore?.neondb_owner;
  if(owner)await psqlRun({binDir,env:admin,database:adminDb,
    sql:`ALTER ROLE neondb_owner ${owner.createrole?'CREATEROLE':'NOCREATEROLE'} ${owner.bypassrls?'BYPASSRLS':'NOBYPASSRLS'};`+
      (owner.in_neon_auth||!created.rolesBefore.neon_auth?'':'REVOKE neon_auth FROM neondb_owner;')});
}

// --- package, unpack, store, destroy -----------------------------------------------------------------------------
async function writePackage({parent,name,file,recipients,env}){
  const tar=spawn('tar',['-czf','-','-C',parent,name],{env:{...env,COPYFILE_DISABLE:'1'},stdio:['ignore','pipe','pipe']});
  const sealer=spawn('age',recipients.flatMap(recipient=>['-r',recipient]),{stdio:['pipe','pipe','pipe']});
  const out=fs.createWriteStream(file,{mode:0o600,flags:'wx'});
  try{
    await settlePipeline([exited(sealer,'age'),exited(tar,'tar')],[pipeline(tar.stdout,sealer.stdin),pipeline(sealer.stdout,out)]);
  }catch(error){fs.rmSync(file,{force:true});throw error}
}
// How many recipients an age file is encrypted for (X25519 stanzas of its header).
export function ageRecipientCount(file){
  const fd=fs.openSync(file,'r'),buffer=Buffer.alloc(8192);
  const read=fs.readSync(fd,buffer,0,buffer.length,0);
  fs.closeSync(fd);
  const text=buffer.subarray(0,read).toString('latin1');
  if(!text.startsWith('age-encryption.org/v1\n'))throw new BackupError('the package is not an age file');
  const end=text.indexOf('\n---');
  if(end<0)throw new BackupError('the package header is damaged');
  // Some age implementations add a random "grease" stanza that no key opens; it is not a recipient.
  const stanzas=text.slice(0,end).split('\n').filter(line=>line.startsWith('-> ')&&!/^-> \S+-grease(?: |$)/.test(line));
  if(stanzas.some(line=>!line.startsWith('-> X25519 ')))throw new BackupError('the package has a recipient of an unexpected kind');
  return stanzas.length;
}
async function unpackPackage({file,identity,into,name,env}){
  fs.mkdirSync(into,{mode:0o700});
  const opener=spawn('age',['-d','-i',identity,file],{stdio:['ignore','pipe','pipe']});
  const untar=spawn('tar',['-xzf','-','--no-same-owner','-C',into],{env,stdio:['pipe','ignore','pipe']});
  await settlePipeline([exited(opener,'age'),exited(untar,'tar')],[pipeline(opener.stdout,untar.stdin)]);
  const top=fs.readdirSync(into);
  if(top.length!==1||top[0]!==name)throw new BackupError('the package does not hold exactly the backup directory');
  const dir=path.join(into,name);
  for(const entry of fs.readdirSync(dir))if(!fs.lstatSync(path.join(dir,entry)).isFile())throw new BackupError('the package holds something that is not a plain file');
  return dir;
}
// The identity map's first line, decrypted in a stream with this run's key; nothing else of it is kept.
async function identityHeader(file,decrypt){
  const {stream,finished}=openPlaintext(file,decrypt);
  let head='';
  for await(const chunk of stream){if(head.length<256)head+=chunk.toString('utf8')}
  await finished;
  return head.split('\n')[0];
}
// The plaintext of each encrypted file must not contain any of the canaries (rehearsal only: synthetic data).
async function containsAny(file,decrypt,needles){
  const {stream,finished}=openPlaintext(file,decrypt);
  const longest=Math.max(...needles.map(needle=>needle.length));
  let tail='',found=false;
  for await(const chunk of stream){
    const text=tail+chunk.toString('latin1');
    if(needles.some(needle=>text.includes(needle)))found=true;
    tail=text.slice(-longest);
  }
  await finished;
  return found;
}
async function storePackage({file,storeDir,sha256}){
  const name=path.basename(file),destination=path.join(storeDir,name);
  if(fs.existsSync(destination))throw new BackupError(`${name} is already in the folder: nothing is overwritten`);
  let created=false;
  const notes=[];
  try{
    try{fs.copyFileSync(file,destination,fs.constants.COPYFILE_EXCL)}
    catch(error){throw new BackupError(`the package could not be copied into the folder (${error.code})`)}
    created=true;
    try{const fd=fs.openSync(destination,'r+');fs.fsyncSync(fd);fs.closeSync(fd)}catch{notes.push('the folder did not accept fsync; the copy was read back instead')}
    if(await fileSha256(destination)!==sha256)throw new BackupError('the stored copy does not read back identically');
    try{fs.chmodSync(destination,0o600)}catch{/* a synced folder may manage permissions itself */}
  }catch(error){if(created)fs.rmSync(destination,{force:true});throw error}
  return{name,bytes:fs.statSync(destination).size,sha256,read_back:true,notes};
}
export function destroyFile(file){
  try{
    const size=fs.statSync(file).size,fd=fs.openSync(file,'r+');
    fs.writeSync(fd,crypto.randomBytes(Math.max(size,64)),0,Math.max(size,64),0);
    fs.fsyncSync(fd);fs.closeSync(fd);
  }catch{/* removed below either way */}
  fs.rmSync(file,{force:true});
  return!fs.existsSync(file);
}
async function makeDrillKey(dir,env){
  const file=path.join(dir,'drill.txt');
  await run('age-keygen',['-o',file],{env,timeoutMs:20000});
  fs.chmodSync(file,0o600);
  let recipient='';
  try{recipient=(await run('age-keygen',['-y',file],{env,timeoutMs:20000})).stdout.trim()}
  catch{recipient=/# public key: (age1[0-9a-z]{58})/.exec(fs.readFileSync(file,'utf8'))?.[1]??''}
  if(!RECIPIENT.test(recipient))throw new BackupError('could not make this run\'s drill key');
  return{file,recipient};
}
async function gitCommit(){
  try{return(await run('git',['-C',appDir,'rev-parse','HEAD'],{timeoutMs:10000})).stdout.trim()||null}catch{return null}
}

// --- the run -----------------------------------------------------------------------------------------------------
// store: where "Commercial Pool Backups" is when it is not a folder on this machine (a hosted runner: the Drive drop,
// ops/cloud/drive-drop.mjs), as {check(), put({file,sha256})}. check() runs in the "store folder" step, before
// anything is connected to, and throws a Refusal when the folder cannot be used; a rehearsal calls only check(), as it
// only checks a configured folder. put() runs in the "store" step, only after the restore drill passed, and returns
// what storePackage returns, having read the stored copy back.
export async function runCommercialBackup({target,keeperRecipients,storeDir,evidenceDir,workRoot=os.tmpdir(),binDir=null,confirmation=null,
  request=null,operator=null,readHold=null,drill={mode:'docker',image:'postgres:18'},productionFolder=null,store=null,env=process.env,log=()=>{},
  now=()=>new Date(),hooks={},rehearsal={shape:'today',refreshRole:true}}){
  const started=now();
  const production=target==='production';
  const remote=store&&typeof store.check==='function'&&typeof store.put==='function'?store:null;
  const shape=rehearsal?.shape??'today';
  const prefix=production?'commercial-prod':`commercial-rehearsal-${shape}`;
  const base=`${prefix}-${stamp(started)}-${process.pid}`;
  const evidence={schema:'pool-platform/commercial-backup-evidence/v1',result:'FAIL',exit_code:EXIT.FAIL,target:production?'production':'rehearsal',
    started_at:started.toISOString(),operator:operator||os.userInfo().username,request,
    ...(production?{}:{rehearsal:{shape,role_updated_after_each_release:shape==='final'?rehearsal?.refreshRole!==false:null}}),
    tool:{name:'pool-platform commercial-backup',commit:await gitCommit(),node:process.version},
    hold:null,source:null,backup:null,package:null,drill:null,store:null,steps:[],cleanup:{},notes:[]};
  const step=async(name,action)=>{
    const begun=Date.now();
    try{
      const detail=await action();
      evidence.steps.push({step:name,status:'PASS',seconds:Number(((Date.now()-begun)/1000).toFixed(2)),detail:detail??null});
      log(`  PASS  ${name}${detail?`: ${detail}`:''}`);
    }catch(error){
      evidence.steps.push({step:name,status:'FAIL',seconds:Number(((Date.now()-begun)/1000).toFixed(2)),detail:error.message});
      log(`  FAIL  ${name}: ${error.message}`);
      throw error;
    }
  };
  let work=null,keys=null,server=null,source=null,drillKeyMade=false;
  try{
    // Nothing is connected to, made or read before these hold.
    await step('request',async()=>{
      if(target!=='production'&&target!=='rehearsal')throw refused('the target is production or rehearsal');
      if(!Array.isArray(keeperRecipients)||keeperRecipients.length<1||keeperRecipients.length>3||new Set(keeperRecipients).size!==keeperRecipients.length
        ||keeperRecipients.some(recipient=>!RECIPIENT.test(recipient)))throw refused('one to three keeper age public keys (age1…) are required');
      if(store&&!remote)throw refused('the store is {check, put}');
      // A production run with a remote store needs no folder on this machine; anything else stores into one.
      if((!(production&&remote)&&(!storeDir||!path.isAbsolute(storeDir)))||!evidenceDir||!path.isAbsolute(evidenceDir))
        throw refused('the store folder and the evidence folder must be absolute paths');
      if(production&&confirmation!==CONFIRMATION)throw refused(`a production export needs the confirmation ${CONFIRMATION}`);
      return`${production?'production export':'rehearsal on synthetic data'}${request?`, request #${request}`:''}`;
    });
    if(production){
      await step('hold',async()=>{
        if(typeof readHold!=='function')throw new Refusal('HOLD','the hold record cannot be read, so the hold stands');
        let record;
        try{record=await readHold()}catch(error){throw new Refusal('HOLD',`the hold record cannot be read (${error.message}), so the hold stands`)}
        const decision=holdDecision(record,now());
        evidence.hold=decision;
        if(!decision.authorized)throw new Refusal('HOLD',`production export refused: ${decision.reason}`);
        return decision.reason;
      });
    }
    let versions;
    await step('tools',async()=>{
      versions={};
      for(const name of ['pg_dump','pg_restore','psql'])versions[name]=(await toolVersion(binDir,name,env)).text;
      if(Number(versions.pg_dump.split('.')[0])<PRODUCTION.serverMajor)throw refused(`pg_dump ${versions.pg_dump} is older than PostgreSQL ${PRODUCTION.serverMajor}: install the PostgreSQL ${PRODUCTION.serverMajor} client tools (brew install libpq) and set pg_bin`);
      versions.age=(await run('age',['--version'],{env,timeoutMs:20000})).stdout.trim();
      try{await run('age-keygen',['--version'],{env,timeoutMs:20000})}catch(error){if(/could not be started/.test(error.message))throw refused('age-keygen is not installed (brew install age)')}
      await run('tar',['--version'],{env,timeoutMs:20000});
      evidence.tool.versions=versions;
      return`pg_dump ${versions.pg_dump}, pg_restore ${versions.pg_restore}, age ${versions.age}`;
    });
    await step('store folder',async()=>{
      if(production&&remote){
        try{fs.mkdirSync(evidenceDir,{recursive:true,mode:0o700})}catch(error){throw refused(`the evidence folder cannot be created (${error.code})`)}
        return await remote.check();
      }
      const stat=fs.statSync(storeDir,{throwIfNoEntry:false});
      if(!stat?.isDirectory())throw refused('the store folder does not exist');
      if(production&&path.basename(storeDir)!==STORE_FOLDER)throw refused(`a production backup is stored only in the folder named "${STORE_FOLDER}"`);
      // Messages name no local path: they can end up in a request's answer on GitHub.
      try{fs.accessSync(storeDir,fs.constants.W_OK)}catch(error){throw refused(`the store folder is not writable (${error.code})`)}
      try{fs.mkdirSync(evidenceDir,{recursive:true,mode:0o700})}catch(error){throw refused(`the evidence folder cannot be created (${error.code})`)}
      // A rehearsal stores into a folder of its own; the configured production folder is checked, never written.
      if(!production&&remote)return`the rehearsal folder is writable; ${await remote.check()} (not written to)`;
      if(!production&&productionFolder){
        if(!fs.statSync(productionFolder,{throwIfNoEntry:false})?.isDirectory()||path.basename(productionFolder)!==STORE_FOLDER)
          throw refused(`the configured store folder is not an existing folder named "${STORE_FOLDER}"`);
        try{fs.accessSync(productionFolder,fs.constants.W_OK)}catch(error){throw refused(`"${STORE_FOLDER}" is not writable (${error.code})`)}
        return`the rehearsal folder is writable; "${STORE_FOLDER}" exists and is writable (not written to)`;
      }
      return production?`"${STORE_FOLDER}" is writable`:'the rehearsal folder is writable';
    });
    try{
      work=fs.mkdtempSync(path.join(workRoot,'commercial-backup-'));
      liveRun.addPath(work);
      fs.chmodSync(work,0o700);
      keys=fs.mkdtempSync(path.join(work,'keys-'));
      fs.chmodSync(keys,0o700);
    }catch(error){throw new BackupError(`could not create a private working directory (${error.code})`)}
    // The drill server first: if it cannot start, production is never read.
    await step('drill server',async()=>{
      server=await startDrillServer({drill,binDir,env,log});
      return server.kind==='docker'?`${server.image} on 127.0.0.1:${server.env.PGPORT}`:'a disposable PostgreSQL on this machine';
    });
    const id=crypto.randomBytes(4).toString('hex');
    let sourceEnv,expected;
    if(production){
      sourceEnv=productionSourceEnv(env);
      expected={kind:'production',role:PRODUCTION.role,database:PRODUCTION.database};
    }else{
      await step('synthetic source',async()=>{
        source=await createRehearsalSource({server,binDir,id,shape,refreshRole:rehearsal?.refreshRole!==false,initialRoleSql:rehearsal?.initialRoleSql??null,log});
        await hooks.afterSource?.(source,server);
        return shape==='final'
          ?`production's schema as it will be after W3 and C3 (replica, released core, Workspace predeployment, Pool Alerts migrations), the backup role made before W3${rehearsal?.refreshRole!==false?' and updated after W3 and after C3':' and not updated'}`
          :'production\'s schema as it is now (live-shaped replica and released core), the backup role made by backup-role.sql';
      });
      sourceEnv=source.env;
      expected={kind:'rehearsal',role:source.role,database:source.database};
    }
    let facts;
    await step('target',async()=>{
      try{facts=await readTargetFacts({binDir,env:sourceEnv})}catch(error){throw new Refusal('TARGET',`could not run the target checks: ${error.message}`)}
      const problems=targetProblems(facts,expected);
      if(Number(versions.pg_dump.split('.')[0])<facts.major)problems.push(`pg_dump ${versions.pg_dump} is older than the server (${facts.version})`);
      evidence.source={project:facts.project,branch:facts.branch,endpoint:facts.endpoint,server_version:facts.version,database:facts.database,role:facts.user,
        schemas:facts.schemas};
      if(problems.length)throw new Refusal('TARGET',problems.join('; '));
      return production?`${facts.project} / ${facts.branch} / ${facts.endpoint}, PostgreSQL ${facts.version}, as ${facts.user}, read-only`
        :`synthetic database ${facts.database}, PostgreSQL ${facts.version}, as ${facts.user}, read-only`;
    });
    const drillKey=await makeDrillKey(keys,env);
    drillKeyMade=true;
    const recipients=[...keeperRecipients,drillKey.recipient];
    const parent=path.join(work,'export');
    fs.mkdirSync(parent,{mode:0o700});
    const backupDir=path.join(parent,base);
    let manifest,sums;
    await step('export',async()=>{
      const label=`W1 ${production?'commercial production':`rehearsal ${shape}`} ${stamp(started)}${request?` request ${request}`:''}`;
      ({manifest,sums}=await runBackup({outDir:backupDir,encrypt:parseEncryption(`age:${recipients.join(',')}`),label,binDir,identity:'required',env:sourceEnv}));
      const rows=manifest.tables.reduce((total,table)=>total+table.rows,0);
      evidence.backup={label,created_at:manifest.created_at,schemas:manifest.scope.schemas,tables:manifest.tables.length,rows,
        identity_rows:manifest.scope.identity?.rows??0,never_exported:manifest.scope.never_exported,
        archive_sha256:manifest.files.find(file=>file.name.startsWith(FILES.archive)).sha256,encrypted_for:{keepers:keeperRecipients,drill_key:1}};
      return`${manifest.tables.length} tables, ${rows} rows from one snapshot; identity map included, encrypted`;
    });
    const packageFile=path.join(work,`${base}.tar.gz.age`);
    await step('package',async()=>{
      await writePackage({parent,name:base,file:packageFile,recipients,env});
      await hooks.afterPackage?.(packageFile);
      const count=ageRecipientCount(packageFile);
      if(count!==recipients.length)throw new BackupError(`the package is encrypted for ${count} keys, expected ${recipients.length}`);
      evidence.package={name:path.basename(packageFile),bytes:fs.statSync(packageFile).size,sha256:await fileSha256(packageFile),age_recipients:count};
      return`${evidence.package.name}, ${evidence.package.bytes} bytes, for the keeper and this run's key`;
    });
    let unpacked;
    const decrypt=parseDecryption(`age:${drillKey.file}`);
    await step('unpack',async()=>{
      unpacked=await unpackPackage({file:packageFile,identity:drillKey.file,into:path.join(work,'unpacked'),name:base,env});
      await hooks.afterUnpack?.(unpacked);
      const stored=await verifyStoredFiles(unpacked);
      for(const [name,hash] of sums.map(entry=>[entry.name,entry.sha256]))if(stored.get(name)!==hash)throw new BackupError(`${name} in the package differs from the export`);
      const identity=manifest.scope.identity;
      if(identity){
        const header=await identityHeader(path.join(unpacked,identity.file),decrypt);
        if(header!==IDENTITY_COLUMNS)throw new BackupError('the identity map does not hold exactly the six mapping columns');
      }
      if(!production){
        const secret=await containsAny(path.join(unpacked,identity.file),decrypt,REHEARSAL_CANARIES);
        if(secret)throw new BackupError('a Neon Auth secret reached the identity map');
      }
      return'the package decrypts with this run\'s key; every file equals the export (SHA256SUMS)';
    });
    await step('restore drill',async()=>{
      const report=await runRestoreVerify({backupDir:unpacked,decrypt,operator:evidence.operator,reportFile:path.join(work,'drill.json'),binDir,env:server.env});
      evidence.drill={result:report.result,server:server.kind==='docker'?`docker ${server.image}`:'loopback',image_id:server.imageId??null,
        server_version:report.target.server_version,database_dropped:report.target.dropped_afterwards,restore_seconds:report.restore_seconds,
        verify_seconds:report.verify_seconds,tables_compared:report.tables_compared,rows_compared:report.rows_compared,
        compared:['row counts and content of every table','schemas, tables and columns','constraints','indexes','functions','triggers',
          'row-level security and policies','owners and grants','sequences','default privileges'],differences:report.differences,notes:report.notes};
      if(report.result!=='PASS')throw new BackupError(`the restore differs from the backup: ${report.differences.slice(0,5).join('; ')}${report.differences.length>5?` (and ${report.differences.length-5} more)`:''}`);
      if(!report.target.dropped_afterwards)throw new BackupError('the drill database was not dropped');
      if(report.tables_compared!==manifest.tables.length)throw new BackupError('the drill compared a different number of tables');
      return`${report.tables_compared} tables and ${report.rows_compared} rows equal; schema and permissions equal; restore ${report.restore_seconds}s`;
    });
    await step('store',async()=>{
      const sha256=evidence.package.sha256;
      if(production&&remote){
        const stored=await remote.put({file:packageFile,sha256});
        // The store's own read-back must name this package, with its size and SHA-256.
        if(stored?.name!==evidence.package.name||stored?.bytes!==evidence.package.bytes||stored?.sha256!==sha256||stored?.read_back!==true)
          throw new BackupError('the stored copy does not read back identically');
        evidence.store={folder:STORE_FOLDER,...stored};
        return`${evidence.store.name} is in "${STORE_FOLDER}" (${stored.via??'remote store'}) and reads back identically`;
      }
      evidence.store={folder:production?STORE_FOLDER:'rehearsal folder',...await storePackage({file:packageFile,storeDir,sha256})};
      return`${evidence.store.name} is in ${production?`"${STORE_FOLDER}"`:'the rehearsal folder'} and reads back identically`;
    });
    evidence.result='PASS';
    evidence.exit_code=EXIT.PASS;
  }catch(error){
    const kind=error instanceof Refusal?error.kind:'FAIL';
    evidence.result=kind;
    evidence.exit_code=EXIT[kind];
    evidence.error=error.message;
  }finally{
    // Whatever happened: this run's key, the working copies, the synthetic source and the drill server go.
    if(keys){
      const keyFile=path.join(keys,'drill.txt');
      evidence.cleanup.drill_key_destroyed=fs.existsSync(keyFile)?destroyFile(keyFile):(drillKeyMade?true:'not made (the run stopped earlier)');
    }
    if(source&&server){
      try{await dropRehearsalSource({server,binDir,created:source});evidence.cleanup.synthetic_source_removed=true}
      catch(error){evidence.cleanup.synthetic_source_removed=false;evidence.notes.push(`the synthetic source was not removed: ${error.message}`)}
    }
    if(server){
      try{evidence.cleanup.drill_server_removed=await server.stop()}catch{evidence.cleanup.drill_server_removed=false}
      if(server.kind==='loopback')evidence.cleanup.drill_server_removed='not applicable (loopback server kept; its drill database was dropped)';
    }
    if(work){
      fs.rmSync(work,{recursive:true,force:true});
      evidence.cleanup.working_copies_removed=!fs.existsSync(work);
      liveRun.removePath(work);
    }
    if(evidence.result==='PASS'&&(evidence.cleanup.drill_key_destroyed!==true||evidence.cleanup.working_copies_removed!==true
      ||evidence.cleanup.drill_server_removed===false||evidence.cleanup.synthetic_source_removed===false)){
      evidence.result='FAIL';evidence.exit_code=EXIT.FAIL;evidence.error='the backup is stored, but cleanup did not complete';
    }
    evidence.finished_at=now().toISOString();
  }
  let evidenceFile=null;
  if(evidenceDir&&path.isAbsolute(evidenceDir)){
    try{
      fs.mkdirSync(evidenceDir,{recursive:true,mode:0o700});
      for(let attempt=1;!evidenceFile&&attempt<100;attempt++){
        const candidate=path.join(evidenceDir,`${base}${attempt>1?`-${attempt}`:''}.evidence.json`);
        try{fs.writeFileSync(candidate,`${JSON.stringify(evidence,null,1)}\n`,{mode:0o600,flag:'wx'});evidenceFile=candidate}
        catch(error){if(error.code!=='EEXIST')throw error}
      }
    }catch{evidenceFile=null}
  }
  return{result:evidence.result,exitCode:evidence.exit_code,evidence,evidenceFile};
}

// --- configuration -----------------------------------------------------------------------------------------------
const CONFIG_KEYS=new Set(['keeper_age_recipients','store_dir','evidence_dir','pg_bin','drill','requests']);
export function loadConfig(file=DEFAULT_CONFIG){
  const stat=fs.statSync(file,{throwIfNoEntry:false});
  if(!stat?.isFile())throw refused(`no configuration at ${file}: run --setup first`);
  if(stat.mode&0o022)throw refused('the configuration file must not be writable by others (chmod 600)');
  if(typeof process.getuid==='function'&&stat.uid!==process.getuid())throw refused('the configuration file belongs to another user');
  const text=fs.readFileSync(file,'utf8');
  if(/AGE-SECRET-KEY-/i.test(text))throw refused('the configuration file holds an age PRIVATE key: remove it; only public keys (age1…) belong here');
  let config;
  try{config=JSON.parse(text)}catch{throw refused('the configuration file is not JSON')}
  return validateConfig(config);
}
export function validateConfig(config){
  if(!config||typeof config!=='object'||Array.isArray(config))throw refused('the configuration is not an object');
  for(const key of Object.keys(config))if(!CONFIG_KEYS.has(key))throw refused(`unknown configuration key ${key}`);
  const keepers=config.keeper_age_recipients;
  if(!Array.isArray(keepers)||keepers.length<1||keepers.length>3||new Set(keepers).size!==keepers.length||keepers.some(recipient=>!RECIPIENT.test(recipient)))
    throw refused('keeper_age_recipients is one to three age public keys (age1…)');
  for(const key of ['store_dir','evidence_dir'])if(typeof config[key]!=='string'||!path.isAbsolute(config[key]))throw refused(`${key} must be an absolute path`);
  if(config.pg_bin!==undefined&&config.pg_bin!==null&&(typeof config.pg_bin!=='string'||!path.isAbsolute(config.pg_bin)))throw refused('pg_bin must be an absolute path');
  const drill=config.drill??{mode:'docker',image:'postgres:18'};
  if(drill.mode!=='docker'||!DRILL_IMAGE.test(drill.image??'postgres:18'))throw refused('drill is {"mode":"docker","image":"postgres:18"}');
  const requests=config.requests??null;
  if(requests!==null){
    if(typeof requests.repository!=='string'||!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(requests.repository))throw refused('requests.repository is owner/name');
    if(typeof requests.owner_login!=='string'||!LOGIN.test(requests.owner_login))throw refused('requests.owner_login is a GitHub login');
  }
  return{keeperRecipients:keepers,storeDir:config.store_dir,evidenceDir:config.evidence_dir,binDir:config.pg_bin??null,
    drill:{mode:'docker',image:drill.image??'postgres:18'},requests};
}

// --- setup and readiness -----------------------------------------------------------------------------------------
const PG_BIN_CANDIDATES=['/opt/homebrew/opt/libpq/bin','/usr/local/opt/libpq/bin','/opt/homebrew/opt/postgresql@18/bin','/usr/local/opt/postgresql@18/bin',
  '/Applications/Postgres.app/Contents/Versions/18/bin'];
export async function detectPgBin(env){
  for(const dir of PG_BIN_CANDIDATES){
    if(!fs.existsSync(path.join(dir,'pg_dump')))continue;
    try{if((await toolVersion(dir,'pg_dump',env)).major>=PRODUCTION.serverMajor)return dir}catch{/* next */}
  }
  try{if((await toolVersion(null,'pg_dump',env)).major>=PRODUCTION.serverMajor)return null}catch{/* none */}
  throw refused(`no PostgreSQL ${PRODUCTION.serverMajor} client tools found: brew install libpq (or pass --pg-bin)`);
}
// The "Commercial Pool Backups" folder as Google Drive for desktop shows it, when exactly one exists.
export function detectStoreFolder(home=os.homedir()){
  const cloud=path.join(home,'Library','CloudStorage');
  const found=[];
  const walk=(dir,depth)=>{
    if(depth>3)return;
    let entries=[];
    try{entries=fs.readdirSync(dir,{withFileTypes:true})}catch{return}
    for(const entry of entries){
      if(!entry.isDirectory())continue;
      const full=path.join(dir,entry.name);
      if(entry.name===STORE_FOLDER)found.push(full);
      else walk(full,depth+1);
    }
  };
  let roots=[];
  try{roots=fs.readdirSync(cloud).filter(name=>name.startsWith('GoogleDrive-')).map(name=>path.join(cloud,name))}catch{/* none */}
  for(const root of roots)walk(root,1);
  return found;
}
export async function setup({keeper,store=null,pgBin=null,ownerLogin=null,file=DEFAULT_CONFIG,force=false,env=process.env}){
  if(!RECIPIENT.test(keeper??''))throw refused('--keeper takes the keeper\'s age PUBLIC key (age1…); never a private key');
  if(fs.existsSync(file)&&!force)throw refused(`${file} exists; pass --force to replace it`);
  let storeDir=store;
  if(!storeDir){
    const found=detectStoreFolder(env.HOME||os.homedir());
    if(found.length!==1)throw refused(`found ${found.length} folders named "${STORE_FOLDER}" in Google Drive for desktop: pass --store "<the folder>"`);
    storeDir=found[0];
  }
  if(path.basename(storeDir)!==STORE_FOLDER)throw refused(`the store folder must be the one named "${STORE_FOLDER}"`);
  const binDir=pgBin??await detectPgBin(env);
  let login=ownerLogin;
  if(!login){
    try{login=(await run('gh',['api','user','--jq','.login'],{env:{...env,GH_PROMPT_DISABLED:'1'},timeoutMs:30000})).stdout.trim()}catch{login=null}
  }
  const config={keeper_age_recipients:[keeper],store_dir:path.resolve(storeDir),evidence_dir:path.join(env.HOME||os.homedir(),'pool-backups','evidence'),
    pg_bin:binDir,drill:{mode:'docker',image:'postgres:18'},
    requests:login&&LOGIN.test(login)?{repository:HOLD_RECORD.repository,owner_login:login}:null};
  validateConfig(config);
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  fs.writeFileSync(file,`${JSON.stringify(config,null,1)}\n`,{mode:0o600});
  fs.chmodSync(file,0o600);
  return config;
}
// Is this machine ready? Connects to no database.
export async function readiness({config,env=process.env,readHold=()=>readHoldWithGh({env})}){
  const lines=[];
  const check=async(name,action)=>{
    try{lines.push({name,ok:true,detail:await action()})}catch(error){lines.push({name,ok:false,detail:error.message})}
  };
  await check('PostgreSQL client tools',async()=>{
    const dump=await toolVersion(config.binDir,'pg_dump',env);
    if(dump.major<PRODUCTION.serverMajor)throw new BackupError(`pg_dump ${dump.text} is older than ${PRODUCTION.serverMajor}`);
    await toolVersion(config.binDir,'pg_restore',env);await toolVersion(config.binDir,'psql',env);
    return`pg_dump ${dump.text}`;
  });
  await check('age',async()=>(await run('age',['--version'],{env,timeoutMs:20000})).stdout.trim());
  await check('Docker',async()=>{
    const endpoint=await dockerEndpoint(env);
    const version=(await run('docker',['version','--format','{{.Server.Version}}'],{env:dockerEnvironment(env,endpoint),timeoutMs:30000})).stdout.trim();
    let image='will be downloaded on the first run';
    try{await run('docker',['image','inspect',config.drill.image],{env:dockerEnvironment(env,endpoint),timeoutMs:20000});image='present'}catch{/* not yet pulled */}
    return`Docker ${version}, local socket; ${config.drill.image} ${image}`;
  });
  await check(`"${STORE_FOLDER}" folder`,async()=>{
    if(!fs.statSync(config.storeDir,{throwIfNoEntry:false})?.isDirectory())throw new BackupError('does not exist');
    if(path.basename(config.storeDir)!==STORE_FOLDER)throw new BackupError(`is not the folder named "${STORE_FOLDER}"`);
    fs.accessSync(config.storeDir,fs.constants.W_OK);
    return'exists and is writable';
  });
  await check('~/.pgpass',async()=>{const status=passFileStatus(env);if(!status.ok)throw new BackupError(status.reason);return status.reason});
  await check('hold record',async()=>{const decision=holdDecision(await readHold(),new Date());return decision.authorized?decision.reason:`HOLD: ${decision.reason}`});
  await check('phone requests',async()=>{if(!config.requests)throw new BackupError('requests is not configured (repository and owner_login)');return`${config.requests.repository}, from ${config.requests.owner_login} only`});
  return lines;
}

// --- command line ------------------------------------------------------------------------------------------------
const USAGE=`usage: node ops/backup/commercial-backup.mjs <mode> [--config <file>]
  --check                         is this Mac ready (tools, Docker, folder, ~/.pgpass, hold)? Connects to no database
  --check-connection              the target checks only, as the backup role: catalogs, no table row is read
  --rehearsal                     the whole run on synthetic data in a disposable PostgreSQL; production is not touched
  --production --confirm ${CONFIRMATION} [--request <issue number>]
                                  the export; refused unless the hold record authorizes it
  --setup --keeper <age1… public key> [--store <folder>] [--pg-bin <dir>] [--owner-login <login>] [--force]`;
export function parseArguments(argv){
  const options={config:DEFAULT_CONFIG};
  const modes=['--check','--check-connection','--rehearsal','--production','--setup'];
  for(let i=0;i<argv.length;i++){
    const flag=argv[i],value=()=>{if(argv[i+1]===undefined)throw refused(`${flag} needs a value`);return argv[++i]};
    if(modes.includes(flag)){if(options.mode)throw refused('choose one mode');options.mode=flag.slice(2)}
    else if(flag==='--config')options.config=path.resolve(value());
    else if(flag==='--confirm')options.confirmation=value();
    else if(flag==='--request'){const n=value();if(!/^\d{1,9}$/.test(n))throw refused('--request takes an issue number');options.request=Number(n)}
    else if(flag==='--keeper')options.keeper=value();
    else if(flag==='--store')options.store=value();
    else if(flag==='--pg-bin')options.pgBin=value();
    else if(flag==='--owner-login')options.ownerLogin=value();
    else if(flag==='--force')options.force=true;
    else throw refused(`unknown argument ${flag}`);
  }
  if(!options.mode)throw refused('choose a mode');
  return options;
}
export async function rehearsalStore(fn){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'commercial-rehearsal-store-'));
  try{return await fn(dir)}finally{fs.rmSync(dir,{recursive:true,force:true})}
}
export async function runFromConfig({config,mode,confirmation=null,request=null,log=()=>{},env=process.env,readHold=()=>readHoldWithGh({env})}){
  const common={keeperRecipients:config.keeperRecipients,evidenceDir:config.evidenceDir,binDir:config.binDir,drill:config.drill,env,log,request};
  if(mode==='production')return runCommercialBackup({...common,target:'production',storeDir:config.storeDir,confirmation,readHold});
  // A rehearsal is both shapes: the W1 export as production is now, then the final schema after W3 and C3 with the
  // backup role updated after each, as it will be done on production. The second runs only if the first passed.
  const parts=[];
  for(const shape of REHEARSAL_SHAPES){
    parts.push(await rehearsalStore(dir=>runCommercialBackup({...common,target:'rehearsal',storeDir:dir,productionFolder:config.storeDir,
      rehearsal:{shape,refreshRole:true}})));
    if(parts.at(-1).result!=='PASS')break;
  }
  const decisive=parts.find(part=>part.result!=='PASS')??parts.at(-1);
  return{result:decisive.result,exitCode:decisive.exitCode,evidence:decisive.evidence,evidenceFile:decisive.evidenceFile,parts};
}
export function summaryLines(outcome){
  if(outcome.parts)return[...outcome.parts.flatMap(part=>summaryLines(part)),`Rehearsal: ${outcome.result}`];
  const e=outcome.evidence,lines=[`Commercial backup ${e.target}${e.rehearsal?` (${e.rehearsal.shape})`:''}: ${e.result}`];
  for(const s of e.steps)lines.push(`  ${s.status.padEnd(4)}  ${s.step}${s.detail?`: ${s.detail}`:''}`);
  if(e.error)lines.push(`  ${e.result}: ${e.error}`);
  const c=e.cleanup;
  if(Object.keys(c).length)lines.push(`  cleanup: drill key destroyed ${c.drill_key_destroyed??'n/a'}, working copies removed ${c.working_copies_removed??'n/a'}, drill server removed ${c.drill_server_removed??'n/a'}`);
  if(outcome.evidenceFile)lines.push(`  evidence: ${outcome.evidenceFile}`);
  return lines;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  exitOnInterrupt();
  try{
    const options=parseArguments(process.argv.slice(2));
    if(options.mode==='setup'){
      const config=await setup({keeper:options.keeper,store:options.store,pgBin:options.pgBin,ownerLogin:options.ownerLogin,file:options.config,force:options.force});
      console.log(`Configuration written to ${options.config} (public keys and folder paths only).`);
      console.log(`  store: ${config.store_dir}\n  evidence: ${config.evidence_dir}\n  PostgreSQL client tools: ${config.pg_bin??'from PATH'}\n  phone requests from: ${config.requests?.owner_login??'(not set: pass --owner-login)'}`);
      options.mode='check';
    }
    const config=loadConfig(options.config);
    if(options.mode==='check'){
      const lines=await readiness({config});
      for(const line of lines)console.log(`${line.ok?'  ok ':'  NO '} ${line.name}: ${line.detail}`);
      const ready=lines.every(line=>line.ok);
      console.log(ready?'Ready.':'Not ready: fix the lines marked NO.');
      process.exitCode=ready?EXIT.PASS:EXIT.REFUSED;
    }else if(options.mode==='check-connection'){
      const facts=await readTargetFacts({binDir:config.binDir,env:productionSourceEnv(process.env)});
      const problems=targetProblems(facts,{kind:'production',role:PRODUCTION.role,database:PRODUCTION.database});
      console.log(`Connected read-only to ${facts.project} / ${facts.branch} / ${facts.endpoint}, PostgreSQL ${facts.version}, as ${facts.user}.`);
      for(const problem of problems)console.log(`  NO  ${problem}`);
      console.log(problems.length?'The export would be refused.':'The target checks pass. (The hold still decides whether an export may run.)');
      process.exitCode=problems.length?EXIT.TARGET:EXIT.PASS;
    }else{
      const outcome=await runFromConfig({config,mode:options.mode,confirmation:options.confirmation??null,request:options.request??null,log:console.log});
      for(const line of summaryLines(outcome))console.log(line);
      process.exitCode=outcome.exitCode;
    }
  }catch(error){
    console.error(error instanceof BackupError?`Refused: ${error.message}`:`Failed: ${error.message}`);
    if(/choose|unknown argument|needs a value/.test(error.message))console.error(USAGE);
    process.exitCode=error instanceof Refusal?EXIT[error.kind]:EXIT.FAIL;
  }
}
