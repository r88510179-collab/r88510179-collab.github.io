// Every screen of the page on every width a phone has, light and dark: no word cut off or off the screen, names in their own
// letters, what is pressed 44px tall, no page error. Synthetic data, no network (synthetic-week.mjs); what is measured is in
// page-reads.mjs. A week that is over fills the most of every screen; a week with a game on fills the rest.
//   node nfl-pool/acceptance/field-browser.mjs [--engine webkit] [--screenshots <dir>]
// SIMULATED, stated plainly: a phone here is a viewport in Chromium or WebKit; no device.
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {ORIGIN,serveSite} from './synthetic-week.mjs'
import {PARTS,READS,SCREENS,measure} from './page-reads.mjs'
const arg=name=>{const i=process.argv.indexOf('--'+name);return i<0?null:process.argv[i+1]},engine=arg('engine')||'chromium',shots=arg('screenshots')&&resolve(arg('screenshots'))
assert(['chromium','webkit'].includes(engine),'--engine is chromium or webkit')
if(shots)mkdirSync(shots,{recursive:true})
const WIDTHS=[320,344,360,375,384,390,411,412,430],browser=await createRequire(import.meta.url)('playwright')[engine].launch(),faults=[],looked=new Set()
console.log(`${engine} ${browser.version()}`)
try{
 for(const feed of ['final','live'])for(const scheme of ['light','dark']){
  const context=await browser.newContext({viewport:{width:411,height:844},colorScheme:scheme,deviceScaleFactor:shots?2:1,serviceWorkers:'block',timezoneId:'America/New_York',locale:'en-US',reducedMotion:'reduce'})
  await context.addInitScript(()=>{try{localStorage.setItem('poolcenter.tour.v1','seen')}catch{}})
  await serveSite(context,{root:resolve(import.meta.dirname,'../..'),field:260,feed})
  const page=await context.newPage(),errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(ORIGIN+'/nfl-pool/?view=home');await page.waitForFunction(READS.ready,null,{timeout:15000});await page.evaluate(()=>document.fonts.ready)
  for(const [view,under] of Object.entries(SCREENS)){
   for(const to of [under,view].filter(Boolean))await page.locator(`[data-view-target="${to}"]:visible`).first().click()
   assert.equal(await page.locator('body').getAttribute('data-view'),view)
   // Survivor's archive and the alerts are read after the screen opens; the rest is there at once.
   await page.waitForTimeout(view==='survivor'||view==='alerts'?800:200)
   if(view==='picks')await page.locator(PARTS.picks.game).first().click()
   for(const width of WIDTHS){
    await page.setViewportSize({width,height:844});await page.waitForTimeout(60)
    const {bad,look}=await page.evaluate(measure)
    for(const x of bad)faults.push(`${view}, ${feed}, ${scheme}, ${width}px: ${x}`)
    for(const x of look)looked.add(x)
    if(shots&&(width===320||width===411)){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(shots,`${view}-${feed}-${scheme}-${width}.png`),fullPage:true})}
   }
   await page.setViewportSize({width:411,height:844})
  }
  assert.deepEqual(errors,[],`${feed}, ${scheme}: page errors`)
  await context.close();console.log(`looked at ${Object.keys(SCREENS).length} screens at ${WIDTHS.length} widths: ${feed}, ${scheme}`)
 }
}finally{await browser.close()}
if(looked.size)console.log('LOOK (smaller than 44 px, for a person to judge): '+[...looked].join('; '))
if(faults.length){console.error(`${faults.length} faults\n`+faults.join('\n'));process.exitCode=1}else console.log('PASS every word whole, every name in its own letters, every control 44 px tall and on the screen')
