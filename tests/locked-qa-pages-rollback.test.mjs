import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {captureQaPages,packageQaRecovery,verifyQaRecoveredPages} from '../scripts/release/locked-qa-pages-rollback.mjs';
import {sealRollback,openRollback} from '../scripts/release/locked-qa-rollback.mjs';
import {qaFunction,qaProject,qaRun,digest} from '../scripts/release/locked-release.mjs';
const id='0d4cedaf-3bcd-487b-b820-7b6a0b8d5a82';
const version=78;
const previous={id,version,ezbr_sha256:'a'.repeat(64)};
const pair={schemaVersion:1,environment:'staging',productionAuthorized:false,
 frontendSha:'b'.repeat(40),backendSha:'c'.repeat(40),apiProject:qaProject,apiFunction:qaFunction,
 apiVersion:version,apiDeploymentId:[qaProject,id,version].join('_'),apiBundleSha256:previous.ezbr_sha256,
 assets:{'index.html':digest('old html')}};
const name='test/active-runtime-pair.json';
const qa=new Map([['test/index.html',Buffer.from('old html')]]);
const root=new Map(['index.html','app.js','style.css','build-info.json','site-status.json'].map(n=>[n,Buffer.from(n)]));
const marker='production-release-manifest.json';
root.set(marker,Buffer.from(JSON.stringify({environment:'production',publicationState:'PUBLISHED',
 assets:Object.fromEntries([...root].map(([n,b])=>[n,digest(b)]))})));
const initial=new Map([...root,...qa,[name,Buffer.from(JSON.stringify(pair))]]);
const snapshot={previous,health:{backendSha:pair.backendSha}};
const collect=async()=>qa;
const read=async n=>initial.get(n);

test('rejects a stale Pages receipt before preparing a staging mutation',async()=>{
 await assert.rejects(captureQaPages({...snapshot,previous:{...previous,version:81}},{read,collect}),
  /QA_ROLLBACK_BASELINE_PAIR_DRIFT/);
});
test('recovery resumes from the original authenticated attempt and repackages the prior Pages with restored API identity',async t=>{
 const temp=mkdtempSync(join(tmpdir(),'qa-recovery-test-'));
 t.after(()=>rmSync(temp,{recursive:true,force:true}));
 const pages=await captureQaPages(snapshot,{read,collect});
 const original={runId:'12',attempt:'1'},rerun={runId:'15',attempt:'2'},token='testing-credential';
 const archive=sealRollback({...snapshot,pages},original,token);
 assert.throws(()=>openRollback(archive,rerun,token));
 const resumed=openRollback(archive,original,token);
 const out=join(temp,'pages');
 const proof=await packageQaRecovery(resumed.pages,{...previous,version:83},out,{read,collect});
 assert.equal(readFileSync(join(out,'test/index.html'),'utf8'),'old html');
 assert.equal(readFileSync(join(out,marker),'utf8'),root.get(marker).toString());
 const recovered=async n=>readFileSync(join(out,n));
 const health=async()=>({ok:true,projectRef:qaProject,qaRun,environment:'staging',
  backendSha:pair.backendSha,deploymentId:[qaProject,id,83].join('_')});
 await verifyQaRecoveredPages(proof,recovered,health);
 await assert.rejects(verifyQaRecoveredPages(proof,recovered,async()=>({...await health(),deploymentId:pair.apiDeploymentId})),
  /QA_ROLLBACK_SERVED_API_MISMATCH/);
});
test('production root drift blocks recovery before packaging',async()=>{
 const pages=await captureQaPages(snapshot,{read,collect});
 pages.root.files['index.html']='d'.repeat(64);
 await assert.rejects(packageQaRecovery(pages,previous,'unused',{read,collect}),/QA_RECOVERY_PRODUCTION_ROOT_CHANGED/);
});
test('recovery job accepts the original artifact explicitly and republishes only after API recovery',()=>{
 const yml=readFileSync('.github/workflows/locked-qa-staging.yml','utf8');
 assert.match(yml,/name: locked-staging-api-rollback-attempt-\$\{\{ inputs.recovery_attempt \}\}\s+run-id: \$\{\{ inputs.recovery_run \}\}/);
 const rollback=yml.match(/^  rollback-pages:\n([\s\S]*)/m)?.[1]||'';
 assert.match(rollback,/^    needs: \[mac-prehost-admission, rollback-api\]$/m);
 assert.match(rollback,/^    if: always\(\) && needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != '' && needs\.rollback-api\.result == 'success'$/m);
 assert.match(rollback,/verify-rollback-root[\s\S]*actions\/deploy-pages[\s\S]*verify-rollback-pages/);
});
