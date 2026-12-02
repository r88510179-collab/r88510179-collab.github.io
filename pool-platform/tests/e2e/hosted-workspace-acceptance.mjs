#!/usr/bin/env node
// G2 / W0 — signed-in acceptance of the Commissioner Workspace on the HOSTED Commercial staging site, run by the owner.
//
//   once:  npm install --prefix "$HOME/g2-playwright" --no-save --no-audit --no-fund --ignore-scripts playwright@1.63.0
//          "$HOME/g2-playwright/node_modules/.bin/playwright" install chromium
//   then, from pool-platform/:
//          NODE_PATH="$HOME/g2-playwright/node_modules" node tests/e2e/hosted-workspace-acceptance.mjs [--evidence <dir>]
//
// A desktop is needed: browser windows open and YOU sign in there. First the Netlify team login (once), then three
// synthetic QA accounts, each with the sign-in code mailed to it. The three QA addresses are given to the run
// (--commissioner-email, --participant-email, --outsider-email, or G2_COMMISSIONER_EMAIL, G2_PARTICIPANT_EMAIL,
// G2_OUTSIDER_EMAIL; asked for at the start when missing). Each sign-in prompt in the terminal names the exact address,
// and the window's sign-in form is filled in with it: you press "Send code" and type the code mailed to it. Each window is
// then proved to be exactly that account, with its role in the pool, before anything is written (U1-U3); a window
// signed in as another account is signed out and asked again.
// It never asks for, reads or prints a code, a cookie value or a token. Addresses appear only in the terminal's sign-in
// prompts, never in results.json, report.md or report.html. Screenshots show the pages as you see them, so they can show
// the QA accounts' addresses: keep the evidence folder private.
// Every window is its own browser context with its own application session. Of the first window's cookies, only the
// staging site's own Netlify team-login cookie is carried to the others, in memory only, so you sign in to Netlify once:
// never the application's session cookie, never the cookies of other hosts (your Netlify account at app.netlify.com),
// never local or session storage. --separate-team-login carries nothing and asks you to sign in to Netlify in each window.
// Do not zoom the windows (Ctrl and + or -, Ctrl and the wheel, a pinch): the phone widths are measured at 100% zoom, and
// a zoomed window is asked to be set back (Ctrl+0) before it is measured.
//
// Target, fixed: the hosted staging site https://pool-platform-alerts-stage-20261127.netlify.app on the isolated QA
// branch br-frosty-math-bde1lr4y of Neon project shy-sea-71585123 (synthetic pools only; group sending off). Before any
// sign-in the page must name that branch's Data API, and every session token must be issued by that branch's own Auth.
// Anything else, production above all, is refused before anything is changed.
//
// Writes, on that QA branch only, and only once the three accounts are proved: one announcement (posted, then withdrawn),
// one pool role invitation (accepted, changed, removed), one entry added and renamed with a participant invitation issued
// and withdrawn, and in the capacity season one entry added, one made inactive and one made active again (it ends at 512
// counted entries, as it began). Before the checks (X0) it undoes what an earlier, interrupted run left; after them (X1)
// whatever this run wrote and did not undo itself. Audit records are append-only by design and stay.
//
// Output: <evidence>/results.json, report.md, report.html and screenshots/. Exit code 0 when every check passed, 1 when
// a check failed, 2 when none failed but one could not run (BLOCKED), 64 for a usage error, 70 when the target is refused.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import * as panel from './final-results-page.mjs';
import {ACCEPTANCE_WIDTHS,normalAddress,runWorkspaceAcceptance} from './workspace-acceptance-core.mjs';
import {APP_SESSION_COOKIE,UPSTREAM_SESSION_COOKIE} from '../../server/auth-proxy-core.mjs';

export const STAGING=Object.freeze({
  origin:'https://pool-platform-alerts-stage-20261127.netlify.app',
  project:'shy-sea-71585123',branch:'br-frosty-math-bde1lr4y',
  dataApi:'https://ep-polished-dawn-bdd4qwyw.apirest.c-8.us-east-2.aws.neon.tech/neondb/rest/v1',
  authOrigin:'https://ep-polished-dawn-bdd4qwyw.neonauth.c-8.us-east-2.aws.neon.tech',
  pool:Object.freeze({slug:'c99-p7-disposable-survivor-1103',name:'SYNTHETIC Phase 7 disposable Survivor'}),
  capacity:Object.freeze({slug:'qa-pr24-6c76b7a-capacity',name:'SYNTHETIC PR24 Capacity 6c76b7a'}),
  accounts:Object.freeze({
    commissioner:Object.freeze({title:'COMMISSIONER',label:'the BETA synthetic owner: the QA account that owns tenant c99-synthetic-beta-20261102 (its pools include "SYNTHETIC Phase 7 disposable Survivor")'}),
    participant:Object.freeze({title:'PARTICIPANT',label:'the verified synthetic PARTICIPANT with an entry in "SYNTHETIC Phase 7 disposable Survivor" and no tenant role (not the unverified account, and not the Beta owner, who also has an entry there)'}),
    outsider:Object.freeze({title:'OUTSIDER',label:'the ALPHA synthetic owner: the QA account that owns tenant c99-synthetic-alpha-20261102 and has no role in the Beta tenant'})
  })
});
export const ROLES=Object.freeze(['commissioner','participant','outsider']);
const ADDRESS=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// The three QA addresses: given by flag or environment variable, distinct, each an address. Returns the problem or null.
export function addressProblem(addresses){
  for(const role of ROLES){
    if(!addresses[role])return `the ${role}'s address is missing`;
    if(!ADDRESS.test(addresses[role]))return `the ${role}'s address is not an address`;
  }
  const seen=new Set(ROLES.map(role=>normalAddress(addresses[role])));
  return seen.size===ROLES.length?null:'two roles were given the same address';
}

// Of the first window's cookies, the ones the other windows may have: those of the staging site's own host (its Netlify
// team login), never the application's own session cookie or a cookie under Neon Auth's or Better Auth's names, and
// nothing of any other host (app.netlify.com holds the owner's Netlify account session). Values are never printed.
export function hostLoginCookies(cookies,origin){
  const host=new URL(origin).hostname;
  const ofHost=cookie=>{const domain=String(cookie.domain||'').replace(/^\./,'').toLowerCase();return domain===host};
  const application=name=>name===APP_SESSION_COOKIE||name===UPSTREAM_SESSION_COOKIE||/^__(Host|Secure)-pool-platform/i.test(name)
    ||/neon-auth|better-auth/i.test(name);
  return cookies.filter(cookie=>ofHost(cookie)&&!application(String(cookie.name)));
}
// Commercial PRODUCTION hosts: a page that names one of these is refused at once.
export const PRODUCTION_HOSTS=Object.freeze(['ep-still-recipe-b5g7680z','pool-platform-commercial-v1-app.netlify.app','fancy-brook-65396623']);
// The served platform-config.js decides whether the run may start: null when it is the staging build, else the reason.
export function targetRefusal(config){
  if(typeof config!=='string'||!config.trim())return 'the page served no platform configuration';
  if(PRODUCTION_HOSTS.some(host=>config.includes(host)))return 'the page names Commercial production';
  if(!config.includes(STAGING.dataApi))return 'the page is not built for the staging branch Data API';
  return null;
}
const USAGE=`usage: node tests/e2e/hosted-workspace-acceptance.mjs [--commissioner-email <address>] [--participant-email <address>]
       [--outsider-email <address>] [--evidence <dir>] [--browser chromium|webkit] [--sign-in-timeout <seconds>]
       [--zoom-timeout <seconds>] [--separate-team-login] [--skip-capacity]
  The three QA addresses may instead be set as G2_COMMISSIONER_EMAIL, G2_PARTICIPANT_EMAIL and G2_OUTSIDER_EMAIL;
  any still missing are asked for at the start.`;
const PLAYWRIGHT_SETUP=`Install it beside the application, once, and point NODE_PATH at it:
  npm install --prefix "$HOME/g2-playwright" --no-save --no-audit --no-fund --ignore-scripts playwright@1.63.0
  "$HOME/g2-playwright/node_modules/.bin/playwright" install chromium
  NODE_PATH="$HOME/g2-playwright/node_modules" node tests/e2e/hosted-workspace-acceptance.mjs`;

export function parseArguments(argv,env=process.env){
  const stamp=new Date().toISOString().replace(/[:.]/g,'-').slice(0,19);
  const options={evidence:path.resolve(`g2-evidence-${stamp}`),browser:'chromium',signInTimeout:900,zoomTimeout:180,separateTeamLogin:false,skipCapacity:false,
    addresses:{commissioner:env.G2_COMMISSIONER_EMAIL||null,participant:env.G2_PARTICIPANT_EMAIL||null,outsider:env.G2_OUTSIDER_EMAIL||null}};
  for(let i=0;i<argv.length;i++){
    const flag=argv[i],value=()=>{if(argv[i+1]===undefined)throw new Error(`${flag} needs a value`);return argv[++i]};
    if(flag==='--evidence')options.evidence=path.resolve(value());
    else if(flag==='--browser')options.browser=value();
    else if(flag==='--sign-in-timeout')options.signInTimeout=Number(value());
    else if(flag==='--zoom-timeout')options.zoomTimeout=Number(value());
    else if(flag==='--separate-team-login')options.separateTeamLogin=true;
    else if(flag==='--commissioner-email')options.addresses.commissioner=value();
    else if(flag==='--participant-email')options.addresses.participant=value();
    // --invitee-email was the outsider's address when its token carried none; it is the outsider's address.
    else if(flag==='--outsider-email'||flag==='--invitee-email')options.addresses.outsider=value();
    else if(flag==='--skip-capacity')options.skipCapacity=true;
    else throw new Error(`unknown argument ${flag}`);
  }
  for(const role of ROLES)if(options.addresses[role]!==null)options.addresses[role]=String(options.addresses[role]).trim();
  if(!['chromium','webkit'].includes(options.browser))throw new Error('--browser is chromium or webkit');
  if(!Number.isFinite(options.signInTimeout)||options.signInTimeout<30)throw new Error('--sign-in-timeout is a number of seconds (at least 30)');
  if(!Number.isFinite(options.zoomTimeout)||options.zoomTimeout<0)throw new Error('--zoom-timeout is a number of seconds');
  for(const role of ROLES)if(options.addresses[role]&&!ADDRESS.test(options.addresses[role]))throw new Error(`the ${role}'s address is not an address`);
  return options;
}
// Missing addresses are asked for on the terminal (they are not secrets; nothing is stored).
async function askAddresses(addresses){
  const missing=ROLES.filter(role=>!addresses[role]);
  if(!missing.length)return addresses;
  if(!process.stdin.isTTY)throw new Error(`${missing.join(', ')} address(es) missing: pass them with --${missing[0]}-email or G2_${missing[0].toUpperCase()}_EMAIL`);
  const io=readline.createInterface({input:process.stdin,output:process.stdout});
  try{
    for(const role of missing)addresses[role]=(await io.question(`Address of the ${STAGING.accounts[role].title} (${STAGING.accounts[role].label}): `)).trim();
  }finally{io.close()}
  return addresses;
}

const esc=value=>String(value).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
export function writeReports(dir,result){
  fs.writeFileSync(path.join(dir,'results.json'),`${JSON.stringify(result,null,2)}\n`);
  const {totals,checks,target}=result;
  const verdict=totals.fail?'FAIL':totals.blocked?'BLOCKED':'PASS';
  const md=[`# G2 / W0 hosted Workspace acceptance — ${verdict}`,'',
    `- Started ${result.started_at}, finished ${result.finished_at}`,
    `- Site ${target.origin} (QA branch ${target.branch} of ${target.project}); Data API ${target.dataApi}`,
    `- Browser ${result.browser}; runner commit ${result.runner.commit}`,
    `- ${totals.pass} passed, ${totals.fail} failed, ${totals.blocked} blocked, of ${checks.length}`,'',
    '| Check | Result | What | Evidence |','| --- | --- | --- | --- |',
    ...checks.map(c=>`| ${c.id} | ${c.status} | ${c.title.replace(/\|/g,'\\|')} | ${c.details.map(d=>d.replace(/\|/g,'\\|')).join('<br>')} |`),'',
    '## Screenshots','',...checks.flatMap(c=>c.screenshots.map(s=>`- ${c.id}: [${path.basename(s)}](${s})`)),''].join('\n');
  fs.writeFileSync(path.join(dir,'report.md'),md);
  const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>G2 hosted Workspace acceptance — ${verdict}</title><style>
body{font:15px/1.5 system-ui,sans-serif;margin:24px;color:#1b1f24;background:#fff}h1{font-size:22px}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #d0d7de;padding:6px 8px;vertical-align:top;text-align:left}
.PASS{color:#1a7f37;font-weight:600}.FAIL{color:#cf222e;font-weight:600}.BLOCKED{color:#9a6700;font-weight:600}
figure{display:inline-block;margin:6px}figure img{max-width:240px;border:1px solid #d0d7de}figcaption{font-size:12px}</style></head><body>
<h1>G2 / W0 hosted Workspace acceptance — <span class="${verdict}">${verdict}</span></h1>
<p>Started ${esc(result.started_at)}, finished ${esc(result.finished_at)}. Site ${esc(target.origin)} (QA branch ${esc(target.branch)}).
Browser ${esc(result.browser)}. ${totals.pass} passed, ${totals.fail} failed, ${totals.blocked} blocked, of ${checks.length}.</p>
<table><tr><th>Check</th><th>Result</th><th>What</th><th>Evidence</th></tr>
${checks.map(c=>`<tr><td>${esc(c.id)}</td><td class="${c.status}">${c.status}</td><td>${esc(c.title)}</td><td>${c.details.map(esc).join('<br>')}<br>
${c.screenshots.map(s=>`<figure><a href="${esc(s)}"><img src="${esc(s)}" alt="${esc(c.id)} ${esc(path.basename(s))}"></a><figcaption>${esc(path.basename(s))}</figcaption></figure>`).join('')}</td></tr>`).join('\n')}
</table></body></html>\n`;
  fs.writeFileSync(path.join(dir,'report.html'),html);
  return verdict;
}

// The windows of a hosted run, one browser context per role, and how a person is asked to sign each in. main() calls it
// for the staging site only; the browser suite drives it against its stand-in backend with a simulated person
// (final-results.e2e.test.mjs, "G2: the hosted runner's own windows ..."), so the code the owner runs is the code tested.
//   origin            the site; refuse(config) says why its platform configuration is not the target (null: it is)
//   signInTimeout     seconds to wait for a person; zoomTimeout: seconds to wait for a window to be set back to 100%
//   separateTeamLogin carry nothing between windows; print: where prompts go (the terminal)
export function hostedWindows({browser,origin,accounts,refuse=targetRefusal,signInTimeout=900,zoomTimeout=180,separateTeamLogin=false,
  print=console.log,contextOptions={}}){
  const wait=signInTimeout*1000;
  let teamCookies=null;
  const contexts=[],windows=new WeakMap(),numbers={};
  const windowName=role=>`window ${numbers[role]} (${accounts[role].title})`;
  // A new browser context per role: its own cookie jar, storage and application session. Only the site's own host-login
  // cookie from the first window is added to the later ones.
  const session=async role=>{
    const context=await browser.newContext({viewport:{width:1280,height:900},deviceScaleFactor:1,...contextOptions});
    contexts.push(context);
    if(teamCookies?.length&&!separateTeamLogin)await context.addCookies(teamCookies);
    await context.addInitScript(panel.countRequests);
    const page=await context.newPage();
    numbers[role]=contexts.length;
    windows.set(page,role);
    page.setDefaultTimeout(30000);
    await page.goto(`${origin}/commissioner.html`);
    // The Netlify team login comes first in a window that has none; the application's sign-in card follows it. Whichever
    // of the two application elements is SHOWN: in a plain '#authCard,#signOut' list, .first() is #signOut (it comes first
    // in the page), so waiting for it waited until someone had signed in to the application, and the session was then
    // captured with the team login (G2 of 2026-11-29: the commissioner's session reached the participant's and the
    // outsider's windows, which were never asked to sign in).
    const appShown=page.locator('#authCard:visible, #signOut:visible').first();
    // A few seconds for the page to draw its sign-in card (a window with the carried login needs no Netlify sign-in).
    await appShown.waitFor({state:'visible',timeout:Math.min(wait,8000)}).catch(()=>{});
    if(!(await appShown.isVisible().catch(()=>false))){
      print(`\n>>> ${windowName(role)}: sign in to NETLIFY (team login) if it asks; not to the application yet. Waiting up to ${signInTimeout} s.\n`);
    }
    await appShown.waitFor({state:'visible',timeout:wait});
    // Before any account signs in: the page must be built for the target and nothing else.
    const config=await page.evaluate(async()=>{const r=await fetch('/platform-config.js',{cache:'no-store'});return r.ok?await r.text():''});
    const refusal=refuse(config);
    if(refusal)throw Object.assign(new Error(`${refusal}: refused`),{refused:true});
    if(teamCookies===null){
      const all=await context.cookies();
      teamCookies=hostLoginCookies(all,origin);
      const names=[...new Set(teamCookies.map(cookie=>cookie.name))].join(', ')||'none';
      print(separateTeamLogin?'    --separate-team-login: nothing is carried to the other windows.'
        :`    Carried to the other windows: the site's own host-login cookie(s) (${names}). Not carried: the application's session, `
          +`local and session storage, and ${all.length-teamCookies.length} cookie(s) of other hosts or of the application.`);
    }
    return page;
  };
  const signIn=async(page,account,pagePath,{attempt=1,attempts=3}={})=>{
    const role=windows.get(page);
    await page.goto(`${origin}${pagePath}`);
    await page.bringToFront();
    if(await page.locator('#signOut').isVisible().catch(()=>false))return{address:null};
    await page.locator('#authCard').waitFor({state:'visible',timeout:wait});
    // The window's form gets the expected address, and the address each "Send code" press used is noted inside the page
    // (never printed or saved): it tells a mistyped address from a session that is not the address's own.
    await page.evaluate(()=>{
      window.__g2CodeSentTo=null;
      if(window.__g2Listening)return;
      window.__g2Listening=true;
      document.addEventListener('click',event=>{
        if(event.target instanceof Element&&event.target.closest('#sendCode'))window.__g2CodeSentTo=document.getElementById('email')?.value??null;
      },true);
    });
    await page.locator('#email').fill(account.email);
    print(`\n>>> ${attempt>1?`${windowName(role)} was signed in as another account, so it was signed out (sign-in ${attempt} of ${attempts}).\n    `:''}`
      +`${windowName(role)} is in front. Sign in there as:\n\n        ${account.email}\n\n`
      +`    (${account.label})\n    That address is already in the window's Email field: press "Send code", then type the code mailed to that address.\n`
      +`    Waiting up to ${signInTimeout} s.\n`);
    await page.locator('#signOut').waitFor({state:'visible',timeout:wait});
    return{address:await page.evaluate(()=>window.__g2CodeSentTo??null).catch(()=>null)};
  };
  const signOut=async page=>{
    if(!(await page.locator('#signOut').isVisible().catch(()=>false)))return;
    await page.locator('#signOut').click();
    await page.locator('#authCard').waitFor({state:'visible'});
  };
  const onZoomed=({role,message})=>print(`\n>>> ${windowName(role)} is zoomed: ${message}.\n`
    +`    Click into that window and press Ctrl+0 (zero) to set its zoom back to 100%; the run goes on by itself. Waiting up to ${zoomTimeout} s.\n`);
  const close=async()=>{teamCookies=null;await Promise.all(contexts.map(context=>context.close().catch(()=>{})))};
  return{session,signIn,signOut,onZoomed,close};
}

async function main(){
  let options;
  try{
    options=parseArguments(process.argv.slice(2));
    await askAddresses(options.addresses);
    const problem=addressProblem(options.addresses);
    if(problem)throw new Error(problem);
  }catch(error){console.error(`${error.message}\n${USAGE}`);return 64}
  let playwright;
  try{playwright=createRequire(import.meta.url)('playwright')}catch(error){
    if(error?.code!=='MODULE_NOT_FOUND')throw error;
    console.error(`Playwright was not found.\n${PLAYWRIGHT_SETUP}`);return 64;
  }
  const here=path.dirname(fileURLToPath(import.meta.url));
  let commit='unknown';
  try{commit=execFileSync('git',['rev-parse','HEAD'],{cwd:here,stdio:['ignore','pipe','ignore']}).toString().trim()}catch{}
  fs.mkdirSync(path.join(options.evidence,'screenshots'),{recursive:true});
  const accounts=Object.fromEntries(ROLES.map(role=>[role,Object.freeze({...STAGING.accounts[role],email:options.addresses[role]})]));
  // The terminal is the one place the addresses are shown: the person needs them to sign in. No saved file has them.
  console.log(`G2 hosted Workspace acceptance\nSite: ${STAGING.origin}\nBackend: QA branch ${STAGING.branch} (synthetic pools only)\nEvidence: ${options.evidence}\n`);
  console.log('Windows and the account each one is signed in as (its sign-in form is filled in with the address):');
  ROLES.forEach((role,i)=>console.log(`  window ${i+1}  ${accounts[role].title.padEnd(12)} ${accounts[role].email}`));
  console.log(`\nKeep every window at 100% zoom: no Ctrl and + or -, no Ctrl and the mouse wheel, no pinch. If the desktop does not fit
your screen, use noVNC's own scaling instead (its side menu > Settings > Scaling mode: Local scaling).\n`);
  const proxy=process.env.HTTPS_PROXY?{server:process.env.HTTPS_PROXY,bypass:'localhost,127.0.0.1'}:undefined;
  const browser=await playwright[options.browser].launch({headless:false,...(proxy?{proxy}:{})});
  const started=new Date().toISOString();
  let exitCode=1;
  const hosted=hostedWindows({browser,origin:STAGING.origin,accounts,signInTimeout:options.signInTimeout,zoomTimeout:options.zoomTimeout,
    separateTeamLogin:options.separateTeamLogin});
  const {session,signIn,signOut,onZoomed}=hosted;
  try{
    let shots=0;
    const shoot=async(page,name)=>{
      const file=path.join('screenshots',`${String(++shots).padStart(2,'0')}-${name.replace(/[^a-z0-9-]+/gi,'-')}.png`);
      await page.screenshot({path:path.join(options.evidence,file),fullPage:true});
      return file;
    };
    const result=await runWorkspaceAcceptance({session,origin:STAGING.origin,dataApi:STAGING.dataApi,expectedIssuer:STAGING.authOrigin,
      fixtures:{pool:STAGING.pool,capacity:options.skipCapacity?null:STAGING.capacity},
      accounts,signIn,signOut,expectAlertsPaused:true,widths:ACCEPTANCE_WIDTHS,shoot,log:console.log,
      expectedPixelRatio:1,zoomWaitMs:options.zoomTimeout*1000,onZoomed});
    const verdict=writeReports(options.evidence,{schema:'g2-workspace-acceptance/v2',started_at:started,finished_at:new Date().toISOString(),
      target:{origin:STAGING.origin,project:STAGING.project,branch:STAGING.branch,dataApi:STAGING.dataApi,authOrigin:STAGING.authOrigin},
      browser:`${options.browser} ${browser.version()}`,runner:{commit},totals:result.totals,checks:result.checks});
    console.log(`\n${verdict}: ${result.totals.pass} passed, ${result.totals.fail} failed, ${result.totals.blocked} blocked\nReport: ${path.join(options.evidence,'report.html')}`);
    exitCode=result.totals.fail?1:result.totals.blocked?2:0;
  }catch(error){
    console.error(`\n${error.refused?'REFUSED':'STOPPED'}: ${String(error.message).split('\n')[0]}`);
    exitCode=error.refused?70:/Timeout/.test(error.message)?2:1;
  }finally{
    await hosted.close();
    await browser.close();
  }
  return exitCode;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))process.exitCode=await main();
