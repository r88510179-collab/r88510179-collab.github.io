// Pool Alerts in the browser: what a device can do, what reaches the database, what the lock screen shows, and the
// two page cards (with a minimal stand-in DOM). The database rules are tests/fixtures/pool-alerts-db-fixture.sql.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {ALERT_KINDS,alertSupport,vapidKeyBytes,registrationArgs,preferenceArgs,alertErrorText,notificationText,SUPPORT_TEXT} from '../pool-alerts-core.js';

const KEY='B'+Buffer.alloc(64,7).toString('base64url');
const win=({ua='Mozilla/5.0 (X11; Linux x86_64) Chrome/130',platform='Linux x86_64',touch=0,standalone=false,push=true,permission='default'}={})=>({
  navigator:{userAgent:ua,platform,maxTouchPoints:touch,standalone,...(push?{serviceWorker:{}}:{})},
  matchMedia:()=>({matches:standalone}),...(push?{PushManager:function(){},Notification:{permission}}:{})});

test('support: push-capable browsers, blocked notifications, and the iPhone Home Screen rule',()=>{
  assert.equal(alertSupport(win()),'supported');
  assert.equal(alertSupport(win({permission:'denied'})),'blocked');
  const iphone='Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';
  assert.equal(alertSupport(win({ua:iphone,push:false})),'ios-home-screen');
  assert.equal(alertSupport(win({ua:'Mozilla/5.0 (Macintosh) Safari',platform:'MacIntel',touch:5,push:false})),'ios-home-screen','iPadOS');
  assert.equal(alertSupport(win({ua:iphone,standalone:true})),'supported','the Home Screen app on iOS 16.4+');
  assert.equal(alertSupport(win({push:false})),'unsupported');
  assert.equal(alertSupport(undefined),'unsupported');
  for(const state of ['blocked','ios-home-screen','unsupported'])assert.ok(SUPPORT_TEXT[state].length>20);
});

test('subscription: the VAPID key the database recorded, and only endpoint and keys go to the database',()=>{
  const bytes=vapidKeyBytes(KEY);
  assert.equal(bytes.length,65);assert.equal(bytes[0],4);
  for(const bad of ['',null,'A'+KEY.slice(1),KEY.slice(0,80),KEY+'A'])assert.throws(()=>vapidKeyBytes(bad),/invalid_vapid_key/);
  const sub={toJSON:()=>({endpoint:'https://fcm.googleapis.com/fcm/send/x',expirationTime:null,keys:{p256dh:'p',auth:'a'}})};
  assert.deepEqual(registrationArgs(sub),{p_endpoint:'https://fcm.googleapis.com/fcm/send/x',p_p256dh:'p',p_auth:'a'});
  assert.throws(()=>registrationArgs({endpoint:'x'}),/invalid_push_subscription/);
  assert.deepEqual(ALERT_KINDS.map(k=>k.arg),['p_week_open','p_picks_visible','p_results','p_announcements']);
  assert.deepEqual(preferenceArgs('pool-1',{weekOpen:true,picksVisible:false,results:true,announcements:true},{results:false}),
    {p_pool_id:'pool-1',p_week_open:true,p_picks_visible:false,p_results:false,p_announcements:true});
});

test('messages: each server refusal reads plainly; no raw code is ever shown',()=>{
  for(const code of ['device_limit_reached','invalid_push_subscription','pool_not_found','announcement_not_allowed','invalid_announcement','announcement_limit_reached','device_not_enrolled','no_pool_for_check','invalid_platform']){
    const text=alertErrorText(Object.assign(new Error('x'),{code}));
    assert.doesNotMatch(text,/_/,code);assert.ok(text.length>20,code);
  }
  assert.equal(alertErrorText(Object.assign(new Error('some_unknown_code'),{code:'some_unknown_code'})),'Pool Alerts could not be updated. Try again.');
  assert.equal(alertErrorText(new Error('Your sign-in could not be confirmed. Try again.')),'Your sign-in could not be confirmed. Try again.');
});

// The worker's own copy of the text, run as the browser runs it.
function loadWorker(){
  const shown=[],opened=[],navigated=[];
  const listeners={};
  const client={url:'https://pools.example.test/participant.html',focus:async()=>client,navigate:async url=>{navigated.push(url);return client}};
  const context={URL,Response,Request:class{},console,
    caches:{open:async()=>({addAll:async()=>{},put:async()=>{},match:async()=>undefined}),keys:async()=>[],delete:async()=>true},
    fetch:async()=>new Response(''),
    self:{location:new URL('https://pools.example.test/service-worker.js'),addEventListener:(type,fn)=>{listeners[type]=fn},skipWaiting:()=>{},
      registration:{scope:'https://pools.example.test/',showNotification:async(title,options)=>{shown.push({title,...options})}},
      clients:{claim:async()=>{},windows:[],matchAll:async()=>context.self.clients.windows,openWindow:async url=>{opened.push(url)}}}};
  vm.runInNewContext(fs.readFileSync(new URL('../service-worker.js',import.meta.url),'utf8'),context);
  const fire=async(type,event)=>{const waits=[];listeners[type]({...event,waitUntil:p=>waits.push(p)});await Promise.all(waits)};
  return {fire,shown,opened,navigated,client,self:context.self};
}

test('lock screen: the worker shows the kind, the pool and the week, exactly as the page module describes them',async()=>{
  const w=loadWorker();
  const payloads=[{v:1,kind:'week_open',pool:'alpha-pickem',name:'Alpha Pickem',season:2026,week:14},
    {v:1,kind:'picks_visible',pool:'alpha-pickem',name:'Alpha Pickem',season:2026,week:15},
    {v:1,kind:'results_final',pool:'alpha-pickem',name:'Alpha Pickem',season:2026,week:13,revision:1},
    {v:1,kind:'results_corrected',pool:'alpha-pickem',name:'Alpha Pickem',season:2026,week:13,revision:2},
    {v:1,kind:'announcement',pool:'beta-survivor',name:'Beta Survivor'}];
  for(const payload of payloads)await w.fire('push',{data:{json:()=>payload}});
  assert.deepEqual(w.shown.map(n=>({title:n.title,body:n.body})),payloads.map(notificationText));
  assert.deepEqual(w.shown.map(n=>n.data.url),[...Array(4).fill('https://pools.example.test/participant.html?pool=alpha-pickem'),
    'https://pools.example.test/participant.html?pool=beta-survivor']);
  assert.deepEqual(w.shown.map(n=>n.tag),['pool-alert-alpha-pickem-week_open-14','pool-alert-alpha-pickem-picks_visible-15',
    'pool-alert-alpha-pickem-results_final-13','pool-alert-alpha-pickem-results_corrected-13','pool-alert-beta-survivor-announcement-x']);
  // Malformed, unknown or hostile payloads still show a notification, and never a crafted link.
  for(const data of [null,{json:()=>{throw new SyntaxError('x')}},{json:()=>({v:2,kind:'week_open'})},
    {json:()=>({v:1,kind:'week_open',pool:'../../evil',name:'x'.repeat(200),week:3})}])await w.fire('push',{data});
  const tail=w.shown.slice(-4);
  assert.deepEqual(tail.slice(0,3).map(n=>[n.title,n.data.url]),Array(3).fill(['Pool update','https://pools.example.test/participant.html']));
  assert.equal(tail[3].data.url,'https://pools.example.test/participant.html','an invalid pool slug never reaches the link');
  assert.equal(tail[3].body.length,40,'a long name is cut short');
});

test('a tap opens that pool in an open window of this site, or a new one; never another origin',async()=>{
  const w=loadWorker();
  const tap=url=>w.fire('notificationclick',{notification:{close(){},data:{url}}});
  await tap('https://pools.example.test/participant.html?pool=alpha-pickem');
  assert.deepEqual(w.opened,['https://pools.example.test/participant.html?pool=alpha-pickem'],'no window open: a new one');
  w.self.clients.windows=[w.client];
  await tap('https://pools.example.test/participant.html?pool=beta-survivor');
  assert.deepEqual(w.navigated,['https://pools.example.test/participant.html?pool=beta-survivor'],'an open window is focused and moved');
  await tap('https://evil.example/phish');
  assert.equal(w.navigated.at(-1),'https://pools.example.test/participant.html','another origin is never opened');
});

// A stand-in DOM, just enough for the two cards.
class El{
  constructor(attrs={}){this.attrs=attrs;this.children=[];this.listeners={};this.textContent='';this.value='';this.checked=false;this.disabled=false;
    const classes=new Set(attrs.class?attrs.class.split(' '):[]);this.className='';
    this.classList={contains:c=>classes.has(c),add:c=>classes.add(c),remove:c=>classes.delete(c),toggle:(c,on)=>on?classes.add(c):classes.delete(c)};
    this.dataset={...(attrs.pref?{pref:attrs.pref}:{})};}
  addEventListener(type,fn){this.listeners[type]=fn}
  append(...nodes){this.children.push(...nodes)}
  replaceChildren(...nodes){this.children=nodes}
  get text(){return this.textContent+this.children.map(c=>c.text).join('')}
}
globalThis.document={createElement:()=>new El()};
function card(selectors){const els=Object.fromEntries(selectors.map(s=>[s,new El(s.includes('enable')||s.includes('disable')||s.includes('prefs')||s.includes('empty')?{class:'hidden'}:{})]));
  const root=new El({class:'hidden'});root.querySelector=s=>els[s]??null;return {root,els};}
const settle=()=>new Promise(r=>setTimeout(r,0));

test('commissioner card: post, list and withdraw through the RPCs; a refusal reads plainly',async()=>{
  const {createAnnouncementsCard}=await import('../pool-alerts.js');
  const {root,els}=card(['[data-announce-form]','[data-announce-title]','[data-announce-body]','[data-announce-status]','[data-announce-list]','[data-announce-submit]']);
  const calls=[];let items=[{id:'a1',title:'Week 12 reminder',body:'Picks lock Sunday.',createdAt:'2026-11-26T18:00:00Z'}];
  const client={rpc:async(name,args,options)=>{calls.push([name,args,options?.write===true]);
    if(name==='pool_platform_alerts_post_announcement'&&args.p_title==='No')throw Object.assign(new Error('x'),{code:'invalid_announcement'});
    if(name==='pool_platform_alerts_announcements')return items;return {}}};
  const panel=createAnnouncementsCard(root,{client});
  panel.show({poolId:'pool-1',canPost:true});await settle();
  assert.equal(root.classList.contains('hidden'),false);
  assert.match(els['[data-announce-list]'].text,/Week 12 reminder.*Picks lock Sunday\./);
  els['[data-announce-title]'].value='Payment reminder';els['[data-announce-body]'].value='Settle up.';
  await els['[data-announce-form]'].listeners.submit({preventDefault(){}});
  assert.deepEqual(calls.find(c=>c[0]==='pool_platform_alerts_post_announcement'),
    ['pool_platform_alerts_post_announcement',{p_pool_id:'pool-1',p_title:'Payment reminder',p_body:'Settle up.'},true]);
  assert.match(els['[data-announce-status]'].textContent,/^Posted\./);
  els['[data-announce-title]'].value='No';
  await els['[data-announce-form]'].listeners.submit({preventDefault(){}});
  assert.match(els['[data-announce-status]'].textContent,/3 to 80 characters/);
  const withdraw=els['[data-announce-list]'].children[0].children.at(-1);
  await withdraw.listeners.click();
  assert.deepEqual(calls.find(c=>c[0]==='pool_platform_alerts_withdraw_announcement'),
    ['pool_platform_alerts_withdraw_announcement',{p_pool_id:'pool-1',p_announcement_id:'a1'},true]);
  panel.show({poolId:'pool-2',canPost:false});await settle();
  assert.equal(els['[data-announce-form]'].classList.contains('hidden'),true,'staff without the commissioner role only read');
  assert.equal(els['[data-announce-list]'].children[0].children.some(c=>c.textContent==='Withdraw'),false);
  panel.hide();
  assert.equal(root.classList.contains('hidden'),true);
});

test('participant card: turn alerts on (permission inside the tap), choose kinds per pool, turn them off',async()=>{
  const {createParticipantAlerts}=await import('../pool-alerts.js');
  const {root,els}=card(['[data-alerts-status]','[data-alerts-enable]','[data-alerts-disable]','[data-alerts-prefs]','[data-alerts-list]','[data-alerts-empty]']);
  const boxes=Object.fromEntries(ALERT_KINDS.map(k=>[k.key,new El({pref:k.key})]));
  els['[data-alerts-prefs]'].querySelector=s=>boxes[/data-pref="(\w+)"/.exec(s)[1]];
  let subscription=null,enrolled=false;const calls=[],order=[];
  const pushManager={getSubscription:async()=>subscription,subscribe:async options=>{order.push('subscribe');assert.equal(options.userVisibleOnly,true);
    subscription={endpoint:'https://fcm.googleapis.com/fcm/send/dev',options,toJSON:()=>({endpoint:'https://fcm.googleapis.com/fcm/send/dev',keys:{p256dh:'p',auth:'a'}}),
      unsubscribe:async()=>{order.push('unsubscribe');subscription=null}};return subscription}};
  const browser=win();
  browser.navigator.serviceWorker={ready:Promise.resolve({pushManager})};
  browser.Notification={permission:'default',requestPermission:async()=>{order.push('permission');return 'granted'}};
  const client={rpc:async(name,args,options)=>{calls.push([name,args,options?.write===true]);
    if(name==='pool_platform_alerts_config')return {available:true,vapidPublicKey:KEY};
    if(name==='pool_platform_alerts_register_device'){enrolled=true;return {enrolled:true}}
    if(name==='pool_platform_alerts_remove_device'){enrolled=false;return {removed:true}}
    if(name==='pool_platform_alerts_my_settings')return {deviceEnrolled:enrolled&&args.p_endpoint==='https://fcm.googleapis.com/fcm/send/dev',
      pools:[{poolId:'pool-1',weekOpen:false,picksVisible:true,results:true,announcements:true}]};
    if(name==='pool_platform_alerts_set_preferences')return {poolId:'pool-1',weekOpen:false,picksVisible:true,results:false,announcements:true};
    if(name==='pool_platform_alerts_announcements')return [];return {}}};
  const alerts=createParticipantAlerts(root,{client,win:browser});
  await alerts.show({poolId:'pool-1'});await settle();
  assert.equal(els['[data-alerts-enable]'].classList.contains('hidden'),false,'offered');
  assert.equal(els['[data-alerts-empty]'].classList.contains('hidden'),false,'no announcements yet');
  await els['[data-alerts-enable]'].listeners.click();
  assert.deepEqual(order,['permission','subscribe'],'permission is asked first, inside the tap');
  assert.deepEqual(calls.find(c=>c[0]==='pool_platform_alerts_register_device'),
    ['pool_platform_alerts_register_device',{p_endpoint:'https://fcm.googleapis.com/fcm/send/dev',p_p256dh:'p',p_auth:'a'},true]);
  assert.match(els['[data-alerts-status]'].textContent,/^Alerts are on/);
  assert.deepEqual(Object.fromEntries(Object.entries(boxes).map(([k,b])=>[k,b.checked])),{weekOpen:false,picksVisible:true,results:true,announcements:true});
  boxes.results.checked=false;
  await els['[data-alerts-prefs]'].listeners.change({target:boxes.results});
  assert.deepEqual(calls.find(c=>c[0]==='pool_platform_alerts_set_preferences'),['pool_platform_alerts_set_preferences',
    {p_pool_id:'pool-1',p_week_open:false,p_picks_visible:true,p_results:false,p_announcements:true},true]);
  await els['[data-alerts-disable]'].listeners.click();
  assert.deepEqual(order,['permission','subscribe','unsubscribe']);
  assert.deepEqual(calls.find(c=>c[0]==='pool_platform_alerts_remove_device'),['pool_platform_alerts_remove_device',{p_endpoint:'https://fcm.googleapis.com/fcm/send/dev'},true]);
  assert.match(els['[data-alerts-status]'].textContent,/^Alerts are off/);
  // Refused in the browser: nothing is subscribed or sent.
  browser.Notification.requestPermission=async()=>'denied';
  const before=calls.length;
  await els['[data-alerts-enable]'].listeners.click();
  assert.equal(els['[data-alerts-status]'].textContent,SUPPORT_TEXT.blocked);
  assert.equal(calls.slice(before).some(c=>c[0]==='pool_platform_alerts_register_device'),false);
});
