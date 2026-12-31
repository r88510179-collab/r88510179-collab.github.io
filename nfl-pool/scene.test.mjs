// The scene (scene.js): what every screen says about a week, in every state a week can be in. Each week here is described
// once (test-support/scene-fixture.mjs) and handed over as the engine's own answers would be: the field detail, the
// projection field-race.js makes of it, the Picks and share snapshots, the season state and the rules.
process.env.TZ='America/New_York'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {buildScene,statusText,agoWords,whenWords,dayWords,clockWords,weekDates,shortName,listed,rowWords,outlookWords,behindWords,whatIfRace,bestCase,BEST_MAX,tiebreakLine,seasonLead,FRESH} from './scene.js'
import {plateWidth,gothicWidth} from './parts.js'
import {week,sceneOf,NOW,iso,GAMES,FOUR} from './test-support/scene-fixture.mjs'

const line=(w,o)=>statusText(sceneOf(w,o),o?.now??NOW)
const game=(i,change)=>GAMES.map((g,j)=>j===i?{...g,...change}:g)
const soon=g=>({away:g.away,home:g.home,state:'soon',kickoff:g.kickoff,tiebreak:g.tiebreak})
const PRE=GAMES.map(soon),FINAL=GAMES.map(g=>g.state==='live'?{...g,state:'final',clock:undefined}:g)
// The pool the approved pictures show in small: one numbered entry has every game so far and both sides that lead now.
const LEADER=[{name:'field-0147',picks:['DET','NYG','HOU','TEN'],guess:47}],chase={field:0,others:LEADER}

test('small words: how long ago, a kickoff, a clock, the dates of a week, a short name, a list of names',()=>{
  assert.deepEqual([0,4000,29999,30000,89000,90000,150000,59*60000,3600000,2*3600000+5].map(agoWords),['just now','just now','just now','a minute ago','a minute ago','2 minutes ago','3 minutes ago','59 minutes ago','an hour ago','2 hours ago'])
  assert.deepEqual([agoWords(NaN),agoWords(-5000)],['','just now']);assert.equal(FRESH,30000)
  assert.deepEqual([whenWords('2026-12-07T01:20:00Z'),whenWords('2026-12-03T18:00:00Z'),whenWords(null),whenWords('soon')],['Sun 8:20 PM','Thu 1:00 PM','',''])
  assert.deepEqual([dayWords('2026-12-03T14:00:00Z'),dayWords('2026-12-03T14:00:00Z',{year:true}),dayWords('2026-12-03T14:00:00Z',{time:true}),dayWords(null)],['Dec 3','Dec 3, 2026','Dec 3, 9:00 AM',''])
  assert.deepEqual(['9:12 - 3rd','0:02 - 4th','Halftime','End of 3rd','',null].map(clockWords),['3rd 9:12','4th 0:02','Halftime','End of 3rd','',''])
  // Dates: the verified kickoffs in Eastern time, without the year; a week that crosses a month or a year says both ends.
  const k=(...days)=>days.map(kickoff=>({kickoff}))
  assert.equal(weekDates(k('2026-12-04T01:15:00Z','2026-12-08T01:15:00Z')),'Dec 3–7');assert.equal(weekDates(k('2026-12-06T18:00:00Z')),'Dec 6')
  assert.equal(weekDates(k('2026-11-27T01:15:00Z','2026-12-01T01:15:00Z')),'Nov 26–30');assert.equal(weekDates(k('2026-12-31T18:00:00Z','2027-01-04T01:15:00Z')),'Dec 31–Jan 3')
  // Without a verified kickoff for every game nothing is said: a published date can be a day off.
  assert.deepEqual([weekDates([{kickoff:null,date:'2026-12-03'},{kickoff:'2026-12-08T01:15:00Z',date:'2026-12-07'}]),weekDates([{date:'2026-11-30'}]),weekDates([{}]),weekDates([])],['','','',''])
  assert.deepEqual(['Thaddeus','D.C.','JC','DJS','Maria','Maximilian'].map(shortName),['Thaddeus','D.C.','JC','DJS','Maria','Maximil.'],'each of the four is written whole')
  assert.deepEqual([listed(['A']),listed(['A','B']),listed(['A','B','C'])],['A','A and B','A, B and C'])
})

test('nothing on screen yet: no scene; while another week loads the last scene stays',()=>{
  assert.equal(buildScene({}),null);assert.equal(buildScene({picks:{ready:false,reason:'x'},share:{ready:false}}),null)
  const last=sceneOf(week());assert.equal(buildScene({picks:{ready:false},season:{ready:false,switching:true}},last),last,'a week that is loading does not blank the screens')
  assert.equal(buildScene({picks:{ready:false},season:{ready:false,failed:true}},last),null)
  assert.equal(statusText(null),'Loading the week…')
})

test('the status line says what the games are doing and how fresh that is; LIVE only of games really being played',()=>{
  const live=sceneOf(week());assert.deepEqual([statusText(live,NOW),live.status.mark,live.status.live,live.status.kind,live.current],['2 games on · updated just now',true,2,'ok',true])
  assert.equal(line(week({games:game(3,soon(GAMES[3]))})),'1 game on · updated just now')
  // Before the first game, between games, and after the last: never a mark.
  const pre=sceneOf(week({games:PRE}));assert.deepEqual([statusText(pre,NOW),pre.status.mark],['Starts Thu 1:00 PM · updated just now',false])
  assert.equal(line(week({games:PRE.map(g=>({...g,kickoff:null}))})),'Not started · updated just now')
  const between=sceneOf(week({games:[GAMES[0],GAMES[1],soon(GAMES[2]),soon(GAMES[3])]}));assert.deepEqual([statusText(between,NOW),between.status.mark],['2 of 4 done · next Sun 8:20 PM · updated just now',false])
  const done=sceneOf(week({games:FINAL}));assert.deepEqual([statusText(done,NOW),done.status.mark],['All 4 games are over · updated just now',false]);assert.equal(line(week({games:[FINAL[0]]})),'The game is over · updated just now')
  // A game called off before anything was played does not start the week (the engine says so).
  const off=week({games:[{...soon(GAMES[0]),state:'void'},...PRE.slice(1)]});off.share.games.started=false
  assert.equal(line(off),'Starts Sun 1:00 PM · updated just now')
  // The age is the only part that changes by itself, and it is not in what a screen reader is told again.
  assert.equal(statusText(live,NOW+20000),'2 games on · updated just now');assert.deepEqual(live.status.says,['2 games on'])
  for(const s of [live,pre,between,done])assert.doesNotMatch(statusText(s,NOW),/\b(?:LIVE|feed|slate|revision|PENDING)\b/i)
})
test('scores that are old, not arriving, not loaded or paused are said honestly, and then nothing is called live',()=>{
  const old=sceneOf(week({stamp:iso(NOW-31000),fed:false}))
  assert.deepEqual([statusText(old,NOW),old.status.kind,old.status.mark,old.current,old.status.tone],['Scores are delayed · last update a minute ago','old',false,false,'warn'])
  assert.equal(statusText(old,NOW+5*60000),'Scores are delayed · last update 6 minutes ago')
  assert.equal(line(week({share:{feed:{fetchedAt:iso(NOW-4000),failed:true,incomplete:false,warnings:0,review:false}}})),'Scores are not arriving · last update just now')
  assert.equal(line(week({stamp:null,fed:false,share:{feed:{fetchedAt:null,failed:true}}})),'Scores are not arriving')
  // The same week a moment later, with nothing new arriving, turns old by the clock alone.
  assert.equal(sceneOf(week(),{now:NOW+FRESH}).status.kind,'old');assert.equal(sceneOf(week(),{now:NOW+FRESH-4001}).status.kind,'ok')
  // Before the first scores of a week, and when they could not be loaded at all.
  const wait=sceneOf(week({games:PRE,stamp:null,fed:false,share:{ready:false,reason:'Scores for this week are still loading.'}}));assert.deepEqual([statusText(wait,NOW),wait.status.kind,wait.status.mark],['Getting scores…','waiting',false])
  assert.equal(line(week({games:PRE,stamp:null,fed:false,share:{ready:false,reason:'Scores for this week could not be loaded, so there are no standings to share yet.'}})),'Scores could not be loaded yet')
  // Survivor has the page: Pick'em does not refresh, and says so instead of keeping a mark it no longer maintains.
  const paused=sceneOf(week(),{paused:true});assert.deepEqual([statusText(paused,NOW),paused.status.mark,paused.current],['Scores pause while Survivor is open',false,false])
  for(const s of [old,wait,paused]){assert.equal(s.status.mark,false);assert.equal(s.best(),null,'and nothing is projected')}
})
test('a hold, a ruling under review, a sheet or rulings that could not be checked, and a week that would not open are each said in plain words',()=>{
  const held=sceneOf(week({share:{hold:true}}));assert.deepEqual([statusText(held,NOW),held.status.kind,held.status.tone,held.status.mark],['On hold: the pool’s rulings can’t be read right now','held','bad',false])
  assert.equal(line(week({share:{feed:{fetchedAt:iso(NOW-4000),failed:false,incomplete:false,warnings:0,review:true}}})),'2 games on · A ruling is under review · updated just now')
  assert.equal(line(week({share:{publishedStale:true}})),'2 games on · This week’s sheet could not be checked just now · updated just now')
  assert.equal(line(week({share:{rulingsStale:true}})),'2 games on · Rulings could not be refreshed just now · updated just now')
  assert.equal(line(week({games:game(2,{state:'unverified'})})),'1 game on · 1 game can’t be checked · updated just now')
  assert.equal(line(week({games:[GAMES[0],GAMES[1],{...GAMES[2],state:'halted'},{...GAMES[3],state:'unverified'}]})),'2 of 4 done · 2 games can’t be checked · updated just now')
  const w=week();w.page={switchError:{season:2026,week:5}};assert.equal(line(w),'Week 5 could not be opened · 2 games on · updated just now')
})

test('a game is one of seven things, and only one of them is live',()=>{
  const s=sceneOf(week({games:[GAMES[0],{...GAMES[1],as:20,hs:20},GAMES[2],soon(GAMES[3]),{away:'KC',home:'LV',state:'hold',as:7,hs:3},{away:'SF',home:'SEA',state:'void'},{away:'BUF',home:'MIA',state:'halted',as:7,hs:13,word:'Suspended'},{away:'NE',home:'NYJ',state:'unverified',as:3,hs:0}],
    four:{'D.C.':['DET','NYG','IND','JAX','KC','SF','BUF','NE',66],JC:['DET','DAL','HOU','JAX','LV','SEA','MIA','NYJ',51]}}))
  assert.deepEqual(s.games.map(g=>[g.state,g.word,g.clock,g.awayScore,g.winner]),[['final','','',27,'DET'],['tie','','',20,null],['live','','3rd 9:12',14,null],['soon','','',null,null],['held','On hold','',7,null],['void','Called off','',null,null],['stopped','Suspended','',7,null],['stopped','Not checked','',3,null]])
  assert.deepEqual(s.counts,{total:8,done:3,live:1,soon:1,waiting:3,void:1});assert.deepEqual(s.open,[2,3],'only games somebody can still call are offered')
  assert.equal(s.status.live,1);assert.deepEqual(s.games.filter(g=>g.clock).map(g=>g.index),[2],'only a game being played has a clock')
  // Who needs whom, the pool's split, and the tiebreak game.
  assert.deepEqual([s.games[2].need,s.games[2].none,s.games[3].tiebreak,s.games[3].when],[{away:['JC'],home:['D.C.']},[],true,'Sun 8:20 PM'])
  assert.deepEqual(Object.keys(s.games[2].share),['away','home']);assert.equal(s.games[2].share.away+s.games[2].share.home,100)
})
test('an entry without a pick is named under its game; one that sent nothing at all is said once, not game by game',()=>{
  const s=sceneOf(week({four:{...FOUR,JC:['DET',null,'HOU','JAX',51],DJS:[null,null,null,null,null]}}))
  assert.deepEqual(s.games.map(g=>g.none),[[],['JC'],[],[]]);assert.deepEqual(s.games[1].need,{away:[],home:['D.C.','Thaddeus']})
  const djs=s.four.find(e=>e.name==='DJS');assert.deepEqual([djs.none,djs.outlook.text,djs.place],[true,'no picks this week',djs.place])
  assert.deepEqual(s.tiebreak.mine.map(m=>m.name).sort(),['D.C.','JC','Thaddeus'],'and it has no guess on the line')
})

test('your four: place, record, what final games alone make, how far first is and whether it is still possible',()=>{
  const s=sceneOf(week(chase)),by=Object.fromEntries(s.four.map(e=>[e.name,e]))
  assert.deepEqual(s.lead,{names:['field-0147'],count:1,mine:0,record:'4–0',says:'field-0147'})
  assert.deepEqual(s.four.map(e=>e.name),['DJS','Thaddeus','JC','D.C.'],'best placed first: level on wins, in the order of their tiebreak guesses (1, 3, 7 and 22 points off 44)')
  // By hand. DJS has DET and NYG (final, right) and IND and JAX, both behind now: 2–2 as it stands, 2–0 in final games.
  assert.deepEqual([by.DJS.place,by.DJS.record,by.DJS.finals,by.DJS.behind,by.DJS.outlook],['2nd','2–2','2–0','2 behind',{text:'can still finish first',tone:'win'}])
  // JC has HOU ahead and JAX behind: with both he is level with first at 3–1, and his 51 beats 47 once the total reaches 50.
  assert.deepEqual([by.JC.place,by.JC.record,by.JC.finals,by.JC.behind,by.JC.outlook],['4th','2–2','1–1','2 behind',{text:'can still finish first',tone:'win'}])
  // Thaddeus needs IND and TEN to be level at 3–1, and then his 41 is further from any total of 44 or more than first's 47.
  assert.deepEqual([by['D.C.'].place,by['D.C.'].outlook.text,by.Thaddeus.place,by.Thaddeus.outlook],['5th','can still finish first','3rd',{text:'out of first',tone:'quiet'}])
  assert.deepEqual(s.field,{size:5,withPicks:5});assert.equal(s.withheld,'')
  // Before the first game nobody has a place, and the tiebreak guess stands where the outlook will.
  const pre=sceneOf(week({...chase,games:PRE}));assert.deepEqual(pre.four.map(e=>[e.place,e.record,e.finals,e.behind,e.outlook.text,e.started]),Array(4).fill(0).map((_,i)=>['','0–0','','','tiebreak guess '+[66,51,45,41][i],false]));assert.equal(pre.lead,null)
  // Every game final, a numbered entry first: the week's result, in words that are no longer a projection.
  const done=sceneOf(week({...chase,games:FINAL}));assert.deepEqual(done.four.map(e=>[e.name,e.place,e.record,e.finals,e.outlook.text]),[['DJS','2nd','2–2','','out of first'],['Thaddeus','3rd','2–2','','out of first'],['JC','4th','2–2','','out of first'],['D.C.','5th','2–2','','out of first']])
  assert.equal(done.model.state,'final')
  // One of the four first on the final results: it is the gold one, and the leader line is its own.
  const won=sceneOf(week({field:0,others:[{name:'field-0001',picks:['CHI','DAL','IND','JAX'],guess:40}],games:FINAL}))
  assert.deepEqual(won.four.map(e=>[e.name,e.place,e.first,e.behind,e.outlook]).slice(0,2),[['DJS','1st',true,'in front',{text:'finished first',tone:'first'}],['Thaddeus','2nd',false,'level on wins',{text:'out of first',tone:'quiet'}]],'all four are 2–2 and the numbered entry 0–4: the closest guess at 44 is first')
  assert.deepEqual([won.lead.names,won.lead.mine,won.lead.says],[['DJS'],1,'DJS'])
  // Level leaders are tied for first, each of them; of the four alone they are named.
  const tied=sceneOf(week({field:0,four:{A:['DET','NYG','HOU','TEN',40],B:['DET','NYG','HOU','TEN',40],C:['CHI','DAL','IND','JAX',40]}}))
  assert.deepEqual([tied.lead.says,tied.lead.count,tied.four.map(e=>e.behind)],['A and B',2,['tied for first','tied for first','4 behind']])
  for(const e of [...s.four,...done.four,...won.four])assert.doesNotMatch(JSON.stringify(e),/T-\d|\bTB\b|PENDING|ALIVE|0 back|swing/)
})
test('with old scores or a hold the places stay and the paths to first are not said, in so many words',()=>{
  const old=sceneOf(week({...chase,stamp:iso(NOW-40000),fed:false}))
  assert.deepEqual([...new Set(old.four.map(e=>e.outlook.text))],['not said while scores are old']);assert.equal(old.withheld,'What can still happen is not said while scores are old.');assert.equal(old.ask,null)
  assert.deepEqual(old.four.map(e=>e.place),['2nd','3rd','4th','5th'],'the last known places stay')
  const unsure=sceneOf(week({...chase,settled:false}));assert.equal(unsure.withheld,'What can still happen is not said until this week’s sheet and rulings can be checked again.');assert.equal(unsure.ask,null)
  const hold=sceneOf(week({...chase,games:game(2,{state:'hold'})}))
  assert.deepEqual([...new Set(hold.four.map(e=>e.outlook.text))],['not said while this is on hold']);assert.equal(hold.withheld,'What can still happen is not said while a game is on hold.');assert.equal(hold.ask,null);assert.equal(hold.best(),null)
  assert.equal(sceneOf(week({...chase,hold:'rulings unavailable'})).withheld,'What can still happen is not said while the pool’s rulings can’t be read.')
  assert.equal(sceneOf(week({...chase,hold:'ruling under review'})).withheld,'What can still happen is not said while a ruling is under review.')
})
test('without the whole pool’s picks there are no places in the pool: the four stand among themselves on final games, and the scene says why',()=>{
  const s=sceneOf(week({published:false}))
  assert.deepEqual([s.model,s.field,s.lead,s.ask],[null,null,null,null]);assert.equal(s.withheld,'The whole pool’s picks are not published for this week, so there are no places in the pool to show.')
  assert.deepEqual(s.four.map(e=>[e.name,e.place,e.record,e.behind,e.first]),[['D.C.','tied 1st of 4','2–0','2 games left',false],['DJS','tied 1st of 4','2–0','2 games left',false],['JC','tied 3rd of 4','1–1','2 games left',false],['Thaddeus','tied 3rd of 4','1–1','2 games left',false]])
  assert.equal(statusText(s,NOW),'2 games on · updated just now','the games are still the games');assert.equal(s.best(),null);assert.deepEqual(s.sheet.entries,null)
  // Their guesses are published all the same, and the line and Picks show them (Week 1 of 2026 has no pool picks, and showed none).
  assert.deepEqual([s.tiebreak.says,s.tiebreak.total,s.tiebreak.lead],[['Level on wins? The closest guess at the JAX–TEN total goes ahead.','It is 44 so far.'],44,null])
  assert.deepEqual(s.tiebreak.mine,[{name:'D.C.',guess:66,diff:22},{name:'DJS',guess:45,diff:1},{name:'JC',guess:51,diff:7},{name:'Thaddeus',guess:41,diff:3}]);assert.deepEqual(s.four.map(e=>e.guess),[66,45,51,41])
  // Before any score either, only the names.
  const wait=sceneOf(week({published:false,games:PRE,share:{ready:false,reason:'Scores for this week are still loading.'}}));assert.deepEqual(wait.four.map(e=>[e.name,e.place,e.record]),Object.keys(FOUR).map(n=>[n,'','']))
  assert.deepEqual([wait.tiebreak.total,wait.tiebreak.mine],[null,Object.entries(FOUR).map(([name,e])=>({name,guess:e[4],diff:null}))])
  // No guess is made up for an entry that sent none, and none stands when the tiebreak game was called off, as with the pool's picks.
  const none=sceneOf(week({published:false,four:{...FOUR,JC:['DET','DAL','HOU','JAX',null],Thaddeus:[null,null,null,null,null]}}));assert.deepEqual([none.tiebreak.mine.map(m=>m.name),none.four.map(e=>[e.name,e.guess])],[['D.C.','DJS'],[['D.C.',66],['DJS',45],['JC',null],['Thaddeus',null]]])
  for(const published of [true,false]){const off=sceneOf(week({published,games:game(3,{state:'void'})}));assert.deepEqual([off.tiebreak.mine,off.four.map(e=>e.guess)],[[],[null,null,null,null]],String(published))}
})

test('the tiebreak: its facts and one or two sentences, in every state of its game',()=>{
  const live=sceneOf(week(chase)).tiebreak
  assert.deepEqual([live.state,live.match,live.total,live.lead],['live','JAX–TEN',44,{name:'field-0147',guess:47}])
  assert.deepEqual(live.mine,[{name:'DJS',guess:45,diff:1},{name:'Thaddeus',guess:41,diff:3},{name:'JC',guess:51,diff:7},{name:'D.C.',guess:66,diff:22}])
  // Two of the four on one record and apart on the tiebreak show the rule better than any explanation.
  assert.deepEqual(live.says,['Level on wins? The closest guess at the JAX–TEN total goes ahead.','DJS is 1 point off and Thaddeus is 3, so DJS is 2nd and Thaddeus 3rd on the same record.'])
  assert.equal(sceneOf(week({field:0,four:{A:['DET','NYG','HOU','TEN',40],B:['CHI','DAL','IND','JAX',40]}})).tiebreak.says[1],'It is 44 so far.','with nobody level, the total alone')
  const pre=sceneOf(week({...chase,games:PRE})).tiebreak;assert.deepEqual([pre.state,pre.total,pre.says[1]],['pre',null,'That game has not started, so there is no total yet.']);assert.equal(pre.mine.length,4)
  const done=sceneOf(week({...chase,games:FINAL})).tiebreak;assert.deepEqual([done.state,done.total,done.says[1]],['final',44,'DJS is 1 point off and Thaddeus is 3, so DJS is 2nd and Thaddeus 3rd on the same record.'])
  assert.equal(sceneOf(week({field:0,games:FINAL,four:{A:['DET','NYG','HOU','TEN',40],B:['CHI','DAL','IND','JAX',40]}})).tiebreak.says[1],'The total was 44.')
  const off=sceneOf(week({...chase,games:game(3,{state:'void'})})).tiebreak;assert.deepEqual([off.state,off.total,off.mine,off.lead,off.says],['void',null,[],null,['JAX–TEN was called off, so there is no tiebreak this week. Entries level on wins share their place.']])
  const held=sceneOf(week({...chase,games:game(3,{state:'hold'})})).tiebreak;assert.deepEqual([held.state,held.total,held.says[1]],['held',null,'That game is on hold, so its total is not used yet.'])
})
test('the line of guesses: equal guesses share a plate, near ones go up a row, far ones stay on the line, and nothing is drawn without a guess',()=>{
  const tb=(guesses,o={})=>({state:'live',match:'A–B',total:44,lead:null,mine:guesses.map((guess,i)=>({name:['D.C.','JC','DJS','Thaddeus','Eve'][i],guess,diff:Math.abs(44-guess)})),says:[],...o})
  const wide=text=>plateWidth(text,15,6),picture=tiebreakLine(tb([66,51,45,41],{lead:{name:'field-0147',guess:47}}),{width:380,plateWidth:wide})
  assert.deepEqual([Math.round(gothicWidth('THADDEUS',18)*10)/10,Math.round(gothicWidth('10–8',25)*10)/10,plateWidth('THADDEUS 41',15,6)],[51.8,33.2,67],'the widths are the font\'s own (the kit that drew the pictures measures the same)')
  assert.deepEqual(picture.plates.map(p=>[p.text,p.row]),[['Thaddeus 41',0],['DJS 45',0],['JC 51',0],['D.C. 66',0]],'as the approved picture: one row');assert.equal(picture.rows,1)
  assert(picture.plates.every((p,i,a)=>p.left<=p.x-6&&p.left+p.width>=p.x+6&&(!i||p.left>=a[i-1].left+a[i-1].width+4)),'DJS stands a few pixels aside so that THADDEUS is whole: no two touch, and each stem is under its own plate')
  assert.deepEqual([picture.total,picture.lead.guess],[{value:44,x:picture.total.x,final:false},47]);assert(picture.plates.every(p=>p.left>=0&&p.left+p.width<=380),'every plate is inside the line')
  assert(picture.ticks.length>=3&&picture.ticks.every(t=>t.value%5===0&&t.x>=0&&t.x<=380))
  // One to five equal guesses: one plate with every name, never a pile of plates on one spot.
  for(let n=1;n<=5;n++){const g=tiebreakLine(tb(Array(n).fill(45)),{width:288,plateWidth:wide});assert.deepEqual([g.plates.length,g.rows,g.plates[0].names.length],[1,1,n]);assert(g.plates[0].left>=0&&g.plates[0].left+g.plates[0].width<=288,n+' names fit the narrowest phone')}
  assert.equal(tiebreakLine(tb([45,45,45])).plates[0].text,'D.C. · JC · DJS 45')
  // Four guesses a point apart and nothing else on the scale: they step aside a little and stay on the line.
  assert.equal(tiebreakLine(tb([44,45,46,47]),{width:288,plateWidth:wide}).rows,1)
  // With a far one on the scale too they cannot stand side by side: they go up a row, and the box is told how many rows there are.
  const close=tiebreakLine(tb([41,43,46,60]),{width:288,plateWidth:wide});assert.equal(close.rows,2,'two rows are enough on a narrow phone');assert.deepEqual(close.plates.map(p=>p.row),[0,1,0,0])
  for(const row of [0,1]){const on=close.plates.filter(p=>p.row===row).sort((a,b)=>a.left-b.left);for(let i=1;i<on.length;i++)assert(on[i].left>=on[i-1].left+on[i-1].width)}
  // Far apart: the scale stretches, the ticks thin out, and the far one is still on it.
  const far=tiebreakLine(tb([3,45,120,300]),{width:320,plateWidth:wide});assert(far.hi>=300&&far.lo<=3);assert(far.ticks.length<=8,'no forest of ticks');assert.deepEqual(far.plates.map(p=>p.guess),[3,45,120,300]);assert(far.plates.every(p=>p.left>=0&&p.left+p.width<=320))
  // Before the game there is no total; after it the total is final; without a guess or a tiebreak there is no line at all.
  assert.equal(tiebreakLine(tb([41,45],{state:'pre',total:null})).total,null);assert.equal(tiebreakLine(tb([41,45],{state:'final'})).total.final,true)
  assert.deepEqual([tiebreakLine(tb([])),tiebreakLine(null),tiebreakLine({state:'void',mine:[],total:null,lead:null})],[null,null,null])
})

test('what if: the same projection asked again with chosen games over; the tiebreak game’s own result is asked without its total',()=>{
  const w=week(chase),s=sceneOf(w)
  const after=s.ask({2:'home',3:'away'}),places=m=>Object.fromEntries(m.rows.map(r=>[r.name,[r.rank,r.w+'–'+r.l]]))
  assert.deepEqual(places(after),{'D.C.':[1,'4–0'],DJS:[1,'4–0'],JC:[3,'2–2'],Thaddeus:[3,'2–2'],'field-0147':[3,'2–2']},'by hand: IND and JAX win, so D.C. and DJS have all four and the other three have two each')
  assert.equal(after.leaders.length,2,'level records share first: nobody knows the total yet');assert.equal(after.rows[0].outlook,undefined,'and no paths are worked out for a question')
  // One game chosen, the tiebreak game left as it stands (TEN ahead, 44 points): four are 3–1 and the guesses order them.
  assert.deepEqual(places(s.ask({2:'home'})),{DJS:[1,'3–1'],Thaddeus:[2,'3–1'],'field-0147':[2,'3–1'],'D.C.':[4,'3–1'],JC:[5,'1–3']},'by hand: 45, then 41 and 47 (both 3 off), then 66')
  assert.deepEqual(s.ask({}).rows.map(r=>[r.name,r.rank]),s.model.rows.map(r=>[r.name,r.rank]),'nothing chosen is the picture as it stands')
  // Never for a game that is over, called off or on hold, a side that is not one, or a week whose paths are withheld.
  assert.deepEqual([s.ask({0:'home'}),s.ask({9:'home'}),whatIfRace(w.race,null),whatIfRace({...w.race,delayed:true},{2:'home'}),whatIfRace({...w.race,hold:'game on hold'},{2:'home'}),whatIfRace(null,{2:'home'})],[null,null,null,null,null,null])
  assert.deepEqual(s.ask({2:'draw'}).rows.map(r=>r.rank),s.model.rows.map(r=>r.rank),'a side that is neither is not a choice')
  assert.deepEqual(w.race.games.map(g=>[g.live,g.final]),[[false,true],[false,true],[true,false],[true,false]],'and the race it was asked of is untouched')
})
test('the sentence about the last games is said only when it is true and worth saying',()=>{
  const s=sceneOf(week(chase)),best=s.best()
  assert.deepEqual(best,{text:'If IND and JAX both come back, D.C. and DJS are tied for 1st at 4–0.',chosen:{2:'home',3:'away'},names:['D.C.','DJS']})
  assert.equal(s.best(),best,'worked out once for a scene')
  // Checked against every ending, by hand: three of the four put one of them level for first, and only that one with nobody else.
  const ends={};for(const a of ['away','home'])for(const b of ['away','home']){const m=s.ask({2:a,3:b});ends[a+b]=m.leaders.map(r=>r.name).sort().join()}
  assert.deepEqual(ends,{awayaway:'D.C.,DJS,JC,field-0147',awayhome:'field-0147',homeaway:'D.C.,DJS',homehome:'D.C.,DJS,Thaddeus,field-0147'})
  // A side that is ahead "wins"; one game is said alone; a game whose result makes no difference is left out of the condition.
  const ahead=sceneOf(week({...chase,games:[GAMES[0],GAMES[1],{...GAMES[2],as:10,hs:14},{...GAMES[3],as:24,hs:20}]})).best();assert.equal(ahead.text,'If IND and JAX both win, D.C. and DJS are tied for 1st at 4–0.')
  const one=sceneOf(week({field:0,others:[{name:'field-0001',picks:['DET','NYG','HOU','JAX'],guess:40}],games:[GAMES[0],GAMES[1],GAMES[2],{...GAMES[3],state:'final',as:27,hs:24}]})).best()
  // With the tiebreak game over (51 points) the guesses count again: DJS's 45 is closer than D.C.'s 66, so DJS alone is first.
  assert.equal(one.text,'If IND comes back, DJS is 1st at 4–0.');assert.deepEqual(one.chosen,{2:'home'})
  // Only the tiebreak game open: a JAX win leaves D.C., JC and DJS at 3–1 with the numbered entry that has HOU and TEN, and
  // with that game's total unknown they share first; a TEN win leaves that entry alone at 4–0.
  const shared=sceneOf(week({field:0,others:[{name:'field-0001',picks:['DET','NYG','HOU','TEN'],guess:40}],games:[GAMES[0],GAMES[1],{...GAMES[2],state:'final'},GAMES[3]]})).best()
  // DJS is level on wins in that ending too, but out of first already (JAX can only win with 49 points or more on the board, and
  // 45 is then never the closest guess): the rows say so, and the sentence does not name DJS as first against them.
  assert.equal(shared.text,'If JAX comes back, D.C. and JC are tied for 1st with 1 other at 3–1.')
  assert.equal(sceneOf(week({field:0,others:[{name:'field-0001',picks:['DET','NYG','HOU','TEN'],guess:40}],games:[GAMES[0],GAMES[1],{...GAMES[2],state:'final'},GAMES[3]]})).four.find(e=>e.name==='DJS').outlook.text,'out of first')
  // Not said: when no ending puts one of the four first, when every ending does, with more than three games open, before the
  // first score, with old scores or a hold, without the pool's picks, or when none of the four has picks.
  assert.equal(sceneOf(week({field:0,others:[{name:'field-0001',picks:['DET','NYG','HOU','TEN'],guess:40}],four:{A:['CHI','DAL','HOU','TEN',40]}})).best(),null,'no ending: the numbered entry has the same two sides and two wins more')
  assert.equal(sceneOf(week({field:0,others:[{name:'field-0001',picks:['CHI','DAL','HOU','TEN'],guess:40}],four:{A:['DET','NYG','IND','JAX',40],B:['DET','NYG','HOU','TEN',40]}})).best(),null,'every ending')
  const five=[GAMES[0],...['A','B','C','D'].map((x,i)=>({away:x+'1',home:x+'2',state:'live',as:3,hs:7,tiebreak:i===3}))];assert.equal(BEST_MAX,3)
  assert.equal(sceneOf(week({games:five,field:0,others:[{name:'field-0001',picks:['DET','A2','B2','C2','D2'],guess:40}],four:{A:['DET','A1','B1','C1','D1',40]}})).best(),null,'too many games to say in a sentence')
  for(const w of [week({...chase,games:PRE}),week({...chase,stamp:iso(NOW-60000),fed:false}),week({...chase,settled:false}),week({...chase,published:false}),week({...chase,four:{A:[null,null,null,null,null]}})])assert.equal(sceneOf(w).best(),null)
  assert.equal(bestCase(null,null),null)
})

test('the sheet, the rulings and the season’s one line',()=>{
  const s=sceneOf(week({...chase,rulings:0}))
  assert.deepEqual(s.sheet,{revision:1,publishedAt:'2026-12-03T14:00:00Z',day:'Dec 3',published:'Dec 3, 2026',time:'Dec 3, 9:00 AM',entries:5,withPicks:5,games:4,news:'Week 13 picks came out Dec 3'})
  assert.equal(sceneOf(week({revision:3})).sheet.news,'Week 13 picks were updated Dec 3');assert.equal(sceneOf(week({publishedAt:null})).sheet.news,'')
  assert.deepEqual([s.rulings,sceneOf(week({rulings:1})).rulings.text,sceneOf(week({rulings:3})).rulings.text],[{known:true,count:0,text:'None this week'},'1 ruling','3 rulings'])
  const w=week();w.rules={ready:true,model:{state:'hold',heading:'x',text:'y'}};assert.equal(sceneOf(w).rulings.text,'Can’t be read right now');w.rules={ready:false};assert.equal(sceneOf(w).rulings.text,'')
  const people=(...r)=>r.map(([name,w,l])=>({name,season:w==null?null:{w,l}}))
  assert.equal(seasonLead({status:'complete',people:people(['D.C.',113,67],['JC',126,54],['DJS',120,60],['Thaddeus',120,60])}),'JC leads your four, 126–54')
  assert.equal(seasonLead({status:'delayed',people:people(['A',10,2],['B',10,2],['C',9,3])}),'A and B lead, 10–2');assert.equal(seasonLead({status:'complete',people:people(['A',5,5],['B',5,5])}),'All level at 5 wins')
  assert.deepEqual([seasonLead(null),seasonLead({status:'loading',people:people(['A',1,1])}),seasonLead({status:'incomplete',people:people(['A',1,1])}),seasonLead({status:'complete',people:people(['A'])})],['','','',''])
})

test('a scene is the same object until something a screen shows has changed, and only its time moves',()=>{
  const first=sceneOf(week(chase)),again=sceneOf(week({...chase,stamp:iso(NOW+6000)}),{now:NOW+10000,previous:first})
  assert.equal(again,first,'a score check that changed nothing gives the screens nothing to do');assert.equal(first.stamp,iso(NOW+6000),'and the line’s age still starts again')
  const best=first.best();assert.equal(again.best(),best)
  const scored=sceneOf(week({...chase,games:game(2,{hs:17})}),{previous:first});assert.notEqual(scored,first);assert.notEqual(scored.print,first.print)
  for(const [what,w] of [['a clock',week({...chase,games:game(2,{clock:'8:59 - 3rd'})})],['old scores',week({...chase,stamp:iso(NOW-40000),fed:false})],['a sheet that could not be checked',week({...chase,share:{publishedStale:true}})],['another revision',week({...chase,revision:2})],['a ruling',week({...chase,rulings:1})]])
    assert.notEqual(sceneOf(w,{previous:first}),first,what)
  assert.notEqual(sceneOf(week(chase),{paused:true,previous:first}),first,'Survivor taking the page')
  // Nothing about anybody but the four and the numbers the pool gave the rest ever leaves the scene.
  const names=JSON.stringify([first.four,first.lead,first.tiebreak,first.games,first.status,first.sheet]);for(const m of names.matchAll(/"name":"([^"]+)"/g))assert.match(m[1],/^(?:D\.C\.|JC|DJS|Thaddeus|field-\d{4})$/)
  // And the module is pure: it never touches a page, a clock of its own, storage or the network.
  assert.doesNotMatch(readFileSync(new URL('./scene.js',import.meta.url),'utf8').replace(/\/\/.*$/gm,''),/\bdocument\b|\bwindow\b|localStorage|\bfetch\(|setTimeout|setInterval|innerHTML/)
})
test('the words for a row and an outlook cover every answer the projection can give',()=>{
  for(const [outlook,text,tone] of [['Can finish first','can still finish first','win'],['Out of first','out of first','quiet'],['Can still be level for first','can still be level for first','win'],['Projected first','first as it stands, not official yet','quiet'],['Level on wins','level on wins, not official yet','quiet'],
    ['Outside projected first','out of first as it stands','quiet'],['First on results','finished first','first'],['Level for first','level for first','quiet'],['No picks','no picks this week','quiet'],['Something new','something new','quiet']])
    assert.deepEqual(outlookWords({picks:[],outlook},{state:'live'}),{text,tone},outlook)
  assert.deepEqual([outlookWords({picks:[],outlook:'First undecided'},{state:'live',hold:''}).text,outlookWords(null).text,outlookWords({picks:[],none:true}).text,outlookWords({picks:[],guess:null}).text],['too close to say yet','no picks this week','no picks this week',''])
  assert.deepEqual([{back:null},{back:0,lead:true},{back:0},{back:3}].map(behindWords),['','in front','level on wins','3 behind'])
  const m=sceneOf(week(chase)).model,r=m.rows.find(x=>x.name==='DJS');assert.deepEqual(rowWords(r,m),{place:'2nd',record:'2–2',finals:'2–0',behind:'2 behind',outlook:{text:'can still finish first',tone:'win'},first:false})
})
