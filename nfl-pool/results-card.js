// Shareable Weekly Results card (Share Studio): the finished week as a recap. It is the Pick'em standings card's own
// snapshot and checks (buildCard validates the publication, the records, the ranks, the feed, the rulings), and it adds one
// rule of its own: a result is shared only once the week is FINAL with nothing qualifying it. A week that has not started,
// is in progress, delayed, on hold, stale or under review has standings, not results, and the refusal says so in the words
// the page uses for the week (share-render.js weekStatus). No DOM, no network, no scoring: every name, record and rank is
// the standings card's.
import {buildCard,shareLink} from './share-card.js?v=2';
import {weekStatus} from './share-render.js?v=2';

const refuse=reason=>({ok:false,reason});
export function buildResultsCard(snapshot,options={}){
  if(snapshot&&typeof snapshot==='object'&&snapshot.ready===true&&snapshot.contest!=='pickem')return refuse('The page answered for a different contest. Reload the page and try again.');
  const base=buildCard('pickem',snapshot,options);
  if(!base.ok)return base;
  if(base.status.label!=='FINAL'||base.status.flags.length)
    return refuse(`Weekly results can be shared once every game is final and verified. This week is ${[weekStatus(base.status,snapshot.games).label,...base.status.flags].join(' · ')}; the Pick’em standings can be shared meanwhile.`);
  const winners=base.rows.filter(r=>r.leader),level=winners.length===base.rows.length&&base.rows.length>1,first=winners[0];
  const names=winners.map(r=>r.name),joined=names.length>2?`${names.slice(0,-1).join(', ')} and ${names[names.length-1]}`:names.join(' and ');
  // The headline says who finished first in the tracked group, never who won the organizer's contest.
  const headline=level?'All level':names.join(' / '),verdict=level?`All ${base.rows.length} tracked entries finished ${first.record}`:winners.length>1?`${joined} share the group lead at ${first.record}`:`${joined} wins the group at ${first.record}`;
  const overall=first.overall?`${first.overall} ${first.overallOf} in the full pool`:null;
  const card={...base,contest:'results',title:'Weekly Results',headline,verdict,winners:names,level,record:first.record,overall,
    link:shareLink('pickem',snapshot,options.href),fileName:`nfl-pool-center-results-${base.season}-week-${base.week}.png`};
  const lines=[`NFL Pool Center · ${card.season} Week ${card.week} · Weekly Results`,`FINAL — ${base.status.detail}`,`${verdict}${overall&&!level&&winners.length===1?` · ${overall}`:''}`,
    ...base.rows.map(r=>`${r.rank}. ${r.name} ${r.record}${r.overall?` · ${r.overall} ${r.overallOf} overall`:''}${r.tiebreak?` · ${r.tiebreak}`:''}${r.noPicks?' · no picks submitted':''}`),
    base.fieldNote||`Pool size: ${base.fieldSize} entries`,`Snapshot ${card.snapshot} · revision ${card.revision}`,card.link];
  card.summary=lines.join('\n');
  card.shareTitle=`NFL Pool Center · ${card.season} Week ${card.week} Weekly Results`;
  card.shareText=`${card.season} Week ${card.week} results · ${verdict}\n${card.link}`;
  card.alt=`Weekly Results card, ${card.season} Week ${card.week}: ${verdict}. ${base.rows.map(r=>`${r.name} ${r.record}`).join(', ')}.`;
  return card;
}
