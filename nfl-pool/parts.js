// The shared pieces of the screens: small DOM helpers that write only what changed, the plates, tags and rows every screen
// uses (screens.css, "Parts"), the list of the four, a game's block, and how a screen is told of the scene. Nothing here
// grades, ranks or fetches: every word comes from the scene (scene.js) and is written as text, never as markup.
import {hush,changed,takeoff,play,roll,welcome} from './motion.js?v=1'
import {unbroken} from './field-track.js?v=2'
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
// thousandths of an em, capitals, digits and the marks a plate or a record uses (measured from assets/fonts with fontTools).
// For laying out what is placed by number (the tiebreak line, a chart). letterSpacing in em. An unknown character counts as a wide capital.
const GOTHIC={A:389,B:364,C:358,D:372,E:327,F:301,G:363,H:380,I:188,J:212,K:375,L:295,M:484,N:395,O:358,P:352,Q:358,R:357,S:338,T:332,U:368,V:362,W:512,X:374,Y:358,Z:316,
  0:354,1:240,2:363,3:352,4:351,5:342,6:342,7:307,8:340,9:342,' ':154,'.':157,'·':105,',':151,'–':394,'-':217,"'":151,'&':423}
export function gothicWidth(text,size=17,letterSpacing=0){
  let em=0;const chars=[...String(text??'').toUpperCase()]
  for(const c of chars)em+=(GOTHIC[c]??400)/1000+letterSpacing
  return em*size
}
// A plate's width: its word and the padding each side (6px, as .sc-plate; the small ones 5px).
export const plateWidth=(text,size=17,pad=6)=>Math.ceil(gothicWidth(text,size)+2*pad)
// A length the page was given in pixels, said in the size of the letters it was counted for, so that it grows with them
// when somebody makes only the letters larger. Rounded up, so it is never less than was counted.
export const inEm=(px,size)=>Math.ceil(px/size*1e4)/1e4+'em'
// The room the names have in a list of the four (.sc-fours: Home, Standings, What if, Season): the widest plate of the
// list at 18px with the plates' letter-spacing and 6px each side, and the 8px that part it from the place. It is said in the
// row's own letters (15px), and the stylesheet gives every row of the list that much where it is more than the column as
// drawn. So the four's own names stand as they were drawn, a long one (BARTHOLOMEW is 89px, in a column of 76px on a
// small phone) is whole, and the places still stand under each other.
export const FOUR_TEXT=15,FOUR_NAME=18
export const nameNeeds=names=>Math.max(0,...names.map(name=>Math.ceil(gothicWidth(name,FOUR_NAME,.01))+12+8))
export function nameRoom(box,names){
  const needs=nameNeeds(names),value=needs?inEm(needs,FOUR_TEXT):''
  if(box.style.getPropertyValue('--sc-name')!==value)box.style.setProperty('--sc-name',value)
}

// ---- Parts.
// A name on a plate. tone: '' (ink), 'gold' (first place in the pool), 'accent' (the season's leader), 'hollow' (a place it left).
export function plate(name,tone=''){return el('b','sc-plate'+(tone?' is-'+tone:''),name)}
export function plates(box,names){
  keyed(box,names,n=>n,n=>plate(n),()=>{})
  return box
}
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

// ---- Your four: first place in the pool on a gold line of its own (unless it is one of the four, whose row is then gold),
// then each of the four with its place, record, what counts in final games alone, whether first is still possible and how
// far first place is. box keeps its rows between scenes.
export function fourList(box,scene){
  const rows=[]
  const lead=scene.lead&&!(scene.lead.count===1&&scene.lead.mine===1)?scene.lead:null
  if(lead)rows.push({key:'~lead',lead})
  for(const e of scene.four)rows.push({key:'e'+e.id,e})
  // When places change the rows travel to their new places, and when first place passes its gold mark is set down once
  // (motion.js: only where motion is welcome, and never when nothing changed).
  nameRoom(box,scene.four.map(e=>e.name))
  const reordered=changed(box,'order',rows.map(r=>r.key).join('|'),scene.key),passed=changed(box,'first',(scene.lead?.names||[]).join('|'),scene.key)
  const land=reordered?takeoff(box.children):null
  keyed(box,rows,r=>r.key,r=>{
    const row=el('div','sc-four'+(r.lead?' is-lead is-gold':''))
    if(r.lead)row.append(tag('1st','gold'),el('span','sc-four-name'),el('span','sc-four-rec'))
    else row.append(plate(r.e.name),el('span','sc-four-place'),el('span','sc-four-rec'),el('span','sc-four-sub'),el('span','sc-four-gap'))
    if(!r.lead){row.children[3].append(el('span'),el('span'))}
    return row
  },(row,r)=>{
    if(r.lead){set(row.children[1],r.lead.says);set(row.children[2],r.lead.record);return}
    const e=r.e,[name,place,record,sub,gap]=row.children
    cls(row,'is-gold',e.first);cls(name,'is-gold',e.first)
    set(place,e.place||(e.none?'No picks':e.started?'Not placed':e.waiting?'No place yet':'Level'))
    set(record,e.record);set(gap,e.behind)
    const before=e.finals?'Finals '+e.finals+' · ':''
    set(sub.children[0],before);set(sub.children[1],before?e.outlook.text:upper(e.outlook.text))
    cls(sub.children[1],'is-win',e.outlook.tone==='win')
  })
  land?.()
  if(passed&&welcome(box))play([...box.children].flatMap(row=>[...row.children]).find(node=>node.classList.contains('is-gold')&&(node.classList.contains('sc-tag')||node.classList.contains('sc-plate'))),'settle')
}

// ---- A game: the two teams and the score, what it is doing in a tag between them, and who of the four needs which side.
// big: the Games screen's form, with room for how the pool is split (screen-games.js adds that). old: the scores are not
// current, so nothing is drawn as live and the tag says the score is the last known one.
export function gameBlock(big=false){
  const node=el('article','sc-game'+(big?' is-big':'')),top=el('div','sc-game-top'),mid=el('span','sc-game-mid'),need=el('div','sc-need'),note=el('p','sc-game-note')
  mid.append(tag(''),el('small'))
  top.append(el('b','sc-team'),el('span','sc-score'),mid,el('span','sc-score'),el('b','sc-team'))
  for(const side of ['away','home']){const p=el('p','sc-need-'+side);p.append(el('span'),el('span','sc-plates'));need.append(p)}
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
    set(p.children[0],names.length?'Need '+team:'');plates(p.children[1],names)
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
