// What the browser scripts in acceptance/ read off the page and expect there, run on the real page in Node (whole-page.mjs) with
// the same made-up weeks: their count of every place, record and path, and the words of each state of a week. A browser run is
// for what only a browser can tell (what is cut off, what covers what, what is too small to press); it should never be spent on a
// script that looks for a part or a sentence the page no longer has.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {open,VIEWS} from './test-support/whole-page.mjs'
import {FEEDS,answerTo,weekConfig} from './acceptance/synthetic-week.mjs'
import {EDGES,FACTS,FILTERS,PARTS,READS,SCREENS,SHARED,STATES,TABS,differences,edge,feedOf,headFaults,lettered,recount,rulingsOf,saysLive,week} from './acceptance/page-reads.mjs'
const LATER='2027-01-02T15:00:00Z',GAMEDAY='2026-12-07T03:00:00Z'

for(const size of [264,512])test(`${size} entries: every row the page lists is the row counted from the picks and the scores, through ties, a suspended game, a void, scores that stop and the finals`,async()=>{
  const config=week(size),pool={facts:FACTS.at44,ruled:FACTS.at44}
  const page=await open({now:GAMEDAY,answers:url=>answerTo(url,{events:()=>feedOf(pool.facts),config,rulings:()=>rulingsOf(pool.facts??pool.ruled)})})
  try{
    assert.equal(page.view,'standings','the app opens on the race');assert.equal(READS.entries().length,8);await page.press('#everyEntry .ff-more')
    const at=async(name,note,options)=>{
      const facts=FACTS[name]??null,was=pool.ruled;pool.facts=facts;if(facts)pool.ruled=facts
      await page.advance(facts?20000:41000)
      const want=recount(config,facts??was,options),race=READS.race()
      assert.deepEqual(differences(want,READS.entries()).slice(0,5),[],name);assert.equal(race.first,want.first,name);assert.match(race.note,note,name);return want
    }
    const LIVE='^Live projection: a game in progress counts as it stands now\\. Not official until every game is final\\.',total=n=>` Tiebreak game total so far: ${n}\\.$`
    let want=await at('at44',new RegExp(LIVE+total(44)));assert.deepEqual(want.leaders.map(e=>e.name),['D.C.','field-0001','field-0002'])
    assert.deepEqual(want.field.filter(e=>e.w===13).map(e=>[e.place,e.guess]),[[1,47],[1,41],[1,47],[4,50],[5,0],[6,null]],'a prediction of 0 is a prediction; none at all is the furthest')
    want=await at('at47',new RegExp(LIVE+total(47)));assert.deepEqual(want.leaders.map(e=>e.name),['D.C.','field-0002'])
    await at('leading',new RegExp(LIVE+total(47)));await at('held',new RegExp(LIVE+' A game is on hold and counts for nobody\\.'+total(47)),{withheld:'hold'});await at('voided',new RegExp(LIVE+total(47)))
    await at('nothing',new RegExp('^Scores are delayed\\. This is the last known picture, not the current one\\.'+total(47)),{withheld:'old'});assert.match(READS.status(),/^Scores are not arriving/)
    want=await at('at50',new RegExp(LIVE+total(50)));assert.deepEqual(want.leaders.map(e=>e.name),['field-0003'])
    want=await at('end',/^Official: every game is final\. Tiebreak game total: 48\.$/);assert.deepEqual(want.leaders.map(e=>e.name),['D.C.','field-0002'])
    // The two weeks the keyboard is tried on: between two windows of games, and before the first one.
    await at('between',/^No game is being played right now, so this is the week so far\. Not official until every game is final\.$/)
    assert.deepEqual(page.all('#standRace .rt,#homeRace .rt').map(rt=>[rt.getAttribute('data-state'),rt.querySelector('.rt-state').textContent]),[['between','So far'],['between','So far']])
    pool.facts=pool.ruled=FACTS.early;await page.advance(20000);assert.match(READS.race().note,/^No game has started\./)
    await page.press('[data-row="stand-whatif"]');assert.equal(page.view,'whatif');assert(page.find(PARTS.whatif.bar+'.is-sticky'),'the line that stays in sight');assert.equal(page.all(PARTS.whatif.side).length,2*FACTS.early.length)
    // The first six games on: the short switches with a score, each called by the words on it.
    await page.visit('standings');pool.facts=pool.ruled=FACTS.sunday;await page.advance(20000);await page.press('[data-row="stand-whatif"]')
    const sides=READS.sides();assert.equal(sides.length,2*FACTS.sunday.length);assert(sides.filter(([words])=>/^[A-Z]+ \d+$/.test(words)).length>=12);for(const [words,name] of sides)assert(name.startsWith(words),`"${words}" is called "${name}"`)
    await page.visit('standings');pool.facts=pool.ruled=FACTS.end;await page.advance(20000)
    // While the race tells a new score the last holder of first place stands beside the new one, for the eye alone: it is not read.
    const first=page.find('#standRace .rt-first'),was=first.ownerDocument.createElement('span');was.className='rt-was';was.setAttribute('aria-hidden','true');was.textContent='3 tied \u00b7 13\u20130';first.insertBefore(was,first.firstChild)
    assert.equal(READS.race().first,want.first);was.remove()
    // Your four, in the words of the count.
    assert.deepEqual(READS.four().sort(),want.field.filter(e=>e.mine).map(e=>[e.name,e.placeWords,e.record]).sort())
    assert.deepEqual(page.problems,[])
  }finally{page.close()}
})
test('what a script presses is where it looks for it: following, the filters, the search, the tabs, every screen, the first visit',async()=>{
  const config=week(264),answers=url=>answerTo(url,{events:()=>feedOf(FACTS.at47),config,rulings:()=>[]}),S=PARTS.standings
  let page=await open({now:GAMEDAY,answers})
  try{
    for(const part of Object.values(S))assert(page.find(part),part)
    await page.press(S.all);const rows=()=>page.all(S.row),row=rows()[60],name=row.querySelector('.ff-who').children[0].textContent
    await page.press(row);assert.equal(row.getAttribute('aria-pressed'),'true');assert.match(row.querySelector('.ff-full').textContent,new RegExp('^'+name+' is '))
    assert.deepEqual(page.all(S.filter+' option').map(o=>o.textContent),FILTERS)
    for(const [label,n] of [[FILTERS[1],1],[FILTERS[2],4],[FILTERS[3],2],[FILTERS[0],264]]){await page.choose(S.filter,label);assert.equal(rows().length,n,label)}
    await page.type(S.find,'field-0100');assert.equal(rows().length,1);await page.type(S.find,'nobody');assert.equal(rows().length,0);assert.equal(page.find('#everyEntry .ff-count').textContent,'No entry matches.');await page.type(S.find,'')
    await page.press(S.row+'[aria-pressed="true"]');assert.equal(rows().length,264);assert.equal(page.all(S.row+'[aria-pressed="true"]').length,0)
    for(const tab of TABS){await page.press(`#tabs [data-view-target="${tab}"]`);assert.equal(page.view,tab)}
    assert.deepEqual(Object.keys(SCREENS).sort(),[...VIEWS].sort(),'the scripts know every screen')
    for(const [view,under] of Object.entries(SCREENS)){for(const to of [under,view].filter(Boolean)){const way=page.visible(`[data-view-target="${to}"]`)[0];assert(way,`a way to ${to}`);await page.press(way)}assert.equal(page.view,view)
      for(const part of Object.values(PARTS[view]||{}))if(part!==S.all)assert(page.find(part),`${view}: ${part}`)}
    await page.visit('share');await page.press(PARTS.share.standings,{wait:2500});assert.equal(page.find('.share-dialog').open,true)
  }finally{page.close()}
  page=await open({now:GAMEDAY,answers,tour:true})
  try{for(let card=1;card<5;card++){const d=page.find('dialog.sc-tour[open]');assert(d,`card ${card}`);assert.match(d.textContent,new RegExp(card+' of 4'));await page.press(d.querySelector('.sc-btn.is-ink'))}assert.equal(page.find('dialog.sc-tour[open]'),null)}finally{page.close()}
})
test('the head with larger letters: a week that is cut, a page that is wider and half a word of the name are each told, and a word that has left whole is not',()=>{
  // 320px at twice the size, as worked out in screens.test.mjs: "Pool" stays, " Center" stands on the line below, the week ends at the gutter.
  const good={times:2,screen:320,pushed:0,week:{left:181.5,right:304,top:10,bottom:54},label:{left:191.5,right:289,top:12,bottom:52},triangle:15,row:{left:27,right:169.5,top:0,bottom:54},words:[{text:'Pool',left:27,right:103.8,top:0,bottom:0},{text:'Center',left:27,right:154.2,top:54,bottom:54}]}
  assert.deepEqual(headFaults(good),[])
  assert.deepEqual(headFaults({...good,week:{...good.week,right:242.5}}),['letters at 200%: the week is cut off: its words and triangle end at 304px and its box at 242.5px'],'the fault of 31 December 2026: a box narrower than its words')
  assert.deepEqual(headFaults({...good,pushed:35}),['letters at 200%: the head makes the page 35px wider than the screen'])
  assert.deepEqual(headFaults({...good,row:{...good.row,right:90}}),['letters at 200%: "Pool" of the name is cut in the middle'])
  // What the read looks for is on the page as it ships.
  const page=readFileSync(new URL('./index.html',import.meta.url),'utf8');for(const part of ['class="sc-name"','class="sc-name-words"','class="sc-week"','id="weekNow"','class="sc-week-select"'])assert(page.includes(part)&&String(lettered).includes(part.split('"')[1]),part)
})
test('rulings that cannot be read when the app opens: the script waits for words the page says',async()=>{
  const config=week(264);let unread=true
  const page=await open({now:GAMEDAY,answers:url=>answerTo(url,{events:()=>feedOf(FACTS.at47),config,rulings:()=>unread?null:rulingsOf(FACTS.at47)})})
  try{
    const waits=READS.race();assert.deepEqual([waits.state,waits.first],['Waiting','First place: not known yet']);assert.match(waits.note,/^Nothing is counted yet\. The pool.s rulings cannot be read right now\./);assert.doesNotMatch(page.text(),/No scores yet|No game has started|Everyone is level|\b0\u20130\b/)
    unread=false;await page.advance(20000);await page.press(PARTS.standings.all);assert.deepEqual(differences(recount(config,FACTS.at47),READS.entries()),[])
  }finally{page.close()}
})
test('the weeks that fill the tiebreak line to its ends do fill it: a number at the very end, a total of 0 at the very start',async()=>{
  const seen=[]
  for(const ends of EDGES){
    const {config,facts}=edge(ends),page=await open({now:GAMEDAY,answers:url=>answerTo(url,{events:()=>feedOf(facts),config})})
    try{
      const wide=page.find('#tbLine').clientWidth,at=n=>parseFloat(n.style.left),ticks=page.all('#tbMarks .sc-tb-tick').map(at),total=page.find(PARTS.standings.total);assert(page.find('#standTiebreak'));assert(wide>200)
      assert.equal(total?.textContent??null,ends[1]===null?null:ends[1]+' so far');seen.push([ends.join(' '),Math.max(...ticks)===wide,total?Math.round(100*at(total)/wide):null]);assert.deepEqual(page.problems,[])
    }finally{page.close()}
  }
  assert.deepEqual(seen.filter(([,full])=>!full).map(([ends])=>ends),['48 0','53 2'],'in every other week the last number stands at the very end');assert.equal(seen.find(([ends])=>ends==='48 0')[2],0)
  for(const [ends,,part] of seen)if(part!==null&&ends!=='48 44')assert(part<12||part>88,`${ends}: ${part}% along the line`)
})
test('a count that is wrong anywhere is told: the comparison is not empty by itself',async()=>{
  const config=week(264),page=await open({now:GAMEDAY,answers:url=>answerTo(url,{events:()=>feedOf(FACTS.at47),config})})
  try{
    await page.press('#everyEntry .ff-more');const want=recount(config,FACTS.at47),rows=READS.entries();assert.deepEqual(differences(want,rows),[])
    for(const [part,value] of [['place','1st'],['record','12\u20131'],['path','Finished first'],['gap','in front'],['name','field-9999']])assert.equal(differences(want,rows.map((r,i)=>i===40?{...r,[part]:value}:r)).length,1,part)
    assert.equal(differences(want,rows.slice(1)).length,1);assert(differences(recount(config,FACTS.at44),rows).length>0)
  }finally{page.close()}
})
for(const now of [GAMEDAY,LATER])test(`the words of each state of a week, looked at on ${now.slice(0,10)}`,async()=>{
  for(const [name,want] of Object.entries(STATES)){
    let feed=name==='duplicate'?'live':name
    const config=weekConfig(120),page=await open({now,answers:url=>answerTo(url,{events:()=>FEEDS[feed](),config})})
    try{
      if(name==='duplicate'){feed=name;await page.advance(11000)}
      await page.visit('home');assert.equal(READS.ready(),true,name);assert.match(READS.status(),want.status,name);assert.equal(READS.live(),want.live,name);assert.equal(READS.progress(),want.progress,name)
      await page.visit('standings');const race=READS.race();assert.equal(race.state,want.race[0],name);assert.match(race.first,want.race[1],name);assert.match(race.note,want.race[2],name)
      await page.visit('games');const games=READS.games();assert.deepEqual([games.now.length,games.soon,games.final,games.live],[...want.games,want.live],name)
      await page.visit('picks');assert.deepEqual(READS.picks(),{names:['D.C.','JC','DJS','Thaddeus'],groups:want.picks},name)
      if(!want.live)for(const view of VIEWS){await page.visit(view);if(view!=='how')assert.deepEqual(saysLive(page.text()),[],`${name}, ${view}: nothing is called live`)}
      if(SHARED[name]){await page.visit('share');await page.press(PARTS.share.standings,{wait:2500});const alt=page.find('.share-image').getAttribute('alt');assert.match(alt,SHARED[name],name);if(!want.live)assert.doesNotMatch(alt,/\bLIVE\b/,name)}
      assert.deepEqual(page.problems,[],name)
    }finally{page.close()}
  }
})
