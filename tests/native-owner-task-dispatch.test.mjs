import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {isNativeOwnerSource} from '../scripts/release/native-owner-dispatch.mjs';
import {spawnSync} from 'node:child_process';
import {verifyNativeDispatchJob,requireNativeDispatchJob} from '../scripts/release/verify-native-owner-task-dispatch.mjs';
const base='a'.repeat(40),head='b'.repeat(40),repo='hakaru4i-afk/freight-quotes-web';
const env={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:repo,GITHUB_REPOSITORY_ID:'1437417858',
 GITHUB_WORKFLOW_REF:repo+'/.github/workflows/owner-register-task-dispatch.yml@refs/heads/main',GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',
 GITHUB_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:base,GITHUB_RUN_ID:'123456789',
 GH_TOKEN:'synthetic-read-token',TASK_REGISTER:'developments',TASK_RECORD_ID:'GH-FE-99999',TASK_SOURCE:'github:freight-quotes-web:issue:923456',
 TASK_UUID:'11111111-1111-4111-8111-111111111111',TASK_FEEDBACK_ID:'22222222-2222-4222-8222-222222222222',TASK_BASE_SHA:base,TASK_DEADLINE:'2027-12-31',
 TASK_TITLE:'Test fixture only',TASK_DESCRIPTION:'Test fixture only'};
const issue={number:99999,id:923456,state:'open',user:{login:'hakaru4i-afk',id:349383214},
 repository_url:'https://api.github.com/repos/'+repo,html_url:'https://github.com/'+repo+'/issues/99999',title:'Test fixture only',body:'Test fixture only',updated_at:'2026-12-29T11:00:00Z'};
const branch={ref:'refs/heads/owner-task/'+env.TASK_UUID,object:{type:'commit',sha:head}};
function makeFetch({issueValue=issue,refValue=branch}={}){const calls=[];return {calls,fetcher:async(url,options)=>{
 assert.ok(url.startsWith('https://api.github.com/repos/'+repo+'/'));assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.headers.authorization,'Bearer '+env.GH_TOKEN);
 const path=url.split('/repos/'+repo+'/')[1];calls.push(path);
 if(path==='issues/99999')return Response.json(issueValue);
 if(path.startsWith('git/ref/'))return refValue?Response.json(refValue):Response.json({error:'not found'},{status:404});
 if(path.startsWith('compare/'))return Response.json({status:'ahead',behind_by:0,base_commit:{sha:base},merge_base_commit:{sha:base}});
 if(path.startsWith('issues?'))return Response.json([issue]);
 throw Error('Forbidden path '+path);
}};}
test('native existing dispatch workflow command performs only scoped GETs, output is no production or actual-adoption grant',async()=>{
 const {fetcher,calls}=makeFetch();const proof=await verifyNativeDispatchJob(env,fetcher);assert.equal(calls.length,6);assert.equal(proof.githubWrites,0);assert.equal(proof.workflowRunId,env.GITHUB_RUN_ID);assert.equal(proof.issueId,923456);assert.equal(proof.actualAdoptionVerified,false);assert.equal(proof.productionAuthorized,false);
 const exactJson=JSON.stringify({inputs:{base_sha:env.TASK_BASE_SHA,deadline:env.TASK_DEADLINE,dispatch_key:env.TASK_UUID,
  feedback_id:env.TASK_FEEDBACK_ID,record_id:env.TASK_RECORD_ID,register:env.TASK_REGISTER,source_key:env.TASK_SOURCE,
  task_description:env.TASK_DESCRIPTION,task_title:env.TASK_TITLE},ref:'main'});
 assert.equal(proof.dispatchRequestDigest,createHash('sha256').update(exactJson).digest('hex'));
 const changed=await verifyNativeDispatchJob({...env,TASK_DESCRIPTION:env.TASK_DESCRIPTION+' '},fetcher);
 assert.notEqual(changed.dispatchRequestDigest,proof.dispatchRequestDigest);
});
for(const key of ['GITHUB_REF_PROTECTED','GITHUB_ACTOR_ID','GITHUB_REPOSITORY_ID','GITHUB_WORKFLOW_REF','GITHUB_TRIGGERING_ACTOR','GITHUB_RUN_ATTEMPT'])test('untrusted '+key+' rejected before GET',async()=>{
 let calls=0;await assert.rejects(verifyNativeDispatchJob({...env,[key]:'wrong'},async()=>{calls++;throw Error('network called')}),/UNTRUSTED_CONTEXT/);assert.equal(calls,0);
});
test('closed issue cannot be reopened; missing branch cannot be created',async()=>{
 const a=makeFetch({issueValue:{...issue,state:'closed'}});await assert.rejects(verifyNativeDispatchJob(env,a.fetcher),/ISSUE_NOT_ELIGIBLE/);assert.equal(a.calls.length,1);
 const b=makeFetch({refValue:null});await assert.rejects(verifyNativeDispatchJob(env,b.fetcher),/EXISTING_BRANCH_REQUIRED/);assert.equal(b.calls.length,2);
});
const workflow=(file)=>readFileSync(new URL('../.github/workflows/'+file,import.meta.url),'utf8');
function job(w,name){
 const value=w.split('\n  '+name+':')[1];assert.ok(value,`missing job ${name}`);
 return value.split(/\n  [a-z][a-z0-9-]*:\n/)[0];
}
const registerWorkflow=workflow('owner-register-task-dispatch.yml');
const codexWorkflow=workflow('owner-register-codex-exec.yml');
const classifierName='classify-owner-source';
function classifier(w){
 const block=job(w,classifierName);
 assert.match(block,/permissions: \{\}/);assert.match(block,/runs-on: ubuntu-latest/);
 assert.match(block,/name: Classify canonical Owner source/);assert.match(block,/kind: \$\{\{ steps\.classify\.outputs\.kind \}\}/);
 assert.doesNotMatch(block,/GH_TOKEN|secrets\.|github\.token|uses:|curl |gh |contents: write|issues: write/);
 return block.match(/\n        run: \|\n([\s\S]*)$/)[1].replace(/^ {10}/gm,'');
}
function runtime(w){return w.match(/python3 - <<'PYGUARD'\n([\s\S]*?)\n          PYGUARD/)[1].replace(/^ {10}/gm,'');}
function runClassifier(w,tuple,fixture={}){
 const [source,record,reg]=tuple;const dir=mkdtempSync(join(tmpdir(),'owner-classifier-test-'));const output=join(dir,'output');writeFileSync(output,'');
 try{
  const result=spawnSync('bash',['-c',classifier(w)],{env:{...process.env,TASK_SOURCE:source,TASK_RECORD_ID:record,TASK_REGISTER:reg,
   FIXTURE_TITLE:'Owner dispatch QA probe',FIXTURE_DESCRIPTION:'Verify the isolated dispatch receiver',
   FIXTURE_BASE_SHA:'a'.repeat(40),GITHUB_SHA:'a'.repeat(40),FIXTURE_QA_BROKER_WINDOW:'',...fixture,
   GITHUB_OUTPUT:output,PYTHONOPTIMIZE:'1'},encoding:'utf8'});
  return {status:result.status,stderr:result.stderr,output:readFileSync(output,'utf8')};
 }finally{rmSync(dir,{recursive:true,force:true});}
}
function runRuntime(w,tuple){
 const [source,record,reg]=tuple;return spawnSync('python3',['-c',runtime(w)],{env:{...process.env,TASK_SOURCE:source,TASK_RECORD_ID:record,TASK_REGISTER:reg,PYTHONOPTIMIZE:'1'},encoding:'utf8'});
}
const synthetic=[
 ['record:synthetic:work','DEV-999','developments'],
 ['github:freight-quotes-web:50','ISSUE-web-50','remarks'],
 ['github:freight-quotes:12','CPU-99-PERFORMANCE','developments'],
 ['github:freight-quotes-web:123','QA-20261114','updates'],
 ['github:freight-quotes-web:9007199254740991','MAP-GEOCODE-01','developments'],
 ['github:freight-quotes:93','SH-91','developments'],
];
const native=['github:freight-quotes-web:issue:923456','GH-FE-99999','developments'];
const fixture=['qa:owner-dispatch-receiver:v1','OWNER-DISPATCH-QA-PROBE','developments'];
test('native Owner 467 keeps the exact restored dispatch base on a successor workflow',()=>{
 const exact=['github:freight-quotes-web:issue:6864729242','GH-FE-467','developments'];
 const restored='2bcceae020f6d3fdf61dfeb4ee2559dc0b2c3dc0';
 const admitted=runClassifier(registerWorkflow,exact,{GITHUB_SHA:head,FIXTURE_BASE_SHA:restored});
 assert.equal(admitted.status,0,admitted.stderr);
 assert.equal(admitted.output,'kind=native\n');
 for(const [row,env] of [[exact,{GITHUB_SHA:head,FIXTURE_BASE_SHA:head}],[exact,{FIXTURE_BASE_SHA:''}],
  [[exact[0],native[1],exact[2]],{}],[[native[0],exact[1],exact[2]],{}]]){
  const denied=runClassifier(registerWorkflow,row,env);
  assert.notEqual(denied.status,0);
  assert.equal(denied.output,'');
  assert.match(denied.stderr,/OWNER_467_DISPATCH_BASE_UNVERIFIED/);
 }
 const unrelated=runClassifier(registerWorkflow,native,{FIXTURE_BASE_SHA:'b'.repeat(40)});
 assert.equal(unrelated.status,0,unrelated.stderr);
 assert.equal(unrelated.output,'kind=native\n');
});
const malformed=[
 ['github:freight-quotes-web:issue:923456','DEV-999','developments'],['Github:invalid','DEV-999','developments'],
 ['record:synthetic:work','GH-FE-999','developments'],['record:synthetic:work','gH-X','developments'],
 ['github :freight-quotes-web:50','ISSUE-web-50','remarks'],['github\uFEFF:freight-quotes-web:50','ISSUE-web-50','remarks'],
 [' github:freight-quotes-web:50','ISSUE-web-50','remarks'],['github:freight-quotes-web:50\n','ISSUE-web-50','remarks'],
 ['github:freight-quotes-web:00050','ISSUE-web-50','remarks'],['github:freight-quotes-web:0','ISSUE-web-50','remarks'],
 ['github:freight-quotes-web:9007199254740992','ISSUE-web-50','remarks'],['github:freight-quotes-web:50','GH-FE-50','remarks'],
 ['github:freight-quotes-web:issue:923456','GH-FE-99999','remarks'],['github:other:50','ISSUE-web-50','remarks'],
 ['record:synthetic:work','GH -X','developments'],['record:synthetic:work','DEV-999\n','developments'],
];
test('native-shaped source has a separate read-only existing workflow job, exact permissionless classifier gates both jobs, no workflow unprotected skip-success',()=>{
 const syntheticJob=job(registerWorkflow,'register-task'),nativeJob=job(registerWorkflow,'register-existing-native-task');
 assert.match(syntheticJob,/needs: classify-owner-source\n    if: .*github\.ref_protected.*needs\.classify-owner-source\.result == 'success' && needs\.classify-owner-source\.outputs\.kind == 'synthetic'/);
 assert.match(nativeJob,/needs: classify-owner-source\n    if: .*github\.ref_protected.*needs\.classify-owner-source\.result == 'success' && needs\.classify-owner-source\.outputs\.kind == 'native'/);
 assert.match(job(registerWorkflow,'reject-untrusted-ref'),/if: .*github\.ref_protected/);
 assert.match(job(registerWorkflow,classifierName),/if: .*github\.ref_protected/);classifier(registerWorkflow);
 assert.match(nativeJob,/permissions:\n      contents: read\n      issues: read/);
 assert.doesNotMatch(nativeJob,/contents: write|issues: write|gh issue create|gh api -X POST|git\/refs/);
 assert.match(nativeJob,/verify-native-owner-task-dispatch\.mjs/);
 assert.ok(syntheticJob.indexOf('PYGUARD')<syntheticJob.indexOf('gh api -X POST'));
});
test('manual existing Codex workflow rejects native-shaped inputs before privileged runner and again before GitHub handoff',()=>{
 const reject=job(codexWorkflow,'reject-untrusted-ref'),main=job(codexWorkflow,'codex');
 assert.match(reject,/permissions: \{\}/);assert.ok(reject.includes('exit 1'));
 assert.match(main,/needs: classify-owner-source\n    if: .*needs\.classify-owner-source\.result == 'success' && needs\.classify-owner-source\.outputs\.kind == 'synthetic'/);
 assert.match(main,/runs-on: \[self-hosted, macOS, ARM64, freight-mac-qa\]/);
 assert.ok(main.indexOf('PYGUARD')<main.indexOf('gh api --paginate'));
 classifier(codexWorkflow);
});
test('only an exact fixture with verified seed readback can call the pinned receiver',()=>{
 const wrapper=readFileSync(new URL('../.github/workflows/owner-receiver-fixture-probe.yml',import.meta.url),'utf8');
 const outer=job(registerWorkflow,'reject-untrusted-ref');
 const receiverJob=job(wrapper,'claim-isolated-receiver');
 const seedJob=job(wrapper,'prepare-isolated-receiver-fixture');
 assert.deepEqual([...registerWorkflow.matchAll(/^  (reject-untrusted-ref|classify-owner-source|register-task|register-existing-native-task):$/gm)].map(match=>match[1]),
  ['reject-untrusted-ref','classify-owner-source','register-task','register-existing-native-task']);
 assert.equal([...registerWorkflow.slice(registerWorkflow.indexOf('\njobs:')+1).matchAll(/^  [a-z][a-z0-9-]*:$/gm)].length,4);
 assert.match(outer,/name: reject-untrusted-ref\n    needs: classify-owner-source/);
 assert.match(outer,/!cancelled\(\).*github\.ref_protected.*github\.run_attempt == 1.*vars\.FREIGHT_QA_BROKER_WINDOW == ''/);
 assert.match(outer,/needs\.classify-owner-source\.result == 'success' && needs\.classify-owner-source\.outputs\.kind == 'receiver-qa-probe'/);
 assert.match(outer,/uses: hakaru4i-afk\/freight-quotes-web\/\.github\/workflows\/owner-receiver-fixture-probe\.yml@[a-f0-9]{40}$/m);
 assert.doesNotMatch(outer,/secrets: inherit|issues: write|contents: write|pull-requests: write/);
 assert.match(job(wrapper,'reject'),/permissions: \{\}[\s\S]*OWNER_DISPATCH_UNTRUSTED_REF[\s\S]*exit 1/);
 assert.match(receiverJob,/github\.ref_protected.*github\.run_attempt == 1.*vars\.FREIGHT_QA_BROKER_WINDOW == ''/);
 assert.match(receiverJob,/needs\.prepare-isolated-receiver-fixture\.result == 'success'/);
 assert.match(seedJob,/environment:\n      name: isolated-qa/);
 assert.match(seedJob,/FQ_TASK25_DB_READ_TOKEN:/);
 assert.doesNotMatch(seedJob,/SUPABASE_ACCESS_TOKEN|contents: write|issues: write|pull-requests: write/);
 assert.ok(seedJob.indexOf('Prepare the exact one-shot synthetic fixture seed')<seedJob.indexOf('Upload the exact isolated QA connector handoff'));
 assert.ok(seedJob.indexOf('Upload the exact isolated QA connector handoff')<seedJob.indexOf('Wait for independently read back synthetic fixture seed'));
 assert.match(receiverJob,/permissions:\n      contents: read\n      id-token: write/);
 assert.doesNotMatch(receiverJob,/environment:|secrets:|issues: write|contents: write|pull-requests: write/);
 assert.match(receiverJob,/uses: hakaru4i-afk\/freight-quotes-web\/\.github\/workflows\/owner-dispatch-receiver-claim\.yml@[a-f0-9]{40}$/m);
 const allowed=runClassifier(registerWorkflow,fixture);
 assert.equal(allowed.status,0,allowed.stderr);
 assert.equal(allowed.output,'kind=receiver-qa-probe\n');
 for(const [w,row,override] of [
  [codexWorkflow,fixture],
  [registerWorkflow,[fixture[0],native[1],fixture[2]]],
  [registerWorkflow,[native[0],fixture[1],fixture[2]]],
  [registerWorkflow,[fixture[0],fixture[1],'updates']],
  [registerWorkflow,['qa:owner-dispatch-receiver:v2',fixture[1],fixture[2]]],
  [registerWorkflow,fixture,{FIXTURE_QA_BROKER_WINDOW:'open'}],
  [registerWorkflow,fixture,{FIXTURE_TITLE:'Wrong title'}],
  [registerWorkflow,fixture,{FIXTURE_BASE_SHA:'b'.repeat(40)}],
 ]){
  const denied=runClassifier(w,row,override);
  assert.notEqual(denied.status,0,row.join(' '));
  assert.equal(denied.output,'');
 }
 for(const w of [registerWorkflow,codexWorkflow])
  assert.match(runRuntime(w,fixture).stderr,/OWNER_RECEIVER_FIXTURE_EFFECT_DENIED/);
});
test('actual permissionless classifiers and both mutation runtime guards preserve canonical numeric aliases, reserve native/whitespace/malformed, fail even with Python optimization',()=>{
 for(const row of synthetic){
  assert.equal(isNativeOwnerSource({source_key:row[0],record_id:row[1]}),false,row.join(' '));
  for(const w of [registerWorkflow,codexWorkflow]){
   const check=runClassifier(w,row);assert.equal(check.status,0,check.stderr);assert.equal(check.output,'kind=synthetic\n');
   const mutation=runRuntime(w,row);assert.equal(mutation.status,0,mutation.stderr);
  }
 }
 assert.equal(isNativeOwnerSource({source_key:native[0],record_id:native[1]}),true);
 const readOnly=runClassifier(registerWorkflow,native);assert.equal(readOnly.status,0,readOnly.stderr);assert.equal(readOnly.output,'kind=native\n');
 const denied=runClassifier(codexWorkflow,native);assert.notEqual(denied.status,0);assert.equal(denied.output,'');assert.match(denied.stderr,/NATIVE_OWNER_ADOPTION_REQUIRED/);
 for(const w of [registerWorkflow,codexWorkflow]){
  for(const row of malformed){const result=runClassifier(w,row);assert.notEqual(result.status,0,row.join(' '));assert.equal(result.output,'',row.join(' '));}
  for(const row of [...malformed,native]){const result=runRuntime(w,row);assert.notEqual(result.status,0,row.join(' '));}
 }
});

test('Owner 467 native receiver keeps the historical ref and attests the current execution read-only',async()=>{
 const restored='2bcceae020f6d3fdf61dfeb4ee2559dc0b2c3dc0';
 const exact={...env,GITHUB_SHA:head,TASK_BASE_SHA:restored,TASK_RECORD_ID:'GH-FE-467',
  TASK_SOURCE:'github:freight-quotes-web:issue:6864729242',TASK_UUID:'17ae1c47-371f-409a-8fea-3b97b21f3a8b',
  TASK_DEADLINE:'2027-01-04'};
 const nativeIssue={...issue,id:6864729242,number:467,html_url:'https://github.com/'+repo+'/issues/467'};
 const nativeRef={ref:'refs/heads/owner-task/'+exact.TASK_UUID,object:{type:'commit',sha:restored}};
 const mock=ref=>async(url,options)=>{
  assert.equal(options.method,'GET');
  const path=new URL(url).pathname.split('/repos/'+repo+'/')[1];
  if(path==='issues/467')return Response.json(nativeIssue);
  if(path==='issues')return Response.json([nativeIssue]);
  if(path==='git/ref/heads/owner-task/'+exact.TASK_UUID)return Response.json(ref);
  if(path==='compare/'+restored+'...'+ref.object.sha)
   return Response.json({status:'ahead',behind_by:0,base_commit:{sha:restored},merge_base_commit:{sha:restored}});
  assert.fail('unexpected read '+path);
 };
 const proof=await verifyNativeDispatchJob(exact,mock(nativeRef));
 assert.equal(proof.baseSha,restored);
 assert.equal(proof.branchHead,restored);
 assert.equal(proof.workflowHead,head);
 assert.equal(proof.githubWrites,0);
 await assert.rejects(verifyNativeDispatchJob({...exact,TASK_BASE_SHA:head},()=>assert.fail('forbidden read')),/467_RECOVERY_SCOPE/);
 await assert.rejects(verifyNativeDispatchJob(exact,mock({...nativeRef,object:{...nativeRef.object,sha:head}})),/467_BRANCH_CHANGED/);
});
