import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {projectScoreboard} from './score-proxy/index.mjs';
import {survivorBuildResults} from './survivor-math.js';

const appSource=readFileSync(new URL('./weekly-app.js',import.meta.url),'utf8');
// HDC-12: the page imports the contest-ruling evaluator; where it does, point that import at the module's file URL so the
// page still loads from a data: URL. Before HDC-12 there is no such import and the source is used as it is.
const rulingsFrom=appSource.match(/from '\.\/contest-rulings\.js\?v=\d+';/)?.[0]??null;
const source=rulingsFrom?appSource.replace(rulingsFrom,`from '${new URL(rulingsFrom.slice("from '".length,-"';".length),import.meta.url).href}';`):appSource;
const from="from './public-math.js?v=3';";
assert(source.includes(from),'harness expects the public-math import');
assert(source.includes("if(ctl)ctl.abort()"),'overlapping Pick’em refreshes must abort the older request');
assert(source.includes("if(id!==gen)return"),'late Pick’em responses must be generation-gated');
const patched=source.replace(from,`from '${new URL('./public-math.js?v=3',import.meta.url).href}';`);
let instance=0;

class El{
  constructor(){this.textContent='';this.innerHTML='';this.className='';this.value='';this.hidden=false;this.disabled=false;this.style={};this.listeners={};this.children=[]}
  // As in the DOM, textContent reads back as a string: an assigned number shows as its decimal text, null as ''.
  get textContent(){return this.text}
  set textContent(v){this.text=v==null?'':String(v)}
  addEventListener(t,f){(this.listeners[t]||=[]).push(f)}
  replaceChildren(...nodes){this.children=[...nodes]}
  appendChild(node){this.children.push(node);return node}
}
const flush=async(n=20)=>{for(let i=0;i<n;i++)await new Promise(r=>setTimeout(r,0))};
const config={schemaVersion:1,season:2026,week:3,tiebreakGameIndex:0,
  games:[{away:'DEN',home:'KC',awayNumber:1,homeNumber:2,date:'2026-09-27'}],
  participants:[
    {id:'dc',displayName:'D.C.',pickNumbers:[1],tiebreak:41},
    {id:'djs',displayName:'DJS',pickNumbers:[2],tiebreak:44}
  ]
};
const game=({season=2026,seasonType=2,week=3,away='DEN',home='KC',id=`${away.toLowerCase()}-${home.toLowerCase()}`,awayScore='24',homeScore='17'}={})=>({
  id,season:{year:season,type:seasonType},week:{number:week},
  status:{type:{state:'post',completed:true,shortDetail:'Final'}},
  competitions:[{competitors:[
    {homeAway:'away',team:{abbreviation:away},score:awayScore},
    {homeAway:'home',team:{abbreviation:home},score:homeScore}
  ]}]
});

// HDC-12: the contest rules and rulings, served as the Neon Data API serves them to the anonymous role. Only the granted
// public columns can be selected (select=* or any other column is refused, as PostgREST refuses a column the role may not
// read) and rows are filtered by the request's eq./lte. filters. The stored rows carry the private columns too, so a request
// for one fails. By default: one valid contest, its revision-1 policy and no ruling, so every page above renders as before.
const RULING_COLUMNS={
  nfl_contests:['contest_id','season','contest_type','display_name','starts_at','created_at'],
  nfl_contest_policies:['contest_id','contest_type','revision','effective_week','halted_game_policy','public_note','created_at'],
  nfl_incident_rulings:['ruling_id','contest_id','contest_type','week','away_team','home_team','policy_revision','chain_seq','parent_ruling_id','consequence','incident_status','event_id','evidence_source','public_note','created_at']
};
const PK_CONTEST='pool-center-2026-pickem',PRIVATE={admin_note:'PRIVATE ADMIN NOTE',created_by:'auth-user-7f3a'};
const pkContestRow=(o={})=>({contest_id:PK_CONTEST,season:2026,contest_type:'pickem',display_name:"Pool Center 2026 Pick'em",starts_at:'2026-09-01T00:00:00+00:00',created_at:'2026-10-08T12:00:00+00:00',created_by:PRIVATE.created_by,...o});
const pkPolicyRow=(o={})=>({contest_id:PK_CONTEST,contest_type:'pickem',revision:1,effective_week:1,halted_game_policy:'void',public_note:'Approved policy for this contest.',created_at:'2026-10-08T12:00:00+00:00',...PRIVATE,...o});
const pickemStore=(o={})=>({nfl_contests:[pkContestRow()],nfl_contest_policies:[pkPolicyRow()],nfl_incident_rulings:[],...o});
function dataApi(table,rows,u){
  const select=(u.searchParams.get('select')||'*').split(','),allowed=RULING_COLUMNS[table];
  if(select.some(c=>!allowed.includes(c)))return{ok:false,status:401,json:async()=>({code:'42501',message:`permission denied for table ${table}`})};
  const filters=[...u.searchParams].filter(([k])=>k!=='select'&&k!=='order');
  if(filters.some(([k,v])=>!allowed.includes(k)||!/^(eq|lte)\./.test(v)))return{ok:false,status:400,json:async()=>({message:'unsupported filter'})};
  const keep=row=>filters.every(([k,v])=>{const [op,...rest]=v.split('.'),want=rest.join('.'),have=row[k],w=typeof have==='number'?Number(want):want;return op==='eq'?have===w:have<=w});
  return{ok:true,status:200,json:async()=>structuredClone(rows.filter(keep).map(row=>Object.fromEntries(select.map(c=>[c,row[c]]))))};
}
// HDC-15: the Pick'em publication table (nfl_pool_weeks) as the Data API serves it to the anonymous role: eq. filters and
// the requested column list are applied (a missing value reads as null); rows keep the order the fixture lists them in,
// which is the order a request asks for. A column the table does not have, or any other filter, is refused.
const PUB_COLUMNS=['season','week','status','config','revision','published_at','locked_at','source_filename','source_sha256','created_at','updated_at'];
function publicationApi(rows,u){
  const select=(u.searchParams.get('select')||'*').split(',');
  if(select.some(c=>c!=='*'&&!PUB_COLUMNS.includes(c)))return{ok:false,status:400,json:async()=>({message:'unknown column'})};
  const filters=[...u.searchParams].filter(([k])=>k!=='select'&&k!=='order');
  if(filters.some(([k,v])=>!PUB_COLUMNS.includes(k)||!/^eq\./.test(v)))return{ok:false,status:400,json:async()=>({message:'unsupported filter'})};
  const keep=row=>filters.every(([k,v])=>String(row[k])===v.slice(3));
  return{ok:true,status:200,json:async()=>structuredClone(rows.filter(keep).map(row=>select.includes('*')?row:Object.fromEntries(select.map(c=>[c,row[c]??null]))))};
}

// HDC-15: the page's publication rows (by default the one locked row of the config, keyed by its own season and week), a log
// of every request by kind (token, index: a publication read without a config, row: one with a config, rulings, score),
// per-kind hooks that can answer a request instead of the default (bootHooks are in place before the page boots), the History
// API calls, the document's visibility and the bottom-nav clicks. refresh() is a visible timer tick (the tick a browser runs), tick() the timer callback as the document
// currently is, resume() a hidden-to-visible transition.
async function view({weekConfig=config,initialScorePayload={events:[game()]},store=pickemStore(),published=null,search='?view=home',tokenTtl=3600,bootHooks={}}={}){
  const els=new Map(),$=id=>{if(!els.has(id))els.set(id,new El());return els.get(id)},docListeners={};
  const doc={
    body:{dataset:{}},title:'',visibilityState:'hidden',
    getElementById:$,querySelectorAll(){return[]},
    createElement(){return new El()},
    addEventListener(t,f){(docListeners[t]||=[]).push(f)},
    dispatchEvent(e){for(const fn of docListeners[e.type]||[])fn(e);return true}
  };
  const windowListeners={},historyCalls=[];
  globalThis.document=doc;
  globalThis.window={addEventListener(t,f){(windowListeners[t]||=[]).push(f)},scrollTo(){}};
  globalThis.location={href:`https://example.test/nfl-pool/${search}`,search};
  globalThis.history={state:null,pushState(_s,_t,u){historyCalls.push(['push',String(u)])},replaceState(_s,_t,u){historyCalls.push(['replace',String(u)])}};
  let tick=null,scorePayload=structuredClone(initialScorePayload),scoreFailure=false,scoreCalls=0;const rulingRequests=[],calls=[],hooks={...bootHooks};
  const pub=published?structuredClone(published):[{season:weekConfig?.season??2026,week:weekConfig?.week??3,status:'locked',revision:1,config:structuredClone(weekConfig)}];
  globalThis.setInterval=(fn,ms)=>{assert.equal(ms,10000);tick=fn;return 0};
  const mint=()=>'x.'+Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+tokenTtl})).toString('base64url')+'.y',token=mint();
  globalThis.fetch=async (url,init={})=>{
    const u=new URL(url);
    if(u.pathname.endsWith('/token/anonymous')){calls.push({kind:'token',url:u});const answer={ok:true,json:async()=>({token:tokenTtl===3600?token:mint()})};return hooks.token?.(u,init,answer)??answer}
    if(u.pathname.endsWith('/nfl_pool_weeks')){
      const kind=(u.searchParams.get('select')||'*').split(',').some(c=>c==='config'||c==='*')?'row':'index';
      calls.push({kind,url:u,authorization:init.headers?.Authorization??null});
      return hooks[kind]?.(u,init)??publicationApi(pub,u);
    }
    const table=Object.keys(RULING_COLUMNS).find(t=>u.pathname.endsWith(`/${t}`));
    if(table){
      rulingRequests.push({table,url:u,authorization:init.headers?.Authorization??null});calls.push({kind:'rulings',url:u});
      const rows=store[table];
      if(typeof rows==='function')return rows(u,init);
      if(typeof rows==='number')return{ok:false,status:rows,json:async()=>({})};
      return dataApi(table,rows,u);
    }
    scoreCalls++;calls.push({kind:'score',url:u});
    const hooked=hooks.score?.(u,init);if(hooked)return hooked;
    if(scoreFailure)return{ok:false,status:503,json:async()=>({})};
    return{ok:true,status:200,json:async()=>structuredClone(scorePayload)};
  };
  // badge, raceStatus and LAST_RACE are exported from this test instance only, so they can be checked directly.
  const mod=await import(`data:text/javascript;base64,${Buffer.from(patched+`\nexport {badge,raceStatus,LAST_RACE};\n//instance ${++instance}`).toString('base64')}`);
  await flush();
  const warning=()=>$('error').children[0]?.textContent||'';
  const setVisibility=state=>{doc.visibilityState=state;for(const fn of docListeners.visibilitychange||[])fn()};
  return{
    $,warning,mod,store,rulingRequests,token,doc,pub,calls,hooks,historyCalls,setVisibility,
    html:()=>[...els.values()].map(e=>`${e.innerHTML}\n${e.textContent}`).join('\n'),
    setPayload:v=>{scorePayload=v},
    setFailure:v=>{scoreFailure=v},
    tick:()=>tick(),
    click:target=>{for(const fn of docListeners.click||[])fn({target:{closest:s=>s==='[data-view-target]'?{dataset:{viewTarget:target}}:null},preventDefault(){}})},
    refresh:async()=>{doc.visibilityState='visible';tick();await flush()},
    resume:async()=>{const before=scoreCalls;setVisibility('hidden');setVisibility('visible');await flush();return scoreCalls-before}
  };
}

{
  const v=await view();
  assert.equal(v.$('leaderName').textContent,'D.C.');
  assert.equal(v.$('leaderRecord').textContent,'1–0','exactly one competition with one away/home pair must be accepted');
  assert.equal(v.warning(),'','valid one-competition event should not warn');

  v.setPayload({events:[game({week:4,awayScore:'10',homeScore:'31'})]});await v.refresh();
  assert.equal(v.$('leaderName').textContent,'D.C.','wrong-week feed must not replace the verified result');
  assert.match(v.warning(),/feed week 4 does not match 3/);

  v.setPayload({events:[game({season:2025,awayScore:'10',homeScore:'31'})]});await v.refresh();
  assert.equal(v.$('leaderName').textContent,'D.C.');
  assert.match(v.warning(),/feed season 2025 does not match 2026/);

  v.setPayload({events:[game({seasonType:1,awayScore:'10',homeScore:'31'})]});await v.refresh();
  assert.equal(v.$('leaderName').textContent,'D.C.');
  assert.match(v.warning(),/feed season type 1 is not regular season/);

  const malformed=game({awayScore:'10',homeScore:'31'});
  malformed.competitions[0].competitors.push({homeAway:'away',team:{abbreviation:'LV'},score:'7'});
  v.setPayload({events:[malformed]});await v.refresh();
  assert.equal(v.$('leaderName').textContent,'D.C.','incorrect competitor cardinality must not replace the verified result');
  assert.equal(v.$('leaderRecord').textContent,'1–0');
  assert.match(v.warning(),/malformed competitor data ignored/);

  const malformedCases=[
    ['zero competitions',e=>{e.competitions=[]}],
    ['multiple competitions',e=>{e.competitions.push(structuredClone(e.competitions[0]))}],
    ['null competition',e=>{e.competitions=[null]}],
    ['empty competition object',e=>{e.competitions=[{}]}],
    ['null competitors collection',e=>{e.competitions[0].competitors=null}],
    ['non-array competitors',e=>{e.competitions[0].competitors={}}],
    ['null competitor entry',e=>{e.competitions[0].competitors=[null,{homeAway:'home',team:{abbreviation:'KC'},score:'31'}]}],
    ['duplicate away roles',e=>{e.competitions[0].competitors=[{homeAway:'away',team:{abbreviation:'DEN'},score:'10'},{homeAway:'away',team:{abbreviation:'KC'},score:'31'}]}],
    ['duplicate home roles',e=>{e.competitions[0].competitors=[{homeAway:'home',team:{abbreviation:'DEN'},score:'10'},{homeAway:'home',team:{abbreviation:'KC'},score:'31'}]}]
  ];
  for(const [label,mutate] of malformedCases){
    const event=game({awayScore:'10',homeScore:'31'});mutate(event);
    v.setPayload({events:[event]});await v.refresh();
    assert.equal(v.$('leaderRecord').textContent,'1–0',`${label}: malformed event must preserve last-good game state`);
    assert(v.warning(),`${label}: malformed event must surface a warning`);
    assert.doesNotMatch(v.$('sync').textContent,/^FEED UNAVAILABLE/,`${label}: malformed event must not become a feed outage`);
    assert.match(v.$('sync').textContent,/^INCOMPLETE/,`${label}: malformed event should surface incomplete state`);
  }

  v.setFailure(true);await v.refresh();
  assert.match(v.$('sync').textContent,/^FEED UNAVAILABLE/,'legitimate score-feed/network failure must remain FEED UNAVAILABLE');
  assert.equal(v.$('leaderRecord').textContent,'1–0','feed failure must preserve last-good standings');

  v.setFailure(false);v.setPayload({events:[game()]});
  assert.equal(await v.resume(),1,'foreground resume must start exactly one Pick’em refresh');
}

{
  // A proven tracked no-submission row is a real tracked entry: it loads, shows NO PICK, and scores as no picks.
  // The tiebreak note lists every tracked guess, NO PICK included, only until the tiebreak game is final; from then on it
  // shows the final total for everyone. The missing tiebreak is never invented: the standings show "—" with no
  // difference, so Thaddeus cannot win a tiebreak.
  const noSubmission=structuredClone(config);
  noSubmission.participants.push({id:'thaddeus',displayName:'Thaddeus',pickNumbers:[null],tiebreak:null});
  const kickoff=game({awayScore:'0',homeScore:'0'});kickoff.status={type:{state:'pre',completed:false,shortDetail:'Sun 4:25 PM'}};
  const v=await view({weekConfig:noSubmission,initialScorePayload:{events:[kickoff]}});
  const pickRow=name=>v.$('pickBody').innerHTML.split('</tr>').find(r=>r.includes(`<td class="name">${name}</td>`))||'';
  assert.equal(v.warning(),'');
  assert.equal(v.$('tbNote').textContent,'Tiebreak guesses: D.C. 41 · DJS 44 · Thaddeus NO PICK.');
  assert.match(pickRow('Thaddeus'),/<td class="c pending">.*NO PICK/);
  assert.doesNotMatch(pickRow('D.C.'),/NO PICK/);

  v.setPayload({events:[game()]});await v.refresh();
  assert.equal(v.warning(),'');
  assert.equal(v.$('leaderName').textContent,'D.C.');
  assert.equal(v.$('leaderRecord').textContent,'1–0');
  assert.equal(v.$('tbNote').textContent,'Tiebreak final total: 41. Tiebreak differences are active.');
  const cells=row=>[...row.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(m=>m[1].replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim());
  const standings=v.$('standings').innerHTML.split('</tr>').filter(Boolean).map(cells);
  // rank, entry, W, L, tiebreak: a no-pick is a miss once the game is decided, and it has no tiebreak difference
  assert.deepEqual(standings.map(r=>[r[0],r[1],r[3],r[4],r[r.length-1]]),[['1','D.C.','1','0','41 Δ 0'],['2','DJS','0','1','44 Δ 3'],['3','Thaddeus','0','1','—']]);
  assert.match(pickRow('Thaddeus'),/<td class="c bad">.*NO PICK.*✕/);
}


{
  // Geometry-validated anonymous field rows may contain multiple proven empty pick cells and a missing Pts/tiebreak.
  const fieldConfig={schemaVersion:1,season:2026,week:3,tiebreakGameIndex:0,fullFieldReady:true,fullFieldValidationVersion:3,competitionSize:4,fullFieldEntryCount:2,
    games:[
      {away:'DEN',home:'KC',awayNumber:1,homeNumber:2,date:'2026-09-27'},
      {away:'MIA',home:'BUF',awayNumber:3,homeNumber:4,date:'2026-09-27'}
    ],
    participants:[
      {id:'dc',displayName:'D.C.',pickNumbers:[1,3],tiebreak:41},
      {id:'djs',displayName:'DJS',pickNumbers:[2,4],tiebreak:44}
    ],
    fieldEntries:[
      {id:'field-001',pickNumbers:[0,0],tiebreak:42},
      {id:'field-002',pickNumbers:[1,4],tiebreak:null}
    ]
  };
  const initial={events:[game(),game({away:'MIA',home:'BUF',awayScore:'10',homeScore:'20'})]};
  const v=await view({weekConfig:fieldConfig,initialScorePayload:initial});
  assert.equal(v.warning(),'');
  assert.equal(v.$('entryCount').textContent,'4');
}

{
  // The anonymous no-pick limit follows the config's validation version. Version 3 accepts the empty-cell shapes PDF
  // geometry recovery produces; earlier versions (2, or none) keep one explicit no-pick and a required tiebreak, so a
  // legacy config never gains version-3 permissions. A refused config never renders.
  const games=[['DEN','KC'],['MIA','BUF'],['NYJ','NE']].map(([away,home],i)=>({away,home,awayNumber:2*i+1,homeNumber:2*i+2,date:'2026-09-27'}));
  const week=(version,entries)=>({schemaVersion:1,season:2026,week:3,tiebreakGameIndex:0,games,
    ...(version===undefined?{}:{fullFieldValidationVersion:version}),fullFieldReady:true,competitionSize:2+entries.length,fullFieldEntryCount:entries.length,
    participants:[{id:'dc',displayName:'D.C.',pickNumbers:[1,3,5],tiebreak:41},{id:'djs',displayName:'DJS',pickNumbers:[2,4,6],tiebreak:44}],
    fieldEntries:entries.map(([pickNumbers,tiebreak],i)=>({id:`field-00${i+1}`,pickNumbers,tiebreak}))});
  const initial={events:[game(),game({away:'MIA',home:'BUF',awayScore:'10',homeScore:'20'}),game({away:'NYJ',home:'NE',awayScore:'13',homeScore:'9'})]};
  // The refusal message when the page refuses the config, else what it rendered. The page logs a refused config with
  // console.error; keep the expected refusals out of the test output.
  const load=async cfg=>{
    const log=console.error;console.error=()=>{};
    try{const v=await view({weekConfig:cfg,initialScorePayload:initial});return v.$('sync').textContent==='CONFIG UNAVAILABLE'?v.$('error').innerHTML:{entryCount:v.$('entryCount').textContent,warning:v.warning()}}
    finally{console.error=log}
  };
  // version 3: two empty picks with a tiebreak, one empty pick without a tiebreak, every pick made without a tiebreak
  assert.deepEqual(await load(week(3,[[[0,0,5],42],[[1,0,6],null],[[2,4,6],null]])),{entryCount:'5',warning:''});
  for(const version of [2,undefined]){
    assert.deepEqual(await load(week(version,[[[0,3,6],42]])),{entryCount:'3',warning:''},`version ${version}: one no-pick`);
    for(const pickNumbers of [[0,0,5],[0,0,0]])assert.match(await load(week(version,[[pickNumbers,42]])),/Unable to load weekly pool data: field 1: too many no-picks/,`version ${version}: ${pickNumbers}`);
    assert.match(await load(week(version,[[[1,3,5],null]])),/Unable to load weekly pool data: Invalid entry field 1/,`version ${version}: missing tiebreak`);
  }
}

{
  const mixedConfig={schemaVersion:1,season:2026,week:3,tiebreakGameIndex:0,
    games:[
      {away:'DEN',home:'KC',awayNumber:1,homeNumber:2,date:'2026-09-27'},
      {away:'MIA',home:'BUF',awayNumber:3,homeNumber:4,date:'2026-09-27'}
    ],
    participants:[
      {id:'dc',displayName:'D.C.',pickNumbers:[1,3],tiebreak:41},
      {id:'djs',displayName:'DJS',pickNumbers:[2,4],tiebreak:44}
    ]
  };
  const initial={events:[game(),game({away:'MIA',home:'BUF',awayScore:'10',homeScore:'20'})]};
  const v=await view({weekConfig:mixedConfig,initialScorePayload:initial});
  assert.equal(v.$('leaderRecord').textContent,'1–1','mixed-feed harness should begin from two verified finals');

  const malformed=game({awayScore:'10',homeScore:'31'});malformed.competitions[0].competitors={};
  const validUpdate=game({away:'MIA',home:'BUF',awayScore:'30',homeScore:'20'});
  v.setPayload({events:[malformed,validUpdate]});await v.refresh();
  assert.equal(v.$('leaderName').textContent,'D.C.');
  assert.equal(v.$('leaderRecord').textContent,'2–0','valid event must update while malformed matchup preserves its last-good DEN result');
  assert.match(v.warning(),/DEN-KC:/,'malformed expected event must surface a matchup warning');
  assert.match(v.$('sync').textContent,/^INCOMPLETE/);
  assert.match(v.$('sync').textContent,/1 warning/,'mixed feed should count only the affected malformed matchup');
  assert.doesNotMatch(v.$('sync').textContent,/FEED UNAVAILABLE/,'one malformed event must not turn a usable mixed feed into an outage');
}

// HDC-06 helpers. A proven tracked no-submission entry (every pick and the tiebreak null) has no possible picks. While games
// remain it takes no part in the group race: it never makes a swing game, never contends, has no ceiling and no rooting
// chips, and every submitter's swing, race-path, status, ceiling, rooting and impact output is exactly what it would be if
// that entry were not tracked at all. Completed weeks render as before, and no badge requests a logo for an empty code.
const scheduled=({away,home,id=`${away.toLowerCase()}-${home.toLowerCase()}`})=>({id,season:{year:2026,type:2},week:{number:3},
  status:{type:{state:'pre',completed:false,shortDetail:'Sun 1:00 PM'}},
  competitions:[{competitors:[{homeAway:'away',team:{abbreviation:away}},{homeAway:'home',team:{abbreviation:home}}]}]
});
const raceRows=v=>v.$('raceList').innerHTML.split('<div class="race-row">').slice(1).map(row=>({
  name:row.match(/<div class="race-name">(.*?)<\/div>/)[1],
  status:row.match(/<span class="status-pill [^"]*">(.*?)<\/span>/)[1],
  note:row.match(/<div class="race-sub">(.*?)<\/div>/)[1],
  roots:[...(row.split('<div class="rooting">')[1]||'').matchAll(/<span class="root-chip[^"]*"><span class="badge[^"]*"[^>]*><span class="badge-fallback">(.*?)<\/span>/g)].map(m=>m[1]),
  html:row
}));
// [name, status pill, note, rooting chips] for each race row
const race=v=>raceRows(v).map(({name,status,note,roots})=>[name,status,note,roots]);
// [[away, impact], [home, impact], ['TIE', impact]] for each swing game
const swingGames=v=>v.$('swingList').innerHTML.split('<div class="swing-item">').slice(1).map(item=>[...item.matchAll(/<div class="impact[^"]*"><b>(.*?)<\/b> (.*?)<\/div>/g)].map(m=>[m[1],m[2]]));
const matchups=v=>swingGames(v).map(([away,home])=>`${away[0]}@${home[0]}`);
const standingCells=v=>v.$('standings').innerHTML.split('</tr>').filter(Boolean).map(row=>[...row.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(m=>m[1].replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim()));
const noEmptyLogo=(v,label)=>assert(!v.html().includes('/500/.png'),`${label}: no rendered panel may request an empty-code team logo`);
const without=(cfg,names)=>({...structuredClone(cfg),participants:cfg.participants.filter(p=>!names.includes(p.displayName))});
// The race the submitters see must be exactly the race of the same week with the no-submission entries not tracked at all.
// Call it last in a block: the absent-week instance takes over the shared document.
async function sameAsAbsent(present,cfg,names,events,label){
  const absent=await view({weekConfig:without(cfg,names),initialScorePayload:{events}});
  assert.equal(absent.warning(),'');
  for(const id of ['swingLeft','swingMeta','scenarioCount'])assert.equal(present.$(id).textContent,absent.$(id).textContent,`${label}: ${id} must equal the week without ${names.join(' and ')}`);
  assert.equal(present.$('swingList').innerHTML,absent.$('swingList').innerHTML,`${label}: swing games, pickers and impact text must equal the week without ${names.join(' and ')}`);
  assert.deepEqual(raceRows(present).filter(r=>!names.includes(r.name)).map(r=>r.html),raceRows(absent).map(r=>r.html),`${label}: every submitter race row must equal the week without ${names.join(' and ')}`);
  const submitters=v=>{const r=v.mod.raceStatus();return{outcomes:r.outcomes,racePaths:r.racePaths,items:r.items.filter(x=>!names.includes(x.name))}};
  assert.deepEqual(submitters(present),submitters(absent),`${label}: every submitter's status, ceiling, roots and race paths must equal the week without ${names.join(' and ')}`);
}
// Four games: every ballot picks KC and BUF; the ballots split NYJ/NE and WAS/PHI. WAS-PHI is the tiebreak game.
const nsGames=[['DEN','KC'],['MIA','BUF'],['NYJ','NE'],['WAS','PHI']].map(([away,home],i)=>({away,home,awayNumber:2*i+1,homeNumber:2*i+2,date:'2026-09-27'}));
const nsBallots={'D.C.':[[2,4,5,7],41],JC:[[2,4,5,8],44],DJS:[[2,4,6,7],38],Thaddeus:[[2,4,6,8],47]};
const nsWeek=noSubmission=>({schemaVersion:1,season:2026,week:3,tiebreakGameIndex:3,games:structuredClone(nsGames),
  participants:Object.entries(nsBallots).map(([name,[pickNumbers,tiebreak]])=>noSubmission.includes(name)
    ?{id:name,displayName:name,pickNumbers:nsGames.map(()=>null),tiebreak:null}
    :{id:name,displayName:name,pickNumbers:pickNumbers.slice(),tiebreak})
});
// ESPN spells Washington WSH; the config's WAS matches it through the alias.
const nsScheduled=()=>[scheduled({away:'DEN',home:'KC'}),scheduled({away:'MIA',home:'BUF'}),scheduled({away:'NYJ',home:'NE'}),scheduled({away:'WSH',home:'PHI'})];

{
  // HDC-06 NS-A. Before kickoff D.C., JC and DJS agree on KC and BUF and disagree on NYJ/NE and WAS/PHI; Thaddeus submitted
  // nothing. Only the two disagreements are swing games: 3^4 outcomes and 3^2 race paths. Thaddeus is OUT with no picks.
  const v=await view({weekConfig:nsWeek(['Thaddeus']),initialScorePayload:{events:nsScheduled()}});
  assert.equal(v.warning(),'');
  assert.equal(v.$('swingLeft').textContent,'2','a no-submission entry must not turn games every submitter agrees on into swing games');
  assert.equal(v.$('swingMeta').textContent,'2 left');
  assert.deepEqual(matchups(v),['NYJ@NE','WAS@PHI'],'the swing list holds exactly the games the submitters disagree on');
  assert.equal(v.$('scenarioCount').textContent,'81 outcomes · 9 race paths');
  assert.deepEqual(race(v),[
    ['D.C.','ALIVE','Ceiling 4 wins',['NYJ','WAS']],
    ['JC','ALIVE','Ceiling 4 wins',['NYJ','PHI']],
    ['DJS','ALIVE','Ceiling 4 wins',['NE','WAS']],
    ['Thaddeus','OUT','No picks submitted',[]]
  ],'the no-submission entry is OUT with no rooting chips; each submitter roots in both swing games');
  assert.deepEqual(v.mod.raceStatus().items.find(x=>x.name==='Thaddeus'),{name:'Thaddeus',status:'OUT',ceiling:null,roots:[],topPaths:0,note:'No picks submitted'},'a no-submission entry is never given a ceiling or race paths');
  assert.deepEqual(swingGames(v),[
    [['NYJ','eliminates DJS'],['NE','eliminates D.C.'],['TIE','0 pts to all · 3 contenders remain']],
    [['WAS','eliminates JC'],['PHI','eliminates D.C.'],['TIE','0 pts to all · 3 contenders remain']]
  ]);
  assert(!v.$('swingList').innerHTML.includes('Thaddeus'),'a no-submission entry is never a picker or named in impact text');
  noEmptyLogo(v,'NS-A');
}

{
  // HDC-06 NS-B. The same week with Thaddeus not tracked at all: every submitter's swing and race output is identical.
  const cfg=nsWeek(['Thaddeus']),events=nsScheduled();
  const v=await view({weekConfig:cfg,initialScorePayload:{events}});
  await sameAsAbsent(v,cfg,['Thaddeus'],events,'NS-B');
}

{
  // HDC-06 NS-C. KC beats DEN, a game every submitter picked: it was never a swing game and the swing count stays 2.
  const cfg=nsWeek(['Thaddeus']),events=nsScheduled();
  const v=await view({weekConfig:cfg,initialScorePayload:{events}});
  assert.equal(v.$('swingLeft').textContent,'2','before DEN-KC is final');
  assert(!matchups(v).includes('DEN@KC'),'an agreed game is not a swing game before it is final');
  const decided=[game({away:'DEN',home:'KC',awayScore:'17',homeScore:'24'}),...events.slice(1)];
  v.setPayload({events:decided});await v.refresh();
  assert.equal(v.warning(),'');
  assert.equal(v.$('finals').textContent,'1/4');
  assert.equal(v.$('swingLeft').textContent,'2','finalizing an agreed game must leave the swing count unchanged');
  assert.deepEqual(matchups(v),['NYJ@NE','WAS@PHI']);
  assert.equal(v.$('scenarioCount').textContent,'27 outcomes · 9 race paths');
  assert.deepEqual(race(v),[
    ['D.C.','ALIVE','Ceiling 4 wins',['NYJ','WAS']],
    ['JC','ALIVE','Ceiling 4 wins',['NYJ','PHI']],
    ['DJS','ALIVE','Ceiling 4 wins',['NE','WAS']],
    ['Thaddeus','OUT','No picks submitted',[]]
  ]);
  noEmptyLogo(v,'NS-C');
  await sameAsAbsent(v,cfg,['Thaddeus'],decided,'NS-C');
}

{
  // HDC-06 NS-D. Nothing depends on which tracked entry submitted nothing: here D.C. submitted nothing while Thaddeus
  // submitted picks, then D.C. and Thaddeus both submitted nothing.
  {
    const cfg=nsWeek(['D.C.']),events=nsScheduled();
    const v=await view({weekConfig:cfg,initialScorePayload:{events}});
    assert.equal(v.warning(),'');
    assert.equal(v.$('swingLeft').textContent,'2','D.C. submitted nothing');
    assert.deepEqual(matchups(v),['NYJ@NE','WAS@PHI']);
    assert.equal(v.$('scenarioCount').textContent,'81 outcomes · 9 race paths');
    assert.deepEqual(race(v),[
      ['D.C.','OUT','No picks submitted',[]],
      ['JC','ALIVE','Ceiling 4 wins',['NYJ','PHI']],
      ['DJS','ALIVE','Ceiling 4 wins',['NE','WAS']],
      ['Thaddeus','ALIVE','Ceiling 4 wins',['NE','PHI']]
    ],'Thaddeus submitted picks and races like any submitter');
    noEmptyLogo(v,'NS-D (D.C.)');
    await sameAsAbsent(v,cfg,['D.C.'],events,'NS-D (D.C.)');
  }
  {
    const cfg=nsWeek(['D.C.','Thaddeus']),events=nsScheduled();
    const v=await view({weekConfig:cfg,initialScorePayload:{events}});
    assert.equal(v.warning(),'');
    assert.equal(v.$('swingLeft').textContent,'2','D.C. and Thaddeus submitted nothing');
    assert.deepEqual(matchups(v),['NYJ@NE','WAS@PHI']);
    assert.equal(v.$('scenarioCount').textContent,'81 outcomes · 9 race paths');
    assert.deepEqual(race(v),[
      ['D.C.','OUT','No picks submitted',[]],
      ['JC','ALIVE','Ceiling 4 wins',['NYJ','PHI']],
      ['DJS','ALIVE','Ceiling 4 wins',['NE','WAS']],
      ['Thaddeus','OUT','No picks submitted',[]]
    ]);
    noEmptyLogo(v,'NS-D (D.C. and Thaddeus)');
    await sameAsAbsent(v,cfg,['D.C.','Thaddeus'],events,'NS-D (D.C. and Thaddeus)');
  }
  {
    // The WAS-PHI tiebreak game is already final (PHI 24-20, total 44) while the other games remain, so submitters tied on
    // record are separated by their own tiebreak guesses. D.C. is listed first: its missing guess never stands in for JC's.
    // A NYJ-NE tie leaves JC and Thaddeus 1-0 each, and JC's 44 beats Thaddeus's 47.
    const cfg=nsWeek(['D.C.']),events=[...nsScheduled().slice(0,3),game({away:'WSH',home:'PHI',awayScore:'20',homeScore:'24'})];
    const v=await view({weekConfig:cfg,initialScorePayload:{events}});
    assert.equal(v.warning(),'');
    assert.equal(v.$('swingLeft').textContent,'1');
    assert.deepEqual(swingGames(v),[[['NYJ','clinches JC'],['NE','clinches Thaddeus'],['TIE','clinches JC']]],'tied submitters are separated by their own tiebreak guesses');
    assert.equal(v.$('scenarioCount').textContent,'27 outcomes · 3 race paths');
    assert.deepEqual(race(v),[
      ['D.C.','OUT','No picks submitted',[]],
      ['JC','ALIVE','Ceiling 4 wins',['NYJ']],
      ['DJS','OUT','Cannot finish first',[]],
      ['Thaddeus','ALIVE','Ceiling 4 wins',['NE']]
    ]);
    noEmptyLogo(v,'NS-D (tiebreak final)');
    await sameAsAbsent(v,cfg,['D.C.'],events,'NS-D (tiebreak final)');
  }
}

{
  // HDC-06 NS-E. DEN-KC, MIA-BUF and NYJ-NE end tied, so nobody has a win and only the WAS-PHI tiebreak game remains. Its
  // tiebreak-only impact text (the slate would end with the tiebreak total unknown) names submitters only.
  const cfg=nsWeek(['Thaddeus']);
  const events=[game({away:'DEN',home:'KC',awayScore:'20',homeScore:'20'}),game({away:'MIA',home:'BUF',awayScore:'17',homeScore:'17'}),game({away:'NYJ',home:'NE',awayScore:'10',homeScore:'10'}),scheduled({away:'WSH',home:'PHI'})];
  const v=await view({weekConfig:cfg,initialScorePayload:{events}});
  assert.equal(v.warning(),'');
  assert.equal(v.$('swingLeft').textContent,'1');
  assert.deepEqual(swingGames(v),[[
    ['WAS','eliminates JC · tiebreak total decides D.C., DJS'],
    ['PHI','clinches JC by record'],
    ['TIE','tiebreak total decides D.C., JC, DJS']
  ]],'tiebreak-only impact text must name only entries that submitted picks');
  assert(!v.$('swingList').innerHTML.includes('Thaddeus'),'a no-submission entry is never named in tiebreak impact text');
  assert.equal(v.$('scenarioCount').textContent,'3 outcomes · 3 race paths');
  assert.deepEqual(race(v),[
    ['D.C.','ALIVE','Ceiling 1 wins',['WAS']],
    ['JC','ALIVE','Ceiling 1 wins',['PHI']],
    ['DJS','ALIVE','Ceiling 1 wins',['WAS']],
    ['Thaddeus','OUT','No picks submitted',[]]
  ]);
  noEmptyLogo(v,'NS-E');
  await sameAsAbsent(v,cfg,['Thaddeus'],events,'NS-E');
}

{
  // Before any game has started nobody leads: entries level at 0–0 are named as the tracked entries. Once a game is final
  // the same tie at the top is a shared lead again.
  const cfg=nsWeek([]);
  const none=[scheduled({away:'DEN',home:'KC'}),scheduled({away:'MIA',home:'BUF'}),scheduled({away:'NYJ',home:'NE'}),scheduled({away:'WSH',home:'PHI'})];
  const before=await view({weekConfig:cfg,initialScorePayload:{events:none}});
  assert.deepEqual([before.$('leaderKicker').textContent,before.$('leaderRecord').textContent,before.$('finals').textContent,before.$('liveCount').textContent],['Tracked entries','0–0','0/4','0']);
  assert.equal(before.$('leaderName').textContent.split(' / ').length,4,'all four are level before kickoff');
  const after=await view({weekConfig:cfg,initialScorePayload:{events:[game({away:'DEN',home:'KC',awayScore:'20',homeScore:'20'}),...none.slice(1)]}});
  assert.equal(after.$('finals').textContent,'1/4');
  assert.match(after.$('leaderKicker').textContent,/^(Tracked leaders|Group leader)$/,'with a game final the top of the group is a lead');
}

{
  // HDC-06 NS-F. Completed weeks are unchanged: with every game final the race shows the result exactly as before, and the
  // no-submission entry keeps its completed-week row (OUT · Slate complete).
  const cfg=nsWeek(['Thaddeus']);
  const finals=total=>[game({away:'DEN',home:'KC',awayScore:'17',homeScore:'24'}),game({away:'MIA',home:'BUF',awayScore:'10',homeScore:'20'}),game({away:'NYJ',home:'NE',awayScore:'9',homeScore:'13'}),game({away:'WSH',home:'PHI',awayScore:'17',homeScore:String(total-17)})];
  const v=await view({weekConfig:cfg,initialScorePayload:{events:finals(40)}});
  assert.equal(v.warning(),'');
  assert.equal(v.$('scenarioCount').textContent,'Final');
  assert.equal(v.$('swingLeft').textContent,'0');
  assert.equal(v.$('swingMeta').textContent,'0 left');
  assert.equal(v.$('swingList').innerHTML,'<div class="empty">No swing games remain. The race is decided by finalized results and, if needed, the tiebreak.</div>');
  assert.deepEqual(race(v),[
    ['D.C.','OUT','Slate complete',[]],
    ['JC','OUT','Slate complete',[]],
    ['DJS','WINNER','Pool winner',[]],
    ['Thaddeus','OUT','Slate complete',[]]
  ]);
  // rank, entry, W, L, tiebreak
  assert.deepEqual(standingCells(v).map(r=>[r[0],r[1],r[3],r[4],r[r.length-1]]),[['1','DJS','3','1','38 Δ 2'],['2','JC','3','1','44 Δ 4'],['3','D.C.','2','2','41 Δ 1'],['4','Thaddeus','0','4','—']]);
  assert.deepEqual([v.$('leaderKicker').textContent,v.$('leaderName').textContent,v.$('leaderRecord').textContent],['Group winner','DJS','3–1']);
  assert.equal(v.$('tbNote').textContent,'Tiebreak final total: 40. Tiebreak differences are active.');
  noEmptyLogo(v,'NS-F');
  // JC and DJS are both 3-1 and both 3 away from a total of 41: co-winners.
  v.setPayload({events:finals(41)});await v.refresh();
  assert.equal(v.warning(),'');
  assert.deepEqual(race(v),[
    ['D.C.','OUT','Slate complete',[]],
    ['JC','WINNER','Co-winner · exact tiebreak tied',[]],
    ['DJS','WINNER','Co-winner · exact tiebreak tied',[]],
    ['Thaddeus','OUT','Slate complete',[]]
  ]);
  assert.deepEqual([v.$('leaderKicker').textContent,v.$('leaderName').textContent,v.$('leaderRecord').textContent],['Group co-winners','JC / DJS','3–1']);
  noEmptyLogo(v,'NS-F co-winners');
}

{
  // HDC-06 NS-G. Every tracked entry submitted nothing: no swing games, no contenders, no rooting chips, and nothing throws or
  // renders NaN or Infinity, before kickoff, part-way through, or once the slate is complete. The completed-week race display
  // is frozen in HDC-06, so with every game final it renders exactly as it did before, even here.
  const names=Object.keys(nsBallots),events=nsScheduled();
  const v=await view({weekConfig:nsWeek(names),initialScorePayload:{events}});
  const settled=label=>{
    assert.equal(v.warning(),'',label);
    assert.match(v.$('sync').textContent,/^Updated /,label);
    assert.doesNotMatch(v.html(),/NaN|Infinity/,`${label}: no NaN or Infinity may render`);
    noEmptyLogo(v,label);
  };
  settled('NS-G before kickoff');
  assert.equal(v.$('swingLeft').textContent,'0');
  assert.equal(v.$('swingMeta').textContent,'0 left');
  assert.equal(v.$('scenarioCount').textContent,'81 outcomes · 1 race path','one path is singular');
  assert.deepEqual(race(v),names.map(name=>[name,'OUT','No picks submitted',[]]));
  v.setPayload({events:[game({away:'DEN',home:'KC',awayScore:'17',homeScore:'24'}),...events.slice(1)]});await v.refresh();
  settled('NS-G one final');
  assert.equal(v.$('swingLeft').textContent,'0');
  assert.equal(v.$('scenarioCount').textContent,'27 outcomes · 1 race path');
  assert.deepEqual(race(v),names.map(name=>[name,'OUT','No picks submitted',[]]));
  v.setPayload({events:[game({away:'DEN',home:'KC',awayScore:'17',homeScore:'24'}),game({away:'MIA',home:'BUF',awayScore:'10',homeScore:'20'}),game({away:'NYJ',home:'NE',awayScore:'9',homeScore:'13'}),game({away:'WSH',home:'PHI',awayScore:'17',homeScore:'23'})]});await v.refresh();
  settled('NS-G all final');
  assert.equal(v.$('scenarioCount').textContent,'Final');
  assert.deepEqual(race(v),names.map(name=>[name,'WINNER','Co-winner · exact tiebreak tied',[]]),'the frozen completed-week display');
}

{
  // HDC-06 NS-H. A badge never emits a logo image for an empty or missing team code; it keeps the text fallback. Valid codes,
  // aliases included, render exactly as before, and the race and swing panels still request their teams' logos.
  const v=await view({weekConfig:nsWeek(['Thaddeus']),initialScorePayload:{events:nsScheduled()}});
  for(const code of [null,undefined,''])assert.equal(v.mod.badge(code),'<span class="badge" style="--tc:#33465f" aria-hidden="true"><span class="badge-fallback"></span></span>',`badge(${JSON.stringify(code)}) must keep the text fallback without an image`);
  assert.equal(v.mod.badge(null,'tiny'),'<span class="badge tiny" style="--tc:#33465f" aria-hidden="true"><span class="badge-fallback"></span></span>');
  const logo=(file,team,color,size='')=>`<span class="badge${size?` ${size}`:''}" style="--tc:${color}" aria-hidden="true"><span class="badge-fallback">${team}</span><img class="team-logo" src="https://a.espncdn.com/i/teamlogos/nfl/500/${file}.png" alt="" loading="lazy" decoding="async" onerror="this.hidden=true"></span>`;
  assert.equal(v.mod.badge('KC'),logo('kc','KC','#E31837'));
  assert.equal(v.mod.badge('GB','mini'),logo('gb','GB','#203731','mini'));
  assert.equal(v.mod.badge('WAS'),logo('wsh','WAS','#5A1414'),'WAS keeps its wsh.png logo');
  assert.equal(v.mod.badge('WSH','tiny'),logo('wsh','WAS','#5A1414','tiny'),'the WSH alias still renders WAS with wsh.png');
  assert.equal(v.mod.badge('JAC','mini'),logo('jax','JAX','#006778','mini'),'the JAC alias still renders JAX with jax.png');
  const raceList=v.$('raceList').innerHTML,chips=race(v).flatMap(r=>r[3]);
  assert.equal(chips.length,6);
  assert.equal((raceList.match(/<img /g)||[]).length,chips.length,'every rooting chip, and only a rooting chip, carries a logo');
  assert.equal((raceList.match(/teamlogos\/nfl\/500\/wsh\.png/g)||[]).length,2,'the WAS rooting chips request wsh.png');
  assert.match(v.$('swingList').innerHTML,/teamlogos\/nfl\/500\/wsh\.png/);
  assert.match(v.$('gamegrid').innerHTML,/teamlogos\/nfl\/500\/wsh\.png/);
  noEmptyLogo(v,'NS-H');
}

{
  // HDC-06 S1. Only the exact no-submission shape is one: the full pick list with every pick null, and a null tiebreak. A
  // short or long list, a tiebreak, a missing tiebreak, a partially missing ballot or the anonymous 0 marker is not: the page
  // refuses such a tracked entry exactly as before, so it is never classified as a no-submission entry.
  const load=async thaddeus=>{
    const cfg=nsWeek([]);cfg.participants[3]={id:'Thaddeus',displayName:'Thaddeus',...thaddeus};
    const log=console.error;console.error=()=>{};
    try{const v=await view({weekConfig:cfg,initialScorePayload:{events:nsScheduled()}});return v.$('sync').textContent==='CONFIG UNAVAILABLE'?v.$('error').innerHTML:race(v).at(-1)}
    finally{console.error=log}
  };
  for(const [label,thaddeus,message] of [
    ['a short pick list',{pickNumbers:[null,null,null],tiebreak:null},'Invalid entry Thaddeus'],
    ['a long pick list',{pickNumbers:[null,null,null,null,null],tiebreak:null},'Invalid entry Thaddeus'],
    ['a tiebreak',{pickNumbers:[null,null,null,null],tiebreak:47},'Thaddeus: unknown pick null'],
    ['a missing tiebreak',{pickNumbers:[null,null,null,null]},'Invalid entry Thaddeus'],
    ['a partially missing ballot',{pickNumbers:[2,null,null,null],tiebreak:null},'Invalid entry Thaddeus'],
    ['a partially missing ballot with a tiebreak',{pickNumbers:[2,null,null,null],tiebreak:47},'Thaddeus: unknown pick null'],
    ['the anonymous no-pick marker',{pickNumbers:[0,0,0,0],tiebreak:null},'Invalid entry Thaddeus']
  ])assert.equal(await load(thaddeus),`<div class="error">Unable to load weekly pool data: ${message}</div>`,`${label} is not a no-submission entry`);
  assert.deepEqual(await load({pickNumbers:[null,null,null,null],tiebreak:null}),['Thaddeus','OUT','No picks submitted',[]],'the exact shape is a no-submission entry');
}

{
  // HDC-06 15-game regression, shaped like the race that exposed the defect: three submitters disagree on 7 of 15 games and a
  // fourth tracked entry submitted nothing. That entry turned all 15 games into swing games (3^15 race paths); only the 7
  // disagreements are swing games, so 3^7 = 2,187 race paths among 3^15 = 14,348,907 outcomes.
  const teams=[['ARI','ATL'],['BAL','BUF'],['CAR','CHI'],['CIN','CLE'],['DAL','DEN'],['DET','GB'],['HOU','IND'],['JAX','KC'],['LV','LAC'],['LAR','MIA'],['MIN','NE'],['NO','NYG'],['NYJ','PHI'],['PIT','SF'],['SEA','TB']];
  const games=teams.map(([away,home],i)=>({away,home,awayNumber:2*i+1,homeNumber:2*i+2,date:'2026-09-27'}));
  const ballot=sides=>[...sides].map((side,i)=>side==='a'?games[i].awayNumber:games[i].homeNumber);
  const cfg={schemaVersion:1,season:2026,week:3,tiebreakGameIndex:14,games,participants:[
    {id:'avery',displayName:'Avery',pickNumbers:ballot('ahhahhhaaahhaah'),tiebreak:41},
    {id:'blake',displayName:'Blake',pickNumbers:ballot('hhaahhhaahhaahh'),tiebreak:44},
    {id:'casey',displayName:'Casey',pickNumbers:ballot('hhhahahhaahaahh'),tiebreak:38},
    {id:'drew',displayName:'Drew',pickNumbers:games.map(()=>null),tiebreak:null}
  ]};
  const events=teams.map(([away,home])=>scheduled({away,home}));
  const v=await view({weekConfig:cfg,initialScorePayload:{events}});
  assert.equal(v.warning(),'');
  assert.equal(v.$('swingLeft').textContent,'7');
  assert.deepEqual(matchups(v),['ARI@ATL','CAR@CHI','DET@GB','JAX@KC','LAR@MIA','NO@NYG','PIT@SF']);
  assert.equal(v.mod.raceStatus().racePaths,2187);
  assert.equal(v.$('scenarioCount').textContent,`${(14348907).toLocaleString()} outcomes · ${(2187).toLocaleString()} race paths`);
  assert.deepEqual(race(v).map(([name,status,note,roots])=>[name,status,note,roots.length]),[
    ['Avery','ALIVE','Ceiling 15 wins',7],['Blake','ALIVE','Ceiling 15 wins',7],['Casey','ALIVE','Ceiling 15 wins',7],['Drew','OUT','No picks submitted',0]
  ]);
  noEmptyLogo(v,'15-game');
  await sameAsAbsent(v,cfg,['Drew'],events,'15-game');
}

// The group race against a plain enumeration. raceStatus holds every reachable set of win totals as one number (a BigInt past 12
// submitters), so it is checked here against an answer worked out the long way: every outcome of the games that can still move
// the race is played, winner by winner and tied, and the leaders of each are counted. Seeded, so every run sees the same weeks.
{
  let seed=20261228;const random=()=>{seed=Math.imul(seed^seed>>>15,seed|1);seed^=seed+Math.imul(seed^seed>>>7,seed|61);return((seed^seed>>>14)>>>0)/4294967296},die=n=>Math.floor(random()*n);
  const TEAMS=[['ARI','ATL'],['BAL','BUF'],['CAR','CHI'],['CIN','CLE'],['DAL','DEN'],['DET','GB'],['HOU','IND'],['JAX','KC'],['LV','LAC'],['LAR','MIA'],['MIN','NE'],['NO','NYG'],['NYJ','PHI'],['PIT','SF'],['SEA','TB'],['TEN','WAS']];
  const longWay=({games,entries,results,designated})=>{
    const open=games.map((_,i)=>i).filter(i=>!results[i]),swings=open.filter(i=>new Set(entries.map(e=>e.sides[i])).size>1);
    const settled=results[designated],total=settled?settled.away+settled.home:null,won=(e,i,side)=>side!==null&&e.sides[i]===side?1:0;
    const side=r=>r.away===r.home?null:r.away>r.home?'away':'home';
    const base=entries.map(e=>results.reduce((n,r,i)=>n+(r?won(e,i,side(r)):0),0)),can=entries.map(()=>false),always=entries.map(()=>true),paths=entries.map(()=>0);
    const play=(at,wins)=>{
      if(at<swings.length){for(const s of [null,'away','home'])play(at+1,wins.map((w,k)=>w+won(entries[k],swings[at],s)));return}
      const best=Math.max(...wins);let lead=wins.map((w,k)=>w===best?k:-1).filter(k=>k>=0);
      if(total!==null&&lead.length>1){const off=k=>Math.abs(entries[k].tiebreak-total),least=Math.min(...lead.map(off));lead=lead.filter(k=>off(k)===least)}
      for(const k of lead){can[k]=true;paths[k]++}
      entries.forEach((_,k)=>{if(lead.length!==1||lead[0]!==k)always[k]=false});
    };
    play(0,base);
    const inIt=entries.filter((_,k)=>can[k]),live=swings.filter(i=>new Set(inIt.map(e=>e.sides[i])).size>1);
    return{outcomes:3**open.length,racePaths:3**live.length,items:entries.map((e,k)=>({name:e.name,status:always[k]?'CLINCHED':can[k]?'ALIVE':'OUT',ceiling:base[k]+open.length,topPaths:paths[k],roots:can[k]?live.map(i=>games[i][e.sides[i]]):[]}))};
  };
  const seen=new Set();let compared=0;
  for(let round=0;round<60;round++){
    // Two to five entries for most weeks; every tenth week has thirteen or more, past what a plain number holds, and every
    // tenth is a full slate with a few games left, where the win totals have two digits.
    const many=round%10===9,late=round%10===4,count=many?13+die(4):2+die(4),games=TEAMS.slice(0,late?16:3+die(many?3:6)).map(([away,home],i)=>({away,home,awayNumber:2*i+1,homeNumber:2*i+2,date:'2026-09-27'}));
    const entries=Array.from({length:count},(_,k)=>({name:`Entry ${k+1}`,sides:games.map(()=>random()<.5?'away':'home'),tiebreak:30+die(30)}));
    // At least one game is open; a decided one is a win for either side or a tie.
    const openGame=die(games.length),results=games.map((_,i)=>i===openGame||random()<(late?.2:.55)?null:{away:10+die(20),home:10+die(20)}),designated=die(games.length);
    const cfg={schemaVersion:1,season:2026,week:3,tiebreakGameIndex:designated,games,participants:entries.map((e,k)=>({id:`e${k+1}`,displayName:e.name,pickNumbers:games.map((g,i)=>e.sides[i]==='away'?g.awayNumber:g.homeNumber),tiebreak:e.tiebreak}))};
    const events=games.map((g,i)=>results[i]?game({away:g.away,home:g.home,awayScore:String(results[i].away),homeScore:String(results[i].home)}):scheduled({away:g.away,home:g.home}));
    const v=await view({weekConfig:cfg,initialScorePayload:{events}}),got=v.mod.raceStatus(),want=longWay({games,entries,results,designated});
    assert.equal(v.warning(),'',`round ${round}: the made-up week is a clean one`);
    assert.deepEqual({outcomes:got.outcomes,racePaths:got.racePaths,items:got.items.map(({name,status,ceiling,topPaths,roots})=>({name,status,ceiling,topPaths,roots}))},want,`round ${round}: ${count} entries, ${games.length} games`);
    for(const x of want.items)seen.add(x.status);if(many)seen.add('many');if(want.items.some(x=>x.ceiling>11))seen.add('late');if(results[designated])seen.add('tiebreak');compared+=want.items.length;
  }
  assert.deepEqual([...seen].sort(),['ALIVE','CLINCHED','OUT','late','many','tiebreak'],'the made-up weeks reach every state');assert(compared>=250);
}

// HDC-10. Pick'em grades a completed event only when the final evidence the feed exposes agrees with it, as Survivor
// (survivor-math.js) requires: the event state is 'post'; a status name, where given, names a FINAL and no halted game; the
// competition status does not explicitly contradict the event; no winner flag claims a team that did not outscore its
// opponent. Absent evidence stays compatible; explicit contradiction leaves the game ungraded and is surfaced. Fixtures
// follow ESPN's finals (2020-2026 scoreboards): the competition repeats the event status, each competitor carries a boolean
// winner flag (false/false on a tie), and an overtime final is STATUS_FINAL with detail 'Final/OT'.
const espnFinal=({away='DEN',home='KC',awayScore='24',homeScore='17',detail='Final'}={})=>{
  const type={id:'3',name:'STATUS_FINAL',state:'post',completed:true,description:'Final',detail,shortDetail:detail};
  const tie=awayScore===homeScore,awayWon=Number(awayScore)>Number(homeScore);
  return{id:`${away.toLowerCase()}-${home.toLowerCase()}`,season:{year:2026,type:2},week:{number:3},status:{clock:0,displayClock:'0:00',period:4,type:{...type}},
    competitions:[{competitors:[
      {homeAway:'home',winner:!tie&&!awayWon,team:{abbreviation:home},score:homeScore},
      {homeAway:'away',winner:!tie&&awayWon,team:{abbreviation:away},score:awayScore}
    ],status:{clock:0,displayClock:'0:00',period:4,type:{...type},isTBDFlex:false}}]};
};
const finalWith=(mutate,scores)=>{const e=espnFinal(scores);mutate(e);return e};
const eventType=e=>e.status.type,competitionType=e=>e.competitions[0].status.type,competitorsOf=e=>e.competitions[0].competitors;
// [label, valid final, its result: the winner or 'tie']. D.C. picked DEN and DJS picked KC.
const VALID_FINALS=[
  ['STATUS_FINAL with every piece of evidence',espnFinal(),'DEN'],
  ['a home win with its winner flags',espnFinal({awayScore:'17',homeScore:'24'}),'KC'],
  ['Final/OT (STATUS_FINAL, detail Final/OT)',espnFinal({awayScore:'27',homeScore:'24',detail:'Final/OT'}),'DEN'],
  ['a tie (Final/OT, winner flags false/false)',espnFinal({awayScore:'20',homeScore:'20',detail:'Final/OT'}),'tie'],
  ['no status name',finalWith(e=>{delete eventType(e).name;delete competitionType(e).name}),'DEN'],
  ['a null status name',finalWith(e=>{eventType(e).name=null;competitionType(e).name=null}),'DEN'],
  ['no competition status',finalWith(e=>{delete e.competitions[0].status}),'DEN'],
  ['a competition status without a type',finalWith(e=>{delete e.competitions[0].status.type}),'DEN'],
  ['no winner flags',finalWith(e=>{for(const x of competitorsOf(e))delete x.winner}),'DEN'],
  ['a tie without winner flags',finalWith(e=>{for(const x of competitorsOf(e))delete x.winner},{awayScore:'20',homeScore:'20'}),'tie'],
  ['no optional evidence at all (the deployment-1 shape)',finalWith(e=>{delete eventType(e).name;delete e.competitions[0].status;for(const x of competitorsOf(e))delete x.winner}),'DEN']
];
// [label, contradictory "final", what contradicts it]. Each is a 31-10 KC rout that would hand DJS the week if graded.
const ROUT={awayScore:'10',homeScore:'31'};
const CONTRADICTORY_FINALS=[
  ['completed:true + state:in',finalWith(e=>{eventType(e).state='in'},ROUT),'status'],
  ['completed:true + state:pre',finalWith(e=>{eventType(e).state='pre'},ROUT),'status'],
  ['completed:true without a state (Survivor requires post)',finalWith(e=>{delete eventType(e).state},ROUT),'status'],
  ['completed:true + STATUS_CANCELED',finalWith(e=>{eventType(e).name='STATUS_CANCELED'},ROUT),'status'],
  ['completed:true + STATUS_SUSPENDED',finalWith(e=>{eventType(e).name='STATUS_SUSPENDED'},ROUT),'status'],
  ['completed:true + STATUS_POSTPONED',finalWith(e=>{eventType(e).name='STATUS_POSTPONED'},ROUT),'status'],
  ['completed:true + STATUS_FORFEIT',finalWith(e=>{eventType(e).name='STATUS_FORFEIT'},ROUT),'status'],
  ['completed:true + a status name that is not a final',finalWith(e=>{eventType(e).name='STATUS_IN_PROGRESS'},ROUT),'status'],
  ['completed:true + a status name that is not a string',finalWith(e=>{eventType(e).name=3},ROUT),'status'],
  ['event final + competition state:in',finalWith(e=>{competitionType(e).state='in'},ROUT),'status'],
  ['event final + competition completed:false',finalWith(e=>{competitionType(e).completed=false},ROUT),'status'],
  ['event final + competition STATUS_CANCELED',finalWith(e=>{competitionType(e).name='STATUS_CANCELED'},ROUT),'status'],
  ['winner flags contradicting the score',finalWith(e=>{for(const x of competitorsOf(e))x.winner=!x.winner},ROUT),'winner flag'],
  ['a winner flag on a tie',finalWith(e=>{competitorsOf(e).find(x=>x.homeAway==='home').winner=true},{awayScore:'20',homeScore:'20'}),'winner flag']
];
const pickCells=v=>[...v.$('pickBody').innerHTML.matchAll(/<td class="c ([a-z]+)">/g)].map(m=>m[1]);
const records=v=>standingCells(v).map(r=>[r[1],r[3],r[4]]);
// Everything a grade reaches: final count, standings, pick board, game cards, leader, warning and the sync label.
const graded=v=>({finals:v.$('finals').textContent,standings:v.$('standings').innerHTML,picks:v.$('pickBody').innerHTML,games:v.$('gamegrid').innerHTML,
  leader:[v.$('leaderKicker').textContent,v.$('leaderName').textContent,v.$('leaderRecord').textContent],warning:v.warning(),sync:v.$('sync').textContent.split(' · ')[0]});
const PROJECTED_AT='2026-09-27T20:00:00.000Z';

{
  // HDC-10 R3. A contradictory final grades nothing: from kickoff no win, loss or tie is recorded, the scheduled game card
  // stays, and the ignored final is surfaced as a warning with an INCOMPLETE sync label. A verified final still grades, and
  // the same contradiction arriving later never regrades it: the verified 24-17 result is kept.
  for(const [label,contradiction,kind] of CONTRADICTORY_FINALS){
    const ignored=new RegExp(`^Some feed data was ignored to protect standings: DEN-KC: final with contradictory ${kind} ignored$`);
    const v=await view({initialScorePayload:{events:[scheduled({away:'DEN',home:'KC'})]}});
    v.setPayload({events:[structuredClone(contradiction)]});await v.refresh();
    assert.equal(v.$('finals').textContent,'0/1',`${label}: never counted as a final`);
    assert.deepEqual(records(v),[['D.C.','0','0'],['DJS','0','0']],`${label}: no win, loss or tie from the contradictory final`);
    assert.deepEqual(pickCells(v),['pending','pending'],`${label}: no pick graded`);
    assert.match(v.$('gamegrid').innerHTML,/^<div class="game pre">/,`${label}: the last verified (scheduled) game card is kept`);
    assert.doesNotMatch(v.$('gamegrid').innerHTML,/FINAL/,`${label}: the game is never shown as final`);
    assert.match(v.warning(),ignored,`${label}: the ignored final is surfaced`);
    assert.match(v.$('sync').textContent,/^INCOMPLETE · .* · 1 warning$/,`${label}: sync reports incomplete data, not a clean final`);

    v.setPayload({events:[espnFinal()]});await v.refresh();
    assert.deepEqual([v.warning(),v.$('finals').textContent,...records(v)],['','1/1',['D.C.','1','0'],['DJS','0','1']],`${label}: a verified final still grades`);
    v.setPayload({events:[structuredClone(contradiction)]});await v.refresh();
    assert.equal(v.$('finals').textContent,'1/1',`${label}: the verified final stays final`);
    assert.deepEqual(records(v),[['D.C.','1','0'],['DJS','0','1']],`${label}: the verified result is never regraded`);
    assert.deepEqual(pickCells(v),['ok','bad']);
    assert.match(v.$('gamegrid').innerHTML,/^<div class="game final">.*<span class="score">24<\/span>.*<span class="score">17<\/span>/,`${label}: the verified 24-17 game card is kept`);
    assert.match(v.warning(),ignored,`${label}: the later contradiction is surfaced too`);
    assert.match(v.$('sync').textContent,/^INCOMPLETE · .* · 1 warning$/);
  }
}

{
  // HDC-10 R4. Valid finals grade exactly as before, absent evidence included, and the projected feed (what nflscores2
  // serves) renders the identical page.
  const expected={DEN:[['D.C.','1','0'],['DJS','0','1']],KC:[['DJS','1','0'],['D.C.','0','1']],tie:[['D.C.','0','1'],['DJS','0','1']]};
  const cells={DEN:['ok','bad'],KC:['bad','ok'],tie:['bad','bad']};
  for(const [label,final,result] of VALID_FINALS){
    const v=await view({initialScorePayload:{events:[structuredClone(final)]}}),page=graded(v);
    assert.equal(page.warning,'',`${label}: no warning`);
    assert.equal(page.sync,'Updated just now',`${label}: a clean final`);
    assert.equal(page.finals,'1/1',`${label}: graded final`);
    assert.deepEqual(records(v),expected[result],`${label}: graded as before`);
    assert.deepEqual(pickCells(v),cells[result],`${label}: pick board graded as before`);
    assert.match(page.games,result==='tie'?/^<div class="game final tie">/:/^<div class="game final">/,`${label}: final game card`);
    const viaProxy=await view({initialScorePayload:projectScoreboard({events:[structuredClone(final)]},PROJECTED_AT)});
    assert.deepEqual(graded(viaProxy),page,`${label}: the projected final renders identically`);
  }
}

{
  // HDC-10 R5. One shared fixture set, so the two public surfaces cannot drift apart again: Pick'em and Survivor
  // (survivorBuildResults, which the Survivor view and Admin use) must reach the same verdict on every event, from the raw
  // ESPN event and from its projection: the winner, a tie, or no safe final (null).
  const pickem={ok:'DEN',bad:'KC',pending:null};
  for(const [label,event,expected] of [...VALID_FINALS,...CONTRADICTORY_FINALS.map(([label,event])=>[label,event,null])]){
    const verdicts={};
    for(const [source,payload] of [['raw',{events:[structuredClone(event)]}],['projected',projectScoreboard({events:[structuredClone(event)]},PROJECTED_AT)]]){
      const v=await view({initialScorePayload:payload}),result=survivorBuildResults(payload.events,{season:2026,week:3}).get('DEN');
      verdicts[`Pick'em ${source}`]=/class="game final tie"/.test(v.$('gamegrid').innerHTML)?'tie':pickem[pickCells(v)[0]];
      verdicts[`Survivor ${source}`]=result?.completed===true&&!result.unresolved?(result.tie?'tie':result.winner):null;
    }
    assert.deepEqual(verdicts,{"Pick'em raw":expected,'Survivor raw':expected,"Pick'em projected":expected,'Survivor projected':expected},`${label}: Pick'em and Survivor agree, raw and projected`);
  }
}

console.log('weekly public feed-context, malformed-event isolation, fail-safe preservation, foreground-refresh, no-submission race-boundary and final-evidence regressions passed');


// HDC-11. A game the feed reports as not completed whose event or competition status explicitly names a halted state
// (canceled, postponed, suspended, forfeit) stays ungraded exactly as before: it is not a final, and the standings, pick
// board, games, race and tiebreak are those of the same game without its status name. The page now says why the week is
// incomplete: a warning names the matchup and the halted status (and says when it is the tiebreak game) and that the week
// awaits a pool ruling or official resolution, so the sync label reads INCOMPLETE instead of a clean feed's "Updated ...". Fixtures follow
// ESPN 2022 Week 17 BUF at CIN (event 401437947): STATUS_CANCELED, state post, completed:false, 0-0, the competition
// repeating the event status. BUF-CIN is game 2; D.C. picked DEN and BUF, DJS picked KC and CIN.
const haltConfig=(tiebreakGameIndex=1)=>({schemaVersion:1,season:2026,week:3,tiebreakGameIndex,
  games:[{away:'DEN',home:'KC',awayNumber:1,homeNumber:2,date:'2026-09-27'},{away:'BUF',home:'CIN',awayNumber:3,homeNumber:4,date:'2026-09-28'}],
  participants:[{id:'dc',displayName:'D.C.',pickNumbers:[1,3],tiebreak:41},{id:'djs',displayName:'DJS',pickNumbers:[2,4],tiebreak:44}]});
const espnStatus=(name,state,detail)=>({id:'5',...(name===undefined?{}:{name}),state,completed:false,description:detail,detail,shortDetail:detail});
const bufCin=(type=espnStatus('STATUS_CANCELED','post','Canceled'),comp=type)=>({id:'401437947',date:'2026-09-28T00:15Z',season:{year:2026,type:2},week:{number:3},
  status:{clock:372,displayClock:'6:12',period:1,type:{...type}},
  competitions:[{...(comp?{status:{clock:372,displayClock:'6:12',period:1,type:{...comp},isTBDFlex:false}}:{}),competitors:[
    {homeAway:'home',team:{abbreviation:'CIN'},score:'0'},{homeAway:'away',team:{abbreviation:'BUF'},score:'0'}]}]});
const midGame=e=>{const [cin,buf]=e.competitions[0].competitors;cin.score='7';buf.score='3';return e};
const withoutNames=e=>{delete e.status.type.name;if(e.competitions[0].status?.type)delete e.competitions[0].status.type.name;return e};
const HALT_PAGE=['standings','homeStandings','gamegrid','homeGamePreview','pickHead','pickBody','raceList','swingList','scenarioCount','swingMeta','swingLeft','finals','liveCount','left','mnf','tbNote','leaderKicker','leaderName','leaderRecord','leaderNote','bestWins','progressText','fieldSummary','footerRule'];
const haltPage=v=>Object.fromEntries(HALT_PAGE.map(id=>[id,`${v.$(id).innerHTML}|${v.$(id).textContent}`]));
const syncLabel=v=>v.$('sync').textContent.split(' · ')[0];
const HALTED_GAMES=[
  ['STATUS_CANCELED (ESPN 2022 Week 17 BUF at CIN)',bufCin(),'STATUS_CANCELED'],
  ['STATUS_POSTPONED (the ESPN 2017 Week 1 TB at MIA shape)',bufCin(espnStatus('STATUS_POSTPONED','post','Postponed')),'STATUS_POSTPONED'],
  ['STATUS_POSTPONED before kickoff',bufCin(espnStatus('STATUS_POSTPONED','pre','Postponed')),'STATUS_POSTPONED'],
  ['STATUS_SUSPENDED mid-game',midGame(bufCin(espnStatus('STATUS_SUSPENDED','in','Suspended'))),'STATUS_SUSPENDED'],
  ['STATUS_FORFEIT',bufCin(espnStatus('STATUS_FORFEIT','post','Forfeit')),'STATUS_FORFEIT'],
  ['the event status name only (no competition status)',bufCin(espnStatus('STATUS_CANCELED','post','Canceled'),null),'STATUS_CANCELED'],
  ['the competition status name only',bufCin(espnStatus(undefined,'post','Canceled'),espnStatus('STATUS_CANCELED','post','Canceled')),'STATUS_CANCELED']
];

{
  // HDC-11 R4. The halted game is never graded and changes nothing but the warning, the sync label and the Live figure (which
  // counts games being played, so a game halted mid-game is not in it), as the tiebreak game (index 1) and as an ordinary
  // game (index 0).
  for(const tiebreakGameIndex of [1,0]){
    for(const [label,halted,name] of HALTED_GAMES){
      const cfg=haltConfig(tiebreakGameIndex),as=`${label}${tiebreakGameIndex===1?' (tiebreak game)':''}`;
      const unnamed=await view({weekConfig:cfg,initialScorePayload:{events:[espnFinal(),withoutNames(structuredClone(halted))]}});
      const before={page:haltPage(unnamed),warning:unnamed.warning(),sync:syncLabel(unnamed)};
      assert.deepEqual([before.warning,before.sync],['','Updated just now'],`${as}: without its status name the same game raises no warning (production behaviour)`);
      const v=await view({weekConfig:cfg,initialScorePayload:{events:[espnFinal(),structuredClone(halted)]}});
      // The one amendment to this contract (the report's decision 3): the Live figure counts the games being played, and a
      // game the feed has halted is not being played. Everything else on the page is still exactly that of the same game
      // without its status name; the Live figure is pinned on its own.
      const withoutLive=page=>{const {liveCount,...rest}=page;return rest};
      assert.deepEqual(withoutLive(haltPage(v)),withoutLive(before.page),`${as}: standings, picks, games, race and tiebreak are those of the same game without its status name`);
      assert.equal(v.$('liveCount').textContent,'0',`${as}: the Live figure counts games being played, and a halted game is not one`);
      assert.equal(v.$('finals').textContent,'1/2',`${as}: never counted as a final`);
      assert.deepEqual(records(v),[['D.C.','1','0'],['DJS','0','1']],`${as}: only the DEN-KC final is graded`);
      assert.deepEqual(pickCells(v),['ok','pending','bad','pending'],`${as}: the halted game's picks stay ungraded`);
      assert.equal(v.warning(),`Some feed data was ignored to protect standings: BUF-CIN: ${tiebreakGameIndex===1?'tiebreak game':'game'} halted (${name}), not graded; awaiting a pool ruling or official resolution`,`${as}: the warning names the matchup, the halted status and the pending ruling`);
      assert.match(v.$('sync').textContent,/^INCOMPLETE · .* · 1 warning$/,`${as}: sync reports an incomplete week, not a clean feed`);
      assert.doesNotMatch(v.warning(),/pending/i,`${as}: not merely a pending game`);
    }
  }
  // The canceled tiebreak game leaves the tiebreak exactly as unresolved as before: no total and no differences.
  const v=await view({weekConfig:haltConfig(1),initialScorePayload:{events:[espnFinal(),bufCin()]}});
  assert.deepEqual([v.$('mnf').textContent,v.$('tbNote').textContent,v.$('left').textContent],['—','Tiebreak guesses: D.C. 41 · DJS 44.','1']);
  assert.deepEqual(standingCells(v).map(r=>r[r.length-1]),['41','44'],'no tiebreak differences');
  assert.match(v.$('gamegrid').innerHTML,/<div class="status">Canceled<\/div>/,'the game card keeps ESPN\'s own status text');
}

{
  // HDC-11 R5. Ordinary unfinished games keep exactly the production page: no warning, a clean "Updated ..." sync line (it never says LIVE: the line is about the feed), ungraded picks.
  for(const [label,event] of [
    ['scheduled (STATUS_SCHEDULED)',bufCin(espnStatus('STATUS_SCHEDULED','pre','Sun 8:15 PM'))],
    ['pregame without a status name',bufCin(espnStatus(undefined,'pre','Sun 8:15 PM'))],
    ['live (STATUS_IN_PROGRESS)',midGame(bufCin(espnStatus('STATUS_IN_PROGRESS','in','6:12 - 1st')))],
    ['halftime (STATUS_HALFTIME)',midGame(bufCin(espnStatus('STATUS_HALFTIME','in','Halftime')))],
    ['end of a period (STATUS_END_PERIOD)',midGame(bufCin(espnStatus('STATUS_END_PERIOD','in','End of 1st')))],
    ['a weather delay expected to resume (STATUS_DELAYED)',midGame(bufCin(espnStatus('STATUS_DELAYED','in','Delayed')))],
    ['a rain delay (STATUS_RAIN_DELAY)',midGame(bufCin(espnStatus('STATUS_RAIN_DELAY','in','Rain Delay')))],
    ['state post without a status name',bufCin(espnStatus(undefined,'post','Canceled'))],
    ['a null status name',bufCin(espnStatus(null,'pre','Sun 8:15 PM'))],
    ['a status name that is not a string',bufCin(espnStatus(5,'pre','Sun 8:15 PM'))]
  ]){
    const v=await view({weekConfig:haltConfig(1),initialScorePayload:{events:[espnFinal(),structuredClone(event)]}});
    assert.equal(v.warning(),'',`${label}: no warning`);
    assert.match(v.$('sync').textContent,/^Updated /,`${label}: a clean feed line`);
    assert.equal(v.$('finals').textContent,'1/2',`${label}: not a final`);
    assert.deepEqual(pickCells(v),['ok','pending','bad','pending'],`${label}: ungraded`);
  }
}

{
  // HDC-11 R6. Nothing is memoized: the same event reported later as an ordinary live game, then as a verified final, is
  // judged exactly as such. The warning clears and the final grades under the HDC-10 rules.
  for(const [label,halted] of [['STATUS_POSTPONED',bufCin(espnStatus('STATUS_POSTPONED','pre','Postponed'))],['STATUS_SUSPENDED',midGame(bufCin(espnStatus('STATUS_SUSPENDED','in','Suspended')))]]){
    const v=await view({weekConfig:haltConfig(1),initialScorePayload:{events:[espnFinal(),halted]}});
    assert.match(v.warning(),/BUF-CIN: tiebreak game halted/,`${label}: awaiting a ruling first`);
    v.setPayload({events:[espnFinal(),midGame(bufCin(espnStatus('STATUS_IN_PROGRESS','in','10:00 - 3rd')))]});await v.refresh();
    assert.deepEqual([v.warning(),syncLabel(v),v.$('liveCount').textContent,v.$('finals').textContent],['','Updated just now','1','1/2'],`${label}: resumed as an ordinary live game`);
    v.setPayload({events:[espnFinal(),{...espnFinal({away:'BUF',home:'CIN',awayScore:'27',homeScore:'24'}),id:'401437947'}]});await v.refresh();
    assert.deepEqual([v.warning(),syncLabel(v),v.$('finals').textContent],['','Updated just now','2/2'],`${label}: the verified final grades`);
    assert.deepEqual(records(v),[['D.C.','2','0'],['DJS','0','2']]);
    assert.equal(v.$('tbNote').textContent,'Tiebreak final total: 51. Tiebreak differences are active.');
  }
}

{
  // HDC-11 R7. nflscores2 forwards the status names, so the projected feed renders the identical page, warning and sync
  // label included, and Survivor (survivorBuildResults) sees the same halted game, raw and projected.
  for(const [label,halted,name] of HALTED_GAMES){
    const raw={events:[espnFinal(),structuredClone(halted)]},projected=projectScoreboard(structuredClone(raw),PROJECTED_AT);
    const a=await view({weekConfig:haltConfig(1),initialScorePayload:raw}),rawPage={page:haltPage(a),warning:a.warning(),sync:syncLabel(a)};
    const b=await view({weekConfig:haltConfig(1),initialScorePayload:projected});
    assert.deepEqual({page:haltPage(b),warning:b.warning(),sync:syncLabel(b)},rawPage,`${label}: the projected feed renders the identical page`);
    assert(rawPage.warning.endsWith(`BUF-CIN: tiebreak game halted (${name}), not graded; awaiting a pool ruling or official resolution`),`${label}: both pages carry the halted warning`);
    for(const payload of [raw,projected]){
      const results=survivorBuildResults(payload.events,{season:2026,week:3});
      for(const team of ['BUF','CIN'])assert.deepEqual([results.get(team).completed,results.get(team).halted],[false,name],`${label}: Survivor sees the same halted ${team} game`);
    }
  }
}

{
  // HDC-11 R8/R9. completed:true is judged only as a final (HDC-10): a halted name on a completed event, FORFEIT included,
  // stays a contradictory final and never a pending ruling, while a consistent final that mentions a forfeit only in its
  // detail text grades as before.
  for(const name of ['STATUS_CANCELED','STATUS_POSTPONED','STATUS_SUSPENDED','STATUS_FORFEIT','STATUS_FINAL_FORFEIT']){
    const contradiction=finalWith(e=>{eventType(e).name=name;competitionType(e).name=name},{away:'BUF',home:'CIN',awayScore:'10',homeScore:'31'});
    const v=await view({weekConfig:haltConfig(1),initialScorePayload:{events:[espnFinal(),contradiction]}});
    assert.equal(v.warning(),'Some feed data was ignored to protect standings: BUF-CIN: final with contradictory status ignored',`completed:true + ${name}: still the HDC-10 contradiction`);
    assert.equal(v.$('finals').textContent,'1/2',`completed:true + ${name}: never graded`);
  }
  const forfeitFinal=finalWith(e=>{for(const t of [eventType(e),competitionType(e)])Object.assign(t,{detail:'Final - Forfeit',shortDetail:'Final - Forfeit'})},{away:'BUF',home:'CIN',awayScore:'0',homeScore:'2'});
  const v=await view({weekConfig:haltConfig(1),initialScorePayload:{events:[espnFinal(),forfeitFinal]}});
  assert.deepEqual([v.warning(),syncLabel(v),v.$('finals').textContent],['','Updated just now','2/2'],'a consistent completed final mentioning a forfeit grades');
  assert.deepEqual(records(v),[['D.C.','1','1'],['DJS','1','1']]);
}

console.log('weekly HDC-11 halted-game warning, ungraded halted game, unchanged standings and tiebreak, ordinary-pending, recovery, projected-feed and HDC-10 completed-final regressions passed');


// HDC-12. Contest-scoped commissioner rulings in Pick'em. The page reads the public columns of the 2026 Pick'em contest,
// its policy history and the selected week's rulings, applies only a confirmed incident ruling (void: no win, no loss, no
// points, not remaining, never shown as an NFL tie), keeps the NFL fact apart from the pool consequence, voids the tiebreak
// without choosing another game, and fails closed when the ruling data cannot be read. Fixtures reuse the HDC-11 Week-3
// BUF at CIN game (event 401437947, STATUS_CANCELED): D.C. picked DEN and BUF, DJS picked KC and CIN. Each regression
// reports through one collector; the block fails at its end if any did.
{
  const failures=[];
  const regression=async(name,check)=>{try{await check()}catch(error){failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
  const voids=(consequences,o={},firstId=1)=>consequences.map((consequence,i)=>({ruling_id:firstId+i,contest_id:PK_CONTEST,contest_type:'pickem',week:3,away_team:'BUF',home_team:'CIN',
    policy_revision:1,chain_seq:i+1,parent_ruling_id:i?firstId+i-1:null,consequence,incident_status:'STATUS_CANCELED',event_id:'401437947',evidence_source:'nflscores2',
    public_note:i?null:'League canceled the game; voided for this contest.',created_at:'2026-10-08T12:00:00+00:00',...PRIVATE,...o}));
  const canceledGame=(away,home,id)=>{const e=bufCin();e.id=id;const [h,a]=e.competitions[0].competitors;h.team.abbreviation=home;a.team.abbreviation=away;return e};
  const page=async({tiebreakGameIndex=0,events=[espnFinal(),bufCin()],rulings=voids(['void']),store=null,weekConfig=null}={})=>
    view({weekConfig:weekConfig||haltConfig(tiebreakGameIndex),initialScorePayload:{events},store:store||pickemStore({nfl_incident_rulings:rulings})});
  const card=(v,away)=>v.$('gamegrid').innerHTML.split('<div class="game').slice(1).find(g=>g.includes(`<span class="abbr">${away}</span>`))||'';
  const rules=v=>v.$('pickemRules').innerHTML;
  const esc=t=>String(t).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const banner=v=>v.$('error').children.map(c=>c.textContent).join('\n');

  await regression('the page imports the HDC-12 evaluator',()=>assert.match(rulingsFrom||'',/^from '\.\/contest-rulings\.js\?v=\d+';$/,'weekly-app.js must import the versioned contest-rulings.js'));
  await regression("the public loader requests only public columns of the Pick'em contest and the selected week's rulings, with the anonymous token",async()=>{
    const v=await page({rulings:[]});
    for(const table of Object.keys(RULING_COLUMNS)){
      const requests=v.rulingRequests.filter(r=>r.table===table);
      assert(requests.length>=1,`${table} is requested`);
      for(const {url,authorization} of requests){
        assert.deepEqual(url.searchParams.get('select')?.split(','),RULING_COLUMNS[table],`${table}: exactly the public columns`);
        assert.equal(url.searchParams.get('contest_id'),`eq.${PK_CONTEST}`);
        assert.equal(authorization,`Bearer ${v.token}`);
        assert.doesNotMatch(url.href,/admin_note|created_by|select=\*/);
        if(table==='nfl_incident_rulings')assert.equal(url.searchParams.get('week'),'eq.3',"Pick'em needs the selected week's rulings");
      }
    }
  });
  await regression('preservation guard: a valid empty ruling set keeps the HDC-11 INCOMPLETE page',async()=>{
    const v=await page({rulings:[]});
    assert.equal(v.warning(),'Some feed data was ignored to protect standings: BUF-CIN: game halted (STATUS_CANCELED), not graded; awaiting a pool ruling or official resolution');
    assert.equal(syncLabel(v),'INCOMPLETE');assert.equal(v.$('finals').textContent,'1/2');
  });
  await regression('void: no win, no loss, not remaining, resolved for the week; shown as VOID by commissioner ruling, never as an NFL tie',async()=>{
    const v=await page();
    assert.deepEqual(records(v),[['D.C.','1','0'],['DJS','0','1']],'only DEN-KC scores; BUF-CIN gives no win and no loss');
    assert.deepEqual(pickCells(v),['ok','void','bad','void']);
    assert.equal(v.$('finals').textContent,'1/2 · 1 void');
    assert.equal(v.$('left').textContent,'0','the void game is not remaining');
    assert.equal(v.$('progressText').textContent,'100%');
    assert.equal(v.warning(),'','the week is not incomplete merely because the canceled game never finished');
    assert.equal(syncLabel(v),'Updated just now');
    const buf=card(v,'BUF');
    assert.match(buf,/VOID/);assert.match(buf,/Commissioner ruling/);
    assert.doesNotMatch(buf,/FINAL TIE|final tie|Canceled<\/div>/,'never shown as an NFL tie');
    assert.doesNotMatch(v.$('pickBody').innerHTML,/class="c neutral"/,'no tie cell');
    assert.match(v.$('pickBody').innerHTML,/<td class="c void">.*?VOID/);
    assert.deepEqual([v.$('leaderKicker').textContent,v.$('leaderName').textContent],['Group winner','D.C.']);
    assert.equal(v.$('tbNote').textContent,'Tiebreak final total: 41. Tiebreak differences are active.','the DEN-KC tiebreak is unaffected');
  });
  await regression('voided tiebreak: no tiebreak that week, ranking by scored record only, tied leaders are co-winners, no fallback game',async()=>{
    const v=await page({tiebreakGameIndex:1,events:[espnFinal({awayScore:'20',homeScore:'20'}),bufCin()]});
    assert.deepEqual(records(v),[['D.C.','0','1'],['DJS','0','1']],'the unvoided NFL tie costs both entries a loss; only BUF-CIN is void');
    assert.equal(v.$('mnf').textContent,'VOID');
    assert.match(v.$('tbNote').textContent,/no tiebreak this week/);
    assert.match(v.$('footerRule').textContent,/BUF–CIN tiebreak game voided by commissioner ruling: no tiebreak this week/);
    assert.deepEqual([v.$('leaderKicker').textContent,v.$('leaderName').textContent],['Group co-winners','D.C. / DJS']);
    assert.match(v.$('leaderNote').textContent,/no tiebreak/);
    assert.deepEqual(race(v).map(([name,status,note])=>[name,status,note]),[['D.C.','WINNER','Co-winner · no tiebreak (tiebreak game void)'],['DJS','WINNER','Co-winner · no tiebreak (tiebreak game void)']]);
    assert.deepEqual(standingCells(v).map(r=>r[r.length-1]),['41','44'],'no tiebreak difference is computed');
    assert.doesNotMatch(`${v.$('tbNote').textContent} ${v.$('mnf').textContent} ${v.$('leaderNote').textContent}`,/\b40\b/,'the DEN-KC total is never used as a fallback tiebreak');
    assert.doesNotMatch(v.html(),/unresolved tiebreak not projected|after the configured tiebreak|exact tiebreak tied/);
  });
  await regression('a later NFL final, live or scheduled game, or a new event id never reverses the void; the slot is UNDER REVIEW',async()=>{
    for(const [label,event,pattern] of [
      ['final',{...espnFinal({away:'BUF',home:'CIN',awayScore:'27',homeScore:'24'}),id:'401437947'},/completed final/],
      ['live',midGame(bufCin(espnStatus('STATUS_IN_PROGRESS','in','6:12 - 1st'))),/live/],
      ['scheduled',bufCin(espnStatus('STATUS_SCHEDULED','pre','Sun 8:15 PM')),/scheduled/],
      ['a new event id at first load',{...bufCin(),id:'401999999'},/different event/]
    ]){
      const v=await page({events:[espnFinal(),event]});
      assert.deepEqual(records(v),[['D.C.','1','0'],['DJS','0','1']],`${label}: still void`);
      assert.deepEqual(pickCells(v),['ok','void','bad','void'],label);
      assert.match(card(v,'BUF'),/VOID/,label);assert.match(card(v,'BUF'),/UNDER REVIEW/,label);
      assert.equal(syncLabel(v),'UNDER REVIEW',label);
      assert.match(rules(v),pattern,label);
    }
    // After the first load, a changed event id still trips the HDC-09 guard (the new event is never adopted) and the void stays.
    const v=await page({events:[espnFinal(),bufCin()]});
    v.setPayload({events:[espnFinal(),{...espnFinal({away:'BUF',home:'CIN',awayScore:'27',homeScore:'24'}),id:'401999999'}]});await v.refresh();
    assert.match(v.warning(),/BUF-CIN: event identity changed/);
    assert.deepEqual(pickCells(v),['ok','void','bad','void']);
    assert.match(card(v,'BUF'),/UNDER REVIEW/);
  });
  await regression('withdrawn: after the void is withdrawn the page returns to the NFL fact and HDC-11 (never a FINAL TIE)',async()=>{
    const v=await page();
    assert.deepEqual(pickCells(v),['ok','void','bad','void'],'first the void applies');
    v.store.nfl_incident_rulings=voids(['void','withdrawn']);await v.refresh();
    assert.equal(v.warning(),'Some feed data was ignored to protect standings: BUF-CIN: game halted (STATUS_CANCELED), not graded; awaiting a pool ruling or official resolution');
    assert.equal(syncLabel(v),'INCOMPLETE');
    assert.deepEqual(pickCells(v),['ok','pending','bad','pending']);
    assert.equal(v.$('finals').textContent,'1/2');
    assert.doesNotMatch(v.$('gamegrid').innerHTML,/FINAL TIE|VOID/);
    assert.match(rules(v),/WITHDRAWN/);
  });
  await regression('all games void: complete, 100%, nothing remaining, no tiebreak, co-winners, no NaN, Infinity or 0/0',async()=>{
    const cfg=haltConfig(1);cfg.participants.push({id:'thaddeus',displayName:'Thaddeus',pickNumbers:[null,null],tiebreak:null});
    const v=await page({weekConfig:cfg,events:[canceledGame('DEN','KC','401437900'),bufCin()],rulings:[...voids(['void']),...voids(['void'],{away_team:'DEN',home_team:'KC',event_id:'401437900'},10)]});
    assert.equal(v.$('finals').textContent,'0/2 · 2 void');
    assert.equal(v.$('left').textContent,'0');
    assert.deepEqual([v.$('progressText').textContent,v.$('progressBar').style.width],['100%','100%']);
    assert.equal(v.$('mnf').textContent,'VOID');
    assert.deepEqual([v.$('leaderKicker').textContent,v.$('leaderName').textContent,v.$('leaderRecord').textContent],['Group co-winners','D.C. / DJS','0–0'],'the no-submission entry is never a co-winner');
    assert.deepEqual(race(v).map(([name,status])=>[name,status]),[['D.C.','WINNER'],['DJS','WINNER'],['Thaddeus','OUT']]);
    assert.equal(v.warning(),'');assert.equal(syncLabel(v),'Updated just now');
    assert.doesNotMatch(v.html(),/NaN|Infinity|\b0\/0\b/);
  });
  await regression('an invalid ruling holds only its slot; the other game still grades',async()=>{
    const broken=voids(['void','void']);broken[1].parent_ruling_id=42;
    const v=await page({rulings:broken});
    assert.deepEqual(pickCells(v),['ok','hold','bad','hold']);
    assert.deepEqual(records(v),[['D.C.','1','0'],['DJS','0','1']]);
    assert.match(card(v,'BUF'),/HOLD/);assert.doesNotMatch(card(v,'BUF'),/VOID/);
    assert.match(v.warning(),/BUF-CIN: ruling on hold/);assert.equal(syncLabel(v),'INCOMPLETE');
    const wrong=await page({rulings:voids(['void'],{away_team:'BUF',home_team:'KC'})});
    assert.deepEqual(pickCells(wrong),['hold','hold','hold','hold'],'a ruling that matches no published game holds every slot whose team it names');
  });
  await regression('a canceled-game void whose game the feed now reports as a forfeit holds',async()=>{
    const v=await page({events:[espnFinal(),bufCin(espnStatus('STATUS_FORFEIT','post','Forfeit'))]});
    assert.deepEqual(pickCells(v),['ok','hold','bad','hold']);assert.match(card(v,'BUF'),/HOLD/);
  });
  await regression('global: when the ruling data cannot be loaded at all, no game is graded from the NFL feed alone (ON HOLD)',async()=>{
    for(const [label,o] of [['rulings unavailable',{nfl_incident_rulings:503}],['tables absent',{nfl_contests:404,nfl_contest_policies:404,nfl_incident_rulings:404}],
      ['contest not provisioned',{nfl_contests:[]}],['policy history unusable',{nfl_contest_policies:[pkPolicyRow({halted_game_policy:'eliminate'})]}]]){
      const v=await page({store:pickemStore(o)});
      assert.equal(syncLabel(v),'ON HOLD',label);
      assert.deepEqual(records(v),[['D.C.','0','0'],['DJS','0','0']],`${label}: the DEN-KC final is not graded`);
      assert.deepEqual(pickCells(v),['hold','hold','hold','hold'],label);
      assert.equal(v.$('leaderKicker').textContent,'ON HOLD',label);
      assert.match(banner(v),/Ruling data unavailable/,label);
      assert.match(rules(v),/ON HOLD · Ruling data unavailable/,label);
    }
    // A request that never answers is abandoned at the refresh time limit and holds, rather than freezing the page.
    const realSetTimeout=globalThis.setTimeout;globalThis.setTimeout=(fn,ms,...a)=>realSetTimeout(fn,ms>=10000?5:ms,...a);
    try{
      const v=await page({store:pickemStore({nfl_incident_rulings:()=>new Promise(()=>{})})});
      await new Promise(r=>realSetTimeout(r,30));await v.refresh();
      assert.equal(syncLabel(v),'ON HOLD','a hung ruling request');
    }finally{globalThis.setTimeout=realSetTimeout}
  });
  await regression('a ruling refresh that fails after a verified load keeps the verified rulings (stale); a feed failure keeps last-good results',async()=>{
    const v=await page();
    v.store.nfl_incident_rulings=503;await v.refresh();
    assert.deepEqual(pickCells(v),['ok','void','bad','void']);assert.match(rules(v),/could not be refreshed/);
    v.store.nfl_incident_rulings=voids(['void']);v.setFailure(true);await v.refresh();
    assert.match(v.$('sync').textContent,/^FEED UNAVAILABLE/);
    assert.deepEqual(records(v),[['D.C.','1','0'],['DJS','0','1']]);assert.deepEqual(pickCells(v),['ok','void','bad','void']);
  });
  await regression("Rules & rulings: contest type, void policy, revision, effective week, confirmation, rulings, history and notes; never private fields",async()=>{
    const rows=voids(['void','void']);rows[1].public_note='Reaffirmed after review.';
    const v=await page({rulings:rows}),html=rules(v);
    for(const text of ["Pick'em contest","Pool Center 2026 Pick'em",'Void','Policy revision 1','in force from Week 1','Approved policy for this contest.','Commissioner confirmation is required',
      'BUF @ CIN','APPLIED','Ruled VOID','Reaffirmed VOID','League canceled the game; voided for this contest.','Reaffirmed after review.'])
      assert(html.includes(esc(text)),`the card shows: ${text}`);
    const leaky=pickemStore({nfl_contest_policies:()=>({ok:true,status:200,json:async()=>[pkPolicyRow()]}),nfl_incident_rulings:()=>({ok:true,status:200,json:async()=>voids(['void'])})});
    const l=await page({store:leaky});
    assert.doesNotMatch(`${html}\n${l.html()}`,/PRIVATE ADMIN NOTE|auth-user-7f3a/);
  });

  // Review-driven regressions (added after the implementation's adversarial review).
  await regression('a ruling that matches no published game is HOLD on the Rules & rulings card, never APPLIED, and changes no slot',async()=>{
    const v=await page({rulings:voids(['void'],{away_team:'NYJ',home_team:'NE',event_id:'401437990'})});
    assert.deepEqual(pickCells(v),['ok','pending','bad','pending'],'BUF-CIN still awaits a ruling (HDC-11)');
    const html=rules(v);
    assert(html.includes('NYJ @ NE'),'the card lists the ruling');
    assert.match(html,/rules-status">HOLD</);assert.match(html,/does not match a published game/);
    assert.doesNotMatch(html,/APPLIED|Applied by commissioner ruling/);
  });
  await regression('a withdrawn mis-keyed ruling releases the published slots it named; the correct ruling then applies',async()=>{
    const misKeyed=voids(['void','withdrawn'],{away_team:'BUF',home_team:'KC'});
    const v=await page({rulings:misKeyed,events:[espnFinal(),{...espnFinal({away:'BUF',home:'CIN',awayScore:'27',homeScore:'24'}),id:'401437947'}]});
    assert.deepEqual(pickCells(v),['ok','ok','bad','bad'],'both games grade from the NFL fact');
    assert.deepEqual(records(v),[['D.C.','2','0'],['DJS','0','2']]);
    assert.equal(syncLabel(v),'Updated just now');
    assert.match(rules(v),/rules-status">WITHDRAWN</);assert.doesNotMatch(rules(v),/rules-status">HOLD</);
    const fixed=await page({rulings:[...misKeyed,...voids(['void'],{},10)]});
    assert.deepEqual(pickCells(fixed),['ok','void','bad','void']);
  });
  await regression('the Rules & rulings card shows a withdrawn ruling as WITHDRAWN even when another ruling holds its game',async()=>{
    const v=await page({rulings:[...voids(['void','withdrawn']),...voids(['void'],{away_team:'BUF',home_team:'KC',event_id:'401437990'},10)]});
    assert.deepEqual(pickCells(v),['hold','hold','hold','hold'],'the active mis-keyed ruling holds both published games');
    assert.match(rules(v),/BUF @ CIN<\/b><span class="rules-status">WITHDRAWN</);
    assert.match(rules(v),/BUF @ KC<\/b><span class="rules-status">HOLD</);
  });

  // ---- HDC-12 review remediation (the independent review of 4333347).
  // MAJOR-2: the recorded canceled event (401437947) still in the feed, plus BUF at CIN under another event id (401437999).
  const relistedFinal={...espnFinal({away:'BUF',home:'CIN',awayScore:'27',homeScore:'24'}),id:'401437999'};
  await regression("MAJOR-2: the recorded canceled event plus the same pair under another event id keeps the VOID, is UNDER REVIEW everywhere, and keeps the HDC-09 duplicate warning",async()=>{
    for(const [label,second] of [['a final',relistedFinal],['a live game',{...midGame(bufCin(espnStatus('STATUS_IN_PROGRESS','in','6:12 - 1st'))),id:'401437999'}],
      ['a scheduled game',{...bufCin(espnStatus('STATUS_SCHEDULED','pre','Sun 8:15 PM')),id:'401437999'}],['another halted state',{...bufCin(espnStatus('STATUS_POSTPONED','post','Postponed')),id:'401437999'}]]){
      const v=await page({events:[espnFinal(),bufCin(),second]});
      assert.deepEqual(records(v),[['D.C.','1','0'],['DJS','0','1']],`${label}: still void, no win and no loss`);
      assert.deepEqual(pickCells(v),['ok','void','bad','void'],`${label}: void pick cells`);
      assert.equal(v.$('left').textContent,'0',`${label}: not remaining`);
      assert.match(card(v,'BUF'),/VOID · Commissioner ruling · UNDER REVIEW/,`${label}: the game card is VOID and UNDER REVIEW`);
      assert.match(rules(v),/BUF @ CIN<\/b><span class="rules-status">UNDER REVIEW</,`${label}: Rules & rulings says UNDER REVIEW`);
      assert.match(banner(v),/UNDER REVIEW · BUF-CIN: VOID by commissioner ruling stays applied; the feed also lists BUF @ CIN under another event \(feed event 401437999\)/,`${label}: the participant notice names the conflict`);
      assert.equal(v.warning(),'Some feed data was ignored to protect standings: BUF-CIN: duplicate events ignored',`${label}: the HDC-09 duplicate warning stays`);
      assert.equal(syncLabel(v),'INCOMPLETE',`${label}: the feed-integrity warning keeps precedence`);
    }
    // As the tiebreak game: still no tiebreak, and tied leaders stay co-winners.
    const t=await page({tiebreakGameIndex:1,events:[espnFinal({awayScore:'20',homeScore:'20'}),bufCin(),relistedFinal]});
    assert.equal(t.$('mnf').textContent,'VOID');assert.match(t.$('tbNote').textContent,/no tiebreak this week/);
    assert.deepEqual([t.$('leaderKicker').textContent,t.$('leaderName').textContent],['Group co-winners','D.C. / DJS']);
    assert.match(card(t,'BUF'),/VOID · Commissioner ruling · UNDER REVIEW/,'tiebreak game: VOID and UNDER REVIEW');
  });
  // Preserved (accepted by the review): one other event id in place of the recorded one after the first load.
  await regression('preserved: after the first load, the recorded event replaced by one other event id keeps the HDC-09 identity warning (INCOMPLETE), the VOID and the UNDER REVIEW notice; the new event is never adopted',async()=>{
    const v=await page();
    v.setPayload({events:[espnFinal(),relistedFinal]});await v.refresh();
    assert.equal(v.warning(),'Some feed data was ignored to protect standings: BUF-CIN: event identity changed','the HDC-09 identity warning stays');
    assert.equal(syncLabel(v),'INCOMPLETE','the feed-integrity warning keeps precedence');
    assert.deepEqual(pickCells(v),['ok','void','bad','void']);assert.deepEqual(records(v),[['D.C.','1','0'],['DJS','0','1']],'the new event never grades the game');
    assert.match(card(v,'BUF'),/VOID · Commissioner ruling · UNDER REVIEW/);
    assert.match(banner(v),/UNDER REVIEW · BUF-CIN: VOID by commissioner ruling stays applied; the feed now reports a completed final \(feed event 401437999; the ruling recorded event 401437947\)/);
    assert.match(rules(v),/BUF @ CIN<\/b><span class="rules-status">UNDER REVIEW</);
  });
  // MAJOR-3: rulings kept after a failed refresh are stale, and the always-visible header says so (scores stay separate).
  await regression('MAJOR-3: rulings kept after a failed refresh still apply, and the header and a notice say RULINGS STALE (never a clean LIVE) until a refresh succeeds',async()=>{
    const v=await page();
    assert.match(v.$('sync').textContent,/^Updated (?:just now|\d+s ago)$/,'verified: a clean feed');assert.equal(v.$('dot').style.background,'var(--green)');
    v.store.nfl_incident_rulings=503;await v.refresh();
    assert.deepEqual(pickCells(v),['ok','void','bad','void'],'the last verified void still applies');
    assert.deepEqual(records(v),[['D.C.','1','0'],['DJS','0','1']]);
    assert.match(v.$('sync').textContent,/^RULINGS STALE · Updated (?:just now|\d+s ago)$/,'the header says the rulings, not the scores, are stale');
    assert.equal(v.$('dot').style.background,'var(--gold)','never the clean dot');
    assert.match(banner(v),/RULINGS STALE · /,'a persistent notice says so');assert.doesNotMatch(banner(v),/ON HOLD/,'not a global hold');
    assert.match(rules(v),/could not be refreshed/,'the Rules & rulings card keeps its stale note');
    // The score feed failing as well: the header and the notice still say the rulings are stale.
    v.setFailure(true);await v.refresh();
    assert.match(v.$('sync').textContent,/^FEED UNAVAILABLE · RULINGS STALE · last good \d+s ago$/);assert.match(banner(v),/RULINGS STALE · /);
    assert.deepEqual(pickCells(v),['ok','void','bad','void']);
    // A refresh that loads the rulings again clears it.
    v.setFailure(false);v.store.nfl_incident_rulings=voids(['void']);await v.refresh();
    assert.match(v.$('sync').textContent,/^Updated (?:just now|\d+s ago)$/);assert.equal(v.$('dot').style.background,'var(--green)');
    assert.doesNotMatch(banner(v),/RULINGS STALE/);assert.doesNotMatch(rules(v),/could not be refreshed/);
  });

  // ---- HDC-12 second review remediation (the independent review of 84108339). Copies of one feed event are one logical
  // event: a repeated recorded event can neither hide the ruled pair under another event id (UNDER REVIEW) nor hide a forfeit
  // (HOLD), and copies of one event id that disagree are never decided by the copy that comes first. Every feed order counts.
  const orders=list=>list.length<2?[list]:list.flatMap((x,i)=>orders([...list.slice(0,i),...list.slice(i+1)]).map(rest=>[x,...rest]));
  const named=events=>events.map(e=>e.id==='401437999'?'B':'A').join('+');
  const forfeitB={...bufCin(espnStatus('STATUS_FORFEIT','post','Forfeit')),id:'401437999'};
  const DUPLICATE='Some feed data was ignored to protect standings: BUF-CIN: duplicate events ignored';
  const voidUnderReview=(v,label,notice)=>{
    assert.deepEqual(records(v),[['D.C.','1','0'],['DJS','0','1']],`${label}: still void: no win and no loss; no other listing grades the game`);
    assert.deepEqual(pickCells(v),['ok','void','bad','void'],`${label}: void pick cells`);
    assert.deepEqual([v.$('left').textContent,v.$('finals').textContent],['0','1/2 · 1 void'],`${label}: not remaining, never an NFL final`);
    assert.match(card(v,'BUF'),/VOID · Commissioner ruling · UNDER REVIEW/,`${label}: the game card is VOID and UNDER REVIEW`);
    assert.doesNotMatch(card(v,'BUF'),/FINAL TIE|final tie/,`${label}: never an NFL tie`);
    assert.match(rules(v),/BUF @ CIN<\/b><span class="rules-status">UNDER REVIEW</,`${label}: Rules & rulings says UNDER REVIEW`);
    assert.match(banner(v),notice,`${label}: the participant notice names the conflict`);
  };
  const heldGame=(v,label)=>{
    assert.deepEqual(pickCells(v),['ok','hold','bad','hold'],`${label}: HOLD, never VOID`);
    assert.deepEqual([records(v),v.$('finals').textContent],[[['D.C.','1','0'],['DJS','0','1']],'1/2'],`${label}: the held game is never graded or voided`);
    assert.match(card(v,'BUF'),/HOLD · Ruling information unusable/,`${label}: the game card says HOLD`);assert.doesNotMatch(card(v,'BUF'),/VOID/,`${label}: never VOID`);
    assert.match(v.warning(),/BUF-CIN: ruling on hold \(the feed now reports STATUS_FORFEIT; a forfeit is not covered by v1 rulings\), not graded/,`${label}: the warning names the forfeit hold`);
    assert.match(rules(v),/BUF @ CIN<\/b><span class="rules-status">HOLD</,`${label}: Rules & rulings says HOLD`);
    assert.equal(syncLabel(v),'INCOMPLETE',label);
  };
  await regression('second review: the recorded event listed twice plus the same pair under another event id (A+A+B) keeps the VOID and is UNDER REVIEW everywhere in every feed order, with the HDC-09 duplicate warning; A+A alone is no conflict',async()=>{
    const notice=/UNDER REVIEW · BUF-CIN: VOID by commissioner ruling stays applied; the feed also lists BUF @ CIN under another event \(feed event 401437999\)/;
    for(const events of orders([bufCin(),bufCin(),relistedFinal])){
      const v=await page({events:[espnFinal(),...events]}),label=`${named(events)} (B final)`;
      voidUnderReview(v,label,notice);
      assert.equal(v.warning(),DUPLICATE,`${label}: the HDC-09 duplicate warning stays`);
      assert.equal(syncLabel(v),'INCOMPLETE',`${label}: the feed-integrity warning keeps precedence`);
    }
    for(const [label,second] of [['a live game',{...midGame(bufCin(espnStatus('STATUS_IN_PROGRESS','in','6:12 - 1st'))),id:'401437999'}],
      ['a scheduled game',{...bufCin(espnStatus('STATUS_SCHEDULED','pre','Sun 8:15 PM')),id:'401437999'}],['another halted state',{...bufCin(espnStatus('STATUS_POSTPONED','post','Postponed')),id:'401437999'}]])
      voidUnderReview(await page({events:[espnFinal(),bufCin(),bufCin(),second]}),`A+A+B (B ${label})`,notice);
    // As the tiebreak game: still no tiebreak, and tied leaders stay co-winners.
    const t=await page({tiebreakGameIndex:1,events:[espnFinal({awayScore:'20',homeScore:'20'}),bufCin(),bufCin(),relistedFinal]});
    assert.equal(t.$('mnf').textContent,'VOID');assert.match(t.$('tbNote').textContent,/no tiebreak this week/);
    assert.deepEqual([t.$('leaderKicker').textContent,t.$('leaderName').textContent],['Group co-winners','D.C. / DJS']);
    assert.match(card(t,'BUF'),/VOID · Commissioner ruling · UNDER REVIEW/,'tiebreak game: VOID and UNDER REVIEW');
    // Control: the recorded event listed twice and nothing else is no conflict; only the HDC-09 duplicate warning remains.
    const twice=await page({events:[espnFinal(),bufCin(),bufCin()]});
    assert.deepEqual(pickCells(twice),['ok','void','bad','void'],'A+A: the VOID applies');
    assert.match(card(twice,'BUF'),/VOID · Commissioner ruling/);assert.doesNotMatch(`${card(twice,'BUF')}\n${banner(twice)}\n${rules(twice)}`,/UNDER REVIEW/,'A+A: never UNDER REVIEW');
    assert.match(rules(twice),/BUF @ CIN<\/b><span class="rules-status">APPLIED</,'A+A: Rules & rulings says APPLIED');
    assert.equal(twice.warning(),DUPLICATE,'A+A: the HDC-09 duplicate warning stays');
  });
  await regression('second review: a forfeit of the ruled pair beside the repeated recorded event (A+A+forfeit B) holds the game in every feed order, never VOID; as the tiebreak game it is no voided tiebreak',async()=>{
    for(const events of orders([bufCin(),bufCin(),forfeitB])){
      const v=await page({events:[espnFinal(),...events]}),label=`${named(events)} (B forfeit)`;
      heldGame(v,label);
      assert.match(v.warning(),/BUF-CIN: duplicate events ignored/,`${label}: the HDC-09 duplicate warning stays`);
    }
    const t=await page({tiebreakGameIndex:1,events:[espnFinal({awayScore:'20',homeScore:'20'}),bufCin(),bufCin(),forfeitB]});
    assert.deepEqual(pickCells(t),['bad','hold','bad','hold'],'the separate NFL tie is a loss on both sides; tiebreak game: HOLD, never VOID');
    assert.notEqual(t.$('mnf').textContent,'VOID','tiebreak game: no voided tiebreak');
    assert.doesNotMatch(`${t.$('tbNote').textContent} ${t.$('footerRule').textContent} ${t.$('leaderNote').textContent}`,/no tiebreak this week|tiebreak game voided|tiebreak game void/,'tiebreak game: never resolved as a voided tiebreak');
  });
  await regression('second review: the recorded event gone and the same pair listed twice under one other event id (B+B) is the accepted event-id change: the VOID stays, UNDER REVIEW, B never adopted; B+B forfeit holds',async()=>{
    const v=await page({events:[espnFinal(),relistedFinal,relistedFinal]});
    voidUnderReview(v,'B+B final',/UNDER REVIEW · BUF-CIN: VOID by commissioner ruling stays applied; the feed now reports a completed final \(feed event 401437999; the ruling recorded event 401437947\)/);
    assert.equal(v.warning(),DUPLICATE,'B+B final: the HDC-09 duplicate warning stays');
    heldGame(await page({events:[espnFinal(),forfeitB,forfeitB]}),'B+B forfeit');
  });
  await regression('second review: copies of the recorded event that disagree are never decided by the first copy: a final and a forfeit hold the game, a final and a live game keep the VOID UNDER REVIEW, in either order',async()=>{
    const final={...espnFinal({away:'BUF',home:'CIN',awayScore:'27',homeScore:'24'}),id:'401437947'},forfeit=bufCin(espnStatus('STATUS_FORFEIT','post','Forfeit'));
    const live=midGame(bufCin(espnStatus('STATUS_IN_PROGRESS','in','6:12 - 1st')));
    for(const events of orders([final,forfeit]))heldGame(await page({events:[espnFinal(),...events]}),`same id: ${events[0]===final?'final, forfeit':'forfeit, final'}`);
    for(const events of orders([final,live]))voidUnderReview(await page({events:[espnFinal(),...events]}),`same id: ${events[0]===final?'final, live':'live, final'}`,
      /UNDER REVIEW · BUF-CIN: VOID by commissioner ruling stays applied; the feed lists event 401437947 more than once with conflicting information/);
  });

  assert.equal(failures.length,0,`HDC-12 Pick'em regressions failed (${failures.length}):\n  ${failures.join('\n  ')}`);
}


// HDC-14. Absent-game adjudication in Pick'em: the 2020 Week 4 PIT at TEN shape in Week 12. The published game PIT @ TEN
// (event 401438121) is no longer listed in the Week 12 feed; the matchup later appears as a distinct Week 13 event. Without
// a ruling the week stays INCOMPLETE, as before. A ruling whose evidence is an attested absence (STATUS_ABSENT,
// commissioner-attestation) applies while the Week 12 feed still omits the game: VOID, no win, no loss, not remaining, the
// week completes. If the game is listed again in Week 12 the VOID stays and is UNDER REVIEW; no other week is ever read.
{
  const failures=[];
  const regression=async(name,check)=>{try{await check()}catch(error){failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
  const absentConfig=(tiebreakGameIndex=0)=>({schemaVersion:1,season:2026,week:12,tiebreakGameIndex,
    games:[{away:'DEN',home:'KC',awayNumber:1,homeNumber:2,date:'2026-11-29',eventId:'401438140'},{away:'PIT',home:'TEN',awayNumber:3,homeNumber:4,date:'2026-11-29',eventId:'401438121'}],
    participants:[{id:'dc',displayName:'D.C.',pickNumbers:[1,3],tiebreak:41},{id:'djs',displayName:'DJS',pickNumbers:[2,4],tiebreak:44}]});
  const absentRows=(consequences,o={},firstId=1)=>consequences.map((consequence,i)=>({ruling_id:firstId+i,contest_id:PK_CONTEST,contest_type:'pickem',week:12,away_team:'PIT',home_team:'TEN',
    policy_revision:1,chain_seq:i+1,parent_ruling_id:i?firstId+i-1:null,consequence,incident_status:'STATUS_ABSENT',event_id:'401438121',evidence_source:'commissioner-attestation',
    public_note:i?null:'PIT @ TEN left the Week 12 feed; void for this contest.',created_at:'2026-11-30T12:00:00+00:00',...PRIVATE,...o}));
  const denKc=(awayScore='24',homeScore='17')=>game({week:12,away:'DEN',home:'KC',id:'401438140',awayScore,homeScore});
  const pitTen=(o={})=>({...game({week:12,away:'PIT',home:'TEN',id:'401438121',awayScore:'24',homeScore:'27'}),...o});
  const page=async({tiebreakGameIndex=0,events=[denKc()],rulings=absentRows(['void'])}={})=>
    view({weekConfig:absentConfig(tiebreakGameIndex),initialScorePayload:{events},store:pickemStore({nfl_incident_rulings:rulings})});
  const banner=v=>v.$('error').children.map(c=>c.textContent).join('\n');
  const pitCard=v=>v.$('gamegrid').innerHTML.split('<div class="game').slice(1).find(g=>g.includes('<span class="abbr">PIT</span>'))||'';
  const rules=v=>v.$('pickemRules').innerHTML;
  const EVIDENCE='Recorded incident: ABSENT FROM WEEK 12 FEED · commissioner attestation · original event 401438121';

  await regression('HDC-14: the page imports the evaluator at its HDC-14 version (contest-rulings.js?v=2)',()=>{
    assert.equal(rulingsFrom,"from './contest-rulings.js?v=2';",'weekly-app.js must import contest-rulings.js?v=2');
  });
  await regression('HDC-14 preservation: without a ruling the absent published game stays INCOMPLETE, ungraded and remaining',async()=>{
    const v=await page({rulings:[]});
    assert.equal(v.warning(),'Some feed data was ignored to protect standings: PIT-TEN: expected game missing from feed');
    assert.equal(syncLabel(v),'INCOMPLETE');assert.equal(v.$('finals').textContent,'1/2');assert.equal(v.$('left').textContent,'1');
    assert.deepEqual(pickCells(v),['ok','pending','bad','pending'],'never VOID without a ruling');
    assert.doesNotMatch(pitCard(v),/VOID/);
  });
  await regression('HDC-14 an active absence VOID is APPLIED: no win, no loss, not remaining, the week completes, LIVE with no warning',async()=>{
    const v=await page();
    assert.deepEqual(records(v),[['D.C.','1','0'],['DJS','0','1']],'only DEN-KC scores');
    assert.deepEqual(pickCells(v),['ok','void','bad','void']);
    assert.equal(v.$('finals').textContent,'1/2 · 1 void');assert.equal(v.$('left').textContent,'0');assert.equal(v.$('progressText').textContent,'100%');
    assert.equal(v.warning(),'','the absent game the ruling covers is no longer a missing-game warning');
    assert.equal(syncLabel(v),'Updated just now');
    assert.deepEqual([v.$('leaderKicker').textContent,v.$('leaderName').textContent],['Group winner','D.C.']);
    assert.match(pitCard(v),/VOID · Commissioner ruling/);assert.doesNotMatch(pitCard(v),/UNDER REVIEW|FINAL|HOLD/);
    assert.equal(v.$('tbNote').textContent,'Tiebreak final total: 41. Tiebreak differences are active.','the DEN-KC tiebreak is unaffected');
    assert.match(rules(v),/<span class="rules-status">APPLIED<\/span>/);
    assert(rules(v).includes(`<small>${EVIDENCE}</small>`),'the Rules card names the attested absence and the original event');
    assert.doesNotMatch(rules(v),/nflscores2|STATUS_POSTPONED|STATUS_CANCELED|PRIVATE ADMIN NOTE|auth-user-7f3a/,'never a feed fact, never a private field');
  });
  await regression('HDC-14 tiebreak: the absent game as the tiebreak game voids the week tiebreak; co-winners when the scored record ties',async()=>{
    const v=await page({tiebreakGameIndex:1,events:[denKc('20','20')]});
    assert.equal(v.$('mnf').textContent,'VOID');
    assert.match(v.$('tbNote').textContent,/no tiebreak this week/);assert.match(v.$('footerRule').textContent,/PIT–TEN tiebreak game voided by commissioner ruling: no tiebreak this week/);
    assert.deepEqual([v.$('leaderKicker').textContent,v.$('leaderName').textContent],['Group co-winners','D.C. / DJS']);
    const decided=await page({tiebreakGameIndex:1});
    assert.deepEqual([decided.$('mnf').textContent,decided.$('leaderKicker').textContent,decided.$('leaderName').textContent],['VOID','Group winner','D.C.'],'the record decides; no other game becomes the tiebreak');
  });
  await regression('HDC-14 feed recovery: the game listed again in Week 12 keeps the VOID applied and UNDER REVIEW; the NFL final never scores while the ruling is active',async()=>{
    for(const [label,listing] of [['a completed final',pitTen()],['scheduled',{...pitTen(),status:{type:{state:'pre',completed:false,name:'STATUS_SCHEDULED',shortDetail:'Sun 1:00 PM'}}}]]){
      const v=await page({events:[denKc(),listing]});
      assert.deepEqual(records(v),[['D.C.','1','0'],['DJS','0','1']],`${label}: TEN is never credited`);
      assert.deepEqual(pickCells(v),['ok','void','bad','void'],`${label}: VOID stays`);
      assert.match(pitCard(v),/VOID · Commissioner ruling · UNDER REVIEW/,label);
      assert.match(banner(v),/UNDER REVIEW · PIT-TEN: VOID by commissioner ruling stays applied; the game is listed in this week's feed again/,label);
      assert.equal(syncLabel(v),'UNDER REVIEW',label);
      assert.match(rules(v),/<span class="rules-status">UNDER REVIEW<\/span>/,label);
    }
  });
  await regression('HDC-14 the Week 13 makeup has zero effect: the page reads only its own week, and a Week 13 listing in the payload leaves the absence APPLIED',async()=>{
    const v=await page();
    const native=globalThis.fetch,weeks=[];
    globalThis.fetch=async(url,init)=>{const u=new URL(url);if(u.searchParams.has('week')&&u.searchParams.has('dates'))weeks.push(u.searchParams.get('week'));return native(url,init)};
    try{await v.refresh()}finally{globalThis.fetch=native}
    assert.deepEqual([...new Set(weeks)],['12'],'only the Week 12 score feed is requested');
    const makeup=await page({events:[denKc(),{...pitTen(),id:'401438199',week:{number:13}}]});
    assert.deepEqual(pickCells(makeup),['ok','void','bad','void'],'still VOID');
    assert.doesNotMatch(banner(makeup),/UNDER REVIEW/,'never under review because of another week');
    assert.match(rules(makeup),/<span class="rules-status">APPLIED<\/span>/);
  });
  await regression('HDC-14 a withdrawn absence ruling restores the unruled week: INCOMPLETE, the game pending again',async()=>{
    const v=await page({rulings:absentRows(['void','withdrawn'])});
    assert.equal(v.warning(),'Some feed data was ignored to protect standings: PIT-TEN: expected game missing from feed');
    assert.deepEqual(pickCells(v),['ok','pending','bad','pending']);assert.equal(syncLabel(v),'INCOMPLETE');
    assert.match(rules(v),/<span class="rules-status">WITHDRAWN<\/span>/);
  });
  await regression('HDC-14 unusable absence evidence HOLDs the game (never VOID): a feed status claimed as an attestation, or a chain mixing evidence classes',async()=>{
    for(const [label,rows] of [['STATUS_POSTPONED attested',absentRows(['void'],{incident_status:'STATUS_POSTPONED'})],
      ['STATUS_ABSENT from nflscores2',absentRows(['void'],{evidence_source:'nflscores2'})],
      ['absence root, feed re-ruling',absentRows(['void','withdrawn','void']).map((r,i)=>i===2?{...r,incident_status:'STATUS_POSTPONED',evidence_source:'nflscores2'}:r)]]){
      const v=await page({rulings:rows});
      assert.deepEqual(pickCells(v),['ok','hold','bad','hold'],label);
      assert.match(v.warning(),/PIT-TEN: ruling on hold/,label);
    }
  });
  await regression('HDC-14 only an applied absence ruling silences the missing-game warning: never a feed-evidence VOID (even one the feed gives no usable evidence about), never an absence under review',async()=>{
    const unreadable={...pitTen(),competitions:[{competitors:[{homeAway:'away',team:{abbreviation:'PIT'}}]}]};
    const feed=await page({events:[denKc(),unreadable],rulings:absentRows(['void'],{incident_status:'STATUS_POSTPONED',evidence_source:'nflscores2'})});
    assert.deepEqual(pickCells(feed),['ok','void','bad','void'],'the feed-evidence VOID stays applied');
    assert.doesNotMatch(banner(feed),/UNDER REVIEW/,'an unreadable listing is no evidence against a feed-evidence ruling');
    assert.equal(feed.warning(),'Some feed data was ignored to protect standings: PIT-TEN: expected game missing from feed','the missing-game warning stays');
    assert.equal(syncLabel(feed),'INCOMPLETE');
    const absence=await page({events:[denKc(),unreadable]});
    assert.deepEqual(pickCells(absence),['ok','void','bad','void']);
    assert.match(banner(absence),/UNDER REVIEW · PIT-TEN: VOID by commissioner ruling stays applied; this week's feed lists an unreadable game naming PIT or TEN/);
    assert.equal(absence.warning(),'Some feed data was ignored to protect standings: PIT-TEN: expected game missing from feed','an absence under review never silences it');
  });
  await regression('HDC-14 preservation: a feed-evidence VOID whose game left the feed is still UNDER REVIEW with the missing-game warning (HDC-12 unchanged)',async()=>{
    const v=await page({rulings:absentRows(['void'],{incident_status:'STATUS_POSTPONED',evidence_source:'nflscores2'})});
    assert.deepEqual(pickCells(v),['ok','void','bad','void']);
    assert.match(banner(v),/UNDER REVIEW · PIT-TEN: VOID by commissioner ruling stays applied; the game is no longer in this week's feed/);
    assert.equal(v.warning(),'Some feed data was ignored to protect standings: PIT-TEN: expected game missing from feed');
    assert.equal(syncLabel(v),'INCOMPLETE');
  });

  assert.equal(failures.length,0,`HDC-14 Pick'em absent-game regressions failed (${failures.length}):\n  ${failures.join('\n  ')}`);
}

console.log("weekly HDC-12 contest-ruling load and HDC-14 absent-game, privacy, void, voided tiebreak, under-review, withdrawn, all-void, hold, fail-closed and Rules & rulings regressions passed");


// HDC-15. The public refresh lifecycle in Pick'em. Every full refresh first reads a lightweight publication index (season,
// week, revision, published_at, status: never a config) and downloads a full published row only for the first selection, a
// changed revision of the selected week, or a week the participant chooses. A newer revision is loaded and validated before it
// replaces the active config and never mixes with it; one that cannot be loaded or validated leaves the last verified revision
// on screen, marked PUBLISHED DATA STALE (never a plain LIVE), and is retried on the next refresh. A newly published week
// enters the selector without moving the participant. Timer refreshes run only while the document is visible and a Pick'em
// view is active; becoming visible, coming back from Survivor and REFRESH each run exactly one full refresh, and a late
// response for an older revision or week never overwrites a newer one. Each regression reports through one collector; the
// block fails at its end if any did.
{
  const failures=[];
  const regression=async(name,check)=>{try{await check()}catch(error){failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
  const PUBLISHED_AT='2026-09-27T16:43:08.115+00:00';
  // Week 3: DEN at KC (DEN won 24-17) and BUF at CIN (BUF won 27-24, the tiebreak game). D.C. picked DEN and BUF, DJS KC and
  // CIN. Revision 4 republishes D.C.'s ballot as KC and BUF, revision 5 as KC and CIN. Weeks 4 and 5 have one game each.
  const wk3=(dc=[1,3])=>({schemaVersion:1,season:2026,week:3,tiebreakGameIndex:1,
    games:[{away:'DEN',home:'KC',awayNumber:1,homeNumber:2,date:'2026-09-27'},{away:'BUF',home:'CIN',awayNumber:3,homeNumber:4,date:'2026-09-28'}],
    participants:[{id:'dc',displayName:'D.C.',pickNumbers:dc,tiebreak:41},{id:'djs',displayName:'DJS',pickNumbers:[2,4],tiebreak:44}]});
  const oneGame=(week,away,home,date)=>({schemaVersion:1,season:2026,week,tiebreakGameIndex:0,games:[{away,home,awayNumber:1,homeNumber:2,date}],
    participants:[{id:'dc',displayName:'D.C.',pickNumbers:[1],tiebreak:40},{id:'djs',displayName:'DJS',pickNumbers:[2],tiebreak:38}]});
  const wk4=()=>oneGame(4,'MIA','BUF','2026-10-04'),wk5=()=>oneGame(5,'NYJ','NE','2026-10-11');
  const pubRow=(cfg,revision,o={})=>({season:cfg.season,week:cfg.week,status:'locked',revision,published_at:PUBLISHED_AT,locked_at:PUBLISHED_AT,config:structuredClone(cfg),...o});
  const wk3Final=()=>({events:[game(),{...game({away:'BUF',home:'CIN',awayScore:'27',homeScore:'24'}),id:'401437947'}]});
  // Each week's score feed answers for its own week: BUF beat MIA in Week 4, NYJ beat NE in Week 5.
  const FEEDS={3:wk3Final(),4:{events:[game({week:4,away:'MIA',home:'BUF',awayScore:'10',homeScore:'20'})]},5:{events:[game({week:5,away:'NYJ',home:'NE',awayScore:'24',homeScore:'13'})]}};
  const json=data=>({ok:true,status:200,json:async()=>structuredClone(data)}),httpError=status=>({ok:false,status,json:async()=>({})});
  const byWeek=u=>FEEDS[u.searchParams.get('week')]?json(FEEDS[u.searchParams.get('week')]):undefined;
  const open=async({published=[pubRow(wk3(),3)],search='?view=home&season=2026&week=3',tokenTtl=3600,store=pickemStore()}={})=>{
    const v=await view({published,search,tokenTtl,store,initialScorePayload:wk3Final()});v.hooks.score=byWeek;return v;
  };
  const tally=(v,from=0)=>{const t={token:0,index:0,row:0,rulings:0,score:0};for(const c of v.calls.slice(from))t[c.kind]++;return t};
  const kinds=(v,from)=>v.calls.slice(from).map(c=>c.kind);
  const rowWeeks=(v,from)=>v.calls.slice(from).filter(c=>c.kind==='row').map(c=>[c.url.searchParams.get('season'),c.url.searchParams.get('week')]);
  const weekLine=v=>v.$('weekLine').textContent;
  const options=v=>[...v.$('weekSelect').innerHTML.matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]);
  const banner=v=>v.$('error').children.map(c=>c.textContent).join('\n');
  const PAGE=[...HALT_PAGE,'pickemRules','weekLine','pulseWeek','entryCount','gameCount'];
  const panels=v=>Object.fromEntries(PAGE.map(id=>[id,`${v.$(id).innerHTML}|${v.$(id).textContent}`]));
  const graded=v=>({records:records(v),cells:pickCells(v),games:v.$('gamegrid').innerHTML});
  const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return{promise,resolve}};
  const choose=async(v,value)=>{const select=v.$('weekSelect');select.value=value;for(const fn of select.listeners.change||[])fn();await flush()};
  const FULL={token:0,index:1,row:0,rulings:3,score:1};
  // Published data that could not be verified: kept on screen, and said so everywhere a participant looks.
  const stale=(v,label)=>{
    assert.match(v.$('sync').textContent,/PUBLISHED DATA STALE/,`${label}: the header says the published data is stale`);
    assert.doesNotMatch(v.$('sync').textContent,/^Updated /,`${label}: never presented as a clean feed`);
    assert.notEqual(v.$('dot').style.background,'var(--green)',`${label}: never the clean dot`);
    assert.match(weekLine(v),/^(WEEK \d+ UNAVAILABLE · )?PUBLISHED DATA STALE · revision \d+ · /,`${label}: the week strip leads with it (a phone's ellipsis never cuts it), then the revision on screen`);
    assert.match(banner(v),/^PUBLISHED DATA STALE · /m,`${label}: a notice explains it`);
  };
  const current=(v,label)=>{
    assert.match(v.$('sync').textContent,/^Updated (?:just now|\d+s ago)$/,`${label}: a clean feed`);
    assert.equal(v.$('dot').style.background,'var(--green)',label);
    assert.doesNotMatch(`${weekLine(v)}\n${banner(v)}`,/PUBLISHED DATA STALE/,`${label}: nothing is marked stale`);
  };

  await regression("boot reads the publication index (identity columns only, never a config) and then exactly one full row, the selected week's; the week strip shows that row's revision",async()=>{
    const v=await open({published:[pubRow(wk3(),3),pubRow(wk4(),2)]});
    assert.deepEqual(tally(v),{token:1,index:1,row:1,rulings:3,score:1},'boot: one index, one row, the rules and rulings, the score feed');
    const index=v.calls.find(c=>c.kind==='index'),full=v.calls.find(c=>c.kind==='row'),columns=index.url.searchParams.get('select').split(',');
    for(const c of ['season','week','revision','published_at','status'])assert(columns.includes(c),`the index reads ${c}`);
    assert(columns.every(c=>['season','week','revision','published_at','status','locked_at'].includes(c)),`the index reads identity columns only: ${columns}`);
    assert.equal(index.url.searchParams.get('status'),'eq.locked','the index lists locked rows');
    assert.deepEqual(rowWeeks(v,0),[['eq.2026','eq.3']],'the full row is the selected week only');
    assert(full.url.searchParams.get('select').split(',').includes('config'));
    for(const c of [index,full])assert.equal(c.authorization,`Bearer ${v.token}`,'published rows are read with the anonymous token');
    assert.deepEqual(options(v),['2026-3','2026-4']);assert.equal(v.$('weekSelect').value,'2026-3');
    assert.match(weekLine(v),/^Week 3 · revision 3 · /);
    assert.deepEqual(records(v),[['D.C.','2','0'],['DJS','0','2']]);
    current(v,'boot');
  });
  await regression('an unchanged revision: each visible timer refresh reads the index once, the three HDC-12 tables and the score feed, never a full row, and changes nothing on the page',async()=>{
    const v=await open(),before=panels(v);
    for(let i=1;i<=3;i++){const from=v.calls.length;await v.refresh();assert.deepEqual(tally(v,from),FULL,`tick ${i}`)}
    assert.deepEqual(panels(v),before,'scores, tiebreak, standings, picks, race and rules are exactly as before');
    current(v,'unchanged');
  });
  await regression('hidden: timer ticks make no request at all, not even to renew an expired anonymous token',async()=>{
    // The token is always inside its renewal minute, so any refresh would first ask for a new one.
    const v=await open({tokenTtl:30});
    // Going hidden makes no request either. Each tick is counted with nothing in flight, so a token request one of them
    // starts cannot hide behind one already on its way.
    let from=v.calls.length;v.setVisibility('hidden');await flush();
    assert.deepEqual(kinds(v,from),[],'going hidden makes no request');
    from=v.calls.length;v.tick();await flush();v.tick();await flush();
    assert.deepEqual(kinds(v,from),[],'no token, Data API or score-feed request from a hidden tick');
    v.doc.visibilityState='visible';from=v.calls.length;v.tick();await flush();
    assert(tally(v,from).token>=1&&tally(v,from).index===1,'control: the same tick while visible renews the token and refreshes');
  });
  await regression('Survivor active: visible Pick’em timer ticks make no request',async()=>{
    const v=await open();v.doc.visibilityState='visible';
    v.click('survivor');await flush();
    const from=v.calls.length;v.tick();v.tick();await flush();
    assert.deepEqual(kinds(v,from),[]);
  });
  await regression('becoming visible runs exactly one full refresh at once; with Survivor active it runs none',async()=>{
    const v=await open();
    let from=v.calls.length;await v.resume();
    assert.deepEqual(tally(v,from),FULL,'one index, the HDC-12 tables and the score feed');
    v.click('survivor');await flush();
    from=v.calls.length;await v.resume();
    assert.deepEqual(kinds(v,from),[],'Survivor active: not Pick’em’s to refresh');
  });
  await regression('becoming visible and timer ticks at the same moment still run one full refresh',async()=>{
    const v=await open();v.setVisibility('hidden');
    const from=v.calls.length;v.setVisibility('visible');v.tick();v.tick();await flush();
    assert.deepEqual(tally(v,from),FULL);
  });
  await regression('REFRESH runs the full refresh: the publication is verified first, and a republished revision is installed',async()=>{
    const v=await open(),click=()=>v.$('refresh').listeners.click[0]();
    let from=v.calls.length;click();await flush();
    assert.deepEqual(tally(v,from),FULL,'REFRESH verifies the publication, not only the scores');
    v.pub[0]=pubRow(wk3([2,3]),4);
    from=v.calls.length;click();await flush();
    assert.deepEqual(rowWeeks(v,from),[['eq.2026','eq.3']]);
    assert.match(weekLine(v),/^Week 3 · revision 4 · /);
    assert.deepEqual(records(v),[['D.C.','1','1'],['DJS','0','2']]);
  });
  await regression('a republished revision (3 → 4) is fetched once, validated and installed whole: standings, picks and the revision label move together, and later unchanged ticks never download it again',async()=>{
    const v=await open();
    v.pub[0]=pubRow(wk3([2,3]),4);
    let from=v.calls.length;await v.refresh();
    assert.deepEqual(tally(v,from),{...FULL,row:1},'the changed revision adds exactly its own full row');
    assert.deepEqual(rowWeeks(v,from),[['eq.2026','eq.3']]);
    assert.match(weekLine(v),/^Week 3 · revision 4 · /);assert.doesNotMatch(weekLine(v),/revision 3/);
    assert.deepEqual(records(v),[['D.C.','1','1'],['DJS','0','2']]);
    assert.deepEqual(pickCells(v),['bad','ok','bad','bad'],'D.C. now holds KC (lost) and BUF (won)');
    current(v,'installed');
    assert.deepEqual(v.historyCalls,[],'the URL is unchanged');
    from=v.calls.length;await v.refresh();await v.refresh();
    assert.deepEqual(tally(v,from),{token:0,index:2,row:0,rulings:6,score:2},'later unchanged ticks never download the row again');
    // Nothing of revision 3 is left: the page is exactly a fresh load of revision 4. (Last: the fresh page takes the document.)
    const installed=panels(v),fresh=await view({published:[pubRow(wk3([2,3]),4)],initialScorePayload:wk3Final()});
    assert.deepEqual(installed,panels(fresh),'the installed revision renders exactly as a fresh load of it');
  });
  await regression('a newer revision that cannot be loaded (HTTP 500) leaves revision 3 on screen, marked PUBLISHED DATA STALE and never LIVE; each later refresh retries it until it installs',async()=>{
    const v=await open(),before=graded(v);
    v.pub[0]=pubRow(wk3([2,3]),4);v.hooks.row=()=>httpError(500);
    let from=v.calls.length;await v.refresh();
    assert.equal(tally(v,from).row,1);
    assert.deepEqual(graded(v),before,'revision 3 still scores the page');
    assert.match(weekLine(v),/^PUBLISHED DATA STALE · revision 3 · /);
    stale(v,'HTTP 500');
    from=v.calls.length;await v.refresh();
    assert.equal(tally(v,from).row,1,'the next refresh retries revision 4');stale(v,'still failing');
    delete v.hooks.row;await v.refresh();
    assert.match(weekLine(v),/^Week 3 · revision 4 · /);assert.deepEqual(records(v),[['D.C.','1','1'],['DJS','0','2']]);
    current(v,'installed on retry');
  });
  await regression('a newer row that fails validation or is not exactly the published week is never installed: revision 3 stays on screen, marked stale',async()=>{
    for(const [label,setup] of [
      ['a config that fails validation',v=>{const bad=wk3([2,3]);bad.participants.pop();v.pub[0]=pubRow(bad,4)}],
      ['a response that is not JSON',v=>{v.pub[0]=pubRow(wk3([2,3]),4);v.hooks.row=()=>({ok:true,status:200,json:async()=>{throw new SyntaxError('Unexpected token < in JSON at position 0')}})}],
      ['a response that is not a list',v=>{v.pub[0]=pubRow(wk3([2,3]),4);v.hooks.row=()=>json(pubRow(wk3([2,3]),4))}],
      ['no row',v=>{v.pub[0]=pubRow(wk3([2,3]),4);v.hooks.row=()=>json([])}],
      ['two rows',v=>{v.pub[0]=pubRow(wk3([2,3]),4);v.hooks.row=()=>json([pubRow(wk3([2,3]),4),pubRow(wk3([2,3]),4)])}],
      ['a row of another week',v=>{v.pub[0]=pubRow(wk3([2,3]),4);v.hooks.row=()=>json([{...pubRow(wk3([2,3]),4),week:2}])}],
      ['a row that is not locked',v=>{v.pub[0]=pubRow(wk3([2,3]),4);v.hooks.row=()=>json([pubRow(wk3([2,3]),4,{status:'draft'})])}],
      ['a row older than the published revision',v=>{v.pub[0]=pubRow(wk3([2,3]),4);v.hooks.row=()=>json([pubRow(wk3(),3)])}]
    ]){
      const v=await open(),before=graded(v);
      setup(v);
      const from=v.calls.length;await v.refresh();
      assert.equal(tally(v,from).row,1,`${label}: the newer row is requested`);
      assert.deepEqual(graded(v),before,`${label}: revision 3 still scores the page`);
      assert.match(weekLine(v),/^PUBLISHED DATA STALE · revision 3 · /,label);
      stale(v,label);
    }
  });
  await regression('an index that is unusable, ambiguous or goes backwards is never trusted: no row is downloaded, revision 3 and the selector stay, marked stale, and a usable index clears it',async()=>{
    const id=(o={})=>({season:2026,week:3,revision:4,published_at:PUBLISHED_AT,status:'locked',...o});
    for(const [label,answer] of [
      ['the index request fails (HTTP 503)',()=>httpError(503)],
      ['the index request never reaches the server',()=>{throw new TypeError('Failed to fetch')}],
      ['an index that is not a list',()=>json({rows:[id()]})],
      ['the selected week listed twice',()=>json([id(),id({revision:5})])],
      ['a revision that is not an integer',()=>json([id({revision:4.5})])],
      ['a revision given as text',()=>json([id({revision:'4'})])],
      ['revision 0',()=>json([id({revision:0})])],
      ['another week at revision 0',()=>json([id(),id({week:4,revision:0})])],
      ['another row numbered week 0',()=>json([id(),id({week:0,revision:1})])],
      ['another row numbered season 0',()=>json([id(),id({season:0,week:4,revision:1})])],
      ['a row that is not locked',()=>json([id({status:'draft'})])],
      ['a season given as text',()=>json([id({season:'2026'})])],
      ['another row whose week is not an integer',()=>json([id(),id({week:3.5})])],
      ['the selected week missing',()=>json([id({week:4,revision:1})])],
      ['an empty index',()=>json([])],
      ['a revision older than the one on screen',()=>json([id({revision:2})])],
      ['a revision older than the one on screen, listed with a new week',()=>json([id({revision:2}),id({week:4,revision:1})])]
    ]){
      const v=await open(),before={...graded(v),options:options(v),selected:v.$('weekSelect').value};
      v.pub[0]=pubRow(wk3([2,3]),4);v.hooks.index=answer;
      const from=v.calls.length;await v.refresh();
      assert.equal(tally(v,from).row,0,`${label}: no full row is downloaded`);
      assert.deepEqual({...graded(v),options:options(v),selected:v.$('weekSelect').value},before,`${label}: revision 3 and the selector are unchanged`);
      assert.match(weekLine(v),/^PUBLISHED DATA STALE · revision 3 · /,label);
      stale(v,label);
      delete v.hooks.index;v.pub[0]=pubRow(wk3(),3);await v.refresh();
      assert.match(weekLine(v),/^Week 3 · revision 3 · /,`${label}: recovered`);current(v,`${label}: a usable index verifying revision 3 again`);
    }
  });
  await regression('a stale publication never hides a more serious state: ON HOLD, INCOMPLETE, UNDER REVIEW, FEED UNAVAILABLE and RULINGS STALE keep their place, colour and notice, and PUBLISHED DATA STALE rides along with each',async()=>{
    const staleNext=v=>{v.pub[0]=pubRow(wk3([2,3]),4);v.hooks.row=()=>httpError(500)};
    const shows=(v,label,sync,dot,notice)=>{
      assert.match(v.$('sync').textContent,sync,`${label}: the header`);
      assert.equal(v.$('dot').style.background,dot,`${label}: the dot`);
      assert.match(weekLine(v),/^PUBLISHED DATA STALE · revision 3 · /,`${label}: the week strip`);
      assert.match(banner(v),/^PUBLISHED DATA STALE · /m,`${label}: the publication notice`);
      assert.match(banner(v),notice,`${label}: its own notice stays`);
    };
    // ON HOLD: the rules and rulings never loaded on this page.
    const hold=await open({store:pickemStore({nfl_incident_rulings:503})});staleNext(hold);await hold.refresh();
    shows(hold,'ON HOLD',/^ON HOLD · PUBLISHED DATA STALE · Updated (?:just now|\d+s ago)$/,'var(--red)',/^ON HOLD · Ruling data unavailable/m);
    // INCOMPLETE: the BUF-CIN game is missing from the feed.
    const incomplete=await open();staleNext(incomplete);incomplete.hooks.score=()=>json({events:[game()]});await incomplete.refresh();
    shows(incomplete,'INCOMPLETE',/^INCOMPLETE · PUBLISHED DATA STALE · Updated (?:just now|\d+s ago) · 1 warning$/,'var(--gold)',/BUF-CIN: expected game missing from feed/);
    // UNDER REVIEW: BUF-CIN was voided as canceled, and the feed now reports the same event as a completed final.
    const voided={ruling_id:1,contest_id:PK_CONTEST,contest_type:'pickem',week:3,away_team:'BUF',home_team:'CIN',policy_revision:1,chain_seq:1,parent_ruling_id:null,consequence:'void',
      incident_status:'STATUS_CANCELED',event_id:'401437947',evidence_source:'nflscores2',public_note:'League canceled the game; voided for this contest.',created_at:'2026-10-08T12:00:00+00:00',...PRIVATE};
    const review=await open({store:pickemStore({nfl_incident_rulings:[voided]})});staleNext(review);await review.refresh();
    shows(review,'UNDER REVIEW',/^UNDER REVIEW · PUBLISHED DATA STALE · Updated (?:just now|\d+s ago)$/,'var(--gold)',/^UNDER REVIEW · BUF-CIN: VOID by commissioner ruling stays applied/m);
    // RULINGS STALE: a ruling refresh fails after a verified load.
    const rulings=await open();staleNext(rulings);rulings.store.nfl_incident_rulings=503;await rulings.refresh();
    shows(rulings,'RULINGS STALE',/^PUBLISHED DATA STALE · RULINGS STALE · Updated (?:just now|\d+s ago)$/,'var(--gold)',/^RULINGS STALE · /m);
    // FEED UNAVAILABLE, and then with the rulings stale as well.
    const down=await open();staleNext(down);down.hooks.score=()=>httpError(503);await down.refresh();
    shows(down,'FEED UNAVAILABLE',/^FEED UNAVAILABLE · PUBLISHED DATA STALE · last good \d+s ago$/,'var(--red)',/Automatic score refresh failed/);
    down.store.nfl_incident_rulings=503;await down.refresh();
    shows(down,'FEED UNAVAILABLE and RULINGS STALE',/^FEED UNAVAILABLE · PUBLISHED DATA STALE · RULINGS STALE · last good \d+s ago$/,'var(--red)',/^RULINGS STALE · /m);
  });
  await regression('a newly published week enters the selector without moving the participant: no automatic switch, no URL change, no download of its config',async()=>{
    const v=await open({search:'?view=home'}),before=panels(v);
    assert.deepEqual(options(v),['2026-3']);
    v.pub.push(pubRow(wk4(),1));
    const from=v.calls.length;await v.refresh();await v.refresh();
    assert.deepEqual(options(v),['2026-3','2026-4'],'Week 4 appears once, after Week 3');
    assert.equal(v.$('weekSelect').value,'2026-3','Week 3 stays selected');
    assert.deepEqual(v.historyCalls,[],'the URL is never rewritten');
    assert.equal(tally(v,from).row,0,'Week 4 is not downloaded until it is chosen');
    assert.deepEqual(panels(v),before,'Week 3 is untouched');
    current(v,'new week listed');
  });
  await regression('choosing a week downloads and validates exactly that row before it replaces the week on screen, and the URL follows the choice',async()=>{
    const v=await open({published:[pubRow(wk3(),3),pubRow(wk4(),2)]});
    const from=v.calls.length;await choose(v,'2026-4');
    assert.deepEqual(rowWeeks(v,from),[['eq.2026','eq.4']],"exactly the chosen week's row");
    assert.match(weekLine(v),/^Week 4 · revision 2 · /);
    assert.deepEqual(records(v),[['DJS','1','0'],['D.C.','0','1']]);
    assert.equal(v.$('weekSelect').value,'2026-4');
    assert(v.calls.slice(from).some(c=>c.kind==='score'&&c.url.searchParams.get('week')==='4'),'the Week 4 scores are read');
    const url=new URL(v.historyCalls.at(-1)?.[1]??'https://example.test/');
    assert.deepEqual([url.searchParams.get('season'),url.searchParams.get('week')],['2026','4'],'the URL names the chosen week');
    current(v,'switched');
  });
  await regression('a chosen week that cannot be loaded keeps the week on screen: the selector goes back, an explicit error is shown, nothing is reset and the URL is unchanged',async()=>{
    for(const [label,answer] of [['HTTP 500',()=>httpError(500)],['a config that fails validation',()=>{const bad=wk4();bad.participants.pop();return json([pubRow(bad,2)])}]]){
      const v=await open({published:[pubRow(wk3(),3),pubRow(wk4(),2)]}),before=graded(v);
      v.hooks.row=u=>u.searchParams.get('week')==='eq.4'?answer():undefined;
      await choose(v,'2026-4');
      assert.equal(v.$('weekSelect').value,'2026-3',`${label}: the selector shows the week on screen again`);
      assert.match(banner(v),/Unable to switch Pick.em week/,`${label}: an explicit error`);
      assert.match(weekLine(v),/^WEEK 4 UNAVAILABLE · Week 3 · revision 3 · /,`${label}: the week strip says so`);
      assert.deepEqual(graded(v),before,`${label}: Week 3 is untouched`);
      assert.deepEqual(v.historyCalls,[],`${label}: the URL is unchanged`);
    }
    // The error stays until the next choice, even when a newer revision of the week on screen installs meanwhile.
    const v=await open({published:[pubRow(wk3(),3),pubRow(wk4(),2)]});
    v.hooks.row=u=>u.searchParams.get('week')==='eq.4'?httpError(500):undefined;
    await choose(v,'2026-4');
    v.pub[0]=pubRow(wk3([2,3]),4);await v.refresh();
    assert.match(weekLine(v),/^WEEK 4 UNAVAILABLE · Week 3 · revision 4 · /,'revision 4 installs; the failed choice is still reported');
    assert.match(banner(v),/Unable to switch Pick.em week/);
    delete v.hooks.row;await choose(v,'2026-4');
    assert.match(weekLine(v),/^Week 4 · revision 2 · /,'the next choice clears it');assert.doesNotMatch(banner(v),/Unable to switch/);
  });
  await regression('a week chosen while the first week is still loading takes the page over; the first week arriving later changes nothing',async()=>{
    const late=deferred();
    const v=await view({published:[pubRow(wk3(),3),pubRow(wk4(),2)],search:'?view=home&season=2026&week=3',initialScorePayload:wk3Final(),
      bootHooks:{row:u=>u.searchParams.get('week')==='eq.3'?late.promise:undefined}});
    v.hooks.score=byWeek;
    assert.deepEqual(options(v),['2026-3','2026-4'],'the selector is filled from the index first');
    assert.doesNotMatch(weekLine(v),/revision/,'Week 3 is still on its way');
    await choose(v,'2026-4');
    assert.match(weekLine(v),/^Week 4 · revision 2 · /);
    late.resolve(json([pubRow(wk3(),3)]));await flush();
    assert.match(weekLine(v),/^Week 4 · revision 2 · /,'Week 3 arriving last changes nothing');
    assert.deepEqual(records(v),[['DJS','1','0'],['D.C.','0','1']]);
    assert.equal(v.$('weekSelect').value,'2026-4');
    assert.deepEqual(v.historyCalls.map(([,u])=>new URL(u).searchParams.get('week')),['4'],'the URL only ever names Week 4');
    current(v,'chosen during boot');
  });
  await regression('a late response for an older revision never overwrites a newer one',async()=>{
    const v=await open(),late=deferred();
    v.pub[0]=pubRow(wk3([2,3]),4);v.hooks.row=()=>late.promise;
    await v.refresh();
    assert.match(weekLine(v),/^Week 3 · revision 3 · /,'revision 4 is still on its way: nothing installed, nothing timed out');
    // Revision 4's row is still on its way and its refresh has run past any stall limit, so the next tick replaces it.
    const realNow=Date.now;Date.now=()=>realNow()+60000;
    try{
      v.pub[0]=pubRow(wk3([2,4]),5);delete v.hooks.row;
      await v.refresh();
      assert.match(weekLine(v),/^Week 3 · revision 5 · /);
      late.resolve(json([pubRow(wk3([2,3]),4)]));await flush();
      assert.match(weekLine(v),/^Week 3 · revision 5 · /,'revision 4 arriving last changes nothing');
      assert.deepEqual(records(v),[['DJS','0','2'],['D.C.','0','2']]);
      assert.deepEqual(pickCells(v),['bad','bad','bad','bad']);
    }finally{Date.now=realNow}
  });
  await regression('a late response for a week the participant has since moved away from never replaces their newer choice',async()=>{
    const v=await open({published:[pubRow(wk3(),3),pubRow(wk4(),2),pubRow(wk5(),1)]}),late=deferred();
    v.hooks.row=u=>u.searchParams.get('week')==='eq.4'?late.promise:undefined;
    await choose(v,'2026-4');
    assert.match(weekLine(v),/^Week 3 · revision 3 · /,'Week 4 is still on its way: nothing installed');assert.doesNotMatch(banner(v),/Unable to switch/,'and nothing timed out');
    await choose(v,'2026-5');
    assert.match(weekLine(v),/^Week 5 · revision 1 · /);
    late.resolve(json([pubRow(wk4(),2)]));await flush();
    assert.match(weekLine(v),/^Week 5 · revision 1 · /,'Week 4 arriving last changes nothing');
    assert.deepEqual(records(v),[['D.C.','1','0'],['DJS','0','1']]);
    assert.equal(v.$('weekSelect').value,'2026-5');
    assert.deepEqual(v.historyCalls.map(([,u])=>new URL(u).searchParams.get('week')),['5'],'the URL only ever names Week 5');
  });
  await regression('a late score response for the week on screen before a switch never reaches the new week',async()=>{
    const v=await open({published:[pubRow(wk3(),3),pubRow(wk4(),2)]}),late=deferred();
    v.hooks.score=u=>u.searchParams.get('week')==='3'?late.promise:byWeek(u);
    await v.refresh();
    await choose(v,'2026-4');
    assert.match(weekLine(v),/^Week 4 · revision 2 · /);
    const settled=panels(v);
    late.resolve(json({events:[game({awayScore:'3',homeScore:'38'}),{...game({away:'BUF',home:'CIN',awayScore:'0',homeScore:'41'}),id:'401437947'}]}));await flush();
    assert.deepEqual(panels(v),settled,'the Week 3 response arriving last changes nothing on the Week 4 page');
    assert.deepEqual(records(v),[['DJS','1','0'],['D.C.','0','1']]);
  });
  await regression('coming back from Survivor runs one full Pick’em refresh at once; moving between Pick’em views runs none; a tick at the same moment adds none',async()=>{
    const v=await open();v.doc.visibilityState='visible';
    v.click('survivor');await flush();
    let from=v.calls.length;v.click('home');await flush();
    assert.deepEqual(tally(v,from),FULL,'Survivor → Home');
    from=v.calls.length;v.click('games');v.click('standings');v.click('picks');await flush();
    assert.deepEqual(kinds(v,from),[],'between Pick’em views');
    v.click('survivor');await flush();
    from=v.calls.length;v.click('games');v.tick();await flush();
    assert.deepEqual(tally(v,from),FULL,'a view change and a tick together');
  });

  await regression("while Survivor has the page the Pick'em header says PICK'EM PAUSED, never a frozen LIVE, even when a refresh lands after the switch; coming back refreshes it",async()=>{
    const PAUSED="PICK'EM PAUSED · refreshes on return";
    const v=await open();v.doc.visibilityState='visible';
    assert.match(v.$('sync').textContent,/^Updated /);
    v.click('survivor');
    assert.deepEqual([v.$('sync').textContent,v.$('dot').style.background],[PAUSED,'var(--dim)'],'Survivor takes the page');
    v.click('home');await flush();
    assert.match(v.$('sync').textContent,/^Updated (?:just now|\d+s ago)$/,'coming back refreshes it');
    for(const [label,answer] of [['scores that load',()=>json(wk3Final())],['a score feed that fails',()=>httpError(503)]]){
      const late=deferred();v.hooks.score=()=>late.promise;
      v.tick();v.click('survivor');   // a refresh still on its way when Survivor takes the page
      late.resolve(answer());await flush();
      assert.deepEqual([v.$('sync').textContent,v.$('dot').style.background],[PAUSED,'var(--dim)'],`${label}: landing after the switch keeps the pause`);
      v.hooks.score=byWeek;v.click('home');await flush();
      assert.match(v.$('sync').textContent,/^Updated (?:just now|\d+s ago)$/,`${label}: coming back refreshes it`);
    }
    const s=await open({search:'?view=survivor&season=2026&week=3'});
    assert.equal(s.$('sync').textContent,PAUSED,'a page opened on Survivor shows Pick’em paused from the start');
    s.doc.visibilityState='visible';s.click('standings');await flush();
    assert.match(s.$('sync').textContent,/^Updated (?:just now|\d+s ago)$/);
  });

  assert.equal(failures.length,0,`HDC-15 Pick'em refresh-lifecycle regressions failed (${failures.length}):\n  ${failures.join('\n  ')}`);
}

console.log('weekly HDC-15 publication index, atomic revision install, published-data stale state, new-week discovery, week switching, request budget, visibility and active-view polling and late-response regressions passed');


// A virtual clock for the HDC-15 remediation regressions below. Every timer keeps its real duration and fires in time order
// as the clock advances; timers due at the same moment fire in the order they were set (a repeating timer is set again as
// it fires, before it runs), as in a browser, and every promise settles before the next timer fires. Date.now() and
// new Date() read the virtual time. A 0 ms timer (the harness's flush) is left to the real event loop. jump() is a frozen
// page: time passes and no timer fires; when the clock next advances, each overdue timer fires once, in order.
function virtualClock(){
  const real={setTimeout:globalThis.setTimeout,clearTimeout:globalThis.clearTimeout,Date:globalThis.Date},RealDate=real.Date,timers=new Map();
  let now=RealDate.parse('2026-10-11T17:00:00.000Z'),seq=0;
  const add=(fn,ms,args,every)=>{const id=++seq;timers.set(id,{fn,args,every,at:now+Math.max(0,Number(ms)||0),seq:id});return id};
  class VirtualDate extends RealDate{constructor(...a){super(...(a.length?a:[now]))}static now(){return now}}
  globalThis.setTimeout=(fn,ms,...args)=>Number(ms)>0?add(fn,ms,args,0):real.setTimeout(fn,0,...args);
  globalThis.clearTimeout=id=>{if(!timers.delete(id))real.clearTimeout(id)};
  globalThis.Date=VirtualDate;
  const settle=async()=>{for(let i=0;i<3;i++)await new Promise(r=>setImmediate(r))};
  const next=end=>{let hit=null;for(const [id,t] of timers)if(t.at<=end&&(!hit||t.at<hit.t.at||(t.at===hit.t.at&&t.seq<hit.t.seq)))hit={id,t};return hit};
  return{
    now:()=>now,
    every:(ms,fn)=>add(fn,ms,[],ms),
    async advance(ms){
      const end=now+ms;await settle();
      for(let hit=next(end);hit;hit=next(end)){
        const {id,t}=hit;now=Math.max(now,t.at);
        if(t.every){t.at=now+t.every;t.seq=++seq}else timers.delete(id);
        t.fn(...t.args);await settle();
      }
      now=end;await settle();
    },
    jump(ms){now+=ms},
    restore(){globalThis.setTimeout=real.setTimeout;globalThis.clearTimeout=real.clearTimeout;globalThis.Date=real.Date}
  };
}

// HDC-15 remediation (F-1, refresh starvation). The rejected candidate (60760a1) let a timer tick replace any refresh still
// running 15 s after it started, while a full refresh runs up to three requests one after another (the publication index,
// the row of a changed revision, then the score feed with the rules and rulings side by side), each allowed 15 s, and the
// Pick'em score feed had no time limit at all. At 10-14 s a request no refresh ever completed: each was replaced at the next
// 20 s tick, the header stayed on "Updating…", and a score feed that never answered never reached FEED UNAVAILABLE. These
// regressions run the page on the virtual clock above, which keeps every real duration (the network latency, the 15 s time
// limits, the page’s own timer (10 s since V2, 20 s when these were found) and the stall limit), so they relate exactly as in a browser; nothing is shortened. Each regression
// reports through one collector; the block fails at its end if any did.
{
  const failures=[];
  const regression=async(name,check)=>{try{await check()}catch(error){failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
  const S=1000,PERIOD=10*S,LIMIT=15*S,PUBLISHED_AT='2026-09-27T16:43:08.115+00:00';
  // Week 3 (DEN at KC, BUF at CIN, the tiebreak game) as in the HDC-15 regressions above: revision 3 has D.C. on DEN and BUF,
  // revision 4 on KC and BUF, revision 5 on KC and CIN. Weeks 4 and 5 have one game each.
  const wk3=(dc=[1,3])=>({schemaVersion:1,season:2026,week:3,tiebreakGameIndex:1,
    games:[{away:'DEN',home:'KC',awayNumber:1,homeNumber:2,date:'2026-09-27'},{away:'BUF',home:'CIN',awayNumber:3,homeNumber:4,date:'2026-09-28'}],
    participants:[{id:'dc',displayName:'D.C.',pickNumbers:dc,tiebreak:41},{id:'djs',displayName:'DJS',pickNumbers:[2,4],tiebreak:44}]});
  const oneGame=(week,away,home,date)=>({schemaVersion:1,season:2026,week,tiebreakGameIndex:0,games:[{away,home,awayNumber:1,homeNumber:2,date}],
    participants:[{id:'dc',displayName:'D.C.',pickNumbers:[1],tiebreak:40},{id:'djs',displayName:'DJS',pickNumbers:[2],tiebreak:38}]});
  const wk4=()=>oneGame(4,'MIA','BUF','2026-10-04'),wk5=()=>oneGame(5,'NYJ','NE','2026-10-11');
  const pubRow=(cfg,revision)=>({season:cfg.season,week:cfg.week,status:'locked',revision,published_at:PUBLISHED_AT,locked_at:PUBLISHED_AT,config:structuredClone(cfg)});
  const FEEDS={3:{events:[game(),{...game({away:'BUF',home:'CIN',awayScore:'27',homeScore:'24'}),id:'401437947'}]},
    4:{events:[game({week:4,away:'MIA',home:'BUF',awayScore:'10',homeScore:'20'})]},5:{events:[game({week:5,away:'NYJ',home:'NE',awayScore:'24',homeScore:'13'})]}};
  const json=data=>({ok:true,status:200,json:async()=>structuredClone(data)});
  const R4=[['D.C.','1','1'],['DJS','0','2']],R5=[['DJS','0','2'],['D.C.','0','2']];
  // A Pick'em page on the virtual clock, visible, its 10 s timer running on the clock from boot. Every publication read, rules
  // and rulings read and score-feed request is answered lag(kind, request) ms after it is sent (Infinity: never), from the
  // data as it was when it was sent; one the page abandons fails at once with an AbortError, as fetch does, unless
  // deaf(kind, request): a response already on its way, which arrives anyway. The anonymous token is minted at boot and stays
  // valid throughout, so no phase waits on a renewal. Every request is logged (its kind, when it was sent, when it ended and
  // how: answered, aborted or still open), and so is every change to the header, its dot, the week strip and the REFRESH
  // button, with its time. A refresh has completed when its generation re-enables REFRESH.
  const slowPage=async({lag=()=>0,tokenLag=()=>0,deaf=()=>false,scoreResponse=()=>null,published=[pubRow(wk3(),3)],search='?view=home&season=2026&week=3'}={})=>{
    const clock=virtualClock(),life=[],seen=[],ticks=[];let v=null;
    try{
      const send=(kind,url,init,response)=>{
        const rec={kind,url,sent:clock.now(),ended:null,how:'open'};life.push(rec);
        const ms=kind==='token'?tokenLag(rec):lag(kind,rec),signal=deaf(kind,rec)?null:init?.signal;
        return new Promise((resolve,reject)=>{
          const answer=()=>{signal?.removeEventListener('abort',abandoned);rec.ended=clock.now();rec.how='answered';resolve(response)};
          let timer=null;
          function abandoned(){if(timer!==null)clearTimeout(timer);rec.ended=clock.now();rec.how='aborted';const e=new Error('The operation was aborted.');e.name='AbortError';reject(e)}
          if(signal?.aborted)return abandoned();
          if(ms===0)return answer();
          signal?.addEventListener('abort',abandoned,{once:true});
          if(signal)EARLY.set(signal,[...(EARLY.get(signal)||[]),()=>{if(timer!==null)clearTimeout(timer);rec.ended=clock.now();rec.how='aborted';reject(new DOMException('The operation was aborted.','AbortError'))}]);
          if(Number.isFinite(ms))timer=setTimeout(answer,ms);
        });
      };
      const rows=()=>structuredClone(v?v.pub:published);
      const rulings=table=>(u,init)=>send('rulings',u,init,dataApi(table,pickemStore()[table],u));
      const store={nfl_contests:rulings('nfl_contests'),nfl_contest_policies:rulings('nfl_contest_policies'),nfl_incident_rulings:rulings('nfl_incident_rulings')};
      const hooks={index:(u,init)=>send('index',u,init,publicationApi(rows(),u)),row:(u,init)=>send('row',u,init,publicationApi(rows(),u)),
        score:(u,init)=>send('score',u,init,scoreResponse(u)??json(FEEDS[u.searchParams.get('week')])),token:(u,init,answer)=>send('token',u,init,answer)};
      v=await view({published,search,initialScorePayload:FEEDS[3],store,bootHooks:hooks});
      // From boot on, fetch returns the request's own promise, as a browser's fetch does (the harness's async fetch adds
      // promise ticks a browser does not); only the anonymous token still goes through the harness.
      const harnessFetch=globalThis.fetch;
      globalThis.fetch=(url,init={})=>{
        const u=new URL(url),table=Object.keys(RULING_COLUMNS).find(t=>u.pathname.endsWith(`/${t}`));
        if(u.pathname.endsWith('/nfl_pool_weeks'))return(u.searchParams.get('select')||'*').split(',').some(c=>c==='config'||c==='*')?hooks.row(u,init):hooks.index(u,init);
        if(table)return store[table](u,init);
        if(u.pathname.endsWith('/scoreboard'))return hooks.score(u,init);
        return harnessFetch(url,init);
      };
      const watch=(label,el,prop)=>{let value=el[prop];seen.push({t:clock.now(),label,value});Object.defineProperty(el,prop,{configurable:true,enumerable:true,get:()=>value,set:x=>{value=prop==='textContent'?(x==null?'':String(x)):x;seen.push({t:clock.now(),label,value})}})};
      watch('sync',v.$('sync'),'textContent');watch('dot',v.$('dot').style,'background');watch('weekLine',v.$('weekLine'),'textContent');watch('refresh',v.$('refresh'),'disabled');
      v.doc.visibilityState='visible';
      const start=clock.now();clock.every(PERIOD,()=>{ticks.push(clock.now());v.tick()});
      const since=from=>life.slice(from);
      return{v,clock,life,seen,ticks,
        sync:()=>v.$('sync').textContent,dot:()=>v.$('dot').style.background,weekLine:()=>v.$('weekLine').textContent,
        banner:()=>v.$('error').children.map(c=>c.textContent).join('\n'),
        toNextTick:()=>(ticks.length?ticks[ticks.length-1]:start)+PERIOD-clock.now(),
        // The refreshes that completed after seen[from]: when, and the header and dot they left.
        settled:(from=0)=>{const out=[];let sync=null,dot=null;seen.forEach((s,i)=>{if(s.label==='sync')sync=s.value;if(s.label==='dot')dot=s.value;if(i>=from&&s.label==='refresh'&&s.value===false&&s.t>=0)out.push({t:s.t,sync,dot})});return out},
        // The header text over time after seen[from], as [time, text].
        headers:(from=0)=>seen.slice(from).filter(s=>s.label==='sync').map(s=>[s.t,s.value]),
        tally:(from=0,until=Infinity)=>{const t={index:0,row:0,rulings:0,score:0};for(const r of since(from))if(r.sent<=until&&r.kind in t)t[r.kind]++;return t},
        sentAt:(from,at)=>since(from).filter(r=>r.sent===at).map(r=>r.kind),
        aborted:(from=0)=>since(from).filter(r=>r.how==='aborted').map(r=>({kind:r.kind,sent:r.sent,after:r.ended-r.sent})),
        // The most requests of each kind open at once.
        maxOpen:(from=0)=>{const out={index:0,row:0,rulings:0,score:0},list=since(from).filter(r=>r.kind in out);for(const r of list){const n=list.filter(x=>x.kind===r.kind&&x.sent<=r.sent&&(x.ended===null||x.ended>r.sent)).length;out[r.kind]=Math.max(out[r.kind],n)}return out},
        trace:(from=0,t0=0)=>since(from).map(r=>`${r.kind}@${(r.sent-t0)/S}-${r.ended===null?'open':(r.ended-t0)/S}:${r.how}`).join(' ')};
    }catch(error){clock.restore();throw error}
  };
  // Runs check on a slow page and always restores the real timers afterwards.
  const onSlowPage=async(options,check)=>{const p=await slowPage(options);try{await check(p)}finally{p.clock.restore()}};
  // An engine whose fetch follows the caller's signal through an abort algorithm, run before the signal's 'abort' event (the
  // DOM's earlier "follow" model): aborting a controller first rejects each request it was given with the engine's own
  // AbortError, and only then do the signal's 'abort' listeners run. Chromium runs the listeners first; the page must tell
  // a time limit from a superseded refresh either way.
  const EARLY=new WeakMap();
  const abortAlgorithmsFirst=async check=>{
    const native=AbortController.prototype.abort;
    AbortController.prototype.abort=function(...a){for(const reject of EARLY.get(this.signal)||[])reject();return native.apply(this,a)};
    try{await check()}finally{AbortController.prototype.abort=native}
  };
  const graded=v=>({records:records(v),cells:pickCells(v),games:v.$('gamegrid').innerHTML});
  const choose=(v,value)=>{const select=v.$('weekSelect');select.value=value;for(const fn of select.listeners.change||[])fn()};
  const click=v=>v.$('refresh').listeners.click[0]();
  const FULL={index:1,row:0,rulings:3,score:1};

  for(const L of [8,9,11,12,14]){
    await regression(`${L} s a request: a healthy refresh (the index, then the scores with the rules and rulings: ${2*L} s) completes, the timer ticks while it runs join it instead of replacing it, nothing is abandoned, and twelve timer periods (two minutes) complete at least two refreshes`,()=>onSlowPage({lag:()=>L*S},async p=>{
      await p.clock.advance(3*L*S);
      assert.equal(p.sync(),'Updated just now','boot (the index, the row, then the scores with the rules and rulings) completes');
      const from=p.seen.length,sent=p.life.length,t0=p.clock.now();
      await p.clock.advance(12*PERIOD);
      const done=p.settled(from),starts=p.life.slice(sent).filter(r=>r.kind==='index').map(r=>r.sent);
      assert.equal(p.ticks.filter(t=>t>t0).length,12,'twelve timer periods');
      assert(done.length>=2,`completed refreshes: ${done.length}, want at least 2; requests: ${p.trace(sent,t0)}`);
      for(const d of done)assert.deepEqual([d.sync,d.dot],['Updated just now','var(--green)'],`the refresh completed at +${(d.t-t0)/S} s`);
      assert.deepEqual(p.aborted(sent),[],'no request is abandoned');
      starts.slice(1).forEach((s,k)=>assert(s>=done[k].t,`refresh ${k+2} started at +${(s-t0)/S} s, before refresh ${k+1} completed at +${(done[k].t-t0)/S} s`));
      assert(starts.length===done.length||starts.length===done.length+1,`${starts.length} refreshes started, ${done.length} completed`);
      done.forEach((d,k)=>assert.deepEqual(p.tally(sent,d.t),Object.fromEntries(Object.entries(FULL).map(([kind,n])=>[kind,n*(k+1)])),`requests through refresh ${k+1}: one index, the three HDC-12 tables and one score feed each, never a row`));
      assert.deepEqual(p.maxOpen(sent),FULL,'one refresh at a time');
    }));
  }

  for(const L of [12,14]){
    await regression(`a republished revision (3 → 4) over ${L} s a request (the index, the row, then the scores with the rules and rulings: ${3*L} s) is installed whole and its refresh completes; the timer ticks during it join it and nothing is abandoned`,()=>onSlowPage({lag:()=>L*S},async p=>{
      await p.clock.advance(3*L*S);
      assert.match(p.weekLine(),/^Week 3 · revision 3 · /);
      p.v.pub[0]=pubRow(wk3([2,3]),4);
      const from=p.seen.length,sent=p.life.length;
      await p.clock.advance(p.toNextTick());const T=p.clock.now();
      await p.clock.advance(3*L*S);
      assert.deepEqual(p.settled(from).map(d=>[(d.t-T)/S,d.sync]),[[3*L,'Updated just now']],`one refresh, completed at ${3*L} s; requests: ${p.trace(sent,T)}`);
      assert.match(p.weekLine(),/^Week 3 · revision 4 · /);
      assert.deepEqual(records(p.v),R4);assert.deepEqual(pickCells(p.v),['bad','ok','bad','bad'],'D.C. holds KC (lost) and BUF (won)');
      assert.deepEqual(p.tally(sent),{index:1,row:1,rulings:3,score:1},'the index, the row of revision 4, then its scores and rulings; the ticks during it sent nothing');
      assert.deepEqual(p.life.slice(sent).map(r=>[r.kind,(r.sent-T)/S]),[['index',0],['row',L],['score',2*L],['rulings',2*L],['rulings',2*L],['rulings',2*L]],'one phase after another');
      assert.deepEqual(p.aborted(sent),[],'nothing is abandoned');
      const next=p.life.length;await p.clock.advance(p.toNextTick()+2*L*S);
      assert.deepEqual(p.tally(next),FULL,'the next refresh finds revision 4 unchanged: no row');
      assert.match(p.weekLine(),/^Week 3 · revision 4 · /);assert.equal(p.sync(),'Updated just now');
    }));
  }

  for(const [label,lagScore,scoreResponse] of [
    ['never answers',Infinity,()=>null],
    ['answers but never delivers its body',0,()=>({ok:true,status:200,json:()=>new Promise(()=>{})})]
  ]){
    await regression(`a Pick’em score feed that ${label} is abandoned at its 15 s limit: the header says FEED UNAVAILABLE (red) at 15 s, not before; never LIVE again, never "Updating…" for longer than the limit, and each later refresh fails the same way, one score request at a time`,async()=>{
      let hang=false;
      await onSlowPage({lag:kind=>kind==='score'&&hang?lagScore:0,scoreResponse:()=>hang?scoreResponse():null},async p=>{
        await p.clock.advance(0);
        assert.equal(p.sync(),'Updated just now','boot');
        hang=true;
        const from=p.seen.length,sent=p.life.length;
        await p.clock.advance(p.toNextTick());const T=p.clock.now();
        assert.equal(p.sync(),'Updating…');
        await p.clock.advance(LIMIT-1);
        assert.equal(p.sync(),'Updating…','within its 15 s limit the feed is still awaited: no failure is reported early');
        await p.clock.advance(1);
        assert.match(p.sync(),/^FEED UNAVAILABLE · last good \d+s ago$/,'at its limit the feed is abandoned and the refresh reports it');
        assert.equal(p.dot(),'var(--red)');
        assert.match(p.banner(),/Automatic score refresh failed/);
        if(lagScore===Infinity)assert.deepEqual(p.aborted(sent),[{kind:'score',sent:T,after:LIMIT}],'the request is abandoned at its limit, not before');
        await p.clock.advance(10*PERIOD);
        const done=p.settled(from);
        assert.deepEqual(done.map(d=>(d.t-T)/S),[15,35,55,75,95,115],`a refresh at every second tick (the tick in between joins it), each failing at its limit; requests: ${p.trace(sent,T)}`);
        for(const d of done)assert.match(d.sync,/^FEED UNAVAILABLE · last good \d+s ago$/);
        const headers=p.headers(from);
        assert(!headers.some(([,text])=>/^Updated /.test(text)),'never presented as a clean feed');
        headers.forEach(([t,text],i)=>{if(text==='Updating…'){const end=headers[i+1]?.[0]??p.clock.now();assert(end-t<=LIMIT,`"Updating…" from +${(t-T)/S} s lasted ${(end-t)/S} s`)}});
        assert(p.maxOpen(sent).score<=1,'one score request at a time');
        if(lagScore===Infinity)assert(p.aborted(sent).every(r=>r.kind==='score'&&r.after===LIMIT),'every score request is abandoned exactly at its limit');
      });
    });
  }

  await regression('an outage that hangs the publication index and then the score feed: the refresh marks PUBLISHED DATA STALE at 15 s and reports FEED UNAVAILABLE at 30 s, keeps the verified revision, never says LIVE, and the tick in between joins it',async()=>{
    let hang=false;
    await onSlowPage({lag:kind=>hang&&(kind==='index'||kind==='score')?Infinity:0},async p=>{
      await p.clock.advance(0);
      const before=graded(p.v);
      hang=true;
      const from=p.seen.length,sent=p.life.length;
      await p.clock.advance(p.toNextTick());const T=p.clock.now();
      await p.clock.advance(LIMIT);
      assert.match(p.weekLine(),/^PUBLISHED DATA STALE · revision 3 · /,'at 15 s the index is abandoned and the week strip says the publication is stale at once');
      assert.equal(p.sync(),'Updating…','the scores are still awaited: the header claims nothing');
      await p.clock.advance(LIMIT);
      // The third tick falls in the same moment: the failure is on the page before that tick starts the next refresh.
      assert.deepEqual(p.headers(from).filter(([t])=>t===T+2*LIMIT).map(([,text])=>text.replace(/\d+s ago/,'N ago')),['FEED UNAVAILABLE · PUBLISHED DATA STALE · last good N ago','Updating…'],'at 30 s the score feed is abandoned and the refresh completes');
      assert.equal(p.dot(),'var(--red)');
      assert.match(p.banner(),/^PUBLISHED DATA STALE · the published week list could not be checked \(published week data timed out\)/m);
      assert.match(p.banner(),/Automatic score refresh failed/);
      assert.deepEqual(graded(p.v),before,'revision 3 still scores the page');
      await p.clock.advance(12*PERIOD-2*LIMIT);
      const done=p.settled(from);
      assert.deepEqual(done.map(d=>(d.t-T)/S),[30,60,90,120],`one refresh every three ticks, each taking its two 15 s limits; requests: ${p.trace(sent,T)}`);
      for(const d of done)assert.match(d.sync,/^FEED UNAVAILABLE · PUBLISHED DATA STALE · last good \d+s ago$/);
      assert(!p.headers(from).some(([,text])=>/^Updated /.test(text)),'never presented as a clean feed');
      assert(p.aborted(sent).every(r=>r.after===LIMIT),'nothing is abandoned before its own limit: no refresh is replaced');
      assert.deepEqual([p.maxOpen(sent).index,p.maxOpen(sent).score],[1,1],'one refresh at a time');
    });
  });

  // What ten seconds gives on a network that is only somewhat slow. A refresh is two requests one after the other (the index,
  // then the scores with the rules and rulings): while both fit between two ticks every tick is a check, and once they do not,
  // the tick in between joins the one still out, so the page checks every 20 s, as it did before, and never twice at once.
  for(const [L,every] of [[1,1],[4,1],[4.9,1],[5.1,2],[7,2]]){
    await regression(`${L} s a request: the page checks at every ${every===1?'tick':'second tick'}, one check at a time, and nothing is abandoned`,()=>onSlowPage({lag:()=>L*S},async p=>{
      await p.clock.advance(3*L*S);await p.clock.advance(p.toNextTick()-1);
      const from=p.seen.length,sent=p.life.length,T=p.clock.now()+1;
      await p.clock.advance(1+12*PERIOD-1);
      const starts=p.life.slice(sent).filter(r=>r.kind==='index').map(r=>(r.sent-T)/S),done=p.settled(from).filter(d=>d.t>=T);
      const busy=p.life.some(r=>r.kind==='score'&&r.sent<T&&(r.ended===null||r.ended>=T)),first=busy?10:0;
      assert.deepEqual(starts,Array.from({length:12},(_,i)=>i*10).filter(t=>t>=first&&(t-first)%(10*every)===0),`checks start at; requests: ${p.trace(sent,T)}`);
      for(const d of done)assert.equal(d.sync,'Updated just now');
      assert.deepEqual([p.aborted(sent),p.maxOpen(sent)],[[],FULL]);
    }));
  }

  await regression('one failed answer (502) is on the page for one check only: ten seconds later the scores are current again, and the page asked no more often for it',async()=>{
    let fail=false;
    await onSlowPage({scoreResponse:()=>fail?{ok:false,status:502,json:async()=>({error:'upstream_unavailable'})}:null},async p=>{
      await p.clock.advance(0);fail=true;const sent=p.life.length;
      await p.clock.advance(p.toNextTick());assert.match(p.sync(),/^FEED UNAVAILABLE · last good \d+s ago$/);assert.equal(p.dot(),'var(--red)');
      fail=false;await p.clock.advance(PERIOD-1);assert.match(p.sync(),/^FEED UNAVAILABLE/,'no extra check in between');
      await p.clock.advance(1);assert.deepEqual([p.sync(),p.dot()],['Updated just now','var(--green)']);
      assert.deepEqual(p.tally(sent),{index:2,row:0,rulings:6,score:2});
    });
  });

  await regression('a fast network is unchanged: each visible timer tick runs one full refresh (one index, the three HDC-12 tables, one score feed, no row) that completes at the tick, LIVE, and nothing is abandoned',()=>onSlowPage({},async p=>{
    await p.clock.advance(0);
    for(let i=1;i<=6;i++){
      const from=p.seen.length,sent=p.life.length;
      await p.clock.advance(p.toNextTick());const T=p.clock.now();
      assert.deepEqual(p.tally(sent),FULL,`tick ${i}`);
      assert.deepEqual(p.settled(from).map(d=>[d.t-T,d.sync,d.dot]),[[0,'Updated just now','var(--green)']],`tick ${i}: completes at once`);
    }
    assert.deepEqual(p.aborted(0),[]);
  }));

  await regression('a refresh that reaches every phase’s full 15 s limit (the index answering at 14.9 s with revision 4, its row and then the score feed never answering) is never replaced: it completes at 44.9 s with PUBLISHED DATA STALE and FEED UNAVAILABLE; ticks at 4.5, 14.5, 24.5, 34.5 and 44.5 s join it',async()=>{
    let T=Infinity;
    await onSlowPage({lag:(kind,r)=>r.sent<T?0:kind==='index'?14.9*S:kind==='row'||kind==='score'?Infinity:0},async p=>{
      await p.clock.advance(p.toNextTick()+15.5*S);
      p.v.pub[0]=pubRow(wk3([2,3]),4);
      const from=p.seen.length,sent=p.life.length;T=p.clock.now();
      click(p.v);
      await p.clock.advance(46*S);
      assert.deepEqual(p.ticks.filter(t=>t>T).map(t=>(t-T)/S),[4.5,14.5,24.5,34.5,44.5]);
      assert.deepEqual(p.settled(from).map(d=>(d.t-T)/S),[44.9],`one refresh, completed at 44.9 s; requests: ${p.trace(sent,T)}`);
      assert.match(p.sync(),/^FEED UNAVAILABLE · PUBLISHED DATA STALE · last good \d+s ago$/);
      assert.match(p.weekLine(),/^PUBLISHED DATA STALE · revision 3 · /);
      assert.match(p.banner(),/revision 4 is published but could not be loaded \(published week data timed out\)/);
      assert.deepEqual(p.tally(sent),{index:1,row:1,rulings:3,score:1},'the ticks during it sent nothing');
      assert.deepEqual(p.aborted(sent).map(r=>[r.kind,r.after/S]),[['row',15],['score',15]],'only the time limits abandon a request');
    });
  });

  await regression('a week choice that times out falls back to refreshing the week on screen, and that refresh is not replaced by the stall limit: the fallback (a republished revision, then the scores, 14 s a request) completes and installs it; the ticks during it join it',async()=>{
    let T=Infinity;
    await onSlowPage({published:[pubRow(wk3(),3),pubRow(wk4(),2)],lag:(kind,r)=>r.sent<T?0:kind==='row'&&r.sent===T?Infinity:14*S},async p=>{
      await p.clock.advance(p.toNextTick()+10*S);
      p.v.pub[0]=pubRow(wk3([2,3]),4);
      const from=p.seen.length,sent=p.life.length;T=p.clock.now();
      choose(p.v,'2026-4');
      await p.clock.advance(59*S);
      assert.deepEqual(p.ticks.filter(t=>t>T).map(t=>(t-T)/S),[10,20,30,40,50]);
      assert.deepEqual(p.settled(from).map(d=>[(d.t-T)/S,d.sync]),[[57,'Updated just now']],`the choice fails at 15 s; its fallback (index 14 s, row 14 s, scores 14 s) completes at 57 s; requests: ${p.trace(sent,T)}`);
      assert.match(p.weekLine(),/^WEEK 4 UNAVAILABLE · Week 3 · revision 4 · /);
      assert.deepEqual(records(p.v),R4);
      assert.deepEqual(p.aborted(sent).map(r=>[r.kind,r.after/S]),[['row',15]],'only the chosen week’s row is abandoned, at its limit');
      assert.deepEqual(p.tally(sent),{index:1,row:2,rulings:3,score:1},'the ticks during the choice and its fallback sent nothing');
    });
  });

  await regression('a late response under long latency never overwrites a newer revision: a refresh slowed to 12 s a request is superseded by REFRESH, which installs revision 5; its own revision 4 row arriving afterwards changes nothing',async()=>{
    let T=Infinity,R=Infinity;
    await onSlowPage({lag:(kind,r)=>r.sent>=T&&r.sent<R?12*S:0,deaf:(kind,r)=>r.sent>=T&&r.sent<R},async p=>{
      await p.clock.advance(0);
      p.v.pub[0]=pubRow(wk3([2,3]),4);
      await p.clock.advance(p.toNextTick()-1);T=p.clock.now()+1;
      await p.clock.advance(1+16*S);
      assert.match(p.weekLine(),/^Week 3 · revision 3 · /,'revision 4 is still on its way');
      p.v.pub[0]=pubRow(wk3([2,4]),5);R=p.clock.now();
      click(p.v);await p.clock.advance(0);
      assert.match(p.weekLine(),/^Week 3 · revision 5 · /);
      await p.clock.advance(3*PERIOD);
      assert(p.life.some(r=>r.kind==='row'&&r.sent===T+12*S&&r.how==='answered'&&r.ended===T+24*S),'revision 4’s row did arrive, late');
      assert.match(p.weekLine(),/^Week 3 · revision 5 · /,'revision 4 arriving last changes nothing');
      assert.deepEqual(records(p.v),R5);assert.deepEqual(pickCells(p.v),['bad','bad','bad','bad']);
      assert.equal(p.sync(),'Updated just now');
    });
  });

  await regression('a late response under long latency never replaces a newer week choice: Week 4’s row, slowed to 12 s, arrives after Week 5 was chosen and installed, and changes nothing',async()=>{
    const weekFour=(kind,r)=>kind==='row'&&r.url.searchParams.get('week')==='eq.4';
    await onSlowPage({published:[pubRow(wk3(),3),pubRow(wk4(),2),pubRow(wk5(),1)],lag:(kind,r)=>weekFour(kind,r)?12*S:0,deaf:weekFour},async p=>{
      await p.clock.advance(0);
      choose(p.v,'2026-4');await p.clock.advance(5*S);
      assert.match(p.weekLine(),/^Week 3 · revision 3 · /,'Week 4 is still on its way');
      choose(p.v,'2026-5');await p.clock.advance(0);
      assert.match(p.weekLine(),/^Week 5 · revision 1 · /);
      await p.clock.advance(2*PERIOD);
      assert(p.life.some(r=>weekFour(r.kind,r)&&r.how==='answered'),'Week 4’s row did arrive, late');
      assert.match(p.weekLine(),/^Week 5 · revision 1 · /,'Week 4 arriving last changes nothing');
      assert.deepEqual(records(p.v),[['D.C.','1','0'],['DJS','0','1']]);
      assert.equal(p.v.$('weekSelect').value,'2026-5');
    });
  });

  await regression('a superseded refresh’s score request is abandoned with it at once, not left to its own time limit: a week chosen while a 12 s score request is on its way aborts that request',async()=>{
    let T=Infinity;
    await onSlowPage({published:[pubRow(wk3(),3),pubRow(wk4(),2)],lag:(kind,r)=>r.sent>=T&&r.sent<T+PERIOD&&(kind==='score'||kind==='rulings')?12*S:0},async p=>{
      await p.clock.advance(p.toNextTick()-1);T=p.clock.now()+1;
      const sent=p.life.length;
      await p.clock.advance(1+5*S);
      assert.deepEqual(p.life.slice(sent).filter(r=>r.how==='open').map(r=>r.kind).sort(),['rulings','rulings','rulings','score'],'the refresh is waiting for its scores and rulings');
      choose(p.v,'2026-4');await p.clock.advance(0);
      assert.deepEqual(p.aborted(sent).map(r=>[r.kind,r.after/S]).sort(),[['rulings',5],['rulings',5],['rulings',5],['score',5]],'the superseded score and ruling requests are abandoned at the choice');
      assert.match(p.weekLine(),/^Week 4 · revision 2 · /);
    });
  });

  await regression('Survivor taking the page during a slow Pick’em refresh: the header says PICK’EM PAUSED at once and keeps it when that refresh lands; the Pick’em timer sends nothing while Survivor has the page; coming back runs one full refresh that completes',async()=>{
    const PAUSED="PICK'EM PAUSED · refreshes on return";
    let T=Infinity;
    await onSlowPage({lag:(kind,r)=>r.sent>=T?12*S:0},async p=>{
      await p.clock.advance(p.toNextTick()-1);T=p.clock.now()+1;
      await p.clock.advance(1+5*S);
      const sent=p.life.length;
      p.v.click('survivor');
      assert.equal(p.sync(),PAUSED);
      await p.clock.advance(2*PERIOD);
      assert.equal(p.sync(),PAUSED,'the refresh that landed meanwhile keeps the pause');
      assert.deepEqual(p.tally(sent),{index:0,row:0,rulings:3,score:1},'only the refresh already on its way continues; the timer sends nothing');
      const back=p.life.length,from=p.seen.length;
      p.v.click('home');const B=p.clock.now();
      await p.clock.advance(2*12*S);
      assert.deepEqual(p.tally(back),FULL,'one full refresh');
      assert.deepEqual(p.settled(from).map(d=>[(d.t-B)/S,d.sync]),[[24,'Updated just now']]);
      assert.deepEqual(p.aborted(0),[]);
    });
  });

  await regression('hidden during a slow refresh: the refresh already on its way may finish, no timer tick sends a request while hidden, and becoming visible again runs one full refresh',async()=>{
    let T=Infinity;
    await onSlowPage({lag:(kind,r)=>r.sent>=T?12*S:0},async p=>{
      await p.clock.advance(p.toNextTick()-1);T=p.clock.now()+1;
      await p.clock.advance(1+5*S);
      p.v.setVisibility('hidden');
      const sent=p.life.length;
      await p.clock.advance(3*PERIOD);
      assert.deepEqual(p.tally(sent),{index:0,row:0,rulings:3,score:1},'only the refresh already on its way continues (its scores and rulings); hidden ticks send nothing');
      assert.equal(p.sync(),'Updated just now','the refresh on its way completed');
      const back=p.life.length;p.v.setVisibility('visible');
      await p.clock.advance(0);
      assert.deepEqual(p.tally(back),{index:1,row:0,rulings:0,score:0},'becoming visible starts one full refresh at once');
      await p.clock.advance(24*S);
      assert.deepEqual(p.tally(back),FULL);assert.equal(p.sync(),'Updated just now');
    });
  });

  await regression('becoming visible while a slow refresh is still within its time limits joins it instead of starting a second: a republished revision 30 s into its 42 s refresh still installs, nothing is abandoned',async()=>{
    let T=Infinity;
    await onSlowPage({lag:(kind,r)=>r.sent>=T?14*S:0},async p=>{
      await p.clock.advance(0);
      p.v.pub[0]=pubRow(wk3([2,3]),4);
      await p.clock.advance(p.toNextTick()-1);T=p.clock.now()+1;
      const sent=p.life.length,from=p.seen.length;
      await p.clock.advance(1+25*S);
      p.v.setVisibility('hidden');await p.clock.advance(5*S);
      const back=p.life.length;p.v.setVisibility('visible');await p.clock.advance(0);
      assert.deepEqual(p.tally(back),{index:0,row:0,rulings:0,score:0},'becoming visible 30 s in starts nothing');
      await p.clock.advance(12*S);
      assert.deepEqual(p.settled(from).map(d=>[(d.t-T)/S,d.sync]),[[42,'Updated just now']],`requests: ${p.trace(sent,T)}`);
      assert.match(p.weekLine(),/^Week 3 · revision 4 · /);assert.deepEqual(records(p.v),R4);
      assert.deepEqual(p.aborted(sent),[]);
    });
  });

  await regression('a page frozen in the background past the longest a refresh can take: becoming visible replaces the refresh it left behind, at once and only once, and the new refresh completes',async()=>{
    let T=Infinity;
    await onSlowPage({lag:(kind,r)=>r.sent>=T?12*S:0},async p=>{
      await p.clock.advance(p.toNextTick()-1);T=p.clock.now()+1;
      const sent=p.life.length,from=p.seen.length;
      await p.clock.advance(1+5*S);
      p.v.setVisibility('hidden');
      p.clock.jump(300*S);
      const V=p.clock.now();
      p.v.setVisibility('visible');
      await p.clock.advance(0);
      assert.deepEqual(p.aborted(sent).map(r=>[r.kind,(r.sent-T)/S,(r.sent+r.after-T)/S]),[['index',0,305]],'the frozen refresh is abandoned as the page becomes visible');
      assert.deepEqual(p.life.slice(sent).filter(r=>r.sent===V).map(r=>r.kind),['index'],'one new full refresh starts at once');
      await p.clock.advance(24*S);
      assert.deepEqual(p.settled(from).map(d=>[(d.t-V)/S,d.sync]),[[24,'Updated just now']],`requests: ${p.trace(sent,T)}`);
      assert.deepEqual(p.tally(sent),{index:2,row:0,rulings:3,score:1});
    });
  });

  await regression('a refresh left behind by a page frozen in the background never lets a timer tick start a new refresh while the page is still hidden, however long it has run; becoming visible does',async()=>{
    let T=Infinity;
    await onSlowPage({lag:(kind,r)=>r.sent>=T?12*S:0},async p=>{
      await p.clock.advance(p.toNextTick()-1);T=p.clock.now()+1;
      const sent=p.life.length;
      await p.clock.advance(1+5*S);
      p.v.setVisibility('hidden');
      p.clock.jump(300*S);
      await p.clock.advance(2*PERIOD);
      assert.deepEqual(p.life.slice(sent).filter(r=>r.kind==='index').map(r=>(r.sent-T)/S),[0],'unfrozen but still hidden: the timer ticks start no refresh');
      const back=p.life.length;p.v.setVisibility('visible');await p.clock.advance(0);
      assert.deepEqual(p.tally(back),{index:1,row:0,rulings:0,score:0},'becoming visible starts one full refresh');
    });
  });

  await regression('a Pick’em refresh left behind by a frozen page never lets Pick’em refresh while Survivor has the page, however long it has run',async()=>{
    let T=Infinity;
    await onSlowPage({lag:(kind,r)=>r.sent>=T?12*S:0},async p=>{
      await p.clock.advance(p.toNextTick()-1);T=p.clock.now()+1;
      const sent=p.life.length;
      await p.clock.advance(1+5*S);
      p.v.click('survivor');p.v.setVisibility('hidden');
      p.clock.jump(300*S);
      p.v.setVisibility('visible');
      await p.clock.advance(2*PERIOD);
      assert.deepEqual(p.life.slice(sent).filter(r=>r.kind==='index').map(r=>(r.sent-T)/S),[0],'Survivor has the page: Pick’em starts no refresh, on resume or on a tick');
      assert.equal(p.sync(),"PICK'EM PAUSED · refreshes on return");
    });
  });

  await regression('the stall limit is the longest a refresh can take plus a second (46 s): a refresh left behind by a page frozen until 45.9 s after it started is joined when the page becomes visible, one frozen until 46 s is replaced',async()=>{
    for(const [frozenUntil,replaced] of [[45900,false],[46000,true]]){
      let T=Infinity;
      await onSlowPage({lag:(kind,r)=>r.sent>=T?12*S:0},async p=>{
        await p.clock.advance(p.toNextTick()-1);T=p.clock.now()+1;
        const sent=p.life.length;
        await p.clock.advance(1+5*S);
        p.v.setVisibility('hidden');
        p.clock.jump(frozenUntil-5*S);
        const V=p.clock.now();
        p.v.setVisibility('visible');
        await p.clock.advance(0);
        assert.deepEqual(p.life.slice(sent).filter(r=>r.sent===V&&r.kind==='index').map(r=>r.kind),replaced?['index']:[],`frozen until ${frozenUntil/S} s: the refresh is ${replaced?'replaced':'joined'}`);
        assert.deepEqual(p.aborted(sent).map(r=>[r.kind,(r.sent+r.after-T)/S]),replaced?[['index',frozenUntil/S]]:[],`frozen until ${frozenUntil/S} s`);
      });
    }
  });

  await regression('where fetch’s own abort error reaches the race first, a score feed that runs out of time is still a timeout: FEED UNAVAILABLE at 15 s, never a silent "Updating…"',()=>abortAlgorithmsFirst(async()=>{
    let hang=false;
    await onSlowPage({lag:kind=>kind==='score'&&hang?Infinity:0},async p=>{
      await p.clock.advance(0);hang=true;
      await p.clock.advance(p.toNextTick());
      await p.clock.advance(LIMIT);
      assert.match(p.sync(),/^FEED UNAVAILABLE · last good \d+s ago$/);assert.equal(p.dot(),'var(--red)');
    });
  }));

  await regression('where fetch’s own abort error reaches the race first, a publication index that runs out of time is still a timeout: PUBLISHED DATA STALE at 15 s, and the refresh never says LIVE',()=>abortAlgorithmsFirst(async()=>{
    let hang=false;
    await onSlowPage({lag:kind=>kind==='index'&&hang?Infinity:0},async p=>{
      await p.clock.advance(0);hang=true;
      const from=p.seen.length;
      await p.clock.advance(p.toNextTick());
      await p.clock.advance(LIMIT);
      assert.match(p.weekLine(),/^PUBLISHED DATA STALE · revision 3 · /,'the publication is marked stale at its limit');
      assert.match(p.sync(),/^PUBLISHED DATA STALE · Updated just now$/,'the refresh completes with the stale state, not a clean feed');
      assert(!p.headers(from).some(([,text])=>/^Updated /.test(text)),'never presented as a clean feed');
      assert.match(p.banner(),/^PUBLISHED DATA STALE · the published week list could not be checked \(published week data timed out\)/m);
    });
  }));

  await regression('where fetch’s own abort error reaches the race first, a chosen week whose row runs out of time is still a failed choice: at 15 s the error is shown, the selector goes back and the week on screen is refreshed',()=>abortAlgorithmsFirst(async()=>{
    let T=Infinity;
    await onSlowPage({published:[pubRow(wk3(),3),pubRow(wk4(),2)],lag:(kind,r)=>kind==='row'&&r.sent>=T?Infinity:0},async p=>{
      await p.clock.advance(p.toNextTick()+4*S);
      const sent=p.life.length;T=p.clock.now();
      choose(p.v,'2026-4');
      await p.clock.advance(LIMIT);
      assert.match(p.banner(),/Unable to switch Pick.em week: 2026 Week 4 could not be loaded \(published week data timed out\)/);
      assert.match(p.weekLine(),/^WEEK 4 UNAVAILABLE · Week 3 · revision 3 · /);assert.equal(p.v.$('weekSelect').value,'2026-3');
      assert.deepEqual(p.tally(sent),{index:1,row:1,rulings:3,score:1},'the week on screen is refreshed at once');
      assert.equal(p.sync(),'Updated just now');
    });
  }));

  for(const L of [9,12,14]){
    await regression(`${L} s for every request from the very first, the anonymous token included: boot completes (the token, then the index, the row and the scores with the rules and rulings: ${4*L} s), then so do the refreshes; no read waits for the token inside its own time limit`,()=>onSlowPage({lag:()=>L*S,tokenLag:()=>L*S},async p=>{
      await p.clock.advance(4*L*S);
      assert.equal(p.sync(),'Updated just now',`boot completes at ${4*L} s`);
      assert.match(p.weekLine(),/^Week 3 · revision 3 · /);
      assert.deepEqual(p.life.map(r=>[r.kind,r.sent/S-p.life[0].sent/S]).filter(([kind])=>kind!=='rulings'),[['token',0],['index',L],['row',2*L],['score',3*L]],'one phase after another, the token first');
      const from=p.seen.length,sent=p.life.length;
      await p.clock.advance(12*PERIOD);
      const done=p.settled(from);
      assert(done.length>=2,`completed refreshes after boot: ${done.length}, want at least 2`);
      for(const d of done)assert.equal(d.sync,'Updated just now');
      assert.deepEqual(p.aborted(0),[],'nothing is abandoned, at boot or after');
      assert.equal(p.life.slice(sent).filter(r=>r.kind==='token').length,0,'the token is not fetched again');
    }));
  }

  assert.equal(failures.length,0,`HDC-15 Pick'em slow-network regressions failed (${failures.length}):\n  ${failures.join('\n  ')}`);
}

console.log('weekly HDC-15 slow-network regressions passed: slow refreshes complete, hung feeds fail at their limits, no refresh is replaced within its bounded lifetime');

// Shareable cards. share-ui.js asks the page for the Pick'em standings with a poolcenter:share event, and weekly-app.js answers
// at once with what render() shows and the state behind it. The card made from that answer (share-card.js) claims the
// header's state (a slate whose games are all final is FINAL), and a shared link boots the same week in the Standings view.
{
  const {buildCard,FRESH_SECONDS}=await import('./share-card.js');
  const failures=[];
  const regression=async(name,check)=>{try{await check()}catch(error){failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
  const ask=(v,contest='pickem')=>{const detail={contest,snapshot:null};v.doc.dispatchEvent({type:'poolcenter:share',detail});return detail.snapshot};
  const card=v=>buildCard('pickem',ask(v),{now:Date.now(),href:'https://example.test/nfl-pool/?view=standings'});
  const header=v=>v.$('sync').textContent.split(' · ')[0];
  const table=v=>[...v.$('standings').innerHTML.matchAll(/<td>(\d+)<\/td><td class="entry">([^<]+)<\/td><td class="c"><span class="standing-overall">([^<]+)<\/span>.*?<\/td><td class="c w">(\d+)<\/td><td class="c l">(\d+)<\/td><td class="c">(\d+)<\/td>/g)]
    .map(m=>({groupRank:Number(m[1]),name:m[2],overall:m[3],w:Number(m[4]),l:Number(m[5]),left:Number(m[6])}));
  const fieldWeek={schemaVersion:1,season:2026,week:3,tiebreakGameIndex:0,fullFieldReady:true,fullFieldValidationVersion:3,competitionSize:4,fullFieldEntryCount:2,
    games:[{away:'DEN',home:'KC',awayNumber:1,homeNumber:2,date:'2026-09-27'},{away:'MIA',home:'BUF',awayNumber:3,homeNumber:4,date:'2026-09-27'}],
    participants:[{id:'dc',displayName:'D.C.',pickNumbers:[1,3],tiebreak:41},{id:'djs',displayName:'DJS',pickNumbers:[2,4],tiebreak:44}],
    fieldEntries:[{id:'field-001',pickNumbers:[0,0],tiebreak:42},{id:'field-002',pickNumbers:[1,4],tiebreak:null}]};
  const fieldScores={events:[game(),game({away:'MIA',home:'BUF',awayScore:'10',homeScore:'20'})]};
  const twoWeeks=()=>[{season:2026,week:3,status:'locked',revision:1,config:structuredClone(config)},{season:2026,week:4,status:'locked',revision:2,config:{...structuredClone(config),week:4}}];

  await regression('the snapshot is the standings render() shows: the same rows in the same order, records, group ranks and game counts',async()=>{
    const v=await view(),s=ask(v);
    assert.equal(s.ready,true);
    assert.deepEqual([s.contest,s.season,s.week,s.revision,s.fieldSize],['pickem',2026,3,1,null]);
    assert.deepEqual(s.games,{total:1,final:1,void:0,live:0,remaining:0});
    assert.deepEqual(table(v),s.entries.map(e=>({groupRank:e.groupRank,name:e.name,overall:'—',w:e.w,l:e.l,left:e.left})));
    assert.deepEqual(s.entries.map(e=>[e.name,e.w,e.l,e.leader,e.field]),[['D.C.',1,0,true,null],['DJS',0,1,false,null]]);
    assert.deepEqual([s.feed.failed,s.feed.incomplete,s.feed.review,s.hold,s.rulingsStale,s.publishedStale],[false,false,false,false,false,false]);
    assert.equal(header(v),'Updated just now');
    assert.equal(card(v).status.label,'FINAL','the one game is final: the header says only that the feed is fresh, the card FINAL');
  });
  await regression('full-field ranks are the ones the standings show, and no field entry, pick or id leaves the page',async()=>{
    const v=await view({weekConfig:fieldWeek,initialScorePayload:fieldScores}),s=ask(v);
    assert.equal(s.fieldSize,4);
    assert.deepEqual(table(v).map(r=>r.overall),s.entries.map(e=>e.field.label));
    assert.deepEqual(s.entries.map(e=>[e.name,e.w,e.l,e.groupRank,e.field.label,e.tiebreakDelta]),[['D.C.',1,1,1,'#2',0],['DJS',1,1,2,'#3',3]],'the final tiebreak orders the two 1–1 entries');
    assert(!/field-00|pickNumbers|"picks"|"id"|"mnf"/.test(JSON.stringify(s)),'the snapshot carries no field entry, pick or id');
    const c=card(v);assert.equal(c.ok,true);assert.deepEqual(c.rows.map(r=>[r.overall,r.overallOf,r.tiebreak]),[['#2','of 4','Tiebreak Δ 0'],['#3','of 4','Tiebreak Δ 3']]);
  });
  await regression('nothing is shared before the week on screen has scores from the feed',async()=>{
    let release;
    const v=await view({bootHooks:{score:()=>new Promise(resolve=>{release=resolve})}});
    assert.deepEqual(ask(v),{ready:false,reason:'Scores for this week are still loading.'});
    v.hooks.score=undefined;release({ok:true,status:200,json:async()=>structuredClone({events:[game()]})});await flush();
    assert.equal(ask(v).ready,true);
  });
  await regression('a failed refresh keeps the last good scores, and the card says FEED UNAVAILABLE as the header does',async()=>{
    const v=await view(),before=ask(v);
    v.setFailure(true);await v.refresh();
    const s=ask(v);
    assert.match(v.$('sync').textContent,/^FEED UNAVAILABLE/);
    assert.deepEqual([s.ready,s.feed.failed,s.feed.fetchedAt],[true,true,before.feed.fetchedAt]);
    assert.deepEqual(s.entries,before.entries);
    assert.equal(card(v).status.label,'FEED UNAVAILABLE');
    v.setFailure(false);await v.refresh();
    assert.equal(ask(v).feed.failed,false);assert.equal(card(v).status.label,'FINAL');
  });
  await regression('ON HOLD and PUBLISHED DATA STALE reach the card as the header shows them',async()=>{
    // The page logs the refused rules and rulings with console.warn; keep that expected warning out of the test output.
    const warn=console.warn;console.warn=()=>{};
    let held;try{held=await view({store:pickemStore({nfl_contests:503})})}finally{console.warn=warn}
    assert.equal(header(held),'ON HOLD');assert.equal(ask(held).hold,true);assert.equal(card(held).status.label,'ON HOLD');
    assert.deepEqual(ask(held).games,{total:1,final:0,void:0,live:0,remaining:1},'nothing is graded while the rulings are on hold');
    const v=await view();
    v.hooks.index=()=>({ok:false,status:503,json:async()=>({})});await v.refresh();
    assert.equal(header(v),'PUBLISHED DATA STALE');assert.equal(ask(v).publishedStale,true);
    assert.equal(card(v).status.label,'PUBLISHED DATA STALE','a stale publication is never FINAL or LIVE');
  });
  await regression('while another week loads, and until it has its own scores, nothing is shared; then the card is that week',async()=>{
    const v=await view({published:twoWeeks(),search:'?view=standings&season=2026&week=3'});
    assert.equal(ask(v).week,3);
    let releaseRow,releaseScore;
    v.hooks.row=u=>new Promise(resolve=>{releaseRow=()=>resolve(publicationApi(v.pub,u))});
    const select=v.$('weekSelect');select.value='2026-4';for(const fn of select.listeners.change||[])fn();await flush();
    assert.deepEqual(ask(v),{ready:false,reason:'Another week is loading. Share again once it is on screen.'});
    v.hooks.row=undefined;v.hooks.score=()=>new Promise(resolve=>{releaseScore=resolve});
    releaseRow();await flush();
    assert.match(v.$('weekLine').textContent,/^Week 4 · revision 2 · /);
    assert.deepEqual(ask(v),{ready:false,reason:'Scores for this week are still loading.'},'week 4 is on screen but its scores have not arrived: week 3 scores are never shared with it');
    v.hooks.score=undefined;releaseScore({ok:true,status:200,json:async()=>structuredClone({events:[game({week:4})]})});await flush();
    const s=ask(v);assert.deepEqual([s.ready,s.week,s.revision],[true,4,2]);
  });
  await regression("a shared link boots the same published week in the Standings view, even with a later week published",async()=>{
    const v=await view({published:twoWeeks(),search:'?view=standings&season=2026&week=3'});
    assert.equal(v.doc.body.dataset.view,'standings');assert.match(v.$('weekLine').textContent,/^Week 3 · revision 1 · /);
    const link=new URL(card(v).link);
    assert.deepEqual([link.pathname,link.searchParams.get('view'),link.searchParams.get('season'),link.searchParams.get('week')],['/nfl-pool/','standings','2026','3']);
    const opened=await view({published:twoWeeks(),search:link.search});
    assert.equal(opened.doc.body.dataset.view,'standings');assert.match(opened.$('weekLine').textContent,/^Week 3 · revision 1 · /);
    assert.equal(ask(opened).week,3);
  });
  await regression('a page that has not refreshed for longer than the freshness limit shares DELAYED, never LIVE or FINAL',async()=>{
    const v=await view(),later=Date.now()+(FRESH_SECONDS+5)*1000;
    const late=buildCard('pickem',ask(v),{now:later,href:'https://example.test/nfl-pool/?view=standings'});
    assert.equal(late.status.label,'DELAYED');assert.match(late.status.detail,/^Scores as of /);
  });
  await regression('weekly-app.js answers only a Pick’em share request',async()=>{
    const v=await view();
    assert.equal(ask(v,'survivor'),null);assert.equal(ask(v,'games'),null);
  });

  assert.equal(failures.length,0,`share-card Pick'em regressions failed (${failures.length}):\n  ${failures.join('\n  ')}`);
}

console.log('weekly share-card regressions passed: the share snapshot is the rendered standings, never before its own scores, never across a week switch, with the header state, and shared links boot the same week');

// Home dashboard (home-dashboard.js). Every change of view is announced (poolcenter:viewchange, with the view and the one
// before) while Pick'em itself still refreshes only when it takes the page back from Survivor (HDC-15); each refresh, a failed
// one, a publication found stale or verified again, a chosen week installed and a boot failure announce poolcenter:update for
// Pick'em, carrying no data; and the share snapshot also carries the group race render() computed and the game Game Watch
// leads with, public values only, so the dashboard's summaries are the page's own numbers.
{
  const failures=[];
  const regression=async(name,check)=>{try{await check()}catch(error){failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
  const ask=v=>{const detail={contest:'pickem',snapshot:null};v.doc.dispatchEvent({type:'poolcenter:share',detail});return detail.snapshot};
  const tally=(v,from=0)=>{const t={token:0,index:0,row:0,rulings:0,score:0};for(const c of v.calls.slice(from))t[c.kind]++;return t};
  const NONE={token:0,index:0,row:0,rulings:0,score:0},FULL={token:0,index:1,row:0,rulings:3,score:1};
  const twoWeeks=()=>[{season:2026,week:3,status:'locked',revision:1,config:structuredClone(config)},{season:2026,week:4,status:'locked',revision:2,config:{...structuredClone(config),week:4}}];
  const quiet=async fn=>{const error=console.error,warn=console.warn;console.error=()=>{};console.warn=()=>{};try{return await fn()}finally{console.error=error;console.warn=warn}};

  await regression('every change of view is announced with the view and the one before, never the same view again; Pick’em refreshes only when it takes the page back from Survivor',async()=>{
    const v=await view();v.doc.visibilityState='visible';
    const seen=[];v.doc.addEventListener('poolcenter:viewchange',e=>seen.push([e.detail.previous,e.detail.view]));
    let from=v.calls.length;v.click('standings');v.click('standings');v.click('games');v.click('home');await flush();
    assert.deepEqual(seen,[['home','standings'],['standings','games'],['games','home']]);
    assert.deepEqual(tally(v,from),NONE,'no Pick’em refresh between Pick’em views');
    seen.length=0;from=v.calls.length;v.click('survivor');await flush();
    assert.deepEqual(seen,[['home','survivor']]);assert.deepEqual(tally(v,from),NONE,'entering Survivor is Survivor’s refresh, not Pick’em’s');
    assert.equal(v.$('sync').textContent,"PICK'EM PAUSED · refreshes on return");
    seen.length=0;from=v.calls.length;v.click('picks');await flush();
    assert.deepEqual(seen,[['survivor','picks']]);assert.deepEqual(tally(v,from),FULL,'leaving Survivor: one full Pick’em refresh');
    assert.match(v.$('sync').textContent,/^Updated /);
  });
  await regression('each refresh, a failed refresh, a publication found stale or verified again, a chosen week installed and a boot failure announce poolcenter:update for Pick’em, carrying no data',async()=>{
    const v=await view({published:twoWeeks(),search:'?view=home&season=2026&week=3'});
    const seen=[];v.doc.addEventListener('poolcenter:update',e=>seen.push(e.detail));
    await v.refresh();
    assert(seen.length>=1,'a refresh announces');assert(seen.every(d=>JSON.stringify(d)==='{"contest":"pickem"}'),`the contest only: ${JSON.stringify(seen)}`);
    let n=seen.length;v.setFailure(true);await v.refresh();
    assert(seen.length>n,'a failed refresh announces');assert.equal(ask(v).feed.failed,true);assert.match(v.$('sync').textContent,/^FEED UNAVAILABLE/);
    n=seen.length;v.setFailure(false);v.hooks.index=()=>({ok:false,status:503,json:async()=>({})});await quiet(()=>v.refresh());
    assert(seen.length>n,'a stale publication announces');assert.equal(ask(v).publishedStale,true);
    n=seen.length;v.hooks.index=undefined;await v.refresh();
    assert(seen.length>n,'verified again announces');assert.equal(ask(v).publishedStale,false);
    n=seen.length;const select=v.$('weekSelect');select.value='2026-4';for(const fn of select.listeners.change||[])fn();await flush();
    assert(seen.length>n,'a chosen week announces');assert.deepEqual([ask(v).week,ask(v).revision],[4,2]);
    let release;
    const failing=await view({published:[],bootHooks:{index:()=>new Promise(resolve=>{release=resolve})}});
    const events=[];failing.doc.addEventListener('poolcenter:update',e=>events.push(e.detail.contest));
    await quiet(async()=>{release({ok:true,status:200,json:async()=>[]});await flush()});
    assert.deepEqual(events,['pickem'],'a boot failure announces');
    assert.equal(failing.$('sync').textContent,'CONFIG UNAVAILABLE');
    assert.deepEqual(ask(failing),{ready:false,reason:"Pick'em standings have not loaded yet."});
  });
  await regression('the share snapshot carries the group race render() shows (each tracked entry’s status and note, as the Group Scenarios rows read) and the game Game Watch leads with, public values only',async()=>{
    const v=await view(),s=ask(v);
    assert.deepEqual(s.race,{outcomes:1,racePaths:1,items:[{name:'D.C.',status:'WINNER',note:'Pool winner'},{name:'DJS',status:'OUT',note:'Slate complete'}]});
    for(const x of s.race.items)assert(v.$('raceList').innerHTML.includes(`<div class="race-name">${x.name}</div><div class="race-sub">${x.note}</div></div><span class="status-pill ${x.status.toLowerCase()}">${x.status}</span>`),`${x.name} reads the same in Group Scenarios`);
    assert.deepEqual(s.spotlight,{away:'DEN',home:'KC',status:'FINAL',live:false,final:true,awayScore:24,homeScore:17});
    assert.match(v.$('homeGamePreview').innerHTML,/^<div class="game final">/);
    const kickoff=game({awayScore:'0',homeScore:'0'});kickoff.status={type:{state:'pre',completed:false,shortDetail:'Sun 4:25 PM'}};
    v.setPayload({events:[kickoff]});await v.refresh();
    const pre=ask(v);
    assert.deepEqual(pre.spotlight,{away:'DEN',home:'KC',status:'Sun 4:25 PM',live:false,final:false,awayScore:null,homeScore:null},'before kickoff: no scores');
    assert.deepEqual(pre.race.items.map(x=>[x.name,x.status,x.note]),[['D.C.','ALIVE','Ceiling 1 wins'],['DJS','ALIVE','Ceiling 1 wins']]);
    assert.deepEqual([pre.race.outcomes,pre.race.racePaths],[3,3]);
    const live=game({awayScore:'3',homeScore:'7'});live.status={type:{state:'in',completed:false,shortDetail:'2nd 5:12'}};
    v.setPayload({events:[live]});await v.refresh();
    assert.deepEqual(ask(v).spotlight,{away:'DEN',home:'KC',status:'2nd 5:12',live:true,final:false,awayScore:3,homeScore:7},'a live game leads with its score');
    assert.match(v.$('homeGamePreview').innerHTML,/^<div class="game live">/);
    assert(!/"picks"|pickNumbers|"id"|"mnf"|field-/.test(JSON.stringify(ask(v))),'public values only');
    let release;
    const loading=await view({bootHooks:{score:()=>new Promise(resolve=>{release=resolve})}});
    assert.deepEqual(ask(loading),{ready:false,reason:'Scores for this week are still loading.'},'nothing, not even the race, before the week has scores');
    loading.hooks.score=undefined;release({ok:true,status:200,json:async()=>structuredClone({events:[game()]})});await flush();
    assert.equal(ask(loading).race.items.length,2);
  });
  await regression('the snapshot a Pick’em view other than Home answers is the same snapshot: the dashboard reads nothing the page does not show',async()=>{
    const v=await view();const home=ask(v);
    v.click('standings');await flush();
    const standings=ask(v);
    assert.deepEqual(standings,{...home,feed:standings.feed},'the same rows, race and spotlight');
  });

  assert.equal(failures.length,0,`Home dashboard Pick'em regressions failed (${failures.length}):\n  ${failures.join('\n  ')}`);
}

console.log('weekly Home dashboard regressions passed: every view change announced, Pick’em refresh ownership unchanged, update announcements, and the race and spotlight in the snapshot');

// ---- V1.3 mobile UX regressions (the snapshots Picks, screen-picks.js, and the Rules and rulings screen read): the Picks snapshot and the Rules & rulings model the page answers with
// (poolcenter:picks and poolcenter:rules). Every grade, status, score and share in the snapshot is the comparison table's own.
{
  const failures=[];
  const regression=async(name,check)=>{try{await check()}catch(error){failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
  const picks=v=>{const detail={contest:'pickem',snapshot:null};v.doc.dispatchEvent({type:'poolcenter:picks',detail});return detail.snapshot};
  const rulesOf=v=>{const detail={contest:'pickem',snapshot:null};v.doc.dispatchEvent({type:'poolcenter:rules',detail});return detail.snapshot};
  const cells=v=>[...v.$('pickBody').innerHTML.matchAll(/<td class="c ([a-z]+)">/g)].map(m=>m[1]);
  const CELL={correct:'ok',incorrect:'bad',tie:'bad',pending:'pending',void:'void',hold:'hold'};
  const cfg=(o={})=>({schemaVersion:1,season:2026,week:3,tiebreakGameIndex:3,
    games:[{away:'DEN',home:'KC',awayNumber:1,homeNumber:2,date:'2026-09-24'},{away:'MIA',home:'BUF',awayNumber:3,homeNumber:4,date:'2026-09-27'},{away:'NYJ',home:'NE',awayNumber:5,homeNumber:6,date:'2026-09-27'},{away:'WAS',home:'PHI',awayNumber:7,homeNumber:8,date:'2026-09-27'}],
    participants:[{id:'dc',displayName:'D.C.',pickNumbers:[1,4,5,8],tiebreak:41},{id:'jc',displayName:'JC',pickNumbers:[2,3,6,7],tiebreak:45},{id:'djs',displayName:'DJS',pickNumbers:[1,3,5,7],tiebreak:44},{id:'thaddeus',displayName:'Thaddeus',pickNumbers:[null,null,null,null],tiebreak:null}],...o});
  const at=(event,date)=>({...event,date});
  const live=(o,detail)=>({...game(o),status:{type:{state:'in',completed:false,shortDetail:detail}}});
  const scheduled=(o,detail)=>({...game({...o,awayScore:'0',homeScore:'0'}),status:{type:{state:'pre',completed:false,shortDetail:detail}}});
  const canceled=(away,home,id)=>({id,season:{year:2026,type:2},week:{number:3},status:{type:{state:'post',completed:false,name:'STATUS_CANCELED',shortDetail:'Canceled'}},competitions:[{status:{type:{state:'post',completed:false,name:'STATUS_CANCELED'}},competitors:[{homeAway:'away',team:{abbreviation:away},score:'0'},{homeAway:'home',team:{abbreviation:home},score:'0'}]}]});
  const slate=()=>[at(game({away:'DEN',home:'KC',awayScore:'24',homeScore:'17'}),'2026-09-25T00:15Z'),at(game({away:'MIA',home:'BUF',awayScore:'20',homeScore:'20'}),'2026-09-27T17:00Z'),at(live({away:'NYJ',home:'NE',awayScore:'10',homeScore:'7'},'3rd 7:41'),'2026-09-27T17:00Z'),at(scheduled({away:'WAS',home:'PHI'},'Sun 4:25 PM'),'2026-09-27T20:25Z')];
  const canceledSlate=()=>{const s=slate();s[1]=at(canceled('MIA','BUF','401437947'),'2026-09-27T17:00Z');return s};
  const voidRow=(o={})=>({ruling_id:1,contest_id:PK_CONTEST,contest_type:'pickem',week:3,away_team:'MIA',home_team:'BUF',policy_revision:1,chain_seq:1,parent_ruling_id:null,consequence:'void',incident_status:'STATUS_CANCELED',event_id:'401437947',evidence_source:'espn-scoreboard',public_note:'League canceled the game; voided for this contest.',created_at:'2026-10-08T12:00:00+00:00',...PRIVATE,...o});
  await regression('the Picks snapshot is exactly what the table shows: every game in published order with its teams, kickoff, date, status, verified scores and every tracked entry’s pick graded as the table grades it; a no-submission entry is NO PICK; a tie is one loss; public values only',async()=>{
    const v=await view({weekConfig:cfg(),initialScorePayload:{events:slate()},search:'?view=picks'});
    const s=picks(v);
    assert.equal(s.ready,true);assert.deepEqual([s.contest,s.season,s.week,s.revision,s.fieldSize,s.tiebreakIndex],['pickem',2026,3,1,null,3]);
    assert.deepEqual(s.entrants,[{name:'D.C.',noSubmission:false,guess:41},{name:'JC',noSubmission:false,guess:45},{name:'DJS',noSubmission:false,guess:44},{name:'Thaddeus',noSubmission:true,guess:null}],'with the published guess of each, which a week without full-pool picks has nowhere else');
    assert.deepEqual(s.games.map(g=>[g.index,g.away.code,g.home.code,g.kickoff,g.date,g.kind,g.status,g.detail,g.awayScore,g.homeScore,g.winner,g.tiebreak]),[
      [0,'DEN','KC','2026-09-25T00:15Z','2026-09-24','final','FINAL','Final',24,17,'DEN',false],
      [1,'MIA','BUF','2026-09-27T17:00Z','2026-09-27','tie','FINAL TIE','Final',20,20,null,false],
      [2,'NYJ','NE','2026-09-27T17:00Z','2026-09-27','live','3rd 7:41','3rd 7:41',10,7,null,false],
      [3,'WAS','PHI','2026-09-27T20:25Z','2026-09-27','upcoming','Sun 4:25 PM','Sun 4:25 PM',null,null,null,true]]);
    assert.deepEqual(s.games[0].away,{code:'DEN',color:'#FB4F14',logo:'https://a.espncdn.com/i/teamlogos/nfl/500/den.png'});
    assert.deepEqual(s.games[0].picks,[{name:'D.C.',team:'DEN',result:'correct'},{name:'JC',team:'KC',result:'incorrect'},{name:'DJS',team:'DEN',result:'correct'},{name:'Thaddeus',team:null,result:'incorrect'}]);
    assert.deepEqual(s.games[1].picks.map(p=>p.result),['tie','tie','tie','tie'],'an NFL tie is one loss for every pick, NO PICK included');
    assert.deepEqual(s.games[2].picks.map(p=>p.result),['pending','pending','pending','pending']);
    assert.deepEqual(s.games.map(g=>[g.void,g.hold,g.underReview,g.issue,g.ownership,g.note]),Array(4).fill([false,null,null,null,null,null]));
    // The table's cells, row by row, are the snapshot's grades: nothing is graded twice.
    assert.deepEqual(cells(v),s.entrants.flatMap((_,pi)=>s.games.map(g=>CELL[g.picks[pi].result])));
    assert.deepEqual(cells(v),['ok','bad','pending','pending','bad','bad','pending','pending','ok','bad','pending','pending','bad','bad','pending','pending']);
    assert(!/pickNumbers|"id":|field-|"mnf"/.test(JSON.stringify(s)),'public values only');
    const other={contest:'survivor',snapshot:null};v.doc.dispatchEvent({type:'poolcenter:picks',detail:other});assert.equal(other.snapshot,null,'Survivor is not answered here');
  });
  await regression('a kickoff is the verified event’s own timestamp, kept when a later feed omits or garbles it and moved with a rescheduled game; a feed warning on a game rides on its card; nothing is graded from the kickoff',async()=>{
    const v=await view({weekConfig:cfg(),initialScorePayload:{events:slate()},search:'?view=picks'});
    const kickoffs=['2026-09-25T00:15Z','2026-09-27T17:00Z','2026-09-27T17:00Z','2026-09-27T20:25Z'];
    v.setPayload({events:slate().map(e=>{const {date,...rest}=e;return rest})});await v.refresh();
    assert.deepEqual(picks(v).games.map(g=>g.kickoff),kickoffs,'kept without a date');
    v.setPayload({events:slate().map(e=>({...e,date:'not a time'}))});await v.refresh();
    assert.deepEqual(picks(v).games.map(g=>g.kickoff),kickoffs,'an unreadable time is ignored');
    const moved=slate();moved[3]=at(scheduled({away:'WAS',home:'PHI'},'Mon 7:00 PM'),'2026-09-28T23:00Z');
    v.setPayload({events:moved});await v.refresh();
    assert.equal(picks(v).games[3].kickoff,'2026-09-28T23:00Z','a rescheduled game moves with the feed');
    const contradictory=slate();contradictory[2]={...game({away:'NYJ',home:'NE',awayScore:'27',homeScore:'24'}),date:'2026-09-27T17:00Z',status:{type:{state:'in',completed:true,shortDetail:'Final'}}};
    v.setPayload({events:contradictory});await v.refresh();
    const s=picks(v);
    assert.deepEqual([s.games[2].kind,s.games[2].awayScore,s.games[2].homeScore],['live',10,7],'the contradictory final is not graded: the last verified live fact stands');
    assert.equal(s.games[2].issue,'NYJ-NE: final with contradictory status ignored');
    assert.match(v.warning(),/NYJ-NE: final with contradictory status ignored/,'the same warning the page reports');
    assert.deepEqual(s.games.map(g=>g.issue!==null),[false,false,true,false]);
  });
  await regression('VOID, HOLD and UNDER REVIEW are the table’s own ruling states: a void game scores nothing and carries no feed warning, a held game is not graded and says why, a void the feed now contradicts stays applied and is under review',async()=>{
    const v=await view({weekConfig:cfg(),initialScorePayload:{events:canceledSlate()},store:pickemStore({nfl_incident_rulings:[voidRow()]}),search:'?view=picks'});
    let g=picks(v).games[1];
    assert.deepEqual([g.kind,g.status,g.note,g.void,g.hold,g.underReview,g.issue,g.awayScore,g.homeScore],['void','VOID · Commissioner ruling','Commissioner ruling',true,null,null,null,null,null]);
    assert.deepEqual(g.picks.map(p=>p.result),['void','void','void','void']);
    assert.deepEqual(cells(v).filter((_,i)=>i%4===1),['void','void','void','void'],'the table shows VOID in the same column');
    v.setPayload({events:slate().map((e,i)=>i===1?{...game({away:'MIA',home:'BUF',id:'401437947',awayScore:'20',homeScore:'17'}),date:'2026-09-27T17:00Z'}:e)});await v.refresh();
    g=picks(v).games[1];
    assert.deepEqual([g.kind,g.status,g.note,g.awayScore,g.homeScore,g.winner],['void','VOID · Commissioner ruling · UNDER REVIEW','Commissioner ruling · UNDER REVIEW',20,17,null],'still void, never graded; the NFL scores are shown as the Games grid shows them');
    assert.match(g.underReview,/the feed now reports a completed final/);
    assert.deepEqual(g.picks.map(p=>p.result),['void','void','void','void']);
    const held=await view({weekConfig:cfg(),initialScorePayload:{events:canceledSlate()},store:pickemStore({nfl_incident_rulings:[voidRow(),voidRow({ruling_id:2,chain_seq:2,parent_ruling_id:42})]}),search:'?view=picks'});
    g=picks(held).games[1];
    assert.deepEqual([g.kind,g.status,g.note,g.void],['hold','HOLD · Ruling information unusable','Ruling information unusable',false]);
    assert.match(g.hold,/chain position 2 names a predecessor that does not exist/);
    assert.match(g.issue,/^MIA-BUF: game halted \(STATUS_CANCELED\), not graded/,'the halted-game warning stays while no ruling applies');
    assert.deepEqual(g.picks.map(p=>p.result),['hold','hold','hold','hold']);
    assert.deepEqual(cells(held).filter((_,i)=>i%4===1),['hold','hold','hold','hold']);
  });
  await regression('full-field ownership is the table header’s own share of valid field picks, present only when the field is published, and no field entry reaches the snapshot',async()=>{
    const field=cfg({fullFieldReady:true,competitionSize:7,fieldEntries:[{id:'f1',pickNumbers:[1,4,5,8],tiebreak:40},{id:'f2',pickNumbers:[2,4,6,8],tiebreak:50},{id:'f3',pickNumbers:[1,3,5,7],tiebreak:30}]});
    const v=await view({weekConfig:field,initialScorePayload:{events:slate()},search:'?view=picks'});
    const s=picks(v);
    assert.equal(s.fieldSize,7);
    assert.deepEqual(s.games[0].ownership,{away:{pct:67,count:4,total:6},home:{pct:33,count:2,total:6}},'DEN: 4 of the 6 valid picks (Thaddeus has none)');
    assert.deepEqual(s.games[1].ownership,{away:{pct:50,count:3,total:6},home:{pct:50,count:3,total:6}},'MIA: JC, DJS and one field entry; BUF: D.C. and two field entries');
    assert.match(v.$('pickHead').innerHTML,/DEN<\/span><span class="matchup-slash">\/<\/span><span class="matchup-team">[^<]*<span class="badge tiny"[\s\S]*?KC<\/span><div class="matchup-ownership"><span>67%<\/span><span>33%<\/span><\/div>/,'the same numbers the table header shows');
    assert(!/"f1"|"f2"|"f3"|pickNumbers/.test(JSON.stringify(s)),'no field entry reaches the snapshot');
  });
  await regression('nothing is answered before a week is on screen or while a chosen week loads; a switched week answers its own games and names',async()=>{
    const week4=cfg({week:4,tiebreakGameIndex:0,games:[{away:'GB',home:'MIN',awayNumber:1,homeNumber:2,date:'2026-10-04'}],participants:cfg().participants.map(p=>({...p,pickNumbers:p.pickNumbers[0]===null?[null]:[p.pickNumbers[0]===1?1:2]}))});
    const published=[{season:2026,week:3,status:'locked',revision:1,config:cfg()},{season:2026,week:4,status:'locked',revision:1,config:week4}];
    let release;
    const loading=await view({published,search:'?view=picks&season=2026&week=3',bootHooks:{row:()=>new Promise(resolve=>{release=resolve})}});
    assert.deepEqual(picks(loading),{ready:false,reason:"Pick'em picks have not loaded yet."});
    assert.deepEqual(rulesOf(loading),{ready:false,reason:'Loading contest rules and rulings…'});
    loading.hooks.row=undefined;release({ok:true,status:200,json:async()=>[published[0]]});await flush();
    assert.equal(picks(loading).ready,true);
    const v=await view({published,initialScorePayload:{events:slate()},search:'?view=picks&season=2026&week=3'});
    assert.equal(picks(v).week,3);
    v.hooks.row=()=>new Promise(()=>{});
    const select=v.$('weekSelect');select.value='2026-4';for(const fn of select.listeners.change||[])fn();await flush();
    assert.deepEqual(picks(v),{ready:false,reason:'Another week is loading. The picks follow once it is on screen.'});
    assert.deepEqual(rulesOf(v),{ready:false,reason:'Another week is loading. The rules and rulings follow once it is on screen.'});
    v.hooks.row=undefined;v.setPayload({events:[at(game({week:4,away:'GB',home:'MIN',awayScore:'3',homeScore:'30'}),'2026-10-04T17:00Z')]});
    select.value='2026-4';for(const fn of select.listeners.change||[])fn();await flush();
    const s=picks(v);
    assert.deepEqual([s.ready,s.week,s.games.length,s.games[0].away.code,s.games[0].kickoff,s.games[0].kind,s.games[0].winner],[true,4,1,'GB','2026-10-04T17:00Z','final','MIN']);
    assert.deepEqual(s.games[0].picks.map(p=>[p.name,p.team,p.result]),[['D.C.','GB','incorrect'],['JC','MIN','correct'],['DJS','GB','incorrect'],['Thaddeus',null,'incorrect']]);
  });
  await regression('the Rules & rulings model the card is rendered from is answered to poolcenter:rules: ready with the contest’s policy and this week’s rulings, stale when a refresh fails, ON HOLD when the store cannot be read, inactive before 2026',async()=>{
    const v=await view({weekConfig:cfg(),initialScorePayload:{events:canceledSlate()},store:pickemStore({nfl_incident_rulings:[voidRow()]}),search:'?view=games'});
    let r=rulesOf(v);
    assert.deepEqual([r.ready,r.contest,r.week,r.model.state,r.model.contestType,r.model.contestName,r.model.policy.name,r.model.policy.revision,r.model.stale],[true,'pickem',3,'ready',"Pick'em contest","Pool Center 2026 Pick'em",'Void',1,null]);
    assert.deepEqual(r.model.incidents.map(x=>[x.week,x.matchup,x.status]),[[3,'MIA @ BUF','APPLIED']]);
    assert(v.$('pickemRules').innerHTML.includes('Pool Center 2026 Pick&#39;em')&&v.$('pickemRules').innerHTML.includes('>APPLIED<'),'the card is rendered from the same model');
    v.store.nfl_incident_rulings=503;await v.refresh();
    r=rulesOf(v);
    assert.equal(r.model.state,'ready');assert.match(r.model.stale,/could not be refreshed/);assert.deepEqual(r.model.incidents.map(x=>x.status),['APPLIED'],'the rulings last verified still apply, marked stale');
    const held=await view({weekConfig:cfg(),initialScorePayload:{events:slate()},store:pickemStore({nfl_incident_rulings:503}),search:'?view=games'});
    assert.deepEqual([rulesOf(held).model.state,rulesOf(held).model.heading],['hold','ON HOLD · Ruling data unavailable']);
    const old=await view({weekConfig:cfg({season:2025}),initialScorePayload:{events:slate().map(e=>({...e,season:{year:2025,type:2}}))},published:[{season:2025,week:3,status:'locked',revision:1,config:cfg({season:2025})}],search:'?view=games'});
    assert.equal(rulesOf(old).model.state,'inactive');
    const other={contest:'survivor',snapshot:null};v.doc.dispatchEvent({type:'poolcenter:rules',detail:other});assert.equal(other.snapshot,null,'Survivor is not answered here');
  });

  assert.equal(failures.length,0,`V1.3 mobile UX Pick'em regressions failed (${failures.length}):\n  ${failures.join('\n  ')}`);
}

console.log('weekly V1.3 mobile UX regressions passed: the Picks snapshot is the table’s own grading, kickoffs ride with verified events, VOID/HOLD/UNDER REVIEW and ownership agree with the page, nothing is answered while a week loads, and the rules model is the card’s own');


// Week 9 full-field acceptance regression: 35 entrants had already scored 13 on Sunday.
// D.C. / DJS could reach only 12, JC only 11, and a no-submission entry cannot win.
{
  const pairs=[
    ['CIN','ATL'],['DEN','CAR'],['DAL','IND'],['NYJ','KC'],
    ['DET','MIA'],['CLE','NO'],['NYG','PHI'],['LAR','WAS'],
    ['HOU','LAC'],['LV','SF'],['GB','NE'],['ARI','SEA'],
    ['TB','CHI'],['BUF','MIN']
  ];
  const winners=[1,3,5,8,9,12,13,15,17,20,21,24,26,27];
  const games=pairs.map(([away,home],i)=>({away,home,awayNumber:2*i+1,homeNumber:2*i+2,date:i===13?'2026-11-09':'2026-11-08'}));
  const tracked=[
    {id:'dc',displayName:'D.C.',pickNumbers:[1,4,5,8,9,12,13,15,17,20,22,24,26,27],tiebreak:41},
    {id:'jc',displayName:'JC',pickNumbers:[2,3,5,8,9,11,13,15,17,20,21,24,25,27],tiebreak:44},
    {id:'djs',displayName:'DJS',pickNumbers:[1,3,6,8,9,12,13,15,17,20,22,24,26,27],tiebreak:40},
    {id:'thaddeus',displayName:'Thaddeus',pickNumbers:Array(14).fill(null),tiebreak:null}
  ];
  const fieldEntries=Array.from({length:35},(_,i)=>({
    id:'field-'+String(i+1).padStart(3,'0'),
    pickNumbers:winners.map((n,j)=>j===13&&i>=33?28:n),
    tiebreak:36+i
  }));
  const cfg={schemaVersion:1,season:2026,week:9,tiebreakGameIndex:13,
    games,participants:tracked,fieldEntries,fullFieldReady:true,
    competitionSize:39,fullFieldEntryCount:35};
  const monday=(final=false)=>{const e=game({week:9,away:'BUF',home:'MIN',awayScore:'16',homeScore:'13'});if(!final)e.status={type:{state:'pre',completed:false,shortDetail:'Scheduled'}};return e};
  const sundays=pairs.slice(0,13).map(([away,home],i)=>game({
    week:9,away,home,awayScore:winners[i]===2*i+1?'27':'10',homeScore:winners[i]===2*i+2?'27':'10'
  }));
  const v=await view({weekConfig:cfg,initialScorePayload:{events:[...sundays,monday()]}});
  assert.equal(v.$('fieldSummary').textContent,'38 submitted · 1 without picks · 39 stored entries');
  assert.match(v.$('fieldSummary').title,/Top % use stored entries/,'percentile denominator must be identified as stored records, not the organizer roster');
  assert.match(v.$('standings').innerHTML,/ELIMINATED/);
  assert.equal((v.$('standings').innerHTML.match(/ELIMINATED/g)||[]).length,3,'all three submitters are out against 35 leaders with 13 wins');
  assert.match(v.$('standings').innerHTML,/Max 12 wins/);
  assert.match(v.$('standings').innerHTML,/Max 11 wins/);
  assert.match(v.$('standings').innerHTML,/NO PICKS/);
  assert.match(v.$('homeStandings').innerHTML,/ELIMINATED/,'Home uses the same full-field verdict');
  assert.match(v.$('leaderNote').textContent,/ELIMINATED/,'Home group leader cannot imply a field win');
  assert.doesNotMatch(v.html(),/WIN CEILING|win ceiling/,'no winning-ceiling claim survives');

  v.setFailure(true);await v.refresh();
  assert.equal((v.$('standings').innerHTML.match(/NOT VERIFIED/g)||[]).length,3,'a failed score refresh suppresses projections');
  assert.doesNotMatch(v.$('homeStandings').innerHTML,/ELIMINATED|1ST POSSIBLE/,'Home projections pause on feed failure');

  v.setFailure(false);v.setPayload({events:[...sundays,monday(true)]});await v.refresh();
  assert.equal((v.$('standings').innerHTML.match(/ELIMINATED/g)||[]).length,3,'completed Week 9 remains eliminated');
  assert.match(v.$('standings').innerHTML,/NO PICKS/);
  assert.equal(v.$('bestWins').textContent,'14');
}

// A wins tie does not establish a first-place finish before the designated tiebreak is final.
{
  const cfg={schemaVersion:1,season:2026,week:3,tiebreakGameIndex:0,fullFieldReady:true,
    competitionSize:3,fullFieldEntryCount:1,
    games:[{away:'DEN',home:'KC',awayNumber:1,homeNumber:2,date:'2026-09-27'}],
    participants:[
      {id:'dc',displayName:'D.C.',pickNumbers:[1],tiebreak:41},
      {id:'djs',displayName:'DJS',pickNumbers:[2],tiebreak:44}
    ],fieldEntries:[{id:'field-001',pickNumbers:[1],tiebreak:42}]};
  const before=game({away:'DEN',home:'KC'});before.status={type:{state:'pre',completed:false,shortDetail:'Scheduled'}};
  const v=await view({weekConfig:cfg,initialScorePayload:{events:[before]}});
  assert.match(v.$('standings').innerHTML,/TB PENDING/,'a tied best-case wins score is not a confirmed win');
  v.setPayload({events:[game({away:'DEN',home:'KC',awayScore:'24',homeScore:'17'})]});await v.refresh();
  assert.match(v.$('standings').innerHTML,/FIELD WINNER/,'a verified final tiebreak can decide actual first place');
}

// Sharing Swing Games is a read of exactly the games, names, ownership and rooting impacts the Games view shows.
{
  const scheduled=game({away:'DEN',home:'KC',awayScore:'0',homeScore:'0'});
  scheduled.status={type:{state:'pre',completed:false,shortDetail:'Sun 4:25 PM'}};
  const v=await view({initialScorePayload:{events:[scheduled]}});
  const read=contest=>{const detail={contest,snapshot:null};v.doc.dispatchEvent({type:'poolcenter:share',detail});return detail.snapshot};
  const swings=read('swings'),standings=read('pickem');
  assert.equal(swings.ready,true,swings.reason);
  assert.equal(swings.contest,'swings');
  assert.deepEqual([swings.season,swings.week,swings.revision],[standings.season,standings.week,standings.revision]);
  assert.equal(swings.swingGames.length,1);
  const g=swings.swingGames[0];
  assert.deepEqual([g.away.team,g.home.team,g.live,g.awayScore,g.homeScore],['DEN','KC',false,null,null]);
  assert.deepEqual(g.away.pickers.map(p=>p.name),['D.C.']);
  assert.deepEqual(g.home.pickers.map(p=>p.name),['DJS']);
  assert.equal(g.away.field,null,'the card must not invent unavailable full-field ownership');
  assert.match(g.away.impact,/helps|clinches|eliminates|leverage/);
  assert.match(g.tieImpact,/0 pts|tiebreak|clinches|eliminates/);
  v.setPayload({events:[game()]});await v.refresh();
  assert.deepEqual(read('swings').swingGames,[],'finals remove the Swing Games just like the live section');
}

// Field insights (insights.js, swing-board.js) ask with a poolcenter:insights event. The answer is aggregates and tracked
// names only, from exactly the entries and games the page scores, under the share snapshot's own readiness rule; rank
// projections are given only while the full-field projection is verified.
{
  const cfg={schemaVersion:1,season:2026,week:3,tiebreakGameIndex:2,fullFieldReady:true,competitionSize:6,fullFieldEntryCount:4,
    games:[{away:'DEN',home:'KC',awayNumber:1,homeNumber:2,date:'2026-09-27'},{away:'BUF',home:'MIA',awayNumber:3,homeNumber:4,date:'2026-09-27'},{away:'SEA',home:'SF',awayNumber:5,homeNumber:6,date:'2026-09-28'}],
    participants:[{id:'dc',displayName:'D.C.',pickNumbers:[1,3,5],tiebreak:41},{id:'djs',displayName:'DJS',pickNumbers:[2,3,6],tiebreak:44}],
    fieldEntries:[{id:'field-001',pickNumbers:[1,3,5],tiebreak:40},{id:'field-002',pickNumbers:[2,4,6],tiebreak:45},{id:'field-003',pickNumbers:[2,3,6],tiebreak:42},{id:'field-004',pickNumbers:[2,3,5],tiebreak:50}]};
  const upcoming=(away,home)=>{const e=game({away,home,awayScore:'0',homeScore:'0'});e.status={type:{state:'pre',completed:false,shortDetail:'Sun 4:25 PM'}};return e};
  const events=[game({away:'DEN',home:'KC',awayScore:'24',homeScore:'17'}),upcoming('BUF','MIA'),upcoming('SEA','SF')];
  const v=await view({weekConfig:cfg,initialScorePayload:{events}});
  const ask=(contest='pickem')=>{const detail={contest,snapshot:null};v.doc.dispatchEvent({type:'poolcenter:insights',detail});return detail.snapshot};
  const share=()=>{const detail={contest:'pickem',snapshot:null};v.doc.dispatchEvent({type:'poolcenter:share',detail});return detail.snapshot};
  assert.equal(ask('survivor'),null,'only the Pick’em contest is answered');
  const s=ask(),base=share();
  assert.equal(s.ready,true,s.reason);assert.equal(s.contest,'insights');
  assert.deepEqual([s.season,s.week,s.revision,s.fieldSize],[base.season,base.week,base.revision,6]);
  assert.deepEqual([s.games.length,s.hold,s.rulingsStale,s.publishedStale,s.feed.failed],[3,false,false,false,false],'the week, feed and ruling state ride along as the share snapshot gives them');
  assert.equal(s.verified,true);assert.equal(s.contrarianPct,35);
  // The field's win totals: two entries won the one final, four lost it.
  assert.deepEqual(s.spread,[{wins:1,count:2},{wins:0,count:4}]);assert.equal(s.spread.reduce((n,x)=>n+x.count,0),s.fieldSize);
  assert.deepEqual(s.leaders,{wins:1,count:2});
  // Ownership counts every stored entry, tracked ones included; the field's majority side lost the one final.
  assert.deepEqual(s.games[0].ownership,{away:{pct:33,count:2,total:6},home:{pct:67,count:4,total:6}});
  assert.deepEqual(s.favorites,{won:0,lost:1});
  assert.deepEqual(s.games.map(g=>[g.away,g.home,g.kind,g.winner,g.tiebreak,g.split]),[['DEN','KC','final','DEN',false,true],['BUF','MIA','upcoming',null,false,false],['SEA','SF','upcoming',null,true,true]]);
  assert.deepEqual(s.agreement,{total:3,split:2,splitOpen:1});
  assert.deepEqual(s.games[0].picks,[{name:'D.C.',team:'DEN',result:'correct'},{name:'DJS',team:'KC',result:'incorrect'}],'each grade is the table’s own');
  // Each tracked entry against the field: its average share of the field, and the picks it made against the grain.
  assert.deepEqual(s.entries.map(e=>[e.name,e.noPicks,e.w,e.l,e.rank,e.tieCount,e.label,e.chalk]),[['D.C.',false,1,0,1,2,'T-1',55],['DJS',false,0,1,3,4,'T-3',67]]);
  assert.deepEqual(s.entries[0].contrarian,[{index:0,team:'DEN',opponent:'KC',pct:33,result:'correct'}]);assert.deepEqual(s.entries[1].contrarian,[]);
  // Where each tracked entry would rank if one open game went either way, every other game as it stands.
  assert.equal(s.games[0].swing,null,'a final game has no projection');
  assert.deepEqual(s.games[1].swing,{away:[{name:'D.C.',rank:1,tieCount:2,label:'T-1'},{name:'DJS',rank:3,tieCount:3,label:'T-3'}],home:[{name:'D.C.',rank:1,tieCount:3,label:'T-1'},{name:'DJS',rank:4,tieCount:3,label:'T-4'}]});
  assert.deepEqual(s.games[2].swing.away.map(x=>[x.label,x.tieCount]),[['T-1',2],['T-4',3]],'SEA would keep D.C. level with the one field entry that shares its picks');
  assert.deepEqual(s.games[2].swing.home.map(x=>[x.label,x.tieCount]),[['T-1',5],['T-1',5]],'SF would leave five entries level at one win');
  // Privacy: tracked names and aggregates only, never a field entry, its id or one of its picks.
  const text=JSON.stringify(s);
  assert(!/field-00|pickNumbers|"id"|tiebreak":\d/.test(text),'no field entry, id, pick list or tiebreak guess leaves the page');
  assert.deepEqual([...new Set([...text.matchAll(/"name":"([^"]+)"/g)].map(m=>m[1]))].sort(),['D.C.','DJS'],'the only names are the tracked entries');
  // A feed that fails keeps the last verified results and pauses the projections, exactly as the Standings outlook does.
  v.setFailure(true);await v.refresh();
  const failed=ask();
  assert.equal(failed.ready,true);assert.equal(failed.feed.failed,true);assert.equal(failed.verified,false);
  assert.deepEqual(failed.spread,s.spread,'the last verified win totals stay');assert(failed.games.every(g=>g.swing===null),'no projection without verified scores');
  v.setFailure(false);await v.refresh();assert.equal(ask().verified,true,'projections return on their own');
  // Every game resolved: nothing is open, so nothing is projected.
  v.setPayload({events:[events[0],game({away:'BUF',home:'MIA',awayScore:'20',homeScore:'10'}),game({away:'SEA',home:'SF',awayScore:'13',homeScore:'30'})]});await v.refresh();
  const done=ask();
  assert(done.games.every(g=>g.swing===null&&g.kind==='final'));assert.deepEqual(done.agreement,{total:3,split:2,splitOpen:0});
  assert.deepEqual(done.favorites,{won:1,lost:1},'a game the field split evenly has no favorite');
  // A week without a published field answers with its identity and no field numbers; nothing is invented.
  const bare=await view({initialScorePayload:{events:[game()]}});
  const none={contest:'pickem',snapshot:null};bare.doc.dispatchEvent({type:'poolcenter:insights',detail:none});
  assert.equal(none.snapshot.ready,true);assert.equal(none.snapshot.contest,'insights');assert.equal(none.snapshot.fieldSize,null);assert.equal(none.snapshot.verified,false);
  assert.deepEqual(Object.keys(none.snapshot).sort(),['contest','feed','fieldSize','games','hold','publishedStale','ready','revision','rulingsStale','season','verified','week']);
  // Before this page's own scores arrive there is nothing to report, with the share snapshot's own reason.
  const early=await view({bootHooks:{score:()=>new Promise(()=>{})}});
  const waiting={contest:'pickem',snapshot:null};early.doc.dispatchEvent({type:'poolcenter:insights',detail:waiting});
  assert.equal(waiting.snapshot.ready,false);assert.match(waiting.snapshot.reason,/still loading/);
}


// Held and postponed games through the parts that read the page's snapshots (the Games screen by way of the scene,
// insights.js, the Swing Games card and the words that leave with it), from the page's own answers and no stand-in data. A postponed game shows the
// status the page gives it and never its original kickoff time; nothing is projected from it; a contest on hold is not a
// week with games still to kick off; and the week is never called resolved while a game is held.
{
  const cfg={schemaVersion:1,season:2026,week:3,tiebreakGameIndex:0,fullFieldReady:true,competitionSize:6,fullFieldEntryCount:4,
    games:[{away:'DEN',home:'KC',awayNumber:1,homeNumber:2,date:'2026-09-27'},{away:'BUF',home:'MIA',awayNumber:3,homeNumber:4,date:'2026-09-27'},{away:'SEA',home:'SF',awayNumber:5,homeNumber:6,date:'2026-09-28'}],
    participants:[{id:'dc',displayName:'D.C.',pickNumbers:[1,3,5],tiebreak:41},{id:'djs',displayName:'DJS',pickNumbers:[2,4,6],tiebreak:44}],
    fieldEntries:[{id:'field-001',pickNumbers:[1,3,5],tiebreak:40},{id:'field-002',pickNumbers:[2,4,6],tiebreak:45},{id:'field-003',pickNumbers:[2,3,6],tiebreak:42},{id:'field-004',pickNumbers:[2,3,5],tiebreak:50}]};
  const at=(away,home,type,date)=>{const e=game({away,home,awayScore:'0',homeScore:'0'});e.status={type};e.date=date;return e};
  const pre=(away,home,date)=>at(away,home,{name:'STATUS_SCHEDULED',state:'pre',completed:false,shortDetail:'9/28 - 4:25 PM EDT',detail:'Sun, September 28th at 4:25 PM EDT'},date);
  const postponed=(away,home,date)=>at(away,home,{name:'STATUS_POSTPONED',state:'pre',completed:false,shortDetail:'Postponed',detail:'Postponed'},date);
  const final=game({away:'DEN',home:'KC',awayScore:'24',homeScore:'17'});
  // The modules boot themselves on a page that has their containers; only their models and markup are used here.
  const page=globalThis.document;delete globalThis.document;
  const {buildScene}=await import('./scene.js'),{gamesPlan,gameFacts,stateWords,soonLabel,finalLabel}=await import('./screen-games.js'),{insightsModel,insightsHtml}=await import('./insights.js'),{asShared}=await import('./share-render.js'),{buildSwingCard}=await import('./swing-card.js');
  globalThis.document=page;
  // The Games screen reads the scene, which is made of the page's own Picks and share snapshots (scene.js). What it would
  // show for them: the games at the top with whether anything is live, the two lists, and (words) every sentence it has
  // for the week and for each game, its details included.
  const gamesOf=snap=>{const scene=buildScene({picks:snap.picks,share:snap.pickem,now:Date.now()}),plan=gamesPlan(scene),soon=plan.soon?plan.soon.groups.flatMap(g=>g.games):[];
    const done=plan.final?plan.final.groups.flatMap(g=>g.games):[];
    return{scene,plan,soon,words:JSON.stringify([plan.title,plan.says,plan.note,soon.map(soonLabel),done.map(finalLabel),scene.games.map(g=>[stateWords(g),gameFacts(g,{extra:snap.picks.games[g.index]})])])}};
  const OPT={now:Date.now(),href:'https://example.test/nfl-pool/?view=games',timeZone:'America/New_York'};
  const reader=v=>{const ask=(type,contest)=>{const detail={contest,snapshot:null};v.doc.dispatchEvent({type,detail});return detail.snapshot};
    return()=>({swings:ask('poolcenter:share','swings'),pickem:ask('poolcenter:share','pickem'),picks:ask('poolcenter:picks','pickem'),insights:ask('poolcenter:insights','pickem')})};

  // ---- One game postponed, one simply scheduled.
  const v=await view({weekConfig:cfg,initialScorePayload:{events:[final,pre('BUF','MIA','2026-09-28T20:25Z'),postponed('SEA','SF','2026-09-28T20:05Z')]}});
  const read=reader(v);
  assert.match(v.warning(),/SEA-SF: game halted \(STATUS_POSTPONED\), not graded/);
  const snap=read();
  assert.deepEqual(snap.picks.games.map(g=>[g.kind,g.status,g.kickoff,g.issue!==null]),[['final','FINAL',null,false],['upcoming','9/28 - 4:25 PM EDT','2026-09-28T20:25Z',false],['upcoming','Postponed','2026-09-28T20:05Z',true]],
    'the page still carries the postponed game’s original kickoff; what marks it is its status and the feed issue');
  const shown=gamesOf(snap),game1=shown.scene.games[1],game2=shown.scene.games[2],time=iso=>new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit'}).format(Date.parse(iso));
  assert.deepEqual([shown.plan.live,shown.scene.status.mark,shown.plan.title],[false,false,'Waiting'],'a week with a halted game and nothing being played says nothing is live');
  assert.deepEqual([game1.state,shown.soon.map(g=>g.index)],['soon',[1]],'a game that is simply scheduled is to come');assert(game1.when.includes(time('2026-09-28T20:25Z')),'and shows its kickoff');
  assert.deepEqual([game2.state,game2.word,shown.plan.now.map(g=>g.index)],['stopped','Postponed',[2]],'a postponed game keeps the word the page gives it, apart from the games to come');
  assert.equal(stateWords(game2),'Postponed. It can’t be checked right now, so it is not counted as live.');
  assert.equal(shown.words.includes(time('2026-09-28T20:05Z')),false,'the original kickoff time of the postponed game is printed nowhere');
  assert(shown.plan.says.includes('1 game is waiting and counts for nobody yet.'),'and Games says the week is waiting on it');
  // The Field Report: nothing is projected, and the week is not called resolved.
  const report=insightsModel(snap.insights),reportHtml=insightsHtml(report,{mode:'full'});
  assert.equal(report.state,'ready');assert.deepEqual([report.verified,report.open],[false,2]);assert(snap.insights.games.every(g=>g.swing===null),'no projection while a game is halted');
  assert.match(reportHtml,/Projections pause until the scores, the rulings and the publication are all verified/);assert.doesNotMatch(reportHtml,/Every game is resolved/);assert.match(reportHtml,/· not verified<\/p>/);
  // The Swing Games card and the words that leave with it.
  const card=buildSwingCard(snap.swings,OPT),words=asShared(card);
  assert.equal(card.ok,true);assert.equal(card.games.find(g=>g.index===2).status,'Postponed');
  assert.match(words.summary,/SEA vs SF · Postponed/);assert.doesNotMatch(words.shareText.split('\n')[0],/\bLIVE\b/);assert.match(words.shareText,/ · snapshot [A-Z][a-z]{2} \d{1,2}, 20\d\d, \d{1,2}:\d{2} [AP]M E[SD]T\n/);
  // Rescheduled: once the feed calls it an ordinary scheduled game again, it shows a kickoff again.
  v.setPayload({events:[final,pre('BUF','MIA','2026-09-28T20:25Z'),pre('SEA','SF','2026-09-29T00:15Z')]});await v.refresh();
  const again=gamesOf(read());
  assert.equal(v.warning(),'');assert.deepEqual([again.scene.games[2].state,again.soon.map(g=>g.index),again.plan.now.length],['soon',[1,2],0]);assert(again.scene.games[2].when.includes(time('2026-09-29T00:15Z')));

  // ---- A game suspended while it was being played. The page's own grid and counts are as HDC-11 leaves them (the game
  // as the feed last described it); the Games screen and the card do not show it as a game being played.
  const suspended=(away,home,date)=>{const e=at(away,home,{name:'STATUS_SUSPENDED',state:'in',completed:false,shortDetail:'Suspended',detail:'Suspended'},date);
    for(const c of e.competitions[0].competitors)c.score=c.homeAway==='home'?'13':'7';return e};
  const live=(away,home,date)=>{const e=at(away,home,{name:'STATUS_IN_PROGRESS',state:'in',completed:false,shortDetail:'3rd 7:41',detail:'3rd Quarter'},date);
    for(const c of e.competitions[0].competitors)c.score=c.homeAway==='home'?'10':'14';return e};
  const stop=await view({weekConfig:cfg,initialScorePayload:{events:[final,live('BUF','MIA','2026-09-28T20:25Z'),suspended('SEA','SF','2026-09-28T20:05Z')]}});
  assert.match(stop.warning(),/SEA-SF: game halted \(STATUS_SUSPENDED\), not graded/);
  const stopSnap=reader(stop)();
  assert.deepEqual(stopSnap.swings.swingGames.map(g=>[g.index,g.status,g.live,g.halted,g.awayScore,g.homeScore]),[[1,'3rd 7:41',true,false,14,10],[2,'Suspended',true,true,7,13]],
    'the page says which game the feed halted, and nothing else about it changes');
  assert.equal(stop.$('liveCount').textContent,'1','the Live figure counts the one game being played; the suspended game is said apart, not counted as live (decision 3)');
  const stopShown=gamesOf(stopSnap);
  assert.deepEqual(stopShown.plan.now.map(g=>[g.index,g.state,g.word,g.clock,g.awayScore,g.homeScore]),[[1,'live','','3rd 7:41',14,10],[2,'stopped','Suspended','',7,13]],'the game being played first, then the suspended game with its score as it stood and no clock');
  assert.deepEqual([stopShown.scene.counts.live,stopShown.scene.status.live,stopShown.plan.live,stopShown.plan.title],[1,1,true,'On now'],'one game is being played');
  assert.equal(stateWords(stopShown.scene.games[2]),'Suspended. It can’t be checked right now, so it is not counted as live.');assert.equal(stateWords(stopShown.scene.games[1]),'Being played, 3rd 7:41.');
  assert.equal(stopShown.scene.games.filter(g=>g.state==='live').length,1,'only the game being played is live');
  const stopCard=buildSwingCard(stopSnap.swings,OPT);
  assert.equal(stopCard.ok,true,stopCard.reason);assert.deepEqual(stopCard.games.map(g=>[g.index,g.live,g.halted]),[[1,true,false],[2,true,true]],'the card carries the flag to its renderer');
  assert.match(asShared(stopCard).summary,/SEA vs SF · Suspended 7–13/);assert.doesNotMatch(asShared(stopCard).shareText,/\bLIVE\b/);
  // The count that leaves the page says the suspended game apart from the one being played; the page's own line keeps
  // the feed's count, and an ordinary week's snapshot has neither of the two new counts.
  assert.deepEqual([stopSnap.swings.games.live,stopSnap.swings.games.halted,stopSnap.swings.games.unverified],[2,1,undefined]);
  assert.match(stopCard.status.detail,/1 of 3 games final · 2 live$/,'the card as the page’s own builder makes it carries the feed’s count');
  assert.match(asShared(stopCard,stopSnap.swings).status.detail,/1 of 3 games final · 1 live · 1 halted$/,'the line of totals drawn on the Swings card that is shared');
  const {buildCard:standingsCard,pickemStatus:homeLine}=await import('./share-card.js');
  const stopPickem={...stopSnap.swings,contest:'pickem'},stopStandings=asShared(standingsCard('pickem',stopPickem,OPT),stopPickem);
  assert.equal(stopStandings.ok,true,stopStandings.reason);
  assert.match(stopStandings.summary,/1 of 3 games final · 1 in progress · 1 halted/);assert.doesNotMatch(stopStandings.summary,/2 in progress/);
  assert.match(stopStandings.alt,/1 of 3 games final · 1 in progress · 1 halted/);
  assert.match(homeLine(stopPickem).detail,/1 of 3 games final · 2 live$/,'Home’s line is the feed’s own count');
  assert.deepEqual(Object.keys(snap.swings.games).filter(key=>key==='halted'||key==='unverified'),[],'a week with no game in progress has neither count');
  assert.deepEqual(stopSnap.swings.swingGames.map(g=>[g.index,g.halted,g.stopped]),[[1,false,false],[2,true,true]],'a halted game is a stopped one');
  // ---- A game in progress that the feed then describes twice. The page keeps what it last verified and reports the
  // problem; that is not a halt, and the game is still not shown as being played, on Games or on the card.
  const twice=await view({weekConfig:cfg,initialScorePayload:{events:[final,live('BUF','MIA','2026-09-28T20:25Z'),live('SEA','SF','2026-09-28T20:05Z')]}});
  twice.setPayload({events:[final,live('BUF','MIA','2026-09-28T20:25Z'),live('SEA','SF','2026-09-28T20:05Z'),live('SEA','SF','2026-09-28T20:05Z')]});await twice.refresh();
  const twiceSnap=reader(twice)();
  assert.equal(twice.warning(),'Some feed data was ignored to protect standings: SEA-SF: duplicate events ignored');
  assert.deepEqual(twiceSnap.swings.swingGames.map(g=>[g.index,g.status,g.live,g.halted,g.stopped]),[[1,'3rd 7:41',true,false,false],[2,'3rd 7:41',true,false,true]],
    'not halted, and still stopped: the one fact the card has is the two the Picks snapshot gives the board');
  assert.deepEqual(twiceSnap.picks.games.map(g=>[g.index,g.kind,g.issue,g.hold]),[[0,'final',null,null],[1,'live',null,null],[2,'live','SEA-SF: duplicate events ignored',null]]);
  assert.equal(twice.$('liveCount').textContent,'1','a game the page cannot verify is not counted as being played either: one of the two in progress is');
  const twiceShown=gamesOf(twiceSnap),twiceCard=buildSwingCard(twiceSnap.swings,OPT);
  assert.deepEqual(twiceShown.plan.now.map(g=>[g.index,g.state,g.word]),[[1,'live',''],[2,'stopped','Not checked']]);assert.equal(stateWords(twiceShown.scene.games[2]),'This game can’t be checked right now, so it is not counted as live.');
  assert.equal(twiceCard.ok,true,twiceCard.reason);
  assert.deepEqual(twiceCard.games.map(g=>[g.index,g.live,g.halted,g.stopped]),[[1,true,false,false],[2,true,false,true]],'the card carries which game is being played, as Games shows it');
  assert.deepEqual([twiceSnap.swings.games.live,twiceSnap.swings.games.halted,twiceSnap.swings.games.unverified],[2,undefined,1]);
  assert.match(asShared(twiceCard,twiceSnap.swings).status.detail,/1 of 3 games final · 1 live · 1 unverified$/);

  // ---- The contest on hold (the rulings cannot be read) with every game actually played.
  const done=[final,game({away:'BUF',home:'MIA',awayScore:'20',homeScore:'10'}),game({away:'SEA',home:'SF',awayScore:'13',homeScore:'30'})];
  const held=await view({weekConfig:cfg,initialScorePayload:{events:done},store:pickemStore({nfl_incident_rulings:503})});
  assert.equal(held.$('leaderKicker').textContent,'ON HOLD');
  const heldSnap=reader(held)(),heldShown=gamesOf(heldSnap);
  assert(heldSnap.picks.games.every(g=>g.kind==='hold'&&/^HOLD · /.test(g.status)),'the page holds every game');
  // Games lists every game as on hold, at the top, and says so. (One outcome, stated: a screen that listed them as to
  // come or as final here instead would fail this test rather than pass it another way.)
  assert.deepEqual([heldShown.plan.now.map(g=>[g.state,g.word]),heldShown.plan.soon,heldShown.plan.final,heldShown.plan.live,heldShown.plan.title],[[['held','On hold'],['held','On hold'],['held','On hold']],null,null,false,'Waiting']);
  assert.equal(heldShown.scene.status.kind,'held');assert(heldShown.scene.games.every(g=>stateWords(g)==='On hold. It counts for nobody yet.'),'a held game is on hold, never a kickoff time');
  assert.doesNotMatch(heldShown.words,/\d{1,2}:\d{2} [AP]M/);assert.deepEqual(heldShown.plan.says,['The pool’s rulings can’t be read right now, so no game counts for anybody yet.']);
  const heldReport=insightsModel(heldSnap.insights);
  assert.equal(heldReport.state,'unavailable');assert.match(heldReport.reason,/on hold/);
  assert.doesNotMatch(insightsHtml(heldReport,{mode:'full'}),/Every game is resolved/);
}
// Game and week status words (the report's decisions 3 and 7), from the page's own answers and no stand-in data. The word LIVE
// is said only of a game being played: not by the feed line (which says how fresh the feed is and nothing about the games), not
// of a week before its first kickoff or after its last final, and not of a game the feed has halted or the page cannot verify.
// Every surface (the page, Picks, Home, the cards) says a game and a week in the same words. The group leader's
// sentence says nothing of rank until a game is final, and then says two facts in one notation. Scoring is untouched.
{
  const cfg={schemaVersion:1,season:2026,week:3,tiebreakGameIndex:0,fullFieldReady:true,competitionSize:6,fullFieldEntryCount:4,
    games:[{away:'DEN',home:'KC',awayNumber:1,homeNumber:2,date:'2026-09-27'},{away:'BUF',home:'MIA',awayNumber:3,homeNumber:4,date:'2026-09-27'},{away:'SEA',home:'SF',awayNumber:5,homeNumber:6,date:'2026-09-28'}],
    participants:[{id:'dc',displayName:'D.C.',pickNumbers:[1,3,5],tiebreak:41},{id:'djs',displayName:'DJS',pickNumbers:[2,4,6],tiebreak:44}],
    fieldEntries:[{id:'field-001',pickNumbers:[1,3,5],tiebreak:40},{id:'field-002',pickNumbers:[2,4,6],tiebreak:45},{id:'field-003',pickNumbers:[2,3,6],tiebreak:42},{id:'field-004',pickNumbers:[2,3,5],tiebreak:50}]};
  const at=(away,home,type,date)=>{const e=game({away,home,awayScore:'0',homeScore:'0'});e.status={type};e.date=date;return e};
  const scores=(e,away,home)=>{for(const c of e.competitions[0].competitors)c.score=c.homeAway==='home'?home:away;return e};
  const pre=(away,home,date)=>at(away,home,{name:'STATUS_SCHEDULED',state:'pre',completed:false,shortDetail:'9/28 - 4:25 PM EDT',detail:'Sun, September 28th at 4:25 PM EDT'},date);
  const halted=(name,state,word)=>(away,home,date)=>at(away,home,{name,state,completed:false,shortDetail:word,detail:word},date);
  const postponed=halted('STATUS_POSTPONED','pre','Postponed'),canceled=halted('STATUS_CANCELED','post','Canceled'),forfeit=halted('STATUS_FORFEIT','post','Forfeit');
  const suspended=(away,home,date)=>scores(at(away,home,{name:'STATUS_SUSPENDED',state:'in',completed:false,shortDetail:'Suspended',detail:'Suspended'},date),'7','13');
  const live=(away,home,date)=>scores(at(away,home,{name:'STATUS_IN_PROGRESS',state:'in',completed:false,shortDetail:'3rd 7:41',detail:'3rd Quarter'},date),'14','10');
  const won=(away,home,a,h)=>game({away,home,awayScore:a,homeScore:h});
  const D0='2026-09-27T17:00Z',D1='2026-09-27T20:25Z',D2='2026-09-28T20:05Z',final1=won('DEN','KC','24','17');
  const ask=(v,type,contest)=>{const detail={contest,snapshot:null};v.doc.dispatchEvent({type,detail});return detail.snapshot};
  const page=globalThis.document;delete globalThis.document;
  const pk=await import('./screen-picks.js'),sn=await import('./scene.js'),sr=await import('./share-render.js'),sc=await import('./share-card.js'),rc=await import('./results-card.js');
  globalThis.document=page;
  const OPT={now:Date.now(),href:'https://example.test/nfl-pool/?view=home',timeZone:'America/New_York'};
  const all=[final1,won('BUF','MIA','20','10'),won('SEA','SF','13','30')];
  const week=(label,events,o)=>({label,events,...o});
  // A commissioner's ruling that voids a game: the game is decided, but a void does not say whether it was played.
  const voidRow=(away,home,status='STATUS_CANCELED')=>({ruling_id:1,contest_id:PK_CONTEST,contest_type:'pickem',week:3,away_team:away,home_team:home,policy_revision:1,chain_seq:1,parent_ruling_id:null,consequence:'void',incident_status:status,event_id:null,evidence_source:'espn-scoreboard',public_note:'Voided for this contest.',created_at:'2026-10-08T12:00:00+00:00',...PRIVATE});
  const voided=(...rows)=>pickemStore({nfl_incident_rulings:rows});
  // Not a single claim is made of a week the feed's fresh state alone could not make: the feed line names the feed.
  const WEEKS=[
    week('not started',[pre('DEN','KC',D0),pre('BUF','MIA',D1),pre('SEA','SF',D2)],{chip:'NOT STARTED',tone:'idle',title:'Standings',playing:'0',kicker:'Tracked entries'}),
    week('in progress, a game being played',[final1,live('BUF','MIA',D1),pre('SEA','SF',D2)],{chip:'IN PROGRESS',tone:'ok',title:'Live Standings',playing:'1',kicker:'Group leader'}),
    week('in progress, between games',[final1,pre('BUF','MIA',D1),pre('SEA','SF',D2)],{chip:'IN PROGRESS',tone:'ok',title:'Live Standings',playing:'0',kicker:'Group leader'}),
    week('final',all,{chip:'FINAL',tone:'final',title:'Final Standings',playing:'0',kicker:'Group winner'}),
    week('a game postponed',[final1,pre('BUF','MIA',D1),postponed('SEA','SF',D2)],{chip:'INCOMPLETE',tone:'warn',title:'Standings',playing:'0',kicker:'Group leader'}),
    week('a game canceled',[final1,pre('BUF','MIA',D1),canceled('SEA','SF',D2)],{chip:'INCOMPLETE',tone:'warn',title:'Standings',playing:'0',kicker:'Group leader'}),
    week('a game forfeited',[final1,pre('BUF','MIA',D1),forfeit('SEA','SF',D2)],{chip:'INCOMPLETE',tone:'warn',title:'Standings',playing:'0',kicker:'Group leader'}),
    week('a game suspended beside one being played',[final1,live('BUF','MIA',D1),suspended('SEA','SF',D2)],{chip:'INCOMPLETE',tone:'warn',title:'Standings',playing:'1',kicker:'Group leader',note:'1 halted'}),
    week('a game suspended and none other being played',[final1,pre('BUF','MIA',D1),suspended('SEA','SF',D2)],{chip:'INCOMPLETE',tone:'warn',title:'Standings',playing:'0',kicker:'Group leader',note:'1 halted'}),
    week('a game postponed and nothing yet final',[pre('DEN','KC',D0),pre('BUF','MIA',D1),postponed('SEA','SF',D2)],{chip:'INCOMPLETE',tone:'warn',title:'Standings',playing:'0',kicker:'Tracked entries'}),
    // A void is a game decided, not necessarily a game played. Where the feed shows nothing was played, the week has not started.
    week('a game canceled and voided before anything was played',[pre('DEN','KC',D0),canceled('BUF','MIA',D1),pre('SEA','SF',D2)],{store:voided(voidRow('BUF','MIA')),chip:'NOT STARTED',tone:'idle',title:'Standings',playing:'0',kicker:'Tracked entries'}),
    week('a game suspended mid-game and then voided, nothing else decided',[pre('DEN','KC',D0),suspended('BUF','MIA',D1),pre('SEA','SF',D2)],{store:voided(voidRow('BUF','MIA','STATUS_SUSPENDED')),chip:'IN PROGRESS',tone:'ok',title:'Live Standings',playing:'0',kicker:'Tracked entries'}),
    week('a game voided beside a final',[final1,canceled('BUF','MIA',D1),pre('SEA','SF',D2)],{store:voided(voidRow('BUF','MIA')),chip:'IN PROGRESS',tone:'ok',title:'Live Standings',playing:'0',kicker:'Group leader'}),
    week('a game voided beside one being played',[canceled('DEN','KC',D0),live('BUF','MIA',D1),pre('SEA','SF',D2)],{store:voided(voidRow('DEN','KC')),chip:'IN PROGRESS',tone:'ok',title:'Live Standings',playing:'1',kicker:'Tracked entries'})
  ];
  for(const w of WEEKS){
    const v=await view({weekConfig:cfg,initialScorePayload:{events:w.events},store:w.store}),snap=ask(v,'poolcenter:share','pickem');
    // The feed line says how fresh the feed is, and that its data can be trusted: never what the games are doing.
    const sync=v.$('sync').textContent;
    assert.match(sync,w.chip==='INCOMPLETE'?/^INCOMPLETE · Updated (?:just now|\d+s ago) · 1 warning$/:/^Updated (?:just now|\d+s ago)$/,`${w.label}: the feed line`);
    assert.doesNotMatch(sync,/\b(?:LIVE|FINAL|IN PROGRESS|NOT STARTED)\b/,`${w.label}: the feed line says nothing of the games`);
    // The Live figure is the games being played, and says the rest apart; the kicker does not name leaders where nothing is graded.
    assert.equal(v.$('liveCount').textContent,w.playing,`${w.label}: the Live figure counts games being played`);
    assert.equal(v.$('leaderKicker').textContent,w.kicker,`${w.label}: the leader's kicker`);
    // The page's one status line (scene.js, built from this page's own answers) agrees with the week: the LIVE mark is
    // there only while a game is really being played, it counts exactly those games, a halted game is said by its own
    // word and never as live, and a week that has not started or is over is never called in progress. (These held the old
    // Home's chip, its Standings title and the note under its Live figure to the same facts.)
    const scene=sn.buildScene({picks:ask(v,'poolcenter:picks','pickem'),share:snap,now:Date.now()}),line=sn.statusText(scene,Date.now());
    assert.equal(scene.status.mark,w.playing!=='0',`${w.label}: the LIVE mark is shown only while a game is being played`);
    assert.equal(scene.status.live,Number(w.playing),`${w.label}: the line counts the games being played`);
    assert.equal(scene.games.filter(g=>g.state==='live').length,Number(w.playing),`${w.label}: only those games are live in the scene`);
    assert.equal(line.includes(' on · '),w.playing!=='0',`${w.label}: "games on" is said only of games being played: ${line}`);
    assert.equal(/can’t be checked/.test(line),w.chip==='INCOMPLETE',`${w.label}: a game the page cannot count is said on the line: ${line}`);
    if(w.note)assert.deepEqual(scene.games.filter(g=>g.state==='stopped').map(g=>g.word),['Suspended'],`${w.label}: a halted game is said by its own word`);
    if(w.chip==='NOT STARTED')assert.match(line,/^Starts |^Not started/,`${w.label}: a week that has not started says so: ${line}`);
    if(w.chip==='FINAL')assert.match(line,/^All 3 games are over · updated just now$/,`${w.label}: a finished week says so: ${line}`);
    assert.doesNotMatch(line,/\b(?:LIVE|IN PROGRESS|revision|feed|slate)\b/i,`${w.label}: the line keeps to plain words: ${line}`);
    // The card says the same: the status it is built with, the stamp and the words that leave with it.
    const built=sc.buildCard('pickem',snap,OPT);assert.equal(built.ok,true,`${w.label}: ${built.reason}`);
    const shared=sr.asShared(built,snap),said=shared.shareText.split('\n')[0];
    assert.equal(shared.status.label==='LIVE'?'IN PROGRESS':shared.status.label,w.chip,`${w.label}: the card's status`);
    assert(said.includes(` · ${w.chip}`),`${w.label}: the shared text says ${w.chip}: ${said}`);
    for(const text of [said,shared.summary,shared.alt])assert.doesNotMatch(text,/\bLIVE\b/,`${w.label}: nothing that leaves the page says LIVE`);
    if(w.chip==='NOT STARTED')for(const text of [said,shared.summary,shared.alt])assert.doesNotMatch(text,/IN PROGRESS/,`${w.label}: a week that has not started is never in progress`);
    assert.match(rc.buildResultsCard(snap,OPT).reason||'FINAL',w.chip==='FINAL'?/FINAL/:new RegExp(`This week is ${w.chip};`),`${w.label}: the results card says the same`);
  }

  // ---- The group leader's sentence.
  const sentence=async events=>{const v=await view({weekConfig:cfg,initialScorePayload:{events}});return{note:v.$('leaderNote').textContent,rows:v.$('homeStandings').innerHTML.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim()}};
  const idle=await sentence([pre('DEN','KC',D0),pre('BUF','MIA',D1),pre('SEA','SF',D2)]);
  assert.equal(idle.note,'No game is final yet. Standings count final results only.','before a game is final it says only that');
  assert.doesNotMatch(`${idle.note} ${idle.rows}`,/Top \d+%|field lead|1ST POSSIBLE|Best-case|#1|T-1/,'no rank, share, lead or outlook is claimed where nothing is graded');
  assert.equal(idle.rows,'1 D.C. 0–0 3 left 1 DJS 0–0 3 left','Home lists the entries as they stand (level, so both first), with what they have left');
  assert.equal((await sentence([pre('DEN','KC',D0),pre('BUF','MIA',D1),postponed('SEA','SF',D2)])).note,idle.note,'a postponed game does not make a rank either');
  assert.equal((await sentence([live('DEN','KC',D0),pre('BUF','MIA',D1),pre('SEA','SF',D2)])).note,idle.note,'nor does a game still being played');
  const mid=await sentence([final1,live('BUF','MIA',D1),pre('SEA','SF',D2)]);
  assert.equal(mid.note,'Final games only: Overall #1 of 6 · best case #1 · up to 3 wins.','once a game is final: where it stands, and the best place it can reach, in one notation; with a game on, that it leaves that game out, since the race under it does not');
  assert.equal((await sentence([final1,pre('BUF','MIA',D1),pre('SEA','SF',D2)])).note,'Overall #1 of 6 · best case #1 · up to 3 wins.','between games the two agree, and it says no more');
  assert.doesNotMatch(mid.note,/Top \d+%|at the field lead|1ST POSSIBLE|Best-case rank/,'first place is said once, not three ways');
  assert.equal((await sentence(all)).note,'Overall #1 of 6 · FIELD WINNER.','a finished week says its final place');

  // ---- What the page tells Picks, and what the Picks table (screen-picks.js, by way of the scene) makes of it.
  const tableOf=v=>{
    const snap=ask(v,'poolcenter:picks','pickem'),scene=sn.buildScene({picks:snap,share:ask(v,'poolcenter:share','pickem'),now:Date.now()}),plan=pk.gridPlan(scene)
    const where=i=>plan.groups.find(g=>g.rows.some(r=>r.g.index===i)),row=i=>where(i).rows.find(r=>r.g.index===i)
    // Every word the table has for the week: each group's line, and each game's label, the words under it and its cells.
    const words=JSON.stringify(plan.groups.map(g=>[g.label,g.rows.map(r=>[r.label,r.sub,r.cells.map(c=>[c.team,c.kind,c.says])])]))
    return{snap,scene,plan,where,row,words,rows:key=>plan.groups.filter(g=>key==='soon'?g.key.startsWith('soon'):g.key===key).flatMap(g=>g.rows.map(r=>r.g.index))}
  };
  const clockTime=iso=>new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit'}).format(Date.parse(iso));
  const HALTS=[['Postponed',[final1,pre('BUF','MIA',D1),postponed('SEA','SF',D2)],'STATUS_POSTPONED'],['Canceled',[final1,pre('BUF','MIA',D1),canceled('SEA','SF',D2)],'STATUS_CANCELED'],
    ['Forfeit',[final1,pre('BUF','MIA',D1),forfeit('SEA','SF',D2)],'STATUS_FORFEIT'],['Suspended',[final1,live('BUF','MIA',D1),suspended('SEA','SF',D2)],'STATUS_SUSPENDED']];
  for(const [word,events,name] of HALTS){
    const v=await view({weekConfig:cfg,initialScorePayload:{events}}),t=tableOf(v),snap=t.snap,halt=snap.games[2],ok=snap.games[1];
    assert.deepEqual([halt.haltedAs,halt.stopped,ok.haltedAs,ok.stopped,snap.games[0].haltedAs],[word,true,null,false,null],`${word}: the page names the halt; no other game has one`);
    assert.match(halt.issue,new RegExp(`game halted \\(${name}\\)`),`${word}: and its own warning stays`);
    const live=events.some(e=>e.status.type.state==='in'&&e.status.type.name==='STATUS_IN_PROGRESS'),scored=word==='Suspended';
    assert.deepEqual([t.scene.games[2].state,t.scene.games[2].word],['stopped',word],`${word}: the table says a halted game is halted`);
    assert.equal(t.row(2).label,`${scored?'SEA 7, SF 13':'SEA, SF'}, ${word.toLowerCase()}`,`${word}: said aloud as ${word.toLowerCase()}, not as ${halt.kind}`);
    assert.deepEqual([t.where(2).key,t.where(2).label,t.where(2).live,t.row(2).sub],['waiting','Waiting',false,word.toLowerCase()],`${word}: it stands under Waiting with its own word`);
    assert.deepEqual(t.row(2).cells.map(c=>[c.kind,c.says]),[['wait','not counted yet'],['wait','not counted yet']],`${word}: not graded, for either entry`);
    assert.equal(t.words.includes(clockTime(D2)),false,`${word}: no kickoff time or clock is printed for a game that is halted`);
    assert.doesNotMatch(JSON.stringify([t.row(2),t.where(2).label]),/\blive\b|being played|to come|ahead|behind/i,`${word}: neither live nor to come`);
    // The groups: a halted game is never listed with the games being played or the games to come, and is never left out.
    assert.deepEqual([t.rows('live'),t.rows('soon'),t.rows('waiting'),t.rows('final')],[live?[1]:[],live?[]:[1],[2],[0]],`${word}: listed apart`);
    assert.deepEqual([t.plan.counts.all,t.scene.counts.live,t.scene.counts.waiting,t.scene.counts.soon],[3,live?1:0,1,live?0:1],`${word}: counted apart`);
    assert.equal(pk.gridPlan(t.scene,{mode:'differ'}).groups.some(g=>g.rows.some(r=>r.g.index===2)),true,`${word}: the two entries differ on it, so "where they differ" keeps it too`);
    if(live)assert.deepEqual([t.where(1).label,t.where(1).live,t.row(1).label],['On now · 3rd 7:41',true,'BUF 14, MIA 10, being played, 3rd 7:41'],`${word}: only the game being played stands under On now`);
    // The scoring is exactly what it was: a halted game is never graded and changes nothing but its own words.
    assert.deepEqual([v.$('finals').textContent,v.$('left').textContent],['1/3','2'],`${word}: standings, finals and what is left are unchanged`);
  }
  // A game last seen in progress that the page cannot verify is not live either, and says so; a scheduled game the feed lost
  // is not promised a kickoff: both stand under Waiting as not checked.
  {
    const v=await view({weekConfig:cfg,initialScorePayload:{events:[final1,live('BUF','MIA',D1),live('SEA','SF',D2)]}});
    v.setPayload({events:[final1,live('BUF','MIA',D1),live('SEA','SF',D2),live('SEA','SF',D2)]});await v.refresh();
    const t=tableOf(v),bad=t.snap.games[2];
    assert.deepEqual([bad.kind,bad.haltedAs,bad.stopped],['live',null,true],'the snapshot keeps the grid’s fact and says the game is stopped');
    assert.deepEqual([t.scene.games[2].state,t.row(2).label,t.where(2).key,t.row(2).cells.map(c=>c.kind)],['stopped','SEA 14, SF 10, not checked','waiting',['wait','wait']],'said aloud as not checked, not as being played');
    assert.deepEqual([t.rows('live'),t.rows('waiting'),t.scene.counts.live,t.scene.counts.waiting],[[1],[2],1,1],'counted apart from the game being played');
    assert.equal(v.$('liveCount').textContent,'1','as the Live figure counts it');
  }
  {
    const v=await view({weekConfig:cfg,initialScorePayload:{events:[final1,pre('BUF','MIA',D1)]}}),t=tableOf(v),lost=t.snap.games[2];
    assert.deepEqual([lost.kind,lost.stopped,lost.haltedAs],['upcoming',true,null],'a scheduled game missing from the feed: the page still calls it scheduled, and stopped');
    assert.deepEqual([t.scene.games[2].state,t.row(2).label,t.where(2).key,t.rows('soon')],['stopped','SEA, SF, not checked','waiting',[1]],'the table says it cannot be checked, and lists only the verified game as to come');
  }
  console.log('weekly status words: the feed line says only how fresh the feed is, a week is NOT STARTED, IN PROGRESS, FINAL or INCOMPLETE the same way on the page, Home and the cards, on Picks a halted or unverified game is never live or to come (label, kickoff, groups, counts, cells), the Live figure counts games being played, and the leader sentence claims no rank before a game is final');
}
{
  // What the page hands to the full-field board (weekly-field.js): each game's state, whether the pool and the feed are verified, why
  // paths to first are withheld, and the field under the anonymous labels it was published with.
  const week={schemaVersion:1,season:2026,week:3,tiebreakGameIndex:3,fullFieldReady:true,fullFieldValidationVersion:3,competitionSize:4,fullFieldEntryCount:2,
    games:[['DEN','KC'],['MIA','BUF'],['SEA','SF'],['JAX','TEN']].map(([away,home],i)=>({away,home,awayNumber:2*i+1,homeNumber:2*i+2,date:'2026-09-27'})),
    participants:[{id:'dc',displayName:'D.C.',pickNumbers:[1,3,5,7],tiebreak:0},{id:'djs',displayName:'DJS',pickNumbers:[2,4,6,8],tiebreak:47}],
    fieldEntries:[{id:'field-001',pickNumbers:[0,4,5,8],tiebreak:null},{id:'a.name@example.test',pickNumbers:[1,4,6,7],tiebreak:44}]};
  const at=(away,home,awayScore,homeScore,type)=>({...game({away,home,awayScore:String(awayScore),homeScore:String(homeScore)}),status:{type}});
  const done={state:'post',completed:true,name:'STATUS_FINAL',shortDetail:'Final'},on={state:'in',completed:false,name:'STATUS_IN_PROGRESS',shortDetail:'4:12 - 3rd'};
  const off={...at('SEA','SF',0,0,{state:'post',completed:false,name:'STATUS_CANCELED',shortDetail:'Canceled'}),id:'401437947'};
  const night=type=>[at('DEN','KC',24,17,done),at('MIA','BUF',10,10,on),off,at('JAX','TEN',20,24,type)];
  const ruling={ruling_id:1,contest_id:PK_CONTEST,contest_type:'pickem',week:3,away_team:'SEA',home_team:'SF',policy_revision:1,chain_seq:1,parent_ruling_id:null,consequence:'void',
    incident_status:'STATUS_CANCELED',event_id:off.id,evidence_source:'nflscores2',public_note:null,created_at:'2026-10-08T12:00:00+00:00',...PRIVATE};
  const board=async(options={})=>{
    const v=await view({weekConfig:week,initialScorePayload:{events:night(on)},store:pickemStore({nfl_incident_rulings:[ruling]}),...options}),said=[];
    v.doc.addEventListener('poolcenter:field',e=>said.push(e.detail));
    return{v,next:async payload=>{if(payload)v.setPayload({events:payload});await v.refresh();return said.at(-1)}};
  };
  const {v,next}=await board(),now=await next();
  assert.deepEqual([now.season,now.week,now.designated,now.losses,now.settled,now.fed,now.hold],[2026,3,3,true,true,true,'']);
  const states=said=>said.games.map(g=>[...g.teams,g.away,g.home,g.void?'void':g.hold?'hold':g.final?'final':g.live?'live':'open']);
  assert.deepEqual(states(now),[['DEN','KC',24,17,'final'],['MIA','BUF',10,10,'live'],['SEA','SF',null,null,'void'],['JAX','TEN',20,24,'live']]);
  assert.deepEqual(now.entries.map(e=>[e.name,e.mine,e.guess,e.picks]),[['D.C.',true,0,['away','away','away','away']],['DJS',true,47,['home','home','home','home']],
    ['field-001',false,null,[null,'home','away','home']],['Entry 2',false,44,['away','home','home','away']]],'no pick and no prediction stay nothing, and a label that is no anonymous label is not passed on');
  assert.doesNotMatch(JSON.stringify(now),/example|PRIVATE|auth-user/);
  const halted=await next(night({state:'in',completed:false,name:'STATUS_SUSPENDED',shortDetail:'Suspended'}));
  assert.deepEqual([states(halted)[3][4],halted.games[3].live,halted.hold,halted.fed],['hold',false,'game on hold',true],'a suspended game is not being played, whatever its state says, and the feed that says so is sound');
  assert.equal((await next(night(on).slice(0,3))).fed,false,'a feed that lost a game is not a verified one');
  v.setFailure(true);
  const down=await next();
  assert.deepEqual([down.fed,down.settled,down.games[0].final],[false,true,true],'without the feed the pool still stands');
  const unruled=await (await board({store:pickemStore({nfl_incident_rulings:503})})).next();
  assert.deepEqual([unruled.settled,unruled.hold],[false,'rulings unavailable']);
  // begun: the NFL has started it, whatever the pool can make of it. It is what keeps a week whose rulings cannot be read from
  // being called one in which no game has started (run 4, 30 December 2026).
  assert.deepEqual([states(unruled).map(g=>g[4]),unruled.games.map(g=>g.begun)],[['hold','hold','hold','hold'],[true,true,false,true]]);
  assert.deepEqual(now.games.map(g=>g.begun),[true,true,false,true],'the same facts with the rulings read');
  const morning=[['DEN','KC'],['MIA','BUF'],['SEA','SF'],['JAX','TEN']].map(([a,h])=>at(a,h,0,0,{state:'pre',completed:false,name:'STATUS_SCHEDULED',shortDetail:'Sun 1:00 PM'}));
  const early=await (await board({store:pickemStore({nfl_incident_rulings:503}),initialScorePayload:{events:morning}})).next();
  assert.deepEqual([early.hold,early.fed,early.games.map(g=>g.begun)],['rulings unavailable',true,[false,false,false,false]],'before the first kickoff nothing has begun');
  assert.equal((await (await board({initialScorePayload:{events:[at('DEN','KC',0,0,done),...morning.slice(1)]}})).next()).games[0].begun,true,'a game that ended without a point was played');
  // A game last seen in play that the feed no longer lists, lists twice or contradicts counts for nobody until it can be read again.
  for(const [label,payload] of [['not listed',night(on).slice(0,3)],['listed twice',[...night(on),at('JAX','TEN',20,24,on)]]]){
    const b=await board();assert.equal((await b.next()).games[3].live,true);
    const lost=await b.next(payload);
    assert.deepEqual([lost.games[3].live,lost.games[1].live,lost.fed],[false,true,false],`${label}: only that game stops, and the feed is not a verified one`);
    assert.equal((await b.next(night(on))).games[3].live,true,`${label}: it counts again once it can be read`);
  }
  // A ruling the page cannot use holds its game, whatever the feed says of it; one that needs another look keeps its void.
  for(const [type,state] of [[on,'live'],[done,'final']]){
    const held=await (await board({store:pickemStore({nfl_incident_rulings:[ruling,{...ruling,ruling_id:2,away_team:'JAX',home_team:'TEN',event_id:'jax-ten',consequence:'halve'}]}),initialScorePayload:{events:night(type)}})).next();
    assert.deepEqual([states(held)[3][4],held.games[3].live,held.games[3].final,held.hold],['hold',false,false,'game on hold'],`a ${state} game under a ruling that cannot be used`);
  }
  const again=await board();await again.next();
  const review=await again.next([...night(on).filter(e=>e!==off&&e.id!==off.id),{...at('SEA','SF',21,3,done),id:off.id}]);
  assert.deepEqual([states(review)[2][4],review.hold],['void','ruling under review'],'the void stays, and paths to first wait for the review');
  // What is known goes stale one source at a time: the feed, the rulings, the publication.
  const quiet=[at('DEN','KC',24,17,done),at('MIA','BUF',10,13,done),off,{...at('JAX','TEN',0,0,{state:'pre',completed:false,name:'STATUS_SCHEDULED',shortDetail:'Sun 8:20 PM'})}];
  const q=await board({initialScorePayload:{events:quiet}}),fresh=await q.next();
  assert.deepEqual([fresh.fed,fresh.settled],[true,true]);q.v.setFailure(true);
  assert.deepEqual([(await q.next()).fed,(await q.next()).settled],[false,true],'a feed that fails is not verified, even with no game in play');
  const r=await board();assert.equal((await r.next()).settled,true);r.v.store.nfl_incident_rulings=503;
  const oldRules=await r.next();assert.deepEqual([oldRules.settled,oldRules.hold,states(oldRules)[2][4]],[false,'','void'],'rulings read earlier still apply and are no longer verified');
  const s=await board(),kept=await s.next();assert.equal(kept.settled,true);const announced=[];s.v.doc.addEventListener('poolcenter:field',e=>announced.push(e.detail.settled));
  let scores;s.v.hooks.index=()=>({ok:false,status:503,json:async()=>({})});s.v.hooks.score=()=>new Promise(resolve=>{scores=resolve});await s.v.refresh();
  assert.deepEqual([announced.at(-1),typeof scores],[false,'function'],'a week list that cannot be read is not a verified publication, and the board is told before the scores answer');
  scores({ok:true,status:200,json:async()=>({events:night(on)})});await flush();assert.equal(announced.at(-1),false);
  // The designated game is the one the week names, and an entry that sent nothing is listed with nothing.
  const other={...structuredClone(week),tiebreakGameIndex:1,competitionSize:5};
  other.participants.push({id:'none',displayName:'Thaddeus',pickNumbers:[null,null,null,null],tiebreak:null});
  const named=await (await board({weekConfig:other})).next();
  assert.equal(named.designated,1);assert.deepEqual(named.entries.find(e=>e.name==='Thaddeus'),{id:2,mine:true,name:'Thaddeus',guess:null,picks:[null,null,null,null]});assert.equal(named.entries.length,5);
  // A pick number that belongs to another game is no pick, exactly as the official standings read it.
  const moved=structuredClone(week);moved.fieldEntries[0].pickNumbers=[3,0,5,8];
  assert.deepEqual((await (await board({weekConfig:moved})).next()).entries[2].picks,[null,null,'away','home']);
  // Another week on screen brings its own time, never the last week's.
  const four={...structuredClone(week),week:4},two=await board({published:[{season:2026,week:3,status:'locked',revision:1,config:week},{season:2026,week:4,status:'locked',revision:1,config:four}],search:'?view=home&season=2026&week=3'});
  assert(typeof (await two.next()).stamp==='string');const heard=[];two.v.doc.addEventListener('poolcenter:field',e=>heard.push([e.detail?.week,e.detail?.stamp]));
  two.v.setFailure(true);const pick=two.v.$('weekSelect');pick.value='2026-4';for(const fn of pick.listeners.change||[])fn();await flush();
  assert(heard.some(([w])=>w===4),'the other week is handed over');assert(heard.filter(([w])=>w===4).every(([,stamp])=>stamp===null),'with no time, because its scores have not arrived');
  // No ?view opens Home.
  const landing=await view({weekConfig:week,initialScorePayload:{events:night(on)},search:''});assert.equal(landing.doc.body.dataset.view,'home','the page opens on Home, on the field with the answer over it');
  const small=structuredClone(week);delete small.fieldEntries;delete small.competitionSize;delete small.fullFieldEntryCount;small.fullFieldReady=false;
  assert.equal(await (await board({weekConfig:small})).next(),null,'a week published without its field has no board');
  // The group race is worked out for the games on screen and kept while nothing it is made of changes. Before kickoff that is
  // every check, and there it is the costliest part of one. A clock is no part of it; a score, a result, a ruling and a new week are.
  const race=await board(),kept1=(await race.next(),race.v.mod.LAST_RACE),again1=async payload=>{const was=race.v.mod.LAST_RACE;await race.next(payload);const is=race.v.mod.LAST_RACE;assert.deepEqual(is,race.v.mod.raceStatus(),'what is kept is what would be worked out now');return is===was};
  assert(kept1);assert.equal(await again1(),true,'the same scores');
  assert.equal(await again1(night({...on,shortDetail:'0:09 - 4th'})),true,'a clock');
  const scored=(a,h,type=on)=>[...night(on).slice(0,3),at('JAX','TEN',a,h,type)];
  assert.equal(await again1(scored(20,27)),false,'a score');assert.equal(await again1(scored(20,27)),true);
  assert.equal(await again1(scored(20,27,done)),false,'a result');
  race.v.setFailure(true);assert.equal(await again1(),true,'a check that failed leaves the games as they were');race.v.setFailure(false);
  race.v.store.nfl_incident_rulings=[];assert.equal(await again1(),false,'a ruling that is gone');
  const other2=await board({published:[{season:2026,week:3,status:'locked',revision:1,config:week},{season:2026,week:4,status:'locked',revision:1,config:{...structuredClone(week),week:4,participants:week.participants.map(p=>({...p,pickNumbers:[1,3,5,7]}))}}],initialScorePayload:{events:[]},store:pickemStore({nfl_incident_rulings:[]}),search:'?view=home&season=2026&week=3'});
  await other2.next();const third=other2.v.mod.LAST_RACE;{const pick=other2.v.$('weekSelect');pick.value='2026-4';for(const fn of pick.listeners.change||[])fn();await flush();await flush()}
  assert.notEqual(other2.v.mod.LAST_RACE,third,'another week, though nothing is known of the games of either');assert.deepEqual(other2.v.mod.LAST_RACE,other2.v.mod.raceStatus());
  console.log('weekly full-field hand-over passed: states, holds, anonymous labels, a lost or failed feed, unverified rulings and a week without its field');
}
console.log('Week 9 full-field elimination, outage, tiebreak and field-insights snapshot regressions passed');

// What was corrected (poolcenter:corrections): the engine reads six fields of a recorded correction and answers who (one of
// the four by name, anybody else by the field number the page shows), which games went from which team to which, the
// tiebreak guess before and after, and when. Nothing else of a record leaves the engine, a record that is not well formed is
// never shown, and an entry whose records do not lead to the picks published now has none of them shown.
{
  const games=[{away:'DEN',home:'KC',awayNumber:1,homeNumber:2,date:'2026-09-27'},{away:'JAX',home:'TEN',awayNumber:3,homeNumber:4,date:'2026-09-27'}];
  const base=(fieldEntries,organizerCorrections,participants=[{id:'dc',displayName:'D.C.',pickNumbers:[1,3],tiebreak:41},{id:'djs',displayName:'DJS',pickNumbers:[2,4],tiebreak:44}])=>({schemaVersion:1,season:2026,week:3,tiebreakGameIndex:1,games,participants,
    fullFieldReady:true,fullFieldValidationVersion:3,fieldEntries,competitionSize:participants.length+fieldEntries.length,fullFieldEntryCount:fieldEntries.length,...(organizerCorrections===undefined?{}:{organizerCorrections})});
  const field=[{id:'field-0001',pickNumbers:[1,4],tiebreak:44},{id:'field-0002',pickNumbers:[0,3],tiebreak:null},{id:'field-0003',pickNumbers:[2,3],tiebreak:30}];
  const record=(o={})=>({version:1,entryId:'field-0001',sourceType:'organizer-email',noticeSubject:'Organizer email',sourceWeek:3,priorRevision:1,
    priorPickNumbers:[1,3],correctedPickNumbers:[1,4],priorTiebreak:41,correctedTiebreak:44,recordedAt:'2026-09-24T13:40:00.000Z',...o});
  const ask=async(corrections,o={})=>{const v=await view({weekConfig:base(o.field||field,corrections,o.participants),...(o.view||{})});await flush();const detail={contest:'pickem',snapshot:null};v.doc.dispatchEvent({type:'poolcenter:corrections',detail});return{v,snap:detail.snapshot}};

  let {v,snap}=await ask(undefined);
  assert.deepEqual(snap,{ready:true,contest:'pickem',season:2026,week:3,corrections:[]},'a week nobody corrected');
  {const other={contest:'survivor',snapshot:null};v.doc.dispatchEvent({type:'poolcenter:corrections',detail:other});assert.equal(other.snapshot,null,'only Pick\u2019em is answered')}
  ;({snap}=await ask([record()]));
  assert.deepEqual(snap.corrections,[{who:'field-0001',mine:false,at:'2026-09-24T13:40:00.000Z',changes:[{index:1,away:'JAX',home:'TEN',from:'JAX',to:'TEN'}],tiebreak:{from:41,to:44}}],'one record: who, the game, the guess and the time, and no other key');

  // Several corrections of one entry, a no-pick kept as 0, a guess that was blank: newest first, each step in its own words.
  ;({snap}=await ask([record({entryId:'field-0002',priorPickNumbers:[0,4],correctedPickNumbers:[0,3],priorTiebreak:null,correctedTiebreak:20,recordedAt:'2026-09-24T12:00:00.000Z'}),
    record(),record({entryId:'field-0002',priorPickNumbers:[0,3],correctedPickNumbers:[0,3],priorTiebreak:20,correctedTiebreak:null,recordedAt:'2026-09-25T09:00:00+00:00'})]));
  assert.deepEqual(snap.corrections.map(c=>[c.who,c.at,c.changes.map(x=>x.from+'>'+x.to).join(),c.tiebreak&&c.tiebreak.from+'>'+c.tiebreak.to]),
    [['field-0002','2026-09-25T09:00:00.000Z','','20>null'],['field-0001','2026-09-24T13:40:00.000Z','JAX>TEN','41>44'],['field-0002','2026-09-24T12:00:00.000Z','TEN>JAX','null>20']]);

  // One of the four, by name; a pick that was missing reads as no pick (null), never as a number.
  ;({snap}=await ask([record({entryId:'djs',priorPickNumbers:[null,4],correctedPickNumbers:[2,4],priorTiebreak:44,correctedTiebreak:44})]));
  assert.deepEqual(snap.corrections,[{who:'DJS',mine:true,at:'2026-09-24T13:40:00.000Z',changes:[{index:0,away:'DEN',home:'KC',from:null,to:'KC'}],tiebreak:null}]);

  // An entry outside the pattern the page shows is "Entry N", as on the board: its stored id never leaves.
  ;({snap}=await ask([record({entryId:'Jordan P <jp@example.com>'})],{field:[{id:'Jordan P <jp@example.com>',pickNumbers:[1,4],tiebreak:44},...field.slice(1)]}));
  assert.equal(snap.corrections[0].who,'Entry 1');assert(!JSON.stringify(snap).includes('Jordan'),'a stored id that is not a field number is never shown');

  // Hostile and malformed records: nothing of their text reaches the answer, and nothing is shown raw.
  const POISON='<img src=x onerror=alert(1)> Re: Jordan P picks jp@example.com week3-final.xlsx';
  const hostile=[
    record({noticeSubject:POISON,sourceType:POISON,sourceWeek:POISON,notice:POISON,note:POISON,filename:POISON,email:POISON,displayName:POISON}),
    record({entryId:POISON}),record({entryId:'field-9999'}),record({entryId:17}),record({entryId:['field-0003']}),POISON,null,[record()],
    record({entryId:'field-0003',priorPickNumbers:[1,POISON],correctedPickNumbers:[2,3],priorTiebreak:30,correctedTiebreak:30}),
    record({entryId:'field-0003',priorPickNumbers:[1,3],correctedPickNumbers:[2,3],priorTiebreak:POISON,correctedTiebreak:30})];
  ;({snap}=await ask(hostile));
  assert.deepEqual(snap.corrections,[{who:'field-0001',mine:false,at:'2026-09-24T13:40:00.000Z',changes:[{index:1,away:'JAX',home:'TEN',from:'JAX',to:'TEN'}],tiebreak:{from:41,to:44}}],'only the well formed record, and only its six facts');
  for(const word of ['onerror','Jordan','example.com','xlsx','organizer-email','Organizer email','9999'])assert(!JSON.stringify(snap).includes(word),`"${word}" never leaves the engine`);

  // Each of these alone makes its entry's corrections unusable: none is shown, and never the record itself.
  const bad={
    'a pick number of another game':record({priorPickNumbers:[3,3]}),'an unknown pick number':record({priorPickNumbers:[1,9]}),'too few picks':record({priorPickNumbers:[1]}),'too many picks':record({correctedPickNumbers:[1,4,4]}),
    'picks that are not a list':record({priorPickNumbers:'1,3'}),'a missing pick outside the four':record({priorPickNumbers:[null,3]}),'a guess below zero':record({priorTiebreak:-1}),'a guess that is not whole':record({priorTiebreak:41.5}),
    'a guess as text':record({priorTiebreak:'41'}),'a guess over 999':record({priorTiebreak:1000}),'no prior guess at all':(()=>{const r=record();delete r.priorTiebreak;return r})(),
    'a time that is not one':record({recordedAt:'yesterday'}),'a time as a number':record({recordedAt:1790000000000}),'a date without a time':record({recordedAt:'2026-09-24'}),'no time':record({recordedAt:null}),
    'nothing changed':record({priorPickNumbers:[1,4],priorTiebreak:44}),'a result that is not what is published':record({correctedPickNumbers:[2,4]}),'a guess that is not what is published':record({correctedTiebreak:40})};
  for(const [label,r] of Object.entries(bad)){({snap}=await ask([r]));assert.deepEqual(snap.corrections,[],label)}
  // Records of one entry that do not follow from each other, or run backwards in time, or stand beside a broken one.
  ;({snap}=await ask([record({priorPickNumbers:[2,3],correctedPickNumbers:[2,4],priorTiebreak:41,correctedTiebreak:41,recordedAt:'2026-09-24T10:00:00.000Z'}),record()]));
  assert.deepEqual(snap.corrections,[],'a chain with a gap');
  ;({snap}=await ask([record({priorPickNumbers:[2,3],correctedPickNumbers:[1,3],priorTiebreak:41,correctedTiebreak:41,recordedAt:'2026-09-26T10:00:00.000Z'}),record()]));
  assert.deepEqual(snap.corrections,[],'a later record with an earlier time');
  ;({snap}=await ask([record({recordedAt:POISON}),record()]));
  assert.deepEqual(snap.corrections,[],'one broken record of an entry hides that entry\u2019s corrections');
  ;({snap}=await ask('not a list'));assert.deepEqual(snap.corrections,[]);
  // A week published without its field shows no field number anywhere, so a field entry's correction is not shown either.
  {const small=base(field,[record()]);delete small.fieldEntries;delete small.competitionSize;delete small.fullFieldEntryCount;small.fullFieldReady=false;
    const w=await view({weekConfig:small});await flush();const detail={contest:'pickem',snapshot:null};w.doc.dispatchEvent({type:'poolcenter:corrections',detail});assert.deepEqual(detail.snapshot.corrections,[])}
  console.log('What was corrected passed: six fields in, who, games, guess and time out; hostile, malformed and unreconciled records never shown');
}
