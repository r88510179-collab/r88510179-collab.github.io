// What the browser scripts read off the page, and what they expect there, kept apart from the browser itself. READS are plain
// functions of the document: a script hands them to a real browser (page.evaluate(READS.entries)), and acceptance-reads.test.mjs
// runs the same ones on the same made-up weeks in Node, so a renamed part or a changed word fails there first, not in a browser run.
import {MATCHUPS,T,WEEK,event,weekConfig} from './synthetic-week.mjs'
export const TB=13,OTHER=5,dash='\u2013'

// ---- A week to be played: twelve finals, one more game being played and the tiebreak game, JAX at TEN. Five entries have every
// game right. ----
export const right=g=>g%3?'home':'away'
const number=(g,side)=>2*g+(side==='away'?1:2)
export function week(size){
  const config=weekConfig(size-4),perfect=MATCHUPS.map((_,g)=>number(g,right(g)))
  config.fullFieldValidationVersion=3
  const [dc,jc,,thaddeus]=config.participants,field=config.fieldEntries
  field.forEach((e,i)=>{if(e.pickNumbers.every((n,g)=>n===perfect[g]))e.pickNumbers[i%12]=number(i%12,right(i%12)==='home'?'away':'home')})
  for(const [entry,guess] of [[dc,47],[jc,0],[field[0],41],[field[1],47],[field[2],50]])Object.assign(entry,{pickNumbers:[...perfect],tiebreak:guess})
  Object.assign(thaddeus,{pickNumbers:MATCHUPS.map(()=>null),tiebreak:null})       // no submission
  Object.assign(field[3],{pickNumbers:[...perfect],tiebreak:null})                 // every game right and no prediction
  field[4].pickNumbers=perfect.map((n,g)=>g<3?0:n);field[4].tiebreak=0             // three games without a pick
  return config
}
export const played=(other,tiebreak)=>MATCHUPS.map((_,g)=>g===TB?tiebreak:g===OTHER?other:right(g)==='home'?['final',17,24]:['final',24,17])
export const FACTS={at44:played(['live',10,10],['live',20,24]),at47:played(['live',10,10],['live',20,27]),leading:played(['live',10,17],['live',20,27]),held:played(['held',10,17],['live',20,27]),
  voided:played(['void',0,0],['live',20,27]),at50:played(['void',0,0],['live',23,27]),end:played(['void',0,0],['final',24,24]),
  // Sunday is over and the tiebreak game has not begun; and a week of which nothing has begun, with every game still to pick on What if.
  between:played(['final',10,17],['pre',0,0]),early:MATCHUPS.map(()=>['pre',0,0]),
  // The first six games are being played, so What if has its short switches with a score on them.
  sunday:MATCHUPS.map((_,g)=>g<6?['live',7+3*g,10]:['pre',0,0])}
// Weeks whose tiebreak line is full to its ends, as [the highest guess of the whole pool, the total so far or null before kickoff]. With 43,
// 48 or 53 before kickoff, and at some totals, a number stands at the very end of the line; a total of 0 stands at its very start, and
// the others near an end. In every other made-up week here the highest guess of the four is 47 and no total is 0, so nothing stood at
// either end, and two faults there passed every run.
export const EDGES=[[43,null],[48,null],[53,null],[48,44],[48,0],[53,2],[48,18],[48,68],[48,77]]
export function edge([most,total],size=264){
  const config=weekConfig(size-4);[41,38,most,40].forEach((guess,i)=>{config.participants[i].tiebreak=guess})
  for(const e of config.fieldEntries)e.tiebreak=Math.min(e.tiebreak,most)
  return{config,facts:total===null?FACTS.early:played(['final',10,17],['live',0,total])}
}
export const feedOf=facts=>facts&&facts.map(([state,away,home],g)=>event(g,T[{held:'suspended',void:'canceled'}[state]??state],away,home))
export const rulingsOf=facts=>(facts??[]).flatMap(([state],g)=>state!=='void'?[]:[{ruling_id:1,contest_id:'pool-center-2026-pickem',contest_type:'pickem',week:WEEK,away_team:MATCHUPS[g][0],
  home_team:MATCHUPS[g][1],policy_revision:1,chain_seq:1,parent_ruling_id:null,consequence:'void',incident_status:'STATUS_CANCELED',event_id:event(g,T.pre,0,0).id,
  evidence_source:'nflscores2',public_note:null,created_at:'2026-10-08T12:00:00+00:00'}])

// ---- What the page must say, counted again from the published picks and the scores alone. An NFL tie and a missing pick are
// losses, a void is no game, a missing prediction is the furthest from any score, and equal is equal. A game that is level now, or
// on hold, counts for nobody yet. An entry that sent no pick and no prediction has no path to say anything about. withheld: ''
// or why no path is said ('hold', 'old'). ----
const nth=n=>{const t=n%100,o=n%10;return n+(t>=11&&t<=13?'th':o===1?'st':o===2?'nd':o===3?'rd':'th')}
export function recount(config,facts,{withheld=''}={}){
  const winner=g=>facts[g][1]>facts[g][2]?'away':facts[g][2]>facts[g][1]?'home':null,is=(g,...states)=>states.includes(facts[g][0]),all=MATCHUPS.map((_,g)=>g)
  const finals=all.filter(g=>is(g,'final')),counted=all.filter(g=>is(g,'final')||is(g,'live')&&winner(g)),open=all.filter(g=>!is(g,'final','void')),others=open.filter(g=>g!==TB)
  const total=is(TB,'live','final')?facts[TB][1]+facts[TB][2]:null,sideOf=n=>n?(n%2?'away':'home'):null
  const field=[...config.participants.map(p=>({...p,name:p.displayName,mine:true})),...config.fieldEntries.map(p=>({...p,name:p.id}))].map(p=>{
    const picks=p.pickNumbers.map(sideOf),hits=(games,side=winner)=>games.filter(g=>picks[g]&&picks[g]===side(g)).length
    return{name:p.name,mine:!!p.mine,none:p.tiebreak===null&&!picks.some(Boolean),guess:p.tiebreak,hits,w:hits(counted),fw:hits(finals),off:total===null||p.tiebreak===null?Infinity:Math.abs(total-p.tiebreak)}
  })
  const ends=others.reduce((list,g)=>list.flatMap(end=>['away','home',null].map(side=>({...end,[g]:side}))),[{}]),can=new Set()
  const [a,h]=is(TB,'live')?facts[TB].slice(1):[0,0],tbOpen=open.includes(TB)
  if(open.length&&!withheld)for(const end of ends)for(const side of tbOpen?['away','home',null]:[winner(TB)])for(let sum=a+h;sum<=(tbOpen?200:a+h);sum++){
    if(tbOpen&&!(side===null?sum%2===0&&sum/2>=Math.max(a,h):side==='home'?sum>=a+Math.max(h,a+1):sum>=h+Math.max(a,h+1)))continue
    const last=field.map(e=>[e,e.fw+e.hits(open,g=>g===TB?side:end[g]),e.guess===null?Infinity:Math.abs(sum-e.guess)])
    const most=Math.max(...last.map(x=>x[1])),near=Math.min(...last.filter(x=>x[1]===most).map(x=>x[2]))
    for(const [e,w,off] of last)if(w===most&&off===near)can.add(e)
  }
  const top=Math.max(...field.map(e=>e.w)),near=Math.min(...field.filter(e=>e.w===top).map(e=>e.off))
  for(const e of field){
    e.place=1+field.filter(o=>o.w>e.w||o.w===e.w&&o.off<e.off).length;e.first=e.w===top&&e.off===near&&!e.none
    e.record=e.w+dash+(counted.length-e.w)
    e.path=e.none?['No picks this week']:!open.length?[e.first?'Finished first':'Out of first']:withheld?[withheld==='old'?'Not said while scores are old':'Not said while this is on hold']:can.has(e)?['Can still finish first','Too close to say yet']:['Out of first']
  }
  const leaders=field.filter(e=>e.first),one=leaders[0]
  for(const e of field){
    e.placeWords=(field.filter(o=>o.place===e.place).length>1?'tied ':'')+nth(e.place)
    e.gap=e.first?(leaders.length>1?'tied for first':'in front'):top-e.w?`${top-e.w} behind`:e.guess===null?'level on wins':'level, behind on the tiebreak'
  }
  return{field:[...field].sort((x,y)=>x.place-y.place),leaders,total,counted:counted.length,first:leaders.length>1?`${leaders.length} tied \u00b7 ${one.record}`:`${one.name} \u00b7 ${one.record}`}
}
// Where the page and the count differ, in words; an empty list when they agree. rows: READS.entries of the whole list.
export function differences(want,rows){
  if(rows.length!==want.field.length)return[`${rows.length} rows are listed; the pool has ${want.field.length} entries`]
  return want.field.flatMap((e,i)=>{
    const r=rows[i],said=[r.place,r.name,r.record,r.gap],count=[e.placeWords,e.name,e.record,e.gap]
    return JSON.stringify(said)===JSON.stringify(count)&&e.path.includes(r.path)?[]:[`row ${i+1}: the page says ${JSON.stringify([...said,r.path])}; the count ${JSON.stringify([...count,e.path.join(' or ')])}`]
  })
}

// ---- Read in the page. Each stands alone: a browser is given its source, so it uses nothing from outside itself. ----
export const READS={
  // Every entry, as listed now: the first rows, or all of them once "Show all" was pressed.
  entries:()=>[...document.querySelectorAll('#everyEntry .ff-row')].map(row=>{const [place,who,record,sub]=row.children;return{place:place.textContent,name:who.children[0].textContent,record:record.textContent,path:sub.children[0].textContent,gap:sub.children[1].textContent}}),
  // The race on Standings: its word for the week, who is first, the sentence under it. While it tells a new score the last holder of
  // first place is still in sight beside the new one, for the eye alone (aria-hidden): what is read here is the new one, as it is to a
  // screen reader. The "1st" on its plate is not a name.
  race:()=>{const one=part=>document.querySelector('#standRace '+part)?.textContent.trim()??'';return{state:one('.rt-state'),size:one('.rt-size'),first:one('.rt-first>span:not(.rt-was)'),says:one('.rt-say'),note:one('.rt-note')}},
  // Your four on Standings: name, place, record.
  four:()=>[...document.querySelectorAll('#standFour .sc-four:not(.is-lead)')].map(row=>[...row.children].slice(0,3).map(part=>part.textContent.trim())),
  status:()=>document.querySelector('.sc-line-says')?.textContent.replace(/\s+/g,' ').trim()??'',
  live:()=>{const mark=document.getElementById('liveMark');return!!mark&&!mark.hidden},
  // Games: one line for each game on now, coming up and final.
  games:()=>({now:[...document.querySelectorAll('#gamesNow>*')].map(n=>n.textContent.replace(/\s+/g,' ').trim()),live:!document.getElementById('gamesLive').hidden,
    soon:document.getElementById('gamesSoon').hidden?0:document.querySelectorAll('#gamesSoonList .gm-row').length,final:document.getElementById('gamesFinal').hidden?0:document.querySelectorAll('#gamesFinalList .gm-row').length}),
  // Picks: the names over the columns, the groups, and how many games stand in each.
  picks:()=>{const table=document.querySelector('#picksGrid table'),groups=[];if(!table)return null
    for(const row of table.tBodies?table.tBodies[0].rows:table.querySelectorAll('tbody tr')){if(row.classList.contains('pk-band'))groups.push([row.textContent.trim(),0]);else if(row.querySelector('.pk-game')&&groups.length)groups.at(-1)[1]++}
    return{names:[...table.querySelectorAll('thead .sc-plate')].map(n=>n.textContent),groups}},
  // What if: the words on each side of a switch, and what the side is called.
  sides:()=>[...document.querySelectorAll('#whatifGames .wi-game button')].map(b=>[b.textContent.trim(),b.getAttribute('aria-label')??b.textContent.trim()]),
  progress:()=>document.getElementById('homeNextCount').textContent.trim(),
  // Whether the scores are in: the four are on screen, and the line at the top has stopped waiting.
  ready:()=>document.body.dataset.poolState==='ready'&&!!document.querySelector('#homeFour .sc-four')&&!/^(?:Loading|Getting|$)/.test(document.querySelector('.sc-line-says')?.textContent.trim()??'')
}

// ---- The week in each state of synthetic-week.mjs's score feed: what the top line, the race, Home, Games and Picks say of it.
// live: whether a game is being played, so whether the word may stand anywhere. games: on now (or waiting), coming up, final. ----
const EARLY='Sunday early \u00b7 Sun 1:00 PM',NIGHT='Sunday night \u00b7 Sun 8:20 PM'
export const STATES={
  pre:{live:false,status:/^Starts Sun 1:00 PM \u00b7 updated /,race:['Not started',/^First place: open$/,/^No game has started\.$/],progress:'0 of 14 done',games:[0,14,0],picks:[[EARLY,8],[NIGHT,6]]},
  between:{live:false,status:/^5 of 14 done \u00b7 next Sun 1:00 PM \u00b7 updated /,race:['So far',/^3 tied \u00b7 5\u20130$/,/^No game is being played right now, so this is the week so far\. Not official until every game is final\.$/],progress:'5 of 14 done',games:[0,9,5],picks:[[EARLY,3],[NIGHT,6],['Final',5]]},
  live:{live:true,status:/^1 game on \u00b7 2 games can\u2019t be checked \u00b7 updated /,race:['On hold',/^field-0021 \u00b7 6\u20130$/,/A game is on hold and counts for nobody\.$/],progress:'5 of 14 done',games:[3,6,5],picks:[['On now \u00b7 3rd 7:41',1],['Waiting',2],[NIGHT,6],['Final',5]]},
  duplicate:{live:true,status:/^1 game on \u00b7 2 games can\u2019t be checked \u00b7 updated /,race:['Delayed',/^field-0021 \u00b7 6\u20130$/,/^Scores are delayed\. .* A game is on hold and counts for nobody\.$/],progress:'5 of 14 done',games:[3,6,5],picks:[['On now \u00b7 3rd 7:41',1],['Waiting',2],[NIGHT,6],['Final',5]]},
  final:{live:false,status:/^All 14 games are over \u00b7 updated /,race:['Final',/^3 tied \u00b7 11\u20133$/,/^Official: every game is final\. Tiebreak game total: 41\.$/],progress:'14 of 14 done',games:[0,0,14],picks:[['Final',14]]}}
// The picture that is shared, in the words of its card (share-card.js).
export const SHARED={pre:/NOT STARTED \u2014 0 of 14 games final\./,between:/IN PROGRESS \u2014 5 of 14 games final\./,live:/INCOMPLETE \u2014 .*5 of 14 games final \u00b7 1 in progress \u00b7 1 halted\./,final:/FINAL \u2014 All 14 games final\./}
// A game nobody can be watching is never called live: the word may stand on the page only while a game is being played.
export const saysLive=text=>text.split('\n').filter(line=>/\bLIVE\b/.test(line)||/games still being played/i.test(line))
// The parts a script presses or types in; each is on the screen named with it (acceptance-reads.test.mjs).
export const PARTS={standings:{all:'#everyEntry .ff-more',find:'#everyEntry input',filter:'#everyEntry select',row:'#everyEntry .ff-row',note:'#standRace .rt-note',race:'#standRace .rt',total:'#tbMarks .sc-tb-total'},games:{refresh:'#refresh'},
  picks:{game:'#picksGrid .pk-game button'},whatif:{bar:'#whatifBar',side:'#whatifGames .wi-game button'},compare:{now:'.cp-now',find:'.cp-input'},share:{standings:'[data-share-card="pickem"]'}}
export const TABS=['home','standings','games','picks','more']
// Every screen and the tab it stands under. The way to one is its tab and then the link on it, as a person goes.
export const SCREENS={home:'',standings:'',games:'',picks:'',more:'',whatif:'standings',compare:'picks',season:'more',report:'more',rules:'more',alerts:'more',sheet:'more',how:'more',share:'more',survivor:'more'}
export const FILTERS=['All entries','Following','Your four','In first place']

// ---- Measured in the page, so for a real browser only: what stands over the thing that has the focus, in words, or null. Two
// things can: the tabs at the foot of the screen, and at the top of What if the line that stays in sight. And the top edge of the
// screen can cut it off. ----
export const covered=()=>{
  const n=document.activeElement,r=n.getBoundingClientRect();if(n===document.body||!r.height)return null
  if(r.top<-.5&&r.height<innerHeight/2)return`${n.id||n.className||n.localName} stands ${Math.round(-r.top)}px above the screen`
  for(const [part,words] of [['#tabs','the tabs'],['#whatifBar.is-sticky','the line at the top of What if']]){
    const over=document.querySelector(part);if(!over||over.contains(n)||!over.getClientRects().length)continue
    const o=over.getBoundingClientRect();if(r.bottom>o.top+.5&&r.top<o.bottom-.5&&r.right>o.left&&r.left<o.right)return`${n.id||n.className||n.localName} "${n.textContent.trim().slice(0,24)}" is ${Math.round(Math.min(r.bottom-o.top,o.bottom-r.top))}px under ${words}`
  }
  return null
}

// ---- Measured in the page, so for a real browser only: how far the page can be pushed to the side, by a script and by whatever
// reaches past the screen. A page as it was opened: after a change of the window's width Safari's engine fits it again and hides
// what a phone, which never changes its width, would show. ----
export const pushed=()=>{const to=left=>scrollTo({left,top:scrollY,behavior:'instant'});to(200);const x=scrollX;to(0);return Math.max(x,document.documentElement.scrollWidth-innerWidth)}
// The head with the letters alone made larger, as a phone's own text size makes them (the sizes of its letters times `times`,
// paddings and the screen as they are), and with the longest week in it: where the week, its words, the name's row and the name's
// words then stand, and how far the page can be pushed. Everything is put back before it answers. headFaults says what is wrong.
export const lettered=times=>{
  const parts=[...document.querySelectorAll('.sc-name,.sc-week-now,.sc-week-select')],sizes=parts.map(n=>parseFloat(getComputedStyle(n).fontSize)),said=parts.map(n=>n.style.fontSize)
  const week=document.querySelector('.sc-week'),now=document.getElementById('weekNow'),was=now.textContent,row=document.querySelector('.sc-name-words'),range=document.createRange()
  const box=n=>{const r=n.getBoundingClientRect();return{left:r.left,right:r.right,top:r.top,bottom:r.bottom}},to=left=>scrollTo({left,top:scrollY,behavior:'instant'})
  parts.forEach((n,i)=>{n.style.fontSize=sizes[i]*times+'px'});now.textContent='Week 12';range.selectNodeContents(now);to(200)
  const read={times,screen:innerWidth,pushed:Math.max(scrollX,document.documentElement.scrollWidth-innerWidth),week:box(week),label:box(range),triangle:parseFloat(getComputedStyle(week).columnGap)+2*parseFloat(getComputedStyle(week,'::after').borderLeftWidth),
    row:box(row),words:[...row.children].map(n=>({text:n.textContent.trim(),...box(n)}))}
  to(0);parts.forEach((n,i)=>{n.style.fontSize=said[i]});now.textContent=was
  return read
}
// A word of the name stands on the row's first line, whole, or on a line below it, which the row does not show.
export const headFaults=read=>{
  const faults=[],at=`letters at ${Math.round(read.times*100)}%`,px=n=>Math.round(n*10)/10
  if(read.label.left<read.week.left-.5||read.label.right+read.triangle>read.week.right+.5)faults.push(`${at}: the week is cut off: its words and triangle end at ${px(read.label.right+read.triangle)}px and its box at ${px(read.week.right)}px`)
  if(read.pushed>0||read.week.right>read.screen+.5)faults.push(`${at}: the head makes the page ${px(Math.max(read.pushed,read.week.right-read.screen))}px wider than the screen`)
  for(const word of read.words)if(word.top<read.row.bottom-.5&&(word.left<read.row.left-.5||word.right>read.row.right+.5))faults.push(`${at}: "${word.text}" of the name is cut in the middle`)
  return faults
}
// The numbers and labels of the tiebreak line that reach past the screen, each with where its box stands.
export const strayed=()=>[...document.querySelectorAll('#tbMarks>*')].map(n=>[n.textContent.trim(),n.getBoundingClientRect()]).filter(([,r])=>r.width&&(r.left<-.5||r.right>innerWidth+.5)).map(([words,r])=>`"${words}" stands from ${Math.round(r.left)} to ${Math.round(r.right)} of ${innerWidth}px`)
// The words of the last column of Picks that stand on more than one line. The pool's side and its share are read as one.
export const parted=()=>[...document.querySelectorAll('#picksGrid .pk-pool,#picksGrid thead .pk-last>:is(b,small)')].filter(n=>{
  const range=document.createRange();range.selectNodeContents(n);const lines=new Set([...range.getClientRects()].filter(r=>r.width>1).map(r=>Math.round(r.bottom)));return n.getClientRects().length>0&&lines.size>1
}).map(n=>n.textContent.trim())
// Waits until a part, or whatever has the focus, has stopped moving: in the same place for three frames, asked for a second at most.
// A browser brings what has the focus into sight over several frames, and rows that change place travel.
export const still=part=>new Promise(done=>{
  const spot=()=>{const n=part??document.activeElement,r=n?.getBoundingClientRect();return r?r.top+'|'+r.left+'|'+scrollY:''}
  let last=spot(),same=0,left=60;const look=()=>{const now=spot();same=now===last?same+1:0;last=now;if(same>=3||!--left)done();else requestAnimationFrame(look)};requestAnimationFrame(look)
})

// ---- Measured in the page, so for a real browser only: what is cut off, too wide, too small to press or in the wrong letters on
// the screen shown now. {bad, look}: bad fails a run; look is printed for a person, because it may be meant. ----
export const measure=()=>{
  const bad=new Set(),look=new Set(),wide=document.documentElement.scrollWidth-innerWidth,panel=document.querySelector('.view-panel:not([hidden])'),dialog=document.querySelector('dialog[open]')
  const say=n=>(n.id?'#'+n.id:n.localName+(typeof n.className==='string'&&n.className?'.'+n.className.trim().split(/\s+/).join('.'):''))
  const shown=n=>n.checkVisibility?n.checkVisibility({visibilityProperty:true}):n.getClientRects().length>0
  if(wide>0)bad.add(`the page is ${wide}px wider than the screen`)
  // Every word against each box that would cut it off, and against the screen. Words kept for screen readers alone, and the race's
  // own frame (its camera moves), are left out; a box that can be moved sideways cuts nothing off.
  const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),range=document.createRange()
  for(let node=walk.nextNode();node;node=walk.nextNode()){
    if(!node.data.trim()||!shown(node.parentElement)||node.parentElement.closest('.pc-sr,.rt-view,script,style,option')||dialog&&!dialog.contains(node))continue
    range.selectNodeContents(node);const r=range.getBoundingClientRect();if(r.width<1)continue
    let moves=false
    for(let box=node.parentElement;box&&box!==document.body;box=box.parentElement){
      const style=getComputedStyle(box),flow=style.overflowX,b=box.getBoundingClientRect()
      if(b.width<=1||b.height<=1){moves=true;break}
      if(flow==='auto'||flow==='scroll'){moves=true;break}
      if((flow==='hidden'||flow==='clip')&&(r.right>b.right+1||r.left<b.left-1)){bad.add(`"${node.data.trim().slice(0,40)}" is cut off by ${say(box)} (${Math.round(r.width)}px in ${Math.round(b.width)}px)`);break}
    }
    if(!moves&&(r.right>innerWidth+1||r.left<-1))bad.add(`"${node.data.trim().slice(0,40)}" runs off the screen`)
  }
  // A name on its plate is in the display face, and can be read on it.
  const shade=v=>{const c=document.createElement('canvas').getContext('2d');c.fillStyle=v;c.fillRect(0,0,1,1);return[...c.getImageData(0,0,1,1).data].slice(0,3).map(x=>(x/=255)<=.03928?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0)}
  for(const n of (dialog||panel||document).querySelectorAll('.sc-plate')){
    if(!shown(n)||n.closest('.rt-view'))continue
    const style=getComputedStyle(n);if(!/League Gothic/.test(style.fontFamily))bad.add(`${n.textContent} on ${say(n.parentElement)} is written in ${style.fontFamily.split(',')[0]}`)
    if(!n.classList.contains('is-hollow')){const [a,b]=[shade(style.color),shade(style.backgroundColor)].sort((x,y)=>y-x);if((a+.05)/(b+.05)<4.5)bad.add(`${n.textContent} on ${say(n.parentElement)} is too pale to read`)}
  }
  // What is pressed is 44px tall and on the screen. A link inside a sentence is as tall as its line.
  for(const n of document.querySelectorAll('button,a[href],input,select,summary,[role=button]')){
    if(!shown(n)||n.closest('.pc-sr,.rt-view')||dialog&&!dialog.contains(n))continue
    const r=n.getBoundingClientRect();if(r.width<=1||r.height<=1)continue
    if(r.right>innerWidth+.5||r.left<-.5)bad.add(`${say(n)} stands off the screen`)
    if(r.height<43.5)(n.closest('p,li')||n.type==='checkbox'||n.localName==='a'&&!n.matches('.sc-row,.sc-back')?look:bad).add(`${say(n)} is ${Math.round(r.height*10)/10}px tall`)
  }
  return{bad:[...bad].slice(0,8),look:[...look].slice(0,8)}
}
