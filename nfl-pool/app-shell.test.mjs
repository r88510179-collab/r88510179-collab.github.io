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
import {TOUR,STEPS,CHECK} from './field-track.js';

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
  assert.match(rule(board,'.ff-sub'),/^grid-column:2\/-1;display:flex;flex-wrap:wrap;justify-content:space-between;/);assert.equal(rule(board,'.ff-name'),'min-width:0;overflow-wrap:anywhere','a name is never cut: a long one goes on to a second line');assert.equal(/ellipsis/.test(board),false);
  // Your four: the football, the place, how far first is, the record. The place has the room that is left and may take two lines.
  assert.match(rule(screens,'.sc-four'),/^position:relative;display:grid;grid-template-columns:auto minmax\(0,1fr\) auto auto;/);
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
    // The end zone on Standings: the page's paper as ink on the board's gold, on the plain band and under its hatching, which is
    // black laid over the gold as thin as the sheet says. Both are text on a fill: 4.5:1.
    const mix=(top,under,alpha)=>'#'+[1,3,5].map(i=>Math.round(parseInt(top.slice(i,i+2),16)*alpha+parseInt(under.slice(i,i+2),16)*(1-alpha)).toString(16).padStart(2,'0')).join('');
    const zone=/\n\.sc-four\.is-zone\{[^}]*background:repeating-linear-gradient\(135deg,transparent 0 10px,rgba\(0,0,0,(\.\d+)\) 10px 20px\) var\(--ff-gold\);color:var\(--pc-bg\)\}/.exec(screens);assert(zone,'the end zone is the gold with a hatching over it, and its words are the paper');
    for(const band of [hex('ff-gold'),mix('#000000',hex('ff-gold'),Number(zone[1]))])assert(contrast(hex('pc-bg'),band)>=4.5,`${label}: the end zone's words ${hex('pc-bg')} on ${band} are ${contrast(hex('pc-bg'),band).toFixed(2)}:1; text needs 4.5:1`);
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
  // The screens: the mark on the nameplate, a tag (LIVE, a clock), a game being played in the week's
  // row of squares, and on Picks the line over the games being played and a pick whose side is in front right now (with its key).
  assert.deepEqual([...screens.matchAll(/([^{}]+)\{[^{}]*background:var\(--pc-accent\)[^{}]*\}/g)].map(m=>m[1].trim().split('\n').pop()).sort(),['.sc-name::before','.sc-squares i[data-state="live"]','.sc-tag','.pk-band.is-live td','.pk-pick[data-kind="ahead"],.pk-swatch[data-kind="ahead"]','.sc-score::after,.pk-side>span::after'].sort(),'the stroke under a score that just changed is the accent too: it is what is in progress');
  // Gold is first place in the pool and nothing else: the end zone and what lies in it, a gold tag, first place's tiebreak guess, the tour's small end zone, and gold ink.
  assert.deepEqual([...screens.matchAll(/([^{}]+)\{[^{}]*var\(--ff-gold\)[^{}]*\}/g)].map(m=>m[1].trim().split('\n').pop()).sort(),['.is-gold','.fb-mark.is-gold','.sc-four:is(.is-gold,.is-accent) :is(.sc-four-place,.sc-four-rec)','.sc-four.is-zone','.sc-tag.is-gold','.sc-tbg-cell.is-gold>:is(b,strong)','.sc-tour-zone'].sort());
  assert.equal(/var\(--pc-(?:loss|warn|hold)\)/.test(screens.replace(/\.sc-line\[data-tone="bad"\] #statusLine\{[^}]*\}/,'').replace(/\n[^{}\n]*\[data-(?:mark|kind)="wrong"\]\{color:var\(--pc-loss\)[^{}]*\}/g,'').replace(/^\.sa-(?:grid td\[data-kind="lost"\]>span:first-child|out em)\{[^}]*\}$/gm,'')),false,'red is only the status line saying the week is on hold, a wrong pick (its cross and, on Picks, its struck-out team), and in the Survivor archive a pick that lost and the word out over it');
  assert.match(rule('.share-action.primary'),/^background:var\(--pc-ink\);border-color:var\(--pc-ink\);color:var\(--pc-bg\)$/,'the primary action is ink');
  assert.match(rule('.section-kicker'),/^color:var\(--pc-ink-2\);/,'labels are ink, not the accent');
  assert.equal(/var\(--tc/.test(css),false,'no team colour outside a logo');assert.equal(/\.team-logo|\.badge\b/.test(css+screens),false,'the old scoreboard’s logos went with it: Games sets a team as its code');
  assert.match(css,/--pc-logo-blend:multiply;/);assert.equal(css.split('--pc-logo-blend:normal;').length-1,2,'and are left alone at night');
  // The name plates are gone: a name is a football (football.js), and neither sheet nor script has a plate left to draw.
  assert.equal(/sc-plate|sc-tb-/.test(screens+page+readFileSync(new URL('./field-board.css',import.meta.url),'utf8')),false);for(const name of ['parts.js','field-board.js','screen-standings.js','screen-whatif.js','screen-season.js','screen-picks.js','screen-games.js','screen-info.js','screen-how.js'])assert.equal(/sc-plate|\bplates?\(/.test(readFileSync(new URL('./'+name,import.meta.url),'utf8')),false,name);
  // The gothic is for headlines, team codes and big figures: every size it is set at is 18px or more.
  const gothic=[...css.matchAll(/font:400 (?:clamp\((\d+)px[^)]*\)|(\d+(?:\.\d+)?)px)\/[\d.]+ var\(--pc-display\)/g)].map(m=>Number(m[1]??m[2]));
  assert(gothic.length>=1,'the tab bar; the screens set their own gothic, held in their own tests');assert(Math.min(...gothic)>=18,`the gothic is never set under 18px (smallest ${Math.min(...gothic)}px)`);
  // The screens set it as the approved pictures do: plates and small labels down to 14px, never smaller.
  const plates=[...screens.matchAll(/font:400 (\d+(?:\.\d+)?)px\/[\d.]+ var\(--pc-display\)/g)].map(m=>Number(m[1]));assert(plates.length>10);
  // Under 16px the gothic is only the small capitals the pictures of the field have: what the end zone is (14px) and whose guess a tiebreak cell holds (13px).
  assert.deepEqual([...screens.matchAll(/\n([^{}\n]+)\{[^{}]*font:400 (\d+(?:\.\d+)?)px\/[\d.]+ var\(--pc-display\)/g)].filter(m=>Number(m[2])<16).map(m=>[m[1],Number(m[2])]),[['.sc-four.is-zone::before',14],['.sc-tbg-cell>b',13]]);assert.deepEqual([...screens.matchAll(/\{[^{}]*font-size:(\d+)px[^{}]*\}/g)].map(m=>Number(m[1])).filter(n=>n<11),[],'and nothing is set under 11px');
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
  // The old field line is gone from the page and from the sheet, and so is the race after it: the field stands there on Home.
  assert.equal(/\.fl-|\.field-line/.test(css),false,'no rule is left for a line nothing draws');assert.equal(/data-field-line|class="field-line"/.test(page),false)
  assert.match(css,/\n\.field-home\{min-width:0\}\n/);assert.equal(/race-home|homeRace/.test(css+screens+page),false)
  // Light or dark is chosen in place on More; Install is a row there that is out of the page until the browser offers it.
  assert.match(page,/<div class="sc-setting" role="group" aria-labelledby="pcThemeLabel"><b id="pcThemeLabel">Light or dark<\/b><div class="sc-seg"><button type="button" data-theme-choice="system" aria-pressed="true">System<\/button>/);
  assert.match(page,/<button type="button" class="sc-row" data-install-app hidden><span class="sc-row-main"><b>Install Pool Center<\/b>/);assert.match(screens,/\n\.sc-row\[hidden\]\{display:none\}\n/);
  // Every row of the win ladder shares its columns, so its bars share one scale.
  assert.match(screens,/\n\.sc-rung\{display:grid;grid-template-columns:30px minmax\(0,1fr\) 36px;/);assert.equal(/\.fr-|\.field-report|\.survivor-|\.rules-|\.status-pill|\.share-btn/.test(css+screens),false,'the rules of the old markup are gone from both sheets');
});
await check('the page keeps still while the week loads: Standings has the room of its end zone and four rows before they are drawn, and the loading line takes none; the race and its sheet are gone',()=>{
  const board=readFileSync(new URL('./field-board.css',import.meta.url),'utf8');
  const rule=selector=>{const at=board.indexOf(`\n${selector}{`);assert(at>=0,selector);return board.slice(at+selector.length+2,board.indexOf('}',at))};
  assert.match(css,/\nbody\[data-pool-state="loading"\] \.pc-status\{position:absolute;width:1px;height:1px;[^}]*clip-path:inset\(50%\)[^}]*\}\n/,'still announced, but it takes no room');
  // Everything hidden is out of the page by one rule marked important, so the ones that keep room while loading are marked too.
  // They name the loading state, so in every other state that one rule holds again.
  assert.match(readFileSync(new URL('./style.css',import.meta.url),'utf8'),/\n\[hidden\]\{display:none!important\}\n/);
  // The strip that stood over every page is gone, with its rules: first place is the field's end zone, on Home and on Standings.
  assert.equal(/overallLead|overallField/.test(page+board+css+screens+readFileSync(new URL('./field-board.js',import.meta.url),'utf8')+readFileSync(new URL('./weekly-field.js',import.meta.url),'utf8')),false);
  // While the week loads the list of the four on Standings is as tall as the end zone and four rows at 412px: a row is its
  // ball (84px long, 0.58 of that tall) and 21px with a hairline, the end zone 14px more with its 3px rule.
  const row=84*.58+21;assert.equal(Math.round(row+14+3+4*(row+1)),370);assert(screens.includes('\nbody[data-pool-state="loading"] #standFour:empty{display:block;min-height:370px}\n'));
  // The race of dots and plates is gone from Standings: no place for it on the page, no rule for it in the board's sheet, and
  // nothing of its drawing in the two scripts that made it.
  assert.equal(/standRace/.test(page.slice(page.indexOf('data-view-panel="standings"'),page.indexOf('data-view-panel="games"'))+board+screens),false);assert.equal(/\.rt[-\[.{ ]|\.race-home/.test(board),false);
  const track=readFileSync(new URL('./field-track.js',import.meta.url),'utf8'),drawn=readFileSync(new URL('./field-board.js',import.meta.url),'utf8');
  assert.equal(/raceTrack|trackLayout|tourShot|getContext|canvas|rt-/.test(track+drawn),false);assert.equal(/createElement|querySelector|\.style\b/.test(track),false,'field-track.js is words and numbers: it touches no page');
  // The board's sheet keeps the system's floor and manners: nothing under 11px, no pill, glow or blur, and a target is 44px.
  const sizes=[...board.matchAll(/font-size:([\d.]+)px|font:[^;{}]*?\s([\d.]+)px[\/ ]/g)].map(m=>Number(m[1]??m[2]));assert(sizes.length>=10);assert.equal(Math.min(...sizes),11);
  assert.equal(/999px|border-radius:\s*(?:[4-9]|[1-9]\d)px|border-radius:50%|blur\(|text-shadow|radial-gradient|overflow:hidden/.test(board),false,'and nothing in the list is cut');
  for(const selector of ['.ff-more','.ff-tools :is(input,select)'])assert.match(rule(selector),/min-height:44px/,selector);assert.match(rule('.ff-row'),/min-height:54px/);
  // A row's record is never broken at its dash.
  assert.match(rule('.ff-rec'),/;white-space:nowrap$/);
});
await check('the screens move in four small ways and no other: a score rolls in with a stroke under it, rows travel to their new places, a football glides to its new column, and what is in first place settles once; all by transform and opacity, once, only where motion is welcome and in sight, never when a screen is opened, and with no work when nothing changed',async()=>{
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
  assert.match(parts,/\n  const land=reordered\?takeoff\(box\.children\):null\n/);assert.match(parts,/\n  land\?\.\(\)\n[^\n]*\n  if\(passed&&welcome\(box\)\)play\(\[\.\.\.box\.children\]\.find\(row=>row\.classList\.contains\('is-zone'\)\)\?\.children\[0\],'settle'\)\n/,'what settles is the name or the ball in the end zone, never the band, which is as wide as the page');assert.match(parts,/\n  if\(was!==''&&next!==''\)roll\(node\)\n/);assert.match(parts,/addEventListener\('poolcenter:viewchange',\(\)=>hush\(run\)\)/);assert.match(parts,/\n  hush\(run\)\n/);
  assert.match(board,/\n    const land=scored&&reordered\?takeoff\(list\.children\):null\n/);assert.match(board,/\n    if\(scored&&passed&&welcome\(list\)\)play\(nodes\.get\(model\.leaders\[0\]\?\.id\)\?\.children\[0\],'settle'\)\n/);assert.equal([...board.matchAll(/\bdraw\(true\)/g)].length,1,'only a new picture of the pool');assert.match(board,/input\.oninput=filter\.onchange=\(\)=>draw\(\)\n/);
  assert.match(whatif,/const lands=\[spots\?takeoff\(rowsBox\.children\):null,spots\?takeoff\(\[\.\.\.rowsBox\.children\]\.map\(row=>row\.children\[3\]\),'glide'\):null,order\?takeoff\(fourBox\.children\):null\]/);assert.match(whatif,/hush\(\(\)=>made\?\.again\(\)\)/);assert.match(whatif,/if\(passed&&end\.lead\?\.gold&&welcome\(lanes\)\)play\(\$\('whatifLeadTag'\),'settle'\)/);
  assert.match(read('screen-picks.js'),/score\(away\.children\[1\],scored\?g\.awayScore:''\)/);
});
await check('focus is always visible, motion follows the device, the typefaces are served from this site, and controls keep a 44px target',()=>{
  assert.match(css,/:is\(a,button,summary,select,input,textarea,\[tabindex\]\):focus-visible\{outline:2px solid var\(--pc-focus\)!important;outline-offset:2px!important\}/);
  // The status line is one row at every width: the tag and the dates keep their width, the sentence takes the rest and wraps
  // inside it, so LIVE never stands alone and the dates never drop under it.
  assert.match(screens,/\n\.sc-line\{display:flex;align-items:baseline;gap:8px;min-height:44px;/);assert.match(screens,/\n\.sc-line-says\{flex:1 1 0;min-width:0\}\n\.sc-line-dates\{margin-left:auto;flex:none;/);assert.match(screens,/\n\.sc-tag\{display:inline-flex;align-items:center;flex:none;/);
  // The tiebreak's guesses stand side by side in the page's own flow: nothing of them is measured or placed in pixels.
  assert.equal(/clientWidth|getBoundingClientRect|resize/.test(readFileSync(new URL('./screen-standings.js',import.meta.url),'utf8')),false);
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
  const sheet=page.indexOf('<link rel="stylesheet" href="pool-center.css?v=5">'),lastOther=Math.max(...[...page.matchAll(/<link rel="stylesheet" href="(?!pool-center)[^"]+">/g)].map(m=>m.index));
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
  assert(page.indexOf('<link rel="stylesheet" href="screens.css?v=3">')>page.indexOf('<link rel="stylesheet" href="field-board.css?v=4">')&&page.indexOf('<link rel="stylesheet" href="screens.css?v=3">')<sheet,'the screens\' sheet loads after the board\'s and before the design system');
  // On a desktop the tabs are drawn at the top but come last in the page, so a second skip link reaches them at once.
  assert.match(page,/<a class="pc-skip" href="#main">Skip to content<\/a>\n<a class="pc-skip" href="#tabs">Skip to the tabs<\/a>\n/);
  assert.deepEqual([...page.matchAll(/<button type="button" data-view-target="(\w+)"(?: aria-current="page")?><span>(\w+)<\/span><\/button>/g)].map(m=>[m[1],m[2]]),[['home','Home'],['standings','Standings'],['games','Games'],['picks','Picks'],['more','More']]);
  assert.equal(/league-shield|hero-nfl-shield|teamlogos\/leagues/.test(page),false,'the page no longer requests a league mark');
  for(const module of ['theme.js?v=1','app-status.js?v=3','insights.js?v=2','shell.js?v=3','screen-home.js?v=3','screen-standings.js?v=3','screen-more.js?v=3'])assert.equal(page.split(`<script type="module" src="${module}"></script>`).length,2,module);
});

assert.equal(failures.length,0,`App shell regressions failed (${failures.length}):\n  ${failures.join('\n  ')}\n`);
console.log('App shell regressions passed: appearance choice, storage and cross-tab behaviour; the page status line and its recovery actions; both themes’ tokens, AA contrast on every surface, the colours as the page resolves them from every stylesheet it loads (one source, the full-field gold and ring, a neutral accent, the status dot), the share cards’ inks, the 11px floor, no pills, glows or blurs, visible focus, reduced motion, self-hosted typefaces, 44px targets, and the page’s shell contract');
