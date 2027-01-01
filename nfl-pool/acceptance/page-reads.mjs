// What the browser scripts read off the page, and what they expect there, kept apart from the browser itself. READS are plain
// functions of the document: a script hands them to a real browser (page.evaluate(READS.entries)), and acceptance-reads.test.mjs
// runs the same ones on the same made-up weeks in Node, so a renamed part or a changed word fails there first, not in a browser run.
import {inflateSync} from 'node:zlib'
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
// One score later, for the field on Home. On that Sunday DEN goes in front, and each of the three with picks comes a line
// nearer to first; then SF does. With two games on JAX scores, the total passes D.C.'s guess and D.C. leaves the end zone for
// the bench; then TEN scores and nobody moves.
FACTS.sundayDen=FACTS.sunday.map((game,g)=>g===0?['live',14,10]:game);FACTS.sundaySf=FACTS.sundayDen.map((game,g)=>g===2?['live',13,17]:game)
FACTS.at50on=played(['live',10,10],['live',23,27]);FACTS.at53on=played(['live',10,10],['live',23,30])
// The four moments the field is looked at in. next: the same week one score later, a score that moves a ball (scorer: the
// team). later: one more score, played while the motion is paused. answer and first: what the field says over itself and in
// its end zone; out: whose ball is pencil.
export const MOMENTS={
  'before kickoff':{facts:FACTS.early,answer:'Everyone starts level.',first:'FIRST PLACE',out:['Thaddeus']},
  'many games on':{facts:FACTS.sunday,next:FACTS.sundayDen,scorer:'DEN',later:FACTS.sundaySf,answer:'All three can still win it.',first:'6 TIED \u00b7 5\u20130',out:['Thaddeus']},
  'few games on':{facts:FACTS.at47,next:FACTS.at50on,scorer:'JAX',later:FACTS.at53on,answer:'D.C. is tied for first for now.',first:'2 TIED \u00b7 13\u20130',out:['DJS','JC','Thaddeus']},
  over:{facts:FACTS.end,answer:'D.C. is tied for first!',first:'2 TIED \u00b7 12\u20131',out:['Thaddeus']}}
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
// What the field's end zone says of a count: how many share first place, or who is alone in it, with the record, in the
// field's capitals. Where first place is all your own the balls lie there themselves, and the record alone is written.
export const fieldFirst=want=>want.leaders.every(e=>e.mine)?want.leaders[0].record:want.first.toUpperCase()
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
  // The head of Standings: what the end zone is called (First place, Won week 13), who is in it with the record ('' while it
  // is nobody's; one of the four lies in it as its football), the line over the list, why what can still happen is not said,
  // the tiebreak game's total as its heading says it, and how many entries there are.
  stand:()=>{
    const zone=document.querySelector('#standFour .sc-four.is-zone'),ball=zone?.querySelector('.fb'),words=n=>(n?.textContent??'').replace(/\u2060/g,'').trim(),said=id=>{const n=document.getElementById(id);return n&&!n.hidden?words(n):''}
    const who=zone?words(ball?ball.lastElementChild:zone.children[0]):'',record=zone?words(ball?zone.children[3]:zone.children[1]):''
    return{zone:zone?.dataset.zone??'',first:who&&record?who+' \u00b7 '+record:who,note:said('standNote'),why:said('standWhy'),total:said('tbFact'),size:said('standEntriesFact')}},
  // The field on Home, or null while there is none: the answer over it; what the end zone is called and what is written
  // in it (small, first); how the places are to be read (stands); each ball's name, the place written under it ('' in
  // the end zone), where it lies (ez, turf or bench), whether it is pencil or first place's gold, whether its words are
  // up, and what it is called (says; fact is the first thing said after the name: the place, or what it needs); where the
  // tour is (tour, step, glide) and whether the motion is paused (null: there is no control); the words of the card,
  // which are in sight while a stop is shown, a ball was pressed or a score is told; the strip's words ('' when it
  // is off), where it leads and whether it crawls; the sentences under it; and the last score that was said (news).
  field:()=>{
    const f=document.querySelector('#homeField .fbf');if(!f||f.hidden)return null
    const words=n=>(n?.textContent??'').replace(/\u2060/g,'').replace(/\s+/g,' ').trim(),on=n=>!!n&&!n.hidden,all=part=>[...f.querySelectorAll(part)]
    const pause=f.querySelector('.fbf-pause'),strip=f.querySelector('.fbf-strip'),stands=f.querySelector('.fbf-stands'),small=f.querySelector('.fbf-small')
    return{answer:words(f.querySelector('.fbf-answer')),state:f.dataset.state??'',small:on(small)?words(small):'',first:all('.fbf-word').filter(on).map(words).filter(Boolean).join(' \u00b7 '),stands:on(stands)?words(stands):'',
      balls:all('.fbf-ball').map(b=>{const ball=b.querySelector('.fb'),name=words(ball.lastElementChild),says=words({textContent:b.getAttribute('aria-label')})
        return{name,place:words(b.nextElementSibling),where:['ez','turf','bench'].find(w=>b.classList.contains('is-'+w))??'',pencil:ball.classList.contains('is-out'),gold:ball.classList.contains('is-gold'),pressed:b.getAttribute('aria-pressed')==='true',fact:says.slice(name.length+2).split('. ')[0].replace(/\.$/,''),says}}),
      tour:f.dataset.tour??'',step:f.dataset.step??'',glide:f.dataset.glide??'',paused:on(pause)?pause.dataset.on==='play':null,card:[...f.querySelector('.fbf-card').children].map(words),
      strip:on(strip)?words(strip.querySelector('.fbf-run')):'',to:strip.getAttribute('data-view-target')??'',crawl:strip.dataset.crawl??'',foot:all('.fbf-foot>p').map(words),news:words(f.querySelector('p[aria-live]'))}},
  // Whether the field is laid out for the window it has now: it lays itself out again a frame after its width changes
  // (football-field.js, resize), and until then its picture has the width of before. True where there is no field in sight.
  laid:()=>{const win=document.querySelector('#homeField .fbf:not([hidden]) .fbf-win'),wide=win?.clientWidth||0;return!wide||win.querySelector('.fbf-pic').style.width===Math.max(180,Math.min(Math.floor(wide),640))+'px'},
  // Your four on Standings: name, place, record, and what is said once over the rows it stands with ('' where nothing is).
  four:()=>{let over='';const out=[];for(const row of document.querySelectorAll('#standFour>*')){if(row.localName==='h3'){over=row.textContent.trim();continue}const ball=row.querySelector('.fb');if(ball)out.push([ball.lastElementChild.textContent.trim(),row.children[1].textContent.trim(),row.children[3].textContent.trim(),row.classList.contains('is-zone')?'':over])}return out},
  // The tiebreak guesses, side by side: whose, the guess, how far off.
  guesses:()=>[...document.querySelectorAll('#tbGuesses .sc-tbg-cell')].map(cell=>[...cell.children].map(part=>part.textContent.trim())),
  status:()=>document.querySelector('.sc-line-says')?.textContent.replace(/\s+/g,' ').trim()??'',
  live:()=>{const mark=document.getElementById('liveMark');return!!mark&&!mark.hidden},
  // Games: one line for each game on now, coming up and final.
  games:()=>({now:[...document.querySelectorAll('#gamesNow>*')].map(n=>n.textContent.replace(/\s+/g,' ').trim()),live:!document.getElementById('gamesLive').hidden,
    soon:document.getElementById('gamesSoon').hidden?0:document.querySelectorAll('#gamesSoonList .gm-row').length,final:document.getElementById('gamesFinal').hidden?0:document.querySelectorAll('#gamesFinalList .gm-row').length}),
  // Picks: the names over the columns, the groups, and how many games stand in each.
  picks:()=>{const table=document.querySelector('#picksGrid table'),groups=[];if(!table)return null
    for(const row of table.tBodies?table.tBodies[0].rows:table.querySelectorAll('tbody tr')){if(row.classList.contains('pk-band'))groups.push([row.textContent.trim(),0]);else if(row.querySelector('.pk-game')&&groups.length)groups.at(-1)[1]++}
    return{names:[...table.querySelectorAll('thead .fb-mark')].map(n=>n.textContent.trim()),groups}},
  // What if: the words on each side of a switch, and what the side is called.
  sides:()=>[...document.querySelectorAll('#whatifGames .wi-game button')].map(b=>[b.textContent.trim(),b.getAttribute('aria-label')??b.textContent.trim()]),
  progress:()=>document.getElementById('homeNextCount').textContent.trim(),
  // Whether the scores are in: the four are on screen, and the line at the top has stopped waiting.
  ready:()=>document.body.dataset.poolState==='ready'&&!!document.querySelector('#homeFour .sc-four')&&!/^(?:Loading|Getting|$)/.test(document.querySelector('.sc-line-says')?.textContent.trim()??'')
}

// ---- The week in each state of synthetic-week.mjs's score feed: what the top line, Standings, Home, Games and Picks say of it.
// stand: what the end zone is called, who is in it, the line over the list, and why what can still happen is not said.
// field: the answer over the field on Home, and how its places are to be read, as it is chalked at the foot of the turf.
// live: whether a game is being played, so whether the word may stand anywhere. games: on now (or waiting), coming up, final. ----
const EARLY='Sunday early \u00b7 Sun 1:00 PM',NIGHT='Sunday night \u00b7 Sun 8:20 PM'
export const STATES={
  pre:{live:false,field:['Everyone starts level.',''],status:/^Starts Sun 1:00 PM \u00b7 updated /,stand:['First place',/^$/,/^$/,/^$/],progress:'0 of 14 done',games:[0,14,0],picks:[[EARLY,8],[NIGHT,6]]},
  between:{live:false,field:['All four can still win it.','SO FAR'],status:/^5 of 14 done \u00b7 next Sun 1:00 PM \u00b7 updated /,stand:['First place',/^3 tied \u00b7 5\u20130$/,/^So far\. Official when every game is final\.$/,/^$/],progress:'5 of 14 done',games:[0,9,5],picks:[[EARLY,3],[NIGHT,6],['Final',5]]},
  live:{live:true,field:['On hold for now.','AS IT STANDS NOW'],status:/^1 game on \u00b7 2 games can\u2019t be checked \u00b7 updated /,stand:['First place',/^field-0021 \u00b7 6\u20130$/,/^As it stands now\. Official when every game is final\.$/,/^What can still happen is not said while a game is on hold\.$/],progress:'5 of 14 done',games:[3,6,5],picks:[['On now \u00b7 3rd 7:41',1],['Waiting',2],[NIGHT,6],['Final',5]]},
  duplicate:{live:true,field:['Scores are delayed.','LAST KNOWN'],status:/^1 game on \u00b7 2 games can\u2019t be checked \u00b7 updated /,stand:['First place',/^field-0021 \u00b7 6\u20130$/,/^Last known\. What can still happen is not said while scores are old\.$/,/^$/],progress:'5 of 14 done',games:[3,6,5],picks:[['On now \u00b7 3rd 7:41',1],['Waiting',2],[NIGHT,6],['Final',5]]},
  final:{live:false,field:['Not this week.',''],status:/^All 14 games are over \u00b7 updated /,stand:['First in week 13',/^3 tied \u00b7 11\u20133$/,/^$/,/^$/],progress:'14 of 14 done',games:[0,0,14],picks:[['Final',14]]}}
// The picture that is shared, in the words of its card (share-card.js).
export const SHARED={pre:/NOT STARTED \u2014 0 of 14 games final\./,between:/IN PROGRESS \u2014 5 of 14 games final\./,live:/INCOMPLETE \u2014 .*5 of 14 games final \u00b7 1 in progress \u00b7 1 halted\./,final:/FINAL \u2014 All 14 games final\./}
// A game nobody can be watching is never called live: the word may stand on the page only while a game is being played.
export const saysLive=text=>text.split('\n').filter(line=>/\bLIVE\b/.test(line)||/games still being played/i.test(line))
// The parts a script presses or types in; each is on the screen named with it (acceptance-reads.test.mjs).
export const PARTS={home:{field:'#homeField .fbf',answer:'#homeField .fbf-answer',pause:'#homeField .fbf-pause',win:'#homeField .fbf-win',pic:'#homeField .fbf-pic',ball:'#homeField .fbf-ball',card:'#homeField .fbf-card',strip:'#homeField a.fbf-strip',foot:'#homeField .fbf-foot'},
  standings:{all:'#everyEntry .ff-more',find:'#everyEntry input',filter:'#everyEntry select',row:'#everyEntry .ff-row',zone:'#standFour .sc-four.is-zone',note:'#standNote',guesses:'#tbGuesses',total:'#tbFact'},games:{refresh:'#refresh'},
  picks:{game:'#picksGrid .pk-game button'},whatif:{bar:'#whatifBar',side:'#whatifGames .wi-game button'},compare:{now:'.cp-now',find:'.cp-input'},share:{standings:'[data-share-card="pickem"]'}}
export const TABS=['home','standings','games','picks','more']
// Every screen and the tab it stands under. The way to one is its tab and then the link on it, as a person goes.
export const SCREENS={home:'',standings:'',games:'',picks:'',more:'',whatif:'standings',compare:'picks',season:'more',report:'more',rules:'more',alerts:'more',sheet:'more',how:'more',share:'more',survivor:'more'}
// Once every game is over Standings has nothing left to ask and hides its link to What if (screen-standings.js); the link under More stays.
export const underOf=(view,over)=>over&&view==='whatif'?'more':SCREENS[view]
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
// The names, guesses and distances of the tiebreak cells that reach past the screen, each with where its box stands.
export const strayed=()=>[...document.querySelectorAll('#tbGuesses .sc-tbg-cell>*')].map(n=>[n.textContent.trim(),n.getBoundingClientRect()]).filter(([,r])=>r.width&&(r.left<-.5||r.right>innerWidth+.5)).map(([words,r])=>`"${words}" stands from ${Math.round(r.left)} to ${Math.round(r.right)} of ${innerWidth}px`)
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

// ---- The field on Home, measured in the page, so for a real browser only, and at rest (no tour, no score being told: the
// camera of the tour draws the picture larger than it is). Where its window, every ball, the name written on it and every
// word painted on the picture stand, in pixels of the screen; and for a ball on the turf the yard line it lies on: the last
// line at or over its middle, by the number chalked on it (0: the goal line; before kickoff, when no line has a number, the
// lines are counted from the goal line). fieldFaults says what is wrong with it. ----
export const fieldBoxes=()=>{
  const f=document.querySelector('#homeField .fbf'),win=f?.querySelector('.fbf-win');if(!f||f.hidden||!win)return null
  const range=document.createRange(),box=r=>({left:r.left,right:r.right,top:r.top,bottom:r.bottom}),text=n=>n.textContent.replace(/\s+/g,' ').trim()
  const written=n=>{range.selectNodeContents(n);return box(range.getBoundingClientRect())},kind=n=>(n.classList[0]||n.parentElement.classList[0]||n.localName).replace(/^fbf-/,'')
  const lines=[...f.querySelectorAll('.fbf-band')].map(b=>({y:b.getBoundingClientRect().top+.75,n:/\d+/.exec(b.querySelector('.fbf-yd')?.textContent??'')?.[0]})).sort((a,b)=>a.y-b.y).map((l,i)=>({y:l.y,n:l.n==null?i:Number(l.n)}))
  const balls=[...f.querySelectorAll('.fbf-ball')].map(b=>{
    const ball=b.querySelector('.fb'),r=b.getBoundingClientRect(),where=['ez','turf','bench'].find(w=>b.classList.contains('is-'+w))??'',over=lines.filter(l=>l.y<=(r.top+r.bottom)/2+1)
    return{name:text(ball.lastElementChild),where,yard:where==='turf'?over.length?over[over.length-1].n:0:null,pencil:ball.classList.contains('is-out'),gold:ball.classList.contains('is-gold'),place:text(b.nextElementSibling),box:box(r),word:written(ball.lastElementChild)}})
  const words=[...f.querySelectorAll('.fbf-pic :is(.fbf-yd,.fbf-break>span,.fbf-small,.fbf-word,.fbf-need,.fbf-teams>span,.fbf-chalk>span,.fbf-stands,.fbf-out,.fbf-place)')]
    .filter(n=>text(n)&&n.getClientRects().length&&getComputedStyle(n).opacity!=='0'&&getComputedStyle(n.parentElement).opacity!=='0').map(n=>({text:text(n),kind:kind(n),box:written(n)})).filter(w=>w.box.right-w.box.left>=1)
  return{screen:innerWidth,win:box(win.getBoundingClientRect()),balls,words}
}
// What is wrong with a field as fieldBoxes read it, in words: a name that is not whole on its ball or not inside the window,
// a ball that reaches past the window, two balls that lie over each other, a word painted over a ball. Half a pixel is no
// fault: places are written in tenths of a pixel and a browser rounds them.
export const fieldFaults=read=>{
  if(!read)return['there is no field on Home']
  const KINDS={yd:'the number of a line',break:'a break in the lines',small:'the end zone\'s words',word:'the end zone\'s words',need:'what all need',teams:'what all need',chalk:'chalk',stands:'how it stands',out:'the bench\'s words',place:'a place'}
  const faults=[],px=n=>Math.round(n*10)/10,at=b=>`${px(b.left)} to ${px(b.right)} across and ${px(b.top)} to ${px(b.bottom)} down`
  const inside=(a,b,by)=>a.left>=b.left-by&&a.right<=b.right+by&&a.top>=b.top-by&&a.bottom<=b.bottom+by
  const over=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>.5&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.5
  if(read.balls.length!==4)faults.push(`${read.balls.length} balls are on the field, not your four`)
  read.balls.forEach((b,i)=>{
    if(!b.name)faults.push(`a ball ${b.where==='bench'?'on the bench':b.where==='ez'?'in the end zone':'on the turf'} has no name on it`)
    else if(!inside(b.word,b.box,1))faults.push(`${b.name} is not whole on its ball: the name stands ${at(b.word)}, the ball ${at(b.box)}`)
    if(!inside(b.word,read.win,.5)||b.word.left<-.5||b.word.right>read.screen+.5)faults.push(`${b.name}'s name is outside the window: it stands ${at(b.word)}, the window ${at(read.win)} on a screen of ${read.screen}px`)
    if(!inside(b.box,read.win,.5))faults.push(`${b.name}'s ball reaches past the window: it lies ${at(b.box)}, the window ${at(read.win)}`)
    for(const o of read.balls.slice(i+1))if(over(b.box,o.box))faults.push(`the balls of ${b.name} and ${o.name} lie over each other: ${at(b.box)} and ${at(o.box)}`)
    for(const w of read.words)if(over(b.box,w.box))faults.push(`"${w.text}" (${KINDS[w.kind]??w.kind}) is written over ${b.name}'s ball: the words stand ${at(w.box)}, the ball ${at(b.box)}`)
  })
  return faults
}
// Where each ball lies, for two fields to be compared: zone, yard line, leather or pencil, and the place under it. Not its
// pixels: while games are on the field keeps its height and the order of its balls from left to right, so a ball that a
// score moved lies on the same line as on a page opened afresh, and not always at the same spot on it.
export const fieldLie=read=>read.balls.map(b=>[b.name,b.where,b.yard,b.pencil?'pencil':b.gold?'gold':'leather',b.place]).sort((a,b)=>a[0]<b[0]?-1:1)
// The letters of the field made larger, as a phone's own text size makes them (letters `times` as large, the screen as it
// is). The field measures how large its letters really are with a probe (.fbf-probe, 100px asked for) when the window
// changes, and lays itself out for that at once; so the probe is given the larger size and the window is said to have
// changed, and then every letter the field shows is made that much larger than it asks for. Nothing is put back: the page
// is used for nothing else afterwards. What comes back is how much larger the field then takes its letters to be.
export const fieldLetters=times=>{
  const f=document.querySelector('#homeField .fbf'),probe=f.querySelector('.fbf-probe')
  probe.style.fontSize=100*times+'px';dispatchEvent(new Event('resize'))
  const walk=document.createTreeWalker(f,NodeFilter.SHOW_TEXT),own=new Set()
  for(let node=walk.nextNode();node;node=walk.nextNode())if(node.data.trim()&&!node.parentElement.closest('.pc-sr'))own.add(node.parentElement)
  const sizes=[...own].map(n=>{const style=getComputedStyle(n);return[n,parseFloat(style.fontSize),parseFloat(style.lineHeight)]})
  for(const [n,size,line] of sizes){n.style.fontSize=size*times+'px';if(line>0)n.style.lineHeight=line*times+'px'}
  return probe.getBoundingClientRect().width/100
}
// What moves on the field right now, in words: every animation and transition that is running in it. The clocks are left
// out: they are animations of nothing on a part nobody sees, and keep the time of what happens next (football-field.js).
export const fieldMoving=()=>{
  const f=document.querySelector('#homeField .fbf');if(!f)return[]
  return document.getAnimations().filter(a=>a.playState==='running'&&a.effect?.target&&f.contains(a.effect.target)&&!a.effect.target.classList.contains('fbf-clock'))
    .map(a=>(a.transitionProperty?'a transition of '+a.transitionProperty:a.animationName?'the animation '+a.animationName:'an animation')+' on '+(a.effect.target.getAttribute('class')||a.effect.target.localName)+(a.effect.pseudoElement||''))
}
// The marks the field sets on itself as it goes (data-tour, data-step, data-glide), kept from the moment fieldWatch is
// called: fieldSeen answers every value each of them took since, in order, so a part that lasted a moment is not missed.
export const fieldWatch=()=>{
  const f=document.querySelector('#homeField .fbf');window.fieldEye?.disconnect();window.fieldOld=[]
  window.fieldEye=new MutationObserver(list=>{for(const r of list)window.fieldOld.push([r.attributeName,r.oldValue])})
  window.fieldEye.observe(f,{attributes:true,attributeOldValue:true,attributeFilter:['data-tour','data-step','data-glide']})
}
export const fieldSeen=()=>{
  const f=document.querySelector('#homeField .fbf'),old=window.fieldOld;for(const r of window.fieldEye.takeRecords())old.push([r.attributeName,r.oldValue])
  // What a mark became is what it was before its next change, and at last what it is now.
  const took=name=>{const mine=old.filter(o=>o[0]===name);return mine.map((o,i)=>(i+1<mine.length?mine[i+1][1]:f.getAttribute(name))??'')}
  return{tour:took('data-tour'),step:took('data-step'),glide:took('data-glide')}
}
// ---- The field watched while it moves: from the moment tourWatch is called, every frame the browser draws is looked at,
// and what is wrong is kept in window.fieldTour.faults, once for each part and each kind of fault, with the moment it was
// first seen. What a person would call wrong, whichever part of the script did it:
//   a football, a name, a place, chalk or any other word is cut by the edge of the window while it can be seen
//   the card lies over any of them, or is seen while the camera moves
//   the words on the card name another ball than the one that is bright, or more than one ball is bright
//   the window is not as wide as the screen, or the picture is not as wide as its window
// stops: every time the card is wholly up, whom it names and what it says. widths: every width the picture was given.
// A part counts as seen from an opacity of .06, and two pixels are no fault: a frame falls between two places.
export const tourWatch=()=>{
  const f=document.querySelector('#homeField .fbf'),win=f.querySelector('.fbf-win'),pic=f.querySelector('.fbf-pic'),card=f.querySelector('.fbf-card'),range=document.createRange(),told=new Set()
  const log=window.fieldTour={faults:[],stops:[],news:[],widths:[],frames:0,stop:false},from=performance.now(),text=n=>n.textContent.replace(/[\s\u2060]+/g,' ').trim(),same=(a,b)=>a.toLowerCase()===b.toLowerCase()
  const at=()=>`${Math.round((performance.now()-from)/100)/10} s, ${f.dataset.tour}${f.dataset.step?' '+f.dataset.step:''}`,fault=(key,words)=>{if(told.has(key)||log.faults.length>=60)return;told.add(key);log.faults.push(`${words} (${at()})`)}
  const seen=n=>{let o=1;for(let e=n;e&&e!==win;e=e.parentElement)o*=parseFloat(getComputedStyle(e).opacity);return o}
  const place=n=>{if(n.classList.contains('fbf-ball')||!text(n))return n.getBoundingClientRect();range.selectNodeContents(n);return range.getBoundingClientRect()}
  const px=v=>Math.round(v*10)/10,on=r=>`${px(r.left)} to ${px(r.right)} across, ${px(r.top)} to ${px(r.bottom)} down`
  let camera=null,up=false,since=null
  const look=()=>{
    if(log.stop)return
    requestAnimationFrame(look)
    if(document.body.dataset.view!=='home'||f.hidden||!(win.clientWidth>0))return
    log.frames++
    const w=win.getBoundingClientRect(),c=card.getBoundingClientRect(),shown=parseFloat(getComputedStyle(card).opacity),now=getComputedStyle(pic).transform,moves=camera!==null&&now!==camera,screen=document.documentElement.clientWidth
    camera=now
    if(log.widths[log.widths.length-1]!==pic.style.width)log.widths.push(pic.style.width)
    if(screen<=640&&(Math.abs(w.left)>.6||Math.abs(w.right-screen)>.6))fault('window',`the window of the field stands ${px(w.left)} to ${px(w.right)} on a screen of ${screen}px`)
    if(Math.abs(parseFloat(pic.style.width)-w.width)>1)fault('picture',`the picture is laid out for ${pic.style.width} in a window of ${px(w.width)}px`)
    if(shown>.06&&moves)fault('moving',`the card is seen (${shown}) while the camera moves; it says "${text(card)}"`)
    const parts=[...pic.querySelectorAll('[data-part]')].map(n=>({n,key:n.getAttribute('data-part'),o:n.hidden?0:seen(n)})).filter(p=>p.o>=.06)
    for(const p of parts){
      const r=place(p.n);if(!(r.width>0))continue
      const what=text(p.n)?`"${text(p.n)}"`:p.key
      if(r.left<w.left-2||r.right>w.right+2||r.top<w.top-2||r.bottom>w.bottom+2)fault('cut '+p.key,`${what} (${p.key}) is cut by the window: it stands ${on(r)}, the window ${on(w)}`)
      if(shown>.06&&Math.min(r.right,c.right)-Math.max(r.left,c.left)>2&&Math.min(r.bottom,Math.min(c.bottom,w.bottom))-Math.max(r.top,c.top)>2)fault('under '+p.key,`the card ("${text(card)}") lies over ${what} (${p.key}): it stands ${on(r)}, the card ${on(c)}`)
    }
    // A card over the whole field (a score, the first kickoff) never takes first place out of sight.
    if(shown>.06&&(f.dataset.step==='game'||f.dataset.mark==='off')&&f.dataset.cam==='home')for(const n of pic.querySelectorAll('.fbf-small,.fbf-word'))if(!n.hidden&&text(n)&&seen(n)<.5)fault('first place',`"${text(n)}" in the end zone is gone while the card says "${text(card)}"`)
    // A card over the whole field leaves what every one of them needs in sight, the words and the teams, and so many of the
    // footballs that can still win that it is not a field without any. The one that is about nobody (the first kickoff) leaves
    // all of those there, and the chalk that says what each needs.
    const calm=!f.dataset.step&&f.dataset.tour==='hold'&&f.dataset.mark==='off'
    if(shown>.06&&(f.dataset.step==='game'||calm)&&f.dataset.cam==='home'){
      const still=[...pic.querySelectorAll('.fbf-ball.is-turf')]
      for(const n of [...pic.querySelectorAll('.fbf-need,.fbf-teams'),...(calm?[...pic.querySelectorAll('.fbf-chalk'),...still]:[])])if(!n.hidden&&text(n)&&seen(n)<.5)fault('needed '+n.getAttribute('data-part'),`"${text(n)}" is gone while the card says "${text(card)}"`)
      if(still.length&&![...still,...pic.querySelectorAll('.fbf-ball.is-ez')].some(n=>seen(n)>=.5))fault('no ball',`none of the footballs that can still win is seen while the card says "${text(card)}"`)
    }
    // The ground: turf down to the foot of the window, and over it the bench, but never an empty one: with nobody and no words to
    // be seen on it, it is a patch under the turf, pale in the light and black in the dark. While balls travel it may be on its way.
    if(f.dataset.glide!=='on'){
      const bench=pic.querySelector('.fbf-bench'),b=bench?.getBoundingClientRect(),sat=!!pic.querySelector('.fbf-ball.is-bench'),turf=Math.max(...[...pic.querySelectorAll('.fbf-band')].map(n=>n.getBoundingClientRect().bottom))
      const on=[...pic.querySelectorAll('.fbf-out,.fbf-ball.is-bench')].some(n=>!n.hidden&&seen(n)>=.06)
      if(b&&b.top<w.bottom-1&&(sat?!on&&seen(bench)>.3:seen(bench)>.06))fault('ground',`an empty bench lies ${px(w.bottom-b.top)}px high under the turf`)
      if(turf<w.bottom-1)fault('foot',`the ground ends ${px(w.bottom-turf)}px over the foot of the window`)
    }
    // The page as it opens, not scrolled: the games strip stands over the tabs, and so does a card.
    const nav=document.querySelector('.bottom-nav')?.getBoundingClientRect(),strip=f.querySelector('.fbf-strip'),edge=nav?.height>0?nav.top:innerHeight
    if(!(window.scrollY>0)){
      const s=strip&&!strip.hidden&&strip.getBoundingClientRect();if(s?.height>0&&s.bottom>edge+1)fault('strip',`the games strip is ${px(s.bottom-edge)}px under the tabs`)
      if(shown>.06&&Math.min(c.bottom,w.bottom)>edge+1)fault('card under the tabs',`the card ("${text(card)}") is ${px(Math.min(c.bottom,w.bottom)-edge)}px under the tabs`)
    }
    // How long the card of a score stands there to be read. (A stop's card may still be going down as a score arrives.)
    const news=shown>.97&&f.dataset.step==='game'&&card.classList.contains('is-news')
    if(news&&since===null)since=performance.now()
    if(!news&&since!==null){log.news.push(Math.round(performance.now()-since));since=null}
    // The words and the light. The card of a score names no ball.
    const whole=shown>.97&&!moves,naming=whole&&!f.dataset.step&&(f.dataset.tour==='hold'||f.dataset.tour==='show')
    if(naming){
      const who=text(card.querySelector('.fbf-who')),balls=parts.filter(p=>p.key.startsWith('ball:')),bright=balls.filter(p=>p.o>.9).map(p=>text(p.n)),all=[...pic.querySelectorAll('.fbf-ball')].map(text),mine=all.find(name=>same(name,who))
      const zone=[...pic.querySelectorAll('.fbf-ball.is-ez')].map(text)
      if(mine&&!(bright.length===1&&same(bright[0],who)))fault('words '+who,`the card names ${who}, and what is bright is ${bright.join(' and ')||'no ball'}`)
      // A card about nobody (the first kickoff, delayed scores) stands over the whole field, with no light on anything.
      if(!mine&&f.dataset.mark!=='off'&&bright.some(name=>!zone.includes(name)))fault('words '+who,`the card is about first place (${who}), and ${bright.join(' and ')} is bright`)
      if(!up)log.stops.push({who:mine??(f.dataset.mark==='off'?'the field':'first place'),says:[...card.children].map(text),at:at()})
    }
    up=naming
  }
  requestAnimationFrame(look)
}
// ---- A screenshot of one ball, looked at in Node: is its leather painted? Of the middle of the picture (the ball without
// its ends and its rim), the share of pixels that are leather brown: red over green over blue, and neither the turf, the
// end zone's gold, the paper of the bench nor the cream of the letters. A ball whose leather is missing shows what is
// under it and has none; a pencil ball has none either. most: the commonest colour there, for whoever reads a failure.
export function pixels(png){
  const sign=[137,80,78,71,13,10,26,10];if(png.length<33||sign.some((b,i)=>png[i]!==b))throw new Error('not a PNG')
  let at=8,wide=0,tall=0,depth=0,kind=0,laced=0;const data=[]
  while(at+8<=png.length){
    const size=png.readUInt32BE(at),type=png.toString('latin1',at+4,at+8),body=png.subarray(at+8,at+8+size);at+=12+size
    if(type==='IHDR'){wide=body.readUInt32BE(0);tall=body.readUInt32BE(4);depth=body[8];kind=body[9];laced=body[12]}else if(type==='IDAT')data.push(body);else if(type==='IEND')break
  }
  if(depth!==8||(kind!==2&&kind!==6)||laced)throw new Error(`a PNG of ${depth} bits, colour type ${kind}${laced?', interlaced':''} is not read here`)
  const n=kind===6?4:3,row=wide*n,raw=inflateSync(Buffer.concat(data)),out=Buffer.alloc(row*tall)
  for(let y=0;y<tall;y++){
    const filter=raw[y*(row+1)],from=y*(row+1)+1,to=y*row
    for(let x=0;x<row;x++){
      const a=x>=n?out[to+x-n]:0,b=y?out[to+x-row]:0,c=x>=n&&y?out[to+x-row-n]:0,p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c)
      out[to+x]=raw[from+x]+(filter===0?0:filter===1?a:filter===2?b:filter===3?(a+b>>1):pa<=pb&&pa<=pc?a:pb<=pc?b:c)&255
    }
  }
  return{wide,tall,at:(x,y)=>[out[y*row+x*n],out[y*row+x*n+1],out[y*row+x*n+2]]}
}
export const isLeather=([r,g,b])=>r>=45&&g>=r*.38&&g<=r*.68&&b>=g*.28&&b<=g*.66
export function leather(png){
  const {wide,tall,at}=pixels(png),seen=new Map();let brown=0,all=0
  for(let y=Math.floor(tall*.25);y<Math.ceil(tall*.75);y++)for(let x=Math.floor(wide*.2);x<Math.ceil(wide*.8);x++){
    const colour=at(x,y),key=colour.map(v=>v>>3<<3).join(',');all++;if(isLeather(colour))brown++;seen.set(key,(seen.get(key)||0)+1)
  }
  return{share:all?brown/all:0,wide,tall,most:'rgb('+([...seen].sort((a,b)=>b[1]-a[1])[0]?.[0]??'')+')'}
}

// ---- Measured in the page, so for a real browser only: what is cut off, too wide, too small to press or in the wrong letters on
// the screen shown now. {bad, look}: bad fails a run; look is printed for a person, because it may be meant. ----
export const measure=()=>{
  const bad=new Set(),look=new Set(),wide=document.documentElement.scrollWidth-innerWidth,panel=document.querySelector('.view-panel:not([hidden])'),dialog=document.querySelector('dialog[open]')
  const say=n=>(n.id?'#'+n.id:n.localName+(typeof n.className==='string'&&n.className?'.'+n.className.trim().split(/\s+/).join('.'):''))
  const shown=n=>n.checkVisibility?n.checkVisibility({visibilityProperty:true}):n.getClientRects().length>0
  if(wide>0)bad.add(`the page is ${wide}px wider than the screen`)
  // Every word against each box that would cut it off, and against the screen. Words kept for screen readers alone are left out; a box that can be moved sideways cuts nothing off.
  const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),range=document.createRange()
  for(let node=walk.nextNode();node;node=walk.nextNode()){
    if(!node.data.trim()||!shown(node.parentElement)||node.parentElement.closest('.pc-sr,script,style,option')||dialog&&!dialog.contains(node))continue
    range.selectNodeContents(node);const r=range.getBoundingClientRect();if(r.width<1)continue
    // A word that a box cuts off is told by that box; that it would also run off the screen without the box is not a second fault.
    let moves=false,cut=false
    for(let box=node.parentElement;box&&box!==document.body;box=box.parentElement){
      const style=getComputedStyle(box),flow=style.overflowX,b=box.getBoundingClientRect()
      if(b.width<=1||b.height<=1){moves=true;break}
      if(flow==='auto'||flow==='scroll'){moves=true;break}
      if((flow==='hidden'||flow==='clip')&&(r.right>b.right+1||r.left<b.left-1)){bad.add(`"${node.data.trim().slice(0,40)}" is cut off by ${say(box)} (${Math.round(r.width)}px in ${Math.round(b.width)}px)`);cut=true;break}
    }
    if(!moves&&!cut&&(r.right>innerWidth+1||r.left<-1))bad.add(`"${node.data.trim().slice(0,40)}" runs off the screen`)
  }
  // A name on its football, or beside its small one, is in the display face, in letters that can be read (11px or more), and
  // whole on the ball: no wider than the ball itself. On leather it stands out from the brown around it, whatever its colour.
  const light=c=>{const v=c.map(x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4});return.2126*v[0]+.7152*v[1]+.0722*v[2]},LEATHER=light([138,74,34])
  for(const n of (dialog||panel||document).querySelectorAll('.fb>span,.fb-mark>span')){
    if(!shown(n)||!n.textContent.trim())continue
    const style=getComputedStyle(n),on=n.parentElement,name=n.textContent.trim();if(!/League Gothic/.test(style.fontFamily))bad.add(`${name} on ${say(on.parentElement)} is written in ${style.fontFamily.split(',')[0]}`)
    if(parseFloat(style.fontSize)<10.9)bad.add(`${name} on ${say(on.parentElement)} is in letters of ${Math.round(parseFloat(style.fontSize)*10)/10}px`)
    if(on.classList.contains('fb')){range.selectNodeContents(n);const r=range.getBoundingClientRect(),b=on.getBoundingClientRect();if(r.width>b.width*.72)bad.add(`${name} is ${Math.round(r.width)}px wide on a ball of ${Math.round(b.width)}px`)
      const ink=light(style.color.match(/[\d.]+/g).slice(0,3).map(Number)),ratio=(Math.max(ink,LEATHER)+.05)/(Math.min(ink,LEATHER)+.05);if(!on.classList.contains('is-out')&&ratio<4.5)bad.add(`${name} on ${say(on.parentElement)} is ${style.color} on leather, ${ratio.toFixed(1)} to 1`)}
  }
  // What is pressed is 44px tall and on the screen. A link inside a sentence is as tall as its line.
  for(const n of document.querySelectorAll('button,a[href],input,select,summary,[role=button]')){
    if(!shown(n)||n.closest('.pc-sr')||dialog&&!dialog.contains(n))continue
    const r=n.getBoundingClientRect();if(r.width<=1||r.height<=1)continue
    // A football that the camera of the tour has left out is faded and cannot be pressed until the camera is home again (football-field.css, .is-cut).
    if((r.right>innerWidth+.5||r.left<-.5)&&!(n.matches('.fbf-ball.is-cut')&&getComputedStyle(n).pointerEvents==='none'))bad.add(`${say(n)} stands off the screen`)
    // A football can be pressed a little over and under itself too (football-field.css, .fbf-ball::after).
    const more=n.matches('.fbf-ball')?getComputedStyle(n,'::after'):null,reach=more?Math.max(0,-parseFloat(more.top)||0)+Math.max(0,-parseFloat(more.bottom)||0):0,tall=r.height*(1+reach/(n.offsetHeight||1))
    if(tall<43.5)(n.closest('p,li')||n.type==='checkbox'||n.localName==='a'&&!n.matches('.sc-row,.sc-back')?look:bad).add(`${say(n)} is ${Math.round(tall*10)/10}px tall`)
  }
  return{bad:[...bad].slice(0,8),look:[...look].slice(0,8)}
}
