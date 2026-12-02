// One delivery cycle: plan what the database recorded, then hand out, send and record due deliveries until there are
// none or the time budget is spent. Every decision about who may be told is the database's (plan and lease); this
// module only signs, sends and reports what each push service answered.
import {classify} from './push.mjs';

export function createDb(pool) {
  const value = async (sql, params = []) => (await pool.query(sql, params)).rows[0]?.v;
  return {
    identity: () => value('SELECT pool_platform_alerts.identity() AS v'),
    plan: limit => value('SELECT pool_platform_alerts.plan($1) AS v', [limit]),
    lease: async (limit, seconds) => (await pool.query('SELECT * FROM pool_platform_alerts.lease($1, $2)', [limit, seconds])).rows,
    complete: (id, token, outcome, status, error, retryAt) =>
      value('SELECT pool_platform_alerts.complete($1, $2, $3, $4, $5, $6) AS v', [id, token, outcome, status, error, retryAt]),
    startRun: trigger => value('SELECT pool_platform_alerts.start_run($1) AS v', [trigger]),
    finishRun: (run, outcome, summary) => pool.query('SELECT pool_platform_alerts.finish_run($1, $2, $3)', [run, outcome, JSON.stringify(summary)]),
    housekeeping: () => value('SELECT pool_platform_alerts.housekeeping() AS v'),
    isDispatcher: user => value('SELECT pool_platform_alerts.is_dispatcher($1) AS v', [user]),
    status: () => value('SELECT pool_platform_alerts.status() AS v'),
    setSending: (enabled, actor) => value('SELECT pool_platform_alerts.set_sending($1, $2) AS v', [enabled, actor]),
    retryFailed: () => value('SELECT pool_platform_alerts.retry_failed() AS v'),
    leaseTest: async (user, endpoint, ackSha256) =>
      (await pool.query('SELECT * FROM pool_platform_alerts.lease_test($1, $2, $3)', [user, endpoint, ackSha256])).rows[0] || null,
    completeTest: (id, token, outcome, status, error) =>
      value('SELECT pool_platform_alerts.complete_test($1, $2, $3, $4, $5) AS v', [id, token, outcome, status, error]),
    ackTest: (ackSha256, event) => value('SELECT pool_platform_alerts.ack_test($1, $2) AS v', [ackSha256, event]),
    // Owner-run device checks (migrations/20261129_pool_alerts_device_checks.sql).
    checkCandidates: () => value('SELECT pool_platform_alerts.check_candidates() AS v'),
    leaseCheck: async (deviceId, scenario, ackSha256, actor) =>
      (await pool.query('SELECT * FROM pool_platform_alerts.lease_check($1, $2, $3, $4)', [deviceId, scenario, ackSha256, actor])).rows[0] || null,
    completeCheck: (id, token, outcome, status, error) =>
      value('SELECT pool_platform_alerts.complete_check($1, $2, $3, $4, $5) AS v', [id, token, outcome, status, error]),
    ackCheck: (ackSha256, event, repeat) => value('SELECT pool_platform_alerts.ack_check($1, $2, $3) AS v', [ackSha256, event, repeat]),
    recentChecks: () => value('SELECT pool_platform_alerts.recent_checks() AS v'),
    confirmCheck: (id, result, note, actor) => value('SELECT pool_platform_alerts.confirm_check($1, $2, $3, $4) AS v', [id, result, note, actor])
  };
}

const errorClass = error => String(error?.code || error?.errorClass || 'internal').slice(0, 60);

async function eachLimited(items, limit, fn) {
  let next = 0;
  const worker = async () => { while (next < items.length) { const item = items[next++]; await fn(item); } };
  await Promise.all(Array.from({length: Math.min(limit, items.length)}, worker));
}

export async function runCycle({db, send, trigger, sendingAllowed, budgetMs = 60000, now = () => Date.now(), concurrency = 6,
  batchSize = 50, leaseSeconds = 120}) {
  const runId = await db.startRun(trigger);
  const summary = {trigger, plan: [], attempts: 0, outcomes: {}, errors: []};
  let outcome = 'ok';
  const started = now();
  try {
    for (let i = 0; i < 10; i++) {
      const planned = await db.plan(200);
      summary.plan.push(planned);
      if (!planned?.more) break;
    }
    const identity = await db.identity();
    if (!sendingAllowed || !identity?.sendingEnabled) {
      summary.paused = !sendingAllowed ? 'deployment' : 'database';
      outcome = 'paused';
    } else {
      while (now() - started < budgetMs) {
        const batch = await db.lease(batchSize, leaseSeconds);
        if (!batch.length) break;
        await eachLimited(batch, concurrency, async delivery => {
          summary.attempts += 1;
          const answer = await send(delivery, delivery.payload, {ttl: delivery.ttl, urgency: delivery.urgency, topic: delivery.topic});
          const result = classify(answer.status, delivery.attempt, answer.retryAfter);
          const retryAt = result.outcome === 'retry' ? new Date(now() + result.delaySeconds * 1000).toISOString() : null;
          summary.outcomes[result.outcome] = (summary.outcomes[result.outcome] || 0) + 1;
          try {
            await db.complete(delivery.delivery_id, delivery.lease_token, result.outcome, answer.status, result.error, retryAt);
          } catch (error) {
            // The push already went out; if recording fails the lease expires and the device may see one repeat
            // (same topic, replaced rather than added). Never abort the rest of the batch for it.
            summary.errors.push(`complete:${errorClass(error)}`);
          }
        });
      }
      if (summary.errors.length || summary.outcomes.retry || summary.outcomes.failed) outcome = 'partial';
    }
    if (trigger === 'cron') summary.housekeeping = await db.housekeeping();
  } catch (error) {
    outcome = 'error';
    summary.errors.push(errorClass(error));
  }
  summary.durationMs = now() - started;
  await db.finishRun(runId, outcome, summary).catch(() => {});
  return {runId: Number(runId), outcome, summary};
}
