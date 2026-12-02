// The $0 cloud path (ops/cloud): the free-allowance guard, the write-only Drive drop (client and the Apps Script itself,
// run in a separate context), the request rules of the hosted run, its plan and run phases with stand-ins for the
// backup and GitHub, and the workflow, request form, devcontainer and Codespace script as committed. No network, no
// Docker, no database: the end to end on a simulated runner is tests/cloud/cloud-operations.suite.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {CONFIRMATION,EXIT,STORE_FOLDER,cleanUpInterrupted,liveRun,runCommercialBackup} from '../ops/backup/commercial-backup.mjs';
import {FOOTER,FORM,OPERATIONS as FORM_OPERATIONS,REQUEST_TITLE} from '../ops/backup/backup-requests.mjs';
import {passKey} from '../ops/mac/setup.mjs';
import {DROP_URL,DropError,MAX_BYTES,canonical,checkDrop,dropToDrive,signRequest} from '../ops/cloud/drive-drop.mjs';
import {ESTIMATED_MINUTES,JOB_TIMEOUT_MINUTES,QuotaError,RESERVE_MINUTES,githubActionsUsage,quotaDecision} from '../ops/cloud/quota.mjs';
import {CLOUD_FOOTER,RUN_SECRETS,answer,askPassword,cloudAnswer,confirmRequest,driveStore,plan,readRequest,run} from '../ops/cloud/cloud-run.mjs';
import {appsScriptDrop,serveDrop} from './cloud/drive-drop-harness.mjs';

const repoRoot=path.resolve(import.meta.dirname,'..','..');
const app=path.resolve(import.meta.dirname,'..');
const OWNER='r88510179-collab';
const NOW=new Date('2026-11-28T15:00:00Z');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'cloud-ops-test-'));
test.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
const KEEPER='age1'+'q'.repeat(58);

// --- the free-allowance guard ----------------------------------------------------------------------------------------
const billing=(items,status=200)=>{
  const calls=[];
  const fetchImpl=async(url,init)=>{calls.push({url,authorization:init.headers.Authorization});
    return{status,ok:status>=200&&status<300,json:async()=>({usageItems:items})}};
  return{calls,fetchImpl};
};
const item=(product,gross,net)=>({date:'2026-11-03T00:00:00Z',product,sku:`${product}_linux`,quantity:1,unitType:'Minutes',pricePerUnit:0.006,
  grossAmount:gross,discountAmount:gross-net,netAmount:net,repositoryName:'x/y'});

test('quota: the month\'s Actions usage is read from the billing report with the read-only token, for this owner and month',async()=>{
  const {calls,fetchImpl}=billing([item('actions',4.5,0),item('Actions',0.5,0),item('codespaces',1.2,0),item('copilot',10,10)]);
  const usage=await githubActionsUsage({owner:OWNER,token:'read-token',now:NOW,fetchImpl});
  assert.deepEqual(usage,{includedUsd:12,grossUsd:5,netUsd:0,remainingUsd:7,codespacesNetUsd:0,month:'2026-11'});
  assert.equal(calls[0].url,`https://api.github.com/users/${OWNER}/settings/billing/usage?year=2026&month=11`);
  assert.equal(calls[0].authorization,'Bearer read-token');
});

test('quota: without a token, with a refused token, or with no report, the guard says why and nothing is guessed',async()=>{
  await assert.rejects(githubActionsUsage({owner:OWNER,token:'',now:NOW,fetchImpl:billing([]).fetchImpl}),{name:'QuotaError',message:/no billing read token/});
  await assert.rejects(githubActionsUsage({owner:'not a login!',token:'t',now:NOW,fetchImpl:billing([]).fetchImpl}),QuotaError);
  await assert.rejects(githubActionsUsage({owner:OWNER,token:'t',now:NOW,fetchImpl:billing([],403).fetchImpl}),{message:/HTTP 403.*Plan, read-only/});
  await assert.rejects(githubActionsUsage({owner:OWNER,token:'t',now:NOW,fetchImpl:billing([],404).fetchImpl}),{message:/enhanced billing platform/});
  await assert.rejects(githubActionsUsage({owner:OWNER,token:'t',now:NOW,fetchImpl:billing([],503).fetchImpl}),{message:/HTTP 503/});
  await assert.rejects(githubActionsUsage({owner:OWNER,token:'t',now:NOW,fetchImpl:async()=>{throw Object.assign(new TypeError('fetch failed'),{cause:{code:'ENOTFOUND'}})}}),
    {message:/could not be reached \(ENOTFOUND\)/});
  await assert.rejects(githubActionsUsage({owner:OWNER,token:'t',now:NOW,fetchImpl:async()=>({status:200,ok:true,json:async()=>({items:[]})})}),{message:/no usage items/});
});

test('quota: a run starts only while the allowance covers the job\'s time limit and the report\'s lag, and nothing is charged; strict is the default',()=>{
  const usage=remaining=>({includedUsd:12,grossUsd:12-remaining,netUsd:0,remainingUsd:remaining,codespacesNetUsd:0,month:'2026-11'});
  assert.equal(quotaDecision({usage:usage(5),operation:'rehearsal'}).proceed,true);
  assert.match(quotaDecision({usage:usage(5),operation:'rehearsal'}).reason,/about 833 Linux minutes; this takes about 5 \(at most 20\)/);
  // The reserve is the job's 20-minute limit plus 40 minutes the report may not show yet, for every operation.
  assert.equal(RESERVE_MINUTES,JOB_TIMEOUT_MINUTES+40);
  for(const operation of ['rehearsal','production-export']){
    assert.equal(quotaDecision({usage:usage(RESERVE_MINUTES*0.006),operation}).proceed,true,operation);
    assert.equal(quotaDecision({usage:usage(RESERVE_MINUTES*0.006-0.001),operation}).proceed,false,operation);
  }
  // A whole 20-minute job is never allowed to start without its cost, and more, left.
  assert.equal(quotaDecision({usage:usage(JOB_TIMEOUT_MINUTES*0.006),operation:'rehearsal'}).proceed,false);
  assert.match(quotaDecision({usage:usage(0),operation:'rehearsal'}).reason,/stopped before anything started: about 0 Linux minutes .*at least 60 are left/);
  assert.ok(ESTIMATED_MINUTES.rehearsal<JOB_TIMEOUT_MINUTES&&ESTIMATED_MINUTES['production-export']<JOB_TIMEOUT_MINUTES);
  assert.match(quotaDecision({usage:{...usage(5),netUsd:0.01},operation:'rehearsal'}).reason,/\$0.01 of Actions charges/);
  assert.match(quotaDecision({usage:{...usage(5),codespacesNetUsd:0.2},operation:'rehearsal'}).reason,/\$0.2 of Codespaces charges/);
  assert.equal(quotaDecision({usage:null,operation:'rehearsal',error:'x'}).proceed,false,'strict: unverified means stopped');
  const enforced=quotaDecision({usage:null,operation:'rehearsal',policy:'github-enforced',error:'no token'});
  assert.deepEqual([enforced.proceed,enforced.verified],[true,false]);
  assert.match(enforced.reason,/GitHub's own stop at the \$0 budget/);
  assert.equal(quotaDecision({usage:usage(5),operation:'deploy'}).proceed,false);
});

// --- the Drive drop: client and Apps Script together -----------------------------------------------------------------
const packageFile=(name,bytes=crypto.randomBytes(4096))=>{const dir=fs.mkdtempSync(path.join(temp,'pkg-'));const file=path.join(dir,name);fs.writeFileSync(file,bytes);return file};
const PROD='commercial-prod-20261128T150000Z-4242.tar.gz.age';
const REHEARSAL='commercial-rehearsal-final-20261128T150000Z-4242.tar.gz.age';
const loopback=()=>true;

test('drop: setup stores the folder and a new 64-hex key, shown once; GET is refused',()=>{
  const drop=appsScriptDrop();
  assert.match(drop.key,/^[0-9a-f]{64}$/);
  assert.equal(drop.properties.get('FOLDER_ID'),'1y-LRP-e0CjpAkQC6uPwrEVc3B7JjFV9u');
  assert.equal(drop.logs.length,1);
  assert.notEqual(appsScriptDrop().key,drop.key,'a new key each time');
  assert.deepEqual(JSON.parse(drop.context.doGet().text),{ok:false,error:'POST only'});
});

test('drop: a package is stored once, in the right folder, and read back byte for byte; a rehearsal goes to its subfolder',async()=>{
  const drop=appsScriptDrop();
  const file=packageFile(PROD);
  const stored=await dropToDrive({url:'https://example.invalid/',key:drop.key,file,fetchImpl:drop.fetch,allowUrl:loopback});
  const bytes=fs.readFileSync(file);
  assert.deepEqual(stored,{stored:true,name:PROD,size:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),
    id:'drive-file-1',folder:STORE_FOLDER,retried:false});
  assert.deepEqual(drop.filesIn(drop.root),[{name:PROD,size:bytes.length,id:'drive-file-1'}]);
  assert.ok(drop.bytesOf(drop.root.files[0]).equals(bytes));
  const synthetic=await dropToDrive({url:'x',key:drop.key,file:packageFile(REHEARSAL),fetchImpl:drop.fetch,allowUrl:loopback});
  assert.equal(synthetic.folder,'Rehearsals (synthetic)');
  assert.deepEqual(drop.filesIn(drop.subfolder('Rehearsals (synthetic)')).map(f=>f.name),[REHEARSAL]);
  assert.equal(drop.root.files.length,1,'nothing synthetic in the backups folder itself');
  assert.deepEqual(await checkDrop({url:'x',key:drop.key,fetchImpl:drop.fetch,allowUrl:loopback}),{folder:STORE_FOLDER});
});

test('drop: a retried put of the same bytes is answered with the stored file; different bytes under that name are refused',async()=>{
  const drop=appsScriptDrop();
  const file=packageFile(PROD);
  await dropToDrive({url:'x',key:drop.key,file,fetchImpl:drop.fetch,allowUrl:loopback});
  const again=await dropToDrive({url:'x',key:drop.key,file,fetchImpl:drop.fetch,allowUrl:loopback});
  assert.equal(again.retried,true);
  assert.equal(drop.root.files.length,1,'never stored twice');
  fs.writeFileSync(file,crypto.randomBytes(100));
  await assert.rejects(dropToDrive({url:'x',key:drop.key,file,fetchImpl:drop.fetch,allowUrl:loopback}),{name:'DropError',message:/\(exists\)/});
  assert.equal(drop.root.files[0].bytes.length,4096,'nothing overwritten');
});

test('drop: a wrong key, an old or replayed request, a changed body, a foreign name and a renamed folder are all refused',async()=>{
  const drop=appsScriptDrop();
  const other=crypto.randomBytes(32).toString('hex');
  await assert.rejects(dropToDrive({url:'x',key:other,file:packageFile(PROD),fetchImpl:drop.fetch,allowUrl:loopback}),{message:/\(signature\)/});
  await assert.rejects(checkDrop({url:'x',key:other,fetchImpl:drop.fetch,allowUrl:loopback}),{message:/\(signature\)/});
  await assert.rejects(dropToDrive({url:'x',key:drop.key,file:packageFile(PROD),now:()=>Date.now()-6*60000,fetchImpl:drop.fetch,allowUrl:loopback}),{message:/\(stale\)/});
  // A request captured on the way and sent again: same nonce.
  let captured=null;
  const capture=async(url,init)=>{captured=init.body;return drop.fetch(url,init)};
  await dropToDrive({url:'x',key:drop.key,file:packageFile('commercial-prod-20261128T150001Z-1.tar.gz.age'),fetchImpl:capture,allowUrl:loopback});
  assert.deepEqual(JSON.parse(drop.post(captured).text),{ok:false,error:'replayed'});
  // The signature covers the name, size and hash; the hash must match the bytes.
  const body=JSON.parse(captured);
  assert.equal(JSON.parse(drop.post(JSON.stringify({...body,nonce:crypto.randomBytes(16).toString('hex')})).text).error,'signature');
  const fields={op:'put',name:body.name,size:body.size,sha256:'0'.repeat(64),ts:Date.now(),nonce:crypto.randomBytes(16).toString('hex')};
  assert.equal(JSON.parse(drop.post(JSON.stringify({v:1,...fields,sig:signRequest({key:drop.key,...fields}),data:body.data})).text).error,'sha256');
  const big={...fields,sha256:body.sha256,size:body.size+1,nonce:crypto.randomBytes(16).toString('hex')};
  assert.equal(JSON.parse(drop.post(JSON.stringify({v:1,...big,sig:signRequest({key:drop.key,...big}),data:body.data})).text).error,'size');
  const foreign={...fields,name:'notes.txt',nonce:crypto.randomBytes(16).toString('hex')};
  assert.equal(JSON.parse(drop.post(JSON.stringify({v:1,...foreign,sig:signRequest({key:drop.key,...foreign})})).text).error,'name not accepted');
  assert.equal(JSON.parse(drop.post(JSON.stringify({v:1,op:'delete',ts:Date.now(),nonce:'a'.repeat(32),sig:'x'})).text).error,'unknown operation');
  assert.equal(JSON.parse(drop.post('not json').text).error,'not JSON');
  await assert.rejects(dropToDrive({url:'x',key:drop.key,file:packageFile('evidence.json'),fetchImpl:drop.fetch,allowUrl:loopback}),{message:/only a Commercial backup package/});
  drop.root.name='Something else';
  await assert.rejects(checkDrop({url:'x',key:drop.key,fetchImpl:drop.fetch,allowUrl:loopback}),{message:/\(folder unavailable\)/});
  await assert.rejects(dropToDrive({url:'x',key:drop.key,file:packageFile(PROD),fetchImpl:drop.fetch,allowUrl:loopback}),{message:/\(folder unavailable\)/});
});

test('drop: a request without the key never takes the script lock, and an oversized body is refused unread',async()=>{
  const drop=appsScriptDrop();
  const fields={op:'check',ts:Date.now(),nonce:crypto.randomBytes(16).toString('hex')};
  const unsigned=JSON.stringify({v:1,...fields,sig:'0'.repeat(64)});
  drop.state.busy=true;
  assert.equal(JSON.parse(drop.post(unsigned).text).error,'signature','refused before the lock, even while it is held');
  assert.equal(drop.state.locks,0);
  const signed=JSON.stringify({v:1,...fields,sig:signRequest({key:drop.key,...fields})});
  assert.equal(JSON.parse(drop.post(signed).text).error,'busy','only a signed request waits for the lock');
  assert.equal(drop.state.locks,1);
  drop.state.busy=false;
  assert.equal(JSON.parse(drop.post('x'.repeat(drop.context.MAX_BODY+1)).text).error,'too large');
  assert.equal(drop.state.locks,1);
  // The drop and its client agree on the largest package.
  assert.equal(drop.context.MAX_BYTES,MAX_BYTES);
  assert.ok(drop.context.MAX_BODY>=Math.ceil(MAX_BYTES/3)*4);
  await assert.rejects(dropToDrive({url:'x',key:drop.key,file:packageFile(PROD,Buffer.alloc(0)),fetchImpl:drop.fetch,allowUrl:loopback}),
    {message:/the package is 0 bytes; the drop accepts 1 byte to 30 MB/});
});

test('drop: items in the trash are ignored, and a retry finds a file Drive does not list yet instead of storing it twice',async()=>{
  // Drive's search lags behind a new file: the drop remembers what it stored.
  const lagging=appsScriptDrop({listsNewFiles:false});
  const file=packageFile(PROD);
  await dropToDrive({url:'x',key:lagging.key,file,fetchImpl:lagging.fetch,allowUrl:loopback});
  const retried=await dropToDrive({url:'x',key:lagging.key,file,fetchImpl:lagging.fetch,allowUrl:loopback});
  assert.equal(retried.retried,true);
  assert.equal(lagging.root.files.length,1,'stored once');
  // A trashed copy of the same name is not "already stored": the file is stored again.
  lagging.root.files[0].trashed=true;
  const again=await dropToDrive({url:'x',key:lagging.key,file,fetchImpl:lagging.fetch,allowUrl:loopback});
  assert.equal(again.retried,false);
  assert.deepEqual(lagging.filesIn(lagging.root).map(f=>f.name),[PROD]);
  // A trashed "Rehearsals (synthetic)" is not used: a new one is made, so the synthetic proof is real.
  const drop=appsScriptDrop();
  await dropToDrive({url:'x',key:drop.key,file:packageFile(REHEARSAL),fetchImpl:drop.fetch,allowUrl:loopback});
  drop.subfolder('Rehearsals (synthetic)').trashed=true;
  const second=packageFile('commercial-rehearsal-final-20261128T160000Z-1.tar.gz.age');
  assert.equal((await dropToDrive({url:'x',key:drop.key,file:second,fetchImpl:drop.fetch,allowUrl:loopback})).folder,'Rehearsals (synthetic)');
  const live=drop.root.folders.filter(folder=>!folder.trashed);
  assert.equal(live.length,1);
  assert.deepEqual(live[0].files.map(f=>f.name),['commercial-rehearsal-final-20261128T160000Z-1.tar.gz.age']);
});

test('drop client: only an Apps Script web app address and a 64-hex key are used; busy is retried, a refusal is not',async()=>{
  assert.ok(DROP_URL.test('https://script.google.com/macros/s/AKfycbx_abcdefghijklmnopqrstuvwxyz0123456789/exec'));
  for(const url of ['http://script.google.com/macros/s/AKfycbx_abcdefghijklmnopqrstuvwxyz/exec','https://script.google.com.evil.example/macros/s/AKfycbx_abcdefghijklmnopqrst/exec',
    'https://example.com/exec',''])assert.ok(!DROP_URL.test(url),url);
  const key=crypto.randomBytes(32).toString('hex');
  await assert.rejects(dropToDrive({url:'https://example.com/exec',key,file:packageFile(PROD)}),{message:/not an Apps Script web app address/});
  await assert.rejects(checkDrop({url:'https://script.google.com/macros/s/AKfycbx_abcdefghijklmnopqrstuvwxyz/exec',key:'short'}),{message:/key is missing or malformed/});
  const drop=appsScriptDrop();
  let calls=0;
  const flaky=async(url,init)=>{if(++calls<3)return{status:200,ok:true,text:async()=>'{"ok":false,"error":"busy"}'};return drop.fetch(url,init)};
  assert.equal((await dropToDrive({url:'x',key:drop.key,file:packageFile(PROD),fetchImpl:flaky,allowUrl:loopback})).stored,true);
  assert.equal(calls,3);
  calls=0;
  const refusing=async()=>{calls++;return{status:200,ok:true,text:async()=>'{"ok":false,"error":"signature"}'}};
  await assert.rejects(dropToDrive({url:'x',key:drop.key,file:packageFile(PROD),fetchImpl:refusing,allowUrl:loopback}),DropError);
  assert.equal(calls,1);
  const lying=async(url,init)=>{const answer=JSON.parse(await (await drop.fetch(url,init)).text());return{status:200,ok:true,text:async()=>JSON.stringify({...answer,sha256:'f'.repeat(64)})}};
  await assert.rejects(dropToDrive({url:'x',key:drop.key,file:packageFile('commercial-prod-20261128T150002Z-2.tar.gz.age'),fetchImpl:lying,allowUrl:loopback}),
    {message:/does not read back identically/});
  assert.equal(canonical({op:'check',ts:1,nonce:'n'}),'v1\ncheck\n\n\n\n1\nn');
});

test('drop: through a loopback web app that answers with a redirect, as a deployed Apps Script does',async()=>{
  const drop=appsScriptDrop();
  const web=await serveDrop(drop);
  try{
    const file=packageFile(PROD,crypto.randomBytes(300000));
    const stored=await dropToDrive({url:web.url,key:drop.key,file,allowUrl:web.allowUrl});
    assert.equal(stored.size,300000);
    assert.deepEqual(await checkDrop({url:web.url,key:drop.key,allowUrl:web.allowUrl}),{folder:STORE_FOLDER});
  }finally{await web.close()}
});

// --- requests -------------------------------------------------------------------------------------------------------
const form=(operation,confirmation='')=>`### ${FORM.operation}\n\n${operation}\n\n### ${FORM.confirmation}\n\n${confirmation||'_No response_'}\n`;
const issueEvent=({number=7,login=OWNER,association='OWNER',title='Commercial backup request (cloud)',body=form('Rehearsal (synthetic data, no production)'),
  created=new Date(NOW.getTime()-60000).toISOString(),action='opened'}={})=>({action,issue:{number,title,body,user:{login},author_association:association,created_at:created}});
const PRODUCTION_FORM=form('Production export (Commercial)',CONFIRMATION);
const actionsEnv=(extra={})=>({GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:`${OWNER}/commercial-v1-audit-sandbox`,GITHUB_REPOSITORY_OWNER:OWNER,GITHUB_ACTOR:OWNER,
  GITHUB_TRIGGERING_ACTOR:OWNER,GITHUB_RUN_ATTEMPT:'1',GITHUB_REF:'refs/heads/main',GITHUB_RUN_ID:'99',GITHUB_SERVER_URL:'https://github.com',...extra});
// GitHub's issues, as the run sees them: the request is read again (open until it is answered), commented, closed.
const fakeGh=(event=null,{state='open',body=null,unreadable=false}={})=>{
  const log=[],reads=[];
  let issue=event?.issue?{...event.issue,...(body?{body}:{}),state}:null;
  return{log,reads,get issue(){return issue},
    getIssue:async number=>{reads.push(number);if(unreadable||!issue||issue.number!==number)throw new Error('HTTP 404');return issue},
    comment:async(number,text)=>{log.push({comment:number,body:text})},
    close:async(number,reason)=>{log.push({close:number,reason});if(issue)issue={...issue,state:'closed'}}};
};

test('requests: an issue the owner opened with the form, in the last 24 hours, is the only issue that runs',()=>{
  const env=actionsEnv({GITHUB_EVENT_NAME:'issues'});
  assert.deepEqual(readRequest({env,event:issueEvent(),now:NOW}),{operation:'rehearsal',confirmation:null,request:7});
  assert.deepEqual(readRequest({env,event:issueEvent({body:PRODUCTION_FORM}),now:NOW}),{operation:'production-export',confirmation:CONFIRMATION,request:7});
  assert.match(readRequest({env,event:issueEvent({body:form('Production export (Commercial)')}),now:NOW}).refuse,/needs the confirmation/);
  assert.match(readRequest({env,event:issueEvent({login:'someone-else',association:'CONTRIBUTOR'}),now:NOW}).refuse,/only the repository owner/);
  assert.match(readRequest({env,event:issueEvent({created:'2026-11-26T00:00:00Z'}),now:NOW}).refuse,/within 24 hours/);
  assert.match(readRequest({env,event:issueEvent({body:form('Drop the database')}),now:NOW}).refuse,/none of the form's operations/);
  assert.deepEqual(readRequest({env,event:issueEvent({title:'A bug'}),now:NOW}),{skip:'not a backup request'});
  assert.deepEqual(readRequest({env,event:issueEvent({action:'edited'}),now:NOW}),{skip:'not a newly opened issue'});
});

test('requests: a dispatch runs only for the owner, on the default branch; by hand a rehearsal (production only in a Codespace); other events nothing',()=>{
  const dispatch=extra=>actionsEnv({GITHUB_EVENT_NAME:'workflow_dispatch',...extra});
  const event={repository:{default_branch:'main'}};
  assert.deepEqual(readRequest({env:dispatch({OPERATION:'rehearsal'}),event}),{operation:'rehearsal',confirmation:null,request:null});
  assert.deepEqual(readRequest({env:dispatch({OPERATION:'production-export',CONFIRMATION}),event}),{operation:'production-export',confirmation:CONFIRMATION,request:null});
  assert.match(readRequest({env:dispatch({OPERATION:'production-export',CONFIRMATION:'yes'}),event}).refuse,/needs the confirmation/);
  assert.match(readRequest({env:dispatch({GITHUB_ACTOR:'someone-else',GITHUB_TRIGGERING_ACTOR:'someone-else'}),event}).refuse,/only the repository owner/);
  assert.match(readRequest({env:dispatch({GITHUB_REF:'refs/heads/ccr-f3d65e2c-j6t9zd'}),event}).refuse,/only from the default branch/);
  assert.match(readRequest({env:dispatch({OPERATION:'restore-production'}),event}).refuse,/unknown operation/);
  assert.match(readRequest({env:actionsEnv({GITHUB_EVENT_NAME:'push'}),event:{}}).skip,/not handled/);
  assert.deepEqual(readRequest({env:{},event:null,args:{}}),{operation:'rehearsal',confirmation:null,request:null});
  assert.match(readRequest({env:{},event:null,args:{operation:'production-export'}}).refuse,/by hand a production export runs only in your Codespace/);
});

test('requests: a re-run must be started by the owner and never repeats a production export',()=>{
  const event={repository:{default_branch:'main'}};
  // GitHub keeps the first run's actor on a re-run; the one who clicked "Re-run" is the triggering actor.
  for(const env of [actionsEnv({GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_TRIGGERING_ACTOR:'a-collaborator'}),
    actionsEnv({GITHUB_EVENT_NAME:'issues',GITHUB_TRIGGERING_ACTOR:'a-collaborator'})])
    assert.match(readRequest({env,event:env.GITHUB_EVENT_NAME==='issues'?issueEvent():event,now:NOW}).refuse,/only the repository owner can start or re-run/);
  const second=actionsEnv({GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_RUN_ATTEMPT:'2',OPERATION:'production-export',CONFIRMATION});
  assert.match(readRequest({env:second,event}).refuse,/a re-run never repeats a production export/);
  const issueRerun=actionsEnv({GITHUB_EVENT_NAME:'issues',GITHUB_RUN_ATTEMPT:'2'});
  assert.match(readRequest({env:issueRerun,event:issueEvent({body:PRODUCTION_FORM}),now:NOW}).refuse,/a re-run never repeats a production export/);
  // A rehearsal may be run again (it reads and stores nothing of production).
  assert.equal(readRequest({env:{...second,OPERATION:'rehearsal'},event}).operation,'rehearsal');
});

test('requests: an issue is read again before it runs: it must still be open, readable and unchanged',async()=>{
  const env=actionsEnv({GITHUB_EVENT_NAME:'issues'});
  const event=issueEvent({body:PRODUCTION_FORM});
  const request=readRequest({env,event,now:NOW});
  assert.deepEqual(await confirmRequest({request,env,gh:fakeGh(event),now:NOW}),request);
  assert.match((await confirmRequest({request,env,gh:fakeGh(event,{state:'closed'}),now:NOW})).refuse,/no longer open \(a request runs once\)/);
  assert.match((await confirmRequest({request,env,gh:fakeGh(event,{unreadable:true}),now:NOW})).refuse,/could not be read again/);
  assert.match((await confirmRequest({request,env,gh:null,now:NOW})).refuse,/could not be read again/);
  assert.match((await confirmRequest({request,env,gh:fakeGh(event,{body:form('Rehearsal (synthetic data, no production)')}),now:NOW})).refuse,/changed after it was opened/);
  assert.match((await confirmRequest({request,env,gh:fakeGh(event,{body:form('Production export (Commercial)','')}),now:NOW})).refuse,/needs the confirmation/);
  // A dispatch has nothing to read again.
  const dispatch={operation:'rehearsal',confirmation:null,request:null};
  assert.equal(await confirmRequest({request:dispatch,env,gh:null,now:NOW}),dispatch);
});

test('requests: by hand, a production export runs only in the repository owner\'s own Codespace, with the confirmation typed',()=>{
  const codespace=extra=>({CODESPACES:'true',GITHUB_USER:OWNER,GITHUB_REPOSITORY:`${OWNER}/commercial-v1-audit-sandbox`,...extra});
  const asked={operation:'production-export',confirmation:CONFIRMATION};
  assert.deepEqual(readRequest({env:codespace(),event:null,args:asked}),{operation:'production-export',confirmation:CONFIRMATION,request:null});
  assert.match(readRequest({env:codespace({GITHUB_USER:'someone-else'}),event:null,args:asked}).refuse,/only the repository owner's own Codespace/);
  assert.match(readRequest({env:codespace({GITHUB_REPOSITORY:''}),event:null,args:asked}).refuse,/only the repository owner's own Codespace/);
  assert.match(readRequest({env:codespace(),event:null,args:{operation:'production-export',confirmation:'yes'}}).refuse,/needs the confirmation/);
  assert.match(readRequest({env:codespace({CODESPACES:'false'}),event:null,args:asked}).refuse,/runs only in your Codespace/);
  assert.match(readRequest({env:codespace(),event:null,args:{operation:'restore-production'}}).refuse,/unknown operation/);
  assert.deepEqual(readRequest({env:codespace(),event:null,args:{}}),{operation:'rehearsal',confirmation:null,request:null});
});

// --- plan -------------------------------------------------------------------------------------------------------------
const files=()=>{const dir=fs.mkdtempSync(path.join(temp,'gh-'));return{GITHUB_OUTPUT:path.join(dir,'output'),GITHUB_STEP_SUMMARY:path.join(dir,'summary'),dir}};
const read=file=>fs.existsSync(file)?fs.readFileSync(file,'utf8'):'';
const HOLD={schema:'smokke/commercial-backup-hold/v1',scope:'commercial-production-export',state:'HOLD',since:'2026-11-27T00:00:00Z'};
const AUTHORIZED={schema:HOLD.schema,scope:HOLD.scope,state:'AUTHORIZED',authorization:{by:OWNER,at:'2026-11-28T00:00:00Z',expires_at:'2026-12-05T00:00:00Z'}};

test('plan: a rehearsal request with the allowance verified starts, says so in the request, and sets the outputs',async()=>{
  const out=files(),event=issueEvent(),gh=fakeGh(event),{calls,fetchImpl}=billing([item('actions',2,0)]);
  const env=actionsEnv({GITHUB_EVENT_NAME:'issues',OPS_READ_TOKEN:'read-token',...out});
  const result=await plan({env,event,now:NOW,fetchImpl,gh,readHold:async()=>{throw new Error('not read for a rehearsal')}});
  assert.deepEqual([result.proceed,result.production],[true,false]);
  assert.equal(read(out.GITHUB_OUTPUT),'proceed=true\nproduction=false\n');
  assert.equal(calls.length,1);
  assert.deepEqual(gh.reads,[7],'the request was read again');
  assert.equal(gh.log.length,1,'a "started" comment, the issue stays open');
  assert.match(gh.log[0].body,/^Started: rehearsal on synthetic data at 2026-11-28T15:00:00.000Z\. The result will follow here\.\n\nFree allowance: free allowance left in 2026-11: about 1666 Linux minutes/);
  assert.match(gh.log[0].body,/\[Run\]\(https:\/\/github\.com\/r88510179-collab\/commercial-v1-audit-sandbox\/actions\/runs\/99\)/);
  assert.ok(gh.log[0].body.endsWith(CLOUD_FOOTER));
  assert.ok(!gh.log[0].body.includes(FOOTER.trim()),'not the Mac\'s footer');
  assert.match(read(out.GITHUB_STEP_SUMMARY),/Starting the rehearsal/);
});

test('plan: a production request is answered at once while the hold says HOLD: no allowance check, nothing installed',async()=>{
  const out=files(),{calls,fetchImpl}=billing([item('actions',2,0)]);
  const env=actionsEnv({GITHUB_EVENT_NAME:'issues',OPS_READ_TOKEN:'read-token',...out});
  const event=issueEvent({body:PRODUCTION_FORM}),gh=fakeGh(event);
  const result=await plan({env,event,now:NOW,fetchImpl,gh,readHold:async()=>HOLD});
  assert.equal(result.proceed,false);
  assert.equal(read(out.GITHUB_OUTPUT),'proceed=false\nproduction=false\n');
  assert.equal(calls.length,0);
  assert.match(gh.log[0].body,/^\*\*Not run\.\*\* the production export is on hold: on hold since 2026-11-27\. Nothing was installed, read or stored/);
  assert.deepEqual(gh.log[1],{close:7,reason:'not_planned'});
  // An unreadable hold record is a hold.
  const gh2=fakeGh(event);
  assert.equal((await plan({env:{...env,...files()},event,now:NOW,fetchImpl,gh:gh2,readHold:async()=>{throw new Error('HTTP 404')}})).proceed,false);
  assert.match(gh2.log[0].body,/the hold record cannot be read \(HTTP 404\), so the hold stands/);
  // Authorized: the allowance decides, and the production output is set.
  const out3=files();
  const authorized=await plan({env:{...env,...out3},event,now:NOW,fetchImpl,gh:fakeGh(event),readHold:async()=>AUTHORIZED});
  assert.deepEqual([authorized.proceed,authorized.production],[true,true]);
  assert.equal(read(out3.GITHUB_OUTPUT),'proceed=true\nproduction=true\n');
  // The same request again (a re-run, or after it was answered): closed, so refused before anything else.
  const answered=fakeGh(event,{state:'closed'});
  assert.equal((await plan({env:{...env,...files()},event,now:NOW,fetchImpl,gh:answered,readHold:async()=>AUTHORIZED})).proceed,false);
  assert.match(answered.log[0].body,/the request is no longer open/);
});

test('plan: an exhausted or unverifiable allowance stops before anything starts, and the request is answered',async()=>{
  const out=files(),event=issueEvent(),gh=fakeGh(event);
  const env=actionsEnv({GITHUB_EVENT_NAME:'issues',OPS_READ_TOKEN:'read-token',...out});
  const exhausted=await plan({env,event,now:NOW,fetchImpl:billing([item('actions',11.95,0)]).fetchImpl,gh});
  assert.equal(exhausted.proceed,false);
  assert.match(gh.log[0].body,/stopped before anything started: about 8 Linux minutes of free allowance are left in 2026-11; a run starts only while at least 60 are left/);
  assert.deepEqual(gh.log[1],{close:7,reason:'not_planned'});
  const gh2=fakeGh(event);
  const unverified=await plan({env:{...env,OPS_READ_TOKEN:'',...files()},event,now:NOW,fetchImpl:billing([]).fetchImpl,gh:gh2});
  assert.equal(unverified.proceed,false);
  assert.match(gh2.log[0].body,/could not be verified \(no billing read token is configured/);
  // The owner's choice: GitHub's own $0 stop instead of the report.
  const enforced=await plan({env:{...env,OPS_READ_TOKEN:'',QUOTA_POLICY:'github-enforced',...files()},event,now:NOW,fetchImpl:billing([]).fetchImpl,gh:fakeGh(event)});
  assert.equal(enforced.proceed,true);
  // Refused requests and other issues: answered or ignored, never run.
  const stranger=issueEvent({login:'someone-else',association:'NONE'}),gh3=fakeGh(stranger);
  assert.equal((await plan({env:{...env,...files()},event:stranger,now:NOW,gh:gh3})).proceed,false);
  assert.match(gh3.log[0].body,/only the repository owner/);
  const unrelated=issueEvent({title:'Unrelated'}),gh4=fakeGh(unrelated);
  assert.equal((await plan({env:{...env,...files()},event:unrelated,now:NOW,gh:gh4})).proceed,false);
  assert.deepEqual([gh4.log,gh4.reads],[[],[]],'an unrelated issue is neither read nor answered');
});

// --- run (with stand-ins for the backup and the drop) ------------------------------------------------------------------
const SECRETS={POOL_BACKUP_PGPASSWORD:'Pw-'+crypto.randomBytes(12).toString('hex'),DRIVE_DROP_URL:'https://script.google.com/macros/s/AKfycbx_abcdefghijklmnopqrstuvwxyz/exec',
  DRIVE_DROP_KEY:crypto.randomBytes(32).toString('hex'),OPS_READ_TOKEN:'github_pat_'+crypto.randomBytes(10).toString('hex'),GH_TOKEN:'ghs_'+crypto.randomBytes(10).toString('hex')};
const outcomeOf=(target,result,extra={})=>({result,exitCode:EXIT[result],evidenceFile:`/tmp/cloud-ops-x/evidence/${target}.evidence.json`,evidence:{target,result,
  ...(target==='rehearsal'?{rehearsal:{shape:extra.shape??'today'}}:{}),steps:extra.steps??[{step:'request',status:'PASS',detail:'ok'}],
  package:extra.package??null,cleanup:{drill_key_destroyed:true,working_copies_removed:true,drill_server_removed:true},...(result==='PASS'?{}:{error:extra.error??`${result} reason`})}});
function fakeBackup({rehearsal='PASS',production='PASS',finalPackage=true,productionOutcome=null}={}){
  const calls=[];
  const runImpl=async options=>{
    const env=options.env;
    const seen={target:options.target,shape:options.rehearsal?.shape??null,storeDir:options.storeDir,hasStore:Boolean(options.store),
      confirmation:options.confirmation??null,secretsInEnv:Object.keys(SECRETS).filter(name=>name in env),workRoot:options.workRoot};
    if(env.PGPASSFILE){
      const stat=fs.statSync(env.PGPASSFILE);
      seen.passFile={file:env.PGPASSFILE,mode:stat.mode&0o777,line:fs.readFileSync(env.PGPASSFILE,'utf8')};
    }
    if(options.store)seen.check=await options.store.check();
    calls.push(seen);
    if(options.target==='rehearsal'){
      const shape=options.rehearsal.shape;
      if(shape==='final'&&finalPackage)fs.writeFileSync(path.join(options.storeDir,`commercial-rehearsal-final-20261128T150000Z-${process.pid}.tar.gz.age`),crypto.randomBytes(512));
      return outcomeOf('rehearsal',typeof rehearsal==='function'?rehearsal(shape):rehearsal,{shape});
    }
    if(productionOutcome)return productionOutcome;
    if(production==='PASS'){
      const file=path.join(options.workRoot,'commercial-prod-20261128T150500Z-1.tar.gz.age');
      fs.writeFileSync(file,crypto.randomBytes(2048));
      seen.stored=await options.store.put({file});
    }
    return outcomeOf('production',production);
  };
  return{calls,runImpl};
}
const fakeDrop=({fail=false}={})=>{
  const puts=[],checks=[];
  return{puts,checks,
    checkImpl:async({url,key})=>{checks.push({url,key});return{folder:STORE_FOLDER}},
    dropImpl:async({url,key,file})=>{
      puts.push({url,key,name:path.basename(file)});
      if(fail)throw new DropError('the Drive drop did not store the package (busy)');
      const bytes=fs.readFileSync(file);
      return{stored:true,name:path.basename(file),size:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),id:'drive-file-9',
        folder:path.basename(file).startsWith('commercial-rehearsal-')?'Rehearsals (synthetic)':STORE_FOLDER,retried:false};
    }};
};
const runEnv=(extra={})=>{const out=files();return{...actionsEnv({GITHUB_EVENT_NAME:'issues',RUNNER_TEMP:out.dir,POOL_BACKUP_AGE_RECIPIENT:KEEPER,...SECRETS,...out}),...extra}};
const noSecretIn=text=>{for(const [name,value] of Object.entries(SECRETS))assert.ok(!text.includes(value),`${name} must not appear`)};

test('run: a rehearsal runs both shapes, proves Drive with the synthetic package, answers once and leaves nothing behind',async()=>{
  const env=runEnv(),event=issueEvent(),gh=fakeGh(event),backup=fakeBackup(),drop=fakeDrop();
  const result=await run({env,event,now:()=>NOW,gh,runImpl:backup.runImpl,dropImpl:drop.dropImpl,checkImpl:drop.checkImpl,log:()=>{}});
  assert.deepEqual([result.result,result.exitCode],['PASS',0]);
  assert.deepEqual(backup.calls.map(c=>`${c.target}:${c.shape}`),['rehearsal:today','rehearsal:final']);
  for(const call of backup.calls){
    assert.deepEqual(call.secretsInEnv,[],'no secret reaches the backup\'s tools');
    assert.equal(call.check,`the Drive drop answers for "${STORE_FOLDER}"`,'the store is checked, not written, by a rehearsal');
    assert.equal(call.passFile,undefined);
  }
  assert.deepEqual(drop.puts.map(p=>p.name),[`commercial-rehearsal-final-20261128T150000Z-${process.pid}.tar.gz.age`]);
  assert.equal(gh.log.length,2);
  assert.match(gh.log[0].body,/^\*\*Commercial cloud operation: PASS\*\* · rehearsal on synthetic data · request #7 · \[run\]/);
  assert.match(gh.log[0].body,/Google Drive, synthetic package: stored and read back identically \(commercial-rehearsal-final-.*, 512 bytes, in "Rehearsals \(synthetic\)"\)/);
  assert.ok(gh.log[0].body.endsWith(CLOUD_FOOTER));
  assert.doesNotMatch(gh.log[0].body,/on the Mac|\/tmp\//,'no Mac wording and no local path');
  assert.deepEqual(gh.log[1],{close:7,reason:'completed'});
  assert.equal(gh.issue.state,'closed');
  const summary=read(env.GITHUB_STEP_SUMMARY);
  assert.match(summary,/<details><summary>Evidence: rehearsal \(final\), PASS<\/summary>/);
  assert.match(read(env.GITHUB_OUTPUT),/^answered=true$/m);
  noSecretIn(gh.log[0].body+summary);
  assert.deepEqual(fs.readdirSync(env.RUNNER_TEMP).filter(name=>name.startsWith('cloud-ops-')),[],'the run\'s folder is gone');
  // The same request once more (a re-run): it is closed now, so nothing runs.
  const backup2=fakeBackup();
  const again=await run({env:runEnv(),event,now:()=>NOW,gh,runImpl:backup2.runImpl,...fakeDrop(),log:()=>{}});
  assert.equal(again.result,'REFUSED');
  assert.equal(backup2.calls.length,0);
});

test('run: without the Drive drop a rehearsal still runs and says Drive was not tested; a production export is refused first',async()=>{
  const env=runEnv({DRIVE_DROP_URL:'',DRIVE_DROP_KEY:''}),backup=fakeBackup(),event=issueEvent();
  const rehearsal=await run({env,event,now:()=>NOW,gh:fakeGh(event),runImpl:backup.runImpl,log:()=>{}});
  assert.equal(rehearsal.result,'PASS');
  assert.ok(backup.calls.every(call=>!call.hasStore));
  assert.match(rehearsal.text,/storage in Google Drive was not tested/);
  const backup2=fakeBackup(),production=issueEvent({body:PRODUCTION_FORM}),gh=fakeGh(production);
  const refused=await run({env,event:production,now:()=>NOW,gh,runImpl:backup2.runImpl,log:()=>{}});
  assert.deepEqual([refused.result,refused.exitCode],['REFUSED',EXIT.REFUSED]);
  assert.equal(backup2.calls.length,0,'not even the rehearsal ran');
  assert.match(gh.log[0].body,/the Drive drop, which is not configured/);
  assert.deepEqual(gh.log[1],{close:7,reason:'not_planned'});
  const missing=await run({env:runEnv({POOL_BACKUP_PGPASSWORD:''}),event:production,now:()=>NOW,gh:fakeGh(production),runImpl:fakeBackup().runImpl,log:()=>{}});
  assert.match(missing.text,/POOL_BACKUP_PGPASSWORD\) is not configured/);
  const noKeeper=await run({env:runEnv({POOL_BACKUP_AGE_RECIPIENT:''}),event,now:()=>NOW,gh:fakeGh(event),runImpl:fakeBackup().runImpl,log:()=>{}});
  assert.match(noKeeper.text,/POOL_BACKUP_AGE_RECIPIENT\) is not configured/);
});

test('run: a production export follows a passing rehearsal and the synthetic Drive proof, with the password in a private file destroyed afterwards',async()=>{
  const env=runEnv(),backup=fakeBackup(),drop=fakeDrop();
  const event=issueEvent({body:PRODUCTION_FORM}),gh=fakeGh(event);
  const result=await run({env,event,now:()=>NOW,gh,runImpl:backup.runImpl,dropImpl:drop.dropImpl,checkImpl:drop.checkImpl,readHold:async()=>AUTHORIZED,log:()=>{}});
  assert.deepEqual([result.result,result.exitCode],['PASS',0]);
  assert.deepEqual(backup.calls.map(c=>`${c.target}:${c.shape}`),['rehearsal:today','rehearsal:final','production:null']);
  const production=backup.calls[2];
  assert.deepEqual(production.secretsInEnv,[]);
  assert.equal(production.confirmation,CONFIRMATION);
  assert.equal(production.storeDir,null,'production stores only through the drop');
  assert.equal(production.passFile.mode,0o600);
  assert.equal(production.passFile.line,`${passKey}${SECRETS.POOL_BACKUP_PGPASSWORD}\n`);
  assert.equal(fs.existsSync(production.passFile.file),false,'the password file is destroyed');
  assert.deepEqual(production.stored,{name:'commercial-prod-20261128T150500Z-1.tar.gz.age',bytes:2048,sha256:production.stored.sha256,read_back:true,
    via:'Google Drive, through the drop',drive_file_id:'drive-file-9',notes:[]});
  assert.deepEqual(drop.puts.map(p=>p.name),[`commercial-rehearsal-final-20261128T150000Z-${process.pid}.tar.gz.age`,'commercial-prod-20261128T150500Z-1.tar.gz.age']);
  assert.ok(drop.puts.every(p=>p.key===SECRETS.DRIVE_DROP_KEY&&p.url===SECRETS.DRIVE_DROP_URL));
  assert.match(gh.log[0].body,/^\*\*Commercial cloud operation: PASS\*\* · production export · request #7/);
  noSecretIn(gh.log[0].body+read(env.GITHUB_STEP_SUMMARY));
  // A re-run of this job never exports again.
  const backup2=fakeBackup();
  const rerun=await run({env:runEnv({GITHUB_RUN_ATTEMPT:'2'}),event,now:()=>NOW,gh:fakeGh(event),runImpl:backup2.runImpl,...fakeDrop(),readHold:async()=>AUTHORIZED,log:()=>{}});
  assert.deepEqual([rerun.result,backup2.calls.length],['REFUSED',0]);
  assert.match(rerun.text,/a re-run never repeats a production export/);
});

test('run: the hold refusing the export is an answer (exit 0); a failed rehearsal or synthetic drop stops before production',async()=>{
  const event=issueEvent({body:PRODUCTION_FORM});
  const held=await run({env:runEnv(),event,now:()=>NOW,gh:fakeGh(event),runImpl:fakeBackup({production:'HOLD'}).runImpl,...fakeDrop(),log:()=>{}});
  assert.deepEqual([held.result,held.exitCode],['HOLD',0]);
  assert.match(held.text,/The production export is on hold until you authorize it/);
  const failing=fakeBackup({rehearsal:shape=>shape==='final'?'FAIL':'PASS'}),gh=fakeGh(event);
  const failed=await run({env:runEnv(),event,now:()=>NOW,gh,runImpl:failing.runImpl,...fakeDrop(),log:()=>{}});
  assert.deepEqual([failed.result,failed.exitCode],['FAIL',EXIT.FAIL]);
  assert.deepEqual(failing.calls.map(c=>c.target),['rehearsal','rehearsal'],'production never ran');
  assert.match(gh.log[0].body,/the synthetic rehearsal did not pass, so nothing else ran/);
  assert.deepEqual(gh.log[1],{close:7,reason:'completed'});
  const dropFails=fakeBackup();
  const notStored=await run({env:runEnv(),event,now:()=>NOW,gh:fakeGh(event),runImpl:dropFails.runImpl,...fakeDrop({fail:true}),log:()=>{}});
  assert.equal(notStored.result,'FAIL');
  assert.deepEqual(dropFails.calls.map(c=>c.target),['rehearsal','rehearsal']);
  assert.match(notStored.text,/did not store the synthetic package, so production was not read/);
  // A store that fails after the drill passed says what may be in Drive.
  const storeFailed=fakeBackup({productionOutcome:outcomeOf('production','FAIL',{error:'the Drive drop did not store the package (unreachable (ECONNRESET))',
    package:{name:'commercial-prod-20261128T150500Z-1.tar.gz.age'},steps:[{step:'restore drill',status:'PASS',detail:'ok'},{step:'store',status:'FAIL',detail:'x'}]})});
  const ambiguous=await run({env:runEnv(),event,now:()=>NOW,gh:fakeGh(event),runImpl:storeFailed.runImpl,...fakeDrop(),readHold:async()=>AUTHORIZED,log:()=>{}});
  assert.equal(ambiguous.result,'FAIL');
  assert.match(ambiguous.text,/If a file named commercial-prod-20261128T150500Z-1\.tar\.gz\.age is in "Commercial Pool Backups", this run wrote it/);
  // Anything unexpected still answers the request once, as a failure, and cleans up.
  const env=runEnv(),plain=issueEvent(),gh2=fakeGh(plain);
  const crashed=await run({env,event:plain,now:()=>NOW,gh:gh2,runImpl:async()=>{throw new Error('boom')},log:()=>{}});
  assert.equal(crashed.result,'FAIL');
  assert.match(gh2.log[0].body,/the run stopped unexpectedly \(boom\)/);
  assert.equal(gh2.log.filter(entry=>entry.comment).length,1);
  assert.deepEqual(fs.readdirSync(env.RUNNER_TEMP).filter(name=>name.startsWith('cloud-ops-')),[]);
});

test('run: in the owner\'s Codespace a production export is the same run (rehearsal first), and the answer and evidence are kept privately',async()=>{
  const home=fs.mkdtempSync(path.join(temp,'home-'));
  const env={HOME:home,PATH:process.env.PATH,CODESPACES:'true',GITHUB_USER:OWNER,GITHUB_REPOSITORY:`${OWNER}/commercial-v1-audit-sandbox`,
    RUNNER_TEMP:home,POOL_BACKUP_AGE_RECIPIENT:KEEPER,...SECRETS};
  const backup=fakeBackup(),drop=fakeDrop();
  const result=await run({env,event:null,args:{operation:'production-export',confirmation:CONFIRMATION},now:()=>NOW,gh:null,
    runImpl:backup.runImpl,dropImpl:drop.dropImpl,checkImpl:drop.checkImpl,readHold:async()=>AUTHORIZED,log:()=>{}});
  assert.deepEqual([result.result,result.exitCode],['PASS',0]);
  assert.deepEqual(backup.calls.map(c=>`${c.target}:${c.shape}`),['rehearsal:today','rehearsal:final','production:null']);
  assert.ok(backup.calls.every(call=>call.secretsInEnv.length===0));
  assert.equal(fs.existsSync(backup.calls[2].passFile.file),false,'the password file is destroyed');
  // Kept in ~/w1-evidence, outside the checkout, readable by the owner only, with no secret in it.
  assert.equal(path.dirname(result.evidenceFile),path.join(home,'w1-evidence'));
  assert.equal(fs.statSync(path.dirname(result.evidenceFile)).mode&0o777,0o700);
  assert.equal(fs.statSync(result.evidenceFile).mode&0o777,0o600);
  const kept=fs.readFileSync(result.evidenceFile,'utf8');
  assert.match(kept,/^\*\*Commercial cloud operation: PASS\*\* · production export/);
  assert.match(kept,/<details><summary>Evidence: production, PASS<\/summary>/);
  noSecretIn(kept);
  // Outside a Codespace the same arguments are refused before anything runs.
  const elsewhere=fakeBackup();
  const refused=await run({env:{...env,CODESPACES:''},event:null,args:{operation:'production-export',confirmation:CONFIRMATION},now:()=>NOW,gh:null,
    runImpl:elsewhere.runImpl,...fakeDrop(),readHold:async()=>AUTHORIZED,log:()=>{}});
  assert.deepEqual([refused.result,elsewhere.calls.length],['REFUSED',0]);
});

test('requests: GitHub event variables count only on GitHub\'s runner; set by hand they cannot reach a production export',()=>{
  const forged={GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:'x',GITHUB_REPOSITORY_OWNER:'x',GITHUB_REF:'refs/heads/main',
    OPERATION:'production-export',CONFIRMATION};
  assert.deepEqual(readRequest({env:forged,event:{repository:{default_branch:'main'}},args:{}}),{operation:'rehearsal',confirmation:null,request:null});
  assert.match(readRequest({env:forged,event:null,args:{operation:'production-export',confirmation:CONFIRMATION}}).refuse,/runs only in your Codespace/);
  assert.deepEqual(readRequest({env:{GITHUB_EVENT_NAME:'issues',GITHUB_REPOSITORY_OWNER:OWNER},event:issueEvent({body:PRODUCTION_FORM}),now:NOW,args:{}}),
    {operation:'rehearsal',confirmation:null,request:null});
});

test('run: by hand the backup asks for the password itself, after the rehearsal, and only while the hold allows the export',async()=>{
  const home=fs.mkdtempSync(path.join(temp,'home-'));
  const {POOL_BACKUP_PGPASSWORD:typed,...withoutPassword}=SECRETS;
  const env={HOME:home,PATH:process.env.PATH,CODESPACES:'true',GITHUB_USER:OWNER,GITHUB_REPOSITORY:`${OWNER}/commercial-v1-audit-sandbox`,
    RUNNER_TEMP:home,POOL_BACKUP_AGE_RECIPIENT:KEEPER,...withoutPassword};
  const args={operation:'production-export',confirmation:CONFIRMATION};
  // Authorized: asked once, after both rehearsals and the synthetic Drive proof; the password goes to the run's file only.
  const order=[];
  const backup=fakeBackup(),drop=fakeDrop();
  const tracing={runImpl:async options=>{order.push(`backup:${options.target}`);return backup.runImpl(options)},
    dropImpl:async options=>{order.push('drop');return drop.dropImpl(options)}};
  const result=await run({env,event:null,args,now:()=>NOW,gh:null,...tracing,checkImpl:drop.checkImpl,readHold:async()=>{order.push('hold');return AUTHORIZED},
    askPasswordImpl:async()=>{order.push('password');return typed},log:()=>{}});
  assert.equal(result.result,'PASS',result.text);
  assert.deepEqual(order,['backup:rehearsal','backup:rehearsal','drop','hold','password','backup:production','drop']);
  assert.equal(backup.calls[2].passFile.line,`${passKey}${typed}\n`);
  assert.ok(backup.calls.every(call=>call.secretsInEnv.length===0),'never in an environment');
  noSecretIn(fs.readFileSync(result.evidenceFile,'utf8'));
  // On hold: never asked, nothing of production run; the answer says so.
  let asked=0;
  const held=fakeBackup();
  const onHold=await run({env,event:null,args,now:()=>NOW,gh:null,runImpl:held.runImpl,...fakeDrop(),readHold:async()=>HOLD,
    askPasswordImpl:async()=>{asked++;return typed},log:()=>{}});
  assert.deepEqual([onHold.result,onHold.exitCode,asked],['HOLD',0,0]);
  assert.deepEqual(held.calls.map(call=>call.target),['rehearsal','rehearsal']);
  assert.match(onHold.text,/the production export is on hold: on hold since 2026-11-27\. Nothing was read from production/);
  // Ctrl-C (or nothing) at the prompt: the export does not start.
  const stopped=fakeBackup();
  const noPassword=await run({env,event:null,args,now:()=>NOW,gh:null,runImpl:stopped.runImpl,...fakeDrop(),readHold:async()=>AUTHORIZED,
    askPasswordImpl:async()=>{throw new Error('interrupted')},log:()=>{}});
  assert.deepEqual([noPassword.result,stopped.calls.map(call=>call.target)],['REFUSED',['rehearsal','rehearsal']]);
});

test('askPassword: from a pipe one line is read; an empty answer or none is refused',async()=>{
  const {PassThrough}=await import('node:stream');
  const ask=text=>{const input=new PassThrough(),output=new PassThrough();const answer=askPassword({input,output});input.end(text);return answer};
  assert.equal(await ask('  with spaces  \nnext\n'),'  with spaces  ');
  await assert.rejects(ask('\n'));
  await assert.rejects(ask(''));
});

test('interrupted: what a stopped run registered (working folders, drill servers) is destroyed',()=>{
  const dir=fs.mkdtempSync(path.join(temp,'live-'));
  fs.mkdirSync(path.join(dir,'keys'));
  fs.writeFileSync(path.join(dir,'pgpass'),'host:5432:db:role:secret\n',{mode:0o600});
  fs.writeFileSync(path.join(dir,'keys','drill.txt'),'AGE-SECRET-KEY-1XXXX\n',{mode:0o600});
  const bin=fs.mkdtempSync(path.join(temp,'docker-'));
  fs.writeFileSync(path.join(bin,'docker'),`#!/bin/sh\necho "$*" >> "${bin}/calls"\n`,{mode:0o755});
  liveRun.addPath(dir);
  liveRun.addDrill('pool-restore-drill-0123456789',{PATH:`${bin}:${process.env.PATH}`});
  cleanUpInterrupted();
  assert.equal(fs.existsSync(dir),false);
  assert.equal(fs.readFileSync(path.join(bin,'calls'),'utf8'),'rm --force --volumes pool-restore-drill-0123456789\n');
  assert.deepEqual(liveRun.list(),{paths:[],drills:[]});
});

test('interrupted: the command line stopped mid-run removes the run\'s folder and its drill server before it ends',async()=>{
  const net=await import('node:net');
  const dir=fs.mkdtempSync(path.join(temp,'signal-'));
  const bin=path.join(dir,'bin'),runnerTemp=path.join(dir,'runner'),socket=path.join(dir,'docker.sock');
  fs.mkdirSync(bin);fs.mkdirSync(runnerTemp);
  const listener=net.createServer();
  await new Promise(resolve=>listener.listen(socket,resolve));
  const stub=(name,body)=>fs.writeFileSync(path.join(bin,name),`#!/bin/sh\n${body}\n`,{mode:0o755});
  for(const name of ['pg_dump','pg_restore','psql'])stub(name,`echo "${name} (PostgreSQL) 18.1"`);
  for(const name of ['age','age-keygen','tar','git'])stub(name,'echo 1');
  // docker: answers the socket question, then "runs" the drill server for a long time.
  stub('docker',`echo "$*" >> "${dir}/docker-calls"
case "$1" in context) echo "unix://${socket}";; run) echo $$ > "${dir}/drill.pid"; touch "${dir}/started"; exec sleep 20;; *) exit 0;; esac`);
  try{
    const env={PATH:`${bin}:${process.env.PATH}`,HOME:dir,RUNNER_TEMP:runnerTemp,POOL_BACKUP_AGE_RECIPIENT:KEEPER};
    const {spawn}=await import('node:child_process');
    const child=spawn(process.execPath,['ops/cloud/cloud-run.mjs','--phase','run'],{cwd:app,env,stdio:['ignore','pipe','pipe']});
    let output='';child.stdout.on('data',c=>{output+=c});child.stderr.on('data',c=>{output+=c});
    const exited=new Promise(resolve=>child.on('close',(code,signal)=>resolve({code,signal})));
    for(let i=0;i<200&&!fs.existsSync(path.join(dir,'started'));i++)await new Promise(r=>setTimeout(r,50));
    assert.ok(fs.existsSync(path.join(dir,'started')),`the drill server was started: ${output}`);
    assert.equal(fs.readdirSync(runnerTemp).filter(name=>name.startsWith('cloud-ops-')).length,1);
    child.kill('SIGTERM');
    const {code}=await exited;
    assert.equal(code,143,output);
    assert.match(output,/Stopped \(SIGTERM\): this run's key, working copies and drill server are being removed/);
    assert.deepEqual(fs.readdirSync(runnerTemp),[],'the run\'s folder is gone');
    assert.match(fs.readFileSync(path.join(dir,'docker-calls'),'utf8'),/^rm --force --volumes pool-restore-drill-[0-9a-f]{10}$/m);
  }finally{
    listener.close();
    try{process.kill(Number(fs.readFileSync(path.join(dir,'drill.pid'),'utf8')))}catch{/* already gone */}
  }
});

test('answer: a run that ended without answering (install failed, stopped, timed out) still answers the request once',async()=>{
  const out=files(),event=issueEvent(),gh=fakeGh(event);
  const env=actionsEnv({GITHUB_EVENT_NAME:'issues',INSTALL_OUTCOME:'failure',RUN_OUTCOME:'skipped',...out});
  const result=await answer({env,event,gh});
  assert.equal(result.result,'FAIL');
  assert.match(gh.log[0].body,/^\*\*Commercial cloud operation: FAIL\*\* · request #7 · \[run\]/);
  assert.match(gh.log[0].body,/The run ended before it could answer \(installing the PostgreSQL client and age: it failed\)\. A package counts as stored only when a run reports it stored/);
  assert.deepEqual(gh.log[1],{close:7,reason:'completed'});
  const timedOut=fakeGh(event);
  await answer({env:{...env,INSTALL_OUTCOME:'success',RUN_OUTCOME:'cancelled',...files()},event,gh:timedOut});
  assert.match(timedOut.log[0].body,/the run step: it was cancelled or reached its time limit/);
  // A dispatch has no issue: the run summary says it.
  const summary=files();
  await answer({env:actionsEnv({GITHUB_EVENT_NAME:'workflow_dispatch',INSTALL_OUTCOME:'success',RUN_OUTCOME:'failure',...summary}),event:{},gh:null});
  assert.match(read(summary.GITHUB_STEP_SUMMARY),/The run ended before it could answer \(the run step: it failed\)/);
});

test('secrets: the command line takes them out of its own environment, so no tool it starts inherits one; gh gets only its token',async()=>{
  // Stand-in tools that record their whole environment: git (started with the process environment), pg_dump (the
  // backup's tool environment; it reports PostgreSQL 16, so the run stops at the tools check), and gh.
  const dir=fs.mkdtempSync(path.join(temp,'leak-'));
  const bin=path.join(dir,'bin'),logs=path.join(dir,'logs');
  fs.mkdirSync(bin);fs.mkdirSync(logs);
  const event=issueEvent({created:new Date(Date.now()-60000).toISOString()});
  const issue={...event.issue,state:'open'};
  const record=name=>`#!/bin/sh\nenv > "${logs}/${name}-$$.env"\n`;
  fs.writeFileSync(path.join(bin,'git'),`${record('git')}echo 0123456789abcdef0123456789abcdef01234567\n`,{mode:0o755});
  for(const name of ['pg_dump','pg_restore','psql'])fs.writeFileSync(path.join(bin,name),`${record(name)}echo '${name} (PostgreSQL) 16.4'\n`,{mode:0o755});
  fs.writeFileSync(path.join(bin,'gh'),`${record('gh')}case "$*" in *--method*) cat >/dev/null; echo '{}';; *) cat '${path.join(dir,'issue.json')}';; esac\n`,{mode:0o755});
  fs.writeFileSync(path.join(dir,'issue.json'),JSON.stringify(issue));
  fs.writeFileSync(path.join(dir,'event.json'),JSON.stringify(event));
  const env={...actionsEnv({GITHUB_EVENT_NAME:'issues',GITHUB_EVENT_PATH:path.join(dir,'event.json'),RUNNER_TEMP:dir,GITHUB_OUTPUT:path.join(dir,'output'),
    GITHUB_STEP_SUMMARY:path.join(dir,'summary'),POOL_BACKUP_AGE_RECIPIENT:KEEPER,...SECRETS,DRIVE_DROP_URL:''}),PATH:`${bin}:${process.env.PATH}`,HOME:os.homedir()};
  const child=spawnSync(process.execPath,['ops/cloud/cloud-run.mjs','--phase','run'],{cwd:app,env,encoding:'utf8',timeout:60000});
  assert.equal(child.status,EXIT.REFUSED,child.stdout+child.stderr);
  assert.match(child.stdout,/^\*\*Commercial cloud operation: REFUSED\*\* · rehearsal on synthetic data · request #7/m);
  assert.match(child.stdout,/FAIL {2}tools: pg_dump 16\.4 is older than PostgreSQL 18/);
  const seen=Object.fromEntries(fs.readdirSync(logs).map(file=>[file,fs.readFileSync(path.join(logs,file),'utf8')]));
  const by=name=>Object.entries(seen).filter(([file])=>file.startsWith(`${name}-`)).map(([,text])=>text);
  assert.ok(by('git').length>=1,'git was started with the process environment');
  assert.ok(by('pg_dump').length>=1,'pg_dump was started with the backup\'s environment');
  assert.ok(by('gh').length>=3,'gh read the request, commented and closed it');
  const values=Object.entries(SECRETS).filter(([,value])=>value);
  for(const text of [...by('git'),...by('pg_dump'),...by('pg_restore'),...by('psql')])
    for(const [name,value] of values)assert.ok(!text.includes(value),`${name} reached a tool`);
  for(const text of by('gh')){
    assert.match(text,new RegExp(`^GH_TOKEN=${SECRETS.GH_TOKEN}$`,'m'),'gh has the job token');
    for(const [name,value] of values.filter(([name])=>name!=='GH_TOKEN'))assert.ok(!text.includes(value),`${name} reached gh`);
  }
  assert.ok(RUN_SECRETS.every(name=>name in SECRETS||name==='GITHUB_TOKEN'));
});

test('driveStore: an unusable drop is a refusal before anything is read; put returns what the backup\'s store step checks',async()=>{
  const failing=driveStore({url:'u',key:'k',checkImpl:async()=>{throw new DropError('the Drive drop did not answer the check (folder unavailable)')}});
  await assert.rejects(failing.check(),err=>err.kind==='REFUSED'&&/"Commercial Pool Backups" in Google Drive cannot be used: .*folder unavailable/.test(err.message));
  const retried=driveStore({url:'u',key:'k',dropImpl:async()=>({stored:true,name:PROD,size:5,sha256:'a'.repeat(64),id:'i',folder:STORE_FOLDER,retried:true})});
  assert.deepEqual((await retried.put({file:'x'})).notes,['an earlier attempt had already stored it; the drop confirmed its bytes are identical']);
});

test('the backup\'s remote store: production with a store needs no local folder, checks it first and accepts only an exact read-back',async()=>{
  const evidenceDir=fs.mkdtempSync(path.join(temp,'evidence-'));
  // Stand-ins for the tools, so the tools step passes on any machine; nothing here can reach a database.
  const bin=fs.mkdtempSync(path.join(temp,'bin-'));
  const fake=(name,line)=>{fs.writeFileSync(path.join(bin,name),`#!/bin/sh\necho '${line}'\n`,{mode:0o755})};
  for(const name of ['pg_dump','pg_restore','psql'])fake(name,`${name} (PostgreSQL) 18.1`);
  fake('age','v1.2.1');fake('age-keygen','v1.2.1');fake('tar','tar (GNU tar) 1.35');
  const env={PATH:`${bin}:${process.env.PATH}`,HOME:os.homedir()};
  const production=options=>runCommercialBackup({target:'production',keeperRecipients:[KEEPER],storeDir:null,evidenceDir,confirmation:CONFIRMATION,
    readHold:async()=>AUTHORIZED,binDir:bin,env,now:()=>NOW,...options});
  // Checked before the drill server and the connection: an unusable store refuses the run there.
  const checked=[];
  const refused=await production({store:{check:async()=>{checked.push('check');throw Object.assign(new Error('no folder'),{})},put:async()=>{throw new Error('never')}}});
  assert.deepEqual(refused.evidence.steps.map(s=>`${s.step}:${s.status}`),['request:PASS','hold:PASS','tools:PASS','store folder:FAIL']);
  assert.deepEqual(checked,['check']);
  assert.equal(refused.evidence.store,null);
  // A store that answers is named in the step, and nothing local is required.
  const answering=await production({store:{check:async()=>'the Drive drop answers for "Commercial Pool Backups"',put:async()=>{throw new Error('never')}},
    drill:{mode:'docker',image:'not-postgres'}});
  assert.deepEqual(answering.evidence.steps.slice(3,5).map(s=>`${s.step}:${s.status}:${s.detail}`),
    ['store folder:PASS:the Drive drop answers for "Commercial Pool Backups"','drill server:FAIL:the drill image must be the official postgres:18 image']);
  assert.ok(!answering.evidence.steps.some(s=>s.step==='target'),'nothing was connected to');
  const bad=await production({store:{check:'not a function'}});
  assert.deepEqual([bad.result,bad.evidence.error],['REFUSED','the store is {check, put}']);
  const noFolder=await production({});
  assert.deepEqual([noFolder.result,noFolder.evidence.error],['REFUSED','the store folder and the evidence folder must be absolute paths']);
});

// --- the workflow, form, devcontainer and Codespace script as committed --------------------------------------------------
const workflow=fs.readFileSync(path.join(repoRoot,'.github/workflows/commercial-cloud-operations.yml'),'utf8');
const stepOf=name=>{const start=workflow.indexOf(`- name: ${name}`);assert.ok(start>0,name);const next=workflow.indexOf('\n      - ',start+1);return workflow.slice(start,next<0?undefined:next)};

test('workflow: on demand only (dispatch, opened issues), least permissions, one bounded job, no artifact, cache or schedule',()=>{
  const triggers=workflow.slice(workflow.indexOf('\non:\n'),workflow.indexOf('\npermissions:'));
  assert.match(triggers,/^\s{2}workflow_dispatch:$/m);
  assert.match(triggers,/^\s{2}issues:\n\s{4}types: \[opened\]$/m);
  assert.doesNotMatch(workflow,/^\s*(schedule|push|pull_request|pull_request_target|workflow_run|repository_dispatch):/m);
  assert.match(workflow,/\npermissions:\n  contents: read\n  issues: write\n\n/);
  // One operation at a time, on the job: an unrelated issue (its job skipped) never replaces a waiting request.
  assert.doesNotMatch(workflow,/^concurrency:/m);
  assert.match(workflow,/\n    concurrency:\n      group: commercial-cloud-operations\n      cancel-in-progress: false\n/);
  assert.equal(workflow.match(/^\s{4}runs-on: /gm).length,1,'one job');
  assert.match(workflow,/^\s{4}runs-on: ubuntu-24\.04$/m);
  assert.match(workflow,new RegExp(`^\\s{4}timeout-minutes: ${JOB_TIMEOUT_MINUTES}$`,'m'),'the quota guard reserves the job\'s whole time limit');
  // Within the job's limit: install, run and the last answer each have their own, leaving time for the answer.
  const stepLimits=[...workflow.matchAll(/^\s{8}timeout-minutes: (\d+)$/gm)].map(m=>Number(m[1]));
  assert.deepEqual(stepLimits,[4,13,1]);
  assert.ok(stepLimits.reduce((a,b)=>a+b,0)<JOB_TIMEOUT_MINUTES-1);
  const code=workflow.split('\n').filter(line=>!/^\s*#/.test(line)).join('\n');
  assert.doesNotMatch(code,/upload-artifact|actions\/cache|self-hosted|^\s+(services|container|strategy|matrix):/m);
  assert.match(code,/package-manager-cache: false/);
  for(const use of workflow.match(/uses: \S+/g))assert.match(use,/^uses: [\w.-]+\/[\w.-]+@[0-9a-f]{40}$/,use);
  assert.match(workflow,/github\.actor == github\.repository_owner && github\.triggering_actor == github\.repository_owner/);
});

test('workflow: a run that ends without answering is answered by the last step, which has no secret but the job token',()=>{
  const last=stepOf('Answer - only if the run ended without answering (an install failure, a stop, a time limit)');
  assert.match(last,/if: always\(\) && steps\.plan\.outputs\.proceed == 'true' && steps\.run\.outputs\.answered != 'true'/);
  assert.match(last,/INSTALL_OUTCOME: \$\{\{ steps\.install\.outcome \}\}/);
  assert.match(last,/RUN_OUTCOME: \$\{\{ steps\.run\.outcome \}\}/);
  assert.doesNotMatch(last,/secrets\./);
  assert.match(last,/run: node pool-platform\/ops\/cloud\/cloud-run\.mjs --phase answer$/m);
  assert.match(stepOf('PostgreSQL 18 client and age'),/id: install/);
  assert.match(stepOf('Run - synthetic rehearsal first; production only after it passed and the hold authorizes it'),/id: run/);
});

test('workflow: the reviewed commit runs; the plan has no production secret; the password reaches only a production run the plan let through',()=>{
  assert.match(workflow,/ref: \$\{\{ vars\.OPS_COMMIT \}\}\n\s+persist-credentials: false/);
  assert.match(stepOf('The reviewed commit to run'),/\^\[0-9a-f\]\{40\}\$/);
  const planStep=stepOf('Plan - the request, the hold and the free allowance (no production secret here)');
  assert.doesNotMatch(planStep,/POOL_BACKUP_PGPASSWORD|DRIVE_DROP/);
  assert.match(planStep,/OPS_READ_TOKEN: \$\{\{ secrets\.OPS_READ_TOKEN \}\}/);
  assert.match(planStep,/run: node pool-platform\/ops\/cloud\/cloud-run\.mjs --phase plan$/m);
  const install=stepOf('PostgreSQL 18 client and age');
  assert.match(install,/if: steps\.plan\.outputs\.proceed == 'true'/);
  assert.match(install,/echo \/usr\/lib\/postgresql\/18\/bin >> "\$GITHUB_PATH"/);
  const runStep=stepOf('Run - synthetic rehearsal first; production only after it passed and the hold authorizes it');
  assert.match(runStep,/if: steps\.plan\.outputs\.proceed == 'true'/);
  assert.match(runStep,/POOL_BACKUP_PGPASSWORD: \$\{\{ steps\.plan\.outputs\.production == 'true' && secrets\.POOL_BACKUP_PGPASSWORD \|\| '' \}\}/);
  assert.equal(workflow.match(/secrets\.POOL_BACKUP_PGPASSWORD/g).length,1);
  // Event text and secrets reach scripts only through env, never interpolated into a run block.
  for(const block of workflow.split(/\n\s+run: /).slice(1).map(part=>part.split(/\n\s{6}- /)[0]))
    assert.doesNotMatch(block,/\$\{\{/,block.slice(0,60));
});

test('request form: the cloud form uses exactly the labels and operations the request reader knows',()=>{
  const formText=fs.readFileSync(path.join(repoRoot,'.github/ISSUE_TEMPLATE/commercial-backup-cloud.yml'),'utf8');
  const title=/^title: "([^"]+)"$/m.exec(formText)[1];
  assert.ok(title.startsWith(REQUEST_TITLE));
  assert.match(workflow,new RegExp(`startsWith\\(github\\.event\\.issue\\.title, '${REQUEST_TITLE}'\\)`));
  assert.deepEqual([...formText.matchAll(/^\s+label: (.+)$/gm)].map(m=>m[1]),[FORM.operation,FORM.confirmation]);
  assert.deepEqual([...formText.matchAll(/^\s+- (Rehearsal .+|Production .+)$/gm)].map(m=>m[1]),Object.keys(FORM_OPERATIONS));
  assert.match(formText,new RegExp(CONFIRMATION));
});

test('devcontainer: the verified image and features, the smallest machine, only the desktop port, and no prebuild or post-create work',()=>{
  const text=fs.readFileSync(path.join(repoRoot,'.devcontainer/devcontainer.json'),'utf8');
  const config=JSON.parse(text.split('\n').filter(line=>!/^\s*\/\//.test(line)).join('\n'));
  assert.equal(config.image,'mcr.microsoft.com/devcontainers/javascript-node:1-22-bookworm');
  assert.deepEqual(Object.keys(config.features),['ghcr.io/devcontainers/features/desktop-lite:1','ghcr.io/devcontainers/features/docker-in-docker:2',
    'ghcr.io/devcontainers/features/github-cli:1']);
  assert.deepEqual(config.hostRequirements,{cpus:2});
  assert.deepEqual(config.forwardPorts,[6080]);
  // The drill's database (and anything else) is never forwarded on its own; forwarded ports are private by default.
  assert.deepEqual(config.otherPortsAttributes,{onAutoForward:'ignore'});
  for(const key of ['postCreateCommand','postStartCommand','onCreateCommand','updateContentCommand','postAttachCommand','customizations','secrets'])
    assert.ok(!(key in config),key);
  assert.ok(!fs.existsSync(path.join(repoRoot,'.github/codespaces')),'no prebuild configuration');
});

test('Codespace script: valid shell, pinned Playwright, runs only in a Codespace; G2 without secrets; the password never passes through the script',()=>{
  const script=path.join(app,'ops/cloud/codespace.sh');
  assert.equal(spawnSync('bash',['-n',script]).status,0);
  const text=fs.readFileSync(script,'utf8');
  assert.match(text,/^PLAYWRIGHT_VERSION=1\.63\.0$/m);
  assert.match(text,/evidence=\(--evidence "\$HOME\/g2-evidence-/,'G2 evidence goes outside the git checkout');
  assert.match(text,/  g2\)\n    in_codespace\n    #[^\n]*\n    for name in "\$\{BACKUP_SECRETS\[@\]\}"; do unset "\$name"; done\n    playwright_ready/,
    'G2 drops the backup\'s secrets before anything is installed');
  // The script reads the confirmation exactly and nothing else; the backup asks for the password itself.
  assert.match(text,/IFS= read -r -p "Type commercial-production-export to continue: " confirmation/);
  assert.doesNotMatch(text,/read -r -s|export POOL_BACKUP_PGPASSWORD|POOL_BACKUP_PGPASSWORD="|--password/);
  assert.match(text,/  production\)\n    \{ set \+x; \} 2>\/dev\/null/);
  const outside=spawnSync('bash',[script,'rehearsal'],{env:{PATH:process.env.PATH,HOME:os.homedir()},encoding:'utf8'});
  assert.equal(outside.status,64);
  assert.match(outside.stdout,/This is for a GitHub Codespace/);
  assert.equal(spawnSync('bash',[script,'production'],{env:{PATH:process.env.PATH,HOME:os.homedir()},encoding:'utf8'}).status,64);
  const bare=spawnSync('bash',[script],{env:{PATH:process.env.PATH,HOME:os.homedir(),CODESPACES:'true'},encoding:'utf8'});
  assert.equal(bare.status,64);
  assert.match(bare.stdout,/^usage: /);
  // A password stored as a Codespaces secret (in every terminal) stops both backup commands before anything runs.
  for(const command of ['rehearsal','production']){
    const stored=spawnSync('bash',[script,command],{env:{PATH:process.env.PATH,HOME:os.homedir(),CODESPACES:'true',POOL_BACKUP_PGPASSWORD:'x'},encoding:'utf8'});
    assert.equal(stored.status,64,command);
    assert.match(stored.stdout,/Delete that secret at\s+github\.com\/settings\/codespaces/,command);
  }
  // A missing Codespaces secret is named before anything is asked or installed.
  const missing=spawnSync('bash',[script,'production'],{env:{PATH:process.env.PATH,HOME:os.homedir(),CODESPACES:'true',OPS_READ_TOKEN:'t'},encoding:'utf8'});
  assert.equal(missing.status,64);
  assert.match(missing.stdout,/The Codespaces secret DRIVE_DROP_URL is not set/);
});

test('Codespace production: the confirmation is checked before anything else; the run gets in-memory working files and no password',()=>{
  const prepare=({sudoFails=false}={})=>{
    const dir=fs.mkdtempSync(path.join(temp,'codespace-'));
    const bin=path.join(dir,'bin'),pgBin=path.join(dir,'pg');
    fs.mkdirSync(bin);fs.mkdirSync(pgBin);
    const stub=(file,body)=>fs.writeFileSync(file,`#!/bin/sh\n${body}\n`,{mode:0o755});
    stub(path.join(pgBin,'pg_dump'),'echo "pg_dump (PostgreSQL) 18.1"');
    for(const name of ['age','age-keygen','gh','docker'])stub(path.join(bin,name),'exit 0');
    stub(path.join(bin,'mountpoint'),'exit 1');
    stub(path.join(bin,'sudo'),`echo "$*" >> "${dir}/sudo"; ${sudoFails?'exit 1':'exit 0'}`);
    // The backup itself, recorded: its arguments and its environment.
    stub(path.join(bin,'node'),`printf '%s\\n' "$@" > "${dir}/args"; env > "${dir}/env"`);
    const env={PATH:`${bin}:/usr/bin:/bin`,HOME:dir,CODESPACES:'true',POOL_PLATFORM_PG_BIN:pgBin,OPS_READ_TOKEN:'read-token',
      DRIVE_DROP_URL:'https://script.google.com/macros/s/AKfycbx_abcdefghijklmnopqrstuvwxyz/exec',DRIVE_DROP_KEY:'k'.repeat(64),POOL_BACKUP_AGE_RECIPIENT:KEEPER};
    const runScript=input=>spawnSync('bash',[path.join(app,'ops/cloud/codespace.sh'),'production'],{env,encoding:'utf8',input});
    const read=name=>fs.existsSync(path.join(dir,name))?fs.readFileSync(path.join(dir,name),'utf8'):null;
    return{dir,runScript,read};
  };
  // Not confirmed (a stray space is not the confirmation): nothing installed, mounted or run.
  for(const input of ['yes\n',`${CONFIRMATION} \n`,'']){
    const job=prepare();
    const result=job.runScript(input);
    assert.notEqual(result.status,0,JSON.stringify(input));
    assert.equal(job.read('args'),null,'the backup did not start');
    assert.equal(job.read('sudo'),null,'nothing was installed or mounted');
  }
  // Confirmed: the run's working files go to a fresh in-memory filesystem, unmounted afterwards; no password anywhere.
  const job=prepare();
  const result=job.runScript(`${CONFIRMATION}\n`);
  assert.equal(result.status,0,result.stdout+result.stderr);
  assert.deepEqual(job.read('args').trim().split('\n'),['ops/cloud/cloud-run.mjs','--phase','run','--operation','production-export','--confirm',CONFIRMATION]);
  const memory=path.join(job.dir,'.w1-run');
  assert.match(job.read('env'),new RegExp(`^RUNNER_TEMP=${memory}$`,'m'));
  assert.match(job.read('env'),new RegExp(`^TMPDIR=${memory}$`,'m'));
  assert.doesNotMatch(job.read('env'),/POOL_BACKUP_PGPASSWORD/);
  const uid=process.getuid(),gid=process.getgid();
  assert.deepEqual(job.read('sudo').trim().split('\n'),[`mount -t tmpfs -o size=2g,mode=0700,uid=${uid},gid=${gid} tmpfs ${memory}`,`umount ${memory}`]);
  // Where memory cannot be used, nothing runs.
  const refused=prepare({sudoFails:true});
  const noMemory=refused.runScript(`${CONFIRMATION}\n`);
  assert.equal(noMemory.status,69);
  assert.match(noMemory.stdout,/cannot keep the run's files in memory/);
  assert.equal(refused.read('args'),null);
});
