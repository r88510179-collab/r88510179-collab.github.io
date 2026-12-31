// One instance per authorized snapshot. Never persist pool identifiers or selections.
// What it draws: the race (field-track.js) on Standings, the same race small on Home, and every entry as a list to search,
// filter and follow. Every word and place comes from the model; this file only decides where each is put.
// Following an entry lasts for this visit and this week only: field numbers change every week, so none is ever stored.
import {raceTrack,raceMotion,racePrint,tiesOf,entrySentence,unbroken} from './field-track.js?v=2'
import {rowWords} from './scene.js?v=2'
import {changed,takeoff,play,welcome} from './motion.js?v=1'
export const FIRST_ROWS=8
const FILTERS=['All entries','Following','','In first place']
const cap=s=>s?s[0].toUpperCase()+s.slice(1):s
// race: where the full race goes. list: where Every entry goes (its section and heading are the page's). home: the small race.
export function fieldBoard({race:pane,list:box,home=null,group='Your four'}) {
  const doc=box.ownerDocument
  const el=(tag,text,cls)=>{
    const n=doc.createElement(tag)
    if (text) n.textContent=text
    if (cls) n.className=cls
    return n
  }
  const input=el('input'), filter=el('select')
  input.type='search';input.placeholder='Find an entry';input.setAttribute('aria-label',input.placeholder);input.setAttribute('enterkeyhint','search')
  filter.setAttribute('aria-label','Show entries')
  for (const title of FILTERS) filter.append(el('option',title||group))
  const controls=el('div',null,'ff-tools'), list=el('div',null,'ff-list'), count=el('p',null,'ff-count'), more=el('button',null,'ff-more'), note=el('p','Tap an entry to follow it. Compare, under Picks, can then set it beside your four.','sc-note')
  more.type='button';count.setAttribute('role','status')
  controls.append(input,filter)
  box.append(controls,count,list,more,note)
  let model=null,chosen=null,live=null,print='',all=false,told=''
  const stars=new Set(), nodes=new Map(), ifs=new Map()
  // The row pressed last, for as long as nothing else has been pressed or given the focus. Safari does not give a pressed button
  // the focus, so the focus alone cannot say which row is under the finger (draw, below).
  let pressed=null
  // The row "Show all" gave the focus to, until something is pressed or the focus goes on. It was given so that whoever uses a
  // keyboard or a screen reader goes on at the first new line, and nobody chose that row, so it is not held (draw, below).
  let given=null
  const rowOf=target=>target?.closest?.('.ff-row')??null
  doc.addEventListener?.('click',({target})=>{pressed=rowOf(target);given=null},true)
  doc.addEventListener?.('focusin',({target})=>{if(!list.contains(target))pressed=null;if(target!==given)given=null})
  // Safari sends no click for a tap on something that takes none (an empty edge, a line of words). The finger that is lifted
  // says it there; one that scrolled the page is not lifted in this sense (pointercancel), so scrolling lets no row go.
  doc.addEventListener?.('pointerup',({target})=>{if(rowOf(target)!==pressed)pressed=null},true)
  // Motion is paused for both pictures at once, for this visit: the track, a score being told and the tour each of them makes
  // of itself, by the one control.
  const motion=raceMotion(doc.defaultView||{},()=>{track.flow();mini?.flow()})
  // What can stand over either picture: the tabs, which on a phone stay at the foot of the screen. The tour asks before each
  // stop, so that its words are never set under them (field-track.js).
  const covers=()=>[doc.querySelector?.('.bottom-nav')]
  // Pressing a lane or a pile explains it under the race; pressing it again, or another, lets it go.
  const track=raceTrack(doc,{motion,covers,focus:next=>{chosen=chosen&&chosen.id===next.id&&chosen.col===next.col?null:next;draw()}})
  pane.append(track.root)
  // Home has the same picture, smaller and all of a piece: it explains nothing itself.
  const mini=home?raceTrack(doc,{compact:true,motion,covers}):null
  if(home)home.append(mini.root)
  const update=(n,s)=>{if(n.textContent!==s)n.textContent=s}
  // Asked once for each state of the race: the same model with one game ended one way (weekly-field.js).
  const whatIf=(i,side)=>{
    const key=i+side
    if(!ifs.has(key))ifs.set(key,live?.whatIf?.(i,side)??null)
    return ifs.get(key)
  }
  // Who is followed, for the screens that set an entry beside the four (Compare). Told when it changes; names only.
  const following=()=>model?model.rows.filter(r=>stars.has(r.id)).map(r=>r.name):[]
  const tell=()=>{
    const names=following(),now=names.join('|')
    if(now===told)return
    told=now;doc.dispatchEvent?.(new CustomEvent('poolcenter:following',{detail:{names}}))
  }
  doc.addEventListener?.('poolcenter:following-ask',event=>{if(event?.detail)event.detail.names=following()})
  // scored: the draw follows a score check (not a search, a filter or a press), so rows that change place may travel.
  function draw(scored=false) {
    if(!model) return
    const {rows}=model, ties=tiesOf(model)
    // The full race is handed the games and "what if", which its tour asks of the games being played, to say on each plate
    // what a win would do; Home has no room to show that.
    track.draw(model,{chosen,stars,print,kick:live?.kick||'',games:live?.games,whatIf:live?.whatIf?whatIf:null});mini?.draw(model,{print,kick:live?.kick||'',games:live?.games})
    const q=input.value.trim().toLowerCase(), f=filter.selectedIndex
    const matches=rows.filter(r=>r.name.toLowerCase().includes(q)&&
      (!f||f===1&&stars.has(r.id)||f===2&&r.mine||f===3&&r.lead))
    // The whole pool is a long list: its first rows, then the rest when asked for. A search or a filter shows all it finds.
    const narrowed=!!q||f>0,shown=narrowed||all?matches:matches.slice(0,FIRST_ROWS)
    update(count,narrowed?(matches.length?matches.length+' of '+rows.length+(rows.length===1?' entry':' entries'):f===1&&!q?'You follow nobody yet. Tap an entry to follow it.':'No entry matches.'):'')
    count.hidden=!narrowed
    more.hidden=narrowed||all||matches.length<=FIRST_ROWS;update(more,'Show all '+rows.length)
    // When the lead changes nearly every row moves. The page stays where it is: no row is a scroll anchor (field-board.css),
    // and only the focused row, or else the one pressed last, that is really in sight, not off the screen or under the tabs or
    // a dialog, is held under the finger. A focused row keeps the focus wherever it is, which moving a node drops. A row that
    // was only given the focus is not held: the focus stays on its line, whoever stands there now, and the page stays too.
    const focus=doc.activeElement, line=given&&focus===given?[...list.children].indexOf(given):-1, focused=line<0&&list.contains(focus), anchor=focused?focus:list.contains(pressed)?pressed:null, was=anchor?.getBoundingClientRect()
    const held=was&&anchor.contains(doc.elementFromPoint(was.left+was.width/2,was.top+was.height/2))
    // Rows in sight travel to their new places when the scores move them, and the gold place is set down once when first
    // place passes (motion.js). What a search or a filter changes is simply shown.
    const reordered=changed(list,'order',shown.map(r=>r.id).join('|'),model.key),passed=changed(list,'first',model.leaders.map(r=>r.id).join('|'),model.key)
    const land=scored&&reordered?takeoff(list.children):null
    let cursor=list.firstChild
    for(const r of shown){
      let node=nodes.get(r.id)
      if(!node){
        node=el('button',null,'ff-row');node.type='button'
        // Place, who, record; under them whether first is still possible and the distance from it. A followed entry is then
        // said in full, where the rest lives: the tiebreak guess and how far off it is, the record in final games alone.
        node.append(el('span',null,'ff-place'),el('span',null,'ff-who'),el('span',null,'ff-rec'),el('span',null,'ff-sub'),el('span',null,'ff-full'))
        node.children[1].append(el(r.mine?'b':'span',r.name,r.mine?'sc-plate':'ff-name'),el('i'))
        node.children[3].append(el('span',null,'ff-out'),el('span',null,'ff-gap'))
        node.onclick=()=>{
          if(stars.has(r.id)){stars.delete(r.id);if(chosen?.id===r.id)chosen=null}
          else {stars.add(r.id);chosen={id:r.id}}
          draw();tell()
          if(!node.isConnected)filter.focus()
        }
        nodes.set(r.id,node)
      }
      const on=stars.has(r.id),w=rowWords(r,model,ties),[place,who,record,sub,full]=node.children,[out,gap]=sub.children
      node.setAttribute('aria-pressed',String(on))
      node.classList.toggle('first',!!r.lead)
      // An entry with no place yet (nothing has counted, or it has no picks) has none drawn: no mark stands in for a place.
      update(place,w.place);update(who.children[1],on?'Following':'');update(record,w.record)
      update(out,cap(w.outlook.text));out.className='ff-out'+(w.outlook.tone==='win'?' is-win':'')
      update(gap,r.back===0&&!r.lead&&r.gap!=null?'level, behind on the tiebreak':w.behind)
      update(full,on?unbroken(entrySentence(r,model,ties)):'')
      if(node!==cursor)list.insertBefore(node,cursor)
      cursor=node.nextSibling
    }
    while(cursor){const next=cursor.nextSibling;cursor.remove();cursor=next}
    if(anchor?.isConnected){
      if(focused)anchor.focus({preventScroll:true})
      const top=held?anchor.getBoundingClientRect().top-was.top:0
      if(top)doc.defaultView.scrollBy({top,behavior:'instant'})
    }
    if(line>=0){given=list.children[line]??null;if(given&&doc.activeElement!==given)given.focus({preventScroll:true})}
    land?.()
    if(scored&&passed&&welcome(list))play(nodes.get(model.leaders[0]?.id)?.children[0],'settle')
  }
  input.oninput=filter.onchange=()=>draw()
  more.onclick=()=>{all=true;draw();given=list.children[FIRST_ROWS]??null;given?.focus?.({preventScroll:true})}
  // extra: what weekly-field.js knows beside the model: the games, its "what if" and the first kickoff in words (all optional).
  return (next,extra=null)=>{
    if(!next||model?.key!==next.key){
      stars.clear();nodes.clear();list.replaceChildren();input.value='';filter.selectedIndex=0;chosen=null;all=false
    }
    const now=next?racePrint(next):''
    if(now!==print)ifs.clear()
    // The same picture as last time: nothing is laid out, written or asked again. The race still hears of it, because the
    // line that fills until the next score check starts again with every check.
    const same=!!next&&now===print&&model?.key===next.key
    model=next;live=extra;print=now
    pane.hidden=box.hidden=!next
    if(home)home.hidden=!next
    if(!next){track.draw(null);mini?.draw(null);tell();return}
    if(same){track.draw(model,{chosen,stars,print,kick:live?.kick||'',games:live?.games,whatIf:live?.whatIf?whatIf:null});mini?.draw(model,{print,kick:live?.kick||'',games:live?.games});return}
    draw(true);tell()
  }
}
