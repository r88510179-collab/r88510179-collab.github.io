// The screens, on the page as it ships. index.html is parsed into a small stand-in for a page (test-support/mini-dom.mjs), the
// shell and the screen modules are loaded on it as the page loads them, and each is told scenes made from weeks in every state
// (test-support/scene-fixture.mjs). What is read back is what a visitor could read. The first tests hold the page itself to the
// engine's list of views, so no view can be opened that shows nothing.
process.env.TZ='America/New_York'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pageFrom} from './test-support/mini-dom.mjs'
import {page} from './test-support/screen-page.mjs'
import {week,sceneOf,NOW,iso,GAMES,FOUR} from './test-support/scene-fixture.mjs'
import {statusParts,weekLabel} from './shell.js'
import {rootPlan,nextPlan,fourFact,raceNote} from './screen-home.js'
import {whatIfSub,entriesFact,tiebreakAlt} from './screen-standings.js'
import {aboutLine,sheetSub,sheetFacts,gameWord} from './screen-more.js'

const read=path=>readFileSync(new URL('./'+path,import.meta.url),'utf8')
const html=read('index.html'),engine=read('weekly-app.js')
const TABS=['home','standings','games','picks','more']
const VIEWS=[...engine.match(/const VALID_VIEWS=new Set\(\[([^\]]+)\]\)/)[1].matchAll(/'(\w+)'/g)].map(m=>m[1])
const PARENT=Object.fromEntries([...engine.match(/const VIEW_PARENT=\{([^}]+)\}/)[1].matchAll(/(\w+):'(\w+)'/g)].map(m=>[m[1],m[2]]))
const soon=g=>({away:g.away,home:g.home,state:'soon',kickoff:g.kickoff,tiebreak:g.tiebreak})
const PRE=GAMES.map(soon),FINAL=GAMES.map(g=>g.state==='live'?{...g,state:'final',clock:undefined}:g),game=(i,change)=>GAMES.map((g,j)=>j===i?{...g,...change}:g)
const chase={field:0,others:[{name:'field-0147',picks:['DET','NYG','HOU','TEN'],guess:47}]}

// page(view,{summary}) is a page with the shell and the screens on it: test-support/screen-page.mjs.

test('every view the engine can open has one panel, with a heading; a screen under a tab starts with the way back to it; the tab bar is the five tabs',()=>{
  const doc=pageFrom(html)
  assert.deepEqual(VIEWS,[...TABS,'whatif','compare','season','report','rules','alerts','sheet','how','share','survivor']);assert.deepEqual(Object.keys(PARENT).sort(),VIEWS.filter(v=>!TABS.includes(v)).sort())
  assert.deepEqual(doc.querySelectorAll('[data-view-panel]').map(p=>p.dataset.viewPanel).sort(),[...VIEWS].sort(),'one panel for each view, and no panel without a view')
  assert.deepEqual(doc.querySelectorAll('[data-view-panel]').filter(p=>!p.hidden).map(p=>p.dataset.viewPanel),['home'],'before the engine chooses, only Home is in the page')
  for(const view of VIEWS){
    const panel=doc.querySelector(`[data-view-panel="${view}"]`)
    assert.equal(panel.querySelectorAll('h1').length,1,`${view} has one first heading`);assert(panel.querySelector('h1').textContent.trim().length>2)
    const back=panel.querySelector('a.sc-back')
    if(TABS.includes(view)){assert.equal(back,null,`${view} is a tab and has no way back`);continue}
    assert.equal(panel.children[0],back,`${view} starts with its way back`)
    assert.deepEqual([back.dataset.viewTarget,back.getAttribute('href'),back.textContent.toLowerCase()],[PARENT[view],'./?view='+PARENT[view],PARENT[view]],`${view} goes back to ${PARENT[view]}, by a link that also works as an address`)
    assert(TABS.includes(PARENT[view]),'and its parent is a tab, which the tab bar keeps marked')
  }
  assert.deepEqual(doc.querySelectorAll('.bottom-nav button').map(b=>[b.dataset.viewTarget,b.textContent]),[['home','Home'],['standings','Standings'],['games','Games'],['picks','Picks'],['more','More']])
  // Every way into a view names a view the engine knows, and every view can be reached from the page.
  const targets=doc.querySelectorAll('[data-view-target]').map(n=>n.dataset.viewTarget);for(const t of targets)assert(VIEWS.includes(t),t)
  for(const view of VIEWS)assert(targets.includes(view),`${view} can be reached`)
  for(const a of doc.querySelectorAll('a[data-view-target]'))assert.equal(a.getAttribute('href'),'./?view='+a.dataset.viewTarget,'a link to a view is its address too')
  // The engine marks the parent tab and names the screen in the title.
  assert.match(engine,/const tab=VIEW_PARENT\[next\]\|\|next;\n  document\.querySelectorAll\('\[data-view-target\]'\)\.forEach\(btn=>\{if\(btn\.closest\('\.bottom-nav'\)\)btn\.setAttribute\('aria-current',btn\.dataset\.viewTarget===tab\?'page':'false'\)\}\);/)
  const titles=Object.fromEntries([...engine.match(/const VIEW_TITLE=\{([^}]+)\}/)[1].matchAll(/(\w+):(?:'([^']+)'|"([^"]+)")/g)].map(m=>[m[1],m[2]??m[3]]));assert.deepEqual(Object.keys(titles).sort(),VIEWS.filter(v=>v!=='home').sort(),'every view but Home has a title of its own')
  assert.match(engine,/function currentView\(\)\{const q=new URLSearchParams\(location\.search\)\.get\('view'\);return VALID_VIEWS\.has\(q\)\?q:'standings'\}/,'an address without a view, or with one that does not exist, opens Standings as before')
})
test('ids are unique, headings come in order, and what is gone from the page is gone: the strip, the ••• menu, the old Home and the nine-column table',()=>{
  const doc=pageFrom(html),ids=doc.querySelectorAll('[id]').map(n=>n.id);assert.equal(new Set(ids).size,ids.length)
  for(const gone of ['overallLead','overallField','leaderName','homeStandings','homeGamePreview','standings','fieldSummary','sync','dot','weekLine','footerRule','raceList','dashContests'])assert.equal(doc.getElementById(gone),null,gone)
  for(const gone of ['app-menu','menu-popover','dash-toolbar','week-strip','•••','hero-stadium'])assert.equal(html.includes(gone),false,gone)
  // The screens the foundation fills: no heading level is skipped on the way down.
  for(const view of ['home','standings','more','sheet','whatif','compare','how','share','alerts','report']){
    let level=0;for(const h of doc.querySelector(`[data-view-panel="${view}"]`).querySelectorAll('h1,h2,h3,h4')){const n=Number(h.tag[1]);assert(n<=level+1,`${view}: h${n} after h${level}`);level=n}
  }
  assert.match(read('field-track.js'),/const title=el\('h2','The race'\)/,'the race is a section of its page on Home as on Standings')
  // The week menu is the browser's own select, under its label.
  const week=doc.querySelector('label.sc-week');assert.deepEqual(week.children.map(n=>[n.tag,n.id]),[['span','weekNow'],['select','weekSelect']]);assert.equal(week.children[0].getAttribute('aria-hidden'),'true');assert.equal(week.children[1].getAttribute('aria-label'),'Choose pool week')
})
test('every element a screen writes to is on the page, and every element the engine writes to is either on the page or a spare that is never on it',()=>{
  const doc=pageFrom(html)
  for(const file of ['shell.js','screen-home.js','screen-standings.js','screen-more.js']){
    const src=read(file);for(const m of src.matchAll(/\$\('([A-Za-z]+)'\)/g))assert(doc.getElementById(m[1]),`${file} writes to #${m[1]}`)
    for(const m of src.matchAll(/row\('([a-z-]+)'\)|\[data-row="([a-z-]+)"\]/g))assert(doc.querySelector(`[data-row="${m[1]||m[2]}"]`),`${file} fills the row ${m[1]||m[2]}`)
  }
  const wanted=[...new Set([...engine.matchAll(/\$\('([A-Za-z]+)'\)/g)].map(m=>m[1]))],there=wanted.filter(id=>doc.getElementById(id))
  // The engine's warning box (#error) is not on the page: it spoke the old words (feed, revision, a raw network error). The
  // status line and the screens say the same from the scene, and whole-page.test.mjs holds them to it with the real engine.
  assert.deepEqual(there.sort(),['refresh','weekSelect'],'what the page still shows of the engine’s own drawing: Refresh and the week menu')
  for(const must of ['weekSelect','refresh'])assert(there.includes(must),`${must} is a real control and must be on the page`)
  // Survivor has the same spare for the boxes its archive screen no longer shows; its week menu is a real control.
  const survivor=read('survivor-app.js');assert(survivor.includes('const $=id=>document.getElementById(id)??spare(id);')&&survivor.includes("spareDoc=document.implementation?.createHTMLDocument?.('')??null"))
  assert.deepEqual([...new Set([...survivor.matchAll(/\$\('([A-Za-z]+)'\)/g)].map(m=>m[1]))].filter(id=>doc.getElementById(id)),['survivorWeekSelect'],'what the page still shows of Survivor’s own drawing')
  // The spare: taken out of the engine as shipped and run against a stand-in. One per id, made once, in a document of its own.
  const code=engine.slice(engine.indexOf('const SPARES=new Map();'),engine.indexOf('const esc=s=>'));assert(code.length>200&&code.includes('const $=id=>document.getElementById(id)??spare(id);'))
  const made=[],inert={createElement:tag=>{const node={tag,inert:true};made.push(node);return node}},real={id:'refresh'}
  let asked=0;const doc2={getElementById:id=>id==='refresh'?real:null,createElement(){throw new Error('a spare must never be made in the page')},implementation:{createHTMLDocument(title){asked++;assert.equal(title,'');return inert}}}
  const $=new Function('document',code+'return $')(doc2)
  assert.equal($('refresh'),real,'an element of the page is itself');assert.equal(made.length,0)
  const a=$('leaderName'),b=$('leaderName'),c=$('raceList');assert.equal(a,b,'one spare for an id, kept');assert.notEqual(a,c);assert.deepEqual([made.length,asked,a.tag,a.inert],[2,1,'div',true],'made in one inert document, which loads no picture and runs nothing')
  assert.equal(new Function('document',code+'return $')({getElementById:()=>null})('x'),null,'a page that cannot make one answers as before')
})

test('the status line in two parts: what it says is read out when it changes; its age is not; the LIVE mark is the scene’s',async()=>{
  assert.deepEqual(statusParts(null),{says:'Loading the week…',age:'',mark:false,tone:''})
  const live=sceneOf(week(chase));assert.deepEqual(statusParts(live,NOW),{says:'2 games on',age:' · updated just now',mark:true,tone:''})
  assert.deepEqual(statusParts(sceneOf(week({...chase,stamp:iso(NOW-200000),fed:false})),NOW),{says:'Scores are delayed',age:' · last update 3 minutes ago',mark:false,tone:'warn'})
  assert.deepEqual([weekLabel('2026 · Week 13'),weekLabel('2026 · Week 3'),weekLabel('Loading…'),weekLabel(undefined)],['Week 13','Week 3','Week','Week'])
  const p=await page('home')
  assert.deepEqual([p.seen('statusLine'),p.$('liveMark').hidden,p.seen('weekDates')],['Loading the week…',true,''])
  // The page reads the real clock for the line's age, so what it is told here was checked two seconds ago.
  const fresh=o=>sceneOf(week({...chase,stamp:iso(Date.now()-2000),...o}),{now:Date.now()})
  p.$('weekSelect').selectedOptions=[{textContent:'2026 · Week 13'}];p.tell(fresh())
  assert.deepEqual([p.$('statusLine').textContent,p.$('statusAge').textContent,p.$('liveMark').hidden,p.$('weekDates').seen,p.$('weekNow').textContent],['2 games on',' · updated just now',false,'Dec 3–6','Week 13'])
  assert.equal(p.$('statusLine').getAttribute('aria-live'),'polite');assert.equal(p.$('statusAge').getAttribute('aria-live'),null)
  p.tell(fresh({games:FINAL}));assert.deepEqual([p.$('statusLine').textContent,p.$('statusAge').textContent,p.$('liveMark').hidden],['All 4 games are over',' · updated just now',true])
  p.tell(sceneOf(week(chase),{paused:true}));assert.deepEqual([p.$('statusLine').textContent,p.$('statusAge').textContent,p.$('liveMark').hidden],['Scores pause while Survivor is open','',true])
  p.tell(sceneOf(week({...chase,share:{hold:true}})));assert.equal(p.$('statusLine').parentNode.parentNode.getAttribute('data-tone'),'bad')
  p.tell(null);assert.deepEqual([p.seen('statusLine'),p.$('liveMark').hidden],['Loading the week…',true])
})

test('no view shows nothing: before the week arrives every panel already says something, and Home says what will be where',async()=>{
  const p=await page('home')
  for(const view of VIEWS){p.go(view);assert(p.panel(view).seen.length>20,`${view}: ${p.panel(view).seen}`)}
  p.go('home');assert.match(p.section('four'),/^Your four Your four appear here once the week is on screen\.$/);assert.equal(p.$('homeRace').hidden,true)
  assert.equal(p.section('rows'),'Season Alerts Survivor Over for your group');assert.match(p.panel('home').seen,/Only final NFL results are official\. A tied NFL game is a loss for both sides\. Scores from ESPN\.$/)
})

test('Home with games on, as approved: first place in gold, your four with what final games make, the games on with who needs whom, the one sentence, what is next',async()=>{
  const p=await page('home',{summary:{status:'complete',people:[['D.C.',113,67],['JC',126,54],['DJS',120,60],['Thaddeus',120,60]].map(([name,w,l])=>({name,season:{w,l}}))}})
  p.tell(sceneOf(week(chase)))
  assert.equal(p.seen('homeFourFact'),'as it stands now');assert.equal(p.$('homeFourWait').hidden,true)
  const rows=p.$('homeFour').children.map(r=>[r.className,...r.children.map(c=>c.seen)])
  assert.deepEqual(rows[0],['sc-four is-lead is-gold','1st','field-0147','4–0'],'first place in the pool has the gold line')
  assert.deepEqual(rows.slice(1),[['sc-four','DJS','2nd','2–2','Finals 2–0 · can still finish first','2 behind'],['sc-four','Thaddeus','3rd','2–2','Finals 1–1 · out of first','2 behind'],['sc-four','JC','4th','2–2','Finals 1–1 · can still finish first','2 behind'],['sc-four','D.C.','5th','2–2','Finals 2–0 · can still finish first','2 behind']])
  assert.deepEqual(p.$('homeFour').querySelectorAll('.is-win').map(n=>n.textContent),['can still finish first','can still finish first','can still finish first'],'green only for "can still finish first"')
  assert.equal(p.seen('homeRaceNote'),'Games still being played count as they stand right now.')
  // Who to root for.
  assert.equal(p.seen('homeRootFact'),'2 games on')
  const games=p.$('homeRoot').children;assert.deepEqual(games.map(g=>[g.className,g.getAttribute('aria-label')]),[['sc-game is-live','HOU at IND, 14 to 10, being played, 3rd 9:12'],['sc-game is-live','JAX at TEN, 20 to 24, being played, 3rd 9:12']])
  assert.deepEqual(games.map(g=>g.querySelector('.sc-game-top').children.map(c=>c.seen)),[['HOU','14','3rd 9:12','10','IND'],['JAX','20','3rd 9:12 tiebreak game','24','TEN']])
  assert.deepEqual(games.map(g=>g.querySelectorAll('.sc-score').map(s=>s.className)),[['sc-score','sc-score is-behind'],['sc-score is-behind','sc-score']],'the side that is behind is set quieter')
  assert.deepEqual(games.map(g=>g.querySelector('.sc-need').children.map(side=>[side.children[0].seen,side.children[1].children.map(pl=>pl.seen)])),[[['Need HOU',['JC']],['Need IND',['D.C.','DJS','Thaddeus']]],[['Need JAX',['D.C.','JC','DJS']],['Need TEN',['Thaddeus']]]])
  assert.deepEqual([p.seen('homeBestText'),p.$('homeBest').hidden,p.$('homeBestLink').hidden,p.$('homeBestLink').getAttribute('href')],['If IND and JAX both come back, D.C. and DJS are tied for 1st at 4–0.',false,false,'./?view=whatif'])
  // What's next.
  assert.deepEqual(p.$('homeNextBar').children.map(i=>i.getAttribute('data-state')),['done','done','live','live']);assert.equal(p.seen('homeNextCount'),'2 of 4 done');assert.equal(p.$('homeNextBar').getAttribute('aria-label'),'2 of 4 done')
  assert.equal(p.seen('homeNextSays'),'The last two games finish the week. A tie on wins goes to the closest guess at the JAX–TEN total: 44 points so far.')
  assert.deepEqual([p.row('home-season'),p.row('home-alerts'),p.row('home-survivor')],['Season JC leads your four, 126–54','Alerts Week 13 picks came out Dec 3','Survivor Over for your group'])
  for(const text of [p.panel('home').seen])assert.doesNotMatch(text,/T-\d|\bTB\b|PENDING|ALIVE|tracked entries|swing|revision|\bfeed\b|slate|0 back|—/)
})
test('a score check that changed nothing does no work on the page, a hidden screen does none at all, and a screen that comes into sight draws what it missed',async()=>{
  const p=await page('home'),first=sceneOf(week(chase));p.tell(first)
  const nodes=[...p.$('homeFour').children,...p.$('homeRoot').children],was=p.doc.work
  // The same scene (weekly-field.js tells only a changed one, and buildScene hands back the same object when nothing changed).
  const again=sceneOf(week({...chase,stamp:iso(NOW+5000)}),{now:NOW+9000,previous:first});assert.equal(again,first);p.tell(again);assert.equal(p.doc.work,was,'told the same scene: not one write')
  // A clock that moved: the rows and blocks are the ones already there, and only the clocks are written.
  p.tell(sceneOf(week({...chase,games:game(2,{clock:'8:40 - 3rd'})}),{previous:first}))
  assert.deepEqual([...p.$('homeFour').children,...p.$('homeRoot').children],nodes,'nothing is made again');assert(p.doc.work-was>0&&p.doc.work-was<=6,`only what changed is written (${p.doc.work-was} writes)`)
  assert.equal(p.$('homeRoot').children[0].getAttribute('aria-label'),'HOU at IND, 14 to 10, being played, 3rd 8:40')
  // Standings was never in sight: nothing of it was drawn. More neither.
  assert.deepEqual([p.$('standFour').children.length,p.seen('moreAbout')],[0,'Pool Center follows a few entries in a pool. Nobody signs in or picks here. Scores from ESPN.'])
  // On Standings a new score reaches Standings and not Home.
  p.go('standings');assert.equal(p.$('standFour').children.length,5,'what it missed, when it comes into sight')
  const home=p.$('homeRoot').children[0].getAttribute('aria-label');p.tell(sceneOf(week({...chase,games:game(2,{as:21})})));assert.equal(p.$('homeRoot').children[0].getAttribute('aria-label'),home,'Home, out of sight, is left as it was')
  p.go('home');assert.equal(p.$('homeRoot').children[0].getAttribute('aria-label'),'HOU at IND, 21 to 10, being played, 3rd 9:12')
})
test('Home through a week: before kickoff, between games, over with a numbered entry first, over with one of the four first',async()=>{
  const p=await page('home')
  // Before kickoff: nobody has a place; the next games your four disagree on, short; when it starts.
  p.tell(sceneOf(week({...chase,games:PRE})))
  assert.equal(p.seen('homeFourFact'),'not started');assert.deepEqual(p.$('homeFour').children.map(r=>r.children.map(c=>c.seen)),[['D.C.','Level','0–0','Tiebreak guess 66',''],['JC','Level','0–0','Tiebreak guess 51',''],['DJS','Level','0–0','Tiebreak guess 45',''],['Thaddeus','Level','0–0','Tiebreak guess 41','']])
  assert.deepEqual([p.seen('homeRootFact'),p.$('homeRoot').children.map(g=>g.getAttribute('aria-label')),p.seen('homeRootSays')],['next: Thu 1:00 PM',['DET at CHI, Thu 1:00 PM'],''],'the first kickoff has one game and your four differ on it')
  assert.deepEqual(p.$('homeRoot').children[0].className,'sc-game','a game to come is not drawn as live');assert.equal(p.$('homeBest').hidden,true)
  assert.deepEqual(p.$('homeNextBar').children.map(i=>i.getAttribute('data-state')),['soon','soon','soon','soon']);assert.equal(p.seen('homeNextSays'),'All 4 games are still to come. First game: Thu 1:00 PM. A tie on wins goes to the closest guess at the JAX–TEN total.')
  assert.equal(p.seen('homeRaceNote'),'')
  // Between games: the next ones, and when your four agree it says so instead of drawing them.
  p.tell(sceneOf(week({...chase,games:[GAMES[0],GAMES[1],soon(GAMES[2]),soon(GAMES[3])]})))
  assert.deepEqual([p.seen('homeRootFact'),p.$('homeRoot').children.map(g=>g.getAttribute('aria-label'))],['next: Sun 8:20 PM',['HOU at IND, Sun 8:20 PM','JAX at TEN, Sun 8:20 PM']])
  assert.equal(p.seen('homeNextSays'),'2 games are still to come, next Sun 8:20 PM. A tie on wins goes to the closest guess at the JAX–TEN total.')
  p.tell(sceneOf(week({...chase,four:{A:['DET','NYG','IND','JAX',40],B:['DET','NYG','IND','JAX',44]},games:[GAMES[0],GAMES[1],soon(GAMES[2]),soon(GAMES[3])]})));assert.deepEqual([p.$('homeRoot').children.length,p.seen('homeRootSays')],[0,'Your four are on the same side in the next two games.'])
  // Every game over, a numbered entry first.
  p.tell(sceneOf(week({...chase,games:FINAL})))
  assert.deepEqual([p.seen('homeFourFact'),p.seen('homeRootFact'),p.$('homeRoot').children.length,p.$('homeRootHead').hidden],['final','all 4 over',0,true])
  assert.equal(p.seen('homeRootSays'),'field-0147 finished first at 4–0. Your best: DJS, 2nd at 2–2.');assert.equal(p.$('homeBest').hidden,true,'nothing is left to ask')
  assert.deepEqual(p.$('homeNextBar').children.map(i=>i.getAttribute('data-state')),['done','done','done','done']);assert.equal(p.seen('homeNextSays'),'Every game is over. A tie on wins goes to the closest guess at the JAX–TEN total, which was 44.')
  // Over, and one of the four is first: the headline is gold, its row is gold, and there is no separate gold line.
  p.tell(sceneOf(week({field:0,others:[{name:'field-0001',picks:['CHI','DAL','IND','JAX'],guess:40}],games:FINAL})))
  assert.deepEqual([p.seen('homeRootHead'),p.$('homeRootHead').className,p.seen('homeRootSays')],['DJS finished first','sc-headline is-gold','DJS finished first at 2–2.'])
  assert.deepEqual(p.$('homeFour').children.map(r=>[r.className,r.children[0].className,r.children[1].seen]),[['sc-four is-gold','sc-plate is-gold','1st'],['sc-four','sc-plate','2nd'],['sc-four','sc-plate','3rd'],['sc-four','sc-plate','4th']])
  assert.equal(p.$('homeFour').children[0].children[3].seen,'Finished first')
})
test('Home when something cannot be verified: old scores, a game on hold, a game called off, no pool published, an entry without picks',async()=>{
  const p=await page('home')
  // Old scores: nothing is drawn as live, the tag says the score is the last known, and no path to first is said.
  p.tell(sceneOf(week({...chase,stamp:iso(NOW-90000),fed:false})))
  assert.deepEqual([p.seen('homeFourFact'),p.seen('homeRootFact'),p.$('liveMark').hidden],['last known','last known',true])
  assert.deepEqual(p.$('homeRoot').children.map(g=>[g.className,g.getAttribute('aria-label')]),[['sc-game','HOU at IND, 14 to 10, Last known'],['sc-game','JAX at TEN, 20 to 24, Last known']])
  assert.equal(p.seen('homeRootSays'),'Scores are not current, so these are the last known and nothing is shown as live.')
  assert.deepEqual([p.seen('homeBestText'),p.$('homeBestLink').hidden,p.$('homeBest').className],['What can still happen is not said while scores are old.',true,'sc-best is-quiet'])
  assert.deepEqual([...new Set(p.$('homeFour').children.slice(1).map(r=>r.children[3].seen.split(' · ')[1]))],['not said while scores are old']);assert.deepEqual(p.$('homeNextBar').children.map(i=>i.getAttribute('data-state')),['done','done','waiting','waiting'],'and not as live in the row of squares either')
  assert.equal(p.seen('homeRaceNote'),'Scores are old. This is the last known picture, not the current one.')
  // A game on hold: shown as on hold, counted for nobody, and the reason no path is said is given.
  p.tell(sceneOf(week({...chase,games:game(2,{state:'hold'})})))
  assert.deepEqual(p.$('homeRoot').children.map(g=>[g.className,g.getAttribute('data-state'),g.querySelector('.sc-game-mid').seen,g.querySelector('.sc-game-note').seen]),[['sc-game is-live','live','3rd 9:12 tiebreak game',''],['sc-game','held','On hold','On hold: it counts for nobody yet.']])
  assert.equal(p.seen('homeBestText'),'What can still happen is not said while a game is on hold.')
  assert.equal(p.seen('homeNextSays'),'1 game is waiting and counts for nobody yet. A tie on wins goes to the closest guess at the JAX–TEN total: 44 points so far.')
  // The tiebreak game called off: no tiebreak this week, said once.
  p.tell(sceneOf(week({...chase,games:game(3,{state:'void'})})));assert.equal(p.seen('homeNextSays'),'The last game finishes the week. JAX–TEN was called off, so there is no tiebreak this week. Entries level on wins share their place.')
  assert.deepEqual(p.$('homeNextBar').children.map(i=>i.getAttribute('data-state')),['done','done','live','done'])
  // The whole pool's picks are not published: the reason stands where the race would, and the four stand among themselves.
  p.tell(sceneOf(week({published:false})))
  assert.deepEqual([p.$('homeWait').hidden,p.seen('homeWait')],[false,'The whole pool’s picks are not published for this week, so there are no places in the pool to show.'])
  assert.deepEqual(p.$('homeFour').children.map(r=>r.children.map(c=>c.seen)),[['D.C.','tied 1st of 4','2–0','','2 games left'],['DJS','tied 1st of 4','2–0','','2 games left'],['JC','tied 3rd of 4','1–1','','2 games left'],['Thaddeus','tied 3rd of 4','1–1','','2 games left']]);assert.equal(p.seen('homeFourFact'),'final games only')
  assert.equal(p.$('homeRoot').children.length,2,'who needs whom does not depend on the pool');assert.equal(p.$('homeBest').hidden,true)
  // An entry without a pick in one game, and one that sent nothing.
  p.tell(sceneOf(week({...chase,four:{...FOUR,JC:['DET','DAL',null,'JAX',51],DJS:[null,null,null,null,null]}})))
  assert.equal(p.$('homeRoot').children[0].querySelector('.sc-game-note').seen,'No pick: JC.');assert.equal(p.$('homeRoot').children[1].querySelector('.sc-game-note').hidden,true)
  const djs=p.$('homeFour').children.find(r=>r.children[0].seen==='DJS');assert.deepEqual([djs.children[1].seen,djs.children[3].seen],[djs.children[1].seen,'No picks this week'])
  // Scores not loaded yet: the games are listed as to come, and nothing claims more.
  p.tell(sceneOf(week({...chase,games:PRE,stamp:null,fed:false,share:{ready:false,reason:'Scores for this week are still loading.'}})));assert.deepEqual([p.seen('statusLine'),p.seen('homeFourFact')],['Getting scores…',''])
})
test('the pure plans of Home say every case in whole sentences',()=>{
  assert.deepEqual(rootPlan(null),{fact:'',headline:'',says:[],games:[],old:false});assert.deepEqual(nextPlan(null),{squares:[],count:'',says:[]});assert.deepEqual([fourFact(null),raceNote(null)],['',''])
  const one=sceneOf(week({...chase,games:[GAMES[0],GAMES[1],{...GAMES[2],state:'final'},GAMES[3]]}));assert.equal(nextPlan(one).says[0],'The last game finishes the week.');assert.equal(rootPlan(one).fact,'1 game on')
  const waiting=sceneOf(week({...chase,games:[GAMES[0],GAMES[1],{...GAMES[2],state:'halted'},{...GAMES[3],state:'unverified'}]}));assert.deepEqual([rootPlan(waiting).fact,rootPlan(waiting).games.map(g=>g.state),nextPlan(waiting).says[0]],['2 games waiting',['stopped','stopped'],'2 games are waiting and count for nobody yet.'])
  const none=sceneOf(week({...chase,games:PRE,four:{A:[null,null,null,null,null]}}));assert.deepEqual(rootPlan(none).says,['None of your four has picks this week.'])
  const provisional=sceneOf(week({...chase,games:FINAL,settled:false}));assert.equal(fourFact(provisional),'last known')
  const many=Array.from({length:6},(_,i)=>({away:'A'+i,home:'H'+i,state:'soon',kickoff:'2026-12-06T18:00:00Z',tiebreak:i===5})),split=sceneOf(week({games:many,field:0,four:{A:[...many.map(g=>g.away),40],B:[...many.map(g=>g.home),44]}}))
  assert.deepEqual([rootPlan(split).games.length,rootPlan(split).says],[3,['And 3 more games at that time where your four differ. Games has them all.']],'never a wall of games on Home')
  for(const s of [one,waiting,none,provisional,split])for(const text of [...rootPlan(s).says,...nextPlan(s).says])assert.match(text,/^\S.*[.!]$/,text)
})

test('Standings: the way into What if, your four, the tiebreak as a line with its sentence for a screen reader, and how many entries there are',async()=>{
  const p=await page('standings');p.tell(sceneOf(week(chase)))
  assert.equal(p.row('stand-whatif'),'What if? Pick the last two winners and see where your four land');assert.equal(p.seen('standFourFact'),'as it stands now');assert.equal(p.$('standFour').children.length,5)
  assert.deepEqual([p.$('standTiebreak').hidden,p.seen('tbSays')],[false,'Level on wins? The closest guess at the JAX–TEN total goes ahead. DJS is 1 point off and Thaddeus is 3, so DJS is 2nd and Thaddeus 3rd on the same record.'])
  const marks=Object.fromEntries(p.$('tbMarks').children.map(n=>[n.dataset.key,n]))
  assert.deepEqual(Object.keys(marks).filter(k=>k[0]!=='t'||k==='total').sort(),['lead','p41','p45','p51','p66','total']);assert.deepEqual([marks.p41.textContent,marks.p66.textContent,marks.lead.textContent,marks.total.textContent],['Thaddeus 41','D.C. 66','1st guessed 47','44 so far'])
  assert.deepEqual([marks.p41.className,marks.lead.className,marks.total.className],['sc-tb-plate sc-plate','sc-tb-lead sc-tag is-gold','sc-tb-total sc-tag']);assert(Object.entries(marks).filter(([k])=>k[0]==='t').every(([,n])=>/^\d+(\.\d+)?px$/.test(n.style.left)))
  // A plate and the leader's tag stand at their place and never further right than leaves them their own width, which is said in
  // their letters (15px and 12px). As drawn that is the place itself. With only the letters doubled each is twice as wide and
  // still ends on the line, where in pixels the last plate ended 57px past it, off a 320px screen.
  const {gothicWidth}=await import('./parts.js'),line=p.doc.width,last=marks.p66,held=n=>/^min\(([\d.]+)px,calc\(100% - ([\d.]+)em\)\)$/.exec(n.style.left)
  for(const [n,letters,pad] of [[marks.p41,15,12],[marks.p45,15,12],[marks.p51,15,12],[marks.p66,15,12],[marks.lead,12,0]]){
    const m=held(n);assert(m,n.style.left)
    for(const times of [1,2]){const wide=m[2]*letters*times,left=Math.min(Number(m[1]),line-wide);assert(left+wide<=line+.01,`${n.textContent} at ${times}x`);if(times===1)assert.equal(left,Number(m[1]),'as drawn it stands at its place')
      if(pad)assert(gothicWidth(n.textContent,letters*times,.01)+pad<=wide+2*times,`${n.textContent}: its words in the width kept for it`)}
  }
  assert(Number(held(last)[1])+gothicWidth(last.textContent,30,.01)+12>line+16,'in pixels the last plate, twice as large, left the page')
  assert.deepEqual([p.$('tbLine').hidden,p.$('tbLine').getAttribute('aria-hidden'),/^\d+px$/.test(p.$('tbLine').style.height)],[false,'true',true],'the drawing is for the eye and has its height before anything stands on it')
  assert.equal(p.$('tbAlt').textContent,'Tiebreak guesses: DJS 45, Thaddeus 41, JC 51, D.C. 66. First place guessed 47. The total so far is 44.')
  assert.deepEqual([p.$('standEntries').hidden,p.seen('standEntriesFact'),p.$('standWait').hidden],[false,'5 entries',true])
  // Its states.
  p.tell(sceneOf(week({...chase,games:PRE})));assert.deepEqual([p.row('stand-whatif'),p.$('tbMarks').children.some(n=>n.dataset.key==='total'),p.$('tbAlt').textContent],['What if? Pick winners for the 4 games still open and see where your four land',false,'Tiebreak guesses: D.C. 66, JC 51, DJS 45, Thaddeus 41.'])
  p.tell(sceneOf(week({...chase,games:FINAL})));assert.deepEqual([p.row('stand-whatif'),p.$('tbMarks').children.find(n=>n.dataset.key==='total').textContent,p.$('tbMarks').children.find(n=>n.dataset.key==='total').className],['What if? Every game is over','Final 44','sc-tb-total sc-tag is-final'])
  p.tell(sceneOf(week({...chase,games:game(3,{state:'void'})})));assert.deepEqual([p.$('tbLine').hidden,p.seen('tbSays'),p.$('tbAlt').textContent],[true,'JAX–TEN was called off, so there is no tiebreak this week. Entries level on wins share their place.',''])
  p.tell(sceneOf(week({...chase,stamp:iso(NOW-90000),fed:false})));assert.equal(p.row('stand-whatif'),'What if? Not offered right now')
  p.tell(sceneOf(week({published:false})));assert.deepEqual([p.$('standWait').hidden,p.seen('standWait'),p.$('standEntries').hidden,p.$('tbLine').hidden,p.$('standFour').children.length],[false,'The whole pool’s picks are not published for this week, so there are no places in the pool to show.',true,false,4])
  // The four's own guesses are published without the pool's: they stand on the line, with the total and without a first place.
  assert.deepEqual([p.$('tbAlt').textContent,p.$('tbMarks').children.filter(n=>/plate|lead|total/.test(n.className)).map(n=>n.textContent)],['Tiebreak guesses: D.C. 66, DJS 45, JC 51, Thaddeus 41. The total so far is 44.',['Thaddeus 41','DJS 45','JC 51','D.C. 66','44 so far']])
  assert.deepEqual([whatIfSub(null),entriesFact(null),tiebreakAlt(null)],['','',''])
  assert.equal(entriesFact({field:{size:264,withPicks:262}}),'264 entries · 262 with picks');assert.equal(whatIfSub(sceneOf(week({...chase,games:[GAMES[0],GAMES[1],{...GAMES[2],state:'final'},GAMES[3]]}))),'Pick the last winner and see where your four land')
})
test('More: every row is there and says its fact; This week’s sheet says what was published and when',async()=>{
  const p=await page('more');p.tell(sceneOf(week(chase)))
  const rows=p.panel('more').querySelectorAll('.sc-row').filter(r=>!r.hidden).map(r=>[r.tag,r.dataset.viewTarget||r.getAttribute('href')||'customize',r.seen])
  assert.deepEqual(rows,[['a','season','Season record Your four over the whole season'],['a','whatif','What if? Pick the last two winners'],['a','compare','Compare entries Set any entry beside your four'],['a','report','Field Report How the whole pool picked and is spread'],['a','survivor','Survivor archive Over for your group'],
    ['a','alerts','Pool alerts Week 13 picks came out Dec 3, 9:00 AM'],['a','alerts','Phone alerts How to get them on your phone'],['button','customize','Customize Home Choose what Home shows, and in what order'],['a','share','Share a picture Standings, results or the week as a card'],['a','how','How it works Places, the tiebreak and what counts'],
    ['a','rules','Rules and rulings None this week'],['a','sheet','This week’s sheet Revision 1, published Dec 3, 2026'],['a','admin/','Admin']])
  // Install is a row only once the browser offers it; the appearance is chosen in place.
  const install=p.panel('more').querySelector('[data-install-app]');assert.deepEqual([install.tag,install.hidden],['button',true])
  assert.deepEqual(p.panel('more').querySelectorAll('[data-theme-choice]').map(b=>[b.dataset.themeChoice,b.getAttribute('aria-pressed'),b.textContent]),[['system','true','System'],['light','false','Light'],['dark','false','Dark']])
  assert.equal(p.seen('moreAbout'),'Pool Center follows four entries in a pool of 5. Nobody signs in or picks here. Scores from ESPN.')
  assert.deepEqual([aboutLine(null),sheetSub(null),sheetFacts(null)],['Pool Center follows a few entries in a pool. Nobody signs in or picks here. Scores from ESPN.','',[]])
  // The sheet.
  p.go('sheet');assert.equal(p.$('sheetWait').hidden,true)
  assert.deepEqual(p.$('sheetFacts').children.map(d=>d.children.map(c=>c.seen)),[['Week','2026, Week 13'],['Revision','1'],['Published','Dec 3, 2026, 9:00 AM'],['Entries','5'],['Games','4'],['Tiebreak game','JAX at TEN']])
  assert.deepEqual(p.$('sheetGames').children.map(tr=>tr.children.map(c=>[c.tag,c.seen])),[[['td','1'],['th','DET at CHI'],['td','Final']],[['td','2'],['th','DAL at NYG'],['td','Final']],[['td','3'],['th','HOU at IND'],['td','On now']],[['td','4'],['th','JAX at TEN · tiebreak game'],['td','On now']]])
  assert.deepEqual(sheetFacts(sceneOf(week({published:false}))).find(f=>f[0]==='Entries'),['Entries','Only your four were published']);assert.deepEqual(['soon','held','void','stopped','tie'].map(state=>gameWord({state,when:'Sun 1:00 PM',word:'On hold'})),['Sun 1:00 PM','On hold','On hold','On hold','Final, tied'])
  // "Revision" is said on the sheet's row and screen, and nowhere else the foundation writes.
  for(const view of ['home','standings']){p.go(view);assert.doesNotMatch(p.panel(view).seen,/revision/i)}
})
test('nothing a screen writes is markup: every word goes in as text, and a name with markup in it stays a name',async()=>{
  for(const file of ['parts.js','shell.js','screen-home.js','screen-standings.js','screen-more.js','field-board.js','scene.js'])assert.doesNotMatch(read(file),/innerHTML|insertAdjacentHTML|outerHTML|document\.write/,file)
  const p=await page('home');p.tell(sceneOf(week({field:0,others:[{name:'field-0001',picks:['DET','NYG','HOU','TEN'],guess:47}],four:{'<img src=x onerror=1>':['DET','NYG','IND','JAX',45],B:['CHI','DAL','HOU','TEN',40]}})))
  assert.equal(p.$('homeFour').children[1].children[0].textContent,'<img src=x onerror=1>');assert.equal(p.doc.querySelectorAll('img').length,0)
})

// ---- What the layout review found, held as rules. Nobody here can see a browser, so each is the arithmetic of the sheet:
// widths from the typefaces' own tables (parts.js), sizes from screens.css, at the widths the owner's phone can report.
const sheet=read('screens.css'),systemSheet=read('pool-center.css')
const ruleOf=(css,selector)=>{const at=css.indexOf('\n'+selector+'{');assert(at>=0,selector);return css.slice(at+selector.length+2,css.indexOf('}',at))}
test('a record or a score in a sentence is never broken at its dash; one that stands alone, a name for a screen reader and the scene\'s own words are as they were',async()=>{
  const {el,set,attr,written}=await import('./parts.js'),J='\u2060'
  // The page's text: a joiner after the dash of every record and score, and nowhere else.
  assert.equal(written('If IND and JAX both come back, D.C. and DJS are tied for 1st at 13–1.'),`If IND and JAX both come back, D.C. and DJS are tied for 1st at 13–${J}1.`)
  assert.equal(written('Final. DEN won 27–20.'),`Final. DEN won 27–${J}20.`);assert.equal(written('Finals 11–1 · '),`Finals 11–${J}1 · `);assert.equal(written('JC leads your four, 117–51'),`JC leads your four, 117–${J}51`)
  assert.equal(written('Level on wins? The closest guess at the JAX–TEN total goes ahead.'),'Level on wins? The closest guess at the JAX–TEN total goes ahead.','two teams are two words')
  assert.equal(written('Scores check themselves every 10 seconds.'),'Scores check themselves every 10 seconds.');assert.equal(written(null),'');assert.equal(written(14),'14')
  // Alone in its place it is what a check of the page reads and compares, and it has its own room: nothing is added.
  for(const alone of ['13–1','0–0','117–51'])assert.equal(written(alone),alone)
  // Written by el() and set(), and only when it changed: the same sentence again does no work.
  const p=await page('home'),node=el('p',null,'D.C. is 1st at 11–2.');assert.equal(node.textContent,`D.C. is 1st at 11–${J}2.`);assert.equal(node.seen,'D.C. is 1st at 11–2.')
  set(node,'DJS is 1st at 12–2.');assert.equal(node.textContent,`DJS is 1st at 12–${J}2.`);const work=p.doc.work;set(node,'DJS is 1st at 12–2.');assert.equal(p.doc.work,work)
  set(node,'12–2');assert.equal(node.textContent,'12–2')
  // A name for a screen reader is never given one.
  attr(node,'aria-label','DJS, 1st at 12–2');assert.equal(node.getAttribute('aria-label'),'DJS, 1st at 12–2')
  // On the page: Home's sentences hold it, the records at the right of Your four do not, and no attribute anywhere does.
  p.tell(sceneOf(week()))
  const texts=[],walk=n=>{if(n.children.length)n.children.forEach(walk);else if(n.text)texts.push(n.text);for(const [k,v] of n.attrs)assert.doesNotMatch(v,/\u2060/,k)};walk(p.doc.documentElement)
  const broken=texts.filter(t=>/\d–\d/.test(t)&&!/^\d+–\d+$/.test(t)),alone=texts.filter(t=>/^\d+–\d+$/.test(t))
  assert(texts.some(t=>/\d–\u2060\d/.test(t))&&alone.length>=4,'the week on screen has both');assert.deepEqual(broken,[],'a record in a sentence without the joiner')
})

test('a long first name is whole on its plate in Your four, on Home, Standings, What if and Season, at every width, and the places still stand under each other',async()=>{
  const {gothicWidth,nameNeeds,inEm}=await import('./parts.js'),LONG=['Bartholomew','Christopher','Wilhelmina','Maximilian']
  // The rules: the name's column is 92px as drawn, 76px under 400px, or what the list says its names need where that is more.
  // The plate may fill it but for what parts it from the place. The room is said in the row's own letters, 15px.
  assert.equal(ruleOf(sheet,'.sc-fours>.sc-four'),'grid-template-columns:max(92px,var(--sc-name,0px)) minmax(0,1fr) auto;font-size:15px');assert.match(ruleOf(sheet,'.sc-four>.sc-plate'),/^justify-self:start;max-width:calc\(100% - 8px\);height:26px;font-size:18px;/)
  assert.match(ruleOf(sheet,'.sc-plate'),/;overflow:hidden;[^}]*font:400 17px\/1 var\(--pc-display\);letter-spacing:\.01em;/,'a plate that is too narrow cuts its name, so none may be')
  const column=(narrow,said)=>Math.max(narrow?76:92,parseFloat(said||0)*15),most=(narrow,said)=>column(narrow,said)-(narrow?6:8),plate=(name,letters=18)=>gothicWidth(name,letters,.01)+12
  // As it was: 84px, and 70px on a small phone. BARTHOLOMEW needs 88.8px, so it was cut at every width; the other three under 400px.
  assert.deepEqual(LONG.map(n=>[n,Math.round(plate(n)*10)/10,plate(n)>84,plate(n)>70]),[['Bartholomew',88.8,true,true],['Christopher',81.1,false,true],['Wilhelmina',76,false,true],['Maximilian',74.5,false,true]])
  // The four's own names say less than the column as drawn, so their rows stand exactly as they did.
  const p=await page('home');p.tell(sceneOf(week(chase)));const own=p.$('homeFour').style.getPropertyValue('--sc-name')
  assert.equal(own,'4.9334em');assert.deepEqual([column(false,own),column(true,own),most(false,own),most(true,own)],[92,76,84,70])
  // Four long names: every list of the four says the same room, each plate is whole in it at both sizes of phone, and the
  // place beside it keeps its line at 320px (NO PLACE YET, the longest, is 98px; the widest thing at the right, "13 games left", 90px).
  const four=Object.fromEntries(LONG.map((n,i)=>[n,Object.values(FOUR)[i]])),scene=sceneOf(week({...chase,four})),needs=nameNeeds(LONG)
  assert.equal(needs,97);assert.equal(inEm(needs,15),'6.4667em')
  const lists=[],home=await page('home');home.tell(scene);lists.push(home.$('homeFour'))
  const st=await page('standings');st.tell(scene);lists.push(st.$('standFour'))
  const wi=await page('whatif');wi.tell(scene);wi.$('whatifGames').querySelectorAll('button')[0].click();assert.equal(wi.$('whatifResult').hidden,false);lists.push(wi.$('whatifFour'))
  const season=await import('./test-support/season-fixture.mjs')
  const se=await page('season',{summary:season.summaryOf(season.BY,{names:LONG})});se.tell(scene);lists.push(se.$('seasonFour'))
  for(const box of lists){
    const said=box.style.getPropertyValue('--sc-name'),names=box.children.filter(r=>!r.className.includes('is-lead')).map(r=>r.children[0].textContent)
    assert.equal(said,'6.4667em',box.id);assert.deepEqual([...names].sort(),[...LONG].sort(),box.id+' writes the names whole')
    for(const narrow of [true,false])for(const name of names)assert(plate(name)<=most(narrow,said),`${box.id}: ${name} needs ${plate(name).toFixed(1)}px and has ${most(narrow,said)}px`)
    assert(288-column(true,said)-90>=98,'the place keeps its line on the narrowest phone')
    // With only the letters doubled the room doubles with them, and the name, twice as large with the same 12px, is whole.
    for(const name of names)assert(plate(name,36)<=parseFloat(said)*30-8,`${name} at twice the letters`)
  }
  // In pixels the column did not grow: THADDEUS at twice the letters needs 118px and had 84px.
  assert(plate('Thaddeus',36)>84&&plate('Thaddeus',36)<=parseFloat(own)*30-8)
  // The tour's small plates: as wide as THADDEUS, or as their own name where that is wider (MARGARET is 53.1px).
  assert.equal(ruleOf(sheet,'.sc-tour-row .sc-plate'),'min-width:52px');assert.match(ruleOf(sheet,'.sc-tour-grid'),/^display:grid;grid-template-columns:minmax\(52px,max-content\) repeat\(4,14px\);/)
  const small=name=>gothicWidth(name,14,.01)+10;assert(small('Thaddeus')<=52&&small('Margaret')>52&&small('Mohammed')>52)
  assert.doesNotMatch(sheet,/\.sc-plate\{[^}]*(?<![-\w])(?:max-)?width:\d+px/,'no plate has a width in pixels that its name could be wider than')
})

test('at 320, 340 and 360px the longest words of a row or a column have their room: none runs into the next, and none is broken in the middle',async()=>{
  // Measured in the typefaces the page ships (test-support/font-width.mjs reads the font files), in the sizes, weights and
  // letter-spacing the stylesheet gives. The page has 16px at each side. Each case says what it holds and how much is over.
  const {face}=await import('./test-support/font-width.mjs'),{gothicWidth}=await import('./parts.js'),sans=face('public-sans'),gothic=face('league-gothic')
  const text=(t,size,weight=500,spacing=0,upper=false)=>sans.width(t,size,{weight,spacing,upper}),display=(t,size,spacing=0)=>gothic.width(String(t).toUpperCase(),size,{spacing})
  const spare=[],fits=(what,needs,has,least=1)=>{spare.push(`${what}: ${needs.toFixed(1)} in ${has.toFixed(1)}`);assert(has-needs>=least,`${what}: ${needs.toFixed(1)}px in ${has.toFixed(1)}px`)}
  // The widths parts.js lays plates out with are the typeface's own, and so are the few screen-whatif.js keeps of the text face.
  for(const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,–-\'&·')assert.equal(Math.round(gothicWidth(c,1000)),gothic.units(c),'League Gothic '+c)
  assert.deepEqual(['0','t','i','e','d','n','r','h'].map(c=>sans.units(c,600)),[630,404,258,572,603,586,402,585]);assert(Math.abs(text('Remaining',11,700,.06,true)-71)<.1,'as the browser run of 30 December 2026 measured it')
  const CODES=['WAS','NYG','MIN','JAX','NE','TB'],TAGS=['Being played','Wed 12:30 PM','Sun 10:25 PM','Not checked','Last known','Final, tied','End of 3rd','Postponed','Suspended']
  assert.match(ruleOf(sheet,'.sc-tag'),/padding:0 5px;[^}]*font:700 11px\/1 var\(--pc-text\);letter-spacing:\.06em;text-transform:uppercase;white-space:nowrap$/)
  assert.match(ruleOf(sheet,'.sc-game-top'),/^display:grid;grid-template-columns:auto auto minmax\(0,1fr\) auto auto;align-items:baseline;column-gap:10px;/)
  const tag=t=>text(t,11,700,.06,true)+10
  for(const width of [320,340,360]){
    const page=width-32,at=`at ${width}px`
    // A game on Home, and on Games (larger from 360px): two teams, two scores of two figures, and the tag between them.
    for(const [teamMin,team,score,where] of [[44,30,40,'Home'],...(width>=360?[[52,34,52,'Games']]:[])]){
      const side=Math.max(teamMin,...CODES.map(c=>display(c,team,.01))),room=page-4*10-2*side-2*display('00',score)
      for(const t of TAGS)fits(`${where} ${at}: the tag ${t.toUpperCase()} between two scores`,tag(t),room)
      assert.equal(side,teamMin,'no team is wider than its column')
    }
    // A final on Games: the four marks keep 36px each, the teams 40px each, and each score what is left, never under 26px.
    const score=(page-4*36-8-2*40)/2;fits(`Games ${at}: a final's score of three figures`,display('100',21,.01),score);assert(score>=26&&score<=56)
    // A game to come on Games: the two teams and, at the right, when it starts and how the pool leans.
    fits(`Games ${at}: WAS at MIN beside the longest fact`,display('WAS',21,.01)+7+text('at',12)+7+display('MIN',21,.01),page-8-10-text('Wed 12:30 PM · WAS 100%',12,600))
    // Picks: the game's column is what the four picks and the last column leave. TIEBREAK at the foot is one word; a word
    // that does not fit is broken in the middle there (overflow-wrap:anywhere), so it has to fit.
    const pick=width<350?40:width<370?44:Math.max(40,Math.min((width-210)/4,50)),game=page-4*pick-66,spacing=width<350?0:.03
    for(const word of ['TIEBREAK','GUESS','RIGHT'])fits(`Picks ${at}: ${word} at the foot`,text(word,11,700,spacing),game-4,2)
    fits(`Picks ${at}: "most picked" over the last column`,text('most picked',11,500),66-1);fits(`Picks ${at}: a record over a pick's column`,text('13–1',12,700),pick)
    fits(`Picks ${at}: a pick and its mark`,display('WAS',18,.01)+2+12,pick);fits(`Picks ${at}: a side of a game`,27+display('48',18,.01),55)
    fits(`Picks ${at}: the switch's longer side`,display('Where they differ 14',16,.03)+12,(page-1)/2)
    // What if with many games: two switches to a row, two sides to a switch.
    fits(`What if ${at}: a side with its score`,display('WAS 48',18,.03)+8,(page-8)/4)
    // Your four: the place keeps one line beside the widest thing at the right.
    fits(`Your four ${at}: NO PLACE YET beside "level on wins"`,display('No place yet',25,.01),page-76-(text('level on wins',12)+10))
    // A section's head: the heading and its fact on one line where the fact is the longest there is.
    for(const [head,fact] of [['Who to root for','next: Wed 12:30 PM'],['All four endings','tap one to pick it'],['Every entry','1500 entries · 1498 with picks']])fits(`${at}: ${head} and "${fact}"`,display(head,24,.015)+12+text(fact,12),page)
    // The head of the page.
    fits(`${at}: POOL CENTER and WEEK 18`,11+display('Pool Center',27,.015)+12+10+display('Week 18',20,.02)+7+8,page)
    // Survivor's chart with ten bars (the group's archive): START in bold capitals is wider than its bar, and stops short of W1.
    const bar=page/10;fits(`Survivor ${at}: START beside W1`,bar/2+text('START',11,700)/2,bar+(bar-text('W1',11,600))/2)
  }
  // Under 350px the word at the foot of Picks had a fifth of a pixel: it has room now.
  assert.equal(ruleOf(sheet,'.pk-sum th').match(/letter-spacing:([.\d]+)em/)[1],'.03');assert(sheet.includes('\n@media(max-width:349px){.pk-sum th{letter-spacing:0}}\n'))
  const was=58-text('TIEBREAK',11,700,.03),now=58-text('TIEBREAK',11,700,0);assert(was>0&&was<.25&&now>2.5,`${was.toFixed(2)}px before, ${now.toFixed(2)}px now`)
  assert(spare.length>80)
})

test('layout: a section head keeps its heading on one line, a game keeps its scores in a column, Your four keeps its line, and text has the weight of the pictures',async()=>{
  const {gothicWidth,plateWidth}=await import('./parts.js')
  // Running text is 500, as every sentence of the approved pictures is drawn.
  assert.match(ruleOf(systemSheet,'body'),/;font-size:15px;font-weight:500;line-height:1\.45;/)
  // A heading never shrinks or breaks; the quiet fact beside it is what wraps.
  assert.match(ruleOf(sheet,'.sc-sec-head :is(h1,h2)'),/^flex:0 0 auto;max-width:100%;margin:0;font:400 24px\/1\.1 /);assert.match(ruleOf(sheet,'.sc-fact'),/^flex:0 1 auto;min-width:0;/)
  assert.equal(/\.sc-page-head/.test(sheet+html),false,'a rule for a head no page has is gone')
  // Scores line up from one game to the next: each team stands in a column as wide as the widest code (WAS, WSH), at both sizes.
  const widest=size=>Math.max(...['WAS','WSH','MIN','NYG','HOU'].map(code=>gothicWidth(code,size,.01)))
  assert.match(ruleOf(sheet,'.sc-team'),/^min-width:44px;font:400 30px\/1 /);assert(widest(30)<=44,String(widest(30)));assert.match(sheet,/\n  \.sc-game\.is-big \.sc-team\{min-width:52px;font-size:34px\}\n/);assert(widest(34)<=52)
  assert.equal(ruleOf(sheet,'.sc-game-top>.sc-team:last-child'),'text-align:right')
  // Your four on a small phone: the longest plate (THADDEUS at 18px) fits the narrower name column.
  assert.match(sheet,/\n@media\(max-width:399px\)\{\.sc-four,\.sc-fours>\.sc-four\{grid-template-columns:max\(76px,var\(--sc-name,0px\)\) minmax\(0,1fr\) auto\}\.sc-four>\.sc-plate\{max-width:calc\(100% - 6px\)\}\}\n/);assert(plateWidth('Thaddeus',18,6)<=76-6)
  // The tiebreak line cuts nothing: a label at an end may reach into the gutter.
  assert.doesNotMatch(ruleOf(sheet,'.sc-tb'),/overflow/)
  // Field Report: a column's heading stands over its numbers. Season: every plate starts 6px after its line.
  assert.match(sheet,/\n\.sc-grain td,\.sc-if-table td,\.sc-grain thead th:not\(:first-child\),\.sc-if-table thead th:not\(:first-child\)\{padding-left:10px;text-align:right\}\n/)
  assert.match(ruleOf(sheet,'.se-ends .sc-plate'),/^position:absolute;left:6px;/);assert.match(read('screen-season.js'),/gutter:Math\.max\(\.\.\.ends\.map\(e=>e\.width\)\)\+6,/,'and the gutter has those 6px')
  // What if: with a few games the line of what is picked stands after the switches; with many it stays in sight where it is.
  assert.equal(ruleOf(sheet,'#whatifBody'),'display:flex;flex-direction:column');assert.equal(ruleOf(sheet,'.wi-bar:not(.is-sticky)'),'order:2;margin:0;border-top:0')
  // Loading: Your four has its room (a 47px head, the gold line of 44px and four rows of 60px) on Home and on Standings.
  assert.equal(ruleOf(sheet,'body[data-pool-state="loading"] [data-dash-section="four"]'),'min-height:'+(3+44+44+4*60)+'px');assert.equal(ruleOf(sheet,'body[data-pool-state="loading"] #standFour:empty'),'display:block;min-height:'+(44+4*60)+'px')
  assert.match(ruleOf(sheet,'.sc-four'),/;min-height:60px;/);assert.match(ruleOf(sheet,'.sc-four.is-lead'),/^min-height:44px;/)
})
test('layout: the low findings: the base rules are the screens\' own, sheets come up from the foot, sixteen squares keep the count beside them, and a wide window keeps its parts together',()=>{
  // The four rules of the old sheets the new look stands on are in screens.css itself.
  for(const rule of ['[hidden]{display:none!important}','*{box-sizing:border-box}','button,select{font:inherit}','.bottom-nav{position:fixed;bottom:0;z-index:50}'])assert(sheet.includes('\n'+rule+'\n'),rule)
  // Keyboard: nothing stops under the tabs, a tab's ring is inside it, the sticky line of What if clears the notch.
  assert(sheet.includes('\nhtml{scroll-padding-bottom:calc(76px + env(safe-area-inset-bottom))}\nhtml{scroll-padding-top:calc(18px + env(safe-area-inset-top))}\n.bottom-nav button:focus-visible{outline-offset:-4px!important}\n'))
  // The room over the tabs is the tabs with their rule, the edge of a field round its words (Safari brings the words of a search
  // field into sight, not its box: 16px letters in a box of 44px, on Compare, Alerts and Every entry) and the ring round it.
  const tabs=Number(/\n\.bottom-nav\{left:0;[^}]*height:calc\((\d+)px \+ env\(safe-area-inset-bottom\)\)/.exec(readFileSync(new URL('./pool-center.css',import.meta.url),'utf8'))[1]),raceSheet=readFileSync(new URL('./field-board.css',import.meta.url),'utf8')
  for(const [css,field] of[[sheet,'.cp-input'],[sheet,'.pa-input'],[raceSheet,'.ff-tools :is(input,select)']]){const rule=ruleOf(css,field);assert.match(rule,/min-height:44px;/,field);assert.match(rule,/font(-size)?:[^;]*\b16px/,field)}
  assert.equal(tabs+(44-16)/2+4,76,'the tabs, a field\'s edge and the ring')
  // The week menu's select is as wide as its label and its words are wider. Safari counts them as part of the page, so the label
  // cuts them off: without it every screen could be pushed 35px to the side (the browser run of 30 December 2026).
  assert.match(ruleOf(sheet,'.sc-week'),/^overflow:hidden;position:relative;/);assert.match(ruleOf(sheet,'.sc-week-select'),/^position:absolute;inset:0;width:100%;/)
  // Nothing on the page asks for room of its own at the top: the one line that stays there is cleared by its own height
  // (screen-whatif.js), and room given to a box does nothing for a button inside it.
  assert.doesNotMatch(sheet,/scroll-margin/)
  // Every sheet over the page: from the foot on a phone, and the page behind it does not scroll.
  assert(sheet.includes('\n@media(max-width:560px){\n  .sc-dialog{width:100%;max-width:100%;margin:auto 0 0;border-width:3px 0 0}\n  .sc-dialog-sheet{padding-bottom:calc(16px + env(safe-area-inset-bottom))}\n}\n'));assert(sheet.includes('\nbody:has(dialog[open]){overflow:hidden}\n'))
  assert(sheet.includes('\n@media(max-width:340px){.sc-tour-text{min-height:105px}}\n'),'five lines of 21px on the narrowest phone');assert.equal(5*14*1.5,105)
  // What's next: the squares shrink before the count leaves their side. Sixteen games at 360px: 328 - 10 - 88 for the squares.
  assert.equal(ruleOf(sheet,'.sc-squares'),'flex:0 1 auto;display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,15px);gap:4px;min-width:0');assert.match(ruleOf(sheet,'.sc-progress-count'),/^flex:none;/);assert.doesNotMatch(ruleOf(sheet,'.sc-progress'),/wrap/)
  assert((328-10-88-15*4)/16>=10,'a square of 16 is still 10px on a 360px phone');assert.equal(14*15+13*4,262,'and fourteen are the 15px squares of the picture')
  // Home, customized: the rows close a section only when one stands before them.
  assert.equal(ruleOf(sheet,'.sc-home>.sc-sec+.sc-rows'),'margin-top:-12px');assert.equal(/\.sc-home>\.sc-rows\{/.test(sheet),false)
  // Games: a game none of the four needs has no empty line. Survivor: the week menu in the new look, 16px so no phone zooms in.
  assert(sheet.includes('\n.gm-need:not(:has(>span:not([hidden]))){display:none}\n'));assert.match(ruleOf(sheet,'.sa-week .week-select'),/;border-radius:0;background-color:transparent;font:500 16px\/1\.2 var\(--pc-text\)$/);assert.equal(ruleOf(sheet,'.sa-col:first-child .sa-w'),'font-weight:700;text-transform:uppercase')
  // Wider than a phone: marks near their scores, the tabs under the column, and in the head level with the nameplate.
  assert(sheet.includes('\n@media(min-width:761px){\n  .gm-list,.pk{max-width:560px}\n}\n'));assert(systemSheet.includes('\n@media(min-width:761px) and (max-width:1023px){\n  .bottom-nav{padding-inline:calc(50% - 360px + var(--pc-gutter))}\n}\n')&&systemSheet.indexOf('.bottom-nav{padding-inline')>systemSheet.indexOf('\n.bottom-nav{left:0;'),'said after the tab bar\'s own rule, in the sheet that has the last word')
  assert.match(systemSheet,/\n  \.bottom-nav\{position:absolute;top:9px;bottom:auto;/);assert(systemSheet.includes('\n.release-notice .pa-tag{flex:0 0 auto;margin-left:0}\n'))
  // The race beside the new parts: its LIVE is the size of the status line's, its plates the colour and tracking of every plate.
  const board=read('field-board.css');assert.match(ruleOf(board,'.rt-state'),/^flex:none;padding:2\.5px 5px;border:1px solid currentColor;[^}]*letter-spacing:\.06em;/);assert.equal(2*2.5+11+2,18)
  assert.match(ruleOf(board,'.rt-tag>b'),/;color:var\(--pc-bg,Canvas\);font:400 20px\/1 var\(--pc-display,inherit\);letter-spacing:\.01em;/)
})
test('the tiebreak drawing keeps its height while the week is played: the room for the gold tag is there from the first score to the last, a row once needed is kept, and before the first score and after the last nothing is left empty',async()=>{
  const {tiebreakLine}=await import('./scene.js'),{lineRoom,ROW,LEAD_ROOM}=await import('./screen-standings.js'),{plateWidth}=await import('./parts.js')
  // One numbered entry alone in first has the gold tag; three of them level have none. Same week, same games, same four.
  const first=(n,guess=47)=>({field:0,others:Array.from({length:n},(_,i)=>({name:'field-014'+i,picks:['DET','NYG','HOU','TEN'],guess}))})
  const high=(w,width)=>{const g=tiebreakLine(sceneOf(week(w)).tiebreak,{width,plateWidth:t=>plateWidth(t,15,6)});return(g.lead?LEAD_ROOM:0)+g.rows*ROW+6+46}
  // The fault, by the numbers, as the drawing was sized before: with the tag it is 26px taller, and where the tag's guess
  // widens the scale a plate goes up a row as well, 28px more. Lines of 288, 328, 358 and 379px are phones of 320 to 411px.
  assert.deepEqual([LEAD_ROOM,ROW],[26,28])
  assert.deepEqual([288,328,358,379].map(width=>high(first(1),width)-high(first(3),width)),[26,26,26,26]);assert.deepEqual([288,379].map(width=>high(first(1,95),width)-high(first(3,95),width)),[54,54])
  // The room, as a rule. Not being played: what stands on the line and no more. Being played: the tag's room always, and never fewer rows than before.
  assert.deepEqual([lineRoom({rows:1,lead:null}),lineRoom({rows:1,lead:{}}),lineRoom({rows:2,lead:null},false,3)].map(r=>r.top),[ROW+6,LEAD_ROOM+ROW+6,2*ROW+6])
  assert.deepEqual([lineRoom({rows:1,lead:null},true),lineRoom({rows:1,lead:{}},true),lineRoom({rows:1,lead:null},true,2),lineRoom({rows:3,lead:{}},true,2)].map(r=>[r.rows,r.top]),[[1,60],[1,60],[2,88],[3,116]])
  // On the page (its line is 380px): games on, three level in first, then one alone, then three again. Nothing changes height.
  const p=await page('standings'),tall=()=>p.$('tbLine').style.height,tag=()=>p.$('tbMarks').children.some(n=>n.dataset.key==='lead')
  const seen=[];for(const n of [3,1,3,1]){p.tell(sceneOf(week(first(n))));seen.push([tag(),tall()])}
  assert.deepEqual(seen,[[false,'106px'],[true,'106px'],[false,'106px'],[true,'106px']])
  // A leader whose guess is far off (95) widens the scale and puts a plate up a row: the drawing grows once, by that row, and
  // keeps it when first place is shared again, where it went from 80px to 134px and back.
  const far=[];for(const n of [3,1,3]){p.tell(sceneOf(week(first(n,95))));far.push([tag(),tall(),p.$('tbLine').getAttribute('data-rows')])}
  assert.deepEqual(far,[[false,'106px','1'],[true,'134px','2'],[false,'134px','1']])
  // The tag stands on the rows that are there, so its stem is no longer than it was.
  p.tell(sceneOf(week(first(1))));assert.equal(p.$('tbMarks').children.find(n=>n.dataset.key==='lead').style.bottom,46+6+ROW+'px')
  // Before the first score nobody leads and there is no tag to wait for; when every game is over nothing changes any more.
  // Both are as tall as what stands on them: one row of plates, and the tag only where there is one.
  p.tell(sceneOf(week({...first(3),games:PRE})));assert.deepEqual([tag(),tall()],[false,'80px'])
  p.tell(sceneOf(week({...first(3),games:FINAL})));assert.deepEqual([tag(),tall()],[false,'80px']);p.tell(sceneOf(week({...first(1),games:FINAL})));assert.deepEqual([tag(),tall()],[true,'106px'])
  // Another week starts from what it needs itself: the row kept for the last one is not carried over.
  p.tell(sceneOf(week(first(1,95))));assert.equal(tall(),'134px');p.tell(sceneOf(week({...first(3),revision:2})));assert.equal(tall(),'106px')
})
// Two faults of one kind, found in a browser: with a highest guess of 43, 48 or 53 the last number of the line stands at its very
// end, and the box around it made the page 4px wider than the screen; and at 0 to 0 the label under the line began 17px off the
// screen, so "0 so far" read "so far". The made-up weeks had a highest guess of 47 and never a total of 0. So every highest
// guess from 30 to 60 is drawn here, and totals from 0 to 100 on every phone, and each label is measured where the page and its
// stylesheet put it.
test('the tiebreak line on every phone: whatever the guesses and the total, every number and label stands on the screen, and the arrow under the line points at the total',async()=>{
  const {face}=await import('./test-support/font-width.mjs'),{gothicWidth}=await import('./parts.js'),sans=face('public-sans'),css=read('screens.css'),gutter=Number(/--pc-gutter:(\d+)px/.exec(read('pool-center.css'))[1])
  const said=(selector,prop)=>ruleOf(css,selector).split(';').find(d=>d.startsWith(prop+':')).slice(prop.length+1)
  // A length as the stylesheet or the page says it, with the label's own width (or the line's) for its 100%.
  const px=(value,of,vars={},em=0)=>Function('min','clamp',`return ${value.replace(/var\((--\w+),([^()]*)\)/g,(_,name,or)=>'('+(vars[name]??or)+')').replaceAll('calc','').replace(/([\d.]+)em/g,(_,n)=>n*em).replace(/([\d.]+)%/g,(_,n)=>n*of/100).replace(/([\d.]+)px/g,'$1')}`)(Math.min,(a,b,c)=>Math.max(a,Math.min(b,c)))
  const box=px(said('.sc-tb-tick','width'),0),half=-px(said('.sc-tb-tick','margin-left'),0),moved=/^translateX\((.*)\)$/.exec(said('.sc-tb-total','transform'))[1],arrow=said('.sc-tb-total::before','left')
  assert.equal(half,box/2,'a number is centred on its place');assert(sans.width('100',11,{weight:500})<=box,'three digits fit their box')
  const widths=new Map(),tag=(text,size)=>{const key=size+text;if(!widths.has(key))widths.set(key,sans.width(text,size,{weight:700,spacing:.06,upper:true})+10);return widths.get(key)}
  const p=await page('standings'),scenes=[],away=new Set(),drawn=p.$('tbMarks'),was={wide:0,left:0},highest=[...Array.from({length:31},(_,i)=>30+i),75,100,113]
  // Two whole weeks, before kickoff and with the tiebreak game on; the guesses and the total are then changed in what they say of the
  // tiebreak alone, which is all this drawing is made from.
  const four={A:['DET','NYG','HOU','TEN',48],B:['DET','NYG','HOU','TEN',29]},alone=[{name:'field-0147',picks:['DET','NYG','HOU','TEN'],guess:47}],[before,on]=[PRE,GAMES].map(games=>sceneOf(week({field:0,four,others:alone,games})))
  assert.deepEqual([before.tiebreak.total,before.tiebreak.lead,on.tiebreak.total,on.tiebreak.lead.guess,on.tiebreak.mine.map(m=>m.guess).sort()],[null,null,44,47,[29,48]])
  for(const [most,total] of [...highest.map(most=>[most,null]),...[48,57].flatMap(most=>[0,2,4,10,16,20,44,58,63,68,77,80,100].map(total=>[most,total])),[100,44],[113,44]]){
    const base=total===null?before:on,tb=base.tiebreak
    scenes.push([most,total,Object.create(base,{tiebreak:{value:{...tb,total,mine:tb.mine.map(m=>m.guess===48?{...m,guess:most}:m),lead:tb.lead&&{...tb.lead,guess:most}}}})])
  }
  for(const phone of [320,344,360,375,384,390,411,412,430]){
    const line=p.doc.width=phone-2*gutter
    // The numbers stand the same on every phone, so the guesses without a total are drawn on the smallest and the widest.
    for(const [most,total,scene] of scenes)if(total!==null||phone===320||phone===430){
      p.tell(scene);const marks=drawn.children,say=(n,from,to)=>{if(from< -gutter||to>line+gutter)away.add(`${phone}px, highest guess ${most}, total ${total}: "${n.textContent}" stands from ${(from+gutter).toFixed(1)} to ${(to+gutter).toFixed(1)}`)}
      assert.equal(marks.some(n=>n.dataset.key==='total'),total!==null)
      for(const n of marks){
        const kind=/sc-tb-(\w+)/.exec(n.className)[1]
        if(kind==='tick'){const at=px(n.style.left);say(n,at-half,at-half+box);was.wide=Math.max(was.wide,at+20-line-gutter)}
        else if(kind==='total'){
          const wide=tag(n.textContent,11),at=px(n.style.left),vars={'--at':n.style.getPropertyValue('--at'),'--rest':n.style.getPropertyValue('--rest')},from=at+px(moved,wide,vars)
          assert.equal(px(vars['--at']),at);assert(Math.abs(at+px(vars['--rest'])-line)<.01)
          say(n,from,from+wide);assert(Math.abs(from+px(arrow,wide,vars)-at)<.01,`${phone}px: the arrow of "${n.textContent}" points at its number`)
          if(at>wide/2&&at<line-wide/2)assert(Math.abs(from+wide/2-at)<.01,'away from the ends it is centred on its number')
          was.left=Math.max(was.left,wide/2-at-gutter)
        }else{const lead=kind==='lead',from=px(n.style.left,line,{},lead?12:15);say(n,from,from+(lead?tag(n.textContent,12):gothicWidth(n.textContent,15,.01)+12))}
      }
    }
  }
  assert.deepEqual([...away].slice(0,8),[])
  // The weeks drawn here do hold both faults: with a box of 40px, and with the label simply centred, these were off the screen.
  assert.equal(was.wide,4);assert(was.left>16&&was.left<18,String(was.left))
  // An old page beside this stylesheet does not say --at and --rest: the label is then centred, as it was.
  assert.equal(px(moved,66),-33);assert.equal(px(arrow,66),33)
})
test('Every entry: the choice of which entries to show has the page\'s own paper and a small arrow in every browser, is 44px tall with 16px letters, and its longest words are whole beside the search at 320px',async()=>{
  const board=read('field-board.css'),{face}=await import('./test-support/font-width.mjs'),sans=face('public-sans')
  // No browser's own look: Safari drew its grey paper and its own arrow under the page's colours.
  assert.equal(ruleOf(board,'.ff-tools select'),'appearance:none;-webkit-appearance:none;padding-right:28px;background-color:var(--pc-bg,Canvas);cursor:pointer')
  assert.match(ruleOf(board,'.ff-tools :is(input,select)'),/^width:100%;min-width:0;min-height:44px;padding:6px 11px;border:1px solid var\(--pc-ink,CanvasText\);border-radius:0;[^}]*font:500 16px\/1\.2 var\(--pc-text,system-ui\)$/)
  // The arrow is the one the week has in the head, in the page's ink, and a press on it reaches the choice.
  assert.equal(ruleOf(board,'.ff-tools::after'),'content:"";position:absolute;right:12px;top:50%;margin-top:-3px;border:4px solid transparent;border-top:6px solid var(--pc-ink,CanvasText);border-bottom:0;pointer-events:none')
  assert.equal(ruleOf(sheet,'.sc-week::after'),'content:"";flex:none;border:4px solid transparent;border-top:6px solid var(--pc-ink);border-bottom:0');assert(board.includes('\n.ff-tools{position:relative}\n'))
  assert(board.indexOf('\n.ff-tools select{')>board.indexOf('\n.ff-tools :is(input,select){'),'said after the rule for both fields, so its padding is the one that counts')
  // By hand at 320px: the row is 288px. The choice is as wide as its longest words (a column of max-content): the edge, 11px,
  // the words, the arrow's 28px and the edge. The arrow is 8px wide and stands 12px from the right, so the words end 9px before it.
  const words=['All entries','Following','Your four','Your entries','In first place'],source=read('field-board.js')
  assert.match(source,/const FILTERS=\['All entries','Following','','In first place'\]/);assert.match(board,/\n\.ff-tools\{display:grid;grid-template-columns:minmax\(0,1\.5fr\) minmax\(max-content,1fr\);gap:8px;/)
  const widest=Math.max(...words.map(w=>sans.width(w,16,{weight:500}))),choice=1+11+widest+28+1,search=288-8-choice
  assert(Math.abs(widest-94.1)<.1&&Math.abs(choice-135.1)<.1,'In first place: '+widest.toFixed(1)+'px, the choice '+choice.toFixed(1));assert(28+1-(12+8)===9)
  assert(search>=140,'the search keeps '+search.toFixed(1)+'px: "Find an entry" ('+sans.width('Find an entry',16,{weight:500}).toFixed(1)+'px) and its own 24px are whole in it');assert(sans.width('Find an entry',16,{weight:500})+24<=search)
})
// The head with larger letters (found by the browser run of 31 December 2026). A phone can make the letters alone larger, up
// to twice (Android's text size, Safari's text zoom): every size of letter is multiplied, and paddings, gaps and the screen are
// not. At 320px and 200% the week read "WEE": its box cuts what does not fit (it has to, see above), it was the one part of the
// head that could be made narrower, and the name kept all its room. So the head is worked out here as a browser lays out a row
// of two parts, from the rules as the stylesheet says them and the words as the shipped typeface draws them.
test('the head with larger letters: from 320 to 430px and up to twice the size the week and its triangle are whole, the head is no wider than the page, and the name gives way by whole words',async()=>{
  const {face}=await import('./test-support/font-width.mjs'),gothic=face('league-gothic'),gutter=Number(/--pc-gutter:(\d+)px/.exec(systemSheet)[1]),doc=pageFrom(html)
  const said=(selector,prop)=>ruleOf(sheet,selector).split(';').find(d=>d.startsWith(prop+':'))?.slice(prop.length+1),px=(selector,prop)=>Number(/^([\d.]+)px$/.exec(said(selector,prop))[1])
  const letters=selector=>{const [,size,line]=/^400 (\d+)px\/([\d.]+) var\(--pc-display\)$/.exec(said(selector,'font'));return{size:Number(size),line:Number(line),spacing:Number(/^([.\d]+)em$/.exec(said(selector,'letter-spacing'))[1])}}
  const nameSays=letters('.sc-name'),weekSays=letters('.sc-week-now'),wide=(words,l,times)=>gothic.width(words,l.size*times,{spacing:l.spacing,upper:true})
  for(const selector of ['.sc-name','.sc-week-now']){assert.equal(said(selector,'text-transform'),'uppercase');assert.equal(said(selector,'white-space'),'nowrap')}
  // One row: the head does not break onto a second one, so it is as tall with a wide stand-in typeface as with its own.
  assert.match(ruleOf(sheet,'.sc-head'),/^display:flex;align-items:flex-end;justify-content:space-between;gap:12px;/);assert.doesNotMatch(ruleOf(sheet,'.sc-head'),/wrap/)
  const between=px('.sc-head','gap'),bar=px('.sc-name','padding-left'),weekLeft=px('.sc-week','padding-left'),triangle=px('.sc-week','gap')+2*Number(/^content:"";flex:none;border:(\d+)px solid transparent;/.exec(ruleOf(sheet,'.sc-week::after'))[1])
  // What a part of a row may lose: nothing with flex:none; down to its padding when it cuts or says min-width:0; else not a letter.
  const yields=selector=>/(^|;)flex:none(;|$)/.test(ruleOf(sheet,selector))?0:1,floor=(selector,full,padding)=>/(^|;)(overflow:hidden|min-width:0)(;|$)/.test(ruleOf(sheet,selector))?padding:full
  const most=said('.sc-week','max-width'),longest=Array.from({length:18},(_,i)=>'Week '+(i+1)).sort((a,b)=>wide(b,weekSays,1)-wide(a,weekSays,1))[0]
  // wider: how much wider than League Gothic the letters are drawn, for the moment a stand-in typeface is shown.
  const head=(width,times,wider=1)=>{
    const page=width-2*gutter,parts=[{selector:'.sc-name',full:bar+wide('Pool Center',nameSays,times)*wider,padding:bar},{selector:'.sc-week',full:weekLeft+wide(longest,weekSays,times)*wider+triangle,padding:weekLeft}]
    for(const p of parts){p.yields=yields(p.selector);p.floor=floor(p.selector,p.full,p.padding);p.is=p.full}
    if(most)parts[1].is=Math.min(parts[1].is,page-Number(/^calc\(100% - (\d+)px\)$/.exec(most)[1]))
    // The room that is missing is taken from the parts that yield, by their size, and a part at its floor yields no more.
    for(let free=parts.filter(p=>p.yields);free.length;){
      const missing=parts[0].is+between+parts[1].is-page,weight=free.reduce((s,p)=>s+p.yields*p.full,0);if(missing<=1e-9)break
      const stuck=free.filter(p=>p.is-missing*p.yields*p.full/weight<p.floor)
      if(stuck.length){for(const p of stuck)p.is=p.floor;free=free.filter(p=>!stuck.includes(p))}else{for(const p of free)p.is-=missing*p.yields*p.full/weight;break}
    }
    return{page,name:parts[0].is,nameFull:parts[0].full,week:parts[1].is,weekFull:parts[1].full,ends:parts[0].is+between+parts[1].is}
  }
  const WIDTHS=[320,344,360,375,390,411,430],SIZES=[1,1.3,1.5,1.7,2],at=(width,times)=>`${width}px, letters at ${Math.round(times*100)}%`
  assert.equal(longest,'Week 12');assert(Math.abs(wide(longest,weekSays,1)-48.8)<.1&&Math.abs(wide('Pool Center',nameSays,1)-102)<.1,'48.8px and 102px at the sizes of the picture')
  for(const width of WIDTHS)for(const times of SIZES){
    const h=head(width,times)
    assert(h.week>=h.weekFull-.01,`${at(width,times)}: "${longest}" and its triangle need ${h.weekFull.toFixed(1)}px and have ${h.week.toFixed(1)}px`)
    assert(h.ends<=h.page+.01,`${at(width,times)}: the head ends at ${h.ends.toFixed(1)}px of ${h.page}px`)
    if(times===1)assert.deepEqual([h.name,h.week,h.ends<=h.page],[h.nameFull,h.weekFull,true],`${at(width,times)}: both are as wide as their words, as before`)
  }
  // The same while a stand-in typeface is shown, taken as twice as wide as League Gothic (Arial draws "WEEK 12" 1.84 times as
  // wide by its published widths; no such file is here to measure): the week is whole and the head is no wider than the page.
  for(const width of WIDTHS)for(const times of SIZES){const h=head(width,times,2);assert(h.week>=h.weekFull-.01&&h.ends<=h.page+.01,`${at(width,times)}, a typeface twice as wide: the week has ${h.week.toFixed(1)}px of ${h.weekFull.toFixed(1)}px and the head ends at ${h.ends.toFixed(1)}px of ${h.page}px`)}
  assert.equal(most,`calc(100% - ${between+bar}px)`,'and at the very worst the week stops where the head ends: the gap and the name\'s bar are the rest')
  // The name: its words are parts of a row that breaks, after an empty part that is one line tall. A word without room stands on
  // a line below, lines of words are 0px tall, and the row cuts off what is under its first line: so a word is whole or gone.
  const link=doc.querySelector('a.sc-name'),row=link.children[0];assert.equal(link.getAttribute('aria-label'),'Pool Center home');assert.equal(link.textContent,'Pool Center')
  assert.deepEqual([link.children.length,row.tag,row.className,row.children.map(n=>[n.tag,n.textContent])],[1,'span','sc-name-words',[['span','Pool'],['span',' Center']]])
  assert.match(ruleOf(sheet,'.sc-name'),/^position:relative;display:flex;align-items:center;min-width:0;min-height:44px;/);assert.equal(nameSays.line,1,'a line is as tall as its letters are said to be, in any typeface')
  assert.equal(ruleOf(sheet,'.sc-name-words'),'display:flex;flex-wrap:wrap;align-items:flex-start;min-width:0;overflow:hidden');assert.equal(ruleOf(sheet,'.sc-name-words::before'),'content:" ";flex:none;width:0;white-space:pre');assert.equal(ruleOf(sheet,'.sc-name-words>span'),'flex:none;height:0;white-space:pre')
  const words=row.children.map(n=>n.textContent),shown=(width,times,wider=1)=>{let room=head(width,times,wider).name-bar+.01;const stay=[];for(const word of words){const needs=wide(word,nameSays,times)*wider;if(needs>room)break;room-=needs;stay.push(word)}return stay.join('')}
  assert(Math.abs(words.reduce((s,w)=>s+wide(w,nameSays,1),0)-wide('Pool Center',nameSays,1))<1e-9,'the two words are exactly as wide as the name was')
  for(const width of WIDTHS)for(const times of SIZES){const name=shown(width,times);assert(['Pool Center','Pool'].includes(name),`${at(width,times)}: the name reads "${name}"`);if(times===1)assert.equal(name,'Pool Center')}
  assert.deepEqual(SIZES.map(times=>shown(320,times)),['Pool Center','Pool Center','Pool Center','Pool','Pool']);assert.deepEqual(SIZES.map(times=>shown(411,times)),Array(5).fill('Pool Center'))
  assert.deepEqual(WIDTHS.map(width=>shown(width,2)),['Pool','Pool','Pool','Pool','Pool Center','Pool Center','Pool Center']);assert.equal(shown(320,2,2),'','with a wide stand-in typeface at twice the size the name leaves whole, and its bar stays')
  // What can be pressed keeps its height, and the bar is the link's own, outside the row that cuts.
  for(const selector of ['.sc-name','.sc-week'])assert.equal(said(selector,'min-height'),'44px');assert.match(ruleOf(sheet,'.sc-name::before'),/^content:"";position:absolute;left:0;/)
})
