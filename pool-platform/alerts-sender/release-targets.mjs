// The two places the Commercial Pool Alerts release may touch, written out in full so that nothing comes from the
// environment: a production run can only reach the Commercial production branch, and a staging run only the isolated
// QA branch. release.mjs checks every identity against Neon before it changes anything, and refuses a database that
// does not have the Commissioner Workspace (PR #24) installed: that release, with its own approval and deploy lock,
// comes first.
const COMMON = Object.freeze({
  app: 'commercial',
  trigger: Object.freeze({name: 'pool-alerts', path: '/v1/cron'}),
  backupPrefix: 'backup-before-pool-alerts',
  database: Object.freeze({database: 'neondb', ownerRole: 'neondb_owner', senderRole: 'pool_platform_alerts_sender'})
});

export const TARGETS = Object.freeze({
  production: Object.freeze({
    ...COMMON, environment: 'production',
    database: Object.freeze({...COMMON.database, projectId: 'fancy-brook-65396623', projectName: 'pool-platform-commercial-dev',
      branchId: 'br-hidden-darkness-b55g0j83', endpointId: 'ep-still-recipe-b5g7680z', host: 'ep-still-recipe-b5g7680z.c-7.us-east-2.aws.neon.tech'}),
    // The sender runs next to the database (same project and branch), so Neon's injected owner URLs are blanked.
    sender: Object.freeze({projectId: 'fancy-brook-65396623', branchId: 'br-hidden-darkness-b55g0j83', slug: 'poolalerts',
      url: 'https://br-hidden-darkness-b55g0j83-poolalerts.compute.c-7.us-east-2.aws.neon.tech', sameProjectAsDatabase: true}),
    env: Object.freeze({NEON_AUTH_URL: 'https://ep-still-recipe-b5g7680z.neonauth.c-7.us-east-2.aws.neon.tech/neondb/auth',
      APP_ORIGINS: 'https://pool-platform-commercial-v1-app.netlify.app', VAPID_SUBJECT: 'https://pool-platform-commercial-v1-app.netlify.app/'}),
    // Every 30 minutes (docs/POOL_ALERTS.md, section 4 step 9 and section 6).
    cron: '13,43 * * * *',
    backup: 'required',
    apps: Object.freeze(['https://pool-platform-commercial-v1-app.netlify.app/'])
  }),
  staging: Object.freeze({
    ...COMMON, environment: 'staging',
    // QA project, child of qa/pr24-785f7a7-rehearsal (the Commissioner Workspace rehearsal): synthetic pools and the
    // owner's own test accounts only. Its parent keeps the state before this release, so no backup branch is made here
    // (the project's ten-branch Free plan limit is kept for real backups).
    database: Object.freeze({...COMMON.database, projectId: 'shy-sea-71585123', projectName: 'commercial-v1-clean-auth-staging-20261102',
      branchId: 'br-frosty-math-bde1lr4y', endpointId: 'ep-polished-dawn-bdd4qwyw', host: 'ep-polished-dawn-bdd4qwyw.c-8.us-east-2.aws.neon.tech'}),
    sender: Object.freeze({projectId: 'shy-sea-71585123', branchId: 'br-frosty-math-bde1lr4y', slug: 'poolalerts',
      url: 'https://br-frosty-math-bde1lr4y-poolalerts.compute.c-8.us-east-2.aws.neon.tech', sameProjectAsDatabase: true}),
    // The sender is reached by the hosted staging app (ops/alerts/staging-app/README.md), through that app's own /api/alerts
    // route, so that is the one origin it allows. (It was the shared QA site's until 2026-11-27; the VAPID contact still is.)
    env: Object.freeze({NEON_AUTH_URL: 'https://ep-polished-dawn-bdd4qwyw.neonauth.c-8.us-east-2.aws.neon.tech/neondb/auth',
      APP_ORIGINS: 'https://pool-platform-alerts-stage-20261127.netlify.app', VAPID_SUBJECT: 'https://pool-platform-clean-auth-stage-20261102.netlify.app/'}),
    // Hourly on the QA project, to keep its compute allowance for the other rehearsals.
    cron: '13 * * * *',
    backup: 'parent-branch',
    apps: Object.freeze([])
  })
});
