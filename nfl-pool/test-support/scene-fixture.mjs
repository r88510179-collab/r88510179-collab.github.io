// A week for the screens' tests, as the engine would answer it: the poolcenter:field detail, the projection made from it,
// the Picks and Pick'em share snapshots, the season state and the rules, all from one short description, so they agree with
// each other the way the engine's own answers do. sceneOf(week) is the scene the screens would be told.
// games: [{away,home,state,as,hs,clock,kickoff,tiebreak}], state one of final, live, soon, hold, void, halted, unverified.
// four: {name:[picks as team codes or null..., guess]}. field: how many numbered entries beside them (their picks are made
// from the entry number, the same every run).
import {fieldRace} from '../field-race.js'
import {buildScene} from '../scene.js'
export const NOW=Date.parse('2026-12-07T02:30:00Z')
export const iso=ms=>new Date(ms).toISOString()
export const GAMES=[
  {away:'DET',home:'CHI',state:'final',as:27,hs:20,kickoff:'2026-12-03T18:00:00Z'},
  {away:'DAL',home:'NYG',state:'final',as:17,hs:24,kickoff:'2026-12-06T18:00:00Z'},
  {away:'HOU',home:'IND',state:'live',as:14,hs:10,clock:'9:12 - 3rd',kickoff:'2026-12-07T01:20:00Z'},
  {away:'JAX',home:'TEN',state:'live',as:20,hs:24,clock:'9:12 - 3rd',kickoff:'2026-12-07T01:20:00Z',tiebreak:true}]
export const FOUR={'D.C.':['DET','NYG','IND','JAX',66],JC:['DET','DAL','HOU','JAX',51],DJS:['DET','NYG','IND','JAX',45],Thaddeus:['CHI','NYG','IND','TEN',41]}
export function week({games=GAMES,four=FOUR,field=20,others=[],stamp=iso(NOW-4000),settled=true,fed=true,hold='',publishedAt='2026-12-03T14:00:00Z',revision=1,published=true,share={},rulings=0}={}){
  const n=games.length,names=Object.keys(four),tb=Math.max(0,games.findIndex(g=>g.tiebreak))
  const side=(g,team)=>team===g.away?'away':team===g.home?'home':null
  const entries=[...names.map((name,id)=>({id,mine:true,name,guess:four[name][n]??null,picks:games.map((g,i)=>side(g,four[name][i]))})),
    ...Array.from({length:field},(_,k)=>({id:names.length+k,mine:false,name:'field-'+String(k+1).padStart(4,'0'),guess:38+(k*7)%30,picks:games.map((g,i)=>(k*(i+3)+i)%3?'home':'away')})),
    ...others.map((o,k)=>({id:names.length+field+k,mine:false,name:o.name,guess:o.guess??null,picks:games.map((g,i)=>side(g,o.picks[i]))}))]
  const counted=g=>g.state==='final'||g.state==='live'
  const detail={key:JSON.stringify([2026,13,revision]),season:2026,week:13,stamp,settled,fed,hold:hold||(games.some(g=>g.state==='hold'||g.state==='halted')?'game on hold':''),losses:true,designated:tb,
    games:games.map(g=>({teams:[g.away,g.home],away:counted(g)||g.state==='void'&&g.as!=null?g.as??null:null,home:counted(g)||g.state==='void'&&g.hs!=null?g.hs??null:null,live:g.state==='live',final:g.state==='final',void:g.state==='void',hold:g.state==='hold'||g.state==='halted',kickoff:g.kickoff??null,clock:g.state==='live'?g.clock||'':'',tiebreak:!!g.tiebreak})),entries}
  const race={...detail,delayed:!settled||!fed,known:fed},model=fieldRace(race)
  if(model)model.playing=race.games.some(g=>!!g.live&&!g.final&&!g.void)
  const winner=g=>g.state==='final'&&g.as!==g.hs?(g.as>g.hs?g.away:g.home):null
  const grade=(team,g)=>g.state==='void'?'void':g.state==='hold'?'hold':g.state!=='final'?'pending':g.as===g.hs?'tie':team===winner(g)?'correct':'incorrect'
  const share1=(i,s)=>{const picked=entries.filter(e=>e.picks[i]).length,c=entries.filter(e=>e.picks[i]===s).length;return{pct:picked?Math.round(c/picked*100):0,count:c,total:picked}}
  const picks={ready:true,contest:'pickem',season:2026,week:13,revision,fieldSize:published?entries.length:null,tiebreakIndex:tb,
    entrants:names.map(name=>({name,noSubmission:four[name].slice(0,n).every(x=>x==null)&&four[name][n]==null,guess:four[name][n]??null})),
    games:games.map((g,i)=>({index:i,away:{code:g.away},home:{code:g.home},kickoff:g.kickoff??null,date:(g.kickoff||'2026-12-06').slice(0,10),
      kind:g.state==='void'?'void':g.state==='hold'?'hold':g.state==='final'?(g.as===g.hs?'tie':'final'):g.state==='soon'?'upcoming':g.state==='halted'&&g.as==null?'upcoming':'live',
      detail:g.state==='live'?g.clock||'':null,awayScore:g.as??null,homeScore:g.hs??null,winner:winner(g),void:g.state==='void',hold:g.state==='hold'?'x':null,tiebreak:!!g.tiebreak,
      issue:g.state==='halted'||g.state==='unverified'?'x':null,haltedAs:g.state==='halted'?(g.word||'Suspended'):null,stopped:['halted','unverified','hold'].includes(g.state),
      ownership:published?{away:share1(i,'away'),home:share1(i,'home')}:null,picks:names.map(name=>({name,team:four[name][i]??null,result:grade(four[name][i],g)}))}))}
  const rec=name=>{let w=0,l=0;games.forEach((g,i)=>{if(g.state!=='final')return;if(four[name][i]===winner(g))w++;else l++});return{w,l}}
  const rows=names.map(name=>({name,...rec(name)})).sort((a,b)=>b.w-a.w),left=games.filter(g=>g.state!=='final'&&g.state!=='void').length
  const troubled=games.filter(g=>g.state==='halted'||g.state==='unverified'||g.state==='hold').length
  const shared={ready:true,contest:'pickem',season:2026,week:13,revision,games:{total:n,final:games.filter(g=>g.state==='final').length,void:games.filter(g=>g.state==='void').length,live:games.filter(g=>g.state==='live').length,remaining:left},
    fieldSize:published?entries.length:null,entries:rows.map(r=>({name:r.name,w:r.w,l:r.l,left,groupRank:1+rows.filter(x=>x.w>r.w).length,leader:r.w===rows[0].w,noPicks:false})),
    feed:{fetchedAt:stamp,failed:false,incomplete:troubled>0,warnings:troubled,review:false},hold:false,rulingsStale:false,publishedStale:!settled,...share}
  return{field:published?detail:null,race:published?race:null,model:published?model:null,picks,share:shared,
    season:{ready:true,season:2026,week:13,current:{week:{publishedAt}}},rules:{ready:true,model:{state:'ready',incidents:Array.from({length:rulings},()=>({}))}},page:{switchError:null}}
}
export const sceneOf=(w,{now=NOW,paused=false,previous=null}={})=>buildScene({...w,paused,now},previous)
