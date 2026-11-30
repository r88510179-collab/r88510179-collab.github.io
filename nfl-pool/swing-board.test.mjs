// Swing Games board regressions (swing-board.js): the board is the Swing Games card's own checked games (swing-card.js
// refuses what it refuses), joined by game with the insights snapshot (ownership counts, projected full-pool ranks) and the
// Picks snapshot (team colours, logos, kickoffs) only when those are the same published week. The rooting guide, the
// against-the-grain marks, the states the board says in words, the markup and its escaping, and the page part.
import assert from 'node:assert/strict';
import {swingBoardModel,swingBoardSummary,swingBoardHtml} from './swing-board.js';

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
  games:[...filler(12),{index:12,away:team('NYJ','#125740'),home:team('NE','#002244'),kickoff:'2026-10-11T17:00:00Z',tiebreak:false},{index:13,away:team('LAC','#0080C6'),home:team('LV','#000000'),kickoff:'2026-10-12T00:20:00Z',tiebreak:false},
    {index:14,away:team('SEA','#002244'),home:team('MIN','#4F2683'),kickoff:null,tiebreak:false},{index:15,away:team('TB','#D50A0A'),home:team('CAR','#0085CA'),kickoff:'2026-10-13T00:15:00Z',tiebreak:true}],...o});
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
  assert.deepEqual(nyj.away.pickers,[{name:'JC',out:false}]);assert.deepEqual(nyj.home.pickers,[{name:'D.C.',out:false},{name:'DJS',out:false},{name:'Thaddeus',out:true}]);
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
  assert.match(swingBoardHtml(none),/<tr><th scope="row">JC<small class="sb-race sb-race-alive">ALIVE<\/small><\/th><td><div class="sb-needs"><span class="sb-need is-none">No picks submitted<\/span><\/div><\/td><\/tr>/);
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
  assert.match(paused,/<p class="sb-claim">Full-pool rank projections pause until the scores, the rulings and the publication are all verified\.<\/p>/);assert.equal(paused.includes('sb-ranks'),false);
  const noField=swingBoardHtml(swingBoardModel({swings:swings({fieldSize:null,entries:swings().entries.map(e=>({...e,field:null})),swingGames:swings().swingGames.map(g=>({...g,away:{...g.away,field:null},home:{...g.home,field:null}}))})},OPTS));
  assert.match(noField,/<p class="sb-noown">Full-field ownership was not published for this week\.<\/p>/);assert.equal(noField.includes('sb-own"'),false);
  assert.match(noField,/Each entry’s side in the Swing Games still to be decided\.<\/p>/);
  const done=swingBoardModel(all({swings:swings({swingGames:[]})}),OPTS);
  assert.equal(swingBoardSummary(done),'None left');
  assert.match(swingBoardHtml(done),/<p class="sb-lead">0 Swing Games left · the group split on 9 of 16 games<\/p><p class="sb-off">No Swing Games remain\. The race is decided by finalized results and, if needed, the tiebreak\.<\/p>$/);
});
await check('the markup: the lead line, the rooting guide table, then one article per game with labelled ownership, both sides, the ranks and the tie line',()=>{
  const html=swingBoardHtml(swingBoardModel(all(),OPTS));
  assert.match(html,/^<p class="sb-lead">3 Swing Games left · 1 live · the group split on 9 of 16 games<\/p><section class="sb-guide" aria-label="Rooting guide by entry">/);
  assert.match(html,/<tr><th scope="row">DJS<small class="sb-race sb-race-alive">ALIVE<\/small><\/th><td><div class="sb-needs"><span class="sb-need"><b>NE<\/b><small>54%<\/small><\/span><span class="sb-need is-against"><b>LV<\/b><small>26%<\/small><\/span><span class="sb-need is-against"><b>CAR<\/b><small>32%<\/small><\/span><\/div><\/td><\/tr>/);
  assert.equal(html.split('<article class="sb-game').length-1,3);
  assert.match(html,/<article class="sb-game is-live" data-game="12" aria-label="NYJ at NE, 3rd 7:41">/);
  assert.match(html,/<span class="sb-logo" style="--tc:#125740" aria-hidden="true"><span class="sb-logo-code">NYJ<\/span><img src="https:\/\/a\.espncdn\.com\/i\/teamlogos\/nfl\/500\/nyj\.png" alt="" loading="lazy" decoding="async" onerror="this\.hidden=true"><\/span><b>NYJ<\/b>/);
  assert.match(html,/<span class="sb-mid"><span class="sb-score">14–10<\/span><span class="sb-status is-live">3rd 7:41<\/span><\/span>/);
  assert.match(html,/<span class="sb-mid"><span class="sb-at">at<\/span><span class="sb-status">Sun, 8:20 PM EDT<\/span><\/span>/);
  assert.match(html,/<div class="sb-own" aria-label="Full-field pick ownership: LAC 74%, LV 26% of 87 entries"><span class="sb-pct">74%<\/span><span class="sb-bar" aria-hidden="true"><i style="width:74%"><\/i><\/span><span class="sb-pct is-against">26%<\/span><small>of 87 entries<\/small><\/div>/);
  assert.match(html,/<span class="sb-label">On LV · against the grain<\/span><div class="sb-names"><span class="sb-name">DJS<\/span><\/div>/);
  assert.match(html,/<span class="sb-name is-out">Thaddeus <small>out<\/small><\/span>/);
  assert.match(html,/<p class="sb-impact"><b>If LAC wins<\/b> helps D\.C\., JC, Thaddeus<\/p><ul class="sb-ranks" aria-label="Full-pool rank if LAC wins"><li class="up"><span>D\.C\.<\/span><b>T-2<\/b><i aria-hidden="true">▲1<\/i><span class="pc-sr">up 1<\/span><\/li>/);
  assert.match(html,/<li class="flat"><span>Thaddeus<\/span><b>T-41<\/b><i aria-hidden="true">–<\/i><span class="pc-sr">no change<\/span><\/li>/);
  assert.match(html,/<p class="sb-tie"><b>If they tie<\/b> 0 pts to all · 3 contenders remain · This is the tiebreak game\.<\/p><\/article>/);
  const bare=swingBoardHtml(swingBoardModel({swings:swings()},OPTS));
  assert.match(bare,/<span class="sb-logo" aria-hidden="true"><span class="sb-logo-code">NYJ<\/span><\/span>/,'without the Picks snapshot a team is its code, with no image request');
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
  const listeners={},classes=new Set(),card={classList:{toggle:(name,on)=>{if(on)classes.add(name);else classes.delete(name)}}},root={hidden:true,innerHTML:'',closest:sel=>sel==='.swings'?card:null};
  const answers={swings:()=>swings({feed:{...swings().feed,fetchedAt:iso(Date.now()-2000)}}),insights:()=>insights(),picks:()=>picks()},asked=[];
  globalThis.document={getElementById:id=>id==='swingBoard'?root:null,addEventListener:(type,fn)=>{(listeners[type]||=[]).push(fn)},dispatchEvent:event=>{for(const fn of listeners[event.type]||[])fn(event);return true}};
  globalThis.location={href:'https://example.test/nfl-pool/?view=games'};
  document.addEventListener('poolcenter:share',event=>{asked.push(`share:${event.detail.contest}`);if(event.detail.contest==='swings')event.detail.snapshot=answers.swings()});
  document.addEventListener('poolcenter:insights',event=>{asked.push('insights');event.detail.snapshot=answers.insights()});
  document.addEventListener('poolcenter:picks',event=>{asked.push('picks');event.detail.snapshot=answers.picks()});
  const timers=[],realSetInterval=globalThis.setInterval;globalThis.setInterval=(...a)=>{timers.push(a);return 0};
  try{
    const {boot}=await import('./swing-board.js?page=1');
    assert.deepEqual(asked,['share:swings','insights','picks'],'the three snapshots are read in the same instant');
    assert.equal(root.hidden,false);assert.match(root.innerHTML,/^<p class="sb-lead">3 Swing Games left/);assert(classes.has('is-board-ready'));assert.deepEqual(timers,[]);
    answers.swings=()=>({ready:false,reason:'Another week is loading. Share again once it is on screen.'});
    document.dispatchEvent({type:'poolcenter:update',detail:{contest:'survivor'}});assert.equal(root.hidden,false,'a Survivor announcement changes nothing');
    document.dispatchEvent({type:'poolcenter:update',detail:{contest:'pickem'}});
    assert.equal(root.hidden,true);assert.equal(root.innerHTML,'');assert.equal(classes.has('is-board-ready'),false,'the published list shows again while the board cannot be drawn');
    answers.swings=()=>swings({feed:{...swings().feed,fetchedAt:iso(Date.now()-2000)},swingGames:[]});document.dispatchEvent({type:'poolcenter:update',detail:{contest:'pickem'}});
    assert.equal(root.hidden,false);assert.match(root.innerHTML,/No Swing Games remain/);
    globalThis.document={getElementById:()=>null};assert.equal(boot(),null);
  }finally{globalThis.setInterval=realSetInterval;delete globalThis.document;delete globalThis.location}
});

assert.equal(failures.length,0,`Swing Games board regressions failed (${failures.length}):\n  ${failures.join('\n  ')}\n`);
console.log('Swing Games board regressions passed: the card’s own refusals, sides, ownership and impacts, projected ranks, the rooting guide, same-week joins only, qualified and paused states, markup, escaping, and the page part');
