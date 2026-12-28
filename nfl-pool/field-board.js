// One instance per authorized snapshot. Never persist pool identifiers or selections.
export function fieldBoard(pane,strip,group='My entries') {
  const doc=pane.ownerDocument
  const el=(tag,text,cls)=>{
    const n=doc.createElement(tag)
    if (text) n.textContent=text
    if (cls) n.className=cls
    return n
  }
  const heading=el('h2','Full field'), input=el('input'), filter=el('select')
  input.type='search';input.placeholder='Find an entry';input.setAttribute('aria-label',input.placeholder)
  filter.setAttribute('aria-label','Show entries')
  for (const title of ['All entries','Following',group,'Leaders']) filter.append(el('option',title))
  const controls=el('div',null,'ff-tools'), count=el('p'), list=el('div'), summary=el('div')
  const lead=el('button'), note=el('span')
  lead.type='button';lead.title='Show every overall leader'
  controls.append(input,filter)
  pane.append(heading,controls,count,list)
  strip.append(lead,note,summary)
  lead.setAttribute('aria-live','polite')
  summary.setAttribute('aria-live','polite')
  let model=null,selected=null,own=null
  const stars=new Set(), nodes=new Map()
  function label(r) {
    const rank=r.rank?'#'+r.rank+' of '+model.size:'—'
    const tie=r.diff==null?'':' · Pick '+r.guess+' · '+r.diff+' off'+(r.gap==null?'':' · TB gap '+r.gap)
    return rank+' '+r.name+' · '+r.w+'–'+r.l+(r.back!=null?' · '+r.back+' back':'')+tie
  }
  const update=(n,s)=>{if(n.textContent!==s)n.textContent=s}
  function draw() {
    if(!model) return
    const {leaders,rows,total,mode,stamp}=model
    const top=leaders[0], pick=rows.find(r=>r.id===selected)
    lead.hidden=!top
    update(lead,!top?'':leaders.length===1?'Overall '+label(top):
      'Overall #1 · '+leaders.length+' tied · '+top.w+'–'+top.l+(top.diff==null?'':' · '+top.diff+' off')+' · View all')
    update(note,mode+(total==null?'':' · Total '+total)+(stamp?' · '+new Date(stamp).toLocaleTimeString():''))
    update(summary,pick?.picks?(pick.mine?group+' · ':'Following · ')+label(pick)+' · '+(pick.outlook||'Pending'):'')
    const q=input.value.trim().toLowerCase(), f=filter.selectedIndex
    const matches=rows.filter(r=>r.name.toLowerCase().includes(q)&&
      (!f||f===1&&stars.has(r.id)||f===2&&r.mine||f===3&&r.lead))
    count.textContent=matches.length+' of '+rows.length+' entries · '+model.size+' ranked or pending · Tap to follow'
    // When the lead changes nearly every row moves. The page stays where it is: no row is a scroll anchor (field-board.css),
    // and only a focused row that is really in sight, not off the screen or under the strip, the tabs or a dialog, is held
    // under the finger. Wherever it is it keeps the focus, which moving a node drops.
    const focus=doc.activeElement, anchor=list.contains(focus)?focus:null, was=anchor?.getBoundingClientRect()
    const held=was&&anchor.contains(doc.elementFromPoint(was.left+was.width/2,was.top+was.height/2))
    let cursor=list.firstChild
    for(const r of matches){
      let node=nodes.get(r.id)
      if(!node){
        node=el('button',null,'ff-row');node.type='button'
        node.append(el('strong'),el('span'),el('small'))
        node.onclick=()=>{
          if(stars.has(r.id)){stars.delete(r.id);if(selected===r.id)selected=own}
          else {stars.add(r.id);selected=r.id}
          draw()
          if(!node.isConnected)filter.focus()
        }
        nodes.set(r.id,node)
      }
      const on=stars.has(r.id)
      node.setAttribute('aria-pressed',String(on))
      node.classList.toggle('first',r.lead)
      update(node.children[0],(r.rank?'#'+r.rank:'—')+'  '+r.name+(r.mine?' · '+group:'')+(on?' ★':''))
      update(node.children[1],r.picks?r.w+'–'+r.l+(r.back!=null?' · '+r.back+' back':''):'No picks')
      update(node.children[2],!r.picks?'':[
        'Finals '+r.fixed+'–'+r.lost,
        r.guess!=null?'Pick '+r.guess:'',
        r.diff!=null?r.diff+' off':'',r.gap!=null?'TB gap '+r.gap:'',r.outlook,r.note
      ].filter(Boolean).join(' · '))
      if(node!==cursor)list.insertBefore(node,cursor)
      cursor=node.nextSibling
    }
    while(cursor){const next=cursor.nextSibling;cursor.remove();cursor=next}
    if(anchor?.isConnected){
      anchor.focus({preventScroll:true})
      const top=held?anchor.getBoundingClientRect().top-was.top:0
      if(top)doc.defaultView.scrollBy({top,behavior:'instant'})
    }
  }
  input.oninput=filter.onchange=draw
  lead.onclick=()=>{
    filter.selectedIndex=3;input.value='';draw()
    if(pane.getClientRects().length===0)doc.querySelector('[data-view-target="standings"],[data-route="standings"][href],[data-route="results"][href]')?.click()
    doc.defaultView.requestAnimationFrame(()=>{pane.scrollIntoView();filter.focus({preventScroll:true})})
  }
  return (next,focusId)=>{
    if(!next||model?.key!==next.key){
      stars.clear();nodes.clear();list.replaceChildren();input.value='';filter.selectedIndex=0
      selected=own=next?.rows.find(r=>r.mine&&r.id===focusId)?.id??next?.rows.find(r=>r.mine&&group==='My entries')?.id
      count.textContent=lead.textContent=note.textContent=summary.textContent=''
    }
    model=next
    if(focusId&&next?.rows.some(r=>r.mine&&r.id===focusId)){own=focusId;if(!stars.has(selected))selected=own}
    pane.hidden=strip.hidden=!next
    draw()
  }
}
