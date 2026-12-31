// Pure projection. No labels, selections or sort keys can break a scoring tie.
// Games and picks share a slate order, with sides encoded as "away" or "home".
const valid = n => Number.isSafeInteger(n) && n >= 0
const winner = g => g.home === g.away ? null : g.home > g.away ? 'home' : 'away'
function bits(n) {
  let count = 0
  while (n) { n &= n-1; count++ }
  return count
}

// For each possible outcome of the designated game, award this player every
// other open pick. Flipping any of those wins cannot improve their margin
// against ANY rival. Shared picks therefore never manufacture a path to first.
// For a tied rival, closest score is a half-line bounded by the midpoint.
// shares: recorded results let equal wins share a place, so a row that only loses on closest score still has a share of first.
function outlook(row, rows, tb, final, shares, confirmed) {
  if (final && !confirmed) return row.rank===1 ? 'Projected first' :
    shares&&!row.back ? 'Level on wins' : 'Outside projected first'
  if (final) return row.rank===1 ? 'First on results' : shares&&!row.back ? 'Level for first' : 'Out of first'
  // A missing selection loses even on a tie. A tied outcome on that game
  // therefore minimizes every rival's wins without adding one for this row.
  const paths = tb && !tb.final ? ['home','away',null] : [null]
  let uncertain=false, level=false
  for (const side of paths) {
    const point = r => Number(!!side && r.side===side)
    const wins = row.fixed + bits(row.a|row.h) + point(row)
    let low=0, high=Infinity, possible=true, most=true
    for (const r of rows) {
      if (r===row) continue
      const other = r.fixed + bits((r.a&row.a)|(r.h&row.h)) + point(r)
      if (other>wins) {most=false;break}
      if (other<wins || !tb) continue
      if (!valid(r.guess)) continue
      if (!valid(row.guess)) {possible=false;continue}
      const mid=(row.guess+r.guess)/2
      if (row.guess<r.guess) high=Math.min(high,Math.floor(mid))
      if (row.guess>r.guess) low=Math.max(low,Math.ceil(mid))
    }
    if (!most) continue
    level=true
    if (!possible || low>high) continue
    if (!tb) return 'Can finish first'
    const h=tb.home??0, a=tb.away??0
    if (tb.final) {
      if (low<=h+a && h+a<=high) return 'Can finish first'
      continue
    }
    // Use two/three-point scoring increments for a constructive witness.
    // Leave exceptional one-point sequences undecided, never eliminate on them.
    const first=side===null ? 2*Math.max(h,a) : side==='home' ?
      a+Math.max(h,a+1) : h+Math.max(a,h+1)
    const start=Math.max(low,first)
    if (start>high || (!side && start===high && start%2)) continue
    for (let sum=start;sum<=Math.min(high,start+5);sum++){
      if (!side) {
        if (!(sum%2) && sum/2-h!==1 && sum/2-a!==1) return 'Can finish first'
      } else {
        const base=side==='home'?a:h, other=side==='home'?h:a
        for (const extra of [0,2,3]) {
          const x=base+extra, y=sum-x
          if (y>x && y>=other && y-other!==1) return 'Can finish first'
        }
      }
    }
    uncertain=true
  }
  return uncertain?'First undecided':shares&&level?'Can still be level for first':'Out of first'
}

// delayed: the scores are old. hold: why paths to first are withheld although the scores are current, in the words shown.
// recorded: the finals were recorded for the pool. settled: nothing else is needed, so a week of finals is the result.
// paths: false leaves every outlook out. The race drawing asks "and if this one game ended that way?" of this same function
// (weekly-field.js), reads only the places and the wins behind, and has no use for the costly part.
// known: the scores at hand are current and complete. A game may carry begun: the NFL has started it, whatever the pool makes of it.
// Nothing counts yet either because no game has started (pre), which is said only when it is known, or because what has been
// played cannot be counted now (waiting): the scores or the pool's rulings cannot be read, or the only game begun is on hold.
// MODES: what the line says for each state. The drawing reads the state, never the words.
const MODES={pre:'Awaiting scores',waiting:'Awaiting scores',delayed:'Delayed · last known',provisional:'Provisional',recorded:'Recorded results',final:'Final results',live:'Live projection'}
export function fieldRace({entries,games,designated=-1,losses=false,delayed=false,hold='',recorded=false,settled=false,shares=false,paths=true,known=true,stamp,key}) {
  if (!entries?.length || !games?.length || games.length>16 ||
    new Set(entries.map(r=>r.id)).size!==entries.length ||
    games.some(g=>(g.live||g.final)&&!g.void&&(!valid(g.home)||!valid(g.away)))) return null
  const tb=games[designated]?.void ? null : games[designated]
  const total=tb && (tb.live||tb.final) ? tb.home+tb.away : null
  const final=games.every(g=>g.final||g.void)
  const started=games.some(g=>!g.void&&(g.final||(g.live&&winner(g))))
  // Under way and level is not "awaiting scores": the total is shown, and nobody leads yet.
  const level=!started&&games.some(g=>!g.void&&g.live)
  const rows=entries.map(e=>{
    // none: listed, but nothing was submitted, no pick and no prediction. It is ranked with the field and can never lead it.
    const r={...e,none:!!e.picks&&!e.picks.some(Boolean)&&!valid(e.guess),lead:false,w:0,l:0,fixed:0,lost:0,a:0,h:0,rank:null,back:null,gap:null,side:e.picks?.[designated],
      guess:tb?e.guess:null,diff:total!==null&&valid(e.guess)?Math.abs(total-e.guess):null}
    if (!e.picks) return r
    games.forEach((g,i)=>{
      if (g.void) return
      const p=e.picks[i]
      if (g.final || (g.live&&winner(g))) {
        const win=!!p&&winner(g)===p
        if (win) r.w++; else r.l++
        if (g.final) {if (win) r.fixed++; else r.lost++}
      }
      if (!g.final) {
        if (p && (!tb || i!==designated)) r[p==='away'?'a':'h'] |= 1<<i
      }
    })
    return r
  })
  const compare=(a,b)=>Number(!a.picks)-Number(!b.picks)||b.w-a.w||(losses?a.l-b.l:0)||
    (a.diff??Infinity)-(b.diff??Infinity)||0
  rows.sort(compare)
  const eligible=rows.filter(r=>r.picks)
  if (started) eligible.forEach((r,i)=>{
    r.rank=i&&compare(r,rows[i-1])===0?rows[i-1].rank:i+1
    r.back=rows[0].w-r.w
    if (!r.back && (!losses||rows[0].l===r.l) && r.diff!==null && rows[0].diff!==null)
      r.gap=r.diff-rows[0].diff
    r.lead=r.rank===1&&!r.none
    if (paths) r.outlook=r.none?'No picks':delayed||hold?'First undecided':outlook(r,eligible,tb,final,shares,recorded||settled)
  })
  // state: the same decision the line's words are made from, for a drawing to read. started: somebody has a win or a loss.
  const state=!started&&!level?(known&&!games.some(g=>g.begun)?'pre':'waiting'):delayed?'delayed':hold&&final&&(settled||recorded)?'provisional':recorded?'recorded':final&&settled?'final':'live'
  return {key,stamp,rows,size:eligible.length,leaders:eligible.filter(r=>r.lead),total,state,started,hold,known,
    mode:MODES[state]+(hold?' · '+hold:'')}
}
