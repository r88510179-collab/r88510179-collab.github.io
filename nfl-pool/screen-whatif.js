// What if: one switch for each game somebody can still call, and where your four would land if those games ended that way.
// Nothing here grades or ranks: every answer is scene.ask(chosen), the projection of field-race.js asked again with the chosen
// games over (scene.js, whatIfRace), read with the same words Standings uses. An answer is worked out when a side is tapped,
// kept for as long as the race it was asked of stands (raceKey), and never asked twice. Chosen sides are kept for this visit
// to the screen only: nothing is stored, and a new week starts empty.
// Pure functions first (what to offer, what to say, where the lanes stand); the part at the end writes them into the page in
// place, and only while What if is on screen.
import {el,set,show,attr,cls,keyed,ball,rename,fourRow,fillFour,backWords,ballRoom,ballNeeds,BALL_TEXT,screen,bootFailed,currentView,inEm} from './parts.js?v=2'
import {hush,changed,takeoff,play,welcome} from './motion.js?v=1'
import {rowWords,listed} from './scene.js?v=3'
import {tiesOf,placeWords,racePrint} from './field-track.js?v=3'

const many=(n,one,more=one+'s')=>n+' '+(n===1?one:more)
const rec=r=>r.w+'–'+r.l
const NUMBERS=['no','one','two','three','four']
const match=g=>g.away+'–'+g.home
// Up to this many open games each get the large switch of the approved picture; more get the compact ones, grouped by kickoff.
export const FULL_MAX=4
// The ring round what has the focus: 2px of line, 2px off the edge (pool-center.css).
export const RING=4

// ---- What can be asked.
// The games somebody can still call: live or to come in the scene, and not over, called off or on hold in the race the
// answer is made from (the two are read from different answers of the engine, so both must agree).
export function openGames(scene){
  if(!scene?.race)return[]
  return scene.open.filter(i=>{const g=scene.race.games[i];return!!g&&!g.final&&!g.void&&!g.hold})
}
// Why no switch is offered, in whole sentences, or '' when they are. As strict as the scene: old scores, a hold, a sheet that
// could not be checked or no published pool all mean nothing is worked out here.
export function whyNot(scene){
  if(!scene)return'Loading the week…'
  if(!scene.model||!scene.field)return(scene.withheld||'The places in the pool cannot be worked out for this week.')+' So there is nothing to work out here.'
  const c=scene.counts
  if(c.total&&c.done===c.total)return'Every game of Week '+scene.week+' is over, so there is nothing left to pick. Standings has how it ended.'
  if(scene.withheld||!scene.ask)return(scene.withheld||'What can still happen is not said right now.')+' The switches come back as soon as that is over.'
  if(!scene.current)return scene.status.says.join('. ')+'. The switches come back with the next good score check.'
  if(!openGames(scene).length)return c.waiting?'No game can be called right now: '+(c.waiting===1?'the one still to finish is on hold or cannot be checked.':'the '+c.waiting+' still to finish are on hold or cannot be checked.'):'No game is open right now.'
  return''
}
// What an answer depends on: the race as it stands (every row's wins, losses, place and tiebreak distance, so any score that
// matters) and which games are open. A clock that moved, or a score that changed nobody's count, is the same race.
export const raceKey=scene=>scene?.model?racePrint(scene.model)+'~'+openGames(scene).join(','):''
export const chosenKey=chosen=>Object.keys(chosen).map(Number).sort((a,b)=>a-b).map(i=>i+chosen[i][0]).join(' ')
// The chosen sides that can still be chosen, and the games that left because they ended or can no longer be called.
export function kept(chosen,scene){
  const open=new Set(openGames(scene)),next={},gone=[]
  for(const [i,side] of Object.entries(chosen))if(open.has(Number(i)))next[i]=side;else if(scene.games[i])gone.push(scene.games[i])
  return{chosen:next,gone}
}
// The short word for a game that left the choices.
export function leftWords(gone){
  if(!gone.length)return''
  const over=gone.filter(g=>g.state==='final'||g.state==='tie'),other=gone.filter(g=>!over.includes(g)),parts=[]
  if(over.length)parts.push(listed(over.map(match))+(over.length===1?' is over':' are over'))
  if(other.length)parts.push(listed(other.map(match))+' can’t be called right now')
  return parts.join(', and ')+', so '+(gone.length===1?'it':'they')+' left your picks.'
}
// The switches: the open games in the sheet's order, grouped by kickoff when there are many. compact: the small form.
export function switchPlan(scene,chosen={}){
  const open=openGames(scene),compact=open.length>FULL_MAX,groups=[]
  for(const i of open){
    const g=scene.games[i],live=g.state==='live',scored=live&&g.awayScore!=null
    const label=live?'On now':g.when||'To come',key=compact?label:'all'
    let group=groups.find(x=>x.key===key)
    if(!group)groups.push(group={key,label:compact?label:'',games:[]})
    group.games.push({index:i,away:g.away,home:g.home,tiebreak:g.tiebreak,chosen:chosen[i]||'',
      now:(scored?g.away+' '+g.awayScore+', '+g.home+' '+g.homeScore+' now':g.away+' at '+g.home+(g.when?' · '+g.when:''))+(g.tiebreak?' · tiebreak game':''),
      sides:compact?[g.away+(scored?' '+g.awayScore:''),g.home+(scored?' '+g.homeScore:'')]:[g.away+' wins',g.home+' wins'],
      // What a side is called where its words are only the team, or the team and its score: the words that are seen come first, so
      // whoever says "tap GB 17" reaches it, and then what a tap means.
      names:compact?[g.away+(scored?' '+g.awayScore+', '+g.away:'')+' wins',g.home+(scored?' '+g.homeScore+', '+g.home:'')+' wins']:[null,null],
      says:g.away+' at '+g.home+(scored?', '+g.awayScore+' to '+g.homeScore+' now':g.when?', '+g.when:'')+(g.tiebreak?', the tiebreak game':'')})
  }
  return{compact,open:open.length,picked:open.filter(i=>chosen[i]).length,groups}
}

// ---- What an answer says. after: scene.ask(chosen). Every word is read from that answer and from the race as it stands.
const mineOf=model=>model.rows.filter(r=>r.mine)
// The headline: who of the four would be first (gold), or how near the best of them would be.
function headline(after,ties){
  const lead=after.leaders,first=lead.filter(r=>r.mine)
  if(first.length)return{gold:true,text:lead.length===1?first[0].name+' alone in 1st':listed(first.map(r=>r.name))+' tied for 1st'}
  const placed=mineOf(after).filter(r=>r.rank!=null&&!r.none),best=placed.filter(r=>r.rank===placed[0]?.rank)
  return{gold:false,text:best.length?listed(best.map(r=>r.name))+' '+placeWords(best[0],ties):'None of your four has picks'}
}
// Why level entries are shown as they are: the tiebreak total cannot be known for a game whose winner was only chosen.
function tieWords(scene,after,chosen,ties){
  const index=scene.race.designated,g=scene.games[index]
  if(!g)return''
  const tied=after.leaders.length>1||mineOf(after).some(r=>r.rank!=null&&ties.get(r.rank)>1)
  if(chosen[index]){
    if(!tied)return''
    const first=after.leaders.length>1&&after.leaders.every(r=>r.mine)
    return first?'The tiebreak total decides which of them is in front, and it is not known until '+match(g)+' ends, so this says tied.'
      :'Entries level on wins are shown tied, because the tiebreak total is not known until '+match(g)+' ends.'
  }
  if(g.state==='live'&&after.total!=null)return'The tiebreak uses the '+match(g)+' total as it stands, '+after.total+'.'
  if(g.state==='soon')return tied?match(g)+' has not started, so there is no tiebreak total yet and level entries are shown tied.':''
  if(g.state==='void')return tied?match(g)+' was called off, so there is no tiebreak and level entries share a place.':''
  return''
}
// How the open games without a chosen side count: as they stand while they are being played, not at all before kickoff.
function restWords(scene,chosen){
  const rest=openGames(scene).filter(i=>!chosen[i]).map(i=>scene.games[i]),live=rest.filter(g=>g.state==='live'),soon=rest.filter(g=>g.state!=='live')
  if(!rest.length)return''
  const name=list=>list.length===1?match(list[0]):'The '+list.length+' games'
  if(!soon.length)return name(live)+(live.length===1?' has no winner picked and counts':' without a picked winner count')+' as '+(live.length===1?'it stands':'they stand')+' now.'
  if(!live.length)return name(soon)+(soon.length===1?' has no winner picked and has not started, so it is':' without a picked winner have not started, so they are')+' not counted at all.'
  return'Of the games without a picked winner, '+(live.length===1?match(live[0])+' counts as it stands now':'the '+live.length+' being played count as they stand now')+' and '+(soon.length===1?match(soon[0])+' has':'the '+soon.length+' still to come have')+' not started, so '+(soon.length===1?'it is':'they are')+' not counted at all.'
}
export function ending(scene,after,chosen){
  const ties=tiesOf(after),now=new Map(mineOf(scene.model).map(r=>[r.id,r])),head=headline(after,ties)
  const lead=after.leaders,top=lead[0],first=lead.filter(r=>r.mine),others=lead.length-first.length,says=[]
  if(top){
    const at=' at '+rec(top)
    // level: entries on the same wins as first place that the losses or the tiebreak put behind it.
    const level=after.rows.filter(r=>r.rank!=null&&r.back===0&&!r.lead).length
    if(first.length&&!others)says.push(level?(first.length===1?first[0].name+' would be first':'They would be first')+at+', in front of '+many(level,'entry','entries')+' level on wins.'
      :first.length===1?first[0].name+' would be the only one'+at+'.':'They would be the only '+(NUMBERS[first.length]||first.length)+at+'.')
    else if(first.length)says.push(listed(first.map(r=>r.name))+' would share first place with '+many(others,'other entry','other entries')+at+'.')
    else{
      const placed=mineOf(after).filter(r=>r.rank!=null&&!r.none),best=placed.filter(r=>r.rank===placed[0]?.rank)
      says.push((lead.length===1?top.name+' would be alone in first':lead.length+' entries would be tied for 1st')+at+'.'
        +(best.length?' Your best would be '+listed(best.map(r=>r.name))+', '+(best[0].back?best[0].back+' behind':'level on wins')+'.':''))
    }
  }
  for(const s of [tieWords(scene,after,chosen,ties),restWords(scene,chosen)])if(s)says.push(s)
  const four=mineOf(after).map(r=>{
    const w=rowWords(r,after,ties),was=now.get(r.id),placed=was&&was.rank!=null&&scene.model.started,moved=placed&&r.rank!=null?was.rank-r.rank:null
    return{id:r.id,name:r.name,first:w.first,none:!r.picks||r.none,place:w.place||(r.picks?'':'No picks'),record:w.record,behind:w.behind,
      now:!r.picks||r.none?(r.picks?'no picks this week':''):placed?'now '+placeWords(was,scene.ties):'no place yet',
      move:moved==null||r.none?'':moved>0?'up '+many(moved,'place'):moved<0?'down '+many(-moved,'place'):'no change'}
  })
  return{gold:head.gold,headline:head.text,says,four,
    lead:top?{text:(lead.length===1?top.name:lead.every(r=>r.mine)?listed(lead.map(r=>r.name)):lead.length+' tied for 1st')+' · '+rec(top),gold:first.length>0}:null}
}
// One ending in a cell of the table: the best placed of the four, how first place stands, then the others.
export function cellWords(after){
  const ties=tiesOf(after),placed=mineOf(after).filter(r=>r.rank!=null&&!r.none),groups=[]
  for(const r of placed){const g=groups.find(x=>x.rank===r.rank);if(g)g.names.push(r.name);else groups.push({rank:r.rank,names:[r.name],place:placeWords(r,ties),first:r.lead})}
  const lead=after.leaders,top=lead[0],best=groups[0]
  return{gold:!!best?.first,top:best?best.names.join(', ')+' '+best.place:'No picks',
    lead:!top?'':lead.length===1?(top.mine?'alone in 1st':top.name+' 1st')+' at '+rec(top):lead.length+' tied for 1st at '+rec(top),
    rest:groups.slice(1).map(g=>g.names.join(', ')+' '+g.place)}
}
// The table of every ending: with two open games the four of them, with one the two side by side; with more, none.
// ask(chosen) answers a projection (and keeps it). rows and cols name the sides; a cell knows the choice it stands for.
export function endingsPlan(scene,chosen,ask){
  const open=openGames(scene)
  if(open.length<1||open.length>2)return null
  const [a,b]=open.length===2?open:[null,open[0]],ga=a==null?null:scene.games[a],gb=scene.games[b],sides=['away','home']
  const cell=pick=>{const after=ask(pick);return after?{pick,key:chosenKey(pick),on:chosenKey(pick)===chosenKey(chosen),...cellWords(after)}:null}
  const rows=(ga?sides:[null]).map(sa=>({team:sa?ga[sa]:'',cells:sides.map(sb=>cell({...(sa?{[a]:sa}:{}),[b]:sb}))}))
  if(rows.some(r=>r.cells.some(c=>!c)))return null
  return{title:open.length===2?'All four endings':'Both endings',cols:sides.map(s=>gb[s]+' wins'),rows}
}

// ---- Where the lanes stand: wins behind first place in columns, first place at the right edge, one lane for each of the
// four in the sheet's order. A football stands where the answer puts it; an outline stands where it is now when that is another
// column, with an arrow between them. Pure geometry in CSS pixels for the width given, so nothing can leave the box.
const SANS={0:630,1:418,2:618,3:649,4:644,5:659,6:643,7:614,8:660,9:643,t:404,i:258,e:572,d:603,s:518,n:586,r:402,h:585,' ':234}
export const sansWidth=(text,size=12)=>[...String(text)].reduce((n,c)=>n+(SANS[c]??620),0)/1000*size
export const MAX_COLS=8
// The football in a lane: 64px long as drawn, and longer where the longest of the names needs it to be read (parts.js,
// ballNeeds). Every lane has the same ball, so the picture compares places and not names. A lane is as tall as its ball
// (0.58 of its length) and 4px over and under it.
export const LANE_BALL=64,BALL_TALL=.58
export const laneBall=names=>Math.max(LANE_BALL,ballNeeds(names))
export const laneHeight=long=>Math.ceil(long*BALL_TALL)+8
// How the page is told where a ball lies and how long it is. Its length is said in the size of the lanes' letters (15px), and
// it is centred on its column and held inside the picture by that length, so the name is whole when somebody makes only the
// letters larger. As drawn, that is the place and the length the plan gives in pixels.
export const lanePlace=lane=>{
  const wide=inEm(lane.width,BALL_TEXT)
  return{width:wide,left:lane.none?'0px':'clamp(0px,calc('+lane.at+'px - '+inEm(lane.width/2,BALL_TEXT)+'),calc(100% - '+wide+'))'}
}
export function lanesPlan(scene,after,{width=328}={}){
  const byId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0,rows=mineOf(after).sort(byId),ties=tiesOf(after)
  const started=scene.model.started,now=new Map(mineOf(scene.model).map(r=>[r.id,r])),was=r=>{const w=now.get(r.id);return started&&w&&w.rank!=null?w:null}
  const far=rows.reduce((n,r)=>Math.max(n,r.back??0,was(r)?.back??0),0),n=Math.min(MAX_COLS,Math.max(3,far+1)),cw=width/n,plus=far+1>n,long=laneBall(rows.map(r=>r.name)),tall=laneHeight(long)
  const colOf=back=>Math.min(back,n-1),cx=back=>(n-1-colOf(back)+.5)*cw,clamp=(x,w)=>Math.max(0,Math.min(x,width-w)),tenth=x=>Math.round(x*10)/10
  // The gold line of first place stands at the left edge of the last column, 2px wide. Words are never set across it, where
  // it ran through their letters: they stand 4px clear of it, further from the ball on the side they were on, since on the
  // other side of the line is what they stand beside. Where the picture has no room for that, the row under it says the place.
  const gold=(n-1)*cw,words=(a,lw,side)=>{
    const at=a+lw<=gold-4||a>=gold+6?a:side<0?gold-4-lw:gold+6
    return at<0||at+lw>width?null:side<0?{right:tenth(width-at-lw)}:{left:tenth(at)}
  }
  const lanes=rows.map(r=>{
    const pw=Math.min(long,width),placed=r.rank!=null,left=placed?clamp(cx(r.back)-pw/2,pw):0,w=was(r)
    // at: the middle of its column, where the ball is centred for as long as that keeps it inside the picture.
    const lane={id:r.id,name:r.name,gold:!!r.lead,none:!placed,left:tenth(left),width:pw,at:placed?tenth(cx(r.back)):0,ghost:null,arrow:null,label:null}
    if(!placed)return lane
    const moved=!!w&&colOf(w.back)!==colOf(r.back),text=moved?placeWords(w,scene.ties):placeWords(r,ties),lw=Math.ceil(sansWidth(text))
    if(moved){
      // The outline stands at the column it is in now, beside the ball and never under it: as wide as the ball where
      // there is room for it and an arrow, and at least 14px. before: it is nearer the start than the ball (it moves up).
      const gx=cx(w.back),before=gx<left+pw/2,room=before?left:width-(left+pw)
      if(room>=16){
        const gw=Math.max(14,Math.min(pw,room-14)),at=before?Math.min(left-gw-2,Math.max(0,gx-gw/2)):Math.max(left+pw+2,Math.min(gx-gw/2,width-gw))
        const gap=before?left-(at+gw):at-(left+pw)
        lane.ghost={left:tenth(at),width:tenth(gw)}
        // The arrow runs from the outline to the ball; under 12px there is no room for one, and the outline beside the ball says it.
        if(gap>=12)lane.arrow={left:tenth((before?at+gw:left+pw)+2),width:tenth(gap-4),back:!before}
        // The place it has now, on the far side of the outline, where there is room for the words.
        const spot=before&&at-6-lw>=0?words(at-6-lw,lw,-1):!before&&at+gw+6+lw<=width?words(at+gw+6,lw,1):null
        if(spot)lane.label={text,...spot}
      }
    }else{
      const spot=(left-6-lw>=0?words(left-6-lw,lw,-1):null)||(left+pw+6+lw<=width?words(left+pw+6,lw,1):null)
      if(spot)lane.label={text,...spot}
    }
    return lane
  })
  return{n,cw:tenth(cw),width,ball:long,lane:tall,height:rows.length*tall,lanes,cols:Array.from({length:n},(_,i)=>{const back=n-1-i;return back+(plus&&back===n-1?'+':'')})}
}
// The drawing said in a sentence, for a screen reader: the rows under it say the same to the eye.
export function lanesAlt(end){
  return'By wins behind first place: '+end.four.map(e=>e.name+(e.none?' has no picks this week':' would be '+e.place+(e.behind?', '+e.behind:'')+(e.move&&e.move!=='no change'?' ('+e.now+')':''))).join('; ')+'.'
}

// ---- The page part.
function boot(){
  const $=id=>document.getElementById(id)
  if(!$('whatifGames'))return
  const css=(node,name,value)=>{if(node.style[name]!==value)node.style[name]=value}
  const px=n=>n+'px'
  const prop=(node,name,value)=>{if(node.style.getPropertyValue(name)!==value)node.style.setProperty(name,value)}
  // chosen: {game index: 'away' or 'home'}, for this visit. answers: what was asked of the race that stands (key).
  let chosen={},week='',left='',answers={key:'',map:new Map()},fromHome=false,width=0,made=null
  // Home's sentence ("If IND and JAX both win...") opens this screen with its own sides chosen; any other way in starts empty.
  // The press is heard before the engine changes the view, and the view change before this screen draws.
  document.addEventListener('click',event=>{fromHome=!!event?.target?.closest?.('#homeBestLink')},true)
  document.addEventListener('poolcenter:viewchange',event=>{
    const d=event?.detail
    if(d?.view!=='whatif'||d.previous==='whatif')return
    const best=fromHome?made?.scene?.best?.():null
    chosen=best?{...best.chosen}:{};left='';fromHome=false;week=made?.scene?.key??week
    // The scene may be one this screen has drawn before with other picks: it is drawn again for this visit, as it stands
    // (opening a screen moves nothing).
    hush(()=>made?.again())
  })
  const ask=scene=>{
    const key=raceKey(scene)
    if(answers.key!==key)answers={key,map:new Map()}
    return pick=>{
      const k=chosenKey(pick)
      if(!answers.map.has(k))answers.map.set(k,Object.keys(pick).length?scene.ask(pick):scene.model)
      return answers.map.get(k)
    }
  }
  // What the keyboard brings into sight, going backwards above all, stops clear of the line that stays at the top: the page
  // keeps room there as tall as the line is, with the ring round whatever has the focus, and below the notch, where the
  // line itself stands. Only while the line stays in sight (many games) and What if is on screen: with a few games it stands
  // after the switches, and on any other screen there is nothing at the top to clear. Its height is read when its size
  // changes; whether it stays in sight can change while its size does not, so every drawing and every change of screen
  // says it again.
  const bar=$('whatifBar')
  const room=()=>{
    const tall=currentView()==='whatif'&&!bar.hidden&&bar.classList.contains('is-sticky')?bar.offsetHeight||0:0
    css(document.documentElement,'scrollPaddingTop',tall?'calc(env(safe-area-inset-top, 0px) + '+(tall+RING)+'px)':'')
  }
  const Watch=globalThis.ResizeObserver
  if(Watch)new Watch(room).observe(bar,{box:'border-box'})
  document.addEventListener('poolcenter:viewchange',room)
  const gameNode=()=>{
    const node=el('div','wi-game'),seg=el('div','sc-seg wi-seg')
    node.setAttribute('role','group')
    for(const side of ['away','home']){const b=el('button');b.type='button';b.dataset.side=side;seg.append(b)}
    node.append(el('p','wi-now'),seg)
    return node
  }
  function draw(scene){
    const why=!scene&&bootFailed()?'The week could not be loaded, so there is nothing to work out here.':whyNot(scene),offered=!why
    // Another week, or its sheet published again: those were other games, so the picks go without a word.
    if(scene&&scene.key!==week){if(week){chosen={};left=''}week=scene.key}
    if(offered){const k=kept(chosen,scene);if(k.gone.length){chosen=k.chosen;left=leftWords(k.gone)}}
    const plan=offered?switchPlan(scene,chosen):{compact:false,open:0,picked:0,groups:[]},answer=offered?ask(scene):null
    const after=offered&&plan.picked?answer(chosen):null,end=after?ending(scene,after,chosen):null
    set($('whatifWhy'),why);show($('whatifWhy'),!offered);show($('whatifLede'),offered)
    set($('whatifFact'),offered?many(plan.open,'game')+' open':'')
    // The line that stays in sight while a long list of switches is worked through, and Reset.
    show(bar,offered);cls(bar,'is-sticky',plan.compact);room()
    set($('whatifSum'),offered?plan.picked+' of '+plan.open+' picked'+(end?' · '+end.headline:plan.picked?' · This can’t be worked out right now':''):'')
    cls($('whatifSum'),'is-gold',!!end?.gold)
    $('whatifReset').disabled=!plan.picked
    set($('whatifLeft'),offered?left:'');show($('whatifLeft'),offered&&!!left)
    // The switches. Each game keeps its node, so a tap keeps its place and its focus.
    const box=$('whatifGames');cls(box,'is-compact',plan.compact)
    keyed(box,plan.groups,g=>g.key,()=>{const node=el('div','wi-group');node.append(el('p','wi-when'),el('div','wi-list'));return node},(node,g)=>{
      set(node.children[0],g.label);show(node.children[0],!!g.label)
      keyed(node.children[1],g.games,x=>x.index,()=>gameNode(),(n,x)=>{
        attr(n,'aria-label',x.says);attr(n,'data-game',x.index)
        set(n.children[0],plan.compact?(x.tiebreak?'tiebreak game':''):x.now);show(n.children[0],!plan.compact||x.tiebreak)
        ;[...n.children[1].children].forEach((b,i)=>{set(b,x.sides[i]);attr(b,'aria-pressed',String(x.chosen===b.dataset.side));attr(b,'aria-label',x.names[i])})
      })
    })
    // Then it ends like this.
    // With games left unpicked it is a picture of the week on the way, not of its end.
    show($('whatifThen'),offered);set($('whatifThenTitle'),plan.picked<plan.open&&plan.picked?'Then it stands like this':'Then it ends like this')
    show($('whatifEmpty'),offered&&!end);show($('whatifResult'),!!end)
    if(offered&&!end)set($('whatifEmpty'),plan.picked?'That cannot be worked out right now. Reset, or try another side.'
      :(plan.open===1?'Tap a winner above':'Tap a winner for one game or more above')+' and where your four would land shows here.'+(scene.model.started?'':' Before kickoff nobody has a place yet.'))
    if(end){
      set($('whatifHead'),end.headline);cls($('whatifHead'),'is-gold',end.gold)
      keyed($('whatifSays'),end.says,(s,i)=>i,()=>el('span'),(node,s)=>set(node,s+' '))
      // The lanes, laid out for the width they have.
      const lanes=$('whatifLanes');width=lanes.clientWidth||width||328
      const geo=lanesPlan(scene,after,{width})
      set($('whatifLeadText'),end.lead?.text||'');show($('whatifLead'),!!end.lead);cls($('whatifLead'),'is-gold',!!end.lead?.gold);show($('whatifLeadTag'),!!end.lead?.gold)
      // The lanes' heights are said in their own letters, like the balls in them.
      css(lanes,'height',inEm(geo.height,BALL_TEXT));prop(lanes,'--wi-lane',inEm(geo.lane,BALL_TEXT))
      keyed($('whatifCols'),geo.cols,(c,i)=>i,()=>el('i'),(node,c,i)=>{css(node,'left',px(Math.round(i*geo.cw*10)/10));css(node,'width',px(geo.cw));cls(node,'is-gold',i===geo.n-1)})
      keyed($('whatifAxis'),geo.cols,(c,i)=>i,()=>el('span'),(node,c,i)=>{set(node,c);cls(node,'is-gold',i===geo.n-1)})
      // A tap that changes the ending: a ball glides to its new column, a lane or a row of the four that changes place
      // travels there, and the gold mark is set down once when first place passes (motion.js). The same ending again moves nothing.
      const rowsBox=$('whatifRows'),fourBox=$('whatifFour'),scope=scene.key+'|'+width
      const spots=changed(rowsBox,'spots',geo.lanes.map(l=>l.id+':'+l.left).join('|'),scope),order=changed(fourBox,'order',end.four.map(e=>e.id).join('|'),scene.key),passed=changed(lanes,'first',end.lead?.gold?end.lead.text:'',scene.key)
      const lands=[spots?takeoff(rowsBox.children):null,spots?takeoff([...rowsBox.children].map(row=>row.children[3]),'glide'):null,order?takeoff(fourBox.children):null]
      keyed($('whatifRows'),geo.lanes,l=>l.id,()=>{
        // The outline of where it is now is the same ball in pencil, with no name on it.
        const row=el('div','wi-lane'),ghost=ball('','out');cls(ghost,'wi-ghost',true);ghost.setAttribute('aria-hidden','true')
        row.append(ghost,el('i','wi-arrow'),el('span','wi-was'),ball(''));return row
      },(row,l)=>{
        const [ghost,arrow,label,name]=row.children
        show(ghost,!!l.ghost);if(l.ghost){css(ghost,'left',px(l.ghost.left));prop(ghost,'--fb',px(l.ghost.width))}
        show(arrow,!!l.arrow);if(l.arrow){css(arrow,'left',px(l.arrow.left));css(arrow,'width',px(l.arrow.width));cls(arrow,'is-back',l.arrow.back)}
        show(label,!!l.label);if(l.label){set(label,l.label.text);css(label,'left',l.label.left!=null?px(l.label.left):'auto');css(label,'right',l.label.right!=null?px(l.label.right):'auto')}
        const place=lanePlace(l)
        rename(name,l.name,l.gold?'gold':l.none?'out':'');css(name,'left',place.left);prop(name,'--fb',place.width)
      })
      // The note about outlines is there only with one to look at: before kickoff nobody has a place, and a pick may move nobody.
      show($('whatifOutlined'),geo.lanes.some(l=>l.ghost))
      set($('whatifAlt'),lanesAlt(end))
      // The four, in the order the answer places them.
      ballRoom($('whatifFour'),end.four.map(e=>e.name))
      keyed($('whatifFour'),end.four,e=>e.id,e=>fourRow(e.name),(row,e)=>fillFour(row,{name:e.name,tone:e.first?'gold':e.none?'out':'',place:e.place,gap:backWords(e),record:e.record,sub:[e.now+(e.now&&e.move?' · ':''),e.move]}))
      for(const land of lands)land?.()
      if(passed&&end.lead?.gold&&welcome(lanes))play($('whatifLeadTag'),'settle')
    }
    // Every ending, where there are few enough to show them all.
    const ends=offered?endingsPlan(scene,chosen,answer):null
    show($('whatifEnds'),!!ends)
    if(ends){
      set($('whatifEndsTitle'),ends.title);cls($('whatifTable'),'is-pair',!ends.rows[0].team)
      const head=$('whatifEndsHead')
      keyed(head,[{key:'corner',text:''},...ends.cols.map((text,i)=>({key:'c'+i,text}))].filter(c=>c.key!=='corner'||ends.rows[0].team),c=>c.key,c=>{const th=el(c.key==='corner'?'td':'th');if(c.key!=='corner')th.scope='col';return th},(th,c)=>set(th,c.text))
      keyed($('whatifEndsBody'),ends.rows,(r,i)=>i,()=>el('tr'),(tr,r)=>{
        keyed(tr,[...(r.team?[{key:'head',team:r.team}]:[]),...r.cells.map((c,i)=>({...c,key:'c'+i}))],c=>c.key,c=>{
          if(c.key==='head'){const th=el('th');th.scope='row';th.append(el('b'),el('small',null,'wins'));return th}
          const td=el('td'),b=el('button','wi-end');b.type='button';b.append(el('b'),el('span','wi-end-lead'),el('span','wi-end-rest'));td.append(b);return td
        },(node,c)=>{
          if(c.key==='head'){set(node.children[0],c.team);return}
          const b=node.children[0];cls(node,'is-on',c.on);attr(b,'aria-pressed',String(c.on));attr(b,'data-pick',JSON.stringify(c.pick))
          set(b.children[0],c.top);cls(b.children[0],'is-gold',c.gold);set(b.children[1],c.lead)
          keyed(b.children[2],c.rest,(s,i)=>i,()=>el('span'),(n,s)=>set(n,s))
        })
      })
    }
  }
  made=screen('whatif',draw)
  const tap=change=>{change();left='';made.again()}
  $('whatifGames').addEventListener('click',event=>{
    const b=event.target?.closest?.('button[data-side]'),game=b?.closest('.wi-game')
    if(!game)return
    const i=game.dataset.game,side=b.dataset.side
    // A second tap on the chosen side lets the game go back to as it stands.
    tap(()=>{chosen={...chosen};if(chosen[i]===side)delete chosen[i];else chosen[i]=side})
  })
  $('whatifEndsBody').addEventListener('click',event=>{
    const b=event.target?.closest?.('button[data-pick]')
    if(b)tap(()=>{chosen=JSON.parse(b.dataset.pick)})
  })
  $('whatifReset').addEventListener('click',()=>tap(()=>{chosen={}}))
  // The lanes are laid out in pixels, so a turn of the phone or a wider window lays them out again.
  let pending=0
  globalThis.addEventListener?.('resize',()=>{clearTimeout(pending);pending=setTimeout(()=>{const w=$('whatifLanes').clientWidth;if(w&&w!==width)made.again()},150)})
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot()
