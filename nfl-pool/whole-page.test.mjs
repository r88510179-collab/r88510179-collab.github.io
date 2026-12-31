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
import {face} from './test-support/font-width.mjs'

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
// Your four as a screen lists them: name, place, record, what is under it, distance.
const fourOf=(page,id)=>Object.fromEntries(page.all(`#${id} .sc-four`).filter(r=>!r.classList.contains('is-lead')).map(r=>{const [name,place,record,sub,gap]=r.children.map(c=>flat(c.textContent));return[name,{place,record,sub,gap}]}))
const leadOf=(page,id)=>{const r=page.find(`#${id} .sc-four.is-lead`);return r?flat(r.children[1].textContent)+' '+flat(r.children[2].textContent):''}
const sceneOf=page=>{const asked={};page.doc.dispatchEvent(new CustomEvent('poolcenter:scene-ask',{detail:asked}));return asked.scene}
// Whoever says what they see can press it: a control with a name of its own has the words on it in that name, in their order.
const plain=t=>t.replace(/\(sr: [^)]*\)|\(screen readers: [^)]*\)|\(picture: [^)]*\)/g,'').toLowerCase().replace(/[[\]*/]/g,' ').replace(/[^\p{L}\p{N} ]/gu,'').replace(/\s+/g,' ').trim()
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
  const progress=flat(page.$('homeNextCount').textContent),seasonRow=flat(page.find('[data-row="home-season"] .sc-row-fact').textContent),raceHome=page.all('#homeRace .rt-lane').map(l=>low(l.textContent))
  say('Home lists four',names.length,4)
  await page.visit('standings');say('Your four on Home and on Standings',home,fourOf(page,'standFour'));say('first place on Home and on Standings',homeLead,leadOf(page,'standFour'))
  const lanes=Object.fromEntries(page.visible('#standRace .rt-lane').map(l=>[flat(l.children[0]?.textContent),low(l.textContent)]))
  for(const n of names)if(home[n].place&&!/level|no picks|not placed/i.test(home[n].place)&&!Object.values(lanes).some(t=>t.includes(low(n))&&t.includes(low(home[n].place))))defects.push(`${moment}: the race does not show ${n} ${home[n].place}: ${JSON.stringify(lanes)}`)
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
  await page.visit('season');const first=page.find('#seasonFour .sc-four');if(first&&/leads/.test(seasonRow))say('the season leader on Home and on Season',seasonRow,`${flat(first.children[0].textContent)} leads your four, ${flat(first.children[2].textContent)}`)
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
  const page=await open({moment:'pre'}),defects=[]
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

test('two games being played: every screen, every control a person would press, and the screens against each other',async()=>{
  const page=await open({moment:'live'}),defects=[]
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
    // Standings: a lane and a pile explain themselves, the list is searched, filtered, shown whole, and an entry is followed.
    await page.press(page.visible('.rt-lane')[0]);assert.match(page.text('#standRace'),/D\.C\. is 15th of 264 at 11–3, 2 wins behind first/);await page.press(page.visible('.rt-col')[6]);assert.match(page.text('#standRace'),/13 entries are 2 wins behind first\. DJS and D\.C\. are among them\./)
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
    assert.deepEqual(JSON.parse(page.localStorage.getItem('poolcenter.home.dashboard.v2')),{version:2,order:['race','four','next','root','rows'],hidden:['four']});await page.key('Escape');assert.equal(page.$('dashPanel').open,false);assert.equal(page.doc.activeElement.hasAttribute('data-dash-customize'),true,'focus goes back to the row that opened it')
    await page.visit('home');assert.doesNotMatch(page.text(page.panel()),/YOUR FOUR/);assert.ok(page.text(page.panel()).indexOf('WHAT’S NEXT')<page.text(page.panel()).indexOf('WHO TO ROOT FOR'));reads(page,defects,'live home, customized')
    await page.visit('more');await page.press('[data-dash-customize]');await page.press('[data-dash-reset]');await page.press(page.visible('#dashPanel [data-dash-close]').at(-1));await page.visit('home');assert.ok(page.text(page.panel()).indexOf('YOUR FOUR')<page.text(page.panel()).indexOf('WHO TO ROOT FOR'))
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
   const page=await open({moment})
   try{
    const css=WIDTHS.map(w=>[w,page.at(w)])
    const look=(view,el,box,room)=>{
      const word=flat(el.textContent)
      if(!NAMES.includes(word))return
      seen.set(view,(seen.get(view)||0)+1)
      for(const [w,at] of css){
        const say=t=>defects.add(`${view} at ${w}px: ${word}: ${t}`),family=at.own(el,'font-family'),size=px(at.own(el,'font-size'),w),spacing=parseFloat(at.own(el,'letter-spacing'))||0
        if(!family.includes('--pc-display'))say('written in '+(family||'the text face'))
        if(el.classList.contains('sc-plate')&&!/^var\(--pc-(?:bg|on-accent|ink-3)\)$/.test(at.own(el,'color')))say('coloured '+at.own(el,'color'))
        if(!(size>=12))say(size+'px letters')
        if(!box)continue
        const pad=el.classList.contains('sc-plate')?2*px(at.own(el,'padding').split(' ').at(-1),w):0,need=gothicWidth(word,size,spacing)+pad,has=px(at.own(box,'width'),w)-room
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
      for(const el of page.visible('.sc-plate')){const cell=el.parentNode;look(view,el,cell.matches('.pk-col')||cell.localName==='th'&&cell.closest('.se-grid')?cell:null,cell.matches('.pk-col')?.5:0)}
      // A plate in a list of the four: no wider than its column lets it be, and the column is the one drawn (92px, 76px under 400px).
      for(const el of page.visible('.sc-fours>.sc-four>.sc-plate')){
        const row=el.parentNode,word=flat(el.textContent),vars={'--sc-name':row.parentNode.style.getPropertyValue('--sc-name')};fours.set(view,(fours.get(view)||0)+1)
        if(!vars['--sc-name'])defects.add(`${view}: the list of ${word} does not say what room its names need`)
        for(const [w,at] of css){
          const column=len(at.own(row,'grid-template-columns').split(' minmax')[0],w,{em:px(at.own(row,'font-size'),w),vars}),most=len(at.own(el,'max-width'),w,{of:column}),need=gothicWidth(word,px(at.own(el,'font-size'),w),parseFloat(at.own(el,'letter-spacing'))||.01)+12
          if(column!==(w<400?76:92))defects.add(`${view} at ${w}px: the column of ${word} is ${column}px`)
          if(!(need<=most))defects.add(`${view} at ${w}px: ${word}: ${need.toFixed(1)}px in ${most.toFixed(1)}px`)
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
  let page=await open({moment:'final'});const defects=[]
  try{
    await everyScreen(page,defects,'final',{calm:true});const {home}=await screensAgree(page,defects,'final')
    assert.equal(page.shown('#liveMark'),false);assert.match(page.text('.sc-line'),/^All 14 games are over/)
    assert.deepEqual([home.DJS.place,home.DJS.record,home.DJS.sub,home.DJS.gap],['4th','12–2','Out of first','level on wins'])
    await page.visit('picks');assert.match(page.text('.pk-key'),/^right\s+wrong$/,'no game is being played, so the key has no "ahead now"');assert.match(page.text('#picksGrid'),/\nRIGHT \| 12 \| 9 \| 12 \| 10 \| of 14\nTIEBREAK GUESS \| 66 \| 51 \| 45 \| 41 \| 51 final/)
    await page.visit('whatif');assert.match(page.text(page.panel()),/Every game of Week 13 is over, so there is nothing left to pick/);assert.equal(page.visible('#whatifGames button').length,0)
    await page.visit('share');await page.press('[data-share-card="results"]',{wait:1200});assert.match(page.text('.share-dialog'),/\(picture: [^)]{40,}/);await page.key('Escape');fresh(page,defects,'final share')
  }finally{page.close()}
  // A link to a screen under a tab opens it, with its tab marked; an unknown name opens Standings as before; Survivor still answers.
  for(const [search,view,tab] of[['?view=whatif','whatif','standings'],['?view=survivor','survivor','more'],['?view=nonsense','standings','standings'],['?view=sheet&season=2026&week=12','sheet','more']]){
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
    const page=await open({now:feed==='pre'?'2026-12-03T15:00:00Z':'2026-12-09T15:00:00Z',answers:url=>answerTo(url,{events:()=>FEEDS[feed](),config})})
    try{
      assert.match(page.text(page.panel()),/The whole pool’s picks are not published for this week/,feed);assert.equal(page.shown('#tbLine'),true,feed+': the line of guesses')
      assert.equal(flat(page.$('tbAlt').textContent),'Tiebreak guesses: D.C. 38, JC 41, DJS 44.'+total,feed);assert.deepEqual(page.$('tbMarks').querySelectorAll('.sc-tb-plate').map(n=>flat(n.textContent)),['D.C. 38','JC 41','DJS 44'],feed)
      await page.go('picks');assert.match(page.text('#picksGrid'),/\nTIEBREAK GUESS \| 38 \| 41 \| 44 \| –/,feed);fresh(page,defects,feed)
    }finally{page.close()}
  }
  assert.deepEqual(defects,[])
})

test('scores change play by play until both games are final, with every screen checked on the way',async()=>{
  const page=await open({moment:'live',view:'home'}),defects=[]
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
    await page.visit('home');assert.match(page.text(page.panel()),/D\.C\. FINISHED FIRST[\s\S]*total, which was 79\./);await page.visit('season');assert.match(page.text(page.panel()),/JC\s+1ST\s+127–55/)
  }finally{page.close()}
  assert.deepEqual(defects,[])
})

test('scores stop arriving and come back; the sheet cannot be checked; a week cannot be opened: said in plain words, nothing live, no path to first',async()=>{
  const page=await open({moment:'live',view:'home'}),defects=[]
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
    await everyScreen(page,defects,'sheet not checked');await page.visit('standings');assert.match(page.text('#standRace'),/NOT CHECKED[\s\S]*could not be checked just now, so what can still happen is not said\. The scores are current\./);assert.doesNotMatch(page.text('#standRace'),/DELAYED|Scores are delayed/)
    for(const row of Object.values(fourOf(page,'standFour')))assert.match(row.sub,/not said until the sheet is checked$/);await page.visit('whatif');assert.equal(page.visible('#whatifGames button').length,0)
    page.net.index='ok';await page.advance(10500);await page.visit('standings');assert.match(page.text('#standRace'),/LIVE\s+264 entries/);assert.match(fourOf(page,'standFour').DJS.sub,/can still finish first/)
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
    const page=await open({moment:'live',view:'standings',network:{[what]:how}}),where=`${what}, ${how}`
    try{
      assert.match(page.text('.sc-line'),line,where);assert.match(page.text('#standRace'),why,where);assert.match(page.text('#standRace'),/WAITING\s+264 entries[\s\S]*First place: not known yet/,where)
      for(const view of VIEWS){await page.visit(view);reads(page,defects,`${where}, ${view}`,{calm:true});if(!['season','how','share'].includes(view)&&none.test(page.text(page.panel())))defects.push(`${where}, ${view}: "${none.exec(page.text(page.panel()))[0]}" is said of a week nobody can count`)}
      for(const id of ['homeFour','standFour']){await page.visit(id==='homeFour'?'home':'standings');for(const [n,r] of Object.entries(fourOf(page,id)))assert.deepEqual([r.place,r.record,r.gap],['No place yet','',''],`${where}, ${id}, ${n}`)}
      for(const row of page.visible('#everyEntry .ff-row').slice(0,6))assert.equal(flat(row.children[0].textContent)+flat(row.children[2].textContent),'',where+': Every entry gives a place or a record')
      // With the rulings out of reach every game is on hold: Home says so in a sentence and does not list fourteen of them.
      await page.visit('home');if(what==='rulings'){assert.equal(page.visible('#homeRoot .sc-game').length,0);assert.match(page.text(page.panel()),/no game counts for anybody yet\. Games has the scores\./)}
      page.net[what]='ok';await page.advance(10500);await page.visit('standings');assert.match(page.text('#standRace'),/^THE RACE\s+LIVE\s+264 entries/,where);assert.match(fourOf(page,'standFour').DJS.sub,/can still finish first/)
      page.problems.splice(0);page.said.error.splice(0)   // the answers that failed are this test's own doing
      await everyScreen(page,defects,where+', and back')
    }finally{page.close()}
  }
  // Before the first kickoff the feed says that nothing has begun, with the rulings read or not.
  const page=await open({moment:'pre',view:'standings',network:{rulings:'fail'}})
  try{assert.match(page.text('#standRace'),/NOT STARTED[\s\S]*No game has started\. The pool’s rulings cannot be read right now\./);assert.equal(flat(page.$('standFourFact').textContent),'not started')}finally{page.close()}
  assert.deepEqual(defects,[])
})

test('the organizer publishes revision 2 with corrections while the page is open',async()=>{
  const page=await open({moment:'live',view:'standings'}),defects=[]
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
    assert.deepEqual(titles,['The race','Your four','Who to root for, and What if','Picks, Compare and More']);assert.equal(tour.open,false)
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
  const page=await open({moment:'auto',view:'standings'}),defects=[]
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
  const page=await open({moment:'live',entries:600}),defects=[]
  try{
    await everyScreen(page,defects,'600 entries');await screensAgree(page,defects,'600 entries');await page.visit('standings');assert.match(page.text('#standRace'),/LIVE\s+600 entries/)
    // The same scores again: the screen on show is not written to at all, whichever it is (the clock's own line apart).
    for(const view of['home','standings','picks','games']){await page.visit(view);await page.advance(10500);const check=page.$('standRace').querySelector('.rt-check'),was=page.doc.work;await page.advance(10000)
      const wrote=page.doc.work-was;assert.ok(wrote<=6,`${view}: ${wrote} writes for a refresh that changed nothing`)}
    fresh(page,defects,'600 entries, refreshed')
  }finally{page.close()}
  assert.deepEqual(defects,[])
})
