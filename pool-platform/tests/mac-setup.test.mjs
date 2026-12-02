// The one-command Mac setup (ops/mac/setup.sh, setup.mjs; ops/release/MAC-SETUP.md), without a Mac or a database:
// the command itself, the bootstrap's safety, the files it writes, how it recognises an existing maintenance runner,
// and that production is changed only behind the typed authorization. The whole setup, run twice, is exercised by
// tests/backup/commercial-backup.suite.mjs (opt-in).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {AUTHORIZE_PASSWORD,PLAYWRIGHT_VERSION,SCHEDULE_LABEL,findRunner,passKey,productionAccess,schedulePlist,taskScript,writePassLine} from '../ops/mac/setup.mjs';
import {PRODUCTION} from '../ops/backup/commercial-backup.mjs';

const appDir=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=file=>fs.readFileSync(path.join(appDir,file),'utf8');
const temp=prefix=>fs.mkdtempSync(path.join(os.tmpdir(),prefix));
const BRANCH='ccr-f3d65e2c-j6t9zd';

test('the one command parses, and fetches this repository\'s branch and runs its setup',()=>{
  const command=/```sh\n([^\n]+)\n```/.exec(read('ops/release/MAC-SETUP.md'))[1];
  for(const shell of ['bash','sh'])assert.equal(spawnSync(shell,['-n','-c',command]).status,0,shell);
  assert.ok(command.includes(`gh repo clone r88510179-collab/commercial-v1-audit-sandbox ~/pool-platform-ops -- --branch ${BRANCH}`));
  assert.ok(command.endsWith('/bin/bash ~/pool-platform-ops/pool-platform/ops/mac/setup.sh'));
  assert.ok(read('ops/mac/setup.sh').includes(`BRANCH="\${POOL_PLATFORM_OPS_BRANCH:-${BRANCH}}"`));
  assert.doesNotMatch(command,/curl|sudo|raw\.githubusercontent|token/i);
});

test('setup.sh: bash 3.2 syntax, fast-forward only, tools only when missing, no database command',()=>{
  assert.equal(spawnSync('bash',['-n',path.join(appDir,'ops/mac/setup.sh')]).status,0);
  const code=read('ops/mac/setup.sh').replace(/^\s*#.*$/gm,'');
  for(const [pattern,label] of [[/declare -A|mapfile|readarray/,'bash 4 builtins'],[/\$\{[A-Za-z_]+(,,|\^\^)/,'case changes'],[/\[\[/,'[[ ]]'],[/<<</,'here-string']])
    assert.doesNotMatch(code,pattern,label);
  assert.match(code,/merge --quiet --ff-only FETCH_HEAD/);
  assert.doesNotMatch(code,/reset --hard|checkout -f|clean -[a-z]*f|stash/,'local changes are never discarded');
  assert.doesNotMatch(code,/\bpsql\b|neondb|PGPASSWORD|sudo/);
  assert.match(code,/command -v "\$1"/,'a tool already on the Mac is kept');
});

test('G2\'s browser tools are the version the G2 runbook and runner name',()=>{
  assert.ok(read('ops/release/G2-HOSTED-WORKSPACE-ACCEPTANCE.md').includes(`playwright@${PLAYWRIGHT_VERSION}`));
  assert.ok(read('tests/e2e/hosted-workspace-acceptance.mjs').includes(`playwright@${PLAYWRIGHT_VERSION}`));
});

test('the request task runs one fixed command with quoted absolute paths',()=>{
  const dir=temp('mac-task-');
  try{
    const node=path.join(dir,'fake node');
    fs.writeFileSync(node,'#!/bin/sh\nfor a in "$@"; do printf "%s\\n" "$a"; done\n',{mode:0o755});
    const script=path.join(dir,"it's here",'backup-requests.mjs'),config=path.join(dir,'my config.json');
    const task=path.join(dir,'task');
    fs.writeFileSync(task,taskScript({node,script,config}),{mode:0o700});
    const out=spawnSync('/bin/sh',[task],{encoding:'utf8',env:{PATH:'/usr/bin:/bin',INJECTED:'$(touch /tmp/x)'}});
    assert.deepEqual(out.stdout.trim().split('\n'),[script,'--once','--detach','--config',config]);
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('~/.pgpass gets exactly one line for the backup role, escaped as libpq reads it; every other line stays; mode 600',()=>{
  const dir=temp('mac-pgpass-'),file=path.join(dir,'.pgpass');
  try{
    fs.writeFileSync(file,`other.host:5432:db:user:keep-me\n${passKey}old-password\n`,{mode:0o644});
    writePassLine(file,'npg_a:b\\c1234');
    assert.deepEqual(fs.readFileSync(file,'utf8').trim().split('\n'),['other.host:5432:db:user:keep-me',`${passKey}npg_a\\:b\\\\c1234`]);
    assert.equal(fs.statSync(file).mode&0o777,0o600);
    for(const bad of ['short','two\nlines-here','',null])assert.throws(()=>writePassLine(file,bad),/unexpected password format/);
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});

test('the monitor-path schedule (only for a Mac without a runner) is every 15 minutes, with escaped paths',()=>{
  const plist=schedulePlist({wrapper:'/Users/a&b/.config/smokke-maintenance/monitor-path.sh',logFile:'/Users/a&b/Library/Logs/x.log'});
  assert.match(plist,new RegExp(`<string>${SCHEDULE_LABEL.replace(/\./g,'\\.')}</string>`));
  assert.match(plist,/<key>StartInterval<\/key><integer>900<\/integer>/);
  assert.ok(plist.includes('/Users/a&amp;b/') && !plist.includes('a&b'));
});

test('an existing maintenance runner is recognised in launchd and crontab, and whether it calls the hook',()=>{
  const home=temp('mac-runner-'),bin=path.join(home,'bin');
  try{
    const agents=path.join(home,'Library','LaunchAgents');
    fs.mkdirSync(agents,{recursive:true});fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin,'crontab'),'#!/bin/sh\necho "*/15 * * * * /Users/x/smokke/monitor.sh"\n',{mode:0o755});
    const env={PATH:`${bin}:/usr/bin:/bin`};
    assert.deepEqual(findRunner({home,env}).map(entry=>[entry.where,entry.callsHook]),[['crontab',false]]);
    fs.writeFileSync(path.join(agents,'com.smokke.runner.plist'),'<string>/Users/x/smokke-dashboard/ops/mac-runner-integration/runner-hook.example.sh</string>');
    fs.writeFileSync(path.join(agents,'com.other.plist'),'<string>/Applications/Other.app</string>');
    fs.writeFileSync(path.join(agents,`${SCHEDULE_LABEL}.plist`),'<string>smokke</string>');
    const found=findRunner({home,env});
    assert.deepEqual(found.map(entry=>[path.basename(entry.where),entry.callsHook]),[['com.smokke.runner.plist',true],['crontab',false]],
      'the setup\'s own schedule is not mistaken for a runner');
  }finally{fs.rmSync(home,{recursive:true,force:true})}
});

test('the setup never creates the backup role or changes its privileges; a new password only behind the typed authorization',()=>{
  const code=read('ops/mac/setup.mjs').replace(/^\s*\/\/.*$/gm,'');
  assert.doesNotMatch(code,/backupRoleScript|backup-role\.sql'|CREATE ROLE|GRANT |REVOKE /,'no role creation or privilege change');
  const gate=code.indexOf('if(answer!==AUTHORIZE_PASSWORD)return');
  assert.ok(gate>0);
  for(const change of ["PGUSER:'neondb_owner'",'ALTER ROLE ${PRODUCTION.role} PASSWORD']){
    assert.equal(code.split(change).length-1,1,change);
    assert.ok(code.indexOf(change)>gate,`${change} only after the authorization`);
  }
  assert.equal(AUTHORIZE_PASSWORD,'authorize-backup-password');
  assert.doesNotMatch(code,/--production|mode:'production'/,'the setup never starts an export');
});

const quietIO=answers=>{const said=[];return{said,say:line=>said.push(line),ask:async()=>answers.shift()??'',askHidden:async()=>answers.shift()??''}};
const facts=(unreadable=[])=>({project:'fancy-brook-65396623',branch:'br-hidden-darkness-b55g0j83',endpoint:'ep-still-recipe-b5g7680z',version:'18.7',major:18,
  database:'neondb',user:'pool_platform_backup',read_only:'on',role:{login:true,bypassrls:true,superuser:false,createdb:false,createrole:false,replication:false,memberships:0},
  schemas:[{schema:'public',tables:14}],unreadable,writable:[],provider_secrets:[]});
test('production access: a pasted password is kept only once it works; a wrong one writes nothing; neither is ever printed',async()=>{
  const home=temp('mac-access-'),results=[];
  try{
    const base={config:{binDir:null},env:{PATH:'/usr/bin:/bin'},home,state:{},saveState:()=>{},now:()=>new Date(),options:{},
      report:(step,status,detail)=>results.push({step,status,detail})};
    // The stand-in for the read-only check: the backup role connects only with the right password in the given file.
    const readFacts=async({env})=>{
      const line=env.PGPASSFILE?fs.readFileSync(env.PGPASSFILE,'utf8'):fs.readFileSync(path.join(home,'.pgpass'),'utf8');
      if(!line.includes(`${passKey}right-password-123`))throw new Error('FATAL: password authentication failed for user "pool_platform_backup"');
      return facts();
    };
    const wrong=quietIO(['1','wrong-password-1']);
    await productionAccess({...base,io:wrong,readFacts});
    assert.equal(results.at(-1).status,'failed');assert.match(results.at(-1).detail,/did not work .*nothing was written/);
    assert.ok(!fs.existsSync(path.join(home,'.pgpass')));
    const right=quietIO(['1','right-password-123']);
    await productionAccess({...base,io:right,readFacts});
    assert.equal(results.at(-1).status,'changed');
    assert.equal(fs.readFileSync(path.join(home,'.pgpass'),'utf8'),`${passKey}right-password-123\n`);
    assert.equal(fs.statSync(path.join(home,'.pgpass')).mode&0o777,0o600);
    for(const line of [...wrong.said,...right.said,...results.map(r=>r.detail)])assert.ok(!/right-password|wrong-password/.test(line),line);
    assert.deepEqual(fs.readdirSync(os.tmpdir()).filter(name=>name.startsWith('pool-platform-pass-')),[],'the candidate file is gone');
    // Run again: the line works, nothing is asked.
    const again=quietIO([]);
    await productionAccess({...base,io:again,readFacts});
    assert.equal(results.at(-1).status,'ok');assert.deepEqual(again.said,[]);
    // After W3 or C3: the update is reported, never made here.
    await productionAccess({...base,io:quietIO([]),readFacts:async()=>facts(['public.pool_platform_workspace_staff'])});
    assert.equal(results.at(-1).status,'waiting');assert.match(results.at(-1).detail,/needs its update after W3 or C3: run the reviewed backup-role\.sql again/);
    // Enter: nothing changes.
    fs.rmSync(path.join(home,'.pgpass'));
    await productionAccess({...base,io:quietIO(['']),readFacts});
    assert.equal(results.at(-1).status,'waiting');assert.ok(!fs.existsSync(path.join(home,'.pgpass')));
    // A new password without the authorization: refused before any connection.
    let connected=false;
    await productionAccess({...base,io:quietIO(['2','yes']),readFacts:async()=>{connected=true;return facts()}});
    assert.equal(results.at(-1).status,'waiting');assert.match(results.at(-1).detail,/needs your authorization/);assert.equal(connected,false);
  }finally{fs.rmSync(home,{recursive:true,force:true})}
});
