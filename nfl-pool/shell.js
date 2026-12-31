// The head of every screen: the week menu's label and the one status line under the double rule. The words are the scene's
// (scene.js); this file writes them, and keeps the line's age current between score checks. The LIVE mark is shown only
// while the scene says a game is really being played and its scores are current. app-status.js keeps the page-level
// messages (loading, could not load, offline) on the line below.
import {statusText} from './scene.js?v=1'
import {set,show,attr,askScene,bootFailed} from './parts.js?v=1'

// The line in its two parts: what it says (read out when it changes) and how old that is (not read out every minute).
export function statusParts(scene,now=Date.now()){
  const text=statusText(scene,now),says=scene?scene.status.says.join(' · '):text
  return{says,age:scene?text.slice(says.length):'',mark:!!scene?.status.mark,tone:scene?.status.tone||''}
}
// The week menu's label: the week on screen, as the engine's own selector names it ("2026 · Week 13").
export const weekLabel=option=>{const m=/Week\s+(\d+)/i.exec(String(option||''));return m?'Week '+m[1]:'Week'}

function boot(){
  const $=id=>document.getElementById(id),line=$('statusLine'),select=$('weekSelect')
  if(!line)return
  let scene=askScene()
  const draw=()=>{
    const s=statusParts(scene)
    if(!scene&&bootFailed())s.says='The week could not be loaded'
    set(line,s.says);set($('statusAge'),s.age);show($('liveMark'),s.mark);attr(line.parentNode.parentNode,'data-tone',s.tone||null)
    set($('weekDates'),scene?.dates||'')
    if(select)set($('weekNow'),weekLabel(select.selectedOptions?.[0]?.textContent))
  }
  document.addEventListener('poolcenter:scene',event=>{scene=event.detail??null;draw()})
  // The engine fills the menu and may put it back after a week that would not open.
  document.addEventListener('poolcenter:update',draw)
  select?.addEventListener('change',draw)
  // Only the age changes by itself. Nothing is asked of the engine for it.
  setInterval(()=>{if(document.visibilityState!=='hidden')draw()},15000)
  draw()
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot()
