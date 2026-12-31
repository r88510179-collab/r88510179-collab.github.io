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
import {rootPlan,nextPlan,fourFact} from './screen-home.js'
import {whatIfSub,whatIfFact,standNote,entriesFact,tiebreakAlt,tiebreakPlan,cellNeeds,CELL_TEXT} from './screen-standings.js'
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
// The list of the four as it is read (parts.js, fourList). The end zone: its class, what it is (the small words over it), then
// its cells. A heading: 'head', its words, and whether it is green. A row: its class, then the name on its football, the place,
// the record, the line under the place and how far first is.
const CELLS=[0,1,3,4,2],cellsOf=r=>CELLS.map(i=>r.children[i].seen)
const fourRead=box=>box.children.map(r=>r.tag==='h3'?['head',r.seen,r.classList.contains('is-win')]:r.classList.contains('is-zone')?[r.className,r.getAttribute('data-zone'),...(r.children.length===2?r.children.map(c=>c.seen):cellsOf(r))]:[r.className,...cellsOf(r)])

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
  assert.match(engine,/function currentView\(\)\{const q=new URLSearchParams\(location\.search\)\.get\('view'\);return VALID_VIEWS\.has\(q\)\?q:'home'\}/,'an address without a view, or with one that does not exist, opens Standings as before')
})
test('ids are unique, headings come in order, and what is gone from the page is gone: the strip, the ••• menu, the old Home and the nine-column table',()=>{
  const doc=pageFrom(html),ids=doc.querySelectorAll('[id]').map(n=>n.id);assert.equal(new Set(ids).size,ids.length)
  for(const gone of ['overallLead','overallField','leaderName','homeStandings','homeGamePreview','standings','fieldSummary','sync','dot','weekLine','footerRule','raceList','dashContests'])assert.equal(doc.getElementById(gone),null,gone)
  for(const gone of ['app-menu','menu-popover','dash-toolbar','week-strip','•••','hero-stadium'])assert.equal(html.includes(gone),false,gone)
  // The screens the foundation fills: no heading level is skipped on the way down.
  for(const view of ['home','standings','more','sheet','whatif','compare','how','share','alerts','report']){
    let level=0;for(const h of doc.querySelector(`[data-view-panel="${view}"]`).querySelectorAll('h1,h2,h3,h4')){const n=Number(h.tag[1]);assert(n<=level+1,`${view}: h${n} after h${level}`);level=n}
  }
  // Standings opens on the end zone under a heading only a screen reader has; what is said once over a group of the four is a heading under it.
  assert.deepEqual(doc.querySelector('[data-view-panel="standings"]').querySelectorAll('h1,h2').map(h=>[h.tag,h.className,h.textContent]),[['h1','pc-sr','Standings'],['h2','pc-sr','First place and your four'],['h2','','Tiebreak'],['h2','','Every entry']]);assert.match(read('parts.js'),/if\(r\.head\)return el\('h3','sc-four-head'\)/)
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
  p.go('home');assert.match(p.section('four'),/^Your four Your four appear here once the week is on screen\.$/);assert.equal(p.$('homeField').children[0].hidden,true,'the field is out of the page until there is a week');assert.equal(p.$('homeWait').hidden,true)
  assert.equal(p.section('rows'),'Season Alerts Survivor Over for your group');assert.match(p.panel('home').seen,/Only final NFL results are official\. A tied NFL game is a loss for both sides\. Scores from ESPN\.$/)
})

test('Home with games on, as approved: first place in gold, your four with what final games make, the games on with who needs whom, the one sentence, what is next',async()=>{
  const p=await page('home',{summary:{status:'complete',people:[['D.C.',113,67],['JC',126,54],['DJS',120,60],['Thaddeus',120,60]].map(([name,w,l])=>({name,season:{w,l}}))}})
  p.tell(sceneOf(week(chase)))
  assert.equal(p.seen('homeFourFact'),'as it stands now');assert.equal(p.$('homeFourWait').hidden,true)
  const rows=fourRead(p.$('homeFour'))
  assert.deepEqual(rows[0],['sc-four is-zone','First place','field-0147','4–0'],'first place in the pool is in the end zone')
  assert.deepEqual(rows.slice(1),[['sc-four','DJS','2nd','2–2','Finals 2–0 · can still finish first','2 back'],['sc-four is-out','Thaddeus','3rd','2–2','Finals 1–1 · out of first','2 back'],['sc-four','JC','4th','2–2','Finals 1–1 · can still finish first','2 back'],['sc-four','D.C.','5th','2–2','Finals 2–0 · can still finish first','2 back']])
  assert.deepEqual(p.$('homeFour').querySelectorAll('.fb').map(b=>b.className),['fb','fb is-out','fb','fb'],'the one that can no longer be first is pencil')
  assert.deepEqual(p.$('homeFour').querySelectorAll('.is-win').map(n=>n.textContent),['can still finish first','can still finish first','can still finish first'],'green only for "can still finish first"')
  // The answer over the field, the four on it, the games on now and what decides: answer.test.mjs and football-field.test.mjs have
  // the rest. What if stands under it while two games can still end in four ways.
  const said=p.doc.querySelector('.fbf').seen;assert.match(said,/^D\.C\., JC and DJS can still win it\. /);for(const word of ['HOU 14 IND 10 3rd 9:12 JAX 20 TEN 24 3rd 9:12','DJS','D.C.','JC','Thaddeus'])assert(said.includes(word),word)
  assert.deepEqual([p.doc.querySelector('[data-row="home-whatif"]').hidden,p.row('home-whatif')],[false,'What if 4 ways it can end'])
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
  p.go('standings');assert.equal(p.$('standFour').children.length,7,'what it missed, when it comes into sight: the end zone, two headings and the four')
  const home=p.$('homeRoot').children[0].getAttribute('aria-label');p.tell(sceneOf(week({...chase,games:game(2,{as:21})})));assert.equal(p.$('homeRoot').children[0].getAttribute('aria-label'),home,'Home, out of sight, is left as it was')
  p.go('home');assert.equal(p.$('homeRoot').children[0].getAttribute('aria-label'),'HOU at IND, 21 to 10, being played, 3rd 9:12')
})
test('Home through a week: before kickoff, between games, over with a numbered entry first, over with one of the four first',async()=>{
  const p=await page('home')
  // Before kickoff: nobody has a place; the next games your four disagree on, short; when it starts.
  p.tell(sceneOf(week({...chase,games:PRE})))
  assert.equal(p.seen('homeFourFact'),'not started');assert.deepEqual(fourRead(p.$('homeFour')),[['sc-four is-zone','First place','',''],['sc-four','D.C.','Level','0–0','Tiebreak guess 66',''],['sc-four','JC','Level','0–0','Tiebreak guess 51',''],['sc-four','DJS','Level','0–0','Tiebreak guess 45',''],['sc-four','Thaddeus','Level','0–0','Tiebreak guess 41','']],'before kickoff the end zone is nobody\'s')
  assert.deepEqual([p.seen('homeRootFact'),p.$('homeRoot').children.map(g=>g.getAttribute('aria-label')),p.seen('homeRootSays')],['next: Thu 1:00 PM',['DET at CHI, Thu 1:00 PM'],''],'the first kickoff has one game and your four differ on it')
  assert.deepEqual(p.$('homeRoot').children[0].className,'sc-game','a game to come is not drawn as live');assert.equal(p.$('homeBest').hidden,true)
  assert.deepEqual(p.$('homeNextBar').children.map(i=>i.getAttribute('data-state')),['soon','soon','soon','soon']);assert.equal(p.seen('homeNextSays'),'All 4 games are still to come. First game: Thu 1:00 PM. A tie on wins goes to the closest guess at the JAX–TEN total.')
  assert.match(p.doc.querySelector('.fbf').seen,/^Everyone starts level\. /);assert.equal(p.doc.querySelector('[data-row="home-whatif"]').hidden,true,'with more than three games open What if is on Standings and More')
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
  assert.deepEqual(p.$('homeFour').children.map(r=>[r.className,r.getAttribute('data-zone'),r.children[0].className,r.children[1].seen]),[['sc-four is-zone is-gold','Won week 13','fb is-gold','1st'],['sc-four',null,'fb','2nd'],['sc-four',null,'fb','3rd'],['sc-four',null,'fb','4th']],'one of the four alone in first lies in the end zone as its football, and has no other row')
  assert.equal(p.$('homeFour').children[0].children[4].seen,'Finished first')
})
test('Home when something cannot be verified: old scores, a game on hold, a game called off, no pool published, an entry without picks',async()=>{
  const p=await page('home')
  // Old scores: nothing is drawn as live, the tag says the score is the last known, and no path to first is said.
  p.tell(sceneOf(week({...chase,stamp:iso(NOW-90000),fed:false})))
  assert.deepEqual([p.seen('homeFourFact'),p.seen('homeRootFact'),p.$('liveMark').hidden],['last known','last known',true])
  assert.deepEqual(p.$('homeRoot').children.map(g=>[g.className,g.getAttribute('aria-label')]),[['sc-game','HOU at IND, 14 to 10, Last known'],['sc-game','JAX at TEN, 20 to 24, Last known']])
  assert.equal(p.seen('homeRootSays'),'Scores are not current, so these are the last known and nothing is shown as live.')
  assert.deepEqual([p.seen('homeBestText'),p.$('homeBestLink').hidden,p.$('homeBest').className],['What can still happen is not said while scores are old.',true,'sc-best is-quiet'])
  assert.deepEqual([...new Set(p.$('homeFour').children.slice(1).map(r=>r.children[4].seen.split(' · ')[1]))],['not said while scores are old']);assert.deepEqual(p.$('homeNextBar').children.map(i=>i.getAttribute('data-state')),['done','done','waiting','waiting'],'and not as live in the row of squares either')
  assert.match(p.doc.querySelector('.fbf').seen,/^Scores are delayed\. .*LAST KNOWN/);assert.equal(p.doc.querySelector('[data-row="home-whatif"]').hidden,true,'nothing is offered from old scores')
  // A game on hold: shown as on hold, counted for nobody, and the reason no path is said is given.
  p.tell(sceneOf(week({...chase,games:game(2,{state:'hold'})})))
  assert.deepEqual(p.$('homeRoot').children.map(g=>[g.className,g.getAttribute('data-state'),g.querySelector('.sc-game-mid').seen,g.querySelector('.sc-game-note').seen]),[['sc-game is-live','live','3rd 9:12 tiebreak game',''],['sc-game','held','On hold','On hold: it counts for nobody yet.']])
  assert.equal(p.seen('homeBestText'),'What can still happen is not said while a game is on hold.')
  assert.equal(p.seen('homeNextSays'),'1 game is waiting and counts for nobody yet. A tie on wins goes to the closest guess at the JAX–TEN total: 44 points so far.')
  // The tiebreak game called off: no tiebreak this week, said once.
  p.tell(sceneOf(week({...chase,games:game(3,{state:'void'})})));assert.equal(p.seen('homeNextSays'),'The last game finishes the week. JAX–TEN was called off, so there is no tiebreak this week. Entries level on wins share their place.')
  assert.deepEqual(p.$('homeNextBar').children.map(i=>i.getAttribute('data-state')),['done','done','live','done'])
  // The whole pool's picks are not published: the reason stands where the field would, and the four stand among themselves as a
  // list, also where Customize Home leaves the list off (it is the only thing Home can say of them then).
  p.tell(sceneOf(week({published:false})))
  assert.deepEqual([p.$('homeWait').hidden,p.seen('homeWait')],[false,'The whole pool’s picks are not published for this week, so there are no places in the pool to show.'])
  assert.deepEqual(fourRead(p.$('homeFour')),[['sc-four','D.C.','tied 1st of 4','2–0','','2 games left'],['sc-four','DJS','tied 1st of 4','2–0','','2 games left'],['sc-four','JC','tied 3rd of 4','1–1','','2 games left'],['sc-four','Thaddeus','tied 3rd of 4','1–1','','2 games left']],'without the pool there is no end zone: nobody\'s place in the pool is known');assert.equal(p.seen('homeFourFact'),'final games only')
  assert.equal(p.$('homeRoot').children.length,2,'who needs whom does not depend on the pool');assert.equal(p.$('homeBest').hidden,true)
  // An entry without a pick in one game, and one that sent nothing.
  p.tell(sceneOf(week({...chase,four:{...FOUR,JC:['DET','DAL',null,'JAX',51],DJS:[null,null,null,null,null]}})))
  assert.equal(p.$('homeRoot').children[0].querySelector('.sc-game-note').seen,'No pick: JC.');assert.equal(p.$('homeRoot').children[1].querySelector('.sc-game-note').hidden,true)
  const djs=p.$('homeFour').children.find(r=>r.children[0].seen==='DJS');assert.deepEqual([djs.children[1].seen,djs.children[4].seen,djs.children[0].className],[djs.children[1].seen,'No picks this week','fb is-out'])
  // Scores not loaded yet: the games are listed as to come, and nothing claims more.
  p.tell(sceneOf(week({...chase,games:PRE,stamp:null,fed:false,share:{ready:false,reason:'Scores for this week are still loading.'}})));assert.deepEqual([p.seen('statusLine'),p.seen('homeFourFact')],['Getting scores…',''])
})
test('the pure plans of Home say every case in whole sentences',()=>{
  assert.deepEqual(rootPlan(null),{fact:'',headline:'',says:[],games:[],old:false});assert.deepEqual(nextPlan(null),{squares:[],count:'',says:[]});assert.equal(fourFact(null),'')
  const one=sceneOf(week({...chase,games:[GAMES[0],GAMES[1],{...GAMES[2],state:'final'},GAMES[3]]}));assert.equal(nextPlan(one).says[0],'The last game finishes the week.');assert.equal(rootPlan(one).fact,'1 game on')
  const waiting=sceneOf(week({...chase,games:[GAMES[0],GAMES[1],{...GAMES[2],state:'halted'},{...GAMES[3],state:'unverified'}]}));assert.deepEqual([rootPlan(waiting).fact,rootPlan(waiting).games.map(g=>g.state),nextPlan(waiting).says[0]],['2 games waiting',['stopped','stopped'],'2 games are waiting and count for nobody yet.'])
  const none=sceneOf(week({...chase,games:PRE,four:{A:[null,null,null,null,null]}}));assert.deepEqual(rootPlan(none).says,['None of your four has picks this week.'])
  const provisional=sceneOf(week({...chase,games:FINAL,settled:false}));assert.equal(fourFact(provisional),'last known')
  const many=Array.from({length:6},(_,i)=>({away:'A'+i,home:'H'+i,state:'soon',kickoff:'2026-12-06T18:00:00Z',tiebreak:i===5})),split=sceneOf(week({games:many,field:0,four:{A:[...many.map(g=>g.away),40],B:[...many.map(g=>g.home),44]}}))
  assert.deepEqual([rootPlan(split).games.length,rootPlan(split).says],[3,['And 3 more games at that time where your four differ. Games has them all.']],'never a wall of games on Home')
  for(const s of [one,waiting,none,provisional,split])for(const text of [...rootPlan(s).says,...nextPlan(s).says])assert.match(text,/^\S.*[.!]$/,text)
})

test('Standings with games on, as approved: first place in the end zone, the four as footballs under what they can still do, said once, the way into What if, the tiebreak as guesses side by side, and how many entries there are',async()=>{
  const p=await page('standings');p.tell(sceneOf(week(chase)))
  const box=p.$('standFour'),cells=()=>p.$('tbGuesses').children.map(c=>[c.className,...c.children.map(x=>x.textContent)].join(' | '))
  assert.equal(p.seen('standNote'),'As it stands now. Official when every game is final.')
  assert.deepEqual(fourRead(box),[['sc-four is-zone','First place','field-0147','4–0'],['head','Can still finish first',true],['sc-four','DJS','2nd','2–2','','2 back'],['sc-four','JC','4th','2–2','','2 back'],['sc-four','D.C.','5th','2–2','','2 back'],['head','Can’t reach first',false],['sc-four is-out','Thaddeus','3rd','2–2','','2 back']])
  // Each of the four is a football with its name on it; the one that can no longer be first is pencil. No line stands under a place here.
  assert.deepEqual(box.querySelectorAll('.fb').map(b=>[b.className,b.children.map(c=>c.tag).join('+'),b.children[0].getAttribute('aria-hidden'),b.textContent]),[['fb','svg+span','true','DJS'],['fb','svg+span','true','JC'],['fb','svg+span','true','D.C.'],['fb is-out','svg+span','true','Thaddeus']])
  assert.deepEqual(box.querySelectorAll('.sc-four-sub').map(n=>n.hidden),[true,true,true,true]);assert.deepEqual(box.querySelectorAll('h3').map(h=>h.className),['sc-four-head is-win','sc-four-head'])
  // What if, while a game is open: with one to three games, how many ways they can end.
  assert.deepEqual([p.$('standWhatif').hidden,p.row('stand-whatif')],[false,'What if 4 ways it can end'])
  // The tiebreak: the game's total at the right of the heading, the four's guesses in their order with how far off each is,
  // first place's guess in gold, the scene's own sentences, and one sentence for a screen reader, from which the cells are hidden.
  assert.deepEqual([p.$('standTiebreak').hidden,p.seen('tbFact'),p.$('tbGuesses').hidden,p.$('tbGuesses').getAttribute('aria-hidden'),p.$('tbGuesses').className],[false,'JAX–TEN total so far: 44',false,'true','sc-tbg is-counted'])
  assert.deepEqual(cells(),['sc-tbg-cell | DJS | 45 | 1 off','sc-tbg-cell | Thaddeus | 41 | 3 off','sc-tbg-cell | JC | 51 | 7 off','sc-tbg-cell | D.C. | 66 | 22 off','sc-tbg-cell is-gold | 1st | 47 | 3 off'])
  assert.equal(p.seen('tbSays'),'Level on wins? The closest guess at the JAX–TEN total goes ahead. DJS is 1 point off and Thaddeus is 3, so DJS is 2nd and Thaddeus 3rd on the same record.')
  assert.equal(p.$('tbAlt').textContent,'Tiebreak guesses: DJS 45, Thaddeus 41, JC 51, D.C. 66. First place guessed 47. The total so far is 44.')
  assert.deepEqual([p.$('standEntries').hidden,p.seen('standEntriesFact'),p.$('standWait').hidden,p.$('standWhy').hidden],[false,'5 entries',true,true])
  // The race is not on Standings any more, and nothing on it is placed in pixels.
  assert.deepEqual(['standRace','tbLine','tbMarks','tbStems','standFourFact'].map(id=>p.$(id)),[null,null,null,null,null]);assert.equal(p.panel('standings').querySelectorAll('canvas').length,0)
  // The same scene again is no work, and a clock that moved writes nothing here.
  const nodes=[...box.children],was=p.doc.work,first=sceneOf(week(chase));p.tell(sceneOf(week({...chase,games:game(2,{clock:'8:40 - 3rd'})})));assert.deepEqual([...box.children],nodes,'no row is made again');assert.equal(p.doc.work,was,'and nothing is written')
  for(const text of [p.panel('standings').seen])assert.doesNotMatch(text,/T-\d|\bTB\b|PENDING|ALIVE|tracked entries|swing|revision|\bfeed\b|slate|0 back|—/)
})
test('Standings in every state of a week: before kickoff, over, one of the four first, the tiebreak game called off, old scores, a sheet that cannot be checked, a game on hold, no picks, the four alone',async()=>{
  const p=await page('standings'),box=p.$('standFour'),cells=()=>p.$('tbGuesses').children.map(c=>c.children.map(x=>x.textContent).join(' ').trim())
  const said=()=>[p.seen('standNote'),p.$('standWhatif').hidden?null:p.row('stand-whatif'),p.seen('tbFact')]
  // Before kickoff: the end zone is nobody's, everybody is level, no heading, and the guesses have nothing to be off from.
  p.tell(sceneOf(week({...chase,games:PRE})))
  assert.deepEqual(fourRead(box),[['sc-four is-zone','First place','',''],['sc-four','D.C.','Level','0–0','',''],['sc-four','JC','Level','0–0','',''],['sc-four','DJS','Level','0–0','',''],['sc-four','Thaddeus','Level','0–0','','']])
  assert.deepEqual(said(),['','What if 4 games open','']);assert.deepEqual([cells(),p.$('tbGuesses').className,p.$('tbAlt').textContent],[['D.C. 66','JC 51','DJS 45','Thaddeus 41'],'sc-tbg','Tiebreak guesses: D.C. 66, JC 51, DJS 45, Thaddeus 41.'])
  assert.equal(p.seen('tbSays'),'Level on wins? The closest guess at the JAX–TEN total goes ahead. That game has not started, so there is no total yet.')
  // Over: who won the week, the four best first with nothing over them, no What if, the total as it was.
  p.tell(sceneOf(week({...chase,games:FINAL})))
  assert.deepEqual(fourRead(box),[['sc-four is-zone','Won week 13','field-0147','4–0'],['sc-four','DJS','2nd','2–2','','2 back'],['sc-four','Thaddeus','3rd','2–2','','2 back'],['sc-four','JC','4th','2–2','','2 back'],['sc-four','D.C.','5th','2–2','','2 back']])
  assert.deepEqual(said(),['',null,'JAX–TEN total: 44']);assert.deepEqual(box.querySelectorAll('.fb').map(b=>b.className),['fb','fb','fb','fb'],'when the week is over nobody is pencil: there is nothing left to be out of')
  assert.equal(p.$('tbAlt').textContent,'Tiebreak guesses: DJS 45, Thaddeus 41, JC 51, D.C. 66. First place guessed 47. The total was 44.')
  // One of the four alone in first: it lies in the end zone as its football, in gold, and has no other row; no guess is gold,
  // because first place's guess is one of the four's own.
  const ours={field:0,others:[{name:'field-0001',picks:['CHI','DAL','IND','JAX'],guess:40}]}
  p.tell(sceneOf(week({...ours,games:FINAL})))
  assert.deepEqual(fourRead(box),[['sc-four is-zone is-gold','Won week 13','DJS','1st','2–2','','in front'],['sc-four','Thaddeus','2nd','2–2','','level on wins'],['sc-four','JC','3rd','2–2','','level on wins'],['sc-four','D.C.','4th','2–2','','level on wins']])
  assert.deepEqual([box.children[0].children[0].className,cells()],['fb is-gold',['DJS 45 1 off','Thaddeus 41 3 off','JC 51 7 off','D.C. 66 22 off']])
  // The same with games on: first place is said as that, and the others stand under what they can still do.
  p.tell(sceneOf(week(ours)))
  assert.deepEqual(fourRead(box),[['sc-four is-zone is-gold','First place','DJS','1st','2–2','','in front'],['head','Can still finish first',true],['sc-four','JC','3rd','2–2','','level on wins'],['sc-four','D.C.','4th','2–2','','level on wins'],['head','Can’t reach first',false],['sc-four is-out','Thaddeus','2nd','2–2','','level on wins']])
  // The tiebreak game called off: its sentence, and no guesses.
  p.tell(sceneOf(week({...chase,games:game(3,{state:'void'})})));assert.deepEqual([p.$('tbGuesses').hidden,p.seen('tbFact'),p.seen('tbSays'),p.$('tbAlt').textContent,p.row('stand-whatif')],[true,'','JAX–TEN was called off, so there is no tiebreak this week. Entries level on wins share their place.','','What if 2 ways it can end'])
  // Old scores: said over the list with why, nothing is said of what anybody can still do, nobody is pencil, and What if is not offered.
  p.tell(sceneOf(week({...chase,stamp:iso(NOW-90000),fed:false})))
  assert.deepEqual(said(),['Last known. What can still happen is not said while scores are old.','What if Not offered right now','JAX–TEN total so far: 44']);assert.deepEqual([box.querySelectorAll('h3').length,box.querySelectorAll('.is-out').length,p.$('standWhy').hidden],[0,0,true])
  // A sheet that cannot be checked: its own words, and never "last known": the scores are current.
  // (weekly-field.js marks the model so when the scores are current and only the sheet could not be checked.)
  const unchecked=week({...chase,settled:false});unchecked.model.unchecked=true
  p.tell(sceneOf(unchecked));assert.equal(p.seen('standNote'),'This week’s sheet or its rulings could not be checked just now, so what can still happen is not said. The scores are current.');assert.deepEqual([box.querySelectorAll('h3').length,box.querySelectorAll('.is-out').length],[0,0])
  // A week that cannot be counted yet says why nobody has a place, in the words that state has always had (whole-page.test.mjs
  // opens the real page so, with the rulings and with the scores out of reach).
  assert.deepEqual([{state:'waiting',hold:'rulings unavailable'},{state:'waiting',known:false},{state:'waiting'}].map(model=>standNote({model:{...model,rows:[]}})),['Nobody has a place until the pool’s rulings can be read.','Nobody has a place until the scores can be read.','Nothing has counted yet, so nobody has a place.'])
  // A game on hold: one heading says for all four that it is not said, and a note under them says why.
  p.tell(sceneOf(week({...chase,games:game(2,{state:'hold'})})))
  assert.deepEqual(fourRead(box).filter(r=>r[0]==='head'),[['head','Not said while this is on hold',false]]);assert.deepEqual([p.seen('standWhy'),box.querySelectorAll('.is-out').length,p.row('stand-whatif')],['What can still happen is not said while a game is on hold.',0,'What if Not offered right now'])
  // An entry that sent nothing: pencil, under "Can't reach first", and it has no guess among the cells.
  p.tell(sceneOf(week({...chase,four:{...FOUR,JC:['DET','DAL',null,'JAX',51],DJS:[null,null,null,null,null]}})))
  assert.deepEqual(fourRead(box).slice(4),[['head','Can’t reach first',false],['sc-four is-out','JC','4th','1–3','','3 back'],['sc-four is-out','DJS','5th','0–4','','4 back']]);assert.deepEqual(cells(),['Thaddeus 41 3 off','D.C. 66 22 off','JC 51 7 off','1st 47 3 off'])
  // The four alone, as Week 1 was published: why there are no places in the pool, no end zone, no heading and no list of
  // entries; the four with their places among themselves, and their own guesses with the total.
  p.tell(sceneOf(week({published:false})))
  assert.deepEqual([p.$('standWait').hidden,p.seen('standWait'),p.$('standEntries').hidden],[false,'The whole pool’s picks are not published for this week, so there are no places in the pool to show.',true])
  assert.deepEqual(fourRead(box),[['sc-four','D.C.','tied 1st of 4','2–0','','2 games left'],['sc-four','DJS','tied 1st of 4','2–0','','2 games left'],['sc-four','JC','tied 3rd of 4','1–1','','2 games left'],['sc-four','Thaddeus','tied 3rd of 4','1–1','','2 games left']])
  assert.deepEqual([cells(),p.seen('tbFact'),p.$('tbAlt').textContent],[['D.C. 66 22 off','DJS 45 1 off','JC 51 7 off','Thaddeus 41 3 off'],'JAX–TEN total so far: 44','Tiebreak guesses: D.C. 66, DJS 45, JC 51, Thaddeus 41. The total so far is 44.'])
  // The pure parts, with nothing to say.
  assert.deepEqual([whatIfSub(null),whatIfFact(null),standNote(null),entriesFact(null),tiebreakAlt(null),tiebreakPlan(null)],['','','','','',null])
  assert.equal(entriesFact({field:{size:264,withPicks:262}}),'264 entries · 262 with picks');assert.equal(whatIfSub(sceneOf(week({...chase,games:[GAMES[0],GAMES[1],{...GAMES[2],state:'final'},GAMES[3]]}))),'Pick the last winner and see where your four land')
  assert.deepEqual([1,2,3,4].map(n=>whatIfFact({open:Array(n).fill(0),withheld:''})),['2 ways it can end','4 ways it can end','8 ways it can end','4 games open'])
})
test('while games are on the list of the four never gets lower: when one of them takes first place, or two headings become one, the room they had is kept under it, for this week only',async()=>{
  const p=await page('standings'),box=p.$('standFour'),kept=()=>[box.style.getPropertyValue('--sc-rows'),box.style.getPropertyValue('--sc-heads')],shape=()=>[box.children.filter(r=>r.tag!=='h3'&&!r.classList.contains('is-zone')).length,box.querySelectorAll('h3').length]
  const ours={field:0,others:[{name:'field-0001',picks:['CHI','DAL','IND','JAX'],guess:40}]}
  // Four rows under two headings; then one of the four takes first place and lies in the end zone: three rows, and one row's room is kept.
  p.tell(sceneOf(week(chase)));assert.deepEqual([shape(),kept()],[[4,2],['','']])
  p.tell(sceneOf(week(ours)));assert.deepEqual([shape(),kept()],[[3,2],['1','']])
  // A game goes on hold: one heading for all, and the second heading's room is kept too.
  p.tell(sceneOf(week({...chase,games:game(2,{state:'hold'})})));assert.deepEqual([shape(),kept()],[[4,1],['','1']])
  p.tell(sceneOf(week(chase)));assert.deepEqual([shape(),kept()],[[4,2],['','']],'and when all are back nothing is kept beside them')
  // When the week is over nothing changes any more, so no room is left empty; and another week starts with none.
  p.tell(sceneOf(week(ours)));assert.deepEqual(kept(),['1','']);p.tell(sceneOf(week({...ours,games:FINAL})));assert.deepEqual([shape(),kept()],[[3,0],['','']])
  p.tell(sceneOf(week(chase)));p.tell(sceneOf(week({...ours,revision:2})));assert.deepEqual(kept(),['',''],'the room of one sheet is not kept for the next')
  // The sheet counts the room in the rows' and headings' own heights.
  const sheet=read('screens.css');assert.match(sheet,/\n\.sc-fours\{--four-ball:5\.6em;--four-long:max\(var\(--four-ball\),var\(--sc-ball,0px\)\);--four-row:calc\(var\(--four-long\)\*\.58 \+ 21px\);--four-head:2\.4em;font-size:15px;\n  padding-bottom:calc\(var\(--sc-rows,0\)\*var\(--four-row\) \+ var\(--sc-heads,0\)\*var\(--four-head\)\)\}\n/)
  assert.match(sheet,/\n\.sc-four\{[^}]*min-height:var\(--four-row\);padding:10px 0;border-bottom:1px solid var\(--pc-hair\)\}\n/);assert.match(sheet,/\n\.sc-four-head\{[^}]*min-height:calc\(var\(--four-head\)\*15\/13\);[^}]*font:700 13px\/1\.3 var\(--pc-text\)/,'a heading is as tall as the room kept for it: the same length, said in its own letters')
})
test('More: every row is there and says its fact; This week’s sheet says what was published and when',async()=>{
  const p=await page('more');p.tell(sceneOf(week(chase)))
  const rows=p.panel('more').querySelectorAll('.sc-row').filter(r=>!r.hidden).map(r=>[r.tag,r.dataset.viewTarget||r.getAttribute('href')||'customize',r.seen])
  assert.deepEqual(rows,[['a','season','Season record Your four over the whole season'],['a','whatif','What if? Pick the last two winners'],['a','compare','Compare entries Set any entry beside your four'],['a','report','Field Report How the whole pool picked and is spread'],['a','survivor','Survivor archive Over for your group'],
    ['a','alerts','Pool alerts Week 13 picks came out Dec 3, 9:00 AM'],['a','alerts','Phone alerts How to get them on your phone'],['button','customize','Customize Home Choose what Home shows, and in what order'],['a','share','Share a picture Standings, results or the week as a card'],['a','how','How it works The field, the tiebreak and what counts'],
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

test('a name of any length is whole on its football in Your four, on Home, Standings, What if and Season, at every width; its letters are never under 11px, and the place and the record keep their line at 320px',async()=>{
  const {gothicWidth,ballNeeds,inEm,LEAST,BALL_TEXT}=await import('./parts.js'),{letters,lettering,BELLY,WIDE,LETTER}=await import('./football.js'),{face}=await import('./test-support/font-width.mjs'),sans=face('public-sans')
  const LONG=['Bartholomew','Christopher','Wilhelmina','Maximilian'],VERY=['Wolfeschlegelstein','Bartholomew','Jo','Al']
  // The rules: a ball in a list of the four is 84px long as drawn, 78px under 400px and 96px from 480px, or as long as the
  // list says its names need where that is more. All of it is said in the row's own letters, 15px, so it grows with them.
  assert.deepEqual([LEAST,BALL_TEXT],[11,15]);assert.equal(ruleOf(sheet,'.sc-four>.fb'),'--fb:var(--four-long);grid-row:1/3')
  assert.match(sheet,/\n\.sc-fours\{--four-ball:5\.6em;--four-long:max\(var\(--four-ball\),var\(--sc-ball,0px\)\);/);assert(sheet.includes('\n@media(max-width:399px){.sc-fours{--four-ball:5.2em}}\n@media(min-width:480px){.sc-fours{--four-ball:6.4em}}\n'))
  const drawn=width=>(width<400?5.2:width>=480?6.4:5.6)*15,long=(width,said)=>Math.max(drawn(width),parseFloat(said||0)*15)
  // On a ball the name is set as large as the ball allows and no larger than .172 of its length, and never wider than .6 of
  // it between its stripes, or .74 on a ball without them (football.js): so it is whole whatever its length, and what a list asks for is the length at which it is 11px.
  const size=(name,ball)=>ball*letters(name),whole=(name,ball)=>gothicWidth(name,size(name,ball),.02)<=ball*(lettering(name).plain?WIDE:BELLY)+.05
  for(const name of [...Object.keys(FOUR),...LONG,...VERY])for(const ball of [60,64,78,84,96,120,168])assert(whole(name,ball)&&letters(name)<=LETTER,`${name} on a ball of ${ball}px`)
  // The four's own names are 11px or more on the ball as drawn (THADDEUS is 14.4px on 84), so their lists ask for less than it has.
  const p=await page('home');p.tell(sceneOf(week(chase)));const own=p.$('homeFour').style.getPropertyValue('--sc-ball')
  assert.equal(own,'4.2667em');assert.deepEqual([320,412,485].map(w=>long(w,own)),[78,84,96]);for(const name of Object.keys(FOUR))assert(size(name,78)>=13,name)
  // Four long names, and four with one of eighteen letters: every list of the four says the same length, each name is whole
  // on its ball in letters of 11px or more at every size of phone, and what stands beside the ball keeps its line at 320px:
  // the longest place the pool can give (TIED 224TH), 10px, how far first is (5 back), 10px and the record.
  const season=await import('./test-support/season-fixture.mjs')
  for(const [names,needs,said] of [[LONG,73,'4.8667em'],[VERY,96,'6.4em']]){
    assert.deepEqual([ballNeeds(names),inEm(needs,15)],[needs,said])
    const four=Object.fromEntries(names.map((n,i)=>[n,Object.values(FOUR)[i]])),scene=sceneOf(week({...chase,four}))
    const lists=[],home=await page('home');home.tell(scene);lists.push(home.$('homeFour'))
    const st=await page('standings');st.tell(scene);lists.push(st.$('standFour'))
    const wi=await page('whatif');wi.tell(scene);wi.$('whatifGames').querySelectorAll('button')[0].click();assert.equal(wi.$('whatifResult').hidden,false);lists.push(wi.$('whatifFour'))
    const se=await page('season',{summary:season.summaryOf(season.BY,{names})});se.tell(scene);lists.push(se.$('seasonFour'))
    for(const box of lists){
      const balls=box.querySelectorAll('.fb');assert.equal(box.style.getPropertyValue('--sc-ball'),said,box.id);assert.deepEqual(balls.map(b=>b.textContent).sort(),[...names].sort(),box.id+' writes the names whole')
      for(const b of balls)assert.equal(b.style.getPropertyValue('--fb-l'),String(letters(b.textContent)),'each ball is told how large its own letters are')
      for(const width of [320,360,412,485])for(const name of names){const ball=long(width,said);assert(size(name,ball)>=LEAST-.01&&whole(name,ball),`${box.id}: ${name} on ${ball}px at ${width}px is ${size(name,ball).toFixed(1)}px`)}
      const beside=gothicWidth('TIED 224TH',28,.01)+10+sans.width('5 back',13,{weight:500})+10+gothicWidth('10–6',28,.01);assert(beside<=288-long(320,said)-10||names===VERY,`the place keeps its line beside a ball of ${long(320,said)}px: ${beside.toFixed(1)}px in ${288-long(320,said)-10}px`)
      // With only the letters doubled the ball is twice as long, and its name twice as large.
      for(const name of names)assert(size(name,2*long(412,said))>=2*LEAST-.01)
    }
  }
  // Beside the longest ball (118px) the place may take two lines; it is never cut, because its column is what is left and may wrap.
  assert.match(ruleOf(sheet,'.sc-four'),/grid-template-columns:auto minmax\(0,1fr\) auto auto;column-gap:10px;/);assert.doesNotMatch(ruleOf(sheet,'.sc-four-place,.sc-four-rec'),/nowrap|overflow|ellipsis/);assert.match(ruleOf(sheet,'.sc-four-name'),/overflow-wrap:anywhere$/,'and first place\'s name in the end zone goes on to a second line')
  assert.doesNotMatch(sheet,/text-overflow:ellipsis[^}]*\}\n\.sc-four|\.sc-four[^{]*\{[^}]*ellipsis/,'nothing in a row of the four is cut')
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
  const {gothicWidth}=await import('./parts.js')
  // Running text is 500, as every sentence of the approved pictures is drawn.
  assert.match(ruleOf(systemSheet,'body'),/;font-size:15px;font-weight:500;line-height:1\.45;/)
  // A heading never shrinks or breaks; the quiet fact beside it is what wraps.
  assert.match(ruleOf(sheet,'.sc-sec-head :is(h1,h2)'),/^flex:0 0 auto;max-width:100%;margin:0;font:400 24px\/1\.1 /);assert.match(ruleOf(sheet,'.sc-fact'),/^flex:0 1 auto;min-width:0;/)
  assert.equal(/\.sc-page-head/.test(sheet+html),false,'a rule for a head no page has is gone')
  // Scores line up from one game to the next: each team stands in a column as wide as the widest code (WAS, WSH), at both sizes.
  const widest=size=>Math.max(...['WAS','WSH','MIN','NYG','HOU'].map(code=>gothicWidth(code,size,.01)))
  assert.match(ruleOf(sheet,'.sc-team'),/^min-width:44px;font:400 30px\/1 /);assert(widest(30)<=44,String(widest(30)));assert.match(sheet,/\n  \.sc-game\.is-big \.sc-team\{min-width:52px;font-size:34px\}\n/);assert(widest(34)<=52)
  assert.equal(ruleOf(sheet,'.sc-game-top>.sc-team:last-child'),'text-align:right')
  // Your four on a small phone: the ball is 78px long, and THADDEUS is whole on it in letters of 13px (football.test: the name fills .6 of a ball at most).
  assert(sheet.includes('\n@media(max-width:399px){.sc-fours{--four-ball:5.2em}}\n'));assert(gothicWidth('Thaddeus',78*.172,.02)<=78*.6&&78*.172>=13)
  // Field Report: a column's heading stands over its numbers. Season: every name at a line's end starts 6px after its line.
  assert.match(sheet,/\n\.sc-grain td,\.sc-if-table td,\.sc-grain thead th:not\(:first-child\),\.sc-if-table thead th:not\(:first-child\)\{padding-left:10px;text-align:right\}\n/)
  assert.match(ruleOf(sheet,'.se-ends .fb-mark'),/^position:absolute;left:6px;/);assert.match(read('screen-season.js'),/gutter:Math\.max\(\.\.\.ends\.map\(e=>e\.width\)\)\+6,/,'and the gutter has those 6px')
  // What if: with a few games the line of what is picked stands after the switches; with many it stays in sight where it is.
  assert.equal(ruleOf(sheet,'#whatifBody'),'display:flex;flex-direction:column');assert.equal(ruleOf(sheet,'.wi-bar:not(.is-sticky)'),'order:2;margin:0;border-top:0')
  // Loading: Your four has its room on Standings, the end zone and four rows: a row is its ball (84px long at 412px, 0.58 of
  // that tall) and 21px, with its hairline; the end zone is 14px more, with its 3px rule.
  const row=84*.58+21;assert.equal(ruleOf(sheet,'body[data-pool-state="loading"] #standFour:empty'),'display:block;min-height:'+Math.round(row+14+3+4*(row+1))+'px')
  assert.match(ruleOf(sheet,'.sc-four'),/;min-height:var\(--four-row\);padding:10px 0;/);assert.match(ruleOf(sheet,'.sc-four.is-zone'),/;min-height:calc\(var\(--four-row\) \+ 14px\);[^}]*border-bottom:3px solid var\(--pc-rule\);/)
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
})
test('the tiebreak guesses on every phone: a cell is never narrower than its name, the cells go on in a second row where they do not all fit, and a total that arrives moves nothing under them',async()=>{
  const {gothicWidth,inEm}=await import('./parts.js'),{face}=await import('./test-support/font-width.mjs'),gothic=face('league-gothic')
  // The rules: the cells stand side by side and may wrap; each takes an equal share and at least its name's room, which the
  // page says in the cells' own letters (13px); the name is one line; the box cuts only the hairline before each row's first cell.
  assert.equal(ruleOf(sheet,'.sc-tbg'),'display:flex;flex-wrap:wrap;gap:12px 0;margin:2px 0 10px -10px;overflow:hidden;font-size:13px')
  assert.equal(ruleOf(sheet,'.sc-tbg-cell'),'flex:1 1 max(4.9em,var(--sc-cell,0px));min-width:0;margin-left:-1px;padding:0 10px;border-left:1px solid var(--pc-hair)')
  assert.match(ruleOf(sheet,'.sc-tbg-cell>b'),/font:400 13px\/1\.25 var\(--pc-display\);letter-spacing:\.03em;text-transform:uppercase;white-space:nowrap$/);assert.equal(CELL_TEXT,13)
  // What the page says a cell needs is its widest name in the typeface's own widths, with the 10px each side of it.
  const need=names=>cellNeeds(names.map(name=>({name})))
  for(const name of ['DJS','D.C.','JC','Thaddeus','1st','Bartholomew','Wolfeschlegelstein']){const real=gothic.width(name.toUpperCase(),13,{spacing:.03});assert(need([name])>=real+20&&need([name])<real+21.01,`${name}: ${need([name])}px for ${real.toFixed(1)}px of letters`)}
  assert.deepEqual([need(['DJS','D.C.','JC','Thaddeus','1st']),need(['Bartholomew']),need([])],[61,79,0])
  // On the page: the four and first place's guess. The box is the page's width and the 10px it reaches to the left.
  const p=await page('standings');p.tell(sceneOf(week(chase)));const box=p.$('tbGuesses');assert.equal(box.style.getPropertyValue('--sc-cell'),inEm(61,13))
  const rows=(width,cells,least)=>{const each=Math.max(4.9*13,least),per=Math.max(1,Math.min(cells,Math.floor((width+10+.01)/each)));return{per,rows:Math.ceil(cells/per),wide:(width+10)/per}}
  // Five cells: four in a row and first place's under them on phones of 320 and 340px, all five side by side from 360px.
  assert.deepEqual([288,308,328,380].map(w=>rows(w,5,61).per),[4,4,5,5]);assert.deepEqual([288,328,380].map(w=>rows(w,4,61).per),[4,4,4],'the four alone are always one row')
  for(const width of [288,308,328,380,688])for(const n of [4,5]){const r=rows(width,n,61);assert(r.wide>=61-.01,`${n} cells at ${width}: each ${r.wide.toFixed(1)}px`);assert(r.rows<=2)}
  // A long name: its cell is as wide as it needs, so fewer stand in a row and none is cut.
  const long=need(['Wolfeschlegelstein','Bartholomew','Jo','Al']);assert.equal(long,106);assert.deepEqual([rows(288,4,long).per,rows(288,4,long).rows,rows(380,4,long).per],[2,2,3])
  // With only the letters doubled the room a cell asks for doubles with them (it is said in em), and the cells take more rows.
  assert.equal(parseFloat(inEm(61,13))*26>=2*61-.01,true)
  // Before the game has a total no cell has a line for "off"; from the first score to the last every cell keeps that line,
  // so nothing under the cells moves when the total arrives or changes.
  assert.equal(ruleOf(sheet,'.sc-tbg.is-counted .sc-tbg-cell>small'),'min-height:1.35em')
  p.tell(sceneOf(week({...chase,games:PRE})));assert.equal(box.classList.contains('is-counted'),false);p.tell(sceneOf(week(chase)));assert.equal(box.classList.contains('is-counted'),true)
  const plan=tiebreakPlan(sceneOf(week(chase)));assert.deepEqual([plan.counted,plan.head,plan.cells.map(c=>[c.key,c.guess,c.off,c.gold].join())],[true,'JAX–TEN total so far: 44',['nDJS,45,1 off,false','nThaddeus,41,3 off,false','nJC,51,7 off,false','nD.C.,66,22 off,false','~first,47,3 off,true']])
  // How far off a guess is is the model's own number, never worked out on the page.
  const scene=sceneOf(week(chase));for(const c of plan.cells.slice(0,4))assert.equal(c.off,scene.model.rows.find(r=>r.name===c.name).diff+' off');assert.equal(plan.cells[4].off,scene.model.leaders[0].diff+' off')
  assert.doesNotMatch(read('screen-standings.js'),/Math\.abs|total\s*-|-\s*tb\.total/)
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
