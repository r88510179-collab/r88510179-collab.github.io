// Pool Center field report: the optional, advanced reading of the week. It shows how the published field's win totals are
// spread and where the tracked entries sit in it, how each tracked entry's picks compare with the field (its average share
// of the field, and the picks it made against the grain), and what each open game would do to the tracked entries'
// full-pool ranks. Presentation only: every number comes from the insights snapshot weekly-app.js answers a
// poolcenter:insights request with (aggregates and tracked names, never a field entry), so this module reads no feed and
// no published row, grades and ranks nothing, and starts no timer. It re-reads the snapshot when weekly-app.js says its
// state may have changed (poolcenter:update). Anything the snapshot does not verify is said in words, never drawn as a
// number: a week without a published field has no report, and rank projections pause exactly when the Standings outlook
// does. Home shows the short form; Standings the full one.
import {monograms} from './entry-marks.js?v=1';

const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const isInt=(v,min=0)=>Number.isSafeInteger(v)&&v>=min;
const plural=(n,one,many=`${one}s`)=>`${n} ${n===1?one:many}`;
// How many open games the full report lists before the rest fold under "Show all".
export const SWING_PREVIEW=3;

// ---- The model. The snapshot is the app's own state; these checks stand between a regression elsewhere and a chart that
// would present it as fact. A snapshot that does not hold together is unavailable, with the reason.
const off=(state,reason)=>({state,reason});
function problem(s){
  if(!isInt(s.season,1)||!isInt(s.week,1)||!isInt(s.revision,1))return'the week on screen is not identified';
  if(!isInt(s.fieldSize,1))return'the field size is missing';
  if(!Array.isArray(s.spread)||!s.spread.length||s.spread.some(x=>!x||!isInt(x.wins)||!isInt(x.count,1)))return'the win totals are missing';
  if(s.spread.reduce((n,x)=>n+x.count,0)!==s.fieldSize)return'the win totals do not add up to the field';
  if(new Set(s.spread.map(x=>x.wins)).size!==s.spread.length)return'a win total is listed twice';
  if(!Array.isArray(s.entries)||!s.entries.length||s.entries.some(e=>!e||typeof e.name!=='string'||!e.name.trim()||!isInt(e.w)||!isInt(e.l)||!isInt(e.rank,1)||e.rank>s.fieldSize||typeof e.label!=='string'||!Array.isArray(e.contrarian)))return'a tracked entry is incomplete';
  if(!Array.isArray(s.games)||!s.games.length||s.games.some((g,i)=>!g||g.index!==i||typeof g.away!=='string'||typeof g.home!=='string'||!Array.isArray(g.picks)))return'the games are incomplete';
  if(!s.leaders||!isInt(s.leaders.wins)||!isInt(s.leaders.count,1)||!s.favorites||!isInt(s.favorites.won)||!isInt(s.favorites.lost)||!s.agreement||!isInt(s.agreement.total,1)||!isInt(s.agreement.split)||!isInt(s.agreement.splitOpen))return'the summary counts are missing';
  return null;
}
// Places gained (positive) or lost (negative) from one full-pool rank to another; a lower rank number is better.
export const rankMove=(from,to)=>from-to;
export function moveText(move){return move>0?`up ${move}`:move<0?`down ${-move}`:'no change'}
export function insightsModel(snapshot){
  if(!snapshot||typeof snapshot!=='object')return off('unavailable','The field report needs the latest Pool Center. Reload the page to try again.');
  if(snapshot.ready!==true)return off(/loading/i.test(snapshot.reason||'')?'loading':'unavailable',typeof snapshot.reason==='string'&&snapshot.reason.trim()?snapshot.reason:'The field report is not ready yet.');
  if(snapshot.contest!=='insights')return off('unavailable','The page answered for a different section. Reload the page to try again.');
  if(snapshot.hold===true)return off('unavailable','Standings are on hold while the contest rulings are unavailable, so there is no field report.');
  if(snapshot.fieldSize===null)return off('nofield','Full-pool picks were not published with this week’s sheet, so there is no field report.');
  const reason=problem(snapshot);
  if(reason)return off('unavailable',`The field report can’t be shown right now: ${reason}.`);
  const s=snapshot,peak=Math.max(...s.spread.map(x=>x.count)),byWins=new Map();
  for(const e of s.entries)if(!e.noPicks)byWins.set(e.w,[...(byWins.get(e.w)||[]),e.name]);
  // The ladder runs from the field's best win total down to its lowest, every total in between included, so a gap reads
  // as a gap. Each row's bar is its share of the busiest row.
  const top=s.spread[0].wins,low=s.spread[s.spread.length-1].wins,count=new Map(s.spread.map(x=>[x.wins,x.count])),ladder=[];
  for(let wins=top;wins>=low;wins--){const n=count.get(wins)||0;ladder.push({wins,count:n,bar:n?Math.max(2,Math.round(n/peak*100)):0,tracked:byWins.get(wins)||[]})}
  const entries=s.entries.map(e=>{
    const c=e.contrarian,hit=c.filter(x=>x.result==='correct').length,miss=c.filter(x=>x.result==='incorrect'||x.result==='tie').length,open=c.filter(x=>x.result==='pending').length;
    return{name:e.name,noPicks:e.noPicks===true,record:`${e.w}–${e.l}`,label:e.label,rank:e.rank,tied:isInt(e.tieCount,1)?e.tieCount:1,chalk:isInt(e.chalk)?e.chalk:null,
      against:{total:c.length,hit,miss,open,picks:c.map(x=>({team:x.team,opponent:x.opponent,pct:x.pct,result:x.result}))}};
  });
  // Open games, the ones that move the tracked group's full-pool ranks most first; games nobody's rank depends on last.
  // What each open game would do is the costly part of the snapshot (two full rankings of the field a game), so it is
  // read, and this list built, only when a report that shows it is drawn.
  const current=new Map(s.entries.map(e=>[e.name,e]));
  const projections=()=>{const swings=[];
  for(const g of s.games){
    if(!g.swing)continue;
    const side=key=>g.swing[key].map(x=>{const now=current.get(x.name);return{name:x.name,label:x.label,move:now?rankMove(now.rank,x.rank):0,noPicks:now?.noPicks===true}});
    const away=side('away'),home=side('home'),spreadOf=i=>Math.abs((g.swing.away[i]?.rank??0)-(g.swing.home[i]?.rank??0));
    swings.push({index:g.index,away:g.away,home:g.home,status:g.status,live:g.kind==='live',tiebreak:g.tiebreak===true,split:g.split===true,ownership:g.ownership?{away:g.ownership.away.pct,home:g.ownership.home.pct,total:g.ownership.away.total}:null,
      picks:g.picks.map(p=>({name:p.name,team:p.team})),outcomes:{away,home},weight:s.entries.reduce((n,e,i)=>n+(e.noPicks?0:spreadOf(i)),0)});
  }
  swings.sort((a,b)=>b.weight-a.weight||a.index-b.index);return swings};
  const f=s.favorites,a=s.agreement,g=s.games,finals=g.filter(x=>x.kind==='final'||x.kind==='tie').length,open=g.filter(x=>x.kind==='live'||x.kind==='upcoming'||x.kind==='hold').length;
  // "Entries at the field's best win total" is the ladder's own top row: the snapshot's count is of first place, which a
  // final tiebreak narrows to one.
  const model={state:'ready',season:s.season,week:s.week,revision:s.revision,fieldSize:s.fieldSize,verified:s.verified===true,finals,open,
    leaders:{wins:s.leaders.wins,count:ladder.find(r=>r.wins===s.leaders.wins)?.count||s.leaders.count},favorites:{won:f.won,lost:f.lost},agreement:{total:a.total,split:a.split,splitOpen:a.splitOpen},
    contrarianPct:isInt(s.contrarianPct,1)?s.contrarianPct:35,ladder,entries};
  let swings=null;
  Object.defineProperty(model,'swings',{enumerable:true,get:()=>swings||(swings=projections())});
  return model;
}

// One line for a collapsed section, from the same model its body is drawn from.
export function insightsSummary(model){
  if(model.state==='loading')return'Loading…';
  if(model.state==='nofield')return'Field not published';
  if(model.state!=='ready')return'Unavailable';
  const l=model.leaders,parts=[`${plural(l.count,'entry','entries')} at ${plural(l.wins,'win')}`];
  if(model.favorites.won+model.favorites.lost)parts.push(`favorites ${model.favorites.won}–${model.favorites.lost}`);
  if(model.agreement.splitOpen)parts.push(`${plural(model.agreement.splitOpen,'split game')} open`);
  return parts.join(' · ');
}

// ---- Markup.
const facts=m=>{
  const l=m.leaders,f=m.favorites,a=m.agreement,out=[`<div class="fr-fact"><span>Field lead</span><b>${l.wins}</b><small>${plural(l.count,'entry','entries')} of ${m.fieldSize}</small></div>`];
  out.push(f.won+f.lost?`<div class="fr-fact"><span>Favorites</span><b>${f.won}–${f.lost}</b><small>the field’s majority pick, in finals</small></div>`:`<div class="fr-fact"><span>Favorites</span><b>—</b><small>${m.finals?'no final with a favorite and a winner yet':'no game is final yet'}</small></div>`);
  out.push(`<div class="fr-fact"><span>Group splits</span><b>${a.split}</b><small>of ${a.total} games · ${a.splitOpen} still open</small></div>`);
  return`<div class="fr-facts">${out.join('')}</div>`;
};
function ladderHtml(m){
  const rows=m.ladder.map(r=>`<li class="fr-rung${r.tracked.length?' is-tracked':''}"><span class="fr-wins">${r.wins}</span><span class="fr-bar" aria-hidden="true"><i style="width:${r.bar}%"></i></span><span class="fr-count">${r.count}</span><span class="fr-names">${r.tracked.map(esc).join(' · ')}</span></li>`).join('');
  return`<div class="fr-block"><h3 class="fr-h">Where the field stands</h3><p class="fr-dek">Entries at each win total, through ${plural(m.finals,'final')}.${m.entries.some(e=>e.noPicks)?' An entry without picks is not marked.':''}</p>
    <div class="fr-ladder-head" aria-hidden="true"><span>Wins</span><span>Entries</span></div><ol class="fr-ladder" aria-label="Entries at each win total">${rows}</ol></div>`;
}
const MARK={correct:'✓',incorrect:'✕',tie:'✕',pending:'·',void:'VOID',hold:'HOLD'},WORD={correct:'won',incorrect:'lost',tie:'tied, a loss',pending:'open',void:'void',hold:'on hold'};
function entriesHtml(m){
  const rows=m.entries.map(e=>{
    if(e.noPicks)return`<tr><th scope="row">${esc(e.name)}</th><td colspan="3" class="fr-none">No picks submitted</td></tr>`;
    const a=e.against,line=a.total?`${a.hit}–${a.miss}${a.open?` · ${a.open} open`:''}`:'none';
    const picks=a.total?`<ul class="fr-picks">${a.picks.map(p=>`<li class="fr-pick fr-${esc(p.result)}"><b>${esc(p.team)}</b> over ${esc(p.opponent)} <span>${p.pct}% of field</span> <i aria-hidden="true">${MARK[p.result]||''}</i><span class="pc-sr">${WORD[p.result]||''}</span></li>`).join('')}</ul>`:'';
    return`<tr><th scope="row">${esc(e.name)}<small>${esc(e.record)} · ${esc(e.label)}</small></th><td class="fr-num">${e.chalk===null?'—':`${e.chalk}%`}</td><td class="fr-num">${a.total}</td><td>${esc(line)}${picks}</td></tr>`;
  }).join('');
  return`<div class="fr-block"><h3 class="fr-h">With the field, or against it</h3><p class="fr-dek">Chalk is the average share of the field on an entry’s side. A pick is against the grain when ${m.contrarianPct}% of the field or less made it.</p>
    <div class="fr-scroll"><table class="fr-table"><thead><tr><th scope="col">Entry</th><th scope="col" class="fr-num">Chalk</th><th scope="col" class="fr-num">Against</th><th scope="col">Record on those</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
const arrow=move=>move>0?'▲':move<0?'▼':'–';
function swingHtml(g){
  const own=g.ownership?`<div class="fr-own" aria-label="Full-field pick ownership: ${esc(g.away)} ${g.ownership.away}%, ${esc(g.home)} ${g.ownership.home}% of ${g.ownership.total} entries"><span>${esc(g.away)} ${g.ownership.away}%</span><span class="fr-own-bar" aria-hidden="true"><i style="width:${g.ownership.away}%"></i></span><span>${g.ownership.home}% ${esc(g.home)}</span></div>`:'';
  const cell=x=>x.noPicks?'<td class="fr-none">—</td>':`<td class="fr-move ${x.move>0?'up':x.move<0?'down':'flat'}"><b>${esc(x.label)}</b> <span aria-hidden="true">${arrow(x.move)}${x.move?Math.abs(x.move):''}</span><span class="pc-sr">${moveText(x.move)}</span></td>`;
  const rows=g.outcomes.away.map((a,i)=>{const pick=g.picks[i]?.team;return`<tr><th scope="row">${esc(a.name)}<small>${pick?`picked ${esc(pick)}`:'no pick'}</small></th>${cell(a)}${cell(g.outcomes.home[i])}</tr>`}).join('');
  return`<article class="fr-swing${g.live?' is-live':''}"><header><h4>${esc(g.away)} at ${esc(g.home)}</h4><span>${esc(g.status)}${g.tiebreak?' · tiebreak game':''}</span></header>${own}
    <table class="fr-table fr-outcomes"><thead><tr><th scope="col">Entry</th><th scope="col">If ${esc(g.away)} wins</th><th scope="col">If ${esc(g.home)} wins</th></tr></thead><tbody>${rows}</tbody></table></article>`;
}
function swingsHtml(m){
  // A game on hold is not resolved, and ranks that are not verified are not called this week's.
  if(!m.open)return`<div class="fr-block"><h3 class="fr-h">What the open games would do</h3><p class="fr-dek${m.verified?'':' fr-paused'}">${m.verified?'Every game is resolved: the ranks above are this week’s.':'No game is still to be played, but the ranks above are not verified yet: the scores, the rulings or the publication are still being checked.'}</p></div>`;
  if(!m.verified)return`<div class="fr-block"><h3 class="fr-h">What the open games would do</h3><p class="fr-dek fr-paused">Projections pause until the scores, the rulings and the publication are all verified. They return on their own.</p></div>`;
  const lead=m.swings.slice(0,SWING_PREVIEW),rest=m.swings.slice(SWING_PREVIEW);
  return`<div class="fr-block"><h3 class="fr-h">What the open games would do</h3><p class="fr-dek">Each tracked entry’s full-pool rank if one game went either way and every other game stayed as it stands. A projection, not a result.</p>
    <div class="fr-swings">${lead.map(swingHtml).join('')}</div>${rest.length?`<details class="fr-more"><summary>Show all ${m.swings.length} open games</summary><div class="fr-swings">${rest.map(swingHtml).join('')}</div></details>`:''}</div>`;
}
// mode 'brief' (Home): the three facts and the ladder. mode 'full' (Standings): everything.
export function insightsHtml(model,{mode='full'}={}){
  if(model.state!=='ready')return`<div class="fr-off fr-${esc(model.state)}"><p>${esc(model.reason)}</p></div>`;
  const head=`<p class="fr-context">Week ${model.week} · revision ${model.revision} · ${model.fieldSize} stored entries${model.verified?'':' · not verified'}</p>`;
  return mode==='brief'?`${head}${facts(model)}${ladderHtml(model)}`:`${head}${facts(model)}${ladderHtml(model)}${entriesHtml(model)}${swingsHtml(model)}`;
}

// ---- The field line: the tracked entries on one line that runs from first place to last, so the whole race is one
// glance. A place several entries share is drawn as the stretch of places they share, never as a single point.
// Labels are placed by their own width. Two on the same row keep at least LABEL_GAP between them, as a share of the line;
// one that has no room on the row above the line drops below it, then to a second row above, then a second below.
export const LABEL_GAP=2;
// The narrowest line the page draws (a 320px phone, less its margins). Widths are worked out against it, so labels kept
// apart here stay apart on every wider screen.
const LINE_PX=288;
// A label is its marks (the condensed face: about 8px a character and 11px of padding a mark, 13px for the dot between
// two marks), a 5px gap and its rank (about 7px a character).
export const labelWidth=g=>Math.round((g.entries.reduce((n,e)=>n+[...e.mark].length*8+11,0)+(g.entries.length-1)*13+5+[...g.label].length*7)/LINE_PX*1000)/10;
const ROWS=[0,1,2,3];
export function fieldLineModel(model){
  if(!model||model.state!=='ready'||model.fieldSize<2)return null;
  const marks=monograms(model.entries.map(e=>e.name)),span=model.fieldSize-1,at=rank=>Math.round((rank-1)/span*1000)/10;
  const placed=model.entries.map((e,i)=>({name:e.name,mark:marks[i],label:e.label,rank:e.rank,tied:e.tied,noPicks:e.noPicks})).filter(e=>!e.noPicks);
  if(!placed.length)return null;
  // One group for each place on the line, best place first; entries level with each other share a group.
  const groups=[];
  for(const e of [...placed].sort((a,b)=>a.rank-b.rank)){
    const last=groups[groups.length-1];
    if(last&&last.rank===e.rank)last.entries.push(e);
    else groups.push({rank:e.rank,label:e.label,left:at(e.rank),width:Math.round(Math.max(0,Math.min(e.tied-1,model.fieldSize-e.rank))/span*1000)/10,entries:[e],lead:e.rank===1,row:0});
  }
  const taken=ROWS.map(()=>[]);
  for(const g of groups){
    // Centred on its place unless that would run off an end of the line; then it is set from that end.
    const w=labelWidth(g);
    g.anchor=g.left-w/2<0?'start':g.left+w/2>100?'end':'middle';
    const lo=g.anchor==='start'?g.left:g.anchor==='end'?g.left-w:g.left-w/2,hi=lo+w;
    const clash=row=>taken[row].reduce((n,t)=>Math.max(n,Math.min(hi,t.hi)+LABEL_GAP-Math.max(lo,t.lo)),0);
    // The first row with room; with more places crowded together than there are rows, the row it overlaps least.
    g.row=ROWS.find(row=>clash(row)<=0)??ROWS.reduce((best,row)=>clash(row)<clash(best)?row:best,0);
    g.from=Math.round(lo*10)/10;g.to=Math.round(hi*10)/10;
    taken[g.row].push({lo,hi});
  }
  return{fieldSize:model.fieldSize,rows:Math.max(...groups.map(g=>g.row))+1,groups,without:model.entries.filter(e=>e.noPicks).map(e=>e.name),
    text:`Where the tracked entries stand among ${model.fieldSize} stored entries: ${placed.map(e=>`${e.name} ${e.label}`).join('; ')}.`};
}
const ordinal=n=>{const t=n%100,o=n%10;return`${n}${t>=11&&t<=13?'th':o===1?'st':o===2?'nd':o===3?'rd':'th'}`};
export function fieldLineHtml(line){
  if(!line)return'';
  const groups=line.groups.map(g=>`<span class="fl-span${g.lead?' is-lead':''}" style="left:${g.left}%;width:${g.width}%"></span><span class="fl-mark fl-row${g.row} fl-${g.anchor}${g.lead?' is-lead':''}" style="left:${g.left}%"><b>${g.entries.map(e=>esc(e.mark)).join(' · ')}</b><small>${esc(g.label)}</small></span>`).join('');
  return`<figure class="fl" role="img" aria-label="${esc(line.text)}"><figcaption class="fl-cap" aria-hidden="true"><span>The field</span><span>${line.fieldSize} entries</span></figcaption>
    <div class="fl-plot" data-rows="${line.rows}" aria-hidden="true"><span class="fl-axis"></span><span class="fl-tick" style="left:0"></span><span class="fl-tick" style="left:25%"></span><span class="fl-tick" style="left:50%"></span><span class="fl-tick" style="left:75%"></span><span class="fl-tick" style="left:100%"></span>${groups}</div>
    <div class="fl-scale" aria-hidden="true"><span>1st</span><span>Top 25%</span><span>Middle</span><span></span><span>${ordinal(line.fieldSize)}</span></div>${line.without.length?`<p class="fl-none">No picks: ${line.without.map(esc).join(', ')}</p>`:''}</figure>`;
}

// ---- The line under the leader on Home. It is the page's own sentence, facts joined by middots, and its words are not
// changed here. Each fact is put in a piece of its own, so a narrow screen breaks the line between two facts and never
// inside one ("1ST" at the end of a line and "POSSIBLE" at the start of the next).
export const factsOf=text=>typeof text==='string'&&text.includes(' · ')?text.split(' · '):[];
export function keepFactsWhole(note,doc=globalThis.document){
  if(!note||typeof note.replaceChildren!=='function'||typeof doc?.createElement!=='function')return false;
  const facts=factsOf(note.textContent);
  // Nothing to keep apart, or already in pieces (the page writes the sentence again as plain text when it changes it).
  if(facts.length<2||note.children?.length)return false;
  note.replaceChildren(...facts.flatMap((fact,i)=>{
    const piece=doc.createElement('span');piece.className='fact';piece.textContent=i<facts.length-1?`${fact} ·`:fact;
    return i?[' ',piece]:[piece];
  }));
  return true;
}
// ---- The page part.
function requestSnapshot(){const detail={contest:'pickem',snapshot:null};document.dispatchEvent(new CustomEvent('poolcenter:insights',{detail}));return detail.snapshot}
export function boot(){
  const targets=[...document.querySelectorAll('[data-insights]')],lines=[...document.querySelectorAll('[data-field-line]')];
  if(!targets.length&&!lines.length)return null;
  // The Field Report section's collapsed line on Home is this module's to write (the dashboard writes the other sections').
  const summaries=[...document.querySelectorAll('[data-insights-summary]')];
  // Whether a container is drawn on the page. A document that cannot say (a stand-in) counts as drawn.
  const shown=node=>typeof node.getClientRects!=='function'||node.getClientRects().length>0;
  // A container is written only when what it would hold has changed. The scores refresh every few seconds, and writing
  // the same markup again would close what a person opened and take the keyboard's place away each time. When it does
  // change, an open "Show all" stays open and its control keeps the focus it had.
  const last=new Map();
  const write=(node,html)=>{
    if(last.get(node)===html)return;
    const more=node.querySelector?.('.fr-more'),open=more?.open===true,active=document.activeElement,held=!!active&&active===more?.querySelector?.('summary');
    node.innerHTML=html;last.set(node,html);
    const again=node.querySelector?.('.fr-more');
    if(again&&open)again.open=true;
    if(again&&held)again.querySelector?.('summary')?.focus?.();
  };
  const render=()=>{
    const model=insightsModel(requestSnapshot());
    for(const node of targets){
      const mode=node.dataset.insights==='brief'?'brief':'full';
      // The full report is where each open game's effect on the ranks is worked out. While it is folded away or on
      // another view nothing is worked out for it and it holds nothing; it is drawn when it is next shown.
      if(mode==='full'&&!shown(node)){if(last.has(node)){node.innerHTML='';last.delete(node)}continue}
      write(node,insightsHtml(model,{mode}));
    }
    for(const node of summaries){const text=insightsSummary(model);if(node.textContent!==text)node.textContent=text}
    // The field line is drawn only from a report that holds together; otherwise its place is simply empty.
    const line=fieldLineHtml(fieldLineModel(model));
    for(const node of lines){if(last.get(node)!==line){node.innerHTML=line;last.set(node,line)}node.hidden=!line}
    keepFactsWhole(document.getElementById?.('leaderNote'));
    return model;
  };
  document.addEventListener('poolcenter:update',event=>{if(event?.detail?.contest==='pickem')render()});
  // The full report may have come into view: its fold was opened, or its view was.
  document.addEventListener('toggle',event=>{if(event?.target?.matches?.('[data-insights-fold]'))render()},true);
  document.addEventListener('poolcenter:viewchange',()=>render());
  // "Full report" on Home leads to the report itself: its fold opens, and it is brought into view.
  document.addEventListener('click',event=>{
    if(!event?.target?.closest?.('[data-insights-open]'))return;
    const folds=[...document.querySelectorAll('[data-insights-fold]')];
    for(const fold of folds)fold.open=true;
    render();
    globalThis.requestAnimationFrame?.(()=>{render();folds[0]?.scrollIntoView?.({block:'start'})});
  });
  render();
  return{render};
}
if(typeof document!=='undefined'&&typeof document.querySelectorAll==='function'&&(document.querySelectorAll('[data-insights]').length||document.querySelectorAll('[data-field-line]').length))boot();
