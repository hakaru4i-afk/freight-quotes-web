import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {decodeNativeSourceLog,readNativeJobLog,receiptPrefix,verifyCarriedProviderMetadata,carriedProvider,p001Lock} from '../scripts/release/mac-p001-registration-budget.mjs';
import {validateFrontendPlan} from '../scripts/release/locked-release.mjs';
const time='2027-01-01T22:00:00.1234567Z';
test('native no-storage source receipt is unique canonical and bounded',()=>{
 const receipt={kind:'owner467-mac-source',registrationTransport:'native-job-log',artifactAllocations:0,productionAuthorized:false};
 const bytes=Buffer.from(JSON.stringify(receipt)+'\n'),line=time+' '+receiptPrefix+bytes.toString('base64url');
 assert.deepEqual(decodeNativeSourceLog(line).receipt,receipt);
 assert.throws(()=>decodeNativeSourceLog(line+'\n'+line),/LOG_RECEIPT_UNIQUE/);
 assert.throws(()=>decodeNativeSourceLog('echo '+receiptPrefix),/LOG_RECEIPT_FORMAT/);
 assert.throws(()=>decodeNativeSourceLog('x'.repeat(256*1024+1)),/LOG_SIZE/);
});
test('job-log API binds exact authenticated route and never sends token to the signed redirect',async()=>{
 const calls=[];
 const fetcher=async(url,opt)=>{
  calls.push({url,opt});
  return calls.length===1?new Response(null,{status:302,headers:{location:'https://results.actions.githubusercontent.com/signed'}}):new Response('native-log',{status:200});
 };
 assert.equal(await readNativeJobLog(123,'mock-token',fetcher),'native-log');
 assert.match(calls[0].url,/\/actions\/jobs\/123\/logs$/);assert.equal(calls[0].opt.headers.Authorization,'Bearer mock-token');
 assert.equal(calls[1].opt.headers,undefined);
 await assert.rejects(readNativeJobLog(123,'mock-token',async()=>new Response(null,{status:302,headers:{location:'https://untrusted.example/log'}})),/LOG_REDIRECT/);
});
const providerRun={id:53158534147,workflow_id:432621338,path:'.github/workflows/actions-runtime-policy.yml',head_sha:carriedProvider.head,head_branch:'draft/owner-intake-existing-broker-v2',event:'pull_request',run_attempt:1,status:'completed',conclusion:'success',repository:{id:1437417858},head_repository:{id:1437417858},actor:{id:349383214},triggering_actor:{id:349383214}};
const providerJob={id:164615193540,run_id:53158534147,head_sha:carriedProvider.head,run_attempt:1,status:'completed',conclusion:'success',name:'Round-trip workflow and Pages artifacts',runner_id:1000043986,runner_name:'GitHub Actions 1000043986',runner_group_name:'GitHub Actions',started_at:'2027-01-01T15:35:53Z',completed_at:'2027-01-01T15:36:01Z',labels:['ubuntu-24.04'],steps:['Create isolated samples','Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f','Run actions/upload-pages-artifact@fc324d3547104276b827a68afc52ff2a11cc49c9','Download exact workflow receipt','Download exact Pages archive','Verify receipt and Pages archive bytes'].map(name=>({name,conclusion:'success'}))};
const providerLog=[time+' Hosted Compute Agent',time+' Image: ubuntu-24.04',time+' Workflow and Pages artifact bytes verified',''].join('\n');
test('prior genuine Linux provider result is carried distinctly from current Mac, not a new upload',()=>{
 const proof=verifyCarriedProviderMetadata(providerRun,providerJob,providerLog,carriedProvider.workflowBlob);
 assert.equal(proof.newProviderUpload,false);assert.equal(proof.currentMacRoundtripClaimed,false);
 assert.throws(()=>verifyCarriedProviderMetadata(providerRun,{...providerJob,runner_id:21},providerLog,carriedProvider.workflowBlob),/CARRIED_PROVIDER_METADATA/);
 assert.throws(()=>verifyCarriedProviderMetadata({...providerRun,conclusion:'failure'},providerJob,providerLog,carriedProvider.workflowBlob),/CARRIED_PROVIDER_METADATA/);
 assert.throws(()=>verifyCarriedProviderMetadata(providerRun,providerJob,providerLog,'0'.repeat(40)),/CARRIED_PROVIDER_METADATA/);
 assert.throws(()=>verifyCarriedProviderMetadata(providerRun,providerJob,providerLog.replace('Hosted Compute Agent','Mac'),carriedProvider.workflowBlob),/CARRIED_PROVIDER_LOG/);
 const bad=structuredClone(providerJob);bad.steps[1].conclusion='skipped';
 assert.throws(()=>verifyCarriedProviderMetadata(providerRun,bad,providerLog,carriedProvider.workflowBlob),/CARRIED_PROVIDER_METADATA/);
});
test('accepted exact P001 lock and source contract remain frontend-only and non-production-authorized',()=>{
 const lock=JSON.parse(readFileSync('release-lock.json'));assert.deepEqual(lock,p001Lock);
 const path='release/production-reviews/'+lock.frontendSha+'/'+lock.backendSha+'/';
 const review=JSON.parse(readFileSync(path+'contract.json'));
 const evidence=readFileSync(path+'evidence.md');
 assert.equal(createHash('sha256').update(evidence).digest('hex'),review.reviewEvidenceSha256);
 const plan=validateFrontendPlan(lock,review);
 assert.equal(plan.baseline.backendSha,lock.backendSha);
 assert.equal(plan.qa.version,99);
 assert.equal(plan.api.backendSha,lock.backendSha);
 assert.throws(()=>validateFrontendPlan({...lock,backendSha:'a'.repeat(40)},review),/FRONTEND_REVIEW_IDENTITY_INVALID/);
});
test('source-only native log route has no current GitHub artifact allocations and preserves other live paths',()=>{
 const read=f=>readFileSync('.github/workflows/'+f+'.yml','utf8');
 const release=read('owner-portal-release'),runtime=read('actions-runtime-policy'),inspector=read('inspect-qa-evidence');
 assert.doesNotMatch(inspector,/registration_budget|Upload exact registration/);
 assert.match(inspector,/Retain legacy source witness\n        if: steps\.exact-source\.outputs\.registration-source-only != 'true'/);
 assert.match(runtime,/Independently verify genuine earlier Linux provider capability/);
 assert.equal((runtime.match(/uses: actions\/upload-(?:pages-)?artifact/g)||[]).length,2);
 const noSource="needs.mac-prehost-admission.outputs.registration-source-admission == '' && needs.mac-prehost-admission.outputs.ordinary-source-only != 'true'";
 assert.match(runtime,/if\(process.env.ORDINARY_SOURCE_ONLY==='true'\)\{\s+assert.equal\(process.env.SOURCE_ADMISSION,''\);/);
 assert.match(runtime,/const proof=await verifyCarriedProvider\(\{token:process.env.GITHUB_TOKEN\}\)/);
 for(const pin of ['b7c566a772e6b6bfb58ed0dc250532a479d7789f','fc324d3547104276b827a68afc52ff2a11cc49c9']) { const pos=runtime.indexOf('@'+pin);assert.ok(pos>0);assert.ok(runtime.slice(pos,pos+250).includes("if: "+noSource)); }
 assert.match(release,/P001_REVIEWED_SOURCE_ONLY_REGISTRATION_NOT_INHERITED_LIVE_ACCEPTANCE/);
 assert.match(release,/P001_REGISTRATION_REPORT_DIGEST/);
 assert.doesNotMatch(release,/Download exact admitted registration source report/);
 assert.ok(release.includes('Retain the Production source review reports\n        if: always() && '+noSource));
 assert.match(release,/locked-release\.mjs publication-backup/);
 assert.match(release,/locked-release-api\.mjs publish/);
 for(const f of ['controlled-sh59-publish','issue47-staging-check','owner-three-registers-stage1','qa-publication-security'])
  assert.match(read(f),/runs-on: [^\n]*registration-source-admission != '' \|\| needs\.mac-prehost-admission\.outputs\.ordinary-source-only == 'true'[^\n]*self-hosted[^\n]*freight-mac-qa[^\n]*ubuntu/);
 const quick=read('pr-quick-checks');
 assert.match(quick,/if: runner.environment == 'github-hosted'\n        uses: actions\/cache/);
 assert.doesNotMatch(quick,/uses: actions\/upload-artifact/);
});
