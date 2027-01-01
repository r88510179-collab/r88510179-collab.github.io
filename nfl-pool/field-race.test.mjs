import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fieldRace} from './field-race.js'
import {fieldBoard} from './field-board.js'
import {CHECK,NEAR,STEPS,TOUR,raceGames,racePrint,raceMotion,leadLine,stateWords,entrySentence,raceSentence,outlookShort,tiesOf,tourStops,unbroken} from './field-track.js'
const entries=[41,47,50,0,null].map((guess,id)=>({id,guess,picks:['home']}))
const race=(home=24,game={live:true})=>fieldRace({entries,games:[{home,away:20,...game}],designated:0})
test('44 to 47, exact ties, zero and blank',()=>{
 const a=race(), b=race(27)
 assert.deepEqual(a.rows.map(r=>r.rank),[1,1,3,4,5])
 assert.deepEqual(a.rows.map(r=>r.gap),[0,0,3,41,null])
 assert.equal(b.leaders[0].guess,47)
 assert.equal(b.rows.find(r=>r.guess===41).outlook,'Out of first')
 assert.equal(b.rows.find(r=>r.guess===50).outlook,'Can finish first')
 assert.equal(race(27,{final:true}).leaders[0].outlook,'Projected first')
})
test('no leader before a decision, tied final loses for both, void never substituted',()=>{
 assert.equal(race(20).leaders.length,0)
 assert.equal(race(20,{final:true}).rows.every(r=>r.l===1),true)
 assert.equal(race(27,{void:true}).total,null)
 assert.equal(race(27,{void:true}).leaders.length,0)
 assert.equal(race(null),null)
})
test('all eligible entries, with no submissions unranked and delayed eligibility withheld',()=>{
 for(const n of [264,512,513]){
   const field=Array.from({length:n},(_,id)=>({id,picks:['home']}))
   const r=fieldRace({entries:[...field,{id:n}],games:[{home:2,away:0,live:true}],delayed:true})
   assert.equal(r.leaders.length,n)
   assert.equal(r.rows.at(-1).rank,null)
   assert.equal(r.leaders[0].outlook,'First undecided')
 }
})
test('compare shared-pick elimination against every result on small slates',()=>{
 const slate=Array.from({length:8},(_,n)=>Array.from({length:3},(_,i)=>n&(1<<i)?'away':'home'))
 for(let i=0;i<8;i++)for(let j=0;j<8;j++)for(let k=0;k<8;k++){
   const field=[i,j,k].map((n,id)=>({id,picks:slate[n]}))
   const r=fieldRace({entries:field,games:[{final:true,home:3,away:0},{},{}]})
   const can=new Set()
   for(const result of slate.filter(a=>a[0]==='home')){
     const wins=field.map(e=>e.picks.filter((p,i)=>p===result[i]).length)
     wins.forEach((w,i)=>{if(w===Math.max(...wins))can.add(i)})
   }
   for(const row of r.rows)assert.equal(row.outlook==='Can finish first',can.has(row.id))
 }
})
test('the line says what is known: nothing yet, old scores, or current scores with a game on hold',()=>{
 const field=[{id:'a',picks:['home','home']},{id:'b',picks:['home','away']}]
 const show=(games,rest)=>{const r=fieldRace({entries:field,games,...rest});return [r.mode,r.leaders.length,r.leaders[0]?.outlook]}
 const on={home:7,away:3,live:true}
 assert.deepEqual(show([{},{}],{delayed:true}),['Awaiting scores',0,undefined])
 assert.deepEqual(show([on,{}],{}),['Live projection',2,'Can finish first'])
 assert.deepEqual(show([on,{}],{delayed:true}),['Delayed · last known',2,'First undecided'])
 assert.deepEqual(show([on,{}],{hold:'game on hold'}),['Live projection · game on hold',2,'First undecided'])
 assert.deepEqual(show([on,{}],{hold:'game on hold',delayed:true})[0],'Delayed · last known · game on hold')
 const over=[{...on,final:true},{...on,final:true}]
 assert.deepEqual(show(over,{settled:true}),['Final results',1,'First on results'])
 assert.deepEqual(show([over[0],{void:true}],{settled:true,hold:'ruling under review'}),
   ['Provisional · ruling under review',2,'First undecided'])
 assert.deepEqual(show(over,{recorded:true}),['Recorded results',1,'First on results'])
 assert.deepEqual([show(over,{})[0],show(over,{settled:true})[0]],['Live projection','Final results'],'finals nobody recorded are the result only where nothing else is needed')
 assert.deepEqual([show([on,over[1]],{settled:true})[0],show(over,{settled:true,delayed:true})[0]],['Live projection','Delayed · last known'])
 // The same decision as a fact a drawing can read, with the reason for a hold apart from it: the words above are made from these.
 const fact=(games,rest)=>{const r=fieldRace({entries:field,games,...rest});return [r.state,r.hold,r.started]}
 assert.deepEqual([fact([{},{}],{delayed:true}),fact([on,{}],{}),fact([on,{}],{delayed:true}),fact([on,{}],{hold:'game on hold'})],
   [['pre','',false],['live','',true],['delayed','',true],['live','game on hold',true]])
 assert.deepEqual([fact(over,{settled:true}),fact(over,{recorded:true}),fact([over[0],{void:true}],{settled:true,hold:'ruling under review'}),fact([{home:7,away:7,live:true},{}],{})],
   [['final','',true],['recorded','',true],['provisional','ruling under review',true],['live','',false]],'level and under way is live with nobody started')
 // "No game has started" is said only when that is known: not of a game the NFL has begun and the pool cannot count (its rulings
 // cannot be read, or it is on hold), and not when the scores cannot be read. Then nothing is counted yet, which is all that is said.
 const off={begun:true,hold:true}
 assert.deepEqual([fact([off,{}],{delayed:true,hold:'rulings unavailable'}),fact([off,{}],{hold:'game on hold'}),fact([{},{}],{delayed:true,known:false}),fact([{hold:true},{}],{delayed:true,hold:'rulings unavailable'}),fact([{begun:true,void:true},{}],{})],
   [['waiting','rulings unavailable',false],['waiting','game on hold',false],['waiting','',false],['pre','rulings unavailable',false],['waiting','',false]])
 assert.deepEqual([fact([on,off],{hold:'game on hold'}),fact([on,{}],{delayed:true,known:false}),fact([{home:7,away:7,live:true,begun:true},{}],{})],[['live','game on hold',true],['delayed','',true],['live','',false]],'once one game counts the week is what it was')
 assert.equal(fieldRace({entries:field,games:[off,{}],hold:'rulings unavailable',delayed:true}).mode,'Awaiting scores · rulings unavailable')
 for(const [games,rest] of [[[{},{}],{delayed:true}],[[on,{}],{hold:'game on hold',delayed:true}],[over,{settled:true}],[over,{recorded:true}],[[over[0],{void:true}],{settled:true,hold:'x'}]]){
   const r=fieldRace({entries:field,games,...rest});assert.equal(r.mode,{pre:'Awaiting scores',delayed:'Delayed · last known',provisional:'Provisional',recorded:'Recorded results',final:'Final results',live:'Live projection'}[r.state]+(r.hold?' · '+r.hold:''))
 }
})
test('asked without paths, the places and records are the same and no outlook is worked out',()=>{
 const field=[41,47,50,0,null].map((guess,id)=>({id,guess,picks:['home','away']}));field[1].picks[1]='home'
 const games=[{home:27,away:20,live:true},{home:3,away:0,final:true}],full=fieldRace({entries:field,games,designated:0}),bare=fieldRace({entries:field,games,designated:0,paths:false})
 const seen=r=>[r.id,r.rank,r.w,r.l,r.back,r.gap,r.lead]
 assert.deepEqual(bare.rows.map(seen),full.rows.map(seen));assert.deepEqual([bare.state,bare.total,bare.size],[full.state,full.total,full.size])
 assert(full.rows.every(r=>typeof r.outlook==='string'));assert(bare.rows.every(r=>r.outlook===undefined))
})
test('a suspended designated game gives up its total, a void one is never replaced, and both keep the wins',()=>{
 const field=[41,47].map((guess,id)=>({id,guess,picks:['home','home']}))
 const other={home:10,away:3,final:true}
 const total=game=>fieldRace({entries:field,games:[other,game],designated:1,hold:game.void?'':'game on hold'})
 assert.equal(fieldRace({entries:field,games:[other,{home:27,away:20,live:true}],designated:1}).leaders[0].guess,47)
 for(const game of [{home:null,away:null},{home:27,away:20,void:true}]){
   const r=total(game)
   assert.deepEqual([r.total,r.leaders.length,r.rows[0].w,r.rows[0].l],[null,2,1,0])
   assert.equal(r.rows.every(x=>x.diff===null&&x.gap===null),true)
 }
})
test('where recorded results share a place, losing on closest score leaves a share of first',()=>{
 const field=[['a',47,'home'],['b',41,'home'],['c',47,'away']].map(([id,guess,last])=>({id,guess,picks:['home',last]}))
 const said=(shares,done)=>Object.fromEntries(fieldRace({entries:field,designated:0,shares,games:[{home:27,away:20,live:!done,final:done},{home:3,away:0,final:true}]}).rows.map(r=>[r.id,r.outlook]))
 assert.deepEqual(said(false,false),{a:'Can finish first',b:'Out of first',c:'Out of first'})
 assert.deepEqual(said(true,false),{a:'Can finish first',b:'Can still be level for first',c:'Out of first'})
 assert.deepEqual(said(true,true),{a:'Projected first',b:'Level on wins',c:'Outside projected first'})
})
// Random fields, ranked afresh from the rules after every result the open games could still have.
test('ranks and paths to first agree with playing out every result, the designated game by its exact score',()=>{
 let seed=20261222
 const rnd=n=>{seed=(seed*1103515245+12345)&0x7fffffff;return Math.floor(seed/65536)%n}
 const winner=([h,a])=>h===a?null:h>a?'home':'away'
 // sides: the winner of each decided game (null: tied). total: of the designated game, or null.
 const ranks=(entries,sides,total)=>{
   const rows=entries.map(e=>({w:sides.filter((s,i)=>s&&s===e.picks[i]).length,d:total===null||e.guess===null?Infinity:Math.abs(total-e.guess)}))
   return rows.map(r=>({rank:1+rows.filter(o=>o.w>r.w||o.w===r.w&&o.d<r.d).length,level:rows.every(o=>o.w<=r.w)}))
 }
 for(let n=0;n<400;n++){
   const live=[rnd(28),rnd(28)], done=[3,rnd(4)*2+1]
   const entries=Array.from({length:2+rnd(3)},(_,id)=>({id,guess:rnd(8)?Math.max(0,live[0]+live[1]+rnd(24)-3):null,
     picks:Array.from({length:3},()=>['home','away','home','away',undefined][rnd(5)])}))
   const shares=n%4===1,r=fieldRace({entries,designated:0,losses:n%2===0,shares,games:[{home:live[0],away:live[1],live:true},{home:done[0],away:done[1],final:true},{}]})
   const now=ranks(entries,[winner(live),winner(done)],live[0]+live[1])
   for(const row of r.rows)assert.equal(row.rank,now[row.id].rank,JSON.stringify({entries,live,done}))
   // sure: reached without a one-point step, which only a try after a touchdown can make. maybe: reached with one.
   const sure=new Set(),maybe=new Set(),level=new Set()
   for(let x=0;x<34;x++)for(let y=0;y<34;y++)for(const last of [null,'home','away']){
     const end=[live[0]+x,live[1]+y]
     ranks(entries,[winner(end),winner(done),last],end[0]+end[1]).forEach((end,id)=>{if(end.rank===1)(x===1||y===1?maybe:sure).add(id);if(end.level)level.add(id)})
   }
   for(const row of r.rows)assert.equal(row.outlook,sure.has(row.id)?'Can finish first':maybe.has(row.id)?'First undecided':shares&&level.has(row.id)?'Can still be level for first':'Out of first',
     JSON.stringify({entries,live,done,id:row.id}))
 }
})
test('a void and a level game count for nobody, the size is who has picks, and sixteen games is the most',()=>{
 const field=[{id:'a',guess:40,picks:['home','home','home']},{id:'b',guess:41,picks:['away','away','away']},{id:'c'}]
 const at=(...games)=>fieldRace({entries:field,designated:2,losses:true,games})
 const on={home:7,away:3,final:true}, r=at(on,{home:20,away:3,void:true,final:true},{home:10,away:10,live:true})
 assert.deepEqual(r.rows.map(x=>[x.id,x.w,x.l,x.fixed,x.lost,x.rank]),[['a',1,0,1,0,1],['b',0,1,0,1,2],['c',0,0,0,0,null]],'neither the void nor the level game is a win or a loss')
 assert.equal(r.total,20);assert.equal(r.size,2,'an entry that is listed without picks is not one of the field')
 const slate=n=>fieldRace({entries:[{id:0,picks:Array(n).fill('home')}],games:Array(n).fill(on)})
 assert.equal(slate(16).rows[0].w,16);assert.equal(slate(17),null)
})
test('under way and level says so, with the total, and nobody leads yet',()=>{
 const r=race(20)
 assert.deepEqual([r.mode,r.total,r.leaders.length,r.rows.every(x=>x.rank===null)],['Live projection',40,0,true])
 assert.equal(race(27,{live:true,void:true}).total,null,'a void designated game has no total, whatever score it carries');assert.equal(race(20,{live:false}).mode,'Awaiting scores');assert.equal(race(20,{void:true}).mode,'Awaiting scores')
})
test('a final designated game is judged by its own total while others are open',()=>{
 const field=[['near',44],['far',30]].map(([id,guess])=>({id,guess,picks:['home','home']}))
 const said=games=>Object.fromEntries(fieldRace({entries:field,designated:0,games}).rows.map(r=>[r.id,r.outlook]))
 assert.deepEqual(said([{home:24,away:20,final:true},{home:3,away:0,live:true}]),{near:'Can finish first',far:'Out of first'},'the open game cannot change who is closest')
 assert.deepEqual(said([{home:17,away:13,final:true},{}]),{near:'Out of first',far:'Can finish first'})
})
test('an entry that sent nothing is ranked with the field and never leads it',()=>{
 const none={id:'none',guess:null,picks:[null,null]}, blank=id=>({...none,id})
 const wrong={id:'wrong',guess:null,picks:['away','away']}
 const over={home:3,away:0,final:true}
 let r=fieldRace({entries:[none,wrong],games:[over,{}]})
 assert.deepEqual(r.leaders.map(x=>x.id),['wrong'],'level on wins, only the one that played leads')
 assert.deepEqual(r.rows.map(x=>[x.id,x.rank,x.lead,x.outlook]).sort(),[['none',1,false,'No picks'],['wrong',1,true,'Can finish first']])
 r=fieldRace({entries:[blank('x'),blank('y')],games:[over,over],settled:true})
 assert.deepEqual([r.leaders.length,r.rows.map(x=>x.outlook)],[0,['No picks','No picks']],'and a field of them has no leader')
 assert.equal(fieldRace({entries:[none,wrong],games:[over,{}],delayed:true}).rows.find(x=>x.id==='none').outlook,'No picks')
 r=fieldRace({entries:[{id:'guess',guess:0,picks:[null,null]},wrong],games:[over,{}],designated:1})
 assert.equal(r.rows.find(x=>x.id==='guess').none,false,'a prediction alone, even of zero, is an entry')
})
// ---- The race: its words, its geometry and its games (field-track.js), each from the model above and nothing else.
// A small field: two tracked entries level with a field entry, one a game behind, a tracked entry that sent nothing, and one
// that is not in the pool's list of picks at all. The second game is being played and is the tiebreak game.
const small=[['One',41,true],['field-001',60,false],['field-002',50,false],['Two',47,true]].map(([name,guess,mine],id)=>({id,name,guess,mine,picks:['home','home']}))
small[2].picks[0]='away';small.push({id:4,name:'Three',mine:true,guess:null,picks:[null,null]},{id:5,name:'field-003',mine:false})
const week=(home,o={})=>({key:'k',entries:small,designated:1,losses:true,games:[{teams:['AAA','BBB'],home:3,away:0,final:true},{teams:['CCC','DDD'],home,away:20,live:true,clock:'3rd 9:12',tiebreak:true}],...o})
const model=(home,o)=>fieldRace(week(home,o))
// "And if this game ended that way?", as weekly-field.js asks it.
const ifOf=input=>(i,side)=>fieldRace({...input,paths:false,designated:i===input.designated?-1:input.designated,games:input.games.map((g,j)=>j===i?{...g,live:false,final:true,home:+(side==='home'),away:+(side==='away')}:g)})
test('one plain line says who is first, one word says what kind of picture it is, and a projection is never called a result',()=>{
 const said=m=>[leadLine(m),stateWords(m).mark]
 assert.deepEqual(said(model(24)),['2 tied for 1st at 2–0','Live']);assert.deepEqual(said(model(27)),['1st: Two, 2–0','Live'])
 assert.deepEqual(said(model(24,{delayed:true})),['2 tied for 1st at 2–0','Delayed']);assert.deepEqual(said(model(24,{hold:'game on hold'})),['2 tied for 1st at 2–0','On hold'])
 const over=o=>fieldRace({...week(27,o),games:week(27).games.map(g=>({...g,live:false,final:true}))})
 assert.deepEqual(said(over({settled:true})),['1st: Two, 2–0','Final']);assert.deepEqual(said(over({recorded:true})),['1st: Two, 2–0','Final'])
 assert.deepEqual(said(over({settled:true,hold:'ruling under review'})),['1st: Two, 2–0','Provisional'],'a result under review is not called final')
 assert.deepEqual(said(fieldRace({...week(24),games:[{},{}]})),['No scores yet','Not started'])
 assert.deepEqual(said(fieldRace({...week(24),games:[{},{home:20,away:20,live:true}]})),['Under way and level: nobody leads yet','Live'])
 // The sentence under the word: live says projection and not official; only a settled or recorded week says official.
 const says=m=>stateWords(m).says
 assert.match(says(model(24)),/^Live projection: .* Not official until every game is final\.$/);assert.doesNotMatch(says(model(24)),/Official/)
 assert.equal(says(over({settled:true})),'Official: every game is final.');assert.equal(says(over({recorded:true})),'Official: these are the recorded results.')
 assert.equal(says(model(24,{delayed:true})),'Scores are delayed. This is the last known picture, not the current one.')
 assert.match(says(model(24,{hold:'game on hold'})),/ A game is on hold and counts for nobody\.$/);assert.match(says(over({settled:true,hold:'ruling under review'})),/^Every game is over, but the result is not final yet\. A ruling is under review\.$/)
 for(const m of [model(24),model(24,{delayed:true}),model(24,{hold:'game on hold'}),over({settled:true,hold:'x'})])assert.doesNotMatch(stateWords(m).mark,/^Final/,'only a settled week is marked final')
})
test('an entry is said in full and in plain words: place, record, distance, tiebreak guess, final games only, and whether first is possible',()=>{
 const m=model(24),by=name=>m.rows.find(r=>r.name===name),full=name=>entrySentence(by(name),m)
 assert.equal(full('One'),'One is tied for 1st with 1 other at 2–0. Tiebreak guess 41, 3 points off. In final games only: 1–0. Can still finish first.')
 assert.equal(full('field-001'),'field-001 is 3rd of 5 at 2–0, level on wins with first. Tiebreak guess 60, 16 points off, 13 more than first place. In final games only: 1–0. Can still finish first.')
 assert.equal(full('field-002'),'field-002 is 4th of 5 at 1–1, 1 win behind first. Tiebreak guess 50, 6 points off. In final games only: 0–1. Cannot finish first this week.')
 assert.equal(full('Three'),'Three has no picks this week: 5th of 5 at 0–2, 2 wins behind first. In final games only: 0–1.');assert.equal(full('field-003'),'field-003 has no picks this week and is not ranked.')
 // Every fact the model holds for a row is in its sentence, so nothing the old shorthand showed is lost.
 for(const r of m.rows.filter(r=>r.picks&&!r.none))for(const fact of [r.w+'–'+r.l,'guess '+r.guess,r.diff+' point',r.fixed+'–'+r.lost])assert(entrySentence(r,m).includes(fact),`${r.name}: ${fact}`)
 assert.deepEqual(m.rows.map(outlookShort),['Can still finish first','Can still finish first','Can still finish first','Cannot finish first','No picks',''])
 // Withheld paths are said as withheld, with the reason, never as out or as possible.
 assert.match(entrySentence(model(24,{delayed:true}).rows[0],model(24,{delayed:true})),/ Whether first is still possible is not said while scores are delayed\.$/)
 assert.match(entrySentence(model(24,{hold:'game on hold'}).rows[0],model(24,{hold:'game on hold'})),/ Whether first is still possible is not said while this is on hold\.$/)
 // Before anything counts there is no place to give and none is given.
 const pre=fieldRace({...week(24),games:[{},{}]});assert.equal(entrySentence(pre.rows[0],pre),'One is level with everyone: no game has counted yet. Tiebreak guess 41.');assert.equal(outlookShort(pre.rows[0]),'Tiebreak guess 41')
 // The line under the picture: who is first, then the best tracked entry when none of them is.
 assert.equal(raceSentence(model(24)),'2 entries are tied for 1st at 2–0, One and Two among them.');assert.equal(raceSentence(model(27)),'Two is 1st at 2–0.')
 const chase=fieldRace({...week(27),entries:small.map(e=>e.id===3?{...e,picks:['away','home']}:e.id===0?{...e,picks:['away','away']}:e)})
 assert.equal(raceSentence(chase),'field-001 is 1st at 2–0. Your best: Two, 2nd and 1 win behind.');assert.equal(raceSentence(pre),'No game has started, so everyone is level.')
 assert.equal(raceSentence(pre,undefined,'Thu 8:15 PM'),'Everyone is level. First game: Thu 8:15 PM.');assert.equal(raceSentence(model(27),undefined,'Thu 8:15 PM'),'Two is 1st at 2–0.','a kickoff is only said before the first game')
 assert.equal(raceSentence(fieldRace({...week(24),games:[{},{home:20,away:20,live:true}]})),'Games are under way and level. Nobody leads yet.')
})
test('the games still open say who needs which team and what each result leaves them, from the same projection asked again',()=>{
 // Four tracked entries, three games: one final, one being played, one to come that is the tiebreak game.
 const four=[['D.C.',['home','home','away'],66],['JC',['home','away','away'],51],['DJS',['away','home','away'],45],['Thaddeus',['home','home','home'],41]].map(([name,picks,guess],id)=>({id,mine:true,name,guess,picks}))
 const rest=[['home','away','home'],['home','home','home'],['away','away','home'],['home','home','away'],[null,null,null]].map((picks,i)=>({id:4+i,mine:false,name:'field-00'+(i+1),guess:40+i*3,picks}))
 const games=[{teams:['AAA','BBB'],home:3,away:0,final:true,kickoff:'2026-12-04T01:15:00Z'},{teams:['HOU','IND'],home:10,away:14,live:true,clock:'3rd 9:12',kickoff:'2026-12-06T18:00:00Z'},{teams:['JAX','TEN'],home:null,away:null,tiebreak:true,kickoff:'2026-12-08T01:15:00Z'}]
 const input={key:'g',entries:[...four,...rest],games,designated:2,losses:true},m=fieldRace(input),whatIf=ifOf(input),TZ={timeZone:'America/New_York'}
 const said=raceGames(m,games,{whatIf,...TZ})
 assert.deepEqual([said.title,said.note,said.more,said.kick],['What can still change it','Each line takes one game going one way, with every other game as it stands now.',0,''])
 assert.deepEqual(said.cards.map(c=>[c.away,c.home,c.status,c.score,c.when,c.tiebreak]),[['HOU','IND','live',[14,10],'3rd 9:12',false],['JAX','TEN','soon',null,'Mon 8:15 PM',true]],'the game being played first; the final is not there')
 assert.deepEqual(said.cards.map(c=>c.sides),[{away:['JC'],home:['D.C.','DJS','Thaddeus']},{away:['D.C.','JC','DJS'],home:['Thaddeus']}])
 // Every line is what the projection itself answers for that entry, both ways, in the words of the lanes. Checked against the
 // answers themselves, entry by entry, so a line can never say more than the model holds.
 const words=(after,id)=>{const r=after.rows.find(x=>x.id===id);return r.rank===1?(after.leaders.length>1?'tied for 1st':'1st'):r.back?r.back+' behind':'level on wins'}
 let lines=0
 for(const card of said.cards){
   const A=whatIf(card.index,'away'),H=whatIf(card.index,'home')
   assert.equal(card.lines.reduce((n,l)=>n+l.who.replace(' and ',', ').split(', ').length,0),4,'each tracked entry is in exactly one line')
   assert.deepEqual(card.lines.map(l=>l.who),['D.C.','JC','DJS','Thaddeus'],'and has a line of its own, in the order of the lanes')
   for(const line of card.lines)for(const name of line.who.replace(' and ',', ').split(', ')){
     const e=four.find(x=>x.name===name);lines++
     assert.deepEqual([line.away,line.home,line.pick],[words(A,e.id),words(H,e.id),e.picks[card.index]],`${card.away}-${card.home}: ${name}`)
     assert.equal(line.text,line.away===line.home?`${line.who}: ${line.away} either way.`:line.pick==='home'?`${line.who}: ${line.home} if ${card.home} wins, ${line.away} if ${card.away} wins.`:`${line.who}: ${line.away} if ${card.away} wins, ${line.home} if ${card.home} wins.`)
   }
 }
 assert.equal(lines,8)
 // Worked by hand: with HOU ahead JC and one field entry are 2–0; an IND win makes D.C., Thaddeus and two field entries 2–0 instead.
 // D.C. and Thaddeus are treated alike by this game, and each still has its own line.
 assert.deepEqual(said.cards[0].lines.map(l=>l.text),['D.C.: tied for 1st if IND wins, 1 behind if HOU wins.','JC: tied for 1st if HOU wins, 1 behind if IND wins.','DJS: 1 behind if IND wins, 2 behind if HOU wins.','Thaddeus: tied for 1st if IND wins, 1 behind if HOU wins.'])
 // The tiebreak game's own result is asked without a total nobody knows, so no guess is weighed in it. By hand: a JAX win makes JC 3–0
 // alone; a TEN win makes one field entry 3–0 and leaves JC and Thaddeus 2–1.
 assert(whatIf(2,'away').rows.every(r=>r.diff===null));assert.deepEqual(said.cards[1].lines.map(l=>l.text),['D.C.: 1 behind if JAX wins, 2 behind if TEN wins.','JC: 1st if JAX wins, 1 behind if TEN wins.','DJS: 2 behind if JAX wins, 3 behind if TEN wins.','Thaddeus: 1 behind if TEN wins, 2 behind if JAX wins.'])
 // Withheld paths: the cards stay, the projections go, and the note says why. A game on hold is never called live.
 for(const [change,why] of [[{delayed:true},'What each result would do is not said while scores are delayed.'],[{hold:'game on hold'},'What each result would do is not said while this is on hold.']]){
   const held=raceGames(fieldRace({...input,...change}),games,{whatIf:null,...TZ});assert.deepEqual([held.note,held.cards.length,held.cards.flatMap(c=>c.lines)],[why,2,[]])
 }
 const stopped=raceGames(fieldRace({...input,hold:'game on hold'}),games.map((g,i)=>i===1?{...g,live:false,hold:true}:g),{whatIf:null,...TZ})
 assert.deepEqual(stopped.cards.map(c=>[c.home,c.status,c.when,c.score]),[['TEN','soon','Mon 8:15 PM',null],['IND','hold','On hold',null]],'a game on hold says so, shows no score as live, and comes last')
 // Before the first score there is nothing to project: the cards are the games the tracked entries disagree on, with their kickoff.
 const early=games.map(g=>({...g,final:false,live:false,home:null,away:null})),pre=raceGames(fieldRace({...input,games:early}),early,{whatIf:ifOf({...input,games:early}),...TZ})
 assert.deepEqual([pre.title,pre.note,pre.kick],['Where your four disagree','','Thu 8:15 PM'],'the first kickoff, for the sentence under the race');assert.deepEqual(pre.cards.map(c=>[c.away,c.when,c.lines.length]),[['AAA','Thu 8:15 PM',0],['HOU','Sun 1:00 PM',0],['JAX','Mon 8:15 PM',0]])
 const agree=early.map(g=>({...g})),same=[...four.map(e=>({...e,picks:['home','home',e.picks[2]]})),...rest],preSame=raceGames(fieldRace({...input,entries:same,games:agree}),agree,TZ)
 assert.deepEqual([preSame.cards.map(c=>c.away),preSame.note,preSame.kick],[['JAX'],'The picks agree on the other 2 games.','Thu 8:15 PM'],'only the games that split the tracked entries')
 // More than four open: the first four, live ones first, and the rest behind one press. Nothing is projected for a card not shown.
 const many=Array.from({length:9},(_,i)=>({teams:['A'+i,'H'+i],home:i===8?3:i>5?7:null,away:i===8?0:i>5?3:null,final:i===8,live:i>5&&i<8,clock:'1st'})),asked=[]
 const wide={key:'w',entries:[...four,...rest].map(e=>({...e,picks:Array.from({length:9},(_,i)=>i?e.picks[i%3]:'home')})),games:many,designated:0,losses:true},count=(i,side)=>{asked.push(i);return ifOf(wide)(i,side)}
 const some=raceGames(fieldRace(wide),many,{whatIf:count});assert.deepEqual([some.cards.map(c=>c.index),some.more],[[6,7,1,2],4],'live first, then the games the entries disagree on, ahead of the first game, on which they agree');assert.deepEqual([...new Set(asked)].sort(),[1,2,6,7])
 assert.deepEqual(raceGames(fieldRace(wide),many,{whatIf:count,all:true}).cards.length,8)
 // A week with nothing left says so and has no card; with no games handed over there is nothing to say.
 const done=games.map(g=>({...g,live:false,final:true,home:7,away:3}));assert.deepEqual(raceGames(fieldRace({...input,games:done,settled:true}),done,TZ),{title:'Nothing left to play',note:'Every game is final.',cards:[],more:0,kick:''})
 assert.deepEqual(raceGames(m,null),{title:'',note:'',cards:[],more:0,kick:''})
})
// Every entry, drawn as shipped on a small stand-in for the page: enough of the DOM for its text, order, filters and presses.
// As on a real page, a node that is taken out, or moved, loses the focus; a test may give the page its measures (doc.rect).
class Node{
 constructor(doc,tag){Object.assign(this,{ownerDocument:doc,tag,children:[],parentNode:null,own:'',attrs:{},style:{},className:'',hidden:false,value:'',selectedIndex:0})
   this.classList={toggle:(name,on)=>{const all=new Set(this.className.split(' ').filter(Boolean));all[on?'add':'delete'](name);this.className=[...all].join(' ')}}
   if(tag==='canvas'&&doc.ink)this.getContext=()=>doc.ink
   // Only a page that keeps time for animations has them (the tour's clock): the plain stand-in has none.
   if(doc.animate)this.animate=(frames,options)=>doc.animate(this,frames,options)}
 get textContent(){return this.children.length?this.children.map(c=>c.textContent).join(' '):this.own}
 set textContent(text){this.replaceChildren();this.own=String(text)}
 append(...nodes){for(const n of nodes)this.insertBefore(n,null)}
 insertBefore(node,next){node.remove();const at=next?this.children.indexOf(next):this.children.length;assert(at>=0);this.children.splice(at,0,node);node.parentNode=this}
 replaceChildren(){for(const c of this.children)c.parentNode=null;this.children=[]}
 remove(){const list=this.parentNode?.children,doc=this.ownerDocument;if(list)list.splice(list.indexOf(this),1);this.parentNode=null;if(doc.activeElement===this)doc.activeElement=doc.root}
 get firstChild(){return this.children[0]??null}
 get nextSibling(){const list=this.parentNode?.children??[];return list[list.indexOf(this)+1]??null}
 get isConnected(){return this===this.ownerDocument.root||!!this.parentNode?.isConnected}
 contains(n){for(;n;n=n.parentNode)if(n===this)return true;return false}
 setAttribute(k,v){this.attrs[k]=v}
 addEventListener(name,f){(this.heard||={})[name]=f}
 focus(){this.ownerDocument.activeElement=this}
 getBoundingClientRect(){return this.ownerDocument.rect?.(this)??{top:0}} getClientRects(){return [1]} scrollIntoView(){this.shown=true}
 // Every node under this one with that class, or of that tag, in the page's order.
 all(cls){return this.children.flatMap(c=>[...(c.className.split(' ').includes(cls)?[c]:[]),...c.all(cls)])}
 tags(tag){return this.children.flatMap(c=>[...(c.tag===tag?[c]:[]),...c.tags(tag)])}
}
// A sentence as it is read: the word joiner that keeps a record on one line is not seen, and has a test of its own.
const read=text=>text.replaceAll('\u2060','')
function board(setup={}){
 const doc={createElement:tag=>new Node(doc,tag),querySelector:()=>null,getElementById:id=>doc.root.children.find(n=>n.id===id)??null,defaultView:{scrollBy(){},requestAnimationFrame:f=>f()},...setup}
 doc.root=doc.body=new Node(doc,'main');const box=new Node(doc,'div');doc.root.append(box)
 const draw=fieldBoard({list:box,group:'Group'}),[tools,count,list,more,note]=box.children,[input,filter]=tools.children
 // A cell as it is read: one of the four has its small football before its name, which is a drawing and says nothing.
 const cell=c=>read(c.textContent).replace(/^\s+/,'')
 return {draw,box,input,filter,count,list,more,note,doc,rows:()=>list.children.map(n=>n.children.map(cell)),show(i){filter.selectedIndex=i;filter.onchange()},find(text){input.value=text;input.oninput()}}
}
test('every entry is a row in plain words: place, who, record, whether first is possible and how far it is; the first rows then all; the filters; and what a press follows',()=>{
 const told=[],b=board({dispatchEvent:e=>told.push([e.type,e.detail.names])}),rows=()=>b.rows(),names=()=>b.rows().map(r=>[r[0],r[1].trim()].filter(Boolean).join(' '));b.draw(model(24))
 // A row: place at the left, who it is, the record; under them the outlook and the distance from first. No shorthand is left.
 assert.deepEqual(rows().slice(0,4),[['tied 1st','One ','2–0','Can still finish first tied for first',''],['tied 1st','Two ','2–0','Can still finish first tied for first',''],
   ['3rd','field-001 ','2–0','Can still finish first level, behind on the tiebreak',''],['4th','field-002 ','1–1','Out of first 1 behind','']])
 assert.deepEqual(rows().slice(4),[['5th','Three ','0–2','No picks this week 2 behind',''],['','field-003 ','','No picks this week ','']],'an entry outside the ranking has no place drawn: no mark stands in for one')
 for(const text of rows().flat())assert.doesNotMatch(text,/\bTB\b|\bback\b|\bT-\d|PENDING|ALIVE|Pick \d|#\d|★/,text)
 // One of the tracked entries has its small football beside its name (football.js, mark); everybody else is the number the pool gave it, as text.
 assert.deepEqual(b.list.children.map(n=>[n.children[1].children[0].tag,n.children[1].children[0].className]),[['b','fb-mark is-gold'],['b','fb-mark is-gold'],['span','ff-name'],['span','ff-name'],['b','fb-mark'],['span','ff-name']])
 assert.deepEqual(b.list.children[0].children[1].children[0].children.map(n=>[n.tag,n.attrs['aria-hidden']??'',n.textContent.trim()]),[['svg','true',''],['span','','One']],'the ball is a drawing, hidden from a screen reader; the name is the name')
 const gold=()=>b.list.children.filter(n=>/\bfirst\b/.test(n.className)).map(n=>n.children[1].children[0].textContent.trim())
 assert.deepEqual(gold(),['One','Two'],'gold is for first place alone')
 assert.deepEqual(b.list.children.map(n=>n.children[3].children[0].className),['ff-out is-win','ff-out is-win','ff-out is-win','ff-out','ff-out','ff-out'],'green only for "can still finish first"')
 assert.deepEqual([b.count.hidden,b.more.hidden],[true,true],'six entries are all shown: nothing to count and nothing more to show')
 // 44 to 47: the same rows move, none is drawn again, and one entry leads.
 const nodes=new Set(b.list.children);b.draw(model(27))
 assert.deepEqual(names().slice(0,3),['1st Two','2nd One','3rd field-001']);assert.deepEqual(rows()[0][3],'Can still finish first in front')
 assert(b.list.children.every(n=>nodes.has(n)));assert.deepEqual(gold(),['Two']);assert.deepEqual(b.list.children.slice(0,2).map(n=>n.children[1].children[0].className),['fb-mark is-gold','fb-mark'],'and its football alone has the gold')
 // The same picture again does no work at all: no row is written, moved or made.
 let work=0;const insert=Node.prototype.insertBefore,text=Object.getOwnPropertyDescriptor(Node.prototype,'textContent')
 Node.prototype.insertBefore=function(...a){if(b.box.contains(this))work++;return insert.apply(this,a)};Object.defineProperty(Node.prototype,'textContent',{...text,set(v){if(b.box.contains(this))work++;text.set.call(this,v)}})
 try{b.draw(model(27));assert.equal(work,0,'a refresh that changes nothing touches nothing in the list')}
 finally{Node.prototype.insertBefore=insert;Object.defineProperty(Node.prototype,'textContent',text)}
 // The filters and the search.
 assert.deepEqual(b.filter.children.map(o=>o.textContent),['All entries','Following','Group','In first place'])
 b.show(2);assert.deepEqual(names(),['1st Two','2nd One','5th Three']);assert.deepEqual([b.count.hidden,b.count.textContent],[false,'3 of 6 entries'])
 b.show(3);assert.deepEqual(names(),['1st Two'],'first place alone');assert.equal(b.count.textContent,'1 of 6 entries')
 b.show(1);assert.deepEqual([names(),b.count.textContent],[[],'You follow nobody yet. Tap an entry to follow it.'])
 b.show(0);b.find('FIELD-00');assert.deepEqual(names(),['3rd field-001','4th field-002','field-003']);b.find('zzz');assert.equal(b.count.textContent,'No entry matches.');b.find('')
 // A press follows any entry, its own or not: its row says so and says it in full, and the screens that
 // set an entry beside the four are told its name. Pressing again lets it go. Nothing of it is ever stored.
 const pressed=()=>b.list.children.filter(n=>n.attrs['aria-pressed']==='true').map(n=>n.children[1].textContent)
 b.list.children[2].onclick();assert.deepEqual(pressed(),['field-001 Following']);assert.deepEqual(told.at(-1),['poolcenter:following',['field-001']])
 const full='field-001 is 3rd of 5 at 2–0, level on wins with first. Tiebreak guess 60, 13 points off, 13 more than first place. In final games only: 1–0. Can still finish first.'
 assert.equal(rows()[2][4],full)
 b.show(1);assert.deepEqual(names(),['3rd field-001 Following']);b.draw(model(24));assert.deepEqual(pressed(),['field-001 Following'],'kept when scores change')
 b.list.children[0].onclick();assert.deepEqual([names(),told.at(-1)],[[],['poolcenter:following',[]]]);b.show(0)
 // Another week starts clean, and no week hides the list.
 b.list.children[1].onclick();assert.equal(pressed().length,1);b.draw(model(24,{key:'other'}));assert.deepEqual([pressed(),b.filter.selectedIndex,told.at(-1)],[[],0,['poolcenter:following',[]]])
 assert.equal(b.box.hidden,false);b.draw(null);assert.deepEqual([b.box.hidden,names()],[true,[]])
 // A pool is a long list: its first eight rows, then all of them on one press. A search or a filter shows everything it finds.
 const crowd=Array.from({length:30},(_,id)=>({id,name:id?'field-'+String(id).padStart(4,'0'):'One',mine:!id,guess:40+id,picks:[id%3?'home':'away','home']}))
 b.draw(fieldRace({key:'big',entries:crowd,designated:1,losses:true,games:[{teams:['AAA','BBB'],home:3,away:0,final:true},{teams:['CCC','DDD'],home:24,away:20,live:true}]}))
 assert.deepEqual([b.list.children.length,b.more.hidden,b.more.textContent,b.count.hidden],[8,false,'Show all 30',true])
 b.find('field-002');assert.deepEqual([b.list.children.length,b.more.hidden,b.count.textContent],[10,true,'10 of 30 entries']);b.find('')
 assert.equal(b.list.children.length,8);b.more.onclick();assert.deepEqual([b.list.children.length,b.more.hidden],[30,true])
 assert.equal(b.note.textContent,'Tap an entry to follow it. Compare, under Picks, can then set it beside your four.')
})
test('a lead change leaves the page where it is, and holds only a focused row that is in sight',()=>{
 // A 600px screen: something of the page covers its top 80px and the tabs its bottom 60px. The rows are 60px apart from 200px down the page.
 const field=Array.from({length:12},(_,id)=>({id,name:'entry-'+id,guess:40+2*id,mine:false,picks:['home']}))
 const b=board(),calls=[],tabs=new Node(b.doc,'nav'),head=new Node(b.doc,'header'),none={top:0,left:0,width:0,height:0};let at=0,home=24,shown=true
 const top=n=>200+60*b.list.children.indexOf(n)-at
 b.doc.rect=n=>shown&&n.parentNode===b.list?{top:top(n),left:0,width:320,height:60}:none
 b.doc.elementFromPoint=(x,y)=>!shown?b.doc.root:y<0||y>=600?null:y<80?head:y>=540?tabs:b.list.children.find(n=>top(n)<=y&&y<top(n)+60)?.children[0]??b.pane
 b.doc.defaultView.scrollBy=(...how)=>{calls.push(how);at+=how[0].top}
 // 44 to 62 and back: whoever was first is tenth, the last is first, and the sixth is seventh.
 const change=()=>{calls.length=0;b.draw(fieldRace({key:'k',entries:field,designated:0,games:[{home:home=66-home,away:20,live:true}]}))}
 const still=(node,text)=>{const y=at;change();assert.deepEqual([calls,at,b.doc.activeElement===node],[[],y,true],text)}
 // The whole list is opened first (it shows its first eight rows until asked for all).
 home=42;change();b.more.onclick();const [first,,,,,sixth]=b.list.children,last=b.list.children[11],place=n=>b.list.children.indexOf(n)
 change();assert.deepEqual([first,sixth,last].map(place),[9,6,0]);change();assert.deepEqual([first,sixth,last].map(place),[0,5,11])
 // Nothing focused, though an entry is followed and the page is far down the list.
 at=300;first.onclick();b.filter.focus();still(b.filter,'a followed row is not a held one');still(b.filter)
 // The focused row is in sight: the page moves by exactly what the row did, at once, and the row is where it was.
 at=100;first.focus();assert.equal(top(first),100);change()
 assert.deepEqual([calls,top(first),b.doc.activeElement===first],[[[{top:540,behavior:'instant'}]],100,true]);assert.equal(at,640)
 calls.length=0;b.draw(fieldRace({key:'k',entries:field,designated:0,games:[{home,away:20,live:true}]}));assert.deepEqual(calls,[],'a row that did not move is no reason to scroll')
 // Tapped, then scrolled on: above the screen, then below it. The page stays and the row keeps the focus.
 last.focus();assert.equal(top(last),-440);still(last,'above the screen');at=0;assert.equal(top(last),860);still(last,'below the screen')
 // On the screen but covered: by the strip, then by the tabs. And on a view that is not shown nothing has a place at all.
 at=540;sixth.focus();assert.equal(top(sixth),20);still(sixth,'under what covers the top');at=340;last.focus();assert.equal(top(last),520);still(last,'under the tabs')
 shown=false;still(last,'on a hidden view');assert.equal(place(last),11)
})
test('the row "Show all" gives the focus to is not held: the page stays where it is when first place changes, and the focus stays on its line, until the reader takes a row',()=>{
 // The same screen and the same week as above, with the first new line, the ninth, in sight. Nobody chose that row: when first place
 // passed, it went down the list and the page went 3,200px with it (the browser run of 30 December 2026).
 const field=Array.from({length:12},(_,id)=>({id,name:'entry-'+id,guess:40+2*id,mine:false,picks:['home']}))
 const heard={},b=board({addEventListener(name,f){heard[name]=f}}),calls=[],none={top:0,left:0,width:0,height:0};let at=300,home=42
 const top=n=>200+60*b.list.children.indexOf(n)-at
 b.doc.rect=n=>n.parentNode===b.list?{top:top(n),left:0,width:320,height:60}:none
 b.doc.elementFromPoint=(x,y)=>b.list.children.find(n=>top(n)<=y&&y<top(n)+60)?.children[0]??b.pane
 b.doc.defaultView.scrollBy=(...how)=>{calls.push(how);at+=how[0].top}
 const change=()=>{calls.length=0;b.draw(fieldRace({key:'k',entries:field,designated:0,games:[{home:home=66-home,away:20,live:true}]}))},line=()=>b.list.children.indexOf(b.doc.activeElement)
 const press=row=>{heard.click({target:{closest:cls=>cls==='.ff-row'?row:null}});row?.onclick?.()}
 change();press(null);b.more.onclick();const ninth=b.list.children[8];assert(b.doc.activeElement===ninth);assert.equal(top(ninth),380,'in sight')
 for(let i=0;i<3;i++){change();assert.deepEqual([calls,at,line()],[[],300,8],'the page stays, and so does the line that has the focus')}
 assert.notEqual(b.list.children.indexOf(ninth),8,'though the row itself went elsewhere')
 // The reader goes on by keyboard: that row was chosen, and it is held as ever.
 const next=b.list.children[9];next.focus();heard.focusin({target:next});const was=top(next);change();assert.equal(calls.length,1);assert.deepEqual([top(next),b.doc.activeElement===next],[was,true])
 // Pressing the very row that was given the focus takes it, too.
 const c=board({addEventListener(name,f){heard[name]=f}});c.doc.rect=n=>n.parentNode===c.list?{top:200+60*c.list.children.indexOf(n)-at,left:0,width:320,height:60}:none
 c.doc.elementFromPoint=(x,y)=>c.list.children[Math.floor((y-200+at)/60)]?.children[0]??c.pane;c.doc.defaultView.scrollBy=(...how)=>{calls.push(how);at+=how[0].top}
 const turn=()=>{calls.length=0;c.draw(fieldRace({key:'k',entries:field,designated:0,games:[{home:home=66-home,away:20,live:true}]}))}
 at=300;turn();c.more.onclick();const row=c.list.children[8];heard.click({target:{closest:cls=>cls==='.ff-row'?row:null}});row.onclick();turn();assert.equal(calls.length,1,'held under the finger that pressed it')
})
test('a row that was pressed is held like a focused one where a press gives no focus, as in Safari, until something else is pressed or focused',()=>{
 // The same screen and the same week as above. A press reaches the page as a click on the row and leaves the focus where it was.
 const field=Array.from({length:12},(_,id)=>({id,name:'entry-'+id,guess:40+2*id,mine:false,picks:['home']}))
 const heard={},b=board({addEventListener(name,f,how){heard[name]=[f,how]}}),calls=[],tabs=new Node(b.doc,'nav'),none={top:0,left:0,width:0,height:0};let at=0,home=42
 const top=n=>200+60*b.list.children.indexOf(n)-at,head=new Node(b.doc,'header')
 b.doc.rect=n=>n.parentNode===b.list?{top:top(n),left:0,width:320,height:60}:none
 b.doc.elementFromPoint=(x,y)=>y<0||y>=600?null:y<80?head:y>=540?tabs:b.list.children.find(n=>top(n)<=y&&y<top(n)+60)?.children[0]??b.pane
 b.doc.defaultView.scrollBy=(...how)=>{calls.push(how);at+=how[0].top}
 const change=()=>{calls.length=0;b.draw(fieldRace({key:'k',entries:field,designated:0,games:[{home:home=66-home,away:20,live:true}]}))}
 // What is under the finger is a piece of the row; closest() is the page's own way up from it.
 const click=row=>{heard.click[0]({target:{closest:cls=>cls==='.ff-row'?row:null}});row?.onclick?.()}
 change();b.more.onclick();const [first]=b.list.children;assert.equal(heard.click[1],true,'heard before the row redraws the list');b.doc.activeElement=b.doc.root
 at=100;click(first);assert.equal(top(first),100);change();assert.deepEqual([calls,top(first)],[[[{top:540,behavior:'instant'}]],100],'the page moves by what the row did');assert(b.doc.activeElement===b.doc.root,'and the row is not given a focus it did not have')
 change();assert.deepEqual([calls,top(first)],[[[{top:-540,behavior:'instant'}]],100],'and again at the next change')
 // Scrolled off the screen it holds nothing. A press anywhere else, or the focus going elsewhere, lets it go.
 at=900;change();assert.deepEqual([calls,at],[[],900]);change();at=100;click(null);change();assert.deepEqual([calls,at],[[],100],'a press elsewhere');change()
 click(first);heard.focusin[0]({target:b.input});change();assert.deepEqual([calls,at],[[],100],'the focus elsewhere');change()
 click(first);heard.focusin[0]({target:first});change();assert.equal(top(first),100,'the focus coming to the row itself does not')
 if(b.list.children[0]!==first)change();const second=b.list.children[4],place=n=>b.list.children.indexOf(n);click(first);second.focus();at=100;assert.deepEqual([top(first),top(second)],[100,340]);change()
 assert.notEqual(place(second)-place(first),4);assert.deepEqual([place(first),top(second)],[9,340],'a focused row comes before a pressed one')
 // Safari sends no click for a tap on something that takes none: the finger that is lifted lets the row go there, too. Lifted from
 // the row itself it does not, and lifted from another row it is followed by that row's own click.
 b.doc.activeElement=b.doc.root;if(b.list.children[0]!==first)change();const lift=row=>heard.pointerup[0]({target:{closest:cls=>cls==='.ff-row'?row:null}});assert.equal(heard.pointerup[1],true)
 at=100;click(first);lift(first);change();assert.equal(top(first),100,'lifted from the row itself');change()
 at=100;click(first);lift(null);change();assert.deepEqual([calls,at],[[],100],'lifted anywhere else');change()
 at=100;click(first);const other=b.list.children[3],was=top(other);lift(other);click(other);change();assert.deepEqual([top(other),top(first)===100],[was,false],'pressed on another row, that one is held');change()
 // A row that is not in the list when the change comes is nowhere, so there is nothing to hold.
 b.doc.activeElement=b.doc.root;at=100;click(first);first.remove();change();assert.deepEqual([calls,at],[[],100])
})
test('a week that cannot be counted yet says so, and never that no game has started, that everyone is level or what the first game is',()=>{
 const off={begun:true,hold:true},soon='2026-12-08T01:15:00Z',teams=[{teams:['AAA','BBB']},{teams:['CCC','DDD'],tiebreak:true}],games=(a={},c={})=>[{...teams[0],...a},{...teams[1],...c}]
 const apart=small.map(e=>e.id===3?{...e,picks:['away','home']}:e)
 const show=(g,extra)=>{const b=board(),m=fieldRace({key:'k',entries:apart,designated:1,games:g,stamp:iso(0),...extra}),said=raceGames(m,g);b.draw(m);return Object.assign(b,{m,lead:leadLine(m),games:said.cards})}
 const said=b=>[b.lead,stateWords(b.m).mark,raceSentence(b.m),stateWords(b.m).says]
 const none=/\bstarted\b|No scores yet|level|First game|at the start|moved yet/
 // The rulings cannot be read while games are being played (run 4, 30 December 2026: "No scores yet", "No game has started").
 let b=show(games(off,off),{delayed:true,hold:'rulings unavailable'})
 assert.deepEqual(said(b),['Waiting for the rulings','Waiting','Nobody has a place until the pool’s rulings can be read.','Nothing is counted yet. The pool’s rulings cannot be read right now.'])
 assert.equal(entrySentence(b.m.rows.find(r=>r.name==='One'),b.m),'One has no place yet: no game has counted. Tiebreak guess 41.');assert.doesNotMatch(said(b).join(' ')+b.box.textContent,none)
 assert.deepEqual(b.games.map(c=>[c.away,c.status,c.when]),[['AAA','hold','On hold']]);assert.deepEqual(b.rows().map(r=>[r[0],r[2]]),Array.from({length:apart.length},()=>['','']),'no place and no record in the list: 0–0 would read as a result')
 // The scores cannot be read on opening: nothing is known of any game.
 b=show(games(),{delayed:true,known:false})
 assert.deepEqual(said(b),['Waiting for the scores','Waiting','Nobody has a place until the scores can be read.','Nothing is counted yet. The scores cannot be read right now.'])
 assert.doesNotMatch(said(b).join(' ')+b.box.textContent,none);assert(b.games.length&&b.games.every(c=>c.when==='Waiting'),'a game whose kickoff is not known is not said not to have started')
 // Neither can be read: both are said. The only game begun is on hold: nothing has counted, and the hold says why.
 b=show(games({hold:true},{hold:true}),{delayed:true,known:false,hold:'rulings unavailable'});assert.equal(said(b)[3],'Nothing is counted yet. The scores cannot be read right now. The pool’s rulings cannot be read right now.')
 b=show(games(off,{kickoff:soon}),{hold:'game on hold'});assert.deepEqual(said(b),['Nothing counts yet','Waiting','Nothing has counted yet, so nobody has a place.','Nothing is counted yet. A game is on hold and counts for nobody.'])
 // Before the first kickoff nothing has changed, with the rulings read or not.
 b=show(games({kickoff:soon},{kickoff:soon}),{});assert.deepEqual(said(b).slice(0,2),['No scores yet','Not started']);assert.match(raceSentence(b.m,undefined,raceGames(b.m,games({kickoff:soon},{kickoff:soon})).kick),/^Everyone is level\. First game: /)
 b=show(games({kickoff:soon,hold:true},{kickoff:soon,hold:true}),{delayed:true,hold:'rulings unavailable'});assert.deepEqual([said(b)[1],said(b)[3]],['Not started','No game has started. The pool’s rulings cannot be read right now.'])
 // There is nothing to show round while nothing counts, so the tour waits with the rest.
 assert.deepEqual(tourStops(fieldRace({key:'k',entries:apart,designated:1,games:games(off,off),delayed:true,hold:'rulings unavailable'}),{games:games(off,off)}),[])
})
const iso=sec=>new Date(Date.UTC(2026,11,7,1,0,sec)).toISOString()
// ---- The tour (field-track.js): what the field shows itself round with. Four tracked entries and three of the field, three games.
// By hand, with AAA 0, BBB 3 final and CCC 20, DDD 24 being played (no tiebreak game): Ann and field-001 are 2–0 and share first;
// Bo, Cy, field-002 and field-003 are 1–1, tied 3rd and one win behind; Di is 0–2, 7th and two behind. Winning every pick still
// open, Ann, Bo, field-001 and field-003 reach three wins and nobody who shares those picks has more, so four can still finish
// first; Cy (two at most, and field-001 would have three), Di (field-003 would) and field-002 (Ann would) cannot.
const four=[['Ann','home','home','home'],['Bo','home','away','home'],['Cy','away','home','away'],['Di','away','away','away'],['field-001','home','home','away'],['field-002','away','home','home'],['field-003','home','away','away']].map(([name,...picks],id)=>({id,name,mine:id<4,guess:40+id,picks}))
const slate3=(g1={},g0={},g2={})=>[{teams:['AAA','BBB'],away:0,home:3,final:true,kickoff:'2026-12-06T18:00:00Z',...g0},{teams:['CCC','DDD'],away:20,home:24,live:true,clock:'3rd 9:12',kickoff:'2026-12-06T21:25:00Z',...g1},{teams:['EEE','FFF'],away:null,home:null,kickoff:'2026-12-08T01:15:00Z',...g2}]
// What weekly-field.js hands over: the model, the games, and "what if this game ended that way", which is not asked of old scores or while something is on hold.
const week3=(sec=0,o={},...games)=>{
 const input={key:'t',entries:four,designated:-1,losses:true,stamp:iso(sec),games:slate3(...games),...o}
 const whatIf=input.delayed||input.hold?null:(i,side)=>{const g=input.games[i];return!g||g.final||g.void||g.hold?null:fieldRace({...input,paths:false,games:input.games.map((x,j)=>j===i?{...x,live:false,final:true,home:Number(side==='home'),away:Number(side==='away')}:x)})}
 return{model:fieldRace(input),games:input.games,whatIf}
}
const told=(d,o={})=>tourStops(d.model,d.games,{whatIf:d.whatIf,timeZone:'UTC',...o})
const idle={live:false,away:null,home:null},done={live:false,final:true},unplayed={final:false,away:null,home:null},ended={away:10,home:7,final:true}
test('the tour says the basics of a week in the words of its own state: first place, each tracked entry, who is still in it and each game being played; before kickoff when it starts and who has whom; old scores, a hold and a result are called what they are',()=>{
 assert.deepEqual(TOUR,{pick:900,go:1000,hold:2400,back:700,home:400,rest:15000});assert.equal(TOUR.pick+TOUR.go+TOUR.hold+TOUR.back,5000,'a stop is five seconds, the way there and back included');assert.equal(2*5000,CHECK,'so two stops pass between two score checks')
 const rows=d=>told(d).map(s=>[s.key,s.kind,s.name,s.fact,s.line]),words=d=>told(d).flatMap(s=>[s.name,s.fact,s.line,...(s.tags||[]).map(t=>t[1])]).join(' | ')
 // Being played, current scores, nothing on hold. One name, one large fact, one short line, in the order of the race's story.
 const live=week3()
 assert.deepEqual(live.model.rows.map(r=>[r.name,r.rank,r.w+'–'+r.l,r.back,r.outlook]),[['Ann',1,'2–0',0,'Can finish first'],['field-001',1,'2–0',0,'Can finish first'],['Bo',3,'1–1',1,'Can finish first'],['Cy',3,'1–1',1,'Out of first'],['field-002',3,'1–1',1,'Out of first'],['field-003',3,'1–1',1,'Can finish first'],['Di',7,'0–2',2,'Out of first']],'the week, as worked out by hand above')
 assert.deepEqual(rows(live),[
   ['first','first','First place','2 tied · 2–0','Ann is among them.'],
   ['entry:0','entry','Ann','tied 1st','2–0. Can still finish first.'],
   ['entry:1','entry','Bo','tied 3rd','1–1, 1 win behind first. Can still finish first.'],
   ['entry:2','entry','Cy','tied 3rd','1–1, 1 win behind first. Cannot finish first this week.'],
   ['entry:3','entry','Di','7th','0–2, 2 wins behind first. Cannot finish first this week.'],
   ['reach','reach','Still in it','4 of 7','can still finish first. Ann and Bo are among them.'],
   ['game:1','lanes','3rd 9:12','CCC 20 · DDD 24','Bo and Di need CCC. Ann and Cy need DDD.']])
 assert.deepEqual(told(live).filter(s=>s.gold).map(s=>s.key),['first','entry:0'],'gold is first place: its own stop, and a tracked entry that holds it');assert.equal(told(live)[5].back,1,'the farthest of those still in it is one win behind')
 // On the plates at a game: the team each has and where a win of it would leave that entry. By hand: if CCC wins, Bo and
 // field-003 are 2–0 and share first and Di is one behind; if DDD wins it is as it stands, Ann sharing first and Cy one behind.
 assert.deepEqual(told(live)[6].tags,[[0,'DDD win:\ntied for 1st'],[1,'CCC win:\ntied for 1st'],[2,'DDD win:\n1 behind'],[3,'CCC win:\n1 behind']])
 // "What if" is asked of the game being played and of no other, once for each side; with none to ask, a plate has its team alone.
 const asked=[];told({...live,whatIf:(i,side)=>{asked.push(i+side);return live.whatIf(i,side)}});assert.deepEqual([...new Set(asked)].sort(),['1away','1home'])
 assert.deepEqual(told({...live,whatIf:null})[6].tags,[[0,'needs DDD'],[1,'needs CCC'],[2,'needs DDD'],[3,'needs CCC']])
 // Games being played are shown in the order of the slate, whichever the cards under the race put first (theirs is the game
 // the tracked entries disagree on).
 const both=week3(0,{entries:four.map(e=>e.mine?{...e,picks:[e.picks[0],'home',e.picks[2]]}:e)},{},{},{live:true,away:3,home:0,clock:'1st 2:00'})
 assert.deepEqual([raceGames(both.model,both.games,{all:true}).cards.map(c=>c.index),told(both).filter(s=>s.kind==='lanes').map(s=>[s.key,s.name,s.fact,s.line])],[[2,1],[['game:1','3rd 9:12','CCC 20 · DDD 24','Ann, Bo, Cy and Di need DDD.'],['game:2','1st 2:00','EEE 3 · FFF 0','Cy and Di need EEE. Ann and Bo need FFF.']]])
 // Whatever the model says of an entry is said in its own words, and only "can finish first" is counted as still in it: not
 // an entry too close to call, nor one that can only be level.
 const close={...live,model:{...live.model,rows:live.model.rows.map(r=>r.name==='Bo'?{...r,outlook:'First undecided'}:r.name==='field-003'?{...r,outlook:'Can still be level for first'}:r.name==='Cy'?{...r,outlook:'Can still be level for first'}:r)}}
 assert.deepEqual(rows(close).filter(r=>/Bo|Cy|Still/.test(r[2])).map(r=>r.slice(2)),[['Bo','tied 3rd','1–1, 1 win behind first. Too close to say yet whether first is still possible.'],['Cy','tied 3rd','1–1, 1 win behind first. Can still finish level for first.'],['Still in it','2 of 7','can still finish first. Ann is among them.']]);assert.equal(told(close)[5].back,0)
 assert.equal(rows({...live,model:{...live.model,rows:live.model.rows.map(r=>({...r,outlook:'Out of first'}))}}).some(r=>r[0]==='reach'),false,'and with nobody still in it that stop is left out')
 // A game the feed gives no clock for is "In progress"; a clock is the feed's own word, never counted on.
 assert.equal(told(week3(0,{},{clock:''}))[6].name,'In progress');assert.equal(told(week3(0,{},{clock:'Halftime'}))[6].name,'Halftime')
 // The other side scores: Bo and field-003 share first now, and every word is the new picture's.
 assert.deepEqual(rows(week3(20,{},{away:27})).map(r=>r.slice(2)),[['First place','2 tied · 2–0','Bo is among them.'],['Ann','tied 3rd','1–1, 1 win behind first. Can still finish first.'],['Bo','tied 1st','2–0. Can still finish first.'],
   ['Cy','tied 6th','0–2, 2 wins behind first. Cannot finish first this week.'],['Di','tied 3rd','1–1, 1 win behind first. Cannot finish first this week.'],['Still in it','4 of 7','can still finish first. Ann and Bo are among them.'],['3rd 9:12','CCC 27 · DDD 24','Bo and Di need CCC. Ann and Cy need DDD.']])
 // Before kickoff nobody has a place or a record, and none is said: when the first game starts, then the games the tracked
 // entries disagree on (four at most), each with its kickoff and who has whom.
 const pre=week3(0,{},idle,unplayed)
 assert.deepEqual(rows(pre),[['start','field','AAA at BBB','Sun 6:00 PM','First kickoff. All 7 entries stand level.'],
   ['game:0','lanes','AAA at BBB','Split 2 and 2','Sun 6:00 PM. Cy and Di have AAA. Ann and Bo have BBB.'],['game:1','lanes','CCC at DDD','Split 2 and 2','Sun 9:25 PM. Bo and Di have CCC. Ann and Cy have DDD.'],['game:2','lanes','EEE at FFF','Split 2 and 2','Tue 1:15 AM. Cy and Di have EEE. Ann and Bo have FFF.']])
 assert.deepEqual(told(pre)[1].tags,[[0,'has BBB'],[1,'has BBB'],[2,'has AAA'],[3,'has AAA']])
 // How the four divide is said in words, the larger side first, and a pick that is missing is called that. A number is never
 // set beside a team before kickoff: that is how a score is written.
 const uneven=week3(0,{entries:four.map(e=>e.mine?{...e,picks:[e.id===3?null:'home',e.id===3?'away':'home','home']}:e)},idle,unplayed)
 assert.deepEqual([rows(uneven).slice(1),told(uneven)[1].tags.map(t=>t[1])],[[['game:0','lanes','AAA at BBB','1 pick missing','Sun 6:00 PM. Ann, Bo and Cy have BBB.'],['game:1','lanes','CCC at DDD','Split 3 and 1','Sun 9:25 PM. Di has CCC. Ann, Bo and Cy have DDD.']],['has BBB','has BBB','has BBB','no pick']])
 // Five games the four disagree on: four are shown, in the order of the slate, so that a round stays short.
 const long={key:'t',designated:-1,losses:true,stamp:iso(0),games:[0,1,2,3,4].map(i=>({teams:['A'+i,'H'+i],away:null,home:null,kickoff:'2026-12-0'+(6+i)+'T18:00:00Z'})),entries:four.map(e=>({...e,picks:[0,1,2,3,4].map(()=>e.id%2?'away':'home')}))}
 assert.deepEqual(tourStops(fieldRace(long),long.games,{timeZone:'UTC'}).map(s=>[s.key,s.fact]),[['start','Sun 6:00 PM'],['game:0','Split 2 and 2'],['game:1','Split 2 and 2'],['game:2','Split 2 and 2'],['game:3','Split 2 and 2']])
 for(const d of [pre,uneven])assert.doesNotMatch(words(d),/behind|–|\d(?:st|nd|rd|th)\b|need|win|[Ff]irst place|scored|Final|final|[A-Z]{2,} \d|\d ·/,'no place, record, distance or score before there is one')
 const same=week3(0,{entries:four.map(e=>e.mine?{...e,picks:['home','home','home']}:e)},idle,unplayed);assert.deepEqual(rows(same),[['start','field','AAA at BBB','Sun 6:00 PM','First kickoff. All 7 entries stand level.']],'entries that agree on every game have no game to show')
 const twins=week3(0,{},idle,{...unplayed,kickoff:'2026-12-06T21:25:00Z'});assert.deepEqual(rows(twins)[0].slice(2),['2 games','Sun 9:25 PM','First kickoff. All 7 entries stand level.'],'two games that start together are counted, not named')
 assert.deepEqual(rows(week3(0,{},{...idle,kickoff:null},{...unplayed,kickoff:null},{kickoff:null}))[0].slice(2),['The field','Not started','All 7 entries stand level.'],'and a week with no kickoff known says only that it has not started')
 assert.equal(told(week3(0,{},idle,unplayed),{timeZone:'America/New_York'})[0].fact,'Sun 1:00 PM','a kickoff is said in the reader\'s own time')
 // Under way and level: nobody leads, and the game being played is shown with its score. Nothing is projected from it yet.
 const level=week3(0,{},idle,{final:false,live:true,away:0,home:0,clock:'1st 12:00'});assert.equal(level.model.state,'live')
 assert.deepEqual(rows(level),[['start','field','Under way','All level','Nobody leads yet. All 7 entries stand level.'],['game:0','lanes','1st 12:00','AAA 0 · BBB 0','Cy and Di need AAA. Ann and Bo need BBB.']]);assert.deepEqual(told(level)[1].tags.map(t=>t[1]),['needs BBB','needs BBB','needs AAA','needs AAA'])
 // The same with old scores is not called under way: they are called old, and no game is shown as being played.
 const stale=week3(0,{delayed:true},idle,{final:false,live:true,away:0,home:0,clock:'1st 12:00'});assert.deepEqual([stale.model.state,stale.model.started],['delayed',false])
 assert.deepEqual(rows(stale),[['state','card','Scores delayed','Last known','This is not the current picture.'],['start','field','No leader','All level','All 7 entries stand level. As last known.']])
 // Old scores: said first, and again in every line. No game is shown, and nothing about who can still finish first.
 const old=week3(0,{delayed:true});assert.equal(old.model.state,'delayed')
 assert.deepEqual(rows(old),[['state','card','Scores delayed','Last known','This is not the current picture.'],['first','first','First place','2 tied · 2–0','Ann is among them. As last known.'],['entry:0','entry','Ann','tied 1st','2–0. As last known.'],
   ['entry:1','entry','Bo','tied 3rd','1–1, 1 win behind first. As last known.'],['entry:2','entry','Cy','tied 3rd','1–1, 1 win behind first. As last known.'],['entry:3','entry','Di','7th','0–2, 2 wins behind first. As last known.']])
 // On hold: said first. A game on hold is called that and given no score; one still being played keeps its score, with no "what if".
 const held=week3(0,{hold:'game on hold'},{hold:true,live:false});assert.deepEqual([held.model.state,held.model.hold],['live','game on hold'])
 assert.deepEqual(rows(held),[['state','card','Paths to first','On hold','A game is on hold and counts for nobody.'],['first','first','First place','4 tied · 1–0','Ann and Bo are among them.'],['entry:0','entry','Ann','tied 1st','1–0.'],['entry:1','entry','Bo','tied 1st','1–0.'],
   ['entry:2','entry','Cy','tied 5th','0–1, 1 win behind first.'],['entry:3','entry','Di','tied 5th','0–1, 1 win behind first.'],['game:1','lanes','On hold','CCC at DDD','It counts for nobody while it is on hold.']]);assert.deepEqual(told(held).at(-1).tags,[])
 const review=week3(0,{hold:'ruling under review'});assert.deepEqual(rows(review).filter(r=>r[1]!=='entry'),[['state','card','Paths to first','On hold','A ruling is under review.'],['first','first','First place','2 tied · 2–0','Ann is among them.'],['game:1','lanes','3rd 9:12','CCC 20 · DDD 24','Bo and Di need CCC. Ann and Cy need DDD.']])
 assert.deepEqual(told(review).at(-1).tags.map(t=>t[1]),['needs DDD','needs CCC','needs DDD','needs CCC']);assert.equal(told(week3(0,{hold:'rulings unavailable'}))[0].line,'The pool’s rulings cannot be read right now.');assert.equal(told(week3(0,{hold:'something new'}))[0].line,'On hold: something new.')
 // Every game final. By hand, with EEE 10, FFF 7: field-001 is 3–0 and first alone; Ann, Cy and field-003 are 2–1; the rest 1–2.
 const final=week3(0,{settled:true},done,{},ended);assert.equal(final.model.state,'final')
 const result=[['first','first','field-001','1st · 3–0','Finished first. Official.'],['entry:0','entry','Ann','tied 2nd','Finished 2–1, 1 win behind first. Official.'],['entry:1','entry','Bo','tied 5th','Finished 1–2, 2 wins behind first. Official.'],
   ['entry:2','entry','Cy','tied 2nd','Finished 2–1, 1 win behind first. Official.'],['entry:3','entry','Di','tied 5th','Finished 1–2, 2 wins behind first. Official.']]
 assert.deepEqual(rows(final),result);const recorded=week3(0,{recorded:true},done,{},ended);assert.equal(recorded.model.state,'recorded');assert.deepEqual(rows(recorded),result)
 // Over, and not final yet: nothing is called finished or official.
 const wait=week3(0,{settled:true,hold:'ruling under review'},done,{},ended);assert.equal(wait.model.state,'provisional')
 assert.deepEqual(rows(wait),[['state','card','Every game is over','Provisional','The result is not final yet. A ruling is under review.'],['first','first','field-001','1st · 3–0','Alone in first place. Not final yet.'],['entry:0','entry','Ann','tied 2nd','2–1, 1 win behind first. Not final yet.'],
   ['entry:1','entry','Bo','tied 5th','1–2, 2 wins behind first. Not final yet.'],['entry:2','entry','Cy','tied 2nd','2–1, 1 win behind first. Not final yet.'],['entry:3','entry','Di','tied 5th','1–2, 2 wins behind first. Not final yet.']])
 // No state borrows another's words: only current scores with nothing on hold say who can still finish first or what a win
 // would do, only a week that is final is called finished or official, and nothing that is not being played is given a clock.
 for(const [name,d] of Object.entries({old,stale,held,review,final,recorded,wait,pre,level}))assert.doesNotMatch(words(d),/Can still|Cannot finish|Too close|Still in it| win:/,name)
 for(const [name,d] of Object.entries({live,old,stale,held,review,wait,pre,level}))assert.doesNotMatch(words(d),/Finished|Official/,name)
 for(const [name,d] of Object.entries({old,stale,final,recorded,wait,pre}))assert.doesNotMatch(words(d),/\d(?:st|nd|rd) \d|need|In progress|Under way/,name)
 // An entry with nothing sent in, and one that is not in the week at all, are said so and given no place.
 const gaps=week3(0,{entries:four.map(e=>e.id===1?{...e,picks:[null,null,null],guess:null}:e.id===3?{...e,picks:null}:e)})
 assert.deepEqual(rows(gaps).filter(r=>r[0]==='entry:1'||r[0]==='entry:3'),[['entry:1','entry','Bo','No picks','Nothing was sent in this week.'],['entry:3','entry','Di','No picks','Not ranked this week.']]);assert.deepEqual(told(gaps).at(-1).tags.map(t=>t[1]),['DDD win:\ntied for 1st','no pick','DDD win:\n1 behind','no pick'])
 const empty=week3(0,{entries:four.slice(0,2).map(e=>({...e,picks:[null,null,null],guess:null}))});assert.deepEqual(rows(empty)[0],['first','first','First place','Open','No entry with picks leads.'])
 // Nothing but the tracked names and the field's anonymous ids is ever named, and a week that is not there has no tour.
 for(const d of [live,old,held,final,wait])for(const s of told(d))if(s.kind==='entry'||s.kind==='first'&&s.name!=='First place')assert(four.some(e=>e.name===s.name&&(e.mine||/^field-\d{3}$/.test(e.name))),s.name)
 assert.deepEqual([tourStops(null,null),tourStops(live.model,null).map(s=>s.key)],[[],['first','entry:0','entry:1','entry:2','entry:3','reach']],'with no games handed over there is still the race')
 assert.doesNotMatch(JSON.stringify([live,pre,level,old,held,review,final,wait,gaps].map(words)),/\u2014|undefined|NaN|null/)
})
// Scores can land at every check. Ten seconds apart, each is told to its end, and the stop about what it changed is held for its
// whole time before the next one begins: nothing is cut short, nothing is left running, and no score is passed over.
// A slow answer: the page skips the checks that fall while one is still out, so two pictures can be up to thirty seconds apart.
// ---- What a browser found on simulated phones (30 December 2026), each held here by numbers.
// The widths: the page has 16px on either side and neither race has a box of its own, so on a 320px phone both are 288px wide.
test('the week\'s state is one or two words in every state of the week, so it fits wherever it stands at 320px; the reason for a hold is a sentence',()=>{
 const small=[{id:1,name:'One',mine:true,guess:44,picks:['home','home']},{id:2,name:'Two',mine:true,guess:47,picks:['home','home']},{id:3,name:'Three',mine:true}],games=[{home:3,away:0,final:true},{home:24,away:20,live:true}]
 const held=hold=>fieldRace({key:'k',entries:small,designated:1,games,hold}),why={'game on hold':'A game is on hold and counts for nobody.','rulings unavailable':'The pool’s rulings cannot be read right now.','ruling under review':'A ruling is under review.'}
 for(const hold of Object.keys(why)){
   const w=stateWords(held(hold));assert.deepEqual([w.mark,w.hold],['On hold',why[hold]],hold);assert.match(w.says,new RegExp('^Live projection: .* '+why[hold].replace(/[.]/g,'\\.')+'$'))
   assert(why[hold].length<=44,'one line of 288px at 12px: the longest is 242px')
 }
 // A reason the page does not know is still a sentence, and no state of the week is marked with more than eleven letters.
 assert.deepEqual([stateWords(held('x')).mark,stateWords(held('x')).hold,stateWords(held('')).mark,stateWords(held('')).hold],['On hold','Paths to first are on hold: x.','Live',''])
 const over=[{home:3,away:0,final:true},{home:24,away:20,final:true}],marks=[fieldRace({key:'k',entries:small,designated:1,games:[{},{}]}),held(''),held('ruling under review'),fieldRace({key:'k',entries:small,designated:1,games,delayed:true}),fieldRace({key:'k',entries:small,designated:1,games,delayed:true,hold:'rulings unavailable'}),
   fieldRace({key:'k',entries:small,designated:1,games:over,settled:true,hold:'ruling under review'}),fieldRace({key:'k',entries:small,designated:1,games:over,settled:true}),fieldRace({key:'k',entries:small,designated:1,games:over,recorded:true})].map(m=>stateWords(m).mark)
 assert.deepEqual(marks,['Not started','Live','On hold','Delayed','Delayed','Provisional','Final','Final']);assert(marks.every(m=>m.length<=11&&m.split(' ').length<=2))
})
test('a game card has one line for each tracked entry at every score, in the order of the lanes, so a lead change never makes it shorter; each line is still said as a sentence and the side an entry needs is still the heavier one',()=>{
 // Two games are being played. What a result of CCC at DDD leaves each entry takes the other game as it stands, so it is that
 // game's score that changes the lines. By hand: Ann and Bo have BBB there, Cy and Di AAA; Ann and Cy need DDD, Bo and Di CCC.
 // With BBB ahead all four are left differently. Level, that game counts for nobody: Ann and Cy are left alike, and Bo and Di.
 const other=(away,home)=>({final:false,live:true,away,home,clock:'2nd 1:00'}),scores=[[0,3],[7,7],[10,7],[10,14],[0,0]],seen=scores.map(([away,home])=>{
   const d=week3(0,{},{},other(away,home)),said=raceGames(d.model,d.games,{whatIf:d.whatIf,timeZone:'UTC'}),card=said.cards.find(c=>c.index===1)
   const kinds=new Set(card.lines.map(l=>[l.pick,l.away,l.home].join('|'))).size
   assert.deepEqual(card.lines.map(l=>l.who),['Ann','Bo','Cy','Di'],away+' to '+home);assert.deepEqual(card.lines.map(l=>l.pick),['home','away','home','away'])
   for(const l of card.lines)assert.equal(l.text,l.away===l.home?`${l.who}: ${l.away} either way.`:l.pick==='home'?`${l.who}: ${l.home} if DDD wins, ${l.away} if CCC wins.`:`${l.who}: ${l.away} if CCC wins, ${l.home} if DDD wins.`)
   return kinds
 })
 assert.deepEqual(seen,[4,2,4,4,2],'put together by kind the card had four lines or two: 60px taller or shorter with the score of another game')
})
test('a record is never broken at its dash where a sentence may wrap; one that stands alone is as it was',()=>{
 // A word joiner after the dash, where a sentence may wrap: the same words to read, and no line can end in "11–".
 assert.equal(unbroken('D.C. is 1st at 11–2. In final games only: 9–2.'),'D.C. is 1st at 11–\u20602. In final games only: 9–\u20602.');assert.equal(unbroken('Tied 1st – nobody leads, 3rd–4th, 10–'),'Tied 1st – nobody leads, 3rd–4th, 10–','only between two numbers');assert.equal(read(unbroken('11–2')),'11–2')
 const b=board(),m=fieldRace({key:'k',entries:[{id:1,name:'One',mine:true,guess:44,picks:['home','home']},{id:2,name:'Two',guess:47,picks:['home','away']}],designated:1,games:[{home:3,away:0,final:true},{home:24,away:20,live:true}]})
 b.draw(m);const raw=n=>n.textContent
 // The sentence of a followed row has the joiner; the words of a stop of the tour are the model's own and the page writes them.
 b.list.children[1].onclick();assert.match(raw(b.list.children[1].children[4]),/^Two is 2nd of 2 at 1–\u20601, 1 win behind first\./)
 assert.equal(tourStops(m,[]).find(s=>s.key==='entry:1').line,'2–0. Can still finish first.')
 // What is not a sentence that wraps keeps its text as it was: a row's own record is one line by the sheet.
 assert.equal(raw(b.list.children[1].children[2]),'1–1')
})
test('between two windows of games, with nothing being played, the week is "So far" and never "Live"',()=>{
 const entries=[{id:1,name:'One',mine:true,guess:44,picks:['home','home']},{id:2,name:'Two',mine:true,guess:47,picks:['home','away']},{id:3,name:'Three',guess:40,picks:['away','home']}],soon='2026-12-08T01:15:00Z'
 const week=(last,playing,extra={})=>Object.assign(fieldRace({key:'k',entries,designated:1,games:[{home:3,away:0,final:true},last],stamp:iso(0),...extra}),playing==null?{}:{playing})
 const quiet=week({kickoff:soon},false),on=week({home:0,away:0,live:true},true),words=stateWords(quiet)
 assert.equal(quiet.state,'live');assert.deepEqual([words.kind,words.mark,words.says],['between','So far','No game is being played right now, so this is the week so far. Not official until every game is final.']);assert.deepEqual([stateWords(on).kind,stateWords(on).mark],['live','Live'])
 assert.doesNotMatch(words.mark+words.says,/\bLive\b|in progress/)
 // The kickoff of the next game changes the word by itself, with no score yet, and its last whistle changes it back: the
 // picture is another one (racePrint), so whoever draws it draws it again.
 assert.notEqual(racePrint(quiet),racePrint(on))
 // A game that begins at 0–0 counts for nobody yet, so nothing else in the model changes: the word still does.
 const first=(last,playing)=>Object.assign(fieldRace({key:'k',entries,designated:0,games:[{home:3,away:0,final:true},last],stamp:iso(0)}),{playing}),still=first({kickoff:soon},false),begun=first({home:0,away:0,live:true},true)
 assert.deepEqual(still.rows,begun.rows);assert.notEqual(racePrint(still),racePrint(begun));assert.deepEqual([stateWords(still).mark,stateWords(begun).mark],['So far','Live'])
 const waits=stateWords(week({kickoff:soon},false,{hold:'game on hold'}));assert.equal(waits.kind,'live');assert.match(waits.says,/^Live projection: .* A game is on hold and counts for nobody\.$/,'a hold keeps its own words')
 // Only a week that is under way with nothing on hold is "so far": every other state keeps its own word, whatever is being played.
 assert.equal(stateWords(week({kickoff:soon},false,{hold:'game on hold'})).mark,'On hold');assert.equal(stateWords(week({kickoff:soon},false,{delayed:true})).mark,'Delayed');assert.equal(stateWords(week({home:0,away:3,final:true},false,{settled:true})).mark,'Final');assert.equal(stateWords(week({home:24,away:20,live:true},null)).mark,'Live','a model that does not say is read as before')
 assert(words.mark.length<=11&&words.mark.split(' ').length<=2)
})
test('how long things last, and whether motion is wanted: a stop is five seconds, a telling under four, both fit between two score checks; Pause is kept for the visit and a device that asks for less is heard',()=>{
 assert.equal(CHECK,10000);assert.equal(NEAR,30000)
 assert.deepEqual(STEPS,{game:1000,move:1300,pass:800,say:600});assert(STEPS.game+STEPS.move+STEPS.pass+STEPS.say<=4000,'under four seconds in all')
 const total=STEPS.game+STEPS.move+STEPS.pass+STEPS.say,stop=TOUR.pick+TOUR.go+TOUR.hold+TOUR.back;assert.equal(stop,5000);assert(total+stop<=CHECK,'a telling and one whole stop fit between two checks');assert(TOUR.home<STEPS.game)
 assert.match(readFileSync(new URL('./weekly-app.js',import.meta.url),'utf8'),new RegExp('\\nsetInterval\\(autoRefresh,'+CHECK+'\\);'),'the page waits that long between checks')
 // Pause: one switch for everything that moves by itself, told when it turns.
 let turned=0;const m=raceMotion({},()=>turned++);assert.deepEqual([m.paused,m.saving],[false,false]);m.toggle();assert.deepEqual([m.paused,turned],[true,1]);m.toggle();assert.deepEqual([m.paused,turned],[false,2])
 // Data saving is read at once; a battery that is low and not charging is heard when the browser says so, and when it changes.
 assert.equal(raceMotion({navigator:{connection:{saveData:true}}}).saving,true)
 const heard={},battery={charging:false,level:.15,addEventListener:(n,f)=>{heard[n]=f}};let said=0
 const low=raceMotion({navigator:{getBattery:()=>({then(f){f(battery);return{catch(){}}}})}},()=>said++);assert.deepEqual([low.saving,said],[true,1])
 battery.charging=true;heard.chargingchange();assert.deepEqual([low.saving,said],[false,2]);heard.levelchange();assert.equal(said,2,'nothing is told when nothing turned')
 assert.equal(raceMotion({navigator:{getBattery(){throw new Error('no')}}}).saving,false,'a browser that refuses says nothing, and nothing breaks')
})
