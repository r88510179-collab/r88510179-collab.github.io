// Pool Center Home dashboard: the Home view's eight collapsible sections (Quick Overview, Standings, Pool Alerts,
// Survivor Quick View, Game Watch, Group Scenarios, Pool Status, Field Report), shown, hidden, reordered, expanded or
// collapsed as the participant prefers and remembered in this browser only; the Customize Dashboard dialog with its four
// layout presets; the Survivor summary and both contests' status chips; and the Share menu's housekeeping (share-ui.js does
// the sharing). Pool Alerts (pool-alerts.mjs, push-client.mjs) and the Field Report (insights.js) fill their own sections:
// here they are only placed, shown and folded. Presentation only: weekly-app.js and survivor-app.js keep
// rendering into the same elements and refreshing exactly as before (HDC-15), and everything this module shows comes from
// the verified snapshot each app already answers a poolcenter:share request with. It reads no feed, no published row and
// no rendered text, computes no result, and starts no timer: each app says when its snapshot may have changed
// (poolcenter:update) and the dashboard re-reads it then.
import {pickemStatus,survivorStatus} from './share-card.js?v=2';
import {apartFromPlaying,weekStatus} from './share-render.js?v=3';

// Preferences live under one versioned key; anything stored under it that does not validate falls back to the defaults.
// Version 2 added the Pool Alerts and Field Report sections and the layout presets. Version 1's key is read whenever
// version 2's is absent (so on each load until a first change is saved under version 2) and carried over
// (migrateLegacy); it is never written or removed, so a page still cached from before keeps working beside this one.
export const STORAGE_KEY='poolcenter.home.dashboard.v2';
export const LEGACY_STORAGE_KEY='poolcenter.home.dashboard.v1';
export const PREFERENCES_VERSION=2;
export const SECTIONS=Object.freeze([
  Object.freeze({id:'overview',title:'Quick Overview',required:true,expanded:true}),
  Object.freeze({id:'standings',title:'Standings',required:false,expanded:true}),
  Object.freeze({id:'games',title:'Game Watch',required:false,expanded:true}),
  Object.freeze({id:'alerts',title:'Pool Alerts',required:false,expanded:true}),
  Object.freeze({id:'survivor',title:'Survivor Quick View',required:false,expanded:true}),
  Object.freeze({id:'scenarios',title:'Group Scenarios',required:false,expanded:false}),
  Object.freeze({id:'pulse',title:'Pool Status',required:false,expanded:false}),
  Object.freeze({id:'insights',title:'Field Report',required:false,expanded:false})
]);
export const DENSITIES=Object.freeze(['compact','detailed']);
// Layout presets: named arrangements of the same preferences (order, hidden, collapsed, density), applied whole from the
// Customize Dashboard dialog. Standard is the default layout; a layout that matches none of them is Custom.
export const PRESETS=Object.freeze([
  Object.freeze({id:'standard',title:'Standard',note:'The leader, the standings, the games and the latest release; the deeper sections folded.'}),
  Object.freeze({id:'gameday',title:'Game day',note:'Games in progress and what each entry needs, at the top.'}),
  Object.freeze({id:'analyst',title:'Analyst',note:'Every section open except Pool Alerts, the Field Report high, full detail.'}),
  Object.freeze({id:'essentials',title:'Essentials',note:'Only the leader, the standings, the games and the latest release.'})
]);
// The tracked Survivor entrant the summaries single out (survivor-app.js validates exactly D.C., DJS and Thaddeus).
export const SPOTLIGHT_ENTRANT='DJS';
const SECTION_IDS=SECTIONS.map(s=>s.id),REQUIRED=new Set(SECTIONS.filter(s=>s.required).map(s=>s.id)),NAME={pickem:"Pick'em",survivor:'Survivor'};
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));

// ---- Preferences.
// The default layout. A group whose Survivor run has ended (survivorArchived: the page says so on <body>) has nothing live
// to see there, so its Survivor Quick View goes last and folded; a group still playing keeps it third and open.
export function defaultPreferences({survivorArchived=false}={}){
  const order=survivorArchived?[...SECTION_IDS.filter(id=>id!=='survivor'),'survivor']:SECTION_IDS.slice();
  return{version:PREFERENCES_VERSION,order,hidden:[],collapsed:SECTIONS.filter(s=>!s.expanded||(survivorArchived&&s.id==='survivor')).map(s=>s.id),density:'compact'};
}
const inSectionOrder=ids=>SECTION_IDS.filter(id=>ids.includes(id));
// A preset's preferences for this page (null for a name that is not a preset). Each starts from the default layout, so the
// archived Survivor rule above holds in every preset.
export function presetPreferences(id,context={}){
  const d=defaultPreferences(context),first=ids=>[...ids,...d.order.filter(x=>!ids.includes(x))],fold=ids=>inSectionOrder([...new Set([...ids,...(context.survivorArchived?['survivor']:[])])]);
  switch(id){
    case'standard':return d;
    case'gameday':return{...d,order:first(['overview','games','scenarios','standings']),collapsed:fold(['alerts','pulse','insights'])};
    case'analyst':return{...d,order:first(['overview','standings','insights','scenarios','pulse','games']),collapsed:fold(['alerts']),density:'detailed'};
    case'essentials':return{...d,hidden:inSectionOrder(['survivor','scenarios','pulse','insights']),collapsed:fold(['alerts','scenarios','pulse','insights'])};
    default:return null;
  }
}
const sameSet=(a,b)=>a.length===b.length&&a.every(x=>b.includes(x));
// The preset these preferences are, or null when they are a layout of the participant's own.
export function matchingPreset(prefs,context={}){
  for(const preset of PRESETS){const p=presetPreferences(preset.id,context);if(p.density===prefs.density&&p.order.join()===prefs.order.join()&&sameSet(p.hidden,prefs.hidden)&&sameSet(p.collapsed,prefs.collapsed))return preset.id}
  return null;
}
// Version 1 preferences (six sections) carried into version 2: the participant's order, hidden and collapsed sections and
// density are kept; Pool Alerts, which sat above the sections, goes first and open; the Field Report goes last and folded.
export function migrateLegacy(raw){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||raw.version!==1||!Array.isArray(raw.order))return null;
  const list=v=>Array.isArray(v)?v.filter(x=>typeof x==='string'):[];
  return{version:PREFERENCES_VERSION,order:['alerts',...list(raw.order).filter(x=>x!=='alerts'&&x!=='insights'),'insights'],hidden:list(raw.hidden),collapsed:[...list(raw.collapsed).filter(x=>x!=='insights'),'insights'],density:raw.density};
}
// Whatever was stored, made safe: an unknown version or shape is the defaults; unknown or repeated section ids are dropped
// and sections missing from the order follow in their default place; a required section can never be hidden; a density
// that is not offered is the default one.
export function normalizePreferences(raw,context={}){
  const d=defaultPreferences(context);
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||raw.version!==PREFERENCES_VERSION)return d;
  const known=new Set(SECTION_IDS),list=v=>Array.isArray(v)?[...new Set(v.filter(x=>typeof x==='string'&&known.has(x)))]:null;
  const order=list(raw.order);
  return{version:PREFERENCES_VERSION,
    order:order?[...order,...d.order.filter(id=>!order.includes(id))]:d.order,
    hidden:(list(raw.hidden)||[]).filter(id=>!REQUIRED.has(id)),
    collapsed:list(raw.collapsed)??d.collapsed,
    density:DENSITIES.includes(raw.density)?raw.density:d.density};
}
// Storage can be absent, refuse access (a sandboxed page) or hold something that is not JSON: each case is the defaults
// kept in memory for this page. Only this key is ever read or written.
export function readPreferences(storage,context={}){
  try{
    const s=storage??globalThis.localStorage,raw=s?.getItem(STORAGE_KEY);
    if(raw!=null)return normalizePreferences(JSON.parse(raw),context);
    const legacy=s?.getItem(LEGACY_STORAGE_KEY),carried=legacy==null?null:migrateLegacy(JSON.parse(legacy));
    return carried?normalizePreferences(carried,context):defaultPreferences(context);
  }catch{return defaultPreferences(context)}
}
export function writePreferences(prefs,storage){
  try{const s=storage??globalThis.localStorage;if(!s)return false;s.setItem(STORAGE_KEY,JSON.stringify(prefs));return true}catch{return false}
}

// ---- Statuses and summaries, from the snapshots alone.
export function formatAge(ms,now=Date.now()){
  if(!Number.isFinite(ms))return'age unknown';
  const s=Math.max(0,Math.floor((now-ms)/1000));
  if(s<5)return'just now';if(s<60)return`${s}s ago`;
  const m=Math.floor(s/60);if(m<60)return`${m}m ago`;
  return`${Math.floor(m/60)}h ago`;
}
const LOADING=/still loading|not loaded yet|is loading/i;
// A contest's chip: the share card's own status for a snapshot that is ready (pickemStatus and survivorStatus, so Home and
// the cards never disagree), LOADING or UNAVAILABLE with the app's reason otherwise, and UNAVAILABLE when no app answered.
export function contestStatus(contest,snapshot,{now=Date.now()}={}){
  const name=NAME[contest]||contest;
  if(!snapshot||typeof snapshot!=='object')return{label:'UNAVAILABLE',tone:'bad',detail:`${name} has not answered. Reload the page to try again.`,flags:[],ready:false};
  if(snapshot.ready!==true){
    const reason=typeof snapshot.reason==='string'&&snapshot.reason.trim()?snapshot.reason:`${name} has nothing to show yet.`,loading=LOADING.test(reason);
    return{label:loading?'LOADING':'UNAVAILABLE',tone:loading?'muted':'bad',detail:reason,flags:[],ready:false};
  }
  try{
    if(contest==='pickem'){
      // The line of totals says a halted game, or one the page will not count, apart from the games being played, as the
      // card does (share-render.js), so Home and the cards still never disagree. The feed's own count stays in the snapshot.
      // The chip says the week as it is: the card builder's LIVE is NOT STARTED until a game has been played, then IN
      // PROGRESS (weekStatus, the same words the cards use); FINAL and every qualified state are said as they were.
      const status=pickemStatus(snapshot,{now});
      return{...weekStatus(status,snapshot.games),detail:apartFromPlaying(status.detail,snapshot.games),ready:true};
    }
    return{...survivorStatus(snapshot,{now}),ready:true};
  }catch{return{label:'UNAVAILABLE',tone:'bad',detail:`The ${name} snapshot could not be read.`,flags:[],ready:false}}
}
// The page's own "Live" figure is the games being played: the feed's count of games in progress, less a game the feed has
// halted and one the page will not count for another reason (weekly-app.js playingCount). Under it Home says how many of
// those it left out, in the words of the cards. Empty when there are none, which is the case in an ordinary week.
export function liveNote(snapshot){
  const g=snapshot?.ready===true?snapshot.games:null,some=n=>Number.isInteger(n)&&n>0?n:0;
  if(!g||!Number.isInteger(g.live))return'';
  const halted=some(g.halted),unverified=some(g.unverified);
  if(halted+unverified<1||halted+unverified>g.live)return'';
  return[halted?`${halted} halted`:'',unverified?`${unverified} unverified`:''].filter(Boolean).join(' · ');
}
// The Standings section's title follows the week: Live Standings while it is in progress, Final Standings once every game is
// resolved, and plain Standings otherwise (before a game, or while the week is qualified: incomplete, delayed, on hold...).
export function standingsTitle(snapshot,{now=Date.now()}={}){
  const label=contestStatus('pickem',snapshot,{now}).label;
  return label==='IN PROGRESS'?'Live Standings':label==='FINAL'?'Final Standings':'Standings';
}
// The games in progress as Home's lines of totals say them: "2 live", or, when the snapshot says some of those are not
// being played, "1 live · 1 halted" (a game with nothing being played gives only the other words). Parts, to be joined.
export function gamesInPlay(g){
  const some=n=>Number.isInteger(n)&&n>0?n:0,halted=some(g?.halted),unverified=some(g?.unverified);
  if(!g||!Number.isInteger(g.live)||g.live<1)return[];
  if(halted+unverified<1||halted+unverified>g.live)return[`${g.live} live`];
  const playing=g.live-halted-unverified;
  return[playing?`${playing} live`:'',halted?`${halted} halted`:'',unverified?`${unverified} unverified`:''].filter(Boolean);
}
export function leaderText(pk){
  const leaders=(pk.entries||[]).filter(e=>e.leader===true);
  if(!leaders.length)return'—';
  return`${leaders.map(e=>e.name).join(' / ')} ${leaders[0].w}–${leaders[0].l}`;
}
// Group-vs-field is a presentation summary of the SAME sanitized, finalized-game standings snapshot.
// It does not read anonymous field picks, re-grade live games or infer an NFL result. Suppress
// misleading all-#1 ranks when no game has finished, and refuse partial/inconsistent field ranks.
export function groupFieldPulse(snapshot,{now=Date.now()}={}){
  if(snapshot?.ready!==true)return{state:'unavailable',reason:'Waiting for published Pick’em standings.'};
  const status=contestStatus('pickem',snapshot,{now});
  if(status.label==='UNAVAILABLE')return{state:'unavailable',reason:'Current standings could not be verified.'};
  if(snapshot.hold===true||status.label==='ON HOLD')return{state:'unavailable',reason:'Standings are on hold while contest rulings are unavailable.'};
  const entries=snapshot.entries,size=snapshot.fieldSize;
  if(!Array.isArray(entries)||!entries.length||!Number.isInteger(size)||size<entries.length)
    return{state:'unavailable',reason:'Full-pool rankings were not published with this week’s sheet.'};
  if(!Number.isInteger(snapshot.games?.final)||snapshot.games.final<1)
    return{state:'pending',reason:'No NFL games are final yet. Group-versus-field rankings will appear after a final result.'};
  const submitted=entries.filter(e=>e?.noPicks!==true);
  if(!submitted.length)return{state:'pending',reason:'No tracked picks are recorded for this week.'};
  if(submitted.some(e=>!Number.isInteger(e?.field?.rank)||e.field.rank<1||e.field.rank>size))
    return{state:'unavailable',reason:'Full-pool rankings are incomplete for the tracked entries.'};
  const best=submitted.reduce((a,b)=>b.field.rank<a.field.rank?b:a);
  const percent=e=>Math.max(1,Math.ceil(e.field.rank/size*100));
  return{
    state:'ready',fieldSize:size,submittedCount:submitted.length,trackedCount:entries.length,
    // Entries level on the best rank share it, so all of them are named, as the leader line names them.
    bestName:submitted.filter(e=>e.field.rank===best.field.rank).map(e=>e.name).join(' / '),bestRank:best.field.rank,
    bestLabel:Number.isInteger(best.field.tieCount)&&best.field.tieCount>1?`T-${best.field.rank}`:`#${best.field.rank}`,
    bestPercent:percent(best),
    topQuarter:submitted.filter(e=>percent(e)<=25).length,
    delayed:!['IN PROGRESS','NOT STARTED','FINAL'].includes(status.label),status:status.label
  };
}
export function groupFieldPulseHtml(snapshot,{now=Date.now()}={}){
  const p=groupFieldPulse(snapshot,{now});
  if(p.state!=='ready')return`<div class="group-field-pulse field-pulse-empty" data-field-pulse="${p.state}"><span class="field-pulse-label">Group vs full pool</span><p>${esc(p.reason)}</p></div>`;
  return`<div class="group-field-pulse" data-field-pulse="ready" aria-label="Tracked group versus the full Pick’em pool">
    <div class="field-pulse-grid">
      <div class="field-pulse-stat"><span class="field-pulse-label">Best overall</span><strong>${esc(p.bestLabel)} <small>of ${p.fieldSize}</small></strong><span class="field-pulse-detail">${esc(p.bestName)} · Top ${p.bestPercent}%</span></div>
      <div class="field-pulse-stat"><span class="field-pulse-label">Top 25% of field</span><strong>${p.topQuarter} <small>of ${p.submittedCount} submitted</small></strong><span class="field-pulse-detail">Your tracked group</span></div>
    </div>
    <p class="field-pulse-caption">${p.delayed?`Last verified standings (${esc(p.status)}). `:''}Ranks use the organizer’s published picks and final NFL results. In-progress scores do not count until final.</p>
  </div>`;
}

export function spotlightText(s){
  if(!s||typeof s!=='object')return'';
  const scored=Number.isInteger(s.awayScore)&&Number.isInteger(s.homeScore);
  return scored?`${s.away} ${s.awayScore}–${s.homeScore} ${s.home} · ${s.status}`:`${s.away} @ ${s.home} · ${s.status}`;
}
const pendingText=(contest,snapshot)=>contestStatus(contest,snapshot).label==='LOADING'?'Loading…':'Unavailable';
// What a collapsed section says: one line, from the same snapshot its expanded content comes from.
export function sectionSummary(id,{pickem=null,survivor=null}={},{now=Date.now()}={}){
  const pk=pickem?.ready===true?pickem:null,sv=survivor?.ready===true?survivor:null;
  switch(id){
    case'overview':return`Pick'em ${contestStatus('pickem',pickem,{now}).label} · Survivor ${contestStatus('survivor',survivor,{now}).label}`;
    case'standings':return pk?leaderText(pk):pendingText('pickem',pickem);
    case'survivor':{
      if(!sv)return pendingText('survivor',survivor);
      const c=sv.counts,spot=(sv.tracked||[]).find(t=>t.name===SPOTLIGHT_ENTRANT);
      return[`${c.active} of ${sv.fieldSize} remaining`,c.pending?`${c.pending} pending`:'',spot?`${spot.name} ${spot.status}`:''].filter(Boolean).join(' · ');
    }
    case'pulse':{
      if(!pk)return pendingText('pickem',pickem);
      const g=pk.games;
      return[`${g.final}/${g.total} final`,...gamesInPlay(g),g.void?`${g.void} void`:'',!g.live&&g.remaining?`${g.remaining} left`:''].filter(Boolean).join(' · ');
    }
    case'scenarios':{
      if(!pk)return pendingText('pickem',pickem);
      const r=pk.race;
      return r&&Array.isArray(r.items)&&r.items.length?r.items.map(x=>`${x.name} ${x.status}`).join(' · '):'—';
    }
    case'games':return pk?spotlightText(pk.spotlight)||'No games':pendingText('pickem',pickem);
    // Pool Alerts keeps its own headline above its fold, and the Field Report writes its own line (insights.js).
    default:return'';
  }
}
const chip=st=>`<span class="dash-status tone-${esc(st.tone)}">${esc(st.label)}</span>`;
const pill=status=>{const s=String(status||'').toUpperCase(),cls=s==='RULING'?'pending':s.toLowerCase();return`<span class="status-pill survivor-${esc(cls)}">${esc(s)}</span>`};
// Quick Overview: each contest's own panel with its own chip, week and revision, the facts the section lists and the chip's
// detail, so neither contest's LIVE ever stands for the other.
export function overviewHtml({pickem=null,survivor=null}={},{now=Date.now()}={}){
  const pk=contestStatus('pickem',pickem,{now}),sv=contestStatus('survivor',survivor,{now});
  // The chip's detail is shown under the facts only while it says more than they do: a warning, a reason, a failure.
  const panel=(contest,st,line,facts)=>`<div class="dash-contest dash-contest-${contest}" data-dash-contest="${contest}"><div class="dash-contest-head"><span class="dash-contest-name">${esc(NAME[contest])}</span>${chip(st)}</div><div class="dash-contest-line">${esc(line)}</div>${facts?`<div class="dash-contest-facts">${facts}</div>`:''}${st.tone==='ok'||st.tone==='final'||st.tone==='idle'?'':`<div class="dash-contest-note">${esc(st.detail)}</div>`}</div>`;
  let pkLine='—',pkFacts='';
  if(pk.ready){
    const s=pickem,g=s.games;
    pkLine=`Week ${s.week} · revision ${s.revision} · data ${formatAge(Date.parse(s.feed.fetchedAt),now)}`;
    // Nothing is graded until a game is final, so before then nobody leads: the entries are named as tracked, as the page's own heading does.
    pkFacts=`<span>${g.final>0||g.remaining===0?'Leader':'Tracked'} <b>${esc(leaderText(s))}</b></span><span>${s.fieldSize===null?'Field <b>not published</b>':`Field <b>${s.fieldSize}</b> entries`}</span><span>Games <b>${g.final}/${g.total}</b> final${gamesInPlay(g).map(part=>` · ${part}`).join('')}${g.void?` · ${g.void} void`:''}</span>`;
  }
  let svLine='—',svFacts='';
  if(sv.ready){
    const s=survivor,c=s.counts,spot=(s.tracked||[]).find(t=>t.name===SPOTLIGHT_ENTRANT);
    svLine=`Week ${s.week} · revision ${s.revision} · results ${formatAge(s.feed.at,now)}`;
    svFacts=`<span>Remaining <b>${c.active}</b> of ${s.fieldSize}</span><span>Pending <b>${c.pending}</b></span>${spot?`<span>${esc(spot.name)} ${pill(spot.status)}</span>`:''}`;
  }
  return panel('pickem',pk,pkLine,pkFacts)+panel('survivor',sv,svLine,svFacts);
}
// Survivor Quick View: the field's four counts, the tracked entrants as badge rows (compact) or with their reasons
// (detailed), and the week's own status; unloaded results are never shown as zero.
export function survivorQuickViewHtml(snapshot,{density='compact',now=Date.now()}={}){
  const st=contestStatus('survivor',snapshot,{now});
  if(!st.ready)return`<div class="dash-survivor-empty">${chip(st)}<p>${esc(st.detail)}</p></div>`;
  const s=snapshot,c=s.counts,detailed=density==='detailed';
  const metrics=[['Total field',s.fieldSize],['Remaining',c.active],['Pending',c.pending],['Submissions',c.submitted]].map(([k,v])=>`<div class="dash-metric"><span>${k}</span><b>${esc(v)}</b></div>`).join('');
  const rows=(s.tracked||[]).map(t=>`<div class="dash-entrant"><span class="dash-entrant-name">${esc(t.name)}</span><span class="dash-entrant-pick${t.team?'':' none'}">${t.team?esc(t.team):'NO PICK'}</span><span class="dash-entrant-status">${pill(t.status)}${t.underReview?'<span class="status-pill survivor-review">UNDER REVIEW</span>':''}</span>${detailed?`<small class="dash-entrant-reason">${esc(t.reason)}</small>`:''}</div>`).join('');
  const note=detailed?`<p class="dash-survivor-note">${esc([`${c.submitted} submitted · ${c.legalPicks} legal picks`,c.out?`${c.out} out (${c.outThisWeek} this week)`:'',c.awaitingRuling?`${c.awaitingRuling} awaiting a ruling`:'',c.onHold?`${c.onHold} on hold`:'',...(st.flags||[])].filter(Boolean).join(' · '))}</p>`:'';
  return`<div class="dash-survivor-metrics">${metrics}</div><div class="dash-entrants">${rows}</div><div class="dash-survivor-status">${chip(st)}<span>${esc(`Week ${s.week} · revision ${s.revision} · ${st.detail} · results ${formatAge(s.feed.at,now)}`)}</span></div>${note}`;
}

// ---- The page part.
function requestSnapshot(contest){const detail={contest,snapshot:null};document.dispatchEvent(new CustomEvent('poolcenter:share',{detail}));return detail.snapshot}
function el(tag,props={},...children){
  const node=document.createElement(tag);
  for(const [key,value] of Object.entries(props)){
    if(key==='class')node.className=value;else if(key==='text')node.textContent=value;
    else if(key==='hidden'||key==='disabled'||key==='checked')node[key]=value;else node.setAttribute(key,value);
  }
  for(const child of children)node.appendChild(child);
  return node;
}
export function boot(){
  const root=document.getElementById('dashSections'),dialog=document.getElementById('dashPanel');
  if(!root)return null;
  const sections=new Map();
  for(const node of root.querySelectorAll('[data-dash-section]'))if(SECTION_IDS.includes(node.dataset.dashSection))sections.set(node.dataset.dashSection,node);
  const snapshots={pickem:null,survivor:null},context={survivorArchived:document.body?.dataset?.survivorArchived==='true'};
  let prefs=readPreferences(undefined,context),saved=true;
  const persist=()=>{saved=writePreferences(prefs);renderStorageNote()};
  const renderStorageNote=()=>{const note=document.getElementById('dashPanelStorage');if(note){note.hidden=saved;note.textContent=saved?'':'Preferences could not be saved in this browser; they apply to this page only.'}};
  // Collapsing is presentation only: the section's body is hidden, the apps keep rendering into it, and the header's
  // button says what the collapsed section would show.
  function applySection(id){
    const node=sections.get(id);if(!node)return;
    const collapsed=prefs.collapsed.includes(id),toggle=node.querySelector('[data-dash-toggle]'),body=node.querySelector('.dash-body');
    node.hidden=prefs.hidden.includes(id);
    if(body)body.hidden=collapsed;
    if(toggle)toggle.setAttribute('aria-expanded',String(!collapsed));
    node.classList.toggle('is-collapsed',collapsed);
  }
  function applyLayout(){
    for(const id of prefs.order){const node=sections.get(id);if(node)root.appendChild(node)}
    for(const id of sections.keys())applySection(id);
    root.dataset.dashDensity=prefs.density;
  }
  function renderData(){
    const now=Date.now(),contests=document.getElementById('dashContests'),survivor=document.getElementById('dashSurvivor'),fieldPulse=document.getElementById('homeFieldPulse');
    if(contests)contests.innerHTML=overviewHtml(snapshots,{now});
    if(survivor)survivor.innerHTML=survivorQuickViewHtml(snapshots.survivor,{density:prefs.density,now});
    if(fieldPulse)fieldPulse.innerHTML=groupFieldPulseHtml(snapshots.pickem,{now});
    const note=document.getElementById('liveNote');
    if(note){const text=liveNote(snapshots.pickem);if(note.textContent!==text)note.textContent=text;note.hidden=!text}
    // The title is written only when it changes, so the section's accessible name is not re-announced on every refresh.
    const title=document.getElementById('dash-standings-title');
    if(title){const text=standingsTitle(snapshots.pickem,{now});if(title.textContent!==text)title.textContent=text}
    for(const [id,node] of sections){const summary=node.querySelector('[data-dash-summary]');if(summary)summary.textContent=sectionSummary(id,snapshots,{now})}
  }
  function setCollapsed(id,collapsed){
    const set=new Set(prefs.collapsed);if(collapsed)set.add(id);else set.delete(id);
    prefs={...prefs,collapsed:SECTION_IDS.filter(x=>set.has(x))};persist();applySection(id);
  }
  function setHidden(id,hidden){
    if(REQUIRED.has(id))return;
    const set=new Set(prefs.hidden);if(hidden)set.add(id);else set.delete(id);
    prefs={...prefs,hidden:SECTION_IDS.filter(x=>set.has(x))};persist();applySection(id);
  }
  function move(id,dir){
    const order=prefs.order.slice(),i=order.indexOf(id),j=dir==='up'?i-1:i+1;
    if(i<0||j<0||j>=order.length)return;
    [order[i],order[j]]=[order[j],order[i]];prefs={...prefs,order};persist();applyLayout();renderPanel();
    const same=dialog?.querySelector(`[data-dash-move="${id}"][data-dash-dir="${dir}"]`),other=dialog?.querySelector(`[data-dash-move="${id}"][data-dash-dir="${dir==='up'?'down':'up'}"]`);
    (same&&!same.disabled?same:other)?.focus?.();
  }
  function setDensity(density){if(!DENSITIES.includes(density))return;prefs={...prefs,density};persist();applyLayout();renderData()}
  function restoreDefaults(){prefs=defaultPreferences(context);persist();applyLayout();renderData();renderPanel()}
  function applyPreset(id){
    const next=presetPreferences(id,context);if(!next)return;
    prefs=next;persist();applyLayout();renderData();renderPanel();
    dialog?.querySelector(`[data-dash-preset="${id}"]`)?.focus?.();
  }
  // The Customize Dashboard dialog: one row per section in its current order (show, expand or collapse, move up or down,
  // the required Quick Overview always shown), the display density and Restore default layout. Every change applies at once.
  function renderPanel(){
    const list=document.getElementById('dashPanelList');if(!list)return;
    // The presets: one button each, pressed while the layout is exactly that preset; a layout of the participant's own
    // presses none and says Custom.
    const presets=document.getElementById('dashPresetList'),active=matchingPreset(prefs,context);
    if(presets){
      presets.replaceChildren();
      for(const preset of PRESETS){
        const button=el('button',{type:'button',class:'dash-preset','data-dash-preset':preset.id,'aria-pressed':String(active===preset.id)},el('span',{class:'dash-preset-title',text:preset.title}),el('span',{class:'dash-preset-note',text:preset.note}));
        button.addEventListener('click',()=>applyPreset(preset.id));
        presets.appendChild(button);
      }
      const custom=document.getElementById('dashPresetCustom');
      if(custom){custom.hidden=active!==null;custom.textContent=active===null?'Custom layout: your own arrangement. Choose a preset to replace it.':''}
    }
    list.replaceChildren();
    prefs.order.forEach((id,index)=>{
      const meta=SECTIONS.find(s=>s.id===id),collapsed=prefs.collapsed.includes(id),row=el('div',{class:'dash-panel-row','data-dash-row':id});
      const show=el('input',{type:'checkbox',id:`dashShow-${id}`,'data-dash-show':id,checked:!prefs.hidden.includes(id),disabled:REQUIRED.has(id)});
      show.addEventListener('change',()=>setHidden(id,!show.checked));
      const label=el('label',{for:`dashShow-${id}`,class:'dash-panel-label',text:meta.title+(REQUIRED.has(id)?' (always shown)':'')});
      const expand=el('button',{type:'button',class:'dash-panel-btn','data-dash-expand':id,'aria-pressed':String(!collapsed),'aria-label':`${collapsed?'Expand':'Collapse'} ${meta.title}`,text:collapsed?'Expand':'Collapse'});
      expand.addEventListener('click',()=>{setCollapsed(id,!prefs.collapsed.includes(id));renderPanel();dialog?.querySelector(`[data-dash-expand="${id}"]`)?.focus?.()});
      const up=el('button',{type:'button',class:'dash-panel-btn dash-move','data-dash-move':id,'data-dash-dir':'up','aria-label':`Move ${meta.title} up`,text:'▲',disabled:index===0});
      const down=el('button',{type:'button',class:'dash-panel-btn dash-move','data-dash-move':id,'data-dash-dir':'down','aria-label':`Move ${meta.title} down`,text:'▼',disabled:index===prefs.order.length-1});
      up.addEventListener('click',()=>move(id,'up'));down.addEventListener('click',()=>move(id,'down'));
      row.append(show,label,el('div',{class:'dash-panel-controls'},expand,up,down));
      list.appendChild(row);
    });
    for(const radio of dialog?dialog.querySelectorAll('input[name="dashDensity"]'):[])radio.checked=radio.value===prefs.density;
    renderStorageNote();
  }
  // The dialog sits in the Home panel. Opened from the ••• menu on another view it would be modal without being drawn, and
  // the page would stop answering, so Home comes forward first; if it cannot, the dialog stays closed.
  const homePanel=dialog?.closest?.('[data-view-panel]')||null;
  function openPanel(opener){
    if(!dialog)return;
    if(homePanel?.hidden)document.querySelector('[data-view-target="home"]')?.click?.();
    if(homePanel?.hidden)return;
    renderPanel();
    if(!dialog.open){if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','')}
    dialog.querySelector('[data-dash-show]')?.focus?.();
    dialog.addEventListener('close',()=>opener?.focus?.(),{once:true});
  }
  function closePanel(){if(!dialog)return;if(typeof dialog.close==='function'&&dialog.open)dialog.close();else dialog.removeAttribute('open')}
  // Wiring.
  for(const [id,node] of sections){const toggle=node.querySelector('[data-dash-toggle]');if(toggle)toggle.addEventListener('click',()=>setCollapsed(id,!prefs.collapsed.includes(id)))}
  // Customize is offered in the Home toolbar and in the ••• menu (the only place on a phone). From the menu, the menu
  // closes first and focus comes back to the control that opened the menu, which is still on the page.
  for(const button of document.querySelectorAll('[data-dash-customize]')){
    button.addEventListener('click',()=>{
      const menu=button.closest?.('details')||null;
      if(menu){menu.removeAttribute('open');openPanel(menu.querySelector?.('summary')||button)}else openPanel(button);
    });
    button.hidden=false;
  }
  if(dialog){
    for(const button of dialog.querySelectorAll('[data-dash-close]'))button.addEventListener('click',closePanel);
    for(const button of dialog.querySelectorAll('[data-dash-reset]'))button.addEventListener('click',restoreDefaults);
    for(const radio of dialog.querySelectorAll('input[name="dashDensity"]'))radio.addEventListener('change',()=>{if(radio.checked)setDensity(radio.value)});
    dialog.addEventListener('click',event=>{if(event.target===dialog)closePanel()});
  }
  // The Share menu is share-ui.js's; here it only closes after a card is chosen (the preview opens), on Escape and on a tap
  // elsewhere, so it never covers the dashboard.
  const menu=document.querySelector('.dash-share-menu');
  if(menu){
    menu.addEventListener('click',event=>{if(event.target?.closest?.('[data-share-card]'))menu.removeAttribute('open')});
    document.addEventListener('keydown',event=>{if(event.key==='Escape')menu.removeAttribute('open')});
    document.addEventListener('click',event=>{if(!event.target?.closest?.('.dash-share-menu'))menu.removeAttribute('open')});
  }
  document.addEventListener('poolcenter:update',event=>{const contest=event?.detail?.contest;if(contest==='pickem'||contest==='survivor'){snapshots[contest]=requestSnapshot(contest);renderData()}});
  applyLayout();
  snapshots.pickem=requestSnapshot('pickem');snapshots.survivor=requestSnapshot('survivor');renderData();
  return{get preferences(){return prefs},sections,setCollapsed,setHidden,move,setDensity,restoreDefaults,applyPreset,openPanel,closePanel,renderData};
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function'&&document.getElementById('dashSections'))boot();
