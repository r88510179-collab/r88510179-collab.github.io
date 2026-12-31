// Standings, from top to bottom: first place in the field's own end zone and your four as footballs under it (parts.js,
// fourList), the way into What if while a game is open, the tiebreak as the guesses side by side, and every entry
// (field-board.js draws that list into #everyEntry). The field itself is on Home; here the same places are a list to read.
// Pure functions first; the part at the end writes them into the page, in place, and only while Standings is on screen.
import {el,set,show,cls,keyed,fourList,rowFact,screen,bootFailed,gothicWidth,inEm} from './parts.js?v=2'
import {standsOf} from './answer.js?v=1'
import {raceSentence,stateWords} from './field-track.js?v=3'

const NUMBERS=['no','one','two','three','four','five','six','seven','eight','nine']
// What the What if row promises, by how many games can still be called (More's row says it in full).
export function whatIfSub(scene,short=false){
  if(!scene)return''
  const n=scene.open.length
  if(!n)return scene.counts.waiting?'No game can be called right now':'Every game is over'
  if(scene.withheld)return'Not offered right now'
  const live=scene.counts.soon===0
  return(n===1?'Pick the '+(live?'last ':'')+'winner':n<10&&live?'Pick the last '+NUMBERS[n]+' winners':'Pick winners for the '+n+' games still open')+(short?'':' and see where your four land')
}
// What stands at the right of the What if row here: with one to three games open, how many ways they can end (each game has
// two winners to choose from); with more, how many games there are to choose. '' : no game is open, and the row is not shown.
export const WAYS_MAX=3
export function whatIfFact(scene){
  const n=scene?.open?.length||0
  if(!n)return''
  if(scene.withheld)return'Not offered right now'
  return n<=WAYS_MAX?2**n+' ways it can end':n+' games open'
}
// The line over the list: how the places are to be read while they are not the result (answer.js says which it is), or why
// there are none. A week that cannot be counted yet says what it waits for, and a sheet that could not be checked says that
// and that the scores are current, each in the words the week's state has always had (field-track.js): neither is "last known".
export function standNote(scene){
  const m=scene?.model
  if(m?.state==='waiting')return raceSentence(m)
  if(m?.state==='delayed'&&m.unchecked)return stateWords(m).says
  const stands=standsOf(scene)
  return!stands?'':stands==='Not official yet'?'Every game is over. Not official yet.':stands==='Last known'?'Last known. '+(scene.withheld||''):stands+'. Official when every game is final.'
}
// The fact at the right of Every entry's head.
export function entriesFact(scene){
  const f=scene?.field
  if(!f)return''
  return f.size+(f.size===1?' entry':' entries')+(f.withPicks!=null&&f.withPicks!==f.size?' · '+f.withPicks+' with picks':'')
}
// ---- The tiebreak: each guess in a cell of its own, side by side, with how far off it is once the game has a total. First
// place's guess stands with them in gold where one entry outside the four is alone in first: it is the one to beat.
// head: the total, at the right of the heading. off: the model's own distance, never worked out here.
export function tiebreakPlan(scene){
  const tb=scene?.tiebreak
  if(!tb||!tb.mine.length)return null
  const counted=tb.total!=null&&(tb.state==='live'||tb.state==='final'),off=d=>counted&&Number.isInteger(d)?d+' off':''
  const cells=tb.mine.map(m=>({key:'n'+m.name,name:m.name,guess:String(m.guess),off:off(m.diff),gold:false}))
  if(tb.lead){const top=scene.model?.leaders?.[0];cells.push({key:'~first',name:'1st',guess:String(tb.lead.guess),off:off(top?.diff),gold:true})}
  return{cells,counted,head:tb.total==null?'':tb.match+(tb.state==='final'?' total: ':' total so far: ')+tb.total}
}
// A cell is never narrower than its name (13px capitals) and the 10px each side of it; the stylesheet lets the cells go
// to a second row where the page has no room for all of them side by side, so a name of any length is whole.
export const CELL_TEXT=13
export const cellNeeds=cells=>Math.max(0,...cells.map(c=>Math.ceil(gothicWidth(c.name,CELL_TEXT,.03))+20))
// The guesses read as a sentence, for a screen reader: the cells are hidden from it.
export function tiebreakAlt(tb){
  if(!tb||!tb.mine.length)return''
  const guesses='Tiebreak guesses: '+tb.mine.map(m=>m.name+' '+m.guess).join(', ')+'.'
  return[guesses,tb.lead?'First place guessed '+tb.lead.guess+'.':'',tb.total!=null?(tb.state==='final'?'The total was ':'The total so far is ')+tb.total+'.':''].filter(Boolean).join(' ')
}

function boot(){
  const $=id=>document.getElementById(id)
  if(!$('standFour'))return
  screen('standings',scene=>{
    const fact=whatIfFact(scene)
    rowFact(document.querySelector('[data-row="stand-whatif"]'),{right:fact});show($('standWhatif'),!!fact)
    set($('standNote'),standNote(scene));show($('standNote'),!!standNote(scene))
    if(scene)fourList($('standFour'),scene,{grouped:true})
    // Without the pool's picks there are no places in the pool and no list: one sentence says why, and the four stay.
    const failed=!scene&&bootFailed()
    set($('standWait'),failed?'The standings appear here once the week can be loaded.':scene&&!scene.model?scene.withheld:'');show($('standWait'),failed||!!scene&&!scene.model)
    // Why what can still happen is not said (a game on hold), where the line over the list does not say it already. (The
    // note after it is screen-more.js's: what the organizer corrected for one of the four.)
    const why=scene?.model&&scene.withheld&&!standNote(scene).includes(scene.withheld)?scene.withheld:''
    set($('standWhy'),why);show($('standWhy'),!!why)
    show($('standEntries'),!!scene?.model);set($('standEntriesFact'),entriesFact(scene))
    // The tiebreak. Its sentences are the scene's; a week whose tiebreak game was called off has them and no guesses.
    const tb=scene?.tiebreak??null,plan=tiebreakPlan(scene),box=$('tbGuesses')
    show($('standTiebreak'),!!tb);set($('tbFact'),plan?.head||'')
    keyed($('tbSays'),tb?tb.says:[],(s,i)=>i,()=>el('span'),(node,s)=>set(node,s+' '))
    show(box,!!plan);set($('tbAlt'),tiebreakAlt(tb))
    const needs=plan?inEm(cellNeeds(plan.cells),CELL_TEXT):''
    if(box.style.getPropertyValue('--sc-cell')!==needs)box.style.setProperty('--sc-cell',needs)
    // While the game is on every cell keeps the line for "off", so a total that arrives moves nothing under it.
    cls(box,'is-counted',!!plan?.counted)
    keyed(box,plan?plan.cells:[],c=>c.key,()=>{const cell=el('div','sc-tbg-cell');cell.append(el('b'),el('strong'),el('small'));return cell},(cell,c)=>{
      set(cell.children[0],c.name);set(cell.children[1],c.guess);set(cell.children[2],c.off);cls(cell,'is-gold',c.gold)
    })
  })
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot()
