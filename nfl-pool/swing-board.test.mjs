// Swing Games board regressions (swing-board.js): the board is the Swing Games card's own checked games (swing-card.js
// refuses what it refuses), joined by game with the insights snapshot (ownership counts, projected full-pool ranks) and the
// Picks snapshot (team colours, logos, kickoffs) only when those are the same published week. The rooting guide, the
// against-the-grain marks, the states the board says in words, the markup and its escaping, and the page part.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {swingBoardModel,swingBoardSummary,swingBoardHtml,swingJumpText} from './swing-board.js';
import {monograms,markMap} from './entry-marks.js';

const failures=[];
const check=async(name,fn)=>{try{await fn()}catch(error){failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
const NOW=Date.parse('2026-10-11T19:42:10Z'),iso=ms=>new Date(ms).toISOString(),OPTS={now:NOW,href:'https://example.test/nfl-pool/?view=games',timeZone:'America/New_York'};
const entry=(name,w,l,left,groupRank,field,o={})=>({name,w,l,left,groupRank,leader:groupRank===1,noPicks:false,tiebreakDelta:null,field,...o});
const rank=(r,tieCount,topPercent,behind)=>({rank:r,tieCount,label:`${tieCount>1?'T-':'#'}${r}`,topPercent,behind});
const place=(r,tieCount)=>({rank:r,tieCount,label:`${tieCount>1?'T-':'#'}${r}`});
const game=(index,away,home,awayPickers,homePickers,awayPct,o={})=>({index,status:'Sun 4:25 PM EDT',live:false,awayScore:null,homeScore:null,
  away:{team:away,pickers:awayPickers.map(name=>({name,out:name==='Thaddeus'})),field:awayPct===null?null:{pct:awayPct,total:87},impact:`helps ${awayPickers.join(', ')||'nobody'}`},
  home:{team:home,pickers:homePickers.map(name=>({name,out:name==='Thaddeus'})),field:awayPct===null?null:{pct:100-awayPct,total:87},impact:`helps ${homePickers.join(', ')||'nobody'}`},
  tieImpact:'0 pts to all · 3 contenders remain',...o});
const swings=(o={})=>({ready:true,contest:'swings',season:2026,week:5,revision:2,games:{total:16,final:12,void:0,live:1,remaining:4},fieldSize:87,tiebreak:{final:false,void:false},
  entries:[entry('D.C.',10,2,4,1,rank(3,1,4,1)),entry('JC',9,3,4,2,rank(8,5,10,2)),entry('DJS',9,3,4,2,rank(8,5,10,2)),entry('Thaddeus',7,5,4,4,rank(41,9,48,4))],
  feed:{fetchedAt:iso(NOW-8000),failed:false,incomplete:false,warnings:0,review:false},hold:false,rulingsStale:false,publishedStale:false,
  race:{outcomes:81,racePaths:9,items:[{name:'D.C.',status:'ALIVE',note:'Ceiling 14 wins'},{name:'JC',status:'ALIVE',note:'Ceiling 13 wins'},{name:'DJS',status:'ALIVE',note:'Ceiling 13 wins'},{name:'Thaddeus',status:'OUT',note:'Cannot finish first'}]},
  swingGames:[game(12,'NYJ','NE',['JC'],['D.C.','DJS','Thaddeus'],46,{status:'3rd 7:41',live:true,awayScore:14,homeScore:10}),game(13,'LAC','LV',['D.C.','JC','Thaddeus'],['DJS'],74),game(15,'TB','CAR',['D.C.','JC'],['DJS','Thaddeus'],68)],...o});
const filler=n=>Array.from({length:n},(_,i)=>({index:i,away:'AAA',home:'BBB',kickoff:null,tiebreak:false,swing:null}));
const insights=(o={})=>({ready:true,contest:'insights',season:2026,week:5,revision:2,fieldSize:87,verified:true,contrarianPct:35,agreement:{total:16,split:9,splitOpen:3},
  entries:[{name:'D.C.',noPicks:false,...place(3,1)},{name:'JC',noPicks:false,...place(8,5)},{name:'DJS',noPicks:false,...place(8,5)},{name:'Thaddeus',noPicks:false,...place(41,9)}],
  games:[...filler(12),
    {index:12,swing:{away:[{name:'D.C.',...place(9,8)},{name:'JC',...place(3,5)},{name:'DJS',...place(20,6)},{name:'Thaddeus',...place(45,7)}],home:[{name:'D.C.',...place(1,4)},{name:'JC',...place(22,9)},{name:'DJS',...place(6,3)},{name:'Thaddeus',...place(41,9)}]}},
    {index:13,swing:{away:[{name:'D.C.',...place(2,6)},{name:'JC',...place(7,4)},{name:'DJS',...place(15,9)},{name:'Thaddeus',...place(40,9)}],home:[{name:'D.C.',...place(4,6)},{name:'JC',...place(12,7)},{name:'DJS',...place(5,2)},{name:'Thaddeus',...place(44,9)}]}},
    {index:14,swing:null},{index:15,swing:null}],...o});
const team=(code,color)=>({code,color,logo:`https://a.espncdn.com/i/teamlogos/nfl/500/${code.toLowerCase()}.png`});
const picks=(o={})=>({ready:true,contest:'pickem',season:2026,week:5,revision:2,
  games:[...filler(12),{index:12,away:team('NYJ','#125740'),home:team('NE','#002244'),kickoff:'2026-10-11T17:00:00Z',kind:'live',issue:null,hold:null,tiebreak:false},{index:13,away:team('LAC','#0080C6'),home:team('LV','#000000'),kickoff:'2026-10-12T00:20:00Z',kind:'upcoming',issue:null,hold:null,tiebreak:false},
    {index:14,away:team('SEA','#002244'),home:team('MIN','#4F2683'),kickoff:null,kind:'upcoming',issue:null,hold:null,tiebreak:false},{index:15,away:team('TB','#D50A0A'),home:team('CAR','#0085CA'),kickoff:'2026-10-13T00:15:00Z',kind:'upcoming',issue:null,hold:null,tiebreak:true}],...o});
const all=(o={})=>({swings:swings(),insights:insights(),picks:picks(),...o});

await check('the board is the Swing Games card’s own games: a snapshot the card refuses is refused here with the card’s reason, and the published list stays',()=>{
  assert.deepEqual(swingBoardModel({},OPTS),{state:'unavailable',reason:'Swing Games have not loaded. Reload the page to try again.'});
  assert.deepEqual(swingBoardModel({swings:{ready:false,reason:'Scores for this week are still loading.'}},OPTS),{state:'loading',reason:'Scores for this week are still loading.'});
  assert.equal(swingBoardModel({swings:{ready:false,reason:'Swing Games are updating. Share again in a moment.'}},OPTS).state,'loading');
  assert.equal(swingBoardModel({swings:swings({contest:'pickem'})},OPTS).state,'unavailable');
  assert.match(swingBoardModel({swings:swings({revision:0})},OPTS).reason,/publication record/);
  assert.match(swingBoardModel({swings:swings({swingGames:[game(12,'NYJ','NYJ',['JC'],['D.C.'],46)]})},OPTS).reason,/same team twice/);
  assert.match(swingBoardModel({swings:swings({swingGames:[game(12,'NYJ','NE',['Somebody else'],['D.C.'],46)]})},OPTS).reason,/picks are inconsistent/);
  assert.deepEqual(['unavailable','loading'].map(state=>swingBoardSummary({state})),['—','Loading…']);
  assert.equal(swingBoardHtml({state:'unavailable',reason:'<b>x</b>'}),'<p class="sb-off">&lt;b&gt;x&lt;/b&gt;</p>');
});
await check('each remaining Swing Game: both sides with their tracked entries, the field’s split, what either result does, and the projected full-pool ranks',()=>{
  const m=swingBoardModel(all(),OPTS);
  assert.equal(m.state,'ready');assert.deepEqual([m.season,m.week,m.revision,m.claim,m.verified,m.hasField,m.remaining,m.live],[2026,5,2,'LIVE',true,true,3,1]);
  assert.deepEqual(m.split,{total:16,split:9});assert.deepEqual(m.games.map(g=>g.index),[12,13,15],'the games in the page’s own order');
  const [nyj,lac,tb]=m.games;
  assert.deepEqual([nyj.status,nyj.live,nyj.score,nyj.kickoff,nyj.tiebreak],['3rd 7:41',true,{away:14,home:10},null,false]);
  assert.deepEqual([nyj.away.code,nyj.away.color,nyj.away.logo,nyj.away.pct,nyj.away.total,nyj.away.against],['NYJ','#125740','https://a.espncdn.com/i/teamlogos/nfl/500/nyj.png',46,87,false]);
  assert.deepEqual(nyj.away.pickers,[{name:'JC',out:false,mark:'JC'}]);assert.deepEqual(nyj.home.pickers,[{name:'D.C.',out:false,mark:'DC'},{name:'DJS',out:false,mark:'DJS'},{name:'Thaddeus',out:true,mark:'TH'}]);
  assert.deepEqual([m.contrarianPct,m.guide.map(e=>e.mark)],[35,['DC','JC','DJS','TH']]);
  assert.deepEqual(nyj.away.ranks.map(r=>[r.name,r.label,r.move]),[['D.C.','T-9',-6],['JC','T-3',5],['DJS','T-20',-12],['Thaddeus','T-45',-4]],'a move is places gained on the current full-pool rank');
  assert.deepEqual(nyj.home.ranks.map(r=>[r.name,r.label,r.move]),[['D.C.','T-1',2],['JC','T-22',-14],['DJS','T-6',2],['Thaddeus','T-41',0]]);
  assert.deepEqual([lac.live,lac.score,lac.kickoff,lac.home.pct,lac.home.against,lac.away.against],[false,null,'Sun, 8:20 PM EDT',26,true,false],'an upcoming game shows its Eastern kickoff, and 35% of the field or less is against the grain');
  assert.equal(lac.away.impact,'helps D.C., JC, Thaddeus');assert.equal(lac.tieImpact,'0 pts to all · 3 contenders remain');
  assert.deepEqual([tb.tiebreak,tb.away.ranks,tb.home.pct,tb.home.against],[true,null,32,true],'a game with no projection carries none, and the tiebreak game says so');
  assert.equal(swingBoardSummary(m),'3 left · 1 live');
});
await check('the rooting guide: each tracked entry’s side in every remaining Swing Game, with the field’s share and the race status',()=>{
  const m=swingBoardModel(all(),OPTS);
  assert.deepEqual(m.guide.map(e=>[e.name,e.status,e.noPicks,e.needs.map(n=>`${n.team} ${n.pct}${n.against?'*':''}`).join(' ')]),
    [['D.C.','ALIVE',false,'NE 54 LAC 74 TB 68'],['JC','ALIVE',false,'NYJ 46 LAC 74 TB 68'],['DJS','ALIVE',false,'NE 54 LV 26* CAR 32*'],['Thaddeus','OUT',false,'NE 54 LAC 74 CAR 32*']]);
  const partial=swingBoardModel(all({swings:swings({swingGames:[game(13,'LAC','LV',['D.C.'],['DJS'],74)]})}),OPTS);
  assert.deepEqual(partial.guide.map(e=>e.needs.map(n=>n.team)),[['LAC'],[],['LV'],[]],'an entry with no pick in a game is not given a side');
  // An entry that submitted no picks sits last in the standings and has no side in any game.
  const [dc,jc,djs,thad]=swings().entries;
  const none=swingBoardModel(all({swings:swings({entries:[dc,{...djs,groupRank:2},{...thad,groupRank:3},{...jc,noPicks:true,w:0,l:12,left:4,groupRank:4,leader:false}],
    swingGames:swings().swingGames.map(g=>({...g,away:{...g.away,pickers:g.away.pickers.filter(p=>p.name!=='JC')}}))})}),OPTS);
  assert.equal(none.state,'ready',none.reason);assert.deepEqual(none.guide.map(e=>e.name),['D.C.','DJS','Thaddeus','JC']);assert.deepEqual([none.guide[3].noPicks,none.guide[3].needs],[true,[]]);
  const noneHtml=swingBoardHtml(none);
  assert.match(noneHtml,/<th scope="col"><span class="sb-mk"><b aria-hidden="true">JC<\/b><span class="pc-sr">JC<\/span><\/span><small class="sb-race sb-race-alive">ALIVE<\/small><\/th><\/tr><\/thead>/,'the entry keeps its column, last');
  assert.equal(noneHtml.split('<td class="sb-cell is-none"><span aria-hidden="true">—</span><span class="pc-sr">no picks</span></td></tr>').length-1,3,'and every game says it has no pick there');
});
await check('the insights and Picks snapshots only add to the card’s games, and only when they are the same published week',()=>{
  const bare=swingBoardModel({swings:swings()},OPTS);
  assert.deepEqual([bare.state,bare.hasField,bare.verified,bare.split],['ready',false,false,null]);
  assert.deepEqual(bare.games.map(g=>[g.away.code,g.away.color,g.away.logo,g.away.ranks,g.kickoff,g.tiebreak]),[['NYJ',null,null,null,null,false],['LAC',null,null,null,null,false],['TB',null,null,null,null,false]]);
  assert.deepEqual(bare.games.map(g=>g.away.pct),[46,74,68],'the field’s split is the card’s own');
  for(const stale of [{week:6},{revision:3},{season:2025},{ready:false},{fieldSize:null}])
    assert.deepEqual([swingBoardModel(all({insights:insights(stale)}),OPTS).hasField,swingBoardModel(all({insights:insights(stale)}),OPTS).games[0].away.ranks],[false,null],JSON.stringify(stale));
  assert.equal(swingBoardModel(all({picks:picks({week:4})}),OPTS).games[0].away.logo,null,'another week’s logos and kickoffs are not used');
  const unverified=swingBoardModel(all({insights:insights({verified:false,games:insights().games.map(g=>({...g,swing:null}))})}),OPTS);
  assert.deepEqual([unverified.hasField,unverified.verified,unverified.games[0].away.ranks],[true,false,null]);
  const odd=swingBoardModel(all({picks:picks({games:picks().games.map(g=>g.index===12?{...g,away:{code:'NYJ',color:'javascript:alert(1)',logo:'http://evil.test/x.png'}}:g)})}),OPTS);
  assert.deepEqual([odd.games[0].away.color,odd.games[0].away.logo],[null,null],'only a hex colour and an https logo are used');
  const noField=swingBoardModel({swings:swings({fieldSize:null,entries:swings().entries.map(e=>({...e,field:null})),swingGames:swings().swingGames.map(g=>({...g,away:{...g.away,field:null},home:{...g.home,field:null}}))}),picks:picks()},OPTS);
  assert.deepEqual([noField.state,noField.games[0].away.pct,noField.games[0].away.against,noField.guide[0].needs[0].pct],['ready',null,false,null]);
});
await check('the board says in words what it cannot show as live: a qualified state, paused projections, an unpublished field, no Swing Games left',()=>{
  const delayed=swingBoardModel(all({swings:swings({feed:{...swings().feed,fetchedAt:iso(NOW-90000)}})}),OPTS);
  assert.equal(delayed.claim,'DELAYED');assert.match(swingBoardHtml(delayed),/^<p class="sb-claim">DELAYED\. The board shows the last verified picture\.<\/p>/);
  const stale=swingBoardHtml(swingBoardModel(all({swings:swings({publishedStale:true,rulingsStale:true})}),OPTS));
  assert.match(stale,/^<p class="sb-claim">PUBLISHED DATA STALE · RULINGS STALE\. The board shows the last verified picture\.<\/p>/);
  assert.equal(swingBoardHtml(swingBoardModel(all(),OPTS)).includes('sb-claim'),false,'a live, verified week needs no qualifier');
  const paused=swingBoardHtml(swingBoardModel(all({insights:insights({verified:false,games:insights().games.map(g=>({...g,swing:null}))})}),OPTS));
  assert.match(paused,/<p class="sb-claim">Full-pool rank projections pause until the scores, the rulings and the publication are all verified\.<\/p>/);assert.equal(paused.includes('sb-rank-table'),false);
  const noField=swingBoardHtml(swingBoardModel({swings:swings({fieldSize:null,entries:swings().entries.map(e=>({...e,field:null})),swingGames:swings().swingGames.map(g=>({...g,away:{...g.away,field:null},home:{...g.home,field:null}}))})},OPTS));
  assert.match(noField,/<p class="sb-noown">Full-field ownership was not published for this week\.<\/p>/);assert.equal(noField.includes('sb-own"'),false);
  assert.match(noField,/The side each entry is on in the Swing Games still to be decided\.<\/p>/);assert.equal(noField.includes('sb-key'),false,'no share, so nothing is against the grain');
  const done=swingBoardModel(all({swings:swings({swingGames:[]})}),OPTS);
  assert.equal(swingBoardSummary(done),'None left');
  assert.match(swingBoardHtml(done),/<p class="sb-lead">0 Swing Games left · the group split on 9 of 16 games<\/p><p class="sb-off">No Swing Games remain\. The race is decided by finalized results and, if needed, the tiebreak\.<\/p>$/);
});
await check('the markup: the lead line, the rooting guide as one table (games down, entries across), then a short article per game with labelled ownership and both camps, what each result does folded under it',()=>{
  const html=swingBoardHtml(swingBoardModel(all(),OPTS));
  assert.match(html,/^<p class="sb-lead">3 Swing Games left · 1 live · the group split on 9 of 16 games<\/p><section class="sb-guide" aria-label="Rooting guide">/);
  // A column for each tracked entry: its mark (the name for a screen reader) and its race status; an entry out of the race is struck.
  assert.match(html,/<thead><tr><th scope="col">Game<\/th><th scope="col"><span class="sb-mk"><b aria-hidden="true">DC<\/b><span class="pc-sr">D\.C\.<\/span><\/span><small class="sb-race sb-race-alive">ALIVE<\/small><\/th>/);
  assert.match(html,/<th scope="col" class="is-out"><span class="sb-mk is-out"><b aria-hidden="true">TH<\/b><span class="pc-sr">Thaddeus \(out of the race\)<\/span><\/span><small class="sb-race sb-race-out">OUT<\/small><\/th><\/tr><\/thead>/);
  // A row for each remaining Swing Game, the live one said so; each cell the side that entry is on and the field's share of it.
  assert.match(html,/<tbody><tr class="is-live"><th scope="row"><b>NYJ–NE<\/b><small>3rd 7:41<\/small><\/th><td class="sb-cell"><b>NE<\/b><small>54%<\/small><\/td><td class="sb-cell"><b>NYJ<\/b><small>46%<\/small><\/td><td class="sb-cell"><b>NE<\/b><small>54%<\/small><\/td><td class="sb-cell"><b>NE<\/b><small>54%<\/small><\/td><\/tr>/);
  assert.match(html,/<tr><th scope="row"><b>LAC–LV<\/b><small>Sun, 8:20 PM EDT<\/small><\/th><td class="sb-cell"><b>LAC<\/b><small>74%<\/small><\/td><td class="sb-cell"><b>LAC<\/b><small>74%<\/small><\/td><td class="sb-cell is-against"><b>LV<\/b><small>26%<sup aria-hidden="true">†<\/sup><span class="pc-sr"> against the grain<\/span><\/small><\/td>/);
  assert.equal((html.match(/<table class="sb-matrix">/g)||[]).length,1);assert.equal(html.slice(html.indexOf('<table class="sb-matrix">'),html.indexOf('</table>')).split('<tr').length-1,4,'one head row and one row per game');
  // Against the grain is a mark with a key, not a colour alone.
  assert.match(html,/<p class="sb-key"><span aria-hidden="true">†<\/span> Against the grain: 35% of the field or less made that pick\.<\/p><p class="sb-note">The word under each entry is its place in the race among your tracked entries only\. It does not mean first place in the full pool\.<\/p><\/section>/,'ALIVE and OUT are said to be the tracked group’s race where they are shown');
  assert.equal(html.split('<article class="sb-game').length-1,3);
  assert.match(html,/<article class="sb-game is-live" data-game="12" aria-label="NYJ at NE, 3rd 7:41">/);
  assert.match(html,/<span class="sb-logo" aria-hidden="true"><span class="sb-logo-code">NYJ<\/span><img src="https:\/\/a\.espncdn\.com\/i\/teamlogos\/nfl\/500\/nyj\.png" alt="" loading="lazy" decoding="async" onerror="this\.hidden=true"><\/span><b>NYJ<\/b>/);
  assert.equal(/--tc|style="(?!width:)/.test(html),false,'a team’s colour stays inside its logo: the only inline style is a bar’s width');
  assert.match(html,/<span class="sb-mid"><span class="sb-score">14–10<\/span><span class="sb-status is-live">3rd 7:41<\/span><\/span>/);
  assert.match(html,/<span class="sb-mid"><span class="sb-at">at<\/span><span class="sb-status">Sun, 8:20 PM EDT<\/span><\/span>/);
  assert.match(html,/<div class="sb-own" aria-label="Full-field pick ownership: LAC 74%, LV 26% of 87 entries"><span class="sb-pct">74%<\/span><span class="sb-bar" aria-hidden="true"><i style="width:74%"><\/i><\/span><span class="sb-pct is-against">26%<sup aria-hidden="true">†<\/sup><\/span><\/div>/);
  // Who is on which side, under the two ends of the bar.
  assert.match(html,/<div class="sb-camps"><div class="sb-camp"><span class="sb-label">On LAC<\/span><div class="sb-marks"><span class="sb-mk"><b aria-hidden="true">DC<\/b><span class="pc-sr">D\.C\.<\/span><\/span><span class="sb-mk"><b aria-hidden="true">JC<\/b><span class="pc-sr">JC<\/span><\/span><span class="sb-mk is-out"><b aria-hidden="true">TH<\/b><span class="pc-sr">Thaddeus \(out of the race\)<\/span><\/span><\/div><\/div><div class="sb-camp sb-home"><span class="sb-label">On LV<\/span><div class="sb-marks"><span class="sb-mk"><b aria-hidden="true">DJS<\/b><span class="pc-sr">DJS<\/span><\/span><\/div><\/div><\/div>/);
  // What either result would do opens under the game: the words, then each entry's rank and its change under headed columns.
  assert.match(html,/<details class="sb-more"><summary>What each result does<\/summary><div class="sb-sides"><div class="sb-side"><p class="sb-impact"><b>If LAC wins<\/b> helps D\.C\., JC, Thaddeus<\/p><table class="sb-rank-table" aria-label="Full-pool rank if LAC wins"><thead><tr><th scope="col">Entry<\/th><th scope="col">Rank<\/th><th scope="col">Change<\/th><\/tr><\/thead><tbody><tr class="up"><th scope="row">D\.C\.<\/th><td>T-2<\/td><td><span aria-hidden="true">▲1<\/span><span class="pc-sr">up 1<\/span><\/td><\/tr>/);
  assert.match(html,/<tr class="flat"><th scope="row">Thaddeus<\/th><td>T-41<\/td><td><span aria-hidden="true">–<\/span><span class="pc-sr">no change<\/span><\/td><\/tr>/);
  assert.match(html,/<p class="sb-tie"><b>If they tie<\/b> 0 pts to all · 3 contenders remain · This is the tiebreak game\.<\/p><\/details><\/article>/);
  assert.equal((html.match(/<details class="sb-more">/g)||[]).length,3,'every game is drawn short; none starts open');
  const bare=swingBoardHtml(swingBoardModel({swings:swings()},OPTS));
  assert.match(bare,/<span class="sb-logo" aria-hidden="true"><span class="sb-logo-code">NYJ<\/span><\/span>/,'without the Picks snapshot a team is its code, with no image request');
  assert.equal(swingJumpText(swingBoardModel(all(),OPTS)),'1 Swing Game live · 3 left · rooting guide ↓');
  assert.equal(swingJumpText(swingBoardModel(all({swings:swings({swingGames:swings().swingGames.filter(g=>!g.live),games:{total:16,final:12,void:0,live:0,remaining:4}})}),OPTS)),'2 Swing Games left · rooting guide ↓');
  assert.deepEqual([swingJumpText(swingBoardModel(all({swings:swings({swingGames:[]})}),OPTS)),swingJumpText({state:'loading'})],['',''],'nothing to lead to: no line');
});
await check('a game that is stopped is not live, even where the feed still says it is under way: its score as it stood, no live colour, not counted live',()=>{
  const live=swingBoardModel(all(),OPTS).games.find(g=>g.index===12);
  assert.deepEqual([live.live,live.stopped,live.score],[true,false,{away:14,home:10}]);
  // Three ways the page says a game is stopped: the feed halted it, the page reports a problem with it, it is on hold.
  const cases=[['halted by the feed',{swings:swings({swingGames:swings().swingGames.map(g=>g.index===12?{...g,status:'Suspended',halted:true}:g)})}],
    ['a feed issue on the game',{swings:swings({swingGames:swings().swingGames.map(g=>g.index===12?{...g,status:'Suspended'}:g)}),picks:picks({games:picks().games.map(g=>g.index===12?{...g,issue:'NYJ-NE: game halted (STATUS_SUSPENDED), not graded; awaiting a pool ruling or official resolution'}:g)})}],
    ['on hold',{swings:swings({swingGames:swings().swingGames.map(g=>g.index===12?{...g,status:'Suspended'}:g)}),picks:picks({games:picks().games.map(g=>g.index===12?{...g,hold:'incident'}:g)})}]];
  for(const [label,patch] of cases){
    const model=swingBoardModel(all(patch),OPTS),game=model.games.find(g=>g.index===12),html=swingBoardHtml(model);
    assert.deepEqual([model.state,game.live,game.stopped,game.score,game.status,model.live],['ready',false,true,{away:14,home:10},'Suspended',0],label);
    assert(html.includes('<article class="sb-game" data-game="12" aria-label="NYJ at NE, Suspended">'),`${label}: the game is not marked live`);
    assert(html.includes('<span class="sb-score">14–10</span><span class="sb-status">Suspended</span>'),`${label}: the score as it stood, the status in plain ink`);
    assert(html.includes('<tr><th scope="row"><b>NYJ–NE</b><small>Suspended</small></th>'),`${label}: and on its row of the rooting guide`);
    assert.doesNotMatch(html,/is-live/,`${label}: nothing on the board is in the live colour`);
    assert.equal(swingJumpText(model),'3 Swing Games left · rooting guide ↓',`${label}: no game is counted live`);
  }
});
await check('a kickoff time stands in for the status only of a game that is simply scheduled: on hold, postponed or with a feed issue, the page’s own status is shown',()=>{
  const lac=(status,facts={})=>{
    const model=swingBoardModel(all({swings:swings({swingGames:swings().swingGames.map(g=>g.index===13?{...g,status}:g)}),picks:picks({games:picks().games.map(g=>g.index===13?{...g,...facts}:g)})}),OPTS);
    assert.equal(model.state,'ready');
    return{game:model.games.find(g=>g.index===13),html:swingBoardHtml(model)};
  };
  const plain=lac('Sun 4:25 PM EDT');
  assert.deepEqual([plain.game.status,plain.game.kickoff],['Sun 4:25 PM EDT','Sun, 8:20 PM EDT']);
  for(const [status,facts,why] of [['HOLD',{kind:'hold',hold:'Ruling information unusable'},'a game on hold'],['Postponed',{},'a postponed game'],['Delayed',{},'a delayed game'],
    ['Sun 4:25 PM EDT',{issue:'the feed and the schedule disagree'},'a game the feed has an issue with'],['Sun 4:25 PM EDT',{kind:'final'},'a game the page no longer calls upcoming']]){
    const shown=lac(status,facts);
    assert.equal(shown.game.kickoff,null,why);
    assert(shown.html.includes(`<span class="sb-at">at</span><span class="sb-status">${status}</span>`),`${why}: the game shows its status`);
    assert(shown.html.includes(`<th scope="row"><b>LAC–LV</b><small>${status}</small></th>`),`${why}: so does its row in the rooting guide`);
    assert.equal(shown.html.includes('Sun, 8:20 PM EDT'),false,`${why}: no kickoff time is printed in its place`);
  }
});
await check('everything a snapshot names reaches the page as text',()=>{
  const evil='<img src=x onerror=alert(1)>';
  const s=swings({entries:swings().entries.map((e,i)=>i?e:{...e,name:evil}),race:{...swings().race,items:swings().race.items.map((x,i)=>i?x:{...x,name:evil,status:'<i>ALIVE</i>'})},
    swingGames:swings().swingGames.map(g=>({...g,status:g.live?'<b>3rd</b>':g.status,tieImpact:'<u>tie</u>',away:{...g.away,impact:'<s>helps</s>',pickers:g.away.pickers.map(p=>p.name==='D.C.'?{...p,name:evil}:p)},home:{...g.home,pickers:g.home.pickers.map(p=>p.name==='D.C.'?{...p,name:evil}:p)}}))});
  const html=swingBoardHtml(swingBoardModel({swings:s,insights:insights({entries:insights().entries.map((e,i)=>i?e:{...e,name:evil}),games:insights().games.map(g=>g.swing?{...g,swing:{away:g.swing.away.map((x,i)=>i?x:{...x,name:evil}),home:g.swing.home.map((x,i)=>i?x:{...x,name:evil})}}:g)}),picks:picks()},OPTS));
  for(const raw of ['<img src=x','<b>3rd</b>','<u>tie</u>','<s>helps</s>','<i>ALIVE</i>'])assert.equal(html.includes(raw),false,raw);
  assert(html.includes('&lt;img src=x onerror=alert(1)&gt;')&&html.includes('&lt;u&gt;tie&lt;/u&gt;'));
});

// ---- The page part: the board replaces the published list only once it can be drawn.
await check('boot asks the three snapshots, draws the board and marks the card; while the board cannot be drawn it stays hidden and the published list stays',async()=>{
  const listeners={},classes=new Set(),card={classList:{toggle:(name,on)=>{if(on)classes.add(name);else classes.delete(name)}}},jump={hidden:true,textContent:''};
  // The stand-in board keeps one game node, so an opened game can be followed across a redraw.
  const gameNode={dataset:{game:'12'},more:{open:false},querySelector(sel){return sel==='.sb-more'?this.more:null}};
  const root={hidden:true,html:'',get innerHTML(){return this.html},set innerHTML(v){this.html=v;gameNode.more={open:false}},closest:sel=>sel==='.swings'?card:null,querySelectorAll:sel=>sel==='.sb-game'&&root.html.includes('data-game="12"')?[gameNode]:[]};
  const answers={swings:()=>swings({feed:{...swings().feed,fetchedAt:iso(Date.now()-2000)}}),insights:()=>insights(),picks:()=>picks()},asked=[];
  globalThis.document={getElementById:id=>id==='swingBoard'?root:id==='swingJump'?jump:null,addEventListener:(type,fn)=>{(listeners[type]||=[]).push(fn)},dispatchEvent:event=>{for(const fn of listeners[event.type]||[])fn(event);return true}};
  globalThis.location={href:'https://example.test/nfl-pool/?view=games'};
  document.addEventListener('poolcenter:share',event=>{asked.push(`share:${event.detail.contest}`);if(event.detail.contest==='swings')event.detail.snapshot=answers.swings()});
  document.addEventListener('poolcenter:insights',event=>{asked.push('insights');event.detail.snapshot=answers.insights()});
  document.addEventListener('poolcenter:picks',event=>{asked.push('picks');event.detail.snapshot=answers.picks()});
  const timers=[],realSetInterval=globalThis.setInterval;globalThis.setInterval=(...a)=>{timers.push(a);return 0};
  try{
    const {boot}=await import('./swing-board.js?page=1');
    assert.deepEqual(asked,['share:swings','insights','picks'],'the three snapshots are read in the same instant');
    assert.equal(root.hidden,false);assert.match(root.innerHTML,/^<p class="sb-lead">3 Swing Games left/);assert(classes.has('is-board-ready'));assert.deepEqual(timers,[]);
    assert.deepEqual([jump.hidden,jump.textContent],[false,'1 Swing Game live · 3 left · rooting guide ↓'],'the line at the top of Games leads down to the board');
    gameNode.more.open=true;document.dispatchEvent({type:'poolcenter:update',detail:{contest:'pickem'}});assert.equal(gameNode.more.open,true,'a game someone opened stays open when the board is redrawn');
    answers.swings=()=>({ready:false,reason:'Another week is loading. Share again once it is on screen.'});
    document.dispatchEvent({type:'poolcenter:update',detail:{contest:'survivor'}});assert.equal(root.hidden,false,'a Survivor announcement changes nothing');
    document.dispatchEvent({type:'poolcenter:update',detail:{contest:'pickem'}});
    assert.equal(root.hidden,true);assert.equal(root.innerHTML,'');assert.equal(classes.has('is-board-ready'),false,'the published list shows again while the board cannot be drawn');assert.deepEqual([jump.hidden,jump.textContent],[true,'']);
    answers.swings=()=>swings({feed:{...swings().feed,fetchedAt:iso(Date.now()-2000)},swingGames:[]});document.dispatchEvent({type:'poolcenter:update',detail:{contest:'pickem'}});
    assert.equal(root.hidden,false);assert.match(root.innerHTML,/No Swing Games remain/);
    globalThis.document={getElementById:()=>null};assert.equal(boot(),null);
  }finally{globalThis.setInterval=realSetInterval;delete globalThis.document;delete globalThis.location}
});
await check('in the page’s own game rows (the games grid, and Home’s Game Watch) a game the page reports as stopped loses the live mark on every view; the markup is otherwise left as the page drew it',async()=>{
  const listeners={},root={hidden:true,html:'',get innerHTML(){return this.html},set innerHTML(v){this.html=v},closest:()=>null,querySelectorAll:()=>[]};
  // Three rows the page drew as live: one being played, one the feed halted, one on hold.
  const row=(away,home)=>{const classes=new Set(['game','live']);return{away,home,classes,classList:{toggle:(name,on)=>{if(on)classes.add(name);else classes.delete(name)}},
    querySelectorAll:sel=>sel==='.abbr'?[{textContent:away},{textContent:` ${home} `}]:[]}};
  const rows=[row('NYJ','NE'),row('LAC','LV'),row('TB','CAR')],grid={asked:[],querySelectorAll(sel){this.asked.push(sel);return rows}};
  // Home's Game Watch is the same rows drawn a second time: live games first, so the stopped one leads it.
  const watch=[row('LAC','LV'),row('NYJ','NE')],preview={asked:[],querySelectorAll(sel){this.asked.push(sel);return watch}},view={hidden:false},asked=[];
  let games=picks().games.map(g=>g.index===13?{...g,issue:'LAC-LV: game halted (STATUS_SUSPENDED), not graded; awaiting a pool ruling or official resolution'}:g.index===15?{...g,hold:'incident'}:g);
  root.closest=sel=>sel==='[data-view-panel]'?view:null;
  globalThis.document={getElementById:id=>id==='swingBoard'?root:id==='gamegrid'?grid:id==='homeGamePreview'?preview:null,addEventListener:(type,fn)=>{(listeners[type]||=[]).push(fn)},dispatchEvent:event=>{for(const fn of listeners[event.type]||[])fn(event);return true}};
  globalThis.location={href:'https://example.test/nfl-pool/?view=games'};
  document.addEventListener('poolcenter:share',event=>{asked.push('swings');if(event.detail.contest==='swings')event.detail.snapshot=swings({feed:{...swings().feed,fetchedAt:iso(Date.now()-2000)}})});
  document.addEventListener('poolcenter:insights',event=>{asked.push('insights');event.detail.snapshot=insights()});
  document.addEventListener('poolcenter:picks',event=>{asked.push('picks');event.detail.snapshot=picks({games})});
  const update=()=>document.dispatchEvent({type:'poolcenter:update',detail:{contest:'pickem'}});
  try{
    await import('./swing-board.js?page=3');
    assert.deepEqual([grid.asked,preview.asked],[['.game.live'],['.game.live']],'only rows the page drew as live are looked at');
    assert.deepEqual(rows.map(r=>[r.away,[...r.classes].join(' ')]),[['NYJ','game live'],['LAC','game live is-stopped'],['TB','game live is-stopped']]);
    assert.deepEqual(watch.map(r=>[r.away,[...r.classes].join(' ')]),[['LAC','game live is-stopped'],['NYJ','game live']],'the same game is marked where Home shows it');
    // The feed calls the game ordinary again: the mark goes with the next announcement.
    games=picks().games;update();
    assert.deepEqual([...rows,...watch].map(r=>[...r.classes].join(' ')),['game live','game live','game live','game live','game live']);
    // Home is the view on screen, as it is when the page opens. The page still draws both sets of rows, so they are
    // marked all the same, from the light Picks snapshot alone: nothing that costs a ranking is asked for.
    view.hidden=true;asked.length=0;
    games=picks().games.map(g=>g.index===13?{...g,issue:'LAC-LV: game halted (STATUS_SUSPENDED), not graded'}:g);update();
    assert.deepEqual(asked,['picks']);
    assert.deepEqual(watch.map(r=>[r.away,[...r.classes].join(' ')]),[['LAC','game live is-stopped'],['NYJ','game live']]);
    assert.deepEqual(rows.map(r=>[...r.classes].join(' ')),['game live','game live is-stopped','game live']);
  }finally{delete globalThis.document;delete globalThis.location}
  const css=readFileSync(new URL('./pool-center.css',import.meta.url),'utf8');
  assert(css.includes('.game.live.is-stopped{padding-top:9px;border-top-color:var(--pc-hair);box-shadow:none}'),'no live rule over a stopped game');
  assert(css.includes('.game.live.is-stopped .status{min-width:76px;padding:0;background:none;color:var(--pc-hold);font-weight:700}'),'and its status is not the filled live label');
  assert.doesNotMatch(css,/#gamegrid \.game\.live\.is-stopped/,'the rule is not tied to the grid: Home’s rows take it too');
  // The Pick Board's card for such a game carries the page's own flag; the stylesheet reads it, so no script has to
  // mark a card the board redraws on every update.
  assert(css.includes('.pm-card.pm-kind-live:has(.pm-flag-issue){border-top-color:var(--pc-hair);box-shadow:none}'));
  assert(css.includes('.pm-card.pm-kind-live:has(.pm-flag-issue) .pm-moment{padding:0;background:none;color:var(--pc-hold)}'));
  assert(css.includes('.pm-card.pm-kind-live:has(.pm-flag-issue) .pm-status-live{display:none}'));
});
await check('a refresh that changes nothing writes nothing, a changed board keeps the opened game and the keyboard’s place, and nothing is worked out while another view is shown',async()=>{
  const listeners={},writes=[],asked=[];let focused=0;
  const summary={focus(){focused++}};
  const gameNode={dataset:{game:'12'},more:{open:false},querySelector(sel){return sel==='.sb-more'?this.more:sel==='.sb-more>summary'?summary:null}};
  const inBoard={closest:sel=>sel==='.sb-game'?gameNode:null},view={hidden:true};
  const root={hidden:true,html:'',get innerHTML(){return this.html},set innerHTML(v){this.html=v;writes.push(v.length);gameNode.more={open:false}},
    closest:sel=>sel==='[data-view-panel]'?view:null,contains:node=>node===inBoard,querySelectorAll:sel=>sel==='.sb-game'&&root.html.includes('data-game="12"')?[gameNode]:[]};
  const fixed=iso(Date.now()-2000);
  let games=swings().swingGames;
  globalThis.document={activeElement:null,getElementById:id=>id==='swingBoard'?root:null,addEventListener:(type,fn)=>{(listeners[type]||=[]).push(fn)},dispatchEvent:event=>{for(const fn of listeners[event.type]||[])fn(event);return true}};
  globalThis.location={href:'https://example.test/nfl-pool/?view=home'};
  document.addEventListener('poolcenter:share',event=>{asked.push('swings');event.detail.snapshot=swings({feed:{...swings().feed,fetchedAt:fixed},swingGames:games})});
  document.addEventListener('poolcenter:insights',event=>{asked.push('insights');event.detail.snapshot=insights()});
  document.addEventListener('poolcenter:picks',event=>{asked.push('picks');event.detail.snapshot=picks()});
  const update=()=>document.dispatchEvent({type:'poolcenter:update',detail:{contest:'pickem'}});
  try{
    await import('./swing-board.js?page=2');
    update();
    assert.deepEqual([asked.length,writes.length,root.hidden],[0,0,true],'Home is shown: no snapshot is asked for and nothing is drawn');
    view.hidden=false;document.dispatchEvent({type:'poolcenter:viewchange',detail:{view:'games',previous:'home'}});
    assert.deepEqual([asked.length,writes.length,root.hidden],[3,1,false],'Games comes into view: the board is drawn');
    update();update();
    assert.equal(writes.length,1,'the same board again is not written');
    gameNode.more.open=true;document.activeElement=inBoard;
    games=games.filter(g=>g.index!==15);update();
    assert.deepEqual([writes.length,gameNode.more.open,focused],[2,true,1],'a changed board is written once; the opened game is open and its control has the focus again');
    document.activeElement=null;games=games.filter(g=>g.index!==13);update();
    assert.deepEqual([writes.length,focused],[3,1],'focus that was elsewhere is left where it was');
    view.hidden=true;const before=asked.length;update();assert.equal(asked.length,before,'and on another view again nothing is asked');
  }finally{delete globalThis.document;delete globalThis.location}
});

assert.equal(failures.length,0,`Swing Games board regressions failed (${failures.length}):\n  ${failures.join('\n  ')}\n`);
await check('entry marks: the first letters of a name, two unless it has three or fewer, lengthened only to tell two names apart',()=>{
  assert.deepEqual(monograms(['D.C.','JC','DJS','Thaddeus']),['DC','JC','DJS','TH']);
  assert.deepEqual(monograms(['Sam','Samantha']),['SAM','SA']);assert.deepEqual(monograms(['Thaddeus','Thelma']),['THA','THE'],'two names that would share a mark each take one more letter');
  assert.deepEqual(monograms(['','—','A1']),['1','2','A1'],'a name with no letter or digit is numbered by its place');
  assert.deepEqual(monograms(['Thaddeus','Thaddeus']),['THADD1','THADD2'],'the same name twice is told apart by a number, and a mark is never longer than six characters');
  assert.deepEqual(monograms(['Smith Family 1','Smith Family 2','Team One','Team Two']),['SF1','SF2','TO','TT'],'names of several words that would share a mark take their words’ first characters');
  for(const names of [['Bob','Bob','Bob'],['Sunday Football Fans A','Sunday Football Fans B'],['A1','A','A'],['Team One','Team Two','TO']]){
    const marks=monograms(names);
    assert.equal(new Set(marks).size,names.length,`${JSON.stringify(names)} → ${JSON.stringify(marks)}: no two entries share a mark`);
    assert.ok(marks.every(m=>m.length>=1&&m.length<=6),JSON.stringify(marks));
  }
  assert.equal(markMap(['D.C.','Thaddeus']).get('Thaddeus'),'TH');assert.deepEqual(monograms([]),[]);
});

console.log('Swing Games board regressions passed: the card’s own refusals, sides, ownership and impacts, projected ranks, the rooting guide as a table, same-week joins only, qualified and paused states, markup with folded detail, the line that leads to the board, entry marks, escaping, and the page part');
