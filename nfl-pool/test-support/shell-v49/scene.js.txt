// The scene: what every screen says about the week, worked out once from the engine's own answers. Pure: no page, no clock of
// its own, nothing fetched, graded or ranked. Every place, record and distance is read from the model field-race.js made
// (weekly-field.js hands it over with the games it was made from), every game from the Picks snapshot, and the state of the
// scores, the rulings and the sheet from the share snapshot. Where something cannot be verified the scene says so in plain
// words and leaves the paths to first out, exactly as strict as the model it reads.
//
// weekly-field.js builds it after each answer of the engine and tells the screens with one event, poolcenter:scene, only when
// its content changed (print). A screen that starts late asks with poolcenter:scene-ask.
import {fieldRace} from './field-race.js?v=2'
import {tiesOf,placeWords,ordinal,racePrint} from './field-track.js?v=2'
import {verifiedWeekRange} from './week-date-range.js?v=3'

export const FRESH=30000
const many=(n,one,more=one+'s')=>n+' '+(n===1?one:more)
const rec=r=>r.w+'–'+r.l
export const listed=names=>names.length<3?names.join(' and '):names.slice(0,-1).join(', ')+' and '+names.at(-1)
// A name where there is little room (a grid's column head, the tiebreak line). Every such place holds eight letters, so each
// of the four is written whole there; only a longer name is cut.
export const shortName=name=>{const s=String(name??'');return[...s].length>8?[...s].slice(0,7).join('')+'.':s}

// ---- Time, in words.
export function agoWords(ms){
  if(!Number.isFinite(ms))return''
  const s=Math.max(0,Math.floor(ms/1000))
  if(s<FRESH/1000)return'just now'
  if(s<90)return'a minute ago'
  if(s<3600)return Math.round(s/60)+' minutes ago'
  const h=Math.floor(s/3600)
  return h===1?'an hour ago':h+' hours ago'
}
const stampOf=iso=>typeof iso==='string'?Date.parse(iso):NaN
export function whenWords(iso,timeZone){
  const ms=stampOf(iso)
  return Number.isFinite(ms)?new Intl.DateTimeFormat('en-US',{weekday:'short',hour:'numeric',minute:'2-digit',...(timeZone?{timeZone}:{})}).format(ms).replace(',',''):''
}
export function dayWords(iso,{timeZone,year=false,time=false}={}){
  const ms=stampOf(iso)
  return Number.isFinite(ms)?new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',...(year?{year:'numeric'}:{}),...(time?{hour:'numeric',minute:'2-digit'}:{}),...(timeZone?{timeZone}:{})}).format(ms):''
}
// The feed's own short clock ("9:12 - 3rd") the way a scoreboard says it ("3rd 9:12"). Anything else is kept as it is.
export function clockWords(detail){
  const s=String(detail??'').trim(),m=/^(\d{1,2}:\d{2})\s*-\s*(\S.*)$/.exec(s)
  return m?m[2]+' '+m[1]:s
}
// The week's dates for the head: the verified kickoffs, once every game has one. Until then nothing is said: a published date
// can be the day in another time zone, a day off. No year: the week menu beside it names the season.
export function weekDates(games){
  const verified=verifiedWeekRange(games)
  return verified?verified.replace(/, \d{4}/g,'').replace(/^(\w+) (\d+)–\1 (\d+)$/,'$1 $2–$3'):''
}

// ---- One game. state is what the game is doing as far as this page can verify, in one closed set:
// live (being played), soon, final, tie, void (called off by the organizer: counts for nobody), held (waiting for the pool),
// stopped (the score source halted it, or what it says about the game cannot be checked). Only live is ever called live.
const WORDS={void:'Called off',held:'On hold',stopped:'Not checked'}
function gameOf(p,absent){
  const state=p.void?'void':p.kind==='hold'?'held':p.stopped?'stopped':p.kind==='final'?'final':p.kind==='tie'?'tie':p.kind==='live'?'live':'soon'
  const scored=Number.isInteger(p.awayScore)&&Number.isInteger(p.homeScore),away=p.away.code,home=p.home.code
  const picked=p.picks.filter(x=>!absent.has(x.name)),on=team=>picked.filter(x=>x.team===team).map(x=>x.name)
  return{index:p.index,away,home,state,tiebreak:p.tiebreak===true,
    awayScore:scored?p.awayScore:null,homeScore:scored?p.homeScore:null,winner:state==='final'?p.winner:null,
    clock:state==='live'?clockWords(p.detail)||'Being played':'',kickoff:p.kickoff||null,when:whenWords(p.kickoff),
    word:state==='stopped'?p.haltedAs||WORDS.stopped:WORDS[state]||'',
    share:p.ownership?{away:p.ownership.away.pct,home:p.ownership.home.pct}:null,
    need:{away:on(away),home:on(home)},none:picked.filter(x=>!x.team).map(x=>x.name),
    picks:p.picks.map(x=>({name:x.name,team:x.team,result:x.result}))}
}
const openGame=g=>g.state==='live'||g.state==='soon'
const doneGame=g=>g.state==='final'||g.state==='tie'||g.state==='void'

// ---- The status line. One line for the whole page: what the games are doing and how fresh that is, or, most serious first,
// why the page cannot say. mark: the LIVE mark, only while a game is being played and the scores are current.
function statusOf({games,share,paused,page,age}){
  const live=games.filter(g=>g.state==='live').length,done=games.filter(doneGame).length,soon=games.filter(g=>g.state==='soon')
  // A game called off before anything was played does not start the week: the engine says so (games.started false).
  const unstarted=share?.ready===true&&share.games?.started===false&&!live
  const next=soon.map(g=>g.kickoff).filter(k=>Number.isFinite(stampOf(k))).sort((a,b)=>stampOf(a)-stampOf(b))[0]
  const week=live?many(live,'game')+' on':done===games.length?(games.length===1?'The game is over':'All '+games.length+' games are over'):unstarted||!done&&soon.length===games.length?(next?'Starts '+whenWords(next):'Not started')
    :soon.length?done+' of '+games.length+' done'+(next?' · next '+whenWords(next):''):done+' of '+games.length+' done'
  const out=(kind,says,{mark=false,aged='',tone=''}={})=>({kind,live,mark,says,aged,tone})
  const moved=page?.switchError?['Week '+page.switchError.week+' could not be opened']:[]
  if(paused)return out('paused',['Scores pause while Survivor is open'])
  if(share?.ready!==true)return /could not be loaded/i.test(share?.reason||'')?out('noscores',[...moved,'Scores could not be loaded yet'],{tone:'warn'}):out('waiting',[...moved,'Getting scores…'])
  const f=share.feed||{},old=f.failed===true||!(age<=FRESH)
  if(share.hold===true)return out('held',[...moved,'On hold: the pool’s rulings can’t be read right now'],{aged:old?'last':'',tone:'bad'})
  if(old)return out('old',[...moved,f.failed===true?'Scores are not arriving':'Scores are delayed'],{aged:'last',tone:'warn'})
  const notes=[]
  if(f.incomplete===true)notes.push(f.warnings===1?'1 game can’t be checked':(f.warnings||'Some')+' games can’t be checked')
  if(f.review===true)notes.push('A ruling is under review')
  if(share.publishedStale===true)notes.push('This week’s sheet could not be checked just now')
  if(share.rulingsStale===true)notes.push('Rulings could not be refreshed just now')
  return out(notes.length?'partial':'ok',[...moved,week,...notes],{mark:live>0,aged:'updated',tone:notes.length||moved.length?'warn':''})
}
// The line as it reads at this moment (its age is the only part that changes by itself).
export function statusText(scene,now=Date.now()){
  if(!scene)return'Loading the week…'
  const s=scene.status,ago=agoWords(now-stampOf(scene.stamp))
  return[...s.says,s.aged&&ago?(s.aged==='last'?'last update '+ago:'updated '+ago):''].filter(Boolean).join(' · ')
}

// ---- Words for one row of the model. The outlook is the model's own, said in this page's words; tone picks the ink
// (win: can still be first, first: is first on results, quiet: the rest).
const OUTLOOKS={
  'Can finish first':['can still finish first','win'],
  'Out of first':['out of first','quiet'],
  'Can still be level for first':['can still be level for first','win'],
  'Projected first':['first as it stands, not official yet','quiet'],
  'Level on wins':['level on wins, not official yet','quiet'],
  'Outside projected first':['out of first as it stands','quiet'],
  'First on results':['finished first','first'],
  'Level for first':['level for first','quiet'],
  'No picks':['no picks this week','quiet']}
export function outlookWords(r,model){
  if(!r?.picks)return{text:'no picks this week',tone:'quiet'}
  if(r.outlook==='First undecided')return{text:model?.state==='delayed'?(model.unchecked?'not said until the sheet is checked':'not said while scores are old'):model?.hold?'not said while this is on hold':'too close to say yet',tone:'quiet'}
  if(r.outlook){const [text,tone]=OUTLOOKS[r.outlook]||[String(r.outlook).toLowerCase(),'quiet'];return{text,tone}}
  return{text:r.none?'no picks this week':r.guess!=null?'tiebreak guess '+r.guess:'',tone:'quiet'}
}
// Distance from first place. Level on wins is not first: the tiebreak, or the losses, put somebody else in front.
export const behindWords=r=>r.back==null?'':r.lead?'in front':r.back?r.back+' behind':'level on wins'
// While nothing can be counted (field-race.js: waiting) no record is said either: 0–0 would read as a result.
export function rowWords(r,model,ties=tiesOf(model)){
  const live=r.rank!=null&&!r.none&&(r.fixed!==r.w||r.lost!==r.l)
  return{place:placeWords(r,ties),record:r.picks&&model?.state!=='waiting'?rec(r):'',finals:live?r.fixed+'–'+r.lost:'',behind:r.lead&&ties.get(r.rank)>1?'tied for first':behindWords(r),outlook:outlookWords(r,model),first:!!r.lead}
}

// ---- "And if these games ended that way?": the same projection asked again with the chosen games over, every other game as
// it stands (as weekly-field.js asks it of one game). chosen: {game index: 'home' or 'away'}. The tiebreak game's own result is
// asked without its total, which nobody can know, so equal records then share a place. Nothing is answered for a game that is
// over, called off or on hold, or while paths to first are withheld.
export function whatIfRace(race,chosen){
  if(!race||race.delayed||race.hold||!chosen)return null
  const sides=new Map(Object.entries(chosen).filter(([,side])=>side==='home'||side==='away').map(([i,side])=>[Number(i),side]))
  for(const i of sides.keys()){const g=race.games[i];if(!g||g.final||g.void||g.hold)return null}
  return fieldRace({...race,paths:false,designated:sides.has(race.designated)?-1:race.designated,
    games:race.games.map((g,i)=>sides.has(i)?{...g,live:false,final:true,home:Number(sides.get(i)==='home'),away:Number(sides.get(i)==='away')}:g)})
}
// The one sentence worth saying about the last games: the ending that puts the most of the tracked entries first. Only with
// one to three games open (two to eight endings, each one projection without paths), only when some ending does it and not
// every ending does, and a game whose result makes no difference to it is left out of the condition.
export const BEST_MAX=3
export function bestCase(race,model){
  if(!race||!model?.started||race.delayed||race.hold)return null
  const open=race.games.map((g,i)=>i).filter(i=>{const g=race.games[i];return!g.final&&!g.void&&!g.hold})
  if(!open.length||open.length>BEST_MAX||!model.rows.some(r=>r.mine&&r.picks&&!r.none))return null
  // An entry that is out of first now is out in every ending: the tiebreak total can only grow, and the projection has
  // already seen that it cannot be the closest. A what-if leaves the tiebreak open, so such an entry can stand level on
  // wins at the top of one; it is not named as first here, where the rows beside the sentence say it is out.
  const out=new Set(model.rows.filter(r=>r.outlook==='Out of first').map(r=>r.id))
  const ends=[]
  for(let mask=0;mask<1<<open.length;mask++){
    const chosen=Object.fromEntries(open.map((i,k)=>[i,mask>>k&1?'home':'away'])),after=whatIfRace(race,chosen)
    if(!after)return null
    const leaders=after.leaders.filter(r=>!out.has(r.id)),first=leaders.filter(r=>r.mine).map(r=>r.name)
    ends.push({chosen,after,first,key:first.join('|'),record:after.leaders[0]?rec(after.leaders[0]):'',shared:leaders.length-first.length})
  }
  const hits=ends.filter(e=>e.first.length)
  if(!hits.length||hits.length===ends.length)return null
  // Best: first place shared with the fewest others, then the most of the tracked entries in it.
  const best=hits.reduce((a,b)=>b.shared<a.shared||b.shared===a.shared&&b.first.length>a.first.length?b:a)
  const kept=new Set(open),agree=()=>ends.filter(e=>[...kept].every(i=>e.chosen[i]===best.chosen[i]))
  for(const i of open){kept.delete(i);if(!kept.size||agree().some(e=>e.key!==best.key||e.shared!==best.shared))kept.add(i)}
  const same=agree(),teams=[...kept].map(i=>race.games[i].teams[best.chosen[i]==='home'?1:0])
  const trailing=[...kept].every(i=>{const g=race.games[i],side=best.chosen[i],other=side==='home'?'away':'home';return g.live&&g[side]<g[other]})
  const cond=teams.length===1?'If '+teams[0]+(trailing?' comes back':' wins'):'If '+listed(teams)+(teams.length===2?' both ':' all ')+(trailing?'come back':'win')
  const at=same.every(e=>e.record===best.record)&&best.record?' at '+best.record:'',names=listed(best.first)
  const then=best.shared?names+(best.first.length>1?' are':' is')+' tied for 1st with '+many(best.shared,'other')+at
    :best.first.length>1?names+' are tied for 1st'+at:names+' is 1st'+at
  return{text:cond+', '+then+'.',chosen:Object.fromEntries([...kept].map(i=>[i,best.chosen[i]])),names:best.first}
}

// ---- The tiebreak, as facts and one or two sentences.
// The guesses are the model's rows; a week with no model (the pool's picks are not published) has the four's own as published.
function tiebreakOf(games,index,model,four,ties,current){
  const g=games[index];if(!g)return null
  const match=g.away+'–'+g.home
  if(g.state==='void')return{state:'void',match,total:null,mine:[],lead:null,says:[match+' was called off, so there is no tiebreak this week. Entries level on wins share their place.']}
  const state=g.state==='final'||g.state==='tie'?'final':g.state==='live'?'live':g.state==='soon'?'pre':'held'
  const total=model?.total??(g.awayScore!=null&&state!=='pre'?g.awayScore+g.homeScore:null)
  const mine=model?model.rows.filter(r=>r.mine&&r.picks&&!r.none&&Number.isInteger(r.guess)).map(r=>({name:r.name,guess:r.guess,diff:r.diff}))
    :four.filter(e=>!e.none&&e.guess!=null).map(e=>({name:e.name,guess:e.guess,diff:total!=null&&(state==='final'||state==='live')?Math.abs(total-e.guess):null}))
  const top=model?.leaders.length===1&&!model.leaders[0].mine&&Number.isInteger(model.leaders[0].guess)?{name:model.leaders[0].name,guess:model.leaders[0].guess}:null
  const says=['Level on wins? The closest guess at the '+match+' total goes ahead.']
  if(state==='pre')says.push(current?'That game has not started, so there is no total yet.':'No total for that game has arrived yet.')
  else if(state==='held')says.push('That game is '+(g.state==='held'?'on hold':'not being counted right now')+', so its total is not used yet.')
  else if(total!=null){
    // Two of the tracked entries on one record and apart on the tiebreak show the rule better than any explanation.
    const level=model?model.rows.filter(r=>r.mine&&r.rank!=null&&r.diff!=null&&!r.none):[]
    let pair=null
    for(const a of level){const b=level.find(x=>x!==a&&x.w===a.w&&x.l===a.l&&x.rank>a.rank&&x.diff>a.diff);if(b){pair=[a,b];break}}
    says.push(pair?pair[0].name+' is '+many(pair[0].diff,'point')+' off and '+pair[1].name+' is '+pair[1].diff+', so '+pair[0].name+' is '+placeWords(pair[0],ties)+' and '+pair[1].name+' '+placeWords(pair[1],ties)+' on the same record.'
      :state==='final'?'The total was '+total+'.':'It is '+total+' so far.')
  }
  return{state,match,total:state==='pre'||state==='held'?null:total,mine,lead:top,says}
}
// Where the guesses sit on a line: pure geometry for the drawing. width in CSS px. Equal guesses share one plate; a plate
// that would touch the one before it moves aside while its stem still stands well under it, and goes up a row where it
// cannot. Every label carries its own number, so nothing depends on reading the scale exactly.
// plateWidth(text): how wide a plate with that text is drawn.
export function tiebreakLine(tb,{width=380,plateWidth=t=>[...t].length*6.4+11,gap=4,stem=6}={}){
  if(!tb||!tb.mine.length)return null
  const values=[...tb.mine.map(m=>m.guess),...(tb.lead?[tb.lead.guess]:[]),...(tb.total!=null?[tb.total]:[])]
  let lo=Math.min(...values),hi=Math.max(...values)
  const span=Math.max(10,hi-lo),step=span>160?50:span>60?20:span>24?10:5,pad=Math.max(2,Math.round(span*.08))
  lo=Math.max(0,lo-pad);hi=hi+pad
  const x=v=>Math.round((v-lo)/(hi-lo)*width*10)/10,ticks=[]
  for(let v=Math.ceil(lo/step)*step;v<=hi;v+=step)ticks.push({value:v,x:x(v)})
  const groups=new Map()
  for(const m of tb.mine)groups.set(m.guess,[...(groups.get(m.guess)||[]),m.name])
  const rows=[],plates=[...groups].sort((a,b)=>a[0]-b[0]).map(([guess,names])=>{
    const text=names.map(shortName).join(' · ')+' '+guess,w=Math.min(width,plateWidth(text.toUpperCase())),at=x(guess)
    let row=0,left=Math.max(0,Math.min(at-w/2,width-w))
    for(;rows[row]!==undefined&&left<rows[row]+gap;row++){const aside=rows[row]+gap;if(aside<=at-stem&&aside+w<=width){left=aside;break}}
    rows[row]=left+w
    return{names,guess,text,x:at,left,width:w,row}
  })
  return{lo,hi,width,ticks,plates,rows:rows.length,total:tb.total==null?null:{value:tb.total,x:x(tb.total),final:tb.state==='final'},
    lead:tb.lead?{...tb.lead,x:x(tb.lead.guess)}:null}
}

// ---- Why "what can still happen" is not said, or '' when it is.
const HOLDS={'game on hold':'a game is on hold','rulings unavailable':'the pool’s rulings can’t be read','ruling under review':'a ruling is under review'}
function withheldOf(field,race,model){
  if(!field)return'The whole pool’s picks are not published for this week, so there are no places in the pool to show.'
  if(!model)return'The places in the pool cannot be worked out for this week.'
  if(race?.delayed)return field.settled===false?'What can still happen is not said until this week’s sheet and rulings can be checked again.':'What can still happen is not said while scores are old.'
  if(race?.hold)return'What can still happen is not said while '+(HOLDS[race.hold]||'this is on hold')+'.'
  return''
}

// ---- The season record's one line for Home and More, from season-record.js's own summary (or '' while it has none).
export function seasonLead(summary){
  if(!summary||!(summary.status==='complete'||summary.status==='delayed'))return''
  const rows=summary.people.filter(p=>p.season)
  if(!rows.length)return''
  const top=Math.max(...rows.map(p=>p.season.w)),lead=rows.filter(p=>p.season.w===top)
  if(lead.length===rows.length&&rows.length>1)return'All level at '+top+' wins'
  return listed(lead.map(p=>p.name))+(lead.length>1?' lead':' leads')+(rows.length===4?' your four':'')+', '+lead[0].season.w+'–'+lead[0].season.l
}

// ---- The scene.
// field: the poolcenter:field detail (null without a published field). race: what weekly-field.js made the model from (the
// field detail with its scores overlaid and delayed set). model: fieldRace(race), or null. picks, share: the Picks and Pick'em
// share snapshots. season: the season state. rules: the Rules snapshot. page: {switchError}. paused: Survivor has the page.
// previous: the last scene. It is returned again, with its time brought up to date, when nothing a screen shows has changed,
// so a screen can tell "no change" by identity and what a scene worked out lazily (best) is worked out once.
export function buildScene({field=null,race=null,model=null,picks=null,share=null,season=null,rules=null,page=null,paused=false,now=Date.now()}={},previous=null){
  if(picks?.ready!==true)return season?.switching===true?previous:null
  const absent=new Set(picks.entrants.filter(e=>e.noSubmission===true).map(e=>e.name)),games=picks.games.map(p=>gameOf(p,absent)),stamp=race?.stamp??(share?.ready===true?share.feed?.fetchedAt:null)??null,age=now-stampOf(stamp)
  const status=statusOf({games,share,paused,page,age}),ties=model?tiesOf(model):new Map(),withheld=withheldOf(field,race,model)
  const current=status.kind==='ok'||status.kind==='partial'
  // The tracked entries. With the pool's picks they are rows of the model, best placed first; without, they are the share
  // snapshot's own rows (final games only, placed among themselves), and before any score just their names. Their guesses are
  // then the published ones, which the picks snapshot has: like the model's, none when the tiebreak game was called off.
  const noTiebreak=games[picks.tiebreakIndex]?.state==='void',guesses=new Map(picks.entrants.map(e=>[e.name,!noTiebreak&&Number.isInteger(e.guess)?e.guess:null]))
  let four
  if(model)four=model.rows.filter(r=>r.mine).map(r=>({id:r.id,name:r.name,none:!r.picks||r.none,guess:r.guess,...rowWords(r,model,ties),started:model.started,waiting:model.state==='waiting'}))
  else if(share?.ready===true)four=share.entries.map(e=>({id:e.name,name:e.name,none:e.noPicks===true,guess:guesses.get(e.name)??null,place:(share.entries.filter(x=>x.groupRank===e.groupRank).length>1?'tied ':'')+ordinal(e.groupRank)+' of '+share.entries.length,
    record:e.w+'–'+e.l,finals:'',behind:e.left?many(e.left,'game')+' left':'',outlook:{text:e.noPicks?'no picks this week':'',tone:'quiet'},first:false,started:share.games.final>0}))
  else four=picks.entrants.map(e=>({id:e.name,name:e.name,none:e.noSubmission===true,guess:guesses.get(e.name),place:'',record:'',finals:'',behind:'',outlook:{text:e.noSubmission?'no picks this week':'',tone:'quiet'},first:false,started:false}))
  const leaders=model?.leaders||[],top=leaders[0]
  const lead=!top?null:{names:leaders.map(r=>r.name),count:leaders.length,mine:leaders.filter(r=>r.mine).length,record:rec(top),
    says:leaders.length===1?top.name:leaders.every(r=>r.mine)?listed(leaders.map(r=>r.name)):leaders.length+' tied for 1st'}
  const sheetAt=season?.ready===true?season.current?.week?.publishedAt??null:null,size=field?field.entries.length:picks.fieldSize??null
  const sheet={revision:picks.revision,publishedAt:sheetAt,day:dayWords(sheetAt),published:dayWords(sheetAt,{year:true}),time:dayWords(sheetAt,{time:true}),
    entries:size,withPicks:model?model.size:null,games:games.length,
    news:sheetAt?'Week '+picks.week+' picks '+(picks.revision>1?'were updated ':'came out ')+dayWords(sheetAt):''}
  const rm=rules?.ready===true?rules.model:null
  const rulings={known:!!rm&&rm.state==='ready',count:rm?.state==='ready'?rm.incidents.length:null,
    text:!rm?'':rm.state!=='ready'?'Can’t be read right now':rm.incidents.length?many(rm.incidents.length,'ruling'):'None this week'}
  const counts={total:games.length,done:games.filter(doneGame).length,live:games.filter(g=>g.state==='live').length,soon:games.filter(g=>g.state==='soon').length,
    waiting:games.filter(g=>g.state==='held'||g.state==='stopped').length,void:games.filter(g=>g.state==='void').length}
  const print=[field?.key??'',picks.season,picks.week,picks.revision,model?racePrint(model):'',race?+!!race.delayed+race.hold:'',
    games.map(g=>[g.state,g.awayScore,g.homeScore,g.clock,g.kickoff,g.word].join(':')).join(','),
    status.kind,status.says.join('|'),+status.mark,status.aged,withheld,sheetAt,rulings.text,
    model?'':four.map(e=>[e.name,e.place,e.record,e.behind].join(':')).join(',')].join('~')
  if(previous&&previous.print===print){previous.stamp=stamp;return previous}
  let best
  const scene={print,key:field?.key??JSON.stringify([picks.season,picks.week,picks.revision]),season:picks.season,week:picks.week,revision:picks.revision,stamp,
    status,dates:weekDates(picks.games),current,games,counts,four,lead,ties,model,race,field:field?{size:field.entries.length,withPicks:model?model.size:null}:null,
    withheld,tiebreak:tiebreakOf(games,picks.tiebreakIndex,model,four,ties,current),sheet,rulings,
    // What the open games are, for a screen that offers them: only games somebody can still call.
    open:games.filter(openGame).map(g=>g.index),
    // The projection asked again (What if), or null while it is withheld.
    ask:withheld?null:chosen=>whatIfRace(race,chosen),
    // The sentence about the last games, worked out the first time a screen in sight asks and kept with the scene.
    best(){if(best===undefined)best=withheld||!current?null:bestCase(race,model);return best}}
  return scene
}
