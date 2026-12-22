import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {authorize,initialize,permanentSql,probeSql,target,validateRuntime,managementQueryRequest} from '../scripts/release/locked-qa-owner-init.mjs';

const tag='fq-owner-init:123';
const rehearsal=await readFile(new URL('../scripts/release/locked-qa-owner-init-rehearsal.sql',import.meta.url),'utf8');
const lock={frontendSha:target.frontend,backendSha:target.backend};
const id=[target.project,target.deployment,target.version].join('_');
const r=()=>({...lock,function:target.api,version:target.version,bundle:target.bundle,
  observedAt:new Date().toISOString(),deployment:{id:target.deployment,project:target.project,function:target.api,version:target.version,bundle:target.bundle},
  activeRuntimePair:{...lock,environment:'staging',productionAuthorized:false,apiProject:target.project,apiFunction:target.api,
    apiVersion:target.version,apiDeploymentId:id,apiBundleSha256:target.bundle}});
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:target.repo,GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',
  GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',
  GITHUB_WORKFLOW_REF:target.repo+'/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main',RUNNER_ENVIRONMENT:'github-hosted',
  GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:'123',GITHUB_SHA:'a'.repeat(40),FREIGHT_QA_BROKER_WINDOW:'',QA_STANDARD_OWNER_INIT:'true'};
const inputs={initialize_standard_owner:'true',diagnostic_mode:'none',qa_request:'',source_run_id:'',second_run_id:'',broker_proof:''};
test('exact protected context, first manual attempt, fixed pair',()=>{
  assert.equal(authorize(env,inputs,lock),tag);
  for(const [k,v] of Object.entries({GITHUB_REF_PROTECTED:'false',GITHUB_REF:'refs/heads/other',GITHUB_RUN_ATTEMPT:'2',
    GITHUB_REPOSITORY:'other/repo',GITHUB_ACTOR_ID:'1',GITHUB_TRIGGERING_ACTOR:'other',GITHUB_EVENT_NAME:'schedule',
    FREIGHT_QA_BROKER_WINDOW:'task25-full',QA_STANDARD_OWNER_INIT:'false',RUNNER_ENVIRONMENT:'self-hosted'})){
    assert.throws(()=>authorize({...env,[k]:v},inputs,lock),/OWNER_INIT_CONTEXT_DENIED/);
  }
  for(const patch of [{diagnostic_mode:'retry'},{source_run_id:'1'},{qa_request:'x'},{initialize_standard_owner:'false'},{unexpected:''}]){
    assert.throws(()=>authorize(env,{...inputs,...patch},lock),/OWNER_INIT_INPUT_DENIED/);
  }
  assert.throws(()=>authorize(env,inputs,{...lock,backendSha:'b'.repeat(40)}),/OWNER_INIT_LOCK_CHANGED/);
});
test('retains exact reviewed SQL, only final commit and proof change; no other schema or mutation',()=>{
  const sql=permanentSql(rehearsal);
  assert.equal(sql.replace('-- Empty isolated QA only; guarded one-time permanent mode.','-- Empty, unreleased QA namespace only. Rehearsal always rolls back.')
    .replace('FQ_STAGE_OWNER_PERMANENT_APPLY','FQ_STAGE_OWNER_ROLLBACK_REHEARSAL').replace(/COMMIT;\n$/,'ROLLBACK;\n'),rehearsal);
  assert.match(sql,/SET LOCAL ROLE freight_qa_rc20261110_runner/);
  assert.match(sql,/LOCK TABLE freight_qa_rc20261110.settings IN SHARE ROW EXCLUSIVE MODE NOWAIT/);
  assert.match(sql,/pg_try_advisory_xact_lock/);
  assert.match(sql,/FQ_STAGE_NON_MARKER_ROWS_CHANGED/);
  assert.throws(()=>permanentSql(rehearsal.replace('ROLLBACK','COMMIT')),/DIGEST_MISMATCH/);
  assert.throws(()=>probeSql("fq-owner-init:22';DROP"),/INVALID_RUN_TAG/);
});
test('Management query transport has fixed project and explicit read_only, no fallback',()=>{
 const read=managementQueryRequest('SELECT 1',true),write=managementQueryRequest('BEGIN; ROLLBACK;',false);
 assert.equal(read.url,'https://api.supabase.com/v1/projects/'+target.project+'/database/query');
 assert.equal(write.url,read.url);
 assert.deepEqual(JSON.parse(read.body),{query:'SELECT 1',read_only:true});
 assert.deepEqual(JSON.parse(write.body),{query:'BEGIN; ROLLBACK;',read_only:false});
 assert.throws(()=>managementQueryRequest('SELECT 1',undefined),/QUERY_MODE_INVALID/);
});
test('runtime attestation rejects drift, production, and stale receipt',()=>{
  validateRuntime(r());
  assert.throws(()=>validateRuntime({...r(),observedAt:new Date(Date.now()-700_000).toISOString()}),/ATTESTATION_MISMATCH/);
  assert.throws(()=>validateRuntime({...r(),version:86}),/ATTESTATION_MISMATCH/);
  let a=r();a.activeRuntimePair.productionAuthorized=true;assert.throws(()=>validateRuntime(a),/ATTESTATION_MISMATCH/);
});
function harness(options={}){
 let statements=[],committed=0,ownerReads=0,identities=0;
 const q=async(sql,readonly)=>{
  statements.push({sql,readonly});
  if(sql.includes('pg_sleep(15)'))return [{holder_pid:111,tag}];
  if(sql.includes('FROM pg_catalog.pg_locks l JOIN pg_catalog.pg_stat_activity a')&&sql.startsWith('SELECT')){
   return options.serialized?[]:[{holder_pid:111}];
  }
  if(sql.includes('ROW EXCLUSIVE MODE NOWAIT')&&sql.includes('$probe$')){
   return [{holder_pid:111,challenger_pid:options.samePid?111:222,lock_conflict:options.badConflict?'00000':'55P03'}];
  }
  if(sql.includes('FQ_STAGE_OWNER_PERMANENT_APPLY')){
   committed++;
   if(options.ambiguous)throw Error('network');
   return [{proof:'FQ_STAGE_OWNER_PERMANENT_APPLY',exact_marker_inside_transaction:'1'}];
  }
  if(sql.includes('AS namespace_rows')){
   return [{markers:options.nonempty?1:committed,standard:options.nonempty?1:committed,namespace_rows:0}];
  }
  throw Error('unexpected query');
 };
 const metadata=async()=>({id:target.deployment,slug:target.api,status:'ACTIVE',version:target.version,ezbr_sha256:target.bundle,verify_jwt:false});
 const health=async()=>{identities++;return {ok:true,environment:'staging',projectRef:target.project,qaRun:options.wrongQaRun?'other':'rc20261110',legacyQaSchemaReady:!options.notReady,
  ...(options.wrongSchema?{qaDataSchema:'freight'}:{}),
  backendSha:options.drift&&identities>1?'b'.repeat(40):target.backend,deploymentId:id}};
 const ownerRead=async()=>{ownerReads++;return committed?{status:options.postFail?503:200,data:{ok:!options.postFail,register:'updates',items:[]}}:
  {status:options.preWrong?200:503,data:{error:'TASK_CLASSIFICATION_STORAGE_NOT_READY'}}};
 return {args:{tag,rehearsal,runtime:r(),ownerToken:'a'.repeat(64),query:q,metadata,health,ownerRead,wait:async()=>{}},
  count:()=>committed,statements,reads:()=>ownerReads};
}
test('success requires different simultaneous backend PIDs, 55P03, one commit and Owner HTTP 200',async()=>{
 const h=harness(),p=await initialize(h.args);
 assert.equal(p.result,'PASS_STANDARD_OWNER_INIT');assert.equal(p.productionAuthorized,false);
 assert.equal(p.holderPid,111);assert.equal(p.challengerPid,222);assert.equal(p.lockConflict,'55P03');
 assert.equal(h.count(),1);assert.equal(h.reads(),2);
});
for(const [name,options] of Object.entries({serialized:{serialized:true},samePid:{samePid:true},
  noConflict:{badConflict:true},nonempty:{nonempty:true},wrongOwnerPrecondition:{preWrong:true},
  providerDrift:{drift:true},wrongQaRun:{wrongQaRun:true},wrongSchema:{wrongSchema:true},schemaNotReady:{notReady:true}})){
 test(name+' blocks before permanent apply',async()=>{
  const h=harness(options);await assert.rejects(initialize(h.args),/OWNER_INIT_/);assert.equal(h.count(),0);
 });
}
test('ambiguous transport never retries permanent SQL',async()=>{
 const h=harness({ambiguous:true});await assert.rejects(initialize(h.args),/OUTCOME_UNKNOWN/);
 assert.equal(h.count(),1);
});
test('successful commit without real HTTP verification is not a PASS',async()=>{
 const h=harness({postFail:true});await assert.rejects(initialize(h.args),/OWNER_HTTP_NOT_VERIFIED/);
 assert.equal(h.count(),1);
});
