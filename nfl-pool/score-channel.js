// The browser's end of the public score channel. Both apps ship this file byte for byte.
// It knows no address and holds no key: each app keeps its own address, empty in this release, so nothing connects.
// A caller passes public game identities only, and nothing is ever sent: no pick, entry, prediction, pool or account.
const SECOND=1000, MINUTE=60*SECOND
// The hub reads every ACTIVE while a game may be in play and every IDLE otherwise, starting LEAD before each kickoff.
const ACTIVE=30*SECOND, IDLE=15*MINUTE, LEAD=5*MINUTE, LATE=6*60*MINUTE
export const GRACE=MINUTE
const REST=MINUTE, WAITS=[5,15,45,120,300,900].map(n=>n*SECOND)
const time=v=>typeof v==='string'&&/(?:Z|[+-]\d\d:\d\d)$/.test(v)?Date.parse(v):NaN
const score=n=>Number.isInteger(n)&&n>=0&&n<=200
const check=(ok,code)=>{if(!ok)throw new Error(code)}

// When facts read at this time are due to be read again. The hub sets its alarm by it and a viewer judges silence by it,
// so a quiet day between games is neither polled through nor mistaken for a broken feed. Infinity: every game is final.
export function nextRead(rows,at){
  if(rows.every(r=>r.status==='final'))return Infinity
  const opens=r=>time(r.kickoff)-LEAD
  if(rows.some(r=>r.status==='live'||r.status!=='final'&&opens(r)<=at&&at<time(r.kickoff)+LATE))return at+ACTIVE
  return Math.min(at+IDLE,...rows.filter(r=>r.status!=='final'&&opens(r)>at).map(opens))
}

// The facts of one packet for one app's approved games, in that app's order, or an error. Every published game must be there
// under the same two teams and, where the app keeps one, the same kickoff. An app that keeps none says so with null.
// left is how much longer the facts may be shown as current, measured by the hub's own clock, never by the viewer's.
export function readPacket(packet,{season,week,slate}){
  check(packet?.source==='balldontlie'&&packet.season===season&&packet.week===week&&
    Array.isArray(packet.rows)&&packet.rows.length>0&&packet.rows.length<=16,'packet')
  const teams=new Set()
  for(const r of packet.rows){
    check(typeof r?.away==='string'&&typeof r.home==='string'&&Number.isFinite(time(r.kickoff)),'identity')
    teams.add(r.away).add(r.home)
    check(['live','final'].includes(r.status)?score(r.awayScore)&&score(r.homeScore):
      ['upcoming','halted'].includes(r.status)&&r.awayScore===null&&r.homeScore===null,'facts')
  }
  check(teams.size===2*packet.rows.length,'identity')
  const read=time(packet.fetchedAt), sent=time(packet.sentAt), left=nextRead(packet.rows,read)+GRACE-sent
  check(sent>=read&&left>0,'stale')
  check(slate.length>0&&new Set(slate.map(g=>g.id)).size===slate.length&&
    new Set(slate.map(g=>g.away)).size===slate.length,'slate')
  const rows=slate.map(g=>{
    const r=packet.rows.find(r=>r.away===g.away&&r.home===g.home)
    check(r&&(g.kickoff===null||time(g.kickoff)===time(r.kickoff)),'slate')
    return {id:g.id,status:r.status,awayScore:r.awayScore,homeScore:r.homeScore}
  })
  return {facts:{rows,fetchedAt:packet.fetchedAt},left}
}

// One connection per page. receive({data,stale,until}) hears each accepted packet, and hears once when the facts it holds have
// run out or none ever came. A lost connection does not make current facts stale. Returns the function that ends it for good.
export function scoreChannel({url,season,week,slate,receive,Socket=globalThis.WebSocket,page=globalThis.document,
  clock=Date.now,random=Math.random}){
  if(!url)return ()=>{}
  const u=new URL(url)
  check(u.protocol==='wss:'&&u.pathname==='/scores'&&!(u.username||u.password||u.search||u.hash),'score_endpoint')
  let socket=null,heard=false,quiet,expiry,retry=null,rest,facts=null,until=0,tries=0,tried=-Infinity,told=false,ended=false
  const hidden=()=>page?.visibilityState==='hidden'
  const report=stale=>{told=true;try{receive({data:facts,stale,until:stale?0:until})}catch{ /* A view never breaks the channel. */ }}
  // The one place that lets go of a connection, so no handler, timer or socket outlives it.
  function release(){
    clearTimeout(quiet);clearTimeout(rest)
    if(!socket)return
    const s=socket
    socket=null;s.onmessage=s.onerror=s.onclose=null
    try{s.close()}catch{ /* Already gone. */ }
  }
  // Retries wait longer each time, at a random moment so viewers do not return together, and only while the page is on screen.
  function lose(){
    release()
    if(!told)report(true)
    if(ended||retry!==null||until===Infinity||hidden())return
    retry=setTimeout(connect,WAITS[Math.min(tries++,WAITS.length-1)]*(.5+random()))
  }
  function expire(){
    clearTimeout(expiry);until=0;report(true)
    if(!socket||heard)lose()
  }
  function connect(){
    clearTimeout(retry);retry=null
    if(ended||socket||until===Infinity||hidden())return
    tried=clock();heard=false
    let own
    try{own=socket=new Socket(u.href)}catch{return lose()}
    quiet=setTimeout(lose,ACTIVE+GRACE)
    own.onerror=own.onclose=lose
    own.onmessage=({data})=>{
      if(socket!==own)return
      let next
      // Another week, another slate or no packet at all: asking again soon would bring the same answer.
      try{next=readPacket(JSON.parse(data),{season,week,slate})}catch{tries=WAITS.length;return lose()}
      if(facts&&time(next.facts.fetchedAt)<time(facts.fetchedAt))return
      clearTimeout(quiet);clearTimeout(expiry)
      heard=true;tries=0;facts=next.facts;until=clock()+next.left
      if(next.left===Infinity)release()
      else expiry=setTimeout(expire,next.left)
      report(false)
    }
  }
  function turn(){
    clearTimeout(rest)
    if(hidden()){clearTimeout(retry);retry=null;rest=setTimeout(release,REST);return}
    // Timers stop while a phone sleeps, so the clock is read again on return.
    if(until&&until<=clock()){clearTimeout(expiry);until=0;report(true);release()}
    clearTimeout(retry);retry=null
    if(clock()-tried<WAITS[0]){if(!socket)lose()}else connect()
  }
  page?.addEventListener?.('visibilitychange',turn)
  connect()
  return ()=>{
    ended=true
    clearTimeout(retry);clearTimeout(expiry);release()
    page?.removeEventListener?.('visibilitychange',turn)
  }
}
