import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {nextRead,readPacket,scoreChannel} from './score-channel.js'

const SECOND=1000, MINUTE=60*SECOND, HOUR=60*MINUTE
const noon=Date.parse('2026-12-06T18:00:00Z')
const iso=n=>new Date(n).toISOString()
const game=(away,home,kickoff,status,awayScore=null,homeScore=null)=>({id:`2026_13_${away}_${home}`,eventId:1,away,home,
  kickoff:iso(kickoff),updated:kickoff,status,awayScore,homeScore,review:false})
const early=game('BUF','MIA',noon,'final',17,24), night=game('JAX','TEN',noon+7*HOUR,'live',20,24)
const slate=[{id:'b',away:'JAX',home:'TEN',kickoff:iso(noon+7*HOUR)},{id:'a',away:'BUF',home:'MIA',kickoff:null}]
const week={season:2026,week:13,slate}
const at=noon+9*HOUR
const packet=(rows=[early,night],read=at,sent=read,rest={})=>({source:'balldontlie',schedule:'synthetic',season:2026,week:13,
  fetchedAt:iso(read),sentAt:iso(sent),rows,...rest})
const live=(home,read)=>packet([early,{...night,homeScore:home}],read)

test('reads are due in half a minute during play, in a quarter of an hour otherwise, and never after the last final',()=>{
  const later=k=>game('LAC','LV',k,'upcoming')
  assert.equal(nextRead([early,night],at),at+30*SECOND)
  assert.equal(nextRead([early,later(at+HOUR)],at),at+15*MINUTE)
  assert.equal(nextRead([early,later(at+15*MINUTE)],at),at+10*MINUTE,'five minutes before a kickoff')
  assert.equal(nextRead([early,later(at+5*MINUTE)],at),at+30*SECOND)
  assert.equal(nextRead([early,later(at-HOUR)],at),at+30*SECOND,'a late start is watched')
  assert.equal(nextRead([early,game('LAC','LV',at-HOUR,'halted')],at),at+30*SECOND,'and so is a delay in play')
  assert.equal(nextRead([early,game('LAC','LV',at-6*HOUR,'halted')],at),at+15*MINUTE,'a game called off is not polled all week')
  assert.equal(nextRead([early],at),Infinity)
})
test('facts follow the app’s own games and order, and every approved game must be the same game',()=>{
  const {facts,left}=readPacket(packet(),week)
  assert.deepEqual(facts,{rows:[{id:'b',status:'live',awayScore:20,homeScore:24},{id:'a',status:'final',awayScore:17,homeScore:24}],fetchedAt:iso(at)})
  assert.equal(left,90*SECOND)
  assert.equal(readPacket(packet(),{...week,slate:slate.slice(1)}).facts.rows.length,1,'an organizer may leave a game out')
  const refuse=(value,against=week)=>assert.throws(()=>readPacket(value,against),JSON.stringify(value)?.slice(0,200))
  for(const change of [{week:12},{season:2025},{source:'other'},{rows:[]},{rows:null},{rows:Array(17).fill(early)},{rows:[early]},
    {rows:[early,night,night]},{rows:[early,{...night,home:'BUF'}]},{fetchedAt:'today'},{sentAt:undefined}])refuse(packet(undefined,at,at,change))
  for(const bad of [{awayScore:null},{homeScore:-1},{homeScore:'24'},{status:'upcoming'},{status:'halted'},{status:'over'},{status:undefined},
    {kickoff:'tonight'},{away:null}])refuse(packet([early,{...night,...bad}]))
  for(const other of [{kickoff:iso(noon)},{kickoff:undefined},{away:'TEN',home:'JAX'},{away:'WAS'}])refuse(packet(),{...week,slate:[{...slate[0],...other}]})
  refuse(packet(),{...week,slate:[]});refuse(packet(),{...week,slate:[slate[0],slate[0]]});refuse(null);refuse('{}')
})
test('age is told by the hub’s clock alone',()=>{
  assert.equal(readPacket(packet(undefined,at,at+60*SECOND),week).left,30*SECOND)
  assert.throws(()=>readPacket(packet(undefined,at,at+90*SECOND),week),/stale/)
  assert.throws(()=>readPacket(packet(undefined,at,at-1),week),/stale/)
  assert.equal(readPacket(packet([early,{...night,status:'final'}],at,at+48*HOUR),week).left,Infinity,'a finished week does not age')
})

// A page, a service and a clock the test moves. The service hears nothing: a viewer has nothing to say.
function open(t,options={}){
  t.mock.timers.enable({apis:['setTimeout','Date'],now:at+(options.skew||0)})
  const p={sockets:[],heard:[],listeners:new Set(),visibilityState:options.hidden?'hidden':'visible',
    addEventListener:(name,fn)=>{assert.equal(name,'visibilitychange');p.listeners.add(fn)},removeEventListener:(_,fn)=>p.listeners.delete(fn)}
  p.see=state=>{p.visibilityState=state;for(const fn of [...p.listeners])fn()}
  p.Socket=class{
    constructor(url){this.url=url;p.sockets.push(this);if(options.refuse)queueMicrotask(()=>this.onclose?.())}
    send(){assert.fail('a viewer sent something')}
    close(){this.closed=true}
  }
  p.last=()=>p.sockets.at(-1)
  p.push=value=>p.last().onmessage?.({data:JSON.stringify(value)})
  p.wait=ms=>t.mock.timers.tick(ms)
  p.end=scoreChannel({url:'wss://test.invalid/scores',...week,receive:e=>p.heard.push(e),Socket:p.Socket,page:p,random:()=>.5,...options})
  p.modes=()=>p.heard.map(e=>e.stale?'stale':'current').join(' ')
  return p
}
const total=e=>e.data.rows[0].awayScore+e.data.rows[0].homeScore
test('with no address there is no connection, and an address can carry nothing',t=>{
  const p=open(t,{url:''})
  p.see('hidden');p.see('visible');p.wait(HOUR)
  assert.deepEqual([p.sockets.length,p.heard.length,p.listeners.size],[0,0,0])
  p.end()
  for(const url of ['ws://test.invalid/scores','https://test.invalid/scores','wss://test.invalid/','wss://test.invalid/scores?pool=1',
    'wss://test.invalid/scores#entry','wss://name:word@test.invalid/scores'])
    assert.throws(()=>scoreChannel({url,...week,receive(){},Socket:p.Socket,page:p}),/score_endpoint/,url)
  assert.equal(p.sockets.length,0)
  // The file names no service of its own.
  assert.doesNotMatch(readFileSync(new URL('./score-channel.js',import.meta.url),'utf8'),/(https?|wss?):\/\/|\.send\(/)
})
for(const skew of [0,-5*MINUTE,5*MINUTE])test(`44 to 47 arrives as it is sent on a page whose clock is ${skew/MINUTE} minutes out`,t=>{
  const p=open(t,{skew})
  assert.equal(p.last().url,'wss://test.invalid/scores')
  p.push(live(24,at));p.wait(30*SECOND);p.push(live(27,at+30*SECOND))
  assert.deepEqual(p.heard.map(total),[44,47])
  assert.equal(p.modes(),'current current')
  assert.equal(p.heard[1].until,at+skew+30*SECOND+90*SECOND)
  p.push(live(24,at));assert.equal(p.heard.length,2,'an older read is not shown')
  assert.equal(p.last().closed,undefined,'and does not cost the connection')
  p.push(live(27,at+30*SECOND));assert.equal(p.modes(),'current current current','the same read again is only confirmed')
  p.end()
})
test('a dropped connection keeps current facts and comes back; silence makes them stale once',t=>{
  const p=open(t)
  p.push(live(24,at));p.wait(20*SECOND);p.last().onclose()
  assert.equal(p.modes(),'current','twenty seconds old is still current')
  p.wait(4999);assert.equal(p.sockets.length,1)
  p.wait(1);assert.equal(p.sockets.length,2)
  p.push(live(27,at+25*SECOND));assert.equal(total(p.heard.at(-1)),47)
  // Connected, but nothing comes: a half-open line after a change of network.
  p.wait(90*SECOND-1);assert.equal(p.modes(),'current current')
  p.wait(1);assert.equal(p.modes(),'current current stale')
  assert.equal(total(p.heard.at(-1)),47,'the last known facts stay');assert.equal(p.heard.at(-1).until,0)
  assert.equal(p.last().closed,true)
  p.wait(5*SECOND);assert.equal(p.sockets.length,3)
  p.last().onclose();p.wait(10*MINUTE);assert.equal(p.modes(),'current current stale','said once')
  p.push(live(27,at+13*MINUTE));assert.equal(p.modes(),'current current stale current')
  p.end()
})
test('a service that refuses is asked less and less often, and the page is told once',t=>{
  const p=open(t),opened=[]
  for(let i=0;i<8;i++){opened.push(Date.now());p.last().onclose();const n=p.sockets.length;while(p.sockets.length===n)p.wait(SECOND)}
  assert.deepEqual(opened.slice(1).map((x,i)=>(x-opened[i])/SECOND),[5,15,45,120,300,900,900])
  assert.deepEqual(p.heard,[{data:null,stale:true,until:0}])
  p.push(live(24,Date.now()));p.last().onclose();p.wait(5*SECOND)
  assert.equal(p.sockets.length,10,'good facts start the waits again')
  p.end()
})
test('viewers of one outage do not return together',t=>{
  const waits=[0,.25,.5,.75,.999].map(r=>{
    t.mock.timers.reset()
    const p=open(t,{random:()=>r}), start=Date.now()
    p.last().onclose();while(p.sockets.length<2)p.wait(100)
    p.end();return Date.now()-start
  })
  assert.deepEqual(waits,[2500,3800,5000,6300,7500])
})
test('a connection that brings nothing, or something wrong, is let go',t=>{
  const p=open(t)
  p.wait(90*SECOND);assert.equal(p.sockets[0].closed,true);assert.equal(p.modes(),'stale');assert.equal(p.heard[0].data,null)
  for(const wrong of ['not json','{}',JSON.stringify(packet(undefined,at,at,{week:12}))]){
    const n=p.sockets.length;while(p.sockets.length===n)p.wait(SECOND)
    p.last().onmessage({data:wrong});assert.equal(p.last().closed,true)
  }
  assert.equal(p.modes(),'stale')
  p.end()
})
test('a page out of sight rests, never retries, and reads the clock again on return',t=>{
  const p=open(t)
  p.push(live(24,at));p.see('hidden');p.wait(30*SECOND);p.see('visible')
  assert.equal(p.sockets.length,1,'a glance away costs nothing');assert.equal(p.last().closed,undefined)
  p.push(live(27,at+30*SECOND));p.see('hidden');p.wait(61*SECOND)
  assert.equal(p.last().closed,true);p.wait(HOUR);assert.equal(p.sockets.length,1,'no retry in the background')
  assert.equal(p.modes(),'current current stale')
  p.see('visible');assert.equal(p.sockets.length,2,'back at once')
  p.push(live(27,Date.now()));assert.equal(p.modes(),'current current stale current')
  p.end()
})
test('a phone that slept through its timers says stale on waking, then reconnects',t=>{
  let asleep=0
  const p=open(t,{clock:()=>Date.now()+asleep})
  p.push(live(24,at));p.see('hidden');asleep=3*HOUR;p.see('visible')
  assert.equal(p.modes(),'current stale');assert.equal(p.sockets[0].closed,true);assert.equal(p.sockets.length,2)
  p.end()
})
test('a page opened in the background waits, and flicking to and fro does not hammer the service',t=>{
  const p=open(t,{hidden:true})
  p.wait(HOUR);assert.equal(p.sockets.length,0)
  p.see('visible');assert.equal(p.sockets.length,1)
  p.last().onclose()
  for(let i=0;i<20;i++){p.see('hidden');p.see('visible')}
  assert.equal(p.sockets.length,1);p.wait(HOUR);assert(p.sockets.length>1)
  p.end()
})
test('a finished week needs no connection and never goes stale',t=>{
  const p=open(t)
  p.push(packet([early,{...night,status:'final'}]))
  assert.equal(p.last().closed,true)
  p.wait(72*HOUR);p.see('hidden');p.see('visible');p.wait(HOUR)
  assert.equal(p.modes(),'current');assert.equal(p.sockets.length,1)
  p.end()
})
test('ending it leaves no connection, timer or listener, and a late message is not heard',t=>{
  for(const prepare of [()=>{},p=>p.push(live(24,at)),p=>p.last().onclose(),p=>p.see('hidden')]){
    t.mock.timers.reset()
    const p=open(t),socket=p.last()
    prepare(p)
    const heard=p.heard.length,late=socket.onmessage
    p.end();p.end()
    assert.equal(socket.closed,true);assert.equal(p.listeners.size,0)
    assert.deepEqual([socket.onmessage,socket.onerror,socket.onclose],[null,null,null])
    p.wait(24*HOUR);p.see('visible')
    assert.equal(p.sockets.length,1);assert.equal(p.heard.length,heard)
    late?.({data:JSON.stringify(live(27,at))});assert.equal(p.heard.length,heard)
  }
})
test('a view that throws does not break the channel',t=>{
  let calls=0
  const p=open(t,{receive(){calls++;throw new Error('view')}})
  p.push(live(24,at));p.push(live(27,at+30*SECOND))
  assert.equal(calls,2);assert.equal(p.last().closed,undefined)
  p.end()
})
