import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readFiles} from '../scripts/release/locked-pages-assets.mjs';
import {auditPromotion,tree} from '../scripts/release/production-promotion-audit.mjs';
import {p0Frontend,p0Backend,p0Baseline,promoteP0Root,reviewP0Source} from '../scripts/release/p0-carrier-promotion.mjs';
function verifyPromotion(source){
 const lock={frontendSha:p0Frontend,backendSha:p0Backend};
 const baseline={businessVersion:'SH-01.30.87 v',frontendSourceCommit:p0Baseline,backendSourceCommit:p0Backend};
 assert.equal(execFileSync('git',['-C',source,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),p0Frontend);
 const original=auditPromotion(tree(source,p0Baseline),tree(source,p0Frontend));
 assert.equal(original.status,'FAIL');
 const report=reviewP0Source(source,lock,baseline,original);
 assert.equal(report.status,'PASS_EXACT_P0_PACKAGE_CONTRACT');
 const files=readFiles(source),output=promoteP0Root(files,lock,baseline);
 for(const [name,bytes] of files)if(name.startsWith('test/'))assert.ok(output.get(name).equals(bytes),'STAGING_BYTES_CHANGED');
 for(const [name,bytes] of files)if(!['index.html','business-process-model.json','process-map.html'].includes(name))assert.ok(output.get(name).equals(bytes),'UNEXPECTED_ROOT_CHANGE');
 const rootModel=JSON.parse(output.get('business-process-model.json'));
 const rootManifest=JSON.parse(output.get('processes/manifest.json'));
 assert.deepEqual(rootManifest.modelSnapshot,rootModel);
 assert.ok(output.get('process-map.html').toString().includes(rootManifest.modelSha256.slice(0,16)));
 assert.ok(rootManifest.files.every(name=>output.has(name)));
 const prior=JSON.parse(files.get('business-process-model.json'));
 delete rootModel.p0CarrierRecovery;assert.deepEqual(rootModel,prior);
 assert.throws(()=>promoteP0Root(files,lock,{...baseline,businessVersion:'SH-01.30.88 v'}));
 assert.throws(()=>promoteP0Root(files,{...lock,frontendSha:p0Baseline},baseline));
 for(const name of ['app.js','test/app.js','index.html','test/index.html','business-process-model.json','test/business-process-model.json','test/processes/manifest.json']){
  const tampered=new Map(files);tampered.set(name,Buffer.concat([files.get(name),Buffer.from(' ')]));
  assert.throws(()=>promoteP0Root(tampered,lock,baseline));
 }
 assert.throws(()=>reviewP0Source(source,lock,baseline,{...original,failures:[...original.failures,{path:'test/other.js',reason:'STALE_PRODUCTION_RUNTIME'}]}));
 assert.equal(auditPromotion(tree(source,p0Baseline),tree(source,p0Frontend)).status,'FAIL','GENERAL_GUARD_MUST_REMAIN_FAIL_CLOSED');
 console.log(JSON.stringify(report,null,2));
 console.log('P0_PROMOTION_ROOT_PACKAGE_AND_NEGATIVE_TESTS_PASS');
}

const provided=process.argv[2]||(existsSync('candidate-web')?'candidate-web':null);
if(provided){
 verifyPromotion(provided);
}else{
 // The Owner source suite doesn't prepare the historical checkout used by
 // the dedicated release workflows. Use the same immutable fixture there.
 const temp=mkdtempSync(join(tmpdir(),'freight-p0-promotion-'));
 const source=join(temp,'candidate-web');
 let added=false;
 try{
  execFileSync('git',['worktree','add','--detach',source,p0Frontend],{stdio:'pipe'});
  added=true;
  verifyPromotion(source);
 }finally{
  try{if(added)execFileSync('git',['worktree','remove','--force',source],{stdio:'pipe'});}
  finally{rmSync(temp,{recursive:true,force:true});}
 }
}
