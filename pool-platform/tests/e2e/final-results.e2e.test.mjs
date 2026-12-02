// Browser end-to-end checks of the commissioner final-score panel: the built page, the real same-origin Auth proxy
// and the real SQL migrations in a disposable PostgreSQL. See e2e-server.mjs for exactly what is a stand-in (Neon
// Auth and the Data API's token verification) and therefore NOT covered here.
//
//   E2E_BROWSERS=chromium,webkit   engines to run (default chromium); each needs its Playwright browser installed
//   E2E_DEVICE="iPhone 15"         optional: every context also emulates that Playwright device (user agent, touch,
//                                  mobile viewport, pixel ratio); with E2E_BROWSERS=webkit, the simulated iPhone run
//   E2E_EVIDENCE_DIR=<dir>         optional: screenshots of the panel at each width
//   E2E_HARDENING=0                leave out 20261112_final_attestation_hardening.sql (to reproduce the defects)
//   E2E_APP_DIR=<pool-platform>    build another checkout's frontend (default: this checkout)
// PostgreSQL comes from the usual PG* variables and must be a loopback or socket host. The database pool_e2e is
// DROPPED and re-created before every test.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {assertLocalDatabaseHost,DATA_API_PATH,E2E_OTP,runPsql,startE2eServer} from './e2e-server.mjs';
import {CONFIG_UNAVAILABLE,SIGN_IN_CHANGED,SIGNED_OUT_ELSEWHERE} from '../../platform-client.js';
import {SUPPORT_TEXT} from '../../pool-alerts-core.js';
import {STATIC_FILES} from '../../scripts/build.mjs';
import * as panel from './final-results-page.mjs';
import {removedRoleProbes,staffInvitationProbes,runIssuerCheck,runSignedInAcceptance,runWorkspaceRevokedCheck,summarize} from './signed-in-acceptance-core.mjs';
import {runWorkspaceAcceptance,whoAmI} from './workspace-acceptance-core.mjs';
import {hostLoginCookies,hostedWindows} from './hosted-workspace-acceptance.mjs';

const here=path.dirname(fileURLToPath(import.meta.url));
const appDir=path.resolve(process.env.E2E_APP_DIR||path.join(here,'../..'));
const hardening=process.env.E2E_HARDENING!=='0';
const database='pool_e2e';
// The browser-callable Pool Alerts RPCs, as the migration defines them: the database, not a list kept here, says which exist.
// A checkout without Pool Alerts has none, and its pages call none.
const alertsMigration=path.join(appDir,'migrations/20261127_pool_alerts.sql');
const ALERT_RPCS=new Set(fs.existsSync(alertsMigration)?[...fs.readFileSync(alertsMigration,'utf8').matchAll(/CREATE FUNCTION public\.(pool_platform_alerts_[a-z_]+)\(/g)].map(match=>match[1]):[]);
// The Pool Alerts RPC an address names (any name of that family, defined or not), or null.
const alertRpcOf=url=>{try{return /\/rpc\/(pool_platform_alerts_[a-z_]+)$/.exec(new URL(url).pathname)?.[1]??null}catch{return null}};
const adminDatabase=process.env.PGDATABASE||'postgres';
const engines=(process.env.E2E_BROWSERS||'chromium').split(',').map(x=>x.trim()).filter(Boolean);
const evidenceDir=process.env.E2E_EVIDENCE_DIR?path.resolve(process.env.E2E_EVIDENCE_DIR):null;
const playwright=createRequire(import.meta.url)('playwright');
const launchOptions=engine=>engine==='chromium' && process.env.POOL_TEST_CHROMIUM_EXECUTABLE
  ? {executablePath:process.env.POOL_TEST_CHROMIUM_EXECUTABLE} : {};
// E2E_DEVICE=<a Playwright device name, e.g. "iPhone 15">: every browser context of every check also takes that device's
// user agent, touch input, mobile viewport handling (the page's viewport meta tag) and pixel ratio. Each check keeps its own
// viewport (375, 390, 430 or 1280 CSS px), so one run covers the iPhone widths with an iPhone's browser identity. With
// E2E_BROWSERS=webkit this is the simulated iPhone run: WebKit on Linux, not Safari on an iPhone, so the physical iPhone
// checks (ops/release/README.md) still decide, and the Push API is not part of it (it has none, as a Safari tab has none).
const deviceName=process.env.E2E_DEVICE||'';
const device=deviceName?playwright.devices[deviceName]:null;
if(deviceName&&!device)throw new Error(`E2E_DEVICE names no Playwright device: ${deviceName}`);
const emulation=Object.freeze(device?{userAgent:device.userAgent,deviceScaleFactor:device.deviceScaleFactor,isMobile:device.isMobile,hasTouch:device.hasTouch}:{});
// The iPhone the WebKit-only check below simulates, whatever E2E_DEVICE says.
const SIMULATED_IPHONE='iPhone 15';
const WIDTHS=[375,390,430];
const ALPHA='E2E Alpha Pickem',BETA='E2E Beta Survivor';
const BETA_SEASON=Object.freeze({poolId:'b0000000-0000-4000-8000-000000000002',season:2026});
const week={w9:'d0000000-0000-4000-8000-000000000009',w10:'d0000000-0000-4000-8000-000000000010',
  w11:'d0000000-0000-4000-8000-000000000011',w12:'d0000000-0000-4000-8000-000000000012',
  w13:'d0000000-0000-4000-8000-000000000013',beta9:'d0000000-0000-4000-8000-000000000109'};
const games={w9:['2026_09_JAX_BAL','2026_09_CIN_ATL'],w11:['2026_11_DEN_CAR','2026_11_DET_CHI'],
  w12:['2026_12_GB_NE','2026_12_HOU_LAC'],beta9:['2026_09_KC_LV','2026_09_SEA_SF']};
const final=(away,home)=>({status:'final',away_score:away,home_score:home});
const EVIDENCE='Checked against the league game book for both games';

// ---- one-time setup: certificate, free port, build, server ---------------------------------------------------
const work=fs.mkdtempSync(path.join(os.tmpdir(),'pool-e2e-'));
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',path.join(work,'key.pem'),'-out',
  path.join(work,'cert.pem'),'-days','2','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost'],{stdio:'ignore'});
const port=await new Promise((resolve,reject)=>{
  const probe=net.createServer();
  probe.once('error',reject);
  probe.listen(0,'127.0.0.1',()=>{const {port}=probe.address();probe.close(()=>resolve(port))});
});
const origin=`https://localhost:${port}`;
execFileSync(process.execPath,['scripts/build.mjs','--out',path.join(work,'dist')],{cwd:appDir,stdio:'pipe',
  env:{...process.env,POOL_PLATFORM_MODE:'live',POOL_PLATFORM_DATA_URL:`${origin}${DATA_API_PATH}`,
    POOL_PLATFORM_DEFAULT_POOL_SLUG:'',POOL_PLATFORM_AUTH_URL:''}});

// season:false builds a backend that does not have the season standings read yet.
function resetDatabase({season=true,workspace=false,followup=true}={}){
  assertLocalDatabaseHost();
  const psql=(db,args)=>execFileSync('psql',['-X','-q','-v','ON_ERROR_STOP=1','-d',db,...args],{stdio:'pipe'});
  psql(adminDatabase,['-c',`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`]);
  psql(adminDatabase,['-c',`CREATE DATABASE ${database}`]);
  psql(database,['-v',`hardening=${hardening?1:0}`,'-v',`season=${season?1:0}`,'-f',path.join(here,'final-results-e2e-db-fixture.sql')]);
  // The pick-writing functions exactly as deployed on the QA branch, so that "a pick after the deadline is refused"
  // is answered here by the same code that answers it there.
  psql(database,['-f',path.join(here,'../fixtures/deployed/qa-submission-paths-20261112.sql')]);
  if(workspace)psql(database,['-v',`followup=${followup?1:0}`,'-f',path.join(here,'../fixtures/commissioner-workspace-schema.sql')]);
}
async function sql(text,vars={}){
  const result=await runPsql(text,{vars,database});
  assert.equal(result.code,0,result.stderr);
  return result.stdout;
}
const rows=async(text,vars)=>JSON.parse(await sql(`SELECT coalesce(jsonb_agg(to_jsonb(q)),'[]'::jsonb)::text FROM (${text}) q`,vars));
const revisions=weekId=>rows(`SELECT r.revision,r.results,r.source_sha256,r.attested_by_auth_user_id AS by,r.correction_reason,
  e.source_reference FROM public.pool_platform_week_result_revisions r
  LEFT JOIN public.pool_platform_week_result_evidence e USING (week_id,revision)
  WHERE r.week_id=:'w' ORDER BY r.revision`,{w:weekId});
// Everything attestation must never touch, as one fingerprint.
const untouched=()=>sql(`SELECT md5(string_agg(x,'|' ORDER BY x)) FROM (
  SELECT 'sub:'||md5(s::text) AS x FROM public.pool_platform_submissions s
  UNION ALL SELECT 'week:'||md5(w::text) FROM public.pool_platform_weeks w
  UNION ALL SELECT 'entry:'||md5(e::text) FROM public.pool_platform_entries e
  UNION ALL SELECT 'member:'||md5(m::text) FROM public.pool_platform_memberships m) t`);
// Seeds a revision exactly as a signed-in subject would write it: role authenticated, through the evidence RPC.
async function attestAs(subject,weekId,expected,results,reason=null){
  return JSON.parse(await sql(`BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('test.uid', :'uid', true) AS uid \\gset e2e_
SELECT public.pool_platform_attest_week_final_results_with_source(:'w'::uuid, :'rev'::integer, :'results'::jsonb,
  repeat('a',64), 'Seeded by the e2e runner as an authorized commissioner', nullif(:'reason',''))::text;
COMMIT;`,{uid:subject,w:weekId,rev:String(expected),results:JSON.stringify(results),reason:reason??''}));
}

resetDatabase();
const server=await startE2eServer({dir:path.join(work,'dist'),port,database,
  key:fs.readFileSync(path.join(work,'key.pem')),cert:fs.readFileSync(path.join(work,'cert.pem'))});
if(evidenceDir)fs.mkdirSync(evidenceDir,{recursive:true});
test.after(async()=>{await server.close();fs.rmSync(work,{recursive:true,force:true})});

// ---- page helpers --------------------------------------------------------------------------------------------
const TIMEOUT=8000;
async function signIn(page,email,pagePath='/commissioner.html'){
  await page.goto(`${origin}${pagePath}`);
  await page.locator('#email').fill(email);
  await page.locator('#sendCode').click();
  await page.locator('#otp').fill(E2E_OTP);
  await page.locator('#verifyCode').click();
  await page.locator('#signOut').waitFor({state:'visible'});
}
const openWeek=(page,weekId,pool=ALPHA)=>panel.openWeek(page,weekId,pool);
const {openPanel,fillScores,reviewAndRecord,scoreInput,press,quiet}=panel;
const shown=(page,id,pattern)=>panel.shown(page,id,pattern,TIMEOUT);
const rpc=(page,name,args,options)=>panel.rpc(page,DATA_API_PATH,name,args,options);
const attestArgs=(weekId,expected,results,reason=null)=>({p_week_id:weekId,p_expected_revision:expected,p_results:results,
  p_source_sha256:'b'.repeat(64),p_source_reference:'Direct call made by the e2e runner',p_correction_reason:reason});
const fingerprint=(reference,results)=>crypto.createHash('sha256').update(JSON.stringify({reference,results})).digest('hex');

// ---- standings ---------------------------------------------------------------------------------------------
// Turns the Pick'em fixture into a season with three consecutive played weeks (9, 10, 11): week 10's deadline and
// kickoffs move into the past, and Alice and Bob get picks for weeks 10 and 11. Week 12 stays unplayable.
const playedSeason=()=>sql(`UPDATE public.pool_platform_weeks SET deadline_at=now()-interval '60 hours',
  config=jsonb_set(config,'{games}',(SELECT jsonb_agg(jsonb_set(g,'{kickoff}',
    to_jsonb(to_char((now()-interval '50 hours') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS".000Z"'))) ORDER BY n)
    FROM jsonb_array_elements(config->'games') WITH ORDINALITY AS t(g,n)))
  WHERE id='${week.w10}';
INSERT INTO public.pool_platform_submissions(week_id,entry_id,source,submitted_by_auth_user_id,payload) VALUES
 ('${week.w10}','e0000000-0000-4000-8000-000000000001','participant','alice','{"picks":{"2026_10_BUF_MIA":"away","2026_10_DAL_NYG":"home"}}'),
 ('${week.w10}','e0000000-0000-4000-8000-000000000002','participant','bob','{"picks":{"2026_10_BUF_MIA":"home","2026_10_DAL_NYG":"home"}}'),
 ('${week.w11}','e0000000-0000-4000-8000-000000000001','participant','alice','{"picks":{"2026_11_DEN_CAR":"away","2026_11_DET_CHI":"away"}}'),
 ('${week.w11}','e0000000-0000-4000-8000-000000000002','participant','bob','{"picks":{"2026_11_DEN_CAR":"home","2026_11_DET_CHI":"away"}}');`);
const FINALS={
  w9:{'2026_09_JAX_BAL':final(20,17),'2026_09_CIN_ATL':final(10,13)},
  w9corrected:{'2026_09_JAX_BAL':final(20,27),'2026_09_CIN_ATL':final(10,13)},
  w10:{'2026_10_BUF_MIA':final(24,20),'2026_10_DAL_NYG':final(14,14)},
  w11:{'2026_11_DEN_CAR':final(7,10),'2026_11_DET_CHI':final(31,3)}
};
const cardRows=(page,card)=>page.locator(`#${card} .standings-row`).evaluateAll(items=>items.map(item=>[...item.children].map(c=>c.textContent)));
const cardStatus=(page,card,attribute,pattern)=>page.locator(`#${card} [${attribute}]`).filter({hasText:pattern}).waitFor({state:'visible',timeout:TIMEOUT});
const weekCard=(page,pattern)=>cardStatus(page,'poolStandingsCard','data-standings-status',pattern);
const seasonCard=(page,pattern)=>cardStatus(page,'seasonStandingsCard','data-season-status',pattern);
const seasonWeeks=(page,pattern)=>cardStatus(page,'seasonStandingsCard','data-season-weeks',pattern);

// ---- Commissioner Workspace ------------------------------------------------------------------------------------
const WS=Object.freeze({pool:'b0000000-0000-4000-8000-000000000001',season:'c0000000-0000-4000-8000-000000000001',
  slug:'e2e-alpha-pickem',link:'/commissioner.html?pool=e2e-alpha-pickem',
  alice:'e0000000-0000-4000-8000-000000000001',bob:'e0000000-0000-4000-8000-000000000002',unclaimed:'e0000000-0000-4000-8000-000000000003'});
// One statement as a signed-in subject, exactly as the Data API stand-in runs it.
const asSubject=(subject,statement)=>sql(`BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('test.uid', :'uid', true) AS uid \\gset e2e_
${statement};
COMMIT;`,{uid:subject});
// The commissioner gives the account a pool role, changes it, or (role null) removes it. Someone who holds no role is
// invited by address and accepts as themselves, exactly as the page does it; only a backend that has not installed pool role
// invitations (the one without the follow-up migration) still gives a first role by address.
async function setRole(subject,email,role){
  const [row]=await rows(`SELECT role,revision FROM public.pool_platform_workspace_staff WHERE pool_id='${WS.pool}' AND auth_user_id=:'u'`,{u:subject});
  const invitations=(await sql(`SELECT to_regprocedure('public.pool_platform_workspace_invite_staff(uuid,text,text,integer)') IS NOT NULL`))==='t';
  if(invitations&&role&&!row?.role){
    const invite=(await asSubject('commish_alpha',`SELECT public.pool_platform_workspace_invite_staff('${WS.pool}','${email}','${role}',168)->>'invite_id'`)).trim();
    await asSubject(subject,`SELECT public.pool_platform_workspace_accept_staff_invite('${invite}')`);
    return;
  }
  await asSubject('commish_alpha',`SELECT public.pool_platform_workspace_set_staff('${WS.pool}',${row?`'${subject}',NULL`:`NULL,'${email}'`},${role?`'${role}'`:'NULL'},${row?.revision??0})`);
}
// Everything a workspace action can write, as one fingerprint: a refused call must leave it as it was.
const workspaceState=({inviteAudit=true}={})=>sql(`SELECT md5(string_agg(x,'|' ORDER BY x)) FROM (
  SELECT 'entry:'||md5(e::text) AS x FROM public.pool_platform_entries e
  ${inviteAudit?"UNION ALL SELECT 'inviteaudit:'||md5(a::text) FROM public.pool_platform_workspace_invite_audit a":''}
  ${inviteAudit?"UNION ALL SELECT 'staffinvite:'||md5(i::text) FROM public.pool_platform_workspace_staff_invites i UNION ALL SELECT 'entrycreated:'||md5(c::text) FROM public.pool_platform_workspace_entry_created c":''}
  UNION ALL SELECT 'grant:'||md5(g::text) FROM public.pool_platform_email_invite_grants g
  UNION ALL SELECT 'staff:'||md5(s::text) FROM public.pool_platform_workspace_staff s
  UNION ALL SELECT 'staffaudit:'||md5(a::text) FROM public.pool_platform_workspace_staff_audit a
  UNION ALL SELECT 'entryaudit:'||md5(a::text) FROM public.pool_platform_workspace_entry_audit a
  UNION ALL SELECT 'sub:'||md5(s::text) FROM public.pool_platform_submissions s
  UNION ALL SELECT 'week:'||md5(w::text) FROM public.pool_platform_weeks w
  UNION ALL SELECT 'result:'||md5(r::text) FROM public.pool_platform_week_result_revisions r
  UNION ALL SELECT 'member:'||md5(m::text) FROM public.pool_platform_memberships m
  UNION ALL SELECT 'season:'||md5(s::text) FROM public.pool_platform_seasons s
  UNION ALL SELECT 'pool:'||md5(p::text) FROM public.pool_platform_pools p) t`);
const SECTIONS=['consoleCard','entriesCard','inviteCard','workspaceWeeks','workspaceResults','workspaceStaff','workspaceSettings'];
const visibleParts=(page,ids=SECTIONS)=>page.evaluate(list=>list.filter(id=>document.getElementById(id)?.getClientRects().length),ids);
const sectionLinks=page=>page.getByRole('navigation',{name:'Commissioner sections'}).getByRole('link').evaluateAll(links=>
  links.filter(link=>link.getClientRects().length).map(link=>link.textContent));
const poolOpen=(page,name=ALPHA)=>page.locator('#poolName').filter({hasText:name}).waitFor({state:'visible'});
// The page settled on something: a pool, the chooser, or the sign-in card.
const settled=async page=>{
  await page.waitForFunction(()=>['consoleCard','poolPickerCard','authCard'].some(id=>document.getElementById(id)?.getClientRects().length));
  await panel.quiet(page);
};
const rosterRowOf=(page,name)=>page.getByRole('row').filter({hasText:name});
// Every call a client that skips the page could try against the pool, with the account's own live token. Each is
// refused for an account without that authority; week_not_found, season_not_found and commissioner_required are the
// answers such an account gets for something that does not exist, too.
const DIRECT_CALLS=Object.freeze([
  ['pool_platform_commissioner_context',{p_pool_slug:WS.slug},'commissioner_required'],
  ['pool_platform_workspace_roster',{p_season_id:WS.season},'commissioner_required'],
  ['pool_platform_workspace_staff_context',{p_pool_id:WS.pool},'commissioner_required'],
  ['pool_platform_workspace_result_history',{p_week_id:week.w9},'week_not_found'],
  ['pool_platform_week_projection_snapshot',{p_week_id:week.w9},'week_not_found'],
  ['pool_platform_week_result_snapshot',{p_week_id:week.w9},'week_not_found'],
  ['pool_platform_season_standings_snapshot',{p_pool_id:WS.pool,p_season:2026},'season_not_found'],
  ['pool_platform_create_entry',{p_season_id:WS.season,p_entry_code:'DIRECT1',p_display_name:'Direct call'},'commissioner_required'],
  ['pool_platform_create_email_invite',{p_entry_id:WS.unclaimed,p_email:'outsider@e2e.invalid',p_expires_hours:168},'commissioner_required'],
  ['pool_platform_workspace_revoke_invite',{p_season_id:WS.season,p_entry_id:WS.unclaimed},'commissioner_required'],
  ['pool_platform_workspace_set_staff',{p_pool_id:WS.pool,p_user_id:null,p_email:'alice@e2e.invalid',p_role:'assistant',p_expected_revision:0},'commissioner_required'],
  ['pool_platform_workspace_invite_staff',{p_pool_id:WS.pool,p_email:'outsider@e2e.invalid',p_role:'viewer',p_expires_hours:168},'commissioner_required'],
  ['pool_platform_workspace_revoke_staff_invite',{p_pool_id:WS.pool,p_invite_id:'00000000-0000-4000-8000-000000000000'},'commissioner_required'],
  ['pool_platform_workspace_accept_staff_invite',{p_invite_id:'00000000-0000-4000-8000-000000000000'},'workspace_invite_unavailable'],
  ['pool_platform_attest_week_final_results_with_source',{p_week_id:week.w9,p_expected_revision:0,p_results:{'2026_09_JAX_BAL':final(1,0),'2026_09_CIN_ATL':final(1,0)},
    p_source_sha256:'b'.repeat(64),p_source_reference:'Direct call made by the e2e runner',p_correction_reason:null},'week_not_found'],
  ['pool_platform_submit_batch',{p_week_id:week.w10,p_source:'commissioner_import',p_items:[]},'commissioner_required'],
  ['pool_platform_submit_entry',{p_week_id:week.w10,p_entry_id:WS.unclaimed,p_source:'commissioner_manual',p_payload:{acceptance_probe:true}},'commissioner_required'],
  ['pool_platform_create_draft_week',{p_season_id:WS.season,p_week:20,p_deadline_at:new Date(Date.now()+30*86400000).toISOString(),p_opens_at:null},'commissioner_required'],
  ['pool_platform_create_season',{p_pool_id:WS.pool,p_season:2031},'commissioner_required'],
  ['pool_platform_create_pool',{p_tenant_id:'a0000000-0000-4000-8000-000000000001',p_display_name:'Direct pool',p_pool_type:'pickem'},'commissioner_required']
]);
// The entry's stale-write token as the table holds it, for a direct update attempt.
const entryToken=id=>sql(`SELECT to_jsonb(updated_at)#>>'{}' FROM public.pool_platform_entries WHERE id=:'e'`,{e:id});
async function directCalls(page,skip=[]){
  const outcomes=[];
  for(const [name,args,refusal] of DIRECT_CALLS){
    if(skip.includes(name))continue;
    const answer=await rpc(page,name,args);
    outcomes.push([name,answer.status===200?'ALLOWED':answer.message,refusal]);
  }
  if(!skip.includes('pool_platform_workspace_update_entry')){
    const update=await rpc(page,'pool_platform_workspace_update_entry',{p_season_id:WS.season,p_entry_id:WS.unclaimed,p_display_name:'Direct rename',
      p_status:'inactive',p_expected_updated_at:await entryToken(WS.unclaimed),p_reason:'Direct call made by the e2e runner'});
    outcomes.push(['pool_platform_workspace_update_entry',update.status===200?'ALLOWED':update.message,'commissioner_required']);
  }
  return outcomes;
}
const refused=outcomes=>outcomes.filter(([,got,expected])=>got!==expected).map(([name,got,expected])=>`${name}: ${got}, expected ${expected}`);

for(const engine of engines){
  let browser;
  const problems=[];
  // The engine, and the emulated device when E2E_DEVICE names one, in every check's name.
  const label=deviceName?`${engine}, ${deviceName}`:engine;
  // A fresh database and a fresh, isolated browser context for every check.
  const check=(name,body,{viewport={width:1280,height:900},season=true,workspace=false,followup=true}={})=>test(`[${label}] ${name}`,async()=>{
    resetDatabase({season,workspace,followup});
    browser??=await playwright[engine].launch(launchOptions(engine));
    const contexts=[];
    const watch=page=>{
      page.setDefaultTimeout(TIMEOUT);
      page.on('pageerror',error=>problems.push(`${name}: uncaught ${error.message}`));
      page.on('console',message=>{
        if(message.type()==='error'&&/content security policy|refused to/i.test(message.text()))problems.push(`${name}: ${message.text()}`);
      });
      return page;
    };
    // open(): a new, isolated browser context (another person). tab(page): another tab of the same session.
    const open=async(size=viewport)=>{
      const context=await browser.newContext({...emulation,viewport:size,ignoreHTTPSErrors:true,serviceWorkers:'block'});
      await context.addInitScript(panel.countRequests);
      contexts.push(context);
      return watch(await context.newPage());
    };
    const tab=async page=>watch(await page.context().newPage());
    try{await body({open,tab,page:await open()})}
    finally{await Promise.all(contexts.map(context=>context.close()))}
  });
  test.after(async()=>{await browser?.close()});

  check('Commissioner Workspace: roster edits, verified invites, scoped staff and correction history',async({page,open})=>{
    await attestAs('commish_alpha',week.w9,0,FINALS.w9);
    await attestAs('commish_alpha',week.w9,1,FINALS.w9corrected,'Home score transposed');
    await signIn(page,'commish.alpha@e2e.invalid','/commissioner.html?pool=e2e-alpha-pickem');
    await openWeek(page,week.w9);
    assert.deepEqual(await sectionLinks(page),
      ['Overview','Participants','Weeks & Picks','Results & Standings','Staff & Roles','Contest Settings']);
    const rosterRow=rosterRowOf(page,'SYNTHETIC Unclaimed');
    await rosterRow.getByRole('button',{name:'Manage SYNTHETIC Unclaimed'}).waitFor();
    await page.locator('#workspaceRosterSearch').fill('A3');
    assert.match(await page.locator('#workspaceRosterCount').textContent(),/^1 of 3/);
    await page.locator('#workspaceRosterSearch').clear();

    await page.locator('#inviteEmail').fill('alice@e2e.invalid');
    await page.locator('#createInvite').click();
    await shown(page,'inviteResult',/Invitation ready/);
    const link=new URL(await page.locator('#inviteLink').inputValue());
    assert.equal(link.pathname,'/join/e2e-alpha-pickem/e0000000-0000-4000-8000-000000000003');
    assert.deepEqual([link.search,link.hash],['','']);
    await rosterRow.getByText('Pending',{exact:true}).waitFor();
    await rosterRow.getByRole('button').click();
    await page.locator('#workspaceEntryName').fill('SYNTHETIC Renamed');
    await page.locator('#workspaceEntryStatus').selectOption('inactive');
    await page.locator('#workspaceEntryReason').fill('Participant requested a pause');
    await page.locator('#workspaceEntryPreview').click();
    await shown(page,'workspaceEntryReview',/unclaimed invite is revoked/);
    await page.locator('#workspaceEntryConfirm').click();
    await shown(page,'workspaceRosterNotice',/Participant entry updated/);
    const changed=rosterRowOf(page,'SYNTHETIC Renamed');
    await changed.getByText('Not invited',{exact:true}).waitFor();
    // The button that was pressed is gone with the editor: the keyboard continues from the entry that was changed.
    await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Manage SYNTHETIC Renamed');
    assert.equal(await page.locator('#inviteLinkWrap').isVisible(),false);
    await changed.getByRole('button').click();
    await page.locator('#workspaceEntryEditor summary').filter({hasText:'Entry change history'}).click();
    await shown(page,'workspaceEntryHistory',/Participant requested a pause/);
    await page.locator('#workspaceEntryCancel').click();

    await page.locator('#workspaceResultHistory summary').click();
    await shown(page,'workspaceResultHistoryRows',/Home score transposed/);
    assert.match(await page.locator('#workspaceResultHistoryRows').textContent(),/Revision 2[\s\S]*Revision 1/);
    // Each revision lists its scores in schedule order, whatever order the database returns their keys in.
    assert.match(await page.locator('#workspaceResultHistoryRows li').first().textContent(),/JAX Away vs BAL Home: 20–27 · CIN Away vs ATL Home: 10–13/);
    await page.locator('#workspaceStaffEmail').fill('helper@e2e.invalid');
    await page.locator('#workspaceStaffRole').selectOption('assistant');
    await page.locator('#workspaceStaffPreview').click();
    // An address is invited, never assigned: the review says nothing is granted until they sign in with it and accept.
    await shown(page,'workspaceStaffReview',/^Invite helper@e2e\.invalid as Roster assistant\. They have this role only after they sign in with that verified email address and accept the invitation/);
    // Before the invitation is confirmed, the review says that the system sends no message and that the commissioner must tell the
    // invited person; the confirmation is still waiting to be pressed.
    await shown(page,'workspaceStaffReview',/This system sends no message to them, by email or otherwise: after you create the invitation, you must tell them yourself to sign in with that email address and accept it\.$/);
    assert.equal(await page.locator('#workspaceStaffConfirm').isVisible(),true,'the confirmation is offered with the review');
    assert.equal(await page.locator('#workspaceStaffNotice').isVisible(),false,'nothing has been created yet');
    await page.locator('#workspaceStaffConfirm').click();
    await shown(page,'workspaceStaffNotice',/Invitation created for helper@e2e\.invalid\. Nothing is sent/);
    // The confirm button is hidden again; the keyboard continues from the top of the form, not from the top of the page.
    await page.waitForFunction(()=>document.activeElement?.id==='workspaceStaffPerson');
    // Nobody holds the role yet: the invitation is listed as waiting, and the person is not listed as staff.
    assert.equal(await page.locator('#workspaceStaffList').isVisible(),false);
    assert.match(await page.locator('#workspaceStaffInvites').textContent(),/^helper@e2e\.invalidRoster assistant · Waiting for them to accept · until /);
    assert.deepEqual(await rows(`SELECT auth_user_id FROM public.pool_platform_workspace_staff`),[]);

    // The helper opens a link to a pool it has no role in. It is offered the invitation, and nothing of any pool, until it accepts.
    const helper=await open();
    await signIn(helper,'helper@e2e.invalid','/commissioner.html?pool=e2e-beta-survivor');
    await shown(helper,'poolPickerError',/No pools are assigned to this account/);
    await helper.locator('#myStaffInvites').getByText('E2E Alpha Pickem').waitFor();
    assert.equal(await helper.locator('#consoleCard').isVisible(),false);
    await helper.getByRole('button',{name:'Accept the Roster assistant role in E2E Alpha Pickem'}).click();
    await shown(helper,'poolName',/E2E Alpha Pickem/);
    await shown(helper,'workspaceNotice',/^You now have the Roster assistant role in E2E Alpha Pickem\./);
    await helper.locator('#myStaffInvitesCard').waitFor({state:'hidden'});
    assert.equal(await helper.getByText(BETA).count(),0,'the pool of the link is never named');
    await helper.locator('#newEntryManagement').waitFor({state:'visible'});
    // Who has a role now is on the commissioner's page once it reads the staff again, not only inside the menu that changes it.
    await page.reload();
    await poolOpen(page);
    await shown(page,'workspaceStaffList',/helper@e2e\.invalid/);
    assert.deepEqual(await page.locator('#workspaceStaffList li').allTextContents(),['helper@e2e.invalidRoster assistant']);
    assert.equal(await helper.locator('#workspaceStaff').isVisible(),false);
    assert.equal(await helper.locator('#createSeasonSetup').isVisible(),false);
    assert.equal(await helper.locator('#importCard').isVisible(),false);
    const sealed=await rpc(helper,'pool_platform_week_projection_snapshot',{p_week_id:week.w10});
    assert.deepEqual([sealed.body.visibility,sealed.body.entries],['sealed',[]]);
    assert.equal((await rpc(helper,'pool_platform_workspace_result_history',{p_week_id:week.w9})).message,'week_not_found');

    for(const width of [375,390,430,1440]){
      await page.setViewportSize({width,height:850});
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
      assert.ok(overflow<=0,`workspace scrolls sideways at ${width}px`);
    }
    await page.locator('#workspaceStaffPerson').selectOption('workspace_helper');
    await page.locator('#workspaceStaffRole').selectOption('none');
    await page.locator('#workspaceStaffPreview').click();
    await shown(page,'workspaceStaffReview',/Roster assistant → No access\. This person will no longer be able to open this pool/);
    await page.locator('#workspaceStaffConfirm').click();
    await shown(page,'workspaceStaffNotice',/Pool access removed/);
    assert.equal(await page.locator('#workspaceStaffList').isVisible(),false,'nobody is listed as staff any more');
    await helper.bringToFront();
    await helper.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await shown(helper,'poolPickerError',/You no longer have access to the pool that was open\. No other pool is assigned to this account/);
    assert.equal(await helper.locator('#entriesCard').isVisible(),false);
  },{workspace:true,viewport:{width:390,height:850}});

  // The check that was still open after the first signed-in role test: a role that was removed stays removed for the
  // person who held it, whichever way they come back. Sign-in is the stand-in's; everything after it is the real page
  // and the real SQL.
  check('a removed pool role stays removed: the page left open, the saved link, a reload, the back button, the pool code and direct calls',async({page,open,tab})=>{
    await signIn(page,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(page);
    await page.locator('#workspaceStaffForm').waitFor({state:'visible'});
    await page.locator('#workspaceStaffEmail').fill('helper@e2e.invalid');
    await page.locator('#workspaceStaffRole').selectOption('assistant');
    await page.locator('#workspaceStaffPreview').click();
    await page.locator('#workspaceStaffConfirm').click();
    await shown(page,'workspaceStaffNotice',/Invitation created for helper@e2e\.invalid/);

    // The assistant signs in from the link, accepts the invitation, uses the pool, and keeps the address: the saved link.
    const helper=await open({width:390,height:850});
    await signIn(helper,'helper@e2e.invalid',WS.link);
    await helper.getByRole('button',{name:'Accept the Roster assistant role in E2E Alpha Pickem'}).click();
    await poolOpen(helper);
    // The commissioner's page reads who holds a role when it is opened again; it does not poll for an acceptance.
    await page.reload();
    await poolOpen(page);
    await shown(page,'workspaceStaffList',/helper@e2e\.invalid/);
    const saved=helper.url();
    assert.equal(new URL(saved).search,'?pool=e2e-alpha-pickem');
    await rosterRowOf(helper,'SYNTHETIC Unclaimed').getByRole('button',{name:'Manage SYNTHETIC Unclaimed'}).waitFor();
    // A second tab of the same sign-in stays where it is, with a new entry reviewed and one click from being created.
    const left=await tab(helper);
    await left.goto(saved);
    await poolOpen(left);
    await left.locator('#newEntryCode').fill('LEFT1');
    await left.locator('#newEntryName').fill('Created from a page left open');
    await left.locator('#previewNewEntry').click();
    await left.locator('#newEntryReview').waitFor({state:'visible'});

    // The commissioner removes the role, after the page has said what that does.
    await page.locator('#workspaceStaffPerson').selectOption('workspace_helper');
    await page.locator('#workspaceStaffRole').selectOption('none');
    await page.locator('#workspaceStaffPreview').click();
    await shown(page,'workspaceStaffReview',/No access/);
    await page.locator('#workspaceStaffConfirm').click();
    await shown(page,'workspaceStaffNotice',/Pool access removed/);
    const removed=await workspaceState();
    const gone=async target=>{
      assert.deepEqual(await visibleParts(target),[],'no part of the workspace is on screen');
      assert.equal(await target.locator('#entriesBody tr').count(),0,'no roster row is left in the page');
      assert.doesNotMatch(await target.locator('body').innerText(),/E2E Alpha Pickem|SYNTHETIC/,'neither the pool nor a participant is named');
    };

    // 1. The page that was left open, never reloaded and never refocused: its pending change is refused, and the
    //    workspace leaves the screen by itself.
    await left.locator('#confirmNewEntry').click();
    await shown(left,'poolPickerError',/You no longer have access to the pool that was open\. No other pool is assigned to this account/);
    await gone(left);
    // 2. The saved link, opened again.
    await helper.goto(saved);
    await settled(helper);
    await shown(helper,'poolPickerError',/No pools are assigned to this account/);
    await gone(helper);
    // 3. A reload of it.
    await helper.reload();
    await settled(helper);
    await shown(helper,'poolPickerError',/No pools are assigned to this account/);
    await gone(helper);
    // 4. Away and back with the browser's back button.
    await helper.goto(`${origin}/index.html`);
    await helper.goBack();
    await settled(helper);
    await gone(helper);
    // 5. The pool's code typed by hand.
    await helper.locator('#poolCode').fill(WS.slug);
    await helper.locator('#openPool').click();
    await shown(helper,'poolPickerError',/You do not have access to manage this pool/);
    await gone(helper);
    // 6. Every call the page could have made, made directly with the account's own live token.
    assert.deepEqual(refused(await directCalls(helper)),[]);
    assert.equal(await rpc(helper,'pool_platform_list_commissioner_pools',{}).then(r=>JSON.stringify(r.body)),'[]');
    // 7. Nothing was kept in the browser that could be played back: no storage entry, no cookie a script can read.
    assert.deepEqual(await helper.evaluate(()=>[Object.keys(localStorage),Object.keys(sessionStorage),document.cookie]),[[],[],'']);
    // None of it changed a row.
    assert.equal(await workspaceState(),removed,'no refused call or page changed anything');
    assert.deepEqual(await rows(`SELECT entry_code FROM public.pool_platform_entries WHERE entry_code IN ('LEFT1','DIRECT1')`),[]);

    // The record of it: the grant and the removal, each by the commissioner, and no active role left.
    assert.deepEqual(await rows(`SELECT revision,previous_role,next_role,actor_auth_user_id AS actor FROM public.pool_platform_workspace_staff_audit
      WHERE pool_id='${WS.pool}' AND auth_user_id='workspace_helper' ORDER BY revision`),
      [{revision:1,previous_role:null,next_role:'assistant',actor:'workspace_helper'},{revision:2,previous_role:'assistant',next_role:null,actor:'commish_alpha'}]);
    // The first grant is the helper's own acceptance; who invited them, and who accepted, is on the invitation.
    assert.deepEqual(await rows(`SELECT created_by_auth_user_id AS invited_by,claimed_by_auth_user_id AS accepted_by FROM public.pool_platform_workspace_staff_invites`),
      [{invited_by:'commish_alpha',accepted_by:'workspace_helper'}]);
    assert.deepEqual(await rows(`SELECT count(*)::int AS active FROM public.pool_platform_workspace_staff WHERE role IS NOT NULL`),[{active:0}]);
    await page.locator('#workspaceStaff summary').click();
    await shown(page,'workspaceStaffHistory',/helper@e2e\.invalid · Roster assistant → No access[\s\S]*helper@e2e\.invalid · No access → Roster assistant/);

    // Positive control: access is the role's and nothing else's. A removed role is not offered back for reassignment: it
    // returns only by a new invitation that the person accepts, and until then the saved link opens nothing. Given
    // View only, the same saved link opens the pool again, read-only.
    assert.equal(await page.locator('#workspaceStaffPerson option[value="workspace_helper"]').count(),0,'a removed role is not offered for reassignment');
    await page.locator('#workspaceStaffEmail').fill('helper@e2e.invalid');
    await page.locator('#workspaceStaffRole').selectOption('viewer');
    await page.locator('#workspaceStaffPreview').click();
    await page.locator('#workspaceStaffConfirm').click();
    await shown(page,'workspaceStaffNotice',/Invitation created for helper@e2e\.invalid/);
    await helper.goto(saved);
    await settled(helper);
    assert.deepEqual(await visibleParts(helper),[],'invited again, nothing of the pool is on screen before the invitation is accepted');
    await helper.getByRole('button',{name:'Accept the View only role in E2E Alpha Pickem'}).click();
    await poolOpen(helper);
    await helper.goto(saved);
    await poolOpen(helper);
    await rosterRowOf(helper,'SYNTHETIC Unclaimed').waitFor();
    await panel.quiet(helper);
    assert.deepEqual(await visibleParts(helper),['consoleCard','entriesCard','workspaceSettings']);
    assert.equal(await helper.locator('[data-manage-entry]').count(),0);
  },{workspace:true});

  check('pool roles in the page: what View only, Pick reviewer, Roster assistant and the tenant roles are shown, may do, and are refused when they skip the page',async({page,open})=>{
    await attestAs('commish_alpha',week.w9,0,FINALS.w9);
    await asSubject('commish_alpha',`SELECT public.pool_platform_create_email_invite('${WS.unclaimed}','alice@e2e.invalid')`);
    const waitForRoleView=async()=>{
      await poolOpen(page);
      await openWeek(page,week.w9);
      await rosterRowOf(page,'SYNTHETIC Unclaimed').waitFor();
      await panel.quiet(page);
    };
    const reopen=async()=>{await page.goto(`${origin}${WS.link}`);await waitForRoleView()};
    const hidden=async ids=>assert.deepEqual(await visibleParts(page,ids),[],`not offered: ${ids.join(', ')}`);

    // ---- View only ----
    await setRole('workspace_helper','helper@e2e.invalid','viewer');
    await signIn(page,'helper@e2e.invalid',WS.link);
    // Sign-in is already opening the saved link. Let its context request finish before any navigation.
    await waitForRoleView();
    assert.match(await page.locator('#workspacePoolMeta').textContent(),/View only$/);
    assert.deepEqual(await sectionLinks(page),['Overview','Participants','Contest Settings']);
    assert.deepEqual(await visibleParts(page),['consoleCard','entriesCard','workspaceSettings']);
    assert.equal(await page.locator('#entriesBody tr').count(),3,'the roster is shown');
    await rosterRowOf(page,'SYNTHETIC Unclaimed').getByText('Pending',{exact:true}).waitFor();
    assert.doesNotMatch(await page.locator('body').innerText(),/alice@e2e\.invalid/,'whom an invitation is for is not shown to a viewer');
    await hidden(['newEntryManagement','workspaceEntryEditor','weekControlsCard','importCard','finalResultAdmin','workspaceResultHistoryCard',
      'poolStandingsCard','seasonStandingsCard','workspacePicksCard','createPoolSetup','createSeasonSetup','workspaceStaffForm']);
    assert.equal(await page.locator('[data-manage-entry]').count(),0,'no entry can be managed');
    let state=await workspaceState();
    assert.deepEqual(refused(await directCalls(page,['pool_platform_commissioner_context','pool_platform_workspace_roster'])),[]);
    assert.equal(await workspaceState(),state,'View only changed nothing by calling directly');

    // ---- Pick reviewer ----
    await setRole('workspace_helper','helper@e2e.invalid','scorekeeper');
    await reopen();
    assert.match(await page.locator('#workspacePoolMeta').textContent(),/Pick reviewer$/);
    assert.deepEqual(await sectionLinks(page),['Overview','Participants','Results & Standings','Contest Settings']);
    assert.deepEqual(await visibleParts(page),['consoleCard','entriesCard','workspaceResults','workspaceSettings']);
    // The recorded finals reach this week's card for a reviewer, as they reach the season card.
    await weekCard(page,/^Final scores recorded by your commissioner · revision 1 · not official NFL results\.$/);
    assert.deepEqual((await cardRows(page,'poolStandingsCard')).map(row=>row.slice(0,2)),
      [['1. SYNTHETIC Alice','2 correct'],['2. SYNTHETIC Bob','1 correct'],['— SYNTHETIC Unclaimed','Not submitted']]);
    await seasonCard(page,/^Through week 9 · 1 week counted/);
    // The picks behind a closed week can be read; those of an open week cannot, by anyone.
    await page.locator('#workspacePicks summary').click();
    await shown(page,'workspacePicksStatus',/^2 of 3 entries submitted/);
    assert.deepEqual(await page.locator('#workspacePicksRows li').evaluateAll(items=>items.map(item=>[item.querySelector('strong').textContent,
      [...item.querySelectorAll('.pick-chip')].map(chip=>chip.textContent).join(' ')])),
      [['SYNTHETIC Alice','JAX ATL'],['SYNTHETIC Bob','BAL ATL'],['SYNTHETIC Unclaimed','']]);
    await openWeek(page,week.w10);
    await page.locator('#weekStatus').filter({hasText:'Week 10'}).waitFor();
    await page.locator('#workspacePicks summary').click();
    await shown(page,'workspacePicksStatus',/^Picks are sealed until the deadline/);
    assert.equal(await page.locator('#workspacePicksRows li').count(),0);
    await hidden(['inviteCard','newEntryManagement','weekControlsCard','importCard','finalResultAdmin','workspaceResultHistoryCard','createSeasonSetup','workspaceStaffForm']);
    assert.equal(await page.locator('[data-manage-entry]').count(),0);
    state=await workspaceState();
    assert.deepEqual(refused(await directCalls(page,['pool_platform_commissioner_context','pool_platform_workspace_roster',
      'pool_platform_week_projection_snapshot','pool_platform_week_result_snapshot','pool_platform_season_standings_snapshot'])),[]);
    assert.equal(await workspaceState(),state,'Pick reviewer changed nothing by calling directly');

    // ---- Roster assistant ----
    await setRole('workspace_helper','helper@e2e.invalid','assistant');
    await reopen();
    assert.match(await page.locator('#workspacePoolMeta').textContent(),/Roster assistant$/);
    assert.deepEqual(await sectionLinks(page),['Overview','Participants','Results & Standings','Contest Settings']);
    assert.deepEqual(await visibleParts(page),['consoleCard','entriesCard','inviteCard','workspaceResults','workspaceSettings']);
    assert.equal(await page.locator('[data-manage-entry]').count(),3);
    await rosterRowOf(page,'SYNTHETIC Unclaimed').getByText(/^alice@e2e\.invalid · until /).waitFor();
    await hidden(['weekControlsCard','importCard','finalResultAdmin','workspaceResultHistoryCard','createPoolSetup','createSeasonSetup','workspaceStaffForm']);
    // What the role is for, through the page: add an entry, then correct its name with a reason.
    await page.locator('#newEntryCode').fill('qa1');
    await page.locator('#newEntryName').fill('SYNTHETIC Added');
    await page.locator('#previewNewEntry').click();
    await page.locator('#confirmNewEntry').click();
    await shown(page,'newEntryResult',/Entry QA1 created/);
    await rosterRowOf(page,'SYNTHETIC Added').getByRole('button').click();
    await page.locator('#workspaceEntryName').fill('SYNTHETIC Corrected');
    await page.locator('#workspaceEntryReason').fill('Spelling corrected at the participant’s request');
    await page.locator('#workspaceEntryPreview').click();
    await shown(page,'workspaceEntryReview',/^Name: SYNTHETIC Added → SYNTHETIC Corrected\.$/);
    await page.locator('#workspaceEntryConfirm').click();
    await shown(page,'workspaceRosterNotice',/Participant entry updated/);
    await rosterRowOf(page,'SYNTHETIC Corrected').waitFor();
    assert.deepEqual(await rows(`SELECT a.actor_auth_user_id AS actor,a.previous_name,a.next_name,a.reason FROM public.pool_platform_workspace_entry_audit a`),
      [{actor:'workspace_helper',previous_name:'SYNTHETIC Added',next_name:'SYNTHETIC Corrected',reason:'Spelling corrected at the participant’s request'}]);
    state=await workspaceState();
    assert.deepEqual(refused(await directCalls(page,['pool_platform_commissioner_context','pool_platform_workspace_roster',
      'pool_platform_week_projection_snapshot','pool_platform_week_result_snapshot','pool_platform_season_standings_snapshot',
      'pool_platform_create_entry','pool_platform_create_email_invite','pool_platform_workspace_revoke_invite','pool_platform_workspace_update_entry'])),[]);
    assert.equal(await workspaceState(),state,'Roster assistant changed no score, role, pick, week, season or pool by calling directly');

    // ---- the tenant roles keep what they had ----
    const co=await open();
    await signIn(co,'cocommish.alpha@e2e.invalid',WS.link);
    await poolOpen(co);await openWeek(co,week.w9);await panel.quiet(co);
    assert.match(await co.locator('#workspacePoolMeta').textContent(),/Co-commissioner$/);
    assert.deepEqual(await sectionLinks(co),['Overview','Participants','Weeks & Picks','Results & Standings','Contest Settings']);
    assert.deepEqual(await visibleParts(co,['finalResultAdmin','workspaceResultHistoryCard','importCard','createSeasonSetup','createPoolSetup','workspaceStaff']),
      ['finalResultAdmin','workspaceResultHistoryCard','importCard','createSeasonSetup']);
    assert.deepEqual([(await rpc(co,'pool_platform_workspace_staff_context',{p_pool_id:WS.pool})).message,
      (await rpc(co,'pool_platform_workspace_set_staff',{p_pool_id:WS.pool,p_user_id:null,p_email:'alice@e2e.invalid',p_role:'viewer',p_expected_revision:0})).message],
      ['commissioner_required','commissioner_required'],'a co-commissioner does not assign pool roles');
    const owner=await open();
    await signIn(owner,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(owner);await openWeek(owner,week.w9);await panel.quiet(owner);
    assert.match(await owner.locator('#workspacePoolMeta').textContent(),/Commissioner$/);
    assert.deepEqual(await sectionLinks(owner),['Overview','Participants','Weeks & Picks','Results & Standings','Staff & Roles','Contest Settings']);
    assert.deepEqual(await visibleParts(owner,['finalResultAdmin','workspaceResultHistoryCard','importCard','createSeasonSetup','createPoolSetup','workspaceStaffForm']),
      ['finalResultAdmin','workspaceResultHistoryCard','importCard','createSeasonSetup','createPoolSetup','workspaceStaffForm']);
    // The commissioner reads which staff account made the roster change.
    await rosterRowOf(owner,'SYNTHETIC Corrected').getByRole('button').click();
    await owner.locator('#workspaceEntryEditor summary').filter({hasText:'Entry change history'}).click();
    await shown(owner,'workspaceEntryHistory',/Spelling corrected at the participant’s request[\s\S]*by helper@e2e\.invalid/);
  },{workspace:true});

  check('invitations in the page: whom one is for, the warning before a reissue, revocation in two steps, a verified claim, and a second claimant refused',async({page,open})=>{
    await signIn(page,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(page);
    const row=rosterRowOf(page,'SYNTHETIC Unclaimed');
    await row.getByRole('button',{name:'Manage SYNTHETIC Unclaimed'}).waitFor();
    const invite=async email=>{
      await page.locator('#inviteEmail').fill(email);
      await page.locator('#createInvite').click();
      await shown(page,'inviteResult',new RegExp(`Invitation ready for ${email.replace('.','\\.')}`));
      return page.locator('#inviteLink').inputValue();
    };
    assert.equal(await page.locator('#workspaceInviteReissue').isVisible(),false,'nothing to warn about before the first invitation');
    const firstLink=await invite('alice@e2e.invalid');
    await row.getByText(/^alice@e2e\.invalid · until /).waitFor();
    // Before a second invitation for the same entry, the page says what it will do to the first.
    await shown(page,'workspaceInviteReissue',/already has a pending invitation for alice@e2e\.invalid\. Creating a new one cancels it/);
    const secondLink=await invite('outsider@e2e.invalid');
    assert.equal(secondLink,firstLink,'the link names the entry, never the recipient');
    await row.getByText(/^outsider@e2e\.invalid · until /).waitFor();
    // The first recipient opens the link: refused, because the invitation is no longer hers.
    const alice=await open();
    await signIn(alice,'alice@e2e.invalid',`/participant.html?pool=${WS.slug}&entry=${WS.unclaimed}`);
    assert.equal((await rpc(alice,'pool_platform_claim_email_invite',{p_entry_id:WS.unclaimed})).message,'invite_unavailable');

    // Revocation: asked for, then confirmed; cancelling keeps the invitation.
    await row.getByRole('button').click();
    await shown(page,'workspaceEntryInviteStatus',/^Pending for outsider@e2e\.invalid, until /);
    await page.locator('#workspaceInviteRevoke').click();
    await page.locator('#workspaceInviteRevokeCancel').click();
    assert.equal(await page.locator('#workspaceInviteRevokeConfirm').isVisible(),false);
    assert.deepEqual(await rows(`SELECT count(*)::int AS open FROM public.pool_platform_email_invite_grants WHERE revoked_at IS NULL AND claimed_at IS NULL`),[{open:1}]);
    await page.locator('#workspaceInviteRevoke').click();
    await page.locator('#workspaceInviteRevokeConfirm').click();
    await shown(page,'workspaceRosterNotice',/Invitation revoked\. Its link no longer works; the entry itself is unchanged/);
    await row.getByText('Not invited',{exact:true}).waitFor();
    await shown(page,'workspaceEntryInviteStatus',/^No open invitation/);
    assert.equal(await page.locator('#workspaceInviteRevoke').isVisible(),false);
    // Both buttons of the question are gone: the keyboard continues from what the invitation block now says.
    await page.waitForFunction(()=>document.activeElement?.id==='workspaceEntryInviteStatus');
    // Both invitations and what became of each, newest first, with who acted.
    await page.locator('#workspaceEntryEditor summary').filter({hasText:'Invitation history'}).click();
    const history=await page.locator('#workspaceEntryInvites li strong').allTextContents();
    assert.equal(history.length,2);
    assert.match(history[0],/^outsider@e2e\.invalid · Revoked .+ by you$/);
    assert.match(history[1],/^alice@e2e\.invalid · No longer valid since .+: replaced by a newer invitation, or the entry was deactivated$/);
    assert.deepEqual(await rows(`SELECT a.actor_auth_user_id AS actor,a.action,g.email_normalized AS email FROM public.pool_platform_workspace_invite_audit a
      JOIN public.pool_platform_email_invite_grants g ON g.id=a.grant_id`),[{actor:'commish_alpha',action:'revoked',email:'outsider@e2e.invalid'}]);
    assert.deepEqual(await rows(`SELECT display_name,status,owner_auth_user_id AS owner FROM public.pool_platform_entries WHERE id='${WS.unclaimed}'`),
      [{display_name:'SYNTHETIC Unclaimed',status:'active',owner:null}],'revoking touched nothing of the entry');
    await page.locator('#workspaceEntryCancel').click();

    // A fresh invitation, claimed through the participant page by the invited, verified account.
    await invite('alice@e2e.invalid');
    await alice.goto(`${origin}/participant.html?pool=${WS.slug}&entry=${WS.unclaimed}`);
    await alice.locator('#signOut').waitFor({state:'visible'});
    await alice.waitForFunction(()=>!new URL(location.href).searchParams.has('entry'));
    await panel.quiet(alice);
    assert.deepEqual(await rows(`SELECT owner_auth_user_id AS owner FROM public.pool_platform_entries WHERE id='${WS.unclaimed}'`),[{owner:'alice'}]);
    // Someone else with the same link is refused, and the entry keeps its owner.
    const other=await open();
    await signIn(other,'outsider@e2e.invalid','/participant.html');
    assert.equal((await rpc(other,'pool_platform_claim_email_invite',{p_entry_id:WS.unclaimed})).message,'invite_email_unverified');
    assert.deepEqual(await rows(`SELECT owner_auth_user_id AS owner FROM public.pool_platform_entries WHERE id='${WS.unclaimed}'`),[{owner:'alice'}]);
    // The commissioner's roster shows the claim; a claimed entry can be neither invited again nor have anything revoked.
    await page.reload();
    await poolOpen(page);
    await rosterRowOf(page,'SYNTHETIC Unclaimed').getByText('Accepted',{exact:true}).waitFor();
    assert.equal(await page.locator(`#inviteEntry option[value="${WS.unclaimed}"]`).count(),0,'a claimed entry is not offered for an invitation');
    assert.equal((await rpc(page,'pool_platform_create_email_invite',{p_entry_id:WS.unclaimed,p_email:'outsider@e2e.invalid',p_expires_hours:168})).message,'entry_unavailable');
    assert.deepEqual((await rpc(page,'pool_platform_workspace_revoke_invite',{p_season_id:WS.season,p_entry_id:WS.unclaimed})).body,{changed:false,revoked:0});
  },{workspace:true,viewport:{width:390,height:850}});

  check('invite confirmation follows the normalized recipient and clears when either input changes',async({page})=>{
    await asSubject('commish_alpha',`SELECT public.pool_platform_create_entry('${WS.season}','NEXT1','SYNTHETIC Next')`);
    await signIn(page,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(page);
    const addresses=page.locator('#inviteEmail'), entries=page.locator('#inviteEntry');
    await entries.selectOption(WS.unclaimed);
    await addresses.fill('ALICE@E2E.INVALID');
    await page.locator('#createInvite').click();
    await shown(page,'inviteResult',/Invitation ready for alice@e2e\.invalid/);
    assert.equal(new URL(await page.locator('#inviteLink').inputValue()).pathname,`/join/${WS.slug}/${WS.unclaimed}`);
    await addresses.fill('outsider@e2e.invalid');
    assert.equal(await page.locator('#inviteLinkWrap').isVisible(),false);
    assert.equal(await page.locator('#inviteLink').inputValue(),'');
    await page.locator('#createInvite').click();
    await shown(page,'inviteResult',/Invitation ready for outsider@e2e\.invalid/);
    await entries.selectOption({label:'SYNTHETIC Next · NEXT1'});
    assert.equal(await page.locator('#inviteResult').isVisible(),false);
    assert.equal(await page.locator('#inviteLink').inputValue(),'');
    assert.deepEqual(await rows(`SELECT email_normalized AS email FROM public.pool_platform_email_invite_grants
      WHERE revoked_at IS NULL`),[{email:'outsider@e2e.invalid'}]);
  },{workspace:true});

  check('an invitation replacement survives confirmation from an older roster view',async({page})=>{
    await asSubject('commish_alpha',`SELECT public.pool_platform_create_email_invite('${WS.unclaimed}','alice@e2e.invalid')`);
    await signIn(page,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(page);
    await rosterRowOf(page,'SYNTHETIC Unclaimed').getByRole('button').click();
    await page.locator('#workspaceInviteRevoke').click();
    await shown(page,'workspaceEntryInviteStatus',/Revoke the invitation for alice@e2e\.invalid/);

    await asSubject('cocommish_alpha',`SELECT public.pool_platform_create_email_invite('${WS.unclaimed}','outsider@e2e.invalid')`);
    await page.locator('#workspaceInviteRevokeConfirm').click();
    await shown(page,'workspaceRosterError',/invitation.*chang/i);
    assert.equal(await page.locator('#workspaceInviteRevokeConfirm').isVisible(),false);
    await rosterRowOf(page,'SYNTHETIC Unclaimed').getByRole('button').click();
    await shown(page,'workspaceEntryInviteStatus',/Pending for outsider@e2e\.invalid/);
    assert.deepEqual(await rows(`SELECT email_normalized AS email FROM public.pool_platform_email_invite_grants
      WHERE revoked_at IS NULL`),[{email:'outsider@e2e.invalid'}]);
    assert.deepEqual(await rows('SELECT action FROM public.pool_platform_workspace_invite_audit'),[]);
  },{workspace:true});

  check('a stale staff removal is refused and the newer role is shown for review',async({page})=>{
    await setRole('workspace_helper','helper@e2e.invalid','assistant');
    await signIn(page,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(page);
    await page.locator('#workspaceStaffPerson').selectOption('workspace_helper');
    await page.locator('#workspaceStaffRole').selectOption('none');
    await page.locator('#workspaceStaffPreview').click();
    await shown(page,'workspaceStaffReview',/Roster assistant → No access/);

    await setRole('workspace_helper','helper@e2e.invalid','viewer');
    await page.locator('#workspaceStaffConfirm').click();
    await shown(page,'workspaceStaffError',/role.*chang|assignment.*chang/i);
    await shown(page,'workspaceStaffList',/View only/);
    assert.equal(await page.locator('#workspaceStaffConfirm').isVisible(),false);
    assert.deepEqual(await rows(`SELECT role,revision FROM public.pool_platform_workspace_staff
      WHERE auth_user_id='workspace_helper'`),[{role:'viewer',revision:2}]);
  },{workspace:true});

  // A pool role is an invitation to an address and starts only when that verified person accepts it. The commissioner's page
  // never says whether an address has an account; the invitation is the invited person's alone, and is used once.
  check('pool role invitations: pending until accepted, the same answer for every address, accepted only by the invited verified person, and once',async({page,open})=>{
    await signIn(page,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(page);
    await page.locator('#workspaceStaffForm').waitFor({state:'visible'});
    const invite=async(email,role)=>{
      await page.locator('#workspaceStaffEmail').fill(email);
      await page.locator('#workspaceStaffRole').selectOption(role);
      await page.locator('#workspaceStaffPreview').click();
      await page.locator('#workspaceStaffConfirm').click();
      await shown(page,'workspaceStaffNotice',new RegExp(`Invitation created for ${email.replace('.','\\.')}`));
      return (await page.locator('#workspaceStaffNotice').textContent()).replace(email,'ADDRESS');
    };
    // One address has an account and one does not: the page answers alike, and nothing is granted to either yet.
    const known=await invite('helper@e2e.invalid','viewer');
    const unknown=await invite('nobody@e2e.invalid','assistant');
    assert.equal(known,unknown,'the answer does not depend on whether the address has an account');
    assert.equal(await page.locator('#workspaceStaffInvites li').count(),2);
    assert.deepEqual(await rows(`SELECT email_normalized AS email,role FROM public.pool_platform_workspace_staff_invites ORDER BY email_normalized`),
      [{email:'helper@e2e.invalid',role:'viewer'},{email:'nobody@e2e.invalid',role:'assistant'}]);
    assert.deepEqual(await rows(`SELECT auth_user_id FROM public.pool_platform_workspace_staff`),[],'no role exists until someone accepts');
    // An invitation is withdrawn before it is accepted.
    await page.getByRole('button',{name:'Withdraw the invitation to nobody@e2e.invalid'}).click();
    await shown(page,'workspaceStaffNotice',/Invitation withdrawn\./);
    assert.deepEqual(await rows(`SELECT email_normalized AS email,revoked_at IS NOT NULL AS revoked FROM public.pool_platform_workspace_staff_invites ORDER BY email_normalized`),
      [{email:'helper@e2e.invalid',revoked:false},{email:'nobody@e2e.invalid',revoked:true}]);

    // Accounts that are not the invited one: not the same tenant's other people, not another tenant's owner. Each is told the same
    // thing as for an invitation that never existed, whatever it is given.
    const [{id:inviteId}]=await rows(`SELECT id FROM public.pool_platform_workspace_staff_invites WHERE email_normalized='helper@e2e.invalid'`);
    const never='00000000-0000-4000-8000-000000000000';
    for(const email of ['alice@e2e.invalid','commish.beta@e2e.invalid']){
      const other=await open();
      await signIn(other,email,WS.link);
      assert.equal(await other.locator('#myStaffInvitesCard').isVisible(),false,`${email} is offered nothing`);
      assert.deepEqual((await rpc(other,'pool_platform_workspace_my_staff_invites',{})).body,[],`${email} is shown none of the pool's invitations`);
      const real=await rpc(other,'pool_platform_workspace_accept_staff_invite',{p_invite_id:inviteId});
      const absent=await rpc(other,'pool_platform_workspace_accept_staff_invite',{p_invite_id:never});
      assert.deepEqual([real.status,real.message],[absent.status,absent.message],`${email}: someone else's invitation reads as one that does not exist`);
      assert.equal(real.message,'workspace_invite_unavailable');
    }
    assert.deepEqual(await rows(`SELECT auth_user_id FROM public.pool_platform_workspace_staff`),[],'still no role');

    // The invited person accepts, in the page, as themselves.
    const helper=await open();
    await signIn(helper,'helper@e2e.invalid',WS.link);
    await shown(helper,'myStaffInvites',/E2E Alpha Pickem[\s\S]*View only/);
    assert.deepEqual(await visibleParts(helper,['myStaffInvitesCard','consoleCard','entriesCard','workspaceStaff']),['myStaffInvitesCard'],'only the invitation is on screen, no part of the pool');
    await helper.getByRole('button',{name:'Accept the View only role in E2E Alpha Pickem'}).click();
    await poolOpen(helper);
    await rosterRowOf(helper,'SYNTHETIC Unclaimed').waitFor();
    await panel.quiet(helper);
    assert.deepEqual(await visibleParts(helper),['consoleCard','entriesCard','workspaceSettings']);
    assert.deepEqual(await rows(`SELECT auth_user_id,role,revision FROM public.pool_platform_workspace_staff`),[{auth_user_id:'workspace_helper',role:'viewer',revision:1}]);
    // It is used once: asking again, as the same person, is refused like any other.
    const again=await rpc(helper,'pool_platform_workspace_accept_staff_invite',{p_invite_id:inviteId});
    assert.equal(again.message,'workspace_invite_unavailable');
    assert.equal((await rpc(helper,'pool_platform_workspace_my_staff_invites',{})).body.length,0);
    assert.deepEqual(await rows(`SELECT role,revision FROM public.pool_platform_workspace_staff WHERE auth_user_id='workspace_helper'`),[{role:'viewer',revision:1}],'nothing was granted twice');

    // The commissioner's page was not refreshed: it still offers to withdraw the invitation that has been accepted. The database
    // refuses, the page says what changed, and shows the invitation as accepted.
    await page.getByRole('button',{name:'Withdraw the invitation to helper@e2e.invalid'}).click();
    await shown(page,'workspaceStaffError',/changed since you reviewed it/);
    await shown(page,'workspaceStaffInvites',/helper@e2e\.invalidView only · Accepted/);
    await shown(page,'workspaceStaffList',/helper@e2e\.invalid/);
  },{workspace:true});

  // The standings read at most 512 active or eliminated entries of a season, so a season never holds more. Inactive entries do
  // not count; making one active again takes a place, as adding one does.
  check('entry capacity: the 512th place is the last, a refusal says so, deactivating frees a place, reactivating needs one, and the history stays',async({page})=>{
    await sql(`INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name,status)
      SELECT '${WS.season}','F'||g,'Filler '||g,'active' FROM generate_series(1,509) g`);
    assert.equal(await sql(`SELECT count(*) FROM public.pool_platform_entries WHERE season_id='${WS.season}' AND status IN ('active','eliminated')`),'512');
    await signIn(page,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(page);
    const before=await workspaceState();
    const addEntry=async(code,name)=>{
      await page.locator('#newEntryCode').fill(code);
      await page.locator('#newEntryName').fill(name);
      await page.locator('#previewNewEntry').click();
      await page.locator('#newEntryReview').waitFor({state:'visible'});
      await page.locator('#confirmNewEntry').click();
    };
    // One more is refused in words, by the page and by the same call made directly.
    await addEntry('OVER1','One too many');
    await shown(page,'newEntryError',/maximum of 512 active entries/);
    const direct=await rpc(page,'pool_platform_create_entry',{p_season_id:WS.season,p_entry_code:'OVER2',p_display_name:'Direct'});
    assert.equal(direct.message,'entry_limit_reached');
    assert.equal(await workspaceState(),before,'neither attempt wrote a row');
    assert.deepEqual(await rows(`SELECT entry_code FROM public.pool_platform_entries WHERE entry_code LIKE 'OVER%'`),[]);

    // Deactivating is always possible and frees a place.
    const edit=async(name,status,reason)=>{
      await rosterRowOf(page,name).getByRole('button',{name:`Manage ${name}`}).click();
      await page.locator('#workspaceEntryStatus').selectOption(status);
      await page.locator('#workspaceEntryReason').fill(reason);
      await page.locator('#workspaceEntryPreview').click();
      await page.locator('#workspaceEntryConfirm').click();
    };
    await edit('SYNTHETIC Unclaimed','inactive','Paused to make room');
    await shown(page,'workspaceRosterNotice',/Participant entry updated/);
    assert.equal(await sql(`SELECT count(*) FROM public.pool_platform_entries WHERE season_id='${WS.season}' AND status IN ('active','eliminated')`),'511');
    await addEntry('OVER1','Made room');
    await shown(page,'newEntryResult',/Entry OVER1 created for Made room/);
    assert.equal(await sql(`SELECT count(*) FROM public.pool_platform_entries WHERE season_id='${WS.season}' AND status IN ('active','eliminated')`),'512');

    // Making the paused entry active again needs a place, and there is none: it stays as it was.
    await edit('SYNTHETIC Unclaimed','active','Back in the pool');
    await shown(page,'workspaceEntryError',/maximum of 512 active entries/);
    assert.equal(await sql(`SELECT status FROM public.pool_platform_entries WHERE id='${WS.unclaimed}'`),'inactive');
    assert.equal(await sql(`SELECT count(*) FROM public.pool_platform_entries WHERE season_id='${WS.season}' AND status IN ('active','eliminated')`),'512');

    // What happened is on record, by whom: the pause, and the creation (an entry made by this commissioner, which used to leave
    // no record), and the refused reactivation left nothing.
    assert.deepEqual(await rows(`SELECT previous_status,next_status,actor_auth_user_id AS actor FROM public.pool_platform_workspace_entry_audit ORDER BY performed_at`),
      [{previous_status:'active',next_status:'inactive',actor:'commish_alpha'}]);
    assert.deepEqual(await rows(`SELECT e.entry_code,c.actor_auth_user_id AS actor FROM public.pool_platform_workspace_entry_created c
      JOIN public.pool_platform_entries e ON e.id=c.entry_id`),[{entry_code:'OVER1',actor:'commish_alpha'}]);
    await page.locator('#workspaceEntryCancel').click();
    await rosterRowOf(page,'Made room').getByRole('button',{name:'Manage Made room'}).click();
    await page.locator('#workspaceEntryEditor summary').filter({hasText:'Entry change history'}).click();
    await shown(page,'workspaceEntryHistory',/Entry created[\s\S]*by you/);
  },{workspace:true});

  check('archived seasons retain recorded finals and their history while score editing is unavailable',async({page})=>{
    await attestAs('commish_alpha',week.w9,0,FINALS.w9);
    await attestAs('commish_alpha',week.w9,1,FINALS.w9corrected,'Archived score correction');
    await signIn(page,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(page);
    await openWeek(page,week.w9);
    await page.locator('#finalResultAdmin').waitFor({state:'visible'});
    await panel.quiet(page);
    await sql(`UPDATE public.pool_platform_seasons SET status='archived' WHERE id='${WS.season}'`);
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await page.locator('#finalResultAdmin').waitFor({state:'hidden'});
    assert.equal(await page.locator('#weekSelect').inputValue(),week.w9);
    await page.locator('#workspaceResultHistory summary').click();
    await shown(page,'workspaceResultHistoryRows',/Archived score correction/);
    assert.match(await page.locator('#workspaceResultHistoryRows li').first().textContent(),/Revision 2/);
    const snapshot=await rpc(page,'pool_platform_week_result_snapshot',{p_week_id:week.w9});
    assert.equal(snapshot.status,200);
    assert.equal(snapshot.body.revision,2);
    assert.deepEqual(snapshot.body.results,FINALS.w9corrected);
  },{workspace:true});

  check('names and reasons: a duplicate name is pointed out, a multi-line reason is stored on one line, and control or override characters are refused by the page and by the database',async({page})=>{
    await signIn(page,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(page);
    const row=rosterRowOf(page,'SYNTHETIC Unclaimed');
    await row.getByRole('button').click();
    // A tab inside a name: refused before anything is sent.
    await page.locator('#workspaceEntryName').fill('Tab\there');
    await page.locator('#workspaceEntryReason').fill('A reviewed reason');
    await page.locator('#workspaceEntryPreview').click();
    await shown(page,'workspaceEntryError',/display name of 1–120 characters, on one line/);
    assert.equal(await page.locator('#workspaceEntryConfirm').isVisible(),false);
    await page.locator('#workspaceEntryName').fill('SYNTHETIC Unclaimed');
    await page.locator('#workspaceEntryStatus').selectOption('inactive');
    await page.locator('#workspaceEntryReason').fill('\u200b'.repeat(8));
    await page.locator('#workspaceEntryPreview').click();
    await shown(page,'workspaceEntryError',/reason/i);
    assert.equal(await page.locator('#workspaceEntryConfirm').isVisible(),false);
    await page.locator('#workspaceEntryStatus').selectOption('active');
    // A name another entry already shows is allowed, and said.
    await page.locator('#workspaceEntryName').fill('synthetic alice');
    await page.locator('#workspaceEntryReason').fill('Two lines\n  typed by the commissioner');
    await page.locator('#workspaceEntryPreview').click();
    await shown(page,'workspaceEntryReview',/Another entry already shows this name; their entry codes tell them apart/);
    assert.equal(await page.locator('#workspaceEntryReason').inputValue(),'Two lines typed by the commissioner','what is reviewed is what is sent');
    await page.locator('#workspaceEntryConfirm').click();
    await shown(page,'workspaceRosterNotice',/Participant entry updated/);
    assert.deepEqual(await rows(`SELECT next_name,reason FROM public.pool_platform_workspace_entry_audit`),
      [{next_name:'synthetic alice',reason:'Two lines typed by the commissioner'}]);
    // The same for a new entry.
    await page.locator('#newEntryCode').fill('DUP1');
    await page.locator('#newEntryName').fill('SYNTHETIC Bob');
    await page.locator('#previewNewEntry').click();
    await shown(page,'newEntryReviewText',/Another entry already shows this name/);
    await page.locator('#cancelNewEntry').click();
    // A client that skips the page is refused by the database: an override character in a name, a line break in a reason.
    const state=await workspaceState();
    const token=await entryToken(WS.unclaimed);
    assert.equal((await rpc(page,'pool_platform_workspace_update_entry',{p_season_id:WS.season,p_entry_id:WS.unclaimed,p_display_name:'Evil‮eman',
      p_status:'active',p_expected_updated_at:token,p_reason:'A reviewed reason'})).message,'invalid_entry_name');
    assert.equal((await rpc(page,'pool_platform_workspace_update_entry',{p_season_id:WS.season,p_entry_id:WS.unclaimed,p_display_name:'A fine name',
      p_status:'active',p_expected_updated_at:token,p_reason:'line one\nline two'})).message,'workspace_invalid_entry_reason');
    assert.equal((await rpc(page,'pool_platform_create_entry',{p_season_id:WS.season,p_entry_code:'CTRL1',p_display_name:'New\nLine'})).message,'invalid_entry_name');
    assert.equal(await workspaceState(),state);
  },{workspace:true});

  check('two people edit one entry: the second is told it changed, sees the first change, and overwrites nothing',async({page,open})=>{
    const other=await open();
    await signIn(page,'commish.alpha@e2e.invalid',WS.link);
    await signIn(other,'cocommish.alpha@e2e.invalid',WS.link);
    for(const target of [page,other]){
      await poolOpen(target);
      await rosterRowOf(target,'SYNTHETIC Unclaimed').getByRole('button').click();
      await target.locator('#workspaceEntryEditor').waitFor({state:'visible'});
    }
    await page.locator('#workspaceEntryName').fill('SYNTHETIC First Edit');
    await page.locator('#workspaceEntryReason').fill('Corrected by the commissioner');
    await page.locator('#workspaceEntryPreview').click();
    await page.locator('#workspaceEntryConfirm').click();
    await shown(page,'workspaceRosterNotice',/Participant entry updated/);
    // The co-commissioner still has the entry as it was, and saves a different name.
    await other.locator('#workspaceEntryName').fill('SYNTHETIC Second Edit');
    await other.locator('#workspaceEntryStatus').selectOption('inactive');
    await other.locator('#workspaceEntryReason').fill('Edited from a page opened earlier');
    await other.locator('#workspaceEntryPreview').click();
    await other.locator('#workspaceEntryConfirm').click();
    await shown(other,'workspaceRosterError',/This entry changed since you opened it/);
    assert.equal(await other.locator('#workspaceEntryEditor').isVisible(),false,'the editor with the old values is closed');
    await rosterRowOf(other,'SYNTHETIC First Edit').waitFor();
    assert.deepEqual(await rows(`SELECT display_name,status FROM public.pool_platform_entries WHERE id='${WS.unclaimed}'`),[{display_name:'SYNTHETIC First Edit',status:'active'}]);
    assert.deepEqual(await rows(`SELECT actor_auth_user_id AS actor FROM public.pool_platform_workspace_entry_audit`),[{actor:'commish_alpha'}],'the refused edit left no record');
    // Opened again on what is stored now, the same edit goes through and is recorded as a second change.
    await rosterRowOf(other,'SYNTHETIC First Edit').getByRole('button').click();
    await other.locator('#workspaceEntryStatus').selectOption('inactive');
    await other.locator('#workspaceEntryReason').fill('Deactivated after reading the newer name');
    await other.locator('#workspaceEntryPreview').click();
    await other.locator('#workspaceEntryConfirm').click();
    await shown(other,'workspaceRosterNotice',/Participant entry updated/);
    assert.deepEqual(await rows(`SELECT actor_auth_user_id AS actor,next_status FROM public.pool_platform_workspace_entry_audit ORDER BY performed_at`),
      [{actor:'commish_alpha',next_status:'active'},{actor:'cocommish_alpha',next_status:'inactive'}]);
  },{workspace:true});

  check('a removed role is noticed on a refused read: no reload, no refocus and no change is needed',async({page})=>{
    await attestAs('commish_alpha',week.w9,0,FINALS.w9);
    await setRole('workspace_helper','helper@e2e.invalid','scorekeeper');
    await signIn(page,'helper@e2e.invalid',WS.link);
    await poolOpen(page);await openWeek(page,week.w9);
    await rosterRowOf(page,'SYNTHETIC Unclaimed').waitFor();
    await panel.quiet(page);
    await setRole('workspace_helper','helper@e2e.invalid',null);
    // The page stays in front and is only read from. A week's read answers "not found" to an account without access,
    // as it does for a week that is gone: the page asks the pool itself, and leaves.
    await page.locator('#workspacePicks summary').click();
    await shown(page,'poolPickerError',/You no longer have access to the pool that was open/);
    assert.deepEqual(await visibleParts(page),[],'no part of the workspace is on screen');
    assert.equal(await page.locator('#entriesBody tr').count(),0,'no roster row is left in the page');
  },{workspace:true});

  check('the editor waits for a revocation that is on its way, and a saved entry can be managed again when the pool could not be read back',async({page})=>{
    await asSubject('commish_alpha',`SELECT public.pool_platform_create_email_invite('${WS.unclaimed}','alice@e2e.invalid')`);
    await signIn(page,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(page);
    const row=rosterRowOf(page,'SYNTHETIC Unclaimed');
    await row.getByRole('button').click();
    // The answer to the revocation is held back: until it is in, the editor cannot be closed, which would discard it.
    let release;const held=new Promise(resolve=>{release=resolve});
    await page.route('**/rpc/pool_platform_workspace_revoke_invite',async route=>{await held;await route.continue()});
    await page.locator('#workspaceInviteRevoke').click();
    await page.locator('#workspaceInviteRevokeConfirm').click();
    await shown(page,'workspaceEntryInviteStatus',/Revoking the invitation/);
    assert.equal(await page.locator('#workspaceEntryCancel').isDisabled(),true,'the editor cannot be closed while the answer is out');
    release();
    await shown(page,'workspaceRosterNotice',/Invitation revoked/);
    await row.getByText('Not invited',{exact:true}).waitFor();
    assert.equal(await page.locator('#workspaceEntryCancel').isDisabled(),false);
    await page.unroute('**/rpc/pool_platform_workspace_revoke_invite');

    // A change is saved, and the read of the pool that follows it fails once: the roster is read again all the same,
    // so the entry can be opened again instead of every Manage button staying dead until the page is reloaded.
    let failed=false;
    await page.route('**/rpc/pool_platform_commissioner_context',async route=>{if(failed)return route.continue();failed=true;await route.abort()});
    await page.locator('#workspaceEntryStatus').selectOption('inactive');
    await page.locator('#workspaceEntryReason').fill('Paused while the pool could not be read back');
    await page.locator('#workspaceEntryPreview').click();
    await page.locator('#workspaceEntryConfirm').click();
    await shown(page,'workspaceRosterError',/The change was saved\. Reload to see the updated roster/);
    assert.equal(failed,true);
    assert.deepEqual(await rows(`SELECT status FROM public.pool_platform_entries WHERE id='${WS.unclaimed}'`),[{status:'inactive'}]);
    await row.getByRole('button').click();
    await page.locator('#workspaceEntryEditor').waitFor({state:'visible'});
    assert.equal(await page.locator('#workspaceEntryStatus').inputValue(),'inactive','the editor is filled from the saved version');
  },{workspace:true});

  for(const width of [375,390,430,1440]){
    check(`${width} CSS px: the workspace fits, every entry's action is on screen without scrolling sideways, and every control can be tapped`,async({page})=>{
      await attestAs('commish_alpha',week.w9,0,FINALS.w9);
      await asSubject('commish_alpha',`SELECT public.pool_platform_create_email_invite('${WS.unclaimed}','a.rather.long.address.for.layout@e2e.invalid')`);
      await sql(`INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name) VALUES
        ('${WS.season}','LONGNAME-ENTRY-CODE-024','SYNTHETIC A Participant With A Deliberately Long Display Name To Wrap')`);
      await signIn(page,'commish.alpha@e2e.invalid',WS.link);
      await poolOpen(page);await openWeek(page,week.w9);
      await page.locator('[data-manage-entry]').first().waitFor();
      await rosterRowOf(page,'SYNTHETIC Unclaimed').getByRole('button').click();
      await page.locator('#workspaceEntryEditor').waitFor({state:'visible'});
      // Every disclosure open, so that what is inside each is measured too.
      await page.evaluate(()=>{for(const details of document.querySelectorAll('details'))details.open=true});
      await panel.quiet(page);
      const layout=await page.evaluate(()=>{
        const shown=el=>el.getClientRects().length>0;
        const box=el=>{const b=el.getBoundingClientRect();return{left:b.left,right:b.right,height:b.height}};
        const name=el=>el.id||el.getAttribute('aria-label')||el.textContent.trim().slice(0,40)||el.tagName;
        const scroll=document.querySelector('#entriesCard .table-scroll');
        return{inner:innerWidth,page:document.documentElement.scrollWidth,rosterScrolls:scroll.scrollWidth-scroll.clientWidth,
          manage:[...document.querySelectorAll('[data-manage-entry]')].map(el=>({name:name(el),...box(el)})),
          controls:[...document.querySelectorAll('main button,main a,main select,main summary,main textarea,main input:not([type=checkbox]):not([type=file])')]
            .filter(shown).map(el=>({name:name(el),...box(el)})),
          wide:[...document.querySelectorAll('main .card, main .card *')].filter(shown).filter(el=>el.getBoundingClientRect().right>innerWidth+0.5).map(name).slice(0,5)};
      });
      assert.equal(layout.inner,width);
      assert.ok(layout.page<=width,`the page is ${layout.page}px wide`);
      assert.ok(layout.rosterScrolls<=1,`the roster scrolls sideways by ${layout.rosterScrolls}px inside its frame`);
      assert.equal(layout.manage.length,4);
      for(const control of layout.manage)assert.ok(control.left>=0&&control.right<=width+0.5,`${control.name} spans ${Math.round(control.left)}..${Math.round(control.right)}`);
      assert.deepEqual(layout.wide,[],'nothing in a card reaches past the right edge');
      assert.deepEqual(layout.controls.filter(control=>control.left<-0.5||control.right>width+0.5).map(control=>control.name),[],'no control is cut off');
      assert.deepEqual(layout.controls.filter(control=>control.height<44).map(control=>`${control.name}: ${control.height}px`),[],'every control is at least 44px tall');
    },{workspace:true,viewport:{width,height:850}});
  }

  check('the sign-in ends while the workspace is open: signed out in another tab, ended at the service, or replaced by another account',async({page,open,tab})=>{
    const entries=()=>rows(`SELECT entry_code FROM public.pool_platform_entries WHERE entry_code LIKE 'SES%' ORDER BY 1`);
    const reviewEntry=async(target,code)=>{
      await target.locator('#newEntryCode').fill(code);
      await target.locator('#newEntryName').fill(`Session check ${code}`);
      await target.locator('#previewNewEntry').click();
      await target.locator('#newEntryReview').waitFor({state:'visible'});
    };
    const signedOut=async target=>{
      await target.locator('#authCard').waitFor({state:'visible'});
      await shown(target,'authError',/You were signed out on this browser/);
      assert.deepEqual(await visibleParts(target),[],'the workspace is off the screen');
      assert.equal(await target.locator('#entriesBody tr').count(),0);
    };
    // 1. Signed out with the page's own button in another tab: this tab follows by itself, with no reload and no focus.
    await signIn(page,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(page);
    await reviewEntry(page,'SES1');
    const second=await tab(page);
    await second.goto(`${origin}${WS.link}`);
    await poolOpen(second);
    await second.locator('#signOut').click();
    await second.locator('#authCard').waitFor({state:'visible'});
    // The other tab's sign-out reaches this one through the core BroadcastChannel. Whether an engine under automation delivers
    // that event between two pages is written to the log; where it does not, the page is brought back into view,
    // which is what a person does before using it and asks the same question of the service. Chromium must deliver it.
    const byItself=await page.locator('#authCard').waitFor({state:'visible',timeout:4000}).then(()=>true,()=>false);
    console.log(`[${label}] a sign-out in another tab ${byItself?'reached the open workspace by itself':'did not reach the open workspace by itself; it was brought back into view'}`);
    if(engine==='chromium')assert.equal(byItself,true,'the open workspace follows a sign-out in another tab without being touched');
    if(!byItself)await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await signedOut(page);
    assert.equal(await page.locator('#newEntryReview').isVisible(),false);
    await second.close();

    // 2. The session ends at the Auth service while this page still holds what it loaded (signed out on another
    //    device, expired, removed): the page has no way to know until it asks. A change is not sent without asking.
    const again=await open();
    await signIn(again,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(again);
    await reviewEntry(again,'SES2');
    assert.equal(await again.evaluate(()=>fetch('/api/auth/sign-out',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}).then(r=>r.status)),200);
    await again.locator('#confirmNewEntry').click();
    await signedOut(again);
    assert.deepEqual(await entries(),[],'no change was sent after the session had ended');
    // The released core starts the page again with nothing of the ended sign-in in it, the pool in the address
    // included (restartAfterSignInChange): whoever signs in next is not shown which pool the last person had open.
    assert.equal(new URL(again.url()).search+new URL(again.url()).hash,'','the pool of the ended sign-in, and the mark, are out of the address');
    // Signing in again on the same page therefore opens no pool by itself for an account that manages more than
    // one: it is offered the pools it manages, and only those, and the one it chooses is opened and named in the address.
    await again.locator('#email').fill('commish.alpha@e2e.invalid');
    await again.locator('#sendCode').click();
    await again.locator('#otp').fill(E2E_OTP);
    await again.locator('#verifyCode').click();
    await again.locator('#poolPickerCard').waitFor({state:'visible'});
    assert.deepEqual(await visibleParts(again),[],'no pool is opened before one is chosen');
    assert.deepEqual((await again.locator('#authorizedPoolSelect option').evaluateAll(options=>options.map(option=>option.value))).sort(),
      ['e2e-alpha-pickem','e2e-alpha-secondary'],'the chooser offers the pools this account manages, and no other');
    await again.locator('#authorizedPoolSelect').selectOption(WS.slug);
    await again.locator('#openAuthorizedPool').click();
    await poolOpen(again);
    assert.equal(new URL(again.url()).search,`?pool=${WS.slug}`);
    await reviewEntry(again,'SES3');
    await again.locator('#confirmNewEntry').click();
    await shown(again,'newEntryResult',/Entry SES3 created/);
    assert.deepEqual(await entries(),[{entry_code:'SES3'}]);

    // 3. The same, noticed when the page comes back into view rather than by a change.
    assert.equal(await again.evaluate(()=>fetch('/api/auth/sign-out',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}).then(r=>r.status)),200);
    await again.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await signedOut(again);

    // 4. Another account signs in under the open page (the session cookie is the other account's now): the page starts
    //    over as that account and shows nothing of the first.
    const shared=await open();
    await signIn(shared,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(shared);
    await reviewEntry(shared,'SES4');
    assert.deepEqual(await shared.evaluate(async otp=>{
      const post=(path,body)=>fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}).then(r=>r.status);
      return [await post('/api/auth/sign-out',{}),await post('/api/auth/sign-in/email-otp',{email:'commish.beta@e2e.invalid',otp})];
    },E2E_OTP),[200,200]);
    await shared.locator('#confirmNewEntry').click();
    await poolOpen(shared,BETA);
    assert.equal(await shared.getByText(ALPHA).count(),0,'nothing of the first account’s pool is left');
    assert.doesNotMatch(await shared.locator('body').innerText(),/SYNTHETIC Alice|SYNTHETIC Bob|Session check/);
    assert.deepEqual(await entries(),[{entry_code:'SES3'}],'the first account’s pending change was not made as the second account');
  },{workspace:true});

  check('a sign-out notice arriving during a workspace check triggers a fresh check',async({page})=>{
    await signIn(page,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(page);
    await panel.quiet(page);

    let release;
    const held=new Promise(resolve=>{release=resolve});
    const contextPath='**/rpc/pool_platform_commissioner_context';
    await page.route(contextPath,async route=>{await held;await route.continue()},{times:1});
    try{
      // Hold the pool read after the running check has already confirmed the session.
      await Promise.all([page.waitForRequest(contextPath),page.evaluate(()=>window.dispatchEvent(new Event('focus')))]);
      const status=await page.evaluate(async()=>{
        const response=await fetch('/api/auth/sign-out',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
        // Deliver the core's data-free cross-tab notice during the pending read.
        const channel=new BroadcastChannel('pool-platform-sign-in');channel.postMessage('changed');channel.close();
        return response.status;
      });
      assert.equal(status,200);
    }finally{release()}

    await shown(page,'authError',/You were signed out on this browser/);
    assert.deepEqual(await visibleParts(page),[]);
    assert.equal(await page.locator('#entriesBody tr').count(),0);
  },{workspace:true});

  check('weeks and picks: a pick is entered for a participant before the deadline, a participant’s own pick is never replaced, and nothing can be entered after the deadline',async({page})=>{
    const W10={[`2026_10_BUF_MIA`]:'away',[`2026_10_DAL_NYG`]:'home'};
    await asSubject('alice',`SELECT public.pool_platform_submit_entry('${week.w10}','${WS.alice}','participant','${JSON.stringify({picks:W10})}')`);
    const picks=()=>rows(`SELECT e.entry_code AS entry,w.week,s.source,s.revision,s.payload FROM public.pool_platform_submissions s
      JOIN public.pool_platform_entries e ON e.id=s.entry_id JOIN public.pool_platform_weeks w ON w.id=s.week_id
      WHERE w.week IN (10,11) ORDER BY w.week,e.entry_code`);
    const alices=()=>sql(`SELECT md5(s::text) FROM public.pool_platform_submissions s WHERE s.week_id='${week.w10}' AND s.entry_id='${WS.alice}'`);
    const own=await alices();
    await signIn(page,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(page);await openWeek(page,week.w10);
    await page.locator('#weekStatus').filter({hasText:/Week 10 · Open for picks/}).waitFor();
    // The season's weeks at a glance, with the one being worked on marked.
    assert.deepEqual(await page.locator('#workspaceWeekList li').evaluateAll(items=>items.map(item=>[item.querySelector('strong').textContent,
      item.querySelector('span').textContent.split(' · deadline ')[0],item.getAttribute('aria-current')])),
      [['Week 9','Locked',null],['Week 10','Open for picks','true'],['Week 11','Picks closed',null],['Week 12','Locked',null],['Week 13','Final',null]]);
    assert.deepEqual([await page.locator('#workspacePicksIn').textContent(),await page.locator('#workspacePicksMissing').textContent()],['1','2']);
    // Only entries without a pick of their own are offered: Alice submitted hers.
    assert.deepEqual(await page.locator('#guidedEntry option').allTextContents(),['SYNTHETIC Bob · A2','SYNTHETIC Unclaimed · A3']);
    await page.locator('#guidedEntry').selectOption(WS.unclaimed);
    await page.locator('.guidedChoice[data-game="2026_10_BUF_MIA"]').selectOption('home');
    await page.locator('.guidedChoice[data-game="2026_10_DAL_NYG"]').selectOption('home');
    await page.locator('#guidedPreview').click();
    await shown(page,'previewHelp',/^1 entry ready to save/);
    assert.deepEqual(await picks(),[{entry:'A1',week:10,source:'participant',revision:1,payload:{picks:W10}}],'a preview saves nothing');
    await page.locator('#confirmImport').click();
    await shown(page,'importResult',/^1 pick saved/);
    await rosterRowOf(page,'SYNTHETIC Unclaimed').getByText('Entered by commissioner',{exact:true}).waitFor();
    assert.deepEqual([await page.locator('#workspacePicksIn').textContent(),await page.locator('#workspacePicksMissing').textContent()],['2','1']);
    await page.locator('#workspaceRosterFilter').selectOption('missing');
    assert.match(await page.locator('#workspaceRosterCount').textContent(),/^1 of 3/);
    await rosterRowOf(page,'SYNTHETIC Bob').waitFor();
    await page.locator('#workspaceRosterFilter').selectOption('all');
    // A file that names the entry whose participant already picked: reported, and nothing in the file is saved.
    await page.locator('#advancedImport summary').click();
    await page.locator('#importText').fill('entry_code,2026_10_BUF_MIA,2026_10_DAL_NYG\nA1,home,away\nA2,away,away');
    await page.locator('#runImport').click();
    await shown(page,'importError',/1 problem\(s\) found\. No picks were saved/);
    assert.match(await page.locator('#resultBody').textContent(),/A pick was already submitted using a different method\. It will not be changed/);
    assert.equal(await page.locator('#confirmImport').isDisabled(),true);
    // The same asked of the database directly: refused for that entry, in so many words.
    const forced=await rpc(page,'pool_platform_submit_batch',{p_week_id:week.w10,p_source:'commissioner_import',p_items:[{entry_id:WS.alice,payload:{picks:{'2026_10_BUF_MIA':'home','2026_10_DAL_NYG':'away'}}}]});
    assert.deepEqual([forced.status,forced.body[0].ok,forced.body[0].code],[200,false,'source_conflict:participant']);
    assert.equal(await alices(),own,'the participant’s own pick is byte-identical');
    // The picks of an open week are sealed for the commissioner too.
    await page.locator('#workspacePicks summary').click();
    await shown(page,'workspacePicksStatus',/^Picks are sealed until the deadline/);
    assert.equal(await page.locator('#workspacePicksRows li').count(),0);

    // A week whose deadline has passed, still 'open': nothing can be entered, by the page or around it.
    await openWeek(page,week.w11);
    await page.locator('#weekStatus').filter({hasText:/Week 11 · The deadline has passed; picks cannot be changed/}).waitFor();
    assert.equal(await page.locator('#guidedPreview').isDisabled(),true);
    const late=await rpc(page,'pool_platform_submit_batch',{p_week_id:week.w11,p_source:'commissioner_import',p_items:[{entry_id:WS.unclaimed,payload:{picks:{'2026_11_DEN_CAR':'home','2026_11_DET_CHI':'home'}}}]});
    assert.deepEqual([late.status,late.body[0].ok,late.body[0].code],[200,false,'deadline_passed']);
    const lateManual=await rpc(page,'pool_platform_submit_entry',{p_week_id:week.w11,p_entry_id:WS.unclaimed,p_source:'commissioner_manual',p_payload:{picks:{'2026_11_DEN_CAR':'home','2026_11_DET_CHI':'home'}}});
    assert.equal(lateManual.message,'deadline_passed');
    // And a locked week.
    await openWeek(page,week.w9);
    await page.locator('#weekStatus').filter({hasText:/Week 9 · This week is not open for new picks/}).waitFor();
    assert.equal(await page.locator('#guidedPreview').isDisabled(),true);
    assert.equal((await rpc(page,'pool_platform_submit_entry',{p_week_id:week.w9,p_entry_id:WS.unclaimed,p_source:'commissioner_manual',
      p_payload:{picks:{[games.w9[0]]:'home',[games.w9[1]]:'home'}}})).message,'week_not_open');
    assert.deepEqual(await picks(),[{entry:'A1',week:10,source:'participant',revision:1,payload:{picks:W10}},
      {entry:'A3',week:10,source:'commissioner_import',revision:1,payload:{picks:{'2026_10_BUF_MIA':'home','2026_10_DAL_NYG':'home'}}}],
      'one pick was entered, before its deadline; none after');
  },{workspace:true});

  // The routine the owner runs with a real sign-in on the protected preview (signed-in-acceptance.mjs
  // --workspace-revoked), here with the stand-in backend and automated sign-in.
  const removedRole=account=>({pool:{id:WS.pool,slug:WS.slug,name:ALPHA},seasonId:WS.season,season:2026,closedWeekId:week.w9,existingWeek:9,
    claimedEntry:{id:WS.alice,code:'A1'},account});
  const removedRoleRun=(target,tab,account,requireReviewedInvite)=>runWorkspaceRevokedCheck({newPage:()=>tab(target),origin,dataApi:DATA_API_PATH,timeout:TIMEOUT,
    requireReviewedInvite,
    expectedIssuer:'https://e2e-fixture.invalid',scenario:removedRole(account),signIn:(tabPage,who,pagePath)=>signIn(tabPage,who.email,pagePath),
    signOut:async tabPage=>{await tabPage.locator('#signOut').click();await tabPage.locator('#authCard').waitFor({state:'visible'})}});
  for(const followup of [true,false]){
    check(`the owner's removed-role routine passes for an account whose role was removed, with and without a pool and an entry of its own${followup?'':', on a backend without the follow-up migration'}`,async({page,tab,open})=>{
      await attestAs('commish_alpha',week.w9,0,FINALS.w9);
      // One account with nothing else, and one like the account on the QA branch: it manages a pool of its own
      // elsewhere and owns an entry in this pool.
      for(const [subject,email] of [['workspace_helper','helper@e2e.invalid'],['commish_beta','commish.beta@e2e.invalid']]){
        await setRole(subject,email,'assistant');
        await setRole(subject,email,null);
      }
      await sql(`INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name,owner_auth_user_id) VALUES ('${WS.season}','B9','SYNTHETIC Other Tenant Owner','commish_beta')`);
      const before=await workspaceState({inviteAudit:followup});
      const alone=await removedRoleRun(page,tab,{email:'helper@e2e.invalid',label:'the helper',ownsEntry:false},followup);
      assert.deepEqual(alone.filter(r=>r.result!=='PASS'),[]);
      assert.equal(alone.find(r=>r.check==='the saved pool link does not open the pool').detail,'the pool chooser is shown');
      const withOwn=await removedRoleRun(await open(),tab,{email:'commish.beta@e2e.invalid',label:'the other tenant’s owner',ownsEntry:true},followup);
      assert.deepEqual(withOwn.filter(r=>r.result!=='PASS'),[]);
      assert.equal(withOwn.find(r=>r.check==='the saved pool link does not open the pool').detail,'a pool of the account’s own is shown instead');
      for(const results of [alone,withOwn]){
        assert.ok(summarize(results).pass>=30,`${summarize(results).pass} checks`);
        assert.equal(results.find(r=>r.check==='direct call refused: revoke an invitation').detail,followup?'400 commissioner_required':'not installed on this backend');
        assert.equal(results.find(r=>r.check==='direct call refused: revoke the reviewed invitation').detail,
          followup?'400 commissioner_required':'not installed on this backend');
        for(const what of ['invite a pool role','withdraw a pool role invitation'])
          assert.equal(results.find(r=>r.check===`direct call refused: ${what}`).detail,followup?'400 commissioner_required':'not installed on this backend',what);
      }
      assert.ok(withOwn.some(r=>r.check==='as the owner of an entry the account still reads the season standings (a participant’s access, not the role’s)'&&r.result==='PASS'));
      assert.ok(alone.some(r=>r.check==='with no entry of its own the account reads nothing of the season standings'&&r.result==='PASS'));
      assert.equal(await workspaceState({inviteAudit:followup}),before,'two runs wrote nothing');
    },{workspace:true,followup});
  }
  check('the removed-role routine reports FAIL, never PASS, for an account that still has the role, and none of its calls can write even for a commissioner',async({page,tab,open})=>{
    await attestAs('commish_alpha',week.w9,0,FINALS.w9);
    await setRole('workspace_helper','helper@e2e.invalid','assistant');
    const before=await workspaceState();
    const results=await removedRoleRun(page,tab,{email:'helper@e2e.invalid',label:'the helper, still a Roster assistant',ownsEntry:false});
    assert.deepEqual(results.filter(r=>r.result==='FAIL').map(r=>r.check),['the account is not offered the pool to manage'],'it stops at the first sign that the account has access');
    assert.equal(results.some(r=>/^direct call/.test(r.check)),false,'and tries none of the calls');
    assert.equal(await workspaceState(),before);
    // Every call of the routine, made by the tenant's commissioner, who may do all of it: each is turned down for
    // what it asked, or is a read, and not a row changes. This is what makes the routine safe to run anywhere.
    const commish=await open();
    await signIn(commish,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(commish);
    const answers=[];
    for(const probe of [...removedRoleProbes(removedRole({})),...staffInvitationProbes(removedRole({}))]){
      const answer=await rpc(commish,probe.name,probe.args);
      const got=answer.status===200?'200':answer.message;
      answers.push([probe.what,got,probe.allowed.includes(got)]);
    }
    assert.deepEqual(answers.filter(([,,expected])=>!expected),[],'each call is answered as the routine says an account with access is answered');
    assert.deepEqual((await rpc(commish,'pool_platform_workspace_revoke_invite',{p_season_id:WS.season,p_entry_id:WS.alice})).body,{changed:false,revoked:0});
    assert.equal(await workspaceState(),before,'nothing was written by any of them');
  },{workspace:true});

  // What the hosted QA branch holds until the follow-up migration is applied there: the two 20261117 migrations.
  // G2 / W0: the owner's hosted Workspace acceptance (workspace-acceptance-core.mjs) passes here with automated sign-in. It
  // runs against the hosted staging site the same way, with a person signing in (hosted-workspace-acceptance.mjs). The
  // roles mirror staging: the tenant's commissioner, a participant of the pool, and another tenant's commissioner, who is
  // refused the pool, then invited, accepts, becomes Roster assistant and is removed.
  // The G2 backend: a second pool of the same tenant whose season holds exactly 512 counted entries, as staging's capacity
  // fixture does, and the Pool Alerts schema for announcements (installed on staging, absent from this backend otherwise).
  const CAPACITY_SEASON='c0000000-0000-4000-8000-0000000000c1';
  const g2Backend=async()=>{
    await sql(`INSERT INTO public.pool_platform_pools(id,tenant_id,slug,display_name,sport,pool_type,status,rules,branding)
        SELECT 'b0000000-0000-4000-8000-0000000000c1',tenant_id,'e2e-alpha-capacity','E2E Alpha Capacity',sport,pool_type,status,rules,branding
        FROM public.pool_platform_pools WHERE id='${WS.pool}';
      INSERT INTO public.pool_platform_seasons(id,pool_id,season,status,config)
        SELECT '${CAPACITY_SEASON}','b0000000-0000-4000-8000-0000000000c1',season,status,config
        FROM public.pool_platform_seasons WHERE id='${WS.season}';
      INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name,status)
        SELECT '${CAPACITY_SEASON}','CAP'||g,'Synthetic capacity fixture '||g,'active' FROM generate_series(1,512) g`);
    for(const file of ['20261127_pool_alerts.sql','20261128_pool_alerts_device_tests.sql'])
      execFileSync('psql',['-X','-q','-v','ON_ERROR_STOP=1','-d',database,'-f',path.join(appDir,'migrations',file)],{stdio:'pipe'});
  };
  const counted=()=>sql(`SELECT count(*) FROM public.pool_platform_entries WHERE season_id='${CAPACITY_SEASON}' AND status IN ('active','eliminated')`);
  const G2_ACCOUNTS=Object.freeze({commissioner:{label:'the Alpha commissioner',email:'commish.alpha@e2e.invalid'},
    participant:{label:'Alice, a participant of the pool',email:'alice@e2e.invalid'},
    outsider:{label:'the Beta commissioner',email:'commish.beta@e2e.invalid'}});
  const G2_FIXTURES=Object.freeze({pool:{slug:WS.slug,name:ALPHA},capacity:{slug:'e2e-alpha-capacity',name:'E2E Alpha Capacity'}});
  const g2SignOut=async page=>{await page.locator('#signOut').click();await page.locator('#authCard').waitFor({state:'visible'})};

  check('G2: the owner\'s hosted Workspace acceptance routine passes every check against this backend',async({open})=>{
    await g2Backend();
    assert.equal(await counted(),'512');
    const accounts=G2_ACCOUNTS;
    const lines=[];
    const result=await runWorkspaceAcceptance({session:()=>open(),origin,dataApi:DATA_API_PATH,
      fixtures:{pool:{slug:WS.slug,name:ALPHA},capacity:{slug:'e2e-alpha-capacity',name:'E2E Alpha Capacity'}},accounts,
      signIn:async(page,account,pagePath)=>{await signIn(page,account.email,pagePath);return{address:account.email}},
      signOut:async page=>{await page.locator('#signOut').click();await page.locator('#authCard').waitFor({state:'visible'})},
      widths:[375,390,430],log:line=>lines.push(line)});
    assert.deepEqual(result.checks.filter(check=>check.status!=='PASS').map(check=>`${check.id} ${check.status}: ${check.details.at(-1)}`),[],lines.join('\n'));
    assert.equal(result.totals.pass,result.checks.length);
    // What the routine did is what it says it did, read back from the database it ran against.
    assert.equal(await sql(`SELECT count(*) FROM public.pool_platform_entries WHERE season_id='c0000000-0000-4000-8000-0000000000c1' AND status IN ('active','eliminated')`),'512');
    // A removed role keeps its row, without a role, so that it is never handed back; the audit holds the whole story.
    assert.deepEqual(await rows(`SELECT auth_user_id,role FROM public.pool_platform_workspace_staff`),[{auth_user_id:'commish_beta',role:null}],
      'no pool role is left in the end');
    assert.deepEqual(await rows(`SELECT previous_role,next_role,actor_auth_user_id AS actor FROM public.pool_platform_workspace_staff_audit ORDER BY performed_at`),
      [{previous_role:null,next_role:'viewer',actor:'commish_beta'},{previous_role:'viewer',next_role:'assistant',actor:'commish_alpha'},
        {previous_role:'assistant',next_role:null,actor:'commish_alpha'}],'accepted by the invited person, then changed and removed by the commissioner');
    assert.deepEqual(await rows(`SELECT role,claimed_at IS NOT NULL AS claimed FROM public.pool_platform_workspace_staff_invites`),[{role:'viewer',claimed:true}]);
    assert.deepEqual(await rows(`SELECT count(*)::int AS live FROM pool_platform_alerts.announcements WHERE withdrawn_at IS NULL`),[{live:0}],'the announcement was withdrawn');
    const byId=Object.fromEntries(result.checks.map(c=>[c.id,c]));
    assert.match(byId.X0.details.at(-1),/nothing was left behind/);
    assert.match(byId.X1.details.at(-1),/nothing was left behind/,'a passing run undid everything itself');
  },{workspace:true});

  // G2 of 2026-11-29 on hosted staging: the participant's window was the commissioner's account, the announcement was
  // posted anyway, and its withdrawal was then blocked. Now: a window signed in as the wrong account is signed out and asked
  // again, and while any of the three accounts is not proved, nothing at all is written.
  check('G2: a window signed in as the wrong account is signed out and asked again, and nothing is written until all three are proved',async({open})=>{
    await g2Backend();
    // What an earlier run left: it must stay exactly as it is while the accounts are not all proved (X0 and X1 never run).
    await asSubject('commish_alpha',`SELECT public.pool_platform_alerts_post_announcement('${WS.pool}','SYNTHETIC G2 acceptance earlier','Left by an interrupted run.')`);
    await asSubject('commish_alpha',`SELECT public.pool_platform_workspace_invite_staff('${WS.pool}','commish.beta@e2e.invalid','viewer',168)`);
    const before=await workspaceState();
    const announcements=()=>sql(`SELECT count(*) FROM pool_platform_alerts.announcements WHERE withdrawn_at IS NULL`);
    const asked=[];
    const lines=[];
    const result=await runWorkspaceAcceptance({session:()=>open(),origin,dataApi:DATA_API_PATH,fixtures:G2_FIXTURES,accounts:G2_ACCOUNTS,
      // The person gets it wrong: the participant's window first with the commissioner's address, then right; the
      // outsider's window every time with the participant's address.
      signIn:async(page,account,pagePath,{attempt})=>{
        asked.push([account.email,attempt]);
        const used=account===G2_ACCOUNTS.participant&&attempt===1?G2_ACCOUNTS.commissioner.email
          :account===G2_ACCOUNTS.outsider?G2_ACCOUNTS.participant.email:account.email;
        await signIn(page,used,pagePath);
        return{address:used};
      },
      signOut:g2SignOut,widths:[375],log:line=>lines.push(line)});
    const status=Object.fromEntries(result.checks.map(c=>[c.id,c.status]));
    assert.equal(status.U1,'PASS');
    assert.equal(status.U2,'PASS',lines.join('\n'));
    assert.match(result.checks.find(c=>c.id==='U2').details.at(-1),/at sign-in 2/);
    assert.equal(status.U3,'FAIL');
    assert.match(result.checks.find(c=>c.id==='U3').details.at(-1),/another account than the expected one \(the participant's\), 3 times: the run stops before anything is written/);
    for(const id of ['X0','C1','C2','A1','P0','A2','A3','P1','I1','S1','S2','R1','R2','R3','V1','I2','K1','X1'])assert.equal(status[id],'BLOCKED',id);
    assert.equal(status.Z1,'PASS');
    assert.deepEqual(asked,[['commish.alpha@e2e.invalid',1],['alice@e2e.invalid',1],['alice@e2e.invalid',2],
      ['commish.beta@e2e.invalid',1],['commish.beta@e2e.invalid',2],['commish.beta@e2e.invalid',3]],'each wrong sign-in is asked again, at most three times');
    assert.equal(await workspaceState(),before,'nothing of the Workspace was written, the earlier run\'s open invitation included');
    assert.equal(await announcements(),'1','no announcement was posted, and the earlier one was not withdrawn');
    assert.equal(await counted(),'512','the capacity season was not touched');
    assert.ok(!JSON.stringify(result).includes('@e2e.invalid'),'no address in the results');
    assert.ok(!lines.join('\n').includes('@e2e.invalid'),'no address in the log');
  },{workspace:true});

  // A rerun after an interrupted one, in windows like the owner's: X0 undoes what was left (the announcement still up, an
  // open role invitation, a role still held, an open participant invitation of an added entry); Netlify's HUD is in
  // every page; the commissioner's window is zoomed to 90% until the person sets it back, the participant's stays zoomed.
  check('G2: a rerun undoes what an interrupted run left, measures only at 100% zoom, and leaves Netlify\'s HUD out of the layout',async({open})=>{
    await g2Backend();
    // The interrupted run: an announcement up, the Beta commissioner holding a role, a later invitation open to them, and
    // an entry it added with an open participant invitation. A G2 room entry already in the capacity season.
    await asSubject('commish_alpha',`SELECT public.pool_platform_alerts_post_announcement('${WS.pool}','SYNTHETIC G2 acceptance earlier','Left by an interrupted run.')`);
    await setRole('commish_beta','commish.beta@e2e.invalid','viewer');
    await setRole('commish_beta','commish.beta@e2e.invalid','assistant');
    await asSubject('commish_alpha',`SELECT public.pool_platform_workspace_invite_staff('${WS.pool}','commish.beta@e2e.invalid','viewer',168)`);
    await asSubject('commish_alpha',`SELECT public.pool_platform_create_entry('${WS.season}','G2EARLIER','SYNTHETIC G2 corrected earlier')`);
    const added=(await sql(`SELECT id FROM public.pool_platform_entries WHERE entry_code='G2EARLIER'`)).trim();
    await asSubject('commish_alpha',`SELECT public.pool_platform_create_email_invite('${added}','g2-acceptance-earlier@acceptance.invalid',168)`);
    await sql(`UPDATE public.pool_platform_entries SET display_name='SYNTHETIC G2 room earlier' WHERE season_id='${CAPACITY_SEASON}' AND entry_code='CAP512'`);
    // Netlify's HUD as found on staging: a frame wider than the page, appended to the body by the host's script (here after
    // the content, so that it widens the page without covering a control: on staging the sign-outs went through).
    // Init scripts run in every frame, the HUD's own included: only the page itself gets one.
    const hud=()=>{if(window.top!==window)return;addEventListener('DOMContentLoaded',()=>{const box=document.createElement('div');const frame=document.createElement('iframe');
      frame.id='nl-hud-frame';frame.style.display='block';frame.style.width='1600px';frame.style.height='48px';
      frame.style.border='0';box.append(frame);document.body.append(box)})};
    // A 90% browser zoom as the page sees it (the real one, in headed Chromium, is pinned by g2-layout-guard.test.mjs).
    const zoom=()=>{if(window.top!==window)return;window.__g2Zoom=0.9;
      for(const name of ['innerWidth','devicePixelRatio']){
        const real=Object.getOwnPropertyDescriptor(window,name)??Object.getOwnPropertyDescriptor(Window.prototype,name);
        Object.defineProperty(window,name,{configurable:true,get(){const value=real.get.call(window);
          return !window.__g2Zoom?value:name==='innerWidth'?Math.floor(value/window.__g2Zoom):value*window.__g2Zoom}});
      }};
    const roles=['commissioner','participant','outsider'];
    const windows={};
    const session=async role=>{const page=await open();await page.context().addInitScript(hud);if(role!=='outsider')await page.context().addInitScript(zoom);windows[role]=page;return page};
    const told=[];
    const lines=[];
    let made=0;
    const result=await runWorkspaceAcceptance({session:async()=>session(roles[made++]),origin,dataApi:DATA_API_PATH,fixtures:G2_FIXTURES,accounts:G2_ACCOUNTS,
      signIn:async(page,account,pagePath)=>{await signIn(page,account.email,pagePath);return{address:account.email}},
      signOut:g2SignOut,widths:[375,430],log:line=>lines.push(line),stamp:'rerun',expectedPixelRatio:emulation.deviceScaleFactor??1,zoomWaitMs:1500,
      // The person sets the commissioner's window back to 100%; the participant's window is left zoomed.
      onZoomed:async info=>{told.push(`${info.role} ${info.width}`);if(info.role==='commissioner')await windows.commissioner.evaluate(()=>{window.__g2Zoom=0})}});
    const byId=Object.fromEntries(result.checks.map(c=>[c.id,c]));
    assert.deepEqual(result.checks.filter(c=>c.status!=='PASS').map(c=>c.id),['P1'],lines.join('\n'));
    assert.equal(byId.P1.status,'BLOCKED');
    assert.match(byId.P1.details.at(-1),/^not measured at 375px: the page is laid out 416 CSS px wide for 375 px asked for \(the browser window is zoomed to 90%; devicePixelRatio [\d.]+\): the layout was not measured.*not set back to 100%.*; 430px \(not tried: the window is still zoomed\)$/);
    assert.deepEqual(told,['commissioner 375','participant 375']);
    assert.match(byId.C2.details.join(' '),/Netlify's HUD \(#nl-hud-frame\) was in the page, reaching past the screen, and was hidden while measuring/);
    assert.match(byId.C2.details.at(-1),/at 100% zoom/);
    const undone=byId.X0.details.at(-1);
    for(const what of ['announcement "SYNTHETIC G2 acceptance earlier" withdrawn',"the outsider's open viewer invitation withdrawn",
      "the outsider's assistant role removed",'the open invitation of "SYNTHETIC G2 corrected earlier" withdrawn'])
      assert.ok(undone.includes(what),`${what} — ${undone}`);
    assert.match(byId.X1.details.at(-1),/nothing was left behind/);
    assert.deepEqual(await rows(`SELECT title FROM pool_platform_alerts.announcements WHERE withdrawn_at IS NULL`),[]);
    assert.deepEqual(await rows(`SELECT count(*)::int AS open FROM public.pool_platform_email_invite_grants WHERE claimed_at IS NULL AND revoked_at IS NULL AND email_normalized LIKE '%@acceptance.invalid'`),[{open:0}]);
    assert.deepEqual(await rows(`SELECT count(*)::int AS held FROM public.pool_platform_workspace_staff WHERE role IS NOT NULL`),[{held:0}]);
    // The earlier run's room entry is the place freed for good: the fixture's own entries all stay counted.
    assert.equal(await counted(),'512');
    assert.deepEqual(await rows(`SELECT display_name,status FROM public.pool_platform_entries WHERE season_id='${CAPACITY_SEASON}' AND (status<>'active' OR display_name LIKE 'SYNTHETIC G2%') ORDER BY display_name`),
      [{display_name:'SYNTHETIC G2 room earlier',status:'inactive'},{display_name:'SYNTHETIC G2 room rerun',status:'active'}]);
  },{workspace:true});

  // A sign-in code sent to the expected address that signs the window in as another account would be the application's
  // defect: the run stops where it is, writes nothing and signs nobody out, so the sessions stay as evidence.
  check('G2: a session that is not the address the code was sent to stops the run and is left signed in as evidence',async({open})=>{
    await g2Backend();
    const before=await workspaceState();
    const windows=[];
    const result=await runWorkspaceAcceptance({session:async()=>{const page=await open();windows.push(page);return page},origin,dataApi:DATA_API_PATH,
      fixtures:G2_FIXTURES,accounts:G2_ACCOUNTS,
      // Stands in for the defect: the code goes to Alice's address, and the window ends up as another account.
      signIn:async(page,account,pagePath)=>{await signIn(page,account===G2_ACCOUNTS.participant?'helper@e2e.invalid':account.email,pagePath);return{address:account.email}},
      signOut:g2SignOut,widths:[375]});
    const byId=Object.fromEntries(result.checks.map(c=>[c.id,c]));
    assert.equal(byId.U1.status,'PASS');
    assert.equal(byId.U2.status,'FAIL');
    assert.match(byId.U2.details.at(-1),/^IDENTITY MISMATCH: the sign-in code was sent to the expected address, but the window is signed in as another account/);
    assert.equal(byId.Z1.status,'BLOCKED');
    assert.match(byId.Z1.details.at(-1),/every window is left signed in/);
    assert.deepEqual(await Promise.all(windows.map(async page=>(await whoAmI(page))?.sub)),['commish_alpha','workspace_helper'],'both windows still signed in');
    assert.equal(await workspaceState(),before,'nothing written');
  },{workspace:true});

  // The cleanup removes only what this routine gives: an outsider role of another kind is a finding, left as it is.
  check('G2: a pool role of the outsider that this routine never gives is left as it is, and the run writes nothing',async({open})=>{
    await g2Backend();
    await setRole('commish_beta','commish.beta@e2e.invalid','scorekeeper');
    const before=await workspaceState();
    const result=await runWorkspaceAcceptance({session:()=>open(),origin,dataApi:DATA_API_PATH,fixtures:G2_FIXTURES,accounts:G2_ACCOUNTS,
      signIn:async(page,account,pagePath)=>{await signIn(page,account.email,pagePath);return{address:account.email}},signOut:g2SignOut,widths:[375]});
    const byId=Object.fromEntries(result.checks.map(c=>[c.id,c]));
    assert.deepEqual(['U1','U2','U3'].map(id=>byId[id].status),['PASS','PASS','PASS']);
    assert.equal(byId.X0.status,'FAIL');
    assert.match(byId.X0.details.at(-1),/the outsider holds the scorekeeper role in the pool, which this routine never gives: left as it is/);
    assert.ok(result.checks.filter(c=>!['U1','U2','U3','X0','Z1'].includes(c.id)).every(c=>c.status==='BLOCKED'));
    assert.deepEqual(await rows(`SELECT role FROM public.pool_platform_workspace_staff WHERE auth_user_id='commish_beta'`),[{role:'scorekeeper'}]);
    assert.equal(await workspaceState(),before,'nothing written');
  },{workspace:true});

  // The hosted runner's own windows and prompts (hostedWindows, the code the owner runs), against this backend, with a
  // simulated person reading the terminal: every prompt names the exact address and the window's form already holds it.
  // The person first signs the participant's window in with the commissioner's address, as on 2026-11-29; the runner signs
  // that window out and asks again, and the run passes once the right account is in.
  check('G2: the hosted runner\'s own windows name the exact address, fill it in, and catch a sign-in with the wrong one',async()=>{
    await g2Backend();
    const accounts=Object.fromEntries(Object.entries(G2_ACCOUNTS).map(([role,account])=>[role,{...account,title:role.toUpperCase()}]));
    const printed=[],acted=[],pages={};
    const person=async(role,address,attempt)=>{
      const page=pages[role];
      // What the person sees in the window before typing anything: the expected address, already in the form.
      acted.push([role,attempt,await page.locator('#email').inputValue()===address]);
      if(role==='participant'&&attempt===1)await page.locator('#email').fill(accounts.commissioner.email);
      await page.locator('#sendCode').click();
      await page.locator('#otp').fill(E2E_OTP);
      await page.locator('#verifyCode').click();
    };
    const pending=[];
    const print=text=>{
      printed.push(text);
      const asked=/window \d \((\w+)\) is in front\. Sign in there as:\n\n {8}(\S+)\n/.exec(text);
      if(asked){const role=asked[1].toLowerCase();pending.push(person(role,asked[2],acted.filter(([r])=>r===role).length+1).catch(error=>{printed.push(`PERSON ${role}: ${error.message}`)}))}
    };
    const hosted=hostedWindows({browser,origin,accounts,signInTimeout:60,zoomTimeout:0,print,
      refuse:config=>config.includes(`${origin}${DATA_API_PATH}`)?null:'not the stand-in build',
      contextOptions:{...emulation,ignoreHTTPSErrors:true,serviceWorkers:'block'}});
    const lines=[];
    let result;
    try{
      result=await runWorkspaceAcceptance({session:async role=>(pages[role]=await hosted.session(role)),origin,dataApi:DATA_API_PATH,
        fixtures:G2_FIXTURES,accounts,signIn:hosted.signIn,signOut:hosted.signOut,widths:[375],log:line=>lines.push(line),
        expectedPixelRatio:emulation.deviceScaleFactor??1,onZoomed:hosted.onZoomed});
      await Promise.all(pending);
    }finally{await hosted.close()}
    assert.deepEqual(result.checks.filter(c=>c.status!=='PASS').map(c=>`${c.id} ${c.status}: ${c.details.at(-1)}`),[],`${lines.join('\n')}\n${printed.join('\n')}`);
    assert.match(result.checks.find(c=>c.id==='U2').details.at(-1),/at sign-in 2/);
    const prompts=printed.filter(text=>/Sign in there as:/.test(text));
    assert.deepEqual(prompts.map(text=>/\n {8}(\S+)\n/.exec(text)[1]),
      ['commish.alpha@e2e.invalid','alice@e2e.invalid','alice@e2e.invalid','commish.beta@e2e.invalid'],'every prompt names the exact address');
    assert.match(prompts[2],/^\n>>> window 2 \(PARTICIPANT\) was signed in as another account, so it was signed out \(sign-in 2 of 3\)\./);
    assert.deepEqual(acted,[['commissioner',1,true],['participant',1,true],['participant',2,true],['outsider',1,true]],'the form held the address each time');
    assert.ok(printed.some(text=>/Carried to the other windows: the site's own host-login cookie\(s\) \(none\)\. Not carried: the application's session/.test(text)));
    assert.ok(!JSON.stringify(result).includes('@e2e.invalid'),'no address in the results');
  },{workspace:true});

  // Only the host's own login crosses from one window to the next: whatever else the first window holds (above all the
  // application's session cookie) does not, so a later window starts signed out of the application.
  check('G2: of the first window\'s cookies, only the host-login cookie reaches the other windows; the application session never does',async({open})=>{
    // The cause on 2026-11-29: the runner waited for locator('#authCard,#signOut').first(), which is the hidden Sign out
    // button (it comes first in the page), so the wait ended only once someone had signed in, and the storage state taken
    // then held that session. The runner now waits for whichever of the two is shown.
    const fresh=await open();
    await fresh.goto(`${origin}/commissioner.html`);
    await fresh.locator('#authCard').waitFor({state:'visible'});
    assert.equal(await fresh.locator('#authCard,#signOut').first().getAttribute('id'),'signOut');
    assert.equal(await fresh.locator('#authCard,#signOut').first().isVisible(),false,'the old wait would still be waiting with the sign-in card shown');
    assert.equal(await fresh.locator('#authCard:visible, #signOut:visible').first().getAttribute('id'),'authCard','the new wait ends at the sign-in card');
    const first=await open();
    await signIn(first,'commish.alpha@e2e.invalid',WS.link);
    // A stand-in for Netlify's team-login cookie on the site's own host, and a cookie of another host.
    await first.context().addCookies([{name:'nf_jwt',value:'host-login-stand-in',url:origin},{name:'nf_session',value:'other-host',domain:'app.netlify.test',path:'/'}]);
    const cookies=await first.context().cookies();
    assert.ok(cookies.some(c=>c.name==='__Host-pool-platform-session'),'the first window holds the application session');
    const carried=hostLoginCookies(cookies,origin);
    assert.deepEqual(carried.map(c=>c.name),['nf_jwt']);
    const next=await open();
    await next.context().addCookies(carried);
    await next.goto(`${origin}${WS.link}`);
    await next.locator('#authCard').waitFor({state:'visible'});
    assert.equal(await whoAmI(next),null,'the next window is signed out of the application');
    // What the earlier runner did when the first window was already signed in: the whole storage state, session included.
    const leaky=await browser.newContext({...emulation,ignoreHTTPSErrors:true,serviceWorkers:'block',storageState:await first.context().storageState()});
    try{
      const page=await leaky.newPage();
      await page.goto(`${origin}${WS.link}`);
      assert.equal((await whoAmI(page))?.sub,'commish_alpha','a copied storage state carries the application session (what the filter prevents)');
    }finally{await leaky.close()}
  });

  check('a backend without the follow-up migration: the workspace works as before, and what needs the follow-up is not offered',async({page,open})=>{
    await signIn(page,'commish.alpha@e2e.invalid',WS.link);
    await poolOpen(page);
    const row=rosterRowOf(page,'SYNTHETIC Unclaimed');
    await row.getByRole('button',{name:'Manage SYNTHETIC Unclaimed'}).waitFor();
    await page.locator('#inviteEmail').fill('alice@e2e.invalid');
    await page.locator('#createInvite').click();
    await shown(page,'inviteResult',/Invitation ready/);
    await row.getByText('Pending',{exact:true}).waitFor();
    // The warning before a reissue needs only the status, which this backend gives; whom it is for it does not give.
    await shown(page,'workspaceInviteReissue',/^This entry already has a pending invitation\. Creating a new one cancels it/);
    await row.getByRole('button').click();
    await page.locator('#workspaceEntryEditor').waitFor({state:'visible'});
    assert.deepEqual(await visibleParts(page,['workspaceEntryInvite','workspaceEntryInvitesWrap','workspaceInviteRevoke']),[],'revoking is not offered where the backend cannot do it');
    await page.locator('#workspaceEntryName').fill('SYNTHETIC Renamed');
    await page.locator('#workspaceEntryReason').fill('Renamed on the earlier backend');
    await page.locator('#workspaceEntryPreview').click();
    await page.locator('#workspaceEntryConfirm').click();
    await shown(page,'workspaceRosterNotice',/Participant entry updated/);
    await rosterRowOf(page,'SYNTHETIC Renamed').getByRole('button').click();
    await page.locator('#workspaceEntryEditor summary').filter({hasText:'Entry change history'}).click();
    await shown(page,'workspaceEntryHistory',/Renamed on the earlier backend/);
    assert.doesNotMatch(await page.locator('#workspaceEntryHistory').textContent(),/ by /,'no actor is claimed where the backend names none');
    const missing=await rpc(page,'pool_platform_workspace_revoke_invite',{p_season_id:WS.season,p_entry_id:WS.unclaimed});
    assert.deepEqual([missing.status,missing.code],[404,'PGRST202']);
    // Nobody can be given a role by address here, and the page does not offer it: only the roles already held can be changed or removed.
    await shown(page,'workspaceStaffStatus',/Inviting new staff is not available on this backend yet\./);
    assert.equal(await page.locator('#workspaceStaffForm').isVisible(),false,'no one holds a role and none can be invited');
    // A role held already works as it did: given by the address this backend accepts, it opens the pool read-only.
    await setRole('workspace_helper','helper@e2e.invalid','viewer');
    await page.reload();
    await poolOpen(page);
    await shown(page,'workspaceStaffList',/helper@e2e\.invalid/);
    assert.deepEqual(await page.locator('#workspaceStaffPerson option').allTextContents(),['helper@e2e.invalid · View only'],'no invitation is offered');
    assert.equal(await page.locator('#workspaceStaffEmailWrap').isVisible(),false);
    const helper=await open();
    await signIn(helper,'helper@e2e.invalid',WS.link);
    await poolOpen(helper);
    await rosterRowOf(helper,'SYNTHETIC Renamed').waitFor();
    assert.deepEqual(await visibleParts(helper),['consoleCard','entriesCard','workspaceSettings']);
    assert.equal(await helper.locator('#myStaffInvitesCard').isVisible(),false);
  },{workspace:true,followup:false});

  check('a commissioner issues a link and only the intended verified participant can claim it',async({page,open})=>{
    execFileSync('psql',['-X','-q','-v','ON_ERROR_STOP=1','-d',database,'-f',path.join(here,'email-invitation-fixture.sql')],{stdio:'pipe'});
    const entry='e0000000-0000-4000-8000-000000000003';
    await signIn(page,'commish.alpha@e2e.invalid','/commissioner.html?pool=e2e-alpha-pickem');
    await page.locator('#inviteEntry').selectOption(entry);
    await page.locator('#inviteEmail').fill('alice@e2e.invalid');
    await page.locator('#createInvite').click();
    await page.locator('#inviteLink').waitFor({state:'visible'});
    const link=await page.locator('#inviteLink').inputValue();
    const route='/join/e2e-alpha-pickem/'+entry;
    assert.equal(link,origin+route);
    const other=await open();
    await signIn(other,'outsider@e2e.invalid',route);
    await other.locator('#sessionError').filter({hasText:/invitation.*(expired|available)/i}).waitFor();
    assert.equal(await sql("SELECT count(*) FROM public.pool_platform_entries WHERE id=:'entry' AND owner_auth_user_id IS NULL",{entry}),'1');
    const recipient=await open();
    await signIn(recipient,'alice@e2e.invalid',route);
    await recipient.waitForFunction(id=>document.getElementById('entrySelect')?.value===id,entry);
    assert.ok(!recipient.url().includes(entry));
    assert.equal(await sql("SELECT count(*) FROM public.pool_platform_entries WHERE id=:'entry' AND owner_auth_user_id='alice'",{entry}),'1');
    assert.equal(await sql("SELECT count(*) FROM public.pool_platform_email_invite_grants WHERE entry_id=:'entry' AND claimed_by_auth_user_id='alice' AND claimed_at IS NOT NULL",{entry}),'1');
  });

  check('commissioner records an initial attestation: confirmation visible, evidence stored, picks untouched',async({page})=>{
    const before=await untouched();
    await signIn(page,'commish.alpha@e2e.invalid');
    await openWeek(page,week.w9);
    await page.locator('#finalResultAdmin').waitFor({state:'visible'});
    assert.equal(await page.locator('#finalResultDetails').evaluate(el=>el.open),false,'the panel starts collapsed');
    await openPanel(page);
    await shown(page,'finalResultStatus',/No previous result attestation/);
    assert.equal(await page.locator('#finalResultCorrectionWrap').isVisible(),false);
    await fillScores(page,{[games.w9[0]]:[21,14],[games.w9[1]]:[17,17]});
    // Two references on two lines, as the placeholder ("URL(s)") invites.
    await page.locator('#finalResultSource').fill('https://example.invalid/gamebook/jax-bal\n  https://example.invalid/gamebook/cin-atl');
    await press(page,'#finalResultPreview');
    await page.locator('#finalResultReview').waitFor({state:'visible'});
    await shown(page,'finalResultSummary',/JAX at BAL: 21–14 · CIN at ATL: 17–17\. Record the initial commissioner attestation/);
    await press(page,'#finalResultConfirm');
    await shown(page,'finalResultError',/independently checked every game/);
    assert.deepEqual(await revisions(week.w9),[],'nothing is written before the confirmation box is ticked');
    await quiet(page);await page.locator('#finalResultConfirmCheck').check();
    await press(page,'#finalResultConfirm');
    await shown(page,'finalResultSuccess',/revision 1 recorded/);
    await shown(page,'finalResultStatus',/Existing commissioner attestation · revision 1/);
    const reference='https://example.invalid/gamebook/jax-bal https://example.invalid/gamebook/cin-atl';
    const results={[games.w9[0]]:final(21,14),[games.w9[1]]:final(17,17)};
    assert.deepEqual(await revisions(week.w9),[{revision:1,results,source_sha256:fingerprint(reference,results),
      by:'commish_alpha',correction_reason:null,source_reference:reference}]);
    assert.equal(await untouched(),before,'picks, weeks, entries and memberships are byte-identical');
  });

  check('correction: prefilled, needs a reason, refuses a no-op, appends revision 2 and keeps revision 1',async({page})=>{
    await attestAs('commish_alpha',week.w9,0,{[games.w9[0]]:final(21,14),[games.w9[1]]:final(17,17)});
    const [first]=await revisions(week.w9);
    await signIn(page,'commish.alpha@e2e.invalid');
    await openWeek(page,week.w9);
    await openPanel(page);
    await shown(page,'finalResultStatus',/revision 1/);
    assert.equal(await scoreInput(page,games.w9[0],'away').inputValue(),'21');
    assert.equal(await scoreInput(page,games.w9[1],'home').inputValue(),'17');
    await page.locator('#finalResultCorrectionWrap').waitFor({state:'visible'});
    await page.locator('#finalResultSource').fill(EVIDENCE);
    await page.locator('#finalResultCorrection').fill('Home and away were transposed');
    await press(page,'#finalResultPreview');
    await shown(page,'finalResultError',/match the current revision/);
    await scoreInput(page,games.w9[0],'away').fill('14');
    await scoreInput(page,games.w9[0],'home').fill('21');
    await page.locator('#finalResultCorrection').fill('short');
    await press(page,'#finalResultPreview');
    await shown(page,'finalResultError',/Explain the correction/);
    await page.locator('#finalResultCorrection').fill('Home and away were transposed');
    await reviewAndRecord(page);
    await shown(page,'finalResultSuccess',/revision 2 recorded/);
    const stored=await revisions(week.w9);
    assert.equal(stored.length,2);
    assert.deepEqual(stored[0],first,'revision 1 is unchanged');
    assert.deepEqual(stored[1].results,{[games.w9[0]]:final(14,21),[games.w9[1]]:final(17,17)});
    assert.equal(stored[1].correction_reason,'Home and away were transposed');
    assert.equal(stored[1].source_reference,EVIDENCE);
  });

  check('stale revision: the second commissioner is told, sees the newer scores, and nothing is overwritten',async({page,open})=>{
    const other=await open();
    await signIn(page,'commish.alpha@e2e.invalid');
    await signIn(other,'cocommish.alpha@e2e.invalid');
    for(const tab of [page,other]){await openWeek(tab,week.w9);await openPanel(tab);await shown(tab,'finalResultStatus',/No previous/)}
    await fillScores(page,{[games.w9[0]]:[21,14],[games.w9[1]]:[17,17]});
    await page.locator('#finalResultSource').fill(EVIDENCE);
    await reviewAndRecord(page);
    await shown(page,'finalResultSuccess',/revision 1 recorded/);
    // The co-commissioner still holds revision 0 and now submits different scores.
    await fillScores(other,{[games.w9[0]]:[3,0],[games.w9[1]]:[10,7]});
    await other.locator('#finalResultSource').fill(EVIDENCE);
    await reviewAndRecord(other);
    await shown(other,'finalResultError',/recorded by someone else/);
    const stored=await revisions(week.w9);
    assert.equal(stored.length,1,'the stale write stored nothing');
    assert.equal(stored[0].by,'commish_alpha');
    // Without reloading the page, the form now holds the stored revision and asks for a correction reason.
    await shown(other,'finalResultStatus',/revision 1/);
    assert.equal(await scoreInput(other,games.w9[0],'away').inputValue(),'21');
    await other.locator('#finalResultCorrectionWrap').waitFor({state:'visible'});
    // The standings above the panel are replayed from the stored record as well: they show the revision the other
    // commissioner recorded, not what this page had loaded before it.
    await weekCard(other,/Final scores recorded by your commissioner · revision 1/);
    await fillScores(other,{[games.w9[0]]:[24,14]});
    await other.locator('#finalResultSource').fill(EVIDENCE);
    await other.locator('#finalResultCorrection').fill('Late field goal was missing');
    await reviewAndRecord(other);
    await shown(other,'finalResultSuccess',/revision 2 recorded/);
    const after=await revisions(week.w9);
    assert.deepEqual(after.map(r=>[r.revision,r.by]),[[1,'commish_alpha'],[2,'cocommish_alpha']]);
  });

  check('week eligibility: hidden before the deadline, available for an open week once the deadline has passed',async({page})=>{
    await signIn(page,'commish.alpha@e2e.invalid');
    await openWeek(page,week.w10);
    await page.locator('#weekStatus').filter({hasText:'Week 10'}).waitFor();
    assert.equal(await page.locator('#finalResultAdmin').isVisible(),false,'no panel before the pick deadline');
    assert.equal((await rpc(page,'pool_platform_attest_week_final_results_with_source',
      attestArgs(week.w10,0,{'2026_10_BUF_MIA':final(1,0),'2026_10_DAL_NYG':final(1,0)}))).message,
      'week_not_eligible_for_final_attestation');
    await openWeek(page,week.w11);
    await openPanel(page);
    await fillScores(page,{[games.w11[0]]:[30,27],[games.w11[1]]:[6,9]});
    await page.locator('#finalResultSource').fill(EVIDENCE);
    await reviewAndRecord(page);
    await shown(page,'finalResultSuccess',/revision 1 recorded/);
    assert.equal((await revisions(week.w11)).length,1);
    assert.equal(await sql(`SELECT status FROM public.pool_platform_weeks WHERE id=:'w'`,{w:week.w11}),'open','the week row is not changed');
    assert.deepEqual(await revisions(week.w10),[]);
  });

  check('a game that has not kicked off: review refuses, a forced call is refused, nothing is written',async({page})=>{
    const before=await untouched();
    await signIn(page,'commish.alpha@e2e.invalid');
    await openWeek(page,week.w12);
    await openPanel(page);
    await fillScores(page,{[games.w12[0]]:[20,10],[games.w12[1]]:[7,3]});
    await page.locator('#finalResultSource').fill(EVIDENCE);
    await press(page,'#finalResultPreview');
    await shown(page,'finalResultError',/not kicked off/);
    assert.equal(await page.locator('#finalResultReview').isVisible(),false);
    const forced=await rpc(page,'pool_platform_attest_week_final_results_with_source',
      attestArgs(week.w12,0,{[games.w12[0]]:final(20,10),[games.w12[1]]:final(7,3)}));
    assert.deepEqual([forced.status,forced.message],[400,'game_not_started_or_schedule_missing']);
    assert.deepEqual(await revisions(week.w12),[]);
    assert.equal(await untouched(),before,'no pick, entry, membership or schedule changed');
  });

  check('a week whose games have no kickoff time: the panel says so and offers no score to type, a forced call is refused, picks are untouched',async({page})=>{
    // The schedule as the live database stores its 2027 weeks: games without a kickoff, in a week past its deadline.
    await sql(`UPDATE public.pool_platform_weeks SET config=jsonb_set(config,'{games}',
      (SELECT jsonb_agg(g-'kickoff' ORDER BY n) FROM jsonb_array_elements(config->'games') WITH ORDINALITY AS t(g,n))) WHERE id=:'w'`,{w:week.w9});
    const before=await untouched();
    await signIn(page,'commish.alpha@e2e.invalid');
    await openWeek(page,week.w9);
    // openPanel() waits for the score form, which this week must not show: the heading is opened by hand.
    await page.locator('#finalResultAdmin').waitFor({state:'visible'});
    await press(page,'#finalResultHeading');
    await page.locator('#finalResultStatus').filter({hasText:/^Final scores cannot be recorded for this week: 2 of 2 games have no kickoff time\. Its schedule must be verified first\. Picks already made are kept exactly as they are\.$/}).waitFor({state:'visible'});
    assert.equal(await page.locator('#finalResultForm').isVisible(),false,'no score can be typed');
    assert.equal(await page.locator('#finalResultGames input').count(),0);
    assert.equal(await page.locator('#finalResultPreview').isDisabled(),true);
    const forced=await rpc(page,'pool_platform_attest_week_final_results_with_source',
      attestArgs(week.w9,0,{[games.w9[0]]:final(20,10),[games.w9[1]]:final(7,3)}));
    assert.deepEqual([forced.status,forced.message],[400,'game_not_started_or_schedule_missing']);
    assert.deepEqual(await revisions(week.w9),[]);
    assert.equal(await untouched(),before,'no pick, entry or membership changed');
    // Another week of the same pool, with its kickoffs, is not affected.
    await openWeek(page,week.w11);
    await openPanel(page);
    await scoreInput(page,games.w11[0],'away').waitFor({state:'visible'});
  });

  check('one date-only kickoff in an otherwise valid slate blocks the whole score form and the RPC',async({page})=>{
    await sql(`UPDATE public.pool_platform_weeks SET config=jsonb_set(config,'{games,1,kickoff}',
      to_jsonb(left(config#>>'{games,1,kickoff}',10))) WHERE id=:'w'`,{w:week.w9});
    const before=await untouched();
    await signIn(page,'commish.alpha@e2e.invalid');
    await openWeek(page,week.w9);
    await page.locator('#finalResultAdmin').waitFor({state:'visible'});
    await press(page,'#finalResultHeading');
    await shown(page,'finalResultStatus',/1 of 2 games have no kickoff time/);
    assert.equal(await page.locator('#finalResultForm').isVisible(),false);
    assert.equal(await page.locator('#finalResultGames input').count(),0);
    assert.equal(await page.locator('#finalResultPreview').isDisabled(),true);
    const forced=await rpc(page,'pool_platform_attest_week_final_results_with_source',attestArgs(week.w9,0,FINALS.w9));
    assert.deepEqual([forced.status,forced.message],[400,'invalid_verified_schedule']);
    assert.deepEqual(await revisions(week.w9),[]);
    assert.equal(await untouched(),before,'no pick, entry, membership or schedule changed');
  });

  check('participant-only account: no commissioner access, cannot write, reads only its own pool after the deadline',async({page})=>{
    await attestAs('commish_alpha',week.w9,0,{[games.w9[0]]:final(21,14),[games.w9[1]]:final(17,17)});
    const before=await revisions(week.w9);
    await signIn(page,'alice@e2e.invalid');
    await shown(page,'poolPickerError',/No pools are assigned to this account/);
    assert.equal(await page.locator('#finalResultAdmin').isVisible(),false);
    await page.goto(`${origin}/commissioner.html?pool=e2e-alpha-pickem`);
    await page.locator('#poolPickerCard').waitFor({state:'visible'});
    assert.equal(await page.locator('#consoleCard').isVisible(),false,'a known pool link opens nothing for a participant');
    assert.equal(await page.locator('#finalResultAdmin').isVisible(),false);
    const results={[games.w9[0]]:final(0,99),[games.w9[1]]:final(0,99)};
    const write=await rpc(page,'pool_platform_attest_week_final_results_with_source',attestArgs(week.w9,1,results,'Participant attempted a correction'));
    assert.deepEqual([write.status,write.message],[400,'week_not_found']);
    const missing=await rpc(page,'pool_platform_attest_week_final_results_with_source',
      attestArgs('00000000-0000-4000-8000-000000000000',1,results,'Participant attempted a correction'));
    assert.deepEqual([missing.status,missing.message],[write.status,write.message],'a forbidden week is indistinguishable from a missing one');
    const legacy=await rpc(page,'pool_platform_attest_week_final_results',{p_week_id:week.w9,p_expected_revision:1,
      p_results:results,p_source_sha256:'b'.repeat(64),p_correction_reason:'Participant used the retired RPC'});
    assert.deepEqual([legacy.status,legacy.code],[403,'42501'],'the retired RPC is not executable by a signed-in role');
    assert.equal((await rpc(page,'pool_platform_commissioner_context',{p_pool_slug:'e2e-alpha-pickem'})).message,'commissioner_required');
    const own=await rpc(page,'pool_platform_week_result_snapshot',{p_week_id:week.w9});
    assert.equal(own.status,200);
    assert.deepEqual(Object.keys(own.body).sort(),['results','revision','status','week_id'],'no attester, digest or evidence in the read model');
    assert.equal(own.body.status,'commissioner_attested_not_official');
    assert.deepEqual(own.body.results,before[0].results);
    assert.equal((await rpc(page,'pool_platform_week_result_snapshot',{p_week_id:week.w10})).body.status,'sealed');
    assert.equal((await rpc(page,'pool_platform_week_result_snapshot',{p_week_id:week.beta9})).message,'week_not_found');
    assert.deepEqual(await revisions(week.w9),before,'the participant changed nothing');
  });

  // ---- a page left open while the sign-in changes in another tab ------------------------------------------------
  // The page has three ways to find out (platform-client.js): the other tab tells it, it asks when it is looked at
  // again, and it asks before it writes. To show each one on its own, a tab can be denied the first two: with no
  // BroadcastChannel no other tab can tell it, and while it reports itself hidden it does not ask on its own.
  const untold=page=>page.addInitScript(()=>{
    delete globalThis.BroadcastChannel;
    Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>globalThis.__e2eNotLooking?'hidden':'visible'});
  });
  const notLooking=page=>page.evaluate(()=>{globalThis.__e2eNotLooking=true});
  const lookAgain=page=>page.evaluate(()=>{document.dispatchEvent(new Event('visibilitychange'))});
  const rpcsOf=page=>{
    const sent=[];
    page.on('request',request=>{const at=request.url().indexOf('/rpc/');if(at>=0)sent.push(request.url().slice(at+5))});
    return sent;
  };
  // Signs in on the sign-in card a page is already showing, without loading the page again.
  const enterCode=async(page,email)=>{
    await page.locator('#email').fill(email);
    await page.locator('#sendCode').click();
    await page.locator('#otp').fill(E2E_OTP);
    await page.locator('#verifyCode').click();
    await page.locator('#signOut').waitFor({state:'visible'});
  };
  const signOutIn=async page=>{
    await page.locator('#signOut').click();
    await page.locator('#authCard').waitFor({state:'visible'});
  };

  check('participant: once the sign-in changes in another tab, no pick is sent for the account that left and the page starts again as whoever is signed in',async({page,tab})=>{
    // Week 10 is the week still open for picks; week 11 is taken out of the way so the participant page shows it.
    await sql(`UPDATE public.pool_platform_weeks SET status='locked' WHERE id=:'w'`,{w:week.w11});
    const alice='e0000000-0000-4000-8000-000000000001';
    const picks=()=>rows(`SELECT submitted_by_auth_user_id AS by,revision FROM public.pool_platform_submissions WHERE week_id=:'w' AND entry_id=:'e'`,{w:week.w10,e:alice});
    const choose=async()=>{for(const id of ['game-0-away','game-1-home'])await page.locator(`label[for="${id}"]`).click()};
    const previousAccountGone=async target=>{
      for(const id of ['entryCard','pickForm','submittedCard'])assert.equal(await target.locator(`#${id}`).isVisible(),false,`${id} of the previous account is gone`);
      assert.equal(await target.locator('#games input').count(),0,'no pick of the previous account is left in the page');
      assert.equal(new URL(target.url()).search+new URL(target.url()).hash,'','nothing of the previous account, and no mark, is left in the address');
    };
    await untold(page);
    await signIn(page,'alice@e2e.invalid','/participant.html');
    await page.locator('#pickForm').waitFor({state:'visible'});
    assert.deepEqual([await page.locator('#poolName').textContent(),await page.locator('#weekLabel').textContent()],[ALPHA,'Week 10']);
    assert.equal(await page.evaluate(()=>typeof BroadcastChannel),'undefined');
    const sent=rpcsOf(page);

    // 1. Before it writes. In another tab of the same browser Alice signs out and someone else signs in. The first
    //    tab is not told and does not look: it still shows Alice's entry, and a pick is chosen and submitted in it.
    await notLooking(page);
    const other=await tab(page);
    await other.goto(`${origin}/participant.html`);
    await signOutIn(other);
    await enterCode(other,'outsider@e2e.invalid');
    await other.locator('#emptyCard').waitFor({state:'visible'});
    assert.equal(await page.locator('#pickForm').isVisible(),true,'the first tab has not found out');
    await choose();
    await page.locator('#submitBtn').click();
    await page.locator('#sessionError').filter({hasText:SIGN_IN_CHANGED}).waitFor({state:'visible'});
    await page.locator('#emptyCard').filter({hasText:/No active pool entries are linked to this account/}).waitFor({state:'visible'});
    await previousAccountGone(page);
    assert.ok(!sent.includes('pool_platform_submit_entry'),'the pick was not sent, under either account');
    assert.deepEqual(await picks(),[]);

    // 2. When it is looked at again. The other tab signs out; the first tab is still not told, and nothing is
    //    clicked in it.
    await signOutIn(other);
    assert.equal(await page.locator('#signOut').isVisible(),true,'the first tab has not found out');
    await lookAgain(page);
    await page.locator('#authError').filter({hasText:SIGNED_OUT_ELSEWHERE}).waitFor({state:'visible'});
    assert.equal(await page.locator('#authCard').isVisible(),true);
    assert.equal(await page.locator('#emptyCard').isVisible(),false);
    assert.equal(await page.locator('#signOut').isVisible(),false);

    // 3. The ordinary case is untouched: the account the page shows is the one signed in, the page is looked at
    //    again, and its pick is saved under that account.
    await enterCode(page,'alice@e2e.invalid');
    await page.locator('#pickForm').waitFor({state:'visible'});
    assert.equal(await page.locator('#authError').isVisible(),false);
    await page.evaluate(()=>{document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'))});
    await quiet(page);
    assert.equal(await page.locator('#pickForm').isVisible(),true);
    assert.equal(await page.locator('#sessionError').isVisible(),false);
    await choose();
    await page.locator('#submitBtn').click();
    await page.locator('#submittedCard').waitFor({state:'visible'});
    assert.deepEqual(await picks(),[{by:'alice',revision:1}]);

    // 4. Told by the other tab. A third tab, with nothing taken away from it, shows Alice's entry. In the second
    //    tab, still on its sign-in card, someone else signs in. The third tab is neither clicked nor looked at and
    //    starts again at once; the first, which cannot be told, has not found out.
    const third=await tab(page);
    await third.goto(`${origin}/participant.html`);
    await third.locator('#pickForm').waitFor({state:'visible'});
    await enterCode(other,'outsider@e2e.invalid');
    await third.locator('#sessionError').filter({hasText:SIGN_IN_CHANGED}).waitFor({state:'visible'});
    await third.locator('#emptyCard').waitFor({state:'visible'});
    await previousAccountGone(third);
    assert.equal(await page.locator('#entryCard').isVisible(),true,'the tab that cannot be told has not found out');
    // And told again when that account signs out.
    await signOutIn(other);
    await third.locator('#authError').filter({hasText:SIGNED_OUT_ELSEWHERE}).waitFor({state:'visible'});
    assert.equal(await third.locator('#emptyCard').isVisible(),false);

    // 5. The first tab still shows Alice's saved pick and nobody is signed in any more. Changing the pick there
    //    sends nothing: the page asks first, and starts again at its sign-in card.
    await page.locator('label[for="game-0-home"]').click();
    await page.locator('#submitBtn').click();
    await page.locator('#authError').filter({hasText:SIGNED_OUT_ELSEWHERE}).waitFor({state:'visible'});
    await previousAccountGone(page);
    assert.equal(sent.filter(name=>name==='pool_platform_submit_entry').length,1,'only the pick of step 3 was ever sent');
    assert.deepEqual(await picks(),[{by:'alice',revision:1}]);
  });

  check('participant: a rejected pick is not retried after signing out in another tab',async({page,tab})=>{
    await sql(`UPDATE public.pool_platform_weeks SET status='locked' WHERE id=:'w'`,{w:week.w11});
    const picks=()=>rows(`SELECT entry_id,revision,payload FROM public.pool_platform_submissions WHERE week_id=:'w'`,{w:week.w10});
    const before=await picks();
    await untold(page);
    await signIn(page,'alice@e2e.invalid','/participant.html');
    await page.locator('#pickForm').waitFor({state:'visible'});
    await notLooking(page);
    const other=await tab(page);
    await other.goto(`${origin}/participant.html`);
    await other.locator('#signOut').waitFor({state:'visible'});

    let attempts=0;
    await page.route('**/rpc/pool_platform_submit_entry',async route=>{
      if(++attempts===1){
        await signOutIn(other);
        await route.fulfill({status:400,json:{code:'P0001',message:'auth_required'}});
      }else await route.continue();
    });
    for(const id of ['game-0-away','game-1-home'])await page.locator(`label[for="${id}"]`).click();
    await page.locator('#submitBtn').click();
    await page.locator('#authError').filter({hasText:SIGNED_OUT_ELSEWHERE}).waitFor({state:'visible'});
    assert.equal(attempts,1,'the first request was refused and no retry was sent');
    assert.deepEqual(await picks(),before);
  });

  check('commissioner: once the sign-in changes in another tab, nothing is written for the account that left and the page starts again',async({page,tab})=>{
    execFileSync('psql',['-X','-q','-v','ON_ERROR_STOP=1','-d',database,'-f',path.join(here,'email-invitation-fixture.sql')],{stdio:'pipe'});
    const entry='e0000000-0000-4000-8000-000000000003';
    const invitations=()=>sql('SELECT count(*) FROM public.pool_platform_email_invite_grants');
    const invite=async()=>{
      await page.locator('#inviteEntry').selectOption(entry);
      await page.locator('#inviteEmail').fill('alice@e2e.invalid');
      await page.locator('#createInvite').click();
    };
    await untold(page);
    await signIn(page,'commish.alpha@e2e.invalid','/commissioner.html?pool=e2e-alpha-pickem');
    await page.locator('#inviteCard').waitFor({state:'visible'});
    const sent=rpcsOf(page);

    // The commissioner signs out in another tab and a participant signs in there. The first tab is not told and
    // does not look; it still shows the pool, and an invitation is issued from it.
    await notLooking(page);
    const other=await tab(page);
    await other.goto(`${origin}/commissioner.html`);
    await signOutIn(other);
    await signIn(other,'alice@e2e.invalid','/participant.html');
    assert.equal(await page.locator('#inviteCard').isVisible(),true,'the first tab has not found out');
    await invite();
    await page.locator('#sessionError').filter({hasText:SIGN_IN_CHANGED}).waitFor({state:'visible'});
    await page.locator('#poolPickerError').filter({hasText:/No pools are assigned to this account/}).waitFor({state:'visible'});
    for(const id of ['consoleCard','entriesCard','inviteCard','importCard','finalResultAdmin'])
      assert.equal(await page.locator(`#${id}`).isVisible(),false,`${id} of the previous account is gone`);
    assert.equal(await page.locator('#entriesBody tr').count(),0,'no entry of the previous account is left in the page');
    assert.equal(new URL(page.url()).search+new URL(page.url()).hash,'','the pool of the previous account, and the mark, are out of the address');
    assert.ok(!sent.includes('pool_platform_create_email_invite'),'the invitation was not sent, under either account');
    assert.equal(await invitations(),'0');

    // Signed out in the other tab: found when the first tab is looked at again.
    await signOutIn(other);
    await lookAgain(page);
    await page.locator('#authError').filter({hasText:SIGNED_OUT_ELSEWHERE}).waitFor({state:'visible'});
    assert.equal(await page.locator('#poolPickerCard').isVisible(),false);
    assert.equal(await page.locator('#signOut').isVisible(),false);

    // The ordinary case is untouched: the commissioner signs in again here, the page is looked at, and the
    // invitation is issued.
    await signIn(page,'commish.alpha@e2e.invalid','/commissioner.html?pool=e2e-alpha-pickem');
    await page.locator('#inviteCard').waitFor({state:'visible'});
    await page.evaluate(()=>{document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'))});
    await quiet(page);
    await invite();
    await page.locator('#inviteLink').waitFor({state:'visible'});
    assert.equal(await page.locator('#sessionError').isVisible(),false);
    assert.equal(await invitations(),'1');
    assert.equal(sent.filter(name=>name==='pool_platform_create_email_invite').length,1);
  });

  check('browser storage: nothing of a session is kept in it at sign-in, when the token is renewed or at sign-out, and what an earlier version left is removed',async({page})=>{
    await sql(`UPDATE public.pool_platform_weeks SET status='locked' WHERE id=:'w'`,{w:week.w11});
    const stored=()=>page.evaluate(()=>JSON.stringify({local:{...localStorage},session:{...sessionStorage}}));
    const EMPTY='{"local":{},"session":{}}';
    const sessionReads=[];
    page.on('request',request=>{if(new URL(request.url()).pathname==='/api/auth/get-session')sessionReads.push(request.method())});
    await signIn(page,'alice@e2e.invalid','/participant.html');
    await page.locator('#pickForm').waitFor({state:'visible'});
    assert.equal(await stored(),EMPTY,'after sign-in');

    // Sixteen minutes on, the token the SDK remembers has expired. The read that follows the next pick makes the SDK
    // fetch the session again, which is when the SDK as shipped wrote the token, the address and the name to
    // localStorage, as its notice to other tabs.
    await page.clock.install();
    await page.clock.fastForward(16*60*1000);
    const before=sessionReads.length;
    for(const id of ['game-0-away','game-1-home'])await page.locator(`label[for="${id}"]`).click();
    await page.locator('#submitBtn').click();
    await page.locator('#submittedCard').waitFor({state:'visible'});
    assert.ok(sessionReads.length-before>=2,`the pick asked the server whose sign-in this is, and the SDK then fetched the session again (${sessionReads.length-before} reads)`);
    assert.equal(await stored(),EMPTY,'after the token was renewed');
    await page.locator('#signOut').click();
    await page.locator('#authCard').waitFor({state:'visible'});
    assert.equal(await stored(),EMPTY,'after sign-out');

    // A browser that used the page before this change may still hold the SDK's last notice. The page removes it the
    // next time it loads, and touches nothing else that is stored.
    await page.evaluate(()=>{
      localStorage.setItem('better-auth.message',JSON.stringify({event:'session',data:{trigger:'TOKEN_REFRESHED',sessionData:{session:{token:'left.behind.token'},user:{email:'left@behind.invalid'}}}}));
      localStorage.setItem('not-the-sdk','kept');
    });
    await page.reload();
    await page.locator('#authCard').waitFor({state:'visible'});
    assert.equal(await stored(),'{"local":{"not-the-sdk":"kept"},"session":{}}','what an earlier version left is gone, and only that');
  });

  check('tenant isolation: another tenant’s commissioner can neither open, read nor write this pool',async({page})=>{
    await attestAs('commish_alpha',week.w9,0,{[games.w9[0]]:final(21,14),[games.w9[1]]:final(17,17)});
    const before=await revisions(week.w9);
    await signIn(page,'commish.beta@e2e.invalid');
    await page.locator('#poolName').filter({hasText:BETA}).waitFor({state:'visible'});
    await page.goto(`${origin}/commissioner.html?pool=e2e-alpha-pickem`);
    await page.locator('#poolName').filter({hasText:BETA}).waitFor({state:'visible'});
    assert.equal(await page.getByText(ALPHA).count(),0,'the foreign pool is never named');
    const results={[games.w9[0]]:final(0,99),[games.w9[1]]:final(0,99)};
    const write=await rpc(page,'pool_platform_attest_week_final_results_with_source',attestArgs(week.w9,1,results,'Foreign commissioner correction'));
    assert.deepEqual([write.status,write.message],[400,'week_not_found']);
    assert.equal((await rpc(page,'pool_platform_week_result_snapshot',{p_week_id:week.w9})).message,'week_not_found');
    assert.equal((await rpc(page,'pool_platform_week_projection_snapshot',{p_week_id:week.w9})).message,'week_not_found');
    assert.deepEqual(await revisions(week.w9),before);
    // Positive control: the same account records results for its own pool through the panel.
    await openWeek(page,week.beta9,BETA);
    await openPanel(page);
    await fillScores(page,{[games.beta9[0]]:[13,10],[games.beta9[1]]:[28,3]});
    await page.locator('#finalResultSource').fill(EVIDENCE);
    await reviewAndRecord(page);
    await shown(page,'finalResultSuccess',/revision 1 recorded/);
    assert.equal((await revisions(week.beta9))[0].by,'commish_beta');
    assert.deepEqual(await revisions(week.w9),before);
  });

  check('a pending review is discarded when the week changes, a score is edited, or the commissioner signs out',async({page})=>{
    await signIn(page,'commish.alpha@e2e.invalid');
    await openWeek(page,week.w9);
    await openPanel(page);
    await fillScores(page,{[games.w9[0]]:[21,14],[games.w9[1]]:[17,17]});
    await page.locator('#finalResultSource').fill(EVIDENCE);
    await press(page,'#finalResultPreview');
    await page.locator('#finalResultReview').waitFor({state:'visible'});
    await scoreInput(page,games.w9[0],'away').fill('22');
    await page.locator('#finalResultReview').waitFor({state:'hidden'});
    await press(page,'#finalResultPreview');
    await page.locator('#finalResultReview').waitFor({state:'visible'});
    await openWeek(page,week.w11);
    await page.locator('#weekStatus').filter({hasText:'Week 11'}).waitFor();
    await openWeek(page,week.w9);
    await openPanel(page);
    assert.equal(await page.locator('#finalResultReview').isVisible(),false);
    assert.equal(await scoreInput(page,games.w9[0],'away').inputValue(),'','the abandoned entry is not carried over');
    await fillScores(page,{[games.w9[0]]:[21,14],[games.w9[1]]:[17,17]});
    await page.locator('#finalResultSource').fill(EVIDENCE);
    await press(page,'#finalResultPreview');
    await page.locator('#finalResultReview').waitFor({state:'visible'});
    await signOutIn(page);
    assert.equal(await page.locator('#finalResultAdmin').isVisible(),false);
    assert.equal(await page.locator('#finalResultGames input').count(),0);
    assert.equal(await page.locator('#finalResultSource').inputValue(),'');
    assert.equal(await page.locator('#finalResultSummary').textContent(),'');
    assert.deepEqual(await revisions(week.w9),[]);
    assert.deepEqual(await revisions(week.w11),[]);
  });

  check('a console re-render for the same week leaves the open panel, the typed scores and a pending review alone',async({page})=>{
    await signIn(page,'commish.alpha@e2e.invalid');
    await openWeek(page,week.w9);
    await openPanel(page);
    await fillScores(page,{[games.w9[0]]:[21,14],[games.w9[1]]:[17,10]});
    await page.locator('#finalResultSource').fill(EVIDENCE);
    await press(page,'#finalResultPreview');
    await page.locator('#finalResultReview').waitFor({state:'visible'});
    // What every context reload does: the console renders the same week again. The handler runs synchronously.
    for(let i=0;i<3;i++)await page.locator('#weekSelect').dispatchEvent('change');
    assert.equal(await page.locator('#finalResultDetails').evaluate(el=>el.open),true,'the panel stays open');
    assert.deepEqual([await scoreInput(page,games.w9[0],'away').inputValue(),await scoreInput(page,games.w9[1],'home').inputValue(),
      await page.locator('#finalResultSource').inputValue()],['21','10',EVIDENCE],'what was typed is still there');
    assert.equal(await page.locator('#finalResultReview').isVisible(),true,'the pending review is still there');
    await quiet(page);await page.locator('#finalResultConfirmCheck').check();
    await press(page,'#finalResultConfirm');
    await shown(page,'finalResultSuccess',/revision 1 recorded/);
    assert.deepEqual((await revisions(week.w9)).map(r=>r.results),[{[games.w9[0]]:final(21,14),[games.w9[1]]:final(17,10)}]);
    // A different week still gets its own panel, collapsed and empty.
    await openWeek(page,week.w13);
    await page.locator('#finalResultAdmin').waitFor({state:'visible'});
    await page.locator('#finalResultStatus').filter({hasText:/No previous result attestation/}).waitFor({state:'attached'});
    assert.equal(await page.locator('#finalResultDetails').evaluate(el=>el.open),false);
    assert.equal(await page.locator('#finalResultGames input').first().inputValue(),'');
  });

  // Why opening the panel is checked rather than assumed (final-results-page.mjs): what a card filling in above the
  // panel does to a click, reproduced on purpose. Scroll anchoring is switched off so that every engine shows it.
  check('late content above the panel: a press and a release that straddle the move click nothing, and opening the panel is checked',async({page})=>{
    await signIn(page,'commish.alpha@e2e.invalid');
    await openWeek(page,week.w9);
    await page.locator('#finalResultAdmin').waitFor({state:'visible'});
    await quiet(page);
    const heading=page.locator('#finalResultHeading'),isOpen=()=>page.locator('#finalResultDetails').evaluate(el=>el.open);
    await heading.scrollIntoViewIfNeeded();
    await page.evaluate(()=>{document.documentElement.style.overflowAnchor='none'});
    const before=await heading.boundingBox();
    await page.mouse.move(before.x+before.width/2,before.y+before.height/2);
    await page.mouse.down();
    await page.evaluate(()=>{
      const late=document.createElement('div');
      late.id='e2eLateContent';late.style.height='205px';
      document.getElementById('finalResultAdmin').before(late);
    });
    const after=await heading.boundingBox();
    assert.equal(Math.round(after.y-before.y),205,'the heading moved from under the pointer');
    await page.mouse.up();
    assert.equal(await isOpen(),false,'the release reached another element, so nothing was clicked');
    const said=[];
    await openPanel(page,{log:line=>said.push(line)});
    assert.equal(await isOpen(),true);
    assert.deepEqual(said,[],'with the page at rest the first click opens the panel');
  });

  check('signed out: no panel, and the result RPCs refuse a request without a token',async({page})=>{
    await page.goto(`${origin}/commissioner.html?pool=e2e-alpha-pickem`);
    await page.locator('#authCard').waitFor({state:'visible'});
    assert.equal(await page.locator('#finalResultAdmin').isVisible(),false);
    for(const [name,args] of [['pool_platform_week_result_snapshot',{p_week_id:week.w9}],
      ['pool_platform_attest_week_final_results_with_source',attestArgs(week.w9,0,{[games.w9[0]]:final(1,0),[games.w9[1]]:final(1,0)})]]){
      assert.equal((await rpc(page,name,args,{anonymous:true})).status,401,name);
    }
    await signIn(page,'commish.alpha@e2e.invalid','/commissioner.html?pool=e2e-alpha-pickem');
    await openWeek(page,week.w9);
    await page.locator('#finalResultAdmin').waitFor({state:'visible'});
    await page.locator('#signOut').click();
    await page.locator('#authCard').waitFor({state:'visible'});
    assert.equal(await page.locator('#finalResultAdmin').isVisible(),false,'signing out removes the panel');
    assert.equal((await rpc(page,'pool_platform_week_result_snapshot',{p_week_id:week.w9})).message,'no session token');
    assert.deepEqual(await revisions(week.w9),[]);
  });

  for(const width of WIDTHS){
    check(`${width} CSS px: a full 16-game slate fits, every control is reachable, and recording works`,async({page})=>{
      await signIn(page,'commish.alpha@e2e.invalid');
      await openWeek(page,week.w13);
      await openPanel(page);
      const ids=await panel.gameIds(page);
      assert.equal(ids.length,16);
      const scores=Object.fromEntries(ids.map((id,i)=>[id,[10+i,i===3?13:3+i]]));
      await fillScores(page,scores);
      await page.locator('#finalResultSource').fill(EVIDENCE);
      await press(page,'#finalResultPreview');
      await page.locator('#finalResultReview').waitFor({state:'visible'});
      const layout=await panel.panelLayoutProblems(page,width);
      assert.deepEqual(layout.problems,[]);
      assert.equal(layout.scoreInputs,32);
      await quiet(page);await page.locator('#finalResultConfirmCheck').check();
      await press(page,'#finalResultConfirm');
      await shown(page,'finalResultSuccess',/revision 1 recorded/);
      const notice=await page.locator('#finalResultSuccess').boundingBox();
      assert.ok(notice.x>=0&&notice.x+notice.width<=width+0.5,'the confirmation fits the screen');
      assert.ok(await page.locator('#finalResultSuccess').evaluate(el=>{
        const box=el.getBoundingClientRect();return box.bottom>0&&box.top<innerHeight;
      }),'the confirmation is on screen without scrolling');
      const [stored]=await revisions(week.w13);
      assert.equal(Object.keys(stored.results).length,16);
      assert.deepEqual(stored.results[ids[3]],final(13,13),'a tie is stored as entered');
    },{viewport:{width,height:850}});
  }

  // Written to the log, not judged: what this engine does by itself when a page grows above what is on screen.
  // The checks after it hold either way.
  check('for the record: whether this engine holds the visible content in place when the page grows above it',async({page})=>{
    await page.setContent(`<!doctype html><body style="margin:0"><div style="height:1000px"></div>
      <p id="mark" style="margin:0;height:40px">mark</p><div style="height:5000px"></div></body>`);
    const seen=await page.evaluate(async()=>{
      const frames=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      scrollTo(0,900);
      await frames();
      const before=Math.round(document.getElementById('mark').getBoundingClientRect().top);
      const late=document.createElement('div');
      late.style.height='500px';
      document.body.prepend(late);
      await frames();
      return {supported:CSS.supports('overflow-anchor','auto'),before,after:Math.round(document.getElementById('mark').getBoundingClientRect().top)};
    });
    console.log(`[${label}] scroll anchoring: overflow-anchor is ${seen.supported?'':'not '}supported; a mark at y=${seen.before} was at y=${seen.after} after 500 px arrived above the screen`);
    assert.ok([seen.before,seen.before+500].includes(seen.after),JSON.stringify(seen));
  });

  // Recording replays the standings cards, which sit above the panel. For a pool of ordinary size the season card
  // grows by more than a screen, and a browser that does not hold the visible content in place while the page
  // grows above it carries the confirmation off screen. Checked as the engine behaves by itself, and again with
  // scroll anchoring switched off, which is how every engine behaves without it.
  for(const anchoring of [true,false]){
    check(`a 15-entry pool on a phone: the confirmation is still on screen after the standings above it were replayed${anchoring?'':', also without scroll anchoring'}`,async({page})=>{
      await sql(`INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name)
        SELECT 'c0000000-0000-4000-8000-000000000001','X'||n,'SYNTHETIC Extra '||n FROM generate_series(1,12) n;
        INSERT INTO public.pool_platform_submissions(week_id,entry_id,source,submitted_by_auth_user_id,payload)
        SELECT '${week.w9}',e.id,'commissioner_manual','commish_alpha',
          '{"picks":{"${games.w9[0]}":"away","${games.w9[1]}":"home"},"tiebreak":40}'
        FROM public.pool_platform_entries e WHERE e.entry_code LIKE 'X%';`);
      if(!anchoring)await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.overflowAnchor='none'}));
      await signIn(page,'commish.alpha@e2e.invalid');
      await openWeek(page,week.w9);
      await openPanel(page);
      await fillScores(page,{[games.w9[0]]:[21,14],[games.w9[1]]:[17,20]});
      await page.locator('#finalResultSource').fill(EVIDENCE);
      const seasonHeight=async()=>(await page.locator('#seasonStandingsCard').boundingBox()).height;
      const before=await seasonHeight();
      await reviewAndRecord(page);
      await shown(page,'finalResultSuccess',/revision 1 recorded/);
      await quiet(page);
      const grown=Math.round(await seasonHeight()-before);
      assert.ok(grown>850,`the season card grew by more than the screen above the panel (${grown} px)`);
      assert.ok(await page.locator('#finalResultSuccess').evaluate(el=>{
        const box=el.getBoundingClientRect();return box.top>=0&&box.bottom<=innerHeight;
      }),'the whole confirmation is on screen');
    },{viewport:{width:390,height:850}});
  }

  // Pictures for a person to look at, kept apart from the checks above on purpose. Playwright's screenshot adds a
  // <style> element to the page; this page's style-src 'self' refuses it, and WebKit reports that refusal on the
  // console. The checks above take no screenshot, so a refusal seen there would be the page's own doing; this
  // page is not watched for console problems.
  if(evidenceDir)test(`[${label}] evidence only: screenshots of the 16-game panel at ${WIDTHS.join(', ')} CSS px`,async()=>{
    resetDatabase();
    browser??=await playwright[engine].launch(launchOptions(engine));
    const context=await browser.newContext({...emulation,viewport:{width:WIDTHS[0],height:850},ignoreHTTPSErrors:true,serviceWorkers:'block'});
    try{
      const page=await context.newPage();
      page.setDefaultTimeout(TIMEOUT);
      await signIn(page,'commish.alpha@e2e.invalid');
      await openWeek(page,week.w13);
      await openPanel(page);
      const ids=await panel.gameIds(page);
      await fillScores(page,Object.fromEntries(ids.map((id,i)=>[id,[10+i,i===3?13:3+i]])));
      await page.locator('#finalResultSource').fill(EVIDENCE);
      await press(page,'#finalResultPreview');
      await page.locator('#finalResultReview').waitFor({state:'visible'});
      for(const width of WIDTHS){
        await page.setViewportSize({width,height:850});
        const file=path.join(evidenceDir,`${engine}-${width}px-final-score-panel.png`);
        await page.locator('#finalResultAdmin').screenshot({path:file});
        assert.ok(fs.statSync(file).size>10000,file);
      }
    }finally{await context.close()}
  });

  // The routine the owner runs by hand against the isolated QA backend (signed-in-acceptance.mjs), here with the
  // stand-in backend and automated sign-in: its checks and its bookkeeping are exercised on every push.
  for(const write of [false,true]){
    check(`the owner's signed-in acceptance routine, ${write?'recording one revision':'read-only'}`,async({page,tab})=>{
      const before=await untouched();
      const results=await runSignedInAcceptance({newPage:()=>tab(page),origin,dataApi:DATA_API_PATH,write,standings:true,timeout:TIMEOUT,
        expectedIssuer:'https://e2e-fixture.invalid',runLabel:'ci',evidenceDir:null,
        scenario:{pool:{slug:'e2e-alpha-pickem',name:ALPHA},weekId:week.w9,foreignWeekId:week.beta9,
          commissioner:{email:'commish.alpha@e2e.invalid',foreignSeason:BETA_SEASON},
          participant:{email:'alice@e2e.invalid',commissionerOfNothing:true,readableWeekId:week.w9,foreignWeekId:week.beta9,
            foreignSeason:BETA_SEASON}},
        signIn:(target,account,pagePath)=>signIn(target,account.email,pagePath),
        signOut:async target=>{await target.locator('#signOut').click();await target.locator('#authCard').waitFor({state:'visible'})}});
      assert.deepEqual(results.filter(r=>r.result!=='PASS'),[]);
      assert.ok(summarize(results).pass>=(write?32:30),`${summarize(results).pass} checks`);
      for(const expected of ['the commissioner page shows season standings computed from that input','the participant page shows the season standings',
        'an entry owner reads the same season standings input as the commissioner, nothing more or less',
        'another tenant’s season standings are not found for the commissioner','a season they have no entry in is not found for the second account',
        ...(write?['this week’s card shows the recorded finals at their latest revision']:[])])
        assert.ok(results.some(r=>r.check===expected&&r.result==='PASS'),expected);
      const stored=await revisions(week.w9);
      assert.equal(stored.length,write?1:0,'a read-only run stores nothing; a write run stores exactly one revision');
      if(write){
        assert.equal(stored[0].by,'commish_alpha');
        assert.match(stored[0].source_reference,/^Signed-in acceptance ci synthetic scores, not a real result$/);
      }
      assert.equal(await untouched(),before);
    });
  }
  check('the acceptance routine run again records a correction that turns every winner round, and its recount of the standings follows; late picks are refused for a locked and for an open week',async({page,tab,open})=>{
    const before=await untouched();
    const run=async(target,weekId,write)=>runSignedInAcceptance({newPage:()=>tab(target),origin,dataApi:DATA_API_PATH,write,standings:true,timeout:TIMEOUT,
      expectedIssuer:'https://e2e-fixture.invalid',runLabel:'ci',evidenceDir:null,
      scenario:{pool:{slug:'e2e-alpha-pickem',name:ALPHA},weekId,foreignWeekId:week.beta9,
        commissioner:{email:'commish.alpha@e2e.invalid',foreignSeason:BETA_SEASON},
        participant:{email:'alice@e2e.invalid',commissionerOfNothing:true,readableWeekId:weekId,foreignWeekId:week.beta9,foreignSeason:BETA_SEASON}},
      signIn:(tabPage,account,pagePath)=>signIn(tabPage,account.email,pagePath),
      signOut:async tabPage=>{await tabPage.locator('#signOut').click();await tabPage.locator('#authCard').waitFor({state:'visible'})}});
    const RECOUNT='the season card shows exactly the standings an independent recount of that input gives';
    const detail=(results,check)=>results.find(r=>r.check===check)?.detail;
    const late=results=>results.filter(r=>/after its deadline/.test(r.check)).map(r=>r.detail);
    const winner=r=>r.away_score>r.home_score?'away':r.home_score>r.away_score?'home':'tie';
    // What the entry owner, still signed in after a run, sees on the participant page.
    const seen=async target=>{
      const view=await tab(target);
      await view.goto(`${origin}/participant.html?pool=e2e-alpha-pickem`);
      await seasonCard(view,/^Through week 9 · 1 week counted/);
      return (await cardRows(view,'seasonStandingsCard')).map(cells=>cells.slice(0,2));
    };

    // First run: the initial attestation of week 9, every away side winning.
    const first=await run(page,week.w9,true);
    assert.deepEqual(first.filter(r=>r.result!=='PASS'),[]);
    assert.match(detail(first,RECOUNT),/^3 entries through week 9$/);
    assert.deepEqual(late(first),['week_not_open','400 week_not_open'],'week 9 is locked: no pick by import, none by its owner');
    // Alice had the away side of the first game and the home side of the second; Bob had both home sides.
    assert.deepEqual(await seen(page),[['1. SYNTHETIC Alice','1 correct'],['2. SYNTHETIC Bob','0 correct'],['2. SYNTHETIC Unclaimed','0 correct']]);
    // Second run, another browser session: the same routine finds revision 1 and corrects it.
    const other=await open();
    const second=await run(other,week.w9,true);
    assert.deepEqual(second.filter(r=>r.result!=='PASS'),[]);
    const stored=await revisions(week.w9);
    assert.equal(stored.length,2,'two runs, two revisions, both kept');
    assert.deepEqual(stored.map(r=>games.w9.map(id=>winner(r.results[id]))),[['away','away'],['home','home']]);
    assert.deepEqual([stored[0].correction_reason,stored[1].correction_reason],[null,'Signed-in acceptance ci']);
    assert.match(detail(second,'the stored revision holds exactly the reviewed scores, and no attester or evidence field'),/^correction: the home sides now win$/);
    assert.match(detail(second,RECOUNT),/^3 entries through week 9$/);
    // The correction was replayed, not patched: with every winner turned round Bob leads and nobody shares a place.
    assert.deepEqual(await seen(other),[['1. SYNTHETIC Bob','2 correct'],['2. SYNTHETIC Alice','1 correct'],['3. SYNTHETIC Unclaimed','0 correct']]);
    // Week 11 is open and past its deadline, like the Pick'em week on the QA branch: the refusal is the deadline's.
    const openWeekRun=await run(await open(),week.w11,false);
    assert.deepEqual(openWeekRun.filter(r=>r.result!=='PASS'),[]);
    assert.deepEqual(late(openWeekRun),['deadline_passed','400 deadline_passed']);
    for(const results of [first,second,openWeekRun])for(const width of WIDTHS)for(const who of ['commissioner','participant'])
      assert.ok(results.some(r=>r.check===`${width} CSS px: the ${who}’s standings cards fit the screen`&&r.result==='PASS'),`${who} at ${width}`);
    assert.equal(await untouched(),before,'no pick, week, entry or membership changed in three runs');
  });

  check('the acceptance routine reports the standings as BLOCKED, and everything else as before, on a backend without the season read',async({page,tab})=>{
    const results=await runSignedInAcceptance({newPage:()=>tab(page),origin,dataApi:DATA_API_PATH,write:false,standings:true,timeout:TIMEOUT,
      expectedIssuer:'https://e2e-fixture.invalid',runLabel:'ci',evidenceDir:null,
      scenario:{pool:{slug:'e2e-alpha-pickem',name:ALPHA},weekId:week.w9,foreignWeekId:week.beta9,
        commissioner:{email:'commish.alpha@e2e.invalid',foreignSeason:BETA_SEASON},
        participant:{email:'alice@e2e.invalid',commissionerOfNothing:true,readableWeekId:week.w9,foreignWeekId:week.beta9,foreignSeason:BETA_SEASON}},
      signIn:(target,account,pagePath)=>signIn(target,account.email,pagePath),
      signOut:async target=>{await target.locator('#signOut').click();await target.locator('#authCard').waitFor({state:'visible'})}});
    assert.deepEqual(results.filter(r=>r.result!=='PASS').map(r=>[r.result,r.check]),[['BLOCKED','the backend has the season standings read']]);
    assert.ok(summarize(results).pass>=23,`${summarize(results).pass} checks`);
  },{season:false});

  check('the acceptance routine reports BLOCKED, not PASS, when the backend rejects every token',async({page,tab})=>{
    // What a wrong issuer pin looks like from the browser: the identity function resolves no subject.
    await sql(`CREATE OR REPLACE FUNCTION public.pool_platform_current_user_id() RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$`);
    const logged=[];
    const scenario={pool:{slug:'e2e-alpha-pickem',name:ALPHA},weekId:week.w9,foreignWeekId:week.beta9,
      commissioner:{email:'commish.alpha@e2e.invalid'},
      participant:{email:'alice@e2e.invalid',commissionerOfNothing:true,readableWeekId:week.w9,foreignWeekId:week.beta9}};
    const results=await runSignedInAcceptance({newPage:()=>tab(page),origin,dataApi:DATA_API_PATH,write:true,timeout:TIMEOUT,scenario,log:line=>logged.push(line),
      // The page itself cannot finish signing in against such a backend, so only the session is established.
      signIn:async(target,account,pagePath)=>{
        await target.goto(`${origin}${pagePath}`);
        await target.locator('#email').fill(account.email);
        await target.locator('#sendCode').click();
        await target.locator('#otp').fill(E2E_OTP);
        await target.locator('#verifyCode').click();
        await target.locator('#signOut').waitFor({state:'visible'});
      },
      signOut:async()=>{}});
    assert.deepEqual(summarize(results),{pass:2,fail:0,blocked:1});
    assert.match(results.at(-1).detail,/auth_required.*issuer is https:\/\/e2e-fixture\.invalid/);
    assert.equal(logged.length,results.length);
    assert.deepEqual(await revisions(week.w9),[]);
  });

  check('standings: recorded finals rank the week and the season on the commissioner page, and a correction is replayed through both',async({page})=>{
    await playedSeason();
    const before=await untouched();
    await signIn(page,'commish.alpha@e2e.invalid');
    await openWeek(page,week.w9);
    await weekCard(page,/NFL scores unavailable/);
    await seasonCard(page,/^No final scores have been recorded for this season yet\.$/);
    assert.deepEqual(await cardRows(page,'seasonStandingsCard'),[],'no ranking before a week is counted');

    await openPanel(page);
    await fillScores(page,{[games.w9[0]]:[20,17],[games.w9[1]]:[10,13]});
    await page.locator('#finalResultSource').fill(EVIDENCE);
    await reviewAndRecord(page);
    await shown(page,'finalResultSuccess',/revision 1 recorded/);
    await weekCard(page,/^Final scores recorded by your commissioner · revision 1 · not official NFL results\.$/);
    assert.deepEqual(await cardRows(page,'poolStandingsCard'),[
      ['1. SYNTHETIC Alice','2 correct','A1 · 0 incorrect'],
      ['2. SYNTHETIC Bob','1 correct','A2 · 1 incorrect'],
      ['— SYNTHETIC Unclaimed','Not submitted','A3']]);
    await seasonCard(page,/^Through week 9 · 1 week counted · final scores recorded by your commissioner, not official NFL results\. Week 10: final scores have not been recorded yet\.$/);
    assert.deepEqual(await cardRows(page,'seasonStandingsCard'),[
      ['1. SYNTHETIC Alice','2 correct','A1 · 0 incorrect'],
      ['2. SYNTHETIC Bob','1 correct','A2 · 1 incorrect'],
      ['3. SYNTHETIC Unclaimed','0 correct','A3 · 0 incorrect · 1 week without picks']]);
    await seasonWeeks(page,/^Week 9 · revision 1; Week 10 · awaiting final scores; Week 11 · not counted; Week 12 · not counted; Week 13 · not counted$/);

    // The commissioner corrects week 9: the other team won. Both cards are replayed from the new record.
    await scoreInput(page,games.w9[0],'home').fill('27');
    await page.locator('#finalResultSource').fill(EVIDENCE);
    await page.locator('#finalResultCorrection').fill('Home and away scores were swapped in the first entry');
    await reviewAndRecord(page);
    await shown(page,'finalResultSuccess',/revision 2 recorded/);
    await weekCard(page,/revision 2 \(corrected\)/);
    await seasonWeeks(page,/^Week 9 · revision 2 \(corrected\); /);
    assert.deepEqual(await cardRows(page,'seasonStandingsCard'),[
      ['1. SYNTHETIC Bob','2 correct','A2 · 0 incorrect'],
      ['2. SYNTHETIC Alice','1 correct','A1 · 1 incorrect'],
      ['3. SYNTHETIC Unclaimed','0 correct','A3 · 0 incorrect · 1 week without picks']]);
    assert.deepEqual((await revisions(week.w9)).map(r=>[r.revision,r.results[games.w9[0]].home_score]),[[1,17],[2,27]],'the first record is kept');

    // Two more weeks are recorded elsewhere; the next load replays all three from the first week.
    await attestAs('commish_alpha',week.w10,0,FINALS.w10);
    await attestAs('cocommish_alpha',week.w11,0,FINALS.w11);
    await page.reload();
    await openWeek(page,week.w11);
    await seasonCard(page,/^Through week 11 · 3 weeks counted · .* Week 12: final scores have not been recorded yet\.$/);
    assert.deepEqual(await cardRows(page,'seasonStandingsCard'),[
      ['1. SYNTHETIC Bob','4 correct','A2 · 2 incorrect'],
      ['2. SYNTHETIC Alice','3 correct','A1 · 3 incorrect'],
      ['3. SYNTHETIC Unclaimed','0 correct','A3 · 0 incorrect · 3 weeks without picks']]);
    await weekCard(page,/revision 1 · not official/);
    assert.deepEqual(await cardRows(page,'poolStandingsCard'),[
      ['1. SYNTHETIC Bob','2 correct','A2 · 0 incorrect'],
      ['2. SYNTHETIC Alice','1 correct','A1 · 1 incorrect'],
      ['— SYNTHETIC Unclaimed','Not submitted','A3']]);
    assert.equal(await untouched(),before,'showing standings stores nothing and changes no pick, week, entry or membership');
  });

  check('standings: an entry owner sees the same season and week standings on the participant page, with nothing about who recorded them',async({page})=>{
    await playedSeason();
    await attestAs('commish_alpha',week.w9,0,FINALS.w9);
    await attestAs('commish_alpha',week.w10,0,FINALS.w10);
    await attestAs('commish_alpha',week.w11,0,FINALS.w11);
    await attestAs('commish_alpha',week.w11,1,{...FINALS.w11,'2026_11_DET_CHI':final(31,13)},'Final score of the second game was misread');
    const before=await untouched();
    await signIn(page,'alice@e2e.invalid','/participant.html');
    await seasonCard(page,/^Through week 11 · 3 weeks counted · final scores recorded by your commissioner, not official NFL results\. Week 12: final scores have not been recorded yet\.$/);
    assert.deepEqual(await cardRows(page,'seasonStandingsCard'),[
      ['1. SYNTHETIC Alice','4 correct','A1 · 2 incorrect'],
      ['2. SYNTHETIC Bob','3 correct','A2 · 3 incorrect'],
      ['3. SYNTHETIC Unclaimed','0 correct','A3 · 0 incorrect · 3 weeks without picks']]);
    await seasonWeeks(page,/^Week 9 · revision 1; Week 10 · revision 1; Week 11 · revision 2 \(corrected\); Week 12 · awaiting final scores; Week 13 · not counted$/);
    // Her current week is 11: the week card shows its recorded finals.
    await weekCard(page,/^Final scores recorded by your commissioner · revision 2 \(corrected\) · not official NFL results\.$/);
    assert.deepEqual(await cardRows(page,'poolStandingsCard'),[
      ['1. SYNTHETIC Bob','2 correct','A2 · 0 incorrect'],
      ['2. SYNTHETIC Alice','1 correct','A1 · 1 incorrect'],
      ['— SYNTHETIC Unclaimed','Not submitted','A3']]);
    const text=await page.locator('body').innerText();
    assert.doesNotMatch(text,/commish_alpha|Seeded by the e2e runner|misread|aaaaaaaa/,'no attester, evidence or correction reason on the page');
    // What the page was given: the season read itself carries none of it either, and she cannot write.
    const snapshot=await rpc(page,'pool_platform_season_standings_snapshot',{p_pool_id:'b0000000-0000-4000-8000-000000000001',p_season:2026});
    assert.equal(snapshot.status,200);
    assert.doesNotMatch(JSON.stringify(snapshot.body),/commish_alpha|Seeded|misread|aaaaaaaa|owner|tiebreak/);
    const foreign=await rpc(page,'pool_platform_season_standings_snapshot',{p_pool_id:'b0000000-0000-4000-8000-000000000002',p_season:2026});
    assert.deepEqual([foreign.status,foreign.message],[400,'season_not_found'],'another tenant’s season is not found');
    const write=await rpc(page,'pool_platform_attest_week_final_results_with_source',attestArgs(week.w11,2,FINALS.w11,'A participant tries to correct the week'));
    assert.equal(write.message,'week_not_found');
    assert.equal(await untouched(),before);
  });

  check('standings: Survivor entries advance or go out from recorded finals, a correction brings an entry back, and an entry without a pick is out',async({page})=>{
    await sql(`INSERT INTO public.pool_platform_entries(id,season_id,entry_code,display_name,owner_auth_user_id) VALUES
      ('e0000000-0000-4000-8000-000000000102','c0000000-0000-4000-8000-000000000002','B2','SYNTHETIC Dan','dan');
      INSERT INTO public.pool_platform_submissions(week_id,entry_id,source,submitted_by_auth_user_id,payload) VALUES
      ('${week.beta9}','e0000000-0000-4000-8000-000000000102','participant','dan','{"team":"SF"}');`);
    await signIn(page,'commish.beta@e2e.invalid');
    await openWeek(page,week.beta9,BETA);
    await seasonCard(page,/^No final scores have been recorded for this season yet\.$/);
    await openPanel(page);
    await fillScores(page,{[games.beta9[0]]:[17,20],[games.beta9[1]]:[10,24]});
    await page.locator('#finalResultSource').fill(EVIDENCE);
    await reviewAndRecord(page);
    await shown(page,'finalResultSuccess',/revision 1 recorded/);
    await seasonCard(page,/^Through week 9 · 1 week counted · final scores recorded by your commissioner, not official NFL results\. An entry with no pick for a week is out from that week\.$/);
    assert.deepEqual(await cardRows(page,'seasonStandingsCard'),[
      ['SYNTHETIC Dan','Still in','B2 · 1 week survived · picked SF'],
      ['SYNTHETIC Carol','Out in week 9 (lost)','B1 · 0 weeks survived · picked KC']]);
    // This week's card is reloaded on its own after a result is recorded: wait for it before reading its rows.
    await weekCard(page,/^Final scores recorded by your commissioner · revision 1 · not official NFL results\.$/);
    assert.deepEqual(await cardRows(page,'poolStandingsCard'),[
      ['— SYNTHETIC Carol','Eliminated','B1'],['— SYNTHETIC Dan','Advanced','B2']]);

    await scoreInput(page,games.beta9[0],'away').fill('23');
    await page.locator('#finalResultSource').fill(EVIDENCE);
    await page.locator('#finalResultCorrection').fill('Kansas City won; the first entry had the wrong score');
    await reviewAndRecord(page);
    await shown(page,'finalResultSuccess',/revision 2 recorded/);
    await seasonWeeks(page,/^Week 9 · revision 2 \(corrected\)$/);
    assert.deepEqual(await cardRows(page,'seasonStandingsCard'),[
      ['SYNTHETIC Carol','Still in','B1 · 1 week survived · picked KC'],
      ['SYNTHETIC Dan','Still in','B2 · 1 week survived · picked SF']]);

    // A third entry never picked. This pool states no rule of its own for that (as pool_platform_create_pool
    // leaves it), so the default applies: a week without a pick is a loss, and the card says so.
    assert.equal(await sql(`SELECT rules ? 'missingSurvivorPick' FROM public.pool_platform_pools WHERE id='b0000000-0000-4000-8000-000000000002'`),'f');
    await sql(`INSERT INTO public.pool_platform_entries(season_id,entry_code,display_name) VALUES
      ('c0000000-0000-4000-8000-000000000002','B3','SYNTHETIC No Pick')`);
    await page.reload();
    await openWeek(page,week.beta9,BETA);
    await seasonCard(page,/^Through week 9 · 1 week counted · final scores recorded by your commissioner, not official NFL results\. An entry with no pick for a week is out from that week\.$/);
    assert.deepEqual(await cardRows(page,'seasonStandingsCard'),[
      ['SYNTHETIC Carol','Still in','B1 · 1 week survived · picked KC'],
      ['SYNTHETIC Dan','Still in','B2 · 1 week survived · picked SF'],
      ['SYNTHETIC No Pick','Out in week 9 (no pick)','B3 · 0 weeks survived']]);
    await seasonWeeks(page,/^Week 9 · revision 2 \(corrected\)$/);
    // This week’s card states the same fact for the week and removes nobody on its own.
    await weekCard(page,/revision 2 \(corrected\)/);
    assert.deepEqual((await cardRows(page,'poolStandingsCard')).find(row=>/No Pick/.test(row[0]))?.slice(1),['No Survivor pick','B3']);

    // A pool that states a different rule of its own is not overridden: nothing is computed under the default.
    await sql(`UPDATE public.pool_platform_pools SET rules=rules||'{"missingSurvivorPick":"advance"}' WHERE id='b0000000-0000-4000-8000-000000000002'`);
    await page.reload();
    await openWeek(page,week.beta9,BETA);
    await seasonCard(page,/^This pool’s rules are not ones season standings can be computed for, so none are shown\. Picks are not affected\.$/);
    assert.deepEqual(await cardRows(page,'seasonStandingsCard'),[]);
    // And one that states the same rule itself shows the same standings.
    await sql(`UPDATE public.pool_platform_pools SET rules=rules||'{"missingSurvivorPick":"eliminate"}' WHERE id='b0000000-0000-4000-8000-000000000002'`);
    await page.reload();
    await openWeek(page,week.beta9,BETA);
    await seasonCard(page,/^Through week 9 · 1 week counted · .* An entry with no pick for a week is out from that week\.$/);
    assert.equal((await cardRows(page,'seasonStandingsCard')).length,3);
  });

  // Like the panel screenshots above: evidence for a person to look at, kept apart from the checks that watch the
  // console. Phone width, both pages.
  if(evidenceDir)test(`[${label}] evidence only: screenshots of the standings cards at 390 CSS px`,async()=>{
    resetDatabase();
    await playedSeason();
    await attestAs('commish_alpha',week.w9,0,FINALS.w9);
    await attestAs('commish_alpha',week.w10,0,FINALS.w10);
    await attestAs('commish_alpha',week.w11,0,FINALS.w11);
    await attestAs('commish_alpha',week.w11,1,{...FINALS.w11,'2026_11_DET_CHI':final(31,13)},'Final score of the second game was misread');
    browser??=await playwright[engine].launch(launchOptions(engine));
    for(const [who,email,pagePath] of [['participant','alice@e2e.invalid','/participant.html'],['commissioner','commish.alpha@e2e.invalid','/commissioner.html']]){
      const context=await browser.newContext({...emulation,viewport:{width:390,height:850},ignoreHTTPSErrors:true,serviceWorkers:'block'});
      try{
        const page=await context.newPage();
        page.setDefaultTimeout(TIMEOUT);
        await signIn(page,email,pagePath);
        if(who==='commissioner')await openWeek(page,week.w11);
        await seasonCard(page,/Through week 11/);
        await weekCard(page,/revision 2/);
        for(const card of ['seasonStandingsCard','poolStandingsCard']){
          const file=path.join(evidenceDir,`${engine}-390px-${who}-${card}.png`);
          await page.locator(`#${card}`).screenshot({path:file});
          assert.ok(fs.statSync(file).size>5000,file);
        }
        const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
        assert.ok(overflow<=0,`the ${who} page scrolls sideways by ${overflow}px at 390px`);
      }finally{await context.close()}
    }
  });

  check('standings: on a backend without the season read the season card stays away and the week card still shows recorded finals',async({page})=>{
    await attestAs('commish_alpha',week.w9,0,FINALS.w9);
    await signIn(page,'commish.alpha@e2e.invalid');
    await openWeek(page,week.w9);
    await weekCard(page,/^Final scores recorded by your commissioner · revision 1 · not official NFL results\.$/);
    assert.deepEqual((await cardRows(page,'poolStandingsCard')).map(r=>r[1]),['2 correct','1 correct','Not submitted']);
    const missing=await rpc(page,'pool_platform_season_standings_snapshot',{p_pool_id:'b0000000-0000-4000-8000-000000000001',p_season:2026});
    assert.deepEqual([missing.status,missing.code],[404,'PGRST202']);
    assert.equal(await page.locator('#seasonStandingsCard').isVisible(),false);
  },{season:false});

  check('the issuer check reports the issuer and audience of the token, never the token, whatever the backend accepts',async({page,tab})=>{
    const logged=[];
    const signOut=async target=>{await target.locator('#signOut').click();await target.locator('#authCard').waitFor({state:'visible'})};
    const run=(expectedAuthOrigin,signInWith)=>runIssuerCheck({newPage:()=>tab(page),origin,dataApi:DATA_API_PATH,expectedAuthOrigin,
      log:line=>logged.push(line),account:{email:'commish.alpha@e2e.invalid'},signIn:signInWith,signOut});
    const accepted=await run('https://e2e-fixture.invalid',(target,account,pagePath)=>signIn(target,account.email,pagePath));
    assert.deepEqual(accepted.results.filter(r=>r.result!=='PASS'),[]);
    assert.deepEqual([accepted.iss,accepted.aud,accepted.valueToStore,accepted.backendAccepts],
      ['https://e2e-fixture.invalid','https://e2e-fixture.invalid','https://e2e-fixture.invalid',true]);
    // A token from some other Auth is a failure of the check, not a value to store.
    const foreign=await run('https://another-auth.invalid',(target,account,pagePath)=>signIn(target,account.email,pagePath));
    assert.deepEqual(foreign.results.filter(r=>r.result==='FAIL').map(r=>r.check),['the token was issued by this backend’s own Auth']);
    // The state the QA branch is in before its correction: the backend resolves no subject, and the check still
    // reports what the row must hold.
    await sql(`CREATE OR REPLACE FUNCTION public.pool_platform_current_user_id() RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$`);
    const refused=await run('https://e2e-fixture.invalid',async(target,account,pagePath)=>{
      await target.goto(`${origin}${pagePath}`);
      await target.locator('#email').fill(account.email);
      await target.locator('#sendCode').click();
      await target.locator('#otp').fill(E2E_OTP);
      await target.locator('#verifyCode').click();
      await target.locator('#signOut').waitFor({state:'visible'});
    });
    assert.deepEqual(refused.results.filter(r=>r.result!=='PASS'),[]);
    assert.deepEqual([refused.valueToStore,refused.backendAccepts],['https://e2e-fixture.invalid',false]);
    assert.doesNotMatch(JSON.stringify([accepted,foreign,refused,logged]),/[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{6,}/,'no token in any output');
    assert.deepEqual(await revisions(week.w9),[]);
  });

  // ---- acceptance findings of 2026-11-23: F-02 (a long option widens the page), touch targets, F-03 (score gateway) --
  // Production's entry names are long ("Synthetic Survivor Participant-1 Entry 01 · SV-D01", 51 characters) and this
  // fixture's are short. In WebKit the invitation card's entry selector let its selected option spill out of its field,
  // and the commissioner page scrolled sideways on a phone. These checks lengthen every name first, and give Alice a
  // second entry so that her page shows its entry selector too.
  const LONG_NAMES=`UPDATE public.pool_platform_entries
    SET display_name='Synthetic Survivor Participant-1 Entry '||entry_code||' with a long name';
    UPDATE public.pool_platform_entries SET owner_auth_user_id='alice' WHERE id='e0000000-0000-4000-8000-000000000003';
    INSERT INTO public.pool_platform_entries(id,season_id,entry_code,display_name) VALUES
      ('e0000000-0000-4000-8000-000000000004','c0000000-0000-4000-8000-000000000001','A4','Synthetic Survivor Participant-1 Entry A4 with a long name'),
      ('e0000000-0000-4000-8000-000000000102','c0000000-0000-4000-8000-000000000002','B2','Synthetic Survivor Participant-1 Entry B2 with a long name');`;
  const ALL_WIDTHS=[...WIDTHS,1280];
  const SIGNED_IN=[['commissioner-pickem','commish.alpha@e2e.invalid','/commissioner.html?pool=e2e-alpha-pickem','#inviteEntry'],
    ['commissioner-survivor','commish.beta@e2e.invalid','/commissioner.html?pool=e2e-beta-survivor','#inviteEntry'],
    ['participant','alice@e2e.invalid','/participant.html?pool=e2e-alpha-pickem','#entrySelect']];
  const openAllSections=page=>page.evaluate(()=>{for(const details of document.querySelectorAll('details'))if(details.getClientRects().length)details.open=true});

  check('long entry names: no signed-in page is wider than the screen at 375, 390, 430 or 1280 px',async({open})=>{
    await sql(LONG_NAMES);
    for(const [name,email,address,selector] of SIGNED_IN){
      const page=await open();
      await signIn(page,email,address);
      await page.locator(selector).waitFor({state:'visible'});
      await page.waitForFunction(id=>!!document.querySelector(id)?.selectedOptions[0],selector);
      await quiet(page);
      const shownOption=await page.locator(selector).evaluate(select=>select.selectedOptions[0].textContent);
      assert.ok(shownOption.length>=51,`${name}: the selector shows a long option (${shownOption.length} characters)`);
      for(const width of ALL_WIDTHS){
        await page.setViewportSize({width,height:850});
        await quiet(page);
        assert.deepEqual(await panel.pageLayoutProblems(page,width),[],`${name} at ${width} CSS px`);
        const box=await page.locator(selector).evaluate(select=>{const b=select.getBoundingClientRect(),field=select.closest('.field').getBoundingClientRect();
          return{inside:b.left>=field.left-0.5&&b.right<=field.right+0.5,height:b.height}});
        assert.ok(box.inside,`${name} at ${width} CSS px: the selector stays inside its field`);
      }
      // Every section open as well: the selectors and fields inside them obey the same rule.
      if(name!=='participant'){
        await openAllSections(page);
        for(const width of ALL_WIDTHS){
          await page.setViewportSize({width,height:850});
          await quiet(page);
          assert.deepEqual(await panel.pageLayoutProblems(page,width),[],`${name}, every section open, at ${width} CSS px`);
        }
      }
    }
  });

  check('every control a person can see is at least 44 CSS px tall and wide, signed out and signed in',async({page,open})=>{
    await sql(LONG_NAMES);
    // A draft week as well, so that the schedule editors and their controls are on the page.
    await sql(`UPDATE public.pool_platform_weeks SET status='draft' WHERE id='${week.w10}' AND NOT EXISTS
      (SELECT 1 FROM public.pool_platform_submissions s WHERE s.week_id='${week.w10}')`);
    for(const address of ['/','/participant.html','/commissioner.html']){
      await page.goto(`${origin}${address}`);
      await page.locator(address==='/'?'main.shell':'#authCard').first().waitFor({state:'visible'});
      for(const width of ALL_WIDTHS){
        await page.setViewportSize({width,height:850});
        assert.deepEqual(await panel.touchTargetProblems(page),[],`${address} signed out at ${width} CSS px`);
      }
      if(address!=='/'){
        // The code field appears once a code was asked for.
        await page.setViewportSize({width:375,height:850});
        await page.locator('#email').fill('alice@e2e.invalid');
        await page.locator('#sendCode').click();
        await page.locator('#otp').waitFor({state:'visible'});
        assert.deepEqual(await panel.touchTargetProblems(page),[],`${address} with the code field at 375 CSS px`);
      }
    }
    for(const [name,email,address,selector] of SIGNED_IN){
      const signedIn=await open();
      await signIn(signedIn,email,address);
      await signedIn.locator(selector).waitFor({state:'visible'});
      await quiet(signedIn);
      const states=[['as opened',async()=>{}]];
      if(name==='commissioner-pickem'){
        states.push(['draft week, every section open',async()=>{
          await signedIn.locator('#weekSelect').selectOption(week.w10);await quiet(signedIn);await openAllSections(signedIn);
          // The draft-only panels are really there, with a schedule row of selectors and a date field to measure.
          for(const id of ['verifiedScheduleSetup','scheduleSetup','weekSetup'])await signedIn.locator(`#${id}`).waitFor({state:'visible'});
          if(!await signedIn.locator('#scheduleGames .schedule-row').count())await signedIn.locator('#addScheduleGame').click();
          assert.ok(await signedIn.locator('#scheduleGames select').count()>=2&&await signedIn.locator('#scheduleGames input[type=datetime-local]').count()>=1);
        }]);
        states.push(['new-entry review open',async()=>{
          await signedIn.locator('#newEntryCode').fill('ZZ-44');await signedIn.locator('#newEntryName').fill('Touch target check');
          await signedIn.locator('#previewNewEntry').click();await signedIn.locator('#newEntryReview').waitFor({state:'visible'})}]);
        states.push(['pool chooser',async()=>{await signedIn.locator('#switchPool').click();await signedIn.locator('#poolPickerCard').waitFor({state:'visible'})}]);
      }
      if(name==='commissioner-survivor')states.push(['every section open',()=>openAllSections(signedIn)]);
      for(const [state,enter] of states){
        await enter();
        for(const width of ALL_WIDTHS){
          await signedIn.setViewportSize({width,height:850});
          await quiet(signedIn);
          assert.deepEqual(await panel.touchTargetProblems(signedIn),[],`${name}, ${state}, at ${width} CSS px`);
        }
      }
    }
  });

  // F-03. This release installs no live-score gateway: nothing serves /api/nfl-scores. The pages used to ask for it on
  // every load and every week change and log a 404 each time.
  check('score gateway not installed: both pages say so, offer no refresh, and never ask for it',async({page,open})=>{
    const asked=[],errors=[],alertCalls={commissioner:new Set(),participant:new Set()};
    const listen=(target,label)=>{
      target.on('request',request=>{
        if(new URL(request.url()).pathname.startsWith('/api/nfl-scores'))asked.push(request.url());
        const alertRpc=alertRpcOf(request.url());
        if(alertRpc)alertCalls[label].add(alertRpc);
      });
      // This backend has no Workspace, so it has no pool role invitations either: the commissioner page's one lookup of them
      // is answered "not found" and shows nothing. Pool Alerts needs the Workspace (migrations/20261127_pool_alerts.sql
      // refuses without it), so the alert cards' reads (the RPCs that migration defines, and only those) are answered "not
      // found" here as well. These refusals are expected and are not what this check is about; any other failed request,
      // a misspelt alert RPC included, is still an error here.
      target.on('console',message=>{
        const from=message.location().url;
        const expected=from.includes('/pool_platform_workspace_my_staff_invites')||ALERT_RPCS.has(alertRpcOf(from));
        if(message.type()==='error'&&!expected)errors.push(message.text());
      });
    };
    const card=async(target,name)=>{
      await target.locator('#scoreboardCard').waitFor({state:'visible'});
      await target.locator('#scoreboardCard [data-score-status]').filter({hasText:/Live NFL scores are not installed/}).waitFor({state:'visible'});
      assert.equal(await target.locator('#scoreboardCard [data-score-refresh]').isVisible(),false,`${name}: no refresh is offered for a gateway that is not there`);
      assert.equal(await target.locator('#scoreboardCard [data-score-refresh]').isDisabled(),true,name);
      assert.equal(await target.locator('#scoreboardCard [data-score-list] > *').count(),0,`${name}: no score row`);
    };
    listen(page,'commissioner');
    await signIn(page,'commish.alpha@e2e.invalid','/commissioner.html?pool=e2e-alpha-pickem');
    await page.locator('#poolName').filter({hasText:ALPHA}).waitFor({state:'visible'});
    await card(page,'commissioner');
    // Week after week, a tab hidden and shown again, and a reload: still nothing is asked.
    for(const id of [week.w9,week.w10,week.w11,week.w12,week.w9]){await openWeek(page,id);await quiet(page);await card(page,'commissioner')}
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await page.reload();
    await card(page,'commissioner after a reload');
    // Standings are untouched: a week past its deadline still lists the pool's entries without rankings.
    await openWeek(page,week.w9);
    await weekCard(page,/NFL scores unavailable\. Showing only this pool’s entries; rankings are not calculated\./);
    assert.equal((await cardRows(page,'poolStandingsCard')).length,3);
    const participant=await open();
    listen(participant,'participant');
    await signIn(participant,'alice@e2e.invalid','/participant.html?pool=e2e-alpha-pickem');
    await card(participant,'participant');
    await quiet(participant);
    // The card with its longer status, and without its button, fits every width on both pages.
    for(const [name,target] of [['commissioner',page],['participant',participant]]){
      for(const width of ALL_WIDTHS){
        await target.setViewportSize({width,height:850});
        await quiet(target);
        await card(target,`${name} at ${width} CSS px`);
        assert.deepEqual(await panel.pageLayoutProblems(target,width),[],`${name} at ${width} CSS px`);
      }
    }
    assert.deepEqual(asked,[],'no request for the score gateway');
    assert.deepEqual(errors.filter(text=>/404|nfl-scores|Failed to load resource/i.test(text)),[],'no failed request in the console');
    // The set-aside above hides nothing it should show: each page asks only for alert RPCs that exist, and each does ask (per
    // page: one page's card being gone must not be covered by the other's).
    for(const [label,calls] of Object.entries(alertCalls)){
      assert.deepEqual([...calls].filter(name=>!ALERT_RPCS.has(name)),[],`${label}: every Pool Alerts RPC the page calls is one the migration defines`);
      assert.ok(!ALERT_RPCS.size||calls.has('pool_platform_alerts_announcements'),`${label}: the alert card is on the page and asks for the announcements`);
    }
  });

  if(evidenceDir)test(`[${label}] evidence only: screenshots of the selectors with long names and of the score card at ${WIDTHS.join(', ')} CSS px`,async()=>{
    resetDatabase();
    await sql(LONG_NAMES);
    browser??=await playwright[engine].launch(launchOptions(engine));
    for(const [name,email,address,selector] of SIGNED_IN){
      const context=await browser.newContext({...emulation,viewport:{width:WIDTHS[0],height:850},ignoreHTTPSErrors:true,serviceWorkers:'block'});
      try{
        const page=await context.newPage();
        page.setDefaultTimeout(TIMEOUT);
        await signIn(page,email,address);
        await page.locator(selector).waitFor({state:'visible'});
        for(const width of WIDTHS){
          await page.setViewportSize({width,height:850});
          for(const [what,card] of [['long-names',selector==='#inviteEntry'?'#inviteCard':'#entryCard'],['score-card','#scoreboardCard']]){
            const file=path.join(evidenceDir,`${engine}-${width}px-${what}-${name}.png`);
            await page.locator(card).screenshot({path:file});
            assert.ok(fs.statSync(file).size>3000,file);
          }
        }
      }finally{await context.close()}
    }
  });

  // An iPhone, simulated in WebKit with an iPhone's user agent, touch input, viewport handling and pixel ratio. A Safari tab
  // on an iPhone has no Push API, and WebKit here has none either, so the participant's alert card must say how to use the
  // Home Screen app, offer no button and ask the database nothing about alerts but the announcements. The Home Screen app
  // (iOS 16.4 or later) has the Push API and the standalone display mode: an init script gives the page exactly those two
  // facts, and the card then leaves the explanation and asks for the pool's alert settings (this backend has no Pool Alerts,
  // so that is where it stops). In both, the page fits the phone and keeps 44 px targets. Delivery to an iPhone remains the
  // physical check (docs/POOL_ALERTS.md, section 7).
  if(engine==='webkit')test(`[${label}] iPhone (simulated, ${SIMULATED_IPHONE}): the alert card explains the Home Screen app in a Safari tab and goes on to the alert settings in the Home Screen app; the page fits the phone`,async()=>{
    resetDatabase();
    browser??=await playwright[engine].launch(launchOptions(engine));
    const iphone=playwright.devices[SIMULATED_IPHONE];
    // What iOS 16.4 and later give a web app opened from the Home Screen, and a Safari tab does not.
    const homeScreenApp=()=>{
      Object.defineProperty(Navigator.prototype,'standalone',{configurable:true,get:()=>true});
      const media=window.matchMedia.bind(window);
      window.matchMedia=query=>/display-mode:\s*standalone/.test(query)
        ?{matches:true,media:query,onchange:null,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){},dispatchEvent(){return false}}
        :media(query);
      if(!('PushManager' in window))window.PushManager=function PushManager(){};
      if(!('Notification' in window))window.Notification=Object.assign(function Notification(){},{permission:'default',requestPermission:async()=>'default'});
    };
    // A Safari tab has neither, whatever a later WebKit build for Linux exposes.
    const safariTab=()=>{delete window.PushManager;delete window.Notification};
    for(const [mode,homeScreen] of [['Safari tab',false],['Home Screen app',true]]){
      const context=await browser.newContext({...iphone,ignoreHTTPSErrors:true,serviceWorkers:'block'});
      try{
        await context.addInitScript(homeScreen?homeScreenApp:safariTab);
        await context.addInitScript(panel.countRequests);
        const page=await context.newPage();
        page.setDefaultTimeout(TIMEOUT);
        const errors=[],asked=[];
        page.on('pageerror',error=>errors.push(error.message));
        page.on('request',request=>{const name=alertRpcOf(request.url());if(name)asked.push(name)});
        await signIn(page,'alice@e2e.invalid','/participant.html?pool=e2e-alpha-pickem');
        await page.locator('#poolName').filter({hasText:ALPHA}).waitFor({state:'visible'});
        const status=page.locator('#poolAlertsCard [data-alerts-status]');
        if(homeScreen){
          for(let waited=0;!asked.includes('pool_platform_alerts_config')&&waited<TIMEOUT;waited+=100)await page.waitForTimeout(100);
          assert.ok(asked.includes('pool_platform_alerts_config'),`${mode}: the card asks for the pool's alert settings`);
          await panel.quiet(page);
          assert.notEqual((await status.textContent()).trim(),SUPPORT_TEXT['ios-home-screen'],`${mode}: the Safari-tab explanation is not shown`);
        }else{
          await status.filter({hasText:SUPPORT_TEXT['ios-home-screen']}).waitFor({state:'visible'});
          await panel.quiet(page);
          assert.equal(await page.locator('#poolAlertsCard [data-alerts-enable]').isVisible(),false,`${mode}: no button to turn alerts on`);
          assert.deepEqual([...new Set(asked)],['pool_platform_alerts_announcements'],`${mode}: only the announcements are asked for`);
        }
        // The simulation is what it claims to be.
        const seen=await page.evaluate(()=>({iphone:/\biPhone\b/.test(navigator.userAgent),width:innerWidth,ratio:devicePixelRatio,
          touch:'ontouchstart' in window,coarse:matchMedia('(pointer: coarse)').matches,standalone:navigator.standalone===true,push:'PushManager' in window}));
        assert.deepEqual(seen,{iphone:true,width:iphone.viewport.width,ratio:iphone.deviceScaleFactor,touch:true,coarse:true,standalone:homeScreen,push:homeScreen},mode);
        assert.deepEqual(await panel.pageLayoutProblems(page,iphone.viewport.width),[],`${mode}: the participant page fits the phone`);
        assert.deepEqual(await panel.touchTargetProblems(page),[],`${mode}: every control is at least 44 CSS px`);
        assert.deepEqual(errors,[],`${mode}: no uncaught error`);
      }finally{await context.close()}
    }
  });

  // Every check above blocks service workers. This one allows them, in Chromium only, and opens the page the way an
  // invited participant first does: at /join/<pool>/<entry>, which is not where the worker file is. It then cuts the
  // network: each cached role page explains why it cannot continue and recovers when it can reach configuration again.
  if(engine==='chromium')test(`[${label}] service worker: invitation scope, static-only cache, offline error and online recovery`,{timeout:90000},async()=>{
    resetDatabase();
    // A browser of its own: Chromium fetches a worker script from this self-signed origin only when started with
    // this switch (ignoreHTTPSErrors covers pages, not worker scripts). No other check runs in it.
    const workerBrowser=await playwright[engine].launch({...launchOptions(engine),args:['--ignore-certificate-errors']});
    const context=await workerBrowser.newContext({...emulation,viewport:{width:390,height:850},ignoreHTTPSErrors:true});
    try{
      const page=await context.newPage();
      page.setDefaultTimeout(TIMEOUT);
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(`${origin}/join/e2e-alpha-pickem/e0000000-0000-4000-8000-000000000003`);
      await page.locator('#authCard').waitFor({state:'visible'});
      // serviceWorker.ready never settles when registration failed, so the wait is bounded here.
      const registration=await page.evaluate(limit=>Promise.race([
        navigator.serviceWorker.ready.then(ready=>({scope:ready.scope,script:ready.active.scriptURL,updateViaCache:ready.updateViaCache})),
        new Promise(resolve=>setTimeout(()=>resolve(null),limit))]),TIMEOUT);
      assert.deepEqual(registration,{scope:`${origin}/`,script:`${origin}/service-worker.js`,updateViaCache:'none'},
        'the worker was not registered from the invitation address');
      await page.waitForFunction(script=>navigator.serviceWorker.controller?.scriptURL===script,registration.script);
      const cached=await page.evaluate(async()=>{
        const paths=[];
        for(const name of await caches.keys())for(const request of await (await caches.open(name)).keys())paths.push(new URL(request.url).pathname);
        return paths;
      });
      for(const never of ['/platform-config.js','/vendor/neon-js.js'])assert.ok(!cached.includes(never),`${never} is never cached`);
      assert.ok(!cached.some(entry=>entry.startsWith('/join/')||entry.startsWith('/api/')||entry.startsWith('/rest/')),'no invitation, Auth or Data API address is cached');
      // The app shell is every page, stylesheet, manifest and module the build ships, except the worker itself. The PNG icons
      // on the allow-list are not part of it: the worker leaves them to the network, as service-worker.js and
      // ui-contract.test.mjs (PRECACHE_FILES) define its list. Only that one kind of file is set aside: any other file the
      // build gains is expected in the cache, so a new kind of file has to be decided here, not skipped.
      const expected=['/',...STATIC_FILES.filter(name=>name!=='service-worker.js'&&!name.endsWith('.png')).map(name=>`/${name}`)];
      assert.deepEqual(cached.sort(),expected.sort(),'only the app shell and all its modules were cached');
      assert.deepEqual(errors,[],'no uncaught error while the network is up');
      await context.setOffline(true);
      for(const [pagePath,pill] of [['/participant.html','UNAVAILABLE'],['/commissioner.html','Unavailable']]){
        await page.goto(`${origin}${pagePath}`);
        await page.locator('#sessionError').filter({hasText:CONFIG_UNAVAILABLE}).waitFor({state:'visible'});
        assert.equal(await page.locator('#modePill').textContent(),pill,pagePath);
        assert.equal(await page.locator('#authCard').isVisible(),false,`${pagePath}: no sign-in is offered without a configuration`);
      }
      // Each page stops on purpose once it has said so: the one error is the configuration it could not load, and it
      // is raised only after every other module was read from the cache.
      assert.equal(errors.length,2);
      for(const message of errors)assert.match(message,/platform-config\.js/);
      await context.setOffline(false);
      for(const pagePath of ['/participant.html','/commissioner.html']){
        await page.goto(`${origin}${pagePath}`);
        await page.locator('#authCard').waitFor({state:'visible'});
        assert.equal(await page.locator('#sessionError').isVisible(),false,pagePath);
      }
      assert.equal(errors.length,2,'no uncaught error after the network returns');
    }finally{await context.setOffline(false).catch(()=>{});await context.close();await workerBrowser.close()}
  });

  test(`[${label}] no uncaught page error and no Content-Security-Policy refusal in any check above`,()=>{
    assert.deepEqual(problems,[]);
  });
}

test('two simultaneous writers on one week: exactly one revision is stored and the other is told it is stale',async()=>{
  resetDatabase();
  const call=(subject,away,hold)=>runPsql(`\\set VERBOSITY terse
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('test.uid', :'uid', true) AS uid \\gset e2e_
SELECT (public.pool_platform_attest_week_final_results_with_source(:'w'::uuid,0,:'results'::jsonb,repeat('c',64),
  'Concurrent writer in the e2e runner',NULL))->>'revision';
SELECT pg_sleep(:'hold'::numeric);
COMMIT;`,{vars:{uid:subject,w:week.w9,hold:String(hold),
    results:JSON.stringify({[games.w9[0]]:final(away,0),[games.w9[1]]:final(7,7)})},database});
  const first=call('commish_alpha',21,1.5);
  await new Promise(resolve=>setTimeout(resolve,400));
  const second=await call('cocommish_alpha',35,0);
  assert.equal((await first).code,0);
  assert.notEqual(second.code,0,'the second writer must not succeed');
  assert.match(second.stderr,/stale_result_revision/);
  const stored=await revisions(week.w9);
  assert.deepEqual(stored.map(r=>[r.revision,r.by,r.results[games.w9[0]].away_score]),[[1,'commish_alpha',21]]);
});
