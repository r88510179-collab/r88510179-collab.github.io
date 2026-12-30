// The collapsible Rules & rulings cards (Rules and rulings under More, and Survivor): collapsed as the page ships, one
// control each, with a one-line summary and the warnings that must stay in sight while the card is collapsed. Kept as it
// was from picks-mobile.js, whose Pick Board went when Picks was rebuilt (screen-picks.js); nothing of its behavior changed.
// Presentation only: weekly-app.js and survivor-app.js keep rendering the rules into the card's body and refreshing exactly
// as before. This module reads no feed, no published row and no rendered text and starts no timer: each app says when its
// state may have changed (poolcenter:update) and the module re-reads the Rules & rulings model (poolcenter:rules) that app
// answers with.
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));

// ---- What the collapsed card says and what stays visible while it is collapsed, from the app's own plain-text model (the
// same model its expanded content is rendered from).
export function rulesSummary(answer){
  const loading={summary:'Loading contest rules and rulings…',alerts:[]};
  if(!answer||typeof answer!=='object')return loading;
  if(answer.ready!==true)return{summary:typeof answer.reason==='string'&&answer.reason?answer.reason:loading.summary,alerts:[]};
  const m=answer.model;
  if(!m||typeof m!=='object')return loading;
  if(m.state==='hold')return{summary:String(m.heading||'ON HOLD · Ruling data unavailable'),alerts:[{tone:'bad',label:'ON HOLD',text:String(m.text||'')}]};
  if(m.state!=='ready')return{summary:String(m.heading||m.state||''),alerts:[]};
  const incidents=Array.isArray(m.incidents)?m.incidents:[],by=s=>incidents.filter(x=>x?.status===s);
  const applied=by('APPLIED'),review=by('UNDER REVIEW'),held=by('HOLD'),withdrawn=by('WITHDRAWN');
  const policy=m.policy?`${m.policy.name} policy · revision ${m.policy.revision}`:'No policy in force';
  const counts=incidents.length?[applied.length?`${applied.length} applied`:'',review.length?`${review.length} under review`:'',held.length?`${held.length} on hold`:'',withdrawn.length?`${withdrawn.length} withdrawn`:''].filter(Boolean).join(' · '):'no incident rulings';
  const alerts=[];
  if(m.stale)alerts.push({tone:'warn',label:'RULINGS STALE',text:String(m.stale)});
  for(const x of held)alerts.push({tone:'warn',label:'HOLD',text:`Week ${x.week} · ${x.matchup} · ${x.detail}`});
  for(const x of review)alerts.push({tone:'warn',label:'UNDER REVIEW',text:`Week ${x.week} · ${x.matchup} · ${x.review||x.detail}`});
  for(const x of applied)alerts.push({tone:'info',label:'APPLIED',text:`Week ${x.week} · ${x.matchup} · ${x.detail}`});
  return{summary:`${policy} · ${counts}${m.stale?' · RULINGS STALE':''}`,alerts};
}
export function alertsHtml(alerts){
  return(alerts||[]).map(a=>`<div class="rules-alert-line tone-${esc(a.tone)}"><b>${esc(a.label)}</b><span>${esc(a.text)}</span></div>`).join('');
}

// ---- The page part.
function requestSnapshot(type,contest){const detail={contest,snapshot:null};document.dispatchEvent(new CustomEvent(type,{detail}));return detail.snapshot}
export function boot(){
  const cards=[...document.querySelectorAll('[data-rules-card]')];
  if(!cards.length)return null;
  // Collapsed as the page ships; the toggle is the one control, and the apps keep rendering into the body, so an expanded
  // card stays expanded through every refresh. The summary and the alerts sit outside the body.
  const rules=new Map();
  for(const card of cards){
    const contest=card.dataset.rulesCard,toggle=card.querySelector('[data-rules-toggle]'),bodyId=toggle?.getAttribute('aria-controls');
    const entry={card,contest,toggle,body:bodyId?document.getElementById(bodyId):null,summary:card.querySelector('[data-rules-summary]'),alerts:card.querySelector('[data-rules-alerts]'),label:card.querySelector('[data-rules-toggle-label]'),expanded:toggle?.getAttribute('aria-expanded')==='true'};
    const apply=()=>{
      if(entry.body)entry.body.hidden=!entry.expanded;
      if(entry.toggle){entry.toggle.setAttribute('aria-expanded',String(entry.expanded));entry.toggle.setAttribute('aria-label',`${entry.expanded?'Collapse':'Expand'} Rules & rulings`)}
      if(entry.label)entry.label.textContent=entry.expanded?'Collapse':'Expand';
      card.classList.toggle('is-collapsed',!entry.expanded);
    };
    apply();
    toggle?.addEventListener('click',()=>{entry.expanded=!entry.expanded;apply();toggle.focus?.()});
    entry.set=expanded=>{entry.expanded=!!expanded;apply()};
    rules.set(contest,entry);
  }
  const renderRules=contest=>{
    const e=rules.get(contest);if(!e)return;
    const {summary,alerts}=rulesSummary(requestSnapshot('poolcenter:rules',contest));
    if(e.summary)e.summary.textContent=summary;
    if(e.alerts)e.alerts.innerHTML=alertsHtml(alerts);
  };
  document.addEventListener('poolcenter:update',event=>{const contest=event?.detail?.contest;if(contest==='pickem'||contest==='survivor')renderRules(contest)});
  for(const contest of rules.keys())renderRules(contest);
  return{rules};
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot();
