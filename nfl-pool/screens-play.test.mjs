// Games, Picks and Compare, on the page as it ships.
// page() is the page as it ships with the shell and every screen module on it (test-support/screen-page.mjs); week() and
// sceneOf() make a week in any state (test-support/scene-fixture.mjs). What a visitor could read is read back, a refresh with
// nothing new is held to no work, and every state a week can be in is gone through: loading, before kickoff, the first
// games on, between windows, live, all final, old scores, a hold, a game called off, no pool published, an entry without picks.
// The checks that guarded the old Game Center, the Swing Games board and the Pick Board for safety, privacy and the word
// LIVE are here for the screens that took their place.
process.env.TZ='America/New_York'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {page} from './test-support/screen-page.mjs'
import {week,sceneOf,NOW,GAMES,FOUR,iso} from './test-support/scene-fixture.mjs'
import {windowOf,byWindow,wonSide,mostPicked,markOf,sideNow,stateWords,rowNote,finalLabel,soonLabel,shareWords,gameFacts,gamesPlan,bestPlan} from './screen-games.js'
import {monograms,markMap} from './entry-marks.js'

const read=path=>readFileSync(new URL('./'+path,import.meta.url),'utf8')
const VIEWS=['games', 'picks', 'compare']
const soon=g=>({away:g.away,home:g.home,state:'soon',kickoff:g.kickoff,tiebreak:g.tiebreak})
const PRE=GAMES.map(soon),FINAL=GAMES.map(g=>g.state==='live'?{...g,state:'final',clock:undefined}:g),game=(i,change)=>GAMES.map((g,j)=>j===i?{...g,...change}:g)
const chase={field:0,others:[{name:'field-0147',picks:['DET','NYG','HOU','TEN'],guess:47}]}
// Words the brief rules out, on any screen: old shorthand, the old pills, and an em dash.
const BANNED=/T-\d|\bTB\b|PENDING|ALIVE|tracked entries|swing|revision|\bfeed\b|slate|0 back|—/i
// A page on one view, told a week the way the engine and weekly-field.js would tell it: the scene, and the engine's own
// answer about the games (poolcenter:picks), which a game's details ask for the counts.
async function shown(view,w){
  const p=await page(view);let now=w
  p.doc.addEventListener('poolcenter:picks',e=>{e.detail.snapshot=now?.picks??null})
  const tell=(next,opt)=>{now=next;const scene=next?sceneOf(next,opt):null;p.tell(scene);return scene}
  if(w)tell(w)
  return{...p,tell}
}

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

// ---- Games.
const bigOf=p=>p.$('gamesNow').children.map(item=>item.children[0])
const listOf=(p,id)=>p.$(id).children.map(node=>node.tag==='h3'?['window',node.children[0].seen,node.children[1].seen]:['game',node.children[0].getAttribute('aria-label'),node.children[1].hidden?'':node.children[1].seen])
const marksOf=(p,id)=>p.$(id).children.filter(node=>node.tag!=='h3').map(node=>node.querySelectorAll('.gm-mark').map(m=>m.getAttribute('data-mark')))

test('Games with games on, as approved: On now with the LIVE tag and Refresh, each game large with the pool’s split and who needs which side, the one sentence with the way into What if, then the finals in their windows with right and wrong for each of the four',async()=>{
  const p=await shown('games',week(chase)),panel=p.panel('games')
  assert.deepEqual([p.seen('gamesTitle'),p.$('gamesLive').hidden,p.seen('gamesLive'),p.$('refresh').tag,p.$('refresh').type,p.seen('refresh')],['On now',false,'Live','button','button','Refresh'])
  const big=bigOf(p)
  assert.deepEqual(big.map(g=>[g.className,g.getAttribute('aria-label')]),[['sc-game is-big is-live','HOU at IND, 14 to 10, being played, 3rd 9:12'],['sc-game is-big is-live','JAX at TEN, 20 to 24, being played, 3rd 9:12']])
  assert.deepEqual(big.map(g=>g.querySelector('.sc-game-top').children.map(c=>c.seen)),[['HOU','14','3rd 9:12','10','IND'],['JAX','20','3rd 9:12 tiebreak game','24','TEN']])
  // The split: the words under the bar say both shares; the bar is a drawing of the first and is hidden from a screen reader.
  assert.deepEqual(big.map(g=>{const s=g.querySelector('.gm-share');return[s.children[1].seen,s.children[2].seen,s.children[0].children[0].style.width,s.children[0].getAttribute('aria-hidden')]}),[['40% of the pool has HOU','60% has IND','40%','true'],['60% of the pool has JAX','40% has TEN','60%','true']])
  assert.deepEqual(big.map(g=>g.children.map(c=>c.className.split(' ')[0])),[['sc-game-top','gm-share','sc-need','sc-game-note'],['sc-game-top','gm-share','sc-need','sc-game-note']],'the split stands between the score and who needs whom')
  assert.deepEqual(big.map(g=>g.querySelector('.sc-need').children.map(side=>[side.children[0].seen,side.children[1].children.map(pl=>pl.seen)])),[[['Need HOU',['JC']],['Need IND',['D.C.','DJS','Thaddeus']]],[['Need JAX',['D.C.','JC','DJS']],['Need TEN',['Thaddeus']]]])
  assert.deepEqual([p.seen('gamesBestText'),p.$('gamesBestLink').hidden,p.$('gamesBestLink').getAttribute('href'),p.$('gamesBest').className],['If IND and JAX both come back, D.C. and DJS are tied for 1st at 4–0.',false,'./?view=whatif','sc-best'])
  assert.equal(p.seen('gamesNote'),'Scores check themselves every 10 seconds.')
  // Nothing is to come, so that list is out of the page. The finals: a line for each window with the four names, then the games.
  assert.equal(p.$('gamesSoon').hidden,true)
  assert.deepEqual([p.$('gamesFinal').hidden,p.seen('gamesFinalFact')],[false,'2 of 4 games'])
  assert.deepEqual(listOf(p,'gamesFinalList'),[['window','Thursday early','D.C. JC DJS Thad.'],['game','DET 27, CHI 20. DET won. D.C. right, JC right, DJS right, Thaddeus wrong.',''],['window','Sunday early','D.C. JC DJS Thad.'],['game','DAL 17, NYG 24. NYG won. D.C. right, JC wrong, DJS right, Thaddeus right.','']])
  assert.deepEqual(marksOf(p,'gamesFinalList'),[['right','right','right','wrong'],['right','wrong','right','right']])
  const rows=p.$('gamesFinalList').children.filter(n=>n.tag!=='h3').map(n=>n.children[0])
  assert.deepEqual(rows.map(r=>[r.tag,r.type,r.getAttribute('data-won'),r.getAttribute('aria-expanded'),r.querySelector('.gm-line').children.map(c=>c.seen)]),[['button','button','away','false',['DET','27','CHI','20']],['button','button','home','false',['DAL','17','NYG','24']]],'the winner is marked on the row, so it is set in full ink and the loser quiet')
  for(const names of p.$('gamesFinalList').querySelectorAll('.gm-band-names'))assert.equal(names.getAttribute('aria-hidden'),'true','the names over the marks are for the eye: each row says its marks by name')
  assert.equal(p.row('games-rulings'),'Rulings None this week');assert.equal(panel.querySelector('[data-row="games-rulings"]').getAttribute('href'),'./?view=rules')
  assert.match(panel.seen,/Only final NFL results are official\. A tied NFL game is a loss for both sides\. Scores from ESPN\.$/)
  assert.doesNotMatch(panel.seen,BANNED)
  // The old page is gone from it: the grid, the Swing Games board and its list, and their words.
  for(const gone of ['gamegrid','swingBoard','swingList','swingJump','swingMeta','games-title','swing-title'])assert.equal(p.$(gone),null,gone)
  assert.doesNotMatch(panel.seen,/Game Center|Swing Games|Rooting guide|10 sec refresh/)
  // The engine's own Refresh and its own warnings are still on this screen, by the ids it writes to.
  assert.equal(p.$('refresh').closest('[data-view-panel]'),panel);assert.equal(p.$('error').closest('[data-view-panel]'),panel);assert.equal(p.$('error').getAttribute('aria-live'),'polite')
  assert.match(read('weekly-app.js'),/\$\('refresh'\)\.addEventListener\('click',\(\)=>void refresh\(\)\);/)
})

test('Games through a week: before the week is on screen, before kickoff, between windows, and when every game is over',async()=>{
  const p=await shown('games',null),panel=p.panel('games')
  // Loading: the head and Refresh are there, with one plain sentence; no list, no LIVE.
  assert.deepEqual([p.seen('gamesTitle'),p.$('gamesLive').hidden,p.seen('gamesSays'),p.$('gamesSoon').hidden,p.$('gamesFinal').hidden,p.$('gamesBest').hidden,p.$('gamesNote').hidden,p.seen('refresh')],['On now',true,'The games appear here once the week is on screen.',true,true,true,true,'Refresh'])
  p.tell(null);assert.equal(p.seen('gamesSays'),'The games appear here once the week is on screen.','said once')
  // Before kickoff: nothing is on; every game is to come, in its window, with how the pool leans and who needs whom.
  p.tell(week({...chase,games:PRE}))
  assert.deepEqual([p.seen('gamesTitle'),p.$('gamesLive').hidden,p.seen('gamesSays'),p.$('gamesNow').children.length,p.$('gamesBest').hidden,p.seen('gamesNote')],['On now',true,'No game is being played right now. Next: Thu 1:00 PM.',0,true,'Scores check themselves every 10 seconds.'])
  assert.deepEqual([p.$('gamesSoon').hidden,p.seen('gamesSoonFact'),p.$('gamesFinal').hidden],[false,'4 games',true])
  assert.deepEqual(listOf(p,'gamesSoonList'),[['window','Thursday early','Thu 1:00 PM'],['game','DET at CHI, Thu 1:00 PM. Most of the pool has DET 80%. D.C., JC and DJS need DET. Thaddeus needs CHI.',''],
    ['window','Sunday early','Sun 1:00 PM'],['game','DAL at NYG, Sun 1:00 PM. Most of the pool has NYG 80%. JC needs DAL. D.C., DJS and Thaddeus need NYG.',''],
    ['window','Sunday night','Sun 8:20 PM'],['game','HOU at IND, Sun 8:20 PM. Most of the pool has IND 60%. JC needs HOU. D.C., DJS and Thaddeus need IND.',''],['game','JAX at TEN, Sun 8:20 PM. Most of the pool has JAX 60%. D.C., JC and DJS need JAX. Thaddeus needs TEN.','']])
  const first=p.$('gamesSoonList').children[1].children[0]
  assert.deepEqual([first.tag,first.querySelector('.gm-teams').seen,first.querySelector('.gm-row-fact').seen,first.querySelector('.gm-need').children.map(s=>[s.children[0].seen,s.children[1].children.map(pl=>pl.className+':'+pl.seen)])],
    ['button','DET at CHI','DET 80%',[['DET',['sc-plate:D.C.','sc-plate:JC','sc-plate:DJS']],['CHI',['sc-plate:Thaddeus']]]])
  // Between windows: the finals so far, the games still to come, and the sentence about them.
  p.tell(week({...chase,games:[GAMES[0],GAMES[1],soon(GAMES[2]),soon(GAMES[3])]}))
  assert.deepEqual([p.seen('gamesSays'),p.seen('gamesBestText'),p.$('gamesBestLink').hidden,p.seen('gamesSoonFact'),p.seen('gamesFinalFact')],['No game is being played right now. Next: Sun 8:20 PM.','If IND and JAX both win, D.C. and DJS are tied for 1st at 4–0.',false,'2 games','2 of 4 games'])
  assert.deepEqual(listOf(p,'gamesSoonList').map(r=>r[0]+':'+r[1].slice(0,10)),['window:Sunday nig','game:HOU at IND','game:JAX at TEN'])
  // Every game over: nothing is on or to come, nothing checks itself any more, and no sentence about what could happen.
  p.tell(week({...chase,games:FINAL}))
  assert.deepEqual([p.seen('gamesSays'),p.$('gamesLive').hidden,p.$('gamesSoon').hidden,p.$('gamesBest').hidden,p.$('gamesNote').hidden,p.seen('gamesFinalFact')],['Every game is over.',true,true,true,true,'4 of 4 games'])
  assert.deepEqual(listOf(p,'gamesFinalList').map(r=>r[1]),['Thursday early','DET 27, CHI 20. DET won. D.C. right, JC right, DJS right, Thaddeus wrong.','Sunday early','DAL 17, NYG 24. NYG won. D.C. right, JC wrong, DJS right, Thaddeus right.','Sunday night','HOU 14, IND 10. HOU won. D.C. wrong, JC right, DJS wrong, Thaddeus wrong.','JAX 20, TEN 24. TEN won. D.C. wrong, JC wrong, DJS wrong, Thaddeus right.'])
  assert.doesNotMatch(panel.seen,BANNED)
  // Sixteen games before kickoff: every one is listed once, in schedule order, in the windows of a full week.
  const many=Array.from({length:16},(_,i)=>({away:'A'+i,home:'H'+i,state:'soon',kickoff:['2026-12-04T01:15:00Z','2026-12-06T18:00:00Z','2026-12-06T21:05:00Z','2026-12-06T21:25:00Z','2026-12-07T01:20:00Z','2026-12-08T01:15:00Z'][i===0?0:i<9?1:i<11?2:i<14?3:i<15?4:5],tiebreak:i===15}))
  p.tell(week({games:many,field:6,four:{A:[...many.map(g=>g.away),40],B:[...many.map(g=>g.home),44]}}))
  const all=listOf(p,'gamesSoonList')
  assert.deepEqual(all.filter(r=>r[0]==='window').map(r=>[r[1],r[2]]),[['Thursday night','Thu 8:15 PM'],['Sunday early','Sun 1:00 PM'],['Sunday late',''],['Sunday night','Sun 8:20 PM'],['Monday night','Mon 8:15 PM']],'a window whose games start at different minutes names no one time')
  assert.deepEqual([all.filter(r=>r[0]==='game').length,p.seen('gamesSoonFact')],[16,'16 games']);assert.deepEqual(p.$('gamesSoonList').querySelectorAll('.gm-teams').map(t=>t.children[0].seen),many.map(g=>g.away))
  assert.deepEqual(p.$('gamesSoonList').children.filter(n=>n.tag!=='h3').slice(9,11).map(n=>n.querySelector('.gm-row-fact').seen.replace(/ · .*/,'')),['Sun 4:05 PM','Sun 4:05 PM'],'then each game says its own')
})

test('Games when something cannot be verified: old scores, a game on hold, a halted game, a game the page cannot check, and scores that have not come',async()=>{
  // Old scores: nothing is live. No LIVE tag, no live rule, the last known score said as that, no promise of the next check.
  const p=await shown('games',week({...chase,stamp:iso(NOW-5*60000),fed:false})),panel=p.panel('games')
  assert.deepEqual([p.seen('gamesTitle'),p.$('gamesLive').hidden,p.seen('gamesSays'),p.$('gamesNote').hidden],['On now',true,'Scores are not current, so these are the last known and nothing is shown as live.',true])
  assert.deepEqual(bigOf(p).map(g=>[g.className,g.getAttribute('aria-label'),g.querySelector('.sc-tag').className]),[['sc-game is-big','HOU at IND, 14 to 10, Last known','sc-tag is-quiet'],['sc-game is-big','JAX at TEN, 20 to 24, Last known','sc-tag is-quiet']])
  assert.deepEqual([p.seen('gamesBestText'),p.$('gamesBestLink').hidden,p.$('gamesBest').className],['What can still happen is not said while scores are old.',true,'sc-best is-quiet'],'no paths to first while scores are old, and no way into What if from here')
  assert.doesNotMatch(panel.seen.replace(/not shown as live|nothing is shown as live/g,''),/\blive\b/i)
  // A game on hold while another is played: the one being played first, live; the held one as that, with its last score.
  p.tell(week({...chase,games:game(2,{state:'hold'})}))
  assert.deepEqual([p.seen('gamesTitle'),p.$('gamesLive').hidden,p.seen('gamesSays')],['On now',false,'1 game is waiting and counts for nobody yet.'])
  assert.deepEqual(bigOf(p).map(g=>[g.className,g.getAttribute('aria-label'),g.querySelector('.sc-game-note').seen]),[['sc-game is-big is-live','JAX at TEN, 20 to 24, being played, 3rd 9:12',''],['sc-game is-big','HOU at IND, 14 to 10, On hold','On hold: it counts for nobody yet.']])
  assert.deepEqual([p.seen('gamesBestText'),p.$('gamesBestLink').hidden],['What can still happen is not said while a game is on hold.',true])
  // A game the score source halted, and one the page cannot check: neither is live, neither is to come, each says its word.
  p.tell(week({...chase,games:[GAMES[0],GAMES[1],{...GAMES[2],state:'halted'},{...GAMES[3],state:'unverified'}]}))
  assert.deepEqual([p.seen('gamesTitle'),p.$('gamesLive').hidden,p.seen('gamesSays'),p.$('gamesSoon').hidden],['Waiting',true,'No game is being played right now. 2 games are waiting and count for nobody yet.',true])
  assert.deepEqual(bigOf(p).map(g=>[g.className,g.getAttribute('aria-label'),g.querySelector('.sc-game-note').seen]),[['sc-game is-big','HOU at IND, 14 to 10, Suspended','This game can’t be checked right now, so it is not counted as live.'],['sc-game is-big','JAX at TEN, 20 to 24, Not checked','This game can’t be checked right now, so it is not counted as live.']])
  assert.equal(panel.querySelectorAll('.is-live').length,0)
  // A halted game that never started (postponed) is not listed as to come and shows no kickoff time, tapped open or not.
  p.tell(week({...chase,games:[GAMES[0],GAMES[1],{away:'HOU',home:'IND',state:'halted',word:'Postponed',kickoff:GAMES[2].kickoff},soon(GAMES[3])]}))
  assert.deepEqual([bigOf(p).map(g=>g.getAttribute('aria-label')),listOf(p,'gamesSoonList').map(r=>r[1].slice(0,10))],[['HOU at IND, Postponed'],['Sunday nig','JAX at TEN']])
  p.$('gamesNow').children[0].children[1].click()
  assert.deepEqual(p.$('gamesNow').children[0].querySelectorAll('dt').map(n=>n.seen),['Now','The pool','Your four']);assert.doesNotMatch(p.$('gamesNow').children[0].seen,/8:20/)
  assert.equal(p.$('gamesNow').children[0].querySelector('dd').seen,'Postponed. It can’t be checked right now, so it is not counted as live.')
  // Scores that have not arrived, or could not be loaded: every game is listed as to come and nothing claims more.
  p.tell(week({...chase,games:PRE,stamp:null,fed:false,share:{ready:false,reason:'Scores for this week are still loading.'}}))
  assert.deepEqual([p.seen('gamesSays'),p.$('gamesLive').hidden,p.$('gamesNote').hidden,listOf(p,'gamesSoonList').filter(r=>r[0]==='game').length],['Scores have not arrived yet.',true,true,4])
  p.tell(week({...chase,games:PRE,stamp:null,fed:false,share:{ready:false,reason:'Scores could not be loaded.'}}))
  assert.equal(p.seen('gamesSays'),'Scores could not be loaded yet, so every game is listed as to come.')
  assert.doesNotMatch(panel.seen,BANNED)
})

test('Games says a tie, a game called off and a missing pick with a mark and with words, never by colour alone; without the pool’s picks it shows no split',async()=>{
  // A tied NFL game and a game called off, among the finals.
  const p=await shown('games',week({...chase,games:[{...GAMES[0],hs:27},{...GAMES[1],state:'void'},GAMES[2],GAMES[3]]}))
  assert.deepEqual(listOf(p,'gamesFinalList'),[['window','Thursday early','D.C. JC DJS Thad.'],['game','DET 27, CHI 27. Tied, a loss for both sides. D.C. wrong, the game was tied, JC wrong, the game was tied, DJS wrong, the game was tied, Thaddeus wrong, the game was tied.','Tied: a loss for both sides.'],
    ['window','Sunday early','D.C. JC DJS Thad.'],['game','DAL 17, NYG 24. Called off, it counts for nobody. D.C. not counted, JC not counted, DJS not counted, Thaddeus not counted.','Called off: it counts for nobody.']])
  assert.deepEqual(marksOf(p,'gamesFinalList'),[['wrong','wrong','wrong','wrong'],['off','off','off','off']])
  assert.deepEqual(p.$('gamesFinalList').children.filter(n=>n.tag!=='h3').map(n=>n.children[0].getAttribute('data-won')),['none','none'],'neither side is set as the winner')
  assert.equal(p.seen('gamesFinalFact'),'2 of 4 games')
  // An entry that left one game out, and one that sent in nothing at all.
  p.tell(week({...chase,four:{...FOUR,JC:['DET',null,'HOU','JAX',51],DJS:[null,null,null,null,null]}}))
  assert.deepEqual(listOf(p,'gamesFinalList')[3],['game','DAL 17, NYG 24. NYG won. D.C. right, JC no pick, wrong, DJS no pick, wrong, Thaddeus right.','No pick: JC.'])
  assert.deepEqual(marksOf(p,'gamesFinalList')[1],['right','wrong','wrong','right'])
  assert.deepEqual(bigOf(p)[0].querySelector('.sc-need').children.map(side=>side.children[1].children.map(pl=>pl.seen)),[['JC'],['D.C.','Thaddeus']],'an entry with no picks needs neither side')
  // The pool's picks are not published: no split is drawn or said, and nothing about places.
  p.tell(week({published:false}))
  assert.deepEqual(bigOf(p).map(g=>g.querySelector('.gm-share').hidden),[true,true]);assert.equal(p.$('gamesBest').hidden,true);assert.doesNotMatch(p.panel('games').seen,/% of the pool|% has/)
  p.tell(week({published:false,games:PRE}));assert.deepEqual(p.$('gamesSoonList').querySelectorAll('.gm-row-fact').map(n=>n.seen),['','','',''])
  // The marks are drawn by the stylesheet from data-mark, each kind its own shape, the colours the theme's right and wrong.
  const css=read('screens.css')
  for(const rule of ['.gm-mark[data-mark="right"]{color:var(--pc-win)}','.gm-mark[data-mark="wrong"]{color:var(--pc-loss)}','.gm-mark[data-mark="right"]::before{','.gm-mark[data-mark="wrong"]::before,.gm-mark[data-mark="wrong"]::after{','.gm-mark[data-mark="off"]::before{'])assert(css.includes('\n'+rule),rule)
})

test('tapping a game shows its details in place: kickoff, what it is doing, the pool’s split with the counts, each of the four’s pick, the tiebreak and what a ruling did; one game open at a time, kept over a refresh and closed by a new week',async()=>{
  const w=week(chase),p=await shown('games',w)
  const items=()=>[...p.$('gamesNow').children,...p.$('gamesFinalList').children.filter(n=>n.tag!=='h3')],detail=item=>item.querySelector('.gm-detail'),facts=item=>detail(item).querySelectorAll('dt').map((dt,i)=>[dt.seen,detail(item).querySelectorAll('dd')[i].seen])
  const [hou,jax,det]=items()
  // Closed to begin with; the switch says so and names the box it opens.
  for(const item of items()){const sw=item.querySelector('[aria-controls]');assert.equal(sw.getAttribute('aria-expanded'),'false');assert.equal(p.$(sw.getAttribute('aria-controls')),detail(item));assert.equal(detail(item).hidden,true)}
  assert.deepEqual([hou.children[1].tag,hou.children[1].seen],['button','Details'])
  jax.children[1].focus();jax.children[1].click()
  assert.deepEqual([detail(jax).hidden,jax.children[1].getAttribute('aria-expanded'),detail(hou).hidden],[false,'true',true])
  assert.deepEqual(facts(jax),[['Kickoff','Sun 8:20 PM'],['Now','Being played, 3rd 9:12.'],['The pool','3 of 5 entries have JAX (60%), 2 have TEN (40%).'],['Your four','D.C. has JAX (behind now), JC has JAX (behind now), DJS has JAX (behind now), Thaddeus has TEN (ahead now).'],['Tiebreak','This is the tiebreak game: level on wins, the closest guess at its total goes ahead.']])
  // A refresh with a new score: the same nodes, the same game open, the focus where it was, the new facts.
  const node=jax,button=jax.children[1]
  p.tell(week({...chase,games:game(3,{as:27})}))
  assert.equal(items()[1],node);assert.equal(p.doc.activeElement,button);assert.equal(detail(node).hidden,false)
  assert.equal(facts(node)[3][1],'D.C. has JAX (ahead now), JC has JAX (ahead now), DJS has JAX (ahead now), Thaddeus has TEN (behind now).')
  // A tap on the game itself is the same switch; a tap on another game moves the one open place there.
  hou.children[0].click();assert.deepEqual([detail(hou).hidden,detail(jax).hidden,jax.children[1].getAttribute('aria-expanded')],[false,true,'false'])
  det.children[0].click();assert.deepEqual([detail(det).hidden,detail(hou).hidden,det.children[0].getAttribute('aria-expanded')],[false,true,'true'])
  assert.deepEqual(facts(det),[['Kickoff','Thu 1:00 PM'],['Now','Final. DET won 27–20.'],['The pool','4 of 5 entries have DET (80%), 1 has CHI (20%).'],['Your four','D.C. has DET (right), JC has DET (right), DJS has DET (right), Thaddeus has CHI (wrong).']])
  det.children[0].click();assert.equal(detail(det).hidden,true,'a second tap closes it')
  // A game called off by a ruling under review, and a game on hold: the ruling is said in this page's own words.
  hou.children[0].click()
  const ruled=week({...chase,games:[GAMES[0],{...GAMES[1],state:'void'},{...GAMES[2],state:'hold'},GAMES[3]]});ruled.picks.games[1].underReview='the organizer is looking at it again';ruled.picks.games[1].note='Commissioner ruling · UNDER REVIEW'
  p.tell(ruled)
  assert.deepEqual(facts(p.$('gamesNow').children[1]),[['Now','On hold. It counts for nobody yet.'],['The pool','2 of 5 entries have HOU (40%), 3 have IND (60%).'],['Your four','D.C. has IND (on hold), JC has HOU (on hold), DJS has IND (on hold), Thaddeus has IND (on hold).'],['Ruling','A ruling on this game can’t be used right now, so it is not counted.']])
  p.$('gamesFinalList').children[3].children[0].click()
  assert.deepEqual(facts(p.$('gamesFinalList').children[3]),[['Now','Called off. It counts for nobody.'],['The pool','1 of 5 entries has DAL (20%), 4 have NYG (80%).'],['Your four','D.C. has NYG (not counted), JC has DAL (not counted), DJS has NYG (not counted), Thaddeus has NYG (not counted).'],['Ruling','Called off by a ruling of the organizer. That ruling is under review.']])
  assert.doesNotMatch(p.panel('games').seen,/looking at it again|Commissioner|UNDER REVIEW/,'the engine’s note and anything free-written never reach the page')
  // Another week (or another sheet of the same one): nothing is open.
  p.tell(week({...chase,revision:2}));assert.equal(p.panel('games').querySelectorAll('.gm-detail').filter(d=>!d.hidden).length,0)
  // Without the engine's answer (an old page) the split is still said, in percent.
  assert.deepEqual(gameFacts(sceneOf(w).games[2]).find(f=>f.label==='The pool'),{label:'The pool',text:'40% have HOU, 60% have IND.'})
})

test('a score check costs Games only what changed, nothing when nothing did, and nothing at all while another screen is shown',async()=>{
  const p=await shown('games',week(chase)),first=sceneOf(week(chase))
  let before=p.doc.work;p.tell(week(chase),{previous:first});assert(p.doc.work-before<=0,'the same week again')
  // The clock moved: the tag and the label of that one game, and nothing else. No node is made, moved or removed.
  const nodes=[...p.$('gamesNow').children,...p.$('gamesFinalList').children];before=p.doc.work
  p.tell(week({...chase,games:game(2,{clock:'8:40 - 3rd'})}))
  assert.deepEqual([...p.$('gamesNow').children,...p.$('gamesFinalList').children],nodes);assert(p.doc.work-before<=3,`a clock tick wrote ${p.doc.work-before} times`)
  assert.equal(bigOf(p)[0].getAttribute('aria-label'),'HOU at IND, 14 to 10, being played, 3rd 8:40')
  // Hidden: nothing is drawn. Back in sight: it draws what it missed.
  p.go('home');before=p.doc.work;const label=bigOf(p)[0].getAttribute('aria-label')
  p.tell(week({...chase,games:game(2,{as:21})}));assert.equal(bigOf(p)[0].getAttribute('aria-label'),label,'Games, out of sight, is left as it was')
  p.go('games');assert.equal(bigOf(p)[0].getAttribute('aria-label'),'HOU at IND, 21 to 10, being played, 3rd 9:12')
  // A game that ends moves from the top to the finals; the others keep their nodes.
  const jax=p.$('gamesNow').children[1];p.tell(week({...chase,games:game(2,{state:'final',as:21})}))
  assert.deepEqual([p.$('gamesNow').children.length,p.$('gamesNow').children[0]===jax,listOf(p,'gamesFinalList').length],[1,true,6])
  // Every word is written as text; nothing in these screens parses markup.
  for(const file of ['screen-games.js','screen-picks.js'])assert.doesNotMatch(read(file),/innerHTML|outerHTML|insertAdjacentHTML|document\.write/,file)
  const odd=await shown('games',week({field:2,games:[{away:'<b>A',home:'B&C',state:'live',as:3,hs:0,clock:'<i>x',kickoff:GAMES[2].kickoff,tiebreak:true},{away:'D"',home:"E'",state:'final',as:1,hs:0,kickoff:GAMES[0].kickoff}],four:{'<img src=x>':['<b>A','D"',40],'a&b':['B&C',"E'",41]}}))
  assert(odd.panel('games').seen.includes('<b>A 3 <i>x tiebreak game 0 B&C'));assert(odd.panel('games').seen.includes('<img src=x>'));assert.equal(odd.panel('games').querySelectorAll('img,i.x').length,0)
})

test('the pure parts of Games: kickoff windows in Eastern time, a pick’s mark and its words, a game in a sentence, the plan for every state',()=>{
  // Windows: the day and the part of it in Eastern time, whatever the device's zone, across the clock change.
  assert.deepEqual(['2026-12-04T01:15:00Z','2026-12-06T18:00:00Z','2026-12-06T21:25:00Z','2026-12-07T01:20:00Z','2026-12-08T01:15:00Z','2026-10-04T13:30:00Z','2026-11-26T17:30:00Z','2026-12-19T21:30:00Z','2026-11-01T18:00:00Z','2026-10-25T17:00:00Z'].map(k=>windowOf(k).label),
    ['Thursday night','Sunday early','Sunday late','Sunday night','Monday night','Sunday morning','Thursday early','Saturday late','Sunday early','Sunday early'])
  assert.equal(windowOf('2026-12-06T18:00:00Z','America/Los_Angeles').label,'Sunday morning','the zone is named, never the device’s');assert.notEqual(windowOf('2026-12-06T18:00:00Z').key,windowOf('2026-12-13T18:00:00Z').key)
  for(const none of [null,undefined,'','soon',42])assert.deepEqual(windowOf(none),{key:'~',label:'Time to come'})
  const g=(index,kickoff,when='t')=>({index,kickoff,when})
  assert.deepEqual(byWindow([g(3,null,''),g(2,'2026-12-06T21:25:00Z','b'),g(1,'2026-12-06T18:00:00Z','a'),g(0,'2026-12-06T21:05:00Z','c'),g(4,'2026-12-06T18:00:00Z','a')]).map(w=>[w.label,w.when,w.games.map(x=>x.index)]),
    [['Sunday early','a',[1,4]],['Sunday late','',[0,2]],['Time to come','',[3]]],'earliest first, as published inside one minute, a game with no time last')
  // A pick's mark is the grade the engine gave it.
  assert.deepEqual([['correct','DET'],['incorrect','DET'],['incorrect',null],['tie','DET'],['tie',null],['void','DET'],['hold','DET'],['pending','DET'],['pending',null]].map(([result,team])=>{const m=markOf({result,team});return m.kind+':'+m.says}),
    ['right:right','wrong:wrong','wrong:no pick, wrong','wrong:wrong, the game was tied','wrong:no pick','off:not counted','off:on hold','open:','open:no pick'])
  assert.deepEqual(markOf(undefined),{kind:'open',says:'no pick'})
  const live={away:'HOU',home:'IND',awayScore:14,homeScore:10}
  assert.deepEqual([sideNow('HOU',live),sideNow('IND',live),sideNow('IND',{...live,homeScore:14}),sideNow(null,live),sideNow('HOU',{...live,awayScore:null})],['ahead','behind','level','','level'])
  assert.deepEqual([wonSide({away:'A',home:'B',winner:'A'}),wonSide({away:'A',home:'B',winner:'home'}),wonSide({away:'A',home:'B',winner:null}),wonSide({away:'A',home:'B',winner:'C'})],['away','home',null,null])
  assert.deepEqual([mostPicked({away:'A',home:'B',share:{away:46,home:54}}),mostPicked({away:'A',home:'B',share:{away:50,home:50}}),mostPicked({away:'A',home:'B',share:{away:61,home:39}}),mostPicked({away:'A',home:'B',share:null})],['B 54%','even','A 61%',''])
  assert.equal(shareWords({share:null}),null)
  // What a game is doing, in whole sentences. LIVE is said of nothing; "being played" only of a live game with current scores.
  const scene=sceneOf(week({...chase,games:[GAMES[0],{...GAMES[1],as:20,hs:20},GAMES[2],soon(GAMES[3])]})),[fin,tie,on,next]=scene.games
  assert.deepEqual([stateWords(fin),stateWords(tie),stateWords(on),stateWords(on,true),stateWords(next)],['Final. DET won 27–20.','Final, tied 20–20. A tied NFL game is a loss for both sides.','Being played, 3rd 9:12.','Last known score: HOU 14, IND 10. Scores are not current, so it is not shown as live.','To come.'])
  assert.deepEqual(['void','held','stopped'].map(state=>stateWords({...on,state,word:state==='stopped'?'Suspended':''})),['Called off. It counts for nobody.','On hold. It counts for nobody yet.','Suspended. It can’t be checked right now, so it is not counted as live.'])
  assert.equal(stateWords({...on,clock:'Being played'}),'Being played.');assert.equal(stateWords({...fin,winner:'home'}),'Final. CHI won 20–27.')
  assert.deepEqual([rowNote(fin),rowNote(tie),rowNote({...fin,state:'void',none:['JC']})],['','Tied: a loss for both sides.','Called off: it counts for nobody. No pick: JC.'])
  assert.equal(finalLabel(tie),'DAL 20, NYG 20. Tied, a loss for both sides. D.C. wrong, the game was tied, JC wrong, the game was tied, DJS wrong, the game was tied, Thaddeus wrong, the game was tied.')
  assert.equal(soonLabel(next),'JAX at TEN, Sun 8:20 PM. Most of the pool has JAX 60%. D.C., JC and DJS need JAX. Thaddeus needs TEN.')
  assert.equal(soonLabel({...next,share:{away:50,home:50},need:{away:[],home:['JC']},none:['DJS'],when:''}),'JAX at TEN. The pool is split evenly. JC needs TEN. No pick: DJS.')
  // The details of an open game with old scores say no "now".
  assert.equal(gameFacts(on,{old:true}).find(f=>f.label==='Your four').text,'D.C. has IND, JC has HOU, DJS has IND, Thaddeus has IND.')
  assert.equal(gameFacts({...next,state:'void'}).find(f=>f.label==='Tiebreak').text,'This was the tiebreak game. It was called off, so there is no tiebreak this week.')
  // The plan.
  assert.deepEqual(gamesPlan(null),{title:'On now',live:false,old:false,says:['The games appear here once the week is on screen.'],now:[],note:'',soon:null,final:null});assert.deepEqual(bestPlan(null),{text:'',link:false})
  const plan=gamesPlan(scene)
  assert.deepEqual([plan.title,plan.live,plan.old,plan.says,plan.now.map(x=>x.index),plan.note,plan.soon.fact,plan.soon.groups.map(w=>w.games.map(x=>x.index)),plan.final.fact,plan.final.groups.map(w=>w.label)],['On now',true,false,[],[2],'Scores check themselves every 10 seconds.','1 game',[[3]],'2 of 4 games',['Thursday early','Sunday early']])
  assert.deepEqual(gamesPlan(sceneOf(week({...chase,games:[{...GAMES[0]}]}))).says,['The game is over.'])
  assert.deepEqual(bestPlan(sceneOf(week({...chase,games:FINAL}))),{text:'',link:false})
  // Paused for Survivor: nothing is promised about the next check.
  assert.equal(gamesPlan(sceneOf(week(chase),{paused:true})).note,'')
})

// Kept from the Swing Games board's suite: entry-marks.js still makes the marks of the Field Report (insights.js).
test('entry marks: the first letters of a name, two unless it has three or fewer, lengthened only to tell two names apart',()=>{
  assert.deepEqual(monograms(['D.C.','JC','DJS','Thaddeus']),['DC','JC','DJS','TH'])
  assert.deepEqual(monograms(['Sam','Samantha']),['SAM','SA']);assert.deepEqual(monograms(['Thaddeus','Thelma']),['THA','THE'],'two names that would share a mark each take one more letter')
  assert.deepEqual(monograms(['','–','A1']),['1','2','A1'],'a name with no letter or digit is numbered by its place')
  assert.deepEqual(monograms(['Thaddeus','Thaddeus']),['THADD1','THADD2'],'the same name twice is told apart by a number, and a mark is never longer than six characters')
  assert.deepEqual(monograms(['Smith Family 1','Smith Family 2','Team One','Team Two']),['SF1','SF2','TO','TT'],'names of several words that would share a mark take their words’ first characters')
  for(const names of [['Bob','Bob','Bob'],['Sunday Football Fans A','Sunday Football Fans B'],['A1','A','A'],['Team One','Team Two','TO']]){
    const marks=monograms(names)
    assert.equal(new Set(marks).size,names.length,`${JSON.stringify(names)} → ${JSON.stringify(marks)}: no two entries share a mark`)
    assert.ok(marks.every(m=>m.length>=1&&m.length<=6),JSON.stringify(marks))
  }
  assert.equal(markMap(['D.C.','Thaddeus']).get('Thaddeus'),'TH');assert.deepEqual(monograms([]),[])
})
