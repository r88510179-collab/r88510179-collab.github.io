// Customize Home regressions. home-dashboard.js's pure parts directly (the choice, what is accepted from storage, a layout
// saved by the earlier Home), and its page part on a small stand-in for the page that holds the sections index.html really
// ships (their ids are read from the page, so the markup the module needs is the markup the page has).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {STORAGE_KEY,PREFERENCES_VERSION,SECTIONS,defaultPreferences,normalizePreferences,readPreferences,writePreferences,isDefault,boot} from './home-dashboard.js';

const failures=[];
const check=async(name,fn)=>{try{await fn()}catch(error){failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
const index=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const HOME=index.slice(index.indexOf('<section class="view-panel" data-view-panel="home">'),index.indexOf('<section class="view-panel" data-view-panel="standings"'));
const IDS=['race','four','root','next','rows'],OFF=['four','root','next'];
const memory=(initial={})=>{const store=new Map(Object.entries(initial)),writes=[];return{store,writes,getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{writes.push([k,v]);store.set(k,String(v))}}};

await check('Home has five sections, the field always shown, three lists that wait to be turned on, and the page ships exactly those',()=>{
  assert.deepEqual(SECTIONS.map(s=>s.id),IDS);assert.deepEqual(SECTIONS.filter(s=>s.required).map(s=>s.id),['race']);
  assert.deepEqual(SECTIONS.map(s=>s.title),['The field','Your four as a list','Who to root for','What’s next','Season, Alerts and Survivor']);assert.deepEqual(SECTIONS.filter(s=>s.off).map(s=>s.id),OFF);
  assert.match(HOME,/<div class="sc-home" id="dashSections">/);
  assert.deepEqual([...HOME.matchAll(/data-dash-section="([a-z]+)"/g)].map(m=>m[1]),IDS,'the page holds each section once, in the default order');
  // The old Home's sections are gone from the page, and so is everything that folded, summarised or set a density.
  for(const gone of ['data-dash-toggle','data-dash-summary','dashPresetList','dashDensity','data-dash-section="overview"','dash-share-menu'])assert.equal(index.includes(gone),false,gone);
  // Customize is reached from More, and its sheet is not inside any one screen.
  assert.match(index,/<button type="button" class="sc-row" data-dash-customize aria-haspopup="dialog"><span class="sc-row-main"><b>Customize Home<\/b><small>Choose what Home shows, and in what order<\/small>/);
  assert.equal(index.split('data-dash-customize').length,2,'one way in');
  const dialog=index.slice(index.indexOf('<dialog class="sc-dialog" id="dashPanel"'));assert(index.indexOf('<dialog class="sc-dialog" id="dashPanel"')>index.indexOf('</main>'),'the sheet stands outside the screens');
  for(const part of ['id="dashPanelTitle">Customize Home<','id="dashPanelList"','id="dashPanelStorage" hidden','data-dash-reset','data-dash-close aria-label="Close"'])assert(dialog.includes(part),part);
});
await check('the choice is the order and what is hidden; anything stored is untrusted and only known sections are kept',()=>{
  assert.equal(STORAGE_KEY,'poolcenter.home.dashboard.v2');assert.equal(PREFERENCES_VERSION,3);
  assert.deepEqual(defaultPreferences(),{version:3,order:IDS,hidden:OFF});assert.equal(isDefault(defaultPreferences()),true);
  for(const bad of [null,undefined,7,'x',[],{},{version:1,order:IDS},{version:2,order:IDS,hidden:[]},{version:4,order:IDS}])assert.deepEqual(normalizePreferences(bad),defaultPreferences(),JSON.stringify(bad));
  assert.deepEqual(normalizePreferences({version:3,order:['next','four'],hidden:['rows']}),{version:3,order:['next','four','race','root','rows'],hidden:['rows']},'a section the stored order lacks is added after the ones it has');
  assert.deepEqual(normalizePreferences({version:3,order:['next','next',5,null,'nope','race'],hidden:['race','nope','four','four']}),{version:3,order:['next','race','four','root','rows'],hidden:['four']},'unknown and repeated names are dropped, and the field is never hidden');
  assert.deepEqual(normalizePreferences({version:3,order:'race',hidden:{}}),defaultPreferences());
  assert.equal(isDefault(normalizePreferences({version:3,order:['four','race'],hidden:OFF})),false);
  assert.equal(isDefault({version:3,order:IDS,hidden:['next','root','four']}),true,'the same choice in another order is the same choice');assert.equal(isDefault({version:3,order:IDS,hidden:[]}),false,'everything turned on is a choice of its own');
});
await check('a layout saved by the earlier Home never breaks the page: its sections are unknown here, so it reads as the default',()=>{
  const old={version:2,order:['overview','games','scenarios','standings','alerts','survivor','pulse','insights'],hidden:['survivor','pulse'],collapsed:['alerts','insights'],density:'detailed'};
  assert.deepEqual(normalizePreferences(old),defaultPreferences());
  assert.deepEqual(readPreferences(memory({[STORAGE_KEY]:JSON.stringify(old)})),defaultPreferences());
  // Nor does anything else that may be under the key, or a browser that refuses storage.
  for(const raw of ['{','null','"x"','[1]','{"version":2,"order":[{"a":1}],"hidden":"race"}'])assert.deepEqual(readPreferences(memory({[STORAGE_KEY]:raw})),defaultPreferences(),raw);
  assert.deepEqual(readPreferences({getItem(){throw new Error('denied')}}),defaultPreferences());assert.deepEqual(readPreferences(memory()),defaultPreferences());
  const s=memory({other:'keep'});assert.equal(writePreferences({version:3,order:IDS,hidden:['next']},s),true);
  assert.deepEqual(JSON.parse(s.store.get(STORAGE_KEY)),{version:3,order:IDS,hidden:['next']});assert.equal(s.store.get('other'),'keep');assert.deepEqual(s.writes.map(w=>w[0]),[STORAGE_KEY],'one key and no other');
  assert.equal(writePreferences(defaultPreferences(),{setItem(){throw new Error('quota')}}),false);
});

// ---- The page part, on a stand-in for the page.
function page(saved){
  const el=(tag,attrs={})=>{
    const node={tag,attrs:{...attrs},children:[],parent:null,listeners:{},hidden:false,disabled:false,checked:false,className:'',textContent:'',open:false,dataset:{},
      setAttribute(k,v){this.attrs[k]=String(v);if(k.startsWith('data-'))this.dataset[k.slice(5).replace(/-(\w)/g,(_,c)=>c.toUpperCase())]=String(v)},removeAttribute(k){delete this.attrs[k]},getAttribute(k){return this.attrs[k]??null},hasAttribute(k){return k in this.attrs},
      appendChild(child){if(child.parent)child.parent.children.splice(child.parent.children.indexOf(child),1);child.parent=this;this.children.push(child);return child},append(...kids){for(const k of kids)this.appendChild(k)},replaceChildren(){for(const c of this.children)c.parent=null;this.children=[]},
      get lastElementChild(){return this.children.at(-1)??null},addEventListener(type,fn){(this.listeners[type]||=[]).push(fn)},fire(type,event={}){for(const fn of this.listeners[type]||[])fn({target:this,...event})},click(){this.fire('click')},focus(){doc.activeElement=this},
      all(test,out=[]){for(const c of this.children){if(test(c))out.push(c);c.all(test,out)}return out},
      querySelector(sel){return this.querySelectorAll(sel)[0]??null},
      querySelectorAll(sel){
        const parts=[...sel.matchAll(/\[([a-z-]+)(?:="([^"]*)")?\]/g)].map(m=>[m[1],m[2]]),not=/:not\(\[disabled\]\)/.test(sel);
        return this.all(n=>parts.filter(([k])=>k!=='disabled').every(([k,v])=>k in n.attrs&&(v===undefined||n.attrs[k]===v))&&(!not||!n.disabled));
      },showModal(){this.open=true},close(){this.open=false;this.fire('close')}};
    for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
    return node;
  };
  const body=el('body'),root=el('div',{id:'dashSections'}),dialog=el('dialog',{id:'dashPanel'}),list=el('div',{id:'dashPanelList'}),note=el('p',{id:'dashPanelStorage'}),customize=el('button',{'data-dash-customize':''}),done=el('button',{'data-dash-close':''}),reset=el('button',{'data-dash-reset':''});
  for(const id of IDS)root.appendChild(el('section',{'data-dash-section':id}));
  dialog.append(list,note,done,reset);body.append(root,customize,dialog);
  const byId={dashSections:root,dashPanel:dialog,dashPanelList:list,dashPanelStorage:note};
  const doc={activeElement:null,getElementById:id=>byId[id]??null,querySelectorAll:sel=>body.querySelectorAll(sel),createElement:tag=>el(tag)};
  const storage=saved===false?{getItem(){return null},setItem(){throw new Error('quota')}}:memory(saved?{[STORAGE_KEY]:JSON.stringify(saved)}:{});
  globalThis.document=doc;globalThis.localStorage=storage;
  const api=boot();
  return{api,doc,root,dialog,list,note,customize,done,reset,storage,order:()=>root.children.map(n=>n.dataset.dashSection),off:()=>root.children.filter(n=>n.hasAttribute('data-dash-off')).map(n=>n.dataset.dashSection),
    rows:()=>list.children.map(r=>[r.dataset.dashRow,r.children[0].checked,r.children[0].disabled,r.children[1].textContent,r.children[2].disabled,r.children[3].disabled])};
}
await check('the page starts in the saved order with the hidden sections out of sight, and reading the choice writes nothing',()=>{
  const p=page({version:3,order:['four','race','next'],hidden:['next','race']});
  assert.deepEqual([p.order(),p.off()],[['four','race','next','root','rows'],['next']]);assert.deepEqual(p.storage.writes,[]);
  const fresh=page();assert.deepEqual([fresh.order(),fresh.off(),fresh.storage.writes],[IDS,OFF,[]]);
  // A section is hidden with this module's own mark, never the hidden attribute a screen may use for its own reasons.
  assert.equal(p.root.children.some(n=>n.hidden),false);
});
await check('Customize opens from its row, lists every section with a box and two arrows, and each change is on Home at once and saved',()=>{
  const p=page();
  p.customize.click();assert.equal(p.dialog.open,true);
  assert.deepEqual(p.rows(),[['race',true,true,'The field (always shown)',true,false],['four',false,false,'Your four as a list',false,false],['root',false,false,'Who to root for',false,false],['next',false,false,'What’s next',false,false],['rows',true,false,'Season, Alerts and Survivor',false,true]]);
  assert.deepEqual(p.list.children[1].children.slice(2).map(b=>b.attrs['aria-label']),['Move Your four as a list up','Move Your four as a list down']);
  assert.equal(p.doc.activeElement,p.list.children[1].children[0],'focus goes to the first box that can be changed');
  // Turn one on, and off again.
  const box=p.list.children[2].children[0];box.checked=true;box.fire('change');
  assert.deepEqual([p.off(),JSON.parse(p.storage.store.get(STORAGE_KEY)).hidden],[['four','next'],['four','next']]);
  box.checked=false;box.fire('change');assert.deepEqual([p.off(),JSON.parse(p.storage.store.get(STORAGE_KEY)).hidden],[OFF,OFF]);
  for(const i of [1,3]){const other=p.list.children[i].children[0];other.checked=true;other.fire('change')}assert.deepEqual(p.off(),['root']);
  // Move one up, twice: the page follows, the arrows at the ends are off, and focus stays on the control that was used.
  p.list.children[3].children[2].click();assert.deepEqual(p.order(),['race','four','next','root','rows']);
  assert.equal(p.doc.activeElement.attrs['data-dash-move']+p.doc.activeElement.attrs['data-dash-dir'],'nextup');
  p.list.children[2].children[2].click();p.list.children[1].children[2].click();assert.deepEqual(p.order(),['next','race','four','root','rows']);
  assert.equal(p.doc.activeElement.attrs['data-dash-dir'],'down','at the top the other arrow takes the focus');
  assert.deepEqual(JSON.parse(p.storage.store.get(STORAGE_KEY)),{version:3,order:['next','race','four','root','rows'],hidden:['root']});
  assert.deepEqual(p.api.preferences,{version:3,order:['next','race','four','root','rows'],hidden:['root']});
  // The field cannot be hidden by any route.
  p.api.setHidden('race',true);assert.deepEqual(p.off(),['root']);
  // Put it back as it was.
  p.reset.click();assert.deepEqual([p.order(),p.off(),p.rows().map(r=>r[1])],[IDS,OFF,[true,false,false,false,true]]);
  // Done closes it and gives the focus back to the row it was opened from.
  p.done.click();assert.equal(p.dialog.open,false);assert.equal(p.doc.activeElement,p.customize);
  p.customize.click();p.dialog.fire('click',{target:p.dialog});assert.equal(p.dialog.open,false,'a press outside the sheet closes it');
});
await check('a browser that will not save still arranges the page, and says the choice holds for this visit only',()=>{
  const p=page(false);p.customize.click();
  assert.equal(p.note.hidden,true);
  p.list.children[1].children[3].click();assert.deepEqual(p.order(),['race','root','four','next','rows']);
  assert.deepEqual([p.note.hidden,p.note.textContent],[false,'This could not be saved in this browser, so it holds for this visit only.']);
});
delete globalThis.document;delete globalThis.localStorage;
if(failures.length)throw new assert.AssertionError({message:`Customize Home regressions failed (${failures.length}):\n  ${failures.join('\n  ')}`});
console.log('Customize Home regressions passed: five sections with the field always shown and three lists off until they are turned on, the page’s own section ids, untrusted storage, a layout of an earlier Home read as the default, order and visibility applied at once and saved under one key, focus kept, and a browser without storage.');
