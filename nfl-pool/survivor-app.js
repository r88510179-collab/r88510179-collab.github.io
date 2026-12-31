'use strict';

import {survivorEntryState,survivorPickDistribution,survivorSummary,survivorWeekProgress,survivorFieldAvailability,survivorDecisionOptions,survivorMarketMatchups,survivorBuildResults,survivorFeedContextError,survivorUnresolvedEntering,survivorAwaitingRuling,survivorOnHold} from './survivor-math.js?v=7';
import {PUBLIC_COLUMNS,FIRST_RULING_SEASON,contestIdFor,evaluateContestRulings,survivorRulingLookup,rulesModel} from './contest-rulings.js?v=2';

const NEON_AUTH_URL='https://ep-muddy-forest-au7eygkw.neonauth.c-10.us-east-1.aws.neon.tech/nfl_pool/auth';
const NEON_DATA_URL='https://ep-muddy-forest-au7eygkw.apirest.c-10.us-east-1.aws.neon.tech/nfl_pool/rest/v1';
const ESPN_SCOREBOARD='https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';
const LOGO_CODE={WAS:'wsh'};
let cfg=null,resultsByWeek=[],nextWeekMatchups=[],nextWeekFetchedAt=0,nextWeekError='',anonToken=null,anonExpiresAt=0,anonRequest=null,refreshId=0,nextWeekRequestId=0,nextWeekController=null;
// HDC-12: the contest's validated rules and rulings (null until the first load for the selected week) and the raw events
// of each week, kept only to check an applied ruling against what the feed says now.
let rulingData=null,rawEventsByWeek=[];
// HDC-15. pub is the identity of the published snapshot cfg was installed from (season, week, revision, published_at), set in
// the same step as cfg, so the revision on screen is always the one being shown. pubStale says why that publication could not
// be verified as the current one (null while it is), pubWeeks is the last valid publication index (the selector's weeks) and
// switchError a chosen week that could not be loaded. running, refreshStartedAt and switching let a timer, a resume or a view
// change join a refresh that is already running instead of starting a second one.
let pub=null,pubStale=null,pubWeeks=[],switchError='',running=0,refreshStartedAt=0,switching=false;
// Shareable cards (share-ui.js). shareFeed is the outcome of the latest score load of the snapshot on screen, kept with that
// snapshot (cfg) so a week or revision installed since is never shared with the previous one's results: at is when its
// results last loaded (null until they first do) and failed says the latest load failed (RESULT FEED UNAVAILABLE). bootError
// is why Survivor could not boot (nothing is on screen then), reported in the snapshot's reason.
let shareFeed=null,bootError='';
// V1.3 mobile UX (picks-mobile.js): lastRules is the Rules & rulings model render() last built for the snapshot on screen; the
// collapsible card's summary and alerts are read from it with poolcenter:rules. A presentation read: nothing is computed for it.
let lastRules=null;
// Home dashboard (home-dashboard.js): a poolcenter:update event says the Survivor state behind the share snapshot may have
// changed (a render, a publication verified or found stale, or boot failing), so the dashboard re-reads the snapshot. It
// carries no data: the snapshot is the only interface, read with poolcenter:share.
const announce=()=>{if(typeof document.dispatchEvent==='function')document.dispatchEvent(new CustomEvent('poolcenter:update',{detail:{contest:'survivor'}}))};
const PUB_INDEX_COLUMNS='season,week,revision,published_at,status',PUB_ROW_COLUMNS='season,week,status,revision,published_at,config';
const activeScoreControllers=new Set();
// The archive screen (screen-info.js) draws Survivor from the poolcenter:survivor answer below, so the page has fewer boxes
// than this file fills. An id the page no longer has is answered with a spare element, made once in a document of its own
// that never loads or runs anything (as in weekly-app.js): every write below still lands somewhere, no picture in it is
// ever fetched, and nothing of it is on the page.
const SPARES=new Map();let spareDoc;
function spare(id){
  if(spareDoc===undefined)spareDoc=document.implementation?.createHTMLDocument?.('')??null;
  if(!spareDoc)return null;
  let node=SPARES.get(id);if(!node){node=spareDoc.createElement('div');SPARES.set(id,node)}
  return node;
}
const $=id=>document.getElementById(id)??spare(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));

function jwtExpiry(token){try{const part=token.split('.')[1],json=atob(part.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(part.length/4)*4,'=')),exp=Number(JSON.parse(json)?.exp);return Number.isFinite(exp)?exp*1000:0}catch{return 0}}
// The token is now also fetched on the refresh path (rulings), so a request that never answers is abandoned after the
// time limit and the next refresh starts a new one.
const TOKEN_TIMEOUT_MS=15000;
async function anonymousToken(){if(anonToken&&Date.now()<anonExpiresAt-60000)return anonToken;if(!anonRequest){const c=new AbortController,t=setTimeout(()=>c.abort(),TOKEN_TIMEOUT_MS);anonRequest=fetch(`${NEON_AUTH_URL}/token/anonymous`,{cache:'no-store',headers:{Accept:'application/json'},signal:c.signal}).then(async r=>{if(!r.ok)throw new Error(`anonymous auth ${r.status}`);const j=await r.json();if(!j?.token)throw new Error('anonymous auth returned no token');anonToken=j.token;anonExpiresAt=jwtExpiry(anonToken)||Date.now()+5*60*1000;return anonToken}).finally(()=>{clearTimeout(t);anonRequest=null})}return anonRequest}

// HDC-12: read-only public load of the contest, its policy history and every ruling through the selected week. Only the
// public columns are requested (never created_by or admin_note); the pure evaluator validates what comes back.
async function loadRulings(contestId,week,signal){
  const token=await anonymousToken(),headers={Authorization:`Bearer ${token}`,Accept:'application/json'},id=encodeURIComponent(contestId);
  const get=async(table,columns,query)=>{
    const r=await fetch(`${NEON_DATA_URL}/${table}?select=${columns.join(',')}&${query}`,{cache:'no-store',headers,signal});
    if(!r.ok)throw new Error(`${table} ${r.status}`);
    const data=await r.json();if(!Array.isArray(data))throw new Error(`${table} returned no rows`);return data;
  };
  const [contests,policies,rulings]=await Promise.all([
    get('nfl_contests',PUBLIC_COLUMNS.contests,`contest_id=eq.${id}`),
    get('nfl_contest_policies',PUBLIC_COLUMNS.policies,`contest_id=eq.${id}&order=revision.asc`),
    get('nfl_incident_rulings',PUBLIC_COLUMNS.rulings,`contest_id=eq.${id}&week=lte.${week}&order=week.asc,chain_seq.asc`)
  ]);
  return{contests,policies,rulings};
}
// HDC-15: one read of the Survivor publication table. Callers run it through withinTime, so it is time-limited and abandoned
// with its refresh like the score feeds.
async function readPublished(query,signal){
  const token=await anonymousToken(),r=await fetch(`${NEON_DATA_URL}/nfl_survivor_weeks?${query}`,{cache:'no-store',headers:{Authorization:`Bearer ${token}`,Accept:'application/json'},signal});
  if(!r.ok)throw new Error(`Survivor data ${r.status}`);
  const data=await r.json();if(!Array.isArray(data))throw new Error('Survivor data is not a list');return data;
}
// The identity of a published snapshot: a locked season and week at a whole revision of at least 1. Anything else is refused.
function publishedIdentity(x){
  if(!x||typeof x!=='object'||Array.isArray(x))throw new Error('a published Survivor row is malformed');
  const {season,week,revision,status,published_at:publishedAt=null}=x;
  if(!Number.isSafeInteger(season)||season<1||!Number.isSafeInteger(week)||week<1)throw new Error('a published Survivor row has no valid season and week');
  if(!Number.isSafeInteger(revision)||revision<1)throw new Error(`${season} Survivor Week ${week} has no valid revision`);
  if(status!=='locked')throw new Error(`${season} Survivor Week ${week} is not locked`);
  if(publishedAt!==null&&typeof publishedAt!=='string')throw new Error(`${season} Survivor Week ${week} has no valid publication time`);
  return{season,week,revision,publishedAt};
}
// The publication index: which Survivor weeks are published, at which revision. Identity columns only, never a snapshot; a
// malformed or repeated week makes the whole index unusable, so no week is ever chosen from an ambiguous list.
async function loadPublicationIndex(signal){
  const seen=new Set();
  return(await readPublished(`select=${PUB_INDEX_COLUMNS}&status=eq.locked&order=season.asc,week.asc`,signal)).map(x=>{
    const id=publishedIdentity(x),key=`${id.season}-${id.week}`;
    if(seen.has(key))throw new Error(`Survivor ${id.season} Week ${id.week} is listed more than once`);
    seen.add(key);return id;
  });
}
// The full published snapshot of one week, accepted only when it is exactly that locked week, at the listed revision or a
// later one, and its config validates.
async function loadPublishedWeek({season,week,revision},signal){
  const data=await readPublished(`select=${PUB_ROW_COLUMNS}&season=eq.${season}&week=eq.${week}&status=eq.locked`,signal);
  if(data.length!==1)throw new Error(data.length?`Survivor ${season} Week ${week} came back more than once`:`Survivor ${season} Week ${week} is not published`);
  const row=publishedIdentity(data[0]);
  if(row.season!==season||row.week!==week)throw new Error(`asked for Survivor ${season} Week ${week}, got ${row.season} Week ${row.week}`);
  if(row.revision<revision)throw new Error(`got Survivor revision ${row.revision}, older than the published revision ${revision}`);
  return{...row,config:validateConfig(data[0].config)};
}
// The ruling overlay survivor-math reads, or null before the first load (nothing is graded then: no results either).
function rulingLookup(){return rulingData&&cfg?survivorRulingLookup(rulingData,{eventsByWeek:rawEventsByWeek,season:cfg.season}):null}

function validateConfig(c){
  if(!c||c.schemaVersion!==1)throw new Error('Unsupported Survivor data');
  if(!Number.isInteger(c.season)||!Number.isInteger(c.week)||c.week<1)throw new Error('Invalid Survivor season/week');
  if(!Array.isArray(c.trackedEntries)||c.trackedEntries.length!==3)throw new Error('Invalid tracked Survivor entries');
  if(!Array.isArray(c.fieldEntries))throw new Error('Invalid Survivor field');
  const expectedTracked=new Map([['dc','D.C.'],['djs','DJS'],['thaddeus','Thaddeus']]);
  const trackedAllowed=['displayName','id','picks'].sort(),fieldAllowed=['id','picks'].sort(),valid=new Set(['ARI','ATL','BAL','BUF','CAR','CHI','CIN','CLE','DAL','DEN','DET','GB','HOU','IND','JAX','KC','LV','LAC','LAR','MIA','MIN','NE','NO','NYG','NYJ','PHI','PIT','SEA','SF','TB','TEN','WAS']);
  const check=(p,label,allowed)=>{const keys=Object.keys(p||{}).sort();if(keys.length!==allowed.length||keys.some((k,i)=>k!==allowed[i]))throw new Error(label+' privacy contract');if(!Array.isArray(p.picks)||p.picks.length!==c.week)throw new Error(label+' pick history');for(const pick of p.picks)if(pick!==null&&!valid.has(pick))throw new Error(label+' invalid team')};
  const trackedIds=new Set();
  c.trackedEntries.forEach((p,i)=>{check(p,'tracked '+(i+1),trackedAllowed);if(expectedTracked.get(p.id)!==p.displayName||trackedIds.has(p.id))throw new Error('Tracked Survivor identity mismatch');trackedIds.add(p.id)});
  const fieldIds=new Set();
  c.fieldEntries.forEach((p,i)=>{check(p,'field '+(i+1),fieldAllowed);if(typeof p.id!=='string'||!p.id||fieldIds.has(p.id))throw new Error('Invalid anonymous Survivor id');fieldIds.add(p.id)});
  const all=[...c.trackedEntries,...c.fieldEntries];
  if(c.competitionSize!==all.length)throw new Error('Survivor competition size mismatch');
  const current=all.filter(p=>p.picks[c.week-1]).length;
  if(c.currentWeekEntryCount!==current)throw new Error('Survivor current-week count mismatch');
  return c;
}

function logo(team){const code=(LOGO_CODE[team]||team.toLowerCase());return`https://a.espncdn.com/i/teamlogos/nfl/500/${encodeURIComponent(code)}.png`}
function teamChip(team){return team?`<span class="survivor-team"><img src="${logo(team)}" alt=""><b>${esc(team)}</b></span>`:'<span class="survivor-none">NO PICK</span>'}
function allEntries(){return cfg?[...cfg.trackedEntries,...cfg.fieldEntries]:[]}

// Only teams actually picked in a week matter: a week is settled once every picked team has a verified final.
const pickedTeams=i=>new Set(allEntries().map(e=>e.picks[i]).filter(Boolean));
function weekSettled(i){const map=resultsByWeek[i];if(!(map instanceof Map))return false;for(const team of pickedTeams(i)){const r=map.get(team);if(!r||r.completed!==true||r.unresolved)return false}return true}
// Feed-status flags over picked teams. HDC-11: a halted game with no active ruling awaits a pool ruling. HDC-12: a team
// whose ruling applies is decided by it (and flagged only while the feed contradicts it, UNDER REVIEW); a team whose ruling
// information is unusable is ON HOLD.
const plural=(n,word)=>`${n} ${word}${n===1?'':'S'}`;
function feedFlags(R){
  let unverified=0,awaiting=0,held=0,review=0;
  resultsByWeek.forEach((map,i)=>{
    if(!(map instanceof Map))return;
    for(const team of pickedTeams(i)){
      const slot=R?R.forPick(i+1,team):{state:'none'};
      if(slot.state==='hold'){held++;continue}
      if(slot.state==='effective'){if(slot.underReview)review++;continue}
      const r=map.get(team);
      if(!r||r.unresolved)unverified++;else if(r.halted)awaiting++;
    }
  });
  return[unverified?`${plural(unverified,'TEAM RESULT')} UNVERIFIED`:'',awaiting?`${plural(awaiting,'TEAM RESULT')} AWAITING RULING`:'',held?`${plural(held,'TEAM RESULT')} ON HOLD`:'',review?`${plural(review,'TEAM RESULT')} UNDER REVIEW`:''].filter(Boolean);
}

function marketLabel(option){
  if(!option.favorite)return 'No market favorite';
  return Number.isFinite(option.spread)?`Favorite -${option.spread}`:'Market favorite';
}
function optionRow(option){
  const where=option.home?'vs':'@',avail=option.fieldDenominator?`${option.fieldAvailable}/${option.fieldDenominator} can use · ${option.fieldAvailablePct}%`:'field availability unavailable';
  return `<div class="survivor-option-row"><div>${teamChip(option.team)}<span class="survivor-opponent">${where} ${esc(option.opponent)}</span></div><div class="survivor-option-meta"><b>${esc(marketLabel(option))}</b><span>${esc(avail)}</span></div></div>`;
}
function renderDecision(summary,ruling=0,held=0,R=null){
  const box=$('svDecisionEntries');if(!box||!cfg)return;
  const nextWeekIndex=cfg.week,nextWeek=cfg.week+1,entries=allEntries();
  $('svDecisionWeek').textContent=`Week ${nextWeek}`;
  // HDC-12: without the contest's rules and rulings no entry can be proven alive, so there is no surviving field.
  if(R?.status==='hold'){$('svDecisionNote').textContent='Decision support is on hold: ruling data unavailable.';box.innerHTML='<div class="empty">ON HOLD · Ruling data unavailable. No entry can be proven alive until the contest rules and rulings load.</div>';return}
  if(summary.pending>0){$('svDecisionNote').textContent='Decision support is provisional until every current-week Survivor result is final.';box.innerHTML='<div class="empty">Waiting for the current week to settle before calculating the next-week surviving field.</div>';return}
  if(!nextWeekMatchups.length){$('svDecisionNote').textContent=nextWeekError||`Week ${nextWeek} schedule/market data has not loaded yet.`;box.innerHTML='<div class="empty">Week-ahead schedule unavailable. Burned-team history remains unchanged.</div>';return}
  const teams=nextWeekMatchups.flatMap(m=>[m.away,m.home]),availability=survivorFieldAvailability(entries,nextWeekIndex,resultsByWeek,teams,R);
  // HDC-11: entries awaiting a pool ruling on a halted game no longer hold the board, but they are not in the surviving field.
  // HDC-12: neither are entries on HOLD.
  $('svDecisionNote').textContent=`${ruling?`Provisional · ${ruling} ${ruling===1?'entry awaits':'entries await'} a pool ruling on a halted game and ${ruling===1?'is':'are'} not part of the surviving field. `:''}${held?`Provisional · ${held} ${held===1?'entry is':'entries are'} on HOLD and ${held===1?'is':'are'} not part of the surviving field. `:''}Field availability = share of surviving entries that have not already burned that team. It is not projected pick ownership.`;
  box.innerHTML=cfg.trackedEntries.map(entry=>{
    const state=survivorEntryState(entry,nextWeekIndex-1,resultsByWeek,R);
    if(state.halted)return `<article class="survivor-decision-entry survivor-decision-ruling"><div class="survivor-decision-head"><div><span class="section-kicker">${esc(entry.displayName)}</span><h3>Awaiting pool ruling</h3></div><span class="status-pill survivor-pending">RULING</span></div><p>${esc(state.reason)}</p></article>`;
    if(state.status==='hold')return `<article class="survivor-decision-entry survivor-decision-hold"><div class="survivor-decision-head"><div><span class="section-kicker">${esc(entry.displayName)}</span><h3>On hold</h3></div><span class="status-pill survivor-hold">HOLD</span></div><p>${esc(state.reason)}</p></article>`;
    const support=survivorDecisionOptions(entry,nextWeekIndex,resultsByWeek,nextWeekMatchups,availability,R),burned=support.burned.map(team=>`<span class="survivor-burned-chip">${esc(team)}</span>`).join('')||'<span class="survivor-none">None</span>';
    if(!support.eligible)return `<article class="survivor-decision-entry survivor-decision-out"><div class="survivor-decision-head"><div><span class="section-kicker">${esc(entry.displayName)}</span><h3>Out of Survivor</h3></div><span class="status-pill survivor-out">OUT</span></div><div class="survivor-burned"><span>Burned</span>${burned}</div><p>${esc(support.reason||'Entry is eliminated.')}</p></article>`;
    const favorites=support.options.filter(x=>x.favorite).sort((a,b)=>(b.spread||0)-(a.spread||0)||a.fieldAvailablePct-b.fieldAvailablePct||a.team.localeCompare(b.team));
    const safer=favorites.slice(0,4),leveragePool=favorites.length?favorites:support.options;
    const leverage=leveragePool.slice().sort((a,b)=>a.fieldAvailablePct-b.fieldAvailablePct||(b.spread||0)-(a.spread||0)||a.team.localeCompare(b.team)).slice(0,4);
    return `<article class="survivor-decision-entry"><div class="survivor-decision-head"><div><span class="section-kicker">${esc(entry.displayName)}</span><h3>Week ${nextWeek} Board</h3></div><span class="status-pill survivor-alive">ELIGIBLE</span></div><div class="survivor-burned"><span>Burned</span>${burned}</div><div class="survivor-board-grid"><div><h4>Safer favorites</h4><p>Market signal only; strongest available favorite first.</p>${safer.length?safer.map(optionRow).join(''):'<div class="empty">No market-favorite lines are available yet.</div>'}</div><div><h4>Field leverage</h4><p>Lower availability means fewer surviving entries can still use that team.</p>${leverage.length?leverage.map(optionRow).join(''):'<div class="empty">No legal Week-ahead options available.</div>'}</div></div></article>`;
  }).join('');
}

function statusLabel(state){
  return state.halted?'RULING':state.status==='hold'?'HOLD':state.status==='alive'?'ALIVE':state.status==='live'?'LIVE':state.status==='pending'?'PENDING':'OUT';
}
// The pick a tracked row shows: the one that eliminated the entry in an earlier week, otherwise this week's.
function shownPick(entry,state){return state.eliminatedWeek&&state.eliminatedWeek<cfg.week?entry.picks[state.eliminatedWeek-1]:entry.picks[cfg.week-1]}
// HDC-12: an applied ruling the entry's state rests on whose incident the feed now contradicts. The ruling stays applied.
function underReview(state){return state.ruling?.underReview||state.rulings?.find(r=>r.underReview)?.underReview||null}
function rulingNote(state){
  if(state.type==='ruling'||!state.rulings?.length)return'';
  return ` · ${state.rulings.map(r=>`Week ${r.week} ${r.team} advanced by commissioner ruling`).join(' · ')}`;
}
function rulesHtml(m){
  if(!m)return'<div class="empty">Loading contest rules and rulings…</div>';
  if(m.state!=='ready')return`<div class="rules-alert rules-${m.state}"><b>${esc(m.heading)}</b><p>${esc(m.text)}</p></div><p class="rules-confirm">${esc(m.confirmation)}</p>`;
  const policy=m.policy?`<div class="rules-block"><span class="rules-label">Halted-game policy</span><b>${esc(m.policy.name)}</b><small>Policy revision ${m.policy.revision} · in force from Week ${m.policy.effectiveWeek}</small><p>${esc(m.policy.text)}</p>${m.policy.publicNote?`<p class="rules-note">${esc(m.policy.publicNote)}</p>`:''}</div>`:'';
  const revisions=m.revisions.length>1?`<p class="rules-meta">Policy history: ${m.revisions.map(r=>`revision ${r.revision}, ${esc(r.name)}, from Week ${r.effectiveWeek}`).join(' · ')}</p>`:'';
  const incidents=m.incidents.length?m.incidents.map(x=>`<div class="rules-incident rules-${x.status.toLowerCase().replace(/\s+/g,'-')}"><div class="rules-incident-head"><b>Week ${x.week} · ${esc(x.matchup)}</b><span class="rules-status">${esc(x.status)}</span></div><p>${esc(x.detail)}</p>${x.review?`<p class="rules-review">${esc(x.review)}</p>`:''}${x.evidence?`<small>${esc(x.evidence)}</small>`:''}${x.history.length?`<ol class="rules-history">${x.history.map(h=>`<li>${esc(h.label)}${h.date?` · ${esc(h.date)}`:''}${h.note?` · ${esc(h.note)}`:''}</li>`).join('')}</ol>`:''}</div>`).join(''):`<div class="empty">${esc(m.empty)}</div>`;
  return`<div class="rules-grid"><div class="rules-block"><span class="rules-label">Contest</span><b>${esc(m.contestName)}</b><small>${esc(m.contestType)}</small></div>${policy}</div>${revisions}<p class="rules-confirm">${esc(m.confirmation)}</p>${m.stale?`<p class="rules-stale">${esc(m.stale)}</p>`:''}${incidents}`;
}
function render(){
  if(!cfg)return;
  const R=rulingLookup(),globalHold=R?.status==='hold';
  const entries=allEntries(),wi=cfg.week-1,summary=survivorSummary(entries,wi,resultsByWeek,R),dist=survivorPickDistribution(entries,wi,resultsByWeek,R),progress=survivorWeekProgress(entries,wi,resultsByWeek,R),unresolvedPrior=survivorUnresolvedEntering(entries,wi,resultsByWeek,R);
  // HDC-11: entries awaiting a pool ruling on a halted game are shown on their own, never as still in, eligible or eliminated.
  // HDC-12: so are entries on HOLD, whose ruling information is unusable or unavailable.
  const ruling=survivorAwaitingRuling(entries,wi,resultsByWeek,R),rulingPrior=survivorAwaitingRuling(entries,wi-1,resultsByWeek,R);
  const held=survivorOnHold(entries,wi,resultsByWeek,R),heldPrior=survivorOnHold(entries,wi-1,resultsByWeek,R);
  const provisional=[
    unresolvedPrior?`Provisional · ${unresolvedPrior} ${unresolvedPrior===1?'entry is':'entries are'} awaiting a verified earlier-week result and ${unresolvedPrior===1?'is':'are'} not counted as eligible.`:'',
    rulingPrior?`Provisional · ${rulingPrior} ${rulingPrior===1?'entry awaits':'entries await'} a pool ruling on a halted earlier-week game and ${rulingPrior===1?'is':'are'} not counted as eligible.`:'',
    heldPrior&&!globalHold?`Provisional · ${heldPrior} ${heldPrior===1?'entry is':'entries are'} on HOLD for an earlier week and ${heldPrior===1?'is':'are'} not counted as eligible.`:''
  ].filter(Boolean).join(' ');
  const awaiting=ruling?` ${ruling} ${ruling===1?'entry is':'entries are'} awaiting a pool ruling on a halted game and ${ruling===1?'is':'are'} not counted as still in or eliminated.`:'';
  const onHold=held&&!globalHold?` ${held} ${held===1?'entry is':'entries are'} on HOLD: the ruling information for ${held===1?'its pick is':'their picks is'} unusable, so ${held===1?'it is':'they are'} not counted as still in or eliminated.`:'';
  $('svPoolSize').textContent=cfg.competitionSize;$('svEntered').textContent=summary.entered;$('svStillIn').textContent=summary.active;$('svPending').textContent=summary.pending;
  $('svSummaryNote').textContent=`${globalHold?'ON HOLD · Ruling data unavailable: Survivor results are on hold until the contest rules and rulings load; nothing is graded from the NFL feed alone. ':''}${summary.eliminatedBefore} eliminated before Week ${cfg.week} · ${summary.eligibleEntering} eligible entering · ${summary.submitted} submitted · ${summary.entered} legal picks · ${summary.eliminatedThisWeek} eliminated this week so far.${awaiting}${onHold}${provisional?` ${provisional}`:''}`;
  $('svTracked').innerHTML=cfg.trackedEntries.map(entry=>{
    const state=survivorEntryState(entry,wi,resultsByWeek,R),current=shownPick(entry,state),history=entry.picks.map((pick,i)=>`<span class="survivor-history-chip"><small>W${i+1}</small>${pick?esc(pick):'—'}</span>`).join('');
    const review=underReview(state);
    return`<div class="survivor-tracked-row"><div><b>${esc(entry.displayName)}</b><div class="survivor-history">${history}</div></div><div class="survivor-current">${teamChip(current)}<span class="status-pill survivor-${state.status}">${statusLabel(state)}</span>${review?'<span class="status-pill survivor-review">UNDER REVIEW</span>':''}<small>${esc(state.reason)}${esc(rulingNote(state))}${review?` · UNDER REVIEW: ${esc(review)}; the ruling stays applied`:''}</small></div></div>`;
  }).join('');
  $('svDistribution').innerHTML=(provisional?`<div class="empty">${esc(provisional)}</div>`:'')+(dist.length?dist.map(item=>`<div class="survivor-pick-row"><div>${teamChip(item.team)}</div><div class="survivor-bar"><i style="width:${item.pct}%"></i></div><b>${item.count}</b><span>${item.pct}%</span></div>`).join(''):'<div class="empty">No eligible entries have a Week pick.</div>');
  $('svProgress').innerHTML=progress.map(x=>{const r=survivorAwaitingRuling(entries,x.week-1,resultsByWeek,R),h=survivorOnHold(entries,x.week-1,resultsByWeek,R);return`<div class="survivor-week-step"><span>Week ${x.week}</span><b>${x.remaining}</b><small>${x.eligibleEntering} eligible · ${x.submitted} submitted · ${x.entered} legal · ${x.eliminated} out${r?` · ${r} awaiting ruling`:''}${h?` · ${h} on hold`:''}</small></div>`}).join('');
  renderDecision(summary,ruling,held,R);
  const rules=$('svRules');
  lastRules=rulingData?rulesModel(rulingData,{week:cfg.week,slotState:x=>R?.forPick(x.week,x.away||x.home)||null}):null;
  if(rules)rules.innerHTML=rulesHtml(lastRules);
  $('svMeta').textContent=metaText();
  announce();
}
function metaText(){return`Week ${cfg.week} · revision ${pub.revision}${pubStale?' · PUBLISHED DATA STALE':''}`}
// The chosen week that could not be loaded, and why the publication on screen is stale.
function renderNotices(){$('survivorError').innerHTML=`${switchError?`<div class="error">${esc(switchError)}</div>`:''}${pubStale?`<div class="notice">PUBLISHED DATA STALE · ${esc(pubStale.reason)}. Survivor still shows Week ${pub.week} revision ${pub.revision}, the last publication verified on this page, until the current one loads.</div>`:''}`}

async function updateDecisionSchedule(force=false){
  if(!cfg)return;const scheduleCfg=cfg;
  if(!force&&nextWeekMatchups.length&&Date.now()-nextWeekFetchedAt<300000){render();return}
  const requestId=++nextWeekRequestId;
  if(nextWeekController)nextWeekController.abort();
  const controller=new AbortController;nextWeekController=controller;
  try{
    const week=scheduleCfg.week+1,r=await fetch(`${ESPN_SCOREBOARD}?dates=${scheduleCfg.season}&week=${week}&seasontype=2`,{cache:'no-store',signal:controller.signal});
    if(!r.ok)throw new Error(`Week ${week} schedule ${r.status}`);
    const j=await r.json();if(requestId!==nextWeekRequestId||cfg!==scheduleCfg)return;
    const matchups=survivorMarketMatchups(j?.events);
    if(!matchups.length)throw new Error(`Week ${week} schedule is not available yet`);
    const contextError=survivorFeedContextError(j,{season:scheduleCfg.season,week});if(contextError)throw new Error(contextError);
    if(requestId!==nextWeekRequestId||cfg!==scheduleCfg)return;
    nextWeekMatchups=matchups;nextWeekFetchedAt=Date.now();nextWeekError='';render();
  }catch(e){
    if(e?.name==='AbortError'||requestId!==nextWeekRequestId||cfg!==scheduleCfg)return;
    nextWeekError=e.message||String(e);if(!nextWeekMatchups.length)render();console.warn(e);
  }finally{
    if(requestId===nextWeekRequestId&&nextWeekController===controller)nextWeekController=null;
  }
}

// Each score request must settle before the next 20 s refresh, so a hung week can never hold up the others.
const SCORE_FEED_TIMEOUT_MS=15000;
// Survivor refreshes every REFRESH_MS while its view has the page. On Home (the dashboard shows its summary) it refreshes
// at most once per HOME_REFRESH_MS: Pick'em keeps its 20 s cycle there (HDC-15 single owner), and Survivor adds one bounded
// full refresh a minute (the index, the current week's feed with any unsettled week, the rules and rulings; a settled
// earlier week is never fetched again), joined, never doubled, by a resume or a view change that finds one running.
const REFRESH_MS=20000,HOME_REFRESH_MS=3*REFRESH_MS;
// HDC-15: every request a refresh waits for runs within that limit (withinTime). A refresh waits for at most three of them
// one after another: the publication index, the snapshot of a changed revision, then the score feeds with the rules and
// rulings side by side. However slow the network, a refresh therefore settles within the sum of those three limits (45 s);
// one still running a second later has stalled (its time limits never fired, as in a page frozen in the background), and
// only then may a timer tick, a resume or a view change replace it.
const STALL_MS=3*SCORE_FEED_TIMEOUT_MS+1000;
function abortActiveScoreRequests(){for(const controller of activeScoreControllers)controller.abort();activeScoreControllers.clear()}
function withinTime(task,label){
  const controller=new AbortController;activeScoreControllers.add(controller);
  return new Promise((resolve,reject)=>{
    let settled=false,t=null;
    const finish=(fn,value)=>{if(settled)return;settled=true;if(t!==null)clearTimeout(t);activeScoreControllers.delete(controller);fn(value)};
    t=setTimeout(()=>{controller.abort();finish(reject,new Error(`${label} timed out`))},SCORE_FEED_TIMEOUT_MS);
    Promise.resolve().then(()=>task(controller.signal)).then(value=>finish(resolve,value),error=>finish(reject,error));
  });
}

// HDC-15: it runs inside a refresh generation (refresh() or a week switch), which aborts the requests it supersedes.
async function updateScores(id){
  if(!cfg)return;const scoreCfg=cfg;
  try{
    const current=scoreCfg.week-1,indexes=Array.from({length:scoreCfg.week},(_,i)=>i).filter(i=>i===current||!weekSettled(i));
    // HDC-12: the contest's rules and rulings load with the scores, under the same time limit and cancellation.
    const contestId=contestIdFor(scoreCfg.season,'survivor');
    const rulingLoad=scoreCfg.season<FIRST_RULING_SEASON?Promise.resolve({}):withinTime(signal=>loadRulings(contestId,scoreCfg.week,signal),'Survivor rules and rulings').then(data=>({data}),error=>({error}));
    const [outcomes,loaded]=await Promise.all([Promise.allSettled(indexes.map(i=>withinTime(async signal=>{
      const week=i+1,r=await fetch(`${ESPN_SCOREBOARD}?dates=${scoreCfg.season}&week=${week}&seasontype=2`,{cache:'no-store',signal});
      if(!r.ok)throw new Error(`Week ${week} score feed ${r.status}`);
      const json=await r.json(),contextError=survivorFeedContextError(json,{season:scoreCfg.season,week});
      if(contextError)throw new Error(contextError);
      return{results:survivorBuildResults(json.events,{season:scoreCfg.season,week}),events:json.events};
    },`Week ${i+1} score feed`))),rulingLoad]);
    if(id!==refreshId||cfg!==scoreCfg)return;
    // A load that fails keeps rulings already verified this session (marked stale); data that does not validate holds.
    if(loaded.error)console.warn(loaded.error);
    rulingData=evaluateContestRulings({contestId,contestType:'survivor',season:scoreCfg.season,...loaded,previous:rulingData});
    // Each week stands alone: a failed refresh of an earlier week keeps its last verified results.
    const failed=[];
    outcomes.forEach((o,k)=>{const i=indexes[k];if(o.status==='fulfilled'){resultsByWeek[i]=o.value.results;rawEventsByWeek[i]=o.value.events}else failed.push({i,reason:o.reason})});
    failed.forEach(f=>console.warn(f.reason));
    if(failed.some(f=>f.i===current||!(resultsByWeek[f.i] instanceof Map)))throw failed.find(f=>f.i===current||!(resultsByWeek[f.i] instanceof Map)).reason;
    // Rulings kept from an earlier load (stale) still apply, and the feed status always says so.
    // HDC-15: a snapshot that could not be verified as the current publication is never LIVE.
    const R=rulingLookup(),flags=R?.status==='hold'?null:[...feedFlags(R),...(rulingData?.stale?['RULINGS STALE']:[])],lead=pubStale?'PUBLISHED DATA STALE':'LIVE';
    $('svFeed').textContent=!flags?`ON HOLD · RULING DATA UNAVAILABLE${pubStale?' · PUBLISHED DATA STALE':''}`:flags.length?`${lead} · ${flags.join(' · ')}`:`${lead} · NFL results`;$('svFeed').className=`survivor-feed ${!flags||flags.length||pubStale?'warn':'ok'}`;shareFeed={cfg:scoreCfg,at:Date.now(),failed:false};render();void updateDecisionSchedule();
  }catch(e){if(id!==refreshId||cfg!==scoreCfg)return;shareFeed={cfg:scoreCfg,at:shareFeed?.cfg===scoreCfg?shareFeed.at:null,failed:true};$('svFeed').textContent=`RESULT FEED UNAVAILABLE${pubStale?' · PUBLISHED DATA STALE':''}${rulingData?.stale?' · RULINGS STALE':''}`;$('svFeed').className='survivor-feed warn';render();console.warn(e)}
}

// A validated snapshot replaces the one on screen whole (the choose path): everything derived from the previous one is reset
// and the view renders at once as one revision.
function install(row){
  const nextCfg=validateConfig(row.config);
  if(nextWeekController){nextWeekController.abort();nextWeekController=null}
  nextWeekRequestId++;
  cfg=nextCfg;pub={season:row.season,week:row.week,revision:row.revision,publishedAt:row.publishedAt};pubStale=null;
  resultsByWeek=[];rawEventsByWeek=[];rulingData=null;lastRules=null;nextWeekMatchups=[];nextWeekFetchedAt=0;nextWeekError='';
  $('survivorWeekSelect').value=`${row.season}-${row.week}`;$('svFeed').textContent='LOADING RESULTS';$('svFeed').className='survivor-feed';renderNotices();render();
}
// HDC-15. A full refresh: verify that the snapshot on screen is still the published revision of its week (a newer revision is
// loaded and validated before it replaces it whole), then read the score feeds and the rules and rulings for whatever snapshot
// is active. One generation covers both, so a later refresh or week switch supersedes all of it.
async function refresh({verify=true}={}){
  if(!cfg)return;
  abortActiveScoreRequests();const id=++refreshId;running=id;refreshStartedAt=Date.now();switching=false;
  try{if(verify)await verifyPublication(id);if(id===refreshId)await updateScores(id)}
  finally{if(running===id)running=0}
}
// The index says which weeks are published and at which revision. An unchanged revision downloads nothing more; a changed one
// downloads that week's snapshot only. Anything that cannot be verified (the index or the snapshot unavailable, malformed,
// ambiguous, not that week, or going backwards) leaves the last verified snapshot on screen, marked PUBLISHED DATA STALE, and
// is retried by the next refresh.
async function verifyPublication(id){
  let index,row;
  try{index=await withinTime(signal=>loadPublicationIndex(signal),'Survivor publication list')}
  catch(e){if(id===refreshId)markStale(`the published week list could not be checked (${e.message||e})`);return}
  if(id!==refreshId)return;
  const entry=index.find(x=>x.season===pub.season&&x.week===pub.week);
  if(!entry){markStale(`${pub.season} Week ${pub.week} is no longer listed as published`);return}
  if(entry.revision<pub.revision){markStale(`the published revision went back from ${pub.revision} to ${entry.revision}`);return}
  showWeeks(index);
  if(entry.revision===pub.revision){markVerified();return}
  try{row=await withinTime(signal=>loadPublishedWeek(entry,signal),'Survivor publication')}
  catch(e){if(id===refreshId)markStale(`revision ${entry.revision} is published but could not be loaded (${e.message||e})`);return}
  if(id===refreshId)install(row);
}
// A feed status still claiming LIVE from before the publication was found stale says PUBLISHED DATA STALE in its place at
// once, worded as updateScores words it, instead of waiting for the score load in progress. LIVE comes back only with a
// completed score load of a verified publication.
function markStale(reason){pubStale={reason};$('svMeta').textContent=metaText();renderNotices();const feed=$('svFeed');if(feed.textContent.startsWith('LIVE · ')){feed.textContent=`PUBLISHED DATA STALE${feed.textContent.slice('LIVE'.length)}`;feed.className='survivor-feed warn'}announce()}
function markVerified(){pubStale=null;$('svMeta').textContent=metaText();renderNotices();announce()}
// The selector lists the published weeks in the index's order; the week on screen stays selected, so a newly published week
// appears without moving the participant or the URL.
function showWeeks(index,selected=pub){
  const key=x=>`${x.season}-${x.week}`,select=$('survivorWeekSelect');
  if(index.map(key).join()!==pubWeeks.map(key).join()){select.innerHTML=index.map(x=>`<option value="${key(x)}">${x.season} · Week ${x.week}</option>`).join('');select.value=key(selected)}
  pubWeeks=index;
}
// A chosen week replaces the week on screen only once its exact published snapshot has loaded and validated. A failed load
// keeps the week on screen, puts the selector back, says so (until the next choice), and refreshes the week on screen as usual.
async function switchWeek(season,week){
  const select=$('survivorWeekSelect');
  if(pub&&season===pub.season&&week===pub.week){if(switching)void refresh();return}
  abortActiveScoreRequests();const id=++refreshId;running=id;refreshStartedAt=Date.now();switching=true;switchError='';
  try{
    let row;
    try{row=await withinTime(signal=>loadPublishedWeek({season,week,revision:pubWeeks.find(x=>x.season===season&&x.week===week)?.revision??1},signal),'Survivor publication')}
    catch(e){
      if(id!==refreshId)return;
      switching=false;console.warn(e);switchError=`Unable to switch Survivor week: ${e.message||String(e)}`;
      if(!cfg){$('survivorError').innerHTML=`<div class="error">${esc(switchError)}</div>`;return}
      select.value=`${pub.season}-${pub.week}`;renderNotices();
      // The refresh of the week on screen starts now, so the stall limit counts from here, as for any refresh.
      refreshStartedAt=Date.now();
      await verifyPublication(id);if(id===refreshId)await updateScores(id);
      return;
    }
    if(id!==refreshId)return;
    switching=false;install(row);
    const u=new URL(location.href);u.searchParams.set('view','survivor');u.searchParams.set('sw',String(week));u.searchParams.set('season',String(season));history.replaceState(history.state,'',u);
    await updateScores(id);
  }finally{if(running===id){running=0;switching=false}}
}
// Timer refreshes, resume and view activation refresh Survivor only while it is the active view of a visible page, decided
// before any request is made, and join a refresh that is already running (unless it has outlived STALL_MS, the longest a
// refresh can take) instead of starting a second. With Home active on a visible page they refresh Survivor only once the
// last refresh started HOME_REFRESH_MS ago (bounded: the Home dashboard summary), and never while another Pick'em view has
// the page.
function autoRefresh(){
  if(!cfg||document.visibilityState!=='visible'||switching||(running&&Date.now()-refreshStartedAt<STALL_MS))return;
  const view=document.body.dataset.view;
  if(view==='survivor'||(view==='home'&&Date.now()-refreshStartedAt>=HOME_REFRESH_MS))void refresh();
}

// HDC-15: boot reads the publication index, chooses the requested (or latest) week, and installs that week's snapshot once it
// has validated; the score feeds and the rules and rulings follow. The selector is filled from the index first, so another
// week can still be chosen if this one cannot be loaded; a week chosen while it loads takes the view over, and boot then
// installs and reports nothing.
async function load(){
  // The anonymous token has its own time limit and is fetched first, so each boot read's limit is the read's alone: on a
  // slow network the token and the index read together could outlast one limit, and boot is not retried.
  await anonymousToken();
  const index=await withinTime(signal=>loadPublicationIndex(signal),'Survivor publication list');if(!index.length)throw new Error('No published Survivor weeks found');
  const qs=new URLSearchParams(location.search),requested=Number(qs.get('sw')),season=Number(qs.get('season'))||index[index.length-1].season;let chosen=requested?index.find(x=>x.season===season&&x.week===requested):null;if(!chosen)chosen=index[index.length-1];
  const sel=$('survivorWeekSelect');showWeeks(index,chosen);sel.addEventListener('change',()=>{const [s,w]=sel.value.split('-').map(Number);void switchWeek(s,w)});
  const bootId=refreshId;let row;
  try{row=await withinTime(signal=>loadPublishedWeek(chosen,signal),'Survivor publication')}catch(e){if(refreshId!==bootId)return;throw e}
  if(refreshId!==bootId)return;
  install(row);await refresh({verify:false});
}

// Shareable cards: share-ui.js asks for the Survivor week on screen with a poolcenter:share event, answered at once with the
// counts and tracked states render() shows, from the same survivor-math calls, and the state of the result feeds, rulings
// and publication behind them. Public values only: aggregate counts and the tracked entries' names, states and shown picks,
// never a field entry. Nothing is shared while a chosen week loads, or before the week on screen has loaded results.
// home-dashboard.js reads the same snapshot for its Survivor summary. feed.interval is how often this page refreshes these
// results in its current view (REFRESH_MS on Survivor, HOME_REFRESH_MS elsewhere), so a card knows how old results may be
// while the page is keeping up.
function shareSnapshot(){
  if(!cfg||!pub)return{ready:false,reason:bootError||'Survivor has not loaded yet.'};
  if(switching)return{ready:false,reason:'Another Survivor week is loading. Share again once it is on screen.'};
  const feed=shareFeed?.cfg===cfg?shareFeed:null;
  if(!feed||feed.at===null)return{ready:false,reason:feed?.failed?'Survivor results for this week could not be loaded, so there is nothing to share yet.':'Survivor results are still loading.'};
  const R=rulingLookup(),entries=allEntries(),wi=cfg.week-1,summary=survivorSummary(entries,wi,resultsByWeek,R);
  return{ready:true,contest:'survivor',season:pub.season,week:pub.week,revision:pub.revision,fieldSize:cfg.competitionSize,
    counts:{active:summary.active,pending:summary.pending,out:summary.eliminatedBefore+summary.eliminatedThisWeek,outThisWeek:summary.eliminatedThisWeek,submitted:summary.submitted,legalPicks:summary.entered,awaitingRuling:survivorAwaitingRuling(entries,wi,resultsByWeek,R),onHold:survivorOnHold(entries,wi,resultsByWeek,R)},
    tracked:cfg.trackedEntries.map(entry=>{const state=survivorEntryState(entry,wi,resultsByWeek,R);return{name:entry.displayName,status:statusLabel(state),team:shownPick(entry,state)||null,reason:state.reason,underReview:!!underReview(state)}}),
    feed:{at:feed.at,failed:feed.failed,interval:document.body.dataset.view==='survivor'?REFRESH_MS:HOME_REFRESH_MS},hold:R?.status==='hold',flags:R?.status==='hold'?[]:feedFlags(R),rulingsStale:rulingData?.stale===true,publishedStale:pubStale!==null};
}
document.addEventListener('poolcenter:share',event=>{if(event?.detail?.contest==='survivor')event.detail.snapshot=shareSnapshot()});
// The archive (screen-info.js): asked for with a poolcenter:survivor event and answered at once with what render() works
// out, from the same survivor-math calls on the same verified results and rulings: how many entries were left after each
// week, the three tracked entries' picks and where each stands, how the week on screen was picked, and how far all of that
// can be trusted (results loaded or failed, rulings on hold or stale, a publication that could not be checked, results not
// final or not verified). States are closed words, never the feed's or a ruling's text; only the three tracked names, never
// a field entry. A presentation read: nothing is loaded, checked or graded for it.
function archiveSnapshot(){
  if(!cfg||!pub)return{ready:false,state:bootError?'failed':'loading'};
  if(switching)return{ready:false,state:'switching'};
  const feed=shareFeed?.cfg===cfg?shareFeed:null,R=rulingLookup(),entries=allEntries(),wi=cfg.week-1,hold=R?.status==='hold',summary=survivorSummary(entries,wi,resultsByWeek,R);
  const last=pubWeeks.length?pubWeeks[pubWeeks.length-1]:null;
  return{ready:true,contest:'survivor',season:pub.season,week:pub.week,latest:!!last&&last.season===pub.season&&last.week===pub.week,poolSize:cfg.competitionSize,
    loaded:!!feed&&feed.at!==null,failed:feed?.failed===true,hold,troubled:hold||feedFlags(R).length>0,rulingsStale:rulingData?.stale===true,publishedStale:pubStale!==null,switchFailed:!!switchError,
    summary:{entering:summary.eligibleEntering,picks:summary.entered,left:summary.active,undecided:summary.pending,outThisWeek:summary.eliminatedThisWeek,
      awaiting:survivorAwaitingRuling(entries,wi,resultsByWeek,R),held:survivorOnHold(entries,wi,resultsByWeek,R)},
    progress:survivorWeekProgress(entries,wi,resultsByWeek,R).map(x=>({week:x.week,left:x.remaining,out:x.eliminated})),
    tracked:cfg.trackedEntries.map(entry=>{const state=survivorEntryState(entry,wi,resultsByWeek,R);
      return{name:entry.displayName,picks:entry.picks.slice(),status:state.halted?'ruling':state.status,outWeek:state.status==='out'?state.eliminatedWeek:null,how:state.status==='out'?state.type:null,underReview:!!underReview(state)}}),
    picked:survivorPickDistribution(entries,wi,resultsByWeek,R).map(x=>({team:x.team,count:x.count})),
    rulings:lastRules?.state==='ready'&&Array.isArray(lastRules.incidents)?lastRules.incidents.length:null};
}
document.addEventListener('poolcenter:survivor',event=>{if(event?.detail)event.detail.snapshot=archiveSnapshot()});
// V1.3 mobile UX: the collapsible Rules & rulings card (picks-mobile.js) asks for the model render() last built with a
// poolcenter:rules event. Nothing is answered while a chosen week loads.
function rulesSnapshot(){
  if(!cfg||!pub)return{ready:false,reason:bootError||'Loading contest rules and rulings…'};
  if(switching)return{ready:false,reason:'Another Survivor week is loading. The rules and rulings follow once it is on screen.'};
  return{ready:true,contest:'survivor',week:pub.week,model:lastRules};
}
document.addEventListener('poolcenter:rules',event=>{if(event?.detail?.contest==='survivor')event.detail.snapshot=rulesSnapshot()});

load().catch(e=>{bootError=`Survivor is not published yet: ${e.message}`;$('survivorError').innerHTML=`<div class="error">${esc(bootError)}</div>`;console.warn(e);announce()});
document.addEventListener('visibilitychange',autoRefresh);
document.addEventListener('poolcenter:viewchange',autoRefresh);
setInterval(autoRefresh,REFRESH_MS);
