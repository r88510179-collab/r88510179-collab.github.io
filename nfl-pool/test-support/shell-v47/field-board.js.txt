// One instance per authorized snapshot. Never persist pool identifiers or selections.
// What it draws, top to bottom: the strip that stays in sight (who is first, in one line, with a word for live or final); the
// race (field-track.js) and the games that can still change it; then every entry as a list to search, filter and follow.
// Every word and place comes from the model; this file only decides where each is put.
import {raceTrack,raceMotion,raceGames,racePrint,leadLine,stateWords,tiesOf,placeWords,behindWords,entrySentence,outlookShort,ordinal,unbroken} from './field-track.js?v=1'
export function fieldBoard(pane,strip,group='My entries',home=null) {
  const doc=pane.ownerDocument
  const el=(tag,text,cls)=>{
    const n=doc.createElement(tag)
    if (text) n.textContent=text
    if (cls) n.className=cls
    return n
  }
  const heading=el('h2','Every entry'), input=el('input'), filter=el('select')
  input.type='search';input.placeholder='Find an entry';input.setAttribute('aria-label',input.placeholder)
  filter.setAttribute('aria-label','Show entries')
  for (const title of ['All entries','Following',group,'Leaders']) filter.append(el('option',title))
  const controls=el('div',null,'ff-tools'), count=el('p',null,'ff-count'), list=el('div',null,'ff-list'), summary=el('div')
  const lead=el('button'), line=el('span'), mark=el('span',null,'ff-state')
  lead.type='button';lead.title='Show every overall leader';lead.append(line,mark)
  controls.append(input,filter)
  strip.append(lead,summary)
  lead.setAttribute('aria-live','polite')
  summary.setAttribute('aria-live','polite')
  let model=null,selected=null,own=null,chosen=null,live=null,print='',all=false,drawn=''
  const stars=new Set(), nodes=new Map(), ifs=new Map()
  // The row pressed last, for as long as nothing else has been pressed or given the focus. Safari does not give a pressed button
  // the focus, so the focus alone cannot say which row is under the finger (draw, below).
  let pressed=null
  const rowOf=target=>target?.closest?.('.ff-row')??null
  doc.addEventListener?.('click',({target})=>{pressed=rowOf(target)},true)
  doc.addEventListener?.('focusin',({target})=>{if(!list.contains(target))pressed=null})
  // Safari sends no click for a tap on something that takes none (an empty edge, a line of words). The finger that is lifted
  // says it there; one that scrolled the page is not lifted in this sense (pointercancel), so scrolling lets no row go.
  doc.addEventListener?.('pointerup',({target})=>{if(rowOf(target)!==pressed)pressed=null},true)
  // What is brought into sight, by the keyboard above all, stops clear of the strip, which is as tall as its words make it and
  // is gone on Survivor. Read when its size changes and never otherwise. 16px: a browser that brings the words of a field into
  // sight and not its box still shows the box, and the ring around it (pool-center.css does the same over the menu at the foot).
  const Watch=doc.defaultView?.ResizeObserver
  if(Watch)new Watch(()=>{const tall=strip.offsetHeight;doc.documentElement.style.scrollPaddingTop=tall?tall+16+'px':''}).observe(strip,{box:'border-box'})
  // Motion is paused for both pictures at once, for this visit: the track, a score being told and the tour each of them makes
  // of itself, by the one control. When first place passes in either the strip is told: its one line gets one quiet mark
  // (field-board.css) and stays one line. The strip itself never moves.
  const motion=raceMotion(doc.defaultView||{},()=>{track.flow();mini?.flow()})
  // The strip, like the race under it, keeps the last holder of first place in sight until the gold passes: kept is for the eye
  // alone, and the line that is read says the new holder from the first moment. handed: how the strip read before this draw,
  // and led: whether somebody was first then.
  const kept=el('span',null,'ff-was');kept.setAttribute('aria-hidden','true')
  let handed=null,led=false
  const hold=on=>{
    if(on&&handed){update(kept,handed.text);lead.insertBefore(kept,mark);lead.className=handed.led?'first is-held':'is-held'}
    else if(kept.parentNode){kept.remove();lead.className=model?.leaders[0]?'first':''}
  }
  const onstep=(step,pass)=>{
    if(step==='game'){if(pass)hold(true)}
    else if(step==='pass'){hold(false);strip.setAttribute('data-pass','on')}
    else if(!step){hold(false);strip.setAttribute('data-pass','off')}
  }
  // What can stand over either picture: the strip, which stays at the top of the screen, and the page's menu, which on a phone
  // stays at its foot. The tour asks before each stop, so that its words are never set under one of them (field-track.js).
  const covers=()=>[strip,doc.querySelector?.('.bottom-nav')]
  // Pressing a lane or a pile explains it under the race; pressing it again, or another, lets it go.
  const track=raceTrack(doc,{motion,onstep,covers,focus:next=>{chosen=chosen&&chosen.id===next.id&&chosen.col===next.col?null:next;draw()}})
  const games=el('section',null,'rt-games'),gamesTitle=el('h2'),gamesNote=el('p',null,'rt-games-note'),cards=el('div'),more=el('button',null,'rt-more')
  more.type='button';more.onclick=()=>{all=true;draw()}
  games.append(gamesTitle,gamesNote,cards,more)
  // The race stands first in the pane, above the page's own link down to Your Group, and the games follow it.
  pane.insertBefore(track.root,pane.firstChild);pane.insertBefore(games,track.root.nextSibling)
  pane.append(heading,controls,count,list)
  // Home has the same picture, smaller and all of a piece: it explains nothing itself and opens the full one.
  const go=el('button','Open the race','rt-open');go.type='button';go.setAttribute('data-view-target','standings')
  const mini=home?raceTrack(doc,{compact:true,action:go,motion,onstep,covers}):null
  if(home)home.append(mini.root)
  const update=(n,s)=>{if(n.textContent!==s)n.textContent=s}
  // Asked once for each state of the race: the same model with one game ended one way (weekly-field.js).
  const whatIf=(i,side)=>{
    const key=i+side
    if(!ifs.has(key))ifs.set(key,live?.whatIf?.(i,side)??null)
    return ifs.get(key)
  }
  // Answers the first kickoff, in words, for the sentence under the race before anything has started.
  function drawGames() {
    const said=raceGames(model,live?.games,{whatIf:live?.whatIf?whatIf:null,all}),now=JSON.stringify(said)
    if(now===drawn)return said.kick
    drawn=now;games.hidden=!said.title
    update(gamesTitle,said.title);update(gamesNote,said.note);gamesNote.hidden=!said.note
    cards.replaceChildren()
    for(const g of said.cards){
      const card=el('article',null,'rt-game'+(g.status==='live'?' is-live':'')),top=el('div',null,'rt-game-head'),when=el('span',null,'rt-when')
      // A game is called live only while it is being played: one on hold says so, and one to come gives its kickoff.
      when.append(el('b',g.when),el('i',g.status==='live'?'Live':g.status==='hold'?'Not counted':g.tiebreak?'Tiebreak game':''))
      top.append(el('b',g.away),el('span',g.score?String(g.score[0]):'','rt-score'),when,el('span',g.score?String(g.score[1]):'','rt-score'),el('b',g.home))
      card.setAttribute('aria-label',g.away+' at '+g.home+', '+(g.status==='live'?'live, '+g.score.join(' to ')+', ':'')+g.when)
      const need=el('div',null,'rt-need')
      for(const [team,names] of [[g.away,g.sides.away],[g.home,g.sides.home]]){
        const side=el('p');side.append(el('span','Need '+team),el('b',names.length?names.join(' · '):'Nobody'));need.append(side)
      }
      card.append(top,need)
      if(g.unpicked.length)card.append(el('p','No pick: '+g.unpicked.join(' · '),'rt-game-note'))
      if(g.lines.length){
        // Set out under the two teams for the eye, and each row said once as a sentence for a screen reader. There is one row
        // for each tracked entry at every score (field-track.js), so the card keeps its height while its game is played.
        const table=el('div',null,'rt-if'),row=(a,who,h,cls,text)=>{
          const r=el('p',null,cls),cells=[el('span',a),el('b',who),el('span',h)]
          for(const cell of cells)cell.setAttribute('aria-hidden','true')
          r.append(...cells);if(text)r.append(el('span',text,'pc-sr'));return r
        }
        table.append(row('If '+g.away+' wins','','If '+g.home+' wins','rt-if-head'))
        for(const l of g.lines)table.append(row(l.away,l.who,l.home,l.pick?'rt-on-'+l.pick:'',l.text))
        card.append(table)
        if(g.tiebreak)card.append(el('p','This is the tiebreak game: its total score settles ties.','rt-game-note'))
      }
      cards.append(card)
    }
    more.hidden=!said.more;update(more,said.more?'Show all '+(said.cards.length+said.more)+' games':'')
    return said.kick
  }
  function draw() {
    if(!model) return
    const {leaders,rows}=model
    const top=leaders[0], pick=rows.find(r=>r.id===selected), state=stateWords(model), ties=tiesOf(model)
    // The strip is one line whatever the week is doing, so nothing under it moves when the first leader arrives.
    handed={text:line.textContent,led};led=!!top
    update(line,unbroken(leadLine(model)));update(mark,state.mark)
    if(!kept.parentNode)lead.className=top?'first':''
    strip.setAttribute('data-state',state.kind)
    update(summary,pick?.picks?'Following '+pick.name+(pick.rank==null?'':': '+placeWords(pick,ties)+(pick.lead?'':', '+behindWords(pick))):'')
    const kick=drawGames()
    // Both pictures are handed the games, for the tour each makes of itself. The full race is handed "what if" as well, which
    // its tour asks of the games being played, to say on each plate what a win would do; Home has no room to show that.
    track.draw(model,{chosen,stars,print,kick,games:live?.games,whatIf:live?.whatIf?whatIf:null});mini?.draw(model,{print,kick,games:live?.games})
    const q=input.value.trim().toLowerCase(), f=filter.selectedIndex
    const matches=rows.filter(r=>r.name.toLowerCase().includes(q)&&
      (!f||f===1&&stars.has(r.id)||f===2&&r.mine||f===3&&r.lead))
    count.textContent=matches.length+' of '+rows.length+' entries · '+model.size+' with picks · Tap one to follow it'
    // When the lead changes nearly every row moves. The page stays where it is: no row is a scroll anchor (field-board.css),
    // and only the focused row, or else the one pressed last, that is really in sight, not off the screen or under the strip,
    // the tabs or a dialog, is held under the finger. A focused row keeps the focus wherever it is, which moving a node drops.
    const focus=doc.activeElement, focused=list.contains(focus), anchor=focused?focus:list.contains(pressed)?pressed:null, was=anchor?.getBoundingClientRect()
    const held=was&&anchor.contains(doc.elementFromPoint(was.left+was.width/2,was.top+was.height/2))
    let cursor=list.firstChild
    for(const r of matches){
      let node=nodes.get(r.id)
      if(!node){
        node=el('button',null,'ff-row');node.type='button'
        node.append(el('strong'),el('span'),el('small'))
        node.onclick=()=>{
          if(stars.has(r.id)){stars.delete(r.id);if(selected===r.id)selected=own;if(chosen?.id===r.id)chosen=null}
          else {stars.add(r.id);selected=r.id;chosen={id:r.id}}
          draw()
          if(!node.isConnected)filter.focus()
        }
        nodes.set(r.id,node)
      }
      const on=stars.has(r.id)
      node.setAttribute('aria-pressed',String(on))
      node.classList.toggle('first',r.lead)
      // Place, name, record and distance; under them one plain line. A followed entry is said in full, where the rest lives:
      // the tiebreak guess and how far off it is, the record in final games alone, and whether first is still possible.
      // An entry with no place yet (nothing has counted, or it has no picks) is its name alone: no mark stands in for a place.
      update(node.children[0],(r.rank?ordinal(r.rank)+'  ':'')+r.name+(r.mine?' · '+group:'')+(on?' ★':''))
      update(node.children[1],r.picks?r.w+'–'+r.l+(r.back!=null?' · '+behindWords(r):''):'No picks')
      update(node.children[2],unbroken(on?entrySentence(r,model,ties):outlookShort(r)))
      if(node!==cursor)list.insertBefore(node,cursor)
      cursor=node.nextSibling
    }
    while(cursor){const next=cursor.nextSibling;cursor.remove();cursor=next}
    if(anchor?.isConnected){
      if(focused)anchor.focus({preventScroll:true})
      const top=held?anchor.getBoundingClientRect().top-was.top:0
      if(top)doc.defaultView.scrollBy({top,behavior:'instant'})
    }
  }
  input.oninput=filter.onchange=draw
  lead.onclick=()=>{
    filter.selectedIndex=3;input.value='';draw()
    if(pane.getClientRects().length===0)doc.querySelector('[data-view-target="standings"],[data-route="standings"][href],[data-route="results"][href]')?.click()
    doc.defaultView.requestAnimationFrame(()=>{heading.scrollIntoView();filter.focus({preventScroll:true})})
  }
  // extra: what weekly-field.js knows beside the model, the open games and its "what if" (both optional).
  return (next,focusId,extra=null)=>{
    if(!next||model?.key!==next.key){
      stars.clear();nodes.clear();list.replaceChildren();input.value='';filter.selectedIndex=0;chosen=null;all=false
      selected=own=next?.rows.find(r=>r.mine&&r.id===focusId)?.id??next?.rows.find(r=>r.mine&&group==='My entries')?.id
      count.textContent=line.textContent=mark.textContent=summary.textContent=''
    }
    const now=next?racePrint(next):''
    if(now!==print)ifs.clear()
    model=next;live=extra;print=now
    if(focusId&&next?.rows.some(r=>r.mine&&r.id===focusId)){own=focusId;if(!stars.has(selected))selected=own}
    pane.hidden=strip.hidden=!next
    if(home)home.hidden=!next
    if(!next){track.draw(null);mini?.draw(null);drawn='';cards.replaceChildren()}
    draw()
  }
}
