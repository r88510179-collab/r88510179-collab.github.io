// The field on Home: one football field that answers "can your four still win, and what do they need?" without being read.
// The end zone is first place and every yard line under it is one win further back. Each of the four is a football with its
// name on it, lying where it stands; chalk over a ball says which team it needs; whoever can no longer be first sits on the
// bench under the turf, in pencil. Under the field the games on now, as a strip that leads to Games, and what the last
// games decide, in a sentence or two.
// Nothing here ranks, grades or decides. Every word and every place is read from the view answer.js makes of the scene
// (fieldView), and what a score check brought is its newsOf. This file only decides where each thing is put (fieldPlan and
// fieldShot: pure, sizes and a view in, numbers out, held by football-field.test.mjs at every width) and then puts it there
// (footballField, the page part at the end).
// It moves as the race did. Left to itself a camera goes from first place to each of the four and back to the whole field,
// with a few large words for each stop. A new score brings it home, is said once, and the balls travel to their new lines.
// Only transform and opacity are ever animated, the time is the browser's own animation clock, and nothing runs where the
// phone asks for less motion, saves battery or data, or where nobody can see it.
import {gothicWidth} from './parts.js?v=2'
import {ball,nameBall,lettering,nameUnits,RATIO,LEAST,WIDE} from './football.js?v=1'
import {newsOf} from './answer.js?v=1'
import {raceMotion,TOUR,STEPS,unbroken} from './field-track.js?v=3'

// ---- Sizes, in CSS pixels at 412 wide. The field is never wider than MOST: a football field stretched over a computer's
// whole column is no longer one. ZOOM: how close the camera goes. LINE: the most room between two yard lines, at 412.
export const MOST=640,ZOOM=1.9,LINE=84
const M=16,EDGE=6,TIE=4,BREAK=28,HOME=412
const clamp=(v,a,b)=>Math.min(Math.max(v,a),b),up=s=>String(s??'').toUpperCase(),r1=v=>Math.round(v*10)/10
const most=list=>list.reduce((a,b)=>Math.max(a,b),0)
// How wide words are in the text face (Public Sans, 600), in thousandths of the letters' size: a little over what the face
// itself says, so that what is counted here is never less than what is drawn. Figures are all as wide as the widest.
const SANS_LOW=[558,603,543,603,572,382,618,585,262,276,571,303,881,586,571,602,602,402,515,367,589,527,799,571,565,501]
const SANS_UP=[731,688,704,708,633,604,747,768,296,396,701,578,903,769,744,645,757,687,689,634,714,704,976,745,676,668]
const SANS_MORE={' ':234,'.':300,',':300,"'":255,'’':255,'-':386,'–':576,'·':284,':':249,'+':573}
export function sansWidth(text,size=1){
  let n=0
  for(const c of String(text??'')){const k=c.charCodeAt(0);n+=k>=97&&k<=122?SANS_LOW[k-97]:k>=65&&k<=90?SANS_UP[k-65]:k>=48&&k<=57?700:SANS_MORE[c]??760}
  return n/1000*size*1.03
}
const gothic=(text,track)=>gothicWidth(text,1,track)
// Words on as few lines as will do: every way to break them into at most `lines` lines, and of those the one whose widest
// line is narrowest. There are never more than eight words.
function broken(words,lines,units){
  if(lines<=1||words.length<=1)return[words.join(' ')]
  let best=[words.join(' ')],wide=units(best[0])
  for(let i=1;i<words.length;i++){
    const rest=broken(words.slice(i),lines-1,units),all=[words.slice(0,i).join(' '),...rest],w=most(all.map(units))
    if(w<wide-.001){best=all;wide=w}
  }
  return best
}
// Chalk: on one line if its letters stay 17 px or more, otherwise on two or three, whichever keeps them largest.
const CHALK=22,CHALK_TRACK=.05
function chalked(words,room,k,rows=3){
  const units=s=>gothic(s,CHALK_TRACK);let pick=null
  for(let n=1;n<=rows;n++){
    const lines=broken(words,n,units);if(lines.length<n&&pick)break
    const size=Math.min(CHALK*Math.min(k,1.5),room/most(lines.map(units))),now={lines,size,w:most(lines.map(units))*size,h:lines.length*size*1.04}
    if(size>=17){pick=now;break}
    if(!pick||size>pick.size+.01)pick=now
  }
  return pick
}
// Teams that do not fit even so: the first few and how many more.
function chalkOf(label,teams,sentence,room,k,rows=3){
  const head=label==='+'?[]:label?[label]:[]
  if(sentence)return chalked([...head,...up(sentence).split(' ')],room,k,rows)
  for(let n=teams.length;n>=1;n--){
    const shown=teams.slice(0,n).map(up),words=[...head,...(label==='+'?['+\u00a0'+shown[0],...shown.slice(1)]:shown),...(n<teams.length?['+'+(teams.length-n)]:[])],c=chalked(words,room,k,Math.min(rows,2))
    if(c.size>=15||n===1)return c
  }
  return null
}
// A place under a ball ("tied 141st"): on one line where that fits at its own size, else on two. cap: no larger than this.
const PLACE=12.5
function placed(text,room,k,cap=99){
  if(!text)return null
  const want=Math.min(cap,PLACE*Math.min(k,2)),one=Math.min(want,room/sansWidth(text)),words=text.split(' ')
  if(one>=PLACE||words.length<2)return{lines:[text],size:one,w:sansWidth(text,one),h:one*1.25}
  const lines=broken(words,2,s=>sansWidth(s)),size=Math.min(want,room/most(lines.map(s=>sansWidth(s))))
  return{lines,size,w:most(lines.map(s=>sansWidth(s,size))),h:lines.length*size*1.25}
}

// ---- Where everything on the field is. view: fieldView's. width: the picture's. room: the height the window has for it
// (0: as tall as it likes). height: the height it was given before, which it keeps while games are on (it only grows, when
// what must be shown no longer fits). letters: how much larger than asked the reader's browser draws letters. lines: how
// many yard lines were shown before (the count only grows while games are on). order and bench: the balls from left to
// right as they lay before, on the turf and on the bench, which they keep. Everything that comes back is in CSS pixels from the picture's top left corner.
export function fieldPlan(view,{width=HOME,room=0,height=0,letters:k=1,lines:kept=0,order=null,bench:sat=null,card:cardKept=0}={}){
  const W=Math.round(clamp(width,180,MOST)),u=clamp(W/HOME,.78,1.26),wideScreen=W>=460,started=!!view.started,needs=view.needs||{kind:'none',all:[],by:[]}
  k=clamp(k||1,1,3)
  const nominal=Math.round(92*u),bhOf=w=>w*RATIO
  const first=view.first||{small:'',name:'First place',record:''}
  // Where each ball is: in the end zone (first), on the turf, or on the bench (out, or without picks).
  const where=b=>b.out||b.none||b.back==null?'bench':started&&b.first?'ez':'turf'
  const needText=id=>{const g=needs.by.find(x=>x.ids.includes(id));return g?g.teams.join(' '):''}
  const all=view.balls.map((b,i)=>({id:b.id,name:b.name,i,where:where(b),line:started?b.back??0:2,need:b.out?'':needText(b.id),place:b.place||'',tone:b.out||b.none?'out':started&&b.first?'gold':''}))
  const least=list=>Math.max(60,Math.ceil(most(list.map(b=>nameUnits(b.name)*LEAST/WIDE))))

  // -- The turf's balls from left to right: the best first, or as they lay; before kickoff, those who need the same team together.
  const turf=all.filter(b=>b.where==='turf'),group=id=>{const g=needs.by.findIndex(x=>x.ids.includes(id));return g<0?99:g}
  const was=id=>{const at=order?order.indexOf(id):-1;return at<0?99:at}
  turf.sort(started?(a,b)=>was(a.id)-was(b.id)||a.line-b.line||a.i-b.i:(a,b)=>group(a.id)-group(b.id)||a.i-b.i)
  const far=started?most(turf.map(b=>b.line)):0,n=started?Math.max(2,far,Math.min(kept||0,far+3)):3

  // -- The gutter: the lines' numbers stand at the left edge, and no ball lies over them.
  const labelBase=wideScreen?12.5:12,labelUnits=gothic(n+' BACK',.04),labelSize=Math.min(labelBase*Math.min(k,1.6),.2*W/labelUnits)
  const gut=started?Math.ceil(EDGE+labelUnits*labelSize+5):EDGE,xa=gut,xb=W-4,roomX=xb-xa

  // -- How long a ball is. All the turf's balls are one size. Side by side with a column each while that fits, smaller down
  // to a name of 13 px; if that does not fit either, each line has the whole width, and a line too full has two rows.
  const T=turf.length,smallest=T?least(turf):60
  let bw=T?Math.min(nominal,Math.floor((roomX-(T-1)*TIE)/T)):nominal,stack=T>0&&bw<smallest,per=T
  if(stack){per=Math.max(1,Math.floor((roomX+TIE)/(smallest+TIE)));bw=Math.max(Math.min(smallest,roomX),Math.min(nominal,Math.floor((roomX-(per-1)*TIE)/per)))}
  const bh=bhOf(bw)
  // The rows the balls are spread in: one for the whole turf, or (stack) one or two for each line.
  const rows=[]
  if(!stack){if(T)rows.push({balls:turf,line:null,sub:0})}
  else for(const line of [...new Set(turf.map(b=>b.line))].sort((a,b)=>a-b)){
    const on=turf.filter(b=>b.line===line)
    for(let i=0;i<on.length;i+=per)rows.push({balls:on.slice(i,i+per),line,sub:i/per})
  }
  // Spread: balls on the same line stand TIE apart (before kickoff: those with the same need); groups share the room that
  // is left, up to most of a ball between them, and stand in the middle together.
  const chalk=[],same=(a,b)=>a.line===b.line&&(started||a.need===b.need)
  for(const row of rows){
    const groups=[]
    for(const b of row.balls){const g=groups.at(-1);if(g&&same(g.at(-1),b))g.push(b);else groups.push([b])}
    const wide=g=>g.length*bw+(g.length-1)*TIE,taken=groups.reduce((s,g)=>s+wide(g),0),free=Math.max(0,roomX-taken)
    const gap=groups.length>1?Math.min(free/(groups.length-1),Math.max(TIE,.8*bw)):0,span=taken+gap*(groups.length-1)
    let x=clamp(W/2-span/2,xa,Math.max(xa,xb-span))
    const edges=[]
    for(const g of groups){
      const left=x
      g.forEach((b,i)=>{b.x=x+i*(bw+TIE);b.sub=row.sub;b.w=bw;b.h=bh})
      x+=wide(g);edges.push([left,x]);x+=gap
    }
    // Chalk: balls beside each other on one line that need the same have it together, under one bracket. Its room is the
    // ground between its neighbours on either side, so it is never over another ball, place or chalk.
    groups.forEach((g,gi)=>{
      const lo=gi?(edges[gi-1][1]+edges[gi][0])/2:xa,hi=gi<groups.length-1?(edges[gi][1]+edges[gi+1][0])/2:xb
      for(let i=0;i<g.length;){
        let j=i;while(j+1<g.length&&g[j+1].need===g[i].need)j++
        if(g[i].need){
          const x1=g[i].x,x2=g[j].x+bw,from=i?x1-TIE/2:lo,to=j<g.length-1?x2+TIE/2:hi
          chalk.push({ids:g.slice(i,j+1).map(b=>b.id),balls:g.slice(i,j+1),line:g[i].line,sub:row.sub,x1,x2,from,to,need:g[i].need,side:0,sideRoom:i?0:x1-(gi?edges[gi-1][1]+TIE:xa)-12})
        }
        i=j+1
      }
    })
  }
  const label=needs.kind==='last'||!needs.all.length?'NEED':'+'
  for(const c of chalk){
    const sentence=needs.kind==='last'?c.need:'',teams=sentence?[]:c.need.split(' '),bracket=c.ids.length>1
    // A ball level with first lies right under the goal line: its chalk stands beside it where there is room, as a play is drawn.
    const beside=started&&c.line===0&&c.sideRoom>=60?chalkOf(label,teams,sentence,c.sideRoom,k,2):null
    if(beside&&beside.size>=17&&beside.h<=bh){Object.assign(c,beside,{side:1,above:0});continue}
    Object.assign(c,chalkOf(label,teams,sentence,c.to-c.from-10,k))
    c.above=(bracket?17:7)+c.h
  }
  // The places of balls that lie together are one size: the smallest any of them needs.
  const sized=(list,room)=>{for(const b of list)b.says=placed(b.place,room,k);const cap=Math.min(...list.filter(b=>b.says).map(b=>b.says.size));for(const b of list)b.says=placed(b.place,room,k,cap)}
  sized(turf,bw+TIE-6)
  const placeH=list=>most(list.map(b=>b.says?4+b.says.h:0))
  const chalkAbove=(line,sub)=>most(chalk.filter(c=>c.line===line&&(sub==null||c.sub===sub)).map(c=>c.above))

  // -- What every team still in it needs: said once, under the goal line. It has the first stretch to itself when nobody
  // lies there, and otherwise a band of its own.
  let block=null
  if(needs.all.length&&view.balls.some(b=>!b.out)){
    const words=needs.all.map(up),units=s=>gothic(s,.05),head=up(needs.label||'Need'),headSize=Math.min(12.5*Math.min(k,1.6),(W-2*M)/gothic(head,.12))
    let lines=[words.join('  ')],size=Math.min(23*Math.min(k,1.5),(W-2*M)/units(lines[0]))
    if(size<17&&words.length>1){lines=broken(words,2,units).map(s=>s.replace(/ /g,'  '));size=Math.min(23*Math.min(k,1.5),(W-2*M)/most(lines.map(units)))}
    block={head,headSize,headW:gothic(head,.12)*headSize,lines,size,w:most(lines.map(units))*size,h:headSize+4+lines.length*size*1.04}
  }
  const onLine=line=>turf.filter(b=>b.line===line),level=started?onLine(0):[]
  const shared=!!block&&!stack&&started&&!level.length&&!onLine(1).length
  const A=block&&!shared?Math.ceil(8+block.h+6):0

  // -- How much room a line needs. above: from a line up to the top of the chalk over its balls. below: down to the foot of
  // the places under them. unit: a whole row, when rows stand over each other.
  const lined=turf.filter(b=>!started||b.line>0),above=bh/2+most(lined.map(b=>chalkAbove(b.line))),below=bh/2+placeH(turf)
  const unit=bh+most(turf.map(b=>chalkAbove(b.line)))+placeH(turf)+8,subs=line=>most(onLine(line).map(b=>b.sub))+1
  const level0=level.length?8+chalkAbove(0)+(subs(0)-1)*unit+bh+placeH(level)+5:0
  let spMin=Math.max(44,lined.length?above+3:0,turf.length?below+3:0,shared?8+block.h+labelSize+10:0)
  // Rows over each other: a line's second row hangs under its first, and the next line's chalk starts under that.
  const hang=stack?most(lined.map(b=>(subs(b.line)-1)*unit)):0
  if(stack)spMin=Math.max(spMin,hang+above+below+4)
  // The first stretch alone is as deep as the balls that are level with first need: they lie in it, over the first line.
  const reach=level0?level0+(stack?above:0):0
  const spMax=Math.max(spMin,Math.round(LINE*clamp(W/HOME,.86,1.15)))
  // As it stands now: at the foot of the turf, at the left. Where a ball lies there too it stands under the ball.
  const stands=view.stands?{text:up(view.stands)}:null
  if(stands){stands.size=Math.min(labelBase*Math.min(k,1.6),.62*W/gothic(stands.text,.1));stands.w=gothic(stands.text,.1)*stands.size;stands.h=stands.size}
  const last=started?onLine(n):[],lastBelow=last.length?(subs(n)-1)*unit+below:0
  const crowded=!!stands&&(stack||last.some(b=>b.x<EDGE+stands.w+8))
  const tailNeed=Math.max(lastBelow+(crowded?stands.h+8:0)+8,stands?stands.h+16:0,20)

  // -- The end zone: first place. Words alone, or the balls that are first with the record beside them.
  const zone={small:first.small?up(first.small):'',balls:all.filter(b=>b.where==='ez'),rows:[]}
  const smallSize=zone.small?Math.min(12*Math.min(k,1.6),(W-2*M)/gothic(zone.small,.14)):0,smallH=zone.small?smallSize+2:0
  const others=(first.count||0)>(first.mine||0),zoneWords=zone.balls.length?[others?up(first.name):'',first.record||''].filter(Boolean):zone.small?[up(first.name),first.record||''].filter(Boolean):[up(first.name)]
  const wordTrack=zone.small?.06:.16,wordBase=(zone.small?29:31)*(wideScreen?1.05:1),wordUnits=zoneWords.reduce((s,w)=>s+gothic(w,wordTrack),0),wordGap=zoneWords.length>1?14:0
  let wordSize=zoneWords.length?Math.min(wordBase*Math.min(k,1.4),(W-2*M-wordGap)/wordUnits):0,wordsW=wordUnits*wordSize+wordGap,wordsBeside=false,bwE=0
  if(zone.balls.length){
    const F=zone.balls.length,need=least(zone.balls),perE=Math.max(1,Math.min(F,Math.floor((W-2*M+6)/(need+6))))
    bwE=Math.max(Math.min(need,W-2*M),Math.min(nominal,Math.floor((W-2*M-(perE-1)*6)/perE)))
    for(let i=0;i<F;i+=perE)zone.rows.push(zone.balls.slice(i,i+perE))
    const rowW=zone.rows[0].length*bwE+(zone.rows[0].length-1)*6
    wordsBeside=zone.rows.length===1&&zoneWords.length>0&&rowW+14+wordsW<=W-2*M
  }
  const bhE=bhOf(bwE),zoneRows=zone.rows.length*(bhE+6),wordsUnder=zoneWords.length&&!wordsBeside?wordSize:0
  const ez=Math.ceil(Math.max(zone.balls.length?88*u:wideScreen?58:54,5+smallH+zoneRows+wordsUnder+(zone.balls.length?8:6)))

  // -- The bench: whoever cannot be first this week, right of the words that say so; under them where there is no room beside.
  // On the bench they keep the order they sat down in while games are on.
  const seat=id=>{const i=sat?sat.indexOf(id):-1;return i<0?99:i}
  const out=all.filter(b=>b.where==='bench').sort((a,b)=>seat(a.id)-seat(b.id)||a.i-b.i),bench={h:0,balls:out,label:null}
  if(out.length){
    const text=out.every(b=>view.balls[b.i].none)?'No picks this week':'Can’t reach first this week',need=least(out),size=13*Math.min(k,2),lh=size*1.38
    let perB=out.length,bwB=Math.min(nominal,Math.floor((W-2*M-(out.length-1)*6)/out.length))
    if(bwB<need){perB=Math.max(1,Math.floor((W-2*M+6)/(need+6)));bwB=Math.max(Math.min(need,W-2*M),Math.min(nominal,Math.floor((W-2*M-(perB-1)*6)/perB)))}
    const benchRows=[];for(let i=0;i<out.length;i+=perB)benchRows.push(out.slice(i,i+perB))
    sized(out,bwB+2)
    const rowW=r=>r.length*bwB+(r.length-1)*6,sideRoom=W-2*M-rowW(benchRows[0])-12,words=text.split(' '),units=s=>sansWidth(s,size)
    let lines=null,over=false
    if(benchRows.length===1)for(let L=1;L<=3&&!lines;L++){const tryL=broken(words,L,units);if(most(tryL.map(units))<=sideRoom)lines=tryL}
    if(!lines){over=true;for(let L=1;L<=4;L++){lines=broken(words,L,units);if(most(lines.map(units))<=W-2*M)break}}
    const bhB=bhOf(bwB),rowH=bhB+placeH(out)+10,top=12+(over?lines.length*lh+8:0)
    // Beside the balls the words stand level with the middle of a ball, and never over the bench's edge.
    const tall=lines.length*lh,beside=Math.max(10,top+bhB/2-tall/2)
    bench.h=Math.ceil(Math.max(top+benchRows.length*rowH+4,over?0:beside+tall+10))
    Object.assign(bench,{rows:benchRows,bw:bwB,bh:bhB,rowH,top,over,beside,label:{lines,size,lh,w:most(lines.map(units)),h:tall}})
  }

  // -- Which lines are drawn. All of them while they fit the room at their least. Where they do not, the longest stretch
  // of lines nobody lies on is broken, and the field says so there: first its middle, then all of it. The first line stays,
  // and the lines after a break keep their own numbers.
  const hidden=new Set(),held=new Set(turf.map(b=>b.line))
  // Across a break: room for what hangs under the line before it, the break itself, and what stands over the line after it.
  const y0=ez+A
  const walk=sp=>{
    const at=new Map(),cuts=[];let y=y0+Math.max(0,reach-sp),prev=0
    for(let i=1;i<=n;i++){
      if(hidden.has(i))continue
      if(prev===i-1)y+=sp
      else{
        const under=(prev?held.has(prev):level.length>0)?Math.max(hang+below+4,sp/2):sp/2,over=held.has(i)?Math.max(above+4,sp/2):sp/2
        cuts.push({from:prev+1,to:i-1,y:r1(y+under),h:BREAK,text:(prev+1)+' TO '+(i-1)+' BACK'});y+=under+BREAK+over
      }
      at.set(i,r1(y));prev=i
    }
    return{at,cuts,end:y}
  }
  const tall=sp=>walk(sp).end+Math.max(tailNeed,.5*sp)+bench.h
  if(started&&room>0)for(let pass=0;pass<8&&tall(spMin)>room;pass++){
    const runs=[];let run=[]
    for(let i=1;i<=far;i++){if(!held.has(i))run.push(i);else{if(run.length)runs.push(run);run=[]}}
    const open=r=>r.some(i=>!hidden.has(i)),longest=list=>list.sort((a,b)=>b.length-a.length)[0]
    const hide=longest(runs.filter(r=>r.length>=4).map(r=>r.slice(1,-1)).filter(open))||longest(runs.map(r=>r.filter(i=>i>1)).filter(r=>r.length>=2&&open(r)))
    if(!hide)break
    for(const i of hide)hidden.add(i)
  }

  // -- The card of a stop: a name, one large fact, a line. As tall as the longest line of this week's stops needs.
  const lineSize=14.5*Math.min(k,2),cardLines=clamp(most((view.stops||[]).map(s=>Math.ceil(.95*sansWidth(s.line||'',lineSize)/(W-2*M)))),W<380?2:1,4)
  const card={name:16*Math.min(k,1.5),fact:42*Math.min(k,1.5),line:lineSize,lines:cardLines}
  card.h=Math.max(cardKept||0,Math.ceil(13+card.name+2+card.fact+3+cardLines*lineSize*1.38+11))

  // -- The height, and with it the room between two lines: what the window has, between the least that fits and the most
  // that still looks like a field. Bare turf beyond that is left at the foot.
  // Never so low that a stop of the tour could not show a row whole over its card.
  const frame=card.h+Math.ceil(Math.max(unit,bench.rowH||0,ez)/.84)+8,low=Math.max(Math.ceil(tall(spMin)),frame),high=Math.max(low,Math.ceil(tall(spMax))),H=height>0?Math.max(Math.round(height),low):room>0?clamp(Math.round(room),low,high):high
  let sp=spMin
  if(tall(spMax)<=H)sp=spMax;else{let a=spMin,b=spMax;for(let i=0;i<30;i++){const mid=(a+b)/2;if(tall(mid)<=H)a=mid;else b=mid}sp=a}
  sp=Math.floor(sp*10)/10
  const t0=ez,{at:yOf,cuts:breaks}=walk(sp),marks=[]
  const turfBottom=H-bench.h
  for(const [i,y] of yOf)marks.push({n:i,y,text:started?i+' BACK':'',x:EDGE,w:started?gothic(i+' BACK',.04)*labelSize:0,size:labelSize})
  for(const b of breaks){b.size=Math.min(labelBase*Math.min(k,1.6),20,(W-2*EDGE)/gothic(b.text,.04));b.w=gothic(b.text,.04)*b.size}

  // -- Every ball's own place, its shadow's, and the place written under it.
  const cyOf=b=>b.line===0&&started?y0+8+chalkAbove(0)+bh/2+b.sub*unit:yOf.get(b.line)+b.sub*unit
  for(const b of turf){b.cy=cyOf(b);b.y=b.cy-bh/2}
  // The end zone's own rows, from its top: the small words, the balls, the words.
  {
    const inner=smallH+zoneRows+wordsUnder,top=Math.max(5,(ez-inner)/2-1)
    zone.smallBox=zone.small?{text:zone.small,size:smallSize,x:W/2-gothic(zone.small,.14)*smallSize/2,y:top,w:gothic(zone.small,.14)*smallSize,h:smallSize}:null
    let y=top+smallH
    zone.rows.forEach(r=>{
      const rw=r.length*bwE+(r.length-1)*6+(wordsBeside?14+wordsW:0);let x=W/2-rw/2
      for(const b of r){Object.assign(b,{x,y:y+3,w:bwE,h:bhE,cy:y+3+bhE/2,says:null});x+=bwE+6}
      if(wordsBeside)zone.wordsAt={x:x+8,y:y+3+bhE/2-wordSize/2}
      y+=bhE+6
    })
    if(zoneWords.length&&!wordsBeside)zone.wordsAt={x:W/2-wordsW/2,y:y+(zone.balls.length?0:1)}
    zone.words=[];let x=zone.wordsAt?.x??0
    for(const w of zoneWords){const ww=gothic(w,wordTrack)*wordSize;zone.words.push({text:w,x,y:zone.wordsAt.y,w:ww,h:wordSize,size:wordSize,track:wordTrack});x+=ww+wordGap}
  }
  // The bench's rows, from its top edge.
  if(out.length){
    const top=turfBottom+bench.top
    bench.rows.forEach((r,ri)=>{
      const rw=r.length*bench.bw+(r.length-1)*6;let x=bench.over?W/2-rw/2:W-M-rw
      for(const b of r){Object.assign(b,{x,y:top+ri*bench.rowH,w:bench.bw,h:bench.bh,cy:top+ri*bench.rowH+bench.bh/2});x+=bench.bw+6}
    })
    const l=bench.label;l.x=M;l.y=bench.over?turfBottom+12:turfBottom+bench.beside
    bench.y=turfBottom
  }
  for(const b of all)if(b.says){const s=b.says;b.says={...s,x:clamp(b.x+b.w/2-s.w/2,3,Math.max(3,W-5-s.w)),y:b.y+b.h+4}}

  // -- The chalk's own place, and the bracket that ties it to its balls.
  for(const c of chalk){
    const top=c.balls[0].y,mid=(c.x1+c.x2)/2
    if(c.side){c.x=c.x1-12-c.w;c.y=top+bh/2-c.h/2;c.align='right';c.tick={x:c.x1-9,y:top+bh/2-1,w:6,h:2};c.bar=null;continue}
    const bracket=c.ids.length>1,foot=top-(bracket?17:7)
    c.x=clamp(mid-c.w/2,c.from+5,Math.max(c.from+5,c.to-5-c.w));c.y=foot-c.h;c.align='center'
    c.bar=bracket?{x:c.x1+bw/2,y:top-10,w:c.x2-c.x1-bw,h:2,stem:clamp(mid,c.x+4,c.x+c.w-4)}:null;c.tick=null
  }
  if(block){
    const top=t0+8
    block.headBox={x:W/2-block.headW/2,y:top,w:block.headW,h:block.headSize};block.box={x:W/2-block.w/2,y:top+block.headSize+4,w:block.w,h:block.lines.length*block.size*1.04}
  }
  if(stands){stands.x=EDGE;stands.y=turfBottom-8-stands.h}

  // -- What comes back. boxes: everything that may never lie over anything else, by what it is, for whoever checks.
  const box=(kind,o,more={})=>({kind,x:r1(o.x),y:r1(o.y),w:r1(o.w),h:r1(o.h),...more})
  const balls=all.map(b=>({id:b.id,name:b.name,where:b.where,line:b.where==='turf'?b.line:null,tone:b.tone,x:r1(b.x),y:r1(b.y),w:b.w,h:r1(b.h),cy:r1(b.cy),place:b.says?{text:b.place,lines:b.says.lines,size:r1(b.says.size),x:r1(b.says.x),y:r1(b.says.y),w:r1(b.says.w),h:r1(b.says.h)}:null}))
  const boxes=[...balls.map(b=>box('ball',b,{id:b.id})),...balls.filter(b=>b.place).map(b=>box('place',b.place,{id:b.id})),
    ...chalk.map(c=>box('chalk',c,{ids:c.ids})),...chalk.filter(c=>c.bar).map(c=>box('bar',{x:c.bar.x,y:c.bar.y-8,w:c.bar.w,h:15},{ids:c.ids})),
    ...marks.filter(m=>m.text).map(m=>box('number',{x:m.x,y:m.y-3-m.size,w:m.w,h:m.size},{n:m.n})),...breaks.map(b=>box('break',{x:0,y:b.y,w:W,h:b.h})),
    ...(block?[box('all',block.headBox),box('all',block.box)]:[]),...(zone.smallBox?[box('zone',zone.smallBox)]:[]),...zone.words.map(w=>box('zone',w)),
    ...(stands?[box('stands',stands)]:[]),...(bench.label?[box('bench',bench.label)]:[])]
  return{W,H,low,high,k,sp,n,ez,turfBottom,gut,stack,base:Math.max(nominal,...all.map(b=>b.w)),started,over:!!view.over,order:turf.map(b=>b.id),seats:out.map(b=>b.id),balls,
    lines:marks.map(m=>({n:m.n,y:m.y,text:m.text,size:r1(m.size),w:r1(m.w)})),breaks,
    chalk:chalk.map(c=>({ids:c.ids,lines:c.lines,size:r1(c.size),x:r1(c.x),y:r1(c.y),w:r1(c.w),h:r1(c.h),align:c.align,label:label==='NEED',bar:c.bar&&{x:r1(c.bar.x),y:r1(c.bar.y),w:r1(c.bar.w),stem:r1(c.bar.stem),top:r1(c.y+c.h+1)},tick:c.tick})),
    all:block&&{head:block.head,headSize:r1(block.headSize),headBox:block.headBox,lines:block.lines,size:r1(block.size),box:block.box},
    zone:{small:zone.smallBox,words:zone.words.map(w=>({...w,x:r1(w.x),y:r1(w.y),w:r1(w.w),size:r1(w.size)})),ids:zone.balls.map(b=>b.id)},
    stands:stands&&{text:stands.text,size:r1(stands.size),x:stands.x,y:r1(stands.y),w:r1(stands.w),h:r1(stands.h)},
    bench:out.length?{y:bench.y,h:bench.h,ids:out.map(b=>b.id),label:{lines:bench.label.lines,size:r1(bench.label.size),lh:r1(bench.label.lh),x:bench.label.x,y:r1(bench.label.y),w:r1(bench.label.w),h:r1(bench.label.h)}}:null,
    card,boxes}
}

// ---- Where the camera stands for a stop. target: 'first', or a ball's id, or null (words over the whole field). sight:
// how much of the picture is out of sight at its top and its foot. What comes back is one translate and one scale for the
// picture (from its top left corner), the pool of light, the dash under what the stop is about, and the balls the frame
// would cut, which fade. The camera never shows past the picture's edge, and what the stop is about is whole, above the card.
const union=list=>{const x=Math.min(...list.map(b=>b.x)),y=Math.min(...list.map(b=>b.y));return{x,y,w:Math.max(...list.map(b=>b.x+b.w))-x,h:Math.max(...list.map(b=>b.y+b.h))-y}}
export function fieldShot(plan,target,{top=0,foot=0}={}){
  const {W,H}=plan,cardTop=H-foot-plan.card.h,roomH=cardTop-top
  if(roomH<96)return null
  if(target==null)return{x:0,y:0,s:1,lift:foot,cut:[],spot:null,dash:null,box:null}
  const me=target==='first'?null:plan.balls.find(b=>b.id===target)
  if(target!=='first'&&!me)return null
  const inZone=target==='first'||me.where==='ez',of=b=>[b,...(b.place?[b.place]:[]),...plan.chalk.filter(c=>c.ids.includes(b.id))]
  // Everything on the same row comes into the frame with it: tied balls, their places and their chalk.
  const row=inZone?[...plan.boxes.filter(b=>b.kind==='zone'),...plan.balls.filter(b=>b.where==='ez')]
    :plan.balls.filter(b=>b.where===me.where&&Math.abs(b.cy-me.cy)<1).flatMap(of)
  let box=union(row)
  const scale=b=>Math.max(1,Math.min(ZOOM,.94*W/b.w,.84*roomH/b.h))
  let s=scale(box)
  // First place takes the row nearest to it into the frame, if it can still be seen from close.
  if(target==='first'){
    const turf=plan.balls.filter(b=>b.where==='turf'),near=turf.length?Math.min(...turf.map(b=>b.cy)):null
    if(near!=null){const both=union([box,...turf.filter(b=>Math.abs(b.cy-near)<1).flatMap(of)]);if(scale(both)>=1.4){box=both;s=scale(both)}}
  }
  s=Math.floor(s*1000)/1000
  const cx=box.x+box.w/2,cy=box.y+box.h/2
  const x=clamp(W/2-cx*s,W-W*s,0),y=clamp(top+.56*roomH-cy*s,cardTop-H*s,0)
  const seen=b=>b.x*s+x>=-.5&&(b.x+b.w)*s+x<=W+.5&&b.y*s+y>=top-.5&&(b.y+b.h)*s+y<=cardTop+.5,gone=b=>(b.x+b.w)*s+x<=0||b.x*s+x>=W||(b.y+b.h)*s+y<=top||b.y*s+y>=cardTop
  if(!seen(box))return null
  const lit=inZone?box:me,spot={x:r1(lit.x+lit.w/2),y:r1(lit.y+lit.h/2),rx:r1(inZone?lit.w*.62+14:me.w*.8),ry:r1(inZone?lit.h*.7+10:me.w*.63)}
  const under=inZone?plan.zone.words.length?union(plan.zone.words):box:me.place||me
  return{x:r1(x),y:r1(y),s,lift:foot,box,spot,dash:{x:r1(under.x),y:r1(under.y+under.h+3),w:r1(under.w)},cut:plan.balls.filter(b=>!seen(b)&&!gone(b)).map(b=>b.id)}
}

// ---- The page part. doc is the page's document, or a stand-in with the handful of methods used here. covers: answers the
// bars of the page that can stand over the picture (the tabs at its foot), for the height the field takes and for the tour.
// What comes back: root (put it into Home), draw(view) for every new scene and draw(null) when there is none, and motion
// (paused, saving, toggle), which is this visit's and is kept nowhere.
const SVG='http://www.w3.org/2000/svg',LENS='M0 29A57.6 57.6 0 0 1 100 29A57.6 57.6 0 0 1 0 29Z'
const listed=names=>names.length<3?names.join(' and '):names.slice(0,-1).join(', ')+' and '+names.at(-1)
export function footballField(doc,{covers=()=>[]}={}){
  const view=doc.defaultView||{}
  const el=(tag,cls,text)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n}
  const draw2=tag=>doc.createElementNS?.(SVG,tag)??doc.createElement(tag)
  const set=(n,s)=>{if(n.textContent!==s)n.textContent=s}
  const attr=(n,k,v)=>{if(n.getAttribute(k)!==v)n.setAttribute(k,v)}
  const cls=(n,name)=>{if(n.className!==name)n.className=name}
  // A style is written only when it changes, so a check that changed nothing touches nothing.
  const put=(n,key,value)=>{const had=n.fbfStyle||(n.fbfStyle={});if(had[key]===value)return;had[key]=value;if(key.startsWith('--'))n.style.setProperty(key,value);else n.style[key]=value}
  const at=(n,x,y,s=1)=>put(n,'transform','translate('+x+'px,'+y+'px)'+(s!==1?' scale('+s+')':''))
  const px=v=>v+'px',quietly=n=>{n.setAttribute('aria-hidden','true');return n}

  const root=el('section','fbf'),top=el('div','fbf-top'),answer=el('h2','fbf-answer'),pause=el('button','fbf-pause')
  const win=el('div','fbf-win'),said=el('p','pc-sr'),pic=el('div','fbf-pic')
  const bands=quietly(el('div','fbf-bands')),zone=quietly(el('i','fbf-zone')),firstWords=quietly(el('div','fbf-first')),small=el('span','fbf-small')
  const allBox=quietly(el('div','fbf-all')),chalks=quietly(el('div','fbf-chalks')),benchBox=quietly(el('i','fbf-bench')),benchSays=quietly(el('p','fbf-out')),stands=quietly(el('span','fbf-stands'))
  const ballBox=el('div','fbf-balls'),ghosts=quietly(el('div','fbf-was')),spot=quietly(el('i','fbf-spot')),dash=quietly(el('i','fbf-dash'))
  const card=quietly(el('div','fbf-card')),lines=[el('b'),el('strong'),el('span')],clock=quietly(el('i','fbf-clock')),clock2=quietly(el('i','fbf-clock')),clock3=quietly(el('i','fbf-clock')),probe=quietly(el('i','fbf-probe'))
  const strip=el('a','fbf-strip'),track=el('span','fbf-track'),runBox=el('span','fbf-run'),foot=el('div','fbf-foot'),moved=el('p','pc-sr')
  pause.type='button';pause.hidden=true;moved.setAttribute('aria-live','polite')
  win.setAttribute('role','group');win.setAttribute('aria-label','The field: where your four stand')
  strip.href='./?view=games';strip.setAttribute('data-view-target','games');strip.hidden=true
  firstWords.append(small);card.append(...lines);track.append(runBox);strip.append(track)
  pic.append(bands,zone,firstWords,allBox,stands,chalks,benchBox,benchSays,ballBox,ghosts,spot,dash)
  win.append(said,pic,card,clock,clock2,clock3);top.append(answer,pause);root.append(top,win,strip,foot,moved,probe)
  root.hidden=true
  // There is a tour only where the browser can cut the picture to its window and keep the time itself.
  const tours=view.CSS?.supports?.('overflow','clip')===true&&typeof clock.animate==='function'
  root.setAttribute('data-tour','off');root.setAttribute('data-step','');root.setAttribute('data-glide','off')

  const motion=raceMotion(view,()=>flow())
  const ms=()=>view.performance?.now()??Date.now()
  const calm=()=>!!view.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const still=()=>calm()||doc.hidden===true
  // A screen that cannot keep up with motion is shown none of it.
  const slow=()=>!!view.matchMedia?.('(update: slow)').matches
  // Out of sight on another tab of the app (its box is 0 wide): nothing is laid out there, and nothing moves.
  const away=()=>!(win.clientWidth>0)
  let seen=true
  const quiet=()=>still()||motion.paused||!seen
  // Whether there is motion to stop: the control that stops it is there only then, and so before the answer beside it is measured.
  const runs=()=>tours&&(now?.stops||[]).length>0&&!still()&&!slow()&&!motion.saving
  // now: the view on the page. plan: where everything is. size: what was measured. keep: what holds while games are on.
  // stale: the picture is owed a measuring (it was away, or has never been seen). run: a score being told.
  let now=null,plan=null,size=null,keep=null,sig='',stale=true,run=null,chalkSig='',crawls=false,td=0
  const balls=new Map(),bandOf=new Map(),breakOf=new Map(),cells=new Map(),words=[]

  // ---- Words: everything that is read rather than seen. Written on every new view, before anything is measured.
  const stopOf=id=>now?.stops?.find(s=>s.id===id)
  function say(){
    set(answer,now.answer||'')
    const f=now.first,need=now.needs
    set(said,unbroken([now.started&&f?.name?(f.small||'First place')+': '+f.name+(f.record?', '+f.record:'')+'.':'',now.stands?now.stands+'.':'',need?.all?.length?(need.label||'Need')+' '+listed(need.all)+'.':''].filter(Boolean).join(' ')))
    for(const p of [...foot.children].slice(now.foot.length))p.remove()
    now.foot.forEach((text,i)=>{const p=foot.children[i]||foot.appendChild(el('p'));set(p,unbroken(text))})
    // The strip: the games on now, or the next to start. bright: a team somebody still in it needs. A space stands between
    // its parts, which draws nothing in a row of boxes, so that its words are the ones its name says.
    const games=now.strip||[];strip.hidden=!games.length
    const here=new Set(),label=now.stripLabel||''
    if(label){if(!cells.has('label')){const s=el('span','fbf-next');cells.set('label',{box:s});runBox.insertBefore(s,runBox.firstChild)}set(cells.get('label').box,label+' ')}
    else if(cells.has('label')){cells.get('label').box.remove();cells.delete('label')}
    games.forEach(g=>{
      here.add(g.index)
      let c=cells.get(g.index)
      if(!c){c={box:el('span','fbf-game'),away:el('b'),home:el('b'),when:el('i')};c.box.append(c.away,' ',c.home,' ',c.when,' ');cells.set(g.index,c)}
      if(c.box.parentNode!==runBox)runBox.append(c.box)
      const pre=g.as==null
      set(c.away,pre?g.away+' at '+g.home:g.away+' '+g.as);set(c.home,pre?'':g.home+' '+g.hs);set(c.when,g.clock||'')
      cls(c.away,(pre||g.bright?.away?'is-on':'')+(c.hit===g.away?' is-hit':''));cls(c.home,(g.bright?.home?'is-on':'')+(c.hit===g.home?' is-hit':''))
    })
    for(const [key,c] of cells)if(key!=='label'&&!here.has(key)){c.box.remove();cells.delete(key)}
    attr(strip,'aria-label','Games. '+[label,...games.map(g=>g.as==null?g.away+' at '+g.home+', '+(g.clock||''):g.away+' '+g.as+', '+g.home+' '+g.hs+', '+(g.clock||''))].filter(Boolean).join('. ')+'.')
  }
  // Whether the strip's games fit side by side. Where they do not, the strip crawls; where nothing may move, it wraps.
  function stripFits(){
    const games=now.strip||[],W=size?.W||HOME
    const wide=games.reduce((w,g)=>w+(g.as==null?gothic(g.away+' AT '+g.home,.04)*18:(gothic(g.away+' '+g.as,.04)+gothic(g.home+' '+g.hs,.04))*18+10)+sansWidth(g.clock||'',12)+34,now.stripLabel?60:0)
    crawls=games.length>1&&wide*(size?.k||1)>W-2*M
    put(strip,'--fbf-crawl',Math.max(12,Math.round(wide/32))+'s')
  }

  // ---- Measuring: the picture's width, the height the window has for it, and how large letters really are. Read when
  // the window changes and when Home comes into sight, and never on a score.
  function measure(){
    const W=Math.min(Math.floor(win.clientWidth||0),MOST);if(!(W>0))return null
    const box=win.getBoundingClientRect?.(),tall=doc.documentElement?.clientHeight||view.innerHeight||0
    let bars=0
    for(const bar of covers()||[]){const b=bar?.getBoundingClientRect?.();if(b&&b.height>0&&b.top>tall/2)bars+=b.height}
    const under=(strip.offsetHeight||0)+(foot.offsetHeight||0),letter=probe.getBoundingClientRect?.().width
    const room=box&&tall?Math.max(0,Math.round(tall-bars-(box.top+(view.scrollY||0))-under-8)):0
    return{W,room,tall,k:letter>0?Math.round(letter/5)/20:1}
  }
  function lay(){
    plan=fieldPlan(now,{width:size.W,room:size.room,letters:size.k,...(keep?{height:keep.H,lines:keep.n,order:keep.order,bench:keep.seats,card:keep.card}:{})})
    keep={H:plan.H,n:plan.n,order:plan.order,seats:plan.seats,card:plan.card.h}
    stripFits()
  }

  // ---- Putting it there. Three parts, which a score tells one after the other and everything else does at once: move
  // (where things are), swap (what is written on them, and which ball is leather or pencil), chalkUp (the chalk).
  const places=plan=>new Map(plan.balls.map(b=>[b.id,b]))
  function move(){
    const {W,H,ez}=plan
    put(win,'height',px(H));put(pic,'width',px(W));put(pic,'height',px(H));put(root,'--fbf-w',px(W));put(root,'--fbf-b',px(plan.base));put(root,'--fbf-card',px(plan.card.h))
    at(zone,0,ez);at(benchBox,0,plan.bench?plan.bench.y:H)
    // The lines: each is a band of turf from its line down to the next, so the mowing follows the lines.
    const ys=[{n:0,y:ez,text:''},...plan.lines],here=new Set()
    ys.forEach((l,i)=>{
      here.add(l.n)
      let b=bandOf.get(l.n)
      if(!b){b={box:el('i','fbf-band'),label:el('span','fbf-yd')};b.box.append(b.label);bandOf.set(l.n,b);bands.append(b.box)}
      at(b.box,0,l.y);put(b.box,'height',px(Math.max(0,r1((ys[i+1]?.y??H)-l.y))));cls(b.box,'fbf-band'+(i%2?' is-odd':'')+(l.n?'':' is-goal'))
      if(l.n)put(b.label,'fontSize',px(r1(l.size/plan.k)))
    })
    for(const [n,b] of bandOf)if(!here.has(n)){b.box.remove();bandOf.delete(n)}
    const cut=new Set()
    for(const b of plan.breaks){
      const key=b.from+'-'+b.to;cut.add(key)
      let node=breakOf.get(key)
      if(!node){node=el('i','fbf-break');node.append(el('span'));breakOf.set(key,node);bands.append(node)}
      at(node,0,b.y);put(node.firstElementChild,'fontSize',px(r1(b.size/plan.k)));set(node.firstElementChild,b.text)
    }
    for(const [key,node] of breakOf)if(!cut.has(key)){node.remove();breakOf.delete(key)}
    for(const b of plan.balls){
      let k=balls.get(b.id)
      if(!k){
        k={box:el('button','fbf-ball'),shade:quietly(el('i','fbf-shade')),fb:ball(b.name,b.tone,doc),place:quietly(el('span','fbf-place'))}
        k.box.type='button';k.box.addEventListener('click',()=>press(b.id));k.box.append(k.shade,k.fb);ballBox.append(k.box,k.place);balls.set(b.id,k)
      }
      at(k.box,b.x,b.y,Math.round(b.w/plan.base*1e4)/1e4)
      if(b.place){at(k.place,b.place.x,b.place.y);put(k.place,'width',px(b.place.w))}
    }
    for(const [id,k] of balls)if(!plan.balls.some(b=>b.id===id)){k.box.remove();k.place.remove();balls.delete(id)}
    const z=plan.zone
    if(z.small)at(small,z.small.x,z.small.y)
    z.words.forEach((w,i)=>{const node=words[i]||(words[i]=firstWords.appendChild(el('span','fbf-word')));at(node,w.x,w.y)})
    if(plan.stands)at(stands,plan.stands.x,plan.stands.y)
    if(plan.bench){const l=plan.bench.label;at(benchSays,l.x,l.y);put(benchSays,'width',px(Math.ceil(l.w)+1))}
  }
  function swap(){
    const k0=plan.k
    for(const [n,b] of bandOf)set(b.label,plan.lines.find(l=>l.n===n)?.text||'')
    for(const b of plan.balls){
      const k=balls.get(b.id),stop=stopOf(b.id),need=now.needs?.by?.find(x=>x.ids.includes(b.id))
      nameBall(k.fb,b.name,b.w,k0);cls(k.fb,'fb'+(b.tone?' is-'+b.tone:'')+(k.fb.classList?.contains('is-plain')?' is-plain':''))
      cls(k.box,'fbf-ball is-'+b.where+(k.cut?' is-cut':''));cls(k.place,'fbf-place is-'+b.where+(k.cut?' is-cut':''))
      set(k.place,b.place?b.place.lines.join('\n'):'');if(b.place)put(k.place,'fontSize',px(r1(b.place.size/k0)))
      // What a ball says to whoever cannot see the picture: its stop's own words, and the team it needs.
      attr(k.box,'aria-label',(stop?[stop.name,stop.fact].filter(Boolean).join(', ')+'. '+stop.line:b.name+(b.place?.text?', '+b.place.text:'')+(b.place?.text||!b.name.endsWith('.')?'.':''))+(need&&!b.tone&&!/\bNeeds? /.test((stop?.fact||'')+' '+(stop?.line||''))?' Needs '+need.teams.join(', ')+'.':''))
    }
    const z=plan.zone
    small.hidden=!z.small;if(z.small){set(small,z.small.text);put(small,'fontSize',px(r1(z.small.size/k0)))}
    words.forEach((node,i)=>{const w=z.words[i];node.hidden=!w;if(!w)return;set(node,w.text);put(node,'fontSize',px(r1(w.size/k0)));put(node,'letterSpacing',w.track+'em')})
    stands.hidden=!plan.stands;if(plan.stands){set(stands,plan.stands.text);put(stands,'fontSize',px(r1(plan.stands.size/k0)))}
    benchSays.hidden=!plan.bench
    if(plan.bench){const l=plan.bench.label;set(benchSays,l.lines.join('\n'));put(benchSays,'fontSize',px(r1(l.size/k0)));put(benchSays,'lineHeight',px(r1(l.lh/k0)))}
    attr(root,'data-state',now.state||'');attr(root,'data-zone',z.ids.length?'open':'shut')
  }
  function chalkUp(){
    const k0=plan.k,mark=JSON.stringify([plan.chalk,plan.all,k0])
    if(mark===chalkSig)return
    chalkSig=mark
    const made=[]
    for(const c of plan.chalk){
      const box=el('div','fbf-chalk');at(box,c.x,c.y);put(box,'width',px(c.w));put(box,'fontSize',px(r1(c.size/k0)));put(box,'textAlign',c.align)
      c.lines.forEach((text,i)=>{
        const line=el('span')
        if(c.label&&!i&&text.startsWith('NEED')){line.append(el('i',null,'NEED'),el('b',null,text.slice(4)))}else line.textContent=text
        box.append(line)
      })
      made.push(box)
      if(c.bar){const bar=el('i','fbf-bar'),stem=el('i');at(bar,c.bar.x,c.bar.y);put(bar,'width',px(c.bar.w));put(stem,'left',px(r1(c.bar.stem-c.bar.x-1)));put(stem,'top',px(r1(c.bar.top-c.bar.y)));put(stem,'height',px(r1(c.bar.y-c.bar.top)));bar.append(stem);made.push(bar)}
      if(c.tick){const tick=el('i','fbf-tick');at(tick,c.tick.x,c.tick.y);made.push(tick)}
    }
    chalks.replaceChildren(...made)
    const a=plan.all,rows=[]
    if(a){
      const head=el('span','fbf-need',a.head);at(head,a.headBox.x,a.headBox.y);put(head,'fontSize',px(r1(a.headSize/k0)));rows.push(head)
      const teams=el('div','fbf-teams');at(teams,a.box.x,a.box.y);put(teams,'width',px(Math.ceil(a.box.w)));put(teams,'fontSize',px(r1(a.size/k0)))
      for(const text of a.lines)teams.append(el('span',null,text))
      rows.push(teams)
    }
    allBox.replaceChildren(...rows)
  }
  const all=()=>{move();swap();chalkUp()}

  // ---- Less motion: nothing travels. Where each ball was stays in dashed chalk, with the way it came, for fifteen seconds.
  let ghostClock=null
  function clearGhosts(){
    ghostClock?.cancel();ghostClock=null
    if(ghosts.firstElementChild)ghosts.replaceChildren()
    for(const c of cells.values())if(c.hit){c.hit='';c.away&&cls(c.away,c.away.className.replace(' is-hit',''));c.home&&cls(c.home,c.home.className.replace(' is-hit',''))}
  }
  function lasting(){
    if(typeof clock3.animate!=='function')return
    const t=ghostClock=clock3.animate([{opacity:0},{opacity:0}],{duration:TOUR.rest});t.onfinish=()=>{if(ghostClock===t){ghostClock=null;clearGhosts()}}
  }
  function leave(before){
    const then=places(before),art=draw2('svg'),groups=new Map()
    art.setAttribute('viewBox','0 0 '+plan.W+' '+plan.H);art.setAttribute('width',plan.W);art.setAttribute('height',plan.H)
    for(const b of plan.balls){
      const o=then.get(b.id);if(!o||Math.abs(o.x-b.x)<1&&Math.abs(o.y-b.y)<1)continue
      const lens=draw2('path');lens.setAttribute('d',LENS);lens.setAttribute('transform','translate('+o.x+' '+o.y+') scale('+r1(o.w)/100+')');art.append(lens)
      const key=o.where+'|'+o.cy+'|'+b.where+'|'+b.cy,g=groups.get(key)||{from:[],to:[],o,b};g.from.push(o.x+o.w/2);g.to.push(b.x+b.w/2);groups.set(key,g)
    }
    // The way they came: one dashed line for the balls that went together, from over where they were to under where they are.
    for(const g of groups.values()){
      const mean=list=>list.reduce((a,b)=>a+b,0)/list.length,up=g.b.cy<g.o.cy,x1=mean(g.from),x2=mean(g.to)
      const y1=up?g.o.y-10:g.o.y+g.o.h+10,y2=up?g.b.y+g.b.h+(g.b.place?g.b.place.h+12:8):g.b.y-12
      if((up?y1-y2:y2-y1)<24)continue
      const way=draw2('path'),head=draw2('path'),a=Math.atan2(y2-y1,x2-x1),tip=(d,turn)=>r1(x2-d*Math.cos(a+turn))+' '+r1(y2-d*Math.sin(a+turn))
      way.setAttribute('d','M'+r1(x1)+' '+r1(y1)+'L'+tip(9,0));head.setAttribute('d','M'+r1(x2)+' '+r1(y2)+'L'+tip(12,.5)+'L'+tip(12,-.5)+'Z');head.setAttribute('class','is-tip');art.append(way,head)
    }
    ghosts.replaceChildren(art)
  }
  // The strip's cell for the team that scored stands inverted while the score is told.
  function hit(news){
    for(const g of news.games||[]){const c=cells.get(g.index);if(c&&g.team){c.hit=g.team;const side=c.away.textContent.startsWith(g.team+' ')?c.away:c.home;cls(side,(side.className.replace(' is-hit','')+' is-hit').trim())}}
  }

  // ---- A score: the camera comes home, the score is said on the card, the balls travel (the chalk goes first, places and
  // pencil change midway, the new chalk comes last), and the tour goes on with whoever moved most. Each part's time is one
  // animation of nothing, so there is no timer and no frame is asked for.
  const PARTS={game:STEPS.game,move:STEPS.move/2,mid:STEPS.move/2,land:400}
  function step(name){
    run.step=name;attr(root,'data-step',name)
    if(name==='move'){attr(root,'data-glide','on');move()}
    else if(name==='mid')swap()
    else if(name==='land'){chalkUp();if(run.scored)attr(root,'data-td',String(td^=1))}
    const t=run.clock=clock2.animate([{opacity:0},{opacity:0}],{duration:PARTS[name]})
    t.onfinish=()=>{if(run?.clock!==t)return;const next={game:'move',move:'mid',mid:'land'}[name];if(next)step(next);else settle()}
  }
  // Once it is over the tour goes on, unless a picture is about to be drawn, which sees to the tour itself.
  function settle(drawing=false){
    if(!run)return
    run.clock?.cancel();run=null
    attr(root,'data-step','');attr(root,'data-glide','off')
    if(plan)all()
    clearGhosts()
    if(!drawing)tour()
  }
  // Whoever moved most lines, then most places: the next stop. On the bench nobody moves a line.
  function mover(was){
    const rank=b=>+(/\d+/.exec(b.place||'')?.[0]??0),old=new Map(was.balls.map(b=>[b.id,b]));let best=null
    for(const b of now.balls){
      const o=old.get(b.id);if(!o)continue
      const went=[(o.out&&b.out?0:Math.abs((o.back??99)-(b.back??99)))+(o.first!==b.first||o.out!==b.out?1:0),Math.abs(rank(o)-rank(b))]
      if((went[0]||went[1])&&(!best||went[0]>best.went[0]||went[0]===best.went[0]&&went[1]>best.went[1]))best={id:b.id,went}
    }
    return best&&stopOf(best.id)?'entry:'+best.id:''
  }

  // ---- The tour. Each part of a stop is one mark on the root (data-tour) and the sheet draws it: 'pick' (the whole field,
  // and light on what comes next), 'go' (the camera travels there and the card comes up), 'hold' (it stands, and a line
  // fills), 'back' (the whole field again). 'off': nothing to tour, or nobody to see it. 'held': paused. 'wait': a score is
  // being told. 'home' and 'rest': somebody took over. 'show': a ball was pressed, and its words stay up.
  const trip={phase:'off',key:'',next:'',shot:null,clock:null,since:0,ms:0,keyed:false,shown:null}
  const touring=()=>trip.phase==='pick'||trip.phase==='go'||trip.phase==='hold'||trip.phase==='back'
  function begin(phase,time=0){
    trip.clock?.cancel();trip.clock=null
    Object.assign(trip,{phase,ms:time,since:ms()})
    if(phase!=='show')trip.shown=null
    put(root,'--fbf-t',(phase==='show'?TOUR.go:time||TOUR.home)+'ms');attr(root,'data-tour',phase)
    // A ball the frame would cut fades out while the camera is away.
    const far=phase==='go'||phase==='hold'||phase==='show'?new Set(trip.shot?.cut||[]):null
    for(const [id,k] of balls){const cut=!!far?.has(id);if(k.cut!==cut){k.cut=cut;k.box.classList.toggle('is-cut',cut);k.place.classList.toggle('is-cut',cut)}attr(k.box,'aria-pressed',String(trip.shown===id))}
    if(!time||typeof clock.animate!=='function')return
    const t=trip.clock=clock.animate([{opacity:0},{opacity:0}],{duration:time})
    t.onfinish=()=>{if(trip.clock===t){trip.clock=null;turn()}}
  }
  function caption(s){
    set(lines[0],s.name||'');set(lines[1],s.fact||'');set(lines[2],unbroken(s.line||''))
    const W=plan?.W||HOME,k0=plan?.k||1,want=plan?plan.card.fact:42
    put(lines[1],'fontSize',px(r1(Math.min(want,(W-2*M)/Math.max(.1,gothic(s.fact||'',.02)))/k0)))
    if(plan){put(lines[0],'fontSize',px(r1(plan.card.name/k0)));put(lines[2],'fontSize',px(r1(plan.card.line/k0)))}
  }
  // How much of the picture is out of sight: above the screen or under a bar at its top, below the screen or under one at
  // its foot. Read once for each stop, before it starts, and never while anything moves.
  function sight(){
    const box=win.getBoundingClientRect?.(),tall=box?.height
    if(!(tall>0))return null
    let top=Math.max(0,-box.top),under=Math.max(0,box.bottom-(view.innerHeight||doc.documentElement?.clientHeight||box.bottom))
    for(const bar of covers()||[]){
      const b=bar?.getBoundingClientRect?.()
      if(!b||!(b.height>0)||b.bottom<=box.top||b.top>=box.bottom)continue
      if(b.top+b.height/2<box.top+tall/2)top=Math.max(top,b.bottom-box.top);else under=Math.max(under,box.bottom-b.top)
    }
    return{top:Math.round(top),foot:Math.round(under)}
  }
  // Everything the sheet needs for a stop, written once, before anything moves.
  function frame(s,shot){
    caption(s)
    for(const [name,value] of [['--fbf-x',px(shot.x)],['--fbf-y',px(shot.y)],['--fbf-s',String(shot.s)],['--fbf-lift',px(shot.lift||0)]])put(root,name,value)
    attr(root,'data-mark',shot.spot?plan.balls.find(b=>b.id===s.id)?.where==='bench'?'bench':'on':'off')
    if(shot.spot){put(spot,'--fbf-sx',px(shot.spot.x));put(spot,'--fbf-sy',px(shot.spot.y));put(spot,'--fbf-rx',px(shot.spot.rx));put(spot,'--fbf-ry',px(shot.spot.ry))}
    if(shot.dash){at(dash,shot.dash.x,shot.dash.y);put(dash,'width',px(shot.dash.w))}
    card.className='fbf-card'+(s.key==='first'?' is-first':'')
  }
  const targetOf=s=>s.key==='first'?'first':s.id
  function aimAt(){
    const stops=now?.stops||[],n=stops.length
    if(!n||!plan)return begin('off')
    const asked=stops.findIndex(s=>s.key===trip.next),first=asked>=0?asked:(stops.findIndex(s=>s.key===trip.key)+1)%n,out=sight()||{}
    // Where part of the picture is out of sight, the next stop is the next one that would be seen whole over its words.
    // If there is none the tour rests, and looks again after that.
    let s=null,shot=null
    for(let i=0;i<n&&!shot;i++){s=stops[(first+i)%n];shot=fieldShot(plan,targetOf(s),out)}
    if(!shot)return begin('rest',TOUR.rest)
    Object.assign(trip,{next:'',key:s.key,shot});frame(s,shot);begin('pick',TOUR.pick)
  }
  function turn(){
    const {phase}=trip
    if(phase==='pick')begin('go',TOUR.go)
    else if(phase==='go')begin('hold',TOUR.hold)
    else if(phase==='hold')begin('back',TOUR.back)
    else if(phase==='show')begin('home',TOUR.back)
    else if(phase==='home')begin('rest',TOUR.rest)
    // Whoever came by keyboard and is still in the picture is left alone for as long as they stay.
    else if(phase==='rest'&&trip.keyed&&pic.contains?.(doc.activeElement))begin('rest',TOUR.rest)
    else tour(true)
  }
  // Whether there is a tour now. It starts, and starts again, from the whole field.
  function tour(next=false){
    const can=tours&&!!now&&!!plan&&(now.stops||[]).length>0
    const want=!can||still()||slow()||motion.saving||!seen||away()?'off':motion.paused?'held':run?'wait':'on'
    // Words a press brought up stay where nothing moves: they are not part of the tour.
    if(trip.phase==='show'&&!next&&want!=='wait'&&plan)return
    if(want==='on'){if(next||!touring()&&trip.phase!=='home'&&trip.phase!=='rest')aimAt()}
    else if(trip.phase!==want)begin(want)
  }
  // Somebody takes over, by a touch, a key or the focus: the camera comes home at once and the picture is theirs, whole
  // and still, for fifteen seconds.
  function hands(keyed,target){
    trip.keyed=keyed
    if(trip.phase==='show'){if(!target?.closest?.('.fbf-ball'))tours&&!still()?begin('home',TOUR.home):begin('off');return}
    const left=trip.phase==='back'?TOUR.back-(ms()-trip.since):0
    if(trip.phase==='go'||trip.phase==='hold'||trip.phase==='back')begin('home',Math.min(TOUR.back,Math.max(TOUR.home,Math.ceil(left))))
    else if(trip.phase==='pick'||trip.phase==='rest')begin('rest',TOUR.rest)
  }
  // A ball is pressed: the camera goes to it and its words come up; where nothing may move, the words alone. Pressed
  // again, they go.
  function press(id){
    if(!plan||!now)return
    settle()
    const s=stopOf(id)
    if(!s)return
    if(trip.phase==='show'&&trip.shown===id)return tours&&!still()?begin('home',TOUR.home):begin('off')
    const moving=tours&&!still()&&!slow(),shot=(moving?fieldShot(plan,id,sight()||{}):null)||{...fieldShot(plan,null,{}),...(moving?{}:{spot:fieldShot(plan,id,{})?.spot||null,dash:fieldShot(plan,id,{})?.dash||null})}
    // Where the picture stays still, the card stands over the ball it is about when it would otherwise lie on it.
    const b=plan.balls.find(x=>x.id===id);if(!moving&&b.y+b.h>plan.H-plan.card.h&&b.y-10>=plan.card.h)shot.lift=Math.round(plan.H-b.y+10)
    Object.assign(trip,{key:s.key,next:'',shot});frame(s,shot);trip.shown=id;begin('show',moving?TOUR.rest:0);trip.shown=id
    attr(balls.get(id).box,'aria-pressed','true')
  }

  // ---- Whether anything runs now: the control that stops it, the strip's crawl and the tour.
  function flow(){
    if(run&&(quiet()||away()))settle()
    pause.hidden=!runs()
    attr(pause,'aria-label',motion.paused?'Play the field’s motion':'Pause the field’s motion');attr(pause,'data-on',motion.paused?'play':'pause')
    attr(strip,'data-crawl',!crawls?'off':calm()||slow()||motion.saving?'wrap':quiet()||away()?'held':'on')
    // The games a second time, for a crawl without an end; not read out twice.
    const copy=track.children[1]
    if(crawls&&!calm()&&!slow()&&!motion.saving){
      const mark=runBox.textContent
      if(!copy||copy.fbfOf!==mark){const again=quietly(el('span','fbf-run'));again.fbfOf=mark;for(const c of runBox.children){const twin=el(c.tagName.toLowerCase(),c.className);for(const part of c.children){const t=el(part.tagName.toLowerCase(),part.className.replace(' is-hit',''),part.textContent);twin.append(t)}if(!c.children.length)twin.textContent=c.textContent;again.append(twin)}copy?.remove();track.append(again)}
    }else copy?.remove()
    tour()
  }

  function draw(next){
    if(!next){
      if(!now&&root.hidden)return
      settle(true);clearGhosts();now=null;plan=null;keep=null;sig='';root.hidden=true;trip.key=trip.next='';tour()
      return
    }
    const print=JSON.stringify(next)
    if(print===sig&&!stale)return
    const fresh=!now||now.key!==next.key,was=now,before=plan,news=fresh?null:newsOf(was,next)
    settle(true)
    if(root.hidden)root.hidden=false
    now=next;sig=print
    if(fresh){keep=null;trip.key=trip.next='';chalkSig=''}
    say();pause.hidden=!runs()
    if(away()){stale=true;plan=before;return tour()}
    const first=stale||fresh||!size
    if(first){size=measure()||size;keep=fresh?null:keep}
    if(!size){stale=true;return tour()}
    stale=false
    lay()
    const same=!!before&&JSON.stringify([before.balls,before.lines,before.H,before.ez,before.breaks])===JSON.stringify([plan.balls,plan.lines,plan.H,plan.ez,plan.breaks])
    if(news)clearGhosts()
    // A score is told in order where there is somebody to see it and motion is welcome. Everywhere else the new picture
    // is simply there, with the same words.
    const go=!!news&&!first&&!!before&&tours&&!quiet()&&!slow()&&!motion.saving
    if(news){
      const heard=now.balls.filter(b=>{const o=was.balls.find(x=>x.id===b.id);return o&&(o.back!==b.back||o.first!==b.first||o.out!==b.out)}).map(b=>stopOf(b.id)).filter(Boolean).map(s=>s.name+', '+s.fact)
      set(moved,[news.fact,...heard].join('. ')+'.')
      trip.next=mover(was)||trip.next
    }
    if(go){
      run={step:'',clock:null,scored:plan.zone.ids.some(id=>!before.zone.ids.includes(id))}
      hit(news);caption(news);card.className='fbf-card is-news';put(root,'--fbf-lift',px(sight()?.foot||0))
      // The picture stands as it was while the score is read: only its words are the new ones.
      begin('wait');step('game')
    }else{
      all()
      if(news&&!first&&before){hit(news);if(calm()&&!same)leave(before);lasting()}
      // The tour goes on. A stop that is being shown keeps its words current; a picture that changed is shown again.
      const going=touring()&&now.stops.find(s=>s.key===trip.key)
      if(trip.phase==='show'&&!stopOf(trip.shown))begin('off')
      else if(going&&same)caption(going);else if(touring())aimAt()
    }
    flow()
  }
  // The window changed, or Home came into sight: the same picture, measured and laid out again, with no motion.
  function resize(){
    if(!now)return
    if(away()){stale=true;return tour()}
    const m=measure();if(!m)return
    if(stale||!size||m.W!==size.W||m.tall!==size.tall||m.k!==size.k){
      settle(true);clearGhosts();size=m;keep=null;stale=false;lay();all()
      if(touring()||trip.phase==='show')begin('off')
    }
    flow()
  }
  if(view.ResizeObserver)new view.ResizeObserver(resize).observe(win)
  view.addEventListener?.('resize',resize)
  doc.addEventListener?.('poolcenter:viewchange',()=>view.requestAnimationFrame?view.requestAnimationFrame(resize):resize())
  // Scrolled out of sight, nothing runs; back in sight, it does again.
  if(view.IntersectionObserver)new view.IntersectionObserver(seenNow=>{seen=!!seenNow.at(-1)?.isIntersecting;flow()}).observe(root)
  view.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change',()=>{if(calm()&&trip.phase!=='show')begin('off');flow()})
  doc.addEventListener?.('visibilitychange',()=>flow())
  // A tap or a key ends a score being told where it stands; what was pressed still does what it does.
  root.onpointerdown=event=>{settle();hands(false,event?.target)}
  root.onkeydown=event=>{if(!event||event.key==='Escape'||event.key==='Enter'||event.key===' ')settle();hands(true,event?.key==='Escape'?null:event?.target)}
  if(tours)root.addEventListener?.('focusin',event=>{if(trip.phase!=='show')hands(event?.target?.matches?.(':focus-visible')!==false,event?.target)})
  pause.addEventListener('click',()=>motion.toggle())
  // The end zone lights up once for each score, and not again whenever Home comes back into sight.
  zone.addEventListener?.('animationend',()=>root.removeAttribute('data-td'))
  return{root,draw,motion,flow,settle,resize,get plan(){return plan},get step(){return run?run.step:''},get phase(){return trip.phase}}
}
