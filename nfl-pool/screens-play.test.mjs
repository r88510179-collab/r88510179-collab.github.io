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
import {windowOf,byWindow,wonSide,mostPicked,markOf,sideNow,stateWords,rowNote,finalLabel,soonLabel,shareWords,gameFacts,gamesPlan,bestPlan,bandNames,NAMES_EVERY} from './screen-games.js'
import {cellOf,gradeOf,differs,gameLabel,gameSub,standingWords,gridPlan,picksFact,compareSub,compareEntry,findEntries,entryLine,quickChoices,diffLine,compareSays,FIND_MAX} from './screen-picks.js'
import {monograms,markMap} from './entry-marks.js'

const read=path=>readFileSync(new URL('./'+path,import.meta.url),'utf8')
const VIEWS=['games', 'picks', 'compare']
const soon=g=>({away:g.away,home:g.home,state:'soon',kickoff:g.kickoff,tiebreak:g.tiebreak})
const PRE=GAMES.map(soon),FINAL=GAMES.map(g=>g.state==='live'?{...g,state:'final',clock:undefined}:g),game=(i,change)=>GAMES.map((g,j)=>j===i?{...g,...change}:g)
const chase={field:0,others:[{name:'field-0147',picks:['DET','NYG','HOU','TEN'],guess:47}]}
// Words the brief rules out, on any screen: old shorthand, the old pills, and an em dash (written here by its number).
const BANNED=/T-\d|\bTB\b|PENDING|ALIVE|tracked entries|swing|revision|\bfeed\b|slate|0 back|\u2014/i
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
const listOf=(p,id)=>p.$(id).children.map(node=>node.tag==='h3'?['window',node.children[0].seen,node.children[1].seen]:['game',node.children[0].getAttribute('aria-label')??node.children[0].children[3].seen,node.children[1].hidden?'':node.children[1].seen])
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
  // Nothing is to come, so that list is out of the page. The finals: a line for each window, the four names in the first as drawn, then the games.
  assert.equal(p.$('gamesSoon').hidden,true)
  assert.deepEqual([p.$('gamesFinal').hidden,p.seen('gamesFinalFact')],[false,'2 of 4 games'])
  assert.deepEqual(listOf(p,'gamesFinalList'),[['window','Thursday early','D.C. JC DJS Thaddeus'],['game','DET 27, CHI 20. DET won. D.C. right, JC right, DJS right, Thaddeus wrong.',''],['window','Sunday early',''],['game','DAL 17, NYG 24. NYG won. D.C. right, JC wrong, DJS right, Thaddeus right.','']])
  assert.deepEqual(marksOf(p,'gamesFinalList'),[['right','right','right','wrong'],['right','wrong','right','right']])
  const rows=p.$('gamesFinalList').children.filter(n=>n.tag!=='h3').map(n=>n.children[0])
  assert.deepEqual(rows.map(r=>[r.tag,r.type,r.getAttribute('data-won'),r.getAttribute('aria-expanded'),r.querySelector('.gm-line').children.map(c=>c.seen)]),[['button','button','away','false',['DET','27','CHI','20']],['button','button','home','false',['DAL','17','NYG','24']]],'the winner is marked on the row, so it is set in full ink and the loser quiet')
  // In a full week the names come again only when a screenful of games has passed since they were last in sight.
  const windows=sizes=>bandNames(sizes.map(n=>({games:Array(n)})));assert.equal(NAMES_EVERY,8)
  assert.deepEqual([windows([1,8,4,1,1]),windows([1,1,1]),windows([9,3,2]),windows([3,3,3,3,3]),windows([])],[[true,false,true,false,false],[true,false,false],[true,true,false],[true,false,false,true,false],[]])
  for(const names of p.$('gamesFinalList').querySelectorAll('.gm-band-names'))assert.equal(names.getAttribute('aria-hidden'),'true','the names over the marks are for the eye: each row says its marks by name')
  assert.equal(p.row('games-rulings'),'Rulings None this week');assert.equal(panel.querySelector('[data-row="games-rulings"]').getAttribute('href'),'./?view=rules')
  assert.match(panel.seen,/Only final NFL results are official\. A tied NFL game is a loss for both sides\. Scores from ESPN\.$/)
  assert.doesNotMatch(panel.seen,BANNED)
  // The old page is gone from it: the grid, the Swing Games board and its list, and their words.
  for(const gone of ['gamegrid','swingBoard','swingList','swingJump','swingMeta','games-title','swing-title'])assert.equal(p.$(gone),null,gone)
  assert.doesNotMatch(panel.seen,/Game Center|Swing Games|Rooting guide|10 sec refresh/)
  // The engine's own Refresh and its own warnings are still on this screen, by the ids it writes to.
  assert.equal(p.$('refresh').closest('[data-view-panel]'),panel);assert.equal(p.$('error'),null,'the engine’s old warning box is not on the page')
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
  // Old scores between two windows: the page cannot know that nothing is on, so it does not say so. It says what it last knew.
  p.tell(week({...chase,games:[GAMES[0],GAMES[1],soon(GAMES[2]),soon(GAMES[3])],stamp:iso(NOW-5*60000),fed:false}))
  assert.deepEqual([p.seen('gamesSays'),p.$('gamesLive').hidden,p.$('gamesNote').hidden],['Scores are not current, so this is the last known. A game may have started since. Next on the sheet: Sun 8:20 PM.',true,true]);assert.doesNotMatch(panel.seen,/No game is being played/)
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
  assert.deepEqual(listOf(p,'gamesFinalList'),[['window','Thursday early','D.C. JC DJS Thaddeus'],['game','DET 27, CHI 27. Tied, a loss for both sides. D.C. wrong, the game was tied, JC wrong, the game was tied, DJS wrong, the game was tied, Thaddeus wrong, the game was tied.','Tied: a loss for both sides.'],
    ['window','Sunday early',''],['game','DAL 17, NYG 24. Called off, it counts for nobody. D.C. not counted, JC not counted, DJS not counted, Thaddeus not counted.','Called off: it counts for nobody.']])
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
  assert.deepEqual([hou.children[1].tag,hou.children[1].seen,hou.children[1].getAttribute('aria-label')],['button','Details','Details of HOU at IND'])
  assert.match(read('screens.css'),/\n\.gm-toggle:not\(:focus-visible\)\{position:absolute;width:1px;min-height:0;height:1px;margin:-1px;overflow:hidden;clip:rect\(0 0 0 0\);white-space:nowrap\}\n/,'as approved the switch is not drawn: the game answers a tap, and a keyboard sees the switch when it reaches it')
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

// ---- Picks.
const tableOf=(p,id='picksGrid')=>p.$(id).querySelector('table')
const headOf=(p,id)=>tableOf(p,id).querySelector('thead').children[0].children.map(th=>th.seen)
// The body as a visitor reads it: a group's line, or a game with its label, the words under it, each pick and the last column.
const bodyOf=(p,id)=>tableOf(p,id).querySelector('tbody').children.filter(tr=>!tr.classList.contains('pk-more')).map(tr=>tr.classList.contains('pk-band')?[tr.children[0].seen+(tr.classList.contains('is-live')?' (live)':'')]
  :[tr.children[0].children[0].getAttribute('aria-label'),tr.children[0].querySelector('small').seen,...tr.children.slice(1).map(td=>td.classList.contains('pk-pool')?td.seen:td.children[0].seen+':'+td.children[0].getAttribute('data-kind')+(td.children[2].seen?' ('+td.children[2].seen.replace(/^, /,'')+')':''))])
const footOf=(p,id)=>tableOf(p,id).querySelector('tfoot').children.map(tr=>tr.children.map(c=>c.seen))
const segOf=(p,id='picksGrid')=>p.$(id).querySelector('.pk-seg').children.map(b=>[b.seen,b.getAttribute('aria-pressed')])

test('Picks with games on, as approved: one real table, the games on now first and then the finals, a switch between all games and the ones where the four differ, right so far and the tiebreak guesses, the pool’s most picked side at the right',async()=>{
  const p=await shown('picks',week(chase)),panel=p.panel('picks'),table=tableOf(p)
  assert.deepEqual([p.seen('picksFact'),p.$('picksWait').hidden,p.$('picksGrid').hidden],['your four, all 4 games',true,false])
  assert.deepEqual(segOf(p),[['All 4','true'],['Where they differ 4','false']]);assert.deepEqual([p.$('picksGrid').children[0].getAttribute('role'),p.$('picksGrid').children[0].getAttribute('aria-label')],['group','Which games are shown'])
  assert.equal(p.$('picksGrid').querySelector('.pk-key').seen,'right wrong ahead now behind now')
  // A table of facts: a caption, a column header for each of the four, a row header for each game.
  assert.deepEqual([table.tag,table.querySelector('caption').seen,table.querySelector('caption').className],['table','The picks of your four, game by game, with the side most of the pool took','pc-sr'])
  assert.deepEqual(headOf(p),['Game as it stands','D.C. 2–2','JC 2–2','DJS 2–2','Thaddeus 2–2','The pool most picked']);assert(table.querySelector('thead').children[0].children.every(th=>th.tag==='th'&&th.scope==='col'))
  assert.equal(table.querySelector('thead').children[0].children[5].className,'pk-col pk-last is-pool')
  const thad=table.querySelector('thead').children[0].children[4];assert.deepEqual([thad.children[0].className,thad.children[0].textContent,thad.children[0].getAttribute('aria-hidden'),thad.children[1].className,thad.children[1].textContent],['sc-plate','Thaddeus',null,'pc-sr',''],'the name stands whole, and is said once')
  assert.deepEqual(bodyOf(p),[['On now · 3rd 9:12 (live)'],
    ['HOU 14, IND 10, being played, 3rd 9:12','','IND:behind (behind now)','HOU:ahead (ahead now)','IND:behind (behind now)','IND:behind (behind now)','IND 60%'],
    ['JAX 20, TEN 24, tiebreak game, being played, 3rd 9:12','tiebreak game','JAX:behind (behind now)','JAX:behind (behind now)','JAX:behind (behind now)','TEN:ahead (ahead now)','JAX 60%'],
    ['Final'],
    ['DET 27, CHI 20, final','','DET:right (right)','DET:right (right)','DET:right (right)','CHI:wrong (wrong)','DET 80%'],
    ['DAL 17, NYG 24, final','','NYG:right (right)','DAL:wrong (wrong)','NYG:right (right)','NYG:right (right)','NYG 80%']])
  assert.deepEqual(footOf(p),[['Right so far','2','1','2','1','of 2'],['Tiebreak guess','66','51','45','41','44 so far']])
  const rows=table.querySelectorAll('.pk-row'),bands=table.querySelectorAll('.pk-band')
  assert(rows.every(tr=>tr.children[0].tag==='th'&&tr.children[0].scope==='row'&&tr.children[0].children[0].tag==='button'&&tr.children.length===6));assert(bands.every(tr=>tr.children.length===1&&tr.children[0].tag==='td'&&tr.children[0].getAttribute('colspan')==='6'),'a group’s line is one cell across the table, not a header of any column')
  assert.deepEqual(rows.map(tr=>tr.children[0].children[0].getAttribute('data-lead')),['away','home','away','home'],'the side in front, or the winner, is the one in full ink')
  // A right or a wrong pick carries its drawn mark; the words beside it are for a screen reader, so nothing is told by colour alone.
  assert.deepEqual(rows[2].children.slice(1,5).map(td=>[td.children[1].className,td.children[1].getAttribute('data-mark'),td.children[1].hidden,td.children[1].getAttribute('aria-hidden'),td.children[2].className]),[['gm-mark','right',false,'true','pc-sr'],['gm-mark','right',false,'true','pc-sr'],['gm-mark','right',false,'true','pc-sr'],['gm-mark','wrong',false,'true','pc-sr']])
  assert(rows[0].children.slice(1,5).every(td=>td.children[1].hidden),'a pick in a game being played has no tick or cross')
  // The way to Compare, and the plain note.
  assert.equal(p.row('picks-compare'),'Compare with another entry Set any of the 5 beside your four');assert.equal(panel.querySelector('[data-row="picks-compare"]').getAttribute('href'),'./?view=compare')
  assert.match(panel.seen,/Tap a game for its details\.$/);assert.doesNotMatch(panel.seen,BANNED)
  // Only your four by name: no entry of the pool is on this screen, by number or otherwise.
  assert.doesNotMatch(panel.seen,/field-|0147/)
  // The old Pick Board is gone from the page: its cards, filters, dialogs and the wide table the engine drew.
  for(const gone of ['picksBoard','picksFilters','picksEntrants','picksSlates','pickHead','pickBody','picks-title'])assert.equal(p.$(gone),null,gone)
  assert.equal(p.doc.querySelectorAll('dialog').filter(d=>/pm-/.test(d.className)).length,0);assert.doesNotMatch(read('index.html'),/picks-mobile|pm-dialog|pm-sheet|Pick Board|Slates to show|Entries to compare/)
})

test('the switch shows the games where the four differ, for this visit only; a tap on a game opens its details across the table; a refresh keeps the rows, the open game and the focus',async()=>{
  const same={...FOUR,JC:['DET','NYG','HOU','JAX',51],Thaddeus:['DET','NYG','IND','TEN',41]},p=await shown('picks',week({...chase,four:same})),table=tableOf(p)
  assert.deepEqual(segOf(p),[['All 4','true'],['Where they differ 2','false']])
  const [all,differ]=p.$('picksGrid').querySelector('.pk-seg').children
  differ.focus();differ.click()
  assert.deepEqual(segOf(p),[['All 4','false'],['Where they differ 2','true']]);assert.equal(p.doc.activeElement,differ)
  assert.deepEqual(bodyOf(p).map(r=>r[0]),['On now · 3rd 9:12 (live)','HOU 14, IND 10, being played, 3rd 9:12','JAX 20, TEN 24, tiebreak game, being played, 3rd 9:12'],'the finals, where all four agree, step aside with their line')
  assert.deepEqual(footOf(p),[['Right so far','2','2','2','2','of 2'],['Tiebreak guess','66','51','45','41','44 so far']],'the sums are of the whole week, whatever is shown')
  // The same choice holds on Compare (one switch for the visit), and nothing is written anywhere.
  p.go('compare');assert.deepEqual(segOf(p,'compareGrid').map(b=>b[1]),['false','true']);p.go('picks')
  all.click();assert.equal(bodyOf(p).length,6)
  // Details: the row's header is the switch; the box opens in a row of its own across the table.
  const button=i=>table.querySelectorAll('.pk-game button')[i],more=i=>table.querySelectorAll('.pk-more')[i]
  assert.deepEqual([button(1).getAttribute('aria-expanded'),more(1).hidden,p.$(button(1).getAttribute('aria-controls'))===more(1).querySelector('.gm-detail'),more(1).children[0].getAttribute('colspan')],['false',true,true,'6'])
  button(1).focus();button(1).click()
  assert.deepEqual([button(1).getAttribute('aria-expanded'),more(1).hidden,more(0).hidden],['true',false,true])
  assert.deepEqual(more(1).querySelectorAll('dt').map((dt,i)=>dt.seen+': '+more(1).querySelectorAll('dd')[i].seen),['Kickoff: Sun 8:20 PM','Now: Being played, 3rd 9:12.','The pool: 3 of 5 entries have JAX (60%), 2 have TEN (40%).','Your four: D.C. has JAX (behind now), JC has JAX (behind now), DJS has JAX (behind now), Thaddeus has TEN (ahead now).','Tiebreak: This is the tiebreak game: level on wins, the closest guess at its total goes ahead.'])
  const kept=[...table.querySelector('tbody').children],held=button(1);let before=p.doc.work
  p.tell(week({...chase,four:same,games:game(3,{as:27})}))
  assert.deepEqual([...table.querySelector('tbody').children],kept,'every row is the row it was');assert.equal(p.doc.activeElement,held);assert.equal(more(1).hidden,false)
  assert.equal(more(1).querySelectorAll('dd')[3].seen,'D.C. has JAX (ahead now), JC has JAX (ahead now), DJS has JAX (ahead now), Thaddeus has TEN (behind now).')
  assert.deepEqual(bodyOf(p)[2].slice(2,6),['JAX:ahead (ahead now)','JAX:ahead (ahead now)','JAX:ahead (ahead now)','TEN:behind (behind now)'])
  button(0).click();assert.deepEqual([more(0).hidden,more(1).hidden],[false,true],'one game open at a time');button(0).click();assert.equal(more(0).hidden,true)
  // The same week again costs nothing; a clock tick costs the line over the games and the two labels.
  const first=sceneOf(week({...chase,four:same,games:game(3,{as:27})}));before=p.doc.work
  p.tell(week({...chase,four:same,games:game(3,{as:27})}),{previous:first});assert.equal(p.doc.work,before)
  p.tell(week({...chase,four:same,games:GAMES.map((g,i)=>i===3?{...g,as:27,clock:'8:40 - 3rd'}:i===2?{...g,clock:'8:40 - 3rd'}:g)}));assert(p.doc.work-before<=3,`a clock tick wrote ${p.doc.work-before} times`)
  // A new week (or sheet) closes what was open. Nothing of this is stored: these modules never touch storage.
  button(1).click();p.tell(week({...chase,four:same,revision:2}));assert.equal(table.querySelectorAll('.pk-more').filter(tr=>!tr.hidden).length,0)
  for(const file of ['screen-picks.js','screen-games.js'])assert.doesNotMatch(read(file),/localStorage|sessionStorage|indexedDB|document\.cookie|poolcenter\.picks/,file)
  // Agreeing everywhere: the switch says so in a sentence instead of an empty table.
  const agree=Object.fromEntries(Object.keys(FOUR).map(name=>[name,FOUR['D.C.']])),q=await shown('picks',week({...chase,four:agree}))
  assert.deepEqual(segOf(q)[1],['Where they differ 0','false']);q.$('picksGrid').querySelector('.pk-seg').children[1].click()
  assert.deepEqual([tableOf(q).hidden,q.$('picksGrid').children[3].seen],[true,'Your four have the same pick in every game.'])
})

test('Picks through a week and when something cannot be verified: loading, before kickoff, all final, old scores, a hold, halted games, a tie, a game called off, no pool published, an entry without picks',async()=>{
  const p=await shown('picks',null),panel=p.panel('picks')
  assert.deepEqual([p.seen('picksWait'),p.$('picksGrid').hidden,p.seen('picksFact'),p.row('picks-compare')],['The picks of your four appear here once the week is on screen.',true,'','Compare with another entry'])
  // Before kickoff: the games to come in their windows, plain picks, nothing right or wrong, no "right so far".
  p.tell(week({...chase,games:PRE}))
  assert.deepEqual(headOf(p),['Game','D.C. 0–0','JC 0–0','DJS 0–0','Thaddeus 0–0','The pool most picked'])
  assert.deepEqual(bodyOf(p),[['Thursday early · Thu 1:00 PM'],['DET, CHI, Thu 1:00 PM','','DET:open','DET:open','DET:open','CHI:open','DET 80%'],['Sunday early · Sun 1:00 PM'],['DAL, NYG, Sun 1:00 PM','','NYG:open','DAL:open','NYG:open','NYG:open','NYG 80%'],
    ['Sunday night · Sun 8:20 PM'],['HOU, IND, Sun 8:20 PM','','IND:open','HOU:open','IND:open','IND:open','IND 60%'],['JAX, TEN, tiebreak game, Sun 8:20 PM','tiebreak game','JAX:open','JAX:open','JAX:open','TEN:open','JAX 60%']])
  assert.deepEqual(footOf(p),[['Tiebreak guess','66','51','45','41','']]);assert.equal(tableOf(p).querySelectorAll('.is-live').length,0)
  // Every game over.
  p.tell(week({...chase,games:FINAL}))
  assert.deepEqual([headOf(p)[0],bodyOf(p).map(r=>r[0]),footOf(p)],['Game final',['Final','DET 27, CHI 20, final','DAL 17, NYG 24, final','HOU 14, IND 10, final','JAX 20, TEN 24, tiebreak game, final'],[['Right','2','2','2','2','of 4'],['Tiebreak guess','66','51','45','41','44 final']]])
  // Old scores: no game is under the accent, no pick is "ahead" or "behind", and the line says the scores are the last known.
  p.tell(week({...chase,stamp:iso(NOW-5*60000),fed:false}))
  assert.deepEqual([headOf(p)[0],bodyOf(p).slice(0,3)],['Game last known',[['Last known scores'],['HOU 14, IND 10, last known score','','IND:open','HOU:open','IND:open','IND:open','IND 60%'],['JAX 20, TEN 24, tiebreak game, last known score','tiebreak game','JAX:open','JAX:open','JAX:open','TEN:open','JAX 60%']]])
  assert.equal(tableOf(p).querySelectorAll('.is-live').length,0);assert.doesNotMatch(panel.seen,/\blive\b|being played|ahead now, |behind now, /i)
  // A game on hold, a halted game and one the page cannot check: under Waiting, each with its word, never live, never graded.
  p.tell(week({...chase,games:[GAMES[0],{...GAMES[1],state:'hold'},{...GAMES[2],state:'halted'},{...GAMES[3],state:'unverified'}]}))
  assert.deepEqual(bodyOf(p).slice(0,4),[['Waiting'],['DAL 17, NYG 24, on hold','on hold','NYG:wait (on hold)','DAL:wait (on hold)','NYG:wait (on hold)','NYG:wait (on hold)','NYG 80%'],
    ['HOU 14, IND 10, suspended','suspended','IND:wait (not counted yet)','HOU:wait (not counted yet)','IND:wait (not counted yet)','IND:wait (not counted yet)','IND 60%'],
    ['JAX 20, TEN 24, not checked, tiebreak game','not checked · tiebreak game','JAX:wait (not counted yet)','JAX:wait (not counted yet)','JAX:wait (not counted yet)','TEN:wait (not counted yet)','JAX 60%']])
  assert.deepEqual(footOf(p)[0],['Right so far','1','1','1','0','of 1'],'only the one final counts');assert.equal(tableOf(p).querySelectorAll('.is-live').length,0)
  // A tied NFL game (a loss for both sides) and a game called off (it counts for nobody).
  p.tell(week({...chase,games:[{...GAMES[0],hs:27},{...GAMES[1],state:'void'},GAMES[2],GAMES[3]]}))
  assert.deepEqual(bodyOf(p).slice(3),[['Final'],['DET 27, CHI 27, tied, final','tied','DET:wrong (wrong, the game was tied)','DET:wrong (wrong, the game was tied)','DET:wrong (wrong, the game was tied)','CHI:wrong (wrong, the game was tied)','DET 80%'],
    ['DAL 17, NYG 24, called off','called off','NYG:off (not counted)','DAL:off (not counted)','NYG:off (not counted)','NYG:off (not counted)','NYG 80%']])
  assert.deepEqual(footOf(p)[0],['Right so far','0','0','0','0','of 1'])
  // The pool's picks are not published: no last column at all, and the row to Compare says why it has nothing to offer.
  p.tell(week({published:false}))
  assert.deepEqual([headOf(p),bodyOf(p)[1],footOf(p),p.row('picks-compare')],[['Game final games only','D.C. 2–0','JC 1–1','DJS 2–0','Thaddeus 1–1'],['HOU 14, IND 10, being played, 3rd 9:12','','IND:behind (behind now)','HOU:ahead (ahead now)','IND:behind (behind now)','IND:behind (behind now)'],[['Right so far','2','1','2','1'],['Tiebreak guess','66','51','45','41']],'Compare with another entry The whole pool’s picks are not published for this week'])
  assert(tableOf(p).querySelectorAll('.pk-band td').every(td=>td.getAttribute('colspan')==='5'));assert.equal(tableOf(p).querySelector('caption').seen,'The picks of your four, game by game')
  // One pick left out, and an entry that sent in nothing: a dash, said as no pick; in a final it is a wrong, with its cross.
  p.tell(week({...chase,four:{...FOUR,JC:['DET',null,null,'JAX',51],DJS:[null,null,null,null,null]}}))
  assert.deepEqual(headOf(p).slice(1,4),['D.C. 2–2','JC 1–3','DJS no picks'])
  assert.deepEqual(bodyOf(p).filter(r=>r.length>1).map(r=>r.slice(3,5)),[['–:none (no pick)','–:none (no pick)'],['JAX:behind (behind now)','–:none (no pick)'],['DET:right (right)','–:wrong (no pick, wrong)'],['–:wrong (no pick, wrong)','–:wrong (no pick, wrong)']])
  assert.deepEqual(footOf(p),[['Right so far','2','1','0','1','of 2'],['Tiebreak guess','66','51','–','41','44 so far']])
  assert.doesNotMatch(panel.seen,BANNED)
  // Sixteen games before kickoff: sixteen rows, in schedule order, and every one keeps its six cells.
  const many=Array.from({length:16},(_,i)=>({away:'A'+i,home:'H'+i,state:'soon',kickoff:i<8?'2026-12-06T18:00:00Z':i<12?'2026-12-06T21:25:00Z':'2026-12-07T01:20:00Z',tiebreak:i===15}))
  p.tell(week({games:many,field:6,four:{A:[...many.map(g=>g.away),40],B:[...many.map(g=>i=>0).map((_,i)=>i%2?many[i].home:many[i].away),44]}}))
  assert.deepEqual([segOf(p),tableOf(p).querySelectorAll('.pk-row').length,tableOf(p).querySelectorAll('.pk-band').map(tr=>tr.seen)],[[['All 16','true'],['Where they differ 8','false']],16,['Sunday early · Sun 1:00 PM','Sunday late · Sun 4:25 PM','Sunday night · Sun 8:20 PM']])
})

test('the Picks table fits a 320px phone without scrolling sideways: fixed columns that leave the game its room, measured from the typefaces',()=>{
  const css=read('screens.css'),px=(selector,from='')=>{const at=css.indexOf(selector+'{',css.indexOf(from));assert(at>=0,selector);return Number(/width:(\d+)px/.exec(css.slice(at,css.indexOf('}',at)))[1])}
  assert.match(css,/\n\.pk\{width:100%;border-collapse:collapse;table-layout:fixed\}\n/);assert.match(css,/\n\.pk :is\(th,td\)\{padding:0;[^}]*white-space:normal;[^}]*overflow-wrap:anywhere\}/)
  // 320px wide, 16px each side: 288px. Four picks and the last column are fixed; the game has the rest, with its two sides
  // one over the other: a team code (22.1px for the widest, WSH, at 18px) in its 27px place and a two-digit score (12.6px).
  const narrow={pick:px('\n.pk-col'),last:px('\n.pk .pk-last')},game=288-4*narrow.pick-narrow.last
  assert.deepEqual([narrow,game],[{pick:40,last:66},62]);assert(game>=27+12.6,'the stacked game fits its column')
  assert(narrow.pick>=36+2,'a boxed pick (36px) and a struck-out team with its cross (22.1 + 2 + 12) fit theirs');assert(narrow.last-1>=62.4,'"most picked" (62.4px at 11px) and "THE POOL" (60.2px) fit the last column, beside its hairline')
  // The two sides are boxes of 55px that wrap by themselves: side by side wherever the game's column holds both with the
  // hairline it shares (111px), one over the other where it does not. So 384px and 412px look like the approved picture,
  // 360px and 320px are stacked, and no width in between breaks a side in two.
  const side=px('\n.pk-side');assert.equal(side,55);assert.match(css,/\n\.pk-game button\{display:flex;flex-wrap:wrap;align-content:center;align-items:baseline;gap:3px 0;/);assert.match(css,/\n\.pk-game small\{flex-basis:100%;/)
  const column=(width,pick,last)=>width-32-4*pick-last-1;// From 370px the four picks share all that is over the 112px of the approved picture, 40px to 50px each, so a phone that
  // says it is 411px wide (a Galaxy S Ultra as it comes) looks like one of 412px.
  assert.match(css,/\n@media\(min-width:350px\) and \(max-width:369px\)\{\n  \.pk-col\{width:44px\}\n/);assert.match(css,/\n@media\(min-width:370px\)\{\n  \.pk-col\{width:clamp\(40px,calc\(\(100vw - 210px\)\/4\),50px\)\}\n/);assert.match(css,/\n@media\(min-width:412px\)\{\.pk \.pk-last\{width:68px\}\}\n/)
  const pick=w=>w<350?narrow.pick:w<370?44:Math.min(50,Math.max(40,(w-210)/4)),last=w=>w<412?66:68
  assert.deepEqual([320,360,370,384,400,411,412,430].map(w=>[pick(w),column(w,pick(w),last(w))>=2*side]),[[40,false],[44,false],[40,true],[43.5,true],[47.5,true],[50,true],[50,true],[50,true]]);assert.equal(412-32-4*50-68,112)
  for(let w=320;w<=430;w++)assert(column(w,pick(w),last(w))>=(w<370?55:2*side),w+'px: the game has its room')
  // The switch: two halves of the page; its longer word (108.6px at 16px for "WHERE THEY DIFFER 16") fits half of 288px with 6px each side.
  assert.match(css,/\n\.pk-seg button\{padding:0 6px\}\n/);assert(144-12>=108.6)
  // Compare's chooser asks for a number with a 16px field (a phone does not zoom in on it) as tall as any control.
  assert.match(css,/\n\.cp-input\{[^}]*min-height:44px;[^}]*font:500 16px\/1\.2 var\(--pc-text\)\}/)
})

test('the pure parts of Picks: a pick’s cell in every state, the engine’s own rule for an entry it did not grade one by one, where picks differ, a game’s label, and the plan of the table',()=>{
  const scene=sceneOf(week({...chase,games:[GAMES[0],{...GAMES[1],as:20,hs:20},GAMES[2],soon(GAMES[3])]})),[fin,tie,on,next]=scene.games
  assert.deepEqual([cellOf('DET','correct',fin),cellOf('CHI','incorrect',fin),cellOf(null,'incorrect',fin),cellOf('DAL','tie',tie),cellOf('HOU','pending',on),cellOf('IND','pending',on),cellOf('IND','pending',on,true),cellOf('JAX','pending',next),cellOf(null,'pending',next),cellOf('DET','void',fin),cellOf('DET','hold',fin),cellOf('HOU','pending',{...on,state:'stopped'}),cellOf(null,'pending',{...on,state:'stopped'}),cellOf('HOU','pending',{...on,homeScore:14})].map(c=>c.kind+':'+c.says),
    ['right:right','wrong:wrong','wrong:no pick, wrong','wrong:wrong, the game was tied','ahead:ahead now','behind:behind now','open:','open:','none:no pick','off:not counted','wait:on hold','wait:not counted yet','none:no pick','level:level now'])
  // The rule for an entry of the pool is the engine's own: for your four, whose picks the engine graded, it gives the same
  // grade in every state a game can be in. (An entry's record and place are never worked out from it.)
  for(const games of [GAMES,PRE,FINAL,[{...GAMES[0],hs:27},{...GAMES[1],state:'void'},{...GAMES[2],state:'hold'},GAMES[3]],[GAMES[0],GAMES[1],{...GAMES[2],state:'halted'},{...GAMES[3],state:'unverified'}]])
    for(const g of sceneOf(week({...chase,games,four:{...FOUR,DJS:[null,'NYG',null,'JAX',45]}})).games)for(const pick of g.picks)assert.equal(gradeOf(pick.team,g),pick.result,`${g.away}–${g.home} ${g.state}: ${pick.name}`)
  assert.deepEqual([differs(['A','A','A']),differs(['A','B']),differs(['A',null,'A']),differs([null,null]),differs(['A']),differs(['A',null,'B'])],[false,true,false,false,false,true],'a pick that was not made differs from nobody')
  assert.deepEqual([gameLabel(fin),gameLabel(tie),gameLabel(on),gameLabel(on,true),gameLabel(next),gameLabel({...next,when:''}),gameLabel({...on,state:'void'}),gameLabel({...on,state:'held'}),gameLabel({...on,state:'stopped',word:'Postponed',awayScore:null})],
    ['DET 27, CHI 20, final','DAL 20, NYG 20, tied, final','HOU 14, IND 10, being played, 3rd 9:12','HOU 14, IND 10, last known score','JAX, TEN, tiebreak game, Sun 8:20 PM','JAX, TEN, tiebreak game, to come','HOU 14, IND 10, called off','HOU 14, IND 10, on hold','HOU, IND, postponed'])
  assert.deepEqual([gameSub(next),gameSub(next,true),gameSub(tie),gameSub({...on,state:'stopped',word:''})],['tiebreak game','Sun 8:20 PM · tiebreak game','tied','not checked'])
  assert.deepEqual([standingWords(null),standingWords(scene),standingWords(sceneOf(week({...chase,games:PRE}))),standingWords(sceneOf(week({...chase,games:FINAL}))),standingWords(sceneOf(week({published:false}))),standingWords(sceneOf(week({...chase,games:FINAL,settled:false})))],['','as it stands','','final','final games only','last known'])
  assert.equal(gridPlan(null),null);assert.deepEqual([picksFact(null),picksFact(scene),picksFact(sceneOf(week({...chase,games:[GAMES[0]]}))),compareSub(null)],['','your four, all 4 games','your four, all 1 game',''])
  const plan=gridPlan(scene)
  assert.deepEqual([plan.groups.map(g=>[g.key,g.label,g.live,g.rows.map(r=>r.g.index)]),plan.counts,plan.last,plan.empty,plan.cols.map(c=>c.short)],[[['live','On now · 3rd 9:12',true,[2]],['soon20261206night','Sunday night · Sun 8:20 PM',false,[3]],['final','Final',false,[0,1]]],{all:4,differ:4},{kind:'pool'},'',['D.C.','JC','DJS','Thaddeus']])
  assert.deepEqual(plan.groups[2].rows.map(r=>r.lead),['away','none'],'a tied final has no side in full ink')
  // Two games on with different clocks: the line names neither.
  assert.equal(gridPlan(sceneOf(week({...chase,games:game(3,{clock:'2:00 - 4th'})}))).groups[0].label,'On now')
})

test('a week of eighteen games, more than the projection takes: the three screens still list every game and say plainly what they cannot',async()=>{
  const many=Array.from({length:18},(_,i)=>({away:'A'+i,home:'H'+i,state:i<10?'final':i<12?'live':'soon',as:i<12?20+i:undefined,hs:i<12?17:undefined,clock:i>=10&&i<12?'9:12 - 3rd':undefined,kickoff:i<10?'2026-12-06T18:00:00Z':i<12?'2026-12-06T21:25:00Z':'2026-12-07T01:20:00Z',tiebreak:i===17}))
  const w=week({games:many,field:6,four:{A:[...many.map(g=>g.away),40],B:[...many.map((g,i)=>i%2?g.home:g.away),44]}});assert.equal(sceneOf(w).model,null)
  const g=await shown('games',w);assert.deepEqual([g.$('gamesNow').children.length,g.$('gamesSoonList').querySelectorAll('.gm-row').length,g.$('gamesFinalList').querySelectorAll('.gm-row').length,g.seen('gamesFinalFact'),g.$('gamesBest').hidden],[2,6,10,'10 of 18 games',true])
  const p=await shown('picks',w);assert.deepEqual([segOf(p),tableOf(p).querySelectorAll('.pk-row').length,headOf(p).slice(0,3),footOf(p)],[[['All 18','true'],['Where they differ 9','false']],18,['Game final games only','A 10–0','B 5–5'],[['Right so far','10','5','of 10'],['Tiebreak guess','40','44','']]])
  const c=await shown('compare',w);assert.deepEqual([c.seen('compareWait'),c.$('comparePick').hidden,c.$('compareGrid').hidden],['The places in the pool cannot be worked out for this week.',true,true])
})

// ---- Compare.
const POOL={field:0,others:[{name:'field-0147',picks:['DET','NYG','HOU','TEN'],guess:47},{name:'field-0012',picks:['DET','NYG','IND','JAX'],guess:40},{name:'field-0203',picks:['CHI','DAL','HOU','TEN'],guess:52},{name:'field-1147',picks:['DET','DAL','IND','TEN'],guess:39}]}
const says=p=>p.$('compareSays').children.map(n=>n.seen)

test('Compare, as approved: first place set beside your four in a fifth column, by its number, with what the open games mean between them and how many picks differ',async()=>{
  const p=await shown('compare',week(chase)),panel=p.panel('compare'),table=tableOf(p,'compareGrid')
  assert.deepEqual([panel.children[0].className,panel.children[0].getAttribute('href'),panel.children[0].seen,p.seen('compareTitle'),p.seen('compareFact'),p.$('compareWait').hidden],['sc-back','./?view=picks','Picks','Compare','your four and one more',true])
  // The box: first place in gold, its number, its record; it opens the chooser, which starts closed.
  assert.deepEqual([p.$('compareNow').tag,p.$('compareNowTag').hidden,p.seen('compareNowTag'),p.$('compareNowTag').className,p.seen('compareNowName'),p.seen('compareNowFact'),p.seen('compareNowDo'),p.$('compareNow').getAttribute('aria-expanded'),p.$('compareNow').getAttribute('aria-controls'),p.$('compareChooser').hidden],['button',false,'1st','sc-tag is-gold','field-0147','4–0','Change','false','compareChooser',true])
  assert.deepEqual(says(p),['First place has HOU and TEN in the games on now.','D.C. and DJS have the other side of both, so each of those games is a win gained or lost against first place.'])
  assert.equal(p.seen('compareDiff'),'Different picks from field-0147 this week: D.C. 2, JC 2, DJS 2, Thaddeus 2.')
  assert.equal(table.querySelector('caption').seen,'The picks of your four and of field-0147, game by game')
  assert.deepEqual(headOf(p,'compareGrid'),['Game as it stands','D.C. 2–2','JC 2–2','DJS 2–2','Thaddeus 2–2','1st field-0147 4–0'])
  const last=table.querySelector('thead').children[0].children[5]
  assert.deepEqual([last.className,last.children[0].className,last.children[1].className,last.children[1].seen,last.children[2].hidden],['pk-col pk-last is-gold','sc-tag is-gold','pc-sr','field-0147',true],'first in the pool: the gold tag stands for it, as approved, and its whole label is read out')
  assert.deepEqual(bodyOf(p,'compareGrid'),[['On now · 3rd 9:12 (live)'],
    ['HOU 14, IND 10, being played, 3rd 9:12','','IND:behind (behind now)','HOU:ahead (ahead now)','IND:behind (behind now)','IND:behind (behind now)','HOU:ahead (ahead now)'],
    ['JAX 20, TEN 24, tiebreak game, being played, 3rd 9:12','tiebreak game','JAX:behind (behind now)','JAX:behind (behind now)','JAX:behind (behind now)','TEN:ahead (ahead now)','TEN:ahead (ahead now)'],
    ['Final'],['DET 27, CHI 20, final','','DET:right (right)','DET:right (right)','DET:right (right)','CHI:wrong (wrong)','DET:right (right)'],['DAL 17, NYG 24, final','','NYG:right (right)','DAL:wrong (wrong)','NYG:right (right)','NYG:right (right)','NYG:right (right)']])
  assert.deepEqual(footOf(p,'compareGrid'),[['Right so far','2','1','2','1','2'],['Tiebreak guess','66','51','45','41','47']])
  assert(table.querySelector('tfoot').children.every(tr=>tr.children[5].classList.contains('is-gold')),'first place’s own figures are gold too')
  assert.match(panel.seen,/Entries other than your four are shown by number only\.$/);assert.doesNotMatch(panel.seen,BANNED)
  // Picks leads here, and so does More.
  assert.deepEqual(p.doc.querySelectorAll('a[data-view-target="compare"]').map(a=>a.closest('[data-view-panel]').dataset.viewPanel).sort(),['more','picks'])
})

test('choosing an entry: a number finds it ("147" finds field-0147), first place and the entries followed on Standings are quick choices; the choice lasts for this week and this visit and is never stored',async()=>{
  const p=await shown('compare',week(POOL)),find=p.$('compareFind'),results=()=>p.$('compareResults').children.map(b=>b.seen),quick=()=>p.$('compareQuick').children.map(b=>b.seen)
  const type=text=>{find.value=text;find.dispatchEvent({type:'input'})}
  assert.equal(p.seen('compareNowName'),'field-0147','first place, which is somebody else’s, to begin with')
  p.$('compareNow').click()
  assert.deepEqual([p.$('compareChooser').hidden,p.$('compareNow').getAttribute('aria-expanded'),p.seen('compareNowDo'),p.doc.activeElement,find.tag,find.type,find.getAttribute('inputmode'),p.doc.querySelector('label[for="compareFind"]').seen],[false,'true','Close',find,'input','search','numeric','Find an entry by its number'])
  assert.deepEqual([results(),quick(),p.$('compareQuickHead').hidden],[[],['First place field-0147 · 1st · 4–0'],false])
  type('147');assert.deepEqual([results(),p.seen('compareFound')],[['field-0147 · 1st · 4–0','field-1147 · 5th · 2–2'],'2 entries match.'],'the exact number first')
  type('  0203 ');assert.deepEqual([results(),p.seen('compareFound')],[['field-0203 · 7th · 2–2'],'1 entry matches.'])
  type('999');assert.deepEqual([results(),p.seen('compareFound')],[[],'No entry has that number.'])
  type('D.C.');assert.deepEqual(results(),[],'your four are never offered: they are already in the table')
  type('field-00');assert.deepEqual(results(),['field-0012 · 4th · 2–2'],'the whole label finds it too')
  // Choose it: the chooser closes, the box, the sentences, the count and the column are that entry's, and focus is on the box.
  p.$('compareResults').children[0].click()
  assert.deepEqual([p.$('compareChooser').hidden,p.seen('compareNowName'),p.$('compareNowTag').hidden,p.seen('compareNowFact'),find.value,p.doc.activeElement===p.$('compareNow')],[true,'field-0012',true,'4th · 2–2','',true])
  assert.deepEqual(says(p),['field-0012 has IND and JAX in the games on now.','JC has the other side of HOU–IND.']);assert.equal(p.seen('compareDiff'),'Different picks from field-0012 this week: D.C. 0, JC 2, DJS 0, Thaddeus 2.')
  const head=tableOf(p,'compareGrid').querySelector('thead').children[0].children[5]
  assert.deepEqual([head.seen,head.className,head.children[0].hidden,head.children[2].hidden,head.children[2].getAttribute('aria-hidden'),head.children[2].seen],['field-0012 0012 2–2','pk-col pk-last',true,false,'true','0012'],'not first, so nothing of it is gold: the column shows its number alone and reads out the whole label')
  assert.deepEqual(footOf(p,'compareGrid'),[['Right so far','2','1','2','1','2'],['Tiebreak guess','66','51','45','41','40']])
  // It stays through score checks, and when first place changes hands.
  p.tell(week({...POOL,games:game(3,{as:27})}));assert.equal(p.seen('compareNowName'),'field-0012')
  // Entries followed on Standings (this visit) are quick choices beside first place.
  p.doc.dispatchEvent(new CustomEvent('poolcenter:following',{detail:{names:['field-0203','D.C.','field-9999']}}))
  p.$('compareNow').click();assert.deepEqual(quick(),['You follow field-0203 · 6th · 1–3'],'only entries of the pool that are on the sheet; first place is JC now, one of your four, so it is not offered')
  p.$('compareQuick').children[0].click();assert.deepEqual([p.seen('compareNowName'),says(p)[0]],['field-0203','field-0203 has HOU and TEN in the games on now.'])
  // Another screen and back: still chosen. A new week or sheet: let go, and first place is back.
  p.go('picks');p.go('compare');assert.equal(p.seen('compareNowName'),'field-0203')
  p.tell(week({...POOL,revision:2}));assert.deepEqual([p.seen('compareNowName'),p.$('compareChooser').hidden],['field-0147',true])
  // An entry that is no longer on the sheet is let go the same way.
  p.$('compareNow').click();type('1147');p.$('compareResults').children[0].click();assert.equal(p.seen('compareNowName'),'field-1147')
  p.tell(week({...POOL,revision:2,others:POOL.others.slice(0,3)}));assert.equal(p.seen('compareNowName'),'field-0147')
  // Nothing is stored and no address carries a field number.
  assert.doesNotMatch(read('screen-picks.js'),/localStorage|sessionStorage|history\.|location\.|URLSearchParams/)
  // A long list: the first eight, and the count of all that match.
  const big=await shown('compare',week({field:40}));big.$('compareNow').click();big.$('compareFind').value='0';big.$('compareFind').dispatchEvent({type:'input'})
  assert.deepEqual([big.$('compareResults').children.length,big.seen('compareFound'),FIND_MAX],[8,'40 entries match. These are the first 8: type more of the number.',8])
  assert(big.$('compareResults').children.every(b=>/^field-\d{4} · /.test(b.seen)),'every entry is a number, a place and a record, nothing else')
})

test('Compare through a week and when it has nothing to show: loading, before kickoff, one of the four in first, all final, old scores, no pool published, an entry without picks',async()=>{
  const p=await shown('compare',null)
  assert.deepEqual([p.seen('compareWait'),p.$('comparePick').hidden,p.$('compareGrid').hidden,p.$('compareNote').hidden,p.seen('compareFact')],['Set any entry of the pool beside your four. It appears here once the week is on screen.',true,true,true,''])
  // Before kickoff nobody is first: it asks, with the chooser open, and shows no table until an entry is chosen.
  p.tell(week({...POOL,games:PRE}))
  assert.deepEqual([p.seen('compareNowName'),p.$('compareNowTag').hidden,p.$('compareChooser').hidden,p.$('compareNow').getAttribute('aria-expanded'),says(p),p.$('compareSays').className,p.$('compareGrid').hidden,p.$('compareDiff').hidden,p.$('compareQuickHead').hidden],['Choose an entry',true,false,'true',['Choose any entry of the pool to set beside your four.'],'sc-says is-quiet',true,true,true])
  p.$('compareFind').value='12';p.$('compareFind').dispatchEvent({type:'input'});assert.deepEqual(p.$('compareResults').children.map(b=>b.seen),['field-0012 · 0–0']);p.$('compareResults').children[0].click()
  assert.deepEqual([p.seen('compareNowName'),p.seen('compareNowFact'),says(p),p.seen('compareDiff'),footOf(p,'compareGrid')],['field-0012','0–0',['4 games are still open. Against field-0012, D.C. has the other side in 0, JC in 2, DJS in 0 and Thaddeus in 2.'],'Different picks from field-0012 this week: D.C. 0, JC 2, DJS 0, Thaddeus 2.',[['Tiebreak guess','66','51','45','41','40']]])
  assert.deepEqual(bodyOf(p,'compareGrid')[1],['DET, CHI, Thu 1:00 PM','','DET:open','DET:open','DET:open','CHI:open','DET:open'])
  // Every game over, with first place somebody else's.
  p.tell(week({...POOL,revision:3,games:FINAL}))
  assert.deepEqual([p.seen('compareNowName'),p.seen('compareNowFact'),says(p),bodyOf(p,'compareGrid').map(r=>r.at(-1)),footOf(p,'compareGrid')],['field-0147','4–0',['Every game is over, so nothing between them can change now.'],['Final','DET:right (right)','NYG:right (right)','HOU:right (right)','TEN:right (right)'],[['Right','2','2','2','2','4'],['Tiebreak guess','66','51','45','41','47']]])
  // Old scores: the last known picture, nothing "now", and the sentences stay with what is known.
  p.tell(week({...POOL,revision:3,stamp:iso(NOW-5*60000),fed:false}))
  assert.deepEqual([bodyOf(p,'compareGrid')[0],bodyOf(p,'compareGrid')[1].at(-1),says(p)[0]],[['Last known scores'],'HOU:open','First place has HOU and TEN in the two games still open.'])
  assert.doesNotMatch(p.panel('compare').seen.replace('ahead now behind now',''),/\blive\b|being played|ahead now|behind now|games on now/i)
  // No pool published: there is nobody to set beside the four, and it says so.
  p.tell(week({published:false}))
  assert.deepEqual([p.seen('compareWait'),p.$('comparePick').hidden,p.$('compareGrid').hidden,says(p),p.$('compareNote').hidden],['The whole pool’s picks are not published for this week, so there is no other entry to set beside your four.',true,true,[],true])
  assert.doesNotMatch(p.panel('compare').seen,BANNED)
  // One of the four alone in first: it asks, and says why first place is not offered.
  const q=await shown('compare',week({field:0,others:[{name:'field-0002',picks:['CHI','DAL','IND','TEN'],guess:40}],games:FINAL}))
  assert.doesNotMatch(q.panel('compare').seen,BANNED)
  assert.deepEqual([q.seen('compareNowName'),says(q),q.$('compareChooser').hidden,q.$('compareQuick').children.length],['Choose an entry',['First place is one of your four. Choose any entry of the pool to set beside them.'],false,0])
  // An entry of the pool that sent in nothing can be chosen; it has dashes, and a sentence instead of open games.
  const r=await shown('compare',week({field:0,others:[...POOL.others,{name:'field-0500',picks:[null,null,null,null],guess:null}]}))
  r.$('compareNow').click();r.$('compareFind').value='500';r.$('compareFind').dispatchEvent({type:'input'});assert.deepEqual(r.$('compareResults').children.map(b=>b.seen),['field-0500 · 9th · 0–4 · no picks']);r.$('compareResults').children[0].click()
  assert.deepEqual([r.seen('compareNowFact'),says(r),bodyOf(r,'compareGrid')[1].at(-1),bodyOf(r,'compareGrid')[4].at(-1),footOf(r,'compareGrid').map(f=>f.at(-1))],['9th · 0–4 · no picks',['field-0500 has no picks this week.'],'–:none (no pick)','–:wrong (no pick, wrong)',['–','–']])
  assert.doesNotMatch(r.panel('compare').seen,BANNED)
})

test('the pure parts of Compare: which entry stands in the column, finding by number, the quick choices, the count of different picks and the sentences about the open games',()=>{
  const scene=sceneOf(week(POOL)),lead=scene.model.rows.find(r=>r.name==='field-0147'),other=name=>scene.model.rows.find(r=>r.name===name)
  assert.deepEqual([compareEntry(null),compareEntry(scene).row.name,compareEntry(scene).auto,compareEntry(scene,'field-0203').row.name,compareEntry(scene,'field-0203').auto,compareEntry(scene,'field-7777').row.name,compareEntry(scene,'field-7777').gone,compareEntry(scene,'D.C.').row.name],[{row:null,auto:true,gone:false},'field-0147',true,'field-0203',false,'field-0147',true,'field-0147'],'one of your four is never the fifth column')
  assert.equal(compareEntry(sceneOf(week({published:false}))).row,null)
  assert.deepEqual([findEntries(scene,''),findEntries(null,'1').total,findEntries(scene,'147').rows.map(r=>r.name),findEntries(scene,'0147').rows.map(r=>r.name),findEntries(scene,'1').total,findEntries(scene,'thad').total],[{rows:[],total:0,says:''},0,['field-0147','field-1147'],['field-0147'],3,0])
  assert.deepEqual([entryLine(lead,scene.model,scene.ties),entryLine(other('field-0203'),scene.model,scene.ties)],['field-0147 · 1st · 4–0','field-0203 · 7th · 2–2'])
  assert.deepEqual([quickChoices(null),quickChoices(scene),quickChoices(scene,['field-0147','field-0012','JC','nobody'])],[[],[{name:'field-0147',label:'First place'}],[{name:'field-0147',label:'First place'},{name:'field-0012',label:'You follow'}]])
  // A game called off counts for nobody, so it is not a different pick either.
  assert.equal(diffLine(sceneOf(week({...POOL,games:[GAMES[0],{...GAMES[1],state:'void'},GAMES[2],GAMES[3]]})),other('field-0203')),'Different picks from field-0203 this week: D.C.\u00a03, JC\u00a02, DJS\u00a03, Thaddeus\u00a01.','a name and its number do not break apart')
  assert.equal(diffLine(sceneOf(week({...POOL,four:{...FOUR,DJS:[null,null,null,null,null]}})),lead),'Different picks from field-0147 this week: D.C.\u00a02, JC\u00a02, DJS no picks, Thaddeus\u00a02.')
  // The sentences. One game open; two; where nobody is on the other side of all; where all four are with the entry; many open.
  const one=sceneOf(week({...POOL,games:[GAMES[0],GAMES[1],{...GAMES[2],state:'final'},GAMES[3]]})),row=(s,name)=>s.model.rows.find(r=>r.name===name)
  assert.deepEqual(compareSays(one,row(one,'field-0147')),['First place has TEN in the game on now.','D.C., JC and DJS have the other side, so that game is a win gained or lost against first place.'])
  assert.deepEqual(compareSays(one,row(one,'field-0203')),['field-0203 has TEN in the game on now.','D.C., JC and DJS have the other side, so that game is a win gained or lost against field-0203.'])
  assert.deepEqual(compareSays(one,row(one,'field-0012')),['field-0012 has JAX in the game on now.','Thaddeus has the other side, so that game is a win gained or lost against field-0012.'])
  const between=sceneOf(week({...POOL,games:[GAMES[0],GAMES[1],soon(GAMES[2]),soon(GAMES[3])]}))
  assert.deepEqual(compareSays(between,row(between,'field-0012')),['field-0012 has IND and JAX in the two games still open.','JC has the other side of HOU–IND.'])
  const agree=sceneOf(week({...POOL,four:{A:['DET','NYG','HOU','TEN',40],B:['CHI','NYG','HOU','TEN',44]}}))
  assert.deepEqual(compareSays(agree,row(agree,'field-0147')),['First place has HOU and TEN in the games on now.','Your four have the same sides, so those games change nothing between them and first place.'])
  const pre=sceneOf(week({...POOL,games:PRE}))
  assert.deepEqual(compareSays(pre,row(pre,'field-0147')),['4 games are still open. Against field-0147, D.C. has the other side in\u00a02, JC\u00a0in\u00a02, DJS\u00a0in\u00a02 and Thaddeus\u00a0in\u00a02.'],'before kickoff nobody is first, so the entry is its number')
  const empty=sceneOf(week({...POOL,four:{A:[null,null,null,null,null]}}));assert.deepEqual(compareSays(empty,row(empty,'field-0147')),['None of your four has picks this week.'])
  const waiting=sceneOf(week({...POOL,games:[GAMES[0],GAMES[1],{...GAMES[2],state:'hold'},{...GAMES[3],state:'halted'}]}));assert.deepEqual(compareSays(waiting,row(waiting,'field-0147')),['No game can be called right now.'])
  // Tied for first with others: it is not called "first place" as if it stood there alone.
  const tied=sceneOf(week({field:0,others:[{name:'field-0001',picks:['DET','NYG','HOU','TEN'],guess:47},{name:'field-0002',picks:['DET','NYG','HOU','TEN'],guess:47}]}))
  assert.equal(compareSays(tied,row(tied,'field-0001'))[0],'field-0001 has HOU and TEN in the games on now.')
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
test('while the week loads Picks and Games keep a screen\'s height under their one sentence, with the hairlines of the rows to come, so the links under the table never cross the screen; a week that cannot be loaded leaves no hole and says so',async()=>{
  const {parsePage}=await import('./test-support/page-dom.mjs'),{styles}=await import('./test-support/page-css.mjs')
  const doc=parsePage(read('index.html'),'https://example.test/nfl-pool/'),sheets=styles(doc.querySelectorAll('link[rel="stylesheet"]').map(n=>[n.getAttribute('href'),read(n.getAttribute('href').split('?')[0])]))
  const panel=v=>doc.querySelector(`[data-view-panel="${v}"]`)
  // On the page as it ships, before any script: the section that waits, its sentence, and under it sixteen empty lines that no
  // screen reader hears of. The most games a week has is sixteen. No other screen has them: Compare is short once it is there.
  assert.equal(doc.body.getAttribute('data-pool-state'),'loading');assert.deepEqual(doc.querySelectorAll('.sc-wait').map(n=>n.closest('[data-view-panel]').getAttribute('data-view-panel')),['games','picks'])
  for(const [view,said] of [['picks','picksWait'],['games','gamesSays']]){
    const waits=panel(view).querySelectorAll('.sc-waits'),rows=panel(view).querySelector('.sc-wait')
    assert.equal(waits.length,1,view);assert.equal(rows.parentNode,waits[0],view);assert.equal(rows.previousElementSibling.id,said,view+': right under the sentence')
    assert.deepEqual([rows.getAttribute('aria-hidden'),rows.children.length,rows.children.every(n=>n.localName==='i'&&!n.attributes.length),rows.textContent],['true',16,true,''],view)
    // What must not cross the screen stands after that section: the links and the foot line.
    const after=[];for(let n=waits[0].nextElementSibling;n;n=n.nextElementSibling)after.push(n.className);assert.deepEqual(after.slice(-2),['sc-rows','sc-note sc-foot'],view)
  }
  // By the stylesheet, on a small phone and a large one. Loading: the lines are there, 45px apart as a row of the table is, and
  // the section is as tall as the screen, so with the nameplate and the status line over it (96px) what follows it starts under
  // the fold on every phone. The lines alone are 13+16*45 = 733px. Ready or failed: no lines, no room.
  for(const width of [320,430])for(const [state,display,room] of [['loading','block','100vh'],['ready','none',''],['failed','none','']]){
    doc.body.setAttribute('data-pool-state',state);const css=sheets.reader({width,motion:false,dark:false})
    for(const view of ['picks','games']){
      const sec=panel(view).querySelector('.sc-waits'),rows=sec.querySelector('.sc-wait'),at=[view,state,width].join(' ')
      assert.deepEqual([css.display(rows),css.own(sec,'min-height')],[display,room],at)
      assert.deepEqual([css.own(rows.children[0],'height'),css.own(rows.children[0],'border-bottom'),css.own(rows.children[0],'display')],['45px','1px solid var(--pc-hair)','block'],at)
    }
  }
  const sheet=read('screens.css'),waiting=sheet.slice(sheet.indexOf('\n.sc-wait{'),sheet.indexOf('/* ==== Home ==== */'))
  assert.equal(waiting,'\n.sc-wait{display:none;margin-top:12px;border-top:1px solid var(--pc-hair)}\n.sc-wait i{display:block;height:45px;border-bottom:1px solid var(--pc-hair)}\nbody[data-pool-state="loading"] .sc-wait{display:block}\nbody[data-pool-state="loading"] .sc-waits{min-height:100vh}\n\n','lines and room, and nothing that shimmers or moves')
  assert.match(sheet,/\n\.pk-game button\{[^}]*;min-height:44px;/);assert.equal(12+1+16*45,733)
  // The week could not be loaded: each of the two says so in its one sentence, as Standings does.
  const p=await page('picks');assert.equal(p.seen('picksWait'),'The picks of your four appear here once the week is on screen.')
  p.doc.addEventListener('poolcenter:season',e=>{if(e.detail.op==='state')e.detail.result={ready:false,failed:true,reason:'the weekly pool data could not be loaded'}})
  p.doc.dispatchEvent(new CustomEvent('poolcenter:update',{detail:{contest:'pickem'}}));assert.equal(p.seen('picksWait'),'The picks of your four appear here once the week can be loaded.')
  p.go('games');assert.equal(p.seen('gamesSays'),'The games appear here once the week can be loaded.')
  // And when the week is there after all, the table is, and the sentence is gone.
  p.tell(sceneOf(week()));assert.equal(p.$('gamesSays').seen.includes('can be loaded'),false);p.go('picks');assert.deepEqual([p.$('picksWait').hidden,p.$('picksGrid').hidden],[true,false])
})
test('Compare, as its sentences fall into lines on a phone: a made-up name never ends a line at its hyphen, and no number stands on a line by itself',async()=>{
  // Measured in the typeface the page ships. A line may end at a space and, as browsers do it, after a hyphen; not at a space
  // that does not break (U+00A0) and not where a word joiner follows (U+2060). The words on Compare are 15px bold in 288px
  // on a 320px phone and in 379px on one of 411px; the line under them is 13px.
  const {face}=await import('./test-support/font-width.mjs'),{written}=await import('./parts.js'),sans=face('public-sans')
  const lines=(text,width,size,weight)=>{const out=[''];for(const part of text.split(/(?<= )|(?<=-)(?=[^\u2060])/)){const now=out.at(-1);if(now&&sans.width((now+part).trimEnd(),size,{weight})>width)out.push(part);else out[out.length-1]=now+part}return out.map(l=>l.trimEnd())}
  const many=sceneOf(week({field:0,games:PRE,others:[{name:'field-0141',picks:['DET','NYG','HOU','TEN'],guess:47}]})),entry=many.model.rows.find(r=>r.name==='field-0141')
  const said=compareSays(many,entry)[0],under=diffLine(many,entry)
  assert.equal(said.replaceAll('\u00a0',' '),'4 games are still open. Against field-0141, D.C. has the other side in 2, JC in 2, DJS in 2 and Thaddeus in 2.');assert.equal(under.replaceAll('\u00a0',' '),'Different picks from field-0141 this week: D.C. 2, JC 2, DJS 2, Thaddeus 2.')
  // As they were written, by the same measure: at 288px the name broke at its hyphen, and at 379px the last number stood alone.
  const plain=said.replaceAll('\u00a0',' ');assert.deepEqual(lines(plain,288,15,700).slice(0,2),['4 games are still open. Against field-','0141, D.C. has the other side in 2, JC in']);assert.equal(lines(plain,379,15,700).at(-1),'2.')
  // As the page writes them now, at every width from 280 to 400px: no line ends in the hyphen of a name, none is a number alone.
  assert.equal(written(said),said.replace('field-','field-\u2060'));assert.equal(written('field-0141'),'field-0141','a name alone in its place is as it was')
  for(let width=280;width<=400;width++)for(const [text,size,weight] of [[written(said),15,700],[written(under),13,500],[written('D.C. and JC have the other side of both, so each of those games is a win gained or lost against field-0141.'),15,700]]){
    const got=lines(text,width,size,weight);for(const line of got){assert.doesNotMatch(line,/[A-Za-z]-$/,width+'px: '+JSON.stringify(got));assert.doesNotMatch(line,/^\d+[.,]?$/,width+'px: '+JSON.stringify(got))}
    // And nothing is wider than the page for being held together.
    for(const line of got)assert(sans.width(line,size,{weight})<=width,width+'px: '+line)
  }
  // On the page the words are these, and a screen reader's and a reader's eye get ordinary spaces.
  const p=await shown('compare',week({field:0,games:PRE,others:[{name:'field-0141',picks:['DET','NYG','HOU','TEN'],guess:47}]}));p.$('compareFind').value='141';p.$('compareFind').dispatchEvent({type:'input'})
  p.$('compareResults').children[0].click();assert.equal(p.$('compareSays').children[0].textContent,written(said));assert.equal(p.$('compareDiff').textContent,written(under));assert.equal(p.seen('compareDiff'),'Different picks from field-0141 this week: D.C. 2, JC 2, DJS 2, Thaddeus 2.')
})
