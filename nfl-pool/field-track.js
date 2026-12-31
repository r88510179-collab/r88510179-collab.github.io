// The race, drawn: one picture of the whole field that is read without reading. First place is the finish line on the right and
// every step to the left is one more win behind it. Every entry is a dot, so the crowd is seen; the tracked entries run in lanes
// of their own, by name; first place wears the gold. Under it, in plain words, what was pressed, and the games still open.
// Nothing here ranks, grades or decides: every place, record and distance is read from the model field-race.js made, and "what
// if this game ended that way" is that same function asked again by weekly-field.js. The words and the geometry are pure functions,
// tested without a page; the part at the end puts them on one.
// It moves, and only as the model does. When a score check changes a game the change is told once, in order: the game, who moves,
// first place if it passed to someone else, the sentence. While a game is being played the lanes run under the plates and a
// line fills until the next check; plates and dots keep their places, so nothing moving ever says more than the scores do.
// And left to itself it shows itself round: a camera goes from one thing to the next, close enough to read from across a table,
// says the basics of each in a few large words and comes back to the whole race between them (the tour, below).
//
// Drawn with: plain elements for everything that is read or pressed (the lanes, the columns, the words), so a screen reader, a
// keyboard and a text size setting all work, and one canvas for the dots, because six hundred of them moving at once is one
// bitmap to a canvas and six hundred elements to anything else. The canvas is decoration over a text equivalent.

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
// says so, and why is a sentence (hold) that stands under the picture and, on Home, on the line under the dots.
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

// ---- The geometry. width and height are the dots' box in CSS pixels. Columns run left to right from the farthest behind to the
// finish; one is never narrower than a finger (44px), so on a phone the far end is one column for "that many or more".
export const MIN_COL=44
const PITCHES=[8,7,6,5,4,3]
// across: draw it on that many columns whatever the field needs. The sequence asks this of the last picture when the new one has
// another number of columns, so the old places are held on the new scale and nothing is seen to move before it does.
export function trackLayout(model,{width=320,height=78,stars=null,across=0}={}){
  const field=model.rows.filter(r=>r.picks),mine=model.rows.filter(r=>r.mine).sort(byId),ties=tiesOf(model)
  const ranked=model.started&&field.some(r=>r.rank!=null),far=ranked?field.reduce((n,r)=>Math.max(n,r.back??0),0):0
  const fit=Math.max(3,Math.floor(width/MIN_COL)),n=across||(ranked?Math.min(fit,Math.max(3,far+1)):fit),cw=width/n,plus=ranked&&far+1>n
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

// ---- What one score check changed, for the sequence the race tells it in: the game, who moves, first place, the sentence.
// was and now are two pictures of the same week, each the model and the games handed over beside it. Nothing is guessed. A play
// is told only between two current pictures one check apart (NEAR: as long as weekly-field.js calls a score current), and only
// when every game that changed did what a game being played can do: start, score, end. Anything else is the new picture and no
// story: a first arrival, another week, old scores, a ruling, a long gap, a score that went down. That last one is a correction
// and is said as one. Who scored is said only where the numbers show it: that side's number rose. The order in which several
// games changed inside one check is not known, so they are one story and the places between them are never shown.
export const CHECK=10000,NEAR=3*CHECK
const whole=n=>Number.isSafeInteger(n)&&n>=0
const shape=g=>[+!!g.live,+!!g.final,+!!g.void,+!!g.hold,g.home??'',g.away??''].join(':')
const leading=m=>m.leaders.map(r=>r.id).sort().join()
function gameTold(o,g){
  const [away,home]=g.teams||[],to=[g.away,g.home],from=[o.away,o.home],on=x=>!!x.live&&!x.final,t={away,home,to,from:null,up:[0,0],clock:g.clock||''}
  if(String(o.teams)!==String(g.teams)||!!o.void!==!!g.void||!!o.hold!==!!g.hold||g.void||g.hold||!to.every(whole))return{...t,what:'other'}
  if(on(o)&&from.every(whole)&&(on(g)||g.final)){
    const up=to.map((n,i)=>n-from[i])
    return{...t,from,up,what:up.some(n=>n<0)?'fix':g.final?'final':'score'}
  }
  if(!o.live&&!o.final&&on(g))return{...t,what:'start'}
  return o.final&&g.final&&from.every(whole)?{...t,from,what:'fix'}:{...t,what:'other'}
}
const scorers=t=>[t.away,t.home].filter((_,i)=>t.up[i]>0)
const scored=t=>{const who=scorers(t);return who.length>1?'Both scored':who.length?who[0]+' scored':''}
const scoreLine=t=>t.away+' '+t.to[0]+', '+t.home+' '+t.to[1]
// One game, as a sentence: what is read out, and what stands in place of the sequence where nothing may move.
function gameSaid(t){
  const who=scored(t)
  if(t.what==='start')return'Under way: '+scoreLine(t)+'.'
  if(t.what==='fix')return'Score corrected: '+scoreLine(t)+'.'
  if(t.what==='final')return(who?who+', and it is final: ':'Final: ')+scoreLine(t)+'.'
  return who+': '+scoreLine(t)+'.'
}
// kind: 'same' (a check that changed nothing), 'play' (told as a sequence) or 'plain' (the new picture, with no story).
// games: the games to show, each with its teams, its score before (where it is known) and now, and what it did. passed: first
// place is held by other entries than before.
export function raceStory(was,now){
  const a=was?.model,b=now?.model
  if(!a||!b||a.key!==b.key)return null
  const same=(was.print??racePrint(a))===(now.print??racePrint(b)),both=Array.isArray(was.games)&&Array.isArray(now.games)&&was.games.length===now.games.length
  const told=both?now.games.map((g,i)=>shape(g)===shape(was.games[i])?null:gameTold(was.games[i],g)).filter(Boolean):[]
  if(same&&!told.length)return{kind:'same',games:[],said:'',passed:false}
  const gap=Date.parse(b.stamp)-Date.parse(a.stamp)
  const play=told.length>0&&told.every(t=>t.what==='score'||t.what==='final'||t.what==='start')&&(a.state==='pre'||a.state==='live')&&(b.state==='live'||b.state==='final')
    &&a.hold===b.hold&&a.rows.length===b.rows.length&&gap>0&&gap<=NEAR
  const games=play?told:told.filter(t=>t.what==='fix')
  return{kind:play?'play':'plain',games,said:games.map(gameSaid).join(' '),passed:leading(a)!==leading(b)}
}
// The same games for the eye, as the score line sets them out: each line a row of [tag, text, class]. One game is its score
// with the number that rose shown from old to new, over a few words; two are two such lines; more are counted, then listed.
export function storyLines(story){
  const side=(t,i)=>{const up=t.up[i]>0;return[['b',i?t.home:t.away,up?'is-up':''],...(up?[['s',String(t.from[i])],['em',String(t.to[i])]]:[['span',String(t.to[i])]])]}
  const game=t=>({cls:'rt-line',parts:[...side(t,0),['i','·'],...side(t,1)]}),pair=t=>t.away+'–'+t.home
  const words=t=>t.what==='start'?'Under way':t.what==='fix'?'Score corrected'+(t.from?', was '+t.from.join('–'):''):[scored(t),t.what==='final'?'Final':t.clock].filter(Boolean).join(' · ')
  const short=t=>t.what==='start'?pair(t)+' under way':t.what==='fix'?pair(t)+' corrected':(scorers(t).map(team=>team+' +'+t.up[team===t.home?1:0]).join(', ')||pair(t))+(t.what==='final'?' final':'')
  const g=story?.games||[]
  if(!g.length)return[]
  if(g.length===1)return[game(g[0]),{cls:'rt-cap',parts:[['span',words(g[0])]]}]
  if(g.length===2)return g.map(game)
  return[{cls:'rt-line',parts:[['span',g.length+' games changed']]},{cls:'rt-cap',parts:[['span',g.map(short).join(' · ')]]}]
}

// ---- The tour. Left to itself the race shows itself round, for somebody who only glances at it: the camera picks one thing,
// goes close to it, a few large words say the basics about it, and it comes back to the whole race before it picks the next.
// A stop is one name, one large fact and one short line. Every word and number is read from the model on the page and the
// games handed over beside it, in the words of that state of the week and of no other: nothing is estimated or kept from an
// older picture, and a game's clock is the last one the feed reported. kind is what the camera looks at: 'first' (the finish),
// 'entry' (a plate), 'reach' (the front of the crowd), 'field' (the crowd at the start), 'lanes' (every plate: a game has no
// place on the track, so it is shown on the entries it matters to, each marked with the team it has) and 'card' (no place at
// all: words over the whole race). TOUR: how long each part of a stop lasts, in milliseconds. One stop is five seconds, so four
// of them pass between two score checks; home and rest are for when somebody takes over (below).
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
  // A game, on the plates: the team each tracked entry has and, while it is being played, where a win of that team would leave it.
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
// How wide a plate is, from the letters of its name. LETTERS: how far each letter of the display face (League Gothic, read from
// assets/fonts/league-gothic.woff2) carries the line, in thousandths of its size; a sign that is not listed counts as the widest
// letter, W. PLATE: the size the sheet sets a plate in on the full race and on Home, the padding on its two sides together,
// and the most it may be wide (field-board.css holds the same three, and app-shell.test.mjs holds them to each other). The
// letters stand .01 of their size apart, and two pixels are left for a screen that rounds each letter. The most is no less
// than eight of the widest letter, so every name of up to eight letters is shown whole, and an ordinary one of up to eleven
// ("Bartholomew" needs 100 and 85, and 2 to spare); a longer one ends in an ellipsis. Everything that places a plate asks
// here: the page, which holds a plate on the track by half of its own width and no more, so a short name in the first or the
// last column stays on its column; and the camera of the tour.
const LETTERS=new Map([..."A389B364C358D372E327F301G363H380I188J212K375L295M484N395O358P352Q358R357S338T332U368V362W512X374Y358Z3160354124023633352435153426342730783409342 154.157-217'151&423,151".matchAll(/(.)(\d{3})/gs)].map(m=>[m[1],+m[2]]))
export const PLATE=[{size:20,pad:14,most:102},{size:17,pad:12,most:87}]
export function plateWidth(name,compact=false){
  const p=PLATE[+compact];let em=0
  for(const c of String(name).toUpperCase())em+=(LETTERS.get(c)??512)+10
  return Math.min(p.most,Math.ceil(p.pad+em*p.size/1000)+2)
}
// Where the camera stands for a stop. FRAME: the heights the sheet gives the parts of the picture (field-board.css; the full
// race, then the small one on Home): the line over the finish, a lane, a plate in it, the dots, their box, the line under it, and
// the room the words of a stop take at the foot of the picture (cap, at least). low: the room they take at a stop where the
// camera stays on the whole race. In the full race that is the box of the dots, so every lane is in sight over them; the small
// one has no such room, and there the words stand over all of it (0).
export const FRAME=[{first:26,lane:44,plate:27,dots:78,crowd:101,axis:18,cap:160,low:119},{first:26,lane:34,plate:24,dots:40,crowd:63,axis:18,cap:100,low:0}]
const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n)),tenth=n=>Math.round(n*10)/10
// A picture with too few lanes has no room over the words for a plate to be seen in, and is not toured.
export const tourFits=(layout,compact=false)=>{const f=FRAME[+compact];return f.first+layout.lanes.length*f.lane+f.crowd+f.axis-f.cap>=1.25*f.lane}
// The answer: how far the picture is moved (x, y, in its own pixels) and how much larger it is drawn (s), so that what is looked
// at fills the room over the words. The picture's own edge is never passed, so the finish stays on the right and the start on
// the left, and a plate is never drawn more than 2.3 times its size. A plate is shown with its lane, and with the empty edge of
// the lane on either side of it where there is one, and no more: the words take the rest (cap), so no part of the next plate,
// of the line over the finish or of the dots is ever in sight beside it. The dots are shown in whole columns, with nothing
// over or under their box, by the same rule: a whole thing is in sight or none of it. box: what is looked at, for the mark that picks
// it. from and span: the part of the track in sight, as shares of its width. crowd: the dots are in sight. near: the camera
// goes somewhere; where it stays on the whole race (a game, a word about the week) the words are set smaller, to leave the lanes.
// sight: how much of the picture is out of sight at its top and at its foot, in its own pixels, when it is not all in sight:
// under the page's tabs on a short phone, or scrolled off the top. The words then stand at the foot of what is in sight
// (lift: that far above the picture's own foot) and the camera works in the room over them. Where the words at their own size
// would leave it less than the box of the dots, they are set smaller (snug: SHORT says how tall, and field-board.css sets
// them). A stop on the whole race keeps every lane in sight over its words by giving up the line over the finish; where
// that is not enough its words stand over all that is in sight (over), as they do on Home, and no plate is marked under them.
// Dots that are taller than the room the camera has are shown from their foot up.
// Where there is no room for the words of a stop and something to see over them, there is no answer (null) and the tour rests.
export const SHORT=[{snug:138,over:119},{snug:0,over:117}]
export function tourShot(stop,layout,compact=false,sight=null){
  const f=FRAME[+compact],W=layout.width,L=layout.lanes.length,pit=f.first+L*f.lane,H=pit+f.crowd+f.axis,short=SHORT[+compact]
  const top=clamp(Math.ceil(sight?.top||0),0,H),foot=clamp(Math.ceil(sight?.foot||0),0,H-top),seen=H-top-foot,part=top||foot?{lift:foot}:null
  const wide={x:0,y:0,s:1,cap:f.low||H,box:null,from:0,span:1,crowd:false,near:false}
  if(stop.kind==='card'||stop.kind==='lanes'){
    const all={...wide,box:stop.kind==='lanes'?{x:0,y:f.first,w:W,h:L*f.lane}:null}
    if(!part)return all
    // The lanes are all in sight over the words if no more is hidden than the line over the finish is tall: at the top, that
    // line itself; at the foot, the scene is moved up by that line, and the words take what is left under the last lane.
    if(f.low&&!foot&&top<=f.first)return{...all,...part}
    if(f.low&&!top&&foot<=f.first)return{...all,y:-f.first,cap:f.first+f.low-foot,...part}
    return seen>=short.over?{...all,cap:seen,...part,over:true}:null
  }
  let cx,cy,w,h=f.crowd,max=2,crowd=true,room=seen-f.cap,band=0,snug=false,cols=0
  if(part&&short.snug&&room<f.crowd){room=seen-short.snug;snug=true}
  if(part&&room<1.25*f.lane)return null
  if(stop.kind==='entry'){
    const i=layout.lanes.findIndex(l=>l.id===stop.id),lane=layout.lanes[i]
    if(!lane)return part?null:wide
    // A plate, as wide as its letters make it, and the place beside it, about as wide as its own.
    const plate=plateWidth(lane.name,compact),label=8*(lane.none?'no picks':lane.place).length,at=clamp(lane.x*W,plate/2,W-plate/2)
    const edge=(f.lane-f.plate)/2,over=i?edge:0,under=i<L-1?edge:0
    w=plate+(label&&7+label);cx=at+(lane.flip?-1:1)*(w-plate)/2;h=band=f.lane+over+under;cy=f.first+i*f.lane+(f.lane+under-over)/2;max=2.3;crowd=false
  }else if(stop.kind==='first'&&layout.ranked){h=Math.min(f.crowd,66);cols=1;w=layout.cw;cx=W-w/2;max=2.3}
  else if(stop.kind==='reach'&&layout.ranked){cols=Math.min(stop.back??0,layout.n-1)+1;w=cols*layout.cw;cx=W-w/2}
  else{cols=+layout.ranked;w=cols?layout.cw:Math.max(layout.cw-8,Math.floor(W*.42))+8;cx=w/2}
  // Dots that are taller than the room are shown from their foot up: there the piles stand, over the names of their columns.
  if(crowd){h=Math.min(h,room);cy=pit+f.crowd-h/2}
  // The dots are shown in whole columns: the edge of what is in sight stands on the line between two of them, so no pile and
  // no column's number is ever half in sight. That is as many columns as are looked at, or as many more as the size allows.
  const s=cols?Math.round(layout.n/Math.max(cols,Math.ceil(layout.n/clamp(room/h,1,max)-1e-9))*1e3)/1e3:Math.round(clamp(Math.min(W/(w+24),room/h),1,max)*100)/100
  let mid=cy
  if(band)room=Math.min(room,Math.round(s*band))
  else if(crowd){
    // Over the dots, too, a whole thing is in sight or none of it. The camera shows as much of their box as it has room for,
    // from its foot up, and where that cuts a pile it cuts between two rows of dots. Of the lanes over the box and of the line
    // under it there is nothing: the words take the rest, as they do beside a plate. Only where the whole width is in sight
    // anyway are the lanes shown too, each of them whole.
    const under=f.crowd-f.dots-1,tall=layout.dots.reduce((n,d)=>Math.max(n,layout.height-d.y+layout.pitch/2),0)
    let see=Math.min(f.crowd,room/s)
    if(see<f.crowd&&tall>see-under)see=under+Math.floor((see-under)/layout.pitch)*layout.pitch
    if(s===1&&see===f.crowd)see+=Math.min(L,Math.floor((room-see)/f.lane))*f.lane
    room=Math.min(room,Math.round(s*see));mid=pit+f.crowd-see/2
  }
  const x=tenth(clamp(W/2-s*cx,W-s*W,0)),y=tenth(clamp(top+room/2-s*mid,top+room-s*H,top))
  return{x,y,s,cap:seen-room,box:{x:tenth(clamp(cx-w/2,0,W-Math.min(w,W))),y:tenth(cy-h/2),w:tenth(Math.min(w,W)),h},from:-x/s/W,span:1/s,crowd,near:true,...part,...(snug?{snug}:null)}
}

// The dots' inks, in the order they are painted: the field, then the tracked entries, a followed one, and first place on top.
// Each is a token of the page, how much larger than a field dot it is drawn, and how solid. The field is drawn lighter than
// the rest and still stands out from every surface by 3:1 (app-shell.test.mjs holds it to that in both themes).
export const CROWD=[['field','--pc-ink-3',0,.8],['mine','--pc-ink',.75,1],['star','--ff-focus',.75,1],['lead','--ff-gold',1,1]]

// ---- The page part. doc is the page's document, or a stand-in with the handful of methods used here.
// STEPS: how long each part of the sequence is given, in milliseconds. MOVE: how long plates and dots travel inside theirs.
export const STEPS={game:1000,move:1300,pass:800,say:600}
const GLIDE=600,MOVE=1200,share=part=>Math.round(part*1e4)/100+'%',ease=t=>t<.5?2*t*t:1-(2-2*t)**2/2
// What the race and the small one on Home share for one visit, kept in memory and nowhere else: whether motion was paused,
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
// compact: the small form on Home. It explains nothing itself: action is the one control that opens the full race, and a press
// anywhere on the picture is a press on it. motion: what raceMotion made, when two pictures share it. onstep: told each part of
// a sequence as it begins ('game', 'move', 'pass', 'say') and '' when it is over, and with it whether first place passes in it.
// covers: answers the bars of the page that can stand over the picture (the tabs at its foot).
export function raceTrack(doc,{compact=false,focus=()=>{},action=null,motion:shared=null,onstep=()=>{},covers=()=>[]}={}){
  const view=doc.defaultView||{}
  const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n}
  const set=(n,s)=>{if(n.textContent!==s)n.textContent=s}
  const root=el('section',null,'rt'+(compact?' rt-mini':'')),head=el('div',null,'rt-head')
  const title=el('h2','The race'),mark=el('span',null,'rt-state'),size=el('span',null,'rt-size')
  const plot=el('div',null,'rt-plot'),first=el('p',null,'rt-first'),finish=el('div',null,'rt-finish'),lanes=el('div',null,'rt-lanes')
  const crowd=el('div',null,'rt-crowd'),canvas=el('canvas'),columns=el('div',null,'rt-cols'),axis=el('p',null,'rt-axis')
  const say=el('p',null,'rt-say'),note=el('p',null,'rt-note'),alt=el('p',null,'pc-sr'),moved=el('p',null,'pc-sr')
  // The score line, over the picture: the game a check changed, or when the scores were last checked; the line that fills until
  // the next check; and the control that pauses whatever moves. It is always as tall, whatever it holds. Home has none.
  const news=el('div',null,'rt-news'),told=el('p',null,'rt-told'),play=el('span',null,'rt-play'),check=el('span',null,'rt-check')
  const pause=el('button','Pause','rt-pause'),meter=el('i',null,'rt-meter'),holder=el('span'),ghost=el('span',null,'rt-was')
  // The tour's own parts: the scene (everything drawn, which the camera moves as one), the words of a stop over its foot with
  // the line that says which part of the track is in sight, the mark on what the camera picks next, and a clock nobody sees.
  // They are for the eye alone. There is a tour only where the browser can cut the scene to the picture's box and keep its time.
  const scene=el('div',null,'rt-view'),card=el('div',null,'rt-stop'),rail=el('i',null,'rt-where'),sight=el('span'),aim=el('i',null,'rt-pick'),clock=el('i',null,'rt-clock'),lines=[el('b'),el('strong'),el('span')]
  const tours=view.CSS?.supports?.('overflow','clip')===true&&typeof clock.animate==='function'
  if(tours){root.className+=' rt-tours';root.setAttribute('data-tour','off')}
  for(const n of [canvas,finish,axis,meter,ghost,card,aim,clock])n.setAttribute('aria-hidden','true')
  // Said once when a tracked entry's distance from first changes, and never for a refresh that changed nothing.
  moved.setAttribute('aria-live','polite')
  // The games of the score line are a drawing of what its label says in a sentence.
  play.setAttribute('role','img');play.hidden=true;pause.type='button';pause.hidden=true
  root.setAttribute('aria-label','The race for first place');head.append(title,mark,action||size);crowd.append(canvas,columns);first.append(holder,el('b','1st'))
  told.append(play,check);news.append(told,pause,meter)
  rail.append(sight);card.append(rail,...lines);scene.append(first,finish,lanes,crowd,axis,...(tours?[aim]:[]));plot.append(scene,...(tours?[card,clock]:[]))
  // Home has no score line. Where it tours it has the control that stops it, at the end of its head, so the sentence under
  // the picture keeps the whole width.
  if(compact&&tours)head.append(pause)
  root.append(head,...(compact?[]:[news]),plot,say,note,alt,moved)
  if(action)root.onclick=event=>{if(event?.target!==action&&event?.target!==pause)action.click?.()}
  const motion=shared||raceMotion(view,()=>flow())
  const ctx=canvas.getContext?.('2d')||null,runners=new Map(),buttons=[],marks=new Map()
  let model=null,games=null,layout=null,at=null,was=null,frame=0,sig='',shown=null,chosen=null,stars=null,places=null,kick=''
  // tale: the story on the score line until the next check. same: that check changed nothing. run: the sequence being told.
  // later: the sentence a sequence ends with, kept back until it is its turn.
  let later=null
  let tale=null,same=false,lined=null,run=null,seen=true,flowing='',beats=0,pulse=null
  // stops: what the tour says of the picture as it stands. zoom: how much larger than their own size the dots are painted,
  // which is as much as the camera has gone close to them since the race last changed.
  let stops=[],zoom=1
  // A lane's name for a screen reader, written only when it changes.
  const name=(run,label)=>{if(run.named!==label){run.named=label;run.row.setAttribute('aria-label',label)}}
  const em=px=>+(px/PLATE[+compact].size).toFixed(4)+'em'
  const still=()=>!!view.matchMedia?.('(prefers-reduced-motion: reduce)').matches||doc.hidden===true
  // Nothing moves either while motion is paused or while the picture is scrolled out of sight.
  const quiet=()=>still()||motion.paused||!seen
  const ink=name=>view.getComputedStyle?.(root).getPropertyValue(name).trim()||'#888'
  // Out of sight on another tab of the app (its box is 0 wide): nothing is painted there, and nothing moves, until it is shown.
  // stale: a picture was due while it was away, so it is owed one when its tab is shown, even at the size it was laid out for.
  const away=()=>canvas.clientWidth===0
  let stale=false
  // then: each dot in the ink it had in the last picture, as long as first place has not passed.
  function paint(t,then=false){
    if(!ctx||!layout)return
    if(away()){stale=true;return}
    stale=false
    // The dots are painted as finely as the screen shows them. Where the camera goes close to them (the tour, below) that is
    // finer by as much as it goes close, within what a small phone has room for, so they stay round and are not a blur.
    const fine=Math.min(3,view.devicePixelRatio||1),ratio=zoom>1?Math.max(fine,Math.min(fine*zoom,8,Math.sqrt(2e6/(layout.width*layout.height)))):fine
    const w=Math.round(layout.width*ratio),h=Math.round(layout.height*ratio)
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,layout.width,layout.height)
    const e=ease(t),r=layout.radius
    // One path a colour.
    for(const [kind,colour,grow,alpha] of CROWD){
      ctx.beginPath();ctx.fillStyle=ink(colour);ctx.globalAlpha=alpha
      for(const d of layout.dots){
        const old=(t<1||then)&&was?.get(d.id)
        if((then&&old?old.kind:d.kind)!==kind)continue
        const from=t<1&&old,x=from?from.x+(d.x-from.x)*e:d.x,y=from?from.y+(d.y-from.y)*e:d.y
        ctx.moveTo(x+r+grow,y);ctx.arc(x,y,r+grow,0,7)
      }
      ctx.fill()
    }
    ctx.globalAlpha=1
  }
  function glide(){
    view.cancelAnimationFrame?.(frame);frame=0
    // Dots move only when there is somewhere they came from, someone to see it and no wish for stillness.
    if(!ctx||!was||quiet()||away()||layout.each>1||!view.requestAnimationFrame)return paint(1)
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
    const box=measure()||at||{width:320,height:FRAME[+compact].dots},next=trackLayout(model,{...box,stars})
    // Where each dot was, for the glide: only between two pictures of the same week, drawn one dot an entry at the same width.
    was=layout&&layout.each===1&&next.each===1&&layout.width===next.width?new Map(layout.dots.map(d=>[d.id,d])):null
    layout=next;at=box
    // Columns: the finish band, the buttons that say who is in each pile, and the lanes' runners.
    finish.style.left=share((layout.n-1)/layout.n);finish.style.width=share(1/layout.n);plot.style.setProperty?.('--rt-n',layout.n)
    // Home has the numbers under the piles and nothing to press: the scale is read, and the sentence under it says the rest.
    layout.cols.forEach((col,i)=>{
      let b=buttons[i]
      if(!b){b=buttons[i]=el(compact?'span':'button',null,compact?'rt-num':'rt-col');b.append(el('span'));if(!compact){b.type='button';b.onclick=()=>focus({col:b.back})}}
      b.back=col.back;b.style.left=share(col.left);b.style.width=share(1/layout.n)
      set(b.children[0],col.label)
      if(!compact){b.setAttribute('aria-label',col.label+' behind: '+columnSentence(col));b.setAttribute('aria-pressed',String(chosen?.col===col.back))}
      if(b.parentNode!==columns)columns.append(b)
    })
    for(const b of buttons.slice(layout.cols.length))b.remove()
    const here=new Set()
    for(const lane of layout.lanes){
      here.add(lane.id)
      if(runners.has(lane.id))continue
      const row=el(compact?'div':'button',null,'rt-lane'),spot=el('span',null,'rt-spot'),tag=el('span',null,'rt-tag')
      if(!compact){row.type='button';row.onclick=()=>focus({id:lane.id})}
      // The spaces are for whoever says what they see to press it: the name, the place and the mark of a move are words of their
      // own in the page as well. The mark is left out of what is heard here, because the lane's own name says it.
      const where=el('span'),plate=el('b'),place=el('span'),move=el('em'),space=()=>{const n=doc.createTextNode?.(' ');return n?[n]:[]}
      where.append(place,...space(),move);tag.append(plate,...space(),where);move.setAttribute('aria-hidden','true');spot.append(tag);row.append(spot);lanes.append(row)
      runners.set(lane.id,{row,spot,where,name:plate,place,move})
    }
    for(const [id,gone] of runners)if(!here.has(id)){gone.row.remove();runners.delete(id)}
  }
  // How the lanes look. Left to itself this is the picture as it stands. In a sequence a plate is first held where it was
  // ('hold'), then on its way ('move'), then there ('moved'), and it keeps the gold it had until first place passes. What a
  // screen reader is told is the picture as it stands at every one of these: a lane's own name, and on Home every word.
  function dress(stage=''){
    const before=stage?run?.from:null
    for(const lane of layout.lanes){
      const r=runners.get(lane.id),old=before?.get(lane.id),x=old&&stage==='hold'?old.x:lane.x,early=!compact&&old&&stage!=='moved'
      // Centred on its column, and held on the track where the column is the first or the last and the plate is wider than it:
      // by half of its own width (plateWidth), which the plate is then never wider than, whatever face its letters are drawn in.
      // Both are said in the size of the plate's letters (em), so where only letters are enlarged a plate grows with its name.
      const wide=plateWidth(lane.name,compact),half=em(wide/2)
      if(r.wide!==wide){r.wide=wide;r.name.style.maxWidth=em(wide)}
      r.spot.style.left='clamp('+half+','+share(x)+',calc(100% - '+half+'))'
      r.row.className='rt-lane'+((old?old.lead:lane.lead)?' is-first':'')+(lane.none?' is-none':'')+(x>.5?' is-flip':'')
      // Up or down since the last scores, in places: a word and a number beside the place, and the same in the lane's own name
      // for whoever cannot see it. Both are gone again at the next check that changes nothing. The name begins with the words
      // of the plate in the order they are seen (name, place, the move), so whoever says what they see presses this lane.
      const move=marks.get(lane.id)||0
      set(r.name,lane.name)
      if(!early||stage==='hold')set(r.place,early?(old.none?'no picks':old.place):lane.none?'no picks':lane.place)
      set(r.move,early?'':move>0?'up '+move:move<0?'down '+-move:'')
      if(!compact){
        r.row.setAttribute('aria-pressed',String(chosen?.id===lane.id))
        const went=move>0?', up '+many(move,'place'):move<0?', down '+many(-move,'place'):''
        name(r,lane.name+(lane.none?', no picks':lane.place?', '+lane.place+went+(lane.behind&&lane.behind!=='first'?', '+lane.behind:''):model.state==='waiting'?', no place yet':', at the start'))
      }
    }
  }
  // The score line: the games of the story while there is one, and otherwise when the scores were last checked.
  function line(){
    const on=!!tale?.games.length,ms=Date.parse(model.stamp)
    const time=Number.isFinite(ms)?new Date(ms).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit'}):''
    play.hidden=!on;check.hidden=on
    // Where the line is too narrow for all of it, "No change." goes under the time whole (the space inside it does not break).
    set(check,time?(model.state==='delayed'&&!model.unchecked||unread(model)?'Last checked ':'Checked ')+time+'.'+(same?' No\u00a0change.':''):'')
    if(lined===(on?tale:null))return
    lined=on?tale:null;play.replaceChildren();play.setAttribute('aria-label',on?tale.said:'')
    for(const {cls,parts} of storyLines(lined)){const row=el('span',null,cls);for(const [tag,text,part] of parts)row.append(el(tag,text,part));play.append(row)}
  }
  // telling: a sequence is about to begin with this picture.
  function words(telling=false){
    const state=stateWords(model),ties=tiesOf(model),top=model.leaders[0]
    root.setAttribute('data-state',state.kind==='between'?'between':model.state)
    set(mark,state.mark);set(size,many(model.size,'entry','entries'))
    set(holder,!top?(model.state==='pre'?'First place: open':waitsFor(model)?'First place: not known yet':'Nobody leads yet'):model.leaders.length===1?top.name+' · '+record(top):model.leaders.length+' tied · '+record(top))
    if(!run?.pass)first.className='rt-first'+(top?' is-led':'')
    const row=chosen?.id!=null?model.rows.find(r=>r.id===chosen.id):null,col=chosen?.col!=null?layout.cols.find(c=>c.back===chosen.col):null
    // While a score is being told the sentence waits for its turn: it changes with the gold where first place passes, and
    // otherwise last. So the page is never seen to name two different leaders at once.
    const text=unbroken(row?entrySentence(row,model,ties):col?columnSentence(col):raceSentence(model,ties,kick))
    if(telling||run&&later!=null)later=text;else{later=null;set(say,text)}
    // The tiebreak game's total is "so far" until the week is over.
    const over=model.state==='final'||model.state==='recorded'||model.state==='provisional'
    set(note,state.says+(model.total==null?'':' Tiebreak game total'+(over?': ':' so far: ')+model.total+'.'))
    // On Home the line under the dots says the game that changed, until the next check; the full race has its score line for it.
    // Home has no note under its picture either, so while something is on hold that line says why, and so does the text
    // equivalent; the full race says it in its note.
    const why=compact?state.hold:''
    set(axis,compact&&tale?.games.length?tale.said:why||(layout.ranked?'Wins behind first place. ':model.state==='waiting'?'No places yet. ':'Nobody has moved yet. ')+(layout.each>1?'Each dot is '+layout.each+' entries.':'Each dot is one entry.'))
    set(alt,(model.state==='waiting'&&layout.size?many(layout.size,'entry','entries')+', none with a place yet.':crowdText(layout))+(model.rows.some(r=>!r.picks)?' '+many(model.rows.filter(r=>!r.picks).length,'entry','entries')+' without picks '+(model.rows.filter(r=>!r.picks).length===1?'is':'are')+' not on the track.':'')+(why&&' '+why))
    if(!compact)line()
  }
  // ---- The sequence. One run of frames tells a play in order and is over in under four seconds; a tap, a key, another change,
  // a hidden page or a picture out of sight ends it at once in the picture as it stands.
  // While first place is about to pass, its last holder stays in sight for the eye alone; what is read is already the new one.
  function hand(held){
    if(compact)return
    if(held){set(ghost,held.text);if(ghost.parentNode!==first)first.insertBefore(ghost,holder);first.className=held.cls+' is-held'}
    else if(ghost.parentNode){ghost.remove();first.className='rt-first'+(model?.leaders[0]?' is-led':'')}
  }
  const speak=()=>{if(later!=null)set(say,later);later=null}
  function step(name){
    run.step=name;root.setAttribute('data-step',name)
    if(name==='game'){
      // The picture is held as it was, on the new picture's columns, while the game is read.
      if(run.from){dress('hold');if(was)paint(0,true)}
      if(run.pass)hand(run.held)
    }else if(name==='move'){root.setAttribute('data-glide','on');dress('move')}
    else if(name==='pass'){hand(null);dress();paint(1);speak()}
    else if(name==='say')speak()
    onstep(name,run.pass)
  }
  // The place beside a plate counts through the places between, for the eye; the lane's name already says where it ends.
  function count(u){
    if(compact)return
    for(const lane of layout.lanes){
      const old=run.from.get(lane.id)
      if(!old||old.rank==null||lane.rank==null||old.rank===lane.rank)continue
      const k=Math.round(old.rank+(lane.rank-old.rank)*ease(u))
      set(runners.get(lane.id).place,k===old.rank?old.place:k===lane.rank?lane.place:ordinal(k))
    }
  }
  // Once it is over the tour goes on (below), unless a picture is about to be drawn, which sees to the tour itself.
  function settle(drawing=false){
    if(!run)return
    view.cancelAnimationFrame?.(frame);frame=0;run=null
    root.setAttribute('data-step','');root.setAttribute('data-glide','off')
    hand(null);speak()
    if(layout){dress();paint(1)}
    onstep('',false)
    if(!drawing)tour()
  }
  const tick=now=>{
    frame=0
    if(!run)return
    // A frame's own time can be a moment before the start that was read: that is the start. A frame with no time at all, or
    // one past the end, is the end.
    const t=Math.max(0,now-run.t0),{at}=run
    if(!(t<at.end)||quiet()||away())return settle()
    if(run.from&&t>=at.move){
      if(run.step==='game')step('move')
      if(!run.landed){
        const u=Math.min(1,(t-at.move)/MOVE)
        // Dots that cannot be followed one by one (each stands for several) change places at once.
        if(was)paint(u,true);else if(!run.swapped){run.swapped=true;paint(1)}
        count(u)
        if(u>=1){run.landed=true;dress('moved')}
      }
    }
    if(run.pass&&t>=at.pass&&run.step==='move')step('pass')
    if(t>=at.say&&run.step!=='say')step('say')
    frame=view.requestAnimationFrame(tick)
  }
  // prev and before: the layout and the model of the last picture, when places changed; held: how first place read then.
  function start(story,prev,before,held){
    view.cancelAnimationFrame?.(frame);frame=0
    let from=null
    if(prev){
      const then=prev.n===layout.n&&prev.width===layout.width&&prev.height===layout.height?prev:trackLayout(before,{width:layout.width,height:layout.height,stars,across:layout.n})
      from=new Map(then.lanes.map(l=>[l.id,l]));was=then.each===1&&layout.each===1?new Map(then.dots.map(d=>[d.id,d])):null
      // A score can change the race and move nothing that is drawn (a tiebreak total, an outlook): then nobody is shown moving.
      const stays=(o,n)=>!!o&&o.x===n.x&&o.y===n.y&&o.kind===n.kind&&o.place===n.place&&o.lead===n.lead
      if(was&&layout.lanes.every(l=>stays(from.get(l.id),l))&&layout.dots.every(d=>stays(was.get(d.id),d)))from=null
    }
    const pass=!!from&&story.passed,land=STEPS.game+(from?STEPS.move:0),tell=land+(pass?STEPS.pass:0)
    run={from,pass,held,landed:!from,step:'',t0:view.performance?.now()??Date.now(),at:{move:STEPS.game,pass:land,say:tell,end:tell+STEPS.say}}
    step('game')
    frame=view.requestAnimationFrame(tick)
  }
  // ---- Between checks. While a game is being played, and only then, the lanes run under the plates (field-board.css) and a line
  // fills until the next check is due. 'on': it runs. 'held': paused by the control, and drawn standing still. 'off': nothing is
  // being played, the picture is old or on hold, the page or the picture is out of sight, or the device asks for less.
  function beat(){
    const ms=Date.parse(model?.stamp),age=Number.isFinite(ms)?Math.max(0,(view.Date||Date).now()-ms):0
    pulse=model?.stamp??null;root.style.setProperty?.('--rt-age',Math.round(age)+'ms');root.setAttribute('data-beat',String(beats^=1))
  }
  function flow(){
    // A sequence that can no longer be seen, or is no longer wanted, is over where it stands.
    if(run&&(quiet()||away()))settle()
    const played=!!model&&model.state==='live'&&!model.hold&&Array.isArray(games)&&games.some(g=>g.live&&!g.final&&!g.hold&&!g.void)
    const can=played&&!still(),next=!can?'off':motion.paused?'held':motion.saving||!seen||away()?'off':'on'
    // The tour moves in every state of the week that has something to say, so wherever it can there is the control that stops it.
    const toured=tours&&!!model&&stops.length>0&&tourFits(layout,compact)&&!still()
    if(!compact||tours){pause.hidden=!(can&&!compact||toured);set(pause,motion.paused?'Play':'Pause');pause.setAttribute('aria-label',motion.paused?'Play the motion of the race':'Pause the motion of the race')}
    tour()
    if(next===flowing)return
    root.setAttribute('data-flow',flowing=next)
    if(next==='on')beat()
  }
  // How much of the picture is out of sight: above the screen or under a bar of the page at its top, below the screen or under
  // one at its foot. This is the one thing the tour reads from the page. It is read once for each stop, before the stop starts
  // (aimAt, below), and never while anything moves; nothing on the page is changed by it or made to scroll.
  function hidden(){
    const box=plot.getBoundingClientRect?.(),tall=box?.height
    if(!(tall>0))return null
    let top=Math.max(0,-box.top),foot=Math.max(0,box.bottom-(view.innerHeight||doc.documentElement?.clientHeight||box.bottom))
    for(const bar of covers()||[]){
      const b=bar?.getBoundingClientRect?.()
      if(!b||!(b.height>0)||b.bottom<=box.top||b.top>=box.bottom)continue
      if(b.top+b.height/2<box.top+tall/2)top=Math.max(top,b.bottom-box.top);else foot=Math.max(foot,box.bottom-b.top)
    }
    return top||foot?{top,foot}:null
  }
  // ---- The tour (tourStops, tourShot). Each part of a stop is one mark on the picture (data-tour) and the sheet draws it: 'pick'
  // (the whole race, and a mark on what comes next), 'go' (the camera travels there and the words come up), 'hold' (it stands,
  // sharp, and nothing runs but a line that fills), 'back' (the whole race again). The time is the browser's: for each part one
  // animation of nothing, which ends by itself and is cancelled when the tour stops. So there is no timer here, no frame is
  // asked for, and the script does nothing at all while a stop is held. 'off': there is nothing to tour, or nobody to see it.
  // 'held': paused by the control. 'wait': a score is being told. 'home' and 'rest': somebody took over (hands, below).
  const trip={phase:'off',key:'',next:'',shot:null,tags:false,clock:null,since:0,ms:0,keyed:false}
  const touring=()=>trip.phase==='pick'||trip.phase==='go'||trip.phase==='hold'||trip.phase==='back'
  // A screen that cannot keep up with motion (the sheet asks the same of the track) is shown none of it.
  const slow=()=>!!view.matchMedia?.('(update: slow)').matches
  function begin(phase,ms=0){
    trip.clock?.cancel();trip.clock=null
    Object.assign(trip,{phase,ms,since:view.performance?.now()??Date.now()})
    // The camera takes as long over its way as the part lasts, and comes home in a moment when the tour is cut short.
    root.style.setProperty?.('--rt-t',(ms||TOUR.home)+'ms');root.setAttribute('data-tour',phase)
    if(!ms)return
    const ticking=trip.clock=clock.animate([{opacity:0},{opacity:0}],{duration:ms})
    ticking.onfinish=()=>{if(trip.clock===ticking){trip.clock=null;turn()}}
  }
  const caption=s=>{set(lines[0],s.name);set(lines[1],s.fact);set(lines[2],unbroken(s.line))}
  // The next stop, from the whole race: the one after the last, or first of all the one that was asked for (what a score
  // changed, what was pressed). Everything the sheet needs for it is written here, once, before anything moves.
  function aimAt(){
    const n=stops.length,asked=stops.findIndex(s=>s.key===trip.next),first=asked>=0?asked:(stops.findIndex(s=>s.key===trip.key)+1)%(n||1),out=hidden()
    if(!n)return begin('off')
    // Where part of the picture is out of sight, the next stop is the next one whose words would be seen whole with something
    // to see over them. If there is none the tour rests, as it does when somebody takes over, and looks again after that.
    let s=null,shot=null
    for(let k=0;k<n&&!shot;k++){s=stops[(first+k)%n];shot=tourShot(s,layout,compact,out)}
    if(!shot)return begin('rest',TOUR.rest)
    const {box}=shot
    Object.assign(trip,{next:'',key:s.key,shot,tags:!compact&&!!s.tags?.length&&!shot.over});caption(s)
    card.className='rt-stop'+(s.gold?' is-first':'');card.setAttribute('data-kind',shot.snug?'snug':shot.near?'near':'wide')
    for(const [name,value] of [['--rt-x',shot.x+'px'],['--rt-y',shot.y+'px'],['--rt-s',String(shot.s)],['--rt-cap',shot.cap+'px'],['--rt-lift',(shot.lift||0)+'px']])root.style.setProperty?.(name,value)
    Object.assign(sight.style,{left:share(shot.from),width:share(shot.span)})
    aim.hidden=!box;if(box)Object.assign(aim.style,{left:box.x+'px',top:box.y+'px',width:box.w+'px',height:box.h+'px'})
    // A game is shown on the plates: beside each, in place of its place, the team that entry has. Home has no room for them.
    if(trip.tags)for(const [id,text] of s.tags)runners.get(id)?.where.setAttribute('data-need',text)
    root.setAttribute('data-tags','off');begin('pick',TOUR.pick)
  }
  // A part is over, and the next begins.
  function turn(){
    const {phase}=trip
    if(phase==='pick'){
      // The dots are a bitmap. Before the camera goes closer to them than it has been, they are painted once at the size they
      // will be seen, and that painting serves every later stop until the race changes.
      if(trip.shot.crowd&&trip.shot.s>zoom){zoom=trip.shot.s;paint(1)}
      root.setAttribute('data-tags',trip.tags?'on':'off');begin('go',TOUR.go)
    }else if(phase==='go')begin('hold',TOUR.hold)
    else if(phase==='hold')begin('back',TOUR.back)
    else if(phase==='home')begin('rest',TOUR.rest)
    // Whoever came by keyboard and is still in the picture is left alone for as long as they stay.
    else if(phase==='rest'&&trip.keyed&&plot.contains?.(doc.activeElement))begin('rest',TOUR.rest)
    // After a rest the tour goes first to the entry that was pressed, if one was.
    else{if(phase==='rest'&&chosen?.id!=null&&!trip.next)trip.next='entry:'+chosen.id;aimAt()}
  }
  // Whether there is a tour now. It runs where a sequence may be told and the device does not ask for less; it starts, and
  // starts again, from the whole race.
  function tour(){
    if(!tours)return
    const want=!model||!stops.length||!tourFits(layout,compact)||still()||slow()||motion.saving||!seen||away()?'off':motion.paused?'held':run?'wait':'on'
    if(want==='on'){if(!touring()&&trip.phase!=='home'&&trip.phase!=='rest')aimAt()}
    else if(trip.phase!==want)begin(want)
  }
  // Somebody takes over, by a touch, a key or the focus. If the camera is away it comes home at once, and for that moment the
  // scene takes no press, so nothing is pressed that was not where it was seen. Then the picture is theirs: whole, still, and
  // everything in it pressed as ever. After fifteen seconds of rest the tour goes on by itself.
  function hands(keyed){
    trip.keyed=keyed
    // A camera that is already on its way back keeps its pace, so it is given what is left of the way.
    const left=trip.phase==='back'?TOUR.back-((view.performance?.now()??Date.now())-trip.since):0
    if(trip.phase==='go'||trip.phase==='hold'||trip.phase==='back')begin('home',Math.min(TOUR.back,Math.max(TOUR.home,Math.ceil(left))))
    else if(trip.phase==='pick'||trip.phase==='rest')begin('rest',TOUR.rest)
  }
  // What a change of the race is about, for the tour to show first: what kind of picture it now is, if that changed (and of a
  // week that has just become final, who is first); first place if it passed; the tracked entry that moved most; or the game,
  // if it is still being played. Nothing, if it is about none of these.
  function about(story,moved,before){
    const most=moved?layout.lanes.reduce((a,l)=>Math.abs(marks.get(l.id)||0)>Math.abs(marks.get(a?.id)||0)?l:a,null):null
    const g=story?.games[0],i=g&&Array.isArray(games)?games.findIndex(x=>x.teams?.[0]===g.away&&x.teams?.[1]===g.home):-1
    const key=before&&(before.state!==model.state||before.hold!==model.hold)?(stops[0]?.key==='state'?'state':'first'):story?.passed?'first':most?'entry:'+most.id:'game:'+i
    return stops.some(s=>s.key===key)?key:''
  }
  function draw(next,{chosen:pick=null,stars:starred=null,print=null,kick:when='',games:handed=null,whatIf:asked=null}={}){
    const fresh=!model||!next||model.key!==next.key
    if(fresh){settle(true);places=null;layout=null;was=null;shown=null;marks.clear();tale=null;same=false;trip.key=trip.next=''}
    if(!next){model=null;games=null;view.cancelAnimationFrame?.(frame);frame=0;sig='';flow();return}
    const now=print??racePrint(next),lit=JSON.stringify([pick,starred?[...starred]:null,when]),changed=now!==sig,again=lit!==shown
    const story=fresh?null:raceStory({model,games,print:sig},{model:next,games:handed,print:now}),tells=story?.kind==='play'
    // recheck: the same check handed over once more. What that check changed stays in sight until the next one.
    const recheck=!fresh&&next.stamp!=null&&next.stamp===model.stamp
    // A sequence whose time is up and that no frame came to end is ended by the next check at the latest.
    if(run&&(changed||again||tells||!((view.performance?.now()??Date.now())-run.t0<run.at.end)))settle(true)
    if(story&&story.kind!=='same'){tale=story.games.length?story:null;same=false}
    else if(story&&!recheck){tale=null;same=Number.isFinite(Date.parse(next.stamp))&&Number.isFinite(Date.parse(model.stamp));marks.clear()}
    const before=model,prev=layout,held={text:holder.textContent,cls:first.className}
    model=next;games=handed;chosen=pick;stars=starred;kick=when
    if(tours)stops=tourStops(model,games,{whatIf:asked})
    // A play is told in order where there is somebody to see it and motion is welcome. Everywhere else the new picture is
    // simply there, with the same words.
    const go=tells&&!quiet()&&!away()&&!!view.requestAnimationFrame
    // The plates glide (field-board.css) only for a change of the race itself: never when the picture first arrives, when
    // something is pressed, or when it is laid out again for another width. In a sequence they wait for their turn.
    root.setAttribute('data-glide',changed&&!fresh&&!go&&!quiet()&&!away()?'on':'off')
    // The camera is on its way home (below), and plates and dots may be about to move: they are painted at their own size.
    if(changed||tells)zoom=1
    if(changed||again||!layout){
      lay()
      if(changed){
        marks.clear()
        if(places)for(const l of layout.lanes){const p=places.get(l.id);if(p&&l.rank!=null&&p.rank!=null&&p.rank!==l.rank)marks.set(l.id,p.rank-l.rank)}
      }
      dress();words(go)
      if(changed&&places&&!compact){
        // A tracked entry whose distance from first changed, or that took or lost first place, is announced, after the game that
        // did it; a shuffle of places among entries the same distance behind is seen, not read out.
        const heard=layout.lanes.filter(l=>{const p=places.get(l.id);return p&&l.rank!=null&&p.rank!=null&&(p.back!==l.back||p.lead!==l.lead)}).map(l=>l.name+' is now '+l.place+(l.behind&&l.behind!=='first'?', '+l.behind:''))
        if(heard.length)set(moved,(tells?story.said+' ':'')+heard.join('. ')+'.')
      }
      if(go)start(story,changed?prev:null,before,held)
      else if(changed)glide();else paint(1)
    }else{
      // No place changed: the marks of the last change go with the next check, the words are kept current, and nothing is
      // painted. A score that moved nobody is still told: its game, then the sentence.
      if(!run)dress()
      words(go)
      if(go)start(story,null,before,held)
    }
    if(changed)places=new Map(layout.lanes.map(l=>[l.id,{rank:l.rank,back:l.back,lead:l.lead}]))
    // A new score always wins. The tour comes back to the whole race, the score is told (the tour waits for it), and it goes on,
    // first to what the score changed. A check that changed nothing leaves it on its way, with the words of its stop kept current.
    if(tours){
      // What an earlier change was about is still shown first if this one is about nothing in particular.
      if(changed||tells)trip.next=about(story,changed,before)||trip.next
      // A clock that has not ended a whole check after its time was up (a page that slept through it) is not waited for.
      const lost=!!trip.clock&&(view.performance?.now()??Date.now())-trip.since>trip.ms+CHECK,going=touring()&&!lost&&stops.find(s=>s.key===trip.key)
      if(going&&!changed)caption(going);else if((touring()||lost)&&!run)aimAt()
    }
    sig=now;shown=lit;flow()
    if(flowing==='on'&&pulse!==(model.stamp??null))beat()
  }
  // The box changed size, or came into sight on another tab of the app: the same picture, laid out for it, with no motion.
  const resize=()=>{if(!model)return;const box=measure();if(box&&(stale||!at||box.width!==at.width||box.height!==at.height)){settle(true);root.setAttribute('data-glide','off');lay();dress();words();view.cancelAnimationFrame?.(frame);frame=0;paint(1);if(touring())aimAt()}flow()}
  if(view.ResizeObserver)new view.ResizeObserver(resize).observe(canvas)
  else doc.addEventListener?.('poolcenter:viewchange',()=>view.requestAnimationFrame?.(resize))
  // Scrolled out of sight, nothing runs; back in sight, the track does again.
  if(view.IntersectionObserver)new view.IntersectionObserver(seenNow=>{seen=!!seenNow.at(-1)?.isIntersecting;flow()}).observe(root)
  // A change of theme repaints the dots in the new inks; a page that goes out of sight stops moving at once.
  const repaint=()=>{if(model&&layout&&!frame)paint(1)}
  if(view.MutationObserver&&doc.documentElement)new view.MutationObserver(repaint).observe(doc.documentElement,{attributes:true,attributeFilter:['data-theme']})
  view.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change',repaint)
  view.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change',()=>flow())
  doc.addEventListener?.('visibilitychange',()=>{if(doc.hidden&&frame&&!run){view.cancelAnimationFrame?.(frame);frame=0;paint(1)}flow()})
  // A tap or a key on the picture ends a sequence where it stands; what was pressed still does what it does.
  // The tour then leaves the picture to them (hands, above): a touch, any key, or the focus coming into it.
  root.onpointerdown=()=>{settle();hands(false)};root.onkeydown=event=>{if(!event||event.key==='Escape'||event.key==='Enter'||event.key===' ')settle();hands(true)}
  if(tours)root.addEventListener?.('focusin',event=>hands(event?.target?.matches?.(':focus-visible')!==false))
  pause.onclick=()=>motion.toggle()
  return{root,draw,flow,settle,get layout(){return layout},get step(){return run?run.step:''}}
}
