// More's own screens (Survivor, Field Report, Rules and rulings, Alerts, This week's sheet, Share a picture) and How it works, on the page as it ships.
// The foundation build left this suite for the builder of these screens. page() is the page as it ships with the shell and
// every screen module on it (test-support/screen-page.mjs); week() and sceneOf() make a week in any state
// (test-support/scene-fixture.mjs). Read back what a visitor could read, and hold a refresh with nothing new to no work.
process.env.TZ='America/New_York'
import test from 'node:test'
import assert from 'node:assert/strict'
import {page} from './test-support/screen-page.mjs'
import {week,sceneOf,NOW,GAMES} from './test-support/scene-fixture.mjs'

const VIEWS=['survivor', 'report', 'rules', 'alerts', 'sheet', 'share', 'how']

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

// ---- What was corrected (P4).
import {correctionLine,correctionChanges,fourCorrection,CORRECTION_SLOTS} from './screen-more.js'
const answer=(p,snapshot)=>p.doc.addEventListener('poolcenter:corrections',e=>{if(e.detail?.contest==='pickem')e.detail.snapshot=typeof snapshot==='function'?snapshot():snapshot})
const fix=(o={})=>({who:'field-0112',mine:false,at:'2026-12-03T14:40:00.000Z',changes:[{index:3,away:'JAX',home:'TEN',from:'JAX',to:'TEN'}],tiebreak:null,...o})
const ready=corrections=>({ready:true,contest:'pickem',season:2026,week:13,corrections})

test('a correction is one sentence: who, when, which team is now which, and the tiebreak guess',()=>{
  assert.equal(correctionLine(fix()),'The organizer corrected field-0112 on Dec 3, 9:40 AM: JAX is now TEN.')
  assert.equal(correctionLine(fix({who:'DJS',mine:true})),'The organizer corrected DJS on Dec 3, 9:40 AM: JAX is now TEN.')
  assert.equal(correctionLine(fix({changes:[],tiebreak:{from:41,to:44}})),'The organizer corrected field-0112 on Dec 3, 9:40 AM: tiebreak guess 41 is now 44.')
  assert.equal(correctionLine(fix({tiebreak:{from:41,to:44}})),'The organizer corrected field-0112 on Dec 3, 9:40 AM: JAX is now TEN and tiebreak guess 41 is now 44.')
  assert.deepEqual(correctionChanges(fix({changes:[{index:0,away:'DET',home:'CHI',from:null,to:'CHI'},{index:1,away:'DAL',home:'NYG',from:'DAL',to:null},{index:3,away:'JAX',home:'TEN',from:'JAX',to:'TEN'}],tiebreak:{from:null,to:44}})),
    ['no pick in DET at CHI is now CHI','DAL in DAL at NYG is now no pick','JAX is now TEN','the tiebreak guess, blank before, is now 44'])
  assert.equal(correctionChanges(fix({changes:[],tiebreak:{from:41,to:null}}))[0],'tiebreak guess 41 is now blank')
  // Nothing to say is said as nothing, never as half a sentence.
  for(const c of [null,undefined,{},fix({changes:[],tiebreak:null}),fix({at:'soon'}),fix({at:null}),fix({who:null})])assert.equal(correctionLine(c),'')
  assert.equal(correctionLine(fix(),{timeZone:'America/Chicago'}),'The organizer corrected field-0112 on Dec 3, 8:40 AM: JAX is now TEN.')
})

test('the line under Your four is there only when one of the four was corrected',()=>{
  assert.equal(fourCorrection(null),'');assert.equal(fourCorrection({ready:false,reason:'x'}),'');assert.equal(fourCorrection(ready([])),'')
  assert.equal(fourCorrection(ready([fix(),fix({who:'field-0007'})])),'','a correction of somebody else is on the sheet, not under your four')
  const djs=fix({who:'DJS',mine:true})
  assert.equal(fourCorrection(ready([fix(),djs])),'The organizer corrected DJS on Dec 3, 9:40 AM: JAX is now TEN.')
  assert.equal(fourCorrection(ready([djs,fix({who:'JC',mine:true,at:'2026-12-03T13:00:00.000Z'}),fix({who:'DJS',mine:true,at:'2026-12-03T12:00:00.000Z'})])),
    'The organizer corrected DJS on Dec 3, 9:40 AM: JAX is now TEN. Your four have 2 more corrections this week.')
  assert.equal(fourCorrection(ready([djs,fix({who:'JC',mine:true,at:'2026-12-03T13:00:00.000Z'})])).endsWith('Your four have 1 more correction this week.'),true)
  assert.deepEqual(CORRECTION_SLOTS,['homeFourNote','standFourNote','picksFourNote'])
})

test('This week\u2019s sheet lists every correction, newest first as the engine gave them, and says when there are none',async()=>{
  const p=await page('sheet'),scene=sceneOf(week({games:GAMES}),{now:NOW})
  let snap=null;answer(p,()=>snap)
  p.tell(scene);assert.equal(p.$('sheetCorrections').hidden,true,'nothing is said before the engine answers for the week')
  snap={ready:false,reason:'Another week is loading.'};p.tell(sceneOf(week({games:GAMES,revision:2}),{now:NOW}));assert.equal(p.$('sheetCorrections').hidden,true)
  snap=ready([]);p.tell(sceneOf(week({games:GAMES,revision:3}),{now:NOW}))
  assert.equal(p.seen('sheetCorrections'),'What was corrected No corrections this week.')
  snap=ready([fix({who:'DJS',mine:true,at:'2026-12-04T15:00:00.000Z',changes:[],tiebreak:{from:45,to:47}}),fix()])
  const next=sceneOf(week({games:GAMES,revision:4}),{now:NOW});p.tell(next)
  assert.equal(p.seen('sheetCorrections'),'What was corrected 2 corrections The organizer corrected DJS on Dec 4, 10:00 AM: tiebreak guess 45 is now 47. The organizer corrected field-0112 on Dec 3, 9:40 AM: JAX is now TEN.')
  assert.equal(p.$('sheetCorrectionsList').tag,'ul');assert.equal(p.$('sheetCorrectionsTitle').tag,'h2')
  const before=p.doc.work;p.tell(next);assert.equal(p.doc.work,before,'the same sheet again is no work')
  p.tell(null);assert.equal(p.$('sheetCorrections').hidden,true,'and nothing while a week loads')
})

test('Home and Standings say it under Your four with the way to the sheet, and say nothing otherwise',async()=>{
  for(const [view,id] of [['home','homeFourNote'],['standings','standFourNote']]){
    const p=await page(view);let snap=ready([fix()]);answer(p,()=>snap)
    p.tell(sceneOf(week({games:GAMES}),{now:NOW}));assert.equal(p.$(id).hidden,true,`${view}: somebody else's correction is not under your four`)
    snap=ready([fix({who:'DJS',mine:true}),fix()]);const scene=sceneOf(week({games:GAMES,revision:2}),{now:NOW});p.tell(scene)
    assert.equal(p.seen(id),'The organizer corrected DJS on Dec 3, 9:40 AM: JAX is now TEN. This week\u2019s sheet')
    const link=p.$(id).querySelector('a');assert.equal(link.href,'./?view=sheet');assert.equal(link.dataset.viewTarget,'sheet')
    const before=p.doc.work;p.tell(scene);assert.equal(p.doc.work,before,`${view}: the same scene again is no work`)
    snap=ready([]);p.tell(sceneOf(week({games:GAMES,revision:3}),{now:NOW}));assert.equal(p.$(id).hidden,true,`${view}: the line goes when the correction does`);assert.equal(p.seen(id),'')
    p.tell(null);assert.equal(p.$(id).hidden,true)
  }
})

test('a slot on Picks is filled when that screen has one',async()=>{
  const p=await page('picks'),slot=p.doc.createElement('p');slot.setAttribute('id','picksFourNote');slot.hidden=true;p.panel('picks').append(slot)
  answer(p,ready([fix({who:'Thaddeus',mine:true})]));p.tell(sceneOf(week({games:GAMES}),{now:NOW}))
  assert.equal(p.seen('picksFourNote'),'The organizer corrected Thaddeus on Dec 3, 9:40 AM: JAX is now TEN. This week\u2019s sheet')
})

// Privacy: whatever a record carried, the page writes only the engine's six facts, as text. The engine's own suite
// (weekly-app.test.mjs, "What was corrected") holds the other half: a hostile record's text never reaches the answer.
test('nothing but who, the games, the guess and the time is ever written, and never as markup',async()=>{
  const POISON='<img src=x onerror=alert(1)> Re: Jordan P picks jp@example.com week3-final.xlsx'
  const p=await page('sheet');let made=0;const create=p.doc.createElement;p.doc.createElement=tag=>{made++;assert.equal(['img','script','iframe','object','embed','link','style'].includes(tag),false,`no <${tag}> is ever made`);return create(tag)}
  // An answer with more in it than the engine ever gives: the extra keys are not read.
  answer(p,ready([{...fix({who:'DJS',mine:true}),noticeSubject:POISON,sourceType:POISON,sourceWeek:POISON,entryId:POISON,note:POISON},{...fix(),subject:POISON}]))
  p.tell(sceneOf(week({games:GAMES}),{now:NOW}));p.go('home');p.go('standings');p.go('sheet')
  const all=p.doc.documentElement.textContent
  for(const word of ['onerror','Jordan','example.com','xlsx','Re:'])assert.equal(all.includes(word),false,`"${word}" is nowhere on the page`)
  assert.equal(p.doc.querySelectorAll('img').length,0);assert(made>0)
  assert.equal(p.seen('sheetCorrectionsList'),'The organizer corrected DJS on Dec 3, 9:40 AM: JAX is now TEN. The organizer corrected field-0112 on Dec 3, 9:40 AM: JAX is now TEN.')
  // A name that is markup stays text (the engine never gives one; the page would not run it if it did).
  assert.equal(correctionLine(fix({who:'<b>x</b>'})).includes('<b>x</b>'),true);const q=await page('sheet');answer(q,ready([fix({who:'<b>x</b>'})]));q.tell(sceneOf(week({games:GAMES}),{now:NOW}))
  assert.equal(q.$('sheetCorrectionsList').querySelectorAll('b').length,0,'written as text, not parsed')
})

// ---- How it works and the tour (P5).
import {readFileSync} from 'node:fs'
import {ANSWERS,TOUR,TOUR_KEY,MAIN_VIEWS,tourDue,tourFits} from './screen-how.js'
import {fieldRace} from './field-race.js'
import {scoreEntry,competitionRanks} from './public-math.js'
const src=name=>readFileSync(new URL('./'+name,import.meta.url),'utf8')
const store=(o={})=>{const m=new Map(Object.entries(o.start||{}));return{m,reads:0,writes:0,getItem(k){this.reads++;if(o.noRead)throw new Error('denied');return m.has(k)?m.get(k):null},setItem(k,v){this.writes++;if(o.noWrite)throw new Error('quota');if(!o.dropWrite)m.set(k,String(v))}}}
const withStorage=s=>Object.defineProperty(globalThis,'localStorage',{value:s,configurable:true,writable:true})
const BANNED=/T-\d|\bTB\b|PENDING|ALIVE|tracked|swing|revision|\bfeed\b|slate|0 back|\u2014/i
const answerOf=id=>ANSWERS.find(a=>a.id===id).text

test('How it works: short, plain answers under real headings, with the way back into the tour',async()=>{
  withStorage(store({start:{[TOUR_KEY]:'1'}}))
  const p=await page('how'),body=p.$('howBody'),parts=body.querySelectorAll('section.sc-answer')
  assert.deepEqual(parts.map(s=>s.querySelector('h2').textContent),['Places','Wins behind','The tiebreak','While games are on','Can still finish first','A tied NFL game','A game without a pick','A game called off or on hold','Field numbers','Where scores come from','Alerts','What is stored on this phone'])
  for(const a of ANSWERS){
    const sentences=a.text.split(/(?<=[.!?])\s+/).filter(Boolean)
    assert(sentences.length>=1&&sentences.length<=3,`${a.title}: one to three sentences, has ${sentences.length}`)
    assert.equal(BANNED.test(a.title+' '+a.text),false,`${a.title}: plain words only`);assert(a.text.length<=340,`${a.title} is short`)
  }
  assert.equal(body.seen.includes('being built'),false);assert.equal(body.querySelector('button[data-tour-open]').textContent,'Show me around again')
  assert.equal(p.panel('how').querySelectorAll('h1').length,1)
  const made=body.querySelectorAll('p').length,scene=sceneOf(week({games:GAMES}),{now:NOW});p.tell(scene);const before=p.doc.work;p.tell(scene);assert.equal(p.doc.work,before,'the same scene again is no work')
  p.tell(sceneOf(week({games:GAMES,revision:2}),{now:NOW}));p.tell(null);assert.equal(body.querySelectorAll('p').length,made);assert.equal(body.querySelectorAll('section.sc-answer')[0],parts[0],'whatever the week does, the answers are not written again')
})

test('every statement of How it works is what the code does',()=>{
  // The tiebreak: closest to the total, over or under alike; equally close share the place; no guess comes last.
  const tb=guesses=>fieldRace({entries:guesses.map((guess,id)=>({id,name:'e'+id,guess,picks:['home']})),games:[{teams:['A','B'],home:21,away:20,final:true}],designated:0,losses:true,settled:true}).rows.map(r=>[r.id,r.rank])
  assert.match(answerOf('tiebreak'),/closest to the real total comes first.*no difference whether it is over or under/)
  assert.deepEqual(tb([38,43,60]),[[1,1],[0,2],[2,3]],'41 points: 43 (over by 2) beats 38 (under by 3)')
  assert.deepEqual(tb([40,45]),[[0,1],[1,2]],'and under by 1 beats over by 4')
  assert.deepEqual(tb([39,43,50]).slice(0,2).map(x=>x[1]),[1,1],'equally close share the place')
  assert.deepEqual(tb([null,90]),[[1,1],[0,2]],'an entry without a guess comes after every entry with one')
  // Places: wins, then fewer losses; level entries share a place and the next one skips.
  const ranks=competitionRanks([{w:9,l:3},{w:9,l:3},{w:9,l:4},{w:8,l:4}]).map(r=>r.rank);assert.deepEqual(ranks,[1,1,3,4]);assert.match(answerOf('places'),/fewer losses comes first.*share a place.*skips ahead/)
  // A tied game is a loss for both sides; no pick is a loss; a game called off counts for nobody; a hold is not counted.
  const final=(winner,o={})=>({completed:true,winner,...o})
  assert.deepEqual(scoreEntry(['A'],[final(null)]),{w:0,l:1,left:0});assert.deepEqual(scoreEntry(['B'],[final(null)]),{w:0,l:1,left:0});assert.match(answerOf('tie'),/loss for both sides/)
  assert.deepEqual(scoreEntry([null],[final('A')]),{w:0,l:1,left:0});assert.match(answerOf('nopick'),/no pick counts as a loss once it has a winner/)
  assert.deepEqual(scoreEntry(['A'],[final('A',{void:true})]),{w:0,l:0,left:0});assert.deepEqual(scoreEntry(['A'],[final('A',{hold:'x'})]),{w:0,l:0,left:0});assert.match(answerOf('void'),/counts for nobody, neither as a win nor as a loss/)
  const race=games=>fieldRace({entries:[{id:0,name:'a',guess:40,picks:['home','home']},{id:1,name:'b',guess:40,picks:['away',null]},{id:2,name:'c',guess:null,picks:[null,null]}],games,designated:-1,losses:true})
  // While games are on: the side in front has the win for now; a level game counts for nobody yet; finals are kept apart.
  let rows=race([{teams:['A','B'],home:14,away:10,live:true},{teams:['C','D'],home:7,away:7,live:true}]).rows
  assert.deepEqual(rows.map(r=>[r.id,r.w,r.l,r.fixed,r.lost]),[[0,1,0,0,0],[1,0,1,0,0],[2,0,1,0,0]]);assert.match(answerOf('live'),/side in front has the win for now.*level counts for nobody yet/)
  rows=race([{teams:['A','B'],home:14,away:10,final:true},{teams:['C','D'],home:7,away:3,live:true}]).rows
  assert.deepEqual(rows.find(r=>r.id===0).fixed,1);assert.deepEqual([rows.find(r=>r.id===0).w,rows.find(r=>r.id===1).l],[2,2],'a missing pick is a loss while the game has a leader too')
  // An entry that sent in nothing is listed and never first; a voided tiebreak game leaves no tiebreak.
  const none=race([{teams:['A','B'],home:10,away:10,final:true},{teams:['C','D'],home:3,away:3,final:true}]).rows.find(r=>r.id===2);assert.equal(none.none,true);assert.equal(none.lead,false);assert.match(answerOf('nopick'),/can never be first/)
  const voided=fieldRace({entries:[{id:0,name:'a',guess:10,picks:['home','home']},{id:1,name:'b',guess:90,picks:['home','home']}],games:[{teams:['A','B'],home:14,away:10,final:true},{teams:['C','D'],void:true}],designated:1,losses:true,settled:true})
  assert.deepEqual(voided.rows.map(r=>r.rank),[1,1],'no tiebreak that week');assert.equal(voided.total,null)
  // Can still finish first: the model's own words, said as the page says them; not said while scores are old or on hold.
  assert.match(src('scene.js'),/'Can finish first':\['can still finish first','win'\]/);assert.match(src('scene.js'),/not said while scores are old/);assert.match(src('scene.js'),/not said while this is on hold/)
  assert.match(src('field-race.js'),/delayed\|\|hold\?'First undecided'/)
  // Scores: ESPN, looked for every 10 seconds while the app is open.
  const engine=src('weekly-app.js');assert.match(engine,/setInterval\(autoRefresh,10000\)/);assert.match(engine,/site\.api\.espn\.com/);assert.match(answerOf('scores'),/from ESPN.*every 10 seconds/)
  assert.match(engine,/function autoRefresh\(\)\{if\(CFG&&document\.visibilityState==='visible'/,'only while the app is open and looked at')
  // Field numbers: every entry outside the four is its number, and none is kept from one week to the next.
  assert.match(engine,/\/\^field-\[0-9\]\{3,6\}\$\//);assert.equal(/localStorage[^\n]*field-/.test(engine+src('field-board.js')+src('weekly-field.js')),false)
  // What is stored: the keys the app writes are the kinds of choice the answer names, and the tour's own mark.
  assert.match(src('index.html'),/localStorage\.getItem\("poolcenter\.theme"\)/);assert.match(src('home-dashboard.js'),/poolcenter\.home\.dashboard\.v2/);assert.match(src('pool-alerts.mjs'),/poolcenter\.alerts\.seen\.v1/)
  assert.equal(TOUR_KEY,'poolcenter.tour.v1');assert.match(answerOf('stored'),/light or dark, how Home is set up and which alerts you have seen, and that you have seen the tour/)
  assert.match(src('push-client.mjs'),/\/v1\/subscribe/);assert.match(src('push-client.mjs'),/\/v1\/unsubscribe/)
  assert.match(src('push-client.mjs'),/no names, picks or standings appear on your lock screen/)
})

test('the tour may open by itself only when the browser can remember it',()=>{
  let s=store();assert.equal(tourDue(s),true);assert.equal(s.m.get(TOUR_KEY),'1');assert.equal(tourDue(s),false,'never twice')
  assert.equal(tourDue(store({noRead:true})),false,'storage that cannot be read: no tour by itself, and no error')
  s=store({noWrite:true});assert.equal(tourDue(s),false,'storage that cannot be written: it would come back on every visit, so it does not open');assert.equal(tourDue(s),false)
  assert.equal(tourDue(store({dropWrite:true})),false,'a write that did not hold');assert.equal(tourDue(null),false)
  Object.defineProperty(globalThis,'localStorage',{get(){throw new Error('SecurityError')},configurable:true});assert.equal(tourDue(),false,'a browser that refuses storage outright');withStorage(store())
  assert.equal(tourDue(store({start:{[TOUR_KEY]:'anything'}})),false)
  const scene={};for(const view of MAIN_VIEWS)assert.equal(tourFits({scene,view}),true)
  for(const view of ['whatif','compare','season','report','rules','alerts','sheet','how','share','survivor',''])assert.equal(tourFits({scene,view}),false,`never over ${view||'an unknown view'}`)
  assert.equal(tourFits({scene:null,view:'home'}),false,'not before the week is on screen');assert.equal(tourFits({scene,view:'home',open:true}),false);assert.equal(tourFits({scene,view:'home',visible:false}),false)
})

test('the tour: four cards in a dialog, Next and Skip, a count, focus looked after, Escape, and never twice',async()=>{
  const s=store();withStorage(s)
  const p=await page('home'),tour=()=>p.$('tour'),isOpen=()=>!!tour()?.hasAttribute('open')
  assert.equal(tour(),null,'no dialog before the week is on screen');assert.equal(s.reads,0,'and storage is not read before there is something to decide')
  const opener=p.doc.querySelector('.sc-name');opener.focus()
  const scene=sceneOf(week({games:GAMES}),{now:NOW});p.tell(scene)
  assert.equal(isOpen(),true);assert.equal(tour().tag,'dialog');assert.equal(tour().getAttribute('aria-labelledby'),'tourTitle');assert.equal(s.m.get(TOUR_KEY),'1','marked as seen when it opens')
  const btn=text=>tour().querySelectorAll('button').find(b=>b.textContent===text&&!b.hidden),say=()=>[p.$('tourTitle').textContent,tour().querySelector('.sc-tour-count').textContent,tour().querySelector('.sc-tour-text').textContent]
  assert.deepEqual(say(),[TOUR[0].title,'1 of 4',TOUR[0].text]);assert.equal(p.doc.activeElement,btn('Next'),'focus starts on Next')
  assert.equal(tour().querySelector('.sc-tour-text').parentNode.getAttribute('aria-live'),'polite')
  // The drawing is the app's own parts with the four's names, hidden from screen readers, and no picture is loaded.
  const pic=tour().querySelector('.sc-tour-pic');assert.equal(pic.getAttribute('aria-hidden'),'true');assert.deepEqual(pic.querySelectorAll('.sc-plate').map(x=>x.textContent).sort(),['D.C.','DJS','JC','Thad.']);assert.equal(tour().querySelectorAll('img').length,0)
  assert.equal(/\d/.test(pic.textContent),false,'no number in a drawing could be read as a real place or score')
  const seenCards=[say()];for(let i=1;i<4;i++){btn('Next').click();seenCards.push(say())}
  assert.deepEqual(seenCards.map(c=>c[0]),TOUR.map(c=>c.title));assert.deepEqual(seenCards.map(c=>c[1]),['1 of 4','2 of 4','3 of 4','4 of 4']);assert.equal(TOUR.length,4)
  assert.equal(btn('Next'),undefined);assert.equal(btn('Skip'),undefined,'the last card has one way on');btn('Done').click()
  assert.equal(isOpen(),false);assert.equal(p.doc.activeElement,opener,'focus goes back to where it was')
  // Never twice: not on the next score check, not on another tab, not on the next visit.
  const reads=s.reads;p.tell(sceneOf(week({games:GAMES,revision:2}),{now:NOW}));p.go('standings');p.go('home');assert.equal(isOpen(),false);assert.equal(s.reads,reads,'storage is not asked again this visit')
  const again=await page('home');again.tell(scene);assert.equal(again.$('tour'),null,'the next visit has no tour')
  for(const c of TOUR){assert.equal(BANNED.test(c.title+' '+c.text),false);assert(c.text.split(/(?<=[.])\s+/).length<=2,'one or two short sentences')}
})

test('the tour: Skip and Escape close it at once; a link into a screen under a tab is never covered; How it works replays it',async()=>{
  withStorage(store())
  const scene=sceneOf(week({games:GAMES}),{now:NOW})
  let p=await page('whatif');p.tell(scene);assert.equal(p.$('tour'),null,'opened on What if: no tour over it')
  p.go('sheet');p.tell(sceneOf(week({games:GAMES,revision:2}),{now:NOW}));assert.equal(p.$('tour'),null)
  p.go('standings');assert.equal(p.$('tour').hasAttribute('open'),true,'it waits for one of the five tabs')
  p.$('tour').querySelectorAll('button').find(b=>b.textContent==='Skip').click();assert.equal(p.$('tour').hasAttribute('open'),false)
  withStorage(store());p=await page('more');p.tell(scene);assert.equal(p.$('tour').hasAttribute('open'),true)
  let stopped=0;p.$('tour').dispatchEvent({type:'keydown',key:'Escape',preventDefault(){stopped++}});assert.equal(p.$('tour').hasAttribute('open'),false,'Escape closes it');assert.equal(stopped,1)
  assert.equal(p.doc.activeElement,p.$('main'),'with nothing to go back to, focus goes to the top of the content')
  // Storage refused: nothing breaks, nothing opens by itself, and it can still be asked for.
  Object.defineProperty(globalThis,'localStorage',{get(){throw new Error('SecurityError')},configurable:true})
  p=await page('home');p.tell(scene);p.tell(sceneOf(week({games:GAMES,revision:2}),{now:NOW}));assert.equal(p.$('tour'),null,'no tour, no loop')
  p.go('how');const replay=p.$('howBody').querySelector('button[data-tour-open]');replay.focus();replay.click()
  assert.equal(p.$('tour').hasAttribute('open'),true);assert.equal(p.$('tourTitle').textContent,TOUR[0].title)
  p.$('tour').querySelector('.sc-x').click();assert.equal(p.doc.activeElement,replay);replay.click();assert.equal(p.$('tour').querySelector('.sc-tour-count').textContent,'1 of 4','a replay starts at the first card')
  // Another dialog open over the page: the tour waits its turn.
  withStorage(store());p=await page('home');p.$('dashPanel').setAttribute('open','');p.tell(scene);assert.equal(p.$('tour'),null);p.$('dashPanel').removeAttribute('open');p.tell(sceneOf(week({games:GAMES,revision:2}),{now:NOW}));assert.equal(p.$('tour').hasAttribute('open'),true)
  withStorage(store({start:{[TOUR_KEY]:'1'}}))
})

test('the tour and How it works keep to the design rules: nothing moves, so less motion needs no switch; no shadow, no rounding, nothing small',()=>{
  const css=src('screens.css'),mine=css.slice(css.indexOf('==== How it works, and the tour'),css.indexOf('==== Share a picture'))
  assert.equal(/animation|transition|@keyframes/.test(mine),false,'nothing in the tour moves')
  assert.equal(/box-shadow|gradient|blur|border-radius:(?!0)/.test(mine),false);for(const m of mine.matchAll(/font(?:-size)?:[^;}]*?(\d+(?:\.\d+)?)px/g))assert(Number(m[1])>=11,`nothing under 11px: ${m[0]}`)
  assert.match(mine,/\.sc-tour-stage\{[^}]*height:132px/);assert.match(mine,/\.sc-tour-text\{min-height:63px/)
  assert.equal(/--pc-[a-z0-9-]+\s*:/.test(css),false,'no token is declared outside pool-center.css')
})
