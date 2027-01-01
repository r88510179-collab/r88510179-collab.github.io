// Home: the football field with the answer over it (answer.js works it out, football-field.js draws it), and the ways on. Your
// four as a list, who to root for in full and what's next are off until somebody turns them on (home-dashboard.js).
// What each part says in each state of a week is worked out by the pure functions here from the scene (scene.js); the
// part at the end writes it into the page, in place, and only while Home is on screen.
import {el,set,show,cls,attr,keyed,fourList,gameBlock,fillGame,rowFact,screen,bootFailed} from './parts.js?v=2'
import {fieldView} from './answer.js?v=1'
import {footballField} from './football-field.js?v=1'
import {whatIfFact,WAYS_MAX} from './screen-standings.js?v=3'
import {listed,whenWords,seasonLead} from './scene.js?v=3'

const many=(n,one,more=one+'s')=>n+' '+(n===1?one:more)
const NUMBERS=['no','one','two','three','four','five','six','seven','eight','nine']
const count=n=>NUMBERS[n]??String(n)
const firstKick=games=>games.map(g=>g.kickoff).filter(k=>Number.isFinite(Date.parse(k))).sort((a,b)=>Date.parse(a)-Date.parse(b))[0]||null
export const ROOT_MAX=3

// The fact at the right of Your four's head: what the places are made of right now.
export function fourFact(scene){
  if(!scene||scene.status.kind==='waiting')return''
  // Nothing can be counted yet: the scores or the pool's rulings could not be read since the page opened, so nothing is known
  // from before either. A week that has not started is known to be one, with the rulings read or not.
  if(scene.model?.state==='waiting')return'no places yet'
  if(scene.model?.state==='pre')return'not started'
  if(!scene.current)return'last known'
  if(!scene.model)return scene.counts.done?'final games only':''
  const s=scene.model.state
  return s==='final'||s==='recorded'?'final':s==='provisional'?'not official yet':s==='delayed'?(scene.model.unchecked?'sheet not checked':'last known'):scene.model.playing!==false||scene.model.hold?'as it stands now':'so far'
}
// Who to root for. Games being played come first, large enough to read across a room. Between games it is the next ones your
// four disagree on, short. After the last final it is how the week ended. A game that is waiting (on hold, not checked) is
// shown as that and never as live; with old scores nothing is.
export function rootPlan(scene){
  if(!scene)return{fact:'',headline:'',says:[],games:[],old:false}
  const old=!scene.current,g=scene.games,live=g.filter(x=>x.state==='live'),soon=g.filter(x=>x.state==='soon'),waiting=g.filter(x=>x.state==='held'||x.state==='stopped')
  const says=[]
  // With the rulings out of reach every game is on hold: one sentence, and not a page of games nobody can root in.
  if(scene.status.kind==='held'&&!live.length&&waiting.length>ROOT_MAX)return{fact:'on hold',headline:'',says:['The pool’s rulings can’t be read right now, so no game counts for anybody yet. Games has the scores.'],games:[],old}
  if(live.length||waiting.length){
    if(old&&live.length)says.push('Scores are not current, so these are the last known and nothing is shown as live.')
    return{fact:old?'last known':live.length?many(live.length,'game')+' on':many(waiting.length,'game')+' waiting',headline:'',says,games:[...live,...waiting],old}
  }
  if(soon.length){
    const kick=firstKick(soon),at=kick?Date.parse(kick):NaN
    // The next window: the games that start with the next kickoff (within the same quarter hour).
    const next=Number.isFinite(at)?soon.filter(x=>Math.abs(Date.parse(x.kickoff)-at)<=15*60000):soon
    const split=next.filter(x=>x.need.away.length&&x.need.home.length),shown=split.slice(0,ROOT_MAX)
    if(!split.length)says.push(scene.four.every(e=>e.none)?'None of your four has picks this week.':next.length===1?'Your four are on the same side in the next game.':'Your four are on the same side in the next '+count(next.length)+' games.')
    else if(split.length>shown.length)says.push('And '+many(split.length-shown.length,'more game')+' at that time where your four differ. Games has them all.')
    return{fact:scene.status.kind==='noscores'?'scores not loaded':kick?'next: '+whenWords(kick):'to come',headline:'',says,games:shown,old:false}
  }
  // Every game is over (or called off).
  const lead=scene.lead,ours=scene.four.filter(e=>e.first).map(e=>e.name),official=!scene.model||scene.model.state==='final'||scene.model.state==='recorded'
  if(lead)says.push(lead.count===1?lead.names[0]+' finished first at '+lead.record+'.':lead.says+' at '+lead.record+'.')
  const best=scene.four.find(e=>!e.none&&e.place)
  if(best&&!best.first)says.push('Your best: '+listed(scene.four.filter(e=>!e.none&&e.place===best.place&&e.record===best.record).map(e=>e.name))+', '+best.place+(best.record?' at '+best.record:'')+'.')
  if(!official)says.push('This is not official yet.')
  if(!says.length)says.push('Every game is over.')
  return{fact:g.length===1?'over':'all '+g.length+' over',headline:ours.length&&official?listed(ours)+' finished first':'',says,games:[],old:false,over:true}
}

// What's next: the week as a row of squares (done, on now, waiting, to come), and in a sentence or two what is left and how a
// tie on wins is settled.
export function nextPlan(scene){
  if(!scene)return{squares:[],count:'',says:[]}
  const g=scene.games,c=scene.counts,says=[],soon=g.filter(x=>x.state==='soon'),kick=firstKick(soon),blind=scene.status.kind==='noscores'
  if(blind)says.push('Scores could not be loaded yet, so this can’t say which games are over.')
  else if(c.done===c.total)says.push('Every game is over.')
  else if(c.live&&!c.soon&&!c.waiting)says.push(c.live===1?'The last game finishes the week.':'The last '+count(c.live)+' games finish the week.')
  else if(!c.done&&!c.live&&c.soon===c.total)says.push((c.total===1?'The game is':'All '+c.total+' games are')+' still to come.'+(kick?' First game: '+whenWords(kick)+'.':''))
  else{
    if(c.soon)says.push(many(c.soon,'game')+(c.soon===1?' is':' are')+' still to come'+(kick?', next '+whenWords(kick):'')+'.')
    if(c.waiting)says.push(many(c.waiting,'game')+(c.waiting===1?' is':' are')+' waiting and '+(c.waiting===1?'counts':'count')+' for nobody yet.')
  }
  const tb=scene.tiebreak
  if(tb)says.push(tb.state==='void'?tb.says[0]:'A tie on wins goes to the closest guess at the '+tb.match+' total'+(tb.state==='live'&&tb.total!=null?': '+many(tb.total,'point')+' so far.':tb.state==='final'&&tb.total!=null?', which was '+tb.total+'.':'.'))
  return{squares:g.map(x=>x.state==='live'&&scene.current?'live':x.state==='final'||x.state==='tie'||x.state==='void'?'done':x.state==='soon'?'soon':'waiting'),count:blind?'':c.done+' of '+c.total+' done',says}
}

// ---- The page part.
function boot(){
  const $=id=>document.getElementById(id)
  if(!$('homeFour'))return
  // The tabs stand over the foot of the screen on a phone: the field asks where they are for its height and its camera.
  const field=footballField(document,{covers:()=>[document.querySelector('.bottom-nav')]});$('homeField').append(field.root)
  let summary=null
  const seasonRow=()=>rowFact(document.querySelector('[data-row="home-season"]'),{right:seasonLead(summary)})
  document.addEventListener('poolcenter:seasonrecord',event=>{summary=event.detail??null;seasonRow()})
  const asked={summary:null};document.dispatchEvent(new CustomEvent('poolcenter:seasonrecord-ask',{detail:asked}));summary=asked.summary
  screen('home',scene=>{
    // The field with its answer, or one sentence that says why there is none. Then the four stand under it as a list,
    // whatever Customize Home says of them, so that Home is never empty.
    const bare=!!scene&&!scene.model
    field.draw(fieldView(scene))
    set($('homeWait'),bare?scene.withheld:!scene&&bootFailed()?'The field appears here once the week can be loaded.':'');show($('homeWait'),!!$('homeWait').textContent)
    attr($('dashSections'),'data-bare',bare?'':null)
    // Your four.
    set($('homeFourFact'),fourFact(scene))
    if(scene)fourList($('homeFour'),scene)
    show($('homeFourWait'),!scene)
    // Who to root for.
    const root=rootPlan(scene)
    set($('homeRootTitle'),root.over?'How it ended':'Who to root for');set($('homeRootFact'),root.fact)
    set($('homeRootHead'),root.headline);show($('homeRootHead'),!!root.headline)
    keyed($('homeRoot'),root.games,g=>g.index,()=>gameBlock(),(node,g)=>fillGame(node,g,{old:root.old}))
    keyed($('homeRootSays'),root.says,(s,i)=>i,()=>el('p'),(p,s)=>set(p,s))
    // The one sentence about the last games, and the way to try the others.
    const best=scene&&scene.open.length?scene.best():null,why=scene&&scene.open.length&&scene.model&&scene.withheld&&scene.counts.done+scene.counts.live>0?scene.withheld:''
    set($('homeBestText'),best?best.text:why);show($('homeBest'),!!(best||why));show($('homeBestLink'),!!best)
    cls($('homeBest'),'is-quiet',!best)
    // What's next.
    const next=nextPlan(scene)
    keyed($('homeNextBar'),next.squares,(s,i)=>i,()=>el('i'),(node,s)=>attr(node,'data-state',s))
    set($('homeNextCount'),next.count)
    keyed($('homeNextSays'),next.says,(s,i)=>i,()=>el('p'),(p,s)=>set(p,s))
    attr($('homeNextBar'),'aria-label',next.count)
    // The ways on. What if stands here while the last games can still end in a few ways.
    const ways=scene?.open.length<=WAYS_MAX&&!scene.withheld?whatIfFact(scene):'',row=document.querySelector('[data-row="home-whatif"]')
    show(row,!!ways);rowFact(row,{right:ways})
    seasonRow()
    rowFact(document.querySelector('[data-row="home-alerts"]'),{right:scene?.sheet.news||''})
    rowFact(document.querySelector('[data-row="home-survivor"]'),{right:document.body.dataset.survivorArchived==='true'?'Over for your group':''})
  })
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot()
