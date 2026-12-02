#!/usr/bin/env node
// W1 on a hosted runner, provider-independent: GitHub Actions (the workflow commercial-cloud-operations.yml), a
// Codespace, or any Linux machine with Docker, Node 22, the PostgreSQL 18 client and age. No Mac.
//
//   node pool-platform/ops/cloud/cloud-run.mjs --phase plan     read the request, check the hold and the free allowance
//   node pool-platform/ops/cloud/cloud-run.mjs --phase run      rehearse, then export only when authorized
//   node pool-platform/ops/cloud/cloud-run.mjs --phase answer   the workflow's last step: answers a request whose run
//                                                               ended without answering (an install failure, a timeout)
//   node pool-platform/ops/cloud/cloud-run.mjs --phase run --ephemeral-keeper      a rehearsal by hand (a Codespace)
//   node pool-platform/ops/cloud/cloud-run.mjs --phase run --operation production-export --confirm <text>
//                                                               the export by hand, only in the owner's own Codespace
//                                                               (through ops/cloud/codespace.sh production)
//
// It reuses commercial-backup.mjs and backup-requests.mjs and adds what a hosted runner needs:
//   - the request: a dispatch by the repository owner on the default branch, or an issue the owner opened with the
//     request form (read with backup-requests.mjs's own rules). An issue is read again from GitHub before anything
//     runs and must still be open and unchanged; whoever starts or re-runs the job must be the owner; a re-run never
//     repeats a production export. Text from an issue is never executed. By hand (no GitHub event): a rehearsal, or a
//     production export only in the repository owner's own Codespace with the confirmation typed;
//   - the plan phase, with no secret but the read-only token: a production request is answered at once while the hold
//     record says HOLD, and nothing is installed or started unless the free allowance is shown to cover the run
//     (quota.mjs);
//   - the synthetic rehearsal FIRST, every time: production's schema today, then the final schema after W3 and C3 with
//     the backup role updated after each. It stores into a folder of its own and checks, without writing, that the
//     Drive drop answers for "Commercial Pool Backups"; its final package then goes through the drop into the
//     "Rehearsals (synthetic)" subfolder, so the storage path is proven with synthetic data;
//   - a production export only after the rehearsal passed, in the same job, with the typed confirmation and the hold
//     record AUTHORIZED (commercial-backup.mjs reads it again); the backup role's password comes from the CI secret
//     store into a private temporary password file, destroyed afterwards. The package is stored in "Commercial Pool
//     Backups" through the drop and read back identically, or the run is a FAIL;
//   - secrets stay where they are needed: the command line removes them from its own environment at once, so no tool
//     the backup starts inherits one; the GitHub CLI gets only its own token;
//   - answers in the run summary and in the request issue, naming no secret, path or address.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {CONFIRMATION,EXIT,REHEARSAL_SHAPES,Refusal,STORE_FOLDER,destroyFile,exitOnInterrupt,holdDecision,liveRun,readHoldWithGh,runCommercialBackup}
  from '../backup/commercial-backup.mjs';
import {ghClient,parseRequest,refusalText,resultText,scrubForGitHub,startedText} from '../backup/backup-requests.mjs';
import {writePassLine} from '../mac/setup.mjs';
import {DropError,checkDrop,dropToDrive} from './drive-drop.mjs';
import {QuotaError,githubActionsUsage,quotaDecision} from './quota.mjs';

export const OPERATIONS=Object.freeze(['rehearsal','production-export']);
export const CLOUD_FOOTER='\n\n<sub>Answered by the hosted cloud operation (pool-platform ops/cloud/cloud-run.mjs).</sub>';
const RECIPIENT=/^age1[0-9a-z]{58}$/;
// The secrets a run may be given. No tool the backup starts needs one: they are kept out of every child's environment.
export const RUN_SECRETS=Object.freeze(['POOL_BACKUP_PGPASSWORD','DRIVE_DROP_URL','DRIVE_DROP_KEY','OPS_READ_TOKEN','GH_TOKEN','GITHUB_TOKEN']);
export const withoutSecrets=env=>{const copy={...env};for(const name of RUN_SECRETS)delete copy[name];return copy};
// The GitHub CLI's environment: what it needs to start, and the one token it is meant to use.
const ghEnv=(env,token)=>{
  const kept={};
  for(const name of ['PATH','HOME','LANG','LC_ALL','TMPDIR'])if(env[name]!==undefined)kept[name]=env[name];
  return{...kept,GH_TOKEN:token||''};
};

// What is asked, from the event alone: {operation, confirmation, request} or {refuse, request} or {skip}.
export function readRequest({env,event,now=new Date(),args={}}){
  const owner=env.GITHUB_REPOSITORY_OWNER;
  if(env.GITHUB_ACTIONS==='true'){
    // A re-run keeps the first run's actor and event; GitHub names whoever started this attempt separately.
    if(env.GITHUB_TRIGGERING_ACTOR&&env.GITHUB_TRIGGERING_ACTOR!==owner)
      return{refuse:'only the repository owner can start or re-run a Commercial operation',request:event?.issue?.number??null};
  }
  let request;
  // An event is a GitHub event only on GitHub's runner; anywhere else the same variables are just text.
  if(env.GITHUB_ACTIONS==='true'&&env.GITHUB_EVENT_NAME==='issues'){
    const issue=event?.issue;
    if(event?.action!=='opened')return{skip:'not a newly opened issue'};
    const parsed=parseRequest(issue,{ownerLogin:owner,now});
    if(!parsed)return{skip:'not a backup request'};
    if(parsed.refuse)return{refuse:parsed.refuse,request:issue.number};
    request={operation:parsed.operation==='production'?'production-export':'rehearsal',confirmation:parsed.confirmation,request:issue.number};
  }else if(env.GITHUB_ACTIONS==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'){
    if(!env.GITHUB_ACTOR||env.GITHUB_ACTOR!==owner)return{refuse:'only the repository owner can start a Commercial operation'};
    const main=`refs/heads/${event?.repository?.default_branch||'main'}`;
    if(env.GITHUB_REF!==main)return{refuse:'operations are started only from the default branch'};
    const operation=env.OPERATION||'rehearsal';
    if(!OPERATIONS.includes(operation))return{refuse:'unknown operation'};
    if(operation==='production-export'&&env.CONFIRMATION!==CONFIRMATION)return{refuse:`a production export needs the confirmation ${CONFIRMATION}`};
    request={operation,confirmation:operation==='production-export'?env.CONFIRMATION:null,request:null};
  }else if(env.GITHUB_ACTIONS==='true'){
    return{skip:`the event ${String(env.GITHUB_EVENT_NAME).slice(0,40)} is not handled`};
  }else{
    // By hand: a rehearsal anywhere. A production export only in the repository owner's own Codespace (GitHub sets
    // CODESPACES and GITHUB_USER there, and only the owner can open one on this private repository), with the
    // confirmation typed; everything after that is the same run: the rehearsal first, then the hold, then the export.
    const operation=args.operation||'rehearsal';
    if(operation==='rehearsal')return{operation,confirmation:null,request:null};
    if(operation!=='production-export')return{refuse:'unknown operation'};
    if(env.CODESPACES!=='true')
      return{refuse:'by hand a production export runs only in your Codespace (ops/cloud/codespace.sh production) or as the workflow'};
    const owner=String(env.GITHUB_REPOSITORY??'').split('/')[0];
    if(!owner||env.GITHUB_USER!==owner)return{refuse:'only the repository owner\'s own Codespace runs a production export'};
    if(args.confirmation!==CONFIRMATION)return{refuse:`a production export needs the confirmation ${CONFIRMATION}`};
    return{operation,confirmation:CONFIRMATION,request:null};
  }
  if(request.operation==='production-export'&&env.GITHUB_RUN_ATTEMPT&&env.GITHUB_RUN_ATTEMPT!=='1')
    return{refuse:'a re-run never repeats a production export: open a new request',request:request.request};
  return request;
}
// An issue request, read again from GitHub: still open, still the owner's, and still asking the same thing.
export async function confirmRequest({request,env,gh,now}){
  if(!request.request||request.refuse||request.skip)return request;
  const refuse=reason=>({refuse:reason,request:request.request});
  if(!gh)return refuse('the request could not be read again');
  let issue;
  try{issue=await gh.getIssue(request.request)}catch{return refuse('the request could not be read again')}
  if(issue?.state!=='open')return refuse('the request is no longer open (a request runs once): open a new one');
  const parsed=parseRequest(issue,{ownerLogin:env.GITHUB_REPOSITORY_OWNER,now});
  if(!parsed||parsed.refuse)return refuse(parsed?.refuse??'the request is no longer in the form\'s format');
  const operation=parsed.operation==='production'?'production-export':'rehearsal';
  if(operation!==request.operation||(parsed.confirmation??null)!==(request.confirmation??null))
    return refuse('the request was changed after it was opened: open a new one');
  return request;
}
const readEvent=env=>{try{return env.GITHUB_EVENT_PATH?JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH,'utf8')):null}catch{return null}};
const appendFile=(file,text)=>{if(file)fs.appendFileSync(file,text)};
const runUrl=env=>env.GITHUB_RUN_ID&&env.GITHUB_REPOSITORY?`${env.GITHUB_SERVER_URL||'https://github.com'}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`:null;
const issues=env=>env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY?ghClient({repository:env.GITHUB_REPOSITORY,env:ghEnv(env,env.GH_TOKEN||env.GITHUB_TOKEN)}):null;
const operationName=operation=>operation==='production-export'?'production':'rehearsal';
const dropConfigured=env=>Boolean(env.DRIVE_DROP_URL&&env.DRIVE_DROP_KEY);
// The hold record, read with the read-only token (GitHub's raw contents API through the GitHub CLI).
const holdFromGitHub=env=>()=>readHoldWithGh({env:ghEnv(env,env.OPS_READ_TOKEN)});

// --- plan: no secret except the read-only token; nothing is installed yet ------------------------------------------
export async function plan({env=process.env,event=readEvent(env),now=new Date(),fetchImpl=fetch,gh=issues(env),args={},readHold=holdFromGitHub(env)}={}){
  const request=await confirmRequest({request:readRequest({env,event,now,args}),env,gh,now});
  const finish=async(proceed,line,{refusal=null,production=false}={})=>{
    if(refusal&&request.request&&gh){await gh.comment(request.request,refusalText(refusal,CLOUD_FOOTER));await gh.close(request.request,'not_planned')}
    appendFile(env.GITHUB_OUTPUT,`proceed=${proceed}\nproduction=${proceed&&production}\n`);
    appendFile(env.GITHUB_STEP_SUMMARY,`### Commercial cloud operation: plan\n\n${scrubForGitHub(line)}\n`);
    return{proceed,production:proceed&&production,line,request};
  };
  if(request.skip)return finish(false,`Nothing to do: ${request.skip}.`);
  if(request.refuse)return finish(false,`Not run: ${request.refuse}.`,{refusal:request.refuse});
  if(request.operation==='production-export'){
    // The hold is decided again by commercial-backup.mjs before production is touched; this only saves the minutes
    // of a rehearsal that could not lead to an export.
    let decision;
    try{decision=holdDecision(await readHold(),now)}catch(error){decision={authorized:false,reason:`the hold record cannot be read (${error.message}), so the hold stands`}}
    if(!decision.authorized){
      const reason=`the production export is on hold: ${decision.reason}. Nothing was installed, read or stored; a rehearsal on synthetic data can run at any time`;
      return finish(false,`HOLD: ${reason}.`,{refusal:reason});
    }
  }
  let usage=null,error=null;
  try{usage=await githubActionsUsage({owner:env.GITHUB_REPOSITORY_OWNER,token:env.OPS_READ_TOKEN,now,api:env.GITHUB_API_URL||'https://api.github.com',
    fetchImpl,includedUsd:Number(env.ACTIONS_INCLUDED_USD)>0?Number(env.ACTIONS_INCLUDED_USD):undefined})}
  catch(caught){if(!(caught instanceof QuotaError))throw caught;error=caught.message}
  const decision=quotaDecision({usage,operation:request.operation,policy:env.QUOTA_POLICY||'strict',error});
  if(!decision.proceed)return finish(false,`Not run: ${decision.reason}.`,{refusal:decision.reason});
  if(request.request&&gh){
    const started=startedText(operationName(request.operation),now,'');
    await gh.comment(request.request,`${started}\n\nFree allowance: ${scrubForGitHub(decision.reason)}.${runUrl(env)?` [Run](${runUrl(env)})`:''}${CLOUD_FOOTER}`);
  }
  return finish(true,`Starting the ${request.operation}: ${decision.reason}.`,{production:request.operation==='production-export'});
}

// --- the Drive drop as the backup's store ---------------------------------------------------------------------------
export function driveStore({url,key,checkImpl=checkDrop,dropImpl=dropToDrive}){
  return{
    async check(){
      try{const {folder}=await checkImpl({url,key});return`the Drive drop answers for "${folder}"`}
      catch(error){throw new Refusal('REFUSED',`"${STORE_FOLDER}" in Google Drive cannot be used: ${error instanceof DropError?error.message:'the Drive drop could not be used'}`)}
    },
    async put({file}){
      const stored=await dropImpl({url,key,file});
      return{name:stored.name,bytes:stored.size,sha256:stored.sha256,read_back:true,via:'Google Drive, through the drop',drive_file_id:stored.id,
        notes:stored.retried?['an earlier attempt had already stored it; the drop confirmed its bytes are identical']:[]};
    }
  };
}

// The password of the backup role, typed on this terminal with echo off (by hand only); Ctrl-C at the prompt ends the
// run without the export, cleaning up as usual. From a pipe (no terminal) one line is read.
export function askPassword({input=process.stdin,output=process.stderr,question='The password of pool_platform_backup (not shown, not stored): '}={}){
  return new Promise((resolve,reject)=>{
    let value='',ended=false;
    output.write(question);
    const finish=error=>{
      if(ended)return;ended=true;
      input.removeListener('data',onData);input.removeListener('end',onEnd);
      if(input.isTTY)input.setRawMode(false);
      input.pause();
      output.write('\n');
      if(error)reject(error);else resolve(value);
    };
    const onEnd=()=>finish(value?null:new Error('no input'));
    const onData=chunk=>{
      for(const character of String(chunk)){
        if(character==='\r'||character==='\n')return finish(value?null:new Error('empty'));
        if(character==='\u0003')return finish(new Error('interrupted'));
        if(character==='\u007f'||character==='\b'){value=value.slice(0,-1);continue}
        value+=character;
      }
    };
    if(input.isTTY)input.setRawMode(true);
    input.setEncoding('utf8');
    input.on('data',onData);input.on('end',onEnd);
    input.resume();
  });
}

// --- run ------------------------------------------------------------------------------------------------------------
export async function run({env=process.env,event=readEvent(env),now=()=>new Date(),gh=issues(env),args={},runImpl=runCommercialBackup,
  dropImpl=dropToDrive,checkImpl=checkDrop,readHold=holdFromGitHub(env),askPasswordImpl=null,log=line=>process.stdout.write(`${line}\n`)}={}){
  const request=await confirmRequest({request:readRequest({env,event,now:now(),args}),env,gh,now:now()});
  if(request.skip)return{result:'REFUSED',exitCode:EXIT.REFUSED,text:`Nothing to do: ${request.skip}.`};
  const parts=[],drive={};
  const finish=(result,error=null)=>finishRun({env,gh,request,parts,drive,result,error});
  if(request.refuse)return finish('REFUSED',request.refuse);
  const production=request.operation==='production-export';
  // What a production export needs, checked before any minute is spent on it.
  if(production){
    if(!dropConfigured(env))return finish('REFUSED','a production export is stored through the Drive drop, which is not configured (DRIVE_DROP_URL, DRIVE_DROP_KEY)');
    if(!env.POOL_BACKUP_PGPASSWORD&&!askPasswordImpl)return finish('REFUSED','the backup role\'s password (the secret POOL_BACKUP_PGPASSWORD) is not configured');
  }
  // The tools the backup starts (docker, age, tar, psql, pg_dump) get no secret.
  const toolEnv=withoutSecrets(env);
  const root=fs.mkdtempSync(path.join(env.RUNNER_TEMP||os.tmpdir(),'cloud-ops-'));
  fs.chmodSync(root,0o700);
  liveRun.addPath(root);
  let passFile=null,keeperDir=null,verdict;
  try{verdict=await work()}
  catch(error){verdict={result:'FAIL',error:`the run stopped unexpectedly (${error.message})`}}
  finally{
    // This run's password file, keeper key and working copies go before anything is answered.
    if(passFile&&fs.existsSync(passFile))destroyFile(passFile);
    if(keeperDir&&fs.existsSync(keeperDir))for(const name of fs.readdirSync(keeperDir))destroyFile(path.join(keeperDir,name));
    fs.rmSync(root,{recursive:true,force:true});
    liveRun.removePath(root);
  }
  // Whatever stopped the run, the request is answered once (a package is stored only by a passing run).
  return finish(verdict.result,verdict.error??null);

  async function work(){
    const stop=(result,error=null)=>({result,error});
    let keeper=env.POOL_BACKUP_AGE_RECIPIENT;
    if(args.ephemeralKeeper&&!production){
      // Synthetic only: a keeper key made for this run, whose private half is destroyed with the run's folder.
      keeperDir=fs.mkdtempSync(path.join(root,'keeper-'));
      execFileSync('age-keygen',['-o',path.join(keeperDir,'keeper.txt')],{stdio:'ignore',env:toolEnv});
      keeper=execFileSync('age-keygen',['-y',path.join(keeperDir,'keeper.txt')],{encoding:'utf8',env:toolEnv}).trim();
    }
    if(!RECIPIENT.test(keeper??''))return stop('REFUSED','the keeper\'s age public key (the variable POOL_BACKUP_AGE_RECIPIENT) is not configured');
    const store=dropConfigured(env)?driveStore({url:env.DRIVE_DROP_URL,key:env.DRIVE_DROP_KEY,checkImpl,dropImpl}):null;
    const evidenceDir=path.join(root,'evidence');
    const common={keeperRecipients:[keeper],evidenceDir,workRoot:root,binDir:null,drill:{mode:'docker',image:'postgres:18'},log,request:request.request,
      operator:env.GITHUB_ACTOR||os.userInfo().username};
    // 1. The synthetic rehearsal, both shapes, into a folder of its own; "Commercial Pool Backups" is checked, not written.
    const rehearsalStore=path.join(root,'rehearsal-store');
    fs.mkdirSync(rehearsalStore,{mode:0o700});
    for(const shape of REHEARSAL_SHAPES){
      log(`Rehearsal on synthetic data (${shape})`);
      parts.push(await runImpl({...common,env:toolEnv,target:'rehearsal',storeDir:rehearsalStore,store,rehearsal:{shape,refreshRole:true}}));
      const result=parts.at(-1).result;
      if(result!=='PASS')return stop(result==='HOLD'?'FAIL':result,'the synthetic rehearsal did not pass, so nothing else ran');
    }
    // 2. The storage path, proven with the synthetic final package (the drop puts it in "Rehearsals (synthetic)").
    if(store){
      const synthetic=fs.readdirSync(rehearsalStore).find(name=>/^commercial-rehearsal-final-.*\.tar\.gz\.age$/.test(name));
      try{
        if(!synthetic)throw new DropError('the rehearsal left no final package');
        drive.synthetic=await dropImpl({url:env.DRIVE_DROP_URL,key:env.DRIVE_DROP_KEY,file:path.join(rehearsalStore,synthetic)});
      }catch(error){
        drive.synthetic={stored:false,error:error instanceof DropError?error.message:'the Drive drop could not be used'};
        return stop('FAIL',production?'the Drive drop did not store the synthetic package, so production was not read':'the Drive drop did not store the synthetic package');
      }
    }else drive.synthetic={stored:false,error:'the Drive drop is not configured (DRIVE_DROP_URL, DRIVE_DROP_KEY), so storage in Google Drive was not tested'};
    if(!production)return stop('PASS');
    // 3. The export. Confirmation, hold, target, drill and store are commercial-backup.mjs's own checks.
    // By hand (a Codespace) the password is asked for now, on the terminal, and only if the hold allows the export:
    // it never passes through an environment variable, an argument or a file other than this run's password file.
    let password=env.POOL_BACKUP_PGPASSWORD;
    if(!password&&askPasswordImpl){
      let decision;
      try{decision=holdDecision(await readHold(),now())}catch(error){decision={authorized:false,reason:`the hold record cannot be read (${error.message}), so the hold stands`}}
      if(!decision.authorized)return stop('HOLD',`the production export is on hold: ${decision.reason}. Nothing was read from production`);
      try{password=await askPasswordImpl()}catch{return stop('REFUSED','no password was given')}
    }
    passFile=path.join(root,'pgpass');
    try{writePassLine(passFile,password)}
    catch{return stop('REFUSED','the secret POOL_BACKUP_PGPASSWORD does not have the format of a password')}
    log('Production export');
    parts.push(await runImpl({...common,env:{...toolEnv,PGPASSFILE:passFile},target:'production',storeDir:null,store,
      confirmation:request.confirmation,readHold}));
    const outcome=parts.at(-1);
    return stop(outcome.result,outcome.result==='PASS'?null:outcome.evidence?.error??null);
  }
}

export function cloudAnswer({request,parts,drive,result,error,env}){
  const operation=request.operation==='production-export'?'production export':request.operation?'rehearsal on synthetic data':'not run';
  const link=runUrl(env)?` · [run](${runUrl(env)})`:'';
  const lines=[`**Commercial cloud operation: ${result}** · ${operation}${request.request?` · request #${request.request}`:''}${link}`,''];
  if(result==='HOLD')lines.push('The production export is on hold until you authorize it: nothing was read from production or stored.','');
  if(error&&result!=='PASS')lines.push(`${result}: ${scrubForGitHub(error)}`,'');
  // A store that failed after the drill passed may still have written the file (an answer lost on the way back).
  const production=parts.find(part=>part.evidence?.target==='production');
  if(production&&production.result!=='PASS'&&production.evidence.steps?.at(-1)?.step==='store')
    lines.push(`The export and its restore drill passed, but storing it did not complete. If a file named ${scrubForGitHub(production.evidence.package?.name??'like this run\'s package')} is in "${STORE_FOLDER}", this run wrote it: it is the verified package, though this run could not confirm it.`,'');
  // The evidence goes into the run summary (below); the evidence file itself is removed with the runner's folder.
  for(const part of parts)lines.push(resultText({...part,evidenceFile:null},null,''),'','---','');
  const said=value=>value?.stored?`stored and read back identically (${scrubForGitHub(value.name)}, ${value.size} bytes, in "${value.folder}")`:`not stored: ${scrubForGitHub(value?.error??'not attempted')}`;
  if(drive?.synthetic)lines.push(`Google Drive, synthetic package: ${said(drive.synthetic)}.`);
  return lines.join('\n').replace(/\n+---\n*$/,'').trim()+CLOUD_FOOTER;
}
// The evidence of each part, for the run summary only (it names no secret; GitHub keeps it with the run's logs).
const evidenceBlocks=parts=>parts.map(part=>{
  const e=part.evidence??{};
  return`<details><summary>Evidence: ${e.target??'run'}${e.rehearsal?` (${e.rehearsal.shape})`:''}, ${part.result}</summary>\n\n\`\`\`json\n${JSON.stringify(e,null,1)}\n\`\`\`\n</details>\n`;
}).join('\n');
// By hand (a Codespace) the answer and the evidence are kept in ~/w1-evidence, outside the git checkout, private.
function keepEvidence({env,request,text,parts}){
  if(env.GITHUB_ACTIONS==='true'||!env.HOME||!request.operation)return null;
  const dir=path.join(env.HOME,'w1-evidence');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const file=path.join(dir,`${new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z')}-${request.operation}.md`);
  fs.writeFileSync(file,`${text}\n\n${evidenceBlocks(parts)}`,{mode:0o600,flag:'wx'});
  return file;
}
async function finishRun({env,gh,request,parts,drive,result,error=null}){
  const text=cloudAnswer({request,parts,drive,result,error,env});
  appendFile(env.GITHUB_STEP_SUMMARY,`${text}\n\n${evidenceBlocks(parts)}`);
  let evidenceFile=null;
  try{evidenceFile=keepEvidence({env,request,text,parts})}catch{/* the answer is still printed */}
  if(request.request&&gh){
    await gh.comment(request.request,text);
    await gh.close(request.request,['PASS','FAIL'].includes(result)?'completed':'not_planned');
  }
  // The workflow's last step answers only a run that did not.
  appendFile(env.GITHUB_OUTPUT,'answered=true\n');
  // The hold refusing an export is an answer, not a failure.
  const exitCode=result==='PASS'||result==='HOLD'?EXIT.PASS:EXIT[result]??EXIT.FAIL;
  return{result,exitCode,parts,drive,text,evidenceFile};
}

// --- answer: a run that ended without answering (the install failed, the step stopped or timed out) ----------------
export async function answer({env=process.env,event=readEvent(env),gh=issues(env)}={}){
  const why={failure:'it failed',cancelled:'it was cancelled or reached its time limit',skipped:'it did not start'};
  const reason=env.INSTALL_OUTCOME&&env.INSTALL_OUTCOME!=='success'
    ?`installing the PostgreSQL client and age: ${why[env.INSTALL_OUTCOME]??env.INSTALL_OUTCOME}`
    :`the run step: ${why[env.RUN_OUTCOME]??String(env.RUN_OUTCOME||'unknown')}`;
  const number=env.GITHUB_EVENT_NAME==='issues'?event?.issue?.number??null:null;
  const link=runUrl(env)?` · [run](${runUrl(env)})`:'';
  const text=`**Commercial cloud operation: FAIL**${number?` · request #${number}`:''}${link}\n\nThe run ended before it could answer (${scrubForGitHub(reason)}). `+
    `A package counts as stored only when a run reports it stored; see the run's log.${CLOUD_FOOTER}`;
  appendFile(env.GITHUB_STEP_SUMMARY,`${text}\n`);
  if(number&&gh){await gh.comment(number,text);await gh.close(number,'completed')}
  return{result:'FAIL',text};
}

const USAGE='usage: node pool-platform/ops/cloud/cloud-run.mjs --phase plan|run|answer [--ephemeral-keeper]';
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  // A stopped run removes its key, working copies, password file and drill server before it ends.
  exitOnInterrupt();
  // The secrets are taken from this process's environment at once: every tool started from here inherits none.
  const env={...process.env};
  for(const name of RUN_SECRETS)delete process.env[name];
  const argv=process.argv.slice(2),args={};
  for(let i=0;i<argv.length;i++){
    if(argv[i]==='--phase'&&['plan','run','answer'].includes(argv[i+1]))args.phase=argv[++i];
    else if(argv[i]==='--operation'&&argv[i+1])args.operation=argv[++i];
    else if(argv[i]==='--confirm'&&argv[i+1]!==undefined)args.confirmation=argv[++i];
    else if(argv[i]==='--ephemeral-keeper')args.ephemeralKeeper=true;
    else{console.error(USAGE);process.exit(EXIT.REFUSED)}
  }
  if(!args.phase){console.error(USAGE);process.exit(EXIT.REFUSED)}
  try{
    if(args.phase==='plan'){const outcome=await plan({env,args});console.log(scrubForGitHub(outcome.line))}
    else if(args.phase==='answer'){const outcome=await answer({env});console.log(outcome.text.split('\n')[0])}
    else{
      // By hand a production export asks for the password itself, when it is needed (never through the environment).
      const byHand=env.GITHUB_ACTIONS!=='true'&&args.operation==='production-export'&&!env.POOL_BACKUP_PGPASSWORD;
      const outcome=await run({env,args,askPasswordImpl:byHand?()=>askPassword():null});
      // In a workflow the answer is in the request and the run summary; by hand it is printed whole and kept.
      console.log(env.GITHUB_ACTIONS==='true'?outcome.text.split('\n')[0]:outcome.text);
      if(outcome.evidenceFile)console.log(`Evidence: ${outcome.evidenceFile}`);
      process.exitCode=outcome.exitCode;
    }
  }catch(error){console.error(`cloud operation stopped: ${scrubForGitHub(error.message)}`);process.exitCode=EXIT.FAIL}
}
