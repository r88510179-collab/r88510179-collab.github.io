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
  const drawn=[],sockets=[],listeners={}
  globalThis.keep=model=>drawn.push(model)
  globalThis.document={visibilityState:'visible',getElementById:id=>id,addEventListener:(n,f)=>(listeners[n]||=[]).push(f),removeEventListener(){}}
  globalThis.WebSocket=class{constructor(...args){this.args=args;sockets.push(this)} send(){assert.fail('the page sent something')} close(){this.closed=true}}
  let text=once(source,"import {fieldBoard} from './field-board.js?v=2'",'const fieldBoard=(...at)=>(assert(at),globalThis.keep),assert=x=>x')
  for(const file of ['./field-race.js?v=2','./score-channel.js?v=1'])text=once(text,`'${file}'`,`'${new URL(file,import.meta.url)}'`)
  if(address)text=once(text,ADDRESS,`const SCORE_CHANNEL_URL='${address}'`)
  await import('data:text/javascript,'+encodeURIComponent(text+'\n//'+ ++instance))
  return {drawn,sockets,wait:ms=>mock.timers.tick(ms),last:()=>drawn.at(-1),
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
test('no page asset names a socket address, a provider or a key',()=>{
  const shell=[.../const SHELL=\[([\s\S]*?)\n\];/.exec(read('service-worker.js'))[1].matchAll(/'\.\/([^'?]+\.(?:m?js|html))/g)].map(m=>m[1])
  assert(shell.includes('score-channel.js')&&shell.length>20)
  for(const file of shell)assert.doesNotMatch(read(file),/wss?:\/\/|balldontlie\.io|NFL_KEY/,file)
})
