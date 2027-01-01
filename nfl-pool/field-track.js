// The words of the pool's week, and what the football field on Home shows itself round with (football-field.js draws that
// field; the race of dots and plates that stood here first has gone). Nothing here ranks, grades or decides: every place,
// record and distance is read from the model field-race.js made. Pure functions, tested without a page: how a place, a
// distance and an entry are said, what the week is in a word and a sentence, the games still open and who has whom in them,
// the stops of the tour with their three words each, how long its parts last, and whether motion is wanted on this device.

export const ordinal=n=>{const t=n%100,o=n%10;return n+(t>=11&&t<=13?'th':o===1?'st':o===2?'nd':o===3?'rd':'th')}
const many=(n,one,more=one+'s')=>n+' '+(n===1?one:more)
const listed=names=>names.length<3?names.join(' and '):names.slice(0,-1).join(', ')+' and '+names.at(-1)
const byId=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0
const record=r=>r.w+'–'+r.l
// A record is never broken over two lines: where a sentence may wrap, a word joiner (U+2060, which is not seen and takes no
// room) follows its dash. The text is the same to read, to hear and to copy.
export const unbroken=text=>String(text).replace(/(\d–)(?=\d)/g,'$1\u2060')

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
// in words, here, and never by colour. hold: field-race.js's own reason, said plainly. The marker is one or two words in every
// state of the week, so it fits beside the title and beside the leader on the narrowest phone: while something is on hold it
// says so, and why is a sentence (hold).
const HOLDS={'game on hold':'A game is on hold and counts for nobody.','rulings unavailable':'The pool’s rulings cannot be read right now.','ruling under review':'A ruling is under review.'}
const STATES={
  pre:['Not started','No game has started.'],
  waiting:['Waiting','Nothing is counted yet.'],
  live:['Live','Live projection: a game in progress counts as it stands now. Not official until every game is final.'],
  between:['So far','No game is being played right now, so this is the week so far. Not official until every game is final.'],
  delayed:['Delayed','Scores are delayed. This is the last known picture, not the current one.'],
  unchecked:['Not checked','This week’s sheet or its rulings could not be checked just now, so what can still happen is not said. The scores are current.'],
  provisional:['Provisional','Every game is over, but the result is not final yet.'],
  recorded:['Final','Official: these are the recorded results.'],
  final:['Final','Official: every game is final.']}
// What a week in which nothing counts yet is waiting for: the pool's rulings or the scores, where one of them cannot be read, and
// otherwise nothing that can be named in a word (the one game begun is on hold, which the hold says).
const unread=m=>m.state==='waiting'&&m.known===false,waitsFor=m=>m.state!=='waiting'?'':m.hold==='rulings unavailable'?'rulings':unread(m)?'scores':''
export function stateWords(model){
  const kind=model.unchecked&&model.state==='delayed'?'unchecked':model.state==='live'&&model.playing===false&&!model.hold?'between':model.state,[mark,plain]=STATES[kind]||STATES.live,says=plain+(unread(model)?' The scores cannot be read right now.':''),hold=model.hold?HOLDS[model.hold]||'Paths to first are on hold: '+model.hold+'.':''
  return{kind,mark:model.hold&&model.state==='live'?'On hold':mark,says:[says,hold].filter(Boolean).join(' '),hold}
}
// The line that stays in sight on every Pick'em page: who is first, or that nobody is yet.
export function leadLine(model){
  const top=model.leaders[0],n=model.leaders.length
  if(!top)return model.state==='pre'?'No scores yet':model.state==='waiting'?(waitsFor(model)?'Waiting for the '+waitsFor(model):'Nothing counts yet'):model.started?'No entry with picks leads':'Under way and level: nobody leads yet'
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
  return model.state==='delayed'?(model.unchecked?'Whether first is still possible is not said until this week’s sheet is checked.':'Whether first is still possible is not said while scores are delayed.'):model.hold?'Whether first is still possible is not said while this is on hold.':OUTLOOK[r.outlook][1]
}
export function entrySentence(r,model,ties=tiesOf(model)){
  if(!r.picks)return r.name+' has no picks this week and is not ranked.'
  const parts=[]
  if(r.rank==null)parts.push(r.name+(r.none?' has no picks this week.':model.state==='waiting'?' has no place yet: no game has counted.':' is level with everyone: no game has counted yet.'))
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
  if(model.state==='waiting')return waitsFor(model)?'Nobody has a place until the '+(waitsFor(model)==='scores'?'scores':'pool’s rulings')+' can be read.':'Nothing has counted yet, so nobody has a place.'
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

// ---- The games still open. games: what weekly-field.js hands over beside the model (teams, score, state, kickoff). whatIf(i,side):
// the model again with that one game ended that way and every other game as it stands, or null while paths to first are withheld.
// Before the first score there is nothing to project, so the cards are the games the tracked entries disagree on, with their kickoff.
const whenWords=(iso,timeZone)=>{
  const ms=typeof iso==='string'?Date.parse(iso):NaN
  return Number.isFinite(ms)?new Intl.DateTimeFormat('en-US',{weekday:'short',hour:'numeric',minute:'2-digit',...(timeZone?{timeZone}:{})}).format(ms):''
}
// Where an entry would stand after one result, in the words of the lanes. The tiebreak game's own result is asked without its
// total, which nobody knows yet, so there a shared first place is all that can be said.
const stands=(after,id)=>{const r=after.rows.find(x=>x.id===id);return!r||r.rank==null?'unranked':r.rank===1?(after.leaders.length>1?'tied for 1st':'1st'):r.back?r.back+' behind':'level on wins'}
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
      when:g.hold?'On hold':g.live?g.clock||'In progress':whenWords(g.kickoff,timeZone)||(model.state==='waiting'?'Waiting':'Not started'),tiebreak:!!g.tiebreak,
      sides:{away:on('away'),home:on('home')},unpicked:mine.filter(r=>!r.picks[i]).map(r=>r.name),lines:[]}
    const A=project?whatIf(i,'away'):null,H=project&&A?whatIf(i,'home'):null
    if(A&&H){
      projected=true
      // One row for each tracked entry, always the same rows in the order of the lanes: what each result leaves it, said once
      // as a sentence and set out under the two teams. Entries the game treats alike are not put together, because a score
      // that parted them would add a row and one that joined them would take one away, and the page under the card would
      // step with it. So a card is as tall at every score of its game.
      for(const r of mine){
        const pick=r.picks[i]||'',a=stands(A,r.id),h=stands(H,r.id),who=r.name
        card.lines.push({who,pick,away:a,home:h,text:a===h?who+': '+a+' either way.':pick==='home'?who+': '+h+' if '+home+' wins, '+a+' if '+away+' wins.':who+': '+a+' if '+away+' wins, '+h+' if '+home+' wins.'})
      }
    }
    return card
  })
  const first=pre?open.map(({g})=>g.kickoff).filter(k=>Number.isFinite(Date.parse(k))).sort((a,b)=>Date.parse(a)-Date.parse(b))[0]:null,agreed=open.length-order.length
  const note=pre?(mine.length<2?'':!order.length?'The picks agree on every game.':agreed?'The picks agree on the other '+many(agreed,'game')+'.':'')
    :projected?'Each line takes one game going one way, with every other game as it stands now.'
    :model.started?(model.state==='delayed'?(model.unchecked?'What each result would do is not said until this week’s sheet is checked.':'What each result would do is not said while scores are delayed.'):model.hold?'What each result would do is not said while this is on hold.':''):''
  return{title:pre?(mine.length>1?'Where '+your+' disagree':'Games to come'):'What can still change it',note,cards,more:order.length-shown.length,kick:first?whenWords(first,timeZone):''}
}

// What a refresh can change, as one string: when it is the same as last time nothing is laid out, written, projected or painted.
export const racePrint=m=>[m.key,m.state,m.playing,m.hold,m.total,m.size,m.rows.map(r=>[r.id,r.rank,r.w,r.l,r.back,r.diff,r.outlook].join(':')).join(',')].join('|')

// How often the scores are looked for while the app is open, in milliseconds, and how long two pictures count as one check apart.
export const CHECK=10000,NEAR=3*CHECK

// ---- The tour. Left to itself the field shows itself round, for somebody who only glances at it: the camera picks one thing,
// goes close to it, a few large words say the basics about it, and it comes back to the whole field before it picks the next.
// A stop is one name, one large fact and one short line. Every word and number is read from the model on the page and the
// games handed over beside it, in the words of that state of the week and of no other: nothing is estimated or kept from an
// older picture, and a game's clock is the last one the feed reported. kind is what a stop is about: 'first' (first place),
// 'entry' (one of the four), 'reach' (how many can still finish first), 'field' (everybody, at the start), 'lanes' (a game, said
// by the team each of the four has in it) and 'card' (the week itself). The field picks the stops it shows (answer.js).
// TOUR: how long each part of a stop lasts, in milliseconds. One stop is five seconds, so four of them pass between two score
// checks; home and rest are for when somebody takes over.
export const TOUR={pick:900,go:1000,hold:2400,back:700,home:400,rest:15000}
export function tourStops(model,games,{whatIf=null,timeZone}={}){
  // While nothing can be counted there is nothing to show round, and nothing is said that is not known.
  if(!model||model.state==='waiting')return[]
  const stops=[],ties=tiesOf(model),mine=model.rows.filter(r=>r.mine).sort(byId),your=mine.length===4?'your four':'your entries',list=Array.isArray(games)?games:[]
  const state=model.state,over=state==='final'||state==='recorded',old=state==='delayed',wait=state==='provisional',clear=state==='live'&&!model.hold
  const add=(key,kind,name,fact,line,more)=>stops.push({key,kind,name,fact,line,gold:false,...more})
  const are=names=>listed(names)+(names.length===1?' is':' are')
  // Only a game being played is asked "and if it ended that way?": the tour says nothing of the rest.
  const ask=model.started&&whatIf?(i,side)=>list[i]?.live&&!list[i].hold?whatIf(i,side):null:null
  const said=raceGames(model,games,{all:true,timeZone,whatIf:ask})
  // A game, by entry: the team each tracked entry has and, while it is being played, where a win of that team would leave it.
  const game=(c,has)=>{
    const sides=[[c.sides.away,c.away],[c.sides.home,c.home]].filter(([names])=>names.length)
    const tags=mine.map(r=>{
      const side=r.picks?.[c.index],team=side==='away'?c.away:side==='home'?c.home:'',after=team&&c.status==='live'&&ask?ask(c.index,side):null
      return[r.id,!team?'no pick':after?team+' win:\n'+stands(after,r.id):has[0]+' '+team]
    })
    return{tags,line:sides.map(([names,team])=>listed(names)+' '+has[+(names.length>1)]+' '+team+'.').join(' ')||'None of '+your+' has a pick in it.'}
  }
  // What kind of picture this is, where it is not simply the scores as they stand: said first, and again in each line after it.
  if(old)add('state','card','Scores delayed','Last known','This is not the current picture.')
  else if(wait)add('state','card','Every game is over','Provisional',['The result is not final yet.',HOLDS[model.hold]].filter(Boolean).join(' '))
  else if(model.hold&&state!=='pre')add('state','card','Paths to first','On hold',HOLDS[model.hold]||'On hold: '+model.hold+'.')
  const tail=over?' Official.':wait?' Not final yet.':old?' As last known.':''
  if(!model.started){
    // Before anything has counted nobody has a place: when the first game starts and who has whom in the games the tracked
    // entries disagree on, or that games are under way and level.
    const size=model.size?'All '+many(model.size,'entry','entries')+' stand level.':'No entry has picks.'
    if(state==='pre'){
      const t=g=>Date.parse(g.kickoff),soon=list.filter(g=>!g.final&&!g.void&&Number.isFinite(t(g))).sort((a,b)=>t(a)-t(b)),first=soon.filter(g=>t(g)===t(soon[0]))
      add('start','field',first.length===1?first[0].teams.join(' at '):first.length?many(first.length,'game'):'The field',said.kick||'Not started',(said.kick?'First kickoff. ':'')+size)
      for(const c of said.cards.slice(0,4)){
        // How they divide is said in words. A number beside each team would be read as a score, and there is none yet.
        const g=game(c,['has','have']),[most,least]=[c.sides.away.length,c.sides.home.length].sort((a,b)=>b-a)
        add('game:'+c.index,'lanes',c.away+' at '+c.home,least?'Split '+most+' and '+least:many(c.unpicked.length,'pick')+' missing',(c.when==='Not started'?'':c.when+'. ')+g.line,{game:c.index,tags:g.tags})
      }
      return stops
    }
    add('start','field',old?'No leader':'Under way','All level',(old?'':'Nobody leads yet. ')+size+tail)
  }else{
    // First place: who, the record, how many share it.
    const top=model.leaders[0],n=model.leaders.length,ours=mine.filter(r=>r.lead).map(r=>r.name)
    if(!top)add('first','first','First place','Open','No entry with picks leads.'+tail,{gold:true})
    else if(n===1)add('first','first',top.name,'1st · '+record(top),(over?'Finished first.':'Alone in first place.')+tail,{gold:true})
    else add('first','first','First place',n+' tied · '+record(top),(ours.length?are(ours)+' among them.':'None of '+your+'.')+tail,{gold:true})
    // Each tracked entry: its place, its record, how far behind, and whether first is still possible, which is said only of
    // current scores with nothing on hold.
    for(const r of mine){
      if(!r.picks||r.none)add('entry:'+r.id,'entry',r.name,'No picks',r.picks?'Nothing was sent in this week.':'Not ranked this week.',{id:r.id})
      else if(r.rank!=null){
        const gap=r.rank===1?'':r.back?', '+many(r.back,'win')+' behind first':', level on wins with first',can=clear?OUTLOOK[r.outlook]?.[1]:''
        add('entry:'+r.id,'entry',r.name,placeWords(r,ties),(over?'Finished ':'')+record(r)+gap+'.'+(can?' '+can:tail),{id:r.id,gold:r.lead})
      }
    }
    // How many are still in it, on the same condition.
    const alive=clear?model.rows.filter(r=>r.outlook==='Can finish first'):[],us=mine.filter(r=>r.outlook==='Can finish first').map(r=>r.name)
    if(alive.length)add('reach','reach','Still in it',alive.length+' of '+model.size,'can still finish first. '+(us.length?are(us)+' among them.':'None of '+your+'.'),{back:Math.max(...alive.map(r=>r.back||0))})
  }
  // Each game being played: its score, its clock as last reported, who needs which team. A game on hold is said to be on hold
  // and is given no score. Old scores, and a week that is over, have no game to show. In the order of the slate.
  if(state==='live')for(const c of [...said.cards].sort((a,b)=>a.index-b.index)){
    if(c.status==='live'){const g=game(c,['needs','need']);add('game:'+c.index,'lanes',c.when,c.away+' '+c.score[0]+' · '+c.home+' '+c.score[1],g.line,{game:c.index,tags:g.tags})}
    else if(c.status==='hold')add('game:'+c.index,'lanes','On hold',c.away+' at '+c.home,'It counts for nobody while it is on hold.',{game:c.index,tags:[]})
  }
  return stops
}
// ---- How long things last, and whether motion is wanted.
// STEPS: how long each part of the telling of a score is given, in milliseconds.
export const STEPS={game:1000,move:1300,pass:800,say:600}
// What everything that moves by itself shares for one visit, kept in memory and nowhere else: whether motion was paused,
// and whether the device asks for less (data saving, or a battery that is low and not charging, where the browser says so).
// changed is called when either turns. Nothing here is polled: the browser tells it.
export function raceMotion(view={},changed=()=>{}){
  const less=()=>view.navigator?.connection?.saveData===true,motion={paused:false,saving:less(),toggle(){motion.paused=!motion.paused;changed()}}
  try{
    view.navigator?.getBattery?.()?.then?.(battery=>{
      const read=()=>{const saving=less()||battery.charging===false&&battery.level<=.2;if(saving!==motion.saving){motion.saving=saving;changed()}}
      battery.addEventListener?.('levelchange',read);battery.addEventListener?.('chargingchange',read);read()
    })?.catch?.(()=>{})
  }catch{}
  return motion
}
