// Shareable cards. share-card.js on its own: the snapshot checks, the status a card may claim, the card model and its
// privacy, the copied summary, the deep links, and the stadium design's layout and drawing on a recording Canvas 2D stand-in. share-ui.js on a
// fake DOM: the Share buttons, the preview of the exact PNG, native file sharing, cancel, Download and the copy fallbacks.
// The apps' answers to the share request are checked in weekly-app.test.mjs and survivor-app.test.mjs.
import assert from 'node:assert/strict';
import {buildSwingCard,drawSwingCard} from './swing-card.js';
import {buildCard,drawCard,cardLayout,pickemStatus,survivorStatus,shareLink,linkLabel,shareFileName,shareSupport,sharePayload,
  fitText,wrapText,ageSeconds,freshSeconds,CARD_WIDTH,CARD_HEIGHT,FRESH_SECONDS,MAX_ROWS,DASHBOARD_MAX_ROWS,MIN_CONDENSE,MIN_ROW} from './share-card.js';

const failures=[];
const check=async(name,fn)=>{try{await fn()}catch(error){failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
const NOW=Date.parse('2026-10-11T19:42:10Z'),TZ='America/New_York',HREF='https://r88510179-collab.github.io/nfl-pool/index.html?view=standings&week=2#top';
const iso=ms=>new Date(ms).toISOString();
const entry=(name,w,l,left,groupRank,field,o={})=>({name,w,l,left,groupRank,leader:groupRank===1,noPicks:false,tiebreakDelta:null,field,...o});
const rank=(rank,tieCount,topPercent,behind)=>({rank,tieCount,label:`${tieCount>1?'T-':'#'}${rank}`,topPercent,behind});
const pickem=(o={})=>({ready:true,contest:'pickem',season:2026,week:5,revision:2,
  games:{total:16,final:12,void:0,live:2,remaining:4},fieldSize:87,tiebreak:{final:false,void:false},
  entries:[entry('D.C.',10,2,4,1,rank(3,1,4,1)),entry('JC',9,3,4,2,rank(8,5,10,2)),entry('DJS',9,3,4,2,rank(8,5,10,2)),entry('Thaddeus',7,5,4,4,rank(41,9,48,4))],
  feed:{fetchedAt:iso(NOW-8000),failed:false,incomplete:false,warnings:0,review:false},hold:false,rulingsStale:false,publishedStale:false,...o});
const tracked=(name,status,team,reason,underReview=false)=>({name,status,team,reason,underReview});
const survivor=(o={})=>({ready:true,contest:'survivor',season:2026,week:5,revision:7,fieldSize:120,
  counts:{active:42,pending:8,out:78,outThisWeek:12,submitted:50,legalPicks:50,awaitingRuling:0,onHold:0},
  tracked:[tracked('D.C.','ALIVE','KC','Alive through Week 5'),tracked('DJS','OUT','BUF','BUF lost in Week 3'),tracked('Thaddeus','PENDING','SF','Week 5 game pending')],
  feed:{at:NOW-6000,failed:false},hold:false,flags:[],rulingsStale:false,publishedStale:false,...o});
const build=(contest,snapshot,o={})=>buildCard(contest,snapshot,{now:NOW,href:HREF,timeZone:TZ,...o});
const allFinal=()=>pickem({games:{total:16,final:16,void:0,live:0,remaining:0},entries:pickem().entries.map(e=>({...e,w:e.w+2,l:e.l+2,left:0}))});

// A Canvas 2D stand-in that measures text from the font size in ctx.font and records every fillText and strokeText.
function recorder({parsesFonts=true}={}){
  const calls=[],strokes=[];let font='10px sans-serif';
  const ctx={
    fillStyle:'#000',strokeStyle:'#000',lineWidth:1,textAlign:'start',textBaseline:'alphabetic',letterSpacing:'0px',globalAlpha:1,lineCap:'butt',lineJoin:'miter',shadowColor:'',shadowBlur:0,shadowOffsetY:0,
    get font(){return font},set font(v){if(parsesFonts||/^\d+ \d+px sans-serif$/.test(v))font=v},
    measureText(text){const size=Number(/(\d+(?:\.\d+)?)px/.exec(font)[1]),spacing=parseFloat(this.letterSpacing)||0;let w=0;for(const ch of String(text))w+=size*(ch===' '?.28:/[A-Z0-9#–—@]/.test(ch)?.7:/[a-z]/.test(ch)?.56:.5)+spacing;return{width:w}},
    fillText(text,x,y,maxWidth){calls.push({text:String(text),x,y,maxWidth,font,align:this.textAlign,width:this.measureText(text).width})},
    strokeText(text,x,y,maxWidth){strokes.push({text:String(text),x,y,maxWidth,font,align:this.textAlign,width:this.measureText(text).width})},
    save(){},restore(){},translate(){},scale(){},beginPath(){},moveTo(){},lineTo(){},arcTo(){},arc(){},rect(){},closePath(){},fill(){},stroke(){},clip(){},fillRect(){},
    createLinearGradient(){return{addColorStop(){}}},createRadialGradient(){return{addColorStop(){}}}
  };
  return{ctx,calls,strokes};
}
const drawn=card=>{const r=recorder();const layout=drawCard(r.ctx,card,{Path2D:undefined});return{...r,layout,texts:r.calls.map(c=>c.text)}};
// Text drawn with a width limit is condensed to it, so a string occupies the smaller of its width and its limit.
const edges=c=>{const w=Math.min(c.width,c.maxWidth),left=c.align==='right'?c.x-w:c.align==='center'?c.x-w/2:c.x;return{left,right:left+w}};

// ---- Pick'em cards.
await check("a Pick'em card is the selected week's standings: every tracked entry in standings order with its record and full-field rank",()=>{
  const card=build('pickem',pickem());
  assert.equal(card.ok,true);
  assert.deepEqual([card.season,card.week,card.revision,card.title],[2026,5,2,"Pick'em Standings"]);
  assert.deepEqual(card.rows.map(r=>[r.rank,r.name,r.record,r.overall,r.overallOf,r.leader]),[
    ['1','D.C.','10–2','#3','of 87',true],['2','JC','9–3','T-8','of 87',false],['2','DJS','9–3','T-8','of 87',false],['4','Thaddeus','7–5','T-41','of 87',false]]);
  assert.deepEqual(card.rows.map(r=>[r.place,r.gold,r.note]),[['1ST',true,null],['T-2',false,null],['T-2',false,null],['4',false,null]]);
  assert.deepEqual(card.total,{label:'TOTAL POOL ENTRIES:',value:'87'},'the pool size is the snapshot field size');
  assert.deepEqual([card.status.label,card.status.tone,card.status.detail,card.status.flags],['LIVE','ok','12 of 16 games final · 2 live',[]]);
});
await check('ties: tied entries share the group rank and the T- label; a sole rank keeps #',()=>{
  const card=build('pickem',pickem());
  assert.deepEqual(card.rows.map(r=>r.rank),['1','2','2','4']);
  assert.deepEqual(card.rows.map(r=>r.overall),['#3','T-8','T-8','T-41']);
  const all=build('pickem',pickem({entries:pickem().entries.map(e=>({...e,w:9,l:3,groupRank:1,leader:true,field:rank(8,5,10,2)}))}));
  assert.deepEqual(all.rows.map(r=>[r.rank,r.leader]),[['1',true],['1',true],['1',true],['1',true]],'all tied: all leaders at 1');
  assert.deepEqual(all.rows.map(r=>[r.place,r.gold]),Array(4).fill(['T-1',false]),'nobody leads a group that is level: no gold, and no 1ST');
  const two=build('pickem',pickem({entries:pickem().entries.map((e,i)=>({...e,w:i<2?10:e.w,l:i<2?2:e.l,groupRank:i<2?1:i===2?3:4,leader:i<2}))}));
  assert.deepEqual(two.rows.map(r=>[r.place,r.gold]),[['T-1',true],['T-1',true],['3',false],['4',false]],'tied leaders share T-1 and the gold while someone trails');
});
await check('a tiebreak is noted on a row only where records are level; the summary always carries it',()=>{
  const fin=allFinal(),entries=fin.entries.map((e,i)=>({...e,groupRank:i+1,leader:i===0,tiebreakDelta:[0,3,5,9][i]}));
  const card=build('pickem',{...fin,tiebreak:{final:true,void:false},entries});
  assert.deepEqual(card.rows.map(r=>[r.place,r.tiebreak,r.note]),[['1ST','Tiebreak Δ 0',null],['2','Tiebreak Δ 3','Tiebreak Δ 3'],['3','Tiebreak Δ 5','Tiebreak Δ 5'],['4','Tiebreak Δ 9',null]],
    'the tiebreak splits JC and DJS, level at 11–5, so it is shown on their rows; D.C. and Thaddeus are alone on their records');
  assert.match(card.summary,/^1\. D\.C\. 12–4 · #3 of 87 overall · Tiebreak Δ 0$/m);
});
await check('full-field ranks unavailable: no rank and no pool size are invented, and the card says so',()=>{
  const card=build('pickem',pickem({fieldSize:null,entries:pickem().entries.map(e=>({...e,field:null}))}));
  assert.equal(card.ok,true);
  assert.deepEqual(card.rows.map(r=>[r.overall,r.overallOf,r.note]),Array(4).fill(null).map(()=>[null,null,null]));
  assert.equal(card.total,null,'no pool size is shown');
  assert.equal(card.fieldNote,'Full-field ranks are not published for this week.');
  assert.match(card.summary,/Full-field ranks are not published for this week\./);
  assert.doesNotMatch(card.summary,/ of \d+ overall|Pool size/);
  const d=drawn(card);
  assert(d.texts.includes('FULL-FIELD RANKS ARE NOT PUBLISHED FOR THIS WEEK.'));
  assert.deepEqual(d.layout.texts.filter(t=>t.role==='rank'||t.role==='rank-label'||t.role==='total-value'),[],'no rank and no pool size is drawn');
  assert(!d.texts.some(t=>/^#\d+$|TOTAL POOL ENTRIES/.test(t)),'no rank and no pool size is drawn');
});
await check('a full-field rank that does not fit the field or its label is refused',()=>{
  const bad=[
    ['label digits differ',{field:{...rank(3,1,4,1),label:'#4'}}],
    ['rank past the field',{field:rank(88,1,100,9)}],
    ['ties past the field',{field:rank(86,3,99,9)}],
    ['percent out of range',{field:{...rank(3,1,4,1),topPercent:0}}]
  ];
  for(const [label,change] of bad){
    const card=build('pickem',pickem({entries:[{...pickem().entries[0],...change},...pickem().entries.slice(1)]}));
    assert.equal(card.ok,false,label);assert.match(card.reason,/full-field rank of D\.C\. is invalid/,label);
  }
  const mixed=build('pickem',pickem({fieldSize:null}));
  assert.equal(mixed.ok,false,'a rank without a published field');
});
await check('records that do not cover the week, or standings out of order, are refused (partially updated state)',()=>{
  const short=build('pickem',pickem({entries:[{...pickem().entries[0],left:3},...pickem().entries.slice(1)]}));
  assert.equal(short.ok,false);assert.match(short.reason,/record of D\.C\. does not match this week's games/);
  const voided=build('pickem',pickem({games:{total:16,final:11,void:1,live:2,remaining:4},entries:pickem().entries.map(e=>({...e,w:e.w-1}))}));
  assert.equal(voided.ok,true,'a void game is no win, no loss and no game left');
  assert.match(voided.status.detail,/11 of 16 games final · 1 void · 2 live/);
  for(const groupRanks of [[2,2,3,4],[1,3,3,4],[1,2,2,3]]){
    const card=build('pickem',pickem({entries:pickem().entries.map((e,i)=>({...e,groupRank:groupRanks[i],leader:groupRanks[i]===1}))}));
    assert.equal(card.ok,false,String(groupRanks));
  }
  const leader=build('pickem',pickem({entries:pickem().entries.map((e,i)=>({...e,leader:i<2}))}));
  assert.equal(leader.ok,false,'a leader that is not ranked first');
  const counts=build('pickem',pickem({games:{total:16,final:12,void:0,live:5,remaining:4}}));
  assert.equal(counts.ok,false,'more live games than remaining');
});
await check('duplicated tracked entries are refused',()=>{
  const card=build('pickem',pickem({entries:[...pickem().entries.slice(0,3),{...pickem().entries[3],name:' d.c. '}]}));
  assert.equal(card.ok,false);assert.match(card.reason,/not unique/);
});
await check('a missing publication record or week is refused; not-ready, missing and foreign snapshots explain themselves',()=>{
  for(const [o,reason] of [[{revision:0},/publication record/],[{revision:null},/publication record/],[{week:0},/season and week/],[{season:'2026'},/season and week/]])
    assert.match(build('pickem',pickem(o)).reason,reason,JSON.stringify(o));
  assert.deepEqual(build('pickem',{ready:false,reason:'Scores for this week are still loading.'}),{ok:false,reason:'Scores for this week are still loading.'});
  assert.match(build('pickem',null).reason,/Reload the page/,'no app answered: a module from before share cards');
  assert.match(build('survivor',pickem()).reason,/different contest/);
  assert.match(build('games',pickem()).reason,/no card/);
  assert.match(build('pickem',pickem({feed:{...pickem().feed,fetchedAt:'not a time'}})).reason,/score feed state/);
});
await check(`more than ${MAX_ROWS.pickem} tracked entries are refused rather than squeezed`,()=>{
  const six=[...pickem().entries,entry('E5',6,6,4,5,rank(60,1,69,5)),entry('E6',5,7,4,6,rank(70,1,80,6))];
  assert.equal(build('pickem',pickem({entries:six.slice(0,5)})).ok,true);
  const card=build('pickem',pickem({entries:six}));
  assert.equal(card.ok,false);assert.match(card.reason,/only 5 tracked entries fit/);
});
await check('no picks submitted and a final tiebreak are shown from the snapshot',()=>{
  const card=build('pickem',allFinal());
  const withNotes=build('pickem',{...allFinal(),tiebreak:{final:true,void:false},entries:allFinal().entries.map((e,i)=>({...e,tiebreakDelta:i===3?null:i+2,noPicks:i===3,field:i===3?rank(80,8,92,9):e.field}))});
  assert.equal(card.status.label,'FINAL');
  assert.equal(withNotes.rows[0].tiebreak,'Tiebreak Δ 2');assert.equal(withNotes.rows[3].tiebreak,null);
  assert.equal(withNotes.rows[3].note,'No picks submitted');assert.match(withNotes.summary,/4\. Thaddeus 9–7 · T-80 of 87 overall · no picks submitted/);
});

// ---- Status.
await check("Pick'em status follows the header's precedence, and every other state that holds rides along",()=>{
  const feed=o=>({feed:{...pickem().feed,...o}});
  const cases=[
    [{},'LIVE',[]],
    [feed({failed:true}),'FEED UNAVAILABLE',[]],
    [{...feed({failed:true}),hold:true,rulingsStale:true,publishedStale:true},'FEED UNAVAILABLE',['ON HOLD','PUBLISHED DATA STALE','RULINGS STALE']],
    [{hold:true,...feed({incomplete:true,warnings:2})},'ON HOLD',['INCOMPLETE']],
    [{...feed({incomplete:true,warnings:2,review:true})},'INCOMPLETE',['UNDER REVIEW']],
    [{...feed({review:true}),publishedStale:true},'UNDER REVIEW',['PUBLISHED DATA STALE']],
    [{publishedStale:true,rulingsStale:true},'PUBLISHED DATA STALE',['RULINGS STALE']],
    [{rulingsStale:true},'RULINGS STALE',[]],
    [feed({fetchedAt:iso(NOW-31000)}),'DELAYED',[]],
    [{publishedStale:true,...feed({fetchedAt:iso(NOW-31000)})},'PUBLISHED DATA STALE',['DELAYED']]
  ];
  for(const [o,label,flags] of cases){const st=pickemStatus(pickem(o),{now:NOW,timeZone:TZ});assert.deepEqual([st.label,st.flags],[label,flags],JSON.stringify(o))}
  assert.equal(pickemStatus(pickem(feed({failed:true})),{now:NOW,timeZone:TZ}).tone,'bad');
  assert.equal(pickemStatus(pickem({hold:true}),{now:NOW,timeZone:TZ}).tone,'bad');
  assert.equal(pickemStatus(pickem({rulingsStale:true}),{now:NOW,timeZone:TZ}).tone,'warn');
});
await check('FINAL is claimed only when every game is resolved and nothing qualifies the result',()=>{
  const fin=allFinal();
  assert.deepEqual(pickemStatus(fin,{now:NOW,timeZone:TZ}),{label:'FINAL',tone:'final',detail:'All 16 games final',flags:[]});
  for(const o of [{rulingsStale:true},{publishedStale:true},{hold:true},{feed:{...fin.feed,failed:true}},{feed:{...fin.feed,review:true}},{feed:{...fin.feed,fetchedAt:iso(NOW-120000)}}])
    assert.notEqual(pickemStatus({...fin,...o},{now:NOW,timeZone:TZ}).label,'FINAL',JSON.stringify(o));
  const voided=pickemStatus({...fin,games:{total:16,final:15,void:1,live:0,remaining:0}},{now:NOW,timeZone:TZ});
  assert.deepEqual([voided.label,voided.detail],['FINAL','All 16 games resolved · 1 void']);
});
await check(`stale scores are never LIVE: older than ${FRESH_SECONDS} s at the snapshot, or of unknown age, the card is DELAYED and says as of when`,()=>{
  const at=age=>pickemStatus(pickem({feed:{...pickem().feed,fetchedAt:iso(NOW-age)}}),{now:NOW,timeZone:TZ});
  assert.equal(at(FRESH_SECONDS*1000).label,'LIVE','exactly the limit is fresh');
  assert.deepEqual([at(FRESH_SECONDS*1000+1000).label,at(FRESH_SECONDS*1000+1000).detail],['DELAYED','Scores as of 3:41 PM · 12 of 16 games final · 2 live']);
  assert.equal(at(-120000).label,'DELAYED','a time far in the future has no known age');
  assert.equal(ageSeconds(Number.NaN,NOW),null);assert.equal(ageSeconds(NOW+30000,NOW),0);
  const stale=pickemStatus(pickem({rulingsStale:true,feed:{...pickem().feed,fetchedAt:iso(NOW-300000)}}),{now:NOW,timeZone:TZ});
  assert.deepEqual([stale.label,stale.flags],['RULINGS STALE',['DELAYED']]);assert.match(stale.detail,/ · scores as of 3:37 PM$/);
  const final=pickemStatus({...allFinal(),feed:{...allFinal().feed,fetchedAt:iso(NOW-300000)}},{now:NOW,timeZone:TZ});
  assert.equal(final.label,'DELAYED','a complete slate that is behind is DELAYED, not FINAL');
});
await check('a failed feed is FEED UNAVAILABLE with the last verified time, and DELAYED never repeats it',()=>{
  const st=pickemStatus(pickem({feed:{...pickem().feed,failed:true,fetchedAt:iso(NOW-600000)}}),{now:NOW,timeZone:TZ});
  assert.deepEqual([st.label,st.flags,st.detail],['FEED UNAVAILABLE',[],'Score feed unavailable · last verified 3:32 PM · 12 of 16 games final · 2 live']);
});
await check('Survivor status: RESULT FEED UNAVAILABLE, ON HOLD, PUBLISHED DATA STALE, RULINGS STALE, DELAYED; team flags always ride along; FINAL only when every entry is decided',()=>{
  const st=o=>survivorStatus(survivor(o),{now:NOW,timeZone:TZ});
  assert.deepEqual([st({}).label,st({}).tone,st({}).detail],['LIVE','ok','8 entries pending']);
  assert.deepEqual([st({feed:{at:NOW-90000,failed:true},hold:true}).label,st({feed:{at:NOW-90000,failed:true},hold:true}).flags],['RESULT FEED UNAVAILABLE',['ON HOLD']]);
  assert.match(st({feed:{at:NOW-90000,failed:true}}).detail,/^Result feed unavailable · last verified 3:40 PM · /);
  assert.deepEqual([st({hold:true,publishedStale:true}).label,st({hold:true,publishedStale:true}).flags],['ON HOLD',['PUBLISHED DATA STALE']]);
  assert.deepEqual([st({publishedStale:true,rulingsStale:true}).label,st({publishedStale:true,rulingsStale:true}).flags],['PUBLISHED DATA STALE',['RULINGS STALE']]);
  assert.equal(st({feed:{at:NOW-45000,failed:false}}).label,'DELAYED');
  const flagged=st({flags:['1 TEAM RESULT AWAITING RULING'],counts:{...survivor().counts,active:41,awaitingRuling:1}});
  assert.deepEqual([flagged.label,flagged.tone,flagged.flags],['LIVE','warn',['1 TEAM RESULT AWAITING RULING']]);
  assert.equal(flagged.detail,'8 entries pending · 1 awaiting a ruling');
  const decided={counts:{...survivor().counts,active:34,pending:0,out:86,outThisWeek:20}};
  assert.deepEqual([st(decided).label,st(decided).tone,st(decided).detail],['FINAL','final','Week 5 results final · all 120 entries decided']);
  for(const o of [{flags:['1 TEAM RESULT UNDER REVIEW']},{rulingsStale:true},{publishedStale:true},{feed:{at:NOW-45000,failed:false}},{counts:{...decided.counts,active:33,onHold:1}}])
    assert.notEqual(st({...decided,...o}).label,'FINAL',JSON.stringify(o));
});

// ---- Survivor cards.
await check('a Survivor card is the selected week: field size, still in, out, pending, submissions and the tracked states, from the snapshot',()=>{
  const card=build('survivor',survivor());
  assert.equal(card.ok,true);
  assert.deepEqual([card.season,card.week,card.revision,card.title,card.fieldSize],[2026,5,7,'Survivor Pool',120]);
  assert.deepEqual(card.metrics.map(m=>[m.label,m.value]),[['TOTAL FIELD:','120'],['REMAINING:','42'],['SUBMISSIONS:','50'],['PENDING:','8']]);
  assert.deepEqual(card.total,{label:'TOTAL SURVIVOR ENTRIES:',value:'120'},'the Survivor field, never the Pick\'em pool');
  assert.deepEqual(card.rows.map(r=>[r.name,r.status,r.team,r.note]),[['D.C.','ALIVE','KC','Alive through Week 5'],['Thaddeus','PENDING','SF','Week 5 game pending'],['DJS','OUT','BUF','BUF lost in Week 3']],
    'entries still in play first, then the eliminated ones');
  const ruled=build('survivor',survivor({counts:{active:39,pending:8,out:78,outThisWeek:12,submitted:50,legalPicks:48,awaitingRuling:1,onHold:2}}));
  assert.deepEqual(ruled.metrics.map(m=>[m.label,m.value]),[['TOTAL FIELD:','120'],['REMAINING:','39'],['SUBMISSIONS:','50'],['PENDING:','8']]);
  assert.equal(ruled.total.value,'120','every entry, decided or not');
  assert.equal(ruled.status.detail,'8 entries pending · 1 awaiting a ruling · 2 on hold','entries neither in nor out are named in the status');
  assert.match(ruled.summary,/^Still in 39 of 120 · Out 78 · Pending 8 · Awaiting ruling 1 · On hold 2 · Submitted 50$/m);
  const order=build('survivor',survivor({tracked:[tracked('A','OUT','NE','x'),tracked('B','HOLD','NE','y'),tracked('C','ALIVE','KC','z')]}));
  assert.deepEqual(order.rows.map(r=>r.name),['C','B','A']);
  const decided=build('survivor',survivor({counts:{...survivor().counts,active:34,pending:0,out:86,outThisWeek:20}}));
  assert.deepEqual(decided.metrics[3],{label:'PENDING:',value:'0',tone:'neutral'});
});
await check('Survivor counts that do not account for every entry are refused',()=>{
  for(const counts of [{active:43},{pending:43},{outThisWeek:79},{legalPicks:51},{submitted:121,legalPicks:50},{onHold:1}]){
    const card=build('survivor',survivor({counts:{...survivor().counts,...counts}}));
    assert.equal(card.ok,false,JSON.stringify(counts));assert.match(card.reason,/field counts do not add up/);
  }
});
await check('Survivor tracked entries carry only the states the page shows; anything else is refused',()=>{
  for(const status of ['ALIVE','LIVE','PENDING','RULING','HOLD','OUT'])assert.equal(build('survivor',survivor({tracked:[tracked('D.C.',status,'KC','x')]})).ok,true,status);
  assert.match(build('survivor',survivor({tracked:[tracked('D.C.','WON','KC','x')]})).reason,/status of D\.C\. is invalid/);
  assert.match(build('survivor',survivor({tracked:[tracked('D.C.','ALIVE','Kansas City','x')]})).reason,/team of D\.C\. is invalid/);
  assert.equal(build('survivor',survivor({tracked:[tracked('D.C.','OUT',null,'No pick in Week 1')]})).rows[0].team,null);
  assert.match(build('survivor',survivor({tracked:[...survivor().tracked,tracked('Extra','OUT','NE','x')]})).reason,/only 3 tracked entries fit/);
  assert.match(build('survivor',survivor({tracked:[tracked('D.C.','ALIVE','KC','x'),tracked('D.C.','OUT','NE','y')]})).reason,/not unique/);
  const review=build('survivor',survivor({tracked:[tracked('D.C.','ALIVE','KC','Alive through Week 5',true)]}));
  assert.equal(review.rows[0].note,'UNDER REVIEW · Alive through Week 5');
});

// ---- Privacy: the card is built from named public fields only.
await check('a card, its summary and its drawing carry only public values, never a field entry or anything else a snapshot holds',()=>{
  const leaky={fieldEntries:[{id:'field-001',pickNumbers:[1,4],tiebreak:42}],admin_note:'PRIVATE ADMIN NOTE',created_by:'auth-user-7f3a',config:{secret:true}};
  for(const [contest,snapshot] of [['pickem',pickem({...leaky,entries:pickem().entries.map(e=>({...e,id:'dc',pickNumbers:[1,3],picks:['DEN']}))})],['survivor',survivor({...leaky,tracked:survivor().tracked.map(t=>({...t,id:'dc',picks:['PIT','SF']}))})]]){
    const card=build(contest,snapshot),text=JSON.stringify(card)+drawn(card).texts.join('\n');
    for(const secret of ['field-001','PRIVATE','auth-user','pickNumbers','"picks"','"id"','secret','DEN'])assert(!text.includes(secret),`${contest}: ${secret}`);
  }
});

// ---- Links, names and the summary.
await check('deep links keep the view and the selected week in the spelling each app boots from, at the canonical page path',()=>{
  assert.equal(shareLink('pickem',{season:2026,week:5},HREF),'https://r88510179-collab.github.io/nfl-pool/?view=standings&season=2026&week=5');
  assert.equal(shareLink('survivor',{season:2026,week:5},'https://r88510179-collab.github.io/nfl-pool/?view=survivor&sw=3&season=2025'),'https://r88510179-collab.github.io/nfl-pool/?view=survivor&season=2026&sw=5');
  assert.equal(shareLink('pickem',{season:2026,week:18},'https://example.test/nfl-pool/'),'https://example.test/nfl-pool/?view=standings&season=2026&week=18');
  const card=build('pickem',pickem()),u=new URL(card.link);
  assert.deepEqual([u.searchParams.get('view'),u.searchParams.get('season'),u.searchParams.get('week')],['standings','2026','5'],'the snapshot week, not the page URL week (2)');
  const sv=new URL(build('survivor',survivor()).link);
  assert.deepEqual([sv.searchParams.get('view'),sv.searchParams.get('season'),sv.searchParams.get('sw'),sv.searchParams.has('week')],['survivor','2026','5',false]);
  assert.equal(linkLabel(HREF),'r88510179-collab.github.io/nfl-pool');
  assert.equal(shareFileName(card),'nfl-pool-center-pickem-2026-week-5.png');
  assert.equal(build('survivor',survivor()).fileName,'nfl-pool-center-survivor-2026-week-5.png');
});
await check('the copied summary names the week, the claimed status with every qualifier, each tracked entry, the snapshot time and the link',()=>{
  const card=build('pickem',pickem({rulingsStale:true}));
  assert.equal(card.summary,["NFL Pool Center · 2026 Week 5 · Pick'em Standings",'RULINGS STALE — Rulings not refreshed · last verified rulings apply · 12 of 16 games final · 2 live',
    '1. D.C. 10–2 · #3 of 87 overall','2. JC 9–3 · T-8 of 87 overall','2. DJS 9–3 · T-8 of 87 overall','4. Thaddeus 7–5 · T-41 of 87 overall','Pool size: 87 entries',
    'Snapshot Oct 11, 2026, 3:42 PM EDT · revision 2','https://r88510179-collab.github.io/nfl-pool/?view=standings&season=2026&week=5'].join('\n'));
  const sv=build('survivor',survivor({flags:['2 TEAM RESULTS UNVERIFIED']}));
  assert.equal(sv.summary,['NFL Pool Center · 2026 Week 5 · Survivor Pool','LIVE · 2 TEAM RESULTS UNVERIFIED — 8 entries pending','Still in 42 of 120 · Out 78 · Pending 8 · Submitted 50',
    'D.C.: ALIVE · KC — Alive through Week 5','Thaddeus: PENDING · SF — Week 5 game pending','DJS: OUT · BUF — BUF lost in Week 3',
    'Snapshot Oct 11, 2026, 3:42 PM EDT · revision 7','https://r88510179-collab.github.io/nfl-pool/?view=survivor&season=2026&sw=5'].join('\n'));
  assert.equal(card.shareText,"2026 Week 5 Pick'em Standings · RULINGS STALE\nhttps://r88510179-collab.github.io/nfl-pool/?view=standings&season=2026&week=5");
  assert.match(card.alt,/^Pick'em Standings card, 2026 Week 5: RULINGS STALE — /);
});

// ---- Layout and drawing.
const longNames=pickem({entries:[entry('Maximilian Featherstonehaugh-Worthington III',10,2,4,1,rank(3,1,4,1)),entry('JC',9,3,4,2,rank(8,5,10,2)),entry('DJS',9,3,4,2,rank(8,5,10,2)),entry('Thaddeus',7,5,4,4,rank(41,9,48,4))]});
const worstPickem=pickem({publishedStale:true,rulingsStale:true,fieldSize:null,feed:{...pickem().feed,incomplete:true,warnings:2,review:true,fetchedAt:iso(NOW-95000)},
  entries:[...pickem().entries,entry('Maximilian Featherstonehaugh-Worthington',6,6,4,5,null)].map(e=>({...e,field:null}))});
const worstSurvivor=survivor({flags:['1 TEAM RESULT AWAITING RULING','2 TEAM RESULTS UNVERIFIED','1 TEAM RESULT UNDER REVIEW','3 TEAM RESULTS ON HOLD'],publishedStale:true,rulingsStale:true,feed:{at:NOW-70000,failed:false},
  counts:{active:39,pending:8,out:78,outThisWeek:12,submitted:50,legalPicks:48,awaitingRuling:1,onHold:2},
  tracked:[tracked('Bartholomew-Alexander Featherstone','RULING','KC','Week 5 KC game halted (STATUS_SUSPENDED): awaiting pool ruling'),tracked('DJS','HOLD','BUF','Week 5 BUF on hold: ruling information unavailable'),tracked('Thaddeus','ALIVE','PIT','Alive through Week 5 · Week 4 PIT advanced by commissioner ruling',true)]});
const CARDS={pickem:pickem(),final:allFinal(),longNames,worstPickem,hold:pickem({hold:true}),unavailable:pickem({feed:{...pickem().feed,failed:true}}),hugeField:pickem({fieldSize:12345678}),
  survivor:survivor(),worstSurvivor,hugeSurvivor:survivor({fieldSize:1234567890,counts:{...survivor().counts,out:1234567848}})};
await check('every string drawn fits its column and stays on the card, in every state and the worst cases',()=>{
  for(const [name,snapshot] of Object.entries(CARDS)){
    const card=build(snapshot.contest,snapshot);assert.equal(card.ok,true,name);
    const {calls,strokes,layout}=drawn(card);assert(calls.length>20,`${name}: drawn`);
    for(const c of [...calls,...strokes]){
      assert(c.text.length>0,`${name}: an empty string is never drawn`);
      // A string a little too wide is condensed to its limit, never by more than MIN_CONDENSE; anything wider is set smaller or cut.
      assert(Number.isFinite(c.maxWidth)&&c.width*MIN_CONDENSE<=c.maxWidth+.01,`${name}: "${c.text}" is ${c.width.toFixed(1)} wide for a ${c.maxWidth.toFixed(1)} limit`);
      const {left,right}=edges(c);
      assert(left>=0&&right<=CARD_WIDTH&&c.y>0&&c.y<CARD_HEIGHT,`${name}: "${c.text}" at ${left.toFixed(1)}..${right.toFixed(1)}, ${c.y} is on the card`);
    }
    for(const t of layout.texts)if(t.box)assert(t.x>=t.box[0]-.01&&t.x+t.width<=t.box[1]+.01,`${name}: ${t.role} "${t.text}" stays in its column ${t.box.map(v=>v.toFixed(1)).join('..')}`);
    const rows=layout.boxes.filter(b=>b.role==='row');
    assert.equal(rows.length,card.rows.length,`${name}: one row per tracked entry`);
    rows.forEach((b,i)=>{assert(b.x>=0&&b.x+b.w<=CARD_WIDTH,`${name}: row ${i} is on the card`);if(i)assert(b.y>=rows[i-1].y+rows[i-1].h,`${name}: rows ${i-1} and ${i} do not overlap`)});
  }
});
await check('the card draws what it claims: brand, title, season and week, status, every tracked entry with its place, record and rank, the totals, the snapshot and the link',()=>{
  const {texts,strokes}=drawn(build('pickem',pickem()));
  for(const t of ['POOL CENTER','PICK’EM','STANDINGS','SEASON 2026 • WEEK 5','LIVE','12 OF 16 GAMES FINAL · 2 LIVE','1ST','D.C.','10–2','FIELD RANK','#3','T-2','JC','T-8','DJS','4','Thaddeus','7–5','T-41',
    'TOTAL POOL ENTRIES: ','87','SNAPSHOT OCT 11, 2026, 3:42 PM EDT · REVISION 2','r88510179-collab.github.io/nfl-pool'])assert(texts.includes(t),`drawn: ${t}`);
  assert.deepEqual(strokes.map(c=>c.text),['PICK’EM','PICK’EM','STANDINGS','STANDINGS'],'only the title is outlined');
  const sv=drawn(build('survivor',survivor())).texts;
  for(const t of ['POOL CENTER','SURVIVOR POOL','SEASON 2026 • WEEK 5','LIVE','8 ENTRIES PENDING','TOTAL FIELD:','120','REMAINING:','42','SUBMISSIONS:','50','PENDING:','8',
    'D.C.','KC · ALIVE THROUGH WEEK 5','ALIVE','Thaddeus','SF · WEEK 5 GAME PENDING','PENDING','DJS','BUF LOST IN WEEK 3','OUT','TOTAL SURVIVOR ENTRIES: ','SNAPSHOT OCT 11, 2026, 3:42 PM EDT · REVISION 7','r88510179-collab.github.io/nfl-pool'])
    assert(sv.includes(t),`drawn: ${t}`);
  assert(!sv.some(t=>/POOL ENTRIES|PICK.EM/.test(t)),'no Pick’em figure on a Survivor card');
  for(const t of [...texts,...sv])assert(!/NFLPOOLCENTER|\.COM/i.test(t),`no other address: ${t}`);
});
await check('a FINAL Pick’em week reads as one gold line; any other state is a status pill, and its qualifiers and detail are spelled out',()=>{
  const fin=drawn(build('pickem',allFinal()));
  assert.deepEqual(fin.layout.texts.filter(t=>/^status/.test(t.role)).map(t=>[t.role,t.text]),[['status','SEASON 2026 • WEEK 5 FINAL']]);
  assert.deepEqual(fin.layout.detail,[],'nothing qualifies a clean FINAL');
  const voided=drawn(build('pickem',{...allFinal(),games:{total:16,final:15,void:1,live:0,remaining:0},entries:allFinal().entries.map(e=>({...e,w:e.w-1}))}));
  assert.deepEqual(voided.layout.detail,['ALL 16 GAMES RESOLVED · 1 VOID'],'a void game is always said');
  const stale=drawn(build('pickem',pickem({rulingsStale:true,feed:{...pickem().feed,fetchedAt:iso(NOW-300000)}})));
  assert.deepEqual(stale.layout.texts.filter(t=>t.role==='status-pill').map(t=>t.text),['RULINGS STALE']);
  assert.match(stale.layout.detail[0],/^DELAYED · RULINGS NOT REFRESHED\b/,'the qualifiers lead the detail');
  assert(stale.layout.detail.length===2&&stale.layout.detail[1].endsWith('SCORES AS OF 3:37 PM'),`a delayed card keeps its time: ${JSON.stringify(stale.layout.detail)}`);
  assert(stale.layout.detailSize<26&&stale.layout.detailSize>=22,'set smaller before anything is cut');
  assert.equal(drawn(build('pickem',pickem({rulingsStale:true}))).layout.detailSize,26,'a detail that fits keeps its size');
  const sv=drawn(build('survivor',worstSurvivor));
  assert.equal(sv.layout.texts.find(t=>t.role==='status-pill').text,'PUBLISHED DATA STALE');
  assert(sv.layout.detail.length===2&&sv.layout.detail[1].endsWith('…'),'the qualifiers wrap to two lines and the rest is cut, never dropped silently');
});
await check('gold is the Pick’em group leader’s alone; Survivor rows are green when alive, red when out and amber otherwise',()=>{
  const pk=drawn(build('pickem',pickem())).layout.boxes.filter(b=>b.role==='row');
  assert.deepEqual(pk.map(b=>b.gold),[true,false,false,false]);
  assert(pk[0].h>pk[1].h,'the leader’s plate stands out');
  const level=drawn(build('pickem',pickem({entries:pickem().entries.map(e=>({...e,w:9,l:3,groupRank:1,leader:true}))}))).layout.boxes.filter(b=>b.role==='row');
  assert.deepEqual(level.map(b=>b.gold),[false,false,false,false]);
  const tones=snap=>drawn(build('survivor',snap)).layout.boxes.filter(b=>b.role==='row').map(b=>b.tone);
  assert.deepEqual(tones(survivor()),['alive','pending','out']);
  assert.deepEqual(tones(worstSurvivor),['alive','pending','pending'],'ALIVE, then RULING and HOLD');
  assert.deepEqual(tones(survivor({tracked:[tracked('A','LIVE','KC','x'),tracked('B','OUT','NE','y'),tracked('C','OUT','SF','z')]})),['pending','out','out']);
  const pills=snap=>drawn(build(snap.contest,snap)).layout.boxes.filter(b=>b.role==='row-status').map(b=>b.tone);
  assert.deepEqual(pills(survivor()),['alive','pending','out'],'each status pill in its row’s colour');
});
await check('the status pill is green when LIVE, red when FINAL, amber when qualified and an outline when the data is unavailable or held',()=>{
  const pill=snap=>drawn(build(snap.contest,snap)).layout.boxes.find(b=>b.role==='status-pill')?.tone;
  assert.equal(pill(pickem()),'live');
  for(const o of [{rulingsStale:true},{publishedStale:true},{feed:{...pickem().feed,review:true}},{feed:{...pickem().feed,fetchedAt:iso(NOW-60000)}}])assert.equal(pill(pickem(o)),'pending',JSON.stringify(o));
  assert.equal(pill(pickem({feed:{...pickem().feed,failed:true}})),'bad');assert.equal(pill(pickem({hold:true})),'bad');
  assert.equal(pill(allFinal()),undefined,'a clean FINAL Pick’em week is a gold line, not a pill');
  assert.equal(pill(survivor({counts:{...survivor().counts,active:34,pending:0,out:86,outThisWeek:20}})),'final');
  assert.equal(pill(survivor({flags:['1 TEAM RESULT UNVERIFIED']})),'pending','a flagged LIVE week is a warning');
  assert.equal(pill(survivor({feed:{at:NOW-6000,failed:true}})),'bad');
});
await check(`tracked rows stay at least ${MIN_ROW} px tall, between the status and the totals, in the worst cases (two detail lines, a status pill on its own line, the most rows)`,()=>{
  const typical=cardLayout(recorder().ctx,build('pickem',pickem()));
  assert(typical.rowH>=110,`typical Pick'em rows ${typical.rowH}`);
  // The tallest Pick'em content: the worst status over five rows, two of them tied leaders on gold plates.
  const twoLeaders=pickem({...worstPickem,entries:worstPickem.entries.map((e,i)=>i===1?{...e,w:10,l:2,groupRank:1,leader:true}:i===2?{...e,groupRank:3}:e)});
  for(const [name,snapshot,bottom] of [['Pick’em worst',worstPickem,1176],['Pick’em two leaders',twoLeaders,1176],['Survivor worst',worstSurvivor,1124],['Survivor typical',survivor(),1124]]){
    const card=build(snapshot.contest,snapshot);assert.equal(card.ok,true,name);
    const layout=cardLayout(recorder().ctx,card);
    assert(layout.rowH>=MIN_ROW,`${name} rows ${layout.rowH}`);
    assert(layout.rows.length===card.rows.length&&layout.end<=bottom,`${name} rows end at ${layout.end}, above the totals (${bottom})`);
    const statusEnd=layout.detail.length?layout.detailY+(layout.detail.length-1)*layout.detailLead+10:layout.bottom;
    assert((card.contest==='survivor'?layout.metricsY:layout.rowsY)>statusEnd,`${name}: the status ends before the panels`);
    if(card.contest==='survivor')assert(layout.rowsY>=layout.metricsY+layout.metricsH,`${name}: the rows start below the metric panels`);
  }
});
await check('a long name is condensed, then set smaller, then cut with an ellipsis before the record, never drawn over it',()=>{
  const {calls}=drawn(build('pickem',longNames)),name=calls.find(c=>c.text.startsWith('Maximilian')),record=calls.find(c=>c.text==='10–2');
  assert(name.text.endsWith('…'),name.text);assert(edges(name).right<=edges(record).left-20,'the name ends before the record');
  const close=drawn(build('pickem',pickem({entries:[entry('Bartholomew',10,2,4,1,rank(3,1,4,1)),...pickem().entries.slice(1)]}))).calls.find(c=>c.text.startsWith('Bartholomew'));
  assert.equal(close.text,'Bartholomew','a name that nearly fits is condensed and set smaller, not cut');assert(close.width>close.maxWidth,'condensed to its column');
});
await check('the font falls back to sans-serif where the canvas cannot parse the system font stacks',()=>{
  const r=recorder({parsesFonts:false});drawCard(r.ctx,build('pickem',pickem()),{Path2D:undefined});
  assert(r.calls.length>20&&r.calls.every(c=>/^\d+ \d+px sans-serif$/.test(c.font)),'every string is drawn in sans-serif, at its own weight and size');
  const ok=recorder();drawCard(ok.ctx,build('pickem',pickem()),{Path2D:undefined});
  assert(ok.calls.some(c=>/Bahnschrift/.test(c.font))&&ok.calls.some(c=>/"Roboto Condensed"/.test(c.font)),'the system stacks where they parse');
});
await check('the emblem is drawn from path data only where Path2D exists; the card never loads an image',()=>{
  const paths=[];
  class P{constructor(d){paths.push(d)}}
  const r=recorder();r.ctx.drawImage=()=>{throw new Error('no image is ever drawn')};
  drawCard(r.ctx,build('survivor',survivor()),{Path2D:P});
  assert.equal(paths.length,7,'the shield, its inner edge, two letters and three stripes');
  const none=recorder();none.ctx.drawImage=r.ctx.drawImage;drawCard(none.ctx,build('survivor',survivor()),{Path2D:undefined});
  assert(none.calls.length>20,'without Path2D the card draws without the emblem');
});
await check('fitText and wrapText: an ellipsis where text does not fit; breaks between segments, never a line that starts with the separator',()=>{
  const {ctx}=recorder();ctx.font='600 20px x';
  assert.equal(fitText(ctx,'Short',500),'Short');
  const cut=fitText(ctx,'Featherstonehaugh-Worthington',150);assert(cut.endsWith('…')&&ctx.measureText(cut).width<=150,cut);
  assert.equal(fitText(ctx,'Anything',3),'');
  const lines=wrapText(ctx,'Score feed unavailable · last verified 3:32 PM · 12 of 16 games final · 2 live',560,2);
  assert.equal(lines.length,2);assert(lines.every(l=>!l.startsWith('·')&&ctx.measureText(l).width<=560),JSON.stringify(lines));
  assert.equal(lines.join(' · '),'Score feed unavailable · last verified 3:32 PM · 12 of 16 games final · 2 live','nothing is lost when it fits');
  assert.deepEqual(wrapText(ctx,'aaaa bbbb cccc · dddd eeee ffff gggg hhhh iiii',270,2),['aaaa bbbb cccc · dddd eeee','ffff gggg hhhh iiii'],
    'the break stays inside a segment where breaking at its start would cut the last line');
  assert.deepEqual(wrapText(ctx,'aaaa bbbb cccc · dddd eeee ffff gggg',270,2),['aaaa bbbb cccc','dddd eeee ffff gggg'],'and moves to the segment start where nothing is lost');
  const one=wrapText(ctx,'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu',200,1);
  assert.equal(one.length,1);assert(one[0].endsWith('…'));
  assert.deepEqual(wrapText(ctx,'',300,2),[]);
});

// ---- Native sharing helpers.
await check('file sharing is offered only where navigator.share and canShare({files}) both allow it',()=>{
  const file={name:'card.png'};
  assert.deepEqual(shareSupport({share(){},canShare:x=>Array.isArray(x.files),clipboard:{writeText(){}}},file),{share:true,files:true,clipboard:true});
  assert.deepEqual(shareSupport({share(){},canShare:()=>false},file),{share:true,files:false,clipboard:false},'share without files (text only)');
  assert.deepEqual(shareSupport({share(){}},file),{share:true,files:false,clipboard:false},'share without canShare (no file support)');
  assert.deepEqual(shareSupport({share(){},canShare(){throw new TypeError('bad')}},file),{share:true,files:false,clipboard:false},'canShare throwing');
  assert.deepEqual(shareSupport({},file),{share:false,files:false,clipboard:false},'no Web Share at all');
  assert.deepEqual(shareSupport(undefined,file),{share:false,files:false,clipboard:false});
  assert.deepEqual(shareSupport({share(){},canShare:()=>true},null),{share:true,files:false,clipboard:false},'no File to offer');
  const card=build('pickem',pickem());
  assert.deepEqual(sharePayload(card,file,{canShare:()=>true}),{files:[file],title:card.shareTitle,text:card.shareText});
  assert.deepEqual(sharePayload(card,file,{canShare:x=>!x.text}),{files:[file]},'the file alone where text cannot ride along');
  assert.deepEqual(sharePayload(card,file,{canShare(){throw new Error('x')}}),{files:[file]});
});

// ---- The combined dashboard card (Home): both snapshots on one card, each checked and labelled on its own.
const both=(pk=pickem(),sv=survivor())=>({pickem:pk,survivor:sv});
const lines=card=>card.summary.split('\n');
await check('a combined card is both contests on one card, each exactly as its own card: rows, metrics, status, week and revision, with one link to Home and one summary',()=>{
  const card=build('dashboard',both()),pk=build('pickem',pickem()),sv=build('survivor',survivor());
  assert.equal(card.ok,true);
  assert.deepEqual([card.contest,card.title,card.season,card.week,card.survivorWeek,card.revision,card.survivorRevision,card.weeks],['dashboard','Weekly Dashboard',2026,5,5,2,7,'Week 5']);
  assert.deepEqual([card.pickem.rows,card.pickem.status,card.pickem.total,card.pickem.fieldSize,card.pickem.week,card.pickem.revision],[pk.rows,pk.status,pk.total,87,5,2],"the Pick'em half is the Pick'em card");
  assert.deepEqual([card.survivor.rows,card.survivor.metrics,card.survivor.status,card.survivor.counts,card.survivor.week,card.survivor.revision],[sv.rows,sv.metrics,sv.status,sv.counts,5,7],'the Survivor half is the Survivor card');
  assert.equal(card.link,'https://r88510179-collab.github.io/nfl-pool/?view=home&season=2026&week=5&sw=5','the link opens Home with both weeks');
  assert.equal(card.linkLabel,'r88510179-collab.github.io/nfl-pool');
  assert.equal(card.fileName,'nfl-pool-center-dashboard-2026-week-5.png');
  assert.equal(card.shareTitle,'NFL Pool Center · 2026 Week 5 Weekly Dashboard');
  assert.equal(card.shareText,`2026 Weekly Dashboard · Pick'em Week 5 LIVE · Survivor Week 5 LIVE\n${card.link}`);
  assert.deepEqual([card.status.label,card.status.tone,card.status.flags],["PICK'EM LIVE · SURVIVOR LIVE",'ok',[]]);
  assert.equal(card.alt,"Weekly Dashboard card, 2026: Pick'em Week 5 LIVE, D.C. 10–2 first of the tracked group; Survivor Week 5 LIVE, 42 of 120 entries remaining.");
  assert.deepEqual(lines(card),['NFL Pool Center · 2026 Weekly Dashboard',`Pick'em Week 5 · ${lines(pk)[1]}`,...lines(pk).slice(2,-2),`Survivor Week 5 · ${lines(sv)[1]}`,...lines(sv).slice(2,-2),
    `Snapshot ${card.snapshot} · Pick'em revision 2 · Survivor revision 7`,card.link],'the summary is both summaries, each under its own week and status');
  assert.equal(card.snapshot,'Oct 11, 2026, 3:42 PM EDT');
});
await check('each contest claims its own status: the card never says LIVE or FINAL for both from one contest, and the text and the drawing name each',()=>{
  const fin=build('dashboard',both(allFinal(),survivor()));
  assert.deepEqual([fin.pickem.status.label,fin.survivor.status.label,fin.status.label,fin.status.tone],['FINAL','LIVE',"PICK'EM FINAL · SURVIVOR LIVE",'ok']);
  assert.match(fin.shareText,/^2026 Weekly Dashboard · Pick'em Week 5 FINAL · Survivor Week 5 LIVE\n/);
  const down=build('dashboard',both(pickem(),survivor({feed:{at:NOW-6000,failed:true}})));
  assert.deepEqual([down.pickem.status.label,down.survivor.status.label,down.status.tone],['LIVE','RESULT FEED UNAVAILABLE','bad'],'the card as a whole takes the more serious tone');
  assert.match(down.status.detail,/^Pick'em: 12 of 16 games final · 2 live · Survivor: Result feed unavailable · last verified 3:42 PM · 8 entries pending$/);
  const stale=build('dashboard',both(pickem({publishedStale:true}),survivor({flags:['1 TEAM RESULT UNVERIFIED']})));
  assert.deepEqual([stale.pickem.status.label,stale.survivor.status.label,stale.status.tone,stale.status.flags],['PUBLISHED DATA STALE','LIVE','warn',['Survivor 1 TEAM RESULT UNVERIFIED']]);
  const d=drawn(down);
  assert.deepEqual(d.layout.texts.filter(t=>t.role==='status-pill').map(t=>t.text),['LIVE','RESULT FEED UNAVAILABLE'],"the Pick'em pill, then the Survivor pill");
  assert.deepEqual(d.layout.boxes.filter(b=>b.role==='status-pill').map(b=>b.tone),['live','bad']);
  assert.deepEqual(d.layout.texts.filter(t=>t.role==='detail').map(t=>t.text),['12 OF 16 GAMES FINAL · 2 LIVE','RESULT FEED UNAVAILABLE · LAST VERIFIED 3:42 PM · 8 ENTRIES PENDING'],'each detail line under its own bar');
  const hold=drawn(build('dashboard',both(pickem({hold:true}),survivor({hold:true,counts:{active:0,pending:0,out:0,outThisWeek:0,submitted:0,legalPicks:0,awaitingRuling:0,onHold:120},tracked:survivor().tracked.map(t=>({...t,status:'HOLD'}))}))));
  assert.deepEqual(hold.layout.texts.filter(t=>t.role==='status-pill').map(t=>t.text),['ON HOLD','ON HOLD']);
});
await check('the contests may be on different weeks: both are named in the context line, the section bars, the footer, the link, the file name and the titles; different seasons are refused',()=>{
  const card=build('dashboard',both(pickem({week:6,revision:1}),survivor()));
  assert.deepEqual([card.week,card.survivorWeek,card.weeks],[6,5,"Pick'em Week 6 · Survivor Week 5"]);
  assert.equal(card.link,'https://r88510179-collab.github.io/nfl-pool/?view=home&season=2026&week=6&sw=5');
  assert.equal(card.fileName,'nfl-pool-center-dashboard-2026-week-6-survivor-week-5.png');
  assert.equal(card.shareTitle,"NFL Pool Center · 2026 Pick'em Week 6 · Survivor Week 5 Weekly Dashboard");
  assert.match(card.summary,/^Pick'em Week 6 · LIVE/m);assert.match(card.summary,/^Survivor Week 5 · LIVE/m);assert.match(card.summary,/Pick'em revision 1 · Survivor revision 7$/m);
  const texts=drawn(card).texts;
  assert(texts.includes('SEASON 2026 · PICK’EM WEEK 6 · SURVIVOR WEEK 5'),'the context line names both weeks');
  assert(texts.includes('PICK’EM STANDINGS · WEEK 6')&&texts.includes('SURVIVOR POOL · WEEK 5'),'each bar names its own week');
  assert(texts.some(t=>t.endsWith('PICK’EM REVISION 1 · SURVIVOR REVISION 7')),'the footer names both revisions');
  const other=build('dashboard',both(pickem(),survivor({season:2025})));
  assert.equal(other.ok,false);assert.equal(other.reason,"A combined card can't be made right now: Pick'em shows the 2026 season and Survivor the 2025 season.");
});
await check('a combined card is refused whole when either contest cannot be shared, saying which and why, and what can still be shared alone',()=>{
  const notReady=build('dashboard',both(pickem(),{ready:false,reason:'Survivor results are still loading.'}));
  assert.deepEqual(notReady,{ok:false,reason:"Survivor results are still loading. The combined card needs both contests; Pick'em standings can be shared on their own meanwhile."});
  assert.equal(build('dashboard',both({ready:false,reason:'Scores for this week are still loading.'},survivor())).reason,'Scores for this week are still loading. The combined card needs both contests; Survivor results can be shared on their own meanwhile.');
  assert.equal(build('dashboard',both({ready:false},survivor())).reason,"Pick'em has nothing to share yet. The combined card needs both contests; Survivor results can be shared on their own meanwhile.");
  assert.equal(build('dashboard',both(null,survivor())).reason,"Pick'em did not answer, so the combined card can't be made. Reload the page and try again.");
  assert.equal(build('dashboard',both(pickem(),null)).reason,"Survivor did not answer, so the combined card can't be made. Reload the page and try again.");
  assert.match(build('dashboard',both(pickem(),pickem())).reason,/different contest/);
  assert.match(build('dashboard',both(survivor(),survivor())).reason,/different contest/);
  assert.match(build('dashboard',null).reason,/Reload the page/);
  assert.equal(build('dashboard',both(pickem({revision:0}),survivor())).reason,"A combined card can't be made right now: Pick'em: the publication record for this week is missing.");
  assert.equal(build('dashboard',both(pickem(),survivor({counts:{...survivor().counts,active:41}}))).reason,"A combined card can't be made right now: Survivor: the field counts do not add up.");
  assert.equal(build('dashboard',both(pickem({entries:[...pickem().entries,entry('E5',6,6,4,5,rank(60,1,69,5))]}),survivor())).reason,"A combined card can't be made right now: only 4 tracked Pick'em entries fit on it.");
  assert.deepEqual(DASHBOARD_MAX_ROWS,{pickem:4,survivor:3});
  assert.equal(build('dashboard',both(pickem({entries:pickem().entries.slice(0,2).map((e,i)=>({...e,groupRank:i+1,leader:i===0}))}),survivor({tracked:survivor().tracked.slice(0,1)}))).ok,true,'fewer rows fit');
});
await check('Survivor results the page refreshes once a minute (feed.interval, Home) are fresh for 90 s; without an interval the 30 s limit stands; an invalid interval is refused',()=>{
  const at=(ms,more={})=>({at:NOW-ms,failed:false,...more});
  assert.equal(build('survivor',survivor({feed:at(50000,{interval:60000})})).status.label,'LIVE');
  assert.equal(build('survivor',survivor({feed:at(90000,{interval:60000})})).status.label,'LIVE','90 s is the limit');
  assert.equal(build('survivor',survivor({feed:at(91000,{interval:60000})})).status.label,'DELAYED');
  assert.equal(build('survivor',survivor({feed:at(50000)})).status.label,'DELAYED','no interval: the 30 s limit');
  assert.equal(build('survivor',survivor({feed:at(31000,{interval:20000})})).status.label,'DELAYED','a 20 s interval keeps the 30 s limit');
  assert.equal(build('survivor',survivor({feed:at(29000,{interval:20000})})).status.label,'LIVE');
  assert.equal(build('dashboard',both(pickem(),survivor({feed:at(50000,{interval:60000})}))).survivor.status.label,'LIVE','the combined card uses the same limit');
  assert.equal(build('dashboard',both(pickem(),survivor({feed:at(50000)}))).survivor.status.label,'DELAYED');
  for(const interval of [0,-1,'60000',1.5,null])assert.match(build('survivor',survivor({feed:at(1000,{interval})})).reason,/result feed state/,String(interval));
  assert.deepEqual([freshSeconds(60000),freshSeconds(20000),freshSeconds(undefined),freshSeconds(10000),freshSeconds(100000)],[90,30,30,30,150]);
});
await check('a combined card, its summary and its drawing carry only public values, never a field entry or anything else a snapshot holds',()=>{
  const leaky={fieldEntries:[{id:'field-001',pickNumbers:[1,4],tiebreak:42}],admin_note:'PRIVATE ADMIN NOTE',created_by:'auth-user-7f3a',config:{secret:true}};
  const card=build('dashboard',both(pickem({...leaky,entries:pickem().entries.map(e=>({...e,id:'dc',pickNumbers:[1,3],picks:['DEN']}))}),survivor({...leaky,tracked:survivor().tracked.map(t=>({...t,id:'dc',picks:['PIT','SF']}))})));
  const text=JSON.stringify(card)+drawn(card).texts.join('\n');
  for(const secret of ['field-001','PRIVATE','auth-user','pickNumbers','"picks"','"id"','secret','DEN','PIT'])assert(!text.includes(secret),secret);
});
await check('the combined card draws both panels inside 1080 × 1350: two bars with their own pills, the Pick’em rows between the bars, the Survivor metrics and rows below, every text in its column, nothing cut, nothing under 18 px',()=>{
  const card=build('dashboard',both()),d=drawn(card),L=d.layout;
  const bars=L.boxes.filter(b=>b.role==='section'),rows=L.boxes.filter(b=>b.role==='row'),metrics=L.boxes.filter(b=>b.role==='metric');
  assert.equal(bars.length,2);assert.equal(rows.length,7);assert.equal(metrics.length,4);
  assert.deepEqual(rows.map(r=>r.contest),['pickem','pickem','pickem','pickem','survivor','survivor','survivor']);
  const pk=rows.slice(0,4),sv=rows.slice(4);
  assert(bars[0].y>280&&bars[0].y+bars[0].h<pk[0].y,"the Pick'em bar is above its rows");
  assert(pk.every(r=>r.y+r.h<bars[1].y),"the Pick'em rows end above the Survivor bar");
  assert(metrics.every(m=>m.y>bars[1].y+bars[1].h)&&sv.every(r=>r.y>=Math.max(...metrics.map(m=>m.y+m.h))),'the Survivor metrics sit under its bar and its rows under the metrics');
  assert(L.end<=1250&&sv.every(r=>r.y+r.h<=1250),'the rows end above the footer');
  for(let i=1;i<rows.length;i++)assert(rows[i].y>=rows[i-1].y+rows[i-1].h,`rows ${i} and ${i+1} do not overlap`);
  assert(pk.every(r=>r.h>=78)&&sv.every(r=>r.h>=62),`row heights ${rows.map(r=>r.h)}`);
  assert.deepEqual(pk.map(r=>r.gold),[true,false,false,false],'the sole leader on gold');
  for(const t of L.texts){
    assert(t.x>=0&&t.x+t.width<=CARD_WIDTH&&t.top>=0&&t.bottom<=CARD_HEIGHT,`${t.role} "${t.text}" lies inside the card`);
    if(t.box)assert(t.x>=t.box[0]-.01&&t.x+t.width<=t.box[1]+.01,`${t.role} "${t.text}" stays in its column ${t.box.map(v=>v.toFixed(1)).join('..')}`);
  }
  assert.deepEqual(L.texts.filter(t=>t.truncated).map(t=>t.text),[],'nothing is cut');
  assert(Math.min(...L.texts.map(t=>t.size))>=18,`smallest text ${Math.min(...L.texts.map(t=>t.size))} px`);
  assert(d.texts.includes('POOL CENTER')&&d.texts.includes('WEEKLY DASHBOARD'));
  assert(d.texts.includes('SNAPSHOT OCT 11, 2026, 3:42 PM EDT'),'the header carries the snapshot time');
  assert.deepEqual(L.texts.filter(t=>t.role==='section-title').map(t=>t.text),['PICK’EM STANDINGS · WEEK 5','SURVIVOR POOL · WEEK 5']);
  assert.deepEqual(L.texts.filter(t=>t.role==='status-pill').map(t=>t.text),['LIVE','LIVE']);
  assert.deepEqual(L.texts.filter(t=>t.role==='name').map(t=>t.text),['D.C.','JC','DJS','Thaddeus','D.C.','Thaddeus','DJS'],'the Survivor rows lead with the entry still in, then pending, then out');
  assert.deepEqual(L.texts.filter(t=>t.role==='record').map(t=>t.text),['10–2','9–3','9–3','7–5']);
  assert.deepEqual(L.texts.filter(t=>t.role==='rank').map(t=>t.text),['#3','T-8','T-8','T-41']);
  assert.deepEqual(L.texts.filter(t=>t.role==='team').map(t=>t.text),['KC','SF','BUF']);
  assert.deepEqual(L.texts.filter(t=>t.role==='row-status').map(t=>t.text),['ALIVE','PENDING','OUT']);
  assert.deepEqual(L.boxes.filter(b=>b.role==='row-status').map(b=>b.tone),['alive','pending','out']);
  assert.deepEqual(L.texts.filter(t=>t.role==='metric-label').map(t=>t.text),['TOTAL FIELD:','REMAINING:','SUBMISSIONS:','PENDING:']);
  assert.deepEqual(L.texts.filter(t=>t.role==='metric-value').map(t=>t.text),['120','42','50','8']);
  assert.deepEqual([...L.texts.filter(t=>t.role==='total').map(t=>t.text),...L.texts.filter(t=>t.role==='total-value').map(t=>t.text)],['TOTAL POOL ENTRIES: ','87']);
  assert.equal(L.texts.find(t=>t.role==='meta').text,'SNAPSHOT OCT 11, 2026, 3:42 PM EDT · PICK’EM REVISION 2 · SURVIVOR REVISION 7');
  assert.equal(L.texts.find(t=>t.role==='site').text,'r88510179-collab.github.io/nfl-pool');
  assert(!d.texts.some(t=>/NFLPOOLCENTER|\.COM/i.test(t)),'no other address');
});
await check('long statuses, long names and a no-pick row stay inside the combined card; a field that is not published says so in place of the pool size',()=>{
  const card=build('dashboard',both(pickem({fieldSize:null,feed:{...pickem().feed,failed:true},entries:pickem().entries.map((e,i)=>({...e,field:null,name:i===0?'A tracked entry with a very long name indeed':e.name,noPicks:i===3}))}),
    survivor({feed:{at:NOW-6000,failed:true},tracked:[tracked('Another very long tracked entrant name','ALIVE','KC','Alive'),tracked('DJS','OUT',null,'No pick',true),tracked('Thaddeus','RULING','SF','Awaiting a ruling')]})));
  assert.equal(card.ok,true);
  const d=drawn(card),L=d.layout;
  for(const t of L.texts){assert(t.x>=0&&t.x+t.width<=CARD_WIDTH,`${t.role} "${t.text}" lies inside the card`);if(t.box)assert(t.x>=t.box[0]-.01&&t.x+t.width<=t.box[1]+.01,`${t.role} "${t.text}" stays in its column`)}
  assert.deepEqual(L.texts.filter(t=>t.role==='status-pill').map(t=>t.text),['FEED UNAVAILABLE','RESULT FEED UNAVAILABLE']);
  assert.deepEqual(L.texts.filter(t=>t.role==='section-title').map(t=>t.text),['PICK’EM STANDINGS · WEEK 5','SURVIVOR POOL · WEEK 5'],'the bar titles keep their column beside a long pill');
  assert(d.texts.includes('FULL-FIELD RANKS ARE NOT PUBLISHED FOR THIS WEEK.')&&!d.texts.some(t=>/TOTAL POOL ENTRIES/.test(t)));
  assert.deepEqual(L.texts.filter(t=>t.role==='rank'),[],'no rank is drawn without a published field');
  assert.deepEqual(L.texts.filter(t=>t.role==='team').map(t=>t.text),['KC','SF','NO PICK']);
  assert.deepEqual(L.texts.filter(t=>t.role==='row-status').map(t=>t.text),['ALIVE','RULING','OUT']);
  assert(L.texts.some(t=>t.role==='note'&&t.text==='NO PICKS SUBMITTED'));
  assert.match(card.summary,/DJS: OUT — UNDER REVIEW · No pick/);
});
await check('the single cards are unchanged by the combined card: their layouts, statuses, links and names read exactly as before',()=>{
  const pk=build('pickem',pickem()),sv=build('survivor',survivor());
  assert.equal(pk.link,'https://r88510179-collab.github.io/nfl-pool/?view=standings&season=2026&week=5');assert.equal(sv.link,'https://r88510179-collab.github.io/nfl-pool/?view=survivor&season=2026&sw=5');
  assert.deepEqual([pk.fileName,sv.fileName],['nfl-pool-center-pickem-2026-week-5.png','nfl-pool-center-survivor-2026-week-5.png']);
  assert.equal(shareLink('dashboard',{season:2026,week:6,survivorWeek:5},HREF),'https://r88510179-collab.github.io/nfl-pool/?view=home&season=2026&week=6&sw=5');
  for(const card of [pk,sv]){const L=drawn(card).layout;assert(L.rows.length===card.rows.length&&L.rowH>=MIN_ROW,card.contest)}
  assert.equal(drawn(sv).layout.texts.find(t=>t.role==='meta').text,'SNAPSHOT OCT 11, 2026, 3:42 PM EDT · REVISION 7');
});

// ---- share-ui.js on a fake DOM.
class FakeNode{
  constructor(tag,doc){this.tagName=tag.toUpperCase();this.doc=doc;this.children=[];this.attributes={};this.listeners={};this.hidden=false;this.disabled=false;this.className='';this.textContent='';this.dataset={};this.parent=null;this.value=''}
  setAttribute(k,v){this.attributes[k]=String(v);if(k==='href')this.href=String(v);if(k==='download')this.download=String(v)}
  getAttribute(k){return this.attributes[k]??null}
  removeAttribute(k){delete this.attributes[k];if(k==='src')this.src=undefined;if(k==='open')this.open=false}
  appendChild(c){c.parent=this;this.children.push(c);return c}
  remove(){if(this.parent){this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null}}
  addEventListener(t,f){(this.listeners[t]||=[]).push(f)}
  fire(t,event={}){for(const f of this.listeners[t]||[])f({target:this,...event})}
  focus(){this.doc.focused=this}
}
function fakePage({share=null,canShare=null,clipboard=null,execCommand=()=>false,toBlob='ok',context=true,provider=null,dashboard=false,swings=false,href='https://example.test/nfl-pool/?view=standings'}={}){
  const listeners={},doc={focused:null,downloads:[],shares:[],copies:[],revoked:[],created:[],pendingBlob:null};
  const document={
    body:null,
    querySelectorAll:sel=>sel==='[data-share-card]'?[...doc.buttons,...(doc.dashboardButton?[doc.dashboardButton]:[])]:sel==='[data-share-link]'&&doc.linkButton?[doc.linkButton]:[],
    querySelector:sel=>sel==='[data-share-link-status]'?doc.linkStatus??null:null,
    createElement:tag=>{
      const node=new FakeNode(tag,doc);
      if(tag==='dialog'){node.open=false;node.showModal=()=>{node.open=true};node.close=()=>{if(!node.open)return;node.open=false;node.fire('close')}}
      if(tag==='canvas'){node.getContext=()=>context?recorder().ctx:null;node.toBlob=(cb,type)=>{doc.blobType=type;
        if(toBlob==='ok')setTimeout(()=>cb(new Blob(['PNG-BYTES'],{type})));else if(toBlob==='null')setTimeout(()=>cb(null));else if(toBlob==='hold')doc.pendingBlob=()=>cb(new Blob(['LATE'],{type}));else throw new Error('toBlob exploded')}}
      if(tag==='a')node.click=()=>doc.downloads.push({href:node.href,download:node.download});
      if(tag==='textarea')node.select=()=>{doc.selected=node.value};
      return node;
    },
    addEventListener:(t,f)=>{(listeners[t]||=[]).push(f)},
    dispatchEvent:e=>{for(const f of listeners[e.type]||[])f(e);return true},
    execCommand:cmd=>{doc.commands=(doc.commands||[]).concat(cmd);return execCommand(doc)}
  };
  document.body=new FakeNode('body',doc);
  doc.buttons=['pickem','survivor',...(swings?['swings']:[])].map(contest=>{const b=new FakeNode('button',doc);b.hidden=true;b.dataset.shareCard=contest;return b});
  // The Home share menu (home-dashboard.js): a combined-card button, a Copy dashboard link button and its status line.
  if(dashboard){
    doc.dashboardButton=new FakeNode('button',doc);doc.dashboardButton.hidden=true;doc.dashboardButton.dataset.shareCard='dashboard';
    doc.linkButton=new FakeNode('button',doc);doc.linkButton.hidden=true;doc.linkButton.dataset.shareLink='dashboard';
    doc.linkStatus=new FakeNode('p',doc);doc.linkStatus.className='share-status';
  }
  if(provider)document.addEventListener('poolcenter:share',event=>{event.detail.snapshot=provider(event.detail.contest)});
  const navigator={};
  if(share)navigator.share=data=>{doc.shares.push(data);return share(data)};
  if(canShare)navigator.canShare=canShare;
  if(clipboard)navigator.clipboard={writeText:async value=>{doc.copies.push(value);return clipboard(value)}};
  globalThis.document=document;
  Object.defineProperty(globalThis,'navigator',{value:navigator,configurable:true,writable:true});
  globalThis.location={href};
  const realCreate=URL.createObjectURL,realRevoke=URL.revokeObjectURL;
  URL.createObjectURL=blob=>{const url=realCreate(blob);doc.created.push({url,blob});return url};
  URL.revokeObjectURL=url=>{doc.revoked.push(url);realRevoke(url)};
  doc.restore=()=>{URL.createObjectURL=realCreate;URL.revokeObjectURL=realRevoke};
  return doc;
}
let uiInstance=0;
const flush=async(n=10)=>{for(let i=0;i<n;i++)await new Promise(r=>setTimeout(r,0))};
async function shareUi(options){
  const doc=fakePage(options);
  await import(`./share-ui.js?instance=${++uiInstance}`);
  const body=globalThis.document.body,dialog=()=>body.children.find(n=>n.tagName==='DIALOG');
  const find=(node,pred)=>{if(pred(node))return node;for(const c of node.children){const hit=find(c,pred);if(hit)return hit}return null};
  const byText=text=>find(dialog(),n=>n.tagName==='BUTTON'&&n.textContent===text);
  const ui={doc,dialog,byText,
    image:()=>find(dialog(),n=>n.tagName==='IMG'),message:()=>find(dialog(),n=>n.className==='share-placeholder'),status:()=>find(dialog(),n=>/^share-status/.test(n.className)),
    actions:()=>find(dialog(),n=>n.className==='share-actions'),title:()=>find(dialog(),n=>n.tagName==='H2'),
    open:async(contest='pickem')=>{(contest==='dashboard'?doc.dashboardButton:doc.buttons[contest==='pickem'?0:contest==='survivor'?1:2]).fire('click');await flush()},
    copyLink:async()=>{doc.linkButton.fire('click');await flush()},
    click:async text=>{byText(text).fire('click');await flush()}};
  return ui;
}
// share-ui.js reads the real clock, so the page's snapshots are fresh against it, as on a page that is refreshing.
const fresh=snapshot=>snapshot.contest==='pickem'?{...snapshot,feed:{...snapshot.feed,fetchedAt:iso(Date.now()-2000)}}:{...snapshot,feed:{...snapshot.feed,at:Date.now()-2000}};
const pickemProvider=(snap=()=>pickem())=>contest=>fresh(contest==='pickem'?snap():survivor());
const fileShare={share:async()=>{},canShare:x=>Array.isArray(x.files)&&x.files.every(f=>f instanceof File)};

await check('the Share buttons stay hidden until share-ui.js runs, then each previews its own contest',async()=>{
  const doc=fakePage({});assert.deepEqual(doc.buttons.map(b=>b.hidden),[true,true]);doc.restore();
  const ui=await shareUi({...fileShare,provider:pickemProvider()});
  try{
    assert.deepEqual(ui.doc.buttons.map(b=>b.hidden),[false,false]);
    await ui.open('survivor');
    assert.equal(ui.dialog().open,true);assert.equal(ui.title().textContent,'Share Survivor results');
    assert.match(ui.image().alt,/^Survivor Pool card, 2026 Week 5: IN PROGRESS — /,'the card as shared is a snapshot: in progress, never LIVE');
    assert.equal(ui.doc.blobType,'image/png');
  }finally{ui.doc.restore()}
});
await check('Share graphic hands the previewed PNG to navigator.share as a file, in the tap, and downloads nothing',async()=>{
  const ui=await shareUi({...fileShare,provider:pickemProvider()});
  try{
    await ui.open('pickem');
    const preview=ui.image();assert.equal(preview.hidden,false);assert.match(preview.src,/^blob:/);
    assert.equal(ui.byText('Share graphic').disabled,false);assert.equal(ui.byText('Share graphic').hidden,false);
    ui.byText('Share graphic').fire('click');
    assert.equal(ui.doc.shares.length,1,'navigator.share is called synchronously in the tap');
    await flush();
    const [{files,title,text}]=ui.doc.shares,[file]=files;
    assert(file instanceof File);assert.deepEqual([file.name,file.type],['nfl-pool-center-pickem-2026-week-5.png','image/png']);
    assert.equal(await file.text(),await ui.doc.created[0].blob.text(),'the shared file is the previewed PNG');
    assert.equal(ui.doc.created[0].url,preview.src);
    assert.match(title,/^NFL Pool Center · 2026 Week 5 Pick'em Standings$/);assert.match(text,/\?view=standings&season=2026&week=5$/);
    assert.equal(ui.status().textContent,'Shared.');assert.deepEqual(ui.doc.downloads,[]);
  }finally{ui.doc.restore()}
});
await check('a second tap while the share sheet is open starts no second share; the button returns when the sheet closes',async()=>{
  let close;
  const ui=await shareUi({share:()=>new Promise(resolve=>{close=resolve}),canShare:fileShare.canShare,provider:pickemProvider()});
  try{
    await ui.open();
    ui.byText('Share graphic').fire('click');ui.byText('Share graphic').fire('click');await flush();
    assert.equal(ui.doc.shares.length,1);assert.equal(ui.byText('Share graphic').disabled,true,'disabled while the sheet is open');
    close();await flush();
    assert.equal(ui.byText('Share graphic').disabled,false);assert.equal(ui.status().textContent,'Shared.');
  }finally{ui.doc.restore()}
});
await check('cancelling the share sheet only says so: nothing is downloaded or sent instead',async()=>{
  const ui=await shareUi({share:async()=>{throw new DOMException('Share canceled','AbortError')},canShare:fileShare.canShare,provider:pickemProvider()});
  try{
    await ui.open();await ui.click('Share graphic');
    assert.equal(ui.status().textContent,'Share canceled. Nothing was sent.');assert.deepEqual(ui.doc.downloads,[]);assert.equal(ui.doc.shares.length,1);
  }finally{ui.doc.restore()}
});
await check('a share that fails says why and points to Download and Copy link',async()=>{
  const ui=await shareUi({share:async()=>{throw new DOMException('Permission denied','NotAllowedError')},canShare:fileShare.canShare,provider:pickemProvider()});
  try{
    await ui.open();await ui.click('Share graphic');
    assert.match(ui.status().textContent,/Sharing didn’t work here \(Permission denied\)\. Use Download PNG or Copy link instead\./);assert.equal(ui.status().className,'share-status error');
    assert.deepEqual(ui.doc.downloads,[]);
  }finally{ui.doc.restore()}
});
await check('without file sharing, Share graphic is hidden and Download PNG is the main action; Download saves the previewed PNG',async()=>{
  for(const nav of [{},{share:async()=>{}},{share:async()=>{},canShare:()=>false}]){
    const ui=await shareUi({...nav,provider:pickemProvider()});
    try{
      await ui.open();
      assert.equal(ui.byText('Share graphic').hidden,true);assert.equal(ui.byText('Download PNG').className,'share-action primary');
      assert.match(ui.status().textContent,/can’t share images directly/);
      await ui.click('Download PNG');
      assert.deepEqual(ui.doc.downloads,[{href:ui.image().src,download:'nfl-pool-center-pickem-2026-week-5.png'}]);
      assert.equal(ui.doc.shares.length,0);
    }finally{ui.doc.restore()}
  }
});
await check('Copy link and Copy summary use the clipboard, fall back to the copy command, and show the text when neither works',async()=>{
  let ui=await shareUi({...fileShare,clipboard:()=>{},provider:pickemProvider()});
  try{
    await ui.open();await ui.click('Copy link');
    assert.deepEqual(ui.doc.copies,['https://example.test/nfl-pool/?view=standings&season=2026&week=5']);assert.equal(ui.status().textContent,'Link copied.');
    await ui.click('Copy summary');assert.match(ui.doc.copies[1],/^NFL Pool Center · 2026 Week 5 · Pick'em Standings\n/);assert.equal(ui.status().textContent,'Summary copied.');
  }finally{ui.doc.restore()}
  ui=await shareUi({...fileShare,clipboard:()=>{throw new Error('denied')},execCommand:doc=>doc.selected?.startsWith('https://'),provider:pickemProvider()});
  try{await ui.open();await ui.click('Copy link');assert.equal(ui.status().textContent,'Link copied.');assert.deepEqual(ui.doc.commands,['copy'])}finally{ui.doc.restore()}
  ui=await shareUi({...fileShare,provider:pickemProvider()});
  try{
    await ui.open();await ui.click('Copy summary');
    assert.match(ui.status().textContent,/^Couldn’t copy automatically\. Press and hold to copy the summary:\nNFL Pool Center/);assert.equal(ui.status().className,'share-status error');
  }finally{ui.doc.restore()}
});
await check('no card is made from a missing, not-ready or inconsistent snapshot: the reason is shown and no action is offered',async()=>{
  for(const [provider,reason] of [[null,/Reload the page/],[()=>({ready:false,reason:'Scores for this week are still loading.'}),/still loading/],[()=>pickem({revision:0}),/publication record/]]){
    const ui=await shareUi({...fileShare,provider});
    try{
      await ui.open();
      assert.match(ui.message().textContent,reason);assert.equal(ui.actions().hidden,true);assert.equal(ui.image().hidden,true);
      assert.equal(ui.doc.created.length,0,'no PNG is made');
    }finally{ui.doc.restore()}
  }
});
await check('a PNG that cannot be made is reported; the link and the summary can still be copied',async()=>{
  for(const option of [{toBlob:'null'},{toBlob:'throw'},{context:false}]){
    const ui=await shareUi({...fileShare,clipboard:()=>{},...option,provider:pickemProvider()});
    try{
      await ui.open();
      assert.match(ui.message().textContent,/^The image could not be created on this device \(.+\)\. You can still copy the link or the summary\.$/,JSON.stringify(option));
      assert.equal(ui.byText('Share graphic').hidden,true);assert.equal(ui.byText('Download PNG').hidden,true);
      await ui.click('Copy link');assert.equal(ui.status().textContent,'Link copied.');
    }finally{ui.doc.restore()}
  }
});
await check('closing releases the PNG and returns focus to the Share button; a late export never repaints a closed preview',async()=>{
  let ui=await shareUi({...fileShare,provider:pickemProvider()});
  try{
    await ui.open();const url=ui.image().src;ui.dialog().close();
    assert.equal(ui.dialog().open,false);assert.deepEqual(ui.doc.revoked,[url]);assert.equal(ui.doc.focused,ui.doc.buttons[0]);
  }finally{ui.doc.restore()}
  ui=await shareUi({...fileShare,toBlob:'hold',provider:pickemProvider()});
  try{
    await ui.open();ui.dialog().close();ui.doc.pendingBlob();await flush();
    assert.equal(ui.image().src,undefined);assert.equal(ui.doc.created.length,0,'no URL is made for a closed preview');
  }finally{ui.doc.restore()}
});
await check('the card is one snapshot: a refresh after the preview opens does not change what is shared or copied',async()=>{
  let snapshot=pickem();
  const ui=await shareUi({...fileShare,clipboard:()=>{},provider:pickemProvider(()=>snapshot),href:'https://example.test/nfl-pool/?view=standings&season=2026&week=2'});
  try{
    await ui.open();
    snapshot=pickem({week:6,entries:pickem().entries.map(e=>({...e,w:e.w+1,left:e.left-1})),games:{total:16,final:13,void:0,live:1,remaining:3}});
    await ui.click('Copy summary');
    assert.match(ui.doc.copies[0],/2026 Week 5 · Pick'em Standings[\s\S]*1\. D\.C\. 10–2/);assert.match(ui.doc.copies[0],/&week=5$/,'the snapshot week, not the page URL week');
    await ui.open();await ui.click('Copy link');
    assert.match(ui.doc.copies[1],/&week=6$/,'reopening Share takes a new snapshot');
  }finally{ui.doc.restore()}
});

await check('the Home share menu: Share combined dashboard card previews both contests taken at once, shares the PNG, and its Copy link and Copy dashboard link copy the Home link with both weeks',async()=>{
  const ui=await shareUi({...fileShare,clipboard:()=>{},dashboard:true,provider:pickemProvider()});
  try{
    assert.deepEqual([ui.doc.dashboardButton.hidden,ui.doc.linkButton.hidden,...ui.doc.buttons.map(b=>b.hidden)],[false,false,false,false],'every menu button is shown once share-ui.js runs');
    await ui.open('dashboard');
    assert.equal(ui.dialog().open,true);assert.equal(ui.title().textContent,'Share combined dashboard card');
    assert.equal(ui.image().hidden,false);assert.match(ui.image().alt,/^Weekly Dashboard card, 2026: Pick'em Week 5 IN PROGRESS, D\.C\. 10–2 first of the tracked group; Survivor Week 5 IN PROGRESS, 42 of 120 entries remaining\. Snapshot [A-Z][a-z]{2} \d{1,2}, 20\d\d, \d{1,2}:\d{2} [AP]M \S+\.$/);
    ui.byText('Share graphic').fire('click');await flush();
    const [{files:[file],title,text}]=ui.doc.shares;
    assert.deepEqual([file.name,file.type],['nfl-pool-center-dashboard-2026-week-5.png','image/png']);
    assert.equal(title,'NFL Pool Center · 2026 Week 5 Weekly Dashboard');assert.match(text,/^2026 Weekly Dashboard · Pick'em Week 5 IN PROGRESS · Survivor Week 5 IN PROGRESS · snapshot [A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2} [AP]M [A-Z0-9+:-]{2,8}\nhttps:\/\/example\.test\/nfl-pool\/\?view=home&season=2026&week=5&sw=5$/,'the text sent with the picture says in progress and when the snapshot was taken, with its time zone');
    await ui.click('Copy link');assert.deepEqual(ui.doc.copies,['https://example.test/nfl-pool/?view=home&season=2026&week=5&sw=5']);
    await ui.click('Copy summary');assert.match(ui.doc.copies[1],/^NFL Pool Center · 2026 Weekly Dashboard\nPick'em Week 5 · IN PROGRESS — [\s\S]*\nSurvivor Week 5 · IN PROGRESS — /);assert.doesNotMatch(ui.doc.copies[1],/\blive\b/i,'no LIVE of any case in the copied summary');assert.match(ui.doc.copies[1],/\nSnapshot [A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2} [AP]M [A-Z0-9+:-]{2,8}/,'and the summary carries the snapshot’s date, time and zone');
    ui.dialog().close();
    await ui.copyLink();
    assert.equal(ui.doc.copies[2],'https://example.test/nfl-pool/?view=home&season=2026&week=5&sw=5');assert.deepEqual([ui.doc.linkStatus.textContent,ui.doc.linkStatus.className],['Dashboard link copied.','share-status']);
    assert.equal(ui.dialog().open,false,'Copy dashboard link opens no preview');
  }finally{ui.doc.restore()}
});
await check('a contest that is not ready refuses the combined card with its reason while the other contest’s own card still works; Copy dashboard link then carries only the verified week',async()=>{
  const ui=await shareUi({...fileShare,clipboard:()=>{},dashboard:true,provider:contest=>contest==='pickem'?fresh(pickem()):{ready:false,reason:'Survivor results are still loading.'}});
  try{
    await ui.open('dashboard');
    assert.equal(ui.message().textContent,"Survivor results are still loading. The combined card needs both contests; Pick'em standings can be shared on their own meanwhile.");
    assert.equal(ui.actions().hidden,true);assert.equal(ui.doc.created.length,0,'no PNG is made');
    ui.dialog().close();
    await ui.open('pickem');assert.equal(ui.image().hidden,false);assert.equal(ui.title().textContent,"Share Pick'em standings");
    ui.dialog().close();
    await ui.copyLink();assert.equal(ui.doc.copies.at(-1),'https://example.test/nfl-pool/?view=home&season=2026&week=5');
  }finally{ui.doc.restore()}
  const none=await shareUi({...fileShare,clipboard:()=>{},dashboard:true,provider:()=>({ready:false,reason:'Scores for this week are still loading.'})});
  try{await none.copyLink();assert.equal(none.doc.copies.at(-1),'https://example.test/nfl-pool/?view=home')}finally{none.doc.restore()}
  const survivorOnly=await shareUi({...fileShare,clipboard:()=>{},dashboard:true,provider:contest=>contest==='survivor'?fresh(survivor()):{ready:false,reason:"Pick'em standings have not loaded yet."}});
  try{await survivorOnly.copyLink();assert.equal(survivorOnly.doc.copies.at(-1),'https://example.test/nfl-pool/?view=home&season=2026&sw=5')}finally{survivorOnly.doc.restore()}
});
await check('the combined card is one snapshot: both weeks changing while the preview is open changes nothing until Share is reopened',async()=>{
  let pk=pickem(),sv=survivor();
  const ui=await shareUi({...fileShare,clipboard:()=>{},dashboard:true,provider:contest=>fresh(contest==='pickem'?pk:sv)});
  try{
    await ui.open('dashboard');
    pk=pickem({week:6,revision:1});sv=survivor({week:6,revision:1});
    await ui.click('Copy summary');
    assert.match(ui.doc.copies[0],/Pick'em Week 5 · IN PROGRESS[\s\S]*Survivor Week 5 · IN PROGRESS[\s\S]*Pick'em revision 2 · Survivor revision 7/);assert.match(ui.doc.copies[0],/&week=5&sw=5$/);
    await ui.open('dashboard');await ui.click('Copy link');assert.match(ui.doc.copies[1],/&week=6&sw=6$/,'reopening Share takes a new snapshot of both');
  }finally{ui.doc.restore()}
});
await check('Copy dashboard link falls back to the copy command in the page, and shows the link when neither works',async()=>{
  let ui=await shareUi({dashboard:true,execCommand:doc=>doc.selected?.startsWith('https://'),provider:pickemProvider()});
  try{await ui.copyLink();assert.equal(ui.doc.linkStatus.textContent,'Dashboard link copied.');assert.deepEqual(ui.doc.commands,['copy'])}finally{ui.doc.restore()}
  ui=await shareUi({dashboard:true,provider:pickemProvider()});
  try{
    await ui.copyLink();
    assert.equal(ui.doc.linkStatus.textContent,'Couldn’t copy automatically. Press and hold to copy the link:\nhttps://example.test/nfl-pool/?view=home&season=2026&week=5&sw=5');
    assert.equal(ui.doc.linkStatus.className,'share-status error');
  }finally{ui.doc.restore()}
});
await check('a page without the Home share menu (cached before the dashboard) binds the two contest buttons exactly as before',async()=>{
  const ui=await shareUi({...fileShare,provider:pickemProvider()});
  try{assert.deepEqual(ui.doc.buttons.map(b=>b.hidden),[false,false]);await ui.open('survivor');assert.equal(ui.title().textContent,'Share Survivor results')}finally{ui.doc.restore()}
});


const makeSwing=(index=2)=>({index,status:'SCHEDULED',live:false,awayScore:null,homeScore:null,
  away:{team:'DEN',pickers:[{name:'D.C.',out:false},{name:'JC',out:false}],field:{pct:35,total:87},impact:'helps D.C. and JC'},
  home:{team:'KC',pickers:[{name:'DJS',out:false},{name:'Thaddeus',out:true}],field:{pct:65,total:87},impact:'helps DJS and Thaddeus'},
  tieImpact:'0 pts to all'});
const swings=(games=[makeSwing()])=>({...pickem(),contest:'swings',swingGames:games});
const swingOpts={now:NOW,href:HREF,timeZone:TZ};
await check('Swing Games card includes all matchups, each side’s tracked picks and field ownership, and a Games deep link',()=>{
  const games=[makeSwing(2),{...makeSwing(3),status:'LIVE',live:true,awayScore:13,homeScore:21}];
  const card=buildSwingCard(swings(games),swingOpts);
  assert.equal(card.ok,true,card.reason);
  assert.equal(card.games.length,2);
  assert.equal(card.fileName,'nfl-pool-center-swing-games-2026-week-5.png');
  assert.equal(card.link,'https://r88510179-collab.github.io/nfl-pool/?view=games&season=2026&week=5');
  assert.match(card.summary,/D\.C\., JC/);
  assert.match(card.summary,/35% of 87 field entries/);
  assert.match(card.summary,/Tie: 0 pts to all/);
  assert.match(card.summary,/13–21/);
  const drawing=recorder();
  const layout=drawSwingCard(drawing.ctx,card);
  assert.equal(layout.rows,2);
  assert(drawing.calls.some(v=>v.text.includes('SWING GAMES')));
  assert(drawing.calls.some(v=>v.text.includes('DEN @ KC')));
  assert(drawing.calls.some(v=>v.text.includes('35% OF 87 FIELD ENTRIES')));
  assert(drawing.calls.some(v=>v.text.includes('TIE:')));
});
await check('Swing Games refuses missing, stale or inconsistent source snapshots rather than inventing game data',()=>{
  assert.equal(buildSwingCard(null,swingOpts).ok,false);
  assert.match(buildSwingCard({ready:false,reason:'Scores loading'},swingOpts).reason,/Scores loading/);
  assert.equal(buildSwingCard(pickem(),swingOpts).ok,false);
  assert.equal(buildSwingCard(swings([makeSwing(2),makeSwing(2)]),swingOpts).ok,false);
  assert.equal(buildSwingCard(swings([{...makeSwing(),awayScore:17}]),swingOpts).ok,false);
  assert.equal(buildSwingCard(swings([{...makeSwing(),home:{...makeSwing().home,pickers:[{name:'Outside field',out:false}]}}]),swingOpts).ok,false);
  assert.equal(buildSwingCard(swings([{...makeSwing(),away:{...makeSwing().away,field:{pct:101,total:87}}}]),swingOpts).ok,false);
  assert.equal(buildSwingCard(swings([makeSwing(2),makeSwing(3),makeSwing(4),makeSwing(5),makeSwing(6)]),swingOpts).ok,false);
  assert.equal(buildSwingCard(swings([]),swingOpts).ok,true,'no swings left is a shareable, truthful result');
});
await check('Swing Games sharing uses the same preview, image share, downloadable PNG, copy summary and snapshot boundary',async()=>{
  let snapshot=swings([makeSwing()]);
  const provider=contest=>contest==='swings'?{...snapshot,feed:{...snapshot.feed,fetchedAt:iso(Date.now()-2000)}}:fresh(pickem());
  const ui=await shareUi({...fileShare,clipboard:()=>{},swings:true,provider});
  try{
    assert.deepEqual(ui.doc.buttons.map(x=>x.hidden),[false,false,false]);
    await ui.open('swings');
    assert.equal(ui.title().textContent,'Share Swing Games');
    assert.equal(ui.image().hidden,false);
    await ui.click('Copy link');
    assert.match(ui.doc.copies[0],/view=games&season=2026&week=5$/);
    snapshot=swings([]);
    await ui.click('Copy summary');
    assert.match(ui.doc.copies[1],/1 remaining/,'an open card is a frozen snapshot');
    ui.byText('Share graphic').fire('click');await flush();
    assert.equal(ui.doc.shares[0].files[0].name,'nfl-pool-center-swing-games-2026-week-5.png');
    await ui.open('swings');
    await ui.click('Copy summary');
    assert.match(ui.doc.copies.at(-1),/No Swing Games remain/,'reopening captures the new state');
  }finally{ui.doc.restore()}
});

// ---- The Share Studio (share-ui.js): the same dialog, with the card, its format and its look chosen in it.
const studio=(ui,attribute)=>{const out=[];(function walk(n){if(n.tagName==='BUTTON'&&n.getAttribute(attribute)!==null)out.push(n);for(const c of n.children)walk(c)})(ui.dialog());return out};
const pressed=(ui,attribute)=>studio(ui,attribute).filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.getAttribute(attribute));
// The canvases share-ui.js makes, so the size each PNG is drawn at can be read.
const watchCanvases=()=>{const made=[],create=globalThis.document.createElement;globalThis.document.createElement=tag=>{const node=create(tag);if(tag==='canvas')made.push(node);return node};return made};
await check('the Studio’s card switcher: all five cards, the open one pressed; another card is a new snapshot in the same dialog, and closing still returns focus to the button that opened it',async()=>{
  const ui=await shareUi({...fileShare,clipboard:()=>{},provider:pickemProvider()});
  try{
    await ui.open('pickem');
    assert.deepEqual(studio(ui,'data-studio-kind').map(b=>[b.getAttribute('data-studio-kind'),b.textContent,b.getAttribute('type')]),[['pickem','Standings','button'],['results','Results','button'],['swings','Swings','button'],['survivor','Survivor','button'],['dashboard','Combined','button']]);
    assert.deepEqual(pressed(ui,'data-studio-kind'),['pickem']);
    const dialog=ui.dialog(),first=ui.image().src;
    ui.byText('Survivor').fire('click');await flush();
    assert.equal(ui.dialog(),dialog,'the same dialog');assert.equal(dialog.open,true);assert.equal(ui.title().textContent,'Share Survivor results');
    assert.match(ui.image().alt,/^Survivor Pool card, 2026 Week 5: /);assert.deepEqual(pressed(ui,'data-studio-kind'),['survivor']);assert(ui.doc.revoked.includes(first),'the previous card’s PNG is released');
    await ui.click('Copy link');assert.match(ui.doc.copies[0],/\?view=survivor&season=2026&sw=5$/,'the actions act on the card on screen');
    // A card that cannot be made truthfully says why, offers nothing, and another card still works.
    ui.byText('Results').fire('click');await flush();
    assert.equal(ui.title().textContent,'Share weekly results');assert.equal(ui.message().textContent,'Weekly results can be shared once every game is final and verified. This week is IN PROGRESS; the Pick’em standings can be shared meanwhile.');
    assert.equal(ui.actions().hidden,true);assert.equal(ui.image().hidden,true);assert.deepEqual(pressed(ui,'data-studio-kind'),['results']);
    ui.byText('Standings').fire('click');await flush();
    assert.equal(ui.actions().hidden,false);assert.equal(ui.image().hidden,false);assert.equal(ui.title().textContent,"Share Pick'em standings");
    dialog.close();assert.equal(ui.doc.focused,ui.doc.buttons[0],'focus returns to the button that opened the Studio, whichever card was last on screen');
  }finally{ui.doc.restore()}
});
await check('a finished week’s results are a card of their own: the Results PNG, its file name, title and summary',async()=>{
  const ui=await shareUi({...fileShare,clipboard:()=>{},provider:contest=>fresh(contest==='pickem'?{...allFinal(),tiebreak:{final:true,void:false}}:survivor())});
  try{
    await ui.open('pickem');ui.byText('Results').fire('click');await flush();
    assert.equal(ui.image().hidden,false);assert.match(ui.image().alt,/^Weekly Results card, 2026 Week 5: D\.C\. wins the group at 12–4\. /);
    ui.byText('Share graphic').fire('click');await flush();
    const [{files:[file],title,text}]=ui.doc.shares;
    assert.deepEqual([file.name,file.type,title],['nfl-pool-center-results-2026-week-5.png','image/png','NFL Pool Center · 2026 Week 5 Weekly Results']);assert.match(text,/^2026 Week 5 results · D\.C\. wins the group at 12–4 · snapshot [A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2} [AP]M [A-Z0-9+:-]{2,8}\n/);
    await ui.click('Copy summary');assert.match(ui.doc.copies[0],/^NFL Pool Center · 2026 Week 5 · Weekly Results\nFINAL — All 16 games final\nD\.C\. wins the group at 12–4/);
  }finally{ui.doc.restore()}
});
await check('format and look: Post, Story or Square on Paper or at Night; a change redraws the same snapshot at the new size, renames the file and is remembered in this browser',async()=>{
  const store=new Map();globalThis.localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v))};
  let snapshot=pickem();
  const ui=await shareUi({...fileShare,clipboard:()=>{},provider:pickemProvider(()=>snapshot)});
  try{
    const canvases=watchCanvases();
    await ui.open('pickem');
    assert.deepEqual(studio(ui,'data-studio-format').map(b=>[b.getAttribute('data-studio-format'),b.textContent,b.getAttribute('aria-label')]),[['post','Post','Post, 4 by 5'],['story','Story','Story, 9 by 16'],['square','Square','Square, 1 by 1']]);
    assert.deepEqual(studio(ui,'data-studio-look').map(b=>[b.getAttribute('data-studio-look'),b.textContent]),[['paper','Paper'],['night','Night']]);
    assert.deepEqual([pressed(ui,'data-studio-format'),pressed(ui,'data-studio-look')],[['post'],['paper']],'a new visitor starts with a Post on Paper');
    assert.deepEqual(canvases.map(c=>[c.width,c.height]),[[1080,1350]]);assert.equal(store.size,0,'nothing is stored until a choice is made');
    const first=ui.image().src;
    snapshot=pickem({week:6});
    ui.byText('Story').fire('click');
    assert.equal(ui.image().hidden,true,'the old picture goes at once');assert.equal(ui.byText('Share graphic').disabled,true);
    await flush();
    assert.deepEqual(canvases.map(c=>[c.width,c.height]),[[1080,1350],[1080,1920]]);assert.deepEqual(pressed(ui,'data-studio-format'),['story']);
    assert.equal(ui.image().hidden,false);assert.notEqual(ui.image().src,first);assert(ui.doc.revoked.includes(first),'the Post PNG is released');
    assert.match(ui.image().alt,/2026 Week 5/,'the same snapshot: the page moved on, the card did not');
    assert.deepEqual(JSON.parse(store.get('poolcenter.share.studio')),{format:'story',look:'paper'});
    ui.byText('Share graphic').fire('click');await flush();
    assert.equal(ui.doc.shares[0].files[0].name,'nfl-pool-center-pickem-2026-week-5-story.png');assert.equal(await ui.doc.shares[0].files[0].text(),await ui.doc.created.at(-1).blob.text(),'the shared file is the Story on screen');
    await ui.click('Download PNG');assert.deepEqual(ui.doc.downloads.at(-1),{href:ui.image().src,download:'nfl-pool-center-pickem-2026-week-5-story.png'});
    ui.byText('Night').fire('click');await flush();
    assert.deepEqual([pressed(ui,'data-studio-format'),pressed(ui,'data-studio-look')],[['story'],['night']]);assert.deepEqual(canvases.at(-1).height,1920);
    assert.deepEqual(JSON.parse(store.get('poolcenter.share.studio')),{format:'story',look:'night'});
    const made=ui.doc.created.length;ui.byText('Night').fire('click');await flush();assert.equal(ui.doc.created.length,made,'choosing what is already chosen redraws nothing');
    ui.byText('Square').fire('click');await flush();
    assert.deepEqual([canvases.at(-1).width,canvases.at(-1).height],[1080,1080]);await ui.click('Download PNG');assert.equal(ui.doc.downloads.at(-1).download,'nfl-pool-center-pickem-2026-week-5-square.png');
    ui.byText('Post').fire('click');await flush();await ui.click('Download PNG');assert.equal(ui.doc.downloads.at(-1).download,'nfl-pool-center-pickem-2026-week-5.png','a Post keeps the card’s own file name');
    // Closing while a redraw is on its way shows nothing afterwards.
    ui.byText('Story').fire('click');ui.dialog().close();await flush();
    assert.equal(ui.image().src,undefined);
  }finally{ui.doc.restore();delete globalThis.localStorage}
});
await check('the format and look last chosen open the next card; a stored value that is not offered is ignored; a refused card redraws nothing',async()=>{
  globalThis.localStorage={getItem:()=>JSON.stringify({format:'square',look:'night'}),setItem(){}};
  let ui=await shareUi({...fileShare,provider:pickemProvider()});
  try{
    const canvases=watchCanvases();await ui.open('survivor');
    assert.deepEqual([pressed(ui,'data-studio-format'),pressed(ui,'data-studio-look')],[['square'],['night']]);assert.deepEqual([canvases[0].width,canvases[0].height],[1080,1080]);
    ui.byText('Share graphic').fire('click');await flush();assert.equal(ui.doc.shares[0].files[0].name,'nfl-pool-center-survivor-2026-week-5-square.png');
  }finally{ui.doc.restore()}
  for(const stored of ['{not json',JSON.stringify({format:'poster',look:'neon'}),JSON.stringify([1,2]),'null']){
    globalThis.localStorage={getItem:()=>stored,setItem(){throw new Error('quota')}};
    ui=await shareUi({...fileShare,provider:pickemProvider()});
    try{
      await ui.open();assert.deepEqual([pressed(ui,'data-studio-format'),pressed(ui,'data-studio-look')],[['post'],['paper']],stored);
      ui.byText('Story').fire('click');await flush();assert.deepEqual(pressed(ui,'data-studio-format'),['story'],'storage that refuses does not stop the Studio');assert.equal(ui.image().hidden,false);
    }finally{ui.doc.restore()}
  }
  delete globalThis.localStorage;
  ui=await shareUi({...fileShare,provider:()=>({ready:false,reason:'Scores for this week are still loading.'})});
  try{
    await ui.open();ui.byText('Square').fire('click');await flush();
    assert.equal(ui.doc.created.length,0,'no PNG is made for a card that was not made');assert.equal(ui.actions().hidden,true);assert.match(ui.message().textContent,/still loading/);
    assert.deepEqual(pressed(ui,'data-studio-format'),['square'],'the choice is kept for the next card');
  }finally{ui.doc.restore()}
});
await check('a PNG that cannot be drawn in a new format is reported like any other; the link and the summary still copy',async()=>{
  const ui=await shareUi({...fileShare,clipboard:()=>{},provider:pickemProvider()});
  try{
    await ui.open();
    const create=globalThis.document.createElement;globalThis.document.createElement=tag=>{const node=create(tag);if(tag==='canvas')node.getContext=()=>null;return node};
    ui.byText('Story').fire('click');await flush();
    assert.match(ui.message().textContent,/^The image could not be created on this device \(this browser has no canvas drawing\)\./);assert.equal(ui.byText('Share graphic').hidden,true);assert.equal(ui.byText('Download PNG').hidden,true);
    await ui.click('Copy link');assert.equal(ui.status().textContent,'Link copied.');
  }finally{ui.doc.restore()}
});

assert.equal(failures.length,0,`share-card regressions failed (${failures.length}):\n  ${failures.join('\n  ')}`);
console.log('share-card snapshot checks, truthful status (FINAL, LIVE, DELAYED, stale, unavailable, on hold, under review), privacy, deep links, summaries, layout and text fitting, the combined dashboard card and the Home share menu, native file sharing, cancel, download and copy fallbacks, PNG failure, and the Share Studio’s card, format and look choices regressions passed');
