// Season: your four ranked by their wins over the season, how the gap to the leader grew, and every week's wins in a grid.
// Every number is season-record.js's: its summary (poolcenter:seasonrecord) carries each entry's wins and losses in every week
// that could be graded, as the page itself grades a week, and their sum. Nothing is graded or added up here. This file ranks
// the four among themselves by those wins, says it in words, and draws it. A week that could not be graded is said by number
// and left out for everybody; while weeks are still being read nothing is ranked.
// Pure functions first; the part at the end writes them into the page in place, and only while Season is on screen.
import {el,set,show,attr,cls,keyed,mark,rename,markWidth,fourRow,fillFour,ballRoom,screen,currentView,inEm} from './parts.js?v=2'
import {listed,shortName} from './scene.js?v=3'
import {ordinal} from './field-track.js?v=3'

const many=(n,one,more=one+'s')=>n+' '+(n===1?one:more)
const NUMBERS=['no','one','two','three','four']
// "Week 4", "Weeks 1–6", "Weeks 3 and 6", "Weeks 1–3 and 5".
export function weeksWords(weeks){
  const sorted=[...new Set(weeks)].sort((a,b)=>a-b),runs=[]
  for(const w of sorted){const run=runs.at(-1);if(run&&w===run[1]+1)run[1]=w;else runs.push([w,w])}
  const parts=runs.map(([a,b])=>a===b?String(a):a+'–'+b)
  return parts.length?(sorted.length===1?'Week ':'Weeks ')+listed(parts):''
}
// A week is being played while it has a game that is neither final, called off nor on hold.
const playing=c=>{const g=c.graded?.games;return!!g&&g.total-g.final-g.void-g.hold>0}
// Such a week before its first game has ended: it may not have started at all, so nothing says it is being played.
const unfinished=c=>{const g=c.graded?.games;return!!g&&g.final+g.void===0}
const noneYet=weeks=>weeksWords(weeks)+(weeks.length===1?' has':' have')+' no finished game yet.'
const counts=c=>c.status==='verified'||c.status==='delayed'
const yours=n=>n===4?'your four':'your group'
// A sentence that may end in a name with its own full stop (D.C.) gets no second one.
const stop=s=>s.endsWith('.')?s:s+'.'

// ---- The season in words. summary: season-record.js's, or null while Pick'em has no week on screen.
// state: wait (nothing yet), none (it could not be loaded), loading (weeks still being read: no ranking), ready.
export function seasonPlan(summary){
  const blank=(state,headline,says)=>({state,fact:'',headline,says,rows:[],weeks:[],counted:[],leader:''})
  if(!summary)return blank('wait','Loading the season…',['Your four over every week of the season show here.'])
  if(summary.status==='unavailable'||!summary.people?.length)return blank('none','No season to show',['The season could not be loaded, so there is nothing to add up. It is tried again with the next score check.'])
  const weeks=summary.weeks.map((c,i)=>({week:c.week,index:i,counts:counts(c),loading:c.status==='loading',out:!counts(c)&&c.status!=='loading',late:c.status==='delayed',missing:c.status==='missing',playing:counts(c)&&playing(c),fresh:counts(c)&&playing(c)&&unfinished(c)}))
  const counted=weeks.filter(w=>w.counts),loading=weeks.filter(w=>w.loading),out=weeks.filter(w=>w.out),n=summary.people.length
  // The four, best first: by wins over the weeks that count. An entry that cannot be matched in one of them has no total
  // and stands after the others. While weeks are still being read the order is the sheet's and nobody has a place.
  const people=summary.people.map((p,order)=>({id:p.id,name:p.name,order,total:p.graded,cells:p.weeks,
    unmatched:p.graded?null:weeks.filter(w=>w.counts&&p.weeks[w.index]===false).map(w=>w.week)}))
  const ready=!loading.length,ranked=ready?people.filter(p=>p.total).sort((a,b)=>b.total.w-a.total.w||a.order-b.order):[]
  const top=ranked[0]?.total.w,lead=ranked.filter(p=>p.total.w===top)
  const rows=[...ranked,...people.filter(p=>!ranked.includes(p))].map(p=>{
    const t=p.total,placed=ready&&!!t,rank=placed?1+ranked.filter(x=>x.total.w>t.w).length:null,level=placed?ranked.filter(x=>x.total.w===t.w).length:0,gap=placed?top-t.w:null
    return{id:p.id,name:p.name,short:shortName(p.name),lead:placed&&gap===0&&ranked.length>1,rank,gap,cells:p.cells,
      place:placed?(level>1?'tied ':'')+ordinal(rank):t?'':'No total',record:t?t.w+'–'+t.l:'',
      pct:t&&t.w+t.l?t.pct+' of picks right':t?'no game graded yet':'could not be matched in '+(p.unmatched.length?weeksWords(p.unmatched):'every week'),
      behind:!placed?(t?'so far':''):ranked.length===1?'':gap===0?(lead.length===ranked.length?'all level':lead.length>1?'level in front':'leads '+yours(n)):many(gap,'win')+' back'}
  })
  // The headline and the sentence with the gaps.
  const says=[]
  let headline
  if(!ready){
    headline='Reading the season'
    says.push(many(counted.length,'week')+' of '+weeks.length+(counted.length===1?' is':' are')+' in so far. Places are said when every week is in.')
  }else if(!ranked.length){
    headline='No season total yet';says.push(counted.length?'None of '+yours(n)+' could be matched in every week.':'No week of this season could be graded yet.')
  }else if(ranked.length===1){headline=ranked[0].name+', '+rows[0].record;says.push(ranked[0].name+' is the only one with a season total.')}
  else if(lead.length===ranked.length){
    headline=ranked.length===4?'All four are level':'All level';says.push((ranked.length===4?'All four have ':'They all have ')+many(top,'win')+'.')
  }else{
    const names=listed(lead.map(p=>p.name)),groups=[]
    for(const p of ranked.slice(lead.length)){const g=groups.find(x=>x.gap===top-p.total.w);if(g)g.names.push(p.name);else groups.push({gap:top-p.total.w,names:[p.name]})}
    headline=lead.length===1?names+' leads '+yours(n):names+' are level in front'
    const parts=groups.map((g,i)=>(i?g.gap+' clear of ':many(g.gap,'win')+' clear of ')+listed(g.names)+(g.names.length>1?', who are level':''))
    says.push(names+(lead.length>1?' are level, ':' is ')+stop(parts.length>2?parts.slice(0,-1).join(', ')+', and '+parts.at(-1):parts.join(parts[0].includes(', who')?', and ':' and ')))
  }
  const now=counted.filter(w=>w.playing&&!w.fresh).map(w=>w.week),fresh=counted.filter(w=>w.fresh).map(w=>w.week)
  if(now.length)says.push(weeksWords(now)+(now.length===1?' counts its':' count their')+' finished games only.')
  if(fresh.length)says.push(noneYet(fresh))
  const never=out.filter(w=>w.missing).map(w=>w.week),bad=out.filter(w=>!w.missing).map(w=>w.week),it=list=>list.length===1?'it is':'they are'
  if(bad.length)says.push(weeksWords(bad)+' could not be graded, so '+it(bad)+' left out for everybody.')
  if(never.length)says.push(weeksWords(never)+(never.length===1?' was':' were')+' not published, so '+it(never)+' left out for everybody.')
  const late=counted.filter(w=>w.late).map(w=>w.week)
  if(late.length)says.push(weeksWords(late)+(late.length===1?' is':' are')+' as last checked: the newest check did not go through.')
  for(const p of summary.people){
    const none=weeks.filter(w=>w.counts&&p.weeks[w.index]&&p.weeks[w.index].none).map(w=>w.week)
    if(none.length)says.push(p.name+' sent no picks in '+weeksWords(none)+': every graded game there is a loss.')
  }
  if(ready)for(const r of rows)if(!r.record)says.push(stop(r.name+' '+r.pct+', so there is no season total for '+r.name))
  const other=summary.newest===false?summary.season+' · ':''
  return{state:ready?'ready':'loading',fact:other+(ready?many(counted.length,'week'):counted.length+' of '+many(weeks.length,'week')),headline,says,rows,weeks,counted,
    leader:lead.length===1&&ranked.length>1?lead[0].name:''}
}

// ---- How the gap grew: for each ranked entry, its wins behind the best of them after each week that counts.
// Geometry: x in weeks, y in wins (the drawing stretches both); labels and names are placed by the page in % and px.
export const CHART={height:132,row:20,gap:2}
// A name at a line's end, with its small football (parts.js, mark): its letters are 13px.
export const END_TEXT=13
export const endWidth=text=>markWidth(text,END_TEXT)
export function gapPlan(plan){
  const ranked=plan.rows.filter(r=>r.rank!=null),weeks=plan.counted
  if(plan.state!=='ready'||ranked.length<2||weeks.length<2)return null
  const sums=ranked.map(()=>0),gaps=ranked.map(()=>[])
  for(const w of weeks){
    ranked.forEach((r,i)=>{sums[i]+=r.cells[w.index].w})
    const best=Math.max(...sums);ranked.forEach((r,i)=>gaps[i].push(best-sums[i]))
  }
  const widest=Math.max(1,...gaps.flat()),step=widest<=5?1:widest<=10?2:widest<=20?4:widest<=40?8:16,max=Math.ceil(widest/step)*step,n=weeks.length
  const lines=ranked.map((r,i)=>({id:r.id,name:r.name,lead:r.gap===0,gaps:gaps[i],points:gaps[i].map((g,x)=>x+','+g).join(' ')}))
  // Where each line ends: equal ends share one mark; marks that would touch are moved apart, and kept inside the picture.
  const ends=[]
  for(const l of lines){const end=l.gaps.at(-1),e=ends.find(x=>x.gap===end);if(e)e.names.push(l.name);else ends.push({gap:end,names:[l.name],lead:l.lead})}
  ends.sort((a,b)=>a.gap-b.gap)
  const pitch=CHART.row+CHART.gap,lo=-CHART.row/2,hi=CHART.height+CHART.row/2-CHART.row
  ends.forEach((e,i)=>{e.text=e.names.map(shortName).join(' · ');e.width=endWidth(e.text);e.top=Math.max(Math.round(e.gap/max*CHART.height-CHART.row/2),i?ends[i-1].top+pitch:lo)})
  for(let i=ends.length-1;i>=0;i--)ends[i].top=Math.min(ends[i].top,i===ends.length-1?Math.max(hi,lo+i*pitch):ends[i+1].top-pitch)
  // Week labels under it: the first, the last and a few between, never two that would touch.
  const every=Math.max(1,Math.ceil((n-1)/4)),ticks=[]
  for(let i=0;i<n;i+=every)ticks.push(i)
  // (The names at the lines' ends take room from the drawing, so the last label has its room from the one before it: under
  // seven tenths of a step the one before it gives way.)
  if(ticks.at(-1)!==n-1){if(n-1-ticks.at(-1)<every*.7&&ticks.length>1)ticks.pop();ticks.push(n-1)}
  // Who led, in words.
  const leader=lines.find(l=>l.name===plan.leader)
  let since=''
  if(leader){
    let s=n;while(s>0&&leader.gaps[s-1]===0)s--
    const alone=lines.every(l=>l===leader||l.gaps.slice(s).every(g=>g>0))
    if(s>0)since=leader.name+(alone?' has led since ':' has led or shared the lead since ')+'Week '+weeks[s].week+'.'
    else if(alone)since=leader.name+' has led from the start.'
  }
  return{n,max,step,lines,ends,gutter:Math.max(...ends.map(e=>e.width))+6,
    yTicks:Array.from({length:max/step+1},(_,i)=>i*step),xTicks:ticks.map(i=>({at:i/(n-1),label:'W'+weeks[i].week})),
    note:'The top line is '+yours(plan.rows.length)+'’s leader that week.'+(since?' '+since:''),
    alt:'Wins behind the leader of '+yours(plan.rows.length)+' after each week, from '+weeksWords([weeks[0].week])+' to Week '+weeks.at(-1).week+'. '+lines.map(l=>{
      const end=l.gaps.at(-1),most=Math.max(...l.gaps),when=weeks[l.gaps.indexOf(most)].week
      return l.name+': '+(end?end+' behind at the end':'in front at the end')+(most>end?', '+most+' behind at the most, after Week '+when:'')+'.'}).join(' ')}
}

// ---- Week by week: the wins of each of the four in every week, the best of each week marked, in one table, or in two when
// the season is longer than fits one line of a small phone.
export const ONE_BLOCK=13
export function gridPlan(plan){
  if(!plan.rows.length||!plan.weeks.length)return null
  const weeks=plan.weeks,took=new Map(plan.rows.map(r=>[r.id,0])),cell=(r,w)=>r.cells[w.index]
  const best=weeks.map(w=>{const wins=plan.rows.map(r=>cell(r,w)).filter(Boolean).map(c=>c.w),top=wins.length>1?Math.max(...wins):0;return top>0?top:null})
  const rows=plan.rows.map(r=>({id:r.id,name:r.name,short:r.short,cells:weeks.map((w,i)=>{
    const c=cell(r,w),top=!!c&&best[i]!=null&&c.w===best[i]
    if(top)took.set(r.id,took.get(r.id)+1)
    return{text:c?String(c.w):w.loading?'':'·',best:top,now:w.playing,
      says:c?many(c.w,'win')+(top?', best of the week':''):w.loading?'still being read':w.out?'left out':'not listed'}
  })}))
  const split=weeks.length>ONE_BLOCK?Math.ceil(weeks.length/2):weeks.length,blocks=[]
  for(let from=0;from<weeks.length;from+=split)blocks.push({key:from,caption:'Wins each week, '+weeksWords(weeks.slice(from,from+split).map(w=>w.week)),
    heads:weeks.slice(from,from+split).map(w=>({week:w.week,now:w.playing,out:w.out,says:'Week '+w.week+(w.fresh?', no finished game yet':w.playing?', still being played':w.out?', left out':w.loading?', still being read':'')})),
    rows:rows.map(r=>({...r,cells:r.cells.slice(from,from+split)}))})
  const order=[...plan.rows].filter(r=>took.get(r.id)).sort((a,b)=>took.get(b.id)-took.get(a.id)),now=weeks.filter(w=>w.playing&&!w.fresh).map(w=>w.week),fresh=weeks.filter(w=>w.fresh).map(w=>w.week),out=weeks.filter(w=>w.out).map(w=>w.week)
  const legend=['Filled box: best of '+yours(plan.rows.length)+' that week (ties share it).']
  if(order.length&&plan.state==='ready')legend.push(order.map((r,i)=>r.name+' '+(i?'':'took or shared ')+(i?took.get(r.id):many(took.get(r.id),'week'))).join(', ')+'.')
  if(now.length)legend.push(weeksWords(now)+(now.length===1?' is':' are')+' still being played.')
  if(fresh.length)legend.push(noneYet(fresh))
  if(out.length)legend.push('A dot: '+weeksWords(out)+(out.length===1?' is':' are')+' left out.')
  if(weeks.some(w=>w.loading))legend.push('Empty: still being read.')
  return{blocks,legend:legend.join(' '),took:Object.fromEntries(plan.rows.map(r=>[r.name,took.get(r.id)]))}
}

// ---- The page part.
function boot(){
  const $=id=>document.getElementById(id)
  if(!$('seasonFour'))return
  const css=(node,name,value)=>{if(node.style[name]!==value)node.style[name]=value}
  const svg=tag=>document.createElementNS?document.createElementNS('http://www.w3.org/2000/svg',tag):document.createElement(tag)
  const pct=n=>Math.round(n*10000)/100+'%'
  let summary=null,drawn,plan=null,gap=null,grid=null
  const asked={summary:null};document.dispatchEvent(new CustomEvent('poolcenter:seasonrecord-ask',{detail:asked}));summary=asked.summary
  // The chart's own parts, made once: the lines are a drawing that stretches with the page; every word is a word.
  const chart=$('seasonChart'),plot=el('div','se-plot'),lines=svg('svg'),yAxis=el('div','se-y'),xAxis=el('div','se-x'),rules=el('div','se-rules'),ends=el('div','se-ends'),wait=el('p','se-wait')
  attr(lines,'preserveAspectRatio','none');plot.append(rules,lines,xAxis);chart.append(yAxis,plot,ends,wait)
  function draw(){
    // The plans are worked out once for each summary, whatever else wakes this screen.
    if(drawn!==summary||!plan){plan=seasonPlan(summary);gap=gapPlan(plan);grid=gridPlan(plan);drawn=summary}
    set($('seasonFact'),plan.fact);set($('seasonHead'),plan.headline)
    keyed($('seasonSays'),plan.says,(s,i)=>i,()=>el('span'),(node,s)=>set(node,s+' '))
    // The four as everywhere (parts.js): a football, the place, how far the best is, the record. The season's leader is the
    // slate accent, never gold: gold is first place in the pool.
    ballRoom($('seasonFour'),plan.rows.map(r=>r.name))
    keyed($('seasonFour'),plan.rows,r=>r.id,r=>fourRow(r.name),(row,r)=>{
      fillFour(row,{name:r.name,place:r.place||'…',gap:r.behind,record:r.record,sub:[r.pct,'']});cls(row,'is-accent',r.lead)
    })
    // How the gap grew. Its room is kept while the weeks are read, so nothing under it jumps when it is drawn.
    const some=plan.state==='ready'||plan.state==='loading'
    show($('seasonGap'),some&&(plan.state==='loading'||!!gap||plan.rows.length>1))
    cls(chart,'is-empty',!gap);show(wait,!gap)
    set(wait,gap?'':plan.state==='loading'?'Drawn when every week is in.':plan.counted.length<2?'The picture starts when a second week is in.':'There is nothing to compare yet.')
    set($('seasonChartNote'),gap?gap.note:'');show($('seasonChartNote'),!!gap);set($('seasonChartAlt'),gap?gap.alt:'')
    for(const node of [yAxis,plot,ends])show(node,!!gap)
    if(gap){
      attr(lines,'viewBox','0 0 '+(gap.n-1)+' '+gap.max)
      // The room at the right for the names at the lines' ends, said in the size of their letters (the drawing and the
      // names' box both have it, screens.css), so the room grows with the names and none is cut.
      const room=inEm(gap.gutter,END_TEXT)
      css(plot,'right',room);css(ends,'width',room)
      keyed(rules,gap.yTicks,v=>v,()=>el('i'),(node,v)=>css(node,'top',pct(v/gap.max)))
      keyed(yAxis,gap.yTicks,v=>v,()=>el('span'),(node,v)=>{set(node,v);css(node,'top',pct(v/gap.max))})
      keyed(xAxis,gap.xTicks,t=>t.label,()=>el('span'),(node,t)=>{set(node,t.label);css(node,'left',pct(t.at))})
      // The leader's line is drawn last, over the others.
      keyed(lines,[...gap.lines].sort((a,b)=>a.lead-b.lead),l=>l.id,()=>svg('polyline'),(node,l)=>{attr(node,'points',l.points);attr(node,'class',l.lead?'is-lead':null)})
      keyed(ends,gap.ends,e=>e.names.join('|'),()=>mark(''),(node,e)=>{rename(node,e.text);cls(node,'is-accent',e.lead);css(node,'top',e.top+'px')})
    }
    // Week by week.
    show($('seasonWeeks'),!!grid)
    keyed($('seasonGrid'),grid?grid.blocks:[],b=>b.key,()=>{
      const table=el('table','se-grid');table.append(el('caption','pc-sr'),el('thead'),el('tbody'));table.children[1].append(el('tr'));return table
    },(table,b)=>{
      const [caption,thead,tbody]=table.children,head=thead.children[0]
      set(caption,b.caption)
      keyed(head,[{corner:true},...b.heads],h=>h.corner?'corner':'w'+h.week,h=>{const th=el(h.corner?'td':'th');if(!h.corner)th.scope='col';return th},(th,h)=>{
        if(h.corner)return
        set(th,h.week);attr(th,'aria-label',h.says);cls(th,'is-now',h.now);cls(th,'is-out',h.out)
      })
      keyed(tbody,b.rows,r=>r.id,()=>el('tr'),(tr,r)=>{
        keyed(tr,[{head:true},...r.cells.map((c,i)=>({...c,week:b.heads[i].week}))],c=>c.head?'head':'w'+c.week,c=>{
          const cell=el(c.head?'th':'td');if(c.head)cell.scope='row';cell.append(c.head?mark(''):el('span'));return cell
        },(td,c)=>{
          if(c.head){rename(td.children[0],r.short);attr(td,'aria-label',r.name);return}
          set(td.children[0],c.text);cls(td,'is-best',c.best);cls(td,'is-now',c.now);attr(td,'aria-label',c.says)
        })
      })
    })
    set($('seasonLegend'),grid?grid.legend:'')
  }
  const made=screen('season',draw)
  // The season is told by its own event: drawn at once when this screen is in sight, and when it comes into sight after.
  document.addEventListener('poolcenter:seasonrecord',event=>{summary=event.detail??null;if(currentView()==='season')made.again()})
  document.addEventListener('poolcenter:viewchange',event=>{if(event?.detail?.view==='season'&&drawn!==summary)made.again()})
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot()
