// Games: what is on now, large, with how the pool is split and who of your four needs which side; then the games to come
// and the games that are over, each list in its kickoff windows; the engine's Refresh and its own warnings; the rulings.
// What each part says in each state of a week is worked out by the pure functions here from the scene (scene.js). The part
// at the end writes it into the page, in place, and only while Games is on screen. Nothing here grades or ranks: a right or
// a wrong is the grade the engine gave that pick, a share is the engine's own count.
import {el,set,show,cls,attr,keyed,plates,gameBlock,fillGame,rowFact,screen,bootFailed} from './parts.js?v=1'
import {listed,shortName} from './scene.js?v=1'

const many=(n,one,more=one+'s')=>n+' '+(n===1?one:more)
const stampOf=iso=>typeof iso==='string'?Date.parse(iso):NaN

// ---- Kickoff windows. A window is a day and a part of it in Eastern time, the way the NFL's own schedule is spoken of:
// Thursday night, Sunday early (1 PM), Sunday late (4 PM), Sunday night, Monday night. A game without a verified kickoff
// has no window to stand in and comes last.
export const TIME_ZONE='America/New_York'
export function windowOf(iso,timeZone=TIME_ZONE){
  const ms=stampOf(iso)
  if(!Number.isFinite(ms))return{key:'~',label:'Time to come'}
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone,weekday:'long',year:'numeric',month:'2-digit',day:'2-digit',hour:'numeric',hourCycle:'h23'}).formatToParts(ms).map(x=>[x.type,x.value]))
  const hour=Number(p.hour)%24,slot=hour<12?'morning':hour<15?'early':hour<19?'late':'night'
  return{key:p.year+p.month+p.day+slot,label:p.weekday+' '+slot}
}
// Games in their windows, earliest first; inside one, by kickoff and then as published. when: the kickoff in words when
// every game of the window starts at the same minute (then the window's line says it once).
export function byWindow(games,timeZone=TIME_ZONE){
  const at=g=>{const ms=stampOf(g.kickoff);return Number.isFinite(ms)?ms:Infinity},groups=new Map()
  for(const g of [...games].sort((a,b)=>at(a)-at(b)||a.index-b.index)){
    const w=windowOf(g.kickoff,timeZone)
    if(!groups.has(w.key))groups.set(w.key,{key:w.key,label:w.label,games:[]})
    groups.get(w.key).games.push(g)
  }
  return[...groups.values()].map(group=>({...group,when:group.games.every(g=>g.when&&g.kickoff===group.games[0].kickoff)?group.games[0].when:''}))
}

// ---- Words for one game.
// Which side won, however the engine names it (a team code, or the side).
export const wonSide=g=>g.winner==null?null:g.winner===g.away||g.winner==='away'?'away':g.winner===g.home||g.winner==='home'?'home':null
// The side most of the pool took: "TEN 54%", "even", or '' when the pool's picks are not published.
export function mostPicked(g){
  if(!g.share)return''
  return g.share.away===g.share.home?'even':g.share.away>g.share.home?g.away+' '+g.share.away+'%':g.home+' '+g.share.home+'%'
}
// How one pick stands, from the grade the engine gave it. kind picks the mark (right: a tick, wrong: a cross, off: a dash,
// open: none); says is what a screen reader hears, so nothing is told by the mark or its colour alone.
export function markOf(pick){
  const r=pick?.result,has=!!pick?.team
  return r==='correct'?{kind:'right',says:'right'}
    :r==='incorrect'?{kind:'wrong',says:has?'wrong':'no pick, wrong'}
    :r==='tie'?{kind:'wrong',says:has?'wrong, the game was tied':'no pick'}
    :r==='void'?{kind:'off',says:'not counted'}
    :r==='hold'?{kind:'off',says:'on hold'}
    :{kind:'open',says:has?'':'no pick'}
}
// A game that is being played, for one pick: in front, behind or level as the score stands. Only said of a game that is
// really live, with current scores.
export function sideNow(team,g){
  if(!team||g.awayScore==null||g.awayScore===g.homeScore)return team?'level':''
  return(team===g.away)===(g.awayScore>g.homeScore)?'ahead':'behind'
}
// What a game is doing, as one or two whole sentences. old: the scores are not current, so nothing is called live.
export function stateWords(g,old=false){
  const scored=g.awayScore!=null,score=scored?g.awayScore+'–'+g.homeScore:'',side=wonSide(g)
  switch(g.state){
    case'live':return old?'Last known score: '+g.away+' '+g.awayScore+', '+g.home+' '+g.homeScore+'. Scores are not current, so it is not shown as live.':g.clock&&g.clock!=='Being played'?'Being played, '+g.clock+'.':'Being played.'
    case'soon':return'To come.'
    case'final':return side?'Final. '+g[side]+' won '+(side==='away'?g.awayScore+'–'+g.homeScore:g.homeScore+'–'+g.awayScore)+'.':'Final.'
    case'tie':return'Final, tied'+(score?' '+score:'')+'. A tied NFL game is a loss for both sides.'
    case'void':return'Called off. It counts for nobody.'
    case'held':return'On hold. It counts for nobody yet.'
    default:return(g.word&&g.word!=='Not checked'?g.word+'. It':'This game')+' can’t be checked right now, so it is not counted as live.'
  }
}
// The one line under a row that must say more than its marks can: a tie, a game called off, a pick that was never made.
export function rowNote(g){
  return[g.state==='tie'?'Tied: a loss for both sides.':g.state==='void'?'Called off: it counts for nobody.':'',g.none.length?'No pick: '+g.none.join(', ')+'.':''].filter(Boolean).join(' ')
}
// A finished game read out whole: the score, who won, and right or wrong for each of the four by name.
export function finalLabel(g){
  const side=wonSide(g),scored=g.awayScore!=null
  return[g.away+(scored?' '+g.awayScore:'')+', '+g.home+(scored?' '+g.homeScore:''),
    g.state==='void'?'Called off, it counts for nobody':g.state==='tie'?'Tied, a loss for both sides':side?g[side]+' won':'Final',
    g.picks.map(p=>p.name+' '+(markOf(p).says||'no result')).join(', ')].join('. ')+'.'
}
// A game to come read out whole.
export function soonLabel(g){
  const need=[[g.away,g.need.away],[g.home,g.need.home]].filter(([,names])=>names.length).map(([team,names])=>listed(names)+(names.length>1?' need ':' needs ')+team)
  return[g.away+' at '+g.home+(g.when?', '+g.when:''),mostPicked(g)?(mostPicked(g)==='even'?'The pool is split evenly':'Most of the pool has '+mostPicked(g)):'',...need,g.none.length?'No pick: '+g.none.join(', '):''].filter(Boolean).join('. ')+'.'
}
// How the pool is split, for the bar under a game being played.
export function shareWords(g){
  return g.share?{away:g.share.away+'% of the pool has '+g.away,home:g.share.home+'% has '+g.home,at:g.share.away}:null
}

// ---- A game's details, shown in place under it on Games and on Picks: when it starts, what it is doing, how the pool is
// split with the counts, each of the four's pick, whether it is the tiebreak game, and what a ruling did to it.
// extra: the engine's own answer about this game (its Picks snapshot), for the counts and the ruling's state; without it
// the split is said in percent alone. Never an organizer's words: every sentence here is this file's.
export function gameFacts(g,{extra=null,old=false,match=''}={}){
  // A game that was stopped, put on hold or called off no longer has the kickoff it was published with: none is said.
  const timed=g.state==='soon'||g.state==='live'||g.state==='final'||g.state==='tie'
  const facts=[...(timed?[{label:'Kickoff',text:g.when||'The time is not published yet.'}]:[]),{label:'Now',text:stateWords(g,old)}]
  const own=extra?.ownership,a=own?.away,h=own?.home
  facts.push({label:'The pool',text:a&&h&&Number.isInteger(a.count)&&Number.isInteger(h.count)
    ?a.count+' of '+a.total+(a.total===1?' entry':' entries')+(a.count===1?' has ':' have ')+g.away+' ('+a.pct+'%), '+h.count+(h.count===1?' has ':' have ')+g.home+' ('+h.pct+'%).'
    :g.share?g.share.away+'% have '+g.away+', '+g.share.home+'% have '+g.home+'.':'The whole pool’s picks are not published for this week.'})
  const live=g.state==='live'&&!old
  facts.push({label:'Your four',text:g.picks.map(p=>{
    const m=markOf(p),now=live&&p.team?{ahead:'ahead now',behind:'behind now',level:'level now'}[sideNow(p.team,g)]:''
    return p.name+' '+(p.team?'has '+p.team:'has no pick')+(p.team&&(m.says||now)?' ('+(m.says||now)+')':!p.team&&m.kind==='wrong'&&g.state==='final'?' (wrong)':'')
  }).join(', ')+'.'})
  if(g.tiebreak)facts.push({label:'Tiebreak',text:g.state==='void'?'This was the tiebreak game. It was called off, so there is no tiebreak this week.':'This is the tiebreak game: level on wins, the closest guess at its total goes ahead.'})
  if(g.state==='void')facts.push({label:'Ruling',text:'Called off by a ruling of the organizer.'+(extra?.underReview?' That ruling is under review.':'')})
  else if(g.state==='held')facts.push({label:'Ruling',text:'A ruling on this game can’t be used right now, so it is not counted.'})
  return facts
}
// The engine's own answer about each game (asked at once, nothing fetched), by game index.
export function engineGames(doc=document){
  const detail={contest:'pickem',snapshot:null}
  try{doc.dispatchEvent(new CustomEvent('poolcenter:picks',{detail}))}catch{return new Map()}
  const s=detail.snapshot
  return new Map(s?.ready===true&&Array.isArray(s.games)?s.games.map(g=>[g.index,g]):[])
}
export function detailBox(id){
  const box=el('div','gm-detail');box.setAttribute('id',id);box.hidden=true;box.append(el('dl','gm-facts'))
  return box
}
export function fillDetail(box,facts){
  keyed(box.firstElementChild,facts,f=>f.label,f=>{const row=el('div');row.append(el('dt',null,f.label),el('dd'));return row},(row,f)=>set(row.children[1],f.text))
}

// ---- The plan: what Games shows for a scene.
// now: the games at the top, being played first, then those that are waiting (on hold, not checked), which are shown as
// that and never as live. With old scores nothing is live. soon and final: the two lists, in windows.
export function gamesPlan(scene){
  if(!scene)return{title:'On now',live:false,old:false,says:['The games appear here once the week is on screen.'],now:[],note:'',soon:null,final:null}
  const old=!scene.current,g=scene.games,live=g.filter(x=>x.state==='live'),waiting=g.filter(x=>x.state==='held'||x.state==='stopped'),soon=g.filter(x=>x.state==='soon'),done=g.filter(x=>x.state==='final'||x.state==='tie'||x.state==='void')
  const says=[],kind=scene.status.kind,next=byWindow(soon)[0]?.games[0]
  if(live.length&&old)says.push('Scores are not current, so these are the last known and nothing is shown as live.')
  if(!live.length){
    if(kind==='waiting')says.push('Scores have not arrived yet.')
    else if(kind==='noscores')says.push('Scores could not be loaded yet, so every game is listed as to come.')
    else if(kind==='held')says.push('The pool’s rulings can’t be read right now, so no game counts for anybody yet.')
    else if(done.length===g.length)says.push(g.length===1?'The game is over.':'Every game is over.')
    // With old scores the page cannot know that nothing is on: it says what it last knew, and that it is old.
    else if(old)says.push('Scores are not current, so this is the last known. A game may have started since.'+(next?.when?' Next on the sheet: '+next.when+'.':''))
    else says.push('No game is being played right now.'+(next?.when?' Next: '+next.when+'.':''))
  }
  if(waiting.length&&kind!=='held')says.push(many(waiting.length,'game')+(waiting.length===1?' is':' are')+' waiting and '+(waiting.length===1?'counts':'count')+' for nobody yet.')
  const open=live.length+soon.length
  return{title:live.length?'On now':waiting.length?'Waiting':done.length===g.length?'Games':'On now',live:live.length>0&&!old,old,says,now:[...live,...waiting],
    note:open&&!old&&(kind==='ok'||kind==='partial')?'Scores check themselves every 10 seconds.':'',
    soon:soon.length?{fact:many(soon.length,'game'),groups:byWindow(soon)}:null,
    final:done.length?{fact:done.length+' of '+g.length+' games',groups:byWindow(done)}:null}
}
// Which windows of the finals carry the four names over the marks: the first, as drawn, and after that one only when a
// screenful of games (NAMES_EVERY rows) has passed since the names were last in sight. Quiet, and never out of reach.
export const NAMES_EVERY=8
export function bandNames(groups){
  let since=Infinity
  return groups.map(group=>{const on=since>=NAMES_EVERY;if(on)since=0;since+=group.games.length;return on})
}
// The sentence about the last games and whether the way into What if is offered (as on Home).
export function bestPlan(scene){
  if(!scene||!scene.open.length)return{text:'',link:false}
  const best=scene.best()
  if(best)return{text:best.text,link:true}
  return{text:scene.model&&scene.withheld&&scene.counts.done+scene.counts.live>0?scene.withheld:'',link:false}
}

// ---- The page part.
function boot(){
  const $=id=>document.getElementById(id)
  if(!$('gamesNow'))return
  let open=null,week=''
  const toggle=i=>{open=open===i?null:i;view.again()}
  // A game at the top: the block every screen draws a game with (parts.js), the pool's split under the score, and its details.
  const makeBig=g=>{
    const item=el('div','gm-item'),block=gameBlock(true),share=el('div','gm-share'),bar=el('i','gm-bar'),more=el('button','gm-toggle','Details'),id='gamesDetail'+g.index
    bar.append(el('b'));bar.setAttribute('aria-hidden','true');share.append(bar,el('span'),el('span'))
    block.insertBefore(share,block.querySelector('.sc-need'))
    more.type='button';more.setAttribute('aria-controls',id)
    // The whole game answers a tap; the button under it is the same switch for a keyboard and a screen reader.
    block.addEventListener('click',()=>toggle(g.index));more.addEventListener('click',()=>toggle(g.index))
    item.append(block,more,detailBox(id))
    return item
  }
  const fillBig=(item,g,old,extra)=>{
    const [block,more,detail]=item.children,share=block.querySelector('.gm-share'),words=shareWords(g)
    fillGame(block,g,{old})
    show(share,!!words)
    if(words){const fill=share.children[0].firstElementChild;if(fill.style.width!==words.at+'%')fill.style.width=words.at+'%';set(share.children[1],words.away);set(share.children[2],words.home)}
    const on=open===g.index
    attr(more,'aria-label','Details of '+g.away+' at '+g.home);attr(more,'aria-expanded',String(on));show(detail,on)
    if(on)fillDetail(detail,gameFacts(g,{extra:extra.get(g.index),old}))
  }
  // A list in windows: a line for each window, then its games as rows. One row is one button; its details open under it.
  const rowsOf=(groups,kind)=>{const names=kind==='final'?bandNames(groups):[];return groups.flatMap((group,i)=>[{key:'w'+kind+group.key,group,names:!!names[i]},...group.games.map(g=>({key:'g'+g.index,g,group}))])}
  const makeRow=kind=>r=>{
    if(!r.g){
      const band=el('h3','gm-band');band.append(el('span','gm-band-label'),el('span',kind==='final'?'gm-band-names':'gm-band-when'))
      if(kind==='final')band.children[1].setAttribute('aria-hidden','true')
      return band
    }
    const item=el('div','gm-item'),row=el('button','gm-row gm-row-'+kind),id='gamesDetail'+r.g.index
    row.type='button';row.setAttribute('aria-controls',id);row.addEventListener('click',()=>toggle(r.g.index))
    if(kind==='final'){
      // A space stands between the four parts, so each is a word of its own to whoever reads the page and not the screen
      // ("DEN 27 KC 20", as the row's name begins). In a row of boxes a space takes no room.
      const line=el('span','gm-line');line.append(el('b'),' ',el('span'),' ',el('b'),' ',el('span'));row.append(line,el('span','gm-marks'))
    }else{
      const teams=el('span','gm-teams');teams.append(el('b'),el('i',null,'at'),el('b'))
      const need=el('span','gm-need')
      for(let i=0;i<2;i++){const side=el('span');side.append(el('span'),el('span','sc-plates'));need.append(side)}
      // The row is said in whole sentences (soonLabel), which begin with the words it begins with; the rest is for the eye.
      row.append(teams,el('span','gm-row-fact'),need,el('span','pc-sr'));for(const part of [...row.children].slice(0,3))part.setAttribute('aria-hidden','true')
    }
    item.append(row,el('p','gm-row-note'),detailBox(id))
    return item
  }
  // The names over the marks, short, in the first window's line and again a screenful on (bandNames); the marks under them in the same order.
  const fillRow=(kind,extra)=>(node,r)=>{
    if(!r.g){
      set(node.children[0],r.group.label)
      if(kind==='final')keyed(node.children[1],r.names?r.group.games[0].picks:[],p=>p.name,()=>el('span'),(span,p)=>set(span,shortName(p.name)))
      else set(node.children[1],r.group.when)
      return
    }
    const g=r.g,[row,note,detail]=node.children,on=open===g.index
    if(kind==='final'){
      const [away,as,home,hs]=row.children[0].children,side=wonSide(g)
      set(away,g.away);set(home,g.home);set(as,g.awayScore??'');set(hs,g.homeScore??'')
      attr(row,'data-won',side||'none');attr(row,'aria-label',finalLabel(g))
      keyed(row.children[1],g.picks,p=>p.name,()=>el('i','gm-mark'),(mark,p)=>attr(mark,'data-mark',markOf(p).kind))
    }else{
      const [teams,fact,need,said]=row.children
      set(teams.children[0],g.away);set(teams.children[2],g.home)
      set(fact,[r.group.when?'':g.when,mostPicked(g)].filter(Boolean).join(' · '))
      ;[[g.away,g.need.away],[g.home,g.need.home]].forEach(([team,who],i)=>{const side=need.children[i];set(side.children[0],who.length?team:'');plates(side.children[1],who);show(side,who.length>0)})
      set(said,soonLabel(g))
    }
    attr(row,'aria-expanded',String(on))
    set(note,rowNote(g));show(note,!!note.textContent)
    show(detail,on)
    if(on)fillDetail(detail,gameFacts(g,{extra:extra.get(g.index)}))
  }
  const view=screen('games',scene=>{
    if((scene?.key??'')!==week){week=scene?.key??'';open=null}
    const plan=gamesPlan(scene),extra=open==null?new Map():engineGames()
    // A week that could not be loaded will not come on screen: the sentence says so, as on Standings.
    if(!scene&&bootFailed())plan.says=['The games appear here once the week can be loaded.']
    set($('gamesTitle'),plan.title);show($('gamesLive'),plan.live)
    keyed($('gamesSays'),plan.says,(s,i)=>i,()=>el('p'),(p,s)=>set(p,s))
    keyed($('gamesNow'),plan.now,g=>g.index,makeBig,(item,g)=>fillBig(item,g,plan.old,extra))
    const best=bestPlan(scene)
    set($('gamesBestText'),best.text);show($('gamesBest'),!!best.text);show($('gamesBestLink'),best.link);cls($('gamesBest'),'is-quiet',!best.link)
    set($('gamesNote'),plan.note);show($('gamesNote'),!!plan.note)
    show($('gamesSoon'),!!plan.soon);set($('gamesSoonFact'),plan.soon?.fact||'')
    keyed($('gamesSoonList'),plan.soon?rowsOf(plan.soon.groups,'soon'):[],r=>r.key,makeRow('soon'),fillRow('soon',extra))
    show($('gamesFinal'),!!plan.final);set($('gamesFinalFact'),plan.final?.fact||'')
    keyed($('gamesFinalList'),plan.final?rowsOf(plan.final.groups,'final'):[],r=>r.key,makeRow('final'),fillRow('final',extra))
    rowFact(document.querySelector('[data-row="games-rulings"]'),{right:scene?.rulings.text||''})
  })
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot()
