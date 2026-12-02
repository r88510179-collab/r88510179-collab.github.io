#!/usr/bin/env node
// Restore drill for a portable backup: proves a backup can be restored and that the restore equals the manifest.
//
//   PGHOST=localhost PGUSER=postgres PGPASSWORD=… \
//     node ops/backup/restore-verify.mjs --backup <backup directory> [--decrypt age:<identity file> | --decrypt gpg]
//
// It is a DRILL, built so that it cannot have an impact:
//   - the target must be a PostgreSQL on this machine (socket or loopback); any other host is refused before a
//     connection is attempted, so a Neon branch, staging or production can never be the target;
//   - it never connects to the backup's source, and never touches an existing database: it creates one new database
//     with a random name, restores into that, and afterwards drops only that database and only the roles it created;
//   - it calls no provider API. A provider-side snapshot or branch restore is a different operation with different
//     risks (on Neon, a finalized snapshot restore can swap the default branch and its compute) and is never a drill.
// Exit status 0 only when every table's row count and content, and the schema and permission inventory, equal the
// manifest. The JSON report records who ran it and how long the restore took (evidence toward a recovery time).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {pipeline} from 'node:stream/promises';
import {pathToFileURL} from 'node:url';
import {BackupError,FILES,FORMAT_VERSION,PsqlSession,assertLoopbackTarget,compareWithManifest,exited,feedAndDrain,fileSha256,ident,
  openPlaintext,parseDecryption,parseSums,prepareSession,readFingerprints,readInventory,settlePipeline,tool,toolVersion} from './backup-core.mjs';

const USAGE=`usage: node restore-verify.mjs --backup <backup directory> [--decrypt age:<identity file> | --decrypt gpg]
       [--operator <name>] [--report <file>] [--keep] [--pg-bin <directory holding pg_restore and psql>]
The target is the PostgreSQL named by the PG* environment variables and must be on this machine.`;

export function parseArguments(argv){
  const options={};
  for(let i=0;i<argv.length;i++){
    const flag=argv[i],value=()=>{if(argv[i+1]===undefined)throw new BackupError(`${flag} needs a value`);return argv[++i]};
    if(flag==='--backup')options.backupDir=value();
    else if(flag==='--decrypt')options.decrypt=parseDecryption(value());
    else if(flag==='--operator')options.operator=value();
    else if(flag==='--report')options.reportFile=value();
    else if(flag==='--keep')options.keep=true;
    else if(flag==='--pg-bin')options.binDir=value();
    else throw new BackupError(`unknown argument ${flag}`);
  }
  if(!options.backupDir)throw new BackupError('--backup is required');
  return options;
}

// Every stored file matches SHA256SUMS, and nothing unlisted sits beside them.
export async function verifyStoredFiles(backupDir){
  const sums=parseSums(fs.readFileSync(path.join(backupDir,FILES.sums),'utf8'));
  const present=fs.readdirSync(backupDir).filter(name=>name!==FILES.sums).sort();
  if(present.join('\n')!==[...sums.keys()].sort().join('\n'))throw new BackupError('the backup directory does not hold exactly the files SHA256SUMS lists');
  for(const [name,expected] of sums){
    if(await fileSha256(path.join(backupDir,name))!==expected)throw new BackupError(`${name} does not match SHA256SUMS: the backup is damaged or was changed`);
  }
  return sums;
}
async function plaintextSha256(file,decrypt){
  const hash=crypto.createHash('sha256');
  let bytes=0,lines=0;
  const {stream,finished}=openPlaintext(file,decrypt);
  stream.on('data',chunk=>{bytes+=chunk.length;for(const byte of chunk)if(byte===10)lines++});
  await settlePipeline([finished],[pipeline(stream,hash)]);
  return{sha256:hash.digest('hex'),bytes,lines};
}
async function runWithInput({command,args,env,file,decrypt,name,capture=false}){
  const child=spawn(command,args,{env,stdio:['pipe',capture?'pipe':'ignore','pipe']});
  let out='';
  child.stdout?.on('data',chunk=>{out+=chunk});
  const {stream,finished}=openPlaintext(file,decrypt);
  await settlePipeline([finished,exited(child,name)],[feedAndDrain(stream,child.stdin)]);
  return out;
}

export async function runRestoreVerify({backupDir,decrypt=null,keep=false,operator=null,reportFile=null,binDir=null,env=process.env,log=()=>{}}){
  assertLoopbackTarget(env);
  backupDir=path.resolve(backupDir);
  await verifyStoredFiles(backupDir);
  const manifest=JSON.parse(fs.readFileSync(path.join(backupDir,FILES.manifest),'utf8'));
  if(manifest.format_version!==FORMAT_VERSION)throw new BackupError('this backup was written in a format this tool does not read');
  const archive=manifest.files.find(file=>file.name.startsWith(FILES.archive));
  if(!archive)throw new BackupError('the manifest names no archive');
  if(archive.encrypted!==Boolean(decrypt))throw new BackupError(archive.encrypted?'this backup is encrypted: pass --decrypt':'this backup is not encrypted: do not pass --decrypt');
  if(decrypt&&!archive.name.endsWith(decrypt.suffix))throw new BackupError(`this backup was encrypted with ${manifest.encryption?.tool}`);
  const restoreTool=await toolVersion(binDir,'pg_restore',env);
  // An archive is readable only by a pg_restore at least as new as the pg_dump that wrote it. Said here, before
  // anything is created, rather than left to pg_restore's "unsupported version in file header".
  const dumpMajor=Number(/^(\d+)/.exec(String(manifest.source?.pg_dump_version??''))?.[1]);
  if(restoreTool.major<dumpMajor)throw new BackupError(`pg_restore ${restoreTool.text} is older than the pg_dump that wrote this backup (${manifest.source.pg_dump_version}): use the PostgreSQL ${dumpMajor} client tools (--pg-bin)`);
  const targetEnv={...env,PGAPPNAME:'pool-platform-restore-verify'};
  const adminDatabase=env.PGDATABASE||'postgres';
  const id=crypto.randomBytes(5).toString('hex');
  const database=`restore_verify_${new Date().toISOString().replace(/\D/g,'').slice(0,14)}_${id}`;
  const marker=`pool-platform restore-verify ${id}`;
  const work=fs.mkdtempSync(path.join(os.tmpdir(),'restore-verify-'));
  const report={result:'FAIL',tool:'pool-platform restore-verify',started_at:new Date().toISOString(),operator:operator||os.userInfo().username,
    backup:{created_at:manifest.created_at,label:manifest.label??null,source_server_version:manifest.source.server_version,
      archive_sha256:archive.sha256,encrypted:archive.encrypted,tables:manifest.tables.length,rows:manifest.tables.reduce((n,t)=>n+t.rows,0)},
    target:{database,dropped_afterwards:false},differences:[],notes:[]};
  const admin=new PsqlSession({binDir,env:targetEnv,database:adminDatabase});
  const createdRoles=[];
  let created=false,restored=null;
  try{
    const target=await admin.json(`SELECT jsonb_build_object('version',current_setting('server_version'),
      'major',current_setting('server_version_num')::int/10000,
      'superuser',(SELECT rolsuper FROM pg_roles WHERE rolname=current_user))::text`);
    report.target.server_version=target.version;
    if(!target.superuser)throw new BackupError('the drill needs a superuser on the disposable PostgreSQL, to restore owners and grants');
    if(restoreTool.major<manifest.source.server_major)throw new BackupError(`pg_restore ${restoreTool.text} is older than the backup's server (${manifest.source.server_version})`);
    if(target.major!==manifest.source.server_major)report.notes.push(`target is PostgreSQL ${target.major}, the backup came from ${manifest.source.server_major}: a difference below can be a version difference`);
    const existing=new Set(await admin.json(`SELECT coalesce(jsonb_agg(rolname),'[]'::jsonb)::text FROM pg_roles`));
    for(const role of manifest.roles){
      if(existing.has(role))continue;
      await admin.query(`CREATE ROLE ${ident(role)} NOLOGIN`);
      createdRoles.push(role);
    }
    await admin.query(`CREATE DATABASE ${ident(database)} TEMPLATE template0`);
    created=true;
    await admin.query(`COMMENT ON DATABASE ${ident(database)} IS '${marker}'`);
    restored=new PsqlSession({binDir,env:targetEnv,database});
    for(const extension of manifest.extensions){
      const usable=await restored.query(`SELECT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name='${ident(extension.name).slice(1,-1)}')
        AND EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='${ident(extension.schema).slice(1,-1)}')`)==='t';
      if(usable)await restored.query(`CREATE EXTENSION IF NOT EXISTS ${ident(extension.name)} WITH SCHEMA ${ident(extension.schema)}`);
      else report.notes.push(`extension ${extension.name} is not available on the target and was not created`);
    }
    // The archive may carry "CREATE SCHEMA public", which a new database already has. That one entry is left out;
    // the schema's grants and comment, and everything in it, are still restored.
    const archiveFile=path.join(backupDir,archive.name);
    const listing=await runWithInput({command:tool(binDir,'pg_restore'),args:['--list'],env:targetEnv,file:archiveFile,decrypt,name:'pg_restore',capture:true});
    const listFile=path.join(work,'restore.list');
    fs.writeFileSync(listFile,listing.split('\n').filter(line=>!/^\d+; \d+ \d+ SCHEMA - public /.test(line)).join('\n'),{mode:0o600});
    log(`Restoring into the new database ${database}`);
    const startedRestore=Date.now();
    await runWithInput({command:tool(binDir,'pg_restore'),args:['--exit-on-error','--single-transaction','--no-publications','--no-subscriptions',
      '--use-list',listFile,'--dbname',database],env:targetEnv,file:archiveFile,decrypt,name:'pg_restore'});
    report.restore_seconds=Number(((Date.now()-startedRestore)/1000).toFixed(2));
    const startedVerify=Date.now();
    await prepareSession(restored);
    const fingerprints=await readFingerprints(restored,manifest.scope.schemas);
    const inventory=await readInventory(restored,manifest.scope.schemas);
    report.differences=compareWithManifest(manifest,{fingerprints,inventory});
    const leaked=await restored.json(`SELECT coalesce(jsonb_agg(n.nspname||'.'||c.relname),'[]'::jsonb)::text FROM pg_class c
      JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind='r' AND n.nspname IN ('neon_auth','auth')`);
    if(leaked.length)report.differences.push(`the archive holds identity-provider tables that must never be exported: ${leaked.join(', ')}`);
    if(manifest.scope.identity){
      const stored=manifest.files.find(file=>file.name===manifest.scope.identity.file);
      const plain=await plaintextSha256(path.join(backupDir,stored.name),decrypt);
      if(plain.sha256!==stored.plaintext_sha256)report.differences.push('the identity map does not decrypt to the content the manifest recorded');
      if(plain.lines-1!==manifest.scope.identity.rows)report.differences.push('the identity map does not hold the number of rows the manifest recorded');
    }
    report.verify_seconds=Number(((Date.now()-startedVerify)/1000).toFixed(2));
    report.tables_compared=fingerprints.length;
    report.rows_compared=fingerprints.reduce((n,t)=>n+t.rows,0);
    report.result=report.differences.length?'FAIL':'PASS';
  }finally{
    await restored?.end();
    try{
      if(created&&!keep){
        // Dropped only when it is, by name and by marker, the database this run created.
        if(await admin.query(`SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname='${database}'`)===marker){
          await admin.query(`DROP DATABASE ${ident(database)} WITH (FORCE)`);
          report.target.dropped_afterwards=true;
        }
        for(const role of createdRoles)await admin.query(`DROP ROLE ${ident(role)}`);
      }
    }finally{
      await admin.end();
      fs.rmSync(work,{recursive:true,force:true});
    }
    report.finished_at=new Date().toISOString();
    if(reportFile)fs.writeFileSync(path.resolve(reportFile),`${JSON.stringify(report,null,1)}\n`,{mode:0o600});
  }
  return report;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  try{
    const report=await runRestoreVerify({...parseArguments(process.argv.slice(2)),log:console.log});
    console.log(`Restore drill ${report.result}: ${report.tables_compared} tables, ${report.rows_compared} rows compared with the manifest; restore took ${report.restore_seconds}s`);
    for(const note of report.notes)console.log(`  note: ${note}`);
    for(const difference of report.differences)console.log(`  DIFFERENCE: ${difference}`);
    console.log(report.target.dropped_afterwards?`  the drill database ${report.target.database} was dropped`:`  the drill database ${report.target.database} was KEPT`);
    if(report.result!=='PASS')process.exitCode=1;
  }catch(error){
    console.error(error instanceof BackupError?`Restore drill refused: ${error.message}`:`Restore drill failed: ${error.message}`);
    if(error instanceof BackupError&&/unknown argument|is required/.test(error.message))console.error(USAGE);
    process.exitCode=1;
  }
}
