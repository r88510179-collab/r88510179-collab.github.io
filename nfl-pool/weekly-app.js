'use strict';

import {competitionRanks,ownershipShare,scoreEntry,tiebreakState} from './public-math.js?v=3';
import {PUBLIC_COLUMNS,FIRST_RULING_SEASON,contestIdFor,evaluateContestRulings,pickemSlotRuling,pickemSlotEffect,pickemEffectiveGame,rulesModel,isAbsenceEvidence} from './contest-rulings.js?v=2';

const NEON_AUTH_URL='https://ep-muddy-forest-au7eygkw.neonauth.c-10.us-east-1.aws.neon.tech/nfl_pool/auth';
const NEON_DATA_URL='https://ep-muddy-forest-au7eygkw.apirest.c-10.us-east-1.aws.neon.tech/nfl_pool/rest/v1';
const ESPN_SCOREBOARD='https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';
const TEAM_COLORS={ARI:'#97233F',ATL:'#A71930',BAL:'#241773',BUF:'#00338D',CAR:'#0085CA',CHI:'#0B162A',CIN:'#FB4F14',CLE:'#311D00',DAL:'#003594',DEN:'#FB4F14',DET:'#0076B6',GB:'#203731',HOU:'#03202F',IND:'#002C5F',JAX:'#006778',KC:'#E31837',LV:'#111',LAC:'#0080C6',LAR:'#003594',MIA:'#008E97',MIN:'#4F2683',NE:'#002244',NO:'#B3995D',NYG:'#0B2265',NYJ:'#125740',PHI:'#004C54',PIT:'#FFB612',SF:'#AA0000',SEA:'#002244',TB:'#D50A0A',TEN:'#4B92DB',WAS:'#5A1414'};
const ALIAS={JAC:'JAX',WSH:'WAS'};
const ESPN_LOGO_CODE={WAS:'wsh'};

let CFG=null,M=[],P=[],S=[],F=[],TIEBREAK_INDEX=0,G=[],gen=0,ctl=null,lastFetchedAt=null,anonToken=null,anonExpiresAt=0,anonRequest=null;
// HDC-12. NFL holds the NFL facts per game, exactly as the protected feed path (HDC-09/10/11) accepts them; G is the scoring
// view derived from those facts and the contest's confirmed rulings (pickemEffectiveGame): a void game scores nothing, a
// held game is never graded, every other game is its NFL fact. RULINGS is the validated contest dataset (null until the
// first load), SLOTS the ruling state of each game, LAST_EVENTS the raw feed used only to check an applied ruling against
// what the feed says now, and FEED_ISSUES the protected path's warnings by game.
let NFL=[],RULINGS=null,SLOTS=[],LAST_EVENTS=null,FEED_ISSUES=[];
// HDC-15. PUB is the identity of the published row CFG was installed from (season, week, revision, published_at), set in the
// same step as CFG, so the revision on screen is always the one being scored. PUB_STALE says why that publication could not
// be verified as the current one (null while it is), PUB_WEEKS is the last valid publication index (the selector's weeks)
// and SWITCH_ERROR is a chosen week that could not be loaded. refreshStartedAt and switching let a timer, a resume or a view
// change join a refresh that is already running instead of starting a second one.
let PUB=null,PUB_STALE=null,PUB_WEEKS=[],SWITCH_ERROR=null,refreshStartedAt=0,switching=false;
// Shareable cards (share-ui.js). SHARE_FEED is the outcome of the latest score refresh of the config on screen, kept with
// that config (cfg) so a week or revision installed since is never shared with the previous one's scores: fetchedAt is its
// last good feed (null until one arrives), failed says the latest refresh failed (FEED UNAVAILABLE), and incomplete,
// warnings and review are what the header's INCOMPLETE and UNDER REVIEW were set from. LAST_RACE is the group race
// render() last computed for the config on screen (home-dashboard.js summarises it; it is never computed again for that).
let SHARE_FEED=null,LAST_RACE=null,RACE_OF='';
// V1.3 mobile UX (picks-mobile.js): LAST_RULES is the Rules & rulings model render() last built for the config on screen (the
// collapsible card's summary and alerts are read from it with poolcenter:rules), and the Picks snapshot (poolcenter:picks) is
// built on request from the same M, P, G, NFL, SLOTS and field data render() draws. Both are presentation reads: nothing is
// graded, ranked or fetched for them.
let LAST_RULES=null;
// Season record (season-record.js): why the weekly pool data could not be loaded at boot ('' until then, and while it loads).
let BOOT_ERROR='';
// Home dashboard (home-dashboard.js): a poolcenter:update event says the Pick'em state behind the share snapshot may have
// changed (scores, a feed failure, a publication installed, verified or found stale, or boot failing), so the dashboard
// re-reads the snapshot. It carries no data: the snapshot is the only interface, read with poolcenter:share.
function announce(){
  if(typeof document.dispatchEvent!=='function')return;
  document.dispatchEvent(new CustomEvent('poolcenter:update',{detail:{contest:'pickem'}}));
  document.dispatchEvent(new CustomEvent('poolcenter:field',{detail:fieldDetail()}));
}
// What the full-field board (weekly-field.js) draws: the published week, with no name beyond the ones already on this page.
// settled: the publication and the rulings are verified. fed: the protected score feed is as well. They are told apart because
// the shared score channel can stand in for the feed, never for the pool. hold: why paths to first are withheld while a game
// waits for the pool. Such a game counts for nobody, and one the feed has halted, or the page cannot verify now (not listed, listed
// twice, contradicted), is not being played, whatever its last known state says: the same games the Live figure counts.
// For the cards under the race each game also carries what the Games grid shows of it and nothing ranks by: its kickoff, the
// clock of a game being played, and which one is the tiebreak game. begun: the NFL has started it, from the feed's own fact, so
// that a week whose games cannot be counted now (no rulings, a game on hold) is never said not to have started.
const begun=fact=>fact?.state==='in'||fact?.completed===true||(score(fact?.awayScore)??0)+(score(fact?.homeScore)??0)>0;
function fieldDetail(){
  if(!fieldAvailable()||!PUB)return null;
  const feed=SHARE_FEED?.cfg===CFG?SHARE_FEED:null,issues=FEED_ISSUES.filter(reportableIssue),halted=new Set(issues.filter(x=>x.halted===true).map(x=>x.i)),stopped=new Set(issues.map(x=>x.i));
  return{
    key:JSON.stringify([PUB.season,PUB.week,PUB.revision]),season:PUB.season,week:PUB.week,stamp:feed?.fetchedAt??null,
    settled:!PUB_STALE&&!rulingsUnavailable()&&!rulingsStale(),fed:!!feed?.fetchedAt&&!feed.failed&&issues.length===halted.size,
    hold:rulingsUnavailable()?'rulings unavailable':G.some((g,i)=>g.hold||halted.has(i))?'game on hold':G.some(g=>g.underReview)?'ruling under review':'',
    losses:true,designated:TIEBREAK_INDEX,
    games:G.map((g,i)=>{const live=g.state==='in'&&!g.hold&&!stopped.has(i);return{teams:M[i],home:score(g.homeScore),away:score(g.awayScore),live,
      final:g.completed&&!g.hold,void:g.void,hold:!!g.hold||halted.has(i),begun:begun(NFL[i]),kickoff:NFL[i]?.kickoff??null,clock:live&&!g.completed?String(g.detail||''):'',tiebreak:i===TIEBREAK_INDEX}}),
    entries:allCompetitionEntries().map((p,i)=>({
      id:i,mine:p._tracked,name:p._tracked?p.name:/^field-[0-9]{3,6}$/.test(p.id)?p.id:'Entry '+(i-P.length+1),
      guess:p.mnf,picks:p.picks.map((pick,j)=>pick===M[j][0]?'away':pick===M[j][1]?'home':null)
    }))
  };
}
const PUB_INDEX_COLUMNS='season,week,revision,published_at,status',PUB_ROW_COLUMNS='season,week,status,revision,published_at,config';
// The page shows fewer boxes than this file fills (the new screens draw from the scene). An id the page no longer has is
// answered with a spare element, made once in a document of its own that never loads or runs anything, so every write
// below still lands somewhere, no picture in it is ever fetched, and nothing of it is on the page.
const SPARES=new Map();let spareDoc;
function spare(id){
  if(spareDoc===undefined)spareDoc=document.implementation?.createHTMLDocument?.('')??null;
  if(!spareDoc)return null;
  let node=SPARES.get(id);if(!node){node=spareDoc.createElement('div');SPARES.set(id,node)}
  return node;
}
const $=id=>document.getElementById(id)??spare(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const norm=x=>ALIAS[x]||x;
const score=x=>{let n;if(typeof x==='string'){const v=x.trim();if(!v||!/^\d+$/.test(v))return null;n=Number(v)}else if(typeof x==='number')n=x;else return null;return Number.isFinite(n)&&Number.isInteger(n)&&n>=0?n:null};
// The five tabs, then the screens that open from one of them: each has a parent tab, which the tab bar keeps marked, and a
// back link to it at its top (index.html).
const VALID_VIEWS=new Set(['home','standings','games','picks','more','whatif','compare','season','report','rules','alerts','sheet','how','share','survivor']);
const VIEW_PARENT={whatif:'standings',compare:'picks',season:'more',report:'more',rules:'more',alerts:'more',sheet:'more',how:'more',share:'more',survivor:'more'};
const VIEW_TITLE={standings:'Standings',games:'Games',picks:'Picks',more:'More',whatif:'What if?',compare:'Compare',season:'Season',report:'Field Report',rules:'Rules and rulings',alerts:'Alerts',sheet:"This week's sheet",how:'How it works',share:'Share a picture',survivor:'Survivor'};
function currentView(){const q=new URLSearchParams(location.search).get('view');return VALID_VIEWS.has(q)?q:'standings'}
function setView(view,{push=false,scroll=true}={}){
  const next=VALID_VIEWS.has(view)?view:'home',previous=document.body.dataset.view;
  document.querySelectorAll('[data-view-panel]').forEach(panel=>{panel.hidden=panel.dataset.viewPanel!==next});
  const tab=VIEW_PARENT[next]||next;
  document.querySelectorAll('[data-view-target]').forEach(btn=>{if(btn.closest('.bottom-nav'))btn.setAttribute('aria-current',btn.dataset.viewTarget===tab?'page':'false')});
  document.body.dataset.view=next;
  document.title=next==='home'?'Pool Center':`Pool Center · ${VIEW_TITLE[next]}`;
  if(push){const u=new URL(location.href);u.searchParams.set('view',next);history.pushState({view:next},'',u)}
  if(scroll)window.scrollTo({top:0,behavior:'smooth'});
  // HDC-15: moving between Survivor and the Pick'em views hands the page to the other app, which refreshes once at once;
  // moving between Pick'em views changes nothing for Pick'em. While Survivor has the page, Pick'em does not refresh, so its
  // header says it is paused instead of keeping a LIVE it no longer maintains. Every change of view is announced
  // (poolcenter:viewchange): Survivor refreshes on it only when it has the page, or, bounded, when Home becomes active.
  if(VALID_VIEWS.has(previous)&&previous!==next){
    const crossing=(previous==='survivor')!==(next==='survivor');
    if(crossing&&next==='survivor'&&CFG)showPaused();
    document.dispatchEvent(new CustomEvent('poolcenter:viewchange',{detail:{view:next,previous}}));
    if(crossing)autoRefresh();
  }
}
function setupViewNavigation(){
  document.addEventListener('click',event=>{const hit=event.target.closest('[data-view-target]');if(!hit)return;event.preventDefault();setView(hit.dataset.viewTarget,{push:true})});
  window.addEventListener('popstate',()=>setView(currentView(),{push:false,scroll:false}));
  setView(currentView(),{push:false,scroll:false});
}

function jwtExpiry(token){try{const part=token.split('.')[1],json=atob(part.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(part.length/4)*4,'=')),exp=Number(JSON.parse(json)?.exp);return Number.isFinite(exp)?exp*1000:0}catch{return 0}}
// The token and the rules and rulings are read on every refresh, so neither may hold a refresh up: each request is
// abandoned after RULINGS_TIMEOUT_MS (a refresh then holds or keeps the rulings already verified) and retried next time.
const RULINGS_TIMEOUT_MS=15000;
// HDC-15: the score feed has the same limit (SCORE_FEED_TIMEOUT_MS, as in Survivor), so every request a refresh waits for is
// time-limited. A refresh waits for at most three of them one after another: the publication index, the row of a changed
// revision, then the score feed with the rules and rulings side by side. However slow the network, a refresh therefore
// settles within the sum of those three limits (45 s); one still running a second later has stalled (its time limits never
// fired, as in a page frozen in the background), and only then may a timer tick, a resume or a view change replace it.
const SCORE_FEED_TIMEOUT_MS=15000,STALL_MS=RULINGS_TIMEOUT_MS+RULINGS_TIMEOUT_MS+Math.max(SCORE_FEED_TIMEOUT_MS,RULINGS_TIMEOUT_MS)+1000;
async function anonymousToken(){if(anonToken&&Date.now()<anonExpiresAt-60000)return anonToken;if(!anonRequest){const c=new AbortController,t=setTimeout(()=>c.abort(),RULINGS_TIMEOUT_MS);anonRequest=fetch(`${NEON_AUTH_URL}/token/anonymous`,{cache:'no-store',headers:{Accept:'application/json'},signal:c.signal}).then(async r=>{if(!r.ok)throw new Error(`anonymous auth ${r.status}`);const j=await r.json();if(!j?.token)throw new Error('anonymous auth returned no token');anonToken=j.token;anonExpiresAt=jwtExpiry(anonToken)||Date.now()+5*60*1000;return anonToken}).finally(()=>{clearTimeout(t);anonRequest=null})}return anonRequest}
// HDC-12: read-only public load of the Pick'em contest, its policy history and the selected week's rulings. Only the public
// columns are requested (never created_by or admin_note); the pure evaluator validates what comes back.
async function loadRulings(signal){
  const c=new AbortController,abort=()=>c.abort(),t=setTimeout(abort,RULINGS_TIMEOUT_MS);
  if(signal){if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true})}
  const fail=new Promise((_,reject)=>c.signal.addEventListener('abort',()=>{const e=new Error(signal?.aborted?'Aborted':'rules and rulings timed out');e.name=signal?.aborted?'AbortError':'TimeoutError';reject(e)},{once:true}));
  try{
    const token=await Promise.race([anonymousToken(),fail]),headers={Authorization:`Bearer ${token}`,Accept:'application/json'},id=encodeURIComponent(contestIdFor(CFG.season,'pickem'));
    const get=async(table,columns,query)=>{
      const r=await Promise.race([fetch(`${NEON_DATA_URL}/${table}?select=${columns.join(',')}&${query}`,{cache:'no-store',headers,signal:c.signal}),fail]);
      if(!r.ok)throw new Error(`${table} ${r.status}`);
      const data=await Promise.race([r.json(),fail]);if(!Array.isArray(data))throw new Error(`${table} returned no rows`);return data;
    };
    const [contests,policies,rulings]=await Promise.all([
      get('nfl_contests',PUBLIC_COLUMNS.contests,`contest_id=eq.${id}`),
      get('nfl_contest_policies',PUBLIC_COLUMNS.policies,`contest_id=eq.${id}&order=revision.asc`),
      get('nfl_incident_rulings',PUBLIC_COLUMNS.rulings,`contest_id=eq.${id}&week=eq.${CFG.week}&order=chain_seq.asc`)
    ]);
    return{contests,policies,rulings};
  }finally{clearTimeout(t);signal?.removeEventListener?.('abort',abort)}
}
// HDC-15: one read of the Pick'em publication table, time-limited and abandoned with its refresh like the rules and rulings.
// A read that runs out of time fails as a timeout (the publication is then marked stale, or a chosen week reported as not
// loaded); one abandoned with its refresh fails as an abort. As for the score feed, the timeout is told apart by which signal
// fired, never by which rejection reached the race first.
async function readPublished(query,signal){
  const c=new AbortController,abort=()=>c.abort(),t=setTimeout(abort,RULINGS_TIMEOUT_MS);
  if(signal){if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true})}
  const fail=new Promise((_,reject)=>c.signal.addEventListener('abort',()=>{const e=new Error(signal?.aborted?'Aborted':'published week data timed out');e.name=signal?.aborted?'AbortError':'TimeoutError';reject(e)},{once:true}));
  try{
    const token=await Promise.race([anonymousToken(),fail]);
    const r=await Promise.race([fetch(`${NEON_DATA_URL}/nfl_pool_weeks?${query}`,{cache:'no-store',headers:{Authorization:`Bearer ${token}`,Accept:'application/json'},signal:c.signal}),fail]);
    if(!r.ok)throw new Error(`week data ${r.status}`);
    const data=await Promise.race([r.json(),fail]);if(!Array.isArray(data))throw new Error('week data is not a list');return data;
  }catch(e){if(c.signal.aborted&&!signal?.aborted){const x=new Error('published week data timed out');x.name='TimeoutError';throw x}throw e}
  finally{clearTimeout(t);signal?.removeEventListener?.('abort',abort)}
}
// The identity of a published row: a locked season and week at a whole revision of at least 1. Anything else is refused.
function publishedIdentity(x){
  if(!x||typeof x!=='object'||Array.isArray(x))throw new Error('a published row is malformed');
  const {season,week,revision,status,published_at:publishedAt=null}=x;
  if(!Number.isSafeInteger(season)||season<1||!Number.isSafeInteger(week)||week<1)throw new Error('a published row has no valid season and week');
  if(!Number.isSafeInteger(revision)||revision<1)throw new Error(`${season} Week ${week} has no valid revision`);
  if(status!=='locked')throw new Error(`${season} Week ${week} is not locked`);
  if(publishedAt!==null&&typeof publishedAt!=='string')throw new Error(`${season} Week ${week} has no valid publication time`);
  return{season,week,revision,publishedAt};
}
// The publication index: which weeks are published, at which revision. Identity columns only, never a config; a malformed or
// repeated week makes the whole index unusable, so no week is ever chosen from an ambiguous list.
async function loadPublicationIndex(signal){
  const seen=new Set();
  return(await readPublished(`select=${PUB_INDEX_COLUMNS}&status=eq.locked&order=season.asc,week.asc`,signal)).map(x=>{
    const id=publishedIdentity(x),key=`${id.season}-${id.week}`;
    if(seen.has(key))throw new Error(`${id.season} Week ${id.week} is listed more than once`);
    seen.add(key);return id;
  });
}
// The full published row of one week, accepted only when it is exactly that locked week, at the listed revision or a later
// one, and its config validates.
async function loadPublishedWeek(entry,signal){
  return acceptPublishedRow(await readPublished(`select=${PUB_ROW_COLUMNS}&season=eq.${entry.season}&week=eq.${entry.week}&status=eq.locked`,signal),entry);
}
function acceptPublishedRow(data,{season,week,revision}){
  if(!Array.isArray(data))throw new Error('week data is not a list');
  if(data.length!==1)throw new Error(data.length?`${season} Week ${week} came back more than once`:`${season} Week ${week} is not published`);
  const row=publishedIdentity(data[0]);
  if(row.season!==season||row.week!==week)throw new Error(`asked for ${season} Week ${week}, got ${row.season} Week ${row.week}`);
  if(row.revision<revision)throw new Error(`got revision ${row.revision}, older than the published revision ${revision}`);
  return{...row,config:validateConfig(data[0].config)};
}
function rulingsUnavailable(){return RULINGS!==null&&RULINGS.status==='hold'}
// Rulings verified earlier this session and kept because the latest load failed: still applied, and always shown as stale.
function rulingsStale(){return RULINGS?.stale===true}
// The ruling state of every game, then the scoring view. Before the first load (RULINGS null) nothing has been fetched,
// so every game is still the configured, ungraded one.
function deriveGames(){SLOTS=slotStates(RULINGS,CFG,M,LAST_EVENTS);G=scoringView(NFL,SLOTS)}
// The same two steps for any published week: the ruling state of each of its games (checked against that week's own raw
// feed), then its scoring view.
function slotStates(rulings,{season,week},matchups,events){return matchups.map(([away,home])=>{const ruling=rulings?pickemSlotRuling(rulings,{week,season,away,home,events}):{state:'none'};return{ruling,effect:pickemSlotEffect(ruling)}})}
const scoringView=(facts,slots)=>facts.map((game,i)=>pickemEffectiveGame(game,slots[i].effect));

// A tracked entry that proves no submission: the full pick list with every pick null, and a null tiebreak.
const isNoSubmission=(p,gameCount)=>Array.isArray(p?.pickNumbers)&&p.pickNumbers.length===gameCount&&p.pickNumbers.every(n=>n===null)&&p?.tiebreak===null;
function validateConfig(c){
  if(!c||c.schemaVersion!==1)throw new Error('Unsupported weekly data');
  if(!Number.isInteger(c.season)||!Number.isInteger(c.week))throw new Error('Invalid season/week');
  if(!Array.isArray(c.games)||c.games.length<1||c.games.length>18)throw new Error('Invalid game list');
  if(!Array.isArray(c.participants)||c.participants.length<2)throw new Error('Invalid participant list');
  if(!Number.isInteger(c.tiebreakGameIndex)||c.tiebreakGameIndex<0||c.tiebreakGameIndex>=c.games.length)throw new Error('Invalid tiebreak game');
  const numbers=new Map();
  c.games.forEach((g,i)=>{
    if(!g||typeof g.away!=='string'||typeof g.home!=='string')throw new Error(`Invalid game ${i+1}`);
    if(!Number.isInteger(g.awayNumber)||!Number.isInteger(g.homeNumber)||g.awayNumber===g.homeNumber)throw new Error(`Invalid pick numbers for game ${i+1}`);
    if(numbers.has(g.awayNumber)||numbers.has(g.homeNumber))throw new Error('Duplicate pick number');
    numbers.set(g.awayNumber,{i,team:norm(g.away)});numbers.set(g.homeNumber,{i,team:norm(g.home)});
  });
  const validateEntry=(p,label,tracked=false)=>{
    if(tracked&&typeof p?.displayName!=='string')throw new Error(`Invalid entry ${label}`);
    const trackedNoSubmission=tracked&&isNoSubmission(p,c.games.length);
    if(trackedNoSubmission)return;
    const geometryValidated=!tracked&&Number(c.fullFieldValidationVersion)>=3,validTiebreak=Number.isInteger(p?.tiebreak)||(geometryValidated&&p?.tiebreak===null);
    if(!Array.isArray(p?.pickNumbers)||p.pickNumbers.length!==c.games.length||!validTiebreak)throw new Error(`Invalid entry ${label}`);
    const seen=new Set();let noPicks=0;
    p.pickNumbers.forEach(n=>{if(!tracked&&n===0){noPicks++;return}const x=numbers.get(n);if(!x)throw new Error(`${label}: unknown pick ${n}`);if(seen.has(x.i))throw new Error(`${label}: multiple picks for game ${x.i+1}`);seen.add(x.i)});
    if(noPicks>(geometryValidated?c.games.length:1))throw new Error(`${label}: too many no-picks`);
    if(seen.size+noPicks!==c.games.length)throw new Error(`${label}: incomplete picks`);
  };
  c.participants.forEach(p=>validateEntry(p,p?.displayName||'tracked',true));
  if(c.fullFieldReady===true){
    if(!Array.isArray(c.fieldEntries)||!c.fieldEntries.length)throw new Error('Full-field ready requires anonymous entries');
    const ids=new Set(),allowed=['id','pickNumbers','tiebreak'].sort();
    c.fieldEntries.forEach((p,i)=>{
      if(!p||typeof p!=='object'||Array.isArray(p))throw new Error(`Invalid field entry ${i+1}`);
      const keys=Object.keys(p).sort();
      if(keys.length!==allowed.length||keys.some((k,ki)=>k!==allowed[ki]))throw new Error('Field entries may contain only id, pickNumbers, and tiebreak');
      if(typeof p.id!=='string'||!p.id||ids.has(p.id))throw new Error(`Invalid field entry ${i+1}`);
      ids.add(p.id);validateEntry(p,`field ${i+1}`);
    });
    const expected=c.participants.length+c.fieldEntries.length;
    if(c.competitionSize!==expected)throw new Error('Competition size mismatch');
    if(c.fullFieldEntryCount!==undefined&&c.fullFieldEntryCount!==c.fieldEntries.length)throw new Error('Full-field entry count mismatch');
  }
  return c;
}
// The config and the identity of the published row it came from are installed together, after validation, and everything
// derived from the previous config is reset (HDC-15: also a newer revision of the same week).
function applyConfig(c,publication){
  CFG=validateConfig(c);PUB=publication;PUB_STALE=null;M=CFG.games.map(g=>[norm(g.away),norm(g.home)]);
  const numberMap=pickNumberMap(CFG);
  const mapField=(p,fi)=>{const picks=p.pickNumbers.map((n,i)=>{const g=CFG.games[i];if(n===g.awayNumber)return norm(g.away);if(n===g.homeNumber)return norm(g.home);return null});return{name:null,id:p.id||`field-${fi+1}`,mnf:p.tiebreak,picks,pickNumbers:p.pickNumbers.slice()}};
  P=CFG.participants.map((p,pi)=>trackedEntry(p,p.id||String(pi),p.displayName,numberMap,M.length));
  // Only tracked entries that submitted picks take part in the group race while games remain.
  S=P.filter(p=>!p.noSubmission);
  F=(CFG.fieldEntries||[]).map(mapField);
  TIEBREAK_INDEX=CFG.tiebreakGameIndex;NFL=M.map(scheduledGame);
  RULINGS=null;LAST_EVENTS=null;FEED_ISSUES=[];LAST_RACE=null;LAST_RULES=null;deriveGames();renderStaticLabels();
}
// Each published pick number names one game and one team of a validated config.
function pickNumberMap(c){const numbers=new Map();c.games.forEach((g,i)=>{numbers.set(g.awayNumber,{i,team:norm(g.away)});numbers.set(g.homeNumber,{i,team:norm(g.home)})});return numbers}
// A tracked entry of a validated config: its pick (team, or null for no pick) in each game, in published order.
function trackedEntry(p,id,name,numberMap,gameCount){const picks=Array(gameCount).fill(null);p.pickNumbers.forEach(n=>{if(n===null)return;const hit=numberMap.get(n);if(hit)picks[hit.i]=hit.team});return{name,id,mnf:p.tiebreak,picks,pickNumbers:p.pickNumbers.slice(),noSubmission:isNoSubmission(p,gameCount)}}
// A published game before the feed has said anything about it.
const scheduledGame=([away,home])=>({away,home,state:'pre',completed:false,winner:null,awayScore:null,homeScore:null,detail:'Scheduled',eventId:null,kickoff:null});
function formatWeekDates(){
  const dates=(CFG.games||[]).map(g=>g.date||g.sourceDate).filter(Boolean).map(v=>new Date(`${String(v).slice(0,10)}T12:00:00Z`)).filter(d=>!Number.isNaN(d.valueOf()));
  if(!dates.length)return `${CFG.season} season`;const lo=new Date(Math.min(...dates)),hi=new Date(Math.max(...dates));const fmt=d=>d.toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});return lo.valueOf()===hi.valueOf()?`${fmt(lo)}, ${CFG.season}`:`${fmt(lo)}–${fmt(hi)}, ${CFG.season}`;
}
function tiebreakGuess(p){return Number.isInteger(p?.mnf)?String(p.mnf):'NO PICK'}
function tiebreakDiff(p,t){return t.final?(Number.isInteger(p?.mnf)?Math.abs(p.mnf-t.total):Number.POSITIVE_INFINITY):null}
// HDC-15: the week strip names the revision being scored and leads with a chosen week that could not be loaded. While the
// publication on screen cannot be verified as the current one, PUBLISHED DATA STALE takes the week's place at its start (the
// selector beside it names the week), so a phone's ellipsis never cuts the marker or the revision.
function weekLineText(){return`${SWITCH_ERROR?`WEEK ${SWITCH_ERROR.week} UNAVAILABLE · `:''}${PUB_STALE?'PUBLISHED DATA STALE':`Week ${CFG.week}`} · revision ${PUB.revision} · ${formatWeekDates()} · ${P.map(p=>p.name).join(' · ')}`}
function renderWeekLine(){if(CFG)$('weekLine').textContent=weekLineText()}
function renderStaticLabels(){
  $('weekLine').textContent=weekLineText();$('pulseWeek').textContent=`Week ${CFG.week}`;$('entryCount').textContent=fieldAvailable()?CFG.competitionSize:P.length;$('gameCount').textContent=M.length;$('finals').textContent=`0/${M.length}`;$('left').textContent=M.length;$('tbNote').textContent=`Tiebreak guesses: ${P.map(p=>`${p.name} ${tiebreakGuess(p)}`).join(' · ')}.`;$('footerRule').textContent=footerText();
}
// HDC-12: a voided tiebreak game means no tiebreak that week; another game is never chosen after the fact.
const tiebreakVoid=(games=G)=>games[TIEBREAK_INDEX]?.void===true;
function footerText(){const [a,h]=M[TIEBREAK_INDEX];return`Final NFL outcomes only · NFL ties = 1 loss for both picks · ${tiebreakVoid()?`${a}–${h} tiebreak game voided by commissioner ruling: no tiebreak this week.`:`${a}–${h} tiebreak activates when that game is final.`}${G.some(g=>g.void)?' VOID = removed from scoring by commissioner ruling.':''}${fieldAvailable()?' Full-field entries are stored without competitor names.':''}`}
function stats(p,games=G){return scoreEntry(p.picks,games)}
function tiebreak(games=G){return tiebreakState(games[TIEBREAK_INDEX])}
function rows(games=G){const t=tiebreak(games);return P.map((p,i)=>({...p,...stats(p,games),diff:tiebreakDiff(p,t),i})).sort((a,b)=>b.w-a.w||a.l-b.l||(t.final?a.diff-b.diff:0)||a.i-b.i)}
function topIndices(wins,t=tiebreak(),entries=P){const best=Math.max(...wins);let leaders=wins.map((w,i)=>w===best?i:-1).filter(i=>i>=0);if(t.final&&leaders.length>1){const bestDiff=Math.min(...leaders.map(i=>tiebreakDiff(entries[i],t)));leaders=leaders.filter(i=>tiebreakDiff(entries[i],t)===bestDiff)}return leaders}
function tiedWith(a,b,t=tiebreak()){return a.w===b.w&&a.l===b.l&&(!t.final||a.diff===b.diff)}
function fieldAvailable(){return CFG?.fullFieldReady===true&&Array.isArray(CFG?.fieldEntries)&&Number.isInteger(CFG?.competitionSize)&&CFG.competitionSize===P.length+F.length&&F.length>0}
function allCompetitionEntries(){return fieldAvailable()?[...P.map((p,i)=>({...p,_order:i,_tracked:true})),...F.map((p,i)=>({...p,_order:P.length+i,_tracked:false}))]:[]}
function sameFieldStanding(a,b,t){return !!a&&!!b&&a.w===b.w&&a.l===b.l&&(!t.final||a.diff===b.diff)}
// Ranking the whole field is the costly step, and in one refresh Home, the page status, the Field Report and the cards all
// ask about the same games. render() makes a new list of games every time, so an answer is kept for as long as its list is
// (RANKINGS, OUTLOOKS): it is worked out once for each state of the week and never carried into the next. Readers never write to it.
const RANKINGS=new WeakMap(),OUTLOOKS=new WeakMap();
function rankCompetition(games=G){
  if(!fieldAvailable())return null;
  const known=RANKINGS.get(games);if(known)return known;
  const t=tiebreak(games),all=allCompetitionEntries();
  const ranked=competitionRanks(all.map(p=>({...p,...stats(p,games),diff:tiebreakDiff(p,t)})),{tiebreakFinal:t.final});
  const ranking={rows:ranked,byId:new Map(ranked.map(p=>[p.id,p])),size:ranked.length,bestWins:ranked[0]?.w??0,t};
  RANKINGS.set(games,ranking);return ranking;
}
// Full-field eligibility is separate from the tracked-group race. A theoretical high score is not a win.
// Without a verified score/ruling/publication snapshot, do not display a first-place projection.
function fullFieldProjectionVerified(){
  const feed=SHARE_FEED?.cfg===CFG?SHARE_FEED:null;
  return !!feed?.fetchedAt&&!feed.failed&&!PUB_STALE&&!rulingsUnavailable()&&!rulingsStale()&&
    !FEED_ISSUES.some(reportableIssue)&&
    !SLOTS.some(slot=>slot?.effect?.kind==='hold'||!!slot?.effect?.underReview);
}
function fieldSnapshot(games=G){
  const base=rankCompetition(games);if(!base)return null;
  const reliable=fullFieldProjectionVerified(),known=OUTLOOKS.get(games);if(known?.reliable===reliable)return known;
  const t=tiebreak(games),allFinal=games.every(g=>g.completed),metrics=new Map();
  for(const p of P){
    const current=base.byId.get(p.id);
    let ceilingRank=null,ceilingTieCount=0,maxWins=null,outlook='UNVERIFIED';
    if(p.noSubmission){outlook='NO SUBMISSION'}
    else if(reliable){
      // A missing pick cannot earn a win. A completed tie cannot earn either side a win.
      maxWins=current.w+games.reduce((n,g,i)=>n+(!g.completed&&p.picks[i]!==null?1:0),0);
      // The favorable-outcome simulation scores *all* published competitors, not the tracked four.
      // Null picks use a hypothetical NFL tie (zero wins), never a fictitious selected winner.
      const ceilingGames=games.map((g,i)=>g.completed?g:{...g,state:'post',completed:true,winner:p.picks[i],awayScore:null,homeScore:null,detail:'Best-case simulation'});
      const best=rankCompetition(ceilingGames)?.byId.get(p.id)||current;
      ceilingRank=best.rank;ceilingTieCount=best.tieCount;
      if(maxWins<base.bestWins||best.rank>1)outlook='ELIMINATED';
      else if(!t.final&&!tiebreakVoid(games)&&best.tieCount>1)outlook='TIEBREAK UNKNOWN';
      else outlook=allFinal?'FIELD WINNER':'FIRST POSSIBLE';
    }
    metrics.set(p.id,{
      rank:current.rank,tieCount:current.tieCount,
      topPercent:Math.max(1,Math.ceil(current.rank/base.size*100)),
      behind:Math.max(0,base.bestWins-current.w),
      ceilingRank,ceilingTieCount,maxWins,outlook,
      aliveForFirst:outlook==='FIRST POSSIBLE'||outlook==='FIELD WINNER'
    });
  }
  const outlooks={...base,metrics,reliable};OUTLOOKS.set(games,outlooks);return outlooks;
}
function fieldRankLabel(metric){if(!metric)return'—';return`${metric.tieCount>1?'T-':'#'}${metric.rank}`}
function ceilingRankLabel(metric){if(!metric||metric.ceilingRank===null)return'—';return`${metric.ceilingTieCount>1?'T-':'#'}${metric.ceilingRank}`}
function fullFieldOutlookLabel(metric){
  if(!metric)return'—';
  if(metric.outlook==='NO SUBMISSION')return'NO PICKS';
  if(metric.outlook==='UNVERIFIED')return'NOT VERIFIED';
  if(metric.outlook==='ELIMINATED')return'ELIMINATED';
  if(metric.outlook==='TIEBREAK UNKNOWN')return'TB PENDING';
  if(metric.outlook==='FIELD WINNER')return'FIELD WINNER';
  return'1ST POSSIBLE';
}
function fullFieldOutlookDetail(metric){
  if(!metric)return'';
  if(metric.outlook==='NO SUBMISSION')return'No picks submitted';
  if(metric.outlook==='UNVERIFIED')return'Awaiting verified scores, rulings and publication';
  const best=ceilingRankLabel(metric);
  if(metric.outlook==='ELIMINATED')return`Max ${metric.maxWins} wins · best-case rank ${best}`;
  if(metric.outlook==='TIEBREAK UNKNOWN')return`Best-case rank ${best} · tiebreak not projected`;
  if(metric.outlook==='FIELD WINNER')return`Final field rank ${best}`;
  return`Best-case rank ${best} · max ${metric.maxWins} wins`;
}
// The group leader's sentence says two facts in one notation (#N): where the leader stands in the full field, and the best
// place it can still reach. It used to say first place three ways (Top %, "at the field lead", 1ST POSSIBLE with a best-case
// rank). A word is kept only where it says what a rank does not: out of first place, tiebreak not yet known, the final
// winner, nothing verified. The Standings table still has its own columns for all of these.
function outlookPhrase(metric){
  const best=ceilingRankLabel(metric);
  switch(metric.outlook){
    case'NO SUBMISSION':return'no picks submitted';
    case'UNVERIFIED':return'NOT VERIFIED · awaiting verified scores, rulings and publication';
    case'ELIMINATED':return`ELIMINATED · max ${metric.maxWins} wins, best case ${best}`;
    case'TIEBREAK UNKNOWN':return`TB PENDING · best case ${best}, tiebreak not projected`;
    case'FIELD WINNER':return'FIELD WINNER';
    default:return`best case ${best} · up to ${metric.maxWins} wins`;
  }
}
function fieldShare(gameIndex,team){
  if(!fieldAvailable())return null;
  return ownershipShare(allCompetitionEntries(),gameIndex,team,M[gameIndex]||[]);
}
function fieldShareText(gameIndex,team){
  const share=fieldShare(gameIndex,team);if(!share)return'';
  return`${share.pct}% of field`;
}
function fieldShareClass(gameIndex,team){const share=fieldShare(gameIndex,team);return share&&share.pct<=35?' contrarian':''}
function gameIndexForTeam(team){return M.findIndex(([a,h])=>a===team||h===team)}
function state(g){return g.void?'VOID':g.hold?'HOLD':g.completed?(g.winner?'FINAL':'FINAL TIE'):g.state==='in'?(g.detail||'LIVE'):(g.detail||'SCHEDULED')}
// The winners of a resolved week. Only entries that submitted picks can win while any did (an entry that proved no
// submission is never a co-winner, which an all-void week would otherwise allow); with none, every tracked entry, as before.
function finalWinnerIndices(games,t){
  if(!S.length)return topIndices(P.map(p=>stats(p,games).w),t);
  return topIndices(S.map(p=>stats(p,games).w),t,S).map(si=>P.indexOf(S[si]));
}
function teamLogoUrl(t){const team=norm(String(t||'').toUpperCase()),code=ESPN_LOGO_CODE[team]||team.toLowerCase();return`https://a.espncdn.com/i/teamlogos/nfl/500/${encodeURIComponent(code)}.png`}
function badge(t,size=''){const team=norm(String(t||'').toUpperCase());return`<span class="badge${size?` ${size}`:''}" style="--tc:${TEAM_COLORS[team]||'#33465f'}" aria-hidden="true"><span class="badge-fallback">${esc(team)}</span>${team?`<img class="team-logo" src="${teamLogoUrl(team)}" alt="" loading="lazy" decoding="async" onerror="this.hidden=true">`:''}</span>`}
function pickTeam(t){if(!t)return'<span class="pick-team no-pick"><span>NO PICK</span></span>';const team=norm(String(t).toUpperCase());return`<span class="pick-team">${badge(team,'mini')}<span>${esc(team)}</span></span>`}
function swingIndexes(unfinishedOnly=false,games=G){return M.map((_,i)=>i).filter(i=>new Set(S.map(p=>p.picks[i])).size>1&&(!unfinishedOnly||!games[i].completed))}
function raceStatus(games=G){
  const unfinished=games.map((g,i)=>!g.completed?i:-1).filter(i=>i>=0),swings=swingIndexes(true,games),t=tiebreak(games);
  if(!unfinished.length){const base=P.map(p=>stats(p,games).w),winners=finalWinnerIndices(games,t),co=winners.length>1,coNote=tiebreakVoid(games)?'Co-winner · no tiebreak (tiebreak game void)':'Co-winner · exact tiebreak tied';return{outcomes:1,racePaths:1,items:P.map((p,i)=>({name:p.name,status:winners.includes(i)?'WINNER':'OUT',ceiling:base[i],roots:[],topPaths:winners.includes(i)?1:0,note:winners.includes(i)?(co?coNote:'Pool winner'):'Slate complete'}))}}
  // While games remain the race is run over the submitters alone, exactly as if no-submission entries were not tracked. A
  // no-submission entry has no possible picks: it is OUT, with no ceiling and no rooting chips.
  const outcomes=3**unfinished.length,noPicks=p=>({name:p.name,status:'OUT',ceiling:null,roots:[],topPaths:0,note:'No picks submitted'});
  if(!S.length)return{outcomes,racePaths:1,items:P.map(noPicks)};
  const base=S.map(p=>stats(p,games).w),ceiling=base.map(w=>w+unfinished.length);
  // Every reachable set of win totals is held as one number, with a base-19 digit for each submitter (a week has at most 18
  // games), so a result adds the same amount to all of them. This runs for every impact on the Swing Games list, and text
  // keys took half of a slow phone's first draw. Past 12 submitters the digits no longer fit a plain number: a BigInt has them.
  const whole=S.length>12?BigInt:Number,radix=whole(19),digits=S.map((_,si)=>radix**whole(si)),pack=wins=>wins.reduce((key,w,si)=>key+whole(w)*digits[si],whole(0));
  const unpack=key=>digits.map(()=>{const w=key%radix;key=(key-w)/radix;return Number(w)});
  let states=new Map([[pack(base),1]]);
  for(const gi of swings){
    const next=new Map(),gains=[whole(0),...M[gi].map(winner=>pack(S.map(p=>p.picks[gi]===winner?1:0)))];
    for(const [key,count] of states)for(const gain of gains)next.set(key+gain,(next.get(key+gain)||0)+count);
    states=next;
  }
  const canTop=Array(S.length).fill(false),clinched=Array(S.length).fill(true),topPaths=Array(S.length).fill(0);
  for(const [key,count] of states){const wins=unpack(key),leaders=topIndices(wins,t,S);leaders.forEach(si=>{canTop[si]=true;topPaths[si]+=count});for(let si=0;si<S.length;si++)if(!(leaders.length===1&&leaders[0]===si))clinched[si]=false}
  const contenders=S.map((_,i)=>canTop[i]?i:-1).filter(i=>i>=0),activeSwings=swings.filter(gi=>new Set(contenders.map(si=>S[si].picks[gi])).size>1),racePaths=3**activeSwings.length;
  const items=new Map(S.map((p,i)=>{const status=clinched[i]?'CLINCHED':canTop[i]?'ALIVE':'OUT',roots=status==='OUT'?[]:activeSwings.map(gi=>p.picks[gi]);return[p,{name:p.name,status,ceiling:ceiling[i],roots,topPaths:topPaths[i],note:status==='CLINCHED'?'Sole pool win guaranteed':status==='OUT'?'Cannot finish first':`Ceiling ${ceiling[i]} wins`}]}));
  return{outcomes,racePaths,items:P.map(p=>items.get(p)||noPicks(p))};
}
// The group race of the games on screen, kept from one refresh to the next while nothing it is made of has changed: which games
// are over, who won them, what the pool made of them, and every score (the tiebreak reads one). Before kickoff that is every
// refresh, and there it is the costliest step of one by far. A game's clock is no part of it. A new config starts from nothing
// (applyConfig), so the entries and their picks are always the ones it was worked out for, and what was worked out for a
// race (IMPACTS) stays with it.
function raceNow(){
  const of=JSON.stringify(G.map(g=>[g.state,g.completed,g.winner,g.void,g.hold,g.awayScore,g.homeScore]));
  if(!LAST_RACE||of!==RACE_OF){LAST_RACE=raceStatus();RACE_OF=of}
  return LAST_RACE;
}
function renderRace(race){
  $('scenarioCount').textContent=race.outcomes===1?'Final':`${race.outcomes.toLocaleString()} outcomes · ${race.racePaths.toLocaleString()} race ${race.racePaths===1?'path':'paths'}`;
  $('raceList').innerHTML=race.items.map(x=>`<div class="race-row"><div class="race-copy"><div class="race-name">${esc(x.name)}</div><div class="race-sub">${esc(x.note)}</div></div><span class="status-pill ${x.status.toLowerCase()}">${x.status}</span><div class="rooting">${x.roots.length?x.roots.map(t=>{const gi=gameIndexForTeam(t),share=gi>=0?fieldShare(gi,t):null;return`<span class="root-chip${share&&share.pct<=35?' contrarian':''}">${badge(t,'tiny')}${esc(t)}${share?`<span class="field-pct">${share.pct}%</span>`:''}</span>`}).join(''):'<span class="race-sub">—</span>'}</div></div>`).join('');
}
function simulateGame(games,i,winner){return games.map((g,gi)=>gi===i?{...g,state:'post',completed:true,winner:winner||null,awayScore:null,homeScore:null,detail:winner?'Simulated final':'Simulated tie'}:{...g})}
function unknownTiebreakImpact(games,baseRace,before){const wins=S.map(p=>stats(p,games).w),best=Math.max(...wins),leaders=wins.map((w,i)=>w===best?i:-1).filter(i=>i>=0),leaderNames=leaders.map(i=>S[i].name),active=baseRace.items.filter(x=>x.status!=='OUT').map(x=>x.name),newlyOut=active.filter(name=>!leaderNames.includes(name));if(leaders.length===1){const sole=leaderNames[0];if(!['CLINCHED','WINNER'].includes(before.get(sole)))return`clinches ${sole} by record`;if(newlyOut.length)return`eliminates ${newlyOut.join(', ')} · ${sole} leads by record`;return`${sole} leads by record`}if(newlyOut.length)return`eliminates ${newlyOut.join(', ')} · tiebreak total decides ${leaderNames.join(', ')}`;return`tiebreak total decides ${leaderNames.join(', ')}`}
// One impact sentence per game, outcome and race. Each costs a simulation of every remaining game, and the same ones are
// asked for twice in a refresh (the Swing Games list that render() draws, then the Swing Games snapshot the board and the
// card read), so each is worked out once for the race it was asked about, and kept for as long as that race is
// (raceNow): a game that changes makes a new race, with nothing worked out yet.
const IMPACTS=new WeakMap();
function impactOnce(i,winner,race){
  if(!race||typeof race!=='object')return impactText(i,winner,race);
  let memo=IMPACTS.get(race);if(!memo){memo=new Map();IMPACTS.set(race,memo)}
  const key=`${i}|${winner??''}`;
  if(!memo.has(key))memo.set(key,impactText(i,winner,race));
  return memo.get(key);
}
function impactText(i,winner,baseRace){const games=simulateGame(G,i,winner),before=new Map(baseRace.items.map(x=>[x.name,x.status]));if(i===TIEBREAK_INDEX&&games.every(g=>g.completed)&&!tiebreak(games).final)return unknownTiebreakImpact(games,baseRace,before);const sim=raceStatus(games),after=new Map(sim.items.map(x=>[x.name,x.status])),clinched=P.filter(p=>['CLINCHED','WINNER'].includes(after.get(p.name))&&!['CLINCHED','WINNER'].includes(before.get(p.name))).map(p=>p.name),out=P.filter(p=>after.get(p.name)==='OUT'&&before.get(p.name)!=='OUT').map(p=>p.name);if(clinched.length)return`clinches ${clinched.join(', ')}`;if(out.length)return`eliminates ${out.join(', ')}`;const active=baseRace.items.filter(x=>x.status!=='OUT').map(x=>x.name);if(!winner)return active.length?`0 pts to all · ${active.length} contender${active.length===1?'':'s'} remain`:'0 pts to all';const helps=P.filter(p=>active.includes(p.name)&&p.picks[i]===winner).map(p=>p.name),hurts=P.filter(p=>active.includes(p.name)&&p.picks[i]!==winner).map(p=>p.name);return helps.length&&hurts.length?`helps ${helps.join(', ')} · hurts ${hurts.join(', ')}`:helps.length?`helps ${helps.join(', ')} · no active counterpick`:'no active-race leverage'}
function pickerNames(i,team,race){const status=new Map(race.items.map(x=>[x.name,x.status]));return P.filter(p=>p.picks[i]===team).map(p=>status.get(p.name)==='OUT'?`<span class="picker eliminated">${esc(p.name)} · OUT</span>`:`<span class="picker">${esc(p.name)}</span>`).join('<span class="sep"> · </span>')}
function renderSwings(race){
  const ids=swingIndexes(true);$('swingMeta').textContent=`${ids.length} left`;$('swingLeft').textContent=ids.length;
  if(!ids.length){$('swingList').innerHTML='<div class="empty">No swing games remain. The race is decided by finalized results and, if needed, the tiebreak.</div>';return}
  $('swingList').innerHTML=ids.map(i=>{
    const g=G[i],show=g.state==='in',as=score(g.awayScore),hs=score(g.homeScore),awayShare=fieldShare(i,g.away),homeShare=fieldShare(i,g.home);
    const awayField=awayShare?`<div class="field-share${awayShare.pct<=35?' contrarian':''}">${awayShare.pct}% of ${awayShare.total} entries</div>`:'';
    const homeField=homeShare?`<div class="field-share${homeShare.pct<=35?' contrarian':''}">${homeShare.pct}% of ${homeShare.total} entries</div>`:'';
    return`<div class="swing-item"><div class="swing-side"><div class="swing-team">${badge(g.away)} ${esc(g.away)}</div><div class="pickers">${pickerNames(i,g.away,race)}</div>${awayField}</div><div class="swing-mid"><div class="swing-state">${esc(state(g))}</div><div class="swing-score">${show?`${as??'—'}–${hs??'—'}`:'vs'}</div></div><div class="swing-side home"><div class="swing-team">${esc(g.home)} ${badge(g.home)}</div><div class="pickers">${pickerNames(i,g.home,race)}</div>${homeField}</div><div class="impact-grid"><div class="impact"><b>${esc(g.away)}</b> ${esc(impactOnce(i,g.away,race))}</div><div class="impact"><b>${esc(g.home)}</b> ${esc(impactOnce(i,g.home,race))}</div><div class="impact tie-impact"><b>TIE</b> ${esc(impactOnce(i,null,race))}</div></div></div>`;
  }).join('');
}
function gameOrder(){const rank=g=>g.state==='in'?0:!g.completed?1:2;return G.map((g,i)=>({g,i})).sort((a,b)=>rank(a.g)-rank(b.g)||a.i-b.i)}
// HDC-12: the participant-visible Rules & rulings card.
function rulesHtml(m){
  if(!m)return'<div class="empty">Loading contest rules and rulings…</div>';
  if(m.state!=='ready')return`<div class="rules-alert rules-${m.state}"><b>${esc(m.heading)}</b><p>${esc(m.text)}</p></div><p class="rules-confirm">${esc(m.confirmation)}</p>`;
  const policy=m.policy?`<div class="rules-block"><span class="rules-label">Halted-game policy</span><b>${esc(m.policy.name)}</b><small>Policy revision ${m.policy.revision} · in force from Week ${m.policy.effectiveWeek}</small><p>${esc(m.policy.text)}</p>${m.policy.publicNote?`<p class="rules-note">${esc(m.policy.publicNote)}</p>`:''}</div>`:'';
  const revisions=m.revisions.length>1?`<p class="rules-meta">Policy history: ${m.revisions.map(r=>`revision ${r.revision}, ${esc(r.name)}, from Week ${r.effectiveWeek}`).join(' · ')}</p>`:'';
  const incidents=m.incidents.length?m.incidents.map(x=>`<div class="rules-incident rules-${x.status.toLowerCase().replace(/\s+/g,'-')}"><div class="rules-incident-head"><b>Week ${x.week} · ${esc(x.matchup)}</b><span class="rules-status">${esc(x.status)}</span></div><p>${esc(x.detail)}</p>${x.review?`<p class="rules-review">${esc(x.review)}</p>`:''}${x.evidence?`<small>${esc(x.evidence)}</small>`:''}${x.history.length?`<ol class="rules-history">${x.history.map(h=>`<li>${esc(h.label)}${h.date?` · ${esc(h.date)}`:''}${h.note?` · ${esc(h.note)}`:''}</li>`).join('')}</ol>`:''}</div>`).join(''):`<div class="empty">${esc(m.empty)}</div>`;
  return`<div class="rules-grid"><div class="rules-block"><span class="rules-label">Contest</span><b>${esc(m.contestName)}</b><small>${esc(m.contestType)}</small></div>${policy}</div>${revisions}<p class="rules-confirm">${esc(m.confirmation)}</p>${m.stale?`<p class="rules-stale">${esc(m.stale)}</p>`:''}${incidents}`;
}
// A ruling's state as the card shows it: its published game's slot; withdrawn, which has no consequence anywhere; otherwise
// HOLD, because a ruling that matches no published game (another opponent, or no published team at all) is invalid here.
function cardSlot(x){
  const i=M.findIndex(([a,h])=>a===x.away&&h===x.home);
  if(i>=0)return SLOTS[i].ruling;
  if(x.state==='withdrawn')return{state:'withdrawn'};
  return{state:'hold',reason:M.some(([a,h])=>[a,h].some(t=>t===x.away||t===x.home))?'it does not match the published game':'it does not match a published game in this contest'};
}
function render(){
  if(!CFG)return;
  deriveGames();
  // HDC-12: a void game is resolved (complete, not remaining) but is not an NFL final; held games are not resolved.
  const nflFinals=G.filter(g=>g.completed&&!g.void).length,voids=G.filter(g=>g.void).length,onHold=rulingsUnavailable(),tbVoid=tiebreakVoid();
  const r=rows(),lead=r[0],f=nflFinals+voids,live=playingCount(),graded=nflFinals>0||f===M.length,t=tiebreak(),finalWinners=f===M.length?finalWinnerIndices(G,t):[],race=raceNow(),field=fieldSnapshot();
  let rank=1;
  const storedSubmitted=field?allCompetitionEntries().filter(p=>p.picks.some(Boolean)).length:0;
  $('fieldSummary').textContent=field?`${storedSubmitted} submitted · ${field.size-storedSubmitted} without picks · ${field.size} stored entries`:'Full-field data unavailable for this week.';
  $('fieldSummary').title=field?'Overall rank and Top % use stored entries; the organizer may list additional names without submitted picks that were not stored.':'';
  $('standings').innerHTML=r.map((p,i)=>{
    if(i&&!tiedWith(p,r[i-1],t))rank=i+1;
    const leadTie=tiedWith(p,lead,t),fm=field?.metrics.get(p.id),overall=fm?fieldRankLabel(fm):'—',back=fm?(fm.behind?fm.behind:'—'):'—',ceiling=fm?fullFieldOutlookLabel(fm):'—';
    const overallSub=fm?`<span class="standing-sub">Top ${fm.topPercent}% · ${fm.tieCount>1?`${fm.tieCount} tied`:'solo'}</span>`:'<span class="standing-sub">field unavailable</span>';
    const ceilingSub=fm?`<span class="standing-sub">${esc(fullFieldOutlookDetail(fm))}</span>`:'';
    const tb=Number.isInteger(p.mnf)?String(p.mnf):'—',tbDelta=Number.isFinite(p.diff)?`<span class="standing-sub">Δ ${p.diff}</span>`:'';return`<tr class="${leadTie?'leadrow':''}"><td>${rank}</td><td class="entry">${esc(p.name)}</td><td class="c"><span class="standing-overall">${overall}</span>${overallSub}</td><td class="c w">${p.w}</td><td class="c l">${p.l}</td><td class="c">${p.left}</td><td class="c">${back}</td><td class="c"><span class="standing-overall">${ceiling}</span>${ceilingSub}</td><td class="c">${tb}${tbDelta}</td></tr>`;
  }).join('');

  if($('homeStandings')){
    let hrank=1;
    $('homeStandings').innerHTML=r.map((p,i)=>{
      if(i&&!tiedWith(p,r[i-1],t))hrank=i+1;
      // Nothing is ranked until a game is final (the Group vs full pool box above says so): before then every entry is level
      // and could still finish first, so a rank, a share of the field and an outlook would claim what nothing has decided.
      const leadTie=tiedWith(p,lead,t),fm=graded?field?.metrics.get(p.id):null;
      const fieldHtml=fm?`<span class="home-field"><b>${fieldRankLabel(fm)} / ${field.size}</b><small>Top ${fm.topPercent}% · ${fm.behind?`${fm.behind} back`:'field lead'} · ${fullFieldOutlookLabel(fm)} · ${fullFieldOutlookDetail(fm)}</small></span>`:`<span class="home-left">${p.left} left</span>`;
      return`<div class="home-standing-row ${leadTie?'lead':''}"><span class="home-rank">${hrank}</span><span class="home-entry">${esc(p.name)}</span><span class="home-record">${p.w}–${p.l}</span>${fieldHtml}</div>`;
    }).join('');
  }

  const orderedGames=gameOrder();
  // A void or held game shows the NFL fact (scores where the feed has them) with the pool's ruling state, never a winner
  // and never FINAL TIE.
  const ruled=(g,i)=>{const fact=NFL[i],show=fact.state==='in'||fact.completed,as=score(fact.awayScore),hs=score(fact.homeScore);
    const label=g.void?`VOID · Commissioner ruling${g.underReview?' · UNDER REVIEW':''}`:`HOLD · ${SLOTS[i].effect.scope==='contest'?'Ruling data unavailable':'Ruling information unusable'}`;
    return`<div class="game ${g.void?`void${g.underReview?' review':''}`:'hold'}"><div class="team">${badge(g.away)}<span class="abbr">${esc(g.away)}</span>${show?`<span class="score">${as??'—'}</span>`:''}</div><div class="status">${esc(label)}</div><div class="team home">${show?`<span class="score">${hs??'—'}</span>`:''}<span class="abbr">${esc(g.home)}</span>${badge(g.home)}</div></div>`};
  const gameMarkup=(g,i)=>{if(g.void||g.hold)return ruled(g,i);const show=g.state==='in'||g.completed,cl=g.completed?(g.winner?'final':'final tie'):g.state==='in'?'live':'pre',as=score(g.awayScore),hs=score(g.homeScore);return`<div class="game ${cl}"><div class="team ${g.winner===g.away?'winner':''}">${badge(g.away)}<span class="abbr">${esc(g.away)}</span>${show?`<span class="score">${as??'—'}</span>`:''}</div><div class="status">${esc(state(g))}</div><div class="team home ${g.winner===g.home?'winner':''}">${show?`<span class="score">${hs??'—'}</span>`:''}<span class="abbr">${esc(g.home)}</span>${badge(g.home)}</div></div>`};
  $('gamegrid').innerHTML=orderedGames.map(({g,i})=>gameMarkup(g,i)).join('');
  if($('homeGamePreview'))$('homeGamePreview').innerHTML=orderedGames.slice(0,3).map(({g,i})=>gameMarkup(g,i)).join('');

  $('pickHead').innerHTML='<tr><th class="name">Entry</th>'+M.map(([a,h],i)=>{
    const away=fieldShare(i,a),home=fieldShare(i,h),ownership=away&&home?`<div class="matchup-ownership"><span>${away.pct}%</span><span>${home.pct}%</span></div>`:'';
    return`<th class="c matchup-head"><span class="matchup-team">${badge(a,'tiny')}${esc(a)}</span><span class="matchup-slash">/</span><span class="matchup-team">${badge(h,'tiny')}${esc(h)}</span>${ownership}</th>`;
  }).join('')+'</tr>';
  $('pickBody').innerHTML=P.map(p=>'<tr><td class="name">'+esc(p.name)+'</td>'+p.picks.map((pick,i)=>{const g=G[i];if(g.void||g.hold)return`<td class="c ${g.void?'void':'hold'}"><span class="pick-choice">${pickTeam(pick)}<span class="pick-result">${g.void?'VOID':'HOLD'}</span></span></td>`;const done=g.completed,ok=done&&g.winner&&pick===g.winner;return`<td class="c ${done?(ok?'ok':'bad'):'pending'}"><span class="pick-choice">${pickTeam(pick)}<span class="pick-result">${done?(ok?'✓':'✕'):''}</span></span></td>`}).join('')+'</tr>').join('');

  $('finals').textContent=voids?`${nflFinals}/${M.length} · ${voids} void`:`${nflFinals}/${M.length}`;$('liveCount').textContent=live;$('left').textContent=M.length-f;$('mnf').textContent=tbVoid?'VOID':t.total==null?'—':t.total+(t.final?'':'*');
  if(onHold){
    $('leaderKicker').textContent='ON HOLD';$('leaderName').textContent='Ruling data unavailable';$('leaderRecord').textContent='—';
    $('leaderNote').textContent='Standings are on hold: the contest rules and rulings could not be loaded or verified, so no game is graded from the NFL feed alone.';
  }else if(f===M.length&&finalWinners.length>1){
    $('leaderName').textContent=finalWinners.map(i=>P[i].name).join(' / ');$('leaderRecord').textContent=`${lead.w}–${lead.l}`;$('leaderKicker').textContent='Group co-winners';$('leaderNote').textContent=tbVoid?'Your tracked entries are tied. The tiebreak game was voided by commissioner ruling, so there is no tiebreak this week: tied leaders are co-winners.':'Your tracked entries are tied after the configured tiebreak.';
  }else{
    const tiedLeaders=lead?r.filter(x=>tiedWith(x,lead,t)):[],ties=tiedLeaders.length,fm=lead&&field?field.metrics.get(lead.id):null;
    $('leaderName').textContent=ties>1?tiedLeaders.map(x=>x.name).join(' / '):(lead?.name||'—');$('leaderRecord').textContent=lead?`${lead.w}–${lead.l}`:'0–0';$('leaderKicker').textContent=f===M.length?'Group winner':!graded&&ties>1?'Tracked entries':ties>1?'Tracked leaders':'Group leader';
    $('leaderNote').textContent=graded?(fm?`${live?'Final games only: ':''}${ties>1?`${ties} tracked entries tied · `:''}Overall ${fieldRankLabel(fm)} of ${field.size} · ${outlookPhrase(fm)}.`:ties>1&&!t.final?`${ties} tracked entries are tied${tbVoid?' and there is no tiebreak this week (tiebreak game void)':''}. Full-field data is not published for this week.`:`${nflFinals} of ${M.length} games are final${voids?` · ${voids} void by commissioner ruling`:''}. Full-field data is not published for this week.`):'No game is final yet. Standings count final results only.';
  }
  $('bestWins').textContent=field?.bestWins??lead?.w??0;
  const pc=Math.round(f/M.length*100);$('progressText').textContent=`${pc}%`;$('progressBar').style.width=`${pc}%`;
  $('tbNote').textContent=tbVoid?'Tiebreak game voided by commissioner ruling: no tiebreak this week. Standings use the scored record only, and tied leaders are co-winners.':t.final?`Tiebreak final total: ${t.total}. Tiebreak differences are active.`:`Tiebreak guesses: ${P.map(p=>`${p.name} ${tiebreakGuess(p)}`).join(' · ')}.`;
  $('footerRule').textContent=footerText();
  LAST_RULES=RULINGS?rulesModel(RULINGS,{week:CFG.week,slotState:cardSlot}):null;
  const rulesBox=$('pickemRules');
  if(rulesBox)rulesBox.innerHTML=rulesHtml(LAST_RULES);
  renderRace(race);renderSwings(race);
}
function warn(list,{hold=null,notes=[],stale=false}={}){const e=$('error');e.replaceChildren();const add=(cls,text)=>{const b=document.createElement('div');b.className=cls;b.textContent=text;e.appendChild(b)};if(list.length)add('error',`Some feed data was ignored to protect standings: ${list.join(' · ')}`);if(hold)add('error rules-hold-banner',`ON HOLD · Ruling data unavailable (${hold}). Standings are on hold until the contest rules and rulings load; no game is graded from the NFL feed alone.`);if(stale)add('notice rules-stale-banner','RULINGS STALE · The contest rules and rulings could not be refreshed just now. The rulings last verified on this page still apply until they load again.');if(notes.length)add('notice rules-review-banner',`UNDER REVIEW · ${notes.join(' · ')}`);if(PUB_STALE)add('notice publication-stale-banner',`PUBLISHED DATA STALE · ${PUB_STALE.reason}. The standings still use Week ${PUB.week} revision ${PUB.revision}, the last publication verified on this page, until the current one loads.`);if(SWITCH_ERROR)add('error week-switch-banner',`Unable to switch Pick'em week: ${SWITCH_ERROR.season} Week ${SWITCH_ERROR.week} could not be loaded (${SWITCH_ERROR.message}). Week ${PUB.week} stays on screen.`)}
// HDC-12: the warnings, hold and review notes for this refresh. A void game is resolved by its ruling, so its HDC-11
// "awaiting a pool ruling" warning no longer applies; every other HDC-09/10 warning stays, protection unchanged. A held game
// is ungraded and says why. A void the feed now contradicts stays applied and is UNDER REVIEW. Rulings kept from an earlier
// load are marked stale in the header and a notice. HDC-14: a game missing from this week's feed is resolved only by an
// applied, unreviewed VOID whose evidence is the commissioner's attestation of that absence; a missing game under any other
// ruling (or none) still warns.
const absenceResolves=slot=>slot?.effect.kind==='void'&&!slot.effect.underReview&&isAbsenceEvidence(slot.effect.incident?.evidence);
const reportableIssue=x=>reportableIn(SLOTS,x);
const reportableIn=(slots,x)=>!(x.halted&&slots[x.i]?.effect.kind==='void')&&!(x.missing&&absenceResolves(slots[x.i]));
function report(fetchedAt){
  const warnings=[],notes=[];
  for(const x of FEED_ISSUES)if(reportableIssue(x))warnings.push(x.text);
  SLOTS.forEach(({effect},i)=>{const [a,h]=M[i];if(effect.kind==='hold'&&effect.scope!=='contest')warnings.push(`${a}-${h}: ruling on hold (${effect.reason}), not graded`);if(effect.kind==='void'&&effect.underReview)notes.push(`${a}-${h}: VOID by commissioner ruling stays applied; ${effect.underReview}`)});
  const hold=rulingsUnavailable()?RULINGS.reason:null,stale=rulingsStale();
  warn(warnings,{hold,notes,stale});setSync(fetchedAt,warnings,{hold:!!hold,review:notes.length>0,stale});
}
function exactCompetitorPair(e){
  const competitions=Array.isArray(e?.competitions)?e.competitions:[];
  if(competitions.length!==1)return null;
  const competitors=Array.isArray(competitions[0]?.competitors)?competitions[0].competitors:[];
  if(competitors.length!==2)return null;
  const away=competitors.filter(x=>x?.homeAway==='away'),home=competitors.filter(x=>x?.homeAway==='home');
  if(away.length!==1||home.length!==1)return null;
  return{away:away[0],home:home[0]};
}
// A completed event is graded only when the final evidence the feed exposes agrees with it, exactly as survivor-math.js
// requires before Survivor resolves a pick: the event state is 'post'; a status name, where given, names a FINAL and no
// halted game; the competition status does not explicitly contradict the event; no winner flag claims a team that did
// not outscore its opponent. Absent evidence is compatible. A contradiction keeps the last verified game and warns.
const HALTED_STATUS=/CANCEL|POSTPON|SUSPEND|FORFEIT/i;
const nonFinalName=name=>name!==undefined&&name!==null&&(typeof name!=='string'||!/FINAL/i.test(name)||HALTED_STATUS.test(name));
function finalEvidenceIssue(e,away,home,as,hs){
  const type=e.status.type,comp=e.competitions[0].status?.type;
  if(type.state!=='post'||nonFinalName(type.name))return 'status';
  if(comp&&(comp.completed===false||(typeof comp.state==='string'&&comp.state!=='post')||nonFinalName(comp.name)))return 'status';
  if((away.winner===true&&!(as>hs))||(home.winner===true&&!(hs>as)))return 'winner flag';
  return null;
}
// HDC-11: an event that is not completed but whose status, at the event or competition level, explicitly names a halted game
// (canceled, postponed, suspended, forfeit) stays ungraded exactly as before. parseEvent also warns, naming the matchup and
// the status, so the sync label reads INCOMPLETE while the week awaits a pool ruling or official resolution. Absent or
// non-string names never halt a game, and a completed event is judged only as a final (finalEvidenceIssue).
function haltedStatus(e){for(const name of [e.status?.type?.name,e.competitions[0].status?.type?.name])if(typeof name==='string'&&HALTED_STATUS.test(name))return name;return null}
// V1.3: the verified event's own kickoff timestamp (the feed's date, in UTC) rides along with the NFL fact so the Picks view
// can group games by kickoff; it grades nothing, and without one the kickoff last verified for the game is kept.
const kickoffOf=(e,old)=>typeof e?.date==='string'&&Number.isFinite(Date.parse(e.date))?e.date:(old?.kickoff??null);
function parseEvent(e,a,h,old,tiebreakGame=false){const pair=exactCompetitorPair(e);if(!pair)return{game:old,warning:`${a}-${h}: malformed competitor data ignored`};const {away,home}=pair,st=e.status?.type?.state||'pre',done=e.status?.type?.completed===true,as=score(away.score),hs=score(home.score);if((st==='in'||done)&&(as===null||hs===null))return{game:old,warning:`${a}-${h}: invalid score ignored`};const issue=done?finalEvidenceIssue(e,away,home,as,hs):null;if(issue)return{game:old,warning:`${a}-${h}: final with contradictory ${issue} ignored`};const tied=done&&as===hs,halted=done?null:haltedStatus(e);return{halted:!!halted,haltedName:halted||null,game:{away:a,home:h,state:st,completed:done,winner:done&&!tied?(as>hs?a:h):null,awayScore:as,homeScore:hs,detail:String(e.status?.type?.shortDetail||e.status?.type?.detail||(done?(tied?'Final · Tie':'Final'):'Scheduled')),eventId:e.id?String(e.id):old.eventId,kickoff:kickoffOf(e,old)},warning:halted?`${a}-${h}: ${tiebreakGame?'tiebreak game':'game'} halted (${halted}), not graded; awaiting a pool ruling or official resolution`:null}}
function eventContextWarning(e,a,h,context=CFG){
  const season=e?.season?.year,seasonType=e?.season?.type,week=e?.week?.number;
  if(season!=null&&Number(season)!==context.season)return `${a}-${h}: feed season ${season} does not match ${context.season}`;
  if(seasonType!=null&&Number(seasonType)!==2)return `${a}-${h}: feed season type ${seasonType} is not regular season`;
  if(week!=null&&Number(week)!==context.week)return `${a}-${h}: feed week ${week} does not match ${context.week}`;
  return null;
}
function selectEvent(events,a,h,old,context=CFG){const q=events.filter(e=>{const c=e?.competitions?.[0],competitors=Array.isArray(c?.competitors)?c.competitors:[],x=competitors.find(v=>v?.homeAway==='away'),y=competitors.find(v=>v?.homeAway==='home');return norm(x?.team?.abbreviation)===a&&norm(y?.team?.abbreviation)===h});if(!q.length)return{event:null,warning:`${a}-${h}: expected game missing from feed`,missing:true};if(q.length!==1)return{event:null,warning:`${a}-${h}: duplicate events ignored`};const e=q[0],pair=exactCompetitorPair(e);if(!pair||norm(pair.away?.team?.abbreviation)!==a||norm(pair.home?.team?.abbreviation)!==h)return{event:null,warning:`${a}-${h}: malformed competitor data ignored`};const contextWarning=eventContextWarning(e,a,h,context);if(contextWarning)return{event:null,warning:contextWarning};if(old.eventId&&e.id&&String(e.id)!==String(old.eventId))return{event:null,warning:`${a}-${h}: event identity changed`};return{event:e,warning:null}}
// The protected feed path over one week's published games: each game is read from its own exact event, and on any problem
// the last verified game is kept and the problem reported.
function verifiedGames(events,matchups,facts,tiebreakIndex,context){const issues=[],next=matchups.map(([a,h],i)=>{const s=selectEvent(events,a,h,facts[i],context);if(s.warning)issues.push({i,text:s.warning,missing:s.missing===true});if(!s.event)return facts[i];const p=parseEvent(s.event,a,h,facts[i],i===tiebreakIndex);if(p.warning)issues.push({i,text:p.warning,halted:p.halted,name:p.haltedName});return p.game});return{next,issues}}
function ageSeconds(ts){const ms=Date.parse(ts);if(!Number.isFinite(ms))return null;const delta=Date.now()-ms;if(delta<-60000)return null;return Math.max(0,Math.floor(delta/1000))}
// HDC-15: published data that could not be verified is never presented as a clean feed: it takes the place of a clean
// feed's "Updated ..." (or DELAYED's) and rides along with every more serious state, which keeps its precedence.
// The line is about the feed only: how fresh it is and whether its data can be trusted. It never says what the games
// are doing, so a week that has not started, one being played and one that is over all read the same while the feed
// is fresh. Game status is said where games are (the grid, the Pick Board, the week's chip), in the same words.
const agoText=age=>age<5?'just now':age<60?`${age}s ago`:age<3600?`${Math.floor(age/60)}m ago`:`${Math.floor(age/3600)}h ago`;
function showPaused(){$('sync').textContent="PICK'EM PAUSED · refreshes on return";$('dot').style.background='var(--dim)'}
function setSync(fetchedAt,warnings=[],{hold=false,review=false,stale=false}={}){lastFetchedAt=typeof fetchedAt==='string'?fetchedAt:null;SHARE_FEED={cfg:CFG,fetchedAt:lastFetchedAt,failed:false,incomplete:warnings.length>0,warnings:warnings.length,review};if(document.body.dataset.view==='survivor'){showPaused();announce();return}const age=ageSeconds(lastFetchedAt),delayed=age===null||age>30,incomplete=warnings.length>0,published=PUB_STALE!==null,label=hold?'ON HOLD':incomplete?'INCOMPLETE':review?'UNDER REVIEW':published?'PUBLISHED DATA STALE':delayed?'DELAYED':'',ageText=age===null?'update time unknown':`Updated ${agoText(age)}`;$('sync').textContent=[label,published&&label!=='PUBLISHED DATA STALE'?'PUBLISHED DATA STALE':'',stale?'RULINGS STALE':'',ageText,warnings.length?`${warnings.length} warning${warnings.length===1?'':'s'}`:''].filter(Boolean).join(' · ');$('dot').style.background=hold?'var(--red)':incomplete||delayed||review||stale||published?'var(--gold)':'var(--green)';announce()}
// HDC-15: the score feed (headers and body) is time-limited and abandoned with its refresh, like the publication reads. One
// that runs out of time fails as a timeout, which the refresh reports as FEED UNAVAILABLE; one abandoned because a newer
// refresh or week took over fails as an abort, which update() reports nothing for. So a timeout is told apart by which
// signal fired, never by which rejection reached the race first.
async function feed(signal){
  const c=new AbortController,abort=()=>c.abort(),t=setTimeout(abort,SCORE_FEED_TIMEOUT_MS);
  if(signal){if(signal.aborted)abort();else signal.addEventListener('abort',abort,{once:true})}
  const fail=new Promise((_,reject)=>c.signal.addEventListener('abort',()=>{const e=new Error(signal?.aborted?'Aborted':'the score feed timed out');e.name=signal?.aborted?'AbortError':'TimeoutError';reject(e)},{once:true}));
  try{
    const url=`${ESPN_SCOREBOARD}?dates=${CFG.season}&seasontype=2&week=${CFG.week}&limit=100&_=${Date.now()}`,r=await Promise.race([fetch(url,{signal:c.signal,cache:'no-store',headers:{Accept:'application/json'}}),fail]);
    if(!r.ok)throw new Error(`ESPN ${r.status}`);
    const j=await Promise.race([r.json(),fail]);if(!j||!Array.isArray(j.events))throw new Error('invalid ESPN payload');
    return{fetchedAt:new Date().toISOString(),events:j.events};
  }catch(e){if(c.signal.aborted&&!signal?.aborted){const x=new Error('the score feed timed out');x.name='TimeoutError';throw x}throw e}
  finally{clearTimeout(t);signal?.removeEventListener?.('abort',abort)}
}
// Each refresh reads the scores and the contest's rules and rulings together. The protected feed path reads and writes
// only the NFL facts (NFL[i] is the last verified game and carries the event id the HDC-09 guard compares); the scoring
// view is derived again on every render. A rulings load that fails keeps rulings already verified this session, shown as
// RULINGS STALE; with none, the contest holds and nothing is graded from the NFL feed alone. HDC-15: it runs inside a refresh
// generation (refresh() or a week switch), which owns the abort controller and the REFRESH button.
async function update(id,signal){try{const [scores,rulings]=await Promise.allSettled([feed(signal),CFG.season<FIRST_RULING_SEASON?Promise.resolve(null):loadRulings(signal)]);if(id!==gen)return;if(rulings.status==='rejected')console.warn(rulings.reason);RULINGS=evaluateContestRulings({contestId:contestIdFor(CFG.season,'pickem'),contestType:'pickem',season:CFG.season,...(rulings.status==='fulfilled'?{data:rulings.value}:{error:rulings.reason}),previous:RULINGS});if(scores.status==='rejected')throw scores.reason;const j=scores.value,{next,issues}=verifiedGames(j.events,M,NFL,TIEBREAK_INDEX,CFG);if(id!==gen)return;NFL=next;LAST_EVENTS=j.events;FEED_ISSUES=issues;SHARE_FEED={cfg:CFG,fetchedAt:j.fetchedAt,failed:false,incomplete:false,warnings:0,review:false};render();report(j.fetchedAt)}catch(e){if(e?.name==='AbortError'||id!==gen)return;SHARE_FEED={...(SHARE_FEED?.cfg===CFG?SHARE_FEED:{cfg:CFG,fetchedAt:null,incomplete:false,warnings:0,review:false}),failed:true};render();const staleText=`${PUB_STALE?' · PUBLISHED DATA STALE':''}${rulingsStale()?' · RULINGS STALE':''}`;if(document.body.dataset.view==='survivor')showPaused();else{$('sync').textContent=lastFetchedAt?`FEED UNAVAILABLE${staleText} · last good ${ageSeconds(lastFetchedAt)??'?'}s ago`:`FEED UNAVAILABLE${staleText}`;$('dot').style.background='var(--red)'}warn(['Automatic score refresh failed. Existing results are preserved; tap REFRESH to retry.'],{hold:rulingsUnavailable()?RULINGS.reason:null,stale:rulingsStale()});announce()}}
// HDC-15. A full refresh: verify that the config on screen is still the published revision of its week (a newer revision is
// loaded and validated before it replaces it whole), then read the scores and the rules and rulings for whatever config is
// active. One generation covers both, so a later refresh or week switch supersedes all of it.
async function refresh({verify=true}={}){
  if(!CFG)return;
  const id=++gen;if(ctl)ctl.abort();const c=new AbortController;ctl=c;refreshStartedAt=Date.now();switching=false;
  $('refresh').disabled=true;$('sync').textContent='Updating…';
  try{if(verify)await verifyPublication(id,c.signal);if(id===gen)await update(id,c.signal)}
  finally{if(id===gen){$('refresh').disabled=false;if(ctl===c)ctl=null}}
}
// The index says which weeks are published and at which revision. An unchanged revision downloads nothing more; a changed one
// downloads that week's full row only. Anything that cannot be verified (the index or the row unavailable, malformed,
// ambiguous, not that week, or going backwards) leaves the last verified config on screen, marked PUBLISHED DATA STALE, and
// is retried by the next refresh.
async function verifyPublication(id,signal){
  let index,row;
  try{index=await loadPublicationIndex(signal)}
  catch(e){if(e?.name!=='AbortError'&&id===gen)markStale(`the published week list could not be checked (${e.message||e})`);return}
  if(id!==gen)return;
  const entry=index.find(x=>x.season===PUB.season&&x.week===PUB.week);
  if(!entry){markStale(`${PUB.season} Week ${PUB.week} is no longer listed as published`);return}
  if(entry.revision<PUB.revision){markStale(`the published revision went back from ${PUB.revision} to ${entry.revision}`);return}
  showWeeks(index);
  if(entry.revision===PUB.revision){markVerified();return}
  try{row=await loadPublishedWeek(entry,signal)}
  catch(e){if(e?.name!=='AbortError'&&id===gen)markStale(`revision ${entry.revision} is published but could not be loaded (${e.message||e})`);return}
  if(id===gen)installPublication(row);
}
function markStale(reason){PUB_STALE={reason};renderWeekLine();announce()}
function markVerified(){PUB_STALE=null;renderWeekLine();announce()}
// The selector lists the published weeks in the index's order; the week on screen stays selected, so a newly published week
// appears without moving the participant or the URL.
function showWeeks(index,selected=PUB){
  const key=x=>`${x.season}-${x.week}`,select=$('weekSelect');
  if(index.map(key).join()!==PUB_WEEKS.map(key).join()){select.innerHTML=index.map(x=>`<option value="${key(x)}">${x.season} · Week ${x.week}</option>`).join('');select.value=key(selected)}
  PUB_WEEKS=index;
}
// A validated row replaces the config on screen whole (the initial/choose path); it renders at once as one revision.
function installPublication(row){applyConfig(row.config,{season:row.season,week:row.week,revision:row.revision,publishedAt:row.publishedAt});warn([]);render();announce()}
// A chosen week replaces the week on screen only once its exact published row has loaded and validated. A failed load keeps
// the week on screen, puts the selector back, says so (until the next choice), and refreshes the week on screen as usual.
async function switchWeek(season,week){
  if(PUB&&season===PUB.season&&week===PUB.week){if(switching)void refresh();return}
  const id=++gen;if(ctl)ctl.abort();const c=new AbortController;ctl=c;refreshStartedAt=Date.now();switching=true;SWITCH_ERROR=null;
  $('refresh').disabled=true;if(CFG)$('sync').textContent='Updating…';
  try{
    let row;
    try{row=await loadPublishedWeek({season,week,revision:PUB_WEEKS.find(x=>x.season===season&&x.week===week)?.revision??1},c.signal)}
    catch(e){
      if(e?.name==='AbortError'||id!==gen)return;
      switching=false;console.warn(e);
      if(!CFG){$('error').innerHTML=`<div class="error">Unable to load weekly pool data: ${esc(e.message||String(e))}</div>`;return}
      $('weekSelect').value=`${PUB.season}-${PUB.week}`;SWITCH_ERROR={season,week,message:e.message||String(e)};renderWeekLine();
      // The refresh of the week on screen starts now, so the stall limit counts from here, as for any refresh.
      refreshStartedAt=Date.now();
      await verifyPublication(id,c.signal);if(id===gen)await update(id,c.signal);
      return;
    }
    if(id!==gen)return;
    switching=false;installPublication(row);
    const u=new URL(location.href);u.searchParams.set('season',String(season));u.searchParams.set('week',String(week));history.replaceState(history.state,'',u);
    await update(id,c.signal);
  }finally{if(id===gen){switching=false;$('refresh').disabled=false;if(ctl===c)ctl=null}}
}
// Timer refreshes, resume and view activation refresh only the active Pick'em view of a visible page, decided before any
// request is made, and join a refresh that is already running (unless it has outlived STALL_MS, the longest a refresh can
// take) instead of starting a second one.
function autoRefresh(){if(CFG&&document.visibilityState==='visible'&&document.body.dataset.view!=='survivor'&&!switching&&(!ctl||Date.now()-refreshStartedAt>=STALL_MS))void refresh()}
// HDC-15: boot reads the publication index, chooses the requested (or latest) week, and installs that week's full row once it
// has validated; the scores and the rules and rulings follow. The selector is filled from the index first, so another week
// can still be chosen if this one cannot be loaded; a week chosen while it loads takes the page over, and boot then installs
// and reports nothing.
async function loadWeeks(){
  // The anonymous token has its own time limit and is fetched first, so each boot read's limit is the read's alone: on a
  // slow network the token and the index read together could outlast one limit, and boot is not retried.
  await anonymousToken();
  const index=await loadPublicationIndex();if(!index.length)throw new Error('No published pool weeks found');
  const qs=new URLSearchParams(location.search),requested=Number(qs.get('week')),season=Number(qs.get('season'))||Math.max(...index.map(x=>x.season));let chosen=requested?index.find(x=>x.season===season&&x.week===requested):null;if(!chosen)chosen=index[index.length-1];
  const select=$('weekSelect');showWeeks(index,chosen);select.addEventListener('change',()=>{const [s,w]=select.value.split('-').map(Number);void switchWeek(s,w)});
  const bootGen=gen;let row;
  try{row=await loadPublishedWeek(chosen)}catch(e){if(gen!==bootGen)return;throw e}
  if(gen!==bootGen)return;
  applyConfig(row.config,{season:row.season,week:row.week,revision:row.revision,publishedAt:row.publishedAt});render();await refresh({verify:false});
}
// Shareable cards: share-ui.js asks for the standings on screen with a poolcenter:share event, answered at once with exactly
// what render() shows (the same rows in the same order, the same records, group ranks and full-field ranks, the same game
// counts) and the state of the feed, rulings and publication behind them. Public values only: the tracked entries' names,
// records and ranks and the field's size, never a field entry. Nothing is shared while a chosen week loads, or before the
// week on screen has scores from this page's own feed. home-dashboard.js reads the same snapshot (its Quick Overview and the
// collapsed summaries of Live Standings, Pool Status, Group Scenarios and Game Watch), so it also carries the group race
// render() computed (race: each tracked entry's status and note) and the game Game Watch leads with (spotlight: the first
// game in the page's own order, live first, with the NFL scores the page shows).
function spotlight(){
  const first=gameOrder()[0];if(!first)return null;
  const {g,i}=first,fact=g.void||g.hold?NFL[i]:g,show=fact.state==='in'||fact.completed;
  return{away:g.away,home:g.home,status:state(g),live:g.state==='in'&&!g.completed,final:g.completed===true,awayScore:show?score(fact.awayScore):null,homeScore:show?score(fact.homeScore):null};
}
function shareSnapshot(){
  if(!CFG||!PUB)return{ready:false,reason:"Pick'em standings have not loaded yet."};
  if(switching)return{ready:false,reason:'Another week is loading. Share again once it is on screen.'};
  const feed=SHARE_FEED?.cfg===CFG?SHARE_FEED:null;
  if(!feed||feed.fetchedAt===null)return{ready:false,reason:feed?.failed?'Scores for this week could not be loaded, so there are no standings to share yet.':'Scores for this week are still loading.'};
  const r=rows(),lead=r[0],t=tiebreak(),field=fieldSnapshot(),nflFinals=G.filter(g=>g.completed&&!g.void).length,voids=G.filter(g=>g.void).length;
  let rank=1;
  const entries=r.map((p,i)=>{
    if(i&&!tiedWith(p,r[i-1],t))rank=i+1;
    const fm=field?.metrics.get(p.id);
    return{name:p.name,w:p.w,l:p.l,left:p.left,groupRank:rank,leader:tiedWith(p,lead,t),noPicks:p.noSubmission===true,tiebreakDelta:Number.isFinite(p.diff)?p.diff:null,field:fm?{rank:fm.rank,tieCount:fm.tieCount,label:fieldRankLabel(fm),topPercent:fm.topPercent,behind:fm.behind}:null};
  });
  return{ready:true,contest:'pickem',season:PUB.season,week:PUB.week,revision:PUB.revision,
    // live is the feed's own count of games in progress, kept whole so nothing is lost. halted and unverified say how many
    // of those are not being played: the feed halted them, or the page reports another problem with them or holds them.
    // The page's Live figure (playingCount), Home and the cards all say those apart from the games being played.
    games:{total:M.length,final:nflFinals,void:voids,live:G.filter(g=>g.state==='in'&&!g.completed).length,remaining:M.length-nflFinals-voids,...stoppedCounts(),...unstartedFact(nflFinals,voids)},
    fieldSize:field?field.size:null,tiebreak:{final:t.final,void:tiebreakVoid()},entries,
    feed:{fetchedAt:feed.fetchedAt,failed:feed.failed,incomplete:feed.incomplete,warnings:feed.warnings,review:feed.review},
    hold:rulingsUnavailable(),rulingsStale:rulingsStale(),publishedStale:PUB_STALE!==null,
    race:LAST_RACE?{outcomes:LAST_RACE.outcomes,racePaths:LAST_RACE.racePaths,items:LAST_RACE.items.map(x=>({name:x.name,status:x.status,note:x.note}))}:null,spotlight:spotlight()};
}
// Swing Games shares the same verified, on-screen publication and score snapshot as Pick'em,
// plus only the publicly displayed tracked picks, field ownership percentages and rooting impacts.
function swingShareSnapshot(){
  const base=shareSnapshot();
  if(base.ready!==true)return base;
  if(!LAST_RACE)return{ready:false,reason:'Swing Games are updating. Share again in a moment.'};
  const statuses=new Map(LAST_RACE.items.map(x=>[x.name,x.status]));
  const side=(index,team)=>{
    const f=fieldShare(index,team);
    return{team,pickers:P.filter(p=>p.picks[index]===team).map(p=>({name:p.name,out:statuses.get(p.name)==='OUT'})),
      field:f?{pct:f.pct,total:f.total}:null,impact:impactOnce(index,team,LAST_RACE)};
  };
  // halted: the protected feed path reports this game as halted (suspended, postponed, canceled, forfeit). The page's own
  // grid markup is unchanged by that (HDC-11); the flag lets the Swing board and the card not draw a game that is
  // stopped in the colour of a game being played.
  // stopped: the page reports any problem with this game (a halt, or a fault in what the feed says about it) or holds
  // it: the two facts the Picks snapshot gives as issue and hold, so the card and the board cannot disagree.
  const halted=new Set(FEED_ISSUES.filter(x=>x.halted===true).map(x=>x.i)),troubled=new Set(FEED_ISSUES.filter(reportableIssue).map(x=>x.i));
  return{...base,contest:'swings',swingGames:swingIndexes(true).map(index=>{
    const g=G[index],live=g.state==='in';
    return{index,status:state(g),live,halted:halted.has(index),stopped:halted.has(index)||troubled.has(index)||!!g.hold,awayScore:live?score(g.awayScore):null,homeScore:live?score(g.homeScore):null,
      away:side(index,g.away),home:side(index,g.home),tieImpact:impactOnce(index,null,LAST_RACE)};
  })};
}
document.addEventListener('poolcenter:share',event=>{
  if(event?.detail?.contest==='pickem')event.detail.snapshot=shareSnapshot();
  if(event?.detail?.contest==='swings')event.detail.snapshot=swingShareSnapshot();
});
// Field insights (insights.js, swing-board.js): asked for with a poolcenter:insights event and answered at once from exactly the
// entries, games, rulings and feed state render() scores, under the share snapshot's own readiness rule (nothing before this
// page's own verified scores, nothing while a chosen week loads). Aggregates and tracked names only: how the stored field's
// win totals are spread, each side's ownership, the field's favorites against the finals, how each tracked entry's picks sit
// against the field, and, only while the full-field projection is verified (fullFieldProjectionVerified, the Standings
// outlook's own rule), where each tracked entry would rank if one open game went either way with every other game as it
// stands. Never a field entry, its id or one of its picks. Nothing is graded here: every grade is the table's own
// (pickGrade) and every rank is rankCompetition's, on the same scoring view G. A week without a published field, or with
// the contest's rulings on hold, answers with its identity and fieldSize null.
const CONTRARIAN_PCT=35;
// The Field Report and the Swing board both ask in the same refresh, so the answer is worked out once for the state
// render() last scored (its race, this page's feed state and the week on screen) and never kept across a refresh, a
// failed feed or a change of week. What each open game would do to the ranks is the costly part (two full rankings of the
// field per game), so each game's projection is worked out only when something reads it, and then once.
let INSIGHTS_MEMO=null;
function insightsSnapshot(){
  const m=INSIGHTS_MEMO;
  if(m&&LAST_RACE&&!switching&&m.race===LAST_RACE&&m.feed===SHARE_FEED&&m.cfg===CFG&&m.pub===PUB)return m.value;
  const value=insightsSnapshotNow();
  INSIGHTS_MEMO=value.ready===true&&LAST_RACE?{race:LAST_RACE,feed:SHARE_FEED,cfg:CFG,pub:PUB,value}:null;
  return value;
}
function insightsSnapshotNow(){
  const base=shareSnapshot();
  if(base.ready!==true)return base;
  const identity={ready:true,contest:'insights',season:base.season,week:base.week,revision:base.revision,games:base.games,feed:base.feed,hold:base.hold,rulingsStale:base.rulingsStale,publishedStale:base.publishedStale};
  const ranked=base.hold?null:rankCompetition();
  if(!ranked)return{...identity,fieldSize:null,verified:false};
  const verified=fullFieldProjectionVerified(),spread=new Map();
  for(const row of ranked.rows)spread.set(row.w,(spread.get(row.w)||0)+1);
  const place=x=>({rank:x.rank,tieCount:x.tieCount,label:fieldRankLabel(x)});
  const after=(i,winner)=>{const sim=rankCompetition(simulateGame(G,i,winner));return P.map(p=>({name:p.name,...place(sim.byId.get(p.id))}))};
  const share=(i,team)=>{const x=fieldShare(i,team);return x?{pct:x.pct,count:x.count,total:x.total}:null};
  const games=M.map(([away,home],i)=>{
    const g=G[i],open=!g.completed&&!g.hold&&!g.void,a=share(i,away),h=share(i,home);
    const game={index:i,away,home,kind:g.void?'void':g.hold?'hold':g.completed?(g.winner?'final':'tie'):g.state==='in'?'live':'upcoming',status:state(g),winner:g.winner||null,tiebreak:i===TIEBREAK_INDEX,
      ownership:a&&h?{away:a,home:h}:null,picks:P.map(p=>({name:p.name,team:p.picks[i]||null,result:pickGrade(p.picks[i],g)})),
      split:new Set(S.map(p=>p.picks[i])).size>1,swing:null};
    if(verified&&open){let projected=null;Object.defineProperty(game,'swing',{enumerable:true,get:()=>projected||(projected={away:after(i,away),home:after(i,home)})})}
    return game;
  });
  const decided=games.filter(g=>g.kind==='final'&&g.ownership&&g.ownership.away.pct!==g.ownership.home.pct);
  const favoritesWon=decided.filter(g=>g.winner===(g.ownership.away.pct>g.ownership.home.pct?g.away:g.home)).length;
  const entries=P.map(p=>{
    const row=ranked.byId.get(p.id),owned=games.map(g=>{const team=p.picks[g.index];return team&&g.ownership?{index:g.index,team,opponent:team===g.away?g.home:g.away,pct:(team===g.away?g.ownership.away:g.ownership.home).pct,result:pickGrade(team,G[g.index])}:null}).filter(Boolean);
    return{name:p.name,noPicks:p.noSubmission===true,w:row.w,l:row.l,...place(row),chalk:owned.length?Math.round(owned.reduce((n,x)=>n+x.pct,0)/owned.length):null,contrarian:owned.filter(x=>x.pct<=CONTRARIAN_PCT)};
  });
  return{...identity,fieldSize:ranked.size,verified,contrarianPct:CONTRARIAN_PCT,
    spread:[...spread].sort((a,b)=>b[0]-a[0]).map(([wins,count])=>({wins,count})),
    leaders:{wins:ranked.bestWins,count:ranked.rows.filter(x=>x.rank===1).length},
    favorites:{won:favoritesWon,lost:decided.length-favoritesWon},
    agreement:{total:M.length,split:games.filter(g=>g.split).length,splitOpen:games.filter(g=>g.split&&(g.kind==='live'||g.kind==='upcoming')).length},
    games,entries};
}
document.addEventListener('poolcenter:insights',event=>{if(event?.detail?.contest==='pickem')event.detail.snapshot=insightsSnapshot()});
// V1.3 mobile UX: picks-mobile.js asks for the Picks board with a poolcenter:picks event, answered at once with exactly what the
// comparison table shows for the config on screen: each published game in published order with the team facts the page draws
// (code, colour, logo), its kickoff (the verified event's own timestamp) and published date, its status as the Games grid states
// it (kind: void or hold by commissioner ruling, a verified final or tie, live, or upcoming), the verified scores it shows, the
// feed warning the page reports for it, the full-field ownership of each side when the field is published, and every tracked
// entry's pick with the grade the table gives it (correct, incorrect, tie: one loss for both picks, pending, void, hold).
// Nothing is graded here: every grade is the table's own rule on the same scoring view G. Tracked names only; never a field
// entry. Nothing is answered while a chosen week loads. The collapsible Rules & rulings card asks for the model render() last
// built with a poolcenter:rules event.
function teamFacts(code){const team=norm(String(code||'').toUpperCase());return{code:team,color:TEAM_COLORS[team]||'#33465f',logo:teamLogoUrl(team)}}
function pickGrade(pick,g){if(g.void)return'void';if(g.hold)return'hold';if(!g.completed)return'pending';if(!g.winner)return'tie';return pick===g.winner?'correct':'incorrect'}
// Of the games the feed describes as in progress: how many it has halted, and how many others the page reports a
// problem with or holds. Each is given only when there is one, so an ordinary week's snapshot is exactly as it was.
function stoppedCounts(){
  const halts=new Set(FEED_ISSUES.filter(x=>x.halted===true).map(x=>x.i)),troubled=new Set(FEED_ISSUES.filter(reportableIssue).map(x=>x.i));
  const playing=G.map((g,i)=>g.state==='in'&&!g.completed?i:-1).filter(i=>i>=0);
  const halted=playing.filter(i=>halts.has(i)).length,unverified=playing.filter(i=>!halts.has(i)&&(troubled.has(i)||!!G[i].hold)).length;
  return{...(halted?{halted}:{}),...(unverified?{unverified}:{})};
}
// The games being played right now: the ones the feed describes as in progress, less the ones it has halted and the ones the
// page reports a problem with or holds (stoppedCounts), which are said apart. The snapshots keep the feed's own count
// (games.live) beside those two counts, so nothing is lost; the page's Live figure is the games actually being played.
// A void does not say whether its game was played, so the counts alone would call a week "started" because of one (a game canceled
// and voided before the rest begin). Where the feed shows that no game has kicked off or finished, the share snapshot says so
// (started:false), and only then; without the key a void counts as a game decided.
function unstartedFact(nflFinals,voids){
  return voids>0&&nflFinals===0&&!G.some(g=>g.state==='in'&&!g.completed)&&!NFL.some(x=>x.state==='in'||x.completed)?{started:false}:{};
}
function playingCount(){const s=stoppedCounts();return Math.max(0,G.filter(g=>g.state==='in'&&!g.completed).length-(s.halted||0)-(s.unverified||0))}
// The word the feed gives a halted game, from the status name it used (a closed set: no feed text is shown), by game.
function haltedWords(){
  const word=name=>/POSTPON/i.test(name)?'Postponed':/SUSPEND/i.test(name)?'Suspended':/CANCEL/i.test(name)?'Canceled':/FORFEIT/i.test(name)?'Forfeit':'Halted';
  return new Map(FEED_ISSUES.filter(x=>x.halted===true&&reportableIssue(x)).map(x=>[x.i,word(String(x.name||''))]));
}
function picksSnapshot(){
  if(!CFG||!PUB)return{ready:false,reason:"Pick'em picks have not loaded yet."};
  if(switching)return{ready:false,reason:'Another week is loading. The picks follow once it is on screen.'};
  // kind is the NFL fact as the Games grid states it, which calls a suspended game live and a postponed one upcoming. Two
  // facts say what more the page knows: haltedAs, the word the feed gave a game it has halted (Postponed, Suspended,
  // Canceled, Forfeit; null for any other game), and stopped, that the page reports a problem with the game or holds it
  // (the same fact the Swings snapshot gives). The Pick Board says such a game by its own word, never as live or upcoming;
  // nothing about its grade, the standings or the page's grid changes.
  const field=fieldAvailable(),issues=new Map(FEED_ISSUES.filter(reportableIssue).map(x=>[x.i,x.text])),halts=haltedWords();
  return{ready:true,contest:'pickem',season:PUB.season,week:PUB.week,revision:PUB.revision,fieldSize:field?P.length+F.length:null,tiebreakIndex:TIEBREAK_INDEX,
    // guess: the published tiebreak guess, or null. A week without full-pool picks has it here and nowhere else.
    entrants:P.map(p=>({name:p.name,noSubmission:p.noSubmission===true,guess:Number.isInteger(p.mnf)?p.mnf:null})),
    games:M.map(([away,home],i)=>{
      const g=G[i],fact=NFL[i],show=fact.state==='in'||fact.completed,kind=g.void?'void':g.hold?'hold':g.completed?(g.winner?'final':'tie'):g.state==='in'?'live':'upcoming';
      const note=g.void?`Commissioner ruling${g.underReview?' · UNDER REVIEW':''}`:g.hold?(SLOTS[i].effect.scope==='contest'?'Ruling data unavailable':'Ruling information unusable'):null;
      const awayShare=fieldShare(i,away),homeShare=fieldShare(i,home),share=x=>({pct:x.pct,count:x.count,total:x.total});
      return{index:i,away:teamFacts(away),home:teamFacts(home),kickoff:fact.kickoff||null,date:CFG.games[i].date||CFG.games[i].sourceDate||null,
        kind,status:g.void||g.hold?`${g.void?'VOID':'HOLD'} · ${note}`:state(g),note,detail:fact.detail||null,
        awayScore:show?score(fact.awayScore):null,homeScore:show?score(fact.homeScore):null,winner:g.winner||null,
        void:g.void===true,hold:g.hold?String(g.hold):null,underReview:g.underReview||null,tiebreak:i===TIEBREAK_INDEX,issue:issues.get(i)||null,haltedAs:halts.get(i)||null,stopped:issues.has(i)||!!g.hold,
        ownership:awayShare&&homeShare?{away:share(awayShare),home:share(homeShare)}:null,
        picks:P.map(p=>({name:p.name,team:p.picks[i]||null,result:pickGrade(p.picks[i],g)}))};
    })};
}
function rulesSnapshot(){
  if(!CFG||!PUB)return{ready:false,reason:'Loading contest rules and rulings…'};
  if(switching)return{ready:false,reason:'Another week is loading. The rules and rulings follow once it is on screen.'};
  return{ready:true,contest:'pickem',week:PUB.week,model:LAST_RULES};
}
// What was corrected (screen-more.js): the organizer's recorded corrections of the week on screen, asked for with a
// poolcenter:corrections event. Six fields of a record are read (entryId, priorPickNumbers, correctedPickNumbers,
// priorTiebreak, correctedTiebreak, recordedAt) and nothing of them leaves as it came: who is one of the four's names or
// the field number the page already shows, a pick is its team, the time is parsed and written again. No subject, source,
// notice or other text of a record is ever read. An entry's records are answered only when every one of them is well formed
// and they lead, one from the other, to the picks published now; otherwise none of that entry's are, and nothing is shown raw.
// A presentation read: nothing is graded, ranked or fetched for it.
const CORRECTION_TIME=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
function correctionsSnapshot(){
  if(!CFG||!PUB)return{ready:false,reason:"Pick'em picks have not loaded yet."};
  if(switching)return{ready:false,reason:'Another week is loading. The corrections follow once it is on screen.'};
  const base={ready:true,contest:'pickem',season:PUB.season,week:PUB.week},list=CFG.organizerCorrections;
  if(!Array.isArray(list)||!list.length)return{...base,corrections:[]};
  const known=new Map(),n=M.length,own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  P.forEach((p,i)=>{const id=CFG.participants[i]?.id;if(typeof id==='string'&&id&&!known.has(id))known.set(id,{who:p.name,mine:true,now:p})});
  if(fieldAvailable())F.forEach((p,i)=>{if(!known.has(p.id))known.set(p.id,{who:/^field-[0-9]{3,6}$/.test(p.id)?p.id:'Entry '+(i+1),mine:false,now:p})});
  const guess=x=>x===null||(Number.isSafeInteger(x)&&x>=0&&x<=999);
  const picks=(x,mine)=>Array.isArray(x)&&x.length===n&&x.every((v,i)=>v===0||(mine&&v===null)||v===CFG.games[i].awayNumber||v===CFG.games[i].homeNumber);
  const same=(a,b)=>a.length===b.length&&a.every((v,i)=>(v||null)===(b[i]||null));
  const team=(v,i)=>v===CFG.games[i].awayNumber?M[i][0]:v===CFG.games[i].homeNumber?M[i][1]:null;
  const chains=new Map();
  list.forEach((r,order)=>{
    if(!r||typeof r!=='object'||Array.isArray(r)||!own(r,'entryId')||typeof r.entryId!=='string')return;
    const entry=known.get(r.entryId);if(!entry)return;
    const chain=chains.get(entry)||{entry,records:[],bad:false};chains.set(entry,chain);
    const ms=typeof r.recordedAt==='string'&&CORRECTION_TIME.test(r.recordedAt)?Date.parse(r.recordedAt):NaN;
    if(!Number.isFinite(ms)||!picks(r.priorPickNumbers,entry.mine)||!picks(r.correctedPickNumbers,entry.mine)||!own(r,'priorTiebreak')||!own(r,'correctedTiebreak')||!guess(r.priorTiebreak)||!guess(r.correctedTiebreak)
      ||(same(r.priorPickNumbers,r.correctedPickNumbers)&&r.priorTiebreak===r.correctedTiebreak)){chain.bad=true;return}
    chain.records.push({order,ms,from:r.priorPickNumbers,to:r.correctedPickNumbers,tbFrom:r.priorTiebreak,tbTo:r.correctedTiebreak});
  });
  const out=[];
  for(const {entry,records,bad} of chains.values()){
    const last=records.at(-1);
    if(bad||!last||!same(last.to,entry.now.pickNumbers)||last.tbTo!==entry.now.mnf||records.some((r,i)=>i&&(!same(r.from,records[i-1].to)||r.tbFrom!==records[i-1].tbTo||r.ms<records[i-1].ms)))continue;
    for(const r of records)out.push({order:r.order,ms:r.ms,who:entry.who,mine:entry.mine,at:new Date(r.ms).toISOString(),
      changes:r.from.map((v,i)=>(v||null)===(r.to[i]||null)?null:{index:i,away:M[i][0],home:M[i][1],from:team(v,i),to:team(r.to[i],i)}).filter(Boolean),
      tiebreak:r.tbFrom===r.tbTo?null:{from:r.tbFrom,to:r.tbTo}});
  }
  out.sort((a,b)=>b.ms-a.ms||b.order-a.order);
  return{...base,corrections:out.map(({order,ms,...x})=>x)};
}
document.addEventListener('poolcenter:corrections',event=>{if(event?.detail?.contest==='pickem')event.detail.snapshot=correctionsSnapshot()});
document.addEventListener('poolcenter:picks',event=>{if(event?.detail?.contest==='pickem')event.detail.snapshot=picksSnapshot()});
// The status line (scene.js) asks whether a chosen week could not be opened: its season and week, nothing else.
document.addEventListener('poolcenter:page',event=>{if(event?.detail)event.detail.page={switchError:SWITCH_ERROR?{season:SWITCH_ERROR.season,week:SWITCH_ERROR.week}:null}});
document.addEventListener('poolcenter:rules',event=>{if(event?.detail?.contest==='pickem')event.detail.snapshot=rulesSnapshot()});
// Season record (season-record.js): the season history asks with a poolcenter:season event, answered at once; nothing is
// fetched, rendered or changed for it. 'state' is the season of the week on screen: the publication index this page last
// verified, and the week on screen with its grade, from exactly the facts, raw feed, issues and rulings render() scores
// (handed over read-only, so the week keeps its grade when another one is chosen). 'prepare' accepts another week's published
// row by exactly the checks a chosen week's row passes. 'grade' grades such a week exactly as the week on screen is graded:
// its own week's feed through the protected path (the last verified game kept on any problem), its own week's rulings
// evaluated as update() evaluates them (a failed load keeps rulings verified earlier this session, stale, and a stale week
// stays stale), then the scoring view and scoreEntry. Tracked names, ids and picks only, never a field entry; nothing is
// answered while a chosen week loads.
const trackedOf=(p,raw)=>({id:p.id,identified:typeof raw?.id==='string'&&raw.id!=='',name:p.name,picks:p.picks,noSubmission:p.noSubmission===true});
function onScreenWeek(){return{season:PUB.season,week:PUB.week,revision:PUB.revision,publishedAt:PUB.publishedAt,tiebreakIndex:TIEBREAK_INDEX,matchups:M,tracked:P.map((p,i)=>trackedOf(p,CFG.participants[i]))}}
function preparedWeek(row){
  const c=row.config,matchups=c.games.map(g=>[norm(g.away),norm(g.home)]),numbers=pickNumberMap(c);
  if(c.season!==row.season||c.week!==row.week)throw new Error(`${row.season} Week ${row.week} holds the config of ${c.season} Week ${c.week}`);
  return{season:row.season,week:row.week,revision:row.revision,publishedAt:row.publishedAt,tiebreakIndex:c.tiebreakGameIndex,matchups,
    tracked:c.participants.map((p,pi)=>trackedOf(trackedEntry(p,p.id||String(pi),p.displayName,numbers,matchups.length),p))};
}
// A void game is resolved but no NFL final; a held game, and a game not yet final, is not graded. A halted game awaiting a
// ruling is ungraded, not unverified: only the other reportable feed issues leave a graded week unverified.
function weekGrade(w,{nfl,events,issues,rulings}){
  const slots=slotStates(rulings,w,w.matchups,events),games=scoringView(nfl,slots);
  return{records:w.tracked.map(p=>({id:p.id,identified:p.identified,name:p.name,noSubmission:p.noSubmission,...scoreEntry(p.picks,games)})),
    games:{total:games.length,final:games.filter(g=>g.completed&&!g.void).length,void:games.filter(g=>g.void).length,hold:games.filter(g=>g.hold).length},
    settled:games.every(g=>g.completed),unverified:issues.filter(x=>!x.halted&&reportableIn(slots,x)).length,
    rulings:rulings===null?'none':rulings.status==='hold'?'hold':rulings.stale===true?'stale':'ok'};
}
function seasonState(){
  if(!CFG||!PUB)return BOOT_ERROR?{ready:false,failed:true,reason:`the weekly pool data could not be loaded (${BOOT_ERROR})`}:{ready:false,reason:"no Pick'em week is on screen"};
  if(switching)return{ready:false,switching:true,reason:'another week is loading'};
  if(CFG.season!==PUB.season||CFG.week!==PUB.week)return{ready:false,reason:`${PUB.season} Week ${PUB.week} holds the config of ${CFG.season} Week ${CFG.week}`};
  const week=onScreenWeek(),feed=SHARE_FEED?.cfg===CFG?SHARE_FEED:null;
  return{ready:true,season:PUB.season,week:PUB.week,revision:PUB.revision,publishedStale:PUB_STALE!==null,
    index:PUB_WEEKS.map(({season,week,revision,publishedAt})=>({season,week,revision,publishedAt})),
    current:{week,nfl:NFL,events:LAST_EVENTS,issues:FEED_ISSUES,rulings:RULINGS,feed:{fetchedAt:feed?.fetchedAt??null,failed:feed?.failed===true},
      graded:weekGrade(week,{nfl:NFL,events:LAST_EVENTS,issues:FEED_ISSUES,rulings:RULINGS})}};
}
function seasonGrade({week,nfl=null,events=null,issues=[],parse=false,rulings,stale=false,previous=null}){
  if(parse&&!Array.isArray(events))throw new Error('the score feed has no event list');
  let facts=nfl||week.matchups.map(scheduledGame),dataset=previous;
  if(parse)({next:facts,issues}=verifiedGames(events,week.matchups,facts,week.tiebreakIndex,week));
  if(rulings!==undefined){
    const evaluate=input=>evaluateContestRulings({contestId:contestIdFor(week.season,'pickem'),contestType:'pickem',season:week.season,...input});
    dataset=evaluate({...rulings,previous});
    if(stale&&dataset.status==='ready')dataset=evaluate({error:new Error('rules and rulings could not be refreshed'),previous:dataset});
  }
  return{nfl:facts,issues,rulings:dataset,graded:weekGrade(week,{nfl:facts,events,issues,rulings:dataset})};
}
document.addEventListener('poolcenter:season',event=>{
  const d=event?.detail;if(!d||typeof d!=='object')return;
  try{d.result=d.op==='state'?seasonState():d.op==='prepare'?{ok:true,week:preparedWeek(acceptPublishedRow(d.data,d.entry))}:d.op==='grade'?{ok:true,...seasonGrade(d)}:null}
  catch(e){d.result={ok:false,error:e?.message||String(e)}}
});
setupViewNavigation();
$('refresh').addEventListener('click',()=>void refresh());
document.addEventListener('visibilitychange',autoRefresh);
loadWeeks().catch(e=>{$('sync').textContent='CONFIG UNAVAILABLE';$('dot').style.background='var(--red)';$('error').innerHTML=`<div class="error">Unable to load weekly pool data: ${esc(e.message)}</div>`;console.error(e);BOOT_ERROR=e?.message||String(e);announce()});
setInterval(autoRefresh,10000);
