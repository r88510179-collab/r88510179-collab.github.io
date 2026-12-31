// The adapter between the page, the shared score channel and the full-field board. weekly-field.js is loaded as shipped; only the
// board is replaced by one that keeps what it was given, and, for the tests of the channel, only the empty address by a synthetic one.
import test,{mock} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const read=path=>readFileSync(new URL('./'+path,import.meta.url),'utf8')
const source=read('weekly-field.js'), ADDRESS="const SCORE_CHANNEL_URL=''", SECOND=1000, now=Date.parse('2026-12-14T03:30:00Z')
const iso=n=>new Date(n).toISOString()
const once=(text,from,to)=>{assert.equal(text.split(from).length,2,from);return text.replace(from,()=>to)}

// A published week as weekly-app.js hands it over: Sunday's game final, Monday's in play and designated.
const A=[14,20],B=[20,24]
const pool=(change={},games=[{},{}])=>({key:'2026-13-1',season:2026,week:13,stamp:iso(Date.now()),settled:true,fed:true,hold:'',losses:true,designated:1,
  games:[{teams:['BUF','MIA'],away:A[0],home:A[1],live:false,final:true,void:false,hold:false,...games[0]},
    {teams:['JAX','TEN'],away:B[0],home:B[1],live:true,final:false,void:undefined,hold:false,...games[1]}],
  entries:[['PRIVATE-ONE',44],['PRIVATE-TWO',47],['PRIVATE-THREE',46]].map(([name,guess],id)=>({id,mine:id===0,name,guess,picks:['home','home']})),...change})
const row=(away,home,status,awayScore=null,homeScore=null)=>({id:`2026_13_${away}_${home}`,eventId:1,away,home,kickoff:iso(now-3*3600*SECOND),
  updated:now,status,awayScore,homeScore,review:false})
const packet=(b=row('JAX','TEN','live',20,27),a=row('BUF','MIA','final',14,20))=>({source:'balldontlie',season:2026,week:13,
  fetchedAt:iso(Date.now()),sentAt:iso(Date.now()),rows:[b,a]})
let instance=0
async function page(t,address){
  mock.timers.enable({apis:['setTimeout','Date'],now});t.after(()=>mock.timers.reset())
  const drawn=[],extras=[],sockets=[],listeners={}
  globalThis.keep=(model,extra)=>{drawn.push(model);extras.push(extra)}
  globalThis.document={visibilityState:'visible',getElementById:id=>id,addEventListener:(n,f)=>(listeners[n]||=[]).push(f),removeEventListener(){}}
  globalThis.WebSocket=class{constructor(...args){this.args=args;sockets.push(this)} send(){assert.fail('the page sent something')} close(){this.closed=true}}
  // The board is given the place for the race, the place for the list, the place on Home for the small race and the group's word.
  let text=once(source,"import {fieldBoard} from './field-board.js?v=3'",'const fieldBoard=at=>(globalThis.mounts=at,globalThis.keep)')
  for(const file of ['./field-race.js?v=2','./score-channel.js?v=1','./field-track.js?v=2','./scene.js?v=1'])text=once(text,`'${file}'`,`'${new URL(file,import.meta.url)}'`)
  if(address)text=once(text,ADDRESS,`const SCORE_CHANNEL_URL='${address}'`)
  await import('data:text/javascript,'+encodeURIComponent(text+'\n//'+ ++instance))
  return {drawn,extras,sockets,wait:ms=>mock.timers.tick(ms),last:()=>drawn.at(-1),beside:()=>extras.at(-1),
    say:detail=>{for(const f of listeners['poolcenter:field'])f({detail})},
    push:value=>sockets.at(-1).onmessage?.({data:JSON.stringify(value)})}
}
const order=m=>m.rows.map(r=>`${r.rank??'-'} ${r.name.slice(8)} ${r.diff??'-'}`).join(', ')
const CHANNEL='wss://scores.invalid/scores'

test('as shipped nothing connects: the board follows the protected feed, and says so when it is old',async t=>{
  assert(source.includes(ADDRESS+'\n'),'the switch is off')
  const p=await page(t)
  p.say(pool());assert.equal(order(p.last()),'1 ONE 0, 2 THREE 2, 3 TWO 3');assert.equal(p.last().total,44)
  assert.equal(p.last().mode,'Live projection');assert.match(p.last().rows[0].outlook,/^Can finish first$/)
  p.wait(20*SECOND);p.say(pool({},[{},{home:27}]))
  assert.equal(order(p.last()),'1 TWO 0, 2 THREE 1, 3 ONE 3');assert.equal(p.last().total,47)
  const n=p.drawn.length;p.wait(30*SECOND-1);assert.equal(p.drawn.length,n);p.wait(1)
  assert.equal(p.last().mode,'Delayed · last known');assert.equal(p.last().rows[0].outlook,'First undecided')
  assert.equal(order(p.last()),'1 TWO 0, 2 THREE 1, 3 ONE 3','the last known places stay')
  p.say(null);assert.equal(p.last(),null);p.wait(3600*SECOND)
  assert.equal(p.sockets.length,0)
})
test('unverified rules, a failed feed, a game on hold and a void each say what is wrong',async t=>{
  const p=await page(t)
  for(const [change,games,mode] of [[{settled:false},undefined,'Delayed · last known'],[{fed:false},undefined,'Delayed · last known'],[{stamp:null},undefined,'Delayed · last known'],
    [{hold:'game on hold'},[{},{live:false,hold:true}],'Live projection · game on hold']]){
    p.say(pool(change,games));assert.equal(p.last().mode,mode);assert.equal(p.last().rows[0].outlook,'First undecided')
  }
  assert.deepEqual([p.last().total,p.last().rows.map(r=>r.w)],[null,[1,1,1]],'a game on hold counts for nobody')
  p.say(pool({},[{},{live:false,final:true,void:true,home:null,away:null}]))
  assert.deepEqual([p.last().total,p.last().leaders.length,p.last().rows[0].outlook,p.last().mode],[null,3,'First on results','Final results'],'a void designated game leaves the tie shared')
  p.say(pool({settled:false},[{},{live:false,final:true}]));assert.equal(p.last().mode,'Delayed · last known','finals under rulings that cannot be read are not the result yet')
})
test('whether the scores at hand say how the games stand now is handed on, so a week is never said not to have started when nobody knows',async t=>{
  const quiet={live:false,final:false,home:null,away:null},p=await page(t),now=(change,games)=>{p.say(pool(change,games));return[p.last().state,p.last().known,p.last().hold]}
  assert.deepEqual(now({},[quiet,quiet]),['pre',true,''],'before the first kickoff, with scores that were read')
  assert.deepEqual(now({fed:false},[quiet,quiet]),['waiting',false,''],'the scores cannot be read on opening')
  assert.deepEqual(now({settled:false,hold:'rulings unavailable'},[{...quiet,hold:true},{...quiet,hold:true}]),['pre',true,'rulings unavailable'],'the rulings cannot be read, and no game has begun')
  assert.deepEqual(now({settled:false,hold:'rulings unavailable'},[{...quiet,hold:true,begun:true},{...quiet,hold:true}]),['waiting',true,'rulings unavailable'],'the rulings cannot be read, and one has')
  assert.deepEqual(now({fed:false}),['delayed',false,''],'old scores that count are still the last known places')
})
test('whether a game is being played is handed on with the model, so that a week between two windows of games is never called live',async t=>{
  const quiet={live:false,final:false,home:null,away:null},p=await page(t),playing=(change,games)=>{p.say(pool(change,games));return[p.last().state,p.last().playing]}
  assert.deepEqual(playing(),['live',true],'Monday\u2019s game is on');assert.deepEqual(playing({},[{},quiet]),['live',false],'Sunday is over and Monday has not begun')
  assert.deepEqual(playing({},[{},{live:false,final:true}]),['final',false]);assert.deepEqual(playing({},[quiet,quiet]),['pre',false])
  // A final or a void that still carries the feed's live mark is not being played.
  assert.deepEqual(playing({},[{live:true},quiet]),['live',false]);assert.deepEqual(playing({},[{},{void:true,home:null,away:null}])[1],false)
  // A score that is not one leaves no model to draw, and nothing to say this of.
  p.say(pool({},[{},{home:null}]));assert.equal(p.last(),null);p.say(null);assert.equal(p.last(),null)
})
test('with the score channel on, it is the channel that says whether the games are known',async t=>{
  const p=await page(t,CHANNEL),facts=()=>[p.last().state,p.last().known]
  p.say(pool());p.push(packet());assert.deepEqual(facts(),['live',true])
  p.wait(10*60*SECOND);p.say(pool());assert.deepEqual(facts(),['live',true],'a quiet channel leaves it to a feed that is current')
  p.say(pool({fed:false}));assert.deepEqual(facts(),['delayed',false],'and with neither nobody knows')
  p.say(pool({fed:false,stamp:iso(now-3600*SECOND)}));assert.deepEqual([facts(),p.last().total],[['delayed',false],47],'nor when it is the quiet channel that is drawn, as the later of the two')
})
test('switched on, 44 to 47 arrives with no refresh, and the address is all the service is told',async t=>{
  const p=await page(t,CHANNEL)
  p.say(pool());assert.deepEqual(p.sockets.map(s=>s.args),[[CHANNEL]])
  p.push(packet(row('JAX','TEN','live',20,24)));assert.equal(order(p.last()),'1 ONE 0, 2 THREE 2, 3 TWO 3')
  p.push(packet());assert.equal(order(p.last()),'1 TWO 0, 2 THREE 1, 3 ONE 3')
  p.say(pool());assert.equal(p.last().total,47,'a slower read of the feed does not take it back');assert.equal(p.sockets.length,1)
})
test('the pool and the protected feed have the last word',async t=>{
  const p=await page(t,CHANNEL),fixed=()=>p.last().rows[0].fixed
  p.say(pool());p.push(packet(row('JAX','TEN','final',20,27),row('BUF','MIA','live',30,0)))
  assert.equal(fixed(),1,'its final is provisional, and a verified final is not reopened');assert.equal(p.last().total,47)
  assert.equal(p.last().mode,'Live projection')
  p.say(pool({hold:'game on hold'},[{},{live:false,hold:true}]));assert.deepEqual([p.last().total,p.last().mode],[null,'Live projection · game on hold'])
  p.say(pool({},[{},{live:false,final:true,void:true,home:null,away:null}]));assert.deepEqual([p.last().total,p.last().rows[0].outlook],[null,'First on results'])
  p.say(pool({settled:false}));assert.equal(p.last().mode,'Delayed · last known','scores are current, the rules are not')
})
test('a game the channel cannot vouch for keeps a current feed’s score, and is held without one',async t=>{
  for(const status of ['halted','upcoming']){
    const p=await page(t,CHANNEL)
    p.say(pool());p.push(packet(row('JAX','TEN',status)))
    assert.deepEqual([p.last().total,p.last().mode],[44,'Live projection'],status)
    p.say(pool({fed:false}));assert.equal(p.last().total,null)
    assert.equal(p.last().mode,status==='halted'?'Live projection · game on hold':'Live projection')
    p.say(null);mock.timers.reset()
  }
})
test('a current feed carries on when the channel falls silent, and the later of two old sources is the last known',async t=>{
  const p=await page(t,CHANNEL)
  p.say(pool());p.push(packet())
  p.wait(80*SECOND);p.say(pool({},[{},{home:31}]));assert.equal(p.last().total,47,'one source at a time');p.wait(10*SECOND)
  assert.deepEqual([p.last().total,p.last().mode],[51,'Live projection'],'the channel is stale, the feed is not')
  p.wait(20*SECOND);assert.deepEqual([p.last().total,p.last().mode],[51,'Delayed · last known'])
  p.say(pool({fed:false,stamp:null}));assert.deepEqual([p.last().total,p.last().mode],[47,'Delayed · last known'],'with no feed at all, what the channel last said')
})
test('one connection for the week on show; another week, a finished one or none lets it go',async t=>{
  const p=await page(t,CHANNEL),open=()=>p.sockets.filter(s=>!s.closed).length
  p.say(pool());p.say(pool({key:'2026-13-2'}));assert.deepEqual([p.sockets.length,open()],[1,1],'a new revision of the same games')
  p.push(packet());p.say(pool({week:12}));assert.deepEqual([p.sockets.length,open()],[2,1]);assert.equal(p.last().total,44,'nothing is carried over')
  p.push(packet());assert.equal(p.last().total,44,'another week’s scores are not shown');assert.equal(open(),0)
  p.say(pool());assert.equal(open(),1)
  p.say(pool({},[{},{live:false,final:true}]));assert.equal(open(),0);assert.equal(p.last().mode,'Final results');p.wait(24*3600*SECOND);assert.equal(p.sockets.length,3,'a finished week asks for nothing')
  p.say(pool());assert.equal(open(),1);p.say(null);assert.equal(open(),0);p.wait(24*3600*SECOND);assert.equal(open(),0)
})
test('an address that cannot be used is the same as none: the board follows the feed and nothing connects',async t=>{
  const warned=t.mock.method(console,'warn',()=>{})
  for(const address of ['not an address','http://scores.invalid/x','wss://scores.invalid/scores?key=1']){
    const p=await page(t,address)
    p.say(pool());assert.equal(order(p.last()),'1 ONE 0, 2 THREE 2, 3 TWO 3',address);assert.equal(p.last().mode,'Live projection')
    p.say(pool({},[{},{home:27}]));assert.equal(p.last().total,47,`${address}: the next refresh is drawn too`)
    assert.equal(p.sockets.length,0);p.say(null);mock.timers.reset()
  }
  assert.equal(warned.mock.callCount(),3,'said once for each week, not at every refresh')
})
test('beside the race the board is handed the games as they stand and one question: the same projection with one game over',async t=>{
  const {fieldRace}=await import('./field-race.js')
  const p=await page(t);assert.deepEqual(globalThis.mounts,{race:'standRace',list:'everyEntry',home:'homeRace',group:'Your four'})
  // The designated game is being played at 20 to 24; the first game is final. Three entries, with different sides in the live game.
  const entries=[['A',44,['home','home']],['B',47,['home','away']],['C',46,['away','home']]].map(([name,guess,picks],id)=>({id,mine:id<2,name,guess,picks}))
  const week=pool({entries});p.say(week)
  const {games,whatIf}=p.beside();assert.deepEqual(games,week.games,'the games the race was made from, untouched');assert.equal(typeof whatIf,'function')
  const places=m=>m.rows.map(r=>[r.name,r.rank,r.w,r.l,r.back,r.diff]).sort()
  // Each answer is fieldRace itself on that one change, with every other game as it stands: nothing is ranked a second way.
  for(const [i,side] of [[1,'home'],[1,'away']]){
    const after=whatIf(i,side),direct=fieldRace({...week,delayed:false,paths:false,designated:-1,games:week.games.map((g,j)=>j===i?{...g,live:false,final:true,home:+(side==='home'),away:+(side==='away')}:g)})
    assert.deepEqual(places(after),places(direct),side);assert(after.rows.every(r=>r.outlook===undefined&&r.diff===null),'no path to first is worked out, and the tiebreak game\'s own result is asked without a total')
  }
  // Worked by hand. JAX at TEN is 20 to 24: A (TEN) is 2–0, B (JAX) and C (TEN) are 1–1. TEN winning leaves that; JAX winning makes B 2–0 and A 1–1.
  assert.deepEqual(places(whatIf(1,'home')),[['A',1,2,0,0,null],['B',2,1,1,1,null],['C',2,1,1,1,null]]);assert.deepEqual(places(whatIf(1,'away')),[['A',2,1,1,1,null],['B',1,2,0,0,null],['C',3,0,2,2,null]])
  // The model on the page is not the answer to a question: it still counts the game as it stands, with its total.
  assert.deepEqual([p.last().total,p.last().state,p.last().rows.map(r=>r.name+r.rank).sort()],[44,'live',['A1','B3','C2']])
  // Nothing is asked of a game that is over, of one that does not exist or of a side that is not one.
  assert.deepEqual([whatIf(0,'home'),whatIf(7,'home'),whatIf(1,'tie'),whatIf(1)],[null,null,null,null])
  // A game other than the tiebreak game keeps the tiebreak as it stands: with both games open, the first one's result is asked with the total.
  p.say(pool({entries},[{final:false,live:true}]));const open=p.beside().whatIf(0,'home')
  assert.deepEqual(places(open),places(fieldRace({...pool({entries}),delayed:false,paths:false,games:[{...week.games[0],home:1,away:0},week.games[1]]})));assert(open.rows.every(r=>r.diff!==null))
  // While paths to first are withheld there is no question to ask: old scores, rules that cannot be read, a game on hold.
  for(const change of [{fed:false},{settled:false},{stamp:null},{hold:'game on hold'}]){p.say(pool({entries,...change}));assert.deepEqual([p.beside().whatIf,p.beside().games.length],[null,2],JSON.stringify(change))}
  p.say(pool({entries}));assert.equal(typeof p.beside().whatIf,'function');p.wait(30*SECOND);assert.equal(p.last().state,'delayed');assert.equal(p.beside().whatIf,null,'and scores that have grown old')
  // With no week on the page there is nothing beside it either.
  p.say(null);assert.equal(p.beside(),undefined)
})
test('no page asset names a socket address, a provider or a key',()=>{
  const shell=[.../const SHELL=\[([\s\S]*?)\n\];/.exec(read('service-worker.js'))[1].matchAll(/'\.\/([^'?]+\.(?:m?js|html))/g)].map(m=>m[1])
  assert(shell.includes('score-channel.js')&&shell.length>20)
  for(const file of shell)assert.doesNotMatch(read(file),/wss?:\/\/|balldontlie\.io|NFL_KEY/,file)
})
