// The same-origin Pool Alerts routes (server/alerts-proxy-core.mjs, netlify/functions/alerts.mjs): what reaches the
// sender, what never does, what the page gets back, and that the log never holds a value from a request.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {ALERT_ROUTES,ALERTS_PER_MINUTE,SECURITY_HEADERS,alertsProxyConfigFromEnv,createAlertsProxy,createNetlifyAlertsHandler,senderOriginValue} from './server/alerts-proxy-core.mjs';
import {SECURITY_HEADERS as AUTH_HEADERS} from './server/auth-proxy-core.mjs';
import alertsFunction,{config as functionConfig} from './netlify/functions/alerts.mjs';

const APP='https://pools.example.test';
const SENDER='https://br-cool-moon-a1b2c3d4-poolalerts.compute.c-7.us-east-2.aws.neon.tech';
const ENV={POOL_PLATFORM_MODE:'live',POOL_PLATFORM_APP_ORIGIN:APP,POOL_PLATFORM_ALERTS_SENDER_URL:SENDER};
const JWT='eyJhbGciOiJFZERTQSJ9.eyJzdWIiOiJhbGljZSJ9.c2lnbmF0dXJlLXNpZ25hdHVyZQ';
const ENDPOINT='https://fcm.googleapis.com/fcm/send/abc:APA91bxxxxxxxxxxxxxxxx';
const ACK='AbCdEfGhIjKlMnOpQrStUv';

function upstream(answers={}){
  const seen=[];
  return {seen,fetch:async(url,init)=>{
    seen.push({url,method:init.method,headers:Object.fromEntries(init.headers.entries()),body:init.body,redirect:init.redirect});
    const answer=answers[new URL(url).pathname]??{status:200,body:{outcome:'ok',sent:3,retrying:1,failed:0,paused:null,run:7}};
    if(answer.throw)throw answer.throw;
    return new Response(typeof answer.body==='string'?answer.body:JSON.stringify(answer.body),{status:answer.status});
  }};
}
function proxyWith(answers,env=ENV){
  const up=upstream(answers),logs=[];
  return {up,logs,handle:createAlertsProxy({config:alertsProxyConfigFromEnv(env),fetch:up.fetch,log:entry=>logs.push(entry)})};
}
const post=(path,body,{headers={},method='POST',auth=true}={})=>new Request(`${APP}${path}`,{method,
  headers:{host:'pools.example.test',origin:APP,'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','content-type':'application/json',
    ...(auth?{authorization:`Bearer ${JWT}`}:{}),cookie:'__Host-pool-platform-session=secret-session-value',...headers},
  ...(method==='GET'||method==='HEAD'?{}:{body:typeof body==='string'?body:JSON.stringify(body)})});

test('alerts proxy: configuration fails closed; only a Neon Function origin can be the sender',()=>{
  assert.equal(alertsProxyConfigFromEnv({}).enabled,false);
  assert.equal(alertsProxyConfigFromEnv({...ENV,POOL_PLATFORM_MODE:'sandbox'}).enabled,false);
  for(const bad of ['',`${SENDER}/`,`${SENDER}/v1/dispatch`,'http://br-x-poolalerts.compute.c-7.us-east-2.aws.neon.tech',
    'https://br-x-nflscores2.compute.c-7.us-east-2.aws.neon.tech','https://evil.example','https://br-x-poolalerts.compute.c-7.us-east-2.aws.neon.tech.evil.example',
    'https://user@br-x-poolalerts.compute.c-7.us-east-2.aws.neon.tech','https://br-x-poolalerts.compute.c-7.us-east-2.aws.neon.tech:8443']){
    const config=alertsProxyConfigFromEnv({...ENV,POOL_PLATFORM_ALERTS_SENDER_URL:bad});
    assert.equal(config.enabled,false,bad);
    assert.equal(config.reason.includes(bad)&&bad!=='',false,'the reason never repeats the value');
  }
  assert.equal(alertsProxyConfigFromEnv({...ENV,POOL_PLATFORM_APP_ORIGIN:`${APP}/`}).enabled,false);
  assert.equal(senderOriginValue(SENDER),SENDER);
  assert.deepEqual({...SECURITY_HEADERS},{...AUTH_HEADERS},'the same response headers as the Auth proxy');
});

test('alerts proxy: a disabled proxy answers 404 to everything and contacts nothing',async()=>{
  const {up,handle}=proxyWith({}, {});
  for(const path of Object.keys(ALERT_ROUTES))assert.equal((await handle(post(path,{}))).status,404,path);
  assert.equal(up.seen.length,0);
});

test('alerts proxy: dispatch forwards exactly a bearer and {} to the fixed sender path, and passes on fixed fields',async()=>{
  const {up,logs,handle}=proxyWith();
  const response=await handle(post('/api/alerts/dispatch',{}));
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{outcome:'ok',sent:3,retrying:1,failed:0,paused:null},'run ids and anything else stay at the sender');
  for(const [name,value] of Object.entries(SECURITY_HEADERS))assert.equal(response.headers.get(name),value,name);
  assert.equal(response.headers.get('access-control-allow-origin'),null,'no CORS');
  assert.equal(response.headers.get('set-cookie'),null);
  assert.equal(up.seen.length,1);
  const [sent]=up.seen;
  assert.equal(sent.url,`${SENDER}/v1/dispatch`);
  assert.deepEqual(sent.headers,{accept:'application/json','content-type':'application/json',authorization:`Bearer ${JWT}`},'never the cookie, Origin or anything else');
  assert.equal(sent.body,'{}');
  assert.equal(sent.redirect,'error');
  assert.deepEqual(logs,[{route:'dispatch',method:'POST',status:200,ms:logs[0].ms,reason:'forwarded'}]);
  assert.equal(JSON.stringify(logs).includes(JWT)||JSON.stringify(logs).includes('secret-session-value'),false,'the log holds no value');
});

test('alerts proxy: every refusal happens before the sender is contacted',async()=>{
  const {up,logs,handle}=proxyWith();
  const cases=[
    [post('/api/alerts/nope',{}),404,'route'],
    [post('/api/alerts/dispatch?x=1',{}),404,'query'],
    [post('/api/alerts/dispatch',{},{headers:{host:'evil.example'}}),421,'host'],
    [post('/api/alerts/dispatch',null,{method:'GET'}),405,'method'],
    [post('/api/alerts/dispatch',{},{method:'PUT'}),405,'method'],
    [post('/api/alerts/dispatch',{},{headers:{'sec-fetch-site':'cross-site'}}),403,'fetch-site'],
    [post('/api/alerts/dispatch',{},{headers:{'sec-fetch-site':'same-site'}}),403,'fetch-site'],
    [post('/api/alerts/dispatch',{},{headers:{'sec-fetch-mode':'navigate'}}),403,'fetch-mode'],
    [post('/api/alerts/dispatch',{},{headers:{origin:'https://evil.example'}}),403,'origin'],
    [post('/api/alerts/dispatch',{},{headers:{origin:'null'}}),403,'origin'],
    [post('/api/alerts/dispatch',{},{headers:{'content-type':'text/plain'}}),415,'content-type'],
    [post('/api/alerts/dispatch',{},{auth:false}),401,'authorization'],
    [post('/api/alerts/dispatch',{},{headers:{authorization:'Bearer not-a-jwt'}}),401,'authorization'],
    [post('/api/alerts/dispatch',{},{headers:{authorization:`Basic ${JWT}`}}),401,'authorization'],
    [post('/api/alerts/dispatch',{reason:'x'}),400,'body'],
    [post('/api/alerts/dispatch','not json'),400,'body'],
    [post('/api/alerts/dispatch',[]),400,'body'],
    [post('/api/alerts/dispatch',{},{headers:{'content-length':'999999'}}),413,'body-size'],
    [post('/api/alerts/dispatch',{pad:'x'.repeat(3000)}),413,'body-size'],
    [post('/api/alerts/test',{}),400,'body'],
    [post('/api/alerts/test',{endpoint:'https://evil.example/push/abc'}),400,'body'],
    [post('/api/alerts/test',{endpoint:`${ENDPOINT}?x=1`}),400,'body'],
    [post('/api/alerts/test',{endpoint:ENDPOINT,extra:true}),400,'body'],
    [post('/api/alerts/test',{endpoint:ENDPOINT},{auth:false}),401,'authorization'],
    [post('/api/alerts/ack',{ack:ACK,event:'deleted'},{auth:false}),400,'body'],
    [post('/api/alerts/ack',{ack:'short',event:'received'},{auth:false}),400,'body'],
    [post('/api/alerts/ack',{ack:ACK,event:'opened',repeat:true},{auth:false}),400,'body'],
    [post('/api/alerts/ack',{ack:ACK,event:'received',repeat:'yes'},{auth:false}),400,'body'],
    [post('/api/alerts/ack',{ack:ACK,event:'received',repeat:false,extra:1},{auth:false}),400,'body'],
    [post('/api/alerts/ack',{ack:ACK,event:'received'},{auth:false,headers:{origin:'https://evil.example'}}),403,'origin']
  ];
  for(const [request,status,reason] of cases){
    const response=await handle(request);
    assert.equal(response.status,status,`${reason} ${request.method} ${request.url}`);
    assert.equal(logs.at(-1).reason,reason);
    assert.equal(typeof (await response.json()).error,'string');
  }
  assert.equal(up.seen.length,0,'nothing refused ever reached the sender');
});

test('alerts proxy: test and ack bodies are rebuilt; the page learns the push service answer and nothing else',async()=>{
  const {up,handle}=proxyWith({
    '/v1/test':{status:200,body:{outcome:'accepted',status:201,endpoint:'leak',user:'alice'}},
    '/v1/ack':{status:200,body:{ok:true,matched:true}}
  });
  const tested=await handle(post('/api/alerts/test',{endpoint:ENDPOINT}));
  assert.deepEqual([tested.status,await tested.json()],[200,{outcome:'accepted',status:201}]);
  assert.equal(up.seen[0].url,`${SENDER}/v1/test`);
  assert.equal(up.seen[0].body,JSON.stringify({endpoint:ENDPOINT}));
  const acked=await handle(post('/api/alerts/ack',{event:'opened',ack:ACK},{auth:false}));
  assert.deepEqual([acked.status,await acked.json()],[200,{ok:true}],'the route says nothing about whether the value matched');
  assert.equal(up.seen[1].url,`${SENDER}/v1/ack`);
  assert.deepEqual(JSON.parse(up.seen[1].body),{ack:ACK,event:'opened'});
  // A device check's first receipt also says whether the device had already shown an identical alert.
  const before=up.seen.length;
  assert.equal((await handle(post('/api/alerts/ack',{repeat:true,event:'received',ack:ACK},{auth:false}))).status,200);
  assert.deepEqual(JSON.parse(up.seen[before].body),{ack:ACK,event:'received',repeat:true},'rebuilt in a fixed order, the flag kept');
  assert.equal(up.seen[1].headers.authorization,undefined,'a receipt carries no credential');
  // An authorization header sent with a receipt is not forwarded either.
  await handle(post('/api/alerts/ack',{ack:ACK,event:'received'}));
  assert.equal(up.seen[2].headers.authorization,undefined);
});

test('alerts proxy: sender refusals, odd answers, timeouts and outages',async()=>{
  const timeout=Object.assign(new Error('t'),{name:'TimeoutError'});
  const cases=[
    ['/api/alerts/test',{endpoint:ENDPOINT},{status:404,body:{outcome:'not-enrolled'}},404,{outcome:'not-enrolled'}],
    ['/api/alerts/test',{endpoint:ENDPOINT},{status:429,body:{outcome:'rate-limited'}},429,{outcome:'rate-limited'}],
    ['/api/alerts/test',{endpoint:ENDPOINT},{status:409,body:{outcome:'sending-not-configured'}},409,{outcome:'sending-not-configured'}],
    ['/api/alerts/test',{endpoint:ENDPOINT},{status:200,body:{outcome:'expired',status:410}},200,{outcome:'expired',status:410}],
    ['/api/alerts/test',{endpoint:ENDPOINT},{status:200,body:{outcome:'<script>',status:201}},502,null],
    ['/api/alerts/test',{endpoint:ENDPOINT},{throw:timeout},504,{outcome:'timeout'}],
    ['/api/alerts/test',{endpoint:ENDPOINT},{status:500,body:{error:'internal'}},502,null],
    ['/api/alerts/dispatch',{},{status:401,body:{error:'not-authorized'}},401,null],
    ['/api/alerts/dispatch',{},{status:503,body:{error:'environment-guard'}},502,null],
    ['/api/alerts/dispatch',{},{status:200,body:'not json'},502,null],
    ['/api/alerts/dispatch',{},{status:200,body:{outcome:'ok',sent:-1,retrying:'x',failed:2e9,paused:'everything'}},200,{outcome:'ok',sent:0,retrying:0,failed:0,paused:null}],
    ['/api/alerts/dispatch',{},{throw:timeout},202,{outcome:'pending',sent:0,retrying:0,failed:0,paused:null}],
    ['/api/alerts/dispatch',{},{throw:new TypeError('fetch failed')},502,null],
    ['/api/alerts/ack',{ack:ACK,event:'received'},{status:429,body:{error:'try-again-later'}},502,null]
  ];
  for(const [path,body,answer,status,expected] of cases){
    const {handle}=proxyWith({[ALERT_ROUTES[path].upstream]:answer});
    const response=await handle(post(path,body,{auth:path!=='/api/alerts/ack'}));
    assert.equal(response.status,status,`${path} ${JSON.stringify(answer)}`);
    const json=await response.json();
    if(expected)assert.deepEqual(json,expected);
    else assert.equal(typeof json.error,'string');
  }
  const big={status:200,body:{outcome:'ok',sent:1,retrying:0,failed:0,pad:'x'.repeat(5000)}};
  const {handle}=proxyWith({'/v1/dispatch':big});
  assert.equal((await handle(post('/api/alerts/dispatch',{}))).status,502,'an oversized answer is not parsed');
});

test('alerts proxy: each instance forwards a bounded number of requests a minute per route, refusing the rest before the sender',async()=>{
  let clock=0;
  const up=upstream({'/v1/ack':{status:200,body:{ok:true}}}),logs=[];
  const handle=createAlertsProxy({config:alertsProxyConfigFromEnv(ENV),fetch:up.fetch,log:entry=>logs.push(entry),now:()=>clock});
  for(let i=0;i<ALERTS_PER_MINUTE.ack;i++)assert.equal((await handle(post('/api/alerts/ack',{ack:ACK,event:'received'},{auth:false}))).status,200);
  assert.equal((await handle(post('/api/alerts/ack',{ack:ACK,event:'received'},{auth:false}))).status,429);
  assert.equal(logs.at(-1).reason,'rate-limit');
  assert.equal(up.seen.length,ALERTS_PER_MINUTE.ack,'the refused request never reached the sender');
  assert.equal((await handle(post('/api/alerts/dispatch',{}))).status,200,'each route has its own budget');
  clock=60000;
  assert.equal((await handle(post('/api/alerts/ack',{ack:ACK,event:'received'},{auth:false}))).status,200,'a new minute, a new budget');
  assert.deepEqual({...ALERTS_PER_MINUTE},{dispatch:60,test:30,ack:120});
});

test('alerts proxy on Netlify: the function routes /api/alerts and below, holds no code-based rate limit, and fails closed without configuration',async()=>{
  assert.deepEqual(functionConfig,{path:['/api/alerts','/api/alerts/*']},'no rateLimit: the Free plan\'s two rules belong to the Auth functions');
  // The test process has no POOL_PLATFORM_* variables: the real function answers 404.
  assert.equal((await alertsFunction(post('/api/alerts/dispatch',{}))).status,404);
  const up=upstream();
  const handler=createNetlifyAlertsHandler(ENV,{fetch:up.fetch,log:()=>{}});
  assert.equal((await handler(post('/api/alerts/dispatch',{}))).status,200);
  const broken=createNetlifyAlertsHandler(ENV,{fetch:async()=>{throw new RangeError('boom')},log:()=>{}});
  assert.equal((await broken(post('/api/alerts/dispatch',{}))).status,502);
  // The function file stays a thin literal configuration around the core.
  const source=fs.readFileSync(new URL('./netlify/functions/alerts.mjs',import.meta.url),'utf8');
  assert.match(source,/export const config=\{\n {2}path:\['\/api\/alerts','\/api\/alerts\/\*'\]\n\};/);
});
