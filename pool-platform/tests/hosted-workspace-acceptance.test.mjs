// Static checks of the owner-run G2 / W0 hosted acceptance (tests/e2e/hosted-workspace-acceptance.mjs): it can only
// start against the staging build, never production, and its saved text carries no address. The routine itself is
// exercised against the stand-in backend by the browser suite (final-results.e2e.test.mjs, "G2: ...").
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {PRODUCTION_HOSTS,ROLES,STAGING,addressProblem,hostLoginCookies,parseArguments,targetRefusal,writeReports} from './e2e/hosted-workspace-acceptance.mjs';
import {ALERTS_PAUSED,Blocked,HOST_OVERLAYS,NOTHING_IS_SENT,SIGN_IN_ATTEMPTS,identityProblem,isZoomed,layoutOutcome,sameAddress,scrub,viewportProblem} from './e2e/workspace-acceptance-core.mjs';
import {APP_SESSION_COOKIE,UPSTREAM_SESSION_COOKIE} from '../server/auth-proxy-core.mjs';
import {STATIC_FILES} from '../scripts/build.mjs';

const appDir=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=file=>fs.readFileSync(path.join(appDir,file),'utf8');
const STAGING_HOST=new URL(STAGING.origin).hostname;
const cookie=(name,domain,extra={})=>({name,value:'v',domain,path:'/',expires:-1,httpOnly:true,secure:true,sameSite:'Lax',...extra});

test('only the staging site\'s own host-login cookie crosses to the other windows: never the application session, Auth cookies, or another host',()=>{
  const all=[cookie('nf_jwt',STAGING_HOST),cookie('netlify_site_login',`.${STAGING_HOST}`),
    cookie(APP_SESSION_COOKIE,STAGING_HOST,{sameSite:'Strict'}),cookie(UPSTREAM_SESSION_COOKIE,STAGING_HOST),
    cookie('__Host-pool-platform-session-old',STAGING_HOST),cookie('better-auth.session_token',STAGING_HOST),
    cookie('nf_session','app.netlify.com'),cookie('_nf-auth','.netlify.com'),cookie('shared','.netlify.app'),
    cookie('other','ep-polished-dawn-bdd4qwyw.neonauth.c-8.us-east-2.aws.neon.tech'),cookie('lookalike',`x${STAGING_HOST}`)];
  assert.deepEqual(hostLoginCookies(all,STAGING.origin).map(c=>c.name),['nf_jwt','netlify_site_login']);
  assert.deepEqual(hostLoginCookies([cookie(APP_SESSION_COOKIE,STAGING_HOST)],STAGING.origin),[]);
  // The runner copies cookies, never a storage state (which would carry local storage and every host's cookies).
  const runner=read('tests/e2e/hosted-workspace-acceptance.mjs');
  assert.ok(!/storageState/.test(runner),'no storage state is captured or applied');
  assert.match(runner,/teamCookies=hostLoginCookies\(all,origin\)/);
  assert.match(runner,/hostedWindows\(\{browser,origin:STAGING\.origin,/,"main() runs the windows against the staging site only");
  assert.match(runner,/context\.addCookies\(teamCookies\)/);
  // The wait before the capture ends at whichever application element is SHOWN, never at the hidden Sign out button.
  assert.ok(!runner.includes("locator('#authCard,#signOut').first()"),'the old wait, which ended only after an application sign-in');
  assert.match(runner,/page\.locator\('#authCard:visible, #signOut:visible'\)\.first\(\)/);
});

test('the three QA addresses: from flags or environment, each an address, all different; the old --invitee-email names the outsider',()=>{
  const env={G2_COMMISSIONER_EMAIL:' beta.owner@qa.example ',G2_PARTICIPANT_EMAIL:'player@qa.example'};
  const options=parseArguments(['--outsider-email','alpha.owner@qa.example'],env);
  assert.deepEqual(options.addresses,{commissioner:'beta.owner@qa.example',participant:'player@qa.example',outsider:'alpha.owner@qa.example'});
  assert.equal(addressProblem(options.addresses),null);
  assert.equal(parseArguments(['--invitee-email','alpha.owner@qa.example'],{}).addresses.outsider,'alpha.owner@qa.example');
  assert.equal(parseArguments(['--commissioner-email','b@qa.example'],env).addresses.commissioner,'b@qa.example','a flag wins over the environment');
  assert.match(addressProblem({commissioner:'a@qa.example',participant:'A@QA.example',outsider:'c@qa.example'}),/same address/);
  assert.match(addressProblem({commissioner:'a@qa.example',participant:'b@qa.example',outsider:null}),/outsider's address is missing/);
  assert.throws(()=>parseArguments(['--participant-email','not-an-address'],{}),/participant's address is not an address/);
  assert.throws(()=>parseArguments(['--zoom-timeout','-1'],{}),/zoom-timeout/);
  assert.deepEqual(ROLES,['commissioner','participant','outsider']);
});

test('each sign-in prompt names the exact address, the form is filled in with it, and a wrong account is asked again',()=>{
  const runner=read('tests/e2e/hosted-workspace-acceptance.mjs');
  assert.match(runner,/Sign in there as:\\n\\n {8}\$\{account\.email\}/,'the exact address on its own line of the prompt');
  assert.match(runner,/page\.locator\('#email'\)\.fill\(account\.email\)/,'the sign-in form is filled in with it');
  assert.match(runner,/was signed in as another account, so it was signed out/);
  assert.equal(SIGN_IN_ATTEMPTS,3);
  // The pages still have the fields the runner fills.
  for(const page of ['commissioner.html','participant.html'])for(const id of ['email','sendCode','otp','verifyCode','signOut','authCard'])
    assert.match(read(page),new RegExp(`id="${id}"`),`${page} #${id}`);
});

test('a window is the expected account only by its address, verification, issuer and a subject of its own; a code sent to the right address for another account stops the run',()=>{
  const iss=STAGING.authOrigin;
  const account={email:'Player@QA.example'};
  const who=(sub,email,extra={})=>({sub,email,emailVerified:true,iss,...extra});
  assert.equal(identityProblem(who('p','player@qa.example'),account,{expectedIssuer:iss,taken:[{role:'commissioner',sub:'c'}]}),null);
  // The person used another address (G2 of 2026-11-29): asked again.
  const wrong=identityProblem(who('c','beta.owner@qa.example'),account,{expectedIssuer:iss,taken:[{role:'commissioner',sub:'c'}],usedAddress:'beta.owner@qa.example'});
  assert.equal(wrong.retry,true);
  assert.match(wrong.message,/another account than the expected one \(the commissioner's\)/);
  assert.ok(!wrong.message.includes('@'),'no address in the message');
  // The code went to the expected address and the session is someone else's: never retried.
  const mismatch=identityProblem(who('c','beta.owner@qa.example'),account,{usedAddress:'player@qa.example'});
  assert.deepEqual([mismatch.retry,mismatch.fatal],[false,true]);
  assert.match(mismatch.message,/^IDENTITY MISMATCH/);
  assert.match(identityProblem(who('p','player@qa.example',{emailVerified:false}),account).message,/not verified/);
  assert.match(identityProblem(who('p','player@qa.example',{iss:'https://elsewhere.example'}),account,{expectedIssuer:iss}).message,/issued by https:\/\/elsewhere/);
  assert.equal(identityProblem(who('c','player@qa.example'),account,{taken:[{role:'commissioner',sub:'c'}]}).fatal,true);
  assert.equal(identityProblem(null,account).blocked,true);
  assert.equal(identityProblem(who('p',null),account).blocked,true);
  assert.ok(sameAddress(' A@b.example','a@B.EXAMPLE')&&!sameAddress('','')&&!sameAddress(null,null));
});

test('a zoomed window is named as such, with the zoom it implies; at 100% nothing is wrong',()=>{
  // The numbers of G2 on 2026-11-29 (375, 390, 430 asked for; 416, 433, 477 laid out), reproduced in headed Chromium at 90%.
  for(const [width,inner] of [[375,416],[390,433],[430,477]])
    assert.match(viewportProblem({inner,dpr:0.9},width,1),new RegExp(`laid out ${inner} CSS px wide for ${width} px asked for \\(the browser window is zoomed to 90%; devicePixelRatio 0\\.9\\)`));
  assert.match(viewportProblem({inner:416,dpr:1},375),/zoomed to 90%/,'without a known pixel ratio the widths tell the zoom');
  assert.match(viewportProblem({inner:340,dpr:1.1},375,1),/zoomed to 110%/);
  assert.equal(viewportProblem({inner:375,dpr:1},375,1),null);
  assert.equal(viewportProblem({inner:390,dpr:3},390,3),null,'an emulated phone at its own pixel ratio');
  assert.match(viewportProblem({inner:375,dpr:0.9},375,1),/zoomed to 90%/,'a pixel ratio off alone is a zoom');
});

test('only a pixel ratio off is a zoom when the ratio is known: a page laid out wider at the right ratio is its own layout',()=>{
  assert.equal(isZoomed({inner:416,dpr:0.9},375,1),true);
  assert.equal(isZoomed({inner:375,dpr:1},375,1),false);
  assert.equal(isZoomed({inner:980,dpr:3},375,3),false,'a phone viewport stretched by overflowing content: measured, and failed by the layout check');
  assert.equal(isZoomed({inner:416,dpr:1},375),true,'without a known ratio, any other width counts');
});

test('a layout check fails on what it measured even when a later width was not measured; it is blocked only when nothing was found',()=>{
  const notes=[];
  const note=line=>notes.push(line);
  assert.throws(()=>layoutOutcome({problems:['375px: #tooWide reaches past the screen'],unmeasured:['390px: zoomed']},[375,390],note),
    error=>!(error instanceof Blocked)&&/#tooWide reaches past the screen; not measured: 390px: zoomed/.test(error.message));
  assert.throws(()=>layoutOutcome({problems:[],unmeasured:['375px: zoomed']},[375],note),error=>error instanceof Blocked&&/not measured at 375px/.test(error.message));
  layoutOutcome({problems:[],overlays:[{name:"Netlify's HUD",selector:'#nl-hud-frame',outside:true}],unmeasured:[]},[375,390],note);
  assert.match(notes.at(-2),/Netlify's HUD \(#nl-hud-frame\) was in the page, reaching past the screen, and was hidden while measuring/);
  assert.equal(notes.at(-1),'checked at 375, 390 px, at 100% zoom');
});

test("the host's overlays hidden while measuring can never be a part of the application",()=>{
  assert.deepEqual(HOST_OVERLAYS.map(o=>o.selector),['#nl-hud-frame']);
  const sources=[...STATIC_FILES.filter(file=>/\.(html|js|css|webmanifest)$/.test(file)),'platform-config.js'];
  for(const file of sources)for(const {selector} of HOST_OVERLAYS){
    const token=selector.replace(/^[#.]/,'');
    assert.ok(!read(file).includes(token),`${file} uses ${token}`);
  }
  // Only these, only while measuring, through the CSSOM, and restored after each width.
  const core=read('tests/e2e/workspace-acceptance-core.mjs');
  assert.match(core,/node\.style\.setProperty\('display','none','important'\)/);
  assert.match(core,/finally\{await restoreHostOverlays\(page\)\}/);
});

test('the hosted run targets exactly the staging build: its Data API is the one the staging build is made with',()=>{
  const prepared=/STAGING_DATA_URL='([^']+)'/.exec(read('ops/alerts/staging-app/prepare.sh'))?.[1];
  assert.equal(STAGING.dataApi,prepared);
  assert.match(read('ops/alerts/staging-app/README.md'),new RegExp(STAGING.origin.replace(/[.]/g,'\\.')));
  assert.equal(STAGING.branch,'br-frosty-math-bde1lr4y');
  assert.equal(new URL(STAGING.authOrigin).hostname.split('.')[0],new URL(STAGING.dataApi).hostname.split('.')[0],'Auth and Data API of one endpoint');
});

test('no production identifier is part of the target, and a page that names one is refused',()=>{
  const target=JSON.stringify(STAGING);
  for(const host of PRODUCTION_HOSTS)assert.ok(!target.includes(host),host);
  const staging=`export const PLATFORM_CONFIG={dataUrl:'${STAGING.dataApi}'};`;
  assert.equal(targetRefusal(staging),null);
  assert.match(targetRefusal(`export const PLATFORM_CONFIG={dataUrl:'https://ep-still-recipe-b5g7680z.apirest.c-7.us-east-2.aws.neon.tech/neondb/rest/v1'};`),/production/);
  assert.match(targetRefusal(`${staging} // also https://pool-platform-commercial-v1-app.netlify.app`),/production/);
  assert.match(targetRefusal(`export const PLATFORM_CONFIG={dataUrl:'https://ep-other.apirest.example/neondb/rest/v1'};`),/not built for the staging/);
  assert.match(targetRefusal(''),/no platform configuration/);
});

test('the sentences the routine requires are the ones the pages show',()=>{
  const workspace=read('commissioner-workspace.js');
  assert.ok(workspace.includes('Nothing is sent: tell them to sign in with that email address, where the invitation will be waiting for them to accept.'));
  assert.ok(NOTHING_IS_SENT.test('Invitation created for someone@example.com. Nothing is sent: tell them to sign in with that email address, where the invitation will be waiting for them to accept.'));
  assert.ok(read('pool-alerts-core.js').includes(ALERTS_PAUSED));
});

test('addresses are scrubbed from every saved line, and the reports escape what they quote',()=>{
  assert.equal(scrub('#workspaceStaffNotice shows "Invitation created for qa.alpha+1@gmail.com. Nothing is sent"'),
    '#workspaceStaffNotice shows "Invitation created for <address>. Nothing is sent"');
  assert.equal(scrub('no address here: 512 entries, revision 3'),'no address here: 512 entries, revision 3');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'g2-report-'));
  try{
    const verdict=writeReports(dir,{started_at:'s',finished_at:'f',browser:'chromium',runner:{commit:'c'},
      target:{origin:STAGING.origin,project:STAGING.project,branch:STAGING.branch,dataApi:STAGING.dataApi},totals:{pass:1,fail:1,blocked:0},
      checks:[{id:'A1',title:'<b>title</b>',status:'PASS',details:['ok'],screenshots:['screenshots/01-a.png']},
        {id:'S1',title:'invite',status:'FAIL',details:[scrub('shows qa@example.com')],screenshots:[]}]});
    assert.equal(verdict,'FAIL');
    for(const file of ['results.json','report.md','report.html'])assert.ok(!fs.readFileSync(path.join(dir,file),'utf8').includes('qa@example.com'),file);
    assert.ok(fs.readFileSync(path.join(dir,'report.html'),'utf8').includes('&lt;b&gt;title&lt;/b&gt;'));
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
