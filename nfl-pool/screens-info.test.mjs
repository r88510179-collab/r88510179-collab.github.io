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
  const p=await page('sheet');let made=0;const create=p.doc.createElement;p.doc.createElement=tag=>{made++;assert(['li','span','a','div','dt','dd','tr','td','th'].includes(tag),`no <${tag}> is made for a correction`);return create(tag)}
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
