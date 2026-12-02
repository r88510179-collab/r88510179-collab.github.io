// The Commissioner Workspace release bundle is what the reviewed migrations build, in the one reviewed order,
// and the release scripts are wired to it and to nothing else. No database needed: tests/workspace-release-
// rehearsal.test.mjs runs the scripts on a real PostgreSQL.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {BUNDLE_PATH,MANIFEST_PATH,WORKSPACE_MIGRATIONS,buildWorkspaceRelease,withoutOwnTransaction} from '../scripts/build-workspace-release.mjs';

const appDir=path.resolve(import.meta.dirname,'..');
const read=file=>fs.readFileSync(path.join(appDir,file),'utf8');
const sha256=text=>crypto.createHash('sha256').update(text).digest('hex');
const includes=file=>[...read(file).matchAll(/^\\ir (\S+)$/gm)].map(match=>match[1]);

test('the release manifest names the Workspace migrations, in order, with the bytes that were reviewed',()=>{
  assert.deepEqual(WORKSPACE_MIGRATIONS,['20261117_commissioner_workspace_access.sql','20261117_commissioner_workspace_operations.sql',
    '20261118_commissioner_workspace_followup.sql','20261119_commissioner_workspace_review_fixes.sql','20261125_commissioner_workspace_lock_order.sql',
    '20261126_commissioner_workspace_capacity_and_staff_consent.sql']);
  // Every Workspace migration in the directory is in the manifest: one added later cannot be left out of a release.
  assert.deepEqual(fs.readdirSync(path.join(appDir,'migrations')).filter(file=>/workspace/.test(file)).sort(),[...WORKSPACE_MIGRATIONS]);
  const manifest=JSON.parse(read(MANIFEST_PATH));
  assert.deepEqual(manifest.migrations.map(item=>[item.order,item.file]),WORKSPACE_MIGRATIONS.map((file,i)=>[i+1,`migrations/${file}`]));
  for(const item of manifest.migrations){
    const text=read(item.file);
    assert.equal(item.sha256,sha256(text),`${item.file} changed after the release bundle was built`);
    assert.equal(item.bytes,Buffer.byteLength(text));
  }
  assert.equal(manifest.bundle.file,BUNDLE_PATH);
  assert.equal(manifest.bundle.sha256,sha256(read(BUNDLE_PATH)));
  assert.equal(manifest.applied_by,'ops/release/workspace/predeploy.sql');
});

test('the committed bundle and manifest are exactly what the migrations build',()=>{
  const {bundle,manifest}=buildWorkspaceRelease();
  assert.equal(read(BUNDLE_PATH),bundle,'run node scripts/build-workspace-release.mjs and review the change');
  assert.equal(read(MANIFEST_PATH),manifest);
});

test('the bundle is the migration files without their own transactions, and nothing else',()=>{
  const bundle=read(BUNDLE_PATH);
  // No statement of its own that starts, ends or leaves a transaction, and nothing for psql to interpret.
  // (A function body's own BEGIN has no semicolon, and its END; is PL/pgSQL, not a transaction.)
  assert.doesNotMatch(bundle,/^(BEGIN|COMMIT|ROLLBACK|ABORT)\s*;/m);
  assert.doesNotMatch(bundle,/^\s*(START\s+TRANSACTION|SAVEPOINT|RELEASE\s|PREPARE\s+TRANSACTION|SET\s+(SESSION|ROLE|LOCAL)\b|RESET\b)/mi);
  assert.doesNotMatch(bundle,/^\\/m);
  const parts=bundle.split(/^-- ==== \d+\/\d+ migrations\/\S+ sha256 [0-9a-f]{64} ====\n/m);
  assert.equal(parts.length,WORKSPACE_MIGRATIONS.length+1);
  WORKSPACE_MIGRATIONS.forEach((file,i)=>{
    const source=read(`migrations/${file}`).split('\n'),part=parts[i+1].replace(/\n+$/,'').split('\n');
    // Line for line the migration, less exactly two lines: its BEGIN; and its COMMIT;.
    const removed=source.filter(line=>/^(BEGIN|COMMIT);\s*$/.test(line));
    assert.deepEqual(removed.map(line=>line.trim()),['BEGIN;','COMMIT;'],file);
    assert.deepEqual(part,source.filter(line=>!/^(BEGIN|COMMIT);\s*$/.test(line)).join('\n').replace(/\n+$/,'').split('\n'),file);
  });
});

test('a migration that cannot be carried in one release transaction is refused when the bundle is built',()=>{
  const good='-- comment\nBEGIN;\nCREATE TABLE t(i integer);\nCOMMIT;\n';
  assert.equal(withoutOwnTransaction('good.sql',good),'-- comment\nCREATE TABLE t(i integer);\n');
  for(const [name,text] of [
    ['no transaction','CREATE TABLE t(i integer);\n'],
    ['two transactions','BEGIN;\nSELECT 1;\nCOMMIT;\nBEGIN;\nSELECT 2;\nCOMMIT;\n'],
    ['a statement before BEGIN','SELECT 1;\nBEGIN;\nSELECT 2;\nCOMMIT;\n'],
    ['a statement after COMMIT','BEGIN;\nSELECT 2;\nCOMMIT;\nSELECT 3;\n'],
    ['a rollback inside','BEGIN;\nSELECT 2;\nROLLBACK;\nCOMMIT;\n'],
    ['a role change','BEGIN;\nSET ROLE postgres;\nCOMMIT;\n'],
    ['a psql command','BEGIN;\n\\i other.sql\nCOMMIT;\n']])
    assert.throws(()=>withoutOwnTransaction(`${name}.sql`,text),new RegExp(name.replaceAll(' ','.')+'|expected exactly|precedes|follows|cannot carry'),name);
});

test('every release script checks the target first, verifies the state it expects and what it leaves, and is one transaction',()=>{
  const steps={
    'predeploy.sql':['../verify-target.sql','verify-schema.sql','verify-predeploy.sql','data-fingerprint.sql','migrations.sql','verify-schema.sql','verify-data-unchanged.sql'],
    'close-workspace.sql':['../verify-target.sql','data-fingerprint.sql','core-functions.sql','closed-functions.sql','verify-schema.sql','verify-data-unchanged.sql'],
    'reopen-workspace.sql':['../verify-target.sql','verify-schema.sql','data-fingerprint.sql','workspace-functions.sql','verify-schema.sql','verify-data-unchanged.sql'],
    'remove-workspace.sql':['../verify-target.sql','data-fingerprint.sql','core-functions.sql','verify-schema.sql','verify-data-unchanged.sql'],
    'status.sql':['../verify-target.sql'],
    'verify.sql':['../verify-target.sql','verify-schema.sql']};
  for(const [file,expected] of Object.entries(steps)){
    const sql=read(`ops/release/workspace/${file}`);
    assert.deepEqual(includes(`ops/release/workspace/${file}`),expected,file);
    assert.match(sql,/^\\set ON_ERROR_STOP on$/m,file);
    assert.equal((sql.match(/^BEGIN( TRANSACTION READ ONLY)?;$/gm)||[]).length,1,file);
    assert.match(sql,/\nCOMMIT;\n$/,file);
    assert.doesNotMatch(sql,/CASCADE/i.test(sql)?/^\s*DROP .*CASCADE/mi:/$^/,file);
  }
  for(const file of ['status.sql','verify.sql'])assert.match(read(`ops/release/workspace/${file}`),/^BEGIN TRANSACTION READ ONLY;$/m,file);
  // The states each script names before each verification.
  const expectations=file=>[...read(`ops/release/workspace/${file}`).matchAll(/set_config\('pool_release\.workspace_expect','(\w+)'/g)].map(match=>match[1]);
  assert.deepEqual(expectations('predeploy.sql'),['baseline','installed']);
  assert.deepEqual(expectations('close-workspace.sql'),['closed']);
  assert.deepEqual(expectations('reopen-workspace.sql'),['closed','installed']);
  assert.deepEqual(expectations('remove-workspace.sql'),['baseline']);
  assert.match(read('ops/release/workspace/predeploy.sql'),/set_config\('pool_release\.workspace_fresh','yes'/,'a fresh installation holds no Workspace row');
});

test('the two function files hold the ten replaced functions and no other statement; the removal names every object it drops',()=>{
  const replaced=['pool_platform_attest_week_final_results','pool_platform_attest_week_final_results_with_source','pool_platform_commissioner_context',
    'pool_platform_create_email_invite','pool_platform_create_entry','pool_platform_create_pool','pool_platform_list_commissioner_pools',
    'pool_platform_season_standings_snapshot','pool_platform_week_projection_snapshot','pool_platform_week_result_snapshot'];
  for(const file of ['core-functions.sql','workspace-functions.sql']){
    const sql=read(`ops/release/workspace/${file}`);
    assert.deepEqual([...sql.matchAll(/^CREATE OR REPLACE FUNCTION public\.(\w+)\(/gm)].map(match=>match[1]),replaced,file);
    assert.equal((sql.match(/^\$function\$;$/gm)||[]).length,10,file);
    // Outside the ten definitions there is only the comment at the top.
    assert.equal(sql.replace(/^CREATE OR REPLACE FUNCTION[\s\S]*?^\$function\$;$/gm,'').replace(/^--.*$/gm,'').trim(),'',file);
  }
  assert.doesNotMatch(read('ops/release/workspace/core-functions.sql'),/pool_platform_workspace_/,'the released bodies know nothing of the Workspace');
  // Everything the migrations create is dropped by name in remove-workspace.sql, and nothing else is.
  const bundle=read(BUNDLE_PATH),remove=read('ops/release/workspace/remove-workspace.sql');
  const created=kind=>[...new Set([...bundle.matchAll(new RegExp(`^CREATE (?:OR REPLACE )?${kind} public\\.(pool_platform_workspace_\\w+)`,'gm'))].map(match=>match[1]))].sort();
  const dropped=kind=>[...new Set([...remove.matchAll(new RegExp(`^DROP ${kind} public\\.(\\w+)`,'gm'))].map(match=>match[1]))].sort();
  assert.deepEqual(dropped('TABLE'),created('TABLE'));
  assert.deepEqual(dropped('FUNCTION'),created('FUNCTION'));
  assert.equal(created('TABLE').length,6);assert.equal(created('FUNCTION').length,18,'18 names: revoke_invite has two signatures');
  assert.equal((remove.match(/^DROP FUNCTION /gm)||[]).length,19);
});

// The one function that is neither released nor the Workspace's while the Workspace is closed. These checks need no database;
// tests/workspace-release-rehearsal.test.mjs proves what it does on a real PostgreSQL, closed, reopened and under concurrent requests.
const CREATE_ENTRY=/^CREATE OR REPLACE FUNCTION public\.pool_platform_create_entry\([\s\S]*?^\$function\$;$/m;
const CAPACITY_GUARD=/^  -- BEGIN capacity guard[^\n]*\n[\s\S]*?^  -- END capacity guard\n\n/m;
// The capacity statements themselves, without their comments: the isolation rule (only READ COMMITTED may take a place, and anything
// else is refused before anything is locked), then the lock, then the count and the refusal.
const guardCode=text=>/^  IF current_setting\('transaction_isolation'\)<>'read committed'\n    THEN RAISE EXCEPTION 'unsupported_isolation_level'; END IF;\n  PERFORM pg_advisory_xact_lock\(hashtextextended\('pool_platform_entries:'[^\n]*\n  IF \(SELECT count\(\*\)[\s\S]*?THEN RAISE EXCEPTION 'entry_limit_reached'; END IF;$/m.exec(text)?.[0];

test('the closed-state create_entry is the released body plus one capacity block, and nothing else',()=>{
  const closed=read('ops/release/workspace/closed-functions.sql'),released=read('ops/release/workspace/core-functions.sql');
  assert.deepEqual([...closed.matchAll(/^CREATE OR REPLACE FUNCTION public\.(\w+)\(/gm)].map(match=>match[1]),['pool_platform_create_entry']);
  assert.equal((closed.match(/^\$function\$;$/gm)||[]).length,1);
  assert.equal(closed.replace(CREATE_ENTRY,'').replace(/^--.*$/gm,'').trim(),'','outside the one definition there is only the comment at the top');
  const body=CREATE_ENTRY.exec(closed)[0],releasedBody=CREATE_ENTRY.exec(released)[0];
  assert.equal((body.match(/^  -- BEGIN capacity guard/gm)||[]).length,1);
  assert.notEqual(body,releasedBody);
  // Take the block out and what is left is the released function, character for character: authorization, validation,
  // refusals and the answer are the released ones, and nothing can differ unnoticed.
  assert.equal(body.replace(CAPACITY_GUARD,''),releasedBody);
  // Inside the markers there is nothing but the guard's three statements and comments: no wrapper, nothing before the isolation rule,
  // nothing after the refusal. (Without this, any code could sit between the markers and be invisible to the comparison above.)
  const block=CAPACITY_GUARD.exec(body)[0];
  const workspaceBody=CREATE_ENTRY.exec(read('ops/release/workspace/workspace-functions.sql'))[0];
  assert.equal(block.split('\n').filter(line=>line.trim()&&!/^\s*--/.test(line)).join('\n'),guardCode(workspaceBody),'only the guard statements may sit inside the markers');
  // It sits after the authority check and before the duplicate check, as the Workspace's does, so a caller without authority
  // never queues for the season's lock and the refusals come in the same order in both states.
  assert.ok(body.indexOf("RAISE EXCEPTION 'commissioner_required'")<body.indexOf('-- BEGIN capacity guard'));
  assert.ok(body.indexOf('-- END capacity guard')<body.indexOf("RAISE EXCEPTION 'duplicate_entry_code'"));
  assert.ok(body.indexOf('-- END capacity guard')<body.indexOf('INSERT INTO public.pool_platform_entries'));
});

test('the closed-state guard counts what the Workspace guard counts, under the same lock, and reads no Workspace object',()=>{
  const body=CREATE_ENTRY.exec(read('ops/release/workspace/closed-functions.sql'))[0];
  const workspace=CREATE_ENTRY.exec(read('ops/release/workspace/workspace-functions.sql'))[0];
  const migration=read('migrations/20261126_commissioner_workspace_capacity_and_staff_consent.sql');
  assert.ok(guardCode(body),'the guard statements are there');
  // The same statements, character for character, as the installed create_entry and as the migration that creates it: one lock key
  // per season, the standings' own count (active and eliminated), the same limit, the same refusal.
  assert.equal(guardCode(body),guardCode(workspace));
  assert.equal(guardCode(body),guardCode(migration));
  assert.match(guardCode(body),/hashtextextended\('pool_platform_entries:'\|\|p_season_id::text,0\)/);
  assert.match(guardCode(body),/status IN \('active','eliminated'\)\)>=512/);
  // The isolation rule comes first: READ COMMITTED is the one level the count is sound at, so every other level is refused before the
  // season's lock is asked for, and the lock and the count are only ever reached at READ COMMITTED.
  assert.ok(guardCode(body).indexOf("current_setting('transaction_isolation')<>'read committed'")<guardCode(body).indexOf('pg_advisory_xact_lock'));
  assert.ok(guardCode(body).indexOf("'unsupported_isolation_level'")<guardCode(body).indexOf('pg_advisory_xact_lock'));
  // Nothing the Workspace owns is read, written or called by the closed body's code (its comments name them). The code is what
  // follows the header, less its comments.
  const code=body.slice(body.indexOf('$function$')).replace(/^\s*--.*$/gm,'');
  assert.doesNotMatch(code,/pool_platform_workspace_/);
  // It calls only released functions, which close-workspace.sql leaves as they were (a table named after INTO is not a call).
  const called=[...new Set([...code.matchAll(/(?<!INTO )public\.(pool_platform_\w+)\(/g)].map(match=>match[1]))].sort();
  assert.deepEqual(called,['pool_platform_current_user_id','pool_platform_is_tenant_commissioner']);
  // And it touches only the four released tables the released body touches.
  const tables=[...new Set([...code.matchAll(/(?:FROM|JOIN|INTO) public\.(pool_platform_\w+)/g)].map(match=>match[1]))].sort();
  assert.deepEqual(tables,['pool_platform_entries','pool_platform_pools','pool_platform_seasons','pool_platform_tenants']);
});

// The count that keeps a season within 512 is made under the statement's snapshot, so every body that takes a place allows READ COMMITTED
// only (PostgreSQL's other levels keep the snapshot of the transaction's first query, taken before the request waited for the season's
// lock). These checks need no database; tests/workspace-capacity-concurrency.test.mjs and tests/workspace-release-rehearsal.test.mjs
// prove what happens at each level on real sessions, open and closed.
test('every body that takes a place allows READ COMMITTED only, and nothing else asks about the level',()=>{
  const migration=read('migrations/20261126_commissioner_workspace_capacity_and_staff_consent.sql');
  const rule="current_setting('transaction_isolation')<>'read committed'";
  const refusal="RAISE EXCEPTION 'unsupported_isolation_level'";
  // Exactly three bodies carry it: the Workspace create_entry (migration, and the copy in workspace-functions.sql), the reactivation in the
  // Workspace update_entry, and the closed-state create_entry. Counting the migration and the three function files catches a fourth,
  // and a body that lost its rule.
  assert.equal(migration.split(refusal).length-1,2,'create_entry and update_entry');
  assert.equal(read('ops/release/workspace/workspace-functions.sql').split(refusal).length-1,1,'the installed create_entry');
  assert.equal(read('ops/release/workspace/closed-functions.sql').split(refusal).length-1,1,'the closed-state create_entry');
  assert.equal(read('ops/release/workspace/core-functions.sql').split(refusal).length-1,0,'the released bodies know nothing of it');
  // The reactivation: the one transition of update_entry that takes a place (inactive to active), refused before its count, after the
  // refusals that do not depend on the level (stale, protected, invalid, unchanged) and nowhere else: a rename or a deactivation is not asked.
  const update=/^CREATE OR REPLACE FUNCTION public\.pool_platform_workspace_update_entry\([\s\S]*?^\$fn\$;$/m.exec(migration)[0];
  assert.equal(update.split(refusal).length-1,1);
  assert.match(update,/IF v_entry\.status='inactive' AND p_status='active'\n     AND current_setting\('transaction_isolation'\)<>'read committed'\n    THEN RAISE EXCEPTION 'unsupported_isolation_level'; END IF;\n  IF v_entry\.status='inactive' AND p_status='active'\n     AND \(SELECT count\(\*\) FROM public\.pool_platform_entries e/);
  for(const earlier of ['workspace_entry_stale','workspace_entry_protected','workspace_invalid_entry_status','invalid_entry_name','workspace_invalid_entry_reason'])
    assert.ok(update.indexOf(`RAISE EXCEPTION '${earlier}'`)>=0&&update.indexOf(`RAISE EXCEPTION '${earlier}'`)<update.indexOf(refusal),`${earlier} is decided before the level is asked about`);
  assert.ok(update.indexOf("RETURN jsonb_build_object('changed',false)")<update.indexOf(refusal),'an unchanged request returns before it');
  assert.ok(update.indexOf(refusal)<update.indexOf("RAISE EXCEPTION 'entry_limit_reached'"));
  // create_entry (Workspace): after validation and authority, before the lock; so who may not add an entry is told so at any level.
  const create=/^CREATE OR REPLACE FUNCTION public\.pool_platform_create_entry\([\s\S]*?^\$fn\$;$/m.exec(migration)[0];
  assert.equal(create.split(rule).length-1,1);
  for(const earlier of ['auth_required','invalid_entry_code','invalid_entry_name','commissioner_required'])
    assert.ok(create.lastIndexOf(`RAISE EXCEPTION '${earlier}'`)<create.indexOf(refusal),`${earlier} is decided before the level is asked about`);
  assert.ok(create.indexOf(refusal)<create.indexOf('pg_advisory_xact_lock'));
  // The rule is one statement, with one allowed value, and no function or table of its own: nothing to install, nothing to keep in step.
  assert.equal(rule.includes('pool_platform_'),false);
  assert.doesNotMatch(migration,/^\s*(?:SET|ALTER)\b[^\n]*isolation/mi,'no default or setting of the isolation level is changed');
});

test('the fingerprint verify-schema.sql expects of the closed-state function is the one this file produces',()=>{
  // The verifier's fingerprint is SHA-256 over language, SECURITY DEFINER, volatility, result type, configuration and body,
  // one per line (see the query in the runbook). Recomputed here from the file, so a body edited without re-recording it fails
  // without a database.
  const body=CREATE_ENTRY.exec(read('ops/release/workspace/closed-functions.sql'))[0];
  const source=/\bAS \$function\$([\s\S]*)\$function\$;$/.exec(body)[1];
  const fingerprint=sha256(['plpgsql','true','v','jsonb','search_path=public, neon_auth, pg_temp',source].join('\n'));
  const verifier=read('ops/release/workspace/verify-schema.sql');
  const closed=/v_closed constant jsonb := '(\{[\s\S]*?\})';/.exec(verifier);
  assert.ok(closed,'verify-schema.sql names the closed-state function');
  assert.deepEqual(JSON.parse(closed[1]),{'pool_platform_create_entry(p_season_id uuid, p_entry_code text, p_display_name text)':fingerprint});
  // The closed state is the Workspace's functions, with the released bodies over them, with this body over create_entry: in that order.
  assert.match(verifier,/ELSE v_workspace\|\|v_core\|\|v_closed END/);
  // It is neither of the two fingerprints it replaces.
  const others=[...verifier.matchAll(/"pool_platform_create_entry\(p_season_id uuid, p_entry_code text, p_display_name text\)":"([0-9a-f]{64})"/g)].map(match=>match[1]);
  assert.equal(others.length,3);assert.equal(new Set(others).size,3);
});

// What a text may not suggest about an invitation: that the system delivered it. Sentence by sentence (a paragraph's line breaks do not end
// a sentence), a sentence is a claim when it is about the invited person and says something was sent, emailed, delivered, notified, will be
// received, went out or is in an inbox, and nothing in it negates that. A heuristic guard, not a proof: it is tried below on claims and on
// honest negations, and the sentences the page shows are pinned exactly. Sign-in codes are another flow and name no invitation.
const NEGATION=/\b(?:no|not|nothing|never|neither|nor|without|none|cannot)\b|n't/i;
const ABOUT_THE_INVITED=/\b(?:invit(?:ation|ations|e|es|ed|ee|ees)|them|they|their|recipient)\b/i;
const DELIVERY=[
  /\b(?:sent|emailed|e-mailed|mailed|delivered|notified|texted)\b/i,
  /\b(?:will|shall|'ll)\s+(?:be\s+)?(?:e-?mail|send|sent|notif|receive|get|deliver)\w*/i,
  /\b(?:receive|receives|received|get|gets|got)\s+(?:an?\s+|the\s+)?(?:e-?mail|message|notification|invitation)\b/i,
  /\b(?:went out|on its way|on their way|in (?:your|their) inbox|check (?:your|their) inbox)\b/i,
  /\b(?:we|system|platform|server|app|page)\s+(?:sends?|emails?|notif(?:y|ies)|messages?)\b/i,
  /\b(?:goes|go)\s+to\s+(?:the\s+)?(?:address|invitee|invited|them|their)\b/i];
const deliveryClaims=text=>text.replace(/\s*\n\s*/g,' ').split(/(?<=[.!?])\s+/).filter(sentence=>ABOUT_THE_INVITED.test(sentence)&&!NEGATION.test(sentence)&&DELIVERY.some(re=>re.test(sentence)));

test('the invitation of a pool role is delivered by the commissioner: the page says nothing is sent, and no shipped text suggests otherwise',()=>{
  // V1 sends nothing to an invited person and has no email service for invitations. The commissioner has to tell them, and the page and
  // the runbook say so. These are the words the page shows.
  const page=read('commissioner-workspace.js');
  assert.match(page,/Invitation created for \$\{draft\.email\}\. Nothing is sent: tell them to sign in with that email address/);
  assert.match(page,/They have this role only after they sign in with that verified email address and accept the invitation/);
  // And before the invitation is confirmed, in the review the commissioner reads first: the system sends no message, so the commissioner
  // must tell the invited person. The review is shown by the 'Review invitation' button; 'Create reviewed invitation' is the confirmation.
  assert.match(page,/This system sends no message to them, by email or otherwise: after you create the invitation, you must tell them yourself to sign in with that email address and accept it\./);
  const review=/msg\('workspaceStaffReview',`Invite \$\{email\}[^`]*`\);/.exec(page)?.[0];
  assert.ok(review,'the invitation review is a message of its own');
  assert.ok(review.indexOf('This system sends no message')>review.indexOf('accept the invitation'),'it is part of the review, which is shown before the confirmation');
  // The check itself: what it must catch, and what it must leave alone.
  for(const claim of ['The invitee has been emailed.','We emailed the invitee.','We sent an email to the invitee.','They will receive an email shortly.',
    'The invitee will be notified.','Your invitation has been delivered.','An invitation email is on its way.','A message about the invitation went out to the invitee.',
    "We'll email them the invitation.",'The invitation was sent to bob@example.test.','Check your inbox for the invitation.','The invited person receives an email with the link.',
    'Invitation sent.','The invitation email goes to the address you entered.','The system sends the invitee a message.'])
    assert.equal(deliveryClaims(claim).length,1,`should be flagged: ${claim}`);
  for(const honest of ['Invitation created for a@b.test. Nothing is sent: tell them to sign in with that email address, where the invitation will be waiting for them to accept.',
    'No invitation email was sent.','No e-mail has been sent by the Workspace to the invited person.','V1 does not send email: the invitation is not delivered by the system.',
    'The commissioner must tell the invited person themselves.','This system sends no message to them, by email or otherwise: after you create the invitation, you must tell them yourself to sign in with that email address and accept it.','They have this role only after they sign in with that verified email address and accept the invitation.',
    'We sent a sign-in code to your email.','Enter the email address of the person to invite.','The system never says an invitation was delivered.'])
    assert.equal(deliveryClaims(honest).length,0,`should not be flagged: ${honest}`);
  // The shipped pages and scripts that talk about an invitation, the runbook, this ledger, the closed-state header and the other docs.
  for(const file of ['commissioner-workspace.js','commissioner.js','commissioner.html','participant.js','participant.html','index.html','auth-core.js','platform-client.js',
    'ops/release/workspace/README.md','ops/release/workspace/closed-functions.sql','ops/release/WORKSPACE-INTEGRATION-CHECKPOINT.md','README.md','ops/release/README.md',
    'docs/ARCHITECTURE.md','docs/COMMERCIAL_BOUNDARY.md','docs/FRONTEND_INTEGRATION_RUNBOOK.md'])
    assert.deepEqual(deliveryClaims(read(file)),[],`${file} suggests that an invitation was delivered`);
  assert.match(read('ops/release/workspace/README.md'),/commissioner must tell/i,'the runbook says who tells the invited person');
});
