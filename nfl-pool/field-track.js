// The race, drawn: one picture of the whole field that is read without reading. First place is the finish line on the right and
// every step to the left is one more win behind it. Every entry is a dot, so the crowd is seen; the tracked entries run in lanes
// of their own, by name; first place wears the gold. Under it, in plain words, what was pressed, and the games still open.
// Nothing here ranks, grades or decides: every place, record and distance is read from the model field-race.js made, and "what
// if this game ended that way" is that same function asked again by weekly-field.js. The words and the geometry are pure functions,
// tested without a page; the part at the end puts them on one.
//
// Drawn with: plain elements for everything that is read or pressed (the lanes, the columns, the words), so a screen reader, a
// keyboard and a text size setting all work, and one canvas for the dots, because six hundred of them moving at once is one
// bitmap to a canvas and six hundred elements to anything else. The canvas is decoration over a text equivalent.

export const ordinal=n=>{const t=n%100,o=n%10;return n+(t>=11&&t<=13?'th':o===1?'st':o===2?'nd':o===3?'rd':'th')}
const many=(n,one,more=one+'s')=>n+' '+(n===1?one:more)
const listed=names=>names.length<3?names.join(' and '):names.slice(0,-1).join(', ')+' and '+names.at(-1)
const byId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0
const record=r=>r.w+'–'+r.l

// How many entries share each place. Entries that share one are told so; no place is ever made up here.
export function tiesOf(model){
  const ties=new Map()
  for(const r of model.rows)if(r.rank!=null)ties.set(r.rank,(ties.get(r.rank)||0)+1)
  return ties
}
export const placeWords=(r,ties)=>r.rank==null?'':(ties.get(r.rank)>1?'tied ':'')+ordinal(r.rank)
// Distance from first, in wins. Level on wins is not first: the closest tiebreak guess is.
export const behindWords=r=>r.back==null?'':r.back?r.back+' behind':r.lead?'first':'level on wins'

// ---- What the week is, in one word for the marker and one sentence under the picture. A projection and a result are told apart
// in words, here, and never by colour. hold: field-race.js's own reason, said plainly.
const HOLDS={'game on hold':'A game is on hold and counts for nobody.','rulings unavailable':'The pool’s rulings cannot be read right now.','ruling under review':'A ruling is under review.'}
const STATES={
  pre:['Not started','No game has started.'],
  live:['Live','Live projection: a game in progress counts as it stands now. Not official until every game is final.'],
  delayed:['Delayed','Scores are delayed. This is the last known picture, not the current one.'],
  provisional:['Provisional','Every game is over, but the result is not final yet.'],
  recorded:['Final','Official: these are the recorded results.'],
  final:['Final','Official: every game is final.']}
export function stateWords(model){
  const [mark,says]=STATES[model.state]||STATES.live,hold=model.hold?HOLDS[model.hold]||'Paths to first are on hold: '+model.hold+'.':''
  return{mark:model.hold&&model.state==='live'?'Live · '+model.hold:mark,says:[says,hold].filter(Boolean).join(' ')}
}
// The line that stays in sight on every Pick'em page: who is first, or that nobody is yet.
export function leadLine(model){
  const top=model.leaders[0],n=model.leaders.length
  if(!top)return model.state==='pre'?'No scores yet':model.started?'No entry with picks leads':'Under way and level: nobody leads yet'
  return n===1?'1st: '+top.name+', '+record(top):n+' tied for 1st at '+record(top)
}

// ---- One entry, said in full. Everything the old row abbreviated is here in words: place, record, distance, the tiebreak guess
// and how far off it is, the record in final games alone, and whether first is still possible.
const OUTLOOK={
  'Can finish first':['Can still finish first','Can still finish first.'],
  'Out of first':['Cannot finish first','Cannot finish first this week.'],
  'First undecided':['First place not settled','Too close to say yet whether first is still possible.'],
  'Can still be level for first':['Can still be level for first','Can still finish level for first.'],
  'Projected first':['Projected first, not official','Projected first. Not official yet.'],
  'Level on wins':['Level on wins, not official','Level on wins with the projected first. Not official yet.'],
  'Outside projected first':['Outside projected first','Outside first on this projection. Not official yet.'],
  'First on results':['First on the results','First on the final results.'],
  'Level for first':['Level for first','Level for first on the final results.'],
  'No picks':['No picks','']}
// The short form, for a row of the list. Before the first score there is no outlook to give, so the tiebreak guess stands there.
export function outlookShort(r){
  if(!r.picks)return''
  if(r.outlook)return OUTLOOK[r.outlook]?.[0]??r.outlook
  return r.none?'No picks':r.guess!=null?'Tiebreak guess '+r.guess:''
}
function outlookSentence(r,model){
  if(r.outlook!=='First undecided')return OUTLOOK[r.outlook]?.[1]??(r.outlook?r.outlook+'.':'')
  return model.state==='delayed'?'Whether first is still possible is not said while scores are delayed.':model.hold?'Whether first is still possible is not said while this is on hold.':OUTLOOK[r.outlook][1]
}
export function entrySentence(r,model,ties=tiesOf(model)){
  if(!r.picks)return r.name+' has no picks this week and is not ranked.'
  const parts=[]
  if(r.rank==null)parts.push(r.name+(r.none?' has no picks this week.':' is level with everyone: no game has counted yet.'))
  else{
    const others=ties.get(r.rank)-1,place=others?'tied for '+ordinal(r.rank)+' with '+many(others,'other'):ordinal(r.rank)+' of '+model.size
    const gap=r.rank===1?'':r.back?', '+many(r.back,'win')+' behind first':', level on wins with first'
    parts.push((r.none?r.name+' has no picks this week: ':r.name+' is ')+place+' at '+record(r)+gap+'.')
  }
  if(r.guess!=null)parts.push('Tiebreak guess '+r.guess+(r.diff!=null?', '+many(r.diff,'point')+' off':'')+(r.gap?', '+r.gap+' more than first place':'')+'.')
  if(r.rank!=null&&(r.fixed!==r.w||r.lost!==r.l))parts.push('In final games only: '+r.fixed+'–'+r.lost+'.')
  if(!r.none)parts.push(outlookSentence(r,model))
  return parts.filter(Boolean).join(' ')
}
// The sentence under the picture when nothing is pressed: who is first, then the best of the tracked entries. Before the first
// game it is when that game starts (kick: its kickoff in words, from the games handed over, when there is one).
export function raceSentence(model,ties=tiesOf(model),kick=''){
  if(model.state==='pre')return kick?'Everyone is level. First game: '+kick+'.':'No game has started, so everyone is level.'
  if(!model.started)return'Games are under way and level. Nobody leads yet.'
  const top=model.leaders[0],n=model.leaders.length,mine=model.rows.filter(r=>r.mine&&r.rank!=null&&!r.none),parts=[]
  if(!top)parts.push('No entry with picks leads.')
  else if(n===1)parts.push(top.name+' is 1st at '+record(top)+'.')
  else{
    const ours=model.leaders.filter(r=>r.mine).map(r=>r.name)
    parts.push(n+' entries are tied for 1st at '+record(top)+(ours.length?', '+listed(ours)+' among them':'')+'.')
  }
  const best=mine[0]
  if(best&&!best.lead){
    const level=mine.filter(r=>r.rank===best.rank)
    parts.push('Your best: '+listed(level.map(r=>r.name))+', '+placeWords(best,ties)+(best.back?' and '+many(best.back,'win')+' behind.':', level on wins with first.'))
  }
  return parts.join(' ')
}

// ---- The geometry. width and height are the dots' box in CSS pixels. Columns run left to right from the farthest behind to the
// finish; one is never narrower than a finger (44px), so on a phone the far end is one column for "that many or more".
export const MIN_COL=44
const PITCHES=[8,7,6,5,4,3]
export function trackLayout(model,{width=320,height=78,stars=null}={}){
  const field=model.rows.filter(r=>r.picks),mine=model.rows.filter(r=>r.mine).sort(byId),ties=tiesOf(model)
  const ranked=model.started&&field.some(r=>r.rank!=null),far=ranked?field.reduce((n,r)=>Math.max(n,r.back??0),0):0
  const fit=Math.max(3,Math.floor(width/MIN_COL)),n=ranked?Math.min(fit,Math.max(3,far+1)):fit,cw=width/n,plus=ranked&&far+1>n
  const colOf=r=>ranked&&r.rank!=null?Math.min(r.back,n-1):n-1
  // Before the first score nobody has moved: the whole field stands at the start, in one pile as wide as the columns it will leave.
  const piles=ranked?Array.from({length:n},()=>[]):[field]
  if(ranked)for(const r of field)piles[colOf(r)].push(r)
  const pileWidth=ranked?cw-8:Math.max(cw-8,Math.floor(width*.42)),most=Math.max(1,...piles.map(p=>p.length))
  let pitch=PITCHES.find(p=>Math.ceil(most/Math.max(1,Math.floor(pileWidth/p)))*p<=height)
  // More entries in one column than dots that fit at the smallest size: each dot then stands for several, and the picture says so.
  let each=1
  if(!pitch){pitch=3;each=Math.ceil(most/(Math.max(1,Math.floor(pileWidth/3))*Math.floor(height/3)))}
  const perRow=Math.max(1,Math.floor(pileWidth/pitch)),dots=[]
  piles.forEach((pile,back)=>{
    // The right edge of a pile is the side nearer the finish; the best placed entry of a column is its bottom right dot.
    const right=ranked?(n-back)*cw-(cw-perRow*pitch)/2:4+perRow*pitch
    for(let k=0;k*each<pile.length;k++){
      const group=pile.slice(k*each,k*each+each),r=group[0]
      dots.push({id:each===1?r.id:null,x:right-(k%perRow)*pitch-pitch/2,y:height-Math.floor(k/perRow)*pitch-pitch/2,
        kind:group.some(x=>x.lead)?'lead':group.some(x=>stars?.has(x.id))?'star':group.some(x=>x.mine)?'mine':'field'})
    }
  })
  const cols=ranked?Array.from({length:n},(_,i)=>{
    const back=n-1-i,open=plus&&back===n-1
    return{back,open,label:back+(open?'+':''),count:piles[back].length,left:i/n,mine:piles[back].filter(r=>r.mine).map(r=>r.name)}
  }):[]
  const lanes=mine.map(r=>{
    const on=ranked&&r.rank!=null&&r.picks,x=on?(n-1-colOf(r)+.5)/n:.5/n
    return{id:r.id,name:r.name,x,lead:!!r.lead,none:!r.picks||r.none,flip:x>.5,place:on?placeWords(r,ties):'',behind:on?behindWords(r):'',rank:r.rank,back:r.back}
  })
  return{n,cw,plus,ranked,cols,dots,lanes,pitch,each,radius:pitch>5?pitch/2-1:pitch/2-.5,width,height,size:field.length}
}
// The picture's text equivalent: the same piles, counted.
export function crowdText(layout){
  if(!layout.size)return'No entry has picks.'
  if(!layout.ranked)return'All '+many(layout.size,'entry','entries')+' stand level at the start.'
  const said=c=>c.count+(c.count===1?' is ':' are ')+(c.back?c.back+(c.open?' or more':'')+' behind':'level on wins with first place')
  return'Of '+many(layout.size,'entry','entries')+', by wins behind: '+layout.cols.filter(c=>c.count).reverse().map(said).join(', ')+'.'
}
export function columnSentence(col){
  const who=col.mine.length?' '+listed(col.mine)+(col.mine.length===1?' is':' are')+' among them.':''
  const where=col.back?many(col.back,'win')+(col.open?' or more':'')+' behind first':'level on wins with first place'
  return(!col.count?'Nobody is ':col.count===1?'1 entry is ':many(col.count,'entry','entries')+' are ')+where+'.'+who
}

// ---- The games still open. games: what weekly-field.js hands over beside the model (teams, score, state, kickoff). whatIf(i,side):
// the model again with that one game ended that way and every other game as it stands, or null while paths to first are withheld.
// Before the first score there is nothing to project, so the cards are the games the tracked entries disagree on, with their kickoff.
const whenWords=(iso,timeZone)=>{
  const ms=typeof iso==='string'?Date.parse(iso):NaN
  return Number.isFinite(ms)?new Intl.DateTimeFormat('en-US',{weekday:'short',hour:'numeric',minute:'2-digit',...(timeZone?{timeZone}:{})}).format(ms):''
}
export function raceGames(model,games,{whatIf=null,all=false,limit=4,timeZone}={}){
  const none={title:'',note:'',cards:[],more:0,kick:''}
  if(!Array.isArray(games))return none
  const mine=model.rows.filter(r=>r.mine&&r.picks&&!r.none).sort(byId),your=mine.length===4?'your four':'your entries'
  const open=games.map((g,i)=>({g,i})).filter(({g})=>!g.final&&!g.void)
  if(!open.length)return{...none,title:'Nothing left to play',note:model.state==='final'||model.state==='recorded'?'Every game is final.':'Every game is over.'}
  const split=({i})=>new Set(mine.map(r=>r.picks[i]||'')).size>1
  const kind=g=>g.hold?2:g.live?0:1,pre=!model.started&&!open.some(({g})=>g.live)
  const order=pre?open.filter(split):[...open].sort((a,b)=>kind(a.g)-kind(b.g)||Number(split(b))-Number(split(a))||a.i-b.i)
  const shown=all?order:order.slice(0,limit),project=model.started&&whatIf
  let projected=false
  const cards=shown.map(({g,i})=>{
    const [away,home]=g.teams,team={away,home},on=side=>mine.filter(r=>r.picks[i]===side).map(r=>r.name)
    const card={index:i,away,home,status:g.hold?'hold':g.live?'live':'soon',score:g.live&&!g.hold?[g.away,g.home]:null,
      when:g.hold?'On hold':g.live?g.clock||'In progress':whenWords(g.kickoff,timeZone)||'Not started',tiebreak:!!g.tiebreak,
      sides:{away:on('away'),home:on('home')},unpicked:mine.filter(r=>!r.picks[i]).map(r=>r.name),lines:[]}
    const A=project?whatIf(i,'away'):null,H=project&&A?whatIf(i,'home'):null
    if(A&&H){
      projected=true
      // Where an entry would stand, in the words of the lanes. The tiebreak game's own result is asked without its total, which
      // nobody knows yet, so there a shared first place is all that can be said.
      const said=(after,id)=>{const r=after.rows.find(x=>x.id===id);return!r||r.rank==null?'unranked':r.rank===1?(after.leaders.length>1?'tied for 1st':'1st'):r.back?r.back+' behind':'level on wins'}
      const groups=new Map()
      for(const r of mine){
        const pick=r.picks[i]||'',key=[pick,said(A,r.id),said(H,r.id)].join('|')
        groups.set(key,[...(groups.get(key)||[]),r.name])
      }
      // One row for each group of entries the game treats alike: what each result leaves them, said once as a sentence and
      // set out under the two teams.
      for(const [key,names] of groups){
        const [pick,a,h]=key.split('|'),who=listed(names)
        card.lines.push({who,pick,away:a,home:h,text:a===h?who+': '+a+' either way.':pick==='home'?who+': '+h+' if '+home+' wins, '+a+' if '+away+' wins.':who+': '+a+' if '+away+' wins, '+h+' if '+home+' wins.'})
      }
    }
    return card
  })
  const first=pre?open.map(({g})=>g.kickoff).filter(k=>Number.isFinite(Date.parse(k))).sort((a,b)=>Date.parse(a)-Date.parse(b))[0]:null,agreed=open.length-order.length
  const note=pre?(mine.length<2?'':!order.length?'The picks agree on every game.':agreed?'The picks agree on the other '+many(agreed,'game')+'.':'')
    :projected?'Each line takes one game going one way, with every other game as it stands now.'
    :model.started?(model.state==='delayed'?'What each result would do is not said while scores are delayed.':model.hold?'What each result would do is not said while this is on hold.':''):''
  return{title:pre?(mine.length>1?'Where '+your+' disagree':'Games to come'):'What can still change it',note,cards,more:order.length-shown.length,kick:first?whenWords(first,timeZone):''}
}

// What a refresh can change, as one string: when it is the same as last time nothing is laid out, written, projected or painted.
export const racePrint=m=>[m.key,m.state,m.hold,m.total,m.size,m.rows.map(r=>[r.id,r.rank,r.w,r.l,r.back,r.diff,r.outlook].join(':')).join(',')].join('|')

// The dots' inks, in the order they are painted: the field, then the tracked entries, a followed one, and first place on top.
// Each is a token of the page, how much larger than a field dot it is drawn, and how solid. The field is drawn lighter than
// the rest and still stands out from every surface by 3:1 (app-shell.test.mjs holds it to that in both themes).
export const CROWD=[['field','--pc-ink-3',0,.8],['mine','--pc-ink',.75,1],['star','--ff-focus',.75,1],['lead','--ff-gold',1,1]]

// ---- The page part. doc is the page's document, or a stand-in with the handful of methods used here.
const GLIDE=600,EDGE=[38,32],share=part=>Math.round(part*1e4)/100+'%'
// compact: the small form on Home. It explains nothing itself: action is the one control that opens the full race, and a press
// anywhere on the picture is a press on it.
export function raceTrack(doc,{compact=false,focus=()=>{},action=null}={}){
  const view=doc.defaultView||{}
  const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n}
  const set=(n,s)=>{if(n.textContent!==s)n.textContent=s}
  const root=el('section',null,'rt'+(compact?' rt-mini':'')),head=el('div',null,'rt-head')
  const title=el(compact?'h3':'h2','The race'),mark=el('span',null,'rt-state'),size=el('span',null,'rt-size')
  const plot=el('div',null,'rt-plot'),first=el('p',null,'rt-first'),finish=el('div',null,'rt-finish'),lanes=el('div',null,'rt-lanes')
  const crowd=el('div',null,'rt-crowd'),canvas=el('canvas'),columns=el('div',null,'rt-cols'),axis=el('p',null,'rt-axis')
  const say=el('p',null,'rt-say'),note=el('p',null,'rt-note'),alt=el('p',null,'pc-sr'),moved=el('p',null,'pc-sr')
  canvas.setAttribute('aria-hidden','true');finish.setAttribute('aria-hidden','true');axis.setAttribute('aria-hidden','true')
  // Said once when a tracked entry's distance from first changes, and never for a refresh that changed nothing.
  moved.setAttribute('aria-live','polite')
  root.setAttribute('aria-label','The race for first place');head.append(title,mark,action||size);crowd.append(canvas,columns);first.append(el('span'),el('b','1st'))
  plot.append(first,finish,lanes,crowd,axis);root.append(head,plot,say,note,alt,moved)
  if(action)root.onclick=event=>{if(event?.target!==action)action.click?.()}
  const ctx=canvas.getContext?.('2d')||null,runners=new Map(),buttons=[]
  let model=null,layout=null,at=null,was=null,frame=0,sig='',shown=null,chosen=null,stars=null,places=null,kick=''
  // A lane's name for a screen reader, written only when it changes.
  const name=(run,label)=>{if(run.named!==label){run.named=label;run.row.setAttribute('aria-label',label)}}
  const still=()=>!!view.matchMedia?.('(prefers-reduced-motion: reduce)').matches||doc.hidden===true
  const ink=name=>view.getComputedStyle?.(root).getPropertyValue(name).trim()||'#888'
  // Out of sight on another tab of the app (its box is 0 wide): nothing is painted there, and nothing moves, until it is shown.
  // stale: a picture was due while it was away, so it is owed one when its tab is shown, even at the size it was laid out for.
  const away=()=>canvas.clientWidth===0
  let stale=false
  function paint(t){
    if(!ctx||!layout)return
    if(away()){stale=true;return}
    stale=false
    const ratio=Math.min(3,view.devicePixelRatio||1),w=Math.round(layout.width*ratio),h=Math.round(layout.height*ratio)
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,layout.width,layout.height)
    const ease=t<.5?2*t*t:1-(2-2*t)**2/2,r=layout.radius
    // One path a colour.
    for(const [kind,colour,grow,alpha] of CROWD){
      ctx.beginPath();ctx.fillStyle=ink(colour);ctx.globalAlpha=alpha
      for(const d of layout.dots)if(d.kind===kind){
        const from=t<1&&was?.get(d.id),x=from?from.x+(d.x-from.x)*ease:d.x,y=from?from.y+(d.y-from.y)*ease:d.y
        ctx.moveTo(x+r+grow,y);ctx.arc(x,y,r+grow,0,7)
      }
      ctx.fill()
    }
    ctx.globalAlpha=1
  }
  function glide(){
    view.cancelAnimationFrame?.(frame);frame=0
    // Dots move only when there is somewhere they came from, someone to see it and no wish for stillness.
    if(!ctx||!was||still()||away()||layout.each>1||!view.requestAnimationFrame)return paint(1)
    const start=view.performance?.now()??Date.now()
    // A frame's own time can be a moment before the start that was read here: never before 0, never past 1.
    const step=now=>{const t=Math.max(0,Math.min(1,(now-start)/GLIDE));paint(t);frame=t<1?view.requestAnimationFrame(step):0}
    frame=view.requestAnimationFrame(step)
  }
  function measure(){
    const width=Math.floor(canvas.clientWidth||0),height=Math.floor(canvas.clientHeight||0)
    return width>0&&height>0?{width,height}:null
  }
  function lay(){
    const box=measure()||at||{width:320,height:compact?40:78},next=trackLayout(model,{...box,stars})
    // Where each dot was, for the glide: only between two pictures of the same week, drawn one dot an entry at the same width.
    was=layout&&layout.each===1&&next.each===1&&layout.width===next.width?new Map(layout.dots.map(d=>[d.id,d])):null
    layout=next;at=box
    // Columns: the finish band, the buttons that say who is in each pile, and the lanes' runners.
    finish.style.left=share((layout.n-1)/layout.n);finish.style.width=share(1/layout.n);plot.style.setProperty?.('--rt-n',layout.n)
    if(!compact){
      layout.cols.forEach((col,i)=>{
        let b=buttons[i]
        if(!b){b=buttons[i]=el('button',null,'rt-col');b.type='button';b.append(el('span'));b.onclick=()=>focus({col:b.back})}
        b.back=col.back;b.style.left=share(col.left);b.style.width=share(1/layout.n)
        set(b.children[0],col.label);b.setAttribute('aria-label',columnSentence(col));b.setAttribute('aria-pressed',String(chosen?.col===col.back))
        if(b.parentNode!==columns)columns.append(b)
      })
      for(const b of buttons.slice(layout.cols.length))b.remove()
    }
    const seen=new Set()
    for(const lane of layout.lanes){
      seen.add(lane.id)
      let run=runners.get(lane.id)
      if(!run){
        const row=el(compact?'div':'button',null,'rt-lane'),spot=el('span',null,'rt-spot'),tag=el('span',null,'rt-tag')
        if(!compact){row.type='button';row.onclick=()=>focus({id:lane.id})}
        const where=el('span');where.append(el('span'),el('em'));tag.append(el('b'),where);spot.append(tag);row.append(spot);lanes.append(row)
        runners.set(lane.id,run={row,spot,name:tag.children[0],place:where.children[0],move:where.children[1]})
      }
      // Centred on its column, and held on the track where the column is the first or the last and the plate is wider than it.
      run.spot.style.left='clamp('+EDGE[+compact]+'px,'+share(lane.x)+',calc(100% - '+EDGE[+compact]+'px))'
      run.row.className='rt-lane'+(lane.lead?' is-first':'')+(lane.none?' is-none':'')+(lane.flip?' is-flip':'')
      const before=places?.get(lane.id),move=before&&lane.rank!=null&&before.rank!=null?before.rank-lane.rank:0
      set(run.name,lane.name);set(run.place,lane.none?'no picks':lane.place)
      // Up or down since the last scores: an arrow beside the place, and a word in the lane's own name for whoever cannot see it.
      // Both are gone again at the next refresh that changes nothing.
      set(run.move,move>0?'▲':move<0?'▼':'')
      if(!compact){
        run.row.setAttribute('aria-pressed',String(chosen?.id===lane.id))
        run.plain=lane.name+(lane.none?', no picks':lane.place?', '+lane.place+(lane.behind&&lane.behind!=='first'?', '+lane.behind:''):', at the start')
        name(run,run.plain+(move>0?', moved up':move<0?', moved down':''))
      }
    }
    for(const [id,run] of runners)if(!seen.has(id)){run.row.remove();runners.delete(id)}
  }
  function words(){
    const state=stateWords(model),ties=tiesOf(model),top=model.leaders[0]
    root.setAttribute('data-state',model.state)
    set(mark,state.mark);set(size,many(model.size,'entry','entries'))
    set(first.children[0],!top?(model.state==='pre'?'First place: open':'Nobody leads yet'):model.leaders.length===1?top.name+' · '+record(top):model.leaders.length+' tied · '+record(top))
    first.className='rt-first'+(top?' is-led':'')
    const row=chosen?.id!=null?model.rows.find(r=>r.id===chosen.id):null,col=chosen?.col!=null?layout.cols.find(c=>c.back===chosen.col):null
    set(say,row?entrySentence(row,model,ties):col?columnSentence(col):raceSentence(model,ties,kick))
    const time=model.stamp&&Number.isFinite(Date.parse(model.stamp))?' Updated '+new Date(model.stamp).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})+'.':''
    // The tiebreak game's total is "so far" until the week is over.
    const over=model.state==='final'||model.state==='recorded'||model.state==='provisional'
    set(note,state.says+(model.total==null?'':' Tiebreak game total'+(over?': ':' so far: ')+model.total+'.')+time)
    set(axis,(layout.ranked?'Wins behind first place. ':'Nobody has moved yet. ')+(layout.each>1?'Each dot is '+layout.each+' entries.':'Each dot is one entry.'))
    set(alt,crowdText(layout)+(model.rows.some(r=>!r.picks)?' '+many(model.rows.filter(r=>!r.picks).length,'entry','entries')+' without picks '+(model.rows.filter(r=>!r.picks).length===1?'is':'are')+' not on the track.':''))
  }
  function draw(next,{chosen:pick=null,stars:starred=null,print=null,kick:first=''}={}){
    const fresh=!model||!next||model.key!==next.key
    if(fresh){places=null;layout=null;was=null;shown=null}
    model=next;chosen=pick;stars=starred;kick=first
    if(!next){view.cancelAnimationFrame?.(frame);frame=0;sig='';return}
    const now=print??racePrint(next),marks=JSON.stringify([pick,starred?[...starred]:null,first]),changed=now!==sig,again=marks!==shown
    // The plates glide (field-board.css) only for a change of the race itself: never when the picture first arrives, when
    // something is pressed, or when it is laid out again for another width.
    root.setAttribute('data-glide',changed&&!fresh&&!away()?'on':'off')
    if(changed||again||!layout){
      lay();words()
      if(changed&&places&&!compact){
        // A tracked entry whose distance from first changed, or that took or lost first place, is announced; a shuffle of places
        // among entries the same distance behind is seen, not read out.
        const told=layout.lanes.filter(l=>{const p=places.get(l.id);return p&&l.rank!=null&&p.rank!=null&&(p.back!==l.back||p.lead!==l.lead)}).map(l=>l.name+' is now '+l.place+(l.behind&&l.behind!=='first'?', '+l.behind:''))
        if(told.length)set(moved,told.join('. ')+'.')
      }
      if(changed)glide();else paint(1)
    }else{
      // Nothing changed: the arrows of the last change go, the time is kept current, and nothing else is touched.
      for(const run of runners.values()){set(run.move,'');if(run.plain)name(run,run.plain)}
      words()
    }
    if(changed)places=new Map(layout.lanes.map(l=>[l.id,{rank:l.rank,back:l.back,lead:l.lead}]))
    sig=now;shown=marks
  }
  // The box changed size, or came into sight on another tab of the app: the same picture, laid out for it, with no motion.
  const resize=()=>{if(!model)return;const box=measure();if(box&&(stale||!at||box.width!==at.width||box.height!==at.height)){root.setAttribute('data-glide','off');lay();words();view.cancelAnimationFrame?.(frame);frame=0;paint(1)}}
  if(view.ResizeObserver)new view.ResizeObserver(resize).observe(canvas)
  else doc.addEventListener?.('poolcenter:viewchange',()=>view.requestAnimationFrame?.(resize))
  // A change of theme repaints the dots in the new inks; a page that goes out of sight stops moving at once.
  const repaint=()=>{if(model&&layout&&!frame)paint(1)}
  if(view.MutationObserver&&doc.documentElement)new view.MutationObserver(repaint).observe(doc.documentElement,{attributes:true,attributeFilter:['data-theme']})
  view.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change',repaint)
  doc.addEventListener?.('visibilitychange',()=>{if(doc.hidden&&frame){view.cancelAnimationFrame?.(frame);frame=0;paint(1)}})
  return{root,draw,get layout(){return layout}}
}
