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
