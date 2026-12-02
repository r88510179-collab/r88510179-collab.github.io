// The cloud path end to end on a simulated GitHub-hosted runner: cloud-run.mjs's plan and run phases (in this process
// and through its command line, with the runner's GITHUB_* files), the real W1 backup with its Docker drill
// (postgres:18, as on ubuntu-24.04), the real Apps Script drop (drive-drop.gs) behind a loopback web app that answers
// with a redirect, a stand-in GitHub CLI (request issues and the hold record) and a stand-in billing report.
// Never production: the one production case is refused at the store check, before the drill server starts or anything
// is connected to (the steps prove it), with a made-up password.
// Needs Docker, the PostgreSQL 18 client tools first on PATH, age and age-keygen:
//   PATH=/usr/lib/postgresql/18/bin:$PATH node --test --test-concurrency=1 tests/cloud/cloud-operations.suite.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {execFileSync,spawn} from 'node:child_process';
import {CONFIRMATION,EXIT,STORE_FOLDER,dockerEndpoint,runCommercialBackup} from '../../ops/backup/commercial-backup.mjs';
import {passKey} from '../../ops/mac/setup.mjs';
import {checkDrop,dropToDrive} from '../../ops/cloud/drive-drop.mjs';
import {CLOUD_FOOTER,plan,run} from '../../ops/cloud/cloud-run.mjs';
import {appsScriptDrop,serveDrop} from './drive-drop-harness.mjs';

const app=path.resolve(import.meta.dirname,'..','..');
const OWNER='r88510179-collab',REPOSITORY=`${OWNER}/commercial-v1-audit-sandbox`;
await dockerEndpoint(process.env);
assert.match(execFileSync('pg_dump',['--version'],{encoding:'utf8'}),/\(PostgreSQL\) 18/,'put the PostgreSQL 18 client tools first on PATH');
const work=fs.mkdtempSync(path.join(os.tmpdir(),'cloud-ops-suite-'));
const bin=path.join(work,'bin');
fs.mkdirSync(bin);
const keeperFile=path.join(work,'keeper.txt');
execFileSync('age-keygen',['-o',keeperFile],{stdio:'ignore'});
const keeper=execFileSync('age-keygen',['-y',keeperFile],{encoding:'utf8'}).trim();
const SECRETS={GH_TOKEN:'ghs_simulated_job_token_0001',OPS_READ_TOKEN:'github_pat_simulated_read_token_0002',POOL_BACKUP_PGPASSWORD:'simulated-password-not-real-0003'};

// The GitHub CLI, as the runner has it: request issues (read, comments, closing) and the hold record, nothing else. It
// gets only its token from the run, so the job it belongs to is named in a file at a fixed place.
const POINTER=path.join(work,'current-job.json');
fs.writeFileSync(path.join(bin,'gh'),`#!/usr/bin/env node
const fs=require('fs');
const job=JSON.parse(fs.readFileSync(${JSON.stringify(POINTER)},'utf8'));
const args=process.argv.slice(2);
const input=args.includes('--input')?fs.readFileSync(0,'utf8'):'';
const target=args.find(arg=>arg.startsWith('repos/'))||'';
const method=args.includes('--method')?args[args.indexOf('--method')+1]:'GET';
fs.appendFileSync(job.log,JSON.stringify({args,target,method,token:process.env.GH_TOKEN||null,input:input?JSON.parse(input):null,
  envNames:Object.keys(process.env).sort()})+'\\n');
if(target==='repos/r88510179-collab/smokke-dashboard/contents/public/data/commercial-backup-hold.json?ref=main'){
  process.stdout.write(fs.readFileSync(job.hold,'utf8'));process.exit(0);
}
const match=/^repos\\/${OWNER}\\/commercial-v1-audit-sandbox\\/issues\\/(\\d+)(\\/comments)?$/.exec(target);
if(match&&job.issue){
  const issue=JSON.parse(fs.readFileSync(job.issue,'utf8'));
  if(Number(match[1])!==issue.number){process.stderr.write('HTTP 404\\n');process.exit(1)}
  if(match[2]){process.stdout.write('{}');process.exit(0)}
  if(method==='PATCH'){fs.writeFileSync(job.issue,JSON.stringify({...issue,...JSON.parse(input)}));process.stdout.write('{}');process.exit(0)}
  process.stdout.write(JSON.stringify(issue));process.exit(0);
}
process.stderr.write('unexpected gh call\\n');process.exit(1);
`,{mode:0o755});
const GH_ENV=['GH_PROMPT_DISABLED','GH_TOKEN','HOME','LANG','LC_ALL','NO_COLOR','PATH','TMPDIR'];

// GitHub's billing usage report for the owner, with as much of the month's $12 used as a test says.
const billing={used:1.5,requests:[]};
const billingServer=http.createServer((request,response)=>{
  billing.requests.push({url:request.url,authorization:request.headers.authorization});
  const now=new Date();
  if(request.url!==`/users/${OWNER}/settings/billing/usage?year=${now.getUTCFullYear()}&month=${now.getUTCMonth()+1}`){response.writeHead(404);response.end();return}
  response.writeHead(200,{'content-type':'application/json'});
  response.end(JSON.stringify({usageItems:[{date:now.toISOString(),product:'actions',sku:'actions_linux',quantity:Math.round(billing.used/0.006),unitType:'Minutes',
    pricePerUnit:0.006,grossAmount:billing.used,discountAmount:billing.used,netAmount:0,repositoryName:REPOSITORY}]}));
});
await new Promise(resolve=>billingServer.listen(0,'127.0.0.1',resolve));
const billingUrl=`http://127.0.0.1:${billingServer.address().port}`;
test.after(async()=>{await new Promise(resolve=>billingServer.close(resolve));fs.rmSync(work,{recursive:true,force:true})});

const leftoverDrills=()=>execFileSync('docker',['ps','-a','--filter','label=pool-platform.restore-drill=1','--format','{{.Names}}'],{encoding:'utf8'}).trim();
// The drill keeps its data in memory: no Docker volume (where a dropped database's rows stay readable in pg_wal) appears.
const volumes=()=>execFileSync('docker',['volume','ls','-q'],{encoding:'utf8'}).split('\n').filter(Boolean);
const VOLUMES_AT_START=new Set(volumes());
const newVolumes=()=>volumes().filter(name=>!VOLUMES_AT_START.has(name));
let counter=0;
// One simulated job: its own runner folders, event file and request number.
function job({event,extra={},drop=null,web=null,hold='HOLD'}){
  const dir=fs.mkdtempSync(path.join(work,`job-${++counter}-`));
  const files={GITHUB_OUTPUT:path.join(dir,'output'),GITHUB_STEP_SUMMARY:path.join(dir,'summary'),GITHUB_EVENT_PATH:path.join(dir,'event.json'),
    RUNNER_TEMP:path.join(dir,'runner-temp')};
  const fake={log:path.join(dir,'gh.log'),hold:path.join(dir,'hold.json'),issue:event.issue?path.join(dir,'issue.json'):null};
  fs.mkdirSync(files.RUNNER_TEMP);
  fs.writeFileSync(files.GITHUB_EVENT_PATH,JSON.stringify(event));
  // GitHub's copy of the request: open until it is answered.
  if(fake.issue)fs.writeFileSync(fake.issue,JSON.stringify({...event.issue,state:'open'}));
  fs.writeFileSync(POINTER,JSON.stringify(fake));
  const now=Date.now();
  fs.writeFileSync(fake.hold,JSON.stringify(hold==='HOLD'
    ?{schema:'smokke/commercial-backup-hold/v1',scope:'commercial-production-export',state:'HOLD',since:'2026-11-27T00:00:00Z'}
    :{schema:'smokke/commercial-backup-hold/v1',scope:'commercial-production-export',state:'AUTHORIZED',
      authorization:{by:OWNER,at:new Date(now-3600000).toISOString(),expires_at:new Date(now+86400000).toISOString()}}));
  fs.writeFileSync(fake.log,'');
  const env={PATH:`${bin}:${process.env.PATH}`,HOME:os.homedir(),LANG:'C.UTF-8',GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:REPOSITORY,
    GITHUB_REPOSITORY_OWNER:OWNER,GITHUB_ACTOR:OWNER,GITHUB_TRIGGERING_ACTOR:OWNER,GITHUB_RUN_ATTEMPT:'1',GITHUB_REF:'refs/heads/main',
    GITHUB_RUN_ID:String(4200+counter),GITHUB_SERVER_URL:'https://github.com',
    GITHUB_API_URL:billingUrl,GITHUB_EVENT_NAME:event.issue?'issues':'workflow_dispatch',POOL_BACKUP_AGE_RECIPIENT:keeper,
    GH_TOKEN:SECRETS.GH_TOKEN,OPS_READ_TOKEN:SECRETS.OPS_READ_TOKEN,...(drop?{DRIVE_DROP_URL:web.url,DRIVE_DROP_KEY:drop.key}:{}),...files,...extra};
  const gh=()=>fs.readFileSync(fake.log,'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line));
  const issueState=()=>fake.issue?JSON.parse(fs.readFileSync(fake.issue,'utf8')).state:null;
  const read=file=>fs.existsSync(file)?fs.readFileSync(file,'utf8'):'';
  const viaWeb=web?{dropImpl:options=>dropToDrive({...options,allowUrl:web.allowUrl}),checkImpl:options=>checkDrop({...options,allowUrl:web.allowUrl})}:{};
  return{env,dir,files,gh,issueState,output:()=>read(files.GITHUB_OUTPUT),summary:()=>read(files.GITHUB_STEP_SUMMARY),viaWeb};
}
const issue=(number,operation,confirmation='')=>({action:'opened',repository:{default_branch:'main'},issue:{number,title:'Commercial backup request (cloud)',
  user:{login:OWNER},author_association:'OWNER',created_at:new Date(Date.now()-60000).toISOString(),
  body:`### Operation\n\n${operation}\n\n### Confirmation\n\n${confirmation||'_No response_'}\n`}});
const comments=(calls,number)=>calls.filter(call=>call.target===`repos/${REPOSITORY}/issues/${number}/comments`).map(call=>call.input.body);
const closes=(calls,number)=>calls.filter(call=>call.target===`repos/${REPOSITORY}/issues/${number}`&&call.method==='PATCH').map(call=>call.input);
const noSecrets=(text,more=[])=>{for(const value of [...Object.values(SECRETS),...more])assert.ok(!text.includes(value),'a secret appeared')};
const quiet=()=>{};

test('a rehearsal request from the form: both shapes pass with the Docker drill, the synthetic package is in Drive and opens with the keeper\'s key',async()=>{
  const drop=appsScriptDrop(),web=await serveDrop(drop);
  try{
    const sim=job({event:issue(101,'Rehearsal (synthetic data, no production)'),drop,web});
    const requestsBefore=billing.requests.length;
    const planned=await plan({env:sim.env});
    assert.equal(planned.proceed,true,planned.line);
    assert.equal(sim.output(),'proceed=true\nproduction=false\n');
    assert.equal(billing.requests.length,requestsBefore+1);
    assert.equal(billing.requests.at(-1).authorization,`Bearer ${SECRETS.OPS_READ_TOKEN}`);
    const started=Date.now();
    const outcome=await run({env:sim.env,...sim.viaWeb,log:quiet});
    const seconds=Math.round((Date.now()-started)/1000);
    assert.equal(outcome.result,'PASS',outcome.text);
    assert.equal(outcome.exitCode,EXIT.PASS);
    assert.deepEqual(outcome.parts.map(part=>`${part.evidence.rehearsal.shape}:${part.result}`),['today:PASS','final:PASS']);
    for(const part of outcome.parts){
      assert.equal(part.evidence.drill.server,'docker postgres:18');
      assert.match(part.evidence.steps.find(s=>s.step==='store folder').detail,/the Drive drop answers for "Commercial Pool Backups" \(not written to\)/);
      assert.equal(part.evidence.cleanup.drill_server_removed,true);
    }
    // Drive: the synthetic final package, in its subfolder only, and it opens with the keeper's key.
    assert.equal(drop.root.files.length,0,'nothing in "Commercial Pool Backups" itself');
    const stored=drop.subfolder('Rehearsals (synthetic)').files;
    assert.equal(stored.length,1);
    assert.match(stored[0].name,/^commercial-rehearsal-final-\d{8}T\d{6}Z-\d+\.tar\.gz\.age$/);
    assert.equal(outcome.drive.synthetic.name,stored[0].name);
    const packageFile=path.join(sim.dir,stored[0].name);
    fs.writeFileSync(packageFile,drop.bytesOf(stored[0]));
    const listing=execFileSync('sh',['-c','age -d -i "$1" "$2" | tar -tzf -','sh',keeperFile,packageFile],{encoding:'utf8'});
    assert.match(listing,/\/manifest\.json\n/);
    assert.match(listing,/\/database\.dump\.age\n/);
    // The request: started, answered once, closed as completed; the summary keeps the evidence; nothing secret anywhere.
    const calls=sim.gh();
    const said=comments(calls,101);
    assert.equal(said.length,2);
    assert.match(said[0],/^Started: rehearsal on synthetic data at /);
    assert.match(said[1],/^\*\*Commercial cloud operation: PASS\*\* · rehearsal on synthetic data · request #101 · \[run\]\(https:\/\/github\.com\/r88510179-collab\/commercial-v1-audit-sandbox\/actions\/runs\/\d+\)/);
    assert.match(said[1],/Google Drive, synthetic package: stored and read back identically/);
    assert.ok(said[1].endsWith(CLOUD_FOOTER));
    assert.doesNotMatch(said[1],/on the Mac|Answered by the owner's Mac/);
    assert.deepEqual(closes(calls,101),[{state:'closed',state_reason:'completed'}]);
    assert.equal(sim.issueState(),'closed');
    assert.ok(calls.filter(call=>call.target.includes('/issues/')).every(call=>call.token===SECRETS.GH_TOKEN),'issues are answered with the job token');
    assert.equal(calls.filter(call=>call.target===`repos/${REPOSITORY}/issues/101`&&call.method==='GET').length,2,'read again by the plan and by the run');
    for(const call of calls)assert.deepEqual(call.envNames.filter(name=>!GH_ENV.includes(name)),[],'gh gets nothing but its token and what it needs to start');
    const summary=sim.summary();
    assert.match(summary,/<details><summary>Evidence: rehearsal \(today\), PASS<\/summary>/);
    noSecrets(said.join('\n')+summary,[drop.key,web.url]);
    assert.doesNotMatch(said.join('\n'),/\/tmp\/|\/home\//,'no local path in the answer');
    assert.deepEqual(fs.readdirSync(sim.files.RUNNER_TEMP),[],'nothing is left in the runner\'s temporary folder');
    assert.equal(leftoverDrills(),'','no drill container is left');
    assert.deepEqual(newVolumes(),[],'no Docker volume is left');
    console.log(`  (rehearsal of both shapes with the Docker drill and the Drive drop: ${seconds} s)`);
    // "Re-run all jobs" on this answered request: the plan reads it again, finds it closed, and nothing runs.
    const before=billing.requests.length;
    const rerun=await plan({env:{...sim.env,GITHUB_RUN_ATTEMPT:'2'}});
    assert.equal(rerun.proceed,false);
    assert.match(comments(sim.gh(),101).at(-1),/the request is no longer open \(a request runs once\)/);
    assert.equal(billing.requests.length,before,'refused before the allowance is even read');
  }finally{await web.close()}
});

test('a production request while the hold says HOLD is answered by the plan alone: no billing call, nothing installed or read',async()=>{
  const sim=job({event:issue(102,'Production export (Commercial)',CONFIRMATION)});
  const requestsBefore=billing.requests.length;
  const planned=await plan({env:sim.env});
  assert.equal(planned.proceed,false);
  assert.equal(sim.output(),'proceed=false\nproduction=false\n');
  assert.equal(billing.requests.length,requestsBefore);
  const calls=sim.gh();
  const holdReads=calls.filter(call=>call.target.includes('commercial-backup-hold.json'));
  assert.equal(holdReads.length,1);
  assert.equal(holdReads[0].token,SECRETS.OPS_READ_TOKEN,'the hold is read with the read-only token');
  assert.match(comments(calls,102)[0],/^\*\*Not run\.\*\* the production export is on hold: on hold since 2026-11-27\. Nothing was installed, read or stored/);
  assert.deepEqual(closes(calls,102),[{state:'closed',state_reason:'not_planned'}]);
});

test('an exhausted free allowance stops the job in the plan, and the request says so',async()=>{
  billing.used=11.96;
  try{
    const sim=job({event:issue(103,'Rehearsal (synthetic data, no production)')});
    const planned=await plan({env:sim.env});
    assert.equal(planned.proceed,false);
    assert.equal(sim.output(),'proceed=false\nproduction=false\n');
    assert.match(comments(sim.gh(),103)[0],/stopped before anything started: about 6 Linux minutes of free allowance are left in \d{4}-\d{2}; a run starts only while at least 60 are left/);
    assert.deepEqual(closes(sim.gh(),103),[{state:'closed',state_reason:'not_planned'}]);
  }finally{billing.used=1.5}
});

test('an authorized production request: the rehearsal and the synthetic Drive proof first, then the export is refused at the store check before any connection',async()=>{
  // The folder is renamed in Drive right after the synthetic package is stored: production must notice before reading.
  const drop=appsScriptDrop({onStore:(file,folder,root)=>{if(file.name.startsWith('commercial-rehearsal-'))root.name='Commercial Pool Backups (moved)'}});
  const web=await serveDrop(drop);
  try{
    const sim=job({event:issue(104,'Production export (Commercial)',CONFIRMATION),drop,web,hold:'AUTHORIZED'});
    const planned=await plan({env:sim.env});
    assert.deepEqual([planned.proceed,planned.production],[true,true],planned.line);
    assert.equal(sim.output(),'proceed=true\nproduction=true\n');
    // What the workflow gives the run step for a production request the plan let through.
    const env={...sim.env,POOL_BACKUP_PGPASSWORD:SECRETS.POOL_BACKUP_PGPASSWORD};
    const seen=[];
    const runImpl=async options=>{
      const record={target:options.target,secrets:Object.keys(SECRETS).filter(name=>name in options.env).concat(['DRIVE_DROP_KEY','DRIVE_DROP_URL'].filter(name=>name in options.env))};
      if(options.env.PGPASSFILE)record.pass={file:options.env.PGPASSFILE,mode:fs.statSync(options.env.PGPASSFILE).mode&0o777,text:fs.readFileSync(options.env.PGPASSFILE,'utf8')};
      seen.push(record);
      return runCommercialBackup(options);
    };
    const outcome=await run({env,runImpl,...sim.viaWeb,log:quiet});
    assert.deepEqual([outcome.result,outcome.exitCode],['REFUSED',EXIT.REFUSED],outcome.text);
    assert.deepEqual(outcome.parts.map(part=>`${part.evidence.target}:${part.result}`),['rehearsal:PASS','rehearsal:PASS','production:REFUSED']);
    const production=outcome.parts[2].evidence;
    assert.deepEqual(production.steps.map(s=>`${s.step}:${s.status}`),['request:PASS','hold:PASS','tools:PASS','store folder:FAIL']);
    assert.match(production.error,/"Commercial Pool Backups" in Google Drive cannot be used: the Drive drop did not answer the check \(folder unavailable\)/);
    assert.equal(production.source,null,'nothing was connected to');
    assert.deepEqual(seen.map(s=>s.target),['rehearsal','rehearsal','production']);
    assert.ok(seen.every(s=>s.secrets.length===0),'no secret reaches the backup\'s tools');
    assert.deepEqual([seen[2].pass.mode,seen[2].pass.text],[0o600,`${passKey}${SECRETS.POOL_BACKUP_PGPASSWORD}\n`]);
    assert.equal(fs.existsSync(seen[2].pass.file),false,'the password file is destroyed');
    assert.equal(drop.subfolder('Rehearsals (synthetic)').files.length,1,'the synthetic proof came first');
    assert.equal(drop.root.files.length,0,'nothing reached the backups folder');
    const calls=sim.gh();
    const holdReads=calls.filter(call=>call.target.includes('commercial-backup-hold.json'));
    assert.equal(holdReads.length,2,'read by the plan, and again by the export itself');
    assert.ok(holdReads.every(call=>call.token===SECRETS.OPS_READ_TOKEN));
    const said=comments(calls,104);
    assert.match(said.at(-1),/^\*\*Commercial cloud operation: REFUSED\*\* · production export · request #104/);
    assert.deepEqual(closes(calls,104),[{state:'closed',state_reason:'not_planned'}]);
    noSecrets(said.join('\n')+sim.summary(),[drop.key,web.url]);
    assert.deepEqual(fs.readdirSync(sim.files.RUNNER_TEMP),[]);
    assert.equal(leftoverDrills(),'');
    assert.deepEqual(newVolumes(),[]);
  }finally{await web.close()}
});

// The command line in a child process; this process keeps serving the billing report meanwhile.
const cli=(phase,env)=>new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,['ops/cloud/cloud-run.mjs','--phase',phase],{cwd:app,env,stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='';
  child.stdout.on('data',chunk=>{stdout+=chunk});child.stderr.on('data',chunk=>{stderr+=chunk});
  child.on('error',reject);
  child.on('close',status=>resolve({status,stdout,stderr}));
});

test('through the command line, as the workflow calls it: a dispatched rehearsal passes, says Drive was not tested, and no tool it starts sees a secret',async()=>{
  // Every tool the backup starts runs through a wrapper that records its whole environment, then runs the real tool.
  const wrap=path.join(work,'wrap'),seen=path.join(work,'seen');
  fs.mkdirSync(wrap);fs.mkdirSync(seen);
  for(const name of ['age','age-keygen','git','docker','pg_dump','pg_restore','psql','tar']){
    const real=execFileSync('sh',['-c',`command -v ${name}`],{encoding:'utf8'}).trim();
    fs.writeFileSync(path.join(wrap,name),`#!/bin/sh\nenv > "${seen}/${name}-$$.env"\nexec "${real}" "$@"\n`,{mode:0o755});
  }
  // The run step's secrets, as the workflow gives them (the drop without its address, so nothing leaves this machine).
  const given={POOL_BACKUP_PGPASSWORD:'simulated-password-not-real-0004',DRIVE_DROP_KEY:'d'.repeat(64)};
  const sim=job({event:{inputs:{operation:'rehearsal',confirmation:''},repository:{default_branch:'main'},ref:'refs/heads/main'},
    extra:{OPERATION:'rehearsal',CONFIRMATION:''}});
  const planned=await cli('plan',sim.env);
  assert.equal(planned.status,0,planned.stderr);
  assert.match(planned.stdout,/^Starting the rehearsal: free allowance left in \d{4}-\d{2}: about \d+ Linux minutes/);
  assert.equal(sim.output(),'proceed=true\nproduction=false\n');
  const ran=await cli('run',{...sim.env,...given,PATH:`${wrap}:${sim.env.PATH}`});
  assert.equal(ran.status,0,ran.stdout+ran.stderr);
  assert.match(ran.stdout,/^\*\*Commercial cloud operation: PASS\*\* · rehearsal on synthetic data · \[run\]/m);
  assert.match(sim.summary(),/Google Drive, synthetic package: not stored: the Drive drop is not configured \(DRIVE_DROP_URL, DRIVE_DROP_KEY\), so storage in Google Drive was not tested/);
  assert.deepEqual(sim.gh(),[],'a dispatch has no request issue to answer');
  noSecrets(ran.stdout+ran.stderr+sim.summary(),Object.values(given));
  const recorded=fs.readdirSync(seen);
  for(const name of ['age','age-keygen','git','docker','pg_dump','pg_restore','psql','tar'])
    assert.ok(recorded.some(file=>file.startsWith(`${name}-`)),`${name} ran`);
  for(const file of recorded){
    const text=fs.readFileSync(path.join(seen,file),'utf8');
    for(const value of [...Object.values(SECRETS),...Object.values(given)])assert.ok(!text.includes(value),`a secret reached ${file.replace(/-\d+\.env$/,'')}`);
  }
  assert.deepEqual(fs.readdirSync(sim.files.RUNNER_TEMP),[]);
  assert.equal(leftoverDrills(),'');
  assert.deepEqual(newVolumes(),[]);
  // A dispatch from another branch, by someone else, or re-run by someone else, is refused by the plan.
  for(const extra of [{GITHUB_REF:'refs/heads/ccr-f3d65e2c-j6t9zd'},{GITHUB_ACTOR:'someone-else'},{GITHUB_TRIGGERING_ACTOR:'a-collaborator'}]){
    const other=job({event:{repository:{default_branch:'main'}},extra:{OPERATION:'rehearsal',...extra}});
    const refused=await cli('plan',other.env);
    assert.equal(refused.status,0);
    assert.match(refused.stdout,/^Not run: (operations are started only from the default branch|only the repository owner)/);
    assert.equal(other.output(),'proceed=false\nproduction=false\n');
  }
});

test('in the owner\'s Codespace, by hand: the same production path — rehearsal and Drive proof first, then refused at the store check before any connection; evidence kept privately',async()=>{
  // As in the workflow case above, the folder moves right after the synthetic package is stored.
  const drop=appsScriptDrop({onStore:(file,folder,root)=>{if(file.name.startsWith('commercial-rehearsal-'))root.name='Commercial Pool Backups (moved)'}});
  const web=await serveDrop(drop);
  try{
    const sim=job({event:{},drop,web,hold:'AUTHORIZED'});
    const home=path.join(sim.dir,'home');
    fs.mkdirSync(home);
    // What a codespace has: GitHub's own variables, the Codespaces secrets, and the password typed into codespace.sh.
    const env={PATH:sim.env.PATH,HOME:home,LANG:'C.UTF-8',CODESPACES:'true',GITHUB_USER:OWNER,GITHUB_REPOSITORY:REPOSITORY,
      GITHUB_TOKEN:SECRETS.GH_TOKEN,RUNNER_TEMP:sim.files.RUNNER_TEMP,POOL_BACKUP_AGE_RECIPIENT:keeper,OPS_READ_TOKEN:SECRETS.OPS_READ_TOKEN,
      DRIVE_DROP_URL:web.url,DRIVE_DROP_KEY:drop.key};
    // The password is typed at the backup's own prompt, which it shows only after the rehearsal and while the hold allows.
    let asked=0;
    const outcome=await run({env,event:null,args:{operation:'production-export',confirmation:CONFIRMATION},...sim.viaWeb,
      askPasswordImpl:async()=>{asked++;return SECRETS.POOL_BACKUP_PGPASSWORD},log:quiet});
    assert.equal(asked,1);
    assert.deepEqual([outcome.result,outcome.exitCode],['REFUSED',EXIT.REFUSED],outcome.text);
    assert.deepEqual(outcome.parts.map(part=>`${part.evidence.target}:${part.result}`),['rehearsal:PASS','rehearsal:PASS','production:REFUSED']);
    const production=outcome.parts[2].evidence;
    assert.deepEqual(production.steps.map(s=>`${s.step}:${s.status}`),['request:PASS','hold:PASS','tools:PASS','store folder:FAIL']);
    assert.equal(production.source,null,'nothing was connected to');
    assert.equal(drop.subfolder('Rehearsals (synthetic)').files.length,1,'the synthetic proof came first');
    const calls=sim.gh();
    assert.equal(calls.length,2,'the hold record, read before the password is asked for and again by the export; nothing else');
    assert.ok(calls.every(call=>call.token===SECRETS.OPS_READ_TOKEN&&call.target.includes('commercial-backup-hold.json')));
    // The answer and evidence are kept in ~/w1-evidence, privately, with no secret in them.
    assert.equal(path.dirname(outcome.evidenceFile),path.join(home,'w1-evidence'));
    assert.equal(fs.statSync(outcome.evidenceFile).mode&0o777,0o600);
    const kept=fs.readFileSync(outcome.evidenceFile,'utf8');
    assert.match(kept,/^\*\*Commercial cloud operation: REFUSED\*\* · production export/);
    noSecrets(kept,[drop.key,web.url]);
    assert.deepEqual(fs.readdirSync(sim.files.RUNNER_TEMP),[]);
    assert.equal(leftoverDrills(),'');
    assert.deepEqual(newVolumes(),[]);
  }finally{await web.close()}
});
