// Field Report regressions (insights.js): the model built from the insights snapshot weekly-app.js answers (checked there),
// what it refuses, the win ladder, each entry against the field, the open-game projections and their order, the one-line
// summary, the markup of both forms, and the page part on a small stand-in document. Presentation only: nothing here grades
// or ranks; the numbers are the snapshot's.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SWING_PREVIEW,LABEL_GAP,labelWidth,rankMove,moveText,insightsModel,insightsSummary,insightsHtml,fieldLineModel,fieldLineHtml,factsOf,keepFactsWhole} from './insights.js';

const failures=[];
const check=async(name,fn)=>{try{await fn()}catch(error){failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
const place=(rank,tieCount)=>({rank,tieCount,label:`${tieCount>1?'T-':'#'}${rank}`});
const own=(a,total=87)=>({away:{pct:a,count:Math.round(total*a/100),total},home:{pct:100-a,count:total-Math.round(total*a/100),total}});
const picks=(a,b,c,d,result='pending')=>[['D.C.',a],['JC',b],['DJS',c],['Thaddeus',d]].map(([name,team])=>({name,team,result:team?result:'pending'}));
// Four tracked entries in an 87-entry field: two finals, one live game and three upcoming ones.
const snapshot=(o={})=>({ready:true,contest:'insights',season:2026,week:5,revision:2,games:{total:6,final:2,void:0,live:1,remaining:4},
  feed:{fetchedAt:'2026-10-11T19:42:02.000Z',failed:false,incomplete:false,warnings:0,review:false},hold:false,rulingsStale:false,publishedStale:false,
  fieldSize:87,verified:true,contrarianPct:35,
  spread:[{wins:2,count:20},{wins:1,count:45},{wins:0,count:22}],leaders:{wins:2,count:20},favorites:{won:1,lost:1},agreement:{total:6,split:4,splitOpen:3},
  games:[
    {index:0,away:'DEN',home:'KC',kind:'final',status:'FINAL',winner:'KC',tiebreak:false,ownership:own(31),picks:picks('KC','KC','DEN','KC','correct'),split:true,swing:null},
    {index:1,away:'MIA',home:'BUF',kind:'final',status:'FINAL',winner:'MIA',tiebreak:false,ownership:own(28),picks:picks('BUF','BUF','BUF','MIA','incorrect'),split:true,swing:null},
    {index:2,away:'NYJ',home:'NE',kind:'live',status:'3rd 7:41',winner:null,tiebreak:false,ownership:own(46),picks:picks('NE','NYJ','NE','NE'),split:true,
      swing:{away:[{name:'D.C.',...place(9,8)},{name:'JC',...place(3,5)},{name:'DJS',...place(40,12)},{name:'Thaddeus',...place(9,8)}],home:[{name:'D.C.',...place(1,4)},{name:'JC',...place(22,9)},{name:'DJS',...place(30,10)},{name:'Thaddeus',...place(1,4)}]}},
    {index:3,away:'LAC',home:'LV',kind:'upcoming',status:'Sun, 8:20 PM EDT',winner:null,tiebreak:false,ownership:own(74),picks:picks('LAC','LAC','LV','LAC'),split:true,
      swing:{away:[{name:'D.C.',...place(2,6)},{name:'JC',...place(10,7)},{name:'DJS',...place(44,9)},{name:'Thaddeus',...place(2,6)}],home:[{name:'D.C.',...place(4,6)},{name:'JC',...place(14,7)},{name:'DJS',...place(21,9)},{name:'Thaddeus',...place(4,6)}]}},
    {index:4,away:'TB',home:'CAR',kind:'upcoming',status:'Mon, 8:15 PM EDT',winner:null,tiebreak:true,ownership:own(68),picks:picks('TB','TB','CAR','TB'),split:true,
      swing:{away:[{name:'D.C.',...place(2,6)},{name:'JC',...place(11,7)},{name:'DJS',...place(36,9)},{name:'Thaddeus',...place(2,6)}],home:[{name:'D.C.',...place(2,6)},{name:'JC',...place(12,7)},{name:'DJS',...place(35,9)},{name:'Thaddeus',...place(2,6)}]}},
    {index:5,away:'SEA',home:'MIN',kind:'upcoming',status:'Sun, 4:05 PM EDT',winner:null,tiebreak:false,ownership:own(44),picks:picks('MIN','MIN','MIN','MIN'),split:false,
      swing:{away:[{name:'D.C.',...place(5,6)},{name:'JC',...place(15,7)},{name:'DJS',...place(38,9)},{name:'Thaddeus',...place(5,6)}],home:[{name:'D.C.',...place(2,6)},{name:'JC',...place(11,7)},{name:'DJS',...place(33,9)},{name:'Thaddeus',...place(2,6)}]}}
  ],
  entries:[
    {name:'D.C.',noPicks:false,w:1,l:1,...place(3,10),chalk:64,contrarian:[]},
    {name:'JC',noPicks:false,w:1,l:1,...place(12,30),chalk:61,contrarian:[]},
    {name:'DJS',noPicks:false,w:0,l:2,...place(36,22),chalk:44,contrarian:[{index:0,team:'DEN',opponent:'KC',pct:31,result:'incorrect'},{index:3,team:'LV',opponent:'LAC',pct:26,result:'pending'},{index:4,team:'CAR',opponent:'TB',pct:32,result:'pending'}]},
    {name:'Thaddeus',noPicks:false,w:2,l:0,...place(1,20),chalk:58,contrarian:[{index:1,team:'MIA',opponent:'BUF',pct:28,result:'correct'}]}
  ],...o});

await check('nothing is drawn from a snapshot that is missing, not ready, foreign, on hold or without a published field: each state says why',()=>{
  assert.deepEqual(insightsModel(null),{state:'unavailable',reason:'The field report needs the latest Pool Center. Reload the page to try again.'});
  assert.deepEqual(insightsModel({ready:false,reason:'Scores for this week are still loading.'}),{state:'loading',reason:'Scores for this week are still loading.'});
  assert.equal(insightsModel({ready:false,reason:'Another week is loading. Share again once it is on screen.'}).state,'loading');
  assert.deepEqual(insightsModel({ready:false,reason:'Scores for this week could not be loaded, so there are no standings to share yet.'}).state,'unavailable');
  assert.equal(insightsModel({ready:false}).reason,'The field report is not ready yet.');
  assert.equal(insightsModel(snapshot({contest:'pickem'})).state,'unavailable');
  assert.match(insightsModel(snapshot({hold:true})).reason,/on hold while the contest rulings are unavailable/);
  assert.deepEqual(insightsModel(snapshot({fieldSize:null})),{state:'nofield',reason:'Full-pool picks were not published with this week’s sheet, so there is no field report.'});
  assert.deepEqual(['unavailable','loading','nofield'].map(state=>insightsSummary({state})),['Unavailable','Loading…','Field not published']);
});
await check('a snapshot that does not hold together is refused with the reason, never charted',()=>{
  const bad=[[{season:0},/not identified/],[{revision:null},/not identified/],[{fieldSize:0},/field size/],[{spread:[]},/win totals are missing/],[{spread:[{wins:2,count:0}]},/win totals are missing/],
    [{spread:[{wins:2,count:20},{wins:1,count:45}]},/do not add up/],[{spread:[{wins:2,count:20},{wins:2,count:45},{wins:0,count:22}]},/listed twice/],
    [{entries:[]},/tracked entry is incomplete/],[{entries:snapshot().entries.map((e,i)=>i?e:{...e,rank:88})},/tracked entry is incomplete/],[{entries:snapshot().entries.map((e,i)=>i?e:{...e,name:' '})},/tracked entry is incomplete/],
    [{games:[]},/games are incomplete/],[{games:snapshot().games.map((g,i)=>i===2?{...g,index:9}:g)},/games are incomplete/],[{leaders:null},/summary counts/],[{favorites:{won:1}},/summary counts/],[{agreement:{total:0,split:0,splitOpen:0}},/summary counts/]];
  for(const [change,reason] of bad){const m=insightsModel(snapshot(change));assert.equal(m.state,'unavailable',JSON.stringify(change).slice(0,60));assert.match(m.reason,reason);assert.match(m.reason,/^The field report can’t be shown right now: /)}
});
await check('the win ladder runs from the field’s best total to its lowest with every total between, each bar its share of the busiest rung, tracked entries marked on their own rung',()=>{
  const m=insightsModel(snapshot());
  assert.equal(m.state,'ready');assert.deepEqual([m.season,m.week,m.revision,m.fieldSize,m.verified,m.finals,m.open],[2026,5,2,87,true,2,4]);
  assert.deepEqual(m.ladder,[{wins:2,count:20,bar:44,tracked:['Thaddeus']},{wins:1,count:45,bar:100,tracked:['D.C.','JC']},{wins:0,count:22,bar:49,tracked:['DJS']}]);
  const gap=insightsModel(snapshot({spread:[{wins:5,count:1},{wins:2,count:86}],leaders:{wins:5,count:1},entries:snapshot().entries.map(e=>({...e,w:2}))}));
  assert.deepEqual(gap.ladder.map(r=>[r.wins,r.count,r.bar]),[[5,1,2],[4,0,0],[3,0,0],[2,86,100]],'a total nobody has is an empty rung, and a single entry still shows');
  assert.deepEqual(gap.ladder[3].tracked,['D.C.','JC','DJS','Thaddeus']);
  const none=insightsModel(snapshot({entries:snapshot().entries.map((e,i)=>i===2?{...e,noPicks:true,chalk:null,contrarian:[]}:e)}));
  assert.deepEqual(none.ladder[2].tracked,[],'an entry without picks is not marked on a rung');
});
await check('each entry against the field: its chalk, and its picks against the grain with what became of them',()=>{
  const m=insightsModel(snapshot());
  assert.deepEqual(m.entries.map(e=>[e.name,e.record,e.label,e.chalk,e.against.total,e.against.hit,e.against.miss,e.against.open]),[['D.C.','1–1','T-3',64,0,0,0,0],['JC','1–1','T-12',61,0,0,0,0],['DJS','0–2','T-36',44,3,0,1,2],['Thaddeus','2–0','T-1',58,1,1,0,0]]);
  assert.deepEqual(m.entries[2].against.picks,[{team:'DEN',opponent:'KC',pct:31,result:'incorrect'},{team:'LV',opponent:'LAC',pct:26,result:'pending'},{team:'CAR',opponent:'TB',pct:32,result:'pending'}]);
  assert.equal(insightsModel(snapshot({contrarianPct:'x'})).contrarianPct,35);
  const tie=insightsModel(snapshot({entries:snapshot().entries.map((e,i)=>i===3?{...e,contrarian:[{index:1,team:'MIA',opponent:'BUF',pct:28,result:'tie'}]}:e)}));
  assert.deepEqual([tie.entries[3].against.hit,tie.entries[3].against.miss],[0,1],'an NFL tie is a loss for the pick');
});
await check('open games are listed by how far they move the tracked entries’ full-pool ranks, most first; a move is places gained or lost',()=>{
  assert.deepEqual([rankMove(9,1),rankMove(1,9),rankMove(4,4)],[8,-8,0]);assert.deepEqual([moveText(8),moveText(-8),moveText(0)],['up 8','down 8','no change']);
  const m=insightsModel(snapshot());
  assert.deepEqual(m.swings.map(g=>[g.index,g.weight]),[[2,45],[3,31],[5,15],[4,2]]);
  const nyj=m.swings[0];
  assert.deepEqual([nyj.away,nyj.home,nyj.status,nyj.live,nyj.tiebreak,nyj.split],['NYJ','NE','3rd 7:41',true,false,true]);assert.deepEqual(nyj.ownership,{away:46,home:54,total:87});
  assert.deepEqual(nyj.outcomes.away.map(x=>[x.name,x.label,x.move]),[['D.C.','T-9',-6],['JC','T-3',9],['DJS','T-40',-4],['Thaddeus','T-9',-8]]);
  assert.deepEqual(nyj.outcomes.home.map(x=>[x.name,x.label,x.move]),[['D.C.','T-1',2],['JC','T-22',-10],['DJS','T-30',6],['Thaddeus','T-1',0]]);
  assert.deepEqual(nyj.picks,[{name:'D.C.',team:'NE'},{name:'JC',team:'NYJ'},{name:'DJS',team:'NE'},{name:'Thaddeus',team:'NE'}]);
  assert.equal(m.swings.find(g=>g.index===4).tiebreak,true);
  assert.deepEqual(insightsModel(snapshot({verified:false,games:snapshot().games.map(g=>({...g,swing:null}))})).swings,[],'no projection without a verified field');
});
await check('the collapsed line: the field lead, the favorites’ record once a game is final, and the split games still open',()=>{
  assert.equal(insightsSummary(insightsModel(snapshot())),'20 entries at 2 wins · favorites 1–1 · 3 split games open');
  // "Entries at N wins" is the ladder's own count. The snapshot counts first place, which a final tiebreak narrows to one
  // entry while five are still on the best win total.
  assert.equal(insightsSummary(insightsModel(snapshot({spread:[{wins:1,count:5},{wins:0,count:82}],leaders:{wins:1,count:1},favorites:{won:0,lost:0},agreement:{total:6,split:4,splitOpen:1}}))),'5 entries at 1 win · 1 split game open');
  assert.equal(insightsSummary(insightsModel(snapshot({agreement:{total:6,split:4,splitOpen:0}}))),'20 entries at 2 wins · favorites 1–1');
});
await check('the full report: context, three facts, the ladder, the table and the projections, the busiest games first and the rest folded',()=>{
  const html=insightsHtml(insightsModel(snapshot()));
  assert.match(html,/^<p class="fr-context">Week 5 · revision 2 · 87 stored entries<\/p><div class="fr-facts">/);
  assert.match(html,/<span>Field lead<\/span><b>2<\/b><small>20 entries of 87<\/small>/);assert.match(html,/<span>Favorites<\/span><b>1–1<\/b>/);assert.match(html,/<span>Group splits<\/span><b>4<\/b><small>of 6 games · 3 still open<\/small>/);
  assert.equal(html.split('class="fr-rung').length-1,3);assert.match(html,/<li class="fr-rung is-tracked"><span class="fr-wins">1<\/span><span class="fr-bar" aria-hidden="true"><i style="width:100%"><\/i><\/span><span class="fr-count">45<\/span><span class="fr-names">D\.C\. · JC<\/span><\/li>/);
  assert.match(html,/Entries at each win total, through 2 finals\.<\/p>/);
  assert.match(html,/<tr><th scope="row">DJS<small>0–2 · T-36<\/small><\/th><td class="fr-num">44%<\/td><td class="fr-num">3<\/td><td>0–1 · 2 open<ul class="fr-picks">/);
  assert.match(html,/<li class="fr-pick fr-correct"><b>MIA<\/b> over BUF <span>28% of field<\/span> <i aria-hidden="true">✓<\/i><span class="pc-sr">won<\/span><\/li>/);
  assert.match(html,/A pick is against the grain when 35% of the field or less made it\./);
  assert.equal(html.split('<article class="fr-swing').length-1,4);assert.equal(SWING_PREVIEW,3);
  assert(html.indexOf('NYJ at NE')<html.indexOf('<details class="fr-more">')&&html.indexOf('TB at CAR')>html.indexOf('<details class="fr-more">'),'the three games that move the ranks most lead; the fourth is under Show all');
  assert.match(html,/<summary>Show all 4 open games<\/summary>/);
  assert.match(html,/<article class="fr-swing is-live"><header><h4>NYJ at NE<\/h4><span>3rd 7:41<\/span><\/header><div class="fr-own" aria-label="Full-field pick ownership: NYJ 46%, NE 54% of 87 entries">/);
  assert.match(html,/<tr><th scope="row">JC<small>picked NYJ<\/small><\/th><td class="fr-move up"><b>T-3<\/b> <span aria-hidden="true">▲9<\/span><span class="pc-sr">up 9<\/span><\/td><td class="fr-move down"><b>T-22<\/b> <span aria-hidden="true">▼10<\/span><span class="pc-sr">down 10<\/span><\/td><\/tr>/);
  assert.match(html,/<td class="fr-move flat"><b>T-1<\/b> <span aria-hidden="true">–<\/span><span class="pc-sr">no change<\/span><\/td>/,'a rank that does not move says so, to the eye and to a screen reader');
  assert.match(html,/<span>Mon, 8:15 PM EDT · tiebreak game<\/span>/);
  assert.equal(html.includes('<script')||html.includes('onerror'),false);
});
await check('the brief form (Home) is the context, the facts and the ladder only',()=>{
  const html=insightsHtml(insightsModel(snapshot()),{mode:'brief'});
  assert.match(html,/class="fr-facts"/);assert.match(html,/class="fr-ladder"/);
  for(const part of ['fr-table','fr-swing','fr-more','With the field'])assert.equal(html.includes(part),false,part);
});
await check('projections pause in words when the field is not verified, and say the week is settled when nothing is open; an unavailable report is one sentence',()=>{
  const paused=insightsHtml(insightsModel(snapshot({verified:false,games:snapshot().games.map(g=>({...g,swing:null}))})));
  assert.match(paused,/87 stored entries · not verified<\/p>/);assert.match(paused,/<p class="fr-dek fr-paused">Projections pause until the scores, the rulings and the publication are all verified\. They return on their own\.<\/p>/);
  assert.equal(paused.includes('fr-swing'),false);assert.match(paused,/class="fr-ladder"/,'the last verified win totals stay');
  const settled=insightsHtml(insightsModel(snapshot({games:snapshot().games.map(g=>({...g,kind:'final',winner:g.away,swing:null})),agreement:{total:6,split:4,splitOpen:0}})));
  assert.match(settled,/Every game is resolved: the ranks above are this week’s\./);assert.match(settled,/through 6 finals\./);
  assert.equal(insightsHtml(insightsModel(snapshot({fieldSize:null}))),'<div class="fr-off fr-nofield"><p>Full-pool picks were not published with this week’s sheet, so there is no field report.</p></div>');
  // With finals on the board but none that had a favorite and a winner (a tie, an even split), it does not say no game is final.
  assert.match(insightsHtml(insightsModel(snapshot({favorites:{won:0,lost:0}}))),/<span>Favorites<\/span><b>—<\/b><small>no final with a favorite and a winner yet<\/small>/);
  const noFinals=snapshot({favorites:{won:0,lost:0},games:snapshot().games.map(g=>g.kind==='final'?{...g,kind:'upcoming',status:'Sun 1:00 PM',winner:null}:g)});
  assert.match(insightsHtml(insightsModel(noFinals)),/<span>Favorites<\/span><b>—<\/b><small>no game is final yet<\/small>/);
  // A game on hold is not resolved: with every other game final the report does not call the ranks this week's.
  const held=insightsModel(snapshot({verified:false,games:snapshot().games.map(g=>g.kind==='final'?g:{...g,kind:g.index===2?'hold':'final',status:g.index===2?'HOLD':'FINAL',winner:g.index===2?null:g.home,swing:null})}));
  assert.equal(held.open,1,'the held game is still open');
  assert.match(insightsHtml(held),/<p class="fr-dek fr-paused">Projections pause until the scores, the rulings and the publication are all verified\./);assert.doesNotMatch(insightsHtml(held),/Every game is resolved/);
  // Nothing left to play but not verified: the ranks are not called this week's either.
  const unverified=insightsModel(snapshot({verified:false,games:snapshot().games.map(g=>g.kind==='final'?g:{...g,kind:'final',status:'FINAL',winner:g.home,swing:null})}));
  assert.equal(unverified.open,0);assert.match(insightsHtml(unverified),/<p class="fr-dek fr-paused">No game is still to be played, but the ranks above are not verified yet/);assert.doesNotMatch(insightsHtml(unverified),/Every game is resolved/);
  assert.match(insightsHtml(insightsModel(snapshot({entries:snapshot().entries.map((e,i)=>i===1?{...e,noPicks:true,chalk:null,contrarian:[]}:e)}))),/<tr><th scope="row">JC<\/th><td colspan="3" class="fr-none">No picks submitted<\/td><\/tr>/);
});
await check('names, teams and statuses reach the page as text, never as markup',()=>{
  const hostile=snapshot({entries:snapshot().entries.map((e,i)=>i?e:{...e,name:'<img src=x onerror=alert(1)>'}),games:snapshot().games.map((g,i)=>i===2?{...g,status:'<b>3rd</b>',swing:{away:g.swing.away.map((x,k)=>k?x:{...x,name:'<img src=x onerror=alert(1)>'}),home:g.swing.home.map((x,k)=>k?x:{...x,name:'<img src=x onerror=alert(1)>'})}}:g)});
  const html=insightsHtml(insightsModel(hostile));
  assert.equal(html.includes('<img'),false);assert.equal(html.includes('<b>3rd</b>'),false);assert(html.includes('&lt;img src=x onerror=alert(1)&gt;')&&html.includes('&lt;b&gt;3rd&lt;/b&gt;'));
});

// ---- The page part, on a stand-in document: one container per form, the collapsed line, and poolcenter:update.
await check('the field line: every tracked entry on one line from first place to last, a shared place drawn as the stretch of places it covers, labels kept apart',()=>{
  const line=fieldLineModel(insightsModel(snapshot()));
  assert.equal(line.fieldSize,87);
  // Best place first; a place is its share of the way from 1st (0) to last (100), to a tenth.
  assert.deepEqual(line.groups.map(g=>[g.entries.map(e=>e.mark).join('+'),g.label,g.left,g.width,g.lead]),
    [['TH','T-1',0,22.1,true],['DC','T-3',2.3,10.5,false],['JC','T-12',12.8,33.7,false],['DJS','T-36',40.7,24.4,false]]);
  // A label that would sit on the one before it drops to the second row; near an end it is set from that end.
  // A label is placed by its own width: above the line, then below it, then a second row above. Near an end it is set from that end.
  assert.deepEqual(line.groups.map(g=>[g.row,g.anchor]),[[0,'start'],[1,'start'],[2,'middle'],[0,'middle']]);assert.equal(LABEL_GAP,2);assert.equal(line.rows,3);
  // No two labels on a row touch, and none runs off the line, on the narrowest line the page draws; these are standings
  // whose labels used to print over each other.
  const apart=model=>{
    for(const g of model.groups){assert(g.from>=0&&g.to<=100,`${g.label} stays on the line`);assert.equal(Math.round((g.to-g.from)*10)/10,labelWidth(g))}
    for(const a of model.groups)for(const b of model.groups)if(a!==b&&a.row===b.row)assert(a.to+LABEL_GAP<=b.from||b.to+LABEL_GAP<=a.from,`${a.label} and ${b.label} share row ${a.row} and overlap`);
    assert.equal(model.rows,Math.max(...model.groups.map(g=>g.row))+1);
    return model.groups.map(g=>g.row);
  };
  const crowded=ranks=>fieldLineModel(insightsModel(snapshot({fieldSize:265,spread:[{wins:9,count:265}],leaders:{wins:9,count:1},entries:snapshot().entries.map((e,i)=>({...e,...place(ranks[i][0],ranks[i][1])}))})));
  apart(line);
  assert.deepEqual(apart(crowded([[1,3],[6,10],[26,20],[66,30]])),[0,1,2,3],'four places in the first quarter of the field take four rows');
  assert.deepEqual(apart(crowded([[12,5],[20,8],[33,6],[41,9]])),[0,1,2,3]);
  assert(Math.max(...apart(crowded([[1,1],[90,4],[180,6],[265,1]])))<=1,'places spread along the line need no more than the rows beside it');
  assert.equal(line.text,'Where the tracked entries stand among 87 stored entries: D.C. T-3; JC T-12; DJS T-36; Thaddeus T-1.');
  // Entries level with each other share one mark on the line; an entry without picks is named under it, not placed.
  const level=fieldLineModel(insightsModel(snapshot({entries:snapshot().entries.map((e,i)=>i<2?{...e,...place(5,9)}:i===2?{...e,noPicks:true,chalk:null,contrarian:[]}:e)})));
  assert.deepEqual(level.groups.map(g=>g.entries.map(e=>e.name)),[['Thaddeus'],['D.C.','JC']]);assert.deepEqual(level.without,['DJS']);
  // The last place never runs off the line, and one entry in last place is a point.
  const last=fieldLineModel(insightsModel(snapshot({entries:snapshot().entries.map((e,i)=>i===2?{...e,...place(87,1)}:e)})));
  assert.deepEqual(last.groups.at(-1).left+last.groups.at(-1).width,100);assert.equal(last.groups.at(-1).anchor,'end');
  for(const off of [null,{state:'loading',reason:'x'},insightsModel(snapshot({fieldSize:null})),insightsModel(snapshot({hold:true}))])assert.equal(fieldLineModel(off),null,'no report, no line');
  assert.equal(fieldLineHtml(null),'');
  const html=fieldLineHtml(line);
  assert.match(html,/^<figure class="fl" role="img" aria-label="Where the tracked entries stand among 87 stored entries: D\.C\. T-3; JC T-12; DJS T-36; Thaddeus T-1\."><figcaption class="fl-cap" aria-hidden="true"><span>The field<\/span><span>87 entries<\/span><\/figcaption>/);
  assert.match(html,/<span class="fl-span is-lead" style="left:0%;width:22\.1%"><\/span><span class="fl-mark fl-row0 fl-start is-lead" style="left:0%"><b>TH<\/b><small>T-1<\/small><\/span>/);
  assert.match(html,/<span class="fl-span" style="left:2\.3%;width:10\.5%"><\/span><span class="fl-mark fl-row1 fl-start" style="left:2\.3%"><b>DC<\/b><small>T-3<\/small><\/span>/);
  assert.match(html,/<span class="fl-mark fl-row2 fl-middle" style="left:12\.8%"><b>JC<\/b><small>T-12<\/small><\/span>/);assert.match(html,/<div class="fl-plot" data-rows="3" aria-hidden="true">/,'the plot makes room for the rows in use');
  assert.equal(html.split('class="fl-tick"').length-1,5,'ticks at first, the quarters and last');assert.match(html,/<span>1st<\/span><span>Top 25%<\/span><span>Middle<\/span><span><\/span><span>87th<\/span>/);
  assert.match(fieldLineHtml(level),/<p class="fl-none">No picks: DJS<\/p><\/figure>$/);assert.match(fieldLineHtml(level),/<b>DC · JC<\/b><small>T-5<\/small>/);
  const evil=fieldLineHtml(fieldLineModel(insightsModel(snapshot({entries:snapshot().entries.map((e,i)=>i?e:{...e,name:'<img src=x>',label:'<b>T-3</b>'})}))));
  assert.equal(evil.includes('<img src=x>')||evil.includes('<b>T-3</b>'),false,'names and places reach the page as text');
});
await check('the line under the leader keeps each of its facts whole: the page’s words, in pieces a narrow screen breaks between and never inside',()=>{
  const SENTENCE='Overall T-1 of 269 · Top 1% · at the field lead · 1ST POSSIBLE · Best-case rank #1 · max 14 wins.';
  assert.deepEqual(factsOf(SENTENCE),['Overall T-1 of 269','Top 1%','at the field lead','1ST POSSIBLE','Best-case rank #1','max 14 wins.']);
  assert.deepEqual([factsOf('Standings update automatically as games go final.'),factsOf(''),factsOf(null)],[[],[],[]]);
  // A stand-in for the note: plain text as the page writes it, then whatever is put in its place.
  const made=[],doc={createElement:tag=>{const node={tag,className:'',textContent:''};made.push(node);return node}};
  const note=text=>({kids:[text],get children(){return this.kids.filter(kid=>typeof kid!=='string')},get textContent(){return this.kids.map(kid=>typeof kid==='string'?kid:kid.textContent).join('')},replaceChildren(...kids){this.kids=kids}});
  const leader=note(SENTENCE);
  assert.equal(keepFactsWhole(leader,doc),true);
  assert.equal(leader.textContent,SENTENCE,'not a word, a space or a middot is changed');
  assert.deepEqual(leader.children.map(piece=>[piece.tag,piece.className,piece.textContent]),[['span','fact','Overall T-1 of 269 ·'],['span','fact','Top 1% ·'],['span','fact','at the field lead ·'],
    ['span','fact','1ST POSSIBLE ·'],['span','fact','Best-case rank #1 ·'],['span','fact','max 14 wins.']],'a middot stays with the fact before it, so no line begins with one');
  // Already in pieces: left alone until the page writes the sentence again.
  const before=made.length;assert.equal(keepFactsWhole(leader,doc),false);assert.equal(made.length,before);
  // One fact, nothing to keep apart; and nothing breaks where the page, or the element, is not what was expected.
  const plain=note('Standings update automatically as games go final.');assert.equal(keepFactsWhole(plain,doc),false);assert.deepEqual(plain.kids,['Standings update automatically as games go final.']);
  assert.deepEqual([keepFactsWhole(null,doc),keepFactsWhole({textContent:SENTENCE},doc),keepFactsWhole(note(SENTENCE),{})],[false,false,false]);
  const css=readFileSync(new URL('./pool-center.css',import.meta.url),'utf8');
  assert(css.includes('#leaderNote .fact{display:inline-block}'),'a piece moves to the next line whole, and still wraps inside itself if it is longer than the line');
});
await check('boot fills each container in its own form, writes the collapsed line, follows weekly-app.js and keeps an opened Show all open',async()=>{
  const listeners={},node=(mode)=>({dataset:{insights:mode},innerHTML:'',more:null,querySelector(sel){return sel==='.fr-more'?this.more:null}});
  const brief=node('brief'),full=node('full'),line={textContent:''},field={innerHTML:'',hidden:true};
  let answer=snapshot(),asked=0;
  globalThis.document={querySelectorAll:sel=>sel==='[data-insights]'?[brief,full]:sel==='[data-insights-summary]'?[line]:sel==='[data-field-line]'?[field]:[],
    addEventListener:(type,fn)=>{(listeners[type]||=[]).push(fn)},dispatchEvent:event=>{for(const fn of listeners[event.type]||[])fn(event);return true}};
  document.addEventListener('poolcenter:insights',event=>{asked++;if(event.detail.contest==='pickem')event.detail.snapshot=answer});
  const timers=[],realSetInterval=globalThis.setInterval;globalThis.setInterval=(...a)=>{timers.push(a);return 0};
  try{
    const {boot}=await import('./insights.js?page=1');
    assert.match(brief.innerHTML,/fr-ladder/);assert.equal(brief.innerHTML.includes('fr-table'),false);assert.match(full.innerHTML,/fr-table/);
    assert.equal(line.textContent,'20 entries at 2 wins · favorites 1–1 · 3 split games open');assert(asked>=1);assert.deepEqual(timers,[],'no timer: weekly-app.js says when something changed');
    assert.equal(field.hidden,false);assert.match(field.innerHTML,/^<figure class="fl" role="img"/,'the field line is drawn from the same report');
    answer=snapshot({leaders:{wins:3,count:4},spread:[{wins:3,count:4},{wins:1,count:61},{wins:0,count:22}]});
    document.dispatchEvent({type:'poolcenter:update',detail:{contest:'survivor'}});assert.match(line.textContent,/^20 entries/,'a Survivor announcement changes nothing');
    full.more={open:true};
    document.dispatchEvent({type:'poolcenter:update',detail:{contest:'pickem'}});
    assert.equal(line.textContent,'4 entries at 3 wins · favorites 1–1 · 3 split games open');assert.equal(full.more.open,true,'the opened list stays open across a refresh');
    answer={ready:false,reason:'Another week is loading. Share again once it is on screen.'};document.dispatchEvent({type:'poolcenter:update',detail:{contest:'pickem'}});
    assert.equal(line.textContent,'Loading…');assert.match(full.innerHTML,/^<div class="fr-off fr-loading">/);assert.deepEqual([field.hidden,field.innerHTML],[true,''],'without a report the line’s place is empty');
    globalThis.document={querySelectorAll:()=>[]};assert.equal(boot(),null,'a page without the report boots nothing');
  }finally{globalThis.setInterval=realSetInterval;delete globalThis.document}
});
await check('a refresh that changes nothing writes nothing; a changed report keeps the opened list and the keyboard’s place; the full report is worked out only while it is on the page',async()=>{
  const listeners={},writes={brief:0,full:0,field:0};
  const node=(mode,key)=>{let html='';const n={dataset:{insights:mode},rects:1,more:null,querySelector(sel){return sel==='.fr-more'?this.more:null},getClientRects(){return new Array(this.rects)}};
    Object.defineProperty(n,'innerHTML',{get:()=>html,set:v=>{html=String(v);writes[key]++}});return n};
  const brief=node('brief','brief'),full=node('full','full'),line={textContent:''};
  let fieldHtml='';const field={hidden:true};Object.defineProperty(field,'innerHTML',{get:()=>fieldHtml,set:v=>{fieldHtml=String(v);writes.field++}});
  // The snapshot counts how often a game's projection is read: that is the costly part of it.
  let reads=0;
  const counted=()=>{const s=snapshot();s.games=s.games.map(g=>{if(!g.swing)return g;const swing=g.swing,copy={...g};Object.defineProperty(copy,'swing',{enumerable:true,get(){reads++;return swing}});return copy});return s};
  let answer=counted();
  const fold={open:false,matches:sel=>sel==='[data-insights-fold]',scrollIntoView(){}};
  globalThis.document={activeElement:null,querySelectorAll:sel=>sel==='[data-insights]'?[brief,full]:sel==='[data-insights-summary]'?[line]:sel==='[data-field-line]'?[field]:sel==='[data-insights-fold]'?[fold]:[],
    addEventListener:(type,fn)=>{(listeners[type]||=[]).push(fn)},dispatchEvent:event=>{for(const fn of listeners[event.type]||[])fn(event);return true}};
  document.addEventListener('poolcenter:insights',event=>{if(event.detail.contest==='pickem')event.detail.snapshot=answer});
  const update=()=>document.dispatchEvent({type:'poolcenter:update',detail:{contest:'pickem'}});
  try{
    full.rects=0; // the fold is shut
    await import('./insights.js?page=2');
    assert.deepEqual([writes.brief,writes.full,writes.field,reads],[1,0,1,0],'the folded report is not drawn and no projection is read');
    update();update();
    assert.deepEqual([writes.brief,writes.full,writes.field,reads],[1,0,1,0],'the same answer again writes nothing');
    // The fold opens: the report is drawn, and only now are the projections read.
    full.rects=1;fold.open=true;document.dispatchEvent({type:'toggle',target:fold});
    assert.equal(writes.full,1);assert(reads>0);assert.match(full.innerHTML,/fr-outcomes/);
    update();assert.equal(writes.full,1,'and it is not written again while nothing changes');
    // A changed report: the opened list stays open and its control keeps the focus.
    let focused=0;const summary={focus(){focused++}};full.more={open:true,querySelector:sel=>sel==='summary'?summary:null};document.activeElement=summary;
    answer=counted();answer.leaders={wins:3,count:4};answer.spread=[{wins:3,count:4},{wins:1,count:61},{wins:0,count:22}];update();
    assert.deepEqual([writes.full,full.more.open,focused],[2,true,1]);
    // Folded away again: it holds nothing, so nothing stale is there when it is next opened.
    full.rects=0;update();assert.deepEqual([full.innerHTML,writes.full],['',3]);update();assert.equal(writes.full,3);
    // "Full report" on Home opens the fold, and the report is drawn.
    fold.open=false;full.rects=1;
    document.dispatchEvent({type:'click',target:{closest:sel=>sel==='[data-insights-open]'?{}:null}});
    assert.deepEqual([fold.open,writes.full],[true,4]);
    document.dispatchEvent({type:'click',target:{closest:()=>null}});assert.equal(writes.full,4,'any other click does nothing');
  }finally{delete globalThis.document}
});

assert.equal(failures.length,0,`Field Report regressions failed (${failures.length}):\n  ${failures.join('\n  ')}\n`);
console.log('Field Report regressions passed: unavailable, loading, held and unpublished states, refused snapshots, the win ladder, chalk and against-the-grain picks, open-game projections and their order, the collapsed line, both forms, paused and settled weeks, the field line, escaping, and the page part');
