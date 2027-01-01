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
import {FULL_MAX,openGames,whyNot,raceKey,chosenKey,kept,leftWords,switchPlan,ending,cellWords,endingsPlan,lanesPlan,lanesAlt,sansWidth,laneBall,laneHeight,lanePlace,LANE_BALL,MAX_COLS} from './screen-whatif.js'
import {gothicWidth,ballNeeds} from './parts.js'
import {letters as lettersOf,lettering,BELLY,WIDE} from './football.js'
import {FOUR,iso} from './test-support/scene-fixture.mjs'

const read=path=>readFileSync(new URL('./'+path,import.meta.url),'utf8')
const soon=g=>({away:g.away,home:g.home,state:'soon',kickoff:g.kickoff,tiebreak:g.tiebreak})
const PRE=GAMES.map(soon),FINAL=GAMES.map(g=>g.state==='live'?{...g,state:'final',clock:undefined}:g),game=(i,change)=>GAMES.map((g,j)=>j===i?{...g,...change}:g)
const chase={field:0,others:[{name:'field-0147',picks:['DET','NYG','HOU','TEN'],guess:47}]}
const BANNED=/T-\d|\bTB\b|PENDING|ALIVE|tracked entries|swing|revision|\bfeed\b|slate|0 back|\u2014/
// The switches of the page: [[label of the game, [side, pressed]...]...], and a press on one of them.
const switches=p=>p.$('whatifGames').querySelectorAll('.wi-game').map(g=>[g.getAttribute('aria-label'),...g.querySelectorAll('button').map(b=>[b.textContent,b.getAttribute('aria-pressed')])])
const press=(p,team)=>p.$('whatifGames').querySelectorAll('button').find(b=>b.textContent.split(' ')[0]===team).click()
// A row of the four as it is read: its football's name, the place, the record, the line under the place, how far first is.
const ROW=[0,1,3,4,2]
const fourRows=p=>p.$('whatifFour').children.map(r=>[r.className,...ROW.map(i=>r.children[i].seen)])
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
    ['sc-four','JC','tied 3rd','2–2','now 4th · up 1 place','2 back'],['sc-four','Thaddeus','tied 3rd','2–2','now 3rd · no change','2 back']])
  assert.deepEqual(p.$('whatifFour').children.map(r=>r.children[0].className),['fb is-gold','fb is-gold','fb','fb'])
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
    const want=model.rows.filter(r=>r.mine).map(r=>[r.name,placeWords(r,ties),r.w+'–'+r.l,r.lead?(ties.get(1)>1?'tied for first':'in front'):r.back?r.back+' back':'level on wins'])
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
  assert.deepEqual(fourRows(p).map(r=>r.slice(1)),[['B','1st','2–0','no place yet','in front'],['A','tied 2nd','1–1','no place yet','1 back'],['C','tied 2nd','1–1','no place yet','1 back'],['D','tied 2nd','1–1','no place yet','1 back']])
  assert.equal(p.$('whatifRows').querySelectorAll('.wi-ghost').filter(n=>!n.hidden).length,0,'nobody has a place now, so no outline is drawn');assert.equal(p.$('whatifOutlined').hidden,true,'and nothing is said of one')
  // First games on, more than four open: the games being played stand under "On now" with their scores.
  const on=SIXTEEN.slice(0,6).map((g,i)=>i===0?{...g,state:'final',as:20,hs:10}:i<3?{...g,state:'live',as:7*i,hs:3,clock:'5:00 - 2nd'}:{...g,tiebreak:i===5})
  p.tell(sceneOf(week({games:on,four:Object.fromEntries(Object.entries(FOUR16).map(([k,v])=>[k,[...v.slice(0,6),v[16]]])),field:30})))
  assert.deepEqual(p.$('whatifGames').children.map(g=>g.children[0].seen),['On now','Sun 1:00 PM']);assert.deepEqual(switches(p).slice(0,2),[['A1 at H1, 7 to 3 now',['A1 7','false'],['H1 3','false']],['A2 at H2, 14 to 3 now',['A2 14','false'],['H2 3','false']]])
  assert.deepEqual([p.seen('whatifSum'),p.$('whatifEnds').hidden],['0 of 5 picked',true],'the picks of the week before are gone with it, and five games have no table')
  // With its score a side is called by the words that are on it, first and in that order, and then what a tap means (axe named six of
  // these on 30 December 2026: "GB 17" on a button called "GB wins").
  assert.deepEqual(p.$('whatifGames').querySelectorAll('button').map(b=>[b.seen,b.getAttribute('aria-label')]).slice(0,5),[['A1 7','A1 7, A1 wins'],['H1 3','H1 3, H1 wins'],['A2 14','A2 14, A2 wins'],['H2 3','H2 3, H2 wins'],['A3','A3 wins']])
  for(const b of p.$('whatifGames').querySelectorAll('button'))assert(b.getAttribute('aria-label').startsWith(b.seen),b.getAttribute('aria-label'))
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
  assert.deepEqual(fourRows(p).map(r=>r.slice(1)),[['D.C.','1st','4–0','now 3rd · up 2 places','in front'],['JC','tied 2nd','2–2','now 4th · up 2 places','2 back'],['Thaddeus','tied 2nd','2–2','now 2nd · no change','2 back'],['DJS','5th','0–4','no picks this week','4 back']])
  assert.match(p.$('whatifAlt').textContent,/DJS has no picks this week\.$/);assert.equal(p.seen('whatifSays'),'D.C. would be the only one at 4–0. Entries level on wins are shown tied, because the tiebreak total is not known until JAX–TEN ends.')
  assert.doesNotMatch(p.panel('whatif').seen,BANNED)
})

test('by keyboard, backwards: the page keeps room at the top as tall as the line that stays there, and none when that line does not stay, is hidden, or another screen is open',async()=>{
  // A watcher of the line's size, as a browser gives one: it is told when the size changes, and never when only a class does.
  const watched=[];globalThis.ResizeObserver=class{constructor(run){this.run=run} observe(node,options){watched.push({node,options,run:this.run})}}
  let p;try{p=await page('whatif')}finally{delete globalThis.ResizeObserver}
  const bar=p.$('whatifBar'),top=()=>p.doc.documentElement.style.scrollPaddingTop
  assert.deepEqual(watched.map(w=>[w.node===bar,w.options]),[[true,{box:'border-box'}]])
  bar.offsetHeight=56
  // Loading: the line is hidden.
  assert.equal(top(),'')
  // Sixteen games: the line stays in sight, 56px tall, under the notch; 4px more is the ring round what has the focus.
  const many=sceneOf(week({games:SIXTEEN,four:FOUR16,field:30}));p.tell(many)
  assert.equal(bar.className,'wi-bar is-sticky');assert.equal(top(),'calc(env(safe-area-inset-top, 0px) + 60px)')
  // The sentence beside Reset takes a second line on a small phone: the size changed, and the room follows it.
  bar.offsetHeight=74;watched[0].run();assert.equal(top(),'calc(env(safe-area-inset-top, 0px) + 78px)')
  // Another screen: the line is not on it, so no room is kept for it there. Back on What if it is.
  p.go('standings');assert.equal(top(),'');p.go('whatif');assert.equal(top(),'calc(env(safe-area-inset-top, 0px) + 78px)')
  // Two games on: the same line, as tall as before, stands after the switches and stays nowhere. No size changed.
  p.tell(sceneOf(week(chase)));assert.equal(bar.className,'wi-bar');assert.equal(bar.hidden,false);assert.equal(top(),'')
  p.tell(many);assert.equal(top(),'calc(env(safe-area-inset-top, 0px) + 78px)')
  // Nothing left to pick: the line is hidden.
  p.tell(sceneOf(week({...chase,games:FINAL})));assert.equal(bar.hidden,true);assert.equal(top(),'')
  // The room a game's box once asked for did nothing for a button inside it, and is gone.
  assert.doesNotMatch(read('screens.css'),/scroll-margin/)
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

test('the lanes at 320, 360 and 412 px: every football, outline, arrow and word stays inside the picture and off each other, for any picks, long names and far places',()=>{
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
    assert(geo.n>=3&&geo.n<=MAX_COLS);assert.equal(geo.cols.length,geo.n);assert.equal(geo.cols.at(-1),'0');assert.deepEqual([geo.ball,geo.lane,geo.height],[LANE_BALL,laneHeight(LANE_BALL),4*laneHeight(LANE_BALL)],'the same ball in every lane, and a lane as tall as it with 4px over and under')
    assert(Math.abs(geo.cw*geo.n-width)<1);assert.deepEqual(geo.lanes.map(l=>l.name),['THADDEUS','D.C.','JC','DJS'],'the sheet’s order, whatever the places')
    for(const l of geo.lanes){
      const inside=(b,what)=>assert(b.left>=-.05&&b.left+b.width<=width+.05,`${what} of ${l.name} at ${width}: ${JSON.stringify(b)}`)
      inside(l,'the ball')
      // As the page is told it: the ball's length in the lanes' own letters and its place centred on its column, held inside the
      // picture. At the size it is drawn in (15px) that is the plan's own place and length. With only the letters doubled the
      // ball is twice as long, still inside the picture, and the letters of its name, which football.js fits to it, are twice as large.
      const told=lanePlace(l),em=parseFloat(told.width),held=/^clamp\(0px,calc\(([\d.]+)px - ([\d.]+)em\),calc\(100% - ([\d.]+)em\)\)$/.exec(told.left)
      assert(held||l.none&&told.left==='0px',told.left);if(held)assert.equal(held[3]+'em',told.width)
      for(const letters of [15,30]){
        const wide=em*letters,left=held?Math.max(0,Math.min(held[1]-held[2]*letters,width-wide)):0,needs=ballNeeds([l.name])*letters/15
        assert(needs<=wide+.01,`${l.name} at ${letters}px letters needs a ball of ${needs.toFixed(1)}px and has ${wide.toFixed(1)}px`)
        if(wide<=width)inside({left,width:wide},`the ball at ${letters}px letters`)
        if(letters===15){assert(Math.abs(wide-l.width)<.01);assert(Math.abs(left-l.left)<.06,`${l.name} at ${width}: ${left} against ${l.left}`)}
      }
      if(l.ghost){outlines++;inside(l.ghost,'the outline');assert(l.ghost.width>=14);assert(apart(l.ghost,l),`the outline of ${l.name} is beside its ball, never under it (${width})`)}
      if(l.arrow){arrows++;backward+=l.arrow.back;assert(l.ghost);inside(l.arrow,'the arrow');assert(l.arrow.width>=8);assert(apart(l.arrow,l)&&apart(l.arrow,l.ghost),'the arrow runs between the two')}
      if(l.label){words++;const w=sansWidth(l.label.text),box={left:l.label.left??width-l.label.right-w,width:w};inside(box,'the words');assert(apart(box,l),'the words are beside the ball');if(l.ghost)assert(apart(box,l.ghost))}
    }
  }
  assert(outlines>100&&arrows>60&&words>200&&backward>0,`the cases were really drawn (${outlines} outlines, ${arrows} arrows, ${backward} of them backward, ${words} words)`)
  // The longest first names: the ball of the lanes is as long as the longest needs for letters of 11px, football.js fits the
  // name to it whole, and no ball is longer than a small phone is wide. A name of sixteen letters still fits.
  for(const name of ['Bartholomew','Christopher','Wilhelmina','Maximilian','Wolfeschlegelstein']){const long=laneBall([name,'JC']);assert(long>=LANE_BALL&&long<=288,name);assert(long*lettersOf(name)>=11-.01,`${name}: ${(long*lettersOf(name)).toFixed(1)}px letters on a ball of ${long}px`);assert(gothicWidth(name,long*lettersOf(name),.02)<=long*(lettering(name).plain?WIDE:BELLY)+.02,name+' is whole on the ball: between its stripes, or on a ball without them');assert.equal(lanePlace({width:long,at:100,none:false}).width,(Math.ceil(long/15*1e4)/1e4)+'em')}
  assert.deepEqual([laneBall(['THADDEUS','D.C.','JC','DJS']),laneBall(['Bartholomew']),laneHeight(64),laneHeight(78)],[64,66,46,54])
  assert.deepEqual(lanePlace({width:63,at:254.5,none:false}),{width:'4.2em',left:'clamp(0px,calc(254.5px - 2.1em),calc(100% - 4.2em))'});assert.deepEqual(lanePlace({width:23,at:0,none:true}),{width:'1.5334em',left:'0px'})
  // More than seven wins behind shares the last column, which says so.
  const behind=sceneOf(week({games:SIXTEEN.map((g,i)=>i<12?{...g,state:'final',as:20,hs:10}:g),four:{Top:[...SIXTEEN.map(g=>g.away),40],Z:[...SIXTEEN.map(g=>g.home),41]},field:3}))
  const farOff=lanesPlan(behind,behind.ask({12:'away'}),{width:288});assert.deepEqual([farOff.n,farOff.cols,farOff.cw,farOff.lanes.map(l=>[l.name,l.left,!!l.ghost])],[8,['7+','6','5','4','3','2','1','0'],36,[['Top',224,false],['Z',0,false]]])
  // The widest words, measured from the typeface's own table, and the ball every lane has.
  assert(sansWidth('tied 158th')<64&&sansWidth('tied 158th')>52);assert.deepEqual(lanesPlan(scene,scene.ask({[open[0]]:'home'}),{width:288}).lanes.map(l=>l.width),[64,64,64,64])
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
  for(const name of ['What if','Season']){
    const rules=part(name);assert(rules.length>800,`${name} has its rules`)
    assert.doesNotMatch(rules,/#[0-9a-f]{3,8}\b|rgba?\(|hsl/i,`${name}: colours are tokens`);assert.doesNotMatch(rules,/--pc-[\w-]+\s*:|--ff-[\w-]+\s*:/,`${name}: no token is declared here`)
    assert.doesNotMatch(rules,/box-shadow|text-shadow|gradient|blur|filter|animation|transition|(?<!text-)transform|!important/,name)
    for(const m of rules.matchAll(/border-radius:([^;}]+)/g))assert(/^[0-3](px)?$/.test(m[1].trim()),m[0])
    for(const m of rules.matchAll(/font-size:([\d.]+)px|font:[^;}]*?\s([\d.]+)px/g))assert(Number(m[1]||m[2])>=11,`${name}: ${m[0]} is under 11px`)
    for(const m of rules.matchAll(/var\(--([\w-]+)/g))assert(/^(pc-(bg|surface|sunken|ink|ink-2|ink-3|hair|rule|accent|accent-ink|on-accent|display|text)|ff-gold|wi-lane|fb)$/.test(m[1]),`${name}: --${m[1]} (a token, or the two lengths the page says: a lane's height and a ball's length)`)
    assert.doesNotMatch(rules,/var\(--ff-gold\)/,`${name}: gold comes from the shared .is-gold, so the colour contract stays one list`)
  }
  const rule=sel=>{const at=css.indexOf('\n'+sel+'{');assert(at>0,sel);return css.slice(at+sel.length+2,css.indexOf('}',at))}
  assert.match(rule('.wi-seg button'),/min-height:48px/);assert.match(rule('.wi-games.is-compact .wi-seg button'),/min-height:44px/);assert.match(rule('.wi-end'),/min-height:94px/);assert.match(rule('.sc-btn'),/min-height:44px/)
  assert.match(rule('.wi-bar.is-sticky'),/^position:sticky;top:env\(safe-area-inset-top,0px\);z-index:2$/,'the line that stays in sight does so without script');assert.match(rule('.wi-bar'),/background:var\(--pc-bg\)/,'and is not see-through over what scrolls under it')
  assert.match(rule('.wi-lanes'),/overflow:hidden/);assert.match(rule('.wi-ends'),/table-layout:fixed/)
  assert.match(rule('.wi-ends.wi-ends tbody td'),/^border:1px solid var\(--pc-hair\)/,'every ending keeps its four edges, the first row too');assert.match(css,/\n\.wi-lead\[hidden\],\.wi-lead \.sc-tag\[hidden\]\{display:none\}/,'the 1st tag really goes when nobody of the four is first')
  // Season: the lines stretch with the page and keep their weight; the words beside them do not stretch; the grid is a fixed table.
  assert.match(rule('.se-plot polyline'),/vector-effect:non-scaling-stroke/);assert.match(rule('.se-plot polyline.is-lead'),/^stroke:var\(--pc-accent\);stroke-width:3$/,'slate for the leader');assert.match(rule('.se-grid'),/table-layout:fixed/)
  assert.match(rule('.se-chart'),/height:176px/,'the picture has its room before it is drawn');assert.match(rule('.se-grid td.is-best span'),/^background:var\(--pc-ink\);color:var\(--pc-bg\)$/)
  const whole=read('index.html'),season=whole.slice(whole.indexOf('data-view-panel="season"'),whole.indexOf('data-view-panel="report"'));assert.equal(season.split('aria-live="polite"').length-1,1);assert.doesNotMatch(season,/season-card|seasonRecord|seasonMeta|class="card/,'the old card is gone from the page')
  assert.doesNotMatch(read('season-record.js'),/innerHTML|getElementById|homeSeason|seasonRecord|seasonMeta|<table|<div/,'season-record.js reads, keeps and adds up; it draws nothing')
  // The page: one polite region for what changes, buttons that say whether they are pressed, the endings as a table.
  const html=read('index.html'),panel=html.slice(html.indexOf('data-view-panel="whatif"'),html.indexOf('data-view-panel="compare"'))
  assert.equal(panel.split('aria-live="polite"').length-1,1);assert.match(panel,/<table class="wi-ends" id="whatifTable"><thead><tr id="whatifEndsHead"><\/tr><\/thead><tbody id="whatifEndsBody"><\/tbody><\/table>/)
  for(const part of [panel,season])assert.deepEqual([...part.matchAll(/<(h[1-6])\b/g)].map(m=>m[1]),['h1','h2','h2'],'one first heading, then the sections under it')
  for(const file of ['screen-whatif.js','screen-season.js','screens-whatif.test.mjs']){const src=read(file);assert.equal(src.includes('\u2014'),false,`${file}: no em dash`)}
})

// ---- Season.
import {seasonPlan,gapPlan,gridPlan,weeksWords,CHART,ONE_BLOCK} from './screen-season.js'
import {summaryOf,BY,NAMES} from './test-support/season-fixture.mjs'

const PICTURE=()=>summaryOf(BY,{left:{13:5}})
const tellSeason=(p,summary)=>p.doc.dispatchEvent(new CustomEvent('poolcenter:seasonrecord',{detail:summary}))
const seasonRows=p=>p.$('seasonFour').children.map(r=>[r.children[0].className+(r.classList.contains('is-accent')?' is-accent':''),...ROW.map(i=>r.children[i].seen)])
const gridOf=p=>p.$('seasonGrid').children.map(t=>({caption:t.children[0].seen,head:t.children[1].children[0].children.map(c=>c.seen),rows:t.children[2].children.map(tr=>tr.children.map(c=>c.seen+(c.classList.contains('is-best')?'*':'')).join(' '))}))

test('Season as approved: the four ranked by season wins, the leader in slate, one sentence with the gaps, how the gap grew, and week by week with the best of each week',async()=>{
  const p=await page('season',{summary:PICTURE()})
  assert.deepEqual([p.seen('seasonFact'),p.seen('seasonHead'),p.$('seasonHead').className],['13 weeks','JC leads your four','sc-headline'],'the headline is ink: gold is first place in the pool, and this is not the pool')
  assert.equal(p.seen('seasonSays'),'JC is 6 wins clear of DJS and Thaddeus, who are level, and 13 clear of D.C. Week 13 counts its finished games only.')
  assert.deepEqual(seasonRows(p),[['fb is-accent','JC','1st','126–51','71.2% of picks right','leads your four'],['fb','DJS','tied 2nd','120–57','67.8% of picks right','6 wins back'],
    ['fb','Thaddeus','tied 2nd','120–57','67.8% of picks right','6 wins back'],['fb','D.C.','4th','113–64','63.8% of picks right','13 wins back']])
  // Every total is the sum of that entry's weeks, and the share is wins over wins and losses, as season-record.js works it out.
  BY[0].forEach((_,k)=>{const wins=BY.reduce((t,row)=>t+row[k],0),row=seasonRows(p).find(r=>r[1]===NAMES[k]);assert.equal(row[3],wins+'–'+(13*14-5-wins));assert.equal(row[4],(Math.round(wins/(13*14-5)*1000)/10).toFixed(1)+'% of picks right')})
  // How the gap grew.
  assert.deepEqual([p.$('seasonGap').hidden,p.$('seasonChart').className,p.$('seasonChart').getAttribute('aria-hidden')],[false,'se-chart','true'])
  const chart=p.$('seasonChart'),svg=chart.querySelector('svg'),lines=svg.children
  assert.deepEqual([svg.getAttribute('viewBox'),svg.getAttribute('preserveAspectRatio'),lines.map(l=>[l.tag,l.getAttribute('class')])],['0 0 12 16','none',[['polyline',null],['polyline',null],['polyline',null],['polyline','is-lead']]],'the leader’s line is drawn last, over the others')
  assert.equal(lines[3].getAttribute('points'),'0,1 1,0 2,0 3,0 4,0 5,0 6,0 7,0 8,0 9,0 10,0 11,0 12,0');assert.equal(lines.find(l=>l.dataset.key==='e0').getAttribute('points').split(' ').at(-1),'12,13')
  assert.deepEqual(chart.querySelector('.se-y').children.map(n=>[n.seen,n.style.top]),[['0','0%'],['4','25%'],['8','50%'],['12','75%'],['16','100%']])
  assert.deepEqual(chart.querySelector('.se-x').children.map(n=>[n.seen,n.style.left]),[['W1','0%'],['W4','25%'],['W7','50%'],['W10','75%'],['W13','100%']])
  assert.deepEqual(chart.querySelector('.se-ends').children.map(n=>[n.seen,n.className,n.style.top]),[['JC','fb-mark is-accent','-10px'],['DJS · Thaddeus','fb-mark','40px'],['D.C.','fb-mark','97px']],'equal lines share one small football and their names at their end')
  // The room for the names at the right is the widest of them with its small football (the ball 1.45 of the letters, 4px, the
  // name) and 6px: 88px, said in the names' own letters (13px), which the drawing and the names' box both have. With only the
  // letters doubled the room is 176px and the widest, which then needs 160px with its ball and the 6px before it, is whole.
  const room=chart.querySelector('.se-ends').style.width,widest=Math.max(...chart.querySelector('.se-ends').children.map(n=>gothicWidth(n.seen,13,.02)+1.45*13+4))
  assert(widest>81&&widest<=82&&2*widest+6<=2*88,'82px as drawn');const {markWidth,MARK}=await import('./parts.js');assert.deepEqual([MARK,markWidth('DJS · Thaddeus',13)],[{ball:1.45,gap:4,track:.02},82]);assert.match(read('screens.css'),/\n\.se-ends \.fb-mark\{position:absolute;left:6px;height:20px;gap:4px;font-size:13px;letter-spacing:\.02em\}\n\.se-ends \.fb-mark>svg\{width:1\.45em\}\n/,'the sheet says the same three measures where the count is used')
  assert.deepEqual([chart.querySelector('.se-plot').style.right,room],['6.7693em','6.7693em']);assert.equal(read('screens.css').match(/\n\.se-plot,\.se-ends\{font-size:13px\}\n/g)?.length,1)
  // (The 4px between ball and name do not grow with the letters, so doubled it needs a little less than twice.)
  for(const letters of [13,26]){const has=parseFloat(room)*letters,needs=6+(widest-4)*letters/13+4;assert(needs<=has&&(letters>13||has-needs<1),`${letters}px letters: ${needs.toFixed(1)}px in ${has.toFixed(1)}px`)}
  assert(6+(widest-4)*2+4>88,'which is why a room said in pixels would cut it')
  assert.equal(p.seen('seasonChartNote'),'The top line is your four’s leader that week. JC has led or shared the lead since Week 2.')
  assert.equal(p.$('seasonChartAlt').textContent,'Wins behind the leader of your four after each week, from Week 1 to Week 13. JC: in front at the end, 1 behind at the most, after Week 1. DJS: 6 behind at the end, 12 behind at the most, after Week 7. Thaddeus: 6 behind at the end, 10 behind at the most, after Week 7. D.C.: 13 behind at the end, 15 behind at the most, after Week 12.')
  // Week by week: one table, thirteen weeks, the best of each week marked, the week being played marked.
  assert.deepEqual(gridOf(p),[{caption:'Wins each week, Weeks 1–13',head:['','1','2','3','4','5','6','7','8','9','10','11','12','13'],
    rows:['JC 8 11* 10* 6 11* 11* 12* 7 9 12* 10 10* 9','DJS 9* 8 8 7 8 8 9 10 11* 10 12* 9 11*','Thaddeus 8 8 7 9* 7 10 10 11* 11* 11 10 10* 8','D.C. 9* 10 8 8 6 11* 7 7 9 10 8 9 11*']}])
  const table=p.$('seasonGrid').children[0],head=table.children[1].children[0].children,first=table.children[2].children[0].children
  assert.deepEqual([head[0].tag,head[1].tag,head[1].scope,head[13].className,head[13].getAttribute('aria-label'),head[1].getAttribute('aria-label')],['td','th','col','is-now','Week 13, still being played','Week 1'])
  assert.deepEqual([first[0].tag,first[0].scope,first[0].getAttribute('aria-label'),first[2].getAttribute('aria-label'),first[1].getAttribute('aria-label'),first[13].className],['th','row','JC','11 wins, best of the week','8 wins','is-now'])
  assert.equal(p.seen('seasonLegend'),'Filled box: best of your four that week (ties share it). JC took or shared 7 weeks, DJS 4, Thaddeus 4, D.C. 3. Week 13 is still being played.')
  assert.doesNotMatch(p.panel('season').seen,BANNED);assert.doesNotMatch(p.panel('season').seen,/field-\d|1st of|in the pool/,'only the four, among themselves')
  assert.equal(p.panel('season').querySelectorAll('.is-gold').length,0,'no gold on this screen')
  // The same season again, a score check of the week on screen, another screen in between: no work.
  // (Home's and More's rows hear of the season too; they are written once, by the first telling.)
  tellSeason(p,PICTURE());let work=p.doc.work;tellSeason(p,PICTURE());assert.equal(p.doc.work,work,'the same season told again writes nothing')
  // A score check wakes every screen in sight (the head's status line is written by the shell): Season itself writes nothing.
  let mine=0,count=p.doc.work;Object.defineProperty(p.doc,'work',{get:()=>count,set(v){if(v>count&&new Error().stack.includes('screen-season.js'))mine++;count=v}})
  p.tell(sceneOf(week({games:GAMES})));p.tell(sceneOf(week({games:GAMES.map((g,i)=>i===2?{...g,as:21}:g)})));assert(count>work,'the page did hear of the scores');assert.equal(mine,0,'a score check that leaves the season alone writes nothing here')
  tellSeason(p,summaryOf(BY.slice(0,12)));assert(mine>0,'and a season that changed is written')
})

test('Season in every state: before anything is known, weeks read one by one, a week left out for everybody, the first week, an entry a week does not list, all level, another season, a season that could not be loaded',async()=>{
  const p=await page('season'),hidden=()=>[p.$('seasonGap').hidden,p.$('seasonWeeks').hidden]
  // Nothing told yet.
  assert.deepEqual([p.seen('seasonHead'),p.seen('seasonSays'),p.seen('seasonFact'),p.$('seasonFour').children.length,...hidden()],['Loading the season…','Your four over every week of the season show here.','',0,true,true])
  // Weeks are read one by one: the grid fills, nobody is ranked, and the picture's room is kept so nothing jumps later.
  tellSeason(p,summaryOf(BY,{left:{13:5},status:{4:'loading',5:'loading',9:'loading'}}))
  assert.deepEqual([p.seen('seasonFact'),p.seen('seasonHead'),p.seen('seasonSays')],['10 of 13 weeks','Reading the season','10 weeks of 13 are in so far. Places are said when every week is in. Week 13 counts its finished games only.'])
  assert.deepEqual(seasonRows(p).map(r=>r.slice(1)),[['D.C.','…','90–45','66.7% of picks right','so far'],['JC','…','100–35','74.1% of picks right','so far'],['DJS','…','94–41','69.6% of picks right','so far'],['Thaddeus','…','93–42','68.9% of picks right','so far']],'the sheet’s order, no place, and what is in so far')
  assert.deepEqual([...hidden(),p.$('seasonChart').className,p.seen('seasonChart'),p.$('seasonChartNote').hidden,p.$('seasonChartAlt').textContent],[false,false,'se-chart is-empty','Drawn when every week is in.',true,''])
  assert.deepEqual(gridOf(p)[0].rows,['D.C. 9* 10 8   11* 7 7  10 8 9 11*','JC 8 11* 10*   11* 12* 7  12* 10 10* 9','DJS 9* 8 8   8 9 10  10 12* 9 11*','Thaddeus 8 8 7   10 10 11*  11 10 10* 8'],'weeks not read yet are empty')
  assert.equal(p.$('seasonGrid').children[0].children[1].children[0].children[4].getAttribute('aria-label'),'Week 4, still being read');assert.equal(p.seen('seasonLegend'),'Filled box: best of your four that week (ties share it). Week 13 is still being played. Empty: still being read.')
  // The rest arrives: the same rows are ranked in place.
  const rows=[...p.$('seasonFour').children];tellSeason(p,PICTURE())
  assert.deepEqual(seasonRows(p).map(r=>r[1]),['JC','DJS','Thaddeus','D.C.']);assert.deepEqual(new Set(p.$('seasonFour').children),new Set(rows),'no row is made again');assert.equal(p.$('seasonChart').className,'se-chart')
  // Weeks that could not be graded, and one that was never published: said by number, left out for everybody, a dot in the grid.
  tellSeason(p,summaryOf(BY,{left:{13:5},status:{4:'unavailable',7:'hold',2:'missing'}}))
  assert.equal(p.seen('seasonSays'),'JC is 1 win clear of DJS, 4 clear of Thaddeus, and 9 clear of D.C. Week 13 counts its finished games only. Weeks 4 and 7 could not be graded, so they are left out for everybody. Week 2 was not published, so it is left out for everybody.')
  assert.deepEqual([p.seen('seasonFact'),seasonRows(p).map(r=>r.slice(1,4))],['10 weeks',[['JC','1st','97–38'],['DJS','2nd','96–39'],['Thaddeus','3rd','93–42'],['D.C.','4th','88–47']]])
  BY[0].forEach((_,k)=>{const wins=BY.reduce((t,row,i)=>t+([1,3,6].includes(i)?0:row[k]),0);assert.equal(seasonRows(p).find(r=>r[1]===NAMES[k])[3],wins+'–'+(10*14-5-wins),'the total is of the ten weeks that count')})
  assert.deepEqual(gridOf(p)[0].rows[0],'JC 8 · 10* · 11* 11* · 7 9 12* 10 10* 9');assert.equal(p.seen('seasonLegend'),'Filled box: best of your four that week (ties share it). JC took or shared 5 weeks, DJS 4, Thaddeus 3, D.C. 3. Week 13 is still being played. A dot: Weeks 2, 4 and 7 are left out.')
  assert.deepEqual(p.$('seasonChart').querySelector('.se-x').children.map(n=>n.seen),['W1','W6','W10','W13'],'the picture runs over the weeks that count, under their own numbers')
  const out=p.$('seasonGrid').children[0].children[1].children[0].children[2];assert.deepEqual([out.className,out.getAttribute('aria-label')],['is-out','Week 2, left out'])
  // The first week of a season: places, no picture yet (and its room says why).
  tellSeason(p,summaryOf(BY.slice(0,1)))
  assert.deepEqual([p.seen('seasonFact'),p.seen('seasonHead'),p.seen('seasonSays'),p.seen('seasonChart'),p.$('seasonGap').hidden],['1 week','D.C. and DJS are level in front','D.C. and DJS are level, 1 win clear of JC and Thaddeus, who are level.','The picture starts when a second week is in.',false])
  assert.deepEqual(gridOf(p),[{caption:'Wins each week, Week 1',head:['','1'],rows:['D.C. 9*','DJS 9*','JC 8','Thaddeus 8']}])
  // An entry one week does not list: it has no total, stands last, and the others are ranked without it.
  tellSeason(p,summaryOf(BY.slice(0,5),{missing:{2:['DJS']}}))
  assert.equal(p.seen('seasonSays'),'JC is 5 wins clear of D.C. and 7 clear of Thaddeus. DJS could not be matched in Week 2, so there is no season total for DJS.')
  assert.deepEqual(seasonRows(p).map(r=>r.slice(1)),[['JC','1st','46–24','65.7% of picks right','leads your four'],['D.C.','2nd','41–29','58.6% of picks right','5 wins back'],['Thaddeus','3rd','39–31','55.7% of picks right','7 wins back'],['DJS','No total','','could not be matched in Week 2','']])
  assert.equal(gridOf(p)[0].rows[3],'DJS 9* · 8 7 8');assert.deepEqual(p.$('seasonChart').querySelector('.se-ends').children.map(n=>n.seen),['JC','D.C.','Thaddeus'],'no line for an entry without a total')
  // All level.
  tellSeason(p,summaryOf([[8,8,8,8],[9,9,9,9]]))
  assert.deepEqual([p.seen('seasonHead'),p.seen('seasonSays'),seasonRows(p).map(r=>[r[0],r[2],r[5]]),p.$('seasonChart').querySelector('.se-ends').children.map(n=>n.seen)],['All four are level','All four have 17 wins.',[['fb is-accent','tied 1st','all level'],['fb is-accent','tied 1st','all level'],['fb is-accent','tied 1st','all level'],['fb is-accent','tied 1st','all level']],['D.C. · JC · DJS · Thaddeus']])
  // Another season chosen in the week menu: it says which.
  tellSeason(p,summaryOf(BY.slice(0,3),{season:2025,index:[...[1,2,3].map(w=>({season:2025,week:w,revision:1})),{season:2026,week:1,revision:1}]}));assert.deepEqual([p.seen('seasonFact'),p.seen('seasonHead')],['2025 · 3 weeks','JC leads your four'])
  // An earlier week on screen does not change the season; a week as last checked and a week without picks are said.
  assert.deepEqual(seasonPlan(summaryOf(BY,{onScreen:9})).rows.map(r=>[r.name,r.record]),[['JC','126–56'],['DJS','120–62'],['Thaddeus','120–62'],['D.C.','113–69']])
  assert.deepEqual(seasonPlan(summaryOf(BY.slice(0,4),{status:{2:'delayed'},none:{3:['Thaddeus']}})).says,['D.C. and JC are level, 3 wins clear of DJS and Thaddeus, who are level.','Week 2 is as last checked: the newest check did not go through.','Thaddeus sent no picks in Week 3: every graded game there is a loss.'])
  // A season that could not be loaded, as season-record.js tells it: nobody, no numbers, and it says so.
  tellSeason(p,{season:null,week:null,latest:0,newest:true,status:'unavailable',weeks:[],people:[],games:null,reasons:['the weekly pool data could not be loaded (week data 503)']})
  assert.deepEqual([p.seen('seasonHead'),p.seen('seasonSays'),p.$('seasonFour').children.length,...hidden(),p.seen('seasonFact')],['No season to show','The season could not be loaded, so there is nothing to add up. It is tried again with the next score check.',0,true,true,''])
  assert.doesNotMatch(p.panel('season').seen,/503|week data|\d–\d/,'no reason of the machine’s and no number')
  tellSeason(p,null);assert.equal(p.seen('seasonHead'),'Loading the season…')
  for(const s of [PICTURE(),summaryOf(BY,{status:{4:'unavailable',2:'missing'}}),summaryOf(BY.slice(0,5),{missing:{2:['DJS']}}),summaryOf(BY.slice(0,4),{status:{2:'delayed'},none:{3:['Thaddeus']}}),summaryOf([[8,8,8,8]])])for(const text of seasonPlan(s).says){assert.match(text,/^\S.*[^.]\.$/,text);assert.doesNotMatch(text,BANNED)}
})

test('Season out of sight does nothing, and draws what it missed when it is opened; Home and More keep their one line',async()=>{
  const p=await page('home',{summary:PICTURE()});p.tell(sceneOf(week({games:GAMES})))
  assert.deepEqual([p.row('home-season'),p.$('seasonFour').children.length,p.seen('seasonHead')],['Season JC leads your four, 126–51',0,'Loading the season…'],'Home says its line; Season, never seen, has drawn nothing')
  p.go('more');assert.equal(p.row('more-season'),'Season record JC leads your four, 126–51')
  p.go('season');assert.deepEqual([p.seen('seasonHead'),p.$('seasonFour').children.length],['JC leads your four',4])
  p.go('home');const work=p.$('seasonFour').children.map(r=>r.seen).join('|');tellSeason(p,summaryOf(BY.slice(0,2)))
  assert.equal(p.$('seasonFour').children.map(r=>r.seen).join('|'),work,'told while Home is on screen: left as it was');assert.equal(p.row('home-season'),'Season D.C. and JC lead your four, 19–9')
  p.go('season');assert.deepEqual([p.seen('seasonHead'),p.seen('seasonFact')],['D.C. and JC are level in front','2 weeks'],'and brought up to date when it is opened')
  // While weeks cannot be graded Home and More say nothing of the season (as strict as before), and Season says which weeks.
  tellSeason(p,summaryOf(BY,{status:{4:'unavailable'}}));p.go('home');assert.equal(p.row('home-season'),'Season')
  const src=read('screen-season.js');assert.doesNotMatch(src,/localStorage|sessionStorage|indexedDB|cookie|fetch\(|innerHTML|insertAdjacentHTML|outerHTML|season-record\.js\?/,'nothing stored, fetched or written as markup, and the season module is not loaded a second time')
})

test('the pure plans of Season: week ranges in words, the picture’s scale, plates that never touch, and two tables past thirteen weeks',()=>{
  assert.equal(weeksWords([4]),'Week 4');assert.equal(weeksWords([1,2,3,4,5,6]),'Weeks 1–6');assert.equal(weeksWords([6,3]),'Weeks 3 and 6');assert.equal(weeksWords([1,2,3,5]),'Weeks 1–3 and 5');assert.equal(weeksWords([1,3,5,7]),'Weeks 1, 3, 5 and 7');assert.equal(weeksWords([2,2]),'Week 2');assert.equal(weeksWords([]),'')
  assert.deepEqual([gapPlan(seasonPlan(null)),gridPlan(seasonPlan(null)),gapPlan(seasonPlan(summaryOf(BY.slice(0,1))))],[null,null,null])
  // Eighteen weeks: two tables of nine, and week labels that do not touch.
  const long=seasonPlan(summaryOf([...BY,[9,9,9,9],[9,9,9,9],[9,9,9,9],[9,9,9,9],[10,9,9,9]])),grid=gridPlan(long),gap=gapPlan(long)
  assert.equal(ONE_BLOCK,13);assert.deepEqual(grid.blocks.map(b=>[b.caption,b.heads.length,b.rows.length,b.rows[0].cells.length]),[['Wins each week, Weeks 1–9',9,4,9],['Wins each week, Weeks 10–18',9,4,9]])
  assert.deepEqual(gap.xTicks.map(t=>t.label),['W1','W6','W11','W18']);assert.deepEqual(gridPlan(seasonPlan(summaryOf(BY.slice(0,13)))).blocks.length,1);assert.deepEqual(gridPlan(seasonPlan(summaryOf([...BY,[9,9,9,9]]))).blocks.map(b=>b.heads.length),[7,7])
  // Every length of season from 2 to 18 weeks: labels at least a label apart on the narrowest plot, first and last always there.
  for(let n=2;n<=18;n++){
    const g=gapPlan(seasonPlan(summaryOf(Array.from({length:n},(_,i)=>BY[i%13])))),plot=288-24-g.gutter
    assert.equal(g.xTicks[0].label,'W1');assert.equal(g.xTicks.at(-1).label,'W'+n);assert(g.xTicks.length<=5)
    for(let i=1;i<g.xTicks.length;i++)assert((g.xTicks[i].at-g.xTicks[i-1].at)*plot>=36,`${n} weeks at 320px: W labels ${i-1} and ${i} are ${((g.xTicks[i].at-g.xTicks[i-1].at)*plot).toFixed(1)}px apart`)
    assert(g.max%g.step===0&&g.yTicks.length<=6&&g.yTicks.at(-1)===g.max&&g.max>=Math.max(...g.lines.flatMap(l=>l.gaps)))
    assert(plot>=140,`${n} weeks: ${plot}px of plot at 320px`)
  }
  // Plates at the ends: close ends are moved apart by a plate and a gap, in order, and stay inside the picture.
  for(const by of [[[9,9,9,9],[9,8,7,6]],[[9,9,9,9],[9,9,9,8]],[[14,0,0,0],[14,1,0,2]],[[9,8,8,8],[9,8,9,7]],[[5,5,5,4],[0,1,2,14]]]){
    const g=gapPlan(seasonPlan(summaryOf(by)))
    for(const [i,e] of g.ends.entries()){assert(e.top>=-CHART.row/2&&e.top<=CHART.height-CHART.row/2,`${JSON.stringify(by)}: ${e.text} at ${e.top}`);if(i)assert(e.top-g.ends[i-1].top>=CHART.row+CHART.gap,`${e.text} touches ${g.ends[i-1].text}`);assert(e.width<=g.gutter-6)}
    assert.deepEqual(g.ends.flatMap(e=>e.names).sort(),[...NAMES].sort())
  }
  // The widest plate there can be (three level behind a leader) still leaves a plot on a 320px phone.
  const wide=gapPlan(seasonPlan(summaryOf([[9,8,8,8],[9,8,8,8]])));assert.deepEqual([wide.ends.map(e=>e.text),wide.gutter<=110],[['D.C.','JC · DJS · Thaddeus'],true])
  // Who led, in words, only when it is true.
  assert.match(gapPlan(seasonPlan(summaryOf([[9,8,7,6],[9,8,7,6]]))).note,/D\.C\. has led from the start\.$/);assert.match(gapPlan(seasonPlan(summaryOf([[8,9,7,6],[9,9,7,6],[10,8,7,6]]))).note,/D\.C\. has led since Week 3\.$/)
  assert.equal(gapPlan(seasonPlan(summaryOf([[9,9,7,6],[9,9,7,6]]))).note,'The top line is your four’s leader that week.','two level in front: nobody "has led"')
  // Three entries are "your group", never "your four".
  const three=seasonPlan(summaryOf([[9,8,7],[9,8,7]],{names:['A','B','C']}));assert.deepEqual([three.headline,three.rows[0].behind],['A leads your group','leads your group'])
})
test('What if: the words beside a plate never stand on the gold line of first place; they stand clear of it on their own side, and say the same place',async()=>{
  const {ordinal:ordinalOf}=await import('./field-track.js')
  // By hand, on a 320px phone (the picture is 288px, three columns of 96): JC is level on wins with first place and tied 12th
  // on the tiebreak. Its ball (64px) is in the middle of the last column, from 208. The words (50px) would stand 6px before it,
  // from 152 to 202, and the gold line (192 to 194) would run through them. They end 4px before the line, at 188.
  const scene={model:{started:false,rows:[]},ties:new Map()},after={rows:[{id:0,name:'JC',mine:true,rank:12,back:0,picks:[1]},{id:1,name:'field-0001',rank:12,back:0},{id:2,name:'Thaddeus',mine:true,rank:40,back:2,picks:[1]}]}
  const small=lanesPlan(scene,after,{width:288}),jc=small.lanes[0],lw=Math.ceil(sansWidth('tied 12th'))
  assert.deepEqual([small.n,small.cw,jc.left,jc.width,lw,jc.label],[3,96,208,64,50,{text:'tied 12th',right:100}]);assert.equal(288-100,2*96-4);assert(208-6-lw<192&&208-6>194,'6px before the ball they would be across the line')
  // Thaddeus, two behind, has no line near: its words are 6px after its plate, as they were.
  assert.deepEqual(small.lanes[1].label,{text:'40th',left:small.lanes[1].left+small.lanes[1].width+6})
  // At every width of a phone, with the plate in any column and words of any length, on either side of a plate or of an
  // outline: the words are whole in the picture, beside what they belong to, and 4px or more from the gold line.
  const clear=(geo,l,width)=>{
    const w=Math.ceil(sansWidth(l.label.text)),a=l.label.left??width-l.label.right-w,gold=(geo.n-1)*width/geo.n,at=`${l.name} "${l.label.text}" at ${width}px: ${a} to ${a+w}, the line at ${gold}`
    assert(a>=-.05&&a+w<=width+.05,at);assert(a+w<=gold-3.9||a>=gold+5.9,at);assert(a+w<=l.left+.05||a>=l.left+l.width-.05,at)
    if(l.ghost)assert(a+w<=l.ghost.left+.05||a>=l.ghost.left+l.ghost.width-.05,at)
    return a+w<=gold?-1:1
  }
  let words=0,moved=0,sides=new Set()
  for(const width of [288,312,328,343,358,361,379,380,398])for(const name of ['JC','D.C.','DJS','Thaddeus'])for(const rank of [1,5,12,158])for(const tied of [false,true])for(let far=2;far<=8;far++)for(let back=0;back<=far;back++)for(const from of [null,0,1,far]){
    const row={id:0,name,mine:true,rank,back,lead:rank===1,picks:[1]},rows=[row,...(tied?[{id:1,name:'field-0001',rank,back}]:[]),{id:2,name:'Bo',mine:true,rank:200,back:far,picks:[1]}]
    const now={started:from!=null,rows:from==null?[]:[{id:0,name,mine:true,rank:rank+1,back:from},{id:2,name:'Bo',mine:true,rank:200,back:far}]}
    const geo=lanesPlan({model:now,ties:new Map()},{rows},{width}),l=geo.lanes[0];if(!l.label)continue
    words++;sides.add(clear(geo,l,width));assert.equal(l.label.text,from!=null&&Math.min(from,geo.n-1)!==Math.min(back,geo.n-1)?ordinalOf(rank+1):(tied?'tied ':'')+ordinalOf(rank))
    // How many of them the line would have crossed 6px from the plate or the outline.
    const w=Math.ceil(sansWidth(l.label.text)),a=l.label.left??width-l.label.right-w,edge=l.ghost??l,near=a+w<=edge.left?edge.left-6-w:edge.left+edge.width+6;if(Math.abs(near-a)>.2)moved++
  }
  assert(words>10000&&moved>300&&sides.size===2,`the cases were really drawn: ${words} words, ${moved} of them moved clear of the line, on both sides of it`)
})
