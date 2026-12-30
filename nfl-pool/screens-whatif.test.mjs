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
const BANNED=/T-\d|\bTB\b|PENDING|ALIVE|tracked entries|swing|revision|\bfeed\b|slate|0 back|\u2014/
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

test('What if in every state of a week: loading, before kickoff with sixteen games, first games on, between windows, one game left, three left, and an entry without picks',async()=>{
  const p=await page('whatif'),hiddenAll=()=>[p.$('whatifBar').hidden,p.$('whatifThen').hidden,p.$('whatifEnds').hidden,p.$('whatifGames').children.length]
  // Loading: it says so and offers nothing.
  assert.deepEqual([p.seen('whatifWhy'),p.$('whatifLede').hidden,...hiddenAll()],['Loading the week…',true,true,true,true,0])
  // Before kickoff, sixteen games: compact switches under each kickoff, the team alone on each side, and no table.
  p.tell(sceneOf(week({games:SIXTEEN,four:FOUR16,field:30})))
  assert.deepEqual([p.seen('whatifFact'),p.$('whatifGames').className,p.$('whatifBar').className,p.seen('whatifSum'),p.$('whatifEnds').hidden],['16 games open','wi-games is-compact','wi-bar is-sticky','0 of 16 picked',true])
  assert.deepEqual(p.$('whatifGames').children.map(g=>[g.children[0].seen,g.children[1].children.length]),[['Thu 1:00 PM',1],['Sun 1:00 PM',8],['Sun 4:25 PM',5],['Sun 8:20 PM',2]])
  assert.deepEqual(switches(p)[0],['A0 at H0, Thu 1:00 PM',['A0','false'],['H0','false']]);assert.deepEqual(switches(p)[15],['A15 at H15, Sun 8:20 PM, the tiebreak game',['A15','false'],['H15','false']])
  assert.deepEqual(p.$('whatifGames').querySelectorAll('button').slice(0,2).map(b=>b.getAttribute('aria-label')),['A0 wins','H0 wins'],'a compact side still says what it picks')
  assert.deepEqual(p.$('whatifGames').querySelectorAll('.wi-now').filter(n=>!n.hidden).map(n=>n.seen),['tiebreak game'])
  assert.equal(p.seen('whatifEmpty'),'Tap a winner for one game or more above and where your four would land shows here. Before kickoff nobody has a place yet.')
  press(p,'A0');press(p,'H15')
  assert.deepEqual([p.seen('whatifSum'),p.seen('whatifHead'),p.$('whatifHead').className],['2 of 16 picked · B alone in 1st','B alone in 1st','sc-headline is-gold'])
  assert.equal(p.seen('whatifSays'),'B would be the only one at 2–0. Entries level on wins are shown tied, because the tiebreak total is not known until A15–H15 ends. The 14 games without a picked winner have not started, so they are not counted at all.')
  assert.deepEqual(fourRows(p).map(r=>r.slice(1)),[['B','1st','2–0','no place yet','in front'],['A','tied 2nd','1–1','no place yet','1 behind'],['C','tied 2nd','1–1','no place yet','1 behind'],['D','tied 2nd','1–1','no place yet','1 behind']])
  assert.equal(p.$('whatifRows').querySelectorAll('.wi-ghost').filter(n=>!n.hidden).length,0,'nobody has a place now, so no outline is drawn')
  // First games on, more than four open: the games being played stand under "On now" with their scores.
  const on=SIXTEEN.slice(0,6).map((g,i)=>i===0?{...g,state:'final',as:20,hs:10}:i<3?{...g,state:'live',as:7*i,hs:3,clock:'5:00 - 2nd'}:{...g,tiebreak:i===5})
  p.tell(sceneOf(week({games:on,four:Object.fromEntries(Object.entries(FOUR16).map(([k,v])=>[k,[...v.slice(0,6),v[16]]])),field:30})))
  assert.deepEqual(p.$('whatifGames').children.map(g=>g.children[0].seen),['On now','Sun 1:00 PM']);assert.deepEqual(switches(p).slice(0,2),[['A1 at H1, 7 to 3 now',['A1 7','false'],['H1 3','false']],['A2 at H2, 14 to 3 now',['A2 14','false'],['H2 3','false']]])
  assert.deepEqual([p.seen('whatifSum'),p.$('whatifEnds').hidden],['0 of 5 picked',true],'the picks of the week before are gone with it, and five games have no table')
  // Between windows: two games over, two to come. Full switches that say when, and the table of four endings.
  p.tell(sceneOf(week({...chase,games:[GAMES[0],GAMES[1],soon(GAMES[2]),soon(GAMES[3])]})))
  assert.deepEqual([p.$('whatifGames').className,p.$('whatifBar').className,p.$('whatifGames').querySelectorAll('.wi-now').map(n=>n.seen)],['wi-games','wi-bar',['HOU at IND · Sun 8:20 PM','JAX at TEN · Sun 8:20 PM · tiebreak game']])
  assert.deepEqual(switches(p),[['HOU at IND, Sun 8:20 PM',['HOU wins','false'],['IND wins','false']],['JAX at TEN, Sun 8:20 PM, the tiebreak game',['JAX wins','false'],['TEN wins','false']]]);assert.equal(cells(p).length,2)
  // One game left (the tiebreak game was called off): both endings side by side, with no row heads.
  p.tell(sceneOf(week({...chase,games:game(3,{state:'void'})})))
  assert.deepEqual([p.seen('whatifFact'),switches(p).length,p.seen('whatifEndsTitle'),p.$('whatifTable').className,p.$('whatifEndsHead').children.map(c=>[c.tag,c.seen])],['1 game open',1,'Both endings','wi-ends is-pair',[['th','HOU wins'],['th','IND wins']]])
  assert.deepEqual(cells(p),[[['','false','D.C., JC, DJS tied 2nd','field-0147 1st at 3–0','Thaddeus 5th'],['','false','D.C., DJS tied 1st','2 tied for 1st at 3–0','Thaddeus tied 3rd JC 5th']]])
  assert.equal(p.seen('whatifEmpty'),'Tap a winner above and where your four would land shows here.')
  press(p,'IND');assert.deepEqual([cells(p)[0][1].slice(0,2),p.seen('whatifSays')],[['is-on','true'],'They would be the only two at 3–0. JAX–TEN was called off, so there is no tiebreak and level entries share a place.'])
  // Three games open: switches, an answer, and no table.
  p.tell(sceneOf(week({...chase,games:[GAMES[0],{...GAMES[1],state:'live',clock:'2:00 - 4th'},GAMES[2],GAMES[3]]})));assert.deepEqual([switches(p).length,p.$('whatifEnds').hidden,p.$('whatifGames').className],[3,true,'wi-games'])
  // An entry that sent nothing is ranked with the pool as the model ranks it, and the row says it has no picks. One missing pick is a loss.
  p.tell(sceneOf(week({...chase,revision:2,four:{...FOUR,JC:['DET','DAL',null,'JAX',51],DJS:[null,null,null,null,null]}})));press(p,'IND');press(p,'JAX')
  assert.deepEqual(fourRows(p).map(r=>r.slice(1)),[['D.C.','1st','4–0','now 3rd · up 2 places','in front'],['JC','tied 2nd','2–2','now 4th · up 2 places','2 behind'],['Thaddeus','tied 2nd','2–2','now 2nd · no change','2 behind'],['DJS','5th','0–4','no picks this week','4 behind']])
  assert.match(p.$('whatifAlt').textContent,/DJS has no picks this week\.$/);assert.equal(p.seen('whatifSays'),'D.C. would be the only one at 4–0. Entries level on wins are shown tied, because the tiebreak total is not known until JAX–TEN ends.')
  assert.doesNotMatch(p.panel('whatif').seen,BANNED)
})

test('What if when something cannot be verified, or nothing is left: it says why and offers no switch',async()=>{
  const p=await page('whatif')
  const cases=[
    ['every game over',week({...chase,games:FINAL}),'Every game of Week 13 is over, so there is nothing left to pick. Standings has how it ended.'],
    ['old scores',week({...chase,stamp:iso(NOW-90000),fed:false}),'What can still happen is not said while scores are old. The switches come back as soon as that is over.'],
    ['a game on hold',week({...chase,games:game(2,{state:'hold'})}),'What can still happen is not said while a game is on hold. The switches come back as soon as that is over.'],
    ['a game the source stopped',week({...chase,games:game(2,{state:'halted'})}),'What can still happen is not said while a game is on hold. The switches come back as soon as that is over.'],
    ['a sheet that could not be checked',week({...chase,settled:false}),'What can still happen is not said until this week’s sheet and rulings can be checked again. The switches come back as soon as that is over.'],
    ['the pool’s rulings unreadable',week({...chase,hold:'rulings unavailable'}),'What can still happen is not said while the pool’s rulings can’t be read. The switches come back as soon as that is over.'],
    ['no pool published',week({published:false}),'The whole pool’s picks are not published for this week, so there are no places in the pool to show. So there is nothing to work out here.'],
    ['nothing that can be called',week({...chase,games:[GAMES[0],GAMES[1],{...GAMES[2],state:'unverified'},{...GAMES[3],state:'unverified'}]}),'No game can be called right now: the 2 still to finish are on hold or cannot be checked.']]
  for(const [label,w,why] of cases){
    const scene=counted(sceneOf(w))
    // Something is picked first, so that the state has something to take away.
    p.tell(sceneOf(week(chase)));if(switches(p)[0][2][1]==='false')press(p,'IND');assert.equal(p.$('whatifResult').hidden,false)
    p.tell(scene)
    assert.equal(whyNot(scene),why,label);assert.deepEqual([p.seen('whatifWhy'),p.$('whatifWhy').hidden,p.$('whatifLede').hidden],[why,false,true],label)
    assert.deepEqual([p.$('whatifBar').hidden,p.$('whatifGames').querySelectorAll('button').length,p.$('whatifThen').hidden,p.$('whatifEnds').hidden,p.seen('whatifFact')],[true,0,true,true,''],`${label}: no switch, no result, no table`)
    assert.equal(scene.asked??0,0,`${label}: nothing is worked out`)
    assert.doesNotMatch(p.panel('whatif').seen,/1st|tied|behind|LIVE/,`${label}: no place and no path is said`)
  }
  // A game that cannot be checked beside one that can: the one that can is offered, and the other is not.
  const part=sceneOf(week({...chase,games:game(2,{state:'unverified'})}));p.tell(part)
  assert.deepEqual([whyNot(part),openGames(part),switches(p).map(g=>g[0])],['',[3],['JAX at TEN, 20 to 24 now, the tiebreak game']])
  assert.equal(whyNot(null),'Loading the week…');assert.deepEqual([openGames(null),raceKey(null)],[[],''])
  // The pure pieces refuse the same way: a game that is over is never one of the open ones, whatever the scene's list says.
  const odd=sceneOf(week(chase));odd.open=[0,1,2,3];assert.deepEqual(openGames(odd),[2,3]);assert.equal(odd.ask({0:'home'}),null,'and the projection answers nothing for it')
})

test('scores refreshing under What if: picked sides stay, nothing is asked twice, a game that ended leaves the picks with a word, and a new week starts empty',async()=>{
  const p=await page('whatif'),first=counted(sceneOf(week(chase)));p.tell(first)
  assert.equal(first.asked,4,'two games open: the four endings, each asked once')
  press(p,'IND');assert.equal(first.asked,5,'a tap asks for its own answer');press(p,'JAX');assert.equal(first.asked,5,'IND and JAX is one of the four endings: not asked again')
  press(p,'JAX');press(p,'JAX');assert.equal(first.asked,5,'back and forth costs nothing');press(p,'IND');press(p,'IND');press(p,'IND');press(p,'IND');assert.equal(first.asked,6,'JAX alone was new, once');assert.equal(chosenKey({3:'away',2:'home'}),'2h 3a')
  const buttons=p.$('whatifGames').querySelectorAll('button'),rows=[...p.$('whatifFour').children],ind=buttons[1];ind.focus()
  // The same scene again: not one write.
  let work=p.doc.work;p.tell(first);assert.equal(p.doc.work,work)
  // Ten seconds on, only the clock moved: a new scene, the same race. Nothing is asked, nothing is written, focus stays.
  const clock=counted(sceneOf(week({...chase,games:game(2,{clock:'8:40 - 3rd'})})));assert.notEqual(clock.print,first.print);assert.equal(raceKey(clock),raceKey(first))
  work=p.doc.work;p.tell(clock);assert.deepEqual([clock.asked,p.doc.work-work,p.doc.activeElement===ind,ind.isConnected],[0,0,true,true])
  assert.deepEqual([p.$('whatifGames').querySelectorAll('button'),[...p.$('whatifFour').children]],[buttons,rows],'no node is made again')
  // A score that changes the race (TEN falls behind): the picks stay and every answer in sight is worked out once more, once.
  const moved=counted(sceneOf(week({...chase,games:game(3,{as:27})})));assert.notEqual(raceKey(moved),raceKey(first))
  p.tell(moved);assert.deepEqual([moved.asked,switches(p).map(g=>g.slice(1).map(s=>s[1])),p.seen('whatifSum')],[4,[['false','true'],['true','false']],'2 of 2 picked · D.C. and DJS tied for 1st'])
  p.tell(moved);p.go('home');p.go('whatif');assert.equal(moved.asked,4,'told again, or seen again, it is not asked again')
  assert.deepEqual(switches(p).flat(2).includes('true'),false,'coming back another way starts empty')
  // HOU at IND ends while IND is picked: it leaves the picks, the screen says so in a word, and JAX stays picked.
  press(p,'IND');press(p,'JAX')
  const ended=counted(sceneOf(week({...chase,games:game(2,{state:'final',as:14,hs:17,clock:undefined})})));p.tell(ended)
  assert.deepEqual([p.seen('whatifLeft'),p.$('whatifLeft').hidden,switches(p),p.seen('whatifSum'),p.seen('whatifEndsTitle')],['HOU–IND is over, so it left your picks.',false,[['JAX at TEN, 20 to 24 now, the tiebreak game',['JAX wins','true'],['TEN wins','false']]],'1 of 1 picked · D.C. and DJS tied for 1st','Both endings'])
  assert.equal(ended.asked,2,'one game open: its two endings, once');work=p.doc.work;p.tell(ended);assert.equal(p.doc.work,work)
  press(p,'TEN');assert.equal(p.$('whatifLeft').hidden,true,'the word goes with the next tap')
  // The pure parts of that.
  assert.deepEqual(kept({2:'home',3:'away'},ended),{chosen:{3:'away'},gone:[ended.games[2]]});assert.deepEqual(kept({2:'home'},first),{chosen:{2:'home'},gone:[]})
  assert.equal(leftWords([]),'');assert.equal(leftWords([{away:'A',home:'B',state:'final'},{away:'C',home:'D',state:'tie'}]),'A–B and C–D are over, so they left your picks.')
  assert.equal(leftWords([{away:'A',home:'B',state:'held'}]),'A–B can’t be called right now, so it left your picks.');assert.equal(leftWords([{away:'A',home:'B',state:'final'},{away:'C',home:'D',state:'stopped'}]),'A–B is over, and C–D can’t be called right now, so they left your picks.')
  // Another week (or the sheet published again): empty, without a word, because those were another week's games.
  press(p,'JAX');p.tell(sceneOf(week({...chase,revision:2})));assert.deepEqual([p.seen('whatifSum'),p.$('whatifLeft').hidden,p.$('whatifResult').hidden],['0 of 2 picked',true,true])
  // Out of sight it does nothing at all, and draws what it missed when it is seen.
  p.go('standings');const unseen=counted(sceneOf(week({...chase,revision:2,games:game(2,{as:30})})));work=p.doc.work;p.tell(unseen)
  assert.equal(unseen.asked,0);assert.equal(p.$('whatifGames').querySelectorAll('.wi-now')[0].seen,'HOU 14, IND 10 now');p.go('whatif');assert.equal(p.$('whatifGames').querySelectorAll('.wi-now')[0].seen,'HOU 30, IND 10 now')
})

test('a large pool: 600 entries and sixteen games ask for one answer a tap, and none for a refresh',async()=>{
  const games=SIXTEEN.map((g,i)=>i<10?{...g,state:'final',as:10+i,hs:i%3?3:24}:i<13?{...g,state:'live',as:7,hs:i,clock:'9:00 - 2nd'}:g)
  const p=await page('whatif'),scene=counted(sceneOf(week({games,four:FOUR16,field:600})));p.tell(scene)
  assert.deepEqual([scene.model.size,openGames(scene).length,scene.asked,p.$('whatifEnds').hidden],[604,6,0,true],'six games open: nothing is asked until a side is tapped')
  press(p,'A10');press(p,'H12');press(p,'H15');assert.equal(scene.asked,3);press(p,'H15');assert.equal(scene.asked,3,'a set of picks seen before is not asked again')
  const next=counted(sceneOf(week({games:games.map((g,i)=>i===11?{...g,clock:'8:20 - 2nd'}:g),four:FOUR16,field:600})));p.tell(next);assert.equal(next.asked,0)
  assert.match(p.seen('whatifSum'),/^2 of 6 picked · /)
})

test('entering from Home’s sentence starts with that sentence’s sides; entering any other way starts empty; nothing is stored',async()=>{
  const p=await page('home'),scene=sceneOf(week(chase));p.tell(scene)
  assert.equal(p.seen('homeBestText'),'If IND and JAX both come back, D.C. and DJS are tied for 1st at 4–0.');assert.deepEqual(scene.best().chosen,{2:'home',3:'away'})
  p.$('homeBestLink').click();p.go('whatif')
  assert.deepEqual([switches(p).map(g=>g.slice(1).map(s=>s[1])),p.seen('whatifHead')],[[['false','true'],['true','false']],'D.C. and DJS tied for 1st'],'the same case the sentence was about')
  p.go('standings');p.doc.querySelector('[data-row="stand-whatif"]').click();p.go('whatif');assert.equal(switches(p).flat(2).includes('true'),false,'from Standings: empty')
  press(p,'HOU');p.go('more');p.doc.querySelector('[data-row="more-whatif"]').click();p.go('whatif');assert.equal(switches(p).flat(2).includes('true'),false,'from More: empty')
  // A press on Home's link that was not followed by the screen does not carry over to a later visit.
  p.go('home');p.$('homeBestLink').click();p.doc.querySelector('[data-row="home-season"]').click();p.go('season');p.go('whatif');assert.equal(switches(p).flat(2).includes('true'),false)
  const src=read('screen-whatif.js');assert.doesNotMatch(src,/localStorage|sessionStorage|indexedDB|cookie|fetch\(|innerHTML|insertAdjacentHTML|outerHTML/,'nothing is stored or fetched, and nothing is written as markup')
  assert.match(src,/document\.addEventListener\('click',event=>\{fromHome=!!event\?\.target\?\.closest\?\.\('#homeBestLink'\)\},true\)/,'the press is heard before the engine changes the view')
})

test('the lanes at 320, 360 and 412 px: every plate, outline, arrow and word stays inside the picture and off each other, for any picks, long names and far places',()=>{
  // A week half played with a big pool, the four spread from first to far behind, one of them with the longest name.
  const games=SIXTEEN.map((g,i)=>i<9?{...g,state:'final',as:10+i,hs:i%3?3:24}:i<13?{...g,state:'live',as:7,hs:i,clock:'9:00 - 2nd'}:g)
  const four={THADDEUS:[...SIXTEEN.map((g,i)=>i%3?g.away:g.home),40],'D.C.':[...SIXTEEN.map((g,i)=>i<9?(i%3?g.home:g.away):g.home),44],JC:[...SIXTEEN.map((g,i)=>i%2?g.home:g.away),50],DJS:[...SIXTEEN.map(g=>g.home),38]}
  const scene=sceneOf(week({games,four,field:158})),open=openGames(scene);assert.equal(open.length,7)
  let seed=7,outlines=0,arrows=0,words=0,backward=0;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648
  const apart=(a,b)=>a.left+a.width<=b.left+.05||b.left+b.width<=a.left+.05
  for(const width of [288,328,380,720])for(let run=0;run<60;run++){
    const chosen={};for(const i of open)if(rnd()<.6)chosen[i]=rnd()<.5?'away':'home'
    if(!Object.keys(chosen).length)chosen[open[0]]='home'
    const geo=lanesPlan(scene,scene.ask(chosen),{width})
    assert(geo.n>=3&&geo.n<=MAX_COLS);assert.equal(geo.cols.length,geo.n);assert.equal(geo.cols.at(-1),'0');assert.equal(geo.height,4*LANE)
    assert(Math.abs(geo.cw*geo.n-width)<1);assert.deepEqual(geo.lanes.map(l=>l.name),['THADDEUS','D.C.','JC','DJS'],'the sheet’s order, whatever the places')
    for(const l of geo.lanes){
      const inside=(b,what)=>assert(b.left>=-.05&&b.left+b.width<=width+.05,`${what} of ${l.name} at ${width}: ${JSON.stringify(b)}`)
      inside(l,'the plate')
      if(l.ghost){outlines++;inside(l.ghost,'the outline');assert(l.ghost.width>=14);assert(apart(l.ghost,l),`the outline of ${l.name} is beside its plate, never under it (${width})`)}
      if(l.arrow){arrows++;backward+=l.arrow.back;assert(l.ghost);inside(l.arrow,'the arrow');assert(l.arrow.width>=8);assert(apart(l.arrow,l)&&apart(l.arrow,l.ghost),'the arrow runs between the two')}
      if(l.label){words++;const w=sansWidth(l.label.text),box={left:l.label.left??width-l.label.right-w,width:w};inside(box,'the words');assert(apart(box,l),'the words are beside the plate');if(l.ghost)assert(apart(box,l.ghost))}
    }
  }
  assert(outlines>100&&arrows>60&&words>200&&backward>0,`the cases were really drawn (${outlines} outlines, ${arrows} arrows, ${backward} of them backward, ${words} words)`)
  // More than seven wins behind shares the last column, which says so.
  const behind=sceneOf(week({games:SIXTEEN.map((g,i)=>i<12?{...g,state:'final',as:20,hs:10}:g),four:{Top:[...SIXTEEN.map(g=>g.away),40],Z:[...SIXTEEN.map(g=>g.home),41]},field:3}))
  const farOff=lanesPlan(behind,behind.ask({12:'away'}),{width:288});assert.deepEqual([farOff.n,farOff.cols,farOff.cw,farOff.lanes.map(l=>[l.name,l.left,!!l.ghost])],[8,['7+','6','5','4','3','2','1','0'],36,[['Top',255,false],['Z',9,false]]])
  // The widest words and the widest plate, measured from the typefaces' own tables.
  assert(sansWidth('tied 158th')<64&&sansWidth('tied 158th')>52);assert.equal(lanesPlan(scene,scene.ask({[open[0]]:'home'}),{width:288}).lanes[0].width,61)
  // As approved: D.C. moves from two behind to first, an outline where it is now, an arrow to the plate, its place now beside the outline.
  const live=sceneOf(week(chase)),after=live.ask({2:'home',3:'away'}),geo=lanesPlan(live,after,{width:380})
  assert.deepEqual(geo.cols,['2','1','0']);assert.deepEqual(geo.lanes.map(l=>[l.name,l.gold,!!l.ghost,!!l.arrow,l.label?.text]),[['D.C.',true,true,true,'5th'],['JC',false,false,false,'tied 3rd'],['DJS',true,true,true,'2nd'],['Thaddeus',false,false,false,'tied 3rd']])
  assert.equal(lanesAlt(ending(live,after,{2:'home',3:'away'})),'By wins behind first place: D.C. would be tied 1st, tied for first (now 5th); DJS would be tied 1st, tied for first (now 2nd); JC would be tied 3rd, 2 behind (now 4th); Thaddeus would be tied 3rd, 2 behind.')
  // Before kickoff nobody has a place now: no outline, and the words are the places of the answer.
  const pre=sceneOf(week({...chase,games:PRE})),early=lanesPlan(pre,pre.ask({0:'away'}),{width:328});assert.deepEqual(early.lanes.map(l=>[!!l.ghost,l.label?.text]),[[false,'tied 1st'],[false,'tied 1st'],[false,'tied 1st'],[false,'5th']])
})

test('the switches as a plan: large up to four open games, compact above that, grouped by kickoff in the sheet’s order',()=>{
  assert.equal(FULL_MAX,4)
  const two=switchPlan(sceneOf(week(chase)),{3:'away'});assert.deepEqual([two.compact,two.open,two.picked,two.groups.length,two.groups[0].label,two.groups[0].games.map(g=>[g.index,g.chosen,g.sides])],[false,2,1,1,'',[[2,'',['HOU wins','IND wins']],[3,'away',['JAX wins','TEN wins']]]])
  const five=switchPlan(sceneOf(week({games:SIXTEEN.slice(0,5).map((g,i)=>({...g,tiebreak:i===4})),four:{A:['A0','A1','A2','A3','A4',40]},field:3})));assert.deepEqual([five.compact,five.groups.map(g=>[g.label,g.games.map(x=>x.index)])],[true,[['Thu 1:00 PM',[0]],['Sun 1:00 PM',[1,2,3,4]]]])
  const four=switchPlan(sceneOf(week({games:SIXTEEN.slice(0,4).map((g,i)=>({...g,tiebreak:i===3})),four:{A:['A0','A1','A2','A3',40]},field:3})));assert.deepEqual([four.compact,four.groups.length,four.groups[0].games[0].now],[false,1,'A0 at H0 · Thu 1:00 PM'])
  assert.deepEqual(switchPlan(null),{compact:false,open:0,picked:0,groups:[]})
})

test('the What if and Season rules of the stylesheet keep to the design: its tokens only, nothing under 11px, 44px to the touch, no shadow, glow, gradient, blur or motion',()=>{
  const css=read('screens.css'),part=name=>css.slice(css.indexOf('/* ==== '+name+' ('),css.indexOf('/* ==== ',css.indexOf('/* ==== '+name+' (')+10))
  for(const name of ['What if']){
    const rules=part(name);assert(rules.length>800,`${name} has its rules`)
    assert.doesNotMatch(rules,/#[0-9a-f]{3,8}\b|rgba?\(|hsl/i,`${name}: colours are tokens`);assert.doesNotMatch(rules,/--pc-[\w-]+\s*:|--ff-[\w-]+\s*:/,`${name}: no token is declared here`)
    assert.doesNotMatch(rules,/box-shadow|text-shadow|gradient|blur|filter|animation|transition|(?<!text-)transform|!important/,name)
    for(const m of rules.matchAll(/border-radius:([^;}]+)/g))assert(/^[0-3](px)?$/.test(m[1].trim()),m[0])
    for(const m of rules.matchAll(/font-size:([\d.]+)px|font:[^;}]*?\s([\d.]+)px/g))assert(Number(m[1]||m[2])>=11,`${name}: ${m[0]} is under 11px`)
    for(const m of rules.matchAll(/var\(--([\w-]+)/g))assert(/^(pc-(bg|surface|sunken|ink|ink-2|ink-3|hair|rule|accent|accent-ink|on-accent|display|text)|ff-gold)$/.test(m[1]),`${name}: --${m[1]}`)
    assert.doesNotMatch(rules,/var\(--ff-gold\)/,`${name}: gold comes from the shared .is-gold, so the colour contract stays one list`)
  }
  const rule=sel=>{const at=css.indexOf('\n'+sel+'{');assert(at>0,sel);return css.slice(at+sel.length+2,css.indexOf('}',at))}
  assert.match(rule('.wi-seg button'),/min-height:48px/);assert.match(rule('.wi-games.is-compact .wi-seg button'),/min-height:44px/);assert.match(rule('.wi-end'),/min-height:94px/);assert.match(rule('.sc-btn'),/min-height:44px/)
  assert.match(rule('.wi-bar.is-sticky'),/^position:sticky;top:0;z-index:2$/,'the line that stays in sight does so without script');assert.match(rule('.wi-bar'),/background:var\(--pc-bg\)/,'and is not see-through over what scrolls under it')
  assert.match(rule('.wi-lanes'),/overflow:hidden/);assert.match(rule('.wi-ends'),/table-layout:fixed/)
  // The page: one polite region for what changes, buttons that say whether they are pressed, the endings as a table.
  const html=read('index.html'),panel=html.slice(html.indexOf('data-view-panel="whatif"'),html.indexOf('data-view-panel="compare"'))
  assert.equal(panel.split('aria-live="polite"').length-1,1);assert.match(panel,/<table class="wi-ends" id="whatifTable"><thead><tr id="whatifEndsHead"><\/tr><\/thead><tbody id="whatifEndsBody"><\/tbody><\/table>/)
  for(const file of ['screen-whatif.js','screen-season.js','screens-whatif.test.mjs']){const src=read(file);assert.equal(src.includes('\u2014'),false,`${file}: no em dash`)}
})
