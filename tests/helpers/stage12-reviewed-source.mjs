// Exact future root fixture for PR513, not release authorization.
 // The live production manifest and historical byte guards remain untouched.
 // Only this complete candidate source identity receives candidate assertions;
 // arbitrary root edits retain the original frozen assertions (or fail closed).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
export const reviewedSource=Object.freeze({
  "app.js": "44fe527051312eb5c87ab94db930632dd95d321d",
  "index.html": "13b486b2f1d0190455b0efe580298dc3516dbeee",
  "late-bid-staging-3ff2c9ab03f5.js": "1ed429f1b474bd05ba479a4dd07e93d78d33f447",
  "lw-pending-tasks-all-roles-20261109.js": "240f7c57d0f19d0efa021814cd5059a6a0fa14eb",
  "lw-ved-shared-chat-20261109.js": "be5659894358f415c0476b3079fda9cf0f9c6715",
  "offer-scoring.mjs": "24a00edf4c2b7bc5568191850e12185aa49ab05f",
  "owner-command-center-20261108.js": "57e8fee662e4e13e5a22fe19c2a593cbc3b979bf",
  "owner-registers-20261111.js": "6d47df256ecdaa124894759306877ecf8d4385f4",
  "portal-feedback-center-20261107.js": "f48358440c610f30cd3e5bcd2cc08ca80e5a2cfd",
  "portal-release-status-20261117.js": "311ebb1978e48990196843d37f48ba5947813d26",
  "test/index.html": "9d5e335e737e65abf8dbbe13063a78f5f6e22986",
  "test/lw-ved-shared-chat-20261109.js": "0e6d928d13e2e3fd34b5ee80ea972d0963f20c06",
  "test/offer-scoring.mjs": "24a00edf4c2b7bc5568191850e12185aa49ab05f",
  "test/owner-registers-20261111.js": "6d47df256ecdaa124894759306877ecf8d4385f4",
  "lw2-staging-20261107.js": "5ea8b5fb0cb9b60cd80c7601fbf7e817bc552e34",
  "test/lw2-staging-20261107.js": "5ea8b5fb0cb9b60cd80c7601fbf7e817bc552e34",
  "production-release-manifest.json": "762eff6a7723560a7f97e5466170c311e82194e3",
  "release/owner-portal-feedback-center-20261122.js": "db5b5223b9c0fa0cb116b4cd2b7d76fd8de3d3d0",
  "release/candidates/lw-carrier-winner-only-home-sh71.js": "255f5868e2caef7424e08a7118c53f82797cc413",
  "release/candidates/offer-scoring-clear-status-sh70.mjs": "cb906da865809115335f02acdb63c65f75f63ecb",
  "release/candidates/issue173-deadline-20261123.js": "cb42d680c3ba6746d9aef32daa4287e62ffe0253",
  "test/app.js": "ce93f0320253718c4ff18aaf67d827a8daa9a91e",
  "test/build-info.json": "508e3f9ee72e8cafd2ef0eed6e9812aed3890c8a",
  "test/site-status.json": "1de6c6c483019a3247637d1ca2de3abaed9987b2"
});
const blob=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
export function isStage12ReviewedSource(read=path=>readFileSync(path)){
 const app=blob(read('app.js'));
 if(app!==reviewedSource['app.js'])return false;
 for(const [path,expected] of Object.entries(reviewedSource)){
  assert.equal(blob(read(path)),expected,'UNREVIEWED_STAGE12_SOURCE:'+path);
 }
 return true;
}
export function removeExactLine(source,line){
 assert.equal(source.split(line).length,2,'REVIEWED_REMOVAL_NOT_UNIQUE');
 return source.replace(line,'');
}
