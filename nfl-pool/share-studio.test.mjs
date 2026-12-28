// Share Studio regressions. results-card.js: the Weekly Results card is the Pick'em standings card's own checks plus one
// rule (a result is shared only when the week is FINAL with nothing qualifying it). share-render.js: every card kind drawn in
// every format and look on a recording Canvas 2D stand-in: each string inside the card and inside the column it was given,
// no two strings over each other, only the look's own inks, the furniture every card carries, and the worst cases (long
// names, long statuses, the most rows, more Swing Games than a card lists). The cards' own models, statuses and privacy are
// checked in share-card.test.mjs; the Studio's page part on a fake DOM is checked there too. The looks' inks are the page's
// own (app-shell.test.mjs compares each with the token the page resolves); here the accent is checked by luminance, and
// what it marks (the leader, a game being played) is checked to be said by place, shape and words as well.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildCard,MAX_ROWS} from './share-card.js';
import {buildSwingCard} from './swing-card.js';
import {buildResultsCard} from './results-card.js';
import {drawStudioCard,FORMATS,LOOKS,FONT_FACES,CARD_KINDS,SWING_ROWS,MARGIN,MIN_TYPE,isFormat,isLook,altFor,asShared,snapshotWords,apartFromPlaying,weekStatus,notStarted} from './share-render.js';

const failures=[];
const check=async(name,fn)=>{try{await fn()}catch(error){failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
const NOW=Date.parse('2026-10-11T19:42:10Z'),TZ='America/New_York',HREF='https://r88510179-collab.github.io/nfl-pool/index.html?view=standings&week=2#top',OPTS={now:NOW,href:HREF,timeZone:TZ};
const iso=ms=>new Date(ms).toISOString();
const entry=(name,w,l,left,groupRank,field,o={})=>({name,w,l,left,groupRank,leader:groupRank===1,noPicks:false,tiebreakDelta:null,field,...o});
const rank=(r,tieCount,topPercent,behind)=>({rank:r,tieCount,label:`${tieCount>1?'T-':'#'}${r}`,topPercent,behind});
const pickem=(o={})=>({ready:true,contest:'pickem',season:2026,week:5,revision:2,games:{total:16,final:12,void:0,live:2,remaining:4},fieldSize:87,tiebreak:{final:false,void:false},
  entries:[entry('D.C.',10,2,4,1,rank(3,1,4,1)),entry('JC',9,3,4,2,rank(8,5,10,2)),entry('DJS',9,3,4,2,rank(8,5,10,2)),entry('Thaddeus',7,5,4,4,rank(41,9,48,4))],
  feed:{fetchedAt:iso(NOW-8000),failed:false,incomplete:false,warnings:0,review:false},hold:false,rulingsStale:false,publishedStale:false,...o});
const allFinal=(o={})=>pickem({games:{total:16,final:16,void:0,live:0,remaining:0},tiebreak:{final:true,void:false},entries:pickem().entries.map((e,i)=>({...e,w:e.w+2,l:e.l+2,left:0,tiebreakDelta:[3,7,5,11][i]})),...o});
const tracked=(name,status,team,reason,underReview=false)=>({name,status,team,reason,underReview});
const survivor=(o={})=>({ready:true,contest:'survivor',season:2026,week:5,revision:7,fieldSize:120,counts:{active:42,pending:8,out:78,outThisWeek:12,submitted:50,legalPicks:50,awaitingRuling:0,onHold:0},
  tracked:[tracked('D.C.','ALIVE','KC','Alive through Week 5'),tracked('DJS','OUT','BUF','BUF lost in Week 3'),tracked('Thaddeus','PENDING','SF','Week 5 game pending')],
  feed:{at:NOW-6000,failed:false},hold:false,flags:[],rulingsStale:false,publishedStale:false,...o});
const swing=(index,away,home,awayPct=35,o={})=>({index,status:'Sun 4:25 PM EDT',live:false,awayScore:null,homeScore:null,
  away:{team:away,pickers:[{name:'D.C.',out:false},{name:'JC',out:false}],field:awayPct===null?null:{pct:awayPct,total:87},impact:'helps D.C. and JC'},
  home:{team:home,pickers:[{name:'DJS',out:false},{name:'Thaddeus',out:true}],field:awayPct===null?null:{pct:100-awayPct,total:87},impact:'helps DJS'},tieImpact:'0 pts to all',...o});
// A week with n Swing Games still open: the four tracked entries level through the finals, so the records always add up.
const swings=(games)=>{const final=16-games.length,w=Math.ceil(final/2);return{...pickem({games:{total:16,final,void:0,live:0,remaining:games.length},entries:['D.C.','JC','DJS','Thaddeus'].map(name=>entry(name,w,final-w,games.length,1,rank(8,9,10,2)))}),contest:'swings',swingGames:games}};
const TEAMS=['DEN','KC','BUF','MIA','SEA','SF','LAC','LV','TB','CAR','NYJ','NE','DAL','PHI','GB','CHI','DET','MIN','ATL','NO'];
const manySwings=n=>Array.from({length:n},(_,i)=>swing(16-n+i,TEAMS[i*2],TEAMS[i*2+1],20+i*7));
const cards={
  pickem:()=>buildCard('pickem',pickem(),OPTS),
  results:()=>buildResultsCard(allFinal(),OPTS),
  survivor:()=>buildCard('survivor',survivor(),OPTS),
  swings:()=>buildSwingCard(swings(manySwings(4)),OPTS),
  dashboard:()=>buildCard('dashboard',{pickem:pickem(),survivor:survivor()},OPTS)
};

// A Canvas 2D stand-in: text is measured from the size in ctx.font, and every fillText and fillRect is recorded.
function recorder(){
  let font='10px sans-serif';const texts=[],rects=[],fills=new Set();
  const ctx={fillStyle:'#000',textAlign:'start',textBaseline:'alphabetic',
    get font(){return font},set font(v){font=v},
    measureText(text){const size=Number(/(\d+(?:\.\d+)?)px/.exec(font)[1]);return{width:[...String(text)].length*size*0.5}},
    fillText(text,x,y){fills.add(this.fillStyle);texts.push({text:String(text),x,y,font,fill:this.fillStyle})},
    fillRect(x,y,w,h){fills.add(this.fillStyle);rects.push({x,y,w,h,fill:this.fillStyle})},
    save(){},restore(){}};
  return{ctx,texts,rects,fills};
}
const draw=(card,options)=>{const r=recorder();return{...r,layout:drawStudioCard(r.ctx,card,options)}};
// A string's box: a line set in capitals has no descenders to speak of.
const box=t=>{const caps=t.text===t.text.toUpperCase();return{left:t.x,right:t.x+t.width,top:t.y-t.size*0.74,bottom:t.y+t.size*(caps?0.04:0.2)}};
const overlap=(a,b)=>a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1;
function assertSound(layout,name){
  const {width,height}=layout;
  for(const t of layout.texts){
    assert(t.text.length>0,`${name}: nothing is drawn empty`);
    assert(t.x>=MARGIN-0.5&&t.x+t.width<=width-MARGIN+0.5,`${name}: ${t.role} "${t.text}" stays between the margins (${t.x.toFixed(1)}..${(t.x+t.width).toFixed(1)})`);
    assert(t.y-t.size*0.74>=0&&t.y+t.size*0.2<=height,`${name}: ${t.role} "${t.text}" lies inside the card`);
    if(t.limit!==null)assert(t.width<=t.limit+0.5,`${name}: ${t.role} "${t.text}" is ${t.width.toFixed(1)} wide for a ${t.limit.toFixed(1)} column`);
    assert(t.size>=MIN_TYPE,`${name}: ${t.role} "${t.text}" is set at ${t.size}px, under the ${MIN_TYPE}px floor`);
  }
  const boxes=layout.texts.map(t=>({t,b:box(t)}));
  for(let i=0;i<boxes.length;i++)for(let k=i+1;k<boxes.length;k++)
    assert(!overlap(boxes[i].b,boxes[k].b),`${name}: ${boxes[i].t.role} "${boxes[i].t.text}" and ${boxes[k].t.role} "${boxes[k].t.text}" are drawn over each other`);
}
const roles=(layout,role)=>layout.texts.filter(t=>t.role===role).map(t=>t.text);
const F0=FORMATS.post;
// WCAG relative luminance and contrast: what tells two inks apart when their hue does not.
const lum=hex=>{const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(c=>c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4);return 0.2126*r+0.7152*g+0.0722*b};
const contrast=(a,b)=>{const [hi,lo]=[lum(a),lum(b)].sort((x,y)=>y-x);return(hi+0.05)/(lo+0.05)};

// ---- The Weekly Results card.
await check('weekly results are the standings card’s own checks plus one rule: FINAL, with nothing qualifying it',()=>{
  const live=buildResultsCard(pickem(),OPTS);
  assert.deepEqual(live,{ok:false,reason:'Weekly results can be shared once every game is final and verified. This week is IN PROGRESS; the Pick’em standings can be shared meanwhile.'});
  assert.match(buildResultsCard(allFinal({feed:{...pickem().feed,fetchedAt:iso(NOW-90000)}}),OPTS).reason,/This week is DELAYED;/);
  assert.match(buildResultsCard(allFinal({publishedStale:true,rulingsStale:true}),OPTS).reason,/This week is PUBLISHED DATA STALE · RULINGS STALE;/);
  assert.match(buildResultsCard(allFinal({hold:true}),OPTS).reason,/This week is ON HOLD;/);
  assert.match(buildResultsCard(allFinal({feed:{...pickem().feed,failed:true}}),OPTS).reason,/This week is FEED UNAVAILABLE;/);
  assert.match(buildResultsCard(allFinal({feed:{...pickem().feed,review:true}}),OPTS).reason,/This week is UNDER REVIEW;/);
  // What the standings card refuses is refused the same way, with its reason.
  assert.equal(buildResultsCard(null,OPTS).reason,'Sharing needs the latest Pool Center. Reload the page and try again.');
  assert.equal(buildResultsCard({ready:false,reason:'Scores for this week are still loading.'},OPTS).reason,'Scores for this week are still loading.');
  assert.equal(buildResultsCard(survivor(),OPTS).reason,'The page answered for a different contest. Reload the page and try again.');
  assert.match(buildResultsCard(allFinal({revision:0}),OPTS).reason,/publication record/);
  assert.match(buildResultsCard(allFinal({entries:allFinal().entries.map((e,i)=>i?e:{...e,w:99})}),OPTS).reason,/does not match this week's games/);
});
await check('a finished week’s card: who finished first in the tracked group, every entry’s record and full-pool rank, the tiebreak, the week’s link',()=>{
  const card=buildResultsCard(allFinal(),OPTS);
  assert.equal(card.ok,true,card.reason);
  assert.deepEqual([card.contest,card.title,card.season,card.week,card.revision,card.status.label,card.headline,card.verdict,card.record,card.overall,card.level],
    ['results','Weekly Results',2026,5,2,'FINAL','D.C.','D.C. wins the group at 12–4','12–4','#3 of 87 in the full pool',false]);
  assert.deepEqual(card.winners,['D.C.']);assert.deepEqual(card.rows.map(r=>[r.place,r.name,r.record,r.overall]),[['1ST','D.C.','12–4','#3'],['T-2','JC','11–5','T-8'],['T-2','DJS','11–5','T-8'],['4','Thaddeus','9–7','T-41']]);
  assert.equal(card.fileName,'nfl-pool-center-results-2026-week-5.png');
  assert.equal(card.link,'https://r88510179-collab.github.io/nfl-pool/?view=standings&season=2026&week=5');
  assert.equal(card.shareTitle,'NFL Pool Center · 2026 Week 5 Weekly Results');assert.equal(card.shareText,`2026 Week 5 results · D.C. wins the group at 12–4\n${card.link}`);
  assert.equal(card.alt,'Weekly Results card, 2026 Week 5: D.C. wins the group at 12–4. D.C. 12–4, JC 11–5, DJS 11–5, Thaddeus 9–7.');
  assert.deepEqual(card.summary.split('\n'),['NFL Pool Center · 2026 Week 5 · Weekly Results','FINAL — All 16 games final','D.C. wins the group at 12–4 · #3 of 87 in the full pool',
    '1. D.C. 12–4 · #3 of 87 overall · Tiebreak Δ 3','2. JC 11–5 · T-8 of 87 overall · Tiebreak Δ 7','2. DJS 11–5 · T-8 of 87 overall · Tiebreak Δ 5','4. Thaddeus 9–7 · T-41 of 87 overall · Tiebreak Δ 11',
    'Pool size: 87 entries',`Snapshot ${card.snapshot} · revision 2`,card.link]);
  assert.match(card.verdict,/the group/,'the card names the tracked group’s finish, never the organizer’s contest');
});
await check('shared leads and a level group are said as they are; a week without a published field invents no rank',()=>{
  const two=buildResultsCard(allFinal({entries:[entry('D.C.',12,4,0,1,rank(3,2,4,1),{tiebreakDelta:3}),entry('JC',12,4,0,1,rank(3,2,4,1),{tiebreakDelta:3}),entry('DJS',11,5,0,3,rank(8,5,10,2),{tiebreakDelta:5}),entry('Thaddeus',9,7,0,4,rank(41,9,48,4),{tiebreakDelta:11})]}),OPTS);
  assert.deepEqual([two.headline,two.verdict,two.level],['D.C. / JC','D.C. and JC share the group lead at 12–4',false]);
  assert.equal(two.summary.split('\n')[2],'D.C. and JC share the group lead at 12–4','a shared lead claims no single full-pool rank');
  const three=buildResultsCard(allFinal({entries:['D.C.','JC','DJS'].map(n=>entry(n,12,4,0,1,rank(3,3,4,1),{tiebreakDelta:3})).concat(entry('Thaddeus',9,7,0,4,rank(41,9,48,4),{tiebreakDelta:11}))}),OPTS);
  assert.equal(three.verdict,'D.C., JC and DJS share the group lead at 12–4');
  const level=buildResultsCard(allFinal({entries:['D.C.','JC','DJS','Thaddeus'].map(n=>entry(n,12,4,0,1,rank(3,4,4,1),{tiebreakDelta:3}))}),OPTS);
  assert.deepEqual([level.headline,level.verdict,level.level],['All level','All 4 tracked entries finished 12–4',true]);
  const bare=buildResultsCard(allFinal({fieldSize:null,entries:allFinal().entries.map(e=>({...e,field:null}))}),OPTS);
  assert.equal(bare.ok,true,bare.reason);assert.equal(bare.overall,null);assert.equal(bare.summary.split('\n')[2],'D.C. wins the group at 12–4');assert.match(bare.summary,/Full-field ranks are not published for this week\./);
});

// ---- The renderer.
await check('three formats, two looks, five kinds; the faces are the page’s own',()=>{
  assert.deepEqual(Object.values(FORMATS).map(f=>[f.id,f.label,f.ratio,f.width,f.height]),[['post','Post','4:5',1080,1350],['story','Story','9:16',1080,1920],['square','Square','1:1',1080,1080]]);
  assert.deepEqual(Object.values(LOOKS).map(l=>[l.id,l.label,l.bg,l.ink]),[['paper','Paper','#F3EFE6','#17140F'],['night','Night','#13110E','#F4EFE5']]);
  assert.deepEqual(CARD_KINDS,['pickem','results','survivor','swings','dashboard']);assert.deepEqual(SWING_ROWS,{post:5,story:8,square:3});
  assert.deepEqual(FONT_FACES,['400 96px "League Gothic"','500 32px "Public Sans"','700 32px "Public Sans"','italic 400 32px "Gelasio"']);
  for(const f of Object.values(FORMATS))assert.equal(Math.abs(f.width/f.height-f.ratio.split(':')[0]/f.ratio.split(':')[1])<0.001,true,f.id);
  assert(Object.isFrozen(FORMATS)&&Object.isFrozen(LOOKS)&&Object.isFrozen(FORMATS.post)&&Object.isFrozen(LOOKS.paper));
});
await check('every card, in every format and look: each string inside the card and its column, none over another, on the look’s own paper with only its inks',()=>{
  for(const kind of CARD_KINDS){
    const card=cards[kind]();assert.equal(card.ok,true,`${kind}: ${card.reason}`);
    for(const format of Object.keys(FORMATS))for(const look of Object.keys(LOOKS)){
      const name=`${kind} ${format} ${look}`,d=draw(card,{format,look}),F=FORMATS[format],T=LOOKS[look];
      assert.deepEqual([d.layout.width,d.layout.height,d.layout.format,d.layout.look,d.layout.contest],[F.width,F.height,format,look,kind],name);
      assert.deepEqual(d.rects[0],{x:0,y:0,w:F.width,h:F.height,fill:T.bg},`${name}: the whole card is paper first`);
      assertSound(d.layout,name);
      const palette=new Set(Object.values(T).filter(v=>/^#/.test(v)));
      for(const fill of d.fills)assert(palette.has(fill),`${name}: ${fill} is not one of this look’s inks`);
      for(const r of d.rects)assert(r.x>=0&&r.y>=0&&r.x+r.w<=F.width+0.5&&r.y+r.h<=F.height+0.5&&r.w>=0&&r.h>=0,`${name}: a rule lies inside the card`);
      // The furniture every card carries.
      assert.deepEqual(roles(d.layout,'brand'),['POOL CENTER'],name);assert.equal(roles(d.layout,'issue').length,1,name);
      assert.equal(roles(d.layout,'snapshot').length,1,name);assert.deepEqual(roles(d.layout,'site'),[],`${name}: the card signs off with its snapshot, not an address`);
      // The nameplate is a band the width of the card, reversed: the look's ink under the wordmark set in its paper.
      const band=d.rects[1];assert.deepEqual([band.x,band.w,band.fill],[0,F.width,T.ink],name);assert.equal(d.layout.texts.find(t=>t.role==='brand').fill,T.bg,name);
      assert(roles(d.layout,'kicker').length>=1&&roles(d.layout,'headline').length>=1&&roles(d.layout,'stamp').length>=1,`${name}: a kicker, a headline and a status stamp`);
      assert.equal(d.layout.texts.some(t=>t.truncated),false,`${name}: nothing in an ordinary card is cut short`);
    }
  }
});
await check('a card says what its model says: the week, the status, the leader, every tracked entry with its record and full-pool rank, the snapshot and the site',()=>{
  const d=draw(cards.pickem(),{format:'post',look:'paper'}),L=d.layout;
  assert.deepEqual(roles(L,'issue'),['2026 · WEEK 5']);assert.deepEqual(roles(L,'kicker'),['PICK’EM STANDINGS']);assert.deepEqual(roles(L,'stamp'),['AS OF 3:42 PM EDT'],'a still picture of a week in progress is stamped with its time, never LIVE');
  assert.deepEqual(roles(L,'headline'),['D.C.']);assert.deepEqual(roles(L,'second'),['LEADS THE GROUP AT 10–2']);
  assert.deepEqual(roles(L,'name'),['D.C.','JC','DJS','Thaddeus']);assert.deepEqual(roles(L,'record'),['10–2','9–3','9–3','7–5']);assert.deepEqual(roles(L,'place'),['1ST','T-2','T-2','4']);
  assert.deepEqual(roles(L,'overall'),['#3','T-8','T-8','T-41']);assert.deepEqual(roles(L,'overall-of'),Array(4).fill('of 87 overall'));
  assert.equal(roles(L,'dek').join(' · '),'#3 of 87 in the full pool · 12 of 16 games final · 2 in progress','the dek wraps between its parts, never mid-phrase; a snapshot says in progress, not live');assert.deepEqual(roles(L,'pool'),['87 entries in the published pool']);
  assert.match(roles(L,'snapshot')[0],/^SNAPSHOT OCT 11, 2026, 3:42 PM EDT · REVISION 2$/);
  const r=draw(cards.results(),{format:'post',look:'night'}).layout;
  assert.deepEqual([roles(r,'kicker'),roles(r,'stamp'),roles(r,'headline'),roles(r,'second')],[['WEEKLY RESULTS'],['FINAL'],['D.C.'],['WINS THE GROUP AT 12–4']]);
  assert.deepEqual(roles(r,'note'),['Tiebreak Δ 7','Tiebreak Δ 5'],'the tiebreak is noted where records are level');
  const s=draw(cards.survivor(),{format:'post',look:'paper'}).layout;
  assert.deepEqual([roles(s,'kicker'),roles(s,'headline'),roles(s,'second')],[['SURVIVOR POOL'],['42 OF 120'],['STILL IN']]);
  assert.deepEqual(roles(s,'figure-label'),['TOTAL FIELD','OUT','SUBMITTED','PENDING']);assert.deepEqual(roles(s,'figure'),['120','78','50','8']);
  assert.deepEqual(roles(s,'name'),['D.C.','Thaddeus','DJS'],'entries still in play lead');assert.deepEqual(roles(s,'team'),['KC','SF','BUF']);assert.deepEqual(roles(s,'stamp'),['AS OF 3:42 PM EDT','ALIVE','PENDING','OUT']);
  const b=draw(cards.dashboard(),{format:'post',look:'paper'}).layout;
  assert.deepEqual(roles(b,'kicker'),['PICK’EM · WEEK 5','SURVIVOR · WEEK 5']);assert.deepEqual(roles(b,'stamp').slice(0,2),['AS OF 3:42 PM EDT','AS OF 3:42 PM EDT'],'each contest carries its own status');
  assert.deepEqual(roles(b,'headline'),['D.C.','42 OF 120']);assert.deepEqual(roles(b,'second'),['10–2','STILL IN']);
  assert.match(roles(b,'snapshot')[0],/· PICK’EM REV\. 2 · SURVIVOR REV\. 7$/);assert.deepEqual(roles(b,'issue'),['2026 · WEEK 5']);
  const off=draw(buildCard('dashboard',{pickem:pickem(),survivor:survivor({week:4})},OPTS),{format:'post',look:'paper'}).layout;
  assert.deepEqual([roles(off,'issue'),roles(off,'kicker')],[['2026 · WEEKLY DASHBOARD'],['PICK’EM · WEEK 5','SURVIVOR · WEEK 4']],'contests on different weeks are each named');
});
await check('every record is a reverse slug in one column; the leader’s is in the accent only while someone trails; a status is a stamp in its own tone',()=>{
  for(const look of ['paper','night']){
    const T=LOOKS[look],lead=draw(cards.pickem(),{format:'post',look}),records=lead.layout.texts.filter(t=>t.role==='record');
    // Each record sits on a filled block: the accent under the leader's, the look's ink under the others, all the same width and right edge.
    const slugs=records.map(t=>lead.rects.find(r=>r.h>t.size*0.9&&r.x<=t.x&&r.x+r.w>=t.x+t.width&&r.y<t.y&&r.y+r.h>t.y-t.size*0.5&&r.w<F0.width/2));
    assert(slugs.every(Boolean),`${look}: every record has its slug`);
    assert.deepEqual(slugs.map(r=>r.fill),[T.accent,T.ink,T.ink,T.ink],look);assert.deepEqual(records.map(t=>t.fill),[T.onAccent,T.bg,T.bg,T.bg],look);
    assert.equal(new Set(slugs.map(r=>r.w)).size,1,'one column');assert.equal(new Set(slugs.map(r=>r.x+r.w)).size,1,'flush right');assert.equal(slugs[0].x+slugs[0].w,F0.width-MARGIN);
  }
  const level=draw(buildCard('pickem',pickem({entries:['D.C.','JC','DJS','Thaddeus'].map(n=>entry(n,9,3,4,1,rank(8,9,10,2)))}),OPTS),{format:'post',look:'paper'});
  assert.deepEqual(level.layout.texts.filter(t=>t.role==='record').map(t=>t.fill),Array(4).fill(LOOKS.paper.bg),'a level group has no slug in the accent');assert.deepEqual([roles(level.layout,'headline'),roles(level.layout,'second')],[['ALL LEVEL'],['AT 9–3']]);
  const tone=(snapshot,look='paper')=>draw(buildCard('pickem',snapshot,OPTS),{format:'post',look}).layout.texts.find(t=>t.role==='stamp').fill;
  assert.equal(tone(pickem()),LOOKS.paper.onAccent,'a week in progress: white on the accent block');
  assert.equal(tone(allFinal()),LOOKS.paper.bg,'FINAL is paper on an ink plate');
  assert.equal(tone(pickem({publishedStale:true})),LOOKS.paper.warn);assert.equal(tone(pickem({hold:true})),LOOKS.paper.loss);assert.equal(tone(pickem(),'night'),LOOKS.night.onAccent);
  // An entry still alive in Survivor is outlined in the win colour: accent blocks are for what is in progress and for the leader.
  const sv=draw(cards.survivor(),{format:'post',look:'paper'});assert.equal(sv.layout.texts.find(t=>t.text==='ALIVE').fill,LOOKS.paper.win);
});
await check('nothing on a card rests on hue: the accent reads against the paper by luminance in both looks; the leader comes first, says 1ST and is the headline; a game being played has a heavy rule over its row and its score and clock in words, and a game not started or halted has neither',()=>{
  for(const look of Object.keys(LOOKS)){
    const T=LOOKS[look],said=(a,b)=>`${look}: ${a} against ${b} is ${contrast(a,b).toFixed(2)}:1`;
    // The accent as a fill, the text set on it, and the accent ink on the paper.
    assert(contrast(T.accent,T.bg)>=3,`${said(T.accent,T.bg)}; an accent fill or rule needs 3:1 on the paper`);
    assert(contrast(T.onAccent,T.accent)>=4.5,`${said(T.onAccent,T.accent)}; text on the accent needs 4.5:1`);
    assert(contrast(T.accentInk,T.bg)>=4.5,`${said(T.accentInk,T.bg)}; the accent ink needs 4.5:1 on the paper`);
    // The leader: the first row, "1ST" in words and the headline. Its slug is the one in the accent, and every record reads on its slug.
    const lead=draw(cards.pickem(),{format:'post',look}),L=lead.layout,records=L.texts.filter(t=>t.role==='record');
    assert.deepEqual(roles(L,'place'),['1ST','T-2','T-2','4'],`${look}: the leader’s place is said in words`);
    assert.deepEqual([roles(L,'headline'),roles(L,'second'),roles(L,'name')[0]],[['D.C.'],['LEADS THE GROUP AT 10–2'],'D.C.'],`${look}: the headline names the leader, who is the first row`);
    const slugs=records.map(t=>lead.rects.find(r=>r.h>t.size*0.9&&r.x<=t.x&&r.x+r.w>=t.x+t.width&&r.y<t.y&&r.y+r.h>t.y-t.size*0.5&&r.w<F0.width/2));
    assert.deepEqual(slugs.map(r=>r?.fill),[T.accent,T.ink,T.ink,T.ink],`${look}: one slug in the accent, the leader’s`);
    for(const [i,t] of records.entries())assert(contrast(t.fill,slugs[i].fill)>=4.5,`${look}: the record ${t.text} reads on its slug (${said(t.fill,slugs[i].fill)})`);
    // Three games: one not started, one being played, one the feed has halted.
    const board=draw(buildSwingCard(swings([swing(13,'DEN','KC',31),swing(14,'NYJ','NE',null,{status:'3rd 7:41',live:true,awayScore:14,homeScore:10}),swing(15,'SEA','SF',null,{status:'Suspended',live:true,halted:true,awayScore:7,homeScore:3})]),OPTS),{format:'post',look});
    const states=board.layout.texts.filter(t=>t.role==='status'),span=F0.width-2*MARGIN;
    assert.deepEqual(states.map(t=>t.text),['Sun 4:25 PM EDT','14–10 · 3rd 7:41','7–3 · Suspended'],`${look}: each game’s state in words: a kickoff time, a score and a clock, a score and the feed’s own word`);
    // The table is ruled across its width: 3px above the first row, 2px between rows. Only the game being played has a
    // heavier rule over its row, and that rule is seen against the paper whatever its hue.
    const top=board.rects.find(r=>r.w===span&&r.h===3&&r.fill===T.ink);assert(top&&top.y<states[0].y,`${look}: the table’s top rule`);
    const heavyOver=i=>board.rects.filter(r=>r.w===span&&r.h>3&&r.y>(i?states[i-1].y:top.y)&&r.y<states[i].y);
    assert.deepEqual(states.map((_,i)=>heavyOver(i).length),[0,1,0],`${look}: a heavy rule over the game being played and over no other`);
    const [heavy]=heavyOver(1);assert.deepEqual([heavy.h,heavy.fill],[5,T.accent],look);assert(contrast(heavy.fill,T.bg)>=3,`${said(heavy.fill,T.bg)}; the rule over a game being played needs 3:1`);
    assert.deepEqual(states.map(t=>t.fill),[T.ink3,T.accentInk,T.ink3],`${look}: the state of a game being played is set in the accent ink, the others in grey`);
    for(const t of states)assert(contrast(t.fill,T.bg)>=4.5,`${look}: the state "${t.text}" reads on the paper (${said(t.fill,T.bg)})`);
  }
});
await check('on a card a game the feed has halted, or the page will not count, is said apart from the games in progress; the page’s own builder and count are untouched',()=>{
  const LINE='12 of 16 games final · 2 live';
  assert.equal(apartFromPlaying(LINE,{live:2,halted:1}),'12 of 16 games final · 1 live · 1 halted');
  assert.equal(apartFromPlaying(LINE,{live:2,unverified:1}),'12 of 16 games final · 1 live · 1 unverified');
  assert.equal(apartFromPlaying(LINE,{live:2,halted:1,unverified:1}),'12 of 16 games final · 1 halted · 1 unverified','no "0 live" when none is being played');
  assert.equal(apartFromPlaying(LINE,{live:2,halted:2}),'12 of 16 games final · 2 halted');
  assert.equal(apartFromPlaying('INCOMPLETE — 2 feed warnings · 11 of 16 games final · 1 void · 2 live\nnext line',{live:2,halted:1}),'INCOMPLETE — 2 feed warnings · 11 of 16 games final · 1 void · 1 live · 1 halted\nnext line');
  // Nothing to say apart, counts that do not add up, a line that is not the line of totals: returned as it was.
  for(const games of [null,undefined,{},{live:2},{live:2,halted:0,unverified:0},{live:2,halted:3},{live:2,halted:2,unverified:1},{live:2,halted:-1},{live:2,halted:1.5},{live:2,halted:'1'},{live:'2',halted:1},{live:3,halted:1}])
    assert.equal(apartFromPlaying(LINE,games),LINE,JSON.stringify(games));
  assert.equal(apartFromPlaying('All 16 games final',{live:2,halted:1}),'All 16 games final');
  assert.deepEqual([apartFromPlaying(null,{live:2,halted:1}),apartFromPlaying(undefined,{live:2,halted:1})],[null,undefined]);
  // A week with two games the feed calls in progress, one of them suspended.
  const week=pickem({games:{total:16,final:12,void:0,live:2,remaining:4,halted:1}}),built=buildCard('pickem',week,OPTS);
  assert.equal(built.ok,true,built.reason);
  assert.equal(built.status.detail,LINE,'the page’s own builder is not changed: it gives the feed’s count');
  const shared=asShared(built,week);
  assert.equal(shared.status.detail,'12 of 16 games final · 1 live · 1 halted');
  assert.match(shared.summary,/^IN PROGRESS — 12 of 16 games final · 1 in progress · 1 halted$/m);
  assert.match(shared.alt,/IN PROGRESS — 12 of 16 games final · 1 in progress · 1 halted\./);
  for(const text of [shared.summary,shared.alt])assert.doesNotMatch(text,/2 in progress|2 live/);
  // On the picture: the line under the headline.
  const drawn=draw(shared,{format:'post',look:'paper'}).layout.texts.map(t=>t.text).join(' | ');
  assert.match(drawn,/1 in progress · 1 halted/i);assert.doesNotMatch(drawn,/2 in progress/i);
  // Prepared without what it was built from (an older caller), the card is as before, and the given card is not changed.
  assert.match(asShared(built).summary,/12 of 16 games final · 2 in progress/);assert.equal(built.status.detail,LINE);
  // The combined card and the Swing Games card rest on the same line.
  const both={pickem:week,survivor:survivor()},built2=buildCard('dashboard',both,OPTS),combined=asShared(built2,both);
  assert.equal(combined.ok,true,combined.reason);assert.equal(combined.pickem.status.detail,'12 of 16 games final · 1 live · 1 halted');
  assert.deepEqual(Object.keys(combined),Object.keys(built2),'no key is added to or lost from the combined card');
  assert.equal(built2.pickem.status.detail,LINE,'and the card it was made from is not changed');
  const swingsOf={...swings([swing(14,'DEN','KC',31)]),games:{...swings([swing(14,'DEN','KC',31)]).games,live:1,halted:1}};
  const swingCard=asShared(buildSwingCard(swingsOf,OPTS),swingsOf);
  assert.equal(swingCard.ok,true,swingCard.reason);assert.match(swingCard.status.detail,/games final · 1 halted$/);
});
await check('the combined card spells out a long status over two lines, in every format and look, and never cuts it',()=>{
  // The longest line an ordinary qualified week gives: warnings, the totals and a halted game said apart.
  const week=pickem({games:{total:16,final:12,void:0,live:2,remaining:4,halted:1},feed:{...pickem().feed,incomplete:true,warnings:2}});
  const both={pickem:week,survivor:survivor()};
  for(const format of Object.keys(FORMATS))for(const look of Object.keys(LOOKS)){
    const card=asShared(buildCard('dashboard',both,OPTS),both);assert.equal(card.ok,true,card.reason);
    const d=draw(card,{format,look}),deks=d.layout.texts.filter(t=>t.role==='dek');
    assert.equal(deks.some(t=>t.truncated),false,`${format} ${look}: nothing in the status is cut`);
    // The break falls between two facts and the middle dot at it is dropped: the words are all there, in order.
    const words=text=>text.replace(/ · /g,' ').replace(/\s+/g,' ');
    assert.equal(words(deks.slice(0,2).map(t=>t.text).join(' ')),words('2 feed warnings · unverified feed data is not counted · 12 of 16 games final · 1 in progress · 1 halted'),`${format} ${look}: the whole line, in two pieces`);
    assert.equal(deks.slice(0,2).every(t=>t.size>=MIN_TYPE),true);assertSound(d.layout,`combined ${format} ${look}`);
  }
  // The rows under the status still all fit: the four tracked entries are drawn, none counted away.
  const post=draw(asShared(buildCard('dashboard',both,OPTS),both),{format:'post',look:'paper'}).layout;
  assert.equal(roles(post,'name').length>=4,true,'the four tracked entries are on the card');assert.equal(roles(post,'more-own').length,0,'and none is left to a “more” line');
});
await check('what leaves the page is a snapshot: the picture, the text sent with it, the copied summary and the description say in progress and when, never LIVE',()=>{
  const built=buildCard('pickem',pickem(),OPTS),live=asShared(built);
  assert.equal(built.status.label,'LIVE');assert.equal(live.status.label,'LIVE','the card’s own status is untouched; the page may say LIVE, because the page keeps updating');
  // The text sent with a share: in progress, and the snapshot's date, time and time zone.
  const [first,link]=live.shareText.split('\n');
  assert.match(first,/^2026 Week 5 Pick'em Standings · IN PROGRESS · snapshot [A-Z][a-z]{2} \d{1,2}, 2026, \d{1,2}:\d{2} [AP]M \S+$/);
  assert.equal(first.endsWith(built.snapshot),true,'the time is the card’s own snapshot label');assert.equal(link,built.link);
  // The copied summary and the description.
  assert.match(live.summary,/^IN PROGRESS — 12 of 16 games final · 2 in progress$/m);assert.match(live.summary,new RegExp(`^Snapshot ${built.snapshot.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}`,'m'));
  assert.match(live.alt,/^Pick'em Standings card, 2026 Week 5: IN PROGRESS — /);
  assert.equal(live.alt.endsWith(` Snapshot ${built.snapshot}.`),true,'the description read to someone who cannot see the picture ends with the snapshot time the picture carries');
  assert.equal(live.alt.match(/Snapshot /g).length,1);assert.equal(asShared(live).alt,live.alt,'and says it once, however often the card is prepared for sharing');
  for(const made of [buildCard('survivor',survivor(),OPTS),buildSwingCard(swings([swing(14,'DEN','KC',31)]),OPTS)]){const out=asShared(made);assert.equal(out.alt.endsWith(` Snapshot ${made.snapshot}.`),true,out.alt)}
  for(const text of [first,live.alt,...live.summary.split('\n').filter(line=>!/^https?:/.test(line))])assert.doesNotMatch(text,/\blive\b/i,text);
  // An address is left exactly as it is, whatever words it holds.
  const there=asShared(buildCard('pickem',pickem(),{...OPTS,href:'https://live.example/nfl-pool/?view=home'}));
  assert.equal(there.shareText.split('\n').at(-1).startsWith('https://live.example/nfl-pool/'),true);assert.equal(there.summary.split('\n').at(-1).startsWith('https://live.example/'),true);
  // A Survivor entry whose game is being played, in the words and on the picture.
  const playing=survivor({tracked:[tracked('D.C.','LIVE','KC','KC leads 14–10'),tracked('DJS','ALIVE','SF','SF won')]}),sv=asShared(buildCard('survivor',playing,OPTS));
  assert.equal(sv.ok,true);assert.match(sv.summary,/^D\.C\.: IN PROGRESS · KC — KC leads 14–10$/m);assert.match(sv.summary,/^DJS: ALIVE · SF/m,'ALIVE is a different word and stays');
  const picture=draw(sv,{format:'post',look:'paper'}).layout,stamps=roles(picture,'stamp');
  assert(stamps.includes('IN PROGRESS'),'the entry’s row on the picture');assert.equal(stamps.includes('LIVE'),false);assert(stamps.includes('ALIVE'));
  // Without a clock the stamp still does not say LIVE.
  assert.deepEqual(roles(draw({...built,snapshot:''},{format:'post',look:'paper'}).layout,'stamp').filter(t=>/live|progress/i.test(t)),['IN PROGRESS']);
  // A finished week keeps its word and gains the snapshot time; the combined card says it for each contest.
  assert.match(asShared(buildCard('pickem',allFinal(),OPTS)).shareText,/^2026 Week 5 Pick'em Standings · FINAL · snapshot /);
  const both=asShared(buildCard('dashboard',{pickem:pickem(),survivor:survivor()},OPTS));
  assert.match(both.shareText,/^2026 Weekly Dashboard · Pick'em Week 5 IN PROGRESS · Survivor Week 5 IN PROGRESS · snapshot /);
  assert.match(both.alt,/^Weekly Dashboard card, 2026: Pick'em Week 5 IN PROGRESS, /);
  const swingWords=asShared(buildSwingCard(swings([swing(14,'DEN','KC',31)]),OPTS));
  assert.match(swingWords.shareText,/ · 1 remaining · (IN PROGRESS|FINAL) · snapshot /);assert.doesNotMatch(swingWords.shareText.split('\n')[0],/\bLIVE\b/);
  // An entry's name is its owner's own words. One that holds the word is left exactly as written, in the text sent,
  // the copied summary and the description, while the status beside it is still a snapshot's.
  const base=pickem(),named=asShared(buildCard('pickem',{...base,entries:base.entries.map((e,i)=>i===0?{...e,name:'Live Wire'}:i===1?{...e,name:'The Live Wires'}:e)},OPTS));
  assert.equal(named.ok,true,named.reason);
  for(const text of [named.summary,named.alt]){assert.match(text,/Live Wire/);assert.match(text,/The Live Wires/);assert.doesNotMatch(text,/In progress Wire/i)}
  assert.match(named.summary,/^IN PROGRESS — /m,'the status is still said as a snapshot');
  assert.doesNotMatch(named.summary.replace(/The Live Wires|Live Wire/g,''),/\blive\b/i,'and no other LIVE is left');
  assert.match(named.shareText.split('\n')[0],/ · IN PROGRESS · snapshot /);
  // A name that is nothing but the word cannot be told from the status in a line of text: the status wins there.
  const bare=asShared(buildCard('pickem',{...base,entries:base.entries.map((e,i)=>i===0?{...e,name:'LIVE'}:e)},OPTS));
  assert.equal(bare.ok,true,bare.reason);assert.doesNotMatch(bare.summary,/\bLIVE\b/);
  // A card that was refused is passed on as it is; and the helper is exact about whole words.
  assert.deepEqual(asShared({ok:false,reason:'This week is LIVE'}),{ok:false,reason:'This week is LIVE'});
  assert.equal(snapshotWords('LIVE · 2 live · Live now · ALIVE · delivered · olive'),'IN PROGRESS · 2 in progress · In progress now · ALIVE · delivered · olive');
});
await check('a week that has not started is NOT STARTED on every card: an outlined stamp, never "as of" on the filled stamp of a week in progress, and words that call it neither in progress nor LIVE',()=>{
  const idle=pickem({games:{total:16,final:0,void:0,live:0,remaining:16},entries:pickem().entries.map(e=>({...e,w:0,l:0,left:16,groupRank:1,leader:true}))}),SURVIVOR=survivor();
  const built=buildCard('pickem',idle,OPTS),shared=asShared(built,idle);
  assert.equal(built.ok,true,built.reason);assert.equal(built.status.label,'LIVE','the card builder is untouched: it calls any clean, unfinished week LIVE');
  assert.deepEqual([shared.status.label,shared.status.tone,shared.status.detail],['NOT STARTED','idle','0 of 16 games final']);
  const [first]=shared.shareText.split('\n');
  assert.match(first,/^2026 Week 5 Pick'em Standings · NOT STARTED · snapshot [A-Z][a-z]{2} \d{1,2}, 2026, \d{1,2}:\d{2} [AP]M \S+$/);
  assert.match(shared.summary,/^NOT STARTED — 0 of 16 games final$/m);assert.match(shared.alt,/^Pick'em Standings card, 2026 Week 5: NOT STARTED — 0 of 16 games final/);
  for(const text of [first,shared.alt,...shared.summary.split('\n').filter(line=>!/^https?:/.test(line))])assert.doesNotMatch(text,/IN PROGRESS|\bLIVE\b/i,text);
  // The picture: an outlined stamp in plain ink; a week in progress is the filled accent one, stamped with its time.
  const stamp=layout=>layout.texts.find(t=>t.role==='stamp');
  for(const look of ['paper','night']){
    const picture=draw(shared,{format:'post',look}).layout,mark=stamp(picture);
    assert.deepEqual([mark.text,mark.fill],['NOT STARTED',LOOKS[look].ink2],`${look}: outlined in plain ink`);
    const playing=stamp(draw(asShared(buildCard('pickem',pickem(),OPTS),pickem()),{format:'post',look}).layout);
    assert.deepEqual([/^AS OF \d/.test(playing.text),playing.fill],[true,LOOKS[look].onAccent],`${look}: a week in progress keeps its filled stamp and its time`);
  }
  // The same on every format, and the picture stays sound.
  for(const format of Object.keys(FORMATS)){const layout=draw(shared,{format,look:'paper'}).layout;assertSound(layout,`NOT STARTED ${format}`);assert.deepEqual(roles(layout,'stamp'),['NOT STARTED']);}
  // Weekly results are refused for a week that has not started, in the same words.
  assert.equal(buildResultsCard(idle,OPTS).reason,'Weekly results can be shared once every game is final and verified. This week is NOT STARTED; the Pick’em standings can be shared meanwhile.');
  assert.match(buildResultsCard(pickem(),OPTS).reason,/This week is IN PROGRESS;/);
  // The combined card: only Pick'em's status is that of a week not started; Survivor says its own.
  const both={pickem:idle,survivor:SURVIVOR},combined=asShared(buildCard('dashboard',both,OPTS),both);
  assert.equal(combined.ok,true,combined.reason);
  assert.deepEqual([combined.pickem.status.label,combined.pickem.status.tone,combined.survivor.status.label],['NOT STARTED','idle','LIVE'],'Survivor’s status is left as its builder made it');
  assert.match(combined.shareText,/^2026 Weekly Dashboard · Pick'em Week 5 NOT STARTED · Survivor Week 5 IN PROGRESS · snapshot /);
  assert.match(combined.summary,/^Pick'em Week 5 · NOT STARTED — 0 of 16 games final$/m);assert.match(combined.summary,/^Survivor Week 5 · IN PROGRESS — /m);
  assert.match(combined.alt,/^Weekly Dashboard card, 2026: Pick'em Week 5 NOT STARTED, .*; Survivor Week 5 IN PROGRESS, /);
  for(const text of [combined.shareText.split('\n')[0],combined.alt,combined.summary])assert.doesNotMatch(text,/\bLIVE\b|Pick'em Week 5 (?:· )?IN PROGRESS/,text);
  assert.equal(stamp(draw(combined,{format:'post',look:'paper'}).layout).text,'NOT STARTED','the first contest on the picture');
  // A week that has started, a Survivor card and a refused card are as they were.
  const started=asShared(buildCard('pickem',pickem(),OPTS),pickem());assert.deepEqual([started.status.label,started.status.tone],['LIVE','ok']);
  const sv=asShared(buildCard('survivor',SURVIVOR,OPTS),SURVIVOR);assert.deepEqual([sv.status.label,sv.status.tone],['LIVE','ok']);assert.match(sv.shareText,/ · IN PROGRESS · snapshot /);
  const lone=asShared(buildCard('pickem',idle,OPTS));assert.equal(lone.status.label,'LIVE','without the snapshot there is no way to know the week has not started, so it is said as it always was');
  // The helpers: a week has not started while nothing in it is final or void and nothing is in progress.
  const g=(o={})=>({total:16,final:0,void:0,live:0,remaining:16,...o});
  assert.equal(notStarted(g()),true);
  assert.equal(notStarted(g({void:1,remaining:15,started:false})),true,'a void is all that was decided and the page says nothing was played');
  assert.equal(notStarted(g({started:false})),true,'the word changes nothing where there is no void');
  for(const [name,o] of [['a game in progress',{live:1}],['a final',{final:1,remaining:15}],['a void, where the page does not say nothing was played',{void:1,remaining:15}],['a void with started: true',{void:1,remaining:15,started:true}],['a void with a word that is not false',{void:1,remaining:15,started:'no'}],['a void and a game in progress',{void:1,live:1,remaining:14,started:false}],['a void and a final',{void:1,final:1,remaining:14,started:false}],['finished',{final:16,remaining:0}],['bad counts',{total:'16'}],['no games',{total:0,remaining:0}]])assert.equal(notStarted(g(o)),false,name);
  for(const x of [null,undefined,{},[],'x'])assert.equal(notStarted(x),false);
  const clean={label:'LIVE',tone:'ok',detail:'x',flags:[]};
  assert.deepEqual(weekStatus(clean,g()),{label:'NOT STARTED',tone:'idle',detail:'x',flags:[]});assert.deepEqual(weekStatus(clean,g({live:2})),{label:'IN PROGRESS',tone:'ok',detail:'x',flags:[]});
  for(const label of ['FINAL','INCOMPLETE','DELAYED','ON HOLD','UNDER REVIEW','PUBLISHED DATA STALE','RULINGS STALE','FEED UNAVAILABLE']){const st={label,tone:'warn',detail:'y',flags:[]};assert.equal(weekStatus(st,g()),st,`${label} is said as it was`)}
  assert.equal(weekStatus(null,g()),null);
  assert.equal(snapshotWords('LIVE · 2 live · Live',{idle:true}),'NOT STARTED · 2 in progress · In progress','a week that has not started: its status, and only its status');
  assert.equal(snapshotWords("Pick'em Week 5 · LIVE — x\nSurvivor Week 5 · LIVE — y",{idle:true,dashboard:true}),"Pick'em Week 5 · NOT STARTED — x\nSurvivor Week 5 · IN PROGRESS — y");
  assert.equal(snapshotWords("PICK'EM LIVE · SURVIVOR LIVE",{idle:true,dashboard:true}),"PICK'EM NOT STARTED · SURVIVOR IN PROGRESS");
  assert.equal(snapshotWords('LIVE · 2 live · Live'),'IN PROGRESS · 2 in progress · In progress','without the option it is as it always was');
});
await check('worst cases stay sound: the longest names, the longest status, the most rows, no published field, a no-pick row and an entry under review',()=>{
  const long='Bartholomew Featherstonehaugh-Worthington III';
  const crowd=pickem({publishedStale:true,rulingsStale:true,feed:{...pickem().feed,incomplete:true,warnings:3,review:true,fetchedAt:iso(NOW-90000)},
    entries:Array.from({length:MAX_ROWS.pickem},(_,i)=>entry(`${long} ${i+1}`,10-i,2+i,4,i+1,rank(3+i*20,1,4+i*20,i),i===4?{noPicks:true,w:0,l:12,left:4}:{}))});
  const worst={pickem:buildCard('pickem',crowd,OPTS),
    nofield:buildCard('pickem',pickem({fieldSize:null,entries:pickem().entries.map(e=>({...e,name:`${long} ${e.name}`,field:null}))}),OPTS),
    survivor:buildCard('survivor',survivor({flags:['2 TEAMS UNVERIFIED','1 AWAITING RULING'],publishedStale:true,tracked:[tracked(long,'RULING',null,'Awaiting a commissioner ruling on a game that was halted and has not been resumed',true),tracked(`${long} II`,'HOLD','KC','Ruling information unusable'),tracked('Thaddeus','OUT','SF','SF lost in Week 5')]}),OPTS),
    dashboard:buildCard('dashboard',{pickem:pickem({publishedStale:true,entries:pickem().entries.map(e=>({...e,name:`${long} ${e.name}`}))}),survivor:survivor({rulingsStale:true,tracked:survivor().tracked.map(t=>({...t,name:`${long} ${t.name}`}))})},OPTS),
    swings:buildSwingCard({...swings(manySwings(10)),entries:swings(manySwings(10)).entries.map(e=>({...e,name:`${long} ${e.name}`})),swingGames:manySwings(10).map(g=>({...g,status:'Postponed · awaiting a pool ruling or official resolution',away:{...g.away,pickers:g.away.pickers.map(p=>({...p,name:`${long} ${p.name}`}))},home:{...g.home,pickers:g.home.pickers.map(p=>({...p,name:`${long} ${p.name}`}))}}))},OPTS)};
  for(const [kind,card] of Object.entries(worst)){
    assert.equal(card.ok,true,`${kind}: ${card.reason}`);
    for(const format of Object.keys(FORMATS)){
      const d=draw(card,{format,look:'paper'});assertSound(d.layout,`worst ${kind} ${format}`);
      if(kind!=='swings')assert(d.layout.texts.some(t=>t.truncated&&t.text.endsWith('…')),`worst ${kind} ${format}: a name too long for its column is cut with an ellipsis`);
    }
  }
  const L=draw(worst.pickem,{format:'post',look:'paper'}).layout;
  assert.equal(roles(L,'name').length,MAX_ROWS.pickem);assert(roles(L,'note').includes('No picks submitted'));assert.deepEqual(roles(L,'stamp'),['INCOMPLETE'],'one stamp: the most serious state');
  assert.equal(roles(L,'dek').join(' · '),'UNDER REVIEW · PUBLISHED DATA STALE · RULINGS STALE · DELAYED · 3 feed warnings · unverified feed data is not counted · 12 of 16 games final · 2 in progress · scores as of 3:40 PM','every other state rides along and the detail is spelled out in full, as of when included');
  assert.equal(roles(L,'dek').length,3,'a qualified status takes up to three lines');
  const combined=draw(worst.dashboard,{format:'post',look:'paper'}).layout;
  assert.deepEqual(roles(combined,'stamp').slice(0,2).sort(),['PUBLISHED DATA STALE','RULINGS STALE']);assert.equal(roles(combined,'dek').length,3,'on the combined card each qualified contest says why under its own headline; the longest takes two lines');
  assert.deepEqual(roles(combined,'dek').slice(0,2),['Newest publication not verified · revision 2 shown · 12 of 16 games final','2 in progress'],'spelled out in full, broken between its parts');
  assert.match(roles(combined,'dek')[2],/^Rulings not refreshed/);
  assert.equal(combined.texts.filter(t=>t.role==='dek').some(t=>t.truncated),false,'no status line is cut with an ellipsis');
  assert.deepEqual(roles(draw(cards.dashboard(),{format:'post',look:'paper'}).layout,'dek'),[],'a contest that is cleanly live or final needs no such line');
  const nf=draw(worst.nofield,{format:'square',look:'night'}).layout;
  assert.deepEqual([roles(nf,'overall'),roles(nf,'pool')],[[],['Full-field ranks are not published for this week.']],'no rank and no pool size are invented');
  const sv=draw(worst.survivor,{format:'post',look:'paper'}).layout;
  assert(roles(sv,'team').includes('No pick'));assert(roles(sv,'note').some(t=>t.startsWith('UNDER REVIEW · ')));
});
await check('Swing Games: who is on each side as the entries’ marks under each team, the split as a two-sided bar with a mark at half, the first rows a card has room for and a count of the rest; none left says so',()=>{
  for(const [format,limit] of Object.entries(SWING_ROWS)){
    const d=draw(buildSwingCard(swings(manySwings(10)),OPTS),{format,look:'paper'});assertSound(d.layout,`swings ${format}`);
    assert.equal(roles(d.layout,'team').length,limit*2,format);assert.deepEqual(roles(d.layout,'more'),[`+ ${10-limit} MORE SWING GAMES AT POOL CENTER`],format);
    assert.deepEqual(roles(d.layout,'headline'),['10 STILL OPEN'],'a game in progress is still open, not still to play');
  }
  // A state that is not cleanly live or final is said on this card as on the others, with every flag; a clean one says what
  // the card shows, and promises the field's split only when the field was published.
  const clean=draw(buildSwingCard(swings([swing(14,'DEN','KC',31)]),OPTS),{format:'post',look:'paper'}).layout;
  assert.equal(roles(clean,'dek').join(' '),'The games the tracked entries disagree on, with the published field’s split.');
  const bare=draw(buildSwingCard(swings([swing(14,'DEN','KC',null)]),OPTS),{format:'post',look:'paper'}).layout;
  assert.equal(roles(bare,'dek').join(' '),'The games the tracked entries disagree on. The field’s picks were not published this week.');
  const staleCard=buildSwingCard({...swings([swing(14,'DEN','KC',31)]),publishedStale:true,rulingsStale:true},OPTS),stale=draw(staleCard,{format:'post',look:'paper'}).layout;
  assert.equal(staleCard.ok,true);assert.deepEqual([staleCard.status.label,...(staleCard.status.flags||[])].sort(),['PUBLISHED DATA STALE','RULINGS STALE']);
  assert.match(roles(stale,'dek').join(' · '),/RULINGS STALE|PUBLISHED DATA STALE/,'the state the stamp cannot hold rides along under the headline');
  assert.match(roles(stale,'dek').join(' · '),/not verified|not refreshed/i,'and the reason is spelled out');
  assert.equal(roles(stale,'dek').join(' ').includes('The games the tracked entries disagree on'),false);
  // The Studio's description of this picture says what the picture shows.
  assert.equal(altFor(buildSwingCard(swings([swing(14,'DEN','KC',31)]),OPTS)).endsWith('Game matchups, tracked picks and the field’s split shown.'),true);
  assert.equal(altFor(buildSwingCard(swings([swing(14,'DEN','KC',null)]),OPTS)).endsWith('Game matchups and tracked picks shown.'),true);
  assert.equal(altFor(buildSwingCard(swings([]),OPTS)).endsWith('No swing games remain.'),true);
  assert.equal(altFor(buildCard('pickem',pickem(),OPTS)),buildCard('pickem',pickem(),OPTS).alt,'every other card keeps its own description');
  const few=draw(buildSwingCard(swings(manySwings(6)),OPTS),{format:'post',look:'paper'}).layout;
  assert.deepEqual(roles(few,'more'),['+ 1 MORE SWING GAME AT POOL CENTER']);
  const d=draw(buildSwingCard(swings([swing(14,'DEN','KC',31),swing(15,'NYJ','NE',null,{status:'3rd 7:41',live:true,awayScore:14,homeScore:10})]),OPTS),{format:'post',look:'paper'}),L=d.layout;
  assert.deepEqual(roles(L,'team'),['DEN','KC','NYJ','NE']);assert.deepEqual(roles(L,'share'),['31%','69%']);assert.deepEqual(roles(L,'more'),[]);
  assert.deepEqual(roles(L,'pickers'),['DC','JC','TH','DJS','DC','JC','TH','DJS'],'each side’s entries as their marks, the home side set from the right edge inward');
  const marks=L.texts.filter(t=>t.role==='pickers'),type=L.texts.find(t=>t.role==='team');
  assert(marks.every(t=>t.size>=FORMATS.post.width*0.035),'who is on which side is set large enough to read in a chat');assert(marks.every(t=>t.size<type.size));
  // An entry out of the race is a hollow, struck mark in the grey ink; the others are reverse slugs.
  assert.deepEqual(marks.slice(0,4).map(t=>t.fill),[LOOKS.paper.bg,LOOKS.paper.bg,LOOKS.paper.ink3,LOOKS.paper.bg]);
  assert.deepEqual(roles(L,'versus'),[],'a game without published ownership has no bar and no share');assert.deepEqual(roles(L,'status'),['Sun 4:25 PM EDT','14–10 · 3rd 7:41']);
  assert.equal(L.texts.find(t=>t.text==='14–10 · 3rd 7:41').fill,LOOKS.paper.accentInk,'a game in progress is said in the accent ink');
  assert.equal(d.rects.filter(r=>r.fill===LOOKS.paper.accent&&r.h===5).length,1,'and has the accent rule over its row');
  // A game the feed has halted is not being played: its score as it stood, in the grey ink, and no accent rule.
  const stopped=draw(buildSwingCard(swings([swing(14,'DEN','KC',31),swing(15,'NYJ','NE',null,{status:'Suspended',live:true,halted:true,awayScore:14,homeScore:10})]),OPTS),{format:'post',look:'paper'});
  assert.equal(stopped.layout.texts.find(t=>t.text==='14–10 · Suspended').fill,LOOKS.paper.ink3);
  assert.equal(stopped.rects.filter(r=>r.fill===LOOKS.paper.accent&&r.h===5).length,0);
  // The same for a game the page reports another problem with, or holds: the board does not draw it as being played
  // (it reads the page's issue and hold), and the card has the one fact that says so.
  const troubled=draw(buildSwingCard(swings([swing(14,'DEN','KC',31),swing(15,'NYJ','NE',null,{status:'3rd 2:00',live:true,halted:false,stopped:true,awayScore:14,homeScore:10})]),OPTS),{format:'post',look:'paper'});
  assert.equal(troubled.layout.texts.find(t=>t.text==='14–10 · 3rd 2:00').fill,LOOKS.paper.ink3);
  assert.equal(troubled.rects.filter(r=>r.fill===LOOKS.paper.accent&&r.h===5).length,0);
  // Either fact, where given, is true or false and nothing else.
  for(const flag of ['halted','stopped'])assert.deepEqual(buildSwingCard(swings([swing(14,'DEN','KC',31,{[flag]:'yes'})]),OPTS),{ok:false,reason:'The Swing Games data is incomplete or inconsistent.'},flag);
  const contrarian=d.texts.find(t=>t.text==='31%');assert.equal(contrarian.fill,LOOKS.paper.warn,'35% of the field or less is marked');
  const track=d.rects.find(r=>r.fill===LOOKS.paper.ink3&&r.w>300),bar=d.rects.find(r=>r.fill===LOOKS.paper.ink&&r.x===track.x&&r.y===track.y&&r.h===track.h);
  assert(track&&bar,'the away side in ink over the home side in grey');assert.equal(Math.round((bar.w+3)/track.w*100),31,'the ink is the away side’s share of the field');
  const half=d.rects.find(r=>r.fill===LOOKS.paper.ink2&&r.w===2&&r.h>track.h);assert.equal(Math.round(half.x+1),Math.round(track.x+track.w/2),'a mark at half');
  const none=draw(buildSwingCard(swings([]),OPTS),{format:'post',look:'paper'}).layout;
  assert.deepEqual([roles(none,'headline'),roles(none,'team')],[['NONE REMAIN'],[]]);assert.match(roles(none,'dek').join(' '),/decided by finalized results/);
});
await check('only a built card is drawn; an unknown format or look is the Post on Paper',()=>{
  const r=recorder();
  for(const bad of [null,undefined,{ok:false,reason:'x'},{ok:true,contest:'nope'},{...cards.pickem(),ok:'true'}])assert.throws(()=>drawStudioCard(r.ctx,bad),/there is no card to draw/);
  assert.equal(r.texts.length+r.rects.length,0,'nothing is drawn for a card that was not made');
  const d=draw(cards.pickem(),{format:'poster',look:'neon'});assert.deepEqual([d.layout.format,d.layout.look,d.layout.height],['post','paper',1350]);
  const plain=draw(cards.pickem());assert.deepEqual([plain.layout.format,plain.layout.look],['post','paper']);
  // A name the tables only inherit is not a format, a look or a card. Each used to be taken for one, and the fitting loop
  // then never ended: one bad value in the browser's storage froze the page on every Share.
  for(const name of ['constructor','toString','valueOf','hasOwnProperty','__proto__']){
    assert.deepEqual([isFormat(name),isLook(name)],[false,false],name);
    const odd=draw(cards.pickem(),{format:name,look:name});assert.deepEqual([odd.layout.format,odd.layout.look,odd.layout.width,odd.layout.height],['post','paper',1080,1350],name);
    assert.throws(()=>drawStudioCard(r.ctx,{...cards.pickem(),contest:name}),/there is no card to draw/,name);
  }
  assert.deepEqual([isFormat('story'),isLook('night'),isFormat(null),isLook(7)],[true,true,false,false]);
  const ui=readFileSync(new URL('./share-ui.js',import.meta.url),'utf8');
  assert(ui.includes("format:isFormat(stored?.format)?stored.format:'post',look:isLook(stored?.look)?stored.look:pageLook()"),'the stored choice is read through the same test');
  assert.equal(/FORMATS\[[^\]]+\]\s*(\|\||\?[^:]|&&)/.test(ui.replace(/isFormat\(format\)\?FORMATS\[format\]/g,'')),false,'no table is asked whether a name is truthy');
});
await check('a drawing holds only what the card holds: public values, never anything else a snapshot carries',()=>{
  const secret='SECRET-FIELD-ENTRY-7731';
  const card=buildCard('pickem',pickem({fieldEntries:[{id:secret,pickNumbers:[1,2]}],adminNote:secret,entries:pickem().entries.map(e=>({...e,picks:[secret],id:secret}))}),OPTS);
  const d=draw(card,{format:'story',look:'night'});
  assert.equal(d.texts.some(t=>t.text.includes('SECRET')||t.text.includes('7731')),false);assert.equal(JSON.stringify(card).includes(secret),false);
});

assert.equal(failures.length,0,`Share Studio regressions failed (${failures.length}):\n  ${failures.join('\n  ')}\n`);
console.log('Share Studio regressions passed: weekly results (final only, shared leads, level groups, no field), formats and looks, every card sound in every format and look, what each card says, the leader rule and status tones, nothing resting on hue, worst cases, Swing Games rows, refusals and privacy');
