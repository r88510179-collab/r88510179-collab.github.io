// The full field while games are played, on the real page with made-up data and no network: 264 and 512 entries, from 44 points in the
// tiebreak game to 47, with exact ties, missing and zero predictions, a suspended game, a void, scores that stop, and the finals. Every
// row the page draws is compared with a count made here, from the published picks and the scores alone.
//   node nfl-pool/acceptance/live-field-browser.mjs [--engine webkit] [--commercial <checkout>] [--axe <axe.min.js>] [--screenshots <dir>]
// The page is first checked as it ships: it follows the protected score feed and opens no other connection. With --commercial, a copy
// that differs only by an address for the shared score channel is then fed by the real score hub of that checkout (live-scores/).
import assert from 'node:assert/strict'
import {mkdirSync,readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {Worker} from 'node:worker_threads'
import {MATCHUPS,ORIGIN,WEEK,serveSite} from './synthetic-week.mjs'
import {FACTS,FILTERS,OTHER,PARTS,READS,TABS,TB,covered,differences,feedOf,measure,played,recount,rulingsOf,still,week} from './page-reads.mjs'
const arg=name=>{const i=process.argv.indexOf('--'+name);return i<0?null:resolve(process.argv[i+1])}
const engine=process.argv.includes('--engine')?process.argv[process.argv.indexOf('--engine')+1]:'chromium'
assert(['chromium','webkit'].includes(engine),'--engine is chromium or webkit')
const root=resolve(import.meta.dirname,'../..'),commercial=arg('commercial'),shots=arg('screenshots'),axeSource=arg('axe')&&readFileSync(arg('axe'),'utf8')
const HOUR=3600000,ADDRESS='wss://scores.invalid/scores'
// The week that is played, the count of every place, and what is read off the page are in page-reads.mjs. acceptance-reads.test.mjs
// runs the same reads and the same count on the same week in Node, so this script is spent on what only a browser can show.
const {at44,at47,leading,held,voided,at50,end,between,early,sunday}=FACTS,P=PARTS.standings
async function agrees(page,facts,options,words){
  const want=recount(page.pool.config,facts,options),bad=differences(want,await page.evaluate(READS.entries))
  assert.deepEqual(bad.slice(0,5),[],`${words}: ${bad.length} rows differ`)
  assert.equal((await page.evaluate(READS.race)).first,want.first,`${words}: who is first over the race`)
  return want
}
// What kind of picture the race is, with the tiebreak game's total, is said in words under it (field-track.js). It is read
// whichever tab of the app is showing.
const says=(page,pattern)=>page.waitForFunction(([part,source])=>new RegExp(source).test(document.querySelector(part)?.textContent??''),[P.note,pattern.source],{timeout:8000})
  .catch(async()=>assert.fail(`${pattern} was awaited; the page says ${JSON.stringify(await page.evaluate(READS.race))}`))
const LIVE='^Live projection: a game in progress counts as it stands now\\. Not official until every game is final\\.',HOLD=' A game is on hold and counts for nobody\\.'
const live=(total,hold='')=>new RegExp(LIVE+hold+` Tiebreak game total so far: ${total}\\.$`)

const browser=await createRequire(import.meta.url)('playwright')[engine].launch()
console.log(`${engine} ${browser.version()}`)
const sockets=[],outside=[],errors=[],looked=new Set();let hub=null
async function open(size,{width=390,height=844,scheme='light',channel=false,unread=false,first=false,facts}){
  const context=await browser.newContext({viewport:{width,height},colorScheme:scheme,deviceScaleFactor:shots?2:1,serviceWorkers:'block',timezoneId:'America/New_York',locale:'en-US'})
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
  await page.goto(ORIGIN+'/nfl-pool/')
  await page.evaluate(()=>{window.sameVisit=true})
  if(!first&&!unread){await page.locator(P.all).click();await page.waitForFunction(([row,n])=>document.querySelectorAll(row).length===n,[P.row,size],{timeout:8000})}
  return page
}
const passed=words=>console.log('PASS '+words)
const shot=async(page,name)=>{if(shots){mkdirSync(shots,{recursive:true});await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(shots,name+'.png')})}}
try{
  const phone=await open(264,{facts:at44}),dark=await open(512,{width:375,scheme:'dark',facts:at44}),pages=[phone,dark]
  // The page asks the protected feed every ten seconds by itself; the clock is moved on past that moment.
  const play=async facts=>{for(const page of pages){page.pool.facts=facts;if(facts)page.pool.ruled=facts;await page.clock.fastForward(20000)}}
  const all=async(facts,pattern,words,options)=>{let want;for(const page of [...pages].reverse()){await says(page,pattern);want=await agrees(page,facts,options,`${page.pool.config.competitionSize} entries, ${words}`)}return want}

  assert.deepEqual([await phone.locator('body').getAttribute('data-view'),await phone.locator(P.row).first().isVisible()],['standings',true])
  let want=await all(at44,live(44),'at 44')
  assert.deepEqual(want.leaders.map(e=>[e.name,e.guess,e.off]),[['D.C.',47,3],['field-0001',41,3],['field-0002',47,3]])
  await shot(phone,'personal-264-at-44-light-390')
  passed('264 and 512 entries: the app opens on the race, and every entry is ranked at 44 points with three exactly tied for first')

  for(const page of pages){
    const first=want.first,over=async()=>(await page.evaluate(READS.race)).first,pick=label=>page.selectOption(P.filter,{label}),count=()=>page.locator(P.row).count()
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

  // Everything is measured on the picture at rest. The race shows itself round, and while its camera is close it draws the lanes larger
  // than they are, on purpose and inside its own frame: a visitor who asks for less motion has the same page with the camera at home.
  const rest=async(page,scheme)=>{
    await page.emulateMedia({colorScheme:scheme,reducedMotion:'reduce'})
    await page.waitForFunction(()=>{const rt=document.querySelector('#standRace .rt'),view=rt.querySelector('.rt-view');return !['go','hold','back','home'].includes(rt.dataset.tour)&&['none','matrix(1, 0, 0, 1, 0, 0)'].includes(getComputedStyle(view).transform)&&!rt.dataset.step},null,{timeout:8000})
  }
  for(const page of pages)for(const scheme of ['light','dark']){
    await rest(page,scheme)
    for(const width of [320,360,390,411,430,1280]){
      // The tiebreak is laid out in pixels and drawn again 150 ms after the width changed: it is looked at as it then stands.
      await page.setViewportSize({width,height:844});await page.waitForTimeout(260)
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
  // With motion welcome again the tour goes on, and it may never make the page wider or shorten what is outside its own frame.
  for(const page of pages){
    await page.emulateMedia({colorScheme:'light',reducedMotion:'no-preference'}) // the pictures below are named for it
    await page.setViewportSize({width:375,height:844});await page.evaluate(()=>scrollTo(0,0))
    for(const part of ['go','hold','back']){
      await page.waitForFunction(part=>document.querySelector('#standRace .rt').dataset.tour===part,part,{timeout:20000,polling:50})
      assert.deepEqual((await page.evaluate(measure)).bad,[],`the tour, ${part}`)
    }
    await page.setViewportSize({width:390,height:844})
  }
  passed('320 to 430 and 1280 px, light and dark: no word cut off, 44 px controls, and the tour leaves the page as wide as it is'+(axeSource?', no axe-core WCAG A or AA finding':' (axe-core not run: pass --axe)'))

  await play(leading);await phone.locator(P.row+' .ff-rec').filter({hasText:/^14–0$/}).first().waitFor({timeout:8000});await all(leading,live(47),'the other game counted')
  await play(held);await all(held,live(47,HOLD),'a suspended game',{withheld:'hold'})
  await shot(phone,'personal-264-game-on-hold-light-390')
  await play(voided);await all(voided,live(47),'a voided game')
  passed('a suspended game counts for nobody and withholds the paths to first; a voided game is no game and withholds nothing')

  await play(null);for(const page of pages)await page.clock.fastForward(20000)
  await all(voided,/^Scores are delayed\. This is the last known picture, not the current one\. Tiebreak game total so far: 47\./,'scores that stopped',{withheld:'old'})
  await play(at50);want=await all(at50,live(50),'the feed back')
  assert.deepEqual(want.leaders.map(e=>e.name),['field-0003'])
  passed('scores that stop are kept and called late, never current, until the feed is back')

  // A tie in the tiebreak game itself: a loss for both sides, and the total still decides among equal wins.
  await play(end);want=await all(end,/^Official: every game is final\. Tiebreak game total: 48\./,'every game final')
  assert.deepEqual([want.leaders.map(e=>e.name),want.leaders[0].record],[['D.C.','field-0002'],'12\u20131'])
  await shot(phone,'personal-264-final-light-390')
  // Your four, on Standings and on Home, say the same as the count of the whole pool.
  const mine=want.field.filter(e=>e.mine).map(e=>[e.name,e.placeWords,e.record]).sort()
  assert.deepEqual((await phone.evaluate(READS.four)).sort(),mine)
  passed('at the end your four stand where the count of the whole pool puts them: '+mine.map(r=>r[0]+' '+r[1]).join(', '))
  assert.equal(sockets.length,0,'the page as it ships opened a socket')
  passed('the page as it ships opened no connection for live scores')
  for(const page of pages)await page.context().close()

  // The rulings cannot be read when the app is opened in the middle of the games. Nothing can be counted, and the page says that: never
  // that there are no scores or that no game has started. Once they are read it is the week as it stands.
  const blind=await open(264,{facts:at47,unread:true})
  await says(blind,/^Nothing is counted yet\. The pool.s rulings cannot be read right now\./)
  const waits=await blind.evaluate(READS.race);assert.deepEqual([waits.state,waits.first],['Waiting','First place: not known yet'])
  assert.doesNotMatch(await blind.locator('body').innerText(),/No scores yet|No game has started|Everyone is level|\b0\u20130\b/)
  assert.deepEqual((await blind.evaluate(measure)).bad,[])
  await shot(blind,'personal-264-rulings-unread-light-390')
  blind.pool.unread=false;await blind.clock.fastForward(20000)
  await says(blind,live(47));await blind.locator(P.all).click();await agrees(blind,at47,undefined,'the rulings read at last')
  passed('opened during the games with the rulings out of reach, the page waits for them and never says that no game has started')

  // A row that was pressed stays under the finger when first place changes, also where a press gives a button no focus (Safari).
  const row=blind.locator(P.row).filter({hasText:'field-0001'}).first(),placeOf=()=>row.evaluate(n=>[[...n.parentNode.children].indexOf(n),n.getBoundingClientRect().top])
  await blind.evaluate(()=>{document.querySelector('#everyEntry .ff-row').scrollIntoView({block:'center',behavior:'instant'})})
  await row.click();await blind.evaluate(()=>document.activeElement?.blur?.())
  // Each place is read at rest: rows that change place travel, and the race tells the score before the next one is played.
  const rested=async(page,node)=>{await page.waitForFunction(()=>!document.querySelector('#standRace .rt').dataset.step,null,{timeout:8000});await node.evaluate(still)}
  for(const [facts,total] of [[at44,44],[at47,47]]){
    await rested(blind,row);const [from,top]=await placeOf();blind.pool.facts=facts;await blind.clock.fastForward(20000);await says(blind,new RegExp(`total so far: ${total}\\.`))
    await rested(blind,row);const [to,now]=await placeOf();assert.notEqual(from,to,'the row moved in the list');assert(Math.abs(now-top)<=1.5,`at ${total} the pressed row went from ${top} to ${now}`)
  }
  await blind.context().close()
  passed('a pressed row without the focus stays where it is on the screen when the order changes')

  // "Show all" gives the first new line the focus, and nobody chose that row: when first place changes, twice, the page stays where it
  // is, and the focus stays on that line, whoever stands there.
  for(const [width,height] of [[320,664],[390,844]]){
    const reader=await open(264,{width,height,facts:at44});await says(reader,live(44))
    const ninth=reader.locator(P.row).nth(8),held=()=>ninth.evaluate(n=>[n.querySelector('.ff-who').children[0].textContent,n===document.activeElement,Math.round(scrollY),n.getBoundingClientRect().top]);let moved=0
    for(const [facts,total] of [[at47,47],[at44,44],[at47,47]]){
      await rested(reader,ninth);const [who,had,y,top]=await held();assert(had&&top>0&&top<height,'the ninth line has the focus and is in sight')
      reader.pool.facts=facts;await reader.clock.fastForward(20000);await says(reader,new RegExp(`total so far: ${total}\\.`));await rested(reader,ninth)
      const [now,has,at]=await held();moved+=now!==who;assert(Math.abs(at-y)<=1.5&&has,`${width} x ${height}, at ${total}: the page went from ${y} to ${at}, and the ninth line ${has?'kept':'lost'} the focus`)
    }
    assert(moved>0,'another entry came to stand there');await reader.context().close()
  }
  passed('after "Show all" the page stays where it is when first place changes, and the focus stays on its line')

  // On the smallest phone the words of a stop are read over the menu at the foot of the screen, without scrolling.
  // The page was scrolled to "Show all" on opening: the race is at its top, and it shows itself round only where it is in sight.
  const small=await open(264,{width:320,height:568,facts:at47});await says(small,/^Live projection/);await small.evaluate(()=>scrollTo({top:0,behavior:'instant'}))
  for(let stop=0;stop<3;stop++){
    await small.waitForFunction(()=>document.querySelector('#standRace .rt').dataset.tour==='hold',null,{timeout:20000,polling:50})
    const seen=await small.evaluate(()=>{const words=document.querySelector('#standRace .rt-stop').getBoundingClientRect(),menu=document.getElementById('tabs').getBoundingClientRect();return{top:words.top,bottom:words.bottom,menu:menu.top,scrolled:scrollY,wide:document.documentElement.scrollWidth-innerWidth}})
    assert(seen.scrolled===0&&seen.wide<=0&&seen.top>=0&&seen.bottom<=seen.menu+1,`320 x 568, stop ${stop+1}: ${JSON.stringify(seen)}`)
    await small.waitForFunction(()=>document.querySelector('#standRace .rt').dataset.tour!=='hold',null,{timeout:20000,polling:50})
  }
  await small.context().close()
  passed('320 x 568: the words of three stops of the tour stand above the menu')

  // A first visit: four cards, whole on the smallest phone, with Next and Skip in reach; seen once, never again.
  const guest=await open(264,{width:320,height:568,first:true,facts:at47});await guest.locator('dialog.sc-tour[open]').waitFor({timeout:8000})
  for(let card=0;card<4;card++){
    assert.deepEqual((await guest.evaluate(measure)).bad,[],`card ${card+1} of the first visit`)
    const inside=await guest.locator('dialog.sc-tour[open]').evaluate(d=>[...d.querySelectorAll('button')].filter(b=>b.getClientRects().length).every(b=>{const r=b.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight+.5}));assert(inside,`card ${card+1}: its buttons are on the screen`)
    await shot(guest,'personal-first-visit-'+(card+1)+'-light-320')
    await guest.locator('dialog.sc-tour[open] .sc-btn.is-ink').click()
  }
  assert.equal(await guest.locator('dialog.sc-tour[open]').count(),0,'the cards are gone after the last')
  await guest.reload();await says(guest,/^Live projection/);await guest.clock.fastForward(3000);assert.equal(await guest.locator('dialog.sc-tour[open]').count(),0,'and do not come back')
  await guest.context().close()
  passed('a first visit gets its four cards once, whole at 320 x 568')

  // Sunday is over and the tiebreak game has not begun: the week so far, and no word on either race says live.
  const quiet=await open(264,{width:320,facts:between})
  await says(quiet,/^No game is being played right now, so this is the week so far\./)
  assert.deepEqual(await quiet.locator('#standRace .rt,#homeRace .rt').evaluateAll(all=>all.map(rt=>[rt.dataset.state,rt.querySelector('.rt-state').textContent])),[['between','So far'],['between','So far']])
  await shot(quiet,'personal-264-between-games-light-320')
  // The keyboard, forwards and backwards: what has the focus is never under the tabs at the foot, nor on What if, with every game
  // still to pick, under the line that stays at the top. With less motion asked for, a scroll is over at once and the race's camera
  // stays at home, so each place is measured where it ends.
  await quiet.emulateMedia({colorScheme:'light',reducedMotion:'reduce'})
  const walk=async(page,rounds)=>{
    for(const height of [568,844])for(const [from,key,times] of rounds){
      await page.setViewportSize({width:320,height});await page.locator(from).focus()
      for(let i=0;i<times;i++){await page.keyboard.press(key);await page.evaluate(still);assert.equal(await page.evaluate(covered),null,`320 x ${height}, ${key} ${i+1} times from ${from}`)}
    }
  }
  await walk(quiet,[['#weekSelect','Tab',40],[P.row+':nth-child(12)','Shift+Tab',30]])
  quiet.pool.facts=early;await quiet.clock.fastForward(20000);await says(quiet,/^No game has started\./)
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
  passed('between two windows of games the race says so far; by keyboard, forwards and backwards at 320 px, nothing that has the focus is under the tabs or the line at the top of What if')

  // What if while six games are being played: a side with its score is called by the words that are on it, first and in that order.
  const sides6=await open(264,{width:390,facts:sunday});await says(sides6,/^Live projection/);await sides6.emulateMedia({colorScheme:'light',reducedMotion:'reduce'})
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
    const live=await open(512,{channel:true,facts:at44})
    pages.splice(0,2,live)
    await all(at44,live(44),'the channel at 44')
    // From here the protected feed is down, and the shared channel carries the week alone.
    await play(null);await say(at47);await all(at47,live(47),'the channel at 47, the feed down')
    await shot(live,'personal-512-shared-channel-at-47-light-390')
    await say(held);await all(held,live(47,HOLD),'the channel, a suspended game',{withheld:'hold'})
    await say(null);await say(null,64);await live.clock.fastForward(95000)
    await all(held,/^Scores are delayed\. This is the last known picture, not the current one\. A game is on hold and counts for nobody\. Tiebreak game total so far: 47\./,'the channel stopped',{withheld:'old'})
    const back=played(['live',13,17],['live',23,27])
    await say(back,61);await live.clock.fastForward(8000)
    await all(back,live(50),'the channel back')
    assert.equal(await live.evaluate(()=>window.sameVisit),true)
    assert(sockets.length>1&&packets.length>3)
    assert.deepEqual([[...new Set(sockets.map(s=>s.url))],sockets.flatMap(s=>s.sent)],[[ADDRESS],[]],'one address with nothing added to it, and nothing ever sent')
    const {asked:reads,stored}=await call('state'),spoken=[...packets,stored,JSON.stringify(reads)].join('\n')
    for(const text of packets)assert.deepEqual(Object.keys(JSON.parse(text)).sort(),['fetchedAt','rows','schedule','season','sentAt','source','week'])
    assert.doesNotMatch(spoken,/field-|D\.C\.|DJS|Thaddeus|pickNumbers|tiebreak|guess|contest|neon|eyJ/i,'nothing of the pool in public score traffic')
    await live.context().close();await worker.terminate()
    passed('switched on in a copy, the shared channel carries the week when the feed is down: 44 to 47, a suspended game, a stop and a return; '+packets.length+' packets of public facts, nothing sent')
  }
  assert.deepEqual([outside,errors],[[],[]])
  if(looked.size)console.log('LOOK (smaller than 44 px, for a person to judge): '+[...looked].join('; '))
}finally{await browser.close()}
