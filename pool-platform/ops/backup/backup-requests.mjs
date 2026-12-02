#!/usr/bin/env node
// The phone route for W1. A request is a GitHub issue in the dashboard repository, opened with the Maintenance
// Center's "Request a backup" link (an issue form). This Mac answers it from the EXISTING Smokke Maintenance Runner:
// the runner's monitor path calls the maintenance hook (smokke-dashboard ops/mac-runner-integration) about every 15
// minutes, and the hook runs the owner's tasks, one of which is this check. No schedule of its own.
//
//   node ops/backup/backup-requests.mjs --once --detach   the task: answer refusals, claim the oldest request and start
//                                                         its run in the background; prints one JSON line, returns fast
//   node ops/backup/backup-requests.mjs --run <issue>      that background run (also usable by hand)
//   node ops/backup/backup-requests.mjs --once             look, and run a request in the foreground
//
// Nothing runs on GitHub: issues and comments use no Actions minutes. The Mac reads requests and never executes
// text from them. A request runs only when
//   - its author is the configured owner login and GitHub reports them as the repository's OWNER,
//   - it was opened in the last 24 hours and this Mac has not handled it before,
//   - it names one of the form's two operations, and a production export carries the typed confirmation.
// The background run reads the request again and checks it again before it runs. A production export is then still
// refused, before any connection, unless the hold record authorizes it: that check is commercial-backup.mjs's own.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {CONFIRMATION,DEFAULT_CONFIG,EXIT,STORE_FOLDER,exitOnInterrupt,loadConfig,run,runFromConfig} from './commercial-backup.mjs';

export const REQUEST_TITLE='Commercial backup request';
// The issue form's labels and options (smokke-dashboard .github/ISSUE_TEMPLATE/commercial-backup.yml); a test in
// each repository holds them equal.
export const FORM=Object.freeze({operation:'Operation',confirmation:'Confirmation'});
export const OPERATIONS=Object.freeze({'Rehearsal (synthetic data, no production)':'rehearsal','Production export (Commercial)':'production'});
export const MAX_REQUEST_AGE_HOURS=24;

// One answer of an issue form: the first non-empty line under "### <label>" ("_No response_" is GitHub's empty).
export function formField(body,label){
  const lines=String(body??'').split(/\r?\n/);
  const start=lines.findIndex(line=>line.trim()===`### ${label}`);
  if(start<0)return'';
  for(let i=start+1;i<lines.length;i++){
    const line=lines[i].trim();
    if(line.startsWith('### '))return'';
    if(line)return line==='_No response_'?'':line;
  }
  return'';
}

// null: not a backup request at all. {refuse}: a request that is answered with a refusal. Otherwise what to run.
export function parseRequest(issue,{ownerLogin,now=new Date()}){
  if(!issue||issue.pull_request||typeof issue.title!=='string'||!issue.title.startsWith(REQUEST_TITLE))return null;
  if(String(issue.user?.login??'').toLowerCase()!==String(ownerLogin).toLowerCase()||issue.author_association!=='OWNER')
    return{refuse:'only the repository owner can request a Commercial backup'};
  const opened=Date.parse(issue.created_at);
  if(!Number.isFinite(opened)||now.getTime()-opened>MAX_REQUEST_AGE_HOURS*3600000||opened-now.getTime()>300000)
    return{refuse:`a request runs only within ${MAX_REQUEST_AGE_HOURS} hours of being opened: open a new one`};
  const body=String(issue.body??'');
  if(body.length>4000)return{refuse:'the request is not in the form\'s format'};
  const operation=OPERATIONS[formField(body,FORM.operation)];
  if(!operation)return{refuse:'the request names none of the form\'s operations'};
  const confirmation=formField(body,FORM.confirmation);
  if(operation==='production'&&confirmation!==CONFIRMATION)return{refuse:`a production export needs the confirmation ${CONFIRMATION}`};
  return{operation,confirmation:operation==='production'?confirmation:null};
}

// What is posted to GitHub names no local path and no address, whatever a tool's message contained.
const LOCAL_PATH=String.raw`(?:~|\/(?:Users|home|private|var|tmp|Volumes|opt|root|Library))\/`;
export function scrubForGitHub(text){
  return String(text??'')
    // A quoted path is replaced up to its closing quote: folder names have spaces ("My Drive").
    .replace(new RegExp(`(['"\`])${LOCAL_PATH}[^'"\`\\n]*\\1`,'g'),'$1<local path>$1')
    .replace(new RegExp(`${LOCAL_PATH}[^\\s'"\`|)]*`,'g'),'<local path>')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,'<address>')
    .replace(/\|/g,'\\|').replace(/\s+/g,' ').trim().slice(0,400);
}
// Each text ends with the footer that says who answered (the hosted runner passes its own).
export const FOOTER='\n\n<sub>Answered by the owner\'s Mac (pool-platform ops/backup/backup-requests.mjs). Nothing ran on GitHub Actions.</sub>';
const operationName=operation=>operation==='production'?'production export':'rehearsal on synthetic data';
export const startedText=(operation,now,footer=FOOTER)=>`Started: ${operationName(operation)} at ${now.toISOString()}. The result will follow here.${footer}`;
export const refusalText=(reason,footer=FOOTER)=>`**Not run.** ${scrubForGitHub(reason)}.${footer}`;
export function resultText(outcome,number,footer=FOOTER){
  const request=number?` · request #${number}`:'';
  if(outcome.parts){
    const sections=outcome.parts.map(part=>resultText(part,number,''));
    if(outcome.parts.length<2&&outcome.result!=='PASS')sections.push('The final-schema rehearsal did not run: it runs only after the first passes.');
    return`**Rehearsal: ${outcome.result}**${request}\n\n${sections.join('\n\n---\n\n')}${footer}`;
  }
  const e=outcome.evidence??{};
  const shape=e.rehearsal?.shape==='final'?' (final schema: after W3 and C3, backup role updated after each)':e.rehearsal?.shape==='today'?' (production\'s schema today: the W1 export)':'';
  const lines=[`**Commercial backup: ${outcome.result}** · ${operationName(e.target)}${shape}${request}`,''];
  if(outcome.result==='HOLD')lines.push('Refused before connecting to the database: the production export is on hold until you authorize it. Nothing was read or stored.','');
  else if(outcome.result==='REFUSED'||outcome.result==='TARGET')lines.push('Refused before anything was exported. Nothing was stored.','');
  else if(outcome.result==='FAIL')lines.push('Nothing was stored: a package is copied to the folder only after its restore drill has passed.','');
  if(e.steps?.length){
    lines.push('| Step | Result | Detail |','| --- | --- | --- |');
    for(const s of e.steps)lines.push(`| ${scrubForGitHub(s.step)} | ${s.status} | ${scrubForGitHub(s.detail)} |`);
    lines.push('');
  }
  if(e.error&&outcome.result!=='PASS')lines.push(`${outcome.result}: ${scrubForGitHub(e.error)}`,'');
  const c=e.cleanup??{};
  if(Object.keys(c).length){
    const said=value=>value===true?'yes':value===false?'**NO**':scrubForGitHub(value);
    lines.push(`Cleanup: this run's key destroyed: ${said(c.drill_key_destroyed??'n/a')} · working copies removed: ${said(c.working_copies_removed??'n/a')} · drill server removed: ${said(c.drill_server_removed??'n/a')}`);
  }
  if(outcome.result==='PASS'&&e.target==='production')lines.push(`The package in "${STORE_FOLDER}" opens with the keeper's private key only.`);
  if(outcome.evidenceFile)lines.push(`Evidence on the Mac: \`${scrubForGitHub(path.basename(outcome.evidenceFile))}\``);
  return lines.join('\n').trim()+footer;
}

// The owner's signed-in GitHub CLI, for the one repository. Request bodies go through standard input.
export function ghClient({repository,env=process.env}){
  const ghEnv={...env,GH_PROMPT_DISABLED:'1',NO_COLOR:'1'};
  const api=async(args,payload=null)=>{
    const {stdout}=await run('gh',['api',...args,...(payload?['--input','-']:[])],{env:ghEnv,timeoutMs:60000,maxBytes:4<<20,input:payload?JSON.stringify(payload):null});
    return stdout.trim()?JSON.parse(stdout):null;
  };
  return{
    async listOpenRequests(ownerLogin){
      const issues=await api([`repos/${repository}/issues?state=open&creator=${encodeURIComponent(ownerLogin)}&sort=created&direction=asc&per_page=30`]);
      return Array.isArray(issues)?issues:[];
    },
    getIssue:number=>api([`repos/${repository}/issues/${Number(number)}`]),
    comment:(number,body)=>api(['--method','POST',`repos/${repository}/issues/${number}/comments`],{body}),
    close:(number,reason)=>api(['--method','PATCH',`repos/${repository}/issues/${number}`],{state:'closed',state_reason:reason})
  };
}

const readState=file=>{try{const state=JSON.parse(fs.readFileSync(file,'utf8'));return state&&typeof state.handled==='object'?state:{handled:{}}}catch{return{handled:{}}}};
const writeState=(file,state)=>{const temporary=`${file}.${process.pid}.tmp`;fs.writeFileSync(temporary,`${JSON.stringify(state,null,1)}\n`,{mode:0o600});fs.renameSync(temporary,file)};
const failedOutcome=(operation,error)=>({result:'FAIL',exitCode:EXIT.FAIL,evidence:{target:operation,result:'FAIL',steps:[],cleanup:{},error:error.message},evidenceFile:null});

// Run one claimed request to its answer. The request is read and checked again first: it may have changed since.
export async function runClaimed({number,ownerLogin,gh,runRequest,stateFile,now=()=>new Date(),log=()=>{}}){
  const state=readState(stateFile);
  const save=()=>writeState(stateFile,state);
  let issue=null;
  try{issue=await gh.getIssue(number)}catch(error){log(`#${number}: could not be read again (${error.message})`)}
  const request=issue&&issue.state==='open'?parseRequest(issue,{ownerLogin,now:now()}):null;
  if(!request||request.refuse){
    const reason=request?.refuse??'the request is no longer an open request in the form\'s format';
    await gh.comment(number,refusalText(reason)).catch(()=>{});
    await gh.close(number,'not_planned').catch(()=>{});
    state.handled[number]={status:'refused',at:now().toISOString()};save();
    log(`#${number}: not run (${reason})`);
    return{ran:null,refused:number};
  }
  state.handled[number]={...(state.handled[number]??{}),status:'started',operation:request.operation,at:now().toISOString()};save();
  let outcome;
  try{outcome=await runRequest({mode:request.operation,confirmation:request.confirmation,request:number})}
  catch(error){outcome=failedOutcome(request.operation,error)}
  await gh.comment(number,resultText(outcome,number));
  await gh.close(number,['PASS','FAIL'].includes(outcome.result)?'completed':'not_planned');
  state.handled[number]={status:'done',operation:request.operation,result:outcome.result,at:now().toISOString()};save();
  log(`#${number}: ${outcome.result}`);
  return{ran:number,result:outcome.result};
}

// One look at the open requests: every refusal is answered; at most one request is claimed. With startWorker the
// claimed request runs in the background (the hook must not wait minutes); without, it runs here.
export async function pollOnce({ownerLogin,gh,runRequest,startWorker=null,stateFile,now=()=>new Date(),log=()=>{}}){
  const state=readState(stateFile);
  const save=()=>writeState(stateFile,state);
  let answered=0;
  // An attempt that started and never reported (the Mac slept, restarted or lost power) is answered once.
  for(const [number,entry] of Object.entries(state.handled)){
    if(entry.status!=='started'&&entry.status!=='claimed')continue;
    await gh.comment(Number(number),refusalText('the previous attempt did not finish on the Mac (it stopped or restarted during the run), and a package is stored only after its drill passes. Open a new request to try again'));
    await gh.close(Number(number),'not_planned');
    entry.status='abandoned';save();answered++;
  }
  const issues=(await gh.listOpenRequests(ownerLogin)).filter(issue=>!issue.pull_request)
    .sort((a,b)=>Date.parse(a.created_at)-Date.parse(b.created_at)||a.number-b.number);
  const runnable=[];
  for(const issue of issues){
    if(state.handled[issue.number])continue;
    const request=parseRequest(issue,{ownerLogin,now:now()});
    if(!request)continue;
    if(!request.refuse){runnable.push({issue,request});continue}
    await gh.comment(issue.number,refusalText(request.refuse));
    await gh.close(issue.number,'not_planned');
    state.handled[issue.number]={status:'refused',at:now().toISOString()};save();answered++;
    log(`#${issue.number}: not run (${request.refuse})`);
  }
  if(!runnable.length)return{ran:null,started:null,answered};
  // The oldest request; any others wait for the next look (a run takes minutes).
  const {issue,request}=runnable[0];
  state.handled[issue.number]={status:'claimed',operation:request.operation,at:now().toISOString()};save();
  await gh.comment(issue.number,startedText(request.operation,now()));
  log(`#${issue.number}: ${request.operation} claimed`);
  if(startWorker){await startWorker(issue.number);return{ran:null,started:issue.number,answered}}
  const result=await runClaimed({number:issue.number,ownerLogin,gh,runRequest,stateFile,now,log});
  return{...result,started:null,answered};
}

// One run at a time on this Mac: a lock file holding the process id, taken over only from a process that is gone.
export function acquireLock(file){
  const take=()=>{fs.writeFileSync(file,`${process.pid}\n`,{flag:'wx',mode:0o600});return true};
  try{return take()}catch(error){if(error.code!=='EEXIST')throw error}
  const pid=Number(fs.readFileSync(file,'utf8').trim());
  let alive=false;
  try{if(pid>0){process.kill(pid,0);alive=true}}catch(error){alive=error.code==='EPERM'}
  if(alive)return false;
  fs.rmSync(file,{force:true});
  try{return take()}catch{return false}
}
// The lock passes to the background run: it rewrites the file with its own process id once it has started.
const handOver=file=>fs.writeFileSync(file,`${process.pid}\n`,{mode:0o600});

const USAGE=`usage: node ops/backup/backup-requests.mjs (--once [--detach] | --run <issue number>) [--config <file>]`;
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const argv=process.argv.slice(2);
  let mode=null,detach=false,number=null,configFile=DEFAULT_CONFIG;
  for(let i=0;i<argv.length;i++){
    if(argv[i]==='--once'&&!mode)mode='once';
    else if(argv[i]==='--detach')detach=true;
    else if(argv[i]==='--run'&&!mode&&/^\d{1,9}$/.test(argv[i+1]??'')){mode='run';number=Number(argv[++i])}
    else if(argv[i]==='--config'&&argv[i+1])configFile=path.resolve(argv[++i]);
    else{console.error(USAGE);process.exit(EXIT.REFUSED)}
  }
  if(!mode||(detach&&mode!=='once')){console.error(USAGE);process.exit(EXIT.REFUSED)}
  // A stopped run (the Mac sleeping, the hook killed) leaves no key, working copy or drill server behind.
  if(mode==='run')exitOnInterrupt();
  // What the maintenance hook keeps from a task: exactly one JSON line on standard output.
  const report=fields=>process.stdout.write(`${JSON.stringify({task:'commercial-backup-requests',...fields})}\n`);
  let lock=null,keepLock=false;
  try{
    const config=loadConfig(configFile);
    if(!config.requests)throw new Error('the configuration has no requests section (repository and owner_login): run ops/mac/setup.sh');
    fs.mkdirSync(config.evidenceDir,{recursive:true,mode:0o700});
    const stateFile=path.join(config.evidenceDir,'requests-state.json');
    const logFile=path.join(config.evidenceDir,'requests.log');
    const log=line=>fs.appendFileSync(logFile,`${new Date().toISOString()} ${line}\n`,{mode:0o600});
    const gh=ghClient({repository:config.requests.repository});
    const runRequest=options=>runFromConfig({config,...options,log});
    lock=path.join(config.evidenceDir,'requests.lock');
    if(mode==='run'){
      // Started by --once --detach, which already holds the lock for this process; by hand, take it.
      if(process.env.POOL_PLATFORM_REQUEST_LOCK_HANDED_OVER==='1')handOver(lock);
      else if(!acquireLock(lock)){lock=null;report({status:'busy'});process.exit(EXIT.PASS)}
      const result=await runClaimed({number,ownerLogin:config.requests.owner_login,gh,runRequest,stateFile,log});
      report({status:result.ran?'done':'refused',request:number,result:result.result??null});
    }else{
      // A heartbeat for the Mac setup: when the maintenance hook last ran this check.
      fs.writeFileSync(path.join(config.evidenceDir,'requests-last-check'),`${new Date().toISOString()}\n`,{mode:0o600});
      if(!acquireLock(lock)){lock=null;report({status:'busy'});process.exit(EXIT.PASS)}
      const startWorker=detach?async issue=>{
        const out=fs.openSync(logFile,'a',0o600);
        const child=spawn(process.execPath,[fileURLToPath(import.meta.url),'--run',String(issue),'--config',configFile],
          {detached:true,stdio:['ignore',out,out],env:{...process.env,POOL_PLATFORM_REQUEST_LOCK_HANDED_OVER:'1'}});
        child.unref();
        fs.closeSync(out);
        keepLock=true;
      }:null;
      const result=await pollOnce({ownerLogin:config.requests.owner_login,gh,runRequest,startWorker,stateFile,log});
      report({status:result.started?'started':result.ran?'done':'idle',request:result.started??result.ran??null,result:result.result??null,answered:result.answered});
    }
  }catch(error){
    report({status:'error',reason:scrubForGitHub(error.message)});
    process.exitCode=EXIT.FAIL;
  }finally{
    if(lock&&!keepLock)fs.rmSync(lock,{force:true});
  }
}
