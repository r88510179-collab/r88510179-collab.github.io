// Pool Alerts on the pages. The participant card turns alerts on or off for this device, sets which kinds of alert a
// pool sends to this account, sends a test alert to this device, and shows the pool's announcements; the commissioner
// card posts and withdraws them. Devices and choices go through the signed-in pool_platform_alerts_* RPCs, which check
// membership on the server. The pages never contact the sender's host: an immediate delivery after a commissioner
// action and a device test go through the same-origin /api/alerts routes (server/alerts-proxy-core.mjs), and whatever
// those cannot do now the sender's schedule does. Text is set with textContent only.
import {ALERT_KINDS,alertSupport,vapidKeyBytes,registrationArgs,preferenceArgs,alertErrorText,SUPPORT_TEXT,DEVICE_OWNER_KEY,accountDigest,ownershipDecision,dispatchText,testText,TEST_RECEIVED,platformOf,checkRequestText} from './pool-alerts-core.js';

// Asks for the delivery cycle now, after a commissioner action. Never throws: {status:0} when it could not be asked.
export async function dispatchAlerts(client){
  try{return typeof client?.alerts==='function'?await client.alerts('dispatch',{}):{status:0}}catch{return {status:0}}
}

function storage(win){try{return win?.localStorage??null}catch{return null}}
function readOwner(win){try{const value=JSON.parse(storage(win)?.getItem(DEVICE_OWNER_KEY)??'null');return value&&typeof value==='object'?value:null}catch{return null}}
function writeOwner(win,value){try{storage(win)?.setItem(DEVICE_OWNER_KEY,JSON.stringify(value))}catch{ /* storage blocked: only self-healing is lost */ }}
function clearOwner(win){try{storage(win)?.removeItem(DEVICE_OWNER_KEY)}catch{ /* nothing kept */ }}
const accountId=client=>{const id=client?.boundSession?.user?.id;return typeof id==='string'&&id?id:null};

// Before signing out: this browser stops receiving this account's alerts (the device is removed from the account and
// the push subscription is cancelled), so whoever uses the browser next never sees this account's pools on the lock
// screen. Best effort and bounded: signing out never waits more than a few seconds for it, and never fails because of it.
export async function forgetThisDevice(client,{win=globalThis.window,timeoutMs=4000}={}){
  const work=(async()=>{
    // The registration this page has now, if any (never waits for a worker that may not come).
    const registration=await win?.navigator?.serviceWorker?.getRegistration?.();
    const subscription=await registration?.pushManager?.getSubscription?.();
    const record=readOwner(win),me=await accountDigest(accountId(client));
    if(!subscription){clearOwner(win);return false}
    // Only a subscription this account enrolled: another account's (on a shared browser) is not this sign-out's to end.
    if(record?.owner&&me&&record.owner!==me)return false;
    try{await client.rpc('pool_platform_alerts_remove_device',{p_endpoint:subscription.endpoint},{write:true})}catch{ /* the push service expires it */ }
    await subscription.unsubscribe().catch(()=>false);
    clearOwner(win);
    return true;
  })().catch(()=>false);
  return Promise.race([work,new Promise(resolve=>setTimeout(()=>resolve(false),timeoutMs))]);
}

const formatWhen=value=>{
  const date=new Date(value);
  return Number.isNaN(date.getTime())?'':date.toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
};
function renderAnnouncements(list,items,{withdraw=null}={}){
  list.replaceChildren();
  for(const item of Array.isArray(items)?items:[]){
    const li=document.createElement('li');
    const title=document.createElement('strong');title.textContent=item.title;
    const when=document.createElement('span');when.className='meta';when.textContent=` · ${formatWhen(item.createdAt)}`;
    const body=document.createElement('p');body.className='announcement-body';body.textContent=item.body;
    li.append(title,when,body);
    if(withdraw){
      const button=document.createElement('button');
      button.type='button';button.className='button compact secondary tap-target';button.textContent='Withdraw';
      button.addEventListener('click',()=>withdraw(item,button));
      li.append(button);
    }
    list.append(li);
  }
}

export function createParticipantAlerts(root,{client,win=window}){
  const q=selector=>root.querySelector(selector);
  const status=q('[data-alerts-status]'),enable=q('[data-alerts-enable]'),disable=q('[data-alerts-disable]');
  const prefs=q('[data-alerts-prefs]'),list=q('[data-alerts-list]'),empty=q('[data-alerts-empty]');
  // Optional: a page without the test button simply offers no test; without the check button, no device check.
  const testButton=q('[data-alerts-test]'),checkButton=q('[data-alerts-check]');
  let current=null,generation=0,vapidKey=null,poolPrefs=null;
  const say=text=>{status.textContent=text};
  const controls=(on,available)=>{
    enable.classList.toggle('hidden',!available||on);disable.classList.toggle('hidden',!available||!on);
    prefs.classList.toggle('hidden',!available||!on||!poolPrefs);
    testButton?.classList.toggle('hidden',!available||!on||typeof client.alerts!=='function');
    checkButton?.classList.toggle('hidden',!available||!on);
  };
  const registration=()=>win.navigator.serviceWorker.ready;
  const currentSubscription=async()=>{try{return await (await registration()).pushManager.getSubscription()}catch{return null}};
  // The service worker tells open pages when a test alert reached this device.
  try{win.navigator.serviceWorker?.addEventListener?.('message',event=>{
    if(event?.data?.type===TEST_RECEIVED&&current)say('This device received the test alert. Alerts reach it even when the app is closed.');
  })}catch{ /* no worker messages here: the notification itself is the proof */ }

  // One browser, one account (pool-alerts-core.js ownershipDecision): stop another account's alerts on this browser,
  // or enroll this account's renewed push address again.
  async function settle(subscription,settings,gen){
    const me=await accountDigest(accountId(client));
    const decision=ownershipDecision({record:readOwner(win),me,endpoint:subscription?.endpoint??null,
      enrolled:settings?.deviceEnrolled===true,permission:win.Notification?.permission});
    if(gen!==generation||decision==='none')return settings;
    if(decision==='mine'){writeOwner(win,{owner:me,endpoint:subscription.endpoint});return settings}
    if(decision==='release'){
      await subscription.unsubscribe().catch(()=>false);clearOwner(win);
      return client.rpc('pool_platform_alerts_my_settings',{p_endpoint:null});
    }
    try{
      await client.rpc('pool_platform_alerts_register_device',registrationArgs(subscription),{write:true});
      writeOwner(win,{owner:me,endpoint:subscription.endpoint});
      return await client.rpc('pool_platform_alerts_my_settings',{p_endpoint:subscription.endpoint});
    }catch{return settings}
  }

  async function refresh(gen){
    let subscription=await currentSubscription();
    let settings=await client.rpc('pool_platform_alerts_my_settings',{p_endpoint:subscription?.endpoint??null});
    if(gen!==generation)return;
    settings=await settle(subscription,settings,gen);
    if(gen!==generation)return;
    subscription=await currentSubscription();
    poolPrefs=(settings?.pools||[]).find(pool=>pool.poolId===current.poolId)||null;
    const on=!!subscription&&settings?.deviceEnrolled===true;
    for(const kind of ALERT_KINDS){const box=prefs.querySelector(`[data-pref="${kind.key}"]`);if(box)box.checked=poolPrefs?.[kind.key]!==false}
    controls(on,true);
    say(on?'Alerts are on for this device. Choose below what this pool tells you.':'Alerts are off on this device.');
  }
  async function loadFeed(gen){
    try{
      const items=await client.rpc('pool_platform_alerts_announcements',{p_pool_id:current.poolId});
      if(gen!==generation)return;
      renderAnnouncements(list,items);
      empty.classList.toggle('hidden',Array.isArray(items)&&items.length>0);
    }catch{if(gen===generation){list.replaceChildren();empty.classList.remove('hidden')}}
  }
  async function show({poolId}){
    current={poolId};const gen=++generation;
    root.classList.remove('hidden');poolPrefs=null;vapidKey=null;controls(false,false);say('');
    void loadFeed(gen);
    const support=alertSupport(win);
    if(support!=='supported'){say(SUPPORT_TEXT[support]);return}
    try{
      const config=await client.rpc('pool_platform_alerts_config');
      if(gen!==generation)return;
      if(!config?.available){say('Phone alerts are not switched on for this site yet. Announcements appear below.');return}
      vapidKey=vapidKeyBytes(config.vapidPublicKey);
      await refresh(gen);
    }catch(error){if(gen===generation)say(alertErrorText(error))}
  }
  function hide(){generation++;current=null;root.classList.add('hidden');list.replaceChildren()}

  enable.addEventListener('click',async()=>{
    if(!current||!vapidKey)return;
    const gen=generation;
    enable.disabled=true;
    try{
      // Asked first, inside the tap: iOS grants the prompt only to a direct user gesture.
      const permission=await win.Notification.requestPermission();
      if(permission!=='granted'){say(SUPPORT_TEXT.blocked);return}
      const pushManager=(await registration()).pushManager;
      let subscription=await pushManager.getSubscription();
      const existingKey=subscription?.options?.applicationServerKey;
      if(subscription&&existingKey&&!new Uint8Array(existingKey).every((b,i)=>b===vapidKey[i])){await subscription.unsubscribe();subscription=null}
      subscription??=await pushManager.subscribe({userVisibleOnly:true,applicationServerKey:vapidKey});
      await client.rpc('pool_platform_alerts_register_device',registrationArgs(subscription),{write:true});
      const me=await accountDigest(accountId(client));
      if(me)writeOwner(win,{owner:me,endpoint:subscription.endpoint});
      if(gen===generation)await refresh(gen);
    }catch(error){if(gen===generation)say(alertErrorText(error))}
    finally{enable.disabled=false}
  });
  disable.addEventListener('click',async()=>{
    const gen=generation;
    disable.disabled=true;
    try{
      const subscription=await currentSubscription();
      if(subscription){
        await client.rpc('pool_platform_alerts_remove_device',{p_endpoint:subscription.endpoint},{write:true});
        await subscription.unsubscribe();
      }
      clearOwner(win);
      if(gen===generation)await refresh(gen);
    }catch(error){if(gen===generation)say(alertErrorText(error))}
    finally{disable.disabled=false}
  });
  testButton?.addEventListener('click',async()=>{
    const gen=generation;
    testButton.disabled=true;
    try{
      const subscription=await currentSubscription();
      if(!subscription){say('Alerts are off on this device. Turn them on first.');return}
      say('Sending a test alert to this device…');
      const result=await client.alerts('test',{endpoint:subscription.endpoint}).catch(()=>({status:0}));
      if(gen===generation)say(testText(result));
    }finally{testButton.disabled=false}
  });
  // The owner's phone acceptance (Maintenance Center): this device asks to be listed for the owner's check alerts for 24
  // hours and shows its code. Only this account's own enrolled device can ask (the database checks it).
  checkButton?.addEventListener('click',async()=>{
    const gen=generation;
    checkButton.disabled=true;
    try{
      const subscription=await currentSubscription();
      if(!subscription){say('Alerts are off on this device. Turn them on first.');return}
      const result=await client.rpc('pool_platform_alerts_request_check',{p_endpoint:subscription.endpoint,p_platform:platformOf(win)},{write:true});
      if(gen===generation)say(checkRequestText(result));
    }catch(error){if(gen===generation)say(alertErrorText(error))}
    finally{checkButton.disabled=false}
  });
  prefs.addEventListener('change',async event=>{
    const key=event.target?.dataset?.pref;
    if(!current||!poolPrefs||!key)return;
    const gen=generation;
    try{
      const saved=await client.rpc('pool_platform_alerts_set_preferences',preferenceArgs(current.poolId,poolPrefs,{[key]:event.target.checked}),{write:true});
      if(gen!==generation)return;
      poolPrefs={...poolPrefs,...saved};
      say('Saved. This pool will tell you only what is checked.');
    }catch(error){if(gen===generation){event.target.checked=!event.target.checked;say(alertErrorText(error))}}
  });
  return {show,hide};
}

export function createAnnouncementsCard(root,{client}){
  const q=selector=>root.querySelector(selector);
  const form=q('[data-announce-form]'),title=q('[data-announce-title]'),body=q('[data-announce-body]');
  const status=q('[data-announce-status]'),list=q('[data-announce-list]'),submit=q('[data-announce-submit]');
  let current=null,generation=0;
  const say=text=>{status.textContent=text};
  async function load(gen){
    try{
      const items=await client.rpc('pool_platform_alerts_announcements',{p_pool_id:current.poolId});
      if(gen!==generation)return;
      renderAnnouncements(list,items,{withdraw:current.canPost?withdraw:null});
    }catch(error){if(gen===generation){list.replaceChildren();say(alertErrorText(error))}}
  }
  async function withdraw(item,button){
    const gen=generation;
    button.disabled=true;
    try{
      await client.rpc('pool_platform_alerts_withdraw_announcement',{p_pool_id:current.poolId,p_announcement_id:item.id},{write:true});
      if(gen!==generation)return;
      say('Withdrawn. Members no longer see it, and alerts not yet delivered are cancelled.');
      await load(gen);
    }catch(error){if(gen===generation)say(alertErrorText(error))}
    finally{button.disabled=false}
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(!current?.canPost)return;
    const gen=generation;
    submit.disabled=true;
    try{
      await client.rpc('pool_platform_alerts_post_announcement',{p_pool_id:current.poolId,p_title:title.value,p_body:body.value},{write:true});
      if(gen!==generation)return;
      title.value='';body.value='';
      say('Posted. Everyone sees it on their pool page. Telling members who turned alerts on…');
      await load(gen);
      const result=await dispatchAlerts(client);
      if(gen===generation)say(`Posted. Everyone sees it on their pool page. ${dispatchText(result)}`);
    }catch(error){if(gen===generation)say(alertErrorText(error))}
    finally{submit.disabled=false}
  });
  function show({poolId,canPost}){
    current={poolId,canPost:!!canPost};const gen=++generation;
    root.classList.remove('hidden');form.classList.toggle('hidden',!canPost);say('');
    void load(gen);
  }
  function hide(){generation++;current=null;root.classList.add('hidden');list.replaceChildren();say('')}
  return {show,hide};
}
