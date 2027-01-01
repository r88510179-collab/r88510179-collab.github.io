import assert from 'node:assert/strict';
import {readFileSync as realReadFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';

// The new look (shell v48) layer. This release rebuilds the page (a new head, five tabs, screens that draw from one scene),
// so the files it changes are not small edits of their v47 selves and cannot be had back by undoing a few edits. Every
// layer below, the v47 one included, therefore reads the v47 bytes: of a file this release changed or removed, from an exact
// copy of what f7c6a97 shipped, kept in test-support/shell-v47 (a path's slashes written as two underscores); of any other
// file, from disk. Either way what they read is checked against the SHA-256 of that file at f7c6a97 (V47_SHA, which lists
// every file of the app at that commit, tests aside), so the v47, v46, v45, v44, v43, v42, v41 and v40 assertions keep
// testing their own historical bytes and behavior. The v48 and v49 bytes, and the current v50 ones, are tested at the very end.
// A later change of this release to one more file needs that file's kept copy and nothing else here:
//   git show f7c6a97:nfl-pool/<path> > nfl-pool/test-support/shell-v47/<path with / as __>.txt
const V47_SHA={
  "README.md":'6a57e799077c819f00ed0412d408c2efc34aadb5135253ec76eed9ec407fb1a7',
  "acceptance/END_TO_END_ACCEPTANCE.md":'088cea532eba6d9c80eea8f33044e1e1ced9ead98d23fc72b06ea3f562437799',
  "acceptance/GAMEDAY_ACCURACY_2026-12-01.md":'f7b04b1ae274dd5375fe16bd7bb9cbb386230789aa16ef736306696ec6a1fa69',
  "acceptance/field-browser.mjs":'aeddc6d38a30d2a8b3c9666bf8ebbdff20dbf20936371d6bca60409c36556ac2',
  "acceptance/gameday-accuracy-browser.mjs":'af9fe5aceeb981c1198845b767c201dd9ae6eedb2f4632dd84a4c4cbc42bbf0e',
  "acceptance/live-field-browser.mjs":'d4dec1899e078515b7a07fd1499502b81010f098814f91adb0c1e7e91fce1866',
  "acceptance/mobile-load-compare.mjs":'3c0f76c29a49acc2f08d0010c5c4ad0f5ea2476b2cc7c9a81f59642dda5f4235',
  "acceptance/organizer-corrections-browser.mjs":'076cb7476a428b3c1d4e4f3661e0368c503b0d4d474210c23a0986a432c8342b',
  "acceptance/pool-alerts-browser.mjs":'60d37596cf3b09c7d07b5f3f4bf9e4a693ba9127bf1814b0b4288f41df24efff',
  "acceptance/score-reconcile.mjs":'b6b8f571215f9c18209e67aee98efc8504e7a60a72f98456ede351b0b6149f78',
  "acceptance/score-reconcile.mock.mjs":'a15fc2ce4b158b195102b743643f54206e120a6448e468c93503b0949e44c4a5',
  "acceptance/score-reconcile.spec.mjs":'78bf1de741be43237973ab08cca3eaa351f7aa2693c90a920dc12ffc3c6a549e',
  "acceptance/sheetjs-pinned.mjs":'6e626e60ea05afe33c974483936729122d2bf917c7c5189e3a4c9d9596f2c490',
  "acceptance/spreadsheet-ingestion-browser.mjs":'058e9831c04fd1f2d4e71728cad23c5b33247dd945d60dc2ac661856a69b96c1',
  "acceptance/synthetic-week.mjs":'b266a8857c1487ba5624efd0b62bad6ede8b4b0d1aabcb19bf391c2ffc0faac2',
  "acceptance/synthetic-workbooks.mjs":'37b1171000e28ef324cf60c76164b4b5337ccff14a1f9bd18c75bd40a6b70700',
  "admin/admin.css":'56a67e9ff6799c78c080e16cec2d101df6b2f13078a9ab0df0d92a3eddd21608',
  "admin/admin.js":'22f18a886ef1de523e4c3ebb70a3b74cced138d041d377fce4937ef317ade215',
  "admin/incident-rulings.js":'b0558d2dadf80d07e1b612e273bcd9f2ca4a1b6eceb0715981a1baef10f41a8b',
  "admin/index.html":'0d4dfb76299bdd3a1cab8d38f0031ce2d5a193da8db76fdb7abc0c9c45ab06de',
  "admin/organizer-correction-core.js":'3954c717d5ae32f1ae60d5580bd02e588f05c949d947b64c1010fe52b4da8d0e',
  "admin/organizer-corrections.css":'c1ae22a639a8a7d0997a7833fa6099f232690be25eb12895f97349ae708b20ad',
  "admin/organizer-corrections.html":'67bdf7ad6e4aedce0da39229d020ab697cc505aafa12c2fed70a00b7f9d37d81',
  "admin/organizer-corrections.js":'f7692497736f6e1268d6179d9cecaa3d3884b86d738a017d2dea5ea7ec989aba',
  "admin/parser-core.js":'0233594fa8e442d04d026336c0318d3e2fac65bcab96af2cea8b2fa14da94b9d',
  "admin/pdf-field-recovery.js":'137037622835b15548b95c8b469387d532f050d1775d9688d46dc36d80f4b256',
  "admin/pool-alerts-admin-core.js":'6e4ec7d87db21adeba156340dfa85fef6c03d7af92042c613f78d51a15e2c185',
  "admin/pool-alerts-admin.js":'8808315dde8b665fb2c2a85a284fa702fd76fdcd81c50222a5d49a2a00f727d1',
  "admin/publication-guard.js":'8fced91b9e94012fbfd68d071eeaa36d1e28898fda713cecf2b840e55ac82506',
  "admin/rulings-admin.js":'1f3ea697decc3e944d23ab658dad41ec275de48a47372a2743504f728eb5813c',
  "admin/rulings.html":'780ec527e7cf8909806c23f74b0c84cdad0dac5ff959306f91ef26ced2116562',
  "admin/survivor-admin.js":'ebecce25fbda76e1f66528f9b1cf95c0a5a9c0cbf0e33f706ff7ec4d102e8409',
  "admin/survivor-parser.js":'799b724c3dace87917514c338f2b55d0e552e475c6551b4bcc4ea221fc26fba1',
  "admin/survivor-publish-checks.js":'a8a5cb9847a2d39323982b2ec1ffc1c564f007eee279442a3bf347f07cfe9f10',
  "admin/survivor.html":'4a5b047631d8e8613c5de916e6bfd1ed8fb2d68392b8d743d261ea9d04448890',
  "app-status.js":'8ca5118a3c0612c3640cc9bbc23aaf05a682ac2b445cc8cd44143053eb2ee802',
  "app.js":'82cbf6447f103111d853f9909119b365759bb6be288d93c9678e6f93d54196bc',
  "assets/fonts/OFL.txt":'812dc9f882d64d9f830322ccb9bd74267bd478fa2bb344f2d6c9efe6ce7603ed',
  "assets/fonts/gelasio-italic.woff2":'0a06efba3949d19ad4cb02d20d1d28f970fcd881183a927bffeb59f154aa1d04',
  "assets/fonts/league-gothic.woff2":'2190db40de7988ba883bfbd59c31f7d9a1fc5c5923e634d31b4aa3eba0bbf3e0',
  "assets/fonts/public-sans.woff2":'5ed4d31c988e73b258894244f209069ebe77dc7e564861954b21198b6de90d68',
  "assets/pool-alerts-badge-96.png":'e6544c443a6fcf90fa14c9c1a84e8aef1c51cb920f5c02f4f39edf43d0e6de20',
  "assets/pool-alerts-icon-192.png":'cb93515b36174de3030f89d63d643713d6def4d0d6a7ab885be8865524cc1ff5',
  "assets/pool-center-icon-192.svg":'7cbd4c5a5fc061fb572e4b6e284ced95310da3d8a46c538c5ba3717d2d8a86e9',
  "assets/pool-center-icon-512.svg":'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3',
  "assets/pool-center-icon.svg":'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3',
  "assets/pool-center-touch-180.png":'001c23c8fc3663cdd8dccc1757d9ee52509e07993af0599a70bf00a93460cb3a',
  "contest-rulings.js":'5422cd96a48333f4eceaaf0d6b300b30f0a09d24b34de42a619e20e8fc401a77',
  "entry-marks.js":'31f1011c8badf19fac12937ed0bdb40ba7e0f8dd80b6f995d51f9863a67779d7',
  "field-board.css":'991fbb6651f71e2a0954305c947f7cd28b05516c50854e2d094401a46626fc6f',
  "field-board.js":'63638e6b0d5372c61abcbb4dc45d27bd0122397f5f85a6004769f34e06a0d2dc',
  "field-race.js":'782feffb053a7f13c2cd8a5e324426dc5289358c568e12fb6cf9dc1678fc35a5',
  "field-track.js":'ac66eb971b648bf9ed3523de335dc71d6797ab9c7a9219065c624614519e9b08',
  "home-dashboard.css":'519d32d97f59c820dbc3141b9e81532ab47f66cc725f609beae1b6d716291355',
  "home-dashboard.js":'ddc72a5418bb505edf4c8decc3efdad17d0f6baa5214fb25563b2c945de71ffd',
  "index.html":'640fdd854f25cd03149ff99e69ec3eb190c4edb584a6a5f571bc86ec69fad0dc',
  "insights.js":'2a7db76784892f7d853884e72ce0a60b025cfd8d3c0415ce70b7d19895537b1f',
  "manifest.webmanifest":'4cfa010d6e1fd51a8df1dca7b000fd3769b01ecb8bf0619a16cab95796e795f1',
  "migrations/001-survivor-weeks.sql":'9a143b13e9e0f3ff0b5c06c1c9e813625f0500822b202a39565d7a585cbd348d',
  "migrations/002-contest-rulings.sql":'483a9fc624ac8b92ce908a861cefd7dec89f9fb5dc67e171b49611b749644da4',
  "migrations/003-pool-center-2026-contests.sql":'e97eb58f8b4594ac2f8220bca5df874d13278d21291d953781d4c12fcda9faae',
  "migrations/004-incident-ruling-writes.sql":'e6f768e1122154c631ce7625d5f6fd92d8a981a21983aeea2b10dd08bd8061f2',
  "migrations/005-absent-game-adjudication.sql":'7f7174ce869e63c5bd288cdfe22c2907c5ae40603bc25064e30475d0401d91d7',
  "migrations/006-pool-alerts-rollback.sql":'998a4788b460e89eae5b2ab5bbcf8672a5c6670fd4fa05543e70b752ec11ed4e',
  "migrations/006-pool-alerts.sql":'ab61a25d114df74bdf30b44f67161c7e1ecd5c7744fd3bebc01d49cf4c2754de',
  "migrations/007-pool-alerts-device-checks-rollback.sql":'e7734caf237043f04ddaaa74d4661af30fcf33c05b772624be398ac89d3494c2',
  "migrations/007-pool-alerts-device-checks.sql":'cab6ad705e99966b232de6c4e83e2b4a88ddf510d6e5dc4460d6972886568771',
  "migrations/20261108_full_field_publish_guard.sql":'4cf8334b103b134d65769341c16fafcc8f04f2d0e3e8bcf700bfd9b1a63fdb21',
  "ops/BRANCH_REVIEW_2026-11-06.md":'d601942650e47347f19b1886b58d88edee33dedc79a8ba6a4281f86f192987e9',
  "ops/cloud-smoke.mjs":'c234a05b6517d0be5420b04b225a9d92fe2938b0de0aad3597c149dcb3ffd52a',
  "ops/pool-alerts-monitor.mjs":'5c376e4c91e96181fdc71567787277c6160258f4032be1802e4a03cf17c512ed',
  "picks-mobile.css":'870d2fb477ac88ec6054763c3424f2d31955205ecddf53cbe34114f8836cc255',
  "picks-mobile.js":'89b91201a12df995ff6ffd5b93f4dfc3c2dbd2d40cc1495525dc605187d10bc3',
  "pool-alerts.css":'a94ee53214197e508d7f4a4228b45974d8117a29a941ab26e5949dd08a7be91c',
  "pool-alerts.mjs":'3250eabb688686b049d0c83d10cc540addd7922a9ae10e2b50752f5e99ce281e',
  "pool-center.css":'519f4bdcf4089bbdf6059cafa7de1c29e011268f6702b5e95c2fec2535ede82a',
  "public-math.js":'9603a2703316bde8f223ff9e58389110b8851f6f95b588cd87254fab0c12c694',
  "push-client.mjs":'2b2cc20884087d39f57978392aef9fd7f7e315629dbac4e0ed1682df7478f497',
  "push/.gitignore":'790e3169bc19b046fe55ba1da6d13b976c28363c8c00462a2195fe5faf260910',
  "push/ACCEPTANCE.md":'18a024aa88294c735ff9444d5be1db4a7f58eb58f91263336967d4561b7c07c4',
  "push/AUDIT-2026-11-26.md":'bbc20126135dca4aaa1e3c361f1db9528c25989d1e6c1ea44f9bff850bada6fe',
  "push/DEPLOY.md":'c056dd2c5a7dbe5db0d9ace8e9ad7231c507d41a6f9542016f07341f19b10ce0',
  "push/README.md":'12f4146f1ff352152e7d5dc5fd4f9c47e4749e9eadf7c01a18ca56c6e52d2295',
  "push/RUNBOOK.md":'fd009c42ffdfe2c827c21d6373d06941228b8a437a8313c18e6622ff9a080a72',
  "push/app.mjs":'c3a9e6c98c9732a32bd85e5f834d7bb033442faf3da5c16daa8bc4abf8cd690f',
  "push/auth.mjs":'146395349f3cb31a22afd6064aece84ae639e1016ce18d580cb26a5caa2c37dd',
  "push/bundle.mjs":'a7d2c0dddcb359f1b6d816b1c9b265e1d128702ff2ad81b13add7aac79a0d3e6',
  "push/config.mjs":'01748c753d2a5dc93c631536b7bf189acd58575d15424d28d956d8ec758d6a72',
  "push/core.mjs":'639db2d48fa05a828679fcba94d26c3e913ae50feb4a87eff7378a0f35324a6e',
  "push/cycle.mjs":'4a439a34e5b16a431b6fcaf044419212d761e2fea3077a5ae9179de3deab7e51',
  "push/fingerprint.sql":'a0e4a7211ab6b450aa25bcfce683b818fb971cb76517b551cf4331cc7e5c0418',
  "push/index.mjs":'02601f57d1c34276835f6f79555b93699a29f65cabc44a774454fe5576a9f7be',
  "push/integration.spec.mjs":'97a8aca46167a7ad807a9372064c4c4758f47732c254b95c0eba2d4db3ac0d29',
  "push/main.mjs":'6cf08be7f748a4538657fbf925f938b11a6bba616857fe270a6c445484c8ad76',
  "push/ops.mjs":'0c9ea3babbdd7ac91634133a36fcdbb1668d159fed60d6180e5fd4e3920db6a7',
  "push/package-lock.json":'8f7f62285718a12ffedec54a8399caeffedd0d9cec39ea1eedff5c17be764134',
  "push/package.json":'77a7f8d15228acb24f4bf16275f6ee54c76e8b7c25caa7ee37dad6f573d7ceeb',
  "push/public-read.mjs":'34fdb95297e34387469dc3284fe52b999a099a6ae91360da0bec5d48130c7ae4',
  "push/release-lib.mjs":'79cf9001f07f8702627c4a9ee82b1f7121d80fc48de00aef9f365cd70de8a8ff',
  "push/release-manifest.json":'2b5ddc804e60d8734463ab7453ed40de0ebe6325497d065eaa2bda2265d2777e',
  "push/release-targets.mjs":'680f78a9b4658ff0de75c5d9d2ab55166797307e329b8c9ab750978f0ec97bf9',
  "push/release.mjs":'8f7ea35ed305531466991c84bd8c24fe0b619ad57539d7bf879a9dc96f405fb1',
  "push/release.spec.mjs":'15af023f4dd56321aaac02e75b1e4c5d40494c7c7d4acd9245e5f026ea2c0864',
  "push/store.mjs":'3f50ec029f40ad08caa0f90e81fa35fc09f851c078bf6b6e0581a32180323b5b',
  "push/test-integration.sh":'285642d98d017add513ebcaaa6e97168c8dca4c077abdbd2b2a850599934b0af',
  "push/tools/render-icons.mjs":'e4e5aa46b573df83405f575f2494f098f296a7aa1646cb5b73473a81e2e74501',
  "push/webpush.mjs":'62650ffd8776857db931977a4516d929d5c6fae7fefa4bec9fad6b3a5f314a62',
  "pwa.js":'febf3af70464731d65d56beb3a88ee5f8587808eeebf52f97b06211d47bb34da',
  "results-card.js":'946dafce2207516d30d27a2fc1ac233fbc576155a1c5765e0e6535980af90d90',
  "score-channel.js":'22098dea73b98c9f623513c390a96dad042468a6cedb74d4409316a99afc6002',
  "score-feed-proxy.js":'b13635d4706099c67272b8ae739e9a363b21342bb2a87af1581847dc936747b7',
  "score-proxy/index.mjs":'bbd8a4c8d51c05f76a3b4e230b8211ca5d081dc2058411939d3b53b1c274f4ff',
  "season-record.css":'b68dafa0ac5193a653dc1babff1dd9fcb33f083d64f38adf1474cc6fbe91d0f6',
  "season-record.js":'171a586b4445739109637725ed9a3841d75031fe93a7787257c8a027d51d878c',
  "service-worker.js":'42f01ff3ceb81efbf8a29f0fccb7babb3a2c4c5a277a69e54c26c5c6d217266b',
  "share-card.js":'e5653e8837ed9ab0df03d64d56c5390817913c89ba6e1ea531f1f87f5fb4ae83',
  "share-render.js":'1b4e10f6ce21a9397b3fac453d48e1cc7dbd89f40a46223fcb02efb994ba3920',
  "share-ui.js":'06094288f958f69019f1d984a0ed0cae5777004f4cd574cc1d499ace6bc903e8',
  "share.css":'f045228d2e6bb703257b2267ce61207155c8dd305adbc8fe9642a14d5de5b5ea',
  "slate.css":'58f87ea913d974f98f9bab54c1c3d74bd608f723b47fe491128d96016937abdb',
  "sql-tests/backup-compat.sh":'0aedfda51fdfe3b4b7241f33fcb8511358ec8659a542d95f47cab3e6fa53d918',
  "sql-tests/backup-restore-prereqs.sql":'b8bdedc61ac82938ce8a1f6610e023d5e557f81e416697ecd18399ffadb807f2',
  "sql-tests/behavior.sql":'7cba4f659d024b08f57a27a8f2caad4e179b27b26f48d3d404362ece7ab7d8ac',
  "sql-tests/device-checks.sql":'317889bc756d845a3ab5ea83473e3ba84be2eb9179846722241f9e4dfa887b39',
  "sql-tests/fixtures.sql":'28cae6d462e85b62fd1b5b887703ff48c533b30b0888b816496cda3570c5e4fb',
  "sql-tests/full-field-guard.sql":'2c2391027d81272a084f50fde8f30491d72e55b9b3317eb8648ca2f5851a993f',
  "sql-tests/neon-shape.sql":'a15f057e0dda3bf12379ae639237981602b361285d946c4ee1f27862efc15372',
  "sql-tests/pool-alerts.sql":'dc2438e5bc667586a50325ead19a116bcd082e75fa5ad5d86ffe8598ece3ce65',
  "sql-tests/races.sh":'24789390dfdf0c2d6b4a588f679d0552778713d11fe205b8ac073ee58ca0f4f1',
  "sql-tests/run.sh":'d815e5fbdf4396e09bcfd59a447edc0942c17bb3341c0a0c780207fca0551f86',
  "style.css":'83cce4ed122a251791d3f272b9cf5bed94c849dac9a0ad74d39bef784dcdf815',
  "survivor-app.js":'be0a2f03ecf92fc419b0d5ec77f63ef372d5e7598d74d5f666dc06a379f38d06',
  "survivor-math.js":'3aebca4ad08412658e7d0fc4b9f0207d829e2b9f718579f556594e13373b634f',
  "survivor.css":'ec104e2e22394460c9a0ee473e84d47d87eb5e72eb7cf1f67135f626978b4938',
  "swing-board.js":'90f1c510f01bfabee7c40df81e168421d62f8a2512384a3e3180f72737bebcfc',
  "swing-card.js":'8bcafe252ab5e30f40810995c747815700202e324db1063b2788363f4dad0555',
  "theme.js":'69c72a5aca58efa1ab8c3d6d9df5e7905041815aaa4a3c9244b32c62a389b648',
  "vercel.json":'ccab454e6568cd36515992b05c9b1e7a4c8120197bfe0d36d2aa7fd558a01b94',
  "week-date-range.js":'ca09d4b95ab74ed8be7f75b4e11b9e002bc8a961d77931370735e3c9c486cf41',
  "week-selector.css":'f9acb1e880a3e3e0cfd5a96a69a028c902109e76679ed8cc27a86060b7bb8bd9',
  "weekly-app.js":'66c886b8324923493d6ddb19d8172f320d41eec027f23a9e16ff33904b8c39f0',
  "weekly-field.js":'56fdf54bc007eddea45c193333081907cb9cfee33216274397096d662f7220a2',
  "weekly.css":'fe917b9123af034c887fc3290e052c07ba6d1a7ed72ff0e9286a6f53ea6a1f44'
};

const APP=String(new URL('./',import.meta.url));
const keptV47=path=>new URL(`./test-support/shell-v47/${path.replaceAll('/','__')}.txt`,import.meta.url);
// Shell v50 (the football field on Home) rewrites Home, Standings and the list of the four, so its files too cannot be had back
// by undoing a few edits: of a file it changed, the v49 bytes are kept the same way, in test-support/shell-v49, and every layer
// through v49 reads those. V49_SHA is every asset of the v49 shell, and the worker, as 992ca65 shipped them. To make a kept copy:
//   git show 992ca65:nfl-pool/<path> > nfl-pool/test-support/shell-v49/<path with / as __>.txt
const V49_SHA={
  "app-status.js":'8ca5118a3c0612c3640cc9bbc23aaf05a682ac2b445cc8cd44143053eb2ee802',
  "assets/fonts/league-gothic.woff2":'2190db40de7988ba883bfbd59c31f7d9a1fc5c5923e634d31b4aa3eba0bbf3e0',
  "assets/fonts/public-sans.woff2":'5ed4d31c988e73b258894244f209069ebe77dc7e564861954b21198b6de90d68',
  "assets/pool-alerts-badge-96.png":'e6544c443a6fcf90fa14c9c1a84e8aef1c51cb920f5c02f4f39edf43d0e6de20',
  "assets/pool-alerts-icon-192.png":'cb93515b36174de3030f89d63d643713d6def4d0d6a7ab885be8865524cc1ff5',
  "assets/pool-center-icon-192.svg":'7cbd4c5a5fc061fb572e4b6e284ced95310da3d8a46c538c5ba3717d2d8a86e9',
  "assets/pool-center-icon-512.svg":'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3',
  "assets/pool-center-icon.svg":'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3',
  "assets/pool-center-touch-180.png":'001c23c8fc3663cdd8dccc1757d9ee52509e07993af0599a70bf00a93460cb3a',
  "contest-rulings.js":'5422cd96a48333f4eceaaf0d6b300b30f0a09d24b34de42a619e20e8fc401a77',
  "entry-marks.js":'31f1011c8badf19fac12937ed0bdb40ba7e0f8dd80b6f995d51f9863a67779d7',
  "field-board.css":'ba927e74dd376dfda37a1f68686dd2c9cb355349ddfd6f26cc671f83e77312ef',
  "field-board.js":'8d8c4437b4d428b21d344c3c19fbce864be11067f78bf0b31e67ab059652a7bd',
  "field-race.js":'782feffb053a7f13c2cd8a5e324426dc5289358c568e12fb6cf9dc1678fc35a5',
  "field-track.js":'2822fcbd857c76ecb0cf5e4e4b261646431a7cbb6333c7610ed1c013ea8049e2',
  "home-dashboard.js":'be95a99bf1599424a3e84e957a1166a67337b1079f405bd1e02acdd886adfdc7',
  "index.html":'78d2faf63e54e954b1bbacbe378e9afa0ef6a3a75fa888d9abefb1dbb50a968f',
  "insights.js":'f8d872c26b5568ff63be86a42844ef275623f8ca0997a1d03464eed6f03edd34',
  "manifest.webmanifest":'4cfa010d6e1fd51a8df1dca7b000fd3769b01ecb8bf0619a16cab95796e795f1',
  "motion.js":'0721fe394501b7643d0a14aa78868cb442397876a2598d335c55a9d6e2c25b3a',
  "parts.js":'6fcabf1c5059c5e8d8399fdfec3057e5e7e8be52c8c41862a981f93383d449b0',
  "pool-alerts.mjs":'c4622abed14750aa1787b5751573f16b082b3918a588a0b62e1f26b5c32c749a',
  "pool-center.css":'3d03b25d60f9030abaa80524cc4d4ca9fcb99477396a3ff195349ff6d2ecf67e',
  "public-math.js":'9603a2703316bde8f223ff9e58389110b8851f6f95b588cd87254fab0c12c694',
  "push-client.mjs":'28cb79dfadc5b05e0966dd38c742884ac28ccacf2d62550ce6c8163e62fc813d',
  "pwa.js":'febf3af70464731d65d56beb3a88ee5f8587808eeebf52f97b06211d47bb34da',
  "results-card.js":'946dafce2207516d30d27a2fc1ac233fbc576155a1c5765e0e6535980af90d90',
  "scene.js":'90fcab73850506923804f8c556826ace2cf73889d32c40382412d8d796cc5416',
  "score-channel.js":'22098dea73b98c9f623513c390a96dad042468a6cedb74d4409316a99afc6002',
  "score-feed-proxy.js":'b13635d4706099c67272b8ae739e9a363b21342bb2a87af1581847dc936747b7',
  "screen-games.js":'11138c09f9d09452f4059d4ee09914666c41c78d04384c7a3c158d71250806d9',
  "screen-home.js":'585c7c384c09833624126b33c229747ba68a1ba25dc3ca321bfaa2462e8eb087',
  "screen-how.js":'773da9c33c6bff28a8f6537b3febc574e7cd2e61b0b4bfc6dfa7adaf7af4d1ad',
  "screen-info.js":'bb97469abad1077194e4fb7b4531a0c1f68685076d6cc9523b2c60d5271759c3',
  "screen-more.js":'34e5875c1ddf4b53b04d362f812dc690221f607724bc804e810af6643c676fa4',
  "screen-picks.js":'1d589de7ae012d4e79007ab24b88baf77a7274ed60c0603ecbb2c22ddb45503f',
  "screen-season.js":'ded051169745e6301ce7efcfcc810788e17c37eef498bda9d38357276adb8595',
  "screen-standings.js":'8f43e1f0b66e5f91c07dc6ea1f00b0d59b01eaaa2b722f4f9355fa13289a9edd',
  "screen-whatif.js":'3b46f2e58fe253b39602040f6c52da612656e6e20179567921625d21dd45466b',
  "screens.css":'077ff92fc2636b6e3647ff69feecaa36266e9856b018ed540662faab06328b78',
  "season-record.js":'dbe61de1af788ff6ec7f673c722436b7583690cd61c60a55c295b2667bad2701',
  "service-worker.js":'f176a3566472c1d6844a92496633f9baec08fe97285f5c38400de3f095f99d47',
  "share-card.js":'e5653e8837ed9ab0df03d64d56c5390817913c89ba6e1ea531f1f87f5fb4ae83',
  "share-render.js":'1b4e10f6ce21a9397b3fac453d48e1cc7dbd89f40a46223fcb02efb994ba3920',
  "share-ui.js":'06094288f958f69019f1d984a0ed0cae5777004f4cd574cc1d499ace6bc903e8',
  "share.css":'f02da1ae2f4651b663d605840e7197ab34550915970b541826feb7eccf0fc7a6',
  "shell.js":'ba6fd1138eb89bc256bd6873ff2a5407b487e7b415c1c3297b7ed47d45c0036e',
  "slate.css":'58f87ea913d974f98f9bab54c1c3d74bd608f723b47fe491128d96016937abdb',
  "style.css":'83cce4ed122a251791d3f272b9cf5bed94c849dac9a0ad74d39bef784dcdf815',
  "survivor-app.js":'05392b7012d39041febd3d1d8892a6b5e08725236878da0700f3786ee485aba5',
  "survivor-math.js":'3aebca4ad08412658e7d0fc4b9f0207d829e2b9f718579f556594e13373b634f',
  "swing-card.js":'8bcafe252ab5e30f40810995c747815700202e324db1063b2788363f4dad0555',
  "theme.js":'69c72a5aca58efa1ab8c3d6d9df5e7905041815aaa4a3c9244b32c62a389b648',
  "week-date-range.js":'2740000329a6a4792cf819b3b8dcdb6f935e2ab66d35a2554e2299a7fb5e4234',
  "weekly-app.js":'c13b77a57dfcf672cb537cd59eed0bc7db2cb85e0eb0d2d87362695de253b99a',
  "weekly-field.js":'c1f48b5dd8a65dbfcdc0a91ecc2b2d0f4e389c32cce780a88585e60a227990b1'
};
const keptV49=path=>new URL(`./test-support/shell-v49/${path.replaceAll('/','__')}.txt`,import.meta.url);
function v49Bytes(path){
  const kept=keptV49(path),bytes=realReadFileSync(existsSync(kept)?kept:new URL(`./${path}`,import.meta.url));
  if(path in V49_SHA)assert.equal(createHash('sha256').update(bytes).digest('hex'),V49_SHA[path],`${path}: the layers through v49 read what 992ca65 shipped. This release changed the file, so keep its v49 bytes: git show 992ca65:nfl-pool/${path} > nfl-pool/test-support/shell-v49/${path.replaceAll('/','__')}.txt`);
  return bytes;
}
function shippedReadFileSync(url,encoding){
  const href=String(url),path=href.startsWith(APP)?href.slice(APP.length):null;
  if(path===null||!(path in V47_SHA))return realReadFileSync(url,encoding);
  const kept=keptV47(path),bytes=existsSync(kept)?realReadFileSync(kept):v49Bytes(path);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),V47_SHA[path],`${path}: the layers through v47 read what f7c6a97 shipped. This release changed the file, so keep its v47 bytes: git show f7c6a97:nfl-pool/${path} > nfl-pool/test-support/shell-v47/${path.replaceAll('/','__')}.txt`);
  return encoding?bytes.toString(encoding):bytes;
}

// Gameday Edition (shell v44) layer. This release restyles the whole page and rewrites the Home panel, the dashboard module
// and the share dialog, so the five shell files it changes are not small edits of their v43 selves. Every older layer below
// therefore reads those five files from exact copies of the v43 bytes (main 1a2523f) kept in test-support/shell-v43, each
// pinned here by its SHA-256, and every other file from disk as before. The v43, v42, v41 and v40 assertions keep testing
// their own historical bytes and behavior; the current v44 bytes are tested at the end, read as shipped.
//
// Gameday accuracy (shell v45) layer. This release corrected how a game and a week are said (the Pick Board, Home, the
// cards), so its ten changed files are no longer the v44 bytes. Every layer through v44 therefore reads the v44 bytes of
// those files: picks-mobile.js and home-dashboard.js from exact copies in test-support/shell-v44, index.html,
// service-worker.js, share-ui.js and results-card.js rebuilt by undoing exactly the v45 edits (V45_UNDO), each checked against its
// SHA-256 at d08354d (V44_SHA, which also lists every other file the v44 shell cached, so the v45 layer can tell, for
// each, whether its bytes changed). The current v45 bytes are tested at the very end, read as shipped.
const V43_BASELINE={
  'index.html':'e1e400fc1ea310b679b9f459f8fc4e1bae7caabff61dd33fd7e9bdd16f73ad27',
  'service-worker.js':'f5c3bcc4c9e607d2dfb2e36ac5d087bef093ad665bf51570cbd23fa5ce07b301',
  'weekly-app.js':'fbbed0990b3cad7372276c7d39925680ed032dc5ba72f85f9b06773668f1d12f',
  'home-dashboard.js':'899f94e95f581fdc99b92204d9b558222ea6399f813b5635743c131a9f565470',
  'share-ui.js':'165d59808ec09fa1e114f67dbbf956ff2c608bbd25539a576a92c12c2faec1ca'
};
const V44_SHA={
  'style.css':'83cce4ed122a251791d3f272b9cf5bed94c849dac9a0ad74d39bef784dcdf815',
  'slate.css':'58f87ea913d974f98f9bab54c1c3d74bd608f723b47fe491128d96016937abdb',
  'weekly.css':'fe917b9123af034c887fc3290e052c07ba6d1a7ed72ff0e9286a6f53ea6a1f44',
  'weekly-app.js':'3d47d046c12fc109b873f7fe38ae65fdff7dbfc0c708a3861e476fcf245e5304',
  'public-math.js':'9603a2703316bde8f223ff9e58389110b8851f6f95b588cd87254fab0c12c694',
  'survivor.css':'ec104e2e22394460c9a0ee473e84d47d87eb5e72eb7cf1f67135f626978b4938',
  'survivor-app.js':'be0a2f03ecf92fc419b0d5ec77f63ef372d5e7598d74d5f666dc06a379f38d06',
  'survivor-math.js':'3aebca4ad08412658e7d0fc4b9f0207d829e2b9f718579f556594e13373b634f',
  'contest-rulings.js':'5422cd96a48333f4eceaaf0d6b300b30f0a09d24b34de42a619e20e8fc401a77',
  'score-feed-proxy.js':'b13635d4706099c67272b8ae739e9a363b21342bb2a87af1581847dc936747b7',
  'pool-alerts.mjs':'3250eabb688686b049d0c83d10cc540addd7922a9ae10e2b50752f5e99ce281e',
  'push-client.mjs':'2b2cc20884087d39f57978392aef9fd7f7e315629dbac4e0ed1682df7478f497',
  'pool-alerts.css':'a94ee53214197e508d7f4a4228b45974d8117a29a941ab26e5949dd08a7be91c',
  'pwa.js':'febf3af70464731d65d56beb3a88ee5f8587808eeebf52f97b06211d47bb34da',
  'share-card.js':'e5653e8837ed9ab0df03d64d56c5390817913c89ba6e1ea531f1f87f5fb4ae83',
  'swing-card.js':'8bcafe252ab5e30f40810995c747815700202e324db1063b2788363f4dad0555',
  'share-ui.js':'fabd21ac7bad4814d6999887374cd64b9842bee9da1b2dd2d669c676774960ee',
  'share-render.js':'bf503b31fcdae64d346849a6a94863a9b413df38380b6cef255bdcc40f62e66a',
  'results-card.js':'abe43d2f388e38085b91b678ab100f01730fbc009a57ccb34a52b32c5d8c219b',
  'share.css':'f045228d2e6bb703257b2267ce61207155c8dd305adbc8fe9642a14d5de5b5ea',
  'home-dashboard.js':'6f9010dcf5749ad7521a06cc64539f7fb9a965e9417d12a55e16ef5c198c38d0',
  'home-dashboard.css':'519d32d97f59c820dbc3141b9e81532ab47f66cc725f609beae1b6d716291355',
  'picks-mobile.js':'557223c6d920e4652b96da512198ed16e210b6c7bb758ac886159ca5b2269960',
  'picks-mobile.css':'870d2fb477ac88ec6054763c3424f2d31955205ecddf53cbe34114f8836cc255',
  'season-record.js':'171a586b4445739109637725ed9a3841d75031fe93a7787257c8a027d51d878c',
  'season-record.css':'b68dafa0ac5193a653dc1babff1dd9fcb33f083d64f38adf1474cc6fbe91d0f6',
  'week-date-range.js':'ca09d4b95ab74ed8be7f75b4e11b9e002bc8a961d77931370735e3c9c486cf41',
  'week-selector.css':'f9acb1e880a3e3e0cfd5a96a69a028c902109e76679ed8cc27a86060b7bb8bd9',
  'pool-center.css':'67da61cf85f762d02f5345d53e37ee59fb667e977491db5314a7f8b694d50599',
  'theme.js':'69c72a5aca58efa1ab8c3d6d9df5e7905041815aaa4a3c9244b32c62a389b648',
  'app-status.js':'e72b7fe0d9fe2375bc49d3c2f44a93616da3d3764861431bf39703723bec0a58',
  'insights.js':'2a7db76784892f7d853884e72ce0a60b025cfd8d3c0415ce70b7d19895537b1f',
  'swing-board.js':'677c0c3f977e5a5b06dd4aa2a5a6169ceebbe54b763a1a26cfb21e5adec57242',
  'entry-marks.js':'31f1011c8badf19fac12937ed0bdb40ba7e0f8dd80b6f995d51f9863a67779d7',
  'manifest.webmanifest':'b6508c471231b597c8296084d4749d9004fe07cb33247a2e52e57775c35d53cf',
  'assets/pool-center-icon.svg':'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3',
  'assets/pool-center-icon-192.svg':'7cbd4c5a5fc061fb572e4b6e284ced95310da3d8a46c538c5ba3717d2d8a86e9',
  'assets/pool-center-icon-512.svg':'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3',
  'assets/pool-alerts-icon-192.png':'cb93515b36174de3030f89d63d643713d6def4d0d6a7ab885be8865524cc1ff5',
  'assets/pool-alerts-badge-96.png':'e6544c443a6fcf90fa14c9c1a84e8aef1c51cb920f5c02f4f39edf43d0e6de20',
  'assets/pool-center-touch-180.png':'001c23c8fc3663cdd8dccc1757d9ee52509e07993af0599a70bf00a93460cb3a',
  'assets/fonts/league-gothic.woff2':'2190db40de7988ba883bfbd59c31f7d9a1fc5c5923e634d31b4aa3eba0bbf3e0',
  'assets/fonts/public-sans.woff2':'5ed4d31c988e73b258894244f209069ebe77dc7e564861954b21198b6de90d68',
  'assets/fonts/gelasio-italic.woff2':'0a06efba3949d19ad4cb02d20d1d28f970fcd881183a927bffeb59f154aa1d04',
  'index.html':'ebb461da7f0dfb7307d1ce91877c9b2ff7d76b4ebdc82b54469a8853f0b1e83b',
  'service-worker.js':'d122c8ebf90bb6d961984cb7b5b3c1bd646d40de1a0a88ef7200f867ab2e9b4d'
};
// The two v44 files kept as copies (pinned by V44_SHA): the layers before v45 read these, never the current files.
const V44_KEPT=['picks-mobile.js','home-dashboard.js'];
function keptV44(name,encoding){
  const bytes=shippedReadFileSync(new URL(`./test-support/shell-v44/${name}.txt`,import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),V44_SHA[name],`${name}: the kept v44 copy is byte for byte what d08354d shipped`);
  return encoding?bytes.toString(encoding):bytes;
}
function currentDiskReadFileSync(url,encoding){
  const name=Object.keys(V43_BASELINE).find(file=>String(url)===String(new URL(`./${file}`,import.meta.url)));
  if(!name){
    // A file the v45 release changed and the v43 baseline does not hold is read as it was at v44 (picks-mobile.js).
    const kept=V44_KEPT.find(file=>String(url)===String(new URL(`./${file}`,import.meta.url)));
    if(String(url)===String(new URL('./manifest.webmanifest',import.meta.url)))return v44Bytes('manifest.webmanifest',encoding);
    return kept?keptV44(kept,encoding):shippedReadFileSync(url,encoding);
  }
  const bytes=shippedReadFileSync(new URL(`./test-support/shell-v43/${name}.txt`,import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),V43_BASELINE[name],`${name}: the kept v43 copy is byte for byte what main 1a2523f shipped`);
  return encoding?bytes.toString(encoding):bytes;
}

// Pool Alerts v2 (shell v43) layer. Every older layer below reads through actualDiskReadFileSync, which now returns the
// exact v42 bytes: it undoes ONLY this layer's additions (asset versions, the stylesheet and touch-icon links, the new
// precached assets, the cache generation) and puts back the v42 push block verbatim, so the v42, v41 and v40
// assertions keep testing their own historical bytes and behavior. The current v43 bytes are tested at the end.
const V43_INDEX_EDITS=[
  ['<script type="module" src="pool-alerts.mjs?v=2"></script>\n','<script type="module" src="pool-alerts.mjs?v=1"></script>\n'],
  ['<script type="module" src="push-client.mjs?v=2"></script>\n','<script type="module" src="push-client.mjs?v=1"></script>\n'],
  ['<link rel="stylesheet" href="pool-alerts.css?v=1">\n',''],
  ['<link rel="apple-touch-icon" href="assets/pool-center-touch-180.png">\n','']
];
const V43_WORKER_EDITS=[
  ["const CACHE='pool-center-shell-v43';","const CACHE='pool-center-shell-v42';"],
  ["  './pool-alerts.mjs?v=2',\n  './push-client.mjs?v=2',\n  './pool-alerts.css?v=1',\n","  './pool-alerts.mjs?v=1',\n  './push-client.mjs?v=1',\n"],
  ["  './assets/pool-center-icon-512.svg',\n  './assets/pool-alerts-icon-192.png',\n  './assets/pool-alerts-badge-96.png',\n  './assets/pool-center-touch-180.png'\n];","  './assets/pool-center-icon-512.svg'\n];"]
];
const V42_PUSH_BLOCK="\n// BEGIN POOL ALERTS PUSH\nfunction pushIdentity(p){\n  return p&&Number.isInteger(p.season)&&p.season>=2000&&p.season<=2100&&Number.isInteger(p.week)&&p.week>=1&&p.week<=18&&Number.isSafeInteger(p.revision)&&p.revision>=1&&['release','correction'].includes(p.kind);\n}\nself.addEventListener('push',event=>{\n  let p;try{p=event.data?.json()}catch{return}\n  if(!pushIdentity(p))return;\n  const title='Week '+p.week+(p.kind==='correction'?' picks updated':' official picks are live!');\n  event.waitUntil(self.registration.showNotification(title,{\n    body:p.kind==='correction'?'A new official revision is available. Tap to view.':'The official picks have been released. Tap to view.',\n    tag:'pool-alerts-'+p.season+'-'+p.week+'-'+p.revision,\n    icon:'/nfl-pool/assets/pool-center-icon-192.svg',\n    data:{season:p.season,week:p.week,revision:p.revision,kind:p.kind}\n  }));\n});\nself.addEventListener('notificationclick',event=>{\n  event.notification.close();\n  const p=event.notification.data;\n  if(!pushIdentity(p))return;\n  const target=new URL('/nfl-pool/',self.location.origin);\n  target.searchParams.set('view','picks');target.searchParams.set('season',String(p.season));target.searchParams.set('week',String(p.week));\n  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async clients=>{\n    const existing=clients.find(c=>c.url===target.href);\n    if(existing)return existing.focus();\n    return self.clients.openWindow(target.href);\n  }));\n});\n// END POOL ALERTS PUSH\n";
function replaceOnce(text,[from,to]){
  assert.equal(text.split(from).length,2,`exactly one v43 edit: ${from.slice(0,60)}`);
  return text.replace(from,()=>to);
}
// The lines v47 adds to the worker's install handler, as shipped.
const PAGE_LOADS="  // Chromium can start a page load before this worker runs (ServiceWorkerAutoPreload) and hand it that answer, taken from the\n  // HTTP cache, whatever cache mode the fetch below names. A page from before a deploy could then be stored in this shell.\n  // Routing page loads to the fetch handler is the documented way out of that; a browser without the API needs nothing.\n  try{event.addRoutes?.({condition:{requestMode:'navigate'},source:'fetch-event'})?.catch?.(()=>{})}catch{}\n";
// Shell v47 (the reviewed integration of V2 with production main): the v47 text of each edit, then the v46 text it replaced.
// Applied before V46_UNDO and V45_UNDO, so the layers above keep reading the bytes they were written for.
const V47_UNDO={
  'index.html':[
    // Pick'em looks for scores every 10 s since V2, and the page says so. The race on Home stands where the field line stood (field-board.js draws it; insights.js is left as v44 shipped it).
   ['<span>Scores refresh every 10 sec</span>','<span>Scores refresh every 20 sec</span>'],['final results · 10 sec refresh</div>','final results · 20 sec refresh</div>'],
    ['<div class="race-home" id="homeRace" hidden></div>','<div class="field-line" data-field-line hidden></div>'],
    ['href="pool-center.css?v=3"','href="pool-center.css?v=2"'],['href="field-board.css?v=2"','href="field-board.css?v=1"'],
    ['src="pool-alerts.mjs?v=3"','src="pool-alerts.mjs?v=2"'],['src="weekly-field.js?v=2"','src="weekly-field.js?v=1"'],
    ['src="weekly-app.js?v=weekly-v31"','src="weekly-app.js?v=weekly-v30"'],['src="share-ui.js?v=6"','src="share-ui.js?v=5"'],
    ['src="home-dashboard.js?v=5"','src="home-dashboard.js?v=4"'],['src="app-status.js?v=3"','src="app-status.js?v=2"'],
    ['src="swing-board.js?v=2"','src="swing-board.js?v=1"']
  ],
  'service-worker.js':[
    // The race's drawing (field-track.js) joined the shell with the rest of V2, before its first release: v46 did not hold it.
    ["  './field-track.js?v=1',\n",''],
    ["const CACHE='pool-center-shell-v47';","const CACHE='pool-center-shell-v46';"],
    ["'./weekly-app.js?v=weekly-v31'","'./weekly-app.js?v=weekly-v30'"],["'./weekly-field.js?v=2'","'./weekly-field.js?v=1'"],
    ["'./field-race.js?v=2'","'./field-race.js?v=1'"],["'./field-board.js?v=2'","'./field-board.js?v=1'"],["'./field-board.css?v=2'","'./field-board.css?v=1'"],
    ["'./pool-alerts.mjs?v=3'","'./pool-alerts.mjs?v=2'"],["'./swing-card.js?v=2'","'./swing-card.js?v=1'"],["'./share-ui.js?v=6'","'./share-ui.js?v=5'"],
    ["'./share-render.js?v=3'","'./share-render.js?v=2'"],["'./results-card.js?v=3'","'./results-card.js?v=2'"],["'./home-dashboard.js?v=5'","'./home-dashboard.js?v=4'"],
    ["'./pool-center.css?v=3'","'./pool-center.css?v=2'"],["'./app-status.js?v=3'","'./app-status.js?v=2'"],["'./swing-board.js?v=2'","'./swing-board.js?v=1'"],
    [PAGE_LOADS,''],
    ["if(/\\.(?:css|m?js|svg|webmanifest)$/i","if(/\\.(?:css|js|svg|webmanifest)$/i"]
  ],
  'share-ui.js':[["'./share-render.js?v=3'","'./share-render.js?v=2'"],["'./results-card.js?v=3'","'./results-card.js?v=2'"],["'./swing-card.js?v=2'","'./swing-card.js?v=1'"]],
  'results-card.js':[["'./share-render.js?v=3'","'./share-render.js?v=2'"]],
  'swing-board.js':[["'./swing-card.js?v=2'","'./swing-card.js?v=1'"]]
};
// Production today: the SHA-256 of every file shell v43 caches, and of its worker, at main 5c464d4 (taken from that commit).
const PRODUCTION_SHA={
  'index.html':'e1e400fc1ea310b679b9f459f8fc4e1bae7caabff61dd33fd7e9bdd16f73ad27',
  'style.css':'83cce4ed122a251791d3f272b9cf5bed94c849dac9a0ad74d39bef784dcdf815',
  'slate.css':'58f87ea913d974f98f9bab54c1c3d74bd608f723b47fe491128d96016937abdb',
  'weekly.css':'fe917b9123af034c887fc3290e052c07ba6d1a7ed72ff0e9286a6f53ea6a1f44',
  'weekly-app.js':'fbbed0990b3cad7372276c7d39925680ed032dc5ba72f85f9b06773668f1d12f',
  'public-math.js':'9603a2703316bde8f223ff9e58389110b8851f6f95b588cd87254fab0c12c694',
  'survivor.css':'ec104e2e22394460c9a0ee473e84d47d87eb5e72eb7cf1f67135f626978b4938',
  'survivor-app.js':'be0a2f03ecf92fc419b0d5ec77f63ef372d5e7598d74d5f666dc06a379f38d06',
  'survivor-math.js':'3aebca4ad08412658e7d0fc4b9f0207d829e2b9f718579f556594e13373b634f',
  'contest-rulings.js':'5422cd96a48333f4eceaaf0d6b300b30f0a09d24b34de42a619e20e8fc401a77',
  'score-feed-proxy.js':'b13635d4706099c67272b8ae739e9a363b21342bb2a87af1581847dc936747b7',
  'pool-alerts.mjs':'ac7d81ee287bd91046be2500852aa2cc4e810966224e947c7a8217c5ad7678da',
  'push-client.mjs':'2b2cc20884087d39f57978392aef9fd7f7e315629dbac4e0ed1682df7478f497',
  'pool-alerts.css':'a94ee53214197e508d7f4a4228b45974d8117a29a941ab26e5949dd08a7be91c',
  'pwa.js':'febf3af70464731d65d56beb3a88ee5f8587808eeebf52f97b06211d47bb34da',
  'share-card.js':'e5653e8837ed9ab0df03d64d56c5390817913c89ba6e1ea531f1f87f5fb4ae83',
  'swing-card.js':'28c82875a78e41ba7e5d560d7807af062ec4aaa409dc3692f3f43040b6e6fb8b',
  'share-ui.js':'165d59808ec09fa1e114f67dbbf956ff2c608bbd25539a576a92c12c2faec1ca',
  'share.css':'f045228d2e6bb703257b2267ce61207155c8dd305adbc8fe9642a14d5de5b5ea',
  'home-dashboard.js':'899f94e95f581fdc99b92204d9b558222ea6399f813b5635743c131a9f565470',
  'home-dashboard.css':'519d32d97f59c820dbc3141b9e81532ab47f66cc725f609beae1b6d716291355',
  'picks-mobile.js':'557223c6d920e4652b96da512198ed16e210b6c7bb758ac886159ca5b2269960',
  'picks-mobile.css':'870d2fb477ac88ec6054763c3424f2d31955205ecddf53cbe34114f8836cc255',
  'season-record.js':'171a586b4445739109637725ed9a3841d75031fe93a7787257c8a027d51d878c',
  'season-record.css':'b68dafa0ac5193a653dc1babff1dd9fcb33f083d64f38adf1474cc6fbe91d0f6',
  'week-date-range.js':'ca09d4b95ab74ed8be7f75b4e11b9e002bc8a961d77931370735e3c9c486cf41',
  'week-selector.css':'f9acb1e880a3e3e0cfd5a96a69a028c902109e76679ed8cc27a86060b7bb8bd9',
  'manifest.webmanifest':'b6508c471231b597c8296084d4749d9004fe07cb33247a2e52e57775c35d53cf',
  'assets/pool-center-icon.svg':'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3',
  'assets/pool-center-icon-192.svg':'7cbd4c5a5fc061fb572e4b6e284ced95310da3d8a46c538c5ba3717d2d8a86e9',
  'assets/pool-center-icon-512.svg':'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3',
  'assets/pool-alerts-icon-192.png':'cb93515b36174de3030f89d63d643713d6def4d0d6a7ab885be8865524cc1ff5',
  'assets/pool-alerts-badge-96.png':'e6544c443a6fcf90fa14c9c1a84e8aef1c51cb920f5c02f4f39edf43d0e6de20',
  'assets/pool-center-touch-180.png':'001c23c8fc3663cdd8dccc1757d9ee52509e07993af0599a70bf00a93460cb3a',
  'service-worker.js':'f5c3bcc4c9e607d2dfb2e36ac5d087bef093ad665bf51570cbd23fa5ce07b301'
};
// The v45 release's edits to the four small files, each as [the v45 text, the v44 text]: undoing them gives the v44 bytes.
const V46_UNDO={
  "manifest.webmanifest": [
    [
      "  \"start_url\": \"/nfl-pool/\",\n",
      "  \"start_url\": \"/nfl-pool/?view=home\",\n"
    ]
  ],
  "index.html": [
    [
      "<link rel=\"stylesheet\" href=\"field-board.css?v=1\">\n",
      ""
    ],
    [
      "  <aside id=\"overallLead\" aria-label=\"Overall standings\" hidden></aside>\n",
      ""
    ],
    [
      "      <section id=\"overallField\" hidden><a class=\"sb-jump\" href=\"#stand-title\">Your Group, Field Report and Season Record ↓</a></section>\n",
      ""
    ],
    [
      "<p>This table shows only your four entries, ranked on final results against the entire published field. The full field above also counts games in progress. First-place outlooks pause when results cannot be verified.</p>",
      "<p>Only your four entries are shown; overall rank and first-place eligibility are calculated against the entire published field. Projections pause when results cannot be verified.</p>"
    ],
    [
      "<script type=\"module\" src=\"weekly-field.js?v=1\"></script>\n<script type=\"module\" src=\"weekly-app.js?v=weekly-v30\"></script>\n",
      "<script type=\"module\" src=\"weekly-app.js?v=weekly-v29\"></script>\n"
    ]
  ],
  "service-worker.js": [
    [
      "const CACHE='pool-center-shell-v46';\n",
      "const CACHE='pool-center-shell-v45';\n"
    ],
    [
      "  './weekly-app.js?v=weekly-v30',\n  './weekly-field.js?v=1',\n  './field-race.js?v=1',\n  './score-channel.js?v=1',\n  './field-board.js?v=1',\n  './field-board.css?v=1',\n",
      "  './weekly-app.js?v=weekly-v29',\n"
    ]
  ]
};
const V45_UNDO={
  'index.html':[
    ['<link rel="stylesheet" href="pool-center.css?v=2">','<link rel="stylesheet" href="pool-center.css?v=1">'],
    ['<span>Scores refresh every 20 sec</span>','<span>Live scores refresh every 20 sec</span>'],
    ['<span class="dash-title" id="dash-standings-title">Standings</span>','<span class="dash-title" id="dash-standings-title">Live Standings</span>'],
    ['<div class="meta">Scores · final results · 20 sec refresh</div>','<div class="meta">Live scores · final results · 20 sec refresh</div>'],
    ['<script type="module" src="weekly-app.js?v=weekly-v29"></script>','<script type="module" src="weekly-app.js?v=weekly-v28"></script>'],
    ['<script type="module" src="share-ui.js?v=5"></script>','<script type="module" src="share-ui.js?v=4"></script>'],
    ['<script type="module" src="home-dashboard.js?v=4"></script>','<script type="module" src="home-dashboard.js?v=3"></script>'],
    ['<script type="module" src="picks-mobile.js?v=6"></script>','<script type="module" src="picks-mobile.js?v=5"></script>'],
    ['<script type="module" src="app-status.js?v=2"></script>','<script type="module" src="app-status.js?v=1"></script>']
  ],
  'service-worker.js':[
    ["const CACHE='pool-center-shell-v45';","const CACHE='pool-center-shell-v44';"],
    ["  './weekly-app.js?v=weekly-v29',\n","  './weekly-app.js?v=weekly-v28',\n"],
    ["  './share-ui.js?v=5',\n  './share-render.js?v=2',\n  './results-card.js?v=2',\n","  './share-ui.js?v=4',\n  './share-render.js?v=1',\n  './results-card.js?v=1',\n"],
    ["  './home-dashboard.js?v=4',\n","  './home-dashboard.js?v=3',\n"],
    ["  './picks-mobile.js?v=6',\n","  './picks-mobile.js?v=5',\n"],
    ["  './pool-center.css?v=2',\n","  './pool-center.css?v=1',\n"],
    ["  './app-status.js?v=2',\n","  './app-status.js?v=1',\n"]
  ],
  'share-ui.js':[
    ["import {buildResultsCard} from './results-card.js?v=2';","import {buildResultsCard} from './results-card.js?v=1';"],
    ["isFormat,isLook,asShared} from './share-render.js?v=2';","isFormat,isLook,asShared} from './share-render.js?v=1';"]
  ],
  'results-card.js':[
    ["// rule of its own: a result is shared only once the week is FINAL with nothing qualifying it. A week that has not started,\n// is in progress, delayed, on hold, stale or under review has standings, not results, and the refusal says so in the words\n// the page uses for the week (share-render.js weekStatus). No DOM, no network, no scoring: every name, record and rank is\n// the standings card's.",
     "// rule of its own: a result is shared only once the week is FINAL with nothing qualifying it. A week that is still live,\n// delayed, on hold, stale or under review has standings, not results, and the refusal says so. No DOM, no network, no\n// scoring: every name, record and rank is the standings card's."],
    ["import {weekStatus} from './share-render.js?v=2';\n",""],
    ["${[weekStatus(base.status,snapshot.games).label,...base.status.flags].join(' · ')}","${[base.status.label,...base.status.flags].join(' · ')}"]
  ]
};
function undoOnce(text,[from,to]){
  assert.equal(text.split(from).length,2,`exactly one v45 edit: ${from.slice(0,60)}`);
  return text.replace(from,()=>to);
}
// The v44 bytes of a file: a kept copy, or the current file with exactly the v45 edits undone, each checked against the SHA-256
// of the file at d08354d. Any other file is what v44 shipped, so it is read from disk.
function v44Bytes(path,encoding){
  let bytes;
  if(V44_KEPT.includes(path))bytes=keptV44(path);
  else if(V45_UNDO[path]||V46_UNDO[path]||V47_UNDO[path]){
    bytes=Buffer.from([...(V47_UNDO[path]||[]),...(V46_UNDO[path]||[]),...(V45_UNDO[path]||[])].reduce(undoOnce,shippedReadFileSync(new URL(`./${path}`,import.meta.url),'utf8')));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),V44_SHA[path],`${path}: undoing exactly the v47, v46 and v45 edits gives byte for byte what d08354d shipped`);
  }else bytes=shippedReadFileSync(new URL(`./${path}`,import.meta.url));
  return encoding?bytes.toString(encoding):bytes;
}
function actualDiskReadFileSync(url,encoding){
  const bytes=currentDiskReadFileSync(url),path=String(url);
  let text;
  if(path===String(new URL('./index.html',import.meta.url)))text=V43_INDEX_EDITS.reduce(replaceOnce,bytes.toString('utf8'));
  else if(path===String(new URL('./service-worker.js',import.meta.url))){
    const edited=V43_WORKER_EDITS.reduce(replaceOnce,bytes.toString('utf8'));
    const start=edited.indexOf('\n// BEGIN POOL ALERTS PUSH\n');
    assert(start>0&&edited.endsWith('// END POOL ALERTS PUSH\n'),'v43 push block is the end of the worker');
    text=edited.slice(0,start)+V42_PUSH_BLOCK;
  }else return encoding?bytes.toString(encoding):bytes;
  return encoding?Buffer.from(text).toString(encoding):Buffer.from(text);
}

// Preserve the independently tested v41 baseline, stripping only the exact push additions.
const PUSH_SCRIPT='<script type="module" src="push-client.mjs?v=1"></script>\n';
const PUSH_SHELL="  './push-client.mjs?v=1',\n";
function rawDiskReadFileSync(url,encoding){
  const bytes=actualDiskReadFileSync(url);
  let text=bytes.toString('utf8');
  if(String(url)===String(new URL('./index.html',import.meta.url))){
    assert.equal(text.split(PUSH_SCRIPT).length,2);
    text=text.replace(PUSH_SCRIPT,'');
  }else if(String(url)===String(new URL('./service-worker.js',import.meta.url))){
    assert.equal(text.split(PUSH_SHELL).length,2);
    assert.equal(text.split("const CACHE='pool-center-shell-v42'").length,2);
    const start=text.indexOf('\n// BEGIN POOL ALERTS PUSH\n');
    assert(start>=0&&text.endsWith('// END POOL ALERTS PUSH\n'));
    text=text.slice(0,start).replace(PUSH_SHELL,'').replace("const CACHE='pool-center-shell-v42'","const CACHE='pool-center-shell-v41'");
  }else return encoding?bytes.toString(encoding):bytes;
  return encoding?Buffer.from(text).toString(encoding):Buffer.from(text);
}

// Preserve the immutable v40 assertions below. The inverse removes only the new Pool Alerts layer.
// Actual v41 bytes and behavior are checked independently at the end.
const ALERTS_MARKUP="      <section class=\"card\" aria-label=\"Pool Alerts\">\n        <div class=\"head\"><div><span class=\"section-kicker\">Pool Alerts</span><h2 id=\"poolAlertsTitle\" role=\"status\">Checking official picks…</h2><div class=\"meta\" id=\"poolAlertsNote\">Checking the latest release.</div></div><a class=\"dash-tool\" id=\"poolAlertsLink\" hidden>View picks</a></div>\n      </section>\n";
const ALERTS_SCRIPT="<script type=\"module\" src=\"pool-alerts.mjs?v=1\"></script>\n";
const ALERTS_WORKER="  './pool-alerts.mjs?v=1',\n";
function removeExact(text,part){
  assert.equal(text.split(part).length,2,'one exact Pool Alerts addition');
  return text.replace(part,'');
}
function diskReadFileSync(url,encoding){
  const raw=rawDiskReadFileSync(url);
  const path=String(url);
  let content=raw;
  if(path===String(new URL('./index.html',import.meta.url)))content=Buffer.from(removeExact(removeExact(raw.toString('utf8'),ALERTS_MARKUP),ALERTS_SCRIPT),'utf8');
  if(path===String(new URL('./service-worker.js',import.meta.url))){
    const s=raw.toString('utf8');
    assert.equal(s.split("const CACHE='pool-center-shell-v41'").length,2,'exact new shell generation');
    content=Buffer.from(removeExact(s,ALERTS_WORKER).replace("const CACHE='pool-center-shell-v41'","const CACHE='pool-center-shell-v40'"),'utf8');
  }
  return encoding?content.toString(encoding):content;
}


// Historical HDC/PWA tests compare every earlier feature to its exact historical bytes.
// Undo ONLY this new group-vs-field presentation layer for those immutable-baseline tests.
// The current deployed bytes are tested separately at the end. These inverses were compared
// byte-for-byte with the production main base before being committed.
const PULSE_MARKUP='<div id="homeFieldPulse" aria-live="polite"><div class="group-field-pulse field-pulse-empty" data-field-pulse="pending"><span class="field-pulse-label">Group vs full pool</span><p>Waiting for published standings.</p></div></div>';
const restorePulse=(path,text)=>{
  if(path==='home-dashboard.js'){
    const start=text.indexOf('// Group-vs-field is a presentation summary'),end=text.indexOf('export function spotlightText(s){',start);
    assert(start>=0&&end>start,'Group/field helper must have its own bounded section');
    text=text.slice(0,start)+text.slice(end);
    const edited="const now=Date.now(),contests=document.getElementById('dashContests'),survivor=document.getElementById('dashSurvivor'),fieldPulse=document.getElementById('homeFieldPulse');";
    const baseline="const now=Date.now(),contests=document.getElementById('dashContests'),survivor=document.getElementById('dashSurvivor');";
    assert.equal(text.split(edited).length,2,'One Home pulse snapshot binding');
    text=text.replace(edited,baseline);
    const binding="    if(fieldPulse)fieldPulse.innerHTML=groupFieldPulseHtml(snapshots.pickem,{now});\n";
    assert.equal(text.split(binding).length,2,'One Home pulse rendering site');
    return text.replace(binding,'');
  }
  if(path==='home-dashboard.css'){
    const start=text.indexOf('.group-field-pulse{margin:1px'),end=text.indexOf('.dash-survivor{',start);
    assert(start>=0&&end>start,'Group/field styles must be one bounded section');
    return text.slice(0,start)+text.slice(end);
  }
  if(path==='index.html'){
    assert.equal(text.split(PULSE_MARKUP).length,2,'Exactly one Home group/field slot');
    assert(text.includes('home-dashboard.js?v=2')&&text.includes('home-dashboard.css?v=2'),'Bumped Home references required');
    return text.replace(PULSE_MARKUP,'').replace('home-dashboard.js?v=2','home-dashboard.js?v=1').replace('home-dashboard.css?v=2','home-dashboard.css?v=1');
  }
  if(path==='service-worker.js'){
    assert(text.includes("const CACHE='pool-center-shell-v32'"),'New cache generation is required');
    assert(text.includes("'./home-dashboard.js?v=2'")&&text.includes("'./home-dashboard.css?v=2'"),'Both new Home assets must be precached');
    return text.replace("pool-center-shell-v32","pool-center-shell-v31").replace('home-dashboard.js?v=2','home-dashboard.js?v=1').replace('home-dashboard.css?v=2','home-dashboard.css?v=1');
  }
  return text;
};
// Undo only the isolated Week 10–18 width fix before the immutable historical PWA
// SHA checks below. They must continue to see the exact v32 production bytes.
// The actual v33 files are checked independently at the end of this suite.
const SELECTOR_LINK='<link rel="stylesheet" href="week-selector.css?v=1">\\n'.replace('\\n','\n');
const SELECTOR_WORKER="  './week-selector.css?v=1',\\n".replace('\\n','\n');
function restoreWeekSelector(path,text){
  if(path==='index.html'){
    assert.equal(text.split(SELECTOR_LINK).length,2,'only one new selector stylesheet reference');
    return text.replace(SELECTOR_LINK,'');
  }
  if(path==='service-worker.js'){
    assert(text.includes("const CACHE='pool-center-shell-v35'"),'selector fix uses a fresh worker cache');
    assert.equal(text.split(SELECTOR_WORKER).length,2,'only one new selector cache reference');
    return text.replace("pool-center-shell-v35","pool-center-shell-v32").replace(SELECTOR_WORKER,'');
  }
  return text;
}
// Reconstruct the already-deployed page for immutable historical HDC tests only.
// The current candidate HTML and worker are exercised separately below.
// Every inverse is bounded to exactly one recently introduced presentation change.
function restoreCloseoutIndex(path,text){
  if(path!=='index.html')return text;
  const swap=(before,after,label)=>{
    assert.equal(text.split(before).length,2,'closeout inverse '+label);
    text=text.replace(before,after);
  };
  const start=text.indexOf('<style>\n/* Closeout mobile touch targets');
  const end=text.indexOf('</style>\n',start);
  assert(start>=0&&end>start,'closeout stylesheet has an exact bounded span');
  text=text.slice(0,start)+text.slice(end+'</style>\n'.length);
  swap('<body data-survivor-archived="true">','<body>','archived marker');
  swap('<div class="group-survivor-complete"><strong>Our Survivor run has ended</strong>All tracked group entries have been eliminated (owner-confirmed). No further Survivor updates are needed; published history remains in the archive. Pick&#39;em continues.</div>','','Home completion notice');
  swap('<h1>Survivor · archive</h1><p>Historical published weeks only. Our group is no longer competing in Survivor.</p>','<h1>Survivor</h1><p>Weekly selections, attrition and live NFL outcome status across the full Survivor field.</p>','Survivor page title');
  swap('      <div class="group-survivor-complete"><strong>Group Survivor tracking closed for 2026</strong>The last remaining group entrant was eliminated (owner-confirmed). We are no longer following future Survivor weeks. The archive reflects only official results published so far; no unpublished eliminations have been invented.</div>\n','','archive notice');
  swap('class="card survivor-decision-card" style="margin-top:10px" hidden aria-hidden="true"','class="card survivor-decision-card" style="margin-top:10px"','archived decision tool');
  swap('data-view-target="survivor"><span class="nav-icon">◉</span><span>Archive</span>','data-view-target="survivor"><span class="nav-icon">◉</span><span>Survivor</span>','archive tab');
  return text;
}

// Restore just the new verified-date presentation layer for immutable historical
// PWA hash checks. The actual new module, cache and reference are tested below.
// v2 of the module (cache v37) also corrects the dates on a PUBLISHED DATA STALE strip.
const WEEK_DATE_SCRIPT='<script type="module" src="week-date-range.js?v=2"></script>\n';
const WEEK_DATE_WORKER="  './week-date-range.js?v=2',\n";
function restoreVerifiedDateLayer(path,text) {
  if (path==='index.html') {
    assert.equal(text.split(WEEK_DATE_SCRIPT).length,2,'exactly one date display module reference');
    return text.replace(WEEK_DATE_SCRIPT,'');
  }
  if (path==='service-worker.js') {
    assert(text.includes("const CACHE='pool-center-shell-v37'"),'date display uses fresh PWA cache v37');
    assert.equal(text.split(WEEK_DATE_WORKER).length,2,'exactly one date display precache entry');
    return text.replace("pool-center-shell-v37","pool-center-shell-v35").replace(WEEK_DATE_WORKER,'');
  }
  return text;
}

// Invert only this release's three wording changes and PWA version bumps for
// historical byte-for-byte tests. Current deployed references are verified below.
function restoreFieldOutlook(path,text){
  // Undo only the roster-label release layer (v26/v39) before the prior
  // full-field v25/v38 inverse, preserving all immutable historical baselines.
  if(path==='index.html'){
    assert.equal(text.split('weekly-app.js?v=weekly-v26').length,2,'one roster-label JS load');
    text=text.replace('weekly-app.js?v=weekly-v26','weekly-app.js?v=weekly-v25');
    const changes=[
      ['Only your four entries are shown; overall rank and first-place eligibility are calculated against the entire published field. Projections pause when results cannot be verified.',
       'Only your four entries are shown. Overall rank, percentile, gap and ceiling use every valid entry from the uploaded pool sheet.'],
      ['<th class="c">Field outlook</th>','<th class="c">Ceiling</th>'],
      ['Tracked entries only. ALIVE here does not mean first place in the full contest; the full-field outlook in Standings takes precedence.',
       'Exact remaining-outcome math inside your group · field position tracked separately'],
      ['weekly-app.js?v=weekly-v25','weekly-app.js?v=weekly-v24']
    ];
    for(const [from,to] of changes){
      assert.equal(text.split(from).length,2,'bounded full-field HTML inverse: '+from.slice(0,45));
      text=text.replace(from,to);
    }
  }else if(path==='service-worker.js'){
    for(const [from,to] of [["const CACHE='pool-center-shell-v39'","const CACHE='pool-center-shell-v38'"],
      ["weekly-app.js?v=weekly-v26","weekly-app.js?v=weekly-v25"]]){
      assert.equal(text.split(from).length,2,'bounded roster-label PWA inverse: '+from);
      text=text.replace(from,to);
    }
    for(const [from,to] of [["const CACHE='pool-center-shell-v38'","const CACHE='pool-center-shell-v37'"],
      ["weekly-app.js?v=weekly-v25","weekly-app.js?v=weekly-v24"]]){
      assert.equal(text.split(from).length,2,'bounded full-field PWA inverse: '+from);
      text=text.replace(from,to);
    }
  }
  return text;
}


// Invert the Swing Games sharing release ONLY for immutable historical release checks.
// Compare the live page and worker against their new versions separately below.
function restoreSwingSharing(path,text){
  const swap=(from,to,label)=>{
    assert.equal(text.split(from).length,2,'Swing Games inverse '+label);
    text=text.replace(from,to);
  };
  if(path==='index.html'){
    swap('              <button type="button" data-share-card="swings" hidden>Share Swing Games</button>\n','', 'Home menu');
    swap('<div class="share-slot"><div class="meta" id="swingMeta">—</div><button type="button" class="share-btn" data-share-card="swings" aria-label="Share Swing Games" hidden><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Share</span></button></div></div>\n        <div class="swing-list"',
      '<div class="meta" id="swingMeta">—</div></div>\n        <div class="swing-list"','Games share button');
    for(const [from,to] of [['share.css?v=2','share.css?v=1'],['weekly-app.js?v=weekly-v27','weekly-app.js?v=weekly-v26'],['share-ui.js?v=3','share-ui.js?v=2']])
      swap(from,to,from);
  }else if(path==='service-worker.js'){
    for(const [from,to] of [["const CACHE='pool-center-shell-v40'","const CACHE='pool-center-shell-v39'"],
      ["weekly-app.js?v=weekly-v27","weekly-app.js?v=weekly-v26"],["share-ui.js?v=3","share-ui.js?v=2"],["share.css?v=2","share.css?v=1"],
      ["  './swing-card.js?v=1',\n",'']])swap(from,to,from);
  }else if(path==='weekly-app.js'){
    const start=text.indexOf('// Swing Games shares the same verified, on-screen publication');
    const end=text.indexOf('// V1.3 mobile UX: picks-mobile.js asks',start);
    assert(start>=0&&end>start,'bounded Swing Games snapshot addition');
    text=text.slice(0,start)+"document.addEventListener('poolcenter:share',event=>{if(event?.detail?.contest==='pickem')event.detail.snapshot=shareSnapshot()});\n"+text.slice(end);
  }else if(path==='share-ui.js'){
    swap("import {buildSwingCard,drawSwingCard} from './swing-card.js?v=1';\n",'','swing import');
    swap(",swings:'Share Swing Games'",'','swing title');
    swap('canvas.height=card.height||CARD_HEIGHT;','canvas.height=CARD_HEIGHT;','canvas');
    swap("if(card.contest==='swings')drawSwingCard(ctx,card);else drawCard(ctx,card);",'drawCard(ctx,card);','graphic');
    swap("  view.image.parentElement?.classList?.toggle?.('swing-preview',contest==='swings');\n",'','preview');
    swap("  const snapshot=snapshotFor(contest),options={now:Date.now(),href:location.href};\n  const card=contest==='swings'?buildSwingCard(snapshot,options):buildCard(contest,snapshot,options);",
      "  const card=buildCard(contest,snapshotFor(contest),{now:Date.now(),href:location.href});",'build');
  }else if(path==='share.css'){
    const start=text.indexOf('\n/* The Swing Games image includes every remaining matchup');
    assert(start>=0,'bounded Swing Games share styles');
    text=text.slice(0,start);
  }
  return text;
}

const readFileSync=(url,encoding)=>{
  const pathname=new URL(url).pathname,path=pathname.split('/').pop();
  const raw=diskReadFileSync(url);
  let result=raw;
  if(['home-dashboard.js','home-dashboard.css','index.html','service-worker.js','weekly-app.js','share-ui.js','share.css'].includes(path))
    result=Buffer.from(restorePulse(path,restoreWeekSelector(path,restoreCloseoutIndex(path,restoreVerifiedDateLayer(path,restoreFieldOutlook(path,restoreSwingSharing(path,raw.toString('utf8'))))))),'utf8');
  return encoding==='utf8'?result.toString('utf8'):result;
};
const source=readFileSync(new URL('./service-worker.js',import.meta.url),'utf8');
const index=readFileSync(new URL('./index.html',import.meta.url),'utf8');
// HDC-12 regressions run through this collector so every one of them reports, not only the first; the suite fails at the
// end if any did.
const hdc12Failures=[];
const hdc12=async(name,check)=>{try{await check()}catch(error){hdc12Failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
const hdc14Failures=[];
const hdc14=async(name,check)=>{try{await check()}catch(error){hdc14Failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
const hdc15Failures=[];
const hdc15=async(name,check)=>{try{await check()}catch(error){hdc15Failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
// Shareable cards (after HDC-15) add exactly these three shell assets and this page markup, and change the worker only by
// their precache entries (with its cache name and the two app versions). The earlier phases' checks below allow exactly
// these and still hold for every other asset and every other byte; the share-cards block at the end checks the change itself.
const SHARE_ICON='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SHARE_CARDS={
  assets:new Set(['share-card.js','share-ui.js','share.css']),
  page:['<link rel="stylesheet" href="share.css?v=1">\n',
    `<button type="button" class="share-btn" data-share-card="pickem" aria-label="Share Pick'em standings" hidden>${SHARE_ICON}<span>Share</span></button>`,
    '<div class="share-slot">',
    `<button type="button" class="share-btn" data-share-card="survivor" aria-label="Share Survivor results" hidden>${SHARE_ICON}<span>Share</span></button></div>`,
    '<script type="module" src="share-ui.js?v=1"></script>\n'],
  worker:"  './share-card.js?v=1',\n  './share-ui.js?v=1',\n  './share.css?v=1',\n"
};
const withoutShareCards=page=>SHARE_CARDS.page.reduce((text,addition)=>text.replace(addition,''),page);
const sc1Failures=[];
const sc1=async(name,check)=>{try{await check()}catch(error){sc1Failures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
// The Home dashboard (after share cards) adds exactly these two shell assets, this head link and this module script, replaces
// the page's Home panel (the baseline panel below) with the dashboard, moves weekly-app.js, survivor-app.js, share-card.js and
// share-ui.js to the versions named here, and changes the worker only by its cache name and precache entries. Every earlier
// check sees the page, the worker and the modules as they were before it (withoutHomeDashboard) and still holds for every
// other byte; the Home dashboard block at the end checks the change itself.
const HOME_DASHBOARD={
  assets:new Set(['home-dashboard.js','home-dashboard.css']),
  versions:[['weekly-app.js','weekly-v21','weekly-v22'],['survivor-app.js','10','11'],['share-card.js','1','2'],['share-ui.js','1','2']],
  cache:['pool-center-shell-v24','pool-center-shell-v25'],
  page:['<link rel="stylesheet" href="home-dashboard.css?v=1">\n','<script type="module" src="home-dashboard.js?v=1"></script>\n'],
  worker:"  './home-dashboard.js?v=1',\n  './home-dashboard.css?v=1',\n",
  panel:{start:'    <section class="view-panel" data-view-panel="home">',end:'    <section class="view-panel" data-view-panel="standings"',baseline:`    <section class="view-panel" data-view-panel="home">
      <section class="card hero hero-stadium" aria-label="Pool leader and game summary">
        <img class="hero-nfl-shield" src="https://a.espncdn.com/i/teamlogos/leagues/500/nfl.png" alt="" aria-hidden="true">
        <div class="hero-main">
          <div class="kicker" id="leaderKicker">Current leader</div>
          <div class="leader"><div class="leader-name" id="leaderName">—</div><div class="record" id="leaderRecord">0–0</div></div>
          <div class="note" id="leaderNote">Standings update automatically as games go final.</div>
        </div>
        <div class="metrics">
          <div class="metric"><span>Final</span><b id="finals">0/—</b></div>
          <div class="metric"><span>Live</span><b id="liveCount">0</b></div>
          <div class="metric"><span>Remaining</span><b id="left">—</b></div>
          <div class="metric"><span>TB Total</span><b id="mnf">—</b></div>
        </div>
      </section>

      <div class="home-grid">
        <section class="card home-standings-card">
          <div class="head"><div><span class="section-kicker">Leaderboard</span><h2>Live Standings</h2></div><button class="text-action" type="button" data-view-target="standings">View all</button></div>
          <div class="home-standings" id="homeStandings"></div>
        </section>

        <aside class="card pulse" aria-labelledby="pulse-title">
          <div class="head compact"><div><span class="section-kicker">Week pulse</span><h2 id="pulse-title">Pool Status</h2></div><div class="meta" id="pulseWeek">Week —</div></div>
          <div class="pulse-grid">
            <div class="pulse-box"><span>Pool Size</span><b id="entryCount">—</b></div>
            <div class="pulse-box"><span>Games</span><b id="gameCount">—</b></div>
            <div class="pulse-box"><span>Field Best</span><b id="bestWins">0</b></div>
            <div class="pulse-box"><span>Swing Left</span><b id="swingLeft">—</b></div>
          </div>
          <div class="progressline"><span>Slate progress</span><span id="progressText">0%</span></div>
          <div class="progress"><i id="progressBar"></i></div>
          <div class="tb" id="tbNote">Tiebreak guesses load with the selected week.</div>
        </aside>
      </div>

      <div class="home-grid race-grid">
        <section class="card race" aria-labelledby="race-title">
          <div class="head"><div><span class="section-kicker">Your four entries</span><h2 id="race-title">Group Scenarios</h2><div class="meta">Exact remaining-outcome math inside your group · field position tracked separately</div></div><div class="meta" id="scenarioCount">—</div></div>
          <div class="race-list" id="raceList"></div>
        </section>
        <section class="card home-games-card">
          <div class="head"><div><span class="section-kicker">Now & next</span><h2>Game Watch</h2></div><button class="text-action" type="button" data-view-target="games">All games</button></div>
          <div class="home-game-preview" id="homeGamePreview"></div>
        </section>
      </div>
    </section>

`}
};
const withoutHomeDashboard=text=>{
  let out=text;
  for(const [asset,before,after] of HOME_DASHBOARD.versions)out=out.split(`${asset}?v=${after}`).join(`${asset}?v=${before}`);
  out=out.replace(`const CACHE='${HOME_DASHBOARD.cache[1]}'`,`const CACHE='${HOME_DASHBOARD.cache[0]}'`).replace(HOME_DASHBOARD.worker,'');
  for(const addition of HOME_DASHBOARD.page)out=out.replace(addition,'');
  const start=out.indexOf(HOME_DASHBOARD.panel.start),end=out.indexOf(HOME_DASHBOARD.panel.end);
  if(start>=0&&end>start)out=out.slice(0,start)+HOME_DASHBOARD.panel.baseline+out.slice(end);
  return out;
};
// The V1.3 mobile UX (after the Home dashboard) adds exactly these two shell assets, this head link and this module script,
// replaces the Games and Survivor Rules & rulings cards with their collapsible form and adds the card and filter containers to
// the Picks panel (the baselines below), moves weekly-app.js and survivor-app.js to the versions named here, and changes the
// worker only by its cache name and precache entries. Every earlier check sees the page, the worker and the modules as they
// were before it (withoutPicksMobile) and still holds for every other byte; the mobile UX block at the end checks the change
// itself.
const PICKS_MOBILE={
  assets:new Set(['picks-mobile.js','picks-mobile.css']),
  versions:[['weekly-app.js','weekly-v22','weekly-v23'],['survivor-app.js','11','12']],
  cache:['pool-center-shell-v25','pool-center-shell-v26'],
  page:['<link rel="stylesheet" href="picks-mobile.css?v=1">\n','<script type="module" src="picks-mobile.js?v=1"></script>\n'],
  worker:"  './picks-mobile.js?v=1',\n  './picks-mobile.css?v=1',\n",
  regions:[
    {start:'      <section class="card rules-card rules-collapsible is-collapsed" aria-labelledby="pickem-rules-title"',end:'    </section>\n\n    <section class="view-panel" data-view-panel="survivor" hidden>',baseline:`      <section class="card rules-card" aria-labelledby="pickem-rules-title">
        <div class="head"><div><span class="section-kicker">Halted games</span><h2 id="pickem-rules-title">Rules &amp; rulings</h2><div class="meta">Contest policy and commissioner-confirmed rulings for this week</div></div></div>
        <div class="rules-body" id="pickemRules"><div class="empty">Loading contest rules and rulings…</div></div>
      </section>
`},
    {start:'      <section class="card rules-card rules-collapsible is-collapsed" style="margin-top:10px" aria-labelledby="survivor-rules-title"',end:'    </section>\n\n    <section class="view-panel" data-view-panel="picks" hidden>',baseline:`      <section class="card rules-card" style="margin-top:10px" aria-labelledby="survivor-rules-title"><div class="head"><div><span class="section-kicker">Halted games</span><h2 id="survivor-rules-title">Rules &amp; rulings</h2><div class="meta">Contest policy and commissioner-confirmed rulings through this week</div></div></div><div class="rules-body" id="svRules"><div class="empty">Loading contest rules and rulings…</div></div></section>
`},
    {start:'        <div class="picks-filters" id="picksFilters" hidden></div>\n',end:'        <div class="scroll"><table><thead id="pickHead">',baseline:''}
  ]
};
const withoutPicksMobile=text=>{
  let out=text;
  for(const [asset,before,after] of PICKS_MOBILE.versions)out=out.split(`${asset}?v=${after}`).join(`${asset}?v=${before}`);
  out=out.replace(`const CACHE='${PICKS_MOBILE.cache[1]}'`,`const CACHE='${PICKS_MOBILE.cache[0]}'`).replace(PICKS_MOBILE.worker,'');
  for(const addition of PICKS_MOBILE.page)out=out.replace(addition,'');
  for(const {start,end,baseline} of PICKS_MOBILE.regions){
    const s=out.indexOf(start),e=s>=0?out.indexOf(end,s):-1;
    if(s>=0&&e>s)out=out.slice(0,s)+baseline+out.slice(e);
  }
  return out;
};
// The V1.4 premium compact Picks UX (after the V1.3 mobile UX) adds no shell asset: it changes the bytes of picks-mobile.js and
// picks-mobile.css (each rolled to v=2) and of the page (the Picks panel's copy per layout and its entry selection panel, the
// baselines below), and changes the worker only by its cache name and the two mobile entries' versions. Every earlier check
// sees the page, the worker and the modules as they were before it (withoutPicksCompact) and still holds for every other byte;
// the compact UX block at the end checks the change itself.
const PICKS_COMPACT={
  assets:new Set(),
  versions:[['picks-mobile.js','1','2'],['picks-mobile.css','1','2']],
  cache:['pool-center-shell-v26','pool-center-shell-v27'],
  regions:[
    {start:'      <section class="page-title"><span class="section-kicker">Weekly selections</span><h1>Picks</h1><p><span class="pm-copy-table">',end:'</p></section>\n      <section class="card picks"',baseline:'      <section class="page-title"><span class="section-kicker">Weekly selections</span><h1>Picks</h1><p>Side-by-side picks for D.C., JC, DJS and Thaddeus. Matchup headers show full-field ownership when available.'},
    {start:'      <dialog class="pm-dialog" id="picksEntrants"',end:'    </section>\n  </div>\n\n  <footer',baseline:''}
  ]
};
const withoutPicksCompact=text=>{
  let out=text;
  for(const [asset,before,after] of PICKS_COMPACT.versions)out=out.split(`${asset}?v=${after}`).join(`${asset}?v=${before}`);
  out=out.replace(`const CACHE='${PICKS_COMPACT.cache[1]}'`,`const CACHE='${PICKS_COMPACT.cache[0]}'`);
  for(const {start,end,baseline} of PICKS_COMPACT.regions){
    const s=out.indexOf(start),e=s>=0?out.indexOf(end,s):-1;
    if(s>=0&&e>s)out=out.slice(0,s)+baseline+out.slice(e);
  }
  return out;
};
// The V1.4 final premium polish (after the compact UX: compact pick chips, card name labels and Disagreements only) adds no
// shell asset: it changes the bytes of picks-mobile.js and picks-mobile.css (each rolled to v=3) and of the page (the entry
// selection panel's card name labels setting, the region below), and changes the worker only by its cache name and the two
// mobile entries' versions. Every earlier check sees the page, the worker and the modules as they were before it
// (withoutPicksPolish) and still holds for every other byte; the polish block at the end checks the change itself.
const PICKS_POLISH={
  assets:new Set(),
  versions:[['picks-mobile.js','2','3'],['picks-mobile.css','2','3']],
  cache:['pool-center-shell-v27','pool-center-shell-v28'],
  regions:[{start:'          <div class="pm-sheet-setting" role="group" aria-labelledby="picksLabelsTitle">',end:'          <p class="pm-sheet-status" data-picks-dialog-note',baseline:''}]
};
const withoutPicksPolish=text=>{
  let out=text;
  for(const [asset,before,after] of PICKS_POLISH.versions)out=out.split(`${asset}?v=${after}`).join(`${asset}?v=${before}`);
  out=out.replace(`const CACHE='${PICKS_POLISH.cache[1]}'`,`const CACHE='${PICKS_POLISH.cache[0]}'`);
  for(const {start,end,baseline} of PICKS_POLISH.regions){
    const s=out.indexOf(start),e=s>=0?out.indexOf(end,s):-1;
    if(s>=0&&e>s)out=out.slice(0,s)+baseline+out.slice(e);
  }
  return out;
};
// The V1.4 collapsible slate groups (after the final polish) add no shell asset and no page markup: they change the bytes of
// picks-mobile.js and picks-mobile.css (each rolled to v=4), the page only by those two versions, and the worker only by its
// cache name and the two mobile entries' versions. Every earlier check sees the page, the worker and the modules as they were
// before it (withoutPicksAccordion) and still holds for every other byte; the slate groups block at the end checks the change
// itself.
const PICKS_ACCORDION={
  assets:new Set(),
  versions:[['picks-mobile.js','3','4'],['picks-mobile.css','3','4']],
  cache:['pool-center-shell-v28','pool-center-shell-v29']
};
const withoutPicksAccordion=text=>{
  let out=text;
  for(const [asset,before,after] of PICKS_ACCORDION.versions)out=out.split(`${asset}?v=${after}`).join(`${asset}?v=${before}`);
  return out.replace(`const CACHE='${PICKS_ACCORDION.cache[1]}'`,`const CACHE='${PICKS_ACCORDION.cache[0]}'`);
};
// The V1.4 multi-select slates (after the collapsible slate groups) add no shell asset: they change the bytes of
// picks-mobile.js and picks-mobile.css (each rolled to v=5) and of the page (the slate selection panel after the entry selection
// panel, the region below), and change the worker only by its cache name and the two mobile entries' versions. Every earlier
// check sees the page, the worker and the modules as they were before it (withoutPicksSlates) and still holds for every other
// byte; the multi-select slates block at the end checks the change itself.
const PICKS_SLATES={
  assets:new Set(),
  versions:[['picks-mobile.js','4','5'],['picks-mobile.css','4','5']],
  cache:['pool-center-shell-v29','pool-center-shell-v30'],
  regions:[{start:'      <dialog class="pm-dialog" id="picksSlates"',end:'    </section>\n  </div>\n\n  <footer',baseline:''}]
};
const withoutPicksSlates=text=>{
  let out=text;
  for(const [asset,before,after] of PICKS_SLATES.versions)out=out.split(`${asset}?v=${after}`).join(`${asset}?v=${before}`);
  out=out.replace(`const CACHE='${PICKS_SLATES.cache[1]}'`,`const CACHE='${PICKS_SLATES.cache[0]}'`);
  for(const {start,end,baseline} of PICKS_SLATES.regions){
    const s=out.indexOf(start),e=s>=0?out.indexOf(end,s):-1;
    if(s>=0&&e>s)out=out.slice(0,s)+baseline+out.slice(e);
  }
  return out;
};
// The season record (after the multi-select slates) adds exactly two shell assets (season-record.js and season-record.css), this
// head link and this module script, the season strip container in the Live Standings body and the Season Record card on
// Standings (the regions below), moves weekly-app.js to the version named here (its poolcenter:season answers), and changes the
// worker only by its cache name and precache entries. Every earlier check sees the page, the worker and the modules as they
// were before it: the page and the worker through withoutSeasonRecord, the shell without the two new assets
// (shellBeforeSeasonRecord), and the existing files whose bytes it changes by their bytes in pool-center-shell-v30 (main
// 6f4a3b8), which the season record block at the end checks are the bytes it started from. That block checks the change itself.
const SEASON_RECORD={
  assets:new Set(['season-record.js','season-record.css']),
  versions:[['weekly-app.js','weekly-v23','weekly-v24']],
  cache:['pool-center-shell-v30','pool-center-shell-v31'],
  page:['<link rel="stylesheet" href="season-record.css?v=1">\n','<script type="module" src="season-record.js?v=1"></script>\n','<div class="season-strip" id="homeSeason"></div>'],
  worker:"  './season-record.js?v=1',\n  './season-record.css?v=1',\n",
  regions:[{start:'      <section class="card season-card" aria-labelledby="season-title">',end:'    </section>\n\n    <section class="view-panel" data-view-panel="games" hidden>',baseline:''}],
  before:{'index.html':'1670f05f397d0483800d170aa43cd7ee2fcb68ffe8206dc87df2cfc6cb6f97a3','weekly-app.js':'7efcceefa199c211581262b977a70c86d5a7b6a586f714fb72dd79015c3eb782'}
};
const withoutSeasonRecord=text=>{
  let out=text;
  for(const [asset,before,after] of SEASON_RECORD.versions)out=out.split(`${asset}?v=${after}`).join(`${asset}?v=${before}`);
  out=out.replace(`const CACHE='${SEASON_RECORD.cache[1]}'`,`const CACHE='${SEASON_RECORD.cache[0]}'`).replace(SEASON_RECORD.worker,'');
  for(const addition of SEASON_RECORD.page)out=out.replace(addition,'');
  for(const {start,end,baseline} of SEASON_RECORD.regions){
    const s=out.indexOf(start),e=s>=0?out.indexOf(end,s):-1;
    if(s>=0&&e>s)out=out.slice(0,s)+baseline+out.slice(e);
  }
  return out;
};
const shellBeforeSeasonRecord=urls=>urls.filter(url=>![...SEASON_RECORD.assets].some(asset=>url.endsWith(`/${asset}?v=1`))).map(withoutSeasonRecord);
// The page and the worker as the V1.4 multi-select slates left them (pool-center-shell-v30), for the multi-select slates' own
// byte checks, as the V1.4 collapsible slate groups left them (pool-center-shell-v29), for the slate groups', as the V1.4 final
// polish left them (pool-center-shell-v28), for the polish's, as the V1.4 compact UX left them (pool-center-shell-v27), for the
// compact UX's, as the V1.3 mobile UX left them (pool-center-shell-v26), for the mobile UX's, and as the Home dashboard left
// them (pool-center-shell-v25), for the dashboard's.
const indexBeforeSeason=withoutSeasonRecord(index),sourceBeforeSeason=withoutSeasonRecord(source);
const indexBeforeSlates=withoutPicksSlates(indexBeforeSeason),sourceBeforeSlates=withoutPicksSlates(sourceBeforeSeason);
const indexBeforeAccordion=withoutPicksAccordion(indexBeforeSlates),sourceBeforeAccordion=withoutPicksAccordion(sourceBeforeSlates);
const indexBeforePolish=withoutPicksPolish(indexBeforeAccordion),sourceBeforePolish=withoutPicksPolish(sourceBeforeAccordion);
const indexBeforeCompact=withoutPicksCompact(indexBeforePolish),sourceBeforeCompact=withoutPicksCompact(sourceBeforePolish);
const indexBeforePicks=withoutPicksMobile(indexBeforeCompact),sourceBeforePicks=withoutPicksMobile(sourceBeforeCompact);
const indexBefore=withoutHomeDashboard(indexBeforePicks),sourceBefore=withoutHomeDashboard(sourceBeforePicks);
const hdFailures=[];
const hd=async(name,check)=>{try{await check()}catch(error){hdFailures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
// HDC-12 changes weekly-app.js, survivor-app.js, survivor-math.js, weekly.css and survivor.css and adds contest-rulings.js,
// so each is precached and loaded at its new version and none at the version it replaces.
await hdc12('HDC-12 precache and page versions',()=>{
  for(const asset of [
    './public-math.js?v=3',
    './survivor-math.js?v=7',
    './weekly.css?v=premium-v3',
    './survivor.css?v=4',
    './score-feed-proxy.js?v=2'
  ])assert(source.includes(`'${asset}'`),`precache must include ${asset}`);
  for(const [asset,label] of [['./weekly-app.js?v=weekly-v16','weekly-v16 module'],['./survivor-app.js?v=6','survivor-app v6 module'],
    ['./survivor-math.js?v=6','survivor-math v6 module'],['./weekly.css?v=premium-v2','weekly.css premium-v2 stylesheet'],['./survivor.css?v=3','survivor.css v3 stylesheet']])
    assert(!source.includes(`'${asset}'`),`the superseded ${label} must no longer be precached`);
  assert(!index.includes('weekly-app.js?v=weekly-v16'),'the Pool Center page must no longer load weekly-v16');
  assert(!index.includes('survivor-app.js?v=6'),'the Pool Center page must no longer load survivor-app v6');
  assert(index.includes('weekly.css?v=premium-v3')&&!index.includes('weekly.css?v=premium-v2'),'the Pool Center page must load weekly.css premium-v3 only');
  assert(index.includes('survivor.css?v=4')&&!index.includes('survivor.css?v=3'),'the Pool Center page must load survivor.css v4 only');
});
// HDC-14 changes contest-rulings.js (the absence evidence) and, through their imports, weekly-app.js and survivor-app.js:
// each is precached and loaded at its new version and none at the version it replaces. Nothing else moves.
await hdc14('HDC-14 precache and page versions',()=>{
  assert(source.includes("'./contest-rulings.js?v=2'"),'precache must include ./contest-rulings.js?v=2');
  for(const [asset,label] of [['./weekly-app.js?v=weekly-v17','weekly-v17 module'],['./survivor-app.js?v=7','survivor-app v7 module'],['./contest-rulings.js?v=1','contest-rulings v1 module']])
    assert(!source.includes(`'${asset}'`),`the superseded ${label} must no longer be precached`);
  assert(!index.includes('weekly-app.js?v=weekly-v17'),'the Pool Center page must no longer load weekly-v17');
  assert(!index.includes('survivor-app.js?v=7'),'the Pool Center page must no longer load survivor-app v7');
});
// HDC-15 changes weekly-app.js and survivor-app.js (the public refresh lifecycle): each is precached and loaded at its new
// version and none at the version it replaces. Nothing else moves.
await hdc15('HDC-15 precache and page versions',()=>{
  for(const asset of ['./weekly-app.js?v=weekly-v24','./survivor-app.js?v=12'])assert(source.includes(`'${asset}'`),`precache must include ${asset}`);
  for(const [asset,label] of [['./weekly-app.js?v=weekly-v18','weekly-v18 module'],['./survivor-app.js?v=8','survivor-app v8 module']])
    assert(!source.includes(`'${asset}'`),`the superseded ${label} must no longer be precached`);
  assert(index.includes('weekly-app.js?v=weekly-v24')&&!index.includes('weekly-app.js?v=weekly-v18'),'the Pool Center page must load weekly-v24 only');
  assert(index.includes('survivor-app.js?v=12')&&!index.includes('survivor-app.js?v=8'),'the Pool Center page must load survivor-app v12 only');
});
assert(!source.includes("'./weekly-app.js?v=weekly-v15'"),'the superseded weekly-v15 module must no longer be precached');
assert(!source.includes("'./survivor-app.js?v=5'"),'the superseded survivor-app v5 module must no longer be precached');
assert(!source.includes("'./survivor-math.js?v=5'"),'the superseded survivor-math v5 module must no longer be precached');
assert(!source.includes("'./survivor-math.js?v=4'"));
assert(!source.includes("'./score-feed-proxy.js?v=1'"));
assert(!source.includes("'./admin/"),'Admin pages are network-dependent and must not be precached');
assert(!index.includes('weekly-app.js?v=weekly-v15'),'the Pool Center page must no longer load weekly-v15');
assert(!index.includes('survivor-app.js?v=5'),'the Pool Center page must no longer load survivor-app v5');
assert(index.includes('score-feed-proxy.js?v=2'));

const listeners={},deleted=[],fetchCalls=[],fetchInitCalls=[],matchCalls=[],putCalls=[],opened=[],addAllCalls=[];
let network=()=>okResponse,skipWaitingCalls=0;
const fallback={kind:'public-shell'},okResponse={ok:true,clone(){return this}};
const offline=new Error('offline'),cached=new Map([['./index.html',fallback]]);
const httpResponse=status=>{const response={status,ok:status>=200&&status<300,clone:()=>({status,ok:response.ok,cloneOf:response})};return response};
const cache={addAll:async requests=>{addAllCalls.push(Array.from(requests))},put:async(request,response)=>{putCalls.push({request,response})}};
const caches={
  open:async name=>{opened.push(name);return cache},
  keys:async()=>['pool-center-shell-v12','pool-center-shell-v13','pool-center-shell-v14','pool-center-shell-v15','pool-center-shell-v16','pool-center-shell-v17','pool-center-shell-v18','pool-center-shell-v19','pool-center-shell-v20','pool-center-shell-v21','pool-center-shell-v22','pool-center-shell-v23','pool-center-shell-v24','pool-center-shell-v25','pool-center-shell-v26','pool-center-shell-v27','pool-center-shell-v28','pool-center-shell-v29','pool-center-shell-v30','pool-center-shell-v31'],
  delete:async key=>{deleted.push(key);return true},
  match:async key=>{matchCalls.push(key);return cached.get(typeof key==='string'?key:key.url)}
};
// The worker is served at /nfl-pool/service-worker.js. In a ServiceWorkerGlobalScope a relative URL passed to new Request()
// resolves against the worker script's URL, as Cache.addAll resolves a URL string.
const workerURL='https://example.test/nfl-pool/service-worker.js';
// Test-only stand-in for the browser's Request: the resolved URL and the cache mode ('default' unless one is given) are all
// the install regressions inspect.
class Request{constructor(input,init={}){this.url=new URL(input,workerURL).href;this.cache=init.cache??'default'}}
const self={
  location:{origin:'https://example.test',href:workerURL},
  clients:{claim:async()=>{}},
  skipWaiting:async()=>{skipWaitingCalls++},
  addEventListener(t,f){listeners[t]=f}
};
const fetch=async(request,init)=>{fetchCalls.push(request);fetchInitCalls.push(init);return network(request,init)};
vm.runInNewContext(source,{self,caches,fetch,URL,Promise,console,Request});

let installPromise;
listeners.install({waitUntil:p=>{installPromise=p}});await installPromise;
// HDC-07. A request with the default cache mode may be answered from the browser's HTTP cache while that copy is fresh, and
// Pages serves max-age=600. cache.addAll(SHELL) passed URL strings, so a new shell cache could be filled with the page
// from before the deploy: pool-center-shell-v15 was observed holding an index.html that loads weekly-app.js?v=weekly-v13
// next to the weekly-v14 module. Install must give Cache.addAll one Request per shell asset with cache:'reload', which
// skips any HTTP-cache copy on the way to the origin and stores the origin's response in the HTTP cache on the way back,
// so a new shell cache holds one deployment.
const shell=[
  './','./index.html','./style.css?v=premium-v3','./slate.css?v=slate-v1','./weekly.css?v=premium-v3',
  './weekly-app.js?v=weekly-v24','./public-math.js?v=3','./survivor.css?v=4','./survivor-app.js?v=12','./survivor-math.js?v=7',
  './contest-rulings.js?v=2','./score-feed-proxy.js?v=2','./pwa.js?v=1','./share-card.js?v=2','./share-ui.js?v=2','./share.css?v=1',
  './home-dashboard.js?v=1','./home-dashboard.css?v=1','./picks-mobile.js?v=5','./picks-mobile.css?v=5','./season-record.js?v=1',
  './season-record.css?v=1','./manifest.webmanifest',
  './assets/pool-center-icon.svg','./assets/pool-center-icon-192.svg','./assets/pool-center-icon-512.svg'
].map(path=>new URL(path,workerURL).href);
assert.equal(addAllCalls.length,1,'install must precache the whole shell with one all-or-nothing Cache.addAll');
const installRequests=addAllCalls[0];
// It changes how each shell asset is fetched, never which: the HDC-06 shell, in the same order, every query string intact.
// A URL string is resolved as Cache.addAll would resolve it.
const precached=installRequests.map(request=>request instanceof Request?request.url:new URL(request,workerURL).href);
assert(precached.includes('https://example.test/nfl-pool/public-math.js?v=3'));
assert(!precached.some(url=>new URL(url).pathname.startsWith('/nfl-pool/admin')),'Admin pages must not be precached');
await hdc12('HDC-12 precached shell',()=>{
  assert(precached.includes('https://example.test/nfl-pool/survivor-math.js?v=7'),'survivor-math.js?v=7 must be precached');
  assert(precached.some(url=>/\/nfl-pool\/contest-rulings\.js\?v=\d+$/.test(url)),'the HDC-12 ruling evaluator must be precached');
});
await hdc14('HDC-14 precached shell',()=>{
  assert(precached.includes('https://example.test/nfl-pool/contest-rulings.js?v=2'),'the HDC-14 ruling evaluator (v2) must be precached');
});
await hdc15('HDC-15 precached shell',()=>{
  assert.deepEqual(precached,shell,'install must precache exactly the public shell, each asset at its own URL');
});
assert.deepEqual(installRequests.map(request=>request.cache),precached.map(()=>'reload'),
  'every shell asset must be requested with cache:"reload", never answered from a fresh HTTP-cache copy');
for(const mode of ['default','no-cache','no-store','force-cache','only-if-cached']){
  assert(!installRequests.some(request=>request.cache===mode),`no shell asset may be requested with cache:"${mode}"`);
}
assert(installRequests.every(request=>request instanceof Request),'install must give Cache.addAll Request objects, not URL strings');
await hdc15('HDC-15 weekly-v22 and survivor-app v11 reload requests',()=>{
  for(const asset of ['weekly-app.js?v=weekly-v24','survivor-app.js?v=12','share-card.js?v=2','share-ui.js?v=2','share.css?v=1','home-dashboard.js?v=1','home-dashboard.css?v=1','picks-mobile.js?v=5','picks-mobile.css?v=5','season-record.js?v=1','season-record.css?v=1'])
    assert.equal(installRequests[shell.indexOf(`https://example.test/nfl-pool/${asset}`)]?.url,`https://example.test/nfl-pool/${asset}`,`the reload request must keep the ${asset} query string`);
});
assert.deepEqual([fetchCalls.length,putCalls.length],[0,0],'install must fetch and store the shell only through Cache.addAll');
assert.equal(skipWaitingCalls,1,'a completed install skips waiting once');
await hdc15('HDC-15 install cache generation',()=>assert.deepEqual(opened,['pool-center-shell-v31'],'install must write the shell to pool-center-shell-v31'));
{
  // HDC-07 keeps Cache.addAll all-or-nothing. When any shell response is not OK the browser rejects addAll and stores none
  // of the shell; install must reject with that same error and never skip waiting, so the previous worker keeps control
  // with its complete shell instead of a partly filled one activating.
  const failure=new TypeError('Cache.addAll: ./survivor.css?v=3 answered HTTP 404'),failedListeners={},failedOpens=[],failedCalls=[];
  let failedSkips=0,failedInstall;
  vm.runInNewContext(source,{
    self:{location:self.location,clients:self.clients,skipWaiting:async()=>{failedSkips++},addEventListener(t,f){failedListeners[t]=f}},
    caches:{open:async name=>{failedOpens.push(name);return{addAll:async requests=>{failedCalls.push(Array.from(requests));throw failure},put:async()=>{throw new Error('install must not call cache.put')}}}},
    fetch:async()=>{throw new Error('install must not fetch outside Cache.addAll')},
    URL,Promise,console,Request
  });
  failedListeners.install({waitUntil:p=>{failedInstall=p}});
  await assert.rejects(failedInstall,error=>error===failure,'a shell asset that fails must fail the install with the Cache.addAll error');
  assert.equal(failedSkips,0,'a failed install must never skip waiting');
  assert.equal(failedCalls.length,1,'a failed Cache.addAll must not be retried or replaced by a partial precache');
  assert.equal(failedCalls[0].length,precached.length);
  await hdc15('HDC-15 failed-install cache generation',()=>assert.deepEqual(failedOpens,['pool-center-shell-v31']));
}

let activatePromise;
listeners.activate({waitUntil:p=>{activatePromise=p}});await activatePromise;
// HDC-05 rolls the shell cache so a v12 cache that may hold runtime-cached Admin modules is deleted on activation. Its
// corrective rolls it again: v13 was filled while noncanonical Admin paths (/nfl-pool//admin/, /nfl-pool/%61dmin/, ...)
// still reached networkFirst, so v13 may hold runtime-cached Admin modules under those paths and is deleted too. HDC-06
// rolls it to v15 with weekly-app.js?v=weekly-v14, so v14, which holds the weekly-v13 module and the page that loads it,
// is deleted as well. HDC-07 rolls it to v16: v15 may have been installed from still-fresh HTTP-cache copies, such as the
// page from before the HDC-06 deploy that loads weekly-v13, so v15 is deleted too. HDC-08 rolls it to v17 because v16
// may already contain runtime responses accepted from a still-fresh browser HTTP-cache copy. HDC-10 rolls it to v18 with
// weekly-app.js?v=weekly-v15, so v17, which holds the weekly-v14 module and the page that loads it, is deleted as well.
// HDC-11 rolls it to v19 with weekly-app.js?v=weekly-v16, survivor-app.js?v=6 and survivor-math.js?v=6, so v18, which
// holds the weekly-v15, survivor-app v5 and survivor-math v5 modules and the page that loads them, is deleted too.
// HDC-12 rolls it to v20 with weekly-app.js?v=weekly-v17, survivor-app.js?v=7, survivor-math.js?v=7, weekly.css premium-v3,
// survivor.css v4 and the new contest-rulings.js?v=1, so v19, which holds the modules, stylesheets and page they replace,
// is deleted too. HDC-14 rolls it to v21 with weekly-app.js?v=weekly-v18, survivor-app.js?v=8 and contest-rulings.js?v=2, so
// v20, which holds the weekly-v17, survivor-app v7 and contest-rulings v1 modules and the page that loads them, is deleted
// too. HDC-15 rolls it to v22 with weekly-app.js?v=weekly-v20 and survivor-app.js?v=9, so v21, which holds the weekly-v18 and
// survivor-app v8 modules and the page that loads them, is deleted too. The NFL-tie scoring change rolls it to v23 with
// weekly-app.js?v=weekly-v20 and public-math.js?v=3. Shareable cards roll it to v24 with weekly-app.js?v=weekly-v21,
// survivor-app.js?v=10 and the new share-card.js, share-ui.js and share.css, so v23, which holds the weekly-v20 and
// survivor-app v9 modules and the page that loads them, is deleted too. The Home dashboard rolls it to v25 with
// weekly-app.js?v=weekly-v22, survivor-app.js?v=11, share-card.js?v=2, share-ui.js?v=2 and the new home-dashboard.js and
// home-dashboard.css, so v24, which holds the modules they replace and the page that loads them, is deleted too. The V1.3 mobile
// UX rolls it to v26 with weekly-app.js?v=weekly-v23, survivor-app.js?v=12 and the new picks-mobile.js and picks-mobile.css, so
// v25, which holds the weekly-v22 and survivor-app v11 modules and the page that loads them, is deleted too. The V1.4 compact
// Picks UX rolls it to v27 with picks-mobile.js?v=2 and picks-mobile.css?v=2, so v26, which holds v=1 of both and the page that
// loads them, is deleted too. The V1.4 final polish rolls it to v28 with picks-mobile.js?v=3 and picks-mobile.css?v=3, so v27,
// which holds v=2 of both and the page that loads them, is deleted too. The V1.4 collapsible slate groups roll it to v29 with
// picks-mobile.js?v=4 and picks-mobile.css?v=4, so v28, which holds v=3 of both and the page that loads them, is deleted too.
// The V1.4 multi-select slates roll it to v30 with picks-mobile.js?v=5 and picks-mobile.css?v=5, so v29, which holds v=4 of both
// and the page that loads them, is deleted too. The season record rolls it to v31 with weekly-app.js?v=weekly-v24 and the new
// season-record.js and season-record.css, so v30, which holds the weekly-v23 module and the page that loads it, is deleted
// too. Only v31 is kept.
await hdc15('HDC-15 activation rollover',()=>assert.deepEqual(deleted,['pool-center-shell-v12','pool-center-shell-v13','pool-center-shell-v14','pool-center-shell-v15','pool-center-shell-v16','pool-center-shell-v17','pool-center-shell-v18','pool-center-shell-v19','pool-center-shell-v20','pool-center-shell-v21','pool-center-shell-v22','pool-center-shell-v23','pool-center-shell-v24','pool-center-shell-v25','pool-center-shell-v26','pool-center-shell-v27','pool-center-shell-v28','pool-center-shell-v29','pool-center-shell-v30'],'activation must delete v12 through v30 and keep only v31'));

const adminRequest={method:'GET',mode:'navigate',url:'https://example.test/nfl-pool/admin/survivor.html'};
let adminResponse;
const matchBefore=matchCalls.length;
listeners.fetch({request:adminRequest,respondWith:p=>{adminResponse=p}});
assert.equal(await adminResponse,okResponse);
assert.equal(matchCalls.length,matchBefore,'Admin navigation must not use a public-page fallback');

network=()=>{throw offline};
const publicRequest={method:'GET',mode:'navigate',url:'https://example.test/nfl-pool/?view=home'};
let publicResponse;
listeners.fetch({request:publicRequest,respondWith:p=>{publicResponse=p}});
assert.equal(await publicResponse,fallback,'offline public navigation should fall back to cached Pool Center shell');
assert(matchCalls.includes('./index.html'));

const page=path=>({method:'GET',mode:'navigate',url:`https://example.test${path}`});
const asset=path=>({method:'GET',mode:'no-cors',url:`https://example.test${path}`});
async function route(request){
  const seen=[fetchCalls.length,matchCalls.length,putCalls.length],initBefore=fetchInitCalls.length;
  let responded,result,error;
  listeners.fetch({request,respondWith:p=>{responded=p}});
  try{result=await responded}catch(err){error=err}
  return{result,error,fetched:fetchCalls.slice(seen[0]),fetchInit:fetchInitCalls.slice(initBefore),matched:matchCalls.slice(seen[1]),put:putCalls.slice(seen[2])};
}

// HDC-08. Model the browser HTTP cache separately from the origin. With ordinary default fetch semantics, a still-fresh
// response from the prior deployment wins. Managed runtime requests must instead use reload semantics, reach the NEW
// origin response, return it, and write only that NEW response into the active Cache API generation.
for(const request of [
  page('/nfl-pool/'),
  page('/nfl-pool/index.html'),
  page('/nfl-pool/?view=survivor'),
  page('/nfl-pool/?view=survivor&sw=4&season=2026'),
  asset('/nfl-pool/weekly-app.js?v=weekly-v17')
]){
  const stale=httpResponse(200),fresh=httpResponse(200);
  network=(_request,init)=>init?.cache==='reload'?fresh:stale;
  assert.equal(network(request),stale,`the modeled default-cache fetch for ${request.url} must receive the OLD HTTP-cache response`);
  const seen=await route(request);
  assert.equal(seen.result,fresh,`${request.url} must bypass the stale ordinary HTTP cache and return the NEW origin response`);
  assert.deepEqual(seen.fetched,[request]);
  assert.equal(seen.fetchInit.length,1);
  assert.equal(seen.fetchInit[0]?.cache,'reload',`${request.url} runtime fetch must force HTTP-cache reload semantics`);
  assert.deepEqual(seen.matched,[],'a successful fresh runtime response must not consult the Cache API fallback');
  assert.equal(seen.put.length,1,'a successful fresh runtime response must be cached');
  assert.equal(seen.put[0].request,request,'the fresh response must be cached under the originally requested resource');
  assert.equal(seen.put[0].response.cloneOf,fresh,'only the NEW origin response may be written into the active Cache API generation');
}

// A. HTTP 503 with the requested resource cached: its last-good copy wins over the error and the shell.
for(const request of [page('/nfl-pool/?view=survivor'),asset('/nfl-pool/weekly-app.js?v=weekly-v17')]){
  const lastGood=httpResponse(200),unavailable=httpResponse(503);
  cached.set(request.url,lastGood);
  network=()=>unavailable;
  const {result,matched,put}=await route(request);
  assert.equal(result,lastGood,`HTTP 503 for ${request.url} must serve its cached copy, not the error`);
  assert.deepEqual(matched,[request],'the requested resource is looked up before any configured fallback');
  assert.deepEqual(put,[],'an HTTP 503 must never be written to the cache');
  cached.delete(request.url);
}
{
  // B. HTTP 503 for a page that is not cached: the configured Pool Center shell fallback is served.
  const request=page('/nfl-pool/?view=weekly'),unavailable=httpResponse(503);
  network=()=>unavailable;
  const {result,matched,put}=await route(request);
  assert.equal(result,fallback,'HTTP 503 for an uncached page must fall back to the cached Pool Center shell');
  assert.deepEqual(matched,[request,'./index.html']);
  assert.deepEqual(put,[],'an HTTP 503 must never be written to the cache');
}
{
  // C. HTTP 503 with no cached copy and no configured fallback: the original response is returned as-is.
  const request=asset('/nfl-pool/slate.css?v=slate-v1'),unavailable=httpResponse(503);
  network=()=>unavailable;
  const {result,matched,put}=await route(request);
  assert.equal(result,unavailable,'with nothing cached the original HTTP 503 must be returned, not a replacement');
  assert.deepEqual(matched,[request]);
  assert.deepEqual(put,[],'an HTTP 503 must never be written to the cache');
}
{
  // C. The shell fallback is configured but not cached: the original response is still returned as-is.
  cached.delete('./index.html');
  const request=page('/nfl-pool/?view=weekly'),unavailable=httpResponse(503);
  network=()=>unavailable;
  const {result,matched,put}=await route(request);
  assert.equal(result,unavailable,'with neither the page nor the shell cached the original HTTP 503 must be returned');
  assert.deepEqual(matched,[request,'./index.html']);
  assert.deepEqual(put,[],'an HTTP 503 must never be written to the cache');
  cached.set('./index.html',fallback);
}
// D. HTTP 200: the network response itself is returned and a clone is cached under the request, as before.
for(const request of [page('/nfl-pool/?view=home'),asset('/nfl-pool/weekly-app.js?v=weekly-v17')]){
  const fresh=httpResponse(200);
  network=()=>fresh;
  const {result,matched,put}=await route(request);
  assert.equal(result,fresh,'a successful network response must be returned as-is');
  assert.equal(put.length,1,'a successful network response must be cached');
  assert.equal(put[0].request,request,'the successful response is cached under the requested resource');
  assert.equal(put[0].response.cloneOf,fresh,'the cache receives a clone of the successful response');
  assert.deepEqual(matched,[],'a successful network response does not consult the cache');
}
{
  // E. fetch throws with the requested resource cached: the cached copy is still served, before the shell.
  const request=page('/nfl-pool/?view=survivor'),lastGood=httpResponse(200);
  cached.set(request.url,lastGood);
  network=()=>{throw offline};
  const {result,matched,put}=await route(request);
  assert.equal(result,lastGood,'offline navigation must serve the cached requested page');
  assert.deepEqual(matched,[request]);
  assert.deepEqual(put,[]);
  cached.delete(request.url);
}
{
  // fetch throws with nothing cached and no configured fallback: the original network error still propagates.
  const request=asset('/nfl-pool/slate.css?v=slate-v1');
  network=()=>{throw offline};
  const {result,error,matched}=await route(request);
  assert.equal(error,offline,'an uncached offline request must reject with the original network error');
  assert.equal(result,undefined);
  assert.deepEqual(matched,[request]);
}
{
  // F. Admin navigation stays direct-network: neither an HTTP error nor an offline failure is replaced by a
  // cached copy or the public shell, even when both are available, and no Admin response is cached.
  const request=page('/nfl-pool/admin/'),unavailable=httpResponse(503),fresh=httpResponse(200);
  cached.set(request.url,httpResponse(200));
  network=()=>unavailable;
  let seen=await route(request);
  assert.equal(seen.result,unavailable,'Admin navigation must return the direct network response, even an HTTP error');
  assert.deepEqual(seen.fetched,[request]);
  assert.deepEqual(seen.matched,[],'Admin navigation must not consult the cache or the public-page fallback');
  assert.deepEqual(seen.put,[]);
  network=()=>{throw offline};
  seen=await route(request);
  assert.equal(seen.error,offline,'offline Admin navigation must fail rather than receive the public shell');
  assert.deepEqual(seen.matched,[]);
  network=()=>fresh;
  seen=await route(request);
  assert.equal(seen.result,fresh);
  assert.deepEqual(seen.matched,[]);
  assert.deepEqual(seen.put,[],'Admin navigation responses are never cached');
  cached.delete(request.url);
}
{
  // G. A public navigation the origin answers with a redirect reaches the worker as an opaqueredirect (status 0,
  // ok false). It is a redirect, not an HTTP error: the exact response is returned so the browser follows it, even
  // with the requested page and the Pool Center shell both cached; neither is consulted and nothing is cached.
  const request=page('/nfl-pool/?view=survivor'),lastGood=httpResponse(200);
  const redirect={type:'opaqueredirect',status:0,ok:false,clone:()=>({type:'opaqueredirect',status:0,ok:false,cloneOf:redirect})};
  cached.set(request.url,lastGood);
  assert.equal(cached.get(request.url),lastGood,'the requested page is cached for this regression');
  assert.equal(cached.get('./index.html'),fallback,'the Pool Center shell is cached for this regression');
  network=()=>redirect;
  let seen=await route(request);
  assert.equal(seen.result,redirect,'a public navigation redirect must be returned unchanged, not a cached page or the shell');
  assert.deepEqual(seen.fetched,[request]);
  assert.deepEqual(seen.matched,[],'a redirect must consult neither the requested page cache nor the ./index.html fallback');
  assert.deepEqual(seen.put,[],'a redirect must never be written to the cache');
  // With only the shell cached, the redirect is still not replaced by the ./index.html fallback.
  cached.delete(request.url);
  seen=await route(request);
  assert.equal(seen.result,redirect,'a public navigation redirect must not be replaced by the cached shell');
  assert.deepEqual(seen.matched,[]);
  assert.deepEqual(seen.put,[]);
  // A non-OK response that is not a redirect, such as an HTTP 404, still takes the HTTP error fallback.
  cached.set(request.url,lastGood);
  network=()=>Object.assign(httpResponse(404),{type:'basic'});
  seen=await route(request);
  assert.equal(seen.result,lastGood,'an HTTP 404 must still serve the cached copy of the requested page');
  assert.deepEqual(seen.matched,[request]);
  assert.deepEqual(seen.put,[]);
  cached.delete(request.url);
}

// Route boundary (RB). Pool Center is one document, /nfl-pool/ or /nfl-pool/index.html, whose views are selected by
// query string (?view=home, ?view=survivor, ...), never by pathname. index.html loads its CSS, JavaScript and icons by
// relative URL, so the shell renders only at those two paths. Any other navigation under the /nfl-pool/ scope is not a
// Pool Center route: it gets the exact network result, never a cached copy of itself or the ./index.html shell, and the
// worker neither reads nor writes the cache for it.
const opaqueRedirect=()=>{const response={type:'opaqueredirect',status:0,ok:false,clone:()=>({type:'opaqueredirect',status:0,ok:false,cloneOf:response})};return response};
const outcome=response=>response.type==='opaqueredirect'?'a redirect':`HTTP ${response.status}`;
const documentPaths=['/nfl-pool/','/nfl-pool/index.html','/nfl-pool/?view=home','/nfl-pool/?view=survivor','/nfl-pool/?view=survivor&sw=3&season=2026','/nfl-pool/index.html?view=picks'];
const invalidPaths=['/nfl-pool/assets/','/nfl-pool/foo','/nfl-pool/assets/missing/','/nfl-pool/not-a-route','/nfl-pool/assets/?view=home','/nfl-pool/foo?view=survivor&sw=3&season=2026','/nfl-pool/index.html/','/nfl-pool/assets/index.html'];
for(const path of documentPaths){
  // RB-A, RB-B, RB-C. Both document paths, with or without a query string, keep the HDC-02 navigation behavior.
  const request=page(path),lastGood=httpResponse(200);
  assert.equal(cached.get('./index.html'),fallback,'the Pool Center shell is cached for this regression');
  for(const status of [404,503]){
    // RB-K. An HTTP error serves the cached copy of the requested page, else the ./index.html shell, else the original
    // response; it is never cached.
    const failed=httpResponse(status);
    network=()=>failed;
    cached.set(request.url,lastGood);
    let seen=await route(request);
    assert.equal(seen.result,lastGood,`HTTP ${status} for ${path} must serve the cached copy of the requested page`);
    assert.deepEqual(seen.fetched,[request]);
    assert.deepEqual(seen.matched,[request],'the requested page is looked up before the shell');
    assert.deepEqual(seen.put,[],`HTTP ${status} must never be written to the cache`);
    cached.delete(request.url);
    seen=await route(request);
    assert.equal(seen.result,fallback,`HTTP ${status} for uncached ${path} must fall back to the cached Pool Center shell`);
    assert.deepEqual(seen.matched,[request,'./index.html']);
    assert.deepEqual(seen.put,[]);
    cached.delete('./index.html');
    seen=await route(request);
    assert.equal(seen.result,failed,`HTTP ${status} for ${path} with nothing cached must be returned as-is`);
    assert.deepEqual(seen.matched,[request,'./index.html']);
    assert.deepEqual(seen.put,[]);
    cached.set('./index.html',fallback);
  }
  // RB-L. A thrown fetch serves the cached copy of the requested page, else the shell, else rejects with the original
  // network error.
  network=()=>{throw offline};
  cached.set(request.url,lastGood);
  let seen=await route(request);
  assert.equal(seen.result,lastGood,`offline ${path} must serve the cached copy of the requested page`);
  assert.deepEqual(seen.matched,[request]);
  cached.delete(request.url);
  seen=await route(request);
  assert.equal(seen.result,fallback,`offline uncached ${path} must fall back to the cached Pool Center shell`);
  assert.deepEqual(seen.matched,[request,'./index.html']);
  cached.delete('./index.html');
  seen=await route(request);
  assert.equal(seen.error,offline,`offline ${path} with nothing cached must reject with the original network error`);
  assert.deepEqual(seen.matched,[request,'./index.html']);
  assert.deepEqual(seen.put,[]);
  cached.set('./index.html',fallback);
  // RB-M. A successful response is returned as-is and a clone is cached under the request.
  const fresh=httpResponse(200);
  network=()=>fresh;
  seen=await route(request);
  assert.equal(seen.result,fresh,`a successful ${path} response must be returned as-is`);
  assert.deepEqual(seen.matched,[]);
  assert.equal(seen.put.length,1,`a successful ${path} response must be cached`);
  assert.equal(seen.put[0].request,request);
  assert.equal(seen.put[0].response.cloneOf,fresh);
  // RB-N. A redirect is returned unchanged, even with the requested page cached, and is never cached.
  const redirect=opaqueRedirect();
  network=()=>redirect;
  cached.set(request.url,lastGood);
  seen=await route(request);
  assert.equal(seen.result,redirect,`a ${path} redirect must be returned unchanged`);
  assert.deepEqual(seen.matched,[]);
  assert.deepEqual(seen.put,[]);
  cached.delete(request.url);
}
{
  // RB-D, RB-F, RB-G, RB-H. The production-observed case: /nfl-pool/assets/ is a directory, not a Pool Center route.
  // Its HTTP 404 is returned unchanged whether the invalid URL itself, the ./index.html shell, both or neither are
  // cached; the worker calls neither caches.match nor cache.put for it.
  const request=page('/nfl-pool/assets/'),notFound=httpResponse(404);
  network=()=>notFound;
  for(const [state,urlCached,shellCached] of [
    ['the invalid URL and the shell both cached',true,true],
    ['only the invalid URL cached',true,false],
    ['only the ./index.html shell cached',false,true],
    ['nothing cached',false,false]
  ]){
    if(urlCached)cached.set(request.url,httpResponse(200));else cached.delete(request.url);
    if(shellCached)cached.set('./index.html',fallback);else cached.delete('./index.html');
    const seen=await route(request);
    assert.equal(seen.result,notFound,`HTTP 404 for /nfl-pool/assets/ with ${state} must be returned unchanged`);
    assert.deepEqual(seen.fetched,[request]);
    assert.deepEqual(seen.matched,[],`/nfl-pool/assets/ with ${state} must not call caches.match`);
    assert.deepEqual(seen.put,[],`/nfl-pool/assets/ with ${state} must not call cache.put`);
  }
  cached.delete(request.url);
  cached.set('./index.html',fallback);
}
for(const path of invalidPaths){
  // RB-E, RB-C, RB-H. Every invalid public pathname, nested or not, with or without a query string, and near-misses of
  // the two document paths get the exact network result even with their own URL and the shell cached.
  const request=page(path);
  cached.set(request.url,httpResponse(200));
  assert.equal(cached.get('./index.html'),fallback,'the Pool Center shell is cached for this regression');
  for(const response of [httpResponse(404),httpResponse(500),httpResponse(503),opaqueRedirect()]){
    network=()=>response;
    const seen=await route(request);
    assert.equal(seen.result,response,`${outcome(response)} for ${path} must be returned unchanged`);
    assert.deepEqual(seen.fetched,[request]);
    assert.deepEqual(seen.matched,[],`${path} is not a Pool Center route and must not call caches.match`);
    assert.deepEqual(seen.put,[],`${path} is not a Pool Center route and must not call cache.put`);
  }
  // RB-I. A successful response is returned directly and is not cached by this worker.
  const fresh=httpResponse(200);
  network=()=>fresh;
  let seen=await route(request);
  assert.equal(seen.result,fresh,`a successful ${path} response must be returned as-is`);
  assert.deepEqual(seen.matched,[]);
  assert.deepEqual(seen.put,[],`a successful ${path} response must not be cached by this worker`);
  // RB-J. A thrown fetch propagates the original network failure; no cached copy or shell replaces it.
  network=()=>{throw offline};
  seen=await route(request);
  assert.equal(seen.error,offline,`offline ${path} must reject with the original network error`);
  assert.equal(seen.result,undefined);
  assert.deepEqual(seen.fetched,[request]);
  assert.deepEqual(seen.matched,[]);
  assert.deepEqual(seen.put,[]);
  cached.delete(request.url);
}
for(const path of ['/nfl-pool/admin','/nfl-pool/admin/','/nfl-pool/admin/survivor.html?season=2026']){
  // RB-O. Admin navigation stays direct-network: an HTTP 404 is returned unchanged with the Admin page and the shell
  // cached, and a successful response is not cached.
  const request=page(path),notFound=httpResponse(404),fresh=httpResponse(200);
  cached.set(request.url,httpResponse(200));
  network=()=>notFound;
  let seen=await route(request);
  assert.equal(seen.result,notFound,`Admin ${path} must return the direct network response`);
  assert.deepEqual(seen.fetched,[request]);
  assert.deepEqual(seen.matched,[],'Admin navigation must not consult the cache or the public shell');
  assert.deepEqual(seen.put,[]);
  network=()=>fresh;
  seen=await route(request);
  assert.equal(seen.result,fresh);
  assert.deepEqual(seen.matched,[]);
  assert.deepEqual(seen.put,[],'Admin navigation responses are never cached');
  cached.delete(request.url);
}
for(const path of ['/nfl-pool/style.css?v=premium-v3','/nfl-pool/pwa.js?v=1','/nfl-pool/assets/pool-center-icon.svg','/nfl-pool/manifest.webmanifest']){
  // RB-P. Public static assets keep networkFirst with their own cached copy as the only fallback: an HTTP 404 or a
  // thrown fetch serves the cached copy, an uncached 404 is returned as-is (never the shell), and a success is cached.
  const request=asset(path),lastGood=httpResponse(200),notFound=httpResponse(404),fresh=httpResponse(200);
  cached.set(request.url,lastGood);
  network=()=>notFound;
  let seen=await route(request);
  assert.equal(seen.result,lastGood,`HTTP 404 for ${path} must serve its cached copy`);
  assert.deepEqual(seen.matched,[request]);
  assert.deepEqual(seen.put,[]);
  network=()=>{throw offline};
  seen=await route(request);
  assert.equal(seen.result,lastGood,`offline ${path} must serve its cached copy`);
  assert.deepEqual(seen.matched,[request]);
  cached.delete(request.url);
  network=()=>notFound;
  seen=await route(request);
  assert.equal(seen.result,notFound,`HTTP 404 for uncached ${path} must be returned as-is, never the shell`);
  assert.deepEqual(seen.matched,[request]);
  network=()=>fresh;
  seen=await route(request);
  assert.equal(seen.result,fresh);
  assert.equal(seen.put.length,1,`a successful ${path} response must be cached`);
  assert.equal(seen.put[0].request,request);
}

// Admin boundary (AB). Admin is production write-capable, so the worker never decides that an older copy of an Admin page,
// module or stylesheet may stand in for its current network representation. Every same-origin GET whose pathname is
// exactly /nfl-pool/admin or begins /nfl-pool/admin/ is direct network whatever its request mode, file extension or query
// string: the worker calls fetch(request) once and returns exactly what it yields, an HTTP error included, lets a thrown
// fetch reject with the original error, and never calls caches.match or cache.put for it, even with a copy of that Admin
// resource and the ./index.html shell both cached. The boundary is the request's own pathname: the shared public resources
// an Admin page loads, and paths that merely begin with "admin", keep the existing public routing.
const adminLoad=(path,mode)=>({method:'GET',mode,url:`https://example.test${path}`,referrer:'https://example.test/nfl-pool/admin/'});
async function assertDirectNetwork(request,label){
  cached.set(request.url,httpResponse(200));
  assert.equal(cached.get('./index.html'),fallback,'the Pool Center shell is cached for this regression');
  for(const response of [httpResponse(200),httpResponse(404),httpResponse(500),httpResponse(503),opaqueRedirect()]){
    network=()=>response;
    const seen=await route(request);
    assert.equal(seen.result,response,`${outcome(response)} for Admin ${label} must be returned exactly, never a cached copy`);
    assert.equal(seen.fetched.length,1,`Admin ${label} must be fetched from the network once`);
    assert.equal(seen.fetched[0],request,`Admin ${label} must be fetched as requested`);
    assert.equal(seen.fetchInit.length,1);
    assert.equal(seen.fetchInit[0],undefined,`Admin ${label} must keep ordinary direct-network fetch semantics`);
    assert.deepEqual(seen.matched,[],`Admin ${label} must not call caches.match`);
    assert.deepEqual(seen.put,[],`Admin ${label} must not call cache.put`);
  }
  network=()=>{throw offline};
  const seen=await route(request);
  assert.equal(seen.error,offline,`offline Admin ${label} must reject with the original network error, never a cached copy`);
  assert.equal(seen.result,undefined);
  assert.equal(seen.fetched.length,1);
  assert.deepEqual(seen.matched,[],`offline Admin ${label} must not call caches.match`);
  assert.deepEqual(seen.put,[]);
  cached.delete(request.url);
}
async function assertNetworkFirst(request,label){
  const lastGood=httpResponse(200),notFound=httpResponse(404),fresh=httpResponse(200);
  cached.set(request.url,lastGood);
  for(const response of [httpResponse(404),httpResponse(503)]){
    network=()=>response;
    const seen=await route(request);
    assert.equal(seen.result,lastGood,`${outcome(response)} for ${label} must still serve its cached copy`);
    assert.deepEqual(seen.matched,[request]);
    assert.deepEqual(seen.put,[]);
  }
  network=()=>{throw offline};
  let seen=await route(request);
  assert.equal(seen.result,lastGood,`offline ${label} must still serve its cached copy`);
  assert.deepEqual(seen.matched,[request]);
  cached.delete(request.url);
  network=()=>notFound;
  seen=await route(request);
  assert.equal(seen.result,notFound,`HTTP 404 for uncached ${label} must be returned as-is, never the shell`);
  assert.deepEqual(seen.matched,[request]);
  network=()=>fresh;
  seen=await route(request);
  assert.equal(seen.result,fresh);
  assert.deepEqual(seen.matched,[]);
  assert.equal(seen.put.length,1,`a successful ${label} response must still be cached`);
  assert.equal(seen.put[0].request,request);
  assert.equal(seen.put[0].response.cloneOf,fresh);
}
for(const [url,mode] of [
  ['/nfl-pool/admin/admin.js?v=10','cors'],                  // module script of admin/index.html (Pick'em Admin)
  ['/nfl-pool/admin/parser-core.js?v=11','cors'],            // imported by admin.js
  ['/nfl-pool/admin/survivor-admin.js?v=3','cors'],          // module script of admin/survivor.html (Survivor Admin)
  ['/nfl-pool/admin/survivor-parser.js?v=3','cors'],         // imported by survivor-admin.js and survivor-publish-checks.js
  ['/nfl-pool/admin/survivor-publish-checks.js?v=2','cors'], // imported by survivor-admin.js
  ['/nfl-pool/admin/admin.css?v=premium-v3','no-cors']       // stylesheet of both Admin pages
]){
  // AB-A, AB-B, AB-C. The current Admin module or stylesheet URL, in the mode its page requests it: a success is not
  // cached, an HTTP 404/500/503 is not replaced by the cached copy, and a thrown fetch is not answered from the cache.
  await assertDirectNetwork(adminLoad(url,mode),url);
  // AB-D. Only the pathname decides: another version, or no query string at all, routes identically.
  const pathname=url.slice(0,url.indexOf('?'));
  for(const other of [`${pathname}?v=999`,pathname])await assertDirectNetwork(adminLoad(other,mode),other);
  // AB-E. So does every other request mode, a navigation to the file included.
  for(const other of ['cors','no-cors','same-origin','navigate'].filter(m=>m!==mode))await assertDirectNetwork(adminLoad(url,other),`${url} (${other})`);
}
for(const path of ['/nfl-pool/admin','/nfl-pool/admin/','/nfl-pool/admin/index.html','/nfl-pool/admin/survivor.html']){
  // AB-F. Admin page navigations keep their direct-network behavior, and a non-navigation request for the same Admin
  // path is direct network too instead of reaching the public static-resource cache.
  await assertDirectNetwork(page(path),`${path} navigation`);
  await assertDirectNetwork(adminLoad(path,'cors'),path);
}
for(const path of ['/nfl-pool/administrator/','/nfl-pool/admin-old.js','/nfl-pool/admin2/','/nfl-pool/admin.js?v=10','/nfl-pool/assets/nfl-pool/admin/admin.js']){
  // AB-G. The gate has a path boundary and is anchored at the start of the pathname: siblings that merely begin with
  // "admin", an Admin-named file outside the directory and a path that nests the Admin directory deeper are not Admin.
  // As subresources they keep networkFirst; as navigations they stay non-document routes with the exact network result.
  await assertNetworkFirst(asset(path),path);
  const request=page(path),notFound=httpResponse(404);
  cached.set(request.url,httpResponse(200));
  network=()=>notFound;
  const seen=await route(request);
  assert.equal(seen.result,notFound,`${path} navigation is not a Pool Center route: its HTTP 404 must be returned unchanged`);
  assert.deepEqual(seen.fetched,[request]);
  assert.deepEqual(seen.matched,[]);
  assert.deepEqual(seen.put,[]);
  cached.delete(request.url);
}
for(const [path,mode] of [
  ['/nfl-pool/style.css?v=premium-v3','no-cors'],
  ['/nfl-pool/slate.css?v=slate-v1','no-cors'],
  ['/nfl-pool/score-feed-proxy.js?v=2','no-cors'],
  ['/nfl-pool/pwa.js?v=1','no-cors'],
  ['/nfl-pool/assets/pool-center-icon.svg','no-cors'],
  ['/nfl-pool/manifest.webmanifest','cors'],
  ['/nfl-pool/survivor-math.js?v=4','cors']                  // imported by admin/survivor-publish-checks.js
]){
  // AB-H. The boundary is the request's own pathname, never the page that asked for it: the shared public resources the
  // Admin pages load keep networkFirst with their own cached copy as the only fallback.
  await assertNetworkFirst(adminLoad(path,mode),`${path} requested by an Admin page`);
}
{
  // AB-I. An Admin path that appears only in the query string does not make a public request Admin: the public asset
  // keeps networkFirst and the public document keeps the HDC-02 shell fallback.
  await assertNetworkFirst(asset('/nfl-pool/style.css?v=premium-v3&from=/nfl-pool/admin/'),'a public asset with an Admin path in its query');
  const request=page('/nfl-pool/?view=home&from=/nfl-pool/admin/'),unavailable=httpResponse(503);
  network=()=>unavailable;
  const seen=await route(request);
  assert.equal(seen.result,fallback,'an Admin path in the query string must not take a public document out of the shell fallback');
  assert.deepEqual(seen.matched,[request,'./index.html']);
  assert.deepEqual(seen.put,[]);
}
for(const request of [
  {method:'POST',mode:'cors',url:'https://example.test/nfl-pool/admin/admin.js?v=10'},
  {method:'GET',mode:'cors',url:'https://cdn.example/nfl-pool/admin/admin.js?v=10'}
]){
  // AB-J. The gate runs after the existing GET and same-origin checks: a non-GET request and another origin's Admin-shaped
  // path are still left to the browser, untouched by the worker.
  network=()=>okResponse;
  const seen=await route(request);
  assert.deepEqual(seen.fetched,[],`${request.method} ${request.url} must not be handled by the worker`);
  assert.equal(seen.result,undefined);
  assert.deepEqual(seen.matched,[]);
  assert.deepEqual(seen.put,[]);
}
for(const [path,mode] of [
  ['/nfl-pool/admin/sub/path/module.js','cors'],
  ['/nfl-pool/admin/sub/path/module.js?v=1','cors'],
  ['/nfl-pool/admin/sub/path/theme.css?v=1','no-cors'],
  ['/nfl-pool/admin/sub/path/icon.svg','no-cors'],
  ['/nfl-pool/admin/sub/','cors'],
  ['/nfl-pool/admin/sub/path/module.js','navigate'],
  ['/nfl-pool/admin/sub/','navigate']
]){
  // AB-K. Every depth below /nfl-pool/admin/ is Admin: a nested module, stylesheet, icon or directory, requested as a
  // subresource or navigated to, is direct network exactly like a top-level Admin file, with its own stale copy and the
  // shell both cached.
  await assertDirectNetwork(adminLoad(path,mode),`${path} (${mode})`);
}
async function assertExactNavigation(path){
  const request=page(path),notFound=httpResponse(404);
  cached.set(request.url,httpResponse(200));
  network=()=>notFound;
  const seen=await route(request);
  assert.equal(seen.result,notFound,`${path} navigation is not a Pool Center route: its HTTP 404 must be returned unchanged`);
  assert.deepEqual(seen.fetched,[request]);
  assert.deepEqual(seen.matched,[]);
  assert.deepEqual(seen.put,[]);
  cached.delete(request.url);
}
for(const path of ['/nfl-pool/admin.css','/nfl-pool/admin.css?v=premium-v3']){
  // AB-L. A stylesheet beside the Admin directory whose name merely begins with "admin" is not the Admin stylesheet
  // (/nfl-pool/admin/admin.css): as a subresource it keeps networkFirst with its own cached copy as the only fallback,
  // and as a navigation it keeps the exact network result.
  await assertNetworkFirst(asset(path),path);
  await assertExactNavigation(path);
}
for(const path of ['/nfl-pool/administrator','/nfl-pool/administer','/nfl-pool/admin-old']){
  // AB-M. Extensionless siblings that merely begin with "admin" are not Admin. An Admin path is always answered with
  // fetch(request); these are not static resources either, so in every subresource mode the worker still leaves them to
  // the browser, even with a copy of them cached, and as navigations they keep the exact network result.
  for(const mode of ['cors','no-cors','same-origin']){
    const request={...asset(path),mode};
    cached.set(request.url,httpResponse(200));
    network=()=>okResponse;
    const seen=await route(request);
    assert.deepEqual(seen.fetched,[],`${path} (${mode}) is not Admin and must not be answered by the worker`);
    assert.equal(seen.result,undefined);
    assert.deepEqual(seen.matched,[]);
    assert.deepEqual(seen.put,[]);
    cached.delete(request.url);
  }
  await assertExactNavigation(path);
}

// Noncanonical Admin paths (NC). GitHub Pages also serves the Admin directory at spellings other than /nfl-pool/admin/:
// it decodes each %XX escape once, merges repeated slashes and then removes dot segments, so /nfl-pool//admin/,
// /nfl-pool///admin/, /nfl-pool/%61dmin/, /nfl-pool/a%64min/, /nfl-pool%2Fadmin/ and /nfl-pool/x%2F..%2Fadmin/ all return
// the real Admin page and modules (checked against production with read-only GETs). An Admin page opened at such a path
// loads its modules and stylesheet relative to it, under the same spelling. Every such request is Admin and gets exactly
// the direct-network behavior of the canonical path, fetched as it was made; paths that only look similar, and the shared
// public resources such a page loads, keep their existing routing.
const ncLoad=(path,mode,referrer='/nfl-pool//admin/')=>({method:'GET',mode,url:`https://example.test${path}`,referrer:`https://example.test${referrer}`});
const allModes=['navigate','cors','no-cors','same-origin'];
{
  // NC-A. The production defect. With a stale copy of the Pick'em Admin module cached under the spelling its page at
  // /nfl-pool//admin/ requests, a success must be returned without being cached, and an HTTP 503 must be returned as the
  // 503 itself, never answered with the stale copy of write-capable Admin code.
  const request=ncLoad('/nfl-pool//admin/admin.js?v=10','cors'),stale=httpResponse(200),fresh=httpResponse(200),unavailable=httpResponse(503);
  const answered=response=>response===stale?'the stale cached copy':response===fresh?'the network HTTP 200':response===unavailable?'the network HTTP 503':'another response';
  cached.set(request.url,stale);
  network=()=>fresh;
  const healthy=await route(request);
  network=()=>unavailable;
  const failed=await route(request);
  cached.delete(request.url);
  assert.deepEqual({
    'HTTP 200 answered with':answered(healthy.result),'HTTP 200 cache.put calls':healthy.put.length,
    'HTTP 503 answered with':answered(failed.result),'HTTP 503 caches.match calls':failed.matched.length
  },{
    'HTTP 200 answered with':'the network HTTP 200','HTTP 200 cache.put calls':0,
    'HTTP 503 answered with':'the network HTTP 503','HTTP 503 caches.match calls':0
  },'/nfl-pool//admin/admin.js?v=10 is Admin: it must be direct network, never cached and never answered from the cache');
}
for(const path of ['/nfl-pool//admin/','/nfl-pool//admin/admin.js?v=10','/nfl-pool///admin/parser-core.js?v=11']){
  // NC-B. The repeated-slash Admin directory and the modules its page loads, in every request mode: a success is not
  // cached, an HTTP 404/500/503 or a redirect is returned exactly and a thrown fetch rejects, with a stale copy of the
  // resource and the shell both cached. Two slashes or three make no difference.
  for(const mode of allModes)await assertDirectNetwork(ncLoad(path,mode),`${path} (${mode})`);
}
for(const path of ['/nfl-pool/%61dmin/','/nfl-pool/%61dmin/admin.js?v=10','/nfl-pool/a%64min/','/nfl-pool/a%64min/parser-core.js?v=11']){
  // NC-C. A percent-encoded letter of "admin" names the same directory, in every request mode, for the directory itself
  // and for its modules alike.
  for(const mode of allModes)await assertDirectNetwork(ncLoad(path,mode,'/nfl-pool/%61dmin/'),`${path} (${mode})`);
}
for(const prefix of [
  '/nfl-pool//admin/','/nfl-pool///admin/','/nfl-pool////admin/','//nfl-pool/admin/','/nfl-pool//admin//',
  '/nfl-pool/%61dmin/','/nfl-pool/a%64min/','/nfl-pool/%61%64%6D%69%6E/','/nfl-pool/%61%64%6d%69%6e/',
  '/nfl-pool%2Fadmin/','/nfl-pool/admin%2F','/nfl-pool%2F%2Fadmin%2F','/nfl-pool/.%2Fadmin/',
  '/nfl-pool/x%2F..%2Fadmin/','/nfl-pool/x%2F%2E%2E%2Fadmin/','/nfl-pool/x//..%2Fadmin/'
]){
  // NC-D. Every current Admin page, module and stylesheet, in the mode its page requests it, under each spelling Pages
  // resolves to /nfl-pool/admin/: repeated slashes anywhere, encoded letters in either hex case, an encoded slash, an
  // encoded single-dot segment, and an encoded dot-dot segment that climbs back into the Admin directory (Pages merges
  // repeated slashes before removing it).
  for(const [file,mode] of [
    ['index.html','navigate'],['survivor.html','navigate'],['admin.css?v=premium-v3','no-cors'],
    ['admin.js?v=10','cors'],['parser-core.js?v=11','cors'],['survivor-admin.js?v=3','cors'],
    ['survivor-parser.js?v=3','cors'],['survivor-publish-checks.js?v=2','cors']
  ])await assertDirectNetwork(ncLoad(prefix+file,mode,prefix),`${prefix}${file} (${mode})`);
}
for(const path of ['/nfl-pool//admin/%E0%A4%A.js','/nfl-pool/%61dmin/%ZZ.js','/nfl-pool/a%64min/%','/nfl-pool//admin/%C3.css']){
  // NC-E. A malformed escape (a % without two hex digits after it, or an incomplete UTF-8 sequence) is one that
  // decodeURIComponent cannot decode. It must never throw out of the fetch handler: it stays literal text and the rest of
  // the path is still classified, so a request inside the Admin directory stays Admin and direct network (Pages answers
  // such a path HTTP 400, which reaches the page exactly) ...
  for(const mode of ['cors','navigate'])await assertDirectNetwork(ncLoad(path,mode),`${path} (${mode})`);
}
for(const path of ['/nfl-pool/%ZZ/style.css','/nfl-pool//%E0%A4%A.css','/nfl-pool/adm%ZZin/admin.js','/nfl-pool/%61dm%ZZin/x.js']){
  // ... while a malformed escape anywhere else, including inside what would be the "admin" segment, does not make a
  // public request Admin: as a subresource it keeps networkFirst, and as a navigation the exact network result.
  await assertNetworkFirst(asset(path),path);
  await assertExactNavigation(path);
}
for(const path of [
  '/nfl-pool//administrator/','/nfl-pool//admin-old.js','/nfl-pool//admin2/',
  '/nfl-pool/%61dministrator/','/nfl-pool/%61dmin-old.js','/nfl-pool/%61dmin2/',
  '/nfl-pool/%2561dmin/admin.js?v=10','/nfl-pool/Admin/admin.js?v=10','/nfl-pool/admin%5Cadmin.js?v=10',
  '/nfl-pool//..%2Fadmin/admin.js?v=10','/nfl-pool/admin%2F..%2Fstyle.css?v=premium-v3'
]){
  // NC-F. Normalization does not widen the boundary. Siblings that merely begin with "admin" stay public however they are
  // spelled, and so do the spellings Pages itself does not resolve into the Admin directory: a double-encoded escape
  // (decoded once, it is %61dmin), another letter case, an encoded backslash, a dot segment that climbs out of /nfl-pool/
  // before "admin" (the slashes merge first, so it lands on /admin/) and one that climbs out of the Admin directory to a
  // public file. As subresources they keep networkFirst with their own cached copy as the only fallback, and as
  // navigations the exact network result.
  await assertNetworkFirst(asset(path),path);
  await assertExactNavigation(path);
}
for(const query of ['from=/nfl-pool//admin/','from=/nfl-pool/%61dmin/','from=%2Fnfl-pool%2F%2Fadmin%2F']){
  // NC-G. A noncanonical Admin spelling that appears only in the query string does not make a public request Admin: the
  // public asset keeps networkFirst and the public document keeps the HDC-02 shell fallback.
  await assertNetworkFirst(asset(`/nfl-pool/style.css?v=premium-v3&${query}`),`a public asset with ${query} in its query`);
  const request=page(`/nfl-pool/?view=home&${query}`),unavailable=httpResponse(503);
  network=()=>unavailable;
  const seen=await route(request);
  assert.equal(seen.result,fallback,`${query} in the query string must not take a public document out of the shell fallback`);
  assert.deepEqual(seen.matched,[request,'./index.html']);
  assert.deepEqual(seen.put,[]);
}
for(const request of [
  {method:'POST',mode:'cors',url:'https://example.test/nfl-pool//admin/admin.js?v=10'},
  {method:'POST',mode:'navigate',url:'https://example.test/nfl-pool/%61dmin/'},
  {method:'GET',mode:'cors',url:'https://cdn.example/nfl-pool//admin/admin.js?v=10'},
  {method:'GET',mode:'cors',url:'https://cdn.example/nfl-pool/%61dmin/admin.js?v=10'}
]){
  // NC-H. Normalization runs after the existing GET and same-origin checks: a non-GET request and another origin's
  // noncanonical Admin-shaped path are still left to the browser, untouched by the worker.
  network=()=>okResponse;
  const seen=await route(request);
  assert.deepEqual(seen.fetched,[],`${request.method} ${request.url} must not be handled by the worker`);
  assert.equal(seen.result,undefined);
  assert.deepEqual(seen.matched,[]);
  assert.deepEqual(seen.put,[]);
}
for(const [path,mode,referrer] of [
  ['/nfl-pool//style.css?v=premium-v3','no-cors','/nfl-pool//admin/'],
  ['/nfl-pool//slate.css?v=slate-v1','no-cors','/nfl-pool//admin/'],
  ['/nfl-pool//score-feed-proxy.js?v=2','no-cors','/nfl-pool//admin/'],
  ['/nfl-pool//pwa.js?v=1','no-cors','/nfl-pool//admin/'],
  ['/nfl-pool//assets/pool-center-icon.svg','no-cors','/nfl-pool//admin/'],
  ['/nfl-pool//manifest.webmanifest','cors','/nfl-pool//admin/'],
  ['/nfl-pool//survivor-math.js?v=4','cors','/nfl-pool//admin/survivor-publish-checks.js?v=2'],
  ['/nfl-pool///style.css?v=premium-v3','no-cors','/nfl-pool///admin/'],
  ['/nfl-pool///survivor-math.js?v=4','cors','/nfl-pool///admin/survivor-publish-checks.js?v=2'],
  ['/nfl-pool/style.css?v=premium-v3','no-cors','/nfl-pool/%61dmin/'],
  ['/nfl-pool/slate.css?v=slate-v1','no-cors','/nfl-pool/%61dmin/'],
  ['/nfl-pool/score-feed-proxy.js?v=2','no-cors','/nfl-pool/%61dmin/'],
  ['/nfl-pool/pwa.js?v=1','no-cors','/nfl-pool/%61dmin/'],
  ['/nfl-pool/survivor-math.js?v=4','cors','/nfl-pool/%61dmin/survivor-publish-checks.js?v=2'],
  ['/nfl-pool/manifest.webmanifest','cors','/nfl-pool/%61dmin/'],
  ['/nfl-pool/weekly-app.js?v=weekly-v17','cors','/nfl-pool/'],
  ['/nfl-pool/assets/pool-center-icon-192.svg','no-cors','/nfl-pool/'],
  ['/nfl-pool/assets/pool-center-icon-512.svg','no-cors','/nfl-pool/']
]){
  // NC-I. The shared public resources a noncanonical Admin page loads are not Admin: by ../ from /nfl-pool//admin/ they
  // keep the repeated slash, from /nfl-pool/%61dmin/ they are the canonical public files. Like the rest of the public
  // static shell they keep networkFirst with their own cached copy as the only fallback.
  await assertNetworkFirst(ncLoad(path,mode,referrer),`${path} requested by ${referrer}`);
}
for(const path of ['/nfl-pool//','/nfl-pool//index.html','/nfl-pool///?view=home','/nfl-pool/%69ndex.html','/nfl-pool/index%2Ehtml']){
  // NC-J. Only the Admin gate reads the normalized path. The Pool Center document is still exactly /nfl-pool/ or
  // /nfl-pool/index.html as written (its relative assets resolve only there), so another spelling of either is not a
  // document path: it gets the exact network result, never the shell or a cached copy, and nothing is cached for it.
  const request=page(path);
  cached.set(request.url,httpResponse(200));
  assert.equal(cached.get('./index.html'),fallback,'the Pool Center shell is cached for this regression');
  for(const response of [httpResponse(404),httpResponse(503),httpResponse(200)]){
    network=()=>response;
    const seen=await route(request);
    assert.equal(seen.result,response,`${outcome(response)} for ${path} must be returned unchanged`);
    assert.deepEqual(seen.fetched,[request]);
    assert.deepEqual(seen.matched,[],`${path} is not a document path and must not call caches.match`);
    assert.deepEqual(seen.put,[],`${path} is not a document path and must not call cache.put`);
  }
  network=()=>{throw offline};
  const seen=await route(request);
  assert.equal(seen.error,offline,`offline ${path} must reject with the original network error, never the shell`);
  assert.deepEqual(seen.matched,[]);
  cached.delete(request.url);
}
for(const path of ['/nfl-pool/admin/x%2F..%2F..%2Fstyle.css?v=premium-v3','/nfl-pool/admin/%2E%2E%2Fslate.css?v=slate-v1','/nfl-pool/admin/..%2F..%2Findex.html']){
  // NC-K. Normalization only adds Admin spellings and never removes one: a pathname that begins /nfl-pool/admin/ as
  // written stays Admin, as HDC-05 made it, even where an encoded dot segment reads it out of the Admin directory (Pages
  // answers the first with the public stylesheet). It is direct network in every request mode, never a cached copy.
  for(const mode of allModes)await assertDirectNetwork(ncLoad(path,mode,'/nfl-pool/admin/'),`${path} (${mode})`);
}
// Every cache the worker opened, at install and before each runtime cache.put above, is pool-center-shell-v24.
assert.equal(opened.length,1+putCalls.length,'install and each runtime cache.put open the shell cache once');
await hdc15('HDC-15 runtime cache generation',()=>assert.deepEqual([...new Set(opened)],['pool-center-shell-v31'],'the worker must write only to pool-center-shell-v31'));

// ---- HDC-12 version discipline. Each precached asset is checked against the bytes and version it had in
// pool-center-shell-v19 (main 8caafa6): an asset whose bytes changed is requested at a new version, an asset whose bytes did
// not change keeps its version (no unrelated bump), a new asset carries an explicit version, and any change to the shell's
// contents rolls the shell cache. The page, the worker and the public modules reference each shell asset at exactly its
// precached version and at no other.
{
  const {createHash}=await import('node:crypto');
  const bytes=path=>{try{return readFileSync(new URL(`./${path}`,import.meta.url))}catch{return null}};
  const sha=path=>{const b=bytes(path);return SEASON_RECORD.before[path]??(b?createHash('sha256').update(b).digest('hex'):null)};
  const V19={
    'index.html':[null,'f1eb28a1d4a3dff17638f0842846e5bc9dad4bdea39cd9fa6eb1123f1ec308c7'],
    'style.css':['premium-v3','83cce4ed122a251791d3f272b9cf5bed94c849dac9a0ad74d39bef784dcdf815'],
    'slate.css':['slate-v1','58f87ea913d974f98f9bab54c1c3d74bd608f723b47fe491128d96016937abdb'],
    'weekly.css':['premium-v2','93125860c48b3cbeed37419fe04a375a02130e90647c629e53def1db804107ab'],
    'weekly-app.js':['weekly-v16','b95b5bb5e124f211bd76e1b65eab1dc94ae6ada109ff781431fd93a7b2263112'],
    'public-math.js':['2','1dd847931f83cc021341a657b8913eab208a8ab62721705b5cf4cd0803cc79db'],
    'survivor.css':['3','6f3da84a8772d14ba35bbade0c83168a0715a1019d58ae97d8ad35685d73c396'],
    'survivor-app.js':['6','460f7acae675c983911831022bbd4790faab28a687ce15956f30b4b609d6b7ef'],
    'survivor-math.js':['6','505b10a7c67b53144ddd72d30b88920a6d80b30bef06b98b510c6835a3c507aa'],
    'score-feed-proxy.js':['2','b13635d4706099c67272b8ae739e9a363b21342bb2a87af1581847dc936747b7'],
    'pwa.js':['1','febf3af70464731d65d56beb3a88ee5f8587808eeebf52f97b06211d47bb34da'],
    'manifest.webmanifest':[null,'b6508c471231b597c8296084d4749d9004fe07cb33247a2e52e57775c35d53cf'],
    'assets/pool-center-icon.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3'],
    'assets/pool-center-icon-192.svg':[null,'7cbd4c5a5fc061fb572e4b6e284ced95310da3d8a46c538c5ba3717d2d8a86e9'],
    'assets/pool-center-icon-512.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3']
  };
  const cacheName=source.match(/const CACHE='([^']+)'/)?.[1];
  const entries=precached.map(url=>{const u=new URL(url),path=u.pathname.replace('/nfl-pool/','')||'index.html';return{url,path,version:u.searchParams.get('v')}});
  await hdc12('HDC-12 changed bytes roll the version, unchanged bytes keep it',()=>{
    const problems=[];
    for(const {path,version} of entries){
      const before=V19[path];
      if(!before){if(!version)problems.push(`${path} is new to the shell and must carry an explicit version`);continue}
      const changed=sha(path)!==before[1];
      if(before[0]===null)continue; // unversioned (the page, the manifest, the icons): only the shell cache can roll
      if(changed&&version===before[0])problems.push(`${path} changed but is still precached at v=${version}`);
      if(!changed&&version!==before[0])problems.push(`${path} is unchanged but its version moved from v=${before[0]} to v=${version}`);
    }
    assert.deepEqual(problems,[]);
  });
  await hdc12('HDC-12 shell cache rolls when shell contents change',()=>{
    const shellChanged=entries.some(({path})=>!V19[path]||sha(path)!==V19[path][1])||Object.keys(V19).some(path=>!entries.some(e=>e.path===path));
    assert(shellChanged,'HDC-12 changes the shell');
    assert.notEqual(cacheName,'pool-center-shell-v19','a changed shell must not reuse pool-center-shell-v19');
  });
  await hdc12('HDC-12 references match the precache exactly',()=>{
    const shellVersion=new Map(entries.map(e=>[e.path,e.version]));
    const refs=[...index.matchAll(/(?:src|href)="([^":]+?\.(?:js|css)(?:\?[^"]*)?)"/g)].map(m=>['index.html',m[1]]);
    for(const file of ['weekly-app.js','survivor-app.js','survivor-math.js','contest-rulings.js','public-math.js']){
      const text=bytes(file)?.toString('utf8');
      if(text)for(const m of text.matchAll(/(?:from|import)\s*\(?\s*'(\.\/[^']+)'/g))refs.push([file,m[1]]);
    }
    for(const app of ['weekly-app.js','survivor-app.js'])
      assert(refs.some(([from,ref])=>from===app&&/^\.\/contest-rulings\.js\?v=\d+$/.test(ref)),`${app} must import the versioned ./contest-rulings.js`);
    for(const [from,ref] of refs){
      const u=new URL(ref,'https://example.test/nfl-pool/'),path=u.pathname.replace('/nfl-pool/','');
      assert(shellVersion.has(path),`${from} loads ${ref}, which must be precached`);
      assert.equal(u.searchParams.get('v'),shellVersion.get(path),`${from} must load ${path} at its precached version`);
    }
    // No stale query string: each versioned shell asset is named at one version only in the worker and the page.
    for(const {path,version} of entries)if(version){
      const escaped=path.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      for(const [label,text] of [['service-worker.js',source],['index.html',index]]){
        const versions=new Set([...text.matchAll(new RegExp(`${escaped}\\?v=([^'"&\\s]+)`,'g'))].map(m=>m[1]));
        assert(versions.size<=1&&(!versions.size||versions.has(version)),`${label} names ${path} at ${[...versions].join(', ')}; only v=${version} is precached`);
      }
    }
  });
  // Review-driven regression (added after the implementation's adversarial review): both apps render their Rules & rulings
  // card into a container the page must actually have; the app harnesses create any element they are asked for.
  await hdc12('index.html has exactly one Rules & rulings container in each contest panel',()=>{
    // A panel runs from its opening tag to its own matching </section>, never into the markup that follows it.
    const panelOf=name=>{
      const start=index.indexOf(`<section class="view-panel" data-view-panel="${name}"`),tags=/<section\b[^>]*>|<\/section>/g;
      if(start<0)return'';
      tags.lastIndex=start;let depth=0,m;
      while((m=tags.exec(index))){depth+=m[0][1]==='/'?-1:1;if(!depth)return index.slice(start,m.index)}
      return'';
    };
    for(const [id,panel] of [['pickemRules','games'],['svRules','survivor']]){
      assert.equal(index.split(`id="${id}"`).length-1,1,`index.html has exactly one #${id}`);
      assert(panelOf(panel).includes(`id="${id}"`),`#${id} is inside the ${panel} panel`);
    }
  });
}

// ---- HDC-14 version discipline. Each precached asset is checked against the bytes and version it had in
// pool-center-shell-v20 (main 6a3c6a7, the production baseline): an asset whose bytes changed is requested at a new version,
// an asset whose bytes did not change keeps its version (no unrelated bump), and any change to the shell's contents rolls
// the shell cache to v21. The public modules reference the evaluator at exactly its precached version.
{
  const {createHash}=await import('node:crypto');
  const bytes=path=>{try{return readFileSync(new URL(`./${path}`,import.meta.url))}catch{return null}};
  const sha=path=>{const b=bytes(path);return SEASON_RECORD.before[path]??(b?createHash('sha256').update(b).digest('hex'):null)};
  const V20={
    'index.html':[null,'73673852dbd92ac0661898b1cc4c9b51f9e7ffd4307657dea6231f7867352a9e'],
    'style.css':['premium-v3','83cce4ed122a251791d3f272b9cf5bed94c849dac9a0ad74d39bef784dcdf815'],
    'slate.css':['slate-v1','58f87ea913d974f98f9bab54c1c3d74bd608f723b47fe491128d96016937abdb'],
    'weekly.css':['premium-v3','fe917b9123af034c887fc3290e052c07ba6d1a7ed72ff0e9286a6f53ea6a1f44'],
    'weekly-app.js':['weekly-v17','98fbf75550a86aefe8a71271ed5934cfc8a96df6684609ae1f3cc401ed022974'],
    'public-math.js':['2','1dd847931f83cc021341a657b8913eab208a8ab62721705b5cf4cd0803cc79db'],
    'survivor.css':['4','ec104e2e22394460c9a0ee473e84d47d87eb5e72eb7cf1f67135f626978b4938'],
    'survivor-app.js':['7','4b5e8256aabb60e4dc135751d6b8a09b958f1ac9859ae55f596c549a4c06eb25'],
    'survivor-math.js':['7','3aebca4ad08412658e7d0fc4b9f0207d829e2b9f718579f556594e13373b634f'],
    'contest-rulings.js':['1','10ce2d245e396c404697fb8d2628785a9d5dccfe7df3cac42e5722d51926556a'],
    'score-feed-proxy.js':['2','b13635d4706099c67272b8ae739e9a363b21342bb2a87af1581847dc936747b7'],
    'pwa.js':['1','febf3af70464731d65d56beb3a88ee5f8587808eeebf52f97b06211d47bb34da'],
    'manifest.webmanifest':[null,'b6508c471231b597c8296084d4749d9004fe07cb33247a2e52e57775c35d53cf'],
    'assets/pool-center-icon.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3'],
    'assets/pool-center-icon-192.svg':[null,'7cbd4c5a5fc061fb572e4b6e284ced95310da3d8a46c538c5ba3717d2d8a86e9'],
    'assets/pool-center-icon-512.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3']
  };
  const cacheName=source.match(/const CACHE='([^']+)'/)?.[1];
  const entries=precached.map(url=>{const u=new URL(url),path=u.pathname.replace('/nfl-pool/','')||'index.html';return{url,path,version:u.searchParams.get('v')}});
  await hdc14('HDC-14 changed bytes roll the version, unchanged bytes keep it (against pool-center-shell-v20)',()=>{
    const problems=[];
    for(const {path,version} of entries){
      const before=V20[path];
      if(!before){if(!SHARE_CARDS.assets.has(path)&&!HOME_DASHBOARD.assets.has(path)&&!PICKS_MOBILE.assets.has(path)&&!SEASON_RECORD.assets.has(path))problems.push(`${path} is new to the shell: HDC-14 adds no shell asset`);continue}
      if(before[0]===null)continue;
      const changed=sha(path)!==before[1];
      if(changed&&version===before[0])problems.push(`${path} changed but is still precached at v=${version}`);
      if(!changed&&version!==before[0])problems.push(`${path} is unchanged but its version moved from v=${before[0]} to v=${version}`);
    }
    for(const path of ['contest-rulings.js','weekly-app.js','survivor-app.js'])if(sha(path)===V20[path][1])problems.push(`${path} must change for HDC-14`);
    for(const path of ['survivor-math.js','style.css','slate.css','weekly.css','survivor.css','score-feed-proxy.js','pwa.js'])
      if(sha(path)!==V20[path][1])problems.push(`${path} is outside HDC-14 and must keep its bytes`);
    assert.deepEqual(problems,[]);
  });
  await hdc14('HDC-14 shell cache rolls from pool-center-shell-v20',()=>{
    assert.notEqual(cacheName,'pool-center-shell-v20','a changed shell must not reuse pool-center-shell-v20');
  });
  await hdc14('HDC-14 both apps import the evaluator at its precached version (contest-rulings.js?v=2)',()=>{
    for(const app of ['weekly-app.js','survivor-app.js'])
      assert(bytes(app)?.toString('utf8').includes("from './contest-rulings.js?v=2';"),`${app} must import ./contest-rulings.js?v=2`);
  });
}

// ---- HDC-15 version discipline. Each precached asset is checked against the bytes and version it had in
// pool-center-shell-v21 (main 2c901a8, the production baseline): HDC-15 changes the bytes of weekly-app.js and survivor-app.js
// only, so exactly those two roll their version and every other asset keeps its bytes and version; the shell cache rolls to
// v22. Mixed versions stay safe: the page differs from the baseline page only in those two module versions (a new module
// needs no new markup, so a page cached before the deploy runs it correctly), and the worker differs from the baseline worker
// only in its cache name and those two precache entries (the network-first strategy is unchanged).
{
  const {createHash}=await import('node:crypto');
  const bytes=path=>{try{return readFileSync(new URL(`./${path}`,import.meta.url))}catch{return null}};
  const digest=b=>createHash('sha256').update(b).digest('hex'),sha=path=>{const b=bytes(path);return SEASON_RECORD.before[path]??(b?digest(b):null)};
  const V21={
    'index.html':[null,'58920e778fb613bbc970bbfa4af960d00f8374f0ca43e65268f2ad0af96e79ba'],
    'style.css':['premium-v3','83cce4ed122a251791d3f272b9cf5bed94c849dac9a0ad74d39bef784dcdf815'],
    'slate.css':['slate-v1','58f87ea913d974f98f9bab54c1c3d74bd608f723b47fe491128d96016937abdb'],
    'weekly.css':['premium-v3','fe917b9123af034c887fc3290e052c07ba6d1a7ed72ff0e9286a6f53ea6a1f44'],
    'weekly-app.js':['weekly-v18','4519c602f004065cdb8c46395b0f9c2452026d251e2e0b7e49e4b0be7465cf7f'],
    'public-math.js':['2','1dd847931f83cc021341a657b8913eab208a8ab62721705b5cf4cd0803cc79db'],
    'survivor.css':['4','ec104e2e22394460c9a0ee473e84d47d87eb5e72eb7cf1f67135f626978b4938'],
    'survivor-app.js':['8','974b37ded9241e83fe6e1b5a13446ed3319986cc45efe2650872bb6e29f3ca30'],
    'survivor-math.js':['7','3aebca4ad08412658e7d0fc4b9f0207d829e2b9f718579f556594e13373b634f'],
    'contest-rulings.js':['2','5422cd96a48333f4eceaaf0d6b300b30f0a09d24b34de42a619e20e8fc401a77'],
    'score-feed-proxy.js':['2','b13635d4706099c67272b8ae739e9a363b21342bb2a87af1581847dc936747b7'],
    'pwa.js':['1','febf3af70464731d65d56beb3a88ee5f8587808eeebf52f97b06211d47bb34da'],
    'manifest.webmanifest':[null,'b6508c471231b597c8296084d4749d9004fe07cb33247a2e52e57775c35d53cf'],
    'assets/pool-center-icon.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3'],
    'assets/pool-center-icon-192.svg':[null,'7cbd4c5a5fc061fb572e4b6e284ced95310da3d8a46c538c5ba3717d2d8a86e9'],
    'assets/pool-center-icon-512.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3']
  };
  const V21_WORKER='4233e9ab36cfd10442ab13f88ed0c6f4f6bd5a2a25e0592122f6b49532f314e0';
  const cacheName=source.match(/const CACHE='([^']+)'/)?.[1];
  const entries=precached.map(url=>{const u=new URL(url),path=u.pathname.replace('/nfl-pool/','')||'index.html';return{url,path,version:u.searchParams.get('v')}});
  await hdc15('HDC-15 changes exactly weekly-app.js and survivor-app.js and rolls exactly their versions (against pool-center-shell-v21)',()=>{
    const problems=[];
    for(const {path,version} of entries){
      const before=V21[path];
      if(!before){if(!SHARE_CARDS.assets.has(path)&&!HOME_DASHBOARD.assets.has(path)&&!PICKS_MOBILE.assets.has(path)&&!SEASON_RECORD.assets.has(path))problems.push(`${path} is new to the shell: HDC-15 adds no shell asset`);continue}
      if(before[0]===null)continue;
      const changed=sha(path)!==before[1];
      if(changed&&version===before[0])problems.push(`${path} changed but is still precached at v=${version}`);
      if(!changed&&version!==before[0])problems.push(`${path} is unchanged but its version moved from v=${before[0]} to v=${version}`);
    }
    for(const path of ['weekly-app.js','survivor-app.js'])if(sha(path)===V21[path][1])problems.push(`${path} must change for HDC-15`);
    for(const path of ['contest-rulings.js','survivor-math.js','style.css','slate.css','weekly.css','survivor.css','score-feed-proxy.js','pwa.js','manifest.webmanifest','assets/pool-center-icon.svg','assets/pool-center-icon-192.svg','assets/pool-center-icon-512.svg'])
      if(sha(path)!==V21[path][1])problems.push(`${path} is outside HDC-15 and must keep its bytes`);
    assert.notEqual(sha('public-math.js'),V21['public-math.js'][1],'tie-loss scoring intentionally updates public-math.js');
    assert.deepEqual(problems,[]);
  });
  await hdc15('HDC-15 shell cache rolls from pool-center-shell-v21 to v22',()=>{
    assert.notEqual(cacheName,'pool-center-shell-v21','a changed shell must not reuse pool-center-shell-v21');
    assert.equal(cacheName,'pool-center-shell-v31');
  });
  await hdc15('HDC-15 mixed versions: the page changes only its two module versions, so either page runs either module set',()=>{
    const page=withoutHomeDashboard(withoutPicksMobile(withoutPicksCompact(withoutPicksPolish(withoutPicksAccordion(withoutPicksSlates(withoutSeasonRecord(bytes('index.html').toString('utf8'))))))));
    assert.equal(page.split('weekly-app.js?v=weekly-v21').length-1,1,'the page loads weekly-v21 exactly once');
    assert.equal(page.split('survivor-app.js?v=10"').length-1,1,'the page loads survivor-app v10 exactly once');
    const baselineSpelling=withoutShareCards(page).replace('weekly-app.js?v=weekly-v21','weekly-app.js?v=weekly-v18').replace('survivor-app.js?v=10"','survivor-app.js?v=8"')
      .replace('tie = 1 loss','tie = 0').replace('NFL ties = 1 loss for both picks.','NFL ties = 0 points.');
    assert.equal(digest(Buffer.from(baselineSpelling,'utf8')),V21['index.html'][1],'apart from the two module versions the page is byte-identical to the baseline page: no markup the new modules depend on');
  });
  await hdc15('HDC-15 the worker changes only its cache name and the two module precache entries (strategy unchanged)',()=>{
    const baselineSpelling=sourceBefore.replace("const CACHE='pool-center-shell-v24'","const CACHE='pool-center-shell-v21'").replace(SHARE_CARDS.worker,'')
      .replace("'./weekly-app.js?v=weekly-v21'","'./weekly-app.js?v=weekly-v18'").replace("'./survivor-app.js?v=10'","'./survivor-app.js?v=8'")
      .replace("'./public-math.js?v=3'","'./public-math.js?v=2'");
    assert.equal(digest(Buffer.from(baselineSpelling,'utf8')),V21_WORKER,'apart from the cache name and the two module versions the worker is byte-identical to the baseline worker');
  });
  await hdc15('HDC-15 the page and the worker name each app at one version, the precached one',()=>{
    for(const [path,version] of [['weekly-app.js','weekly-v24'],['survivor-app.js','12']]){
      const escaped=path.replace(/[.]/g,'\\.');
      for(const [label,text] of [['index.html',index],['service-worker.js',source]]){
        const named=new Set([...text.matchAll(new RegExp(`${escaped}\\?v=([^'"&\\s]+)`,'g'))].map(m=>m[1]));
        assert.deepEqual([...named],[version],`${label} names ${path} at ${[...named].join(', ')}; only v=${version} is precached`);
      }
    }
  });
}

// ---- Shareable cards version discipline. Each precached asset is checked against the bytes and version it had in
// pool-center-shell-v23 (main 834328b, the production baseline). The feature changes the bytes of index.html, weekly-app.js
// and survivor-app.js only, so exactly the two modules roll their version; it adds exactly share-card.js, share-ui.js and
// share.css, each at v=1; every other asset keeps its bytes and version, and the shell cache rolls to v24. Mixed versions
// stay safe: a page cached before the deploy never loads share-ui.js, the new app modules only answer a share request that
// nothing else sends, and share-ui.js makes no card when the module behind a view does not answer.
{
  const {createHash}=await import('node:crypto');
  const bytes=path=>{try{return readFileSync(new URL(`./${path}`,import.meta.url))}catch{return null}};
  const digest=b=>createHash('sha256').update(b).digest('hex'),sha=path=>{const b=bytes(path);return SEASON_RECORD.before[path]??(b?digest(b):null)};
  const V23={
    'index.html':[null,'cc1cf1231a501693dc4edbf24c2877530c721143072f863ef2f81a19b655b784'],
    'style.css':['premium-v3','83cce4ed122a251791d3f272b9cf5bed94c849dac9a0ad74d39bef784dcdf815'],
    'slate.css':['slate-v1','58f87ea913d974f98f9bab54c1c3d74bd608f723b47fe491128d96016937abdb'],
    'weekly.css':['premium-v3','fe917b9123af034c887fc3290e052c07ba6d1a7ed72ff0e9286a6f53ea6a1f44'],
    'weekly-app.js':['weekly-v20','b20312d0f392c8df6321da19adb069b38149f0e4c4d29bcd910af8539dc57d0c'],
    'public-math.js':['3','9603a2703316bde8f223ff9e58389110b8851f6f95b588cd87254fab0c12c694'],
    'survivor.css':['4','ec104e2e22394460c9a0ee473e84d47d87eb5e72eb7cf1f67135f626978b4938'],
    'survivor-app.js':['9','2e03383ae2b4e03ccb2c6f4ec13aadf6bbf3f0f8fc74452b6c5d313ff09dcfc1'],
    'survivor-math.js':['7','3aebca4ad08412658e7d0fc4b9f0207d829e2b9f718579f556594e13373b634f'],
    'contest-rulings.js':['2','5422cd96a48333f4eceaaf0d6b300b30f0a09d24b34de42a619e20e8fc401a77'],
    'score-feed-proxy.js':['2','b13635d4706099c67272b8ae739e9a363b21342bb2a87af1581847dc936747b7'],
    'pwa.js':['1','febf3af70464731d65d56beb3a88ee5f8587808eeebf52f97b06211d47bb34da'],
    'manifest.webmanifest':[null,'b6508c471231b597c8296084d4749d9004fe07cb33247a2e52e57775c35d53cf'],
    'assets/pool-center-icon.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3'],
    'assets/pool-center-icon-192.svg':[null,'7cbd4c5a5fc061fb572e4b6e284ced95310da3d8a46c538c5ba3717d2d8a86e9'],
    'assets/pool-center-icon-512.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3']
  };
  const V23_WORKER='99ce7a6b6938dca8172f9ad5139119a8c15f5a2c45dd172351188e623db76b06';
  // The shell as share cards left it: without the Home dashboard's two assets, at the versions before it.
  const cacheName=sourceBefore.match(/const CACHE='([^']+)'/)?.[1];
  const entries=shellBeforeSeasonRecord(precached).map(withoutPicksSlates).map(withoutPicksAccordion).map(withoutPicksPolish).map(withoutPicksCompact).filter(url=>![...HOME_DASHBOARD.assets,...PICKS_MOBILE.assets].some(asset=>url.endsWith(`/${asset}?v=1`))).map(url=>withoutHomeDashboard(withoutPicksMobile(url)))
    .map(url=>{const u=new URL(url),path=u.pathname.replace('/nfl-pool/','')||'index.html';return{url,path,version:u.searchParams.get('v')}});
  await sc1('share cards change exactly index.html, weekly-app.js and survivor-app.js and add exactly the three share assets (against pool-center-shell-v23)',()=>{
    const problems=[];
    for(const {path,version} of entries){
      const before=V23[path];
      if(!before){if(!SHARE_CARDS.assets.has(path))problems.push(`${path} is new to the shell but is not a share-card asset`);else if(version!=='1')problems.push(`${path} is new and must be precached at v=1, not v=${version}`);continue}
      if(before[0]===null)continue;
      const changed=sha(path)!==before[1];
      if(changed&&version===before[0])problems.push(`${path} changed but is still precached at v=${version}`);
      if(!changed&&version!==before[0])problems.push(`${path} is unchanged but its version moved from v=${before[0]} to v=${version}`);
    }
    for(const path of SHARE_CARDS.assets)if(!entries.some(e=>e.path===path))problems.push(`${path} must be precached`);
    for(const path of ['index.html','weekly-app.js','survivor-app.js'])if(sha(path)===V23[path][1])problems.push(`${path} must change for share cards`);
    for(const path of ['style.css','slate.css','weekly.css','public-math.js','survivor.css','survivor-math.js','contest-rulings.js','score-feed-proxy.js','pwa.js','manifest.webmanifest','assets/pool-center-icon.svg','assets/pool-center-icon-192.svg','assets/pool-center-icon-512.svg'])
      if(sha(path)!==V23[path][1])problems.push(`${path} is outside share cards and must keep its bytes`);
    assert.deepEqual(problems,[]);
  });
  await sc1('share cards roll the shell cache from pool-center-shell-v23 to v24',()=>assert.equal(cacheName,'pool-center-shell-v24'));
  await sc1('share cards: the page differs from the baseline page only in the two module versions and the share additions',()=>{
    const page=indexBefore;
    for(const addition of SHARE_CARDS.page)assert.equal(page.split(addition).length-1,1,`the page carries ${addition.slice(0,60)}… exactly once`);
    const baselineSpelling=withoutShareCards(page).replace('weekly-app.js?v=weekly-v21','weekly-app.js?v=weekly-v20').replace('survivor-app.js?v=10"','survivor-app.js?v=9"');
    assert.equal(digest(Buffer.from(baselineSpelling,'utf8')),V23['index.html'][1],'apart from the two module versions and the share additions the page is byte-identical to the baseline page');
  });
  await sc1('share cards: the worker differs from the baseline worker only in its cache name, the two module versions and the three share entries (strategy unchanged)',()=>{
    const baselineSpelling=sourceBefore.replace("const CACHE='pool-center-shell-v24'","const CACHE='pool-center-shell-v23'").replace(SHARE_CARDS.worker,'')
      .replace("'./weekly-app.js?v=weekly-v21'","'./weekly-app.js?v=weekly-v20'").replace("'./survivor-app.js?v=10'","'./survivor-app.js?v=9'");
    assert.equal(digest(Buffer.from(baselineSpelling,'utf8')),V23_WORKER,'apart from those entries the worker is byte-identical to the baseline worker');
  });
  await sc1('share cards: superseded app versions are neither precached nor loaded',()=>{
    for(const asset of ['weekly-app.js?v=weekly-v20','survivor-app.js?v=9\'']){assert(!source.includes(`'./${asset}`),`the worker must no longer precache ${asset}`)}
    assert(!index.includes('weekly-app.js?v=weekly-v20')&&!index.includes('survivor-app.js?v=9"'),'the page must no longer load weekly-v20 or survivor-app v9');
  });
  await sc1('share cards: share-ui.js imports only share-card.js at its precached version; share-card.js and the apps import nothing new',()=>{
    const imports=file=>[...withoutHomeDashboard(withoutPicksMobile(bytes(file).toString('utf8'))).matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map(m=>m[1]);
    assert.deepEqual(imports('share-ui.js'),['./share-card.js?v=1']);
    assert.deepEqual(imports('share-card.js'),[]);
    assert.deepEqual(imports('weekly-app.js'),['./public-math.js?v=3','./contest-rulings.js?v=2']);
    assert.deepEqual(imports('survivor-app.js'),['./survivor-math.js?v=7','./contest-rulings.js?v=2']);
  });
  await sc1('share cards reach no network and load no remote resource',()=>{
    for(const file of ['share-card.js','share-ui.js','share.css']){
      const text=bytes(file).toString('utf8');
      assert(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|import\s*\(/.test(text),`${file} must not make requests`);
      assert(!/https?:\/\//.test(text),`${file} must not name a remote resource`);
    }
    for(const addition of SHARE_CARDS.page)assert(!/(?:src|href)="(?:https?:)?\/\//.test(addition),'the share markup loads nothing remote');
  });
  await sc1('index.html has exactly one hidden Share button in each contest panel',()=>{
    const panelOf=name=>{
      const start=index.indexOf(`<section class="view-panel" data-view-panel="${name}"`),tags=/<section\b[^>]*>|<\/section>/g;
      if(start<0)return'';
      tags.lastIndex=start;let depth=0,m;
      while((m=tags.exec(index))){depth+=m[0][1]==='/'?-1:1;if(!depth)return index.slice(start,m.index)}
      return'';
    };
    for(const [contest,panel] of [['pickem','standings'],['survivor','survivor']]){
      assert.equal(indexBefore.split(`data-share-card="${contest}"`).length-1,1,`index.html has exactly one ${contest} Share button`);
      assert(panelOf(panel).includes(`data-share-card="${contest}"`),`the ${contest} Share button is inside the ${panel} panel`);
      assert(new RegExp(`<button type="button" class="share-btn" data-share-card="${contest}" aria-label="[^"]+" hidden>`).test(index),`the ${contest} Share button starts hidden and has an accessible name`);
    }
  });
}

// ---- Home dashboard version discipline. Each precached asset is checked against the bytes and version it had in
// pool-center-shell-v24 (main acebd80, the production baseline). The feature changes the bytes of index.html, weekly-app.js,
// survivor-app.js, share-card.js and share-ui.js, so exactly those four modules roll their version; it adds exactly
// home-dashboard.js and home-dashboard.css, each at v=1; every other asset keeps its bytes and version, and the shell cache
// rolls to v25. Mixed versions stay safe: a page cached before the deploy never loads home-dashboard.js, and the new app
// modules depend on nothing in the dashboard markup (they only announce poolcenter:update, which nothing else listens for).
{
  const {createHash}=await import('node:crypto');
  const bytes=path=>{try{return readFileSync(new URL(`./${path}`,import.meta.url))}catch{return null}};
  const digest=b=>createHash('sha256').update(b).digest('hex'),sha=path=>{const b=bytes(path);return SEASON_RECORD.before[path]??(b?digest(b):null)};
  const V24={
    'index.html':[null,'1ac61a494570fb04ce9fc64b635b2098c7599478ab74da58dfc6e65a512058ec'],
    'style.css':['premium-v3','83cce4ed122a251791d3f272b9cf5bed94c849dac9a0ad74d39bef784dcdf815'],
    'slate.css':['slate-v1','58f87ea913d974f98f9bab54c1c3d74bd608f723b47fe491128d96016937abdb'],
    'weekly.css':['premium-v3','fe917b9123af034c887fc3290e052c07ba6d1a7ed72ff0e9286a6f53ea6a1f44'],
    'weekly-app.js':['weekly-v21','7f596078b1d62b4e924a01fad58a17e60c37265bf60b09f44ce9146f648a400c'],
    'public-math.js':['3','9603a2703316bde8f223ff9e58389110b8851f6f95b588cd87254fab0c12c694'],
    'survivor.css':['4','ec104e2e22394460c9a0ee473e84d47d87eb5e72eb7cf1f67135f626978b4938'],
    'survivor-app.js':['10','1fe84299841e4e2cc32ee6b8c09ded1d48d7bc4820d189901063a6202ff71aa1'],
    'survivor-math.js':['7','3aebca4ad08412658e7d0fc4b9f0207d829e2b9f718579f556594e13373b634f'],
    'contest-rulings.js':['2','5422cd96a48333f4eceaaf0d6b300b30f0a09d24b34de42a619e20e8fc401a77'],
    'score-feed-proxy.js':['2','b13635d4706099c67272b8ae739e9a363b21342bb2a87af1581847dc936747b7'],
    'pwa.js':['1','febf3af70464731d65d56beb3a88ee5f8587808eeebf52f97b06211d47bb34da'],
    'share-card.js':['1','66f011f0fd1d78f93f8f99fc7a7d5cbb312870adeea98cc89363897a6ef1074e'],
    'share-ui.js':['1','90e85c14fffe86600d5df1b01c6a80738021799bb5e303e8d53a7ce41e54721d'],
    'share.css':['1','32beaa9657dcae9ac5ff899261ee64f6188011f8e82e3de8de606721964f5dd4'],
    'manifest.webmanifest':[null,'b6508c471231b597c8296084d4749d9004fe07cb33247a2e52e57775c35d53cf'],
    'assets/pool-center-icon.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3'],
    'assets/pool-center-icon-192.svg':[null,'7cbd4c5a5fc061fb572e4b6e284ced95310da3d8a46c538c5ba3717d2d8a86e9'],
    'assets/pool-center-icon-512.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3']
  };
  const V24_WORKER='fbcee402edea2084992259cb9db681f145053a36d6da11ea038a354875d8288a';
  const CHANGED=new Set(['index.html','weekly-app.js','survivor-app.js','share-card.js','share-ui.js']);
  // The shell as the Home dashboard left it: without the mobile UX's two assets, at the versions before it.
  const cacheName=sourceBeforePicks.match(/const CACHE='([^']+)'/)?.[1];
  const entries=shellBeforeSeasonRecord(precached).map(withoutPicksSlates).map(withoutPicksAccordion).map(withoutPicksPolish).map(withoutPicksCompact).filter(url=>![...PICKS_MOBILE.assets].some(asset=>url.endsWith(`/${asset}?v=1`))).map(url=>withoutPicksMobile(url)).map(url=>{const u=new URL(url),path=u.pathname.replace('/nfl-pool/','')||'index.html';return{url,path,version:u.searchParams.get('v')}});
  await hd('the Home dashboard changes exactly the page and the four modules, rolls exactly their versions and adds exactly its two assets at v=1 (against pool-center-shell-v24)',()=>{
    const problems=[];
    for(const {path,version} of entries){
      const before=V24[path];
      if(!before){if(!HOME_DASHBOARD.assets.has(path))problems.push(`${path} is new to the shell but is not a Home dashboard asset`);else if(version!=='1')problems.push(`${path} is new and must be precached at v=1, not v=${version}`);continue}
      if(before[0]===null)continue;
      const changed=sha(path)!==before[1];
      if(changed&&version===before[0])problems.push(`${path} changed but is still precached at v=${version}`);
      if(!changed&&version!==before[0])problems.push(`${path} is unchanged but its version moved from v=${before[0]} to v=${version}`);
      if(changed&&!CHANGED.has(path))problems.push(`${path} is outside the Home dashboard and must keep its bytes`);
    }
    for(const path of HOME_DASHBOARD.assets)if(!entries.some(e=>e.path===path))problems.push(`${path} must be precached`);
    for(const path of CHANGED)if(sha(path)===V24[path][1])problems.push(`${path} must change for the Home dashboard`);
    for(const [asset,,after] of HOME_DASHBOARD.versions)if(entries.find(e=>e.path===asset)?.version!==after)problems.push(`${asset} must be precached at v=${after}`);
    for(const path of Object.keys(V24))if(!CHANGED.has(path)&&sha(path)!==V24[path][1])problems.push(`${path} is outside the Home dashboard and must keep its bytes`);
    assert.deepEqual(problems,[]);
  });
  await hd('the Home dashboard rolls the shell cache from pool-center-shell-v24 to v25',()=>assert.equal(cacheName,HOME_DASHBOARD.cache[1]));
  await hd('the page differs from the baseline page only in the dashboard link and script, the Home panel and the four module versions',()=>{
    const page=indexBeforePicks;
    for(const addition of HOME_DASHBOARD.page)assert.equal(page.split(addition).length-1,1,`the page carries ${addition.slice(0,60)}… exactly once`);
    assert.equal(digest(Buffer.from(withoutHomeDashboard(page),'utf8')),V24['index.html'][1],'with the dashboard taken out, the page is byte-identical to the baseline page');
    assert.notEqual(digest(Buffer.from(page,'utf8')),V24['index.html'][1]);
  });
  await hd('the worker differs from the baseline worker only in its cache name, the two dashboard entries and the four module versions (strategy unchanged)',()=>{
    assert.equal(digest(Buffer.from(sourceBefore,'utf8')),V24_WORKER,'with the dashboard taken out, the worker is byte-identical to the baseline worker');
  });
  await hd('the page and the worker name each changed or new asset at one version, the precached one; superseded versions are neither precached nor loaded',()=>{
    for(const [path,version] of [['weekly-app.js','weekly-v24'],['survivor-app.js','12'],['share-ui.js','2'],['home-dashboard.js','1'],['home-dashboard.css','1']]){
      const escaped=path.replace(/[.]/g,'\\.');
      for(const [label,text] of [['index.html',index],['service-worker.js',source]]){
        const named=new Set([...text.matchAll(new RegExp(`${escaped}\\?v=([^'"&\\s]+)`,'g'))].map(m=>m[1]));
        assert.deepEqual([...named],[version],`${label} names ${path} at ${[...named].join(', ')}; only v=${version} is precached`);
      }
    }
    assert.deepEqual([...source.matchAll(/share-card\.js\?v=([^'"&\s]+)/g)].map(m=>m[1]),['2'],'the worker precaches share-card.js at v=2 only');
    for(const asset of ['weekly-app.js?v=weekly-v21','survivor-app.js?v=10\'','share-card.js?v=1\'','share-ui.js?v=1\''])assert(!source.includes(`'./${asset}`),`the worker must no longer precache ${asset}`);
    assert(!index.includes('weekly-app.js?v=weekly-v21')&&!index.includes('survivor-app.js?v=10"')&&!index.includes('share-ui.js?v=1"'),'the page must no longer load the superseded module versions');
  });
  await hd('home-dashboard.js imports only share-card.js at its precached version; share-ui.js imports it at v=2; share-card.js and the apps import nothing new',()=>{
    const imports=file=>[...bytes(file).toString('utf8').matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map(m=>m[1]);
    assert.deepEqual(imports('home-dashboard.js'),['./share-card.js?v=2']);
    assert.deepEqual(imports('share-ui.js'),['./share-card.js?v=2']);
    assert.deepEqual(imports('share-card.js'),[]);
    assert.deepEqual(imports('weekly-app.js'),['./public-math.js?v=3','./contest-rulings.js?v=2']);
    assert.deepEqual(imports('survivor-app.js'),['./survivor-math.js?v=7','./contest-rulings.js?v=2']);
  });
  await hd('the dashboard module and stylesheet reach no network, load no remote resource and start no timer; the apps depend on no dashboard markup',()=>{
    for(const file of ['home-dashboard.js','home-dashboard.css']){
      const text=bytes(file).toString('utf8');
      assert(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|import\s*\(/.test(text),`${file} must not make requests`);
      assert(!/https?:\/\//.test(text),`${file} must not name a remote resource`);
      assert(!/setInterval|setTimeout/.test(text),`${file} must start no timer`);
    }
    for(const addition of HOME_DASHBOARD.page)assert(!/(?:src|href)="(?:https?:)?\/\//.test(addition),'the dashboard markup loads nothing remote');
    for(const app of ['weekly-app.js','survivor-app.js'])assert(!/getElementById\(['"`]dash|\$\(['"`]dash|data-dash/.test(bytes(app).toString('utf8')),`${app} must not look for dashboard markup`);
  });
  await hd('index.html: the Home panel holds the six dashboard sections in default order, each with its toggle, summary and body, the elements weekly-app.js renders into, the share menu and the customization dialog',()=>{
    const start=index.indexOf(HOME_DASHBOARD.panel.start),end=index.indexOf(HOME_DASHBOARD.panel.end),panel=index.slice(start,end);
    assert(start>=0&&end>start);
    const sections=[...panel.matchAll(/data-dash-section="([^"]+)"/g)].map(m=>m[1]);
    assert.deepEqual(sections,['overview','standings','survivor','pulse','scenarios','games']);
    for(const id of sections){
      assert.equal(panel.split(`data-dash-toggle="${id}"`).length-1,1,`one toggle for ${id}`);
      assert(new RegExp(`<button type="button" class="dash-toggle" data-dash-toggle="${id}" aria-expanded="(true|false)" aria-controls="dash-${id}-body">`).test(panel),`${id}: the toggle is a button with its expanded state and the body it controls`);
      assert.equal(panel.split(`id="dash-${id}-body"`).length-1,1,`one body for ${id}`);
      assert.equal(panel.split(`data-dash-summary="${id}"`).length-1,1,`one summary for ${id}`);
    }
    for(const id of ['pulse','scenarios','games'])assert(new RegExp(`data-dash-toggle="${id}" aria-expanded="false"`).test(panel)&&new RegExp(`id="dash-${id}-body" hidden`).test(panel),`${id} starts collapsed`);
    for(const id of ['overview','standings','survivor'])assert(new RegExp(`data-dash-toggle="${id}" aria-expanded="true"`).test(panel)&&!new RegExp(`id="dash-${id}-body" hidden`).test(panel),`${id} starts expanded`);
    for(const id of ['leaderKicker','leaderName','leaderRecord','leaderNote','finals','liveCount','left','mnf','homeStandings','pulseWeek','entryCount','gameCount','bestWins','swingLeft','progressText','progressBar','tbNote','scenarioCount','raceList','homeGamePreview','dashSections','dashContests','dashSurvivor','dashPanel','dashPanelList','dashPanelStorage'])
      assert.equal(index.split(`id="${id}"`).length-1,1,`index.html has exactly one #${id}`);
    for(const id of ['leaderName','homeStandings','pulseWeek','scenarioCount','raceList','homeGamePreview','dashContests','dashSurvivor'])assert(panel.includes(`id="${id}"`),`#${id} is inside the Home panel`);
    for(const button of ['data-share-card="dashboard"','data-share-card="pickem"','data-share-card="survivor"','data-share-link="dashboard"'])
      assert(new RegExp(`<button type="button" ${button} hidden>`).test(panel),`the share menu's ${button} button starts hidden`);
    assert(panel.includes('data-share-link-status'),'the share menu has a status line');
    assert(/<button type="button" class="dash-tool" data-dash-customize aria-haspopup="dialog" hidden>/.test(panel),'the Customize button starts hidden (the module shows it)');
    assert(/<dialog class="dash-panel" id="dashPanel" aria-labelledby="dashPanelTitle">/.test(panel),'the customization dialog is a dialog with a label');
    assert.equal(panel.split('data-dash-close').length-1,2,'the dialog can be closed from its header and its Done button');
    assert.equal(panel.split('name="dashDensity"').length-1,2,'two density choices');
    assert(panel.includes('data-dash-reset'),'Restore default layout');
    for(const target of ['standings','survivor','games'])assert(panel.includes(`data-view-target="${target}"`),`a link to the full ${target} view`);
  });
}

// ---- V1.3 mobile UX version discipline. Each precached asset is checked against the bytes and version it had in
// pool-center-shell-v25 (main 83a7c22, the production baseline). The feature changes the bytes of index.html, weekly-app.js
// and survivor-app.js, so exactly the two app modules roll their version; it adds exactly picks-mobile.js and
// picks-mobile.css, each at v=1; every other asset keeps its bytes and version, and the shell cache rolls to v26. Mixed
// versions stay safe: a page cached before the deploy never loads picks-mobile.js, the new app modules only answer picks and
// rules requests that nothing else sends (and carry a kickoff only they read), and the module shows its loading text when an
// app does not answer.
const pmFailures=[];
const pm=async(name,check)=>{try{await check()}catch(error){pmFailures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
{
  const {createHash}=await import('node:crypto');
  const bytes=path=>{try{return readFileSync(new URL(`./${path}`,import.meta.url))}catch{return null}};
  const digest=b=>createHash('sha256').update(b).digest('hex'),sha=path=>{const b=bytes(path);return SEASON_RECORD.before[path]??(b?digest(b):null)};
  const V25={
    'index.html':[null,'82e1b237af2a3c9b83e6d5f707440241a92401ff55551908c4a5a2553865743e'],
    'style.css':['premium-v3','83cce4ed122a251791d3f272b9cf5bed94c849dac9a0ad74d39bef784dcdf815'],
    'slate.css':['slate-v1','58f87ea913d974f98f9bab54c1c3d74bd608f723b47fe491128d96016937abdb'],
    'weekly.css':['premium-v3','fe917b9123af034c887fc3290e052c07ba6d1a7ed72ff0e9286a6f53ea6a1f44'],
    'weekly-app.js':['weekly-v22','3cd5ed3a773bc4dd822c96086e703a4e0296d429258c113fddf7c4d86b0df924'],
    'public-math.js':['3','9603a2703316bde8f223ff9e58389110b8851f6f95b588cd87254fab0c12c694'],
    'survivor.css':['4','ec104e2e22394460c9a0ee473e84d47d87eb5e72eb7cf1f67135f626978b4938'],
    'survivor-app.js':['11','ef756467c99437da738559c2f7c314c171cab14a69ba0b6615e483046ba6eeb7'],
    'survivor-math.js':['7','3aebca4ad08412658e7d0fc4b9f0207d829e2b9f718579f556594e13373b634f'],
    'contest-rulings.js':['2','5422cd96a48333f4eceaaf0d6b300b30f0a09d24b34de42a619e20e8fc401a77'],
    'score-feed-proxy.js':['2','b13635d4706099c67272b8ae739e9a363b21342bb2a87af1581847dc936747b7'],
    'pwa.js':['1','febf3af70464731d65d56beb3a88ee5f8587808eeebf52f97b06211d47bb34da'],
    'share-card.js':['2','e5653e8837ed9ab0df03d64d56c5390817913c89ba6e1ea531f1f87f5fb4ae83'],
    'share-ui.js':['2','be272771bf91024b6604f395843e6d9889bc5989d54b67db8e4388728d4fdf12'],
    'share.css':['1','32beaa9657dcae9ac5ff899261ee64f6188011f8e82e3de8de606721964f5dd4'],
    'home-dashboard.js':['1','cab9d67b73b4eb3e97d0f2faf6a6282c26f1cf6a05bb21ca830768ff5669a6f0'],
    'home-dashboard.css':['1','f11331d27e0db68f71d488bcab35b5dcd0353ce780874155d395da2e76c8722c'],
    'manifest.webmanifest':[null,'b6508c471231b597c8296084d4749d9004fe07cb33247a2e52e57775c35d53cf'],
    'assets/pool-center-icon.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3'],
    'assets/pool-center-icon-192.svg':[null,'7cbd4c5a5fc061fb572e4b6e284ced95310da3d8a46c538c5ba3717d2d8a86e9'],
    'assets/pool-center-icon-512.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3']
  };
  const V25_WORKER='f1f1d39ab50e2ec885d46a672e93823075005fd6409bddb7658111e74abde81d';
  const CHANGED=new Set(['index.html','weekly-app.js','survivor-app.js']);
  // The shell as the V1.3 mobile UX left it: the two mobile assets at v=1, the cache at v26.
  const index=indexBeforeCompact,source=sourceBeforeCompact;
  const cacheName=source.match(/const CACHE='([^']+)'/)?.[1];
  const entries=shellBeforeSeasonRecord(precached).map(withoutPicksSlates).map(withoutPicksAccordion).map(withoutPicksPolish).map(withoutPicksCompact).map(url=>{const u=new URL(url),path=u.pathname.replace('/nfl-pool/','')||'index.html';return{url,path,version:u.searchParams.get('v')}});
  await pm('the mobile UX changes exactly the page and the two app modules, rolls exactly their versions and adds exactly its two assets at v=1 (against pool-center-shell-v25)',()=>{
    const problems=[];
    for(const {path,version} of entries){
      const before=V25[path];
      if(!before){if(!PICKS_MOBILE.assets.has(path))problems.push(`${path} is new to the shell but is not a mobile UX asset`);else if(version!=='1')problems.push(`${path} is new and must be precached at v=1, not v=${version}`);continue}
      if(before[0]===null)continue;
      const changed=sha(path)!==before[1];
      if(changed&&version===before[0])problems.push(`${path} changed but is still precached at v=${version}`);
      if(!changed&&version!==before[0])problems.push(`${path} is unchanged but its version moved from v=${before[0]} to v=${version}`);
      if(changed&&!CHANGED.has(path))problems.push(`${path} is outside the mobile UX and must keep its bytes`);
    }
    for(const path of PICKS_MOBILE.assets)if(!entries.some(e=>e.path===path))problems.push(`${path} must be precached`);
    for(const path of CHANGED)if(sha(path)===V25[path][1])problems.push(`${path} must change for the mobile UX`);
    for(const [asset,,after] of PICKS_MOBILE.versions)if(entries.find(e=>e.path===asset)?.version!==after)problems.push(`${asset} must be precached at v=${after}`);
    for(const path of Object.keys(V25))if(!CHANGED.has(path)&&sha(path)!==V25[path][1])problems.push(`${path} is outside the mobile UX and must keep its bytes`);
    assert.deepEqual(problems,[]);
  });
  await pm('the mobile UX rolls the shell cache from pool-center-shell-v25 to v26',()=>assert.equal(cacheName,PICKS_MOBILE.cache[1]));
  await pm('the page differs from the baseline page only in the mobile link and script, the two Rules & rulings cards, the Picks containers and the two module versions',()=>{
    const page=index;
    for(const addition of PICKS_MOBILE.page)assert.equal(page.split(addition).length-1,1,`the page carries ${addition.slice(0,60)}… exactly once`);
    assert.equal(digest(Buffer.from(withoutPicksMobile(page),'utf8')),V25['index.html'][1],'with the mobile UX taken out, the page is byte-identical to the baseline page');
    assert.notEqual(digest(Buffer.from(page,'utf8')),V25['index.html'][1]);
  });
  await pm('the worker differs from the baseline worker only in its cache name, the two mobile entries and the two module versions (strategy unchanged)',()=>{
    assert.equal(digest(Buffer.from(withoutPicksMobile(source),'utf8')),V25_WORKER,'with the mobile UX taken out, the worker is byte-identical to the baseline worker');
  });
  await pm('the page and the worker name each changed or new asset at one version, the precached one; superseded versions are neither precached nor loaded',()=>{
    for(const [path,version] of [['weekly-app.js','weekly-v23'],['survivor-app.js','12'],['picks-mobile.js','1'],['picks-mobile.css','1']]){
      const escaped=path.replace(/[.]/g,'\\.');
      for(const [label,text] of [['index.html',index],['service-worker.js',source]]){
        const named=new Set([...text.matchAll(new RegExp(`${escaped}\\?v=([^'"&\\s]+)`,'g'))].map(m=>m[1]));
        assert.deepEqual([...named],[version],`${label} names ${path} at ${[...named].join(', ')}; only v=${version} is precached`);
      }
    }
    for(const asset of ['weekly-app.js?v=weekly-v22','survivor-app.js?v=11\''])assert(!source.includes(`'./${asset}`),`the worker must no longer precache ${asset}`);
    assert(!index.includes('weekly-app.js?v=weekly-v22')&&!index.includes('survivor-app.js?v=11"'),'the page must no longer load the superseded module versions');
  });
  await pm('picks-mobile.js imports nothing; the apps import nothing new',()=>{
    const imports=file=>[...bytes(file).toString('utf8').matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map(m=>m[1]);
    assert.deepEqual(imports('picks-mobile.js'),[]);
    assert.deepEqual(imports('weekly-app.js'),['./public-math.js?v=3','./contest-rulings.js?v=2']);
    assert.deepEqual(imports('survivor-app.js'),['./survivor-math.js?v=7','./contest-rulings.js?v=2']);
  });
  await pm('the mobile module and stylesheet reach no network, load no remote resource and start no timer; the apps depend on no mobile markup',()=>{
    for(const file of ['picks-mobile.js','picks-mobile.css']){
      const text=bytes(file).toString('utf8');
      assert(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|import\s*\(/.test(text),`${file} must not make requests`);
      assert(!/https?:\/\//.test(text),`${file} must not name a remote resource`);
      assert(!/setInterval|setTimeout/.test(text),`${file} must start no timer`);
    }
    for(const addition of PICKS_MOBILE.page)assert(!/(?:src|href)="(?:https?:)?\/\//.test(addition),'the mobile markup loads nothing remote');
    for(const app of ['weekly-app.js','survivor-app.js'])assert(!/getElementById\(['"`](?:picks|pm-)|\$\(['"`]picks|data-picks|data-rules|rules-toggle|picksBoard|picksFilters/.test(bytes(app).toString('utf8')),`${app} must not look for mobile markup`);
  });
  await pm('index.html: each contest panel holds one collapsed Rules & rulings card whose control is a labelled button, with the summary and the alerts outside the hidden body and the app container inside it; the Picks panel holds the hidden card and filter containers beside the table',()=>{
    const panelOf=name=>{
      const start=index.indexOf(`<section class="view-panel" data-view-panel="${name}"`),tags=/<section\b[^>]*>|<\/section>/g;
      if(start<0)return'';
      tags.lastIndex=start;let depth=0,m;
      while((m=tags.exec(index))){depth+=m[0][1]==='/'?-1:1;if(!depth)return index.slice(start,m.index)}
      return'';
    };
    for(const [contest,panel,container] of [['pickem','games','pickemRules'],['survivor','survivor','svRules']]){
      const text=panelOf(panel);
      assert.equal(text.split(`data-rules-card="${contest}"`).length-1,1,`one ${contest} rules card`);
      assert(new RegExp(`<button type="button" class="rules-toggle" data-rules-toggle="${contest}" aria-expanded="false" aria-controls="${contest}-rules-body" aria-label="Expand Rules &amp; rulings">`).test(text),`${contest}: the toggle is a button, collapsed, naming the body it controls and what it does`);
      assert.equal(text.split(`data-rules-toggle="${contest}"`).length-1,1,`${contest}: one toggle`);
      assert.equal(text.split(`id="${contest}-rules-body" hidden`).length-1,1,`${contest}: the body starts hidden`);
      const body=text.indexOf(`id="${contest}-rules-body"`),summary=text.indexOf(`data-rules-summary="${contest}"`),alerts=text.indexOf(`data-rules-alerts="${contest}"`),inner=text.indexOf(`id="${container}"`);
      assert(summary>=0&&alerts>=0&&body>=0&&inner>=0,`${contest}: summary, alerts, body and container are all present`);
      assert(summary<body&&alerts<body,`${contest}: the summary and the alerts are outside the hidden body`);
      assert(inner>body,`${contest}: #${container} is inside the hidden body`);
      assert(text.includes(`data-rules-alerts="${contest}" role="status" aria-live="polite"`),`${contest}: the alerts are a live status region`);
      assert(text.includes('class="card rules-card rules-collapsible is-collapsed"'),`${contest}: the card starts collapsed`);
      assert(text.includes(`<h2 id="${contest==='pickem'?'pickem':'survivor'}-rules-title">Rules &amp; rulings</h2>`),`${contest}: the heading is kept`);
    }
    const picks=panelOf('picks');
    assert.equal(picks.split('id="picksFilters" hidden').length-1,1,'the filter container starts hidden');
    assert.equal(picks.split('id="picksBoard" hidden').length-1,1,'the card container starts hidden');
    assert(picks.indexOf('id="picksBoard"')<picks.indexOf('id="pickHead"'),'the cards come before the table');
    assert(picks.includes('<div class="scroll"><table><thead id="pickHead"></thead><tbody id="pickBody"></tbody></table></div>'),'the comparison table is unchanged');
    for(const id of ['pickHead','pickBody','picksFilters','picksBoard','pickemRules','svRules','pickem-rules-body','survivor-rules-body'])assert.equal(index.split(`id="${id}"`).length-1,1,`index.html has exactly one #${id}`);
  });
}

// ---- V1.4 premium compact Picks UX version discipline. Each precached asset is checked against the bytes and version it had
// in pool-center-shell-v26 (main 78fa54a, the production baseline). The feature changes the bytes of index.html (the Picks
// panel's copy per layout and its entry selection panel), picks-mobile.js and picks-mobile.css, so exactly the two mobile
// assets roll their version (to v=2); it adds no shell asset and touches no app module; every other asset keeps its bytes and
// version, and the shell cache rolls to v27. Mixed versions stay safe: the page names the module and the stylesheet at one
// version, a page cached before the deploy loads v=1 of both with the markup v=1 needs, and the apps answer the same picks
// and rules requests as before.
const pcFailures=[];
const pc=async(name,check)=>{try{await check()}catch(error){pcFailures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
{
  const {createHash}=await import('node:crypto');
  const bytes=path=>{try{return readFileSync(new URL(`./${path}`,import.meta.url))}catch{return null}};
  const digest=b=>createHash('sha256').update(b).digest('hex'),sha=path=>{const b=bytes(path);return SEASON_RECORD.before[path]??(b?digest(b):null)};
  const V26={
    'index.html':[null,'8fbf4df1e0db1d2e1fcb19b14198fdba62e9b39d4bad91c6853dbedfe9c62528'],
    'style.css':['premium-v3','83cce4ed122a251791d3f272b9cf5bed94c849dac9a0ad74d39bef784dcdf815'],
    'slate.css':['slate-v1','58f87ea913d974f98f9bab54c1c3d74bd608f723b47fe491128d96016937abdb'],
    'weekly.css':['premium-v3','fe917b9123af034c887fc3290e052c07ba6d1a7ed72ff0e9286a6f53ea6a1f44'],
    'weekly-app.js':['weekly-v23','7efcceefa199c211581262b977a70c86d5a7b6a586f714fb72dd79015c3eb782'],
    'public-math.js':['3','9603a2703316bde8f223ff9e58389110b8851f6f95b588cd87254fab0c12c694'],
    'survivor.css':['4','ec104e2e22394460c9a0ee473e84d47d87eb5e72eb7cf1f67135f626978b4938'],
    'survivor-app.js':['12','be0a2f03ecf92fc419b0d5ec77f63ef372d5e7598d74d5f666dc06a379f38d06'],
    'survivor-math.js':['7','3aebca4ad08412658e7d0fc4b9f0207d829e2b9f718579f556594e13373b634f'],
    'contest-rulings.js':['2','5422cd96a48333f4eceaaf0d6b300b30f0a09d24b34de42a619e20e8fc401a77'],
    'score-feed-proxy.js':['2','b13635d4706099c67272b8ae739e9a363b21342bb2a87af1581847dc936747b7'],
    'pwa.js':['1','febf3af70464731d65d56beb3a88ee5f8587808eeebf52f97b06211d47bb34da'],
    'share-card.js':['2','e5653e8837ed9ab0df03d64d56c5390817913c89ba6e1ea531f1f87f5fb4ae83'],
    'share-ui.js':['2','be272771bf91024b6604f395843e6d9889bc5989d54b67db8e4388728d4fdf12'],
    'share.css':['1','32beaa9657dcae9ac5ff899261ee64f6188011f8e82e3de8de606721964f5dd4'],
    'home-dashboard.js':['1','cab9d67b73b4eb3e97d0f2faf6a6282c26f1cf6a05bb21ca830768ff5669a6f0'],
    'home-dashboard.css':['1','f11331d27e0db68f71d488bcab35b5dcd0353ce780874155d395da2e76c8722c'],
    'picks-mobile.js':['1','72cd5f87a95b9deb3021238f664c7e3a3e72fa380ab019b7c8aa27b750061bf6'],
    'picks-mobile.css':['1','50f8b4b4bc728a72943e3934af33714f191ecd0ffb93762f9ecd0a5b7a722f3f'],
    'manifest.webmanifest':[null,'b6508c471231b597c8296084d4749d9004fe07cb33247a2e52e57775c35d53cf'],
    'assets/pool-center-icon.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3'],
    'assets/pool-center-icon-192.svg':[null,'7cbd4c5a5fc061fb572e4b6e284ced95310da3d8a46c538c5ba3717d2d8a86e9'],
    'assets/pool-center-icon-512.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3']
  };
  const V26_WORKER='e3db5e4572909b3cf1ef2b3605eaaaec7f785a41380aa5fe9ddf6b253e4975e0';
  const CHANGED=new Set(['index.html','picks-mobile.js','picks-mobile.css']);
  // The shell as the compact UX left it: the two mobile assets at v=2, the cache at v27.
  const index=indexBeforePolish,source=sourceBeforePolish;
  const cacheName=source.match(/const CACHE='([^']+)'/)?.[1];
  const entries=shellBeforeSeasonRecord(precached).map(withoutPicksSlates).map(withoutPicksAccordion).map(withoutPicksPolish).map(url=>{const u=new URL(url),path=u.pathname.replace('/nfl-pool/','')||'index.html';return{url,path,version:u.searchParams.get('v')}});
  await pc('the compact UX changes exactly the page, the mobile module and the mobile stylesheet, rolls exactly the two mobile versions to v=2 and adds no shell asset (against pool-center-shell-v26)',()=>{
    const problems=[];
    for(const {path,version} of entries){
      const before=V26[path];
      if(!before){problems.push(`${path} is new to the shell: the compact UX adds no shell asset`);continue}
      if(before[0]===null)continue;
      const changed=sha(path)!==before[1];
      if(changed&&version===before[0])problems.push(`${path} changed but is still precached at v=${version}`);
      if(!changed&&version!==before[0])problems.push(`${path} is unchanged but its version moved from v=${before[0]} to v=${version}`);
      if(changed&&!CHANGED.has(path))problems.push(`${path} is outside the compact UX and must keep its bytes`);
    }
    for(const path of Object.keys(V26))if(!entries.some(e=>e.path===path))problems.push(`${path} must stay precached`);
    for(const path of CHANGED)if(sha(path)===V26[path][1])problems.push(`${path} must change for the compact UX`);
    for(const [asset,,after] of PICKS_COMPACT.versions)if(entries.find(e=>e.path===asset)?.version!==after)problems.push(`${asset} must be precached at v=${after}`);
    for(const path of Object.keys(V26))if(!CHANGED.has(path)&&sha(path)!==V26[path][1])problems.push(`${path} is outside the compact UX and must keep its bytes`);
    assert.deepEqual(problems,[]);
  });
  await pc('the compact UX rolls the shell cache from pool-center-shell-v26 to v27',()=>assert.equal(cacheName,PICKS_COMPACT.cache[1]));
  await pc('the page differs from the baseline page only in the Picks panel’s copy per layout, its entry selection panel and the two mobile versions',()=>{
    for(const {start} of PICKS_COMPACT.regions)assert.equal(index.split(start).length-1,1,`the page carries ${start.trim().slice(0,60)}… exactly once`);
    assert.equal(digest(Buffer.from(withoutPicksCompact(index),'utf8')),V26['index.html'][1],'with the compact UX taken out, the page is byte-identical to the baseline page');
    assert.notEqual(digest(Buffer.from(index,'utf8')),V26['index.html'][1]);
  });
  await pc('the worker differs from the baseline worker only in its cache name and the two mobile versions (strategy unchanged)',()=>{
    assert.equal(digest(Buffer.from(withoutPicksCompact(source),'utf8')),V26_WORKER,'with the compact UX taken out, the worker is byte-identical to the baseline worker');
  });
  await pc('the page and the worker name the module and the stylesheet at one version, v=2, the precached one; v=1 is neither precached nor loaded',()=>{
    for(const [path,version] of [['picks-mobile.js','2'],['picks-mobile.css','2']]){
      const escaped=path.replace(/[.]/g,'\\.');
      for(const [label,text] of [['index.html',index],['service-worker.js',source]]){
        const named=new Set([...text.matchAll(new RegExp(`${escaped}\\?v=([^'"&\\s]+)`,'g'))].map(m=>m[1]));
        assert.deepEqual([...named],[version],`${label} names ${path} at ${[...named].join(', ')}; only v=${version} is precached`);
      }
    }
    for(const asset of ['picks-mobile.js?v=1','picks-mobile.css?v=1'])assert(!source.includes(`'./${asset}'`),`the worker must no longer precache ${asset}`);
    assert(!index.includes('picks-mobile.js?v=1"')&&!index.includes('picks-mobile.css?v=1"'),'the page must no longer load the superseded mobile versions');
  });
  await pc('picks-mobile.js still imports nothing, reaches no network, loads no remote resource and starts no timer; the apps keep their baseline bytes and look for no mobile markup',()=>{
    assert.deepEqual([...bytes('picks-mobile.js').toString('utf8').matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map(m=>m[1]),[]);
    for(const file of ['picks-mobile.js','picks-mobile.css']){
      const text=bytes(file).toString('utf8');
      assert(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|import\s*\(/.test(text),`${file} must not make requests`);
      assert(!/https?:\/\//.test(text),`${file} must not name a remote resource`);
      assert(!/setInterval|setTimeout/.test(text),`${file} must start no timer`);
    }
    for(const app of ['weekly-app.js','survivor-app.js']){
      assert.equal(sha(app),V26[app][1],`${app} keeps its bytes`);
      assert(!/getElementById\(['"`](?:picks|pm-)|\$\(['"`]picks|data-picks|data-rules|rules-toggle|picksBoard|picksFilters|picksEntrants/.test(bytes(app).toString('utf8')),`${app} must not look for mobile markup`);
    }
  });
  await pc('index.html: the Picks panel keeps the hidden card and filter containers before the unchanged table, carries the table copy and the card copy, and holds one entry selection dialog after the table with a labelled title, two close controls, Select all and a live status that loads nothing remote',()=>{
    const panelOf=name=>{
      const start=index.indexOf(`<section class="view-panel" data-view-panel="${name}"`),tags=/<section\b[^>]*>|<\/section>/g;
      if(start<0)return'';
      tags.lastIndex=start;let depth=0,m;
      while((m=tags.exec(index))){depth+=m[0][1]==='/'?-1:1;if(!depth)return index.slice(start,m.index)}
      return'';
    };
    const picks=panelOf('picks');
    assert.equal(picks.split('id="picksFilters" hidden').length-1,1,'the filter container starts hidden');
    assert.equal(picks.split('id="picksBoard" hidden').length-1,1,'the card container starts hidden');
    assert(picks.indexOf('id="picksBoard"')<picks.indexOf('id="pickHead"'),'the cards come before the table');
    assert(picks.includes('<div class="scroll"><table><thead id="pickHead"></thead><tbody id="pickBody"></tbody></table></div>'),'the comparison table is unchanged');
    assert.match(picks,/<p><span class="pm-copy-table">Side-by-side picks for D\.C\., JC, DJS and Thaddeus\. Matchup headers show full-field ownership when available\.<\/span><span class="pm-copy-cards">[^<]+<\/span><\/p>/,'the table copy is kept and the card copy is beside it');
    assert.equal(picks.split('<dialog class="pm-dialog" id="picksEntrants" aria-labelledby="picksEntrantsTitle">').length-1,1,'one entry selection dialog');
    assert(picks.indexOf('<dialog')>picks.indexOf('id="pickBody"'),'the dialog follows the table');
    assert(picks.includes('<h2 id="picksEntrantsTitle">Entries to compare</h2>'));
    assert.equal(picks.split('data-picks-close').length-1,2,'a close control in the head and Done');
    assert(picks.includes('<div class="pm-sheet-list" data-picks-entrants></div>'));
    assert(picks.includes('<button type="button" class="share-action" data-picks-entrant="*">Select all</button>'));
    assert(picks.includes('<p class="pm-sheet-status" data-picks-dialog-note role="status" aria-live="polite"></p>'));
    assert(!/(?:src|href)="(?:https?:)?\/\//.test(picks.slice(picks.indexOf('<dialog'),picks.indexOf('</dialog>'))),'the dialog loads nothing remote');
    for(const id of ['pickHead','pickBody','picksFilters','picksBoard','picksEntrants','picksEntrantsTitle'])assert.equal(index.split(`id="${id}"`).length-1,1,`index.html has exactly one #${id}`);
  });
}

// ---- V1.4 final premium polish version discipline. Each precached asset is checked against the bytes and version it had in
// pool-center-shell-v27 (the compact UX candidate b52afd6, PR #15). The polish changes the bytes of index.html (the entry
// selection panel's card name labels setting), picks-mobile.js and picks-mobile.css, so exactly the two mobile assets roll
// their version (to v=3); it adds no shell asset and touches no app module; every other asset keeps its bytes and version,
// and the shell cache rolls to v28. Mixed versions stay safe: the page names the module and the stylesheet at one version, a
// page cached before the deploy loads v=2 of both with the markup v=2 needs (only v=3 reads the setting), and the apps answer
// the same picks and rules requests as before.
const ppFailures=[];
const pp=async(name,check)=>{try{await check()}catch(error){ppFailures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
{
  const {createHash}=await import('node:crypto');
  const bytes=path=>{try{return readFileSync(new URL(`./${path}`,import.meta.url))}catch{return null}};
  const digest=b=>createHash('sha256').update(b).digest('hex'),sha=path=>{const b=bytes(path);return SEASON_RECORD.before[path]??(b?digest(b):null)};
  const V27={
    'index.html':[null,'bf260f31e185bdffe8e202a7aff691910467add32f33702c5a779a782a6bb600'],
    'style.css':['premium-v3','83cce4ed122a251791d3f272b9cf5bed94c849dac9a0ad74d39bef784dcdf815'],
    'slate.css':['slate-v1','58f87ea913d974f98f9bab54c1c3d74bd608f723b47fe491128d96016937abdb'],
    'weekly.css':['premium-v3','fe917b9123af034c887fc3290e052c07ba6d1a7ed72ff0e9286a6f53ea6a1f44'],
    'weekly-app.js':['weekly-v23','7efcceefa199c211581262b977a70c86d5a7b6a586f714fb72dd79015c3eb782'],
    'public-math.js':['3','9603a2703316bde8f223ff9e58389110b8851f6f95b588cd87254fab0c12c694'],
    'survivor.css':['4','ec104e2e22394460c9a0ee473e84d47d87eb5e72eb7cf1f67135f626978b4938'],
    'survivor-app.js':['12','be0a2f03ecf92fc419b0d5ec77f63ef372d5e7598d74d5f666dc06a379f38d06'],
    'survivor-math.js':['7','3aebca4ad08412658e7d0fc4b9f0207d829e2b9f718579f556594e13373b634f'],
    'contest-rulings.js':['2','5422cd96a48333f4eceaaf0d6b300b30f0a09d24b34de42a619e20e8fc401a77'],
    'score-feed-proxy.js':['2','b13635d4706099c67272b8ae739e9a363b21342bb2a87af1581847dc936747b7'],
    'pwa.js':['1','febf3af70464731d65d56beb3a88ee5f8587808eeebf52f97b06211d47bb34da'],
    'share-card.js':['2','e5653e8837ed9ab0df03d64d56c5390817913c89ba6e1ea531f1f87f5fb4ae83'],
    'share-ui.js':['2','be272771bf91024b6604f395843e6d9889bc5989d54b67db8e4388728d4fdf12'],
    'share.css':['1','32beaa9657dcae9ac5ff899261ee64f6188011f8e82e3de8de606721964f5dd4'],
    'home-dashboard.js':['1','cab9d67b73b4eb3e97d0f2faf6a6282c26f1cf6a05bb21ca830768ff5669a6f0'],
    'home-dashboard.css':['1','f11331d27e0db68f71d488bcab35b5dcd0353ce780874155d395da2e76c8722c'],
    'picks-mobile.js':['2','071687886cb9bfd21f899c96432581dde0c3125831eb13f8a073b008f565d370'],
    'picks-mobile.css':['2','a9be121b117121ff05ea450995568b89f6992e51ada8f26e4b2c2dbaf377b322'],
    'manifest.webmanifest':[null,'b6508c471231b597c8296084d4749d9004fe07cb33247a2e52e57775c35d53cf'],
    'assets/pool-center-icon.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3'],
    'assets/pool-center-icon-192.svg':[null,'7cbd4c5a5fc061fb572e4b6e284ced95310da3d8a46c538c5ba3717d2d8a86e9'],
    'assets/pool-center-icon-512.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3']
  };
  const V27_WORKER='283cd4ed86229ae9b6d106fc1e4f3d3d34688792d2fd590244bd4defc2458f1f';
  const CHANGED=new Set(['index.html','picks-mobile.js','picks-mobile.css']);
  // The shell as the polish left it: the two mobile assets at v=3, the cache at v28.
  const index=indexBeforeAccordion,source=sourceBeforeAccordion;
  const cacheName=source.match(/const CACHE='([^']+)'/)?.[1];
  const entries=shellBeforeSeasonRecord(precached).map(withoutPicksSlates).map(withoutPicksAccordion).map(url=>{const u=new URL(url),path=u.pathname.replace('/nfl-pool/','')||'index.html';return{url,path,version:u.searchParams.get('v')}});
  await pp('the polish changes exactly the page, the mobile module and the mobile stylesheet, rolls exactly the two mobile versions to v=3 and adds no shell asset (against pool-center-shell-v27)',()=>{
    const problems=[];
    for(const {path,version} of entries){
      const before=V27[path];
      if(!before){problems.push(`${path} is new to the shell: the polish adds no shell asset`);continue}
      if(before[0]===null)continue;
      const changed=sha(path)!==before[1];
      if(changed&&version===before[0])problems.push(`${path} changed but is still precached at v=${version}`);
      if(!changed&&version!==before[0])problems.push(`${path} is unchanged but its version moved from v=${before[0]} to v=${version}`);
      if(changed&&!CHANGED.has(path))problems.push(`${path} is outside the polish and must keep its bytes`);
    }
    for(const path of Object.keys(V27))if(!entries.some(e=>e.path===path))problems.push(`${path} must stay precached`);
    for(const path of CHANGED)if(sha(path)===V27[path][1])problems.push(`${path} must change for the polish`);
    for(const [asset,,after] of PICKS_POLISH.versions)if(entries.find(e=>e.path===asset)?.version!==after)problems.push(`${asset} must be precached at v=${after}`);
    for(const path of Object.keys(V27))if(!CHANGED.has(path)&&sha(path)!==V27[path][1])problems.push(`${path} is outside the polish and must keep its bytes`);
    assert.deepEqual(problems,[]);
  });
  await pp('the polish rolls the shell cache from pool-center-shell-v27 to v28',()=>assert.equal(cacheName,PICKS_POLISH.cache[1]));
  await pp('the page differs from the compact UX page only in the panel’s card name labels setting and the two mobile versions',()=>{
    for(const {start} of PICKS_POLISH.regions)assert.equal(index.split(start).length-1,1,`the page carries ${start.trim().slice(0,60)}… exactly once`);
    assert.equal(digest(Buffer.from(withoutPicksPolish(index),'utf8')),V27['index.html'][1],'with the polish taken out, the page is byte-identical to the compact UX page');
    assert.notEqual(digest(Buffer.from(index,'utf8')),V27['index.html'][1]);
  });
  await pp('the worker differs from the compact UX worker only in its cache name and the two mobile versions (strategy unchanged)',()=>{
    assert.equal(digest(Buffer.from(withoutPicksPolish(source),'utf8')),V27_WORKER,'with the polish taken out, the worker is byte-identical to the compact UX worker');
  });
  await pp('the page and the worker name the module and the stylesheet at one version, v=3, the precached one; v=2 is neither precached nor loaded',()=>{
    for(const [path,version] of [['picks-mobile.js','3'],['picks-mobile.css','3']]){
      const escaped=path.replace(/[.]/g,'\\.');
      for(const [label,text] of [['index.html',index],['service-worker.js',source]]){
        const named=new Set([...text.matchAll(new RegExp(`${escaped}\\?v=([^'"&\\s]+)`,'g'))].map(m=>m[1]));
        assert.deepEqual([...named],[version],`${label} names ${path} at ${[...named].join(', ')}; only v=${version} is precached`);
      }
    }
    for(const asset of ['picks-mobile.js?v=2','picks-mobile.css?v=2'])assert(!source.includes(`'./${asset}'`),`the worker must no longer precache ${asset}`);
    assert(!index.includes('picks-mobile.js?v=2"')&&!index.includes('picks-mobile.css?v=2"'),'the page must no longer load the superseded mobile versions');
  });
  await pp('picks-mobile.js still imports nothing, reaches no network, loads no remote resource and starts no timer; the apps keep their baseline bytes and look for no mobile markup',()=>{
    assert.deepEqual([...bytes('picks-mobile.js').toString('utf8').matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map(m=>m[1]),[]);
    for(const file of ['picks-mobile.js','picks-mobile.css']){
      const text=bytes(file).toString('utf8');
      assert(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|import\s*\(/.test(text),`${file} must not make requests`);
      assert(!/https?:\/\//.test(text),`${file} must not name a remote resource`);
      assert(!/setInterval|setTimeout/.test(text),`${file} must start no timer`);
    }
    for(const app of ['weekly-app.js','survivor-app.js']){
      assert.equal(sha(app),V27[app][1],`${app} keeps its bytes`);
      assert(!/getElementById\(['"`](?:picks|pm-)|\$\(['"`]picks|data-picks|data-rules|rules-toggle|picksBoard|picksFilters|picksEntrants|picksLabels/.test(bytes(app).toString('utf8')),`${app} must not look for mobile markup`);
    }
  });
  await pp('index.html: the entry selection dialog holds the card name labels setting after the list and before the status line, a labelled group with the Compact and Full labels buttons and nothing remote; the rest of the panel is as the compact UX left it',()=>{
    const open=index.indexOf('<dialog class="pm-dialog" id="picksEntrants"'),dialog=index.slice(open,index.indexOf('</dialog>',open));
    assert.equal(dialog.split('<div class="pm-sheet-setting" role="group" aria-labelledby="picksLabelsTitle">').length-1,1,'one setting group');
    assert(dialog.includes('<span class="pm-sheet-setting-title" id="picksLabelsTitle">Card name labels</span>'),'the group is named');
    assert(dialog.includes('<button type="button" class="pm-segment" data-picks-labels="compact" aria-pressed="false">Compact</button><button type="button" class="pm-segment" data-picks-labels="full" aria-pressed="false">Full labels</button>'),'two pressed-state buttons');
    assert.equal(dialog.split('data-picks-labels=').length-1,2,'exactly two label modes');
    const list=dialog.indexOf('data-picks-entrants'),setting=dialog.indexOf('pm-sheet-setting'),status=dialog.indexOf('data-picks-dialog-note'),actions=dialog.indexOf('pm-sheet-actions');
    assert(list>=0&&list<setting&&setting<status&&status<actions,'the list, then the setting, then the status, then the actions');
    assert(!/(?:src|href)="(?:https?:)?\/\//.test(dialog),'the dialog loads nothing remote');
    assert.equal(dialog.split('data-picks-close').length-1,2,'a close control in the head and Done');
    assert(dialog.includes('<div class="pm-sheet-list" data-picks-entrants></div>')&&dialog.includes('<button type="button" class="share-action" data-picks-entrant="*">Select all</button>'));
    for(const id of ['picksEntrants','picksEntrantsTitle','picksLabelsTitle'])assert.equal(index.split(`id="${id}"`).length-1,1,`index.html has exactly one #${id}`);
  });
}

// ---- V1.4 collapsible slate groups version discipline. Each precached asset is checked against the bytes and version it
// had in pool-center-shell-v28 (main 8ed545c, the production baseline). The feature changes the bytes of picks-mobile.js and
// picks-mobile.css, so exactly the two mobile assets roll their version (to v=4); it changes the page only by those two
// versions (the slates are rendered by the module into the containers the page already has), adds no shell asset and touches
// no app module; every other asset keeps its bytes and version, and the shell cache rolls to v29. Mixed versions stay safe:
// the page names the module and the stylesheet at one version, a page cached before the deploy loads v=3 of both with the
// markup it has, and the apps answer the same picks and rules requests as before.
const paFailures=[];
const pa=async(name,check)=>{try{await check()}catch(error){paFailures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
{
  const {createHash}=await import('node:crypto');
  const bytes=path=>{try{return readFileSync(new URL(`./${path}`,import.meta.url))}catch{return null}};
  const digest=b=>createHash('sha256').update(b).digest('hex'),sha=path=>{const b=bytes(path);return SEASON_RECORD.before[path]??(b?digest(b):null)};
  const V28={
    'index.html':[null,'801009d08fef64668582990035e428bec5899a228f9f102b8954f826d5641948'],
    'style.css':['premium-v3','83cce4ed122a251791d3f272b9cf5bed94c849dac9a0ad74d39bef784dcdf815'],
    'slate.css':['slate-v1','58f87ea913d974f98f9bab54c1c3d74bd608f723b47fe491128d96016937abdb'],
    'weekly.css':['premium-v3','fe917b9123af034c887fc3290e052c07ba6d1a7ed72ff0e9286a6f53ea6a1f44'],
    'weekly-app.js':['weekly-v23','7efcceefa199c211581262b977a70c86d5a7b6a586f714fb72dd79015c3eb782'],
    'public-math.js':['3','9603a2703316bde8f223ff9e58389110b8851f6f95b588cd87254fab0c12c694'],
    'survivor.css':['4','ec104e2e22394460c9a0ee473e84d47d87eb5e72eb7cf1f67135f626978b4938'],
    'survivor-app.js':['12','be0a2f03ecf92fc419b0d5ec77f63ef372d5e7598d74d5f666dc06a379f38d06'],
    'survivor-math.js':['7','3aebca4ad08412658e7d0fc4b9f0207d829e2b9f718579f556594e13373b634f'],
    'contest-rulings.js':['2','5422cd96a48333f4eceaaf0d6b300b30f0a09d24b34de42a619e20e8fc401a77'],
    'score-feed-proxy.js':['2','b13635d4706099c67272b8ae739e9a363b21342bb2a87af1581847dc936747b7'],
    'pwa.js':['1','febf3af70464731d65d56beb3a88ee5f8587808eeebf52f97b06211d47bb34da'],
    'share-card.js':['2','e5653e8837ed9ab0df03d64d56c5390817913c89ba6e1ea531f1f87f5fb4ae83'],
    'share-ui.js':['2','be272771bf91024b6604f395843e6d9889bc5989d54b67db8e4388728d4fdf12'],
    'share.css':['1','32beaa9657dcae9ac5ff899261ee64f6188011f8e82e3de8de606721964f5dd4'],
    'home-dashboard.js':['1','cab9d67b73b4eb3e97d0f2faf6a6282c26f1cf6a05bb21ca830768ff5669a6f0'],
    'home-dashboard.css':['1','f11331d27e0db68f71d488bcab35b5dcd0353ce780874155d395da2e76c8722c'],
    'picks-mobile.js':['3','8450f8679947a90aed891f1f617c8ecd3f52fb35d2a2a5ceea5ae97a9939b7a9'],
    'picks-mobile.css':['3','3b0a028f1b28cc2c57408cce025a0422d79479cd18b5368299ff6cb9a2da0d92'],
    'manifest.webmanifest':[null,'b6508c471231b597c8296084d4749d9004fe07cb33247a2e52e57775c35d53cf'],
    'assets/pool-center-icon.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3'],
    'assets/pool-center-icon-192.svg':[null,'7cbd4c5a5fc061fb572e4b6e284ced95310da3d8a46c538c5ba3717d2d8a86e9'],
    'assets/pool-center-icon-512.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3']
  };
  const V28_WORKER='070d27ebddd5bbb248efdeba5c2524463f4b38db4a51d9f3da4074eeb0e794bd';
  const CHANGED=new Set(['index.html','picks-mobile.js','picks-mobile.css']);
  // The shell as the slate groups left it: the two mobile assets at v=4, the cache at v29.
  const index=indexBeforeSlates,source=sourceBeforeSlates;
  const cacheName=source.match(/const CACHE='([^']+)'/)?.[1];
  const entries=shellBeforeSeasonRecord(precached).map(withoutPicksSlates).map(url=>{const u=new URL(url),path=u.pathname.replace('/nfl-pool/','')||'index.html';return{url,path,version:u.searchParams.get('v')}});
  await pa('the slate groups change exactly the page, the mobile module and the mobile stylesheet, roll exactly the two mobile versions to v=4 and add no shell asset (against pool-center-shell-v28)',()=>{
    const problems=[];
    for(const {path,version} of entries){
      const before=V28[path];
      if(!before){problems.push(`${path} is new to the shell: the slate groups add no shell asset`);continue}
      if(before[0]===null)continue;
      const changed=sha(path)!==before[1];
      if(changed&&version===before[0])problems.push(`${path} changed but is still precached at v=${version}`);
      if(!changed&&version!==before[0])problems.push(`${path} is unchanged but its version moved from v=${before[0]} to v=${version}`);
      if(changed&&!CHANGED.has(path))problems.push(`${path} is outside the slate groups and must keep its bytes`);
    }
    for(const path of Object.keys(V28))if(!entries.some(e=>e.path===path))problems.push(`${path} must stay precached`);
    for(const path of CHANGED)if(sha(path)===V28[path][1])problems.push(`${path} must change for the slate groups`);
    for(const [asset,,after] of PICKS_ACCORDION.versions)if(entries.find(e=>e.path===asset)?.version!==after)problems.push(`${asset} must be precached at v=${after}`);
    for(const path of Object.keys(V28))if(!CHANGED.has(path)&&sha(path)!==V28[path][1])problems.push(`${path} is outside the slate groups and must keep its bytes`);
    assert.deepEqual(problems,[]);
  });
  await pa('the slate groups roll the shell cache from pool-center-shell-v28 to v29',()=>assert.equal(cacheName,PICKS_ACCORDION.cache[1]));
  await pa('the page differs from the polish page only in the two mobile versions: no markup the slate groups depend on',()=>{
    assert.equal(digest(Buffer.from(withoutPicksAccordion(index),'utf8')),V28['index.html'][1],'with the slate groups taken out, the page is byte-identical to the polish page');
    assert.notEqual(digest(Buffer.from(index,'utf8')),V28['index.html'][1]);
    assert(!/data-picks-slate|pm-slate/.test(index),'the slates are rendered by the module into the containers the page already has');
  });
  await pa('the worker differs from the polish worker only in its cache name and the two mobile versions (strategy unchanged)',()=>{
    assert.equal(digest(Buffer.from(withoutPicksAccordion(source),'utf8')),V28_WORKER,'with the slate groups taken out, the worker is byte-identical to the polish worker');
  });
  await pa('the page and the worker name the module and the stylesheet at one version, v=4, the precached one; v=3 is neither precached nor loaded',()=>{
    for(const [path,version] of [['picks-mobile.js','4'],['picks-mobile.css','4']]){
      const escaped=path.replace(/[.]/g,'\\.');
      for(const [label,text] of [['index.html',index],['service-worker.js',source]]){
        const named=new Set([...text.matchAll(new RegExp(`${escaped}\\?v=([^'"&\\s]+)`,'g'))].map(m=>m[1]));
        assert.deepEqual([...named],[version],`${label} names ${path} at ${[...named].join(', ')}; only v=${version} is precached`);
      }
    }
    for(const asset of ['picks-mobile.js?v=3','picks-mobile.css?v=3'])assert(!source.includes(`'./${asset}'`),`the worker must no longer precache ${asset}`);
    assert(!index.includes('picks-mobile.js?v=3"')&&!index.includes('picks-mobile.css?v=3"'),'the page must no longer load the superseded mobile versions');
  });
  await pa('picks-mobile.js still imports nothing, reaches no network, loads no remote resource and starts no timer; the apps keep their baseline bytes and look for no mobile markup',()=>{
    assert.deepEqual([...bytes('picks-mobile.js').toString('utf8').matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map(m=>m[1]),[]);
    for(const file of ['picks-mobile.js','picks-mobile.css']){
      const text=bytes(file).toString('utf8');
      assert(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|import\s*\(/.test(text),`${file} must not make requests`);
      assert(!/https?:\/\//.test(text),`${file} must not name a remote resource`);
      assert(!/setInterval|setTimeout/.test(text),`${file} must start no timer`);
    }
    for(const app of ['weekly-app.js','survivor-app.js']){
      assert.equal(sha(app),V28[app][1],`${app} keeps its bytes`);
      assert(!/getElementById\(['"`](?:picks|pm-)|\$\(['"`]picks|data-picks|data-rules|rules-toggle|picksBoard|picksFilters|picksEntrants|picksLabels|pm-slate/.test(bytes(app).toString('utf8')),`${app} must not look for mobile markup`);
    }
  });
  await pa('picks-mobile.js renders each kickoff slate as a disclosure (a heading whose one control is a button with aria-expanded and aria-controls) with the Expand all and Collapse all controls, and the stylesheet gives the controls 44px and 42px targets and visible focus',()=>{
    const module=bytes('picks-mobile.js').toString('utf8'),css=bytes('picks-mobile.css').toString('utf8');
    assert(module.includes('<h3 class="pm-group-title"><button type="button" class="pm-slate-toggle" data-picks-slate-toggle="'),'the heading holds the control');
    assert(module.includes('aria-expanded="${on}" aria-controls="${esc(id)}"')&&module.includes('<div class="pm-slate-body" id="${esc(id)}"'),'the control names its state and the body it controls');
    assert(module.includes('data-picks-slates="expand">Expand all</button>')&&module.includes('data-picks-slates="collapse">Collapse all</button>'),'Expand all and Collapse all');
    assert.match(css,/\.pm-slate-toggle\{[^}]*min-height:44px/);assert.match(css,/\.pm-slates-action\{[^}]*min-height:42px/);
    assert(css.includes('.pm-slate-toggle:focus-visible')&&css.includes('.pm-slates-action:focus-visible'),'visible focus');
  });
}

// ---- V1.4 multi-select slates version discipline. Each precached asset is checked against the bytes and version it had in
// pool-center-shell-v29 (main 4cd23e0, the production baseline). The feature changes the bytes of index.html (the slate
// selection panel), picks-mobile.js and picks-mobile.css, so exactly the two mobile assets roll their version (to v=5); it adds
// no shell asset and touches no app module; every other asset keeps its bytes and version, and the shell cache rolls to v30.
// Mixed versions stay safe: the page names the module and the stylesheet at one version, a page cached before the deploy loads
// v=4 of both with the markup v=4 needs (only v=5 reads the slate panel), and the apps answer the same picks and rules requests
// as before.
const psFailures=[];
const ps=async(name,check)=>{try{await check()}catch(error){psFailures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
{
  const {createHash}=await import('node:crypto');
  const bytes=path=>{try{return readFileSync(new URL(`./${path}`,import.meta.url))}catch{return null}};
  const digest=b=>createHash('sha256').update(b).digest('hex'),sha=path=>{const b=bytes(path);return SEASON_RECORD.before[path]??(b?digest(b):null)};
  const V29={
    'index.html':[null,'6f407c4585cf994456c257ec411b39ba839b0f77bf73e981c13a295587032322'],
    'style.css':['premium-v3','83cce4ed122a251791d3f272b9cf5bed94c849dac9a0ad74d39bef784dcdf815'],
    'slate.css':['slate-v1','58f87ea913d974f98f9bab54c1c3d74bd608f723b47fe491128d96016937abdb'],
    'weekly.css':['premium-v3','fe917b9123af034c887fc3290e052c07ba6d1a7ed72ff0e9286a6f53ea6a1f44'],
    'weekly-app.js':['weekly-v23','7efcceefa199c211581262b977a70c86d5a7b6a586f714fb72dd79015c3eb782'],
    'public-math.js':['3','9603a2703316bde8f223ff9e58389110b8851f6f95b588cd87254fab0c12c694'],
    'survivor.css':['4','ec104e2e22394460c9a0ee473e84d47d87eb5e72eb7cf1f67135f626978b4938'],
    'survivor-app.js':['12','be0a2f03ecf92fc419b0d5ec77f63ef372d5e7598d74d5f666dc06a379f38d06'],
    'survivor-math.js':['7','3aebca4ad08412658e7d0fc4b9f0207d829e2b9f718579f556594e13373b634f'],
    'contest-rulings.js':['2','5422cd96a48333f4eceaaf0d6b300b30f0a09d24b34de42a619e20e8fc401a77'],
    'score-feed-proxy.js':['2','b13635d4706099c67272b8ae739e9a363b21342bb2a87af1581847dc936747b7'],
    'pwa.js':['1','febf3af70464731d65d56beb3a88ee5f8587808eeebf52f97b06211d47bb34da'],
    'share-card.js':['2','e5653e8837ed9ab0df03d64d56c5390817913c89ba6e1ea531f1f87f5fb4ae83'],
    'share-ui.js':['2','be272771bf91024b6604f395843e6d9889bc5989d54b67db8e4388728d4fdf12'],
    'share.css':['1','32beaa9657dcae9ac5ff899261ee64f6188011f8e82e3de8de606721964f5dd4'],
    'home-dashboard.js':['1','cab9d67b73b4eb3e97d0f2faf6a6282c26f1cf6a05bb21ca830768ff5669a6f0'],
    'home-dashboard.css':['1','f11331d27e0db68f71d488bcab35b5dcd0353ce780874155d395da2e76c8722c'],
    'picks-mobile.js':['4','9f01e491b11dde3d648eb80bc192aa3e6c85655df9aae0186b565fa5af19f7a0'],
    'picks-mobile.css':['4','840e21a3955ab580efed8a3a9e0f28a65003f01f407a89ccb3a0a586296eb4f1'],
    'manifest.webmanifest':[null,'b6508c471231b597c8296084d4749d9004fe07cb33247a2e52e57775c35d53cf'],
    'assets/pool-center-icon.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3'],
    'assets/pool-center-icon-192.svg':[null,'7cbd4c5a5fc061fb572e4b6e284ced95310da3d8a46c538c5ba3717d2d8a86e9'],
    'assets/pool-center-icon-512.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3']
  };
  const V29_WORKER='a2c98c486b49f91be07b5504e8c97f69a54b416f657990707c83629dbf62753c';
  const CHANGED=new Set(['index.html','picks-mobile.js','picks-mobile.css']);
  // The shell as the multi-select slates left it: before the season record's assets, page markup and weekly-app.js version.
  const index=indexBeforeSeason,source=sourceBeforeSeason;
  const cacheName=source.match(/const CACHE='([^']+)'/)?.[1];
  const entries=shellBeforeSeasonRecord(precached).map(url=>{const u=new URL(url),path=u.pathname.replace('/nfl-pool/','')||'index.html';return{url,path,version:u.searchParams.get('v')}});
  await ps('the multi-select slates change exactly the page, the mobile module and the mobile stylesheet, roll exactly the two mobile versions to v=5 and add no shell asset (against pool-center-shell-v29)',()=>{
    const problems=[];
    for(const {path,version} of entries){
      const before=V29[path];
      if(!before){problems.push(`${path} is new to the shell: the multi-select slates add no shell asset`);continue}
      if(before[0]===null)continue;
      const changed=sha(path)!==before[1];
      if(changed&&version===before[0])problems.push(`${path} changed but is still precached at v=${version}`);
      if(!changed&&version!==before[0])problems.push(`${path} is unchanged but its version moved from v=${before[0]} to v=${version}`);
      if(changed&&!CHANGED.has(path))problems.push(`${path} is outside the multi-select slates and must keep its bytes`);
    }
    for(const path of Object.keys(V29))if(!entries.some(e=>e.path===path))problems.push(`${path} must stay precached`);
    for(const path of CHANGED)if(sha(path)===V29[path][1])problems.push(`${path} must change for the multi-select slates`);
    for(const [asset,,after] of PICKS_SLATES.versions)if(entries.find(e=>e.path===asset)?.version!==after)problems.push(`${asset} must be precached at v=${after}`);
    for(const path of Object.keys(V29))if(!CHANGED.has(path)&&sha(path)!==V29[path][1])problems.push(`${path} is outside the multi-select slates and must keep its bytes`);
    assert.deepEqual(problems,[]);
  });
  await ps('the multi-select slates roll the shell cache from pool-center-shell-v29 to v30',()=>assert.equal(cacheName,PICKS_SLATES.cache[1]));
  await ps('the page differs from the slate groups page only in the slate selection panel and the two mobile versions',()=>{
    for(const {start} of PICKS_SLATES.regions)assert.equal(index.split(start).length-1,1,`the page carries ${start.trim().slice(0,60)}… exactly once`);
    assert.equal(digest(Buffer.from(withoutPicksSlates(index),'utf8')),V29['index.html'][1],'with the multi-select slates taken out, the page is byte-identical to the slate groups page');
    assert.notEqual(digest(Buffer.from(index,'utf8')),V29['index.html'][1]);
  });
  await ps('the worker differs from the slate groups worker only in its cache name and the two mobile versions (strategy unchanged)',()=>{
    assert.equal(digest(Buffer.from(withoutPicksSlates(source),'utf8')),V29_WORKER,'with the multi-select slates taken out, the worker is byte-identical to the slate groups worker');
  });
  await ps('the page and the worker name the module and the stylesheet at one version, v=5, the precached one; v=4 is neither precached nor loaded',()=>{
    for(const [path,version] of [['picks-mobile.js','5'],['picks-mobile.css','5']]){
      const escaped=path.replace(/[.]/g,'\\.');
      for(const [label,text] of [['index.html',index],['service-worker.js',source]]){
        const named=new Set([...text.matchAll(new RegExp(`${escaped}\\?v=([^'"&\\s]+)`,'g'))].map(m=>m[1]));
        assert.deepEqual([...named],[version],`${label} names ${path} at ${[...named].join(', ')}; only v=${version} is precached`);
      }
    }
    for(const asset of ['picks-mobile.js?v=4','picks-mobile.css?v=4'])assert(!source.includes(`'./${asset}'`),`the worker must no longer precache ${asset}`);
    assert(!index.includes('picks-mobile.js?v=4"')&&!index.includes('picks-mobile.css?v=4"'),'the page must no longer load the superseded mobile versions');
  });
  await ps('picks-mobile.js still imports nothing, reaches no network, loads no remote resource and starts no timer, and remembers the slates under their own versioned key; the apps keep their baseline bytes and look for no mobile markup',()=>{
    const module=bytes('picks-mobile.js').toString('utf8');
    assert.deepEqual([...module.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map(m=>m[1]),[]);
    for(const file of ['picks-mobile.js','picks-mobile.css']){
      const text=bytes(file).toString('utf8');
      assert(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|import\s*\(/.test(text),`${file} must not make requests`);
      assert(!/https?:\/\//.test(text),`${file} must not name a remote resource`);
      assert(!/setInterval|setTimeout/.test(text),`${file} must start no timer`);
    }
    assert(module.includes("export const SLATES_KEY='poolcenter.picks.slates.v1';")&&module.includes("export const STORAGE_KEY='poolcenter.picks.v1';")&&module.includes("export const LABELS_KEY='poolcenter.picks.labels.v1';"),'three keys, the earlier two unchanged');
    for(const app of ['weekly-app.js','survivor-app.js']){
      assert.equal(sha(app),V29[app][1],`${app} keeps its bytes`);
      assert(!/getElementById\(['"`](?:picks|pm-)|\$\(['"`]picks|data-picks|data-rules|rules-toggle|picksBoard|picksFilters|picksEntrants|picksLabels|picksSlates|pm-slate/.test(bytes(app).toString('utf8')),`${app} must not look for mobile markup`);
    }
  });
  await ps('index.html: the slate selection dialog follows the entry selection dialog, a labelled modal panel built like it (a close control and Done, Select all, the list the module fills, a live status line) and loads nothing remote; the slate selector is gone and no slate control is permanently on the page',()=>{
    const open=index.indexOf('<dialog class="pm-dialog" id="picksSlates"'),dialog=index.slice(open,index.indexOf('</dialog>',open));
    assert(open>index.indexOf('<dialog class="pm-dialog" id="picksEntrants"'),'after the entry selection dialog');
    assert(dialog.startsWith('<dialog class="pm-dialog" id="picksSlates" aria-labelledby="picksSlatesTitle">')&&dialog.includes('<h2 id="picksSlatesTitle">Slates to show</h2>'),'a labelled dialog');
    assert.equal(dialog.split('data-picks-slates-close').length-1,2,'a close control in the head and Done');
    assert(dialog.includes('<div class="pm-sheet-list" data-picks-slate-list></div>')&&dialog.includes('<button type="button" class="share-action" data-picks-slate-choice="*">Select all</button>'));
    assert(dialog.includes('<p class="pm-sheet-status" data-picks-slates-note role="status" aria-live="polite"></p>'),'a live status line');
    assert(!/(?:src|href)="(?:https?:)?\/\//.test(dialog),'the dialog loads nothing remote');
    assert(!/data-picks-slate-choice|data-picks-slates-open|data-picks-slate-list/.test(index.slice(0,index.indexOf('<dialog class="pm-dialog" id="picksEntrants"'))),'no slate control outside the panel');
    for(const id of ['picksSlates','picksSlatesTitle','picksEntrants','picksEntrantsTitle','picksBoard','picksFilters'])assert.equal(index.split(`id="${id}"`).length-1,1,`index.html has exactly one #${id}`);
  });
  await ps('picks-mobile.js renders one Slates control that opens the slate panel in place of the slate selector, and the stylesheet keeps it a 44px target that never widens its row',()=>{
    const module=bytes('picks-mobile.js').toString('utf8'),css=bytes('picks-mobile.css').toString('utf8');
    assert(module.includes('data-picks-slates-open aria-haspopup="dialog" aria-expanded="false" aria-controls="picksSlates"'),'one control naming the panel it opens');
    assert(!/<select|data-picks-slate>|pm-select/.test(module)&&!/\.pm-select/.test(css),'no slate selector');
    assert.match(css,/\.pm-compare\{[^}]*min-height:44px/);assert.match(css,/\.pm-compare\{[^}]*flex:1 1 150px;min-width:0;/);
    assert(css.includes('.pm-compare b{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px}'),'a long summary is cut, never widening the row');
  });
}

// ---- Season record version discipline. Each precached asset is checked against the bytes and version it had in
// pool-center-shell-v30 (main 6f4a3b8, the production baseline). The feature changes the bytes of index.html (the season
// strip container in the Live Standings body, the Season Record card on Standings, its stylesheet link and module script) and
// of weekly-app.js (its poolcenter:season answers), so exactly weekly-app.js rolls its version (to weekly-v24); it adds
// exactly season-record.js and season-record.css, each at v=1; every other asset keeps its bytes and version, and the shell
// cache rolls to v31. Mixed versions stay safe: a page cached before the deploy has no season containers and never loads
// season-record.js; weekly-v24 only answers a poolcenter:season request, which nothing else sends; and season-record.js reads
// nothing and shows nothing until weekly-v24 answers that request with a week on screen.
const ssFailures=[];
const ss=async(name,check)=>{try{await check()}catch(error){ssFailures.push(`${name}: [${error?.code||error?.name}] ${error?.message||error}`)}};
{
  const {createHash}=await import('node:crypto');
  const bytes=path=>{try{return readFileSync(new URL(`./${path}`,import.meta.url))}catch{return null}};
  const digest=b=>createHash('sha256').update(b).digest('hex'),sha=path=>{const b=bytes(path);return b?digest(b):null};
  const V30={
    'index.html':[null,'1670f05f397d0483800d170aa43cd7ee2fcb68ffe8206dc87df2cfc6cb6f97a3'],
    'style.css':['premium-v3','83cce4ed122a251791d3f272b9cf5bed94c849dac9a0ad74d39bef784dcdf815'],
    'slate.css':['slate-v1','58f87ea913d974f98f9bab54c1c3d74bd608f723b47fe491128d96016937abdb'],
    'weekly.css':['premium-v3','fe917b9123af034c887fc3290e052c07ba6d1a7ed72ff0e9286a6f53ea6a1f44'],
    'weekly-app.js':['weekly-v23','7efcceefa199c211581262b977a70c86d5a7b6a586f714fb72dd79015c3eb782'],
    'public-math.js':['3','9603a2703316bde8f223ff9e58389110b8851f6f95b588cd87254fab0c12c694'],
    'survivor.css':['4','ec104e2e22394460c9a0ee473e84d47d87eb5e72eb7cf1f67135f626978b4938'],
    'survivor-app.js':['12','be0a2f03ecf92fc419b0d5ec77f63ef372d5e7598d74d5f666dc06a379f38d06'],
    'survivor-math.js':['7','3aebca4ad08412658e7d0fc4b9f0207d829e2b9f718579f556594e13373b634f'],
    'contest-rulings.js':['2','5422cd96a48333f4eceaaf0d6b300b30f0a09d24b34de42a619e20e8fc401a77'],
    'score-feed-proxy.js':['2','b13635d4706099c67272b8ae739e9a363b21342bb2a87af1581847dc936747b7'],
    'pwa.js':['1','febf3af70464731d65d56beb3a88ee5f8587808eeebf52f97b06211d47bb34da'],
    'share-card.js':['2','e5653e8837ed9ab0df03d64d56c5390817913c89ba6e1ea531f1f87f5fb4ae83'],
    'share-ui.js':['2','be272771bf91024b6604f395843e6d9889bc5989d54b67db8e4388728d4fdf12'],
    'share.css':['1','32beaa9657dcae9ac5ff899261ee64f6188011f8e82e3de8de606721964f5dd4'],
    'home-dashboard.js':['1','cab9d67b73b4eb3e97d0f2faf6a6282c26f1cf6a05bb21ca830768ff5669a6f0'],
    'home-dashboard.css':['1','f11331d27e0db68f71d488bcab35b5dcd0353ce780874155d395da2e76c8722c'],
    'picks-mobile.js':['5','557223c6d920e4652b96da512198ed16e210b6c7bb758ac886159ca5b2269960'],
    'picks-mobile.css':['5','870d2fb477ac88ec6054763c3424f2d31955205ecddf53cbe34114f8836cc255'],
    'manifest.webmanifest':[null,'b6508c471231b597c8296084d4749d9004fe07cb33247a2e52e57775c35d53cf'],
    'assets/pool-center-icon.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3'],
    'assets/pool-center-icon-192.svg':[null,'7cbd4c5a5fc061fb572e4b6e284ced95310da3d8a46c538c5ba3717d2d8a86e9'],
    'assets/pool-center-icon-512.svg':[null,'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3']
  };
  const V30_WORKER='60229252c894222666533b40566315fd2d4599ed942bb8c9ca94f0fd366a0683';
  const CHANGED=new Set(['index.html','weekly-app.js']);
  const cacheName=source.match(/const CACHE='([^']+)'/)?.[1];
  const entries=precached.map(url=>{const u=new URL(url),path=u.pathname.replace('/nfl-pool/','')||'index.html';return{url,path,version:u.searchParams.get('v')}});
  await ss('the season record changes exactly the page and weekly-app.js, rolls exactly weekly-app.js to weekly-v24 and adds exactly season-record.js and season-record.css at v=1 (against pool-center-shell-v30)',()=>{
    const problems=[];
    for(const {path,version} of entries){
      const before=V30[path];
      if(!before){if(!SEASON_RECORD.assets.has(path))problems.push(`${path} is new to the shell but is not a season record asset`);else if(version!=='1')problems.push(`${path} is new and must be precached at v=1, not v=${version}`);continue}
      if(before[0]===null)continue;
      const changed=sha(path)!==before[1];
      if(changed&&version===before[0])problems.push(`${path} changed but is still precached at v=${version}`);
      if(!changed&&version!==before[0])problems.push(`${path} is unchanged but its version moved from v=${before[0]} to v=${version}`);
      if(changed&&!CHANGED.has(path))problems.push(`${path} is outside the season record and must keep its bytes`);
    }
    for(const path of Object.keys(V30))if(!entries.some(e=>e.path===path))problems.push(`${path} must stay precached`);
    for(const path of SEASON_RECORD.assets)if(!entries.some(e=>e.path===path))problems.push(`${path} must be precached`);
    for(const path of CHANGED)if(sha(path)===V30[path][1])problems.push(`${path} must change for the season record`);
    for(const [asset,,after] of SEASON_RECORD.versions)if(entries.find(e=>e.path===asset)?.version!==after)problems.push(`${asset} must be precached at v=${after}`);
    for(const path of Object.keys(V30))if(!CHANGED.has(path)&&sha(path)!==V30[path][1])problems.push(`${path} is outside the season record and must keep its bytes`);
    // Every earlier layer sees the changed files at these bytes, so they must be exactly the bytes the feature started from.
    for(const [path,hash] of Object.entries(SEASON_RECORD.before))if(!CHANGED.has(path)||hash!==V30[path][1])problems.push(`${path}: the earlier layers must see its pool-center-shell-v30 bytes`);
    assert.deepEqual(problems,[]);
  });
  await ss('the season record rolls the shell cache from pool-center-shell-v30 to v31',()=>assert.equal(cacheName,SEASON_RECORD.cache[1]));
  await ss('the page differs from the multi-select slates page only in the season containers, its stylesheet link and module script, and the weekly-app.js version',()=>{
    for(const addition of SEASON_RECORD.page)assert.equal(index.split(addition).length-1,1,`the page carries ${addition.trim()} exactly once`);
    for(const {start} of SEASON_RECORD.regions)assert.equal(index.split(start).length-1,1,`the page carries ${start.trim()}… exactly once`);
    assert.equal(digest(Buffer.from(withoutSeasonRecord(index),'utf8')),V30['index.html'][1],'with the season record taken out, the page is byte-identical to the multi-select slates page');
    assert.notEqual(digest(Buffer.from(index,'utf8')),V30['index.html'][1]);
  });
  await ss('the worker differs from the multi-select slates worker only in its cache name, the weekly-app.js version and the two season record entries (strategy unchanged)',()=>{
    assert.equal(digest(Buffer.from(withoutSeasonRecord(source),'utf8')),V30_WORKER,'with the season record taken out, the worker is byte-identical to the multi-select slates worker');
  });
  await ss('the page and the worker name each changed or new asset at one version, the precached one; weekly-v23 is neither precached nor loaded',()=>{
    for(const [path,version] of [['weekly-app.js','weekly-v24'],['season-record.js','1'],['season-record.css','1']]){
      const escaped=path.replace(/[.]/g,'\\.');
      for(const [label,text] of [['index.html',index],['service-worker.js',source]]){
        const named=new Set([...text.matchAll(new RegExp(`${escaped}\\?v=([^'"&\\s]+)`,'g'))].map(m=>m[1]));
        assert.deepEqual([...named],[version],`${label} names ${path} at ${[...named].join(', ')}; only v=${version} is precached`);
      }
    }
    assert(!source.includes("'./weekly-app.js?v=weekly-v23'")&&!index.includes('weekly-app.js?v=weekly-v23"'),'weekly-v23 is superseded');
  });
  await ss('weekly-app.js keeps exactly its two imports, so every page harness still loads it as it is; season-record.js imports only the evaluator, at its precached version',()=>{
    const imports=file=>[...bytes(file).toString('utf8').matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)].map(m=>m[1]);
    assert.deepEqual(imports('weekly-app.js'),['./public-math.js?v=3','./contest-rulings.js?v=2']);
    assert.deepEqual(imports('season-record.js'),['./contest-rulings.js?v=2']);
  });
  await ss('season-record.js only reads, with plain GET requests, from the hosts the page itself reads; it starts no timer of its own and keeps nothing beyond the page; its stylesheet loads nothing',()=>{
    const module=bytes('season-record.js').toString('utf8'),css=bytes('season-record.css').toString('utf8'),app=bytes('weekly-app.js').toString('utf8');
    const hosts=[...new Set([...module.matchAll(/https:\/\/[^'`\s/]+/g)].map(m=>m[0]))].sort();
    assert.deepEqual(hosts,['https://ep-muddy-forest-au7eygkw.apirest.c-10.us-east-1.aws.neon.tech','https://ep-muddy-forest-au7eygkw.neonauth.c-10.us-east-1.aws.neon.tech','https://site.api.espn.com']);
    for(const host of hosts)assert(app.includes(host),`weekly-app.js reads ${host} too`);
    assert(!/method\s*:|XMLHttpRequest|sendBeacon|WebSocket|EventSource|import\s*\(/.test(module),'no write, beacon, socket or dynamic import');
    assert(!/setInterval/.test(module),'no timer of its own: it reads after the page’s own refresh notifications');
    assert(!/localStorage|sessionStorage|indexedDB|caches\./.test(module),'nothing kept beyond the page');
    assert(!/https?:\/\/|url\(|@import/.test(css),'the stylesheet loads nothing');
  });
  await ss('index.html: the season strip sits in the Live Standings body after the rows weekly-app.js renders, the Season Record card follows Your Group on Standings, and each container appears exactly once',()=>{
    assert(index.includes('<div class="dash-body" id="dash-standings-body"><div class="home-standings" id="homeStandings"></div><div class="season-strip" id="homeSeason"></div></div>'),'the strip is inside the Live Standings body, after #homeStandings');
    const standings=index.slice(index.indexOf('<section class="view-panel" data-view-panel="standings" hidden>'),index.indexOf('<section class="view-panel" data-view-panel="games" hidden>'));
    assert(standings.indexOf('<section class="card season-card" aria-labelledby="season-title">')>standings.indexOf('<tbody id="standings"></tbody>'),'the card follows Your Group');
    assert(standings.includes('<div class="meta" id="seasonMeta">Loading season record…</div>')&&standings.includes('<div class="season-body" id="seasonRecord"><div class="empty">Loading season record…</div></div>'),'loading text until the season record is ready');
    for(const id of ['homeSeason','seasonRecord','seasonMeta','season-title','homeStandings','standings'])assert.equal(index.split(`id="${id}"`).length-1,1,`index.html has exactly one #${id}`);
  });
}

assert.equal(hdc12Failures.length,0,`HDC-12 service-worker regressions failed (${hdc12Failures.length}):\n  ${hdc12Failures.join('\n  ')}`);
assert.equal(hdc14Failures.length,0,`HDC-14 service-worker regressions failed (${hdc14Failures.length}):\n  ${hdc14Failures.join('\n  ')}`);
assert.equal(hdc15Failures.length,0,`HDC-15 service-worker regressions failed (${hdc15Failures.length}):\n  ${hdc15Failures.join('\n  ')}`);
assert.equal(sc1Failures.length,0,`Share-card service-worker regressions failed (${sc1Failures.length}):\n  ${sc1Failures.join('\n  ')}`);
assert.equal(hdFailures.length,0,`Home dashboard service-worker regressions failed (${hdFailures.length}):\n  ${hdFailures.join('\n  ')}`);
// New tracker layer: compare the ACTUAL on-disk PWA references, while every historical
// baseline above sees only its exact previous generation. Changing any unrelated bytes
// still fails the historical hashes, rather than weakening those release protections.
{
  const currentWorker=diskReadFileSync(new URL('./service-worker.js',import.meta.url),'utf8');
  const currentPage=diskReadFileSync(new URL('./index.html',import.meta.url),'utf8');
  const currentHome=diskReadFileSync(new URL('./home-dashboard.js',import.meta.url),'utf8');
  const currentCss=diskReadFileSync(new URL('./home-dashboard.css',import.meta.url),'utf8');
  assert.equal((currentPage.match(/id="homeFieldPulse"/g)||[]).length,1,'one group/field summary slot');
  for(const asset of ['home-dashboard.js','home-dashboard.css']){
    assert.equal((currentPage.match(new RegExp(asset.replaceAll('.','\\.')+'\\?v=2','g'))||[]).length,1,`page references exactly one ${asset} v2`);
    assert.equal((currentWorker.match(new RegExp(asset.replaceAll('.','\\.')+'\\?v=2','g'))||[]).length,1,`worker precaches exactly one ${asset} v2`);
  }
  assert.match(currentWorker,/const CACHE='pool-center-shell-v40'/);
  assert(currentWorker.includes("'./swing-card.js?v=1'"),'PWA precaches the new Swing Games graphic');
  assert.equal((currentPage.match(/data-share-card="swings"/g)||[]).length,2,'Swing Games shares from Games and Home');
  assert(currentPage.includes('<div class="swing-list" id="swingList"></div>'),'Share controls must preserve the Games list markup');
  assert(!currentPage.includes('qa-read-routing')&&!currentWorker.includes('qa-read-routing'),
    'release candidate must never include staging-only fetch interception');
  assert(!currentWorker.includes('home-dashboard.js?v=1')&&!currentWorker.includes('home-dashboard.css?v=1'));
  assert.match(currentHome,/export function groupFieldPulse\(/);
  assert.match(currentHome,/if\(fieldPulse\)fieldPulse\.innerHTML=groupFieldPulseHtml\(snapshots\.pickem,\{now\}\)/);
  assert.match(currentCss,/\.group-field-pulse\{/);
  for(const file of ['weekly-app.js','survivor-app.js','season-record.js']){
    const actual=diskReadFileSync(new URL('./'+file,import.meta.url),'utf8');
    assert.equal(actual.split('ep-muddy-forest-au7eygkw').length-1,2,
      `${file} must retain the production Auth and Data endpoints`);
    assert(!actual.includes('ep-silent-sunset-bbdqbm47'),
      `${file} cannot point at isolated QA`);
  }
  for(const forbidden of ['qa-read-routing.js','qa/live-mobile.html','api/qa-read.js','api/qa-schedule.js'])
    assert(!currentPage.includes(forbidden)&&!currentWorker.includes(forbidden),
      `${forbidden} cannot be in release shell`);
  assert.equal(restorePulse('index.html',restoreWeekSelector('index.html',restoreCloseoutIndex('index.html',restoreVerifiedDateLayer('index.html',restoreFieldOutlook('index.html',restoreSwingSharing('index.html',currentPage)))))),index,'only approved Home and selector layers changed');
  assert.equal(restorePulse('service-worker.js',restoreWeekSelector('service-worker.js',restoreVerifiedDateLayer('service-worker.js',restoreFieldOutlook('service-worker.js',restoreSwingSharing('service-worker.js',currentWorker))))),source,'only Home versions and cache generation changed');
}

assert.equal(pmFailures.length,0,`V1.3 mobile UX service-worker regressions failed (${pmFailures.length}):\n  ${pmFailures.join('\n  ')}`);
assert.equal(pcFailures.length,0,`V1.4 compact Picks UX service-worker regressions failed (${pcFailures.length}):\n  ${pcFailures.join('\n  ')}`);
assert.equal(ppFailures.length,0,`V1.4 final polish service-worker regressions failed (${ppFailures.length}):\n  ${ppFailures.join('\n  ')}`);
assert.equal(paFailures.length,0,`V1.4 collapsible slate groups service-worker regressions failed (${paFailures.length}):\n  ${paFailures.join('\n  ')}`);
assert.equal(psFailures.length,0,`V1.4 multi-select slates service-worker regressions failed (${psFailures.length}):\n  ${psFailures.join('\n  ')}`);
assert.equal(ssFailures.length,0,`Season record service-worker regressions failed (${ssFailures.length}):\n  ${ssFailures.join('\n  ')}`);

// Week 10-18 mobile selector regression: separate CSS, immutable baselines intact.
// The measured old mobile select had a 76px content box; Week 10 needs 84px.
// A fixed 150px outer width leaves at least 100px after its 48px padding + borders.
{
  const actualPage=diskReadFileSync(new URL('./index.html',import.meta.url),'utf8');
  const actualWorker=diskReadFileSync(new URL('./service-worker.js',import.meta.url),'utf8');
  const css=diskReadFileSync(new URL('./week-selector.css',import.meta.url),'utf8');
  assert.equal(actualPage.split(SELECTOR_LINK).length,2,'one loaded fix stylesheet');
  assert.equal(actualWorker.split(SELECTOR_WORKER).length,2,'one precached fix stylesheet');
  assert.match(actualWorker,/const CACHE='pool-center-shell-v40'/);
  assert(css.includes('.week-strip > #weekSelect { flex:0 0 150px; width:150px; min-width:150px; max-width:150px; }'));
  assert(css.includes('.week-strip > .week-copy { flex:1 1 0; min-width:0; }'));
  assert(!css.includes('url(')&&!css.includes('@import')&&!css.includes('http:')&&!css.includes('https:'),'no remote CSS or request');
  for(const viewport of [320,375,390,430]){
    const contentArea=viewport-20/* shell */-20/* strip padding */-2/* borders */-14/* gap */;
    assert(contentArea-150>=0,viewport+'px viewport still leaves room for the week description');
  }
  assert.equal(restoreWeekSelector('index.html',actualPage),diskReadFileSync(new URL('./index.html',import.meta.url),'utf8').replace(SELECTOR_LINK,''),'bounded HTML inverse');
  const beforeSwingWorker=restoreSwingSharing('service-worker.js',actualWorker);
  assert.equal(restoreWeekSelector('service-worker.js',restoreVerifiedDateLayer('service-worker.js',restoreFieldOutlook('service-worker.js',beforeSwingWorker))),restoreFieldOutlook('service-worker.js',beforeSwingWorker).replace("pool-center-shell-v37","pool-center-shell-v32").replace(WEEK_DATE_WORKER,'').replace(SELECTOR_WORKER,''),'bounded worker inverse');
}

// Closeout overlay: restoreCloseoutIndex removes this page-only <style> for the immutable historical byte checks above,
// so it is checked here, on the actual page. It stays one bounded block that loads nothing; every class its 44px rules
// name is one the app renders (a selector that matches nothing leaves its control undersized, as .picks-segment did),
// and each archive rule applies only under the page's archived-group marker.
{
  const page=diskReadFileSync(new URL('./index.html',import.meta.url),'utf8');
  const start=page.indexOf('<style>\n/* Closeout mobile touch targets'),end=page.indexOf('</style>\n',start);
  assert(start>=0&&end>start,'one bounded closeout overlay');
  assert.equal(page.split('<style').length-1,1,'the closeout overlay is the only inline stylesheet');
  const css=page.slice(start,end),markup=page.slice(0,start)+page.slice(end);
  assert(!/url\(|@import|https?:|expression\(|javascript:/i.test(css),'the overlay loads nothing');
  const rendered=[markup,...['weekly-app.js','picks-mobile.js','home-dashboard.js','survivor-app.js','share-ui.js'].map(file=>diskReadFileSync(new URL('./'+file,import.meta.url),'utf8'))];
  const targets=[...css.matchAll(/([^{}]+)\{[^}]*\b(?:min-height|height):44px[^}]*\}/g)].map(m=>m[1].replace(/\/\*[\s\S]*?\*\//g,''));
  assert(targets.length>=4,'the 44px rules are present');
  for(const cls of new Set(targets.flatMap(selectors=>[...selectors.matchAll(/\.([\w-]+)/g)].map(m=>m[1]))))
    assert(rendered.some(text=>new RegExp(`class="[^"]*(?<![\\w-])${cls}(?![\\w-])`).test(text)),`.${cls} in a 44px rule matches a rendered control`);
  for(const cls of ['pm-segment','pm-toggle','pm-slates-action','dash-tool','share-btn','week-select','brand-lockup'])
    assert(targets.some(selectors=>selectors.split(',').some(s=>s.trim()==='.'+cls)),`.${cls} is a 44px target`);
  assert(css.includes('.app-menu summary{width:44px;height:44px}'),'the settings control is 44px square');
  const archive=css.slice(css.indexOf('body[data-survivor-archived'),css.indexOf('{display:none!important}'));
  for(const selector of archive.split(','))assert(selector.trim().startsWith('body[data-survivor-archived="true"] '),`${selector.trim()} is scoped to the archived marker`);
  assert.equal(markup.split('<body data-survivor-archived="true">').length-1,1,'the page carries the archived marker once');
  for(const id of ['dashSurvivor','svFeed'])assert.equal(markup.split(`id="${id}"`).length-1,1,`#${id} exists once`);
}

// The live candidate must serve and cache the updated module, without reusing
// older cached code. Historic releases above remain frozen by their inverse.
{
  const page=diskReadFileSync(new URL('./index.html',import.meta.url),'utf8');
  const worker=diskReadFileSync(new URL('./service-worker.js',import.meta.url),'utf8');
  assert.equal(page.split('weekly-app.js?v=weekly-v27').length,2,'current page loads weekly-v27 once');
  assert.equal(worker.split('weekly-app.js?v=weekly-v27').length,2,'current worker caches weekly-v27 once');
  assert.match(worker,/const CACHE='pool-center-shell-v40'/,'fresh PWA cache generation');
  assert(!page.includes('weekly-app.js?v=weekly-v25')&&!worker.includes('weekly-app.js?v=weekly-v25'),'do not load obsolete cached app');
  assert(!worker.includes('qa-read-routing'),'do not precache private QA routing');
}

// Historical published date fields are UTC in some weeks. The new read-only
// presentation module uses verified kickoff instants in America/New_York only.
{
  const actualPage=diskReadFileSync(new URL('./index.html',import.meta.url),'utf8');
  const actualWorker=diskReadFileSync(new URL('./service-worker.js',import.meta.url),'utf8');
  const js=diskReadFileSync(new URL('./week-date-range.js',import.meta.url),'utf8');
  assert.equal(actualPage.split(WEEK_DATE_SCRIPT).length,2,'the current page loads the one date module');
  assert.equal(actualWorker.split(WEEK_DATE_WORKER).length,2,'the current PWA caches the same versioned module');
  assert.match(actualWorker,/const CACHE='pool-center-shell-v40'/);
  assert(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|eval\s*\(|https?:\/\//.test(js),'date display must remain read-only and offline');
  assert(js.includes("doc.addEventListener('poolcenter:update'"),'refresh reads the already-published Pick’em snapshot');
  assert(js.includes("'poolcenter:picks'"),'the display uses the existing picks snapshot, not a second data feed');
  const {verifiedWeekRange,correctedWeekLine,bootVerifiedWeekDates}=await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'));
  const game=kickoff=>({kickoff});
  const example=[game('2026-11-01T18:00:00Z'),game('2026-11-03T01:15:00Z')];
  assert.equal(verifiedWeekRange(example),'Nov 1–Nov 2, 2026','UTC Tuesday is Monday night in Eastern time');
  assert.equal(verifiedWeekRange([game('2026-11-03T01:15:00Z')]),'Nov 2, 2026');
  assert.equal(verifiedWeekRange([game('2026-01-01T01:00:00Z'),game('2026-01-04T18:00:00Z')]),'Dec 31, 2025–Jan 4, 2026','cross-year labels use actual ET years');
  assert.equal(verifiedWeekRange([game(null),game('2026-11-03T01:15:00Z')]),null,'one missing verification cannot invent a date range');
  assert.equal(verifiedWeekRange([game('not-a-time')]),null,'malformed timestamps rejected');
  const original='Week 8 · revision 1 · Nov 1–Nov 3, 2026 · D.C. · JC';
  const snapshot={ready:true,season:2026,week:8,revision:1,games:example};
  assert.equal(correctedWeekLine(original,snapshot),'Week 8 · revision 1 · Nov 1–Nov 2, 2026 · D.C. · JC');
  assert.equal(correctedWeekLine(original,{...snapshot,games:[game(null)]}),'Week 8 · revision 1 · Kickoff dates unverified · D.C. · JC');
  assert.equal(correctedWeekLine(original,{...snapshot,revision:2}),original,'a different publication revision must never be patched');
  // A stale strip keeps its warning verbatim, but its dates still come only from verified kickoffs (QA E2E 2026-11-06
  // saw the UTC range of an older publication return while PUBLISHED DATA STALE was shown).
  assert.equal(correctedWeekLine('PUBLISHED DATA STALE · revision 1 · Nov 1–Nov 3, 2026 · D.C.',snapshot),
    'PUBLISHED DATA STALE · revision 1 · Nov 1–Nov 2, 2026 · D.C.','stale strip: warning kept, verified Eastern dates');
  assert.equal(correctedWeekLine('WEEK 9 UNAVAILABLE · PUBLISHED DATA STALE · revision 1 · Nov 1–Nov 3, 2026 · D.C.',snapshot),
    'WEEK 9 UNAVAILABLE · PUBLISHED DATA STALE · revision 1 · Nov 1–Nov 2, 2026 · D.C.','both warnings kept verbatim');
  assert.equal(correctedWeekLine('PUBLISHED DATA STALE · revision 1 · Nov 1–Nov 3, 2026 · D.C.',{...snapshot,games:[game(null)]}),
    'PUBLISHED DATA STALE · revision 1 · Kickoff dates unverified · D.C.','stale strip never falls back to stored UTC dates');
  assert.equal(correctedWeekLine('PUBLISHED DATA STALE · revision 2 · Nov 1–Nov 3, 2026 · D.C.',snapshot),
    'PUBLISHED DATA STALE · revision 2 · Nov 1–Nov 3, 2026 · D.C.','a stale strip of another revision is never patched');
  assert.equal(correctedWeekLine('Week 11 · revision 1 · Nov 1–Nov 3, 2026 · D.C.',{...snapshot,week:1}),
    'Week 11 · revision 1 · Nov 1–Nov 3, 2026 · D.C.','Week 1 never matches Week 11');
  assert.equal(correctedWeekLine('Loading weekly pool…',snapshot),'Loading weekly pool…');

  // Exercise the actual browser event contract without fetching any live data.
  // The existing Pick'em app answers poolcenter:picks with its verified snapshot.
  const weekLine={textContent:original},handlers=new Map();
  let currentSnapshot=snapshot,reads=0;
  const doc={
    getElementById:id=>id==='weekLine'?weekLine:null,
    addEventListener:(type,handler)=>{
      const list=handlers.get(type)||[];list.push(handler);handlers.set(type,list);
    },
    dispatchEvent:event=>{
      if(event.type==='poolcenter:picks'){reads++;event.detail.snapshot=currentSnapshot}
      for(const handler of handlers.get(event.type)||[])handler(event);
      return true;
    }
  };
  bootVerifiedWeekDates(doc);
  assert.equal(reads,1,'initial read uses exactly one existing snapshot request');
  assert.equal(weekLine.textContent,'Week 8 · revision 1 · Nov 1–Nov 2, 2026 · D.C. · JC');
  weekLine.textContent=original;
  currentSnapshot={...snapshot,games:[game(null)]};
  doc.dispatchEvent(new CustomEvent('poolcenter:update',{detail:{contest:'pickem'}}));
  assert.equal(weekLine.textContent,'Week 8 · revision 1 · Kickoff dates unverified · D.C. · JC');
  const count=reads;
  doc.dispatchEvent(new CustomEvent('poolcenter:update',{detail:{contest:'survivor'}}));
  assert.equal(reads,count,'Survivor updates never refresh the Pick’em date summary');
  weekLine.textContent=original;
  currentSnapshot={...snapshot,revision:2};
  doc.dispatchEvent(new CustomEvent('poolcenter:update',{detail:{contest:'pickem'}}));
  assert.equal(weekLine.textContent,original,'stale revision cannot change the displayed header');
}

console.log('service-worker precache graph (share-card, Home dashboard, V1.3 mobile UX, V1.4 compact Picks UX, V1.4 final polish, V1.4 collapsible slate groups, V1.4 multi-select slates and season record versions), fresh (cache:"reload") precache requests, all-or-nothing install, cache rollover, public fallback, HTTP error fallback, navigation redirect, public route boundary, Admin isolation, Admin path boundary and noncanonical Admin path regressions passed');

{
  const page=rawDiskReadFileSync(new URL('./index.html',import.meta.url),'utf8');
  const worker=rawDiskReadFileSync(new URL('./service-worker.js',import.meta.url),'utf8');
  assert.equal(page.split(ALERTS_MARKUP).length,2);
  assert.equal(page.split(ALERTS_SCRIPT).length,2);
  assert.equal(worker.split(ALERTS_WORKER).length,2);
  assert.match(worker,/const CACHE='pool-center-shell-v41'/);
  const {latestPublication,publicationKey,publicationTime,bootPoolAlerts,STORAGE_KEY}=await import('./pool-alerts.mjs');
  const a={season:2026,week:11,revision:2,publishedAt:'2026-11-18T15:00:00Z'};
  const b={season:2026,week:12,revision:1,publishedAt:'2026-11-25T14:00:00Z'};
  let state={ready:true,publishedStale:false,index:[b,a],current:{week:a}};
  assert.equal(latestPublication(state),b,'latest published week is independent of selection and input ordering');
  assert.equal(latestPublication({...state,publishedStale:true}),null);
  assert.equal(latestPublication({...state,index:[a,a]}),null);
  assert.equal(latestPublication({...state,index:[{...b,revision:0}]}),null);
  assert.equal(publicationKey(b),'2026:12:1');
  assert.match(publicationTime(b),/9:00 AM EST/);
  assert.equal(publicationTime({...b,publishedAt:'invalid'}),'Release time unavailable');
  const nodes=Object.fromEntries(['poolAlertsTitle','poolAlertsNote','poolAlertsLink'].map(id=>[id,{textContent:'',hidden:false,removeAttribute(key){delete this[key]}}]));
  const handlers=new Map(),saved=new Map();
  const doc={body:{dataset:{view:'home'}},getElementById:id=>nodes[id],addEventListener:(t,f)=>handlers.set(t,f),dispatchEvent:e=>{if(e.type==='poolcenter:season')e.detail.result=state}};
  const storage={getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)};
  bootPoolAlerts(doc,storage);
  const update=()=>handlers.get('poolcenter:update')({detail:{contest:'pickem'}});
  assert.match(nodes.poolAlertsTitle.textContent,/New · Week 12/);
  assert.equal(nodes.poolAlertsLink.href,'./?view=picks&season=2026&week=12');
  assert.equal(saved.size,0,'showing Home or historical picks never marks newest release read');
  doc.body.dataset.view='picks';update();assert.equal(saved.size,0);
  state={...state,current:{week:b}};update();assert.equal(saved.get(STORAGE_KEY),'2026:12:1');
  assert.doesNotMatch(nodes.poolAlertsTitle.textContent,/New ·/);
  const correction={...b,revision:2};doc.body.dataset.view='home';
  state={...state,index:[a,correction],current:{week:correction}};update();
  assert.match(nodes.poolAlertsTitle.textContent,/New · Week 12/);
  state={...state,publishedStale:true};update();
  assert.equal(nodes.poolAlertsLink.hidden,true);assert.match(nodes.poolAlertsTitle.textContent,/can’t be checked/);
  assert.equal(saved.get(STORAGE_KEY),'2026:12:1');
  console.log('Pool Alerts v41 latest publication, unread, correction, stale and ET regressions passed');
}

{
  const actual=actualDiskReadFileSync(new URL('./service-worker.js',import.meta.url),'utf8');
  const handlers=new Map(),shown=[],opened=[];
  const self={addEventListener:(name,fn)=>handlers.set(name,fn),location:{origin:'https://example.test'},registration:{showNotification:async(title,options)=>shown.push({title,options})},clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)}};
  vm.runInNewContext(actual,{self,URL});
  const payload={season:2026,week:12,revision:3,kind:'release'};
  let task;
  handlers.get('push')({data:{json:()=>payload},waitUntil:p=>{task=p}});await task;
  assert.equal(shown.length,1);assert.equal(shown[0].options.tag,'pool-alerts-2026-12-3');
  handlers.get('push')({data:{json:()=>({...payload,week:99})},waitUntil:()=>assert.fail('invalid payload')});
  let closed=false;handlers.get('notificationclick')({notification:{close:()=>{closed=true},data:payload},waitUntil:p=>{task=p}});await task;
  assert.equal(closed,true);assert.equal(opened[0],'https://example.test/nfl-pool/?view=picks&season=2026&week=12');
  assert.equal(shown.length,1);
  console.log('Pool Alerts v42: background push payload, notification tag, and safe deep link verified');
}

// Pool Alerts v2 (shell v43): the actual current bytes. The push handler runs unmodified in a VM against a minimal
// in-memory IndexedDB (only what the worker uses: open/upgrade, get, put, delete, getAll with transaction completion).
function memoryIndexedDb(){
  const stores=new Map();
  const request=(run)=>{const r={};queueMicrotask(()=>{try{r.result=run();r.onsuccess?.()}catch(e){r.error=e;r.onerror?.()}});return r};
  const db={
    objectStoreNames:{contains:n=>stores.has(n)},
    createObjectStore(n,o={}){stores.set(n,{keyPath:o.keyPath,rows:new Map()})},
    transaction(n){
      const st=stores.get(n),t={oncomplete:null,onerror:null,onabort:null};
      let pending=0;const done=()=>{if(--pending===0)queueMicrotask(()=>t.oncomplete?.())};
      const op=fn=>{pending++;const r={};queueMicrotask(()=>{r.result=fn();done()});return r};
      t.objectStore=()=>({
        get:k=>op(()=>structuredClone(st.rows.get(k))),
        getAll:()=>op(()=>[...st.rows.values()].map(v=>structuredClone(v))),
        put:(v,k)=>op(()=>{st.rows.set(st.keyPath?v[st.keyPath]:k,structuredClone(v))}),
        delete:k=>op(()=>{st.rows.delete(k)})
      });
      queueMicrotask(()=>{if(pending===0)t.oncomplete?.()});
      return t;
    },
    close(){}
  };
  let created=false;
  return{
    stores,
    open(){const r=request(()=>db);queueMicrotask(()=>{if(!created){created=true;r.result=db;r.onupgradeneeded?.()}});return r}
  };
}
{
  const actual=currentDiskReadFileSync(new URL('./service-worker.js',import.meta.url),'utf8');
  const page=currentDiskReadFileSync(new URL('./index.html',import.meta.url),'utf8');
  assert.match(actual,/const CACHE='pool-center-shell-v43'/);
  for(const asset of ['./pool-alerts.mjs?v=2','./push-client.mjs?v=2','./pool-alerts.css?v=1','./assets/pool-alerts-icon-192.png','./assets/pool-alerts-badge-96.png','./assets/pool-center-touch-180.png'])
    assert(actual.includes(`'${asset}'`),`v43 precaches ${asset}`);
  for(const tag of ['<script type="module" src="pool-alerts.mjs?v=2"></script>','<script type="module" src="push-client.mjs?v=2"></script>',
    '<link rel="stylesheet" href="pool-alerts.css?v=1">','<link rel="apple-touch-icon" href="assets/pool-center-touch-180.png">'])
    assert.equal(page.split(tag).length,2,`index.html carries ${tag} once`);
  for(const png of ['pool-alerts-icon-192.png','pool-alerts-badge-96.png','pool-center-touch-180.png']){
    const bytes=currentDiskReadFileSync(new URL(`./assets/${png}`,import.meta.url));
    assert.equal(bytes.subarray(1,4).toString('latin1'),'PNG',`${png} is a PNG`);
  }

  const handlers=new Map(),shown=[],opened=[],posted=[],badges=[],fetched=[];
  let clients=[];
  const idb=memoryIndexedDb();
  const self={addEventListener:(name,fn)=>handlers.set(name,fn),location:{origin:'https://example.test'},
    navigator:{setAppBadge:async n=>{badges.push(n)},clearAppBadge:async()=>{badges.push(0)}},
    registration:{showNotification:async(title,options)=>shown.push({title,options}),pushManager:{subscribe:async()=>({endpoint:'https://fcm.googleapis.com/fcm/send/new',toJSON(){return{endpoint:this.endpoint,keys:{p256dh:'k',auth:'a'}}}})}},
    clients:{matchAll:async()=>clients,openWindow:async url=>opened.push(url)}};
  vm.runInNewContext(actual,{self,URL,indexedDB:idb,structuredClone,queueMicrotask,
    fetch:async(url,init)=>{fetched.push({url,init});return{ok:true}},Date,Promise,Object,Number,JSON,console});
  const push=async data=>{let task;handlers.get('push')({data:data===undefined?null:{json:()=>{if(data instanceof Error)throw data;return data}},waitUntil:p=>{task=p}});await task};
  const click=async data=>{let task,closed=false;handlers.get('notificationclick')({notification:{close:()=>{closed=true},data},waitUntil:p=>{task=p}});await task;assert(closed)};

  const release={v:1,kind:'release',season:2026,week:12,revision:1};
  await push(release);
  assert.equal(shown.at(-1).title,'Week 12 official picks are posted');
  assert.equal(shown.at(-1).options.tag,'pool-week-2026-12','one notification per week');
  assert.equal(shown.at(-1).options.renotify,true);
  assert.equal(shown.at(-1).options.icon,'/nfl-pool/assets/pool-alerts-icon-192.png','raster icon (Android does not draw SVG)');
  assert.equal(shown.at(-1).options.badge,'/nfl-pool/assets/pool-alerts-badge-96.png','monochrome status-bar badge');
  assert.deepEqual(badges.at(-1),1,'the installed app shows one unread alert');
  await push(release);
  assert.equal(shown.at(-1).options.renotify,false,'an exact resend replaces the notification silently');
  assert.equal(idb.stores.get('alerts').rows.size,1,'a resend is logged once');
  await push({...release,kind:'correction',revision:2});
  assert.equal(shown.at(-1).title,'Week 12 official picks corrected');
  assert.match(shown.at(-1).options.body,/Revision 2/);
  assert.equal(shown.at(-1).options.renotify,true);
  await push({...release,week:21});
  assert.equal(shown.at(-1).title,'Week 21 official picks are posted','postseason weeks are valid');
  for(const bad of [{...release,week:99},{...release,kind:'score'},{...release,season:1999},new SyntaxError('not json'),undefined,'text']){
    const before=shown.length;
    await push(bad);
    assert.equal(shown.length,before+1,'every push shows a notification (never a silent push)');
    assert.equal(shown.at(-1).title,'Pool Center update');
    assert.equal(shown.at(-1).options.data.kind,'update');
  }
  await push({v:1,kind:'test'});
  assert.equal(shown.at(-1).title,'Pool Alerts test');
  assert(!JSON.stringify(shown).match(/participant|entry name|standing/i),'lock-screen text names no participant or standing');

  // A tap: an open Pool Center window (not Admin) is focused and navigated to the week's picks; alerts marked opened.
  let focused=0,navigated=null;
  clients=[{url:'https://example.test/nfl-pool/admin/',focus:async()=>{throw Error('wrong window')}},
    {url:'https://example.test/nfl-pool/?view=home',focus:async()=>{focused++},navigate:async u=>{navigated=u}}];
  await click({season:2026,week:12,revision:2,kind:'correction'});
  assert.equal(focused,1);
  assert.equal(navigated,'https://example.test/nfl-pool/?view=picks&season=2026&week=12');
  assert(['2026:12:1:release','2026:12:2:correction'].every(id=>idb.stores.get('alerts').rows.get(id).openedAt),'opening marks the week read');
  assert.equal(badges.at(-1),1,'week 21 is still unread');
  // An uncontrolled window cannot be navigated by the worker: the page is asked to open the week itself.
  clients=[{url:'https://example.test/nfl-pool/',focus:async()=>{},navigate:async()=>{throw Error('not controlled')},postMessage:m=>posted.push(m)}];
  await click({season:2026,week:21,revision:1,kind:'release'});
  assert.deepEqual(JSON.parse(JSON.stringify(posted.at(-1))),{type:'pool-alerts-open',url:'https://example.test/nfl-pool/?view=picks&season=2026&week=21'});
  assert.equal(badges.at(-1),0,'no unread alert left');
  clients=[];
  await click({kind:'update'});
  assert.equal(opened.at(-1),'https://example.test/nfl-pool/?view=home','an unrecognized alert opens Home');
  await click({season:2026,week:12,revision:1,kind:'release'});
  assert.equal(opened.at(-1),'https://example.test/nfl-pool/?view=picks&season=2026&week=12');

  // The browser rotated the subscription: the device re-registers under its own management credentials.
  idb.stores.get('kv').rows.set('device',{api:'https://alerts.example',id:'6f1c2d3e-4b5a-4c6d-8e7f-0a1b2c3d4e5f',token:'t'.repeat(43),endpoint:'https://fcm.googleapis.com/fcm/send/old'});
  let task;handlers.get('pushsubscriptionchange')({oldSubscription:{options:{applicationServerKey:new Uint8Array(65)}},newSubscription:null,waitUntil:p=>{task=p}});await task;
  assert.equal(fetched.at(-1).url,'https://alerts.example/v1/preferences');
  assert.equal(JSON.parse(fetched.at(-1).init.body).subscription.endpoint,'https://fcm.googleapis.com/fcm/send/new');
  assert.equal(idb.stores.get('kv').rows.get('device').endpoint,'https://fcm.googleapis.com/fcm/send/new');
  // Owner-run device checks: the one-time value goes back to this device's own alert service when the alert is shown
  // (with whether it replaced an identical one) and when it is tapped; ordinary alerts send nothing back.
  const receipts=()=>fetched.filter(f=>f.url==='https://alerts.example/v1/ack').map(f=>JSON.parse(f.init.body));
  const ACK='AbCdEfGhIjKlMnOpQrStUv',CHECK='ZyXwVuTsRqPoNmLkJiHgFe';
  await push({v:1,kind:'test',ack:ACK});
  assert.equal(shown.at(-1).title,'Pool Alerts test');
  assert.deepEqual(JSON.parse(JSON.stringify(shown.at(-1).options.data)),{kind:'test',ack:ACK});
  assert.deepEqual(receipts(),[{ack:ACK,event:'received',repeat:false}]);
  const checked={v:1,kind:'release',season:2026,week:14,revision:1,check:CHECK};
  await push(checked);
  assert.equal(shown.at(-1).title,'Week 14 official picks are posted');
  assert.match(shown.at(-1).options.body,/^Device check\. /,'a check says it is one');
  assert.deepEqual(receipts().at(-1),{ack:CHECK,event:'received',repeat:false});
  await push({...checked,check:ACK});
  assert.equal(shown.at(-1).options.renotify,false,'an exact repeat replaces the first silently');
  assert.deepEqual(receipts().at(-1),{ack:ACK,event:'received',repeat:true},'and the receipt says it was a repeat');
  assert.equal(idb.stores.get('alerts').rows.has('2026:14:1:release'),true,'a week check is logged like an alert (and shows as unread)');
  await click(JSON.parse(JSON.stringify(shown.at(-1).options.data)));
  assert.deepEqual(receipts().at(-1),{ack:ACK,event:'opened'});
  assert.equal(opened.at(-1),'https://example.test/nfl-pool/?view=picks&season=2026&week=14','the tap opens that week');
  assert(idb.stores.get('alerts').rows.get('2026:14:1:release').openedAt,'and clears its unread marker');
  const before=receipts().length;
  await push({...release,week:15});
  await push({v:1,kind:'test',ack:'../not-a-value'});
  await push({...release,week:16,check:'short'});
  await click({season:2026,week:15,revision:1,kind:'release'});
  assert.equal(receipts().length,before,'ordinary alerts and malformed values send nothing');
  idb.stores.get('kv').rows.set('device',{api:'http://alerts.example',id:'x',token:'t'});
  await push({v:1,kind:'test',ack:ACK});
  assert.equal(receipts().length,before,'never to an address that is not an https origin');
  console.log('Pool Alerts v43: never-silent pushes, per-week tags with silent resends, raster icon and badge, device log, app badge, focus-or-open taps, postseason weeks, subscription rotation and device-check receipts verified');
}

// ---- Gameday Edition (shell v44): the actual current bytes, read from disk as shipped. Version discipline against
// pool-center-shell-v43 (main 1a2523f): nothing v43 precached is dropped; an asset whose bytes changed is requested at a new
// version and one whose bytes did not keeps its version (no unrelated bump); each new asset carries an explicit version
// (the three typefaces, like the other binary assets, are named without one); and the shell cache rolls to v44. The page,
// the worker, the modules and the stylesheet name every shell asset at exactly its precached version. The worker itself
// differs from v43 only in its cache name, its precache list and one route that serves the typefaces from the shell cache;
// Pool Alerts push handling is byte for byte what v43 shipped, so every push assertion above holds for these bytes too.
// Mixed versions stay safe: a page cached before the deploy loads none of the new modules and keeps its own stylesheets;
// weekly-v28 only adds an answer to a poolcenter:insights request that no older module sends; home-dashboard.js?v=3 reads
// version 1 preferences without rewriting them; and a new page on the old worker simply fetches the new assets itself.
{
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  // Read as the v44 release shipped them (v44Bytes): the v45 release has since changed some of these files.
  const shipped=path=>v44Bytes(path);
  const baseline=path=>currentDiskReadFileSync(new URL(`./${path}`,import.meta.url));
  const worker=shipped('service-worker.js').toString('utf8'),page=shipped('index.html').toString('utf8'),before=baseline('service-worker.js').toString('utf8');
  const shellOf=text=>[.../const SHELL=\[([\s\S]*?)\n\];/.exec(text)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
  const part=entry=>{const [path,version=null]=entry.slice(2).split('?v=');return{entry,path,version}};
  const now=shellOf(worker),was=shellOf(before);
  assert.match(worker,/^const CACHE='pool-center-shell-v44';$/m);assert.match(before,/^const CACHE='pool-center-shell-v43';$/m);
  assert.equal(new Set(now).size,now.length,'no asset is precached twice');
  assert.equal(new Set(now.map(entry=>part(entry).path)).size,now.length,'no asset is precached at two versions');
  const ROLLED={'weekly-app.js':['weekly-v27','weekly-v28'],'home-dashboard.js':['2','3'],'share-ui.js':['3','4']};
  const NEW=['./share-render.js?v=1','./results-card.js?v=1','./pool-center.css?v=1','./theme.js?v=1','./app-status.js?v=1','./insights.js?v=1','./swing-board.js?v=1','./entry-marks.js?v=1',
    './assets/fonts/league-gothic.woff2','./assets/fonts/public-sans.woff2','./assets/fonts/gelasio-italic.woff2'];
  for(const old of was.map(part)){
    const current=now.map(part).find(x=>x.path===old.path);
    assert(current,`${old.entry} is still precached`);
    if(old.path===''||old.path==='index.html'){assert.equal(current.entry,old.entry);continue}
    const unchanged=sha(shipped(old.path))===sha(baseline(old.path));
    assert.equal(unchanged,!(old.path in ROLLED),`${old.path}: ${unchanged?'its bytes did not change':'its bytes changed'}`);
    if(unchanged)assert.equal(current.entry,old.entry,`${old.path} did not change, so it keeps its version`);
    else assert.deepEqual([old.version,current.version],ROLLED[old.path],`${old.path} changed, so it is requested at a new version`);
  }
  assert.notEqual(sha(shipped('index.html')),sha(baseline('index.html')),'the page changed');
  assert.deepEqual(now.filter(entry=>!was.some(old=>part(old).path===part(entry).path)),NEW,'exactly these assets are new');
  for(const entry of NEW){
    const {path,version}=part(entry);
    assert(shipped(path).length>0,`${path} is shipped`);
    assert.equal(version,/\.woff2$/.test(path)?null:'1',`${path}: a new text asset starts at v=1; a typeface, like the other binary assets, has no version`);
  }
  // The page loads every stylesheet, script and preloaded typeface at exactly its precached version.
  const loaded=[...page.matchAll(/<script[^>]*\ssrc="([^"]+)"|<link rel="(?:stylesheet|preload)" href="([^"]+)"/g)].map(m=>m[1]||m[2]);
  assert(loaded.length>=25,'the page loads its assets by these tags');
  for(const ref of loaded)assert(now.includes(`./${ref}`),`index.html loads ${ref}, which the worker precaches at that version`);
  for(const name of ['pool-center.css?v=1','theme.js?v=1','app-status.js?v=1','insights.js?v=1','swing-board.js?v=1','weekly-app.js?v=weekly-v28','home-dashboard.js?v=3','share-ui.js?v=4'])
    assert.equal(page.split(`"${name}"`).length,2,`index.html names ${name} once`);
  assert(page.indexOf('href="pool-center.css?v=1"')>page.lastIndexOf('</style>'),'the design system loads after every other style, so its rules are the last word');
  assert(page.indexOf('href="pool-center.css?v=1"')>page.indexOf('href="pool-alerts.css?v=1"'));
  // Every module names the modules it imports, and the stylesheet the typefaces it loads, as precached.
  let imports=0;
  for(const {path} of now.map(part).filter(x=>/\.m?js$/.test(x.path))){
    for(const m of shipped(path).toString('utf8').matchAll(/(?:from|import)\s*\(?\s*['"]\.\/([^'"]+)['"]/g)){imports++;assert(now.includes(`./${m[1]}`),`${path} imports ${m[1]}, which is precached at that version`)}
  }
  assert(imports>=12,'the modules name their imports this way');
  const faces=[...shipped('pool-center.css').toString('utf8').matchAll(/url\("([^"]+)"\)/g)].map(m=>m[1]).filter(u=>!u.startsWith('data:'));
  assert.deepEqual(faces.sort(),['assets/fonts/gelasio-italic.woff2','assets/fonts/league-gothic.woff2','assets/fonts/public-sans.woff2']);
  for(const face of faces)assert(now.includes(`./${face}`),`${face} is precached`);
  // The worker: only the cache name, the precache list and the typeface route differ from v43.
  const pushOf=text=>text.slice(text.indexOf('\n// BEGIN POOL ALERTS PUSH\n'));
  assert(pushOf(worker).length>3000&&worker.endsWith('// END POOL ALERTS PUSH\n'));
  assert.equal(pushOf(worker),pushOf(before),'Pool Alerts push handling is byte for byte what v43 shipped');
  const FONT_ROUTE="  // The typefaces never change under a name, and install has already fetched them from the origin into this shell cache:\n  // they are served from it, and from the network only where the cache has no copy.\n  if(url.pathname.startsWith('/nfl-pool/assets/fonts/')){event.respondWith(caches.match(request).then(hit=>hit||fetch(request)));return}\n";
  assert.equal(worker.split(FONT_ROUTE).length,2,'one typeface route');
  const plain=text=>text.replace(/const CACHE='pool-center-shell-v4[34]';/,'CACHE').replace(/const SHELL=\[[\s\S]*?\n\];/,'SHELL');
  assert.equal(plain(worker).replace(FONT_ROUTE,''),plain(before),'the worker differs from v43 only in its cache name, its precache list and the typeface route');

  // The shipped worker in a VM: install precaches the whole v44 shell from the origin, activation removes v43, a typeface is
  // served from the shell cache (the network only where the cache has no copy), and every other route behaves as before.
  const origin='https://example.test',workerUrl=`${origin}/nfl-pool/service-worker.js`,listeners={},store=new Map(),fetched=[],deleted=[],puts=[];
  class Request{constructor(input,init={}){this.url=new URL(input,workerUrl).href;this.cache=init.cache??'default';this.method='GET'}}
  const keyOf=key=>typeof key==='string'?new URL(key,workerUrl).href:key.url,response=url=>({ok:true,type:'basic',url,clone(){return this}});
  const cache={addAll:async requests=>{for(const r of requests){assert.equal(r.cache,'reload',`${r.url} is installed from the origin, not the HTTP cache`);store.set(r.url,response(r.url))}},put:async(request,res)=>{puts.push(keyOf(request));store.set(keyOf(request),res)}};
  const caches={open:async name=>{assert.equal(name,'pool-center-shell-v44');return cache},keys:async()=>['pool-center-shell-v42','pool-center-shell-v43','pool-center-shell-v44'],delete:async key=>{deleted.push(key);return true},match:async key=>store.get(keyOf(key))};
  let online=true;
  const fetch=async(request,init)=>{fetched.push([keyOf(request),init?.cache??request.cache??'default']);if(!online)throw new TypeError('offline');return response(keyOf(request))};
  const self={location:{origin,href:workerUrl},clients:{claim:async()=>{}},skipWaiting:async()=>{},addEventListener(type,fn){listeners[type]=fn},registration:{},navigator:{}};
  vm.runInNewContext(worker,{self,caches,fetch,URL,Promise,console,Request,indexedDB:{},structuredClone,queueMicrotask});
  let pending;
  listeners.install({waitUntil:p=>{pending=p}});await pending;
  assert.deepEqual([...store.keys()].sort(),now.map(entry=>new URL(entry,workerUrl).href).sort(),'install precaches exactly the v44 shell');
  listeners.activate({waitUntil:p=>{pending=p}});await pending;
  assert.deepEqual(deleted,['pool-center-shell-v42','pool-center-shell-v43'],'activation removes every earlier shell, v43 included');
  const route=async(path,mode='no-cors')=>{const seen=fetched.length;let answered;listeners.fetch({request:{method:'GET',mode,url:`${origin}${path}`},respondWith:p=>{answered=p}});return{handled:answered!==undefined,result:answered===undefined?undefined:await answered.then(r=>({ok:true,url:r.url}),e=>({error:e})),network:fetched.slice(seen)}};
  for(const face of ['league-gothic','public-sans','gelasio-italic']){
    const hit=await route(`/nfl-pool/assets/fonts/${face}.woff2`);
    assert(hit.handled&&hit.result.ok,`${face} is answered by the worker`);assert.deepEqual(hit.network,[],`${face} comes from the shell cache without a request`);
  }
  online=false;
  assert((await route('/nfl-pool/assets/fonts/league-gothic.woff2')).result.ok,'offline, the typefaces are still served');
  const missing=await route('/nfl-pool/assets/fonts/not-precached.woff2');
  assert(missing.result.error instanceof TypeError&&missing.network.length===1,'a typeface the cache does not hold is asked of the network, and fails as the network fails');
  online=true;
  assert.equal((await route('/nfl-pool/assets/fonts/not-precached.woff2')).network.length,1,'online, a typeface the cache does not hold comes from the network');
  const css=await route('/nfl-pool/pool-center.css');
  assert.deepEqual(css.network.map(([url,mode])=>[new URL(url).pathname,mode]),[['/nfl-pool/pool-center.css','reload']],'stylesheets stay network first, bypassing the HTTP cache');
  assert((await route('/nfl-pool/assets/pool-alerts-icon-192.png')).handled===false,'other binary assets are still left to the browser');
  assert((await route('/nfl-pool/admin/assets/fonts/x.woff2')).network.length===1,'nothing under Admin is ever served from the cache');
  online=false;
  assert((await route('/nfl-pool/?view=home','navigate')).result.ok,'offline, the page still opens from the shell');
  assert((await route('/nfl-pool/insights.js?v=1')).result.ok,'offline, a new module is served from the shell at the version the page asks for');
  assert((await route('/nfl-pool/pool-center.css?v=1')).result.ok,'offline, the design system is served from the shell');
  console.log('Gameday Edition v44: version discipline against v43, page, module and stylesheet coherence, the typeface route, an unchanged push block, install, activation and offline shell verified');
}

// ---- Shell v47: the actual current bytes, read from disk as shipped, judged twice. First against pool-center-shell-v44
// (shells v45 and v46 were review builds of the same work and never reached production), then against production itself.
// Version discipline against v44 (d08354d, read through v44Bytes): nothing v44 precached is dropped; an asset whose bytes changed is
// requested at a new version and one whose bytes did not keeps its version (no unrelated bump), judged for every file the v44
// shell held by its SHA-256 (V44_SHA); six field assets are new; and the shell cache rolls to v47. The page, the worker, the modules and
// the stylesheet name every shell asset at exactly its precached version. The worker differs from v44 only in its cache name,
// its precache list, one line that sends page loads through its own fetch handler and one letter that lets it answer for .mjs
// modules: Pool Alerts push handling and the typeface route are byte for byte what v44 shipped. A page cached before the
// deploy names every module at its old version, the new page every module at its new one. The host answers any version with
// the file it has now, so an old page opened online right after a deploy still gets new modules until its next opening.
{
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  const shipped=path=>shippedReadFileSync(new URL(`./${path}`,import.meta.url));
  const worker=shipped('service-worker.js').toString('utf8'),page=shipped('index.html').toString('utf8'),before=v44Bytes('service-worker.js').toString('utf8');
  const shellOf=text=>[.../const SHELL=\[([\s\S]*?)\n\];/.exec(text)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
  const part=entry=>{const [path,version=null]=entry.slice(2).split('?v=');return{entry,path,version}};
  const now=shellOf(worker),was=shellOf(before);
  assert.match(worker,/^const CACHE='pool-center-shell-v47';$/m);assert.match(before,/^const CACHE='pool-center-shell-v44';$/m);
  assert.equal(was.length,46,'the v44 shell, as d08354d shipped it');
  assert.equal(new Set(now).size,now.length,'no asset is precached twice');
  assert.equal(new Set(now.map(entry=>part(entry).path)).size,now.length,'no asset is precached at two versions');
  // Exactly these changed, and each is requested at the next version; every other file keeps its bytes and its version.
  const ROLLED={'weekly-app.js':['weekly-v28','weekly-v31'],'home-dashboard.js':['3','5'],'share-ui.js':['4','6'],'share-render.js':['1','3'],'results-card.js':['1','3'],
    'picks-mobile.js':['5','6'],'pool-center.css':['1','3'],'app-status.js':['1','3'],'swing-board.js':['1','2']};
  // v44 had already changed these two against production and left them at production's version: the bytes are v44's, the
  // version is now their own (checked against production below).
  const RENAMED={'pool-alerts.mjs':['2','3'],'swing-card.js':['1','2']};
  for(const old of was.map(part)){
    const current=now.map(part).find(x=>x.path===old.path);
    assert(current,`${old.entry} is still precached`);
    if(old.path===''||old.path==='index.html'){assert.equal(current.entry,old.entry);continue}
    // The manifest carries no version. Only the page an installed app opens on moved: from Home to the page the site opens on.
    if(old.path==='manifest.webmanifest'){assert.equal(current.entry,old.entry);assert.equal(JSON.parse(shipped(old.path)).start_url,'/nfl-pool/');v44Bytes(old.path);continue}
    assert(V44_SHA[old.path],`${old.path}: the v44 bytes are known`);
    const unchanged=sha(shipped(old.path))===V44_SHA[old.path];
    assert.equal(unchanged,!(old.path in ROLLED),`${old.path}: ${unchanged?'its bytes did not change':'its bytes changed'}`);
    if(old.path in RENAMED)assert.deepEqual([old.version,current.version],RENAMED[old.path],`${old.path} is asked for at a version production never used`);
    else if(unchanged)assert.equal(current.entry,old.entry,`${old.path} did not change, so it keeps its version`);
    else assert.deepEqual([old.version,current.version],ROLLED[old.path],`${old.path} changed, so it is requested at a new version`);
  }
  assert.notEqual(sha(shipped('index.html')),V44_SHA['index.html'],'the page changed');
  assert.deepEqual(now.filter(entry=>!was.some(old=>part(old).path===part(entry).path)),['./weekly-field.js?v=2','./field-race.js?v=2','./score-channel.js?v=1','./field-board.js?v=2','./field-track.js?v=1','./field-board.css?v=2'],'only field assets added');
  // Stated outright: the hardened share-card builder, the competition and ruling math and Survivor's are byte for byte what v44
  // shipped (the loop above implies it for every file that is not in ROLLED; these are the ones that must never move).
  for(const name of ['share-card.js','swing-card.js','public-math.js','contest-rulings.js','survivor-math.js','survivor-app.js','season-record.js','insights.js'])
    assert.equal(sha(shipped(name)),V44_SHA[name],`${name} is byte for byte what d08354d shipped`);
  v44Bytes('swing-board.js'); // checks that naming swing-card.js at its new version is its only change
    assert.notEqual(sha(shipped('service-worker.js')),V44_SHA['service-worker.js'],'the worker changed');
  // The page loads every stylesheet, script and preloaded typeface at exactly its precached version, each changed one once.
  const loaded=[...page.matchAll(/<script[^>]*\ssrc="([^"]+)"|<link rel="(?:stylesheet|preload)" href="([^"]+)"/g)].map(m=>m[1]||m[2]);
  assert(loaded.length>=25,'the page loads its assets by these tags');
  for(const ref of loaded)assert(now.includes(`./${ref}`),`index.html loads ${ref}, which the worker precaches at that version`);
  for(const name of ['pool-center.css?v=3','app-status.js?v=3','weekly-app.js?v=weekly-v31','home-dashboard.js?v=5','share-ui.js?v=6','picks-mobile.js?v=6','pool-alerts.mjs?v=3','swing-board.js?v=2','weekly-field.js?v=2','field-board.css?v=2'])
    assert.equal(page.split(`"${name}"`).length,2,`index.html names ${name} once`);
  for(const stale of ['pool-center.css?v=1','pool-center.css?v=2','app-status.js?v=1','app-status.js?v=2','weekly-app.js?v=weekly-v27','weekly-app.js?v=weekly-v28','weekly-app.js?v=weekly-v30','home-dashboard.js?v=3','home-dashboard.js?v=4','share-ui.js?v=4','share-ui.js?v=5','picks-mobile.js?v=5','pool-alerts.mjs?v=2','swing-board.js?v=1','weekly-field.js?v=1','field-board.css?v=1'])
    assert.equal(page.includes(`"${stale}"`),false,`index.html no longer names ${stale}`);
  assert(page.indexOf('href="pool-center.css?v=3"')>page.lastIndexOf('</style>'),'the design system still loads after every other style, so its rules are the last word');
  assert(page.indexOf('href="pool-center.css?v=3"')>page.indexOf('href="pool-alerts.css?v=1"'));
  // Every module names the modules it imports, and the stylesheet the typefaces it loads, as precached: nothing imports a
  // version of share-render.js or results-card.js that is not in the shell.
  let imports=0;
  const importers={};
  for(const {path} of now.map(part).filter(x=>/\.m?js$/.test(x.path))){
    for(const m of shipped(path).toString('utf8').matchAll(/(?:from|import)\s*\(?\s*['"]\.\/([^'"]+)['"]/g)){imports++;assert(now.includes(`./${m[1]}`),`${path} imports ${m[1]}, which is precached at that version`);(importers[m[1]]||=[]).push(path)}
  }
  assert(imports>=12,'the modules name their imports this way');
  assert.deepEqual(importers['share-render.js?v=3'].sort(),['home-dashboard.js','results-card.js','share-ui.js'],'every importer of share-render.js names the new version');
  assert.deepEqual(importers['results-card.js?v=3'],['share-ui.js']);
  assert.deepEqual(importers['swing-card.js?v=2'].sort(),['share-ui.js','swing-board.js']);assert.deepEqual(importers['field-race.js?v=2'],['weekly-field.js']);assert.deepEqual(importers['field-board.js?v=2'],['weekly-field.js']);assert.deepEqual(importers['field-track.js?v=1'],['field-board.js'],'the race is drawn by the board alone');
  assert.equal(new Set(Object.keys(importers).map(k=>k.split('?')[0])).size,Object.keys(importers).length,'and no module is imported at two versions');
  const faces=[...shipped('pool-center.css').toString('utf8').matchAll(/url\("([^"]+)"\)/g)].map(m=>m[1]).filter(u=>!u.startsWith('data:'));
  assert.deepEqual(faces.sort(),['assets/fonts/gelasio-italic.woff2','assets/fonts/league-gothic.woff2','assets/fonts/public-sans.woff2']);
  for(const face of faces)assert(now.includes(`./${face}`),`${face} is precached`);
  // The worker: beyond the cache name and the precache list, exactly two edits, so every earlier push and font assertion holds.
  const pushOf=text=>text.slice(text.indexOf('\n// BEGIN POOL ALERTS PUSH\n'));
  assert(pushOf(worker).length>3000&&worker.endsWith('// END POOL ALERTS PUSH\n'));
  assert.equal(pushOf(worker),pushOf(before),'Pool Alerts push handling is byte for byte what v44 shipped');
  const FONT_ROUTE="  // The typefaces never change under a name, and install has already fetched them from the origin into this shell cache:\n  // they are served from it, and from the network only where the cache has no copy.\n  if(url.pathname.startsWith('/nfl-pool/assets/fonts/')){event.respondWith(caches.match(request).then(hit=>hit||fetch(request)));return}\n";
  assert.equal(worker.split(FONT_ROUTE).length,2,'one typeface route');
  const plain=text=>text.replace(/const CACHE='pool-center-shell-v4[47]';/,'CACHE').replace(/const SHELL=\[[\s\S]*?\n\];/,'SHELL');
  assert.equal(worker.split(PAGE_LOADS).length,2,'one line sends page loads to the fetch handler');assert.equal(worker.split('css|m?js|svg').length,2,'one route pattern');
  assert.equal(plain(worker).replace(PAGE_LOADS,'').replace('css|m?js|svg','css|js|svg'),plain(before),'the worker differs from v44 only in its cache name, its precache list and those two edits');

  // The shipped worker in a VM: install precaches the whole v47 shell from the origin, activation removes every earlier shell,
  // a typeface is served from the shell cache, and every other route behaves as before.
  const origin='https://example.test',workerUrl=`${origin}/nfl-pool/service-worker.js`,listeners={},store=new Map(),fetched=[],deleted=[],puts=[];
  class Request{constructor(input,init={}){this.url=new URL(input,workerUrl).href;this.cache=init.cache??'default';this.method='GET'}}
  const keyOf=key=>typeof key==='string'?new URL(key,workerUrl).href:key.url,response=url=>({ok:true,type:'basic',url,clone(){return this}});
  const cache={addAll:async requests=>{for(const r of requests){assert.equal(r.cache,'reload',`${r.url} is installed from the origin, not the HTTP cache`);store.set(r.url,response(r.url))}},put:async(request,res)=>{puts.push(keyOf(request));store.set(keyOf(request),res)}};
  const caches={open:async name=>{assert.equal(name,'pool-center-shell-v47');return cache},keys:async()=>['pool-center-shell-v42','pool-center-shell-v43','pool-center-shell-v44','pool-center-shell-v46','pool-center-shell-v47'],delete:async key=>{deleted.push(key);return true},match:async key=>store.get(keyOf(key))};
  let online=true;
  const fetch=async(request,init)=>{fetched.push([keyOf(request),init?.cache??request.cache??'default']);if(!online)throw new TypeError('offline');return response(keyOf(request))};
  const self={location:{origin,href:workerUrl},clients:{claim:async()=>{}},skipWaiting:async()=>{},addEventListener(type,fn){listeners[type]=fn},registration:{},navigator:{}};
  vm.runInNewContext(worker,{self,caches,fetch,URL,Promise,console,Request,indexedDB:{},structuredClone,queueMicrotask});
  let pending;
  const routes=[];
  listeners.install({waitUntil:p=>{pending=p},addRoutes(rule){routes.push(JSON.parse(JSON.stringify(rule)));return Promise.resolve()}});await pending;
  assert.deepEqual(routes,[{condition:{requestMode:'navigate'},source:'fetch-event'}],'page loads, and only page loads, are routed to the fetch handler');
  // A browser without the API installs the same shell, and so does one that refuses the rule, at once or later.
  for(const refusing of [{},{addRoutes(){throw new TypeError('refused')}},{addRoutes:()=>Promise.reject(new TypeError('refused'))},{addRoutes(){}}]){
    store.clear();listeners.install({waitUntil:p=>{pending=p},...refusing});await pending;assert.equal(store.size,now.length,'the shell installs whatever the browser makes of the rule');
  }
  await new Promise(setImmediate); // a refusal left unhandled would end this process here
  assert.deepEqual([...store.keys()].sort(),now.map(entry=>new URL(entry,workerUrl).href).sort(),'install precaches exactly the v47 shell');
  listeners.activate({waitUntil:p=>{pending=p}});await pending;
  assert.deepEqual(deleted,['pool-center-shell-v42','pool-center-shell-v43','pool-center-shell-v44','pool-center-shell-v46'],'activation removes every earlier shell, the review builds included');
  const route=async(path,mode='no-cors')=>{const seen=fetched.length;let answered;listeners.fetch({request:{method:'GET',mode,url:`${origin}${path}`},respondWith:p=>{answered=p}});return{handled:answered!==undefined,result:answered===undefined?undefined:await answered.then(r=>({ok:true,url:r.url}),e=>({error:e})),network:fetched.slice(seen)}};
  for(const face of ['league-gothic','public-sans','gelasio-italic']){
    const hit=await route(`/nfl-pool/assets/fonts/${face}.woff2`);
    assert(hit.handled&&hit.result.ok,`${face} is answered by the worker`);assert.deepEqual(hit.network,[],`${face} comes from the shell cache without a request`);
  }
  online=false;
  assert((await route('/nfl-pool/assets/fonts/league-gothic.woff2')).result.ok,'offline, the typefaces are still served');
  online=true;
  // A changed module is fetched network first, bypassing the HTTP cache, at the version the page asks for; offline the shell has it.
  for(const asset of ['weekly-app.js?v=weekly-v31','home-dashboard.js?v=5','picks-mobile.js?v=6','share-render.js?v=3','results-card.js?v=3','app-status.js?v=3','pool-center.css?v=3','pool-alerts.mjs?v=3','push-client.mjs?v=2','swing-card.js?v=2','field-board.css?v=2']){
    const hit=await route(`/nfl-pool/${asset}`);
    assert.deepEqual(hit.network.map(([url,mode])=>[new URL(url).pathname+new URL(url).search,mode]),[[`/nfl-pool/${asset}`,'reload']],`${asset}: network first, bypassing the HTTP cache`);
  }
  assert((await route('/nfl-pool/assets/pool-alerts-icon-192.png')).handled===false,'other binary assets are still left to the browser');
  assert((await route('/nfl-pool/admin/assets/fonts/x.woff2')).network.length===1,'nothing under Admin is ever served from the cache');
  online=false;
  assert((await route('/nfl-pool/?view=home','navigate')).result.ok,'offline, the page still opens from the shell');
  for(const asset of ['weekly-app.js?v=weekly-v31','home-dashboard.js?v=5','picks-mobile.js?v=6','share-render.js?v=3','results-card.js?v=3','app-status.js?v=3','pool-center.css?v=3','pool-alerts.mjs?v=3','push-client.mjs?v=2','swing-card.js?v=2','field-board.css?v=2','insights.js?v=1'])
    assert((await route(`/nfl-pool/${asset}`)).result.ok,`offline, ${asset} is served from the shell at the version the page asks for`);
  // ---- Against production (shell v43, main 5c464d4). What an installed phone holds today is the v43 cache and the v43 HTTP
  // cache, both keyed by the URL with its version: a file whose bytes changed must be asked for at a version v43 never named,
  // and one whose bytes did not keeps the name it has. The v43 bytes are judged by the SHA-256 each has at that commit.
  online=true;
  const live=shippedReadFileSync(new URL('./test-support/shell-v43/service-worker.js.txt',import.meta.url));
  assert.equal(sha(live),PRODUCTION_SHA['service-worker.js'],'the kept v43 worker is production’s');
  const liveShell=shellOf(live.toString('utf8')),changed=[];
  assert.deepEqual(liveShell.map(entry=>part(entry).path).filter(Boolean).sort(),Object.keys(PRODUCTION_SHA).filter(name=>name!=='service-worker.js').sort(),'a fingerprint for every file production caches');
  for(const old of liveShell.map(part)){
    const current=now.map(part).find(x=>x.path===old.path);
    assert(current,`${old.entry} is still precached`);
    if(old.path==='')continue;
    if(sha(shipped(old.path))===PRODUCTION_SHA[old.path]){assert.equal(current.entry,old.entry,`${old.path} is production's file, so it keeps production's name`);continue}
    changed.push(old.path);
    if(old.path==='index.html'||old.path==='manifest.webmanifest'){assert.equal(current.version,null);continue}
    assert.notEqual(current.version,old.version,`${old.path} is not production's file, so it is never asked for under production's name`);
  }
  assert.deepEqual(changed.sort(),['home-dashboard.js','index.html','manifest.webmanifest','picks-mobile.js','pool-alerts.mjs','share-ui.js','swing-card.js','weekly-app.js'],'exactly these of production’s files change');
  // The scoring, the rulings and Survivor are production's own bytes.
  for(const name of ['public-math.js','contest-rulings.js','survivor-math.js','survivor-app.js','season-record.js','score-feed-proxy.js','share-card.js','push-client.mjs','pwa.js'])
    assert.equal(sha(shipped(name)),PRODUCTION_SHA[name],`${name} is byte for byte what production serves`);
  assert.equal(pushOf(worker),pushOf(live.toString('utf8')),'Pool Alerts push handling is byte for byte what production runs');
  console.log('Shell v47: version discipline against production v43 (eight changed files, each versioned one under a new name) and against v44 (nine changed files, two renamed, six new assets), page loads routed to the fetch handler, page, module and stylesheet coherence, every module named at one version by all its importers, an unchanged push block and typeface route, install, activation and offline shell verified');
}

// ---- What v48 shipped (main 4df5323): the SHA-256 of every asset of its shell and of the worker. v49 is a small correction (the
// week kept whole in the head, and the four's guesses in a week without full-pool picks), so its v48 selves are had back by
// undoing exactly its edits: the version names (V49_NAMES), the cache name, and the edits listed (V49_UNDO). Each is checked.
const V48_SHA={
  "index.html":'35363205bc766a38466449572ce0490fc1a95382de86f8bd9ce4e62679f972fd',
  "style.css":'83cce4ed122a251791d3f272b9cf5bed94c849dac9a0ad74d39bef784dcdf815',
  "slate.css":'58f87ea913d974f98f9bab54c1c3d74bd608f723b47fe491128d96016937abdb',
  "weekly-app.js":'80bbc1e8facf8974b2f875a726326bea47609317e7874866f4df4b745f824ce8',
  "weekly-field.js":'f983e25c669c96fce80e3a5f7de89916f416daece960ea2ab11e9f9cd04a9750',
  "field-race.js":'782feffb053a7f13c2cd8a5e324426dc5289358c568e12fb6cf9dc1678fc35a5',
  "score-channel.js":'22098dea73b98c9f623513c390a96dad042468a6cedb74d4409316a99afc6002',
  "field-board.js":'610e688f4c938a554ace63cd5f4b82466263d1dd26bdb0aa54ed3528c733e006',
  "field-track.js":'2822fcbd857c76ecb0cf5e4e4b261646431a7cbb6333c7610ed1c013ea8049e2',
  "field-board.css":'ba927e74dd376dfda37a1f68686dd2c9cb355349ddfd6f26cc671f83e77312ef',
  "scene.js":'ea25f460b3f23293b96cce2f98c80256acdf35f5d1a390acf895d577d172f923',
  "parts.js":'6fcabf1c5059c5e8d8399fdfec3057e5e7e8be52c8c41862a981f93383d449b0',
  "motion.js":'0721fe394501b7643d0a14aa78868cb442397876a2598d335c55a9d6e2c25b3a',
  "shell.js":'a5279db1a532e81ec53058aa9a7ad1f26e2222caa384ad84cc8283eb6cea1ff4',
  "screens.css":'a08eed0882fcfebcc2f6bfaa51962c8fad215ca46b1fc28aae19a6fae91548b6',
  "screen-home.js":'9df2ce4595b2ffaf96dd9aba6116336fc561cbefd2ad077ca5932f54f1e2c2c3',
  "screen-standings.js":'1f12d9c7653dec7834e3944cda19e1feec88add17f1a414d07a4a53ea818bfba',
  "screen-games.js":'b29324133001287e33424b7c00ed02bd10806250178430c5b70c7b2e4b0f4dca',
  "screen-picks.js":'7170768160f4d9d8f925afcc6f7bc61c79d9be2d28a65bc31e349fc4d37283c6',
  "screen-whatif.js":'4d7d39f7262373f7c04413c4bee96795856867c70e80e7af3391f1c3923e01bb',
  "screen-season.js":'9cfcd33a7b61d387597fc78d996838a2726fc9cab8d37fc716216558add5c8ba',
  "screen-more.js":'070ea3c45eadfe5071d7b4134e71425a09dfcdcd1fa38dff16fd5a53007623a1',
  "screen-info.js":'bcc8a3fafe1349da3e2cbb9d60af35da2779bf2e24985cf5806a785d576bae59',
  "screen-how.js":'54f5d9929827b3603b5c65d6ce39876cc356763afad50db4ed997589d7f8dc44',
  "public-math.js":'9603a2703316bde8f223ff9e58389110b8851f6f95b588cd87254fab0c12c694',
  "survivor-app.js":'05392b7012d39041febd3d1d8892a6b5e08725236878da0700f3786ee485aba5',
  "survivor-math.js":'3aebca4ad08412658e7d0fc4b9f0207d829e2b9f718579f556594e13373b634f',
  "contest-rulings.js":'5422cd96a48333f4eceaaf0d6b300b30f0a09d24b34de42a619e20e8fc401a77',
  "score-feed-proxy.js":'b13635d4706099c67272b8ae739e9a363b21342bb2a87af1581847dc936747b7',
  "pool-alerts.mjs":'c4622abed14750aa1787b5751573f16b082b3918a588a0b62e1f26b5c32c749a',
  "push-client.mjs":'28cb79dfadc5b05e0966dd38c742884ac28ccacf2d62550ce6c8163e62fc813d',
  "pwa.js":'febf3af70464731d65d56beb3a88ee5f8587808eeebf52f97b06211d47bb34da',
  "share-card.js":'e5653e8837ed9ab0df03d64d56c5390817913c89ba6e1ea531f1f87f5fb4ae83',
  "swing-card.js":'8bcafe252ab5e30f40810995c747815700202e324db1063b2788363f4dad0555',
  "share-ui.js":'06094288f958f69019f1d984a0ed0cae5777004f4cd574cc1d499ace6bc903e8',
  "share-render.js":'1b4e10f6ce21a9397b3fac453d48e1cc7dbd89f40a46223fcb02efb994ba3920',
  "results-card.js":'946dafce2207516d30d27a2fc1ac233fbc576155a1c5765e0e6535980af90d90',
  "share.css":'f02da1ae2f4651b663d605840e7197ab34550915970b541826feb7eccf0fc7a6',
  "home-dashboard.js":'be95a99bf1599424a3e84e957a1166a67337b1079f405bd1e02acdd886adfdc7',
  "season-record.js":'dbe61de1af788ff6ec7f673c722436b7583690cd61c60a55c295b2667bad2701',
  "week-date-range.js":'2740000329a6a4792cf819b3b8dcdb6f935e2ab66d35a2554e2299a7fb5e4234',
  "pool-center.css":'3d03b25d60f9030abaa80524cc4d4ca9fcb99477396a3ff195349ff6d2ecf67e',
  "theme.js":'69c72a5aca58efa1ab8c3d6d9df5e7905041815aaa4a3c9244b32c62a389b648',
  "app-status.js":'8ca5118a3c0612c3640cc9bbc23aaf05a682ac2b445cc8cd44143053eb2ee802',
  "insights.js":'f8d872c26b5568ff63be86a42844ef275623f8ca0997a1d03464eed6f03edd34',
  "entry-marks.js":'31f1011c8badf19fac12937ed0bdb40ba7e0f8dd80b6f995d51f9863a67779d7',
  "manifest.webmanifest":'4cfa010d6e1fd51a8df1dca7b000fd3769b01ecb8bf0619a16cab95796e795f1',
  "assets/pool-center-icon.svg":'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3',
  "assets/pool-center-icon-192.svg":'7cbd4c5a5fc061fb572e4b6e284ced95310da3d8a46c538c5ba3717d2d8a86e9',
  "assets/pool-center-icon-512.svg":'9fd6f65b0c367cee1988f3a573301279f1d11768577ef52ab1a72cf26d0604a3',
  "assets/pool-alerts-icon-192.png":'cb93515b36174de3030f89d63d643713d6def4d0d6a7ab885be8865524cc1ff5',
  "assets/pool-alerts-badge-96.png":'e6544c443a6fcf90fa14c9c1a84e8aef1c51cb920f5c02f4f39edf43d0e6de20',
  "assets/pool-center-touch-180.png":'001c23c8fc3663cdd8dccc1757d9ee52509e07993af0599a70bf00a93460cb3a',
  "assets/fonts/league-gothic.woff2":'2190db40de7988ba883bfbd59c31f7d9a1fc5c5923e634d31b4aa3eba0bbf3e0',
  "assets/fonts/public-sans.woff2":'5ed4d31c988e73b258894244f209069ebe77dc7e564861954b21198b6de90d68',
  "service-worker.js":'5b8f527c37b5c560cc601c69667e41875103b134e19737475df86e5993c42986'
};
const V49_NAMES={"weekly-app.js":['weekly-v32','weekly-v33'],"weekly-field.js":['3','4'],"field-board.js":['3','4'],"scene.js":['1','2'],"shell.js":['1','2'],"screens.css":['1','2'],"screen-home.js":['1','2'],"screen-standings.js":['1','2'],"screen-games.js":['1','2'],"screen-picks.js":['1','2'],"screen-whatif.js":['1','2'],"screen-season.js":['1','2'],"screen-more.js":['1','2'],"screen-info.js":['1','2'],"screen-how.js":['1','2']};
const V49_UNDO={
  "index.html":[
    ["    <a class=\"sc-name\" href=\"./?view=home\" data-view-target=\"home\" aria-label=\"Pool Center home\"><span class=\"sc-name-words\"><span>Pool</span><span> Center</span></span></a>",
      "    <a class=\"sc-name\" href=\"./?view=home\" data-view-target=\"home\" aria-label=\"Pool Center home\">Pool Center</a>"]
  ],
  "weekly-app.js":[
    ["    // guess: the published tiebreak guess, or null. A week without full-pool picks has it here and nowhere else.\n    entrants:P.map(p=>({name:p.name,noSubmission:p.noSubmission===true,guess:Number.isInteger(p.mnf)?p.mnf:null})),",
      "    entrants:P.map(p=>({name:p.name,noSubmission:p.noSubmission===true})),"]
  ],
  "scene.js":[
    ["// The guesses are the model's rows; a week with no model (the pool's picks are not published) has the four's own as published.\nfunction tiebreakOf(games,index,model,four,ties,current){",
      "function tiebreakOf(games,index,model,ties,current){"],
    ["  const match=g.away+'–'+g.home",
      "  const match=g.away+'–'+g.home,mine=model?model.rows.filter(r=>r.mine&&r.picks&&!r.none&&Number.isInteger(r.guess)).map(r=>({name:r.name,guess:r.guess,diff:r.diff})):[]"],
    ["  const mine=model?model.rows.filter(r=>r.mine&&r.picks&&!r.none&&Number.isInteger(r.guess)).map(r=>({name:r.name,guess:r.guess,diff:r.diff}))\n    :four.filter(e=>!e.none&&e.guess!=null).map(e=>({name:e.name,guess:e.guess,diff:total!=null&&(state==='final'||state==='live')?Math.abs(total-e.guess):null}))\n  const top=model?.leaders.length===1&&!model.leaders[0].mine&&Number.isInteger(model.leaders[0].guess)?{name:model.leaders[0].name,guess:model.leaders[0].guess}:null",
      "  const top=model?.leaders.length===1&&!model.leaders[0].mine&&Number.isInteger(model.leaders[0].guess)?{name:model.leaders[0].name,guess:model.leaders[0].guess}:null"],
    ["  // snapshot's own rows (final games only, placed among themselves), and before any score just their names. Their guesses are\n  // then the published ones, which the picks snapshot has: like the model's, none when the tiebreak game was called off.\n  const noTiebreak=games[picks.tiebreakIndex]?.state==='void',guesses=new Map(picks.entrants.map(e=>[e.name,!noTiebreak&&Number.isInteger(e.guess)?e.guess:null]))",
      "  // snapshot's own rows (final games only, placed among themselves), and before any score just their names."],
    ["  else if(share?.ready===true)four=share.entries.map(e=>({id:e.name,name:e.name,none:e.noPicks===true,guess:guesses.get(e.name)??null,place:(share.entries.filter(x=>x.groupRank===e.groupRank).length>1?'tied ':'')+ordinal(e.groupRank)+' of '+share.entries.length,",
      "  else if(share?.ready===true)four=share.entries.map(e=>({id:e.name,name:e.name,none:e.noPicks===true,guess:null,place:(share.entries.filter(x=>x.groupRank===e.groupRank).length>1?'tied ':'')+ordinal(e.groupRank)+' of '+share.entries.length,"],
    ["  else four=picks.entrants.map(e=>({id:e.name,name:e.name,none:e.noSubmission===true,guess:guesses.get(e.name),place:'',record:'',finals:'',behind:'',outlook:{text:e.noSubmission?'no picks this week':'',tone:'quiet'},first:false,started:false}))",
      "  else four=picks.entrants.map(e=>({id:e.name,name:e.name,none:e.noSubmission===true,guess:null,place:'',record:'',finals:'',behind:'',outlook:{text:e.noSubmission?'no picks this week':'',tone:'quiet'},first:false,started:false}))"],
    ["    withheld,tiebreak:tiebreakOf(games,picks.tiebreakIndex,model,four,ties,current),sheet,rulings,",
      "    withheld,tiebreak:tiebreakOf(games,picks.tiebreakIndex,model,ties,current),sheet,rulings,"]
  ],
  "screens.css":[
    ["/* When there is no room for both, the week stays whole and the name gives way, a whole word at a time. That happens when\n   only the letters are made larger (Android's text size, Safari's text zoom: the letters grow and the screen does not), and\n   for a moment while a wider stand-in typeface is shown. The name's words stand in a row that may break; a word without\n   room goes to a line below, and the row shows its first line and no other. That first line is as tall as an empty first\n   part (one line of the name's own letters, whatever the typeface), and the words are given no height of their own: so a\n   line of words that has left is 0px tall, the row is one line tall whatever it holds, and the head keeps its height.\n   Because the empty part comes first, \"Pool\" can leave too. Nothing here is measured in px or em, so it holds at any\n   size of letter. The link is still named \"Pool Center home\", and its ring and its bar are outside the row that cuts. */\n.sc-name{position:relative;display:flex;align-items:center;min-width:0;min-height:44px;margin:-6px 0 -8px;padding-left:11px;color:var(--pc-ink);font:400 27px/1 var(--pc-display);letter-spacing:.015em;text-decoration:none;text-transform:uppercase;white-space:nowrap}",
      ".sc-name{position:relative;display:flex;align-items:center;min-height:44px;margin:-6px 0 -8px;padding-left:11px;color:var(--pc-ink);font:400 27px/1 var(--pc-display);letter-spacing:.015em;text-decoration:none;text-transform:uppercase;white-space:nowrap}"],
    [".sc-name-words{display:flex;flex-wrap:wrap;align-items:flex-start;min-width:0;overflow:hidden}\n.sc-name-words::before{content:\" \";flex:none;width:0;white-space:pre}\n.sc-name-words>span{flex:none;height:0;white-space:pre}\n/* The week menu is the browser's own select, kept whole and invisible over its label, so a tap opens the phone's own",
      "/* The week menu is the browser's own select, kept whole and invisible over its label, so a tap opens the phone's own"],
    ["   its edge. The ring is an outline, which that does not cut. A box that cuts may also be made narrower than its words,\n   and then \"Week 13\" read \"Wee\" beside a name that kept all its room: so the label is never narrower than its week and\n   its triangle, and the name is what gives way. It stops only where the head ends: 23px are the gap and the name's bar. */\n.sc-week{overflow:hidden;position:relative;display:flex;flex:none;align-items:center;gap:7px;max-width:calc(100% - 23px);min-height:44px;margin:-6px 0 -8px;padding-left:10px;cursor:pointer}",
      "   its edge. The ring is an outline, which that does not cut. */\n.sc-week{overflow:hidden;position:relative;display:flex;align-items:center;gap:7px;min-height:44px;margin:-6px 0 -8px;padding-left:10px;cursor:pointer}"]
  ]
};
function v48Bytes(path){
  const disk=v49Bytes(path);
  if(!(path in V48_SHA))return disk;
  let bytes=disk;
  if(/\.(?:m?js|css|html)$/.test(path)){
    let text=disk.toString('utf8');
    for(const [name,[was,now]] of Object.entries(V49_NAMES))text=text.replaceAll(`${name}?v=${now}`,`${name}?v=${was}`);
    if(path==='service-worker.js')text=undoOnce(text,["const CACHE='pool-center-shell-v49';","const CACHE='pool-center-shell-v48';"]);
    bytes=Buffer.from((V49_UNDO[path]||[]).reduce(undoOnce,text));
  }
  assert.equal(createHash('sha256').update(bytes).digest('hex'),V48_SHA[path],`${path}: undoing exactly the v49 edits gives byte for byte what 4df5323 shipped`);
  return bytes;
}

// ---- Shell v48, the new look: its own bytes (v48Bytes, above), judged against pool-center-shell-v47
// (f7c6a97, by V47_SHA and the kept copies). Version discipline: nothing v47 precached is dropped but the one stylesheet whose
// markup is gone; an asset whose bytes changed is requested at a new version and one whose bytes did not keeps its version;
// the scene, the parts, the head, the screens and their stylesheet are new; and the shell cache rolls to v48. The page and the
// modules name every shell asset at exactly its precached version, each module at one version by all its importers. The
// worker differs from v47 only in its cache name and its precache list. A kept copy stands only for a file that changed.
{
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  const shipped=v48Bytes;
  const worker=shipped('service-worker.js').toString('utf8'),page=shipped('index.html').toString('utf8'),before=shippedReadFileSync(new URL('./service-worker.js',import.meta.url),'utf8');
  const shellOf=text=>[.../const SHELL=\[([\s\S]*?)\n\];/.exec(text)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
  const part=entry=>{const [path,version=null]=entry.slice(2).split('?v=');return{entry,path,version}};
  const now=shellOf(worker),was=shellOf(before);
  assert.match(worker,/^const CACHE='pool-center-shell-v48';$/m);assert.match(before,/^const CACHE='pool-center-shell-v47';$/m);
  assert.equal(was.length,52,'the v47 shell, as f7c6a97 shipped it');
  assert.equal(new Set(now).size,now.length,'no asset is precached twice');
  assert.equal(new Set(now.map(entry=>part(entry).path)).size,now.length,'no asset is precached at two versions');
  // The assets that are gone: the stylesheets of the old Home, season card, Survivor screen and Pool Alerts card (their markup
  // was replaced; what Alerts still needs is in screens.css), the Swing Games board (Games now draws its games from the scene;
  // the Swing Games card is still shared from Share a picture), and the Pick Board with its stylesheet (Picks is one table
  // now, and the rules cards those two files also held are the Rules and rulings screen). Nothing loads them, and the files
  // are not shipped.
  // With the layout pass three more went: the old rules cards' sheet (weekly.css, every rule of it dead on this page), the two
  // rules of week-selector.css for a strip the page no longer has, and the italic typeface only the old Field Report used.
  const DROPPED=['home-dashboard.css','season-record.css','survivor.css','pool-alerts.css','swing-board.js','picks-mobile.js','picks-mobile.css','weekly.css','week-selector.css','assets/fonts/gelasio-italic.woff2'];
  for(const path of DROPPED){assert.equal(existsSync(new URL(`./${path}`,import.meta.url)),false,`${path} is not shipped`);assert.equal(page.includes(path)||now.some(entry=>part(entry).path===path),false,`nothing names ${path}`)}
  const changed=[];
  for(const old of was.map(part)){
    if(DROPPED.includes(old.path))continue;
    const current=now.map(part).find(x=>x.path===old.path);
    assert(current,`${old.entry} is still precached`);
    if(old.path===''){assert.equal(current.entry,old.entry);continue}
    assert(V47_SHA[old.path],`${old.path}: the v47 bytes are known`);
    const unchanged=sha(shipped(old.path))===V47_SHA[old.path];
    if(!unchanged)changed.push(old.path);
    assert.equal(existsSync(keptV47(old.path)),!unchanged,`${old.path}: a kept v47 copy stands for a file whose bytes changed, and only for one`);
    if(old.version===null){assert.equal(current.entry,old.entry,`${old.path} carries no version`);continue}
    if(unchanged)assert.equal(current.entry,old.entry,`${old.path} did not change, so it keeps its version`);
    else assert.notEqual(current.version,old.version,`${old.path} changed, so it is requested at a new version`);
  }
  for(const must of ['index.html','weekly-app.js','weekly-field.js','field-board.js','field-board.css','home-dashboard.js','pool-center.css'])assert(changed.includes(must),`${must} changed in this release`);
  // Stated outright: scoring, rulings, the projection and the score sources are byte for byte what v47 shipped. They must never
  // move in this release, whatever else does (the brief's own list; none has a kept copy, so the loop above holds each to it).
  for(const name of ['public-math.js','contest-rulings.js','survivor-math.js','field-race.js','score-channel.js','score-feed-proxy.js'])
    assert.equal(sha(shipped(name)),V47_SHA[name],`${name} is byte for byte what f7c6a97 shipped`);
  for(const path of Object.keys(V47_SHA).filter(path=>/^(?:admin|push|migrations|ops|score-proxy|sql-tests)\/|^vercel\.json$/.test(path)))
    assert.equal(sha(shipped(path)),V47_SHA[path],`${path} is byte for byte what f7c6a97 shipped`);
  // New in the shell: the scene and the parts, the small motions of the screens, the head, one module for each screen and their stylesheet.
  assert.deepEqual(now.filter(entry=>!was.some(old=>part(old).path===part(entry).path)),['./scene.js?v=1','./parts.js?v=1','./motion.js?v=1','./shell.js?v=1','./screens.css?v=1','./screen-home.js?v=1','./screen-standings.js?v=1','./screen-games.js?v=1','./screen-picks.js?v=1','./screen-whatif.js?v=1','./screen-season.js?v=1','./screen-more.js?v=1','./screen-info.js?v=1','./screen-how.js?v=1'].map(entry=>now.find(x=>part(x).path===part(entry).path)),'only these assets are added, whatever version each has reached');
  for(const entry of now)if(part(entry).path)assert(existsSync(new URL(`./${part(entry).path}`,import.meta.url)),`${entry} is a file of the app`);
  // The page loads every stylesheet, script and preloaded typeface at exactly its precached version.
  const loaded=[...page.matchAll(/<script[^>]*\ssrc="([^"]+)"|<link rel="(?:stylesheet|preload)" href="([^"]+)"/g)].map(m=>m[1]||m[2]);
  assert(loaded.length>=20,'the page loads its assets by these tags');assert.equal(new Set(loaded).size,loaded.length,'each once');
  for(const ref of loaded)assert(now.includes(`./${ref}`),`index.html loads ${ref}, which the worker precaches at that version`);
  const sheets=[...page.matchAll(/<link rel="stylesheet" href="([^"?]+)/g)].map(m=>m[1]);
  assert.deepEqual(sheets.slice(-3),['field-board.css','screens.css','pool-center.css'],'the board, then the screens, then the design system, which has the last word');
  assert(page.indexOf('href="pool-center.css')>page.lastIndexOf('</style>'));
  // Every module names the modules it imports as precached, and each module is named at one version by all its importers.
  let imports=0;const importers={};
  for(const {path} of now.map(part).filter(x=>/\.m?js$/.test(x.path))){
    for(const m of shipped(path).toString('utf8').matchAll(/(?:from|import)\s*\(?\s*['"]\.\/([^'"]+)['"]/g)){imports++;assert(now.includes(`./${m[1]}`),`${path} imports ${m[1]}, which is precached at that version`);(importers[m[1].split('?')[0]]||=new Set()).add(m[1])}
  }
  assert(imports>=30,'the modules name their imports this way');
  for(const [name,versions] of Object.entries(importers))assert.equal(versions.size,1,`${name} is imported at one version: ${[...versions].join(', ')}`);
  for(const shared of ['scene.js','parts.js','motion.js','field-track.js','field-race.js'])assert(importers[shared],`${shared} is imported by name and version`);
  // The worker: beyond the cache name and the precache list it is byte for byte v47's, so every earlier push, route and
  // typeface assertion holds for it.
  const plain=text=>text.replace(/const CACHE='pool-center-shell-v4[78]';/,'CACHE').replace(/const SHELL=\[[\s\S]*?\n\];/,'SHELL');
  assert.equal(plain(worker),plain(before),'the worker differs from v47 only in its cache name and its precache list');
  // The shipped worker in a VM: install precaches exactly the v48 shell from the origin, and activation removes every earlier shell.
  const origin='https://example.test',workerUrl=`${origin}/nfl-pool/service-worker.js`,listeners={},store=new Map(),deleted=[];
  class Request{constructor(input,init={}){this.url=new URL(input,workerUrl).href;this.cache=init.cache??'default';this.method='GET'}}
  const response=url=>({ok:true,type:'basic',url,clone(){return this}});
  const cache={addAll:async requests=>{for(const r of requests){assert.equal(r.cache,'reload',`${r.url} is installed from the origin, not the HTTP cache`);store.set(r.url,response(r.url))}},put:async()=>{}};
  const caches={open:async name=>{assert.equal(name,'pool-center-shell-v48');return cache},keys:async()=>['pool-center-shell-v44','pool-center-shell-v47','pool-center-shell-v48'],delete:async key=>{deleted.push(key);return true},match:async()=>undefined};
  const self={location:{origin,href:workerUrl},clients:{claim:async()=>{}},skipWaiting:async()=>{},addEventListener(type,fn){listeners[type]=fn},registration:{},navigator:{}};
  vm.runInNewContext(worker,{self,caches,fetch:async request=>response(request.url??String(request)),URL,Promise,console,Request,indexedDB:{},structuredClone,queueMicrotask});
  let pending;
  listeners.install({waitUntil:p=>{pending=p},addRoutes:()=>Promise.resolve()});await pending;
  assert.deepEqual([...store.keys()].sort(),now.map(entry=>new URL(entry,workerUrl).href).sort(),'install precaches exactly the v48 shell');
  listeners.activate({waitUntil:p=>{pending=p}});await pending;
  assert.deepEqual(deleted,['pool-center-shell-v44','pool-center-shell-v47'],'activation removes every earlier shell');
  console.log(`Shell v48: version discipline against v47 (${changed.length} changed files, each at a new version; ${DROPPED.length} assets dropped; fourteen new assets), scoring, rulings and the projection byte for byte, the page and every import at the precached versions, a worker that differs only in its cache name and list, and install and activation in a VM.`);
}

// ---- Shell v49: its own bytes (v49Bytes, above), judged against pool-center-shell-v48 (4df5323, by
// V48_SHA). The same assets in the same order; one whose bytes changed is requested at a new version and one whose bytes did
// not keeps its version; the shell cache rolls to v49; scoring, rulings and the projection did not move. The page and the
// modules name every shell asset at exactly its precached version. The worker differs only in its cache name and its list.
{
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  const shipped=v49Bytes;
  const worker=shipped('service-worker.js').toString('utf8'),page=shipped('index.html').toString('utf8'),before=v48Bytes('service-worker.js').toString('utf8');
  const shellOf=text=>[.../const SHELL=\[([\s\S]*?)\n\];/.exec(text)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
  const part=entry=>{const [path,version=null]=entry.slice(2).split('?v=');return{entry,path,version}};
  const now=shellOf(worker),was=shellOf(before),changed=[];
  assert.match(worker,/^const CACHE='pool-center-shell-v49';$/m);assert.match(before,/^const CACHE='pool-center-shell-v48';$/m);
  assert.deepEqual(now.map(entry=>part(entry).path),was.map(entry=>part(entry).path),'the same assets, in the same order');
  was.map(part).forEach((old,i)=>{
    const current=part(now[i]);if(old.path===''){assert.equal(current.entry,old.entry);return}
    assert(V48_SHA[old.path],`${old.path}: the v48 bytes are known`);
    const unchanged=sha(shipped(old.path))===V48_SHA[old.path];if(!unchanged)changed.push(old.path);
    if(old.version===null||unchanged)assert.equal(current.entry,old.entry,`${old.path} ${unchanged?'did not change, so it keeps its version':'carries no version'}`);
    else assert.notEqual(current.version,old.version,`${old.path} changed, so it is requested at a new version`);
  });
  assert.deepEqual(changed.sort(),['index.html',...Object.keys(V49_NAMES)].sort(),'exactly these changed: the page, and every asset named at a new version');
  for(const name of ['public-math.js','contest-rulings.js','survivor-math.js','survivor-app.js','season-record.js','field-race.js','score-channel.js','score-feed-proxy.js','pool-alerts.mjs','push-client.mjs'])
    assert.equal(sha(shipped(name)),V48_SHA[name],`${name} is byte for byte what 4df5323 shipped`);
  // The page and every import, at exactly the precached versions.
  const loaded=[...page.matchAll(/<script[^>]*\ssrc="([^"]+)"|<link rel="(?:stylesheet|preload)" href="([^"]+)"/g)].map(m=>m[1]||m[2]);
  assert(loaded.length>=20,'the page loads its assets by these tags');
  for(const ref of loaded)assert(now.includes(`./${ref}`),`index.html loads ${ref}, which the worker precaches at that version`);
  let imports=0;
  for(const {path} of now.map(part).filter(x=>/\.m?js$/.test(x.path)))
    for(const m of shipped(path).toString('utf8').matchAll(/(?:from|import)\s*\(?\s*['"]\.\/([^'"]+)['"]/g)){imports++;assert(now.includes(`./${m[1]}`),`${path} imports ${m[1]}, which is precached at that version`)}
  assert(imports>=30,'the modules name their imports this way');
  const plain=text=>text.replace(/const CACHE='pool-center-shell-v4[89]';/,'CACHE').replace(/const SHELL=\[[\s\S]*?\n\];/,'SHELL');
  assert.equal(plain(worker),plain(before),'the worker differs from v48 only in its cache name and its precache list');
  // The shipped worker in a VM: install precaches exactly the v49 shell from the origin, and activation removes every earlier shell.
  const origin='https://example.test',workerUrl=`${origin}/nfl-pool/service-worker.js`,listeners={},store=new Map(),deleted=[];
  class Request{constructor(input,init={}){this.url=new URL(input,workerUrl).href;this.cache=init.cache??'default';this.method='GET'}}
  const response=url=>({ok:true,type:'basic',url,clone(){return this}});
  const cache={addAll:async requests=>{for(const r of requests){assert.equal(r.cache,'reload',`${r.url} is installed from the origin, not the HTTP cache`);store.set(r.url,response(r.url))}},put:async()=>{}};
  const caches={open:async name=>{assert.equal(name,'pool-center-shell-v49');return cache},keys:async()=>['pool-center-shell-v47','pool-center-shell-v48','pool-center-shell-v49'],delete:async key=>{deleted.push(key);return true},match:async()=>undefined};
  const self={location:{origin,href:workerUrl},clients:{claim:async()=>{}},skipWaiting:async()=>{},addEventListener(type,fn){listeners[type]=fn},registration:{},navigator:{}};
  vm.runInNewContext(worker,{self,caches,fetch:async request=>response(request.url??String(request)),URL,Promise,console,Request,indexedDB:{},structuredClone,queueMicrotask});
  let pending;
  listeners.install({waitUntil:p=>{pending=p},addRoutes:()=>Promise.resolve()});await pending;
  assert.deepEqual([...store.keys()].sort(),now.map(entry=>new URL(entry,workerUrl).href).sort(),'install precaches exactly the v49 shell');
  listeners.activate({waitUntil:p=>{pending=p}});await pending;
  assert.deepEqual(deleted,['pool-center-shell-v47','pool-center-shell-v48'],'activation removes every earlier shell');
  console.log(`Shell v49: version discipline against v48 (${changed.length} changed files, each versioned one at a new version, the rest at their own), scoring, rulings, the projection and Pool Alerts byte for byte, the page and every import at the precached versions, a worker that differs only in its cache name and list, and install and activation in a VM.`);
}

// ---- Shell v50, the football field on Home: the actual current bytes, read from disk as shipped, judged against
// pool-center-shell-v49 (992ca65, by V49_SHA and the kept copies). Nothing v49 precached is dropped and five files are new; one
// whose bytes changed is requested at a new version and one whose bytes did not keeps its version; the shell cache rolls to v50;
// scoring, rulings and the projection did not move. The page and the modules name every shell asset at exactly its precached
// version. The worker differs only in its cache name and its list.
{
  const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
  const shipped=path=>realReadFileSync(new URL(`./${path}`,import.meta.url));
  const worker=shipped('service-worker.js').toString('utf8'),page=shipped('index.html').toString('utf8'),before=v49Bytes('service-worker.js').toString('utf8');
  const shellOf=text=>[.../const SHELL=\[([\s\S]*?)\n\];/.exec(text)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
  const part=entry=>{const [path,version=null]=entry.slice(2).split('?v=');return{entry,path,version}};
  const now=shellOf(worker),was=shellOf(before),changed=[];
  assert.match(worker,/^const CACHE='pool-center-shell-v50';$/m);assert.match(before,/^const CACHE='pool-center-shell-v49';$/m);
  const NEW=['answer.js','football-field.css','football-field.js','football.css','football.js'],kept=now.filter(entry=>!NEW.includes(part(entry).path));
  assert.deepEqual(now.filter(entry=>NEW.includes(part(entry).path)).map(entry=>part(entry).path).sort(),NEW,'the field, the football and the answer are precached with it');
  assert.deepEqual(kept.map(entry=>part(entry).path),was.map(entry=>part(entry).path),'nothing v49 precached is dropped, and the order stays');
  for(const path of NEW)assert.equal(path in V49_SHA,false,`${path} is new`);
  was.map(part).forEach((old,i)=>{
    const current=part(kept[i]);if(old.path===''){assert.equal(current.entry,old.entry);return}
    assert(V49_SHA[old.path],`${old.path}: the v49 bytes are known`);
    const unchanged=sha(shipped(old.path))===V49_SHA[old.path];if(!unchanged)changed.push(old.path);
    assert.equal(existsSync(keptV49(old.path)),!unchanged,`${old.path}: a kept v49 copy stands for a file whose bytes changed, and only for one`);
    if(old.version===null||unchanged)assert.equal(current.entry,old.entry,`${old.path} ${unchanged?'did not change, so it keeps its version':'carries no version'}`);
    else assert.notEqual(current.version,old.version,`${old.path} changed, so it is requested at a new version`);
  });
  assert.deepEqual(changed.sort(),['field-board.css','field-board.js','field-track.js','home-dashboard.js','index.html','parts.js','pool-center.css','scene.js','screen-games.js','screen-home.js','screen-how.js','screen-info.js','screen-more.js','screen-picks.js','screen-season.js','screen-standings.js','screen-whatif.js','screens.css','shell.js','weekly-app.js','weekly-field.js'],'exactly these changed: Home and the list of the four, every screen that names one of them, and their sheets');
  for(const name of ['public-math.js','contest-rulings.js','survivor-math.js','survivor-app.js','season-record.js','field-race.js','score-channel.js','score-feed-proxy.js','pool-alerts.mjs','push-client.mjs'])
    assert.equal(sha(shipped(name)),V49_SHA[name],`${name} is byte for byte what 992ca65 shipped`);
  // The page and every import, at exactly the precached versions.
  const loaded=[...page.matchAll(/<script[^>]*\ssrc="([^"]+)"|<link rel="(?:stylesheet|preload)" href="([^"]+)"/g)].map(m=>m[1]||m[2]);
  assert(loaded.length>=20,'the page loads its assets by these tags');
  for(const ref of loaded)assert(now.includes(`./${ref}`),`index.html loads ${ref}, which the worker precaches at that version`);
  let imports=0;
  for(const {path} of now.map(part).filter(x=>/\.m?js$/.test(x.path)))
    for(const m of shipped(path).toString('utf8').matchAll(/(?:from|import)\s*\(?\s*['"]\.\/([^'"]+)['"]/g)){imports++;assert(now.includes(`./${m[1]}`),`${path} imports ${m[1]}, which is precached at that version`)}
  assert(imports>=30,'the modules name their imports this way');
  const plain=text=>text.replace(/const CACHE='pool-center-shell-v(?:49|50)';/,'CACHE').replace(/const SHELL=\[[\s\S]*?\n\];/,'SHELL');
  assert.equal(plain(worker),plain(before),'the worker differs from v49 only in its cache name and its precache list');
  // The shipped worker in a VM: install precaches exactly the v50 shell from the origin, and activation removes every earlier shell.
  const origin='https://example.test',workerUrl=`${origin}/nfl-pool/service-worker.js`,listeners={},store=new Map(),deleted=[];
  class Request{constructor(input,init={}){this.url=new URL(input,workerUrl).href;this.cache=init.cache??'default';this.method='GET'}}
  const response=url=>({ok:true,type:'basic',url,clone(){return this}});
  const cache={addAll:async requests=>{for(const r of requests){assert.equal(r.cache,'reload',`${r.url} is installed from the origin, not the HTTP cache`);store.set(r.url,response(r.url))}},put:async()=>{}};
  const caches={open:async name=>{assert.equal(name,'pool-center-shell-v50');return cache},keys:async()=>['pool-center-shell-v48','pool-center-shell-v49','pool-center-shell-v50'],delete:async key=>{deleted.push(key);return true},match:async()=>undefined};
  const self={location:{origin,href:workerUrl},clients:{claim:async()=>{}},skipWaiting:async()=>{},addEventListener(type,fn){listeners[type]=fn},registration:{},navigator:{}};
  vm.runInNewContext(worker,{self,caches,fetch:async request=>response(request.url??String(request)),URL,Promise,console,Request,indexedDB:{},structuredClone,queueMicrotask});
  let pending;
  listeners.install({waitUntil:p=>{pending=p},addRoutes:()=>Promise.resolve()});await pending;
  assert.deepEqual([...store.keys()].sort(),now.map(entry=>new URL(entry,workerUrl).href).sort(),'install precaches exactly the v50 shell');
  listeners.activate({waitUntil:p=>{pending=p}});await pending;
  assert.deepEqual(deleted,['pool-center-shell-v48','pool-center-shell-v49'],'activation removes every earlier shell');
  console.log(`Shell v50: version discipline against v49 (${changed.length} changed files, each versioned one at a new version, the rest at their own), scoring, rulings, the projection and Pool Alerts byte for byte, the page and every import at the precached versions, a worker that differs only in its cache name and list, and install and activation in a VM.`);
}
