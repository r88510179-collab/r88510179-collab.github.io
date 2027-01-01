// The answer over the field, who needs which team, and what the last games decide: against every ending worked out by hand,
// and against the made-up season of the test page.
import test from 'node:test'
import assert from 'node:assert/strict'
import {sceneOf,week,GAMES,FOUR,NOW} from './test-support/scene-fixture.mjs'
import {whatIfRace} from './scene.js'
import {answerOf,needsOf,lastGames,stillIn,footOf,fieldView,standsOf,needText,ifText,newsOf} from './answer.js'
const sc=(o={})=>sceneOf(week(o),{now:NOW})

// ---- Any week with one to three games open: what the page says an entry needs is held against each of the endings.
const CODES=['DET','CHI','DAL','NYG','HOU','IND','JAX','TEN','SEA','SF','BUF','MIA']
const rng=seed=>()=>(seed=Math.imul(seed^seed>>>15,1|seed)+0x6D2B79F5|0,((seed^seed>>>14)>>>0)/4294967296)
function randomWeek(seed){
  const r=rng(seed),n=4+Math.floor(r()*3),open=1+Math.floor(r()*3),tb=r()<.8?n-1:0
  const games=Array.from({length:n},(_,i)=>{const live=i>=n-open,a=Math.floor(r()*35),h=Math.floor(r()*35);return{away:CODES[2*i],home:CODES[2*i+1],state:live?(r()<.7?'live':'soon'):'final',as:a,hs:h===a?h+3:h,clock:'9:12 - 3rd',kickoff:'2026-12-07T01:20:00Z',tiebreak:i===tb}}).map(g=>g.state==='soon'?{...g,as:undefined,hs:undefined}:g)
  const four=Object.fromEntries(Object.keys(FOUR).map(name=>[name,[...games.map(g=>r()<.04?null:r()<.5?g.away:g.home),30+Math.floor(r()*30)]]))
  return{games,four,field:3+Math.floor(r()*30)}
}
test('what an entry needs is true of every ending, in 1,500 made-up weeks',()=>{
  let said=0,shapes=new Set()
  for(let seed=1;seed<=1500;seed++){
    const s=sc(randomWeek(seed)),groups=lastGames(s);if(!groups)continue
    const open=s.open,out=new Set(s.model.rows.filter(r=>r.outlook==='Out of first').map(r=>r.id))
    for(const g of groups)for(const id of g.ids){
      said++;shapes.add(g.text.replace(/[A-Z]{2,3}/g,'x'))
      const row=s.model.rows.find(r=>r.id===id)
      assert(!out.has(id),`${seed}: an entry that is out needs nothing`)
      for(let mask=0;mask<1<<open.length;mask++){
        const chosen=Object.fromEntries(open.map((i,k)=>[i,mask>>k&1?'home':'away'])),after=whatIfRace(s.race,chosen)
        const won=new Set(open.filter(i=>row.picks[i]===chosen[i]).map(i=>s.race.games[i].teams[chosen[i]==='home'?1:0]))
        const met=g.sets.some(set=>set.every(t=>won.has(t))),top=after.leaders.filter(r=>!out.has(r.id)),first=top.some(r=>r.id===id)
        assert.equal(first,met,`${seed}: ${row.name} needs ${g.text||'nothing'}, ending ${JSON.stringify(chosen)}`)
        if(met&&g.finish==='first')assert.equal(top.length,1,`${seed}: alone in first`)
        if(met&&g.finish==='level')assert(top.length>1,`${seed}: level with somebody`)
      }
    }
    // Whoever is still in it and named in no group is first in no ending at all, or in endings that no set of its own teams describes.
    assert(footOf(s).every(x=>/^[A-Z].*\.$/.test(x)))
  }
  assert(said>800,'enough to mean something: '+said);assert(shapes.size>=5,[...shapes].join(' | '))
})
test('the few ways to say it',()=>{
  const say=sets=>[needText(sets),ifText(sets)]
  assert.deepEqual(say([[]]),['','Whatever happens'])
  assert.deepEqual(say([['IND']]),['IND','If IND wins'])
  assert.deepEqual(say([['IND'],['JAX']]),['IND or JAX','If IND or JAX wins'])
  assert.deepEqual(say([['IND'],['JAX'],['SEA']]),['IND, JAX or SEA','If IND, JAX or SEA wins'])
  assert.deepEqual(say([['IND','JAX']]),['IND and JAX','If IND and JAX both win'])
  assert.deepEqual(say([['IND','JAX','SEA']]),['IND, JAX and SEA','If IND, JAX and SEA all win'])
  assert.deepEqual(say([['IND'],['JAX','SEA']]),['IND, or JAX and SEA','If IND wins, or JAX and SEA both do'])
  assert.deepEqual(say([['IND','JAX'],['IND','SEA']]),['IND and JAX or SEA','If IND wins and so does JAX or SEA'])
  assert.deepEqual(say([['IND','JAX'],['IND','SEA'],['JAX','SEA']]),['two of IND, JAX and SEA','If two of IND, JAX and SEA win'])
})

// ---- The answer in every state the week can be in.
const all=(state,more={})=>GAMES.map(g=>({...g,state,...(state==='soon'?{as:undefined,hs:undefined,clock:undefined}:{}),...more}))
// Everybody else wrong, so that the four decide it among themselves.
const alone=(four,games=GAMES)=>({games,four,field:0,others:[{name:'field-0001',picks:['CHI','DAL','IND','JAX'],guess:44}]})
test('the answer is one short line, and never more than the page knows',()=>{
  assert.equal(answerOf(null),'');assert.equal(fieldView(null),null)
  assert.equal(answerOf(sc({published:false})),'','without the pool’s picks there is no field and no answer')
  assert.equal(answerOf(sc({games:all('soon')})),'Everyone starts level.')
  const unchecked=week({settled:false});unchecked.model.unchecked=true // as weekly-field.js marks it
  assert.equal(answerOf(sc({fed:false})),'Scores are delayed.');assert.equal(answerOf(sceneOf(unchecked,{now:NOW})),'This sheet is being checked.')
  assert.equal(answerOf(sc({hold:'ruling under review'})),'On hold for now.')
  const none=Object.fromEntries(Object.keys(FOUR).map(n=>[n,[null,null,null,null,null]]))
  assert.equal(answerOf(sc({four:none})),'No picks this week.')
  const lead=sc(alone(FOUR));assert.equal(lead.four[0].first,true);assert.match(answerOf(lead),/ (is in|is tied for|are tied for) first for now\.$/)
  const done=sc(alone(FOUR,all('final')));assert.match(answerOf(done),/ (won it|tied for first)!$/)
  for(const state of ['live','soon','final'])for(const w of [week({games:all(state)}),week(alone(FOUR,all(state)))]){
    const s=sceneOf(w,{now:NOW}),said=[answerOf(s),...footOf(s)].join(' ');assert.doesNotMatch(said,/%|chance|odds|likely|undefined|null|NaN/)
    if(state!=='final')assert.doesNotMatch(said,/won|finished/)
  }
})
test('while scores are old, on hold or not checked nobody is said to need anything, and why is said',()=>{
  for(const [o,why] of [[{fed:false},/while scores are old/],[{settled:false},/sheet and rulings can be checked/],[{hold:'rulings unavailable'},/rulings can’t be read/]]){
    const s=sc(o),n=needsOf(s);assert.equal(n.kind,'none');assert.deepEqual(n.all,[]);assert.deepEqual(n.by,[]);assert.equal(lastGames(s),null);assert.match(footOf(s).join(' '),why)
    assert(fieldView(s).balls.every(b=>!b.out),'nobody is put aside on what is not known')
  }
  assert.equal(lastGames(sc({games:GAMES.map((g,i)=>i===2?{...g,state:'halted'}:g)})),null,'nor with a game this page cannot follow')
})

// ---- The made-up season of the test page.
const {open}=await import('./test-support/whole-page.mjs')
const sceneAt=async moment=>{const p=await open({moment}),d={scene:null};document.dispatchEvent(new CustomEvent('poolcenter:scene-ask',{detail:d}));return{p,scene:d.scene}}
test('two games left: who can still win it, and what it takes',async()=>{
  const {p,scene}=await sceneAt('live')
  try{
    const v=fieldView(scene)
    assert.equal(v.answer,'D.C. and DJS can still win it.');assert.equal(v.stands,'As it stands now')
    assert.deepEqual(v.needs.by.map(b=>[b.names,b.teams]),[[['D.C.','DJS'],['IND or JAX']]])
    assert.deepEqual(v.foot,['If IND or JAX wins, they finish level for first.','The closest guess at the JAX–TEN total then decides.'])
    assert.deepEqual(v.balls.map(b=>[b.name,b.back,b.out]),[['DJS',2,false],['D.C.',2,false],['JC',3,true],['Thaddeus',4,true]])
    assert.deepEqual(v.strip.map(g=>[g.away,g.as,g.home,g.hs,g.bright.away,g.bright.home]),[['HOU',14,'IND',10,false,true],['JAX',20,'TEN',24,true,false]])
    assert.deepEqual(v.stops.map(s=>[s.name,s.fact]),[['field-0147','1st · 13–1'],['DJS','tied 5th'],['D.C.','15th'],['JC','tied 34th'],['Thaddeus','tied 58th']])
    assert.equal(v.stops[0].line,'Alone in first place. 7 of 264 can still finish first.')
  }finally{p.close()}
})
test('a Sunday with seven games on: what all four need, and where they part',async()=>{
  const {p,scene}=await sceneAt('sunday')
  try{
    const v=fieldView(scene);assert.equal(v.answer,'All four can still win it.');assert.equal(stillIn(scene).length,4);assert.deepEqual(v.foot,[])
    assert.equal(v.needs.label,'All four need');assert.deepEqual(v.needs.all,['BUF','SEA','LAR','PHI','MIN'])
    assert.deepEqual(v.needs.by.map(b=>[b.names,b.teams]),[[['D.C.','JC'],['CHI','ATL']],[['DJS'],['CHI','NO']],[['Thaddeus'],['GB','NO']]])
    assert.equal(v.first.name,'5 tied');assert.equal(v.first.record,'7–0')
  }finally{p.close()}
})
test('before kickoff and after the last final',async()=>{
  let at=await sceneAt('pre')
  try{const v=fieldView(at.scene);assert.equal(v.answer,'Everyone starts level.');assert.equal(v.stripLabel,'Next');assert.equal(v.needs.when,'Thu 8:15 PM');assert.deepEqual(v.needs.by.map(b=>[b.names,b.teams]),[[['D.C.','DJS'],['DEN']],[['JC','Thaddeus'],['KC']]]);assert.equal(standsOf(at.scene),'');assert.deepEqual(v.stops.map(s=>[s.name,s.fact,s.line]).slice(0,2),[['DEN at KC','Thu 8:15 PM','First kickoff. All 264 entries stand level.'],['D.C.','Needs DEN','Kickoff Thu 8:15 PM. Tiebreak guess 66.']])}finally{at.p.close()}
  at=await sceneAt('final')
  try{const v=fieldView(at.scene);assert.equal(v.over,true);assert.equal(v.answer,'Not this week.');assert.equal(v.first.small,'Won week 13');assert.deepEqual(v.strip,[]);assert.deepEqual(v.foot,[]);assert(v.balls.every(b=>!b.out),'the week is over: nobody is put aside');assert.equal(v.stops.length,5);assert(v.stops.every(s=>!/Official/.test(s.line)))}finally{at.p.close()}
})
test('what happened between two checks is told as it was, and a correction is not a play',()=>{
  const at=(edit={})=>fieldView(sc({games:GAMES.map((g,i)=>({...g,...edit[i]}))})),was=at()
  assert.equal(newsOf(null,was),null);assert.equal(newsOf(was,at()),null)
  let n=newsOf(was,at({2:{hs:17,clock:'6:48 - 3rd'}}));assert.deepEqual([n.name,n.fact,n.line,n.games],['3rd 6:48','IND scores','HOU 14, IND 17',[{index:2,team:'IND'}]])
  assert.equal(newsOf(was,at({2:{hs:3}})),null,'a score taken back')
  n=newsOf(was,at({2:{hs:17,state:'final'}}));assert.deepEqual([n.name,n.fact],['Final','IND wins']);assert.equal(newsOf(was,at({2:{hs:14,state:'final'}})).fact,'No winner')
  n=newsOf(was,at({2:{hs:17},3:{as:27}}));assert.deepEqual([n.name,n.fact,n.line],['Two games','IND scores, JAX scores','HOU 14, IND 17 · JAX 27, TEN 24'])
  assert.equal(newsOf(was,{...at({2:{hs:17}}),key:'another week'}),null)
})
