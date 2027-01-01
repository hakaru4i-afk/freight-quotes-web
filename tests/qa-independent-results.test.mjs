import test from'node:test';import assert from'node:assert/strict';import{readFileSync}from'node:fs';import{spawnSync}from'node:child_process';
const workflow=readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8'),blocks=workflow.split(/^      - /m),checks=blocks.filter(b=>b.includes('        continue-on-error: true')&&/^        id: /m.test(b)).map(b=>b.match(/^        id: (\w+)$/m)?.[1]);
const gate=blocks.find(b=>b.startsWith('name: Require every independent acceptance result'));const source=gate?.match(/<<'JS'\n([\s\S]*?)\n          JS/)?.[1];
const run=values=>spawnSync(process.execPath,['--input-type=module','-e',source],{encoding:'utf8',env:Object.fromEntries(Object.entries({...process.env,...values}).filter(([k])=>!k.startsWith('QA_RESULT_')||Object.hasOwn(values,k)))});
test('every continued acceptance step is included in the final mandatory gate',()=>{assert.equal(checks.length,24);assert.equal(new Set(checks).size,24);assert.ok(source);assert.ok(gate.includes("env.PERFORMANCE_DIAGNOSTIC_RUN_ID == '' && (always() && env.LOCKED_QA_DIR != '')"));assert.ok(gate.includes('QA_RESULT_SITE_AUDIT: ${{ steps.site_audit.outcome }}'));for(const id of checks)assert.ok(gate.includes('QA_RESULT_'+id.toUpperCase()+': ${{ steps.'+id+'.outcome }}'));});
const good=Object.fromEntries(checks.map(id=>['QA_RESULT_'+id.toUpperCase(),'success']));
test('independent acceptance succeeds only when all declared outcomes succeeded',()=>assert.equal(run(good).status,0));
test('full acceptance fails on failure, skipped, cancelled and missing mandatory results',()=>{for(const state of ['failure','skipped','cancelled','']){const r=run({...good,QA_RESULT_OWNER_ALIGNMENT:state});assert.equal(r.status,1);assert.match(r.stdout,state==='failure'?/QA_ACCEPTANCE_BLOCKED/:/QA_ACCEPTANCE_INCOMPLETE_NO_RELEASE_EVIDENCE/);}});

test('a continued performance failure still blocks the whole release',()=>{assert.ok(checks.includes('api_performance'));const r=run({...good,QA_RESULT_API_PERFORMANCE:'failure'});assert.equal(r.status,1);assert.match(r.stdout,/QA_ACCEPTANCE_BLOCKED/);});

test('every non-success mandatory site audit outcome blocks release evidence',()=>{for(const state of ['failure','skipped','cancelled','']){const r=run({...good,QA_RESULT_SITE_AUDIT:state});assert.equal(r.status,1);assert.match(r.stdout,state==='failure'?/QA_ACCEPTANCE_BLOCKED/:/QA_ACCEPTANCE_INCOMPLETE_NO_RELEASE_EVIDENCE/);}for(const name of ['Verify the same live runtime and compile','locked-release-evidence-attempt-'])assert.ok(blocks.some(b=>b.includes(name)&&b.includes("env.CUMULATIVE_MODE != 'true'")&&b.includes("steps.qa_acceptance.outputs.complete == 'true'")));});

test('remaining-only diagnostics skip prior lifecycle and never issue release receipts',()=>{
 const block=name=>blocks.find(b=>b.startsWith('name: '+name));
 const skipped=['Read all role cabinets','Full published railway','Verify parallel shipment','Owner creates an isolated request','Carrier A imports CSV','Carrier submits a real isolated bid','Owner compares both offers','Winning carrier accepts','Winning carrier tracks','VED assigns documents','Addressed Logistic uploads','Verify VED draft persistence','Verify addressed Logistic file isolation','Verify actual audit records','Verify the same live runtime and compile'];
 for(const name of skipped){assert.ok(block(name)?.includes("env.REMAINING_ONLY != 'true'"),name);}
 assert.ok(gate.includes("env.REMAINING_ONLY != 'true'"));
 const releaseArtifact=blocks.find(b=>b.includes('name: locked-release-evidence-attempt-')&&b.includes("env.CUMULATIVE_MODE != 'true'"));
 assert.ok(releaseArtifact?.includes("env.REMAINING_ONLY != 'true'"));
 for(const id of ['security','owner_alignment','private_denials','cabinet_matrix','map50','business_api','mode_matrix','previous_ui_compatibility','tender_pdf']){
  const b=blocks.find(b=>b.includes('        id: '+id+'\n'));
  assert.ok(b&&!b.includes("env.REMAINING_ONLY != 'true'"),id);
 }
 const result=block('Report remaining diagnostics');
 assert.ok(result?.includes("env.REMAINING_ONLY == 'true'"));
 assert.ok(result.includes("releaseApproval:false"));
 assert.ok(result.includes('BLOCKED_REQUIRES_SAME_RUN_LIFECYCLE_EVIDENCE'));
 assert.ok(result.includes("Object.values(checks).some(v=>v!=='success')"));
});

test('security-only diagnostics run security, skip the other independent scenarios and cannot issue release evidence',()=>{
 assert.ok(workflow.includes('diagnostic_mode:')&&workflow.includes('          - security'));
 assert.ok(workflow.includes("(inputs.diagnostic_mode == 'remaining') || (inputs.diagnostic_mode == 'security') || (inputs.diagnostic_mode == 'cleanup')"));
 const step=id=>blocks.find(b=>b.includes('        id: '+id+'\n'));
 assert.ok(!step('security').includes("env.SECURITY_ONLY != 'true'"));
 for(const id of ['owner_alignment','private_denials','cabinet_matrix','map50','business_api','mode_matrix','previous_ui_compatibility','tender_pdf','site_audit'])assert.ok(step(id).includes("env.SECURITY_ONLY != 'true'"),id);
 assert.ok(gate.includes("env.REMAINING_ONLY != 'true'"));
 assert.ok(workflow.includes("const names=process.env.SECURITY_ONLY==='true'?['CARRIER_PREFLIGHT','SECURITY']:"));
});
test('security fixtures use canonical uppercase request codes and genuine overlapping intake deadlines',()=>{
 const script=readFileSync('tests/security-gate-real.e2e.mjs','utf8');
 assert.ok(script.includes("state[orderKey]='QA-CI-'+runId+'-SECURITY-'+randomUUID().slice(0,8).toUpperCase()"));
 assert.ok(script.includes('protectedRun?state[orderKey].toUpperCase():'));
});

test('cleanup-only verifies actual revocation without running business scenarios or issuing release evidence',()=>{
 assert.ok(workflow.includes('diagnostic_mode:')&&workflow.includes('          - cleanup'));
 assert.ok(workflow.includes("(inputs.diagnostic_mode == 'remaining') || (inputs.diagnostic_mode == 'security') || (inputs.diagnostic_mode == 'cleanup')"));
 for(const id of [...checks,'site_audit']){
  const step=blocks.find(b=>b.includes('        id: '+id+'\n'));
  assert.ok(step?.includes("env.CLEANUP_ONLY != 'true'"),id);
 }
 assert.ok(gate.includes("env.CLEANUP_ONLY != 'true'"));
 const logout=workflow.indexOf('node tests/task12-ci-auth.mjs --logout --defer-cleanup');
 const finish=workflow.indexOf('node tests/task12-ci-oidc-bindings.mjs --finish');
 const verify=workflow.indexOf('node tests/task12-ci-auth.mjs --verify-revoked');
 assert.ok(logout>0&&finish>logout&&verify>finish);
 const auth=readFileSync('tests/task12-ci-auth.mjs','utf8');
 assert.ok(auth.includes('profile.data.authenticated===false&&profile.data.role===null'));
 assert.ok(auth.includes('QA_SESSION_EVIDENCE_INCOMPLETE'));
 assert.ok(auth.includes("if(failed)process.exitCode=1"));
});

test('security positive fixtures cannot pass by backdating, skipping an auction, or allowing blocked own data',()=>{const script=readFileSync('tests/security-gate-real.e2e.mjs','utf8');assert.doesNotMatch(script,/expire_fixture_deadline/);assert.ok(script.includes("assert.equal(policy.tenderEligible,true"));assert.ok(script.includes("participantCount,2"));assert.ok(script.includes("market=await finishMarket();cancelMarket=await finishCancel();"));assert.ok(script.includes("assert.equal((await call(actor,'/api/tenders?id='+mine.id)).status,200)"));});

const diagnostic=blocks.find(b=>b.startsWith('name: Report QA outcomes without failing on skipped dependencies'));
const diagnosticSource=diagnostic?.match(/<<'JS'\n([\s\S]*?)\n          JS/)?.[1];
test('full-run report displays real failure once; mandatory gate blocks, targeted diagnostics fail independently',()=>{
 assert.ok(diagnosticSource);
 const execute=values=>spawnSync(process.execPath,['--input-type=module','-e',diagnosticSource],{encoding:'utf8',env:{RETRY_SOURCE_RUN_ID:'',...values}});
 assert.equal(execute({...good,QA_RESULT_NOV14:'skipped'}).status,0);
 const full=execute({...good,QA_RESULT_SECURITY:'failure'});assert.equal(full.status,0);assert.match(full.stdout,/QA_DIAGNOSTIC_FAILURES/);assert.match(full.stdout,/"QA_RESULT_SECURITY","failure"/);assert.doesNotMatch(full.stdout,/QA_DIAGNOSTIC_NO_FAILURES/);
 assert.equal(run({...good,QA_RESULT_SECURITY:'failure'}).status,1);
 for(const mode of [{SECURITY_ONLY:'true'},{RETRY_SOURCE_RUN_ID:'123456789'}])assert.equal(execute({...good,...mode,QA_RESULT_SECURITY:'failure'}).status,1);
});
test('failed retry receipt does not trigger a second missing-file error',()=>{
 const record=blocks.find(b=>b.startsWith('name: Record exact full-run retry source'));
 const upload=blocks.find(b=>b.includes('name: qa-retry-source-attempt-'));
 assert.ok(record.includes('id: record_retry_source'));
 assert.ok(upload.includes("steps.record_retry_source.outcome == 'success'"));
 assert.ok(upload.includes('if-no-files-found: error'));
});
test('NOV14 failure remains a mandatory release blocker and independent tests continue',()=>{assert.equal(run({...good,QA_RESULT_NOV14:'failure'}).status,1);assert.equal(run({...good,QA_RESULT_NOV14:'skipped'}).status,1);assert.match(run({...good,QA_RESULT_NOV14:'skipped'}).stdout,/QA_ACCEPTANCE_INCOMPLETE_NO_RELEASE_EVIDENCE/);const missing={...good};delete missing.QA_RESULT_NOV14;assert.equal(run(missing).status,1);assert.match(run(missing).stdout,/QA_ACCEPTANCE_INCOMPLETE_NO_RELEASE_EVIDENCE/);for(const id of checks.filter(id=>id!=='carrier_preflight')){const step=blocks.find(b=>b.includes('        id: '+id+'\n'));assert.ok(step.includes('QA_RESULT_'+id.toUpperCase()+'=success'),id);assert.ok(step.includes('QA_RESULT_'+id.toUpperCase()+'=failure'),id);}});

test('QA scenario conditions enforce exactly the existing dependency graph; independent groups remain independent',async()=>{
 const {qaGroupDependencies}=await import('../scripts/release/qa-impact-plan.mjs');
 for(const [name,deps] of Object.entries(qaGroupDependencies)){
  const id=name.toLowerCase(),step=blocks.find(b=>b.includes('        id: '+id+'\n'));
  assert.ok(step,id);
  const condition=step.match(/^        if: (.+)$/m)?.[1];
  assert.ok(condition,id);
  const verifiedCarry="(env.TASK25_RETRY_FROM != '' && steps.select_retry.outcome == 'success')";
   let product=condition.replaceAll(' || '+verifiedCarry,'');
   if(name==='SITE_AUDIT'){
    const auditOnly="(env.TASK25_RETRY_FROM == '49160711296' && steps.select_retry.outcome == 'success' && steps.select_retry.outputs.audit_only == 'true')";
    assert.ok(product.includes('('+auditOnly+' || ('),'SITE_AUDIT must require a verified audit-only continuation');
    product=product.replace(auditOnly+' || ','');
   }
  const observed=[...product.matchAll(/steps\.(\w+)\.outcome == 'success'/g)].map(m=>m[1]).sort();
  assert.deepEqual(observed,deps.map(d=>d.toLowerCase()).sort(),id);
  const knownCarried=['carrier_preflight','request_create','bid_csv','bid_xlsx','business_api','mode_matrix'];
  for(const dep of deps.map(d=>d.toLowerCase()).filter(d=>d!=='security')){
   const exemption="(steps."+dep+".outcome == 'success' || "+verifiedCarry+")";
   assert.equal(condition.includes(exemption),knownCarried.includes(dep),id+':'+dep);
  }
 }
 const audit=blocks.find(b=>b.includes('        id: site_audit\n'));
 assert.ok(audit.includes("(env.RETRY_SOURCE_RUN_ID != '' || env.TASK25_RETRY_FROM != '' || steps.security.outcome == 'success')"));
 assert.ok(workflow.includes('QA_FIXTURE_MISSING_WINNER'));
});
test('failed fixture prerequisite is reported as BLOCKED rather than a new independent failure',()=>{
 const r=spawnSync(process.execPath,['--input-type=module','-e',diagnosticSource],{encoding:'utf8',env:{...good,RETRY_SOURCE_RUN_ID:'',QA_RESULT_REQUEST_CREATE:'failure',QA_RESULT_BID_CSV:'skipped',QA_RESULT_BID_XLSX:'skipped'}});
 assert.equal(r.status,0,r.stderr);
 const line=r.stdout.split('\n').find(l=>l.startsWith('QA_DEPENDENCY_REPORT '));
 assert.ok(line,r.stdout);
 const report=JSON.parse(line.slice('QA_DEPENDENCY_REPORT '.length));
 assert.equal(report.results.REQUEST_CREATE,'failure');
 assert.equal(report.results.BID_CSV,'blocked');
 assert.equal(report.results.BID_XLSX,'blocked');
 assert.equal(report.results.CABINET_MATRIX,'success');
 assert.equal(report.complete,false);
});

test('fixture-dependent scenarios run only with verified evidence and unrelated scenarios remain independent',()=>{for(const [id,output] of [['mode_matrix','mode_ready'],['tender_pdf','tender_ready'],['site_audit','audit_ready']]){const step=blocks.find(b=>b.includes('        id: '+id+'\n'));assert.ok(step.includes("steps.business_api.outputs."+output+" == 'true'"),id);}for(const id of checks.filter(id=>!['mode_matrix','tender_pdf','site_audit'].includes(id))){const step=blocks.find(b=>b.includes('        id: '+id+'\n'));assert.doesNotMatch(step,/steps\.business_api\.outputs/);}});
test('cumulative acceptance is isolated from diagnostic modes, requires protected evidence and does not open sessions',()=>{
 const block=name=>blocks.find(b=>b.startsWith('name: '+name));
 const validate=block('Validate cumulative inputs without opening QA sessions');
 const compile=block('Compile protected cumulative 37-scenario acceptance');
 assert.ok(validate.includes("if: env.CUMULATIVE_MODE == 'true'"));
 for(const key of ['REMAINING_ONLY','RETRY_FAILED_CHAIN','PERFORMANCE_DIAGNOSTIC_RUN_ID'])assert.ok(validate.includes('assert.equal(e.'+key));
 assert.ok(compile.includes("if: env.CUMULATIVE_MODE == 'true'"));
 assert.ok(compile.includes('locked-cumulative-evidence.mjs'));
 assert.equal((compile.match(/locked-qa-runtime\.mjs attest/g)||[]).length,2);
 assert.ok(compile.includes('assert.deepEqual'));
 for(const b of [gate,block('Issue scoped synthetic QA credentials'),block('Verify real QA sessions'),...checks.map(id=>blocks.find(b=>b.includes('        id: '+id+'\n')))])assert.ok(b.includes("env.CUMULATIVE_MODE != 'true'"));
 const uploads=blocks.filter(b=>b.includes('name: locked-release-evidence-attempt-'));
 assert.equal(uploads.length,2);
 assert.ok(uploads.some(b=>b.includes("if: (env.CUMULATIVE_MODE == 'true'")&&b.includes("inputs.ordinary_ui_mode != 'INTERFACE ONLY'")&&b.includes("ordinary_upload_bound_")&&b.includes('if-no-files-found: error')));
 assert.ok(uploads.some(b=>b.includes("env.CUMULATIVE_MODE != 'true'")&&b.includes("steps.qa_acceptance.outputs.complete == 'true'")));
});

test('weekly regression uses exact protected schedule, requires every scenario, never produces a release artifact',()=>{
 const weekly=blocks.find(b=>b.startsWith('name: Verify weekly schedule identity'));
 assert.ok(weekly?.includes("test \"$GITHUB_ACTOR_ID\" = '349383214'"));
 assert.ok(weekly.includes("test \"$SCHEDULE\" = '0 6 1,15 * *'"));
 assert.match(workflow,/cron: '0 6 1,15 \* \*'/);
 assert.match(workflow,/WEEKLY_REGRESSION: \$\{\{ github.event_name == 'schedule' \}\}/);
 for(const state of ['skipped','cancelled','failure','']){
  const result=run({...good,WEEKLY_REGRESSION:'true',QA_RESULT_CABINET_MATRIX:state});
  assert.equal(result.status,1,state);
 }
 assert.equal(run({...good,WEEKLY_REGRESSION:'true'}).status,0);
 const fullArtifact=blocks.find(b=>b.includes('name: locked-release-evidence-attempt-')&&b.includes("env.CUMULATIVE_MODE != 'true'"));
 assert.ok(fullArtifact.includes("env.WEEKLY_REGRESSION != 'true'"));
 const weeklyArtifact=blocks.find(b=>b.includes('name: weekly-regression-diagnostic-attempt-'));
 assert.ok(weeklyArtifact.includes("env.WEEKLY_REGRESSION == 'true'")&&weeklyArtifact.includes("steps.qa_acceptance.outputs.complete == 'true'"));
 const sourceArtifact=blocks.find(b=>b.includes('name: qa-retry-source-attempt-'));
 assert.ok(sourceArtifact.includes("env.WEEKLY_REGRESSION != 'true'"));
});
test('scheduled QA client rejects wrong actor, environment or workflow; manual-only recovery remains separate',async()=>{
 const {protectedQaEvent}=await import('./helpers/protected-qa-event.mjs');
 const env={GITHUB_EVENT_NAME:'schedule',WEEKLY_REGRESSION:'true',GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:'hakaru4i-afk/freight-quotes-web',GITHUB_REF:'refs/heads/main',GITHUB_WORKFLOW_REF:'hakaru4i-afk/freight-quotes-web/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main',GITHUB_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk'};
 assert.equal(protectedQaEvent(env),true);
 for(const key of Object.keys(env))assert.equal(protectedQaEvent({...env,[key]:'other'}),false,key);
 assert.equal(protectedQaEvent({GITHUB_EVENT_NAME:'workflow_dispatch'}),true);
 assert.match(readFileSync('tests/task12-business-api.e2e.mjs','utf8'),/if\(process\.argv\.includes\('--preflight'\)&&process\.env\.GITHUB_EVENT_NAME==='workflow_dispatch'\)await recoverReviewedSecurityFixture\(\)/);
});

test('cabinet-only executes exactly the matrix, preserves cleanup and cannot emit release or retry evidence',()=>{
 const guard="env.CABINET_ONLY != 'true'";
 const matrix=blocks.find(b=>b.includes('        id: cabinet_matrix\n'));
 assert.ok(matrix&&!matrix.includes(guard));
 for(const b of blocks.filter(b=>b.includes('continue-on-error: true')&&b!==matrix))assert.ok(b.includes(guard),b.split('\n')[0]);
 for(const b of blocks.filter(b=>/name: (?:locked-release-evidence-attempt-|qa-retry-source-attempt-|weekly-regression-diagnostic-attempt-)|name: Require every independent acceptance result/.test(b)))assert.ok(b.includes(guard));
 const conflict=blocks.find(b=>b.startsWith('name: Reject conflicting diagnostic modes'));
 assert.ok(conflict.includes("env.CABINET_ONLY == 'true'")&&conflict.includes("env.CUMULATIVE_MODE == 'true'")&&conflict.includes("env.RETRY_SOURCE_RUN_ID != ''"));
 const verify=blocks.find(b=>b.startsWith('name: Verify measured parallel cabinet execution'));
 assert.ok(verify.includes("env.CABINET_ONLY == 'true'")&&verify.includes('test "$MATRIX_OUTCOME" = success')&&verify.includes('--verify-parallel'));
 assert.ok(workflow.indexOf('name: Verify revocation and remove private runner files')<workflow.indexOf('name: Verify measured parallel cabinet execution'));
});

test('retired experimental diagnostic modes cannot run or bypass ordinary acceptance',()=>{
 assert.doesNotMatch(workflow,/FAST_RELEASE_ONLY|fast_release_probe|fast-release-prepare|legacy_polling/);
 assert.doesNotMatch(workflow,/^\s*- infrastructure$/m);
 assert.ok(workflow.includes('  real-qa:\n')&&workflow.includes('QA_REQUEST_MIXED_DIAGNOSTIC_MODE'));
 assert.ok(workflow.includes('name: Require every independent acceptance result'));
});

test('reviewed E2E pairs retain parallel execution on scoped runs only when both groups are selected',()=>{
 for(const [id,a,b] of [['read_only_groups','CABINET_READ','PREVIOUS_UI_COMPATIBILITY'],['business_read_groups','MODE_MATRIX','TENDER_PDF']]){
  const block=blocks.find(b=>b.includes('        id: '+id+'\n'));
  const condition=block.match(/^        if: (.+)$/m)[1];
  const retryClause="((env.RETRY_SOURCE_RUN_ID == '' && env.TASK25_RETRY_FROM == '' && env.QA_OWNER_CANDIDATE_PHASE == '') || (contains(fromJSON(steps.select_retry.outputs.groups || '[]'), '"+a+"') && contains(fromJSON(steps.select_retry.outputs.groups || '[]'), '"+b+"')))";
  assert.ok(condition.includes(retryClause),id);
  for(const name of [a,b]){
   const gate=blocks.find(b=>b.includes('        id: '+name.toLowerCase()+'\n'));
   assert.ok(gate.includes("contains(fromJSON(steps.select_retry.outputs.groups || '[]'), '"+name+"')"),name);
   assert.ok(gate.includes("PARALLEL_GROUP_JOB_STATUS: ${{ steps."+id+".outcome }}"),name);
   assert.ok(gate.includes('test "$PARALLEL_GROUP_OUTCOME" = success'),name);
   assert.ok(gate.includes('elif [ "$PARALLEL_GROUP_JOB_STATUS" = skipped ]'),name);
  }
 }
});


test('manual diagnostics use one exclusive choice and preserve ordinary and Owner dispatch defaults',()=>{
 const source=readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8');
 const header=source.split('\npermissions:')[0];
 assert.match(header,/diagnostic_mode:\n[\s\S]*?type: choice[\s\S]*?default: none/);
 for(const legacy of ['cleanup_only','security_only','remaining_only','retry_failed_chain','fq_r01_only','maintenance_only','fast_release_only','fast_release_live_only','cabinet_only','production_root_only'])assert.ok(!header.includes('      '+legacy+':'));
 for(const mode of ['cleanup','security','remaining','legacy_retry','maintenance','cabinets','published_root'])assert.ok(source.includes("inputs.diagnostic_mode == '"+mode+"'"));
 const protectedQa=source.slice(source.indexOf('  real-qa:\n'));
 assert.equal((protectedQa.match(/key==='diagnostic_mode'&&v==='none'/g)||[]).length,1);
 assert.ok(protectedQa.includes('QA_REQUEST_MIXED_DIAGNOSTIC_MODE'));
 assert.doesNotMatch(source,/^  local-owner-qa:/m);
 assert.ok(source.includes('k==="diagnostic_mode"&&v==="maintenance"'));
 assert.doesNotMatch(source,/FQ_R01_ONLY|carrier_history|fq-r01-acceptance/);
 assert.ok(source.includes('UNKNOWN_QA_DIAGNOSTIC_MODE'));
 const dispatchInputs = [...header.matchAll(/^      ([a-z0-9_]+):/gm)].map(match => match[1]);
 assert.deepEqual(dispatchInputs, [
  'ordinary_ui_mode', 'initialize_standard_owner', 'qa_request', 'diagnostic_mode', 'source_run_id',
  'second_run_id', 'broker_proof', 'owner_task_specs', 'owner_task_confirmation',
  'owner_task_deadline', 'owner_472_native_dispatch', 'owner_472_budget_evidence',
  'owner_472_ack_payload',
 ]);
 const jobs = source.slice(source.indexOf('\njobs:\n'));
 const usedInputs = new Set(Array.from(jobs.matchAll(/\binputs(?:\?\.|\.)([a-z_][a-z0-9_]*)\b/g), match => match[1]));
 // The optional ordinary interface mode is consumed by the protected reusable
 // Mac admission and the bounded upload guards. It is not
 // copied into a diagnostic/Owner task job environment.
 assert.deepEqual([...usedInputs].sort(), dispatchInputs.slice().sort());
 assert.match(header,/^      ordinary_ui_mode:\n        description: [^\n]+\n        type: string\n        required: false\n        default: ''$/m);
 const mac=readFileSync('scripts/release/mac-prehost-admission.mjs','utf8');
 const ui=readFileSync('scripts/release/mac-ordinary-ui-admission.mjs','utf8');
 assert.match(mac,/policy\.ordinaryUi&&event\.inputs\?\.ordinary_ui_mode/);
 assert.match(mac,/resolveOrdinaryUi\(\{control,lock,invocation,policy,inputs:event\.inputs\}\)/);
 assert.match(ui,/invocation\.kind==='workflow_dispatch'&&invocation\.attempt===1/);
 assert.match(ui,/!inputs\.guarded_baseline_receipt&&\(!inputs\.diagnostic_mode\|\|inputs\.diagnostic_mode==='none'\)/);
 assert.match(ui,/!\[true,'true'\]\.includes\(inputs\.initialize_standard_owner\)/);
 assert.match(ui,/verifyOrdinaryMode\(inputs\.ordinary_ui_mode,policy\.ordinaryUi/);
 const guard=jobs.split('      - name: Require verified read-only QA for interface-only admission\n')[1]?.split('\n      - ')[0];
 assert.ok(guard);
 assert.match(guard,/if: inputs\.ordinary_ui_mode == 'INTERFACE ONLY' && env\.CUMULATIVE_MODE != 'true'/);
 assert.match(guard,/ORDINARY_QA_WRITE_SCOPE_UNVERIFIED'\n          exit 1/);
 assert.ok(jobs.indexOf('qa-select-retry.mjs auto')<jobs.indexOf(guard));
 assert.ok(jobs.indexOf(guard)<jobs.indexOf('node tests/task12-ci-oidc-bindings.mjs',jobs.indexOf(guard)));
 assert.ok(jobs.indexOf(guard)<jobs.indexOf('      - name: Verify real QA sessions',jobs.indexOf(guard)));
 assert.ok(mac.indexOf('if (invocation.owner472)')<mac.indexOf('policy.ordinaryUi&&event.inputs?.ordinary_ui_mode'));
 assert.ok(mac.indexOf('if (invocation.ownerSingleStaging)')<mac.indexOf('policy.ordinaryUi&&event.inputs?.ordinary_ui_mode'));
 assert.match(header, /^      owner_472_budget_evidence:\n        description: [^\n]+\n        type: string\n        default: ''$/m);
 const courierCondition = jobs.split('\n  isolated-owner-472-ack-courier:\n')[1]?.split('\n    runs-on:')[0];
 assert.match(courierCondition ?? '', /inputs\.owner_472_budget_evidence == ''/);
 assert.match(header,/owner_task_confirmation:\n[^\n]*\n\s*type: string\n\s*default: ''/);
 assert.match(header,/initialize_standard_owner:\n[^\n]*\n\s*type: boolean\n\s*default: false/);
 assert.ok(protectedQa.includes("if: env.QA_STANDARD_OWNER_INIT == 'true'"));
 assert.ok(protectedQa.indexOf('Validate exact one-time standard Owner initialization before credentials')<protectedQa.indexOf('Issue scoped synthetic QA credentials through GitHub OIDC'));
 assert.ok(protectedQa.includes("if: env.QA_STANDARD_OWNER_INIT == 'true' && steps.qa_auth.outcome == 'success'"));
 assert.match(header,/broker_proof:\n[\s\S]*?type: string\n\s*default: ''/);
 const probeJob=source.slice(source.indexOf('  broker-probe:\n'),source.indexOf('  real-qa:\n'));
 assert.match(probeJob,/github\.event_name == 'workflow_dispatch'/);
 assert.match(probeJob,/inputs\.diagnostic_mode == 'broker_probe'/);
 assert.match(probeJob,/github\.actor_id == '349383214'/);
 const realCondition=protectedQa.match(/^    if: >-\n((?:^      .+\n)+)/m)?.[1]?.replace(/\s+/g,' ');
 assert.ok(realCondition,'read the complete folded real-qa condition');
 const [dedicated,ordinary]=realCondition.split("|| (vars.FREIGHT_QA_BROKER_WINDOW == ''");
 assert.ok(ordinary?.includes("inputs.diagnostic_mode != 'broker_probe'"));
 assert.ok(ordinary.includes("inputs.diagnostic_mode != 'owner_task_intake'"));
 assert.ok(ordinary.includes("inputs.diagnostic_mode != 'task25_full'"));
 assert.ok(ordinary.includes("inputs.broker_proof == ''"));
 assert.ok(dedicated.includes("vars.FREIGHT_QA_BROKER_WINDOW == 'task25-full'"));
 assert.doesNotMatch(dedicated,/event_name == 'schedule'/);
 assert.match(probeJob,/vars\.FREIGHT_QA_BROKER_WINDOW != ''/);
 assert.match(probeJob,/Persist cleanup intent before any live request/);
 assert.ok(realCondition?.includes("vars.FREIGHT_QA_BROKER_WINDOW == ''"));
 const maintenance=source.slice(source.indexOf('  maintenance-rehearsal:\n')).split('\n    steps:')[0];
 assert.match(maintenance,/^    needs: mac-prehost-admission$/m);
 assert.match(maintenance,/^    if: needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != '' && \(vars\.FREIGHT_QA_BROKER_WINDOW == '' && inputs\.initialize_standard_owner != true/m);
});


test('compact manual QA menu validates diagnostic mode and source IDs before credentials',()=>{
 const step=blocks.find(b=>b.startsWith('name: Validate diagnostic selection before credentials'));
 const source=step?.match(/<<'JS'\n([\s\S]*?)\n          JS/)?.[1];
 assert.ok(source);
 const run=(mode,first='',second='')=>spawnSync(process.execPath,['--input-type=module','-e',source],{encoding:'utf8',env:{...process.env,DIAGNOSTIC_MODE:mode,SOURCE_RUN_ID:first,SECOND_RUN_ID:second}});
 for(const mode of ['','none','cleanup','security','remaining','legacy_retry','maintenance','cabinets','published_root'])assert.equal(run(mode).status,0,mode);
 for(const mode of ['retry','performance']){assert.equal(run(mode,'123').status,0);assert.notEqual(run(mode).status,0);assert.notEqual(run(mode,'123','456').status,0);}
 assert.equal(run('cumulative','123','456').status,0);
 for(const args of [['cumulative','123','123'],['cumulative','123',''],['none','123'],['none','','456'],['unknown'],['infrastructure'],['legacy_polling'],['carrier_history'],['retry','abc']])assert.notEqual(run(...args).status,0,args.join(':'));
 assert.ok(workflow.includes("(inputs.diagnostic_mode == 'retry') && inputs.source_run_id"));
 assert.ok(workflow.includes("(inputs.diagnostic_mode == 'performance') && inputs.source_run_id"));
 assert.ok(workflow.includes("(inputs.diagnostic_mode == 'cumulative') && inputs.source_run_id"));
 assert.ok(workflow.includes("(inputs.diagnostic_mode == 'cumulative') && inputs.second_run_id"));
});

test('standard QA denies retired-smoke malformed login without issuing credentials',async()=>{
 const {verifyMalformedQaLogin}=await import('./helpers/qa-malformed-login.mjs');
 let calls=0;
 const denial={status:400,setCookiePresent:false,data:{error:'Invalid login'}};
 assert.deepEqual(await verifyMalformedQaLogin(async(route,body,token,options)=>{
  calls++;
  assert.equal(route,'/api/auth');
  assert.equal(body.action,'login');
  assert.deepEqual([body.login,body.password],['qa-invalid-format@example.invalid','synthetic-non-credential']);
  assert.equal(token,undefined);
  assert.deepEqual(options,{redirect:'error'});
  return denial;
 }),{result:'PASS',status:400,sessionCredentialIssued:false});
 assert.equal(calls,1);
 for(const edit of [
  {status:200},{status:401},{setCookiePresent:true},{setCookiePresent:undefined},
  {data:null},{data:[]},{data:{}},{data:{ok:true,error:'x'}},
  {data:{error:'x',sessionToken:'not-a-real-credential'}},{data:{error:'x',sessionToken:null}}
 ])await assert.rejects(verifyMalformedQaLogin(async()=>({...denial,...edit})),/QA_MALFORMED_LOGIN_NOT_DENIED/);
 await assert.rejects(verifyMalformedQaLogin(async()=>{throw Error('mock transport error');}),/mock transport error/);
});

import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {integrationCommand} from '../scripts/release/run-locked-backend-integration.mjs';
import {rejectRetiredPromotion} from '../scripts/release/production-promotion-audit.mjs';
import {readLock} from '../scripts/release/locked-release.mjs';
test('standard integration wrapper verifies exact checkout and calls unchanged test paths only',()=>{
 const cwd=mkdtempSync(join(tmpdir(),'freight-locked-wrapper-'));
 try{
  const git=(...args)=>execFileSync('git',['-C',cwd,...args],{encoding:'utf8'}).trim();
  git('init','-q');git('-c','user.name=Offline QA','-c','user.email=offline@example.invalid','commit','--allow-empty','-qm','synthetic');
  const head=git('rev-parse','HEAD');
  for(const name of ['final-settlement-integration.mjs','shipment-list-read-integration.mjs'])
   assert.deepEqual(integrationCommand(cwd,name,head),{cwd,args:['tests/'+name]});
  for(const name of ['unknown.mjs','../other.mjs','/tmp/other.mjs'])
   assert.throws(()=>integrationCommand(cwd,name,head),/UNKNOWN_BACKEND_INTEGRATION_TEST/);
  assert.throws(()=>integrationCommand(cwd,'final-settlement-integration.mjs','0'.repeat(40)),/LOCKED_BACKEND_SOURCE_MISMATCH/);
 }finally{rmSync(cwd,{recursive:true,force:true});}
});
test('retired candidate SHAs cannot be promoted even when mixed with a current counterpart',()=>{
 const current=readLock();assert.doesNotThrow(()=>rejectRetiredPromotion(current));
 for(const frontendSha of ['1ea6e81aa2557fe165af13d353891d4c124fdcdf','7216364ccf34c9e79f6e1d0ad4cb02bcd52d08eb'])
  assert.throws(()=>rejectRetiredPromotion({...current,frontendSha}),/RETIRED_PROMOTION_CANDIDATE/);
 for(const backendSha of ['fcde6f8915a788dc0548bcd013c6d0b120ec5b62','7be5b14eb4f64869f5a754d8428b066a16fa51d0','b19d1d0a358ddc0ff5b2ab7f672830c863c2555c'])
  assert.throws(()=>rejectRetiredPromotion({...current,backendSha}),/RETIRED_PROMOTION_CANDIDATE/);
});
test('retired dedicated API and browser flags fail closed before credential access',()=>{
 const api=spawnSync(process.execPath,['tests/task12-business-api.e2e.mjs','--fq-r01-only'],{encoding:'utf8',env:{PATH:process.env.PATH}});
 assert.notEqual(api.status,0); assert.match(api.stderr,/RETIRED_QA_DIAGNOSTIC_MODE/);
 const browser=readFileSync('tests/task12-isolated-browser.e2e.mjs','utf8');
 const gate=browser.indexOf("assert.notEqual(process.env.QA_FQ_R01_BROWSER,'true','RETIRED_QA_DIAGNOSTIC_MODE')");
 assert.ok(gate>0&&gate<browser.indexOf('const evidenceDir=')&&gate<browser.indexOf('const proofFile='));
 assert.doesNotMatch(browser,/rec\.fqR01|fq-r01-acceptance\.json/);
});
