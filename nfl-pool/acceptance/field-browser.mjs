import {createRequire} from 'node:module'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
import {ORIGIN,serveSite} from './synthetic-week.mjs'
const browser=await createRequire(import.meta.url)('playwright').chromium.launch()
try{
 for(const width of [375,390,430]){
  const context=await browser.newContext({viewport:{width,height:800},colorScheme:width===390?'dark':'light',serviceWorkers:'block'})
  await serveSite(context,{root:resolve(import.meta.dirname,'../..'),field:260,feed:'final'})
  const p=await context.newPage(),errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  await p.goto(ORIGIN+'/nfl-pool/')
  await p.waitForSelector('#overallLead button:visible',{timeout:5000})
  assert.equal(await p.locator('body').getAttribute('data-view'),'standings')
  const rows=p.locator('#overallField .ff-row'), lead=p.locator('#overallLead button')
  assert.equal(await rows.count(),264)
  assert(await rows.first().isVisible())
  assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  const original=await lead.textContent()
  if(process.env.FIELD_CAPTURE)await p.screenshot({path:process.env.FIELD_CAPTURE+'/p'+width+'.png'})
  await p.fill('#overallField input','field-0255')
  assert.equal(await rows.count(),1)
  await rows.first().click()
  assert.match(await p.locator('#overallLead div').textContent(),/Following.*field-0255/)
  await p.fill('#overallField input','')
  await p.selectOption('#overallField select',{label:'Group'})
  assert.equal(await rows.count(),4)
  assert.equal(await lead.textContent(),original)
  await lead.click()
  assert.equal(await rows.count(),await p.locator('.ff-row.first').count())
  assert.deepEqual(errors,[])
  await context.close()
  console.log('Personal',width,'passed')
 }
}finally{await browser.close()}
