// Pool Center Swing Games board (Games view): the rooting guide for the games the tracked entries disagree on and that are
// still to be decided. For each: who is on which side, how the published field split, what either result (or a tie) does to
// the tracked group's race, and, while the full-field projection is verified, where each tracked entry would then rank in
// the whole pool. Above them, each entry's rooting interests in one row. Presentation only. Three snapshots the page
// already answers are read in the same instant and joined by game: the Swing Games share snapshot (exactly what the
// Swing Games card shares, checked by swing-card.js's own validator, so the board never shows what the card would refuse),
// the insights snapshot (ownership counts and projected ranks) and the Picks snapshot (team colours, logos and kickoffs).
// Nothing is fetched, graded or ranked here and no timer is started: weekly-app.js says when its state may have changed
// (poolcenter:update). While the board cannot be drawn, the list weekly-app.js renders stays on screen instead.
// Each game is drawn short (teams, the field's split, who is on which side); what either result would do opens under it.
import {buildSwingCard} from './swing-card.js?v=1';
import {markMap} from './entry-marks.js?v=1';

const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const plural=(n,one,many=`${one}s`)=>`${n} ${n===1?one:many}`;
const off=(state,reason)=>({state,reason});
const kickoffText=(iso,timeZone='America/New_York')=>{
  const ms=typeof iso==='string'?Date.parse(iso):NaN;
  return Number.isFinite(ms)?new Intl.DateTimeFormat('en-US',{weekday:'short',hour:'numeric',minute:'2-digit',timeZone,timeZoneName:'short'}).format(ms):null;
};

// A kickoff time stands in for a game's status only when the game is simply scheduled: the Picks snapshot calls it
// upcoming, the feed reports no issue with it, no ruling holds it, and its own status is a time or "Scheduled". A game
// that is on hold, postponed or delayed keeps the status the page gives it.
const scheduled=(g,facts)=>!g.live&&facts?.kind==='upcoming'&&!facts.issue&&!facts.hold&&/\d{1,2}:\d{2}|^scheduled$/i.test(String(g.status??''));

// ---- The model.
export function swingBoardModel({swings=null,insights=null,picks=null}={},{now=Date.now(),href='https://pool.invalid/',timeZone}={}){
  if(!swings||typeof swings!=='object')return off('unavailable','Swing Games have not loaded. Reload the page to try again.');
  const card=buildSwingCard(swings,{now,href});
  if(!card.ok)return off(/loading|updating/i.test(card.reason)?'loading':'unavailable',card.reason);
  // The insights and Picks snapshots only add to the card's games; each is used only when it is the same published week.
  const same=s=>s?.ready===true&&s.season===card.season&&s.week===card.week&&s.revision===card.revision;
  const field=same(insights)&&insights.contest==='insights'&&insights.fieldSize!==null&&Array.isArray(insights.games)?insights:null;
  const board=same(picks)&&Array.isArray(picks.games)?picks:null;
  const rankNow=new Map((field?.entries||[]).map(e=>[e.name,e])),status=new Map((swings.race?.items||[]).map(x=>[x.name,x.status]));
  const contrarian=Number.isSafeInteger(field?.contrarianPct)?field.contrarianPct:35;
  const games=card.games.map(g=>{
    const facts=board?.games[g.index],extra=field?.games[g.index],projected=extra?.swing||null;
    const side=(key,s)=>{
      const team=facts?.[key],ranks=projected?projected[key].map(x=>{const cur=rankNow.get(x.name);return{name:x.name,label:x.label,move:cur?cur.rank-x.rank:0,noPicks:cur?.noPicks===true}}):null;
      return{code:s.team,color:typeof team?.color==='string'&&/^#[0-9a-f]{3,8}$/i.test(team.color)?team.color:null,logo:typeof team?.logo==='string'&&team.logo.startsWith('https://')?team.logo:null,
        pickers:s.pickers.map(p=>({name:p.name,out:p.out})),pct:s.field?s.field.pct:null,total:s.field?s.field.total:null,against:!!s.field&&s.field.pct<=contrarian,impact:s.impact,ranks};
    };
    // A game that is stopped (the feed halted it, the page reports a problem with it, or it is on hold) is not live,
    // even where the feed still says it is under way: it keeps its status and the score as it stood, in plain ink.
    const stopped=g.halted===true||g.stopped===true||!!facts?.issue||!!facts?.hold;
    return{index:g.index,away:side('away',g.away),home:side('home',g.home),status:g.status,live:g.live&&!stopped,stopped,score:g.live?{away:g.awayScore,home:g.homeScore}:null,
      kickoff:scheduled(g,facts)?kickoffText(facts.kickoff,timeZone):null,tiebreak:facts?.tiebreak===true,tieImpact:g.tieImpact};
  });
  // Rooting interests: each tracked entry's side in every remaining Swing Game, in the games' order.
  const guide=swings.entries.map(e=>({name:e.name,status:status.get(e.name)||null,noPicks:e.noPicks===true,
    needs:games.map(g=>{const s=[g.away,g.home].find(x=>x.pickers.some(p=>p.name===e.name));return s?{index:g.index,team:s.code,pct:s.pct,against:s.against}:null}).filter(Boolean)}));
  const a=field?.agreement||null,marks=markMap(swings.entries.map(e=>e.name));
  for(const e of guide)e.mark=marks.get(e.name);
  for(const g of games)for(const s of [g.away,g.home])for(const p of s.pickers)p.mark=marks.get(p.name)||p.name;
  return{state:'ready',season:card.season,week:card.week,revision:card.revision,claim:card.status.label,flags:card.status.flags||[],verified:field?.verified===true,hasField:!!field,contrarianPct:contrarian,
    remaining:games.length,live:games.filter(g=>g.live).length,split:a?{total:a.total,split:a.split}:null,guide,games};
}
export function swingBoardSummary(model){
  if(model.state!=='ready')return model.state==='loading'?'Loading…':'—';
  return model.remaining?`${model.remaining} left${model.live?` · ${model.live} live`:''}`:'None left';
}

// ---- Markup.
const logo=s=>`<span class="sb-logo" aria-hidden="true"><span class="sb-logo-code">${esc(s.code)}</span>${s.logo?`<img src="${esc(s.logo)}" alt="" loading="lazy" decoding="async" onerror="this.hidden=true">`:''}</span>`;
const arrow=move=>move>0?`▲${move}`:move<0?`▼${-move}`:'–';
const moveWord=move=>move>0?`up ${move}`:move<0?`down ${-move}`:'no change';
// An entry's mark, with its name for a screen reader; an entry out of the race is struck through and said to be out.
const mark=(p,out)=>`<span class="sb-mk${out?' is-out':''}"><b aria-hidden="true">${esc(p.mark)}</b><span class="pc-sr">${esc(p.name)}${out?' (out of the race)':''}</span></span>`;
const DAGGER='†';
function sideHtml(s){
  const ranks=s.ranks?`<table class="sb-rank-table" aria-label="Full-pool rank if ${esc(s.code)} wins"><thead><tr><th scope="col">Entry</th><th scope="col">Rank</th><th scope="col">Change</th></tr></thead><tbody>${s.ranks.map(r=>r.noPicks?'':`<tr class="${r.move>0?'up':r.move<0?'down':'flat'}"><th scope="row">${esc(r.name)}</th><td>${esc(r.label)}</td><td><span aria-hidden="true">${arrow(r.move)}</span><span class="pc-sr">${moveWord(r.move)}</span></td></tr>`).join('')}</tbody></table>`:'';
  return`<div class="sb-side"><p class="sb-impact"><b>If ${esc(s.code)} wins</b> ${esc(s.impact)}</p>${ranks}</div>`;
}
function campHtml(s,home){
  const marks=s.pickers.length?s.pickers.map(p=>mark(p,p.out)).join(''):'<span class="sb-mk is-none">No tracked pick</span>';
  return`<div class="sb-camp${home?' sb-home':''}"><span class="sb-label">On ${esc(s.code)}</span><div class="sb-marks">${marks}</div></div>`;
}
function gameHtml(g){
  const a=g.away,h=g.home,mid=g.score?`<span class="sb-score">${g.score.away??'—'}–${g.score.home??'—'}</span><span class="sb-status${g.live?' is-live':''}">${esc(g.status)}</span>`:`<span class="sb-at">at</span><span class="sb-status">${esc(g.kickoff||g.status)}</span>`;
  const pct=s=>`<span class="sb-pct${s.against?' is-against':''}">${s.pct}%${s.against?`<sup aria-hidden="true">${DAGGER}</sup>`:''}</span>`;
  const own=a.pct!==null&&h.pct!==null?`<div class="sb-own" aria-label="Full-field pick ownership: ${esc(a.code)} ${a.pct}%, ${esc(h.code)} ${h.pct}% of ${a.total} entries">${pct(a)}<span class="sb-bar" aria-hidden="true"><i style="width:${a.pct}%"></i></span>${pct(h)}</div>`
    :'<p class="sb-noown">Full-field ownership was not published for this week.</p>';
  return`<article class="sb-game${g.live?' is-live':''}" data-game="${g.index}" aria-label="${esc(a.code)} at ${esc(h.code)}, ${esc(g.status)}">
    <header class="sb-head"><span class="sb-team">${logo(a)}<b>${esc(a.code)}</b></span><span class="sb-mid">${mid}</span><span class="sb-team sb-home"><b>${esc(h.code)}</b>${logo(h)}</span></header>
    ${own}<div class="sb-camps">${campHtml(a,false)}${campHtml(h,true)}</div>
    <details class="sb-more"><summary>What each result does</summary><div class="sb-sides">${sideHtml(a)}${sideHtml(h)}</div>
    <p class="sb-tie"><b>If they tie</b> ${esc(g.tieImpact)}${g.tiebreak?' · This is the tiebreak game.':''}</p></details></article>`;
}
// The rooting guide is one table: a row for each remaining Swing Game, a column for each tracked entry, the side it is
// on in each cell with the field's share of that side.
function guideHtml(m){
  const head=m.guide.map(e=>`<th scope="col"${e.status==='OUT'?' class="is-out"':''}>${mark(e,e.status==='OUT')}${e.status?`<small class="sb-race sb-race-${esc(e.status.toLowerCase())}">${esc(e.status)}</small>`:''}</th>`).join('');
  const rows=m.games.map(g=>{
    const cells=m.guide.map(e=>{
      if(e.noPicks)return'<td class="sb-cell is-none"><span aria-hidden="true">—</span><span class="pc-sr">no picks</span></td>';
      const n=e.needs.find(x=>x.index===g.index);
      return n?`<td class="sb-cell${n.against?' is-against':''}"><b>${esc(n.team)}</b>${n.pct===null?'':`<small>${n.pct}%${n.against?`<sup aria-hidden="true">${DAGGER}</sup><span class="pc-sr"> against the grain</span>`:''}</small>`}</td>`:'<td class="sb-cell is-none">—</td>';
    }).join('');
    return`<tr${g.live?' class="is-live"':''}><th scope="row"><b>${esc(g.away.code)}–${esc(g.home.code)}</b><small>${esc(g.score?g.status:g.kickoff||g.status)}</small></th>${cells}</tr>`;
  }).join('');
  const against=m.hasField&&m.guide.some(e=>e.needs.some(n=>n.against));
  return`<section class="sb-guide" aria-label="Rooting guide"><h3 class="sb-h">Rooting guide</h3><p class="sb-dek">The side each entry is on in the Swing Games still to be decided${m.hasField?', with the share of the field on that side':''}.</p>
    <div class="sb-scroll"><table class="sb-matrix"><thead><tr><th scope="col">Game</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>${against?`<p class="sb-key"><span aria-hidden="true">${DAGGER}</span> Against the grain: ${m.contrarianPct}% of the field or less made that pick.</p>`:''}${m.guide.some(e=>e.status)?'<p class="sb-note">The word under each entry is its place in the race among your tracked entries only. It does not mean first place in the full pool.</p>':''}</section>`;
}
export function swingBoardHtml(model){
  if(model.state!=='ready')return`<p class="sb-off">${esc(model.reason)}</p>`;
  const lead=[`${plural(model.remaining,'Swing Game')} left`,model.live?`${model.live} live`:'',model.split?`the group split on ${model.split.split} of ${model.split.total} games`:''].filter(Boolean).join(' · ');
  const state=model.claim==='LIVE'||model.claim==='FINAL'?'':`<p class="sb-claim">${esc([model.claim,...model.flags].join(' · '))}. The board shows the last verified picture.</p>`;
  if(!model.remaining)return`${state}<p class="sb-lead">${esc(lead)}</p><p class="sb-off">No Swing Games remain. The race is decided by finalized results and, if needed, the tiebreak.</p>`;
  const paused=model.hasField&&!model.verified?'<p class="sb-claim">Full-pool rank projections pause until the scores, the rulings and the publication are all verified.</p>':'';
  return`${state}<p class="sb-lead">${esc(lead)}</p>${guideHtml(model)}${paused}<div class="sb-games">${model.games.map(gameHtml).join('')}</div>`;
}
// The line at the top of Games that leads down to the board while Swing Games remain.
export function swingJumpText(model){
  if(model.state!=='ready'||!model.remaining)return'';
  return model.live?`${plural(model.live,'Swing Game')} live · ${model.remaining} left · rooting guide ↓`:`${plural(model.remaining,'Swing Game')} left · rooting guide ↓`;
}

// ---- The page part.
function ask(type,contest){const detail={contest,snapshot:null};document.dispatchEvent(new CustomEvent(type,{detail}));return detail.snapshot}
export function boot(){
  const root=document.getElementById('swingBoard');
  if(!root)return null;
  const card=root.closest?.('.swings')||null,jump=document.getElementById('swingJump'),view=root.closest?.('[data-view-panel]')||null;
  let last=null;
  // The page's own game rows mark a game live from the feed's state alone, and HDC-11 keeps that markup exactly as it
  // is. The page draws them twice in the same pass, whichever view is shown: the games grid, and the first three again
  // as Home's Game Watch. After they are drawn, a game the page itself reports as stopped (a feed problem on it, or a
  // hold) is marked here in both, so the stylesheet does not give it the colour of a game being played. Nothing but
  // that one class is touched. (The Pick Board's cards say the same thing in their own markup, a flag, and the
  // stylesheet reads that.)
  const boxes=['gamegrid','homeGamePreview'].map(id=>document.getElementById(id)).filter(box=>typeof box?.querySelectorAll==='function');
  const markStopped=picks=>{
    if(!boxes.length)return;
    const stopped=new Set((picks?.ready===true&&Array.isArray(picks.games)?picks.games:[]).filter(g=>g&&(g.issue||g.hold)).map(g=>`${g.away?.code}|${g.home?.code}`));
    for(const box of boxes)for(const row of box.querySelectorAll('.game.live')){
      const codes=[...row.querySelectorAll('.abbr')].map(node=>String(node.textContent||'').trim());
      row.classList?.toggle?.('is-stopped',stopped.has(codes.join('|')));
    }
  };
  const render=()=>{
    // The board lives in Games and its model costs a ranking of the field for every game on it. While another view is
    // shown nothing is worked out for it; it is drawn when Games is next shown. Only the Picks snapshot is read then,
    // the light one the Pick Board itself reads on every update, and only to mark the rows above.
    if(view?.hidden===true){if(boxes.length)markStopped(ask('poolcenter:picks','pickem'));return null}
    const swings=ask('poolcenter:share','swings'),insights=ask('poolcenter:insights','pickem'),picks=ask('poolcenter:picks','pickem');
    markStopped(picks);
    const model=swingBoardModel({swings,insights,picks},{now:Date.now(),href:location.href});
    const ready=model.state==='ready',html=ready?swingBoardHtml(model):'';
    // Until the board can be drawn the page's own list stays: the board never replaces it with a loading message.
    root.hidden=!ready;
    // The board is written only when it has changed: the scores refresh every few seconds, and the same markup written
    // again would take the keyboard's place away each time. When it does change, a game someone opened stays open and
    // the control that had the focus has it again.
    if(html!==last){
      const open=new Set([...(root.querySelectorAll?.('.sb-game')||[])].filter(node=>node.querySelector?.('.sb-more')?.open===true).map(node=>node.dataset?.game));
      const active=document.activeElement,held=active&&root.contains?.(active)?active.closest?.('.sb-game')?.dataset?.game??null:null;
      root.innerHTML=html;last=html;
      for(const node of root.querySelectorAll?.('.sb-game')||[])if(open.has(node.dataset?.game)){const more=node.querySelector?.('.sb-more');if(more)more.open=true}
      if(held!==null)[...(root.querySelectorAll?.('.sb-game')||[])].find(node=>node.dataset?.game===held)?.querySelector?.('.sb-more>summary')?.focus?.();
    }
    card?.classList?.toggle?.('is-board-ready',ready);
    if(jump){const text=swingJumpText(model);if(jump.textContent!==text)jump.textContent=text;jump.hidden=!text}
    return model;
  };
  document.addEventListener('poolcenter:update',event=>{if(event?.detail?.contest==='pickem')render()});
  document.addEventListener('poolcenter:viewchange',()=>render());
  render();
  return{render};
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function'&&document.getElementById('swingBoard'))boot();
