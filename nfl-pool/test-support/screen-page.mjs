// A page with the shell and the screens on it, for the screen suites. index.html as it ships is parsed into the small
// stand-in for a page (mini-dom.mjs); the shell and every screen module are loaded on it as the page loads them.
// const p=await page('whatif'); p.tell(scene) is weekly-field.js's poolcenter:scene; p.go(view) is the engine's setView as
// far as a screen can tell (the panels, <body>'s mark, the announcement). p.$(id), p.panel(view), p.seen(id) read it back;
// p.doc.work counts the changes made to the page, so "a refresh with nothing new does no work" can be held to a number.
import {readFileSync} from 'node:fs'
import {pageFrom} from './mini-dom.mjs'
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8')
let run=0
export async function page(view='home',{summary=null}={}){
  const doc=pageFrom(html);globalThis.document=doc
  let scene=null
  doc.addEventListener('poolcenter:scene-ask',e=>{e.detail.scene=scene})
  doc.addEventListener('poolcenter:seasonrecord-ask',e=>{e.detail.summary=summary})
  const show=v=>{for(const p of doc.querySelectorAll('[data-view-panel]'))p.hidden=p.dataset.viewPanel!==v;doc.body.dataset.view=v}
  show(view);run++
  globalThis.setInterval=()=>0
  for(const module of ['shell','screen-home','screen-standings','screen-games','screen-picks','screen-whatif','screen-season','screen-more','screen-info','screen-how'])await import(`../${module}.js?run=${run}`)
  const $=id=>doc.getElementById(id),panel=v=>doc.querySelector(`[data-view-panel="${v}"]`)
  return{doc,$,panel,seen:id=>$(id).seen,tell(next){scene=next;doc.dispatchEvent(new CustomEvent('poolcenter:scene',{detail:next}))},
    go(v){const previous=doc.body.dataset.view;show(v);doc.dispatchEvent(new CustomEvent('poolcenter:viewchange',{detail:{view:v,previous}}))},
    section:name=>doc.querySelector(`[data-dash-section="${name}"]`).seen,row:name=>doc.querySelector(`[data-row="${name}"]`).seen}
}

