// What if and Season, on the page as it ships.
// The foundation build left this suite for the builder of these screens. page() is the page as it ships with the shell and
// every screen module on it (test-support/screen-page.mjs); week() and sceneOf() make a week in any state
// (test-support/scene-fixture.mjs). Read back what a visitor could read, and hold a refresh with nothing new to no work.
process.env.TZ='America/New_York'
import test from 'node:test'
import assert from 'node:assert/strict'
import {page} from './test-support/screen-page.mjs'
import {week,sceneOf,NOW,GAMES} from './test-support/scene-fixture.mjs'

const VIEWS=['whatif', 'season']

test('each of these screens opens with its heading and words under it, before a week is on screen and after; a scene that did not change costs it nothing',async()=>{
  for(const view of VIEWS){
    const p=await page(view),panel=p.panel(view)
    assert.equal(panel.hidden,false);assert(panel.querySelector('h1').textContent.trim().length>2,`${view} has its heading`)
    assert(panel.seen.replace(panel.querySelector('h1').seen,'').trim().length>10,`${view} says something under its heading before the week is on screen`)
    const scene=sceneOf(week({games:GAMES}),{now:NOW})
    p.tell(scene);assert(panel.seen.trim().length>10,`${view} with a week on screen`)
    const before=p.doc.work;p.tell(scene);assert.equal(p.doc.work,before,`${view}: the same scene again is no work`)
  }
})

// ---- What if.
import {readFileSync} from 'node:fs'
import {fieldRace} from './field-race.js'
import {tiesOf,placeWords} from './field-track.js'
import {FULL_MAX,openGames,whyNot,raceKey,chosenKey,kept,leftWords,switchPlan,ending,cellWords,endingsPlan,lanesPlan,lanesAlt,sansWidth,LANE,MAX_COLS} from './screen-whatif.js'
import {FOUR,iso} from './test-support/scene-fixture.mjs'

const read=path=>readFileSync(new URL('./'+path,import.meta.url),'utf8')
const soon=g=>({away:g.away,home:g.home,state:'soon',kickoff:g.kickoff,tiebreak:g.tiebreak})
const PRE=GAMES.map(soon),FINAL=GAMES.map(g=>g.state==='live'?{...g,state:'final',clock:undefined}:g),game=(i,change)=>GAMES.map((g,j)=>j===i?{...g,...change}:g)
const chase={field:0,others:[{name:'field-0147',picks:['DET','NYG','HOU','TEN'],guess:47}]}
const BANNED=/T-\d|\bTB\b|PENDING|ALIVE|tracked entries|swing|revision|\bfeed\b|slate|0 back|—/
// The switches of the page: [[label of the game, [side, pressed]...]...], and a press on one of them.
const switches=p=>p.$('whatifGames').querySelectorAll('.wi-game').map(g=>[g.getAttribute('aria-label'),...g.querySelectorAll('button').map(b=>[b.textContent,b.getAttribute('aria-pressed')])])
const press=(p,team)=>p.$('whatifGames').querySelectorAll('button').find(b=>b.textContent.split(' ')[0]===team).click()
const fourRows=p=>p.$('whatifFour').children.map(r=>[r.className,...r.children.map(c=>c.seen)])
const cells=p=>p.$('whatifEndsBody').children.map(tr=>tr.children.map(c=>c.tag==='th'?c.seen:[c.className,c.children[0].getAttribute('aria-pressed'),...c.children[0].children.map(x=>x.seen)]))
// A scene whose projection counts how often it is asked.
const counted=scene=>{const ask=scene.ask;scene.asked=0;scene.ask=chosen=>{scene.asked++;return ask(chosen)};return scene}
// Sixteen games before kickoff in four windows, the last one the tiebreak game.
const SIXTEEN=Array.from({length:16},(_,i)=>({away:'A'+i,home:'H'+i,state:'soon',kickoff:i<1?'2026-12-03T18:00:00Z':i<9?'2026-12-06T18:00:00Z':i<14?'2026-12-06T21:25:00Z':'2026-12-07T01:20:00Z',tiebreak:i===15}))
const FOUR16={A:[...SIXTEEN.map(g=>g.away),40],B:[...SIXTEEN.map((g,i)=>i%2?g.home:g.away),44],C:[...SIXTEEN.map(g=>g.home),50],D:[...SIXTEEN.map((g,i)=>i%3?g.home:g.away),38]}

test('What if as approved, two games on: a switch for each, the ending in gold when one of the four is first, one true sentence, the four with where they are now, and all four endings',async()=>{
  const p=await page('whatif');p.tell(sceneOf(week(chase)))
  assert.deepEqual([p.seen('whatifFact'),p.seen('whatifLede'),p.$('whatifWhy').hidden],['2 games open','Tap a winner for each game still open. Nothing here changes the real standings.',true])
  assert.deepEqual(switches(p),[['HOU at IND, 14 to 10 now',['HOU wins','false'],['IND wins','false']],['JAX at TEN, 20 to 24 now, the tiebreak game',['JAX wins','false'],['TEN wins','false']]])
  assert.deepEqual(p.$('whatifGames').querySelectorAll('.wi-now').map(n=>n.seen),['HOU 14, IND 10 now','JAX 20, TEN 24 now · tiebreak game'])
  assert.deepEqual(p.$('whatifGames').querySelectorAll('.wi-game').map(g=>g.getAttribute('role')),['group','group'])
  // Nothing picked: the result waits, Reset has nothing to do, and the table of endings is already there to pick from.
  assert.deepEqual([p.seen('whatifSum'),p.$('whatifReset').disabled,p.$('whatifResult').hidden,p.seen('whatifEmpty')],['0 of 2 picked',true,true,'Tap a winner for one game or more above and where your four would land shows here.'])
  assert.deepEqual([p.$('whatifEnds').hidden,p.seen('whatifEndsTitle'),p.$('whatifEndsHead').children.map(c=>[c.tag,c.scope,c.seen])],[false,'All four endings',[['td','',''],['th','col','JAX wins'],['th','col','TEN wins']]])
  assert.deepEqual(cells(p),[['HOU wins',['','false','D.C., JC, DJS tied 1st','4 tied for 1st at 3–1','Thaddeus 5th'],['','false','D.C., JC, DJS, Thaddeus tied 2nd','field-0147 1st at 4–0','']],
    ['IND wins',['','false','D.C., DJS tied 1st','2 tied for 1st at 4–0','JC, Thaddeus tied 3rd'],['','false','D.C., DJS, Thaddeus tied 1st','4 tied for 1st at 3–1','JC 5th']]])
  assert.deepEqual(p.$('whatifEndsBody').querySelectorAll('b').filter(b=>b.classList.contains('is-gold')).map(b=>b.seen),['D.C., JC, DJS tied 1st','D.C., DJS tied 1st','D.C., DJS, Thaddeus tied 1st'],'gold only where one of the four would be first')
  // IND and JAX, as in the picture.
  press(p,'IND');press(p,'JAX')
  assert.deepEqual(switches(p).map(g=>g.slice(1).map(s=>s[1])),[['false','true'],['true','false']])
  assert.deepEqual([p.seen('whatifSum'),p.$('whatifSum').className,p.$('whatifReset').disabled,p.$('whatifSum').getAttribute('aria-live')],['2 of 2 picked · D.C. and DJS tied for 1st','is-gold',false,'polite'])
  assert.deepEqual([p.seen('whatifHead'),p.$('whatifHead').className],['D.C. and DJS tied for 1st','sc-headline is-gold'])
  assert.equal(p.seen('whatifSays'),'They would be the only two at 4–0. The tiebreak total decides which of them is in front, and it is not known until JAX–TEN ends, so this says tied.')
  assert.deepEqual([p.seen('whatifLead'),p.$('whatifLead').className,p.$('whatifLeadTag').hidden],['D.C. and DJS · 4–0 1st','wi-lead is-gold',false])
  assert.deepEqual(fourRows(p),[['sc-four is-gold','D.C.','tied 1st','4–0','now 5th · up 4 places','tied for first'],['sc-four is-gold','DJS','tied 1st','4–0','now 2nd · up 1 place','tied for first'],
    ['sc-four','JC','tied 3rd','2–2','now 4th · up 1 place','2 behind'],['sc-four','Thaddeus','tied 3rd','2–2','now 3rd · no change','2 behind']])
  assert.deepEqual(p.$('whatifFour').children.map(r=>r.children[0].className),['sc-plate is-gold','sc-plate is-gold','sc-plate','sc-plate'])
  assert.deepEqual(cells(p)[1][1].slice(0,2),['is-on','true'],'the ending that is picked is marked in the table');assert.equal(cells(p).flat().filter(c=>c[1]==='true').length,1)
  assert.equal(p.$('whatifAlt').textContent,'By wins behind first place: D.C. would be tied 1st, tied for first (now 5th); DJS would be tied 1st, tied for first (now 2nd); JC would be tied 3rd, 2 behind (now 4th); Thaddeus would be tied 3rd, 2 behind.')
  assert.equal(p.$('whatifLanes').parentNode.getAttribute('aria-hidden'),'true','the drawing is for the eye; the sentence and the rows say it')
  // A cell of the table picks its ending; the chosen side tapped again lets its game go; Reset empties.
  p.$('whatifEndsBody').querySelectorAll('button')[1].click()
  assert.deepEqual([switches(p).map(g=>g.slice(1).map(s=>s[1])),p.seen('whatifHead'),p.$('whatifHead').className],[[['true','false'],['false','true']],'D.C., JC, DJS and Thaddeus tied 2nd','sc-headline'])
  assert.equal(p.seen('whatifSays'),'field-0147 would be alone in first at 4–0. Your best would be D.C., JC, DJS and Thaddeus, 2 behind. Entries level on wins are shown tied, because the tiebreak total is not known until JAX–TEN ends.')
  assert.deepEqual([p.seen('whatifLead'),p.$('whatifLead').className,p.$('whatifLeadTag').hidden],['field-0147 · 4–0','wi-lead',true],'no gold when none of the four is first')
  press(p,'TEN');assert.deepEqual([switches(p).map(g=>g.slice(1).map(s=>s[1])),p.seen('whatifSum')],[[['true','false'],['false','false']],'1 of 2 picked · DJS 2nd'])
  assert.equal(p.seen('whatifSays'),'field-0147 would be alone in first at 4–0. Your best would be DJS, 2 behind. The tiebreak uses the JAX–TEN total as it stands, 44. JAX–TEN has no winner picked and counts as it stands now.')
  p.$('whatifReset').click();assert.deepEqual([p.seen('whatifSum'),p.$('whatifReset').disabled,p.$('whatifResult').hidden,switches(p).flat(2).includes('true')],['0 of 2 picked',true,true,false])
  assert.doesNotMatch(p.panel('whatif').seen,BANNED)
})

test('every answer of What if is fieldRace itself: the places, records and distances on screen are those of the same pool with the picked games really over',async()=>{
  const p=await page('whatif'),base=week({field:40,others:chase.others}),scene=sceneOf(base);p.tell(scene)
  const sides=[null,'away','home'],over=(g,side)=>({...g,state:'final',clock:undefined,as:side==='away'?1:0,hs:side==='home'?1:0})
  for(const a of sides)for(const b of sides){
    if(!a&&!b)continue
    p.$('whatifReset').click()
    if(a)press(p,GAMES[2][a]);if(b)press(p,GAMES[3][b])
    // The same pool with those games final. The tiebreak game's picked result has no total, so it is ranked without one.
    const direct=week({field:40,others:chase.others,games:GAMES.map((g,i)=>i===2&&a?over(g,a):i===3&&b?over(g,b):g)})
    const model=b?fieldRace({...direct.race,designated:-1}):direct.model,ties=tiesOf(model)
    const want=model.rows.filter(r=>r.mine).map(r=>[r.name,placeWords(r,ties),r.w+'–'+r.l,r.lead?(ties.get(1)>1?'tied for first':'in front'):r.back?r.back+' behind':'level on wins'])
    assert.deepEqual(fourRows(p).map(r=>[r[1],r[2],r[3],r[5]]),want,`${a||'as it stands'} and ${b||'as it stands'}`)
    assert.deepEqual(fourRows(p).map(r=>r[0]==='sc-four is-gold'),model.rows.filter(r=>r.mine).map(r=>r.lead),'gold is first place in the pool and nothing else')
    assert.equal(p.$('whatifHead').classList.contains('is-gold'),model.leaders.some(r=>r.mine))
    // Where each is now is the race as it stands, and the move is the difference of the two places.
    const now=new Map(scene.model.rows.map(r=>[r.name,r]))
    for(const [r,row] of model.rows.filter(r=>r.mine).map((r,i)=>[r,fourRows(p)[i]])){const d=now.get(r.name).rank-r.rank;assert.equal(row[4],'now '+placeWords(now.get(r.name),scene.ties)+' · '+(d>0?`up ${d} place${d===1?'':'s'}`:d<0?`down ${-d} place${d===-1?'':'s'}`:'no change'))}
  }
  // And each cell of the table is the answer for its two sides.
  const table=endingsPlan(scene,{},pick=>scene.ask(pick));assert.deepEqual(table.rows.map(r=>r.cells.map(c=>c.pick)),[[{2:'away',3:'away'},{2:'away',3:'home'}],[{2:'home',3:'away'},{2:'home',3:'home'}]])
  for(const row of table.rows)for(const c of row.cells){const {pick,key,on,...words}=c;assert.deepEqual(words,cellWords(scene.ask(pick)))}
})

test('level entries: with the tiebreak game picked they say tied and why; with it left alone the total as it stands is used and said; before it starts, or called off, that is said too',()=>{
  const live=sceneOf(week(chase)),says=(scene,chosen)=>ending(scene,scene.ask(chosen),chosen).says
  assert.deepEqual(says(live,{2:'home',3:'away'}),['They would be the only two at 4–0.','The tiebreak total decides which of them is in front, and it is not known until JAX–TEN ends, so this says tied.'])
  assert.deepEqual(says(live,{3:'home'}),['field-0147 would be alone in first at 4–0. Your best would be D.C., JC, DJS and Thaddeus, 2 behind.','Entries level on wins are shown tied, because the tiebreak total is not known until JAX–TEN ends.','HOU–IND has no winner picked and counts as it stands now.'])
  // DJS is first on the tiebreak as it stands, and three more have the same wins: "the only one" would not be true.
  assert.deepEqual(says(live,{2:'home'}),['DJS would be first at 3–1, in front of 3 entries level on wins.','The tiebreak uses the JAX–TEN total as it stands, 44.','JAX–TEN has no winner picked and counts as it stands now.'])
  assert.deepEqual(says(live,{2:'away'}),['field-0147 would be alone in first at 4–0. Your best would be DJS, 2 behind.','The tiebreak uses the JAX–TEN total as it stands, 44.','JAX–TEN has no winner picked and counts as it stands now.'])
  // The tiebreak game still to come: no total yet, so level entries share a place, and a game not started counts for nobody.
  const later=sceneOf(week({...chase,games:[GAMES[0],GAMES[1],GAMES[2],soon(GAMES[3])]}))
  assert.deepEqual(says(later,{2:'home'}),['They would be the only two at 3–0.','JAX–TEN has not started, so there is no tiebreak total yet and level entries are shown tied.','JAX–TEN has no winner picked and has not started, so it is not counted at all.'])
  // The tiebreak game called off: no tiebreak this week.
  const off=sceneOf(week({...chase,games:game(3,{state:'void'})}))
  assert.deepEqual(says(off,{2:'home'}),['They would be the only two at 3–0.','JAX–TEN was called off, so there is no tiebreak and level entries share a place.'])
  // How the games without a pick count, in every mix.
  const mix=sceneOf(week({...chase,games:[GAMES[0],{...GAMES[1],state:'live',clock:'2:00 - 4th'},GAMES[2],soon(GAMES[3])]}))
  assert.equal(says(mix,{1:'home'}).at(-1),'Of the games without a picked winner, HOU–IND counts as it stands now and JAX–TEN has not started, so it is not counted at all.')
  const pre=sceneOf(week({...chase,games:PRE}));assert.deepEqual(says(pre,{0:'away'}),['D.C., JC and DJS would share first place with 1 other entry at 1–0.','JAX–TEN has not started, so there is no tiebreak total yet and level entries are shown tied.','The 3 games without a picked winner have not started, so they are not counted at all.'])
  const three=sceneOf(week({...chase,games:[GAMES[0],{...GAMES[1],state:'live',clock:'2:00 - 4th'},GAMES[2],GAMES[3]]}));assert.deepEqual(says(three,{1:'home'}).slice(1),['The tiebreak uses the JAX–TEN total as it stands, 44.','The 2 games without a picked winner count as they stand now.'])
  for(const s of [...says(live,{3:'home'}),...says(later,{2:'home'}),...says(off,{2:'home'}),...says(mix,{1:'home'}),...says(pre,{0:'away'}),...says(three,{1:'home'})]){assert.match(s,/^\S.*\.$/,s);assert.doesNotMatch(s,BANNED)}
})
