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
import {MATCHUPS,ORIGIN,T,WEEK,event,serveSite,weekConfig} from './synthetic-week.mjs'
const arg=name=>{const i=process.argv.indexOf('--'+name);return i<0?null:resolve(process.argv[i+1])}
const engine=process.argv.includes('--engine')?process.argv[process.argv.indexOf('--engine')+1]:'chromium'
assert(['chromium','webkit'].includes(engine),'--engine is chromium or webkit')
const root=resolve(import.meta.dirname,'../..'),commercial=arg('commercial'),shots=arg('screenshots'),axeSource=arg('axe')&&readFileSync(arg('axe'),'utf8')
const HOUR=3600000,TB=13,OTHER=5,dash='\u2013',dot=' \u00b7 ',ADDRESS='wss://scores.invalid/scores'

// ---- the week: twelve finals, one more game being played and the tiebreak game, JAX at TEN. Five entries have every game right. ----
const right=g=>g%3?'home':'away',number=(g,side)=>2*g+(side==='away'?1:2)
function week(size){
  const config=weekConfig(size-4),perfect=MATCHUPS.map((_,g)=>number(g,right(g)))
  config.fullFieldValidationVersion=3
  const [dc,jc,,thaddeus]=config.participants,field=config.fieldEntries
  field.forEach((e,i)=>{if(e.pickNumbers.every((n,g)=>n===perfect[g]))e.pickNumbers[i%12]=number(i%12,right(i%12)==='home'?'away':'home')})
  for(const [entry,guess] of [[dc,47],[jc,0],[field[0],41],[field[1],47],[field[2],50]])Object.assign(entry,{pickNumbers:[...perfect],tiebreak:guess})
  Object.assign(thaddeus,{pickNumbers:MATCHUPS.map(()=>null),tiebreak:null})       // no submission
  Object.assign(field[3],{pickNumbers:[...perfect],tiebreak:null})                 // every game right and no prediction
  field[4].pickNumbers=perfect.map((n,g)=>g<3?0:n);field[4].tiebreak=0             // three games without a pick
  return config
}
const played=(other,tiebreak)=>MATCHUPS.map((_,g)=>g===TB?tiebreak:g===OTHER?other:right(g)==='home'?['final',17,24]:['final',24,17])
const at44=played(['live',10,10],['live',20,24]),at47=played(['live',10,10],['live',20,27])
const feedOf=facts=>facts&&facts.map(([state,away,home],g)=>event(g,T[{held:'suspended',void:'canceled'}[state]??state],away,home))
const rulingsOf=facts=>(facts??[]).flatMap(([state],g)=>state!=='void'?[]:[{ruling_id:1,contest_id:'pool-center-2026-pickem',contest_type:'pickem',week:WEEK,away_team:MATCHUPS[g][0],
  home_team:MATCHUPS[g][1],policy_revision:1,chain_seq:1,parent_ruling_id:null,consequence:'void',incident_status:'STATUS_CANCELED',event_id:event(g,T.pre,0,0).id,
  evidence_source:'nflscores2',public_note:null,created_at:'2026-10-08T12:00:00+00:00'}])

// ---- what the page must say, counted again. An NFL tie and a missing pick are losses, a void is no game, a missing prediction is the
// furthest from any score, and equal is equal. A game that is level now, or on hold, counts for nobody yet. An entry that sent no
// pick and no prediction is ranked with the rest and has no path to say anything about. ----
function recount(config,facts,{withheld=false}={}){
  const winner=g=>facts[g][1]>facts[g][2]?'away':facts[g][2]>facts[g][1]?'home':null,is=(g,...states)=>states.includes(facts[g][0]),all=MATCHUPS.map((_,g)=>g)
  const finals=all.filter(g=>is(g,'final')),counted=all.filter(g=>is(g,'final')||is(g,'live')&&winner(g)),open=all.filter(g=>!is(g,'final','void')),others=open.filter(g=>g!==TB)
  const total=is(TB,'live','final')?facts[TB][1]+facts[TB][2]:null,sideOf=n=>n?(n%2?'away':'home'):null
  const field=[...config.participants.map(p=>({...p,name:p.displayName+dot+'Group'})),...config.fieldEntries.map(p=>({...p,name:p.id}))].map(p=>{
    const picks=p.pickNumbers.map(sideOf),hits=(games,side=winner)=>games.filter(g=>picks[g]&&picks[g]===side(g)).length
    return{name:p.name,none:p.tiebreak===null&&!picks.some(Boolean),guess:p.tiebreak,hits,w:hits(counted),fw:hits(finals),off:total===null||p.tiebreak===null?Infinity:Math.abs(total-p.tiebreak)}
  })
  const ends=others.reduce((list,g)=>list.flatMap(end=>['away','home',null].map(side=>({...end,[g]:side}))),[{}]),can=new Set()
  const [a,h]=is(TB,'live')?facts[TB].slice(1):[0,0],tbOpen=open.includes(TB)
  if(open.length&&!withheld)for(const end of ends)for(const side of tbOpen?['away','home',null]:[winner(TB)])for(let sum=a+h;sum<=(tbOpen?200:a+h);sum++){
    if(tbOpen&&!(side===null?sum%2===0&&sum/2>=Math.max(a,h):side==='home'?sum>=a+Math.max(h,a+1):sum>=h+Math.max(a,h+1)))continue
    const last=field.map(e=>[e,e.fw+e.hits(open,g=>g===TB?side:end[g]),e.guess===null?Infinity:Math.abs(sum-e.guess)])
    const most=Math.max(...last.map(x=>x[1])),near=Math.min(...last.filter(x=>x[1]===most).map(x=>x[2]))
    for(const [e,w,off] of last)if(w===most&&off===near)can.add(e)
  }
  const top=Math.max(...field.map(e=>e.w)),near=Math.min(...field.filter(e=>e.w===top).map(e=>e.off))
  for(const e of field){
    e.place=1+field.filter(o=>o.w>e.w||o.w===e.w&&o.off<e.off).length
    e.first=e.none?['No picks']:!open.length?[e.place===1?'First on results':'Out of first']:withheld?['First undecided']:can.has(e)?['Can finish first','First undecided']:['Out of first']
    e.record=e.w+dash+(counted.length-e.w)
    e.closest=e.off===Infinity?'':`${dot}${e.off} off`
    // A row as the page words it: place, name, record and distance, and under them whether first is still possible, in plain words.
    e.cells=first=>[`${nth(e.place)}  ${e.name}`,`${e.record}${dot}${top-e.w?`${top-e.w} behind`:e.place===1&&!e.none?'first':'level on wins'}`,PLAIN[first]]
  }
  const leaders=field.filter(e=>e.place===1),one=leaders[0]
  return{field:[...field].sort((x,y)=>x.place-y.place),leaders,strip:leaders.length>1?`${leaders.length} tied for 1st at ${one.record}`:`1st: ${one.name.split(dot)[0]}, ${one.record}`}
}
const nth=n=>{const t=n%100,o=n%10;return n+(t>=11&&t<=13?'th':o===1?'st':o===2?'nd':o===3?'rd':'th')}
const PLAIN={'No picks':'No picks','First on results':'First on the results','Out of first':'Cannot finish first','First undecided':'First place not settled','Can finish first':'Can still finish first'}
const rowsOf=page=>page.locator('#overallField .ff-row').evaluateAll(rows=>rows.map(row=>[...row.children].map(cell=>cell.textContent)))
// The strip's line, its word for the week's state, and the entry being followed (empty when none is). The word joiner that keeps a
// record on one line (U+2060) is not seen, and is left out of what is compared.
const strip=page=>page.locator('#overallLead').evaluate(node=>node.getClientRects().length?['button>span:first-child','button>.ff-state',':scope>div'].map(part=>(node.querySelector(part)?.textContent??'').replaceAll('\u2060','')):null)
async function agrees(page,facts,options,words){
  const {config}=page.pool,want=recount(config,facts,options),rows=await rowsOf(page)
  assert.equal(rows.length,config.competitionSize,`${words}: every entry is listed`)
  want.field.forEach((e,i)=>assert(e.first.some(first=>JSON.stringify(e.cells(first))===JSON.stringify(rows[i])),
    `${words}, row ${i+1}: the page says ${JSON.stringify(rows[i])}; the count ${JSON.stringify(e.cells(e.first[0]))}`))
  assert.equal(rows.some(r=>/First place not settled/.test(r[2])),!!options?.withheld,`${words}: a path to first is left undecided only while a game is on hold or the scores are old`)
  assert.equal((await strip(page))[0],want.strip,`${words}: the overall leaders`)
  return want
}
// What kind of picture the race is, with the tiebreak game's total, is said in words under it (field-track.js). It is read
// whichever tab of the app is showing.
const note=page=>page.evaluate(()=>document.querySelector('#overallField .rt-note')?.textContent??'')
const says=(page,pattern)=>page.waitForFunction(source=>new RegExp(source).test(document.querySelector('#overallField .rt-note')?.textContent??''),pattern.source,{timeout:8000})
  .catch(async()=>assert.fail(`${pattern} was awaited; the page says ${JSON.stringify([await strip(page),await note(page)])}`))

const browser=await createRequire(import.meta.url)('playwright')[engine].launch()
console.log(`${engine} ${browser.version()}`)
const sockets=[],outside=[],errors=[];let hub=null
async function open(size,{width=390,height=844,scheme='light',channel=false,unread=false,facts}){
  const context=await browser.newContext({viewport:{width,height},colorScheme:scheme,deviceScaleFactor:shots?2:1,serviceWorkers:'block'})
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
  return page
}
const passed=words=>console.log('PASS '+words)
const shot=async(page,name)=>{if(shots){mkdirSync(shots,{recursive:true});await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:join(shots,name+'.png')})}}
try{
  const phone=await open(264,{facts:at44}),dark=await open(512,{width:375,scheme:'dark',facts:at44}),pages=[phone,dark]
  // The page asks the protected feed every ten seconds by itself; the clock is moved on past that moment.
  const play=async facts=>{for(const page of pages){page.pool.facts=facts;if(facts)page.pool.ruled=facts;await page.clock.fastForward(20000)}}
  const all=async(facts,pattern,words,options)=>{let want;for(const page of [...pages].reverse()){await says(page,pattern);want=await agrees(page,facts,options,`${page.pool.config.competitionSize} entries, ${words}`)}return want}

  assert.deepEqual([await phone.locator('body').getAttribute('data-view'),await phone.locator('#overallField .ff-row').first().isVisible()],['standings',true])
  let want=await all(at44,/^Live projection: a game in progress counts as it stands now\. Not official until every game is final\. Tiebreak game total so far: 44\./,'at 44')
  assert.deepEqual(want.leaders.map(e=>[e.name,e.guess,e.off]),[['D.C.'+dot+'Group',47,3],['field-0001',41,3],['field-0002',47,3]])
  assert.deepEqual(want.field.filter(e=>e.w===13).map(e=>[e.place,e.guess]),[[1,47],[1,41],[1,47],[4,50],[5,0],[6,null]],'a prediction of 0 is a prediction; none at all is the furthest')
  assert.deepEqual(want.field.find(e=>e.name.startsWith('Thaddeus')).record,'0'+dash+'13','no submission is ranked, and wins nothing')
  assert.match((await rowsOf(phone)).find(r=>r[0].includes('Thaddeus'))[2],/^No picks$/,'and says so in place of a path to first')
  await shot(phone,'personal-264-at-44-light-390')
  passed('264 and 512 entries: the app opens on the full field, ranked at 44 points with three exactly tied for first')

  for(const page of pages){
    const lead=(await strip(page))[0],pick=label=>page.selectOption('#overallField select',{label}),count=()=>page.locator('.ff-row').count()
    await page.locator('.ff-row').nth(60).click()
    assert.match((await strip(page))[2],/^Following field-\d+: (tied )?\d+(st|nd|rd|th)/)
    for(const [label,rows] of [['Group',4],['Following',1],['Leaders',3],['All entries',page.pool.config.competitionSize]]){await pick(label);assert.equal(await count(),rows,label);assert.equal((await strip(page))[0],lead,label)}
    await page.fill('#overallField input','field-0100');assert.equal(await count(),1);assert.equal((await strip(page))[0],lead)
    await page.locator('#overallLead button').click();assert.equal(await count(),3)
    await pick('All entries');await page.locator('.ff-row[aria-pressed=true]').click()
    for(const view of ['home','games','picks']){
      await page.locator(`.bottom-nav [data-view-target="${view}"]`).click()
      assert.equal((await strip(page))[0],lead,`the overall leaders on ${view}`)
      await page.evaluate(()=>scrollTo(0,document.body.scrollHeight))
      assert(await page.locator('#overallLead button').evaluate(b=>{const r=b.getBoundingClientRect();return b.contains(document.elementFromPoint(r.x+12,r.y+r.height/2))}),`${view}: still in sight at the end of the page`)
    }
    await page.locator('.bottom-nav [data-view-target="standings"]').click()
  }
  for(const page of pages){
    await page.locator('#overallField a').click()
    await page.waitForFunction(()=>{const y=document.getElementById('stand-title').getBoundingClientRect().top;return y>=document.getElementById('overallLead').getBoundingClientRect().bottom&&y<innerHeight/2},null,{timeout:8000})
    assert.equal(await page.locator('#standings tr').count(),4)
    await page.evaluate(()=>scrollTo(0,0))
  }
  passed('the overall leaders stay in sight across Group, Following, Leaders, a search, Home, Games and Picks; one tap leads past the field to the group')

  await play(at47)
  want=await all(at47,/^Live projection: a game in progress counts as it stands now\. Not official until every game is final\. Tiebreak game total so far: 47\./,'at 47')
  assert.deepEqual(want.leaders.map(e=>[e.name,e.off]),[['D.C.'+dot+'Group',0],['field-0002',0]],'the exact tie is still a tie')
  for(const page of pages)assert.equal(await page.evaluate(()=>window.sameVisit),true,'without a reload')
  await shot(phone,'personal-264-at-47-light-390');await shot(dark,'personal-512-at-47-dark-375')
  passed('from 44 to 47 every place changes by itself')

  // Everything is measured on the picture at rest. The race shows itself round, and while its camera is close it draws the lanes larger
  // than they are, on purpose and inside its own frame: a visitor who asks for less motion has the same page with the camera at home.
  const rest=async(page,scheme)=>{
    await page.emulateMedia({colorScheme:scheme,reducedMotion:'reduce'})
    await page.waitForFunction(()=>{const rt=document.querySelector('#overallField .rt'),view=rt.querySelector('.rt-view');return !['go','hold','back','home'].includes(rt.dataset.tour)&&['none','matrix(1, 0, 0, 1, 0, 0)'].includes(getComputedStyle(view).transform)&&!rt.dataset.step},null,{timeout:8000})
  }
  for(const page of pages)for(const scheme of ['light','dark']){
    await rest(page,scheme)
    for(const width of [375,390,430,1280]){
      await page.setViewportSize({width,height:844})
      const bad=await page.evaluate(()=>{
        const out=[],wide=document.documentElement.scrollWidth-innerWidth,seen=[...document.querySelectorAll('#overallLead button,#overallField :is(button,input,select)')].filter(n=>n.getClientRects().length)
        if(wide>0)out.push(`the page is ${wide}px too wide`)
        for(const n of seen){const r=n.getBoundingClientRect();if(r.height<43.5||r.left<0||r.right>innerWidth+.5||n.scrollWidth>n.clientWidth+1)out.push(`${n.className||n.tagName} ${r.width}x${r.height}`)}
        const strip=document.getElementById('overallLead').getBoundingClientRect();if(strip.height>innerHeight*.36+1)out.push('the leaders take too much of the screen')
        const shade=v=>{const c=document.createElement('canvas').getContext('2d');c.fillStyle=v;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data].slice(0,3).map(x=>(x/=255)<=.03928?x/12.92:((x+.055)/1.055)**2.4).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0)}
        const field=document.getElementById('overallField'),menu=getComputedStyle(field.querySelector('select')),ink=shade(getComputedStyle(field.querySelector('input'),'::placeholder').color),paper=shade(getComputedStyle(field).backgroundColor)
        if((Math.max(ink,paper)+.05)/(Math.min(ink,paper)+.05)<4.5)out.push('the search hint is too pale to read')
        if(menu.appearance==='none'&&menu.backgroundImage==='none')out.push('the filter does not look like a menu')
        return [...new Set(out)].slice(0,5)
      })
      assert.deepEqual(bad,[],`${width} px, ${scheme}`)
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
      await page.waitForFunction(part=>document.querySelector('#overallField .rt').dataset.tour===part,part,{timeout:20000,polling:50})
      assert.deepEqual(await page.evaluate(()=>[document.documentElement.scrollWidth-innerWidth>0,[...document.querySelectorAll('#overallLead button,#overallField :is(button,input,select)')].filter(n=>n.getClientRects().length&&!n.closest('.rt-view')).filter(n=>{const r=n.getBoundingClientRect();return r.height<43.5||r.left<0||r.right>innerWidth+.5}).map(n=>n.className||n.tagName)]),[false,[]],`the tour, ${part}`)
    }
    await page.setViewportSize({width:390,height:844})
  }
  passed('375, 390, 430 and 1280 px, light and dark: nothing cut off, 44 px controls, and the tour leaves the page as wide as it is'+(axeSource?', no axe-core WCAG A or AA finding':' (axe-core not run: pass --axe)'))

  const leading=played(['live',10,17],['live',20,27]),held=played(['held',10,17],['live',20,27]),voided=played(['void',0,0],['live',20,27])
  await play(leading);await phone.locator('.ff-row span').filter({hasText:/^14–0/}).first().waitFor({timeout:8000});await all(leading,/ Tiebreak game total so far: 47\./,'the other game counted')
  await play(held);await all(held,/^Live projection: a game in progress counts as it stands now\. Not official until every game is final\. A game is on hold and counts for nobody\. Tiebreak game total so far: 47\./,'a suspended game',{withheld:true})
  await shot(phone,'personal-264-game-on-hold-light-390')
  await play(voided);await all(voided,/^Live projection: a game in progress counts as it stands now\. Not official until every game is final\. Tiebreak game total so far: 47\./,'a voided game')
  passed('a suspended game counts for nobody and withholds the paths to first; a voided game is no game and withholds nothing')

  await play(null);for(const page of pages)await page.clock.fastForward(20000)
  await all(voided,/^Scores are delayed\. This is the last known picture, not the current one\. Tiebreak game total so far: 47\./,'scores that stopped',{withheld:true})
  const at50=played(['void',0,0],['live',23,27])
  await play(at50);want=await all(at50,/^Live projection: a game in progress counts as it stands now\. Not official until every game is final\. Tiebreak game total so far: 50\./,'the feed back')
  assert.deepEqual(want.leaders.map(e=>e.name),['field-0003'])
  passed('scores that stop are kept and called late, never current, until the feed is back')

  // A tie in the tiebreak game itself: a loss for both sides, and the total still decides among equal wins.
  const end=played(['void',0,0],['final',24,24])
  await play(end);want=await all(end,/^Official: every game is final\. Tiebreak game total: 48\./,'every game final')
  assert.deepEqual([want.leaders.map(e=>e.name),want.leaders[0].record],[['D.C.'+dot+'Group','field-0002'],'12'+dash+'1'])
  await shot(phone,'personal-264-final-light-390')
  const official=await phone.locator('#standings tr').evaluateAll(rows=>rows.map(row=>[...row.cells].slice(0,5).map(cell=>cell.innerText.replace(/\s+/g,' ').trim())))
  for(const [,name,overall,w,l] of official){
    const e=want.field.find(x=>x.name===name.split(' ')[0]+dot+'Group'),shared=want.field.filter(x=>x.place===e.place).length>1
    assert.deepEqual([overall.split(' ')[0],w,l],[(shared?'T-':'#')+e.place,String(e.w),String(13-e.w)],name)
  }
  passed('at the end the preview and the official table of the page give the same places: '+official.map(r=>r[1]+' '+r[2].split(' ')[0]).join(', '))
  assert.equal(sockets.length,0,'the page as it ships opened a socket')
  passed('the page as it ships opened no connection for live scores')
  for(const page of pages)await page.context().close()

  // The rulings cannot be read when the app is opened in the middle of the games. Nothing can be counted, and the page says that: never
  // that there are no scores or that no game has started. Once they are read it is the week as it stands.
  const blind=await open(264,{facts:at47,unread:true})
  await says(blind,/^Nothing is counted yet\. The pool.s rulings cannot be read right now\./)
  assert.deepEqual((await strip(blind)).slice(0,2),['Waiting for the rulings','Waiting'])
  assert.doesNotMatch(await blind.locator('body').innerText(),/No scores yet|No game has started|Everyone is level/)
  await shot(blind,'personal-264-rulings-unread-light-390')
  blind.pool.unread=false;await blind.clock.fastForward(20000)
  await says(blind,/^Live projection: .* Tiebreak game total so far: 47\./);await agrees(blind,at47,undefined,'the rulings read at last')
  passed('opened during the games with the rulings out of reach, the page waits for them and never says that no game has started')

  // A row that was pressed stays under the finger when first place changes, also where a press gives a button no focus (Safari).
  const row=blind.locator('.ff-row').filter({hasText:'field-0001'}).first(),placeOf=()=>row.evaluate(n=>[[...n.parentNode.children].indexOf(n),n.getBoundingClientRect().top])
  await blind.evaluate(()=>{document.querySelector('.ff-row').scrollIntoView({block:'center',behavior:'instant'})})
  await row.click();await blind.evaluate(()=>document.activeElement?.blur?.())
  for(const [facts,total] of [[at44,44],[at47,47]]){
    const [from,top]=await placeOf();blind.pool.facts=facts;await blind.clock.fastForward(20000);await says(blind,new RegExp(`total so far: ${total}\\.`))
    const [to,now]=await placeOf();assert.notEqual(from,to,'the row moved in the list');assert(Math.abs(now-top)<=1.5,`at ${total} the pressed row went from ${top} to ${now}`)
  }
  await blind.context().close()
  passed('a pressed row without the focus stays where it is on the screen when the order changes')

  // On the smallest phone the words of a stop are read over the menu at the foot of the screen, without scrolling.
  const small=await open(264,{width:320,height:568,facts:at47});await says(small,/^Live projection/)
  for(let stop=0;stop<3;stop++){
    await small.waitForFunction(()=>document.querySelector('#overallField .rt').dataset.tour==='hold',null,{timeout:20000,polling:50})
    const seen=await small.evaluate(()=>{const words=document.querySelector('#overallField .rt-stop').getBoundingClientRect(),menu=document.querySelector('.bottom-nav').getBoundingClientRect();return{top:words.top,bottom:words.bottom,menu:menu.top,scrolled:scrollY,wide:document.documentElement.scrollWidth-innerWidth}})
    assert(seen.scrolled===0&&seen.wide<=0&&seen.top>=0&&seen.bottom<=seen.menu+1,`320 x 568, stop ${stop+1}: ${JSON.stringify(seen)}`)
    await small.waitForFunction(()=>document.querySelector('#overallField .rt').dataset.tour!=='hold',null,{timeout:20000,polling:50})
  }
  await small.context().close()
  passed('320 x 568: the words of three stops of the tour stand above the menu')

  // Sunday is over and the tiebreak game has not begun: the week so far, and no word on the race or in the strip says live.
  const quiet=await open(264,{width:320,facts:played(['final',10,17],['pre',0,0])})
  await says(quiet,/^No game is being played right now, so this is the week so far\./)
  assert.equal((await strip(quiet))[1],'So far')
  assert.deepEqual(await quiet.locator('#overallField .rt,#homeRace .rt').evaluateAll(all=>all.map(rt=>[rt.dataset.state,rt.querySelector('.rt-state').textContent])),[['between','So far'],['between','So far']])
  await shot(quiet,'personal-264-between-games-light-320')
  // The keyboard, forwards and backwards: what has the focus is never under the strip at the top or the menu at the foot. With less
  // motion asked for, a scroll is over at once and the race's camera stays at home, so each place is measured where it ends. The link
  // that skips to the content stands over the strip on purpose.
  await quiet.emulateMedia({colorScheme:'light',reducedMotion:'reduce'})
  const hidden=()=>quiet.evaluate(()=>{
    const n=document.activeElement,r=n.getBoundingClientRect(),strip=document.getElementById('overallLead'),menu=document.querySelector('.bottom-nav'),s=strip.getBoundingClientRect(),m=menu.getBoundingClientRect()
    if(n===document.body||strip.contains(n)||menu.contains(n)||n.matches('.pc-skip')||!r.height)return null
    return r.bottom>s.top+.5&&r.top<s.bottom-.5?`${n.className||n.id||n.tagName} is ${Math.round(s.bottom-r.top)}px under the strip`:r.bottom>m.top+.5&&r.top<m.bottom-.5?`${n.className||n.id||n.tagName} is ${Math.round(r.bottom-m.top)}px under the menu`:null
  })
  for(const height of [568,844])for(const [from,key,times] of [['#weekSelect','Tab',40],['.ff-row:nth-child(12)','Shift+Tab',40]]){
    await quiet.setViewportSize({width:320,height});await quiet.locator(from).focus()
    for(let i=0;i<times;i++){await quiet.keyboard.press(key);assert.equal(await hidden(),null,`320 x ${height}, ${key} ${i+1} times from ${from}`)}
  }
  await quiet.context().close()
  passed('between two windows of games the race says so far; by keyboard, forwards and backwards at 320 px, nothing that has the focus is under the strip or the menu')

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
    await all(at44,/^Live projection: a game in progress counts as it stands now\. Not official until every game is final\. Tiebreak game total so far: 44\./,'the channel at 44')
    // From here the protected feed is down, and the shared channel carries the week alone.
    await play(null);await say(at47);await all(at47,/^Live projection: a game in progress counts as it stands now\. Not official until every game is final\. Tiebreak game total so far: 47\./,'the channel at 47, the feed down')
    await shot(live,'personal-512-shared-channel-at-47-light-390')
    await say(held);await all(held,/^Live projection: a game in progress counts as it stands now\. Not official until every game is final\. A game is on hold and counts for nobody\. Tiebreak game total so far: 47\./,'the channel, a suspended game',{withheld:true})
    await say(null);await say(null,64);await live.clock.fastForward(95000)
    await all(held,/^Scores are delayed\. This is the last known picture, not the current one\. A game is on hold and counts for nobody\. Tiebreak game total so far: 47\./,'the channel stopped',{withheld:true})
    const back=played(['live',13,17],['live',23,27])
    await say(back,61);await live.clock.fastForward(8000)
    await all(back,/^Live projection: a game in progress counts as it stands now\. Not official until every game is final\. Tiebreak game total so far: 50\./,'the channel back')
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
}finally{await browser.close()}
