# Stage 12 exact source registration — pending protected admission

This provenance record documents source selection for independent review. The branch also includes the exact-pair promotion checks for the current candidate. Ancestors retained by this integration are not blanket approvals. The selected source paths below are proposed for independent exact-source admission; the existing protected candidate preparation, lock, QA, release, and fresh backup gates remain mandatory. No deployment or production authorization is issued.

```json
{
  "kind": "STAGE12_SOURCE_SELECTION_PENDING_PROTECTED_ADMISSION",
  "productionAuthorized": false,
  "baselineSha": "d72a1fc828068b02ffc4f900c50a2cc4fad2d862",
  "reviewedMainBeforeIntegration": "8842001b00621a182dcfca42cfdfd0951a3d6a33",
  "sourceSelections": [
    {
      "baseSha": "d72a1fc828068b02ffc4f900c50a2cc4fad2d862",
      "headSha": "57fd98d54f3962551cfa94e00d4089b8187a9ce5",
      "entries": [
        {
          "path": "test/app.js",
          "before": "100644:1934c8155c73293b2f7e0ea8b0f63c3ebe5a7b73",
          "after": "100644:77360af408899855e76e0e147b746b78393769cc"
        },
        {
          "path": "test/build-info.json",
          "before": "100644:4725143741c16193a006545fa7797dfdbaabc900",
          "after": "100644:3c4a5cd14c34a83cc4d3dd58677ea916635d0d34"
        },
        {
          "path": "test/business-process-model.json",
          "before": "100644:239fe98e0e097e4895f5dde83d667a28fa528b97",
          "after": "100644:d37fab156dd9b17c3cc716abbf8c7067f8835068"
        },
        {
          "path": "test/index.html",
          "before": "100644:8cc55f29e3d3bb9c85470fd963431a7140166734",
          "after": "100644:f3ea72e5a4bea5a81e3e42ebfd0eb40a9785cb70"
        },
        {
          "path": "test/portal-feedback-center-20261107.js",
          "before": "100644:685c3600f7b328693526a029d38406fb1a658286",
          "after": "100644:e5751addf04a4f2d56b48524362c5f98fa42bf3c"
        },
        {
          "path": "test/process-map.html",
          "before": "100644:f7042527e9afa8a1685535f2aa63895aa2baedee",
          "after": "100644:dac14b6c88f21b23ac3772662afc7257833aada4"
        },
        {
          "path": "test/processes/manifest.json",
          "before": "100644:ae795d21c466f64ac6cc5888e2334c70307d881f",
          "after": "100644:61779c79d30f691c1fc38bea4ca2c8a04958f14c"
        },
        {
          "path": "test/site-status.json",
          "before": "100644:87ef95a3b7b2578d0a1d9c3c363fdd0a7cd040bf",
          "after": "100644:6c71731ad3ee66117a3ee34491bb702c639a1262"
        },
        {
          "path": "test/staging-manifest.json",
          "before": "100644:3a770cfeb17ae3c18cc48a7f2572e2495dfc158f",
          "after": "100644:b1d121a2509b1303437d1e813597b7808a3923f4"
        },
        {
          "path": "tests/owner-ci-release-control.test.mjs",
          "before": "100644:c4a18b100d612f93d8f75236baad0fbbcb9f45de",
          "after": "100644:3e3ebf86199b7ca60bc9381fbb0b9cd8ec7dfc63"
        }
      ]
    },
    {
      "baseSha": "57fd98d54f3962551cfa94e00d4089b8187a9ce5",
      "headSha": "b4b5224978b5f9cd410cdba00675a02f65b3ba6c",
      "entries": [
        {
          "path": ".github/workflows/issue47-excel-qa.yml",
          "before": "100644:ac6dd5d07ea92b45d6a61843c96f4c0a9b60ad19",
          "after": "100644:0ef02ad4c30e4e3fece24d43c7ec986b1deedb1a"
        },
        {
          "path": ".github/workflows/sh59-staging-only-pages.yml",
          "before": "100644:d5d7003dabec2050f2dc2d4be5ed3ea408cb4a5e",
          "after": "100644:a0ed170a192b719d81334e7e632263562bdde924"
        },
        {
          "path": "app.js",
          "before": "100644:12bb9e166e4016b05c077257295a46520e468f3d",
          "after": "100644:d1dc9cc3c3e2f590ab91d996396cd76e52e1fd0f"
        },
        {
          "path": "index.html",
          "before": "100644:7af674f47e3794913f26a40ee59cc777b72c983c",
          "after": "100644:288aff1db4297efd5c4a49cb270af4c7dba076cd"
        },
        {
          "path": "late-bid-staging-3ff2c9ab03f5.js",
          "before": "100644:c543f00ff9d716dd90cf7e4ea2e7fbc988020346",
          "after": "100644:1ed429f1b474bd05ba479a4dd07e93d78d33f447"
        },
        {
          "path": "lw-pending-tasks-all-roles-20261109.js",
          "before": "100644:01e73772e4a8379df8d0a6122884be76101d200e",
          "after": "100644:240f7c57d0f19d0efa021814cd5059a6a0fa14eb"
        },
        {
          "path": "lw-ved-shared-chat-20261109.js",
          "before": "100644:578827cdb6bc106921375fac8cb174e8fbfcdd2b",
          "after": "100644:be5659894358f415c0476b3079fda9cf0f9c6715"
        },
        {
          "path": "offer-scoring.mjs",
          "before": "100644:df574713c6bb1f707c3e0ff68ddcac2d89b3d8eb",
          "after": "100644:24a00edf4c2b7bc5568191850e12185aa49ab05f"
        },
        {
          "path": "owner-command-center-20261108.js",
          "before": "100644:6500e8ec61c15458bda252952b8cf9fb4733ee74",
          "after": "100644:57e8fee662e4e13e5a22fe19c2a593cbc3b979bf"
        },
        {
          "path": "owner-registers-20261111.js",
          "before": "100644:9cf752d962d726d854cafd23c7de3d46f90ebb55",
          "after": "100644:6d47df256ecdaa124894759306877ecf8d4385f4"
        },
        {
          "path": "portal-feedback-center-20261107.js",
          "before": "100644:db5b5223b9c0fa0cb116b4cd2b7d76fd8de3d3d0",
          "after": "100644:f48358440c610f30cd3e5bcd2cc08ca80e5a2cfd"
        },
        {
          "path": "portal-release-status-20261117.js",
          "before": "100644:f39716b859cf65ce6f9a723d9d6c019159bc59b9",
          "after": "100644:311ebb1978e48990196843d37f48ba5947813d26"
        },
        {
          "path": "process-history/20261110-logic-1/process-map.html",
          "before": "100644:12e040a5042b639518b2a509bb87d5c0dd8eb88e",
          "after": "100644:7f9dd3e266076fc812730291b4df368c3339b885"
        },
        {
          "path": "process-history/20261110-logic-2/process-map.html",
          "before": "100644:8d2b8b55b3caad289d3b01fba5c6ef00263bb6d8",
          "after": "100644:b1ff22ea2059126eddcb4e0ab18be65653e5440d"
        },
        {
          "path": "process-history/20261110-logic-3/process-map.html",
          "before": "100644:6e5adb32bde5903bff37db09ba802cf591ad4b48",
          "after": "100644:77a6db0d3c7146be266ed21a54e928ce7472eaf5"
        },
        {
          "path": "process-history/20261111-logic-8/process-map.html",
          "before": "100644:96f81cc4b034e566b137247ad5a29a9913250c09",
          "after": "100644:4ed96b527436b888449dcf2ef540f88f7977b1c8"
        },
        {
          "path": "process-history/20261113-logic-10/process-map.html",
          "before": "100644:52836984e7b329bf20264d28547fb268846fca35",
          "after": "100644:3795d2c2ecece17398c34f1ce3f7bfca660a6f76"
        },
        {
          "path": "process-map.html",
          "before": "100644:e5148e0ea7ec15d1c3712025d3fa3fa69996b21c",
          "after": "100644:fbf6640902a8f096e909624f9ab3b266de36e3fa"
        },
        {
          "path": "scripts/build-process-maps.mjs",
          "before": "100644:5496f4ea3ecc08be810a88c1fafcf3a56332758b",
          "after": "100644:716923fe06d055e55b419c5eacf130b675390317"
        },
        {
          "path": "scripts/release/locked-release.mjs",
          "before": "100644:ce6125b608987739f31950b12ae45e792158ae7f",
          "after": "100644:9edfd625e249e7a781a02309deef669a5ccee0ac"
        },
        {
          "path": "scripts/release/verify-sh59-handoff.py",
          "before": null,
          "after": "100644:0992edbf4d6739a104ba8148290997c21cace613"
        },
        {
          "path": "test/app.js",
          "before": "100644:77360af408899855e76e0e147b746b78393769cc",
          "after": "100644:e67601f9850563e1c9dd601fbb185e668d5c6260"
        },
        {
          "path": "test/build-info.json",
          "before": "100644:3c4a5cd14c34a83cc4d3dd58677ea916635d0d34",
          "after": "100644:43b13e3670ad173e70ab844ca8d895d1a1510669"
        },
        {
          "path": "test/business-process-model.json",
          "before": "100644:d37fab156dd9b17c3cc716abbf8c7067f8835068",
          "after": "100644:a41688bc88ce6a6e681af27168dfac5a404525d6"
        },
        {
          "path": "test/index.html",
          "before": "100644:f3ea72e5a4bea5a81e3e42ebfd0eb40a9785cb70",
          "after": "100644:138e1c8333bdc1bfc0dd45b1a8aa8f4837cb619a"
        },
        {
          "path": "test/late-bid-staging-3ff2c9ab03f5.js",
          "before": "100644:447b037d674dc38b2d2608a95a4e014501322ecf",
          "after": "100644:2c0392a164e03d2b24905979911c0bbf60664fd0"
        },
        {
          "path": "test/late-bid-staging.js",
          "before": "100644:447b037d674dc38b2d2608a95a4e014501322ecf",
          "after": "100644:2c0392a164e03d2b24905979911c0bbf60664fd0"
        },
        {
          "path": "test/lw-pending-tasks-all-roles-20261109.js",
          "before": "100644:00a87e924c73f29845e2732654c6085dfc48b3b9",
          "after": "100644:2a57f05a845c48f1196d03f11a7c3acf37c5f14a"
        },
        {
          "path": "test/lw-ved-shared-chat-20261109.js",
          "before": "100644:81451ff9ec5e9cf8229041d946145461134d41c0",
          "after": "100644:0e6d928d13e2e3fd34b5ee80ea972d0963f20c06"
        },
        {
          "path": "test/offer-scoring.mjs",
          "before": "100644:df574713c6bb1f707c3e0ff68ddcac2d89b3d8eb",
          "after": "100644:24a00edf4c2b7bc5568191850e12185aa49ab05f"
        },
        {
          "path": "test/owner-command-center-20261108.js",
          "before": "100644:0f6515776fa4eecce3ebd5e618e9bbefce867784",
          "after": "100644:321bb51536a08099e1f10108026fb23f477fb7d7"
        },
        {
          "path": "test/owner-registers-20261111.js",
          "before": "100644:9cf752d962d726d854cafd23c7de3d46f90ebb55",
          "after": "100644:6d47df256ecdaa124894759306877ecf8d4385f4"
        },
        {
          "path": "test/portal-feedback-center-20261107.js",
          "before": "100644:e5751addf04a4f2d56b48524362c5f98fa42bf3c",
          "after": "100644:430e4bd692ed17a74947537d1eb1a973bc50c2bf"
        },
        {
          "path": "test/portal-release-status-20261117.js",
          "before": "100644:3b770509a95851023e2a4bbd81dd2f5c1da636a7",
          "after": "100644:97138a0522be2d63801da8cdfb69d79b9b7dc192"
        },
        {
          "path": "test/process-history/20261110-logic-1/process-map.html",
          "before": "100644:12e040a5042b639518b2a509bb87d5c0dd8eb88e",
          "after": "100644:7f9dd3e266076fc812730291b4df368c3339b885"
        },
        {
          "path": "test/process-history/20261110-logic-2/process-map.html",
          "before": "100644:8d2b8b55b3caad289d3b01fba5c6ef00263bb6d8",
          "after": "100644:b1ff22ea2059126eddcb4e0ab18be65653e5440d"
        },
        {
          "path": "test/process-history/20261110-logic-3/process-map.html",
          "before": "100644:6e5adb32bde5903bff37db09ba802cf591ad4b48",
          "after": "100644:77a6db0d3c7146be266ed21a54e928ce7472eaf5"
        },
        {
          "path": "test/process-history/20261110-logic-4/process-map.html",
          "before": "100644:c96e0267e0498c44e2ddca7e9bbd1315eda1e81c",
          "after": "100644:18e22c03fd32e255cb62e66b20f85bbbef650777"
        },
        {
          "path": "test/process-history/20261111-logic-5/process-map.html",
          "before": "100644:7f3ba341d3740f7b1a6ba199b7298eb9e9e40d98",
          "after": "100644:4a3e31a6a02cc024c5f2392091b58ccc4a060e84"
        },
        {
          "path": "test/process-history/20261111-logic-6/process-map.html",
          "before": "100644:4ba019f8cb8dd3262ad06513bcec23ed32609ee0",
          "after": "100644:dd8b3ceaa6ade97efbc84ec4703209b986d0918d"
        },
        {
          "path": "test/process-history/20261111-logic-7/process-map.html",
          "before": "100644:7fdf5eef3d1b189adbeb970cd2a3d629b92a4a1a",
          "after": "100644:847e740d666d4310c8f176e0bef58db4bfa25787"
        },
        {
          "path": "test/process-history/20261111-logic-8/process-map.html",
          "before": "100644:96f81cc4b034e566b137247ad5a29a9913250c09",
          "after": "100644:4ed96b527436b888449dcf2ef540f88f7977b1c8"
        },
        {
          "path": "test/process-history/20261112-logic-9/process-map.html",
          "before": "100644:bb3b0fdbd2e8c6f2ec4e0d1a805a77dbbe647114",
          "after": "100644:d99a48f107085b1769ab77a709588979080c7aec"
        },
        {
          "path": "test/process-history/20261113-logic-10/process-map.html",
          "before": "100644:52836984e7b329bf20264d28547fb268846fca35",
          "after": "100644:3795d2c2ecece17398c34f1ce3f7bfca660a6f76"
        },
        {
          "path": "test/process-history/20261113-logic-11/process-map.html",
          "before": "100644:9e1d8706abe0b71903286b9404bd65cb39cf2569",
          "after": "100644:5c920b2b6570dd0ea5bea9103a656bf12d3168cc"
        },
        {
          "path": "test/process-history/20261118-logic-12/process-map.html",
          "before": "100644:3236e7f1246ba8e555e6375e99f087ab58400578",
          "after": "100644:9723a5ab37a23d3a1068066ea6988c7233a7e986"
        },
        {
          "path": "test/process-history/20261125-logic-13/process-map.html",
          "before": "100644:096a2630c27b0ebbf57eb36086057d7c7ca5bd84",
          "after": "100644:0ab314696b643b8b69766462cefdb192a1358bb2"
        },
        {
          "path": "test/process-history/20261128-logic-14/process-map.html",
          "before": "100644:22f2e4e1162511fe81df250859902642c5fc312a",
          "after": "100644:ecafbab3c38850f7ad13a431bde3ee03c58992c8"
        },
        {
          "path": "test/process-history/20261130-logic-15/process-map.html",
          "before": "100644:1179c2f62a7f2e4f5bba1fe9eff5d8103d5cd728",
          "after": "100644:48a7756df16d335d244358590ced8e7245a57471"
        },
        {
          "path": "test/process-history/20261201-logic-16/process-map.html",
          "before": "100644:b394c06f4fe2a6fd669cd12c02001299f8dbcb4d",
          "after": "100644:1e44e1478e2969929e6fa8da73cea1c79b85c9b0"
        },
        {
          "path": "test/process-history/20261201-logic-17/process-map.html",
          "before": "100644:49d62ad9dfa4db994e6456f68e6657a3402d0dbe",
          "after": "100644:2eb6083c1e20b4a99e29ad00907a27d1a04fab5f"
        },
        {
          "path": "test/process-history/20261201-logic-18/process-map.html",
          "before": "100644:ab78f567380ecde7f4999c304b8e3fa92ce76392",
          "after": "100644:b545854dcc8c7a4ea116c0ff89b559ee29e11107"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/business-process-current.drawio",
          "before": null,
          "after": "100644:818505c0ff9b0b794c04ee890cd86989ce10fc94"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/business-process-current.svg",
          "before": null,
          "after": "100644:65f4103dd50819e3f5733fea29fb9c6c069d92ea"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/business-process-model.json",
          "before": null,
          "after": "100644:d37fab156dd9b17c3cc716abbf8c7067f8835068"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/process-map.html",
          "before": null,
          "after": "100644:5071a497acd0c410a4c39131ed9ae4410c6ce4b5"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/P01.svg",
          "before": null,
          "after": "100644:3c00cd5da9a70cd890b882f73e2ca15d20e4d515"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/P02.svg",
          "before": null,
          "after": "100644:810651982ab159cd0542f86279422dd7af2836d7"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/P03.svg",
          "before": null,
          "after": "100644:9901ac632d173fb826959ec8d183a641c4d3b2d8"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/P04.svg",
          "before": null,
          "after": "100644:a9d00a8b482d2ee31f5b01858fd9ad492af3bb19"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/P05.svg",
          "before": null,
          "after": "100644:bbbc361a50774e617266b555d878ddca8b0e051d"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/P06.svg",
          "before": null,
          "after": "100644:fbf519fc0ac749f42e8adc22a0154b101b2815be"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/P07.svg",
          "before": null,
          "after": "100644:bcb32593953a0466ef79ece713ddce172cdd00e6"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/P08.svg",
          "before": null,
          "after": "100644:19c2f69ed6a65100e80dc457eace4b72e82bb570"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/P09.svg",
          "before": null,
          "after": "100644:76461344d4a0e00c2d5321663bec13723532b806"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/P10.svg",
          "before": null,
          "after": "100644:f0970353bfc09c7288043f59c96bda3b7353ff52"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/all-details.svg",
          "before": null,
          "after": "100644:db1c9e20182399d2dd396f2340706112b6ebe956"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/cabinet-carrier.svg",
          "before": null,
          "after": "100644:29f5170f8806ee433f5f45a37a42cdb727a9a397"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/cabinet-certification.svg",
          "before": null,
          "after": "100644:b65da61a5823c3574418a97298d51915dfbe5de8"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/cabinet-content.svg",
          "before": null,
          "after": "100644:a238c9067f69f2ee58272c544b6d9dfb60455237"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/cabinet-designer.svg",
          "before": null,
          "after": "100644:0e3fba381ee520cbcc9b190f18d160ea215560af"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/cabinet-logistic.svg",
          "before": null,
          "after": "100644:0d48241eadaf62379e0683054d87df79926bfa7b"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/cabinet-owner.svg",
          "before": null,
          "after": "100644:008d2b88f7dc2c2d104045c7d786d8ddd3b084c4"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/cabinet-purchasing.svg",
          "before": null,
          "after": "100644:bab89ca219ce2ffd122e3b37fedc9cd2f8c587f3"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/cabinet-supplier.svg",
          "before": null,
          "after": "100644:8ea4357760ecf92772c59f4408fd2d6c3c7a20a7"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/cabinet-system.svg",
          "before": null,
          "after": "100644:99e722bd98a19c4fc149ae60724699fcb0f275c5"
        },
        {
          "path": "test/process-history/20261206-logic-19-a04-sh88/processes/overview.mmd",
          "before": null,
          "after": "100644:8e6cae541503f6e249b70ae35680c4c04e2d6d25"
        },
        {
          "path": "test/process-map.html",
          "before": "100644:dac14b6c88f21b23ac3772662afc7257833aada4",
          "after": "100644:ad319cdd2ed07a6ae5c372df6dca5003acf30c90"
        },
        {
          "path": "test/processes/manifest.json",
          "before": "100644:61779c79d30f691c1fc38bea4ca2c8a04958f14c",
          "after": "100644:0be7c6f19d8dba3c93e00cd6e43e15136affcd17"
        },
        {
          "path": "test/site-status.json",
          "before": "100644:6c71731ad3ee66117a3ee34491bb702c639a1262",
          "after": "100644:7b3b03ca577cdbb1b53dc92e92efc90af692f638"
        },
        {
          "path": "tests/carrier-multirow-import.test.mjs",
          "before": "100644:32fc8b80f6a58b4e54b9f22c7127cc612d6bdd30",
          "after": "100644:bcc2d85dc6763992ca868b9d255540cb3113b74f"
        },
        {
          "path": "tests/coalesced-read-policy.test.mjs",
          "before": null,
          "after": "100644:1f57982fe19c36b45d8e1565e9c7cd9a1e0baa9a"
        },
        {
          "path": "tests/offer-scoring-r2-nov17.test.mjs",
          "before": "100644:aad3a3d55ba9056778d11497a454ebe10ca04fe1",
          "after": "100644:6e0eecae1edbd8e6f635c4289a61c8136fe7bfb1"
        },
        {
          "path": "tests/owner-register-manual-refresh.test.mjs",
          "before": null,
          "after": "100644:d1d67f7a00fee496af62489de4e14724c77f9119"
        },
        {
          "path": "tests/sh86-carrier-workbook.test.mjs",
          "before": "100644:b1afcce883525653f06bcd1c266dab68d9b7ec7d",
          "after": "100644:542620571c2744469ec0d6ddf376f7635dc39a8a"
        },
        {
          "path": "tests/stage12-contained-carrier-startup.test.mjs",
          "before": null,
          "after": "100644:4553428ad777a63b754d6a9e33c8d3269b2ded07"
        },
        {
          "path": "tests/stage12-contained-manual-refresh.test.mjs",
          "before": null,
          "after": "100644:e4fa8a4f5a05cda9af9afba75e7e9a41d92d77bd"
        },
        {
          "path": "tests/stage12-contained-process-map-security.test.mjs",
          "before": null,
          "after": "100644:d0133e67edcf9ad2d151722b48a8c51b93de302f"
        },
        {
          "path": "tests/stage12-contained-required-jobs.test.mjs",
          "before": null,
          "after": "100644:d931c41deef834800b77eba6ace258aca340ced4"
        },
        {
          "path": "tests/test-sh59-handoff-security.py",
          "before": null,
          "after": "100644:def8a05ebfd1f33d5f09ca29e2072c8d348eb230"
        },
        {
          "path": "tests/transport-list-compact-client.test.mjs",
          "before": null,
          "after": "100644:e4d71f1f4fe4ab3d34e93f9d27f1b5e2a29b25a5"
        },
        {
          "path": "tests/ved-chat-list-reuse.test.mjs",
          "before": null,
          "after": "100644:6aec5db541267c280a1a3c1693559c63391f3141"
        }
      ]
    }
  ],
  "expectedCandidateTree": "754efe27bb39068971863df4363126678449ebc2"
}
```

## Frontend candidate for independent source review, 29 December 2026

The proposed Frontend commit is `3a2f777b542025fbebb56b153227578c336672aa` with tree
`fe11defe6e7983e3747919d39491e000ede09c35`. Its sole parent is
`d72a1fc828068b02ffc4f900c50a2cc4fad2d862`, the Frontend commit served by SH-01.30.91 v.
The integration commit retains this candidate as an ancestor of the review branch.

The proposal preserves the exact tree of isolated contrast candidate
`bf27f883c64f3594d1f1ce7545e181a0116e80a1`. Independent readback matched the current
Manual Staging page, its three manual scripts and eight versioned dependencies
against that tree. These files remain under `test/`. The contrast delta from
`0f84cf0181ec2cd767b76a5ae111a96a959a662f` is scoped to Staging assets, their tests
and the contrast documentation.

The protected Staging and 37-scenario evidence below belongs to the historical
isolated #467 pair. Prepare the new exact-pair passport for independent approval.
Full source review, production promotion and the mandatory checks must be verified
on the resulting pair before publication.
[Protected Staging attestation](https://github.com/hakaru4i-afk/freight-quotes-web/actions/runs/52392220676)
· [Historical isolated E2E](https://github.com/hakaru4i-afk/freight-quotes-web/actions/runs/52513608247)

## Earlier candidate based on the published SH92 Frontend

The earlier candidate is `df37acc9dc9b9142f94143f4f7e988051cf1145d` with tree
`72b332db7ebdcf4703e0ebd58884289ee6bdb331`. Its sole parent is the Frontend commit
served by SH92, `fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a`.
[Candidate source diff](https://github.com/hakaru4i-afk/freight-quotes-web/compare/fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a...df37acc9dc9b9142f94143f4f7e988051cf1145d)

The delta keeps SH92's on-demand refresh behavior and removes the remaining
periodic requests from the Staging sidecars and Manual access monitor. It carries
the reviewed scoring logic and Owner classification flow. Manual Staging retains
the deadline-only handoff where its canonical API supports that contract.

Local validation passed 22 focused tests, including access denial and session
revocation. The protected packager's offline Manual source check passed against
the complete candidate Pages inventory. The integration branch retains the exact
candidate and adds this provenance entry to the development tree. The candidate
still requires independent source selection and acceptance as a new pair.

## Earlier SH92-based candidate with foreground late-bid actions

Commit `cbf3fb61fac25519268758dd1fbf15f766a181f5`, tree
`a0328de808151f14b494b0e9fed72208abc3c6ec`, supersedes the earlier SH92 candidate.
Its sole parent is the published SH92 Frontend commit
`fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a`.
[Candidate source diff](https://github.com/hakaru4i-afk/freight-quotes-web/compare/fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a...cbf3fb61fac25519268758dd1fbf15f766a181f5)

The candidate keeps periodic requests removed and repairs the manual Start,
Cancel and Owner Resolve controls for late bids. A successful write replaces a
pending read with one bounded readback. The rendered controls require the same
order and user context as the loaded data. Incomplete acknowledgments and failed
readback require a successful manual refresh before another write.

Twenty-four focused tests exercised the three page entrypoints locally with a
simulated API. All five Staging asset contract tests passed. The protected
packager checked the offline Manual source layout across 903 Pages assets.
Independent selection of the exact Frontend and Backend and protected Staging
acceptance are pending.

## Current SH92-based candidate for independent review

Frontend `a6aa829457c94f95654775dc3378a26b22757b9e`, tree
`a9499274de6661b6038757b4eff7911a9592cbac`, supersedes the earlier candidate
`cbf3fb61fac25519268758dd1fbf15f766a181f5`. Its sole parent is the published SH92
Frontend `fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a`. The proposed Backend is
`c7115d838505feae0421122c97033a9e29df4764`.
[Candidate source diff](https://github.com/hakaru4i-afk/freight-quotes-web/compare/fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a...a6aa829457c94f95654775dc3378a26b22757b9e)

Staging checks the release version after an explicit user action. A late-bid
acknowledgment is read back even if the form is temporarily detached. The same
view can reuse its verified state after replacement. An unconfirmed write
requires an explicit refresh before the next write. The local suite passed 45
checks. The Manual source layout passed across 903 packaged source assets.

The proposed promotion check runs after the independent source contract and
builder inventory checks. It binds the SH92 Production manifest, the exact
candidate pair and the reviewed source blobs. It verifies the changed root and
Staging cache keys, the Manual references, the Staging alias and the unchanged
Production bytes for the three environment-specific sidecars. The offline
replay accounted for six foreground differences and two Manual findings through
its existing checker. Twelve boundary checks and 88 existing release checks
passed. The real Staging attestation, package readback and production transition
still require their respective evidence.
