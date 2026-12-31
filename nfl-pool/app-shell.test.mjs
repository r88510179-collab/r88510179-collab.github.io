// App shell regressions: the appearance control (theme.js), the page status line (app-status.js) and the design system's
// own contract (pool-center.css and the page that loads it): both themes define every token, text meets WCAG AA contrast on
// every surface it sits on, nothing is set under 11px, there are no pills, glows or blurs, focus is always visible, motion
// respects the device setting, and the page loads the sheet last with its typefaces preloaded and its theme applied before
// the first paint. The colours are checked twice: as pool-center.css declares them, and as a browser resolves them from
// every stylesheet the page loads, in the page's order (the full-field board's gold and focus ring among them), so a token
// another sheet re-declares, or an accent too dark to see, fails here. The share cards' inks are held to the same values.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {STORAGE_KEY,CHOICES,THEME_COLORS,normalizeChoice,readChoice,writeChoice,resolvedTheme,applyChoice,boot as bootTheme} from './theme.js';
import {NO_WEEKS,pageStatus,boot as bootStatus,markScrollRegions} from './app-status.js';
import {LOOKS} from './share-render.js';
import {CROWD,FRAME,TOUR,STEPS,CHECK,PLATE,SHORT,plateWidth} from './field-track.js';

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
    pickemAnswer={ready:true,feed:{failed:false},entries:[{name:'D.C.',leader:true},{name:'JC',leader:true}]};update();assert.equal(doc.body.dataset.groupLevel,'true','a level group has no leader to mark');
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
// ---- The colours a visitor really gets. The two checks above read pool-center.css alone. A browser reads every stylesheet
// the page loads, in the page's order, and on the root element the more specific rule wins, then the later one. What follows
// resolves the root's custom properties that way for the four appearances a visitor can be in (a light or a dark device, on
// System or with Light or Dark chosen), so a token another sheet re-declares, or a theme block that stops applying, changes
// what is checked here exactly as it changes the page.
const styleTags=[...page.matchAll(/<link rel="stylesheet" href="([^"?]+)(?:\?[^"]*)?">|<style>([\s\S]*?)<\/style>/g)];
const sheets=styleTags.map(m=>m[1]?{name:m[1],text:readFileSync(new URL(`./${m[1]}`,import.meta.url),'utf8')}:{name:'the page’s own style block',text:m[2]});
const uncommented=text=>text.replace(/\/\*[\s\S]*?\*\//g,'');
// A sheet as its rules: each with its selectors, its declarations and the media queries it sits in.
function rulesOf(text,media=[]){
  const rules=[];let at=0;
  while(at<text.length){
    const open=text.indexOf('{',at);if(open<0)break;
    let depth=0,close=open;for(;close<text.length;close++){if(text[close]==='{')depth++;else if(text[close]==='}'&&--depth===0)break}
    const prelude=text.slice(at,open).trim(),body=text.slice(open+1,close);at=close+1;
    if(prelude.startsWith('@media'))rules.push(...rulesOf(body,[...media,prelude]));
    else if(!prelude.startsWith('@'))rules.push({selectors:prelude.split(',').map(selector=>selector.trim()),body,media});
  }
  return rules;
}
const sheetRules=sheets.map(sheet=>({name:sheet.name,rules:rulesOf(uncommented(sheet.text))}));
// A selector that can only be the root element (html, :root or both, then conditions on data-theme) with its specificity
// there, or null when it is another element's or does not hold in this appearance.
const ROOT=/^(html)?(:root)?((?:\[data-theme="(?:light|dark)"\]|:not\(\[data-theme="(?:light|dark)"\]\))*)$/;
function rootSpecificity(selector,appearance){
  const m=ROOT.exec(selector.replace(/\s+/g,''));if(!m||!(m[1]||m[2]))return null;
  let classes=m[2]?1:0;
  for(const [,negated,theme] of m[3].matchAll(/(:not\()?\[data-theme="(light|dark)"\]\)?/g)){classes++;if((appearance.chosen===theme)===Boolean(negated))return null}
  return classes*10+(m[1]?1:0);
}
// A media query on the device's colour scheme is decided by the appearance, and print is not the screen. Any other (a
// width, reduced motion, an installed app) can hold on some device, so its rules count.
const mediaHolds=(media,appearance)=>media.every(query=>/prefers-color-scheme:\s*dark/.test(query)?appearance.dark:/prefers-color-scheme:\s*light/.test(query)?!appearance.dark:!/\bprint\b/.test(query));
function resolved(appearance){
  const won=new Map();let order=0;
  for(const sheet of sheetRules)for(const rule of sheet.rules){
    order++;if(!mediaHolds(rule.media,appearance))continue;
    const specificity=Math.max(-1,...rule.selectors.map(selector=>rootSpecificity(selector,appearance)??-1));if(specificity<0)continue;
    for(const [,name,value] of rule.body.matchAll(/(?:^|;)\s*--([\w-]+)\s*:\s*([^;]+)/g)){
      const held=won.get(name);if(!held||specificity>held.specificity||(specificity===held.specificity&&order>held.order))won.set(name,{value:value.trim(),specificity,order,sheet:sheet.name});
    }
  }
  // A token that only points at another (--red:var(--pc-loss)) has the value of the one it points at.
  const value=(name,depth=0)=>{const held=won.get(name);if(!held||depth>8)return null;const pointer=/^var\(--([\w-]+)\)$/.exec(held.value);return pointer?value(pointer[1],depth+1):held.value};
  return{names:[...won.keys()],value,from:name=>won.get(name)?.sheet??null};
}
const APPEARANCES=[['a light device on System','light',{dark:false,chosen:null}],['a dark device on System','dark',{dark:true,chosen:null}],['a light device with Dark chosen','dark',{dark:false,chosen:'dark'}],['a dark device with Light chosen','light',{dark:true,chosen:'light'}]];
const SURFACES=['pc-bg','pc-surface','pc-sunken'];
await check('the design system is the one source of the page’s colour tokens: no other stylesheet the page loads declares a --pc-* property, each colour token is declared once a theme, and every appearance resolves to what pool-center.css says',()=>{
  // Every stylesheet of the page is in the cascade, in the page's order, and each one is read whole.
  assert.equal(styleTags.length,(page.match(/<link\b[^>]*\brel="stylesheet"/g)||[]).length+(page.match(/<style\b/g)||[]).length,'every stylesheet tag of the page is read');
  assert.equal(sheets.at(-1).name,'pool-center.css','the design system is the last sheet');assert(sheets.some(sheet=>sheet.name==='field-board.css'),'the full-field board’s sheet is one of them');
  for(const sheet of sheets){const text=uncommented(sheet.text);assert.equal(text.split('{').length,text.split('}').length,`${sheet.name}: every block closes`)}
  const names=Object.keys(light);
  for(const sheet of sheets){
    const declared=[...uncommented(sheet.text).matchAll(/(?:^|[{;\s])--(pc-[\w-]+)\s*:/g)].map(m=>m[1]);
    if(sheet.name!=='pool-center.css')assert.deepEqual(declared,[],`${sheet.name} declares --${[...new Set(declared)].join(', --')}: the design system’s tokens are set in pool-center.css and in no other sheet`);
    else for(const name of names)assert.equal(declared.filter(d=>d===name).length,3,`--${name} is declared in pool-center.css once for light, once for a dark device and once for Dark chosen`);
  }
  for(const [label,theme,appearance] of APPEARANCES){
    const t=resolved(appearance),own=theme==='dark'?darkDevice:light;
    for(const name of names){
      assert.equal(t.from(name),'pool-center.css',`${label}: --${name} comes from ${t.from(name)}, not from pool-center.css`);
      assert.equal(t.value(name),own[name],`${label}: --${name} resolves to ${t.value(name)}; pool-center.css sets ${own[name]} for the ${theme} theme`);
    }
  }
  // One light theme and one dark theme for every custom property of the root, the board's gold and ring among them.
  const [lightSystem,darkSystem,darkChosen,lightChosen]=APPEARANCES.map(([,,appearance])=>resolved(appearance));
  for(const [a,b,theme] of [[darkSystem,darkChosen,'dark'],[lightSystem,lightChosen,'light']]){
    assert.deepEqual([...a.names].sort(),[...b.names].sort(),`the ${theme} theme sets the same properties however it was asked for`);
    for(const name of a.names)assert.equal(a.value(name),b.value(name),`--${name} is the same in the ${theme} theme whether the device or the visitor asked for it`);
  }
});
await check('as the page resolves them, in every appearance: text meets 4.5:1 on every surface, the full-field board’s gold with it; text on the accent meets 4.5:1; an accent fill and the board’s ring meet 3:1 on every surface; the focus ring and the rules meet 3:1 on the page',()=>{
  for(const [label,,appearance] of APPEARANCES){
    const t=resolved(appearance),hex=name=>{const value=t.value(name);assert.match(String(value),/^#[0-9A-Fa-f]{6}$/,`${label}: --${name} is ${value}, not a colour`);return value};
    const ratio=(a,b)=>contrast(hex(a),hex(b)),said=(a,b)=>`${label}: --${a} ${hex(a)} against --${b} ${hex(b)} is ${ratio(a,b).toFixed(2)}:1`;
    for(const ink of ['pc-ink','pc-ink-2','pc-ink-3','pc-accent-ink','pc-win','pc-loss','pc-warn','pc-info','pc-hold','ff-gold'])for(const surface of SURFACES)assert(ratio(ink,surface)>=4.5,`${said(ink,surface)}; text needs 4.5:1`);
    assert(ratio('pc-on-accent','pc-accent')>=4.5,`${said('pc-on-accent','pc-accent')}; text on the accent needs 4.5:1`);assert(ratio('pc-bg','pc-ink')>=7,`${said('pc-bg','pc-ink')}; text on an ink plate needs 7:1`);
    // A fill, a rule or a ring is seen against what it sits on. The accent's plates, stamps and rules sit on the page and on
    // an open card's surface, and the board's ring on the board's surface; all three surfaces are held, so none is missed.
    for(const mark of ['pc-accent','ff-focus'])for(const surface of SURFACES)assert(ratio(mark,surface)>=3,`${said(mark,surface)}; a fill, a rule or a ring needs 3:1`);
    for(const mark of ['pc-focus','pc-rule'])assert(ratio(mark,'pc-bg')>=3,`${said(mark,'pc-bg')}; it needs 3:1`);
    // The race's dots (field-track.js CROWD) are a picture of the field: each ink, as solid as it is painted, stands out from
    // every surface by 3:1, the lighter field dots included. A dot's ink is laid over the surface it is seen on.
    const mix=(top,under,alpha)=>'#'+[1,3,5].map(i=>Math.round(parseInt(top.slice(i,i+2),16)*alpha+parseInt(under.slice(i,i+2),16)*(1-alpha)).toString(16).padStart(2,'0')).join('');
    assert.deepEqual(CROWD.map(([kind])=>kind),['field','mine','star','lead']);
    for(const [kind,token,,alpha] of CROWD)for(const surface of SURFACES){
      const seen=mix(hex(token.slice(2)),hex(surface),alpha);
      assert(alpha>0&&alpha<=1&&contrast(seen,hex(surface))>=3,`${label}: a ${kind} dot (${token} at ${alpha}) on --${surface} is ${seen}, ${contrast(seen,hex(surface)).toFixed(2)}:1; a graphic needs 3:1`);
    }
  }
});
await check('the accent is neutral and red is kept for what went wrong: the accent, its ink and the info ink are slate in both themes, and the status dot is the loss red on a hold or a failed feed, the caution gold or the win green',()=>{
  // Neutral: no channel of the colour stands more than a fifth of the range from another. The loss red and the gold stand more than twice that.
  const channels=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)),spread=hex=>(Math.max(...channels(hex))-Math.min(...channels(hex)))/255;
  // The page's script paints the dot beside the status with the old tokens (weekly-app.js setSync).
  const app=readFileSync(new URL('./weekly-app.js',import.meta.url),'utf8');
  assert(app.includes("$('dot').style.background=hold?'var(--red)':incomplete||delayed||review||stale||published?'var(--gold)':'var(--green)'"),'the dot is red on a hold, gold for a caution and green otherwise');
  for(const [label,,appearance] of APPEARANCES){
    const t=resolved(appearance);
    for(const name of ['pc-accent','pc-accent-ink','pc-info'])assert(spread(t.value(name))<=0.2,`${label}: --${name} ${t.value(name)} is a colour, not a neutral`);
    {const [r,g,b]=channels(t.value('pc-loss'));assert(r>g&&r>b&&spread(t.value('pc-loss'))>=0.4,`${label}: the loss colour ${t.value('pc-loss')} is still a red`)}
    for(const [old,token] of [['red','pc-loss'],['gold','pc-warn'],['green','pc-win']]){
      assert.equal(t.value(old),t.value(token),`${label}: the dot’s --${old} is ${t.value(old)}, and --${token} is ${t.value(token)}`);
      assert(contrast(t.value(old),t.value('pc-bg'))>=3,`${label}: the dot in --${old} stands out from the page`);
    }
    assert.notEqual(t.value('red'),t.value('pc-accent'),`${label}: a failed feed is not drawn in the accent`);
  }
});
await check('a shared card is drawn in the page’s own colours: every ink of the Paper look is the light theme’s token as the page resolves it, and every ink of Night the dark theme’s',()=>{
  const TOKEN_OF={bg:'pc-bg',ink:'pc-ink',ink2:'pc-ink-2',ink3:'pc-ink-3',hair:'pc-hair',sunken:'pc-sunken',track:'pc-track',accent:'pc-accent',accentInk:'pc-accent-ink',onAccent:'pc-on-accent',win:'pc-win',loss:'pc-loss',warn:'pc-warn'};
  assert.deepEqual(Object.keys(LOOKS),['paper','night']);
  for(const [look,theme] of [['paper','light'],['night','dark']]){
    const inks=Object.entries(LOOKS[look]).filter(([,value])=>/^#/.test(value));
    assert.deepEqual(inks.map(([key])=>key).sort(),Object.keys(TOKEN_OF).sort(),`${look}: every ink of the look is one of the page’s tokens`);
    for(const [label,of,appearance] of APPEARANCES)if(of===theme){
      const t=resolved(appearance);
      for(const [key,value] of inks)assert.equal(value.toUpperCase(),String(t.value(TOKEN_OF[key])).toUpperCase(),`the ${LOOKS[look].label} look’s ${key} is ${value}; on ${label} the page’s --${TOKEN_OF[key]} is ${t.value(TOKEN_OF[key])}`);
    }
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
await check('the colour contract: the accent fills only the nameplate mark, what is in progress and the leader; the one filled action is ink; a team’s colour stays in its logo; small figures are not set in the gothic',()=>{
  const rule=selector=>{const at=css.indexOf(`${selector}{`);assert(at>=0,selector);return css.slice(at+selector.length+1,css.indexOf('}',at))};
  const accentFills=[...css.matchAll(/([^{}]+)\{[^{}]*background:var\(--pc-accent\)[^{}]*\}/g)].map(m=>m[1].trim().split('\n').pop());
  // Everything filled with the accent: the mark on the nameplate, LIVE stamps and clocks, a live row's label, and the leader's record.
  assert.deepEqual(accentFills.sort(),['.brand-copy b::before','.dash-status.tone-ok','.game.live .status','.home-standing-row.lead .home-record','.pm-kind-live .pm-moment','.pm-slate-pill-live,.pm-status-live','.record','.sb-matrix tr.is-live th small','.sb-status.is-live'].sort());
  assert.match(rule('.share-action.primary,.dash-tool.pa-primary'),/^background:var\(--pc-ink\);border-color:var\(--pc-ink\);color:var\(--pc-bg\)$/,'the primary action is ink');
  assert.match(rule('.eyebrow,.section-kicker,.kicker'),/^color:var\(--pc-ink-2\);/,'labels are ink, not the accent');assert.match(rule('.text-action'),/color:var\(--pc-ink\);/);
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
  // The old field line is gone from the page and from the sheet: the race (field-board.css) stands where it stood on Home.
  assert.equal(/\.fl-|\.field-line/.test(css),false,'no rule is left for a line nothing draws');assert.equal(/data-field-line|class="field-line"/.test(page),false)
  assert.match(css,/\n\.race-home\{min-width:0;padding:2px 0 12px\}\n/);assert.match(css,/\n  \.race-home\{grid-area:line;padding-top:14px\}\n/,'on a wide screen it keeps the line\'s place beside the leader')
  // The menu opens on Appearance when the Install button over it is hidden: no rule is drawn over the first thing in it.
  assert.match(page,/<div class="menu-popover">\s*<button type="button" data-install-app hidden>Install Pool Center<\/button>\s*<div class="pc-theme" /);
  assert.match(rule('.menu-popover .pc-theme'),/border-top:1px solid var\(--pc-hair\);margin-top:4px$/);assert.equal(rule('.menu-popover>[hidden]:first-child+.pc-theme'),'margin-top:0;border-top:0');
  assert(css.indexOf('.menu-popover>[hidden]:first-child+.pc-theme{')>css.indexOf('.menu-popover .pc-theme{'));
  // Every row of the win ladder shares its columns, so its bars share one scale.
  assert.match(rule('.fr-rung'),/grid-template-columns:24px minmax\(60px,1fr\) 30px 92px/);
});
await check('the page keeps still while the week loads and when the first leader arrives: one line for the lead, a strip of one height, the race and the small race on Home each as tall as they will be, and no room for the loading line',()=>{
  const board=readFileSync(new URL('./field-board.css',import.meta.url),'utf8'),has=text=>assert.ok(board.includes(`\n${text}\n`),text);
  const rule=selector=>{const at=board.indexOf(`\n${selector}{`);assert(at>=0,selector);return board.slice(at+selector.length+2,board.indexOf('}',at))},px=(selector,property)=>{const m=new RegExp(`(?:^|;)${property}:(\\d+)px`).exec(rule(selector));assert(m,`${selector} sets ${property} in px`);return Number(m[1])};
  assert.match(css,/\nbody\[data-pool-state="loading"\] \.leader-name,body\[data-pool-state="failed"\] \.leader-name\{width:min\(60%,280px\);height:\.9em;overflow:hidden;white-space:nowrap\}\n/,'however many names are in it, the bar is one line');
  assert.match(css,/\nbody\[data-pool-state="loading"\] \.pc-status\{position:absolute;width:1px;height:1px;[^}]*clip-path:inset\(50%\)[^}]*\}\n/,'still announced, but it takes no room');
  // Everything hidden is out of the page by one rule marked important, so the ones that keep room while loading are marked too.
  // They name the loading state, so in every other state that one rule holds again.
  assert.match(readFileSync(new URL('./style.css',import.meta.url),'utf8'),/\n\[hidden\]\{display:none!important\}\n/);
  // The strip is one line in every state: its one button is always there, 44px high, inside 6px of padding and over a 1px rule.
  // That is the room kept while the week loads, so the first score, and the first leader, move nothing under it.
  assert.match(rule('#overallLead'),/^position:sticky;top:0;[^}]*padding-block:6px$/);assert.match(rule('#overallLead button'),/(?:^|;)min-height:44px;/);assert.match(rule('#overallLead'),/border-bottom:1px solid currentColor/);
  has('body[data-pool-state="loading"]:not([data-view="survivor"]) #overallLead[hidden]{display:block!important;min-height:57px;visibility:hidden}');assert.equal(6+44+6+1,57);
  assert.doesNotMatch(board,/#overallLead[^{}\n]*button\[hidden\]/,'no rule depends on the leader being absent: the line is always drawn');assert.doesNotMatch(board,/#overallLead[^{}\n]*\{[^}]*margin-bottom/,'and no gap is left under the strip');
  assert.match(readFileSync(new URL('./field-board.js',import.meta.url),'utf8'),/\n  strip\.append\(lead,summary\)\n/);assert.doesNotMatch(readFileSync(new URL('./field-board.js',import.meta.url),'utf8'),/lead\.hidden/,'the board never hides the line');
  // The race has every height before it has anything to show: a lane is a 44px button, the dots a box of 78px over a 1px rule
  // and 21px of labels, and the words under it keep two lines. While the week loads the four lanes it will hold are drawn empty.
  assert.match(rule('.rt-lane'),/box-sizing:border-box;width:100%;height:44px;/);assert.match(rule('.rt-crowd'),/^box-sizing:border-box;height:101px;/);assert.match(rule('.rt-crowd canvas'),/^display:block;width:100%;height:78px;border-bottom:1px solid /);
  assert.equal(px('.rt-crowd','height'),1+px('.rt-crowd canvas','height')+1+21,'the dots, their rule and the labels fill the box');assert.match(rule('.rt-col'),/min-width:44px;/);assert.match(rule('.rt-col'),/font:700 12px\/21px /);
  assert.match(rule('.rt-first'),/height:26px;/);assert.match(rule('.rt-axis'),/^height:18px;/);assert.match(rule('.rt-say'),/^min-height:42px;/);assert.equal(px('.rt-finish','top'),px('.rt-first','height'));assert.equal(px('.rt-finish','bottom'),px('.rt-axis','height'));
  const waiting='body[data-pool-state="loading"] #overallField[hidden]',sunken='var(--pc-sunken,transparent)';
  has(`${waiting}{display:block!important;min-height:100vh}`);
  has(`${waiting}~*,${waiting} .rt-games~*{visibility:hidden}`);
  has(`${waiting} .rt-lanes{height:176px;background:repeating-linear-gradient(var(--pc-hair,GrayText) 0 1px,transparent 1px 44px)}`);assert.equal(4*px('.rt-lane','height'),176);
  // Under the race the games have a screen to themselves while they load, so what follows is below the screen before and after.
  has(`${waiting} .rt-games{display:block!important;height:100vh;border-top-color:var(--pc-hair,GrayText);background:repeating-linear-gradient(transparent 0 14px,${sunken} 14px 27px,transparent 27px 61px) 0 0/62% 100% no-repeat}`);
  has(`${waiting} .rt-games>*{visibility:hidden}`);
  has(`@media(prefers-reduced-motion:no-preference){${waiting} .rt-games{animation:pc-wait 1.4s ease-in-out infinite alternate}}`);
  assert.match(page,/<section id="overallField" hidden><a class="sb-jump" href="#stand-title">/);assert.match(css,/\n\.sb-jump\{display:flex;align-items:center;min-height:44px;/);
  // The small race on Home: its box is as tall while loading as the picture that fills it (its head, four lanes, the dots, the
  // axis, three lines of words and the box's own padding).
  const mini=selector=>px(`.rt-mini ${selector}`,/say/.test(selector)?'min-height':'height'),top=Number(/(?:^|;)margin-top:(\d+)px/.exec(rule('.rt-mini .rt-say'))[1]);
  assert.match(rule('.rt-mini .rt-first,.rt-mini .rt-note,.rt-mini .rt-cols'),/^display:none$/);assert.equal(rule('.rt-mini .rt-plot'),'margin-top:0');assert.match(rule('.rt-mini .rt-head'),/^min-height:44px$/);
  const room=44+4*mini('.rt-lane')+mini('.rt-crowd')+px('.rt-axis','height')+top+mini('.rt-say')+2+12;
  assert.equal(room,289);assert.match(css,new RegExp(`\\nbody\\[data-pool-state="loading"\\] \\.race-home\\[hidden\\]\\{display:block!important;height:${room}px;box-sizing:border-box;visibility:hidden\\}\\n`));
  assert.equal(mini('.rt-crowd'),1+px('.rt-mini .rt-crowd canvas','height')+1);
  // Once the list is there a lead change moves nearly every row. No row is a scroll anchor, so the browser does not follow one
  // down the page; the pane and its list still are, so room that opens above the rows is still made up for.
  has('#overallField .ff-row{overflow-anchor:none}');assert.equal([...`${css}\n${board}`.matchAll(/overflow-anchor/g)].length,1,'the rows alone are left out');
  assert.match(board,/\n#overallField \.ff-tools\{display:grid;grid-template-columns:minmax\(0,1\.3fr\) minmax\(max-content,1fr\);gap:8px\}\n/,'the filter is never narrower than its longest choice');assert.match(rule('#overallField .ff-row'),/min-height:44px;/);
  // Every rule of the placeholder names the loading state and the hidden pane, so the ready and the failed page are untouched.
  assert.equal(board.split('\n').filter(line=>/visibility:hidden|100vh|176px/.test(line)&&!line.startsWith('/*')&&!line.startsWith(' ')).every(line=>line.includes('body[data-pool-state="loading"]')),true);
  assert.equal([...`${css}\n${board}`.matchAll(/^[^\n{]*\[hidden\][^\n{]*\{display:block/gm)].length,4,'only the strip, the pane, its games and the small race are ever shown while hidden');
  assert.match(page,/<aside id="overallLead" aria-label="Overall standings" hidden><\/aside>/);assert.match(page,/<div class="race-home" id="homeRace" hidden><\/div>/);
  // Motion: a plate glides only where motion is welcome, the dots under the same condition in the script, and neither on a hidden page.
  // The tour's camera (below) is the one other thing that is let glide, under the same condition.
  const glides=board.split('\n').filter(line=>/transition:/.test(line));assert.equal(glides.length,2);for(const line of glides)assert.match(line,/^@media\(prefers-reduced-motion:no-preference\)\{[^{}]+\{[^{}]+\}\}$/,line)
  has('@media(prefers-reduced-motion:no-preference){.rt[data-glide="on"] .rt-spot{transition:left .6s cubic-bezier(.2,.7,.2,1)}}');has('@media(prefers-reduced-motion:no-preference){.rt[data-tour] .rt-view{transition:transform var(--rt-t,.4s) cubic-bezier(.45,0,.2,1)}}');
  const track=readFileSync(new URL('./field-track.js',import.meta.url),'utf8');assert.match(track,/const still=\(\)=>!!view\.matchMedia\?\.\('\(prefers-reduced-motion: reduce\)'\)\.matches\|\|doc\.hidden===true\n/);
  // The race moves (field-track.js says when, by a mark on the picture; the sheet says how). Nothing in the sheet moves on its
  // own account: every animation is inside the wish for motion, and the one for slow screens only takes motion away.
  const moving=board.split('\n').filter(line=>/animation(?:-name)?:/.test(line));assert.equal(moving.length,18,'thirteen for the track and a score being told, five for the tour');
  for(const line of moving)assert.match(line,/^@media\(prefers-reduced-motion:no-preference\)\{[^{}]+\{[^{}]+\}\}$|^@media\(update:slow\)\{[^{}]+\{animation:none\}\}$/,line);
  assert.match(track,/\n  const quiet=\(\)=>still\(\)\|\|motion\.paused\|\|!seen\n/,'and the script starts nothing while motion is paused or the picture is out of sight');
  // Each of them moves by transform and opacity alone, which a phone draws without laying the page out or painting it again.
  const frames=[...board.matchAll(/^@keyframes (rt-[a-z-]+)\{(.+)\}$/gm)];assert.deepEqual(frames.map(m=>m[1]),['rt-flow','rt-roll-a','rt-roll-b','rt-fill-a','rt-fill-b','rt-in','rt-set','rt-stroke','rt-under','rt-lock','rt-out']);
  for(const [,name,body] of frames)assert.deepEqual([...new Set([...body.matchAll(/([a-z-]+):/g)].map(m=>m[1]))].filter(property=>property!=='transform'&&property!=='opacity'),[],name);
  for(const used of [...board.matchAll(/animation(?:-name)?:(rt-[a-z-]+)/g)].map(m=>m[1]))assert(frames.some(m=>m[1]===used),`${used} is defined`);
  // Between checks: the lanes are marked only while the track runs or is paused, a lane with no picks never, and the marks run
  // at one speed under plates that keep their places. It is the one thing in the race that runs without end, so it has a
  // control (below), and on Home it runs for four seconds a check and stops, which needs none.
  has('.rt:is([data-flow="on"],[data-flow="held"]) .rt-lane:not(.is-none)::before{content:"";position:absolute;top:-1px;left:0;width:calc(100% + 28px);height:2px;background:repeating-linear-gradient(to right,var(--pc-ink-3,GrayText) 0 12px,transparent 12px 28px);pointer-events:none}');
  has('@media(prefers-reduced-motion:no-preference){.rt[data-flow="on"] .rt-lane::before{animation:rt-flow 2s linear infinite;will-change:transform}}');has('@keyframes rt-flow{to{transform:translateX(-28px)}}');
  has('@media(prefers-reduced-motion:no-preference){.rt-mini[data-flow="on"] .rt-lane::before{animation:rt-roll-a 4s cubic-bezier(.45,0,.2,1) 1}}');has('@media(prefers-reduced-motion:no-preference){.rt-mini[data-flow="on"][data-beat="1"] .rt-lane::before{animation-name:rt-roll-b}}');
  assert.equal([...board.matchAll(/\binfinite\b/g)].length,2,'the waiting pulse and the running track: nothing else is endless');assert(board.indexOf('.rt-mini[data-flow="on"] .rt-lane::before{')>board.indexOf('.rt[data-flow="on"] .rt-lane::before{'),'Home\'s rule comes after the one it replaces');
  has('@media(update:slow){.rt[data-flow] .rt-lane::before,.rt[data-flow] .rt-meter{animation:none}}');
  // The line that fills until the next check lasts exactly as long as the page waits between two (weekly-app.js), and a play is
  // a change inside the time the page calls scores current (weekly-field.js): field-track.js holds both numbers.
  has('@media(prefers-reduced-motion:no-preference){.rt[data-flow="on"] .rt-meter{animation:rt-fill-a 10s linear calc(var(--rt-age,0ms)*-1) 1 both}}');has('@media(prefers-reduced-motion:no-preference){.rt[data-flow="on"][data-beat="1"] .rt-meter{animation-name:rt-fill-b}}');
  assert.match(track,/\nexport const CHECK=10000,NEAR=3\*CHECK\n/);assert.match(readFileSync(new URL('./weekly-app.js',import.meta.url),'utf8'),/\nsetInterval\(autoRefresh,10000\);/);assert.match(readFileSync(new URL('./weekly-field.js',import.meta.url),'utf8'),/\nconst FRESH=30000\n/);
  assert.match(rule('.rt-meter'),/^position:absolute;left:0;right:0;bottom:-1px;height:2px;[^}]*transform:scaleX\(0\);transform-origin:0 50%;pointer-events:none$/,'out of the flow and empty until it runs');
  // A play: each part is one mark (data-step) and happens once. The plates take longer over it and are still the one transition.
  for(const [step,rest] of [['game',' .rt-play{animation:rt-in .4s cubic-bezier(.2,.7,.2,1) both}'],['game',' .rt-line>em{animation:rt-in .4s cubic-bezier(.2,.7,.2,1) .35s both}'],['move',' .rt-spot{transition-duration:1.2s}'],
    ['pass',' .rt-first>span{animation:rt-in .5s cubic-bezier(.2,.7,.2,1) both}'],['pass',' :is(.rt-first>b,.is-first .rt-tag>b){animation:rt-set .6s cubic-bezier(.2,.7,.2,1) both}'],
    ['say',' .rt-say::before{content:"";position:absolute;left:-8px;top:.2em;width:3px;height:1em;background:var(--pc-ink,CanvasText);transform-origin:50% 0;animation:rt-stroke .6s ease-out both}']])has(`@media(prefers-reduced-motion:no-preference){.rt[data-step="${step}"]${rest}}`);
  assert.match(track,/\nexport const STEPS=\{game:1000,move:1300,pass:800,say:600\}\nconst GLIDE=600,MOVE=1200,/,'the plates and the dots travel for the same 1.2s, inside the part that is theirs');
  // The strip stays one line: when first place passes it is underlined in gold once, by a line that takes no room.
  has('@media(prefers-reduced-motion:no-preference){#overallLead[data-pass="on"]::after{content:"";position:absolute;left:0;right:0;bottom:0;height:2px;background:var(--ff-gold);transform-origin:0 50%;pointer-events:none;animation:rt-under 1.4s ease-out both}}');
  // Gold is first place and nothing else. No rule of the motion takes it but that underline, and the tour takes it twice, for
  // first place both times: the large fact of a stop that is first place, and the end of the line that is the finish.
  assert.equal([...board.matchAll(/--ff-gold/g)].length,13);has('.rt-stop.is-first>strong{color:var(--ff-gold)}');has('.rt-where::after{content:"";position:absolute;right:0;top:-2px;width:3px;height:8px;background:var(--ff-gold)}');
  // Nothing of it moves the page. The score line is one height whatever it holds and in every state of the week; what a
  // sequence adds is out of the flow (the held name of first place, the mark under a place, the stroke, the underline).
  assert.match(rule('.rt-news'),/^position:relative;display:flex;align-items:center;gap:8px;height:44px;/);assert.match(rule('.rt-told'),/^flex:1 1 0;min-width:0;margin:0;/);assert.match(rule('.rt-line'),/;font:400 22px\/22px /);assert.equal(2*22,px('.rt-news','height'),'two games are two lines, and fill it');
  has('.rt-check,.rt-play,.rt-play>span{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}');
  has('.rt-first.is-held>span:not(.rt-was){position:absolute;width:1px;height:1px;clip-path:inset(50%)}');has('#overallLead button.is-held>span:first-child{position:absolute;width:1px;height:1px;clip-path:inset(50%)}');has('#overallLead button.first>:is(span:first-child,.ff-was),#overallField button.first{color:var(--ff-gold);font-weight:800}');assert.match(rule('.rt-tag em'),/^position:absolute;top:100%;left:0;/);has('.is-flip .rt-tag em{left:auto;right:0}');
  assert(px('.rt-lane','height')/2>=13*1.4/2+12,'a mark fits under a place inside its lane');assert.match(rule('.rt-say'),/;position:relative$/);
  has('@media(max-width:400px){.rt-say{min-height:63px}}');assert.equal(63,Math.round(3*15*1.4),'three lines of the sentence on a narrow phone, where a score would otherwise change its height');
  // The control that pauses it is a 44px target with its word; paused, its sign is the one for play.
  assert.match(rule('.rt-pause'),/^flex:none;display:flex;[^}]*min-width:44px;min-height:44px;/);has('.rt[data-flow="held"] .rt-pause::before{width:0;height:0;border:solid transparent;border-width:6px 0 6px 10px;border-left-color:currentColor}');
  // The board's sheet keeps the system's floor and manners: nothing under 11px, no pill, glow or blur, and a target is 44px.
  const sizes=[...board.matchAll(/font-size:([\d.]+)px|font:[^;{}]*?\s([\d.]+)px[\/ ]/g)].map(m=>Number(m[1]??m[2]));assert(sizes.length>20);assert.equal(Math.min(...sizes),11);
  assert.equal(/999px|border-radius:\s*(?:[4-9]|[1-9]\d)px|border-radius:50%|blur\(|text-shadow|radial-gradient/.test(board),false);
  for(const selector of ['.rt-open,.rt-more','#overallLead button','#overallField .ff-row'])assert.match(rule(selector),/min-height:44px/,selector);assert.equal(px('.rt-lane','height'),44);
  // The track cuts what leaves a lane (a long place never widens the page), so the focus ring of a lane and of a pile is drawn inside it.
  has('.rt-lanes{overflow:hidden}');has('#overallField :is(.rt-lane,.rt-col):focus-visible{outline-offset:-2px!important}');assert.equal([...board.matchAll(/overflow:hidden/g)].length,5,'the lanes, a long name on a plate, the axis line, a line of the score line and a long name in a line of a game card: nothing else is cut');
  // A plate: the sheet and the script hold the same size, padding and most width, for the full race and for Home. The most is
  // eight of the widest letter of the face (W: .512 of the size, and .04 between letters) with the padding and 2px to spare,
  // so a name of up to eight letters is never cut ("Thaddeus" lacked 2px of 76 and 4px of 64).
  for(const [selector,p] of [['.rt-tag>b',PLATE[0]],['.rt-mini .rt-tag>b',PLATE[1]]]){
    const m=/(?:^|;)max-width:(\d+)px;[^}]*padding:\d+px (\d+)px \d+px;(?:[^}]*font:400 (\d+)px\/1 |font-size:(\d+)px)/.exec(rule(selector));assert(m,selector);
    assert.deepEqual({size:Number(m[3]??m[4]),pad:2*Number(m[2]),most:Number(m[1])},p,selector);assert(Math.ceil(p.pad+8*(512+40)*p.size/1000)+2<=p.most&&p.most<Math.ceil(p.pad+9*(512+40)*p.size/1000),selector+': eight of the widest letter, and not nine');
  }
  assert.match(rule('.rt-tag>b'),/letter-spacing:\.04em;text-transform:uppercase$/);assert.deepEqual([plateWidth('Thaddeus'),plateWidth('Thaddeus',true),plateWidth('WWWWWWWW'),plateWidth('WWWWWWWW',true)],[80,70,105,92]);
  // Where a plate stands and how wide it may be are both said in the size of its letters, which the box it hangs from has as well.
  assert.match(rule('.rt-spot'),/;font-size:20px$/);assert.equal(rule('.rt-mini .rt-spot'),'font-size:18px');
  assert.doesNotMatch(track,/\bEDGE\b/,'no plate is held on the track by a width that is not its own');assert.match(track,/\n      r\.spot\.style\.left='clamp\('\+half\+','\+share\(x\)\+',calc\(100% - '\+half\+'\)\)'\n/);
  // The head is one line at every width: the title is never broken or narrowed, the state is one or two words, and on the
  // narrowest phones the parts stand closer. What may take a second line inside the same height is the count of entries or,
  // on Home, the words of the control: two lines of either are lower than the head (32px, and 44px on Home).
  has('.rt-head :is(h2,h3){flex:none;white-space:nowrap}');has('.rt-size{line-height:1.25;text-align:right}');has('.rt-mini .rt-open{line-height:1.25}');has('@media(max-width:374px){.rt-head{gap:6px}.rt-mini .rt-open{padding:0 10px}}');
  assert(2*12*1.25<=px('.rt-head','min-height')&&2*12*1.25<=px('.rt-mini .rt-head','min-height'));assert.match(rule('.ff-state,.rt-state'),/^flex:none;[^}]*white-space:nowrap$/);
  // When the scores were last checked is never cut: it may take two lines, which are lower than the score line.
  has('.rt-check{white-space:normal}');assert(board.indexOf('\n.rt-check{white-space:normal}\n')>board.indexOf('\n.rt-check,.rt-play,.rt-play>span{'),'after the rule it changes');assert(2*12.5*1.3<=px('.rt-news','height'));assert.match(rule('.rt-told'),/;font-size:12\.5px;line-height:1\.3$/);
  // A game card is as tall at every score of its game: a line of it is one line whatever it says, the two sides never
  // narrower than their words, and only a name too long for the room between them is cut. A row's record is never broken.
  assert.match(rule('.rt-if p'),/^position:relative;display:grid;grid-template-columns:minmax\(max-content,1fr\) minmax\(0,auto\) minmax\(max-content,1fr\);gap:8px;/);has('.rt-if p>:is(span,b):not(.pc-sr){white-space:nowrap}');has('.rt-if p>b{min-width:0;overflow:hidden;text-overflow:ellipsis}');
  has('#overallField .ff-row>span{white-space:nowrap}');
});
await check('the tour moves the scene by a transform inside the picture’s own box and sets its words over the foot of that box: no height changes, a stop is sharp, nothing of it is seen where motion is not welcome, and the sheet keeps the sizes the script counts on',()=>{
  const board=readFileSync(new URL('./field-board.css',import.meta.url),'utf8'),track=readFileSync(new URL('./field-track.js',import.meta.url),'utf8'),has=text=>assert.ok(board.includes(`\n${text}\n`),text);
  const rule=selector=>{const at=board.indexOf(`\n${selector}{`);assert(at>=0,selector);return board.slice(at+selector.length+2,board.indexOf('}',at))},px=(selector,property)=>{const m=new RegExp(`(?:^|;)${property}:(\\d+)px`).exec(rule(selector));assert(m,`${selector} sets ${property} in px`);return Number(m[1])};
  // The scene is everything drawn. It is cut to the picture's box by a box that is no scroll container, so the focus going to
  // a lane can never scroll it out of place; where a browser cannot do that the script makes no tour at all.
  has('.rt[data-tour] .rt-plot{overflow:clip}');assert.equal(rule('.rt-view'),'position:relative;transform-origin:0 0');assert.equal(rule('.rt-plot'),'position:relative;margin-top:2px');
  assert.match(track,/\n  const tours=view\.CSS\?\.supports\?\.\('overflow','clip'\)===true&&typeof clock\.animate==='function'\n/);assert.match(track,/\n  if\(tours\)\{root\.className\+=' rt-tours';root\.setAttribute\('data-tour','off'\)\}\n/);
  // The camera: the scene's own transform, at the place and size the script wrote, reached by the one transition above in
  // the time of that part of the stop. Nothing else of it moves, and nothing is laid out for it.
  has('@media(prefers-reduced-motion:no-preference){.rt:is([data-tour="go"],[data-tour="hold"]) .rt-view{transform:translate(var(--rt-x,0px),var(--rt-y,0px)) scale(var(--rt-s,1))}}');
  // Sharp at a stop: once it has arrived the scene is simply drawn at its size. No animation is left on it and nothing tells
  // the browser to keep it as a bitmap, so its letters are drawn again as letters; the dots, which are a bitmap, the script
  // paints at that size before the camera leaves.
  assert.equal([...board.matchAll(/will-change/g)].length,1,'the running lane marks alone');assert.doesNotMatch(board,/\.rt-view\{[^}]*(?:animation|will-change|translate3d|translateZ|perspective)/);
  assert.match(track,/\n      if\(trip\.shot\.crowd&&trip\.shot\.s>zoom\)\{zoom=trip\.shot\.s;paint\(1\)\}\n/);assert.match(track,/ratio=zoom>1\?Math\.max\(fine,Math\.min\(fine\*zoom,8,Math\.sqrt\(2e6\/\(layout\.width\*layout\.height\)\)\)\):fine\n/);
  // While the camera is away the scene takes no press, so nothing is pressed that is not where it was seen.
  has('.rt:is([data-tour="go"],[data-tour="hold"],[data-tour="back"],[data-tour="home"]) .rt-view{pointer-events:none}');
  // Everything of the tour that is seen is inside the wish for motion: each rule that names a part of a stop, or the marks
  // on the plates at a game, but the one that only takes the presses away.
  const parts=board.split('\n').filter(line=>/data-tour="(?:pick|go|hold|back)"|data-tags/.test(line)&&!line.startsWith('/*')&&!line.startsWith(' '));assert.equal(parts.length,10);
  for(const line of parts)assert(line.startsWith('@media(prefers-reduced-motion:no-preference){')||line.endsWith(' .rt-view{pointer-events:none}'),line);
  // The words of a stop are out of the flow, over the foot of the picture, as tall as the script says. Until a stop they are
  // not seen and take no press. They take no room of their own, at any moment, in any state of the week.
  assert.equal(rule('.rt-stop'),'position:absolute;left:0;right:0;bottom:0;display:flex;flex-direction:column;justify-content:center;box-sizing:border-box;height:var(--rt-cap,160px);padding:14px 0 4px;border-top:2px solid var(--pc-ink,CanvasText);background:var(--pc-surface,Canvas);opacity:0;pointer-events:none');
  for(const selector of ['.rt-pick','.rt-clock','.rt-where','.rt-where>span','.rt-stop::after'])assert.match(rule(selector),/^(?:content:"";)?position:absolute;/,selector);
  has('@media(prefers-reduced-motion:no-preference){.rt:is([data-tour="go"],[data-tour="hold"]) .rt-stop{opacity:1;pointer-events:auto;animation:rt-in .45s cubic-bezier(.2,.7,.2,1) .4s both}}');has('@media(prefers-reduced-motion:no-preference){.rt[data-tour="back"] .rt-stop{animation:rt-out .3s ease-in both}}');
  has('@media(prefers-reduced-motion:no-preference){.rt[data-tour="pick"] .rt-pick{animation:rt-lock .5s cubic-bezier(.2,.7,.2,1) .15s both}}');has('@media(prefers-reduced-motion:no-preference){.rt[data-tour="go"] .rt-pick{animation:rt-out .4s ease-in both}}');
  // The line at their foot fills for as long as the stop is held: the script's own time for that part.
  has('@media(prefers-reduced-motion:no-preference){.rt[data-tour="hold"] .rt-stop::after{animation:rt-fill-a var(--rt-t,2.4s) linear both}}');assert.equal(TOUR.hold,2400);
  assert.match(track,/\n    root\.style\.setProperty\?\.\('--rt-t',\(ms\|\|TOUR\.home\)\+'ms'\);root\.setAttribute\('data-tour',phase\)\n/);
  // A stop is five seconds, so two pass between two score checks; and the camera is home well before a plate sets out.
  assert.deepEqual(TOUR,{pick:900,go:1000,hold:2400,back:700,home:400,rest:15000});assert.equal(2*(TOUR.pick+TOUR.go+TOUR.hold+TOUR.back),CHECK);assert(TOUR.home<=STEPS.game/2);
  // The sizes the camera counts on are the sheet's own: the line over the finish, a lane and the plate in it, the box of the
  // dots, the line under it; and where the camera stays on the whole race the words take the box of the dots and that line.
  const plate=selector=>{const m=/padding:(\d+)px \d+px (\d+)px;(?:[^}]*font:400 (\d+)px\/1 |font-size:(\d+)px)/.exec(rule(selector));assert(m,selector);return Number(m[1])+Number(m[2])+Number(m[3]??m[4])};
  assert.deepEqual(FRAME[0],{first:px('.rt-first','height'),lane:px('.rt-lane','height'),plate:plate('.rt-tag>b'),dots:px('.rt-crowd canvas','height'),crowd:px('.rt-crowd','height'),axis:px('.rt-axis','height'),cap:160,low:px('.rt-crowd','height')+px('.rt-axis','height')});
  assert.deepEqual(FRAME[1],{first:0,lane:px('.rt-mini .rt-lane','height'),plate:plate('.rt-mini .rt-tag>b'),dots:px('.rt-mini .rt-crowd canvas','height'),crowd:px('.rt-mini .rt-crowd','height'),axis:px('.rt-axis','height'),cap:100,low:0});
  // The words fit the room they are given: a name, the large fact and two lines of the short line, between the padding and
  // over the rule; three lines on a narrow phone, where the fact is set smaller.
  const line=selector=>{const m=/font:\d+ \d+px\/(\d+)px |line-height:(\d+)px/.exec(rule(selector));assert(m,selector);return Number(m[1]??m[2])},gap=selector=>Number(/margin-top:(\d+)px/.exec(rule(selector))[1]);
  const pads=selector=>{const m=/padding:(\d+)px 0 (\d+)px/.exec(rule(selector));assert(m,selector);return Number(m[1])+Number(m[2])+2},tall=(box,name,fact,text,lines)=>pads(box)+line(name)+line(fact)+gap(text)+lines*line(text);
  const wide='.rt-stop[data-kind="wide"]';assert.equal(tall('.rt-stop','.rt-stop>b','.rt-stop>strong','.rt-stop>span',2),154);assert(154<=FRAME[0].cap);assert.equal(tall(wide,wide+'>b',wide+'>strong',wide+'>span',2),117);assert(117<=FRAME[0].low);
  has('@media(max-width:400px){.rt-stop>strong{font-size:46px;line-height:46px}.rt-stop>span{font-size:15px;line-height:20px}}');assert(20+28+46+4+3*20<=FRAME[0].cap);
  assert.equal(tall('.rt-mini .rt-stop','.rt-mini .rt-stop>b','.rt-mini .rt-stop>strong','.rt-mini .rt-stop>span',2),99);assert(99<=FRAME[1].cap);assert.match(rule('.rt-mini .rt-stop'),/;background:var\(--pc-bg,Canvas\)$/,'Home\'s words stand on the page, as its picture does');
  // Where the foot of the picture is out of sight the words stand that much higher, by a position inside the picture's box, and
  // where the camera would have too little room they are set as small as on the whole race: three lines of the short line
  // then fit the room the script gives them (SHORT), and on the whole race two lines fit the least it gives.
  has('.rt-plot>.rt-stop{bottom:var(--rt-lift,0px)}');assert.match(track,/\['--rt-lift',\(shot\.lift\|\|0\)\+'px'\]/);
  const snug='.rt-stop[data-kind="snug"]';assert.equal(tall(snug,snug+'>b',snug+'>strong',snug+'>span',3),137);assert(137<=SHORT[0].snug);assert.deepEqual(SHORT,[{snug:138,over:119},{snug:0,over:117}]);
  for(const part of ['','>b','>strong','>span'])assert.equal(rule(snug+part),rule(wide+part),'snug'+part+' is set as a stop on the whole race is');
  assert(117<=SHORT[0].over&&SHORT[0].over===FRAME[0].low);assert.equal(pads('.rt-mini .rt-stop')+line('.rt-mini .rt-stop>b')+line('.rt-mini '+wide+'>strong')+gap('.rt-mini .rt-stop>span')+2*line('.rt-mini '+wide+'>span'),117);
  // Large enough to read from across a table: the fact is set in the display face at 56px (46 on a narrow phone, 42 where the
  // camera stays on the whole race, 34 on Home), and nothing is under the sheet's floor of 11px.
  assert.match(rule('.rt-stop>strong'),/^display:block;font:400 56px\/56px var\(--pc-display,inherit\);/);assert.match(rule(wide+'>strong'),/^font-size:42px;/);assert.match(rule('.rt-mini .rt-stop>strong'),/^font-size:34px;/);
  // The marks on the plates at a game are drawn by the sheet from what the script wrote: no element is added to a lane, and
  // what is read of a lane is its own name, as ever.
  has('@media(prefers-reduced-motion:no-preference){.rt[data-tags="on"] .rt-tag>span>*{opacity:0}}');assert.match(board,/\n@media\(prefers-reduced-motion:no-preference\)\{\.rt\[data-tags="on"\] \.rt-tag>span::after\{content:attr\(data-need\);position:absolute;[^}]*white-space:pre\}\}\n/);
  // One control stops all of it. Paused, its sign is the one for play in every state of the week; on Home it stands under
  // the picture, beside the sentence, which keeps room for it whether it is shown or not.
  has('.rt[data-tour="held"] .rt-pause::before{width:0;height:0;border:solid transparent;border-width:6px 0 6px 10px;border-left-color:currentColor}');
  has('.rt-mini.rt-tours{position:relative}');has('.rt-mini.rt-tours .rt-say{padding-right:76px}');has('.rt-mini .rt-pause{position:absolute;right:0;bottom:0}');assert.match(rule('.rt-pause'),/min-width:44px;min-height:44px;/);assert(px('.rt-mini .rt-say','min-height')>=44);
  // Nothing in these files is set with a long dash, and the tour's rules bring no colour of their own.
  for(const file of ['field-track.js','field-board.js','field-board.css','field-race.test.mjs','README.md'])assert.doesNotMatch(readFileSync(new URL('./'+file,import.meta.url),'utf8').split('\n').filter(line=>/tour|rt-stop|rt-view|rt-pick|camera/i.test(line)).join('\n'),/\u2014/,file);
  assert.equal([...board.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].length,6,'the board\'s two tokens in both themes, and no other colour');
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
await check('what the keyboard brings into sight stops above the menu at the foot of the screen, and only where the menu is there',()=>{
  const board=readFileSync(new URL('./field-board.css',import.meta.url),'utf8');
  // The menu's own height (52px and the safe area) with its 3px rule and, over it, a field's own edge (Safari brings the words of a
  // search into sight, and its box is 12px more) and a focus ring (4px); from 1024px the menu is part of the head.
  const padding=[...css.matchAll(/@media\(max-width:1023\.98px\)\{html\{scroll-padding-bottom:calc\((\d+)px \+ env\(safe-area-inset-bottom\)\)\}\}/g)],menu=/\.bottom-nav\{left:0;[^}]*height:calc\((\d+)px \+ env\(safe-area-inset-bottom\)\)/.exec(css);
  assert.equal(padding.length,1);assert(menu&&Number(padding[0][1])>=Number(menu[1])+3+12+4,'the menu, its rule, the edge of a field and a focus ring');
  assert.equal([...css.matchAll(/scroll-padding/g)].length,1,'and nowhere else');assert.equal([...board.matchAll(/scroll-(?:padding|margin)/g)].length,0,'the strip has its own room, as tall as it is (field-board.js), and nothing adds to it');assert.match(css,/@media\(min-width:1024px\)\{[\s\S]*?\.bottom-nav\{position:absolute;top:13px;bottom:auto/);
});
await check('the four figures of the week on Home are equal columns, none narrower than its own name, so no name runs into the next on a 320px phone',()=>{
  // "Remaining" is 71px in the text face, by the browser run of 30 December 2026, and its column 72px of 288 with 16px of padding.
  assert.match(css,/\n\.metrics\{grid-template-columns:repeat\(4,minmax\(min-content,1fr\)\)\}\n\.metrics>\.metric>span\{white-space:nowrap\}\n/);
  // The rule has the last word: whatever else sets the columns of the four figures stands before it, or in an older sheet.
  const at=css.indexOf('\n.metrics{grid-template-columns:repeat(4,minmax(min-content,1fr))}'),later=css.slice(at+1);
  assert(at>css.indexOf('.metrics,.pulse-grid,'));assert.equal(/\.metrics\b[^{}]*\{[^}]*grid-template-columns/.test(later.slice(later.indexOf('\n'))),false,'and nothing after it sets them again');
  assert(page.indexOf('href="pool-center.css')>Math.max(...['style.css','home-dashboard.css','weekly.css','field-board.css'].map(sheet=>page.indexOf(`href="${sheet}`))),'the sheet is the last one');
  assert.deepEqual([...page.matchAll(/<div class="metric"><span>([^<]+)<\/span>/g)].map(m=>m[1]),['Final','Live','Remaining','TB Total']);
});
await check('the page’s own words say LIVE only of a game being played: the feed is about scores, the Standings title starts plain and the status line never calls the feed live',()=>{
  // Static copy: the menu and the Games header describe the feed's cadence, which does not depend on a game being played.
  assert(page.includes('<span>Scores refresh every 10 sec</span>')&&page.includes('<div class="meta">Scores · final results · 10 sec refresh</div>'));
  assert.equal(/Live scores/.test(page.replace('<span>Pool Center · ESPN live scoreboard</span>','')),false,'no static line calls the feed live (the footer names ESPN’s own product)');
  // Before the page knows the week, the Standings section carries no claim about it; home-dashboard.js writes the week's own.
  assert(page.includes('<span class="dash-title" id="dash-standings-title">Standings</span>'));assert.equal(page.includes('Live Standings'),false);
  // The status line (app-status.js) says what it did: the scores are not arriving.
  const feed=pageStatus({season:{ready:true},pickem:{ready:true,feed:{failed:true}}});
  assert.equal(feed.text,'Scores are not reaching this page. Standings show the last verified results until they do.');assert.doesNotMatch(feed.text,/\blive\b/i);
});
await check('the page loads the design system last, preloads its typefaces, applies a saved theme before the first paint, and carries the shell’s landmarks',()=>{
  const sheet=page.indexOf('<link rel="stylesheet" href="pool-center.css?v=3">'),lastOther=Math.max(...[...page.matchAll(/<link rel="stylesheet" href="(?!pool-center)[^"]+">/g)].map(m=>m.index));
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
  for(const module of ['theme.js?v=1','app-status.js?v=3','insights.js?v=1','swing-board.js?v=2'])assert.equal(page.split(`<script type="module" src="${module}"></script>`).length,2,module);
});

assert.equal(failures.length,0,`App shell regressions failed (${failures.length}):\n  ${failures.join('\n  ')}\n`);
console.log('App shell regressions passed: appearance choice, storage and cross-tab behaviour; the page status line and its recovery actions; both themes’ tokens, AA contrast on every surface, the colours as the page resolves them from every stylesheet it loads (one source, the full-field gold and ring, a neutral accent, the status dot), the share cards’ inks, the 11px floor, no pills, glows or blurs, visible focus, reduced motion, self-hosted typefaces, 44px targets, and the page’s shell contract');
