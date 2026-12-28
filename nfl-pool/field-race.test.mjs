import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fieldRace} from './field-race.js'
import {fieldBoard} from './field-board.js'
import {MIN_COL,CHECK,NEAR,STEPS,trackLayout,crowdText,columnSentence,raceGames,racePrint,raceStory,storyLines,raceMotion,leadLine,stateWords,entrySentence,raceSentence,outlookShort,tiesOf} from './field-track.js'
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
 assert.deepEqual(said(model(24,{delayed:true})),['2 tied for 1st at 2–0','Delayed']);assert.deepEqual(said(model(24,{hold:'game on hold'})),['2 tied for 1st at 2–0','Live · game on hold'])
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
   for(const line of card.lines)for(const name of line.who.replace(' and ',', ').split(', ')){
     const e=four.find(x=>x.name===name);lines++
     assert.deepEqual([line.away,line.home,line.pick],[words(A,e.id),words(H,e.id),e.picks[card.index]],`${card.away}-${card.home}: ${name}`)
     assert.equal(line.text,line.away===line.home?`${line.who}: ${line.away} either way.`:line.pick==='home'?`${line.who}: ${line.home} if ${card.home} wins, ${line.away} if ${card.away} wins.`:`${line.who}: ${line.away} if ${card.away} wins, ${line.home} if ${card.home} wins.`)
   }
 }
 assert.equal(lines,8)
 // Worked by hand: with HOU ahead JC and one field entry are 2–0; an IND win makes D.C., Thaddeus and two field entries 2–0 instead.
 assert.deepEqual(said.cards[0].lines.map(l=>l.text),['D.C. and Thaddeus: tied for 1st if IND wins, 1 behind if HOU wins.','JC: tied for 1st if HOU wins, 1 behind if IND wins.','DJS: 1 behind if IND wins, 2 behind if HOU wins.'])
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
   if(tag==='canvas'&&doc.ink)this.getContext=()=>doc.ink}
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
 focus(){this.ownerDocument.activeElement=this}
 getBoundingClientRect(){return this.ownerDocument.rect?.(this)??{top:0}} getClientRects(){return [1]} scrollIntoView(){this.shown=true}
 // Every node under this one with that class, or of that tag, in the page's order.
 all(cls){return this.children.flatMap(c=>[...(c.className.split(' ').includes(cls)?[c]:[]),...c.all(cls)])}
 tags(tag){return this.children.flatMap(c=>[...(c.tag===tag?[c]:[]),...c.tags(tag)])}
}
function board(setup={}){
 const doc={createElement:tag=>new Node(doc,tag),querySelector:()=>null,defaultView:{scrollBy(){},requestAnimationFrame:f=>f()},...setup}
 doc.root=new Node(doc,'main');const pane=new Node(doc,'section'),strip=new Node(doc,'aside'),home=new Node(doc,'div');doc.root.append(strip,pane,home)
 const draw=fieldBoard(pane,strip,'Group',home),[race,games,heading,tools,count,list]=pane.children,[input,filter]=tools.children,[lead,summary]=strip.children
 const one=(root,cls)=>root.all(cls)[0]
 return {draw,pane,strip,home,race,games,heading,input,filter,count,list,lead,summary,doc,mini:home.children[0],one,rows:()=>list.children.map(n=>n.children.map(c=>c.textContent)),show(i){filter.selectedIndex=i;filter.onchange()},find(text){input.value=text;input.oninput()},
   lanes:(root=race)=>root.all('rt-lane'),cols:()=>race.all('rt-col'),say:(root=race)=>one(root,'rt-say').textContent,cards:()=>games.all('rt-game')}
}
test('the board draws first place in one line, every row in plain words, the filters and what a press follows',()=>{
 const b=board(),names=()=>b.rows().map(r=>r[0]);b.draw(model(24))
 // The strip: who is first and what kind of picture it is, and nothing else. Everyone tied for first is counted.
 assert.deepEqual(b.strip.children.map(n=>n.tag),['button','div']);assert.deepEqual(b.lead.children.map(n=>n.textContent),['2 tied for 1st at 2–0','Live']);assert.equal(b.strip.attrs['data-state'],'live')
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
 assert.deepEqual(b.lead.children.map(n=>n.textContent),['1st: Two, 2–0','Live']);assert.deepEqual(names().slice(0,3),['1st  Two · Group','2nd  One · Group','3rd  field-001'])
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
 b.draw(model(24,{hold:'game on hold'}));assert.equal(b.lead.children[1].textContent,'Live · game on hold')
 b.draw(fieldRace({key:'k',entries:small,designated:1,games:[{},{home:20,away:20,live:true}]}));assert.deepEqual([b.lead.hidden,b.lead.children.map(n=>n.textContent),b.lead.className],[false,['Under way and level: nobody leads yet','Live'],''])
 b.draw(fieldRace({key:'k',entries:small,designated:1,games:[{},{}]}));assert.deepEqual([b.lead.hidden,b.lead.children.map(n=>n.textContent)],[false,['No scores yet','Not started']],'one line before the first score too')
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
 const lane=n=>[n.tag,n.attrs['aria-label'],n.className,n.all('rt-spot')[0].style.left,n.attrs['aria-pressed']]
 assert.deepEqual(b.lanes().map(lane),[['button','One, tied 1st','rt-lane is-first is-flip','clamp(38px,83.33%,calc(100% - 38px))','false'],['button','Two, tied 1st','rt-lane is-first is-flip','clamp(38px,83.33%,calc(100% - 38px))','false'],
   ['button','Three, no picks','rt-lane is-none','clamp(38px,16.67%,calc(100% - 38px))','false']])
 assert.deepEqual(b.lanes().map(n=>n.all('rt-tag')[0].textContent),['One tied 1st ','Two tied 1st ','Three no picks '])
 // A pile is a button as wide as its column that says who is in it.
 assert.deepEqual(b.cols().map(n=>[n.tag,n.textContent,n.attrs['aria-label'],n.style.left,n.style.width]),[['button','2','1 entry is 2 wins behind first. Three is among them.','0%','33.33%'],
   ['button','1','1 entry is 1 win behind first.','33.33%','33.33%'],['button','0','3 entries are level on wins with first place. One and Two are among them.','66.67%','33.33%']])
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
 assert.equal(b.mini.className,'rt rt-mini');assert.deepEqual(b.lanes(b.mini).map(n=>[n.tag,n.all('rt-tag')[0].textContent,n.all('rt-spot')[0].style.left]),[['div','One tied 1st ','clamp(32px,83.33%,calc(100% - 32px))'],['div','Two tied 1st ','clamp(32px,83.33%,calc(100% - 32px))'],['div','Three no picks ','clamp(32px,16.67%,calc(100% - 32px))']])
 assert.equal(b.say(b.mini),b.say());assert.equal(b.mini.all('rt-col').length,0)
 const open=b.one(b.mini,'rt-open');assert.deepEqual([open.tag,open.textContent,open.attrs['data-view-target'],open.parentNode.className],['button','Open the race','standings','rt-head'])
 let opened=0;open.click=()=>opened++;b.mini.onclick({target:b.lanes(b.mini)[0]});b.mini.onclick({target:open});assert.equal(opened,1,'a press on the picture is one press on the control, and the control is not pressed twice')
 // Before the first score the lanes stand at the start and no pile is offered; nothing claims a place.
 b.draw(fieldRace({key:'k',entries:small,designated:1,games:[{},{}]}))
 assert.deepEqual([b.cols().length,b.one(b.race,'rt-first').textContent,b.one(b.race,'rt-first').className,b.one(b.race,'rt-axis').textContent],[0,'First place: open 1st','rt-first','Nobody has moved yet. Each dot is one entry.'])
 assert.deepEqual(b.lanes().map(n=>[n.attrs['aria-label'],n.all('rt-spot')[0].style.left]),[['One, at the start','clamp(38px,7.14%,calc(100% - 38px))'],['Two, at the start','clamp(38px,7.14%,calc(100% - 38px))'],['Three, no picks','clamp(38px,7.14%,calc(100% - 38px))']])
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
 assert.deepEqual(rows,[[['If CCC wins','true'],['','true'],['If DDD wins','true']],[['tied for 1st','true'],['One and Two','true'],['tied for 1st','true'],['One and Two: tied for 1st either way.','pc-sr']]])
 assert.equal(card.all('rt-if')[0].children[1].className,'rt-on-home','the result they need is marked, and said in the line above')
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
 assert.deepEqual(s.b.lanes().map(tag),['One 2nd down 1','Two 1st ','Three no picks '],'how many places, in words beside the place; Two is still first');assert.deepEqual(s.b.lanes().map(n=>n.attrs['aria-label']),['One, 2nd, level on wins, moved down 1 place','Two, 1st','Three, no picks'],'and the same in the lane\'s own name for whoever cannot see it');assert.equal(s.b.race.all('pc-sr')[1].textContent,'One is now 2nd, level on wins.')
 assert.deepEqual(s.b.lanes(s.b.mini).map(tag),['One 2nd down 1','Two 1st ','Three no picks ']);assert.equal(s.b.mini.all('pc-sr')[1].textContent,'','Home does not announce it a second time')
 // The next refresh changes nothing: the mark goes, the announcement is not made again, and nothing is painted.
 const painted=s.paints;s.b.draw(model(27));assert.deepEqual([s.b.lanes().map(tag),s.paints,s.frames,s.b.race.all('pc-sr')[1].textContent],[['One 2nd ','Two 1st ','Three no picks '],painted,0,'One is now 2nd, level on wins.']);assert.equal(s.b.lanes()[0].attrs['aria-label'],'One, 2nd, level on wins')
 // And back: up.
 s.b.draw(model(24));s.run(590);assert.equal(s.frames,2,'a frame timed before the start is the start, not a step back');s.run(1200);assert.equal(s.frames,0);assert.deepEqual(s.b.lanes().map(tag),['One tied 1st up 1','Two tied 1st ','Three no picks ']);assert.equal(s.b.lanes()[0].attrs['aria-label'],'One, tied 1st, moved up 1 place');assert.equal(s.b.race.all('pc-sr')[1].textContent,'One is now tied 1st.')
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
// ---- The race in motion (field-track.js): what one score check changed, told once and in order, and what runs between checks.
// Two tracked entries on either side of the game being played, which is the tiebreak game: Ann needs DDD and Bo needs CCC.
// By hand, at CCC 20, DDD 24: Ann 2–0 and 1st, field-001 2nd, Bo 1–1 and 3rd, one win behind. At CCC 27, DDD 24: Bo 2–0 and 1st,
// field-003 2nd, field-001 3rd, Ann 1–1 and 4th, one win behind, field-002 0–2. First place passes from Ann to Bo.
const iso=sec=>new Date(Date.UTC(2026,11,7,1,0,sec)).toISOString()
const pair=[['Ann',41,true,'home'],['Bo',47,true,'away'],['field-001',60,false,'home'],['field-002',50,false,'home'],['field-003',30,false,'away']].map(([name,guess,mine,side],id)=>({id,name,guess,mine,picks:[id===3?'away':'home',side]}))
const duel=(away,home,sec,o={},game={})=>{const input={key:'d',entries:pair,designated:1,losses:true,stamp:sec==null?undefined:iso(sec),games:[{teams:['AAA','BBB'],home:3,away:0,final:true},{teams:['CCC','DDD'],home,away,live:true,clock:'3rd 9:12',tiebreak:true,...game}],...o};return{model:fieldRace(input),games:input.games}}
test('a play is told only between two current pictures one check apart, from what the numbers show; anything else is the new picture and no story',()=>{
 assert.equal(CHECK,20000);assert.equal(NEAR,30000)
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
function arena({calm=false,battery=null,saveData=false}={}){
 const race=[],mini=[],heard={},sized=[],sighted=[],wish={calm};let frames=[],arcs=null,time=0,ids=0
 const ink={setTransform(){},clearRect(x,y,w,h){arcs=[];(h===78?race:mini).push(arcs)},beginPath(){},moveTo(){},fill(){},arc(x,y){arcs.push([Math.round(x*10)/10,Math.round(y*10)/10,ink.fillStyle])}}
 const view={scrollBy(){},performance:{now:()=>time},requestAnimationFrame:f=>{frames.push([++ids,f]);return ids},cancelAnimationFrame(id){frames=frames.filter(([n])=>n!==id)},
   matchMedia:query=>({matches:wish.calm&&/reduce/.test(query)}),getComputedStyle:()=>({getPropertyValue:name=>name}),Date:{now:()=>Date.parse(iso(0))+time},
   ResizeObserver:class{constructor(f){sized.push(f)}observe(){}},IntersectionObserver:class{constructor(f){sighted.push(f)}observe(){}},
   navigator:{connection:{saveData},...(battery?{getBattery:()=>({then(f){f(battery);return {catch(){}}}})}:{})}}
 const b=board({ink,hidden:false,addEventListener(name,f){(heard[name]||=[]).push(f)},defaultView:view})
 for(const root of [b.race,b.mini])root.style.setProperty=(k,v)=>{root.style[k]=v}
 const dots=p=>p.map(([x,y])=>[x,y]).sort(),gold=p=>p.filter(a=>a[2]==='--ff-gold').map(([x,y])=>[x,y])
 return {b,race,mini,wish,dots,gold,show(d,ms){if(ms!=null)time=ms;b.draw(d.model,undefined,{games:d.games,whatIf:null})},run(ms){time=ms;const due=frames;frames=[];for(const [,f] of due)f(ms)},
   hide(on=true){b.doc.hidden=on;for(const f of heard.visibilitychange||[])f()},sight(i,on){sighted[i]([{isIntersecting:on}])},resized(){for(const f of sized)f()},
   get frames(){return frames.length},get paints(){return [race.length,mini.length]},get steps(){return [b.race.attrs['data-step']||'',b.mini.attrs['data-step']||'']},get flow(){return [b.race.attrs['data-flow'],b.mini.attrs['data-flow']]},
   news:()=>b.one(b.race,'rt-news'),told:()=>{const play=b.one(b.race,'rt-play'),check=b.one(b.race,'rt-check');return play.hidden?check.textContent:[play.attrs['aria-label'],...play.children.map(l=>l.textContent)]},
   left:(root=b.race)=>b.lanes(root).map(n=>/,([\d.]+%),/.exec(n.all('rt-spot')[0].style.left)[1]),tags:(root=b.race)=>b.lanes(root).map(n=>n.all('rt-tag')[0].textContent),cls:(root=b.race)=>b.lanes(root).map(n=>n.className),
   first:()=>{const p=b.one(b.race,'rt-first');return [p.className,...p.children.map(c=>[c.className,c.attrs['aria-hidden']??'',c.textContent].join('|'))]}}
}
const spotsOf=(m,height=78,across=0)=>trackLayout(m,{width:320,height,across}).dots.map(d=>[Math.round(d.x*10)/10,Math.round(d.y*10)/10]).sort()
const leadSpot=(m,height=78)=>trackLayout(m,{width:320,height}).dots.filter(d=>d.kind==='lead').map(d=>[Math.round(d.x*10)/10,Math.round(d.y*10)/10])
test('a score is told once and in order: the game, who moves, first place passing in gold, the sentence; what is read is the new picture from the first moment',()=>{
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
 // What is read is the new picture already: each lane's own name, the sentence, the dots counted, and what is announced.
 assert.deepEqual(s.b.lanes().map(n=>n.attrs['aria-label']),['Ann, 4th, 1 behind, moved down 3 places','Bo, 1st, moved up 2 places']);assert.equal(s.b.say(),'Bo is 1st at 2–0.')
 assert.deepEqual(s.b.race.all('pc-sr').map(n=>n.textContent),['Of 5 entries, by wins behind: 2 are level on wins with first place, 2 are 1 behind, 1 is 2 behind.','CCC scored: CCC 27, DDD 24. Ann is now 4th, 1 behind. Bo is now 1st.'])
 // The strip does as the race does: what it reads is the new holder at once, what is seen is the last one, and it is not marked yet.
 const strip=()=>[s.b.lead.className,...s.b.lead.children.map(n=>[n.className,n.attrs['aria-hidden']??'',n.textContent].join('|'))]
 assert.deepEqual([strip(),s.b.strip.attrs['data-pass'],s.b.lead.attrs['aria-live']],[['first is-held','||1st: Bo, 2–0','ff-was|true|1st: Ann, 2–0','ff-state||Live'],undefined,'polite'])
 // Home is read as it stands too: its words are the new ones from the start, and only its plates and its gold wait their turn.
 assert.deepEqual([s.left(s.b.mini),s.tags(s.b.mini),s.cls(s.b.mini),s.b.say(s.b.mini),s.b.one(s.b.mini,'rt-axis').textContent],[['83.33%','50%'],['Ann 4th down 3','Bo 1st up 2'],['rt-lane is-first is-flip','rt-lane'],'Bo is 1st at 2–0.','CCC scored: CCC 27, DDD 24.'])
 assert.deepEqual([s.b.mini.all('rt-news').length,s.b.mini.all('rt-pause').length],[0,0])
 s.run(19990);assert.deepEqual([s.steps,s.left(),s.frames],[['game','game'],['83.33%','50%'],2],'a frame timed a moment before the start is the start, not the end')
 s.run(20999);assert.deepEqual([s.steps,s.left(),s.frames],[['game','game'],['83.33%','50%'],2],'the game has a second to itself')
 // Who moves: the plates run to their places, the dots with them, and the place beside each plate counts through the places between.
 s.run(21000);assert.deepEqual([s.steps,[s.b.race.attrs['data-glide'],s.b.mini.attrs['data-glide']],s.left(),s.left(s.b.mini)],[['move','move'],['on','on'],['50%','83.33%'],['50%','83.33%']])
 assert.deepEqual([s.tags(),s.cls(),s.dots(s.race.at(-1))],[['Ann 1st ','Bo 3rd '],['rt-lane is-first','rt-lane is-flip'],spotsOf(a.model)],'no mark and no new gold before anything has arrived')
 s.run(21600);assert.deepEqual(s.tags(),['Ann 3rd ','Bo 2nd '],'half way: 1st to 4th is at 3rd, 3rd to 1st is at 2nd')
 const half=s.dots(s.race.at(-1));assert.notDeepEqual(half,spotsOf(a.model));assert.notDeepEqual(half,spotsOf(z.model));assert.deepEqual(s.gold(s.race.at(-1)).length,1)
 assert.deepEqual(s.b.lanes().map(n=>n.attrs['aria-label']),['Ann, 4th, 1 behind, moved down 3 places','Bo, 1st, moved up 2 places'],'what is read never counts');assert.deepEqual(s.tags(s.b.mini),['Ann 4th down 3','Bo 1st up 2'])
 s.run(22200);assert.deepEqual([s.steps,s.tags(),s.cls(),s.dots(s.race.at(-1))],[['move','move'],['Ann 4th down 3','Bo 1st up 2'],['rt-lane is-first','rt-lane is-flip'],spotsOf(z.model)],'arrived: the place, how many places up or down, and the gold not yet passed')
 assert.notDeepEqual(s.gold(s.race.at(-1)),leadSpot(z.model));const landed=s.paints;s.run(22250);assert.deepEqual(s.paints,landed,'once the dots are there nothing is painted until the gold passes')
 // First place passes: the plates and the dot change ink, the line over the finish names the new holder, the strip is marked once.
 s.run(22300);assert.deepEqual([s.steps,s.cls(),s.cls(s.b.mini),s.gold(s.race.at(-1)),s.gold(s.mini.at(-1))],[['pass','pass'],['rt-lane','rt-lane is-first is-flip'],['rt-lane','rt-lane is-first is-flip'],leadSpot(z.model),leadSpot(z.model,40)])
 assert.deepEqual([s.first(),strip(),s.b.strip.attrs['data-pass']],[['rt-first is-led','||Bo · 2–0','||1st'],['first','||1st: Bo, 2–0','ff-state||Live'],'on'])
 // The sentence, and then it is over: no frame is left, nothing is set to glide, and the picture is the one that was read all along.
 s.run(23100);assert.deepEqual([s.steps,s.frames,s.b.strip.attrs['data-pass']],[['say','say'],2,'on']);s.run(23699);assert.equal(s.frames,2)
 const done=s.paints;s.run(23700);assert.deepEqual([s.steps,s.frames,[s.b.race.attrs['data-glide'],s.b.mini.attrs['data-glide']],s.b.strip.attrs['data-pass']],[['',''],0,['off','off'],'off'])
 assert.deepEqual([s.left(),s.tags(),s.cls(),s.dots(s.race.at(-1)),s.dots(s.mini.at(-1)),s.paints],[['50%','83.33%'],['Ann 4th down 3','Bo 1st up 2'],['rt-lane','rt-lane is-first is-flip'],spotsOf(z.model),spotsOf(z.model,40),[done[0]+1,done[1]+1]])
 assert.deepEqual(s.told(),['CCC scored: CCC 27, DDD 24.','CCC 20 27 · DDD 24','CCC scored · 3rd 9:12'],'the game stays on the score line until the next check')
 // The same check handed over again changes nothing. The next check, with no change, takes the game and the marks away and says so.
 s.show(z,24000);assert.deepEqual([s.tags(),s.told()[0],s.frames,s.paints],[['Ann 4th down 3','Bo 1st up 2'],'CCC scored: CCC 27, DDD 24.',0,[done[0]+1,done[1]+1]])
 s.show(duel(27,24,40),40000);assert.deepEqual([s.tags(),s.tags(s.b.mini),s.frames,s.paints,s.steps],[['Ann 4th ','Bo 1st '],['Ann 4th ','Bo 1st '],0,[done[0]+1,done[1]+1],['','']])
 assert.match(s.told(),/^Checked \d{1,2}:\d\d:40(?: [AP]M)?\. No change\.$/);assert.equal(s.b.one(s.b.mini,'rt-axis').textContent,'Wins behind first place. Each dot is one entry.');assert.equal(s.b.lanes()[0].attrs['aria-label'],'Ann, 4th, 1 behind')
 assert.equal(s.b.race.all('pc-sr')[1].textContent,'CCC scored: CCC 27, DDD 24. Ann is now 4th, 1 behind. Bo is now 1st.','and nothing is announced for it')
 // A score that changes the race (the tiebreak total) and moves nobody: its game, then the sentence. Nobody is shown moving, no
 // mark is made, the gold stays, and the dots are painted once, when it is over.
 const quietly=s.paints;s.show(duel(34,24,60),60000);assert.deepEqual([s.steps,s.frames,s.told()[0],s.tags(),s.left(),s.first(),strip(),s.paints],[['game','game'],2,'CCC scored: CCC 34, DDD 24.',['Ann 4th ','Bo 1st '],['50%','83.33%'],['rt-first is-led','||Bo · 2–0','||1st'],['first','||1st: Bo, 2–0','ff-state||Live'],quietly])
 s.run(60999);assert.deepEqual(s.steps,['game','game']);s.run(61000);assert.deepEqual([s.steps,s.b.strip.attrs['data-pass'],[s.b.race.attrs['data-glide'],s.b.mini.attrs['data-glide']]],[['say','say'],'off',['off','off']]);s.run(61599);assert.equal(s.frames,2)
 s.run(61600);assert.deepEqual([s.steps,s.frames,s.paints,s.dots(s.race.at(-1))],[['',''],0,[quietly[0]+1,quietly[1]+1],spotsOf(duel(34,24,60).model)])
})
test('a tap ends the sequence at once in the picture as it stands, and so does the next change, which is then told from what is true',()=>{
 const final=s=>[s.steps[0],s.left(),s.tags(),s.cls(),s.first(),s.b.lead.className,s.b.lead.children.map(n=>n.textContent)]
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
 assert.deepEqual([s.b.lead.className,s.b.lead.children.map(n=>n.textContent)],['first is-held',['1st: field-001, 2–0','1st: Bo, 2–0','Live']],'and so is the strip')
 // By hand, at CCC 27, DDD 31 (58 in all): field-001 is 1st, Ann 2nd and level on wins, Bo 4th and one win behind.
 s.run(23000);s.run(24200);assert.deepEqual([s.steps,s.tags(),s.cls()],[['move','move'],['Ann 2nd up 2','Bo 4th down 3'],['rt-lane is-flip','rt-lane is-first']]);s.run(24300);assert.deepEqual(s.cls(),['rt-lane is-flip','rt-lane'],'the gold leaves the lanes for an entry that has none')
 s.run(25100);s.run(25700);assert.deepEqual([s.steps,s.frames,s.dots(s.race.at(-1)),s.first()],[['',''],0,spotsOf(z.model),['rt-first is-led','||field-001 · 2–0','||1st']])
 // Another week in the middle of it is another picture: nothing of the old one is left running.
 s=arena();s.show(a,0);s.show(m,20000);s.run(21600);s.show(duel(27,24,21,{key:'next'}),21700);assert.deepEqual([s.steps,s.frames,s.tags(),s.first(),s.b.strip.attrs['data-pass'],s.b.lead.className,s.b.lead.children.map(n=>n.textContent)],[['',''],0,['Ann 4th ','Bo 1st '],['rt-first is-led','||Bo · 2–0','||1st'],'off','first',['1st: Bo, 2–0','Live']])
 // A page whose frames come at once and with no time (the plain stand-in above) is given the new picture and no sequence.
 const plain=board();plain.draw(a.model,undefined,{games:a.games});plain.draw(m.model,undefined,{games:m.games})
 assert.deepEqual([plain.race.attrs['data-step'],plain.lanes().map(n=>n.all('rt-tag')[0].textContent),plain.one(plain.race,'rt-play').attrs['aria-label'],plain.lead.children.map(n=>n.textContent)],['',['Ann 4th down 3','Bo 1st up 2'],'CCC scored: CCC 27, DDD 24.',['1st: Bo, 2–0','Live']])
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
 let s=arena();const a=at(0,0,0),z=at(0,7,20),strip=()=>[s.b.lead.className,s.b.lead.children.map(n=>n.textContent)]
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
