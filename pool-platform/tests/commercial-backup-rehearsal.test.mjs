// W1 end to end (ops/backup/commercial-backup.mjs) against a disposable local PostgreSQL. Opt-in, like the portable
// backup's suite: POOL_PLATFORM_TEST_BACKUP=1 with PG* naming a loopback or socket server and PostgreSQL 18 client
// tools on PATH (plus age and tar). Production is never named by these tests.
// Both database suites compare the whole cluster before and after: run them one at a time (node --test
// --test-concurrency=1), never side by side on one server.
import test from 'node:test';

if(process.env.POOL_PLATFORM_TEST_BACKUP==='1')await import('./backup/commercial-backup.suite.mjs');
else test('W1 commercial backup rehearsal (opt-in: POOL_PLATFORM_TEST_BACKUP=1 with a loopback PostgreSQL 18)',{skip:true},()=>{});
