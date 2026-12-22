import test from 'node:test'
import assert from 'node:assert/strict'
import {fieldRace} from './field-race.js'
const entries=[41,47,50,0,null].map((guess,id)=>({id,guess,picks:['home']}))
const race=(home=24,game={live:true})=>fieldRace({entries,games:[{home,away:20,...game}],designated:0})
test('44 to 47, exact ties, zero and blank',()=>{
 const a=race(), b=race(27)
 assert.deepEqual(a.rows.map(r=>r.rank),[1,1,3,4,5])
 assert.deepEqual(a.rows.map(r=>r.gap),[0,0,3,41,null])
 assert.equal(b.leaders[0].guess,47)
 assert.equal(b.rows.find(r=>r.guess===41).outlook,'Out of first')
 assert.equal(b.rows.find(r=>r.guess===50).outlook,'Can finish first')
 assert.equal(race(27,{final:true}).leaders[0].outlook,'First on results')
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
