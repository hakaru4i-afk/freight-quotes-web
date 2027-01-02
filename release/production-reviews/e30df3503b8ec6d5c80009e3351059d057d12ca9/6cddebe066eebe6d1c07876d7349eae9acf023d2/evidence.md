# P001 exact source inventory review — source accepted only, not release approval

Baseline FE fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a / BE 6cddebe066eebe6d1c07876d7349eae9acf023d2; candidate FE e30df3503b8ec6d5c80009e3351059d057d12ca9 / unchanged BE 6cddebe066eebe6d1c07876d7349eae9acf023d2.
Baseline manifest canonical SHA-256 80392ab1afb04f770eadfdeeb02d069ffec2c949bb1324ec3c4be1019fbaa3e7.

Independent read of immutable Git trees: 907 published paths in their union; 11 exact deltas, matching draft identities. All candidate root/Staging projection file bytes match the SHA-256 values supplied in the draft, including generated test/app.js, test/build-info.json, test/site-status.json. 418 environment pairs unchanged byte-for-byte from independently reviewed SH92; four pair identities changed only for app.js, build-info.json, index.html and site-status.json. All 39 excluded files unchanged and retain earlier reason. JS diff inspected: presentation/localization/password visibility/help toggle; original reset control remains sender, no new HTTP transport was introduced in changed landing code. This is source evidence only; it does not prove actual login or backend compatibility.

Changed paths:
- index.html 100644:1feb9dbf1600b8dc525fa3f4e064f3df6573aa11 -> 100644:62fb8b837ebb630a04ffe3d7e563e80a0831a92a
- lw-premium-landing-20261108.js 100644:dcde81277b8eab08a60314b754d173942e2255f2 -> 100644:8240e5ba504a553cd39748ffedce592bf6cb81cf
- p001-entry.css null -> 100644:20c204440aa58dd021c74730e8a25dda567c051b
- p001-workspace.jpg null -> 100644:fcea612d1501fbfb98d55aba461bb4eb074dea36
- test/app.js 100644:a9e1d9a08119e2712e761c38e572b12fee6ff5d5 -> 100644:472952aa1cb1494ceae0af49303fdb275f05969b
- test/build-info.json 100644:3ab59ced398aba0c2461c955ae0b23ff64da5f7e -> 100644:7afa4905dd6c6516e6623c81cadbd56e32586982
- test/index.html 100644:0f1a3c2fc15b4cad2b0a11a61a6989604e9e0c87 -> 100644:06ab23c5e618c28c7e9b4a3125807217d5ecbf7f
- test/lw-premium-landing-20261108.js 100644:dcde81277b8eab08a60314b754d173942e2255f2 -> 100644:8240e5ba504a553cd39748ffedce592bf6cb81cf
- test/p001-entry.css null -> 100644:20c204440aa58dd021c74730e8a25dda567c051b
- test/p001-workspace.jpg null -> 100644:fcea612d1501fbfb98d55aba461bb4eb074dea36
- test/site-status.json 100644:3e892fe1fbd29a6c230db49d6b52fd7b683c30b1 -> 100644:1517942ea9ead61a832a16d531a862f4b2fb2875

Native source witness 53196452467 independently verified in GitHub: exact head dec1de2d9bc6d9b54c5962b895a5db40c9176ddd, job 164733486825 success, artifact 18424596184 SHA-256 96b1ce4763d0f7a432b3e0a1c081300171c28ef9d20ae5bae839841ac4dfab84, artifact upload and local cleanup success. This witness does not replace mandatory PR CI, merge protection or runtime QA. Prepared local published projection bytes for all four files match declared SHA-256 (not live publication). Offline source inventory and exact projection review accepted only for the stated immutable candidate; register this source contract only after exact protected source PR #631 mandatory gates and merge are independently verified. Keep productionAuthorized=false and releaseAuthorized=false. Authenticated Staging QA, live readback, readiness, separate Owner GO and protected release remain pending; none are represented as passed in this review. No new CI, Staging or Production writes performed by reviewer.
