// The owner's test page in a real browser, as a phone shows it: the field on Home at rest, at every stop of its tour, while a
// score is told and when a ball is pressed. This is the page the owner opens (test-support/test-page/make.mjs builds it here, from
// this checkout), so what passes here is what they see. Every frame is looked at (page-reads.mjs, tourWatch): nothing cut by the
// window or by the card, the card only while the camera stands, the words, the light and the view on the same ball, first place in
// sight while a score is said, turf down to the foot, and the games strip and the cards over the tabs. A picture
// is kept of the field at rest, halfway to each stop, and at each stop, for a person to look at.
//   node nfl-pool/acceptance/field-tour-browser.mjs [--engine webkit] [--screenshots <dir>] [--jobs 3]
// SIMULATED, stated plainly: a phone is a viewport. Each width is looked at with letters as asked, on paper, and with letters drawn
// at four fifths, in the dark: that is a phone whose text size is set small, as the owner's is. It is made here by a size-adjust on
// the page's two typefaces and by line heights at four fifths, which leaves every box, pixel and em as they were, as Android does.
// The field keeps its time on the browser's own animation clock, so this waits in real time: about eight minutes with three jobs.
import {createServer} from 'node:http'
import {mkdirSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {extname,join,normalize,resolve} from 'node:path'
import {fieldBoxes,fieldFaults,tourWatch} from './page-reads.mjs'
import {make} from '../test-support/test-page/make.mjs'
const arg=name=>{const i=process.argv.indexOf('--'+name);return i<0?null:process.argv[i+1]},engine=arg('engine')||'chromium',shots=arg('screenshots')&&resolve(arg('screenshots')),jobs=Number(arg('jobs'))||3
if(!['chromium','webkit'].includes(engine))throw new Error('--engine is chromium or webkit')
if(shots)mkdirSync(shots,{recursive:true})
// The height is what a phone of that width leaves the page: at 412 px the owner's own screen, in the app they open it in.
const PHONES=[[360,700],[412,747],[430,830]],LETTERS=[[1,'light'],[.8,'dark']]
// And one low screen, 360 x 640 for the page itself under the test page's own bar: there a score's card has the least room.
const LOW=[['live',360,696],['sunday',360,696]].map(([moment,width,height])=>({width,height,letters:1,scheme:'light',moment,low:true}))
// Each moment: whether every stop of the tour must have been seen, and how long it is watched at most, in seconds.
const MOMENTS={pre:[true,80],live:[true,80],final:[true,80],sunday:[false,95],auto:[false,95]}
const NAMES={pre:'before kickoff',live:'two games left',final:'week over',sunday:'full Sunday, playing by itself',auto:'two games left, playing by itself'}

// ---- The test page on this machine: /page/ as it is, /small/ with the letters at four fifths.
const TYPES={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json'}
export function serve(root){
  return createServer((ask,answer)=>{
    const [,look,rest]=/^\/(page|small)\/(.*)$/.exec(decodeURIComponent(new URL(ask.url,'http://x').pathname))||[],file=rest==null?null:normalize(join(root,rest||'index.html'))
    try{
      if(!file?.startsWith(root))throw new Error('no such page')
      let body=readFileSync(file)
      if(look==='small'&&file.endsWith('.css')){
        let text=body.toString();const less=n=>String(Math.round(n*800)/1000)
        if(file.endsWith('pool-center.css')){const faces=text.split('@font-face{');if(faces.length!==3)throw new Error('the page has two typefaces');text=faces.join('@font-face{size-adjust:80%;')}
        text=text.replace(/(\bfont:[^;{}]*?\/)(\d*\.?\d+)(px)?(?=\s)/g,(_,a,n,px='')=>a+less(n)+px).replace(/(\bline-height:)(\d*\.?\d+)(px)?(?=[;}])/g,(_,a,n,px='')=>a+less(n)+px)
        body=Buffer.from(text)
      }
      answer.writeHead(200,{'content-type':TYPES[extname(file)]||'application/octet-stream','cache-control':'no-store'}).end(body)
    }catch{answer.writeHead(404).end()}
  })
}

async function run(){
  const root=mkdtempSync(join(tmpdir(),'field-tour-'));make(root)
  const server=serve(root);await new Promise(done=>server.listen(0,'127.0.0.1',done));const origin='http://127.0.0.1:'+server.address().port
  const browser=await createRequire(import.meta.url)('playwright')[engine].launch(),faults=[],rows=[];console.log(`${engine} ${browser.version()}`)
  const looks=[];for(const [width,height] of PHONES)for(const [letters,scheme] of LETTERS)for(const moment of Object.keys(MOMENTS))looks.push({width,height,letters,scheme,moment})
  looks.push(...LOW)
  // The owner's own phone first: 412 px, small letters, the moment the page opens with.
  looks.sort((a,b)=>(b.width===412)-(a.width===412)||a.letters-b.letters||(b.moment==='auto')-(a.moment==='auto'))
  async function one({width,height,letters,scheme,moment,low}){
    const words=`${NAMES[moment]}, ${width} px${low?' and '+height+' px high':''}, letters ${letters*100}%, ${scheme}`,slug=`${width}-${letters===1?'k100':'k80'}-${low?'low-':''}${moment}`,say=x=>faults.push(`${words}: ${x}`),errors=[]
    const context=await browser.newContext({viewport:{width,height},colorScheme:scheme,reducedMotion:'no-preference',deviceScaleFactor:shots?2:1,serviceWorkers:'block',timezoneId:'America/New_York',locale:'en-US'})
    try{
      await context.addInitScript(moment=>{
        try{localStorage.setItem('poolcenter.tour.v1','seen');sessionStorage.setItem('sample.moment',moment)}catch{}
        window.pageErrors=[];addEventListener('error',e=>{if(e.target===window||e.message)window.pageErrors.push(e.message||'an error without words')},true);addEventListener('unhandledrejection',e=>window.pageErrors.push(String(e.reason?.message??e.reason)))
      },moment)
      const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message))
      await page.goto(`${origin}/${letters===1?'page':'small'}/index.html`)
      const inner=await (await page.waitForSelector('#app')).contentFrame()
      const wait=(read,arg,timeout,words)=>inner.waitForFunction(read,arg,{timeout,polling:50}).then(()=>true,()=>{if(words)say(words);return false})
      if(!await wait(()=>document.querySelector('#homeField .fbf:not([hidden]) .fbf-ball')&&document.querySelector('#homeField .fbf-win').clientWidth>0,null,20000,'the field never came'))return
      await inner.evaluate(()=>document.fonts.ready);await page.waitForTimeout(150)
      await inner.evaluate(tourWatch)
      const shot=async name=>{if(shots)await page.screenshot({path:join(shots,`${slug}-${name}.png`)}).catch(()=>{})}
      // At rest: the whole field, before the first stop. Every name whole, no ball over a ball, no word over a ball, nothing past the window.
      if(await wait(()=>document.querySelector('#homeField .fbf').dataset.tour==='rest',null,8000,'the field was to stand still first')){
        await shot('0-rest');for(const x of fieldFaults(await inner.evaluate(fieldBoxes)))say('at rest, '+x)
        const seen=await inner.evaluate(()=>{
          const f=document.querySelector('#homeField .fbf'),range=document.createRange(),line=f.querySelector('.fbf-answer'),size=n=>n&&getComputedStyle(n).fontSize;range.selectNodeContents(line)
          return{left:range.getBoundingClientRect().left,gutter:parseFloat(getComputedStyle(document.querySelector('.app-shell')).paddingLeft),scale:parseFloat(f.style.getPropertyValue('--fbf-ls'))||1,need:size(f.querySelector('.fbf-chalk-need')),teams:size(f.querySelector('.fbf-chalk-teams')),wide:document.documentElement.scrollWidth,screen:innerWidth,foot:Math.round(f.querySelector('.fbf-win').getBoundingClientRect().bottom-Math.min(innerHeight,document.querySelector('.bottom-nav').getBoundingClientRect().top))}})
        if(Math.abs(seen.left-seen.gutter)>3)say(`the answer starts at ${seen.left}px, not at the page's edge of ${seen.gutter}px`)
        if(Math.abs(seen.scale-letters)>.04)say(`the field takes its letters to be drawn at ${seen.scale} of what is asked; they are drawn at ${letters}`)
        if(seen.need!==seen.teams)say(`NEED is ${seen.need} and the teams beside it are ${seen.teams}`)
        if(seen.foot>1)say(`the foot of the field is ${seen.foot}px under the tabs or the screen's edge`)
        if(seen.wide>seen.screen)say(`the page is ${seen.wide}px wide on a screen of ${seen.screen}px`)
      }
      // The menu of the test page: the chosen moment is written whole.
      const menu=await page.evaluate(()=>{const s=document.getElementById('state'),c=getComputedStyle(s),t=document.createElement('canvas').getContext('2d');t.font=`${c.fontWeight} ${c.fontSize} ${c.fontFamily}`;return[s.selectedOptions[0].text,t.measureText(s.selectedOptions[0].text).width,s.clientWidth-parseFloat(c.paddingLeft)-parseFloat(c.paddingRight)]})
      if(menu[1]>menu[2]+1)say(`"${menu[0]}" needs ${Math.round(menu[1])}px in the menu and has ${Math.round(menu[2])}px`)
      // The tour: a picture halfway to each stop and one at the stop.
      const [every,most]=MOMENTS[moment],until=Date.now()+most*1000,stops=()=>inner.evaluate(()=>window.fieldTour.stops.map(s=>[s.who,s.says.join(' / ')])),want=await inner.evaluate(()=>[...document.querySelectorAll('#homeField .fbf-ball .fb-name')].map(n=>n.textContent)),slugs=who=>who.toLowerCase().replace(/[^a-z]+/g,'')
      let n=0,shown=[]
      while(Date.now()<until){
        const left=until-Date.now(),more=n
        if(!await wait(n=>window.fieldTour.stops.length>n||document.querySelector('#homeField .fbf').dataset.cam==='away'&&document.querySelector('#homeField .fbf').dataset.card==='down'&&document.querySelector('#homeField .fbf').dataset.tour==='go',more,left))break
        if((await stops()).length===n){await page.waitForTimeout(450);await shot(`${n+1}-a-on-the-way`);if(!await wait(n=>window.fieldTour.stops.length>n,n,Math.min(6000,Math.max(1,until-Date.now()))))continue}
        shown=await stops();n=shown.length;await shot(`${n}-b-${slugs(shown[n-1][0])}`)
        if(every&&want.every(name=>shown.some(s=>s[0]===name)))break
      }
      const missing=every?want.filter(name=>!shown.some(s=>s[0]===name)):[];if(missing.length)say(`no stop was shown for ${missing.join(', ')} in ${most} s; shown: ${shown.map(s=>s[0]).join(', ')||'none'}`)
      if(!shown.length)say('the tour never came to a stop')
      // A score, by the button of the test page; and a ball pressed, and pressed again.
      if(moment==='live'){await page.click('#lead');if(await wait(()=>document.querySelector('#homeField .fbf').dataset.step==='game'&&document.querySelector('#homeField .fbf').dataset.card==='up',null,9000)){await page.waitForTimeout(300);await shot('x-score')}else say('a score was asked for and never told on its card');await page.waitForTimeout(11000);await shot('y-after-the-score')}
      // The ball the camera is on is tapped, as a person does who wants to read on: the camera comes home, and its own words come
      // and stay. A tap beside it puts them away. Then the first ball, in the whole field.
      if(moment==='final'&&n){
        const pressed=async(name,words)=>{
          const ball=inner.locator('#homeField .fbf-ball').nth(want.indexOf(name));await ball.click({timeout:8000,force:true})
          if(!await wait(name=>{const f=document.querySelector('#homeField .fbf');return f.dataset.tour==='show'&&f.dataset.card==='up'&&f.querySelector('.fbf-who').textContent===name},name,9000,`${name}'s ball was tapped ${words}, and its words never came`))return
          await page.waitForTimeout(500);await shot(`z-tapped-${slugs(name)}`);await inner.locator('#homeField .fbf-answer').click({force:true})
          await wait(()=>{const f=document.querySelector('#homeField .fbf');return f.dataset.tour==='rest'&&f.dataset.cam==='home'&&f.dataset.card==='down'},null,9000,`a tap beside ${name}'s ball did not put its words away`);await page.waitForTimeout(400)
        }
        const last=shown[n-1][0];if(want.includes(last))await pressed(last,'while the camera was on it');await pressed(want.find(name=>name!==last),'in the whole field')
      }
      // The four cards of a first visit, as "Show me around again" opens them: every name on a football in letters of 13 px as they
      // are seen, and whole on its ball.
      if(moment==='pre'){
        await inner.evaluate(()=>{window.fieldTour.stop=true;document.querySelector('[data-tour-open]').click()})
        if(await wait(()=>!!document.querySelector('dialog.sc-tour')?.open,null,4000,'the cards of a first visit never opened'))for(let card=1;card<=4;card++){
          await page.waitForTimeout(150);await shot(`v-first-visit-${card}`)
          const names=await inner.evaluate(()=>{const range=document.createRange();return[...document.querySelectorAll('dialog.sc-tour .fb-name')].map(n=>{range.selectNodeContents(n);return[n.textContent,parseFloat(getComputedStyle(n).fontSize),range.getBoundingClientRect().width,n.parentElement.getBoundingClientRect().width]})})
          if(names.length!==[4,4,1,0][card-1])say(`card ${card} of the first visit has ${names.length} footballs`)
          for(const [name,size,wide,ball] of names){
            if(size*letters<12.9)say(`card ${card} of the first visit: ${name} is in letters of ${Math.round(size*letters*10)/10}px as they are seen`)
            if(wide>ball*.76)say(`card ${card} of the first visit: ${name} is ${Math.round(wide)}px wide on a ball of ${Math.round(ball)}px`)
          }
          await inner.locator('dialog.sc-tour .sc-btn.is-ink').click({timeout:4000})
        }
      }
      const end=await inner.evaluate(()=>{window.fieldTour.stop=true;return{...window.fieldTour,errors:window.pageErrors}}),note=await page.locator('#note').evaluate(n=>n.hidden?'':n.textContent)
      for(const x of end.faults)say(x)
      if(end.widths.length>1)say(`the picture was laid out at ${end.widths.join(', then ')}`)
      for(const x of new Set([...errors,...end.errors,...await page.evaluate(()=>window.pageErrors)]))say('page error: '+x)
      if(note)say(`the test page says: "${note}"`)
      if((moment==='live'||moment==='sunday')&&!end.news.length)say('no score was seen to be told')
      for(const ms of end.news)if(ms<2000)say(`the card of a score stood for ${ms} ms, which is too short to read`)
      if(end.frames<60)say(`only ${end.frames} frames were looked at`)
      rows.push(`${words}: ${end.frames} frames, stops ${end.stops.map(s=>s.who).join(', ')}`)
    }catch(error){say(String(error?.message??error).split('\n')[0])}
    finally{await context.close()}
  }
  const queue=looks.slice();await Promise.all(Array.from({length:jobs},async()=>{for(let next=queue.shift();next;next=queue.shift())await one(next)}))
  await browser.close();server.close();rmSync(root,{recursive:true,force:true})
  console.log(rows.sort().join('\n'))
  if(faults.length){console.error(`FAIL the field on the test page: ${faults.length} faults\n`+faults.join('\n'));process.exitCode=1}
  else console.log(`PASS the field on the test page, ${looks.length} pages: as wide as the screen; at rest it is on the screen whole; on the way and at every stop nothing is cut; the card is only seen while the camera stands and names the one bright ball; a score's card leaves first place in sight and stands long enough to be read; turf down to the foot; the games strip over the tabs; no page error`)
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename))await run()
