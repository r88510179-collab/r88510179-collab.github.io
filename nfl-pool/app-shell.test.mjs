// App shell regressions: the appearance control (theme.js), the page status line (app-status.js) and the design system's
// own contract (pool-center.css and the page that loads it): both themes define every token, text meets WCAG AA contrast on
// every surface it sits on, nothing is set under 11px, there are no pills, glows or blurs, focus is always visible, motion
// respects the device setting, and the page loads the sheet last with its typefaces preloaded and its theme applied before
// the first paint.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {STORAGE_KEY,CHOICES,THEME_COLORS,normalizeChoice,readChoice,writeChoice,resolvedTheme,applyChoice,boot as bootTheme} from './theme.js';
import {NO_WEEKS,pageStatus,boot as bootStatus,markScrollRegions} from './app-status.js';

const failures=[];
const check=async(name,fn)=>{try{await fn()}catch(error){failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
const css=readFileSync(new URL('./pool-center.css',import.meta.url),'utf8'),page=readFileSync(new URL('./index.html',import.meta.url),'utf8');

// ---- theme.js
function themeDocument(){
  const attrs=new Map(),events=[];
  const meta=media=>({media,content:'',getAttribute(k){return k==='media'?this.media:this.content},setAttribute(k,v){if(k==='content')this.content=v}});
  const button=choice=>({dataset:{themeChoice:choice},pressed:null,listeners:[],setAttribute(k,v){if(k==='aria-pressed')this.pressed=v},addEventListener(t,f){this.listeners.push(f)},click(){for(const f of this.listeners)f()}});
  const metas=[meta('(prefers-color-scheme: light)'),meta('(prefers-color-scheme: dark)')],buttons=CHOICES.map(button);
  return{metas,buttons,events,documentElement:{setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),getAttribute:k=>attrs.get(k)??null},
    querySelectorAll:sel=>sel==='meta[name="theme-color"]'?metas:sel==='[data-theme-choice]'?buttons:[],dispatchEvent:e=>{events.push(e);return true}};
}
const memory=(initial={})=>{const store=new Map(Object.entries(initial)),writes=[];return{store,writes,getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{writes.push(['set',k,v]);store.set(k,String(v))},removeItem:k=>{writes.push(['remove',k]);store.delete(k)}}};
await check('the appearance choice is System, Light or Dark; anything else stored is System, and System is stored as nothing',()=>{
  assert.equal(STORAGE_KEY,'poolcenter.theme');assert.deepEqual(CHOICES,['system','light','dark']);assert.deepEqual(THEME_COLORS,{light:'#F3EFE6',dark:'#13110E'});
  assert.deepEqual(['light','dark','system','auto','',null,undefined,1,'DARK'].map(normalizeChoice),['light','dark','system','system','system','system','system','system','system']);
  assert.equal(readChoice(memory()),'system');assert.equal(readChoice(memory({[STORAGE_KEY]:'dark'})),'dark');assert.equal(readChoice(memory({[STORAGE_KEY]:'purple'})),'system');
  assert.equal(readChoice({getItem(){throw new Error('denied')}}),'system');assert.equal(readChoice(undefined),'system');
  const s=memory({other:'keep'});
  assert.equal(writeChoice('dark',s),true);assert.equal(s.store.get(STORAGE_KEY),'dark');
  assert.equal(writeChoice('system',s),true);assert.equal(s.store.has(STORAGE_KEY),false,'Auto removes the key');assert.equal(s.store.get('other'),'keep');
  assert.equal(writeChoice('nonsense',s),true);assert.equal(s.store.has(STORAGE_KEY),false);
  assert.equal(writeChoice('light',{setItem(){throw new Error('quota')}}),false);assert.equal(writeChoice('light',undefined),false);
  assert.deepEqual([resolvedTheme('system',true),resolvedTheme('system',false),resolvedTheme('light',true),resolvedTheme('dark',false),resolvedTheme('x',true)],['dark','light','light','dark','dark']);
});
await check('a choice is applied to the page, the browser’s theme colour and the control together; Auto hands the page back to the device',()=>{
  const doc=themeDocument();
  assert.equal(applyChoice(doc,'dark'),'dark');
  assert.equal(doc.documentElement.getAttribute('data-theme'),'dark');assert.deepEqual(doc.metas.map(m=>m.content),['#13110E','#13110E'],'a forced theme colours the browser the same way on any device setting');
  assert.deepEqual(doc.buttons.map(b=>b.pressed),['false','false','true']);
  applyChoice(doc,'light');assert.equal(doc.documentElement.getAttribute('data-theme'),'light');assert.deepEqual(doc.metas.map(m=>m.content),['#F3EFE6','#F3EFE6']);
  assert.equal(applyChoice(doc,'system'),'system');
  assert.equal(doc.documentElement.getAttribute('data-theme'),null);assert.deepEqual(doc.metas.map(m=>m.content),['#F3EFE6','#13110E'],'each tag answers its own device setting again');
  assert.deepEqual(doc.buttons.map(b=>b.pressed),['true','false','false']);
  assert.equal(applyChoice(doc,'purple'),'system');
});
await check('boot applies the saved choice, the control saves and announces a new one, and another tab’s change is followed without writing it back',()=>{
  const doc=themeDocument(),storage=memory({[STORAGE_KEY]:'dark'}),windowListeners={};
  globalThis.localStorage=storage;
  try{
    const theme=bootTheme(doc,{addEventListener:(type,fn)=>{windowListeners[type]=fn}});
    assert.equal(theme.choice,'dark');assert.equal(doc.documentElement.getAttribute('data-theme'),'dark');assert.deepEqual(storage.writes,[],'reading the saved choice writes nothing');
    doc.buttons[1].click();
    assert.equal(theme.choice,'light');assert.equal(storage.store.get(STORAGE_KEY),'light');assert.deepEqual(doc.events.map(e=>[e.type,e.detail.choice]),[['poolcenter:theme','light']]);
    doc.buttons[0].click();assert.equal(theme.choice,'system');assert.equal(storage.store.has(STORAGE_KEY),false);
    const before=storage.writes.length;storage.store.set(STORAGE_KEY,'dark');
    windowListeners.storage({key:'something.else'});assert.equal(theme.choice,'system','another key is not this module’s');
    windowListeners.storage({key:STORAGE_KEY});assert.equal(theme.choice,'dark');assert.equal(storage.writes.length,before,'following another tab writes nothing');
    storage.store.clear();windowListeners.storage({key:null});assert.equal(theme.choice,'system','storage cleared elsewhere is Auto');
  }finally{delete globalThis.localStorage}
  // A browser that refuses storage still switches themes for the page it is on.
  globalThis.localStorage={getItem(){throw new Error('denied')},setItem(){throw new Error('denied')},removeItem(){throw new Error('denied')}};
  try{const doc2=themeDocument(),t=bootTheme(doc2,{});doc2.buttons[2].click();assert.equal(t.choice,'dark');assert.equal(doc2.documentElement.getAttribute('data-theme'),'dark')}finally{delete globalThis.localStorage}
});

// ---- app-status.js
const season={ready:true},pk=(o={})=>({ready:true,feed:{failed:false},...o});
await check('the page says one thing, the most serious first: failed to load, nothing published, offline, loading, scores not arriving; a normal week says nothing',()=>{
  assert.deepEqual(pageStatus({season,pickem:pk()}),{state:'ready',tone:null,text:'',action:null});
  assert.deepEqual(pageStatus({}),{state:'loading',tone:'info',text:'Loading the published week…',action:null});
  assert.equal(pageStatus({season:{ready:false,reason:"no Pick'em week is on screen"}}).state,'loading');
  assert.deepEqual(pageStatus({season:{ready:false,switching:true,reason:'another week is loading'},pickem:{ready:false,reason:'Another week is loading. Share again once it is on screen.'}}),{state:'ready',tone:null,text:'',action:null},'changing week is not a problem to report');
  const failed=pageStatus({season:{ready:false,failed:true,reason:'the weekly pool data could not be loaded (week data 500)'}});
  assert.deepEqual([failed.state,failed.tone,failed.action],['failed','bad','reload']);assert.match(failed.text,/^The weekly pool data could not be loaded\. Nothing is wrong with your picks/);
  const offlineBoot=pageStatus({season:{ready:false,failed:true,reason:'the weekly pool data could not be loaded (Failed to fetch)'},online:false});
  assert.deepEqual([offlineBoot.state,offlineBoot.tone,offlineBoot.action],['failed','warn','reload']);assert.match(offlineBoot.text,/^This device is offline, so the week could not be loaded\./);
  const empty=pageStatus({season:{ready:false,failed:true,reason:'the weekly pool data could not be loaded (No published pool weeks found)'},online:false});
  assert.deepEqual([empty.state,empty.tone,empty.action],['failed','info',null]);assert.match(empty.text,/^No pool week has been published yet\./);assert(NO_WEEKS.test('No published pool weeks found'));
  const offline=pageStatus({season,pickem:pk({feed:{failed:true}}),online:false});
  assert.deepEqual([offline.state,offline.tone,offline.action],['ready','warn',null]);assert.match(offline.text,/^This device is offline\. The week on screen is the last one loaded here/);
  const feed=pageStatus({season,pickem:pk({feed:{failed:true}})});
  assert.deepEqual([feed.state,feed.tone,feed.action],['ready','warn','refresh']);assert.match(feed.text,/^Scores are not reaching this page\. Standings show the last verified results/);
  const never=pageStatus({season,pickem:{ready:false,reason:'Scores for this week could not be loaded, so there are no standings to share yet.'}});
  assert.deepEqual([never.state,never.action],['ready','refresh']);assert.match(never.text,/nothing is graded/);
  assert.deepEqual(pageStatus({season,pickem:{ready:false,reason:'Scores for this week are still loading.'}}),{state:'ready',tone:null,text:'',action:null},'scores still arriving is ordinary');
  assert.deepEqual(pageStatus({season,pickem:null}),{state:'ready',tone:null,text:'',action:null});
});
await check('boot marks the page’s state, shows the line only when there is something to say, and its one button reloads or presses Refresh',()=>{
  const listeners={},windowListeners={},made=[];let reloads=0,refreshes=0,seasonAnswer={ready:false,reason:"no Pick'em week is on screen"},pickemAnswer=null;
  const node={hidden:true,dataset:{},children:[],append(...c){this.children.push(...c)}};
  const lead={textContent:'D.C.',dataset:{}};
  const doc={body:{dataset:{}},getElementById:id=>id==='appStatus'?node:id==='refresh'?{click:()=>{refreshes++}}:id==='leaderName'?lead:null,
    createElement:tag=>{const el={tag,hidden:false,textContent:'',className:'',listeners:[],addEventListener(t,f){this.listeners.push(f)},click(){for(const f of this.listeners)f()}};made.push(el);return el},
    addEventListener:(type,fn)=>{(listeners[type]||=[]).push(fn)},dispatchEvent:event=>{for(const fn of listeners[event.type]||[])fn(event);return true}};
  doc.addEventListener('poolcenter:season',e=>{if(e.detail.op==='state')e.detail.result=seasonAnswer});
  doc.addEventListener('poolcenter:share',e=>{if(e.detail.contest==='pickem')e.detail.snapshot=pickemAnswer});
  const win={navigator:{onLine:true},location:{reload:()=>{reloads++}},addEventListener:(type,fn)=>{windowListeners[type]=fn}};
  const update=()=>doc.dispatchEvent({type:'poolcenter:update',detail:{contest:'pickem'}});
  const timers=[],realSetInterval=globalThis.setInterval;globalThis.setInterval=(...a)=>{timers.push(a);return 0};
  try{
    bootStatus(doc,win);
    const [text,button]=made;
    assert.deepEqual([doc.body.dataset.poolState,node.hidden,text.textContent,button.hidden,node.dataset.tone],['loading',false,'Loading the published week…',true,'info']);
    assert.deepEqual([text.className,button.className,button.type],['pc-status-text','pc-status-action','button']);
    seasonAnswer={ready:true};pickemAnswer={ready:true,feed:{failed:false}};update();
    assert.deepEqual([doc.body.dataset.poolState,node.hidden,text.textContent,button.hidden],['ready',true,'',true],'a normal week shows no line');
    // The line is a live region: a refresh that changes nothing writes nothing, so nothing is announced again.
    {let writes=0,value=text.textContent;Object.defineProperty(text,'textContent',{configurable:true,get:()=>value,set:v=>{value=v;writes++}});
      pickemAnswer={ready:true,feed:{failed:true}};update();update();update();assert.deepEqual([writes,value.startsWith('Scores are not reaching this page.')],[1,true],'three refreshes with the same outage say it once');
      pickemAnswer={ready:true,feed:{failed:false}};update();update();assert.deepEqual([writes,value],[2,'']);Object.defineProperty(text,'textContent',{configurable:true,writable:true,value})}
    assert.equal(lead.dataset.fit,'short','one name is a headline');assert.equal(doc.body.dataset.groupLevel,'false');
    pickemAnswer={ready:true,feed:{failed:false},entries:[{name:'D.C.',leader:true},{name:'JC',leader:true}]};update();assert.equal(doc.body.dataset.groupLevel,'true','a level group has no leader to mark in red');
    pickemAnswer={ready:true,feed:{failed:false},entries:[{name:'D.C.',leader:true},{name:'JC',leader:false}]};update();assert.equal(doc.body.dataset.groupLevel,'false');
    pickemAnswer={ready:true,feed:{failed:false},entries:[{name:'D.C.',leader:true}]};update();assert.equal(doc.body.dataset.groupLevel,'false','one entry alone is its own leader');
    // Scores that have not arrived grade nothing, so nobody leads; and while another week loads, the week on screen keeps its mark.
    pickemAnswer={ready:false,reason:'Scores for this week could not be loaded, so there are no standings to share yet.'};update();assert.equal(doc.body.dataset.groupLevel,'true','nothing is graded, so no row is marked as leading');
    pickemAnswer={ready:true,feed:{failed:false},entries:[{name:'D.C.',leader:true},{name:'JC',leader:false}]};update();assert.equal(doc.body.dataset.groupLevel,'false');
    seasonAnswer={ready:false,switching:true,reason:'another week is loading'};pickemAnswer={ready:false,reason:'Another week is loading. Share again once it is on screen.'};update();assert.equal(doc.body.dataset.groupLevel,'false','changing week does not unmark the week still on screen');
    seasonAnswer={ready:true};pickemAnswer={ready:true,feed:{failed:false}};update();
    lead.textContent='D.C. / JC';update();assert.equal(lead.dataset.fit,'short');lead.textContent='D.C. / JC / DJS';update();assert.equal(lead.dataset.fit,'mid');
    lead.textContent='D.C. / JC / DJS / Thaddeus';update();assert.equal(lead.dataset.fit,'long','a lead four entries share is set smaller');lead.textContent='D.C.';update();
    doc.dispatchEvent({type:'poolcenter:update',detail:{contest:'survivor'}});
    pickemAnswer={ready:true,feed:{failed:true}};update();
    assert.deepEqual([node.hidden,button.hidden,button.textContent,node.dataset.tone],[false,false,'Refresh scores','warn']);
    button.click();assert.deepEqual([refreshes,reloads],[1,0],'Refresh scores presses the page’s own Refresh');
    win.navigator.onLine=false;windowListeners.offline();
    assert.match(text.textContent,/^This device is offline\./);assert.equal(button.hidden,true);
    win.navigator.onLine=true;windowListeners.online();assert.equal(button.textContent,'Refresh scores');
    seasonAnswer={ready:false,failed:true,reason:'the weekly pool data could not be loaded (week data 500)'};pickemAnswer={ready:false,reason:"Pick'em standings have not loaded yet."};update();
    assert.deepEqual([doc.body.dataset.poolState,button.textContent,node.dataset.tone],['failed','Try again','bad']);
    button.click();assert.deepEqual([refreshes,reloads],[1,1],'Try again reloads the page');
    assert.deepEqual(timers,[],'no timer: the page says when something changed');
    assert.equal(bootStatus({getElementById:()=>null},win),null,'a page without the status line boots nothing');
  }finally{globalThis.setInterval=realSetInterval}
});

await check('a table that scrolls sideways can be reached and scrolled from a keyboard, under its section’s name; one that fits has no tab stop',()=>{
  const box=(scrollWidth,clientWidth,labelledby)=>({scrollWidth,clientWidth,attrs:new Map(),setAttribute(k,v){this.attrs.set(k,String(v))},removeAttribute(k){this.attrs.delete(k)},
    closest:selector=>selector==='section[aria-labelledby]'&&labelledby?{getAttribute:name=>name==='aria-labelledby'?labelledby:null}:null});
  const wide=box(640,358,'stand-title'),fits=box(358,358,'picks-title'),orphan=box(900,358,null);
  const doc={querySelectorAll:selector=>selector==='.table-wrap,.scroll,.fr-scroll,.sb-scroll'?[wide,fits,orphan]:[]};
  markScrollRegions(doc);
  assert.deepEqual([...wide.attrs],[['tabindex','0'],['role','group'],['aria-labelledby','stand-title']],'a group, so the section it sits in stays the one landmark of that name');
  assert.deepEqual([...fits.attrs],[],'a table that fits is left alone');
  assert.deepEqual([...orphan.attrs],[['tabindex','0'],['role','group']],'without a section heading it is still reachable');
  // The window widens: the table fits again and the tab stop goes.
  wide.clientWidth=700;markScrollRegions(doc);
  assert.deepEqual([...wide.attrs],[],'the tab stop, the role and the name all go, so nothing is left announcing a group that does not scroll');
  assert.doesNotThrow(()=>markScrollRegions({}),'a document without the method is not an error');
  // The page's two scrolling tables are the ones the helper looks for, and each sits in a section with a heading.
  for(const [cls,heading] of [['table-wrap','stand-title'],['scroll','picks-title']]){
    const at=page.indexOf(`<div class="${cls}">`);assert(at>0,cls);
    assert.equal(page.lastIndexOf('aria-labelledby="',at)>0&&page.slice(page.lastIndexOf('aria-labelledby="',at)+17).startsWith(heading),true,`${cls} is inside the section named by #${heading}`);
  }
  assert.match(css,/:is\(a,button,summary,select,input,textarea,\[tabindex\]\):focus-visible\{outline:2px solid var\(--pc-focus\)!important/,'and a focused region shows the focus ring');
});

// ---- The design system's contract.
const lum=hex=>{const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(c=>c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4);return 0.2126*r+0.7152*g+0.0722*b};
const contrast=(a,b)=>{const [hi,lo]=[lum(a),lum(b)].sort((x,y)=>y-x);return(hi+0.05)/(lo+0.05)};
const tokens=block=>Object.fromEntries([...block.matchAll(/--(pc-[a-z0-9-]+):(#[0-9A-Fa-f]{6})\b/g)].map(m=>[m[1],m[2]]));
const light=tokens(/^:root\{([\s\S]*?)\n\}/m.exec(css)[1]);
const darkDevice=tokens(/@media\(prefers-color-scheme:dark\)\{:root:not\(\[data-theme="light"\]\)\{([\s\S]*?)\n\}\}/.exec(css)[1]);
const darkForced=tokens(/\n:root\[data-theme="dark"\]\{([\s\S]*?)\n\}/.exec(css)[1]);
await check('on a phone the status is said whole, the week line is two lines, and Standings is two lines an entry instead of a table that scrolls sideways',()=>{
  const phone=css.slice(css.indexOf('@media(max-width:760px){\n  .week-strip .eyebrow{display:none}'));
  // The status has the line under the nameplate to itself, and is never cut with an ellipsis there.
  assert(phone.includes('.header-actions{display:contents}'));
  assert(phone.includes('.feed{order:3;flex:0 0 100%;align-items:baseline;padding:0 0 3px;white-space:normal}'));
  assert(phone.includes('.feed span:last-child{max-width:none;overflow:visible;text-overflow:clip;white-space:normal}'));
  assert(phone.includes('.week{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;white-space:normal;overflow:hidden;text-overflow:clip;line-height:1.3}'));
  // Standings below 600px. The rules count the table's columns, so the order of its head and of a row is pinned here
  // with them: if the page's table ever gains, loses or moves a column, this fails before a label sits on the wrong cell.
  const head=[.../<table><thead><tr>(.*?)<\/tr><\/thead><tbody id="standings">/.exec(page)[1].matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map(m=>m[1]);
  assert.deepEqual(head,['Group','Entry','Overall','W','L','Left','Back','Field outlook','TB']);
  const app=readFileSync(new URL('./weekly-app.js',import.meta.url),'utf8');
  assert(app.includes('<td>${rank}</td><td class="entry">${esc(p.name)}</td><td class="c"><span class="standing-overall">${overall}</span>${overallSub}</td><td class="c w">${p.w}</td><td class="c l">${p.l}</td><td class="c">${p.left}</td><td class="c">${back}</td><td class="c"><span class="standing-overall">${ceiling}</span>${ceilingSub}</td><td class="c">${tb}${tbDelta}</td></tr>'),
    'a row is the nine cells the head names, in that order');
  const narrow=/@media\(max-width:600px\)\{\n  \.standings \.table-wrap\{overflow:visible;background:none\}[\s\S]*?\n\}/.exec(css)?.[0]||'';
  assert(narrow,'the phone layout of Standings');
  assert(narrow.includes('.standings tbody tr{display:grid;grid-template-columns:28px minmax(0,1fr) auto 40px 40px;'));
  // To a screen reader it is still the table: the head and "Left" are out of sight, not removed, so each cell keeps
  // its place under its own column's heading. (Chromium and WebKit both keep the table's roles under this layout.)
  assert(narrow.includes('.standings thead,.standings tbody td:nth-child(6){position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}'));
  assert.doesNotMatch(narrow,/display:none/);
  assert(narrow.includes('.standings tbody td:nth-child(8){grid-column:2/4}'),'the field outlook under the name');
  // Every figure has its label above it: W and L over the record, Back and TB under it. A figure with no label sits over
  // the next one's ("8, BACK, —" reads as "8 back"). The labels are kept out of what a screen reader says where the
  // browser knows the alternative-text syntax, and fall back to the plain declaration where it does not.
  for(const [cell,label] of [['.w','W'],['.l','L'],[':nth-child(7)','Back'],[':nth-child(9)','TB']])
    assert(narrow.includes(`.standings tbody td${cell}::before{content:"${label}";content:"${label}" / ""}`),`${label} is labelled above its figure`);
  assert(narrow.includes('.standings tbody td.w::before,.standings tbody td.l::before,.standings tbody td:nth-child(7)::before,.standings tbody td:nth-child(9)::before{display:block;'),'one style for the four labels');
  assert(css.includes('.standings table{min-width:660px}'),'wider screens keep the table as it was');
});
await check('both themes define every colour token; the dark theme is the same whether the device or the visitor asked for it; the browser colours are the page backgrounds',()=>{
  const names=['pc-bg','pc-surface','pc-sunken','pc-ink','pc-ink-2','pc-ink-3','pc-hair','pc-rule','pc-accent','pc-accent-ink','pc-on-accent','pc-win','pc-loss','pc-warn','pc-info','pc-hold','pc-focus','pc-track'];
  assert.deepEqual(Object.keys(light).sort(),[...names].sort());assert.deepEqual(Object.keys(darkDevice).sort(),[...names].sort());
  assert.deepEqual(darkForced,darkDevice,'one dark theme');
  assert.equal(light['pc-bg'],THEME_COLORS.light);assert.equal(darkDevice['pc-bg'],THEME_COLORS.dark);
  assert.match(css,/^:root\{\n  color-scheme:light;/m);assert.match(css,/:root:not\(\[data-theme="light"\]\)\{\n  color-scheme:dark;/);assert.match(css,/:root\[data-theme="dark"\]\{\n  color-scheme:dark;/);
  // The tokens the older stylesheets use follow the theme too.
  for(const old of ['bg','panel','panel2','panel3','line','line2','text','muted','dim','red','red2','silver','green','gold','orange','shadow'])assert.match(css,new RegExp(`--${old}:var\\(--pc-`),`--${old} follows the theme`);
});
await check('text meets WCAG AA (4.5:1) on every surface it is set on, in both themes; the focus ring and the accent stand out from the page (3:1)',()=>{
  for(const [theme,t] of [['light',light],['dark',darkDevice]]){
    for(const ink of ['pc-ink','pc-ink-2','pc-ink-3','pc-accent-ink','pc-win','pc-loss','pc-warn','pc-info','pc-hold'])for(const surface of ['pc-bg','pc-surface','pc-sunken']){
      const ratio=contrast(t[ink],t[surface]);assert(ratio>=4.5,`${theme}: --${ink} on --${surface} is ${ratio.toFixed(2)}:1`);
    }
    assert(contrast(t['pc-on-accent'],t['pc-accent'])>=4.5,`${theme}: text on the accent`);assert(contrast(t['pc-bg'],t['pc-ink'])>=7,`${theme}: text on an ink plate`);
    assert(contrast(t['pc-focus'],t['pc-bg'])>=3&&contrast(t['pc-accent'],t['pc-bg'])>=3&&contrast(t['pc-rule'],t['pc-bg'])>=3,`${theme}: focus ring, accent and rules against the page`);
  }
});
await check('nothing is set under 11px, and the sheet has no pills, glows, blurs or gradients-as-decoration',()=>{
  const sizes=[...css.matchAll(/font-size:([\d.]+)px|font:[^;{}]*?\s([\d.]+)px\//g)].map(m=>Number(m[1]??m[2]));
  assert(sizes.length>150,'the sheet sets type throughout');assert.equal(Math.min(...sizes),11,'the smallest type is 11px');
  assert.equal(/999px|border-radius:\s*(?:[7-9]|[1-9]\d)px|border-radius:50%/.test(css.replace(/\.dot\{[^}]*\}/,'')),false,'no pills or rounded cards: corners are square or 2px (the brand icon 6px)');
  assert.equal(/blur\(|backdrop-filter:(?!none)|text-shadow|radial-gradient/.test(css),false);
  const gradients=[...css.matchAll(/linear-gradient\(/g)].length;assert.equal(gradients,4,'the only gradients draw the select arrow (two) and the table’s scroll edge (two)');
  const shadows=[...css.matchAll(/box-shadow:([^;}]+)/g)].map(m=>m[1].trim()).filter(v=>v!=='none');
  // A shadow here is never soft: it is the one sheet shadow under a dialog, or flat marks (no blur) that draw a rule, an outline or a gap.
  const flat=/^(?:inset )?-?\d+(?:px)? -?\d+(?:px)? 0(?: -?\d+px)? var\(--pc-[a-z0-9-]+\)$/;
  for(const v of shadows)assert(v==='var(--pc-shadow)'||v.split(',').every(part=>flat.test(part.trim())),`box-shadow "${v}" is a rule or a marker, or the one sheet shadow`);
});
await check('the colour contract: red fills only what is in progress and the leader; the one filled action is ink; a team’s colour stays in its logo; small figures are not set in the gothic',()=>{
  const rule=selector=>{const at=css.indexOf(`${selector}{`);assert(at>=0,selector);return css.slice(at+selector.length+1,css.indexOf('}',at))};
  const redFills=[...css.matchAll(/([^{}]+)\{[^{}]*background:var\(--pc-accent\)[^{}]*\}/g)].map(m=>m[1].trim().split('\n').pop());
  // Everything filled with the accent: the mark on the nameplate, LIVE stamps and clocks, a live row's label, and the leader's record, span and mark.
  assert.deepEqual(redFills.sort(),['.brand-copy b::before','.dash-status.tone-ok','.fl-mark.is-lead b','.fl-span.is-lead','.game.live .status','.home-standing-row.lead .home-record','.pm-kind-live .pm-moment','.pm-slate-pill-live,.pm-status-live','.record','.sb-matrix tr.is-live th small','.sb-status.is-live'].sort());
  assert.match(rule('.share-action.primary,.dash-tool.pa-primary'),/^background:var\(--pc-ink\);border-color:var\(--pc-ink\);color:var\(--pc-bg\)$/,'the primary action is ink');
  assert.match(rule('.eyebrow,.section-kicker,.kicker'),/^color:var\(--pc-ink-2\);/,'labels are ink, not red');assert.match(rule('.text-action'),/color:var\(--pc-ink\);/);
  assert.equal(/var\(--tc/.test(css),false,'no team colour outside a logo');assert.match(css,/\.team-logo\{[^}]*mix-blend-mode:var\(--pc-logo-blend\)\}/,'logos sit in the paper by day');
  assert.match(css,/--pc-logo-blend:multiply;/);assert.equal(css.split('--pc-logo-blend:normal;').length-1,2,'and are left alone at night');
  // The record is a reverse slug: ink on paper by day, paper on ink at night, by the same two tokens.
  assert.match(rule('.home-record'),/background:var\(--pc-ink\);color:var\(--pc-bg\);font:400 28px\/1 var\(--pc-display\)/);
  // The gothic is for headlines, team codes and big figures: every size it is set at is 18px or more.
  const gothic=[...css.matchAll(/font:400 (?:clamp\((\d+)px[^)]*\)|(\d+(?:\.\d+)?)px)\/[\d.]+ var\(--pc-display\)/g)].map(m=>Number(m[1]??m[2]));
  assert(gothic.length>25);assert(Math.min(...gothic)>=18,`the gothic is never set under 18px (smallest ${Math.min(...gothic)}px)`);
  // The italic is for commentary: three selectors, none of them a figure or an instruction.
  assert.match(css,/\n\.page-title p,\.field-pulse-caption,\.field-pulse-empty p,\.home-game-preview:empty::after\{font-family:var\(--pc-serif\);font-style:italic;font-weight:400\}/);
  assert.equal(css.split('var(--pc-serif)').length-1,3,'the serif is used by that rule and by the two sentences that say a board cannot be drawn');
  // On a phone the Share Studio is a full-width sheet like the other two: its fixed width applies only above the sheet rule's breakpoint.
  assert.match(css,/@media\(max-width:560px\)\{\n  \.dash-panel,\.share-dialog,\.pm-dialog\{width:100%;max-width:100%;margin:auto 0 0;/);
  assert.match(css,/\n@media\(min-width:561px\)\{\.share-dialog\{width:min\(460px,calc\(100vw - 24px\)\)\}\}\n/);assert.doesNotMatch(css,/\n\.share-dialog\{width:/,'no unscoped width may override the phone sheet');
  // A title that only repeats its tab is kept for assistive technology on a phone; one that holds a control keeps the control on the page.
  assert.match(css,/\n  \.page-title:not\(\.survivor-title\),\.survivor-title>div,\.games>\.head h2\{position:absolute;width:1px;height:1px;/);
  assert.doesNotMatch(css,/[\n,]\s*\.page-title\{position:absolute/,'no rule may clip a whole page title, the Survivor week selector with it');
  assert.match(page,/<section class="page-title survivor-title"><div>[\s\S]*?<\/div><select id="survivorWeekSelect"/,'the selector is a sibling of the copy that is clipped, not inside it');
  // A week that did not load shows its one line, not an empty week beside it.
  // The week selector is the way out when only the newest week is broken, so it goes only when it has nothing to choose;
  // the Survivor card does not depend on the Pick'em week, so only the Pick'em cards go.
  assert.match(css,/\nbody\[data-pool-state="failed"\] \.week-strip:not\(:has\(option\+option\)\)\{display:none\}\n/);
  assert.doesNotMatch(css,/data-pool-state="failed"\][^{]*\.week-strip[,{)]/,'the week band is never hidden outright');
  assert.match(css,/\nbody\[data-pool-state="failed"\] :is\(\.share-btn,\.dash-share-popover button\):is\(\[data-share-card="pickem"\],\[data-share-card="results"\],\[data-share-card="swings"\],\[data-share-card="dashboard"\]\)\{display:none\}\n/);
  assert.doesNotMatch(css,/data-pool-state="failed"\][^{]*data-share-card="survivor"/,'the Survivor card stays reachable');
  assert.match(css,/\nbody\[data-pool-state="failed"\] \.dash-section:is\(\[data-dash-section="overview"\],\[data-dash-section="standings"\],\[data-dash-section="games"\],\[data-dash-section="scenarios"\],\[data-dash-section="pulse"\],\[data-dash-section="insights"\]\)\{display:none\}\n/);
  assert.match(css,/\n\.home-game-preview:empty::after\{content:"Games appear here once the week is on screen\.";/);
  // The nameplate: the mark, then a thick rule over a thin one.
  assert.match(rule('.app-header'),/border-bottom:4px solid var\(--pc-rule\)/);assert.match(rule('.app-header::after'),/height:1px;background:var\(--pc-rule\)/);
  // Every row of the win ladder shares its columns, so its bars share one scale.
  assert.match(rule('.fr-rung'),/grid-template-columns:24px minmax\(60px,1fr\) 30px 92px/);
});
await check('focus is always visible, motion follows the device, the typefaces are served from this site, and controls keep a 44px target',()=>{
  assert.match(css,/:is\(a,button,summary,select,input,textarea,\[tabindex\]\):focus-visible\{outline:2px solid var\(--pc-focus\)!important;outline-offset:2px!important\}/);
  assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{\.view-panel\{animation:none\}/);assert.match(css,/@media\(prefers-reduced-motion:no-preference\)\{body\[data-pool-state="loading"\]/,'the waiting pulse runs only where motion is welcome');
  const faces=[...css.matchAll(/@font-face\{([^}]*)\}/g)].map(m=>m[1]);
  assert.equal(faces.length,3);for(const face of faces){assert.match(face,/src:url\("assets\/fonts\/[a-z0-9-]+\.woff2"\) format\("woff2"\)/);assert.match(face,/font-display:swap/)}
  assert.equal(/https?:\/\//.test(css.replace(/http:\/\/www\.w3\.org\/2000\/svg/g,'')),false,'the sheet asks no other site for anything');
  for(const rule of [/\.dash-tool,\.share-btn,\.rules-toggle,\.btn,\.share-action,\.dash-panel-btn\{[^}]*min-height:44px/,/\.week-select\{min-height:44px/,/\.text-action\{min-height:44px/,/\.pm-segment\{min-height:44px/,/\.pm-toggle\{min-height:44px/,/\.studio-choice\{[^}]*min-height:44px/,/\.pc-status-action\{[^}]*min-height:44px/,/\.menu-popover \.pc-seg button\{[^}]*min-height:44px/,/\.dash-preset\{[^}]*min-height:64px/])
    assert.match(css,rule,String(rule));
  assert.match(css,/\.pc-skip:focus\{top:8px\}/);assert.match(css,/@media print\{/);
});
await check('the page’s own words say LIVE only of a game being played: the feed is about scores, the Standings title starts plain and the status line never calls the feed live',()=>{
  // Static copy: the menu and the Games header describe the feed's cadence, which does not depend on a game being played.
  assert(page.includes('<span>Scores refresh every 20 sec</span>')&&page.includes('<div class="meta">Scores · final results · 20 sec refresh</div>'));
  assert.equal(/Live scores/.test(page.replace('<span>Pool Center · ESPN live scoreboard</span>','')),false,'no static line calls the feed live (the footer names ESPN’s own product)');
  // Before the page knows the week, the Standings section carries no claim about it; home-dashboard.js writes the week's own.
  assert(page.includes('<span class="dash-title" id="dash-standings-title">Standings</span>'));assert.equal(page.includes('Live Standings'),false);
  // The status line (app-status.js) says what it did: the scores are not arriving.
  const feed=pageStatus({season:{ready:true},pickem:{ready:true,feed:{failed:true}}});
  assert.equal(feed.text,'Scores are not reaching this page. Standings show the last verified results until they do.');assert.doesNotMatch(feed.text,/\blive\b/i);
});
await check('the page loads the design system last, preloads its typefaces, applies a saved theme before the first paint, and carries the shell’s landmarks',()=>{
  const sheet=page.indexOf('<link rel="stylesheet" href="pool-center.css?v=2">'),lastOther=Math.max(...[...page.matchAll(/<link rel="stylesheet" href="(?!pool-center)[^"]+">/g)].map(m=>m.index));
  assert(sheet>lastOther&&sheet>page.indexOf('</style>'),'pool-center.css is the last stylesheet, after the page’s own style block');
  for(const face of ['league-gothic','public-sans'])assert.equal(page.split(`<link rel="preload" href="assets/fonts/${face}.woff2" as="font" type="font/woff2" crossorigin>`).length,2,`${face} is preloaded`);
  assert.equal(page.includes('gelasio-italic.woff2'),false,'the italic is not preloaded: it is used under the fold');
  const inline=/<script>(try\{var t=localStorage\.getItem\("([^"]+)"\);if\(t==="light"\|\|t==="dark"\)document\.documentElement\.setAttribute\("data-theme",t\)\}catch\(e\)\{\})<\/script>/.exec(page);
  assert(inline,'one line applies a saved theme');assert.equal(inline[2],STORAGE_KEY,'it reads the key theme.js writes');assert(inline.index<page.indexOf('<body'),'before the body is parsed');
  assert.equal(page.split('<meta name="theme-color" content="#F3EFE6" media="(prefers-color-scheme: light)">').length,2);assert.equal(page.split('<meta name="theme-color" content="#13110E" media="(prefers-color-scheme: dark)">').length,2);
  assert.match(page,/<body data-survivor-archived="true" data-pool-state="loading">\n<a class="pc-skip" href="#main">Skip to content<\/a>/);assert.equal(page.split('id="main"').length,2);
  assert.match(page,/<div class="pc-status" id="appStatus" role="status" aria-live="polite" hidden><\/div>/);
  const choices=[...page.matchAll(/<button type="button" data-theme-choice="(\w+)" aria-pressed="(true|false)">(\w+)<\/button>/g)].map(m=>[m[1],m[2],m[3]]);
  assert.deepEqual(choices,[['system','true','System'],['light','false','Light'],['dark','false','Dark']]);assert.match(page,/<div class="pc-theme" role="group" aria-labelledby="pcThemeLabel">/);
  assert.deepEqual([...page.matchAll(/<nav class="bottom-nav" id="tabs" tabindex="-1" aria-label="Primary">([\s\S]*?)<\/nav>/g)].length,1,'one navigation');
  // On a desktop the tabs are drawn at the top but come last in the page, so a second skip link reaches them at once.
  assert.match(page,/<a class="pc-skip" href="#main">Skip to content<\/a>\n<a class="pc-skip" href="#tabs">Skip to the tabs<\/a>\n/);
  assert.deepEqual([...page.matchAll(/<button type="button" data-view-target="(\w+)"(?: aria-current="page")?><span class="nav-icon">/g)].map(m=>m[1]),['home','standings','games','picks','survivor']);
  assert.equal(/league-shield|hero-nfl-shield|teamlogos\/leagues/.test(page),false,'the page no longer requests a league mark');
  for(const module of ['theme.js?v=1','app-status.js?v=2','insights.js?v=1','swing-board.js?v=1'])assert.equal(page.split(`<script type="module" src="${module}"></script>`).length,2,module);
});

assert.equal(failures.length,0,`App shell regressions failed (${failures.length}):\n  ${failures.join('\n  ')}\n`);
console.log('App shell regressions passed: appearance choice, storage and cross-tab behaviour; the page status line and its recovery actions; both themes’ tokens, AA contrast on every surface, the 11px floor, no pills, glows or blurs, visible focus, reduced motion, self-hosted typefaces, 44px targets, and the page’s shell contract');
