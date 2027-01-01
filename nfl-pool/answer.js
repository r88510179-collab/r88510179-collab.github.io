// The answer: can your four win the pool, and what do they need? Pure words and facts for Home's football field
// (football-field.js draws them), read from the scene (scene.js) and from nothing else. Nothing is graded, ranked or
// estimated here: who can still finish first is the model's own answer (field-race.js, outlook), who needs which team is
// each entry's own pick, and what the last games decide is the same projection asked once for every way they can end.
// No chance and no percentage is ever said. Where the scores are old or something is on hold, that is said instead.
import {whatIfRace,listed,whenWords,BEST_MAX} from './scene.js?v=3'
import {tourStops} from './field-track.js?v=3'

const ALL=['','','Both','All three','All four','All five','All six'],allOf=n=>ALL[n]??'All '+n
const is=(names,one=' is',more=' are')=>listed(names)+(names.length>1?more:one)
const openGame=g=>g.state==='live'||g.state==='soon'
// What each tracked entry can still do, as far as the page may say it now.
const CAN=new Set(['Can finish first']),LEVEL=new Set(['Can still be level for first'])
const rowsOf=scene=>new Map((scene.model?.rows||[]).filter(r=>r.mine).map(r=>[r.id,r]))
// In the order the pool lists them, so a sentence that names two of them does not turn round when they pass each other.
const withPicks=scene=>scene.four.filter(e=>!e.none).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0)
// Still in it: everything that is not known to be out. Before anything counts, and while it may not be said, that is everybody
// with picks; when the week is over it is nobody, because there is nothing left to be in.
export function stillIn(scene){
  const m=scene?.model;if(!m)return[]
  if(scene.counts.done===scene.counts.total||m.state==='final'||m.state==='recorded'||m.state==='provisional')return[]
  const rows=rowsOf(scene)
  return withPicks(scene).filter(e=>rows.get(e.id)?.outlook!=='Out of first')
}

// ---- What the last games decide. With one to three games open there are two to eight endings, and each is the same
// projection asked again. An entry's own picks can only help it: a game that goes its way adds a win to it and at most one to
// anybody else. So what it needs is said by the smallest sets of its own teams that put it first or level for first.
const subsets=n=>Array.from({length:1<<n},(_,m)=>m)
const inside=(a,b)=>(a&b)===a
export function lastGames(scene){
  const open=scene?.open||[],race=scene?.race,m=scene?.model
  if(!m?.started||m.state!=='live'||scene.withheld||!scene.current||!open.length||open.length>BEST_MAX)return null
  // A game this page cannot follow right now may still count: with one of those nothing is said of how the week can end.
  if(scene.counts.waiting)return null
  const ends=[]
  for(const mask of subsets(open.length)){
    const after=whatIfRace(race,Object.fromEntries(open.map((i,k)=>[i,mask>>k&1?'home':'away'])))
    if(!after)return null
    ends.push(after)
  }
  const out=new Set(m.rows.filter(r=>r.outlook==='Out of first').map(r=>r.id)),rows=rowsOf(scene)
  const groups=[]
  for(const e of stillIn(scene)){
    const r=rows.get(e.id),bit=open.map((i,k)=>r.picks?.[i]?(r.picks[i]==='home'?1<<k:0):null),mine=open.map((i,k)=>k).filter(k=>bit[k]!=null)
    // The endings as sets of this entry's own teams that won. A game it has no pick in can end either way: where that alone
    // decides whether it is first, no set of its teams says what it needs, and nothing is said.
    const wins=new Map();let hangs=false
    for(const mask of subsets(open.length)){
      let set=0;for(const k of mine)if((mask&1<<k)===bit[k])set|=1<<k
      const top=ends[mask].leaders.filter(x=>!out.has(x.id)),first=top.some(x=>x.id===e.id),had=wins.get(set)
      if(had&&had.first!==first)hangs=true
      wins.set(set,{first,alone:top.length===1&&(had?had.alone:true),shared:top.length>1&&(had?had.shared:true)})
    }
    const good=[...wins].filter(([,w])=>w.first).map(([s])=>s),least=good.filter(s=>!good.some(t=>t!==s&&inside(t,s)))
    if(hangs||!least.length)continue
    const hits=[...wins].filter(([s])=>least.some(t=>inside(t,s))).map(([,w])=>w)
    // Should an ending with more of its teams winning ever leave it out, nothing is said rather than something untrue.
    if(hits.some(w=>!w.first))continue
    const name=k=>{const g=race.games[open[k]].teams;return bit[k]?g[1]:g[0]},sets=least.sort((a,b)=>a-b).map(s=>mine.filter(k=>s&1<<k).map(name)).sort((a,b)=>a.length-b.length)
    const finish=hits.every(w=>w.alone)?'first':hits.every(w=>w.shared)?'level':'either',key=JSON.stringify([sets,finish]),same=groups.find(g=>g.key===key)
    if(same){same.names.push(e.name);same.ids.push(e.id)}else groups.push({key,names:[e.name],ids:[e.id],sets,finish,text:needText(sets)})
  }
  return groups
}
// "IND or JAX", "IND and JAX", "IND, or JAX and SEA", "IND and JAX or SEA", "two of IND, JAX and SEA": the few shapes that sets
// of at most three teams can have. '' : nothing is needed.
const shape=sets=>{
  if(!sets.length||!sets[0].length)return{kind:'none'}
  if(sets.length===1)return{kind:'all',teams:sets[0]}
  if(sets.every(s=>s.length===1))return{kind:'any',teams:sets.flat()}
  if(sets.length===2&&sets[0].length===1)return{kind:'or',one:sets[0][0],both:sets[1]}
  if(sets.length===2){const both=sets[0].find(t=>sets[1].includes(t));return{kind:'and',one:both,either:sets.map(s=>s.find(t=>t!==both))}}
  return{kind:'two',teams:[...new Set(sets.flat())]}
}
const orList=t=>t.length<3?t.join(' or '):t.slice(0,-1).join(', ')+' or '+t.at(-1)
export function needText(sets){
  const s=shape(sets)
  return s.kind==='none'?'':s.kind==='all'?listed(s.teams):s.kind==='any'?orList(s.teams):s.kind==='or'?s.one+', or '+listed(s.both):s.kind==='and'?s.one+' and '+orList(s.either):'two of '+listed(s.teams)
}
export function ifText(sets){
  const s=shape(sets)
  return s.kind==='none'?'Whatever happens':'If '+(s.kind==='all'?listed(s.teams)+(s.teams.length===1?' wins':s.teams.length===2?' both win':' all win'):s.kind==='any'?orList(s.teams)+' wins'
    :s.kind==='or'?s.one+' wins, or '+listed(s.both)+' both do':s.kind==='and'?s.one+' wins and so does '+orList(s.either):'two of '+listed(s.teams)+' win')
}
const FINISH={first:[' finishes first',' finish first'],level:[' finishes level for first',' finish level for first'],either:[' finishes first or level for first',' finish first or level for first']}
// The sentence or two under the field about the last games. they: every entry that is still in it needs the same, and the
// answer over the field has just named them.
function lastSays(scene,groups){
  if(!groups?.length||groups.length>2)return[]
  const alive=stillIn(scene).length,says=groups.map(g=>ifText(g.sets)+', '+(groups.length===1&&g.names.length>1&&g.names.length===alive?'they'+FINISH[g.finish][1]:is(g.names,...FINISH[g.finish]))+'.')
  const tb=scene.tiebreak
  if(groups.some(g=>g.finish!=='first')&&tb&&(tb.state==='live'||tb.state==='pre'))says.push('The closest guess at the '+tb.match+' total then decides.')
  return says
}

// ---- Who needs which team in the games on now or, between games, in the next ones to start. kind 'last': what the last games
// decide, above. all: the teams every entry still in it has. by: each entry's own, the entries with the same ones together.
export function needsOf(scene){
  const none={kind:'none',label:'',all:[],by:[],when:''}
  if(!scene?.model||!scene.current||scene.withheld)return none
  const alive=stillIn(scene);if(!alive.length)return none
  const last=lastGames(scene)
  if(last?.length)return{kind:'last',label:'',all:[],by:last.filter(g=>g.text).map(g=>({ids:g.ids,names:g.names,teams:[g.text]})),when:'',groups:last}
  const live=scene.games.filter(g=>g.state==='live'),soon=scene.games.filter(g=>g.state==='soon')
  const kick=soon.map(g=>Date.parse(g.kickoff)).filter(Number.isFinite).sort((a,b)=>a-b)[0]
  // The next window: the games that start within a quarter of an hour of the next kickoff.
  const games=live.length?live:Number.isFinite(kick)?soon.filter(g=>Math.abs(Date.parse(g.kickoff)-kick)<=15*60000):[]
  if(!games.length)return none
  const has=(g,e)=>g.need.away.includes(e.name)?g.away:g.need.home.includes(e.name)?g.home:'',all=[],mine=new Map(alive.map(e=>[e.id,[]]))
  for(const g of games){
    const teams=alive.map(e=>has(g,e))
    if(alive.length>1&&teams[0]&&teams.every(t=>t===teams[0]))all.push(teams[0])
    else alive.forEach((e,i)=>{if(teams[i])mine.get(e.id).push(teams[i])})
  }
  const by=[]
  for(const e of alive){const teams=mine.get(e.id);if(!teams.length)continue;const same=by.find(b=>b.teams.join()===teams.join());if(same){same.ids.push(e.id);same.names.push(e.name)}else by.push({ids:[e.id],names:[e.name],teams})}
  return{kind:live.length?'live':'next',label:all.length?allOf(alive.length)+' need':'',all,by,when:live.length||!Number.isFinite(kick)?'':whenWords(new Date(kick).toISOString())}
}

// ---- The answer itself: one short line, true of this moment and of no other.
export function answerOf(scene){
  const m=scene?.model;if(!m)return''
  const four=withPicks(scene),s=m.state,first=four.filter(e=>e.first).map(e=>e.name),shared=m.leaders.length>first.length||first.length>1
  if(!four.length)return'No picks this week.'
  if(s==='pre')return'Everyone starts level.'
  if(s==='waiting')return'No places yet.'
  if(s==='final'||s==='recorded')return first.length?first.length===1&&!shared?first[0]+' won it!':is(first)+' tied for first!':'Not this week.'
  if(s==='provisional')return first.length?is(first)+(shared?' tied for first':' first')+', not official yet.':'Not official yet.'
  if(s==='delayed')return m.unchecked?'This sheet is being checked.':'Scores are delayed.'
  if(m.hold)return'On hold for now.'
  if(!m.started)return'Everyone is level.'
  if(first.length)return is(first)+(shared?' tied for first':' in first')+' for now.'
  const rows=rowsOf(scene),of=set=>four.filter(e=>set.has(rows.get(e.id)?.outlook)).map(e=>e.name),can=of(CAN),level=of(LEVEL),unsure=of(new Set(['First undecided']))
  if(can.length)return(can.length===four.length&&can.length>2?allOf(can.length):listed(can))+' can still win it.'
  if(unsure.length)return'Too close to say for '+listed(unsure)+'.'
  if(level.length)return listed(level)+' can still tie for first.'
  return'Not this week.'
}
// What stands under the field in words: what the last games decide or, where that may not be said, why not.
export function footOf(scene,needs=needsOf(scene)){
  const m=scene?.model;if(!m)return[]
  if(needs.kind==='last')return lastSays(scene,needs.groups)
  if(m.state==='provisional')return['Every game is over. The result is not official yet.']
  if((m.state==='delayed'||m.hold)&&scene.withheld)return[scene.withheld.replace('What can still happen is not said','Who can still win isn’t shown')]
  return[]
}
// How the places on the field are to be read, said once on it. A sheet that could not be checked holds back what can still
// happen and nothing else: its scores are current, so its places are not "last known".
export function standsOf(scene){
  const m=scene?.model;if(!m)return''
  if(m.state==='delayed'&&m.unchecked)return scene.counts.live?'As it stands now':'So far'
  return m.state==='delayed'?'Last known':m.state==='provisional'?'Not official yet':m.state!=='live'?'':m.playing!==false?'As it stands now':'So far'
}

// ---- Everything the field draws, worked out once for a scene.
const bare=line=>line.replace(/ Official\.$/,'')
export function fieldView(scene){
  const m=scene?.model;if(!m)return null
  const over=m.state==='final'||m.state==='recorded',needs=needsOf(scene),rows=rowsOf(scene),live=m.state==='live'&&!m.hold&&scene.current&&!scene.withheld
  const balls=scene.four.map(e=>{const r=rows.get(e.id);return{id:e.id,name:e.name,none:e.none,back:e.none?null:m.started?r?.back??null:0,first:!!e.first,level:m.started&&!e.none&&!e.first&&r?.back===0,
    out:e.none||live&&m.started&&r?.outlook==='Out of first',place:e.none?'no picks':e.place,record:e.record,behind:e.behind}})
  const lead=scene.lead,first=!m.started||!lead?{small:'',name:'First place',record:'',count:0,mine:0}
    :{small:over?'Won week '+scene.week:m.state==='provisional'?'First, not official':'First place',name:lead.count===1?lead.names[0]:lead.mine===lead.count?listed(lead.names):lead.count+' tied',record:lead.record,count:lead.count,mine:lead.mine}
  if(over&&lead?.count>1)first.small='First in week '+scene.week
  // The words of the tour's stops are the race's own (field-track.js): first place, then the four, best first. How many can still
  // finish first is said with first place.
  const said=tourStops(m,scene.race?.games||[]),find=key=>said.find(s=>s.key===key),reach=find('reach'),stops=[]
  const top=find('first'),start=find('start'),state=find('state')
  if(state)stops.push({key:'state',id:null,name:state.name,fact:state.fact,line:state.line})
  // Before anything counts nobody is first: when it starts, or that all are level, is said over the whole field.
  if(!top&&start)stops.push({key:'start',id:null,name:start.name,fact:start.fact,line:bare(start.line)+(reach?' '+reach.fact+' can still finish first.':'')})
  if(top)stops.push({key:'first',id:null,name:top.name,fact:top.fact,line:bare(top.line)+(reach?' '+reach.fact+' can still finish first.':'')})
  for(const b of balls){
    const s=find('entry:'+b.id)
    if(s)stops.push({key:s.key,id:b.id,name:s.name,fact:s.fact,line:bare(s.line)})
    // Before kickoff nobody has a place: then it is the team it has in the first games, and its tiebreak guess.
    else if(m.state==='pre'&&!b.none){
      const teams=[...needs.all,...(needs.by.find(x=>x.ids.includes(b.id))?.teams||[])],guess=scene.four.find(e=>e.id===b.id)?.guess
      stops.push({key:'entry:'+b.id,id:b.id,name:b.name,fact:teams.length&&teams.length<4?'Needs '+listed(teams):'Level',line:[needs.when?'Kickoff '+needs.when+'.':'',guess!=null?'Tiebreak guess '+guess+'.':''].filter(Boolean).join(' ')})
    }
  }
  // The strip under the field: the games on now, or the next ones to start. bright: a team somebody still in it needs.
  const alive=new Set(stillIn(scene).map(e=>e.name)),bright=names=>names.some(n=>alive.has(n)),playing=scene.games.filter(g=>g.state==='live'),next=needs.kind==='next'?scene.games.filter(g=>g.state==='soon'&&whenWords(g.kickoff)===needs.when):[]
  const strip=(playing.length?playing:next).map(g=>({index:g.index,away:g.away,home:g.home,as:g.state==='live'?g.awayScore:null,hs:g.state==='live'?g.homeScore:null,clock:g.state==='live'?g.clock:g.when,bright:{away:bright(g.need.away),home:bright(g.need.home)},tiebreak:g.tiebreak}))
  return{key:scene.key,state:m.state,started:m.started,over,playing:playing.length>0&&scene.current,answer:answerOf(scene),stands:standsOf(scene),first,balls,needs,strip,games:scene.games.map(g=>({index:g.index,away:g.away,home:g.home,as:g.awayScore,hs:g.homeScore,state:g.state,clock:g.clock})),stripLabel:playing.length?'':next.length?'Next':'',foot:footOf(scene,needs),stops}
}

// ---- What happened between two pictures of the same week, as a stop's three words, or null: a team that scored, or a game that
// ended. A score that went down is a correction and is not told as a play. With more than two at once only their number is said.
export function newsOf(was,now){
  if(!was||!now||was.key!==now.key)return null
  const news=[]
  for(const g of now.games){
    const b=was.games.find(x=>x.index===g.index);if(!b||b.state!=='live')continue
    const both=g.away+' '+g.as+', '+g.home+' '+g.hs
    if(g.state==='final'||g.state==='tie')news.push({index:g.index,name:'Final',fact:g.as===g.hs?'No winner':(g.as>g.hs?g.away:g.home)+' wins',line:both,team:g.as>g.hs?g.away:g.home})
    else if(g.state==='live'&&(g.as>b.as||g.hs>b.hs)&&g.as>=b.as&&g.hs>=b.hs){
      const teams=[g.as>b.as?g.away:'',g.hs>b.hs?g.home:''].filter(Boolean)
      news.push({index:g.index,name:g.clock,fact:listed(teams)+(teams.length>1?' score':' scores'),line:both,team:teams.length===1?teams[0]:''})
    }
  }
  if(!news.length)return null
  const games=news.map(n=>({index:n.index,team:n.team}))
  return news.length===1?{...news[0],games}:news.length===2?{name:'Two games',fact:news.map(n=>n.fact.split(' ')[0]==='No'?'a tie':n.fact).join(', '),line:news.map(n=>n.line).join(' · '),games}
    :{name:'Scores',fact:news.length+' games',line:'New scores in '+news.length+' games.',games}
}
