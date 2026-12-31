// The full-field board: one event from weekly-app.js, one pure projection, one drawing. Nothing here grades, ranks or records an
// official result, and nothing is sent anywhere. The drawing is the race on Standings, the same race small on Home and the list
// of every entry (field-board.js). The same projection, with the engine's other answers, is the scene every screen reads
// (scene.js): it is built here after each answer and told with one event, poolcenter:scene, when its content changed.
import {fieldRace} from './field-race.js?v=2'
import {fieldBoard} from './field-board.js?v=4'
import {raceGames} from './field-track.js?v=2'
import {buildScene,FRESH} from './scene.js?v=2'
import {scoreChannel} from './score-channel.js?v=1'
// The public score channel both pool apps can share. It has no address in this release, so no connection is ever opened and the
// board follows the protected score feed alone. An address that cannot be used is the same as none: the board never waits for it.
const SCORE_CHANNEL_URL=''
const mount=id=>document.getElementById(id)
// A page without the race's places (a test page, an old cached page) still gets the scene.
const render=mount('standRace')&&mount('everyEntry')?fieldBoard({race:mount('standRace'),list:mount('everyEntry'),home:mount('homeRace'),group:'Your four'}):()=>{}
let pool=null,shared=null,slate='',leave=()=>{},expiry,scene=null,sceneExpiry

// The channel is told which public games to match and nothing else, and only while one is left to decide. A published week keeps
// no kickoff time, so none is compared.
function follow(){
  const next=pool?.games.some(g=>!g.final&&!g.void)?JSON.stringify([pool.season,pool.week,pool.games.map(g=>g.teams)]):''
  if(next===slate)return
  leave();slate=next;shared=null;leave=()=>{}
  if(!next)return
  try{
    leave=scoreChannel({url:SCORE_CHANNEL_URL,season:pool.season,week:pool.week,
      slate:pool.games.map((g,id)=>({id,away:g.teams[0],home:g.teams[1],kickoff:null})),
      receive:event=>{shared=event;draw()}})
  }catch(error){console.warn('The shared score channel is not used:',error?.message??error)}
}
// What the pool has settled stands: a void, a game on hold and a final of the protected feed. For the rest the channel says what is
// being played, and its own finals stay provisional until the protected feed confirms them. A game it has no score for keeps the
// one a current protected feed gives it; with neither, a halted game holds the paths to first.
function overlay(facts,fed){
  const said=new Map(facts.rows.map(r=>[r.id,r]))
  let held=false
  const games=pool.games.map((g,i)=>{
    const r=said.get(i),live=r.status==='live'||r.status==='final'
    if(g.void||g.hold||g.final||!live&&fed&&g.live)return g
    held||=r.status==='halted'
    return {...g,home:r.homeScore,away:r.awayScore,live}
  })
  return {games,stamp:facts.fetchedAt,hold:pool.hold||(held?'game on hold':'')}
}
function draw(){
  clearTimeout(expiry)
  if(!pool){render(null);publish(null,null);return}
  const facts=shared?.data,left=pool.fed?Date.parse(pool.stamp)+FRESH-Date.now():0,fed=left>0
  // Old before anything is drawn from it, whichever source it came from.
  if(fed)expiry=setTimeout(draw,left)
  // The channel while it is current; otherwise whichever source spoke last.
  const channel=facts&&(!shared.stale||!fed&&!(Date.parse(facts.fetchedAt)<=Date.parse(pool.stamp)))
  // known: whether the source that is drawn says how every game stands now. With neither, nothing is said about what has started.
  const race=channel?{...pool,...overlay(facts,fed),delayed:!pool.settled||shared.stale,known:!shared.stale}:{...pool,delayed:!pool.settled||!fed,known:fed}
  const model=fieldRace(race)
  // Paths to first are withheld for two reasons the race must not confuse: scores that are old, and scores that are current
  // on a sheet or rulings that could not be checked. The second is said as what it is, never as "scores are delayed".
  if(model&&!pool.settled&&(channel?!shared.stale:fed))model.unchecked=true
  // Between two windows of games the week is under way and nothing is being played: then no word on the page says live.
  if(model)model.playing=race.games.some(g=>!!g.live&&!g.final&&!g.void)
  // Before the first game the sentence under the race says when it starts (field-track.js works that out of the games).
  render(model,{games:race.games,whatIf:what(race),kick:model?.state==='pre'?raceGames(model,race.games).kick:''})
  publish(race,model)
}
// The scene: the engine's answers and this projection as what the screens say. The engine answers each question at once and
// from the state it has just drawn, so nothing is fetched or graded for it. It is told only when what a screen shows changed;
// a screen that starts late asks. Scores that stop arriving make it old by the clock alone, so it is looked at again then.
const ask=(type,detail)=>{document.dispatchEvent(new CustomEvent(type,{detail}));return detail}
function publish(race,model){
  clearTimeout(sceneExpiry)
  if(typeof document.dispatchEvent!=='function')return
  let next=scene
  try{
    next=buildScene({field:pool,race,model,picks:ask('poolcenter:picks',{contest:'pickem',snapshot:null}).snapshot,share:ask('poolcenter:share',{contest:'pickem',snapshot:null}).snapshot,
      season:ask('poolcenter:season',{op:'state',result:null}).result,rules:ask('poolcenter:rules',{contest:'pickem',snapshot:null}).snapshot,page:ask('poolcenter:page',{page:null}).page,
      paused:document.body?.dataset?.view==='survivor',now:Date.now()},scene)
  }catch(error){console.warn('The scene could not be built:',error?.message??error);next=null}
  const left=next?.stamp?Date.parse(next.stamp)+FRESH-Date.now():0
  if(left>0)sceneExpiry=setTimeout(draw,left+50)
  if(next===scene)return
  scene=next;document.dispatchEvent(new CustomEvent('poolcenter:scene',{detail:scene}))
}
document.addEventListener('poolcenter:scene-ask',event=>{if(event?.detail)event.detail.scene=scene})
// Survivor taking the page, or giving it back, changes what the status line says and nothing else.
document.addEventListener('poolcenter:viewchange',({detail})=>{if(detail?.view==='survivor'||detail?.previous==='survivor')draw()})
// "And if this game ended that way?" is the same projection asked again: the same entries and games with that one game over and
// won by that side, every other game as it stands. Only places and wins behind are read from the answer, so its paths to first
// are left out. The tiebreak game's own result is asked without its total, which nobody can know: equal records then share a
// place. Nothing is asked of a game that is over, void or on hold, or while paths to first are withheld (old scores, a hold).
function what(race){
  if(race.delayed||race.hold)return null
  return(i,side)=>{
    const g=race.games[i]
    if(!g||g.final||g.void||g.hold||side!=='home'&&side!=='away')return null
    return fieldRace({...race,paths:false,designated:i===race.designated?-1:race.designated,
      games:race.games.map((x,j)=>j===i?{...x,live:false,final:true,home:Number(side==='home'),away:Number(side==='away')}:x)})
  }
}
document.addEventListener('poolcenter:field',({detail})=>{pool=detail;follow();draw()})
