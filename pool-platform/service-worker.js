// The commercial app may share its origin, and so Cache Storage, with other apps. This worker only ever deletes
// caches in its own namespace and only stores an explicit list of same-origin static files at their bare
// paths: never auth or Data API traffic, cross-origin requests, or any URL with a query string or a fragment
// (invites: FetchEvent.request.url keeps the fragment, and Cache Storage would keep it in the stored key).
// platform-config.js is deliberately not listed, so the worker neither stores nor answers it: the runtime
// configuration always comes from the network and no cached copy can pin a page to an old backend. v3 cached
// it; activating this version deletes v3. The bundled SDK (vendor/neon-js.js) is left to the network as well.
// The list holds every module a page imports statically. A module missing from it is never cached, so when the
// network fails the page script cannot load at all and nothing explains why; tests/service-worker-assets.test.mjs
// walks the pages' imports and fails when one is left out.
const CACHE_PREFIX='pool-platform-commercial-';
const CACHE=`${CACHE_PREFIX}v10`;
const ASSETS=[
  './','./index.html','./participant.html','./commissioner.html','./styles.css','./sw-register.js',
  './participant.js','./commissioner.js','./commissioner-workspace.js','./submission-core.js','./participant-core.js',
  './import-core.js','./commissioner-workflow.js','./schedule-core.js','./auth-core.js','./platform-client.js',
  './game-day-core.js','./game-day-board.js','./pool-projection.js','./pool-standings-board.js',
  './final-results-form.js','./results-grading.js','./season-standings-core.js','./season-standings-board.js',
  './pool-alerts.js','./pool-alerts-core.js','./manifest.webmanifest'
];
const STATIC_PATHS=new Set(ASSETS.map(asset=>new URL(asset,self.location).pathname));

function isStaticAsset(request,url){
  return request.method==='GET'&&url.origin===self.location.origin&&url.search===''&&url.hash===''&&
    STATIC_PATHS.has(url.pathname)&&!request.headers.has('authorization');
}

function fromOwnCache(key){
  return caches.open(CACHE).then(cache=>cache.match(key));
}

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting()));
});

self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(
    keys.filter(key=>key.startsWith(CACHE_PREFIX)&&key!==CACHE).map(key=>caches.delete(key))
  )).then(()=>self.clients.claim()));
});

self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET')return;
  const url=new URL(request.url);
  if(url.origin!==self.location.origin)return;
  const cacheable=isStaticAsset(request,url);
  if(request.mode!=='navigate'&&!cacheable)return;
  event.respondWith(fetch(request).then(response=>{
    if(cacheable&&response.ok&&response.type==='basic'&&!response.redirected){
      const copy=response.clone();
      event.waitUntil(caches.open(CACHE).then(cache=>cache.put(request,copy)).catch(()=>{}));
    }
    return response;
  }).catch(()=>{
    // Offline: serve the cached copy of the same page with any query string and fragment dropped (neither is
    // ever part of a cache key), falling back to the landing page.
    const bare=url.origin+url.pathname;
    return (STATIC_PATHS.has(url.pathname)?fromOwnCache(bare):Promise.resolve(undefined))
      .then(hit=>hit||(request.mode==='navigate'?fromOwnCache(new URL('./index.html',self.location).href):undefined))
      .then(hit=>hit||Response.error());
  }));
});

// Pool Alerts. A push always shows a notification (a silent push can cost the subscription), and it shows only what
// the payload names: the kind, the pool's name and the week (pool-alerts-core.js notificationText, kept in step). A tap
// opens that pool's page in a window of this site, or a new one. A test alert (kind 'test') names nothing at all; its
// one-time ack value, which only this device could decrypt, is sent back to /api/alerts/ack when the alert is shown and
// again when it is tapped, which is how a test proves delivery to this physical device.
// The owner's device checks (migrations/20261129_pool_alerts_device_checks.sql) reach only a device that asked for them:
// a test, or a results alert (kind results_final or results_corrected) that carries such a value. It reads "Device check"
// and sends the same two receipts; the first also says whether this device had already shown an identical check alert
// (same kind, pool, season, week and revision), which is how a repeat check proves it replaced the first instead of
// adding a second. Alerts the pools send never carry a value and send nothing.
const POOL_SLUG=/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const ACK_VALUE=/^[A-Za-z0-9_-]{22}$/;
const CHECK_KINDS=new Set(['results_final','results_corrected']);
const ICON='./app-icon-192.png',BADGE='./pool-alerts-badge-96.png';
// Which check alerts this device has shown, by what they name (no value, no text), for a week. Answers false whenever
// IndexedDB is unavailable or slow (1.5 s, so the notification is never held back): a repeat then reads as a first
// showing, which fails the owner's repeat check, never passes it.
function shownBefore(key){
  return Promise.race([new Promise(resolve=>setTimeout(()=>resolve(false),1500)),new Promise(resolve=>{
    let request;
    try{request=self.indexedDB.open('pool-platform-alert-checks',1)}catch{return resolve(false)}
    request.onupgradeneeded=()=>request.result.createObjectStore('shown');
    request.onerror=()=>resolve(false);
    request.onsuccess=()=>{
      const db=request.result;
      try{
        const tx=db.transaction('shown','readwrite'),store=tx.objectStore('shown'),now=Date.now(),got=store.get(key);
        got.onsuccess=()=>{resolve(typeof got.result==='number'&&now-got.result<7*86400000);store.put(now,key)};
        got.onerror=()=>resolve(false);
        tx.oncomplete=tx.onabort=()=>db.close();
      }catch{db.close();resolve(false)}
    };
  })]);
}
function receipt(ack,event,repeat){
  if(typeof ack!=='string'||!ACK_VALUE.test(ack))return Promise.resolve();
  const body=event==='received'&&typeof repeat==='boolean'?{ack,event,repeat}:{ack,event};
  const send=credentials=>fetch(new URL('/api/alerts/ack',self.location.origin).href,{method:'POST',credentials,cache:'no-store',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  // Without cookies, as the route never reads one. Only when a site behind its HOST's own login (a Netlify preview or staging
  // site with team login) answers with its login page (a 401 that is not JSON, the route is never reached) is it sent once
  // more with this site's cookies, as the page does for its alert routes (platform-client.js alerts()).
  return send('omit').then(response=>response.status===401&&!/^application\/json\b/i.test(response.headers.get('content-type')||'')?send('same-origin'):response).catch(()=>{});
}
function alertText(payload){
  if(payload?.kind==='test')return {title:'Pool Alerts test',body:'This device can receive alerts from your pools.'};
  const pool=typeof payload?.name==='string'&&payload.name?payload.name.slice(0,40):'Your pool';
  const week=Number.isInteger(payload?.week)?`Week ${payload.week}`:'This week';
  switch(payload?.kind){
    case 'week_open':return {title:`${week} is open for picks`,body:pool};
    case 'picks_visible':return {title:`${week} picks are now visible`,body:pool};
    case 'results_final':return {title:`${week} results are in`,body:pool};
    case 'results_corrected':return {title:`${week} results were corrected`,body:pool};
    case 'announcement':return {title:'New announcement',body:pool};
    default:return {title:'Pool update',body:'Open your pool for the latest.'};
  }
}
self.addEventListener('push',event=>{
  let payload=null;
  try{payload=event.data?event.data.json():null}catch{payload=null}
  if(!payload||payload.v!==1)payload=null;
  const text=alertText(payload);
  const pool=payload&&typeof payload.pool==='string'&&POOL_SLUG.test(payload.pool)?payload.pool:'';
  const url=new URL(pool?`./participant.html?pool=${pool}`:'./participant.html',self.registration.scope).href;
  const test=payload?.kind==='test';
  const tag=test?'pool-alert-test':pool?`pool-alert-${pool}-${payload.kind}-${Number.isInteger(payload.week)?payload.week:'x'}`:'pool-alert';
  const check=!test&&pool&&CHECK_KINDS.has(payload?.kind)&&ACK_VALUE.test(String(payload.ack))?payload.ack:null;
  const ack=test&&ACK_VALUE.test(String(payload.ack))?payload.ack:check;
  const number=value=>Number.isInteger(value)?value:'';
  const seen=check?shownBefore(`${payload.kind}:${pool}:${number(payload.season)}:${number(payload.week)}:${number(payload.revision)}`):Promise.resolve(false);
  event.waitUntil(seen.then(repeat=>self.registration.showNotification(text.title,{body:check?`Device check · ${text.body}`:text.body,tag,icon:ICON,badge:BADGE,data:{url,...(ack?{ack}:{})}})
    .then(()=>check?receipt(check,'received',repeat):ack?Promise.all([receipt(ack,'received'),
      self.clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>list.forEach(client=>client.postMessage?.({type:'pool-alerts:test-received'})))]):null)));
});
// The push service renewed this browser's subscription: subscribe again with the same key, so the next page visit can
// enroll the new address for the account that turned alerts on (pool-alerts.js heals it; the old one expires).
self.addEventListener('pushsubscriptionchange',event=>{
  const key=event.oldSubscription?.options?.applicationServerKey;
  if(!key||event.newSubscription)return;
  event.waitUntil(self.registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key}).catch(()=>null));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const tapped=receipt(event.notification.data?.ack,'opened');
  const fallback=new URL('./participant.html',self.registration.scope).href;
  let url=fallback;
  try{const wanted=new URL(event.notification.data?.url||fallback);if(wanted.origin===self.location.origin)url=wanted.href}catch{url=fallback}
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
    const open=list.find(client=>new URL(client.url).origin===self.location.origin&&'focus' in client);
    if(open)return open.focus().then(client=>client&&'navigate' in client?client.navigate(url):client).catch(()=>self.clients.openWindow(url));
    return self.clients.openWindow(url);
  }).then(result=>tapped.then(()=>result)));
});
