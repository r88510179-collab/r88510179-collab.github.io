// The full-field board: one event from weekly-app.js, one pure projection, one drawing. Nothing here grades, ranks or records an
// official result, and nothing is sent anywhere.
import {fieldRace} from './field-race.js?v=2'
import {fieldBoard} from './field-board.js?v=2'
import {scoreChannel} from './score-channel.js?v=1'
// The public score channel both pool apps can share. It has no address in this release, so no connection is ever opened and the
// board follows the protected score feed alone. An address that cannot be used is the same as none: the board never waits for it.
const SCORE_CHANNEL_URL=''
const FRESH=30000
const render=fieldBoard(document.getElementById('overallField'),document.getElementById('overallLead'),'Group')
let pool=null,shared=null,slate='',leave=()=>{},expiry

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
  if(!pool)return render(null)
  const facts=shared?.data,left=pool.fed?Date.parse(pool.stamp)+FRESH-Date.now():0,fed=left>0
  // Old before anything is drawn from it, whichever source it came from.
  if(fed)expiry=setTimeout(draw,left)
  // The channel while it is current; otherwise whichever source spoke last.
  const channel=facts&&(!shared.stale||!fed&&!(Date.parse(facts.fetchedAt)<=Date.parse(pool.stamp)))
  render(fieldRace(channel?{...pool,...overlay(facts,fed),delayed:!pool.settled||shared.stale}:{...pool,delayed:!pool.settled||!fed}))
}
document.addEventListener('poolcenter:field',({detail})=>{pool=detail;follow();draw()})
