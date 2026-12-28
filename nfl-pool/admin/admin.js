import {createClient} from 'https://cdn.jsdelivr.net/npm/@neondatabase/neon-js@0.7.0-beta/+esm';
import {publicationPreflight} from './publication-guard.js?v=1';
import {pdfRecoveryApplies,attemptPdfFieldRecovery} from './pdf-field-recovery.js?v=2';
import {TARGETS,detectWeek,groupPdfTextItems,carryForwardWeekHints,parseDocumentGroups,chooseBestCandidate,validateConfig,easternKickoffDate} from './parser-core.js?v=15';
// Admin never runs on a Vercel preview: from there it would change the live pool (synthetic staging publications: nfl-pool/push/release.mjs staging-publish).
if(/^https:\/\/nfl-pool-personal-[a-z0-9-]{1,60}-r88510179-collabs-projects\.vercel\.app$/.test(globalThis.location?.origin??'')){document.body.textContent='Admin is switched off on preview deployments: from here it would change the live pool. Use Admin at picks.smokkeventures.com.';throw new Error('Admin is disabled on preview deployments');}

const NEON_AUTH_URL='https://ep-muddy-forest-au7eygkw.neonauth.c-10.us-east-1.aws.neon.tech/nfl_pool/auth';
const NEON_DATA_URL='https://ep-muddy-forest-au7eygkw.apirest.c-10.us-east-1.aws.neon.tech/nfl_pool/rest/v1';
const ESPN_SCOREBOARD='https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard';
const ADMIN_EMAIL='djsmokke@gmail.com';
const now=new Date(),DEFAULT_SEASON=now.getUTCMonth()<2?now.getUTCFullYear()-1:now.getUTCFullYear();
const neon=createClient({auth:{url:NEON_AUTH_URL},dataApi:{url:NEON_DATA_URL}});

const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const norm=x=>({JAC:'JAX',WSH:'WAS'}[x]||x);
let session=null,currentFile=null,candidates=[],candidate=null,scheduleVerified=false;
let fileGeneration=0,parseGeneration=0,candidateFile=null,candidateFileGeneration=-1,candidateCompetitionSize,publishInFlight=false;
// The accepted Total pool entries value is the authoritative count; the field only displays it. An edit is accepted only
// while no publish is in flight: during a publish the value is frozen and the field is put back to it.
let totalEntriesInput={raw:'',badInput:false};
// A publish whose write the database neither confirmed nor refused: its read-back failed, or found nothing written yet (a
// write whose response was lost can still commit afterwards). The next publish of that week checks whether it landed
// before writing anything, so a write that did land is not written a second time.
let lastAttempt=null;
// HDC-14: the typed absent-game confirmation a candidate was validated with (WEEK N AWAY @ HOME ABSENT, one per line). A
// sheet game the week's NFL feed no longer lists (no listing of either team) is published only with its exact phrase, as
// an explicit exception the locked week records; it is published without an event id. The confirmation is part of the
// validated state: changing it invalidates the candidate, and it is frozen while a publish is running.
let candidateAbsence=null;
const ABSENT_EXCEPTION='absent-from-week-feed';

function selectedSeason(){const n=Number($('season').value);if(!Number.isInteger(n)||n<2020||n>2100)throw new Error('Season must be between 2020 and 2100.');return n}
function totalEntriesField(){const el=$('totalEntries');return{raw:String(el.value??'').trim(),badInput:!!el.validity?.badInput}}
function acceptTotalEntries(){if(!publishInFlight)totalEntriesInput=totalEntriesField()}
function totalEntriesShown(){const f=totalEntriesField();return f.raw===totalEntriesInput.raw&&f.badInput===totalEntriesInput.badInput}
function showTotalEntries(){$('totalEntries').value=totalEntriesInput.raw}
// Optional independent cross-check for the total pool entry count. Blank means the parser derives the full field directly
// from the validated weekly sheet, matching the normal weekly workflow. A supplied count is only compared, never used to shape it.
function totalEntriesState(){const {raw,badInput}=totalEntriesInput;if(badInput)return{ok:false};if(!raw)return{ok:true,value:null};const n=/^\d+$/.test(raw)?Number(raw):NaN;return Number.isSafeInteger(n)&&n>=TARGETS.length?{ok:true,value:n}:{ok:false}}
function selectedCompetitionSize(){acceptTotalEntries();const s=totalEntriesState();if(!s.ok)throw new Error(`Total pool entries must be a whole number of at least ${TARGETS.length}, or left blank.`);return s.value}
function competitionSizeCurrent(value){const s=totalEntriesState();return s.ok&&s.value===value}
const fieldUnavailableReason=c=>(c?.fullFieldIssues||[]).join('; ')||'regular competition field could not be validated';
// Which path validated the field, in the publisher's terms. The (sticky) status line stays short; the review shows what
// automatic PDF recovery proved. Missing or invalid cells stay unscored and missing tiebreaks stay blank: nothing is guessed.
const recoveryNote=c=>c?.recovery?' Automatic PDF recovery verified the full table (the standard parse could not chain it); see the review for details.':'';
const plural=(n,one,many)=>`${n} ${n===1?one:many}`;
function recoveryDetails(c){
  const r=c?.recovery;if(!r)return'';
  return `✓ Automatic PDF recovery: ${plural(r.anonymousEntries,'anonymous entry','anonymous entries')} and ${plural(r.noSubmissions,'no-submission row','no-submission rows')} verified on ${plural(r.pages,'page','pages')}, no gaps or missing pages · ${plural(r.invalidCells+r.missingCells,'pick cell','pick cells')} left unscored · ${plural(r.missingTiebreaks||0,'tiebreak','tiebreaks')} left blank`;
}
const trackedNoSubmission=p=>Array.isArray(p?.pickNumbers)&&p.pickNumbers.length>0&&p.pickNumbers.every(n=>n===null)&&p.tiebreak===null;
function message(text,type='info'){$('message').className=`notice ${type}`;$('message').textContent=text;$('message').hidden=!text}
function fileContextCurrent(file,generation){return !!file&&currentFile===file&&fileGeneration===generation}
const absenceText=()=>String($('absenceConfirm').value??'');
const absenceShown=()=>absenceText()===candidateAbsence;
// Parsing suggests a game for validation only. A new review starts with no designation, and only the publisher's own choice in
// this review (designation) is one. The game and the permission are given for one publication by the person signed in: a new
// review, a sign-in, a sign-out and a publication each end them.
let designation=null;
function releaseApproved(c){
  const cfg=c?.config,index=cfg?.tiebreakGameIndex;
  return designation!==null&&designation===index&&!!cfg?.games[index]&&$('tiebreakGame').value===String(index)
    &&$('allowDisclosure').checked===true;
}
function endApproval(){designation=null;$('tiebreakGame').value='';$('allowDisclosure').checked=false}
function canPublish(){return releaseApproved(candidate)&&!!session&&!!candidate&&publicationPreflight(candidate).length===0&&scheduleVerified&&candidateFile===currentFile&&candidateFileGeneration===fileGeneration&&competitionSizeCurrent(candidateCompetitionSize)&&totalEntriesShown()&&absenceShown()}
function setBusy(on,text='Working…'){$('busy').hidden=!on;$('busyText').textContent=text;$('parseBtn').disabled=on||!currentFile;$('publishBtn').disabled=on||!canPublish();$('sendCode').disabled=on;$('verifyCode').disabled=on;$('season').disabled=on;$('totalEntries').disabled=on;$('absenceConfirm').disabled=on;$('detectedWeek').disabled=on;$('tiebreakGame').disabled=on;$('allowDisclosure').disabled=on;$('replaceLocked').disabled=on}
function staleFileError(){const e=new Error('Selected file changed while validation was running.');e.name='StaleFileContext';return e}
function assertFileContext(file,generation,operation=null){if(!fileContextCurrent(file,generation)||(operation!==null&&operation!==parseGeneration))throw staleFileError()}
// Private lookup. The names stay in this tab: they come from the validated original file and go into no row, request, log or
// message. A field number belongs to one published sheet, so every answer first reads the published row again (another tab, a
// replacement or a correction may have changed the week) and is given only while that row was made from exactly this file.
let lookups=0;
function clearLookup(){
  lookups++;$('aliasName').value='';$('aliasResult').textContent='';
}
function closeLookup(){
  clearLookup();$('aliasLookup').open=false;
}
const nameKey=value=>String(value??'').normalize('NFKC').replace(/\p{Cf}/gu,'').trim().replace(/\s+/g,' ').toLowerCase();
const fieldNumber=i=>'field-'+String(i+1).padStart(3,'0');
$('aliasLookup').addEventListener('toggle',()=>{if(!$('aliasLookup').open)clearLookup()});
$('aliasName').addEventListener('input',()=>{lookups++;$('aliasResult').textContent=''});
$('findAlias').addEventListener('click',async()=>{
  const name=nameKey($('aliasName').value),sheet=candidate,file=candidateFile,generation=candidateFileGeneration;
  clearLookup();const mine=lookups;
  if(!sheet||!fileContextCurrent(file,generation)){closeLookup();return}
  if(!session){$('aliasResult').textContent='Sign in to look up a field number.';return}
  if(publishInFlight){$('aliasResult').textContent='Publishing is in progress. Look the number up when it has finished.';return}
  $('aliasResult').textContent='Checking what is published…';
  let said='The published week could not be checked, so no number is given. Try again.';
  try{
    const [row,digest]=await Promise.all([readWeek(sheet.config.season,sheet.config.week),sha256(file)]);
    const names=sheet.localFieldNames,entries=row?.config?.fieldEntries;
    if(row?.status!=='locked')said=`Week ${sheet.week} is not published yet. Field numbers count once it is.`;
    else if(row.source_sha256!==digest)said=`Week ${sheet.week} was published from another file (revision ${row.revision}). Read that sheet here to look a number up.`;
    else{
      const matches=name&&Array.isArray(names)&&Array.isArray(entries)&&names.length===entries.length?names.flatMap((n,i)=>nameKey(n)===name?[i]:[]):[];
      said=matches.length===1&&entries[matches[0]]?.id===fieldNumber(matches[0])?
        `Week ${sheet.week} · Revision ${row.revision} · ${fieldNumber(matches[0])}`:
        'No unique match. Check the original sheet before sharing a number.';
    }
  }catch{ /* Said above. The error could quote what was asked for, so it is neither shown nor logged. */ }
  // A closed panel, a later search, another file or a sign-out in the meantime gets no late answer.
  if(mine===lookups&&$('aliasLookup').open&&session&&candidate===sheet&&fileContextCurrent(file,generation)&&$('aliasName').value==='')$('aliasResult').textContent=said;
});
function invalidateParsedState(){closeLookup();endApproval();candidates=[];candidate=null;scheduleVerified=false;candidateFile=null;candidateFileGeneration=-1;candidateCompetitionSize=undefined;$('review').hidden=true;$('publishResult').hidden=true;$('weekChoice').hidden=true;$('replaceLocked').checked=false;$('publishBtn').disabled=true}

async function refreshSession(){
  const result=await neon.auth.getSession();
  const data=result?.data||null,user=data?.user||null,s=data?.session||null;
  if(result?.error)console.warn('Session check failed',result.error);
  const signedIn=!!session;
  session=s&&user?{session:s,user}:null;
  if(session&&session.user?.email?.toLowerCase()!==ADMIN_EMAIL){await neon.auth.signOut();session=null}
  if(!signedIn&&session)endApproval();
  renderAuth();
}
function renderAuth(){const signed=!!session;if(!signed){closeLookup();endApproval()}$('signedOut').hidden=signed;$('signedIn').hidden=!signed;$('signedEmail').textContent=signed?session.user.email:'';$('publishBtn').disabled=!canPublish();$('authState').textContent=signed?'AUTHORIZED':'SIGN IN REQUIRED';$('authState').className=`pill ${signed?'ok':'warn'}`}
function setCurrentFile(file){
  if(publishInFlight){message('Publishing is in progress. Wait for it to finish before changing files.','info');return}
  fileGeneration++;parseGeneration++;currentFile=file||null;invalidateParsedState();setBusy(false);
  $('fileName').textContent=currentFile?`${currentFile.name} · ${(currentFile.size/1024).toFixed(0)} KB`:'No file selected';$('parseBtn').disabled=!currentFile;
}

$('sendCode').addEventListener('click',async()=>{
  $('sendCode').disabled=true;message('');
  try{
    const {error}=await neon.auth.emailOtp.sendVerificationOtp({email:ADMIN_EMAIL,type:'sign-in'});
    if(error)throw error;
    $('otpWrap').hidden=false;$('otp').focus();message(`Sign-in code sent to ${ADMIN_EMAIL}.`,'success');
  }catch(e){message(`Could not send sign-in code: ${e.message||e}`,'error')}
  finally{$('sendCode').disabled=false}
});
$('verifyCode').addEventListener('click',async()=>{
  const otp=$('otp').value.trim();if(!/^\d{4,10}$/.test(otp)){message('Enter the numeric code from your email.','error');return}
  setBusy(true,'Verifying sign-in…');message('');
  try{
    const {error}=await neon.auth.signIn.emailOtp({email:ADMIN_EMAIL,otp});if(error)throw error;
    $('otp').value='';$('otpWrap').hidden=true;await refreshSession();
    if(!session)throw new Error('Authentication completed but no authorized session was created.');
    message('Signed in securely.','success');
  }catch(e){message(`Sign-in failed: ${e.message||e}`,'error')}
  finally{setBusy(false)}
});
$('otp').addEventListener('keydown',e=>{if(e.key==='Enter'){$('verifyCode').click()}});
$('signOut').addEventListener('click',async()=>{await neon.auth.signOut();session=null;renderAuth();message('Signed out.','info')});

$('season').value=String(DEFAULT_SEASON);
$('season').addEventListener('change',()=>{parseGeneration++;invalidateParsedState();message('Season changed. Read the weekly sheet again.','info')});
function totalEntriesChanged(){if(publishInFlight){showTotalEntries();message('Publishing is in progress. Total pool entries cannot be changed until it finishes.','info');return}const had=!!candidate;acceptTotalEntries();parseGeneration++;invalidateParsedState();setBusy(false);if(had)message('Total pool entries changed. Read the weekly sheet again.','info')}
$('totalEntries').addEventListener('input',totalEntriesChanged);
$('totalEntries').addEventListener('change',totalEntriesChanged);
function absenceChanged(){if(publishInFlight){$('absenceConfirm').value=candidateAbsence??'';message('Publishing is in progress. The absent-game confirmation cannot be changed until it finishes.','info');return}const had=!!candidate;parseGeneration++;invalidateParsedState();setBusy(false);if(had)message('Absent-game confirmation changed. Read the weekly sheet again.','info')}
$('absenceConfirm').addEventListener('input',absenceChanged);
$('absenceConfirm').addEventListener('change',absenceChanged);
$('file').addEventListener('change',()=>setCurrentFile($('file').files?.[0]||null));
$('drop').addEventListener('dragover',e=>{e.preventDefault();$('drop').classList.add('over')});
$('drop').addEventListener('dragleave',()=>$('drop').classList.remove('over'));
$('drop').addEventListener('drop',e=>{e.preventDefault();$('drop').classList.remove('over');const f=e.dataTransfer.files?.[0];if(f)setCurrentFile(f)});

async function pdfGroups(file){
  const pdfjs=await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc='https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
  const data=new Uint8Array(await file.arrayBuffer());let pdf;
  try{pdf=await pdfjs.getDocument({data}).promise}
  catch(e){throw new Error(`This PDF could not be read (${e?.message||e}). Nothing was changed. Download the organizer's sheet again and select the new copy, or ask the organizer for a fresh PDF export.`)}
  const groups=[];
  for(let n=1;n<=pdf.numPages;n++){
    const page=await pdf.getPage(n),content=await page.getTextContent(),sourceRows=groupPdfTextItems(content.items).map(r=>({...r,kind:'pdf',pageNumber:n})),lines=sourceRows.map(r=>r.text),week=lines.map(detectWeek).find(Boolean)||null;
    groups.push({week,lines,sourceRows,pageNumber:n,pageFingerprint:lines.join('\n').replace(/\s+/g,' ').trim().toLowerCase()});
  }
  return carryForwardWeekHints(groups);
}
async function spreadsheetGroups(file){
  const XLSX=await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
  const wb=XLSX.read(await file.arrayBuffer(),{type:'array'}),groups=[];
  for(const sheetName of wb.SheetNames){
    const ws=wb.Sheets[sheetName],rows=XLSX.utils.sheet_to_json(ws,{header:1,raw:false,defval:''});
    const sourceRows=rows.map((row,i)=>{const cells=row.map(v=>String(v).trim());return{kind:'spreadsheet',sheetName,rowNumber:i+1,cells,text:cells.filter(Boolean).join(' ')}}).filter(r=>r.text);
    const lines=sourceRows.map(r=>r.text),week=detectWeek(sheetName)||lines.map(detectWeek).find(Boolean)||null;
    groups.push({week,lines,sourceRows,sheetName});
  }
  return groups;
}
async function fileGroups(file){const ext=file.name.toLowerCase().split('.').pop();if(ext==='pdf'||file.type==='application/pdf')return pdfGroups(file);if(['xlsx','xls','xlsm'].includes(ext))return spreadsheetGroups(file);throw new Error('Use a PDF, XLSX, XLS, or XLSM weekly sheet.')}

$('parseBtn').addEventListener('click',async()=>{
  const sourceFile=currentFile,sourceGeneration=fileGeneration;if(!sourceFile)return;const operation=++parseGeneration;
  setBusy(true,'Reading weekly sheet…');message('');invalidateParsedState();
  try{
    const expectedCompetitionSize=selectedCompetitionSize(),typedAbsences=absenceText();
    const groups=await fileGroups(sourceFile);assertFileContext(sourceFile,sourceGeneration,operation);
    const season=selectedSeason(),parsedCandidates=parseDocumentGroups(groups,{filename:sourceFile.name,season,expectedCompetitionSize});assertFileContext(sourceFile,sourceGeneration,operation);
    // Automatically recover only from the same, still-selected PDF and only when independent column geometry and an
    // unbroken table prove every source row. Any doubt stays blocked, with the specific reason shown to the publisher.
    const localCandidates=[];
    for(const c of parsedCandidates){
      const weekGroups=groups.filter(g=>g.week===c.week);
      if(!pdfRecoveryApplies(weekGroups,c)){localCandidates.push(c);continue}
      const options=expectedCompetitionSize===null?await previousFieldEvidence(season,c.week):{};assertFileContext(sourceFile,sourceGeneration,operation);
      const {candidate:recovered,reason}=attemptPdfFieldRecovery(weekGroups,c,expectedCompetitionSize,options);
      localCandidates.push(recovered||(reason?{...c,fullFieldIssues:[`Automatic PDF recovery could not prove the full field: ${reason}`,...c.fullFieldIssues.map(x=>`first pass: ${x}`)]}:c));
    }
    const valid=localCandidates.filter(c=>!c.errors.length&&c.config.participants.length===TARGETS.length);
    if(!valid.length){const details=localCandidates.map(c=>`Week ${c.week}: ${c.errors.join('; ')||'not all tracked entries found'}`).join(' | ');throw new Error(`No complete tracked week was found. ${details}`)}
    const selected=chooseBestCandidate(localCandidates);assertFileContext(sourceFile,sourceGeneration,operation);
    candidates=localCandidates;candidate=selected;candidateFile=sourceFile;candidateFileGeneration=sourceGeneration;candidateCompetitionSize=expectedCompetitionSize;renderCandidateSelector(valid,sourceFile,sourceGeneration);
    await prepareCandidate(candidate,sourceFile,sourceGeneration,operation,typedAbsences);assertFileContext(sourceFile,sourceGeneration,operation);
    message(`${candidate.config.fullFieldReady===true?`Week ${candidate.week} parsed with ${candidate.config.competitionSize} competition entries and matched to the NFL schedule.${recoveryNote(candidate)} Review it before publishing.`:`Week ${candidate.week} tracked entries parsed, but PUBLISHING BLOCKED: full-field validation failed — ${fieldUnavailableReason(candidate)}. Fix the source/validation before publishing.`}${absentNote(candidate.config)}`,candidate.config.fullFieldReady===true?'success':'error');
  }catch(e){
    if(e?.name==='StaleFileContext')return;
    if(fileContextCurrent(sourceFile,sourceGeneration)&&operation===parseGeneration){message(e.message||String(e),'error');invalidateParsedState()}
  }finally{if(fileContextCurrent(sourceFile,sourceGeneration)&&operation===parseGeneration)setBusy(false)}
});

function renderCandidateSelector(valid,sourceFile,sourceGeneration){
  const sel=$('detectedWeek');sel.innerHTML=valid.map(c=>`<option value="${c.week}">Week ${c.week} · ${c.gameCount} games · ${c.config.competitionSize||c.config.participants.length} entries</option>`).join('');sel.value=String(candidate.week);$('weekChoice').hidden=valid.length<2;
  sel.onchange=async()=>{
    assertFileContext(sourceFile,sourceGeneration);if(!candidates.length)return;const operation=++parseGeneration;candidate=valid.find(c=>c.week===Number(sel.value));candidateFile=sourceFile;candidateFileGeneration=sourceGeneration;scheduleVerified=false;$('publishBtn').disabled=true;setBusy(true,'Checking NFL schedule…');message('');
    try{await prepareCandidate(candidate,sourceFile,sourceGeneration,operation,absenceText());assertFileContext(sourceFile,sourceGeneration,operation);message(`Week ${candidate.week} selected and verified.${absentNote(candidate.config)}`,'success')}
    catch(e){if(e?.name!=='StaleFileContext'&&fileContextCurrent(sourceFile,sourceGeneration)&&operation===parseGeneration){scheduleVerified=false;renderReview();message(e.message||String(e),'error')}}
    finally{if(fileContextCurrent(sourceFile,sourceGeneration)&&operation===parseGeneration)setBusy(false)}
  };
}

function eventPair(event){const cs=event?.competitions?.[0]?.competitors||[],a=cs.find(x=>x.homeAway==='away'),h=cs.find(x=>x.homeAway==='home');return{away:norm(a?.team?.abbreviation),home:norm(h?.team?.abbreviation)}}
async function readSchedule(season,week){
  const url=`${ESPN_SCOREBOARD}?dates=${season}&seasontype=2&week=${week}&limit=100&_=${Date.now()}`;
  const r=await fetch(url,{cache:'no-store',headers:{Accept:'application/json'}});if(!r.ok)throw new Error(`NFL schedule feed returned ${r.status}`);const j=await r.json();if(!Array.isArray(j.events)||!j.events.length)throw new Error('NFL schedule feed returned no games.');
  return j.events;
}
// HDC-14. A sheet game is absent from its week's feed only when every listing of the week is a readable pair and none names
// either team, in any orientation or against any opponent: a reversed, duplicate, re-paired or unreadable listing is never
// an absence, and no other week is ever read. The sheet must name each of its teams in this game only.
function readablePair(e){
  const cs=Array.isArray(e?.competitions)&&e.competitions.length===1?e.competitions[0]?.competitors:null;
  if(!Array.isArray(cs)||cs.length!==2)return false;
  const a=cs.filter(x=>x?.homeAway==='away'),h=cs.filter(x=>x?.homeAway==='home');
  return a.length===1&&h.length===1&&typeof a[0]?.team?.abbreviation==='string'&&typeof h[0]?.team?.abbreviation==='string'&&!!a[0].team.abbreviation&&a[0].team.abbreviation!==h[0].team.abbreviation;
}
const listedTeams=e=>(Array.isArray(e?.competitions)?e.competitions:[]).flatMap(c=>(Array.isArray(c?.competitors)?c.competitors:[]).map(x=>norm(String(x?.team?.abbreviation??''))));
function absentFromFeed(events,away,home){return events.every(readablePair)&&!events.some(e=>listedTeams(e).some(t=>t===away||t===home))}
const onlyGameOfItsTeams=(games,i)=>{const a=norm(games[i].away),h=norm(games[i].home);return !games.some((g,j)=>j!==i&&[norm(g.away),norm(g.home)].some(t=>t===a||t===h))};
const absencePhrase=(week,away,home)=>`WEEK ${week} ${away} @ ${home} ABSENT`;
const absenceLines=text=>String(text??'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
const absentNote=cfg=>(cfg?.publicationExceptions||[]).map(x=>` ${x.away} at ${x.home} is published as ABSENT FROM WEEK ${x.week} FEED by your typed exception.`).join('');
async function verifySchedule(config,typed=''){
  const events=await readSchedule(config.season,config.week);
  const confirmations=absenceLines(typed),confirmed=new Set(),exceptions=[],usedEventIds=new Set();
  const games=config.games.map((g,i)=>{
    const away=norm(g.away),home=norm(g.home);
    const matches=events.filter(e=>{const p=eventPair(e);return p.away===away&&p.home===home});
    // Found 0 matching NFL games stays an error unless the commissioner typed this game's exact absence phrase.
    if(!matches.length&&onlyGameOfItsTeams(config.games,i)&&absentFromFeed(events,away,home)){
      const phrase=absencePhrase(config.week,away,home);
      if(!confirmations.includes(phrase))throw new Error(`Schedule mismatch for ${g.away} at ${g.home}. Found 0 matching NFL games. Neither team is listed in the NFL Week ${config.week} feed. If this game was moved out of Week ${config.week}, type ${phrase} under Absent games and read the sheet again to publish it with an explicit absence exception.`);
      confirmed.add(phrase);exceptions.push({type:ABSENT_EXCEPTION,week:config.week,gameIndex:i,away,home,confirmation:phrase});
      return{...g,index:i};
    }
    if(matches.length!==1)throw new Error(`Schedule mismatch for ${g.away} at ${g.home}. Found ${matches.length} matching NFL games.`);
    const e=matches[0],eventId=String(e.id||'');
    if(!eventId)throw new Error(`Schedule event for ${g.away} at ${g.home} is missing an event ID.`);
    if(usedEventIds.has(eventId))throw new Error(`Schedule event ${eventId} was matched to more than one pool game.`);
    usedEventIds.add(eventId);
    return{...g,index:i,eventId,date:easternKickoffDate(e.date)};
  });
  for(const line of confirmations)if(!confirmed.has(line))throw new Error(`Absent-game confirmation "${line}" does not match a sheet game missing from the NFL Week ${config.week} feed. Correct or clear it, then read the sheet again.`);
  if(events.length<games.length-exceptions.length)throw new Error(`NFL feed has ${events.length} games but the sheet has ${games.length}.`);
  return exceptions.length?{...config,games,publicationExceptions:exceptions}:{...config,games};
}
async function prepareCandidate(c,sourceFile,sourceGeneration,operation,typedAbsences){
  assertFileContext(sourceFile,sourceGeneration,operation);let cfg=structuredClone(c.config);const localErrors=validateConfig(cfg);if(localErrors.length)throw new Error(localErrors.join(' · '));
  cfg=await verifySchedule(cfg,typedAbsences);assertFileContext(sourceFile,sourceGeneration,operation);c.config=cfg;candidateFile=sourceFile;candidateFileGeneration=sourceGeneration;candidateAbsence=typedAbsences;scheduleVerified=true;renderReview();
}

function renderReview(){
  closeLookup();endApproval();$('publishResult').hidden=true;
  if(!candidate)return;$('review').hidden=false;const cfg=candidate.config;$('reviewTitle').textContent=`${cfg.season} · Week ${cfg.week} · ${cfg.games.length} games · ${cfg.competitionSize||cfg.participants.length} entries`;
  $('gameReview').innerHTML=cfg.games.map((g,i)=>`<tr><td>${i+1}</td><td><b>${g.awayNumber}</b> ${esc(g.awayName||g.away)}</td><td>at</td><td><b>${g.homeNumber}</b> ${esc(g.homeName||g.home)}</td><td>${esc(g.date||'—')}</td></tr>`).join('');
  $('entryReview').innerHTML=cfg.participants.map(p=>{const blank=trackedNoSubmission(p);return`<tr><td>${esc(p.displayName)}</td><td class="nums">${blank?'NO PICKS SUBMITTED':p.pickNumbers.join(' ')}</td><td><b>${blank?'—':esc(p.tiebreak)}</b></td></tr>`}).join('');
  const tb=$('tiebreakGame'),approval=$('allowDisclosure');
  tb.innerHTML='<option value="">Choose the designated game</option>'+cfg.games.map((g,i)=>`<option value="${i}">${i+1}. ${esc(g.away)} at ${esc(g.home)}</option>`).join('');
  tb.value='';
  tb.onchange=()=>{
    approval.checked=false;designation=tb.value===''?null:Number(tb.value);
    if(designation!==null)cfg.tiebreakGameIndex=designation;
    $('publishBtn').disabled=publishInFlight||!canPublish();
  };
  approval.onchange=()=>{$('publishBtn').disabled=publishInFlight||!canPublish()};
  const fieldWarning=cfg.fullFieldReady===true?`<span class="check">✓ Full-field regular Pick'em data validated · ${cfg.competitionSize} entries${candidate?.recovery?' · automatic PDF recovery':' · standard parse'}</span>${candidate?.recovery?`<span class="check">${esc(recoveryDetails(candidate))}</span>`:''}`:`<span class="field-warn">⚠ PUBLISHING BLOCKED — ${esc(fieldUnavailableReason(candidate))}. Do not publish this incomplete pool sheet.</span>`;
  const absent=(cfg.publicationExceptions||[]).map(x=>`<span class="field-warn">⚠ ${esc(x.away)} at ${esc(x.home)}: ABSENT FROM WEEK ${esc(x.week)} FEED — published by your typed absence exception; no NFL event is recorded for it, and it is ruled on separately</span>`).join('');
  $('validation').innerHTML=scheduleVerified?`<span class="check">✓ Tracked rows valid</span><span class="check">✓ Four tracked entries found</span><span class="check">✓ Anonymous privacy allowlist enforced</span>${fieldWarning}<span class="check">✓ NFL schedule matched</span>${absent}`:'<span class="bad">Schedule verification required</span>';
  $('publishBtn').disabled=!canPublish();
}

async function sha256(file){const buf=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('')}
// The publication boundary. An existing week is replaced only from the revision this publish read (compare-and-swap on
// season, week and revision); a new week is only inserted, never upserted, so a concurrent insert of the same week is
// refused by the database's unique season/week key. Only a response confirming exactly one row with the new revision is a
// normal success; any other outcome is decided by reading the week back. A write is identified by its season and week,
// revision, source digest, timestamp, status and configuration, so the read-back tells this exact write apart from no
// write and from any other publish's write, even one of the same file at the same revision and instant.
async function readWeek(season,week){
  const {data,error}=await neon.from('nfl_pool_weeks').select('season,week,status,revision,source_sha256,updated_at,config').eq('season',season).eq('week',week);if(error)throw error;
  if(!Array.isArray(data)||data.length>1||data.some(r=>r?.season!==season||r?.week!==week))throw new Error(`The database returned an unreadable result for Week ${week}.`);
  return data[0]||null;
}
// Evidence for automatic PDF recovery's pool-size cross-check: the published size of the week before, read through the
// signed-in publisher's session (read only). A cleanly removed PDF page leaves no trace in the document itself.
async function previousFieldEvidence(season,week){
  if(week<=1)return{previous:null};
  if(!session)return{unavailable:'sign in first, then read the sheet again'};
  try{
    const row=await readWeek(season,week-1),cfg=row?.status==='locked'?row.config:null;
    return{previous:{week:week-1,competitionSize:cfg?.fullFieldReady===true&&Number.isSafeInteger(cfg?.competitionSize)?cfg.competitionSize:null}};
  }catch(e){return{unavailable:`Week ${week-1} could not be read: ${e?.message||e}`}}
}
// A configuration compared as the JSON a write sends: object keys sorted at every depth, arrays in their own order, so
// the key order a database returns (a JSONB column keeps none) never decides a comparison. A value that is not JSON has
// no canonical form (null), and a write whose configuration has none matches no row.
function canonicalJson(value){
  const text=v=>Array.isArray(v)?`[${v.map(text).join(',')}]`:v!==null&&typeof v==='object'?`{${Object.keys(v).sort().map(k=>`${JSON.stringify(k)}:${text(v[k])}`).join(',')}}`:JSON.stringify(v);
  try{const json=JSON.stringify(value);return json===undefined?null:text(JSON.parse(json))}catch{return null}
}
const sameInstant=(a,b)=>Number.isFinite(Date.parse(a))&&Date.parse(a)===Date.parse(b);
// What a read-back identifies a write by. Two publishes of one file can write the same revision at the same instant with
// different configurations, and only one of them lands, so the configuration (as canonical JSON) is part of it.
const writeIdentity=row=>row&&{season:row.season,week:row.week,revision:row.revision,source_sha256:row.source_sha256,updated_at:row.updated_at,status:row.status,config:canonicalJson(row.config)};
const sameWrite=(row,w)=>!!row&&!!w&&row.season===w.season&&row.week===w.week&&row.revision===w.revision&&row.source_sha256===w.source_sha256&&sameInstant(row.updated_at,w.updated_at)&&row.status===w.status&&w.config!==null&&canonicalJson(row.config)===w.config;
const attemptLanded=(row,attempt)=>sameWrite(row,attempt)&&row.status==='locked';
function markPublished(attempt,note=''){if(fileContextCurrent(attempt.file,attempt.generation)){message(`Week ${attempt.week} published and locked successfully. Revision ${attempt.revision}.${note}`,'success');$('publishResult').hidden=false;$('trackerLink').href=`../?season=${attempt.season}&week=${attempt.week}`;$('replaceLocked').checked=false;endApproval()}}
function requireRevalidation(text){parseGeneration++;invalidateParsedState();message(text,'error')}
async function reportWriteOutcome(attempt,error){
  const base=error?.message||String(error),code=error?.code?` (${error.code})`:'';
  if(String(error?.code)==='23505'){requireRevalidation(`Publish failed: another publish created Week ${attempt.week} before this write (${base}). Nothing from this attempt was written. Read and validate the sheet again before publishing.`);return}
  let row;
  try{row=await readWeek(attempt.season,attempt.week)}
  catch(readError){lastAttempt=attempt;requireRevalidation(`Publish outcome unknown: ${base}${code}. Week ${attempt.week} could not be read back (${readError?.message||readError}), so nothing was retried. Read and validate the sheet again; the next publish of this week checks whether this attempt was written before writing anything.`);return}
  if(attemptLanded(row,attempt)){markPublished(attempt,' Success confirmed by read-back after the database response was lost or incomplete.');return}
  // Still exactly as this publish read it (or still absent): nothing is written yet, so the validated page may publish
  // again. The attempt is remembered in case its write still commits after this read-back.
  if(attempt.prior?sameWrite(row,attempt.prior):row===null){lastAttempt=attempt;message(`Publish failed: ${base}${code}. Read-back shows Week ${attempt.week} ${row?`still at revision ${row.revision}`:'still unpublished'}, so this attempt wrote nothing. You can retry Publish.`,'error');return}
  requireRevalidation(`Publish not confirmed: ${base}${code}. Read-back does not show this attempt's write: Week ${attempt.week} is ${row?`at revision ${row.revision}`:'not published'}. Nothing was retried. Read and validate the sheet again before publishing.`);
}
$('publishBtn').addEventListener('click',async()=>{
  // One publish at a time. A disabled button does not stop script from invoking this listener, so the handler refuses
  // re-entry itself, before any check, message or database call; only the publish holding the flag releases it.
  if(publishInFlight)return;
  if(!session||session.user?.email?.toLowerCase()!==ADMIN_EMAIL){message('Sign in before publishing.','error');return}
  const publishFile=currentFile,publishGeneration=fileGeneration,publishCandidate=candidate,publishCompetitionSize=candidateCompetitionSize;
  if(!publishCandidate||!scheduleVerified||!fileContextCurrent(publishFile,publishGeneration)||candidateFile!==publishFile||candidateFileGeneration!==publishGeneration||!competitionSizeCurrent(publishCompetitionSize)||!totalEntriesShown()||!absenceShown()){invalidateParsedState();message('The selected file changed or is no longer validated. Read and validate it again before publishing.','error');return}
  if(!releaseApproved(publishCandidate)){message('Choose the designated game and confirm permission to publish after the deadline.','error');return}
  const preflightErrors=publicationPreflight(publishCandidate);
  if(preflightErrors.length){message('Publish blocked: '+preflightErrors.join(' · '),'error');$('publishBtn').disabled=true;return}
  closeLookup();$('publishResult').hidden=true;publishInFlight=true;$('file').disabled=true;setBusy(true,'Publishing and locking week…');message('');
  const cfg=structuredClone(publishCandidate.config),configSnapshot=JSON.stringify(publishCandidate.config),replaceLocked=$('replaceLocked').checked,errors=validateConfig(cfg);
  const assertPublishContext=()=>{if(!releaseApproved(publishCandidate)||!fileContextCurrent(publishFile,publishGeneration)||candidate!==publishCandidate||candidateFile!==publishFile||candidateFileGeneration!==publishGeneration||!scheduleVerified||JSON.stringify(publishCandidate.config)!==configSnapshot||candidateCompetitionSize!==publishCompetitionSize||!competitionSizeCurrent(publishCompetitionSize)||!absenceShown())throw staleFileError()};
  let attempt=null;
  try{
    if(cfg.fieldEntries.some((e,i)=>e.id!==fieldNumber(i)))throw new Error('Verify anonymous field numbers before publishing.');
    if(errors.length||publicationPreflight(publishCandidate).length)throw new Error([...errors,...publicationPreflight(publishCandidate)].join(' · '));
    assertPublishContext();
    // HDC-14: an absence exception holds only while the week's feed still lists no game of either team; it is re-checked
    // against the same week before anything is read or written. No other week is ever read.
    const exceptions=Array.isArray(cfg.publicationExceptions)?cfg.publicationExceptions:[];
    if(exceptions.length){
      let events;
      try{events=await readSchedule(cfg.season,cfg.week)}
      catch(e){throw new Error(`Publish refused: the NFL Week ${cfg.week} feed could not be re-checked for ${exceptions.map(x=>`${x.away} at ${x.home}`).join(', ')} (${e?.message||e}). Nothing was written. You can retry Publish.`)}
      assertPublishContext();
      const back=exceptions.find(x=>!absentFromFeed(events,x.away,x.home));
      if(back){
        const listed=events.some(e=>listedTeams(e).some(t=>t===back.away||t===back.home));
        requireRevalidation(`Publish refused: ${back.away} at ${back.home} is no longer absent from the NFL Week ${cfg.week} feed (${listed?`a game of ${back.away} or ${back.home} is listed`:'the feed now lists a game it cannot read'}), so its absence exception no longer holds. Nothing was written. Read and validate the sheet again before publishing.`);return;
      }
    }
    const existing=await readWeek(cfg.season,cfg.week);assertPublishContext();
    const digest=await sha256(publishFile);assertPublishContext();
    // Never expose the local filename (which can contain a participant name).
    // Keep the original digest for correction and publication reconciliation.
    const extension=publishFile.name.match(/\.(xlsx?|xlsm|pdf)$/i)?.[1].toLowerCase()??'pdf';
    const filename=`week-${cfg.season}-${cfg.week}.${extension}`;
    cfg.source={kind:'weekly-upload',filename,sha256:digest};
    // An undecided earlier attempt of this week that landed as exactly this configuration is this publication.
    const earlier=lastAttempt?.season===cfg.season&&lastAttempt.week===cfg.week?lastAttempt:null;
    if(earlier){lastAttempt=null;if(attemptLanded(existing,earlier)&&earlier.config===canonicalJson(cfg)){markPublished({...earlier,file:publishFile,generation:publishGeneration},' The earlier attempt of this publication had been written after all, so nothing new was written.');return}}
    if(existing?.status==='locked'&&!replaceLocked)throw new Error(`Week ${cfg.week} is already locked. Check “replace locked week” only if you intentionally need to correct it.`);
    // Individual organizer corrections are versioned evidence. A full-sheet replacement would otherwise
    // drop that history and may reintroduce picks that the organizer already corrected. Fail closed.
    if(existing?.status==='locked'&&replaceLocked&&Array.isArray(existing.config?.organizerCorrections)&&existing.config.organizerCorrections.length)
      throw new Error(`Week ${cfg.week} has individually verified organizer corrections. Full-sheet replacement is blocked because it would lose correction history. Use Organizer Corrections, or perform a separately reviewed history-preserving migration.`);
    if(existing&&!(Number.isSafeInteger(existing.revision)&&existing.revision>0))throw new Error(`Week ${cfg.week} has an unexpected revision value. Nothing was written.`);
    const nowIso=new Date().toISOString(),revision=(existing?.revision||0)+1;
    const row={season:cfg.season,week:cfg.week,status:'locked',config:cfg,source_filename:cfg.source.filename,source_sha256:digest,revision,published_at:nowIso,locked_at:nowIso,updated_at:nowIso};
    assertPublishContext();attempt={...writeIdentity(row),prior:writeIdentity(existing),file:publishFile,generation:publishGeneration};
    const write=existing?await neon.from('nfl_pool_weeks').update(row).eq('season',cfg.season).eq('week',cfg.week).eq('revision',existing.revision).select('season,week,revision'):await neon.from('nfl_pool_weeks').insert(row).select('season,week,revision');
    if(write?.error)throw write.error;
    const written=Array.isArray(write?.data)?write.data:null;
    if(existing&&written?.length===0){requireRevalidation(`Publish failed: Week ${cfg.week} changed before this write (no row matched revision ${existing.revision}). Nothing from this stale attempt was written. Read and validate the sheet again before publishing.`);return}
    if(written?.length!==1||written[0]?.season!==cfg.season||written[0]?.week!==cfg.week||written[0]?.revision!==revision)throw new Error('The database did not confirm exactly one written Pick\'em week');
    markPublished(attempt);
  }catch(e){
    // Once the write is dispatched, every failure is a write outcome to be decided, never a plain error.
    if(attempt)await reportWriteOutcome(attempt,e);
    else if(e?.name==='StaleFileContext'){invalidateParsedState();message('The selected file or publish settings changed before publishing completed. Validate the current file again.','error')}
    else message(e.message||String(e),'error')
  }finally{showTotalEntries();publishInFlight=false;$('file').disabled=false;setBusy(false)}
});

refreshSession();
