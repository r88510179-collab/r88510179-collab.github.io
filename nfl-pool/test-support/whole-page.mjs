// The real page, run from end to end in Node: index.html as it ships, every script it names, in its order, on a page of
// our own (page-dom.mjs), with the made-up season of the owner's test page answering every request (sample-season.js, the
// test page's own file, unchanged). Nothing is stubbed out of the app: weekly-app.js fetches, validates and scores,
// weekly-field.js makes the scene, every screen draws. What is ours is the world round it: a clock and timers that move only
// when told (open({now}), page.advance(ms)), storage, history and an address, a canvas that draws nothing, and a network
// that can be made to fail, to finish the games, or to publish a second revision (page.net).
//
//   const page=await open({moment:'live',view:'standings'})   moments: pre, live, final, auto (the sample's own)
//   await page.go('picks'); await page.press('#refresh'); await page.advance(10000); await page.play()
//   page.text()        what a visitor would read now (page-css.mjs)
//   page.problems      exceptions, console errors and requests nobody answers: each one is a defect
//   page.close()       gives Node its own clock, timers and globals back. One page at a time.
import {readFileSync} from 'node:fs'
import {register} from 'node:module'
import {parsePage,PageEvent,PageCustomEvent,Target,Element,Text} from './page-dom.mjs'
import {styles,readable} from './page-css.mjs'
register('./whole-page-hooks.mjs',import.meta.url)
// The app writes times for the pool's own time zone where it names one; where it does not, a run reads the same everywhere.
process.env.TZ='America/New_York'
const APP=new URL('../',import.meta.url),BASE='https://pool.test/nfl-pool/'
const file=name=>readFileSync(new URL(name.replace(/[?#].*$/,''),APP),'utf8')
const RealDate=Date,real={setTimeout,clearTimeout,setInterval,clearInterval,setImmediate,now:performance.now.bind(performance)}
// When each moment of the sample week is looked at: its games are Thursday Dec 3, Sunday Dec 6 and two on Monday Dec 7.
export const MOMENTS={sunday:'2026-12-06T19:40:00Z',pre:'2026-12-03T17:00:00Z',live:'2026-12-08T02:40:00Z',auto:'2026-12-08T02:40:00Z',final:'2026-12-08T14:00:00Z'}
export const VIEWS=['home','standings','games','picks','compare','whatif','season','report','rules','alerts','sheet','how','share','survivor','more']
export const PARENT={whatif:'standings',compare:'picks',season:'more',report:'more',rules:'more',alerts:'more',sheet:'more',how:'more',share:'more',survivor:'more'}
let pages=0,current=null,sheets=null

// An answer as fetch gives it, read without waiting on anything but the page's own promises.
class Answer{
  constructor(body,{status=200,headers={}}={}){this.body=typeof body==='string'?body:JSON.stringify(body);this.status=status;this.ok=status>=200&&status<300;this.statusText='';this.headers=new Map(Object.entries(headers).map(([k,v])=>[k.toLowerCase(),v]));this.url='';this.type='basic';this.redirected=false;this.bodyUsed=false}
  async json(){this.bodyUsed=true;return JSON.parse(this.body)} async text(){this.bodyUsed=true;return this.body} async blob(){return new Blob([this.body])} async arrayBuffer(){return new TextEncoder().encode(this.body).buffer} clone(){return new Answer(this.body,{status:this.status})}
}

export async function open({moment='final',view=null,search='',now=MOMENTS[moment]??MOMENTS.final,entries=264,width=412,motion=false,dark=false,storage={},tour=false,sample=true,boot=true,network={},answers=null}={}){
  if(current)throw new Error('whole-page: close the open page first')
  const mark=++pages,problems=[],told=[],asked=[],navigations=[],said={error:[],warn:[],log:[]}
  const problem=(error,where)=>{problems.push(`${where}: ${error?.stack||error}`)}
  const address=new URL(BASE+(search||(view?`?view=${view}`:'')))
  const doc=parsePage(file('index.html'),BASE);doc.width=width;doc.height=Math.round(width*1.9);doc.onproblem=problem

  // ---- the clock and the timers ----
  const clock={now:RealDate.parse(now)},timers=new Map();let seq=0
  class PageDate extends RealDate{constructor(...a){if(a.length)super(...a);else super(clock.now)} static now(){return clock.now}}
  const later=(fn,ms,every,args)=>{if(typeof fn!=='function')return 0;const id=++seq;timers.set(id,{id,at:clock.now+Math.max(0,Number(ms)||0),fn,every,args});return id}
  const drain=()=>new Promise(done=>real.setImmediate(done))
  let frames=0
  async function advance(ms=0){
    const until=clock.now+ms;await drain()
    for(;;){
      let next=null;for(const t of timers.values())if(t.at<=until&&(!next||t.at<next.at||t.at===next.at&&t.id<next.id))next=t
      if(!next)break
      clock.now=Math.max(clock.now,next.at)
      if(next.every!=null)next.at=clock.now+Math.max(1,next.every);else timers.delete(next.id)
      try{next.fn(...(next.frame?[clock.now-origin]:next.args||[]))}catch(e){problem(e,'a timer')}
      await drain()
    }
    clock.now=until;await drain()
  }
  const origin=clock.now

  // ---- the window ----
  // The stylesheets, read once: what is on screen and how it is written (page-css.mjs).
  sheets||=styles(doc.querySelectorAll('link[rel="stylesheet"],style').map(n=>n.localName==='style'?['index.html',n.textContent]:[n.getAttribute('href'),file(n.getAttribute('href'))]))
  let read=null,readAt=-1
  const reader=()=>{if(readAt!==doc.work){read=sheets.reader({width,motion,dark:dark||doc.documentElement.getAttribute('data-theme')==='dark'});readAt=doc.work}return read}
  const win=new Target();win.document=doc
  const view_=new Proxy(win,{get:(w,k)=>k in w?w[k]:globalThis[k],has:(w,k)=>k in w||k in globalThis,set:(w,k,v)=>{w[k]=v;return true}})
  doc._view=view_
  const store=seed=>{const m=new Map(Object.entries(seed));return{getItem:k=>m.has(String(k))?m.get(String(k)):null,setItem:(k,v)=>{m.set(String(k),String(v))},removeItem:k=>{m.delete(String(k))},clear:()=>m.clear(),key:i=>[...m.keys()][i]??null,get length(){return m.size},_map:m}}
  const localStorage=store({...(tour?{}:{'poolcenter.tour.v1':'seen'}),...storage}),sessionStorage=store(sample?{'sample.moment':moment}:{})
  const location={get href(){return address.href},set href(v){location.assign(v)},get origin(){return address.origin},get protocol(){return address.protocol},get host(){return address.host},get hostname(){return address.hostname},get port(){return address.port},
    get pathname(){return address.pathname},get search(){return address.search},get hash(){return address.hash},set hash(v){address.hash=v},toString:()=>address.href,
    assign(v){navigations.push({how:'assign',href:new URL(v,address).href})},replace(v){navigations.push({how:'replace',href:new URL(v,address).href})},reload(){navigations.push({how:'reload',href:address.href})}}
  const entriesOfHistory=[{state:null,href:address.href}];let at=0
  const history={get length(){return entriesOfHistory.length},get state(){return entriesOfHistory[at].state},scrollRestoration:'auto',
    pushState(state,_,url){if(url!=null)address.href=new URL(url,address).href;entriesOfHistory.length=at+1;entriesOfHistory.push({state,href:address.href});at++},
    replaceState(state,_,url){if(url!=null)address.href=new URL(url,address).href;entriesOfHistory[at]={state,href:address.href}},
    go(n){const to=at+n;if(!n||to<0||to>=entriesOfHistory.length)return;later(()=>{at=to;address.href=entriesOfHistory[at].href;win.dispatchEvent(new PageEvent('popstate',{state:entriesOfHistory[at].state}))},0)},back(){this.go(-1)},forward(){this.go(1)}}
  const media=query=>{
    const q=String(query).replace(/\s+/g,''),m=/^\(([\w-]+)(?::([^)]+))?\)$/.exec(q),k=m?.[1],v=m?.[2]||''
    const matches=k==='prefers-reduced-motion'?(v==='reduce')===!motion:k==='prefers-color-scheme'?(v==='dark')===dark:k==='max-width'?width<=parseFloat(v):k==='min-width'?width>=parseFloat(v):k==='display-mode'?v==='browser':k==='hover'?v==='none':k==='pointer'?v==='coarse':false
    return{matches,media:String(query),onchange:null,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){},dispatchEvent(){return true}}
  }
  const copied=[]
  const navigator={userAgent:'Mozilla/5.0 (Linux; Android 16; SM-S948U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',platform:'Linux armv81',language:'en-US',languages:['en-US','en'],onLine:true,maxTouchPoints:5,vendor:'Google Inc.',
    clipboard:{writeText:async text=>{copied.push(String(text))}},userActivation:{isActive:true}}
  // Observers: attributes are told for real; a size or a place on screen is told once, as "there and of the page's width".
  const watchers=new Set()
  doc._note=(node,name)=>{for(const w of watchers)for(const o of w.on){if(o.node!==node&&!(o.options.subtree&&o.node.contains(node)))continue;if(!o.options.attributes&&!o.options.attributeFilter)continue;if(o.options.attributeFilter&&!o.options.attributeFilter.includes(name))continue
    if(!w.records.length)queueMicrotask(()=>{const r=w.records.splice(0);if(r.length)try{w.fn(r,w.self)}catch(e){problem(e,'a MutationObserver')}});w.records.push({type:'attributes',target:node,attributeName:name})}}
  class MutationObserver{constructor(fn){this.w={fn,on:[],records:[],self:this}} observe(node,options={}){this.w.on.push({node,options});watchers.add(this.w)} disconnect(){this.w.on=[];watchers.delete(this.w)} takeRecords(){return this.w.records.splice(0)}}
  const once=(fn,make)=>class{constructor(run){this.run=run;this.kind=fn} observe(target){later(()=>this.run([make(target)],this),0)} unobserve(){} disconnect(){} takeRecords(){return[]}}
  const ResizeObserver=once('resize',target=>({target,contentRect:target.getBoundingClientRect(),contentBoxSize:[{inlineSize:target.clientWidth,blockSize:target.clientHeight}]}))
  const IntersectionObserver=once('intersection',target=>({target,isIntersecting:true,intersectionRatio:1,boundingClientRect:target.getBoundingClientRect(),time:clock.now-origin}))
  class Image extends Element{constructor(){super(doc,'img')}}
  class FontFace{constructor(family,source){this.family=family;this.source=source;this.status='loaded'} load(){return Promise.resolve(this)}}
  const follow=a=>{
    const href=a.getAttribute('href'),url=new URL(href,address)
    if(href.startsWith('#')){address.hash=href;const to=doc.getElementById(href.slice(1));to?.focus?.();return}
    navigations.push({how:a.hasAttribute('download')?'download':'link',href:url.href,text:a.textContent.replace(/\s+/g,' ').trim()})
  }
  Object.assign(win,{location,history,navigator,localStorage,sessionStorage,matchMedia:media,_follow:follow,_submit:form=>navigations.push({how:'form',href:form.getAttribute('action')||''}),name:'',
    innerWidth:width,innerHeight:Math.round(width*2.1),outerWidth:width,devicePixelRatio:2.625,scrollX:0,scrollY:0,pageXOffset:0,pageYOffset:0,screen:{width,height:Math.round(width*2.2),orientation:{type:'portrait-primary',addEventListener(){}}},
    visualViewport:{width,height:Math.round(width*2.1),scale:1,addEventListener(){},removeEventListener(){}},
    scrollTo(x,y){const top=typeof x==='object'?x.top:y;win.scrollY=win.pageYOffset=Number(top)||0},scrollBy(){},scroll(...a){win.scrollTo(...a)},
    getComputedStyle:el=>({getPropertyValue:name=>el?.style?.getPropertyValue(name)||'',display:reader().display(el),visibility:reader().visibility(el)}),
    setTimeout:(fn,ms,...args)=>later(fn,ms,null,args),clearTimeout:id=>{timers.delete(id)},setInterval:(fn,ms,...args)=>later(fn,ms,Math.max(1,Number(ms)||0),args),clearInterval:id=>{timers.delete(id)},
    requestAnimationFrame:fn=>{frames++;const id=later(fn,16);timers.get(id).frame=true;return id},cancelAnimationFrame:id=>{timers.delete(id)},
    requestIdleCallback:fn=>later(()=>fn({didTimeout:false,timeRemaining:()=>50}),1),cancelIdleCallback:id=>{timers.delete(id)},
    addEventListener:(...a)=>win.constructor.prototype.addEventListener.apply(win,a),removeEventListener:(...a)=>win.constructor.prototype.removeEventListener.apply(win,a),dispatchEvent:e=>win.constructor.prototype.dispatchEvent.call(win,e),
    Date:PageDate,performance:{now:()=>clock.now-origin,timeOrigin:origin,mark(){},measure(){},getEntriesByType:()=>[],getEntriesByName:()=>[]},
    Event:PageEvent,CustomEvent:PageCustomEvent,KeyboardEvent:PageEvent,MouseEvent:PageEvent,PointerEvent:PageEvent,InputEvent:PageEvent,FocusEvent:PageEvent,UIEvent:PageEvent,ErrorEvent:PageEvent,PromiseRejectionEvent:PageEvent,
    Element,HTMLElement:Element,SVGElement:Element,HTMLCanvasElement:Element,HTMLDialogElement:Element,HTMLSelectElement:Element,HTMLInputElement:Element,HTMLImageElement:Element,Node:Element,Text,Image,FontFace,
    MutationObserver,ResizeObserver,IntersectionObserver,Response:Answer,CSS:{supports:()=>true,escape:s=>String(s).replace(/[^\w-]/g,c=>'\\'+c)},
    alert(text){said.log.push('alert: '+text)},confirm(){return true},prompt(){return null},open(href){navigations.push({how:'open',href:String(href)});return null},close(){},focus(){},blur(){},print(){},
    fetch:(input)=>{const url=String(input?.url??input);asked.push(url);problem(new Error(url),'a request nobody answers');return Promise.reject(new TypeError('Failed to fetch'))}})
  win.parent=win.top={postMessage(message){told.push(message?.sample??message)}}
  win.window=win.self=win.globalThis=globalThis
  // The app's modules read these as plain globals, so for as long as the page is open they are Node's globals too.
  const NAMES=Object.keys(win).filter(k=>!k.startsWith('_')&&k!=='globalThis'),before=new Map(NAMES.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]))
  for(const k of NAMES)Object.defineProperty(globalThis,k,{configurable:true,enumerable:false,get:()=>win[k],set:v=>{win[k]=v}})
  const consoleWas={error:console.error,warn:console.warn}
  console.error=(...a)=>{said.error.push(a.map(x=>x?.stack||String(x)).join(' '))};console.warn=(...a)=>{said.warn.push(a.map(x=>x?.message||String(x)).join(' '))}
  const rejected=reason=>{problem(reason,'a promise nobody caught');win.dispatchEvent(new PageEvent('unhandledrejection',{reason,cancelable:true}))}
  process.on('unhandledRejection',rejected)

  // ---- what the network does besides answering: page.net ----
  // scores: 'ok', 'fail' (no answer) or 'error' (a 500). index and rulings: the same for the list of published weeks and for
  // the pool's rulings. open({network}) says how it stands as the page opens. finish: the games
  // being played are final at their score. second: revision 2 is published, with the organizer's corrections. entries: the
  // size of the pool (the sample has 264: your four and 260 others).
  const net={scores:'ok',index:'ok',rulings:'ok',finish:false,second:false,entries,calls:0,scoreCalls:0,...network}
  const reshape=(url,body)=>{
    if(answers)return body
    const u=new URL(url)
    if(u.hostname.includes('apirest')&&/nfl_pool_weeks$/.test(u.pathname)&&Array.isArray(body))for(const row of body){
      if(row.week!==13)continue
      if(row.config)row.config=bigger(row.config,net.entries)
      if(net.second){row.revision=2;row.published_at='2026-12-07T21:05:00.000Z';if(row.config)row.config=corrected(row.config)}
    }
    if((u.hostname.includes('nflscores2')||u.hostname==='site.api.espn.com')&&net.finish&&Array.isArray(body?.events))for(const e of body.events)if(e.status?.type?.state==='in')e.status.type={name:'STATUS_FINAL',state:'post',completed:true,shortDetail:'Final',detail:'Final'}
    return body
  }
  function install(){
    const sampleFetch=win.fetch
    win.fetch=async(input,init)=>{
      const url=String(input?.url??input),u=new URL(url,address);net.calls++
      const scores=u.hostname.includes('nflscores2')||u.hostname==='site.api.espn.com',index=u.hostname.includes('apirest')&&/nfl_pool_weeks$/.test(u.pathname)&&!/config/.test(u.searchParams.get('select')||'')
      if(scores)net.scoreCalls++
      const rulings=u.hostname.includes('apirest')&&/rulings$/.test(u.pathname)
      const how=scores?net.scores:index?net.index:rulings?net.rulings:'ok'
      if(how==='fail'){await new Promise(r=>later(r,120));throw new TypeError('Failed to fetch')}
      if(how==='error'){await new Promise(r=>later(r,120));return new Answer({message:'unavailable'},{status:500})}
      if(init?.signal?.aborted)throw Object.assign(new Error('The operation was aborted.'),{name:'AbortError'})
      const r=await sampleFetch(input,init);if(!r?.ok)return r
      return new Answer(reshape(u.href,await r.json()),{status:r.status})
    }
  }

  // ---- the page's own scripts, in the page's order ----
  const classic=(source,name)=>{try{new Function(source+`\n//# sourceURL=${name}`).call(globalThis)}catch(e){problem(e,name)}}
  current={mark};doc.readyState='loading'
  // Another season than the sample's: answers(address) gives {status, body}, or null for an address nobody answers.
  if(answers)win.fetch=async input=>{const url=String(input?.url??input),found=answers(new URL(url,address).href);asked.push(url);if(!found){problem(new Error(url),'a request nobody answers');throw new TypeError('Failed to fetch')}
    await new Promise(r=>later(r,40));return new Answer(found.body,{status:found.status})}
  else if(sample)classic(file('test-support/sample-season.js'),'sample-season.js')
  install()
  const scripts=doc.querySelectorAll('script')
  for(const s of scripts.filter(s=>!s.hasAttribute('src')&&s.getAttribute('type')!=='module'&&s.getAttribute('type')!=='importmap'))classic(s.textContent,'the page\'s own script')
  doc.readyState='interactive'
  const loaded=[]
  if(boot){
    for(const s of scripts.filter(s=>s.hasAttribute('src')&&s.getAttribute('type')!=='module'&&!s.hasAttribute('defer')))classic(file(s.getAttribute('src')),s.getAttribute('src'))
    for(const s of scripts.filter(s=>s.hasAttribute('src')&&(s.getAttribute('type')==='module'||s.hasAttribute('defer')))){
      const src=s.getAttribute('src')
      if(s.getAttribute('type')!=='module'){classic(file(src),src);continue}
      const url=new URL(src,APP);url.searchParams.set('page',String(mark))
      try{loaded.push(await import(url.href))}catch(e){problem(e,src)}
    }
    doc.dispatchEvent(new PageEvent('DOMContentLoaded',{bubbles:true}));doc.readyState='complete';doc.dispatchEvent(new PageEvent('readystatechange'));win.dispatchEvent(new PageEvent('load'))
  }

  // ---- reading the page ----
  const $=id=>doc.getElementById(id),find=what=>typeof what==='string'?doc.querySelector(what):what
  const shown=what=>{const el=find(what);return!!el&&el.isConnected&&reader().shown(el)}
  // A picture from another site cannot load here, as on the owner's test page: it fails, and the page does what it does then.
  const failed=new WeakSet()
  const pictures=()=>{for(const img of doc.querySelectorAll('img[src]')){if(failed.has(img))continue;failed.add(img);const own=img.getAttribute('onerror');if(own)try{new Function('event',own).call(img,{})}catch(e){problem(e,'a picture\'s onerror')}img.dispatchEvent(new PageEvent('error'))}}
  const page={doc,win,$,find,clock,net,problems,told,asked,navigations,said,copied,localStorage,sessionStorage,history,location,modules:loaded,styles:sheets,mark,
    get view(){return doc.body.dataset.view},get frames(){return frames},get timers(){return timers.size},real:real.now,
    shown,all:sel=>doc.querySelectorAll(sel),visible:sel=>doc.querySelectorAll(sel).filter(el=>reader().shown(el)),
    async advance(ms=0){await advance(ms);pictures()},
    // Long enough for an answer from the network and what follows it, short of the next refresh by the clock.
    async settle(ms=1200){await advance(ms);pictures()},
    panel:(v=doc.body.dataset.view)=>doc.querySelector(`[data-view-panel="${v}"]`),
    text:(what=doc.body)=>readable(find(what),reader()),
    // The sheets read as a window of another width would (page-css.mjs): what a rule says of an element there.
    at:other=>sheets.reader({width:other,motion,dark}),
    // A press as a person makes it: only on what is on screen and not switched off.
    async press(what,{wait=400}={}){const el=find(what);if(!el)throw new Error(`whole-page: nothing to press: ${what}`);if(!shown(el))throw new Error(`whole-page: not on screen, so nobody could press it: ${typeof what==='string'?what:el.outerHTML.slice(0,120)}`);if(el.disabled)throw new Error(`whole-page: switched off: ${typeof what==='string'?what:el.outerHTML.slice(0,120)}`);el.focus?.();el.click();await page.settle(wait);return el},
    async type(what,text){const el=find(what);if(!shown(el))throw new Error(`whole-page: not on screen: ${what}`);el.focus();el.value=text;el.dispatchEvent(new PageEvent('input',{bubbles:true,data:text,inputType:'insertText'}));await page.settle(400);return el},
    async choose(what,value){const el=find(what);if(!shown(el))throw new Error(`whole-page: not on screen: ${what}`);el.focus();el.value=value;if(el.value!==String(value))throw new Error(`whole-page: ${what} has no choice ${value}`);el.dispatchEvent(new PageEvent('input',{bubbles:true}));el.dispatchEvent(new PageEvent('change',{bubbles:true}));await page.settle(1500);return el},
    async key(key,what=doc.activeElement){const el=find(what)||doc.body,down=new PageEvent('keydown',{key,code:key,bubbles:true,cancelable:true});const go=el.dispatchEvent(down);el.dispatchEvent(new PageEvent('keyup',{key,code:key,bubbles:true}))
      if(go&&key==='Escape'){const open=doc.querySelectorAll('dialog[open]').filter(d=>d._modal).at(-1);open?.requestClose()}
      if(go&&(key==='Enter'||key===' ')&&/^(button|a|summary)$/.test(el.localName))el.click();await page.settle(300)},
    // To a screen as a person gets there: by the tab, or by a link to it that is on screen now.
    async go(to){const ways=doc.querySelectorAll(`[data-view-target="${to}"]`).filter(el=>reader().shown(el));if(!ways.length)throw new Error(`whole-page: no way to "${to}" is on screen from "${doc.body.dataset.view}"`);await page.press(ways[0]);if(doc.body.dataset.view!==to)throw new Error(`whole-page: pressed the way to "${to}", the page shows "${doc.body.dataset.view}"`)},
    // To any screen by the way a person takes: its tab, or the tab above it and then the link there.
    // A screen under a tab is reached from that tab, and where the tab has no way to it on screen right now (Standings offers
    // What if only while a game is open) from More, which always has one.
    async visit(to){
      const way=()=>doc.querySelectorAll(`[data-view-target="${to}"]`).some(el=>reader().shown(el))
      if(doc.body.dataset.view!==to){if(PARENT[to]&&doc.body.dataset.view!==PARENT[to])await page.go(PARENT[to]);if(!way()&&PARENT[to]&&PARENT[to]!=='more')await page.go('more');await page.go(to)}
      await page.settle(600)},
    async back(){history.back();await page.settle(400)},
    // The sample's own "Next score": one play, then the page's Refresh, as on the owner's test page.
    async play(){win.dispatchEvent(new PageEvent('message',{data:{sampleDo:'lead'},source:win.parent}));await page.settle(1500)},
    hide(){doc.visibilityState='hidden';doc.dispatchEvent(new PageEvent('visibilitychange',{bubbles:true}))},
    async show(){doc.visibilityState='visible';doc.dispatchEvent(new PageEvent('visibilitychange',{bubbles:true}));await page.settle(1500)},
    close(){
      if(current?.mark!==mark)return
      timers.clear();watchers.clear();process.off('unhandledRejection',rejected);console.error=consoleWas.error;console.warn=consoleWas.warn
      for(const [k,d] of before){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]}
      current=null
    }}
  current=page
  if(boot)await page.settle(2500)
  return page
}
// A pool of another size: the sample's own entries, and more made from them (each a copy of an entry with its picks turned
// round by a few games), so every added entry is a valid sheet of the same games. Fewer: the first of them.
function bigger(config,entries){
  const want=entries-config.participants.length,have=config.fieldEntries;if(!Array.isArray(have)||want===have.length||want<1)return config
  const field=have.slice(0,want)
  for(let i=have.length;i<want;i++){const from=have[(i*7)%have.length],turn=1+i%5,picks=from.pickNumbers.map((n,g)=>{if(!n||g>=12)return n;const game=config.games[g];return(i+g)%turn===0?(n===game.awayNumber?game.homeNumber:game.awayNumber):n});field.push({id:'field-'+String(i+1).padStart(4,'0'),pickNumbers:picks,tiebreak:from.tiebreak===null?null:34+(from.tiebreak+i)%26})}
  return{...config,fieldEntries:field,competitionSize:config.participants.length+field.length,fullFieldEntryCount:field.length}
}
// Revision 2 of the sample week: the organizer corrected DJS (one game and the tiebreak guess) and one entry of the field,
// and recorded both. What the records say leads exactly to the picks published now, as the engine demands.
export const CORRECTED={mine:{id:'djs',game:2,guess:[45,44],at:'2026-12-07T20:40:00Z'},other:{id:'field-0112',game:5,at:'2026-12-07T20:52:30Z'}}
function corrected(config){
  const c=structuredClone(config),records=[]
  const turn=(entry,g)=>{const game=c.games[g],was=entry.pickNumbers.slice();entry.pickNumbers[g]=was[g]===game.awayNumber?game.homeNumber:game.awayNumber;return was}
  const mine=c.participants.find(p=>p.id===CORRECTED.mine.id),other=c.fieldEntries.find(p=>p.id===CORRECTED.other.id)
  const was=turn(mine,CORRECTED.mine.game);mine.tiebreak=CORRECTED.mine.guess[1]
  records.push({entryId:mine.id,priorPickNumbers:was,correctedPickNumbers:mine.pickNumbers.slice(),priorTiebreak:CORRECTED.mine.guess[0],correctedTiebreak:CORRECTED.mine.guess[1],recordedAt:CORRECTED.mine.at,subject:'NEVER SHOWN: a subject line',source:'never-shown@example.com',note:'NEVER SHOWN: free text'})
  const before=turn(other,CORRECTED.other.game)
  records.push({entryId:other.id,priorPickNumbers:before,correctedPickNumbers:other.pickNumbers.slice(),priorTiebreak:other.tiebreak,correctedTiebreak:other.tiebreak+1,recordedAt:CORRECTED.other.at,fileName:'NEVER-SHOWN.xlsx'});other.tiebreak+=1
  c.organizerCorrections=records;return c
}
