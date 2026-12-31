// Picks: one table of your four over every game, the games on now first, then the games to come, then the finals, with
// the side most of the pool took at the right. And Compare: the same table with one more column for any entry of the pool,
// chosen by its number, with how its picks differ from each of your four and what the open games mean between them.
// What each part says is worked out by the pure functions here from the scene (scene.js); the part at the end writes it
// into the page, in place, and only while its screen is shown. Nothing is graded or ranked here: a pick of your four has
// the grade the engine gave it, an entry's record and place are the projection's own rows, and a finished game's winner
// is the one the engine verified. An entry outside your four is its field number and nothing else. Nothing is stored:
// the switch and the chosen entry last for this visit, and a field number never outlives its week.
import {el,set,show,cls,attr,keyed,mark,tag,rowFact,screen,score,bootFailed} from './parts.js?v=2'
import {listed,shortName,rowWords} from './scene.js?v=3'
import {byWindow,wonSide,mostPicked,markOf,sideNow,gameFacts,engineGames,detailBox,fillDetail} from './screen-games.js?v=3'

const many=(n,one,more=one+'s')=>n+' '+(n===1?one:more)
const NUMBERS=['no','one','two','three']
const teamOf=(g,side)=>side==='away'?g.away:side==='home'?g.home:null

// ---- One pick in the table. kind picks how it is set (right and wrong: the team with a tick or struck out with a cross;
// ahead and behind: a filled or an open box while its game is played; level: a quiet box; open: plain; wait, off, none:
// quiet), says is what a screen reader hears after the team. old: the scores are not current, so nothing is "now".
export function cellOf(team,result,g,old=false){
  if(result==='void')return{team,kind:'off',says:'not counted'}
  if(result==='hold')return{team,kind:'wait',says:'on hold'}
  if(g.state==='stopped')return{team,kind:team?'wait':'none',says:team?'not counted yet':'no pick'}
  if(result==='correct'||result==='incorrect'||result==='tie'){const m=markOf({team,result});return{team,kind:m.kind,says:m.says}}
  if(!team)return{team,kind:'none',says:'no pick'}
  if(g.state==='live'&&!old){const now=sideNow(team,g);return{team,kind:now,says:now+' now'}}
  return{team,kind:'open',says:''}
}
// The grade of a pick the engine did not grade one by one (an entry of the pool, on Compare): the engine's own rule for a
// pick, read from the game as the engine verified it. Its record and place still come from the projection, never from this.
export const gradeOf=(team,g)=>g.state==='void'?'void':g.state==='held'?'hold':g.state==='tie'?'tie':g.state==='final'?(team&&team===g[wonSide(g)]?'correct':'incorrect'):'pending'
// Two or more picks on different teams. A pick that was not made differs from nobody.
export const differs=teams=>new Set(teams.filter(Boolean)).size>1
// A game as its row's name: first the words on the row, in their order (the two sides with their score, then gameSub's), so
// that whoever says what they see can press it, and then what the game is doing. Never "live" of a game that is not being
// played with current scores.
export function gameLabel(g,old=false,timed=false){
  const scored=g.awayScore!=null&&g.state!=='soon'
  const doing=g.state==='live'?(old?'last known score':'being played'+(g.clock&&g.clock!=='Being played'?', '+g.clock:'')):g.state==='soon'?(timed&&g.when?'':g.when||'to come'):g.state==='final'||g.state==='tie'?'final':''
  return[g.away+(scored?' '+g.awayScore:''),g.home+(scored?' '+g.homeScore:''),...gameSub(g,timed).split(' · '),doing].filter(Boolean).join(', ')
}
// The few words under the two sides: the tiebreak game, and any state the cells cannot say themselves.
export function gameSub(g,timed=false){
  return[g.state==='soon'&&timed?g.when:'',g.state==='tie'?'tied':g.state==='void'?'called off':g.state==='held'?'on hold':g.state==='stopped'?(g.word||'Not checked').toLowerCase():'',g.tiebreak?'tiebreak game':''].filter(Boolean).join(' · ')
}
// What the records over the columns are made of.
export function standingWords(scene){
  if(!scene||scene.status.kind==='waiting')return''
  if(scene.model?.state==='waiting')return'no places yet'
  if(!scene.current)return'last known'
  const s=scene.model?.state
  if(!scene.model)return scene.counts.done?'final games only':''
  return s==='pre'?'':s==='final'||s==='recorded'?'final':s==='provisional'?'not official yet':s==='delayed'?(scene.model.unchecked?'sheet not checked':'last known'):'as it stands'
}

// ---- The table. more: a row of the projection (an entry of the pool) to set in a fifth column, or null for the pool's
// most picked side there. mode: 'all', or 'differ' for the games where the picks in the table are not all the same.
export function gridPlan(scene,{mode='all',more=null}={}){
  if(!scene)return null
  const old=!scene.current,names=scene.games[0]?.picks.map(p=>p.name)??scene.four.map(e=>e.name),by=new Map(scene.four.map(e=>[e.name,e]))
  const pool=!more&&scene.games.some(g=>g.share),lead=!!more?.lead
  const moreTeam=g=>more?teamOf(g,more.picks?.[g.index]):null
  const split=g=>differs([...g.picks.map(p=>p.team),moreTeam(g)])
  const shown=mode==='differ'?scene.games.filter(split):scene.games
  const rowOf=(g,timed)=>({g,label:gameLabel(g,old,timed),sub:gameSub(g,timed),lead:g.state==='soon'||g.awayScore==null||g.awayScore===g.homeScore?'none':g.state==='final'?wonSide(g)||'none':g.awayScore>g.homeScore?'away':'home',
    cells:g.picks.map(p=>cellOf(p.team,p.result,g,old)),last:more?cellOf(moreTeam(g),gradeOf(moreTeam(g),g),g,old):pool?{text:mostPicked(g)}:null})
  const live=shown.filter(g=>g.state==='live'),waiting=shown.filter(g=>g.state==='held'||g.state==='stopped'),soon=shown.filter(g=>g.state==='soon'),done=shown.filter(g=>g.state==='final'||g.state==='tie'||g.state==='void')
  const clock=live.length&&live.every(g=>g.clock===live[0].clock)&&live[0].clock!=='Being played'?live[0].clock:''
  const groups=[]
  if(live.length)groups.push({key:'live',label:old?'Last known scores':'On now'+(clock?' · '+clock:''),live:!old,rows:live.map(g=>rowOf(g))})
  if(waiting.length)groups.push({key:'waiting',label:'Waiting',live:false,rows:waiting.map(g=>rowOf(g))})
  for(const w of byWindow(soon))groups.push({key:'soon'+w.key,label:w.label+(w.when?' · '+w.when:''),live:false,rows:w.games.map(g=>rowOf(g,!w.when))})
  if(done.length)groups.push({key:'final',label:'Final',live:false,rows:done.map(g=>rowOf(g))})
  const counted=scene.games.filter(g=>g.state==='final'||g.state==='tie'),tb=scene.tiebreak
  const right=names.map((name,i)=>counted.filter(g=>g.picks[i]?.result==='correct').length)
  const guesses=names.map(name=>by.get(name)?.guess??null)
  const foot=[]
  if(counted.length)foot.push({key:'right',label:scene.games.every(g=>g.state==='final'||g.state==='tie'||g.state==='void')?'Right':'Right so far',cells:right.map(String),last:more?(more.picks&&!more.none?String(more.fixed):'–'):pool?'of '+counted.length:null})
  if(guesses.some(v=>v!=null)||more&&more.guess!=null)foot.push({key:'guess',label:'Tiebreak guess',cells:guesses.map(v=>v==null?'–':String(v)),
    last:more?(more.guess==null?'–':String(more.guess)):pool?(tb?.total==null?'':tb.state==='final'?tb.total+' final':tb.total+' so far'):null})
  return{old,standing:standingWords(scene),
    cols:names.map(name=>({name,short:shortName(name),record:by.get(name)?.none?'':by.get(name)?.record||'',none:!!by.get(name)?.none})),
    last:more?{kind:'more',name:more.name,number:/^field-(\d+)$/.exec(more.name)?.[1]||more.name,lead,record:more.picks&&scene.model?.state!=='waiting'?more.w+'–'+more.l:''}:pool?{kind:'pool'}:null,
    groups,foot,key:{graded:shown.some(g=>g.state==='final'||g.state==='tie'),live:groups.some(g=>g.live)},counts:{all:scene.games.length,differ:scene.games.filter(split).length},
    empty:shown.length?'':mode==='differ'?(more?'Your four and '+more.name+' have the same pick in every game.':scene.four.every(e=>e.none)?'None of your four has picks this week.':'Your four have the same pick in every game.'):'No game is on this week’s sheet.'}
}
// The fact at the right of Picks' head, and what the row to Compare promises.
export const picksFact=scene=>scene?'your four, all '+many(scene.games.length,'game'):''
export const compareSub=scene=>!scene?'':scene.field?'Set any of the '+scene.field.size+' beside your four':'The whole pool’s picks are not published for this week'

// ---- Compare.
// Which entry stands in the fifth column. chosen: the name picked on this visit for this week, or ''. An entry that is no
// longer on the sheet is let go. With none chosen it is first place, when first place is somebody else's.
export function compareEntry(scene,chosen=''){
  const rows=scene?.model?.rows.filter(r=>!r.mine)||[]
  const row=chosen?rows.find(r=>r.name===chosen)||null:null
  if(row)return{row,auto:false,gone:false}
  const lead=scene?.model?.leaders.find(r=>!r.mine)||null
  return{row:lead,auto:true,gone:!!chosen}
}
// Find entries by number: "147" finds field-0147. An exact number first, then in the sheet's order. Only entries outside
// your four are ever listed, by their number.
export const FIND_MAX=8
export function findEntries(scene,text){
  const rows=scene?.model?.rows.filter(r=>!r.mine)||[],typed=String(text??'').trim().toLowerCase(),digits=typed.replace(/\D/g,'')
  if(!typed)return{rows:[],total:0,says:''}
  const num=r=>r.name.replace(/\D/g,''),hit=rows.filter(r=>digits?num(r).includes(digits):r.name.toLowerCase().includes(typed))
  hit.sort((a,b)=>Number(Number(num(b))===Number(digits))-Number(Number(num(a))===Number(digits))||a.name.localeCompare(b.name))
  return{rows:hit.slice(0,FIND_MAX),total:hit.length,says:!hit.length?'No entry has that number.':hit.length>FIND_MAX?hit.length+' entries match. These are the first '+FIND_MAX+': type more of the number.':many(hit.length,'entry','entries')+(hit.length===1?' matches.':' match.')}
}
// An entry in one line for a list: its number, its place and its record.
export function entryLine(row,model,ties){
  const w=rowWords(row,model,ties)
  return[row.name,w.place,w.record,row.none||!row.picks?'no picks':''].filter(Boolean).join(' · ')
}
// Quick choices: first place (when it is not one of your four) and the entries followed on Standings this visit.
export function quickChoices(scene,following=[]){
  const model=scene?.model;if(!model)return[]
  const out=[],seen=new Set()
  for(const r of model.leaders.filter(r=>!r.mine).slice(0,3)){seen.add(r.name);out.push({name:r.name,label:'First place'})}
  for(const name of following){const r=model.rows.find(x=>x.name===name&&!x.mine);if(r&&!seen.has(name)){seen.add(name);out.push({name,label:'You follow'})}}
  return out.slice(0,9)
}
// How many picks differ between the chosen entry and each of your four, over the games that count (a game called off
// counts for nobody). A pick one of the two did not make is a different pick.
export function diffLine(scene,row){
  const games=scene.games.filter(g=>g.state!=='void'),parts=scene.games[0]?.picks.map((p,i)=>{
    const none=scene.four.find(e=>e.name===p.name)?.none
    // A name and its number are one thing to read: the space between them does not break, so no number stands alone on a line.
    return p.name+(none?' no picks':'\u00a0'+games.filter(g=>(g.picks[i].team||null)!==(teamOf(g,row.picks?.[g.index])||null)).length)
  })||[]
  return parts.length?'Different picks from '+row.name+' this week: '+parts.join(', ')+'.':''
}
// One or two true sentences about the games still open: what the chosen entry has in them and who of your four has the
// other side. With many games open, how many each of the four has on the other side.
export function compareSays(scene,row){
  const model=scene.model,sole=row.lead&&model.leaders.length===1,who=sole?'First place':row.name,them=sole?'first place':row.name
  if(!row.picks||row.none)return[row.name+' has no picks this week.']
  const open=scene.games.filter(g=>g.state==='live'||g.state==='soon'),n=open.length
  if(!n)return[scene.counts.done===scene.counts.total?'Every game is over, so nothing between them can change now.':'No game can be called right now.']
  // Your four in the sheet's order, as the columns of the table are.
  const order=scene.games[0]?.picks.map(p=>p.name)||[],four=model.rows.filter(r=>r.mine&&r.picks&&!r.none).sort((a,b)=>order.indexOf(a.name)-order.indexOf(b.name))
  if(!four.length)return['None of your four has picks this week.']
  const other=(r,g)=>!!r.picks[g.index]&&!!row.picks[g.index]&&r.picks[g.index]!==row.picks[g.index]
  const have=names=>listed(names)+(names.length>1?' have':' has')
  if(n>3){
    const counts=four.map(r=>[r.name,open.filter(g=>other(r,g)).length])
    if(counts.every(([,k])=>!k))return[n+' games are still open. Your four have the same side as '+them+' in every one.']
    // Each name stays with its number ("Thaddeus in 8" does not break), so the sentence never ends in a line that is only "8.".
    return[n+' games are still open. Against '+them+', '+listed(counts.map(([name,k],i)=>name+(i?'\u00a0in\u00a0':' has the other side in\u00a0')+k))+'.']
  }
  const live=open.every(g=>g.state==='live'&&scene.current),where=live?(n===1?'in the game on now':'in the games on now'):n===1?'in the game still open':'in the '+NUMBERS[n]+' games still open'
  const teams=open.map(g=>teamOf(g,row.picks[g.index])).filter(Boolean)
  const first=teams.length?who+' has '+listed(teams)+' '+where+'.':who+' has no pick '+where+'.'
  const all=four.filter(r=>open.every(g=>other(r,g)))
  if(all.length)return[first,have(all.map(r=>r.name))+' the other side'+(n===1?'':n===2?' of both':' of all three')+', so '+(n===1?'that game is':'each of those games is')+' a win gained or lost against '+them+'.']
  const most=open.map(g=>({g,names:four.filter(r=>other(r,g)).map(r=>r.name)})).sort((a,b)=>b.names.length-a.names.length)[0]
  if(!most.names.length)return[first,'Your four have the same side'+(n>1?'s':'')+', so '+(n===1?'that game changes':'those games change')+' nothing between them and '+them+'.']
  return[first,have(most.names)+' the other side of '+most.g.away+'–'+most.g.home+'.']
}

// ---- The page part.
function boot(){
  const $=id=>document.getElementById(id)
  if(!$('picksGrid'))return
  let mode='all',week='',chosen='',following=[],finding=false,views=[]
  const again=()=>views.forEach(v=>v.again())
  // One table, made once in its box: the switch, the key to the marks, the table and the sentence for an empty choice.
  function makeGrid(box,id){
    const seg=el('div','sc-seg pk-seg'),key=el('p','pk-key'),table=el('table','pk'),head=el('tr'),body=el('tbody'),foot=el('tfoot'),thead=el('thead'),empty=el('p','sc-lede')
    seg.setAttribute('role','group');seg.setAttribute('aria-label','Which games are shown')
    for(const m of ['all','differ']){const b=el('button');b.type='button';b.dataset.mode=m;b.addEventListener('click',()=>{if(mode===m)return;mode=m;again()});seg.append(b)}
    for(const [mark,word] of [['right','right'],['wrong','wrong'],['ahead','ahead now'],['behind','behind now']]){
      const item=el('span'),sign=mark==='right'||mark==='wrong'?el('i','gm-mark'):el('i','pk-swatch')
      if(sign.className==='gm-mark')sign.setAttribute('data-mark',mark);else sign.setAttribute('data-kind',mark)
      sign.setAttribute('aria-hidden','true');item.append(sign,el('span',null,word));key.append(item)
    }
    const caption=el('caption','pc-sr');thead.append(head);table.append(caption,thead,body,foot);box.append(seg,key,table,empty)
    const state={open:null}
    const toggle=i=>{state.open=state.open===i?null:i;again()}
    const makeCell=()=>{const td=el('td','pk-cell');td.append(el('span','pk-pick'),el('i','gm-mark'),el('span','pc-sr'));td.children[1].setAttribute('aria-hidden','true');return td}
    const fillCell=(td,c)=>{
      const [pick,mark,says]=td.children
      set(pick,c.team||'–');attr(pick,'data-kind',c.kind);attr(mark,'data-mark',c.kind==='right'||c.kind==='wrong'?c.kind:null);show(mark,c.kind==='right'||c.kind==='wrong');set(says,c.says?', '+c.says:'')
    }
    const draw=(scene,plan,extra)=>{
      show(box,!!plan);if(!plan)return
      const span=1+plan.cols.length+(plan.last?1:0)
      // The key to the marks: right and wrong once a game in the table is final, ahead and behind only beside a game being played.
      ;[...key.children].forEach((item,i)=>show(item,i<2?plan.key.graded:plan.key.live));show(key,plan.key.graded||plan.key.live)
      for(const b of seg.children){const m=b.dataset.mode;set(b,m==='all'?'All '+plan.counts.all:'Where they differ '+plan.counts.differ);attr(b,'aria-pressed',String(mode===m))}
      set(caption,plan.last?.kind==='more'?'The picks of your four and of '+plan.last.name+', game by game':'The picks of your four, game by game'+(plan.last?', with the side most of the pool took':''))
      // The head: what the records are made of, then each of the four as a small football over its name, with its record, then the pool or the entry.
      const heads=[{key:'~game'},...plan.cols.map(c=>({key:'n'+c.name,c})),...(plan.last?[{key:'~'+plan.last.kind,last:plan.last}]:[])]
      keyed(head,heads,h=>h.key,h=>{
        const th=el('th',h.c?'pk-col':h.last?'pk-col pk-last'+(h.last.kind==='pool'?' is-pool':''):'pk-corner');th.scope='col'
        if(h.c)th.append(mark(h.c.short),el('span','pc-sr'),el('small'))
        else if(h.last?.kind==='pool')th.append(el('b',null,'The pool'),el('small',null,'most picked'))
        else if(h.last)th.append(tag('1st','gold'),el('span','pc-sr'),el('b'),el('small'))
        else th.append(el('span','pc-sr','Game'),el('small'))
        return th
      },(th,h)=>{
        if(h.c){set(th.children[1],h.c.short===h.c.name?'':' '+h.c.name);attr(th.children[0],'aria-hidden',h.c.short===h.c.name?null:'true');set(th.children[2],h.c.record||(h.c.none?'no picks':''))}
        else if(h.last?.kind==='more'){
          // The entry by its number alone, to fit the column, or by the gold tag alone when it is first in the pool (the box
          // over the table names it); a screen reader hears its whole name either way.
          const cut=h.last.lead||h.last.number!==h.last.name
          show(th.children[0],h.last.lead);set(th.children[1],cut?h.last.name:'');set(th.children[2],h.last.number);show(th.children[2],!h.last.lead);attr(th.children[2],'aria-hidden',cut?'true':null);set(th.children[3],h.last.record);cls(th,'is-gold',h.last.lead)
        }
        else if(!h.last)set(th.children[1],plan.standing)
      })
      // The body: a line for each group, then for each game its row and, under it, the box its details open in.
      const rows=plan.groups.flatMap(group=>[{key:'b'+group.key,group},...group.rows.flatMap(r=>[{key:'g'+r.g.index,r},{key:'d'+r.g.index,d:r}])])
      keyed(body,rows,r=>r.key,r=>{
        const tr=el('tr',r.group?'pk-band':r.d?'pk-more':'pk-row')
        // A group's line is a plain cell across the table: it names what follows and heads no column.
        if(r.group){tr.append(el('td'));return tr}
        if(r.d){const td=el('td');td.append(detailBox(id+'Detail'+r.d.g.index));td.firstElementChild.hidden=false;tr.append(td);tr.hidden=true;return tr}
        const th=el('th','pk-game'),button=el('button'),i=r.r.g.index;th.scope='row'
        button.type='button';button.setAttribute('aria-controls',id+'Detail'+i);button.addEventListener('click',()=>toggle(i))
        // A space between the parts, as on Games: the words on the button are words of their own, in the order of its name.
        for(let k=0;k<2;k++){const side=el('span','pk-side');side.append(el('b'),' ',el('span'));button.append(side,' ')}
        button.append(el('small'));for(const node of button.children)node.setAttribute('aria-hidden','true')
        th.append(button);tr.append(th)
        return tr
      },(tr,r)=>{
        if(r.group){set(tr.children[0],r.group.label);attr(tr.children[0],'colspan',span);cls(tr,'is-live',r.group.live);return}
        if(r.d){
          const on=state.open===r.d.g.index
          attr(tr.children[0],'colspan',span);show(tr,on)
          if(on)fillDetail(tr.children[0].firstElementChild,gameFacts(r.d.g,{extra:extra.get(r.d.g.index),old:plan.old}))
          return
        }
        const g=r.r.g,button=tr.children[0].firstElementChild,[away,home,sub]=button.children,scored=g.awayScore!=null&&g.state!=='soon'
        set(away.children[0],g.away);score(away.children[1],scored?g.awayScore:'');set(home.children[0],g.home);score(home.children[1],scored?g.homeScore:'');set(sub,r.r.sub)
        attr(button,'data-lead',r.r.lead);attr(button,'aria-label',r.r.label);attr(button,'aria-expanded',String(state.open===g.index))
        const cells=[...r.r.cells.map((c,k)=>({key:'c'+k,c})),...(r.r.last?[{key:r.r.last.text!==undefined?'~pool':'~more',c:r.r.last}]:[])]
        // The row's own cells follow its header cell; they are kept by place.
        cells.forEach((cell,k)=>{
          let td=tr.children[k+1];const pool=cell.c.text!==undefined
          if(!td||td.dataset.key!==cell.key){
            const fresh=pool?el('td','pk-pool pk-last'):makeCell();fresh.dataset.key=cell.key
            if(cell.key==='~more')cls(fresh,'pk-last',true)
            if(td){tr.insertBefore(fresh,td);td.remove()}else tr.append(fresh)
            td=fresh
          }
          if(pool)set(td,cell.c.text);else fillCell(td,cell.c)
        })
        while(tr.children.length>cells.length+1)tr.lastElementChild.remove()
      })
      keyed(foot,plan.foot,f=>f.key,f=>{const tr=el('tr','pk-sum'),th=el('th');th.scope='row';tr.append(th);return tr},(tr,f)=>{
        set(tr.children[0],f.label)
        const cells=[...f.cells,...(f.last!=null?[f.last]:[])]
        while(tr.children.length<cells.length+1)tr.append(el('td'))
        while(tr.children.length>cells.length+1)tr.lastElementChild.remove()
        cells.forEach((text,k)=>{const td=tr.children[k+1];set(td,text);cls(td,'pk-last',f.last!=null&&k===cells.length-1);cls(td,'pk-fact',f.last!=null&&k===cells.length-1&&plan.last?.kind==='pool');cls(td,'is-gold',f.last!=null&&k===cells.length-1&&!!plan.last?.lead)})
      })
      cls(table,'has-last',!!plan.last);show(table,plan.groups.length>0)
      set(empty,plan.empty);show(empty,!!plan.empty)
    }
    return{draw,state}
  }
  const picks=makeGrid($('picksGrid'),'picks'),compare=makeGrid($('compareGrid'),'compare')
  const newWeek=scene=>{const key=scene?.key??'';if(key!==week){week=key;chosen='';finding=false;picks.state.open=compare.state.open=null;if($('compareFind'))$('compareFind').value=''}}
  const extraFor=grid=>grid.state.open==null?new Map():engineGames()

  views.push(screen('picks',scene=>{
    newWeek(scene)
    set($('picksFact'),picksFact(scene));show($('picksWait'),!scene)
    // A week that could not be loaded will not come on screen: the sentence says so, as on Standings.
    if(!scene)set($('picksWait'),'The picks of your four appear here once the week '+(bootFailed()?'can be loaded.':'is on screen.'))
    picks.draw(scene,gridPlan(scene,{mode}),extraFor(picks))
    rowFact(document.querySelector('[data-row="picks-compare"]'),{sub:compareSub(scene)})
  }))

  // Compare. The chosen entry is shown in a box that opens the chooser: a number to type, what it finds, and quick choices.
  const find=$('compareFind'),now=$('compareNow')
  const choose=name=>{chosen=name;finding=false;find.value='';again();now.focus?.()}
  const entryButton=()=>{const b=el('button','cp-entry');b.type='button';b.append(el('small'),el('span'));b.addEventListener('click',()=>choose(b.dataset.name));return b}
  const fillEntry=(scene,ties)=>(b,item)=>{const row=item.row||scene.model.rows.find(r=>r.name===item.name);b.dataset.name=row.name;set(b.children[0],item.label||'');set(b.children[1],entryLine(row,scene.model,ties))}
  now.addEventListener('click',()=>{finding=!finding;again();if(finding)find.focus?.()})
  find.addEventListener('input',()=>views[1]?.again())
  document.addEventListener('poolcenter:following',event=>{following=Array.isArray(event?.detail?.names)?event.detail.names:[];views[1]?.again()})
  {const asked={names:[]};document.dispatchEvent(new CustomEvent('poolcenter:following-ask',{detail:asked}));following=Array.isArray(asked.names)?asked.names:[]}
  views.push(screen('compare',scene=>{
    newWeek(scene)
    const model=scene?.model||null,{row,gone}=compareEntry(scene,chosen)
    if(gone)chosen=''
    set($('compareFact'),scene?'your four and one more':'')
    set($('compareWait'),!scene?'Set any entry of the pool beside your four. It appears here once the week is on screen.':!model?(scene.field?scene.withheld:'The whole pool’s picks are not published for this week, so there is no other entry to set beside your four.'):'')
    show($('compareWait'),!model);show($('comparePick'),!!model);show($('compareNote'),!!model)
    if(!model){compare.draw(scene,null);keyed($('compareSays'),[],s=>s,()=>el('p'),()=>{});show($('compareDiff'),false);return}
    const ties=scene.ties,opened=finding||!row,words=row?rowWords(row,model,ties):null
    // The box: first place in gold when the entry is first, its number, its place and record; or the invitation to choose.
    show($('compareNowTag'),!!row?.lead);set($('compareNowName'),row?row.name:'Choose an entry')
    set($('compareNowFact'),row?[row.lead?'':words.place,words.record,row.picks&&!row.none?'':'no picks'].filter(Boolean).join(' · '):'')
    set($('compareNowDo'),row?(opened?'Close':'Change'):'');attr(now,'aria-expanded',String(opened));show($('compareChooser'),opened)
    if(opened){
      const found=findEntries(scene,find.value)
      set($('compareFound'),found.says||(gone?'That entry is not on this week’s sheet any more.':''));show($('compareFound'),!!$('compareFound').textContent)
      keyed($('compareResults'),found.rows.map(r=>({row:r})),x=>x.row.name,entryButton,fillEntry(scene,ties))
      const quick=quickChoices(scene,following)
      keyed($('compareQuick'),quick,x=>x.label+x.name,entryButton,fillEntry(scene,ties));show($('compareQuickHead'),quick.length>0)
    }
    keyed($('compareSays'),row?compareSays(scene,row):[row===null&&model.leaders.some(r=>r.mine)?'First place is one of your four. Choose any entry of the pool to set beside them.':'Choose any entry of the pool to set beside your four.'],(s,i)=>i,()=>el('p'),(p,s)=>set(p,s))
    cls($('compareSays'),'is-quiet',!row)
    set($('compareDiff'),row?diffLine(scene,row):'');show($('compareDiff'),!!row)
    compare.draw(scene,row?gridPlan(scene,{mode,more:row}):null,extraFor(compare))
  }))
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot()
