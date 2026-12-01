import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawn} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {parseDocumentGroups} from '../admin/parser-core.js';
import {loadPinnedSheetJS,servePinnedSheetJS} from './sheetjs-pinned.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const temp=mkdtempSync(join(tmpdir(),'correction-qa-'));
const file=join(temp,'qa-week-9.xlsx');
const rows=[
  ['Week 9'],['1) Jaguars at 2) Ravens'],['3) Bengals at 4) Falcons'],
  ['Entry','Pick1','Pick2','Pts','W'],
  ['D.C.',1,3,42,0],['JC',2,3,43,0],['DJS',1,4,44,0],['Thaddius',2,4,45,0],
  ['Mackpool',2,3,51,0],['Other Entrant',1,4,49,0]
];
// The workbook is written, and later read by the page, with the one pinned SheetJS release, served from its verified local copy.
const {XLSX,bytes:sheetjs}=await loadPinnedSheetJS();
const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet(rows),'Week 9');writeFileSync(file,XLSX.write(wb,{type:'buffer',bookType:'xlsx'}));
const sourceRows=rows.map((cells,i)=>({kind:'spreadsheet',sheetName:'Week 9',rowNumber:i+1,
  cells:cells.map(String),text:cells.map(String).filter(Boolean).join(' ')}));
const candidate=parseDocumentGroups([{week:9,lines:sourceRows.map(x=>x.text),sourceRows,sheetName:'Week 9'}],
  {filename:'qa-week-9.xlsx',season:2026,expectedCompetitionSize:6})[0];
assert.equal(candidate?.config?.fullFieldReady,true,JSON.stringify(candidate?.fullFieldIssues||candidate?.errors));
assert.deepEqual(candidate.localFieldNames,['Mackpool','Other Entrant']);
const sha=createHash('sha256').update(readFileSync(file)).digest('hex');
const initial={season:2026,week:9,revision:3,status:'locked',source_sha256:sha,source_filename:'qa-week-9.xlsx',
  config:{...candidate.config,source:{kind:'weekly-upload',filename:'qa-week-9.xlsx',sha256:sha}},
  updated_at:'2026-11-09T12:00:00Z'};
const neonStub=`
const copy=v=>JSON.parse(JSON.stringify(v));
export function createClient(){
  return {
    auth:{
      getSession:async()=>({data:{session:{synthetic:true},user:{email:'djsmokke@gmail.com'}}}),
      signOut:async()=>({error:null}),
      emailOtp:{sendVerificationOtp:async()=>({error:null})},
      signIn:{emailOtp:async()=>({error:null})}
    },
    from(table){
      if(table!=='nfl_pool_weeks')throw Error('Synthetic database only');
      return {
        op:'read',filters:[],rowPatch:null,
        select(){return this},
        update(value){this.op='update';this.rowPatch=value;return this},
        eq(field,value){this.filters.push([field,value]);return this},
        then(ok,fail){
          const db=window.__testDb;
          const matches=this.filters.every(([k,v])=>db.row[k]===v);
          let data=[];
          if(this.op==='update'&&matches){
            db.row={...db.row,...copy(this.rowPatch)};
            db.writes++;
            data=[{season:db.row.season,week:db.row.week,revision:db.row.revision}];
            if(db.writeMode==='lose-response')return Promise.reject(Error('Synthetic lost PATCH response')).then(ok,fail);
            if(db.writeMode==='different-timestamp')db.row.updated_at='2026-11-09T12:00:00Z';
          }else if(this.op==='read'&&matches)data=[copy(db.row)];
          return Promise.resolve({data,error:null}).then(ok,fail);
        }
      };
    }
  };
}
`;
const port=18339;
let server,browser;
try{
  server=spawn('python3',['-m','http.server',String(port),'--bind','127.0.0.1','--directory',root],{stdio:'ignore'});
  let ready=false;
  for(let i=0;i<70;i++){
    try{const r=await fetch('http://127.0.0.1:'+port+'/nfl-pool/admin/organizer-corrections.html');if(r.ok){ready=true;break}}catch{}
    await delay(150);
  }
  assert(ready,'Static HTTP server must start');
  let bin='';
  for(const name of ['google-chrome-stable','google-chrome','chromium','chromium-browser']){
    try{bin=execFileSync('which',[name],{encoding:'utf8'}).trim();if(bin)break}catch{}
  }
  assert(bin,'Chrome/Chromium not present');
  // No host name resolves: a request the routes below do not answer fails instead of reaching a real (production) site.
  browser=await chromium.launch({executablePath:bin,headless:true,args:['--no-sandbox','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost']});
  const page=await browser.newPage({viewport:{width:1280,height:850}});
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.addInitScript(row=>{window.__testDb={row,writes:0}},initial);
  await page.route(/neon-js@0\.7\.0-beta/,route=>route.fulfill({status:200,contentType:'text/javascript',
    headers:{'access-control-allow-origin':'*'},body:neonStub}));
  await page.route(/neonauth\./,r=>r.abort());await page.route(/apirest\./,r=>r.abort());
  const library=await servePinnedSheetJS(page,sheetjs);
  await page.goto('http://127.0.0.1:'+port+'/nfl-pool/admin/organizer-corrections.html',{waitUntil:'networkidle'});
  await page.locator('#authState').getByText('AUTHORIZED').waitFor({timeout:15000});
  await page.locator('#season').fill('2026');await page.locator('#week').fill('9');
  await page.locator('#loadWeek').click();await page.locator('#weekDetails').getByText('revision 3',{exact:false}).waitFor();
  await page.locator('#sourceFile').setInputFiles(file);
  await page.locator('#participantName').fill('Mackpool');
  await page.locator('#picks').fill('1 4');await page.locator('#tiebreak').fill('51');
  assert.equal(await page.locator('#noticeSubject').count(),0,'No free-text audit reference is exposed');
  await page.locator('#preview').click();await page.locator('#review').waitFor({state:'visible',timeout:20000});
  assert.match(await page.locator('#reviewSummary').innerText(),/2 changed game pick/);
  assert.equal(await page.locator('#changes tr').count(),2);
  await page.locator('#confirm').check();await page.locator('#publish').click();
  await page.getByText(/published and read-back verified/i).waitFor({timeout:20000});
  const saved=await page.evaluate(()=>window.__testDb);
  assert.equal(saved.writes,1);
  assert.equal(saved.row.revision,4);
  assert.equal(saved.row.config.competitionSize,6);
  assert.deepEqual(saved.row.config.fieldEntries.map(e=>e.pickNumbers),[[1,4],[1,4]]);
  assert.equal(saved.row.config.organizerCorrections.length,1);
  assert.equal(saved.row.config.organizerCorrections[0].noticeSubject,'Organizer email');
  assert.equal(saved.row.source_sha256,sha);
  for(const name of candidate.localFieldNames){
    assert(!JSON.stringify(saved.row.config).includes(name),'Source participant names cannot be stored');
  }
  console.log('PASS: synthetic Excel, unique name mapping, reviewed one-entry CAS update and readback');

  await page.locator('#sourceFile').setInputFiles(file);
  await page.locator('#participantName').fill('Mackpool');
  await page.locator('#picks').fill('1 4');await page.locator('#tiebreak').fill('51');
  await page.locator('#preview').click();
  await page.getByText(/already matches this correction/i).waitFor({timeout:20000});
  assert.equal(await page.evaluate(()=>window.__testDb.writes),1);
  console.log('PASS: duplicate notice refused without write');

  await page.locator('#picks').fill('2 4');await page.locator('#preview').click();
  await page.locator('#review').waitFor({state:'visible',timeout:20000});
  for(const width of [375,390,430,1280]){
    await page.setViewportSize({width,height:820});
    const m=await page.evaluate(()=>({
      inner:innerWidth,scroll:document.documentElement.scrollWidth,
      preview:document.querySelector('#preview').getBoundingClientRect().height,
      publish:document.querySelector('#publish').getBoundingClientRect().height,
      load:document.querySelector('#loadWeek').getBoundingClientRect().height,
      confirm:document.querySelector('label:has(#confirm)').getBoundingClientRect().height,
      weeklyAdmin:document.querySelector('.admin-actions .back').getBoundingClientRect().height
    }));
    assert.equal(m.inner,width);assert(m.scroll<=width,'Horizontal overflow at '+width);
    assert(Math.min(m.preview,m.publish,m.load,m.confirm,m.weeklyAdmin)>=44,'Touch control height below 44px at '+width);
    console.log('PASS viewport '+width+'px: '+JSON.stringify(m));
  }

  await page.evaluate(()=>{window.__testDb.row.revision=5});
  await page.locator('#confirm').check();await page.locator('#publish').click();
  await page.getByText(/changed after preview/i).waitFor({timeout:20000});
  assert.equal(await page.evaluate(()=>window.__testDb.writes),1);
  console.log('PASS: stale revision refused');

  await page.locator('#loadWeek').click();
  await page.locator('#weekDetails').getByText('revision 5',{exact:false}).waitFor();
  await page.evaluate(()=>{window.__testDb.writeMode='lose-response'});
  await page.locator('#preview').click();
  await page.locator('#confirm').check();
  await page.locator('#publish').click();
  await page.getByText(/did reach the database; confirmed by read-back/i).waitFor();
  assert.equal(await page.evaluate(()=>window.__testDb.writes),2);
  assert.match(await page.locator('#weekDetails').innerText(),/revision 6/);
  console.log('PASS: lost response confirmed by complete read-back without retrying');

  await page.evaluate(()=>{window.__testDb.writeMode='different-timestamp'});
  await page.locator('#picks').fill('1 3');
  await page.locator('#preview').click();
  await page.locator('#confirm').check();
  await page.locator('#publish').click();
  await page.getByText(/write result is not confirmed/i).waitFor();
  assert.equal(await page.evaluate(()=>window.__testDb.writes),3);
  console.log('PASS: matching picks and history with different publication metadata cannot report success');
  // Browser-layer regression for v4 PDF-recovery states. This runs against the
  // real loaded planner module, with synthetic DB state and actual number/blank form inputs.
  // Excel cannot prove a missing source cell structurally, so do not weaken its parser.
  const retained=await page.evaluate(async()=>{
    const {planOrganizerCorrection,finalizeOrganizerCorrection}=
      await import('/nfl-pool/admin/organizer-correction-core.js?v=3');
    const published=structuredClone(window.__testDb.row);
    published.status='locked';
    published.config.organizerCorrections=[];
    published.config.fullFieldValidationVersion=4; // Synthetic verified PDF-recovery contract
    published.config.fieldEntries[0]={id:'field-001',pickNumbers:[0,4],tiebreak:null};
    const source={config:structuredClone(published.config),localFieldNames:['Mackpool','Other Entrant']};
    document.querySelector('#picks').value='0 3';
    document.querySelector('#tiebreak').value='';
    const planned=planOrganizerCorrection({
      published,source,digest:published.source_sha256,participantName:'Mackpool',
      picksText:document.querySelector('#picks').value,
      tiebreakText:document.querySelector('#tiebreak').value,
      sourceType:'organizer-email'
    });
    const final=finalizeOrganizerCorrection(planned,published,new Date().toISOString());
    return {picks:final.fieldEntries[0].pickNumbers,tiebreak:final.fieldEntries[0].tiebreak,
      other:final.fieldEntries[1],original:source.config.fieldEntries[1],
      audit:final.organizerCorrections[0]};
  });
  assert.deepEqual(retained.picks,[0,3]);
  assert.equal(retained.tiebreak,null);
  assert.deepEqual(retained.other,retained.original);
  assert.deepEqual(retained.audit.priorPickNumbers,[0,4]);
  assert.equal(retained.audit.priorTiebreak,null);
  assert.equal(retained.audit.correctedTiebreak,null);
  assert.match(await page.locator('#picks + small').innerText(),/enter 0/i);
  assert.match(await page.locator('#tiebreak + small').innerText(),/already blank/i);
  console.log('PASS: browser planner and visible inputs preserve no-pick 0 and blank null tiebreak');
  assert.deepEqual(errors,[],'No browser errors');
  assert(library.pinned>0,'The page read the workbook with the pinned spreadsheet reader');
  assert.deepEqual(library.refused,[],'No other spreadsheet reader was requested');
  console.log('PASS synthetic Chromium E2E: no real data services contacted');
}finally{
  if(browser)await browser.close().catch(()=>{});
  if(server)server.kill('SIGTERM');
  rmSync(temp,{recursive:true,force:true});
}
