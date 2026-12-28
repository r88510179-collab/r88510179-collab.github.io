// Home dashboard regressions. home-dashboard.js's pure parts directly (preferences and their validation, the statuses and
// summaries, the Quick Overview and Survivor Quick View markup), and its page part on a small DOM built from the real Home
// panel of index.html (so the markup the module needs is the markup the page ships), with the two apps stood in for by
// poolcenter:share listeners that answer with fixtures and poolcenter:update announcements, exactly as weekly-app.js and
// survivor-app.js do. share-ui.js runs on the same DOM for the Home share menu.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {STORAGE_KEY,LEGACY_STORAGE_KEY,PREFERENCES_VERSION,SECTIONS,DENSITIES,PRESETS,SPOTLIGHT_ENTRANT,defaultPreferences,presetPreferences,matchingPreset,migrateLegacy,normalizePreferences,readPreferences,writePreferences,
  formatAge,contestStatus,liveNote,standingsTitle,gamesInPlay,leaderText,groupFieldPulse,groupFieldPulseHtml,spotlightText,sectionSummary,overviewHtml,survivorQuickViewHtml} from './home-dashboard.js';

const failures=[];
const check=async(name,fn)=>{try{await fn()}catch(error){failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
const flush=async(n=10)=>{for(let i=0;i<n;i++)await new Promise(r=>setTimeout(r,0))};
const NOW=Date.parse('2026-10-11T19:42:10Z'),iso=ms=>new Date(ms).toISOString();
const index=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const HOME_PANEL=index.slice(index.indexOf('<section class="view-panel" data-view-panel="home">'),index.indexOf('<section class="view-panel" data-view-panel="standings"'));
assert(HOME_PANEL.includes('id="dashSections"')&&HOME_PANEL.includes('id="dashPanel"'),'the Home panel of index.html holds the dashboard');

// ---- Snapshots, as the apps answer them (weekly-app.test.mjs and survivor-app.test.mjs check that they do).
const entry=(name,w,l,left,groupRank,field,o={})=>({name,w,l,left,groupRank,leader:groupRank===1,noPicks:false,tiebreakDelta:null,field,...o});
const rank=(r,tieCount,topPercent,behind)=>({rank:r,tieCount,label:`${tieCount>1?'T-':'#'}${r}`,topPercent,behind});
const pickem=(o={})=>({ready:true,contest:'pickem',season:2026,week:5,revision:2,games:{total:16,final:12,void:0,live:2,remaining:4},fieldSize:87,tiebreak:{final:false,void:false},
  entries:[entry('D.C.',10,2,4,1,rank(3,1,4,1)),entry('JC',9,3,4,2,rank(8,5,10,2)),entry('DJS',9,3,4,2,rank(8,5,10,2)),entry('Thaddeus',7,5,4,4,rank(41,9,48,4))],
  feed:{fetchedAt:iso(NOW-8000),failed:false,incomplete:false,warnings:0,review:false},hold:false,rulingsStale:false,publishedStale:false,
  race:{outcomes:81,racePaths:27,items:[{name:'D.C.',status:'ALIVE',note:'Ceiling 14 wins'},{name:'JC',status:'ALIVE',note:'Ceiling 13 wins'},{name:'DJS',status:'ALIVE',note:'Ceiling 13 wins'},{name:'Thaddeus',status:'OUT',note:'Cannot finish first'}]},
  spotlight:{away:'KC',home:'BUF',status:'3rd 7:41',live:true,final:false,awayScore:17,homeScore:14},...o});
const tracked=(name,status,team,reason,underReview=false)=>({name,status,team,reason,underReview});
const survivor=(o={})=>({ready:true,contest:'survivor',season:2026,week:5,revision:7,fieldSize:120,counts:{active:42,pending:8,out:78,outThisWeek:12,submitted:50,legalPicks:50,awaitingRuling:0,onHold:0},
  tracked:[tracked('D.C.','ALIVE','KC','Alive through Week 5'),tracked('DJS','OUT','BUF','BUF lost in Week 3'),tracked('Thaddeus','PENDING','SF','Week 5 game pending')],
  feed:{at:NOW-6000,failed:false,interval:60000},hold:false,flags:[],rulingsStale:false,publishedStale:false,...o});
// The page part reads the real clock, so page fixtures are fresh against it.
const pickemFresh=(o={})=>({...pickem(),feed:{...pickem().feed,fetchedAt:iso(Date.now()-2000)},...o});
const survivorFresh=(o={})=>({...survivor(),feed:{...survivor().feed,at:Date.now()-2000},...o});
const DEFAULT_ORDER=['overview','standings','games','alerts','survivor','scenarios','pulse','insights'];
// A group whose Survivor run has ended (the page says so on <body>): its Survivor Quick View goes last and folded.
const ARCHIVED={survivorArchived:true},ARCHIVED_ORDER=['overview','standings','games','alerts','scenarios','pulse','insights','survivor'];
const DEFAULT_COLLAPSED=['scenarios','pulse','insights'];
// The sections whose collapsed line the dashboard writes from the apps' snapshots, in the default order.
const SUMMARISED=['overview','standings','survivor','games','scenarios','pulse'];

// ---- Preferences.
await check('the defaults: eight sections in order, none hidden, the three deeper ones collapsed, compact; the Quick Overview is the one required section; an ended Survivor run goes last and folded',()=>{
  assert.equal(STORAGE_KEY,'poolcenter.home.dashboard.v2');assert.equal(LEGACY_STORAGE_KEY,'poolcenter.home.dashboard.v1');assert.equal(PREFERENCES_VERSION,2);assert.deepEqual(DENSITIES,['compact','detailed']);assert.equal(SPOTLIGHT_ENTRANT,'DJS');
  assert.deepEqual(SECTIONS.map(s=>[s.id,s.title,s.required,s.expanded]),[['overview','Quick Overview',true,true],['standings','Standings',false,true],['games','Game Watch',false,true],['alerts','Pool Alerts',false,true],['survivor','Survivor Quick View',false,true],
    ['scenarios','Group Scenarios',false,false],['pulse','Pool Status',false,false],['insights','Field Report',false,false]]);
  assert.deepEqual(defaultPreferences(),{version:2,order:DEFAULT_ORDER,hidden:[],collapsed:DEFAULT_COLLAPSED,density:'compact'});
  assert.deepEqual(defaultPreferences(ARCHIVED),{version:2,order:ARCHIVED_ORDER,hidden:[],collapsed:['survivor',...DEFAULT_COLLAPSED],density:'compact'});
  assert(Object.isFrozen(SECTIONS)&&Object.isFrozen(SECTIONS[0]));
  const a=defaultPreferences(),b=defaultPreferences();a.order.push('x');assert.deepEqual(b.order,DEFAULT_ORDER,'each call is a fresh copy');
});
await check('stored preferences are validated: unknown versions and shapes are the defaults, unknown or repeated sections are dropped and missing ones follow, the required section is never hidden, an unknown density is compact',()=>{
  const valid={version:2,order:['games','survivor','overview','standings','pulse','scenarios','insights','alerts'],hidden:['pulse','games'],collapsed:['overview'],density:'detailed'};
  assert.deepEqual(normalizePreferences(valid),valid);
  for(const raw of [null,undefined,'{}',42,[],{},{version:3,order:DEFAULT_ORDER},{version:1,order:DEFAULT_ORDER},{version:'2',order:DEFAULT_ORDER},{version:2}])assert.deepEqual(normalizePreferences(raw),defaultPreferences(),JSON.stringify(raw));
  assert.deepEqual(normalizePreferences({version:2,order:['games','bogus','games','overview']}).order,['games','overview','standings','alerts','survivor','scenarios','pulse','insights'],'unknown and repeated ids dropped, the rest follow in default order');
  assert.deepEqual(normalizePreferences({version:2,order:['games','overview']},ARCHIVED).order,['games','overview','standings','alerts','scenarios','pulse','insights','survivor'],'the rest follow in this page’s default order');
  assert.deepEqual(normalizePreferences({version:2,order:'games'}).order,DEFAULT_ORDER,'an order that is not a list is the default');
  assert.deepEqual(normalizePreferences({version:2,hidden:['overview','pulse','pulse','nope',7]}).hidden,['pulse'],'the required section cannot be hidden');
  assert.deepEqual(normalizePreferences({version:2,collapsed:[]}).collapsed,[],'everything expanded is a choice');
  assert.deepEqual(normalizePreferences({version:2,collapsed:'x'}).collapsed,DEFAULT_COLLAPSED,'a collapsed list that is not a list is the default');
  assert.deepEqual(normalizePreferences({version:2,collapsed:['overview','nope']}).collapsed,['overview']);
  for(const density of ['huge',null,1,'DETAILED'])assert.equal(normalizePreferences({version:2,density}).density,'compact',String(density));
  assert.equal(normalizePreferences({version:2,density:'detailed'}).density,'detailed');
});
await check('reading storage: absent, refusing, empty, malformed or old values are the defaults; writing touches only the one key and reports failure instead of throwing',()=>{
  const store=new Map(),storage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,v)};
  assert.deepEqual(readPreferences(storage),defaultPreferences(),'nothing stored');
  assert.deepEqual(readPreferences(storage,ARCHIVED),defaultPreferences(ARCHIVED),'nothing stored, Survivor ended');
  assert.deepEqual(readPreferences(undefined),defaultPreferences(),'no storage at all');
  assert.deepEqual(readPreferences({getItem(){throw new Error('denied')}}),defaultPreferences(),'storage that refuses');
  store.set(STORAGE_KEY,'{not json');assert.deepEqual(readPreferences(storage),defaultPreferences(),'malformed');
  store.set(STORAGE_KEY,JSON.stringify({version:0,order:['games']}));assert.deepEqual(readPreferences(storage),defaultPreferences(),'an older version under the current key');
  store.set(STORAGE_KEY,JSON.stringify({version:2,order:['games'],hidden:['overview'],collapsed:[],density:'detailed'}));
  assert.deepEqual(readPreferences(storage),{version:2,order:['games','overview','standings','alerts','survivor','scenarios','pulse','insights'],hidden:[],collapsed:[],density:'detailed'});
  store.set('other','keep');
  assert.equal(writePreferences(defaultPreferences(),storage),true);
  assert.deepEqual([...store.keys()].sort(),['other',STORAGE_KEY]);assert.deepEqual(JSON.parse(store.get(STORAGE_KEY)),defaultPreferences());assert.equal(store.get('other'),'keep');
  assert.equal(writePreferences(defaultPreferences(),undefined),false);
  assert.equal(writePreferences(defaultPreferences(),{setItem(){throw new Error('quota')}}),false);
});
await check('version 1 preferences are carried over once: the participant’s order, hidden and collapsed sections and density kept, Pool Alerts first and open, the Field Report last and folded; the old key is never written or removed',()=>{
  const v1={version:1,order:['games','survivor','overview','standings','pulse','scenarios'],hidden:['pulse'],collapsed:['overview','games'],density:'detailed'};
  assert.deepEqual(migrateLegacy(v1),{version:2,order:['alerts','games','survivor','overview','standings','pulse','scenarios','insights'],hidden:['pulse'],collapsed:['overview','games','insights'],density:'detailed'});
  for(const raw of [null,undefined,'x',[],{},{version:2,order:[]},{version:1},{version:1,order:'games'}])assert.equal(migrateLegacy(raw),null,JSON.stringify(raw));
  const store=new Map([[LEGACY_STORAGE_KEY,JSON.stringify(v1)]]),writes=[],storage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{writes.push(k);store.set(k,v)},removeItem:k=>{writes.push(k);store.delete(k)}};
  assert.deepEqual(readPreferences(storage),{version:2,order:['alerts','games','survivor','overview','standings','pulse','scenarios','insights'],hidden:['pulse'],collapsed:['overview','games','insights'],density:'detailed'});
  assert.deepEqual(writes,[],'reading carries the old preferences over without writing anything');
  assert.equal(store.get(LEGACY_STORAGE_KEY),JSON.stringify(v1),'the version 1 key stays for a page still cached from before');
  // Hostile or broken version 1 values are cleaned exactly as stored version 2 values are.
  store.set(LEGACY_STORAGE_KEY,JSON.stringify({version:1,order:['games','bogus',7,'games'],hidden:['overview','nope'],collapsed:'x',density:'huge'}));
  assert.deepEqual(readPreferences(storage),{version:2,order:['alerts','games','insights','overview','standings','survivor','scenarios','pulse'],hidden:[],collapsed:['insights'],density:'compact'});
  store.set(LEGACY_STORAGE_KEY,'{not json');assert.deepEqual(readPreferences(storage),defaultPreferences(),'a malformed old value is the defaults');
  // Once version 2 preferences exist they are the only ones read.
  store.set(LEGACY_STORAGE_KEY,JSON.stringify(v1));store.set(STORAGE_KEY,JSON.stringify(defaultPreferences()));
  assert.deepEqual(readPreferences(storage),defaultPreferences());
  assert.equal(writePreferences(defaultPreferences(),storage),true);assert.deepEqual(writes,[STORAGE_KEY],'only the version 2 key is ever written');
});
await check('layout presets: four named arrangements of the same preferences, each valid as stored, each recognised again, none hiding the Quick Overview; anything else is a custom layout',()=>{
  assert.deepEqual(PRESETS.map(p=>p.id),['standard','gameday','analyst','essentials']);
  assert(Object.isFrozen(PRESETS)&&PRESETS.every(p=>Object.isFrozen(p)&&p.title&&p.note));
  for(const context of [{},ARCHIVED]){
    assert.deepEqual(presetPreferences('standard',context),defaultPreferences(context),'Standard is the default layout');
    for(const {id} of PRESETS){
      const p=presetPreferences(id,context);
      assert.deepEqual(normalizePreferences(p,context),p,`${id} is valid as stored`);
      assert.equal(p.order[0],'overview',`${id} leads with the Quick Overview`);
      assert(!p.hidden.includes('overview'),`${id} never hides the Quick Overview`);
      assert.deepEqual([...p.order].sort(),[...DEFAULT_ORDER].sort(),`${id} places every section`);
      assert.equal(matchingPreset(p,context),id,`${id} is recognised`);
    }
    assert.equal(matchingPreset({...defaultPreferences(context),collapsed:[]},context),null,'a layout of the participant’s own is custom');
  }
  assert.deepEqual(presetPreferences('gameday').order.slice(0,4),['overview','games','scenarios','standings']);
  assert.deepEqual(presetPreferences('gameday').collapsed,['alerts','pulse','insights'],'Game day opens the games and what each entry needs');
  assert.deepEqual(presetPreferences('analyst'),{version:2,order:['overview','standings','insights','scenarios','pulse','games','alerts','survivor'],hidden:[],collapsed:['alerts'],density:'detailed'});
  assert.deepEqual(presetPreferences('essentials').hidden,['survivor','scenarios','pulse','insights']);
  assert(presetPreferences('gameday',ARCHIVED).collapsed.includes('survivor')&&presetPreferences('analyst',ARCHIVED).collapsed.includes('survivor'),'an ended Survivor run stays folded in every preset');
  assert.equal(presetPreferences('nope'),null);assert.equal(presetPreferences(undefined),null);
  // The same order compared with the sets in any order: stored preferences keep the sections' own order.
  assert.equal(matchingPreset({...presetPreferences('gameday'),collapsed:['insights','alerts','pulse']}),'gameday');
});

// ---- Statuses and summaries.
await check('in a week with a halted game Home says it apart from the games being played, as the cards do; the feed’s own count stays under the Live figure and is annotated there',()=>{
  const games=o=>({games:{total:16,final:12,void:0,live:2,remaining:4,...o}});
  // The chip's line of totals: the same split the cards make, on the page's own word "live".
  assert.equal(contestStatus('pickem',pickem(games({halted:1})),{now:NOW}).detail,'12 of 16 games final · 1 live · 1 halted');
  assert.equal(contestStatus('pickem',pickem(games({unverified:1})),{now:NOW}).detail,'12 of 16 games final · 1 live · 1 unverified');
  assert.equal(contestStatus('pickem',pickem(games({halted:2})),{now:NOW}).detail,'12 of 16 games final · 2 halted');
  assert.equal(contestStatus('pickem',pickem(games({halted:1,unverified:1})),{now:NOW}).detail,'12 of 16 games final · 1 halted · 1 unverified');
  // An ordinary week is exactly as it was, with the counts absent or zero, and Survivor is not touched.
  for(const o of [{},{halted:0},{halted:0,unverified:0}])assert.equal(contestStatus('pickem',pickem(games(o)),{now:NOW}).detail,'12 of 16 games final · 2 live',JSON.stringify(o));
  assert.equal(contestStatus('survivor',survivor(),{now:NOW}).detail,contestStatus('survivor',survivor({}),{now:NOW}).detail);
  // Counts that do not add up are not acted on: the feed's line stands.
  for(const o of [{halted:3},{halted:2,unverified:1},{halted:-1},{halted:1.5},{halted:'1'}])assert.equal(contestStatus('pickem',pickem(games(o)),{now:NOW}).detail,'12 of 16 games final · 2 live',JSON.stringify(o));
  // The note under the page's Live figure, which keeps the feed's number.
  assert.deepEqual([liveNote(pickem(games({halted:1}))),liveNote(pickem(games({unverified:1}))),liveNote(pickem(games({halted:1,unverified:1}))),liveNote(pickem(games({halted:2})))],
    ['1 halted','1 unverified','1 halted · 1 unverified','2 halted']);
  for(const snap of [null,undefined,{},{ready:false},pickem(),pickem(games({halted:0})),pickem(games({halted:3})),pickem(games({halted:1,live:'2'}))])assert.equal(liveNote(snap),'',JSON.stringify(snap)?.slice(0,60));
  // Home's other lines of totals say the same: the Quick Overview's facts and Pool Status's collapsed line.
  assert.deepEqual([gamesInPlay({live:2}),gamesInPlay({live:2,halted:1}),gamesInPlay({live:2,halted:2}),gamesInPlay({live:3,halted:1,unverified:1}),gamesInPlay({live:2,halted:3}),gamesInPlay({live:0}),gamesInPlay({live:2,halted:0}),gamesInPlay(null)],
    [['2 live'],['1 live','1 halted'],['2 halted'],['1 live','1 halted','1 unverified'],['2 live'],[],['2 live'],[]]);
  const held=pickem(games({halted:1})),facts=overviewHtml({pickem:held,survivor:survivor()},{now:NOW});
  assert.match(facts,/Games <b>12\/16<\/b> final · 1 live · 1 halted<\/span>/);assert.doesNotMatch(facts,/final · 2 live/);
  assert.equal(sectionSummary('pulse',{pickem:held,survivor:survivor()},{now:NOW}),'12/16 final · 1 live · 1 halted');
  assert.equal(sectionSummary('pulse',{pickem:pickem(),survivor:survivor()},{now:NOW}),'12/16 final · 2 live','an ordinary week is as it was');
  // The page ships a place for it, hidden until there is something to say.
  assert(HOME_PANEL.includes('<div class="metric"><span>Live</span><b id="liveCount">0</b><small class="metric-note" id="liveNote" hidden></small></div>'));
});
await check('a contest’s chip: the share card’s own status when the snapshot is ready, LOADING or UNAVAILABLE with the app’s reason when not, UNAVAILABLE when no app answered',()=>{
  assert.deepEqual(contestStatus('pickem',null),{label:'UNAVAILABLE',tone:'bad',detail:"Pick'em has not answered. Reload the page to try again.",flags:[],ready:false});
  assert.deepEqual(contestStatus('survivor',undefined).label,'UNAVAILABLE');
  assert.deepEqual(contestStatus('survivor',{ready:false,reason:'Survivor results are still loading.'}),{label:'LOADING',tone:'muted',detail:'Survivor results are still loading.',flags:[],ready:false});
  assert.deepEqual(contestStatus('pickem',{ready:false,reason:"Pick'em standings have not loaded yet."}).label,'LOADING');
  assert.deepEqual(contestStatus('pickem',{ready:false,reason:'Another week is loading. Share again once it is on screen.'}).label,'LOADING');
  assert.deepEqual(contestStatus('survivor',{ready:false,reason:'Survivor results for this week could not be loaded, so there is nothing to share yet.'}),{label:'UNAVAILABLE',tone:'bad',detail:'Survivor results for this week could not be loaded, so there is nothing to share yet.',flags:[],ready:false});
  assert.deepEqual(contestStatus('survivor',{ready:false,reason:'Survivor is not published yet: No published Survivor weeks found'}).label,'UNAVAILABLE');
  assert.deepEqual(contestStatus('pickem',{ready:false}).detail,"Pick'em has nothing to show yet.");
  const pk=contestStatus('pickem',pickem(),{now:NOW});
  assert.deepEqual([pk.label,pk.tone,pk.detail,pk.ready],['IN PROGRESS','ok','12 of 16 games final · 2 live',true]);
  assert.deepEqual(contestStatus('pickem',pickem({games:{total:16,final:16,void:0,live:0,remaining:0},entries:pickem().entries.map(e=>({...e,left:0,w:e.w+4}))}),{now:NOW}).label,'FINAL');
  assert.equal(contestStatus('pickem',pickem({feed:{...pickem().feed,fetchedAt:iso(NOW-45000)}}),{now:NOW}).label,'DELAYED');
  assert.equal(contestStatus('pickem',pickem({hold:true}),{now:NOW}).label,'ON HOLD');
  const sv=contestStatus('survivor',survivor(),{now:NOW});
  assert.deepEqual([sv.label,sv.tone,sv.detail,sv.ready],['LIVE','ok','8 entries pending',true]);
  assert.equal(contestStatus('survivor',survivor({feed:{at:NOW-50000,failed:false,interval:60000}}),{now:NOW}).label,'LIVE','50 s old at a 60 s interval is live on Home');
  assert.equal(contestStatus('survivor',survivor({feed:{at:NOW-100000,failed:false,interval:60000}}),{now:NOW}).label,'DELAYED');
  assert.equal(contestStatus('survivor',survivor({feed:{at:NOW-50000,failed:false}}),{now:NOW}).label,'DELAYED','without an interval the 30 s limit stands');
  assert.equal(contestStatus('survivor',survivor({feed:{at:NOW-6000,failed:true,interval:60000}}),{now:NOW}).label,'RESULT FEED UNAVAILABLE');
  assert.equal(contestStatus('survivor',survivor({publishedStale:true}),{now:NOW}).label,'PUBLISHED DATA STALE');
  assert.deepEqual(contestStatus('survivor',survivor({flags:['1 TEAM RESULT UNVERIFIED']}),{now:NOW}).flags,['1 TEAM RESULT UNVERIFIED']);
  assert.equal(contestStatus('pickem',{ready:true,contest:'pickem'},{now:NOW}).label,'UNAVAILABLE','a snapshot that cannot be read never throws');
});
await check('ages, leaders and the spotlight game read as the page says them',()=>{
  assert.deepEqual([formatAge(NOW-1000,NOW),formatAge(NOW-5000,NOW),formatAge(NOW-59000,NOW),formatAge(NOW-60000,NOW),formatAge(NOW-3599000,NOW),formatAge(NOW-7200000,NOW),formatAge(NaN,NOW),formatAge(NOW+5000,NOW)],
    ['just now','5s ago','59s ago','1m ago','59m ago','2h ago','age unknown','just now']);
  assert.equal(leaderText(pickem()),'D.C. 10–2');
  assert.equal(leaderText(pickem({entries:pickem().entries.map((e,i)=>({...e,groupRank:i<2?1:i+1,leader:i<2,w:i<2?10:e.w,l:i<2?2:e.l}))})),'D.C. / JC 10–2');
  assert.equal(leaderText({entries:[]}),'—');
  assert.equal(spotlightText(pickem().spotlight),'KC 17–14 BUF · 3rd 7:41');
  assert.equal(spotlightText({away:'DEN',home:'KC',status:'Sun 4:25 PM',live:false,final:false,awayScore:null,homeScore:null}),'DEN @ KC · Sun 4:25 PM');
  assert.equal(spotlightText({away:'DEN',home:'KC',status:'VOID',live:false,final:true,awayScore:24,homeScore:17}),'DEN 24–17 KC · VOID');
  assert.equal(spotlightText(null),'');
});
await check('the collapsed summaries come from the same snapshots as the expanded sections: both chips, the leader, the field’s counts with the spotlight entrant, the slate, the race and the game',()=>{
  const both={pickem:pickem(),survivor:survivor()},o={now:NOW};
  assert.deepEqual(SUMMARISED.map(id=>sectionSummary(id,both,o)),["Pick'em IN PROGRESS · Survivor LIVE",'D.C. 10–2','42 of 120 remaining · 8 pending · DJS OUT','KC 17–14 BUF · 3rd 7:41','D.C. ALIVE · JC ALIVE · DJS ALIVE · Thaddeus OUT','12/16 final · 2 live']);
  assert.deepEqual(['alerts','insights'].map(id=>sectionSummary(id,both,o)),['',''],'Pool Alerts and the Field Report write their own lines');
  assert.equal(sectionSummary('pulse',{pickem:pickem({games:{total:16,final:11,void:1,live:0,remaining:4}})},o),'11/16 final · 1 void · 4 left');
  assert.equal(sectionSummary('pulse',{pickem:pickem({games:{total:16,final:16,void:0,live:0,remaining:0}})},o),'16/16 final');
  assert.equal(sectionSummary('survivor',{survivor:survivor({counts:{...survivor().counts,pending:0}})},o),'42 of 120 remaining · DJS OUT');
  assert.equal(sectionSummary('survivor',{survivor:survivor({tracked:survivor().tracked.filter(t=>t.name!=='DJS')})},o),'42 of 120 remaining · 8 pending');
  assert.equal(sectionSummary('scenarios',{pickem:pickem({race:null})},o),'—');
  assert.equal(sectionSummary('games',{pickem:pickem({spotlight:null})},o),'No games');
  const loading={pickem:{ready:false,reason:'Scores for this week are still loading.'},survivor:{ready:false,reason:'Survivor results for this week could not be loaded, so there is nothing to share yet.'}};
  assert.deepEqual(SUMMARISED.map(id=>sectionSummary(id,loading,o)),["Pick'em LOADING · Survivor UNAVAILABLE",'Loading…','Unavailable','Loading…','Loading…','Loading…']);
  assert.deepEqual(SUMMARISED.map(id=>sectionSummary(id,{},o)),["Pick'em UNAVAILABLE · Survivor UNAVAILABLE",'Unavailable','Unavailable','Unavailable','Unavailable','Unavailable']);
  assert.equal(sectionSummary('nope',both,o),'');
});
await check('the Quick Overview markup: each contest its own panel, chip, week and revision, facts and (only when it says more) the chip’s detail; names are escaped',()=>{
  const html=overviewHtml({pickem:pickem(),survivor:survivor()},{now:NOW});
  assert.match(html,/^<div class="dash-contest dash-contest-pickem" data-dash-contest="pickem"><div class="dash-contest-head"><span class="dash-contest-name">Pick&#39;em<\/span><span class="dash-status tone-ok">IN PROGRESS<\/span><\/div><div class="dash-contest-line">Week 5 · revision 2 · data 8s ago<\/div><div class="dash-contest-facts"><span>Leader <b>D.C. 10–2<\/b><\/span><span>Field <b>87<\/b> entries<\/span><span>Games <b>12\/16<\/b> final · 2 live<\/span><\/div><\/div>/);
  assert.match(html,/<div class="dash-contest dash-contest-survivor" data-dash-contest="survivor"><div class="dash-contest-head"><span class="dash-contest-name">Survivor<\/span><span class="dash-status tone-ok">LIVE<\/span><\/div><div class="dash-contest-line">Week 5 · revision 7 · results 6s ago<\/div><div class="dash-contest-facts"><span>Remaining <b>42<\/b> of 120<\/span><span>Pending <b>8<\/b><\/span><span>DJS <span class="status-pill survivor-out">OUT<\/span><\/span><\/div><\/div>$/);
  assert(!html.includes('dash-contest-note'),'a clean IN PROGRESS adds no note');
  const warned=overviewHtml({pickem:pickem({feed:{...pickem().feed,failed:true}}),survivor:survivor({publishedStale:true})},{now:NOW});
  assert.match(warned,/tone-bad">FEED UNAVAILABLE<\/span>[\s\S]*<div class="dash-contest-note">Score feed unavailable · last verified \d{1,2}:\d{2} [AP]M · 12 of 16 games final · 2 live<\/div>/,'the page shows the time in the device’s own zone');
  assert.match(warned,/tone-warn">PUBLISHED DATA STALE<\/span>[\s\S]*<div class="dash-contest-note">Newest publication not verified · revision 7 shown · 8 entries pending<\/div>/);
  const unpublished=overviewHtml({pickem:pickem({fieldSize:null,entries:pickem().entries.map(e=>({...e,field:null}))}),survivor:null},{now:NOW});
  assert(unpublished.includes('<span>Field <b>not published</b></span>'));
  assert.match(unpublished,/dash-contest-survivor[\s\S]*tone-bad">UNAVAILABLE<\/span><\/div><div class="dash-contest-line">—<\/div><div class="dash-contest-note">Survivor has not answered\. Reload the page to try again\.<\/div>/);
  assert(!/<div class="dash-contest-facts">/.test(unpublished.split('dash-contest-survivor')[1]),'no facts without a snapshot');
  const loading=overviewHtml({pickem:{ready:false,reason:'Scores for this week are still loading.'},survivor:{ready:false,reason:'Survivor results are still loading.'}},{now:NOW});
  assert.equal((loading.match(/tone-muted">LOADING<\/span>/g)||[]).length,2);
  const hostile=overviewHtml({pickem:pickem({entries:pickem().entries.map((e,i)=>i?e:{...e,name:'<img src=x onerror=alert(1)>'})}),survivor:survivor({tracked:[tracked('DJS','ALIVE','<b>','x')]})},{now:NOW});
  assert(!hostile.includes('<img')&&hostile.includes('&lt;img src=x onerror=alert(1)&gt;'),'names are escaped');
});
await check('the Survivor Quick View markup: the four counts, the tracked rows as badges (with their reasons when detailed), the week’s own status; nothing is shown as zero before results load',()=>{
  const compact=survivorQuickViewHtml(survivor(),{density:'compact',now:NOW});
  assert.match(compact,/^<div class="dash-survivor-metrics"><div class="dash-metric"><span>Total field<\/span><b>120<\/b><\/div><div class="dash-metric"><span>Remaining<\/span><b>42<\/b><\/div><div class="dash-metric"><span>Pending<\/span><b>8<\/b><\/div><div class="dash-metric"><span>Submissions<\/span><b>50<\/b><\/div><\/div>/);
  assert.match(compact,/<div class="dash-entrant"><span class="dash-entrant-name">D\.C\.<\/span><span class="dash-entrant-pick">KC<\/span><span class="dash-entrant-status"><span class="status-pill survivor-alive">ALIVE<\/span><\/span><\/div><div class="dash-entrant"><span class="dash-entrant-name">DJS<\/span><span class="dash-entrant-pick">BUF<\/span><span class="dash-entrant-status"><span class="status-pill survivor-out">OUT<\/span><\/span><\/div><div class="dash-entrant"><span class="dash-entrant-name">Thaddeus<\/span><span class="dash-entrant-pick">SF<\/span><span class="dash-entrant-status"><span class="status-pill survivor-pending">PENDING<\/span><\/span><\/div>/);
  assert.match(compact,/<div class="dash-survivor-status"><span class="dash-status tone-ok">LIVE<\/span><span>Week 5 · revision 7 · 8 entries pending · results 6s ago<\/span><\/div>$/);
  assert(!compact.includes('dash-entrant-reason')&&!compact.includes('dash-survivor-note'));
  const detailed=survivorQuickViewHtml(survivor({counts:{...survivor().counts,awaitingRuling:1,onHold:0,active:41},flags:['1 TEAM RESULT AWAITING RULING']}),{density:'detailed',now:NOW});
  assert.deepEqual([...detailed.matchAll(/<small class="dash-entrant-reason">([^<]*)<\/small>/g)].map(m=>m[1]),['Alive through Week 5','BUF lost in Week 3','Week 5 game pending']);
  assert.match(detailed,/<p class="dash-survivor-note">50 submitted · 50 legal picks · 78 out \(12 this week\) · 1 awaiting a ruling · 1 TEAM RESULT AWAITING RULING<\/p>$/);
  const states=survivorQuickViewHtml(survivor({tracked:[tracked('D.C.','RULING','KC','Awaiting a pool ruling'),tracked('DJS','ALIVE',null,'Advanced by ruling',true),tracked('Thaddeus','HOLD','SF','Ruling data unusable')]}),{now:NOW});
  assert.match(states,/survivor-pending">RULING<\/span>/);assert.match(states,/<span class="dash-entrant-pick none">NO PICK<\/span><span class="dash-entrant-status"><span class="status-pill survivor-alive">ALIVE<\/span><span class="status-pill survivor-review">UNDER REVIEW<\/span><\/span>/);assert.match(states,/survivor-hold">HOLD<\/span>/);
  for(const [snapshot,label,detail] of [[null,'UNAVAILABLE','Survivor has not answered. Reload the page to try again.'],[{ready:false,reason:'Survivor results are still loading.'},'LOADING','Survivor results are still loading.'],[{ready:false,reason:'Survivor is not published yet: No published Survivor weeks found'},'UNAVAILABLE','Survivor is not published yet: No published Survivor weeks found']]){
    const html=survivorQuickViewHtml(snapshot,{now:NOW});
    assert.equal(html,`<div class="dash-survivor-empty"><span class="dash-status tone-${label==='LOADING'?'muted':'bad'}">${label}</span><p>${detail}</p></div>`);
    assert(!/\b0\b/.test(html),'no zero');
  }
  const hostile=survivorQuickViewHtml(survivor({tracked:[tracked('<script>x</script>','ALIVE','KC','<i>r</i>')]}),{density:'detailed',now:NOW});
  assert(!hostile.includes('<script>')&&hostile.includes('&lt;script&gt;')&&hostile.includes('&lt;i&gt;r&lt;/i&gt;'));
});

// ---- A small DOM: elements with attributes, classList, dataset, hidden, disabled, checked, value, textContent and innerHTML
// (parsed), simple selectors (tag, #id, .class, [attr], [attr="value"], compounds and descendants), events that bubble to the
// document, focus and dialogs. Only what home-dashboard.js and share-ui.js use.
const VOID=new Set(['img','input','br','hr','meta','link','path','source','wbr']);
const decode=s=>s.replace(/&amp;|&lt;|&gt;|&quot;|&#39;/g,m=>({'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"}[m]));
const encode=s=>String(s).replace(/[&<>]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[m]));
const kebab=k=>k.replace(/[A-Z]/g,m=>'-'+m.toLowerCase());
class TextNode{constructor(text){this.nodeType=3;this.text=text;this.parent=null}get textContent(){return this.text}}
class ClassList{
  constructor(node){this.node=node}
  get list(){return (this.node.getAttribute('class')||'').split(/\s+/).filter(Boolean)}
  set(list){this.node.setAttribute('class',list.join(' '))}
  contains(c){return this.list.includes(c)}
  add(...cs){const l=this.list;for(const c of cs)if(!l.includes(c))l.push(c);this.set(l)}
  remove(...cs){this.set(this.list.filter(c=>!cs.includes(c)))}
  toggle(c,force){const has=this.contains(c),want=force===undefined?!has:!!force;if(want&&!has)this.add(c);if(!want&&has)this.remove(c);return want}
}
function callListeners(node,event){for(const l of (node.listeners.get(event.type)||[]).slice()){if(l.once)node.listeners.set(event.type,node.listeners.get(event.type).filter(x=>x!==l));l.fn.call(node,event)}}
class Element{
  constructor(tag,doc){
    this.nodeType=1;this.localName=tag.toLowerCase();this.tagName=this.localName.toUpperCase();this.doc=doc;this.children=[];this.parent=null;this.attrs=new Map();this.listeners=new Map();this.classList=new ClassList(this);
    this.dataset=new Proxy({},{get:(_,k)=>typeof k==='string'?(this.getAttribute('data-'+kebab(k))??undefined):undefined,set:(_,k,v)=>{this.setAttribute('data-'+kebab(k),String(v));return true},has:(_,k)=>this.hasAttribute('data-'+kebab(k))});
    if(this.localName==='dialog'){this.showModal=()=>{this.open=true};this.close=()=>{if(!this.open)return;this.open=false;this.dispatchEvent({type:'close',bubbles:false})}}
    if(this.localName==='canvas'){this.getContext=()=>recorder();this.toBlob=(cb,type)=>{setTimeout(()=>cb(new Blob(['PNG-BYTES'],{type})))}}
    if(this.localName==='a')this.click=()=>{};
  }
  setAttribute(k,v){this.attrs.set(k,String(v))}getAttribute(k){return this.attrs.has(k)?this.attrs.get(k):null}hasAttribute(k){return this.attrs.has(k)}removeAttribute(k){this.attrs.delete(k)}
  get id(){return this.getAttribute('id')||''}set id(v){this.setAttribute('id',v)}
  get className(){return this.getAttribute('class')||''}set className(v){this.setAttribute('class',v)}
  get hidden(){return this.hasAttribute('hidden')}set hidden(v){if(v)this.setAttribute('hidden','');else this.removeAttribute('hidden')}
  get disabled(){return this.hasAttribute('disabled')}set disabled(v){if(v)this.setAttribute('disabled','');else this.removeAttribute('disabled')}
  get checked(){return this.hasAttribute('checked')}set checked(v){if(v)this.setAttribute('checked','');else this.removeAttribute('checked')}
  get open(){return this.hasAttribute('open')}set open(v){if(v)this.setAttribute('open','');else this.removeAttribute('open')}
  get value(){return this._value??this.getAttribute('value')??''}set value(v){this._value=String(v)}
  appendChild(c){if(c.parent)c.parent.children=c.parent.children.filter(x=>x!==c);c.parent=this;this.children.push(c);return c}
  append(...cs){for(const c of cs)this.appendChild(typeof c==='string'?new TextNode(c):c)}
  remove(){if(this.parent){this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null}}
  replaceChildren(...cs){for(const c of this.children)c.parent=null;this.children=[];this.append(...cs)}
  get textContent(){return this.children.map(c=>c.textContent).join('')}
  set textContent(v){this.replaceChildren();if(v!==''&&v!=null)this.appendChild(new TextNode(String(v)))}
  get innerHTML(){return this.children.map(serialize).join('')}
  set innerHTML(html){this.replaceChildren();for(const c of parse(String(html),this.doc))this.appendChild(c)}
  get elements(){const out=[];(function walk(n){for(const c of n.children)if(c.nodeType===1){out.push(c);walk(c)}})(this);return out}
  querySelectorAll(sel){return this.elements.filter(e=>matchesSelector(e,sel))}
  querySelector(sel){return this.querySelectorAll(sel)[0]||null}
  matches(sel){return matchesSelector(this,sel)}
  closest(sel){let n=this;while(n&&n.nodeType===1){if(n.matches(sel))return n;n=n.parent}return null}
  addEventListener(type,fn,options){const list=this.listeners.get(type)||[];list.push({fn,once:!!(options&&options.once)});this.listeners.set(type,list)}
  removeEventListener(type,fn){this.listeners.set(type,(this.listeners.get(type)||[]).filter(l=>l.fn!==fn))}
  dispatchEvent(event){
    try{if(event.target==null)event.target=this}catch{}
    for(let node=this;node;node=node.parent){callListeners(node,event);if(event.bubbles===false||event.cancelBubble)return !event.defaultPrevented}
    callListeners(this.doc,event);
    return !event.defaultPrevented;
  }
  click(){this.dispatchEvent({type:'click',bubbles:true,target:this,defaultPrevented:false,preventDefault(){this.defaultPrevented=true},stopPropagation(){this.cancelBubble=true}})}
  focus(){this.doc.activeElement=this}
  blur(){if(this.doc.activeElement===this)this.doc.activeElement=null}
}
function matchesCompound(el,compound){
  const re=/([a-zA-Z][\w-]*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g;let m,any=false;
  while((m=re.exec(compound))){
    any=true;
    if(m[1]){if(el.localName!==m[1].toLowerCase())return false}
    else if(m[2]){if(el.id!==m[2])return false}
    else if(m[3]){if(!el.classList.contains(m[3]))return false}
    else if(m[4]){if(!el.hasAttribute(m[4]))return false;if(m[5]!==undefined&&el.getAttribute(m[4])!==m[5])return false}
  }
  return any;
}
function matchesSelector(el,selector){
  return String(selector).split(',').some(s=>{
    const parts=s.trim().split(/\s+/);let node=el;
    if(!matchesCompound(node,parts[parts.length-1]))return false;
    for(let k=parts.length-2;k>=0;k--){node=node.parent;while(node&&node.nodeType===1&&!matchesCompound(node,parts[k]))node=node.parent;if(!node||node.nodeType!==1)return false}
    return true;
  });
}
const serialize=n=>n.nodeType===3?encode(n.text):`<${n.localName}${[...n.attrs].map(([k,v])=>v===''?` ${k}`:` ${k}="${v.replace(/"/g,'&quot;')}"`).join('')}>${VOID.has(n.localName)?'':n.children.map(serialize).join('')+`</${n.localName}>`}`;
function parse(html,doc){
  const root=[],stack=[];let i=0;
  const push=n=>{if(stack.length){stack[stack.length-1].children.push(n);n.parent=stack[stack.length-1]}else root.push(n)};
  while(i<html.length){
    if(html.startsWith('<!--',i)){const end=html.indexOf('-->',i);i=end<0?html.length:end+3;continue}
    if(html[i]==='<'){
      const end=html.indexOf('>',i);let tag=html.slice(i+1,end);i=end+1;
      if(tag.startsWith('/')){const name=tag.slice(1).trim().toLowerCase();for(let k=stack.length-1;k>=0;k--)if(stack[k].localName===name){stack.length=k;break}continue}
      const selfClosing=tag.trim().endsWith('/');if(selfClosing)tag=tag.trim().slice(0,-1);
      const m=/^([a-zA-Z][\w-]*)\s*([\s\S]*)$/.exec(tag.trim()),el=new Element(m[1],doc),attrs=/([^\s=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g;let a;
      while((a=attrs.exec(m[2])))el.setAttribute(a[1],decode(a[2]??a[3]??a[4]??''));
      push(el);if(!selfClosing&&!VOID.has(el.localName))stack.push(el);
    }else{const next=html.indexOf('<',i),text=html.slice(i,next<0?html.length:next);i=next<0?html.length:next;if(text)push(new TextNode(decode(text)))}
  }
  return root;
}
// A Canvas 2D stand-in for share-ui.js's PNG export, as in share-card.test.mjs.
function recorder(){
  let font='10px sans-serif';
  return{fillStyle:'#000',strokeStyle:'#000',lineWidth:1,textAlign:'start',textBaseline:'alphabetic',letterSpacing:'0px',globalAlpha:1,lineCap:'butt',lineJoin:'miter',shadowColor:'',shadowBlur:0,shadowOffsetY:0,
    get font(){return font},set font(v){font=v},
    measureText(text){const size=Number(/(\d+(?:\.\d+)?)px/.exec(font)[1]);return{width:String(text).length*size*0.6}},
    fillText(){},strokeText(){},save(){},restore(){},translate(){},scale(){},beginPath(){},moveTo(){},lineTo(){},arcTo(){},arc(){},rect(){},closePath(){},fill(){},stroke(){},clip(){},fillRect(){},
    createLinearGradient(){return{addColorStop(){}}},createRadialGradient(){return{addColorStop(){}}}};
}
function makeDocument(html){
  const doc={listeners:new Map(),activeElement:null,
    createElement:tag=>new Element(tag,doc),
    getElementById:id=>doc.body.elements.find(e=>e.id===id)||null,
    querySelectorAll:sel=>doc.body.querySelectorAll(sel),querySelector:sel=>doc.body.querySelector(sel),
    addEventListener(type,fn,options){const list=doc.listeners.get(type)||[];list.push({fn,once:!!(options&&options.once)});doc.listeners.set(type,list)},
    removeEventListener(type,fn){doc.listeners.set(type,(doc.listeners.get(type)||[]).filter(l=>l.fn!==fn))},
    dispatchEvent(event){try{if(event.target==null)event.target=doc}catch{}callListeners(doc,event);return !event.defaultPrevented},
    execCommand:()=>false};
  doc.body=new Element('body',doc);doc.body.innerHTML=html;doc.body.dataset.view='home';
  return doc;
}
let instance=0;
// A Home page: the real Home panel, the two apps as listeners (answering a share request with their fixture, or null for an
// app that is not there), storage as configured, and the dashboard module booted on it; share-ui.js too when asked.
async function page({pickemAnswer=()=>pickemFresh(),survivorAnswer=()=>survivorFresh(),storage='ok',stored=null,legacy=null,survivorArchived=false,withShareUi=false}={}){
  const doc=makeDocument(HOME_PANEL);
  if(survivorArchived)doc.body.dataset.survivorArchived='true';
  globalThis.document=doc;
  globalThis.location={href:'https://example.test/nfl-pool/?view=home',search:'?view=home'};
  Object.defineProperty(globalThis,'navigator',{value:{},configurable:true,writable:true});
  const store=new Map(),writes=[];
  if(stored!==null)store.set(STORAGE_KEY,typeof stored==='string'?stored:JSON.stringify(stored));
  if(legacy!==null)store.set(LEGACY_STORAGE_KEY,typeof legacy==='string'?legacy:JSON.stringify(legacy));
  const localStorage=storage==='absent'?undefined:storage==='throws'?{getItem(){throw new Error('denied')},setItem(){throw new Error('denied')}}
    :{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>{writes.push([k,String(v)]);store.set(k,String(v))},removeItem:k=>store.delete(k)};
  if(localStorage)globalThis.localStorage=localStorage;else delete globalThis.localStorage;
  const answers={pickem:pickemAnswer,survivor:survivorAnswer};
  doc.addEventListener('poolcenter:share',e=>{const answer=answers[e.detail.contest];if(answer)e.detail.snapshot=answer()});
  const timers=[],realSetInterval=globalThis.setInterval,realSetTimeout=globalThis.setTimeout;
  globalThis.setInterval=(fn,ms)=>{timers.push(['setInterval',ms]);return 0};
  globalThis.setTimeout=(fn,ms,...a)=>{if(ms>0)timers.push(['setTimeout',ms]);return realSetTimeout(fn,ms,...a)};
  try{
    if(withShareUi)await import(`./share-ui.js?dash=${++instance}`);
    await import(`./home-dashboard.js?instance=${++instance}`);
  }finally{globalThis.setInterval=realSetInterval;globalThis.setTimeout=realSetTimeout}
  await flush();
  return{doc,store,writes,answers,timers,
    section:id=>doc.querySelector(`[data-dash-section="${id}"]`),toggle:id=>doc.querySelector(`[data-dash-toggle="${id}"]`),body:id=>doc.getElementById(`dash-${id}-body`),
    summary:id=>doc.querySelector(`[data-dash-summary="${id}"]`).textContent,
    order:()=>doc.getElementById('dashSections').children.filter(c=>c.nodeType===1).map(c=>c.dataset.dashSection),
    update:contest=>doc.dispatchEvent(new CustomEvent('poolcenter:update',{detail:{contest}})),
    prefs:()=>JSON.parse(store.get(STORAGE_KEY)||'null'),
    panel:()=>doc.getElementById('dashPanel'),customize:()=>doc.querySelector('[data-dash-customize]'),
    text:sel=>doc.querySelector(sel)?.textContent??null,
    shareDialog:()=>doc.body.children.find(n=>n.nodeType===1&&n.localName==='dialog'&&n.classList.contains('share-dialog'))||null};
}
const change=node=>node.dispatchEvent({type:'change',bubbles:true,target:node,defaultPrevented:false,preventDefault(){},stopPropagation(){}});

// ---- The page part.
await check('boot: the default layout on the real Home panel markup, nothing written, no timer started, the Customize button shown, the apps’ elements still in place',async()=>{
  const p=await page();
  assert.deepEqual(p.order(),DEFAULT_ORDER);
  for(const id of ['overview','standings','alerts','survivor','games']){assert.equal(p.body(id).hidden,false,id);assert.equal(p.toggle(id).getAttribute('aria-expanded'),'true',id);assert.equal(p.section(id).classList.contains('is-collapsed'),false,id)}
  for(const id of DEFAULT_COLLAPSED){assert.equal(p.body(id).hidden,true,id);assert.equal(p.toggle(id).getAttribute('aria-expanded'),'false',id);assert.equal(p.section(id).classList.contains('is-collapsed'),true,id)}
  assert(DEFAULT_ORDER.every(id=>!p.section(id).hidden),'nothing hidden');
  assert.equal(p.doc.getElementById('dashSections').dataset.dashDensity,'compact');
  assert.equal(p.customize().hidden,false);
  assert.deepEqual(p.writes,[],'nothing is written until a choice is made');
  assert.deepEqual(p.timers,[],'no timer: the apps say when something changed');
  for(const id of ['leaderName','leaderRecord','finals','homeStandings','pulseWeek','entryCount','progressBar','tbNote','scenarioCount','raceList','homeGamePreview'])assert(p.doc.getElementById(id),`#${id} stays for weekly-app.js`);
  assert.equal(p.doc.getElementById('homeStandings').closest('[data-dash-section]').dataset.dashSection,'standings');
  assert.equal(p.doc.getElementById('raceList').closest('[data-dash-section]').dataset.dashSection,'scenarios');
  assert.equal(p.doc.getElementById('homeGamePreview').closest('[data-dash-section]').dataset.dashSection,'games');
  assert.equal(p.doc.getElementById('leaderName').closest('[data-dash-section]').dataset.dashSection,'overview');
  // Pool Alerts and the Field Report are sections other modules fill: their elements stay where those modules look.
  // (Elements are compared with ===: a failed assert.equal would try to print the whole document.)
  const alerts=p.section('alerts');
  assert.equal(alerts.getAttribute('aria-label'),'Pool Alerts','the Pool Alerts card, as pool-alerts.mjs and push-client.mjs look for it, is the alerts section');
  for(const id of ['poolAlertsTitle','poolAlertsNote','poolAlertsLink'])assert(p.doc.getElementById(id).closest('[data-dash-section]')===alerts,`#${id} stays in the Pool Alerts card`);
  assert.equal(alerts.querySelectorAll('.pa-body').length,1,'one body for pool-alerts.mjs and push-client.mjs to fill');
  assert(alerts.querySelector('.pa-body').closest('.dash-body')===p.body('alerts'),'the alert controls fold; the headline does not');
  assert(p.doc.getElementById('poolAlertsTitle').closest('.dash-body')===null,'the latest release stays in view when the section is folded');
  assert(alerts.querySelector('[data-dash-summary]')===null,'the dashboard writes no line of its own for Pool Alerts');
  assert(p.section('insights').querySelector('[data-insights="brief"]').closest('.dash-body')===p.body('insights'),'the Field Report folds');
  assert(p.section('insights').querySelector('[data-dash-summary]')===null,'insights.js writes the Field Report line');
  assert(p.section('insights').querySelector('[data-insights-summary]')!==null);
});
await check('a group whose Survivor run has ended boots with Survivor Quick View last and folded, in every layout it has not arranged itself',async()=>{
  const p=await page({survivorArchived:true});
  assert.deepEqual(p.order(),ARCHIVED_ORDER);
  assert.equal(p.body('survivor').hidden,true);assert.equal(p.toggle('survivor').getAttribute('aria-expanded'),'false');
  for(const id of ['overview','standings','alerts','games'])assert.equal(p.body(id).hidden,false,id);
  assert.deepEqual(p.writes,[]);
  p.toggle('survivor').click();assert.equal(p.body('survivor').hidden,false,'it opens like any other section');
  assert.deepEqual(p.prefs(),{...defaultPreferences(ARCHIVED),collapsed:DEFAULT_COLLAPSED});
  const kept=await page({survivorArchived:true,stored:{...defaultPreferences(),order:DEFAULT_ORDER,collapsed:[]}});
  assert.deepEqual(kept.order(),DEFAULT_ORDER,'an arrangement the participant saved is kept as saved');assert.equal(kept.body('survivor').hidden,false);
});
await check('the page part annotates the Live figure and the Pick’em chip with a halted game as the apps announce it, and clears them when it is over',async()=>{
  const p=await page();
  const note=()=>p.doc.getElementById('liveNote');
  assert.deepEqual([note().textContent,note().hidden],['',true],'an ordinary week: nothing under the Live figure');
  p.answers.pickem=()=>pickemFresh({games:{total:16,final:12,void:0,live:2,remaining:4,halted:1}});p.update('pickem');
  assert.deepEqual([note().textContent,note().hidden],['1 halted',false]);
  assert.equal(p.text('[data-dash-contest="pickem"] .dash-contest-facts'),'Leader D.C. 10–2Field 87 entriesGames 12/16 final · 1 live · 1 halted');
  assert.equal(p.summary('pulse'),'12/16 final · 1 live · 1 halted');
  assert.equal(p.doc.getElementById('liveCount').textContent,'0','the Live figure itself is the page’s: this module leaves its text as the page wrote it');
  p.answers.pickem=()=>pickemFresh();p.update('pickem');
  assert.deepEqual([note().textContent,note().hidden],['',true],'the game is over or resumed: the note goes');
  assert.equal(p.summary('pulse'),'12/16 final · 2 live');
});
await check('the Quick Overview and the Survivor Quick View show the snapshots the apps answer with, each contest its own, and follow each app’s poolcenter:update',async()=>{
  const p=await page();
  assert.equal(p.text('[data-dash-contest="pickem"] .dash-status'),'IN PROGRESS');
  assert.match(p.text('[data-dash-contest="pickem"] .dash-contest-line'),/^Week 5 · revision 2 · data (just now|\ds ago)$/);
  assert.equal(p.text('[data-dash-contest="pickem"] .dash-contest-facts'),'Leader D.C. 10–2Field 87 entriesGames 12/16 final · 2 live');
  assert.equal(p.text('[data-dash-contest="survivor"] .dash-status'),'LIVE');
  assert.match(p.text('[data-dash-contest="survivor"] .dash-contest-line'),/^Week 5 · revision 7 · results (just now|\ds ago)$/);
  assert.equal(p.text('[data-dash-contest="survivor"] .dash-contest-facts'),'Remaining 42 of 120Pending 8DJS OUT');
  assert.deepEqual(SUMMARISED.map(id=>p.summary(id)),["Pick'em IN PROGRESS · Survivor LIVE",'D.C. 10–2','42 of 120 remaining · 8 pending · DJS OUT','KC 17–14 BUF · 3rd 7:41','D.C. ALIVE · JC ALIVE · DJS ALIVE · Thaddeus OUT','12/16 final · 2 live']);
  const sv=p.doc.getElementById('dashSurvivor');
  assert.deepEqual(sv.querySelectorAll('.dash-metric b').map(b=>b.textContent),['120','42','8','50']);
  assert.deepEqual(sv.querySelectorAll('.dash-entrant').map(r=>[r.querySelector('.dash-entrant-name').textContent,r.querySelector('.dash-entrant-pick').textContent,r.querySelector('.status-pill').textContent]),[['D.C.','KC','ALIVE'],['DJS','BUF','OUT'],['Thaddeus','SF','PENDING']]);
  assert.equal(sv.querySelectorAll('.dash-entrant-reason').length,0,'compact: no reasons');
  assert.equal(sv.querySelector('.dash-survivor-status .dash-status').textContent,'LIVE');
  // Survivor publishes a new week: its half moves on, Pick'em keeps its own week and revision.
  p.answers.survivor=()=>survivorFresh({week:6,revision:1,counts:{...survivor().counts,active:30,out:90},tracked:[tracked('D.C.','OUT','KC','KC lost in Week 6'),tracked('DJS','ALIVE','PIT','Alive through Week 6'),tracked('Thaddeus','OUT','SF','SF lost in Week 5')]});
  p.update('survivor');
  assert.match(p.text('[data-dash-contest="survivor"] .dash-contest-line'),/^Week 6 · revision 1/);
  assert.match(p.text('[data-dash-contest="pickem"] .dash-contest-line'),/^Week 5 · revision 2/,"Pick'em keeps its own week");
  assert.equal(p.summary('survivor'),'30 of 120 remaining · 8 pending · DJS ALIVE');
  assert.equal(p.summary('overview'),"Pick'em IN PROGRESS · Survivor LIVE");
  assert.deepEqual(sv.querySelectorAll('.dash-entrant .status-pill').map(x=>x.textContent),['OUT','ALIVE','OUT']);
  // Pick'em moves to a later week on its own.
  p.answers.pickem=()=>pickemFresh({week:6,revision:1,games:{total:14,final:0,void:0,live:0,remaining:14},entries:pickem().entries.map((e,i)=>({...e,w:0,l:0,left:14,groupRank:1,leader:true,field:null})),fieldSize:null,spotlight:{away:'DEN',home:'KC',status:'Sun 4:25 PM',live:false,final:false,awayScore:null,homeScore:null}});
  p.update('pickem');
  assert.match(p.text('[data-dash-contest="pickem"] .dash-contest-line'),/^Week 6 · revision 1/);
  assert.equal(p.text('[data-dash-contest="pickem"] .dash-contest-facts'),'Tracked D.C. / JC / DJS / Thaddeus 0–0Field not publishedGames 0/14 final','nothing is final, so the entries are tracked: nobody leads yet');
  assert.deepEqual([p.summary('standings'),p.summary('pulse'),p.summary('games')],['D.C. / JC / DJS / Thaddeus 0–0','0/14 final · 14 left','DEN @ KC · Sun 4:25 PM']);
  assert.match(p.text('[data-dash-contest="survivor"] .dash-contest-line'),/^Week 6 · revision 1/,'Survivor keeps its own');
  p.doc.dispatchEvent(new CustomEvent('poolcenter:update',{detail:{contest:'admin'}}));
  assert.equal(p.summary('standings'),'D.C. / JC / DJS / Thaddeus 0–0','an unknown announcement changes nothing');
});
await check('Survivor failing, not yet loaded or absent leaves the Pick’em sections untouched and never shows unloaded results as zero; Pick’em not ready leaves Survivor’s section untouched',async()=>{
  const p=await page({survivorAnswer:()=>({ready:false,reason:'Survivor results are still loading.'})});
  assert.equal(p.text('[data-dash-contest="survivor"] .dash-status'),'LOADING');assert.equal(p.text('[data-dash-contest="survivor"] .dash-contest-note'),'Survivor results are still loading.');
  assert.equal(p.doc.getElementById('dashSurvivor').querySelectorAll('.dash-metric').length,0,'no counts, so no zeros');
  assert.equal(p.text('#dashSurvivor .dash-status'),'LOADING');assert.equal(p.text('#dashSurvivor p'),'Survivor results are still loading.');
  assert.deepEqual([p.summary('overview'),p.summary('survivor'),p.summary('standings')],["Pick'em IN PROGRESS · Survivor LOADING",'Loading…','D.C. 10–2']);
  p.answers.survivor=()=>({ready:false,reason:'Survivor results for this week could not be loaded, so there is nothing to share yet.'});p.update('survivor');
  assert.equal(p.text('[data-dash-contest="survivor"] .dash-status'),'UNAVAILABLE');assert.equal(p.summary('survivor'),'Unavailable');
  p.answers.survivor=()=>null;p.update('survivor');
  assert.equal(p.text('[data-dash-contest="survivor"] .dash-status'),'UNAVAILABLE');assert.match(p.text('#dashSurvivor p'),/^Survivor has not answered/);
  p.answers.survivor=()=>survivorFresh();p.update('survivor');
  assert.equal(p.text('[data-dash-contest="survivor"] .dash-status'),'LIVE','Survivor recovers');
  p.answers.survivor=()=>survivorFresh({feed:{at:Date.now()-2000,failed:true,interval:60000}});p.update('survivor');
  assert.equal(p.text('[data-dash-contest="survivor"] .dash-status'),'RESULT FEED UNAVAILABLE');
  assert.deepEqual(p.doc.getElementById('dashSurvivor').querySelectorAll('.dash-metric b').map(b=>b.textContent),['120','42','8','50'],'the last verified counts stay, labelled');
  assert.equal(p.text('[data-dash-contest="pickem"] .dash-status'),'IN PROGRESS','Pick’em throughout');
  const q=await page({pickemAnswer:()=>({ready:false,reason:'Scores for this week are still loading.'})});
  assert.equal(q.text('[data-dash-contest="pickem"] .dash-status'),'LOADING');
  assert.deepEqual([q.summary('standings'),q.summary('pulse'),q.summary('scenarios'),q.summary('games'),q.summary('survivor')],['Loading…','Loading…','Loading…','Loading…','42 of 120 remaining · 8 pending · DJS OUT']);
  const none=await page({pickemAnswer:()=>null,survivorAnswer:()=>null});
  assert.equal(none.summary('overview'),"Pick'em UNAVAILABLE · Survivor UNAVAILABLE");
  const detail={contest:'pickem',snapshot:null};none.doc.dispatchEvent(new CustomEvent('poolcenter:share',{detail}));
  assert.equal(detail.snapshot,null,'the dashboard never answers a share request itself');
});
await check('the Survivor chip on Home is LIVE within the Home refresh window (90 s at the 60 s interval the snapshot names), DELAYED past it; stale, held and failed states show as such; the Pick’em chip keeps its 30 s limit',async()=>{
  const p=await page({survivorAnswer:()=>survivorFresh({feed:{at:Date.now()-50000,failed:false,interval:60000}})});
  assert.equal(p.text('[data-dash-contest="survivor"] .dash-status'),'LIVE');
  p.answers.survivor=()=>survivorFresh({feed:{at:Date.now()-100000,failed:false,interval:60000}});p.update('survivor');
  assert.equal(p.text('[data-dash-contest="survivor"] .dash-status'),'DELAYED');assert.match(p.text('[data-dash-contest="survivor"] .dash-contest-note'),/^Results as of /);
  assert.match(p.text('#dashSurvivor .dash-survivor-status'),/^DELAYEDWeek 5 · revision 7 · Results as of .+ · 8 entries pending · results 1m ago$/);
  p.answers.survivor=()=>survivorFresh({publishedStale:true});p.update('survivor');assert.equal(p.text('[data-dash-contest="survivor"] .dash-status'),'PUBLISHED DATA STALE');
  p.answers.survivor=()=>survivorFresh({hold:true,counts:{active:0,pending:0,out:0,outThisWeek:0,submitted:0,legalPicks:0,awaitingRuling:0,onHold:120},tracked:survivor().tracked.map(t=>({...t,status:'HOLD'}))});p.update('survivor');
  assert.equal(p.text('[data-dash-contest="survivor"] .dash-status'),'ON HOLD');
  assert.deepEqual(p.doc.getElementById('dashSurvivor').querySelectorAll('.dash-entrant .status-pill').map(x=>x.textContent),['HOLD','HOLD','HOLD']);
  p.answers.pickem=()=>pickemFresh({feed:{...pickem().feed,fetchedAt:iso(Date.now()-45000)}});p.update('pickem');
  assert.equal(p.text('[data-dash-contest="pickem"] .dash-status'),'DELAYED');
  p.answers.pickem=()=>pickemFresh({feed:{...pickem().feed,fetchedAt:iso(Date.now()-2000),failed:true}});p.update('pickem');
  assert.equal(p.text('[data-dash-contest="pickem"] .dash-status'),'FEED UNAVAILABLE');assert.equal(p.summary('overview'),"Pick'em FEED UNAVAILABLE · Survivor ON HOLD");
});
await check('a tap on a section header collapses or expands it: presentation only, the apps’ elements stay, a summary shows while collapsed, and the choice is saved under the one versioned key',async()=>{
  const p=await page();
  const t=p.toggle('standings');
  assert.equal(t.localName,'button');assert.equal(t.getAttribute('type'),'button');assert.equal(t.getAttribute('aria-controls'),'dash-standings-body');
  t.click();
  assert.equal(p.body('standings').hidden,true);assert.equal(t.getAttribute('aria-expanded'),'false');assert(p.section('standings').classList.contains('is-collapsed'));
  assert(p.doc.getElementById('homeStandings'),'the standings element stays in the page for weekly-app.js to render into');
  assert.equal(p.summary('standings'),'D.C. 10–2');
  assert.deepEqual(p.prefs(),{version:2,order:DEFAULT_ORDER,hidden:[],collapsed:['standings','scenarios','pulse','insights'],density:'compact'});
  t.click();
  assert.equal(p.body('standings').hidden,false);assert.equal(t.getAttribute('aria-expanded'),'true');assert.deepEqual(p.prefs().collapsed,DEFAULT_COLLAPSED);
  p.toggle('pulse').click();assert.equal(p.body('pulse').hidden,false);assert.deepEqual(p.prefs().collapsed,['scenarios','insights']);
  p.toggle('alerts').click();assert.equal(p.body('alerts').hidden,true);assert(p.doc.getElementById('poolAlertsTitle').closest('[hidden]')===null,'folding Pool Alerts keeps its headline');p.toggle('alerts').click();
  p.toggle('overview').click();assert.equal(p.body('overview').hidden,true);assert.equal(p.summary('overview'),"Pick'em IN PROGRESS · Survivor LIVE",'the overview collapsed still says both statuses');
  assert(p.writes.length>=4&&p.writes.every(([k])=>k===STORAGE_KEY),'only the dashboard key is written');assert.equal(p.store.size,1);
  p.answers.survivor=()=>survivorFresh({counts:{...survivor().counts,active:41,out:79}});p.update('survivor');
  assert.equal(p.summary('survivor'),'41 of 120 remaining · 8 pending · DJS OUT','a collapsed or expanded section keeps following the apps');
});
await check('Customize Dashboard: show or hide, expand or collapse, move up or down, density and Restore default layout, each applied at once and saved; the Quick Overview can never be hidden',async()=>{
  const p=await page();
  p.customize().click();
  const panel=p.panel();assert.equal(panel.open,true);assert.equal(panel.getAttribute('aria-labelledby'),'dashPanelTitle');
  const rows=()=>panel.querySelectorAll('[data-dash-row]').map(r=>r.dataset.dashRow),show=id=>panel.querySelector(`[data-dash-show="${id}"]`),expand=id=>panel.querySelector(`[data-dash-expand="${id}"]`),move=(id,dir)=>panel.querySelector(`[data-dash-move="${id}"][data-dash-dir="${dir}"]`);
  assert.deepEqual(rows(),DEFAULT_ORDER);
  assert.deepEqual([show('overview').disabled,show('overview').checked,show('standings').disabled,show('standings').checked],[true,true,false,true]);
  assert.equal(panel.querySelector('label[for="dashShow-overview"]').textContent,'Quick Overview (always shown)');
  assert.deepEqual([move('overview','up').disabled,move('overview','down').disabled,move('insights','down').disabled,move('insights','up').disabled],[true,false,true,false]);
  // The layout presets: Standard is pressed on a default layout, and no preset is on a layout of the participant's own.
  const preset=id=>panel.querySelector(`[data-dash-preset="${id}"]`),pressed=()=>panel.querySelectorAll('[data-dash-preset]').filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.dataset.dashPreset),custom=()=>p.doc.getElementById('dashPresetCustom');
  assert.deepEqual(panel.querySelectorAll('[data-dash-preset]').map(b=>[b.localName,b.getAttribute('type'),b.dataset.dashPreset,b.querySelector('.dash-preset-title').textContent]),PRESETS.map(x=>['button','button',x.id,x.title]));
  assert.deepEqual(pressed(),['standard']);assert.equal(custom().hidden,true);
  assert.deepEqual(['overview','standings','pulse'].map(id=>[expand(id).textContent,expand(id).getAttribute('aria-pressed')]),[['Collapse','true'],['Collapse','true'],['Expand','false']]);
  assert.equal(p.doc.activeElement,show('overview'),'focus moves into the dialog');
  show('pulse').checked=false;change(show('pulse'));
  assert.equal(p.section('pulse').hidden,true);assert.deepEqual(p.prefs().hidden,['pulse']);
  show('pulse').checked=true;change(show('pulse'));
  assert.equal(p.section('pulse').hidden,false);assert.deepEqual(p.prefs().hidden,[]);
  move('survivor','up').click();
  assert.deepEqual(p.order(),['overview','standings','games','survivor','alerts','scenarios','pulse','insights']);assert.deepEqual(rows(),p.order());
  assert.equal(p.doc.activeElement,move('survivor','up'),'focus stays on the control after the list re-renders');
  assert.deepEqual(pressed(),[],'a layout of the participant’s own presses no preset');assert.equal(custom().hidden,false);assert.match(custom().textContent,/^Custom layout/);
  move('survivor','up').click();move('survivor','up').click();move('survivor','up').click();
  assert.deepEqual(p.order(),['survivor','overview','standings','games','alerts','scenarios','pulse','insights']);
  assert.equal(move('survivor','up').disabled,true);assert.equal(p.doc.activeElement,move('survivor','down'),'at the top, focus moves to the other direction');
  assert.deepEqual(p.prefs().order,['survivor','overview','standings','games','alerts','scenarios','pulse','insights']);
  move('insights','up').click();assert.deepEqual(p.order(),['survivor','overview','standings','games','alerts','scenarios','insights','pulse']);
  move('survivor','up').click();assert.deepEqual(p.order(),['survivor','overview','standings','games','alerts','scenarios','insights','pulse'],'a disabled move changes nothing');
  expand('standings').click();
  assert.equal(p.body('standings').hidden,true);assert.deepEqual([expand('standings').textContent,expand('standings').getAttribute('aria-pressed')],['Expand','false']);assert.equal(p.doc.activeElement,expand('standings'));
  expand('scenarios').click();assert.equal(p.body('scenarios').hidden,false);assert.deepEqual(p.prefs().collapsed,['standings','pulse','insights']);
  const detailed=panel.querySelector('input[name="dashDensity"][value="detailed"]');detailed.checked=true;change(detailed);
  assert.equal(p.doc.getElementById('dashSections').dataset.dashDensity,'detailed');assert.equal(p.prefs().density,'detailed');
  assert.deepEqual(p.doc.getElementById('dashSurvivor').querySelectorAll('.dash-entrant-reason').map(x=>x.textContent),['Alive through Week 5','BUF lost in Week 3','Week 5 game pending']);
  assert.equal(p.text('#dashSurvivor .dash-survivor-note'),'50 submitted · 50 legal picks · 78 out (12 this week)');
  panel.querySelector('[data-dash-reset]').click();
  assert.deepEqual(p.order(),DEFAULT_ORDER);assert.deepEqual(p.prefs(),defaultPreferences());assert.deepEqual(rows(),DEFAULT_ORDER);
  assert.equal(p.doc.getElementById('dashSections').dataset.dashDensity,'compact');assert.equal(p.doc.getElementById('dashSurvivor').querySelectorAll('.dash-entrant-reason').length,0);
  for(const id of DEFAULT_COLLAPSED)assert.equal(p.body(id).hidden,true,id);
  assert.equal(panel.querySelector('input[name="dashDensity"][value="compact"]').checked,true);
  assert.deepEqual(pressed(),['standard'],'Restore default layout is the Standard preset');assert.equal(custom().hidden,true);
  // A preset replaces the whole layout at once, is saved like any other choice, and keeps focus on its button.
  preset('gameday').click();
  assert.deepEqual(p.prefs(),presetPreferences('gameday'));assert.deepEqual(p.order(),['overview','games','scenarios','standings','alerts','survivor','pulse','insights']);assert.deepEqual(rows(),p.order());
  for(const id of ['games','scenarios','standings'])assert.equal(p.body(id).hidden,false,id);
  for(const id of ['alerts','pulse','insights'])assert.equal(p.body(id).hidden,true,id);
  assert.deepEqual(pressed(),['gameday']);assert(p.doc.activeElement===preset('gameday'),'focus stays on the chosen preset');
  preset('analyst').click();
  assert.deepEqual(p.prefs(),presetPreferences('analyst'));assert.equal(p.doc.getElementById('dashSections').dataset.dashDensity,'detailed');
  assert.equal(panel.querySelector('input[name="dashDensity"][value="detailed"]').checked,true,'the density control follows the preset');
  assert.equal(p.doc.getElementById('dashSurvivor').querySelectorAll('.dash-entrant-reason').length,3,'detailed shows the reasons at once');
  preset('essentials').click();
  assert.deepEqual(DEFAULT_ORDER.filter(id=>p.section(id).hidden),['survivor','scenarios','pulse','insights']);assert.equal(p.section('overview').hidden,false);
  assert.deepEqual([show('survivor').checked,show('games').checked],[false,true],'the list shows what the preset hid');
  preset('standard').click();assert.deepEqual(p.prefs(),defaultPreferences());assert.deepEqual(DEFAULT_ORDER.filter(id=>p.section(id).hidden),[]);
  panel.querySelector('.dash-panel-actions .share-action.primary').click();
  assert.equal(panel.open,false);assert.equal(p.doc.activeElement,p.customize(),'focus returns to Customize');
});
await check('saved preferences apply on boot; malformed, old or foreign values fall back to the defaults without throwing or rewriting; a browser without storage works for the page and says so in the dialog',async()=>{
  const saved={version:2,order:['survivor','games','overview','standings','pulse','scenarios','insights','alerts'],hidden:['pulse'],collapsed:['overview'],density:'detailed'};
  const p=await page({stored:saved});
  assert.deepEqual(p.order(),saved.order);assert.equal(p.section('pulse').hidden,true);assert.equal(p.body('overview').hidden,true);assert.equal(p.body('games').hidden,false);
  assert.equal(p.doc.getElementById('dashSections').dataset.dashDensity,'detailed');assert.equal(p.doc.getElementById('dashSurvivor').querySelectorAll('.dash-entrant-reason').length,3);
  assert.deepEqual(p.writes,[]);
  for(const [label,stored,order] of [['malformed JSON','{not json',DEFAULT_ORDER],['an older version',{version:0,order:['games']},DEFAULT_ORDER],['a foreign shape',[1,2,3],DEFAULT_ORDER],['a string',JSON.stringify('games'),DEFAULT_ORDER],
      ['unknown sections and a hidden required section',{version:2,order:['bogus','games'],hidden:['overview','nope'],collapsed:['overview','nope'],density:'huge'},['games','overview','standings','alerts','survivor','scenarios','pulse','insights']]]){
    const q=await page({stored});
    assert.deepEqual(q.order(),order,label);
    assert.equal(q.section('overview').hidden,false,`${label}: the required section stays`);
    assert.deepEqual(q.writes,[],`${label}: nothing is rewritten until a choice is made`);assert.equal(q.store.get(STORAGE_KEY),typeof stored==='string'?stored:JSON.stringify(stored),`${label}: the stored value is left alone`);
    q.toggle('standings').click();assert.equal(q.body('standings').hidden,true,`${label}: the page works`);
    assert.deepEqual(q.prefs().order,order,`${label}: the first choice saves a valid set`);
  }
  // Preferences an earlier release saved (version 1, six sections) are carried over on boot, never rewritten in place.
  const v1={version:1,order:['survivor','games','overview','standings','pulse','scenarios'],hidden:['pulse'],collapsed:['overview'],density:'detailed'};
  const old=await page({legacy:v1});
  assert.deepEqual(old.order(),['alerts','survivor','games','overview','standings','pulse','scenarios','insights'],'Pool Alerts stays above the sections it sat above; the Field Report goes last');
  assert.equal(old.section('pulse').hidden,true);assert.equal(old.body('overview').hidden,true);assert.equal(old.body('alerts').hidden,false);assert.equal(old.body('insights').hidden,true);
  assert.equal(old.doc.getElementById('dashSections').dataset.dashDensity,'detailed');assert.deepEqual(old.writes,[],'carrying them over writes nothing');
  old.toggle('games').click();
  assert.deepEqual(old.writes.map(([k])=>k),[STORAGE_KEY],'the first choice saves version 2 preferences');assert.equal(old.store.get(LEGACY_STORAGE_KEY),JSON.stringify(v1),'the version 1 value is left for a page cached from before');
  assert.deepEqual(old.prefs(),{version:2,order:['alerts','survivor','games','overview','standings','pulse','scenarios','insights'],hidden:['pulse'],collapsed:['overview','games','insights'],density:'detailed'});
  const absent=await page({storage:'absent'});
  absent.toggle('standings').click();assert.equal(absent.body('standings').hidden,true);
  absent.customize().click();assert.equal(absent.doc.getElementById('dashPanelStorage').hidden,false);assert.match(absent.text('#dashPanelStorage'),/^Preferences could not be saved in this browser/);
  const denied=await page({storage:'throws'});
  denied.toggle('standings').click();assert.equal(denied.body('standings').hidden,true);
  denied.customize().click();assert.equal(denied.doc.getElementById('dashPanelStorage').hidden,false);
  const ok=await page();ok.toggle('standings').click();ok.customize().click();assert.equal(ok.doc.getElementById('dashPanelStorage').hidden,true);
});
await check('mobile accessibility: every control is a native button or input with a name, each toggle says what it controls and whether it is expanded, move buttons are labelled, the dialog is labelled and closes from its header, its Done button and a tap on the backdrop',async()=>{
  const p=await page();
  for(const id of DEFAULT_ORDER){
    const t=p.toggle(id),title=t.querySelector('.dash-title');
    assert.equal(t.localName,'button',id);assert(title.textContent.length>0,`${id} has a visible title`);
    assert.equal(t.getAttribute('aria-controls'),`dash-${id}-body`);assert(['true','false'].includes(t.getAttribute('aria-expanded')));
    assert.equal(p.section(id).getAttribute('aria-labelledby'),title.id,`${id} is labelled by its title`);
    assert.equal(p.body(id).id,`dash-${id}-body`);
  }
  assert.equal(p.customize().getAttribute('aria-haspopup'),'dialog');
  p.customize().click();const panel=p.panel();
  for(const b of panel.querySelectorAll('[data-dash-move]')){assert.equal(b.localName,'button');assert.match(b.getAttribute('aria-label'),/^Move .+ (up|down)$/)}
  for(const b of panel.querySelectorAll('[data-dash-expand]')){assert.equal(b.localName,'button');assert.match(b.getAttribute('aria-label'),/^(Expand|Collapse) .+$/)}
  for(const c of panel.querySelectorAll('[data-dash-show]')){assert.equal(c.getAttribute('type'),'checkbox');assert(panel.querySelector(`label[for="${c.id}"]`).textContent.length>0,c.id)}
  panel.querySelector('.dash-panel-head [data-dash-close]').click();assert.equal(panel.open,false);
  p.customize().click();assert.equal(panel.open,true);panel.querySelector('.dash-panel-actions [data-dash-close]').click();assert.equal(panel.open,false);
  p.customize().click();panel.dispatchEvent({type:'click',bubbles:true,target:panel,defaultPrevented:false,preventDefault(){},stopPropagation(){}});assert.equal(panel.open,false,'a tap on the backdrop closes');
});
await check('Customize from another view brings Home forward first, and never opens a dialog the page cannot draw',async()=>{
  // The dialog sits in the Home panel; a modal dialog inside a hidden panel is not drawn and leaves the page unanswering.
  const p=await page(),panel=p.panel(),home=panel.closest('[data-view-panel]');
  assert.equal(home.dataset.viewPanel,'home');
  home.hidden=true;p.customize().click();
  assert.equal(panel.open,false,'with no way to Home the dialog stays closed');
  // The page's own navigation: a press on a Home target shows the Home panel.
  const target=p.doc.createElement('button');target.setAttribute('data-view-target','home');p.doc.body.appendChild(target);
  let presses=0;target.addEventListener('click',()=>{presses++;home.hidden=false});
  p.customize().click();
  assert.deepEqual([presses,home.hidden,panel.open],[1,false,true],'Home comes forward, then the dialog opens');
  panel.querySelector('.dash-panel-head [data-dash-close]').click();
  p.customize().click();assert.deepEqual([presses,panel.open],[1,true],'already on Home: nothing to switch');
});
await check('the Home share menu runs through share-ui.js: each contest’s own card, the combined card and Copy dashboard link work from Home without leaving it; choosing a card closes the menu, as do Escape and a tap elsewhere',async()=>{
  const p=await page({withShareUi:true});
  const menu=p.doc.querySelector('.dash-share-menu'),buttons=p.doc.querySelectorAll('.dash-share-popover [data-share-card]');
  assert.deepEqual(buttons.map(b=>[b.dataset.shareCard,b.hidden]),[['dashboard',false],['pickem',false],['results',false],['survivor',false],['swings',false]]);
  assert.equal(p.doc.querySelector('[data-share-link]').hidden,false);
  const card=kind=>buttons.find(b=>b.dataset.shareCard===kind);
  menu.setAttribute('open','');card('pickem').click();await flush();
  const dialog=p.shareDialog();
  assert(dialog&&dialog.open,'the preview dialog opens');assert.equal(dialog.querySelector('#shareTitle').textContent,"Share Pick'em standings");
  assert.equal(dialog.querySelector('.share-image').hidden,false);
  assert.equal(menu.hasAttribute('open'),false,'the menu closes');assert.equal(p.doc.body.dataset.view,'home','still on Home');
  dialog.close();
  menu.setAttribute('open','');card('survivor').click();await flush();
  assert.equal(dialog.querySelector('#shareTitle').textContent,'Share Survivor results');assert.equal(dialog.querySelector('.share-image').hidden,false);dialog.close();
  // Weekly results are refused while the week is live, saying what can be shared instead; the menu still closes.
  menu.setAttribute('open','');card('results').click();await flush();
  assert.equal(dialog.querySelector('#shareTitle').textContent,'Share weekly results');assert.equal(menu.hasAttribute('open'),false);
  assert.equal(dialog.querySelector('.share-placeholder').textContent,'Weekly results can be shared once every game is final and verified. This week is IN PROGRESS; the Pick’em standings can be shared meanwhile.');
  assert.equal(dialog.querySelector('.share-actions').hidden,true);assert.equal(dialog.querySelector('.share-image').hidden,true);dialog.close();
  p.answers.pickem=()=>pickemFresh({games:{total:16,final:16,void:0,live:0,remaining:0},entries:pickem().entries.map(e=>({...e,w:e.w+2,l:e.l+2,left:0})),tiebreak:{final:true,void:false},spotlight:null});p.update('pickem');
  card('results').click();await flush();
  assert.equal(dialog.querySelector('.share-image').hidden,false,'a finished week has results to share');
  assert.match(dialog.querySelector('.share-image').alt,/^Weekly Results card, 2026 Week 5: D\.C\. wins the group at 12–4\. /);dialog.close();
  p.answers.pickem=()=>pickemFresh();p.update('pickem');
  menu.setAttribute('open','');card('dashboard').click();await flush();
  assert.equal(dialog.querySelector('#shareTitle').textContent,'Share combined dashboard card');
  assert.match(dialog.querySelector('.share-image').alt,/^Weekly Dashboard card, 2026: Pick'em Week 5 IN PROGRESS, D\.C\. 10–2 first of the tracked group; Survivor Week 5 IN PROGRESS, 42 of 120 entries remaining\. Snapshot [A-Z][a-z]{2} \d{1,2}, 20\d\d, \d{1,2}:\d{2} [AP]M \S+\.$/,'what leaves the page is a snapshot: in progress, never LIVE');
  dialog.close();
  p.doc.querySelector('[data-share-link]').click();await flush();
  assert.equal(p.text('[data-share-link-status]'),'Couldn’t copy automatically. Press and hold to copy the link:\nhttps://example.test/nfl-pool/?view=home&season=2026&week=5&sw=5','no clipboard here: the link itself is shown');
  assert.equal(p.shareDialog().open,false,'Copy dashboard link opens no preview');
  menu.setAttribute('open','');p.doc.dispatchEvent({type:'keydown',key:'Escape'});assert.equal(menu.hasAttribute('open'),false,'Escape closes the menu');
  menu.setAttribute('open','');p.toggle('standings').click();assert.equal(menu.hasAttribute('open'),false,'a tap elsewhere closes the menu');
  menu.setAttribute('open','');p.doc.querySelector('[data-share-link]').click();await flush();assert.equal(menu.hasAttribute('open'),true,'Copy dashboard link keeps the menu open for its status line');
});
await check('a hidden or collapsed section never stops a card: sharing reads the apps, not the dashboard; a contest that is not ready refuses only the cards that need it',async()=>{
  const p=await page({withShareUi:true,stored:{version:2,order:DEFAULT_ORDER,hidden:['survivor','standings'],collapsed:DEFAULT_ORDER,density:'compact'}});
  assert.equal(p.section('survivor').hidden,true);assert.equal(p.body('overview').hidden,true);
  const card=sel=>p.doc.querySelector(`.dash-share-popover [data-share-card="${sel}"]`);
  card('survivor').click();await flush();
  const dialog=p.shareDialog();assert.equal(dialog.querySelector('.share-image').hidden,false,'the Survivor card from a hidden section');dialog.close();
  card('dashboard').click();await flush();assert.equal(dialog.querySelector('.share-image').hidden,false,'the combined card with everything collapsed');dialog.close();
  p.answers.survivor=()=>({ready:false,reason:'Survivor results are still loading.'});p.update('survivor');
  card('dashboard').click();await flush();
  assert.equal(dialog.querySelector('.share-placeholder').textContent,"Survivor results are still loading. The combined card needs both contests; Pick'em standings can be shared on their own meanwhile.");
  assert.equal(dialog.querySelector('.share-actions').hidden,true);dialog.close();
  card('pickem').click();await flush();assert.equal(dialog.querySelector('.share-image').hidden,false,"Pick'em alone still shares");dialog.close();
});

// ---- Personal tracker: group versus the organizer's full published pool, never a commissioner operation.
await check('Group vs full pool: actual rankings and top-quarter count, only finalized NFL outcomes counted',()=>{
  const p=groupFieldPulse(pickem(),{now:NOW});
  assert.deepEqual([p.state,p.fieldSize,p.bestName,p.bestRank,p.bestLabel,p.bestPercent,p.topQuarter,p.submittedCount],
    ['ready',87,'D.C.',3,'#3',4,3,4]);
  assert.equal(p.delayed,false);
  const html=groupFieldPulseHtml(pickem(),{now:NOW});
  assert.match(html,/Best overall/);
  assert.match(html,/#3 <small>of 87/);
  assert.match(html,/3 <small>of 4 submitted/);
  assert.match(html,/In-progress scores do not count until final/);
});
await check('Group vs full pool: no misleading rank when no NFL games are final, no field sheet, or rulings are held',()=>{
  const none=pickem({games:{total:16,final:0,void:0,live:2,remaining:16},
    entries:pickem().entries.map(e=>({...e,w:0,l:0,left:16}))});
  assert.equal(groupFieldPulse(none,{now:NOW}).state,'pending');
  const noField=pickem({fieldSize:null,entries:pickem().entries.map(e=>({...e,field:null}))});
  assert.equal(groupFieldPulse(noField,{now:NOW}).state,'unavailable');
  assert.match(groupFieldPulseHtml(noField,{now:NOW}),/Full-pool rankings were not published/);
  assert.equal(groupFieldPulse(pickem({hold:true}),{now:NOW}).state,'unavailable');
  assert.equal(groupFieldPulse({ready:false},{now:NOW}).state,'unavailable');
});
await check('Group vs full pool: non-submitters cannot inflate top-25 placement, incomplete field ranks fail closed',()=>{
  const noPick=pickem({entries:pickem().entries.map((e,i)=>i===0?{...e,noPicks:true,w:0,l:12,left:4}:e)});
  const p=groupFieldPulse(noPick,{now:NOW});
  // JC and DJS are level on the best rank left (T-8), so both are named, not only the first of them.
  assert.deepEqual([p.bestName,p.bestLabel,p.topQuarter,p.submittedCount,p.trackedCount],['JC / DJS','T-8',2,3,4]);
  assert.match(groupFieldPulseHtml(noPick,{now:NOW}),/<strong>T-8 <small>of 87<\/small><\/strong><span class="field-pulse-detail">JC \/ DJS · Top 10%<\/span>/);
  assert.match(groupFieldPulseHtml(pickem(),{now:NOW}),/<span class="field-pulse-detail">D\.C\. · Top 4%<\/span>/,'one entry alone on the best rank is named alone');
  const incomplete=pickem({entries:pickem().entries.map((e,i)=>i===0?{...e,field:null}:e)});
  assert.equal(groupFieldPulse(incomplete,{now:NOW}).state,'unavailable');
});
await check('Group vs full pool: tied best rank, hostile tracked names and stale feed are displayed safely',()=>{
  const tied=pickem({entries:pickem().entries.map((e,i)=>i===0?{...e,name:'<script>alert(1)</script>',field:{...e.field,rank:1,tieCount:3,label:'T-1',topPercent:2,behind:0}}:e)});
  const model=groupFieldPulse(tied,{now:NOW}),html=groupFieldPulseHtml(tied,{now:NOW});
  assert.equal(model.bestLabel,'T-1');
  assert.match(html,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert(!html.includes('<script>'),'tracked names remain escaped');
  const fail=pickem({feed:{...pickem().feed,failed:true}});
  assert.equal(groupFieldPulse(fail,{now:NOW}).delayed,true);
  assert.match(groupFieldPulseHtml(fail,{now:NOW}),/Last verified standings/);
  assert.match(groupFieldPulseHtml(pickem({publishedStale:true}),{now:NOW}),/PUBLISHED DATA STALE/);
});
await check('Home group-versus-field strip reuses Pick\'em snapshots, responds to refresh and handles missing field publication',async()=>{
  const p=await page();
  const el=p.doc.getElementById('homeFieldPulse');
  assert(el,'present in the real Home panel');
  assert.equal((HOME_PANEL.match(/id="homeFieldPulse"/g)||[]).length,1);
  assert.match(el.innerHTML,/#3 <small>of 87/);
  p.answers.pickem=()=>pickemFresh({fieldSize:null,entries:pickem().entries.map(e=>({...e,field:null}))});
  p.update('pickem');
  assert.equal(p.doc.getElementById('homeFieldPulse').querySelector('[data-field-pulse="unavailable"]')!==null,true);
  assert.match(el.textContent,/Full-pool rankings were not published/);
  p.answers.pickem=()=>pickemFresh();
  p.update('pickem');
  assert.match(el.innerHTML,/#3 <small>of 87/);
});

// The Quick Overview names a leader only once something is graded; before that it says whose entries these are.
await check('the Quick Overview calls the group leader a leader only once a game is final',()=>{
  const facts=g=>overviewHtml({pickem:pickem({games:{total:16,void:0,live:0,...g}}),survivor:survivor()},{now:NOW}).match(/<div class="dash-contest-facts"><span>([A-Za-z]+) <b>([^<]*)<\/b><\/span>/).slice(1);
  assert.deepEqual(facts({final:12,remaining:4}),['Leader','D.C. 10–2'],'a week with finals: the leader');
  assert.deepEqual(facts({final:0,remaining:16}),['Tracked','D.C. 10–2'],'nothing final: the entries are tracked, nobody leads yet');
  assert.deepEqual(facts({final:0,remaining:0,void:16}),['Leader','D.C. 10–2'],'a week all of whose games are resolved is graded');
  assert.equal(overviewHtml({pickem:pickem({games:{total:16,final:0,void:1,live:0,remaining:15}}),survivor:survivor()},{now:NOW}).includes('<span>Tracked <b>'),true,'a void alone grades nothing');
});
// ---- The week as Home says it (the report's decision 7): NOT STARTED, IN PROGRESS, FINAL or a qualified state, never LIVE.
await check('the Pick’em chip says the week as it is: NOT STARTED until a game has been played, IN PROGRESS from then until the last is final, FINAL, and every qualified state as the card builder gave it',()=>{
  const week=(o,snap={})=>pickem({games:{total:16,final:0,void:0,live:0,remaining:16,...o},...snap});
  const said=snap=>{const st=contestStatus('pickem',snap,{now:NOW});return[st.label,st.tone,st.detail]};
  assert.deepEqual(said(week({})),['NOT STARTED','idle','0 of 16 games final'],'nothing played');
  assert.deepEqual(said(week({live:2})),['IN PROGRESS','ok','0 of 16 games final · 2 live'],'two kicked off');
  assert.deepEqual(said(week({final:3,remaining:13})),['IN PROGRESS','ok','3 of 16 games final'],'between games: one has been played');
  assert.deepEqual(said(week({void:1,remaining:15})),['IN PROGRESS','ok','0 of 16 games final · 1 void'],'a game voided is a game decided, and a page that does not say nothing was played is read that way');
  assert.deepEqual(said(week({void:1,remaining:15,started:false})),['NOT STARTED','idle','0 of 16 games final · 1 void'],'where the page says nothing was played (a game canceled and voided before the rest begin), the week has not started');
  assert.equal(standingsTitle(week({void:1,remaining:15,started:false}),{now:NOW}),'Standings');assert.equal(standingsTitle(week({void:1,remaining:15}),{now:NOW}),'Live Standings');
  assert.deepEqual(said(week({final:16,remaining:0})),['FINAL','final','All 16 games final']);
  const feed=o=>({feed:{fetchedAt:iso(NOW-8000),failed:false,incomplete:false,warnings:0,review:false,...o}});
  assert.equal(said(week({},feed({incomplete:true,warnings:1})))[0],'INCOMPLETE','a qualified week is not called by its progress');
  assert.equal(said(week({live:1,halted:1},feed({incomplete:true,warnings:1})))[0],'INCOMPLETE');
  assert.equal(said(week({},feed({fetchedAt:iso(NOW-90000)})))[0],'DELAYED','a feed behind is DELAYED, whatever the games');
  assert.equal(said(week({},feed({failed:true})))[0],'FEED UNAVAILABLE');assert.equal(said(week({},{hold:true}))[0],'ON HOLD');
  assert.equal(said(week({},{publishedStale:true}))[0],'PUBLISHED DATA STALE');assert.equal(said(week({},{rulingsStale:true}))[0],'RULINGS STALE');
  assert.equal(said(week({},feed({review:true})))[0],'UNDER REVIEW');
  for(const o of [{},{live:2},{final:3,remaining:13},{final:16,remaining:0}])assert.doesNotMatch(said(week(o))[0],/\bLIVE\b/,`${JSON.stringify(o)}: Pick’em is never LIVE`);
  assert.equal(contestStatus('survivor',survivor(),{now:NOW}).label,'LIVE','Survivor’s own chip is its own');
  assert.equal(sectionSummary('overview',{pickem:week({}),survivor:survivor()},{now:NOW}),"Pick'em NOT STARTED · Survivor LIVE");
});
await check('the Standings title follows the week; the field box only calls a week delayed when it is; the quiet chip says all it has to say',()=>{
  const week=(o,snap={})=>pickem({games:{total:16,final:12,void:0,live:2,remaining:4,...o},...snap});
  assert.equal(standingsTitle(week({final:0,live:0,remaining:16}),{now:NOW}),'Standings','before a game: nothing is live yet');
  assert.equal(standingsTitle(week({}),{now:NOW}),'Live Standings','while the week is in progress');
  assert.equal(standingsTitle(week({final:16,live:0,remaining:0}),{now:NOW}),'Final Standings','when the week is over');
  assert.equal(standingsTitle(week({live:1,halted:1},{feed:{...pickem().feed,incomplete:true,warnings:1}}),{now:NOW}),'Standings','a qualified week is not called live or final');
  for(const snap of [null,{ready:false,reason:'Pick’em standings have not loaded yet.'},undefined])assert.equal(standingsTitle(snap,{now:NOW}),'Standings','nothing to say yet');
  assert.equal(SECTIONS.find(x=>x.id==='standings').title,'Standings','the Customize list names the section, not its week');
  // A week in progress, not started or final is not "last verified": only a feed that is behind, or a qualified week, is.
  for(const o of [{final:0,live:0,remaining:16},{},{final:16,live:0,remaining:0}]){
    const pulse=groupFieldPulse(week(o),{now:NOW});
    assert.equal(pulse.delayed??false,false,`${JSON.stringify(o)}: not delayed`);
  }
  const behind=groupFieldPulse(week({},{feed:{...pickem().feed,fetchedAt:iso(NOW-90000)}}),{now:NOW});
  assert.deepEqual([behind.state,behind.delayed,behind.status],['ready',true,'DELAYED']);
  assert.match(groupFieldPulseHtml(week({},{feed:{...pickem().feed,fetchedAt:iso(NOW-90000)}}),{now:NOW}),/Last verified standings \(DELAYED\)\./);
  assert.doesNotMatch(groupFieldPulseHtml(week({}),{now:NOW}),/Last verified standings/,'an ordinary week in progress carries no such caption');
  // The chip of a week that has not started is quiet: it adds no note under facts that already say it.
  const html=overviewHtml({pickem:pickem({games:{total:16,final:0,void:0,live:0,remaining:16}}),survivor:survivor()},{now:NOW});
  assert(html.includes('<span class="dash-status tone-idle">NOT STARTED</span>')&&!html.slice(0,html.indexOf('data-dash-contest="survivor"')).includes('dash-contest-note'),'no second line repeating the facts');
});
await check('the page part writes the Standings title as the week changes, and only when it changes',async()=>{
  const p=await page();
  const title=()=>p.doc.getElementById('dash-standings-title');
  assert.equal(title().textContent,'Live Standings','a week in progress');
  const writes=[];let value=title().textContent;Object.defineProperty(title(),'textContent',{get:()=>value,set:v=>{writes.push(v);value=v},configurable:true});
  p.update('pickem');p.update('pickem');assert.deepEqual(writes,[],'refreshes that change nothing write nothing, so the heading is not announced again');
  p.answers.pickem=()=>pickemFresh({games:{total:16,final:0,void:0,live:0,remaining:16}});p.update('pickem');
  assert.equal(title().textContent,'Standings');assert.equal(p.text('[data-dash-contest="pickem"] .dash-status'),'NOT STARTED');
  p.answers.pickem=()=>pickemFresh({games:{total:16,final:16,void:0,live:0,remaining:0}});p.update('pickem');
  assert.equal(title().textContent,'Final Standings');assert.equal(p.text('[data-dash-contest="pickem"] .dash-status'),'FINAL');
  assert.deepEqual(writes,['Standings','Final Standings'],'one write for each change');
  assert.equal(p.doc.querySelector('[data-dash-section="standings"]').getAttribute('aria-labelledby'),'dash-standings-title','the section is still named by its heading');
});

assert.equal(failures.length,0,`Home dashboard regressions failed (${failures.length}):\n  ${failures.join('\n  ')}`);
console.log('Home dashboard regressions passed: default layout, layout presets, validated, migrated (v1) and restored preferences (corrupt, old and absent storage included), expand and collapse, show and hide, reordering, density, independent contest statuses and summaries from the apps’ snapshots, Survivor freshness on Home, feed failure and recovery, no timers, accessibility, and the Home share menu through share-ui.js');
