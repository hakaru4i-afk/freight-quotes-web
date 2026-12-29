// A-04 final Pages gate: read-only reconstruction from the locked source,
// verified rollback snapshot and protected runtime receipts. Never accept the
// generated manifest as the expected asset inventory.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {lstatSync,readdirSync,readFileSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {auditPackage} from './a04-inventory.mjs';
import {requireReviewedBuilderInput,verifyBuilderInput,manifestIdentity} from './a04-release-contract.mjs';
import {tree} from './production-promotion-audit.mjs';
import {readFiles} from './locked-pages-assets.mjs';
import {verifyManualReleaseAssets} from './locked-qa-manual-staging.mjs';
import {isP0} from './p0-carrier-promotion.mjs';
import {isA04ProcessCarry,isA04InheritedProcessCarry,needsReviewedProcessCarry} from './a04-process-carry.mjs';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const manifestPath='production-release-manifest.json';
const stageReceipt='test/active-runtime-pair.json';
const normalGenerated=new Set(['app.js','index.html','portal-feedback-center-20261107.js','build-info.json','release-status.json','site-status.json']);
export function readPackage(root){
 assert.ok(lstatSync(root).isDirectory()&&!lstatSync(root).isSymbolicLink(),'A04_INVALID_PACKAGE_ROOT');
 const result=new Map();
 function walk(dir,prefix){
  for(const name of readdirSync(dir).sort()){
   const path=join(dir,name),key=prefix+name,s=lstatSync(path);
   if(s.isDirectory())walk(path,key+'/');
   else{assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1,'A04_UNSAFE_PACKAGE_ENTRY:'+key);result.set(key,readFileSync(path));}
  }
 }
 walk(root,'');return result;
}
const hashes=files=>new Map([...files].map(([p,b])=>[p,digest(b)]));
export function verifyPackageReference(source,expected,actual,{p0=false,a04=false,requireStageReceipt=true}={}){
 const mutable=new Set(normalGenerated),additions=[manifestPath];
 if(requireStageReceipt)additions.push(stageReceipt);
 if(p0||a04){for(const p of ['business-process-model.json','process-map.html'])mutable.add(p);additions.push('processes/manifest.json');}
 // An unreviewed output path cannot be legitimised by a second run of the builder.
 for(const p of additions)assert.ok(!source.has(p),'A04_GENERATED_PATH_ALREADY_IN_SOURCE:'+p);
 assert.deepEqual([...expected.keys()].sort(),[...source.keys(),...additions].sort(),'A04_UNREVIEWED_REFERENCE_INVENTORY');
 for(const [p,b] of source)if(!mutable.has(p))assert.ok(expected.get(p)?.equals(b),'A04_UNREVIEWED_REFERENCE_TRANSFORMATION:'+p);
 const receipt=JSON.parse(expected.get(manifestPath).toString('utf8'));
 assert.deepEqual(Object.keys(receipt.assets).sort(),[...expected.keys()].filter(p=>p!==manifestPath&&p!=='.nojekyll').sort(),'A04_REFERENCE_MANIFEST_INVENTORY');
 for(const [p,h] of Object.entries(receipt.assets))assert.equal(digest(expected.get(p)),h,'A04_REFERENCE_MANIFEST_DIGEST:'+p);
 const report=auditPackage(hashes(expected),hashes(actual));
 if(report.status!=='PASS_INVENTORY_ONLY')throw Object.assign(Error('A04_FINAL_PACKAGE_MISMATCH'),{report});
 return {status:'PASS_FINAL_PACKAGE',checked:report.checked,inventorySha256:digest(JSON.stringify([...hashes(expected)].sort(([a],[b])=>a.localeCompare(b))))};
}
export function frozenBuildTime(value,now=Date.now()){
 const date=new Date(value);assert.ok(typeof value==='string'&&Number.isFinite(date.getTime())&&date.toISOString()===value,'A04_INVALID_PACKAGE_TIME');
 assert.ok(now-date.getTime()>=0&&now-date.getTime()<=30*60*1000,'A04_PACKAGE_TIME_STALE');return date;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 try{
  const {readLock,readCurrentSite}=await import('./locked-release.mjs');
  const {bindPages,bindAttestedStagingReceipt,publicationRecord}=await import('./locked-release-pages.mjs');
  const {readReleaseNotes}=await import('./locked-release-notes.mjs');
  const [source,out,proofPath]=process.argv.slice(2),env=process.env;
  assert.ok(source&&out&&proofPath&&env.RELEASE_ROLLBACK_PATH&&env.RELEASE_STAGE_PROOF,'A04_PACKAGE_INPUT_REQUIRED');
  assert.notEqual(realpathSync(source),realpathSync(out),'A04_PACKAGE_MUST_BE_SEPARATE');
  const readJson=p=>JSON.parse(readFileSync(p,'utf8')),lock=readLock();
  const baseline=readJson(join(env.RELEASE_ROLLBACK_PATH,manifestPath));
  assert.equal(manifestIdentity(await readCurrentSite()),manifestIdentity(baseline),'A04_LIVE_BASELINE_CHANGED');
  const before=tree(source,baseline.frontendSourceCommit),after=tree(source,lock.frontendSha);
  requireReviewedBuilderInput({workflowRoot:process.cwd(),workflowSha:env.GITHUB_SHA,source,before,after,manifest:baseline,lock});
  const pristine=readFiles(source);verifyBuilderInput(after,pristine);
  const expected=new Map([...pristine].map(([p,b])=>[p,Buffer.from(b)]));
  const historyBytes=readFileSync(join(env.RELEASE_ROLLBACK_PATH,'site-status.json'));
  assert.equal(digest(historyBytes),baseline.assets['site-status.json'],'A04_HISTORY_SNAPSHOT_MISMATCH');
  const proof=readJson(proofPath),runtime=readJson(env.RELEASE_STAGE_PROOF);
  bindAttestedStagingReceipt(expected,lock,runtime,readFileSync(join(env.RELEASE_ROLLBACK_PATH,stageReceipt)));
  const publication=publicationRecord(proof,{runId:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,workflowSha:env.GITHUB_SHA},JSON.parse(env.RELEASE_EVIDENCE),JSON.parse(env.RELEASE_BACKUP));
  bindPages(expected,lock,proof,baseline,JSON.parse(historyBytes),publication,frozenBuildTime(env.RELEASE_PACKAGE_TIME),readReleaseNotes(),p=>readFileSync(join(env.RELEASE_ROLLBACK_PATH,p)),p=>execFileSync('git',['-C',source,'show',baseline.frontendSourceCommit+':'+p],{maxBuffer:32*1024*1024}));
  const actual=readPackage(out);
  verifyManualReleaseAssets(actual,runtime.manualStaging);
  const report=verifyPackageReference(pristine,expected,actual,{p0:isP0(lock),a04:isA04ProcessCarry(lock)||isA04InheritedProcessCarry(lock,baseline)||(!isP0(lock)&&needsReviewedProcessCarry(pristine,baseline))});
  console.log('A04_FINAL_PACKAGE_PASS',JSON.stringify({frontendSha:lock.frontendSha,backendSha:lock.backendSha,...report}));
 }catch(error){if(error.report)console.error(JSON.stringify(error.report));console.error(error.message);process.exitCode=1;}
}
