#!/usr/bin/env node
// One interactive setup of this Mac for G2 and W1, safe to run again (ops/release/MAC-SETUP.md has the one command).
// Started by ops/mac/setup.sh, which has already put Homebrew, node, gh, age and the PostgreSQL 18 client in place.
//
// Every step looks first and changes only what is missing or out of date; a second run reports and changes nothing.
// It pauses only for: a GitHub sign-in (if gh is not signed in), the keeper's age PUBLIC key (once), Docker Desktop's
// first start, and the backup role's password (pasted, or set anew only if you type the authorization, with the
// neondb_owner password). It never creates the backup role or changes its privileges: the role was created on
// 2026-11-28 with the reviewed backup-role.sql, and its updates after W3 and C3 are made the same way, outside this
// setup, which only reports when one is due. It never performs a production export: that stays behind the hold.
//
//   steps: checkout · tools · GitHub · W1 configuration · G2 browser tools · Docker · readiness · rehearsal
//          (both shapes, once per version) · phone requests (the maintenance hook's task) · production access
//          (the backup role's password on this Mac) · G2 run (offered) · summary
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {PRODUCTION,STORE_FOLDER,detectPgBin,detectStoreFolder,dockerEndpoint,holdDecision,loadConfig,
  passFileStatus,productionSourceEnv,readHoldWithGh,readTargetFacts,readiness,run,runFromConfig,setup as writeConfig,
  summaryLines,targetProblems} from '../backup/commercial-backup.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const appDir=path.resolve(here,'../..');
export const PLAYWRIGHT_VERSION='1.63.0';
export const AUTHORIZE_PASSWORD='authorize-backup-password';
export const TASK_NAME='commercial-backup-requests';
export const SCHEDULE_LABEL='com.smokke.maintenance.monitor-path';
const RECIPIENT=/^age1[0-9a-z]{58}$/;

export const pathsFor=home=>({
  config:path.join(home,'.config','pool-platform','commercial-backup.json'),
  state:path.join(home,'.config','pool-platform','mac-setup-state.json'),
  tasks:path.join(home,'.config','smokke-maintenance','tasks.d'),
  task:path.join(home,'.config','smokke-maintenance','tasks.d',TASK_NAME),
  g2:path.join(home,'g2-playwright'),
  pgpass:path.join(home,'.pgpass'),
  launchAgents:path.join(home,'Library','LaunchAgents')
});

// --- terminal ----------------------------------------------------------------------------------------------------
// Questions read whole lines; on a terminal a hidden answer is typed without echo (stty), elsewhere (tests) it is
// simply the next line.
export function makeIO({input=process.stdin,output=process.stdout}={}){
  const lines=[],waiting=[];
  let closed=false;
  const rl=readline.createInterface({input,terminal:false});
  rl.on('line',line=>{const next=waiting.shift();if(next)next(line);else lines.push(line)});
  rl.on('close',()=>{closed=true;for(const next of waiting.splice(0))next(null)});
  const nextLine=()=>new Promise(resolve=>{if(lines.length)resolve(lines.shift());else if(closed)resolve(null);else waiting.push(resolve)});
  const say=text=>output.write(`${text}\n`);
  return{
    say,
    async ask(question){output.write(`${question} `);const answer=await nextLine();if(!input.isTTY)output.write('\n');return(answer??'').trim()},
    async askHidden(question){
      output.write(`${question} `);
      const tty=input.isTTY&&spawnSync('stty',['-echo'],{stdio:['inherit','ignore','ignore']}).status===0;
      try{return(await nextLine()??'').trim()}finally{if(tty)spawnSync('stty',['echo'],{stdio:['inherit','ignore','ignore']});output.write('\n')}
    },
    close(){rl.close()}
  };
}

// --- small helpers -----------------------------------------------------------------------------------------------
const readJson=file=>{try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch{return null}};
const writePrivate=(file,text,mode=0o600)=>{fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});fs.writeFileSync(file,text,{mode});fs.chmodSync(file,mode)};
const has=(command,env)=>spawnSync(command,['--version'],{env,stdio:'ignore'}).status===0;
const which=(command,env)=>{const out=spawnSync('/bin/sh',['-c',`command -v "$1"`,'sh',command],{env,encoding:'utf8'});return out.status===0?out.stdout.trim():null};
const gitHead=()=>{const out=spawnSync('git',['-C',appDir,'rev-parse','HEAD'],{encoding:'utf8'});return out.status===0?out.stdout.trim():null};
const sh=value=>`'${String(value).replace(/'/g,`'\\''`)}'`;

// The Commercial request check, as a maintenance-hook task: fixed absolute paths, nothing from the environment.
export function taskScript({node=process.execPath,script=path.join(appDir,'ops/backup/backup-requests.mjs'),config}){
  return`#!/bin/sh
# Managed by pool-platform ops/mac/setup.sh: the Commercial backup request check, run by the Smokke maintenance hook
# (smokke-dashboard ops/mac-runner-integration, "Owner tasks"). Rerunning the setup rewrites it; delete it to stop.
exec ${sh(node)} ${sh(script)} --once --detach --config ${sh(config)}
`;
}
// The monitor path's schedule, only for a Mac that has no maintenance runner at all (see the phone step).
export function schedulePlist({wrapper,logFile}){
  const xml=value=>String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  return`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${SCHEDULE_LABEL}</string>
  <key>ProgramArguments</key><array><string>/bin/sh</string><string>${xml(wrapper)}</string></array>
  <key>StartInterval</key><integer>900</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>LowPriorityIO</key><true/>
  <key>StandardOutPath</key><string>${xml(logFile)}</string>
  <key>StandardErrorPath</key><string>${xml(logFile)}</string>
</dict>
</plist>
`;
}
// What the Mac already schedules that belongs to the Smokke maintenance runner: launchd jobs and crontab lines.
export function findRunner({home,env}){
  const found=[];
  for(const dir of [path.join(home,'Library','LaunchAgents'),'/Library/LaunchAgents','/Library/LaunchDaemons']){
    let names=[];
    try{names=fs.readdirSync(dir).filter(name=>name.endsWith('.plist'))}catch{continue}
    for(const name of names){
      if(name===`${SCHEDULE_LABEL}.plist`)continue;
      let text='';
      try{text=fs.readFileSync(path.join(dir,name),'utf8')}catch{continue}
      if(/smokke|cloud_monitor_fallback|runner-hook/i.test(text))found.push({where:path.join(dir,name),callsHook:/runner-hook/.test(text)});
    }
  }
  const cron=spawnSync('crontab',['-l'],{env,encoding:'utf8'});
  if(cron.status===0)for(const line of cron.stdout.split('\n'))
    if(!line.startsWith('#')&&/smokke|cloud_monitor_fallback|runner-hook/i.test(line))found.push({where:'crontab',callsHook:/runner-hook/.test(line)});
  return found;
}
// ~/.pgpass with exactly one line for the backup role on the production endpoint; other lines are kept as they are.
// libpq's escaping: a backslash or a colon in the password is preceded by a backslash.
export const passKey=`${PRODUCTION.host}:${PRODUCTION.port}:${PRODUCTION.database}:${PRODUCTION.role}:`;
export function writePassLine(file,password){
  if(typeof password!=='string'||password.length<8||password.length>256||/[\x00-\x1f\x7f]/.test(password))throw new Error('unexpected password format');
  let lines=[];
  try{lines=fs.readFileSync(file,'utf8').split('\n').filter(line=>line&&!line.startsWith(passKey))}catch{/* new file */}
  lines.push(`${passKey}${password.replace(/[\\:]/g,'\\$&')}`);
  writePrivate(file,`${lines.join('\n')}\n`);
}

// --- the steps ---------------------------------------------------------------------------------------------------
export async function runSetup({io,env=process.env,home=env.HOME||os.homedir(),platform=env.POOL_PLATFORM_SETUP_PLATFORM||process.platform,
  readHold=()=>readHoldWithGh({env}),now=()=>new Date(),options={}}){
  const P=pathsFor(home);
  const state=readJson(P.state)??{version:1};
  const saveState=()=>writePrivate(P.state,`${JSON.stringify(state,null,1)}\n`);
  const results=[];
  const report=(step,status,detail)=>{results.push({step,status,detail});io.say(`${{ok:'  ✓',changed:'  +',waiting:'  …',failed:'  ✗',skipped:'  -'}[status]} ${step}: ${detail}`)};
  io.say('Pool Platform Mac setup (G2 and W1). Safe to run again: it only adds or updates what is missing.');

  // checkout
  const commit=gitHead();
  report('checkout',commit?'ok':'failed',commit?`${path.relative(home,appDir)||appDir} at ${commit.slice(0,7)}`:'not a git checkout');

  // tools
  const missing=['gh','age','age-keygen','tar','git'].filter(command=>!which(command,env));
  let pgBin=null;
  try{pgBin=await detectPgBin(env)}catch(error){missing.push(`PostgreSQL 18 client (${error.message})`)}
  report('tools',missing.length?'failed':'ok',missing.length?`missing: ${missing.join(', ')} (run ops/mac/setup.sh, which installs them)`:
    `node ${process.version}, gh, age, PostgreSQL client in ${pgBin??'PATH'}`);

  // GitHub sign-in (the one gh the Mac already uses; nothing else is stored)
  let login=null;
  const whoAmI=()=>{const out=spawnSync('gh',['api','user','--jq','.login'],{env:{...env,GH_PROMPT_DISABLED:'1'},encoding:'utf8'});return out.status===0?out.stdout.trim():null};
  login=whoAmI();
  if(!login&&!missing.includes('gh')){
    io.say('    GitHub: sign in when the browser opens (gh auth login).');
    spawnSync('gh',['auth','login','--web','--git-protocol','https'],{env,stdio:'inherit'});
    login=whoAmI();
  }
  report('GitHub',login?'ok':'failed',login?`signed in as ${login}`:'not signed in: run gh auth login, then this setup again');

  // W1 configuration: public key and folder paths only
  let config=null;
  try{config=loadConfig(P.config)}catch{config=null}
  if(config&&login&&config.requests?.owner_login!==login&&!options.keepConfig){
    io.say(`    the configuration answers requests from ${config.requests?.owner_login??'nobody'}; this Mac is signed in as ${login}: updating.`);
    config=null;
  }
  if(config){
    report('W1 configuration','ok',`keeper ${config.keeperRecipients[0].slice(0,12)}…, store "${STORE_FOLDER}", evidence ${path.relative(home,config.evidenceDir)}`);
  }else{
    const previous=readJson(P.config);
    let keeper=previous?.keeper_age_recipients?.[0]??null;
    for(let attempt=0;!RECIPIENT.test(keeper??'')&&attempt<3;attempt++){
      const answer=await io.askHidden('Paste the keeper\'s age PUBLIC key (age1…; the key whose private half you keep away from this Mac):');
      if(/AGE-SECRET-KEY-/i.test(answer)){io.say('    That is a PRIVATE key: it is not used or kept. Paste the public key (age1…) instead.');keeper=null;continue}
      keeper=answer;
      if(!RECIPIENT.test(keeper))io.say('    An age public key starts with age1 and has 62 characters.');
    }
    let store=previous?.store_dir&&fs.existsSync(previous.store_dir)?previous.store_dir:null;
    if(!store){
      const found=detectStoreFolder(home);
      if(found.length===1)store=found[0];
      else store=await io.ask(`Found ${found.length} folders named "${STORE_FOLDER}" in Google Drive for desktop. Type the full path of the right one:`);
    }
    try{
      if(!RECIPIENT.test(keeper??''))throw new Error('no keeper public key was given');
      await writeConfig({keeper,store,pgBin,ownerLogin:login,file:P.config,force:true,env:{...env,HOME:home}});
      config=loadConfig(P.config);
      report('W1 configuration','changed',`written (keeper ${keeper.slice(0,12)}…, store "${STORE_FOLDER}", requests from ${login})`);
    }catch(error){report('W1 configuration','failed',error.message)}
  }

  // G2's browser tools, beside the application
  const pwPackage=readJson(path.join(P.g2,'node_modules','playwright','package.json'));
  if(pwPackage?.version!==PLAYWRIGHT_VERSION){
    const install=spawnSync('npm',['install','--prefix',P.g2,'--no-save','--no-audit','--no-fund','--ignore-scripts',`playwright@${PLAYWRIGHT_VERSION}`],{env,stdio:['ignore','ignore','pipe'],encoding:'utf8'});
    if(install.status!==0)report('G2 browser tools','failed',`npm install playwright@${PLAYWRIGHT_VERSION} failed`);
  }
  if(readJson(path.join(P.g2,'node_modules','playwright','package.json'))?.version===PLAYWRIGHT_VERSION){
    const browsers=spawnSync(path.join(P.g2,'node_modules','.bin','playwright'),['install','chromium'],{env,stdio:['ignore','ignore','pipe'],encoding:'utf8'});
    const loads=spawnSync(process.execPath,['-e',"require('playwright')"],{env:{...env,NODE_PATH:path.join(P.g2,'node_modules')},stdio:'ignore'}).status===0;
    report('G2 browser tools',browsers.status===0&&loads?(pwPackage?.version===PLAYWRIGHT_VERSION?'ok':'changed'):'failed',
      browsers.status===0&&loads?`playwright ${PLAYWRIGHT_VERSION} and Chromium in ~/${path.relative(home,P.g2)}`:'Chromium could not be installed');
  }

  // Docker Desktop, for the restore drill
  let dockerReady=false;
  try{await dockerEndpoint(env);dockerReady=true}catch{/* not running */}
  if(!dockerReady&&platform==='darwin'&&fs.existsSync('/Applications/Docker.app')){
    io.say('    starting Docker Desktop (accept its prompts if it shows any)…');
    spawnSync('open',['-a','Docker'],{env,stdio:'ignore'});
    for(let waited=0;!dockerReady&&waited<180;waited+=5){
      spawnSync('sleep',['5']);
      try{await dockerEndpoint(env);dockerReady=true}catch{/* still starting */}
    }
  }
  report('Docker',dockerReady?'ok':'waiting',dockerReady?'Docker Desktop is running on its local socket':
    'Docker Desktop is not running (install it from docker.com if it is missing); the rehearsal waits for it');

  // readiness (connects to no database)
  if(config){
    const lines=await readiness({config,env,readHold});
    const pending=lines.filter(line=>!line.ok).map(line=>line.name);
    report('readiness',pending.every(name=>name==='~/.pgpass')?'ok':'waiting',pending.length?`pending: ${pending.join(', ')}`:'everything W1 needs is in place');
  }

  // rehearsal: both shapes, once for each version of the tooling
  const tool=name=>spawnSync(name,['--version'],{env,encoding:'utf8'}).stdout.trim().split('\n')[0];
  const rehearsalKey=crypto.createHash('sha256').update(JSON.stringify([commit,tool(pgBin?path.join(pgBin,'pg_dump'):'pg_dump'),tool('age'),config?.drill?.image])).digest('hex');
  if(state.rehearsal?.key===rehearsalKey&&state.rehearsal.result==='PASS'&&!options.rehearseAgain){
    report('rehearsal','ok',`passed ${state.rehearsal.at.slice(0,16).replace('T',' ')} UTC for this version (today's schema and the final schema after W3 and C3)`);
  }else if(config&&dockerReady){
    io.say('    rehearsing on synthetic data in a throwaway PostgreSQL 18 (a few minutes the first time)…');
    const outcome=await runFromConfig({config,mode:'rehearsal',env,log:line=>io.say(`      ${line.trim()}`)});
    state.rehearsal={key:rehearsalKey,result:outcome.result,at:now().toISOString(),evidence:outcome.parts?.map(part=>part.evidenceFile)??[outcome.evidenceFile]};
    saveState();
    report('rehearsal',outcome.result==='PASS'?'changed':'failed',outcome.result==='PASS'?'PASS: the W1 export as production is today, and the final schema after W3 and C3':
      `${outcome.result}: ${summaryLines(outcome).filter(line=>/FAIL|REFUSED|TARGET|HOLD/.test(line)).slice(-1)[0]?.trim()??'see the evidence file'}`);
  }else{
    report('rehearsal','waiting',config?'waits for Docker Desktop':'waits for the W1 configuration');
  }

  // phone requests: a task of the existing maintenance hook; a schedule only where no maintenance runner exists
  if(config?.requests){
    const content=taskScript({config:P.config});
    const before=fs.existsSync(P.task)?fs.readFileSync(P.task,'utf8'):null;
    fs.mkdirSync(P.tasks,{recursive:true,mode:0o700});
    fs.chmodSync(P.tasks,0o700);fs.chmodSync(path.dirname(P.tasks),0o700);
    if(before!==content)writePrivate(P.task,content,0o700);
    const runner=findRunner({home,env});
    const heartbeat=fs.statSync(path.join(config.evidenceDir,'requests-last-check'),{throwIfNoEntry:false});
    const minutes=heartbeat?Math.round((now().getTime()-heartbeat.mtimeMs)/60000):null;
    const live=minutes!==null&&minutes<=30;
    const scheduleFile=path.join(P.launchAgents,`${SCHEDULE_LABEL}.plist`);
    let detail,status=before===content?'ok':'changed';
    if(live)detail=`registered with your maintenance runner; last check ${minutes} minute(s) ago`;
    else if(runner.some(entry=>entry.callsHook))detail='registered; your maintenance runner calls the hook (about every 15 minutes)';
    else if(runner.length){
      status='waiting';
      detail=`task installed; your maintenance runner (${runner[0].where}) does not call the maintenance hook yet. Add its one line to the runner's monitor path (smokke-dashboard docs/MAC_RUNNER_INTEGRATION.md); requests wait until then`;
    }else if(fs.existsSync(scheduleFile)){
      detail='registered; no maintenance runner exists here, so this setup schedules the monitor path (every 15 minutes)';
    }else if(platform==='darwin'&&!options.noSchedule){
      const scheduled=await scheduleMonitorPath({home,env,login,io});
      status=scheduled.ok?'changed':'waiting';
      detail=scheduled.detail;
    }else{
      status='waiting';detail='task installed; no maintenance runner found and none scheduled here';
    }
    report('phone requests',status,detail);
  }else report('phone requests','waiting','waits for the W1 configuration');

  // the production backup role: read-only checks; any change only with typed authorization
  if(config)await productionAccess({config,env,home,io,report,state,saveState,now,options});

  // G2, offered (it needs your sign-ins)
  if(state.g2?.result==='PASS')report('G2','ok',`passed ${state.g2.at.slice(0,10)} (report ${state.g2.report})`);
  else if(options.offerG2!==false&&(await io.ask('Run G2 now? It takes about 10 minutes: the Netlify team login and three sign-ins with e-mailed codes. [y/N]')).toLowerCase()==='y'){
    const evidence=path.join(home,'pool-backups','g2',now().toISOString().replace(/[:.]/g,'-').slice(0,19));
    const g2=spawnSync(process.execPath,[path.join(appDir,'tests/e2e/hosted-workspace-acceptance.mjs'),'--evidence',evidence],
      {env:{...env,NODE_PATH:path.join(P.g2,'node_modules')},stdio:'inherit',cwd:appDir});
    const result=g2.status===0?'PASS':g2.status===2?'BLOCKED':'FAIL';
    state.g2={result,at:now().toISOString(),report:path.join(evidence,'report.md')};saveState();
    report('G2',result==='PASS'?'changed':'failed',`${result}; report ${path.join(evidence,'report.md')}`);
  }else report('G2','waiting','not run yet: run this setup again and answer y, when you have ten minutes');

  // summary
  let hold='unknown';
  try{const decision=holdDecision(await readHold(),now());hold=decision.authorized?`AUTHORIZED (${decision.reason})`:`HOLD (${decision.reason})`}catch{/* unreadable */}
  io.say('');
  io.say(`Production export: ${hold}. Nothing in this setup exports; an export needs the hold lifted and a request.`);
  const open=results.filter(result=>result.status==='waiting'||result.status==='failed');
  io.say(open.length?`Still open: ${open.map(result=>result.step).join(', ')}. Run the same command again after dealing with them.`:'Everything is set up.');
  return{results,state};
}

// No maintenance runner exists on this Mac: the hook needs its monitor path, which this schedules (the hook then runs
// the existing helpers in observation mode and the owner tasks). Never done where a runner exists.
async function scheduleMonitorPath({home,env,login,io}){
  const dashboard=path.join(home,'pool-platform-ops','smokke-dashboard');
  const hookFile=path.join(dashboard,'ops','mac-runner-integration','runner-hook.example.sh');
  if(!fs.existsSync(path.join(dashboard,'.git'))){
    const clone=spawnSync('gh',['repo','clone','r88510179-collab/smokke-dashboard',dashboard,'--','--quiet'],{env,stdio:['ignore','ignore','pipe']});
    if(clone.status!==0)return{ok:false,detail:'no maintenance runner here, and the dashboard repository (which holds the hook) could not be cloned'};
  }else spawnSync('git',['-C',dashboard,'pull','--quiet','--ff-only'],{env,stdio:'ignore'});
  // The hook's owner-task step is on main once the dashboard change is published; until then, on its branch.
  if(!/run_tasks/.test(fs.existsSync(hookFile)?fs.readFileSync(hookFile,'utf8'):'')){
    spawnSync('git',['-C',dashboard,'fetch','--quiet','origin','ccr-f3d65e2c-j6t9zd'],{env,stdio:'ignore'});
    spawnSync('git',['-C',dashboard,'checkout','--quiet','FETCH_HEAD','--','ops/mac-runner-integration/runner-hook.example.sh'],{env,stdio:'ignore'});
  }
  if(!/run_tasks/.test(fs.existsSync(hookFile)?fs.readFileSync(hookFile,'utf8'):''))return{ok:false,detail:'the maintenance hook with owner tasks is not available yet'};
  const stateDir=path.join(home,'.local','state','smokke-maintenance');
  const markers=path.join(home,'.local','state','smokke-maintenance-hook');
  fs.mkdirSync(stateDir,{recursive:true,mode:0o700});fs.chmodSync(stateDir,0o700);
  const python=spawnSync('/bin/sh',['-c','command -v python3'],{env,encoding:'utf8'}).stdout.trim()||'/usr/bin/python3';
  const wrapper=path.join(home,'.config','smokke-maintenance','monitor-path.sh');
  writePrivate(wrapper,`#!/bin/sh
# Managed by pool-platform ops/mac/setup.sh, only because this Mac has no Smokke maintenance runner: the runner's
# monitor path, every 15 minutes. Observation only (no notifier, no dispatch); remove with launchctl bootout.
PATH=${sh(env.PATH||'/usr/bin:/bin')}
SMOKKE_STATE_DIR=${sh(stateDir)}
SMOKKE_MONITOR_HELPER=${sh(path.join(dashboard,'ops','cloud-monitor-fallback','cloud_monitor_fallback.py'))}
SMOKKE_EVIDENCE_HELPER=${sh(path.join(dashboard,'ops','backup-evidence','backup_evidence.py'))}
SMOKKE_HOOK_MARKER_DIR=${sh(markers)}
SMOKKE_PYTHON=${sh(python)}
export PATH SMOKKE_STATE_DIR SMOKKE_MONITOR_HELPER SMOKKE_EVIDENCE_HELPER SMOKKE_HOOK_MARKER_DIR SMOKKE_PYTHON
/bin/sh ${sh(hookFile)} || true
exit 0
`,0o700);
  const plist=path.join(home,'Library','LaunchAgents',`${SCHEDULE_LABEL}.plist`);
  writePrivate(plist,schedulePlist({wrapper,logFile:path.join(home,'Library','Logs','smokke-maintenance-monitor-path.log')}),0o644);
  const domain=`gui/${typeof process.getuid==='function'?process.getuid():''}`;
  spawnSync('launchctl',['bootout',domain,plist],{env,stdio:'ignore'});
  const loaded=spawnSync('launchctl',['bootstrap',domain,plist],{env,stdio:'ignore'}).status===0;
  return loaded?{ok:true,detail:`no maintenance runner exists here: scheduled the maintenance hook's monitor path every 15 minutes (observation only), which runs the request check${login?` for ${login}`:''}`}
    :{ok:false,detail:'the monitor path could not be loaded with launchctl'};
}

// Production access: the backup role's password on this Mac. Read-only checks first (catalogs only, as the backup
// role); a password is written to ~/.pgpass only after it has been seen to work. This never creates the role and never
// changes what it may do. The one production change it can make, setting a new password for the existing role, needs
// the typed authorization and the owner password.
export async function productionAccess({config,env,home,io,report,state,saveState,now,options,readFacts=readTargetFacts}){
  const step='production access';
  const expected={kind:'production',role:PRODUCTION.role,database:PRODUCTION.database};
  const check=async passFile=>{
    const facts=await readFacts({binDir:config.binDir,env:productionSourceEnv({...env,HOME:home,...(passFile?{PGPASSFILE:passFile}:{})})});
    return{facts,problems:targetProblems(facts,expected)};
  };
  const updateDue=problems=>problems.length>0&&problems.every(problem=>/cannot read|added after/.test(problem));
  const settle=({problems},changed)=>{
    if(!problems.length){
      state.production={access:'ready',at:now().toISOString()};saveState();
      return report(step,changed?'changed':'ok',`${changed?'the password works and is in ~/.pgpass; ':''}the target checks pass as ${PRODUCTION.role} (catalogs only, no row read)`);
    }
    if(updateDue(problems)){
      state.production={access:'update-due',at:now().toISOString()};saveState();
      return report(step,'waiting',`the backup role needs its update after W3 or C3: run the reviewed backup-role.sql again (as for its creation; it keeps the password). ${problems.join('; ')}`);
    }
    return report(step,'failed',`the target checks fail: ${problems.join('; ')}`);
  };
  const pass=passFileStatus({...env,HOME:home});
  let failure=null;
  if(pass.ok){
    try{return settle(await check(null),false)}catch(error){failure=error.message}
  }
  io.say(`    Production: ${pass.ok?`connecting as ${PRODUCTION.role} failed (${failure}).`:`${PRODUCTION.role} exists in production; this Mac does not have its password yet.`}`);
  const choice=options.passwordChoice??await io.ask('    [1] paste its password (from the Neon Console: Roles, Reset password)  [2] set a new password from this Mac  [Enter] later:');
  if(choice==='1'){
    const password=await io.askHidden(`    Password for ${PRODUCTION.role} (hidden; checked before it is kept):`);
    return verifyAndKeep({password,check,home,io,report,settle,step});
  }
  if(choice==='2'){
    io.say(`    This changes Commercial production: only the password of the existing role ${PRODUCTION.role}; never its privileges.`);
    const answer=options.authorization??await io.ask(`    Type ${AUTHORIZE_PASSWORD} to authorize it now, or press Enter to leave it for later:`);
    if(answer!==AUTHORIZE_PASSWORD)return report(step,'waiting','not changed: a new password needs your authorization (run this setup again)');
    const owner=await io.askHidden('    neondb_owner password (from the Neon Console; used for this change only, never stored):');
    if(!owner)return report(step,'waiting','no owner password was given; nothing changed');
    const ownerEnv={PATH:env.PATH,HOME:home,PGHOST:PRODUCTION.host,PGPORT:PRODUCTION.port,PGDATABASE:PRODUCTION.database,PGUSER:'neondb_owner',
      PGPASSWORD:owner,PGSSLMODE:'verify-full',PGSSLROOTCERT:'system',PGCONNECT_TIMEOUT:'30',PGAPPNAME:'pool-platform-mac-setup'};
    const psql=config.binDir?path.join(config.binDir,'psql'):'psql';
    try{
      // Only a role that is exactly what backup-role.sql creates gets a password; one that is missing is not created.
      const shape=(await run(psql,['-X','-q','-A','-t','-v','ON_ERROR_STOP=1','-c',`SELECT count(*) FROM pg_roles r WHERE r.rolname='${PRODUCTION.role}'
        AND r.rolcanlogin AND r.rolbypassrls AND NOT r.rolinherit AND NOT r.rolsuper AND NOT r.rolcreatedb AND NOT r.rolcreaterole
        AND NOT r.rolreplication AND NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid)`],{env:ownerEnv,timeoutMs:60000})).stdout.trim();
      if(shape!=='1')return report(step,'failed',`${PRODUCTION.role} is not in production as backup-role.sql creates it; nothing changed (this setup never creates it)`);
      // A new password, made here and never shown: set over TLS as the owner (as the Pool Alerts release does for its
      // sender role), then checked, then kept only in ~/.pgpass.
      const fresh=crypto.randomBytes(24).toString('hex');
      await run(psql,['-X','-q','-v','ON_ERROR_STOP=1','-f','-'],{env:ownerEnv,input:`ALTER ROLE ${PRODUCTION.role} PASSWORD '${fresh}';\n`,timeoutMs:60000});
      return verifyAndKeep({password:fresh,check,home,io,report,settle,step});
    }catch(error){
      return report(step,'failed',`not changed: ${error.message.replace(/password[^\s]*/gi,'password')}`);
    }
  }
  return report(step,'waiting',`not set up: this Mac needs the password of ${PRODUCTION.role} (run this setup again)`);
}
// The candidate password goes into a private temporary password file; only when the backup role connects with it,
// and the target checks run, does it replace the line in ~/.pgpass. It is never printed.
async function verifyAndKeep({password,check,home,io,report,settle,step}){
  if(!password)return report(step,'waiting','no password was given; nothing written');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pool-platform-pass-'));
  try{
    const candidate=path.join(dir,'pgpass');
    writePassLine(candidate,password);
    let result;
    try{result=await check(candidate)}catch(error){
      return report(step,'failed',`that password did not work (${error.message.replace(/password[^\s]*/gi,'password')}); nothing was written`);
    }
    writePassLine(path.join(home,'.pgpass'),password);
    return settle(result,true);
  }catch(error){
    return report(step,'failed',error.message);
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  const flags=new Set(process.argv.slice(2));
  const io=makeIO();
  try{
    const {results}=await runSetup({io,options:{rehearseAgain:flags.has('--rehearse-again'),noSchedule:flags.has('--no-schedule')}});
    process.exitCode=results.some(result=>result.status==='failed')?1:0;
  }catch(error){io.say(`Setup stopped: ${error.message}`);process.exitCode=1}
  finally{io.close()}
}
