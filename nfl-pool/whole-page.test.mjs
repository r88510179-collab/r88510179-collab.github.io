// The whole page, from end to end: index.html as it ships with every script it names, run in Node on a page of our own
// (test-support/whole-page.mjs) and fed the made-up season of the owner's test page (test-support/sample-season.js). The
// engine fetches, checks and scores, weekly-field.js makes the scene, every screen draws, and a person's presses are made
// on what is on screen. Each test opens the page in one moment of the week and holds it to what a visitor must be able to
// rely on: nothing throws, nothing reads "undefined", no screen is empty, the screens agree with each other, LIVE is said
// only of games being played, and the words are the new ones.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {open,VIEWS,PARENT,CORRECTED} from './test-support/whole-page.mjs'
import {FEEDS,answerTo,weekConfig} from './acceptance/synthetic-week.mjs'
import {gothicWidth} from './parts.js'
import {letters} from './football.js'
import {face} from './test-support/font-width.mjs'

// Home with everything on it turned on (Customize Home): the field and, under it, the three lists that are off until somebody
// turns them on. Most tests open it so, and hold what the lists say to the other screens; Home as it opens has its own test.
const ALL={'poolcenter.home.dashboard.v2':JSON.stringify({version:3,order:['race','four','root','next','rows'],hidden:[]})}

// ---- what every screen is held to, whatever it shows ----
const NEVER=[[/\bundefined\b|\bNaN\b|\bnull\b|\[object |Infinity|\bfunction\b/,'a value that is not a word'],[/\u2014/,'an em dash'],
  [/\bT-\d|\bTB (PENDING|UNKNOWN)|PENDING|\bALIVE\b|\bELIMINATED\b|\bCLINCHED\b|\bOUT\b(?! OF FIRST)|[Tt]racked entr|\b[Ss]wings?\b|\b[Ff]eed\b|\b[Ss]late\b|\b0 back\b|STALE|INCOMPLETE|UNAVAILABLE|NOT VERIFIED|[Cc]ommissioner|[Ff]ull-field|Top \d+%|Game Center|Pick Board|Rooting guide/,'a word the new page does not use'],
  [/\b1 (entries|games|wins|weeks|points|places|picks|others|times)\b|\b(?:[02-9]|\d{2,}) (entry|game|win|week|point|place|other)\b(?!s|-)/,'a number and a word that do not agree'],
  [/[a-z)]\.[A-Z][a-z]|[a-z],[A-Za-z]| ,|\.\.(?!\.)|\s\.(?=\s|$)|\ba (?=[aeiou])|\ban (?=[bcdfgjklmnpqrstvwxyz])/,'a sentence that is not put together right'],
  [/Failed to fetch|TypeError|\bHTTP\b|\b[45]\d\d\b(?= error)/,'a raw error']]
const LIVE_ONLY=/\bLIVE\b|as it stands now|still being played|ahead now|behind now|\bso far\b|Being played|\d games? on\b|counts? as (it|they) stands?/
// The words of one screen, checked. calm: no game is being played, so nothing may say one is.
function reads(page,defects,where,{calm=false,old=false}={}){
  const all=page.text(),own=page.text(page.panel())
  if(own.replace(/\s+/g,' ').length<60)defects.push(`${where}: the screen is all but empty: "${own}"`)
  for(const line of all.split('\n')){
    for(const [bad,why] of NEVER)if(bad.test(line))defects.push(`${where}: ${why}: "${line.slice(0,170)}"`)
    if(/revision/i.test(line)&&!['sheet','more'].includes(page.view))defects.push(`${where}: "revision" outside This week's sheet: "${line.slice(0,170)}"`)
    if((calm||old&&page.view!=='season')&&page.view!=='how'&&LIVE_ONLY.test(line)&&!(old&&/so far/.test(line)))defects.push(`${where}: live wording while no game is ${old?'shown as':''} being played: "${line.slice(0,170)}"`)
  }
}
// Whatever went wrong since the last look: an exception, a console error, a screen that could not be drawn, a request nobody answers.
const fresh=(page,defects,where)=>{
  for(const x of page.problems.splice(0))defects.push(`${where}: ${x.split('\n').slice(0,4).join(' | ')}`)
  for(const x of page.said.error.splice(0))defects.push(`${where}: console.error: ${x.slice(0,300)}`)
  for(const x of page.said.warn.splice(0))if(/could not be (drawn|built)/.test(x))defects.push(`${where}: ${x.slice(0,300)}`)
}
// Words as they are read: the word joiner that keeps a record on one line (U+2060) is not seen. It has a test of its own.
const flat=s=>String(s??'').replaceAll('\u2060','').replace(/\s+/g,' ').trim(),low=s=>flat(s).toLowerCase()
// Your four as a screen lists them (parts.js, fourList): the name on its football, the place, the record, what is under the
// place, the distance, and what is said once over the rows it stands with (Standings, while games are on).
const fourOf=(page,id)=>{let over='';const out={};for(const r of page.$(id).children){if(r.localName==='h3'){over=flat(r.textContent);continue}if(!r.querySelector('.fb'))continue
  const [name,place,gap,record,sub]=[...r.children].map(c=>c.hidden?'':flat(c.textContent));out[name]={place,record,sub,gap,over:r.classList.contains('is-zone')?'':over}}return out}
// First place as the end zone says it, or '' where one of the four lies in it.
const leadOf=(page,id)=>{const r=page.find(`#${id} .sc-four.is-zone`);return r&&!r.querySelector('.fb')?flat(r.children[0].textContent)+' '+flat(r.children[1].textContent):''}
// The footballs on Home's field, by name: what each says to whoever cannot see it.
const onField=page=>Object.fromEntries(page.visible('.fbf-ball').map(b=>{const says=low(b.getAttribute('aria-label')),name=low(b.textContent);return[name,says.slice(name.length+2)]}))
const placed=four=>Object.fromEntries(Object.entries(four).map(([n,r])=>[n,{place:r.place,record:r.record,gap:r.gap}]))
const sceneOf=page=>{const asked={};page.doc.dispatchEvent(new CustomEvent('poolcenter:scene-ask',{detail:asked}));return asked.scene}
// Whoever says what they see can press it: a control with a name of its own has the words on it in that name, in their order.
const plain=t=>t.replace(/\(sr: [^)]*\)|\(screen readers: [^)]*\)|\(picture: [^)]*\)/g,'').toLowerCase().replace(/[[\]*/\n]/g,' ').replace(/[^\p{L}\p{N} ]/gu,'').replace(/\s+/g,' ').trim()
// And as a checker reads the control (axe, label-content-name-mismatch, which named the race's lanes on 30 December 2026): the
// parts of one line of text run together unless the page itself puts a space between them, so "DEN" and "27" in two boxes
// side by side were "DEN27", which no name holds. Only a part that is a block of its own is a word without one.
const INLINE=new Set('a abbr b bdi bdo cite code data dfn em i kbd label mark q s samp small span strong sub sup time u var wbr'.split(' '))
const bare=t=>t.replaceAll('\u2060','').toLowerCase().replace(/[^\p{L}\p{N} ]/gu,'').replace(/\s+/g,' ').trim()
const onIt=(page,n)=>n.nodeType===3?n.data:n.nodeType!==1||!page.shown(n)?'':n.childNodes.map(c=>{const t=onIt(page,c);return t&&c.nodeType===1&&!INLINE.has(c.localName)?` ${t} `:t}).join('')
function named(page,defects,where){
  for(const n of page.visible('button[aria-label],a[aria-label],[role="button"][aria-label]')){
    const on=plain(page.text(n)),name=plain(n.getAttribute('aria-label'));if(!name.includes(on))defects.push(`${where}: "${on}" is on a control named "${n.getAttribute('aria-label')}"`)
    const read=bare(onIt(page,n));if(!bare(n.getAttribute('aria-label')).includes(read))defects.push(`${where}: a checker reads "${read}" on a control named "${n.getAttribute('aria-label')}"`)
  }
}
// A record or a score is never broken at its dash ("11–" and then "2" on the next line, as the strip did at 320px on 30 December
// 2026): wherever one stands in words that may take a second line, a word joiner follows the dash. One that stands alone in its
// place, or on a line that never wraps, needs none. And the joiner is in the page's text only: never in a name or any other
// attribute, in the title, or in what was copied.
const narrow=new WeakMap()
function whole(page,defects,where){
  if(!narrow.has(page))narrow.set(page,page.at(320))
  const css=narrow.get(page),wraps=el=>{for(let n=el;n&&n.nodeType===1;n=n.parentNode){const v=css.own(n,'white-space');if(v&&v!=='inherit')return v!=='nowrap'}return true}
  const walk=n=>{
    if(n.nodeType===3){if(/\d–\d/.test(n.data)&&!/^\s*\d+–\d+\s*$/.test(n.data)&&wraps(n.parentNode))defects.push(`${where}: a record can be broken at its dash: "${n.data.slice(0,120)}"`);return}
    if(n.nodeType!==1||!page.shown(n))return
    for(const name of n.getAttributeNames())if(n.getAttribute(name).includes('\u2060'))defects.push(`${where}: a word joiner in ${name}="${n.getAttribute(name).slice(0,80)}"`)
    n.childNodes.forEach(walk)
  }
  walk(page.doc.body)
  for(const text of[page.doc.title,...page.copied])if(text.includes('\u2060'))defects.push(`${where}: a word joiner outside the page's text: "${text.slice(0,80)}"`)
}
async function everyScreen(page,defects,moment,opts){
  for(const view of VIEWS){
    await page.visit(view);reads(page,defects,`${moment} ${view}`,opts);named(page,defects,`${moment} ${view}`);whole(page,defects,`${moment} ${view}`);once(page,defects,`${moment} ${view}`);fresh(page,defects,`${moment} ${view}`)
    if(page.view!==view)defects.push(`${moment} ${view}: the page shows ${page.view}`)
    // The tab bar marks the screen's own tab, and a screen under a tab says the way back first.
    const tab=page.visible('#tabs [aria-current="page"]').map(b=>b.dataset.viewTarget).join()
    if(tab!==(PARENT[view]||view))defects.push(`${moment} ${view}: the tab bar marks "${tab}"`)
    if(PARENT[view]){const back=page.panel().children[0];if(!back.matches('a.sc-back')||back.dataset.viewTarget!==PARENT[view]||!page.shown(back))defects.push(`${moment} ${view}: no back link to ${PARENT[view]}`)}
    if(page.doc.title!==(view==='home'?'Pool Center':'Pool Center · '+flat(page.panel().querySelector('h1').textContent).replace('’',"'").replace(/ 2026$/,'')))defects.push(`${moment} ${view}: the title is "${page.doc.title}"`)
    // No list that is kept by key stands beside loose words of the page's own (they would stay beside what the list says).
    for(const box of page.panel().querySelectorAll('*'))if(box.children.some(c=>c.dataset.key!==undefined)&&box.childNodes.some(n=>n.nodeType===3&&n.data.trim()))defects.push(`${moment} ${view}: #${box.id} keeps the page's waiting words beside its list: "${flat(box.textContent).slice(0,90)}"`)
  }
}
// A name (id) is given once: a label or a description that points to it would otherwise be read from the wrong place.
function once(page,defects,where){
  const seen=new Set();for(const n of page.all('[id]')){if(seen.has(n.id))defects.push(`${where}: two parts are called #${n.id}`);seen.add(n.id)}
  for(const how of['aria-labelledby','aria-describedby'])for(const n of page.all(`[${how}]`))for(const id of n.getAttribute(how).split(/\s+/))if(!page.$(id))defects.push(`${where}: ${how} points to #${id}, which is not on the page`)
}
// The screens against each other: the same four, places, records, leader, tiebreak total and progress wherever they are said.
async function screensAgree(page,defects,moment){
  const say=(what,a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b))defects.push(`${moment}: ${what}: ${JSON.stringify(a)} against ${JSON.stringify(b)}`)}
  await page.visit('home');const scene=sceneOf(page),home=fourOf(page,'homeFour'),names=Object.keys(home),homeLead=leadOf(page,'homeFour'),best=flat(page.$('homeBestText').textContent),bestOn=page.shown('#homeBest')
  const progress=flat(page.$('homeNextCount').textContent),seasonRow=flat(page.find('[data-row="home-season"] .sc-row-fact').textContent),field=onField(page)
  say('Home lists four',names.length,4)
  // The field: the same four, each with its place and its record, wherever it lies. Before kickoff nobody has either.
  if(scene.model){say('the field holds the four',Object.keys(field).sort(),names.map(low).sort())
    if(scene.model.started)for(const n of names){const f=field[low(n)];if(!f||!f.startsWith(low(home[n].place)+'. ')||!f.includes(home[n].record))defects.push(`${moment}: the ball of ${n} on the field says "${f}"; Your four say ${home[n].place}, ${home[n].record}`)}}
  await page.visit('standings');say('Your four on Home and on Standings',placed(home),placed(fourOf(page,'standFour')));say('first place on Home and on Standings',homeLead,leadOf(page,'standFour'))
  if(page.shown('#everyEntry select')){
    await page.choose('#everyEntry select','Your four')
    const rows=Object.fromEntries(page.visible('#everyEntry .ff-row').map(r=>[flat(r.children[1].children[0].textContent),{place:low(r.children[0].textContent),record:flat(r.children[2].textContent)}]))
    for(const n of names)if(rows[n])say(`${n} in Every entry and in Your four`,rows[n],{place:/level|no picks|not placed/i.test(home[n].place)?'':low(home[n].place),record:home[n].record})
    say('Every entry lists the four under "Your four"',Object.keys(rows).sort(),[...names].sort())
    await page.choose('#everyEntry select','All entries')
  }
  const tb=page.shown('#standTiebreak')?flat(page.$('tbAlt').textContent):''
  for(const [view,grid] of[['picks','picksGrid'],['compare','compareGrid']]){
    await page.visit(view);if(!page.shown('#'+grid))continue
    const cols=page.visible(`#${grid} th.pk-col`).filter(th=>!th.classList.contains('pk-last')).map(th=>[flat(th.children[0].textContent),flat(th.querySelector('small').textContent)])
    say(`the records over ${view}`,cols.sort(),names.map(n=>[n,home[n].record]).sort())
  }
  await page.visit('games');say('the sentence about the last games, on Home and on Games',bestOn?best:'',page.shown('#gamesBest')?flat(page.$('gamesBestText').textContent):'')
  const done=page.shown('#gamesFinal')?flat(page.$('gamesFinalFact').textContent):'';if(done)say('games done, on Home and on Games',progress.replace(' done',''),done.replace(/ games?$/,''))
  // The tiebreak game's points wherever its total is said.
  const g=scene.games.find(x=>x.tiebreak);if(g&&g.awayScore!=null&&(g.state==='live'||g.state==='final')){const total=String(g.awayScore+g.homeScore);for(const [where,text] of[['Standings',tb],['Home',flat(page.$('homeNextSays').textContent)]])if(text&&!new RegExp(`\\b${total}\\b`).test(text))defects.push(`${moment}: ${where} does not say the tiebreak total ${total}: "${text}"`)}
  await page.visit('sheet');const finals=page.visible('#sheetGames tr').filter(tr=>/Final$/.test(flat(tr.textContent))).length;if(done)say('finals on the sheet and on Games',String(finals),done.split(' ')[0])
  await page.visit('more');say('the season line on Home and on More',seasonRow,flat(page.find('[data-row="more-season"] small').textContent))
  await page.visit('season');const first=page.find('#seasonFour .sc-four');if(first&&/leads/.test(seasonRow))say('the season leader on Home and on Season',seasonRow,`${flat(first.children[0].textContent)} leads your four, ${flat(first.children[3].textContent)}`)
  await page.visit('report')
  if(page.shown('#reportEntries')){
    const live=scene.status.live&&scene.counts.live>0
    for(const tr of page.visible('#reportEntries tr')){const n=flat(tr.querySelector('b').textContent),sub=flat(tr.querySelector('small').textContent),mine=home[n]??home[n.toUpperCase()];if(!mine)continue
      if(live){const finals=/Finals (\S+)/.exec(mine.sub)?.[1];if(!sub.startsWith('Finals '+finals+' ·'))defects.push(`${moment}: Field Report says "${sub}" for ${n}; Home says ${mine.sub}`)}
      else if(scene.model?.started&&scene.model.state==='final')say(`${n} in Field Report and in Your four`,low(sub),low(mine.record+' · '+mine.place))
      else if(!scene.model?.started&&/\d(st|nd|rd|th)\b/.test(sub))defects.push(`${moment}: Field Report gives ${n} a place before any game is finished: "${sub}"`)}
    if(!scene.model?.started&&/\d(st|nd|rd|th)\b/.test(page.text('#reportGames')))defects.push(`${moment}: Field Report works out places from nothing: "${page.text('#reportGames').slice(0,120)}"`)
  }
  fresh(page,defects,`${moment} (screens against each other)`)
  return{scene,home,names}
}

test('before kickoff: every screen, fourteen switches in What if, Compare by number, and an older week and back',async()=>{
  const page=await open({moment:'pre',storage:ALL}),defects=[]
  try{
    assert.deepEqual(page.told,['open','ready'],'the sample page hears that the app opened and is ready, and of no problem')
    await everyScreen(page,defects,'pre',{calm:true})
    const {home}=await screensAgree(page,defects,'pre')
    for(const n of Object.keys(home))assert.deepEqual([home[n].place,home[n].record,home[n].gap],['Level','0–0',''],`${n} has no place and is behind nobody before a game is final`)
    // Season: a week nobody has played is not "being played".
    await page.visit('season');assert.match(page.text(page.panel()),/Week 13 has no finished game yet\./);assert.doesNotMatch(page.text(page.panel()),/being played|finished games only|here\.[A-Z]/)
    // What if with every game open: nothing is worked out until a side is pressed, then each press answers, and Reset empties it.
    await page.visit('whatif');const sides=page.visible('#whatifGames button');assert.equal(sides.length,28);assert.equal(page.$('whatifReset').disabled,true);assert.match(flat(page.$('whatifSum').textContent),/^0 of 14 picked/)
    for(const i of[0,3,27])await page.press(sides[i]);assert.match(flat(page.$('whatifSum').textContent),/^3 of 14 picked/);assert.equal(page.shown('#whatifResult'),true);assert.match(page.text('#whatifThen'),/would be tied for 1st at \d–0|would be 1st at \d–0/)
    await page.press(sides[0]);assert.match(flat(page.$('whatifSum').textContent),/^2 of 14 picked/,'a second press on a chosen side lets it go');assert.equal(sides[0].getAttribute('aria-pressed'),'false')
    await page.press('#whatifReset');assert.match(flat(page.$('whatifSum').textContent),/^0 of 14 picked/);assert.equal(page.shown('#whatifResult'),false);fresh(page,defects,'pre What if')
    // Compare: nobody is first yet, so an entry is found by its number.
    await page.visit('compare');assert.match(flat(page.$('compareNowName').textContent),/Choose an entry/);if(page.$('compareChooser').hidden)await page.press('#compareNow')
    await page.type('#compareFind','147');await page.press(page.visible('#compareResults button')[0]);assert.match(page.text('#compareGrid'),/0147/);assert.match(page.text('#compareBody'),/field-0147/);reads(page,defects,'pre compare, chosen',{calm:true})
    // An older week by the menu, and back: the address follows, the screens are that week's, and Compare forgets the number.
    await page.choose('#weekSelect','2026-12');assert.match(page.location.search,/week=12/);assert.match(page.text('.sc-line'),/All 14 games are over/);assert.equal(flat(page.$('weekNow').textContent),'Week 12')
    assert.match(flat(page.$('compareNowName').textContent),/field-\d{4}|1st|Choose/);assert.doesNotMatch(page.text('#compareBody'),/field-0147(?!.*1st)/,'a number of one week is not carried into another')
    await everyScreen(page,defects,'week 12 from the menu',{calm:true});await screensAgree(page,defects,'week 12 from the menu')
    await page.choose('#weekSelect','2026-13');assert.match(page.location.search,/week=13/);await page.visit('home');assert.match(page.text('.sc-line'),/Starts Thu 8:15 PM/);assert.equal(fourOf(page,'homeFour')['D.C.'].place,'Level')
    fresh(page,defects,'back in week 13')
  }finally{page.close()}
  assert.deepEqual(defects,[])
})

test('Home as it opens, in every moment of a week: the answer first, then the field with the four on it, what is on and what decides, the ways on, and nothing twice',async()=>{
  const defects=[],WANT={
    pre:{answer:'Everyone starts level.',ways:'',strip:/^Next\s+DEN at KC\s+Thu 8:15 PM$/,foot:[]},
    sunday:{answer:'All four can still win it.',ways:'',strip:/^BUF 13\s+MIA 17\s+3rd 4:10/,foot:[]},
    live:{answer:'D.C. and DJS can still win it.',ways:'4 ways it can end',strip:/^HOU 14\s+IND 10\s+3rd 9:12\s+JAX 20\s+TEN 24\s+3rd 9:12$/,foot:['If IND or JAX wins, they finish level for first.','The closest guess at the JAX–TEN total then decides.']},
    final:{answer:'Not this week.',ways:'',strip:null,foot:[]}}
  for(const [moment,want] of Object.entries(WANT)){
    const page=await open({moment})
    try{
      assert.equal(page.view,'home',moment+': the app opens on Home')
      const panel=page.panel(),text=page.text(panel),field=page.find('.fbf'),says=q=>flat(page.find(q).textContent)
      reads(page,defects,moment+' home as it opens',{calm:moment==='pre'||moment==='final'});named(page,defects,moment+' home as it opens');whole(page,defects,moment+' home as it opens');once(page,defects,moment+' home as it opens');fresh(page,defects,moment+' home as it opens')
      // The answer is the first thing on the screen after its hidden name, and it is the one large line.
      assert.equal(says('.fbf-answer'),want.answer,moment);assert.equal(text.split('\n').filter(l=>!/^\(screen readers/.test(l))[0],want.answer,moment);assert.equal(panel.querySelectorAll('h2').filter(h=>page.shown(h)).length,1,moment+': one heading, the answer')
      // The four are on the field, once each, whole; the pencil ones are the ones that can no longer be first.
      const balls=page.visible('.fbf-ball');assert.deepEqual(balls.map(b=>low(b.textContent)).sort(),['d.c.','djs','jc','thaddeus'],moment)
      assert.deepEqual(balls.filter(b=>b.querySelector('.fb').classList.contains('is-out')).map(b=>low(b.textContent)).sort(),moment==='live'?['jc','thaddeus']:[],moment)
      // What is on now leads to Games; what the last games decide stands in words under it; What if is offered while that is few ways.
      assert.equal(page.shown('.fbf-strip'),!!want.strip,moment);if(want.strip)assert.match(says('.fbf-strip'),want.strip,moment)
      assert.deepEqual(field.querySelector('.fbf-foot').children.map(p=>flat(p.textContent)),want.foot,moment)
      assert.equal(page.shown('[data-row="home-whatif"]')?says('[data-row="home-whatif"] .sc-row-fact'):'',want.ways,moment)
      // The three lists are off, and the field's own box is not cut by anything hidden.
      for(const id of['homeFour','homeRoot','homeNextSays'])assert.equal(page.shown('#'+id),false,`${moment}: ${id} is off`)
      assert.ok(text.indexOf(want.answer)<text.indexOf('Season')&&text.indexOf('Season')<text.indexOf('Survivor'),moment)
      // The same places as Standings, and first place is said by the same name.
      const on=onField(page),lead=page.all('.fbf-word').filter(w=>page.shown(w)).map(w=>low(w.textContent)).join(' ');await page.visit('standings')
      const four=fourOf(page,'standFour');for(const [n,row] of Object.entries(four))if(moment!=='pre'&&(!on[low(n)].startsWith(low(row.place)+'. ')||!on[low(n)].includes(row.record)))defects.push(`${moment}: the field says ${n} is "${on[low(n)]}", Standings ${row.place}, ${row.record}`)
      const zone=low(leadOf(page,'standFour'));if(moment==='live'||moment==='final')assert.equal(lead,zone,moment+': who is first')
      if(want.strip){await page.visit('home');await page.press('.fbf-strip');assert.equal(page.view,'games',moment+': the strip leads to Games')}
      // A ball pressed says its own words on the card, and pressed again it puts them away.
      await page.visit('home');const ball=page.visible('.fbf-ball')[0];await page.press(ball);assert.equal(ball.getAttribute('aria-pressed'),'true');assert.equal(low(page.find('.fbf-card').children[0].textContent),low(ball.textContent));assert.ok(flat(page.find('.fbf-card').textContent).length>8);await page.press(ball);assert.equal(ball.getAttribute('aria-pressed'),'false')
      fresh(page,defects,moment+', used')
    }finally{page.close()}
  }
  assert.deepEqual(defects,[])
})

test('two games being played: every screen, every control a person would press, and the screens against each other',async()=>{
  const page=await open({moment:'live',storage:ALL}),defects=[]
  try{
    await everyScreen(page,defects,'live');const {scene,home}=await screensAgree(page,defects,'live')
    assert.equal(page.shown('#liveMark'),true);assert.match(page.text('.sc-line'),/^LIVE\s+2 games on · updated just now/)
    // Home's sentence and What if: the link opens What if on that ending, and What if says the same names and record.
    await page.visit('home');const best=scene.best();assert.ok(best,'two games open: there is a sentence');assert.equal(flat(page.$('homeBestText').textContent),best.text)
    for(const n of best.names)assert.match(home[n].sub,/can still finish first/,`${n} is named as first in the sentence, so the row says first is possible`)
    await page.press('#homeBestLink');assert.equal(page.view,'whatif')
    assert.deepEqual(page.visible('#whatifGames button').filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>flat(b.textContent)).sort(),Object.entries(best.chosen).map(([i,side])=>scene.games[i][side]+' wins').sort(),'What if opens on the ending the sentence is about')
    const record=/at (\d+–\d+)/.exec(best.text)[1];assert.match(flat(page.$('whatifSays').textContent),new RegExp(`at ${record}`));for(const n of best.names)assert.match(low(page.$('whatifHead').textContent),new RegExp(low(n).replace('.','\\.')))
    // The table of all four endings: a press on one picks it, and the result above says what the cell says.
    assert.equal(page.shown('#whatifEnds'),true);const cells=page.visible('.wi-end');assert.equal(cells.length,4)
    for(const cell of cells){await page.press(cell);assert.equal(cell.getAttribute('aria-pressed'),'true');const top=low(cell.children[0]?.textContent||cell.textContent);assert.ok(low(page.$('whatifHead').textContent).includes(top.split(' tied')[0].split(' 1st')[0].split(',')[0]),`the headline "${flat(page.$('whatifHead').textContent)}" is the pressed cell's "${top}"`)
      for(const [n,row] of Object.entries(fourOf(page,'whatifFour')))assert.match(row.sub,new RegExp('^now '+low(home[n].place)),`${n}: What if says where it is now as Standings does`)}
    whole(page,defects,'live What if, an ending picked');assert.match(page.$('whatifSays').textContent,/ at \d+–\u2060\d+\./,'the sentence of an ending holds its record together')
    await page.press('#whatifReset');assert.equal(page.shown('#whatifResult'),false);reads(page,defects,'live What if');fresh(page,defects,'live What if')
    await page.press(page.panel().children[0]);assert.equal(page.view,'standings','the back link goes to Standings')
    // Standings: first place in the end zone and the four under what they can still do; the list is searched, filtered, shown whole, and an entry is followed.
    assert.match(page.text('#standFour'),/^First place\s+FIELD-0147\s+13–1\nCan still finish first\nDJS\s+TIED 5TH\s+2 back\s+11–3\nD\.C\.\s+15TH\s+2 back\s+11–3\nCan’t reach first\nJC\s+TIED 34TH\s+3 back\s+10–4\nTHADDEUS\s+TIED 58TH\s+4 back\s+9–5$/)
    await page.type('#everyEntry input','14');assert.match(page.text('#everyEntry'),/13 of 264 entries/);await page.type('#everyEntry input','zzz');assert.match(page.text('#everyEntry'),/No entry matches\./);await page.type('#everyEntry input','')
    await page.choose('#everyEntry select','Following');assert.match(page.text('#everyEntry'),/You follow nobody yet/)
    await page.choose('#everyEntry select','In first place');assert.match(page.text('#everyEntry'),/1 of 264 entries/);await page.choose('#everyEntry select','All entries')
    assert.equal(page.visible('.ff-row').length,8);await page.press('.ff-more');assert.equal(page.visible('.ff-row').length,264);assert.equal(page.shown('.ff-more'),false)
    const followed=page.visible('.ff-row')[9],number=flat(followed.children[1].children[0].textContent);await page.press(followed);assert.equal(followed.getAttribute('aria-pressed'),'true');assert.match(flat(followed.textContent),/Following.*is 10th of 264|Following.*10th/)
    reads(page,defects,'live standings, used');fresh(page,defects,'live standings, used')
    // Games: details open under a game being played and under a final, and Refresh asks for scores.
    await page.visit('games');await page.press(page.visible('.gm-toggle')[1]);assert.match(page.text('#gamesNow'),/Being played, 3rd 9:12\.[\s\S]*120 of 262 entries have JAX \(46%\), 142 have TEN \(54%\)[\s\S]*This is the tiebreak game/)
    await page.press(page.visible('.gm-row')[0]);assert.match(page.text('#gamesFinalList'),/Final\. DEN won 27–20\./);whole(page,defects,'live games, a final opened');const calls=page.net.scoreCalls;await page.press('#refresh',{wait:1500});assert.equal(page.net.scoreCalls,calls+1,'Refresh asks for the scores once')
    reads(page,defects,'live games, used');fresh(page,defects,'live games, used')
    // Picks: the switch, a game's details; Compare: the chooser, a number, the entry followed on Standings.
    await page.visit('picks');assert.match(page.text('.pk-key'),/right\s+wrong\s+ahead now\s+behind now/);await page.press('#picksGrid [data-mode="differ"]');assert.equal(page.visible('#picksGrid .pk-row').length,7);await page.press(page.visible('#picksGrid button[aria-controls]')[0]);assert.match(page.text('#picksGrid'),/132 of 262 entries have HOU/);await page.press('#picksGrid [data-mode="all"]')
    await page.visit('compare');assert.match(flat(page.$('compareNow').textContent),/1st.*field-0147.*13–1/);await page.press('#compareNow');assert.match(page.text('#compareQuick'),new RegExp(`You follow / ${number}`))
    await page.type('#compareFind','999');assert.match(page.text('#comparePick'),/No entry has that number\./);await page.type('#compareFind','21');assert.match(page.text('#comparePick'),/13 entries match\. These are the first 8/)
    await page.press(page.visible('#compareQuick button').at(-1));assert.match(flat(page.$('compareNow').textContent),new RegExp(number));assert.match(page.text('#compareBody'),new RegExp(`Different picks from ${number} this week`));reads(page,defects,'live compare, used');fresh(page,defects,'live compare, used')
    // More: light or dark, Customize Home (hide, reorder, put back), Share a picture, Alerts, Survivor's weeks.
    await page.visit('more');await page.press('[data-theme-choice="dark"]');assert.equal(page.doc.documentElement.getAttribute('data-theme'),'dark');assert.equal(page.localStorage.getItem('poolcenter.theme'),'dark');await page.press('[data-theme-choice="system"]');assert.equal(page.doc.documentElement.hasAttribute('data-theme'),false)
    await page.press('[data-dash-customize]');assert.equal(page.$('dashPanel').open,true);await page.press(page.visible('#dashPanel input')[1]);await page.press(page.visible('#dashPanel [data-dash-move="root"][data-dash-dir="down"]')[0])
    assert.deepEqual(JSON.parse(page.localStorage.getItem('poolcenter.home.dashboard.v2')),{version:3,order:['race','four','next','root','rows'],hidden:['four']});await page.key('Escape');assert.equal(page.$('dashPanel').open,false);assert.equal(page.doc.activeElement.hasAttribute('data-dash-customize'),true,'focus goes back to the row that opened it')
    await page.visit('home');assert.doesNotMatch(page.text(page.panel()),/YOUR FOUR/);assert.ok(page.text(page.panel()).indexOf('WHAT’S NEXT')<page.text(page.panel()).indexOf('WHO TO ROOT FOR'));reads(page,defects,'live home, customized')
    await page.visit('more');await page.press('[data-dash-customize]');await page.press('[data-dash-reset]');await page.press(page.visible('#dashPanel [data-dash-close]').at(-1));await page.visit('home');assert.doesNotMatch(page.text(page.panel()),/YOUR FOUR|WHO TO ROOT FOR|WHAT’S NEXT/,'put back as it was: the field and the links');assert.equal(page.shown('.fbf'),true)
    // The notice of the newest sheet is gone once Picks was looked at; until then its own button puts it away.
    if(page.shown('#releaseNotice'))await page.press('#releaseNoticeDismiss');assert.equal(page.shown('#releaseNotice'),false)
    await page.visit('share');for(const kind of['pickem','results','swings','survivor','dashboard']){await page.press(`[data-share-card="${kind}"]`,{wait:1200});const dialog=page.find('.share-dialog');assert.equal(dialog.open,true,`${kind}: the picture opens`);assert.match(page.text(dialog),kind==='results'?/can be shared once every game is final/:/\(picture: [^)]{40,}/,`${kind}: the picture is described, or why there is none yet`);await page.key('Escape');assert.equal(dialog.open,false)}
    await page.press('[data-share-link="dashboard"]');assert.match(page.copied.at(-1),/^https:\/\/pool\.test\/nfl-pool\//);fresh(page,defects,'live share')
    await page.visit('alerts');for(const s of page.visible('[data-view-panel="alerts"] summary'))await page.press(s);assert.match(page.text(page.panel()),/Recent weeks[\s\S]*Week 13[\s\S]*Week 8[\s\S]*Android \(Chrome\)/);await page.press(page.visible('[data-view-panel="alerts"] .sc-btn')[0]);assert.match(page.copied.at(-1),/^Week 13 official picks are published in Pool Center/);reads(page,defects,'live alerts, opened')
    await page.visit('survivor');for(const o of page.$('survivorWeekSelect').options.map(o=>o.value)){await page.choose('#survivorWeekSelect',o);reads(page,defects,`live survivor ${o}`);assert.match(page.text(page.panel()),/YOUR GROUP’S PICKS/)}
    assert.equal(page.navigations.length,0,'nothing pressed left the page');fresh(page,defects,'live More, used')
    // Back by the browser: each step is a screen again.
    await page.visit('standings');await page.visit('whatif');await page.back();assert.equal(page.view,'standings');await page.back();assert.equal(page.view,'survivor');fresh(page,defects,'live, back')
  }finally{page.close()}
  assert.deepEqual(defects,[])
})

// A name on its plate, and over a grid of marks, is said by the same few rules everywhere: the display face in the page's own
// colour, whole, in no less room than its letters take (parts.js has the widths of the face). A rule for some other word in the
// same box must not reach it: that is how THADDEUS once stood cut off, in grey text letters, over Picks.
test('the names of the four are whole, in the display face, and fit their place on every screen from 320px to 430px',async()=>{
  const px=(value,width)=>value==='0'?0:Function('clamp',`return ${value.replaceAll('calc','').replace(/([\d.]+)vw/g,(_,n)=>n*width/100).replace(/([\d.]+)px/g,'$1')}`)((a,b,c)=>Math.max(a,Math.min(b,c)))
  // A length the sheet gives with max(), a room the page itself said (var) and letters (em), for a row of Your four.
  const len=(value,width,{em=15,of=0,vars={}}={})=>Function('max','min','clamp',`return ${value.replace(/var\((--[\w-]+),([^()]*)\)/g,(_,name,or)=>vars[name]||or).replaceAll('calc','').replace(/([\d.]+)em/g,(_,n)=>n*em).replace(/([\d.]+)%/g,(_,n)=>n*of/100).replace(/([\d.]+)vw/g,(_,n)=>n*width/100).replace(/([\d.]+)px/g,'$1')}`)(Math.max,Math.min,(a,b,c)=>Math.max(a,Math.min(b,c)))
  const sans=face('public-sans'),pools=new Map(),NAMES=['D.C.','JC','DJS','Thaddeus'],WIDTHS=[320,344,360,370,375,384,390,393,400,411,412,430],defects=new Set(),seen=new Map(),fours=new Map()
  for(const moment of ['live','final']){
   const page=await open({moment,storage:ALL})
   try{
    const css=WIDTHS.map(w=>[w,page.at(w)])
    // A name beside or under its small football (football.js, mark): el is the mark, whose letters the sheets give. box: the
    // column it stands in where that is narrow (the ball is then over the name), with room px of it not the name's.
    const look=(view,el,box,room)=>{
      const word=flat(el.textContent)
      if(!NAMES.includes(word))return
      seen.set(view,(seen.get(view)||0)+1)
      for(const [w,at] of css){
        const say=t=>defects.add(`${view} at ${w}px: ${word}: ${t}`),family=at.own(el,'font-family'),size=px(at.own(el,'font-size'),w),spacing=parseFloat(at.own(el,'letter-spacing'))||0
        if(!family.includes('--pc-display'))say('written in '+(family||'the text face'))
        if(!(size>=12))say(size+'px letters')
        if(!box)continue
        if(el.classList.contains('fb-mark')&&!/column/.test(at.own(el,'flex-direction')))say('in a narrow column the ball stands over the name, not beside it')
        const need=gothicWidth(word,size,spacing),has=px(at.own(box,'width'),w)-room
        if(!(need<=has))say(`${need.toFixed(1)}px in ${has.toFixed(1)}px`)
      }
    }
    for(const view of VIEWS){
      await page.visit(view)
      // The last column of Picks: its head has a class of the four's columns too, and must still be as wide as the pool's words need
      // ("CAR 51%" on one line). The rules that widen the four on a larger phone once took it: 41 to 50px from 350 to 411px.
      for(const th of page.visible('.pk thead .pk-last'))for(const [w,at] of css){
        const has=px(at.own(th,'width'),w);if(has!==(w<412?66:68))defects.add(`${view} at ${w}px: the last column is ${has}px`)
        for(const td of page.visible('.pk .pk-pool')){const need=sans.width(td.textContent.trim(),px(at.own(td,'font-size')||'12px',w),{weight:600});if(!(need<=has-1))defects.add(`${view} at ${w}px: "${td.textContent.trim()}" needs ${need.toFixed(1)}px of ${has-1}`)}
        pools.set(view+w,true)
      }
      for(const el of page.visible('.fb-mark')){const cell=el.parentNode;look(view,el,cell.matches('.pk-col')||cell.localName==='th'&&cell.closest('.se-grid')?cell:null,cell.matches('.pk-col')?.5:0)}
      // A football with the name on it, in a list of the four: the ball is the one drawn (84px long, 78px under 400px), the list
      // says what its names need, and the name is whole on the ball's belly in the display face, in letters of 12px or more.
      for(const el of page.visible('.sc-fours>.sc-four>.fb')){
        const row=el.parentNode,word=flat(el.textContent),said=row.parentNode.style.getPropertyValue('--sc-ball'),name=el.lastElementChild;fours.set(view,(fours.get(view)||0)+1);if(NAMES.includes(word))seen.set(view,(seen.get(view)||0)+1)
        if(!said)defects.add(`${view}: the list of ${word} does not say how long a ball its names need`)
        if(el.style.getPropertyValue('--fb-l')!==String(letters(word)))defects.add(`${view}: the ball of ${word} is not told its letters`)
        for(const [w,at] of css){
          const ball=Math.max(w<400?78:w>=480?96:84,parseFloat(said||0)*15),size=ball*letters(word)
          if(ball!==(w<400?78:84))defects.add(`${view} at ${w}px: the ball of ${word} is ${ball}px`)
          if(!at.own(name,'font-family').includes('--pc-display'))defects.add(`${view} at ${w}px: ${word} is written in ${at.own(name,'font-family')||'the text face'}`)
          if(!(size>=12&&gothicWidth(word,size,.02)<=ball*.6+.01))defects.add(`${view} at ${w}px: ${word}: ${size.toFixed(1)}px letters, ${gothicWidth(word,size,.02).toFixed(1)}px on a ball of ${ball}px`)
        }
      }
      for(const el of page.visible('.gm-band-names span'))look(view,el,el,0)
      if(/Thad(?!deus)/i.test(page.text()))defects.add(`${view}: a name is cut short`)
    }
   }finally{page.close()}
  }
  assert.deepEqual([...defects],[])
  for(const w of WIDTHS)assert(pools.has('picks'+w),`the pool's column was looked at ${w}px wide`)
  for(const view of['home','standings','games','picks','compare','season','report'])assert(seen.get(view)>=4,`${view} names the four`)
  for(const view of['home','standings','season'])assert(fours.get(view)>=4,`${view} lists the four`)
})

test('all final: every screen, the screens against each other, and addresses that open a screen directly',async()=>{
  let page=await open({moment:'final',storage:ALL});const defects=[]
  try{
    await everyScreen(page,defects,'final',{calm:true});const {home}=await screensAgree(page,defects,'final')
    assert.equal(page.shown('#liveMark'),false);assert.match(page.text('.sc-line'),/^All 14 games are over/)
    assert.deepEqual([home.DJS.place,home.DJS.record,home.DJS.sub,home.DJS.gap],['4th','12–2','Out of first','level on wins'])
    await page.visit('picks');assert.match(page.text('.pk-key'),/^right\s+wrong$/,'no game is being played, so the key has no "ahead now"');assert.match(page.text('#picksGrid'),/\nRIGHT \| 12 \| 9 \| 12 \| 10 \| of 14\nTIEBREAK GUESS \| 66 \| 51 \| 45 \| 41 \| 51 final/)
    await page.visit('whatif');assert.match(page.text(page.panel()),/Every game of Week 13 is over, so there is nothing left to pick/);assert.equal(page.visible('#whatifGames button').length,0)
    await page.visit('share');await page.press('[data-share-card="results"]',{wait:1200});assert.match(page.text('.share-dialog'),/\(picture: [^)]{40,}/);await page.key('Escape');fresh(page,defects,'final share')
  }finally{page.close()}
  // A link to a screen under a tab opens it, with its tab marked; an unknown name opens Home; Survivor still answers.
  for(const [search,view,tab] of[['?view=whatif','whatif','standings'],['?view=survivor','survivor','more'],['?view=nonsense','home','home'],['?view=sheet&season=2026&week=12','sheet','more']]){
    page=await open({moment:'final',search})
    try{assert.equal(page.view,view,search);assert.equal(page.visible('#tabs [aria-current="page"]')[0].dataset.viewTarget,tab);reads(page,defects,`final, opened at ${search}`,{calm:true});fresh(page,defects,`final, opened at ${search}`)
      if(/week=12/.test(search))assert.match(page.text(page.panel()),/2026, Week 12/)}finally{page.close()}
  }
  assert.deepEqual(defects,[])
})

// Week 1 of 2026 was published with your four alone, before the sheets held the whole pool. Its guesses were in the published week
// all along; the new look read them only from the pool's rows, so its Standings and Picks showed none (found December 31, 2026).
test('a week published with your four alone, as Week 1 was: their tiebreak guesses are on Standings and on Picks, and no guess is made up',async()=>{
  const full=weekConfig(20),config={schemaVersion:1,season:2026,week:13,label:'Week 13',tiebreakGameIndex:full.tiebreakGameIndex,games:full.games,participants:full.participants.map((p,i)=>i===3?{...p,pickNumbers:p.pickNumbers.map(()=>null),tiebreak:null}:p)},defects=[]
  for(const [feed,total] of[['pre',''],['final',' The total was 41.']]){
    const page=await open({view:'standings',now:feed==='pre'?'2026-12-03T15:00:00Z':'2026-12-09T15:00:00Z',answers:url=>answerTo(url,{events:()=>FEEDS[feed](),config})})
    try{
      assert.match(page.text(page.panel()),/The whole pool’s picks are not published for this week/,feed);assert.equal(page.shown('#tbGuesses'),true,feed+': the guesses side by side')
      assert.equal(flat(page.$('tbAlt').textContent),'Tiebreak guesses: D.C. 38, JC 41, DJS 44.'+total,feed);assert.deepEqual([...page.$('tbGuesses').children].map(c=>flat(c.children[0].textContent)+' '+flat(c.children[1].textContent)),['D.C. 38','JC 41','DJS 44'],feed)
      await page.go('picks');assert.match(page.text('#picksGrid'),/\nTIEBREAK GUESS \| 38 \| 41 \| 44 \| –/,feed);
      // Home has no field then: it says why, and the four stand there as a list although the list is off.
      await page.visit('home');assert.equal(page.shown('.fbf'),false,feed);assert.match(page.text(page.panel()),/The whole pool’s picks are not published for this week[\s\S]*YOUR FOUR[\s\S]*D\.C\./);assert.equal(page.shown('#homeFour'),true);assert.equal(page.shown('#homeRoot'),false);reads(page,defects,'four alone, '+feed);fresh(page,defects,feed)
    }finally{page.close()}
  }
  assert.deepEqual(defects,[])
})

test('scores change play by play until both games are final, with every screen checked on the way',async()=>{
  const page=await open({moment:'live',view:'home',storage:ALL}),defects=[]
  try{
    let last=''
    for(let play=1;play<=11;play++){
      await page.play();const scene=sceneOf(page),view=VIEWS[play%VIEWS.length];await page.visit(view);reads(page,defects,`play ${play}, ${view}`);fresh(page,defects,`play ${play}, ${view}`)
      // After every play: the rows and the sentence beside them never disagree about who can still be first.
      await page.visit('home');const home=fourOf(page,'homeFour'),best=scene.best()
      if(best)for(const n of best.names)if(!/can still finish first/.test(home[n].sub))defects.push(`play ${play}: "${best.text}" names ${n}, whose row says "${home[n].sub}"`)
      for(const [n,row] of Object.entries(home))if(/in front/.test(row.gap)&&/out of first/.test(row.sub))defects.push(`play ${play}: ${n} is in front and out of first`)
      assert.equal(page.shown('#liveMark'),true);last=page.text('#homeRoot')
    }
    assert.match(last,/HOU\s+28[\s\S]*30\s+IND[\s\S]*JAX\s+41[\s\S]*38\s+TEN/);await screensAgree(page,defects,'after the last play')
    // The games end at that score. Nothing says LIVE any more, the places are the week's, and What if has nothing left.
    page.net.finish=true;await page.advance(10500)
    await everyScreen(page,defects,'just ended',{calm:true});const {home}=await screensAgree(page,defects,'just ended')
    assert.equal(page.shown('#liveMark'),false);assert.deepEqual([home['D.C.'].place,home['D.C.'].record,home['D.C.'].sub],['1st','13–1','Finished first']);assert.deepEqual([home.DJS.place,home.DJS.sub,home.DJS.gap],['2nd','Out of first','level on wins'])
    await page.visit('home');assert.match(page.text(page.panel()),/D\.C\. FINISHED FIRST[\s\S]*total, which was 79\./);await page.visit('season');assert.match(page.text(page.panel()),/JC\s+1ST\s+leads your four\s+127–55/)
  }finally{page.close()}
  assert.deepEqual(defects,[])
})

test('scores stop arriving and come back; the sheet cannot be checked; a week cannot be opened: said in plain words, nothing live, no path to first',async()=>{
  const page=await open({moment:'live',view:'home',storage:ALL}),defects=[]
  try{
    // The scores fail. At once the page says so; half a minute on, what it shows is old and nothing is drawn as live.
    page.net.scores='fail';await page.advance(10500);assert.match(page.text('.sc-line'),/Scores are not arriving/);assert.match(page.text('#appStatus'),/Scores are not reaching this page[\s\S]*REFRESH SCORES/)
    await page.advance(31000);await everyScreen(page,defects,'scores old',{old:true})
    assert.equal(page.shown('#liveMark'),false);await page.visit('home');for(const row of Object.values(fourOf(page,'homeFour')))assert.match(row.sub,/not said while scores are old$/)
    assert.equal(flat(page.$('homeBestText').textContent),'What can still happen is not said while scores are old.');assert.equal(page.shown('#homeBestLink'),false);await page.visit('whatif');assert.equal(page.visible('#whatifGames button').length,0);assert.match(page.text(page.panel()),/not said while scores are old/)
    await page.visit('picks');assert.match(page.text('.pk-key'),/^right\s+wrong$/);await page.visit('games');assert.match(page.text(page.panel()),/LAST KNOWN/);assert.equal(page.shown('#gamesLive'),false)
    // They come back by the banner's own button.
    page.net.scores='ok';await page.press('#appStatus button',{wait:1500});assert.match(page.text('.sc-line'),/^LIVE\s+2 games on · updated just now/);assert.equal(page.shown('#appStatus'),false);await page.visit('home');assert.match(fourOf(page,'homeFour').DJS.sub,/can still finish first/)
    // A 500 from the score service reads the same as no answer.
    page.net.scores='error';await page.advance(10500);assert.match(page.text('.sc-line'),/Scores are not arriving/);page.net.scores='ok';await page.advance(10500);fresh(page,defects,'scores back')
    // The list of published weeks cannot be read: the scores are current and said so, the sheet is said not to be checked.
    page.net.index='fail';await page.advance(10500);assert.match(page.text('.sc-line'),/This week’s sheet could not be checked just now/)
    await everyScreen(page,defects,'sheet not checked');await page.visit('standings');assert.equal(flat(page.$('standNote').textContent),'This week’s sheet or its rulings could not be checked just now, so what can still happen is not said. The scores are current.');assert.doesNotMatch(page.text('.sc-stand'),/[Ll]ast known|Scores are delayed|scores are old/)
    for(const row of Object.values(fourOf(page,'standFour')))assert.deepEqual([row.over,row.sub],['',''],'and nothing is said of what anybody can still do');assert.equal(page.all('#standFour .is-out').length,0);await page.visit('whatif');assert.equal(page.visible('#whatifGames button').length,0)
    page.net.index='ok';await page.advance(10500);await page.visit('standings');assert.equal(flat(page.$('standNote').textContent),'As it stands now. Official when every game is final.');assert.match(flat(page.$('standEntriesFact').textContent),/^264 entries/);assert.equal(fourOf(page,'standFour').DJS.over,'Can still finish first')
    // A week that will not open: the week on screen stays, the menu goes back, and the line says which week it was.
    const answer=page.win.fetch;page.win.fetch=(input,init)=>/week=eq\.11\b/.test(String(input))?Promise.reject(new TypeError('Failed to fetch')):answer(input,init)
    await page.choose('#weekSelect','2026-11');assert.equal(page.$('weekSelect').value,'2026-13');assert.match(page.text('.sc-line'),/Week 11 could not be opened/);await everyScreen(page,defects,'a week would not open')
    page.win.fetch=answer;await page.choose('#weekSelect','2026-11');assert.equal(flat(page.$('weekNow').textContent),'Week 11');assert.doesNotMatch(page.text('.sc-line'),/could not be opened/)
    // In the background nothing is asked; back in front the page asks at once.
    await page.choose('#weekSelect','2026-13');const calls=page.net.scoreCalls;page.hide();await page.advance(31000);assert.equal(page.net.scoreCalls,calls);await page.show();assert.ok(page.net.scoreCalls>calls);assert.match(page.text('.sc-line'),/^LIVE/)
    fresh(page,defects,'at the end')
  }finally{page.close()}
  assert.deepEqual(defects,[])
})

test('the pool’s rulings, or the scores, cannot be read when the page opens: every screen says that nothing counts yet, none calls it a week that has not started or makes a record of nothing, and all is there once they can',async()=>{
  const none=/No scores yet|Not started|No game has started|[Ee]veryone is level|\bLEVEL\b|LAST KNOWN|last known|\b0–0\b|has not started|still to come\./,defects=[]
  for(const [what,why,line] of [['rulings',/Nobody has a place until the pool’s rulings can be read\./,/On hold: the pool’s rulings can’t be read right now/],['scores',/Nobody has a place until the scores can be read\./,/Scores could not be loaded yet/]])for(const how of ['fail','error']){
    const page=await open({moment:'live',view:'standings',storage:ALL,network:{[what]:how}}),where=`${what}, ${how}`
    try{
      assert.match(page.text('.sc-line'),line,where);assert.match(flat(page.$('standNote').textContent),why,where);assert.deepEqual([flat(page.find('#standFour .is-zone').getAttribute('data-zone')),leadOf(page,'standFour').trim(),page.all('#standFour h3').length],['First place','',0],where+': the end zone is nobody\'s, and nothing is said of what anybody can still do')
      for(const view of VIEWS){await page.visit(view);reads(page,defects,`${where}, ${view}`,{calm:true});if(!['season','how','share'].includes(view)&&none.test(page.text(page.panel())))defects.push(`${where}, ${view}: "${none.exec(page.text(page.panel()))[0]}" is said of a week nobody can count`)}
      for(const id of ['homeFour','standFour']){await page.visit(id==='homeFour'?'home':'standings');for(const [n,r] of Object.entries(fourOf(page,id)))assert.deepEqual([r.place,r.record,r.gap],['No place yet','',''],`${where}, ${id}, ${n}`)}
      for(const row of page.visible('#everyEntry .ff-row').slice(0,6))assert.equal(flat(row.children[0].textContent)+flat(row.children[2].textContent),'',where+': Every entry gives a place or a record')
      // With the rulings out of reach every game is on hold: Home says so in a sentence and does not list fourteen of them.
      await page.visit('home');if(what==='rulings'){assert.equal(page.visible('#homeRoot .sc-game').length,0);assert.match(page.text(page.panel()),/no game counts for anybody yet\. Games has the scores\./)}
      page.net[what]='ok';await page.advance(10500);await page.visit('standings');assert.equal(flat(page.$('standNote').textContent),'As it stands now. Official when every game is final.',where);assert.match(flat(page.$('standEntriesFact').textContent),/^264 entries/,where);assert.equal(fourOf(page,'standFour').DJS.over,'Can still finish first')
      page.problems.splice(0);page.said.error.splice(0)   // the answers that failed are this test's own doing
      await everyScreen(page,defects,where+', and back')
    }finally{page.close()}
  }
  // Before the first kickoff the feed says that nothing has begun, with the rulings read or not.
  const page=await open({moment:'pre',view:'standings',network:{rulings:'fail'}})
  try{assert.equal(sceneOf(page).model.state,'pre');assert.equal(flat(page.$('standNote').textContent),'');assert.deepEqual(Object.values(fourOf(page,'standFour')).map(r=>r.place),['Level','Level','Level','Level']);assert.match(page.text('.sc-line'),/rulings/)}finally{page.close()}
  assert.deepEqual(defects,[])
})

test('the organizer publishes revision 2 with corrections while the page is open',async()=>{
  const page=await open({moment:'live',view:'standings',storage:ALL}),defects=[]
  try{
    const before=fourOf(page,'standFour');assert.deepEqual([before.DJS.record,before.DJS.place],['11–3','tied 5th'])
    await page.press(page.visible('.ff-row')[2]);page.net.second=true;await page.advance(10500)
    const {home}=await screensAgree(page,defects,'revision 2');await everyScreen(page,defects,'revision 2')
    assert.deepEqual([home.DJS.record,home.DJS.place,home.DJS.sub],['10–4','15th','Finals 10–2 · out of first'],'the corrected pick is scored on every screen')
    const line='The organizer corrected DJS on Dec 7, 3:40 PM: SEA is now SF and tiebreak guess 45 is now 44.'
    for(const [view,id] of[['home','homeFourNote'],['standings','standFourNote'],['picks','picksFourNote']]){await page.visit(view);assert.equal(page.shown('#'+id),true,view);assert.ok(flat(page.$(id).textContent).startsWith(line),`${view}: "${flat(page.$(id).textContent)}"`)}
    await page.visit('picks');assert.match(page.text('#picksGrid'),/\[SEA 31 SF 10\] \| SEA \(sr: right\) \| SEA \(sr: right\) \| SF \(sr: wrong\) \| SEA \(sr: right\)/);assert.match(page.text('#picksGrid'),/TIEBREAK GUESS \| 66 \| 51 \| 44 \| 41 \|/)
    await page.visit('sheet');assert.match(page.text(page.panel()),/Revision\s+2\s+Published\s+Dec 7, 2026, 4:05 PM[\s\S]*WHAT WAS CORRECTED\s+2 corrections\s+The organizer corrected field-0112 on Dec 7, 3:52 PM: GB is now CHI and tiebreak guess \d+ is now \d+\.\s+The organizer corrected DJS on Dec 7, 3:40 PM/)
    await page.visit('standings');assert.equal(page.visible('.ff-row[aria-pressed="true"]').length,0,'a field number is not carried into another sheet');assert.match(page.text('#standTiebreak'),/so DJS is 15th and JC tied 34th on the same record/)
    await page.visit('alerts');assert.match(page.text(page.panel()),/Corrected Dec 7, 2026, 4:05 PM/);await page.visit('more');assert.match(page.text(page.panel()),/Revision 2, published Dec 7, 2026/)
    // Nothing of a record but its six fields is ever on the page, in words or in markup.
    assert.doesNotMatch(page.doc.documentElement.outerHTML,/NEVER SHOWN|never-shown|NEVER-SHOWN/)
  }finally{page.close()}
  assert.deepEqual(defects,[])
})

test('a first visit gets the tour once, never over a screen opened by its address, and it can be asked for again',async()=>{
  let page=await open({moment:'live',view:'home',tour:true});const defects=[]
  try{
    const tour=page.$('tour');assert.equal(tour.open,true);assert.equal(page.localStorage.getItem('poolcenter.tour.v1')!==null,true,'seen is stored before it opens');const titles=[]
    for(let card=1;card<=4;card++){assert.match(page.text(tour),new RegExp(`^${card} OF 4`));titles.push(flat(tour.querySelector('h2').textContent));reads(page,defects,`tour card ${card}`);assert.equal(page.visible('#tour .sc-actions button').length,card<4?2:1);await page.press(page.visible('#tour .sc-actions button').at(-1))}
    assert.deepEqual(titles,['The field','Your four','What they need','Standings, Picks and More']);assert.equal(tour.open,false)
    await page.visit('how');await page.press('[data-tour-open]');assert.equal(tour.open,true);assert.match(page.text(tour),/^1 OF 4/);await page.press(page.visible('#tour .sc-actions button')[0]);assert.equal(tour.open,false,'Skip closes it');assert.equal(page.doc.activeElement.hasAttribute('data-tour-open'),true)
    await page.press('[data-tour-open]');await page.key('Escape');assert.equal(tour.open,false);fresh(page,defects,'tour')
  }finally{page.close()}
  page=await open({moment:'live',view:'whatif',tour:true})
  try{assert.equal(!!page.$('tour')?.open,false,'a link to What if shows What if');await page.visit('standings');assert.equal(page.$('tour').open,true,'the first tab reached shows it');fresh(page,defects,'tour after a link')}finally{page.close()}
  page=await open({moment:'live',view:'home'})
  try{assert.equal(page.$('tour'),null,'a returning visitor is not shown it')}finally{page.close()}
  assert.deepEqual(defects,[])
})

test('links already sent out for phone alerts open Home: they go on to Alerts, and no tour stands over them',async()=>{
  for(const [hash,to] of [['#alerts-check','alerts'],['#alerts-invite=family-pool-2026','alerts'],['#something-else','home']]){
    const page=await open({moment:'live',search:'?view=home'+hash,tour:to==='alerts'}),defects=[]
    try{assert.equal(page.view,to,hash);assert.equal(!!page.$('tour')?.open,false);reads(page,defects,hash);fresh(page,defects,hash)}finally{page.close()}
    assert.deepEqual(defects,[])
  }
})

test('the sample week playing by itself, as on the owner’s test page: ten minutes of checks every 10 seconds',async()=>{
  const page=await open({moment:'auto',view:'standings',storage:ALL}),defects=[]
  try{
    const scores=new Set();let calls=page.net.scoreCalls
    for(let minute=0;minute<5;minute++){await page.advance(60000);const view=VIEWS[(minute*3+1)%VIEWS.length];await page.visit(view);reads(page,defects,`minute ${minute+1}, ${view}`);fresh(page,defects,`minute ${minute+1}, ${view}`);scores.add(sceneOf(page).games.slice(12).map(g=>g.awayScore+'-'+g.homeScore).join(' '))
      assert.ok(page.net.scoreCalls-calls>=5&&page.net.scoreCalls-calls<=8,`about six score checks a minute, not ${page.net.scoreCalls-calls}`);calls=page.net.scoreCalls}
    assert.ok(scores.size>=4,'the scores moved by themselves');assert.equal(page.told.filter(x=>x==='problem').length,0);await screensAgree(page,defects,'playing by itself')
  }finally{page.close()}
  assert.deepEqual(defects,[])
})

test('nothing can be loaded: every screen says so or waits in whole sentences, and none is empty',async()=>{
  const page=await open({moment:'live',view:'standings',sample:false}),defects=[]
  try{
    page.problems.splice(0);page.said.error.splice(0)   // the requests nobody answers are this test's own doing
    assert.match(page.text('.sc-line'),/^The week could not be loaded/);assert.match(page.text('#appStatus'),/The weekly pool data could not be loaded[\s\S]*TRY AGAIN/)
    assert.match(page.text(page.panel()),/The standings appear here once the week can be loaded\./)
    for(const view of VIEWS){await page.visit(view);reads(page,defects,`nothing loaded, ${view}`,{calm:true});assert.doesNotMatch(page.text(page.panel()),/Loading the week|Getting the pool/,view)}
    await page.press('#appStatus button');assert.deepEqual(page.navigations.map(n=>n.how),['reload'],'Try again loads the page again')
  }finally{page.close()}
  assert.deepEqual(defects,[])
})

test('a pool of 600 entries: the same screens, and a refresh with nothing new draws nothing',async()=>{
  const page=await open({moment:'live',entries:600,storage:ALL}),defects=[]
  try{
    await everyScreen(page,defects,'600 entries');await screensAgree(page,defects,'600 entries');await page.visit('standings');assert.match(flat(page.$('standEntriesFact').textContent),/^600 entries/)
    // The same scores again: the screen on show is not written to at all, whichever it is (the clock's own line apart).
    for(const view of['home','standings','picks','games']){await page.visit(view);await page.advance(10500);const was=page.doc.work;await page.advance(10000)
      const wrote=page.doc.work-was;assert.ok(wrote<=6,`${view}: ${wrote} writes for a refresh that changed nothing`)}
    fresh(page,defects,'600 entries, refreshed')
  }finally{page.close()}
  assert.deepEqual(defects,[])
})

// ---- The page's sheets against each other: a class that a screen of today shares with a rule of an old one lets that rule in
// without a word (the field on Home stood in a box called home-field, which a row of the first pool page is also called: that
// rule made the field as narrow as its own words, pushed it to the right and shrank the teams it names).
const everyRule=async page=>{
  const {readFileSync}=await import('node:fs'),{styles}=await import('./test-support/page-css.mjs'),file=n=>n.getAttribute('href').replace(/\?.*/,'')
  return styles(page.doc.querySelectorAll('link[rel="stylesheet"]').map(n=>[file(n),readFileSync(new URL(file(n),import.meta.url),'utf8')]),{every:true})
}
const inside=(node,visit)=>{visit(node);for(const c of node.children)inside(c,visit)}
test('no rule of another sheet reaches into the field on Home, in any moment, and no class rule of the oldest sheets reaches any screen',async()=>{
  // What every element of the page is given on purpose: boxes, the letters of buttons, links in the colour round them, what is hidden, what is only read aloud.
  const GIVEN=new Set(['* box-sizing','button font-size','button font-family','button color','a color','[hidden] display',...['position','width','height','margin','padding','overflow','clip','white-space','border'].map(p=>'.pc-sr '+p)])
  const strange=new Set()
  for(const moment of ['pre','sunday','auto','final']){
    const page=await open({moment,view:'home',motion:true});await page.advance(11000)
    const sheets=await everyRule(page)
    for(const width of [320,412,900])for(const dark of [false,true]){
      const css=sheets.reader({width,motion:true,dark})
      let looked=0
      inside(page.$('homeField'),n=>{looked++;for(const r of css.reach(n))if(!/^football(-field)?\.css$/.test(r.origin)&&!GIVEN.has(r.sel+' '+r.prop)&&!(n.id==='homeField'&&/#homeField|\.field-home/.test(r.sel)))strange.add(`${moment}, ${width}px: ${r.origin} says ${r.sel} {${r.prop}: ${r.value}} of ${n.localName}.${n.className}`)})
      assert(looked>60,'the field is on the page: '+looked)
    }
    page.close()
  }
  assert.deepEqual([...strange],[],'a rule written for something else')
  const page=await open({moment:'auto',view:'home',search:'',storage:ALL}),old=new Set(),sheets=await everyRule(page)
  for(const view of VIEWS){await page.visit(view);const css=sheets.reader({width:412,motion:false,dark:false});inside(page.panel(view),n=>{for(const r of css.reach(n))if(/^(style|slate)\.css$/.test(r.origin)&&/\./.test(r.sel)&&!['.view-panel','.week-select'].includes(r.sel))old.add(`${view}: ${r.origin} says ${r.sel} {${r.prop}} of ${n.localName}.${n.className}`)})}
  page.close();assert.deepEqual([...old],[],'only the panels and Survivor’s week menu are drawn by the oldest sheets')
})
test('the field is as wide as the screen on every phone, whatever stands in it',async()=>{
  // The width each box on the way down to the picture has, by the rules that reach it: every box fills the one it stands in, and
  // nothing on the way is as wide as its contents. The two forms of a width the page uses are read: a share of the box, and min().
  for(const moment of ['pre','sunday','auto','final'])for(const width of [320,360,384,412,430]){
    const page=await open({moment,view:'home',width,motion:true}),css=(await everyRule(page)).reader({width,motion:true,dark:false}),root=page.doc.documentElement
    const lengths=v=>v.replace(/var\((--[\w-]+)(?:,([^)]*))?\)/g,(_,name,or)=>{for(let n=win;n&&n.nodeType===1;n=n.parentNode){const has=css.own(n,name);if(has)return lengths(has)}return css.own(root,name)||or||'0'})
    const px=(v,box)=>{v=lengths(v).trim();const calc=/^calc\((-?[\d.]+)px\*(-?[\d.]+)\)$/.exec(v);if(calc)return calc[1]*calc[2];const least=/^min\((.*)\)$/.exec(v);if(least)return Math.min(...least[1].split(',').map(x=>px(x,box)));if(/%$/.test(v))return parseFloat(v)/100*box;if(/^-?[\d.]+(px)?$/.test(v))return parseFloat(v);throw new Error('a length this check cannot read: '+v)}
    const sides=(v,box)=>{const p=lengths(v||'0').match(/calc\([^)]*\)|[^\s]+/g);const right=p[1]??p[0];return[p[3]??right,right].map(x=>x==='auto'?0:px(x,box))}
    const win=page.find('#homeField .fbf-win'),way=[];for(let n=win;n!==page.doc.body;n=n.parentNode)way.unshift(n)
    let box=width
    for(const n of way){
      const at=`${moment}, ${width}px, ${n.localName}.${n.className||n.id}`,own=p=>css.own(n,p),parent=n.parentNode
      assert.match(own('display')||'block',/^(block|flex|grid)$/,at)
      if(/flex/.test(css.own(parent,'display'))){assert.equal(css.own(parent,'flex-direction'),'column',at);assert.match(css.own(parent,'align-items')||'normal',/^(normal|stretch)$/,at+': its box is as wide as its contents')}
      assert.equal(own('float')+own('justify-self')+own('align-self'),'',at)
      const [l,r]=sides(own('margin'),box),wide=own('width')&&own('width')!=='auto'?px(own('width'),box):box-l-r
      assert(!/auto/.test(own('margin'))||own('width'),at+': with free margins a box needs a width of its own')
      const most=own('max-width')?px(own('max-width'),box):Infinity,[pl,pr]=sides(own('padding'),box)
      box=Math.min(wide,most)-(n===win?0:pl+pr)
    }
    assert.equal(box,width,`${moment}: the picture's window on a screen of ${width}px`)
    page.close()
  }
})
