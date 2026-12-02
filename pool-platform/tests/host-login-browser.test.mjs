// A site behind its HOST's own login (Netlify team login on a preview or staging site), as the page and the service worker meet it
// in a real browser. A local server stands in for the host: a request to /api/alerts/* without the login cookie is answered with
// the host's HTML login page (401) and never reaches the route; with the cookie it is answered like the route (JSON 200). Real
// Chromium runs the real platform-client.js alerts() and the real worker's receipt(); what the SERVER sees (cookie or none, in
// order, with what credential) is the evidence. The fake-fetch unit tests (pool-alerts-route.test.mjs, pool-alerts-device.test.mjs)
// pin the logic; this pins what a browser does with it: the first request carries no cookie, a host login page is answered by
// exactly one identical request with this origin's cookies, and a site without a host login sees a single request.
// Found on the hosted staging app on 2026-11-27: every test alert was three 401s from Netlify's edge, no function invoked.
//
// Opt-in, like ui-contract.test.mjs: POOL_PLATFORM_TEST_BROWSER=1 NODE_PATH=<playwright's node_modules> node --test tests/host-login-browser.test.mjs
// Chromium only: the worker half uses Playwright's service-worker handle, which only Chromium has.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import {createRequire} from 'node:module';
import path from 'node:path';
import test,{after,before,describe} from 'node:test';

const BROWSER=process.env.POOL_PLATFORM_TEST_BROWSER||'';
const ROOT=new URL('../',import.meta.url).pathname;
const MIME={'.js':'text/javascript; charset=utf-8','.html':'text/html; charset=utf-8','.css':'text/css','.webmanifest':'application/manifest+json','.png':'image/png'};
// Shape-only fixtures (base64url header.payload.signature); not credentials.
const SDK_JWT='eyJhbGciOiJFZERTQSIsImtpZCI6InRlc3QifQ.eyJzdWIiOiJ0ZXN0LXVzZXIiLCJyb2xlIjoiYXV0aGVudGljYXRlZCJ9.c2hhcGUtb25seS1zaWduYXR1cmU';
const SERVER_JWT='eyJhbGciOiJFZERTQSIsImtpZCI6InRlc3QifQ.eyJzdWIiOiJ0ZXN0LXVzZXIiLCJpYXQiOjJ9.ZnJlc2gtc2hhcGUtb25seS1zaWduYXR1cmU';
const ACK='AAAAAAAAAAAAAAAAAAAAAA';
const ENDPOINT='https://fcm.googleapis.com/fcm/send/harness';
const LOGIN_PAGE='<!DOCTYPE html><html><head><title>Login Redirect</title></head><body></body></html>';
const HARNESS=`<!doctype html><meta charset="utf-8"><title>harness</title>
<script type="module">
import {PlatformClient} from '/platform-client.js';
const SESSION={data:{session:{token:'${SDK_JWT}'},user:{id:'test-user'}},error:null};
const client=new PlatformClient({mode:'live',dataUrl:'https://data.example.test/neondb/rest/v1/'});
client.neon={auth:{getSession:async()=>SESSION}};
client.bindSession(SESSION.data);
window.__run=async()=>{try{return {ok:true,result:await client.alerts('test',{endpoint:'${ENDPOINT}'})}}catch(e){return {ok:false,error:String(e&&e.message||e)}}};
window.__ready=true;
</script>`;
const WORKER_PAGE='<!doctype html><meta charset="utf-8"><title>worker</title><script>window.__sw=navigator.serviceWorker.register(\'/service-worker.js\',{scope:\'/\'}).then(()=>navigator.serviceWorker.ready).then(()=>true);</script>';

// wall: 'login' = /api/alerts/* needs the host's login cookie; 'ended' = the host's session ended, so not even a request with
// the cookie passes; 'none' = no host login (the production site).
async function withHost(wall,run){
  const seen=[];
  const server=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://host.test');
    const cookie=/(?:^|;\s*)nf_jwt=ok(?:;|$)/.test(req.headers.cookie||'');
    if(url.pathname.startsWith('/api/alerts/')){
      const chunks=[];
      req.on('data',chunk=>chunks.push(chunk));
      req.on('end',()=>{
        const passes=wall==='none'||(wall==='login'&&cookie);
        seen.push({route:url.pathname.slice('/api/alerts/'.length),cookie,authorization:req.headers.authorization??null,body:Buffer.concat(chunks).toString('utf8'),status:passes?200:401});
        if(!passes){res.writeHead(401,{'content-type':'text/html; charset=utf-8'});return res.end(LOGIN_PAGE)}
        res.writeHead(200,{'content-type':'application/json; charset=utf-8'});
        res.end(url.pathname.endsWith('/ack')?'{"ok":true}':'{"outcome":"accepted","status":201}');
      });
      return;
    }
    if(url.pathname==='/api/auth/get-session'){
      res.writeHead(200,{'content-type':'application/json','set-auth-jwt':SERVER_JWT});
      return res.end(JSON.stringify({session:{id:'session-of-test-user',userId:'test-user'},user:{id:'test-user'}}));
    }
    if(url.pathname==='/harness.html'||url.pathname==='/worker.html'){
      res.writeHead(200,{'content-type':MIME['.html']});
      return res.end(url.pathname==='/harness.html'?HARNESS:WORKER_PAGE);
    }
    // '/' is the landing page: the worker precaches './', and a precache that fails leaves the worker uninstalled.
    const file=path.join(ROOT,url.pathname==='/'?'index.html':url.pathname.slice(1));
    if(!file.startsWith(ROOT)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end('not found')}
    res.writeHead(200,{'content-type':MIME[path.extname(file)]||'application/octet-stream','cache-control':'no-cache'});
    res.end(fs.readFileSync(file));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{return await run({origin:`http://localhost:${server.address().port}`,seen})}
  finally{await new Promise(resolve=>server.close(resolve))}
}

describe('the alert routes behind a host login, in headless chromium (opt-in)',{skip:BROWSER?false:'set POOL_PLATFORM_TEST_BROWSER=1 (with playwright on NODE_PATH) to drive a real browser'},()=>{
  let browser;
  before(async()=>{
    let playwright;
    try{playwright=createRequire(import.meta.url)('playwright')}
    catch(error){assert.fail(`POOL_PLATFORM_TEST_BROWSER is set but playwright cannot be loaded (${error.message.split('\n')[0]}); put it on NODE_PATH`)}
    browser=await playwright.chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost']});
  });
  after(async()=>{await browser?.close()});

  async function pageRun(origin,loggedIn){
    const context=await browser.newContext();
    try{
      if(loggedIn)await context.addCookies([{name:'nf_jwt',value:'ok',url:origin}]);
      const page=await context.newPage();
      await page.goto(`${origin}/harness.html`);
      await page.waitForFunction(()=>window.__ready===true);
      return await page.evaluate(()=>window.__run());
    }finally{await context.close()}
  }
  async function workerReceipt(origin,loggedIn){
    const context=await browser.newContext();
    try{
      if(loggedIn)await context.addCookies([{name:'nf_jwt',value:'ok',url:origin}]);
      const page=await context.newPage();
      // Listen before the page registers the worker: the event fires once, and a worker that is already running is in
      // serviceWorkers() instead.
      const created=context.waitForEvent('serviceworker',{timeout:20000}).catch(()=>null);
      await page.goto(`${origin}/worker.html`);
      await page.evaluate(()=>window.__sw);
      const worker=context.serviceWorkers()[0]??await created;
      assert.ok(worker,'the page\'s service worker is running');
      // receipt(ack, event) is what a shown or tapped test alert calls. It is a top-level function of the classic worker script,
      // so a global of the worker. (Headless Chromium denies notification permission, so a pushed event would stop at
      // showNotification() before any receipt; the real function is called inside the real worker instead.)
      await worker.evaluate(([ack])=>receipt(ack,'received'),[ACK]);
    }finally{await context.close()}
  }
  const shape=seen=>seen.map(entry=>`${entry.route}:${entry.cookie?'cookie':'no-cookie'}:${entry.status}`);

  test('page: a host login page is answered by one identical request with the visitor\'s cookies, and its answer is the one',async()=>{
    await withHost('login',async({origin,seen})=>{
      const got=await pageRun(origin,true);
      assert.deepEqual(shape(seen),['test:no-cookie:401','test:cookie:200']);
      assert.equal(seen[0].authorization,`Bearer ${SERVER_JWT}`,'the token the server just issued');
      assert.equal(seen[1].authorization,seen[0].authorization,'the same credential');
      assert.equal(seen[1].body,seen[0].body,'the same body');
      assert.deepEqual(JSON.parse(seen[0].body),{endpoint:ENDPOINT});
      assert.deepEqual(got,{ok:true,result:{status:200,data:{outcome:'accepted',status:201}}});
    });
  });
  test('page: when the host login rejects even the retry the request is not sent a third time',async()=>{
    await withHost('ended',async({origin,seen})=>{
      const got=await pageRun(origin,true);
      assert.deepEqual(shape(seen),['test:no-cookie:401','test:cookie:401']);
      assert.deepEqual(got,{ok:true,result:{status:401,data:null}});
    });
  });
  test('page: a site without a host login (production) is asked once, without cookies',async()=>{
    await withHost('none',async({origin,seen})=>{
      const got=await pageRun(origin,true);
      assert.deepEqual(shape(seen),['test:no-cookie:200']);
      assert.deepEqual(got,{ok:true,result:{status:200,data:{outcome:'accepted',status:201}}});
    });
  });
  test('worker: a host login page is answered by one more receipt with the visitor\'s cookies',async()=>{
    await withHost('login',async({origin,seen})=>{
      await workerReceipt(origin,true);
      assert.deepEqual(shape(seen),['ack:no-cookie:401','ack:cookie:200']);
      assert.equal(seen[1].body,seen[0].body);
      assert.deepEqual(JSON.parse(seen[0].body),{ack:ACK,event:'received'});
    });
  });
  test('worker: a site without a host login (production) gets one receipt, without cookies',async()=>{
    await withHost('none',async({origin,seen})=>{
      await workerReceipt(origin,true);
      assert.deepEqual(shape(seen),['ack:no-cookie:200']);
    });
  });
});
