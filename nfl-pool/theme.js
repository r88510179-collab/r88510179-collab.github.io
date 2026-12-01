// Pool Center appearance: System (the device's own light or dark setting), Light or Dark, chosen under Appearance in the menu
// and remembered in this browser only. One line in index.html applies a saved choice before the first paint, so the page
// never flashes the other theme; this module runs the control and keeps the browser's theme colour, the control's pressed
// state and other open tabs in step. It reads and writes one storage key and nothing else, and a browser that refuses
// storage still switches themes for the page it is on.
export const STORAGE_KEY='poolcenter.theme';
export const CHOICES=Object.freeze(['system','light','dark']);
// The page background of each theme (pool-center.css --pc-bg), for the browser's own chrome.
export const THEME_COLORS=Object.freeze({light:'#F3EFE6',dark:'#13110E'});
export const normalizeChoice=value=>value==='light'||value==='dark'?value:'system';
export function readChoice(storage){
  try{return normalizeChoice((storage??globalThis.localStorage)?.getItem(STORAGE_KEY))}catch{return'system'}
}
// System is the absence of a choice, so it removes the key rather than storing a third value.
export function writeChoice(choice,storage){
  try{
    const s=storage??globalThis.localStorage;if(!s)return false;
    if(normalizeChoice(choice)==='system')s.removeItem(STORAGE_KEY);else s.setItem(STORAGE_KEY,choice);
    return true;
  }catch{return false}
}
// The theme on screen: the choice, or the device's setting when the choice is System.
export const resolvedTheme=(choice,prefersDark)=>normalizeChoice(choice)==='system'?(prefersDark?'dark':'light'):choice;
export function applyChoice(doc,choice){
  const value=normalizeChoice(choice),root=doc.documentElement;
  if(value==='system')root.removeAttribute('data-theme');else root.setAttribute('data-theme',value);
  // Each theme-color tag answers one device setting; a forced theme gives both the same colour.
  for(const meta of doc.querySelectorAll('meta[name="theme-color"]')){
    const own=/dark/.test(meta.getAttribute('media')||'')?'dark':'light';
    meta.setAttribute('content',THEME_COLORS[value==='system'?own:value]);
  }
  for(const button of doc.querySelectorAll('[data-theme-choice]'))button.setAttribute('aria-pressed',String(button.dataset.themeChoice===value));
  return value;
}
export function boot(doc=document,win=globalThis){
  let choice=applyChoice(doc,readChoice());
  const set=next=>{choice=applyChoice(doc,next);writeChoice(choice);doc.dispatchEvent(new CustomEvent('poolcenter:theme',{detail:{choice}}))};
  for(const button of doc.querySelectorAll('[data-theme-choice]'))button.addEventListener('click',()=>set(button.dataset.themeChoice));
  // Another tab changed it: follow, without writing it back.
  win.addEventListener?.('storage',event=>{if(event.key===STORAGE_KEY||event.key===null)choice=applyChoice(doc,readChoice())});
  return{get choice(){return choice},set};
}
if(typeof document!=='undefined'&&typeof document.querySelectorAll==='function'&&document.documentElement)boot();
