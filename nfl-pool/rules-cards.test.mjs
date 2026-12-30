// The collapsible Rules & rulings cards (rules-cards.js), kept as they were when the Pick Board went: the summary and the
// alerts from the apps' own models, and the page part on a small DOM built from the real Rules and rulings and Survivor
// panels of index.html (so the markup the module needs is the markup the page ships), with the two apps stood in for by
// poolcenter:rules listeners that answer with fixtures and poolcenter:update announcements, exactly as weekly-app.js and
// survivor-app.js do. These checks stood in picks-mobile.test.mjs, word for word.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {rulesSummary,alertsHtml} from './rules-cards.js';

const failures=[];
const check=async(name,fn)=>{try{await fn()}catch(error){failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
const flush=async(n=10)=>{for(let i=0;i<n;i++)await new Promise(r=>setTimeout(r,0))};
const index=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const panelOf=name=>{
  const start=index.indexOf(`<section class="view-panel" data-view-panel="${name}"`),tags=/<section\b[^>]*>|<\/section>/g;
  assert(start>=0,`index.html has the ${name} panel`);
  tags.lastIndex=start;let depth=0,m;
  while((m=tags.exec(index))){depth+=m[0][1]==='/'?-1:1;if(!depth)return index.slice(start,m.index+m[0].length)}
  throw new Error(`the ${name} panel does not close`);
};
// The Pick'em Rules & rulings card now has a screen of its own under More.
const PAGE=[panelOf('rules'),panelOf('survivor')].join('\n');
assert(PAGE.includes('data-rules-card="pickem"')&&PAGE.includes('data-rules-card="survivor"'),'the panels of index.html hold the Rules & rulings cards');

// ---- Fixtures, as the apps answer poolcenter:rules.
const incident=(o={})=>({key:'3|BUF|CIN|1',week:3,matchup:'BUF @ CIN',status:'APPLIED',detail:'VOID: removed from scoring, with no win, no loss and no points. Applied by commissioner ruling under policy revision 1.',review:null,evidence:'Recorded incident: STATUS_CANCELED · event 401437947',history:[{label:'Ruled VOID',date:'2026-10-08',note:'League canceled the game.'}],...o});
const readyModel=(o={})=>({state:'ready',contestType:"Pick'em contest",contestName:"Pool Center 2026 Pick'em",stale:null,policy:{revision:1,effectiveWeek:1,name:'Void',text:'A canceled, postponed or suspended game…',publicNote:null},revisions:[{revision:1,effectiveWeek:1,name:'Void',publicNote:null}],confirmation:'Commissioner confirmation is required…',incidents:[],empty:'No incident ruling has been confirmed for this contest so far.',...o});
const rulesAnswer=(model,o={})=>({ready:true,contest:'pickem',week:3,model,...o});

// ---- Rules & rulings summary and alerts.
await check('the collapsed summary and the alerts come from the app’s own model: loading, unavailable, ON HOLD, inactive, ready with no rulings, and ready with stale, held, reviewed and applied rulings',()=>{
  assert.deepEqual(rulesSummary(null),{summary:'Loading contest rules and rulings…',alerts:[]});
  assert.deepEqual(rulesSummary({ready:false,reason:'Survivor is not published yet: No published Survivor weeks found'}),{summary:'Survivor is not published yet: No published Survivor weeks found',alerts:[]});
  assert.deepEqual(rulesSummary({ready:false}),{summary:'Loading contest rules and rulings…',alerts:[]});
  assert.deepEqual(rulesSummary(rulesAnswer(null)),{summary:'Loading contest rules and rulings…',alerts:[]},'ready before the first ruling load');
  assert.deepEqual(rulesSummary(rulesAnswer({state:'hold',contestType:"Pick'em contest",heading:'ON HOLD · Ruling data unavailable',text:'The contest rules and rulings could not be loaded or verified (ruling data unavailable). Results that depend on them are on hold until they load; nothing is graded from the NFL feed alone.',confirmation:'…'})),
    {summary:'ON HOLD · Ruling data unavailable',alerts:[{tone:'bad',label:'ON HOLD',text:'The contest rules and rulings could not be loaded or verified (ruling data unavailable). Results that depend on them are on hold until they load; nothing is graded from the NFL feed alone.'}]});
  assert.deepEqual(rulesSummary(rulesAnswer({state:'inactive',contestType:'Pool contest',heading:'No contest-scoped rulings',text:'…',confirmation:'…'})),{summary:'No contest-scoped rulings',alerts:[]});
  assert.deepEqual(rulesSummary(rulesAnswer(readyModel())),{summary:'Void policy · revision 1 · no incident rulings',alerts:[]});
  const busy=readyModel({stale:'The rules and rulings could not be refreshed just now; these are the ones last verified on this page.',incidents:[
    incident(),
    incident({key:'3|DEN|KC|1',matchup:'DEN @ KC',status:'UNDER REVIEW',review:'UNDER REVIEW: the feed now reports a completed final. The ruling stays applied until the commissioner changes it.'}),
    incident({key:'3|LV|LAC|1',matchup:'LV @ LAC',status:'HOLD',detail:'On hold: the ruling cites policy revision 2, which does not exist. No consequence is applied.'}),
    incident({key:'2|GB|MIN|1',week:2,matchup:'GB @ MIN',status:'WITHDRAWN',detail:'The ruling was withdrawn: there is no active ruling, so the NFL result or the awaiting-ruling state applies.'})]});
  assert.deepEqual(rulesSummary(rulesAnswer(busy)),{summary:'Void policy · revision 1 · 1 applied · 1 under review · 1 on hold · 1 withdrawn · RULINGS STALE',alerts:[
    {tone:'warn',label:'RULINGS STALE',text:'The rules and rulings could not be refreshed just now; these are the ones last verified on this page.'},
    {tone:'warn',label:'HOLD',text:'Week 3 · LV @ LAC · On hold: the ruling cites policy revision 2, which does not exist. No consequence is applied.'},
    {tone:'warn',label:'UNDER REVIEW',text:'Week 3 · DEN @ KC · UNDER REVIEW: the feed now reports a completed final. The ruling stays applied until the commissioner changes it.'},
    {tone:'info',label:'APPLIED',text:'Week 3 · BUF @ CIN · VOID: removed from scoring, with no win, no loss and no points. Applied by commissioner ruling under policy revision 1.'}]});
  assert.deepEqual(rulesSummary(rulesAnswer(readyModel({policy:null,incidents:[incident()]}))).summary,'No policy in force · 1 applied');
  assert.equal(alertsHtml(rulesSummary(rulesAnswer(busy)).alerts).split('<div class="rules-alert-line').length-1,4);
  assert.equal(alertsHtml([{tone:'warn',label:'HOLD',text:'<b>x</b> & y'}]),'<div class="rules-alert-line tone-warn"><b>HOLD</b><span>&lt;b&gt;x&lt;/b&gt; &amp; y</span></div>');
  assert.equal(alertsHtml([]),'');assert.equal(alertsHtml(null),'');
});

// ---- A small DOM: elements with attributes, classList, dataset, hidden, open, checked, disabled, value, textContent and
// innerHTML (parsed), simple selectors (tag, #id, .class, [attr], [attr="value"], compounds and descendants), events that
// bubble to the document, and focus. Only what rules-cards.js uses.
const VOID=new Set(['img','input','br','hr','meta','link','path','source','wbr']);
const decode=s=>s.replace(/&amp;|&lt;|&gt;|&quot;|&#39;/g,m=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"}[m]));
const encode=s=>String(s).replace(/[&<>]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[m]));
const kebab=k=>k.replace(/[A-Z]/g,m=>'-'+m.toLowerCase());
class TextNode{constructor(text){this.nodeType=3;this.text=text;this.parent=null}get textContent(){return this.text}}
class ClassList{
  constructor(node){this.node=node}
  get list(){return (this.node.getAttribute('class')||'').split(/\s+/).filter(Boolean)}
  set(list){this.node.setAttribute('class',list.join(' '))}
  contains(c){return this.list.includes(c)}
  add(...cs){const l=this.list;for(const c of cs)if(!l.includes(c))l.push(c);this.set(l)}
  remove(...cs){this.set(this.list.filter(c=>!cs.includes(c)))}
  toggle(c,force){const has=this.contains(c),want=force===undefined?!has:!!force;if(want&&!has)this.add(c);if(!want&&has)this.remove(c);return want}
}
function callListeners(node,event){for(const l of (node.listeners.get(event.type)||[]).slice()){if(l.once)node.listeners.set(event.type,node.listeners.get(event.type).filter(x=>x!==l));l.fn.call(node,event)}}
const flag=name=>({get(){return this.hasAttribute(name)},set(v){if(v)this.setAttribute(name,'');else this.removeAttribute(name)}});
class Element{
  constructor(tag,doc){
    this.nodeType=1;this.localName=tag.toLowerCase();this.tagName=this.localName.toUpperCase();this.doc=doc;this.children=[];this.parent=null;this.attrs=new Map();this.listeners=new Map();this.classList=new ClassList(this);
    this.dataset=new Proxy({},{get:(_,k)=>typeof k==='string'?(this.getAttribute('data-'+kebab(k))??undefined):undefined,set:(_,k,v)=>{this.setAttribute('data-'+kebab(k),String(v));return true},has:(_,k)=>this.hasAttribute('data-'+kebab(k))});
  }
  setAttribute(k,v){this.attrs.set(k,String(v))}getAttribute(k){return this.attrs.has(k)?this.attrs.get(k):null}hasAttribute(k){return this.attrs.has(k)}removeAttribute(k){this.attrs.delete(k)}
  get id(){return this.getAttribute('id')||''}set id(v){this.setAttribute('id',v)}
  get className(){return this.getAttribute('class')||''}set className(v){this.setAttribute('class',v)}
  // A select's value is its selected option's (the first option without one); setting it selects that option, as in the DOM.
  get value(){if(this.localName!=='select')return this.attrs.get('value')??'';const options=this.querySelectorAll('option');return(options.find(o=>o.hasAttribute('selected'))||options[0])?.getAttribute('value')??''}
  set value(v){if(this.localName!=='select'){this.setAttribute('value',v);return}const options=this.querySelectorAll('option'),hit=options.find(o=>o.getAttribute('value')===String(v));if(!hit)return;for(const o of options)o.removeAttribute('selected');hit.setAttribute('selected','')}
  appendChild(c){if(c.parent)c.parent.children=c.parent.children.filter(x=>x!==c);c.parent=this;this.children.push(c);return c}
  append(...cs){for(const c of cs)this.appendChild(typeof c==='string'?new TextNode(c):c)}
  remove(){if(this.parent){this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null}}
  replaceChildren(...cs){for(const c of this.children)c.parent=null;this.children=[];this.append(...cs)}
  get textContent(){return this.children.map(c=>c.textContent).join('')}
  set textContent(v){this.replaceChildren();if(v!==''&&v!=null)this.appendChild(new TextNode(String(v)))}
  get innerHTML(){return this.children.map(serialize).join('')}
  set innerHTML(html){this.replaceChildren();for(const c of parse(String(html),this.doc))this.appendChild(c)}
  get elements(){const out=[];(function walk(n){for(const c of n.children)if(c.nodeType===1){out.push(c);walk(c)}})(this);return out}
  querySelectorAll(sel){return this.elements.filter(e=>matchesSelector(e,sel))}
  querySelector(sel){return this.querySelectorAll(sel)[0]||null}
  matches(sel){return matchesSelector(this,sel)}
  closest(sel){let n=this;while(n&&n.nodeType===1){if(n.matches(sel))return n;n=n.parent}return null}
  addEventListener(type,fn,options){const list=this.listeners.get(type)||[];list.push({fn,once:!!(options&&options.once)});this.listeners.set(type,list)}
  removeEventListener(type,fn){this.listeners.set(type,(this.listeners.get(type)||[]).filter(l=>l.fn!==fn))}
  dispatchEvent(event){
    try{if(event.target==null)event.target=this}catch{}
    for(let node=this;node;node=node.parent){callListeners(node,event);if(event.bubbles===false||event.cancelBubble)return !event.defaultPrevented}
    callListeners(this.doc,event);
    return !event.defaultPrevented;
  }
  click(){this.dispatchEvent({type:'click',bubbles:true,target:this,defaultPrevented:false,preventDefault(){this.defaultPrevented=true},stopPropagation(){this.cancelBubble=true}})}
  change(){this.dispatchEvent({type:'change',bubbles:true,target:this,defaultPrevented:false,preventDefault(){},stopPropagation(){this.cancelBubble=true}})}
  focus(){this.doc.activeElement=this}
  blur(){if(this.doc.activeElement===this)this.doc.activeElement=null}
}
Object.defineProperties(Element.prototype,{hidden:flag('hidden'),open:flag('open'),checked:flag('checked'),disabled:flag('disabled')});
function matchesCompound(el,compound){
  const re=/([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g;let m,any=false;
  while((m=re.exec(compound))){
    any=true;
    if(m[1]){if(el.localName!==m[1].toLowerCase())return false}
    else if(m[2]){if(el.id!==m[2])return false}
    else if(m[3]){if(!el.classList.contains(m[3]))return false}
    else if(m[4]){if(!el.hasAttribute(m[4]))return false;if(m[5]!==undefined&&el.getAttribute(m[4])!==m[5])return false}
  }
  return any;
}
function matchesSelector(el,selector){
  return String(selector).split(',').some(s=>{
    const parts=s.trim().split(/\s+/);let node=el;
    if(!matchesCompound(node,parts[parts.length-1]))return false;
    for(let k=parts.length-2;k>=0;k--){node=node.parent;while(node&&node.nodeType===1&&!matchesCompound(node,parts[k]))node=node.parent;if(!node||node.nodeType!==1)return false}
    return true;
  });
}
const serialize=n=>n.nodeType===3?encode(n.text):`<${n.localName}${[...n.attrs].map(([k,v])=>v===''?` ${k}`:` ${k}="${v.replace(/"/g,'&quot;')}"`).join('')}>${VOID.has(n.localName)?'':n.children.map(serialize).join('')+`</${n.localName}>`}`;
function parse(html,doc){
  const root=[],stack=[];let i=0;
  const push=n=>{if(stack.length){stack[stack.length-1].children.push(n);n.parent=stack[stack.length-1]}else root.push(n)};
  while(i<html.length){
    if(html.startsWith('<!--',i)){const end=html.indexOf('-->',i);i=end<0?html.length:end+3;continue}
    if(html[i]==='<'){
      const end=html.indexOf('>',i);let tag=html.slice(i+1,end);i=end+1;
      if(tag.startsWith('/')){const name=tag.slice(1).trim().toLowerCase();for(let k=stack.length-1;k>=0;k--)if(stack[k].localName===name){stack.length=k;break}continue}
      const selfClosing=tag.trim().endsWith('/');if(selfClosing)tag=tag.trim().slice(0,-1);
      const m=/^([a-zA-Z][\w-]*)\s*([\s\S]*)$/.exec(tag.trim()),el=new Element(m[1],doc),attrs=/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g;let a;
      while((a=attrs.exec(m[2])))el.setAttribute(a[1],decode(a[2]??a[3]??a[4]??''));
      push(el);if(!selfClosing&&!VOID.has(el.localName))stack.push(el);
    }else{const next=html.indexOf('<',i),text=html.slice(i,next<0?html.length:next);i=next<0?html.length:next;if(text)push(new TextNode(decode(text)))}
  }
  return root;
}
function makeDocument(html){
  const doc={listeners:new Map(),activeElement:null,
    createElement:tag=>new Element(tag,doc),
    getElementById:id=>doc.body.elements.find(e=>e.id===id)||null,
    querySelectorAll:sel=>doc.body.querySelectorAll(sel),querySelector:sel=>doc.body.querySelector(sel),
    addEventListener(type,fn,options){const list=doc.listeners.get(type)||[];list.push({fn,once:!!(options&&options.once)});doc.listeners.set(type,list)},
    removeEventListener(type,fn){doc.listeners.set(type,(doc.listeners.get(type)||[]).filter(l=>l.fn!==fn))},
    dispatchEvent(event){try{if(event.target==null)event.target=doc}catch{}callListeners(doc,event);return !event.defaultPrevented}};
  doc.body=new Element('body',doc);doc.body.innerHTML=html;doc.body.dataset.view='picks';
  return doc;
}
let instance=0;
// A page: the real Rules and rulings and Survivor panels, the two apps as listeners (answering a rules request with their
// fixture, or null for an app that is not there), and the module booted on it.
async function page({pickemRules=()=>rulesAnswer(readyModel({incidents:[incident()]})),survivorRules=()=>({ready:true,contest:'survivor',week:3,model:readyModel({contestType:'Survivor contest',contestName:'Pool Center 2026 Survivor',policy:{revision:1,effectiveWeek:1,name:'Advance, team used',text:'…',publicNote:null},revisions:[{revision:1,effectiveWeek:1,name:'Advance, team used',publicNote:null}]})})}={}){
  const doc=makeDocument(PAGE);
  globalThis.document=doc;
  globalThis.location={href:'https://example.test/nfl-pool/?view=rules',search:'?view=rules'};
  const store=new Map(),writes=[];
  globalThis.localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{writes.push([k,String(v)]);store.set(k,String(v))},removeItem:k=>store.delete(k)};
  const answers={pickem:pickemRules,survivor:survivorRules},asked=[];
  doc.addEventListener('poolcenter:picks',e=>{asked.push(['picks',e.detail.contest])});
  doc.addEventListener('poolcenter:rules',e=>{asked.push(['rules',e.detail.contest]);const answer=answers[e.detail.contest];if(answer)e.detail.snapshot=answer()});
  const timers=[],realSetInterval=globalThis.setInterval,realSetTimeout=globalThis.setTimeout;
  globalThis.setInterval=(fn,ms)=>{timers.push(['setInterval',ms]);return 0};
  globalThis.setTimeout=(fn,ms,...a)=>{if(ms>0)timers.push(['setTimeout',ms]);return realSetTimeout(fn,ms,...a)};
  try{await import(`./rules-cards.js?instance=${++instance}`)}finally{globalThis.setInterval=realSetInterval;globalThis.setTimeout=realSetTimeout}
  await flush();
  const card=contest=>doc.querySelector(`[data-rules-card="${contest}"]`);
  return{doc,store,writes,answers,asked,timers,
    card,toggle:contest=>doc.querySelector(`[data-rules-toggle="${contest}"]`),body:contest=>doc.getElementById(`${contest}-rules-body`),
    summary:contest=>doc.querySelector(`[data-rules-summary="${contest}"]`).textContent,alerts:contest=>doc.querySelector(`[data-rules-alerts="${contest}"]`),
    label:contest=>doc.querySelector(`[data-rules-card="${contest}"] [data-rules-toggle-label]`).textContent,
    update:contest=>doc.dispatchEvent(new CustomEvent('poolcenter:update',{detail:{contest}}))};
}

// ---- The page part: collapsible Rules & rulings (unchanged from V1.3).
await check('boot: both Rules & rulings cards are collapsed as the page ships (body hidden, the control says Expand), with the summary and the alerts from the apps’ own models visible, nothing written, no timer started',async()=>{
  const p=await page();
  for(const contest of ['pickem','survivor']){
    assert.equal(p.body(contest).hidden,true,`${contest} body hidden`);
    assert.equal(p.toggle(contest).getAttribute('aria-expanded'),'false',`${contest} collapsed`);
    assert.equal(p.toggle(contest).getAttribute('aria-controls'),`${contest}-rules-body`);
    assert.equal(p.toggle(contest).getAttribute('aria-label'),'Expand Rules & rulings');
    assert.equal(p.label(contest),'Expand');
    assert.equal(p.card(contest).classList.contains('is-collapsed'),true);
    assert(p.doc.getElementById(contest==='pickem'?'pickemRules':'svRules').closest('.rules-panel')===p.body(contest),`the app's container is inside the ${contest} body`);
  }
  assert.equal(p.summary('pickem'),'Void policy · revision 1 · 1 applied');
  assert.equal(p.alerts('pickem').innerHTML,'<div class="rules-alert-line tone-info"><b>APPLIED</b><span>Week 3 · BUF @ CIN · VOID: removed from scoring, with no win, no loss and no points. Applied by commissioner ruling under policy revision 1.</span></div>');
  assert.equal(p.summary('survivor'),'Advance, team used policy · revision 1 · no incident rulings');
  assert.equal(p.alerts('survivor').innerHTML,'');
  assert.deepEqual(p.asked.filter(([kind])=>kind==='rules'),[['rules','pickem'],['rules','survivor']],'each card asks its own app once at boot');
  assert.deepEqual(p.writes,[],'nothing is written until a choice is made');
  assert.deepEqual(p.timers,[],'no timer: the apps say when something changed');
});
await check('the control expands and collapses with a click (so with Enter or Space on the button), keeps focus, and names its state for assistive technology',async()=>{
  const p=await page();
  for(const contest of ['pickem','survivor']){
    const toggle=p.toggle(contest);
    toggle.focus();toggle.click();
    assert.equal(p.body(contest).hidden,false,`${contest} expanded`);
    assert.equal(toggle.getAttribute('aria-expanded'),'true');assert.equal(toggle.getAttribute('aria-label'),'Collapse Rules & rulings');assert.equal(p.label(contest),'Collapse');
    assert.equal(p.card(contest).classList.contains('is-collapsed'),false);
    assert.equal(p.doc.activeElement,toggle,'focus stays on the control');
    toggle.click();
    assert.equal(p.body(contest).hidden,true,`${contest} collapsed again`);
    assert.equal(toggle.getAttribute('aria-expanded'),'false');assert.equal(p.label(contest),'Expand');assert.equal(p.card(contest).classList.contains('is-collapsed'),true);
  }
  assert.equal(p.body('pickem').hidden,true);assert.equal(p.body('survivor').hidden,true);
  p.toggle('pickem').click();assert.equal(p.body('pickem').hidden,false);assert.equal(p.body('survivor').hidden,true,'each card has its own state');
});
await check('the expanded or collapsed state survives every refresh: an app’s update re-reads its model for the summary and the alerts and never touches the body',async()=>{
  const p=await page();
  p.toggle('pickem').click();
  const inner=p.doc.getElementById('pickemRules');inner.innerHTML='<div class="rules-grid">rendered by weekly-app.js</div>';
  p.answers.pickem=()=>rulesAnswer(readyModel({stale:'The rules and rulings could not be refreshed just now; these are the ones last verified on this page.',incidents:[incident({status:'UNDER REVIEW',review:'UNDER REVIEW: the feed now reports a completed final. The ruling stays applied until the commissioner changes it.'})]}));
  for(let i=0;i<3;i++)p.update('pickem');
  assert.equal(p.body('pickem').hidden,false,'still expanded');assert.equal(p.toggle('pickem').getAttribute('aria-expanded'),'true');
  assert.equal(inner.innerHTML,'<div class="rules-grid">rendered by weekly-app.js</div>','the app’s rendering is untouched');
  assert.equal(p.summary('pickem'),'Void policy · revision 1 · 1 under review · RULINGS STALE');
  assert.deepEqual(p.alerts('pickem').querySelectorAll('.rules-alert-line').map(a=>a.textContent),[
    'RULINGS STALEThe rules and rulings could not be refreshed just now; these are the ones last verified on this page.',
    'UNDER REVIEWWeek 3 · BUF @ CIN · UNDER REVIEW: the feed now reports a completed final. The ruling stays applied until the commissioner changes it.']);
  p.update('survivor');
  assert.equal(p.body('pickem').hidden,false,'Survivor’s update leaves Pick’em’s card alone');assert.equal(p.body('survivor').hidden,true);
  p.toggle('pickem').click();p.update('pickem');
  assert.equal(p.body('pickem').hidden,true,'collapsed stays collapsed through a refresh');
});
await check('ON HOLD, HOLD, UNDER REVIEW and stale warnings stay visible while the card is collapsed, in a live status region; a loading or unavailable app shows its reason',async()=>{
  const hold=await page({pickemRules:()=>rulesAnswer({state:'hold',contestType:"Pick'em contest",heading:'ON HOLD · Ruling data unavailable',text:'The contest rules and rulings could not be loaded or verified (ruling data unavailable). Results that depend on them are on hold until they load; nothing is graded from the NFL feed alone.',confirmation:'…'}),
    survivorRules:()=>({ready:true,contest:'survivor',week:3,model:readyModel({incidents:[incident({status:'HOLD',detail:'On hold: the ruling cites policy revision 2, which does not exist. No consequence is applied.'})]})})});
  assert.equal(hold.body('pickem').hidden,true);
  assert.equal(hold.summary('pickem'),'ON HOLD · Ruling data unavailable');
  assert.match(hold.alerts('pickem').innerHTML,/^<div class="rules-alert-line tone-bad"><b>ON HOLD<\/b><span>The contest rules and rulings could not be loaded/);
  assert.equal(hold.alerts('pickem').getAttribute('aria-live'),'polite');assert.equal(hold.alerts('pickem').getAttribute('role'),'status');
  assert.match(hold.alerts('survivor').innerHTML,/^<div class="rules-alert-line tone-warn"><b>HOLD<\/b><span>Week 3 · BUF @ CIN · On hold: the ruling cites policy revision 2/);
  const loading=await page({pickemRules:()=>({ready:false,reason:'Loading contest rules and rulings…'}),survivorRules:()=>({ready:false,reason:'Survivor is not published yet: No published Survivor weeks found'})});
  assert.equal(loading.summary('pickem'),'Loading contest rules and rulings…');assert.equal(loading.alerts('pickem').innerHTML,'');
  assert.equal(loading.summary('survivor'),'Survivor is not published yet: No published Survivor weeks found');
  const silent=await page({pickemRules:null,survivorRules:null});
  assert.equal(silent.summary('pickem'),'Loading contest rules and rulings…','an app that does not answer');
});

await check('the cards ask only for the rules, never for the picks, and a page without a card is left alone',async()=>{
  const p=await page();p.update('pickem');p.update('survivor');p.update('other');
  assert.deepEqual(p.asked,[['rules','pickem'],['rules','survivor'],['rules','pickem'],['rules','survivor']]);
  const doc=makeDocument('<div class="other"><div id="gamegrid"></div></div>');
  globalThis.document=doc;
  const mod=await import(`./rules-cards.js?instance=${++instance}`);
  assert.equal(mod.boot(),null);
  assert.equal(doc.body.innerHTML,'<div class="other"><div id="gamegrid"></div></div>');
});

assert.equal(failures.length,0,`Rules & rulings card regressions failed (${failures.length}):\n  ${failures.join('\n  ')}`);
console.log('rules-cards regressions passed: the summary and alerts from the apps’ own models, both cards collapsed as shipped, the control and its state through every refresh, warnings in sight while collapsed, and a page without a card left alone');
