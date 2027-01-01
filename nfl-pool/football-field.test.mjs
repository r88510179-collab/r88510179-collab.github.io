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
import {fieldPlan,fieldShot,ownCard,footballField,sansWidth,gothicSentence,MOST,ZOOM,LINE,PACE,RULE} from './football-field.js'
import {gothicWidth} from './parts.js'
import {TOUR,STEPS,CHECK} from './field-track.js'
import {face} from './test-support/font-width.mjs'

const {drawnAt}=await import('./football.js?v=1') // the copy the field itself uses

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

// ---- What must hold of a card over the whole field, as a score has: it never lies on first place, and it stands where a reader
// misses least: a football that can still win, what it needs and what they all need count, the bench hardly does, and the foot
// is left only for something that counts. What it does lie on is faded out before it comes up, with what belongs to it.
function missed(plan,under,keep,low){
  const gone=new Set(under.map(p=>p.key)),places=plan.balls.filter(b=>b.where!=='bench'&&b.place&&(gone.has('place:'+b.id)||gone.has('ball:'+b.id))).length
  for(const c of plan.chalk)if(c.ids.some(id=>gone.has('ball:'+id)))gone.add(c.key)
  return plan.balls.filter(b=>gone.has('ball:'+b.id)).reduce((sum,b)=>sum+(b.where==='bench'?.1:2.5)+(keep.includes(b.id)?.05:0),0)+Math.min(4.5,2*plan.chalk.filter(c=>gone.has(c.key)).length)+(gone.has('all:head')||gone.has('all:teams')?14:0)+.1*places+(plan.balls.some(b=>b.where!=='bench')&&plan.balls.every(b=>b.where==='bench'||gone.has('ball:'+b.id))?20:0)+(low?0:.5)
}
function over(plan,keep,line,why,out={}){
  const shot=fieldShot(plan,null,{...out,keep,high:ownCard(plan,line)}),H=plan.H,zone=plan.parts.filter(p=>p.key.startsWith('zone')||plan.zone.ids.some(id=>p.key==='ball:'+id)),{top=0,foot=0}=out
  const tall=ownCard(plan,line),lies=(p,y)=>p.y+p.h>y+.5&&(y===H-foot-tall||p.y<y+tall-.5),free=[]
  for(let y=H-foot-tall;y>=top-.5;y--)if(!zone.some(p=>lies(p,y)))free.push(y)
  const on=y=>missed(plan,plan.parts.filter(p=>lies(p,y)),keep,y===H-foot-tall),least=Math.min(...free.map(on))
  assert.equal(!shot,!free.length,why+': there is a card wherever there is room for one under first place');if(!shot)return null
  assert(shot.s===1&&!shot.x&&!shot.y&&shot.bright===null&&!shot.spot,why+' stands over the whole field')
  assert(!zone.some(p=>lies(p,shot.card.y)||shot.fade.includes(p.key)),`${why} leaves first place in sight`)
  assert(Math.abs(on(shot.card.y)-least)<.01,`${why} stands where the least is missed: ${on(shot.card.y)}, and ${least} is possible`)
  if(plan.seats.length&&plan.seats.every(id=>shot.cut.includes(id)))assert(shot.fade.includes('bench'),why+': the words of the bench go with the last ball on it')
  assert(shot.card.y>=top-.5&&shot.card.y+shot.card.h<=H-foot+.5&&shot.lift===H-shot.card.h-shot.card.y,why+' is whole in what can be seen')
  for(const p of plan.parts)if(lies(p,shot.card.y))assert(shot.fade.includes(p.key),`${why}: ${p.key} is out of the picture under it`)
  return shot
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
  // A score that moves nobody, some or all of them, on the whole field and where the tabs stand over its foot.
  for(const keep of [[],plan.balls.slice(0,2).map(b=>b.id),plan.balls.map(b=>b.id)])for(const foot of [0,40])over(plan,keep,'HOU 14, IND 17',`${why}: a score's card (${keep.length} balls move, ${foot} px hidden)`,{foot})
  // The camera.
  for(const s of view.stops){
    // What is about no ball and no place (the first kickoff, delayed scores) is said over the whole field.
    if(s.id==null&&s.key!=='first'){over(plan,plan.balls.map(b=>b.id),s.line,`${why}: the card of ${s.key}`);continue}
    const shot=fieldShot(plan,s.key==='first'?'first':s.id),room=H-plan.card.h
    assert(shot,why+': every stop can be shown: '+s.key)
    // A closer look never costs a ball that a look from further away would still show.
    const whole=(part,k)=>{const y=Math.min(0,Math.max(room-H*k,room/2-(shot.box.y+shot.box.h/2)*k));return part.y*k+y>=-.4&&(part.y+part.h)*k+y<=room+.4}
    for(const b of plan.balls)if(shot.cut.includes(b.id)&&s.id!==b.id)assert(!whole({y:b.y,h:b.place?b.place.y+b.place.h-b.y:b.h},1),`${why}: at the stop of ${s.key} ${b.name} is lost to the zoom`)
    assert(shot.s>=1&&shot.s<=ZOOM&&shot.x<=0&&shot.x>=W-W*shot.s-.11&&shot.y<=0&&shot.y>=room-H*shot.s-.11,`${why}: the camera stays on the picture ${JSON.stringify(shot)}`)
    const b=shot.box;assert(b.x*shot.s+shot.x>=-.6&&(b.x+b.w)*shot.s+shot.x<=W+.6&&b.y*shot.s+shot.y>=-.6&&(b.y+b.h)*shot.s+shot.y<=room+.6,why+': what the stop is about is whole, over its card')
    if(s.id!=null){const me=plan.balls.find(x=>x.id===s.id);assert(!shot.cut.includes(s.id)&&me.x>=b.x&&me.y>=b.y&&me.x+me.w<=b.x+b.w+.01&&me.y+me.h<=b.y+b.h+.01,why+': the ball of the stop is in the frame')}
    // What is not faded out for the stop is whole in the window, over the card; the ball of the stop and its place are never faded.
    for(const part of plan.parts)if(!shot.fade.includes(part.key))assert(part.x*shot.s+shot.x>=-.6&&(part.x+part.w)*shot.s+shot.x<=W+.6&&part.y*shot.s+shot.y>=-.6&&(part.y+part.h)*shot.s+shot.y<=room+.6,`${why}: ${part.key} would be cut at the stop of ${s.key}`)
    if(s.id!=null)assert(!shot.fade.includes('ball:'+s.id)&&!shot.fade.includes('place:'+s.id)&&shot.bright.join()===String(s.id),why+': the ball of the stop is there, and the only bright one')
    else assert.deepEqual(shot.bright,plan.zone.ids,why+': at first place the balls that are first are the bright ones')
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
test('a score never makes the field taller than the window has room for: what fits by itself fits after four other scores',()=>{
  let n=0,given=0
  for(const [W,room,k] of [[360,384,1],[360,384,.8],[412,431,1],[412,431,.8],[430,514,1],[320,380,1]])for(let seed=1;seed<=120;seed++){
    let keep=null
    for(let i=0;i<5;i++){
      const view=randomView(seed*31+i*7+W);if(!view.started||view.over)continue
      const opt={width:W,room,letters:k},alone=fieldPlan(view,opt),plan=fieldPlan(view,{...opt,...(keep||{})}),why=`week ${seed*31+i*7+W} at ${W} x${k}, score ${i}`
      if(alone.H<=room){assert(plan.H<=room,`${why}: ${plan.H} px where the window has ${room}`);n++}
      hold(view,plan,why);given+=!!keep&&plan.n<keep.lines
      keep={height:plan.H,lines:plan.n,order:plan.order,bench:plan.seats,card:plan.card.h,tight:plan.tight,floor:plan.bench?plan.bench.h:keep?.floor||0}
    }
  }
  assert(n>2000&&given>20,`${n} ${given}`)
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
  const tall=fieldPlan(SUNDAY,{width:412,room:536});assert.equal(tall.H,536);{const low=fieldPlan(SUNDAY,{width:412,room:200});assert(low.H===low.low&&low.low<tall.low&&low.tight===.76,'as low as it can be, drawn smaller')};assert.equal(fieldPlan(SUNDAY,{width:412,room:2000}).H,tall.high)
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
test('neither face is ever counted narrower than it is',()=>{
  const sans=face('public-sans'),display=face('league-gothic')
  for(const text of ['All four can still win it.','D.C. and DJS are tied for first for now.','Bartholomew is in first for now.','Too close to say for JC and Thaddeus.','Everyone starts level.']){const real=display.width(text,40,{spacing:.01}),counted=gothicSentence(text,40,.01);assert(counted>=real&&counted<=real*1.03,`${text} ${counted} ${real}`)}
  for(const text of ['Can’t reach first this week','tied 141st','No picks this week','11–3, 2 wins behind first. Can still finish first.','Kickoff Thu 8:15 PM.'])assert(sansWidth(text,13)>=sans.width(text,13,{weight:600}),text)
})

// ---- The page part, on a stand-in for a page: a window that says what the device wishes, boxes with sizes, and the
// browser's own animation clock as a list of animations a test ends by hand.
// ---- The page part, on a stand-in for a page: a window that says what the device wishes, boxes with sizes, letters
// that are drawn as large as the stand-in's phone draws them, and the browser's own animation clock as a list of
// animations which a test ends in the order of their times.
//   width: how wide the field's own box is (the ruler). winWidth: what the window of the picture says of itself, where a
//   test wants that to differ (it did, once, and the picture followed it). em: how large an em of 100 px is drawn.
//   glyph: how large letters are drawn (.8 on a phone with small text). fonts: whether the page's own faces have loaded;
//   until they have, a wider face is drawn.
const GOTHIC=face('league-gothic'),SANS=face('public-sans'),FALLBACK=1.3
function page({width=412,height=780,calm=false,clip=true,top=136,glyph=1,em=1,fonts=true}={}){
  const doc=makeDocument(),proto=Object.getPrototypeOf(doc.createElement('i')),world={calm,width,height,clocks:[],listeners:{},observed:[],t:0,glyph,em,fonts,font:{}}
  if(!proto.animate){
    proto.animate=function(frames,how){const w=this.ownerDocument.world,gone=()=>{const i=w.clocks.indexOf(a);if(i>=0)w.clocks.splice(i,1)},a={duration:how.duration,end:w.t+how.duration,node:this,cancel(){gone()},finish(){gone();a.onfinish?.()}};w.clocks.push(a);return a}
    proto.getBoundingClientRect=function(){
      const w=this.ownerDocument.world,c=this.className
      if(c==='fbf-probe')return{width:100*w.em}
      if(c==='fbf-rule is-display')return{width:GOTHIC.width(this.text,100)*w.glyph*(w.fonts?1:FALLBACK)}
      if(c==='fbf-rule is-small')return{width:GOTHIC.width(this.text,12)*w.glyph*(w.little||1)*(w.fonts?1:FALLBACK)}
      if(c==='fbf-rule is-text')return{width:SANS.width(this.text,100,{weight:600})*w.glyph*(w.fonts?1:1.02)}
      return c==='fbf-win'?{top:w.top,left:0,width:w.winWidth??w.width,height:parseFloat(this.style.height)||0,bottom:w.top+(parseFloat(this.style.height)||0)}:c==='bottom-nav'?{top:w.height-56,bottom:w.height,height:56}:{top:0,width:0,height:0,bottom:0}}
    Object.defineProperty(proto,'offsetHeight',{get(){return this.className==='fbf-strip'?(this.hidden?0:44):this.className==='fbf-foot'?(this.children.length?14+22*this.children.length:0):0}})
    Object.defineProperty(proto,'clientWidth',{get(){const w=this.ownerDocument.world;return this.className==='fbf-win'?w.winWidth??w.width:this.className==='fbf-top'?Math.min(w.width,MOST)-(w.width>640?0:32):w.width}})
  }
  world.top=top;doc.world=world;doc.hidden=false;doc.documentElement.clientHeight=height
  doc.fonts={ready:{then(f){world.font.ready=f;return{catch(){}}}},addEventListener(type,f){world.font[type]=f}}
  const nav=doc.createElement('nav');nav.className='bottom-nav'
  doc.defaultView={innerHeight:height,scrollY:0,performance:{now:()=>world.t},CSS:{supports:(k,v)=>clip&&k==='overflow'&&v==='clip'},
    matchMedia:q=>({matches:/reduce/.test(q)?world.calm:false,addEventListener(type,f){(world.listeners[q]||=[]).push(f)}}),
    addEventListener(type,f){(world.listeners[type]||=[]).push(f)},ResizeObserver:class{constructor(f){world.resize=f}observe(node){world.observed.push(node)}},IntersectionObserver:class{constructor(f){world.seen=f}observe(){}}}
  const field=footballField(doc,{covers:()=>[nav]});doc.documentElement.append(field.root)
  const one=sel=>field.root.querySelector(sel),all=sel=>field.root.querySelectorAll(sel)
  // Time passes until the next animation of nothing is over, and it ends, as the browser would end it.
  const tick=()=>{const a=world.clocks.slice().sort((x,y)=>x.end-y.end)[0];assert(a,'something is being timed');world.t=Math.max(world.t,a.end);a.finish();return a.duration}
  const attr=k=>field.root.getAttribute(k)
  // Beats pass until the field says this of itself (data-tour, and whatever else is asked).
  const api={doc,world,field,root:field.root,one,all,tick,attr,wait:ms=>{world.t+=ms}}
  api.until=(tour,more={})=>{for(let i=0;i<80;i++){if(attr('data-tour')===tour&&Object.entries(more).every(([k,v])=>attr('data-'+k)===v))return;api.tick()}assert.fail('the field never came to '+tour+' '+JSON.stringify(more)+': it is at '+attr('data-tour'))}
  return api
}
const ballAt=(p,id)=>p.one('[data-part="ball:'+id+'"]')
const {readFileSync}=await import('node:fs'),read=name=>readFileSync(new URL('./'+name,import.meta.url),'utf8')
const SHEET=read('football-field.css'),BALL_SHEET=read('football.css')
// How long the sheet's own fades take, read from the sheet: the card's, and that of everything that can be faded out.
const seconds=rule=>Math.max(...[...rule.matchAll(/(?:^|[\s,:])(\.?\d+(?:\.\d+)?)s\b/g)].map(m=>1000*m[1]))
const CARD_MS=seconds(/\n\.fbf-card\{transition:([^}]+)\}/.exec(SHEET)[1]),FADE_MS=seconds(/\.fbf :is\(\.fbf-ball,[^)]*\)\{transition:([^}]+)\}/.exec(SHEET)[1])

// ---- The eye: it looks at the page after everything that happens and holds it to the rules of the tour, from what the
// page really shows (the marks on the root, the classes on each part) and never from the plan's own word for it.
//   the card is not seen while the camera moves, and its words change only while it is out of sight
//   whatever is faded out was gone before the camera left or the card came up, and comes back only when the camera is
//     home and the card is gone
//   everything that is not faded out is whole in the window at both ends of a move and on the way, and clear of the card
//   while a card of a stop is up, or light is on a ball, the words are that ball's and it is the only bright one
function eye(p,view){
  // Where less motion is asked for nothing fades: it is there or it is not.
  const FADE=p.world.calm?0:FADE_MS,CARD=p.world.calm?0:CARD_MS
  const log={move:{to:-1e9},cardGone:-1e9,since:new Map(),back:new Map(),prev:null,shown:null,seen:{moves:0,cards:0,fades:0}}
  // 'off' draws without a transition: from there on nothing is on its way, and what follows starts from the whole field.
  const mark=p.root.setAttribute;p.root.setAttribute=function(k,v){if(k==='data-tour'&&v==='off'){log.move={to:-1e9};log.cardGone=-1e9;log.prev=null;log.since.clear()}return mark.call(this,k,v)}
  const look=()=>{
    const r=p.root,cut=new Set(),dim=new Set(),there=new Set()
    for(const n of p.all('[data-part]')){const k=n.getAttribute('data-part');if(n.hidden)continue;there.add(k);if(/\bis-cut\b/.test(n.className))cut.add(k);if(/\bis-dim\b/.test(n.className))dim.add(k)}
    const away=r.getAttribute('data-cam')==='away',num=k=>parseFloat(r.style[k])||0
    return{lie:p.all('.fbf-ball').map(b=>b.style.transform).join('|'),t:p.world.t,tour:r.getAttribute('data-tour'),step:r.getAttribute('data-step'),cam:r.getAttribute('data-cam'),card:r.getAttribute('data-card'),cut,dim,there,words:p.one('.fbf-card').seen,
      at:away?{x:num('--fbf-x'),y:num('--fbf-y'),s:num('--fbf-s')||1}:{x:0,y:0,s:1},lift:num('--fbf-lift'),tall:num('--fbf-card'),T:num('--fbf-t')}
  }
  function see(why=''){
    const now=look(),prev=log.prev,t=now.t
    // The picture the page shows: the plan's, but for the time a score is being said, when it still stands as it was.
    if(now.step!=='game'||!log.shown)log.shown=p.field.plan
    const plan=log.shown;log.prev=now
    if(!plan||now.tour==='off'){log.since.clear();log.move={to:-1e9};log.cardGone=-1e9;return now}
    const {W,H}=plan,foot=Math.max(0,p.world.top+H-(p.world.height-56)),cardTop=H-now.lift-now.tall,say=`${why} at ${t} ms, ${now.tour}`
    const visible=plan.parts.filter(q=>now.there.has(q.key)&&!now.cut.has(q.key))
    for(const k of now.cut)if(!prev?.cut.has(k)){log.since.set(k,t);log.seen.fades++}
    if(prev)for(const k of prev.cut)if(!now.cut.has(k)){
      log.since.delete(k);log.back.set(k,t);if(p.world.calm)continue
      assert(now.cam==='home'&&t>=log.move.to,`${say}: ${k} comes back while the camera is away or on its way`)
      assert(now.card==='down'&&t>=log.cardGone,`${say}: ${k} comes back while the card is still seen`)
    }
    // What the picture shows changes only while it is whole on the screen.
    if(prev&&prev.lie!==now.lie)assert(now.cam==='home'&&t>=log.move.to,`${say}: the balls go somewhere else under a camera that is away`)
    const gone=()=>{for(const k of now.cut)assert(t-log.since.get(k)>=FADE,`${say}: ${k} is still fading`)}
    if(prev&&prev.card!==now.card){
      if(now.card==='up'){assert(t>=log.move.to,`${say}: the card comes up while the camera moves`);gone();log.seen.cards++}
      else log.cardGone=t+CARD
    }
    if(prev&&prev.words!==now.words)assert(now.card==='down'&&t>=log.cardGone||p.world.calm,`${say}: the card's words change in sight, from "${prev.words}" to "${now.words}"`)
    if(prev&&(prev.cam!==now.cam||JSON.stringify(prev.at)!==JSON.stringify(now.at))){
      assert(now.T>0&&prev.cam!==now.cam,`${say}: the camera has a time and one move`)
      assert(now.card==='down'&&t>=log.cardGone,`${say}: the camera moves while the card is seen`)
      assert(t>=log.move.to||JSON.stringify(now.at)===log.move.from,`${say}: the camera turns round only after it has arrived, or goes straight back the way it came`)
      gone();log.seen.moves++
      // Whole at both ends and on the way: inside the window's own edges, and at the far end over the card too.
      for(const part of visible)for(const f of [0,.25,.5,.75,1]){
        const x=prev.at.x+(now.at.x-prev.at.x)*f,y=prev.at.y+(now.at.y-prev.at.y)*f,s=prev.at.s+(now.at.s-prev.at.s)*f
        assert(part.x*s+x>=-.6&&(part.x+part.w)*s+x<=W+.6&&part.y*s+y>=-.6&&(part.y+part.h)*s+y<=H+.6,`${say}: ${part.key} is cut by the window ${f} of the way`)
      }
      log.move={to:t+now.T,from:JSON.stringify(prev.at)}
    }
    if(now.cam==='away')for(const part of visible){
      const {x,y,s}=now.at
      assert(part.x*s+x>=-.6&&(part.x+part.w)*s+x<=W+.6&&part.y*s+y>=-.6&&(part.y+part.h)*s+y<=cardTop+.6,`${say}: ${part.key} is not whole over the card at the stop: ${JSON.stringify(part)} ${JSON.stringify(now.at)} card ${cardTop}`)
    }
    if(now.card==='up'){
      assert(cardTop>=-.6&&cardTop+now.tall<=H-foot+.6&&now.tall>60,`${say}: the card is in the window`)
      for(const part of visible){const y0=part.y*now.at.s+now.at.y,y1=(part.y+part.h)*now.at.s+now.at.y;assert(y1<=cardTop+.6||y0>=cardTop+now.tall-.6,`${say}: the card lies over ${part.key}`)}
    }
    // The ground under it all, wherever the camera is: turf down to the window's foot, and over it the bench, for as long as
    // anybody or anything is to be seen on it. An empty bench would be a dark patch under the turf.
    if(p.attr('data-glide')!=='on'){
      const box=p.one('.fbf-bench'),down=(H-now.at.y)/now.at.s,bands=p.all('.fbf-band').map(n=>parseFloat(/,(-?[\d.]+)px/.exec(n.style.transform)[1])+parseFloat(n.style.height)),sat=plan.balls.some(b=>b.where==='bench')
      assert.equal(/is-none/.test(box.className),!sat,`${say}: the bench is there for whoever sits on it, and only then`)
      assert(Math.max(...bands)>=down-.6,`${say}: the turf ends over the foot of the window`)
      const seated=plan.parts.filter(q=>q.key==='bench'||plan.balls.some(b=>b.where==='bench'&&q.key==='ball:'+b.id))
      assert.equal(/is-bare/.test(box.className),sat&&seated.every(q=>now.cut.has(q.key)),`${say}: the bench is seen with whoever is seen on it, and only then`);if(/is-bare/.test(box.className))log.seen.bare=(log.seen.bare||0)+1
    }
    // The words and the light. A card of a score names no ball, and dims none.
    const lit=[...now.dim].some(k=>k.startsWith('ball:')),bright=plan.balls.filter(b=>!now.dim.has('ball:'+b.id)).map(b=>b.id).sort()
    for(const b of plan.balls)assert.equal(now.dim.has('place:'+b.id)&&!!b.place,now.dim.has('ball:'+b.id)&&!!b.place,`${say}: a place is as bright as its ball`)
    if(now.step==='game'){
      if(now.card==='up'){
        assert(!lit,`${say}: nobody is singled out while a score is said`)
        for(const k of now.cut)assert(!k.startsWith('zone'),`${say}: first place stays in sight while a score is said`)
      }
    }
    // A ball travels only once it is there to be seen again, wherever the card lay (over(), above, says where that may be).
    else if(now.step==='move'&&prev?.step==='game')for(const b of plan.balls)assert(!now.cut.has('ball:'+b.id)&&t-(log.back.get('ball:'+b.id)??-1e9)>=FADE,`${say}: ${b.name} travels before it is back in sight`)
    else if(now.card==='up'||lit||now.cam==='away'){
      const stop=view().stops.find(s=>[s.name,s.fact,s.line].join(' ').replaceAll('\u2060','').replace(/\s+/g,' ').trim()===now.words)
      assert(stop,`${say}: the card holds a stop's own words: "${now.words}"`)
      // Words about nobody and no place stand over the whole field, and every ball is as bright as ever.
      const want=(stop.id!=null?[stop.id]:stop.key==='first'?plan.zone.ids.slice():plan.balls.map(b=>b.id)).sort()
      assert.deepEqual(bright,want,`${say}: the words are ${stop.name}'s, and the bright balls are ${bright}`)
      if(stop.id!=null||stop.key==='first')for(const id of want)assert(!now.cut.has('ball:'+id)&&!now.cut.has('place:'+id),`${say}: the ball the words name is there`)
    }
    return now
  }
  return{see,log}
}
// A page with an eye on it: every tick is looked at.
function watched(view,options){
  const p=page(options);let shown=view
  const e=eye(p,()=>shown),tick=p.tick
  p.see=e.see;p.log=e.log
  p.tick=()=>{const d=tick();e.see('after a beat of '+d);return d}
  p.draw=v=>{shown=v;p.field.draw(v);e.see('after a new view')}
  p.does=(what,f)=>{f();return e.see('after '+what)}
  p.draw(view)
  return p
}

test('what Home is given: the answer with Pause, the field, the strip that leads to Games, the sentences',()=>{
  const p=page();assert.equal(p.root.hidden,true,'nothing to show until there is a view')
  p.field.draw(LIVE)
  assert.deepEqual(p.root.children.map(n=>n.className),['fbf-ruler','fbf-top','fbf-win','fbf-strip','fbf-foot','pc-sr','fbf-probe']);assert.equal(p.root.tag,'section');assert.equal(p.root.hidden,false)
  assert.equal(p.one('.fbf-answer').tag,'h2');assert.equal(p.one('.fbf-answer').textContent,LIVE.answer);assert.equal(p.one('.fbf-top').children[1],p.one('.fbf-pause'))
  const strip=p.one('.fbf-strip');assert.deepEqual([strip.tag,strip.href,strip.getAttribute('data-view-target')],['a','./?view=games','games'])
  assert.equal(strip.seen,'HOU 14 IND 10 3rd 9:12 JAX 20 TEN 24 3rd 9:12');assert.match(strip.getAttribute('aria-label'),/^Games\. HOU 14, IND 10, 3rd 9:12\. JAX 20/)
  assert.deepEqual(p.all('.fbf-game b').map(b=>b.className),['fbf-team','fbf-team is-on','fbf-team is-on','fbf-team'],'a team somebody still in it needs is bright')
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
  // The first glance is the whole field, left alone: the camera is home, no card, nobody dimmed, nothing faded.
  assert.deepEqual([p.attr('data-tour'),p.attr('data-cam'),p.attr('data-card'),p.attr('data-mark'),p.all('.is-dim').length,p.all('.is-cut').length],['rest','home','down','off',0,0])
  // Every part the plan names is on the page under that name, and the probe's words are there only while they are measured.
  for(const part of plan.parts)assert(p.one('[data-part="'+part.key+'"]'),part.key);assert.deepEqual(p.all('.fbf-rule').map(n=>n.textContent),['','',''])
})
test('the same view again touches nothing; no view hides it',()=>{
  const p=page();p.field.draw(LIVE);const work=p.doc.work
  p.field.draw(JSON.parse(JSON.stringify(LIVE)));assert.equal(p.doc.work,work)
  p.field.draw(null);assert.equal(p.root.hidden,true);assert.equal(p.attr('data-tour'),'off');assert.equal(p.world.clocks.length,0,'nothing is timed for a field that is not there')
  p.field.draw(LIVE);assert.equal(p.root.hidden,false);assert.equal(p.attr('data-tour'),'rest')
})
test('the tour: the whole field first, then first place and the four, gently, with the time on the browser’s own clock',()=>{
  const p=watched(LIVE)
  assert(ZOOM<=1.35,'the camera never goes close');assert(CARD_MS>0&&FADE_MS>0&&PACE.lower>=CARD_MS&&PACE.fade>=FADE_MS&&Math.min(PACE.light,PACE.go,PACE.back)>=FADE_MS,'every beat is longer than the fades it waits for')
  assert.equal(p.one('.fbf-pause').hidden,false);assert.deepEqual([p.attr('data-tour'),p.world.clocks.length],['rest',1])
  // A stop, beat by beat: what the root says of itself, and how long each lasts.
  const beats=[];for(let i=0;i<12;i++)beats.push([p.tick(),p.attr('data-tour'),p.attr('data-cam'),p.attr('data-card'),p.attr('data-mark')].join(' '))
  assert.deepEqual(beats,[// First place: the whole field is the right view of it, everybody on the turf in sight, so the camera stays where it is.
    `${PACE.look} pick home down on`,`${PACE.light} pick home down on`,`${PACE.fade} hold home up on`,`${PACE.hold} back home down on`,`${PACE.lower} back home down off`,
    // DJS: the camera goes there and comes back.
    `${PACE.lower} pick home down on`,`${PACE.light} pick home down on`,`${PACE.fade} go away down on`,`${PACE.go} hold away up on`,`${PACE.hold} back away down on`,`${PACE.lower} back home down off`,`${PACE.back} pick home down on`])
  assert.equal(p.one('.fbf-card').seen,'D.C. 15th 10–4, 2 wins behind first. Can still finish first.','the next stop is the next ball');assert.equal(p.world.clocks.length,1,'one animation of nothing runs, and no script')
  // The camera is one transform, set before anything moves, and its time is the beat's.
  p.until('go');const shot=fieldShot(p.field.plan,1,{top:0,foot:0});assert.deepEqual([p.root.style['--fbf-x'],p.root.style['--fbf-y'],p.root.style['--fbf-s'],p.root.style['--fbf-t']],[shot.x+'px',shot.y+'px',String(shot.s),PACE.go+'ms'])
  assert(shot.s>1&&shot.s<=ZOOM)
  // Only D.C. is bright: DJS beside it is dimmed with its place, and what the close-up would cut is gone.
  assert.deepEqual(p.all('.fbf-ball').map(b=>b.className.split(' ').sort().join(' ')),['fbf-ball is-dim is-turf','fbf-ball is-turf','fbf-ball is-bench is-cut is-dim','fbf-ball is-bench is-cut is-dim'])
  assert.deepEqual([...new Set(p.all('.is-cut').map(n=>n.getAttribute('data-part')))].sort(),shot.fade.slice().sort());assert(shot.fade.includes('bench')&&shot.fade.includes('number:1'))
  p.until('hold');assert.equal(p.root.style['--fbf-hold'],PACE.hold+'ms')
  // The bench is a stop like any other, at the bench.
  p.until('hold',{mark:'bench'});assert.match(p.one('.fbf-card').seen,/^JC tied 34th/);assert.deepEqual(p.all('.fbf-ball').filter(b=>!/is-dim|is-cut/.test(b.className)).map(b=>b.getAttribute('data-part')),['ball:2'])
  // After the last stop the whole field is left alone again, and then the first stop comes round.
  p.until('hold',{mark:'bench'});p.tick();p.until('rest');assert.deepEqual([p.all('.is-cut').length,p.all('.is-dim').length,p.attr('data-cam'),p.attr('data-card')],[0,0,'home','down'])
  assert.deepEqual([p.tick(),p.attr('data-tour')],[PACE.look,'pick']);assert.match(p.one('.fbf-card').seen,/^field-0147 1st/)
  // Pause brings the camera home the way it always goes, and then everything stands until Play, which goes on with the next stop.
  p.until('hold',{cam:'away'});p.does('Pause',()=>p.one('.fbf-pause').click());assert.deepEqual([p.attr('data-tour'),p.attr('data-card'),p.attr('data-cam')],['held','down','away']);assert.equal(p.field.motion.paused,true);assert.equal(p.one('.fbf-pause').getAttribute('aria-label'),'Play the field’s motion')
  assert.deepEqual([p.tick(),p.attr('data-cam'),p.tick(),p.attr('data-tour'),p.world.clocks.length,p.all('.is-cut').length],[PACE.lower,'home',PACE.back,'held',0,0])
  p.does('Play',()=>p.one('.fbf-pause').click());assert.equal(p.attr('data-tour'),'pick');assert.match(p.one('.fbf-card').seen,/^D\.C\./)
  // A touch brings the camera home, its card down first, and leaves the picture alone for fifteen seconds.
  p.until('hold');p.does('a touch',()=>p.root.onpointerdown({target:p.one('.fbf-win')}));assert.deepEqual([p.attr('data-tour'),p.attr('data-card'),p.attr('data-cam')],['home','down','away'])
  assert.deepEqual([p.tick(),p.tick(),p.attr('data-tour'),p.tick(),p.attr('data-tour')],[PACE.lower,PACE.back,'rest',TOUR.rest,'pick'])
  // Scrolled out of sight, or on a page that is hidden, nothing runs.
  p.does('scrolled away',()=>p.world.seen([{isIntersecting:false}]));assert.equal(p.attr('data-tour'),'off');assert.equal(p.world.clocks.length,0);p.does('back in sight',()=>p.world.seen([{isIntersecting:true}]));assert.equal(p.attr('data-tour'),'rest')
  p.doc.hidden=true;p.doc.dispatchEvent({type:'visibilitychange'});assert.equal(p.attr('data-tour'),'off')
  assert(p.log.seen.moves>10&&p.log.seen.cards>5&&p.log.seen.fades>20&&p.log.seen.bare>5,JSON.stringify(p.log.seen))
})
test('a ball is pressed: light on it, the camera goes to it, and then its words come up and stay; pressed elsewhere, they go',()=>{
  const p=watched(LIVE)
  p.does('a press',()=>ballAt(p,1).click());assert.deepEqual([p.attr('data-tour'),p.attr('data-card'),p.attr('data-cam')],['show','down','home']);assert.match(p.one('.fbf-card').seen,/^D\.C\. 15th/);assert.equal(ballAt(p,1).getAttribute('aria-pressed'),'true')
  assert.equal(p.root.style['--fbf-s'],String(fieldShot(p.field.plan,1).s))
  assert.deepEqual([p.tick(),p.attr('data-cam'),p.attr('data-card'),p.tick(),p.attr('data-card'),p.attr('data-tour')],[PACE.lower,'away','down',PACE.back,'up','show'])
  p.does('a touch',()=>p.root.onpointerdown({target:p.one('.fbf-win')}));assert.equal(p.attr('data-tour'),'home');assert.equal(ballAt(p,1).getAttribute('aria-pressed'),'false')
  p.until('rest');assert.equal(p.all('.is-cut').length,0)
  // Pressed while the camera is at another stop: home first, the card down before it, and then to the ball.
  p.until('hold');p.does('a press at a stop',()=>ballAt(p,3).click());assert.deepEqual([p.attr('data-tour'),ballAt(p,3).getAttribute('aria-pressed')],['home','true']);assert.doesNotMatch(p.one('.fbf-card').seen,/^Thaddeus/,'the words wait until the card is out of sight')
  p.until('show',{card:'up'});assert.match(p.one('.fbf-card').seen,/^Thaddeus tied 58th/);assert.equal(p.attr('data-mark'),'bench')
  // The same ball again puts its words away; after fifteen seconds they go by themselves.
  p.does('the same ball again',()=>ballAt(p,3).click());assert.equal(ballAt(p,3).getAttribute('aria-pressed'),'false');p.until('rest')
  p.does('a press',()=>ballAt(p,0).click());p.until('show',{card:'up'});assert.equal(p.tick(),TOUR.rest);assert.equal(p.attr('data-tour'),'home');p.until('rest');assert.equal(ballAt(p,0).getAttribute('aria-pressed'),'false')
})
test('less motion: no tour, no camera, no Pause; a press brings the words alone; a score leaves chalk where the balls were',()=>{
  const p=watched(LIVE,{calm:true})
  assert.equal(p.attr('data-tour'),'off');assert.equal(p.one('.fbf-pause').hidden,true);assert.equal(p.world.clocks.length,0)
  p.does('a press',()=>ballAt(p,0).click());assert.deepEqual([p.attr('data-tour'),p.attr('data-card'),p.attr('data-cam')],['show','up','home']);assert.deepEqual([p.root.style['--fbf-x'],p.root.style['--fbf-s']],['0px','1']);assert.equal(p.world.clocks.length,0)
  p.does('the same ball',()=>ballAt(p,0).click());assert.deepEqual([p.attr('data-tour'),p.attr('data-card'),p.all('.is-cut').length],['off','down',0])
  const before=p.field.plan;p.draw(LEVEL)
  assert.equal(p.attr('data-step'),'');assert.equal(ballAt(p,0).style.transform,`translate(${p.field.plan.balls.find(b=>b.id===0).x}px,${p.field.plan.balls.find(b=>b.id===0).y}px)`,'the balls are at their new places at once')
  assert.equal(p.all('.fbf-was path').filter(n=>n.getAttribute('transform')).length,2,'a dashed outline where each ball that moved was');assert.equal(p.all('.fbf-was path').length,4,'and the way they came: a line and its tip')
  assert.deepEqual(p.field.plan.seats,[2,3],'on the bench they keep their seats')
  assert.deepEqual(p.all('.fbf-game b').map(b=>b.className),['fbf-team','fbf-team is-on is-hit','fbf-team is-on','fbf-team'],'the score’s cell stands inverted')
  assert.equal(p.root.querySelectorAll('.pc-sr')[1].textContent,'IND scores. DJS, tied 2nd. D.C., 10th. Thaddeus, tied 24th.')
  assert.deepEqual([p.tick(),p.all('.fbf-was path').length,p.all('.is-hit').length],[TOUR.rest,0,0],'for fifteen seconds')
  assert.equal(p.field.plan.H,Math.max(before.H,p.field.plan.low),'nothing around the field moved')
})
test('a score: the score is said on a card over the whole field, the card goes, the balls travel, and the tour goes on with whoever moved most',()=>{
  const p=watched(LIVE);p.until('pick')
  const before=p.field.plan,was=ballAt(p,0).style.transform
  p.draw(LEVEL)
  assert.deepEqual([p.attr('data-tour'),p.attr('data-step'),p.field.step,p.attr('data-cam')],['wait','game','game','home']);assert.equal(p.one('.fbf-card').seen,'3rd 6:48 IND scores HOU 14, IND 17')
  assert.equal(ballAt(p,0).style.transform,was,'the picture stands as it was while the score is read');assert.equal(p.one('.fbf-answer').textContent,LEVEL.answer);assert.equal(p.all('.is-hit').length,1)
  // What lies under the card goes first, then the card comes up, clear of the two balls that are about to move.
  const told=fieldShot(before,null,{keep:[0,1],high:ownCard(before,'HOU 14, IND 17')});assert.deepEqual([p.attr('data-card'),[...new Set(p.all('.is-cut').map(n=>n.getAttribute('data-part')))].sort()],['down',told.fade.slice().sort()]);assert(told.fade.length>0&&!told.fade.some(k=>/:(0|1)$/.test(k)&&/^(ball|place)/.test(k)))
  assert.deepEqual([p.tick(),p.attr('data-card'),p.attr('data-step'),p.root.style['--fbf-lift']],[PACE.fade,'up','game',told.lift+'px'])
  assert.deepEqual([p.tick(),p.attr('data-card'),p.attr('data-step')],[PACE.news,'down','game']);assert(PACE.news-CARD_MS>=2400,'a score stands long enough to be read')
  assert.deepEqual([p.tick(),p.attr('data-step'),p.attr('data-card'),p.all('.is-cut').length],[PACE.lower,'game','down',0],'the balls that lay under the card come back before any ball goes')
  assert.deepEqual([p.tick(),p.attr('data-step'),p.attr('data-glide'),p.all('.is-cut').map(n=>n.getAttribute('data-part'))],[PACE.lower,'move','on',['place:0','place:1']],'the places of the balls that move are out of sight while they move')
  const now=p.field.plan.balls.find(b=>b.id===0);assert.equal(ballAt(p,0).style.transform,`translate(${now.x}px,${now.y}px)`);assert.deepEqual(p.all('.fbf-place').map(n=>n.textContent)[0],'tied 5th','places change midway')
  assert.equal(p.one('.fbf-chalk').seen,'NEED IND OR JAX');assert.notEqual(p.one('.fbf-chalk').style.transform,`translate(${p.field.plan.chalk[0].x}px,${p.field.plan.chalk[0].y}px)`,'the old chalk is not moved: it fades')
  p.tick();assert.equal(p.attr('data-step'),'mid');assert.equal(p.all('.fbf-place')[0].textContent,'tied 2nd');assert.equal(p.all('.is-cut').length,0)
  p.tick();assert.equal(p.attr('data-step'),'land');assert.equal(p.one('.fbf-chalk').style.transform,`translate(${p.field.plan.chalk[0].x}px,${p.field.plan.chalk[0].y}px)`)
  p.tick();assert.deepEqual([p.attr('data-step'),p.attr('data-glide'),p.attr('data-tour')],['','off','pick']);assert.equal(p.all('.is-hit').length,0)
  assert.match(p.one('.fbf-card').seen,/^(DJS|D\.C\.)/,'whoever moved most lines comes first');assert.equal(p.field.plan.H,Math.max(before.H,p.field.plan.low))
  // Into the end zone: it opens, and lights up once.
  // The answer over the picture and the sentences under it change as the balls arrive, never while the picture is the old one.
  const told0=p.one('.fbf-answer').textContent;assert.notEqual(FIRST.answer,told0);p.draw(FIRST);const foot=()=>p.all('.fbf-says').map(n=>n.textContent.replace(/\u2060/g,''))
  for(;p.attr('data-step')!=='mid';p.tick())assert.deepEqual([p.one('.fbf-answer').textContent,foot().length>0&&foot().join()===FIRST.foot.join()&&LEVEL.foot.join()!==FIRST.foot.join()],[told0,false],'the words wait for the picture, at '+p.attr('data-step'))
  assert.deepEqual([p.one('.fbf-answer').textContent,foot()],[FIRST.answer,FIRST.foot]);p.until('pick')
  assert.equal(p.attr('data-zone'),'open');assert.equal(p.attr('data-td'),'1');assert.equal(ballAt(p,0).className,'fbf-ball is-ez');assert.equal(ballAt(p,0).querySelector('.fb').className,'fb is-gold')
  assert.match(p.one('.fbf-card').seen,/^DJS 1st/)
  // A touch ends a score being told where it stands, in the picture as it is: the card goes down, and then the picture is theirs.
  const more=JSON.parse(JSON.stringify(FIRST));more.strip[0].as=more.games[0].as=21
  p.draw(more);assert.equal(p.attr('data-step'),'game');assert.equal(p.one('.fbf-card').seen,'3rd 5:20 HOU scores HOU 21, IND 17');p.tick();assert.equal(p.attr('data-card'),'up')
  p.does('a touch',()=>p.root.onpointerdown({target:p.one('.fbf-win')}));assert.deepEqual([p.attr('data-step'),p.attr('data-tour'),p.attr('data-card')],['','home','down']);p.until('rest');assert.equal(p.all('.is-cut').length,0)
  // On a phone where the card at the foot would lie on a ball that can still win, it stands over them.
  let lifted=0
  const SCORED=JSON.parse(JSON.stringify(SUNDAY));SCORED.strip[0].as=SCORED.games[0].as=20
  for(const [from,to] of [[LIVE,LEVEL],[SUNDAY,SCORED]])for(const options of [{height:655,glyph:.8},{height:600},{width:320,height:640,glyph:.8},{width:360,height:640,glyph:1.3},{width:360,height:640}]){
    const q=watched(from,options);q.until('hold');q.draw(to);q.until('wait',{card:'up'});const lift=parseFloat(q.root.style['--fbf-lift'])
    if(lift>0&&!/is-low/.test(q.one('.fbf-card').className))lifted++
    q.until('pick')
  }
  assert(lifted>0,'lifted, and not sliding over what stands under it')
  // A score that went down is a correction: the picture is put right, and nothing is told.
  p.draw(LEVEL);assert.equal(p.attr('data-step'),'');assert.equal(ballAt(p,0).className,'fbf-ball is-turf')
})
test('out of sight it is not laid out; when Home comes into sight it is simply there; the window decides its height, a score never',()=>{
  const p=page();p.world.width=0;p.field.draw(LIVE)
  assert.equal(p.field.plan,null);assert.equal(p.attr('data-tour'),'off');assert.equal(p.one('.fbf-answer').textContent,LIVE.answer,'its words are there for whoever reads the page')
  p.field.draw(LEVEL);assert.equal(p.attr('data-step'),'','a score nobody could see is not told')
  p.world.width=412;p.world.resize();assert.equal(p.field.plan.W,412);assert.equal(p.attr('data-glide'),'off');assert.equal(p.attr('data-tour'),'rest');assert.equal(p.all('.fbf-ball').length,4)
  // A phone held the other way, and letters made larger: measured again, laid out again, no motion.
  p.world.width=360;p.world.resize();assert.equal(p.field.plan.W,360);assert.equal(p.one('.fbf-win').style.height,p.field.plan.H+'px')
  p.world.em=p.world.glyph=2;p.world.resize();assert.equal(p.field.plan.k,2);assert(parseFloat(p.one('.fbf-out').style.fontSize)<=13,'letters the browser enlarges are asked for smaller, and are still at least their own size');assert.equal(p.root.style['--fbf-ls'],'1')
  p.world.width=1080;p.world.em=p.world.glyph=1;p.world.resize();assert.equal(p.field.plan.W,MOST)
  // The window changes while the camera is at a stop: the picture is whole at once, and the tour starts again from there.
  p.until('hold');p.world.width=390;p.world.resize();assert.deepEqual([p.attr('data-tour'),p.attr('data-cam'),p.attr('data-card'),p.all('.is-cut').length,p.all('.is-dim').length],['rest','home','down',0,0])
  // A browser that cannot cut the picture to its window has no tour, and everything else.
  const old=page({clip:false});old.field.draw(LIVE);assert.equal(old.attr('data-tour'),'off');assert.equal(old.one('.fbf-pause').hidden,true);assert.equal(old.all('.fbf-ball').length,4)
  ballAt(old,0).click();assert.equal(old.attr('data-tour'),'show');old.tick();assert.deepEqual([old.attr('data-card'),old.attr('data-cam'),old.world.clocks.length],['up','home',0])
})
test('the strip crawls when the games do not fit, and wraps where nothing may move',()=>{
  const p=page();p.field.draw(SUNDAY)
  assert.equal(p.one('.fbf-strip').getAttribute('data-crawl'),'on');assert.equal(p.all('.fbf-run').length,2);assert.equal(p.all('.fbf-run')[1].getAttribute('aria-hidden'),'true');assert.equal(p.all('.fbf-run')[1].seen,p.all('.fbf-run')[0].seen)
  assert.deepEqual(p.all('.fbf-run')[1].querySelectorAll('b').map(n=>n.className.split(' ')[0]),p.all('.fbf-run')[0].querySelectorAll('b').map(()=>'fbf-team'),'the second copy has the same classes, so the same letters')
  p.one('.fbf-pause').click();assert.equal(p.one('.fbf-strip').getAttribute('data-crawl'),'held')
  const calm=page({calm:true});calm.field.draw(SUNDAY);assert.equal(calm.one('.fbf-strip').getAttribute('data-crawl'),'wrap');assert.equal(calm.all('.fbf-run').length,1)
  const two=page();two.field.draw(LIVE);assert.equal(two.one('.fbf-strip').getAttribute('data-crawl'),'off')
  const pre=page();pre.field.draw({...PRE,stripLabel:'Next',strip:[{index:0,away:'DEN',home:'KC',as:null,hs:null,clock:'Thu 8:15 PM',bright:{away:true,home:true}}]});assert.equal(pre.one('.fbf-strip').seen,'Next DEN at KC Thu 8:15 PM')
  const done=page();done.field.draw(FINAL);assert.equal(done.one('.fbf-strip').hidden,true);assert.equal(done.one('.fbf-foot').children.length,0)
})
test('with a low battery or less data asked for nothing moves, no control offers to stop it, and every game on is there to read',()=>{
  const p=page();p.field.motion.saving=true;p.field.draw(SUNDAY);assert.deepEqual([p.attr('data-tour'),p.one('.fbf-pause').hidden,p.one('.fbf-strip').getAttribute('data-crawl'),p.all('.fbf-run').length],['off',true,'wrap',1])
  p.field.motion.saving=false;p.field.flow();assert.deepEqual([p.attr('data-tour'),p.one('.fbf-pause').hidden,p.one('.fbf-strip').getAttribute('data-crawl')],['rest',false,'on'])
})
test('two games that do not fit side by side on a small phone crawl too, and larger letters count',()=>{
  for(const [width,letters,want] of [[320,1,'on'],[412,1,'off'],[412,2,'on']]){const p=page({width,em:letters,glyph:letters});p.field.draw(LIVE);assert.equal(p.one('.fbf-strip').getAttribute('data-crawl'),want,width+' x'+letters)}
})
test('the end zone lights up once for a score; the card stands clear of the tabs, and clear of the ball it is about where nothing moves',()=>{
  const p=page();p.field.draw(LEVEL);p.until('pick');p.field.draw(FIRST);p.until('pick');assert.notEqual(p.attr('data-td'),null)
  p.one('.fbf-zone').fire?.('animationend');p.one('.fbf-zone').dispatchEvent?.({type:'animationend'});assert.equal(p.attr('data-td'),null,'and not again when Home comes back into sight')
  // The foot of the picture under the tabs: the card of a score is lifted over them, as the tour's is.
  const low=page({top:420});low.field.draw(LIVE);low.field.draw(LEVEL);assert.equal(low.attr('data-step'),'game');assert(parseFloat(low.root.style.getPropertyValue('--fbf-lift'))>0)
  const calm=watched(LIVE,{calm:true})
  for(const b of calm.field.plan.balls){calm.does('a press',()=>ballAt(calm,b.id).click());const lift=parseFloat(calm.root.style.getPropertyValue('--fbf-lift'))||0,{H,card}=calm.field.plan,top=H-lift-card.h,foot=H-lift;assert.equal(calm.attr('data-tour'),'show');assert(b.y+b.h<=top+.5||b.y>=foot-.5,`${b.name}: the ball at ${b.y} to ${b.y+b.h}, the card at ${top} to ${foot}`);assert(top>=0)}
})
test('a ball says its words once, with one stop',()=>{
  const bare=page();bare.field.draw(made({started:true,state:'live',balls:[['D.C.',1,'',''],['JC',1,'','2nd']],answer:'No places yet.'}))
  for(const b of bare.all('.fbf-ball'))assert.doesNotMatch(b.getAttribute('aria-label'),/\.\.|Needs? .*Needs? /)
})

// ---- The checks that would have caught what a phone showed on the last day of 2026: a card that named one ball while
// two others passed, a picture laid out for 557 px in a window of 318, and letters drawn at four fifths of their size.
const BROAD=[320,360,384,412,430,480,640],SIZES=[.7,.8,1,1.3,2],TALL=[560,640,655,780,900]
// One round of the tour, every beat looked at: from the first look at the whole field to the next.
function round(p){
  for(let i=0;i<3&&p.attr('data-tour')==='rest';i++)p.tick()
  // No stop has room in this window: the field rests, whole.
  if(p.attr('data-tour')==='rest')return false
  for(let i=0;i<90&&p.attr('data-tour')!=='rest';i++)p.tick()
  assert.equal(p.attr('data-tour'),'rest','the round ends on the whole field')
  return true
}
test('every stop at every width, letter size and window height: nothing is cut by the window or the card, the card is out while the camera moves, and the words are the bright ball’s',()=>{
  let rounds=0,cards=0,bench=0,none=0
  BROAD.forEach((width,wi)=>SIZES.forEach((k,ki)=>TALL.forEach((height,hi)=>{
    // The weeks of the pictures in turn, and two made-up weeks, at each size of window.
    const views=[NAMED[(wi+ki+hi)%NAMED.length],NAMED[(wi+2*ki+3*hi+1)%NAMED.length],randomView(width+7*ki+hi),randomView(3*width+ki+11*hi)]
    for(const view of views){
      const p=watched(view,{width,height,glyph:k});assert.equal(p.field.plan.k,k);assert.equal(p.field.plan.W,width)
      const seen=p.log.seen.cards;round(p);rounds++;cards+=p.log.seen.cards-seen
      // A stop that has no room in its window is left out, and never shown cut.
      for(const s of view.stops){const shot=fieldShot(p.field.plan,s.key==='first'?'first':s.id,{foot:Math.max(0,p.world.top+p.field.plan.H-(height-56))});if(!shot)none++;else if(p.field.plan.balls.find(b=>b.id===s.id)?.where==='bench')bench++}
    }
  })))
  assert(rounds===700&&cards>2500&&bench>300,[rounds,cards,bench,none].join())
})
test('the same holds when a score arrives, a ball is pressed, somebody takes over or Pause is pressed, at any beat and in the middle of one',()=>{
  const press=id=>p=>ballAt(p,id).click(),touch=p=>p.root.onpointerdown({target:p.one('.fbf-win')}),key=p=>p.root.onkeydown({key:'Escape',target:p.one('.fbf-win')}),pause=p=>p.one('.fbf-pause').click()
  let n=0
  for(const [view,next] of [[LIVE,LEVEL],[LEVEL,FIRST],[SUNDAY,null]])for(let beats=0;beats<15;beats++)for(const into of view===LIVE?[0,130]:[beats%2?130:0]){
    const acts={touch:[touch],key:[key],'a press':[press(view.balls[0].id)],'a press on the bench or the last':[press(view.balls.at(-1).id)],'a press and the same again':[press(view.balls[1].id),press(view.balls[1].id)],
      'a press and another':[press(view.balls[0].id),press(view.balls[2].id)],'Pause and Play':[pause,pause],'Pause, a while, Play':[pause,null,pause],'a press and a touch':[press(view.balls[1].id),null,touch],
      ...(next?{'a score':[p=>p.draw(next)],'a score and a touch':[p=>p.draw(next),null,touch],'a score and at once a touch':[p=>p.draw(next),touch],'a score and a press':[p=>p.draw(next),null,press(view.balls[0].id)],'a press and a score':[press(view.balls[0].id),null,null,p=>p.draw(next)]}:{})}
    for(const [name,list] of Object.entries(acts)){
      const p=watched(view);for(let i=0;i<beats;i++)p.tick()
      const at=`${name} ${beats} beats in and ${into} ms, at ${p.attr('data-tour')}`
      p.wait(into);for(const act of list){if(act)p.does(at,()=>act(p));else if(p.world.clocks.length){p.tick();p.wait(into)}}
      // Whatever it was, the field comes back to itself: the whole picture, nothing dimmed, nothing faded, no card.
      for(let i=0;i<14&&p.world.clocks.length;i++)p.tick()
      if(p.field.motion.paused)assert.equal(p.attr('data-tour'),'held',at)
      p.until('rest');assert.deepEqual([p.attr('data-cam'),p.attr('data-card'),p.attr('data-mark'),p.all('.is-cut').length,p.all('.is-dim').length,p.attr('data-step')],['home','down','off',0,0,''],at);n++
    }
  }
  assert(n>600,String(n))
})
test('a whole tour on the clock: the card’s name is the ball the camera is on, and that ball is the only bright one',()=>{
  for(const view of NAMED){
    const p=watched(view),said=[]
    p.until('pick');for(let i=0;i<60&&p.attr('data-tour')!=='rest';i++){
      if(p.attr('data-tour')==='hold'){
        const bright=p.all('.fbf-ball').filter(b=>!/is-dim|is-cut/.test(b.className)).map(b=>b.querySelector('.fb-name').textContent),name=p.one('.fbf-who').textContent
        said.push(name);const stop=view.stops[said.length-1]
        assert.equal(name,stop.name);assert.deepEqual(bright,stop.id==null?p.field.plan.zone.ids.map(id=>view.balls.find(b=>b.id===id).name):[stop.name],view.answer+': bright at '+name)
      }
      p.tick()
    }
    assert.deepEqual(said,view.stops.map(s=>s.name),view.answer+': every stop was shown, in order')
  }
})
test('the width is the field’s own box, whatever the window of the picture or the strip says; one change is one layout; nothing that is sized in here is watched',()=>{
  const p=page({width:412});p.world.winWidth=557;p.field.draw(SUNDAY)
  assert.equal(p.field.plan.W,412,'the plan is asked for the width of the box, not for the width the strip gave the window');assert.equal(p.one('.fbf-pic').style.width,'412px')
  // What is watched: the ruler alone. It is empty, and nothing is ever written on it or on the box around it.
  assert.deepEqual(p.world.observed.map(n=>n.className),['fbf-ruler']);const ruler=p.world.observed[0]
  const untouched=()=>{assert.deepEqual([ruler.children.length,ruler.text,Object.keys(ruler.style).length,ruler.fbfStyle],[0,'',0,undefined]);for(const k of ['width','height','minWidth','maxWidth','display','margin','padding'])assert.equal(p.root.style[k],undefined,'the field’s own box is not given a '+k)}
  untouched()
  // The strip changes (it crawls or not, one copy or two) and the window of the picture with it: the width asked of the plan does not.
  for(const [view,wide] of [[LIVE,412],[SUNDAY,900],[FINAL,318],[SUNDAY,557]]){p.world.winWidth=wide;p.field.draw(view);p.world.resize();assert.equal(p.field.plan.W,412,view.answer);assert.equal(p.one('.fbf-pic').style.width,'412px')}
  p.one('.fbf-pause').click();p.world.resize();assert.equal(p.field.plan.W,412);untouched()
  // One change of the window is one layout, and the call that follows it finds nothing to do.
  p.world.width=360;const plan=p.field.plan;p.world.resize();const laid=p.field.plan
  assert.notEqual(laid,plan);assert.equal(laid.W,360);const styles=()=>JSON.stringify(p.all('.fbf-pic,.fbf-win,.fbf-ball,.fbf-band').map(n=>n.style));const was=styles();p.world.resize();p.world.resize();assert.equal(p.field.plan,laid,'the same plan stands');assert.equal(styles(),was,'and nothing of the picture was written again');untouched()
  // At rest the whole field is in the window: every part of it, whole, at every width and letter size.
  for(const width of BROAD)for(const k of SIZES)for(const view of NAMED){
    const q=page({width,glyph:k,height:655});q.field.draw(view);const {W,H,parts}=q.field.plan
    assert.equal(W,width);assert.deepEqual([q.attr('data-cam'),q.all('.is-cut').length],['home',0]);for(const part of parts)assert(part.x>=-.3&&part.x+part.w<=W+.3&&part.y>=-.3&&part.y+part.h<=H+.3,`${part.key} at ${width} x${k}`)
  }
})

// How wide words really are on the stand-in's phone: letters at `glyph` of the size asked, an em of letter-spacing as it
// was asked for (times what the field's own --fbf-ls makes of it).
const drawnWidth=(p,text,asked,{face=GOTHIC,track=0,weight}={})=>{const ls=parseFloat(p.root.style['--fbf-ls'])||1,size=asked*p.world.glyph;return face.width(text,size,weight?{weight}:{})*(p.world.fonts?1:face===GOTHIC?FALLBACK:1.02)+[...text].length*track*asked*p.world.em*ls}
const asked=n=>parseFloat(n.style.fontSize)
function fits(p,why){
  const plan=p.field.plan,part=key=>plan.parts.find(x=>x.key===key),node=key=>p.one('[data-part="'+key+'"]')
  for(const c of plan.chalk){const box=p.one('.fbf-chalk[data-part="'+c.key+'"]');for(const line of box.children)assert(drawnWidth(p,line.seen,asked(box),{track:.05})<=c.w+.7,`${why}: the chalk "${line.seen}" fits its ${c.w} px`)}
  for(const b of plan.balls){
    if(b.place)for(const line of b.place.lines)assert(drawnWidth(p,line,asked(node('place:'+b.id)),{face:SANS,weight:600})<=b.place.w+.7,`${why}: ${line} fits`)
    assert(nameSize(p,b.id)*nameUnits(b.name)<=WIDE*b.w+.7,`${why}: ${b.name} fits its ball`)
  }
  for(const l of plan.lines)if(l.text)assert(drawnWidth(p,l.text,asked(node('number:'+l.n)),{track:.04})<=l.w+.7,`${why}: ${l.text} fits`)
  if(plan.stands)assert(drawnWidth(p,plan.stands.text,asked(node('stands')),{track:.1})<=plan.stands.w+.7,why+': as it stands fits')
  if(plan.zone.small)assert(drawnWidth(p,plan.zone.small.text,asked(node('zone:small')),{track:.14})<=plan.zone.small.w+.7,why+': the end zone’s small words fit')
  plan.zone.words.forEach((w,i)=>assert(drawnWidth(p,w.text,asked(p.all('.fbf-word')[i]),{track:w.track})<=w.w+.7,`${why}: ${w.text} fits`))
  if(plan.bench)for(const line of plan.bench.label.lines)assert(drawnWidth(p,line,asked(node('bench')),{face:SANS,weight:500})<=plan.bench.label.w+.7,`${why}: ${line} fits`)
  // The card: its name and its fact on one line each, in the card's width.
  for(const [cls,track] of [['.fbf-who',.03],['.fbf-fact',.02]])assert(drawnWidth(p,p.one(cls).textContent.toUpperCase(),asked(p.one(cls)),{track})<=plan.W-32+.7,`${why}: ${p.one(cls).textContent} fits the card`)
}

// The size a name is seen at on its ball: the ball's own length times its share, made smaller with the ball, drawn at `glyph`.
const nameSize=(p,id)=>{const b=p.field.plan.balls.find(x=>x.id===id),base=parseFloat(p.root.style['--fbf-b']);return base*parseFloat(ballAt(p,id).querySelector('.fb').style['--fb-l'])*(b.w/base)*p.world.glyph}
test('letters: on a phone that draws them at four fifths the field knows it; names on the balls and the chalk keep their size, small words are the phone’s size, and every word fits its box',()=>{
  const small=page({glyph:.8}),usual=page();small.field.draw(LIVE);usual.field.draw(LIVE)
  assert.equal(small.field.plan.k,.8,'an em is still an em there, so only the width of a known word shows it');assert.equal(usual.field.plan.k,1);assert.equal(small.root.style['--fbf-ls'],'0.8')
  for(const b of LIVE.balls)assert(Math.abs(nameSize(small,b.id)-nameSize(usual,b.id))<.15,`${b.name} is as large on the screen: ${nameSize(small,b.id)} and ${nameSize(usual,b.id)}`)
  assert(Math.abs(asked(small.one('.fbf-chalk'))*.8-asked(usual.one('.fbf-chalk')))<.15,'the chalk is as large on the screen')
  const place=p=>asked(p.one('.fbf-place'))*p.world.glyph;assert(Math.abs(place(small)-.8*place(usual))<.15,'a place is drawn as the phone draws everything, a little smaller')
  const length=p=>p.field.plan.balls[0].w;assert(length(small)<length(usual)&&length(small)>=.88*length(usual),'the balls are a little smaller, so the picture keeps its proportions')
  // Every word in its box: at every letter size and width, in every week of the pictures, with a card up.
  for(const glyph of [.7,.8,.9,1,1.3,2,3])for(const width of BROAD)for(const view of NAMED){
    const p=page({width,glyph});p.field.draw(view);assert.equal(p.field.plan.k,glyph);p.until('hold');fits(p,`${view.answer} at ${width} x${glyph}`)
  }
  // The larger-letters phone of before, where an em grows with the letters: nothing is changed for it.
  const large=page({glyph:2,em:2});large.field.draw(LIVE);assert.deepEqual([large.field.plan.k,large.root.style['--fbf-ls']],[2,'1']);large.until('hold');fits(large,'letters and em doubled')
})
test('fonts that load late: the field measures what is really drawn, and again when the page’s own faces are there',()=>{
  const p=page({fonts:false});p.field.draw(LIVE)
  assert.equal(p.field.plan.k,FALLBACK,'with a wider face in their place, letters are that much wider than counted');p.until('hold');fits(p,'before the faces load')
  assert.equal(typeof p.world.font.ready,'function');assert.equal(typeof p.world.font.loadingdone,'function')
  p.world.fonts=true;p.world.font.loadingdone();assert.equal(p.field.plan.k,1);assert.equal(p.attr('data-tour'),'rest');p.until('hold');fits(p,'after')
  const q=page({fonts:false});q.field.draw(LIVE);q.world.fonts=true;q.world.font.ready();assert.equal(q.field.plan.k,1,'and when the browser says they are ready')
  // The two words it measures by are counted as wide as the page's own faces draw them, so on most phones the answer is 1.
  assert(Math.abs(GOTHIC.width(RULE.display,100)/gothicWidth(RULE.display,100,0)-1)<.005);assert(Math.abs(SANS.width(RULE.text,100,{weight:600})/(sansWidth(RULE.text,100)*RULE.true)-1)<.005)
})
test('words are counted as tall as a browser’s own box for their letters, so what has room here has room there',()=>{
  // A browser rounds the rise and the fall of a face to whole pixels and shares what is left of the line out over and under them.
  const tall=(size,line)=>{const rise=Math.round(GOTHIC.rise*size),fall=Math.round(GOTHIC.fall*size);return{up:-(line-rise-fall)/2,h:rise+fall}}
  let n=0
  for(const view of [...NAMED,...Array.from({length:40},(_,i)=>randomView(i*17+3))])for(const [width,letters] of [[360,1],[360,.8],[412,1],[412,.8],[430,1],[412,1.3]]){
    const plan=fieldPlan(view,{width,letters,room:440}),of=key=>plan.parts.find(p=>p.key===key)
    const covers=(key,top,size,line,rows=1)=>{const p=of(key),t=tall(size,line*size),from=top-t.up,to=top+(rows-1)*line*size-t.up+t.h;assert(p.y<=from+.2&&p.y+p.h>=to-.2,`${key} at ${width} x${letters}: ${p.y} to ${p.y+p.h}, a browser's box ${from} to ${to}`);n++}
    if(plan.zone.small)covers('zone:small',plan.zone.small.y,plan.zone.small.size,1)
    for(const w of plan.zone.words)covers('zone:words',w.y,w.size,1)
    for(const l of plan.lines)if(l.text)covers('number:'+l.n,l.y-3-l.size,l.size,1)
    if(plan.stands)covers('stands',plan.stands.y,plan.stands.size,1)
    if(plan.all){covers('all:head',plan.all.headBox.y,plan.all.headSize,1);covers('all:teams',plan.all.box.y,plan.all.size,1.04,plan.all.lines.length)}
    for(const c of plan.chalk)covers(c.key,c.y,c.size,1.04,c.lines.length)
  }
  assert(n>1500,String(n));assert(SANS.rise+SANS.fall<=1.25,'the text face is lower than its own lines')
})
test('the answer stands on one line, whatever a score makes of it, so the field under it stays where it is; nobody who asked for large letters gets smaller ones',()=>{
  const ANSWERS=['All four can still win it.','D.C. and DJS can still win it.','D.C. is tied for first for now.','D.C. and DJS are tied for first for now.','D.C., DJS and JC can still win it.','Everyone starts level.','Not this week.','D.C. and DJS can still tie for first.']
  for(const [width,glyph] of [[360,1],[360,.8],[375,1],[412,1],[412,.8],[430,1]])for(const answer of ANSWERS){
    const p=page({width,glyph});p.field.draw({...SUNDAY,answer});const base=width<=400?34:40,size=parseFloat(p.one('.fbf-answer').style.fontSize)||base,wide=GOTHIC.width(answer,size,{spacing:.01})*glyph
    assert(wide<=width-32-41,`${answer} at ${width} x${glyph}: ${wide}`);assert(size<=base&&size*glyph>=22-.1,`${answer} at ${width} x${glyph}: ${size}`)
    if(GOTHIC.width(answer,base,{spacing:.01})*glyph<=width-32-41-20)assert.equal(p.one('.fbf-answer').style.fontSize||'','',`${answer} at ${width} x${glyph}: what fits keeps its size`)
  }
  // Too long for that: two lines, which with their padding are no more than 8 px higher than one, and that much is left under the strip.
  const p=page({width:360});p.field.draw({...SUNDAY,answer:'D.C., DJS, JC and Thaddeus are tied for first for now.'});const two=parseFloat(p.one('.fbf-answer').style.fontSize);assert(two===25&&2*two*1.04+10<=54+8);assert.match(SHEET,/\.fbf-top\{[^}]*min-height:54px/)
  const large=page({width:360,glyph:2,em:2});large.field.draw({...SUNDAY,answer:ANSWERS[3]});assert.equal(large.one('.fbf-answer').style.fontSize||'','')
})
test('the telling of a score is over before the next scores are asked for, and the marks at the side never stand beside words',()=>{
  assert(PACE.lower+PACE.back+PACE.fade+PACE.news+2*PACE.lower+STEPS.move+400<=CHECK-2000,'and two seconds are left for the field')
  assert.match(SHEET,/\n\.fbf-bench:is\(\.is-none,\.is-bare\)\{opacity:0\}\n/);assert.match(SHEET,/\n\.fbf-bench\{transition:opacity \.25s ease\}\n/);assert.match(SHEET,/\.fbf-band\.is-told::before\{display:none\}/);assert.match(SHEET,/\.fbf-band::before\{[^}]*bottom:22px/)
  for(const view of [LIVE,SUNDAY,FINAL,PRE]){
    const p=page();p.field.draw(view);const bands=p.all('.fbf-band');assert.deepEqual(bands.map(b=>/is-told/.test(b.className)),bands.map((b,i)=>i===bands.length-1&&!!p.field.plan.stands))
    for(const l of p.field.plan.lines)assert(l.size+3<22,'a number is lower than the room it has beside it')
  }
})
test('a page that opens where nobody sees it: the answer is fitted again when Pause comes to stand beside it; the bench stays until the last has left it, and is there before the first arrives',()=>{
  const answer='D.C., DJS and JC can still win it.',p=page({width:360});p.doc.hidden=true;p.field.draw({...SUNDAY,answer});assert.equal(p.one('.fbf-pause').hidden,true)
  const size=()=>parseFloat(p.one('.fbf-answer').style.fontSize)||34,alone=size();p.doc.hidden=false;p.field.flow();assert.equal(p.one('.fbf-pause').hidden,false)
  assert(size()<alone&&GOTHIC.width(answer,size(),{spacing:.01})<=360-32-41,`${alone} ${size()}`)
  // JC and Thaddeus are out; the correction says they are not; and the other way round.
  const out=JSON.parse(JSON.stringify(LIVE)),back=JSON.parse(JSON.stringify(LIVE));for(const b of back.balls)b.out=false;back.strip[0].hs=back.games[0].hs=17;out.strip[0].hs=out.games[0].hs=17
  const none=q=>/is-none/.test(q.one('.fbf-bench').className),steps=(from,to)=>{const q=watched(from),seen={};q.until('pick');q.draw(to);for(let i=0;i<40&&q.attr('data-step');i++){(seen[q.attr('data-step')]||=[]).push(none(q));q.tick()}seen.end=none(q);return seen}
  const leaves=steps(LIVE,back);assert.deepEqual([leaves.move,leaves.mid,leaves.end],[[false],[true],true])
  for(const b of out.balls)b.out=b.id>1;const from=JSON.parse(JSON.stringify(back));from.strip[0].hs=from.games[0].hs=10;const comes=steps(from,out);assert.deepEqual([comes.game.every(Boolean),comes.move,comes.mid,comes.end],[true,[false],[false],false])
})
test('the card: its words at the reader’s letter size never need more height than it has',()=>{
  // Words broken as a browser breaks them, with the widths of the face itself.
  const lines=(text,size,room)=>{let n=1,w=0;const gap=SANS.width(' ',size,{weight:500});for(const word of text.split(' ')){const ww=SANS.width(word,size,{weight:500});if(w&&w+gap+ww>room){n++;w=ww}else w+=(w?gap:0)+ww}return n}
  const CODES=['DET','CHI','DAL','NYG','HOU','IND','JAX','TEN'],real=[]
  for(let seed=1;seed<=12;seed++){const r=rng(seed),games=Array.from({length:4},(_,i)=>({away:CODES[2*i],home:CODES[2*i+1],state:i<2?'final':'live',as:7*i,hs:3+10*Math.floor(r()*3),clock:'9:12 - 3rd',kickoff:'2026-12-07T01:20:00Z',tiebreak:i===3}));const view=fieldView(sceneOf(week({games,field:3+Math.floor(r()*30)}),{now:NOW}));if(view)real.push(view)}
  let n=0,most=0
  for(const k of [.7,.8,1,1.3,2,2.5,3])for(let width=320;width<=640;width+=20)for(const view of [...NAMED,...real,randomView(width+k*10)]){
    const {card}=fieldPlan(view,{width,letters:k}),needed=Math.max(...view.stops.map(s=>lines(s.line,card.line,width-32)))
    assert(needed<=card.lines,`${width} x${k}: a line of ${needed} lines in a card for ${card.lines}`)
    assert(13+card.name+2+card.fact+3+needed*card.line*1.38+11<=card.h+.01,`${width} x${k}: the card is tall enough`);n++;most=Math.max(most,needed)
  }
  assert(n>800&&most>=3,[n,most].join())
})
test('the sheet: the field is as wide as its box, and every piece that holds words has its letters from this sheet alone',()=>{
  const rules=[...(SHEET+BALL_SHEET).replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/([^{}@;]+)\{([^{}]*)\}/g)].map(m=>({sel:m[1].trim(),body:m[2]})).filter(r=>!/^(from|to|\d+%)$/.test(r.sel))
  // No rule gives a piece of text its letters, colour or margins by its tag alone: such a rule loses to any page's rule
  // for the same tag in a box.
  let tagged=0
  for(const r of rules)if(/(^|[\s>+~(,])(b|i|strong|span|p|a|em|small|h[1-6]|div|button)(?=$|[\s>+~.:\[),])/.test(r.sel)){tagged++;assert.doesNotMatch(r.body,/(^|;)(font|font-[a-z]+|color|margin|letter-spacing|text-transform|text-align|line-height)[a-z-]*:/,r.sel+' gives letters by a tag')}
  assert(tagged<=1,'and a tag is hardly used at all')
  const own=rules.find(r=>r.sel==='.fbf'&&/width:100%/.test(r.body));assert(own&&/max-width:640px/.test(own.body)&&/text-align:left/.test(own.body)&&/box-sizing:border-box/.test(own.body),'.fbf is exactly as wide as its box, and aligns its own words')
  assert.match(rules.find(r=>r.sel==='.fbf-ruler').body,/height:0/);assert.match(rules.find(r=>r.sel==='.fbf-strip').body,/contain:inline-size/,'the strip’s crawl is as long as it likes and makes nothing wider')
  // Every piece that holds words, in every week of the pictures, with a card up and a score told.
  const held=new Map()
  const gather=p=>{const walk=n=>{if(n.className==='pc-sr')return;if(n.text&&n.text.trim()&&!n.children.length)held.set(n.className.split(' ')[0],n.tag);for(const c of n.children)walk(c)};walk(p.root)}
  for(const view of NAMED){const p=page();p.field.draw(view);p.until('hold');gather(p)}
  const p=page();p.field.draw({...PRE,stripLabel:'Next',strip:[{index:0,away:'DEN',home:'KC',as:null,hs:null,clock:'Thu 8:15 PM',bright:{away:true,home:true}}]});gather(p);const q=page();q.field.draw(LIVE);q.field.draw(LEVEL);q.tick();gather(q)
  assert(held.size>=17,[...held.keys()].join());for(const cls of ['fb-name','fbf-who','fbf-fact','fbf-line','fbf-chalk-need','fbf-chalk-teams','fbf-teams-line','fbf-team','fbf-when','fbf-next','fbf-says','fbf-place','fbf-yd','fbf-out','fbf-answer'])assert(held.has(cls),cls+' is one of them')
  for(const [cls,tag] of held){
    const mine=rules.filter(r=>r.sel.split(',').some(s=>new RegExp('^\\.(fbf|fb) \\.'+cls+'$').test(s.trim())))
    assert(mine.some(r=>/(^|;)font:/.test(r.body)),`.${cls} (${tag}) has its own size, weight and style, under two classes`)
    assert(mine.some(r=>/(^|;)color:/.test(r.body))&&mine.some(r=>/(^|;)margin:/.test(r.body)),`.${cls} (${tag}) has its own colour and margins`)
  }
})
test('the name on a football in first place is cream on its leather on every screen: gold ink is for words on paper',()=>{
  // The rules that reach such a ball by its own classes, in the order the page loads the sheets; the strongest and last one counts.
  const sheets=[...read('index.html').matchAll(/<link rel="stylesheet" href="([\w-]+\.css)/g)].map(m=>read(m[1]));assert(sheets.length>5)
  const own=sheets.flatMap(sheet=>[...sheet.replace(/\/\*[^]*?\*\//g,'').matchAll(/([^{}]+)\{([^{}]*)\}/g)]).flatMap(([,names,body])=>{const color=/(?:^|;)color:([^;]+)/.exec(body)?.[1];return color?names.split(',').map(name=>name.trim()).filter(name=>/^(\.fb|\.is-gold)+$/.test(name)).map(name=>({name,color,force:name.split('.').length})):[]})
  assert(own.some(r=>r.name==='.is-gold'&&r.color==='var(--ff-gold)'),'gold ink is a rule of its own');assert.equal(own.reduce((a,b)=>b.force>=a.force?b:a).color,'var(--fb-cream)')
  const light=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(x=>x<=.03928?x/12.92:((x+.055)/1.055)**2.4).reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0),cream=/--fb-cream:(#\w{6})/.exec(BALL_SHEET)[1]
  for(const brown of ['#8a4a22','#6a3618']){assert(read('football.js').includes(brown));assert((light(cream)+.05)/(light(brown)+.05)>=4.5,brown)}
})
test('no long dash, and nothing animated but transform and opacity',()=>{
  for(const name of ['football-field.js','football-field.css','football.js','football.css','football-field.test.mjs'])assert.equal(read(name).includes(String.fromCharCode(8212)),false,name)
  const css=SHEET+BALL_SHEET
  for(const m of css.matchAll(/transition:([^;}]+)/g))for(const part of m[1].split(/,(?![^(]*\))/))assert.match(part.trim(),/^(transform|opacity|none)\b/,m[0])
  for(const m of css.matchAll(/@keyframes [\w-]+\{((?:[^{}]*\{[^{}]*\})*)\}/g))for(const rule of m[1].matchAll(/\{([^}]*)\}/g))for(const decl of rule[1].split(';').filter(Boolean))assert.match(decl.trim(),/^(transform|opacity):/,m[0])
  assert.equal(/setTimeout|setInterval|requestAnimationFrame\(\s*function|requestAnimationFrame\(\s*\(\)\s*=>\s*\{/.test(read('football-field.js')),false,'no timers and no loop of frames: the browser keeps the time')
})

test('a busy week on a low screen is drawn smaller, no further than needed, so that the whole field is on the screen at once; it stays so while games are on',()=>{
  // The owner's phone, the test page open on it: 412 px, letters at four fifths, and the room their screen leaves the field.
  for(const [name,view,room] of [['full Sunday',SUNDAY,431],['two games left',LIVE,373],['before kickoff',PRE,431],['week over',FINAL,475]]){const plan=fieldPlan(view,{width:412,room,letters:.8});assert(plan.H<=room,`${name}: ${plan.H} of ${room}`)}
  const steps=[1,.92,.84,.76];let used=new Set()
  for(let i=0;i<200;i++){
    const view=randomView(i),width=[320,360,412,430][i%4],letters=[.8,1,1.3][i%3],room=260+(i*37)%340,plan=fieldPlan(view,{width,room,letters}),loose=fieldPlan(view,{width,letters})
    assert.equal(loose.tight,1,'with all the room it likes nothing is smaller');used.add(plan.tight)
    if(plan.tight<1){const before=fieldPlan(view,{width,room:0,letters,tight:1});assert(before.low>room,`${i}: smaller only where it did not fit`)}
    if(loose.low<=room)assert.equal(plan.tight,1,`${i}: what fits keeps its size`)
    assert(plan.low<=loose.low,`${i}: and it is never taller for it`)
    for(const b of plan.balls)assert(lettering(b.name,b.w,plan.k).size>=LEAST-.01,`${i}: ${b.name} keeps its 13 px`)
    // While games are on it does not grow back and shrink again with every score; and the box of a ball, which its size is a share of, is the same.
    const later=fieldPlan(view,{width,room:2000,letters,tight:plan.tight});assert.equal(later.tight,plan.tight);assert.equal(plan.base>=Math.max(...plan.balls.map(b=>b.w)),true)
  }
  // Where nothing may move and the field is too low for a card clear of the ball, a pressed ball's words come all the same.
  for(const [width,room,letters] of [[360,370,1.3],[320,280,1],[320,240,.8]]){const plan=fieldPlan(LIVE,{width,room,letters});for(const b of plan.balls)assert(fieldShot(plan,b.id,{still:true}),`${b.name} at ${width}`)}
  assert(steps.every(z=>used.has(z)),'each step is used: '+[...used]);assert.match(read('football-field.js'),/tight:keep\.tight/)
})
test('a ball that is tapped while the camera is close opens its words; what has faded cannot be tapped',()=>{
  for(const at of ['go','hold']){
    const p=watched(LIVE);p.until('hold');p.tick();p.until(at);const id=0,node=ballAt(p,id)
    p.does('a tap',()=>{p.root.onpointerdown({target:node});node.click()});p.until('show',{card:'up'});assert.match(p.one('.fbf-who').textContent,/^DJS$/,at)
  }
  assert.match(SHEET,/\n\.fbf \.is-cut\{opacity:0;pointer-events:none\}/);assert.doesNotMatch(/\[data-cam="away"\] \.fbf-pic\{([^}]*)\}/.exec(SHEET)[1],/pointer-events/)
})
test('letters that are small on the page are measured too: a browser may make those larger and leave the large ones alone',()=>{
  const p=page();p.world.little=1.3;p.draw?.(LIVE)??p.field.draw(LIVE);assert.equal(p.field.plan.k,1.3)
  const q=page({glyph:.8});q.field.draw(LIVE);assert.equal(q.field.plan.k,.8);assert.equal(drawnAt(),.8,'and the first-visit cards write their names by it')
  p.field.draw(LIVE);page().field.draw(LIVE);assert.equal(drawnAt(),1)
})

test('a score’s card never leaves a field without a football that can still win, at any height a screen can have; where the last of them lie on one line it takes none of them, nor what they need; and the teams all four need go only where there is no other place for it',()=>{
  // The busy Sunday again a few scores later: nearer to first, and closer together.
  const later=[[2,3,3,3],[1,2,2,2]].map(back=>({...SUNDAY,balls:SUNDAY.balls.map((b,i)=>({...b,back:back[i]}))})),busy=[SUNDAY,...later]
  const weeks=[...later,...NAMED.filter(v=>v.started&&!v.over)];for(let seed=1;weeks.length<24;seed++){const v=randomView(seed*31);if(v.started&&!v.over)weeks.push(v)}
  let n=0,lines=0,alone=0,shared=0,lost=0
  weeks.forEach((view,i)=>{for(const width of [320,360,375,390,412,430])for(const letters of [.8,1])for(let room=200;room<=640;room+=i<6?6:22){
    const plan=fieldPlan(view,{width,letters,room}),shot=fieldShot(plan,null,{keep:plan.balls.map(b=>b.id),high:ownCard(plan,'HOU 14, IND 17')}),alive=plan.balls.filter(b=>b.where!=='bench'),turf=alive.filter(b=>b.where==='turf'),at=`week ${i}, ${width}px, letters ${letters}, room ${room}`
    assert(shot,at);if(!alive.length)continue;n++
    assert(alive.some(b=>!shot.cut.includes(b.id)),at+': no football is left')
    // Under a card at the foot a ball can stand without its place; a place never stands without its ball.
    for(const b of alive){const place=shot.fade.includes('place:'+b.id);if(shot.cut.includes(b.id))assert(!b.place||place,at);else alone+=place}
    // Every place the card could have: none of them on first place, and at least one football left.
    if(plan.all){
      const tall=ownCard(plan,'HOU 14, IND 17'),on=(p,y)=>p.y+p.h>y+.5&&(y===plan.H-tall||p.y<y+tall-.5),of=keys=>plan.parts.filter(p=>keys.test(p.key)),first=[...of(/^zone/),...plan.zone.ids.map(id=>plan.parts.find(p=>p.key==='ball:'+id))],all=of(/^all/),gone=shot.fade.some(k=>/^all/.test(k));let free=false
      for(let y=plan.H-tall;y>=0&&!free;y--)free=![...first,...all].some(p=>on(p,y))&&alive.some(b=>!on(plan.parts.find(p=>p.key==='ball:'+b.id),y))
      shared++;lost+=gone;assert.equal(gone,!free,at+': the teams all four need')
    }
    if(busy.includes(view)&&room>=300)assert(!shot.fade.some(k=>/^all/.test(k)),at+': a phone of 560 px and more')
    if(plan.seats.length&&turf.length&&turf.every(b=>b.line===turf[0].line)){lines++;assert.deepEqual([turf.filter(b=>shot.cut.includes(b.id)).length,shot.fade.filter(k=>/^(chalk|all)/.test(k)).length],[0,0],at)}
  }})
  assert(n>5000&&lines>500&&alone>500&&shared>1000&&lost>10,[n,lines,alone,shared,lost].join())
})

test('before kickoff on a busy Sunday the card about the kickoff has its own room: what every one of them needs stays over it, the words and the teams, and every ball under it',()=>{
  const many=(n,letters)=>['BUF','MIA','SEA','LAR','PHI','MIN','ATL','NO'].slice(0,n),line='First kickoff. All 264 entries stand level.'
  let tight=0,chalky=0
  for(const label of ['All three need','All four need'])for(const n of [1,2,4,8])for(const names of [['D.C.','JC','DJS','Thaddeus'],['Bartholomew','Wilhelmina','Al','Montgomery']])for(const own of [[],[{names:names.slice(0,2),teams:['KC']}],names.map((x,i)=>({names:[x],teams:['KC','GB','CHI','DET'].slice(i)}))]){
    const view={...made({started:false,state:'pre',first:{small:'',name:'First place',record:'',count:0,mine:0},balls:names.map((x,i)=>[x,0,label==='All three need'&&i===3?'n':'']),needs:{kind:'next',label,all:many(n),by:own.map(g=>({...g,names:g.names.filter((x,i)=>label!=='All three need'||x!==names[3])})).filter(g=>g.names.length)}})}
    view.stops=[{key:'start',id:null,name:'8 games',fact:'Sun 1:00 PM',line},...view.stops.filter(s=>s.id!=null)]
    for(const width of [320,360,375,412,430,768])for(const letters of [.8,1,1.3,2])for(const room of [0,281,380,431,584]){
      const plan=fieldPlan(view,{width,letters,room}),shot=fieldShot(plan,null,{keep:plan.balls.map(b=>b.id),high:ownCard(plan,line)}),at=`${label}, ${n} teams, ${names[0]}, ${own.length} of their own, ${width}px, letters ${letters}, room ${room}`
      assert(shot,at);assert(plan.all,at);tight+=plan.tight<1
      const benched=plan.seats.flatMap(id=>['ball:'+id,'place:'+id]),gone=shot.fade.filter(k=>k!=='bench'&&!benched.includes(k))
      // Larger letters ask for more than such a screen has: the field is then taller than the window, and scrolled.
      if(letters<=1||!room||plan.H<=room)assert.deepEqual(gone.filter(k=>/^(ball|place)/.test(k)),[],at);chalky+=gone.length>0
      if(!room||room>=380&&(letters<=1||plan.H<=room))assert.deepEqual(gone.filter(k=>!/^chalk/.test(k)),[],at)
      // At the foot, as every card does. Where a low window or larger letters leave no room there, it may stand between the
      // teams and the balls, on their chalk.
      if(shot.low&&(!room||plan.H<=room))assert.deepEqual(gone,[],at)
      if(!room||plan.H<=room&&letters<=1&&room>=380)assert(shot.low,at+': it stands at the foot')
      // On a phone of today it still fits the room the screen leaves it.
      if(room>=431&&width<=430&&letters<=1&&names[0]==='D.C.')assert(plan.H<=room,`${at}: ${plan.H}`)
    }
  }
  assert(tight>100&&chalky>0,'low screens are among them, and some so low that the card lies on the chalk')
  // The same with nothing that they all need: the chalk over each ball is read while the card is up.
  for(const width of [320,360,412,430,768])for(const letters of [.8,1])for(const room of [0,380,431,584]){
    const view={...PRE,stops:[{key:'start',id:null,name:'DEN at KC',fact:'Thu 8:15 PM',line},...PRE.stops.filter(s=>s.id!=null)]},plan=fieldPlan(view,{width,letters,room}),shot=fieldShot(plan,null,{high:ownCard(plan,line)})
    assert.deepEqual([shot.fade,shot.low,!room||plan.H<=room],[[],true,true],`${width}px, letters ${letters}, room ${room}`)
  }
})
test('before kickoff the first words are about the kickoff, over the whole field: no camera, no light, every ball there',()=>{
  const view={...PRE,stops:[{key:'start',id:null,name:'DET at CHI',fact:'Mon 8:20 PM',line:'First kickoff. All 264 entries stand level.'},...PRE.stops.filter(s=>s.id!=null)]},p=watched(view)
  p.until('hold');assert.deepEqual([p.one('.fbf-who').textContent,p.attr('data-mark'),p.all('.is-dim').length,p.all('.is-cut').filter(n=>/^(ball|place)/.test(n.getAttribute('data-part'))).length],['DET at CHI','off',0,0]);assert.deepEqual([p.root.style['--fbf-s'],p.root.style['--fbf-x'],p.root.style['--fbf-y']],['1','0px','0px'])
  p.tick();p.until('hold');assert.notEqual(p.one('.fbf-who').textContent,'DET at CHI');assert.equal(p.attr('data-mark'),'on')
  const real=fieldView(sceneOf(week({games:[{away:'DET',home:'CHI',state:'soon',kickoff:'2026-12-07T01:20:00Z',tiebreak:true}],field:9}),{now:NOW}));assert.deepEqual(real.stops.map(s=>s.key).filter(k=>!/^entry/.test(k)),['start'],'answer.js never calls it first place')
})
