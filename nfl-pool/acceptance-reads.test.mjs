// What the browser scripts in acceptance/ read off the page and expect there, run on the real page in Node (whole-page.mjs) with
// the same made-up weeks: their count of every place, record and path, and the words of each state of a week. A browser run is
// for what only a browser can tell (what is cut off, what covers what, what is too small to press); it should never be spent on a
// script that looks for a part or a sentence the page no longer has.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {open,VIEWS} from './test-support/whole-page.mjs'
import {FEEDS,answerTo,weekConfig} from './acceptance/synthetic-week.mjs'
import {deflateSync} from 'node:zlib'
import {fieldView} from './answer.js'
import {fieldPlan,fieldShot,ownCard} from './football-field.js'
import {EDGES,FACTS,FILTERS,MOMENTS,PARTS,READS,SCREENS,SHARED,STATES,TABS,differences,edge,feedOf,fieldBoxes,fieldFaults,fieldFirst,fieldLetters,fieldLie,fieldMoving,fieldSeen,fieldWatch,headFaults,isLeather,leather,lettered,measure,pixels,recount,rulingsOf,saysLive,underOf,week,tourWatch} from './acceptance/page-reads.mjs'
const LATER='2027-01-02T15:00:00Z',GAMEDAY='2026-12-07T03:00:00Z'

for(const size of [264,512])test(`${size} entries: every row the page lists is the row counted from the picks and the scores, through ties, a suspended game, a void, scores that stop and the finals`,async()=>{
  const config=week(size),pool={facts:FACTS.at44,ruled:FACTS.at44}
  const page=await open({now:GAMEDAY,view:'standings',answers:url=>answerTo(url,{events:()=>feedOf(pool.facts),config,rulings:()=>rulingsOf(pool.facts??pool.ruled)})})
  try{
    assert.equal(page.view,'standings');assert.equal(READS.entries().length,8);await page.press('#everyEntry .ff-more')
    // Each state: every row as counted, who is in the end zone, the line over the list, and the tiebreak game's total in its heading.
    const at=async(name,note,total,options)=>{
      const facts=FACTS[name]??null,was=pool.ruled;pool.facts=facts;if(facts)pool.ruled=facts
      await page.advance(facts?20000:41000)
      const want=recount(config,facts??was,options),stand=READS.stand()
      assert.deepEqual(differences(want,READS.entries()).slice(0,5),[],name);assert.equal(stand.first,want.first,name);assert.equal(stand.note,note,name);assert.match(stand.total,total,name);return{...want,stand}
    }
    const LIVE='As it stands now. Official when every game is final.',total=n=>new RegExp(` total so far: ${n}$`)
    let want=await at('at44',LIVE,total(44));assert.deepEqual(want.leaders.map(e=>e.name),['D.C.','field-0001','field-0002']);assert.equal(want.stand.zone,'First place');assert.equal(want.stand.why,'')
    assert.deepEqual(want.field.filter(e=>e.w===13).map(e=>[e.place,e.guess]),[[1,47],[1,41],[1,47],[4,50],[5,0],[6,null]],'a prediction of 0 is a prediction; none at all is the furthest')
    want=await at('at47',LIVE,total(47));assert.deepEqual(want.leaders.map(e=>e.name),['D.C.','field-0002'])
    await at('leading',LIVE,total(47));want=await at('held',LIVE,total(47),{withheld:'hold'});assert.equal(want.stand.why,'What can still happen is not said while a game is on hold.');want=await at('voided',LIVE,total(47));assert.equal(want.stand.why,'')
    await at('nothing','Last known. What can still happen is not said while scores are old.',total(47),{withheld:'old'});assert.match(READS.status(),/^Scores are not arriving/)
    want=await at('at50',LIVE,total(50));assert.deepEqual(want.leaders.map(e=>e.name),['field-0003']);assert.equal(want.stand.first,'field-0003 \u00b7 '+want.leaders[0].record)
    want=await at('end','',/ total: 48$/);assert.deepEqual(want.leaders.map(e=>e.name),['D.C.','field-0002']);assert.equal(want.stand.zone,'First in week 13')
    // The two weeks the keyboard is tried on: between two windows of games, and before the first one.
    await at('between','So far. Official when every game is final.',/^$/)
    pool.facts=pool.ruled=FACTS.early;await page.advance(20000);assert.deepEqual([READS.stand().zone,READS.stand().first,READS.stand().note],['First place','',''],'before the first game the end zone is nobody\'s')
    await page.press('[data-row="stand-whatif"]');assert.equal(page.view,'whatif');assert(page.find(PARTS.whatif.bar+'.is-sticky'),'the line that stays in sight');assert.equal(page.all(PARTS.whatif.side).length,2*FACTS.early.length)
    // The first six games on: the short switches with a score, each called by the words on it.
    await page.visit('standings');pool.facts=pool.ruled=FACTS.sunday;await page.advance(20000);assert.deepEqual([READS.stand().note,READS.stand().total],[LIVE,''],'six games on and the tiebreak game not begun');await page.press('[data-row="stand-whatif"]')
    const sides=READS.sides();assert.equal(sides.length,2*FACTS.sunday.length);assert(sides.filter(([words])=>/^[A-Z]+ \d+$/.test(words)).length>=12);for(const [words,name] of sides)assert(name.startsWith(words),`"${words}" is called "${name}"`)
    await page.visit('standings');pool.facts=pool.ruled=FACTS.end;await page.advance(20000)
    // Your four, in the words of the count.
    assert.deepEqual(READS.four().map(r=>r.slice(0,3)).sort(),want.field.filter(e=>e.mine).map(e=>[e.name,e.placeWords,e.record]).sort());assert.deepEqual(READS.four().map(r=>r[3]),['','','',''],'and when the week is over nothing is said over them')
    assert.deepEqual(page.problems,[])
  }finally{page.close()}
})
test('what a script presses is where it looks for it: following, the filters, the search, the tabs, every screen, the first visit',async()=>{
  const config=week(264),answers=url=>answerTo(url,{events:()=>feedOf(FACTS.at47),config,rulings:()=>[]}),S=PARTS.standings
  let page=await open({now:GAMEDAY,view:'standings',answers})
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
  try{for(let card=1;card<5;card++){const d=page.find('dialog.sc-tour[open]');assert(d,`card ${card}`);assert.match(d.textContent,new RegExp(card+' of 4'));await page.press(d.querySelector('.sc-btn.is-ink'))}assert.equal(page.find('dialog.sc-tour[open]'),null)
    // And again as field-tour-browser.mjs opens them, from any screen: the footballs it counts on each card.
    page.find('[data-tour-open]').click();for(const n of [4,4,1,0]){const d=page.find('dialog.sc-tour[open]');assert.equal(d.querySelectorAll('.fb-name').length,n);await page.press(d.querySelector('.sc-btn.is-ink'))}assert.equal(page.find('dialog.sc-tour[open]'),null)
  }finally{page.close()}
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
  const page=await open({now:GAMEDAY,view:'standings',answers:url=>answerTo(url,{events:()=>feedOf(FACTS.at47),config,rulings:()=>unread?null:rulingsOf(FACTS.at47)})})
  try{
    const waits=READS.stand();assert.deepEqual([waits.zone,waits.first],['First place','']);assert.match(waits.note,/^Nobody has a place until the pool.s rulings can be read\.$/);assert.doesNotMatch(page.text(),/No scores yet|No game has started|Everyone is level|\b0\u20130\b/)
    await page.visit('home');assert.deepEqual([READS.field().answer,READS.field().state,READS.field().tour,READS.field().strip],['No places yet.','waiting','off',''],'and the field on Home waits with it')
    assert.doesNotMatch(page.text(),/No scores yet|No game has started|Everyone is level|Everyone starts level|\b0\u20130\b/);await page.visit('standings')
    unread=false;await page.advance(20000);await page.press(PARTS.standings.all);assert.deepEqual(differences(recount(config,FACTS.at47),READS.entries()),[])
  }finally{page.close()}
})
test('the weeks with the tiebreak guesses furthest apart, a total of 0 and no total yet: every guess stands in its cell, the heading says the total, and nothing is placed by measure',async()=>{
  const seen=[]
  for(const ends of EDGES){
    const {config,facts}=edge(ends),page=await open({now:GAMEDAY,view:'standings',answers:url=>answerTo(url,{events:()=>feedOf(facts),config})})
    try{
      const cells=READS.guesses(),stand=READS.stand();assert(page.find('#standTiebreak'));assert(page.find(PARTS.standings.guesses));assert(cells.length>=3&&cells.every(c=>c.length===3&&c[0]&&/^\d+$/.test(c[1])),ends.join(' '))
      assert.match(stand.total,ends[1]===null?/^$/:new RegExp(' total so far: '+ends[1]+'$'),ends.join(' '));assert.equal(cells.every(c=>ends[1]===null?c[2]==='':/^\d+ off$/.test(c[2])),true,ends.join(' ')+': how far off, once there is a total')
      seen.push(ends.join(' '));assert.equal(page.all('#tbGuesses [style*="left"]').length,0);assert.deepEqual(page.problems,[])
    }finally{page.close()}
  }
  assert(seen.includes('48 0')&&seen.length===EDGES.length)
})
test('every screen is reached the way field-browser.mjs goes, while games are on and when the week is over, and the total of the tiebreak game is empty before kickoff',async()=>{
  const config=weekConfig(260)
  for(const feed of ['live','final']){
    const page=await open({now:GAMEDAY,answers:url=>answerTo(url,{events:()=>FEEDS[feed](),config})})
    try{
      await page.visit('home')
      for(const view of Object.keys(SCREENS)){for(const to of [underOf(view,feed==='final'),view].filter(Boolean)){const way=page.visible(`[data-view-target="${to}"]`)[0];assert(way,`${feed}: a way to ${to}, for ${view}`);await page.press(way)}assert.equal(page.view,view,feed)}
      await page.visit('standings');assert.equal(page.visible('.view-panel:not([hidden]) [data-view-target="whatif"]').length,feed==='final'?0:1,feed+': Standings offers What if only while there is something left to pick')
    }finally{page.close()}
  }
  for(const ends of [EDGES[0],EDGES[3]]){const {config,facts}=edge(ends),page=await open({now:GAMEDAY,view:'standings',answers:url=>answerTo(url,{events:()=>feedOf(facts),config})});try{assert.equal(page.all(PARTS.standings.total).length,1);assert.equal(page.find(PARTS.standings.total).textContent.trim()==='',ends[1]===null)}finally{page.close()}}
})
test('a count that is wrong anywhere is told: the comparison is not empty by itself',async()=>{
  const config=week(264),page=await open({now:GAMEDAY,view:'standings',answers:url=>answerTo(url,{events:()=>feedOf(FACTS.at47),config})})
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
      const field=READS.field();assert.deepEqual([field.answer,field.stands],want.field,name);assert.equal(field.balls.length,4,name);assert.equal(READS.laid(),true,name)
      await page.visit('standings');const stand=READS.stand();assert.equal(stand.zone,want.stand[0],name);assert.match(stand.first,want.stand[1],name);assert.match(stand.note,want.stand[2],name);assert.match(stand.why,want.stand[3],name)
      await page.visit('games');const games=READS.games();assert.deepEqual([games.now.length,games.soon,games.final,games.live],[...want.games,want.live],name)
      await page.visit('picks');assert.deepEqual(READS.picks(),{names:['D.C.','JC','DJS','Thaddeus'],groups:want.picks},name)
      if(!want.live)for(const view of VIEWS){await page.visit(view);if(view!=='how')assert.deepEqual(saysLive(page.text()),[],`${name}, ${view}: nothing is called live`)}
      if(SHARED[name]){await page.visit('share');await page.press(PARTS.share.standings,{wait:2500});const alt=page.find('.share-image').getAttribute('alt');assert.match(alt,SHARED[name],name);if(!want.live)assert.doesNotMatch(alt,/\bLIVE\b/,name)}
      assert.deepEqual(page.problems,[],name)
    }finally{page.close()}
  }
})

// ---- The field on Home, as the browser scripts read it (READS.field) and measure it (fieldBoxes and the rest).
test('before kickoff, in the week the browser looks at: the card about the kickoff stands on the bench alone, clear of every ball with picks, its chalk and the teams all three need, at every width of that look',async()=>{
  const config=week(264),page=await open({now:GAMEDAY,answers:url=>answerTo(url,{events:()=>feedOf(FACTS.early),config,rulings:()=>[]})})
  try{
    const asked={};document.dispatchEvent(new CustomEvent('poolcenter:scene-ask',{detail:asked}));const view=fieldView(asked.scene),start=view.stops[0]
    assert.deepEqual([start.key,start.name,view.needs.label,view.needs.all.length>0],['start','8 games','All three need',true])
    for(const [width,room] of [[320,281],[320,557],[360,380],[360,584],[412,431],[412,584],[768,584]])for(const letters of [.8,1]){
      const plan=fieldPlan(view,{width,room,letters}),shot=fieldShot(plan,null,{keep:plan.balls.map(b=>b.id),high:ownCard(plan,start.line)});assert.deepEqual(shot.fade.filter(k=>k!=='bench'&&!plan.seats.some(id=>k==='ball:'+id||k==='place:'+id)),[],`${width}px, room ${room}, letters ${letters}`);assert.equal(plan.seats.length,1)
    }
  }finally{page.close()}
})
test('the field on Home in the four moments a browser looks at it in, and one score later: the answer, the end zone, each ball with its place and whether it is pencil, the tour, the strip and the sentences are the count\'s and the page\'s',async()=>{
  const config=week(264),pool={facts:FACTS.early},H=PARTS.home
  const page=await open({now:GAMEDAY,answers:url=>answerTo(url,{events:()=>feedOf(pool.facts),config,rulings:()=>rulingsOf(pool.facts)})})
  try{
    assert.equal(page.view,'home','an address that names no view opens on Home');for(const part of Object.values(H))assert(page.find(part),part)
    const at=async facts=>{pool.facts=facts;await page.advance(20000);const field=READS.field();assert(field,'the field is on Home');return field}
    // How far from first a ball is said to be, with where it lies: what a score that moves it changes.
    const lies=field=>field.balls.map(b=>b.name+' '+b.where+' '+(/(\d+) wins? behind/.exec(b.says)?.[1]??0)).join(', ')
    const STRIP={'before kickoff':/^Next DEN at KC Sun 1:00 PM BUF at MIA Sun 1:00 PM /,'many games on':/^DEN 7 KC 10 3rd 7:41 BUF 10 MIA 10 3rd 7:41 .* GB 22 CHI 10 3rd 7:41$/,'few games on':/^GB 10 CHI 10 3rd 7:41 JAX 20 TEN 27 3rd 7:41$/,over:/^$/}
    const FOOT={'few games on':['Whatever happens, D.C. finishes level for first.','The closest guess at the JAX\u2013TEN total then decides.']}
    for(const [name,moment] of Object.entries(MOMENTS)){
      // Places and records alone are counted here: every way fourteen open games can end is more than this count is for,
      // so what can still happen is left out of it, as it is while a game is on hold.
      const field=await at(moment.facts),want=recount(config,moment.facts,{withheld:'hold'}),mine=want.field.filter(e=>e.mine),started=name!=='before kickoff'
      assert.deepEqual([field.answer,field.first,field.small],[moment.answer,moment.first,!started?'':name==='over'?'FIRST IN WEEK 13':'FIRST PLACE'],name)
      if(started)assert.equal(field.first,fieldFirst(want),name+': the end zone says who the count puts first')
      assert.deepEqual(field.balls.map(b=>b.name).sort(),mine.map(e=>e.name).sort(),name);assert.deepEqual(field.balls.filter(b=>b.pencil).map(b=>b.name).sort(),moment.out,name+': who is pencil')
      for(const ball of field.balls){
        const e=mine.find(x=>x.name===ball.name),words=`${name}, ${ball.name}`
        assert.equal(ball.says.startsWith(ball.name+', '),true,words+': a ball is called by its name first')
        if(e.none){assert.deepEqual([ball.where,ball.place,ball.pencil,ball.fact],['bench','no picks',true,started?'No picks':'no picks'],words);continue}
        if(!started){assert.deepEqual([ball.where,ball.place,ball.fact],['turf','','Level'],words+': nobody has a place before kickoff');continue}
        assert.equal(ball.fact,e.placeWords,words+': the place it is called by is the count\'s');assert.equal(ball.where==='ez',e.first,words+': in the end zone when it is first');assert.equal(ball.gold,e.first,words)
        assert.equal(ball.place,e.first?'':e.placeWords,words+': the place written under it, which a ball in the end zone does not need')
      }
      // Nothing moves here (Node asks for less motion, as the scripts do for everything they measure), and nothing is pressed.
      assert.deepEqual([field.tour,field.step,field.glide,field.paused,field.balls.some(b=>b.pressed)],['off','','off',null,false],name)
      assert.match(field.strip,STRIP[name],name);assert.equal(field.to,'games',name);assert.deepEqual(field.foot,FOOT[name]??[],name);assert.equal(READS.laid(),true,name)
      assert.equal(page.shown(H.strip),!!field.strip,name+': the strip is on the page when it has words')
      // A ball pressed: its words are on the card under its own name, and pressed again they go.
      const first=page.visible(H.ball)[0];await page.press(first);let up=READS.field()
      assert.deepEqual([up.tour,up.balls[0].pressed,up.card[0]],['show',true,up.balls[0].name],name);assert(up.card[1],name+': the card has its large fact');await page.press(first);up=READS.field();assert.deepEqual([up.tour,up.balls[0].pressed],['off',false],name)
      // One score later, as the scripts play it: the team is said, a ball is somewhere else, and one more score is said too.
      if(moment.next){
        const then=await at(moment.next);assert.match(then.news,new RegExp('^'+moment.scorer+' scores\\.'),name);assert.notEqual(lies(then),lies(field),name+': the score the scripts play moves a ball')
        const later=await at(moment.later);assert.notEqual(later.news,then.news,name+': and the score after it is said')
      }
    }
    // The strip leads to Games.
    await at(FACTS.at47);await page.press(H.strip);assert.equal(page.view,'games')
    // What fieldBoxes, fieldLetters and fieldMoving look for is on the page as it ships, on a Sunday that has all of it.
    await page.visit('home');await at(FACTS.sunday)
    const sheet=readFileSync(new URL('./football-field.css',import.meta.url),'utf8'),looked=[fieldBoxes,fieldLetters,fieldMoving,fieldWatch,fieldSeen,tourWatch,READS.field,READS.laid].map(String).join('\n')
    for(const part of ['fbf-win','fbf-pic','fbf-band','fbf-yd','fbf-ball','fbf-small','fbf-word','fbf-need','fbf-teams','fbf-chalk','fbf-stands','fbf-out','fbf-place','fbf-probe','fbf-clock','fbf-answer','fbf-pause','fbf-card','fbf-who','fbf-strip','fbf-run','fbf-foot']){
      assert(looked.includes(part),part+' is looked for');assert(sheet.includes('.'+part),part+' is in the sheet');assert(page.find('#homeField .'+part),part+' is on the page')}
    assert(looked.includes('.fbf-break>span')&&sheet.includes('.fbf-break>span'),'a break in the lines')
    for(const mark of ['data-tour','data-step','data-glide'])assert(looked.includes(mark)&&page.find(H.field).hasAttribute(mark),mark)
    for(const kind of ['ball','place','number','zone','stands','bench','chalk'])assert(page.find(`#homeField [data-part^="${kind}"]`)||kind==='bench'||kind==='stands',kind+' has a name the watch of the tour can tell it by')
    // fieldSeen: what a mark became is what it was before its next change, and at last what it is now.
    window.fieldOld=[['data-tour','pick'],['data-step',''],['data-glide','off'],['data-step','game'],['data-glide','on'],['data-step','move']];window.fieldEye={takeRecords:()=>[['data-step','mid'],['data-step','land']].map(([attributeName,oldValue])=>({attributeName,oldValue}))}
    assert.deepEqual(fieldSeen(),{tour:['off'],step:['game','move','mid','land',''],glide:['on','off']})
    assert.deepEqual(page.problems,[])
  }finally{page.close()}
})
test('a field that is wrong is told: a name off its ball, a ball over a ball, chalk over a ball, a ball past the window; and a field that is right is not',()=>{
  const box=(left,top,wide,tall)=>({left,top,right:left+wide,bottom:top+tall}),ball=(name,left,top,more={})=>({name,where:'turf',yard:2,pencil:false,gold:false,place:'',box:box(left,top,72,41.8),word:box(left+20,top+18,32,12),...more})
  const good={screen:320,win:box(0,150,320,449),balls:[ball('D.C.',30,300),ball('JC',106,300),ball('DJS',200,300),ball('Thaddeus',232,540,{where:'bench',yard:null,pencil:true,place:'no picks',word:box(240,558,52,12)})],
    words:[{text:'2 BACK',kind:'yd',box:box(6,285,22,12)},{text:'NEED CHI',kind:'chalk',box:box(40,270,60,22)},{text:'no picks',kind:'place',box:box(245,586,46,15.6)}]}
  assert.deepEqual(fieldFaults(good),[]);assert.deepEqual(fieldFaults(null),['there is no field on Home'])
  const one=(change,pattern)=>{const read=structuredClone(good);change(read);const faults=fieldFaults(read);assert.equal(faults.length,1,faults.join(' | '));assert.match(faults[0],pattern)}
  one(r=>{r.balls[0].word=box(20,318,60,12)},/^D\.C\. is not whole on its ball: the name stands 20 to 80 across and 318 to 330 down, the ball 30 to 102 across and 300 to 341\.8 down$/)
  one(r=>{r.balls[1].box=box(101,300,72,41.8)},/^the balls of D\.C\. and JC lie over each other/)
  one(r=>{r.words[1].box=box(40,285,60,22)},/^"NEED CHI" \(chalk\) is written over D\.C\.'s ball/)
  one(r=>{r.words[0].box=box(6,300,26,12)},/^"2 BACK" \(the number of a line\) is written over D\.C\.'s ball/)
  one(r=>{r.balls[2].box=box(250,300,72,41.8);r.balls[2].word=box(270,318,32,12)},/^DJS's ball reaches past the window: it lies 250 to 322 across/)
  one(r=>{r.balls.pop()},/^3 balls are on the field, not your four$/)
  // Two balls that touch, or lie half a pixel into each other as a browser rounds them, are not over each other.
  const near=structuredClone(good);near.balls[1].box=box(102.4,300,72,41.8);near.balls[1].word=box(122.4,318,32,12);assert.deepEqual(fieldFaults(near),[])
  // Two fields are compared by where each ball lies, not by its pixels.
  const moved=structuredClone(good);moved.balls.reverse();for(const b of moved.balls){b.box.left+=40;b.box.right+=40}
  assert.deepEqual(fieldLie(moved),fieldLie(good));moved.balls[0].yard=3;assert.notDeepEqual(fieldLie(moved),fieldLie(good))
  assert.deepEqual(fieldLie(good)[0],['D.C.','turf',2,'leather',''])
})
test('a screenshot of a ball is read for its leather: the sheet\'s own browns count, the turf, the end zone, paper and the letters do not, and a picture written with any PNG filter is read',()=>{
  const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)),ballSheet=readFileSync(new URL('./football.js',import.meta.url),'utf8')+readFileSync(new URL('./football.css',import.meta.url),'utf8'),fieldSheet=readFileSync(new URL('./football-field.css',import.meta.url),'utf8')
  for(const brown of ['#b0652f','#8a4a22','#6a3618','#7a4120']){assert(ballSheet.includes(brown),brown+' is the ball\'s');assert.equal(isLeather(hex(brown)),true,brown)}
  for(const other of ['#2D6A3D','#1F4E2D','#7A5406','#6E4B04','#6B4A06','#5F4104','#17140F','#F6F3E8']){assert(fieldSheet.includes(other),other+' is the field\'s');assert.equal(isLeather(hex(other)),false,other)}
  for(const other of ['#fff6e2','#E8E2D4','#ffffff','#000000'])assert.equal(isLeather(hex(other)),false,other)
  // A picture of our own making: `paint` says each pixel's colour; every row is written with the filter of its number.
  const png=(wide,tall,paint,alpha)=>{
    const n=alpha?4:3,rows=[],chunk=(type,body)=>{const head=Buffer.alloc(8);head.writeUInt32BE(body.length);head.write(type,4,'latin1');return Buffer.concat([head,body,Buffer.alloc(4)])}
    const at=(x,y,c)=>x<0||y<0?0:c===3?255:paint(x,y)[c]
    for(let y=0;y<tall;y++){const filter=y%5,row=[filter];for(let x=0;x<wide;x++)for(let c=0;c<n;c++){
      const v=at(x,y,c),a=at(x-1,y,c),b=at(x,y-1,c),d=at(x-1,y-1,c),p=a+b-d,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-d)
      row.push(v-[0,a,b,a+b>>1,pa<=pb&&pa<=pc?a:pb<=pc?b:d][filter]&255)}rows.push(Buffer.from(row))}
    const head=Buffer.alloc(13);head.writeUInt32BE(wide,0);head.writeUInt32BE(tall,4);head[8]=8;head[9]=alpha?6:2
    return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',deflateSync(Buffer.concat(rows))),chunk('IEND',Buffer.alloc(0))])
  }
  const speckled=(x,y)=>[(x*37+y*11)%256,(x*5+y*91)%256,(x*y)%256]
  for(const alpha of [false,true]){const read=pixels(png(23,17,speckled,alpha));assert.deepEqual([read.wide,read.tall],[23,17]);for(let y=0;y<17;y++)for(let x=0;x<23;x++)assert.deepEqual(read.at(x,y),speckled(x,y),`${x},${y}`)}
  const BROWN=hex('#8a4a22'),TURF=hex('#2D6A3D'),CREAM=hex('#fff6e2')
  assert.equal(leather(png(72,42,()=>BROWN,true)).share,1);assert.deepEqual([leather(png(72,42,()=>TURF,true)).share,leather(png(72,42,()=>TURF,true)).most],[0,'rgb(40,104,56)'])
  // A ball as it is drawn: leather with a name in cream across its middle, on turf. Its middle is mostly leather.
  const drawn=leather(png(72,42,(x,y)=>((x-36)/36)**2+((y-21)/21)**2>1?TURF:y>20&&y<30&&x>20&&x<52&&x%3?CREAM:BROWN,false));assert(drawn.share>.6&&drawn.share<1,String(drawn.share))
  assert.throws(()=>pixels(Buffer.from('not a picture at all, only words of some length')),/not a PNG/)
})

test('what is measured on every screen: a name that cannot be read on its leather is told, a pencil one on paper is not',()=>{
  const was=Object.fromEntries(['document','NodeFilter','getComputedStyle','innerWidth'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)])),put=(k,value)=>Object.defineProperty(globalThis,k,{configurable:true,writable:true,value})
  const wide=w=>({getBoundingClientRect:()=>({width:w,left:0,right:w,height:20})}),name=(text,cls,color)=>({textContent:text,color,checkVisibility:()=>true,parentElement:{...wide(80),classList:{contains:c=>cls.split(' ').includes(c)},parentElement:{id:'',localName:'li',className:'sc-four'}}})
  const of=names=>{put('document',{documentElement:{scrollWidth:412},body:{},createTreeWalker:()=>({nextNode:()=>null}),createRange:()=>({selectNodeContents(){},...wide(40)}),querySelector:()=>null,querySelectorAll:q=>q.startsWith('.fb>span')?names:[]});return measure().bad}
  put('NodeFilter',{SHOW_TEXT:4});put('innerWidth',412);put('getComputedStyle',n=>({fontFamily:'League Gothic',fontSize:'14px',color:n.color}))
  try{
    assert.deepEqual(of([name('D.C.','fb is-gold','rgb(255, 246, 226)'),name('JC','fb','rgb(255, 246, 226)'),name('DJS','fb is-gold','rgb(255, 211, 113)'),name('Thaddeus','fb is-out','rgb(74, 67, 57)')]),[])
    assert.deepEqual(of([name('D.C.','fb is-gold','rgb(119, 80, 0)')]),['D.C. on li.sc-four is rgb(119, 80, 0) on leather, 1.1 to 1'])
  }finally{for(const [k,d] of Object.entries(was))if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k]}
})
test('the watch of the tour tells what a person would: a cut ball, a card over a word, a card while the camera moves, words about another ball, a window that is not the screen; and a tour that is right is quiet',()=>{
  const was=Object.fromEntries(['document','window','getComputedStyle','requestAnimationFrame','innerHeight','scrollY'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)])),put=(k,value)=>Object.defineProperty(globalThis,k,{configurable:true,writable:true,value})
  const box=(left,top,wide,tall)=>({left,top,width:wide,height:tall,right:left+wide,bottom:top+tall})
  // A stage of plain things: the window, the picture, a card and the parts, each with its words, its box and how much of it is seen.
  function stage(){
    const node=(cls,words,rect,seen=1,part='')=>({classList:{contains:c=>cls.split(' ').includes(c)},textContent:words,rect,seen,hidden:false,style:{},dataset:{},parentElement:null,children:[],getBoundingClientRect(){return this.rect},getAttribute:()=>part})
    const win=node('fbf-win','',box(0,100,412,350)),pic=node('fbf-pic','',box(0,100,412,350)),card=node('fbf-card','DJS tied 5th',box(0,350,412,100),0),who=node('fbf-who','DJS',box(16,360,30,13)),f=node('fbf','',box(0,0,412,500))
    win.clientWidth=412;pic.style.width='412px';pic.move='none';f.dataset={tour:'rest',step:''};card.children=[who,node('fbf-fact','tied 5th',box(16,375,80,40))]
    const djs=node('fbf-ball is-turf','DJS',box(120,250,83,48),1,'ball:djs'),dc=node('fbf-ball is-turf','D.C.',box(210,250,83,48),1,'ball:dc'),need=node('fbf-chalk','NEED IND',box(150,215,110,22),1,'chalk:djs'),stands=node('fbf-stands','AS IT STANDS NOW',box(6,365,70,12),1,'stands'),parts=[djs,dc,need,stands]
    const first=node('fbf-word','FIELD-0147',box(130,110,120,29),1,'zone:words'),bench=node('fbf-bench','',box(0,350,412,640),0),band=node('fbf-band','',box(0,150,412,300)),strip=node('fbf-strip','HOU 14 IND 10',box(0,450,412,44)),nav=node('bottom-nav','',box(0,500,412,58)),jc=node('fbf-ball is-bench','JC',box(320,380,83,48),0,'ball:jc');parts.push(first,jc)
    const teams=node('fbf-teams','BUF SEA SF',box(100,160,200,24),1,'all:teams');parts.push(teams)
    for(const n of [card,bench,band,...parts])n.parentElement=n===card?win:pic;pic.parentElement=win
    card.querySelector=()=>who;f.querySelector=q=>({'.fbf-win':win,'.fbf-pic':pic,'.fbf-card':card,'.fbf-strip':strip})[q];pic.querySelectorAll=q=>q==='[data-part]'?parts:q==='.fbf-ball'?[djs,dc]:q==='.fbf-small,.fbf-word'?[first]:q==='.fbf-need,.fbf-teams'?[teams]:q==='.fbf-chalk'?[need]:q==='.fbf-ball.is-turf'?[djs,dc]:q==='.fbf-ball.is-ez'?zone:q==='.fbf-out,.fbf-ball.is-bench'?sits?[jc]:[]:q==='.fbf-band'?[band]:[]
    let sits=true,zone=[];pic.querySelector=q=>q==='.fbf-bench'?bench:q==='.fbf-ball.is-bench'&&sits?jc:null;put('innerHeight',558);put('scrollY',0)
    let next=null
    put('document',{querySelector:q=>q==='.bottom-nav'?nav:f,createRange:()=>({selectNodeContents(n){this.n=n},getBoundingClientRect(){return this.n.rect}}),body:{dataset:{view:'home'}},documentElement:{clientWidth:412}});put('window',globalThis);put('getComputedStyle',n=>({opacity:String(n.seen),transform:n.move??'none'}));put('requestAnimationFrame',run=>{next=run})
    tourWatch();const frame=()=>{const run=next;next=null;run()}
    return{teams,first,bench,band,strip,stand(){sits=false;bench.seen=0},lead(ball){zone=[ball]},f,win,pic,card,who,djs,dc,need,stands,frame,faults:()=>globalThis.fieldTour.faults,stops:()=>globalThis.fieldTour.stops,stop(){globalThis.fieldTour.stop=true}}
  }
  // One whole stop as it should be: light on DJS, what the card would cover goes, the camera moves, and then the card is up.
  const good=s=>{s.frame();s.f.dataset.tour='pick';s.dc.seen=.34;s.frame();s.stands.seen=0;s.frame();s.f.dataset.tour='go';for(const m of ['a','b','c']){s.pic.move=m;s.frame()}s.f.dataset.tour='hold';s.frame();s.card.seen=1;s.frame();s.frame()}
  try{
    let s=stage();good(s);assert.deepEqual(s.faults(),[]);assert.deepEqual(s.stops().map(x=>x.who),['DJS']);assert.deepEqual(globalThis.fieldTour.widths,['412px']);s.stop()
    const one=(change,pattern,before=()=>{})=>{const s=stage();before(s);good(s);change(s);s.frame();s.frame();assert(s.faults().length>0,String(pattern));assert.match(s.faults().join(' | '),pattern);s.stop()}
    one(s=>{s.djs.rect=box(340,250,83,48)},/"DJS" \(ball:djs\) is cut by the window: it stands 340 to 423 across/)
    one(s=>{s.stands.seen=1},/the card \("DJS tied 5th"\) lies over "AS IT STANDS NOW" \(stands\)/)
    one(s=>{s.pic.move='d'},/the card is seen \(1\) while the camera moves/)
    one(s=>{s.dc.seen=1},/the card names DJS, and what is bright is DJS and D\.C\./)
    one(s=>{s.djs.seen=.34;s.dc.seen=1},/the card names DJS, and what is bright is D\.C\./)
    // What the first run in real browsers saw and this watch did not tell: each of these is a picture somebody had to find.
    one(s=>{Object.assign(s.f.dataset,{step:'game',cam:'home'});s.first.seen=0},/"FIELD-0147" in the end zone is gone while the card says/)
    one(s=>{Object.assign(s.f.dataset,{mark:'off',cam:'home'});s.teams.seen=0},/"BUF SEA SF" is gone while the card says/)
    one(s=>{Object.assign(s.f.dataset,{step:'game',cam:'home'});s.teams.seen=0},/"BUF SEA SF" is gone while the card says/)
    one(s=>{Object.assign(s.f.dataset,{mark:'off',cam:'home'});s.need.seen=0},/"NEED IND" is gone while the card says/)
    one(s=>{Object.assign(s.f.dataset,{step:'game',cam:'home'});s.djs.seen=s.dc.seen=0},/none of the footballs that can still win is seen while the card says/)
    s=stage();good(s);Object.assign(s.f.dataset,{step:'game',cam:'home'});s.djs.seen=s.dc.seen=0;s.lead({seen:1,hidden:false,parentElement:s.pic});s.frame();s.frame();assert.deepEqual(s.faults(),[],'a football in the end zone is one that is seen');s.stop()
    // The patch the owner's second look would have found: everybody on the bench has faded, and its paper is still there.
    one(s=>{s.bench.seen=1},/an empty bench lies 100px high under the turf/)
    one(s=>{s.stand();s.bench.seen=1;s.bench.rect=box(0,364,412,640)},/an empty bench lies 86px high under the turf/)
    one(s=>{s.stand();s.band.rect=box(0,150,412,250)},/the ground ends 50px over the foot of the window/)
    one(s=>{s.strip.rect=box(0,486,412,44)},/the games strip is 30px under the tabs/)
    one(s=>{s.win.rect=box(0,100,412,440);s.card.rect=box(0,440,412,100)},/the card \("DJS tied 5th"\) is 40px under the tabs/)
    s=stage();good(s);s.stand();s.frame();globalThis.scrollY=200;s.strip.rect=box(0,486,412,44);s.frame();assert.deepEqual(s.faults(),[],'an empty bench nobody sees, and a page that was scrolled, are no faults');s.stop()
    s=stage();good(s);s.f.dataset.step='game';s.frame();s.card.seen=0;s.frame();assert.equal(globalThis.fieldTour.news.length,0,'a stop\'s card that goes down as a score arrives is not the score\'s');s.card.classList={contains:c=>c==='is-news'};s.card.seen=1;s.frame();s.frame();s.card.seen=0;s.frame();assert.equal(globalThis.fieldTour.news.length,1,'how long a score stood is kept');s.stop()
    one(()=>{},/the window of the field stands 47 to 365 on a screen of 412px/,s=>{s.win.rect=box(47,100,318,350)})
    one(()=>{},/the picture is laid out for 557px in a window of 412px/,s=>{s.pic.style.width='557px'})
    one(()=>{},/"DJS" \(ball:djs\) is cut by the window/,s=>{s.win.rect=box(47,100,150,350)})
  }finally{for(const [k,d] of Object.entries(was))if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];delete globalThis.fieldTour}
})
