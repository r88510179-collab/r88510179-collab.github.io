// The screens under More that show what other modules know: the Survivor archive, Field Report, Rules and rulings, and the
// one fact of the Phone alerts row. Each asks its module for the answer it already gives (poolcenter:survivor,
// poolcenter:insights, poolcenter:rules, poolalerts:phone) and says it in plain words. Nothing here loads, checks, grades or
// ranks; what could not be checked is said as such and never drawn as a result. Pure functions first; the page part writes
// in place, only while its screen is on, and only what changed. Alerts and Share a picture are drawn by their own modules
// (pool-alerts.mjs, push-client.mjs, share-ui.js) into the markup of index.html.
import {el,set,show,attr,cls,keyed,mark,rowFact,screen,currentView,bootFailed} from './parts.js?v=2'
import {listed,shortName,dayWords} from './scene.js?v=3'
import {ordinal} from './field-track.js?v=3'
import {insightsModel} from './insights.js?v=2'

const NUMBERS=['no','one','two','three','four','five','six','seven','eight','nine']
const word=n=>NUMBERS[n]??String(n)
const many=(n,one,more=one+'s')=>word(n)+' '+(n===1?one:more)
const cap=s=>s?s[0].toUpperCase()+s.slice(1):''
const times=n=>n===1?'once':n===2?'twice':n+' times'
const ask=(type,contest)=>{const detail={contest,snapshot:null};document.dispatchEvent(new CustomEvent(type,{detail}));return detail.snapshot}

// ---- The Survivor archive. snap is survivor-app.js's poolcenter:survivor answer; archived says the owner closed the
// group's Survivor for the season (the page's own mark). What is said of anybody being in or out comes from the states the
// answer gives, which survivor-math worked out from verified finals and confirmed rulings; while the results are not loaded
// or the rulings cannot be read, nothing is said about in or out and no number of entries left is drawn.
export const BAR_HEIGHT=128
export function archiveModel(snap,{archived=false}={}){
  if(!snap||snap.ready!==true){
    const state=snap?.state==='failed'?'failed':snap?.state==='switching'?'switching':'loading'
    return{state,title:'Survivor',fact:'',since:null,notes:[],says:state==='failed'?'Survivor could not be loaded, so nothing is shown.':state==='switching'?'Getting that week\u2026':'Getting Survivor\u2026'}
  }
  const t=snap.tracked,week=snap.week,s=snap.summary,shown=snap.loaded===true&&snap.hold!==true
  const all=shown&&t.length>0&&t.every(e=>e.status==='out'&&Number.isInteger(e.outWeek)),last=all?Math.max(...t.map(e=>e.outWeek)):null
  const closed=archived&&all&&snap.latest===true
  const notes=[]
  if(snap.switchFailed)notes.push('The week you chose could not be opened, so this is still Week '+week+'.')
  if(!snap.loaded)notes.push(snap.failed?'The results could not be loaded, so nothing is said here about who is in or out.':'Checking the results\u2026')
  else if(snap.failed)notes.push('The results could not be checked just now. What is shown is from the last check.')
  if(snap.hold)notes.push('The pool\u2019s rulings can\u2019t be read right now, so nobody is counted as in or out.')
  else if(snap.rulingsStale)notes.push('The rulings could not be checked again just now. The last ones known are used.')
  if(snap.publishedStale)notes.push('This may not be the organizer\u2019s newest sheet: it could not be checked just now.')
  if(shown&&(snap.troubled||s.undecided>0))notes.push('Some results are not final or could not be checked, so these numbers can still change.')
  // The sentence: over for the group only when every one of the three is out; otherwise each one as it stands.
  const one=e=>e.status==='out'?e.name+' went out in Week '+e.outWeek+'.':e.status==='alive'?e.name+' is still in after Week '+week+'.'
    :e.status==='ruling'?e.name+' waits for the organizer\u2019s ruling on a game that was stopped.':e.status==='hold'?e.name+' is on hold until the rulings can be read.'
    :e.status==='live'&&!snap.failed?e.name+'\u2019s Week '+week+' game is being played.':e.name+' is not decided yet.'
  let says=''
  if(all){
    const longest=t.filter(e=>e.outWeek===last),rest=t.filter(e=>e.outWeek!==last)
    says='Over for your group. '+(rest.length?listed(longest.map(e=>e.name))+' lasted longest, to Week '+last+'. '+listed(rest.map((e,i)=>e.name+(i?'':' went out')+' in Week '+e.outWeek))+'.'
      :(t.length===3?'All three':'All of them')+' went out in Week '+last+'.')
  }else if(shown)says=t.map(one).join(' ')
  // Bars: how many entries were left after each week, the start first. An entry not decided yet still counts as left.
  const top=Math.max(1,snap.poolSize,...snap.progress.map(p=>p.left)),high=v=>v>0?Math.max(2,Math.round(v/top*BAR_HEIGHT)):0
  const bars=shown?[{key:'start',label:'Start',value:snap.poolSize,height:high(snap.poolSize),out:[],now:false},
    ...snap.progress.map(p=>({key:'w'+p.week,label:'W'+p.week,value:p.left,height:high(p.left),out:t.filter(e=>e.status==='out'&&e.outWeek===p.week).map(e=>e.name),now:p.week===week}))]:null
  const dense=!!bars&&bars.length>11
  if(bars)bars.forEach((b,i)=>{b.quiet=dense&&i%2===1&&i!==bars.length-1&&!b.out.length})
  const chartAlt=bars?'Entries left in the pool: '+snap.poolSize+' at the start'+snap.progress.map(p=>', '+p.left+' after Week '+p.week).join('')+'.':''
  const left=s.undecided>0?s.left+(s.left===1?' is':' are')+' still in or not decided yet':s.left+' came through it'
  const sum=!shown?'':week===1?snap.poolSize+' started. '+(s.undecided>0?left+' after Week 1':s.left+' came through Week 1')+'.'
    :snap.poolSize+' started. '+s.entering+(s.entering===1?' was':' were')+' left going into Week '+week+(closed?', the last week followed here,':'')+' and '+left+'.'
  // The picks of the three, week by week: the pick that ended a run is marked, and the weeks after it are empty.
  const weeks=Array.from({length:week},(_,i)=>i+1)
  const rows=t.map(e=>{
    const end=shown&&e.status==='out'&&Number.isInteger(e.outWeek)?e.outWeek:null
    return{name:e.name,cells:weeks.map(w=>{const pick=e.picks[w-1]||null
      return end&&w>end?{kind:'after',text:'',says:'out'}:end===w?{kind:'lost',text:pick||'none',says:(pick||'no pick')+', which ended the run'}:{kind:pick?'pick':'none',text:pick||'none',says:pick||'no pick'}})}
  })
  const ends=shown?t.filter(e=>e.status==='out'&&e.picks[e.outWeek-1]):[]
  const legend=!ends.length?'':ends.every(e=>e.how==='loss')?'A red, struck team is the loss that ended the run.':'A red, struck team is the pick that ended the run.'
  // How the week on screen was picked, most picked first, and who went out in it.
  let weekSays=''
  if(shown&&snap.picked.length){
    const groups=[];for(const p of snap.picked){const g=groups.at(-1);if(g&&g.count===p.count)g.teams.push(p.team);else groups.push({count:p.count,teams:[p.team]})}
    const parts=groups.slice(0,3).map(g=>g.teams.length===1?g.teams[0]+' was picked '+times(g.count)+'.':listed(g.teams)+(g.count===1?' once each.':' were picked '+times(g.count)+' each.'))
    const more=groups.slice(3).reduce((n,g)=>n+g.teams.length,0);if(more)parts.push(cap(many(more,'other team'))+(more===1?' was':' were')+' picked less often.')
    const mine=t.filter(e=>e.status==='out'&&e.outWeek===week).map(e=>e.name+(e.picks[week-1]?' with '+e.picks[week-1]:' without a pick'))
    if(s.outThisWeek>0)parts.push(cap(many(s.outThisWeek,'entry','entries'))+' went out'+(mine.length?', '+listed(mine)+' among them':'')+'.')
    else if(!s.undecided)parts.push('Nobody went out.')
    if(s.undecided>0)parts.push(cap(many(s.undecided,'entry','entries'))+(s.undecided===1?' is':' are')+' not decided yet.')
    weekSays=parts.join(' ')
  }
  return{state:'ready',title:'Survivor '+snap.season,fact:closed?'archive':'Week '+week,says,notes,shown,all,since:all?last:null,bars,chartAlt,sum,weeks,rows,legend,
    week:{title:'Week '+week+(closed?', the last one':''),fact:shown?s.picks+(s.picks===1?' pick':' picks'):'',says:weekSays},
    rulings:snap.rulings==null?'':snap.rulings?snap.rulings+(snap.rulings===1?' ruling':' rulings'):'No rulings',
    closing:closed?'Nothing new will be added here: nobody in your group is still in.':''}
}
// The line under "Survivor archive" on More. "since Week 9" only when the answer on screen says all three are out.
export function survivorSub(snap,archived){
  const since=archiveModel(snap,{archived}).since
  return archived?'Over for your group'+(since?' since Week '+since:''):since?'All three went out by Week '+since:'This week and who is still in'
}
export const askSurvivor=()=>ask('poolcenter:survivor','survivor')
export const survivorRowSub=()=>survivorSub(askSurvivor(),document.body.dataset.survivorArchived==='true')

// ---- Rules and rulings. answer is the poolcenter:rules answer of one contest; the model in it is contest-rulings.js's
// own (rulesModel), with the organizer's public notes. Its words are kept; three of them are said the page's way.
const RULING_WORD={APPLIED:'In force',HOLD:'On hold',WITHDRAWN:'Withdrawn','UNDER REVIEW':'Being checked'}
// What was recorded about a game, without the score source's own codes: its status as a word, and no event number.
export const plainEvidence=text=>plainRuling(text).replace(/\s*\u00b7\s*event\s+\d+/gi,'').replace(/\bSTATUS_([A-Z_]+)\b/g,(all,word)=>'listed as '+word.toLowerCase().replace(/_/g,' '))
// A ruling's day as on the rest of the page ("Dec 4"). A date without a time is that calendar day wherever the phone is.
export const rulingDay=date=>{const s=String(date??'');return(/^\d{4}-\d{2}-\d{2}$/.test(s)?dayWords(s+'T12:00:00Z',{timeZone:'UTC'}):dayWords(s))||s}
export const plainRuling=text=>String(text??'').replace(/policy revision (\d+)/gi,'version $1 of the rules').replace(/^UNDER REVIEW: /,'Being checked: ').replace(/^Recorded incident: ABSENT FROM WEEK (\d+) FEED/,'Recorded: not in the Week $1 scores')
  .replace(/^Recorded incident: /,'Recorded: ').replace(/\bthe NFL feed\b/g,'the NFL scores').replace(/\bfeed\b/gi,'scores').replace(/\s@\s/g,' at ').replace(/\bcommissioner(?=\b)/g,'organizer').replace(/\bCommissioner\b/g,'Organizer')
// What to write for one contest: [{key, kind: 'says'|'quiet'|'fact'|'head'|'line', text, label}] in order, and the fact for the head.
export function rulesPlan(answer){
  if(!answer||answer.ready!==true)return{fact:'',items:[{key:'wait',kind:'quiet',text:'The rules and rulings are not on screen yet.'}]}
  const m=answer.model
  if(!m)return{fact:'',items:[{key:'wait',kind:'quiet',text:'Getting the rules and rulings\u2026'}]}
  if(m.state==='inactive')return{fact:'No rulings',items:[{key:'none',kind:'says',text:'There are no rulings by game this season. Every game counts as the NFL records it.'}]}
  if(m.state!=='ready')return{fact:'On hold',items:[{key:'hold',kind:'says',text:'The rules and rulings could not be read or checked. Results that depend on them are on hold until they can be, and nothing is counted from the scores alone.'}]}
  const items=[],n=m.incidents.length
  if(m.stale)items.push({key:'stale',kind:'says',text:'The rules and rulings could not be checked again just now. These are the last ones checked.'})
  if(m.policy){
    items.push({key:'rule',kind:'fact',label:'A game that is stopped',text:m.policy.name},{key:'rule-text',kind:'quiet',text:plainRuling(m.policy.text)},{key:'rule-from',kind:'fact',label:'In force since',text:'Week '+m.policy.effectiveWeek})
    if(m.policy.publicNote)items.push({key:'rule-note',kind:'quiet',text:'The organizer\u2019s note: '+m.policy.publicNote})
  }
  if(m.revisions.length>1)items.push({key:'history',kind:'quiet',text:'How the rule changed: '+m.revisions.map(r=>plainRuling(r.name)+' from Week '+r.effectiveWeek).join(', then ')+'.'})
  if(!n)items.push({key:'empty',kind:'says',text:'The organizer has made no rulings'+(Number.isInteger(answer.week)?' through Week '+answer.week:'')+'.'})
  m.incidents.forEach((x,i)=>{
    const key='r'+i+'|'+(x.key??'')
    items.push({key,kind:'head',text:'Week '+x.week+' \u00b7 '+plainRuling(x.matchup),label:RULING_WORD[x.status]||'On hold'},{key:key+'d',kind:'line',text:plainRuling(x.detail)})
    if(x.review)items.push({key:key+'v',kind:'line',text:plainRuling(x.review)})
    if(x.evidence)items.push({key:key+'e',kind:'quiet',text:plainEvidence(x.evidence)+'.'})
    x.history.forEach((h,j)=>items.push({key:key+'h'+j,kind:'quiet',text:[plainRuling(h.label),rulingDay(h.date),h.note].filter(Boolean).join(' \u00b7 ')}))
  })
  return{fact:n?n+(n===1?' ruling':' rulings'):'No rulings',items}
}

// ---- Field Report: how the whole pool stands and picked, from insights.js's own model (insightsModel), in plain words.
// A place as the page says it, from the engine's short label ("T-5", "#5").
export const placeOf=label=>{const m=/^(T-|#)(\d+)$/.exec(String(label??''));return m?(m[1]==='T-'?'tied ':'')+ordinal(Number(m[2])):''}
const moveOf=move=>move>0?'up '+move:move<0?'down '+(-move):'no change'
const RESULT={correct:'won',incorrect:'lost',tie:'tied, a loss',pending:'not decided',void:'called off',hold:'on hold'}
export function reportPlan(model,{live=0}={}){
  if(!model||model.state!=='ready'){
    const why=model?.state==='loading'?'Getting the pool\u2019s picks\u2026':model?.state==='nofield'?'The organizer published only your four this week, so there is nothing to say about the whole pool.'
      :/on hold/i.test(model?.reason||'')?'Standings are on hold while the pool\u2019s rulings can\u2019t be read, so there is no report.':'The report can\u2019t be shown right now. It comes back by itself.'
    return{ready:false,why}
  }
  const m=model,l=m.leaders,f=m.favorites,a=m.agreement
  // Before a game is finished nobody has a place (Standings says Level), so none is said here either.
  const started=m.finals>0
  const facts=[['Most wins',started?l.wins+', by '+l.count+' of '+m.fieldSize+(l.count===1?' entry':' entries'):'Nobody has a win yet'],
    ['The pool\u2019s favorites',f.won+f.lost?f.won+'\u2013'+f.lost+' in finished games':m.finals?'No finished game has had a favorite yet':'No game is finished yet'],
    ['Games your four disagree on',a.split+' of '+a.total+(a.splitOpen?', '+a.splitOpen+' still to be decided':'')]]
  const rungs=m.ladder.map(r=>({wins:r.wins,count:r.count,bar:r.bar,names:r.tracked}))
  const entries=m.entries.map(e=>{
    if(e.noPicks)return{name:e.name,none:true,line:''}
    const g=e.against,picks=g.picks.map(p=>p.team+' over '+p.opponent+' ('+p.pct+'%, '+(RESULT[p.result]||'not decided')+')')
    return{name:e.name,none:false,sub:started?(live?'Finals ':'')+e.record+' \u00b7 '+((e.tied>1?'tied ':'')+ordinal(e.rank)):e.record+' \u00b7 no place yet',withPool:e.chalk===null?'':e.chalk+'%',against:String(g.total),went:g.total?g.hit+'\u2013'+g.miss+(g.open?', '+g.open+' not decided':''):'',
      line:g.total?e.name+' went against the pool '+times(g.total)+': '+listed(picks)+'.':''}
  })
  const open=m.open>0&&m.verified&&started
  const openSays=!m.open?(m.verified?'Every game is decided: the places above are this week\u2019s.':'No game is left to play, but the places above are not official yet: the scores, the rulings or the sheet are still being checked.')
    :!started?'Nobody has a place before the first game is finished, so there is nothing to move yet. This part starts with the first final.'
    :!m.verified?'This part waits until the scores, the rulings and the sheet have all been checked. It comes back by itself.'
    :'Where each of your four would stand in the whole pool if one game went either way and every other game stayed as it is now. A what-if, not a result.'
  const games=open?m.swings.map(g=>({key:g.index,title:g.away+' at '+g.home,away:g.away,home:g.home,says:(g.live?'Being played':'Still to come')+(g.tiebreak?' \u00b7 tiebreak game':''),
    pool:g.ownership?'The pool: '+g.away+' '+g.ownership.away+'%, '+g.home+' '+g.ownership.home+'%.':'',
    rows:g.outcomes.away.map((x,i)=>{const pick=g.picks[i]?.team,cell=o=>o.noPicks||!placeOf(o.label)?'':placeOf(o.label)+', '+moveOf(o.move);return{name:x.name,pick:pick?'picked '+pick:'no pick',away:cell(x),home:cell(g.outcomes.home[i])}})})):[]
  return{ready:true,fact:m.fieldSize+' entries'+(m.verified?'':', not official yet'),facts,rungs,through:'Entries at each number of wins, through '+many(m.finals,'finished game')+'.'+(m.entries.some(e=>e.noPicks)?' An entry without picks is not marked.':''),
    basis:live&&started?'While games are on, this report counts finished games only. Standings also counts the games on now as they stand, so a place there can differ.':'',
    grain:'With the pool is the average share of the pool on an entry\u2019s side. A pick goes against the pool when '+m.contrarianPct+'% of it or less made the same one.',entries,openSays,games}
}

// ---- The page part.
function textList(box,items){
  keyed(box,items,x=>x.kind+'|'+x.key,x=>{
    if(x.kind==='fact'){const d=el('div','sc-fact-row');d.append(el('span'),el('b'));return d}
    if(x.kind==='head'){const d=el('h3','sc-ruling');d.append(el('span'),el('small'));return d}
    return el('p',x.kind==='says'?'sc-ruling-says':x.kind==='line'?'sc-ruling-line':'sc-note')
  },(node,x)=>{
    if(x.kind==='fact'||x.kind==='head'){set(node.children[0],x.kind==='fact'?x.label:x.text);set(node.children[1],x.kind==='fact'?x.text:x.label)}else set(node,x.text)
  })
}
const cell=(tag,text,cls)=>el(tag,cls,text)
function boot(){
  const $=id=>document.getElementById(id),row=name=>document.querySelector('[data-row="'+name+'"]')
  const archived=()=>document.body.dataset.survivorArchived==='true'
  // Links already sent out for phone alerts (an invitation, a device check) open Home, where the alerts used to be. They go on
  // to Alerts, where push-client.mjs has read the same address and opened what the link is for.
  if(currentView()==='home'&&/[#&]alerts-(?:invite|check)(?:[=&]|$)/.test(globalThis.location?.hash||''))document.querySelector('[data-view-target="alerts"]')?.click()

  // -- Survivor. It has its own clock (survivor-app.js announces poolcenter:update), not the scene's.
  const drawSurvivor=()=>{
    const snap=askSurvivor()
    rowFact(row('more-survivor'),{sub:survivorSub(snap,archived())})
    if(currentView()!=='survivor'||!$('saSays'))return
    const m=archiveModel(snap,{archived:archived()}),ready=m.state==='ready'
    set($('saTitle'),m.title);set($('saFact'),m.fact);set($('saSays'),m.says);show($('saSays'),!!m.says)
    keyed($('saNotes'),m.notes,x=>x,()=>el('p'),(p,x)=>set(p,x))
    const bars=ready&&m.bars?m.bars:[]
    show($('saChartBox'),bars.length>0);attr($('saChart'),'aria-label',ready?m.chartAlt:null);set($('saSum'),ready?m.sum:'')
    keyed($('saChart'),bars,b=>b.key,()=>{const c=el('div','sa-col');c.append(el('span','sa-outs'),el('b','sa-n'),el('i','sa-bar'),el('small','sa-w'));return c},(c,b)=>{
      const [outs,n,bar,w]=c.children
      keyed(outs,b.out,x=>x,x=>{const o=el('span','sa-out');o.append(mark(shortName(x),'out'),el('em',null,'out'));return o},()=>{})
      set(n,b.quiet?'':b.value);set(w,b.quiet?'':b.label);cls(c,'is-now',b.now)
      const h=b.height+'px';if(bar.style.height!==h)bar.style.height=h
    })
    show($('saPicksBox'),ready&&m.rows.length>0)
    keyed($('saGridHead'),ready?['',...m.weeks]:[],x=>x,x=>{const th=cell(x===''?'td':'th',x===''?'':'W'+x);if(x!=='')th.scope='col';return th},()=>{})
    keyed($('saGridBody'),ready?m.rows:[],r=>r.name,()=>el('tr'),(tr,r)=>{
      keyed(tr,[{i:'name',name:r.name},...r.cells.map((c,i)=>({...c,i}))],c=>c.i,c=>{
        if(c.i==='name'){const th=el('th');th.scope='row';th.append(mark(shortName(c.name)));return th}
        const td=el('td');td.append(el('span'),el('span','pc-sr'));td.children[0].setAttribute('aria-hidden','true');return td
      },(td,c)=>{
        if(c.i==='name')return
        attr(td,'data-kind',c.kind);set(td.children[0],c.kind==='after'?'\u2013':c.text);set(td.children[1],c.says)
      })
    })
    set($('saLegend'),ready?m.legend:'');show($('saLegend'),ready&&!!m.legend)
    show($('saWeekBox'),ready&&(!!m.week.says||!!m.week.fact));set($('saWeekTitle'),ready?m.week.title:'');set($('saWeekFact'),ready?m.week.fact:'');set($('saWeekSays'),ready?m.week.says:'')
    rowFact(row('sa-rules'),{right:ready?m.rulings:''})
    set($('saClosing'),ready?m.closing:'');show($('saClosing'),ready&&!!m.closing)
  }
  document.addEventListener('poolcenter:update',event=>{if(event?.detail?.contest==='survivor')drawSurvivor()})
  document.addEventListener('poolcenter:viewchange',drawSurvivor)
  drawSurvivor()

  // -- Rules and rulings: this week's Pick'em rulings, then Survivor's. Each contest answers for itself.
  const drawRules=()=>{
    if(currentView()!=='rules'||!$('rulesPickem'))return
    const pickem=rulesPlan(ask('poolcenter:rules','pickem')),survivor=rulesPlan(ask('poolcenter:rules','survivor'))
    set($('rulesFact'),pickem.fact);textList($('rulesPickem'),pickem.items);set($('rulesSurvivorFact'),survivor.fact);textList($('rulesSurvivor'),survivor.items)
  }
  screen('rules',drawRules)
  document.addEventListener('poolcenter:update',drawRules)

  // -- Field Report.
  screen('report',scene=>{
    if(!$('reportWait'))return
    const p=reportPlan(scene?insightsModel(ask('poolcenter:insights','pickem')):{state:bootFailed()?'unavailable':'loading'},{live:scene?.status.live?scene.counts.live:0})
    set($('reportWait'),p.ready?'':p.why);show($('reportWait'),!p.ready);show($('reportBody'),p.ready);set($('reportFact'),p.ready?p.fact:'')
    if(!p.ready)return
    keyed($('reportFacts'),p.facts,f=>f[0],f=>{const d=el('div');d.append(el('dt',null,f[0]),el('dd'));return d},(d,f)=>set(d.lastChild,f[1]))
    set($('reportBasis'),p.basis);show($('reportBasis'),!!p.basis)
    set($('reportThrough'),p.through)
    keyed($('reportRungs'),p.rungs,r=>r.wins,()=>{const li=el('li','sc-rung');li.append(el('b'),el('span','sc-rung-bar'),el('span','sc-rung-n'),el('span','sc-marks'));li.children[1].append(el('i'));li.children[1].setAttribute('aria-hidden','true');return li},(li,r)=>{
      const [wins,bar,n,names]=li.children,w=r.bar+'%'
      set(wins,r.wins);set(n,r.count);cls(li,'is-mine',r.names.length>0);if(bar.firstChild.style.width!==w)bar.firstChild.style.width=w
      keyed(names,r.names,x=>x,x=>mark(shortName(x)),()=>{});attr(li,'aria-label',many(r.wins,'win')+': '+many(r.count,'entry','entries')+(r.names.length?', with '+listed(r.names):''))
    })
    set($('reportGrain'),p.grain)
    keyed($('reportEntries'),p.entries,e=>e.name,e=>{const tr=el('tr'),th=el('th');th.scope='row';th.append(el('b'),el('small'));tr.append(th,el('td'),el('td'),el('td'));return tr},(tr,e)=>{
      const [th,a,b,c]=tr.children
      set(th.children[0],e.name);set(th.children[1],e.none?'no picks this week':e.sub);set(a,e.none?'':e.withPool);set(b,e.none?'':e.against);set(c,e.none?'':e.went)
    })
    keyed($('reportAgainst'),p.entries.filter(e=>e.line),e=>e.name,()=>el('li'),(li,e)=>set(li,e.line))
    set($('reportOpenSays'),p.openSays)
    keyed($('reportGames'),p.games,g=>g.key,()=>{
      const box=el('article','sc-if'),head=el('h3'),table=el('table','sc-table sc-if-table'),tr=el('tr')
      head.append(el('span'),el('small'));tr.append(cell('th','Entry'),el('th'),el('th'));for(const th of tr.children)th.scope='col'
      table.append(el('thead'),el('tbody'));table.children[0].append(tr);box.append(head,el('p','sc-note'),table)
      return box
    },(box,g)=>{
      const [head,pool,table]=box.children,cols=table.children[0].children[0].children
      set(head.children[0],g.title);set(head.children[1],g.says);set(pool,g.pool);show(pool,!!g.pool);set(cols[1],'If '+g.away+' wins');set(cols[2],'If '+g.home+' wins')
      keyed(table.children[1],g.rows,r=>r.name,()=>{const tr=el('tr'),th=el('th');th.scope='row';th.append(el('b'),el('small'));tr.append(th,el('td'),el('td'));return tr},(tr,r)=>{
        set(tr.children[0].children[0],r.name);set(tr.children[0].children[1],r.pick);set(tr.children[1],r.away);set(tr.children[2],r.home)
      })
    })
  })

  // -- Phone alerts: whether they are on for this phone, as push-client.mjs says it. Nothing is said while it is not known.
  const phone=on=>rowFact(row('more-phone'),{right:on===true?'On':on===false?'Off':''})
  document.addEventListener('poolalerts:phone',event=>phone(event?.detail?.on))
  {const detail={on:null};document.dispatchEvent(new CustomEvent('poolalerts:phone-ask',{detail}));phone(detail.on)}
}
if(typeof document!=='undefined'&&typeof document.getElementById==='function')boot()
