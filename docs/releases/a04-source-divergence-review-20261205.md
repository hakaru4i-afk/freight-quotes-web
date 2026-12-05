# A-04 — factual source divergence review (F2, #428)

05.12.2026. **NOT a protected release contract, not production authority.** Baseline SH88 e39e3a0a710bee04a649e06932148426f3cc2a6a; deferred FQ-R01 1ea6e81aa2557fe165af13d353891d4c124fdcdf. Recursive Git trees complete. The Owner-supplied published SH88 manifest has 828 asset hashes and 35 differing published pairs. Source Git blob identities are not deployed SHA-256 values.

Source inventory: 827 → 829; 17 changed paths; 37 unequal paired paths; 4 root-only; 401 staging-only. The classifications below are observations, not blanket exceptions. Exact technical normalization does not waive independent runtime verification. No approval is inferred from historical green checks. Existing narrow FQ-R01 contract validates the candidate delta, not inherited functional equivalence. No release-lock change.

| Logical path | Production source | Staging source | Finding | Disposition |
|---|---|---|---|---|
| `app.js` | `100644:a3a2cb6315aca0215933529ed505d6d454ee9121` | `100644:b690f87184710de14eeb7acfbb190369cb8f255f` | Unresolved: large application; exact FQ-R01 delta review does not certify inherited parity. | Review required; not approved |
| `build-info.json` | `100644:d14fb1d4153738c9db3c515b757f7df1aa184f15` | `100644:cab0a533e10dee898f40214e3fa12f4b3a7d134c` | Generated/isolated metadata, historical source values; validate against actual release receipts. | Review required; not approved |
| `business-process-current.svg` | `100644:3668977cd0f22bf77265267ccdaf1e4e925f7ad8` | `100644:65f4103dd50819e3f5733fea29fb9c6c069d92ea` | Diagram derives from different process models; cannot certify as technical-only. | Review required; not approved |
| `business-process-model.json` | `100644:8450881e6aed3809ba71606a209eed534c49d728` | `100644:a64a33b3bb06c598e087173d9f5eb381569f144a` | Functional divergence: model 20261113-logic-11 vs 20261201-logic-18. | Review required; not approved |
| `carrier-cta-hotfix.js` | `100644:2c33a7068e0393199592ee76d321dc6366d081b3` | `100644:947c1769b3606b4e2c81117329f8e4821b4e18b7` | Staging-only pathname guard; exact replacement; exact comparison PASS | Technical difference verified at source level; runtime/contract pending |
| `current-workspace-help-20261108.js` | `100644:f56c0faeb19d4ee995f7269b8dfad5423208d527` | `100644:bcc1914f032e8dfda72d5708f5040dc1f0aaba0d` | Functional documentation differences: development deadline and recovery actions. | Review required; not approved |
| `index.html` | `100644:b90a09cee655ec3a936d623baeb43cffd89242ac` | `100644:971d51862e23e33036901c17508525c2d0c157e5` | Entrypoint scripts and cache bindings differ; review complete dependency graph | Review required; not approved |
| `late-bid-staging-3ff2c9ab03f5.js` | `100644:c543f00ff9d716dd90cf7e4ea2e7fbc988020346` | `100644:447b037d674dc38b2d2608a95a4e014501322ecf` | Staging-only pathname guard; exact replacement; exact comparison PASS | Technical difference verified at source level; runtime/contract pending |
| `lw-pending-tasks-all-roles-20261109.js` | `100644:01e73772e4a8379df8d0a6122884be76101d200e` | `100644:00a87e924c73f29845e2732654c6085dfc48b3b9` | Functional divergence: pending tasks API and carrier notification handling. | Review required; not approved |
| `lw-public-cooperation-20261108.js` | `100644:18d97e203db7a23585a3362e876b433d7355d914` | `100644:46eab927308a2ac0eaf8066e1e19694bc3b26887` | Session storage namespace isolation; exact replacement; exact comparison PASS | Technical difference verified at source level; runtime/contract pending |
| `lw-ved-shared-chat-20261109.js` | `100644:578827cdb6bc106921375fac8cb174e8fbfcdd2b` | `100644:81451ff9ec5e9cf8229041d946145461134d41c0` | User-facing localization differences. | Review required; not approved |
| `owner-command-center-20261108.css` | `100644:d5b494ebc7dadab7a6a0b461eb71d50488203614` | `100644:0e59d2cb56e8dda5330f46fcf68711ed15cd8fa2` | UI difference: development progress component styles. | Review required; not approved |
| `owner-command-center-20261108.js` | `100644:6500e8ec61c15458bda252952b8cf9fb4733ee74` | `100644:0f6515776fa4eecce3ebd5e618e9bbefce867784` | Functional divergence: notices and improvement progress. | Review required; not approved |
| `portal-feedback-center-20261107.js` | `100644:db5b5223b9c0fa0cb116b4cd2b7d76fd8de3d3d0` | `100644:685c3600f7b328693526a029d38406fb1a658286` | Existing bindPages deterministic copy from attested staging; source disparity not final package disparity. | Review required; not approved |
| `portal-release-status-20261117.css` | `100644:2e5e73cd848b1439753cd760d702b4fb95d5488d` | `100644:6738c0e39e572767cb1ab6080e5b0e0157f8fab3` | UI difference: role-scoped notices styles. | Review required; not approved |
| `portal-release-status-20261117.js` | `100644:f39716b859cf65ce6f9a723d9d6c019159bc59b9` | `100644:3b770509a95851023e2a4bbd81dd2f5c1da636a7` | Mixed: environment routing and additional role-scoped notices; review functional differences. | Review required; not approved |
| `process-editor-20261111.mjs` | `100644:623aad531527ced541b08e02ff327963af837b88` | `100644:14c5b1a6e213580e88fe0e2d28ca6bd3f1813e54` | Functional divergence: mount generation and stale history handling. | Review required; not approved |
| `process-map.html` | `100644:74d507b28cd99ea6fc99d795f7a4d192874246b9` | `100644:34555a2c9c19e005a07771acc55e6e18eb1edd3f` | Different process models and map content; functional review. | Review required; not approved |
| `process-model-diff.mjs` | `100644:ffe4b92fa946302ef79808a921316cdd18fc3fe4` | `100644:c87921ee8071beab4faf14dad10dbbf50269a57b` | Import cache key differs; dependency graph also differs; not isolated technical exception. | Review required; not approved |
| `process-model-graph.mjs` | `100644:04007ed16b1fc6e85a203fbca25717968ecad8ec` | `100644:6896a20d3f03f4d267e6649daaaabe1853e22f4b` | Functional divergence: old six-stage P03 vs new preliminary winner/tender graph. | Review required; not approved |
| `processes/P02.svg` | `100644:53c26ad5240a70b7bb4080bb4b01830e7a01fabe` | `100644:810651982ab159cd0542f86279422dd7af2836d7` | Different diagram; review corresponding process model. | Review required; not approved |
| `processes/P03.svg` | `100644:7d9476861f00548a1f7040c7e819cbe697eae8af` | `100644:9901ac632d173fb826959ec8d183a641c4d3b2d8` | Different tender topology; review corresponding process model. | Review required; not approved |
| `processes/P04.svg` | `100644:6e0dc802bfbb4c78ba53e7e7b5276fc47f614665` | `100644:a9d00a8b482d2ee31f5b01858fd9ad492af3bb19` | Different diagram; review corresponding process model. | Review required; not approved |
| `processes/manifest.json` | `100644:26b13431259f463c943f7eab0f79413241803c95` | `100644:2344b75061e271914670ff451bc6549a977ebe74` | Model snapshot/hash/inventory differs; linked to divergent models. | Review required; not approved |
| `qa-observer.json` | `100644:8ea72e679fe60247c96c9fbb32efa195755e9699` | `100644:6839f77c162d524ae3b58d14f30afafb84b94edf` | Historical QA metadata only; not current release evidence; exact comparison PASS | Technical difference verified at source level; runtime/contract pending |
| `qa-release-readiness.json` | `100644:f584917fd857fb45fe3d72e01d0f618b50d66399` | `100644:89f7bfa3ed53b26fd28362d8b11a778049f2891f` | Historical QA reports differ (candidate SHA, checks, blockers); not fresh acceptance. | Review required; not approved |
| `qa-robot-latest.json` | `100644:acc63898b4dd29804bb318f8e4a8a432316e19b8` | `100644:1aa0594ac49117f3ee14f528a75a316f0ed4be69` | Historical QA reports differ (commit, scenarios, evidence); not fresh acceptance. | Review required; not approved |
| `recognition-runtime-v1.mjs` | `100644:baa23d0a4fc506eda3581165c4daa32e8f7c3558` | `100644:38a8cb6ca4f04d3c218c00121ed41e338740ad74` | Unresolved minified dependency difference; exact dependency/version provenance required. | Review required; not approved |
| `release-status.json` | `100644:f64e06c09133ff1e8c41d80bd8a50d1754a33019` | `100644:a89582df0b3451aafc627d355741dd0f2b1dfb25` | Generated release history/metadata; no evidence of functional equivalence. | Review required; not approved |
| `site-status.json` | `100644:d5f158865c74c3e9a667d50764f3cab18f55e515` | `100644:7e9d9195c85f80aab7cde58fa07d9adab441fd8b` | Generated release history/metadata; verify rollback snapshot and protected receipt. | Review required; not approved |
| `staging-api-region.mjs` | `100644:5941092eb7e37133f8081c3c0c2b22164950707b` | `100644:dddfda1ae62a0a71b4908ba700f1b8752dbad783` | Environment-specific route constraints; root exact versioned API vs isolated staging. | Review required; not approved |
| `staging-manifest.json` | `100644:785f2adea84de654ad4c8cbe0597963deaf80902` | `100644:3a770cfeb17ae3c18cc48a7f2572e2495dfc158f` | Different historical staging manifests; both claim staging, not proof of accepted pair. | Review required; not approved |
| `staging-transport-20261111.js` | `100644:afd02831dc58f889c2b69e04c173741e20d175ba` | `100644:aed9e2bf7d549d2699d75091fdef520722f9783f` | Environment-specific transport; staging explicitly blocks production host. | Review required; not approved |
| `style.css` | `100644:57001b594fd95bf61a265123d550a6edab45199e` | `100644:06ccea195e7f6ebf5dea6a1b5d71a424218a80b5` | UI difference: #94 mobile tender cards. | Review required; not approved |
| `task2-i18n.js` | `100644:27b899ac821c537c661027f24bc083ecad55031a` | `100644:66600f814448c651d916e9bfaacd6c3a6e674a64` | Localization differs for weekly tracking. | Review required; not approved |
| `task2-panel-sidebar-only-20261107.js` | `100644:0a989efbcfa6b4ec78b291208ced69df6b1e243a` | `100644:e27b3d0f22b436fd1ef9ecc0eb49932e08972007` | Mixed: TEST- registration prefix plus weekly summary markup and supplier order field. | Review required; not approved |
| `task2-panel.js` | `100644:0a989efbcfa6b4ec78b291208ced69df6b1e243a` | `100644:e27b3d0f22b436fd1ef9ecc0eb49932e08972007` | Alias of task2-panel-sidebar-only in both environments; same review required. | Review required; not approved |

## Source delta (exact Git identity)

| Path | SH88 | FQ-R01 |
|---|---|---|
| `business-process-model.json` | `100644:6e48939e982ac0fdfdbe092981c20fdc6f493b25` | `100644:8450881e6aed3809ba71606a209eed534c49d728` |
| `index.html` | `100644:3e1dd47ccdaad903eab8465764bad072f0e4cc7a` | `100644:b90a09cee655ec3a936d623baeb43cffd89242ac` |
| `process-map.html` | `100644:1396c4aff52d386247c6850825f0852bcb7c0f8f` | `100644:74d507b28cd99ea6fc99d795f7a4d192874246b9` |
| `processes/manifest.json` | `absent` | `100644:26b13431259f463c943f7eab0f79413241803c95` |
| `task2-i18n.js` | `100644:7fb40d45fee46447d4262f9b08f07f566bfbdb30` | `100644:27b899ac821c537c661027f24bc083ecad55031a` |
| `task2-panel-sidebar-only-20261107.js` | `100644:73f989bb1c8fe548fea7926189b70c2c89485e76` | `100644:0a989efbcfa6b4ec78b291208ced69df6b1e243a` |
| `task2-panel.js` | `absent` | `100644:0a989efbcfa6b4ec78b291208ced69df6b1e243a` |
| `test/app.js` | `100644:a2dfb541d7823323f192ef4749c7f990e173887c` | `100644:b690f87184710de14eeb7acfbb190369cb8f255f` |
| `test/build-info.json` | `100644:25561c83aa7bc640b7c1c6f07e2690912fa5bc7b` | `100644:cab0a533e10dee898f40214e3fa12f4b3a7d134c` |
| `test/business-process-model.json` | `100644:8a2d722474deb2f1881130f1e3b67a8381eeee9d` | `100644:a64a33b3bb06c598e087173d9f5eb381569f144a` |
| `test/index.html` | `100644:0c023aa74fc2e2f09b515d8bc6714a89be6ef6b0` | `100644:971d51862e23e33036901c17508525c2d0c157e5` |
| `test/process-map.html` | `100644:3e77e1460a1273771812ab39fc44466b469e3bdc` | `100644:34555a2c9c19e005a07771acc55e6e18eb1edd3f` |
| `test/processes/manifest.json` | `100644:fba445ad7a1d6ad70f168ebecf4e9bcde9efd332` | `100644:2344b75061e271914670ff451bc6549a977ebe74` |
| `test/site-status.json` | `100644:f8ab6656974fdc58744f87fa4ba3791c80a2b9af` | `100644:7e9d9195c85f80aab7cde58fa07d9adab441fd8b` |
| `test/task2-i18n.js` | `100644:784d55894f6bf6cb475cf6cc7e79b939c231db6c` | `100644:66600f814448c651d916e9bfaacd6c3a6e674a64` |
| `test/task2-panel-sidebar-only-20261107.js` | `100644:ac771cfa54fde0eca85cf9fd47a569396cbb32a2` | `100644:e27b3d0f22b436fd1ef9ecc0eb49932e08972007` |
| `test/task2-panel.js` | `100644:ac771cfa54fde0eca85cf9fd47a569396cbb32a2` | `100644:e27b3d0f22b436fd1ef9ecc0eb49932e08972007` |

## Unpaired paths

Root-only: `.nojekyll`, `bundle.css`, `owner-answer-filters-20261124.js`, `qa011-owner-winner-actions.css`.

Staging-only groups: root: 20; global-view: 7; process-history: 326; processes: 10; qa-20261101a: 19; qa-issue43: 19. Historical/QA filenames alone do not prove all paths are safe; verify reachability and provenance before approving individual entries.

**Conclusion:** do not create release/a04-production-contract.json from this inventory automatically. Some inherited differences change business behavior. Retain the publication freeze and keep PR draft until a verified path-level contract and final package acceptance exist.
