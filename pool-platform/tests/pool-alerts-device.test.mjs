// Pool Alerts on one device: the test alert and its receipt, a renewed subscription, immediate alerts after commissioner
// actions, and one browser serving one account (shared browsers, sign-out). The earlier card and worker checks are in
// tests/pool-alerts-core.test.mjs; the server side is alerts-proxy-core.test.mjs and alerts-sender/.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {DEVICE_OWNER_KEY,accountDigest,ownershipDecision,dispatchText,testText,TEST_RECEIVED,platformOf,checkRequestText} from '../pool-alerts-core.js';

const KEY='B'+Buffer.alloc(64,7).toString('base64url');
const ENDPOINT='https://fcm.googleapis.com/fcm/send/dev';
const ACK='AbCdEfGhIjKlMnOpQrStUv';
const settle=()=>new Promise(resolve=>setTimeout(resolve,0));

test('one browser, one account: what a page does with this browser\'s subscription',async()=>{
  const me=await accountDigest('alice'),other=await accountDigest('bob');
  assert.match(me,/^[0-9a-f]{64}$/);
  assert.equal(me,await accountDigest('alice'),'stable');
  assert.notEqual(me,other);
  assert.equal(me.includes('alice'),false,'the account id itself is never kept');
  assert.equal(await accountDigest(''),null);
  assert.equal(await accountDigest(undefined),null);
  const base={me,endpoint:ENDPOINT,enrolled:false,permission:'granted'};
  assert.equal(ownershipDecision({...base,enrolled:true,record:{owner:other}}),'mine','enrolled for this account wins');
  assert.equal(ownershipDecision({...base,record:{owner:other}}),'release','another account enrolled this browser');
  assert.equal(ownershipDecision({...base,record:{owner:other},permission:'denied'}),'release','released whatever the permission');
  assert.equal(ownershipDecision({...base,record:{owner:me}}),'heal','this account, a renewed or expired address');
  assert.equal(ownershipDecision({...base,record:{owner:me},permission:'default'}),'none','never without permission');
  assert.equal(ownershipDecision({...base,record:null}),'none','unknown history: left alone');
  assert.equal(ownershipDecision({...base,me:null,record:{owner:other}}),'none','signed out: nothing decided');
  assert.equal(ownershipDecision({...base,endpoint:null,record:{owner:other}}),'none','no subscription');
});

test('messages: immediate alerts and test results read plainly and never overclaim delivery',()=>{
  assert.equal(dispatchText({status:200,data:{outcome:'ok',sent:3,retrying:1,failed:0,paused:null}}),'Members told now: 3 devices; 1 will be retried automatically.');
  assert.equal(dispatchText({status:200,data:{outcome:'ok',sent:1,retrying:0,failed:0,paused:null}}),'Members told now: 1 device.');
  assert.match(dispatchText({status:200,data:{outcome:'paused',sent:0,retrying:0,failed:0,paused:'database'}}),/paused/);
  assert.match(dispatchText({status:200,data:{outcome:'ok',sent:0,retrying:0,failed:0,paused:null}}),/up to date/);
  assert.equal(dispatchText({status:202,data:{outcome:'pending'}}),'Alerts are on their way.');
  for(const failure of [{status:0},{status:401,data:null},{status:502,data:{error:'x'}},null])assert.match(dispatchText(failure),/within about 30 minutes/);
  assert.match(testText({status:200,data:{outcome:'accepted',status:201}}),/push service accepted it/,'accepted is provider acceptance');
  assert.doesNotMatch(testText({status:200,data:{outcome:'accepted',status:201}}),/received|delivered/i,'never claims the phone showed it');
  for(const outcome of ['expired','not-enrolled','rate-limited','sending-not-configured','not-configured','timeout','failed']){
    const text=testText({status:200,data:{outcome}});
    assert.ok(text.length>20&&!/[a-z]+-[a-z]+/.test(text.replace(/push service|Home Screen|e-mail/g,'')),`${outcome}: ${text}`);
  }
  assert.match(testText({status:401,data:null}),/Sign in again/);
});

// answers: what the route answers request n with ({status,type,body}; the last repeats); by default a plain 200.
// A minimal in-memory IndexedDB (open, upgrade, one store, get and put), enough for the worker's check memory.
function fakeIndexedDB(){
  const stores=new Map();let created=false;
  const later=fn=>setTimeout(fn,0);
  return {stores,open(){
    const request={};
    later(()=>{
      const db={createObjectStore:name=>{stores.set(name,new Map())},close(){},
        transaction:name=>{const store=stores.get(name),tx={objectStore:()=>({
          get:key=>{const r={};later(()=>{r.result=store.get(key);r.onsuccess?.()});return r},put:(value,key)=>{store.set(key,value)}})};
          later(()=>later(()=>tx.oncomplete?.()));return tx}};
      request.result=db;
      if(!created){created=true;request.onupgradeneeded?.()}
      request.onsuccess?.();
    });
    return request;
  }};
}
function loadWorker({answers=null,indexedDB=undefined}={}){
  const shown=[],opened=[],fetched=[],posted=[],subscribed=[];
  const listeners={};
  const windowClient={url:'https://pools.example.test/participant.html',postMessage:message=>posted.push(message),focus:async()=>windowClient,navigate:async url=>url};
  const context={URL,Response,Request:class{},console,JSON,setTimeout,
    caches:{open:async()=>({addAll:async()=>{},put:async()=>{},match:async()=>undefined}),keys:async()=>[],delete:async()=>true},
    fetch:async(url,init)=>{
      fetched.push({url,...init,body:JSON.parse(init.body)});
      const answer=answers&&answers[Math.min(fetched.length,answers.length)-1];
      if(answer instanceof Error)throw answer;
      return answer?new Response(answer.body,{status:answer.status,headers:{'content-type':answer.type}}):new Response('{"ok":true}');
    },
    self:{location:new URL('https://pools.example.test/service-worker.js'),addEventListener:(type,fn)=>{listeners[type]=fn},skipWaiting:()=>{},indexedDB,
      registration:{scope:'https://pools.example.test/',showNotification:async(title,options)=>{shown.push({title,...options})},
        pushManager:{subscribe:async options=>{subscribed.push(options);return {endpoint:'https://fcm.googleapis.com/fcm/send/renewed'}}}},
      clients:{claim:async()=>{},windows:[windowClient],matchAll:async()=>context.self.clients.windows,openWindow:async url=>{opened.push(url)}}}};
  vm.runInNewContext(fs.readFileSync(new URL('../service-worker.js',import.meta.url),'utf8'),context);
  const fire=async(type,event)=>{const waits=[];listeners[type]({...event,waitUntil:p=>waits.push(p)});await Promise.all(waits)};
  return {fire,shown,opened,fetched,posted,subscribed,self:context.self};
}

test('worker: a test alert names nothing, and the device confirms it was shown and tapped',async()=>{
  const w=loadWorker();
  await w.fire('push',{data:{json:()=>({v:1,kind:'test',ack:ACK})}});
  assert.equal(w.shown.length,1);
  const [shown]=w.shown;
  assert.deepEqual([shown.title,shown.body,shown.tag],['Pool Alerts test','This device can receive alerts from your pools.','pool-alert-test']);
  assert.deepEqual([shown.icon,shown.badge],['./app-icon-192.png','./pool-alerts-badge-96.png']);
  assert.deepEqual(w.fetched.map(f=>[f.url,f.method,f.credentials,f.body]),[['https://pools.example.test/api/alerts/ack','POST','omit',{ack:ACK,event:'received'}]],
    'the receipt goes to this site\'s own route, without cookies');
  assert.deepEqual(JSON.parse(JSON.stringify(w.posted)),[{type:TEST_RECEIVED}],'open pages learn the test arrived');
  await w.fire('notificationclick',{notification:{close(){},data:shown.data}});
  assert.deepEqual(w.fetched.at(-1).body,{ack:ACK,event:'opened'});
  assert.equal(w.self.clients.windows.length,1);
});

// A site behind its HOST's own login (Netlify's team login on a preview or staging site) answers a request without cookies with
// the host's login page, a 401 that is not JSON, and never reaches the route. The page handles it the same way
// (tests/pool-alerts-route.test.mjs).
const ACK_URL='https://pools.example.test/api/alerts/ack';
const HOST_LOGIN={status:401,type:'text/html; charset=utf-8',body:'<!DOCTYPE html><title>Login Redirect</title>'};
const ROUTE_OK={status:200,type:'application/json; charset=utf-8',body:'{"ok":true}'};
const receipts=w=>w.fetched.map(f=>[f.url,f.credentials,f.body.event]);

test('worker: behind a host login the receipt is sent once more with this site\'s cookies; the route\'s own answers never are',async()=>{
  // The login page answers the first request of each receipt (the alert's, then the tap's); the route answers the second.
  let w=loadWorker({answers:[HOST_LOGIN,ROUTE_OK,HOST_LOGIN,ROUTE_OK]});
  await w.fire('push',{data:{json:()=>({v:1,kind:'test',ack:ACK})}});
  assert.deepEqual(receipts(w),[[ACK_URL,'omit','received'],[ACK_URL,'same-origin','received']],'without cookies first, then with them');
  assert.deepEqual(w.fetched[1].body,w.fetched[0].body,'the identical receipt');
  assert.equal(w.shown.length,1,'the alert was shown either way');
  assert.deepEqual(JSON.parse(JSON.stringify(w.posted)),[{type:TEST_RECEIVED}],'and open pages learn of it');
  // The tap's receipt goes through the same two steps.
  await w.fire('notificationclick',{notification:{close(){},data:w.shown[0].data}});
  assert.deepEqual(receipts(w).slice(2),[[ACK_URL,'omit','opened'],[ACK_URL,'same-origin','opened']]);
  // A host that keeps asking for its login: once more, never a third time.
  w=loadWorker({answers:[HOST_LOGIN]});
  await w.fire('push',{data:{json:()=>({v:1,kind:'test',ack:ACK})}});
  assert.deepEqual(receipts(w),[[ACK_URL,'omit','received'],[ACK_URL,'same-origin','received']]);
  assert.equal(w.shown.length,1,'a refused receipt never costs the notification');
  // The route's own refusals (JSON, any status) are final, and so is a network failure.
  for(const answer of [{status:401,type:'application/json; charset=utf-8',body:'{"error":"x"}'},{status:429,type:'application/json',body:'{}'},{status:502,type:'text/html',body:'bad gateway'},new TypeError('offline')]){
    w=loadWorker({answers:[answer,ROUTE_OK]});
    await w.fire('push',{data:{json:()=>({v:1,kind:'test',ack:ACK})}});
    assert.deepEqual(receipts(w),[[ACK_URL,'omit','received']],`${answer.status??answer.message}: asked once`);
    assert.equal(w.shown.length,1);
  }
});

test('worker: only a test alert with a well-formed value sends a receipt; every alert has the icons',async()=>{
  const w=loadWorker();
  for(const payload of [{v:1,kind:'announcement',pool:'alpha-pickem',name:'Alpha',ack:ACK},{v:1,kind:'test',ack:'../../x'},{v:1,kind:'test'},{v:2,kind:'test',ack:ACK}]){
    await w.fire('push',{data:{json:()=>payload}});
  }
  assert.equal(w.fetched.length,0,'no receipt for a pool alert, a malformed value or an unknown version');
  assert.deepEqual(w.shown.map(n=>n.data.ack??null),[null,null,null,null]);
  assert.ok(w.shown.every(n=>n.icon==='./app-icon-192.png'&&n.badge==='./pool-alerts-badge-96.png'));
  assert.equal(w.shown[0].title,'New announcement');
  assert.equal(w.shown[3].title,'Pool update','an unknown version is a generic notice');
  await w.fire('notificationclick',{notification:{close(){},data:w.shown[0].data}});
  assert.equal(w.fetched.length,0,'tapping a pool alert sends nothing');
});

test('worker: a renewed subscription is subscribed again with the same key',async()=>{
  const w=loadWorker();
  const key=new Uint8Array([4,1,2,3]).buffer;
  await w.fire('pushsubscriptionchange',{oldSubscription:{options:{applicationServerKey:key}},newSubscription:null});
  assert.equal(w.subscribed.length,1);
  assert.equal(w.subscribed[0].userVisibleOnly,true);
  assert.equal(w.subscribed[0].applicationServerKey,key,'the same key object the old subscription used');
  await w.fire('pushsubscriptionchange',{oldSubscription:null,newSubscription:null});
  await w.fire('pushsubscriptionchange',{oldSubscription:{options:{applicationServerKey:key}},newSubscription:{endpoint:'x'}});
  assert.equal(w.subscribed.length,1,'nothing to do without the old key, or when the browser already made a new one');
});

// A stand-in DOM, just enough for the cards.
class El{
  constructor(attrs={}){this.attrs=attrs;this.children=[];this.listeners={};this.textContent='';this.value='';this.checked=false;this.disabled=false;
    const classes=new Set(attrs.class?attrs.class.split(' '):[]);
    this.classList={contains:c=>classes.has(c),add:c=>classes.add(c),remove:c=>classes.delete(c),toggle:(c,on)=>on?classes.add(c):classes.delete(c)};
    this.dataset={...(attrs.pref?{pref:attrs.pref}:{})};}
  addEventListener(type,fn){this.listeners[type]=fn}
  append(...nodes){this.children.push(...nodes)}
  replaceChildren(...nodes){this.children=nodes}
  querySelector(){return null}
}
globalThis.document={createElement:()=>new El()};
const SELECTORS=['[data-alerts-status]','[data-alerts-enable]','[data-alerts-disable]','[data-alerts-test]','[data-alerts-check]','[data-alerts-prefs]','[data-alerts-list]','[data-alerts-empty]'];
function participantCard(){
  const els=Object.fromEntries(SELECTORS.map(s=>[s,new El(/enable|disable|test|check|prefs|empty/.test(s)?{class:'hidden'}:{})]));
  const root=new El({class:'hidden'});root.querySelector=s=>els[s]??null;
  return {root,els};
}
function browser({subscription=null,permission='granted',stored=null}={}){
  const storage=new Map(stored?[[DEVICE_OWNER_KEY,JSON.stringify(stored)]]:[]);
  const messages=[];
  const state={subscription,unsubscribed:0};
  const pushManager={getSubscription:async()=>state.subscription,subscribe:async()=>state.subscription};
  return {state,messages,storage,
    navigator:{userAgent:'Mozilla/5.0 (X11; Linux x86_64) Chrome/130',platform:'Linux x86_64',maxTouchPoints:0,
      serviceWorker:{ready:Promise.resolve({pushManager}),getRegistration:async()=>({pushManager}),addEventListener:(type,fn)=>messages.push([type,fn])}},
    matchMedia:()=>({matches:false}),PushManager:function(){},Notification:{permission,requestPermission:async()=>permission},
    localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}};
}
const subscriptionAt=(win,endpoint)=>({endpoint,options:{},toJSON:()=>({endpoint,keys:{p256dh:'p',auth:'a'}}),
  unsubscribe:async()=>{win.state.unsubscribed++;win.state.subscription=null;return true}});
function clientFor(user,{enrolledFor=new Map(),alerts=null}={}){
  const calls=[];
  return {calls,boundSession:user?{user:{id:user}}:null,
    ...(alerts?{alerts:async(route,body)=>{calls.push(['alerts',route,body]);return alerts(route,body)}}:{}),
    rpc:async(name,args,options)=>{
      calls.push([name,args,options?.write===true]);
      if(name==='pool_platform_alerts_config')return {available:true,vapidPublicKey:KEY};
      if(name==='pool_platform_alerts_my_settings')return {deviceEnrolled:enrolledFor.get(args.p_endpoint)===user,pools:[{poolId:'pool-1',weekOpen:true,picksVisible:true,results:true,announcements:true}]};
      if(name==='pool_platform_alerts_register_device'){enrolledFor.set(args.p_endpoint,user);return {enrolled:true}}
      if(name==='pool_platform_alerts_remove_device'){const had=enrolledFor.get(args.p_endpoint)===user;if(had)enrolledFor.delete(args.p_endpoint);return {removed:had}}
      if(name==='pool_platform_alerts_announcements')return [];
      return {};
    }};
}

test('participant card: a test alert goes to this device only, and the page says what is proven',async()=>{
  const {createParticipantAlerts}=await import('../pool-alerts.js');
  const win=browser();win.state.subscription=subscriptionAt(win,ENDPOINT);
  const me=await accountDigest('alice');
  const client=clientFor('alice',{enrolledFor:new Map([[ENDPOINT,'alice']]),alerts:async()=>({status:200,data:{outcome:'accepted',status:201}})});
  const {root,els}=participantCard();
  const card=createParticipantAlerts(root,{client,win});
  await card.show({poolId:'pool-1'});await settle();
  assert.equal(els['[data-alerts-test]'].classList.contains('hidden'),false,'offered while alerts are on');
  assert.deepEqual(JSON.parse(win.storage.get(DEVICE_OWNER_KEY)),{owner:me,endpoint:ENDPOINT},'the page remembers whose browser this is (a digest)');
  await els['[data-alerts-test]'].listeners.click();
  assert.deepEqual(client.calls.filter(c=>c[0]==='alerts'),[['alerts','test',{endpoint:ENDPOINT}]]);
  assert.match(els['[data-alerts-status]'].textContent,/push service accepted it/);
  // The worker reports the test arrived.
  const [type,onMessage]=win.messages[0];
  assert.equal(type,'message');
  onMessage({data:{type:TEST_RECEIVED}});
  assert.match(els['[data-alerts-status]'].textContent,/^This device received the test alert/);
  // Without the same-origin routes (an older client), the test is simply not offered.
  const plain=clientFor('alice',{enrolledFor:new Map([[ENDPOINT,'alice']])});
  const other=participantCard();
  const card2=createParticipantAlerts(other.root,{client:plain,win});
  await card2.show({poolId:'pool-1'});await settle();
  assert.equal(other.els['[data-alerts-test]'].classList.contains('hidden'),true);
});

test('participant card: another account\'s alerts stop on a shared browser; this account\'s renewed address is enrolled again',async()=>{
  const {createParticipantAlerts}=await import('../pool-alerts.js');
  // bob turned alerts on in this browser, then alice signs in here.
  const shared=browser({stored:{owner:await accountDigest('bob'),endpoint:ENDPOINT}});shared.state.subscription=subscriptionAt(shared,ENDPOINT);
  const alice=clientFor('alice',{enrolledFor:new Map([[ENDPOINT,'bob']])});
  const {root,els}=participantCard();
  await createParticipantAlerts(root,{client:alice,win:shared}).show({poolId:'pool-1'});await settle();
  assert.equal(shared.state.unsubscribed,1,'bob\'s subscription is cancelled: his pools no longer reach alice\'s screen');
  assert.equal(shared.storage.has(DEVICE_OWNER_KEY),false);
  assert.equal(alice.calls.some(c=>c[0]==='pool_platform_alerts_register_device'),false,'alice is not enrolled without asking');
  assert.match(els['[data-alerts-status]'].textContent,/^Alerts are off/);
  assert.equal(els['[data-alerts-enable]'].classList.contains('hidden'),false,'alice can turn alerts on for herself');

  // alice's own browser: the push service renewed the address, which the database does not know yet.
  const renewed='https://fcm.googleapis.com/fcm/send/renewed';
  const own=browser({stored:{owner:await accountDigest('alice'),endpoint:ENDPOINT}});own.state.subscription=subscriptionAt(own,renewed);
  const client=clientFor('alice',{enrolledFor:new Map([[ENDPOINT,'alice']])});
  const card=participantCard();
  await createParticipantAlerts(card.root,{client,win:own}).show({poolId:'pool-1'});await settle();
  assert.deepEqual(client.calls.find(c=>c[0]==='pool_platform_alerts_register_device'),
    ['pool_platform_alerts_register_device',{p_endpoint:renewed,p_p256dh:'p',p_auth:'a'},true],'enrolled again, silently');
  assert.equal(JSON.parse(own.storage.get(DEVICE_OWNER_KEY)).endpoint,renewed);
  assert.match(card.els['[data-alerts-status]'].textContent,/^Alerts are on/);

  // Permission withdrawn in the browser's settings: nothing is enrolled behind the member's back.
  const blocked=browser({permission:'default',stored:{owner:await accountDigest('alice'),endpoint:ENDPOINT}});blocked.state.subscription=subscriptionAt(blocked,renewed);
  const quiet=clientFor('alice');
  await createParticipantAlerts(participantCard().root,{client:quiet,win:blocked}).show({poolId:'pool-1'});await settle();
  assert.equal(quiet.calls.some(c=>c[0]==='pool_platform_alerts_register_device'),false);
});

test('sign-out: this browser stops receiving this account\'s alerts, and never touches another account\'s',async()=>{
  const {forgetThisDevice}=await import('../pool-alerts.js');
  const win=browser({stored:{owner:await accountDigest('alice'),endpoint:ENDPOINT}});win.state.subscription=subscriptionAt(win,ENDPOINT);
  const client=clientFor('alice',{enrolledFor:new Map([[ENDPOINT,'alice']])});
  assert.equal(await forgetThisDevice(client,{win}),true);
  assert.deepEqual(client.calls,[['pool_platform_alerts_remove_device',{p_endpoint:ENDPOINT},true]]);
  assert.equal(win.state.unsubscribed,1);
  assert.equal(win.storage.has(DEVICE_OWNER_KEY),false);
  // bob enrolled this browser; alice signing out leaves bob's alerts alone.
  const shared=browser({stored:{owner:await accountDigest('bob'),endpoint:ENDPOINT}});shared.state.subscription=subscriptionAt(shared,ENDPOINT);
  const other=clientFor('alice');
  assert.equal(await forgetThisDevice(other,{win:shared}),false);
  assert.deepEqual([other.calls.length,shared.state.unsubscribed],[0,0]);
  // A failing server never blocks signing out, and the wait is bounded.
  const slow=browser();slow.state.subscription=subscriptionAt(slow,ENDPOINT);
  const hanging={boundSession:{user:{id:'alice'}},rpc:()=>new Promise(()=>{})};
  const started=Date.now();
  assert.equal(await forgetThisDevice(hanging,{win:slow,timeoutMs:50}),false);
  assert.ok(Date.now()-started<1000);
  const failing={boundSession:{user:{id:'alice'}},rpc:async()=>{throw new Error('offline')}};
  const gone=browser();gone.state.subscription=subscriptionAt(gone,ENDPOINT);
  assert.equal(await forgetThisDevice(failing,{win:gone}),true,'the subscription is still cancelled');
  assert.equal(gone.state.unsubscribed,1);
});

test('commissioner card: posting tells members now through the same-origin route, and says what happened',async()=>{
  const {createAnnouncementsCard,dispatchAlerts}=await import('../pool-alerts.js');
  const els=Object.fromEntries(['[data-announce-form]','[data-announce-title]','[data-announce-body]','[data-announce-status]','[data-announce-list]','[data-announce-submit]'].map(s=>[s,new El()]));
  const root=new El({class:'hidden'});root.querySelector=s=>els[s]??null;
  const client=clientFor('commish',{alerts:async route=>route==='dispatch'?{status:200,data:{outcome:'ok',sent:2,retrying:0,failed:0,paused:null}}:{status:404}});
  const card=createAnnouncementsCard(root,{client});
  card.show({poolId:'pool-1',canPost:true});await settle();
  els['[data-announce-title]'].value='Week 12 reminder';els['[data-announce-body]'].value='Picks lock Sunday.';
  await els['[data-announce-form]'].listeners.submit({preventDefault(){}});
  const order=client.calls.map(c=>c[0]==='alerts'?`alerts:${c[1]}`:c[0]);
  assert.ok(order.indexOf('pool_platform_alerts_post_announcement')<order.indexOf('alerts:dispatch'),'only after the post succeeded');
  assert.equal(els['[data-announce-status]'].textContent,'Posted. Everyone sees it on their pool page. Members told now: 2 devices.');
  // A failed or missing route never fails the post.
  assert.deepEqual(await dispatchAlerts({alerts:async()=>{throw new Error('offline')}}),{status:0});
  assert.deepEqual(await dispatchAlerts({}),{status:0});
});

// ------------------------------------------------------------------------------------- the owner's device checks
const CHECK_RELEASE={v:1,kind:'results_final',pool:'alpha-pickem',name:'Alpha Pickem',season:2026,week:9,revision:2};
const VALUES=['AAAAAAAAAAAAAAAAAAAAAA','BBBBBBBBBBBBBBBBBBBBBB','CCCCCCCCCCCCCCCCCCCCCC','DDDDDDDDDDDDDDDDDDDDDD'];

test('worker: an owner\'s check reads "Device check", sends both receipts, and knows an exact repeat even after the first was tapped',async()=>{
  const w=loadWorker({indexedDB:fakeIndexedDB()});
  await w.fire('push',{data:{json:()=>({...CHECK_RELEASE,ack:VALUES[0]})}});
  assert.deepEqual([w.shown[0].title,w.shown[0].body,w.shown[0].tag],['Week 9 results are in','Device check · Alpha Pickem','pool-alert-alpha-pickem-results_final-9']);
  assert.deepEqual(w.fetched.map(f=>[f.url,f.credentials,f.body]),[[ACK_URL,'omit',{ack:VALUES[0],event:'received',repeat:false}]],'a first showing');
  assert.deepEqual(JSON.parse(JSON.stringify(w.posted)),[],'a check is not a member\'s test: open pages are not told');
  await w.fire('notificationclick',{notification:{close(){},data:w.shown[0].data}});
  assert.deepEqual(w.fetched.at(-1).body,{ack:VALUES[0],event:'opened'},'tapped');
  assert.equal(w.opened.length+w.self.clients.windows.length>0,true);
  // The exact repeat: the same tag (it replaces the first if still shown), and the device says it had shown it already.
  await w.fire('push',{data:{json:()=>({...CHECK_RELEASE,ack:VALUES[1]})}});
  assert.equal(w.shown[1].tag,w.shown[0].tag,'one notification for the week, not two');
  assert.deepEqual(w.fetched.at(-1).body,{ack:VALUES[1],event:'received',repeat:true},'a repeat');
  // A correction is a different alert, and new.
  await w.fire('push',{data:{json:()=>({...CHECK_RELEASE,kind:'results_corrected',revision:3,ack:VALUES[2]})}});
  assert.deepEqual([w.shown[2].title,w.shown[2].body],['Week 9 results were corrected','Device check · Alpha Pickem']);
  assert.deepEqual(w.fetched.at(-1).body,{ack:VALUES[2],event:'received',repeat:false});
  // A test check is a member's test as before: no repeat flag, and open pages learn it arrived.
  await w.fire('push',{data:{json:()=>({v:1,kind:'test',ack:VALUES[3]})}});
  assert.deepEqual(w.fetched.at(-1).body,{ack:VALUES[3],event:'received'});
  assert.deepEqual(JSON.parse(JSON.stringify(w.posted)),[{type:TEST_RECEIVED}]);
});

test('worker: only a results alert of a named pool with a well-formed value is a check; without IndexedDB a repeat never passes as one',async()=>{
  const w=loadWorker({indexedDB:fakeIndexedDB()});
  for(const payload of [{...CHECK_RELEASE,kind:'announcement',ack:VALUES[0]},{...CHECK_RELEASE,kind:'week_open',ack:VALUES[0]},{...CHECK_RELEASE,pool:'',ack:VALUES[0]},
    {...CHECK_RELEASE,ack:'../x'},{...CHECK_RELEASE},{...CHECK_RELEASE,v:2,ack:VALUES[0]}]){
    await w.fire('push',{data:{json:()=>payload}});
  }
  assert.equal(w.fetched.length,0,'no receipt for a pool\'s own alert, a malformed value, no pool or an unknown version');
  assert.ok(w.shown.every(n=>!/Device check/.test(n.body)),'and none reads as a check');
  const none=loadWorker();
  for(const value of VALUES.slice(0,2))await none.fire('push',{data:{json:()=>({...CHECK_RELEASE,ack:value})}});
  assert.deepEqual(none.fetched.map(f=>f.body.repeat),[false,false],'no memory: a repeat reads as a first showing, which fails the owner\'s repeat check');
  assert.equal(none.shown.length,2,'the alert is shown either way');
  // An IndexedDB that never answers holds the notification back at most 1.5 s, and the repeat again reads as new.
  const stuck=loadWorker({indexedDB:{open:()=>({})}});
  const started=Date.now();
  await stuck.fire('push',{data:{json:()=>({...CHECK_RELEASE,ack:VALUES[0]})}});
  assert.equal(stuck.shown.length,1);
  assert.ok(Date.now()-started<3000,'shown without waiting for IndexedDB');
  assert.deepEqual(stuck.fetched.map(f=>f.body.repeat),[false]);
});

test('participant card: this device asks for the owner\'s device check and shows its code',async()=>{
  const {createParticipantAlerts}=await import('../pool-alerts.js');
  const win=browser();win.state.subscription=subscriptionAt(win,ENDPOINT);
  win.navigator.userAgent='Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36';
  const client=clientFor('alice',{enrolledFor:new Map([[ENDPOINT,'alice']])});
  const rpc=client.rpc;
  client.rpc=async(name,args,options)=>name==='pool_platform_alerts_request_check'?(client.calls.push([name,args,options?.write===true]),{requested:true,code:'7BBP-SBWX',listedForHours:24}):rpc(name,args,options);
  const {root,els}=participantCard();
  const card=createParticipantAlerts(root,{client,win});
  await card.show({poolId:'pool-1'});await settle();
  assert.equal(els['[data-alerts-check]'].classList.contains('hidden'),false,'offered while alerts are on');
  await els['[data-alerts-check]'].listeners.click();
  assert.deepEqual(client.calls.find(c=>c[0]==='pool_platform_alerts_request_check'),
    ['pool_platform_alerts_request_check',{p_endpoint:ENDPOINT,p_platform:'android'},true],'this device, its platform as its own browser reports it');
  assert.match(els['[data-alerts-status]'].textContent,/This device's code is 7BBP-SBWX\..*24 hours/);
  // Alerts off: the request is not offered, and a refusal is worded plainly.
  const off=participantCard();
  const card2=createParticipantAlerts(off.root,{client:clientFor('alice'),win:browser()});
  await card2.show({poolId:'pool-1'});await settle();
  assert.equal(off.els['[data-alerts-check]'].classList.contains('hidden'),true);
  client.rpc=async name=>{if(name==='pool_platform_alerts_request_check')throw Object.assign(new Error('device_not_enrolled'),{code:'device_not_enrolled'});return rpc(name)};
  await els['[data-alerts-check]'].listeners.click();
  assert.match(els['[data-alerts-status]'].textContent,/not signed up for alerts on this account/);
});

test('platform and request wording: phones by their own browser\'s report, codes only when well formed',()=>{
  const win=(userAgent,extra={})=>({navigator:{userAgent,maxTouchPoints:0,...extra}});
  assert.equal(platformOf(win('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1')),'ios');
  assert.equal(platformOf(win('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15',{maxTouchPoints:5})),'ios','iPadOS reports a Mac');
  assert.equal(platformOf(win('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15')),'desktop');
  assert.equal(platformOf(win('Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/141.0 Mobile Safari/537.36')),'android');
  assert.equal(platformOf(win('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/141.0 Safari/537.36')),'desktop');
  assert.equal(platformOf({}),'desktop');
  assert.match(checkRequestText({code:'ABCD-EF23'}),/ABCD-EF23/);
  for(const bad of [null,{},{code:'abcd-ef23'},{code:'<b>X</b>'}])assert.equal(checkRequestText(bad),'The device check could not be requested. Try again.');
});
