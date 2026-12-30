// More: everything that is not one of the four tabs, as rows (index.html writes them; this fills in their facts), and one
// of its screens, This week's sheet: what the organizer published and when. The other screens under More have modules of
// their own. Pure functions first; the page part writes in place and only while its screen is on.
import {el,set,show,keyed,rowFact,screen} from './parts.js?v=1'
import {seasonLead,whenWords,dayWords} from './scene.js?v=1'
import {whatIfSub} from './screen-standings.js?v=1'

const NUMBERS=['no','one','two','three','four','five','six','seven','eight','nine']
// The line at the foot of More: what this app is, with the pool's own numbers when they are known.
export function aboutLine(scene){
  const n=scene?.four.length,size=scene?.field?.size
  return'Pool Center follows '+(n?(NUMBERS[n]??n)+(n===1?' entry':' entries'):'a few entries')+(size?' in a pool of '+size:' in a pool')+'. Nobody signs in or picks here. Scores from ESPN.'
}
// The row for This week's sheet. "Revision" is said here and on the sheet's own screen, and nowhere else.
export function sheetSub(scene){
  if(!scene)return''
  return'Revision '+scene.sheet.revision+(scene.sheet.published?', published '+scene.sheet.published:'')
}
// The sheet as facts: [label, value] pairs, only the ones that are known.
export function sheetFacts(scene){
  if(!scene)return[]
  const s=scene.sheet,tb=scene.games.find(g=>g.tiebreak)
  return[['Week',scene.season+', Week '+scene.week],['Revision',String(s.revision)],
    ...(s.publishedAt?[['Published',dayWords(s.publishedAt,{year:true,time:true})]]:[]),
    ['Entries',s.entries==null?'Only your four were published':s.entries+(s.withPicks!=null&&s.withPicks!==s.entries?', '+s.withPicks+' with picks':'')],
    ['Games',String(s.games)],...(tb?[['Tiebreak game',tb.away+' at '+tb.home+(tb.state==='void'?', called off':'')]]:[])]
}
// What a game is doing, in a word or two, for the sheet's list.
export const gameWord=g=>g.state==='live'?'On now':g.state==='soon'?g.when||'To come':g.state==='final'?'Final':g.state==='tie'?'Final, tied':g.word

function boot(){
  const $=id=>document.getElementById(id),row=name=>document.querySelector('[data-row="'+name+'"]')
  if(!$('moreAbout'))return
  let summary=null
  const seasonRow=()=>rowFact(row('more-season'),{sub:seasonLead(summary)||'Your four over the whole season'})
  document.addEventListener('poolcenter:seasonrecord',event=>{summary=event.detail??null;seasonRow()})
  const asked={summary:null};document.dispatchEvent(new CustomEvent('poolcenter:seasonrecord-ask',{detail:asked}));summary=asked.summary
  screen('more',scene=>{
    seasonRow()
    rowFact(row('more-whatif'),{sub:whatIfSub(scene,true)||'Pick winners and see where your four land'})
    rowFact(row('more-survivor'),{sub:document.body.dataset.survivorArchived==='true'?'Over for your group':'This week and who is still in'})
    rowFact(row('more-alerts'),{sub:scene?.sheet.publishedAt?scene.sheet.news.replace(scene.sheet.day,scene.sheet.time):'When the organizer publishes or corrects picks'})
    rowFact(row('more-rules'),{right:scene?.rulings.text||''})
    rowFact(row('more-sheet'),{sub:sheetSub(scene)||'What the organizer published'})
    set($('moreAbout'),aboutLine(scene))
  })
  screen('sheet',scene=>{
    show($('sheetWait'),!scene)
    keyed($('sheetFacts'),sheetFacts(scene),f=>f[0],f=>{const d=el('div');d.append(el('dt',null,f[0]),el('dd'));return d},(node,f)=>set(node.lastChild,f[1]))
    keyed($('sheetGames'),scene?scene.games:[],g=>g.index,()=>{const tr=el('tr');tr.append(el('td'),el('th'),el('td'));tr.children[1].scope='row';return tr},(tr,g)=>{
      set(tr.children[0],g.index+1);set(tr.children[1],g.away+' at '+g.home+(g.tiebreak?' · tiebreak game':''));set(tr.children[2],gameWord(g))
    })
    show($('sheetTable'),!!scene)
  })
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot()
