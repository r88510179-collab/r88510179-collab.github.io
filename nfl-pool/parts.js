// The shared pieces of the screens: small DOM helpers that write only what changed, the footballs, tags and rows every screen
// uses (screens.css, "Parts"), the list of the four, a game's block, and how a screen is told of the scene. Nothing here
// grades, ranks or fetches: every word comes from the scene (scene.js) and is written as text, never as markup.
import {hush,changed,takeoff,play,roll,welcome} from './motion.js?v=1'
import {unbroken} from './field-track.js?v=3'
import {fieldView} from './answer.js?v=1'
import * as football from './football.js?v=1'
const doc=()=>document
// Every word a screen puts on the page is written by el() or set(), so this is where a record or a score in a sentence is
// kept on one line: "11–2" never ends a line at its dash with the 2 on the next (unbroken, field-track.js: a word joiner
// after the dash, which is not seen and takes no room). A record that stands alone in its place is written as it is: it
// has its own room there, and it is what a check of the page reads and compares. Only the page's own text gets the
// joiner. What is said to a screen reader by name (attr), kept, copied or shared is made from the scene's words, which
// never hold it.
// A made-up name is kept on one line the same way: "field-0141" never ends a line at its hyphen with the number on the
// next. A name that stands alone in its place is written as it is, like a record.
const ALONE=/^(?:\d+–\d+|[A-Za-z]+-\d+)$/
export const written=text=>{const s=String(text??'');return ALONE.test(s)?s:unbroken(s).replace(/([A-Za-z]-)(?=\d)/g,'$1\u2060')}
export function el(tag,cls,text){
  const node=doc().createElement(tag)
  if(cls)node.className=cls
  if(text!=null&&text!=='')node.textContent=written(text)
  return node
}
// Write only when it changed: a refresh that changes nothing touches nothing, and a live region is not read out again.
export function set(node,text){const next=written(text);if(node.textContent!==next)node.textContent=next;return node}
export function show(node,on){if(node.hidden===!!on)node.hidden=!on;return node}
export function attr(node,name,value){if(value==null||value===false){if(node.hasAttribute(name))node.removeAttribute(name)}else if(node.getAttribute(name)!==String(value))node.setAttribute(name,String(value));return node}
export function cls(node,name,on){if(node.classList.contains(name)!==!!on)node.classList.toggle(name,!!on);return node}

// A list kept in place: one node for each key, made once, filled every time, moved only when its place changed, and removed
// when its key is gone. Focus and scroll stay where they are because nothing is rebuilt.
export function keyed(box,items,keyOf,make,fill){
  const have=new Map()
  for(const node of [...box.children])if(node.dataset.key!==undefined)have.set(node.dataset.key,node)
  let cursor=box.firstElementChild
  items.forEach((item,i)=>{
    const key=String(keyOf(item,i))
    let node=have.get(key)
    if(node)have.delete(key);else{node=make(item,i);node.dataset.key=key}
    fill(node,item,i)
    if(node!==cursor)box.insertBefore(node,cursor);else cursor=cursor.nextElementSibling
  })
  for(const node of have.values())node.remove()
}

// How wide a word set in League Gothic is, in CSS pixels, without asking the page: the font's own advance widths in
// thousandths of an em, capitals, digits and the marks a name or a record uses (measured from assets/fonts with fontTools).
// For laying out what is placed by number (a lane, a chart). letterSpacing in em. An unknown character counts as a wide capital.
const GOTHIC={A:389,B:364,C:358,D:372,E:327,F:301,G:363,H:380,I:188,J:212,K:375,L:295,M:484,N:395,O:358,P:352,Q:358,R:357,S:338,T:332,U:368,V:362,W:512,X:374,Y:358,Z:316,
  0:354,1:240,2:363,3:352,4:351,5:342,6:342,7:307,8:340,9:342,' ':154,'.':157,'·':105,',':151,'–':394,'-':217,"'":151,'&':423}
export function gothicWidth(text,size=17,letterSpacing=0){
  let em=0;const chars=[...String(text??'').toUpperCase()]
  for(const c of chars)em+=(GOTHIC[c]??400)/1000+letterSpacing
  return em*size
}
// A length the page was given in pixels, said in the size of the letters it was counted for, so that it grows with them
// when somebody makes only the letters larger. Rounded up, so it is never less than was counted.
export const inEm=(px,size)=>Math.ceil(px/size*1e4)/1e4+'em'
// ---- The footballs (football.js draws them; the sizes are the screens': screens.css gives each place its --fb).
// A name on a ball is always whole: football.js makes its letters smaller until it fits. So that they never get smaller than
// can be read (11px), a list of balls is told how long a ball has to be for its longest name, in the size of the row's own
// letters (15px), and the stylesheet makes every ball of the list that long where it is more than the ball as drawn. The
// four's own names fit the ball as drawn; BARTHOLOMEW needs 78px, a name of sixteen letters about 110.
export const BALL_TEXT=15,LEAST=11
const share=name=>football.letters?.(name)??.172
export const ballNeeds=names=>Math.max(0,...names.map(name=>Math.ceil(LEAST/share(name))))
export function ballRoom(box,names,prop='--sc-ball'){
  const needs=ballNeeds(names),value=needs?inEm(needs,BALL_TEXT):''
  if(box.style.getPropertyValue(prop)!==value)box.style.setProperty(prop,value)
}
const TONES=['gold','out']
// A ball with the name on it. tone: '' (in it), 'gold' (first place in the pool), 'out' (it can no longer be first: pencil).
export const ball=(name,tone='')=>football.ball(name,tone,doc())
// A small ball beside the name, where a ball with the name on it has no room.
export const mark=(name,tone='')=>football.mark(name,tone,doc())
// How wide a mark is, where a place is counted from it (a chart's line ends): the small ball, the gap and the name. The
// stylesheet says the same three measures for those places (screens.css, Parts), so the count holds whatever a mark is elsewhere.
export const MARK={ball:1.45,gap:4,track:.02}
export const markWidth=(text,size=14)=>Math.ceil(gothicWidth(text,size,MARK.track)+MARK.ball*size)+MARK.gap
// The name and the tone of a ball or a mark that is already on the page, written only when they changed.
export function retone(node,tone=''){for(const t of TONES)cls(node,'is-'+t,t===tone);return node}
export function rename(node,name,tone){
  const word=node.lastElementChild??node.children?.[1],text=String(name??'')
  if(word&&word.textContent!==text){if(node.classList.contains('fb'))football.nameBall(node,text);else word.textContent=text}
  if(tone!==undefined)retone(node,tone)
  return node
}
// The name a ball or a mark carries.
export const nameOn=node=>(node?.lastElementChild??node?.children?.[1])?.textContent??''
// A row of marks kept in place: one for each name. out: the names that can no longer be first, where that is known.
export function marks(box,names,tone=()=>''){
  keyed(box,names,n=>n,n=>mark(n),(node,n)=>retone(node,tone(n)))
  return box
}

// ---- Parts.
// A small filled word: LIVE, a clock, 1ST. tone: '' (accent: live), 'gold', 'quiet' (outlined).
export function tag(text,tone=''){return el('span','sc-tag'+(tone?' is-'+tone:''),text)}
// A row that opens another screen (view) or a page (href): a title, a line under it or a fact at its right, and a chevron.
export function linkRow({title,sub='',right='',view='',href=''}){
  const a=el('a','sc-row'),main=el('span','sc-row-main'),fact=el('span','sc-row-fact')
  a.href=href||'./?view='+view
  if(view)a.dataset.viewTarget=view
  main.append(el('b',null,title),el('small',null,sub));a.append(main,fact,el('i','sc-chev'))
  a.lastChild.setAttribute('aria-hidden','true');set(fact,right)
  return a
}
// The parts of a row already on the page (index.html writes the rows; a screen fills in their facts).
export function rowFact(row,{sub,right}={}){
  if(!row)return
  if(sub!==undefined){const node=row.querySelector('small');if(node)set(node,sub)}
  if(right!==undefined){const node=row.querySelector('.sc-row-fact');if(node)set(node,right)}
}
const upper=s=>s?s[0].toUpperCase()+s.slice(1):''

// ---- Your four. One row for each: its football, its place in the gothic, how far first place is and its record. The row
// is made by fourRow and filled by fillFour, so the lists that are not fourList's (What if, Season) are the same rows.
// sub: a line under the place, two parts, the second green where it says "can still".
export function fourRow(name=''){
  const row=el('div','sc-four'),sub=el('span','sc-four-sub')
  sub.append(el('span'),el('span'))
  row.append(ball(name),el('span','sc-four-place'),el('span','sc-four-gap'),el('span','sc-four-rec'),sub)
  return row
}
export function fillFour(row,{name,tone='',place='',gap='',record='',sub=null}){
  const [fb,where,back,rec,under]=row.children
  rename(fb,name,tone);cls(row,'is-gold',tone==='gold');cls(row,'is-out',tone==='out')
  set(where,place);set(back,gap);set(rec,record)
  set(under.children[0],sub?.[0]||'');set(under.children[1],sub?.[1]||'');cls(under.children[1],'is-win',!!sub?.[2]);show(under,!!(sub?.[0]||sub?.[1]))
  return row
}
// How far first place is, in the field's own words: each yard line there is "1 back", "2 back", so the scene's "2 behind" is
// written so. Level on wins, in front and tied for first are the scene's words as they are; so is anything said where no wins
// are counted (a week of the four alone).
export const backWords=e=>String(e.behind??'').replace(/^(\d+) behind$/,'$1 back')
// What is said once over the rows it is true of, while games are on: the scene's own word for what an entry can still do.
// An entry that can no longer be first (answer.js says which: the same that lie on the field's bench) is under "Can't reach
// first", and one without picks with them.
const OUT='Can’t reach first'
export function fourGroups(scene,view=fieldView(scene)){
  const m=scene?.model
  if(!m||m.state!=='live'||!m.started||!view)return null
  const balls=new Map(view.balls.map(b=>[b.id,b])),groups=[]
  for(const e of scene.four){
    const out=e.none||!!balls.get(e.id)?.out,words=out?OUT:upper(e.outlook.text),tone=out?'out':e.outlook.tone==='win'?'win':'quiet'
    let g=groups.find(x=>x.words===words);if(!g)groups.push(g={key:'~'+words,words,tone,ids:[]})
    g.ids.push(e.id)
  }
  const order={win:0,quiet:1,out:2}
  return groups.sort((a,b)=>order[a.tone]-order[b.tone])
}
// ---- The list itself (Home, Standings). First comes the end zone: first place in the pool on the field's own gold band,
// with its record. One of the four alone in first lies in it as its football, and has no other row. Then the others, best
// first. grouped (Standings): while games are on, what each can still do is said once over the rows it is true of, and no
// line stands under a place; anywhere else that line is under each place as before. box keeps its rows between scenes.
// While games are on the list never gets lower: the rows and the headings it has had are kept as room under it (the
// stylesheet counts them), so nothing under it on the page jumps when one of the four takes first place or two groups
// become one.
export function fourList(box,scene,{grouped=false}={}){
  const view=fieldView(scene),balls=new Map((view?.balls||[]).map(b=>[b.id,b])),groups=grouped?fourGroups(scene,view):null
  const lead=scene.lead,alone=lead?.count===1&&lead.mine===1?scene.four.find(e=>e.first):null
  const rows=[]
  // The end zone says what answer.js says of first place: whose it is, or that it is nobody's yet.
  if(alone)rows.push({key:'e'+alone.id,e:alone,zone:view?.first.small||'First place'})
  else if(view)rows.push({key:'~zone',zone:view.first.small||view.first.name,name:view.first.small?view.first.name:'',record:view.first.record})
  const rest=scene.four.filter(e=>e!==alone)
  if(groups)for(const g of groups){const mine=rest.filter(e=>g.ids.includes(e.id));if(mine.length)rows.push({key:g.key,head:g},...mine.map(e=>({key:'e'+e.id,e})))}
  else for(const e of rest)rows.push({key:'e'+e.id,e})
  ballRoom(box,scene.four.map(e=>e.name))
  // Room kept while games are on, for this week: the most rows and headings the list has had.
  const playing=scene.model?.state==='live',kept=box.dataset.week===scene.key&&playing?[Number(box.dataset.rows)||0,Number(box.dataset.heads)||0]:[0,0]
  const count=[rows.filter(r=>r.e&&!r.zone).length,rows.filter(r=>r.head).length],room=playing?count.map((n,i)=>Math.max(n,kept[i])):[0,0]
  attr(box,'data-week',scene.key);attr(box,'data-rows',room[0]);attr(box,'data-heads',room[1])
  for(const [i,name] of ['--sc-rows','--sc-heads'].entries()){const value=room[i]>count[i]?String(room[i]-count[i]):'';if(box.style.getPropertyValue(name)!==value)box.style.setProperty(name,value)}
  // When places change the rows travel to their new places, and when first place passes the end zone is set down once
  // (motion.js: only where motion is welcome, and never when nothing changed).
  const reordered=changed(box,'order',rows.map(r=>r.key).join('|'),scene.key),passed=changed(box,'first',(scene.lead?.names||[]).join('|'),scene.key)
  const land=reordered?takeoff(box.children):null
  keyed(box,rows,r=>r.key,r=>{
    if(r.head)return el('h3','sc-four-head')
    if(r.e)return fourRow(r.e.name)
    const row=el('div','sc-four is-zone');row.append(el('span','sc-four-name'),el('span','sc-four-rec'));return row
  },(row,r)=>{
    if(r.head){set(row,r.head.words);cls(row,'is-win',r.head.tone==='win');return}
    attr(row,'data-zone',r.zone||null);cls(row,'is-zone',!!r.zone)
    if(!r.e){set(row.children[0],r.name);set(row.children[1],r.record);return}
    const e=r.e,b=balls.get(e.id),before=e.finals?'Finals '+e.finals+' · ':''
    fillFour(row,{name:e.name,tone:e.first?'gold':e.none||b?.out?'out':'',place:e.place||(e.none?'No picks':e.started?'Not placed':e.waiting?'No place yet':'Level'),gap:backWords(e),record:e.record,
      sub:grouped?null:[before,before?e.outlook.text:upper(e.outlook.text),e.outlook.tone==='win']})
  })
  land?.()
  // What is set down is the name or the ball in the end zone, not the band, which is as wide as the page.
  if(passed&&welcome(box))play([...box.children].find(row=>row.classList.contains('is-zone'))?.children[0],'settle')
}

// ---- A game: the two teams and the score, what it is doing in a tag between them, and who of the four needs which side.
// big: the Games screen's form, with room for how the pool is split (screen-games.js adds that). old: the scores are not
// current, so nothing is drawn as live and the tag says the score is the last known one.
export function gameBlock(big=false){
  const node=el('article','sc-game'+(big?' is-big':'')),top=el('div','sc-game-top'),mid=el('span','sc-game-mid'),need=el('div','sc-need'),note=el('p','sc-game-note')
  mid.append(tag(''),el('small'))
  top.append(el('b','sc-team'),el('span','sc-score'),mid,el('span','sc-score'),el('b','sc-team'))
  for(const side of ['away','home']){const p=el('p','sc-need-'+side);p.append(el('span'),el('span','sc-marks'));need.append(p)}
  node.append(top,need,note)
  return node
}
// A score: written only when it changed, and a number that takes the place of another comes up into it once (motion.js).
export function score(node,value){
  const was=node.textContent,next=String(value??'')
  if(was===next)return node
  node.textContent=next
  if(was!==''&&next!=='')roll(node)
  return node
}
export function fillGame(node,g,{old=false}={}){
  const [top,need,note]=[node.querySelector('.sc-game-top'),node.querySelector('.sc-need'),node.querySelector('.sc-game-note')],[away,as,mid,hs,home]=top.children
  const live=g.state==='live'&&!old,scored=g.awayScore!=null&&g.state!=='soon'
  cls(node,'is-live',live);attr(node,'data-state',g.state)
  set(away,g.away);set(home,g.home);score(as,scored?g.awayScore:'');score(hs,scored?g.homeScore:'')
  cls(as,'is-behind',scored&&g.awayScore<g.homeScore);cls(hs,'is-behind',scored&&g.homeScore<g.awayScore)
  const word=g.state==='live'?(old?'Last known':g.clock):g.state==='soon'?g.when||'To come':g.state==='final'?'Final':g.state==='tie'?'Final, tied':g.word
  set(mid.children[0],word);cls(mid.children[0],'is-quiet',!live)
  set(mid.children[1],g.tiebreak?'tiebreak game':'')
  attr(node,'aria-label',g.away+' at '+g.home+(scored?', '+g.awayScore+' to '+g.homeScore:'')+', '+(live?'being played, ':'')+word)
  ;[[g.away,g.need.away],[g.home,g.need.home]].forEach(([team,names],i)=>{
    const p=need.children[i]
    set(p.children[0],names.length?'Need '+team:'');marks(p.children[1],names)
  })
  set(note,[g.none.length?'No pick: '+g.none.join(', ')+'.':'',g.state==='void'?'Called off: it counts for nobody.':g.state==='held'?'On hold: it counts for nobody yet.':g.state==='stopped'?'This game can’t be checked right now, so it is not counted as live.':g.state==='tie'?'A tied NFL game is a loss for both sides.':''].filter(Boolean).join(' '))
  show(note,!!note.textContent)
}

// ---- How a screen hears of the scene. views: the view names it draws for. draw(scene, view) runs when the scene changed
// while one of them is on screen, and when one of them comes on screen with a scene it has not drawn. A screen that is
// hidden does no work at all. The scene is null until the week is on screen.
export function askScene(){const detail={scene:null};doc().dispatchEvent(new CustomEvent('poolcenter:scene-ask',{detail}));return detail.scene}
export const currentView=()=>doc().body?.dataset?.view||''
export function screen(views,draw){
  const mine=new Set([].concat(views))
  let scene=askScene(),drawn
  const run=()=>{
    const view=currentView()
    if(!mine.has(view)||drawn===scene)return
    drawn=scene
    try{draw(scene,view)}catch(error){console.warn('A screen could not be drawn:',error?.message??error)}
  }
  doc().addEventListener('poolcenter:scene',event=>{scene=event.detail??null;run()})
  // A screen that comes into sight is drawn as it stands: nothing travels or rolls on a tab change (motion.js, hush).
  doc().addEventListener('poolcenter:viewchange',()=>hush(run))
  // While there is no week on screen the engine may still have news (it gave up loading): the waiting words are drawn again.
  doc().addEventListener('poolcenter:update',()=>{if(scene===null&&drawn===null){drawn=undefined;run()}})
  hush(run)
  // again(): draw once more with the same scene (a screen's own choice changed).
  return{get scene(){return scene},again(){drawn=undefined;run()}}
}
// The week could not be loaded at all (the engine's own answer): no scene will come, so a screen that waits says so.
export function bootFailed(){
  const asked={op:'state'};doc().dispatchEvent(new CustomEvent('poolcenter:season',{detail:asked}))
  return asked.result?.failed===true
}
