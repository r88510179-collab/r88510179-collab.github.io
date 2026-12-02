#!/usr/bin/env node
// Portable, off-platform backup of the pool-platform application data. READ ONLY on the source.
//
//   PGHOST=… PGUSER=… PGDATABASE=… PGSSLMODE=verify-full PGPASSFILE=~/.pgpass \
//     node ops/backup/portable-backup.mjs --out <new empty directory> --encrypt age:<age1… public key>
//
// The connection comes ONLY from the standard libpq environment (or ~/.pgpass, or a service file): it is never an
// argument, so it cannot end up in a process list or a shell history, and this tool never prints it. Use a DIRECT
// endpoint, not a pooler: the dump and every fingerprint are read from one exported snapshot.
// Run it from a trusted machine that has the PostgreSQL client tools of the server's major version or newer.
// What is and is not in a backup: see backup-core.mjs. How to rehearse a restore safely: restore-verify.mjs.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {APPLICATION_SCHEMAS,BackupError,FILES,FORMAT_VERSION,IDENTITY_SOURCE,NEVER_EXPORTED,PsqlSession,captureToFile,
  existingSchemas,fileSha256,inventoryDigest,parseEncryption,prepareSession,readFingerprints,readInventory,rolesIn,sha256,
  sumsText,tool,toolVersion} from './backup-core.mjs';

const USAGE=`usage: node portable-backup.mjs --out <new empty directory> (--encrypt age:<age1… public key>[,<another>…] | --encrypt gpg:<key> | --plaintext)
       [--label <text>] [--pg-bin <directory holding pg_dump and psql>] [--identity auto|none|required]
The database connection is taken from the PG* environment variables only.`;

export function parseArguments(argv){
  const options={identity:'auto'};
  for(let i=0;i<argv.length;i++){
    const flag=argv[i],value=()=>{if(argv[i+1]===undefined)throw new BackupError(`${flag} needs a value`);return argv[++i]};
    if(flag==='--out')options.outDir=value();
    else if(flag==='--encrypt')options.encrypt=parseEncryption(value());
    else if(flag==='--plaintext')options.plaintext=true;
    else if(flag==='--label')options.label=value();
    else if(flag==='--pg-bin')options.binDir=value();
    else if(flag==='--identity')options.identity=value();
    else throw new BackupError(`unknown argument ${flag}`);
  }
  if(!options.outDir)throw new BackupError('--out is required');
  if(Boolean(options.encrypt)===Boolean(options.plaintext))
    throw new BackupError('choose exactly one: --encrypt age:<recipient>, --encrypt gpg:<recipient>, or --plaintext (only onto storage you have encrypted yourself)');
  if(!['auto','none','required'].includes(options.identity))throw new BackupError('--identity is auto, none or required');
  if(options.label!==undefined&&!/^[A-Za-z0-9 ._:-]{1,80}$/.test(options.label))throw new BackupError('--label may hold letters, digits, spaces and . _ : - only');
  return options;
}

// Every statement this tool sends runs in a read-only transaction, whatever the role could otherwise do.
const readOnlyEnvironment=env=>({...env,PGOPTIONS:`${env.PGOPTIONS?`${env.PGOPTIONS} `:''}-c default_transaction_read_only=on`,
  PGAPPNAME:'pool-platform-portable-backup'});

export async function runBackup({outDir,encrypt=null,plaintext=false,label=null,binDir=null,identity='auto',env=process.env,log=()=>{}}){
  if(Boolean(encrypt)===Boolean(plaintext))throw new BackupError('exactly one of encrypt and plaintext is required');
  outDir=path.resolve(outDir);
  if(fs.existsSync(outDir)&&fs.readdirSync(outDir).length)throw new BackupError('--out must be a new or empty directory: an existing backup is never overwritten');
  fs.mkdirSync(outDir,{recursive:true,mode:0o700});
  fs.chmodSync(outDir,0o700);
  const dump=await toolVersion(binDir,'pg_dump',env);
  const readOnly=readOnlyEnvironment(env);
  const session=new PsqlSession({binDir,env:readOnly});
  const written=[];
  try{
    await session.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const snapshot=await session.query('SELECT pg_export_snapshot()');
    if(!/^[0-9A-Fa-f-]{3,64}$/.test(snapshot))throw new BackupError('the server did not export a snapshot (use a direct connection, not a pooler)');
    await prepareSession(session);
    const server=await session.json(`SELECT jsonb_build_object('version',current_setting('server_version'),
      'major',current_setting('server_version_num')::int/10000,'database',current_database(),'user',current_user,
      'read_only',current_setting('transaction_read_only'))::text`);
    if(server.read_only!=='on')throw new BackupError('the session is not read-only');
    if(dump.major<server.major)throw new BackupError(`pg_dump ${dump.text} is older than the server (${server.version}): install the PostgreSQL ${server.major} client tools and pass --pg-bin`);
    const schemas=await existingSchemas(session,APPLICATION_SCHEMAS);
    if(!schemas.includes('public'))throw new BackupError('schema public was not found');
    const inventory=await readInventory(session,schemas);
    const tables=await readFingerprints(session,schemas);
    if(!tables.some(t=>t.table==='public.pool_platform_weeks'))throw new BackupError('this does not look like a pool-platform database (public.pool_platform_weeks is missing)');
    const extensions=await session.json(`SELECT coalesce(jsonb_agg(jsonb_build_object('name',e.extname,'version',e.extversion,'schema',n.nspname)
      ORDER BY e.extname),'[]'::jsonb)::text FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname<>'plpgsql'`);
    const hasIdentity=await session.query(`SELECT to_regclass('neon_auth."user"') IS NOT NULL`)==='t';
    if(identity==='required'&&!hasIdentity)throw new BackupError(`${IDENTITY_SOURCE} was not found`);
    const scope=schemas.flatMap(schema=>['--schema',schema]);
    const common=['--snapshot',snapshot,'--no-publications','--no-subscriptions',...scope];
    log(`Reading ${tables.length} tables from one snapshot of ${server.database} (PostgreSQL ${server.version})`);
    const archive=await captureToFile({command:tool(binDir,'pg_dump'),args:['--format=custom',...common],env:readOnly,
      file:path.join(outDir,FILES.archive+(encrypt?.suffix??'')),encrypt,name:'pg_dump'});
    written.push(archive);
    const schemaFile=await captureToFile({command:tool(binDir,'pg_dump'),args:['--schema-only',...common],env:readOnly,
      file:path.join(outDir,FILES.schema),name:'pg_dump'});
    written.push(schemaFile);
    const createsPublicSchema=/^CREATE SCHEMA public;$/m.test(fs.readFileSync(path.join(outDir,FILES.schema),'utf8'));
    let identityScope=null;
    if(hasIdentity&&identity!=='none'){
      const rows=Number(await session.query('SELECT count(*) FROM neon_auth."user"'));
      const columns=['id','email','email_verified','name','created_at','banned'];
      const identityFile=await captureToFile({command:tool(binDir,'psql'),args:['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-f','-'],env:readOnly,
        file:path.join(outDir,FILES.identity+(encrypt?.suffix??'')),encrypt,name:'psql',
        input:`BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET TRANSACTION SNAPSHOT '${snapshot}';
SET TimeZone='UTC';
COPY (SELECT id::text AS id,email,"emailVerified" AS email_verified,name,"createdAt" AS created_at,coalesce(banned,false) AS banned
      FROM neon_auth."user" ORDER BY id::text) TO STDOUT WITH (FORMAT csv, HEADER true);
COMMIT;
`});
      written.push(identityFile);
      identityScope={source:IDENTITY_SOURCE,rows,columns,file:identityFile.name,contains_personal_data:true};
    }
    await session.query('COMMIT');
    const manifest={format_version:FORMAT_VERSION,tool:'pool-platform portable-backup',created_at:new Date().toISOString(),label,
      source:{server_version:server.version,server_major:server.major,database:server.database,user:server.user,
        host_sha256:sha256(env.PGHOST||'local socket'),pg_dump_version:dump.text},
      snapshot:{single_snapshot:true,method:'pg_export_snapshot() in a REPEATABLE READ READ ONLY transaction'},
      scope:{schemas,identity:identityScope,never_exported:[...NEVER_EXPORTED]},
      encryption:encrypt?{tool:encrypt.tool}:null,creates_public_schema:createsPublicSchema,extensions,roles:rolesIn(inventory),
      tables,inventory_sha256:inventoryDigest(inventory),inventory,files:written};
    const manifestFile=path.join(outDir,FILES.manifest);
    fs.writeFileSync(manifestFile,`${JSON.stringify(manifest,null,1)}\n`,{mode:0o600,flag:'wx'});
    const sums=[...written.map(({name,sha256:hash})=>({name,sha256:hash})),{name:FILES.manifest,sha256:await fileSha256(manifestFile)}];
    fs.writeFileSync(path.join(outDir,FILES.sums),sumsText(sums),{mode:0o600,flag:'wx'});
    return{outDir,manifest,sums};
  }catch(error){
    // A failed run leaves nothing that could be mistaken for a backup.
    for(const name of fs.readdirSync(outDir))fs.rmSync(path.join(outDir,name),{force:true});
    throw error;
  }finally{
    await session.end();
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  try{
    const options=parseArguments(process.argv.slice(2));
    const {outDir,manifest,sums}=await runBackup({...options,log:console.log});
    const rows=manifest.tables.reduce((total,t)=>total+t.rows,0);
    console.log(`Backup written to ${outDir}`);
    console.log(`  ${manifest.tables.length} tables, ${rows} rows, schemas ${manifest.scope.schemas.join(', ')}; identity map: ${manifest.scope.identity?`${manifest.scope.identity.rows} rows (personal data)`:'not included'}`);
    console.log(`  ${manifest.encryption?`encrypted with ${manifest.encryption.tool}`:'NOT ENCRYPTED: keep it only on storage you have encrypted yourself'}`);
    for(const {name,sha256:hash} of sums)console.log(`  ${hash}  ${name}`);
    console.log('Not a verified backup until restore-verify.mjs has passed against it on a disposable PostgreSQL.');
  }catch(error){
    console.error(error instanceof BackupError?`Backup refused: ${error.message}`:`Backup failed: ${error.message}`);
    if(!(error instanceof BackupError)||/unknown argument|required|choose exactly/.test(error.message))console.error(USAGE);
    process.exitCode=1;
  }
}
