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
import {EDGES,PARTS,READS,SCREENS,edge,feedOf,headFaults,lettered,measure,parted,pushed,strayed} from './page-reads.mjs'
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
    // Two drawings are laid out in pixels and drawn again 150 ms after the window's width changed: the tiebreak on Standings and the
    // lanes on What if. They are looked at as they then stand, as on a phone, whose width was never another.
    await page.setViewportSize({width,height:844});await page.waitForTimeout(view==='standings'||view==='whatif'?260:60)
    const {bad,look}=await page.evaluate(measure)
    for(const x of bad)faults.push(`${view}, ${feed}, ${scheme}, ${width}px: ${x}`)
    for(const x of look)looked.add(x)
    if(view==='picks')for(const x of await page.evaluate(parted))faults.push(`picks, ${feed}, ${scheme}, ${width}px: "${x}" stands on two lines`)
    if(shots&&(width===320||width===411)){await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(shots,`${view}-${feed}-${scheme}-${width}.png`),fullPage:true})}
   }
   await page.setViewportSize({width:411,height:844})
  }
  assert.deepEqual(errors,[],`${feed}, ${scheme}: page errors`)
  await context.close();console.log(`looked at ${Object.keys(SCREENS).length} screens at ${WIDTHS.length} widths: ${feed}, ${scheme}`)
 }
 // Every screen again on a page that was opened at its width and never had another, as a phone's is: nothing on it reaches past the
 // screen, and it cannot be pushed to the side. After a change of width Safari's engine fits the page again and would hide it.
 for(const width of WIDTHS){
  const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block',timezoneId:'America/New_York',locale:'en-US',reducedMotion:'reduce'})
  await context.addInitScript(()=>{try{localStorage.setItem('poolcenter.tour.v1','seen')}catch{}})
  await serveSite(context,{root:resolve(import.meta.dirname,'../..'),field:260,feed:'live'})
  const page=await context.newPage();await page.goto(ORIGIN+'/nfl-pool/?view=home');await page.waitForFunction(READS.ready,null,{timeout:15000});await page.evaluate(()=>document.fonts.ready)
  for(const [view,under] of Object.entries(SCREENS)){
   for(const to of [under,view].filter(Boolean))await page.locator(`[data-view-target="${to}"]:visible`).first().click()
   await page.waitForTimeout(300)
   const by=await page.evaluate(pushed);if(by>0)faults.push(`${view}, opened at ${width}px: the page can be pushed ${by}px to the side`)
  }
  // The head every screen shares, with the letters alone made larger as a phone's text size makes them: the week stays whole, the
  // name gives way by whole words, and the page is no wider for it.
  for(const times of [1.3,1.7,2])for(const x of headFaults(await page.evaluate(lettered,times)))faults.push(`the head, opened at ${width}px, ${x}`)
  await context.close()
 }
 console.log(`opened at ${WIDTHS.length} widths and pushed to the side on ${Object.keys(SCREENS).length} screens, and the head read with larger letters`)
 // Standings with guesses and totals that fill the tiebreak line to its ends: no number and no label of it leaves the screen, by its
 // words or by its box, and the page is no wider than the screen.
 for(const ends of EDGES){
  const {config,facts}=edge(ends),context=await browser.newContext({viewport:{width:WIDTHS[0],height:844},serviceWorkers:'block',timezoneId:'America/New_York',locale:'en-US',reducedMotion:'reduce'})
  await context.addInitScript(()=>{try{localStorage.setItem('poolcenter.tour.v1','seen')}catch{}})
  await serveSite(context,{root:resolve(import.meta.dirname,'../..'),config,feed:()=>feedOf(facts)})
  const page=await context.newPage(),words=`standings, highest guess ${ends[0]}, ${ends[1]===null?'before kickoff':'total '+ends[1]}`
  await page.goto(ORIGIN+'/nfl-pool/?view=home');await page.waitForFunction(READS.ready,null,{timeout:15000});await page.evaluate(()=>document.fonts.ready)
  await page.locator('[data-view-target="standings"]:visible').first().click();await page.waitForTimeout(300)
  const by=await page.evaluate(pushed);if(by>0)faults.push(`${words}, opened at ${WIDTHS[0]}px: the page can be pushed ${by}px to the side`)
  assert.equal(await page.locator(PARTS.standings.total).count(),ends[1]===null?0:1,words+': the label of the total')
  for(const width of WIDTHS){
   await page.setViewportSize({width,height:844});await page.waitForTimeout(260)
   for(const x of [...(await page.evaluate(measure)).bad,...await page.evaluate(strayed)])faults.push(`${words}, ${width}px: ${x}`)
   if(shots&&width===390)await page.locator('#standTiebreak').screenshot({path:join(shots,`tiebreak-${ends.join('-')}.png`)})
  }
  await context.close()
 }
 console.log(`looked at the tiebreak line full to its ends: ${EDGES.length} weeks at ${WIDTHS.length} widths`)
}finally{await browser.close()}
if(looked.size)console.log('LOOK (smaller than 44 px, for a person to judge): '+[...looked].join('; '))
if(faults.length){console.error(`${faults.length} faults\n`+faults.join('\n'));process.exitCode=1}else console.log('PASS every word whole, every name in its own letters, every control 44 px tall and on the screen')
