// Customize Home: which sections Home shows, and in what order. Presentation only: it moves and hides the sections that
// index.html holds in #dashSections and never reads, fetches or changes pool data. The choice is saved in this browser only,
// under the key the earlier Homes used. Those had other sections, or had them all on: a layout saved then carries an older
// number, so it reads as the default one here and never breaks the page. The field is always shown. Your four as a list, who to root for in full and what's next are off until somebody
// turns them on: the field says the same at a glance, and Standings and Games have the rest.
export const STORAGE_KEY='poolcenter.home.dashboard.v2';
export const PREFERENCES_VERSION=3;
export const SECTIONS=Object.freeze([
  Object.freeze({id:'race',title:'The field',required:true,off:false}),
  Object.freeze({id:'four',title:'Your four as a list',required:false,off:true}),
  Object.freeze({id:'root',title:'Who to root for',required:false,off:true}),
  Object.freeze({id:'next',title:'What’s next',required:false,off:true}),
  Object.freeze({id:'rows',title:'Season, Alerts and Survivor',required:false,off:false})
]);
const SECTION_IDS=SECTIONS.map(s=>s.id),REQUIRED=new Set(SECTIONS.filter(s=>s.required).map(s=>s.id)),OFF=SECTIONS.filter(s=>s.off).map(s=>s.id);

export function defaultPreferences(){return{version:PREFERENCES_VERSION,order:SECTION_IDS.slice(),hidden:OFF.slice()}}
// Anything stored is untrusted: only known sections, each once; a section the stored order lacks is added in its usual place
// after the ones it has; a required section is never hidden.
export function normalizePreferences(raw){
  const d=defaultPreferences();
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||raw.version!==PREFERENCES_VERSION)return d;
  const known=new Set(SECTION_IDS),list=v=>Array.isArray(v)?[...new Set(v.filter(x=>typeof x==='string'&&known.has(x)))]:[];
  const order=list(raw.order);
  return{version:PREFERENCES_VERSION,order:[...order,...d.order.filter(id=>!order.includes(id))],hidden:(Array.isArray(raw.hidden)?list(raw.hidden):d.hidden).filter(id=>!REQUIRED.has(id))};
}
export function readPreferences(storage){
  try{const raw=(storage??globalThis.localStorage)?.getItem(STORAGE_KEY);return raw==null?defaultPreferences():normalizePreferences(JSON.parse(raw))}
  catch{return defaultPreferences()}
}
export function writePreferences(prefs,storage){
  try{const s=storage??globalThis.localStorage;if(!s)return false;s.setItem(STORAGE_KEY,JSON.stringify(prefs));return true}catch{return false}
}
export const isDefault=prefs=>prefs.order.join()===SECTION_IDS.join()&&prefs.hidden.slice().sort().join()===OFF.slice().sort().join();

function el(tag,props={},...children){
  const node=document.createElement(tag);
  for(const [key,value] of Object.entries(props)){
    if(key==='class')node.className=value;else if(key==='text')node.textContent=value;
    else if(key==='hidden'||key==='disabled'||key==='checked')node[key]=value;else node.setAttribute(key,value);
  }
  for(const child of children)node.appendChild(child);
  return node;
}
export function boot(){
  const root=document.getElementById('dashSections'),dialog=document.getElementById('dashPanel');
  if(!root)return null;
  const sections=new Map();
  for(const node of root.querySelectorAll('[data-dash-section]'))if(SECTION_IDS.includes(node.dataset.dashSection))sections.set(node.dataset.dashSection,node);
  let prefs=readPreferences(),saved=true;
  const renderStorageNote=()=>{const note=document.getElementById('dashPanelStorage');if(note){note.hidden=saved;note.textContent=saved?'':'This could not be saved in this browser, so it holds for this visit only.'}};
  const persist=()=>{saved=writePreferences(prefs);renderStorageNote()};
  // A section is hidden with a mark of this module's own, not the hidden attribute: a screen may hide a section's parts for
  // reasons of its own, and neither undoes the other.
  function applyLayout(){
    for(const id of prefs.order){const node=sections.get(id);if(node&&node!==root.lastElementChild)root.appendChild(node)}
    for(const [id,node] of sections){const off=prefs.hidden.includes(id);if(off)node.setAttribute('data-dash-off','');else node.removeAttribute('data-dash-off')}
  }
  function setHidden(id,hidden){
    if(REQUIRED.has(id))return;
    const set=new Set(prefs.hidden);if(hidden)set.add(id);else set.delete(id);
    prefs={...prefs,hidden:SECTION_IDS.filter(x=>set.has(x))};persist();applyLayout();
  }
  function move(id,dir){
    const order=prefs.order.slice(),i=order.indexOf(id),j=dir==='up'?i-1:i+1;
    if(i<0||j<0||j>=order.length)return;
    [order[i],order[j]]=[order[j],order[i]];prefs={...prefs,order};persist();applyLayout();renderPanel();
    const same=dialog?.querySelector(`[data-dash-move="${id}"][data-dash-dir="${dir}"]`),other=dialog?.querySelector(`[data-dash-move="${id}"][data-dash-dir="${dir==='up'?'down':'up'}"]`);
    (same&&!same.disabled?same:other)?.focus?.();
  }
  function restoreDefaults(){prefs=defaultPreferences();persist();applyLayout();renderPanel()}
  function renderPanel(){
    const list=document.getElementById('dashPanelList');if(!list)return;
    list.replaceChildren();
    prefs.order.forEach((id,index)=>{
      const meta=SECTIONS.find(s=>s.id===id),row=el('div',{class:'sc-custom-row','data-dash-row':id});
      const show=el('input',{type:'checkbox',id:`dashShow-${id}`,'data-dash-show':id,checked:!prefs.hidden.includes(id),disabled:REQUIRED.has(id)});
      show.addEventListener('change',()=>setHidden(id,!show.checked));
      const label=el('label',{for:`dashShow-${id}`,text:meta.title+(REQUIRED.has(id)?' (always shown)':'')});
      const up=el('button',{type:'button',class:'sc-btn','data-dash-move':id,'data-dash-dir':'up','aria-label':`Move ${meta.title} up`,text:'▲',disabled:index===0});
      const down=el('button',{type:'button',class:'sc-btn','data-dash-move':id,'data-dash-dir':'down','aria-label':`Move ${meta.title} down`,text:'▼',disabled:index===prefs.order.length-1});
      up.addEventListener('click',()=>move(id,'up'));down.addEventListener('click',()=>move(id,'down'));
      row.append(show,label,up,down);
      list.appendChild(row);
    });
    renderStorageNote();
  }
  function openPanel(opener){
    if(!dialog)return;
    renderPanel();
    if(!dialog.open){if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','')}
    dialog.querySelector('[data-dash-show]:not([disabled])')?.focus?.();
    dialog.addEventListener('close',()=>opener?.focus?.(),{once:true});
  }
  function closePanel(){if(!dialog)return;if(typeof dialog.close==='function'&&dialog.open)dialog.close();else dialog.removeAttribute('open')}
  for(const button of document.querySelectorAll('[data-dash-customize]'))button.addEventListener('click',()=>openPanel(button));
  if(dialog){
    for(const button of dialog.querySelectorAll('[data-dash-close]'))button.addEventListener('click',closePanel);
    for(const button of dialog.querySelectorAll('[data-dash-reset]'))button.addEventListener('click',restoreDefaults);
    dialog.addEventListener('click',event=>{if(event.target===dialog)closePanel()});
  }
  applyLayout();
  return{get preferences(){return prefs},sections,setHidden,move,restoreDefaults,openPanel,closePanel};
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function'&&document.getElementById('dashSections'))boot();
