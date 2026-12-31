// Standings: the race and every entry are field-board.js's (drawn into #standRace and #everyEntry). This screen draws what
// stands between them: the way into What if, your four, and the tiebreak as a line of guesses. Pure functions first; the part
// at the end writes them into the page, in place, and only while Standings is on screen.
import {el,set,show,attr,cls,keyed,fourList,rowFact,screen,plateWidth,bootFailed,inEm} from './parts.js?v=1'
import {tiebreakLine} from './scene.js?v=1'
import {fourFact} from './screen-home.js?v=1'

const NUMBERS=['no','one','two','three','four','five','six','seven','eight','nine']
// What the What if row promises, by how many games can still be called.
export function whatIfSub(scene,short=false){
  if(!scene)return''
  const n=scene.open.length
  if(!n)return scene.counts.waiting?'No game can be called right now':'Every game is over'
  if(scene.withheld)return'Not offered right now'
  const live=scene.counts.soon===0
  return(n===1?'Pick the '+(live?'last ':'')+'winner':n<10&&live?'Pick the last '+NUMBERS[n]+' winners':'Pick winners for the '+n+' games still open')+(short?'':' and see where your four land')
}
// The fact at the right of Every entry's head.
export function entriesFact(scene){
  const f=scene?.field
  if(!f)return''
  return f.size+(f.size===1?' entry':' entries')+(f.withPicks!=null&&f.withPicks!==f.size?' · '+f.withPicks+' with picks':'')
}
// A plate on the line is set at 15px with 6px each side (.sc-tb-plate).
const lineWidth=text=>plateWidth(text,15,6)
// Where a plate or the leader's tag is told to stand: at its place in pixels, and never further right than leaves it its own
// width, which is said in the size of its letters. As drawn that is the place itself; with only the letters made larger the
// label grows, stays whole and stays on the page. size: the label's letters (15px on a plate, 12px on the gold tag).
export const LEAD_WIDE=110,leadWide=guess=>LEAD_WIDE+(guess>99?9:0) // a third digit is 9px more
export const heldLeft=(left,wide,size)=>'min('+left+'px,calc(100% - '+inEm(wide,size)+'))'
// The line read as a sentence, for a screen reader and for a browser that cannot place the plates.
export function tiebreakAlt(tb){
  if(!tb||!tb.mine.length)return''
  const guesses='Tiebreak guesses: '+tb.mine.map(m=>m.name+' '+m.guess).join(', ')+'.'
  return[guesses,tb.lead?'First place guessed '+tb.lead.guess+'.':'',tb.total!=null?(tb.state==='final'?'The total was ':'The total so far is ')+tb.total+'.':''].filter(Boolean).join(' ')
}
export const ROW=28,LEAD_ROOM=26
// How much room the drawing has over its line. While the week is played first place passes to and fro, and with it the gold
// tag comes and goes and the scale changes, which can put a plate up a row: each of these made the drawing 26 or 28px taller or
// lower, and everything under it on the page jumped. So from the first score until the week is over the room for the tag
// is always there, and the drawing keeps the most rows it has needed (kept) and never gets lower again. Before the first
// score nobody leads, and when the week is over nothing changes any more: there the drawing is just as tall as what stands
// on it, so no empty room is left over the plates for days.
export function lineRoom(geo,playing=false,kept=0){
  const rows=playing?Math.max(geo.rows,kept):geo.rows,lead=playing||!!geo.lead
  return{rows,lead,top:(lead?LEAD_ROOM:0)+rows*ROW+6}
}

function boot(){
  const $=id=>document.getElementById(id)
  if(!$('standFour'))return
  const line=$('tbLine')
  let width=0,kept={week:'',width:0,rows:0}
  const view=screen('standings',scene=>{
    rowFact(document.querySelector('[data-row="stand-whatif"]'),{sub:whatIfSub(scene)})
    set($('standFourFact'),fourFact(scene))
    if(scene)fourList($('standFour'),scene)
    // Without the pool's picks there is no race and no list: one sentence says why, and the four stay.
    const failed=!scene&&bootFailed()
    set($('standWait'),failed?'The standings appear here once the week can be loaded.':scene&&!scene.model?scene.withheld:'');show($('standWait'),failed||!!scene&&!scene.model)
    show($('standEntries'),!!scene?.model);set($('standEntriesFact'),entriesFact(scene))
    // The tiebreak.
    const tb=scene?.tiebreak??null
    show($('standTiebreak'),!!tb)
    keyed($('tbSays'),tb?tb.says:[],(s,i)=>i,()=>el('span'),(node,s)=>set(node,s+' '))
    width=line.clientWidth||line.parentNode?.clientWidth||width||328
    const geo=tiebreakLine(tb,{width,plateWidth:lineWidth})
    show(line,!!geo);set($('tbAlt'),tiebreakAlt(tb))
    if(!geo)return
    // Rows of plates stand over the line, the leader's guess over them, the total under it. Heights are set from the
    // number of rows, so the line has its room before anything is placed on it. While the week is played that room does
    // not change (lineRoom): the most rows are remembered for this week at this width.
    const state=scene.model?.state,playing=!!scene.model?.started&&state!=='final'&&state!=='recorded'
    if(kept.week!==scene.key||kept.width!==width)kept={week:scene.key,width,rows:0}
    const room=lineRoom(geo,playing,kept.rows),top=room.top
    kept.rows=playing?room.rows:0
    line.style.height=top+46+'px'
    const marks=[]
    for(const p of geo.plates)marks.push({key:'p'+p.guess,kind:'plate',left:p.left,held:heldLeft(p.left,p.width,15),bottom:46+6+p.row*ROW,text:p.text,stem:p.x,stemHeight:6+p.row*ROW})
    if(geo.lead){const wide=leadWide(geo.lead.guess),left=Math.max(0,Math.min(geo.lead.x-14,geo.width-wide));marks.push({key:'lead',kind:'lead',left,held:heldLeft(left,wide,12),bottom:46+6+geo.rows*ROW,text:'1st guessed '+geo.lead.guess,stem:geo.lead.x,stemHeight:6+geo.rows*ROW})}
    for(const t of geo.ticks)marks.push({key:'t'+t.value,kind:'tick',left:t.x,text:String(t.value)})
    if(geo.total)marks.push({key:'total',kind:'total',left:geo.total.x,rest:geo.width-geo.total.x,text:geo.total.final?'Final '+geo.total.value:geo.total.value+' so far'})
    keyed($('tbMarks'),marks,m=>m.key,m=>{
return el(m.kind==='plate'?'b':'span','sc-tb-'+m.kind+(m.kind==='plate'?' sc-plate':m.kind==='lead'?' sc-tag is-gold':m.kind==='total'?' sc-tag':''))
    },(node,m)=>{
      set(node,m.text);node.style.left=m.held||m.left+'px'
      if(m.bottom!==undefined)node.style.bottom=m.bottom+'px'
      // Where the total stops at either end of the line, screens.css works out from the label's own width.
      if(m.rest!==undefined){node.style.setProperty('--at',m.left+'px');node.style.setProperty('--rest',m.rest+'px')}
      cls(node,'is-final',m.kind==='total'&&geo.total.final)
    })
    // The stems: one thin line from each plate (and the leader's tag) down to its place on the line.
    keyed($('tbStems'),marks.filter(m=>m.stem!==undefined),m=>m.key,m=>el('i','sc-tb-stem'+(m.kind==='lead'?' is-gold':'')),(node,m)=>{node.style.left=m.stem+'px';node.style.height=m.stemHeight+'px'})
    attr(line,'data-rows',geo.rows)
  })
  // The line is laid out in pixels, so a turn of the phone or a wider window lays it out again.
  let pending=0
  globalThis.addEventListener?.('resize',()=>{clearTimeout(pending);pending=setTimeout(()=>{if(line.clientWidth&&line.clientWidth!==width)view.again()},150)})
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot()
