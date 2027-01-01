// The full field while games are played, on the real page with made-up data and no network: 264 and 512 entries, from 44 points in the
// tiebreak game to 47, with exact ties, missing and zero predictions, a suspended game, a void, scores that stop, and the finals. Every
// row the page draws is compared with a count made here, from the published picks and the scores alone. Then the football field on
// Home, at four widths in four moments of a week, light and dark: what is drawn where, whether the leather is painted, the tour,
// Pause, less motion, a tab out of sight, a score that moves a ball, a ball that is pressed, the strip, and letters twice as large.
//   node nfl-pool/acceptance/live-field-browser.mjs [--engine webkit] [--commercial <checkout>] [--axe <axe.min.js>] [--screenshots <dir>]
// SIMULATED, stated plainly: a phone is a viewport, a tab out of sight is the page told so (document.hidden), and larger letters are
// the letters made larger by this script, as page-reads.mjs says at fieldLetters. No device.
// The page's own clock is this script's (scores are asked for by moving it on), but the field keeps its time on the browser's
// animation clock, which nobody can move: it stands still for four seconds, a stop of its tour is six and a score is told in
// under four, so the part about the field waits for those in real time, some ten minutes for its sixteen pages in one engine. Its faults do not stop
// the run: they are listed where that part ends, and the script then ends with a failure.
// The page is first checked as it ships: it follows the protected score feed and opens no other connection. With --commercial, a copy
// that differs only by an address for the shared score channel is then fed by the real score hub of that checkout (live-scores/).
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {Worker} from 'node:worker_threads'
import {MATCHUPS,ORIGIN,WEEK,serveSite} from './synthetic-week.mjs'
import {FACTS,FILTERS,MOMENTS,OTHER,PARTS,READS,TABS,TB,covered,differences,feedOf,fieldBoxes,fieldFaults,fieldLetters,fieldLie,fieldMoving,fieldSeen,fieldWatch,leather,measure,played,pushed,recount,rulingsOf,saysLive,still,week} from './page-reads.mjs'
const arg=name=>{const i=process.argv.indexOf('--'+name);return i<0?null:resolve(process.argv[i+1])}
const engine=process.argv.includes('--engine')?process.argv[process.argv.indexOf('--engine')+1]:'chromium'
assert(['chromium','webkit'].includes(engine),'--engine is chromium or webkit')
const root=resolve(import.meta.dirname,'../..'),commercial=arg('commercial'),shots=arg('screenshots'),axeSource=arg('axe')&&readFileSync(arg('axe'),'utf8')
const HOUR=3600000,ADDRESS='wss://scores.invalid/scores'
// The week that is played, the count of every place, and what is read off the page are in page-reads.mjs. acceptance-reads.test.mjs
// runs the same reads and the same count on the same week in Node, so this script is spent on what only a browser can show.
const {at44,at47,leading,held,voided,at50,end,between,early,sunday}=FACTS,P=PARTS.standings,H=PARTS.home
async function agrees(page,facts,options,words){
  const want=recount(page.pool.config,facts,options),bad=differences(want,await page.evaluate(READS.entries))
  assert.deepEqual(bad.slice(0,5),[],`${words}: ${bad.length} rows differ`)
  assert.equal((await page.evaluate(READS.stand)).first,want.first,`${words}: who is in the end zone of Standings`)
  return want
}
// How the places are to be read is said in a line over the list of Standings, why what can still happen is not said under
// it, and the tiebreak game's total in the tiebreak's heading (screen-standings.js). Standings writes them while it is on
// screen, so they are awaited there. want: a pattern for each part that is awaited, as READS.stand names them.
const whole=text=>'^'+text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'$'
const stands=(page,want)=>page.waitForFunction(`(want=>{const said=(${READS.stand})();return Object.keys(want).every(part=>new RegExp(want[part]).test(said[part]))})(${JSON.stringify(want)})`,null,{timeout:8000})
  .catch(async()=>assert.fail(`${JSON.stringify(want)} was awaited on Standings; the page says ${JSON.stringify(await page.evaluate(READS.stand))}`))
const NOW='As it stands now. Official when every game is final.',HOLD='What can still happen is not said while a game is on hold.',OLD='Last known. What can still happen is not said while scores are old.'
const live=(total,why='')=>({note:whole(NOW),total:` total so far: ${total}$`,why:whole(why)})
// The field on Home is awaited by what it says of itself (READS.field): want gives the parts and what each must be.
const tourOf=field=>field&&{tour:field.tour,step:field.step,glide:field.glide,paused:field.paused,answer:field.answer,news:field.news}
const fielded=(page,want,words='the field')=>page.waitForFunction(`(want=>{const field=(${READS.field})();return!!field&&Object.keys(want).every(part=>field[part]===want[part])})(${JSON.stringify(want)})`,null,{timeout:8000,polling:50})
  .catch(async()=>assert.fail(`${words}: ${JSON.stringify(want)} was awaited; the field says ${JSON.stringify(tourOf(await page.evaluate(READS.field)))}`))
// A part of the tour. The whole field stands for four seconds first, one stop is six, and after a touch the field rests for
// fifteen before it goes on.
const touring=(page,part,words='the field')=>page.waitForFunction(([field,part])=>document.querySelector(field)?.dataset.tour===part,[H.field,part],{timeout:25000,polling:50})
  .catch(async()=>assert.fail(`${words}: the tour was awaited at "${part}"; the field says ${JSON.stringify(tourOf(await page.evaluate(READS.field)))}`))
// The card of a stop, wholly up: it rises for a moment after the camera has come to rest, and only then has it its place.
const cardUp=(page,words)=>page.waitForFunction(card=>{const n=document.querySelector(card);return parseFloat(getComputedStyle(n).opacity)>.97&&!n.getAnimations().length},H.card,{timeout:4000,polling:50}).catch(()=>assert.fail(words+': the card was to come up'))
// While the camera of the tour is close it draws the picture larger than it is, on purpose and inside its own window: what the
// window then leaves out is not a word cut off. What is on the picture is measured at rest.
const CAMERA=/ is cut off by div\.fbf-win /,CRAWL=/ is cut off by a\.fbf-strip /
// Home with the scores in and the field laid out for the window it has now.
const laid=page=>page.waitForFunction(READS.laid,null,{timeout:8000}).catch(async()=>assert.fail(`the field was to lay itself out for its window; its picture is ${await page.locator(H.pic).evaluate(n=>n.style.width||'not laid out')} wide in a window of ${await page.locator(H.win).evaluate(n=>n.clientWidth)}px`))
const home=async page=>{await page.waitForFunction(READS.ready,null,{timeout:15000});await page.evaluate(()=>document.fonts.ready);await laid(page)}
const tab=async(page,view)=>{await page.locator(`#tabs [data-view-target="${view}"]`).click();assert.equal(await page.locator('body').getAttribute('data-view'),view);if(view==='home')await home(page)}

const browser=await createRequire(import.meta.url)('playwright')[engine].launch()
console.log(`${engine} ${browser.version()}`)
const sockets=[],outside=[],errors=[],looked=new Set();let hub=null
// view: the screen the address names. '' names none, and the app then opens on Home. A page on Standings has every entry listed.
async function open(size,{width=390,height=844,scheme='light',motion='no-preference',view='standings',channel=false,unread=false,first=false,facts}){
  const context=await browser.newContext({viewport:{width,height},colorScheme:scheme,reducedMotion:motion,deviceScaleFactor:shots?2:1,serviceWorkers:'block',timezoneId:'America/New_York',locale:'en-US'})
  // The four cards of a first visit are looked at once (first); every other page is one that has seen them.
  if(!first)await context.addInitScript(()=>{try{localStorage.setItem('poolcenter.tour.v1','seen')}catch{}})
  const pool={config:week(size),facts,unread}
  context.on('request',r=>{if(!/^(https:\/\/(r88510179-collab\.github\.io|[a-z0-9.-]*(neonauth|apirest|nflscores2|espncdn)[a-z0-9.-]*)\/|data:|blob:)/.test(r.url()))outside.push(r.url())})
  await serveSite(context,{root,config:pool.config,feed:()=>feedOf(pool.facts),rulings:()=>pool.unread?null:rulingsOf(pool.facts??pool.ruled)})
  await context.routeWebSocket(/.*/,ws=>{
    const link={url:ws.url(),sent:[]};sockets.push(link);ws.onMessage(frame=>link.sent.push(frame))
    return hub?hub.connect(ws):ws.close({code:1013})
  })
  if(channel)await context.route('**/weekly-field.js*',route=>{
    const text=readFileSync(join(root,'nfl-pool/weekly-field.js'),'utf8'),off="const SCORE_CHANNEL_URL=''\n"
    assert.equal(text.split(off).length,2,'the shipped page declares its address once, and it is empty')
    return route.fulfill({contentType:'text/javascript',body:text.replace(off,`const SCORE_CHANNEL_URL='${ADDRESS}'\n`)})
  })
  const page=await context.newPage()
  page.on('pageerror',e=>errors.push(e.message))
  page.pool=pool
  await page.clock.install()
  await page.goto(ORIGIN+'/nfl-pool/'+(view?'?view='+view:''))
  await page.evaluate(()=>{window.sameVisit=true})
  await page.waitForFunction(view=>document.body.dataset.view===view,view||'home',{timeout:8000}).catch(async()=>assert.fail(`${view?'the address names '+view:'an address that names no screen opens on Home'}; the page shows ${await page.locator('body').getAttribute('data-view')}`))
  if(view==='standings'&&!first&&!unread){await page.locator(P.all).click();await page.waitForFunction(([row,n])=>document.querySelectorAll(row).length===n,[P.row,size],{timeout:8000})}
  if(view!=='standings'&&!first)await home(page)
  return page
}
const passed=words=>console.log('PASS '+words)
const shot=async(page,name)=>{if(shots){mkdirSync(shots,{recursive:true});await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(shots,name+'.png')})}}
try{
  // ---- The field on Home: before kickoff, with many games on, with few, and when the week is over (MOMENTS), each at 320, 360,
  // 412 and 768 px on a page that was opened at that width, light and dark. This part comes first and keeps what it finds: a
  // fault is told at its end and the look goes on, so that one thing wrong on one page hides neither the rest of the field nor
  // the parts after it.
  {
    const faults=[],WIDTHS=[320,360,412,768]
    const same=(got,want,words)=>{try{assert.deepEqual(got,want)}catch{faults.push(`${words}: the page gives ${JSON.stringify(got)}, where ${JSON.stringify(want)} was to be`)}}
    // The picture at rest, read and judged (page-reads.mjs: every name whole on its ball and inside the window, no ball over a
    // ball, no word painted over a ball).
    const look=async(page,words)=>{const read=await page.evaluate(fieldBoxes);for(const x of fieldFaults(read))faults.push(`${words}: ${x}`);return read}
    // Less motion: the tour is off and the camera at home, at once. Motion welcome: the tour starts from the whole field.
    const calm=async(page,scheme,words)=>{await page.emulateMedia({colorScheme:scheme,reducedMotion:'reduce'});await fielded(page,{tour:'off',step:''},words);await page.evaluate(()=>scrollTo(0,0))}
    const moving=async(page,words)=>{await page.emulateMedia({colorScheme:'light',reducedMotion:'no-preference'});await page.evaluate(()=>scrollTo(0,0));await touring(page,'pick',words)}
    // A score: the feed has it, and the page asks for it by itself every ten seconds. The field says each score once, for
    // screen readers (news), in the same breath as it draws the new picture or starts to tell it.
    const told=(page,before,words)=>page.waitForFunction(`(before=>{const news=(${READS.field})()?.news;return!!news&&news!==before})(${JSON.stringify(before)})`,null,{timeout:8000,polling:50})
      .catch(async()=>assert.fail(`${words}: a score was to be said; the field says ${JSON.stringify(tourOf(await page.evaluate(READS.field)))}`))
    const stopped=(page,words)=>page.waitForFunction(`(${fieldMoving})().length===0`,null,{timeout:5000,polling:50}).catch(async()=>assert.fail(`${words}: nothing was to move any more; still running: ${(await page.evaluate(fieldMoving)).join('; ')}`))
    const camera=page=>page.locator(H.pic).evaluate(n=>getComputedStyle(n).transform.replace('matrix(1, 0, 0, 1, 0, 0)','none'))
    for(const [name,moment] of Object.entries(MOMENTS))for(const width of WIDTHS){
      const at=`the field, ${name}, ${width} px`,slug=name.replace(/ /g,'-');let page=null,on=moment.facts,spoiled=false,fresh=null
      const again=async facts=>{page.pool.facts=page.pool.ruled=on=facts;await page.reload();await page.evaluate(()=>{window.sameVisit=true});await home(page)}
      const score=async facts=>{page.pool.facts=page.pool.ruled=on=facts;await page.clock.fastForward(20000)}
      // Each part of the look is tried by itself, on the week it is about. A part that stops halfway (a wait that ends, a
      // thing that is not there) is a fault, and the part after it starts from the page opened again.
      const part=async(words,facts,run)=>{
        try{if(spoiled||on!==facts)await again(facts);spoiled=false;await run(`${at}, ${words}`)}
        catch(error){spoiled=true;faults.push(`${at}, ${words}: ${String(error?.message??error).split('\n')[0]}`)}
      }
      try{
        // At 412 px the address names no screen: the app opens on Home.
        page=await open(264,{width,view:width===412?'':'home',motion:'reduce',facts:moment.facts})

        await part('at rest',moment.facts,async words=>{
          for(const scheme of ['light','dark']){
            await calm(page,scheme,words)
            const read=await look(page,`${words}, ${scheme}`),said=await page.evaluate(READS.field),{bad,look:small}=await page.evaluate(measure)
            same([said.answer,said.first,said.balls.filter(b=>b.pencil).map(b=>b.name).sort()],[moment.answer,moment.first,moment.out],`${words}, ${scheme}: the answer, the end zone and who is pencil`)
            same([bad,await page.evaluate(pushed)],[[],0],`${words}, ${scheme}: what is cut off or too small to press, and how far the page can be pushed to the side`)
            for(const x of small)looked.add(x)
            // The leather is really painted: a picture of each ball, its middle looked at pixel by pixel.
            for(const [i,ball] of read.balls.entries()){
              const node=page.locator(H.ball).nth(i);await node.evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}))
              const skin=leather(await node.screenshot())
              if(ball.pencil?skin.share>.05:skin.share<.3)faults.push(`${words}, ${scheme}: ${ball.name}'s ball, ${ball.pencil?'which is pencil, is painted as leather':'which is leather, is not painted'}: ${Math.round(skin.share*100)}% of its middle is leather brown, and the commonest colour there is ${skin.most} (a picture of ${skin.wide} x ${skin.tall})`)
            }
            await shot(page,`field-${slug}-${scheme}-${width}`)
          }
        })

        // A ball is pressed: its words come up on the card, under its own name, inside the window. With less motion the
        // card is not lifted and the picture does not move, so the card can stand over the ball itself; then a press
        // anywhere else on the field puts the words away, and that is left for a person to judge.
        await part('a ball pressed',moment.facts,async words=>{
          await calm(page,'light',words);const ball=page.locator(H.ball).first(),name=(await page.evaluate(READS.field)).balls[0].name
          await ball.click({timeout:8000});await fielded(page,{tour:'show'},words)
          const up=await page.evaluate(READS.field),card=await page.evaluate(([card,win,ball])=>{
            const c=document.querySelector(card).getBoundingClientRect(),w=document.querySelector(win).getBoundingClientRect(),b=document.querySelector(ball).getBoundingClientRect(),menu=document.getElementById('tabs').getBoundingClientRect()
            return{shown:getComputedStyle(document.querySelector(card)).opacity,inside:c.left>=w.left-.5&&c.right<=w.right+.5&&c.top>=w.top-.5&&c.bottom<=w.bottom+.5,over:!!document.elementFromPoint((b.left+b.right)/2,(b.top+b.bottom)/2)?.closest('.fbf-card'),
              menu:c.bottom>menu.top&&c.top<menu.bottom&&c.right>menu.left&&c.left<menu.right?Math.round(Math.min(c.bottom,menu.bottom)-Math.max(c.top,menu.top)):0,below:Math.round(Math.max(0,c.bottom-innerHeight))}},[H.card,H.win,H.ball])
          same([up.balls[0].pressed,up.card[0],!!up.card[1],card.shown,card.inside],[true,name,true,'1',true],`${words}: it is marked as pressed, and its card is up under its name with its large fact, inside the window`)
          same((await page.evaluate(measure)).bad,[],`${words}: the words of the card`)
          if(card.over)looked.add(`${words}: with less motion the card stands over ${name}'s ball, which was pressed`)
          if(card.menu||card.below)looked.add(`${words}: with less motion the card stands ${card.menu}px under the tabs and ${card.below}px below the screen`)
          await (card.over?page.locator(H.answer):ball).click({timeout:8000});await fielded(page,{tour:'off'},words)
          same([(await page.evaluate(READS.field)).balls[0].pressed,await page.locator(H.card).evaluate(n=>getComputedStyle(n).opacity)],[false,'0'],`${words}: pressed again, its words are away`)
        })

        // The strip leads to Games, in the same visit; when no game is on or to come there is none.
        await part('the strip',moment.facts,async words=>{
          await calm(page,'light',words);const said=await page.evaluate(READS.field)
          if(name==='over')return same([said.strip,await page.locator(H.strip).isVisible()],['',false],`${words}: the week is over, so there is no strip`)
          same([!!said.strip,said.to],[true,'games'],`${words}: it has its games and names Games`)
          await page.locator(H.strip).click({timeout:8000})
          await page.waitForFunction(()=>document.body.dataset.view==='games',null,{timeout:8000}).catch(async()=>assert.fail(`the strip was pressed and Games was awaited; the page shows ${await page.locator('body').getAttribute('data-view')}`))
          same(await page.evaluate(()=>window.sameVisit),true,`${words}: Games came without the page being loaded again`)
          await tab(page,'home')
        })

        // A score with less motion: nothing travels. The new picture is simply there, where each ball was stays in dashed
        // chalk, and each ball lies where a page opened afresh puts it.
        if(moment.next)await part(`${moment.scorer} scores, with less motion`,moment.facts,async words=>{
          await calm(page,'light',words);const before=await page.evaluate(READS.field),was=await look(page,words+', before');await page.evaluate(fieldWatch)
          await score(moment.next);await told(page,before.news,words)
          const marks=await page.evaluate(fieldSeen),landed=await look(page,words+', after'),said=await page.evaluate(READS.field)
          same([marks,await page.evaluate(fieldMoving)],[{tour:[],step:[],glide:[]},[]],`${words}: the marks the field set on itself, and what is moving`)
          same(landed.balls.some(b=>{const o=was.balls.find(x=>x.name===b.name);return!o||o.where!==b.where||o.yard!==b.yard}),true,`${words}: a ball lies on another line (before ${JSON.stringify(fieldLie(was))}, after ${JSON.stringify(fieldLie(landed))})`)
          same([said.news.startsWith(moment.scorer+' scores.'),await page.locator(H.field+' .fbf-was path').count()>0,(await page.locator(H.field+' .fbf-run').first().locator('b.is-hit').allTextContents()).map(text=>text.split(' ')[0])],[true,true,[moment.scorer]],
            `${words}: the score is said ("${said.news}"), where the balls were stays in dashed chalk, and the team that scored is marked on the strip`)
          await again(moment.next);fresh=fieldLie(await look(page,words+', opened afresh'))
          same(fieldLie(landed),fresh,`${words}: where each ball lies, and where a page opened afresh puts it`)
        })

        // Before the first game the first card is about the kickoff and stands over the whole field, at its foot: what they all
        // need, what each needs and every football with picks stay in sight, and the card lies on none of them.
        // The page is opened again for it: on one where a ball was pressed the tour goes on with the ball after that one.
        if(name==='before kickoff')await part('the card about the kickoff',moment.facts,async words=>{
          await again(moment.facts);await moving(page,words);await touring(page,'hold',words);await cardUp(page,words)
          const seen=await page.evaluate(([field,card])=>{
            const c=document.querySelector(card).getBoundingClientRect(),all=[...document.querySelectorAll(['.fbf-need','.fbf-teams','.fbf-chalk','.fbf-ball:not(.is-bench)'].map(part=>field+' '+part).join())].filter(n=>!n.hidden&&n.textContent.trim())
            return{says:document.querySelector(card).firstElementChild.textContent,needs:all.filter(n=>n.matches('.fbf-need,.fbf-teams')).length,gone:all.filter(n=>{let o=1;for(let e=n;e&&e.matches(field+' *');e=e.parentElement)o*=parseFloat(getComputedStyle(e).opacity);return o<.9}).map(n=>n.textContent.trim()),
              under:all.filter(n=>{const r=n.getBoundingClientRect();return Math.min(r.right,c.right)-Math.max(r.left,c.left)>1&&Math.min(r.bottom,c.bottom)-Math.max(r.top,c.top)>1}).map(n=>n.textContent.trim())}},[H.field,H.card])
          same(seen,{says:'8 games',needs:2,gone:[],under:[]},words)
        })

        // The tour: the answer line is outside the picture, and the camera never moves it. While the camera is close, Home
        // is no wider and nothing outside the field's own window is cut off (a strip that crawls cuts its own words, as meant).
        await part('the tour',moment.facts,async words=>{
          await moving(page,words)
          const line=()=>page.evaluate(answer=>{const n=document.querySelector(answer),r=n.getBoundingClientRect();return`"${n.textContent}" from ${[r.left,r.top].map(v=>Math.round(v*10)/10).join(', ')} to ${[r.right,r.bottom].map(v=>Math.round(v*10)/10).join(', ')}, the page scrolled by ${scrollY}`},H.answer)
          const was=await line(),crawls=(await page.evaluate(READS.field)).crawl==='on'
          for(const stop of ['go','hold','back','pick']){
            await touring(page,stop,words);same(await line(),was,`${words}: the answer line while the tour is at "${stop}"`)
            if(stop==='hold')same((await page.evaluate(measure)).bad.filter(x=>!CAMERA.test(x)&&!(crawls&&CRAWL.test(x))),[],`${words}: Home while the camera is close`)
          }
        })

        // A score with motion welcome: the camera comes home and the score is said on the card, the balls travel, places
        // and pencil change midway, the chalk comes last (football-field.js, step), and the tour goes on. Each ball has
        // then travelled to where the page opened afresh has it.
        if(moment.next)await part(`${moment.scorer} scores`,moment.facts,async words=>{
          await moving(page,words);await page.evaluate(fieldWatch);await score(moment.next)
          const steps=part=>page.waitForFunction(`(${fieldSeen})().step.join(' ')${part}`,null,{timeout:12000,polling:50}).catch(async()=>assert.fail(`${words}: the telling of the score was awaited; the field took the steps ${JSON.stringify((await page.evaluate(fieldSeen)).step)} and says ${JSON.stringify(tourOf(await page.evaluate(READS.field)))}`))
          await steps(".startsWith('game')")
          // The camera comes home first, and then the card of the score comes up.
          await page.waitForFunction(field=>{const f=document.querySelector(field);return f.dataset.step==='game'&&f.dataset.card==='up'},H.field,{timeout:8000,polling:30}).catch(()=>assert.fail(`${words}: the card of the score never came up`))
          same((await page.evaluate(READS.field)).card[1],moment.scorer+' scores',`${words}: the large line of the card while the score is told`)
          await steps(".endsWith('land ')");const marks=await page.evaluate(fieldSeen)
          same([marks.step,marks.glide,marks.tour.includes('wait')],[['game','move','mid','land',''],['on','off'],true],`${words}: the steps of the telling, the balls let travel and held again, and the tour waiting meanwhile (it went ${JSON.stringify(marks.tour)})`)
          await calm(page,'light',words);const landed=fieldLie(await look(page,words+', after'))
          if(fresh)same(landed,fresh,`${words}: where each ball has travelled to, and where a page opened afresh puts it`)
        })

        // Pause stops everything and stays so: no tour, no crawl, the camera at home, nothing running; a score that comes
        // sets nothing going; and at 412 px it is watched for longer than a stop of the tour lasts. Pressed again, it plays.
        await part('Pause',moment.next??moment.facts,async words=>{
          await moving(page,words);await page.locator(H.pause).click({timeout:8000});await fielded(page,{tour:'held',paused:true},words);await stopped(page,words)
          const held=async when=>{const f=await page.evaluate(READS.field);same([f.tour,f.step,f.glide,f.paused,f.crawl==='on',await camera(page),await page.locator(H.pause).getAttribute('aria-label')],['held','','off',true,false,'none','Play the field\u2019s motion'],`${words}, ${when}: the tour, a telling, travel, Pause, a crawl, the camera and what Pause is called`)}
          await held('at once')
          if(moment.later){
            const before=(await page.evaluate(READS.field)).news;await page.evaluate(fieldWatch);await score(moment.later);await told(page,before,words);await stopped(page,words)
            same(await page.evaluate(fieldSeen),{tour:[],step:[],glide:[]},`${words}: the marks the field set on itself when a score came`);await held('after a score')
          }
          if(width===412){
            const left=await page.waitForFunction(field=>document.querySelector(field).dataset.tour!=='held',H.field,{timeout:6000,polling:100}).then(()=>true,()=>false)
            same(left,false,`${words}: whether the tour went on within six seconds`);await held('six seconds on')
          }
          await page.locator(H.pause).click({timeout:8000});await fielded(page,{paused:false},words);await touring(page,'pick',words)
          same(await page.locator(H.pause).getAttribute('aria-label'),'Pause the field\u2019s motion',`${words}: what Pause is called when it plays again`)
        })

        // A tab nobody can see: the page is told that it is hidden, and nothing runs; told that it is seen again, the tour
        // starts from the whole field.
        if(width===412)await part('a tab out of sight',on,async words=>{
          await moving(page,words)
          const hide=hidden=>page.evaluate(hidden=>{
            if(hidden){Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'})}else{delete document.hidden;delete document.visibilityState}
            document.dispatchEvent(new Event('visibilitychange'))},hidden)
          await hide(true);await fielded(page,{tour:'off',paused:null},words);await stopped(page,words);same(await camera(page),'none',`${words}: the camera`)
          await hide(false);await fielded(page,{paused:false},words);await touring(page,'pick',words)
        })

        // Letters twice as large: the field takes them to be so and lays itself out for it, and the same holds of it then.
        await part('letters twice as large',on,async words=>{
          await calm(page,'light',words);same(await page.evaluate(fieldLetters,2),2,`${words}: how much larger the field's own probe is drawn`)
          await look(page,words);same([(await page.evaluate(measure)).bad,await page.evaluate(pushed)],[[],0],`${words}: what is cut off or too small to press, and how far the page can be pushed to the side`)
          await shot(page,`field-${slug}-letters-200-${width}`)
        })
      }catch(error){faults.push(`${at}: ${String(error?.message??error).split('\n')[0]}`)}
      finally{await page?.context().close()}
    }
    const looks=`${Object.keys(MOMENTS).join(', ')}; ${WIDTHS.join(', ')} px; light and dark`
    if(faults.length){console.error(`FAIL the field on Home (${looks}): ${faults.length} faults\n`+faults.join('\n'));process.exitCode=1}
    else passed(`the field on Home (${looks}): every name whole on its ball and in the window, no ball over a ball and no word over a ball, the leather painted, the page as wide as the screen; a ball pressed shows its card and the strip leads to Games; the answer stays where it is while the tour runs; a score moves the balls to where a page opened afresh has them, in order with motion and at once without; Pause stops everything and stays so; out of sight nothing runs; and with letters twice as large the same holds`)
  }

  const phone=await open(264,{facts:at44}),dark=await open(512,{width:375,scheme:'dark',facts:at44}),pages=[phone,dark]
  // The page asks the protected feed every ten seconds by itself; the clock is moved on past that moment.
  const play=async facts=>{for(const page of pages){page.pool.facts=facts;if(facts)page.pool.ruled=facts;await page.clock.fastForward(20000)}}
  const fetched=page=>page.waitForFunction(refresh=>!document.querySelector(refresh).disabled,PARTS.games.refresh,{timeout:8000}).catch(()=>assert.fail('a refresh of the scores was to end'))
  const all=async(facts,said,words,options)=>{let want;for(const page of [...pages].reverse()){await stands(page,said);want=await agrees(page,facts,options,`${page.pool.config.competitionSize} entries, ${words}`)}return want}

  assert.deepEqual([await phone.locator('body').getAttribute('data-view'),await phone.locator(P.row).first().isVisible()],['standings',true])
  let want=await all(at44,live(44),'at 44')
  assert.deepEqual(want.leaders.map(e=>[e.name,e.guess,e.off]),[['D.C.',47,3],['field-0001',41,3],['field-0002',47,3]])
  await shot(phone,'personal-264-at-44-light-390')
  passed('264 and 512 entries: Standings lists every entry, ranked at 44 points with three exactly tied for first, and its end zone says so')

  for(const page of pages){
    const first=want.first,over=async()=>(await page.evaluate(READS.stand)).first,pick=label=>page.selectOption(P.filter,{label}),count=()=>page.locator(P.row).count()
    const followed=page.locator(P.row).nth(60),name=await followed.locator('.ff-who>:first-child').textContent()
    await followed.click();assert.equal(await followed.getAttribute('aria-pressed'),'true');assert.match(await followed.locator('.ff-full').textContent(),new RegExp('^'+name+' is '))
    assert.deepEqual(await page.locator(P.filter+' option').allTextContents(),FILTERS)
    for(const [label,rows] of [[FILTERS[1],1],[FILTERS[2],4],[FILTERS[3],3],[FILTERS[0],page.pool.config.competitionSize]]){await pick(label);assert.equal(await count(),rows,label);assert.equal(await over(),first,label)}
    await page.fill(P.find,'field-0100');assert.equal(await count(),1);assert.equal(await over(),first)
    await page.fill(P.find,'nobody');assert.equal(await count(),0);assert.equal(await page.locator('#everyEntry .ff-count').textContent(),'No entry matches.')
    await page.fill(P.find,'');await page.locator(P.row+'[aria-pressed=true]').click();assert.equal(await count(),page.pool.config.competitionSize)
    // The tabs stay in reach at the end of every long screen, and each leads where it says.
    for(const view of [...TABS.filter(v=>v!=='standings'),'standings']){
      await page.locator(`#tabs [data-view-target="${view}"]`).click();assert.equal(await page.locator('body').getAttribute('data-view'),view)
      await page.evaluate(()=>scrollTo(0,document.body.scrollHeight))
      assert(await page.locator('#tabs [aria-current="page"]').evaluate(b=>{const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}),`${view}: its tab is in sight at the end of the page`)
    }
    await page.evaluate(()=>scrollTo(0,0))
  }
  passed('an entry is followed and let go, the filters and the search find what they say, first place stays the same through them, and the tabs stay in reach')

  await play(at47)
  want=await all(at47,live(47),'at 47')
  assert.deepEqual(want.leaders.map(e=>[e.name,e.off]),[['D.C.',0],['field-0002',0]],'the exact tie is still a tie')
  for(const page of pages)assert.equal(await page.evaluate(()=>window.sameVisit),true,'without a reload')
  await shot(phone,'personal-264-at-47-light-390');await shot(dark,'personal-512-at-47-dark-375')
  passed('from 44 to 47 every place changes by itself')

  // Standings is measured with less motion asked for: rows that change place then stand at once where they end. Nothing on it is
  // laid out by a script when the window changes (the tiebreak's cells are the sheet's), so it is measured as soon as the window
  // has its width.
  for(const page of pages)for(const scheme of ['light','dark']){
    await page.emulateMedia({colorScheme:scheme,reducedMotion:'reduce'})
    for(const width of [320,360,390,411,430,1280]){
      await page.setViewportSize({width,height:844});await page.waitForFunction(width=>innerWidth===width,width,{timeout:8000})
      const {bad,look}=await page.evaluate(measure);assert.deepEqual(bad,[],`${width} px, ${scheme}`)
      for(const x of look)looked.add(x)
      const hint=await page.evaluate(part=>{
        const shade=v=>{const c=document.createElement('canvas').getContext('2d');c.fillStyle=v;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data].slice(0,3).map(x=>(x/=255)<=.03928?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0)}
        const ink=shade(getComputedStyle(document.querySelector(part),'::placeholder').color),paper=shade(getComputedStyle(document.body).backgroundColor);return(Math.max(ink,paper)+.05)/(Math.min(ink,paper)+.05)
      },P.find)
      assert(hint>=4.5,`${width} px, ${scheme}: the search hint is too pale to read (${hint.toFixed(2)})`)
    }
    await page.setViewportSize({width:390,height:844})
    if(axeSource){
      await page.evaluate(axeSource)
      assert.deepEqual(await page.evaluate(()=>axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>r.violations.map(v=>`${v.id}: ${v.nodes.slice(0,3).map(n=>n.target.join(' ')).join(' | ')}`))),[],`axe, ${scheme}`)
    }
  }
  // With motion welcome again the field on Home shows itself round, and its tour may never make the page wider or cut off what is
  // outside its own window (CAMERA: what the window itself leaves out while the camera is close is meant).
  for(const page of pages){
    await page.emulateMedia({colorScheme:'light',reducedMotion:'no-preference'}) // the pictures below are named for it
    await page.setViewportSize({width:375,height:844});await tab(page,'home');await page.evaluate(()=>scrollTo(0,0))
    for(const part of ['go','hold','back']){
      await touring(page,part,`${page.pool.config.competitionSize} entries, 375 px`)
      const crawls=(await page.evaluate(READS.field)).crawl==='on'
      assert.deepEqual((await page.evaluate(measure)).bad.filter(x=>!CAMERA.test(x)&&!(crawls&&CRAWL.test(x))),[],`Home, the tour at "${part}"`)
    }
    await page.setViewportSize({width:390,height:844});await tab(page,'standings')
  }
  passed('320 to 430 and 1280 px, light and dark: no word of Standings cut off, 44 px controls, and the tour of the field leaves Home as wide as it is'+(axeSource?', no axe-core WCAG A or AA finding':' (axe-core not run: pass --axe)'))

  await play(leading);await phone.locator(P.row+' .ff-rec').filter({hasText:/^14–0$/}).first().waitFor({timeout:8000});await all(leading,live(47),'the other game counted')
  await play(held);await all(held,live(47,HOLD),'a suspended game',{withheld:'hold'})
  await shot(phone,'personal-264-game-on-hold-light-390')
  await play(voided);await all(voided,live(47),'a voided game')
  passed('a suspended game counts for nobody and withholds the paths to first; a voided game is no game and withholds nothing')

  // The clock is moved on a second time only when the refresh that the first time started has ended: a refresh that is still
  // waiting would be broken off by the jump, and then says nothing.
  await play(null);for(const page of pages){await fetched(page);await page.clock.fastForward(20000)}
  await all(voided,{note:whole(OLD),total:' total so far: 47$'},'scores that stopped',{withheld:'old'})
  await play(at50);want=await all(at50,live(50),'the feed back')
  assert.deepEqual(want.leaders.map(e=>e.name),['field-0003'])
  passed('scores that stop are kept and called late, never current, until the feed is back')

  // A tie in the tiebreak game itself: a loss for both sides, and the total still decides among equal wins.
  await play(end);want=await all(end,{zone:'^First in week 13$',note:'^$',total:' total: 48$'},'every game final')
  assert.deepEqual([want.leaders.map(e=>e.name),want.leaders[0].record],[['D.C.','field-0002'],'12\u20131'])
  await shot(phone,'personal-264-final-light-390')
  // Your four, on Standings and on the field on Home, say the same as the count of the whole pool.
  const mine=want.field.filter(e=>e.mine).map(e=>[e.name,e.placeWords,e.record]).sort()
  assert.deepEqual((await phone.evaluate(READS.four)).map(row=>row.slice(0,3)).sort(),mine)
  await tab(phone,'home');const over=await phone.evaluate(READS.field)
  assert.deepEqual(over.balls.map(b=>[b.name,b.fact]).sort(),want.field.filter(e=>e.mine).map(e=>[e.name,e.none?'No picks':e.placeWords]).sort(),'the field calls each ball by the place the count gives it')
  assert.deepEqual([over.answer,over.small,over.first,over.balls.filter(b=>b.where==='ez').map(b=>b.name)],[MOMENTS.over.answer,'FIRST IN WEEK 13',MOMENTS.over.first,['D.C.']])
  await shot(phone,'personal-264-final-home-light-390')
  passed('at the end your four stand where the count of the whole pool puts them, on Standings and on the field: '+mine.map(r=>r[0]+' '+r[1]).join(', '))
  assert.equal(sockets.length,0,'the page as it ships opened a socket')
  passed('the page as it ships opened no connection for live scores')
  for(const page of pages)await page.context().close()

  // The rulings cannot be read when the app is opened in the middle of the games. Nothing can be counted, and the page says that: never
  // that there are no scores or that no game has started. Once they are read it is the week as it stands.
  const blind=await open(264,{facts:at47,unread:true}),NEVER=/No scores yet|No game has started|Everyone is level|Everyone starts level|\b0\u20130\b/
  await stands(blind,{note:'^Nobody has a place until the pool.s rulings can be read\\.$'})
  const waits=await blind.evaluate(READS.stand);assert.deepEqual([waits.zone,waits.first],['First place',''])
  assert.doesNotMatch(await blind.locator('body').innerText(),NEVER)
  assert.deepEqual((await blind.evaluate(measure)).bad,[])
  await shot(blind,'personal-264-rulings-unread-light-390')
  // The field on Home waits with it: no places, nothing to show round, and nothing drawn over anything.
  await blind.emulateMedia({reducedMotion:'reduce'});await blind.locator('#tabs [data-view-target="home"]').click();await fielded(blind,{answer:'No places yet.',state:'waiting',tour:'off',strip:''});await laid(blind)
  assert.doesNotMatch(await blind.locator('body').innerText(),NEVER);assert.deepEqual([fieldFaults(await blind.evaluate(fieldBoxes)),(await blind.evaluate(measure)).bad],[[],[]],'Home with the rulings out of reach')
  await shot(blind,'personal-264-rulings-unread-home-light-390')
  await blind.emulateMedia({reducedMotion:'no-preference'});await tab(blind,'standings')
  blind.pool.unread=false;await blind.clock.fastForward(20000)
  await stands(blind,live(47));await blind.locator(P.all).click();await agrees(blind,at47,undefined,'the rulings read at last')
  passed('opened during the games with the rulings out of reach, Standings and the field wait for them and never say that no game has started')

  // A row that was pressed stays under the finger when first place changes, also where a press gives a button no focus (Safari).
  const row=blind.locator(P.row).filter({hasText:'field-0001'}).first(),placeOf=()=>row.evaluate(n=>[[...n.parentNode.children].indexOf(n),n.getBoundingClientRect().top])
  await blind.evaluate(()=>{document.querySelector('#everyEntry .ff-row').scrollIntoView({block:'center',behavior:'instant'})})
  await row.click();await blind.evaluate(()=>document.activeElement?.blur?.())
  // Each place is read at rest: rows that change place travel. (The field tells a score only where it is in sight, on Home.)
  const rested=(page,node)=>node.evaluate(still)
  for(const [facts,total] of [[at44,44],[at47,47]]){
    await rested(blind,row);const [from,top]=await placeOf();blind.pool.facts=facts;await blind.clock.fastForward(20000);await stands(blind,live(total))
    await rested(blind,row);const [to,now]=await placeOf();assert.notEqual(from,to,'the row moved in the list');assert(Math.abs(now-top)<=1.5,`at ${total} the pressed row went from ${top} to ${now}`)
  }
  await blind.context().close()
  passed('a pressed row without the focus stays where it is on the screen when the order changes')

  // "Show all" gives the first new line the focus, and nobody chose that row: when first place changes, twice, the page stays where it
  // is, and the focus stays on that line, whoever stands there.
  for(const [width,height] of [[320,664],[390,844]]){
    const reader=await open(264,{width,height,facts:at44});await stands(reader,live(44))
    const ninth=reader.locator(P.row).nth(8),held=()=>ninth.evaluate(n=>[n.querySelector('.ff-who').children[0].textContent,n===document.activeElement,Math.round(scrollY),n.getBoundingClientRect().top]);let moved=0
    for(const [facts,total] of [[at47,47],[at44,44],[at47,47]]){
      await rested(reader,ninth);const [who,had,y,top]=await held();assert(had&&top>0&&top<height,'the ninth line has the focus and is in sight')
      reader.pool.facts=facts;await reader.clock.fastForward(20000);await stands(reader,live(total));await rested(reader,ninth)
      const [now,has,at]=await held();moved+=now!==who;assert(Math.abs(at-y)<=1.5&&has,`${width} x ${height}, at ${total}: the page went from ${y} to ${at}, and the ninth line ${has?'kept':'lost'} the focus`)
    }
    assert(moved>0,'another entry came to stand there');await reader.context().close()
  }
  passed('after "Show all" the page stays where it is when first place changes, and the focus stays on its line')

  // On the smallest phone the words of a stop are read over the menu at the foot of the screen, without scrolling. The address
  // names no screen, so the app opens on Home, where the field is; it shows itself round only where it is in sight. The card of a
  // stop is lifted over whatever covers the foot of the field's window (football-field.js, sight), and a stop is only made where
  // it is whole above its card.
  const small=await open(264,{width:320,height:568,view:'',facts:at47}),stops=[];await fielded(small,{state:'live'},'320 x 568');await small.evaluate(()=>scrollTo({top:0,behavior:'instant'}))
  for(let stop=0;stop<3;stop++){
    await touring(small,'hold','320 x 568, stop '+(stop+1));await cardUp(small,'320 x 568, stop '+(stop+1))
    const seen=await small.evaluate(card=>{const words=document.querySelector(card).getBoundingClientRect(),menu=document.getElementById('tabs').getBoundingClientRect();return{name:document.querySelector(card).firstElementChild.textContent,shown:getComputedStyle(document.querySelector(card)).opacity,top:words.top,bottom:words.bottom,menu:menu.top,scrolled:scrollY,wide:document.documentElement.scrollWidth-innerWidth}},H.card)
    assert(seen.name&&seen.scrolled===0&&seen.wide<=0&&seen.top>=0&&seen.bottom<=seen.menu+1,`320 x 568, stop ${stop+1}: ${JSON.stringify(seen)}`);stops.push(seen.name)
    await small.waitForFunction(field=>document.querySelector(field).dataset.tour!=='hold',H.field,{timeout:20000,polling:50})
  }
  await small.context().close()
  passed('320 x 568: an address that names no screen opens on Home, and the words of three stops of the field\'s tour stand above the menu ('+stops.join(', ')+')')

  // A first visit: four cards, whole on the smallest phone, with Next and Skip in reach; seen once, never again.
  const guest=await open(264,{width:320,height:568,view:'',first:true,facts:at47});await guest.locator('dialog.sc-tour[open]').waitFor({timeout:8000})
  for(let card=0;card<4;card++){
    assert.deepEqual((await guest.evaluate(measure)).bad,[],`card ${card+1} of the first visit`)
    const inside=await guest.locator('dialog.sc-tour[open]').evaluate(d=>[...d.querySelectorAll('button')].filter(b=>b.getClientRects().length).every(b=>{const r=b.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight+.5}));assert(inside,`card ${card+1}: its buttons are on the screen`)
    await shot(guest,'personal-first-visit-'+(card+1)+'-light-320')
    await guest.locator('dialog.sc-tour[open] .sc-btn.is-ink').click()
  }
  assert.equal(await guest.locator('dialog.sc-tour[open]').count(),0,'the cards are gone after the last')
  await guest.reload();await home(guest);await fielded(guest,{state:'live'},'the first visit, opened again');await guest.clock.fastForward(3000);assert.equal(await guest.locator('dialog.sc-tour[open]').count(),0,'and do not come back')
  await guest.context().close()
  passed('a first visit gets its four cards once, whole at 320 x 568')

  // Sunday is over and the tiebreak game has not begun: the week so far, and no word on Standings or on the field says live.
  const quiet=await open(264,{width:320,facts:between})
  await stands(quiet,{note:whole('So far. Official when every game is final.'),total:'^$'})
  assert.deepEqual(saysLive(await quiet.locator('body').innerText()),[],'Standings between two windows of games')
  await shot(quiet,'personal-264-between-games-light-320')
  // The keyboard, forwards and backwards: what has the focus is never under the tabs at the foot, nor on What if, with every game
  // still to pick, under the line that stays at the top. With less motion asked for, a scroll is over at once and the field's camera
  // stays at home, so each place is measured where it ends.
  await quiet.emulateMedia({colorScheme:'light',reducedMotion:'reduce'})
  const walk=async(page,rounds)=>{
    for(const height of [568,844])for(const [from,key,times] of rounds){
      await page.setViewportSize({width:320,height});await page.locator(from).focus()
      for(let i=0;i<times;i++){await page.keyboard.press(key);await page.evaluate(still);assert.equal(await page.evaluate(covered),null,`320 x ${height}, ${key} ${i+1} times from ${from}`)}
    }
  }
  await walk(quiet,[['#weekSelect','Tab',40],[P.row+':nth-child(12)','Shift+Tab',30]])
  // The field says so far too, in chalk at the foot of the turf, and by keyboard its balls, its strip and the rows under it are
  // never under the tabs either.
  await tab(quiet,'home');const sofar=await quiet.evaluate(READS.field)
  assert.deepEqual([sofar.state,sofar.stands,sofar.tour,sofar.paused,saysLive(await quiet.locator('body').innerText())],['live','SO FAR','off',null,[]],'the field between two windows of games')
  await shot(quiet,'personal-264-between-games-home-light-320')
  await walk(quiet,[['#weekSelect','Tab',12],[H.ball+':last-of-type','Shift+Tab',6]])
  await quiet.setViewportSize({width:320,height:844});await tab(quiet,'standings')
  quiet.pool.facts=early;await quiet.clock.fastForward(20000);await stands(quiet,{zone:'^First place$',first:'^$',note:'^$',total:'^$'})
  await quiet.locator('[data-row="stand-whatif"]').click();await quiet.locator(PARTS.whatif.bar+'.is-sticky').waitFor({timeout:8000})
  const sides=await quiet.locator(PARTS.whatif.side).count();assert.equal(sides,2*early.length,'two sides to every game')
  // One pick first: Reset can then be reached, and the line at the top has its longest words.
  await quiet.locator(PARTS.whatif.side).first().click()
  await walk(quiet,[['#weekSelect','Tab',sides+6]])
  for(const height of [568,844]){
    await quiet.setViewportSize({width:320,height});await quiet.locator(PARTS.whatif.side).last().focus()
    if(height===568)assert(await quiet.evaluate(()=>scrollY)>0,'the last game is reached by scrolling, so the line at the top stands over the page')
    for(let i=0;i<sides;i++){await quiet.keyboard.press('Shift+Tab');await quiet.evaluate(still);assert.equal(await quiet.evaluate(covered),null,`What if, 320 x ${height}, Shift+Tab ${i+1} times from the last game`)}
  }
  await shot(quiet,'personal-whatif-before-kickoff-light-320')
  // Compare: down the entries by keyboard and back up to the search box, which then stands on the screen whole, not its words alone.
  await quiet.locator('#tabs [data-view-target="picks"]').click();await quiet.locator('[data-row="picks-compare"]').click()
  for(const [width,height] of [[320,568],[390,844]]){
    await quiet.setViewportSize({width,height});const find=quiet.locator(PARTS.compare.find)
    if(!await find.isVisible())await quiet.locator(PARTS.compare.now).click()
    await find.fill('01');for(let i=0;i<14;i++)await quiet.keyboard.press('Tab')
    for(let i=0;i<20&&!await find.evaluate(n=>n===document.activeElement);i++){await quiet.keyboard.press('Shift+Tab');await quiet.evaluate(still);assert.equal(await quiet.evaluate(covered),null,`Compare, ${width} x ${height}, Shift+Tab ${i+1} times`)}
    assert(await find.evaluate(n=>{const r=n.getBoundingClientRect();return n===document.activeElement&&r.top>=0&&r.bottom<=document.getElementById('tabs').getBoundingClientRect().top}),`Compare, ${width} x ${height}: the search box is whole`)
  }
  await quiet.context().close()
  passed('between two windows of games Standings and the field say so far; by keyboard, forwards and backwards at 320 px, nothing that has the focus is under the tabs or the line at the top of What if')

  // What if while six games are being played: a side with its score is called by the words that are on it, first and in that order.
  const sides6=await open(264,{width:390,facts:sunday});await stands(sides6,{note:whole(NOW),total:'^$'});await sides6.emulateMedia({colorScheme:'light',reducedMotion:'reduce'})
  await sides6.locator('[data-row="stand-whatif"]').click();await sides6.locator(PARTS.whatif.side).first().waitFor({timeout:8000})
  const names=await sides6.evaluate(READS.sides);assert.equal(names.length,2*sunday.length);assert(names.filter(([words])=>/^[A-Z]+ \d+$/.test(words)).length>=12,'six games with their scores')
  for(const [words,name] of names)assert(name.startsWith(words),`"${words}" is called "${name}"`)
  for(const width of [320,390,411]){await sides6.setViewportSize({width,height:844});await sides6.waitForTimeout(260);assert.deepEqual((await sides6.evaluate(measure)).bad,[],`What if with games on, ${width} px`)}
  if(axeSource){await sides6.evaluate(axeSource);assert.deepEqual(await sides6.evaluate(()=>axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}).then(r=>r.violations.map(v=>`${v.id}: ${v.nodes.slice(0,3).map(n=>n.target.join(' ')).join(' | ')}`))),[],'axe, What if with games on')}
  await shot(sides6,'personal-whatif-games-on-light-390')
  await sides6.context().close()
  passed('What if with six games on: every side is called by the words on it')

  if(commercial){
    const {verifiedWeek}=await import(join(commercial,'live-scores/synthetic.mjs')),now=Date.now(),kickoff=now-2.5*HOUR
    const schedule=verifiedWeek({season:2026,week:WEEK,fetched:now-31*HOUR,games:MATCHUPS.map(([a,h],g)=>[a,h,g===TB?kickoff:g===OTHER?kickoff-HOUR:kickoff-28*HOUR])})
    const worker=new Worker(join(commercial,'pool-platform/tests/e2e/score-hub-worker.mjs'),{workerData:{schedule,startAt:now}}),waiting=new Map(),viewers=new Map(),packets=[]
    let asked=0
    const call=(name,value)=>new Promise((yes,no)=>{const id=++asked;waiting.set(id,{yes,no});worker.postMessage({id,call:name,value})})
    worker.on('message',({id,value,error,viewer,text,closed})=>{
      if(id){const {yes,no}=waiting.get(id);waiting.delete(id);return error?no(new Error(error)):yes(value)}
      if(text!==undefined){packets.push(text);viewers.get(viewer)?.send(text)}else viewers.get(viewer)?.close({code:closed}).catch(()=>{})
    })
    hub={async connect(ws){const viewer=sockets.length;viewers.set(viewer,ws);ws.onClose(()=>{viewers.delete(viewer);void call('leave',viewer)});if(await call('join',viewer)!==101)await ws.close({code:1013})}}
    const game=g=>schedule.games.find(x=>x.away.key===MATCHUPS[g][0]).id,states={live:'in_progress',held:'suspended',void:'canceled'}
    const say=(facts,seconds=31)=>call('play',{seconds,next:facts&&Object.fromEntries(facts.map(([state,away,home],g)=>[game(g),{status_state:states[state]??state,visitor_team_score:away,home_team_score:home}]))})
    await say(at44,0)
    const shared=await open(512,{channel:true,facts:at44})
    pages.splice(0,2,shared)
    await all(at44,live(44),'the channel at 44')
    // From here the protected feed is down, and the shared channel carries the week alone.
    await play(null);await say(at47);await all(at47,live(47),'the channel at 47, the feed down')
    await shot(shared,'personal-512-shared-channel-at-47-light-390')
    await say(held);await all(held,live(47,HOLD),'the channel, a suspended game',{withheld:'hold'})
    await say(null);await say(null,64);await shared.clock.fastForward(95000)
    await all(held,{note:'^Last known\\. ',total:' total so far: 47$'},'the channel stopped',{withheld:'old'})
    const back=played(['live',13,17],['live',23,27])
    await say(back,61);await shared.clock.fastForward(8000)
    await all(back,live(50),'the channel back')
    assert.equal(await shared.evaluate(()=>window.sameVisit),true)
    assert(sockets.length>1&&packets.length>3)
    assert.deepEqual([[...new Set(sockets.map(s=>s.url))],sockets.flatMap(s=>s.sent)],[[ADDRESS],[]],'one address with nothing added to it, and nothing ever sent')
    const {asked:reads,stored}=await call('state'),spoken=[...packets,stored,JSON.stringify(reads)].join('\n')
    for(const text of packets)assert.deepEqual(Object.keys(JSON.parse(text)).sort(),['fetchedAt','rows','schedule','season','sentAt','source','week'])
    assert.doesNotMatch(spoken,/field-|D\.C\.|DJS|Thaddeus|pickNumbers|tiebreak|guess|contest|neon|eyJ/i,'nothing of the pool in public score traffic')
    await shared.context().close();await worker.terminate()
    passed('switched on in a copy, the shared channel carries the week when the feed is down: 44 to 47, a suspended game, a stop and a return; '+packets.length+' packets of public facts, nothing sent')
  }
  assert.deepEqual([outside,errors],[[],[]])
  if(looked.size)console.log('LOOK (smaller than 44 px, for a person to judge): '+[...looked].join('; '))
}finally{await browser.close()}
