// Pool Alerts, the parts without a page: what this browser can do, how a push subscription is handed to the database,
// and how the database's answers read. No DOM here, so every rule is unit-tested (tests/pool-alerts-core.test.mjs).

// The four kinds a member can switch per pool, as the database names them (pool_platform_alerts_set_preferences).
export const ALERT_KINDS=Object.freeze([
  Object.freeze({key:'weekOpen',arg:'p_week_open',label:'A week opens for picks'}),
  Object.freeze({key:'picksVisible',arg:'p_picks_visible',label:'Everyone’s picks become visible after the deadline'}),
  Object.freeze({key:'results',arg:'p_results',label:'Results are posted or corrected'}),
  Object.freeze({key:'announcements',arg:'p_announcements',label:'Your commissioner posts an announcement'})
]);

// 'supported' | 'blocked' (notifications refused in browser settings) | 'ios-home-screen' (iPhone/iPad Safari tab:
// only an app added to the Home Screen can receive alerts, iOS 16.4 or later) | 'unsupported'.
export function alertSupport(win){
  const nav=win?.navigator||{};
  const ios=/iP(?:hone|ad|od)/.test(String(nav.userAgent||''))||(nav.platform==='MacIntel'&&nav.maxTouchPoints>1);
  const standalone=win?.matchMedia?.('(display-mode: standalone)')?.matches===true||nav.standalone===true;
  const push=!!nav.serviceWorker&&'PushManager' in (win||{})&&'Notification' in (win||{});
  if(!push)return ios&&!standalone?'ios-home-screen':'unsupported';
  if(win.Notification.permission==='denied')return 'blocked';
  return 'supported';
}

// What this device is, as its own browser reports it, for the owner's device checks (the Personal Pool's rule,
// nfl-pool/push-client.mjs platformOf): 'ios' (iPhone, iPad, iPadOS reporting a Mac), 'android' or 'desktop'. No user
// agent, model or version leaves the device; the owner's acceptance counts a phone only when they enrolled its code.
export function platformOf(win){
  const nav=win?.navigator||{},ua=String(nav.userAgent||'');
  if(/iP(?:hone|ad|od)/.test(ua)||((nav.platform==='MacIntel'||/Macintosh/.test(ua))&&nav.maxTouchPoints>1))return 'ios';
  return /Android/.test(ua)?'android':'desktop';
}

// The VAPID public key the database recorded, as the bytes PushManager.subscribe() takes.
export function vapidKeyBytes(key){
  if(typeof key!=='string'||!/^B[A-Za-z0-9_-]{86}$/.test(key))throw new Error('invalid_vapid_key');
  const base64=key.replace(/-/g,'+').replace(/_/g,'/')+'=';
  const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
  if(bytes.length!==65||bytes[0]!==4)throw new Error('invalid_vapid_key');
  return bytes;
}

// What the database needs of a subscription: its push address and the two public keys. Nothing else leaves.
export function registrationArgs(subscription){
  const json=typeof subscription?.toJSON==='function'?subscription.toJSON():subscription;
  const endpoint=json?.endpoint,p256dh=json?.keys?.p256dh,auth=json?.keys?.auth;
  if(typeof endpoint!=='string'||typeof p256dh!=='string'||typeof auth!=='string')throw new Error('invalid_push_subscription');
  return {p_endpoint:endpoint,p_p256dh:p256dh,p_auth:auth};
}

export function preferenceArgs(poolId,current,change){
  const next={...current,...change};
  return Object.fromEntries([['p_pool_id',poolId],...ALERT_KINDS.map(kind=>[kind.arg,next[kind.key]!==false])]);
}

const MESSAGES=Object.freeze({
  device_limit_reached:'This account already has alerts on the most devices allowed. Turn alerts off on a device you no longer use, then try again.',
  invalid_push_subscription:'This browser gave a push address Pool Alerts does not accept. Try another browser.',
  pool_not_found:'This pool is not available to your account.',
  announcement_not_allowed:'Only the pool’s commissioners can post or withdraw announcements.',
  invalid_announcement:'Write a title of 3 to 80 characters on one line, and a message of up to 1,000 characters.',
  announcement_limit_reached:'This pool has posted today’s maximum number of announcements. Try again tomorrow.',
  device_not_enrolled:'This device is not signed up for alerts on this account. Turn alerts on first.',
  no_pool_for_check:'A device check needs an account that belongs to a pool. Sign in with your pool account, then try again.',
  invalid_platform:'This device could not say what kind of device it is. Reload the page and try again.'
});
export function alertErrorText(error){
  const code=String(error?.code??error?.message??'');
  for(const [key,text] of Object.entries(MESSAGES))if(code.includes(key))return text;
  return error?.message&&!/^[a-z_]+$/.test(error.message)?error.message:'Pool Alerts could not be updated. Try again.';
}

export const SUPPORT_TEXT=Object.freeze({
  blocked:'Notifications are blocked for this site. Allow them in your browser or phone settings for this site, then reload.',
  'ios-home-screen':'On iPhone or iPad, alerts work in the Home Screen app: tap Share, then Add to Home Screen, open the pool from the new icon and turn alerts on there (iOS 16.4 or later).',
  unsupported:'This browser cannot receive pool alerts. Use a current Chrome, Edge, Firefox or Safari, or the Home Screen app on iPhone.'
});

// The lock screen sees exactly this: the kind, the pool's name and the week. Kept in step with service-worker.js.
export function notificationText(payload){
  const pool=typeof payload?.name==='string'&&payload.name?payload.name:'Your pool';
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

// ------------------------------------------------------------------------------------------------ one browser, one account
// A browser belongs to the account that last turned alerts on in it. The page keeps, in this origin's storage, only a
// digest of that account's id and the push address it enrolled: never the id itself. With it the page can tell, when
// someone else signs in on the same browser, that the alerts this browser receives are another account's, and stop them.
export const DEVICE_OWNER_KEY='pool-alerts-device-owner';
export async function accountDigest(accountId,subtle=globalThis.crypto?.subtle){
  if(typeof accountId!=='string'||!accountId||!subtle)return null;
  const bytes=new Uint8Array(await subtle.digest('SHA-256',new TextEncoder().encode(`pool-alerts:${accountId}`)));
  return [...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');
}
// What to do with this browser's push subscription when a pool page opens:
//   'release'  the subscription was enrolled by ANOTHER account: unsubscribe it, so that account's alerts stop here;
//   'heal'     this account enrolled this browser, alerts are still allowed, but the database no longer knows this push
//              address (the push service renewed it, or a delivery found it gone): enroll it again, silently;
//   'mine'     enrolled for this account: remember that;
//   'none'     nothing to do.
export function ownershipDecision({record,me,endpoint,enrolled,permission}){
  if(!me||!endpoint)return 'none';
  if(enrolled)return 'mine';
  if(record&&typeof record.owner==='string'&&record.owner!==me)return 'release';
  if(record?.owner===me&&permission==='granted')return 'heal';
  return 'none';
}

// ------------------------------------------------------------------------------------------------ immediate alerts
// The answer of /api/alerts/dispatch after a commissioner action, in plain words. Nothing here is an error the
// commissioner must act on: whatever is not sent now goes out on the schedule.
export function dispatchText(result){
  const data=result?.data;
  if(result?.status===200&&data?.outcome){
    if(data.paused)return 'Alerts are paused for now; members see this in the app and are told once alerts resume.';
    if(!data.sent&&!data.retrying&&!data.failed)return 'Members who turned alerts on are up to date.';
    return `Members told now: ${data.sent} device${data.sent===1?'':'s'}${data.retrying?`; ${data.retrying} will be retried automatically`:''}.`;
  }
  if(result?.status===202)return 'Alerts are on their way.';
  return 'Members who turned alerts on will be told within about 30 minutes.';
}
// The answer of /api/alerts/test. 'accepted' means a push service took the alert; only the device showing it proves the
// rest, and the service worker tells the page when that happens (TEST_RECEIVED).
export const TEST_RECEIVED='pool-alerts:test-received';
// After "Ask for a device check": the code the owner sees in the Maintenance Center, and what to do next.
export function checkRequestText(result){
  const code=typeof result?.code==='string'&&/^[A-Z2-7]{4}-[A-Z2-7]{4}$/.test(result.code)?result.code:null;
  return code?`Device check requested. This device's code is ${code}. Close the app: the owner's check alerts arrive here for the next 24 hours. Tap each one when it arrives.`
    :'The device check could not be requested. Try again.';
}
export function testText(result){
  const outcome=result?.data?.outcome;
  switch(outcome){
    case 'accepted':return 'Test sent: the push service accepted it. It should appear on this device within a minute, even with the app closed.';
    case 'expired':return 'The push service says this device no longer accepts alerts. Turn alerts off and on again.';
    case 'not-enrolled':return 'This device is not signed up for alerts on this account. Turn alerts on first.';
    case 'rate-limited':return 'You can send one test a minute and ten a day. Try again shortly.';
    case 'sending-not-configured':case 'not-configured':return 'Alerts are not switched on for this site yet.';
    case 'timeout':return 'The test is taking longer than usual. If nothing appears within a minute, try again.';
    case 'failed':return 'The push service refused the test. Try again later, or turn alerts off and on again.';
    default:return result?.status===401?'Your sign-in could not be confirmed. Sign in again, then test.':'The test could not be sent. Try again.';
  }
}
