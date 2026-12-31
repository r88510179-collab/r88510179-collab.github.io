import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fieldRace} from './field-race.js'
import {fieldBoard} from './field-board.js'
import {MIN_COL,CHECK,NEAR,STEPS,TOUR,FRAME,trackLayout,crowdText,columnSentence,raceGames,racePrint,raceStory,storyLines,raceMotion,leadLine,stateWords,entrySentence,raceSentence,outlookShort,tiesOf,tourStops,tourShot,tourFits,PLATE,SHORT,plateWidth,unbroken} from './field-track.js'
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
test('the track puts every entry with picks in the column of its wins behind first, keeps a column a finger wide, and fits any field',()=>{
 let seed=11;const rnd=n=>{seed=(seed*1103515245+12345)&0x7fffffff;return Math.floor(seed/65536)%n}
 const pool=(n,games=14,done=12)=>fieldRace({key:n,losses:true,designated:games-1,games:Array.from({length:games},(_,i)=>i<done?{home:3,away:0,final:true}:{}),
   entries:Array.from({length:n},(_,id)=>({id,mine:id<4,name:id<4?'M'+id:'field-'+id,guess:30+rnd(30),picks:Array.from({length:games},()=>rnd(10)<7?'home':'away')}))})
 assert.equal(MIN_COL,44,'a column is as wide as a finger');
 for(const n of [1,2,4,264,600])for(const width of [260,288,352,398,768,1100]){
   const m=pool(n),L=trackLayout(m,{width,height:78}),far=Math.max(...m.rows.map(r=>r.back)),where=`${n} entries at ${width}px`
   assert.equal(L.size,n,where);assert.equal(L.each,1,where);assert.equal(L.dots.length,n,`${where}: one dot an entry`)
   assert(L.cw>=MIN_COL&&L.n===Math.min(Math.max(3,Math.floor(width/MIN_COL)),Math.max(3,far+1)),`${where}: ${L.n} columns of ${L.cw}px`)
   // A dot stands inside its own column and inside the box, and no two share a spot.
   for(const d of L.dots){
     const r=m.rows.find(x=>x.id===d.id),col=Math.min(r.back,L.n-1),left=(L.n-1-col)*L.cw
     assert(d.x-L.radius>=left&&d.x+L.radius<=left+L.cw,`${where}: entry ${d.id}, ${r.back} behind, is drawn in its column`)
     assert(d.y-L.radius>=0&&d.y+L.radius<=78,`${where}: entry ${d.id} is inside the box`);assert.equal(d.kind,r.lead?'lead':r.mine?'mine':'field')
   }
   assert.equal(new Set(L.dots.map(d=>d.x.toFixed(2)+'/'+d.y.toFixed(2))).size,n,`${where}: no two dots share a spot`)
   // The columns say what the dots show: one for each win behind, the last one open ended only when the field runs further.
   assert.deepEqual(L.cols.map(c=>c.back),Array.from({length:L.n},(_,i)=>L.n-1-i));assert.equal(L.cols.reduce((sum,c)=>sum+c.count,0),n)
   assert.deepEqual(L.cols.map(c=>c.open),L.cols.map((c,i)=>i===0&&far>L.n-1),where);assert.equal(L.cols[0].label,L.n-1+(far>L.n-1?'+':''))
   for(const c of L.cols)assert.equal(c.count,m.rows.filter(r=>c.open?r.back>=c.back:r.back===c.back).length)
   // A lane stands on its entry's column, in the entry's own words.
   for(const lane of L.lanes){const r=m.rows.find(x=>x.id===lane.id);assert.equal(lane.x,(L.n-1-Math.min(r.back,L.n-1)+.5)/L.n);assert.equal(lane.rank,r.rank);assert.equal(lane.lead,r.lead)}
   assert.deepEqual(L.lanes.map(l=>l.id),[0,1,2,3].slice(0,n),'the lanes keep their order whoever is ahead')
 }
 // More in one column than dots that fit: each dot stands for several, the picture says how many, and nothing is drawn outside the box.
 const crowd=fieldRace({key:'c',games:[{home:3,away:0,final:true}],entries:Array.from({length:5000},(_,id)=>({id,name:'e'+id,picks:['home']}))}),C=trackLayout(crowd,{width:288,height:78})
 assert(C.each>1&&C.dots.length===Math.ceil(5000/C.each)&&C.dots.every(d=>d.id===null&&d.x>0&&d.x<288&&d.y>0&&d.y<78),`each dot is ${C.each} entries`)
 // Before the first score, and while every game is level, nobody has a column: the field stands at the start.
 for(const games of [[{},{}],[{},{home:7,away:7,live:true}]]){
   const pre=fieldRace({...week(24),games}),P=trackLayout(pre,{width:320,height:78})
   assert.deepEqual([P.ranked,P.cols.length,P.dots.length],[false,0,5]);assert(P.dots.every(d=>d.x<320*.5),'the whole field is at the left');assert.deepEqual(P.lanes.map(l=>[l.place,l.x<.2]),[['',true],['',true],['',true]])
   assert.equal(crowdText(P),'All 5 entries stand level at the start.')
 }
 // The text equivalent counts the same piles, and a pile says who of the tracked entries is in it.
 const L=trackLayout(model(24),{width:320,height:78})
 assert.equal(crowdText(L),'Of 5 entries, by wins behind: 3 are level on wins with first place, 1 is 1 behind, 1 is 2 behind.')
 assert.deepEqual(L.cols.map(columnSentence),['1 entry is 2 wins behind first. Three is among them.','1 entry is 1 win behind first.','3 entries are level on wins with first place. One and Two are among them.'])
 assert.equal(columnSentence({back:1,count:0,mine:[],open:false}),'Nobody is 1 win behind first.');assert.equal(columnSentence({back:6,count:131,mine:[],open:true}),'131 entries are 6 wins or more behind first.')
 assert.deepEqual(L.lanes.map(l=>[l.name,l.place,l.behind,l.none,l.flip]),[['One','tied 1st','first',false,true],['Two','tied 1st','first',false,true],['Three','5th','2 behind',true,false]])
 // A followed entry's dot is marked; first place stays gold whoever is followed.
 assert.deepEqual(trackLayout(model(24),{width:320,height:78,stars:new Set([1,0])}).dots.map(d=>d.kind),['lead','lead','star','field','mine'])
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
// The board and the race, drawn as shipped on a small stand-in for the page: enough of the DOM for their text, order, filters,
// presses and paint. As on a real page, a node that is taken out, or moved, loses the focus; a test may give the page its
// measures (doc.rect), a canvas (doc.ink) and a clock for its frames (doc.defaultView).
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
 const doc={createElement:tag=>new Node(doc,tag),querySelector:()=>null,documentElement:{style:{}},defaultView:{scrollBy(){},requestAnimationFrame:f=>f()},...setup}
 doc.root=new Node(doc,'main');const pane=new Node(doc,'section'),strip=new Node(doc,'aside'),home=new Node(doc,'div');doc.root.append(strip,pane,home)
 const draw=fieldBoard(pane,strip,'Group',home),[race,games,heading,tools,count,list]=pane.children,[input,filter]=tools.children,[lead,summary]=strip.children
 const one=(root,cls)=>root.all(cls)[0]
 return {draw,pane,strip,home,race,games,heading,input,filter,count,list,lead,summary,doc,mini:home.children[0],one,rows:()=>list.children.map(n=>n.children.map(c=>read(c.textContent))),show(i){filter.selectedIndex=i;filter.onchange()},find(text){input.value=text;input.oninput()},
   lanes:(root=race)=>root.all('rt-lane'),cols:()=>race.all('rt-col'),say:(root=race)=>read(one(root,'rt-say').textContent),cards:()=>games.all('rt-game')}
}
test('the board draws first place in one line, every row in plain words, the filters and what a press follows',()=>{
 const b=board(),names=()=>b.rows().map(r=>r[0]);b.draw(model(24))
 // The strip: who is first and what kind of picture it is, and nothing else. Everyone tied for first is counted.
 assert.deepEqual(b.strip.children.map(n=>n.tag),['button','div']);assert.deepEqual(b.lead.children.map(n=>read(n.textContent)),['2 tied for 1st at 2–0','Live']);assert.equal(b.strip.attrs['data-state'],'live')
 assert.equal(b.summary.textContent,'');assert.equal(b.count.textContent,'6 of 6 entries · 5 with picks · Tap one to follow it')
 // A row: place, name, record and distance, and under them one plain line. No shorthand is left.
 assert.deepEqual(b.rows().slice(0,4),[['1st  One · Group','2–0 · first','Can still finish first'],['1st  Two · Group','2–0 · first','Can still finish first'],
   ['3rd  field-001','2–0 · level on wins','Can still finish first'],['4th  field-002','1–1 · 1 behind','Cannot finish first']])
 assert.deepEqual(b.rows().slice(4),[['5th  Three · Group','0–2 · 2 behind','No picks'],['field-003','No picks','']],'an entry outside the ranking is its name alone')
 for(const text of [b.strip.textContent,...b.rows().flat()])assert.doesNotMatch(text,/\bTB\b|\bback\b|\boff\b|Finals|Pick \d|#\d/,text)
 const gold=()=>b.list.children.filter(n=>/\bfirst\b/.test(n.className)).map(n=>n.children[0].textContent.split('  ')[1].split(' ')[0])
 assert.deepEqual(gold(),['One','Two'],'gold is for first place alone');assert.equal(b.lead.className,'first')
 // 44 to 47: the same rows move, none is drawn again, and one entry leads.
 const nodes=new Set(b.list.children);b.draw(model(27))
 assert.deepEqual(b.lead.children.map(n=>read(n.textContent)),['1st: Two, 2–0','Live']);assert.deepEqual(names().slice(0,3),['1st  Two · Group','2nd  One · Group','3rd  field-001'])
 assert(b.list.children.every(n=>nodes.has(n)));assert.deepEqual(gold(),['Two'])
 // The filters and the search.
 assert.deepEqual(b.filter.children.map(o=>o.textContent),['All entries','Following','Group','Leaders'],'everyone first, then by name');
 b.show(2);assert.deepEqual(names(),['1st  Two · Group','2nd  One · Group','5th  Three · Group']);b.show(3);assert.deepEqual(names(),['1st  Two · Group'],'Leaders is first place alone')
 b.show(1);assert.deepEqual(names(),[]);b.show(0);b.find('FIELD-00');assert.deepEqual(names(),['3rd  field-001','4th  field-002','field-003']);b.find('')
 // A press follows any entry, its own or not: the strip names it, its row says it in full, and the race explains it; pressing again lets it go.
 const pressed=()=>b.list.children.filter(n=>n.attrs['aria-pressed']==='true').map(n=>n.children[0].textContent)
 b.list.children[2].onclick();assert.deepEqual(pressed(),['3rd  field-001 ★']);assert.equal(b.summary.textContent,'Following field-001: 3rd, level on wins')
 const full='field-001 is 3rd of 5 at 2–0, level on wins with first. Tiebreak guess 60, 13 points off, 13 more than first place. In final games only: 1–0. Can still finish first.'
 assert.equal(b.rows()[2][2],full);assert.equal(b.say(),full)
 b.show(1);assert.deepEqual(names(),['3rd  field-001 ★']);b.draw(model(24));assert.deepEqual(pressed(),['3rd  field-001 ★'],'kept when scores change')
 b.list.children[0].onclick();assert.deepEqual([names(),b.summary.textContent,b.say()],[[],'','2 entries are tied for 1st at 2–0, One and Two among them.']);b.show(0)
 // First place is a button from any view: every leader, with the search cleared, and the list brought into sight.
 b.find('field');b.lead.onclick();assert.deepEqual([names(),b.input.value,b.filter.selectedIndex,b.heading.shown],[['1st  One · Group','1st  Two · Group'],'',3,true])
 // Old scores and a hold are said in the word beside the line; with nobody ahead the line says so and stays where it is.
 b.draw(model(24,{delayed:true}));assert.deepEqual([b.lead.children[1].textContent,b.strip.attrs['data-state']],['Delayed','delayed'])
 b.draw(model(24,{hold:'game on hold'}));assert.equal(b.lead.children[1].textContent,'On hold')
 b.draw(fieldRace({key:'k',entries:small,designated:1,games:[{},{home:20,away:20,live:true}]}));assert.deepEqual([b.lead.hidden,b.lead.children.map(n=>read(n.textContent)),b.lead.className],[false,['Under way and level: nobody leads yet','Live'],''])
 b.draw(fieldRace({key:'k',entries:small,designated:1,games:[{},{}]}));assert.deepEqual([b.lead.hidden,b.lead.children.map(n=>read(n.textContent))],[false,['No scores yet','Not started']],'one line before the first score too')
 // Another week starts clean, and no week hides the board, the strip and the race on Home.
 b.draw(model(24));b.show(0);b.list.children[1].onclick();assert.equal(pressed().length,1);b.draw(model(24,{key:'other'}));assert.deepEqual([pressed(),b.filter.selectedIndex,b.summary.textContent],[[],0,''])
 assert.deepEqual([b.pane.hidden,b.strip.hidden,b.home.hidden],[false,false,false]);b.draw(null);assert.deepEqual([b.pane.hidden,b.strip.hidden,b.home.hidden,names()],[true,true,true,[]])
})
test('the race is drawn first: lanes by name, piles to press, a sentence for what was pressed, and the same race small on Home',()=>{
 const b=board();b.draw(model(24))
 assert.deepEqual(b.pane.children.map(n=>n.className||n.tag),['rt','rt-games','h2','ff-tools','ff-count','ff-list'],'the race, the games, then every entry');assert.equal(b.heading.textContent,'Every entry')
 assert.deepEqual([b.one(b.race,'rt-state').textContent,b.one(b.race,'rt-size').textContent,b.race.attrs['data-state']],['Live','5 entries','live'])
 assert.deepEqual([b.one(b.race,'rt-first').textContent,b.one(b.race,'rt-first').className],['2 tied · 2–0 1st','rt-first is-led'])
 // A lane is a real button with the entry's name, its place in words and where it stands; the lanes keep their order.
 // Each plate is centred on its column and held on the track by half of its own width, counted from its letters: ONE is 40px
 // wide (1.08 of the size in letters and 3 spaces of .04 at 20px are 24, the padding 14, and 2 to spare), TWO 43, THREE 55.
 const lane=n=>[n.tag,n.attrs['aria-label'],n.className,n.all('rt-spot')[0].style.left,n.attrs['aria-pressed']]
 assert.deepEqual(b.lanes().map(lane),[['button','One, tied 1st','rt-lane is-first is-flip','clamp(1em,83.33%,calc(100% - 1em))','false'],['button','Two, tied 1st','rt-lane is-first is-flip','clamp(1.075em,83.33%,calc(100% - 1.075em))','false'],
   ['button','Three, no picks','rt-lane is-none','clamp(1.375em,16.67%,calc(100% - 1.375em))','false']])
 assert.deepEqual(b.lanes().map(n=>n.all('rt-tag')[0].children[0].style.maxWidth),['2em','2.15em','2.75em'],'and no plate is ever wider than the width it is held by')
 assert.deepEqual(b.lanes().map(n=>n.all('rt-tag')[0].textContent),['One tied 1st ','Two tied 1st ','Three no picks '])
 // A pile is a button as wide as its column that says who is in it.
 assert.deepEqual(b.cols().map(n=>[n.tag,n.textContent,n.attrs['aria-label'],n.style.left,n.style.width]),[['button','2','2 behind: 1 entry is 2 wins behind first. Three is among them.','0%','33.33%'],
   ['button','1','1 behind: 1 entry is 1 win behind first.','33.33%','33.33%'],['button','0','0 behind: 3 entries are level on wins with first place. One and Two are among them.','66.67%','33.33%']])
 assert.equal(b.one(b.race,'rt-finish').style.left,'66.67%','the finish is the last column')
 // Under the picture: who is first; what kind of picture this is, in words; and the dots counted, for whoever cannot see them.
 assert.equal(b.say(),'2 entries are tied for 1st at 2–0, One and Two among them.')
 assert.match(b.one(b.race,'rt-note').textContent,/^Live projection: a game in progress counts as it stands now\. Not official until every game is final\. Tiebreak game total so far: 44\.$/)
 assert.equal(b.one(b.race,'rt-axis').textContent,'Wins behind first place. Each dot is one entry.')
 assert.deepEqual(b.race.all('pc-sr').map(n=>n.textContent),['Of 5 entries, by wins behind: 3 are level on wins with first place, 1 is 1 behind, 1 is 2 behind. 1 entry without picks is not on the track.',''])
 // Pressing a lane says that entry in one plain sentence; pressing it again, or a pile, lets it go.
 b.lanes()[1].onclick();assert.equal(b.say(),'Two is tied for 1st with 1 other at 2–0. Tiebreak guess 47, 3 points off. In final games only: 1–0. Can still finish first.');assert.deepEqual(b.lanes().map(n=>n.attrs['aria-pressed']),['false','true','false'])
 b.cols()[0].onclick();assert.equal(b.say(),'1 entry is 2 wins behind first. Three is among them.');assert.deepEqual([b.lanes().map(n=>n.attrs['aria-pressed']),b.cols().map(n=>n.attrs['aria-pressed'])],[['false','false','false'],['true','false','false']])
 b.cols()[0].onclick();assert.equal(b.say(),'2 entries are tied for 1st at 2–0, One and Two among them.');assert.deepEqual(b.cols().map(n=>n.attrs['aria-pressed']),['false','false','false'])
 // Home: the same race, small. Nothing in it is pressed on its own; one control opens the full one, and so does the picture.
 assert.equal(b.mini.className,'rt rt-mini');assert.deepEqual(b.lanes(b.mini).map(n=>[n.tag,n.all('rt-tag')[0].textContent,n.all('rt-spot')[0].style.left]),[['div','One tied 1st ','clamp(0.9444em,83.33%,calc(100% - 0.9444em))'],['div','Two tied 1st ','clamp(1em,83.33%,calc(100% - 1em))'],['div','Three no picks ','clamp(1.3056em,16.67%,calc(100% - 1.3056em))']])
 assert.equal(b.say(b.mini),b.say());assert.equal(b.mini.all('rt-col').length,0)
 const open=b.one(b.mini,'rt-open');assert.deepEqual([open.tag,open.textContent,open.attrs['data-view-target'],open.parentNode.className],['button','Open the race','standings','rt-head'])
 let opened=0;open.click=()=>opened++;b.mini.onclick({target:b.lanes(b.mini)[0]});b.mini.onclick({target:open});assert.equal(opened,1,'a press on the picture is one press on the control, and the control is not pressed twice')
 // Before the first score the lanes stand at the start and no pile is offered; nothing claims a place.
 b.draw(fieldRace({key:'k',entries:small,designated:1,games:[{},{}]}))
 assert.deepEqual([b.cols().length,b.one(b.race,'rt-first').textContent,b.one(b.race,'rt-first').className,b.one(b.race,'rt-axis').textContent],[0,'First place: open 1st','rt-first','Nobody has moved yet. Each dot is one entry.'])
 assert.deepEqual(b.lanes().map(n=>[n.attrs['aria-label'],n.all('rt-spot')[0].style.left]),[['One, at the start','clamp(1em,7.14%,calc(100% - 1em))'],['Two, at the start','clamp(1.075em,7.14%,calc(100% - 1.075em))'],['Three, no picks','clamp(1.375em,7.14%,calc(100% - 1.375em))']])
 assert.equal(b.say(),'No game has started, so everyone is level.');assert.equal(b.one(b.race,'rt-note').textContent,'No game has started.')
})
test('under the race the open games are cards, redrawn only when they change, with what each result leaves the tracked entries',()=>{
 const b=board(),input=week(24),extra={games:input.games,whatIf:ifOf(input)};let asked=0
 const counted={...extra,whatIf:(i,side)=>{asked++;return extra.whatIf(i,side)}}
 b.draw(fieldRace(input),undefined,counted)
 assert.deepEqual([b.games.hidden,b.games.children[0].textContent,b.games.children[1].textContent],[false,'What can still change it','Each line takes one game going one way, with every other game as it stands now.'])
 const [card]=b.cards();assert.equal(b.cards().length,1,'the final is not a card');assert.equal(card.attrs['aria-label'],'CCC at DDD, live, 20 to 24, 3rd 9:12');assert.equal(card.className,'rt-game is-live')
 assert.deepEqual(card.all('rt-game-head')[0].children.map(n=>n.textContent),['CCC','20','3rd 9:12 Live','24','DDD'])
 assert.deepEqual(card.all('rt-need')[0].children.map(n=>n.children.map(c=>c.textContent)),[['Need CCC','Nobody'],['Need DDD','One · Two']])
 // What each result leaves them: set out under the two teams, and said once as a sentence where the layout cannot be seen.
 const rows=card.all('rt-if')[0].children.map(p=>p.children.map(c=>[c.textContent,c.attrs['aria-hidden']??c.className]))
 // By hand: both need DDD, and so does the field entry level with them, so all three stay level whichever team wins.
 // Each tracked entry has a row of its own, in the order of the lanes, though the game treats the two alike.
 assert.deepEqual(rows,[[['If CCC wins','true'],['','true'],['If DDD wins','true']],[['tied for 1st','true'],['One','true'],['tied for 1st','true'],['One: tied for 1st either way.','pc-sr']],[['tied for 1st','true'],['Two','true'],['tied for 1st','true'],['Two: tied for 1st either way.','pc-sr']]])
 assert.deepEqual(card.all('rt-if')[0].children.slice(1).map(p=>p.className),['rt-on-home','rt-on-home'],'the result they need is marked, and said in the line above')
 assert.deepEqual(card.all('rt-game-note').map(n=>n.textContent),['This is the tiebreak game: its total score settles ties.']);assert.equal(b.one(b.games,'rt-more').hidden,true)
 // The same scores again: nothing is asked again and no card is made again. A clock that moved redraws the card and asks nothing.
 const was=asked;b.draw(fieldRace(input),undefined,counted);assert.equal(asked,was,'nothing is projected twice for the same race');assert(b.cards()[0]===card,'and the card on the page is the one already there')
 const later={...counted,games:input.games.map(g=>g.live?{...g,clock:'3rd 8:50'}:g)};b.draw(fieldRace(input),undefined,later);assert.equal(asked,was);assert.equal(b.cards()[0].attrs['aria-label'],'CCC at DDD, live, 20 to 24, 3rd 8:50')
 // A score that changes the race is asked afresh.
 const next=week(27);b.draw(fieldRace(next),undefined,{games:next.games,whatIf:(i,side)=>{asked++;return ifOf(next)(i,side)}});assert(asked>was)
 // No projection handed over (old scores, a hold): the card stays, without the lines, and the note says why.
 b.draw(model(24,{delayed:true}),undefined,{games:input.games,whatIf:null});assert.deepEqual([b.cards().length,b.cards()[0].all('rt-if').length,b.games.children[1].textContent],[1,0,'What each result would do is not said while scores are delayed.'])
 // Nothing handed over at all, as on a page that only has the model: no games block.
 b.draw(model(24));assert.equal(b.games.hidden,true)
 // Before the first game the block is the games the tracked entries disagree on, and both pictures say when the first one starts.
 const soon=[{teams:['AAA','BBB'],kickoff:'2026-12-08T01:15:00Z'},{teams:['CCC','DDD'],kickoff:'2026-12-04T17:00:00Z',tiebreak:true}],apart=small.map(e=>e.id===3?{...e,picks:['away','home']}:e)
 b.draw(fieldRace({key:'k',entries:apart,designated:1,games:soon}),undefined,{games:soon,whatIf:ifOf({entries:apart,designated:1,games:soon})})
 assert.deepEqual([b.games.children[0].textContent,b.games.children[1].textContent,b.cards().map(c=>c.all('rt-game-head')[0].children[0].textContent)],['Where your entries disagree','The picks agree on the other 1 game.',['AAA']])
 assert.match(b.say(),/^Everyone is level\. First game: \w{3} \d{1,2}:00 [AP]M\.$/,'the earlier kickoff, whichever game is listed first, in this device\'s own time');assert.equal(b.say(b.mini),b.say());assert.equal(b.cards()[0].all('rt-if').length,0,'and nothing is projected')
})
test('dots and plates move only when the race changed, somebody can see it and motion is welcome; a refresh that changes nothing paints nothing',()=>{
 // A canvas that keeps what was painted (the race's box is 78px high, the small one's on Home 40px), a clock for the frames,
 // and the device's wish for stillness.
 const setup=(calm=false)=>{
   const race=[],mini=[],heard={},watched=[];let frames=[],arcs=null,time=0,ids=0
   const ink={setTransform(){},clearRect(x,y,w,h){arcs=[];(h===78?race:mini).push(arcs)},beginPath(){},moveTo(){},fill(){},arc(x,y){arcs.push([Math.round(x*10)/10,y])}}
   const b=board({ink,hidden:false,addEventListener(name,f){(heard[name]||=[]).push(f)},defaultView:{scrollBy(){},performance:{now:()=>time},requestAnimationFrame:f=>{frames.push([++ids,f]);return ids},cancelAnimationFrame(id){frames=frames.filter(([n])=>n!==id)},matchMedia:query=>({matches:calm&&/reduce/.test(query)}),ResizeObserver:class{constructor(f){watched.push(f)}observe(){}}}})
   return {b,race,mini,resized(){for(const f of watched)f()},hide(){b.doc.hidden=true;for(const f of heard.visibilitychange||[])f()},get frames(){return frames.length},get paints(){return [race.length,mini.length]},run(ms){time=ms;const due=frames;frames=[];for(const [,f] of due)f(ms)}}
 }
 const spots=(m,height=78)=>trackLayout(m,{width:320,height}).dots.map(d=>[Math.round(d.x*10)/10,d.y]).sort(),sorted=p=>[...p].sort()
 // The first picture arrives in place: painted once on each canvas, with nothing to come from and so no frame asked for.
 const glide=s=>[s.b.race.attrs['data-glide'],s.b.mini.attrs['data-glide']]
 let s=setup();s.b.draw(model(24));assert.deepEqual([s.paints,s.frames,glide(s)],[[1,1],0,['off','off']],'the race and the small one on Home, with no plate set to glide');assert.deepEqual([sorted(s.race[0]),sorted(s.mini[0])],[spots(model(24)),spots(model(24),40)])
 // The same scores again, as every 20 seconds: no paint, no frame, no arrow, nothing announced.
 s.b.draw(model(24));s.b.draw(model(24));assert.deepEqual([s.paints,s.frames,glide(s)],[[1,1],0,['off','off']]);assert.equal(s.b.race.all('pc-sr')[1].textContent,'')
 // 44 to 47: One loses first place. The dots start where they were and end where they belong, over frames; the plates say who moved.
 s.b.draw(model(27));assert.equal(s.frames,2,'one run of frames for each canvas');assert.deepEqual(glide(s),['on','on'],'and the plates glide with the dots');s.run(0)
 assert.deepEqual(sorted(s.race.at(-1)),spots(model(24)),'the first frame is the old picture');s.run(300);assert.equal(s.frames,2,'still moving')
 const half=sorted(s.race.at(-1));assert.notDeepEqual(half,spots(model(24)));assert.notDeepEqual(half,spots(model(27)),'half way, the dots that change places are between them');s.run(600)
 assert.deepEqual([sorted(s.race.at(-1)),sorted(s.mini.at(-1)),s.frames],[spots(model(27)),spots(model(27),40),0],'the last frame is the new picture, and then it stops')
 const tag=n=>n.all('rt-tag')[0].textContent
 assert.deepEqual(s.b.lanes().map(tag),['One 2nd down 1','Two 1st ','Three no picks '],'how many places, in words beside the place; Two is still first');assert.deepEqual(s.b.lanes().map(n=>n.attrs['aria-label']),['One, 2nd, down 1 place, level on wins','Two, 1st','Three, no picks'],'and the same in the lane\'s own name for whoever cannot see it');assert.equal(s.b.race.all('pc-sr')[1].textContent,'One is now 2nd, level on wins.')
 assert.deepEqual(s.b.lanes(s.b.mini).map(tag),['One 2nd down 1','Two 1st ','Three no picks ']);assert.equal(s.b.mini.all('pc-sr')[1].textContent,'','Home does not announce it a second time')
 // The next refresh changes nothing: the mark goes, the announcement is not made again, and nothing is painted.
 const painted=s.paints;s.b.draw(model(27));assert.deepEqual([s.b.lanes().map(tag),s.paints,s.frames,s.b.race.all('pc-sr')[1].textContent],[['One 2nd ','Two 1st ','Three no picks '],painted,0,'One is now 2nd, level on wins.']);assert.equal(s.b.lanes()[0].attrs['aria-label'],'One, 2nd, level on wins')
 // And back: up.
 s.b.draw(model(24));s.run(590);assert.equal(s.frames,2,'a frame timed before the start is the start, not a step back');s.run(1200);assert.equal(s.frames,0);assert.deepEqual(s.b.lanes().map(tag),['One tied 1st up 1','Two tied 1st ','Three no picks ']);assert.equal(s.b.lanes()[0].attrs['aria-label'],'One, tied 1st, up 1 place');assert.equal(s.b.race.all('pc-sr')[1].textContent,'One is now tied 1st.')
 // A tracked entry that only changes places among entries the same distance behind is seen to move and is not read out.
 const trio=[['Lead',45,false],['Mine',41,true],['Far',50,false]].map(([name,guess,mine],id)=>({id,name,guess,mine,picks:['home']})),at=home=>fieldRace({key:'t',entries:trio,designated:0,games:[{home,away:20,live:true}]})
 const q=setup();q.b.draw(at(24));q.b.draw(at(27));assert.deepEqual([q.b.lanes().map(tag),q.b.race.all('pc-sr')[1].textContent],[['Mine 3rd down 1'],''],'second to third, level on wins before and after')
 // A press redraws the marks at once and moves nothing.
 const before=s.paints;s.b.list.children[2].onclick();assert.deepEqual([s.paints,s.frames,glide(s)],[[before[0]+1,before[1]],0,['off','off']],'the followed dot is marked on the race, in one paint, and Home is left alone')
 // Where the device asks for stillness the new picture is simply there.
 s=setup(true);s.b.draw(model(24));s.b.draw(model(27));assert.deepEqual([s.paints,s.frames],[[2,2],0]);assert.deepEqual(sorted(s.race.at(-1)),spots(model(27)))
 // And so it is on a page nobody is looking at.
 s=setup();s.b.draw(model(24));s.b.doc.hidden=true;s.b.draw(model(27));assert.deepEqual([s.paints,s.frames],[[2,2],0]);assert.deepEqual(sorted(s.race.at(-1)),spots(model(27)))
 // A page that goes out of sight while the dots are moving stops them at once, where they belong.
 s=setup();s.b.draw(model(24));s.b.draw(model(27));s.run(0);assert.equal(s.frames,2);s.hide();assert.deepEqual([s.frames,sorted(s.race.at(-1))],[0,spots(model(27))])
 // On another tab of the app a picture has no box: nothing is painted there and nothing moves, whatever the scores do. When its
 // tab is opened it is painted once, as it now stands, for the box it has.
 s=setup();const [big,small2]=[s.b.race.tags('canvas')[0],s.b.mini.tags('canvas')[0]];Object.assign(big,{clientWidth:320,clientHeight:78});Object.assign(small2,{clientWidth:0,clientHeight:0})
 s.b.draw(model(24));s.b.draw(model(27));assert.deepEqual([s.paints,s.frames,glide(s)],[[1,0],1,['on','off']],'Standings is showing: only the race is painted and only it moves');s.run(0);s.run(600)
 Object.assign(big,{clientWidth:0,clientHeight:0});Object.assign(small2,{clientWidth:320,clientHeight:40});const seen=s.paints;s.resized()
 assert.deepEqual([s.paints,s.frames,sorted(s.mini.at(-1))],[[seen[0],1],0,spots(model(27),40)],'Home is opened: the picture it was owed, in one paint, though its box is the size it was laid out for')
 assert.deepEqual(glide(s)[1],'off','laid out for its box without a glide');s.resized();assert.deepEqual(s.paints,[seen[0],1],'and nothing more while nothing changes')
 Object.assign(small2,{clientWidth:398});s.resized();assert.deepEqual([s.paints,sorted(s.mini.at(-1))],[[seen[0],2],trackLayout(model(27),{width:398,height:40}).dots.map(d=>[Math.round(d.x*10)/10,d.y]).sort()],'a wider box is laid out again, without motion')
 s.b.draw(model(24));assert.deepEqual([s.paints[0],s.frames,glide(s)],[seen[0],1,['off','on']],'and now only Home moves')
 // Turned on its side in the middle of that: the picture is laid out for the new width at once, and the glide is over.
 Object.assign(small2,{clientWidth:700});s.resized();assert.deepEqual([s.frames,glide(s)[1],sorted(s.mini.at(-1))],[0,'off',trackLayout(model(24),{width:700,height:40}).dots.map(d=>[Math.round(d.x*10)/10,d.y]).sort()])
 // Another week is another picture: it is not flown in from the last one's places.
 s=setup();s.b.draw(model(24));s.b.draw(model(27,{key:'next'}));assert.deepEqual([s.paints,s.frames,glide(s)],[[2,2],0,['off','off']])
 // Without a canvas (it is decoration) everything that is read is still drawn.
 const plain=board();plain.draw(model(24));plain.draw(model(27));assert.deepEqual(plain.lanes().map(tag),['One 2nd down 1','Two 1st ','Three no picks '])
})
test('a lead change leaves the page where it is, and holds only a focused row that is in sight',()=>{
 // A 600px screen: the strip covers its top 80px and the tabs its bottom 60px. The rows are 60px apart from 200px down the page.
 const field=Array.from({length:12},(_,id)=>({id,name:'entry-'+id,guess:40+2*id,mine:false,picks:['home']}))
 const b=board(),calls=[],tabs=new Node(b.doc,'nav'),none={top:0,left:0,width:0,height:0};let at=0,home=24,shown=true
 const top=n=>200+60*b.list.children.indexOf(n)-at
 b.doc.rect=n=>shown&&n.parentNode===b.list?{top:top(n),left:0,width:320,height:60}:none
 b.doc.elementFromPoint=(x,y)=>!shown?b.doc.root:y<0||y>=600?null:y<80?b.lead:y>=540?tabs:b.list.children.find(n=>top(n)<=y&&y<top(n)+60)?.children[0]??b.pane
 b.doc.defaultView.scrollBy=(...how)=>{calls.push(how);at+=how[0].top}
 // 44 to 62 and back: whoever was first is tenth, the last is first, and the sixth is seventh.
 const change=()=>{calls.length=0;b.draw(fieldRace({key:'k',entries:field,designated:0,games:[{home:home=66-home,away:20,live:true}]}))}
 const still=(node,text)=>{const y=at;change();assert.deepEqual([calls,at,b.doc.activeElement===node],[[],y,true],text)}
 home=42;change();const [first,,,,,sixth]=b.list.children,last=b.list.children[11],place=n=>b.list.children.indexOf(n)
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
 at=540;sixth.focus();assert.equal(top(sixth),20);still(sixth,'under the strip');at=340;last.focus();assert.equal(top(last),520);still(last,'under the tabs')
 shown=false;still(last,'on a hidden view');assert.equal(place(last),11)
})
test('a row that was pressed is held like a focused one where a press gives no focus, as in Safari, until something else is pressed or focused',()=>{
 // The same screen and the same week as above. A press reaches the page as a click on the row and leaves the focus where it was.
 const field=Array.from({length:12},(_,id)=>({id,name:'entry-'+id,guess:40+2*id,mine:false,picks:['home']}))
 const heard={},b=board({addEventListener(name,f,how){heard[name]=[f,how]}}),calls=[],tabs=new Node(b.doc,'nav'),none={top:0,left:0,width:0,height:0};let at=0,home=42
 const top=n=>200+60*b.list.children.indexOf(n)-at
 b.doc.rect=n=>n.parentNode===b.list?{top:top(n),left:0,width:320,height:60}:none
 b.doc.elementFromPoint=(x,y)=>y<0||y>=600?null:y<80?b.lead:y>=540?tabs:b.list.children.find(n=>top(n)<=y&&y<top(n)+60)?.children[0]??b.pane
 b.doc.defaultView.scrollBy=(...how)=>{calls.push(how);at+=how[0].top}
 const change=()=>{calls.length=0;b.draw(fieldRace({key:'k',entries:field,designated:0,games:[{home:home=66-home,away:20,live:true}]}))}
 // What is under the finger is a piece of the row; closest() is the page's own way up from it.
 const click=row=>{heard.click[0]({target:{closest:cls=>cls==='.ff-row'?row:null}});row?.onclick?.()}
 change();const [first]=b.list.children;assert.equal(heard.click[1],true,'heard before the row redraws the list');b.doc.activeElement=b.doc.root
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
 const show=(g,extra)=>{const b=board();b.draw(fieldRace({key:'k',entries:apart,designated:1,games:g,stamp:iso(0),...extra}),undefined,{games:g,whatIf:null});return b}
 const said=b=>[b.lead.children[0].textContent,b.one(b.race,'rt-state').textContent,b.say(),b.one(b.race,'rt-note').textContent,b.one(b.mini,'rt-axis').textContent,b.one(b.race,'rt-first').children.map(n=>n.textContent).find(Boolean)]
 const none=/\bstarted\b|No scores yet|level|First game|at the start|moved yet/
 // The rulings cannot be read while games are being played (run 4, 30 December 2026: "No scores yet", "No game has started").
 let b=show(games(off,off),{delayed:true,hold:'rulings unavailable'})
 assert.deepEqual(said(b),['Waiting for the rulings','Waiting','Nobody has a place until the pool’s rulings can be read.','Nothing is counted yet. The pool’s rulings cannot be read right now.','The pool’s rulings cannot be read right now.','First place: not known yet'])
 assert.deepEqual(b.lanes().map(n=>n.attrs['aria-label']),['One, no place yet','Two, no place yet','Three, no picks']);b.lanes()[0].onclick();assert.equal(b.say(),'One has no place yet: no game has counted. Tiebreak guess 41.');assert.doesNotMatch(b.race.textContent+b.mini.textContent+b.strip.textContent,none)
 assert.deepEqual(b.cards().map(c=>c.all('rt-game-head')[0].textContent),['AAA  On hold Not counted  BBB'])
 // The scores cannot be read on opening: nothing is known of any game, and the time is that of the last good answer.
 b=show(games(),{delayed:true,known:false})
 assert.deepEqual(said(b),['Waiting for the scores','Waiting','Nobody has a place until the scores can be read.','Nothing is counted yet. The scores cannot be read right now.','No places yet. Each dot is one entry.','First place: not known yet'])
 assert.match(b.one(b.race,'rt-check').textContent,/^Last checked /);assert.doesNotMatch(b.pane.textContent+b.mini.textContent+b.strip.textContent,none);assert(b.cards().length&&b.cards().every(c=>/Waiting/.test(c.textContent)),'a game whose kickoff is not known is not said not to have started')
 // Neither can be read: both are said. The only game begun is on hold: nothing has counted, and the hold says why.
 b=show(games({hold:true},{hold:true}),{delayed:true,known:false,hold:'rulings unavailable'});assert.equal(b.one(b.race,'rt-note').textContent,'Nothing is counted yet. The scores cannot be read right now. The pool’s rulings cannot be read right now.');assert.match(b.one(b.race,'rt-check').textContent,/^Last checked /)
 b=show(games(off,{kickoff:soon}),{hold:'game on hold'});assert.deepEqual(said(b),['Nothing counts yet','Waiting','Nothing has counted yet, so nobody has a place.','Nothing is counted yet. A game is on hold and counts for nobody.','A game is on hold and counts for nobody.','Nobody leads yet']);assert.match(b.one(b.race,'rt-check').textContent,/^Checked /)
 // Before the first kickoff nothing has changed, with the rulings read or not.
 b=show(games({kickoff:soon},{kickoff:soon}),{});assert.deepEqual(said(b).slice(0,2),['No scores yet','Not started']);assert.match(b.say(),/^Everyone is level\. First game: /)
 b=show(games({kickoff:soon,hold:true},{kickoff:soon,hold:true}),{delayed:true,hold:'rulings unavailable'});assert.deepEqual([said(b)[1],said(b)[3]],['Not started','No game has started. The pool’s rulings cannot be read right now.'])
 // There is nothing to show round while nothing counts, so the tour waits with the rest.
 assert.deepEqual(tourStops(fieldRace({key:'k',entries:apart,designated:1,games:games(off,off),delayed:true,hold:'rulings unavailable'}),{games:games(off,off)}),[])
})
test('whoever says what they see can press it: a lane and a pile are named with the words on them, first and in order',()=>{
 const b=board({createTextNode:text=>{const n=new Node(b?.doc??{},'#text');n.own=text;return n}}),bare=text=>read(text).toLowerCase().replace(/[^\p{L}\p{N} ]/gu,'').replace(/\s+/g,' ').trim()
 b.draw(model(24));b.draw(model(27))
 // All that can be seen, the mark of a move as well ("down 1"): the name begins with those words, together and in that order, and
 // each is a word of its own in the page (a checker reads "2nd" and "down" without a space as one). It once said the distance
 // between the place and the move (run 5, 30 December 2026: label-content-name-mismatch on all four lanes).
 const seen=n=>n.children.length?n.children.map(seen).join(''):n.textContent
 for(const n of [...b.lanes(),...b.lanes(b.mini)].filter(n=>n.attrs['aria-label']))assert(bare(n.attrs['aria-label']).startsWith(bare(seen(n.all('rt-tag')[0]))),n.attrs['aria-label']+' / '+seen(n))
 // Home's lanes have no name of their own: what they say is read as it stands, without the mark, which is said once when it happens.
 for(const root of [b.race,b.mini])assert.deepEqual(b.lanes(root).map(n=>n.tags('em').map(m=>m.attrs['aria-hidden'])),[['true'],['true'],['true']])
 for(const n of b.cols())assert(n.attrs['aria-label'].startsWith(n.children[0].textContent+' behind: '),n.attrs['aria-label'])
 assert.equal(b.lanes()[0].attrs['aria-label'],'One, 2nd, down 1 place, level on wins');assert.equal(bare(seen(b.lanes()[0].all('rt-tag')[0])),'one 2nd down 1')
 b.draw(model(24));assert.equal(b.lanes()[0].attrs['aria-label'],'One, tied 1st, up 1 place');assert(bare(b.lanes()[0].attrs['aria-label']).startsWith(bare(seen(b.lanes()[0].all('rt-tag')[0]))))
})
// ---- The race in motion (field-track.js): what one score check changed, told once and in order, and what runs between checks.
// Two tracked entries on either side of the game being played, which is the tiebreak game: Ann needs DDD and Bo needs CCC.
// By hand, at CCC 20, DDD 24: Ann 2–0 and 1st, field-001 2nd, Bo 1–1 and 3rd, one win behind. At CCC 27, DDD 24: Bo 2–0 and 1st,
// field-003 2nd, field-001 3rd, Ann 1–1 and 4th, one win behind, field-002 0–2. First place passes from Ann to Bo.
const iso=sec=>new Date(Date.UTC(2026,11,7,1,0,sec)).toISOString()
const pair=[['Ann',41,true,'home'],['Bo',47,true,'away'],['field-001',60,false,'home'],['field-002',50,false,'home'],['field-003',30,false,'away']].map(([name,guess,mine,side],id)=>({id,name,guess,mine,picks:[id===3?'away':'home',side]}))
const duel=(away,home,sec,o={},game={})=>{const input={key:'d',entries:pair,designated:1,losses:true,stamp:sec==null?undefined:iso(sec),games:[{teams:['AAA','BBB'],home:3,away:0,final:true},{teams:['CCC','DDD'],home,away,live:true,clock:'3rd 9:12',tiebreak:true,...game}],...o};return{model:fieldRace(input),games:input.games}}
test('a play is told only between two current pictures one check apart, from what the numbers show; anything else is the new picture and no story',()=>{
 assert.equal(CHECK,10000);assert.equal(NEAR,30000)
 const was=duel(20,24,0),story=(a,b)=>{const t=raceStory(a,b);return t&&[t.kind,t.said,t.passed]}
 // CCC 20 to 27: the game, who scored (CCC's number rose, DDD's did not), and first place passing.
 const told=raceStory(was,duel(27,24,20))
 assert.deepEqual(told,{kind:'play',games:[{away:'CCC',home:'DDD',to:[27,24],from:[20,24],up:[7,0],clock:'3rd 9:12',what:'score'}],said:'CCC scored: CCC 27, DDD 24.',passed:true})
 assert.deepEqual(storyLines(told),[{cls:'rt-line',parts:[['b','CCC','is-up'],['s','20'],['em','27'],['i','·'],['b','DDD',''],['span','24']]},{cls:'rt-cap',parts:[['span','CCC scored · 3rd 9:12']]}])
 // The side ahead scores again: a play, and first place stays where it is.
 assert.deepEqual(story(was,duel(20,27,20)),['play','DDD scored: CCC 20, DDD 27.',false])
 // Both numbers rose inside one check: both scored, and nobody is said to have scored last.
 assert.deepEqual(story(was,duel(23,27,20)),['play','Both scored: CCC 23, DDD 27.',false])
 // The game ends as it stood, or on a last score; a game that starts is under way and nobody "scored".
 assert.deepEqual(story(was,duel(20,24,20,{},{live:false,final:true})),['play','Final: CCC 20, DDD 24.',false]);assert.deepEqual(story(was,duel(27,24,20,{},{live:false,final:true})),['play','CCC scored, and it is final: CCC 27, DDD 24.',true])
 const early=duel(null,null,0,{},{live:false}),begun=raceStory(early,duel(0,0,20))
 assert.deepEqual([begun.kind,begun.said,begun.games[0].from,storyLines(begun)[1].parts[0][1]],['play','Under way: CCC 0, DDD 0.',null,'Under way'])
 assert.deepEqual(story(early,duel(7,0,20)),['play','Under way: CCC 7, DDD 0.',true],'a game first seen with a score is under way: what it stood at before is not known, so nobody "scored"')
 // A check that changed nothing; a first arrival; another week.
 assert.deepEqual(story(was,duel(20,24,20)),['same','',false]);assert.equal(raceStory(null,was),null);assert.equal(raceStory({model:null,games:null},was),null);assert.equal(raceStory(was,duel(27,24,20,{key:'next'})),null)
 // Not a play, whatever the numbers did: more than a check and a half since the last picture, no time on either, time going back,
 for(const next of [duel(27,24,31),duel(27,24,null),duel(27,24,0),duel(27,24,-20)])assert.deepEqual(story(was,next),['plain','',true],next.model.stamp)
 assert.deepEqual(story(duel(20,24,null),duel(27,24,20)),['plain','',true]);assert.deepEqual(story(was,duel(27,24,30)),['play','CCC scored: CCC 27, DDD 24.',true],'thirty seconds is still one check')
 // old scores on either side, a hold that came or went, a week that is over and recorded, or games that were not handed over.
 for(const [a,b] of [[duel(20,24,0,{delayed:true}),duel(27,24,20)],[was,duel(27,24,20,{delayed:true})],[was,duel(27,24,20,{hold:'game on hold'})],[duel(20,24,0,{hold:'ruling under review'}),duel(27,24,20)],
   [was,duel(27,24,20,{recorded:true},{live:false,final:true})],[{...was,games:null},duel(27,24,20)],[was,{...duel(27,24,20),games:null}]])assert.deepEqual(story(a,b),['plain','',true])
 // A score that goes down is a correction and is said as one, with no "scored"; so is any change to a game that was over.
 const fixed=raceStory(duel(27,24,0),duel(20,24,20));assert.deepEqual([fixed.kind,fixed.said,fixed.games[0].what,storyLines(fixed)[1].parts[0][1]],['plain','Score corrected: CCC 20, DDD 24.','fix','Score corrected, was 27–24'])
 assert.deepEqual(story(duel(27,24,0),duel(24,27,20)),['plain','Score corrected: CCC 24, DDD 27.',true],'one number down and one up is a correction, not a score')
 const over=duel(20,24,0,{},{live:false,final:true});assert.deepEqual(story(over,duel(20,27,20,{},{live:false,final:true})),['plain','Score corrected: CCC 20, DDD 27.',false]);assert.deepEqual(story(over,duel(20,27,20)),['plain','',false],'a final game seen being played again is no play')
 // A ruling (a game made void or put on hold), a game whose teams changed, or one that went from not started to over: no story.
 for(const game of [{void:true},{hold:true},{teams:['CCC','EEE']}])assert.equal(raceStory(was,duel(27,24,20,{},game)).said,'',JSON.stringify(game))
 assert.deepEqual(story(early,duel(27,24,20,{},{live:false,final:true})),['plain','',true])
 // A game that counts for nobody (void, or on hold) is never told, whatever its numbers do.
 for(const game of [{void:true},{hold:true,live:false}])assert.deepEqual(story(duel(20,24,0,{},game),duel(27,24,20,{},game)),['plain','',false],JSON.stringify(game))
 // A score that moves nobody is still a play; and several games inside one check are one story, in the order of the slate.
 const slate=(scores,sec)=>{const input={key:'s',stamp:iso(sec),entries:pair.map(e=>({...e,picks:['home','home','home','home']})),designated:-1,losses:true,games:scores.map(([away,home,more],i)=>({teams:['A'+i,'H'+i],away,home,live:true,clock:'2nd',...more}))};return{model:fieldRace(input),games:input.games}}
 const one=slate([[0,7],[3,0],[0,0],[7,7]],0),two=slate([[0,14],[3,0],[0,0],[7,7]],20);assert.equal(racePrint(one.model),racePrint(two.model));assert.deepEqual(story(one,two),['play','H0 scored: A0 0, H0 14.',false])
 const many=raceStory(one,slate([[0,14],[10,0],[0,0,{live:false,final:true}],[7,10]],20))
 assert.deepEqual([many.kind,many.said],['play','H0 scored: A0 0, H0 14. A1 scored: A1 10, H1 0. Final: A2 0, H2 0. H3 scored: A3 7, H3 10.'])
 assert.deepEqual(storyLines(many),[{cls:'rt-line',parts:[['span','4 games changed']]},{cls:'rt-cap',parts:[['span','H0 +7 · A1 +7 · A2–H2 final · H3 +3']]}])
 const both=raceStory(one,slate([[0,14],[3,0],[0,0],[7,10]],20));assert.deepEqual(storyLines(both).map(l=>[l.cls,l.parts.map(p=>p[1]).join(' ')]),[['rt-line','A0 0 · H0 7 14'],['rt-line','A3 7 · H3 7 10']],'two games are two lines')
 assert.deepEqual(story(one,slate([[0,14],[0,0],[0,0],[7,7]],20)),['plain','Score corrected: A1 0, H1 0.',false],'one correction among them and none of it is told as a play');assert.deepEqual(storyLines(null),[])
})
test('the last picture can be laid out on the columns of the next one, so a place is never drawn against a scale it was not measured on',()=>{
 const m=duel(27,24,0).model,own=trackLayout(m,{width:320,height:78}),wide=trackLayout(m,{width:320,height:78,across:5})
 assert.deepEqual([own.n,own.plus,own.lanes.map(l=>Math.round(l.x*1e4)/1e4)],[3,false,[.5,.8333]]);assert.deepEqual([wide.n,wide.plus,wide.cw,wide.lanes.map(l=>l.x),wide.cols.map(c=>c.label)],[5,false,64,[.7,.9],['4','3','2','1','0']])
 assert.equal(wide.dots.length,own.dots.length);assert.deepEqual(wide.cols.map(c=>c.count),[0,0,1,2,2])
 // Before anybody has moved the pile stands at the start of however many columns are asked for.
 const level=fieldRace({key:'d',entries:pair,designated:1,games:[{},{home:0,away:0,live:true}]});assert.deepEqual([trackLayout(level,{width:320,height:78}).lanes[0].x,trackLayout(level,{width:320,height:78,across:3}).lanes[0].x],[.5/7,.5/3])
})
// A page for the motion tests: a canvas that keeps what was painted and in which ink, a clock for the frames and for the time of
// day, the device's wishes (stillness, a battery, data saving) and the observers the race listens to.
// tour: the page can also cut a box (overflow: clip) and keep time for an animation, which is what the tour asks for. Its
// animations end by themselves when their time is up, in order, as pass() lets the clock run on. Without it there is no tour.
function arena({calm=false,battery=null,saveData=false,tour=false}={}){
 const race=[],mini=[],heard={},sized=[],sighted=[],wish={calm,slow:false};let frames=[],arcs=null,time=0,ids=0,clocks=[],made=0
 const ink={setTransform(){},clearRect(x,y,w,h){arcs=[];(h===78?race:mini).push(arcs)},beginPath(){},moveTo(){},fill(){},arc(x,y){arcs.push([Math.round(x*10)/10,Math.round(y*10)/10,ink.fillStyle])}}
 const view={scrollBy(){},performance:{now:()=>time},requestAnimationFrame:f=>{frames.push([++ids,f]);return ids},cancelAnimationFrame(id){frames=frames.filter(([n])=>n!==id)},
   matchMedia:query=>({matches:wish.calm&&/reduce/.test(query)||wish.slow&&/update: slow/.test(query)}),getComputedStyle:()=>({getPropertyValue:name=>name}),Date:{now:()=>Date.parse(iso(0))+time},
   ...(tour?{CSS:{supports:(property,value)=>property==='overflow'&&value==='clip'}}:{}),
   ResizeObserver:class{constructor(f){sized.push(f)}observe(){}},IntersectionObserver:class{constructor(f){sighted.push(f)}observe(){}},
   navigator:{connection:{saveData},...(battery?{getBattery:()=>({then(f){f(battery);return {catch(){}}}})}:{})}}
 const animate=(node,frames,{duration})=>{const a={node,frames,from:time,duration,over:false,cancel(){a.over=true}};clocks.push(a);made++;return a}
 const b=board({ink,hidden:false,addEventListener(name,f){(heard[name]||=[]).push(f)},defaultView:view,...(tour?{animate}:{})})
 for(const root of [b.race,b.mini])root.style.setProperty=(k,v)=>{root.style[k]=v}
 const dots=p=>p.map(([x,y])=>[x,y]).sort(),gold=p=>p.filter(a=>a[2]==='--ff-gold').map(([x,y])=>[x,y])
 const card=root=>b.one(root,'rt-stop')
 return {b,race,mini,wish,dots,gold,show(d,ms){if(ms!=null)time=ms;b.draw(d.model,undefined,{games:d.games,whatIf:d.whatIf??null})},run(ms){time=ms;const due=frames;frames=[];for(const [,f] of due)f(ms)},
   // The clock runs on to ms: every animation whose time is up by then ends, the earliest first, and is told so.
   pass(ms){for(;;){clocks=clocks.filter(a=>!a.over);const due=clocks.filter(a=>a.from+a.duration<=ms).sort((x,y)=>x.from+x.duration-y.from-y.duration)[0];if(!due)break;time=due.from+due.duration;due.over=true;due.onfinish?.()}time=ms},
   get now(){return time},get made(){return made},get clocks(){return clocks.filter(a=>!a.over).map(a=>[b.race.contains(a.node)?'race':'home',a.node.className,a.duration,a.frames.map(f=>Object.keys(f).join())])},
   get tour(){return [b.race.attrs['data-tour'],b.mini.attrs['data-tour']]},said:(root=b.race)=>card(root).children.slice(1).map(n=>read(n.textContent)),
   cam:(root=b.race)=>['--rt-x','--rt-y','--rt-s','--rt-cap','--rt-t'].map(name=>root.style[name]),kind:(root=b.race)=>[card(root).className,card(root).attrs['data-kind']],
   hide(on=true){b.doc.hidden=on;for(const f of heard.visibilitychange||[])f()},sight(i,on){sighted[i]([{isIntersecting:on}])},resized(){for(const f of sized)f()},
   get frames(){return frames.length},get paints(){return [race.length,mini.length]},get steps(){return [b.race.attrs['data-step']||'',b.mini.attrs['data-step']||'']},get flow(){return [b.race.attrs['data-flow'],b.mini.attrs['data-flow']]},
   news:()=>b.one(b.race,'rt-news'),told:()=>{const play=b.one(b.race,'rt-play'),check=b.one(b.race,'rt-check');return play.hidden?check.textContent:[play.attrs['aria-label'],...play.children.map(l=>l.textContent)]},
   left:(root=b.race)=>b.lanes(root).map(n=>/,([\d.]+%),/.exec(n.all('rt-spot')[0].style.left)[1]),tags:(root=b.race)=>b.lanes(root).map(n=>n.all('rt-tag')[0].textContent),cls:(root=b.race)=>b.lanes(root).map(n=>n.className),
   first:()=>{const p=b.one(b.race,'rt-first');return [p.className,...p.children.map(c=>[c.className,c.attrs['aria-hidden']??'',c.textContent].join('|'))]}}
}
const spotsOf=(m,height=78,across=0)=>trackLayout(m,{width:320,height,across}).dots.map(d=>[Math.round(d.x*10)/10,Math.round(d.y*10)/10]).sort()
const leadSpot=(m,height=78)=>trackLayout(m,{width:320,height}).dots.filter(d=>d.kind==='lead').map(d=>[Math.round(d.x*10)/10,Math.round(d.y*10)/10])
test('a score is told once and in order: the game, who moves, first place passing in gold and in the sentence; what is read of a lane, the leader and the dots is the new picture from the first moment',()=>{
 assert.deepEqual(STEPS,{game:1000,move:1300,pass:800,say:600});assert(STEPS.game+STEPS.move+STEPS.pass+STEPS.say<=4000,'under four seconds in all')
 const s=arena(),a=duel(20,24,0),z=duel(27,24,20);s.show(a,0)
 assert.deepEqual([s.steps,s.frames,s.left(),s.tags(),s.told()],[['',''],0,['83.33%','50%'],['Ann 1st ','Bo 3rd '],'Checked '+new Date(iso(0)).toLocaleTimeString([],{hour:'numeric',minute:'2-digit',second:'2-digit'})+'.'],'the first picture arrives in place, with nothing told')
 const painted=s.paints;s.show(z,20000)
 // The game: the score line says it, with the number that rose shown from old to new. The picture is held as it was.
 assert.deepEqual([s.steps,s.frames,[s.b.race.attrs['data-glide'],s.b.mini.attrs['data-glide']]],[['game','game'],2,['off','off']],'one run of frames for each picture, and no plate moving yet')
 assert.deepEqual(s.told(),['CCC scored: CCC 27, DDD 24.','CCC 20 27 · DDD 24','CCC scored · 3rd 9:12']);assert.deepEqual(s.b.one(s.b.race,'rt-play').children[0].children.map(c=>[c.tag,c.className]),[['b','is-up'],['s',''],['em',''],['i',''],['b',''],['span','']])
 assert.deepEqual([s.b.one(s.b.race,'rt-play').attrs.role,s.b.one(s.b.race,'rt-check').hidden],['img',true],'the drawing of the score has the sentence for its name')
 assert.deepEqual([s.left(),s.tags(),s.cls()],[['83.33%','50%'],['Ann 1st ','Bo 3rd '],['rt-lane is-first is-flip','rt-lane']],'plates, places and the gold where they were');assert.deepEqual([s.dots(s.race.at(-1)),s.gold(s.race.at(-1)),s.paints],[spotsOf(a.model),leadSpot(a.model),[painted[0]+1,painted[1]+1]],'and the dots, the old leader still in gold')
 assert.deepEqual(s.first(),['rt-first is-led is-held','rt-was|true|Ann · 2–0','||Bo · 2–0','||1st'],'the last holder of first place stays in sight, for the eye alone')
 // What is read is the new picture already: each lane's own name, the dots counted, and what is announced. The sentence under
 // the picture, which everybody sees, still names the leader the gold is on (30 December 2026: it was 2.3s ahead of it).
 assert.deepEqual(s.b.lanes().map(n=>n.attrs['aria-label']),['Ann, 4th, down 3 places, 1 behind','Bo, 1st, up 2 places']);assert.equal(s.b.say(),'Ann is 1st at 2–0.')
 assert.deepEqual(s.b.race.all('pc-sr').map(n=>n.textContent),['Of 5 entries, by wins behind: 2 are level on wins with first place, 2 are 1 behind, 1 is 2 behind.','CCC scored: CCC 27, DDD 24. Ann is now 4th, 1 behind. Bo is now 1st.'])
 // The strip does as the race does: what it reads is the new holder at once, what is seen is the last one, and it is not marked yet.
 const strip=()=>[s.b.lead.className,...s.b.lead.children.map(n=>[n.className,n.attrs['aria-hidden']??'',read(n.textContent)].join('|'))]
 assert.deepEqual([strip(),s.b.strip.attrs['data-pass'],s.b.lead.attrs['aria-live']],[['first is-held','||1st: Bo, 2–0','ff-was|true|1st: Ann, 2–0','ff-state||Live'],undefined,'polite'])
 // Home is read as it stands too: its plates and its gold wait their turn, and its sentence with them.
 assert.deepEqual([s.left(s.b.mini),s.tags(s.b.mini),s.cls(s.b.mini),s.b.say(s.b.mini),s.b.one(s.b.mini,'rt-axis').textContent],[['83.33%','50%'],['Ann 4th down 3','Bo 1st up 2'],['rt-lane is-first is-flip','rt-lane'],'Ann is 1st at 2–0.','CCC scored: CCC 27, DDD 24.'])
 assert.deepEqual([s.b.mini.all('rt-news').length,s.b.mini.all('rt-pause').length],[0,0])
 s.run(19990);assert.deepEqual([s.steps,s.left(),s.frames],[['game','game'],['83.33%','50%'],2],'a frame timed a moment before the start is the start, not the end')
 s.run(20999);assert.deepEqual([s.steps,s.left(),s.frames],[['game','game'],['83.33%','50%'],2],'the game has a second to itself')
 // Who moves: the plates run to their places, the dots with them, and the place beside each plate counts through the places between.
 s.run(21000);assert.deepEqual([s.steps,[s.b.race.attrs['data-glide'],s.b.mini.attrs['data-glide']],s.left(),s.left(s.b.mini)],[['move','move'],['on','on'],['50%','83.33%'],['50%','83.33%']])
 assert.deepEqual([s.tags(),s.cls(),s.dots(s.race.at(-1))],[['Ann 1st ','Bo 3rd '],['rt-lane is-first','rt-lane is-flip'],spotsOf(a.model)],'no mark and no new gold before anything has arrived')
 s.run(21600);assert.deepEqual(s.tags(),['Ann 3rd ','Bo 2nd '],'half way: 1st to 4th is at 3rd, 3rd to 1st is at 2nd')
 const half=s.dots(s.race.at(-1));assert.notDeepEqual(half,spotsOf(a.model));assert.notDeepEqual(half,spotsOf(z.model));assert.deepEqual(s.gold(s.race.at(-1)).length,1)
 assert.deepEqual(s.b.lanes().map(n=>n.attrs['aria-label']),['Ann, 4th, down 3 places, 1 behind','Bo, 1st, up 2 places'],'what is read never counts');assert.deepEqual(s.tags(s.b.mini),['Ann 4th down 3','Bo 1st up 2'])
 s.run(22200);assert.deepEqual([s.steps,s.tags(),s.cls(),s.dots(s.race.at(-1))],[['move','move'],['Ann 4th down 3','Bo 1st up 2'],['rt-lane is-first','rt-lane is-flip'],spotsOf(z.model)],'arrived: the place, how many places up or down, and the gold not yet passed')
 s.show(z,22200);assert.deepEqual([s.b.say(),s.b.say(s.b.mini)],['Ann is 1st at 2–0.','Ann is 1st at 2–0.'],'the same check handed over again does not put the sentence ahead of the gold')
 assert.notDeepEqual(s.gold(s.race.at(-1)),leadSpot(z.model));const landed=s.paints;s.run(22250);assert.deepEqual(s.paints,landed,'once the dots are there nothing is painted until the gold passes')
 // First place passes: the plates and the dot change ink, the line over the finish names the new holder, the strip is marked once.
 s.run(22300);assert.deepEqual([s.steps,s.cls(),s.cls(s.b.mini),s.gold(s.race.at(-1)),s.gold(s.mini.at(-1))],[['pass','pass'],['rt-lane','rt-lane is-first is-flip'],['rt-lane','rt-lane is-first is-flip'],leadSpot(z.model),leadSpot(z.model,40)])
 assert.deepEqual([s.first(),strip(),s.b.strip.attrs['data-pass']],[['rt-first is-led','||Bo · 2–0','||1st'],['first','||1st: Bo, 2–0','ff-state||Live'],'on'])
 assert.deepEqual([s.b.say(),s.b.say(s.b.mini)],['Bo is 1st at 2–0.','Bo is 1st at 2–0.'],'the sentence changes with the gold')
 // The sentence, and then it is over: no frame is left, nothing is set to glide, and the picture is the one that was read all along.
 s.run(23100);assert.deepEqual([s.steps,s.frames,s.b.strip.attrs['data-pass']],[['say','say'],2,'on']);s.run(23699);assert.equal(s.frames,2)
 const done=s.paints;s.run(23700);assert.deepEqual([s.steps,s.frames,[s.b.race.attrs['data-glide'],s.b.mini.attrs['data-glide']],s.b.strip.attrs['data-pass']],[['',''],0,['off','off'],'off'])
 assert.deepEqual([s.left(),s.tags(),s.cls(),s.dots(s.race.at(-1)),s.dots(s.mini.at(-1)),s.paints],[['50%','83.33%'],['Ann 4th down 3','Bo 1st up 2'],['rt-lane','rt-lane is-first is-flip'],spotsOf(z.model),spotsOf(z.model,40),[done[0]+1,done[1]+1]])
 assert.deepEqual(s.told(),['CCC scored: CCC 27, DDD 24.','CCC 20 27 · DDD 24','CCC scored · 3rd 9:12'],'the game stays on the score line until the next check')
 // The same check handed over again changes nothing. The next check, with no change, takes the game and the marks away and says so.
 s.show(z,24000);assert.deepEqual([s.tags(),s.told()[0],s.frames,s.paints],[['Ann 4th down 3','Bo 1st up 2'],'CCC scored: CCC 27, DDD 24.',0,[done[0]+1,done[1]+1]])
 s.show(duel(27,24,40),40000);assert.deepEqual([s.tags(),s.tags(s.b.mini),s.frames,s.paints,s.steps],[['Ann 4th ','Bo 1st '],['Ann 4th ','Bo 1st '],0,[done[0]+1,done[1]+1],['','']])
 assert.match(s.told(),/^Checked \d{1,2}:\d\d:40(?: [AP]M)?\. No\u00a0change\.$/);assert.equal(s.b.one(s.b.mini,'rt-axis').textContent,'Wins behind first place. Each dot is one entry.');assert.equal(s.b.lanes()[0].attrs['aria-label'],'Ann, 4th, 1 behind')
 assert.equal(s.b.race.all('pc-sr')[1].textContent,'CCC scored: CCC 27, DDD 24. Ann is now 4th, 1 behind. Bo is now 1st.','and nothing is announced for it')
 // A score that changes the race (the tiebreak total) and moves nobody: its game, then the sentence. Nobody is shown moving, no
 // mark is made, the gold stays, and the dots are painted once, when it is over.
 const quietly=s.paints;s.show(duel(34,24,60),60000);assert.deepEqual([s.steps,s.frames,s.told()[0],s.tags(),s.left(),s.first(),strip(),s.paints],[['game','game'],2,'CCC scored: CCC 34, DDD 24.',['Ann 4th ','Bo 1st '],['50%','83.33%'],['rt-first is-led','||Bo · 2–0','||1st'],['first','||1st: Bo, 2–0','ff-state||Live'],quietly])
 s.run(60999);assert.deepEqual(s.steps,['game','game']);s.run(61000);assert.deepEqual([s.steps,s.b.strip.attrs['data-pass'],[s.b.race.attrs['data-glide'],s.b.mini.attrs['data-glide']]],[['say','say'],'off',['off','off']]);s.run(61599);assert.equal(s.frames,2)
 s.run(61600);assert.deepEqual([s.steps,s.frames,s.paints,s.dots(s.race.at(-1))],[['',''],0,[quietly[0]+1,quietly[1]+1],spotsOf(duel(34,24,60).model)])
 // Where first place stays and its record grows there is no gold to wait for: the sentence comes last, at its own step.
 const t=arena();t.show(duel(20,20,0),0);assert.equal(t.b.say(),'Ann is 1st at 1–0.');t.show(duel(20,27,10),10000);let at=10000
 while(t.steps[0]!=='say'){assert.equal(t.b.say(),'Ann is 1st at 1–0.');assert.notEqual(t.steps[0],'pass');t.run(at+=100);assert(at<14000)}
 assert.deepEqual([t.b.say(),t.b.say(t.b.mini)],['Ann is 1st at 2–0.','Ann is 1st at 2–0.'])
})
test('a tap ends the sequence at once in the picture as it stands, and so does the next change, which is then told from what is true',()=>{
 const final=s=>[s.steps[0],s.left(),s.tags(),s.cls(),s.first(),s.b.lead.className,s.b.lead.children.map(n=>read(n.textContent))]
 const ended=['',['50%','83.33%'],['Ann 4th down 3','Bo 1st up 2'],['rt-lane','rt-lane is-first is-flip'],['rt-first is-led','||Bo · 2–0','||1st'],'first',['1st: Bo, 2–0','Live']]
 // At every part of it: a press anywhere on the picture, or a key.
 for(const [ms,how] of [[0,'tap'],[500,'tap'],[1000,'tap'],[1600,'key'],[2250,'tap'],[2300,'key'],[3200,'tap']]){
   const s=arena(),z=duel(27,24,20);s.show(duel(20,24,0),0);s.show(z,20000);for(const t of [0,500,1000,1600,2250,2300,3200])if(t<=ms)s.run(20000+t)
   assert.equal(s.frames,2);if(how==='tap')s.b.race.onpointerdown();else s.b.race.onkeydown({key:'Enter'})
   assert.deepEqual([final(s),s.frames,s.dots(s.race.at(-1)),s.gold(s.race.at(-1)),s.b.race.attrs['data-glide'],s.b.strip.attrs['data-pass']??'off'],[ended,1,spotsOf(z.model),leadSpot(z.model),'off','off'],ms+' '+how)
   assert.deepEqual(s.steps,['',ms<3700?s.steps[1]:''],'Home goes on by itself: only what was pressed ends')
 }
 // A key that presses nothing leaves it alone; a pressed lane ends it and is pressed all the same.
 let s=arena();s.show(duel(20,24,0),0);s.show(duel(27,24,20),20000);s.b.race.onkeydown({key:'Tab'});assert.deepEqual(s.steps,['game','game']);s.b.race.onpointerdown();s.b.lanes()[1].onclick()
 assert.deepEqual([s.steps[0],s.b.lanes().map(n=>n.attrs['aria-pressed']),s.left()],['',['false','true'],['50%','83.33%']]);assert.match(s.b.say(),/^Bo is 1st of 5 at 2–0\./)
 // A change that arrives in the middle of it: the first is finished where it stands and the next is told from there, not from before.
 s=arena();const a=duel(20,24,0),m=duel(27,24,20),z=duel(27,31,40);s.show(a,0);s.show(m,20000);s.run(21600);s.show(z,22000)
 assert.deepEqual([s.steps,s.frames,s.told()[0]],[['game','game'],2,'DDD scored: CCC 27, DDD 31.']);assert.deepEqual([s.left(),s.tags(),s.cls()],[['50%','83.33%'],['Ann 4th ','Bo 1st '],['rt-lane','rt-lane is-first is-flip']],'held where the last check left them')
 assert.deepEqual([s.dots(s.race.at(-1)),s.gold(s.race.at(-1))],[spotsOf(m.model),leadSpot(m.model)]);assert.deepEqual(s.first(),['rt-first is-led is-held','rt-was|true|Bo · 2–0','||field-001 · 2–0','||1st'])
 assert.deepEqual([s.b.lead.className,s.b.lead.children.map(n=>read(n.textContent))],['first is-held',['1st: field-001, 2–0','1st: Bo, 2–0','Live']],'and so is the strip')
 // By hand, at CCC 27, DDD 31 (58 in all): field-001 is 1st, Ann 2nd and level on wins, Bo 4th and one win behind.
 s.run(23000);s.run(24200);assert.deepEqual([s.steps,s.tags(),s.cls()],[['move','move'],['Ann 2nd up 2','Bo 4th down 3'],['rt-lane is-flip','rt-lane is-first']]);s.run(24300);assert.deepEqual(s.cls(),['rt-lane is-flip','rt-lane'],'the gold leaves the lanes for an entry that has none')
 s.run(25100);s.run(25700);assert.deepEqual([s.steps,s.frames,s.dots(s.race.at(-1)),s.first()],[['',''],0,spotsOf(z.model),['rt-first is-led','||field-001 · 2–0','||1st']])
 // Another week in the middle of it is another picture: nothing of the old one is left running.
 s=arena();s.show(a,0);s.show(m,20000);s.run(21600);s.show(duel(27,24,21,{key:'next'}),21700);assert.deepEqual([s.steps,s.frames,s.tags(),s.first(),s.b.strip.attrs['data-pass'],s.b.lead.className,s.b.lead.children.map(n=>read(n.textContent))],[['',''],0,['Ann 4th ','Bo 1st '],['rt-first is-led','||Bo · 2–0','||1st'],'off','first',['1st: Bo, 2–0','Live']])
 // A page whose frames come at once and with no time (the plain stand-in above) is given the new picture and no sequence.
 const plain=board();plain.draw(a.model,undefined,{games:a.games});plain.draw(m.model,undefined,{games:m.games})
 assert.deepEqual([plain.race.attrs['data-step'],plain.lanes().map(n=>n.all('rt-tag')[0].textContent),plain.one(plain.race,'rt-play').attrs['aria-label'],plain.lead.children.map(n=>read(n.textContent))],['',['Ann 4th down 3','Bo 1st up 2'],'CCC scored: CCC 27, DDD 24.',['1st: Bo, 2–0','Live']])
 // A frame that comes very late does every part that was due, in order, and stops.
 s=arena();s.show(a,0);s.show(m,20000);s.run(23000);assert.deepEqual([s.steps,s.tags(),s.cls()],[['pass','pass'],['Ann 4th down 3','Bo 1st up 2'],['rt-lane','rt-lane is-first is-flip']]);s.run(99000);assert.deepEqual([s.steps,s.frames],[['',''],0])
})
test('what is not a play is not told as one: a correction, old scores, a long gap, a ruling and a first arrival are the new picture, with no "scored"',()=>{
 const s=arena(),a=duel(27,24,0);s.show(a,0)
 // A score that went down: said as a correction on the score line, the plates glide as for any change, and no part is staged.
 s.show(duel(20,24,20),20000);assert.deepEqual([s.steps,s.frames,[s.b.race.attrs['data-glide'],s.b.mini.attrs['data-glide']],s.left()],[['',''],2,['on','on'],['83.33%','50%']])
 assert.deepEqual(s.told(),['Score corrected: CCC 20, DDD 24.','CCC 20 · DDD 24','Score corrected, was 27–24']);assert.deepEqual([s.tags(),s.first(),s.b.strip.attrs['data-pass']],[['Ann 1st up 3','Bo 3rd down 2'],['rt-first is-led','||Ann · 2–0','||1st'],undefined])
 assert.equal(s.b.race.all('pc-sr')[1].textContent,'Ann is now 1st. Bo is now 3rd, 1 behind.','announced as a change of places, with no game and no "scored"');assert.equal(s.b.one(s.b.mini,'rt-axis').textContent,'Score corrected: CCC 20, DDD 24.')
 s.run(20000);s.run(20600);assert.deepEqual([s.frames,s.dots(s.race.at(-1))],[0,spotsOf(duel(20,24,20).model)])
 // A minute without a check, and then other scores: where things stand now, and nobody "scored".
 s.show(duel(27,24,80),80000);assert.deepEqual([s.steps,s.frames,s.left()],[['',''],2,['50%','83.33%']]);assert.match(s.told(),/^Checked \d{1,2}:\d\d:20(?: [AP]M)?\.$/);assert.equal(s.b.race.all('pc-sr')[1].textContent,'Ann is now 4th, 1 behind. Bo is now 1st.');s.run(80000);s.run(80600)
 // Old scores (the picture says Delayed), and the current ones that follow them.
 s.show(duel(27,24,80,{delayed:true}),110000);assert.deepEqual([s.steps,s.b.race.attrs['data-state']],[['',''],'delayed']);assert.match(s.told(),/^Last checked \d{1,2}:\d\d:20(?: [AP]M)?\.$/);s.run(110000)
 s.show(duel(34,24,120),120000);assert.deepEqual([s.steps,s.told().slice(0,8)],[['',''],'Checked ']);s.run(120000);s.run(120600)
 // A ruling that takes the game out, a week that is over and recorded, and the first picture of another week.
 for(const next of [duel(41,24,140,{},{void:true}),duel(41,24,140,{recorded:true},{live:false,final:true}),duel(41,24,140,{key:'w'})]){s.show(next,140000);assert.deepEqual([s.steps,typeof s.told()],[['',''],'string']);s.run(140000);s.run(140600);s.show(duel(34,24,120),140000);s.run(140000);s.run(140600)}
 for(const text of [s.b.race.textContent,s.b.mini.textContent,s.b.race.all('pc-sr')[1].textContent])assert.doesNotMatch(text,/scored/)
})
test('where nothing may move, nothing does: stillness asked for, motion paused, a hidden page, a hidden tab of the app, a picture out of sight. The new picture and its words are simply there',()=>{
 const a=duel(20,24,0),z=duel(27,24,20)
 const there=(s,text,marked)=>{
   assert.deepEqual([s.steps,s.frames,s.left(),s.tags(),s.cls(),s.first()],[['',''],0,['50%','83.33%'],['Ann 4th down 3','Bo 1st up 2'],['rt-lane','rt-lane is-first is-flip'],['rt-first is-led','||Bo · 2–0','||1st']],text)
   assert.deepEqual([s.told(),s.b.say(),s.b.one(s.b.mini,'rt-axis').textContent,s.b.strip.attrs['data-pass']],[['CCC scored: CCC 27, DDD 24.','CCC 20 27 · DDD 24','CCC scored · 3rd 9:12'],'Bo is 1st at 2–0.','CCC scored: CCC 27, DDD 24.',marked],text)
 }
 // Stillness asked for by the device: one paint of the new picture on each canvas, and the plain text of what changed.
 let s=arena({calm:true});s.show(a,0);s.show(z,20000);there(s,'reduced motion');assert.deepEqual([s.paints,s.dots(s.race.at(-1)),[s.b.race.attrs['data-glide'],s.b.mini.attrs['data-glide']],s.flow],[[2,2],spotsOf(z.model),['off','off'],['off','off']])
 assert.equal(s.b.one(s.b.race,'rt-pause').hidden,true,'with nothing moving there is nothing to pause')
 // A page nobody is looking at.
 s=arena();s.show(a,0);s.hide();s.show(z,20000);there(s,'hidden page');assert.deepEqual([s.paints,s.flow],[[2,2],['off','off']])
 // A page that goes out of sight during the sequence: it is over at once, where it belongs.
 s=arena();s.show(a,0);s.show(z,20000);s.run(21600);assert.equal(s.frames,2);s.hide();there(s,'hidden in the middle','off');assert.deepEqual([s.dots(s.race.at(-1)),s.gold(s.mini.at(-1))],[spotsOf(z.model),leadSpot(z.model,40)])
 // Paused: the control turns everything off for both pictures, says so, and turns it on again. It is kept in memory only.
 s=arena();s.show(a,0);const pause=s.b.one(s.b.race,'rt-pause');assert.deepEqual([pause.tag,pause.type,pause.hidden,pause.textContent,pause.attrs['aria-label'],s.flow],['button','button',false,'Pause','Pause the motion of the race',['on','on']])
 pause.onclick();assert.deepEqual([pause.hidden,pause.textContent,pause.attrs['aria-label'],s.flow],[false,'Play','Play the motion of the race',['held','held']]);s.show(z,20000);there(s,'paused');assert.deepEqual([s.b.race.attrs['data-glide'],s.b.mini.attrs['data-glide']],['off','off'])
 pause.onclick();assert.deepEqual([pause.textContent,s.flow],['Pause',['on','on']]);s.show(duel(27,31,40),40000);assert.deepEqual([s.steps,s.frames],[['game','game'],2],'and the next play is told again')
 pause.onclick();assert.deepEqual([s.steps,s.frames,s.flow],[['',''],0,['held','held']],'pausing in the middle of a sequence ends it')
 for(const file of ['field-track.js','field-board.js','weekly-field.js'])assert.doesNotMatch(readFileSync(new URL('./'+file,import.meta.url),'utf8'),/localStorage|sessionStorage|indexedDB|document\.cookie/,file+' keeps nothing')
 // Scrolled out of sight: that picture alone stands still; back in sight it runs again.
 s=arena();s.show(a,0);s.sight(0,false);assert.deepEqual(s.flow,['off','on']);s.show(z,20000);assert.deepEqual([s.steps,s.frames,s.left(),[s.b.race.attrs['data-glide'],s.b.mini.attrs['data-glide']]],[['','game'],1,['50%','83.33%'],['off','off']])
 s.sight(0,true);assert.deepEqual(s.flow,['on','on']);s.sight(1,false);assert.deepEqual([s.steps,s.frames,s.flow],[['',''],0,['on','off']],'scrolled away in the middle, Home\'s sequence is over');there(s,'out of sight','off')
 // A plain change out of sight does not glide either.
 s=arena();s.show(duel(27,24,0),0);s.sight(0,false);s.sight(1,false);const before=s.paints;s.show(duel(20,24,20),20000);assert.deepEqual([s.frames,s.paints,[s.b.race.attrs['data-glide'],s.b.mini.attrs['data-glide']]],[0,[before[0]+1,before[1]+1],['off','off']])
 // On another tab of the app a picture has no box: no sequence starts there, and one that is running ends when its tab is left.
 s=arena();const [big,small2]=[s.b.race.tags('canvas')[0],s.b.mini.tags('canvas')[0]];Object.assign(big,{clientWidth:320,clientHeight:78});Object.assign(small2,{clientWidth:0,clientHeight:0})
 s.show(a,0);assert.deepEqual(s.flow,['on','off']);s.show(z,20000);assert.deepEqual([s.steps,s.frames,s.paints[1]],[['game',''],1,0]);assert.equal(s.b.lead.className,'first is-held','and the picture that is not shown does not undo what the one in sight is telling');s.run(21600);Object.assign(big,{clientWidth:0,clientHeight:0});Object.assign(small2,{clientWidth:320,clientHeight:40});s.resized()
 assert.deepEqual([s.steps,s.flow,s.dots(s.mini.at(-1))],[['',''],['off','on'],spotsOf(z.model,40)]);s.run(21700);assert.equal(s.frames,0,'the frame that was due does nothing more')
 // Turned on its side in the middle of a sequence: the picture is laid out for the new width at once, as it stands, and that is all.
 s=arena();Object.assign(s.b.race.tags('canvas')[0],{clientWidth:320,clientHeight:78});Object.assign(s.b.mini.tags('canvas')[0],{clientWidth:0,clientHeight:0});s.show(a,0);s.show(z,20000);s.run(21600);assert.deepEqual([s.steps,s.frames],[['move',''],1])
 s.b.race.tags('canvas')[0].clientWidth=700;s.resized();assert.deepEqual([s.steps,s.frames,s.tags(),s.cls(),s.dots(s.race.at(-1))],[['',''],0,['Ann 4th down 3','Bo 1st up 2'],['rt-lane','rt-lane is-first is-flip'],trackLayout(z.model,{width:700,height:78}).dots.map(d=>[Math.round(d.x*10)/10,Math.round(d.y*10)/10]).sort()])
})
test('between checks the track runs only while a game is being played and somebody can see it, and the line that fills is timed from the last check',()=>{
 const s=arena(),flow=d=>{s.show(d);return s.flow},age=()=>[s.b.race.style['--rt-age'],s.b.race.attrs['data-beat']]
 // Nothing handed over beside the model, as before a week is on the page: nothing runs.
 s.b.draw(duel(20,24,0).model);assert.deepEqual(s.flow,['off','off'])
 // Being played: on. The fill starts from how long ago the check was, and each new check starts it again.
 s.show(duel(20,24,0),3000);assert.deepEqual([s.flow,age()],[['on','on'],['3000ms','1']]);s.show(duel(20,24,0),9000);assert.deepEqual(age(),['3000ms','1'],'the same check again is not a new one')
 s.show(duel(20,24,20),20400);assert.deepEqual(age(),['400ms','0']);s.show(duel(27,24,40),40000);assert.deepEqual(age(),['0ms','1'],'a check that changed the race is a check too');s.b.race.onpointerdown();s.b.mini.onpointerdown()
 // A stopped race looks stopped: not started, old scores, a hold, a game on hold, between games, provisional, final, recorded.
 const idle={live:false},over={live:false,final:true}
 assert.deepEqual(flow(duel(null,null,60,{},idle)),['off','off'],'not started');assert.deepEqual(flow(duel(27,24,60)),['on','on']);assert.deepEqual(flow(duel(27,24,60,{delayed:true})),['off','off'],'delayed')
 assert.deepEqual(flow(duel(27,24,80)),['on','on']);assert.deepEqual(flow(duel(27,24,80,{hold:'ruling under review'})),['off','off'],'on hold');assert.deepEqual(flow(duel(27,24,80,{hold:'game on hold'},{hold:true,live:false})),['off','off'],'the game itself on hold')
 const between=(sec,o)=>{const d=duel(27,24,sec,o,over);d.games.push({teams:['EEE','FFF'],home:null,away:null});return d};assert.deepEqual([between(100).model.state,flow(between(100))],['live',['off','off']],'a projection with no game being played does not run')
 assert.deepEqual(flow(duel(27,24,100)),['on','on']);assert.deepEqual(flow(duel(27,24,100,{settled:true,hold:'ruling under review'},over)),['off','off'],'provisional');assert.deepEqual(flow(duel(27,24,120,{settled:true},over)),['off','off'],'final')
 assert.deepEqual(flow(duel(27,24,120,{recorded:true},over)),['off','off'],'recorded');assert.equal(s.b.one(s.b.race,'rt-pause').hidden,true);s.b.draw(null);assert.deepEqual(s.flow,['off','off'])
 // Seen again after a pause of the page: the fill is timed from the check it shows, which is by now long past due.
 s.show(duel(27,24,140),140000);s.b.race.onpointerdown();s.b.mini.onpointerdown();s.hide();assert.deepEqual(s.flow,['off','off']);s.show(duel(27,24,140),199000);s.hide(false);assert.deepEqual([s.flow,s.b.race.style['--rt-age']],[['on','on'],'59000ms'])
 // The device asks for less: data saving, or a battery that is low and not charging. The track stands; a play is still told.
 let low=arena({saveData:true});low.show(duel(20,24,0),0);assert.deepEqual([low.flow,low.b.one(low.b.race,'rt-pause').hidden],[['off','off'],false]);low.show(duel(27,24,20),20000);assert.deepEqual(low.steps,['game','game'])
 const battery={charging:false,level:.15,addEventListener(name,f){this[name]=f}};low=arena({battery});low.show(duel(20,24,0),0);assert.deepEqual(low.flow,['off','off'])
 battery.charging=true;battery.chargingchange();assert.deepEqual(low.flow,['on','on'],'charging again, it runs');Object.assign(battery,{charging:false,level:.21});battery.levelchange();assert.deepEqual(low.flow,['on','on']);battery.level=.2;battery.levelchange();assert.deepEqual(low.flow,['off','off'])
 // What is shared is in memory for the visit: one switch, one answer about the device, and nothing asked again on a timer.
 let turned=0;const m=raceMotion({},()=>turned++);assert.deepEqual([m.paused,m.saving],[false,false]);m.toggle();m.toggle();assert.deepEqual([m.paused,turned],[false,2])
 assert.doesNotMatch(readFileSync(new URL('./field-track.js',import.meta.url),'utf8'),/setInterval|setTimeout|fetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/,'the race starts no timer and asks nothing of the network')
 assert.match(readFileSync(new URL('./weekly-app.js',import.meta.url),'utf8'),new RegExp('\\nsetInterval\\(autoRefresh,'+CHECK+'\\);'),'the fill lasts as long as the page waits between checks');assert.match(readFileSync(new URL('./weekly-field.js',import.meta.url),'utf8'),new RegExp('\\nconst FRESH='+NEAR+'\\n'),'and a play is a change inside the time the page calls scores current')
})
test('the first score of a week is told on the scale it ends on: the field is held at the start of the new columns, never where the old ones put it',()=>{
 // By hand: everyone but field-002 needs BBB in the game being played, and the tiebreak game has not started, so at AAA 0, BBB 7
 // four entries share first place, and at AAA 14, BBB 7 field-002 has it alone.
 const level={key:'d',entries:pair,designated:1,losses:true,games:[{teams:['AAA','BBB'],home:0,away:0,live:true},{teams:['CCC','DDD'],home:null,away:null}]}
 const at=(away,home,sec)=>{const input={...level,stamp:iso(sec),games:[{...level.games[0],away,home},level.games[1]]};return{model:fieldRace(input),games:input.games}}
 let s=arena();const a=at(0,0,0),z=at(0,7,20),strip=()=>[s.b.lead.className,s.b.lead.children.map(n=>read(n.textContent))]
 s.show(a,0);assert.deepEqual([a.model.state,s.left(),s.b.cols().length,strip()],['live',['7.14%','7.14%'],0,['',['Under way and level: nobody leads yet','Live']]],'under way and level: seven columns wide, everyone at the start')
 s.show(z,20000);assert.deepEqual([s.steps,s.b.cols().length,s.left(),s.left(s.b.mini)],[['game','game'],3,['16.67%','16.67%'],['16.67%','16.67%']],'three columns now, and the plates held at the start of those')
 assert.deepEqual(s.dots(s.race.at(-1)),spotsOf(a.model,78,3));assert.deepEqual(s.told()[0],'BBB scored: AAA 0, BBB 7.')
 // First place is taken for the first time: until the gold is set down the strip and the line over the finish show that nobody had it.
 assert.deepEqual([strip(),s.first()],[['is-held',['4 tied for 1st at 1–0','Under way and level: nobody leads yet','Live']],['rt-first is-held','rt-was|true|Nobody leads yet','||4 tied · 1–0','||1st']])
 s.run(21000);s.run(22200);assert.deepEqual([s.left(),s.dots(s.race.at(-1)),s.cls()],[['83.33%','83.33%'],spotsOf(z.model),['rt-lane is-flip','rt-lane is-flip']]);s.run(22300)
 assert.deepEqual([s.steps,strip(),s.first(),s.cls(),s.b.strip.attrs['data-pass']],[['pass','pass'],['first',['4 tied for 1st at 1–0','Live']],['rt-first is-led','||4 tied · 1–0','||1st'],['rt-lane is-first is-flip','rt-lane is-first is-flip'],'on'])
 // The other side scores before that is over: what is held now is the picture just told, in the gold it had, not the one before it.
 s=arena();s.show(a,0);s.show(z,20000);s.run(20500);s.show(at(14,7,40),21000)
 assert.deepEqual([s.steps,strip(),s.first(),s.cls(),s.left()],[['game','game'],['first is-held',['1st: field-002, 1–0','4 tied for 1st at 1–0','Live']],['rt-first is-led is-held','rt-was|true|4 tied · 1–0','||field-002 · 1–0','||1st'],['rt-lane is-first is-flip','rt-lane is-first is-flip'],['83.33%','83.33%']])
 s.b.race.onpointerdown();assert.deepEqual([strip(),s.first(),s.cls(),s.left()],[['first',['1st: field-002, 1–0','Live']],['rt-first is-led','||field-002 · 1–0','||1st'],['rt-lane','rt-lane'],['50%','50%']])
})
// ---- The tour (field-track.js): the race shown round by itself. Four tracked entries and three of the field, three games.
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
test('the camera goes close enough to read and never past the edge of the picture; a plate is shown with its own lane and nothing beside it; the words keep their room',()=>{
 assert.deepEqual(FRAME,[{first:26,lane:44,plate:27,dots:78,crowd:101,axis:18,cap:160,low:119},{first:0,lane:26,plate:23,dots:40,crowd:42,axis:18,cap:100,low:0}])
 const d=week3(),stops=told(d),L=trackLayout(d.model,{width:320,height:78}),near=(a,b)=>Math.abs(a-b)<=.06
 assert.deepEqual([L.n,L.lanes.map(l=>[l.name,Math.round(l.x*1e4)/1e4,l.place])],[3,[['Ann',.8333,'tied 1st'],['Bo',.5,'tied 3rd'],['Cy',.5,'tied 3rd'],['Di',.1667,'7th']]])
 // By hand, 320px wide with four lanes: the picture is 26+4*44+101+18 = 321px high and 160 of it is for the words, which leaves
 // 161. First place is the foot of the finish column (66px high, a column and a half wide: 160px): 320/(160+24) = 1.74 times,
 // moved so that the finish is at the right edge (320-1.74*320 = -236.8) and the middle of those 66px (y 270) is in the middle of
 // the room (80.5-1.74*270 = -389.3).
 const first=tourShot(stops[0],L);assert.deepEqual([first.x,first.y,first.s,first.cap,first.box,first.crowd,first.near],[-236.8,-389.3,1.74,160,{x:160,y:237,w:160,h:66},true,true]);assert(near(first.from,236.8/1.74/320)&&near(first.span,1/1.74))
 // Ann's plate (ANN: 42px, from its letters) with "tied 1st" on its left (64px, and 7 between): 113px, so 2.3 times, the most a plate is
 // ever drawn. Hers is the first lane, with the line over the finish above it, so nothing above the lane is shown: the lane
 // and the empty 8.5px under it, 52.5px, are 121px at that size, and the words take the other 200. The middle of those 52.5px
 // (y 52.25) is put in the middle of the 121: 60.5-2.3*52.25 = -59.7, which sets the top of the lane on the top of the picture.
 const ann=tourShot(stops[1],L);assert.deepEqual([ann.x,ann.y,ann.s,ann.cap,ann.box,ann.crowd],[-371.7,-59.7,2.3,200,{x:174.7,y:26,w:113,h:52.5},false])
 // Bo's is a middle lane: the lane and both empty edges, 61px, are 140px, and the words take 181.
 const bo=tourShot(stops[2],L);assert.deepEqual([bo.x,bo.y,bo.s,bo.cap,bo.box.h],[-289.6,-141.6,2.3,181,61])
 // Who is still in it: the two columns nearest the finish, as large as the box of the dots lets them be shown whole.
 const reach=tourShot(stops[5],L);assert.deepEqual([reach.x,reach.y,reach.s,reach.cap,reach.box,reach.crowd],[-112,-260.4,1.35,160,{x:106.7,y:202,w:213.3,h:101},true])
 // A game: the camera stays, and the words take the box of the dots, so all four lanes and the line over them are in sight.
 const game=tourShot(stops[6],L);assert.deepEqual(game,{x:0,y:0,s:1,cap:119,box:{x:0,y:26,w:320,h:176},from:0,span:1,crowd:false,near:false});assert.equal(321-game.cap,26+4*44)
 assert.deepEqual(tourShot({kind:'card'},L),{...game,box:null});assert.deepEqual(tourShot({kind:'entry',id:99},L),{...game,box:null},'an entry that is not on the track is not gone to')
 // On Home the small picture is 4*26+42+18 = 164px high. A plate fills the 64px over the words; a game has all of it for its words.
 const M=trackLayout(d.model,{width:320,height:40}),small=stops.map(s=>tourShot(s,M,true))
 assert.deepEqual(small.map(c=>[c.s,c.cap,c.near]),[[1.52,100,true],[2.3,101,true],[2.21,100,true],[2.21,100,true],[2.3,101,true],[1.35,100,true],[1,164,false]])
 // In every state, at every width, on both pictures: between 1 and 2.3 times, the picture's edge never passed, what is looked
 // at in the middle of its room or held at the picture's edge, and the words never given less than their room.
 const weeks=[d,week3(0,{},idle,unplayed),week3(0,{settled:true},done,{},ended),week3(0,{delayed:true}),week3(0,{},idle,{final:false,live:true,away:0,home:0})]
 for(const w of weeks)for(const compact of [false,true])for(const W of [232,260,320,352,412,540,900]){
   const f=FRAME[+compact],lay=trackLayout(w.model,{width:W,height:f.dots}),H=f.first+4*f.lane+f.crowd+f.axis,pit=f.first+4*f.lane
   for(const stop of told(w)){
     const c=tourShot(stop,lay,compact),room=H-c.cap,at=[stop.key,W,compact,JSON.stringify(c)].join(' ')
     assert(c.s>=1&&c.s<=2.3&&c.x<=0&&c.x>=W-c.s*W-.06&&c.y<=0&&c.y>=room-c.s*H-.06,at);assert(c.cap>=(c.near?f.cap:f.low||H)&&room>=0,at);assert(near(c.from,-c.x/c.s/W)&&near(c.span,1/c.s)&&c.from+c.span<=1.001,at)
     if(!c.near){assert.deepEqual([c.x,c.y,c.s,c.crowd],[0,0,1,false],at);continue}
     // What is looked at is in sight: its middle is inside the room over the words.
     const mid=[c.s*(c.box.x+c.box.w/2)+c.x,c.s*(c.box.y+c.box.h/2)+c.y];assert(mid[0]>=0&&mid[0]<=W&&mid[1]>=0&&mid[1]<=room,at)
     assert.equal(c.crowd,stop.kind!=='entry',at)
     if(stop.kind==='entry'){
       // Its own plate is whole, and of every other plate, of the line over the finish and of the dots there is nothing.
       const i=lay.lanes.findIndex(l=>l.id===stop.id),seen=[-c.y/c.s,(room-c.y)/c.s],plate=k=>{const top=f.first+k*f.lane+(f.lane-f.plate)/2;return[top,top+f.plate]}
       assert(plate(i)[0]>=seen[0]&&plate(i)[1]<=seen[1],at);for(let k=0;k<4;k++)if(k!==i)assert(plate(k)[1]<=seen[0]+.25||plate(k)[0]>=seen[1]-.25,at+' shows lane '+k)
       assert(seen[0]>=f.first-.25&&seen[1]<=pit+.25,at)
     }
   }
 }
 // A picture with too few lanes has no room over the words for a plate, and is not toured: two lanes are enough for the full
 // race, and Home's small one needs three.
 const lanes=n=>({lanes:Array(n)});assert.deepEqual([1,2,3,4].map(n=>[tourFits(lanes(n)),tourFits(lanes(n),true)]),[[false,false],[true,false],[true,true],[true,true]])
})
test('left to itself the race shows itself round, a stop every five seconds: the whole race with a frame on what comes next, the way there, the stop, the way back; while a stop is held the script does nothing at all',()=>{
 const s=arena({tour:true}),d=week3(),stops=told(d),time=ms=>[['race','rt-clock',ms,['opacity','opacity']],['home','rt-clock',ms,['opacity','opacity']]]
 const L=trackLayout(d.model,{width:320,height:78}),M=trackLayout(d.model,{width:320,height:40}),shot=(c,ms)=>[c.x+'px',c.y+'px',String(c.s),c.cap+'px',ms+'ms']
 s.show(d,0)
 // The first picture: the whole race, the first stop already written, a frame set on what it looks at, the line that says
 // which part of the track that is, and for each picture one animation of nothing that keeps the time.
 assert.deepEqual([s.tour,s.clocks,s.said(),s.kind(),s.cam(),s.frames],[['pick','pick'],time(900),['First place','2 tied · 2–0','Ann is among them.'],['rt-stop is-first','near'],['-236.8px','-389.3px','1.74','160px','900ms'],0])
 const aim=s.b.one(s.b.race,'rt-pick'),sight=s.b.one(s.b.race,'rt-where').children[0],canvas=s.b.race.tags('canvas')[0],small=s.b.mini.tags('canvas')[0]
 assert.deepEqual([aim.hidden,aim.style,sight.style,canvas.width,small.width],[false,{left:'160px',top:'237px',width:'160px',height:'66px'},{left:'42.53%',width:'57.47%'},320,320])
 const painted=s.paints;s.pass(899);assert.deepEqual([s.tour,s.paints],[['pick','pick'],painted])
 // The camera leaves for the finish. The dots are a bitmap, so they are painted once at the size they are about to be seen
 // (1.74 times: 557 dots of the screen across, and 1.52 times on Home), which is what keeps them round. That one painting
 // serves every later stop: nothing more is painted for the tour until the race changes.
 s.pass(900);assert.deepEqual([s.tour,s.clocks,s.cam()[4],canvas.width,small.width,s.paints,s.frames],[['go','go'],time(1000),'1000ms',557,486,[painted[0]+1,painted[1]+1],0])
 assert.deepEqual(s.dots(s.race.at(-1)),spotsOf(d.model),'the same dots in the same places');s.pass(1899);assert.deepEqual(s.tour,['go','go'])
 // It stands for 2.4 seconds. Nothing is painted, no frame is asked for, and the one thing waiting is the end of that time.
 s.pass(1900);assert.deepEqual([s.tour,s.clocks,s.cam()[4]],[['hold','hold'],time(2400),'2400ms']);const held=s.paints
 s.pass(4299);assert.deepEqual([s.tour,s.paints,s.frames,s.clocks.length,s.said()],[['hold','hold'],held,0,2,['First place','2 tied · 2–0','Ann is among them.']])
 s.pass(4300);assert.deepEqual([s.tour,s.clocks,s.cam()[4]],[['back','back'],time(700),'700ms']);s.pass(4999);assert.deepEqual(s.tour,['back','back'])
 // Five seconds after the first, the next: Ann's plate, in the gold of first place, which she shares. A plate is no bitmap, so nothing is painted for it.
 s.pass(5000);assert.deepEqual([s.tour,s.clocks,s.said(),s.kind(),s.cam(),s.paints],[['pick','pick'],time(900),['Ann','tied 1st','2–0. Can still finish first.'],['rt-stop is-first','near'],['-371.7px','-59.7px','2.3','200px','900ms'],held])
 assert.deepEqual([aim.style,sight.style],[{left:'174.7px',top:'26px',width:'113px',height:'52.5px'},{left:'50.5%',width:'43.48%'}]);s.pass(9999);assert.deepEqual([s.tour,s.paints],[['back','back'],held])
 // And so on round, in the order of the race's story. Each stop is written whole before anything moves and is the same on
 // both pictures; Home's camera is its own.
 const round=[];for(let t=10000;t<35000;t+=5000){s.pass(t);round.push([s.said(),s.kind()[0],s.kind()[1],s.kind(s.b.mini)[1]]);assert.deepEqual(s.said(s.b.mini),s.said());assert.deepEqual(s.tour,['pick','pick'])
   const stop=stops[t/5000];assert.deepEqual([s.cam(),s.cam(s.b.mini)],[shot(tourShot(stop,L),900),shot(tourShot(stop,M,true),900)],stop.key)}
 assert.deepEqual(round,[[['Bo','tied 3rd','1–1, 1 win behind first. Can still finish first.'],'rt-stop','near','near'],[['Cy','tied 3rd','1–1, 1 win behind first. Cannot finish first this week.'],'rt-stop','near','near'],[['Di','7th','0–2, 2 wins behind first. Cannot finish first this week.'],'rt-stop','near','near'],
   [['Still in it','4 of 7','can still finish first. Ann and Bo are among them.'],'rt-stop','near','near'],[['3rd 9:12','CCC 20 · DDD 24','Bo and Di need CCC. Ann and Cy need DDD.'],'rt-stop','wide','wide']])
 // The game: the camera stays on the whole race (nothing to go to), the words take the box of the dots, and on its way in
 // each plate is given its team and what a win of it would do, in place of its place. Home's words stand over all of its picture.
 const needs=(root=s.b.race)=>s.b.lanes(root).map(n=>n.all('rt-tag')[0].children[1].attrs['data-need']),tags=()=>[s.b.race.attrs['data-tags'],s.b.mini.attrs['data-tags']]
 assert.deepEqual([s.cam().slice(0,4),s.cam(s.b.mini).slice(0,4),aim.style,sight.style,tags(),needs()],[['0px','0px','1','119px'],['0px','0px','1','164px'],{left:'0px',top:'26px',width:'320px',height:'176px'},{left:'0%',width:'100%'},['off','off'],['DDD win:\ntied for 1st','CCC win:\ntied for 1st','DDD win:\n1 behind','CCC win:\n1 behind']])
 s.pass(30900);assert.deepEqual([s.tour,tags(),needs(s.b.mini)],[['go','go'],['on','off'],[undefined,undefined,undefined,undefined]]);s.pass(34999);assert.deepEqual([s.tour,tags()],[['back','back'],['on','off']])
 assert.deepEqual(s.tags(),['Ann tied 1st ','Bo tied 3rd ','Cy tied 3rd ','Di 7th '],'the place itself is still there to be read; only what is seen beside the plate changes')
 // Round again, from first place, with the plates' places back. In the whole round the dots were painted that once, and
 // a second round paints nothing at all.
 s.pass(35000);assert.deepEqual([s.tour,s.said(),tags(),s.clocks,s.paints],[['pick','pick'],['First place','2 tied · 2–0','Ann is among them.'],['off','off'],time(900),held])
 s.pass(70000);assert.deepEqual([s.tour,s.said()[0],s.paints,s.frames,canvas.width,small.width],[['pick','pick'],'First place',held,0,557,486])
 // In all of that the picture itself, and all that is read of it, never changed: the tour is for the eye alone.
 assert.deepEqual([s.b.say(),s.left(),s.b.lanes().map(n=>n.attrs['aria-label']),s.steps,s.flow],['2 entries are tied for 1st at 2–0, Ann among them.',['83.33%','50%','50%','16.67%'],['Ann, tied 1st','Bo, tied 3rd, 1 behind','Cy, tied 3rd, 1 behind','Di, 7th, 2 behind'],['',''],['on','on']])
 for(const root of [s.b.race,s.b.mini])for(const cls of ['rt-stop','rt-pick','rt-clock'])assert.equal(s.b.one(root,cls).attrs['aria-hidden'],'true',cls)
 assert.equal(s.b.race.all('pc-sr')[1].textContent,'','nothing was announced');assert.equal(s.b.race.all('pc-sr')[1].attrs['aria-live'],'polite')
})
test('a new score always wins: the tour comes back to the whole race and waits while the score is told, then goes on, first to what the score changed; a check that changed nothing leaves it on its way',()=>{
 const live=()=>[...new Set(s.clocks.map(c=>c[0]))];let s=arena({tour:true})
 // In the middle of a stop (Ann's plate, held) CCC scores: 20 to 27. By hand, Bo and field-003 take first place from Ann and field-001.
 s.show(week3(),0);s.pass(8000);assert.deepEqual([s.tour,s.said()[0]],[['hold','hold'],'Ann'])
 s.show(week3(20,{},{away:27}),20000)
 // At once: no stop, no clock left running, the camera sent home in 0.4s (well inside the second the game has to itself, so the
 // plates set out from a whole race), and the sequence as ever.
 assert.deepEqual([s.tour,s.clocks,s.cam()[4],s.steps,s.frames],[['wait','wait'],[],'400ms',['game','game'],2]);assert(TOUR.home<STEPS.game)
 assert.deepEqual(s.told(),['CCC scored: CCC 27, DDD 24.','CCC 20 27 · DDD 24','CCC scored · 3rd 9:12']);assert.equal(s.b.race.tags('canvas')[0].width,320,'and the dots are painted at their own size again')
 s.run(21000);s.run(22200);s.run(22300);s.run(23100);assert.deepEqual([s.tour,s.steps,s.clocks],[['wait','wait'],['say','say'],[]],'for as long as the score is being told');s.pass(23699);assert.deepEqual(s.tour,['wait','wait'])
 // The sequence is over: the tour goes on from the whole race, first to first place, which passed, and in the new picture's words.
 s.run(23700);assert.deepEqual([s.steps,s.tour,s.said(),s.frames,live()],[['',''],['pick','pick'],['First place','2 tied · 2–0','Bo is among them.'],0,['race','home']])
 s.pass(28700);assert.deepEqual([s.tour,s.said()],[['pick','pick'],['Ann','tied 3rd','1–1, 1 win behind first. Can still finish first.']],'and round from there')
 // A check that changed nothing: the tour is not disturbed, at any part of a stop. The same clock runs on.
 const before=s.clocks;s.show(week3(40,{},{away:27}),40000-11300);assert.deepEqual([s.tour,s.clocks,s.steps],[['pick','pick'],before,['','']])
 // A tracked entry moves and first place stays where it is: the tour goes first to the entry that moved most. By hand, at CCC 27,
 // DDD 31 the lead is DDD's again: Ann and field-001 share first, as at the start; Ann came up two places and Bo went down two.
 s=arena({tour:true});s.show(week3(0,{},{away:27}),0);s.show(week3(20,{},{away:27,home:31}),20000);for(const t of [21000,22200,22300,23100,23700])s.run(t)
 assert.deepEqual([s.tags().slice(0,2),s.said()],[['Ann tied 1st up 2','Bo tied 3rd down 2'],['First place','2 tied · 2–0','Ann is among them.']],'first place passed, so first place is shown first')
 // A score that arrives while the camera is close to the dots: they are painted for the sequence at their own size, not the camera's.
 s=arena({tour:true});s.show(week3(),0);s.pass(2500);assert.deepEqual([s.tour[0],s.b.race.tags('canvas')[0].width],['hold',557]);s.show(week3(20,{},{away:27}),20000);assert.deepEqual([s.tour[0],s.steps[0],s.b.race.tags('canvas')[0].width,s.b.mini.tags('canvas')[0].width],['wait','game',320,320])
 // A tracked entry moves and first place stays where it is: the tour goes first to the entry that moved most. By hand, with
 // these five: field-001 alone has BBB and is 2–0 and first; Ann and Bo (on DDD) are 1–1 and tied 2nd; Cy and Di are 0–2 and tied
 // 4th; the third game is level. Then EEE scores in it, which only Di and field-001 have: field-001 is 3–0 and still first alone,
 // Ann, Bo and Di are 1–2 and tied 2nd (Di up two places), Cy is 0–3 and 5th (down one). Di can still win both open games,
 // and field-001, who shares one of them, would then have no more wins than Di.
 const five=[['Ann','away','home','home'],['Bo','away','home','home'],['Cy','away','away','home'],['Di','away','away','away'],['field-001','home','home','away']].map(([name,...picks],id)=>({id,name,mine:id<4,guess:40+id,picks}))
 s=arena({tour:true});s.show(week3(0,{entries:five},{},{},{live:true,away:0,home:0,clock:'1st 9:00'}),0);s.pass(3000);assert.deepEqual([s.tour,s.said()],[['hold','hold'],['field-001','1st · 2–0','Alone in first place.']])
 s.show(week3(20,{entries:five},{},{},{live:true,away:7,home:0,clock:'1st 5:00'}),20000);assert.deepEqual([s.tour,s.steps,s.first()],[['wait','wait'],['game','game'],['rt-first is-led','||field-001 · 3–0','||1st']]);for(const t of [21000,22200,22300,22900])s.run(t)
 assert.deepEqual([s.steps,s.tags(),s.tour,s.said()],[['',''],['Ann tied 2nd ','Bo tied 2nd ','Cy 5th down 1','Di tied 2nd up 2'],['pick','pick'],['Di','tied 2nd','1–2, 2 wins behind first. Can still finish first.']])
 // A score that moves nobody is told too, and the tour goes to its game. By hand: CCC 20 to 23 with DDD on 24 changes no record.
 s=arena({tour:true});s.show(week3(),0);s.pass(1000);s.show(week3(20,{},{away:23}),20000);assert.deepEqual([s.tour,s.steps,s.told()[0]],[['wait','wait'],['game','game'],'CCC scored: CCC 23, DDD 24.'])
 s.run(21000);s.run(21600);assert.deepEqual([s.steps,s.tour,s.said()],[['',''],['pick','pick'],['3rd 9:12','CCC 23 · DDD 24','Bo and Di need CCC. Ann and Cy need DDD.']])
 // Whatever a stop says is the picture on the page. At the game's own stop a check brings a new clock and nothing else: the
 // words are the new ones at once, with the tour left on its way; nothing of an older picture is ever left standing.
 s.pass(24000);assert.deepEqual([s.tour,s.said()[0]],[['hold','hold'],'3rd 9:12']);const on=s.clocks;s.show(week3(40,{},{away:23,clock:'3rd 8:40'}),24100)
 assert.deepEqual([s.tour,s.clocks,s.said(),s.said(s.b.mini)],[['hold','hold'],on,['3rd 8:40','CCC 23 · DDD 24','Bo and Di need CCC. Ann and Cy need DDD.'],['3rd 8:40','CCC 23 · DDD 24','Bo and Di need CCC. Ann and Cy need DDD.']])
 // A correction that changes no place is said as one on the score line; the stop's words are the corrected ones at once.
 s.show(week3(60,{},{away:20,clock:'3rd 8:40'}),24200);assert.deepEqual([s.steps,s.tour,s.clocks,s.said()[1],s.told()[0]],[['',''],['hold','hold'],on,'CCC 20 · DDD 24','Score corrected: CCC 20, DDD 24.'])
 // A change of the race that is no play (here other scores after a long gap) is the new picture with no sequence: the tour
 // starts again from the whole race, at what changed.
 s.show(week3(200,{},{away:27,clock:'4th 2:00'}),24300);assert.deepEqual([s.steps,s.tour,s.clocks.map(c=>c[2]),s.said()],[['',''],['pick','pick'],[900,900],['First place','2 tied · 2–0','Bo is among them.']]);s.run(24300);s.run(24900)
 // The game ends, and no other is being played: it is told, and after that no game is among the stops.
 s.pass(59000);s.show(week3(220,{},{away:27,...done,clock:''}),60000);assert.deepEqual([s.tour,s.steps,s.told()[0]],[['wait','wait'],['game','game'],'Final: CCC 27, DDD 24.']);s.run(61000);s.run(61600);assert.deepEqual([s.steps,s.tour],[['',''],['pick','pick']])
 const seen=[];for(let t=61600;t<61600+40000;t+=5000){s.pass(t);seen.push(s.said()[0])}assert.deepEqual([...new Set(seen)].sort(),['Ann','Bo','Cy','Di','First place','Still in it'],seen.join())
 // What kind of picture it is comes first when that changes. A hold arrives: the tour starts again with the word about it.
 s=arena({tour:true});s.show(week3(),0);s.pass(7500);assert.deepEqual([s.tour[0],s.said()[0]],['hold','Ann']);s.show(week3(20,{hold:'ruling under review'}),20000)
 assert.deepEqual([s.tour,s.steps,s.said(),s.kind(),s.cam().slice(0,4)],[['pick','pick'],['',''],['Paths to first','On hold','A ruling is under review.'],['rt-stop','wide'],['0px','0px','1','119px']]);assert.equal(s.b.one(s.b.race,'rt-pick').hidden,true,'with nothing to set a frame on')
 // And the week becomes final: who finished first.
 s.pass(27500);s.show(week3(40,{settled:true},done,{},ended),40000);assert.deepEqual([s.tour,s.said(),s.kind()],[['pick','pick'],['field-001','1st · 3–0','Finished first. Official.'],['rt-stop is-first','near']]);s.run(40000);s.run(40600)
 // A second change in the middle of a score being told: the first telling ends where it stands, the second is told, and no
 // stop is passed over. Here the game ends as it stood, which is about nothing the tour still has a stop for, so what the
 // first was about (first place, which had passed) is still what it shows first.
 s=arena({tour:true});s.show(week3(),0);s.pass(7500);s.show(week3(20,{},{away:27}),20000);s.run(21600);assert.deepEqual([s.tour,s.steps],[['wait','wait'],['move','move']])
 s.show(week3(40,{},{away:27,...done,clock:''}),22000);assert.deepEqual([s.steps,s.tour,s.told()[0],s.tags().slice(0,2)],[['game','game'],['wait','wait'],'Final: CCC 27, DDD 24.',['Ann tied 3rd ','Bo tied 1st ']]);s.run(23000);s.run(23600)
 assert.deepEqual([s.steps,s.tour,s.said()],[['',''],['pick','pick'],['First place','2 tied · 2–0','Bo is among them.']]);s.pass(28600);assert.equal(s.said()[0],'Ann')
 // The last game ends as it stood. No place changes and first place does not pass, yet the week is now over: after the
 // telling the tour starts again with who finished first, not with whoever was next in turn (Bo, after Ann).
 s=arena({tour:true});s.show(week3(0,{},done,{},{live:true,away:10,home:7,clock:'4th 1:00'}),0);s.pass(7500);assert.deepEqual([s.tour,s.said()],[['hold','hold'],['Ann','tied 2nd','2–1, 1 win behind first. Can still finish first.']])
 s.show(week3(20,{settled:true},done,{},ended),20000);assert.deepEqual([s.tour,s.steps,s.told()[0]],[['wait','wait'],['game','game'],'Final: EEE 10, FFF 7.']);s.run(21000);s.run(21600)
 assert.deepEqual([s.tour,s.steps,s.said(),s.kind()],[['pick','pick'],['',''],['field-001','1st · 3–0','Finished first. Official.'],['rt-stop is-first','near']])
 // Turned on its side in the middle of a score being told: the telling ends, the picture is laid out again as it stands, and
 // the tour goes on with what the score changed. No stop is passed over.
 s=arena({tour:true});Object.assign(s.b.race.tags('canvas')[0],{clientWidth:320,clientHeight:78});Object.assign(s.b.mini.tags('canvas')[0],{clientWidth:0,clientHeight:0})
 s.show(week3(),0);s.pass(7500);s.show(week3(20,{},{away:27}),20000);s.run(21600);assert.deepEqual([s.tour,s.steps],[['wait','off'],['move','']])
 s.b.race.tags('canvas')[0].clientWidth=700;s.resized();assert.deepEqual([s.tour,s.steps,s.frames,s.said(),s.clocks.map(c=>c[2])],[['pick','off'],['',''],0,['First place','2 tied · 2–0','Bo is among them.'],[900]])
 // Another week arrives in the middle of a score being told: the telling ends and the new week's tour begins, once for each
 // picture and from its own first stop. The picture that is going away is not aimed at first.
 s=arena({tour:true});s.show(week3(),0);s.pass(7500);s.show(week3(20,{},{away:27}),20000);s.run(21600);const sofar=s.made;s.show(week3(0,{key:'next'}),22000)
 assert.deepEqual([s.tour,s.steps,s.said(),s.made-sofar,s.clocks.map(c=>c[2])],[['pick','pick'],['',''],['First place','2 tied · 2–0','Ann is among them.'],2,[900,900]])
 // A clock that did not end when its time was up, as on a page that slept, is not waited for beyond the next check: the tour
 // starts again from the whole race. One that is merely late is left to end.
 const sleepy=arena({tour:true});sleepy.show(week3(),0);sleepy.pass(2500);sleepy.show(week3(20),1900+2400+CHECK);assert.deepEqual([sleepy.tour,sleepy.clocks.map(c=>c[2]),sleepy.said()[0]],[['hold','hold'],[2400,2400],'First place'])
 sleepy.show(week3(40),1900+2400+CHECK+1);assert.deepEqual([sleepy.tour,sleepy.clocks.map(c=>c[2]),sleepy.said()[0]],[['pick','pick'],[900,900],'Ann'])
 // Another week is another tour, from its beginning, wherever the last one was; and no week, no tour and no clock.
 const again=arena({tour:true});again.show(week3(),0);again.pass(7500);assert.equal(again.said()[0],'Ann');again.show(week3(0,{key:'next'}),8000);assert.deepEqual([again.tour,again.said()[0]],[['pick','pick'],'First place'])
 const other=week3(0,{key:'next'},idle,unplayed),opens=tourStops(other.model,other.games)[0];s.show(other,110000)
 assert.deepEqual([s.tour,s.said(),opens.name,opens.line],[['pick','pick'],[opens.name,opens.fact,opens.line],'AAA at BBB','First kickoff. All 7 entries stand level.']);s.b.draw(null);assert.deepEqual([s.tour,s.clocks],[['off','off'],[]])
})
test('a touch, a key or the focus hands the picture to the person: the camera comes home at once, everything is pressed as ever, and after fifteen seconds of rest the tour goes on; Pause stops the tour with all other motion, by the one control',()=>{
 let s=arena({tour:true});const d=week3(),names=()=>[...new Set(s.clocks.map(c=>c[0]+' '+c[2]))].sort().reverse()
 // A touch while the camera is away (Bo's plate, held): home in 0.4s, and for that moment the scene takes no press.
 s.show(d,0);s.pass(12000);assert.deepEqual([s.tour,s.said()[0]],[['hold','hold'],'Bo']);s.b.race.onpointerdown()
 assert.deepEqual([s.tour,names(),s.cam()[4]],[['home','hold'],['race 400','home 2400'],'400ms'],'that picture alone: Home goes on by itself')
 // Then the picture is theirs: whole and still, for fifteen seconds from the last touch. A lane is pressed and says itself, as ever.
 s.pass(12400);assert.deepEqual([s.tour[0],names()[0]],['rest','race 15000']);s.b.lanes()[2].onclick();assert.deepEqual([s.b.lanes().map(n=>n.attrs['aria-pressed']),s.tour[0]],[['false','false','true','false'],'rest']);assert.match(s.b.say(),/^Cy is tied for 3rd with 3 others at 1–1, 1 win behind first\./)
 s.pass(20000);s.b.race.onpointerdown();assert.deepEqual([s.tour[0],s.clocks.find(c=>c[0]==='race')[2]],['rest',15000]);s.pass(34999);assert.equal(s.tour[0],'rest','a touch during the rest starts the fifteen seconds again')
 // It goes on by itself, first to what was pressed, and then round as before. What was pressed stays pressed.
 s.pass(35000);assert.deepEqual([s.tour[0],s.said(),s.b.lanes()[2].attrs['aria-pressed']],['pick',['Cy','tied 3rd','1–1, 1 win behind first. Cannot finish first this week.'],'true']);s.pass(40000);assert.equal(s.said()[0],'Di')
 // A touch while the whole race is in sight needs no way home: the rest begins at once, and a pile is pressed like a lane.
 s.b.race.onpointerdown();assert.deepEqual([s.tour[0],s.clocks.find(c=>c[0]==='race')[2]],['rest',15000]);s.b.cols()[1].onclick();assert.equal(s.b.say(),'4 entries are 1 win behind first. Bo and Cy are among them.')
 // At every part of a stop, by a touch or by any key: never a stop left standing, never two clocks. A camera already on its
 // way back is given the rest of that way (0.7s in all), so the picture is whole before it can be pressed.
 for(const [ms,part] of [[100,'pick'],[1000,'go'],[2500,'hold'],[4500,'back']])for(const how of ['tap','key']){
   s=arena({tour:true});s.show(d,0);s.pass(ms);assert.equal(s.tour[0],part);if(how==='tap')s.b.race.onpointerdown();else s.b.race.onkeydown({key:'Tab'})
   assert.deepEqual([s.tour[0],s.clocks.filter(c=>c[0]==='race').map(c=>c[2])],part==='pick'?['rest',[15000]]:['home',[part==='back'?500:400]],part+' '+how);s.pass(ms+15000+(part==='back'?500:400));assert.deepEqual([s.tour[0],s.said()[0]],['pick','Ann'],part+' '+how)
 }
 // The focus coming into the picture does the same. Whoever came by keyboard and is still inside it is left alone for as long
 // as they stay there; once the focus is elsewhere the tour goes on.
 s=arena({tour:true});s.show(d,0);s.pass(2500);const lane=s.b.lanes()[0],keyed={matches:query=>query===':focus-visible'},tapped={matches:()=>false}
 lane.focus();s.b.race.heard.focusin({target:keyed});assert.equal(s.tour[0],'home');s.pass(2900);assert.equal(s.tour[0],'rest');s.pass(17900);assert.deepEqual([s.tour[0],s.clocks.find(c=>c[0]==='race')[2]],['rest',15000],'still inside: another rest')
 s.pass(40000);assert.equal(s.tour[0],'rest');s.b.heading.focus();s.pass(47900);assert.deepEqual([s.tour[0],s.said()[0]],['pick','Ann']);s.pass(53400)
 // A lane that was only tapped keeps the focus too, and that holds nothing up.
 lane.focus();s.b.race.onpointerdown();s.b.race.heard.focusin({target:tapped});s.pass(53400+15400);assert.equal(s.tour[0],'pick')
 // A touch during a score being told ends the sequence, as before, and the rest begins.
 s=arena({tour:true});s.show(d,0);s.show(week3(20,{},{away:27}),20000);assert.deepEqual([s.tour,s.steps],[['wait','wait'],['game','game']]);s.b.race.onpointerdown();assert.deepEqual([s.tour,s.steps,names()],[['rest','wait'],['','game'],['race 15000']])
 // Pause: one control for everything that moves. The tour stops where the whole race is, with no clock; Play starts it from there.
 s=arena({tour:true});s.show(d,0);s.pass(2500);const pause=s.b.one(s.b.race,'rt-pause'),small=s.b.one(s.b.mini,'rt-pause')
 assert.deepEqual([s.b.race.all('rt-pause').length,s.b.mini.all('rt-pause').length,pause.hidden,small.hidden,small.tag,small.type,small.textContent,small.attrs['aria-label']],[1,1,false,false,'button','button','Pause','Pause the motion of the race'],'Home moves by itself for longer than five seconds, so the control is there too')
 pause.onclick();assert.deepEqual([s.tour,s.flow,s.clocks,s.cam()[4],pause.textContent,small.textContent,small.attrs['aria-label']],[['held','held'],['held','held'],[],'400ms','Play','Play','Play the motion of the race'])
 s.pass(60000);assert.deepEqual([s.tour,s.clocks],[['held','held'],[]]);s.show(week3(20,{},{away:27}),60000);assert.deepEqual([s.tour,s.steps,s.frames],[['held','held'],['',''],0],'paused, a score is the new picture and nothing more')
 small.onclick();assert.deepEqual([s.tour,s.flow,pause.textContent,s.said()],[['pick','pick'],['on','on'],'Pause',['First place','2 tied · 2–0','Bo is among them.']],'either control is the same switch')
 // On Home a press on the control is not a press on the picture: it does not open the race.
 let opened=0;const open=s.b.one(s.b.mini,'rt-open');open.click=()=>opened++;s.b.mini.onclick({target:small});s.b.mini.onclick({target:open});assert.equal(opened,0);s.b.mini.onclick({target:s.b.one(s.b.mini,'rt-say')});assert.equal(opened,1)
 // The tour moves in every state of the week, so the control is there in every state: before kickoff, and when every game is final.
 for(const w of [week3(0,{},idle,unplayed),week3(0,{settled:true},done,{},ended),week3(0,{delayed:true})]){s=arena({tour:true});s.show(w,0);assert.deepEqual([s.tour,s.flow,s.b.one(s.b.race,'rt-pause').hidden,s.b.one(s.b.mini,'rt-pause').hidden],[['pick','pick'],['off','off'],false,false],w.model.state)
   s.b.one(s.b.race,'rt-pause').onclick();assert.deepEqual([s.tour,s.flow,s.clocks],[['held','held'],['off','off'],[]],w.model.state)}
})
test('where nothing may move the tour is not there: reduced motion, a hidden page, a picture out of sight or on another tab of the app, a device that asks for less, a screen that cannot keep up, a browser that cannot cut the picture to its box. No clock is left running, and it starts again from the whole race',()=>{
 const d=week3(),running=s=>s.clocks.map(c=>c[0]+' '+c[2]).sort().reverse()
 // Stillness asked for: no camera and nothing that changes by itself, ever; no clock is so much as started; nothing to pause when
 // no game is being played. The whole race stands, and everything the tour would say is read by pressing, as before.
 let s=arena({calm:true,tour:true});s.show(d,0);s.pass(60000);assert.deepEqual([s.tour,s.clocks,s.flow,s.frames],[['off','off'],[],['off','off'],0]);assert.deepEqual(s.said(),['','',''])
 assert.deepEqual([s.b.one(s.b.race,'rt-pause').hidden,s.b.one(s.b.mini,'rt-pause').hidden],[true,true]);s.b.lanes()[1].onclick();assert.match(s.b.say(),/^Bo is tied for 3rd with 3 others at 1–1, 1 win behind first\. .*Can still finish first\.$/)
 assert.equal(s.b.cards()[0].attrs['aria-label'],'CCC at DDD, live, 20 to 24, 3rd 9:12');s.show(week3(20,{},{away:27}),60000);assert.deepEqual([s.tour,s.steps,s.frames,s.clocks],[['off','off'],['',''],0,[]])
 // The wish for stillness arrives in the middle of a stop.
 s=arena({tour:true});s.show(d,0);s.pass(2500);s.wish.calm=true;s.b.race.onkeydown({key:'Tab'});s.hide(false);assert.deepEqual([s.tour,s.clocks],[['off','off'],[]])
 // A hidden page: over at once, wherever it was. Seen again, it starts from the whole race with the next stop.
 s=arena({tour:true});s.show(d,0);s.pass(2500);assert.deepEqual([s.tour,running(s)],[['hold','hold'],['race 2400','home 2400']]);s.hide();assert.deepEqual([s.tour,s.clocks,s.cam()[4]],[['off','off'],[],'400ms'])
 s.pass(600000);assert.deepEqual([s.tour,s.clocks],[['off','off'],[]]);s.show(week3(20),600000);assert.deepEqual([s.tour,s.clocks],[['off','off'],[]],'a check on a hidden page starts nothing');s.hide(false);assert.deepEqual([s.tour,running(s),s.said()[0]],[['pick','pick'],['race 900','home 900'],'Ann'])
 // Scrolled out of sight: that picture alone, and back in sight it goes on.
 s.sight(0,false);assert.deepEqual([s.tour,running(s)],[['off','pick'],['home 900']]);s.sight(0,true);s.sight(1,false);assert.deepEqual([s.tour,running(s)],[['pick','off'],['race 900']]);s.sight(1,true);assert.deepEqual(s.tour,['pick','pick'])
 // On another tab of the app a picture has no box: no tour there; when its tab is shown it starts.
 s=arena({tour:true});const [big,small]=[s.b.race.tags('canvas')[0],s.b.mini.tags('canvas')[0]];Object.assign(big,{clientWidth:320,clientHeight:78});Object.assign(small,{clientWidth:0,clientHeight:0})
 s.show(d,0);assert.deepEqual([s.tour,running(s)],[['pick','off'],['race 900']]);s.pass(2500);Object.assign(big,{clientWidth:0,clientHeight:0});Object.assign(small,{clientWidth:320,clientHeight:40});s.resized();assert.deepEqual([s.tour,running(s)],[['off','pick'],['home 900']])
 // Turned on its side in the middle of a stop: laid out for the new width, and the tour starts again from the whole race there.
 s.pass(5000);assert.equal(s.tour[1],'hold');small.clientWidth=700;s.resized();assert.deepEqual([s.tour[1],running(s),s.cam(s.b.mini)[2]],['pick',['home 900'],String(tourShot(told(d)[1],trackLayout(d.model,{width:700,height:40}),true).s)])
 // The device asks for less (data saving, or a low battery that is not charging): no tour, though a score is still told.
 s=arena({tour:true,saveData:true});s.show(d,0);assert.deepEqual([s.tour,s.clocks,s.b.one(s.b.race,'rt-pause').hidden],[['off','off'],[],false]);s.show(week3(20,{},{away:27}),20000);assert.deepEqual([s.tour,s.steps],[['off','off'],['game','game']])
 const battery={charging:false,level:.15,addEventListener(name,f){this[name]=f}};s=arena({tour:true,battery});s.show(d,0);assert.deepEqual(s.tour,['off','off']);battery.charging=true;battery.chargingchange();assert.deepEqual([s.tour,running(s)],[['pick','pick'],['race 900','home 900']])
 s.pass(2500);battery.charging=false;battery.chargingchange();assert.deepEqual([s.tour,s.clocks],[['off','off'],[]])
 // A screen that cannot keep up with motion is shown none.
 s=arena({tour:true});s.wish.slow=true;s.show(d,0);assert.deepEqual([s.tour,s.clocks],[['off','off'],[]])
 // A browser that cannot cut the scene to the picture's box, or keep time for an animation, has no tour and none of its parts:
 // the race as it was, with nothing on Home to pause because nothing there moves for long.
 s=arena();s.show(d,0);assert.deepEqual([s.tour,s.clocks,s.b.race.className,s.b.mini.className],[[undefined,undefined],[],'rt','rt rt-mini'])
 for(const cls of ['rt-stop','rt-pick','rt-clock'])assert.deepEqual([s.b.race.all(cls).length,s.b.mini.all(cls).length],[0,0],cls);assert.deepEqual([s.b.race.all('rt-view').length,s.b.mini.all('rt-pause').length,s.b.race.all('rt-pause').length],[1,0,1])
 s.b.race.onpointerdown();s.b.race.onkeydown({key:'Tab'});assert.equal(s.b.race.heard,undefined,'and it listens for nothing more')
 // With one tracked entry there is no room over the words for a plate, and with two there is on Standings and not on Home.
 for(const [n,want] of [[1,['off','off']],[2,['pick','off']],[3,['pick','pick']]]){s=arena({tour:true});s.show(week3(0,{entries:four.filter(e=>!e.mine||e.id<n)}),0);assert.deepEqual([s.tour,s.b.one(s.b.mini,'rt-pause').hidden],[want,want[1]==='off'],n+' tracked')}
 // Nothing here keeps a timer, asks for a frame or the network, or stores a thing: the only time kept is the animation's.
 const track=readFileSync(new URL('./field-track.js',import.meta.url),'utf8'),own=track.slice(track.indexOf('\n  const trip='),track.indexOf('\n  function draw('))
 // It reads one thing from the page: how much of the picture is out of sight. That is one function, asked once, where a stop
 // is written before it starts; the parts of a stop, and everything that runs in a frame, never ask it.
 assert(own.length>2000);assert.doesNotMatch(own,/requestAnimationFrame|setTimeout|setInterval|Date\.now\(\)\s*[-+]|fetch|Storage|getBoundingClientRect|offset(?:Width|Height)|client(?:Width|Height)|scroll/,'the tour asks for no frame, measures nothing itself and scrolls nothing')
 assert.equal([...track.matchAll(/\bhidden\(\)/g)].length,2,'the measure and the one place that asks it');assert.match(own,/\n  function aimAt\(\)\{\n    const n=stops\.length,[^\n]*,out=hidden\(\)\n/)
 const measure=track.slice(track.indexOf('\n  function hidden(){'),track.indexOf('\n  // ---- The tour (tourStops, tourShot)'));assert.equal([...track.matchAll(/getBoundingClientRect/g)].length,2);assert.equal([...measure.matchAll(/getBoundingClientRect/g)].length,2,'the picture and a bar over it, read nowhere else')
 assert.doesNotMatch(measure,/scroll|style|setAttribute|setProperty/,'and reading it changes nothing')
 assert.equal([...track.matchAll(/\.animate\(/g)].length,1);assert.match(own,/const ticking=trip\.clock=clock\.animate\(\[\{opacity:0\},\{opacity:0\}\],\{duration:ms\}\)/);assert.equal([...own.matchAll(/\bpaint\(/g)].length,1,'and paints once for a stop that shows the dots, never while one is held')
})
// Scores can land at every check. Ten seconds apart, each is told to its end, and the stop about what it changed is held for its
// whole time before the next one begins: nothing is cut short, nothing is left running, and no score is passed over.
test('a score at every check, ten seconds apart: each is told whole, the stop about it is held to its end, and the next one finds nothing still running',()=>{
 const total=STEPS.game+STEPS.move+STEPS.pass+STEPS.say,stop=TOUR.pick+TOUR.go+TOUR.hold+TOUR.back;assert(total+stop<=CHECK,'a telling and one whole stop fit between two checks')
 const s=arena({tour:true});s.show(week3(),0);let away=20,home=24
 for(let k=1;k<=12;k++){
  const at=k*CHECK;if(k%2)away+=7;else home+=7
  s.pass(at);assert.deepEqual([s.steps,s.frames],[['',''],0],`before score ${k} nothing is still being told`)
  s.show(week3(at/1000,{},{away,home}),at);assert.deepEqual([s.tour,s.steps,s.told()[0]],[['wait','wait'],['game','game'],`${k%2?'CCC':'DDD'} scored: CCC ${away}, DDD ${home}.`],`score ${k} is told`)
  const steps=[],held=new Map();for(let ms=at;ms<at+CHECK;ms+=100){s.pass(ms);s.run(ms);if(s.steps[0]!==steps.at(-1))steps.push(s.steps[0]);if(s.tour[0]==='hold')held.set(s.said()[0],(held.get(s.said()[0])||0)+100)}
  assert.deepEqual(steps,['game','move','pass','say',''],`score ${k}: every part of the telling, in order`)
  assert.deepEqual([...held],[['First place',TOUR.hold]],`score ${k}: the stop about who is first now is held for its whole time`)
  assert.deepEqual([s.told()[0],s.b.lanes()[1].attrs['aria-label'].split(',')[1].trim()],[`${k%2?'CCC':'DDD'} scored: CCC ${away}, DDD ${home}.`,k%2?'tied 1st':'tied 3rd'],`score ${k}: Bo, who has CCC, is where the score puts them`)
 }
})
// A slow answer: the page skips the checks that fall while one is still out, so two pictures can be up to thirty seconds apart.
test('a slow answer does not lose a score: with one or two checks skipped it is still told as a play, and past thirty seconds it is only the new picture',()=>{
 for(const [gap,steps] of [[CHECK,['game','game']],[2*CHECK,['game','game']],[NEAR,['game','game']],[NEAR+1000,['','']]]){const s=arena({tour:true});s.show(week3(),0);s.pass(gap);s.show(week3(gap/1000,{},{away:27}),gap);assert.deepEqual(s.steps,steps,`${gap/1000} s apart`)}
})
// ---- What a browser found on simulated phones (30 December 2026), each held here by numbers.
// The widths: the page has 16px on either side, and the pane of the full race 14px more. So on a 320px phone the full race is
// 260px wide and the small one on Home 288px.
test('a name of up to eight letters is whole on its plate, whatever its letters; a plate is held on the track by half of its own width, so the edge never cuts it, a short name stays on its column, and its place fits beside it at 320px',()=>{
 // THADDEUS in the face's own advances, in thousandths of the size: 332+380+389+372+372+327+368+338 = 2878, and eight spaces of
 // 40 are 3198. At 20px that is 63.96px and with 14px of padding 77.96: 2px more than the 76px it had. At 18px, 57.56 and 10:
 // 67.56, 4px more than 64. It is now given 80 and 70 (rounded up, and 2px for a screen that rounds each letter).
 assert.deepEqual(PLATE,[{size:20,pad:14,most:108},{size:18,pad:10,most:96}]);assert.equal(332+380+389+372+372+327+368+338+8*40,3198)
 assert.deepEqual([plateWidth('Thaddeus'),plateWidth('Thaddeus',true),plateWidth('thaddeus')],[Math.ceil(14+3198*20/1000)+2,Math.ceil(10+3198*18/1000)+2,80]);assert.deepEqual([plateWidth('Thaddeus'),plateWidth('Thaddeus',true)],[80,70])
 // Eight of the widest letter are whole on both pictures; a sign the list does not hold counts as the widest; the other real
 // names and a usual one of eleven letters are whole; and a name too long for the most is given the most, where the sheet ends it in an ellipsis.
 assert.deepEqual([plateWidth('WWWWWWWW'),plateWidth('WWWWWWWW',true),plateWidth('MMMMMMMM'),plateWidth('ÆÆÆÆÆÆÆÆ')],[105,92,100,105]);for(const compact of [false,true])assert(plateWidth('WWWWWWWW',compact)<=PLATE[+compact].most)
 // The widest usual name of eleven letters on Home lost its last ones for 1px (run 5, 30 December 2026): BARTHOLOMEW needs
 // 93, and 106 on the full race; it is given both with 2px to spare.
 assert.deepEqual(['D.C.','JC','DJS','Christopher','Bartholomew'].map(n=>[plateWidth(n),plateWidth(n,true)]),[[41,34],[29,24],[37,31],[100,88],[108,95]]);assert.deepEqual([plateWidth('WWWWWWWWW'),plateWidth('Wolverhampton W',true)],[108,96])
 // On a 320px phone, in every column the track can have there: the plate is all on the track; where it is no wider than its
 // column it is all on its column; and beside it, on the side the lane puts it, there is room for "tied 218th" (66px in the
 // full race's 13px, 59px in Home's 12px, measured from the text face; "no picks" is shorter) after the 7px between them.
 for(const [W,compact,label] of [[260,false,66],[288,true,59]])for(const name of ['JC','D.C.','Thaddeus','WWWWWWWW','Bartholomew'])for(const n of [3,4,5,6])for(let i=0;i<n;i++){
   const x=(i+.5)/n,w=plateWidth(name,compact),c=Math.min(W-w/2,Math.max(w/2,x*W)),at=`${name} in column ${i+1} of ${n}, ${W}px`
   assert(c-w/2>=0&&c+w/2<=W,at+': on the track');if(w<=W/n)assert(c-w/2>=i*W/n-1e-9&&c+w/2<=(i+1)*W/n+1e-9,at+': on its column')
   assert((x>.5?c-w/2:W-c-w/2)-7>=label,at+': room for its place')
 }
 // The page does as counted. Thaddeus is first, alone in the last of five columns, 52px wide on a 260px track: the plate is held
 // 40px from the edge (half of its 80), where the 38px it had cut 2px of it; JC, two wins behind, stands on the middle of its column.
 const entries=[['Thaddeus','home','home','home','home'],['JC','home','home','away','away'],...Array.from({length:6},(_,i)=>['field-'+i,'away','away',i%2?'away':'home','away'])].map(([name,...picks],id)=>({id,name,mine:id<2,guess:40,picks}))
 const games=Array.from({length:4},()=>({home:7,away:3,final:true})),model=fieldRace({key:'p',entries,designated:-1,games}),lay=trackLayout(model,{width:260,height:78})
 assert.deepEqual([lay.n,lay.lanes.map(l=>[l.name,l.x,l.flip,l.place])],[5,[['Thaddeus',.9,true,'1st'],['JC',.5,false,'2nd']]])
 const b=board({rect:()=>null});b.draw(model);const spot=n=>n.all('rt-spot')[0].style.left,plate=n=>n.all('rt-tag')[0].children[0].style.maxWidth
 assert.deepEqual([b.lanes().map(spot),b.lanes().map(plate),b.lanes(b.mini).map(spot),b.lanes(b.mini).map(plate)].map(String),['clamp(2em,90%,calc(100% - 2em)),clamp(0.725em,50%,calc(100% - 0.725em))','4em,1.45em','clamp(1.9444em,90%,calc(100% - 1.9444em)),clamp(0.6667em,50%,calc(100% - 0.6667em))','3.8889em,1.3333em'])
 // The tour's camera asks the same width: on that track Thaddeus's plate ends at the track's edge (260), with "1st" on its left.
 const shot=tourShot({kind:'entry',id:0},lay);assert.deepEqual([shot.box.x+shot.box.w,shot.box.w],[260,80+7+8*3])
})
test('on a short phone the words of a stop stand at the foot of what is in sight, over the page\'s menu, and the camera has the room over them; where there is no room the tour rests; the page is read once before each stop and nothing on it changes height or scrolls',()=>{
 // By hand, on Standings: the header (82px), the strip (57), the week (61) and, in the pane, its padding, the race's head and its
 // score line (10+32+44+2) put the picture 288px down the page. With four lanes it is 321px high, so its foot is at 609. The menu
 // is 52px at the foot of the screen. A 375x667 or 390x844 phone shows all of it; 360x640 hides 21px, 320x568 hides 93, 375x553 hides 108.
 assert.deepEqual(SHORT,[{snug:138,over:119},{snug:0,over:117}])
 const d=week3(),stops=told(d),H=321,down=288,hides=(h)=>Math.max(0,down+H-(h-52)),kinds=stops.map(s=>s.kind);assert.deepEqual(kinds,['first','entry','entry','entry','entry','reach','lanes'])
 assert.deepEqual([[375,667],[390,844],[360,640],[320,568],[375,553]].map(([,h])=>hides(h)),[0,0,21,93,108])
 const screen=(w,h)=>{const L=trackLayout(d.model,{width:w-60,height:78}),foot=hides(h);return stops.map(s=>tourShot(s,L,false,foot?{top:0,foot}:null))}
 // Nothing hidden: every stop is as it was, to the last number, and says nothing of sight.
 for(const [w,h] of [[375,667],[390,844]]){const L=trackLayout(d.model,{width:w-60,height:78});assert.deepEqual(screen(w,h),stops.map(s=>tourShot(s,L)),w+'x'+h);for(const c of screen(w,h))assert(!('lift' in c)&&!('snug' in c)&&!('over' in c))}
 for(const [w,h] of [[360,640],[320,568],[375,553]]){
   const foot=hides(h),seen=H-foot,L=trackLayout(d.model,{width:w-60,height:78}),at=w+'x'+h
   screen(w,h).forEach((c,i)=>{
     const stop=stops[i],where=at+' '+stop.key,room=seen-c.cap
     // The words end where the menu begins and are whole above it: their foot is lifted by what is hidden, and they are never
     // given less than their own room. What is not words is the camera's.
     assert.equal(c.lift,foot,where);assert(c.cap<=seen,where+': the words are all in sight');assert(c.cap>=(c.over?SHORT[0].over:c.snug?SHORT[0].snug:c.near?160:119),where+': and have their room')
     if(c.near){
       // The camera: between 1 and 2.3 times, never past the picture's edge, and what the words are about is in the room.
       assert(c.s>=1&&c.s<=2.3&&c.x<=0&&c.x>=L.width-c.s*L.width-.06&&c.y<=0&&c.y>=room-c.s*H-.06,where)
       assert(room>=55,where+': a lane and a quarter at least');const mid=(room/2-c.y)/c.s,half=room/c.s/2
       if(stop.kind==='entry'){const i=L.lanes.findIndex(l=>l.id===stop.id),top=26+i*44+8.5;assert(top>=mid-half-.3&&top+27<=mid+half+.3,where+': its plate is whole in the room')}
       // The dots are shown from their foot up: the line under them, where the piles stand, is in the room.
       else assert(26+4*44+78<=mid+half+.3&&26+4*44+78-40>=mid-half-.3,where+': the foot of the dots is in the room')
     }
   })
 }
 // 360x640 hides less than the line over the finish is high: the words keep their size, and a stop on the whole race moves the
 // scene up by that line, so all four lanes are in sight and the words take what is under them (26+119-21 = 124px).
 assert.deepEqual(screen(360,640).map(c=>[c.near,!!c.snug,!!c.over]),[...Array(6).fill([true,false,false]),[false,false,false]]);assert.deepEqual((({x,y,s,cap,lift})=>[x,y,s,cap,lift])(screen(360,640)[6]),[0,-26,1,124,21]);assert.equal(H-21-124,4*44)
 // 320x568 and 375x553: the words at their own size would leave the camera less than the box of the dots (228-160 = 68 and
 // 213-160 = 53, against 101), so they are set smaller and it has 90 and 75. A stop on the whole race cannot show four lanes
 // over its words there, so its words stand over all that is in sight, as on Home, and no plate is marked under them.
 assert.deepEqual(screen(320,568).map(c=>[c.near,!!c.snug,!!c.over,c.cap]),[[true,true,false,138],[true,true,false,138],[true,true,false,138],[true,true,false,138],[true,true,false,138],[true,true,false,138],[false,false,true,228]])
 assert.deepEqual(screen(375,553).map(c=>[c.near,!!c.snug,!!c.over,c.cap]),[...Array(6).fill([true,true,false,138]),[false,false,true,213]])
 // Scrolled under the strip, it is the top that is out of sight: the camera's room starts under it and the words keep their place.
 const L=trackLayout(d.model,{width:320,height:78}),under=tourShot(stops[2],L,false,{top:30,foot:0}),whole=tourShot(stops[2],L);assert.deepEqual([under.lift,under.s,under.cap,Math.round((under.y-whole.y)*10)/10],[0,2.15,160,39.3]);assert(under.y+2.15*78.5>=30&&under.y+2.15*105.5<=321-160,'Bo\'s plate (78.5 to 105.5px down the picture) is drawn between the strip and the words');assert.equal(tourShot(stops[6],L,false,{top:20,foot:0}).cap,119)
 // Less in sight than the words of any stop need: no answer. Home's small picture has no smaller words, so it answers only while its own fit.
 for(const s of stops)assert.equal(tourShot(s,L,false,{top:0,foot:H-118}),null,s.key);assert.deepEqual(stops.map(s=>tourShot(s,L,false,{top:0,foot:H-150})).map(c=>c&&c.cap),[null,null,null,null,null,null,150],'between the two, only a stop on the whole race is shown')
 const M=trackLayout(d.model,{width:320,height:40});assert.deepEqual([tourShot(stops[1],M,true,{top:0,foot:30}).lift,tourShot(stops[1],M,true,{top:0,foot:32}),tourShot(stops[6],M,true,{top:0,foot:47}).cap,tourShot(stops[6],M,true,{top:0,foot:48})],[30,null,117,null])
 // On the page, a 320x568 phone. The picture is 288px down, the menu's top is at 516, and both are read once as each stop is written.
 const s=arena({tour:true}),nav=new Node(s.b.doc,'nav'),plot=s.b.one(s.b.race,'rt-plot'),small=s.b.one(s.b.mini,'rt-plot');let reads=[],y=0,high=568
 s.b.doc.defaultView.innerHeight=568;s.b.doc.querySelector=q=>q==='.bottom-nav'?nav:null
 s.b.doc.rect=n=>{reads.push(n===plot?'race':n===small?'home':n===nav?'menu':n===s.b.strip?'strip':'other');return n===plot?{top:288-y,bottom:609-y,height:321}:n===small?{top:700-y,bottom:864-y,height:164}:n===nav?{top:high-52,bottom:high,height:52}:n===s.b.strip?{top:0,bottom:57,height:57}:{top:0}}
 s.show(d,0);const lift=(root=s.b.race)=>root.style['--rt-lift']
 // The full race's first stop is written with its words lifted by the 93px the menu hides and set smaller, which leaves the
 // camera 228-138 = 90px: the 66px foot of the finish column 1.36 times (90/66), its middle (y 270) in the middle of the
 // room (45-1.36*270 = -322.2), the finish at the right edge (320-1.36*320 = -115.2). Home's picture is under the screen
 // altogether, so Home rests and nothing of it moves.
 assert.deepEqual([s.tour,s.kind(),s.cam().slice(0,4),lift(),s.said()],[['pick','rest'],['rt-stop is-first','snug'],['-115.2px','-322.2px','1.36','138px'],'93px',['First place','2 tied · 2–0','Ann is among them.']])
 assert.deepEqual(reads,['race','strip','menu','home','strip','menu'],'each picture, and the bars that can stand over it, once');assert.equal(lift(s.b.mini),undefined)
 // Through the whole stop, five seconds, the page is not read again; the next stop reads it once more.
 reads=[];s.pass(4999);assert.deepEqual([s.tour,reads],[['back','rest'],[]]);s.pass(5000);assert.deepEqual([s.tour[0],reads,s.kind(),lift()],['pick',['race','strip','menu'],['rt-stop is-first','snug'],'93px'])
 // Round to the game: its words stand over all that is in sight (228px), and the plates are not marked under them.
 s.pass(30000);assert.deepEqual([s.tour[0],s.said()[0],s.kind(),s.cam().slice(0,4),lift()],['pick','3rd 9:12',['rt-stop','wide'],['0px','0px','1','228px'],'93px']);s.pass(30900);assert.deepEqual([s.tour[0],s.b.race.attrs['data-tags']],['go','off'])
 // The reader scrolls the picture clear of the menu (by 100px): the next stop is as it always was, with nothing lifted.
 y=100;s.pass(35000);assert.deepEqual([s.tour[0],s.kind(),s.cam().slice(0,4),lift()],['pick',['rt-stop is-first','near'],['-236.8px','-389.3px','1.74','160px'],'0px'])
 // Scrolled on until the strip covers most of it (the picture's top 240px above the screen's): no room for any words, so the
 // tour rests with the whole race in sight, and after its rest it looks once more.
 y=528;s.pass(40000);assert.deepEqual([s.tour[0],s.clocks.filter(c=>c[0]==='race').map(c=>c[2])],['rest',[TOUR.rest]]);reads=[];s.pass(40000+TOUR.rest-1);assert.deepEqual(reads.filter(r=>r==='race'),[]);y=100;s.pass(40000+TOUR.rest);assert.deepEqual([s.tour[0],lift()],['pick','0px'])
 // Nothing was asked to scroll, and no height was written: the tour writes its own marks and the camera's place, no more.
 assert.deepEqual(Object.keys(s.b.race.style).filter(k=>!k.startsWith('--rt-')),['setProperty']);assert.deepEqual(Object.keys(s.b.one(s.b.race,'rt-stop').style),[])
 // Home, with the foot of its picture under the menu. By 30px: its words are lifted too. By 40px there is no room over them for
 // a plate, so it goes on to the one stop whose words stand over all that is in sight (the game, 124px). By 48px: it rests.
 const home=(cut)=>{const t=arena({tour:true}),box=t.b.one(t.b.mini,'rt-plot'),bar=new Node(t.b.doc,'nav');t.b.doc.defaultView.innerHeight=568;t.b.doc.querySelector=()=>bar;t.b.doc.rect=n=>n===box?{top:516+cut-164,bottom:516+cut,height:164}:n===bar?{top:516,bottom:568,height:52}:{top:0};t.show(d,0);return[t.tour[1],t.b.mini.style['--rt-lift'],t.b.mini.style['--rt-cap']]}
 assert.deepEqual([home(0),home(30),home(40),home(48)],[['pick','0px','100px'],['pick','30px','100px'],['pick','40px','124px'],['rest',undefined,undefined]])
})
test('the state beside the title and beside the leader is one or two words in every state of the week, so it fits at 320px; the reason for a hold is a sentence, under the full race in its note and on Home on the line under the dots',()=>{
 const small=[{id:1,name:'One',mine:true,guess:44,picks:['home','home']},{id:2,name:'Two',mine:true,guess:47,picks:['home','home']},{id:3,name:'Three',mine:true}],games=[{home:3,away:0,final:true},{home:24,away:20,live:true}]
 const held=hold=>fieldRace({key:'k',entries:small,designated:1,games,hold}),why={'game on hold':'A game is on hold and counts for nobody.','rulings unavailable':'The pool’s rulings cannot be read right now.','ruling under review':'A ruling is under review.'}
 // The widest words the state has ever been are "Not started" and "Provisional", 11 letters. With one of those the head is,
 // by measure of the faces: on Standings at 320px (260 wide, parts 6px apart) the title 77 + 105 + "604 entries" 65 + 12 = 259;
 // on Home (288 wide) the title 66 + 105 + 12 leaves the control 105, where its words take two lines. "On hold" is 75px:
 // 77+75+65+12 = 229 of 260, and on Home 66+75+12 = 153, which leaves the control its one line (131px of 135).
 for(const hold of Object.keys(why)){
   const w=stateWords(held(hold));assert.deepEqual([w.mark,w.hold],['On hold',why[hold]],hold);assert.match(w.says,new RegExp('^Live projection: .* '+why[hold].replace(/[.]/g,'\\.')+'$'))
   // Standings says why in the note under its picture. Home has no note: there it stands on the line under the dots, and in the picture's text.
   const b=board();b.draw(held(hold));assert.deepEqual([b.one(b.race,'rt-state').textContent,b.one(b.mini,'rt-state').textContent,b.lead.children[1].textContent],['On hold','On hold','On hold'],hold)
   assert(b.one(b.race,'rt-note').textContent.includes(why[hold]));assert.equal(b.one(b.mini,'rt-axis').textContent,why[hold]);assert.equal(b.one(b.race,'rt-axis').textContent,'Wins behind first place. Each dot is one entry.','the full race keeps its line for the columns')
   assert(b.mini.all('pc-sr')[0].textContent.endsWith(' '+why[hold]),'and it is read');assert(!b.race.all('pc-sr')[0].textContent.includes(why[hold]),'once: the full race\'s note is read as it is')
   assert(why[hold].length<=44,'one line of Home\'s 288px at 12px: the longest is 242px')
 }
 // A reason the page does not know is still a sentence, and no state of the week is marked with more than eleven letters.
 assert.deepEqual([stateWords(held('x')).mark,stateWords(held('x')).hold,stateWords(held('')).mark,stateWords(held('')).hold],['On hold','Paths to first are on hold: x.','Live',''])
 const over=[{home:3,away:0,final:true},{home:24,away:20,final:true}],marks=[fieldRace({key:'k',entries:small,designated:1,games:[{},{}]}),held(''),held('ruling under review'),fieldRace({key:'k',entries:small,designated:1,games,delayed:true}),fieldRace({key:'k',entries:small,designated:1,games,delayed:true,hold:'rulings unavailable'}),
   fieldRace({key:'k',entries:small,designated:1,games:over,settled:true,hold:'ruling under review'}),fieldRace({key:'k',entries:small,designated:1,games:over,settled:true}),fieldRace({key:'k',entries:small,designated:1,games:over,recorded:true})].map(m=>stateWords(m).mark)
 assert.deepEqual(marks,['Not started','Live','On hold','Delayed','Delayed','Provisional','Final','Final']);assert(marks.every(m=>m.length<=11&&m.split(' ').length<=2))
 // With no hold Home's line is the one about the columns, and while a score is told it is the game, as before.
 const b=board();b.draw(held(''));assert.equal(b.one(b.mini,'rt-axis').textContent,'Wins behind first place. Each dot is one entry.');assert(!/hold|ruling/.test(b.mini.all('pc-sr')[0].textContent))
 const open=b.one(b.mini,'rt-open');assert.deepEqual([open.textContent,open.parentNode.children.map(n=>n.className||n.tag)],['Open the race',['h3','rt-state','rt-open']],'the head is the title, the state and the control, as it was')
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
 // On the page: the same card through a lead change has the same rows, each with its sentence and its mark.
 const b=board(),draw=(away,home,sec)=>{const d=week3(sec,{},{},other(away,home));b.draw(d.model,undefined,{games:d.games,whatIf:d.whatIf});return b.cards().find(c=>/^CCC at DDD/.test(c.attrs['aria-label'])).all('rt-if')[0].children.map(p=>[p.className,p.children[1].textContent,p.all('pc-sr').length])}
 const rows=draw(0,3,0);assert.deepEqual(rows,[['rt-if-head','',0],['rt-on-home','Ann',1],['rt-on-away','Bo',1],['rt-on-home','Cy',1],['rt-on-away','Di',1]])
 for(const [i,[away,home]] of scores.entries())assert.deepEqual(draw(away,home,10*(i+1)),rows,away+' to '+home)
})
test('a record is never broken at its dash, and the time of the last check is never cut: "No change." goes under it whole',()=>{
 // A word joiner after the dash, where a sentence may wrap: the same words to read, and no line can end in "11–".
 assert.equal(unbroken('D.C. is 1st at 11–2. In final games only: 9–2.'),'D.C. is 1st at 11–\u20602. In final games only: 9–\u20602.');assert.equal(unbroken('Tied 1st – nobody leads, 3rd–4th, 10–'),'Tied 1st – nobody leads, 3rd–4th, 10–','only between two numbers');assert.equal(read(unbroken('11–2')),'11–2')
 const b=board(),m=fieldRace({key:'k',entries:[{id:1,name:'One',mine:true,guess:44,picks:['home','home']},{id:2,name:'Two',guess:47,picks:['home','away']}],designated:1,games:[{home:3,away:0,final:true},{home:24,away:20,live:true}]})
 b.draw(m);const raw=n=>n.textContent
 // The sentence under each race, the sentence of a followed row, and the line of a stop of the tour.
 assert.equal(raw(b.one(b.race,'rt-say')),'One is 1st at 2–\u20600.');assert.equal(raw(b.one(b.mini,'rt-say')),'One is 1st at 2–\u20600.');assert.equal(b.say(),'One is 1st at 2–0.')
 b.list.children[1].onclick();assert.match(raw(b.list.children[1].children[2]),/^Two is 2nd of 2 at 1–\u20601, 1 win behind first\./);assert.match(raw(b.one(b.race,'rt-say')),/ at 1–\u20601, /)
 const s=arena({tour:true});s.show(week3(),0);s.pass(5000);assert.equal(s.b.one(s.b.race,'rt-stop').children[3].textContent,'2–\u20600. Can still finish first.');assert.deepEqual(s.said().slice(1),['tied 1st','2–0. Can still finish first.'])
 // What is not a sentence that wraps keeps its text as it was: a row's own record is one line by the sheet, a lane's name is read.
 assert.equal(raw(b.list.children[1].children[1]),'1–1 · 1 behind');assert.doesNotMatch(b.lanes()[0].attrs['aria-label'],/\u2060/)
 // The strip's one line wraps on a 320px phone beside "Provisional" (run 5: "1st: field-0245, 11–" and "2" under it).
 assert.equal(raw(b.lead.children[0]),'1st: One, 2–\u20600')
 // A check that changed nothing: the space inside "No change." does not break, so the two lines the sheet allows are the time and that.
 const t=arena();t.show(week3(0),0);t.show(week3(10),10000);assert.match(t.told(),/^Checked [\d:]+(?:\s[AP]M)?\. No\u00a0change\.$/);assert.equal(t.told().split(' ').at(-1),'No\u00a0change.')
})
test('between two windows of games, with nothing being played, the race says "So far" and never "Live", on both pictures and in the strip',()=>{
 const entries=[{id:1,name:'One',mine:true,guess:44,picks:['home','home']},{id:2,name:'Two',mine:true,guess:47,picks:['home','away']},{id:3,name:'Three',guess:40,picks:['away','home']}],soon='2026-12-08T01:15:00Z'
 const week=(last,playing,extra={})=>Object.assign(fieldRace({key:'k',entries,designated:1,games:[{home:3,away:0,final:true},last],stamp:iso(0),...extra}),playing==null?{}:{playing})
 const quiet=week({kickoff:soon},false),on=week({home:0,away:0,live:true},true),words=stateWords(quiet)
 assert.equal(quiet.state,'live');assert.deepEqual([words.kind,words.mark,words.says],['between','So far','No game is being played right now, so this is the week so far. Not official until every game is final.']);assert.deepEqual([stateWords(on).kind,stateWords(on).mark],['live','Live'])
 const b=board(),marks=()=>[b.strip.attrs['data-state'],b.lead.children[1].textContent,b.race.attrs['data-state'],b.one(b.race,'rt-state').textContent,b.mini.attrs['data-state'],b.one(b.mini,'rt-state').textContent]
 b.draw(quiet);assert.deepEqual(marks(),['between','So far','between','So far','between','So far']);assert.match(b.one(b.race,'rt-note').textContent,/^No game is being played right now, so this is the week so far\./);assert.doesNotMatch(b.race.textContent+b.mini.textContent+b.strip.textContent,/\bLive\b|in progress/)
 // The kickoff of the next game changes the word by itself, with no score yet, and its last whistle changes it back.
 assert.notEqual(racePrint(quiet),racePrint(on));b.draw(on);assert.deepEqual(marks(),['live','Live','live','Live','live','Live']);b.draw(quiet);assert.deepEqual(marks().slice(0,2),['between','So far'])
 // A game that begins at 0–0 counts for nobody yet, so nothing else in the model changes: the word still does.
 const first=(last,playing)=>Object.assign(fieldRace({key:'k',entries,designated:0,games:[{home:3,away:0,final:true},last],stamp:iso(0)}),{playing}),still=first({kickoff:soon},false),begun=first({home:0,away:0,live:true},true)
 assert.deepEqual(still.rows,begun.rows);assert.notEqual(racePrint(still),racePrint(begun));b.draw(still);assert.equal(marks()[3],'So far');b.draw(begun);assert.equal(marks()[3],'Live')
 const waits=stateWords(week({kickoff:soon},false,{hold:'game on hold'}));assert.equal(waits.kind,'live');assert.match(waits.says,/^Live projection: .* A game is on hold and counts for nobody\.$/,'a hold keeps its own words')
 // Only a week that is under way with nothing on hold is "so far": every other state keeps its own word, whatever is being played.
 assert.equal(stateWords(week({kickoff:soon},false,{hold:'game on hold'})).mark,'On hold');assert.equal(stateWords(week({kickoff:soon},false,{delayed:true})).mark,'Delayed');assert.equal(stateWords(week({home:0,away:3,final:true},false,{settled:true})).mark,'Final');assert.equal(stateWords(week({home:24,away:20,live:true},null)).mark,'Live','a model that does not say is read as before')
 assert(words.mark.length<=11&&words.mark.split(' ').length<=2)
})
test('what the keyboard brings into sight stops clear of the strip, which is as tall as its words make it; without the strip there is no room to keep',()=>{
 const watched=[];const b=board({defaultView:{scrollBy(){},requestAnimationFrame:f=>f(),ResizeObserver:class{constructor(f){this.f=f}observe(node,how){watched.push([node,how,this.f])}}}})
 const [,how,seen]=watched.find(([node])=>node===b.strip),room=tall=>{b.strip.offsetHeight=tall;seen();return b.doc.documentElement.style.scrollPaddingTop}
 // The border box: its own padding and rule stand over the page as well. 16px is the ring and what Safari leaves of a field.
 assert.deepEqual(how,{box:'border-box'});assert.deepEqual([room(57),room(76),room(0),room(57)],['73px','92px','','73px'],'one line, one more for the entry followed, gone on Survivor, and back')
})
test('a sequence that no frame came to end is ended by the next check, also by one that changed nothing',()=>{
 // Seen once in run 5 (30 December 2026), with three other browsers at work: two scores at once stayed in the first part for nine seconds.
 const s=arena(),model=(home,other,n)=>({model:fieldRace({key:'k',entries:small,designated:1,games:[{home:other,away:0,live:true},{home,away:20,live:true}],stamp:iso(n)}),games:[{teams:['AAA','BBB'],home:other,away:0,live:true},{teams:['CCC','DDD'],home,away:20,live:true}]})
 s.show(model(24,3,0),0);s.show(model(27,10,10),10000);assert.equal(s.steps[0],'game');assert.equal(s.b.say(),'2 entries are tied for 1st at 2–0, One and Two among them.')
 // No frame comes. A check two seconds later leaves the sequence alone; the one after its time is up ends it in the picture as it stands.
 s.show(model(27,10,12),12000);assert.equal(s.steps[0],'game');s.show(model(27,10,20),20000);assert.deepEqual([s.steps[0],s.b.say()],['','Two is 1st at 2–0.'])
})
