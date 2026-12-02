// The same-origin Pool Alerts routes as the page calls them (platform-client.js alerts(): the test alert and the immediate
// delivery after a commissioner action). They are asked WITHOUT cookies, as a route that never reads one should be. A site
// behind its HOST's own login (Netlify's team login on a preview or staging site) answers such a request with the host's login
// page, a 401 that is not JSON, and never reaches the route: found on the hosted staging app on 2026-11-27, where every test
// alert answered "sign in again" (three 401s at Netlify's edge, no function invoked). Only then is the same request sent once
// more, with this origin's cookies, so the visitor's own login to the host can pass. The worker's receipt does the same
// (tests/pool-alerts-device.test.mjs). Before this file nothing exercised alerts() itself: the device tests stub it.
import test,{afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {PlatformClient,SESSION_CHANGED,SIGN_IN_NOT_CONFIRMED} from '../platform-client.js';

const APP='https://app.example.test';
const GET_SESSION=`${APP}/api/auth/get-session`;
// Shape-only fixtures (base64url header.payload.signature); not credentials. SDK_JWT is what the SDK remembers, SERVER_JWT the
// token that comes with the Auth proxy's answer: a write is sent with the second.
const SDK_JWT='eyJhbGciOiJFZERTQSIsImtpZCI6InRlc3QifQ.eyJzdWIiOiJ0ZXN0LXVzZXIiLCJyb2xlIjoiYXV0aGVudGljYXRlZCJ9.c2hhcGUtb25seS1zaWduYXR1cmU';
const SERVER_JWT='eyJhbGciOiJFZERTQSIsImtpZCI6InRlc3QifQ.eyJzdWIiOiJ0ZXN0LXVzZXIiLCJpYXQiOjJ9.ZnJlc2gtc2hhcGUtb25seS1zaWduYXR1cmU';
const SESSION={data:{session:{token:SDK_JWT},user:{id:'test-user'}},error:null};
const ENDPOINT='https://fcm.googleapis.com/fcm/send/dev';

const realFetch=globalThis.fetch,realLocation=Object.getOwnPropertyDescriptor(globalThis,'location');
afterEach(()=>{
  globalThis.fetch=realFetch;
  if(realLocation)Object.defineProperty(globalThis,'location',realLocation);else delete globalThis.location;
});

// What a route answers, and what a host's login page answers instead.
const ROUTE_OK={status:200,type:'application/json; charset=utf-8',body:'{"outcome":"accepted","status":201}'};
const ROUTE_REFUSES={status:401,type:'application/json; charset=utf-8',body:'{"error":"Sign-in could not be confirmed. Sign in again."}'};
const HOST_LOGIN={status:401,type:'text/html; charset=utf-8',body:'<!DOCTYPE html><html><head><title>Login Redirect</title></head></html>'};

// A live client bound to a signed-in account. The Auth proxy answers the sign-in question; the alert route answers request
// n with replies[n-1] (the last repeats; an Error is a network failure). Every request to the route is recorded in order.
function page(replies,{onRoute=()=>{}}={}){
  const requests=[];
  Object.defineProperty(globalThis,'location',{value:{origin:APP},configurable:true,writable:true});
  globalThis.fetch=async(url,init)=>{
    if(url===GET_SESSION){
      return new Response(JSON.stringify({session:{id:'session-of-test-user',userId:'test-user'},user:{id:'test-user'}}),
        {status:200,headers:{'content-type':'application/json','set-auth-jwt':SERVER_JWT}});
    }
    requests.push({url,init});
    onRoute(requests.length);
    const reply=replies[Math.min(requests.length,replies.length)-1];
    if(reply instanceof Error)throw reply;
    return new Response(reply.body,{status:reply.status,headers:{'content-type':reply.type}});
  };
  const client=new PlatformClient({mode:'live',dataUrl:'https://data.example.test/neondb/rest/v1/'});
  client.neon={auth:{getSession:async()=>SESSION}};
  client.bindSession(SESSION.data);
  return {client,requests};
}
const credentialsOf=requests=>requests.map(request=>request.init.credentials);

test('a route that answers is asked once, without cookies, with the token the server just issued and nothing else',async()=>{
  const {client,requests}=page([ROUTE_OK]);
  assert.deepEqual(await client.alerts('test',{endpoint:ENDPOINT}),{status:200,data:{outcome:'accepted',status:201}});
  assert.equal(requests.length,1);
  assert.equal(requests[0].url,`${APP}/api/alerts/test`);
  assert.deepEqual(requests[0].init,{method:'POST',credentials:'omit',cache:'no-store',
    headers:{Authorization:`Bearer ${SERVER_JWT}`,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({endpoint:ENDPOINT})},
  'no cookie: the route never reads one');
  const dispatched=await page([{status:200,type:'application/json',body:'{"outcome":"ok","sent":2,"retrying":0,"failed":0,"paused":null}'}]).client.alerts('dispatch');
  assert.deepEqual([dispatched.status,dispatched.data.sent],[200,2]);
});

test('this route\'s own refusal is final: a JSON 401, or any other status, is never asked again',async()=>{
  for(const reply of [ROUTE_REFUSES,{status:429,type:'application/json',body:'{"error":"x"}'},{status:502,type:'application/json',body:'{"error":"x"}'},
    {status:401,type:'application/json',body:'not json at all'}]){
    const {client,requests}=page([reply]);
    const answer=await client.alerts('test',{endpoint:ENDPOINT});
    assert.equal(answer.status,reply.status);
    assert.equal(requests.length,1,`${reply.status}: asked once`);
  }
  const {client,requests}=page([ROUTE_REFUSES]);
  assert.deepEqual((await client.alerts('test',{endpoint:ENDPOINT})).data,{error:'Sign-in could not be confirmed. Sign in again.'});
  assert.deepEqual(credentialsOf(requests),['omit']);
});

test('behind a host login the same request is sent once more with this origin\'s cookies, and its answer is the one used',async()=>{
  const {client,requests}=page([HOST_LOGIN,ROUTE_OK]);
  assert.deepEqual(await client.alerts('test',{endpoint:ENDPOINT}),{status:200,data:{outcome:'accepted',status:201}});
  assert.deepEqual(credentialsOf(requests),['omit','same-origin'],'first without cookies, then with them');
  assert.equal(requests.length,2);
  const [first,second]=requests;
  assert.equal(second.url,first.url);
  assert.deepEqual({...second.init,credentials:first.init.credentials},first.init,'the identical request: same token, body and headers; only the cookies differ');
  assert.equal(second.init.headers.Authorization,`Bearer ${SERVER_JWT}`);
  // Never a third time, and a host that keeps asking for its login is reported as what it is (the 401 of the sign-in), not hidden.
  const stuck=page([HOST_LOGIN]);
  assert.deepEqual(await stuck.client.alerts('dispatch'),{status:401,data:null});
  assert.deepEqual(credentialsOf(stuck.requests),['omit','same-origin']);
  // The immediate delivery after a commissioner action goes through the same two steps.
  const dispatch=page([HOST_LOGIN,{status:200,type:'application/json',body:'{"outcome":"ok","sent":1,"retrying":0,"failed":0,"paused":null}'}]);
  assert.equal((await dispatch.client.alerts('dispatch')).data.sent,1);
  assert.deepEqual(credentialsOf(dispatch.requests),['omit','same-origin']);
});

test('the second request is not sent when the page\'s sign-in ended in between; a network failure is not retried',async()=>{
  let ended;
  const {client,requests}=page([HOST_LOGIN,ROUTE_OK],{onRoute:n=>{if(n===1)client.endBoundSession(client.boundSession)}});
  ended=await client.alerts('test',{endpoint:ENDPOINT}).catch(error=>error);
  assert.equal(ended.code,SESSION_CHANGED);
  assert.equal(ended.message,SIGN_IN_NOT_CONFIRMED);
  assert.equal(requests.length,1,'nothing more is sent for an account that is no longer the page\'s');
  const down=page([new TypeError('network down'),ROUTE_OK]);
  await assert.rejects(down.client.alerts('test',{endpoint:ENDPOINT}),/network down/);
  assert.equal(down.requests.length,1,'a failed request is the caller\'s to report; this retry is only for a host\'s login page');
  const dropped=page([HOST_LOGIN,new TypeError('network down')]);
  await assert.rejects(dropped.client.alerts('test',{endpoint:ENDPOINT}),/network down/);
  assert.deepEqual(credentialsOf(dropped.requests),['omit','same-origin']);
});

test('only the dispatch and test routes exist for the page; the receipt route belongs to the worker',async()=>{
  const {client,requests}=page([ROUTE_OK]);
  for(const route of ['ack','','../auth/get-session','dispatch/x'])await assert.rejects(client.alerts(route),/Unknown Pool Alerts route/);
  assert.equal(requests.length,0,'refused before anything is sent');
});
