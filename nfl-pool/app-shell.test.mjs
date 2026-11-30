// App shell regressions: the appearance control (theme.js), the page status line (app-status.js) and the design system's
// own contract (pool-center.css and the page that loads it): both themes define every token, text meets WCAG AA contrast on
// every surface it sits on, nothing is set under 11px, there are no pills, glows or blurs, focus is always visible, motion
// respects the device setting, and the page loads the sheet last with its typefaces preloaded and its theme applied before
// the first paint.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {STORAGE_KEY,CHOICES,THEME_COLORS,normalizeChoice,readChoice,writeChoice,resolvedTheme,applyChoice,boot as bootTheme} from './theme.js';
import {NO_WEEKS,pageStatus,boot as bootStatus} from './app-status.js';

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
await check('the appearance choice is Auto, Light or Dark; anything else stored is Auto, and Auto is stored as nothing',()=>{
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
  assert.deepEqual([feed.state,feed.tone,feed.action],['ready','warn','refresh']);assert.match(feed.text,/^Live scores are not reaching this page\. Standings show the last verified results/);
  const never=pageStatus({season,pickem:{ready:false,reason:'Scores for this week could not be loaded, so there are no standings to share yet.'}});
  assert.deepEqual([never.state,never.action],['ready','refresh']);assert.match(never.text,/nothing is graded/);
  assert.deepEqual(pageStatus({season,pickem:{ready:false,reason:'Scores for this week are still loading.'}}),{state:'ready',tone:null,text:'',action:null},'scores still arriving is ordinary');
  assert.deepEqual(pageStatus({season,pickem:null}),{state:'ready',tone:null,text:'',action:null});
});
await check('boot marks the page’s state, shows the line only when there is something to say, and its one button reloads or presses Refresh',()=>{
  const listeners={},windowListeners={},made=[];let reloads=0,refreshes=0,seasonAnswer={ready:false,reason:"no Pick'em week is on screen"},pickemAnswer=null;
  const node={hidden:true,dataset:{},children:[],append(...c){this.children.push(...c)}};
  const doc={body:{dataset:{}},getElementById:id=>id==='appStatus'?node:id==='refresh'?{click:()=>{refreshes++}}:null,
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

// ---- The design system's contract.
const lum=hex=>{const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(c=>c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4);return 0.2126*r+0.7152*g+0.0722*b};
const contrast=(a,b)=>{const [hi,lo]=[lum(a),lum(b)].sort((x,y)=>y-x);return(hi+0.05)/(lo+0.05)};
const tokens=block=>Object.fromEntries([...block.matchAll(/--(pc-[a-z0-9-]+):(#[0-9A-Fa-f]{6})\b/g)].map(m=>[m[1],m[2]]));
const light=tokens(/^:root\{([\s\S]*?)\n\}/m.exec(css)[1]);
const darkDevice=tokens(/@media\(prefers-color-scheme:dark\)\{:root:not\(\[data-theme="light"\]\)\{([\s\S]*?)\n\}\}/.exec(css)[1]);
const darkForced=tokens(/\n:root\[data-theme="dark"\]\{([\s\S]*?)\n\}/.exec(css)[1]);
await check('both themes define every colour token; the dark theme is the same whether the device or the visitor asked for it; the browser colours are the page backgrounds',()=>{
  const names=['pc-bg','pc-surface','pc-sunken','pc-ink','pc-ink-2','pc-ink-3','pc-hair','pc-rule','pc-accent','pc-accent-ink','pc-on-accent','pc-win','pc-loss','pc-warn','pc-info','pc-hold','pc-focus'];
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
  for(const v of shadows)assert(/^inset |^var\(--pc-shadow\)$|^1px 0 0 var\(--pc-hair\)$/.test(v),`box-shadow "${v}" is a rule or a marker, or the one sheet shadow`);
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
await check('the page loads the design system last, preloads its typefaces, applies a saved theme before the first paint, and carries the shell’s landmarks',()=>{
  const sheet=page.indexOf('<link rel="stylesheet" href="pool-center.css?v=1">'),lastOther=Math.max(...[...page.matchAll(/<link rel="stylesheet" href="(?!pool-center)[^"]+">/g)].map(m=>m.index));
  assert(sheet>lastOther&&sheet>page.indexOf('</style>'),'pool-center.css is the last stylesheet, after the page’s own style block');
  for(const face of ['league-gothic','public-sans'])assert.equal(page.split(`<link rel="preload" href="assets/fonts/${face}.woff2" as="font" type="font/woff2" crossorigin>`).length,2,`${face} is preloaded`);
  assert.equal(page.includes('gelasio-italic.woff2'),false,'the italic is not preloaded: it is used under the fold');
  const inline=/<script>(try\{var t=localStorage\.getItem\("([^"]+)"\);if\(t==="light"\|\|t==="dark"\)document\.documentElement\.setAttribute\("data-theme",t\)\}catch\(e\)\{\})<\/script>/.exec(page);
  assert(inline,'one line applies a saved theme');assert.equal(inline[2],STORAGE_KEY,'it reads the key theme.js writes');assert(inline.index<page.indexOf('<body'),'before the body is parsed');
  assert.equal(page.split('<meta name="theme-color" content="#F3EFE6" media="(prefers-color-scheme: light)">').length,2);assert.equal(page.split('<meta name="theme-color" content="#13110E" media="(prefers-color-scheme: dark)">').length,2);
  assert.match(page,/<body data-survivor-archived="true" data-pool-state="loading">\n<a class="pc-skip" href="#main">Skip to content<\/a>/);assert.equal(page.split('id="main"').length,2);
  assert.match(page,/<div class="pc-status" id="appStatus" role="status" aria-live="polite" hidden><\/div>/);
  const choices=[...page.matchAll(/<button type="button" data-theme-choice="(\w+)" aria-pressed="(true|false)">(\w+)<\/button>/g)].map(m=>[m[1],m[2],m[3]]);
  assert.deepEqual(choices,[['system','true','Auto'],['light','false','Light'],['dark','false','Dark']]);assert.match(page,/<div class="pc-theme" role="group" aria-labelledby="pcThemeLabel">/);
  assert.deepEqual([...page.matchAll(/<nav class="bottom-nav" aria-label="Primary">([\s\S]*?)<\/nav>/g)].length,1,'one navigation');
  assert.deepEqual([...page.matchAll(/<button type="button" data-view-target="(\w+)"(?: aria-current="page")?><span class="nav-icon">/g)].map(m=>m[1]),['home','standings','games','picks','survivor']);
  assert.equal(/league-shield|hero-nfl-shield|teamlogos\/leagues/.test(page),false,'the page no longer requests a league mark');
  for(const module of ['theme.js?v=1','app-status.js?v=1','insights.js?v=1','swing-board.js?v=1'])assert.equal(page.split(`<script type="module" src="${module}"></script>`).length,2,module);
});

assert.equal(failures.length,0,`App shell regressions failed (${failures.length}):\n  ${failures.join('\n  ')}\n`);
console.log('App shell regressions passed: appearance choice, storage and cross-tab behaviour; the page status line and its recovery actions; both themes’ tokens, AA contrast on every surface, the 11px floor, no pills, glows or blurs, visible focus, reduced motion, self-hosted typefaces, 44px targets, and the page’s shell contract');
