// Commissioner Workspace: checks that need no database and no browser. They read the migrations, the page and its
// modules as text, and run the pure helpers. What the SQL does is in tests/fixtures/commissioner-workspace-*.sql;
// what the page does is in tests/e2e/final-results.e2e.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {authErrorMessage,cleanDisplayName,cleanWorkspaceEmail,cleanWorkspaceReason,oneLine} from '../auth-core.js';
import {newEntryDraft} from '../commissioner-workflow.js';
import {SERVER_REFUSALS} from '../final-results-form.js';
import {PlatformClient,SESSION_CHANGED} from '../platform-client.js';
import {STATIC_FILES} from '../scripts/build.mjs';

const root=path.resolve(import.meta.dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const REVIEW_FIXES='migrations/20261119_commissioner_workspace_review_fixes.sql';
const MIGRATIONS=['migrations/20261117_commissioner_workspace_access.sql','migrations/20261117_commissioner_workspace_operations.sql',
  'migrations/20261118_commissioner_workspace_followup.sql',REVIEW_FIXES,'migrations/20261125_commissioner_workspace_lock_order.sql',
  'migrations/20261126_commissioner_workspace_capacity_and_staff_consent.sql'];
// Every function a migration creates or replaces: its name, its header (up to the body) and its body.
const FUNCTION_DEFINITION=/CREATE (?:OR REPLACE )?FUNCTION public\.(pool_platform_[a-z_]+)\(([\s\S]*?)AS (\$[a-z]*\$)([\s\S]*?)\3;/g;
function functions(sql){
  const found=[];
  for(const match of sql.matchAll(FUNCTION_DEFINITION))found.push({name:match[1],header:match[2],body:match[4]});
  return found;
}
const all=MIGRATIONS.flatMap(file=>functions(read(file)).map(fn=>({...fn,file})));
// The functions a signed-in browser may call, by the grants the migrations state.
const granted=new Set(MIGRATIONS.flatMap(file=>[...read(file).matchAll(/GRANT EXECUTE ON FUNCTION public\.(pool_platform_[a-z_]+)\([^)]*\) TO authenticated;/g)].map(m=>m[1])));

test('each migration is one transaction and keeps protected writes inside their existing entry points',()=>{
  for(const file of MIGRATIONS){
    const sql=read(file);
    assert.match(sql,/^BEGIN;$/m,file);
    assert.match(sql,/^COMMIT;\s*$/m,file);
    assert.equal((sql.match(/^BEGIN;$/gm)||[]).length,1,file);
    // The review migration replaces the existing pool and final-score functions to validate their text inputs.
    const existingWrites=new Set(['pool_platform_create_pool','pool_platform_attest_week_final_results','pool_platform_attest_week_final_results_with_source']);
    const protectedWrites=file===REVIEW_FIXES?sql.replace(FUNCTION_DEFINITION,(definition,name)=>existingWrites.has(name)?'':definition):sql;
    assert.doesNotMatch(protectedWrites,/\b(?:INSERT INTO|UPDATE|DELETE FROM|TRUNCATE)\s+public\.pool_platform_(?:submissions|submission_audit|weeks|week_result_revisions|week_result_evidence|memberships|tenants|pools|seasons)\b/i,
      `${file} writes outside the roster, the invitations and the workspace tables`);
    assert.doesNotMatch(sql,/\bEXECUTE\s+format\b|\bEXECUTE\s+'/i,`${file} builds SQL at run time`);
    assert.doesNotMatch(sql,/\bDROP\b/i,`${file} drops something`);
  }
});

test('every function a browser may call refuses a request without a subject before it reads, locks or writes anything',()=>{
  // PlatformClient repeats a request answered auth_required once, which is safe only if that request did nothing.
  const inheritedGrants=['pool_platform_create_pool','pool_platform_attest_week_final_results_with_source'];
  const callable=all.filter(fn=>granted.has(fn.name)||inheritedGrants.includes(fn.name));
  assert.ok(callable.length>=12,`${callable.length} browser-callable function definitions`);
  const safeInitializers=new Set(['public.pool_platform_current_user_id()','public.pool_platform_workspace_email(p_email)','lower(btrim(p_email))',"NULLIF(lower(btrim(p_email)),'')",'upper(btrim(p_entry_code))','btrim(p_display_name)','btrim(p_reason)','ARRAY[]::text[]','false']);
  for(const fn of callable){
    const declarations=fn.body.slice(0,fn.body.indexOf('BEGIN')).replace(/^\s*--.*$/gm,'');
    assert.doesNotMatch(declarations,/\bDEFAULT\b/i,fn.name);
    for(const initializer of declarations.matchAll(/:=\s*([^;]+);/g))assert.ok(safeInitializers.has(initializer[1].replace(/\s/g,'')),fn.name+' unsafe initializer '+initializer[1]);
    const statements=fn.body.slice(fn.body.indexOf('BEGIN')+5).trim();
    assert.match(statements,/^(?:--[^\n]*\n\s*)*IF (?:v_(?:uid|actor)|public\.pool_platform_current_user_id\(\)) IS NULL THEN RAISE EXCEPTION 'auth_required'; END IF;/,
      `${fn.name} in ${fn.file} does something before refusing a missing subject`);
  }
});

test('every workspace function is SECURITY DEFINER only with a pinned search_path that ends in pg_temp, and no helper is granted to a browser role',()=>{
  for(const fn of all){
    if(/SECURITY DEFINER/.test(fn.header))
      assert.match(fn.header,/SET search_path TO (?:pg_catalog,public,pg_temp|'public', ?'neon_auth', ?'pg_temp'|'public', ?'pg_temp')\s/,`${fn.name} in ${fn.file}`);
  }
  const emailHelper=all.find(fn=>fn.name==='pool_platform_workspace_email');
  assert.ok(emailHelper);
  assert.match(emailHelper.header,/IMMUTABLE/);
  assert.doesNotMatch(emailHelper.body,/\b(?:INSERT|UPDATE|DELETE|MERGE|TRUNCATE|nextval|setval|pg_advisory\w*|pg_notify|NOTIFY)\b/i);
  for(const helper of ['pool_platform_workspace_role','pool_platform_workspace_can','pool_platform_workspace_text_ok',
    'pool_platform_workspace_audit_immutable','pool_platform_workspace_lock_players','pool_platform_workspace_email',
    'pool_platform_workspace_revoke_invite_locked','pool_platform_workspace_staff_invite_guard']){
    assert.ok(all.some(fn=>fn.name===helper),helper);
    assert.equal(granted.has(helper),false,`${helper} must stay internal`);
    assert.match(MIGRATIONS.map(read).join('\n'),new RegExp(`REVOKE ALL ON FUNCTION public\\.${helper}\\([^)]*\\) FROM PUBLIC,authenticated;`),helper);
  }
  assert.deepEqual([...granted].filter(name=>name.startsWith('pool_platform_workspace_')).sort(),
    ['pool_platform_workspace_accept_staff_invite','pool_platform_workspace_invite_staff','pool_platform_workspace_my_staff_invites',
      'pool_platform_workspace_result_history','pool_platform_workspace_revoke_invite','pool_platform_workspace_revoke_staff_invite',
      'pool_platform_workspace_roster','pool_platform_workspace_set_staff','pool_platform_workspace_staff_context','pool_platform_workspace_update_entry']);
});

test('every workspace table is private, and every audit table refuses UPDATE, DELETE and TRUNCATE',()=>{
  const sql=MIGRATIONS.map(read).join('\n');
  const tables=[...sql.matchAll(/CREATE TABLE public\.(pool_platform_workspace_[a-z_]+)/g)].map(m=>m[1]);
  assert.deepEqual(tables.sort(),['pool_platform_workspace_entry_audit','pool_platform_workspace_entry_created','pool_platform_workspace_invite_audit',
    'pool_platform_workspace_staff','pool_platform_workspace_staff_audit','pool_platform_workspace_staff_invites']);
  for(const table of tables){
    assert.match(sql,new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY;`),table);
    assert.match(sql,new RegExp(`REVOKE ALL ON TABLE public\\.${table} FROM PUBLIC,authenticated;`),table);
    assert.doesNotMatch(sql,new RegExp(`GRANT [A-Z, ]+ ON (?:TABLE )?public\\.${table}\\b`),`${table} is granted to someone`);
    if(!table.endsWith('_audit'))continue;
    assert.match(sql,new RegExp(`BEFORE UPDATE OR DELETE ON public\\.${table}\\s+FOR EACH ROW EXECUTE FUNCTION public\\.pool_platform_workspace_audit_immutable\\(\\)`),`${table} row guard`);
    assert.match(sql,new RegExp(`BEFORE TRUNCATE ON public\\.${table}\\s+FOR EACH STATEMENT EXECUTE FUNCTION public\\.pool_platform_workspace_audit_immutable\\(\\)`),`${table} TRUNCATE guard`);
  }
  // The creation record is append-only like the audit tables; the staff invitations may be claimed or revoked once, never deleted.
  for(const table of ['pool_platform_workspace_entry_created','pool_platform_workspace_staff_invites'])
    assert.match(sql,new RegExp(`BEFORE TRUNCATE ON public\\.${table}\\s+FOR EACH STATEMENT EXECUTE FUNCTION public\\.pool_platform_workspace_audit_immutable\\(\\)`),`${table} TRUNCATE guard`);
  assert.match(sql,/BEFORE UPDATE OR DELETE ON public\.pool_platform_workspace_entry_created\s+FOR EACH ROW EXECUTE FUNCTION public\.pool_platform_workspace_audit_immutable\(\)/);
  assert.match(sql,/BEFORE UPDATE OR DELETE ON public\.pool_platform_workspace_staff_invites\s+FOR EACH ROW EXECUTE FUNCTION public\.pool_platform_workspace_staff_invite_guard\(\)/);
});

test('every refusal the workspace SQL can give a signed-in person has its own message on the page',()=>{
  const generic=authErrorMessage('a refusal nobody wrote a message for');
  const raised=new Set(MIGRATIONS.flatMap(file=>[...read(file).matchAll(/RAISE EXCEPTION '([a-z_]+)'/g)].map(m=>m[1])));
  // Not shown through authErrorMessage: the standings cards and the final-score panel have their own wording for
  // these, and the last is raised by a trigger no browser role can reach.
  const elsewhere=['season_not_found','standings_pool_too_large','workspace_audit_immutable',
    ...SERVER_REFUSALS.map(([code])=>code)];
  const unmapped=[...raised].filter(code=>!elsewhere.includes(code)&&authErrorMessage(code)===generic).sort();
  assert.deepEqual(unmapped,[]);
  for(const code of ['workspace_session_ended','workspace_session_changed','workspace_session_unconfirmed'])
    assert.notEqual(authErrorMessage(code),generic,`${code}, raised by the client itself`);
  // A code is never shown to a person.
  for(const code of raised)assert.doesNotMatch(authErrorMessage(code),/_/,code);
});

test('the page declares every element its two modules address, and every control it names',()=>{
  const html=read('commissioner.html');
  const declared=new Set([...html.matchAll(/\bid="([A-Za-z0-9_-]+)"/g)].map(m=>m[1]));
  assert.equal(declared.size,[...html.matchAll(/\bid="([A-Za-z0-9_-]+)"/g)].length,'an id is declared twice');
  for(const file of ['commissioner.js','commissioner-workspace.js']){
    const source=read(file);
    const generated=new Set([...source.matchAll(/\bid=\\?"([A-Za-z0-9_-]+)\\?"/g)].map(m=>m[1]));
    const referenced=[...source.matchAll(/(?:\$|show|msg)\('([A-Za-z0-9_-]+)'/g)].map(m=>m[1]);
    assert.deepEqual([...new Set(referenced.filter(id=>!declared.has(id)&&!generated.has(id)))],[],file);
  }
  // The six sections, in order, each reachable from the section menu.
  assert.deepEqual([...html.matchAll(/<a href="#([A-Za-z]+)"[^>]*>([^<]+)<\/a>/g)].map(m=>[m[1],m[2].replace(/&amp;/g,'&')]),
    [['consoleCard','Overview'],['entriesCard','Participants'],['workspaceWeeks','Weeks & Picks'],['workspaceResults','Results & Standings'],
      ['workspaceStaff','Staff & Roles'],['workspaceSettings','Contest Settings']]);
  // Every field is labelled: an input, select or textarea sits inside a <label>, or names itself.
  const unlabelled=[...html.matchAll(/<(input|select|textarea)\b([^>]*)>/g)].filter(m=>{
    const before=html.slice(0,m.index);
    return before.lastIndexOf('<label')<=before.lastIndexOf('</label>')&&!/\baria-label=/.test(m[2]);
  }).map(m=>m[0].slice(0,60));
  assert.deepEqual(unlabelled,[]);
  // A message a person must not miss is announced: every error is an alert, every confirmation a status.
  for(const m of html.matchAll(/<(?:div|p) class="notice (error|success|info)[^"]*"[^>]*>/g))
    assert.match(m[0],m[1]==='error'?/role="alert"/:/role="status"/,m[0]);
  // No inline style or script: the page's Content-Security-Policy would refuse both.
  assert.doesNotMatch(html,/\sstyle="|<style\b|\son[a-z]+="/i);
  assert.doesNotMatch(read('commissioner-workspace.js')+read('commissioner.js'),/\bstyle="|\.style\./);
});

test('the workspace module is built, cached and served like the rest of the page',()=>{
  assert.ok(STATIC_FILES.includes('commissioner-workspace.js'));
  const worker=read('service-worker.js');
  assert.match(worker,/'\.\/commissioner-workspace\.js'/);
  // The cache name changes whenever a cached file's content does, so that the previous copy is dropped.
  assert.match(worker,/const CACHE=`\$\{CACHE_PREFIX\}v10`;/);
});

test('a display name and a reason are cleaned the way the database judges them',()=>{
  assert.equal(cleanDisplayName('  Jordan  '),'Jordan');
  assert.equal(cleanDisplayName('José Ñandú'),'José Ñandú');
  assert.equal(cleanDisplayName('Team Nine'),'Team Nine');
  assert.equal(cleanDisplayName('می‌خواهم'),'می‌خواهم','a zero-width non-joiner inside a word is kept');
  for(const refused of ['','   ','  ','​‍﻿','two\nlines','tab\there','bell\u0007','delete\u007f','next\u0085line',
    'line separator','Evil‮eman','embed‪','isolate⁦','pop⁩','x'.repeat(121)])
    assert.equal(cleanDisplayName(refused),null,JSON.stringify(refused));
  assert.equal(cleanDisplayName('x'.repeat(120)),'x'.repeat(120));
  for(const invisible of ['\u1680\u2007\u205f\u3000','\u00ad\u061c\u180e\u200b\u200d\ufeff']){
    assert.equal(cleanDisplayName(invisible),null);
    assert.equal(cleanWorkspaceReason(invisible.repeat(5)),null);
  }
  assert.equal(cleanWorkspaceReason(' \u200b Score\n review '),'\u200b Score review');
  assert.equal(cleanWorkspaceReason('x'.repeat(501)),null);
  assert.equal(oneLine('  line one\n\tline two three  '),'line one line two three');
  assert.equal(oneLine('over‮ride'),'override','a bidirectional control is dropped, not turned into a space');
  // The same rule decides a new entry before anything is sent.
  const season={id:'s',status:'active'};
  assert.deepEqual(newEntryDraft({entryCode:'ab1',displayName:' Jordan ',season,entries:[]}),{ok:true,code:'AB1',name:'Jordan',seasonId:'s'});
  assert.equal(newEntryDraft({entryCode:'AB1',displayName:'Evil‮eman',season,entries:[]}).ok,false);
  assert.equal(newEntryDraft({entryCode:'AB1',displayName:'two\nlines',season,entries:[]}).ok,false);
  assert.equal(newEntryDraft({entryCode:'ab1',displayName:'Jordan',season,entries:[{entry_code:'AB1'}]}).ok,false,'entry codes are one per season whatever their case');
});

test('invitation creation accepts and sends only one canonical mailbox',async t=>{
  const client=new PlatformClient({mode:'live',dataUrl:'https://data.invalid'});
  const rpc=t.mock.method(client,'rpc',async()=>({entry_id:'entry'}));
  for(const email of [null,'','   ','alice..smith@example.com','.alice@example.com','alice.@example.com',
    '<alice@example.com>','alice,bob@example.com','alice@-example.com','alice@example-.com','alice@example..com',
    'alice@example.com\nalice@other.invalid','alice@K.example','\u00a0alice@example.com',`${'a'.repeat(65)}@example.com`]){
    assert.equal(cleanWorkspaceEmail(email),null,JSON.stringify(email));
    await assert.rejects(client.createInvite({entryId:'entry',email}),{code:'invalid_invite_email'});
  }
  assert.equal(rpc.mock.callCount(),0);
  await client.createInvite({entryId:'entry',email:"  O'NEILL+POOL@My-Club.Example  "});
  assert.deepEqual(rpc.mock.calls[0].arguments,['pool_platform_create_email_invite',
    {p_entry_id:'entry',p_email:"o'neill+pool@my-club.example",p_expires_hours:168},{write:true}]);
});

test('workspace invitation revocation always sends the reviewed grant',async t=>{
  const client=new PlatformClient({mode:'live',dataUrl:'https://data.invalid'});
  const rpc=t.mock.method(client,'rpc',async()=>({changed:true}));
  const entry={seasonId:'season',entryId:'entry'};
  await assert.rejects(client.revokeWorkspaceInvite(entry),{code:'workspace_invite_stale'});
  assert.equal(rpc.mock.callCount(),0);
  await client.revokeWorkspaceInvite({...entry,expectedGrantId:'grant'});
  assert.deepEqual(rpc.mock.calls[0].arguments,['pool_platform_workspace_revoke_invite',
    {p_season_id:'season',p_entry_id:'entry',p_expected_grant_id:'grant'},{write:true}]);
});

test('a refused workspace write is withheld when the Auth session ends before the retry',async t=>{
  const client=new PlatformClient({mode:'live',dataUrl:'https://data.invalid'});
  const session={user:{id:'commissioner'},session:{id:'session',token:'header.payload.signature'}};
  const lost=t.mock.fn();
  client.bindSession(session,lost);
  client.neon={auth:{getSession:async()=>({data:session})}};
  let sessionChecks=0,rpcCalls=0;
  t.mock.method(client,'currentSignIn',async()=>({signIn:++sessionChecks===1?session:null,token:'header.payload.signature'}));
  t.mock.method(globalThis,'fetch',async()=>{
    rpcCalls++;
    return Response.json({message:'auth_required'},{status:400});
  });
  await assert.rejects(client.createInvite({entryId:'entry',email:'person@example.com'}),{code:SESSION_CHANGED});
  assert.equal(sessionChecks,2);
  assert.equal(rpcCalls,1);
  assert.equal(lost.mock.callCount(),1);
  assert.equal(client.sessionEnded,true);
});

test('the client asks the Auth service, not its own memory, before a commissioner page changes anything',()=>{
  const client=read('platform-client.js');
  // Every call that changes something is marked, and only those.
  const methods=[...client.matchAll(/this\.rpc\('(pool_platform_[a-z_]+)',[\s\S]*?\)\s*;/g)].map(m=>[m[1],/\{write:true\}\)\s*;$/.test(m[0])]);
  const writes=methods.filter(([,write])=>write).map(([name])=>name).sort();
  assert.deepEqual(writes,['pool_platform_apply_verified_schedule','pool_platform_attest_week_final_results_with_source','pool_platform_claim_email_invite',
    'pool_platform_create_draft_week','pool_platform_create_email_invite','pool_platform_create_entry','pool_platform_create_pool','pool_platform_create_season',
    'pool_platform_open_verified_week','pool_platform_save_draft_schedule','pool_platform_submit_batch','pool_platform_submit_entry',
    'pool_platform_workspace_accept_staff_invite','pool_platform_workspace_invite_staff','pool_platform_workspace_revoke_invite',
    'pool_platform_workspace_revoke_staff_invite','pool_platform_workspace_set_staff','pool_platform_workspace_update_entry']);
  for(const [name,write] of methods)if(!write)
    assert.match(name,/_(?:context|snapshot|roster|history|preview|pools|invites)$/,`${name} is sent without the session check, so it must only read`);
  // The core checks the same-origin Auth proxy, obtains the current token from that answer, and rejects stale account bindings.
  const identity=client.slice(client.indexOf('async currentSignIn()'),client.indexOf('bindSession(session'));
  assert.match(identity,/AUTH_PROXY_PATH/);
  assert.match(identity,/credentials:'same-origin',cache:'no-store'/);
  assert.match(identity,/set-auth-jwt/);
  assert.doesNotMatch(identity,/this\.neon/);
  const page=read('commissioner.js');
  assert.match(page,/client\.accessLost=/);
  assert.match(page,/client\.bindSession\(session,accountChanged\)/);
  assert.match(page,/function accountChanged\(\)\{[\s\S]*?restartAfterSignInChange\(\);/);
  assert.match(page,/watchSignIn\(client,\{minIntervalMs:0,onCheck:/);
  assert.doesNotMatch(page,/better-auth\.message|bindCommissionerSession/);
});


test('Workspace attestation preserves released canonical kickoff validation',()=>{
  const sql=read(REVIEW_FIXES);
  const base=read('migrations/20261112_final_attestation_hardening.sql');
  const start=base.indexOf("    -- Use the verified schedule's UTC timestamp format.");
  assert.ok(start>=0);
  const exactEnd=base.indexOf("\n\n    IF NOT (p_results ? v_game_id)",start);
  assert.ok(exactEnd>start);
  assert.ok(sql.includes(base.slice(start,exactEnd)),'Workspace must not revert released kickoff validation');
});
