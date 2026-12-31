// The field on Home. First the placing, which is pure: at every width from a small phone to a computer, in many made-up
// weeks, with letters at their own size and enlarged, nothing lies over anything else, everything is inside the picture,
// every line carries its own number, a name is whole, and the camera of the tour shows what a stop is about whole, over its
// card, and never past the picture's edge. Then the page part, on a stand-in for a page: what it builds, what it touches,
// and how it moves. No name here is anybody's: the four are the app's own labels and the rest are made up.
import test from 'node:test'
import assert from 'node:assert/strict'
import {makeDocument} from './test-support/mini-dom.mjs'
import {sceneOf,week,GAMES,FOUR,NOW} from './test-support/scene-fixture.mjs'
import {fieldView,newsOf} from './answer.js'
import {lettering,nameUnits,LEAST,WIDE,BELLY,letters} from './football.js'
import {fieldPlan,fieldShot,footballField,sansWidth,MOST,ZOOM,LINE} from './football-field.js'
import {TOUR,STEPS} from './field-track.js'
import {face} from './test-support/font-width.mjs'

// ---- Made-up weeks, as answer.js would hand them over. balls: [name, wins back, flags, place]; f first, o out, n no picks.
const ord=n=>{const t=n%100,o=n%10;return n+(t>=11&&t<=13?'th':o===1?'st':o===2?'nd':o===3?'rd':'th')}
const IDS={DJS:0,'D.C.':1,JC:2,Thaddeus:3}
function made({started=true,over=false,state='live',balls,first,needs={kind:'none',label:'',all:[],by:[]},stands='As it stands now',strip=[],foot=[],answer='D.C. and DJS can still win it.',key='[2026,13,1]'}){
  const list=balls.map(([name,back,flags='',place],i)=>({id:IDS[name]??i,name,none:flags.includes('n'),back:flags.includes('n')?null:back,first:flags.includes('f'),level:started&&back===0&&!flags.includes('f'),out:/[on]/.test(flags),place:flags.includes('n')?'no picks':place??(started?'tied '+ord(3+back*17+i):''),record:(12-back)+'–'+(2+back),behind:back?back+' behind':'level on wins'}))
  const by=needs.by.map(g=>({...g,ids:g.names.map(n=>list.find(b=>b.name===n).id)}))
  const stops=[{key:'first',id:null,name:first?.name||'field-0147',fact:'1st, 13–1',line:'Alone in first place. 7 of 264 can still finish first.'},...list.map(b=>({key:'entry:'+b.id,id:b.id,name:b.name,fact:b.place||'Level',line:b.record+', '+(b.back||0)+' wins behind first. '+(b.out?'Cannot finish first this week.':'Can still finish first.')}))]
  return{key,state,started,over,playing:state==='live',answer,stands:over||!started?'':stands,first:first||{small:'First place',name:'field-0147',record:'13–1',count:1,mine:0},balls:list,needs:{...needs,by},strip,games:strip.map(g=>({index:g.index,away:g.away,home:g.home,as:g.as,hs:g.hs,state:'live',clock:g.clock})),stripLabel:'',foot,stops}
}
const G=(index,away,as,home,hs,clock='3rd 9:12',bright={away:false,home:true})=>({index,away,home,as,hs,clock,bright,tiebreak:false})
const PAIR={kind:'last',label:'',all:[],by:[{names:['DJS','D.C.'],teams:['IND or JAX']}]}
const LIVE=made({balls:[['DJS',2,'','tied 5th'],['D.C.',2,'','15th'],['JC',3,'o','tied 34th'],['Thaddeus',4,'o','tied 58th']],needs:PAIR,strip:[G(2,'HOU',14,'IND',10),G(3,'JAX',20,'TEN',24,'3rd 9:12',{away:true,home:false})],foot:['If IND or JAX wins, they finish level for first.','The closest guess at the JAX-TEN total then decides.']})
const LEVEL=made({first:{small:'First place',name:'field-0030',record:'12–2',count:1,mine:0},balls:[['DJS',0,'','tied 2nd'],['D.C.',0,'','10th'],['Thaddeus',2,'o','tied 24th'],['JC',3,'o','tied 66th']],needs:PAIR,strip:[G(2,'HOU',14,'IND',17,'3rd 6:48'),G(3,'JAX',20,'TEN',24,'3rd 7:30',{away:true,home:false})],foot:LIVE.foot})
const FIRST=made({answer:'DJS is in first for now.',first:{small:'First place',name:'DJS',record:'13–1',count:1,mine:1},balls:[['DJS',0,'f','1st'],['D.C.',0,'','2nd'],['JC',3,'o','tied 19th'],['Thaddeus',4,'o','tied 65th']],needs:PAIR,strip:[G(2,'HOU',14,'IND',17,'3rd 5:20'),G(3,'JAX',27,'TEN',24,'3rd 4:05',{away:true,home:false})],foot:LIVE.foot.slice(0,1)})
const SUNDAY=made({answer:'All four can still win it.',first:{small:'First place',name:'5 tied',record:'7–0',count:5,mine:0},balls:[['D.C.',3,'','tied 64th'],['JC',4,'','tied 141st'],['DJS',4,'','tied 141st'],['Thaddeus',6,'','tied 251st']],needs:{kind:'live',label:'All four need',all:['BUF','SEA','LAR','PHI','MIN'],by:[{names:['D.C.','JC'],teams:['CHI','ATL']},{names:['DJS'],teams:['CHI','NO']},{names:['Thaddeus'],teams:['GB','NO']}]},strip:[G(0,'BUF',13,'MIA',17),G(1,'SEA',10,'SF',7),G(2,'LAR',14,'ARI',21),G(3,'DAL',20,'PHI',13),G(4,'GB',3,'CHI',10),G(5,'ATL',7,'NO',7),G(6,'MIN',21,'DET',20)]})
const PRE=made({started:false,state:'pre',answer:'Everyone starts level.',first:{small:'',name:'First place',record:'',count:0,mine:0},balls:[['D.C.',0],['JC',0],['DJS',0],['Thaddeus',0]],needs:{kind:'next',label:'',all:[],by:[{names:['D.C.','DJS'],teams:['DEN']},{names:['JC','Thaddeus'],teams:['KC']}],when:'Thu 8:15 PM'}})
const FINAL=made({over:true,state:'final',answer:'Not this week.',first:{small:'Won week 16',name:'field-045',record:'14–2',count:1,mine:0},balls:[['D.C.',2,'','tied 46th'],['JC',2,'','tied 62nd'],['Thaddeus',3,'','tied 78th'],['DJS',5,'','tied 224th']]})
const NAMED=[LIVE,LEVEL,FIRST,SUNDAY,PRE,FINAL]

const rng=seed=>()=>(seed=Math.imul(seed^seed>>>15,1|seed)+0x6D2B79F5|0,((seed^seed>>>14)>>>0)/4294967296)
const TEAMS=['IND','JAX','SEA','BUF','CHI','ATL','NO','GB','DAL','MIN','LAR','PHI']
const LONG=['Bartholomew','Wilhelmina','Maximilian','Evangeline','Al','Jo','Montgomery','Wm']
function randomView(seed){
  const r=rng(seed),pick=list=>list[Math.floor(r()*list.length)],kind=r()
  const names=r()<.25?[0,1,2,3].map(i=>LONG[(seed+i*3)%LONG.length]):Object.keys(FOUR)
  if(kind<.12){
    // Before kickoff: everyone on one line, by the team they need, or alone.
    const how=r(),by=how<.3?[]:how<.6?[{names:[names[0],names[2]],teams:['DEN']},{names:[names[1],names[3]],teams:['KC']}]:names.map((n,i)=>({names:[n],teams:TEAMS.slice(i,i+1+Math.floor(r()*3))}))
    return made({started:false,state:'pre',first:{small:'',name:'First place',record:'',count:0,mine:0},balls:names.map(n=>[n,0]),needs:{kind:how<.3?'none':'next',label:how>.85?'All four need':'',all:how>.85?['DEN','KC']:[],by}})
  }
  const over=kind>.8,far=r()<.3?16:r()<.5?7:3,spread=r()<.3
  const backs=names.map(()=>spread?Math.floor(r()*r()*(far+1)):pick([0,0,1,1,2,2,3,far]))
  const least=Math.min(...backs),lead=r()<.35,firsts=lead?backs.map(b=>b===least&&r()<.7):backs.map(()=>false)
  const balls=names.map((n,i)=>{const b=lead?backs[i]-least:Math.max(backs[i],r()<.6?0:1),f=firsts[i]&&b===0,flags=f?'f':!over&&r()<.3?'o':r()<.05?'n':'';return[n,b,flags,r()<.3?ord(1+Math.floor(r()*264)):undefined]})
  const mine=balls.filter(b=>b[2]==='f').length,more=r()<.5?0:1+Math.floor(r()*5)
  const first=mine?{small:over?'First in week 16':'First place',name:more?(mine+more)+' tied':balls.filter(b=>b[2]==='f').map(b=>b[0]).join(' and '),record:'13–1',count:mine+more,mine}:{small:over?'Won week 16':'First place',name:more?(more+1)+' tied':'field-0147',record:'13–1',count:more+1,mine:0}
  const alive=balls.filter(b=>!/[on]/.test(b[2])).map(b=>b[0]),how=r()
  const needs=over||!alive.length?{kind:'none',label:'',all:[],by:[]}:how<.4?{kind:'last',label:'',all:[],by:alive.filter(()=>r()<.8).map(n=>({names:[n],teams:[pick(['IND or JAX','IND','IND, or JAX and SEA','two of IND, JAX and SEA','IND and JAX or SEA','IND, JAX and SEA'])]}))}
    :how<.9?{kind:'live',label:how<.65?'All four need':'',all:how<.65?TEAMS.slice(0,1+Math.floor(r()*7)):[],by:alive.filter(()=>r()<.8).map(n=>({names:[n],teams:TEAMS.slice(Math.floor(r()*5)).slice(0,1+Math.floor(r()*7))}))}:{kind:'none',label:'',all:[],by:[]}
  // Those who need the very same stand together under one chalk, as answer.js hands them over.
  const by=[];for(const g of needs.by){const same=by.find(x=>x.teams.join()===g.teams.join());if(same)same.names.push(...g.names);else by.push(g)}
  return made({over,state:over?'final':'live',first,balls,needs:{...needs,by},stands:pick(['As it stands now','So far','Last known','Not official yet',''])})
}

// ---- What must hold of any plan.
// A phone with its page zoomed to 200% is as narrow as the first ones: there the letters are the browser's own size.
const ZOOMED=[180,192,206,219,240,280],WIDTHS=[320,340,360,375,390,412,430,485,540,600,640,768,1080]
const cross=(a,b,slack=.25)=>a.x<b.x+b.w-slack&&b.x<a.x+a.w-slack&&a.y<b.y+b.h-slack&&b.y<a.y+a.h-slack
function hold(view,plan,why){
  const {W,H}=plan,boxes=plan.boxes
  assert(W<=MOST&&H>=plan.low,why+': the picture has its least height')
  for(const b of boxes){
    assert(b.x>=-.3&&b.y>=-.3&&b.x+b.w<=W+.3&&b.y+b.h<=H+.3,`${why}: ${b.kind} ${b.id??b.n??''} is inside the picture ${JSON.stringify(b)} of ${W}x${H}`)
    if(b.kind==='zone')assert(b.y+b.h<=plan.ez-.5,`${why}: the end zone's words are in it`)
    if(b.kind==='bench')assert(b.y>=plan.bench.y+3,`${why}: the bench's words are on it`)
    if(['chalk','bar','number','all','stands','break','place'].includes(b.kind)&&!(b.kind==='place'&&plan.balls.find(x=>x.id===b.id).where!=='turf'))assert(b.y>=plan.ez+1&&b.y+b.h<=plan.turfBottom+.3,`${why}: ${b.kind} is on the turf ${JSON.stringify(b)} ez ${plan.ez} foot ${plan.turfBottom}`)
  }
  for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){
    const a=boxes[i],b=boxes[j]
    // A bracket belongs to its own chalk and touches it.
    if((a.kind==='chalk'&&b.kind==='bar'||a.kind==='bar'&&b.kind==='chalk')&&a.ids.join()===b.ids.join())continue
    assert(!cross(a,b),`${why}: ${a.kind} ${a.id??a.n??''} lies over ${b.kind} ${b.id??b.n??''}: ${JSON.stringify(a)} ${JSON.stringify(b)}`)
  }
  for(const b of plan.balls){
    const s=view.balls.find(x=>x.id===b.id),wants=s.out||s.none||s.back==null?'bench':view.started&&s.first?'ez':'turf'
    assert.equal(b.where,wants,why+': '+b.name+' is where it stands')
    if(b.where==='ez')assert(b.y>=2&&b.y+b.h<=plan.ez-1.5,why+': a ball that is first lies in the end zone')
    if(b.where==='bench')assert(b.y>=plan.bench.y+3&&b.y+b.h<=H,why+': a ball that is out lies on the bench')
    if(b.where==='turf')assert(b.y>=plan.ez+1.5&&b.y+b.h<=plan.turfBottom,why+': a ball in it lies on the turf')
    // A name is whole and never under 13 px.
    const l=lettering(b.name,b.w,plan.k)
    assert(l.size>=LEAST-.01&&nameUnits(b.name)*l.size<=(l.plain?WIDE:BELLY)*b.w+.01,`${why}: ${b.name} is whole at ${l.size.toFixed(1)} px on a ball of ${b.w}`)
    assert(b.w<=plan.base&&b.w>=40,why+" "+b.w+" of "+plan.base+': a ball is no larger than the largest')
  }
  // Every line is its own number of wins back, in order, and a ball lies on the line of its own number.
  if(view.started){
    let prev={n:0,y:plan.ez}
    for(const l of plan.lines){
      assert.equal(l.text,l.n+' BACK');assert(l.y>prev.y+20,why+': lines go down the field')
      if(l.n-prev.n>1){const cut=plan.breaks.find(b=>b.from===prev.n+1&&b.to===l.n-1);assert(cut&&cut.y>prev.y&&cut.y+cut.h<l.y,why+': lines that are left out are a break, drawn between')}
      prev=l
    }
    assert.equal(plan.breaks.length,plan.lines.filter((l,i)=>l.n-(plan.lines[i-1]?.n??0)>1).length)
    const sub=plan.stack?null:0
    for(const b of plan.balls.filter(b=>b.where==='turf')){
      if(b.line>0){const l=plan.lines.find(l=>l.n===b.line);assert(l,why+': the line a ball lies on is drawn');if(sub===0)assert(Math.abs(b.cy-l.y)<.2,why+': a ball lies on its line');else assert(b.cy>=l.y-.2&&b.cy<(plan.lines.find(x=>x.n>b.line)?.y??H),why+': a ball lies on its line, or right under it')}
      else assert(b.y<(plan.lines[0]?.y??H)&&b.y>=plan.ez+7,why+': level on wins lies under the goal line, over the first line')
    }
  }else assert(plan.lines.every(l=>!l.text),why+': nobody is back before anything counts')
  // The camera.
  for(const s of view.stops){
    const shot=fieldShot(plan,s.key==='first'?'first':s.id),room=H-plan.card.h
    assert(shot,why+': every stop can be shown: '+s.key)
    assert(shot.s>=1&&shot.s<=ZOOM&&shot.x<=0&&shot.x>=W-W*shot.s-.11&&shot.y<=0&&shot.y>=room-H*shot.s-.11,`${why}: the camera stays on the picture ${JSON.stringify(shot)}`)
    const b=shot.box;assert(b.x*shot.s+shot.x>=-.6&&(b.x+b.w)*shot.s+shot.x<=W+.6&&b.y*shot.s+shot.y>=-.6&&(b.y+b.h)*shot.s+shot.y<=room+.6,why+': what the stop is about is whole, over its card')
    if(s.id!=null){const me=plan.balls.find(x=>x.id===s.id);assert(!shot.cut.includes(s.id)&&me.x>=b.x&&me.y>=b.y&&me.x+me.w<=b.x+b.w+.01&&me.y+me.h<=b.y+b.h+.01,why+': the ball of the stop is in the frame')}
  }
}

test('nothing lies over anything, at every width, in the weeks of the pictures and in 1,400 made-up ones',()=>{
  let n=0,stacks=0,cuts=0,sides=0
  for(const width of [...ZOOMED,...WIDTHS])for(const k of ZOOMED.includes(width)?[1]:[1,1.5,2]){
    const W=Math.min(width,MOST)
    NAMED.forEach((view,i)=>{for(const room of [0,300,480,580,900]){const plan=fieldPlan(view,{width:W,room,letters:k});assert.equal(plan.W,W,'the picture is as wide as its window');hold(view,plan,`picture ${i} at ${width} x${k} room ${room}`);n++}})
    for(let seed=1;seed<=(k===1?70:20);seed++){
      const view=randomView(seed*13+width),room=[0,420,560,760][seed%4],plan=fieldPlan(view,{width:W,room,letters:k})
      hold(view,plan,`week ${seed*13+width} at ${width} x${k} room ${room}`);n++;stacks+=plan.stack;cuts+=plan.breaks.length>0;sides+=plan.chalk.some(c=>c.align==='right')
    }
  }
  assert(n>1400&&stacks>5&&cuts>20&&sides>5,[n,stacks,cuts,sides].join())
})
test('the same holds of the views answer.js really makes, in 300 weeks of the fixture',()=>{
  const CODES=['DET','CHI','DAL','NYG','HOU','IND','JAX','TEN','SEA','SF','BUF','MIA']
  for(let seed=1;seed<=300;seed++){
    const r=rng(seed),n=4+Math.floor(r()*3),open=Math.floor(r()*4),pre=r()<.1
    const games=Array.from({length:n},(_,i)=>{const live=i>=n-open,a=Math.floor(r()*35),h=Math.floor(r()*35);return{away:CODES[2*i],home:CODES[2*i+1],state:pre?'soon':live?(r()<.7?'live':'soon'):'final',as:a,hs:h===a?h+3:h,clock:'9:12 - 3rd',kickoff:'2026-12-07T01:20:00Z',tiebreak:i===n-1}}).map(g=>g.state==='soon'?{...g,as:undefined,hs:undefined}:g)
    const four=Object.fromEntries(Object.keys(FOUR).map(name=>[name,[...games.map(g=>r()<.04?null:r()<.5?g.away:g.home),30+Math.floor(r()*30)]]))
    const view=fieldView(sceneOf(week({games,four,field:3+Math.floor(r()*30)}),{now:NOW}))
    if(!view)continue
    for(const width of [320,412,640])hold(view,fieldPlan(view,{width,room:[0,480,600][seed%3]}),`fixture ${seed} at ${width}`)
  }
})

test('the rules the drawings left open',()=>{
  const at=(view,o={})=>fieldPlan(view,{width:412,room:478,...o})
  // 1. Two games left and two balls two back: the lines are no further apart than the most, and the field is lower for it.
  const live=at(LIVE);assert(live.sp<=LINE+.01&&live.H<live.high+1&&live.H<400,'the field is lower: '+live.H);assert.equal(live.n,2)
  assert(fieldPlan(LIVE,{width:412,room:900}).H===live.high,'bare turf is not stretched into a tall window')
  // 2. Sixteen back: lines nobody lies on are left out as a break, and the lines after it keep their numbers.
  const far=made({balls:[['D.C.',1],['JC',7],['DJS',11],['Thaddeus',16]]}),deep=at(far,{room:560})
  assert(deep.breaks.length>=2&&deep.lines.some(l=>l.n===16)&&deep.lines.some(l=>l.n===1),'breaks: '+JSON.stringify(deep.lines.map(l=>l.n)))
  assert.equal(fieldPlan(far,{width:412,room:0}).breaks.length,0,'with room for all sixteen there is no break')
  assert.equal(at(FINAL,{room:580}).breaks.length,0,'five lines fit a phone whole')
  // 3. Four on one line at 320: side by side, smaller; four long names: two rows on the line.
  const tied=made({balls:[['D.C.',2],['JC',2],['DJS',2],['Thaddeus',2]]}),t320=fieldPlan(tied,{width:320})
  assert(!t320.stack&&new Set(t320.balls.map(b=>b.cy)).size===1&&t320.balls[0].w<74,'four fit side by side at 320, smaller')
  const long=made({balls:LONG.slice(0,4).map(n=>[n,2])}),l320=fieldPlan(long,{width:320})
  assert(l320.stack&&new Set(l320.balls.map(b=>b.cy)).size===2,'four long names stand in two rows')
  assert(l320.balls.every(b=>lettering(b.name,b.w).size>=LEAST))
  // 4. Chalk with more teams than there is room for says how many more; a long need is on more lines.
  const many=at(made({balls:[['D.C.',1],['JC',2],['DJS',3],['Thaddeus',4]],needs:{kind:'live',label:'',all:[],by:[{names:['D.C.'],teams:['CHI','ATL','NO','GB','SEA','BUF','DAL']}]}}),{room:0,width:320})
  assert.match(many.chalk[0].lines.join(' '),/^NEED CHI.* \+\d$/);assert(many.chalk[0].lines.length<=2&&many.chalk[0].size>=13)
  const wordy=at(made({balls:[['D.C.',1],['JC',2],['DJS',3],['Thaddeus',4]],needs:{kind:'last',label:'',all:[],by:[{names:['JC'],teams:['IND, or JAX and SEA']}]}}),{room:0,width:320})
  assert.equal(wordy.chalk[0].lines.join(' '),'NEED IND, OR JAX AND SEA');assert(wordy.chalk[0].lines.length>1)
  // 5. Before kickoff: one line, in groups by the team they need; with no needs the balls stand alone.
  const pre=at(PRE,{room:580});assert.equal(new Set(pre.balls.map(b=>b.cy)).size,1);assert.deepEqual(pre.chalk.map(c=>c.lines.join(' ')+':'+c.ids.join()),['NEED DEN:1,0','NEED KC:2,3'])
  assert.deepEqual(pre.balls.slice().sort((a,b)=>a.x-b.x).map(b=>b.name),['D.C.','DJS','JC','Thaddeus'])
  assert.equal(at({...PRE,needs:{kind:'none',label:'',all:[],by:[]}}).chalk.length,0)
  // 6. First place: several tied, one of the four, two of the four together, one of the four tied with others.
  assert.deepEqual(at(SUNDAY).zone.words.map(w=>w.text),['5 TIED','7–0'])
  const one=at(FIRST);assert.deepEqual([one.zone.ids,one.zone.words.map(w=>w.text)],[[0],['13–1']]);assert(one.ez>=88&&at(LIVE).ez===54,'the end zone opens for a ball')
  const two=at(made({first:{small:'First place',name:'D.C. and JC',record:'13–1',count:2,mine:2},balls:[['D.C.',0,'f'],['JC',0,'f'],['DJS',1],['Thaddeus',2]]}));assert.deepEqual([two.zone.ids,two.zone.words.map(w=>w.text)],[[1,2],['13–1']])
  const shared=at(made({first:{small:'First place',name:'5 tied',record:'13–1',count:5,mine:1},balls:[['D.C.',0,'f'],['JC',0],['DJS',1],['Thaddeus',2]]}));assert.deepEqual([shared.zone.ids,shared.zone.words.map(w=>w.text)],[[1],['5 TIED','13–1']])
  // 7. The height: what the window has, between the least that is not cramped and the most that is still a field.
  const tall=fieldPlan(SUNDAY,{width:412,room:536});assert.equal(tall.H,536);assert.equal(fieldPlan(SUNDAY,{width:412,room:200}).H,tall.low);assert.equal(fieldPlan(SUNDAY,{width:412,room:2000}).H,tall.high)
  assert.equal(fieldPlan(SUNDAY,{width:2000}).W,MOST,'a field is never as wide as a computer')
  // While games are on the height is kept: it grows only when what must be shown no longer fits.
  assert.equal(fieldPlan(LEVEL,{width:412,room:478,height:live.H}).H,Math.max(live.H,fieldPlan(LEVEL,{width:412}).low))
  // 8. Week over: nobody on the bench.
  const done=at(FINAL,{room:580});assert.equal(done.bench,null);assert(done.balls.every(b=>b.where==='turf'))
  // While games are on, the lines only grow in number, and the balls keep their order from left to right.
  assert.equal(fieldPlan(LIVE,{width:412,lines:4}).n,4)
  const swapped=made({balls:[['DJS',2],['D.C.',1],['JC',3,'o'],['Thaddeus',4,'o']]});assert.deepEqual(fieldPlan(swapped,{width:412,order:[0,1]}).order,[0,1]);assert.deepEqual(fieldPlan(swapped,{width:412}).order,[1,0])
})

test('the football: a name is whole, and a long one takes the stripes’ room',()=>{
  assert.equal(letters('DJS'),.172);assert.equal(lettering('Thaddeus').plain,false)
  const long=lettering('Bartholomew',92);assert(long.plain&&long.size>=LEAST)
  const big=lettering('DJS',92,2);assert(Math.abs(big.share*92*2-big.size)<.02&&big.size<=92*.172*4/3+.01,'enlarged letters are counted as they are drawn')
})
test('the text face is never counted narrower than it is',()=>{
  const sans=face('public-sans')
  for(const text of ['Can’t reach first this week','tied 141st','No picks this week','11–3, 2 wins behind first. Can still finish first.','Kickoff Thu 8:15 PM.'])assert(sansWidth(text,13)>=sans.width(text,13,{weight:600}),text)
})

// ---- The page part, on a stand-in for a page: a window that says what the device wishes, boxes with sizes, and the
// browser's own animation clock as a list of animations a test ends by hand.
function page({width=412,height=780,calm=false,clip=true,top=136}={}){
  const doc=makeDocument(),proto=Object.getPrototypeOf(doc.createElement('i')),world={calm,width,height,clocks:[],listeners:{},observers:[],saw:[]}
  if(!proto.animate){
    proto.animate=function(frames,how){const w=this.ownerDocument.world,gone=()=>{const i=w.clocks.indexOf(a);if(i>=0)w.clocks.splice(i,1)},a={duration:how.duration,node:this,cancel(){gone()},finish(){gone();a.onfinish?.()}};w.clocks.push(a);return a}
    proto.getBoundingClientRect=function(){const w=this.ownerDocument.world,c=this.className;return c==='fbf-probe'?{width:100*(w.letters||1)}:c==='fbf-win'?{top:w.top,left:0,width:w.width,height:parseFloat(this.style.height)||0,bottom:w.top+(parseFloat(this.style.height)||0)}:c==='bottom-nav'?{top:w.height-56,bottom:w.height,height:56}:{top:0,width:0,height:0,bottom:0}}
    Object.defineProperty(proto,'offsetHeight',{get(){return this.className==='fbf-strip'?(this.hidden?0:44):this.className==='fbf-foot'?(this.children.length?14+22*this.children.length:0):0}})
    Object.defineProperty(proto,'clientWidth',{get(){return this.ownerDocument.world.width}})
  }
  world.top=top;doc.world=world;doc.hidden=false;doc.documentElement.clientHeight=height
  const nav=doc.createElement('nav');nav.className='bottom-nav'
  doc.defaultView={innerHeight:height,scrollY:0,performance:{now:()=>world.t||0},CSS:{supports:(k,v)=>clip&&k==='overflow'&&v==='clip'},
    matchMedia:q=>({matches:/reduce/.test(q)?world.calm:false,addEventListener(type,f){(world.listeners[q]||=[]).push(f)}}),
    addEventListener(type,f){(world.listeners[type]||=[]).push(f)},ResizeObserver:class{constructor(f){world.resize=f}observe(){}},IntersectionObserver:class{constructor(f){world.seen=f}observe(){}}}
  const field=footballField(doc,{covers:()=>[nav]});doc.documentElement.append(field.root)
  const one=sel=>field.root.querySelector(sel),all=sel=>field.root.querySelectorAll(sel)
  // The one animation that is running for the tour or for a score: ended, as the browser would when its time is up.
  const tick=()=>{const a=world.clocks.find(a=>a.duration!==TOUR.rest||field.phase==='rest'||field.phase==='show')||world.clocks[0];assert(a,'something is being timed');a.finish();return a.duration}
  return{doc,world,field,root:field.root,one,all,tick,attr:k=>field.root.getAttribute(k)}
}
const ballAt=(p,id)=>p.all('.fbf-ball')[p.field.plan.balls.findIndex(b=>b.id===id)]

test('what Home is given: the answer with Pause, the field, the strip that leads to Games, the sentences',()=>{
  const p=page();assert.equal(p.root.hidden,true,'nothing to show until there is a view')
  p.field.draw(LIVE)
  assert.deepEqual(p.root.children.map(n=>n.className),['fbf-top','fbf-win','fbf-strip','fbf-foot','pc-sr','fbf-probe']);assert.equal(p.root.tag,'section');assert.equal(p.root.hidden,false)
  assert.equal(p.one('.fbf-answer').tag,'h2');assert.equal(p.one('.fbf-answer').textContent,LIVE.answer);assert.equal(p.one('.fbf-top').children[1],p.one('.fbf-pause'))
  const strip=p.one('.fbf-strip');assert.deepEqual([strip.tag,strip.href,strip.getAttribute('data-view-target')],['a','./?view=games','games'])
  assert.equal(strip.seen,'HOU 14 IND 10 3rd 9:12 JAX 20 TEN 24 3rd 9:12');assert.match(strip.getAttribute('aria-label'),/^Games\. HOU 14, IND 10, 3rd 9:12\. JAX 20/)
  assert.deepEqual(p.all('.fbf-game b').map(b=>b.className),['','is-on','is-on',''],'a team somebody still in it needs is bright')
  assert.deepEqual(p.all('.fbf-foot p').map(n=>n.textContent),LIVE.foot)
  // The picture: hidden from a screen reader but for the balls, which say their stop's own words.
  for(const n of p.one('.fbf-pic').children)if(n.className!=='fbf-balls')assert.equal(n.getAttribute('aria-hidden'),'true',n.className)
  assert.equal(ballAt(p,0).getAttribute('aria-label'),'DJS, tied 5th. 10–4, 2 wins behind first. Can still finish first. Needs IND or JAX.');assert.equal(ballAt(p,2).getAttribute('aria-label'),'JC, tied 34th. 9–5, 3 wins behind first. Cannot finish first this week.')
  assert.equal(p.one('.fbf-win .pc-sr').textContent,'First place: field-0147, 13–\u20601. As it stands now.');assert.equal(p.one('.fbf-win').getAttribute('role'),'group')
  // Its height is what the window has: 780 less the head (136), the tabs (56), the strip and the sentences, and 8.
  const plan=p.field.plan;assert.equal(plan.W,412);assert.equal(plan.H,fieldPlan(LIVE,{width:412,room:780-56-136-44-58-8}).H);assert.equal(p.one('.fbf-win').style.height,plan.H+'px')
  assert.deepEqual(p.all('.fbf-ball').map(b=>b.className),['fbf-ball is-turf','fbf-ball is-turf','fbf-ball is-bench','fbf-ball is-bench']);assert.deepEqual(p.all('.fbf-ball .fb').map(b=>b.className),['fb','fb','fb is-out','fb is-out'])
  assert.deepEqual(p.all('.fbf-place').map(n=>n.textContent),['tied 5th','15th','tied 34th','tied 58th']);assert.deepEqual(p.all('.fbf-yd').map(n=>n.textContent),['','1 BACK','2 BACK'])
  assert.equal(p.one('.fbf-chalk').seen,'NEED IND OR JAX');assert.equal(p.one('.fbf-out').textContent,'Can’t reach first this week');assert.deepEqual(p.all('.fbf-word').map(n=>n.textContent),['FIELD-0147','13–1'])
  assert.equal(ballAt(p,0).style.transform,`translate(${plan.balls[0].x}px,${plan.balls[0].y}px)`);assert.equal(p.attr('data-glide'),'off','the first picture is simply there')
})
test('the same view again touches nothing; no view hides it',()=>{
  const p=page();p.field.draw(LIVE);const work=p.doc.work
  p.field.draw(JSON.parse(JSON.stringify(LIVE)));assert.equal(p.doc.work,work)
  p.field.draw(null);assert.equal(p.root.hidden,true);assert.equal(p.attr('data-tour'),'off');assert.equal(p.world.clocks.length,0,'nothing is timed for a field that is not there')
  p.field.draw(LIVE);assert.equal(p.root.hidden,false);assert.equal(p.attr('data-tour'),'pick')
})
test('the tour: first place, then the four, with the camera on one transform and the time on the browser’s own clock',()=>{
  const p=page();p.field.draw(LIVE)
  assert.equal(p.one('.fbf-pause').hidden,false);assert.equal(p.attr('data-tour'),'pick');assert.equal(p.one('.fbf-card').seen,'field-0147 1st, 13–1 Alone in first place. 7 of 264 can still finish first.')
  const shot=fieldShot(p.field.plan,'first',{top:0,foot:0});assert.deepEqual([p.root.style['--fbf-x'],p.root.style['--fbf-y'],p.root.style['--fbf-s']],[shot.x+'px',shot.y+'px',String(shot.s)])
  assert.deepEqual([p.tick(),p.attr('data-tour')],[TOUR.pick,'go']);assert.deepEqual([p.tick(),p.attr('data-tour')],[TOUR.go,'hold']);assert.equal(p.world.clocks.length,1,'while a stop is held one animation of nothing runs, and no script')
  assert.deepEqual([p.tick(),p.attr('data-tour')],[TOUR.hold,'back']);assert.deepEqual([p.tick(),p.attr('data-tour')],[TOUR.back,'pick'])
  assert.match(p.one('.fbf-card').seen,/^DJS tied 5th/);assert.equal(p.attr('data-mark'),'on')
  for(let i=0;i<8;i++)p.tick()
  assert.match(p.one('.fbf-card').seen,/^JC tied 34th/,'the bench is a stop like any other');assert.equal(p.attr('data-mark'),'bench')
  // A ball the frame would cut fades while the camera is away, and is back with it.
  const seen=[];for(let i=0;i<24;i++){p.tick();seen.push(p.all('.fbf-ball').filter(b=>/is-cut/.test(b.className)).length+':'+p.attr('data-tour'))}
  assert(seen.every(s=>s.startsWith('0:')||/:(go|hold)$/.test(s)),seen.join())
  // Pause stops all of it until Play; a touch brings the camera home and leaves the picture alone for fifteen seconds.
  p.one('.fbf-pause').click();assert.equal(p.attr('data-tour'),'held');assert.equal(p.field.motion.paused,true);assert.equal(p.one('.fbf-pause').getAttribute('aria-label'),'Play the field’s motion');assert.equal(p.world.clocks.length,0)
  p.one('.fbf-pause').click();assert.equal(p.attr('data-tour'),'pick');p.tick();p.tick();assert.equal(p.attr('data-tour'),'hold')
  p.root.onpointerdown({target:p.one('.fbf-win')});assert.equal(p.attr('data-tour'),'home');assert.deepEqual([p.tick(),p.attr('data-tour')],[TOUR.home,'rest']);assert.deepEqual([p.tick(),p.attr('data-tour')],[TOUR.rest,'pick'])
  // Scrolled out of sight, or on a page that is hidden, nothing runs.
  p.world.seen([{isIntersecting:false}]);assert.equal(p.attr('data-tour'),'off');assert.equal(p.world.clocks.length,0);p.world.seen([{isIntersecting:true}]);assert.equal(p.attr('data-tour'),'pick')
  p.doc.hidden=true;p.doc.dispatchEvent({type:'visibilitychange'});assert.equal(p.attr('data-tour'),'off')
})
test('a ball is pressed: the camera goes to it and its words stay up; pressed elsewhere, they go',()=>{
  const p=page();p.field.draw(LIVE)
  ballAt(p,1).click();assert.equal(p.attr('data-tour'),'show');assert.match(p.one('.fbf-card').seen,/^D\.C\. 15th/);assert.equal(ballAt(p,1).getAttribute('aria-pressed'),'true')
  assert.equal(p.root.style['--fbf-s'],String(fieldShot(p.field.plan,1).s))
  p.root.onpointerdown({target:p.one('.fbf-win')});assert.equal(p.attr('data-tour'),'home');assert.equal(ballAt(p,1).getAttribute('aria-pressed'),'false')
})
test('less motion: no tour, no camera, no Pause; a press brings the words alone; a score leaves chalk where the balls were',()=>{
  const p=page({calm:true});p.field.draw(LIVE)
  assert.equal(p.attr('data-tour'),'off');assert.equal(p.one('.fbf-pause').hidden,true);assert.equal(p.world.clocks.length,0)
  ballAt(p,0).click();assert.equal(p.attr('data-tour'),'show');assert.deepEqual([p.root.style['--fbf-x'],p.root.style['--fbf-s']],['0px','1']);assert.equal(p.world.clocks.length,0)
  ballAt(p,0).click();assert.equal(p.attr('data-tour'),'off')
  const before=p.field.plan;p.field.draw(LEVEL)
  assert.equal(p.attr('data-step'),'');assert.equal(ballAt(p,0).style.transform,`translate(${p.field.plan.balls.find(b=>b.id===0).x}px,${p.field.plan.balls.find(b=>b.id===0).y}px)`,'the balls are at their new places at once')
  assert.equal(p.all('.fbf-was path').filter(n=>n.getAttribute('transform')).length,2,'a dashed outline where each ball that moved was');assert.equal(p.all('.fbf-was path').length,4,'and the way they came: a line and its tip')
  assert.deepEqual(p.field.plan.seats,[2,3],'on the bench they keep their seats')
  assert.deepEqual(p.all('.fbf-game b').map(b=>b.className),['','is-on is-hit','is-on',''],'the score’s cell stands inverted')
  assert.equal(p.root.querySelectorAll('.pc-sr')[1].textContent,'IND scores. DJS, tied 2nd. D.C., 10th. Thaddeus, tied 24th.')
  assert.deepEqual([p.tick(),p.all('.fbf-was path').length,p.all('.is-hit').length],[TOUR.rest,0,0],'for fifteen seconds')
  assert.equal(p.field.plan.H,Math.max(before.H,p.field.plan.low),'nothing around the field moved')
})
test('a score: the camera comes home, the score is said, the balls travel, and the tour goes on with whoever moved most',()=>{
  const p=page();p.field.draw(LIVE);p.tick();p.tick()
  const before=p.field.plan,was=ballAt(p,0).style.transform
  p.field.draw(LEVEL)
  assert.deepEqual([p.attr('data-tour'),p.attr('data-step'),p.field.step],['wait','game','game']);assert.equal(p.one('.fbf-card').seen,'3rd 6:48 IND scores HOU 14, IND 17')
  assert.equal(ballAt(p,0).style.transform,was,'the picture stands as it was while the score is read');assert.equal(p.one('.fbf-answer').textContent,LEVEL.answer);assert.equal(p.all('.is-hit').length,1)
  assert.equal(p.tick(),STEPS.game);assert.deepEqual([p.attr('data-step'),p.attr('data-glide')],['move','on'])
  const now=p.field.plan.balls.find(b=>b.id===0);assert.equal(ballAt(p,0).style.transform,`translate(${now.x}px,${now.y}px)`);assert.deepEqual(p.all('.fbf-place').map(n=>n.textContent)[0],'tied 5th','places change midway')
  assert.equal(p.one('.fbf-chalk').seen,'NEED IND OR JAX');assert.notEqual(p.one('.fbf-chalk').style.transform,`translate(${p.field.plan.chalk[0].x}px,${p.field.plan.chalk[0].y}px)`,'the old chalk is not moved: it fades')
  p.tick();assert.equal(p.attr('data-step'),'mid');assert.equal(p.all('.fbf-place')[0].textContent,'tied 2nd')
  p.tick();assert.equal(p.attr('data-step'),'land');assert.equal(p.one('.fbf-chalk').style.transform,`translate(${p.field.plan.chalk[0].x}px,${p.field.plan.chalk[0].y}px)`)
  p.tick();assert.deepEqual([p.attr('data-step'),p.attr('data-glide'),p.attr('data-tour')],['','off','pick']);assert.equal(p.all('.is-hit').length,0)
  assert.match(p.one('.fbf-card').seen,/^(DJS|D\.C\.)/,'whoever moved most lines comes first');assert.equal(p.field.plan.H,Math.max(before.H,p.field.plan.low))
  // Into the end zone: it opens, and lights up once.
  p.field.draw(FIRST);for(let i=0;i<4;i++)p.tick()
  assert.equal(p.attr('data-zone'),'open');assert.equal(p.attr('data-td'),'1');assert.equal(ballAt(p,0).className,'fbf-ball is-ez');assert.equal(p.all('.fbf-ball .fb')[p.field.plan.balls.findIndex(b=>b.id===0)].className,'fb is-gold')
  assert.match(p.one('.fbf-card').seen,/^DJS 1st/)
  // A touch ends a score being told where it stands, in the picture as it is.
  const more=JSON.parse(JSON.stringify(FIRST));more.strip[0].as=more.games[0].as=21
  p.field.draw(more);assert.equal(p.attr('data-step'),'game');assert.equal(p.one('.fbf-card').seen,'3rd 5:20 HOU scores HOU 21, IND 17');p.root.onpointerdown({target:p.one('.fbf-win')});assert.equal(p.attr('data-step'),'');assert.equal(p.attr('data-tour'),'rest')
  // A score that went down is a correction: the picture is put right, and nothing is told.
  p.field.draw(LEVEL);assert.equal(p.attr('data-step'),'');assert.equal(ballAt(p,0).className,'fbf-ball is-turf')
})
test('out of sight it is not laid out; when Home comes into sight it is simply there; the window decides its height, a score never',()=>{
  const p=page();p.world.width=0;p.field.draw(LIVE)
  assert.equal(p.field.plan,null);assert.equal(p.attr('data-tour'),'off');assert.equal(p.one('.fbf-answer').textContent,LIVE.answer,'its words are there for whoever reads the page')
  p.field.draw(LEVEL);assert.equal(p.attr('data-step'),'','a score nobody could see is not told')
  p.world.width=412;p.world.resize();assert.equal(p.field.plan.W,412);assert.equal(p.attr('data-glide'),'off');assert.equal(p.attr('data-tour'),'pick');assert.equal(p.all('.fbf-ball').length,4)
  // A phone held the other way, and letters made larger: measured again, laid out again, no motion.
  const H=p.field.plan.H;p.world.width=360;p.world.resize();assert.equal(p.field.plan.W,360);assert.equal(p.one('.fbf-win').style.height,p.field.plan.H+'px')
  p.world.letters=2;p.world.resize();assert.equal(p.field.plan.k,2);assert(parseFloat(p.one('.fbf-out').style.fontSize)<=13,'letters the browser enlarges are asked for smaller, and are still at least their own size')
  p.world.width=1080;p.world.letters=1;p.world.resize();assert.equal(p.field.plan.W,MOST)
  // A browser that cannot cut the picture to its window has no tour, and everything else.
  const old=page({clip:false});old.field.draw(LIVE);assert.equal(old.attr('data-tour'),'off');assert.equal(old.one('.fbf-pause').hidden,true);assert.equal(old.all('.fbf-ball').length,4)
  ballAt(old,0).click();assert.equal(old.attr('data-tour'),'show')
})
test('the strip crawls when the games do not fit, and wraps where nothing may move',()=>{
  const p=page();p.field.draw(SUNDAY)
  assert.equal(p.one('.fbf-strip').getAttribute('data-crawl'),'on');assert.equal(p.all('.fbf-run').length,2);assert.equal(p.all('.fbf-run')[1].getAttribute('aria-hidden'),'true');assert.equal(p.all('.fbf-run')[1].seen,p.all('.fbf-run')[0].seen)
  p.one('.fbf-pause').click();assert.equal(p.one('.fbf-strip').getAttribute('data-crawl'),'held')
  const calm=page({calm:true});calm.field.draw(SUNDAY);assert.equal(calm.one('.fbf-strip').getAttribute('data-crawl'),'wrap');assert.equal(calm.all('.fbf-run').length,1)
  const two=page();two.field.draw(LIVE);assert.equal(two.one('.fbf-strip').getAttribute('data-crawl'),'off')
  const pre=page();pre.field.draw({...PRE,stripLabel:'Next',strip:[{index:0,away:'DEN',home:'KC',as:null,hs:null,clock:'Thu 8:15 PM',bright:{away:true,home:true}}]});assert.equal(pre.one('.fbf-strip').seen,'Next DEN at KC Thu 8:15 PM')
  const done=page();done.field.draw(FINAL);assert.equal(done.one('.fbf-strip').hidden,true);assert.equal(done.one('.fbf-foot').children.length,0)
})
test('with a low battery or less data asked for nothing moves, no control offers to stop it, and every game on is there to read',()=>{
  const p=page();p.field.motion.saving=true;p.field.draw(SUNDAY);assert.deepEqual([p.attr('data-tour'),p.one('.fbf-pause').hidden,p.one('.fbf-strip').getAttribute('data-crawl'),p.all('.fbf-run').length],['off',true,'wrap',1])
  p.field.motion.saving=false;p.field.flow();assert.deepEqual([p.attr('data-tour'),p.one('.fbf-pause').hidden,p.one('.fbf-strip').getAttribute('data-crawl')],['pick',false,'on'])
})
test('two games that do not fit side by side on a small phone crawl too, and larger letters count',()=>{
  for(const [width,letters,want] of [[320,1,'on'],[412,1,'off'],[412,2,'on']]){const p=page({width});p.world.letters=letters;p.field.draw(LIVE);assert.equal(p.one('.fbf-strip').getAttribute('data-crawl'),want,width+' x'+letters)}
})
test('the end zone lights up once for a score; the card stands clear of the tabs, and clear of the ball it is about where nothing moves',()=>{
  const p=page();p.field.draw(LEVEL);p.tick();p.field.draw(FIRST);for(let i=0;i<4;i++)p.tick();assert.notEqual(p.attr('data-td'),null)
  p.one('.fbf-zone').fire?.('animationend');p.one('.fbf-zone').dispatchEvent?.({type:'animationend'});assert.equal(p.attr('data-td'),null,'and not again when Home comes back into sight')
  // The foot of the picture under the tabs: the card of a score is lifted over them, as the tour's is.
  const low=page({top:420});low.field.draw(LIVE);low.field.draw(LEVEL);assert.equal(low.attr('data-step'),'game');assert(parseFloat(low.root.style.getPropertyValue('--fbf-lift'))>0)
  const calm=page({calm:true});calm.field.draw(LIVE)
  for(const b of calm.field.plan.balls){ballAt(calm,b.id).click();const lift=parseFloat(calm.root.style.getPropertyValue('--fbf-lift'))||0,{H,card}=calm.field.plan,top=H-lift-card.h,foot=H-lift;assert.equal(calm.attr('data-tour'),'show');assert(b.y+b.h<=top+.5||b.y>=foot-.5,`${b.name}: the ball at ${b.y} to ${b.y+b.h}, the card at ${top} to ${foot}`);assert(top>=0)}
})
test('a ball says its words once, with one stop',()=>{
  const bare=page();bare.field.draw(made({started:true,state:'live',balls:[['D.C.',1,'',''],['JC',1,'','2nd']],answer:'No places yet.'}))
  for(const b of bare.all('.fbf-ball'))assert.doesNotMatch(b.getAttribute('aria-label'),/\.\.|Needs? .*Needs? /)
})
test('no long dash, and nothing animated but transform and opacity',async()=>{
  const {readFileSync}=await import('node:fs'),read=name=>readFileSync(new URL('./'+name,import.meta.url),'utf8')
  for(const name of ['football-field.js','football-field.css','football.js','football.css','football-field.test.mjs'])assert.equal(read(name).includes(String.fromCharCode(8212)),false,name)
  const css=read('football-field.css')+read('football.css')
  for(const m of css.matchAll(/transition:([^;}]+)/g))for(const part of m[1].split(/,(?![^(]*\))/))assert.match(part.trim(),/^(transform|opacity|none)\b/,m[0])
  for(const m of css.matchAll(/@keyframes [\w-]+\{((?:[^{}]*\{[^{}]*\})*)\}/g))for(const rule of m[1].matchAll(/\{([^}]*)\}/g))for(const decl of rule[1].split(';').filter(Boolean))assert.match(decl.trim(),/^(transform|opacity):/,m[0])
  assert.equal(/setTimeout|setInterval/.test(read('football-field.js')),false,'no timers: the browser keeps the time')
})
