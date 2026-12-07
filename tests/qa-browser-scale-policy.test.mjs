import test from 'node:test';
import assert from 'node:assert/strict';
import {browserScaleConcurrency} from './helpers/qa-browser-scale-policy.mjs';
import {runActors,cabinetParallelism} from './helpers/qa-parallel-actors.mjs';
const actors=['owner','carrierA','carrierB','ved','logistic','supplier','supplierB','designer','content','purchasing','certification'];
const event={inputs:{diagnostic_mode:'browser_scale',qa_request:'',source_run_id:'',second_run_id:''}};
const env={BROWSER_SCALE_ONLY:'true',GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',GITHUB_REPOSITORY:'hakaru4i-afk/freight-quotes-web',GITHUB_WORKFLOW_REF:'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main',GITHUB_ACTOR:'hakaru4i-afk',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',RUNNER_ENVIRONMENT:'github-hosted',QA_BROWSER_MATRIX:'true',QA_BROWSER_PUBLISHED:'true',QA_SESSIONS_FILE:'/tmp/freight-ci-qa/sessions.json',QA_LOCKED_FRONTEND_DIR:'candidate-web',QA_BROWSER_BACKEND_PROOF_FILE:'before.json'};
const scale=(n,extra={},ev=event,selected=actors,phase='cabinet-read')=>browserScaleConcurrency({...env,QA_BROWSER_MATRIX_EXPERIMENT:String(n),QA_BROWSER_EVIDENCE_DIR:'reports/browser-scale/'+n,...extra},phase,selected,()=>ev);
test('standard modes retain existing two-context maximum and default no diagnostic',()=>{
 assert.equal(browserScaleConcurrency({},'cabinet-read',actors),0);
 assert.equal(cabinetParallelism({QA_BROWSER_MATRIX:'true',QA_BROWSER_PUBLISHED:'true'},'cabinet-read',actors),2);
});
test('only explicit protected 1,2,4 diagnostic is permitted',()=>{for(const n of [1,2,4])assert.equal(scale(n),n);for(const n of [0,3,8])assert.throws(()=>scale(n));});
test('branch, actor, mode, self-hosted, mixed inputs and mutation flags fail closed',()=>{
 for(const patch of [{GITHUB_REF:'refs/heads/lab'},{GITHUB_ACTOR:'other'},{RUNNER_ENVIRONMENT:'self-hosted'},{BROWSER_SCALE_ONLY:'false'},{QA_BROWSER_CREATE:'true'},{QA_OWNER_REGISTERS:'true'},{QA_NOV14_PHASE:'finish'},{QA_BROWSER_EVIDENCE_DIR:'reports/isolated-rc'},{QA_ISOLATED_RUN:'carrier124nov18'}])assert.throws(()=>scale(4,patch));
 assert.throws(()=>scale(4,{}, {inputs:{diagnostic_mode:'none'}}));
 assert.throws(()=>scale(4,{}, {inputs:{diagnostic_mode:'browser_scale',qa_request:'release'}}));
 assert.throws(()=>scale(4,{},event,actors.slice(1)));
 assert.throws(()=>scale(4,{},event,actors,'create'));
});
test('four contexts require explicit diagnostic and execute every actor',async()=>{
 await assert.rejects(runActors(actors,async()=>{}, {concurrency:4}));
 let active=0,peak=0;const out=await runActors(actors,async actor=>{active++;peak=Math.max(active,peak);await Promise.resolve();active--;return actor;},{concurrency:4,diagnostic:true});
 assert.equal(peak,4);assert.deepEqual(out,actors);
});
test('experiment cannot obtain four-context permission by changing evidence path or using normal mode',()=>{
 assert.throws(()=>scale(4,{GITHUB_WORKFLOW_REF:'hakaru4i-afk/freight-quotes-web/.github/workflows/owner-portal-release.yml@refs/heads/main'}));
 assert.throws(()=>scale(4,{GITHUB_TRIGGERING_ACTOR:'other'}));
 assert.throws(()=>scale(4,{QA_EXPECT_TASK_FEED:'true'}));
});
