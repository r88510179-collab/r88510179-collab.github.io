// The race, drawn: one picture of the whole field that is read without reading. First place is the finish line on the right and
// every step to the left is one more win behind it. Every entry is a dot, so the crowd is seen; the tracked entries run in lanes
// of their own, by name; first place wears the gold. Under it, in plain words, what was pressed, and the games still open.
// Nothing here ranks, grades or decides: every place, record and distance is read from the model field-race.js made, and "what
// if this game ended that way" is that same function asked again by weekly-field.js. The words and the geometry are pure functions,
// tested without a page; the part at the end puts them on one.
// It moves, and only as the model does. When a score check changes a game the change is told once, in order: the game, who moves,
// first place if it passed to someone else, the sentence. While a game is being played the lanes run under the plates and a
// line fills until the next check; plates and dots keep their places, so nothing moving ever says more than the scores do.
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

// ---- What one score check changed, for the sequence the race tells it in: the game, who moves, first place, the sentence.
// was and now are two pictures of the same week, each the model and the games handed over beside it. Nothing is guessed. A play
// is told only between two current pictures one check apart (NEAR: as long as weekly-field.js calls a score current), and only
// when every game that changed did what a game being played can do: start, score, end. Anything else is the new picture and no
// story: a first arrival, another week, old scores, a ruling, a long gap, a score that went down. That last one is a correction
// and is said as one. Who scored is said only where the numbers show it: that side's number rose. The order in which several
// games changed inside one check is not known, so they are one story and the places between them are never shown.
export const CHECK=20000,NEAR=1.5*CHECK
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

// The dots' inks, in the order they are painted: the field, then the tracked entries, a followed one, and first place on top.
// Each is a token of the page, how much larger than a field dot it is drawn, and how solid. The field is drawn lighter than
// the rest and still stands out from every surface by 3:1 (app-shell.test.mjs holds it to that in both themes).
export const CROWD=[['field','--pc-ink-3',0,.8],['mine','--pc-ink',.75,1],['star','--ff-focus',.75,1],['lead','--ff-gold',1,1]]

// ---- The page part. doc is the page's document, or a stand-in with the handful of methods used here.
// STEPS: how long each part of the sequence is given, in milliseconds. MOVE: how long plates and dots travel inside theirs.
export const STEPS={game:1000,move:1300,pass:800,say:600}
const GLIDE=600,MOVE=1200,EDGE=[38,32],share=part=>Math.round(part*1e4)/100+'%',ease=t=>t<.5?2*t*t:1-(2-2*t)**2/2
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
export function raceTrack(doc,{compact=false,focus=()=>{},action=null,motion:shared=null,onstep=()=>{}}={}){
  const view=doc.defaultView||{}
  const el=(tag,text,cls)=>{const n=doc.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n}
  const set=(n,s)=>{if(n.textContent!==s)n.textContent=s}
  const root=el('section',null,'rt'+(compact?' rt-mini':'')),head=el('div',null,'rt-head')
  const title=el(compact?'h3':'h2','The race'),mark=el('span',null,'rt-state'),size=el('span',null,'rt-size')
  const plot=el('div',null,'rt-plot'),first=el('p',null,'rt-first'),finish=el('div',null,'rt-finish'),lanes=el('div',null,'rt-lanes')
  const crowd=el('div',null,'rt-crowd'),canvas=el('canvas'),columns=el('div',null,'rt-cols'),axis=el('p',null,'rt-axis')
  const say=el('p',null,'rt-say'),note=el('p',null,'rt-note'),alt=el('p',null,'pc-sr'),moved=el('p',null,'pc-sr')
  // The score line, over the picture: the game a check changed, or when the scores were last checked; the line that fills until
  // the next check; and the control that pauses whatever moves. It is always as tall, whatever it holds. Home has none.
  const news=el('div',null,'rt-news'),told=el('p',null,'rt-told'),play=el('span',null,'rt-play'),check=el('span',null,'rt-check')
  const pause=el('button','Pause','rt-pause'),meter=el('i',null,'rt-meter'),holder=el('span'),ghost=el('span',null,'rt-was')
  for(const n of [canvas,finish,axis,meter,ghost])n.setAttribute('aria-hidden','true')
  // Said once when a tracked entry's distance from first changes, and never for a refresh that changed nothing.
  moved.setAttribute('aria-live','polite')
  // The games of the score line are a drawing of what its label says in a sentence.
  play.setAttribute('role','img');play.hidden=true;pause.type='button';pause.hidden=true
  root.setAttribute('aria-label','The race for first place');head.append(title,mark,action||size);crowd.append(canvas,columns);first.append(holder,el('b','1st'))
  told.append(play,check);news.append(told,pause,meter)
  plot.append(first,finish,lanes,crowd,axis);root.append(head,...(compact?[]:[news]),plot,say,note,alt,moved)
  if(action)root.onclick=event=>{if(event?.target!==action)action.click?.()}
  const motion=shared||raceMotion(view,()=>flow())
  const ctx=canvas.getContext?.('2d')||null,runners=new Map(),buttons=[],marks=new Map()
  let model=null,games=null,layout=null,at=null,was=null,frame=0,sig='',shown=null,chosen=null,stars=null,places=null,kick=''
  // tale: the story on the score line until the next check. same: that check changed nothing. run: the sequence being told.
  let tale=null,same=false,lined=null,run=null,seen=true,flowing='',beats=0,pulse=null
  // A lane's name for a screen reader, written only when it changes.
  const name=(run,label)=>{if(run.named!==label){run.named=label;run.row.setAttribute('aria-label',label)}}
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
    const ratio=Math.min(3,view.devicePixelRatio||1),w=Math.round(layout.width*ratio),h=Math.round(layout.height*ratio)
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
    const here=new Set()
    for(const lane of layout.lanes){
      here.add(lane.id)
      if(runners.has(lane.id))continue
      const row=el(compact?'div':'button',null,'rt-lane'),spot=el('span',null,'rt-spot'),tag=el('span',null,'rt-tag')
      if(!compact){row.type='button';row.onclick=()=>focus({id:lane.id})}
      const where=el('span');where.append(el('span'),el('em'));tag.append(el('b'),where);spot.append(tag);row.append(spot);lanes.append(row)
      runners.set(lane.id,{row,spot,name:tag.children[0],place:where.children[0],move:where.children[1]})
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
      // Centred on its column, and held on the track where the column is the first or the last and the plate is wider than it.
      r.spot.style.left='clamp('+EDGE[+compact]+'px,'+share(x)+',calc(100% - '+EDGE[+compact]+'px))'
      r.row.className='rt-lane'+((old?old.lead:lane.lead)?' is-first':'')+(lane.none?' is-none':'')+(x>.5?' is-flip':'')
      // Up or down since the last scores, in places: a word and a number beside the place, and the same in the lane's own name
      // for whoever cannot see it. Both are gone again at the next check that changes nothing.
      const move=marks.get(lane.id)||0
      set(r.name,lane.name)
      if(!early||stage==='hold')set(r.place,early?(old.none?'no picks':old.place):lane.none?'no picks':lane.place)
      set(r.move,early?'':move>0?'up '+move:move<0?'down '+-move:'')
      if(!compact){
        r.row.setAttribute('aria-pressed',String(chosen?.id===lane.id))
        r.plain=lane.name+(lane.none?', no picks':lane.place?', '+lane.place+(lane.behind&&lane.behind!=='first'?', '+lane.behind:''):', at the start')
        name(r,r.plain+(move>0?', moved up '+many(move,'place'):move<0?', moved down '+many(-move,'place'):''))
      }
    }
  }
  // The score line: the games of the story while there is one, and otherwise when the scores were last checked.
  function line(){
    const on=!!tale?.games.length,ms=Date.parse(model.stamp)
    const time=Number.isFinite(ms)?new Date(ms).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit'}):''
    play.hidden=!on;check.hidden=on
    set(check,time?(model.state==='delayed'?'Last checked ':'Checked ')+time+'.'+(same?' No change.':''):'')
    if(lined===(on?tale:null))return
    lined=on?tale:null;play.replaceChildren();play.setAttribute('aria-label',on?tale.said:'')
    for(const {cls,parts} of storyLines(lined)){const row=el('span',null,cls);for(const [tag,text,part] of parts)row.append(el(tag,text,part));play.append(row)}
  }
  function words(){
    const state=stateWords(model),ties=tiesOf(model),top=model.leaders[0]
    root.setAttribute('data-state',model.state)
    set(mark,state.mark);set(size,many(model.size,'entry','entries'))
    set(holder,!top?(model.state==='pre'?'First place: open':'Nobody leads yet'):model.leaders.length===1?top.name+' · '+record(top):model.leaders.length+' tied · '+record(top))
    if(!run?.pass)first.className='rt-first'+(top?' is-led':'')
    const row=chosen?.id!=null?model.rows.find(r=>r.id===chosen.id):null,col=chosen?.col!=null?layout.cols.find(c=>c.back===chosen.col):null
    set(say,row?entrySentence(row,model,ties):col?columnSentence(col):raceSentence(model,ties,kick))
    // The tiebreak game's total is "so far" until the week is over.
    const over=model.state==='final'||model.state==='recorded'||model.state==='provisional'
    set(note,state.says+(model.total==null?'':' Tiebreak game total'+(over?': ':' so far: ')+model.total+'.'))
    // On Home the line under the dots says the game that changed, until the next check; the full race has its score line for it.
    set(axis,compact&&tale?.games.length?tale.said:(layout.ranked?'Wins behind first place. ':'Nobody has moved yet. ')+(layout.each>1?'Each dot is '+layout.each+' entries.':'Each dot is one entry.'))
    set(alt,crowdText(layout)+(model.rows.some(r=>!r.picks)?' '+many(model.rows.filter(r=>!r.picks).length,'entry','entries')+' without picks '+(model.rows.filter(r=>!r.picks).length===1?'is':'are')+' not on the track.':''))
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
  function step(name){
    run.step=name;root.setAttribute('data-step',name)
    if(name==='game'){
      // The picture is held as it was, on the new picture's columns, while the game is read.
      if(run.from){dress('hold');if(was)paint(0,true)}
      if(run.pass)hand(run.held)
    }else if(name==='move'){root.setAttribute('data-glide','on');dress('move')}
    else if(name==='pass'){hand(null);dress();paint(1)}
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
  function settle(){
    if(!run)return
    view.cancelAnimationFrame?.(frame);frame=0;run=null
    root.setAttribute('data-step','');root.setAttribute('data-glide','off')
    hand(null)
    if(layout){dress();paint(1)}
    onstep('',false)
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
    if(!compact){pause.hidden=!can;set(pause,motion.paused?'Play':'Pause');pause.setAttribute('aria-label',motion.paused?'Play the motion of the race':'Pause the motion of the race')}
    if(next===flowing)return
    root.setAttribute('data-flow',flowing=next)
    if(next==='on')beat()
  }
  function draw(next,{chosen:pick=null,stars:starred=null,print=null,kick:when='',games:handed=null}={}){
    const fresh=!model||!next||model.key!==next.key
    if(fresh){settle();places=null;layout=null;was=null;shown=null;marks.clear();tale=null;same=false}
    if(!next){model=null;games=null;view.cancelAnimationFrame?.(frame);frame=0;sig='';flow();return}
    const now=print??racePrint(next),lit=JSON.stringify([pick,starred?[...starred]:null,when]),changed=now!==sig,again=lit!==shown
    const story=fresh?null:raceStory({model,games,print:sig},{model:next,games:handed,print:now}),tells=story?.kind==='play'
    // recheck: the same check handed over once more. What that check changed stays in sight until the next one.
    const recheck=!fresh&&next.stamp!=null&&next.stamp===model.stamp
    if(run&&(changed||again||tells))settle()
    if(story&&story.kind!=='same'){tale=story.games.length?story:null;same=false}
    else if(story&&!recheck){tale=null;same=Number.isFinite(Date.parse(next.stamp))&&Number.isFinite(Date.parse(model.stamp));marks.clear()}
    const before=model,prev=layout,held={text:holder.textContent,cls:first.className}
    model=next;games=handed;chosen=pick;stars=starred;kick=when
    // A play is told in order where there is somebody to see it and motion is welcome. Everywhere else the new picture is
    // simply there, with the same words.
    const go=tells&&!quiet()&&!away()&&!!view.requestAnimationFrame
    // The plates glide (field-board.css) only for a change of the race itself: never when the picture first arrives, when
    // something is pressed, or when it is laid out again for another width. In a sequence they wait for their turn.
    root.setAttribute('data-glide',changed&&!fresh&&!go&&!quiet()&&!away()?'on':'off')
    if(changed||again||!layout){
      lay()
      if(changed){
        marks.clear()
        if(places)for(const l of layout.lanes){const p=places.get(l.id);if(p&&l.rank!=null&&p.rank!=null&&p.rank!==l.rank)marks.set(l.id,p.rank-l.rank)}
      }
      dress();words()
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
      words()
      if(go)start(story,null,before,held)
    }
    if(changed)places=new Map(layout.lanes.map(l=>[l.id,{rank:l.rank,back:l.back,lead:l.lead}]))
    sig=now;shown=lit;flow()
    if(flowing==='on'&&pulse!==(model.stamp??null))beat()
  }
  // The box changed size, or came into sight on another tab of the app: the same picture, laid out for it, with no motion.
  const resize=()=>{if(!model)return;const box=measure();if(box&&(stale||!at||box.width!==at.width||box.height!==at.height)){settle();root.setAttribute('data-glide','off');lay();dress();words();view.cancelAnimationFrame?.(frame);frame=0;paint(1)}flow()}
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
  root.onpointerdown=()=>settle();root.onkeydown=event=>{if(!event||event.key==='Escape'||event.key==='Enter'||event.key===' ')settle()}
  pause.onclick=()=>motion.toggle()
  return{root,draw,flow,settle,get layout(){return layout},get step(){return run?run.step:''}}
}
