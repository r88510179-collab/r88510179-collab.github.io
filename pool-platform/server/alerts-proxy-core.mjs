// The same-origin Pool Alerts routes (docs/POOL_ALERTS.md). The pages keep their strict connect-src 'self' policy and
// never contact the sender's host: they call three routes on their own origin, and this handler forwards each to one
// fixed path of the one sender configured server-side.
//
//   POST /api/alerts/dispatch  a pool runner asks for the delivery cycle now, right after posting an announcement,
//                              opening a week or recording results. Authorization: Bearer <the Data API token the page
//                              already holds>; body {}. The sender checks the token and that the account runs a pool.
//   POST /api/alerts/test      a member's test alert to one of their own devices. Same Authorization; body {endpoint}.
//                              The database checks the device is that account's and applies the limits.
//   POST /api/alerts/ack       the service worker's receipt of a test alert or an owner's device check; body {ack, event}
//                              or {ack, event:'received', repeat} (whether the device had already shown an identical
//                              alert); no credential (the ack value was readable only by that device).
//
// Web standards only (Request in, Response out), like server/auth-proxy-core.mjs, whose posture this keeps:
//   - only these three routes and POST exist; the sender's origin is fixed server-side (POOL_PLATFORM_ALERTS_SENDER_URL)
//     and must be a Neon Function invocation origin; nothing in a request can name another host or path;
//   - Host is exactly the app's; Origin is exactly the app's; Sec-Fetch-Site and Sec-Fetch-Mode, when sent, are a
//     same-origin fetch; bodies are application/json, small, match a fixed schema and are re-serialized, so nothing else
//     reaches the sender;
//   - only a JWT-shaped bearer is forwarded (dispatch, test): never a cookie or any other request header;
//   - an answer passes on fixed fields only, with the Auth proxy's security headers and no CORS headers;
//   - the log holds route, status, duration and a fixed reason; never a token, an endpoint, a body or an address.
// It never decides who may do what: the sender verifies the token and the database decides membership and limits.
// Fails closed: outside live mode, or when anything is missing or malformed, every request is answered 404.
// The Auth proxy's response headers (server/auth-proxy-core.mjs SECURITY_HEADERS; alerts-proxy-core.test.mjs keeps the
// two equal), held here so this function's bundle does not carry the Auth proxy.
export const SECURITY_HEADERS=Object.freeze({
  'cache-control':'no-store',
  'x-content-type-options':'nosniff',
  'referrer-policy':'no-referrer',
  'cross-origin-resource-policy':'same-origin',
  'content-security-policy':"default-src 'none'; frame-ancestors 'none'"
});

export const ALERTS_PROXY_ENV=Object.freeze({
  mode:'POOL_PLATFORM_MODE',
  appOrigin:'POOL_PLATFORM_APP_ORIGIN',
  senderUrl:'POOL_PLATFORM_ALERTS_SENDER_URL'
});
export const ALERTS_PREFIX='/api/alerts';
export const ALERT_ROUTES=Object.freeze({
  [`${ALERTS_PREFIX}/dispatch`]:Object.freeze({id:'dispatch',upstream:'/v1/dispatch',auth:true,timeoutMs:8000}),
  [`${ALERTS_PREFIX}/test`]:Object.freeze({id:'test',upstream:'/v1/test',auth:true,timeoutMs:9000}),
  [`${ALERTS_PREFIX}/ack`]:Object.freeze({id:'ack',upstream:'/v1/ack',auth:false,timeoutMs:5000})
});
export const ALERTS_BODY_LIMIT=2048;
// Requests per minute each function instance forwards per route, before anything reaches the sender. A commissioner's
// actions, a member's tests and a phone's receipts are a few a minute; this only bounds a flood (Netlify's code-based
// rate limits are spent on the Auth functions, netlify/functions/alerts.mjs).
export const ALERTS_PER_MINUTE=Object.freeze({dispatch:60,test:30,ack:120});
const UPSTREAM_BODY_LIMIT=4096;
// A Neon Function's invocation origin: https://br-<branch>-<slug>.compute.c-<n>.<region>.aws.neon.tech, slug poolalerts.
const SENDER_ORIGIN=/^https:\/\/br-[a-z0-9]+(?:-[a-z0-9]+)*-poolalerts\.compute\.c-\d{1,3}\.[a-z]{2}-[a-z]+-\d\.aws\.neon\.tech$/;
const JWT=/^[A-Za-z0-9_-]{2,2048}\.[A-Za-z0-9_-]{2,4096}\.[A-Za-z0-9_-]{2,1024}$/;
// The push services a device may be enrolled with (the database's own rule, migrations/20261127_pool_alerts.sql).
const PUSH_ENDPOINT=/^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]{1,63}\.notify\.windows\.com)\/[^\s?#]+$/;
const ACK=/^[A-Za-z0-9_-]{22}$/;
const OUTCOMES=Object.freeze({
  dispatch:new Set(['ok','partial','paused','error','pending']),
  test:new Set(['accepted','expired','failed','not-enrolled','rate-limited','sending-not-configured','not-configured','timeout'])
});

const REFUSALS=Object.freeze({
  400:'The request was refused.',401:'Sign-in could not be confirmed. Sign in again.',403:'The request was refused.',
  404:'Not found.',405:'Method not allowed.',413:'The request was refused.',415:'The request was refused.',
  421:'Open this site at its own address.',429:'Too many attempts. Wait a minute, then try again.',
  502:'Pool Alerts could not be reached. Alerts still go out on their schedule.',504:'Pool Alerts did not answer in time.'
});

export class AlertsConfigError extends Error{}

export function senderOriginValue(raw){
  const variable=ALERTS_PROXY_ENV.senderUrl;
  if(typeof raw!=='string'||raw==='')throw new AlertsConfigError(`${variable} is required when ${ALERTS_PROXY_ENV.mode}=live.`);
  let url;
  try{url=new URL(raw)}catch{throw new AlertsConfigError(`${variable} is not an origin.`)}
  if(url.origin!==raw||!SENDER_ORIGIN.test(raw))throw new AlertsConfigError(`${variable} must be exactly a Neon Function origin: https://br-<branch>-poolalerts.compute.c-<n>.<region>.aws.neon.tech`);
  return raw;
}
function appOriginValue(raw){
  const variable=ALERTS_PROXY_ENV.appOrigin;
  if(typeof raw!=='string'||raw==='')throw new AlertsConfigError(`${variable} is required when ${ALERTS_PROXY_ENV.mode}=live.`);
  let url;
  try{url=new URL(raw)}catch{throw new AlertsConfigError(`${variable} is not an origin.`)}
  if(url.origin!==raw||!(url.protocol==='https:'||(url.protocol==='http:'&&url.hostname==='localhost')))throw new AlertsConfigError(`${variable} must be exactly an https origin.`);
  return raw;
}

// Fails closed: outside live mode, or with anything missing or malformed, the routes are disabled (404). The reason names
// the variable, never its value.
export function alertsProxyConfigFromEnv(env={}){
  if(env[ALERTS_PROXY_ENV.mode]!=='live')return Object.freeze({enabled:false,reason:`${ALERTS_PROXY_ENV.mode} is not live`});
  try{
    return Object.freeze({enabled:true,appOrigin:appOriginValue(env[ALERTS_PROXY_ENV.appOrigin]),senderOrigin:senderOriginValue(env[ALERTS_PROXY_ENV.senderUrl])});
  }catch(error){
    if(error instanceof AlertsConfigError)return Object.freeze({enabled:false,reason:error.message});
    throw error;
  }
}

function respond(status,body){
  return new Response(JSON.stringify(body),{status,headers:new Headers({...SECURITY_HEADERS,'content-type':'application/json; charset=utf-8'})});
}
export const alertsRefusal=status=>respond(status,{error:REFUSALS[status]??REFUSALS[400]});

const mediaType=headers=>String(headers.get('content-type')??'').split(';')[0].trim().toLowerCase();
const count=value=>Number.isSafeInteger(value)&&value>=0&&value<1e6?value:0;

// The one body each route accepts, rebuilt from scratch: anything else is refused before the sender is contacted.
function requestBody(route,value){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const keys=Object.keys(value).sort().join(',');
  if(route.id==='dispatch')return keys===''?{}:null;
  if(route.id==='test')return keys==='endpoint'&&typeof value.endpoint==='string'&&value.endpoint.length<=2048&&PUSH_ENDPOINT.test(value.endpoint)?{endpoint:value.endpoint}:null;
  if(typeof value.ack!=='string'||!ACK.test(value.ack))return null;
  if(keys==='ack,event')return value.event==='received'||value.event==='opened'?{ack:value.ack,event:value.event}:null;
  return keys==='ack,event,repeat'&&value.event==='received'&&typeof value.repeat==='boolean'?{ack:value.ack,event:'received',repeat:value.repeat}:null;
}

// The fixed fields of a sender answer that reach the page.
function answerBody(route,status,value){
  if(route.id==='dispatch'){
    if(status!==200)return null;
    const outcome=OUTCOMES.dispatch.has(value?.outcome)?value.outcome:null;
    return outcome?{outcome,sent:count(value.sent),retrying:count(value.retrying),failed:count(value.failed),paused:value.paused==='database'||value.paused==='deployment'?value.paused:null}:null;
  }
  if(route.id==='test'){
    const outcome=OUTCOMES.test.has(value?.outcome)?value.outcome:null;
    return outcome?{outcome,...(Number.isInteger(value.status)&&value.status>=0&&value.status<600?{status:value.status}:{})}:null;
  }
  return status===200?{ok:true}:null;
}

// fetch is the upstream fetch; log receives one plain object per request: route, method, status, ms and a fixed reason.
export function createAlertsProxy({config,fetch=globalThis.fetch,log=()=>{},now=()=>Date.now()}){
  const enabled=config?.enabled===true;
  let budget={minute:-1,dispatch:0,test:0,ack:0};
  const overLimit=id=>{
    const minute=Math.floor(now()/60000);
    if(budget.minute!==minute)budget={minute,dispatch:0,test:0,ack:0};
    return ++budget[id]>ALERTS_PER_MINUTE[id];
  };
  const appOrigin=enabled?config.appOrigin:null,appHost=enabled?new URL(config.appOrigin).host:null,senderOrigin=enabled?config.senderOrigin:null;
  return async function handleAlertsRequest(request,{host}={}){
    const started=Date.now();
    let route=null;
    try{route=ALERT_ROUTES[new URL(request.url).pathname]??null}catch{route=null}
    const finish=(response,reason)=>{
      log({route:route?.id??null,method:['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'].includes(request.method)?request.method:'OTHER',
        status:response.status,ms:Date.now()-started,reason});
      return response;
    };
    if(!enabled||!route)return finish(alertsRefusal(404),enabled?'route':'disabled');
    if((host??request.headers.get('host'))!==appHost)return finish(alertsRefusal(421),'host');
    if(request.method!=='POST')return finish(alertsRefusal(405),'method');
    if(new URL(request.url).search)return finish(alertsRefusal(404),'query');
    const site=request.headers.get('sec-fetch-site'),mode=request.headers.get('sec-fetch-mode');
    if(site!==null&&site!=='same-origin')return finish(alertsRefusal(403),'fetch-site');
    if(mode!==null&&mode!=='cors'&&mode!=='same-origin')return finish(alertsRefusal(403),'fetch-mode');
    if(request.headers.get('origin')!==appOrigin)return finish(alertsRefusal(403),'origin');
    if(mediaType(request.headers)!=='application/json')return finish(alertsRefusal(415),'content-type');
    const declared=request.headers.get('content-length');
    if(declared!==null&&!(/^\d{1,6}$/.test(declared)&&Number(declared)<=ALERTS_BODY_LIMIT))return finish(alertsRefusal(413),'body-size');
    let bearer=null;
    if(route.auth){
      const match=/^Bearer (\S+)$/.exec(request.headers.get('authorization')??'');
      if(!match||!JWT.test(match[1]))return finish(alertsRefusal(401),'authorization');
      bearer=match[1];
    }
    let text;
    try{text=await request.text()}catch{return finish(alertsRefusal(400),'body')}
    if(Buffer.byteLength(text)>ALERTS_BODY_LIMIT)return finish(alertsRefusal(413),'body-size');
    let parsed;
    try{parsed=JSON.parse(text)}catch{return finish(alertsRefusal(400),'body')}
    const body=requestBody(route,parsed);
    if(!body)return finish(alertsRefusal(400),'body');
    if(overLimit(route.id))return finish(alertsRefusal(429),'rate-limit');

    const headers=new Headers({accept:'application/json','content-type':'application/json'});
    if(bearer)headers.set('authorization',`Bearer ${bearer}`);
    let upstream;
    try{
      upstream=await fetch(`${senderOrigin}${route.upstream}`,{method:'POST',headers,body:JSON.stringify(body),redirect:'error',cache:'no-store',
        signal:AbortSignal.timeout(route.timeoutMs)});
    }catch(error){
      const timedOut=error?.name==='TimeoutError'||error?.name==='AbortError';
      // A dispatch that takes longer keeps running at the sender, and the schedule finishes anything left: say so.
      if(timedOut&&route.id==='dispatch')return finish(respond(202,{outcome:'pending',sent:0,retrying:0,failed:0,paused:null}),'upstream-timeout');
      if(timedOut&&route.id==='test')return finish(respond(504,{outcome:'timeout'}),'upstream-timeout');
      return finish(alertsRefusal(502),'upstream-unreachable');
    }
    let value=null;
    try{
      const raw=await upstream.text();
      if(Buffer.byteLength(raw)<=UPSTREAM_BODY_LIMIT)value=JSON.parse(raw);
    }catch{value=null}
    if(upstream.status===401)return finish(alertsRefusal(401),'upstream-401');
    const status=route.id==='test'&&[200,400,404,409,429,503].includes(upstream.status)?upstream.status:upstream.status===200?200:null;
    const answer=status===null?null:answerBody(route,status,value);
    if(!answer)return finish(alertsRefusal(502),'upstream-answer');
    return finish(respond(status,answer),'forwarded');
  };
}

// The Netlify Function (netlify/functions/alerts.mjs): the Request as Netlify received it, with its raw Host header.
// An exception becomes the generic 502, so no platform error page ever answers for the proxy.
export function createNetlifyAlertsHandler(env,{fetch,log=entry=>console.log(JSON.stringify({event:'alerts-proxy',...entry}))}={}){
  const proxy=createAlertsProxy({config:alertsProxyConfigFromEnv(env),log,...(fetch?{fetch}:{})});
  return async function netlifyAlertsHandler(request){
    try{return await proxy(request,{host:request.headers.get('host')})}
    catch{return alertsRefusal(502)}
  };
}
