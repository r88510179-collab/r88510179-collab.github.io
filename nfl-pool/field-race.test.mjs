import test from 'node:test'
import assert from 'node:assert/strict'
import {fieldRace} from './field-race.js'
import {fieldBoard} from './field-board.js'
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
// The board, drawn as shipped on a small stand-in for the page: enough of the DOM for its text, order, filters and presses.
// As on a real page, a node that is taken out, or moved, loses the focus; a test may give the page its measures (doc.rect).
class Node{
 constructor(doc,tag){Object.assign(this,{ownerDocument:doc,tag,children:[],parentNode:null,own:'',attrs:{},className:'',hidden:false,value:'',selectedIndex:0})
   this.classList={toggle:(name,on)=>{const all=new Set(this.className.split(' ').filter(Boolean));all[on?'add':'delete'](name);this.className=[...all].join(' ')}}}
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
}
function board(){
 const doc={createElement:tag=>new Node(doc,tag),querySelector:()=>null,defaultView:{scrollBy(){},requestAnimationFrame:f=>f()}}
 doc.root=new Node(doc,'main');const pane=new Node(doc,'section'),strip=new Node(doc,'aside');doc.root.append(strip,pane)
 const draw=fieldBoard(pane,strip,'Group'),[,[input,filter],count,list]=[pane.children[0],pane.children[1].children,pane.children[2],pane.children[3]],[lead,note,summary]=strip.children
 return {draw,pane,strip,input,filter,count,list,lead,note,summary,doc,rows:()=>list.children.map(n=>n.children.map(c=>c.textContent)),show(i){filter.selectedIndex=i;filter.onchange()},find(text){input.value=text;input.oninput()}}
}
test('the board draws first place, every row, the filters and what a press follows',()=>{
 const field=[['One',41,true],['field-001',60,false],['field-002',50,false],['Two',47,true]].map(([name,guess,mine],id)=>({id,name,guess,mine,picks:['home','home']}))
 field[2].picks[0]='away';field.push({id:4,name:'Three',mine:true,guess:null,picks:[null,null]},{id:5,name:'field-003',mine:false})
 const model=(home,o={})=>fieldRace({key:'k',entries:field,designated:1,losses:true,games:[{home:3,away:0,final:true},{home,away:20,live:true}],...o})
 const b=board(),names=()=>b.rows().map(r=>r[0]);b.draw(model(24))
 // Everyone tied for first is counted, and every row says its place, record, distance and outlook.
 assert.equal(b.lead.textContent,'Overall #1 · 2 tied · 2–0 · 3 off · View all');assert.equal(b.note.textContent,'Live projection · Total 44')
 assert.equal(b.count.textContent,'6 of 6 entries · 5 ranked or pending · Tap to follow')
 assert.deepEqual(b.rows().slice(0,4),[['#1  One · Group','2–0 · 0 back','Finals 1–0 · Pick 41 · 3 off · TB gap 0 · Can finish first'],['#1  Two · Group','2–0 · 0 back','Finals 1–0 · Pick 47 · 3 off · TB gap 0 · Can finish first'],
   ['#3  field-001','2–0 · 0 back','Finals 1–0 · Pick 60 · 16 off · TB gap 13 · Can finish first'],['#4  field-002','1–1 · 1 back','Finals 0–1 · Pick 50 · 6 off · Out of first']])
 assert.deepEqual(b.rows().slice(4),[['#5  Three · Group','0–2 · 2 back','Finals 0–1 · No picks'],['—  field-003','No picks','']])
 const gold=()=>b.list.children.filter(n=>/\bfirst\b/.test(n.className)).map(n=>n.children[0].textContent.slice(4).split(' ')[0])
 assert.deepEqual(gold(),['One','Two'],'gold is for first place alone')
 // 44 to 47: the same rows move, none is drawn again, and one entry leads.
 const nodes=new Set(b.list.children);b.draw(model(27))
 assert.equal(b.lead.textContent,'Overall #1 of 5 Two · 2–0 · 0 back · Pick 47 · 0 off · TB gap 0');assert.deepEqual(names().slice(0,3),['#1  Two · Group','#2  One · Group','#3  field-001'])
 assert(b.list.children.every(n=>nodes.has(n)));assert.deepEqual(gold(),['Two'])
 // The filters and the search.
 assert.deepEqual(b.filter.children.map(o=>o.textContent),['All entries','Following','Group','Leaders'],'everyone first, then by name');
 b.show(2);assert.deepEqual(names(),['#1  Two · Group','#2  One · Group','#5  Three · Group']);b.show(3);assert.deepEqual(names(),['#1  Two · Group'],'Leaders is first place alone')
 b.show(1);assert.deepEqual(names(),[]);b.show(0);b.find('FIELD-00');assert.deepEqual(names(),['#3  field-001','#4  field-002','—  field-003']);b.find('')
 // A press follows any entry, its own or not, and the line under first place names it; pressing again lets it go.
 const pressed=()=>b.list.children.filter(n=>n.attrs['aria-pressed']==='true').map(n=>n.children[0].textContent)
 b.list.children[2].onclick();assert.deepEqual(pressed(),['#3  field-001 ★']);assert.equal(b.summary.textContent,'Following · #3 of 5 field-001 · 2–0 · 0 back · Pick 60 · 13 off · TB gap 13 · Can finish first')
 b.show(1);assert.deepEqual(names(),['#3  field-001 ★']);b.draw(model(24));assert.deepEqual(pressed(),['#3  field-001 ★'],'kept when scores change')
 b.list.children[0].onclick();assert.deepEqual([names(),b.summary.textContent],[[],'']);b.show(0)
 // First place is a button from any view: every leader, with the search cleared.
 b.find('field');b.lead.onclick();assert.deepEqual([names(),b.input.value,b.filter.selectedIndex,b.pane.shown],[['#1  One · Group','#1  Two · Group'],'',3,true])
 // Old scores, a hold and a level game are said in the line; with nobody ahead there is no first place to show.
 b.draw(model(24,{delayed:true}));assert.equal(b.note.textContent,'Delayed · last known · Total 44')
 b.draw(model(24,{hold:'game on hold'}));assert.equal(b.note.textContent,'Live projection · game on hold · Total 44')
 b.draw(fieldRace({key:'k',entries:field,designated:1,games:[{},{home:20,away:20,live:true}]}));assert.deepEqual([b.lead.hidden,b.lead.textContent],[true,''])
 // Another week starts clean, and no week hides the board.
 b.show(0);b.list.children[1].onclick();assert.equal(pressed().length,1);b.draw(model(24,{key:'other'}));assert.deepEqual([pressed(),b.filter.selectedIndex,b.summary.textContent],[[],0,''])
 b.draw(null);assert.deepEqual([b.pane.hidden,b.strip.hidden,names()],[true,true,[]])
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
