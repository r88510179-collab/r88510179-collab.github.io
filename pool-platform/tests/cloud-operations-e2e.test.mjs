// The cloud path end to end on a simulated GitHub-hosted runner (tests/cloud/cloud-operations.suite.mjs): opt-in,
// POOL_PLATFORM_TEST_CLOUD=1 with Docker running, the PostgreSQL 18 client tools first on PATH, age and age-keygen.
// It never reaches production: its one production case is refused at the store check, before anything connects.
import test from 'node:test';

if(process.env.POOL_PLATFORM_TEST_CLOUD==='1')await import('./cloud/cloud-operations.suite.mjs');
else test('cloud operations on a simulated runner (opt-in: POOL_PLATFORM_TEST_CLOUD=1 with Docker and the PostgreSQL 18 client)',{skip:true},()=>{});
