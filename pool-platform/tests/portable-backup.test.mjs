// The portable backup and restore drill (ops/backup), against a disposable local PostgreSQL. Opt-in, like the other
// database suites: POOL_PLATFORM_TEST_BACKUP=1 with PG* naming a loopback or socket server whose client tools match
// its major version (pg_dump, pg_restore and psql; age and gpg for the encrypted cases).
// Both database suites compare the whole cluster before and after: run them one at a time (node --test
// --test-concurrency=1), never side by side on one server.
import test from 'node:test';

if(process.env.POOL_PLATFORM_TEST_BACKUP==='1')await import('./backup/portable-backup.suite.mjs');
else test('portable backup and restore drill (opt-in: POOL_PLATFORM_TEST_BACKUP=1 with a loopback PostgreSQL)',{skip:true},()=>{});
