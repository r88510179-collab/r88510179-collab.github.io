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
import {ANSWERS,LONG,TOUR,TOUR_KEY,MAIN_VIEWS,tourDue,tourFits} from './screen-how.js'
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
  assert.deepEqual(parts.map(s=>s.querySelector('h2').textContent),['The field','On the field','Places','Wins behind','The tiebreak','While games are on','Can still finish first','A tied NFL game','A game without a pick','A game called off or on hold','Field numbers','Where scores come from','Alerts','What is stored on this phone'])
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
  const pic=tour().querySelector('.sc-tour-pic');assert.equal(pic.getAttribute('aria-hidden'),'true');assert.deepEqual(pic.querySelectorAll('.fb').map(x=>x.textContent).sort(),['D.C.','DJS','JC','Thaddeus'],'the four as footballs on the small field');assert.equal(pic.querySelector('.sc-tour-zone').textContent,'First place');assert.equal(tour().querySelectorAll('img').length,0)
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
  // (One thing is round: Pause in the small field, which is a ring on the real one.)
  assert.match(mine,/\n\.sc-tour-pause\{[^}]*border-radius:50%\}\n/);assert.equal(/box-shadow|gradient|blur|border-radius:(?!0)/.test(mine.replace(/\n\.sc-tour-pause\{[^}]*\}/,'')),false);for(const m of mine.matchAll(/font(?:-size)?:[^;}]*?(\d+(?:\.\d+)?)px/g))assert(Number(m[1])>=11,`nothing under 11px: ${m[0]}`)
  assert.match(mine,/\.sc-tour-stage\{[^}]*height:132px/);assert.match(mine,/\.sc-tour-text\{min-height:84px/)
  assert.equal(/--pc-[a-z0-9-]+\s*:/.test(css),false,'no token is declared outside pool-center.css')
})

// ---- The Survivor archive.
import {archiveModel,survivorSub,rulesPlan,plainRuling,reportPlan,placeOf,BAR_HEIGHT} from './screen-info.js'
import {insightsModel} from './insights.js'
const LEFT=[96,65,54,37,28,19,15,10,8]
const surv=(o={})=>({ready:true,contest:'survivor',season:2026,week:9,latest:true,poolSize:123,loaded:true,failed:false,hold:false,troubled:false,rulingsStale:false,publishedStale:false,switchFailed:false,
  summary:{entering:10,picks:10,left:8,undecided:0,outThisWeek:2,awaiting:0,held:0},progress:LEFT.map((left,i)=>({week:i+1,left,out:(i?LEFT[i-1]:123)-left})),
  tracked:[{name:'D.C.',picks:['CIN','HOU','DET','NO','LV',null,null,null,null],status:'out',outWeek:5,how:'loss',underReview:false},
    {name:'DJS',picks:['NYJ','MIN','BAL','HOU','NE','DET','PHI','TEN','CHI'],status:'out',outWeek:9,how:'loss',underReview:false},
    {name:'Thaddeus',picks:['LAR','TB','DAL','DEN','KC','NO','CAR',null,null],status:'out',outWeek:7,how:'loss',underReview:false}],
  picked:[{team:'JAX',count:2},...['ARI','CAR','CHI','DEN','IND','LAC','LAR','WAS'].map(team=>({team,count:1}))],rulings:0,...o})
const OLD_WORDS=/ALIVE|\bOUT\b|PENDING|Pending|tracked|\bswing|\bfeed\b|\bTB\b|slate|T-\d|\u2014/
const survivorPage=async snapshot=>{const p=await page('survivor');let snap=snapshot;p.doc.addEventListener('poolcenter:survivor',e=>{e.detail.snapshot=snap});
  const update=next=>{if(next!==undefined)snap=next;p.doc.dispatchEvent(new CustomEvent('poolcenter:update',{detail:{contest:'survivor'}}))};update();return{p,update}}

test('the archive says what the pictures say, from the answer alone',()=>{
  const m=archiveModel(surv(),{archived:true})
  assert.deepEqual([m.title,m.fact],['Survivor 2026','archive'])
  assert.equal(m.says,'Over for your group. DJS lasted longest, to Week 9. D.C. went out in Week 5 and Thaddeus in Week 7.')
  assert.equal(m.sum,'123 started. 10 were left going into Week 9, the last week followed here, and 8 came through it.')
  assert.deepEqual(m.bars.map(b=>[b.label,b.value]),[['Start',123],...LEFT.map((v,i)=>['W'+(i+1),v])]);assert.deepEqual(m.bars.filter(b=>b.out.length).map(b=>[b.label,b.out]),[['W5',['D.C.']],['W7',['Thaddeus']],['W9',['DJS']]])
  assert.equal(m.bars[0].height,BAR_HEIGHT);assert.equal(m.bars[9].height,Math.round(8/123*BAR_HEIGHT));assert.deepEqual(m.bars.filter(b=>b.now).map(b=>b.label),['W9']);assert.equal(m.bars.some(b=>b.quiet),false)
  assert.equal(m.chartAlt,'Entries left in the pool: 123 at the start, 96 after Week 1, 65 after Week 2, 54 after Week 3, 37 after Week 4, 28 after Week 5, 19 after Week 6, 15 after Week 7, 10 after Week 8, 8 after Week 9.')
  assert.deepEqual(m.rows.map(r=>r.cells.map(c=>c.kind==='after'?'-':c.kind==='lost'?'!'+c.text:c.text).join(' ')),['CIN HOU DET NO !LV - - - -','NYJ MIN BAL HOU NE DET PHI TEN !CHI','LAR TB DAL DEN KC NO !CAR - -'])
  assert.equal(m.rows[1].cells[8].says,'CHI, which ended the run');assert.equal(m.rows[0].cells[6].says,'out')
  assert.equal(m.legend,'A red, struck team is the loss that ended the run.')
  assert.deepEqual(m.week,{title:'Week 9, the last one',fact:'10 picks',says:'JAX was picked twice. ARI, CAR, CHI, DEN, IND, LAC, LAR and WAS once each. Two entries went out, DJS with CHI among them.'})
  assert.equal(m.rulings,'No rulings');assert.equal(m.closing,'Nothing new will be added here: nobody in your group is still in.');assert.equal(m.since,9);assert.deepEqual(m.notes,[])
  assert.equal(survivorSub(surv(),true),'Over for your group since Week 9')
})

test('the archive is honest: nothing is said of in or out that the results do not show',()=>{
  // Not there yet, could not load, another week on its way.
  for(const [snap,says] of [[null,'Getting Survivor\u2026'],[{ready:false,state:'loading'},'Getting Survivor\u2026'],[{ready:false,state:'switching'},'Getting that week\u2026'],[{ready:false,state:'failed'},'Survivor could not be loaded, so nothing is shown.'],[{ready:false,reason:'Survivor is not published yet: 503 <b>'},'Getting Survivor\u2026']]){
    const m=archiveModel(snap,{archived:true});assert.equal(m.says,says);assert.equal(m.since,null);assert.equal(m.bars,undefined);assert.equal(survivorSub(snap,true),'Over for your group','the row says "since" only when the answer shows it')}
  // Results never loaded: no bars, no "out", no struck pick, and the picks as published.
  let m=archiveModel(surv({loaded:false,failed:true}),{archived:true})
  assert.deepEqual([m.says,m.bars,m.sum,m.legend,m.week.says,m.closing,m.since,m.fact],['',null,'','','','',null,'Week 9']);assert.deepEqual(m.notes,['The results could not be loaded, so nothing is said here about who is in or out.'])
  assert.equal(m.rows.flatMap(r=>r.cells).some(c=>c.kind==='lost'||c.kind==='after'),false);assert.equal(m.rows[0].cells[5].text,'none')
  assert.deepEqual(archiveModel(surv({loaded:false}),{archived:true}).notes,['Checking the results\u2026'])
  // The rulings cannot be read: the engine holds everybody, and so does the screen, whatever else the answer carries.
  m=archiveModel(surv({hold:true,troubled:true}),{archived:true});assert.deepEqual([m.says,m.bars,m.since,m.closing],['',null,null,'']);assert.deepEqual(m.notes,['The pool\u2019s rulings can\u2019t be read right now, so nobody is counted as in or out.'])
  // Loaded once, then the check failed; rulings kept from before; a sheet that could not be checked; results still open.
  assert.deepEqual(archiveModel(surv({failed:true}),{}).notes,['The results could not be checked just now. What is shown is from the last check.'])
  assert.deepEqual(archiveModel(surv({rulingsStale:true,publishedStale:true,switchFailed:true}),{}).notes,['The week you chose could not be opened, so this is still Week 9.','The rulings could not be checked again just now. The last ones known are used.','This may not be the organizer\u2019s newest sheet: it could not be checked just now.'])
  const open=surv({troubled:true,summary:{entering:10,picks:10,left:9,undecided:1,outThisWeek:1,awaiting:0,held:0},tracked:surv().tracked.map(e=>e.name==='DJS'?{...e,status:'pending',outWeek:null,how:null}:e)})
  m=archiveModel(open,{archived:true})
  assert.equal(m.says,'D.C. went out in Week 5. DJS is not decided yet. Thaddeus went out in Week 7.');assert.equal(m.since,null);assert.equal(m.closing,'');assert.equal(m.fact,'Week 9');assert.equal(m.week.title,'Week 9')
  assert.equal(m.sum,'123 started. 10 were left going into Week 9 and 9 are still in or not decided yet.');assert.equal(m.notes.at(-1),'Some results are not final or could not be checked, so these numbers can still change.')
  assert.equal(m.rows[1].cells[8].kind,'pick','a pick that is not decided is not struck');assert.match(m.week.says,/One entry went out\. One entry is not decided yet\.$/)
  assert.equal(survivorSub(open,true),'Over for your group');assert.equal(survivorSub(open,false),'This week and who is still in')
  // Each state of one entry in its own words; "being played" only while the results are current.
  const one=(status,o={})=>archiveModel(surv({...o,tracked:surv().tracked.map(e=>e.name==='DJS'?{...e,status,outWeek:null,how:null}:e)}),{}).says.match(/DJS[^.]*/)[0]
  assert.deepEqual([one('alive'),one('live'),one('live',{failed:true}),one('ruling'),one('hold')],['DJS is still in after Week 9','DJS\u2019s Week 9 game is being played','DJS is not decided yet','DJS waits for the organizer\u2019s ruling on a game that was stopped','DJS is on hold until the rulings can be read'])
  // A past week chosen: it is not the last one, and the row on More does not take "since" from a week where one was still in.
  const w8=surv({week:8,latest:false,progress:surv().progress.slice(0,8),summary:{entering:15,picks:15,left:10,undecided:0,outThisWeek:5,awaiting:0,held:0},picked:[{team:'TEN',count:9},{team:'KC',count:6}],
    tracked:surv().tracked.map(e=>({...e,picks:e.picks.slice(0,8),...(e.name==='DJS'?{status:'alive',outWeek:null,how:null}:{})}))})
  m=archiveModel(w8,{archived:true});assert.deepEqual([m.fact,m.week.title,m.closing,m.since],['Week 8','Week 8','',null]);assert.equal(m.sum,'123 started. 15 were left going into Week 8 and 10 came through it.')
  assert.equal(m.week.says,'TEN was picked 9 times. KC was picked 6 times. Five entries went out.');assert.equal(m.bars.length,9)
  // All out in the same week; a run ended by a missing pick; the first week; many weeks.
  assert.equal(archiveModel(surv({tracked:surv().tracked.map(e=>({...e,outWeek:9}))}),{archived:true}).says,'Over for your group. All three went out in Week 9.')
  m=archiveModel(surv({tracked:surv().tracked.map(e=>e.name==='D.C.'?{...e,picks:['CIN','HOU','DET','NO',null,null,null,null,null],how:'no-pick'}:e)}),{});assert.deepEqual([m.rows[0].cells[4].kind,m.rows[0].cells[4].text,m.rows[0].cells[4].says],['lost','none','no pick, which ended the run'])
  m=archiveModel(surv({tracked:surv().tracked.map(e=>e.name==='D.C.'?{...e,how:'repeat'}:e)}),{});assert.equal(m.legend,'A red, struck team is the pick that ended the run.')
  m=archiveModel(surv({week:1,latest:false,progress:[{week:1,left:96,out:27}],summary:{entering:123,picks:120,left:96,undecided:0,outThisWeek:27,awaiting:0,held:0},tracked:surv().tracked.map(e=>({...e,picks:e.picks.slice(0,1),status:'alive',outWeek:null,how:null}))}),{})
  assert.equal(m.sum,'123 started. 96 came through Week 1.');assert.equal(m.says,'D.C. is still in after Week 1. DJS is still in after Week 1. Thaddeus is still in after Week 1.')
  const long=archiveModel(surv({week:18,progress:Array.from({length:18},(_,i)=>({week:i+1,left:120-i*6,out:6}))}),{});assert.equal(long.bars.length,19);assert.equal(long.bars[0].quiet,false);assert.equal(long.bars[18].quiet,false);assert(long.bars.filter(b=>b.quiet).length>=6,'with many weeks every other number steps back so none collides')
  assert.equal(long.bars.filter(b=>b.out.length).some(b=>b.quiet),false,'a week somebody went out in keeps its number')
  for(const snap of [surv(),open,w8,surv({hold:true}),surv({loaded:false,failed:true})]){const x=archiveModel(snap,{archived:true});assert.equal(OLD_WORDS.test(JSON.stringify([x.says,x.notes,x.sum,x.week,x.legend,x.closing,x.fact])),false)}
})

test('the archive on the page: the sentence, the bars with a name over each exit, the picks as a table, the week, and nothing redrawn when nothing changed',async()=>{
  const {p,update}=await survivorPage(surv()),panel=p.panel('survivor')
  assert.equal(p.seen('saTitle'),'Survivor 2026');assert.equal(p.seen('saFact'),'archive');assert.equal(p.seen('saSays'),'Over for your group. DJS lasted longest, to Week 9. D.C. went out in Week 5 and Thaddeus in Week 7.')
  const chart=p.$('saChart'),cols=chart.querySelectorAll('.sa-col');assert.equal(chart.getAttribute('role'),'img');assert.match(chart.getAttribute('aria-label'),/^Entries left in the pool: 123 at the start, 96 after Week 1/)
  assert.deepEqual(cols.map(c=>c.querySelector('.sa-n').textContent),['123','96','65','54','37','28','19','15','10','8']);assert.deepEqual(cols.map(c=>c.querySelector('.sa-w').textContent),['Start','W1','W2','W3','W4','W5','W6','W7','W8','W9'])
  assert.deepEqual(cols.map(c=>c.querySelector('.sa-bar').style.height),[123,...LEFT].map(v=>Math.max(2,Math.round(v/123*128))+'px'));assert.deepEqual(cols.filter(c=>c.classList.contains('is-now')).length,1)
  assert.deepEqual(cols.map(c=>c.querySelectorAll('.sa-out').map(o=>o.seen).join('+')).filter(Boolean),['D.C. out','Thaddeus out','DJS out'])
  assert.equal(p.seen('saSum'),'123 started. 10 were left going into Week 9, the last week followed here, and 8 came through it.')
  const head=p.$('saGridHead').children,body=p.$('saGridBody').children
  assert.deepEqual(head.map(c=>[c.tag,c.textContent,c.getAttribute('scope')]),[['td','',null],...LEFT.map((_,i)=>['th','W'+(i+1),'col'])])
  assert.deepEqual(body.map(tr=>[tr.children[0].tag,tr.children[0].getAttribute('scope'),tr.children[0].textContent]),[['th','row','D.C.'],['th','row','DJS'],['th','row','Thaddeus']])
  assert.deepEqual(body[1].children.slice(1).map(td=>td.children[0].textContent),['NYJ','MIN','BAL','HOU','NE','DET','PHI','TEN','CHI']);assert.equal(body[1].children[9].getAttribute('data-kind'),'lost');assert.equal(body[1].children[9].children[1].textContent,'CHI, which ended the run')
  assert.deepEqual(body[0].children.slice(1).map(td=>td.getAttribute('data-kind')),['pick','pick','pick','pick','lost','after','after','after','after']);assert.equal(body[0].children[6].children[0].getAttribute('aria-hidden'),'true')
  assert.equal(p.seen('saLegend'),'A red, struck team is the loss that ended the run.');assert.equal(p.seen('saWeekBox'),'Week 9, the last one 10 picks JAX was picked twice. ARI, CAR, CHI, DEN, IND, LAC, LAR and WAS once each. Two entries went out, DJS with CHI among them.')
  assert.equal(p.row('sa-rules'),'Rules and rulings No rulings');assert.equal(p.seen('saClosing'),'Nothing new will be added here: nobody in your group is still in.')
  assert.equal(p.$('survivorWeekSelect').tag,'select');assert.equal(p.$('survivorWeekSelect').getAttribute('aria-labelledby'),'saWeekLabel');assert.equal(p.seen('saWeekLabel'),'Show another week')
  assert.equal(OLD_WORDS.exec(panel.seen.replace(p.seen('saGridBody'),''))?.[0],undefined,'TB is Tampa Bay in the grid and nothing else anywhere');assert.equal(/revision/i.test(panel.seen),false);assert.equal(panel.querySelectorAll('img').length,0);assert.equal(panel.querySelectorAll('.card,.status-pill').length,0)
  // Survivor's own refresh every 20 s with nothing new: no work at all. The first bar is the same node afterwards.
  const first=cols[0],before=p.doc.work;update();update();assert.equal(p.doc.work,before);assert.equal(p.$('saChart').children[0],first)
  // The row on More, from the same answer; and not written again either.
  p.go('more');assert.equal(p.row('more-survivor'),'Survivor archive Over for your group since Week 9');p.go('survivor')
  // A hold arrives: the chart, the struck picks and "over" go; the picks stay as published; the reason is said once, politely.
  update(surv({hold:true,troubled:true}))
  assert.equal(p.$('saChartBox').hidden,true);assert.equal(p.$('saSays').hidden,true);assert.equal(p.seen('saNotes'),'The pool\u2019s rulings can\u2019t be read right now, so nobody is counted as in or out.');assert.equal(p.$('saNotes').getAttribute('aria-live'),'polite')
  assert.equal(p.$('saGridBody').querySelectorAll('td').some(td=>['lost','after'].includes(td.getAttribute('data-kind'))),false);assert.equal(p.$('saWeekBox').hidden,true);assert.equal(p.$('saClosing').hidden,true);assert.equal(p.seen('saFact'),'Week 9')
  p.go('more');assert.equal(p.row('more-survivor'),'Survivor archive Over for your group');p.go('survivor')
  // Nothing published, and a week on its way: words only.
  update({ready:false,state:'failed'});assert.equal(p.seen('saSays'),'Survivor could not be loaded, so nothing is shown.');assert.equal(p.$('saPicksBox').hidden,true);assert.equal(p.$('saChartBox').hidden,true)
  update(surv());assert.equal(p.$('saChartBox').hidden,false,'and it comes back by itself')
  // While another screen is on, Survivor's refresh draws nothing here.
  p.go('home');const idle=p.doc.work;update(surv({week:8,latest:false}));assert.equal(p.doc.work,idle,'a hidden Survivor screen does no work')
})

// ---- Rules and rulings.
const incident=(o={})=>({key:'k1',week:13,matchup:'BUF @ CIN',status:'APPLIED',detail:'The game is void: it counts for no entry. Applied by commissioner ruling under policy revision 2.',review:null,evidence:'Recorded incident: STATUS_POSTPONED · event 401772',history:[{label:'Ruled void',date:'2026-12-04',note:'Stadium closed.'}],...o})
const rulesModelOf=(o={})=>({state:'ready',contestType:'Pick\u2019em contest',contestName:'Pool Center 2026 Pick\u2019em',stale:null,policy:{revision:2,effectiveWeek:1,name:'Void the game',text:'A halted game is void once the commissioner confirms it.',publicNote:'Approved policy for this contest.'},
  revisions:[{revision:1,effectiveWeek:1,name:'Void the game',publicNote:null}],confirmation:'x',incidents:[],empty:'No incident rulings.',...o})
test('Rules and rulings in plain words: the rule, each ruling and where it stands, and every state that is not ready',()=>{
  assert.deepEqual(rulesPlan(null),{fact:'',items:[{key:'wait',kind:'quiet',text:'The rules and rulings are not on screen yet.'}]})
  assert.equal(rulesPlan({ready:false,reason:'Survivor is not published yet: <b>503</b>'}).items[0].text,'The rules and rulings are not on screen yet.','an error\u2019s own text is never shown')
  assert.equal(rulesPlan({ready:true,model:null}).items[0].text,'Getting the rules and rulings\u2026')
  assert.deepEqual(rulesPlan({ready:true,model:{state:'hold',heading:'ON HOLD \u00b7 Ruling data unavailable',text:'x'}}),{fact:'On hold',items:[{key:'hold',kind:'says',text:'The rules and rulings could not be read or checked. Results that depend on them are on hold until they can be, and nothing is counted from the scores alone.'}]})
  assert.equal(rulesPlan({ready:true,model:{state:'inactive'}}).fact,'No rulings')
  let plan=rulesPlan({ready:true,contest:'pickem',week:13,model:rulesModelOf()})
  assert.equal(plan.fact,'No rulings');assert.deepEqual(plan.items.map(x=>[x.kind,x.label||'',x.text]),[['fact','A game that is stopped','Void the game'],['quiet','','A halted game is void once the organizer confirms it.'],['fact','In force since','Week 1'],['quiet','','The organizer\u2019s note: Approved policy for this contest.'],['says','','The organizer has made no rulings through Week 13.']])
  plan=rulesPlan({ready:true,contest:'pickem',week:13,model:rulesModelOf({stale:'The rules and rulings could not be refreshed just now; these are the ones last verified on this page.',revisions:[{revision:1,effectiveWeek:1,name:'Advance, team used'},{revision:2,effectiveWeek:9,name:'Void the game'}],
    incidents:[incident(),incident({key:'k2',matchup:'DET @ CHI',status:'UNDER REVIEW',review:'UNDER REVIEW: the feed now lists DET @ CHI as final. The ruling stays applied until the commissioner changes it.',evidence:'Recorded incident: ABSENT FROM WEEK 13 FEED · commissioner attestation',history:[]}),incident({key:'k3',status:'HOLD',detail:'On hold: the ruling cites policy revision 3, which does not exist. No consequence is applied.',evidence:null,history:[]}),incident({key:'k4',status:'WITHDRAWN',evidence:null,history:[]})]})})
  assert.equal(plan.fact,'4 rulings');assert.equal(plan.items[0].text,'The rules and rulings could not be checked again just now. These are the last ones checked.')
  assert.equal(plan.items.find(x=>x.key==='history').text,'How the rule changed: Advance, team used from Week 1, then Void the game from Week 9.')
  assert.deepEqual(plan.items.filter(x=>x.kind==='head').map(x=>[x.text,x.label]),[['Week 13 \u00b7 BUF at CIN','In force'],['Week 13 \u00b7 DET at CHI','Being checked'],['Week 13 \u00b7 BUF at CIN','On hold'],['Week 13 \u00b7 BUF at CIN','Withdrawn']])
  const said=plan.items.map(x=>x.text+' '+(x.label||'')).join('\n')
  assert.match(said,/The game is void: it counts for no entry\. Applied by organizer ruling under version 2 of the rules\./);assert.match(said,/Being checked: the scores now lists DET at CHI as final/);assert.match(said,/Recorded: not in the Week 13 scores · organizer attestation\./);assert.match(said,/Ruled void · Dec 4 · Stadium closed\./);assert.match(said,/Recorded: listed as postponed\./);assert.doesNotMatch(said,/STATUS_|event 4\d+|\d{4}-\d{2}-\d{2}/,'no code of the score source, no event number, no machine date')
  assert.equal(/revision|\bfeed\b|UNDER REVIEW|APPLIED|\bHOLD\b|WITHDRAWN| @ |ommissioner|\u2014/.test(said),false,'none of the old words')
  assert.equal(plainRuling(null),'');assert.equal(new Set(plan.items.map(x=>x.kind+'|'+x.key)).size,plan.items.length,'every line has its own key')
})

test('the Rules screen shows Pick\u2019em\u2019s rulings and Survivor\u2019s, each from its own answer, as text',async()=>{
  const p=await page('rules');let pick={ready:true,contest:'pickem',week:13,model:rulesModelOf({incidents:[incident({matchup:'<i>BUF</i> @ CIN',history:[{label:'Ruled void',date:'2026-12-04',note:'<img src=x onerror=alert(1)>'}]})]})},sv=null
  p.doc.addEventListener('poolcenter:rules',e=>{e.detail.snapshot=e.detail.contest==='pickem'?pick:e.detail.contest==='survivor'?sv:null})
  const scene=sceneOf(week({games:GAMES}),{now:NOW});p.tell(scene)
  assert.equal(p.seen('rulesFact'),'1 ruling');assert.match(p.seen('rulesPickem'),/^A game that is stopped Void the game A halted game is void once the organizer confirms it\. In force since Week 1 /);assert.match(p.seen('rulesPickem'),/Week 13 · <i>BUF<\/i> at CIN In force The game is void/)
  assert.equal(p.$('rulesPickem').querySelectorAll('img,i').length,0,'a note is text, never markup');assert.equal(p.$('rulesPickem').querySelectorAll('h3').length,1);assert.equal(p.seen('rulesSurvivor'),'The rules and rulings are not on screen yet.')
  const before=p.doc.work;p.tell(scene);p.doc.dispatchEvent(new CustomEvent('poolcenter:update',{detail:{contest:'survivor'}}));assert.equal(p.doc.work,before,'nothing new, no work')
  sv={ready:true,contest:'survivor',week:9,model:rulesModelOf({policy:{revision:1,effectiveWeek:1,name:'Advance, team used',text:'x',publicNote:null}})};p.doc.dispatchEvent(new CustomEvent('poolcenter:update',{detail:{contest:'survivor'}}))
  assert.equal(p.seen('rulesSurvivorFact'),'No rulings');assert.match(p.seen('rulesSurvivor'),/Advance, team used .* The organizer has made no rulings through Week 9\.$/)
  pick={ready:true,contest:'pickem',week:13,model:{state:'hold'}};p.tell(sceneOf(week({games:GAMES,revision:2}),{now:NOW}));assert.equal(p.seen('rulesFact'),'On hold');assert.equal(p.$('rulesPickem').children.length,1)
  assert.equal(/revision|\bfeed\b|Expand|Collapse|Halted games|commissioner/i.test(p.panel('rules').seen),false);assert.equal(p.panel('rules').querySelectorAll('.card,button').length,0)
  p.go('home');const idle=p.doc.work;pick=null;p.doc.dispatchEvent(new CustomEvent('poolcenter:update',{detail:{contest:'pickem'}}));assert.equal(p.doc.work,idle,'hidden: no work')
})

// ---- Field Report.
const insight=(o={})=>({ready:true,contest:'insights',season:2026,week:13,revision:1,fieldSize:24,verified:true,hold:false,contrarianPct:35,spread:[{wins:2,count:3},{wins:1,count:15},{wins:0,count:6}],leaders:{wins:2,count:3},favorites:{won:1,lost:1},agreement:{total:4,split:3,splitOpen:2},
  entries:[{name:'D.C.',w:2,l:0,rank:1,tieCount:3,label:'T-1',chalk:61,contrarian:[],noPicks:false},{name:'JC',w:1,l:1,rank:4,tieCount:15,label:'T-4',chalk:48,contrarian:[{team:'DAL',opponent:'NYG',pct:22,result:'incorrect'},{team:'HOU',opponent:'IND',pct:30,result:'pending'}],noPicks:false},
    {name:'DJS',w:2,l:0,rank:1,tieCount:3,label:'T-1',chalk:61,contrarian:[],noPicks:false},{name:'Thaddeus',w:0,l:0,rank:19,tieCount:6,label:'T-19',chalk:null,contrarian:[],noPicks:true}],
  games:GAMES.map((g,i)=>({index:i,away:g.away,home:g.home,kind:g.state==='final'?'final':'live',status:g.state==='final'?'FINAL':'9:12 - 3rd',tiebreak:!!g.tiebreak,split:i>0,ownership:{away:{pct:62,count:15,total:24},home:{pct:38,count:9,total:24}},
    picks:['D.C.','JC','DJS','Thaddeus'].map((name,k)=>({name,team:k===3?null:k===1?g.away:g.home})),
    swing:g.state==='final'?null:{away:[{name:'D.C.',rank:3,label:'#3'},{name:'JC',rank:1,label:'T-1'},{name:'DJS',rank:3,label:'#3'},{name:'Thaddeus',rank:19,label:'T-19'}],home:[{name:'D.C.',rank:1,label:'T-1'},{name:'JC',rank:9,label:'T-9'},{name:'DJS',rank:1,label:'T-1'},{name:'Thaddeus',rank:19,label:'T-19'}]}})),...o})
test('Field Report in plain words: the same facts as the model, places as the page says them, and why when there is no report',()=>{
  assert.deepEqual([placeOf('T-5'),placeOf('#1'),placeOf('#22'),placeOf('T-113'),placeOf('\u2014'),placeOf(null)],['tied 5th','1st','22nd','tied 113th','',''])
  for(const [snap,why] of [[null,'The report can\u2019t be shown right now. It comes back by itself.'],[{ready:false,reason:'Another week is loading.'},'Getting the pool\u2019s picks\u2026'],[insight({hold:true}),'Standings are on hold while the pool\u2019s rulings can\u2019t be read, so there is no report.'],
    [insight({fieldSize:null}),'The organizer published only your four this week, so there is nothing to say about the whole pool.'],[insight({spread:[]}),'The report can\u2019t be shown right now. It comes back by itself.']])assert.deepEqual(reportPlan(insightsModel(snap)),{ready:false,why})
  const p=reportPlan(insightsModel(insight()))
  assert.equal(p.fact,'24 entries');assert.deepEqual(p.facts,[['Most wins','2, by 3 of 24 entries'],['The pool\u2019s favorites','1\u20131 in finished games'],['Games your four disagree on','3 of 4, 2 still to be decided']])
  assert.deepEqual(p.rungs.map(r=>[r.wins,r.count,r.names]),[[2,3,['D.C.','DJS']],[1,15,['JC']],[0,6,[]]]);assert.equal(p.through,'Entries at each number of wins, through two finished games. An entry without picks is not marked.')
  assert.deepEqual(p.entries.map(e=>[e.name,e.none,e.sub,e.withPool,e.against,e.went]),[['D.C.',false,'2\u20130 · tied 1st','61%','0',''],['JC',false,'1\u20131 · tied 4th','48%','2','0\u20131, 1 not decided'],['DJS',false,'2\u20130 · tied 1st','61%','0',''],['Thaddeus',true,undefined,undefined,undefined,undefined]])
  assert.equal(p.entries[1].line,'JC went against the pool twice: DAL over NYG (22%, lost) and HOU over IND (30%, not decided).')
  assert.equal(p.games.length,2);assert.deepEqual([p.games[0].title,p.games[0].says,p.games[0].pool],['HOU at IND','Being played','The pool: HOU 62%, IND 38%.']);assert.equal(p.games[1].says,'Being played · tiebreak game')
  assert.deepEqual(p.games[0].rows,[{name:'D.C.',pick:'picked IND',away:'3rd, down 2',home:'tied 1st, no change'},{name:'JC',pick:'picked HOU',away:'tied 1st, up 3',home:'tied 9th, down 5'},{name:'DJS',pick:'picked IND',away:'3rd, down 2',home:'tied 1st, no change'},{name:'Thaddeus',pick:'no pick',away:'',home:''}])
  // Not verified: no what-if at all, and the fact says the places are not official.
  const q=reportPlan(insightsModel(insight({verified:false})));assert.equal(q.fact,'24 entries, not official yet');assert.deepEqual(q.games,[]);assert.equal(q.openSays,'This part waits until the scores, the rulings and the sheet have all been checked. It comes back by itself.')
  const done=reportPlan(insightsModel(insight({games:insight().games.map(g=>({...g,kind:'final',swing:null}))})));assert.equal(done.openSays,'Every game is decided: the places above are this week\u2019s.');assert.deepEqual(done.games,[])
  assert.equal(OLD_WORDS.test(JSON.stringify([p,q,done]))||/revision|chalk|contrarian|ownership|stored entries/i.test(JSON.stringify([p.facts,p.through,p.grain,p.openSays,p.games,p.entries.map(e=>e.line)])),false)
})

test('Field Report on the page: facts, rungs with the four\u2019s plates, two tables, the open games; drawn only while it is on, and once for one state',async()=>{
  const p=await page('report');let asked=0,snap=insight();p.doc.addEventListener('poolcenter:insights',e=>{asked++;e.detail.snapshot=snap})
  assert.equal(p.seen('reportWait'),'Getting the pool\u2019s picks\u2026');assert.equal(p.$('reportBody').hidden,true)
  const scene=sceneOf(week({games:GAMES}),{now:NOW});p.tell(scene)
  assert.equal(p.$('reportWait').hidden,true);assert.equal(p.seen('reportFact'),'24 entries');assert.equal(p.seen('reportFacts'),'Most wins 2, by 3 of 24 entries The pool\u2019s favorites 1\u20131 in finished games Games your four disagree on 3 of 4, 2 still to be decided')
  const rungs=p.$('reportRungs').children;assert.deepEqual(rungs.map(li=>[li.children[0].textContent,li.children[2].textContent,li.querySelectorAll('.fb-mark').map(x=>x.textContent).join('+'),li.classList.contains('is-mine')]),[['2','3','D.C.+DJS',true],['1','15','JC',true],['0','6','',false]])
  assert.equal(rungs[0].children[1].getAttribute('aria-hidden'),'true');assert.equal(rungs[0].getAttribute('aria-label'),'two wins: three entries, with D.C. and DJS');assert.equal(rungs[1].children[1].children[0].style.width,'100%')
  assert.deepEqual(p.$('reportEntries').children.map(tr=>tr.children.map(c=>c.seen).join(' | ')),['D.C. Finals 2\u20130 · tied 1st | 61% | 0 | ','JC Finals 1\u20131 · tied 4th | 48% | 2 | 0\u20131, 1 not decided','DJS Finals 2\u20130 · tied 1st | 61% | 0 | ','Thaddeus no picks this week |  |  | '])
  assert.equal(p.$('reportEntries').children[0].children[0].getAttribute('scope'),'row');assert.equal(p.seen('reportAgainst'),'JC went against the pool twice: DAL over NYG (22%, lost) and HOU over IND (30%, not decided).')
  const games=p.$('reportGames').children;assert.equal(games.length,2);assert.equal(games[0].querySelector('h3').seen,'HOU at IND Being played');assert.deepEqual(games[0].querySelectorAll('thead th').map(th=>[th.textContent,th.getAttribute('scope')]),[['Entry','col'],['If HOU wins','col'],['If IND wins','col']])
  assert.equal(games[0].querySelectorAll('tbody tr')[1].seen,'JC picked HOU tied 1st, up 3 tied 9th, down 5')
  let level=1;for(const h of p.panel('report').querySelectorAll('h1,h2,h3')){const n=Number(h.tag[1]);assert(n<=level+1);level=n}
  assert.equal(OLD_WORDS.test(p.panel('report').seen)||/revision|chalk/i.test(p.panel('report').seen),false);assert.equal(p.panel('report').querySelectorAll('.card,.fr-fact,details').length,0)
  const n=asked,before=p.doc.work;p.tell(scene);assert.equal(asked,n,'the same scene asks for nothing');assert.equal(p.doc.work,before)
  // A new scene with the same report: asked once, nothing written.
  p.tell(sceneOf(week({games:GAMES,revision:2}),{now:NOW}));assert.equal(asked,n+1);assert.equal(p.doc.work-before<=4,true,'only the head\u2019s own line may change')
  snap=insight({verified:false});p.tell(sceneOf(week({games:GAMES,revision:3}),{now:NOW}));assert.equal(p.$('reportGames').children.length,0);assert.match(p.seen('reportOpenSays'),/^This part waits/)
  snap=insight({fieldSize:null});p.tell(sceneOf(week({games:GAMES,revision:4}),{now:NOW}));assert.equal(p.$('reportBody').hidden,true);assert.equal(p.seen('reportWait'),'The organizer published only your four this week, so there is nothing to say about the whole pool.')
  p.go('home');const calls=asked;p.tell(sceneOf(week({games:GAMES,revision:5}),{now:NOW}));assert.equal(asked,calls,'the report is not worked out while another screen is on')
  p.tell(null);p.go('report');assert.equal(p.seen('reportWait'),'Getting the pool\u2019s picks\u2026')
})

// ---- Alerts (pool alerts and phone alerts), the Phone alerts row on More, and Share a picture.
import {bootPoolAlerts} from './pool-alerts.mjs'
import {bootPush,PRODUCTION_ALERT_API} from './push-client.mjs'
const alertsPage=async view=>{const p=await page(view);p.doc.createTextNode=text=>{const n=p.doc.createElement('#text');n.text=String(text);return n}
  // The stand-in page splits a selector at spaces, so the one the two modules look their section up by is answered here.
  const find=p.doc.querySelector,card=()=>p.panel('alerts').querySelectorAll('section').find(x=>x.getAttribute('aria-label')==='Pool Alerts');p.doc.querySelector=sel=>sel==='[aria-label="Pool Alerts"]'?card():find(sel)
  const body=p.doc.querySelector('.pa-body');body.prepend=(...nodes)=>{const first=body.firstElementChild;for(const n of nodes)body.insertBefore(n,first)};return p}
const KEY=Buffer.from([4,...Array(64).fill(7)]).toString('base64url')
const pushWin=({permission='default',worker=true}={})=>({isSecureContext:true,location:{origin:'https://picks.smokkeventures.com',hash:''},crypto:{},setTimeout,Notification:{permission},PushManager:function(){},
  navigator:{userAgent:'Android',...(worker?{serviceWorker:{ready:Promise.resolve({pushManager:{getSubscription:async()=>worker.sub??null}})}}:{})}})
const fetcher=async url=>({status:200,ok:true,json:async()=>url.endsWith('/v1/config')?{publicKey:KEY}:{state:'active'}})

test('Alerts: the same pool alerts and phone alerts in the new look and plain words; their logic is the modules\u2019 own',async()=>{
  const p=await alertsPage('alerts'),panel=p.panel('alerts'),W12={season:2026,week:12,revision:2,publishedAt:'2026-11-26T15:30:00Z'},W11={season:2026,week:11,revision:1,publishedAt:'2026-11-18T14:00:00Z'}
  p.doc.addEventListener('poolcenter:season',e=>{if(e.detail.op==='state')e.detail.result={ready:true,publishedStale:false,index:[W11,W12],current:{week:W12}}})
  assert.equal(p.seen('poolAlertsTitle'),'Checking for new picks\u2026');assert.equal(p.doc.querySelector('[aria-label="Pool Alerts"]').tag,'section')
  bootPoolAlerts(p.doc,{getItem:()=>null,setItem(){}},{navigator:{},location:{origin:'https://picks.smokkeventures.com'}})
  assert.equal(p.seen('poolAlertsTitle'),'New \u00b7 Week 12 official picks published');assert.equal(p.seen('poolAlertsNote'),'2026 season \u00b7 Corrected Nov 26, 2026, 10:30 AM EST');assert.equal(p.$('poolAlertsLink').href,'./?view=picks&season=2026&week=12');assert.equal(p.seen('poolAlertsLink'),'See the picks')
  const state=await bootPush(p.doc,pushWin(),{api:PRODUCTION_ALERT_API,store:{getDevice:async()=>null,listAlerts:async()=>[{id:'a',kind:'correction',season:2026,week:12,revision:2,receivedAt:Date.parse('2026-11-26T15:31:00Z'),openedAt:null}]},fetcher})
  await new Promise(r=>setTimeout(r,5))
  assert.equal(state.phase,'off');const said=panel.seen
  assert.match(said,/Tell the group/);assert.match(said,/Recent weeks \u00b7 1 not seen yet/);assert.equal(panel.querySelectorAll('.pa-list a')[0].text,'Week 12 \u00b7 corrected');assert.equal(panel.querySelectorAll('.pa-list a')[0].seen,'New');assert.match(said,/Phone alerts Get a notification on this device when official picks are posted/);assert.match(said,/Turn on alerts/);assert.equal(panel.querySelectorAll('.pa-list a').at(-1).text,'Week 12 \u00b7 correction');assert.match(said,/Unread Received Nov 26/);assert.match(said,/How to get alerts on your phone/)
  assert.equal(/revision|\bfeed\b|tracked|Share announcement|Official release history|unavailable|\u2014/i.test(said),false,'plain words, and revision only on the sheet')
  const buttons=panel.querySelectorAll('button');assert(buttons.length>=4);for(const b of buttons)assert(b.classList.contains('sc-btn'),`"${b.textContent}" is a button of the new look`)
  assert.equal(panel.querySelectorAll('.dash-tool,.card,.pa-primary').length,0);assert.equal(buttons.find(b=>b.textContent==='Turn on alerts').classList.contains('is-ink'),true,'the one that finishes something is ink')
  const css=src('screens.css'),mine=css.slice(css.indexOf('==== Alerts (screen-info.js)'),css.indexOf("==== This week's sheet"));for(const cls of ['pa-body','pa-row','pa-section','pa-details','pa-list','pa-check','pa-input','pa-status','pa-help','pa-tag','pa-muted'])assert(mine.includes('.'+cls),`.${cls} is dressed`)
  assert.match(mine,/\.pa-details>summary\{[^}]*min-height:44px/);assert.match(mine,/\.pa-check\{[^}]*min-height:44px/);assert.match(mine,/\.pa-input\{[^}]*min-height:44px[^}]*font-size:16px/);assert.match(mine,/\.pa-list li a,\.pa-list li>span\{[^}]*min-height:44px/)
  assert.equal(src('index.html').includes('pool-alerts.css'),false);assert.equal(/dash-tool/.test(src('pool-alerts.mjs')+src('push-client.mjs')),false)
})

test('More\u2019s Phone alerts row says On or Off from push-client\u2019s own small event, and nothing while that is not known',async()=>{
  const fact=p=>p.doc.querySelector('[data-row="more-phone"]').querySelector('.sc-row-fact').textContent
  let p=await alertsPage('more');assert.equal(fact(p),'','nothing before the phone has answered')
  let state=await bootPush(p.doc,pushWin(),{api:PRODUCTION_ALERT_API,store:{getDevice:async()=>null,listAlerts:async()=>[]},fetcher});assert.equal(state.phase,'off');assert.equal(fact(p),'Off');assert.equal(p.row('more-phone'),'Phone alerts How to get them on your phone Off')
  p=await alertsPage('more');const sub={endpoint:'https://push.example/e',options:{},toJSON(){return{}}}
  state=await bootPush(p.doc,pushWin({permission:'granted',worker:{sub}}),{api:PRODUCTION_ALERT_API,now:()=>1000,store:{getDevice:async()=>({api:PRODUCTION_ALERT_API,id:'d',token:'t',endpoint:sub.endpoint,checkedAt:1000}),listAlerts:async()=>[]},fetcher})
  assert.equal(state.phase,'on');assert.equal(fact(p),'On')
  // A screen that loads after the phone has answered asks, and is told the same.
  const asked={on:null};p.doc.dispatchEvent(new CustomEvent('poolalerts:phone-ask',{detail:asked}));assert.equal(asked.on,true)
  p=await alertsPage('more');state=await bootPush(p.doc,pushWin({permission:'denied'}),{api:PRODUCTION_ALERT_API,store:{getDevice:async()=>null,listAlerts:async()=>[]},fetcher});assert.equal(state.phase,'denied');assert.equal(fact(p),'Off','blocked is off')
  p=await alertsPage('more');state=await bootPush(p.doc,pushWin({worker:false}),{api:PRODUCTION_ALERT_API,fetcher});assert.equal(state.phase,'unsupported');assert.equal(fact(p),'','a browser that cannot have them is not called Off')
  p=await alertsPage('more');state=await bootPush(p.doc,pushWin(),{api:null,fetcher});assert.equal(state.phase,'unavailable');assert.equal(fact(p),'')
  // The event carries one fact and nothing of the device.
  const seen=[];p=await alertsPage('more');p.doc.addEventListener('poolalerts:phone',e=>seen.push(e.detail));await bootPush(p.doc,pushWin(),{api:PRODUCTION_ALERT_API,store:{getDevice:async()=>null,listAlerts:async()=>[]},fetcher});assert.deepEqual(seen,[{on:false}])
})

test('Share a picture: every card share-ui.js can make is a row in plain words, and the link beside them',async()=>{
  const p=await page('share'),body=p.$('shareBody'),cards=body.querySelectorAll('button[data-share-card]')
  assert.deepEqual(cards.map(b=>[b.dataset.shareCard,b.querySelector('b').textContent]),[['pickem','Standings'],['results','This week\u2019s results'],['swings','Who to root for'],['survivor','Survivor'],['dashboard','Everything on one card']])
  for(const b of [...cards,body.querySelector('button[data-share-link="dashboard"]')]){assert.equal(b.type,'button');assert(b.classList.contains('sc-row'));assert.equal(b.hidden,true,'hidden until share-ui.js can make it');assert(b.querySelector('small').textContent.length>10)}
  const status=body.querySelector('[data-share-link-status]');assert.equal(status.getAttribute('role'),'status');assert.equal(status.getAttribute('aria-live'),'polite')
  for(const b of body.querySelectorAll('button'))b.hidden=false
  assert.equal(OLD_WORDS.test(body.seen)||/dashboard|Pick'em standings|card$/i.test(body.seen),false);assert.equal(p.panel('share').querySelectorAll('.share-btn,svg').length,0)
  // The cards the module knows are the cards the page offers.
  const kinds=[.../const KINDS=\[(.*?)\];/.exec(src('share-ui.js'))[1].matchAll(/\['(\w+)','/g)].map(m=>m[1]);assert.equal(kinds.length,5);for(const b of cards)assert(kinds.includes(b.dataset.shareCard),`share-ui.js makes the ${b.dataset.shareCard} card`)
})

test('none of these screens uses a card, a pill or an old word, and each keeps its one heading and its way back',async()=>{
  const html=src('index.html')
  for(const view of VIEWS){
    const a=html.indexOf(`data-view-panel="${view}"`),b=html.indexOf('data-view-panel="',a+20),part=html.slice(a,b<0?html.indexOf('</main>'):b)
    const classes=[...part.matchAll(/class="([^"]*)"/g)].flatMap(m=>m[1].split(/\s+/));assert.deepEqual(classes.filter(c=>/^(card|status-pill|section-kicker|share-btn|dash-tool|meta|head|empty|btn)$|^(survivor|rules|fr|insights)-/.test(c)),[],`${view}: no class of the old look`)
    assert.equal(/Swing|Pick Board|Field status|Attrition|Decision Support|Halted games|commissioner|revision|tracked|\bfeed\b/i.exec(part.replace(/<[^>]+>/g,' '))?.[0],undefined,`${view}: no old wording in the markup`)
    assert.equal(part.split('<h1').length,2);assert.match(part,/<a class="sc-back" href="\.\/\?view=more" data-view-target="more">More<\/a>/)
    assert.equal(/style="/.test(part),false,`${view}: no inline style in the markup`)
  }
  assert.equal(/svFeed|group-survivor-complete|survivor\.css|pool-alerts\.css/.test(html),false,'the old Survivor boxes and both dropped sheets are gone from the page')
  const css=src('screens.css'),mine=css.slice(css.indexOf('==== Field Report'),css.indexOf('==== Wider than a phone'))
  assert.equal(/box-shadow|gradient|blur\(|border-radius:(?!0)|!important|transition|animation/.test(mine.replace(/\n\.sc-tour-pause\{[^}]*\}/,'')),false);for(const m of mine.matchAll(/font(?:-size)?:[^;}]*?(\d+(?:\.\d+)?)px/g))assert(Number(m[1])>=11,`nothing under 11px: ${m[0]}`)
  assert.equal(/#[0-9a-f]{3,8}\b|rgba?\(/i.test(mine),false,'every colour is a token')
})
test('the first visit: each of the four drawings is whole in its stage with air over and under it, the stage is as tall on every card, and the whole card with its buttons fits a 320 x 568 phone',async()=>{
  const sheet=src('screens.css'),rule=sel=>{const at=sheet.indexOf('\n'+sel+'{');assert(at>=0,sel);return sheet.slice(at+sel.length+2,sheet.indexOf('}',at))}
  const px=(sel,prop)=>{const m=new RegExp('(?:^|;)'+prop+':([^;]*)').exec(rule(sel));assert(m,sel+' '+prop);return m[1].split(' ').map(v=>parseFloat(v))}
  // The stage: 132px with its two hairlines, so 130px of room, on every card. Nothing sets it by card, so Next never moves the buttons.
  const stage=px('.sc-tour-stage','height')[0]-2;assert.equal(stage,130);assert.match(rule('.sc-tour-stage'),/^display:flex;align-items:center;height:132px;margin-bottom:6px;overflow:hidden;border-top:1px solid var\(--pc-hair\);border-bottom:1px solid var\(--pc-hair\)$/)
  assert.equal([...sheet.matchAll(/\.sc-tour-stage[^{,]*\{/g)].length,1)
  // The field: the end zone (22px) and two lines of 50px with their footballs. The bench: one line of the field and the paper
  // under it (50px). The chalk: one piece of turf, 100px. A football there is 70px long and 0.58 of that tall, 41px: it has
  // its room in a line, and under the chalk's words (16px letters, 4px and a 2px stroke under them, 5px to the ball).
  const zone=px('.sc-tour-zone','height')[0],yard=px('.sc-tour-yard','height')[0],off=px('.sc-tour-off','height')[0],turf=px('.sc-tour-yard.is-chalk','height')[0],ballLong=parseFloat(/--fb:(\d+)px/.exec(rule('.sc-tour-yard .fb'))[1]),ballTall=Math.ceil(ballLong*.58)
  assert.deepEqual([zone,yard,off,turf,ballLong,ballTall],[22,50,50,100,70,41]);assert(ballTall<=yard-1-8&&ballTall<=off-1-8,'a ball has 4px over and under it in its line');assert(16+4+2+5+ballTall<=turf-16)
  const field=zone+2*yard,bench=yard+off,chalk=turf
  // Picks: three rows of a name with its small football beside squares of 14px, 7px apart, and the tabs (16px letters, 3px over
  // and under) under a 3px rule and 7px, 9px under the rows.
  const gap=px('.sc-tour-pic.is-picks','gap')[0],picks=3*14+2*px('.sc-tour-grid','gap')[0]+gap+(px('.sc-tour-tabs','padding-top')[0]+px('.sc-tour-tabs','border-top')[0]+16+2*px('.sc-tour-tabs b','padding')[0])
  assert.deepEqual({field,bench,chalk,picks},{field:122,bench:100,chalk:100,picks:97})
  for(const [name,high] of Object.entries({field,bench,chalk,picks}))assert(stage-high>=8,name+': '+high+'px in '+stage+', at least 4px of air over and under')
  // A name there is as easy to read as on the field: 13px as the reader sees it, whole on its ball, also on a phone that draws
  // every letter at 80% of what is asked, and never over the ball's edge where letters are drawn larger.
  const {lettering,nameUnits,drawnAt,LEAST,WIDE}=await import('./football.js?v=1');assert.equal(LONG,ballLong,'the script writes the names for the length the sheet gives the ball')
  // The page draws exactly these: the end zone over two lines of the field with the four on them, and so on card by card.
  withStorage(store());const p=await page('home');p.tell(sceneOf(week({games:GAMES}),{now:NOW}));const tour=p.$('tour'),pic=()=>tour.querySelector('.sc-tour-pic')
  assert.deepEqual([pic().className,pic().children.map(n=>n.className),pic().querySelectorAll('.sc-tour-yard').map(y=>y.children.length),pic().parentNode.className],['sc-tour-pic is-field',['sc-tour-zone','sc-tour-turf'],[2,2],'sc-tour-stage'])
  const named=()=>pic().querySelectorAll('.fb').map(b=>[b.textContent,parseFloat(b.style.getPropertyValue('--fb-l'))*ballLong])
  for(const scale of [1,.8,1.3,2]){
    drawnAt(scale);const next=text=>tour.querySelectorAll('button').find(b=>b.textContent===text)
    tour.querySelector('.sc-x').click();p.doc.querySelector('[data-tour-open]').click()
    for(let i=0;i<3;i++){const list=named();assert.equal(list.length,i<2?4:1);for(const [name,asked] of list){const is=asked*scale;assert(is>=LEAST-.05&&is*nameUnits(name)<=WIDE*ballLong+.05,`card ${i+1}, letters drawn at ${scale}: ${name} is ${is}px`);if(scale===1)assert(asked>=10.9,'and the browser check reads it so')}next('Next').click()}
  }
  drawnAt(1);tour.querySelector('.sc-x').click();p.doc.querySelector('[data-tour-open]').click()
  const drawn=[]
  const kinds=[];for(let i=0;i<TOUR.length;i++){kinds.push(pic().className.replace('sc-tour-pic is-',''));drawn.push([pic().querySelectorAll('.fb').map(b=>b.className).join(' '),pic().querySelectorAll('.fb-mark').length]);assert.equal(pic().parentNode,tour.querySelector('.sc-tour-stage'));tour.querySelectorAll('button').find(b=>/^(Next|Done)$/.test(b.textContent)).click()}
  assert.deepEqual(kinds,TOUR.map(c=>c.picture));assert.deepEqual(kinds,['field','bench','chalk','picks'])
  assert.deepEqual(drawn,[['fb fb fb fb',0],['fb fb fb is-out fb is-out',0],['fb',0],['',3]],'the bench holds its two in pencil; the chalk stands over one ball; Picks has names with small footballs')
  // The whole card on a 320 x 568 phone, where it comes up from the foot, counted by hand: the sheet's rule (3) and padding (6),
  // the count and the cross (44), the stage and the 6px under it (138), the title on one line (6+26.4+2: the longest is
  // under the 288px there are), the sentence in its five lines (105+2), the buttons (8+44) and the padding under them (16).
  const {gothicWidth}=await import('./parts.js');for(const c of TOUR)assert(gothicWidth(c.title,24,.015)<=320-32,c.title)
  assert.equal(rule('.sc-tour .sc-sec-head'),'min-height:0;padding:6px 0 2px');assert(sheet.includes('\n@media(max-width:340px){.sc-tour-text{min-height:105px}}\n'));assert.match(rule('.sc-tour-text'),/^min-height:84px;margin:0 0 2px;/)
  assert.equal(rule('.sc-tour .sc-actions'),'flex-wrap:nowrap;margin-top:8px');assert.equal(rule('.sc-dialog-sheet'),'padding:6px 16px 16px');assert.match(rule('.sc-tour-top'),/;min-height:44px$/)
  const card=3+6+44+(132+6)+(6+24*1.1+2)+(105+2)+(8+44)+16;assert.equal(Math.round(card*10)/10,400.4);assert(card<=568-24,'inside the most a sheet may be high there (100dvh - 24px)')
})
