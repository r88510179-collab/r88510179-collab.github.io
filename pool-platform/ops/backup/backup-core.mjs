// Shared parts of the portable backup (portable-backup.mjs) and the restore drill (restore-verify.mjs).
//
// What a backup holds: the application schemas (public, pool_platform_private, pool_platform_alerts) as a pg_dump custom-format archive,
// a schema-only SQL file for review, and the identity map neon_auth."user" (id, email, verification flag) that the
// application rows refer to by auth_user_id. What it never holds: Neon Auth sessions, sign-in codes, signing keys
// and credential rows (NEVER_EXPORTED). Those stay on the platform and are re-created by a fresh Neon Auth.
//
// Everything read from the source comes from ONE exported snapshot inside a READ ONLY transaction: the archive,
// the identity map, the per-table row fingerprints and the schema/permission inventory describe the same instant,
// so a restore can be compared with the manifest exactly. Nothing here can write to the source.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {pipeline} from 'node:stream/promises';
import {Transform} from 'node:stream';

export const FORMAT_VERSION=1;
// pool_platform_alerts exists once Pool Alerts is released (C3); a schema that does not exist is simply not in a backup.
export const APPLICATION_SCHEMAS=Object.freeze(['public','pool_platform_private','pool_platform_alerts']);
export const NEVER_EXPORTED=Object.freeze(['neon_auth.session','neon_auth.verification','neon_auth.jwks','neon_auth.account']);
export const IDENTITY_SOURCE='neon_auth.user';
export const FILES=Object.freeze({archive:'database.dump',schema:'schema.sql',identity:'identity-users.csv',manifest:'manifest.json',sums:'SHA256SUMS'});
// Fixed output settings, so row text (and so each fingerprint) is the same on the source and on any restore target.
export const SESSION_SETTINGS=Object.freeze(["SET TimeZone='UTC'","SET DateStyle='ISO, YMD'","SET IntervalStyle='postgres'",
  'SET extra_float_digits=1',"SET bytea_output='hex'",'SET search_path=pg_catalog','SET row_security=off',
  "SET statement_timeout='10min'","SET lock_timeout='15s'"]);

export class BackupError extends Error{constructor(message){super(message);this.name='BackupError'}}
const sha256=value=>crypto.createHash('sha256').update(value).digest('hex');
const ident=name=>{
  if(typeof name!=='string'||!/^[A-Za-z_][A-Za-z0-9_$]{0,62}$/.test(name))throw new BackupError('unexpected SQL identifier');
  return `"${name}"`;
};
const literalList=names=>names.map(name=>`'${ident(name).slice(1,-1)}'`).join(',');

// A drill may only ever touch a throwaway server on this machine: a socket directory or a loopback address. A
// hostname is refused even when it would resolve to loopback, so nothing remote (a Neon endpoint above all) can be
// named by mistake. Checked before any connection is attempted.
export function assertLoopbackTarget(env=process.env){
  const host=env.PGHOST??'';
  if(env.PGHOSTADDR||env.PGSERVICE||env.PGSERVICEFILE||env.DATABASE_URL)
    throw new BackupError('refusing: PGHOSTADDR, PGSERVICE, PGSERVICEFILE and DATABASE_URL must be unset for a restore drill');
  if(host.includes(','))throw new BackupError('refusing: PGHOST must name exactly one server');
  if(!(host===''||host.startsWith('/')||host==='localhost'||host==='127.0.0.1'||host==='::1'))
    throw new BackupError('refusing: a restore drill only runs against a disposable PostgreSQL on this machine (socket, localhost, 127.0.0.1 or ::1)');
  return true;
}

export function parseEncryption(spec){
  if(spec===undefined||spec===null)return null;
  const match=/^(age|gpg):(.+)$/.exec(String(spec));
  if(!match)throw new BackupError('--encrypt takes age:<age1… public key> or gpg:<key fingerprint or address>');
  const [,tool,recipient]=match;
  if(tool==='age'){
    // One recipient, or up to four separated by commas. Each of them can decrypt on its own; none needs another.
    // (A job that drills its own backup adds a key it throws away, next to the key of whoever keeps the backup.)
    const recipients=recipient.split(',');
    if(recipients.length>4||new Set(recipients).size!==recipients.length||recipients.some(r=>!/^age1[0-9a-z]{58}$/.test(r)))
      throw new BackupError('an age recipient is a public key starting with age1; several (at most four, each once) are separated by commas');
    return{tool,suffix:'.age',command:'age',args:recipients.flatMap(r=>['-r',r])};
  }
  if(!/^(?:[0-9A-Fa-f]{16,64}|[^\s@<>]+@[^\s@<>]+)$/.test(recipient))throw new BackupError('a gpg recipient is a key fingerprint or an address');
  return{tool,suffix:'.gpg',command:'gpg',args:['--batch','--yes','--no-tty','--trust-model','always','--encrypt','--recipient',recipient,'--output','-']};
}
export function parseDecryption(spec){
  if(spec===undefined||spec===null)return null;
  if(spec==='gpg')return{tool:'gpg',suffix:'.gpg',command:'gpg',args:['--batch','--no-tty','--quiet','--decrypt']};
  const match=/^age:(.+)$/.exec(String(spec));
  if(!match)throw new BackupError('--decrypt takes age:<identity file> or gpg');
  if(!fs.statSync(match[1],{throwIfNoEntry:false})?.isFile())throw new BackupError('the age identity file does not exist');
  return{tool:'age',suffix:'.age',command:'age',args:['-d','-i',match[1]]};
}

const exited=(child,name)=>new Promise((resolve,reject)=>{
  let stderr='';
  child.stderr?.on('data',chunk=>{stderr+=chunk});
  child.on('error',error=>reject(new BackupError(`${name} could not be started (${error.code||'error'})`)));
  child.on('close',code=>code===0?resolve():reject(new BackupError(`${name} failed: ${firstLine(stderr)||`exit ${code}`}`)));
});
// Only ever the first line of a tool's own message: never an environment value, a connection string or a row.
const firstLine=text=>String(text||'').split('\n').map(line=>line.trim()).find(Boolean)?.slice(0,300)||'';
// Waits for every process and every stream of one pipeline, then reports a process's own failure in preference to
// the broken pipe it caused in its neighbours ("age failed: …" rather than "premature close").
export async function settlePipeline(processes,streams=[]){
  const results=await Promise.allSettled([...processes,...streams]);
  const failed=results.slice(0,processes.length).find(result=>result.status==='rejected')??results.find(result=>result.status==='rejected');
  if(failed)throw failed.reason;
}
// Writes a stream into a process's standard input and ALWAYS reads the stream to its end. A reader that stops early
// (pg_restore --list needs only the table of contents) must not make the writer, or a decryption process feeding it,
// fail with a broken pipe: what the reader no longer wants is read and dropped.
export function feedAndDrain(stream,stdin){
  return new Promise((resolve,reject)=>{
    let open=true;
    const closed=()=>{open=false;stream.resume()};
    stdin.on('error',closed);stdin.on('close',closed);
    stream.on('data',chunk=>{
      if(open&&!stdin.write(chunk)){stream.pause();stdin.once('drain',()=>stream.resume())}
    });
    stream.on('end',()=>{if(open)stdin.end();resolve()});
    stream.on('error',reject);
  });
}
export const tool=(binDir,name)=>binDir?path.join(binDir,name):name;

// Asked with the environment the tool will run in: a client wrapper that chooses a version by connection target
// (Debian's pg_wrapper) must be asked about the same target, or the version checked is not the version used.
export async function toolVersion(binDir,name,env=process.env){
  const child=spawn(tool(binDir,name),['--version'],{env,stdio:['ignore','pipe','pipe']});
  let out='';
  child.stdout.on('data',chunk=>{out+=chunk});
  await exited(child,name);
  const match=/\(PostgreSQL\)\s+(\d+)(?:\.(\d+))?/.exec(out);
  if(!match)throw new BackupError(`${name} did not report a PostgreSQL version`);
  return{major:Number(match[1]),text:`${match[1]}${match[2]?`.${match[2]}`:''}`};
}

// One psql process kept open, so several statements run inside one transaction (one snapshot). Each statement's
// output ends at a marker line psql echoes after it.
export class PsqlSession{
  #child;#buffer='';#stderr='';#waiting=null;#sequence=0;#closed=false;#done;
  constructor({binDir,env=process.env,database}={}){
    this.#child=spawn(tool(binDir,'psql'),['-X','-q','-A','-t','-v','ON_ERROR_STOP=1'],
      {env:{...env,...(database?{PGDATABASE:database}:{})},stdio:['pipe','pipe','pipe']});
    this.#child.stdout.setEncoding('utf8');
    this.#child.stdout.on('data',chunk=>{this.#buffer+=chunk;this.#drain()});
    this.#child.stderr.on('data',chunk=>{this.#stderr+=chunk});
    this.#done=new Promise(resolve=>{
      const finish=()=>{
        if(this.#closed)return;
        this.#closed=true;
        const waiting=this.#waiting;this.#waiting=null;
        waiting?.reject(new BackupError(`psql stopped: ${firstLine(this.#stderr)||'connection closed'}`));
        resolve();
      };
      this.#child.on('close',finish);this.#child.on('error',finish);
    });
    this.#child.stdin.on('error',()=>{});
  }
  query(sql){
    if(this.#closed)return Promise.reject(new BackupError(`psql is not running: ${firstLine(this.#stderr)||'connection closed'}`));
    const marker=`__portable_backup_${++this.#sequence}_${crypto.randomBytes(6).toString('hex')}__`;
    return new Promise((resolve,reject)=>{
      this.#waiting={marker,resolve,reject};
      this.#child.stdin.write(`${String(sql).trim().replace(/;*$/,'')};\n\\echo ${marker}\n`);
    });
  }
  #drain(){
    if(!this.#waiting)return;
    const end=`${this.#waiting.marker}\n`,at=this.#buffer.indexOf(end);
    if(at<0)return;
    const output=this.#buffer.slice(0,at).replace(/\n$/,'');
    this.#buffer=this.#buffer.slice(at+end.length);
    const waiting=this.#waiting;this.#waiting=null;
    waiting.resolve(output);
  }
  async json(sql){
    const text=await this.query(sql);
    try{return JSON.parse(text)}catch{throw new BackupError('a catalog query did not return JSON')}
  }
  async end(){
    if(!this.#closed)this.#child.stdin.end('\\q\n');
    await this.#done;
  }
}

// Runs a command and stores its standard output in a file, optionally through an encryption command, hashing the
// plaintext on the way. With encryption the plaintext is never written to disk.
export async function captureToFile({command,args,env,file,encrypt=null,name=command,input=null}){
  const source=spawn(command,args,{env,stdio:[input===null?'ignore':'pipe','pipe','pipe']});
  if(input!==null){source.stdin.on('error',()=>{});source.stdin.end(input)}
  const plain=crypto.createHash('sha256');
  let plainBytes=0;
  const tap=new Transform({transform(chunk,_encoding,done){plain.update(chunk);plainBytes+=chunk.length;done(null,chunk)}});
  const out=fs.createWriteStream(file,{mode:0o600,flags:'wx'});
  try{
    if(encrypt){
      const sealer=spawn(encrypt.command,encrypt.args,{stdio:['pipe','pipe','pipe']});
      // The encryption command is listed first, so its failure is the one reported: when it cannot start or
      // refuses the recipient, the source merely dies of a broken pipe, and that is not the cause.
      await settlePipeline([exited(sealer,encrypt.command),exited(source,name)],
        [pipeline(source.stdout,tap,sealer.stdin),pipeline(sealer.stdout,out)]);
    }else{
      await settlePipeline([exited(source,name)],[pipeline(source.stdout,tap,out)]);
    }
  }catch(error){
    fs.rmSync(file,{force:true});
    throw error;
  }
  return{name:path.basename(file),bytes:fs.statSync(file).size,sha256:await fileSha256(file),encrypted:Boolean(encrypt),
    plaintext_bytes:plainBytes,plaintext_sha256:plain.digest('hex')};
}
export async function fileSha256(file){
  const hash=crypto.createHash('sha256');
  await pipeline(fs.createReadStream(file),hash);
  return hash.digest('hex');
}
// A readable stream of a stored file's plaintext (decrypting when the file is encrypted), plus a promise that
// settles when the decryption command has ended.
export function openPlaintext(file,decrypt){
  if(!decrypt)return{stream:fs.createReadStream(file),finished:Promise.resolve()};
  const child=spawn(decrypt.command,decrypt.args,{stdio:['pipe','pipe','pipe']});
  const finished=settlePipeline([exited(child,decrypt.command)],[pipeline(fs.createReadStream(file),child.stdin)]);
  finished.catch(()=>{});
  return{stream:child.stdout,finished};
}

const schemaFilter=schemas=>`IN (${literalList(schemas)})`;
const aclItems=acl=>`(SELECT coalesce(jsonb_agg(jsonb_build_array(
    CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END,x.privilege_type,x.is_grantable)
    ORDER BY CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END,x.privilege_type),'[]'::jsonb)
   FROM aclexplode(${acl}) x)`;
// An unset ACL means the built-in default for that kind of object and owner, so both are read the same way.
const aclOf=(aclColumn,kind,ownerColumn)=>aclItems(`coalesce(${aclColumn},acldefault('${kind}',${ownerColumn}))`);
// The schema and permission inventory, one JSON document per section, each ordered so equal databases give equal
// text. Not-null constraints are read from the column (PostgreSQL 18 also lists them as constraints; earlier
// versions do not), and objects that belong to an extension are left out, as pg_dump -n leaves them out.
export const inventoryQueries=schemas=>({
  schemas:`SELECT coalesce(jsonb_agg(jsonb_build_object('schema',n.nspname,'owner',pg_get_userbyid(n.nspowner),
      'acl',${aclOf('n.nspacl','n','n.nspowner')}) ORDER BY n.nspname),'[]'::jsonb)::text
    FROM pg_namespace n WHERE n.nspname ${schemaFilter(schemas)}`,
  tables:`SELECT coalesce(jsonb_agg(jsonb_build_object('table',n.nspname||'.'||c.relname,'owner',pg_get_userbyid(c.relowner),
      'row_security',c.relrowsecurity,'force_row_security',c.relforcerowsecurity,'acl',${aclOf('c.relacl','r','c.relowner')},
      'columns',(SELECT jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
          'not_null',a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid),'identity',a.attidentity,'generated',a.attgenerated)
          ORDER BY a.attnum)
        FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
        WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped)) ORDER BY n.nspname,c.relname),'[]'::jsonb)::text
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relkind IN ('r','p') AND n.nspname ${schemaFilter(schemas)}`,
  constraints:`SELECT coalesce(jsonb_agg(jsonb_build_object('table',n.nspname||'.'||c.relname,'name',k.conname,'type',k.contype,
      'definition',pg_get_constraintdef(k.oid)) ORDER BY n.nspname,c.relname,k.conname),'[]'::jsonb)::text
    FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE k.contype IN ('p','u','f','c','x') AND n.nspname ${schemaFilter(schemas)}`,
  indexes:`SELECT coalesce(jsonb_agg(jsonb_build_object('index',n.nspname||'.'||i.relname,'definition',pg_get_indexdef(x.indexrelid))
      ORDER BY n.nspname,i.relname),'[]'::jsonb)::text
    FROM pg_index x JOIN pg_class i ON i.oid=x.indexrelid JOIN pg_namespace n ON n.oid=i.relnamespace
    WHERE n.nspname ${schemaFilter(schemas)}`,
  functions:`SELECT coalesce(jsonb_agg(jsonb_build_object(
      'function',n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')','owner',pg_get_userbyid(p.proowner),
      'kind',p.prokind,'language',l.lanname,'security_definer',p.prosecdef,'volatility',p.provolatile,'settings',to_jsonb(p.proconfig),
      'returns',pg_get_function_result(p.oid),'source_sha256',encode(sha256(convert_to(p.prosrc,'UTF8')),'hex'),
      'acl',${aclOf('p.proacl','f','p.proowner')})
      ORDER BY n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)),'[]'::jsonb)::text
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang
    WHERE n.nspname ${schemaFilter(schemas)}
      AND NOT EXISTS (SELECT 1 FROM pg_depend e WHERE e.classid='pg_proc'::regclass AND e.objid=p.oid AND e.deptype='e')`,
  triggers:`SELECT coalesce(jsonb_agg(jsonb_build_object('table',n.nspname||'.'||c.relname,'name',t.tgname,'enabled',t.tgenabled,
      'definition',pg_get_triggerdef(t.oid)) ORDER BY n.nspname,c.relname,t.tgname),'[]'::jsonb)::text
    FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE NOT t.tgisinternal AND n.nspname ${schemaFilter(schemas)}`,
  policies:`SELECT coalesce(jsonb_agg(jsonb_build_object('table',n.nspname||'.'||c.relname,'name',p.polname,'command',p.polcmd,
      'permissive',p.polpermissive,
      'roles',(SELECT jsonb_agg(CASE WHEN r=0 THEN 'PUBLIC' ELSE pg_get_userbyid(r) END ORDER BY CASE WHEN r=0 THEN 'PUBLIC' ELSE pg_get_userbyid(r) END) FROM unnest(p.polroles) r),
      'using',pg_get_expr(p.polqual,p.polrelid),'check',pg_get_expr(p.polwithcheck,p.polrelid))
      ORDER BY n.nspname,c.relname,p.polname),'[]'::jsonb)::text
    FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname ${schemaFilter(schemas)}`,
  sequences:`SELECT coalesce(jsonb_agg(jsonb_build_object('sequence',s.schemaname||'.'||s.sequencename,'last_value',s.last_value)
      ORDER BY s.schemaname,s.sequencename),'[]'::jsonb)::text
    FROM pg_sequences s WHERE s.schemaname ${schemaFilter(schemas)}`,
  // A dump of a schema carries its ALTER DEFAULT PRIVILEGES entries, and they name roles (on Neon, platform roles)
  // that own nothing in the schema; without them here a restore target would lack those roles.
  default_privileges:`SELECT coalesce(jsonb_agg(jsonb_build_object('schema',n.nspname,'for_role',pg_get_userbyid(d.defaclrole),
      'object_type',d.defaclobjtype,'acl',${aclItems('d.defaclacl')})
      ORDER BY n.nspname,pg_get_userbyid(d.defaclrole),d.defaclobjtype),'[]'::jsonb)::text
    FROM pg_default_acl d JOIN pg_namespace n ON n.oid=d.defaclnamespace WHERE n.nspname ${schemaFilter(schemas)}`
});
export const INVENTORY_SECTIONS=Object.freeze(Object.keys(inventoryQueries(['public'])));

export async function prepareSession(session){
  for(const setting of SESSION_SETTINGS)await session.query(setting);
}
export async function existingSchemas(session,wanted=APPLICATION_SCHEMAS){
  return session.json(`SELECT coalesce(jsonb_agg(nspname ORDER BY nspname),'[]'::jsonb)::text FROM pg_namespace WHERE nspname ${schemaFilter([...wanted])}`);
}
export async function readInventory(session,schemas){
  const inventory={};
  for(const [section,sql] of Object.entries(inventoryQueries(schemas)))inventory[section]=await session.json(sql);
  return inventory;
}
// Per table: the row count and a hash over the sorted hashes of every row's text. Order-independent, and equal
// only when the two tables hold the same rows.
export async function readFingerprints(session,schemas){
  const tables=await session.json(`SELECT coalesce(jsonb_agg(jsonb_build_array(n.nspname,c.relname) ORDER BY n.nspname,c.relname),'[]'::jsonb)::text
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind='r' AND n.nspname ${schemaFilter(schemas)}`);
  const result=[];
  for(const [schema,table] of tables){
    const [rows,hash]=(await session.query(`SELECT count(*)::text||' '||encode(sha256(convert_to(coalesce(string_agg(h,'' ORDER BY h),''),'UTF8')),'hex')
      FROM (SELECT encode(sha256(convert_to(t::text,'UTF8')),'hex') AS h FROM ONLY ${ident(schema)}.${ident(table)} t) s`)).split(' ');
    result.push({table:`${schema}.${table}`,rows:Number(rows),sha256:hash});
  }
  return result;
}
// Every role an owner, a grant or a policy names. A restore target needs them to exist (without a password, and
// never as a login) before owners and grants can be restored and compared.
export function rolesIn(inventory){
  const roles=new Set();
  const add=name=>{if(typeof name==='string'&&name!=='PUBLIC')roles.add(name)};
  for(const section of ['schemas','tables','functions'])for(const item of inventory[section]){add(item.owner);for(const [grantee] of item.acl)add(grantee)}
  for(const policy of inventory.policies)for(const role of policy.roles??[])add(role);
  for(const item of inventory.default_privileges){add(item.for_role);for(const [grantee] of item.acl)add(grantee)}
  return [...roles].sort();
}
export const inventoryDigest=inventory=>Object.fromEntries(INVENTORY_SECTIONS.map(section=>[section,sha256(JSON.stringify(inventory[section]))]));

// PostgreSQL stores an expression as a tree and prints it back with its own parentheses. Reloading a dump re-parses
// that text, and an equivalent tree can print differently: "((a AND b) AND c)" comes back as "(a AND b AND c)". So
// expression text (constraint, default, index, policy and trigger definitions) is compared with parentheses and
// white space removed. Function bodies are stored verbatim and are compared exactly, by hash.
const expressionText=value=>typeof value==='string'?value.replace(/[()\s]/g,''):value;
const comparable=(section,item)=>{
  if(section==='tables')return{...item,columns:item.columns?.map(column=>({...column,default:expressionText(column.default)}))};
  if(section==='constraints'||section==='indexes'||section==='triggers')return{...item,definition:expressionText(item.definition)};
  if(section==='policies')return{...item,using:expressionText(item.using),check:expressionText(item.check)};
  return item;
};

// What differs between a manifest and a restored database, as short human-readable lines (empty when identical).
export function compareWithManifest(manifest,{fingerprints,inventory}){
  const differences=[];
  const expected=new Map(manifest.tables.map(t=>[t.table,t])),found=new Map(fingerprints.map(t=>[t.table,t]));
  for(const [name,table] of expected){
    const other=found.get(name);
    if(!other)differences.push(`table ${name} is missing after the restore`);
    else if(other.rows!==table.rows)differences.push(`table ${name}: ${other.rows} rows restored, ${table.rows} in the backup`);
    else if(other.sha256!==table.sha256)differences.push(`table ${name}: row content differs from the backup`);
  }
  for(const name of found.keys())if(!expected.has(name))differences.push(`table ${name} exists after the restore but is not in the backup`);
  for(const section of INVENTORY_SECTIONS){
    const key=item=>section==='default_privileges'?`${item.schema}:${item.for_role}:${item.object_type}`:
      item.table&&item.name?`${item.table}:${item.name}`:item.table??item.function??item.index??item.sequence??item.schema;
    const before=new Map(manifest.inventory[section].map(item=>[key(item),JSON.stringify(comparable(section,item))]));
    const after=new Map(inventory[section].map(item=>[key(item),JSON.stringify(comparable(section,item))]));
    for(const [name,text] of before){
      if(!after.has(name))differences.push(`${section}: ${name} is missing after the restore`);
      else if(after.get(name)!==text)differences.push(`${section}: ${name} differs from the backup`);
    }
    for(const name of after.keys())if(!before.has(name))differences.push(`${section}: ${name} exists after the restore but is not in the backup`);
  }
  return differences;
}

export function sumsText(entries){
  return entries.map(({name,sha256:hash})=>`${hash}  ${name}\n`).join('');
}
export function parseSums(text){
  const entries=new Map();
  for(const line of String(text).split('\n')){
    if(!line)continue;
    const match=/^([0-9a-f]{64}) {2}([A-Za-z0-9._-]+)$/.exec(line);
    if(!match)throw new BackupError('SHA256SUMS has an unexpected line');
    entries.set(match[2],match[1]);
  }
  return entries;
}
export {sha256,ident,firstLine,exited};
