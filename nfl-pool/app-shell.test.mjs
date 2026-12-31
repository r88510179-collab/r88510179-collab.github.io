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
const css=readFileSync(new URL('./pool-center.css',import.meta.url),'utf8'),screens=readFileSync(new URL('./screens.css',import.meta.url),'utf8'),page=readFileSync(new URL('./index.html',import.meta.url),'utf8');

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
  // The page itself ships no table that scrolls sideways any more: Standings is a list, and the Picks table has fixed
  // columns that share the width of the page (screens.css), so it fits a 320px phone without a box to scroll.
  assert.equal(page.includes('<div class="table-wrap">'),false,'the nine-column Standings table is gone');
  assert.equal(page.includes('<div class="scroll">'),false,'and the wide Picks table with its scrolling box');
  assert.match(screens,/\n\.pk\{width:100%;border-collapse:collapse;table-layout:fixed\}\n/,'the Picks table is as wide as the page and no wider');
  assert.match(css,/:is\(a,button,summary,select,input,textarea,\[tabindex\]\):focus-visible\{outline:2px solid var\(--pc-focus\)!important/,'and a focused region shows the focus ring');
});

// ---- The design system's contract.
const lum=hex=>{const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(c=>c<=0.03928?c/12.92:((c+0.055)/1.055)**2.4);return 0.2126*r+0.7152*g+0.0722*b};
const contrast=(a,b)=>{const [hi,lo]=[lum(a),lum(b)].sort((x,y)=>y-x);return(hi+0.05)/(lo+0.05)};
const tokens=block=>Object.fromEntries([...block.matchAll(/--(pc-[a-z0-9-]+):(#[0-9A-Fa-f]{6})\b/g)].map(m=>[m[1],m[2]]));
const light=tokens(/^:root\{([\s\S]*?)\n\}/m.exec(css)[1]);
const darkDevice=tokens(/@media\(prefers-color-scheme:dark\)\{:root:not\(\[data-theme="light"\]\)\{([\s\S]*?)\n\}\}/.exec(css)[1]);
const darkForced=tokens(/\n:root\[data-theme="dark"\]\{([\s\S]*?)\n\}/.exec(css)[1]);
await check('on a phone the status is said whole and Standings is a list of entries, two lines each, with no table that scrolls sideways',()=>{
  const board=readFileSync(new URL('./field-board.css',import.meta.url),'utf8'),rule=(sheet,selector)=>{const at=sheet.indexOf(`\n${selector}{`);assert(at>=0,selector);return sheet.slice(at+selector.length+2,sheet.indexOf('}',at))};
  // The status line has the width of the page under the double rule, wraps when it is long and is never cut with an ellipsis;
  // the dates keep to the right and move to a line of their own before they squeeze it.
  assert.match(rule(screens,'.sc-line'),/^display:flex;align-items:baseline;/);assert.match(rule(screens,'.sc-line-says'),/^flex:1 1 0;min-width:0$/,'the sentence wraps inside its own room: the row itself never breaks');assert.doesNotMatch(rule(screens,'.sc-line')+rule(screens,'.sc-line-says'),/ellipsis|nowrap|overflow:hidden/);
  assert.match(rule(screens,'.sc-line-dates'),/^margin-left:auto;/);
  assert.match(page,/<div class="sc-line"><span class="sc-tag" id="liveMark" hidden>Live<\/span><span class="sc-line-says"><span id="statusLine" role="status" aria-live="polite">Loading the week…<\/span><span id="statusAge"><\/span><\/span><span class="sc-line-dates" id="weekDates"><\/span><\/div>/,
    'the LIVE mark is out of the page until the scene shows it; what the line says is the one live region, and its age is outside it so it is not read out every minute');
  // Standings: the old table and its phone layout are gone from the page, the engine's row markup and the sheet.
  assert.equal(/<tbody id="standings">|id="fieldSummary"/.test(page),false);assert.equal(/\.standings\b/.test(css),false,'no rule is left for the table');
  // Every entry is a row of three columns (place, who, record) with one wrapping line under the last two.
  assert.match(rule(board,'.ff-row'),/^display:grid;grid-template-columns:74px minmax\(0,1fr\) auto;[^}]*min-height:54px;/);
  assert.match(rule(board,'.ff-sub'),/^grid-column:2\/-1;display:flex;flex-wrap:wrap;justify-content:space-between;/);assert.match(rule(board,'.ff-name'),/overflow:hidden;text-overflow:ellipsis;white-space:nowrap/,'only a name may be cut, and then with an ellipsis');
  assert.match(rule(screens,'.sc-four'),/^display:grid;grid-template-columns:92px minmax\(0,1fr\) auto;/);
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
  // Since the rules of the old markup went, most type is set where the screens are (screens.css): both sheets are held to the floor.
  const sizesOf=sheet=>[...sheet.matchAll(/font-size:([\d.]+)px|font:[^;{}]*?\s([\d.]+)px\//g)].map(m=>Number(m[1]??m[2])),sizes=sizesOf(css),shown=sizesOf(screens);
  assert(sizes.length>20&&shown.length>100,'the sheets set type throughout');assert.equal(Math.min(...sizes),11,'the smallest type is 11px');assert.equal(Math.min(...shown),11,'on the screens too');
  assert.equal(/999px|border-radius:\s*(?:[7-9]|[1-9]\d)px|border-radius:50%/.test(css.replace(/\.dot\{[^}]*\}/,'')),false,'no pills or rounded cards: corners are square or 2px (the brand icon 6px)');
  assert.equal(/blur\(|backdrop-filter:(?!none)|text-shadow|radial-gradient/.test(css),false);
  const gradients=[...css.matchAll(/linear-gradient\(/g)].length;assert.equal(gradients,2,'the only gradients draw the arrow of Survivor’s week menu (two); the scroll edge of the old table went with it');
  const shadows=[...css.matchAll(/box-shadow:([^;}]+)/g)].map(m=>m[1].trim()).filter(v=>v!=='none');
  // A shadow here is never soft: it is the one sheet shadow under a dialog, or flat marks (no blur) that draw a rule, an outline or a gap.
  const flat=/^(?:inset )?-?\d+(?:px)? -?\d+(?:px)? 0(?: -?\d+px)? var\(--pc-[a-z0-9-]+\)$/;
  for(const v of shadows)assert(v==='var(--pc-shadow)'||v.split(',').every(part=>flat.test(part.trim())),`box-shadow "${v}" is a rule or a marker, or the one sheet shadow`);
});
await check('the colour contract: the accent fills only the nameplate mark, what is in progress and the leader; the one filled action is ink; a team’s colour stays in its logo; small figures are not set in the gothic',()=>{
  const rule=selector=>{const at=css.indexOf(`${selector}{`);assert(at>=0,selector);return css.slice(at+selector.length+1,css.indexOf('}',at))};
  const accentFills=[...css.matchAll(/([^{}]+)\{[^{}]*background:var\(--pc-accent\)[^{}]*\}/g)].map(m=>m[1].trim().split('\n').pop());
  // Everything filled with the accent: the mark on the nameplate, LIVE stamps and clocks, a live row's label, and the leader's record.
  assert.deepEqual(accentFills,[],'none is left in the design system: what is live is drawn by the screens');
  // The screens: the mark on the nameplate, a tag (LIVE, a clock), the season leader's plate, a game being played in the week's
  // row of squares, and on Picks the line over the games being played and a pick whose side is in front right now (with its key).
  assert.deepEqual([...screens.matchAll(/([^{}]+)\{[^{}]*background:var\(--pc-accent\)[^{}]*\}/g)].map(m=>m[1].trim().split('\n').pop()).sort(),['.sc-name::before','.sc-plate.is-accent','.sc-squares i[data-state="live"]','.sc-tag','.pk-band.is-live td','.pk-pick[data-kind="ahead"],.pk-swatch[data-kind="ahead"]','.sc-score::after,.pk-side>span::after'].sort(),'the stroke under a score that just changed is the accent too: it is what is in progress');
  // Gold is first place in the pool and nothing else: a gold plate, a gold tag, a gold stem to the leader's guess, and gold ink.
  assert.deepEqual([...screens.matchAll(/([^{}]+)\{[^{}]*var\(--ff-gold\)[^{}]*\}/g)].map(m=>m[1].trim().split('\n').pop()).sort(),['.is-gold','.sc-four.is-gold :is(.sc-four-place,.sc-four-rec,.sc-four-name)','.sc-plate.is-gold','.sc-tag.is-gold','.sc-tb-stem.is-gold'].sort());
  assert.equal(/var\(--pc-(?:loss|warn|hold)\)/.test(screens.replace(/\.sc-line\[data-tone="bad"\] #statusLine\{[^}]*\}/,'').replace(/\n[^{}\n]*\[data-(?:mark|kind)="wrong"\]\{color:var\(--pc-loss\)[^{}]*\}/g,'').replace(/^\.sa-(?:grid td\[data-kind="lost"\]>span:first-child|out em)\{[^}]*\}$/gm,'')),false,'red is only the status line saying the week is on hold, a wrong pick (its cross and, on Picks, its struck-out team), and in the Survivor archive a pick that lost and the word out over it');
  assert.match(rule('.share-action.primary'),/^background:var\(--pc-ink\);border-color:var\(--pc-ink\);color:var\(--pc-bg\)$/,'the primary action is ink');
  assert.match(rule('.section-kicker'),/^color:var\(--pc-ink-2\);/,'labels are ink, not the accent');
  assert.equal(/var\(--tc/.test(css),false,'no team colour outside a logo');assert.equal(/\.team-logo|\.badge\b/.test(css+screens),false,'the old scoreboard’s logos went with it: Games sets a team as its code');
  assert.match(css,/--pc-logo-blend:multiply;/);assert.equal(css.split('--pc-logo-blend:normal;').length-1,2,'and are left alone at night');
  // A plate is a reverse slug: ink on paper by day, paper on ink at night, by the same two tokens.
  assert.match(screens,/\n\.sc-plate\{[^}]*background:var\(--pc-ink\);color:var\(--pc-bg\);font:400 17px\/1 var\(--pc-display\)/);
  // The gothic is for headlines, team codes and big figures: every size it is set at is 18px or more.
  const gothic=[...css.matchAll(/font:400 (?:clamp\((\d+)px[^)]*\)|(\d+(?:\.\d+)?)px)\/[\d.]+ var\(--pc-display\)/g)].map(m=>Number(m[1]??m[2]));
  assert(gothic.length>=1,'the tab bar; the screens set their own gothic, held in their own tests');assert(Math.min(...gothic)>=18,`the gothic is never set under 18px (smallest ${Math.min(...gothic)}px)`);
  // The screens set it as the approved pictures do: plates and small labels down to 14px, never smaller.
  const plates=[...screens.matchAll(/font:400 (\d+(?:\.\d+)?)px\/[\d.]+ var\(--pc-display\)/g)].map(m=>Number(m[1]));assert(plates.length>10);assert(Math.min(...plates)>=16,`smallest ${Math.min(...plates)}px`);assert.deepEqual([...screens.matchAll(/\{[^{}]*font-size:(\d+)px[^{}]*\}/g)].map(m=>Number(m[1])).filter(n=>n<11),[],'and nothing is set under 11px');
  // The italic went with the old Field Report: no sheet names a serif now.
  assert.equal(/--pc-serif|serif\b(?!-condensed)/.test(css.replace(/sans-serif/g,'')+screens),false);
  // On a phone the Share Studio is a full-width sheet like the other two: its fixed width applies only above the sheet rule's breakpoint.
  assert.match(css,/@media\(max-width:560px\)\{\n  \.share-dialog\{width:100%;max-width:100%;margin:auto 0 0;/);
  assert.match(css,/\n@media\(min-width:561px\)\{\.share-dialog\{width:min\(460px,calc\(100vw - 24px\)\)\}\}\n/);assert.doesNotMatch(css,/\n\.share-dialog\{width:/,'no unscoped width may override the phone sheet');
  // The Survivor screen's week menu stays a control on the page, beside its heading.
  assert.match(page,/<div class="sc-setting sa-week"><b id="saWeekLabel">Show another week<\/b><select id="survivorWeekSelect" class="week-select" aria-labelledby="saWeekLabel">/);
  // A week that did not load shows its one line (app-status.js) and hides nothing: the week menu is the way out when only the
  // newest week is broken, and each screen keeps a plain sentence where its figures would be.
  assert.doesNotMatch(css+screens,/data-pool-state="failed"\][^{]*\{[^}]*display:none/);
  assert(page.includes('<p class="sc-lede" id="homeFourWait">Your four appear here once the week is on screen.</p>'));
  // The head: the mark and the nameplate, a thick rule, then a thin one over the status line.
  assert.match(screens,/\n\.sc-head\{[^}]*border-bottom:4px solid var\(--pc-rule\)\}/);assert.match(screens,/\n\.sc-line\{[^}]*border-top:1px solid var\(--pc-rule\);margin-top:3px;/);
  assert.match(screens,/\n\.sc-name::before\{[^}]*width:5px;height:22px;[^}]*background:var\(--pc-accent\)\}/);
  // The old field line is gone from the page and from the sheet: the race (field-board.css) stands where it stood on Home.
  assert.equal(/\.fl-|\.field-line/.test(css),false,'no rule is left for a line nothing draws');assert.equal(/data-field-line|class="field-line"/.test(page),false)
  assert.match(css,/\n\.race-home\{min-width:0;padding:2px 0 12px\}\n/)
  // Light or dark is chosen in place on More; Install is a row there that is out of the page until the browser offers it.
  assert.match(page,/<div class="sc-setting" role="group" aria-labelledby="pcThemeLabel"><b id="pcThemeLabel">Light or dark<\/b><div class="sc-seg"><button type="button" data-theme-choice="system" aria-pressed="true">System<\/button>/);
  assert.match(page,/<button type="button" class="sc-row" data-install-app hidden><span class="sc-row-main"><b>Install Pool Center<\/b>/);assert.match(screens,/\n\.sc-row\[hidden\]\{display:none\}\n/);
  // Every row of the win ladder shares its columns, so its bars share one scale.
  assert.match(screens,/\n\.sc-rung\{display:grid;grid-template-columns:30px minmax\(0,1fr\) 36px;/);assert.equal(/\.fr-|\.field-report|\.survivor-|\.rules-|\.status-pill|\.share-btn/.test(css+screens),false,'the rules of the old markup are gone from both sheets');
});
await check('the page keeps still while the week loads: the race and the small race on Home each have their room before they are drawn, and the loading line takes none',()=>{
  const board=readFileSync(new URL('./field-board.css',import.meta.url),'utf8'),has=text=>assert.ok(board.includes(`\n${text}\n`),text);
  const rule=selector=>{const at=board.indexOf(`\n${selector}{`);assert(at>=0,selector);return board.slice(at+selector.length+2,board.indexOf('}',at))},px=(selector,property)=>{const m=new RegExp(`(?:^|;)${property}:(\\d+)px`).exec(rule(selector));assert(m,`${selector} sets ${property} in px`);return Number(m[1])};
  assert.match(css,/\nbody\[data-pool-state="loading"\] \.pc-status\{position:absolute;width:1px;height:1px;[^}]*clip-path:inset\(50%\)[^}]*\}\n/,'still announced, but it takes no room');
  // Everything hidden is out of the page by one rule marked important, so the ones that keep room while loading are marked too.
  // They name the loading state, so in every other state that one rule holds again.
  assert.match(readFileSync(new URL('./style.css',import.meta.url),'utf8'),/\n\[hidden\]\{display:none!important\}\n/);
  // The strip that stood over every page is gone, with its rules: first place is the race's gold line and the gold row of Your four.
  assert.equal(/overallLead|overallField/.test(page+board+css+screens+readFileSync(new URL('./field-board.js',import.meta.url),'utf8')+readFileSync(new URL('./weekly-field.js',import.meta.url),'utf8')),false);
  // The race has every height before it has anything to show: a lane is a 44px button, the dots a box of 78px over a 1px rule
  // and 21px of labels, and the words under it keep two lines. While the week loads the four lanes it will hold are drawn empty.
  assert.match(rule('.rt-lane'),/box-sizing:border-box;width:100%;height:44px;/);assert.match(rule('.rt-crowd'),/^box-sizing:border-box;height:101px;/);assert.match(rule('.rt-crowd canvas'),/^display:block;width:100%;height:78px;border-bottom:1px solid /);
  assert.equal(px('.rt-crowd','height'),1+px('.rt-crowd canvas','height')+1+21,'the dots, their rule and the labels fill the box');assert.match(rule('.rt-col'),/min-width:44px;/);assert.match(rule('.rt-col'),/font:700 12px\/21px /);
  assert.match(rule('.rt-first'),/height:26px;/);assert.match(rule('.rt-axis'),/^height:18px;/);assert.match(rule('.rt-say'),/^min-height:42px;/);assert.equal(px('.rt-finish','top'),px('.rt-first','height'));assert.equal(px('.rt-finish','bottom'),px('.rt-axis','height'));
  // The race's own head is a section head like any other: the heavy rule over it is its section's, the heading is 24px in a 44px row.
  assert.match(rule('.rt-head'),/box-sizing:border-box;min-height:44px;padding:9px 0 3px$/);assert.match(rule('.rt-head :is(h2,h3)'),/^margin:0;font:400 24px\/1\.1 /);assert.match(screens,/\n\.sc-sec-race\{margin-bottom:22px\}\n/);assert.match(screens,/\n\.sc-sec\{margin:0 0 26px;border-top:3px solid var\(--pc-rule\)\}\n/);
  // While the week loads the full race keeps its room: its head, the score line, the line over the finish, four lanes, the dots,
  // the axis, two lines of words and the note under them with their gaps (37px).
  const full=px('.rt-head','min-height')+px('.rt-news','height')+px('.rt-first','height')+4*px('.rt-lane','height')+px('.rt-crowd','height')+px('.rt-axis','height')+px('.rt-say','min-height')+37;
  assert.equal(full,488);has(`body[data-pool-state="loading"] #standRace[hidden]{display:block!important;min-height:${full}px;visibility:hidden}`);
  assert.match(page,/<div id="standRace" hidden><\/div>/);
  // Home's race: its box is as tall while loading as the picture that fills it (its head, the line of first place, four lanes,
  // the dots over their numbers, the axis, the words and the box's own padding). It is the approved Home's: 34px lanes, 24px
  // plates, the gold line and the scale. A narrow phone keeps a third line of words, as the full race does.
  const mini=selector=>px(`.rt-mini ${selector}`,'height'),top=Number(/(?:^|;)margin-top:(\d+)px/.exec(rule('.rt-mini .rt-say'))[1]);
  assert.equal(rule('.rt-mini .rt-note'),'display:none');assert.equal(/\.rt-mini \.rt-(?:first|cols|finish)[^{]*\{[^}]*(?:display:none|top:0)/.test(board),false,'first place and the scale are in Home\'s race too');assert.equal(rule('.rt-mini .rt-plot'),'margin-top:0');
  assert.deepEqual([mini('.rt-lane'),mini('.rt-crowd'),top],[34,63,6]);assert.match(rule('.rt-mini .rt-say'),/^margin-top:6px;font-weight:700$/,'the sentence as bold as the one under Who to root for, at the race\'s own 15px');
  const room=px('.rt-head','min-height')+px('.rt-first','height')+4*mini('.rt-lane')+mini('.rt-crowd')+px('.rt-axis','height')+top+px('.rt-say','min-height')+2+12;
  assert.equal(room,349);assert.match(css,new RegExp(`\\nbody\\[data-pool-state="loading"\\] \\.race-home\\[hidden\\]\\{display:block!important;height:${room}px;box-sizing:border-box;visibility:hidden\\}\\n@media\\(max-width:400px\\)\\{body\\[data-pool-state="loading"\\] \\.race-home\\[hidden\\]\\{height:${room+63-42}px\\}\\}\\n`));
  assert.equal(mini('.rt-crowd'),1+px('.rt-mini .rt-crowd canvas','height')+1+21,'the dots, their rule and the numbers fill the box');
  // The numbers of the scale on Home are words, not buttons: out of the flow, 21px tall, first place in gold.
  assert.match(rule('.rt-num'),/^position:absolute;bottom:0;[^}]*font:500 11px\/21px /);has('.rt-num:last-child{color:var(--ff-gold);font-weight:700}');
  assert.match(readFileSync(new URL('./field-track.js',import.meta.url),'utf8'),/b=buttons\[i\]=el\(compact\?'span':'button',null,compact\?'rt-num':'rt-col'\)/);
  // Once the list is there a lead change moves nearly every row. No row is a scroll anchor, so the browser does not follow one
  // down the page; the pane and its list still are, so room that opens above the rows is still made up for.
  has('.ff-row{overflow-anchor:none}');assert.equal([...`${css}\n${board}`.matchAll(/overflow-anchor/g)].length,1,'the rows alone are left out');
  // Nor is a row of your four, on every screen that lists them: the page went 63px after the one that changed place.
  assert.match(readFileSync(new URL('./screens.css',import.meta.url),'utf8'),/\n\.sc-four\{overflow-anchor:none\}\n/);
  assert.match(board,/\n\.ff-tools\{display:grid;grid-template-columns:minmax\(0,1\.5fr\) minmax\(max-content,1fr\);gap:8px;margin:0 0 2px\}\n/,'the choice is never narrower than its longest words');assert.match(rule('.ff-row'),/min-height:54px;/);assert.match(rule('.ff-tools :is(input,select)'),/min-height:44px;/);assert.match(rule('.ff-more'),/min-height:44px;/);
  // Every rule of the placeholder names the loading state and the hidden pane, so the ready and the failed page are untouched.
  assert.equal(board.split('\n').filter(line=>/visibility:hidden|100vh|488px/.test(line)&&!line.startsWith('/*')&&!line.startsWith(' ')).every(line=>line.includes('body[data-pool-state="loading"]')),true);
  assert.equal([...`${css}\n${board}`.matchAll(/^[^\n{]*\[hidden\][^\n{]*\{display:block/gm)].length,2,'only the full race and the small race are ever shown while hidden');
  assert.match(page,/<div class="race-home" id="homeRace" hidden><\/div>/);
  // Motion: a plate glides only where motion is welcome, the dots under the same condition in the script, and neither on a hidden page.
  // The tour's camera (below) is the one other thing that is let glide, under the same condition.
  const glides=board.split('\n').filter(line=>/transition:/.test(line));assert.equal(glides.length,2);for(const line of glides)assert.match(line,/^@media\(prefers-reduced-motion:no-preference\)\{[^{}]+\{[^{}]+\}\}$/,line)
  has('@media(prefers-reduced-motion:no-preference){.rt[data-glide="on"] .rt-spot{transition:left .6s cubic-bezier(.2,.7,.2,1)}}');has('@media(prefers-reduced-motion:no-preference){.rt[data-tour] .rt-view{transition:transform var(--rt-t,.4s) cubic-bezier(.45,0,.2,1)}}');
  const track=readFileSync(new URL('./field-track.js',import.meta.url),'utf8');assert.match(track,/const still=\(\)=>!!view\.matchMedia\?\.\('\(prefers-reduced-motion: reduce\)'\)\.matches\|\|doc\.hidden===true\n/);
  // The race moves (field-track.js says when, by a mark on the picture; the sheet says how). Nothing in the sheet moves on its
  // own account: every animation is inside the wish for motion, and the one for slow screens only takes motion away.
  const moving=board.split('\n').filter(line=>/animation(?:-name)?:/.test(line));assert.equal(moving.length,16,'eleven for the track and a score being told, five for the tour');
  for(const line of moving)assert.match(line,/^@media\(prefers-reduced-motion:no-preference\)\{[^{}]+\{[^{}]+\}\}$|^@media\(update:slow\)\{[^{}]+\{animation:none\}\}$/,line);
  assert.match(track,/\n  const quiet=\(\)=>still\(\)\|\|motion\.paused\|\|!seen\n/,'and the script starts nothing while motion is paused or the picture is out of sight');
  // Each of them moves by transform and opacity alone, which a phone draws without laying the page out or painting it again.
  const frames=[...board.matchAll(/^@keyframes (rt-[a-z-]+)\{(.+)\}$/gm)];assert.deepEqual(frames.map(m=>m[1]),['rt-flow','rt-roll-a','rt-roll-b','rt-fill-a','rt-fill-b','rt-in','rt-set','rt-stroke','rt-lock','rt-out']);
  for(const [,name,body] of frames)assert.deepEqual([...new Set([...body.matchAll(/([a-z-]+):/g)].map(m=>m[1]))].filter(property=>property!=='transform'&&property!=='opacity'),[],name);
  for(const used of [...board.matchAll(/animation(?:-name)?:(rt-[a-z-]+)/g)].map(m=>m[1]))assert(frames.some(m=>m[1]===used),`${used} is defined`);
  // Between checks: the lanes are marked only while the track runs or is paused, a lane with no picks never, and the marks run
  // at one speed under plates that keep their places. It is the one thing in the race that runs without end, so it has a
  // control (below), and on Home it runs for four seconds a check and stops, which needs none.
  has('.rt:is([data-flow="on"],[data-flow="held"]) .rt-lane:not(.is-none)::before{content:"";position:absolute;top:-1px;left:0;width:calc(100% + 28px);height:2px;background:repeating-linear-gradient(to right,var(--pc-ink-3,GrayText) 0 12px,transparent 12px 28px);pointer-events:none}');
  has('@media(prefers-reduced-motion:no-preference){.rt[data-flow="on"] .rt-lane::before{animation:rt-flow 2s linear infinite;will-change:transform}}');has('@keyframes rt-flow{to{transform:translateX(-28px)}}');
  has('@media(prefers-reduced-motion:no-preference){.rt-mini[data-flow="on"] .rt-lane::before{animation:rt-roll-a 4s cubic-bezier(.45,0,.2,1) 1}}');has('@media(prefers-reduced-motion:no-preference){.rt-mini[data-flow="on"][data-beat="1"] .rt-lane::before{animation-name:rt-roll-b}}');
  assert.equal([...board.matchAll(/\binfinite\b/g)].length,1,'the running track, and nothing else, is endless');assert(board.indexOf('.rt-mini[data-flow="on"] .rt-lane::before{')>board.indexOf('.rt[data-flow="on"] .rt-lane::before{'),'Home\'s rule comes after the one it replaces');
  has('@media(update:slow){.rt[data-flow] .rt-lane::before,.rt[data-flow] .rt-meter{animation:none}}');
  // The line that fills until the next check lasts exactly as long as the page waits between two (weekly-app.js), and a play is
  // a change inside the time the page calls scores current (weekly-field.js): field-track.js holds both numbers.
  has('@media(prefers-reduced-motion:no-preference){.rt[data-flow="on"] .rt-meter{animation:rt-fill-a 10s linear calc(var(--rt-age,0ms)*-1) 1 both}}');has('@media(prefers-reduced-motion:no-preference){.rt[data-flow="on"][data-beat="1"] .rt-meter{animation-name:rt-fill-b}}');
  assert.match(track,/\nexport const CHECK=10000,NEAR=3\*CHECK\n/);assert.match(readFileSync(new URL('./weekly-app.js',import.meta.url),'utf8'),/\nsetInterval\(autoRefresh,10000\);/);assert.match(readFileSync(new URL('./scene.js',import.meta.url),'utf8'),/\nexport const FRESH=30000\n/);
  assert.match(rule('.rt-meter'),/^position:absolute;left:0;right:0;bottom:-1px;height:2px;[^}]*transform:scaleX\(0\);transform-origin:0 50%;pointer-events:none$/,'out of the flow and empty until it runs');
  // A play: each part is one mark (data-step) and happens once. The plates take longer over it and are still the one transition.
  for(const [step,rest] of [['game',' .rt-play{animation:rt-in .4s cubic-bezier(.2,.7,.2,1) both}'],['game',' .rt-line>em{animation:rt-in .4s cubic-bezier(.2,.7,.2,1) .35s both}'],['move',' .rt-spot{transition-duration:1.2s}'],
    ['pass',' .rt-first>span{animation:rt-in .5s cubic-bezier(.2,.7,.2,1) both}'],['pass',' :is(.rt-first>b,.is-first .rt-tag>b){animation:rt-set .6s cubic-bezier(.2,.7,.2,1) both}'],
    ['say',' .rt-say::before{content:"";position:absolute;left:-8px;top:.2em;width:3px;height:1em;background:var(--pc-ink,CanvasText);transform-origin:50% 0;animation:rt-stroke .6s ease-out both}']])has(`@media(prefers-reduced-motion:no-preference){.rt[data-step="${step}"]${rest}}`);
  assert.match(track,/\nexport const STEPS=\{game:1000,move:1300,pass:800,say:600\}\nconst GLIDE=600,MOVE=1200,/,'the plates and the dots travel for the same 1.2s, inside the part that is theirs');
  // The strip stays one line: when first place passes it is underlined in gold once, by a line that takes no room.
  // Gold is first place and nothing else. No rule of the motion takes it but that underline, and the tour takes it twice, for
  // first place both times: the large fact of a stop that is first place, and the end of the line that is the finish.
  assert.equal([...board.matchAll(/--ff-gold/g)].length,13);has('.rt-num:last-child{color:var(--ff-gold);font-weight:700}');has('.rt-stop.is-first>strong{color:var(--ff-gold)}');has('.rt-where::after{content:"";position:absolute;right:0;top:-2px;width:3px;height:8px;background:var(--ff-gold)}');
  // Nothing of it moves the page. The score line is one height whatever it holds and in every state of the week; what a
  // sequence adds is out of the flow (the held name of first place, the mark under a place, the stroke, the underline).
  assert.match(rule('.rt-news'),/^position:relative;display:flex;align-items:center;gap:8px;height:44px;/);assert.match(rule('.rt-told'),/^flex:1 1 0;min-width:0;margin:0;/);assert.match(rule('.rt-line'),/;font:400 22px\/22px /);assert.equal(2*22,px('.rt-news','height'),'two games are two lines, and fill it');
  has('.rt-check,.rt-play,.rt-play>span{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}');
  has('.rt-first.is-held>span:not(.rt-was){position:absolute;width:1px;height:1px;clip-path:inset(50%)}');has('.ff-row.first :is(.ff-place,.ff-rec,.ff-name){color:var(--ff-gold)}');assert.match(rule('.rt-tag em'),/^position:absolute;top:100%;left:0;/);has('.is-flip .rt-tag em{left:auto;right:0}');
  assert(px('.rt-lane','height')/2>=13*1.4/2+12,'a mark fits under a place inside its lane');assert.match(rule('.rt-say'),/;position:relative$/);
  has('@media(max-width:400px){.rt-say{min-height:63px}}');assert.equal(63,Math.round(3*15*1.4),'three lines of the sentence on a narrow phone, where a score would otherwise change its height');
  // The control that pauses it is a 44px target with its word; paused, its sign is the one for play.
  assert.match(rule('.rt-pause'),/^flex:none;display:flex;[^}]*min-width:44px;min-height:44px;/);has('.rt[data-flow="held"] .rt-pause::before{width:0;height:0;border:solid transparent;border-width:6px 0 6px 10px;border-left-color:currentColor}');
  // The board's sheet keeps the system's floor and manners: nothing under 11px, no pill, glow or blur, and a target is 44px.
  const sizes=[...board.matchAll(/font-size:([\d.]+)px|font:[^;{}]*?\s([\d.]+)px[\/ ]/g)].map(m=>Number(m[1]??m[2]));assert(sizes.length>20);assert.equal(Math.min(...sizes),11);
  assert.equal(/999px|border-radius:\s*(?:[4-9]|[1-9]\d)px|border-radius:50%|blur\(|text-shadow|radial-gradient/.test(board),false);
  for(const selector of ['.ff-more','.ff-tools :is(input,select)'])assert.match(rule(selector),/min-height:44px/,selector);assert.match(rule('.ff-row'),/min-height:54px/);assert.equal(px('.rt-lane','height'),44);
  // The track cuts what leaves a lane (a long place never widens the page), so the focus ring of a lane and of a pile is drawn inside it.
  has('.rt-lanes{overflow:hidden}');has('#standRace :is(.rt-lane,.rt-col):focus-visible{outline-offset:-2px!important}');assert.equal([...board.matchAll(/overflow:hidden/g)].length,5,'the lanes, a long name on a plate, the axis line, a line of the score line and a long name in the list: nothing else is cut');
  // A plate: the sheet and the script hold the same size, padding and most width, for the full race and for Home. The most is
  // eight of the widest letter of the face (W: .512 of the size, and .01 between letters) with the padding and 2px to spare,
  // so a name of up to eight letters is never cut.
  for(const [selector,p] of [['.rt-tag>b',PLATE[0]],['.rt-mini .rt-tag>b',PLATE[1]]]){
    const m=/(?:^|;)max-width:(\d+)px;[^}]*padding:\d+px (\d+)px \d+px;(?:[^}]*font:400 (\d+)px\/1 |font-size:(\d+)px)/.exec(rule(selector));assert(m,selector);
    assert.deepEqual({size:Number(m[3]??m[4]),pad:2*Number(m[2]),most:Number(m[1])},p,selector);assert(Math.ceil(p.pad+8*(512+10)*p.size/1000)+2<=p.most&&p.most<Math.ceil(p.pad+9*(512+10)*p.size/1000),selector+': eight of the widest letter, and not nine');
  }
  assert.match(rule('.rt-tag>b'),/letter-spacing:\.01em;text-transform:uppercase$/);assert.deepEqual([plateWidth('Thaddeus'),plateWidth('Thaddeus',true),plateWidth('WWWWWWWW'),plateWidth('WWWWWWWW',true)],[76,65,100,85]);
  // Where a plate stands and how wide it may be are both said in the size of its letters, which the box it hangs from has as well.
  assert.match(rule('.rt-spot'),/;font-size:20px$/);assert.equal(rule('.rt-mini .rt-spot'),'font-size:17px');
  assert.doesNotMatch(track,/\bEDGE\b/,'no plate is held on the track by a width that is not its own');assert.match(track,/\n      r\.spot\.style\.left='clamp\('\+half\+','\+share\(x\)\+',calc\(100% - '\+half\+'\)\)'\n/);
  // The head is one line at every width: the title is never broken or narrowed, the state is one or two words, and on the
  // narrowest phones the parts stand closer. What may take a second line inside the same height is the count of entries: two
  // lines of it are lower than the room the head gives (44px with 9px over it and 3px under it).
  has('.rt-head :is(h2,h3){flex:none;white-space:nowrap}');has('.rt-size{line-height:1.25;text-align:right}');has('@media(max-width:374px){.rt-head{gap:6px}}');
  assert(2*12*1.25<=px('.rt-head','min-height')-9-3);assert.match(rule('.rt-state'),/^flex:none;[^}]*white-space:nowrap$/);
  // When the scores were last checked is never cut: it may take two lines, which are lower than the score line.
  has('.rt-check{white-space:normal}');assert(board.indexOf('\n.rt-check{white-space:normal}\n')>board.indexOf('\n.rt-check,.rt-play,.rt-play>span{'),'after the rule it changes');assert(2*12.5*1.3<=px('.rt-news','height'));assert.match(rule('.rt-told'),/;font-size:12\.5px;line-height:1\.3$/);
  // A row's record is never broken at its dash.
  assert.match(rule('.ff-rec'),/;white-space:nowrap$/);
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
  assert.deepEqual(FRAME[1],{first:px('.rt-first','height'),lane:px('.rt-mini .rt-lane','height'),plate:plate('.rt-mini .rt-tag>b'),dots:px('.rt-mini .rt-crowd canvas','height'),crowd:px('.rt-mini .rt-crowd','height'),axis:px('.rt-axis','height'),cap:100,low:0});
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
  // at the end of the race's head, so the sentence under the picture keeps the whole width.
  has('.rt[data-tour="held"] .rt-pause::before{width:0;height:0;border:solid transparent;border-width:6px 0 6px 10px;border-left-color:currentColor}');
  assert.match(track,/\n  if\(compact&&tours\)head\.append\(pause\)\n/);has('.rt-mini .rt-pause{margin:-9px 0 -3px}');assert.match(rule('.rt-head'),/padding:9px 0 3px$/,'the control is 44px in a head that stays 44px');assert.match(rule('.rt-pause'),/min-width:44px;min-height:44px;/);assert.equal(/\.rt-mini[^{]*\.rt-say\{[^}]*padding-right/.test(board),false,'the sentence has the whole width');
  // Nothing in these files is set with a long dash, and the tour's rules bring no colour of their own.
  for(const file of ['field-track.js','field-board.js','field-board.css','field-race.test.mjs','README.md'])assert.doesNotMatch(readFileSync(new URL('./'+file,import.meta.url),'utf8').split('\n').filter(line=>/tour|rt-stop|rt-view|rt-pick|camera/i.test(line)).join('\n'),/\u2014/,file);
  assert.equal([...board.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].length,6,'the board\'s two tokens in both themes, and no other colour');
});
await check('the screens move in four small ways and no other: a score rolls in with a stroke under it, rows travel to their new places, a plate glides to its new column, and the gold mark settles once; all by transform and opacity, once, only where motion is welcome and in sight, never when a screen is opened, and with no work when nothing changed',async()=>{
  const {MOTIONS,EASE,welcome,hush,play,roll,changed,takeoff,inSight}=await import('./motion.js'),source=readFileSync(new URL('./motion.js',import.meta.url),'utf8'),read=name=>readFileSync(new URL('./'+name,import.meta.url),'utf8');
  // Exactly these, each a short run of frames that names transform and opacity alone and ends where the page already is.
  assert.deepEqual(Object.keys(MOTIONS),['roll','cue','travel','glide','settle']);assert.deepEqual(Object.values(MOTIONS).map(m=>[m.duration,m.easing,m.pseudo??null]),[[350,EASE,null],[2400,'linear','::after'],[500,EASE,null],[500,EASE,null],[600,EASE,null]]);assert.equal(EASE,'cubic-bezier(.2,.7,.2,1)');
  for(const [name,m] of Object.entries(MOTIONS)){const frames=m.frames(12,-60);assert(frames.length>=2,name);for(const f of frames)assert.deepEqual(Object.keys(f).filter(k=>k!=='transform'&&k!=='opacity'&&k!=='offset'),[],name);assert.equal(frames.at(-1).transform,'none',`${name} ends on the page as it is`)}
  assert.deepEqual(MOTIONS.travel.frames(0,-60),[{transform:'translate(0px,-60px)'},{transform:'none'}]);assert.deepEqual(MOTIONS.settle.frames(),[{transform:'scale(1.2)'},{transform:'none'}]);assert.deepEqual(MOTIONS.roll.frames(),[{opacity:0,transform:'translateY(45%)'},{opacity:1,transform:'none'}]);
  // One place starts an animation, with a duration and an easing and nothing that would keep it: no fill, no repeat, no
  // style written, no timer and no frame asked for. The race keeps its own one clock (field-track.js); no screen starts any.
  assert.equal([...source.matchAll(/\.animate\(/g)].length,1);assert.match(source,/made=node\.animate\(motion\.frames\(dx,dy\),\{duration:motion\.duration,easing:motion\.easing,\.\.\.\(motion\.pseudo\?\{pseudoElement:motion\.pseudo\}:\{\}\)\}\)/);
  assert.doesNotMatch(source.replace(/^\/\/.*$/gm,''),/\bfill\b|iterations|\.style\b|setTimeout|setInterval|requestAnimationFrame|classList|setAttribute|will-change/);
  for(const file of ['parts.js','shell.js','scene.js','screen-home.js','screen-standings.js','screen-games.js','screen-picks.js','screen-whatif.js','screen-season.js','screen-more.js','screen-info.js','screen-how.js','field-board.js','weekly-field.js'])assert.doesNotMatch(read(file),/\.animate\(|\.style\.(?:transform|transition|animation|opacity)|style\.setProperty\('(?:transform|transition|animation)/,`${file} moves nothing by itself`);
  // The sheet: the one short fade of a screen being opened, inside the wish for motion; the old sheet's own is taken back first.
  assert.match(screens,/\n\.view-panel\{min-width:0;animation:none\}\n@media\(prefers-reduced-motion:no-preference\)\{\.view-panel\{animation:sc-open \.18s ease\}\}\n@keyframes sc-open\{from\{opacity:\.35;transform:translateY\(4px\)\}\}\n/);
  assert.equal([...screens.matchAll(/animation/g)].length,2);assert.equal([...screens.matchAll(/@keyframes/g)].length,1);assert.equal(/transition/.test(screens),false);assert.equal(/animation|transition|@keyframes/.test(css),false,'the design system itself moves nothing');
  // The stroke under a score is there at rest, unseen, out of the flow and out of reach.
  assert.match(screens,/\n\.sc-score,\.pk-side>span\{position:relative\}\n\.sc-score::after,\.pk-side>span::after\{content:"";position:absolute;left:0;right:0;bottom:-3px;height:3px;background:var\(--pc-accent\);opacity:0;transform-origin:0 50%;pointer-events:none\}\n/);
  // A page to try it on: elements that keep what was asked of them.
  const made=[],world=({reduce=false,hidden=false,pseudo=true}={})=>{
    const view={innerHeight:800,matchMedia:query=>({matches:/reduce\)/.test(query)?reduce:false})},doc={hidden,visibilityState:hidden?'hidden':'visible',defaultView:view};
    const node=(top,{left=16,width=380,height=60,animate=true}={})=>{const n={ownerDocument:doc,isConnected:true,box:{left,top,width,height},measured:0,getBoundingClientRect(){n.measured++;return{left:n.box.left,top:n.box.top,width:n.box.width,height:n.box.height,bottom:n.box.top+n.box.height}}};
      if(animate)n.animate=(frames,options)=>{const a={node:n,frames,options,over:false,effect:{pseudoElement:pseudo?options.pseudoElement??null:null},cancel(){a.over=true}};made.push(a);return a};return n};
    return{node,doc}};
  // Welcome: an element that can be animated, on a page in sight, on a device that does not ask for less, in a draw that opens no screen.
  let w=world();const one=w.node(100);assert.equal(welcome(one),true);assert.equal(welcome(w.node(100,{animate:false})),false);assert.equal(welcome(null),false);assert.equal(hush(()=>welcome(one)),true===false);assert.equal(welcome(one),true,'and welcome again after it');
  assert.equal(welcome(world({reduce:true}).node(100)),false);assert.equal(welcome(world({hidden:true}).node(100)),false);assert.equal(welcome({animate(){},ownerDocument:{defaultView:{}}}),false,'a page that cannot say what the device wishes moves nothing');
  // A score: the number rolls in and the stroke is drawn under it; out of sight, or where less motion is wanted, nothing starts.
  made.length=0;assert(roll(one));assert.deepEqual(made.map(a=>[a.options.duration,a.options.pseudoElement??null,Object.keys(a.options).sort().join()]),[[350,null,'duration,easing'],[2400,'::after','duration,easing,pseudoElement']]);
  made.length=0;assert.equal(roll(w.node(900)),null);assert.equal(roll(w.node(100,{width:0})),null);assert.equal(roll(world({reduce:true}).node(100)),null);assert.equal(hush(()=>roll(one)),null);assert.equal(made.length,0);
  // A browser that cannot draw on ::after would stretch the number itself: that animation is ended at once, and the number still rolls.
  w=world({pseudo:false});made.length=0;assert(roll(w.node(100)));assert.deepEqual(made.map(a=>[a.options.duration,a.over]),[[350,false],[2400,true]]);
  // The same motion asked again ends the one that was running.
  w=world();made.length=0;const mark=w.node(100);play(mark,'settle');play(mark,'settle');assert.deepEqual(made.map(a=>a.over),[true,false]);assert.equal(play(mark,'spin'),null);
  // changed: the first drawing and the first of another week have nothing to move from; the same again is no change.
  const box={};assert.deepEqual([changed(box,'order','a|b','w13'),changed(box,'order','a|b','w13'),changed(box,'order','b|a','w13'),changed(box,'order','a|b','w14'),changed(box,'order','b|a','w14'),changed(box,'first','x','w14'),changed(box,'first','y','w14')],[false,false,true,false,true,false,true]);
  // Rows: first, last, invert, play. Two rows change places and travel; the one that stays and the one that was never drawn do not.
  w=world();made.length=0;const rows=[w.node(100),w.node(160),w.node(220),w.node(0,{width:0})];let land=takeoff(rows);assert.equal(typeof land,'function');rows[0].box.top=160;rows[1].box.top=100;rows[3].box={left:16,top:280,width:380,height:60};
  assert.equal(land(),2);assert.deepEqual(made.map(a=>[rows.indexOf(a.node),a.frames,a.options.duration]),[[0,[{transform:'translate(0px,-60px)'},{transform:'none'}],500],[1,[{transform:'translate(0px,60px)'},{transform:'none'}],500]]);
  // Only what is in sight before or after: a row that moves far below the window stays still, one that comes up into it travels, and a long list is not measured to its end.
  made.length=0;const far=[w.node(100),w.node(1000),w.node(1700),w.node(1760)];land=takeoff(far);assert.deepEqual(far.map(n=>n.measured),[1,1,1,0],'measured to two screens down and no further');far[0].box.top=1000;far[1].box.top=700;far[2].box.top=2400;assert.equal(land(),2);assert.deepEqual(made.map(a=>far.indexOf(a.node)),[0,1]);
  // A plate glides sideways only; a row that is gone is left alone.
  made.length=0;const plates=[w.node(100,{left:40,width:50}),w.node(134,{left:90,width:40})];land=takeoff(plates,'glide');plates[0].box.left=230.5;plates[0].box.top=134;plates[1].isConnected=false;assert.equal(land(),1);assert.deepEqual(made[0].frames,[{transform:'translate(-190.5px,0px)'},{transform:'none'}]);
  // Where motion is not welcome nothing is even measured, and nothing is started.
  for(const quiet of [world({reduce:true}),world({hidden:true})]){made.length=0;const still=[quiet.node(100),quiet.node(160)];assert.equal(takeoff(still),null);assert.deepEqual(still.map(n=>n.measured),[0,0]);assert.equal(made.length,0)}
  w=world();const hushedRows=[w.node(100)];assert.equal(hush(()=>takeoff(hushedRows)),null);assert.equal(hushedRows[0].measured,0);assert.equal(takeoff([]),null);assert.equal(inSight(w.node(-100)),false);assert.equal(inSight(w.node(799)),true);
  // Where each is used, and that a list is measured only once a place in it changed: Your four (parts.js), Every entry after a
  // score check and never after a search (field-board.js), What if's lanes, plates and rows after a tap (screen-whatif.js),
  // and a score on Home, Games and Picks. A screen that is opened is drawn inside hush.
  const parts=read('parts.js'),board=read('field-board.js'),whatif=read('screen-whatif.js');
  assert.match(parts,/\n  const land=reordered\?takeoff\(box\.children\):null\n/);assert.match(parts,/\n  land\?\.\(\)\n  if\(passed&&welcome\(box\)\)play\(/);assert.match(parts,/\n  if\(was!==''&&next!==''\)roll\(node\)\n/);assert.match(parts,/addEventListener\('poolcenter:viewchange',\(\)=>hush\(run\)\)/);assert.match(parts,/\n  hush\(run\)\n/);
  assert.match(board,/\n    const land=scored&&reordered\?takeoff\(list\.children\):null\n/);assert.match(board,/\n    if\(scored&&passed&&welcome\(list\)\)play\(nodes\.get\(model\.leaders\[0\]\?\.id\)\?\.children\[0\],'settle'\)\n/);assert.equal([...board.matchAll(/\bdraw\(true\)/g)].length,1,'only a new picture of the race');assert.match(board,/input\.oninput=filter\.onchange=\(\)=>draw\(\)\n/);
  assert.match(whatif,/const lands=\[spots\?takeoff\(rowsBox\.children\):null,spots\?takeoff\(\[\.\.\.rowsBox\.children\]\.map\(row=>row\.children\[3\]\),'glide'\):null,order\?takeoff\(fourBox\.children\):null\]/);assert.match(whatif,/hush\(\(\)=>made\?\.again\(\)\)/);assert.match(whatif,/if\(passed&&end\.lead\?\.gold&&welcome\(lanes\)\)play\(\$\('whatifLeadTag'\),'settle'\)/);
  assert.match(read('screen-picks.js'),/score\(away\.children\[1\],scored\?g\.awayScore:''\)/);
});
await check('focus is always visible, motion follows the device, the typefaces are served from this site, and controls keep a 44px target',()=>{
  assert.match(css,/:is\(a,button,summary,select,input,textarea,\[tabindex\]\):focus-visible\{outline:2px solid var\(--pc-focus\)!important;outline-offset:2px!important\}/);
  // The status line is one row at every width: the tag and the dates keep their width, the sentence takes the rest and wraps
  // inside it, so LIVE never stands alone and the dates never drop under it.
  assert.match(screens,/\n\.sc-line\{display:flex;align-items:baseline;gap:8px;min-height:44px;/);assert.match(screens,/\n\.sc-line-says\{flex:1 1 0;min-width:0\}\n\.sc-line-dates\{margin-left:auto;flex:none;/);assert.match(screens,/\n\.sc-tag\{display:inline-flex;align-items:center;flex:none;/);
  // The tiebreak line is laid out in pixels. Its box is still hidden when it is first measured, so its section's width is asked.
  assert.match(readFileSync(new URL('./screen-standings.js',import.meta.url),'utf8'),/\n    width=line\.clientWidth\|\|line\.parentNode\?\.clientWidth\|\|width\|\|328\n/);
  assert.match(css,/\n@media\(prefers-reduced-motion:reduce\)\{\*\{scroll-behavior:auto!important\}\}\n/);
  const faces=[...css.matchAll(/@font-face\{([^}]*)\}/g)].map(m=>m[1]);
  assert.equal(faces.length,2,'the gothic and the text face; the italic went with the old Field Report');assert.equal(/Gelasio|--pc-serif/.test(css+screens+page),false);for(const face of faces){assert.match(face,/src:url\("assets\/fonts\/[a-z0-9-]+\.woff2"\) format\("woff2"\)/);assert.match(face,/font-display:swap/)}
  assert.equal(/https?:\/\//.test(css.replace(/http:\/\/www\.w3\.org\/2000\/svg/g,'')),false,'the sheet asks no other site for anything');
  for(const rule of [/\n\.share-action\{[^}]*min-height:44px/,/\.week-select\{min-height:44px/,/\.studio-choice\{[^}]*min-height:44px/,/\.pc-status-action\{[^}]*min-height:44px/,/\.bottom-nav button\{[^}]*min-height:44px/])
    assert.match(css,rule,String(rule));
  // Everything the screens let be pressed is 44px tall: the nameplate, the week menu, a back link, a row, a text link, a button, a choice, a label of Customize.
  for(const selector of ['.sc-name','.sc-week','.sc-back','.sc-row','.sc-go','.sc-btn','.sc-seg button','.sc-custom-row label','.gm-refresh','.gm-toggle','.gm-row','.pk-game button','.cp-now','.cp-input','.cp-entry'])assert.match(screens,new RegExp('\\n'+selector.replace(/[.]/g,'\\.')+'\\{[^}]*min-height:4[48]px'),selector);
  assert.match(screens,/\n\.sc-x\{[^}]*width:44px;height:44px;/);assert.match(screens,/\n\.sc-week:has\(\.sc-week-select:focus-visible\)\{outline:2px solid var\(--pc-focus\);outline-offset:2px\}\n@supports not selector\(:has\(a\)\)\{\.sc-week:focus-within\{outline:2px solid var\(--pc-focus\);outline-offset:2px\}\}\n/,'the week menu shows the focus its hidden select has, for a keyboard and not after a touch; a browser without :has keeps the old ring');
  assert.match(screens,/\n\.sc-week-select\{position:absolute;inset:0;width:100%;height:100%;[^}]*opacity:0;font-size:16px;/,'the real select covers its label, so a tap opens the phone\'s own list (and 16px keeps a phone from zooming)');
  assert.match(css,/\.pc-skip:focus\{top:8px\}/);assert.match(css,/@media print\{/);
});
await check('what the keyboard brings into sight stops above the tabs at the foot of the screen, and only where the tabs are there',()=>{
  // The tabs' own height (58px with their rule, and the safe area) and, over it, a field's own edge (Safari brings the words of a
  // search into sight, and its box is 14px more) and a focus ring (4px); from 1024px they are part of the head.
  const padding=[...screens.matchAll(/^html\{scroll-padding-bottom:calc\((\d+)px \+ env\(safe-area-inset-bottom\)\)\}$/gm)],tabs=/\.bottom-nav\{left:0;[^}]*height:calc\((\d+)px \+ env\(safe-area-inset-bottom\)\)/.exec(css);
  assert.equal(padding.length,1);assert(tabs&&Number(padding[0][1])>=Number(tabs[1])+14+4,'the tabs, the edge of a field and a focus ring');
  assert.match(screens,/@media\(min-width:1024px\)\{[^@]*\n  html\{scroll-padding-bottom:0\}/);assert.equal([...(css+screens).matchAll(/scroll-padding/g)].length,3,'and nowhere else but at the top');
  // Going backwards the same field stops clear of the top edge of the screen, and of the notch, with its own edge and the ring.
  const above=/^html\{scroll-padding-top:calc\((\d+)px \+ env\(safe-area-inset-top\)\)\}$/m.exec(screens);assert(above&&Number(above[1])>=14+4,'the edge of a field and a focus ring');assert.match(css,/@media\(min-width:1024px\)\{[\s\S]*?\.bottom-nav\{position:absolute;top:9px;bottom:auto/);
});
await check('the page’s own words say LIVE only of a game being played: the feed is about scores, the Standings title starts plain and the status line never calls the feed live',()=>{
  // Static copy: no line of the page calls anything live before the scene says a game is being played. The two LIVE marks
  // (the status line's, and the one beside Games' "On now") are out of the page (hidden) until then, and the status line
  // starts with the plain fact that the week is loading.
  assert.equal([...page.matchAll(/>\s*Live\s*</gi)].length,2,'two LIVE marks in the page');assert.match(page,/<span class="sc-tag" id="liveMark" hidden>Live<\/span>/);assert.match(page,/<span class="sc-tag" id="gamesLive" hidden>Live<\/span>/);
  assert.match(readFileSync(new URL('./screen-games.js',import.meta.url),'utf8'),/show\(\$\('gamesLive'\),plan\.live\)/,'Games shows its own only while its plan says a game is live with current scores');
  assert.equal(/Live scores|Live Standings|LIVE\b/.test(page.replace(/<title>[^<]*<\/title>/,'')),false,'no static line calls the scores or the standings live');
  assert.match(readFileSync(new URL('./shell.js',import.meta.url),'utf8'),/show\(\$\('liveMark'\),s\.mark\)/,'only the scene shows it');
  // The status line (app-status.js) says what it did: the scores are not arriving.
  const feed=pageStatus({season:{ready:true},pickem:{ready:true,feed:{failed:true}}});
  assert.equal(feed.text,'Scores are not reaching this page. Standings show the last verified results until they do.');assert.doesNotMatch(feed.text,/\blive\b/i);
});
await check('the page loads the design system last, preloads its typefaces, applies a saved theme before the first paint, and carries the shell’s landmarks',()=>{
  const sheet=page.indexOf('<link rel="stylesheet" href="pool-center.css?v=4">'),lastOther=Math.max(...[...page.matchAll(/<link rel="stylesheet" href="(?!pool-center)[^"]+">/g)].map(m=>m.index));
  assert(sheet>lastOther&&sheet>page.indexOf('</style>'),'pool-center.css is the last stylesheet, after the page’s own style block');
  for(const face of ['league-gothic','public-sans'])assert.equal(page.split(`<link rel="preload" href="assets/fonts/${face}.woff2" as="font" type="font/woff2" crossorigin>`).length,2,`${face} is preloaded`);
  assert.equal(page.includes('gelasio-italic.woff2'),false,'the italic is not preloaded: it is used under the fold');
  const inline=/<script>(try\{var t=localStorage\.getItem\("([^"]+)"\);if\(t==="light"\|\|t==="dark"\)document\.documentElement\.setAttribute\("data-theme",t\)\}catch\(e\)\{\})<\/script>/.exec(page);
  assert(inline,'one line applies a saved theme');assert.equal(inline[2],STORAGE_KEY,'it reads the key theme.js writes');assert(inline.index<page.indexOf('<body'),'before the body is parsed');
  assert.equal(page.split('<meta name="theme-color" content="#F3EFE6" media="(prefers-color-scheme: light)">').length,2);assert.equal(page.split('<meta name="theme-color" content="#13110E" media="(prefers-color-scheme: dark)">').length,2);
  assert.match(page,/<body data-survivor-archived="true" data-pool-state="loading">\n<a class="pc-skip" href="#main">Skip to content<\/a>/);assert.equal(page.split('id="main"').length,2);
  assert.match(page,/<div class="pc-status" id="appStatus" role="status" aria-live="polite" hidden><\/div>/);
  const choices=[...page.matchAll(/<button type="button" data-theme-choice="(\w+)" aria-pressed="(true|false)">(\w+)<\/button>/g)].map(m=>[m[1],m[2],m[3]]);
  assert.deepEqual(choices,[['system','true','System'],['light','false','Light'],['dark','false','Dark']]);assert.equal(page.split('data-theme-choice=').length,4,'one appearance control');
  assert.deepEqual([...page.matchAll(/<nav class="bottom-nav sc-tabs" id="tabs" tabindex="-1" aria-label="Primary">([\s\S]*?)<\/nav>/g)].length,1,'one navigation');
  assert(page.indexOf('<link rel="stylesheet" href="screens.css?v=2">')>page.indexOf('<link rel="stylesheet" href="field-board.css?v=3">')&&page.indexOf('<link rel="stylesheet" href="screens.css?v=2">')<sheet,'the screens\' sheet loads after the board\'s and before the design system');
  // On a desktop the tabs are drawn at the top but come last in the page, so a second skip link reaches them at once.
  assert.match(page,/<a class="pc-skip" href="#main">Skip to content<\/a>\n<a class="pc-skip" href="#tabs">Skip to the tabs<\/a>\n/);
  assert.deepEqual([...page.matchAll(/<button type="button" data-view-target="(\w+)"(?: aria-current="page")?><span>(\w+)<\/span><\/button>/g)].map(m=>[m[1],m[2]]),[['home','Home'],['standings','Standings'],['games','Games'],['picks','Picks'],['more','More']]);
  assert.equal(/league-shield|hero-nfl-shield|teamlogos\/leagues/.test(page),false,'the page no longer requests a league mark');
  for(const module of ['theme.js?v=1','app-status.js?v=3','insights.js?v=2','shell.js?v=2','screen-home.js?v=2','screen-standings.js?v=2','screen-more.js?v=2'])assert.equal(page.split(`<script type="module" src="${module}"></script>`).length,2,module);
});

assert.equal(failures.length,0,`App shell regressions failed (${failures.length}):\n  ${failures.join('\n  ')}\n`);
console.log('App shell regressions passed: appearance choice, storage and cross-tab behaviour; the page status line and its recovery actions; both themes’ tokens, AA contrast on every surface, the colours as the page resolves them from every stylesheet it loads (one source, the full-field gold and ring, a neutral accent, the status dot), the share cards’ inks, the 11px floor, no pills, glows or blurs, visible focus, reduced motion, self-hosted typefaces, 44px targets, and the page’s shell contract');
