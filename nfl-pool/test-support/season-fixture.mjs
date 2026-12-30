// A season for the Season screen's tests, made by season-record.js's own seasonSummary from a state and a history as the
// page would hand them over, so the screen is tested on the summary it is really told.
// by: one row a week, the wins of each of the four in the sheet's order. left: {week: games still to be played}.
// status: {week: 'loading' | 'unavailable' | 'hold' | 'incomplete' | 'missing' | 'delayed'}. missing: {week: [names the week
// does not list]}. none: {week: [names that sent no picks]}. onScreen: the week the page shows (its grade is the page's own).
import {seasonSummary} from '../season-record.js'
export const NAMES=['D.C.','JC','DJS','Thaddeus']
// The approved picture's season, in the sheet's order (D.C., JC, DJS, Thaddeus): wins of each in Weeks 1 to 13.
export const BY=[[9,8,9,8],[10,11,8,8],[8,10,8,7],[8,6,7,9],[6,11,8,7],[11,11,8,10],[7,12,9,10],[7,7,10,11],[9,9,11,11],[10,12,10,11],[8,10,12,10],[9,10,9,10],[11,9,11,8]]
export function summaryOf(by,{games=14,left={},status={},season=2026,index=null,onScreen=by.length,names=NAMES,missing={},none={}}={}){
  const grade=week=>({records:names.map((name,k)=>({id:'e'+k,identified:true,name,noSubmission:!!none[week]?.includes(name),w:by[week-1][k],l:games-(left[week]||0)-by[week-1][k],left:left[week]||0})).filter(r=>!(missing[week]||[]).includes(r.name)),
    games:{total:games,final:games-(left[week]||0),void:0,hold:0},settled:!left[week],unverified:status[week]==='incomplete'?1:0,rulings:status[week]==='hold'?'hold':'ok'})
  const weeks=by.map((_,i)=>i+1)
  const state={ready:true,season,week:onScreen,revision:1,publishedStale:false,index:index||weeks.filter(w=>status[w]!=='missing').map(week=>({season,week,revision:1})),
    current:{week:{tracked:names.map((name,k)=>({id:'e'+k,identified:true,name}))},feed:{fetchedAt:'x',failed:false},graded:grade(onScreen)}}
  const history=new Map(weeks.filter(w=>w!==onScreen&&status[w]!=='missing').map(week=>[week,status[week]==='loading'?{}:status[week]==='unavailable'?{rowError:'timed out'}:{prepared:{},revision:1,feedAt:1,feedError:status[week]==='delayed'?'x':null,graded:grade(week)}]))
  return seasonSummary(state,history)
}
