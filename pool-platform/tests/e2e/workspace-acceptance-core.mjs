// G2 / W0: the signed-in acceptance of the Commissioner Workspace on the integrated site, with real sessions, as the
// approval package (W0) and the Workspace runbook (step 7) describe it: the commissioner's sections, an announcement a
// participant sees and then no longer sees, a pool role by invitation that only the invited person can accept, the
// Roster assistant's work and refusals, a removed role noticed without a reload, the 512-entry capacity, tenant
// isolation, and the layouts at phone widths.
//
// It is run two ways with the same code, like signed-in-acceptance-core.mjs:
//   - by the owner against the hosted staging site (hosted-workspace-acceptance.mjs), where a person signs in;
//   - against the disposable stand-in backend of the browser suite (final-results.e2e.test.mjs), where sign-in is
//     automated, to prove the routine itself.
// Everything is observed through the page and through the account's own Data API calls made inside the page. It never
// reads, returns or logs a token, a cookie or a sign-in code, and it never puts an e-mail address into a result: an
// address the routine needs (the invited person's) is read from that person's own token claims inside the page and
// is used only to fill the commissioner's form.
//
// Writes (staging synthetic pools only): one announcement, posted then withdrawn; one pool role invitation, accepted,
// changed and removed (append-only audit); one entry added and renamed by the Roster assistant, with one participant
// invitation for it issued and withdrawn; in the capacity season, one entry made inactive, one added and one made
// active again, so that the season ends at 512 counted entries as it began (the entry an earlier run added there is the
// one made inactive, so the season does not drift from run to run).
//
// Order, so that a wrong sign-in can never leave anything behind (G2 of 2026-11-29: the participant's window was the
// commissioner's account, and the announcement it posted stayed up):
//   U1-U3  each account signs in in its own window, and is checked to be exactly the expected QA account (address,
//          verified, issuer, distinct from the other two, and its role in the pool) BEFORE anything is written;
//   X0     what an earlier, interrupted run left behind is undone through the commissioner's own calls;
//   C1..K1 the checks;
//   X1     whatever this run wrote and did not undo itself (a check that was blocked or failed half-way) is undone;
//   Z1     every account signs out.
import * as panel from './final-results-page.mjs';

export const ACCEPTANCE_WIDTHS=Object.freeze([375,390,430,1280]);
// What this routine names the things it writes, so that a later run (X0) and this run's own cleanup (X1) find exactly
// those and nothing else.
export const G2_ANNOUNCEMENT=/^SYNTHETIC G2 acceptance /;
export const G2_ENTRY=/^SYNTHETIC G2 /;
export const G2_ROOM_ENTRY=/^SYNTHETIC G2 room /;
export const G2_INVITE_DOMAIN='@acceptance.invalid';
// Elements the HOST puts into the page, which are not part of the application: hidden while the layout is measured, and
// reported. Netlify's own script puts its HUD into the staging site's pages (found there on 2026-11-29). No
// file of the application may use these selectors (hosted-workspace-acceptance.test.mjs checks the shipped files), so
// hiding them can never hide a part of the application.
export const HOST_OVERLAYS=Object.freeze([Object.freeze({selector:'#nl-hud-frame',name:"Netlify's HUD"})]);
// How many times a person may sign a window in as the wrong account before the run stops.
export const SIGN_IN_ATTEMPTS=3;
// The sentence the page must show after a pool role invitation (commissioner-workspace.js; pinned by the manifest test).
export const NOTHING_IS_SENT=/^Invitation created for (.+)\. Nothing is sent: tell them to sign in with that email address, where the invitation will be waiting for them to accept\.$/;
// What the commissioner is told after posting while group sending is paused (pool-alerts-core.js dispatchText).
export const ALERTS_PAUSED='Alerts are paused for now; members see this in the app and are told once alerts resume.';
const NO_ACCESS=/You no longer have access to the pool that was open/;
const FULL=/maximum of 512 active entries/;
const SECTIONS=['consoleCard','entriesCard','inviteCard','workspaceWeeks','workspaceResults','workspaceStaff','workspaceSettings'];
const TENANT_LINKS=['Overview','Participants','Weeks & Picks','Results & Standings','Staff & Roles','Contest Settings'];
const VIEWER_LINKS=['Overview','Participants','Contest Settings'];
const ASSISTANT_LINKS=['Overview','Participants','Results & Standings','Contest Settings'];
const NEVER='00000000-0000-4000-8000-000000000000';

export class Blocked extends Error{}
// No address in any result or log line, even when a failure quotes what the page showed.
export const scrub=line=>String(line).replace(/[^\s@"'<>(),;:]+@[^\s@"'<>(),;:]+\.[a-z]{2,}/gi,'<address>');
export const normalAddress=value=>typeof value==='string'?value.trim().toLowerCase():'';
export const sameAddress=(a,b)=>Boolean(normalAddress(a))&&normalAddress(a)===normalAddress(b);

// Whether the account a window is signed in as is exactly the one expected for its role. `who` is whoAmI(); `taken` the
// accounts the other roles already proved to be; `usedAddress` the address the sign-in code was sent to in this window,
// when the runner could see it. Returns null when it is the expected account, else {message, retry, fatal}:
//   retry  the person signed in with another address: the window is signed out and they are asked again;
//   fatal  the code went to the expected address and the session is another account's, or two expected addresses are
//          one account: that would be a defect of the application or of the fixture, and the run stops.
// Never puts an address into the message.
export function identityProblem(who,account,{expectedIssuer=null,taken=[],usedAddress=null}={}){
  if(!who?.sub)return{message:'no signed-in session could be read in this window',retry:false,blocked:true};
  if(!account?.email)return{message:'the expected address of this account was not given',retry:false,blocked:true};
  if(!who.email)return{message:'the session token carries no address, so the account cannot be compared with the expected one',retry:false,blocked:true};
  if(!sameAddress(who.email,account.email)){
    if(usedAddress&&sameAddress(usedAddress,account.email))
      return{message:'IDENTITY MISMATCH: the sign-in code was sent to the expected address, but the window is signed in as another account; the run stops (a possible application defect: keep the evidence)',retry:false,fatal:true};
    const other=taken.find(t=>t.sub===who.sub);
    return{message:`the window was signed in as another account than the expected one${other?` (the ${other.role}'s)`:''}`,retry:true};
  }
  if(who.emailVerified!==true)return{message:"the expected account's address is not verified",retry:false};
  if(expectedIssuer&&who.iss!==expectedIssuer)return{message:`the session token was issued by ${who.iss}, not the branch's own Auth ${expectedIssuer}`,retry:false};
  const twin=taken.find(t=>t.sub===who.sub);
  if(twin)return{message:`the expected addresses of the ${twin.role} and of this account resolve to one account`,retry:false,fatal:true};
  return null;
}

// Whether the page is laid out at the width that was asked for. A browser zoom other than 100% (a key press or a pinch
// that reached the window) lays the page out wider or narrower: 90% gives 416, 433 and 477 CSS px for 375, 390 and 430
// (G2 of 2026-11-29), which is not the phone width under test. Returns null, or what is wrong, with the zoom it implies.
export function viewportProblem({inner,dpr},width,expectedPixelRatio=null){
  const ratioOff=expectedPixelRatio!==null&&Number.isFinite(dpr)&&Math.abs(dpr-expectedPixelRatio)>0.01;
  if(inner===width&&!ratioOff)return null;
  const zoom=Number.isFinite(dpr)&&expectedPixelRatio?dpr/expectedPixelRatio:inner>0?width/inner:NaN;
  return `the page is laid out ${inner} CSS px wide for ${width} px asked for${Number.isFinite(zoom)&&Math.abs(zoom-1)>0.005?
    ` (the browser window is zoomed to ${Math.round(zoom*100)}%; devicePixelRatio ${Math.round(dpr*1000)/1000})`:''}`;
}
// Whether the window is zoomed. With the context's pixel ratio known, only a pixel ratio off says so: a page laid out wider
// than asked at the expected ratio (a phone's viewport stretched by content that overflows) is the page's own layout, and
// the layout check reports it as a failure. Without it, any width other than the one asked for counts as a zoom.
export function isZoomed({inner,dpr},width,expectedPixelRatio=null){
  if(expectedPixelRatio!==null&&Number.isFinite(dpr))return Math.abs(dpr-expectedPixelRatio)>0.01;
  return inner!==width;
}
const fail=message=>{throw new Error(message)};
const expect=(condition,message)=>{if(!condition)fail(message)};
const firstLine=value=>String(value?.message??value).split('\n')[0];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

// Who is signed in, decided inside the page from the session token's claims. Never the token; the address stays in
// memory only for the one form that needs it.
export function whoAmI(page){
  return page.evaluate(async()=>{
    const session=await fetch('/api/auth/get-session',{credentials:'same-origin',cache:'no-store'});
    const token=session.headers.get('set-auth-jwt');
    if(!token)return null;
    try{
      const c=JSON.parse(atob(token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
      return{sub:typeof c.sub==='string'?c.sub:null,email:typeof c.email==='string'?c.email:null,emailVerified:c.emailVerified===true,
        iss:typeof c.iss==='string'?c.iss:null};
    }catch{return null}
  });
}

const visibleParts=(page,ids=SECTIONS)=>page.evaluate(list=>list.filter(id=>document.getElementById(id)?.getClientRects().length),ids);
const sectionLinks=page=>page.getByRole('navigation',{name:'Commissioner sections'}).getByRole('link')
  .evaluateAll(links=>links.filter(link=>link.getClientRects().length).map(link=>link.textContent.trim()));
const text=async(page,selector)=>((await page.locator(selector).first().textContent().catch(()=>''))||'').trim();
// Exact names: in a 512-entry roster "fixture 1" is a substring of "fixture 10" to "fixture 199".
const manageButton=(page,name)=>page.getByRole('button',{name:`Manage ${name}`,exact:true});
// Opens an entry's editor and makes sure it opened for that entry. The roster ignores a press while it is being read again
// after a change (its buttons are then out of date), so a press right after a save can open nothing; a person presses
// again, and so does this, after the page has finished its requests.
async function openEntryEditor(page,name){
  const heading=page.locator('#workspaceEntryHeading').filter({hasText:new RegExp(`^Manage ${name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}$`)});
  for(let attempt=1;;attempt++){
    await panel.quiet(page);
    await manageButton(page,name).click();
    if(await heading.waitFor({state:'visible',timeout:5000}).then(()=>true,()=>false))return;
    if(attempt===3)fail(`the editor of "${name}" did not open after ${attempt} presses of its Manage button`);
  }
}
const REFUSED_LINK=/The pool in your link is not available to this account|No pools are assigned to this account/;
// The page says why it did not open the pool in one of two places (commissioner.js): with exactly one pool of its own
// the account is shown that pool and told so in the Workspace notice; otherwise the chooser explains it.
async function refusal(page,pattern,timeout=30000){
  const where=['#workspaceNotice','#poolPickerError'];
  const deadline=Date.now()+timeout;
  while(Date.now()<deadline){
    for(const selector of where){
      if(await page.locator(selector).isVisible().catch(()=>false)&&pattern.test(await text(page,selector)))return `${selector}: ${await text(page,selector)}`;
    }
    await page.waitForTimeout(250);
  }
  const seen=[];
  for(const selector of where)if(await page.locator(selector).isVisible().catch(()=>false))seen.push(`${selector} "${(await text(page,selector)).slice(0,120)}"`);
  fail(`neither the Workspace notice nor the chooser said ${pattern}${seen.length?`; shown: ${seen.join('; ')}`:''}`);
}
// No part of THIS pool is open on the page (an account with pools of its own may see its own chooser).
async function poolNotOpen(page,pool){
  const open=(await visibleParts(page)).length>0&&(await text(page,'#poolName')).includes(pool.name);
  return !open&&!(await page.locator('body').innerText()).includes(pool.name);
}
// Waits for the element to show text matching the pattern. A failure says what the page showed instead, so a report
// line is a finding, not a timeout.
async function shown(page,selector,pattern,timeout=20000){
  const locator=page.locator(selector).filter({hasText:pattern});
  try{await locator.first().waitFor({state:'visible',timeout})}
  catch{
    const element=page.locator(selector).first();
    const visible=await element.isVisible().catch(()=>false);
    fail(`${selector} ${visible?`shows "${(await text(page,selector)).slice(0,160)}"`:'is not shown'}, expected ${pattern}`);
  }
  return text(page,selector);
}
// The commissioner page settled on something: a pool, the chooser, the sign-in card, or the invitation offer.
async function settled(page){
  await page.waitForFunction(()=>['consoleCard','poolPickerCard','authCard','myStaffInvitesCard']
    .some(id=>document.getElementById(id)?.getClientRects().length),null,{timeout:30000});
  await panel.quiet(page);
}
async function openCommissionerPool(page,origin,pool){
  await page.goto(`${origin}/commissioner.html?pool=${encodeURIComponent(pool.slug)}`);
  await settled(page);
}
// Hides what the host put into the page (HOST_OVERLAYS), with any wrapper that holds nothing else, through the CSSOM (the
// pages' style-src 'self' forbids a <style> element); returns what was found, for the report. Nothing of the application
// is touched: the selectors match no element of the application's files.
export function hideHostOverlays(page){
  return page.evaluate(list=>{
    const found=[];
    for(const {selector,name} of list){
      for(const el of document.querySelectorAll(selector)){
        let node=el;
        // A wrapper is hidden with it only when it holds nothing else: no other element and no text.
        const alone=(parent,child)=>[...parent.childNodes].every(n=>n===child||n.nodeType===8||(n.nodeType===3&&!n.textContent.trim()));
        while(node.parentElement&&node.parentElement!==document.body&&node.parentElement!==document.documentElement&&alone(node.parentElement,node))node=node.parentElement;
        const box=el.getBoundingClientRect();
        found.push({name,selector,tag:el.tagName.toLowerCase(),left:Math.round(box.left),right:Math.round(box.right),wrapped:node!==el,
          outside:box.width>0&&(box.left<-0.5||box.right>innerWidth+0.5)});
        if(node.hasAttribute('data-g2-host-overlay'))continue;
        node.setAttribute('data-g2-host-overlay',JSON.stringify([node.style.getPropertyValue('display'),node.style.getPropertyPriority('display')]));
        node.style.setProperty('display','none','important');
      }
    }
    return found;
  },HOST_OVERLAYS);
}
export function restoreHostOverlays(page){
  return page.evaluate(()=>{
    for(const node of document.querySelectorAll('[data-g2-host-overlay]')){
      let saved=['',''];
      try{saved=JSON.parse(node.getAttribute('data-g2-host-overlay'))}catch{}
      node.style.removeProperty('display');
      if(saved[0])node.style.setProperty('display',saved[0],saved[1]);
      node.removeAttribute('data-g2-host-overlay');
    }
  });
}
// The verdict of a layout check over several widths: FAIL with what was found, even when some widths could not be measured;
// BLOCKED when nothing was found but a width was not measured; PASS only when every width was measured at 100% and nothing
// was found (it then notes so). Throws for FAIL and BLOCKED, like a check's body.
export function layoutOutcome({problems,overlays=[],unmeasured=[]},widths,note){
  const hosted=overlayNote(overlays);
  if(hosted)note(hosted);
  const missing=unmeasured.length?[`not measured: ${unmeasured.join('; ')}`]:[];
  expect(!problems.length,[...problems.slice(0,8),...missing].join('; '));
  if(unmeasured.length)throw new Blocked(`not measured at ${unmeasured.join('; ')}`);
  note(`checked at ${widths.join(', ')} px, at 100% zoom`);
}
const overlayNote=found=>found.length?`${[...new Set(found.map(f=>f.name))].join(', ')} (${[...new Set(found.map(f=>f.selector))].join(', ')}) was in the page, `
  +`${found.some(f=>f.outside)?'reaching past the screen, ':''}and was hidden while measuring: the host puts it into the page; it is not part of the application`:null;


// session(role) opens a NEW window (its own browser context) for that role and returns its page, signed out of the
// application. signIn(page, account, path, {attempt}) gets a person to sign that window in as `account` and may return
// {address}: the address the sign-in code was sent to in that window, when it could be seen. signOut(page) signs it out.
// expectedPixelRatio: the context's device scale factor, when known; zoomWaitMs/onZoomed: how long to wait, after telling
// the person, for a zoomed window to be set back to 100% before the layout checks are BLOCKED instead.
export async function runWorkspaceAcceptance({session,origin,dataApi,fixtures,accounts,signIn,signOut,expectedIssuer=null,
  expectAlertsPaused=false,widths=ACCEPTANCE_WIDTHS,shoot=null,stamp=Date.now().toString(36),log=()=>{},
  expectedPixelRatio=null,zoomWaitMs=0,onZoomed=null,signInAttempts=SIGN_IN_ATTEMPTS}){
  const checks=[];
  const rpc=(page,name,args)=>panel.rpc(page,dataApi,name,args);
  const pool=fixtures.pool,capacity=fixtures.capacity??null;
  const state={};
  // Every line kept or logged: no address by pattern (scrub), and none of the three expected addresses even in part (a
  // page's text quoted in a failure is cut short, and a cut address no longer looks like one).
  const known=Object.values(accounts).map(a=>normalAddress(a?.email)).filter(Boolean);
  const escape=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const redact=line=>known.reduce((text,address)=>{
    const local=address.split('@')[0];
    let out=text.replace(new RegExp(escape(address),'gi'),'<address>').replace(new RegExp(`${escape(local)}@\\S*`,'gi'),'<address>');
    if(local.length>=6)out=out.replace(new RegExp(escape(local),'gi'),'<address>');
    return out;
  },scrub(line));
  // Set when the run must stop where it is (a code sent to the expected address signed in another account): nothing more
  // is done, and the windows are left signed in as evidence.
  let stopped=null;

  // One check: PASS unless something it requires is missing (BLOCKED) or an expectation does not hold (FAIL).
  async function step(id,title,body,{needs=[]}={}){
    const entry={id,title,status:'PASS',details:[],screenshots:[],started_at:new Date().toISOString()};
    checks.push(entry);
    const missing=needs.filter(need=>checks.find(check=>check.id===need)?.status!=='PASS');
    if(missing.length){entry.status='BLOCKED';entry.details.push(`needs ${missing.join(', ')}`)}
    else try{
      await body({
        note:line=>entry.details.push(redact(line)),
        shot:async(page,name)=>{if(!shoot)return;const file=await shoot(page,`${id}-${name}`).catch(()=>null);if(file)entry.screenshots.push(file)}
      });
    }catch(error){
      // A refused target (the page is not the staging site) stops the whole run before anything else is tried.
      if(error?.refused)throw error;
      entry.status=error instanceof Blocked?'BLOCKED':'FAIL';entry.details.push(redact(firstLine(error)));
    }
    entry.finished_at=new Date().toISOString();
    log(redact(`${entry.status.padEnd(7)} ${id}  ${title}${entry.status==='PASS'?'':` — ${entry.details.at(-1)}`}`));
    return entry.status==='PASS';
  }
  const directCalls=async(page,calls)=>{
    const outcomes=[];
    for(const [name,args,expected] of calls){
      const result=await rpc(page,name,args);
      const got=result.status===200||result.status===204?'ALLOWED':(result.message??String(result.status));
      outcomes.push([name,got,expected]);
    }
    return outcomes.filter(([,got,expected])=>!(Array.isArray(expected)?expected.includes(got):got===expected))
      .map(([name,got,expected])=>`${name}: ${got}, expected ${[].concat(expected).join(' or ')}`);
  };

  // ------------------------------------------------------------------------------------------------ identities
  // Every role signs in in a window of its own, and is proved to be exactly the expected account before it is used.
  const ids={};
  const opened=[];
  const onSite=page=>{try{return new URL(page.url()).origin===new URL(origin).origin}catch{return false}};
  const links={commissioner:`/commissioner.html?pool=${encodeURIComponent(pool.slug)}`,
    participant:`/participant.html?pool=${encodeURIComponent(pool.slug)}`,outsider:`/commissioner.html?pool=${encodeURIComponent(pool.slug)}`};
  async function identify(role){
    const account=accounts[role];
    const page=await session(role);
    opened.push(page);
    if(!onSite(page))await page.goto(`${origin}${links[role]}`);
    // A window nobody has signed in yet must not be signed in to the application: if it is, sessions leak between windows.
    if((await whoAmI(page))?.sub)throw new Error('this new window was already signed in to the application before anyone signed in there: application sessions are not isolated between windows');
    const taken=Object.entries(ids).filter(([other])=>other!==role).map(([other,value])=>({role:other,sub:value.who.sub}));
    for(let attempt=1;;attempt++){
      const used=await signIn(page,account,links[role],{attempt,attempts:signInAttempts});
      const who=await whoAmI(page);
      const problem=identityProblem(who,account,{expectedIssuer,taken,usedAddress:used?.address??null});
      if(!problem)return{page,who,attempts:attempt};
      if(problem.retry&&attempt<signInAttempts){
        log(redact(`        ${role}: ${problem.message}; that window is signed out and the sign-in is asked for again (${attempt+1} of ${signInAttempts})`));
        await signOut(page);
        if((await whoAmI(page))?.sub)throw new Error('the window could not be signed out of the wrong account');
        continue;
      }
      if(problem.retry)throw new Error(`${problem.message}, ${attempt} times: the run stops before anything is written`);
      if(problem.fatal)stopped=problem.message;
      throw problem.blocked?new Blocked(problem.message):new Error(problem.message);
    }
  }
  // A role's window is recorded (and used by anything later, the cleanup included) only once all of U1-U3's checks of it held.
  const proved=(me,role,extra)=>`the expected address${me.attempts>1?` (at sign-in ${me.attempts})`:''}, verified, `
    +`issued by ${expectedIssuer?"the branch's own Auth":'this backend'}${role==='commissioner'?'':', a different account from the roles before it'}; ${extra}`;

  await step('U1','The commissioner window is signed in as exactly the expected account, and it manages the pool',async({note})=>{
    const me=await identify('commissioner');
    const context=await rpc(me.page,'pool_platform_commissioner_context',{p_pool_slug:pool.slug});
    expect(context.status===200&&context.body?.pool?.id,`the expected commissioner cannot open the pool: ${context.message??context.status}`);
    const season=(context.body.seasons||[]).find(s=>s.status==='active')||(context.body.seasons||[])[0];
    expect(season?.id,'the pool has no season');
    Object.assign(state,{poolId:context.body.pool.id,seasonId:season.id});
    ids.commissioner=me;
    note(proved(me,'commissioner','it opens the pool as a manager'));
  });
  await step('U2','The participant window is signed in as exactly the expected account: an entry in the pool, and no say in running it',async({note})=>{
    const me=await identify('participant');
    const page=me.page;
    const pools=await rpc(page,'pool_platform_list_participant_pools',{});
    expect(pools.status===200&&Array.isArray(pools.body)&&pools.body.some(p=>p.slug===pool.slug),
      `the expected participant has no active entry in the pool (${pools.message??(Array.isArray(pools.body)?`${pools.body.length} pool(s)`:pools.status)})`);
    const manage=await rpc(page,'pool_platform_commissioner_context',{p_pool_slug:pool.slug});
    expect(manage.message==='commissioner_required',`the expected participant is not refused the commissioner's view of the pool (${manage.message??manage.status})`);
    ids.participant=me;
    note(proved(me,'participant','it has an entry in the pool and is refused its commissioner view'));
  },{needs:['U1']});
  await step('U3',"The outsider window is signed in as exactly the expected account: another tenant's commissioner, with no entry in the pool",async({note})=>{
    const me=await identify('outsider');
    const page=me.page;
    const own=await rpc(page,'pool_platform_list_commissioner_pools',{});
    expect(own.status===200&&Array.isArray(own.body)&&own.body.some(p=>p.slug!==pool.slug),
      `the expected outsider manages no pool of its own (${own.message??(Array.isArray(own.body)?`${own.body.length} pool(s)`:own.status)})`);
    const entries=await rpc(page,'pool_platform_list_participant_pools',{});
    expect(entries.status===200&&Array.isArray(entries.body)&&!entries.body.some(p=>p.slug===pool.slug),'the expected outsider has an entry in the pool');
    ids.outsider=me;
    note(proved(me,'outsider','it manages a pool of its own and has no entry in this one'));
  },{needs:['U1','U2']});

  // ------------------------------------------------------------------------------------------- leftovers
  // Undoes, through the commissioner's own calls, what this routine writes and may have left. Only ever what it creates:
  // its announcements (by title), the proved outsider's View only invitation and View only or Roster assistant role (the
  // only ones it gives), and the open invitations to a reserved .invalid address of the entries it added (by name). With
  // `own`, only this run's own announcement and entries. Anything else that would stand in the run's way (another role or
  // invitation of the outsider) is a failure and is left as it is. Returns what it did.
  const G2_ROLES=['viewer','assistant'];
  async function clearLeftovers(own=null){
    const page=ids.commissioner.page,done=[];
    const ours=own?title=>title===own.announcement:title=>G2_ANNOUNCEMENT.test(title);
    const ourEntry=own?name=>own.entries.includes(name):name=>G2_ENTRY.test(name);
    const listed=await rpc(page,'pool_platform_alerts_announcements',{p_pool_id:state.poolId});
    if(listed.status!==404){
      expect(listed.status===200&&Array.isArray(listed.body),`the pool's announcements could not be read: ${listed.message??listed.status}`);
      for(const item of listed.body.filter(a=>ours(a.title??''))){
        const withdrawn=await rpc(page,'pool_platform_alerts_withdraw_announcement',{p_pool_id:state.poolId,p_announcement_id:item.id});
        expect(withdrawn.status===200,`announcement "${item.title}" could not be withdrawn: ${withdrawn.message??withdrawn.status}`);
        done.push(`announcement "${item.title}" withdrawn`);
      }
    }
    const staff=await rpc(page,'pool_platform_workspace_staff_context',{p_pool_id:state.poolId});
    if(staff.status!==404){
      expect(staff.status===200&&Array.isArray(staff.body?.invites)&&Array.isArray(staff.body?.staff),`the pool staff could not be read: ${staff.message??staff.status}`);
      const pending=staff.body.invites.filter(i=>i.state==='pending'&&sameAddress(i.email,accounts.outsider?.email));
      const foreign=pending.filter(i=>i.role!=='viewer');
      expect(!foreign.length,`the outsider has an open ${foreign.map(i=>i.role).join(', ')} invitation to the pool, which this routine never makes: left as it is`);
      for(const invite of pending){
        const revoked=await rpc(page,'pool_platform_workspace_revoke_staff_invite',{p_pool_id:state.poolId,p_invite_id:invite.id});
        expect(revoked.status===200,`the outsider's open ${invite.role} invitation could not be withdrawn: ${revoked.message??revoked.status}`);
        done.push(`the outsider's open ${invite.role} invitation withdrawn`);
      }
      const held=staff.body.staff.filter(g=>g.role&&g.id===ids.outsider.who.sub);
      const other=held.filter(g=>!G2_ROLES.includes(g.role));
      expect(!other.length,`the outsider holds the ${other.map(g=>g.role).join(', ')} role in the pool, which this routine never gives: left as it is`);
      for(const role of held){
        const removed=await rpc(page,'pool_platform_workspace_set_staff',{p_pool_id:state.poolId,p_user_id:role.id,p_email:null,p_role:null,p_expected_revision:role.revision});
        expect(removed.status===200,`the outsider's ${role.role} role could not be removed: ${removed.message??removed.status}`);
        done.push(`the outsider's ${role.role} role removed`);
      }
    }
    const roster=await rpc(page,'pool_platform_workspace_roster',{p_season_id:state.seasonId});
    expect(roster.status===200&&Array.isArray(roster.body?.entries),`the roster could not be read: ${roster.message??roster.status}`);
    for(const entry of roster.body.entries.filter(e=>ourEntry(e.display_name??'')&&e.invite?.id&&String(e.invite.email??'').toLowerCase().endsWith(G2_INVITE_DOMAIN))){
      const revoked=await rpc(page,'pool_platform_workspace_revoke_invite',{p_season_id:state.seasonId,p_entry_id:entry.id,p_expected_grant_id:entry.invite.id});
      expect(revoked.status===200,`the open invitation of "${entry.display_name}" could not be withdrawn: ${revoked.message??revoked.status}`);
      done.push(`the open invitation of "${entry.display_name}" withdrawn`);
    }
    return done;
  }
  await step('X0','What an earlier, interrupted run left behind is undone before anything is written',async({note})=>{
    const done=await clearLeftovers();
    note(done.length?`undone: ${done.join('; ')}`:'nothing was left behind');
  },{needs:['U1','U2','U3']});

  // ---------------------------------------------------------------------------------------------- commissioner
  const comm=ids.commissioner,part=ids.participant,out=ids.outsider;
  await step('C1','The commissioner opens the pool and sees every Workspace section',async({note,shot})=>{
    await openCommissionerPool(comm.page,origin,pool);
    await shown(comm.page,'#poolName',pool.name);
    const meta=await text(comm.page,'#workspacePoolMeta');
    expect(/(Owner|Commissioner)$/.test(meta),`the Workspace names the role "${meta}", not Owner or Commissioner`);
    const links=await sectionLinks(comm.page);
    expect(same(links,TENANT_LINKS),`section links ${JSON.stringify(links)}`);
    note(`role shown: ${meta.split(' · ').at(-1)}; sections: ${links.join(', ')}`);
    await shot(comm.page,'workspace');
  },{needs:['X0']});

  // The layout at one width, at 100% zoom, with the host's own overlays hidden; the caller restores them after its
  // screenshot. A window still zoomed after the wait makes the check BLOCKED: nothing was measured at the width asked for.
  async function unzoomed(page,width,role){
    const read=()=>page.evaluate(()=>({inner:innerWidth,dpr:devicePixelRatio}));
    let seen=await read();
    if(!isZoomed(seen,width,expectedPixelRatio))return;
    const problem=viewportProblem(seen,width,expectedPixelRatio);
    if(zoomWaitMs>0){
      await onZoomed?.({role,width,...seen,message:problem});
      const deadline=Date.now()+zoomWaitMs;
      while(isZoomed(seen,width,expectedPixelRatio)&&Date.now()<deadline){
        await page.waitForTimeout(1000);
        await page.setViewportSize({width,height:860});
        seen=await read();
      }
      if(!isZoomed(seen,width,expectedPixelRatio)){log(`        ${role} window: back at 100% zoom; measuring`);return}
    }
    throw new Blocked(`${problem}: the layout was not measured, because a zoomed window is not the width under test`
      +(zoomWaitMs>0?'; the zoom was not set back to 100% (Ctrl+0 in that window)':''));
  }
  async function layoutAt(page,width,role,{openDetails=true}={}){
    await page.setViewportSize({width,height:860});
    await unzoomed(page,width,role);
    if(openDetails)await page.evaluate(()=>{for(const details of document.querySelectorAll('main details'))details.open=true});
    await panel.quiet(page);
    const overlays=await hideHostOverlays(page);
    return{overlays,problems:[...await panel.pageLayoutProblems(page,width),...await panel.touchTargetProblems(page)]};
  }
  // Every width in turn. Once the window is found zoomed and is not set back, the remaining widths are not measured either;
  // what was measured before is kept, so a real problem found there is still a failure.
  async function layouts(page,role,shot,options){
    const problems=[],overlays=[],unmeasured=[];
    try{
      for(const width of widths){
        if(unmeasured.length){unmeasured.push(`${width}px (not tried: the window is still zoomed)`);continue}
        try{
          const found=await layoutAt(page,width,role,options);
          overlays.push(...found.overlays);
          problems.push(...found.problems.map(problem=>`${width}px: ${problem}`));
          await shot(page,`${width}px`);
        }catch(error){
          if(!(error instanceof Blocked))throw error;
          unmeasured.push(`${width}px: ${firstLine(error)}`);
        }finally{await restoreHostOverlays(page)}
      }
    }finally{await page.setViewportSize({width:1280,height:900})}
    return{problems,overlays,unmeasured};
  }
  const layoutVerdict=(found,note)=>layoutOutcome(found,widths,note);

  await step('C2',`The Workspace fits at ${widths.join(', ')} CSS px: no sideways scrolling, nothing cut off, every control 44 px`,async({note,shot})=>{
    layoutVerdict(await layouts(comm.page,'commissioner',shot),note);
  },{needs:['C1']});

  // ------------------------------------------------------------------------------------------- announcements
  const title=`SYNTHETIC G2 acceptance ${stamp}`;
  await step('A1','The commissioner posts an announcement; group sending stays off',async({note,shot})=>{
    const card=comm.page.locator('#poolAnnouncementsCard');
    await card.waitFor({state:'visible'});
    await comm.page.locator('[data-announce-title]').fill(title);
    await comm.page.locator('[data-announce-body]').fill('Synthetic acceptance message. It is withdrawn by the same run.');
    await comm.page.locator('[data-announce-submit]').click();
    const status=await shown(comm.page,'[data-announce-status]',/^Posted\. Everyone sees it on their pool page\. (?!Telling)/,30000);
    if(expectAlertsPaused)expect(status.endsWith(ALERTS_PAUSED),`after posting the page says "${status}", not that alerts are paused`);
    await comm.page.locator('[data-announce-list]').getByText(title).waitFor();
    note(status);
    await shot(comm.page,'posted');
  },{needs:['C1']});

  await step('P0','The participant opens the pool page',async({note,shot})=>{
    expect(part.who.sub!==comm.who.sub,'the participant and the commissioner are the same account');
    await part.page.goto(`${origin}/participant.html?pool=${encodeURIComponent(pool.slug)}`);
    await part.page.locator('#poolAlertsCard').waitFor({state:'visible',timeout:30000});
    note('the pool page and its alerts card are open');
    await shot(part.page,'pool');
  },{needs:['X0']});

  await step('A2','The participant sees the announcement on the pool page',async({note,shot})=>{
    await part.page.reload();
    await part.page.locator('#poolAlertsCard [data-alerts-list]').getByText(title).waitFor({timeout:30000});
    note('the announcement is listed on the participant page');
    await shot(part.page,'participant-sees');
  },{needs:['A1','P0']});

  await step('A3','The commissioner withdraws it, and the participant no longer sees it',async({note,shot})=>{
    const item=comm.page.locator('[data-announce-list] li').filter({hasText:title});
    await item.getByRole('button',{name:'Withdraw'}).click();
    await shown(comm.page,'[data-announce-status]',/^Withdrawn\. Members no longer see it/);
    await item.waitFor({state:'detached',timeout:20000});
    await part.page.reload();
    await part.page.locator('#poolAlertsCard').waitFor({state:'visible',timeout:30000});
    await panel.quiet(part.page);
    expect(await part.page.locator('#poolAlertsCard [data-alerts-list]').getByText(title).count()===0,'the participant still sees the withdrawn announcement');
    note('withdrawn on the commissioner page; gone from the participant page after a reload');
    await shot(part.page,'participant-withdrawn');
  },{needs:['A2']});

  await step('P1',`The participant page fits at ${widths.join(', ')} CSS px`,async({note,shot})=>{
    layoutVerdict(await layouts(part.page,'participant',shot,{openDetails:false}),note);
  },{needs:['P0']});

  // ---------------------------------------------------------------------------- isolation, then consent
  const outsiderCalls=()=>[
    ['pool_platform_commissioner_context',{p_pool_slug:pool.slug},'commissioner_required'],
    ['pool_platform_workspace_roster',{p_season_id:state.seasonId},'commissioner_required'],
    ['pool_platform_workspace_staff_context',{p_pool_id:state.poolId},'commissioner_required'],
    ['pool_platform_create_entry',{p_season_id:state.seasonId,p_entry_code:`X${stamp}`.slice(0,12),p_display_name:'Direct call'},'commissioner_required'],
    ['pool_platform_workspace_invite_staff',{p_pool_id:state.poolId,p_email:'outsider@acceptance.invalid',p_role:'viewer',p_expires_hours:168},'commissioner_required'],
    ['pool_platform_workspace_set_staff',{p_pool_id:state.poolId,p_user_id:null,p_email:'outsider@acceptance.invalid',p_role:'assistant',p_expected_revision:0},'commissioner_required'],
    ['pool_platform_workspace_accept_staff_invite',{p_invite_id:NEVER},'workspace_invite_unavailable']
  ];
  await step('I1',"Another tenant's commissioner can neither open, read nor write the pool",async({note,shot})=>{
    const subjects=[comm.who.sub,part.who.sub,out.who.sub];
    expect(new Set(subjects).size===subjects.length,'two of the roles were played by the same account');
    await openCommissionerPool(out.page,origin,pool);
    const said=await refusal(out.page,REFUSED_LINK);
    expect(await poolNotOpen(out.page,pool),'a part of the pool, or its name, is on the outsider page');
    const problems=await directCalls(out.page,outsiderCalls());
    expect(!problems.length,problems.join('; '));
    note(`page: ${said.split(': ')[0]} said the link is not available; the pool is neither open nor named; direct calls refused as for a pool that does not exist`);
    await shot(out.page,'refused');
  },{needs:['C1']});

  await step('S1','A pool role invitation (View only): the page says nothing is sent, and nothing is granted yet',async({note,shot})=>{
    const email=out.who.email;
    state.email=email;
    await openCommissionerPool(comm.page,origin,pool);
    await comm.page.locator('#workspaceStaffForm').waitFor({state:'visible'});
    // "Invite someone new by email" is the option with the empty value; anyone listed after it already holds a role.
    const staffPerson=comm.page.locator('#workspaceStaffPerson');
    if(await staffPerson.count())await staffPerson.selectOption('');
    await comm.page.locator('#workspaceStaffEmail').fill(email);
    await comm.page.locator('#workspaceStaffRole').selectOption('viewer');
    await comm.page.locator('#workspaceStaffPreview').click();
    await comm.page.locator('#workspaceStaffConfirm').click();
    const notice=await shown(comm.page,'#workspaceStaffNotice',/^Invitation created for /);
    const match=NOTHING_IS_SENT.exec(notice);
    expect(match&&match[1].toLowerCase()===email.toLowerCase(),'the notice is not exactly the reviewed "Nothing is sent" sentence for that address');
    const invites=await text(comm.page,'#workspaceStaffInvites');
    expect(/View only · Waiting for them to accept/.test(invites),'the invitation is not listed as waiting');
    expect(!(await comm.page.locator('#workspaceStaffList').isVisible())||!(await text(comm.page,'#workspaceStaffList')).toLowerCase().includes(email.toLowerCase()),
      'the person is listed as staff before accepting');
    const problems=await directCalls(out.page,outsiderCalls().filter(([name])=>name!=='pool_platform_workspace_accept_staff_invite'));
    expect(!problems.length,`before accepting, the invited account could already: ${problems.join('; ')}`);
    note('the reviewed "Nothing is sent" sentence, the invitation waiting, no role yet');
    await shot(comm.page,'invited');
  },{needs:['I1']});

  // ------------------------------------------------------------------------------------ consent, roles, revocation
  await step('S2','Only the invited person is offered it, sees no part of the pool before accepting, and accepts once',async({note,shot})=>{
    await openCommissionerPool(out.page,origin,pool);
    await out.page.locator('#myStaffInvites').getByText(pool.name).waitFor({timeout:30000});
    expect(!(await text(out.page,'#poolName')).includes(pool.name)||!(await visibleParts(out.page)).length,'the pool is open before the invitation is accepted');
    await shot(out.page,'offered');
    await out.page.getByRole('button',{name:`Accept the View only role in ${pool.name}`}).click();
    await shown(out.page,'#workspaceNotice',new RegExp(`^You now have the View only role in ${pool.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}\\.`));
    // An account that already had a pool of its own open stays on it; the person then opens the pool from its link.
    if(!(await text(out.page,'#poolName')).includes(pool.name))await openCommissionerPool(out.page,origin,pool);
    await shown(out.page,'#poolName',pool.name);
    await panel.quiet(out.page);
    expect(/View only$/.test(await text(out.page,'#workspacePoolMeta')),'the role shown is not View only');
    const links=await sectionLinks(out.page);
    expect(same(links,VIEWER_LINKS),`a viewer is shown ${JSON.stringify(links)}`);
    expect(await out.page.locator('[data-manage-entry]').count()===0,'a viewer is offered to manage an entry');
    const invites=await rpc(out.page,'pool_platform_workspace_my_staff_invites',{});
    expect(Array.isArray(invites.body)&&invites.body.length===0,'the accepted invitation is still offered');
    const problems=await directCalls(out.page,[
      ['pool_platform_create_entry',{p_season_id:state.seasonId,p_entry_code:`V${stamp}`.slice(0,12),p_display_name:'Direct call'},'commissioner_required'],
      ['pool_platform_workspace_set_staff',{p_pool_id:state.poolId,p_user_id:null,p_email:'outsider@acceptance.invalid',p_role:'assistant',p_expected_revision:0},'commissioner_required'],
      ['pool_platform_workspace_invite_staff',{p_pool_id:state.poolId,p_email:'outsider@acceptance.invalid',p_role:'viewer',p_expires_hours:168},'commissioner_required']]);
    expect(!problems.length,`a viewer could: ${problems.join('; ')}`);
    note('offered only the invitation, accepted it, View only: three sections, nothing to manage, writes refused');
    await shot(out.page,'viewer');
  },{needs:['S1']});

  // ------------------------------------------------------------------------------------ Roster assistant
  const changeRole=async(role,review)=>{
    await openCommissionerPool(comm.page,origin,pool);
    await comm.page.locator('#workspaceStaffForm').waitFor({state:'visible'});
    const select=comm.page.locator('#workspaceStaffPerson');
    const value=await select.evaluate((el,email)=>[...el.options].find(option=>option.textContent.toLowerCase().includes(email.toLowerCase()))?.value??null,state.email);
    expect(value,'the person is not offered in the staff form');
    await select.selectOption(value);
    await comm.page.locator('#workspaceStaffRole').selectOption(role);
    await comm.page.locator('#workspaceStaffPreview').click();
    await shown(comm.page,'#workspaceStaffReview',review);
    await comm.page.locator('#workspaceStaffConfirm').click();
  };
  const entryName=`SYNTHETIC G2 added ${stamp}`,corrected=`SYNTHETIC G2 corrected ${stamp}`,code=`G2${stamp}`.toUpperCase().slice(0,12);
  await step('R1','The commissioner makes it Roster assistant; that account adds and renames an entry with a reason',async({note,shot})=>{
    await changeRole('assistant',/View only → Roster assistant/);
    await shown(comm.page,'#workspaceStaffNotice',/./);
    await openCommissionerPool(out.page,origin,pool);
    await shown(out.page,'#workspacePoolMeta',/Roster assistant$/);
    const links=await sectionLinks(out.page);
    expect(same(links,ASSISTANT_LINKS),`a Roster assistant is shown ${JSON.stringify(links)}`);
    await out.page.locator('#newEntryCode').fill(code);
    await out.page.locator('#newEntryName').fill(entryName);
    await out.page.locator('#previewNewEntry').click();
    await out.page.locator('#confirmNewEntry').click();
    await shown(out.page,'#newEntryResult',new RegExp(`Entry ${code} created`));
    await openEntryEditor(out.page,entryName);
    await out.page.locator('#workspaceEntryName').fill(corrected);
    await out.page.locator('#workspaceEntryReason').fill('Synthetic acceptance: name corrected by the Roster assistant');
    await out.page.locator('#workspaceEntryPreview').click();
    await shown(out.page,'#workspaceEntryReview',new RegExp(`^Name: ${entryName} → ${corrected}\\.$`));
    await out.page.locator('#workspaceEntryConfirm').click();
    await shown(out.page,'#workspaceRosterNotice',/Participant entry updated/);
    await manageButton(out.page,corrected).waitFor();
    note(`added ${code} and renamed it with a reason`);
    await shot(out.page,'assistant');
  },{needs:['S2']});

  await step('R2','The Roster assistant issues a participant invitation for that entry and withdraws it',async({note,shot})=>{
    const entries=await rpc(out.page,'pool_platform_workspace_roster',{p_season_id:state.seasonId});
    const entry=(entries.body?.entries||[]).find(e=>e.display_name===corrected);
    expect(entry?.id,'the renamed entry is not in the roster the assistant reads');
    await out.page.locator('#inviteEntry').selectOption(entry.id);
    await out.page.locator('#inviteEmail').fill(`g2-acceptance-${stamp}@acceptance.invalid`);
    await out.page.locator('#createInvite').click();
    await shown(out.page,'#inviteResult',/Invitation ready for /);
    await openEntryEditor(out.page,corrected);
    await out.page.locator('#workspaceInviteRevoke').click();
    await out.page.locator('#workspaceInviteRevokeConfirm').click();
    await shown(out.page,'#workspaceRosterNotice',/Invitation revoked/);
    note('an invitation to a reserved .invalid address, issued and withdrawn');
    await shot(out.page,'invite-withdrawn');
  },{needs:['R1']});

  await step('R3','The Roster assistant cannot record a score or manage roles, in the page or by calling directly',async({note})=>{
    const hidden=await visibleParts(out.page,['finalResultAdmin','importCard','weekControlsCard','workspaceStaffForm','createPoolSetup','createSeasonSetup']);
    expect(!hidden.length,`offered: ${hidden.join(', ')}`);
    const problems=await directCalls(out.page,[
      ['pool_platform_attest_week_final_results_with_source',{p_week_id:NEVER,p_expected_revision:0,p_results:{},p_source_sha256:'b'.repeat(64),
        p_source_reference:'Direct call made by the acceptance run',p_correction_reason:null},['week_not_found','commissioner_required']],
      ['pool_platform_workspace_set_staff',{p_pool_id:state.poolId,p_user_id:null,p_email:'outsider@acceptance.invalid',p_role:'viewer',p_expected_revision:0},'commissioner_required'],
      ['pool_platform_workspace_invite_staff',{p_pool_id:state.poolId,p_email:'outsider@acceptance.invalid',p_role:'viewer',p_expires_hours:168},'commissioner_required'],
      ['pool_platform_workspace_staff_context',{p_pool_id:state.poolId},'commissioner_required']]);
    expect(!problems.length,problems.join('; '));
    note('scores, roles and the staff list are refused');
  },{needs:['R1']});

  // ------------------------------------------------------------------------------------------ revocation
  await step('V1',"The role is removed, and that account's open page loses the pool without a reload",async({note,shot})=>{
    await changeRole('none',/Roster assistant → No access\. This person will no longer be able to open this pool/);
    await shown(comm.page,'#workspaceStaffNotice',/Pool access removed/);
    await out.page.bringToFront();
    await out.page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    const said=await refusal(out.page,NO_ACCESS);
    expect(await poolNotOpen(out.page,pool),'the removed pool is still open or named on that page');
    expect(!(await out.page.locator('#entriesBody').innerText().catch(()=>'')).includes(corrected),"the removed pool's roster is left in the page");
    note(`the open page left the pool on its own, no reload by hand (${said.split(': ')[0]})`);
    await shot(out.page,'removed');
  },{needs:['R1']});

  await step('I2','Once removed, the account is refused again, as before the invitation',async({note})=>{
    await openCommissionerPool(out.page,origin,pool);
    await refusal(out.page,REFUSED_LINK);
    expect(await poolNotOpen(out.page,pool),'the removed account is shown the pool');
    expect(!(await out.page.locator('#myStaffInvitesCard').isVisible()),'the removed account is offered an invitation again');
    const problems=await directCalls(out.page,outsiderCalls());
    expect(!problems.length,problems.join('; '));
    note('page and direct calls refused');
  },{needs:['V1']});


  // ------------------------------------------------------------------------------------------- capacity
  await step('K1',capacity?`Capacity in "${capacity.name}": the 512th place is the last; inactive entries free a place, reactivating needs one`
    :'Capacity: no designated capacity season was given',async({note,shot})=>{
    if(!capacity)throw new Blocked('no designated capacity season');
    const counted=async()=>{
      const roster=await rpc(comm.page,'pool_platform_workspace_roster',{p_season_id:state.capacitySeason});
      expect(roster.status===200&&Array.isArray(roster.body?.entries),`roster: ${roster.message??roster.status}`);
      return roster.body.entries;
    };
    const isCounted=e=>['active','eliminated'].includes(e.status);
    const ctx=await rpc(comm.page,'pool_platform_commissioner_context',{p_pool_slug:capacity.slug});
    expect(ctx.status===200,`capacity pool context: ${ctx.message??ctx.status}`);
    state.capacitySeason=((ctx.body.seasons||[]).find(s=>s.status==='active')||ctx.body.seasons?.[0])?.id;
    let entries=await counted();
    const active=entries.filter(isCounted);
    if(active.length!==512)throw new Blocked(`the capacity season holds ${active.length} counted entries, not 512; it is left as it is`);
    // The fixture's own entry is paused and brought back; the place freed for good is the one an earlier run added, when
    // there is one, so that run after run the season keeps its fixture entries and one entry added by G2.
    // Only entries that are 'active' (not 'eliminated'): each is brought back to 'active', so nothing else changes.
    const usable=active.filter(e=>e.status==='active');
    const fixture=usable.filter(e=>!G2_ROOM_ENTRY.test(e.display_name));
    const paused=fixture[0];
    const freed=usable.find(e=>G2_ROOM_ENTRY.test(e.display_name))??fixture[1];
    expect(paused&&freed&&paused.id!==freed.id,'the capacity season has no two entries to use');
    await openCommissionerPool(comm.page,origin,capacity);
    await shown(comm.page,'#poolName',capacity.name);
    const add=async(entryCode,name)=>{
      await comm.page.locator('#newEntryCode').fill(entryCode);
      await comm.page.locator('#newEntryName').fill(name);
      await comm.page.locator('#previewNewEntry').click();
      await comm.page.locator('#confirmNewEntry').click();
    };
    const edit=async(name,status,reason)=>{
      await openEntryEditor(comm.page,name);
      await comm.page.locator('#workspaceEntryStatus').selectOption(status);
      await comm.page.locator('#workspaceEntryReason').fill(reason);
      await comm.page.locator('#workspaceEntryPreview').click();
      await comm.page.locator('#workspaceEntryConfirm').click();
    };
    // This run's own entries, by name (the roster gives no code): any that the season took although it was full are made
    // inactive again by the repair below.
    const overName=`SYNTHETIC G2 over ${stamp}`,directName=`SYNTHETIC G2 direct ${stamp}`,added=`SYNTHETIC G2 room ${stamp}`;
    let changed=false,finished=false;
    try{
      changed=true;
      await add(`K${stamp}`.toUpperCase().slice(0,12),overName);
      await shown(comm.page,'#newEntryError',FULL);
      const direct=await rpc(comm.page,'pool_platform_create_entry',{p_season_id:state.capacitySeason,p_entry_code:`D${stamp}`.toUpperCase().slice(0,12),p_display_name:directName});
      expect(direct.message==='entry_limit_reached',`a direct creation at 512 was answered ${direct.message??direct.status}`);
      await shot(comm.page,'full');
      await edit(paused.display_name,'inactive','Synthetic acceptance: make room');
      await shown(comm.page,'#workspaceRosterNotice',/Participant entry updated/);
      await add(`R${stamp}`.toUpperCase().slice(0,12),added);
      await shown(comm.page,'#newEntryResult',/created/);
      await edit(paused.display_name,'active','Synthetic acceptance: back without a place');
      await shown(comm.page,'#workspaceEntryError',FULL);
      if(await comm.page.locator('#workspaceEntryCancel').isVisible())await comm.page.locator('#workspaceEntryCancel').click();
      await edit(freed.display_name,'inactive','Synthetic acceptance: free a place');
      await shown(comm.page,'#workspaceRosterNotice',/Participant entry updated/);
      await edit(paused.display_name,'active','Synthetic acceptance: back with a place');
      await shown(comm.page,'#workspaceRosterNotice',/Participant entry updated/);
      entries=await counted();
      const now=entries.filter(isCounted).length;
      expect(now===512,`the season ends with ${now} counted entries, not 512`);
      finished=true;
      note(`refused at 512 (page and direct call); "${paused.display_name}" paused, "${added}" added, reactivation refused while full, "${freed.display_name}" paused, "${paused.display_name}" active again; 512 counted at the end`);
      await shot(comm.page,'after');
    }finally{
      // Stopped half-way: the season is put back at 512 counted entries, with the entries it began with, so the next run
      // can use it. Over 512 (the season took an entry while full: a finding above), this run's own entries are made
      // inactive again, the one taken while full first; under 512, the paused fixture entry is made active again.
      if(changed&&!finished){
        try{
          const setStatus=async(entry,status,reason)=>{
            const done=await rpc(comm.page,'pool_platform_workspace_update_entry',{p_season_id:state.capacitySeason,p_entry_id:entry.id,
              p_display_name:entry.display_name,p_status:status,p_expected_updated_at:entry.updated_at,p_reason:reason});
            note(done.status===200?`stopped half-way: "${entry.display_name}" made ${status}`:`stopped half-way, and "${entry.display_name}" could not be made ${status}: ${done.message??done.status}`);
          };
          let now=await counted();
          for(const name of [overName,directName,added]){
            if(now.filter(isCounted).length<=512)break;
            const ours=now.find(e=>e.display_name===name&&isCounted(e));
            if(ours){await setStatus(ours,'inactive','Synthetic acceptance: taken back after an interrupted check');now=await counted()}
          }
          const back=now.find(e=>e.id===paused.id);
          if(now.filter(isCounted).length<512&&back&&!isCounted(back)){await setStatus(back,'active','Synthetic acceptance: restored after an interrupted check');now=await counted()}
          note(`left with ${now.filter(isCounted).length} counted entries`);
        }catch(error){note(`stopped half-way, and the season could not be put back: ${firstLine(error)}`)}
      }
    }
  },{needs:['C1']});

  // ------------------------------------------------------------------------------------------- cleanup
  await step('X1','Nothing this run wrote is left behind: what a blocked or failed check did not undo is undone now',async({note})=>{
    const done=await clearLeftovers({announcement:title,entries:[entryName,corrected]});
    note(done.length?`undone now: ${done.join('; ')}`:'nothing was left behind');
  },{needs:['X0']});

  // --------------------------------------------------------------------------------------------- sign out
  await step('Z1','Every account signs out',async({note})=>{
    if(stopped)throw new Blocked('the run stopped at an identity mismatch: every window is left signed in, its session kept on the server as evidence; sign them out after looking');
    const windows=opened.filter(onSite);
    for(const page of [...windows].reverse()){if(await page.locator('#signOut').isVisible().catch(()=>false))await signOut(page)}
    for(const page of windows)expect(!(await whoAmI(page))?.sub,'a window is still signed in after signing out');
    note(`${windows.length} window(s), none signed in`);
  });

  const totals={pass:0,fail:0,blocked:0};
  for(const check of checks)totals[check.status.toLowerCase()]++;
  return{checks,totals};
}
