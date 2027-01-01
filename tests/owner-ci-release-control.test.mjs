import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const live=readFileSync('release/owner-portal-feedback-center-20261122.js','utf8');
const stage=readFileSync('test/portal-feedback-center-20261107.js','utf8');
const gate=live.match(/const isReleaseReady=.*?;\n/);
test('Published and candidate UI share the owner authorization condition',()=>{
 assert.equal(stage.match(/const isReleaseReady=.*?;\n/)?.[0],gate?.[0]);
});
test('Owner can prepare release after the task development checks pass',()=>{
 assert.ok(gate);
 const ctx={};runInNewContext(gate[0]+'\nglobalThis.ready=isReleaseReady;',ctx);
 const item={id:'id',status:'release'},done={decision:'accepted',step:'ready_for_review',checksPassed:true};
 assert.equal(ctx.ready(item,true,null,done),true);
 for(const a of [
 [item,false,null,done],
 [item,true,null,{step:'branch_awaiting_codex',checksPassed:false}],
 [item,true,null,{step:'codex_writing',checksPassed:true}],
 [item,true,null,{step:'ready_for_review',checksPassed:false}],
 [item,true,null,{...done,decision:'review_pending'}],
 [{...item,status:'completed'},true,null,done]
 ])assert.equal(ctx.ready(...a),false);
});
test('candidate submits an intent and links to the protected Owner workflow',()=>{
 assert.ok(stage.includes('data-pf="release-update"'));
 assert.ok(stage.includes("action:'release_update'"));
 assert.ok(stage.includes('/actions/workflows/owner-portal-release.yml'));
 assert.ok(stage.includes('<dt>task_id</dt>'));
 assert.ok(stage.includes('<dt>request_id</dt>'));
});

test('Owner sees confirmed production only for a successful exact run and attempt',()=>{
 const source=stage.slice(stage.indexOf('const releaseStageWords='),stage.indexOf('const codexErrorLabels='));
 const base={status:'published',stage:'verified-production',progress:100,runId:45678901234,runAttempt:2};
 for(const [byLang,published,backup,blocked] of [
  ['ru','Выпущено. Production проверен.','Создаётся резервная копия и проверяется восстановление.','Фактическая публикация не подтверждена.'],
  ['en','Released. Production has been verified.','Creating the backup and testing recovery.','The deployed release is unverified.'],
  ['zh','已发布，生产环境已验证。','正在创建备份并验证恢复。','尚未验证实际发布结果。'],
 ]){
  const context={byLang,releaseT:()=>({unstarted:'fallback'})};
  runInNewContext(source+'globalThis.describe=releaseProgressText;globalThis.confirmed=isPublicationConfirmed;',context);
  assert.equal(context.describe(base),published);
  assert.equal(context.describe({status:'in_progress',stage:'backup'}),backup);
  assert.equal(context.describe({status:'failed',reason:'PRODUCTION_READBACK_UNPROVEN'}),blocked);
  for(const edit of [{stage:'publishing-pages'},{progress:66},{runId:'45678901234'},{runAttempt:undefined}]){
   assert.equal(context.confirmed({...base,...edit}),false);
   assert.equal(context.describe({...base,...edit}),blocked);
  }
 }
 assert.match(stage,/acceptedPhase&&isConfirmed/);
 assert.doesNotMatch(stage,/runState\.status==='published'\)\);/);
});

test('pending Owner intent never appears as queued or published',()=>{
 const source=stage.slice(stage.indexOf('const releaseStageWords='),stage.indexOf('const codexErrorLabels='));
 const context={byLang:'en',releaseT:()=>({})};
 runInNewContext(source+'globalThis.describe=releaseProgressText;globalThis.isIntent=hasReleaseIntent;',context);
 const intent={status:'awaiting_owner',taskId:'a1b2c3d4-1111-4444-9999-aabbccddeeff',requestId:'e1f2a3b4-2222-4444-aabb-112233445566'};
 assert.equal(context.isIntent(intent),true);
 assert.equal(context.describe(intent),'Waiting for Owner approval in GitHub.');
 assert.equal(context.isIntent({...intent,requestId:'invalid id'}),false);
 assert.equal(context.isIntent({...intent,status:'queued'}),false);
});

test('passing a partial block is shown as incomplete in all languages and cannot be submitted',()=>{
 const start=stage.indexOf('const taskStatusLabels='),end=stage.indexOf('const readinessReasonKeys=',start);
 for(const [byLang,label] of [['ru','Проверки блока пройдены; задача ещё не завершена'],['en','Block checks passed; task scope incomplete'],['zh','阶段检查已通过，任务尚未完成']]){
  const ctx={byLang};runInNewContext(stage.slice(start,end)+'globalThis.status=taskStatusText;',ctx);
  assert.equal(ctx.status({step:'scope_incomplete',checksPassed:false}),label);
 }
 const gate=stage.split('\n').find(line=>line.includes('const canSubmit='));
 assert.ok(gate);const ctx={item:{status:'in_progress'},execution:{decision:'in_progress',step:'scope_incomplete',checksPassed:false}};
 runInNewContext(gate+'globalThis.submit=canSubmit;',ctx);assert.equal(ctx.submit,false);
});

test('exact portal intent needs every SHA and supports an explicit confirmation without visiting GitHub',()=>{
 const source=stage.slice(stage.indexOf('const releaseStageWords='),stage.indexOf('const codexErrorLabels='));
 const ctx={byLang:'en',releaseT:()=>({})};
 runInNewContext(source+'globalThis.exact=hasExactReleaseIntent;globalThis.describe=releaseProgressText;',ctx);
 const intent={status:'awaiting_owner',taskId:'a1b2c3d4-1111-4444-9999-aabbccddeeff',requestId:'e1f2a3b4-2222-4444-aabb-112233445566',frontendSha:'a'.repeat(40),backendSha:'b'.repeat(40),workflowSha:'c'.repeat(40)};
 assert.equal(ctx.exact(intent),true);
 assert.equal(ctx.describe(intent),'Confirm the exact pair in the Owner portal.');
 assert.equal(ctx.exact({...intent,workflowSha:undefined}),false);
 assert.match(ctx.describe({...intent,status:'dispatch_unknown'}),/duplicate dispatch is blocked/);
 assert.match(stage,/prepareExact:true/);
 assert.match(stage,/window\.confirm\(exactReleaseWords/);
 assert.match(stage,/confirmPublish:true,requestId:pair\.requestId,frontendSha:pair\.frontendSha,backendSha:pair\.backendSha,workflowSha:pair\.workflowSha/);
 assert.match(stage,/void runExactRelease\(item\)/);
});


test('Owner exact release button executes the real handler with confirmation, cancel, stale and uncertain cases without network or publication',async()=>{
 const source=stage.slice(stage.indexOf('async function runExactRelease(item)'),stage.indexOf('async function runAction(payload)'));
 assert.ok(source.includes('confirmPublish:true'));
 const item={id:'a1b2c3d4-1111-4444-9999-aabbccddeeff',status:'release'};
 const pair={taskId:item.id,requestId:'e1f2a3b4-2222-4444-aabb-112233445566',frontendSha:'a'.repeat(40),backendSha:'b'.repeat(40),workflowSha:'c'.repeat(40),status:'awaiting_owner'};
 const helpers=stage.slice(stage.indexOf('const releaseStageWords='),stage.indexOf('const codexErrorLabels='));
 const readiness=stage.match(/const isReleaseReady=.*?;\n/)[0];
 for(const byLang of ['ru','en','zh']){
  for(const scenario of ['confirm','cancel','invalid-sha','changed-task','uncertain','duplicate','not-owner','not-ready']){
   const calls=[],dialogs=[];let refreshes=0;
   const ctx={byLang,busy:false,error:'',message:'',selected:item.id,data:{owner:scenario!=='not-owner'},releaseReadiness:null,
    executionByFeedback:new Map([[item.id,{decision:'accepted',step:'ready_for_review',checksPassed:scenario!=='not-ready'}]]),
    releaseRun:{},render:()=>{},refreshReleaseProgress:async()=>{refreshes++;},releaseT:()=>({}),t:()=>({error:'Error'}),
    window:{confirm:message=>{dialogs.push(message);return scenario!=='cancel';}},
    apiCall:async(method,body)=>{
     assert.equal(method,'post');calls.push(JSON.parse(JSON.stringify(body)));
     if(body.prepareExact){
      if(scenario==='changed-task')return {release:{...pair,taskId:'wrong'}};
      if(scenario==='invalid-sha')return {release:{...pair,workflowSha:'bad'}};
      if(scenario==='duplicate')return {release:{...pair,status:'queued'}};
      return {release:pair};
     }
     assert.equal(body.confirmPublish,true);
     return {release:{...pair,status:scenario==='uncertain'?'dispatch_unknown':'queued'}};
    }};
   runInNewContext(readiness+helpers+source+'globalThis.run=runExactRelease;',ctx);
   await ctx.run(item);
   assert.equal(ctx.busy,false,scenario);
   if(['not-owner','not-ready'].includes(scenario)){assert.equal(calls.length,0);assert.equal(dialogs.length,0);continue;}
   assert.deepEqual(calls[0],{action:'release_update',id:item.id,expectedStatus:'release',prepareExact:true});
   if(['confirm','uncertain'].includes(scenario)){
    assert.equal(dialogs.length,1);
    for(const sha of [pair.frontendSha,pair.backendSha,pair.workflowSha])assert.ok(dialogs[0].includes(sha));
    assert.equal(calls.length,2);
    assert.deepEqual(calls[1],{action:'release_update',id:item.id,expectedStatus:'release',confirmPublish:true,requestId:pair.requestId,frontendSha:pair.frontendSha,backendSha:pair.backendSha,workflowSha:pair.workflowSha});
    assert.equal(ctx.releaseRun.status,scenario==='uncertain'?'dispatch_unknown':'queued');
   }else{
    assert.equal(calls.length,1);
    assert.equal(dialogs.length,scenario==='cancel'?1:0);
   }
   assert.notEqual(ctx.releaseRun.status,'published');
  }
 }
});

test('owner polling reads fresh release status, drops stale responses and never fabricates progress',async()=>{
 const source=stage.slice(stage.indexOf('async function refreshReleaseProgress()'),stage.indexOf('async function runGithubHandoff'));
 const pending=[],renders=[];
 const a={id:'task-a',status:'release'},b={id:'task-b',status:'release'};
 const ctx={data:{owner:true,items:[a,b]},selected:a.id,publishedTask:{taskId:'',evidence:null},releaseRun:{},releaseProgressRequest:0,refreshLockedQa:async()=>{},issue173Published:()=>false,api:'/api/portal-feedback',render:()=>renders.push(true),
 fetch:(url,options)=>new Promise(resolve=>pending.push({url,options,resolve}))};
 runInNewContext(source+'globalThis.refresh=refreshReleaseProgress;',ctx);
 const old=ctx.refresh();
 assert.match(pending[0].url,/releaseProgress=task-a$/);
 ctx.selected=b.id;
 const current=ctx.refresh();
 assert.match(pending[1].url,/releaseProgress=task-b$/);
 assert.equal(pending[1].options.cache,'no-store');
 pending[1].resolve({ok:true,json:async()=>({ok:true,release:{taskId:b.id,status:'in_progress',progress:33,workflowSteps:{pass:3,total:8}}})});
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(pending[2].url,/publishedEvidence=task-b$/);
 pending[2].resolve({ok:true,json:async()=>({ok:true,evidence:null})});
 await current;
 pending[0].resolve({ok:true,json:async()=>({ok:true,release:{taskId:a.id,status:'published',progress:100}})});
 await old;
 assert.equal(ctx.releaseRun.taskId,b.id);assert.equal(ctx.releaseRun.progress,33);assert.equal(renders.length,1);
 const bad=ctx.refresh();pending[3].resolve({ok:false,status:503,json:async()=>({ok:false,error:'unavailable'})});
 await bad;assert.equal(ctx.releaseRun.status,'unknown');assert.equal(ctx.releaseRun.progress,undefined);
});
test('Owner cabinet never polls; explicit selection still reads readiness and progress',()=>{
 assert.doesNotMatch(stage,/\bsetInterval\(/);
 assert.doesNotMatch(stage,/addEventListener\(["'](?:focus|visibilitychange|online)["']/);
 const selection=stage.slice(stage.indexOf('if(id){selected=id;render();'),stage.indexOf('if(id){selected=id;render();')+420);
 assert.ok(selection.startsWith('if(id){selected=id;render();'));
 assert.match(selection,/void refreshReleaseReadiness\(\);void refreshReleaseProgress\(\)/);
});
test('progress counts reject incomplete totals instead of falsely displaying 100 percent',()=>{
 const source=stage.slice(stage.indexOf('function verifiedCountsMarkup'),stage.indexOf('function taskPriorityQueueOrder'));
 const ctx={esc:x=>String(x)};
 runInNewContext(source+'globalThis.markup=verifiedCountsMarkup;',ctx);
 const base={pass:5,fail:1,skip:2,blocked:1,running:2,pending:1,cancelled:0,total:12};
 const html=ctx.markup(base,'QA');
 assert.match(html,/5\/12/);assert.match(html,/SKIP 2/);assert.match(html,/RUNNING 2/);assert.match(html,/value="5" max="12"/);
 assert.equal(ctx.markup({...base,total:5},'QA'),'');
 assert.equal(ctx.markup({...base,pass:12},'QA'),'');
});

test('QA button exercises real handlers and rejects stale, unauthorized and unverified outcomes',async()=>{
 const functions=stage.slice(stage.indexOf('async function refreshLockedQa()'),stage.indexOf('async function refreshReleaseProgress()'));
 const eligibility=stage.slice(stage.indexOf('function qaEligible('),stage.indexOf('function lockedQaMarkup('));
 const item={id:'task-a',status:'release'},other={id:'task-b',status:'release'};
 const done={decision:'accepted',checksPassed:true};
 for(const scenario of ['queued','duplicate','non-owner','not-ready','unknown','false-publication','changed-task']){
  const calls=[],requests=[];
  const ctx={data:{owner:scenario!=='non-owner',items:[item,other]},selected:item.id,
   executionByFeedback:new Map([[item.id,scenario==='not-ready'?{...done,checksPassed:false}:done],[other.id,done]]),
   lockedQa:{taskId:item.id,status:scenario==='duplicate'?'queued':scenario==='unknown'?'unknown':'not_started'},lockedQaSeq:0,attemptedQaContinuations:new Set(),busy:false,error:'',
   render:()=>{},t:()=>({error:'Error'}),api:'/api/portal-feedback',
   apiCall:async(method,body)=>{
    calls.push(JSON.parse(JSON.stringify(body)));assert.equal(method,'post');
    if(scenario==='changed-task')ctx.selected=other.id;
    return {qa:{taskId:item.id,status:'queued',releaseAuthorized:scenario==='false-publication'}};
   },
   fetch:async(url,options)=>{
    requests.push(url);assert.equal(options.cache,'no-store');
    return {ok:true,json:async()=>({ok:true,qa:{taskId:ctx.selected,status:'queued',releaseAuthorized:false}})};
   }};
  runInNewContext(eligibility+functions+'globalThis.start=startLockedQa;globalThis.refresh=refreshLockedQa;',ctx);
  await ctx.start(item);await new Promise(resolve=>setImmediate(resolve));
  if(['duplicate','non-owner','not-ready','unknown'].includes(scenario)){assert.equal(calls.length,0);continue;}
  assert.deepEqual(calls,[{action:'start_locked_qa',id:item.id,expectedStatus:'release',autoContinue:true}]);
  assert.equal(ctx.busy,false);
  if(scenario==='false-publication')assert.match(ctx.error,/QA_DISPATCH_UNVERIFIED/);
  if(scenario==='changed-task')assert.equal(ctx.lockedQa.taskId,other.id);
  assert.notEqual(ctx.lockedQa.status,'published');
 }
});

test('visible QA card only observes continuation, never dispatches a second QA',async()=>{
 const functions=stage.slice(stage.indexOf('async function refreshLockedQa()'),stage.indexOf('async function refreshReleaseProgress()'));
 const eligibility=stage.slice(stage.indexOf('function qaEligible('),stage.indexOf('function lockedQaMarkup('));
 const item={id:'task-a',status:'release'},done={decision:'accepted',checksPassed:true};
 const base={taskId:item.id,requestId:'a1b2c3d4-1111-4444-9999-aabbccddeeff',status:'failed',runId:123,runAttempt:2,continuations:0,autoContinue:true,releaseAuthorized:false,continuationAvailable:{action:'RETRY',runId:123,attempt:2}};
 for(const edit of [{},{releaseAuthorized:true},{autoContinue:false},{continuations:2},{status:'unknown'},{continuationAvailable:{action:'RETRY',runId:123,attempt:1}},{continuationAvailable:{action:'FULL',runId:123,attempt:2}}]){
  const calls=[];
  const q={...base,...edit},ctx={data:{owner:true,items:[item]},selected:item.id,
   executionByFeedback:new Map([[item.id,done]]),lockedQa:{},lockedQaSeq:0,attemptedQaContinuations:new Set(),busy:false,error:'',
   render:()=>{},t:()=>({error:'Error'}),api:'/api/portal-feedback',
   apiCall:async(method,body)=>{calls.push(JSON.parse(JSON.stringify(body)));return {qa:{taskId:item.id,status:'queued',releaseAuthorized:false}};},
   fetch:async()=>({ok:true,json:async()=>({ok:true,qa:q})})};
  runInNewContext(eligibility+functions+'globalThis.refresh=refreshLockedQa;',ctx);
  await ctx.refresh();await new Promise(resolve=>setImmediate(resolve));await ctx.refresh();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.length,0);
 }
});

test('normal Owner QA uses the existing protected route without the abandoned local diagnostic job',()=>{
 const workflow=readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8');
 assert.doesNotMatch(workflow,/^  local-owner-qa:/m);
 const real=workflow.slice(workflow.indexOf('  real-qa:\n')).split(/\n  [a-z][a-z0-9-]*:\n/,1)[0];
 assert.ok(real.startsWith('  real-qa:'));
 assert.match(real,/environment: isolated-qa/);
 assert.ok(real.includes("github.ref == 'refs/heads/main'"));
 assert.ok(real.includes("github.actor == 'hakaru4i-afk'"));
 assert.ok(real.includes("github.triggering_actor == 'hakaru4i-afk'"));
 assert.equal(workflow.match(/^  group: (.+)$/m)?.[1],
  "${{ inputs.diagnostic_mode == 'owner_472_native_ack_courier' && format('owner-472-ack-courier-{0}', inputs.source_run_id) || 'owner-portal-production-release' }}");
 assert.match(workflow,/^  cancel-in-progress: false$/m);
 assert.ok(real.includes("inputs.diagnostic_mode != 'owner_472_native_ack_courier'"));
});

test('candidate owner uses the standard classification contract, with no second write on failure',async()=>{
 const labels=stage.slice(stage.indexOf('const classificationLabels='),stage.indexOf('function visibleFeedbackItems'));
 const handoff=stage.slice(stage.indexOf('async function runGithubHandoff'),stage.indexOf('function developmentChatPrompt'));
 const item={id:'task-id',release_date:'2026-12-30'};
 for(const byLang of ['ru','en','zh']){
  const calls=[];
  let reject=false;
  const entry={register:'developments',recordId:'item-1',taskClassification:{category:'D',priority:'P0'},taskClassificationRecommendation:{category:'C'}};
  const context={byLang,busy:false,handoffBusy:false,error:'',message:'',data:{owner:true},executionByFeedback:new Map([[item.id,entry]]),render:()=>{},
   fetchExecutions:async()=>{},load:async()=>{},t:()=>({error:'Error'}),esc:String,ownerHandoffError:String,
   fetch:async(path,options)=>{assert.equal(path,'/api/owner-register-execution');calls.push(JSON.parse(options.body));return {ok:!reject,json:async()=>reject?{error:'Unknown action'}:{ok:true}};}
  };
  runInNewContext(labels+handoff+'globalThis.save=saveTaskClassification;globalThis.start=runGithubHandoff;globalThis.fields=taskClassificationFields;globalThis.summary=taskClassificationSummary;',context);
  assert.match(context.fields(entry),/value="D" selected/);
  assert.match(context.fields(entry),/value="P0" selected/);
  assert.match(context.summary(entry),/P0 —/);
  assert.doesNotMatch(context.summary(entry),/5–10|10–15|15–30|30–45|45–60/);
  const classification={category:'G',priority:'P4'};
  const common={register:'developments',recordId:'item-1'};
  await context.save(item,classification);
  await context.start(item,'2026-12-30',classification);
  assert.deepEqual(calls,[
   {action:'configure_task_classification',...common,taskClassification:classification},
   {action:'start',...common,deadline:'2026-12-30',taskClassification:classification},
   {action:'dispatch',...common}
  ]);
  calls.length=0; reject=true;
  await context.start(item,'2026-12-30',classification);
  assert.deepEqual(calls,[{action:'start',...common,deadline:'2026-12-30',taskClassification:classification}]);
  assert.match(context.error,/Unknown action/);
 }
});

test('finalized native dispatch shows the matching GitHub receipt without starting development',()=>{
 const labels=stage.slice(stage.indexOf('const taskStatusLabels='),stage.indexOf('function validBackendEvidence('));
 const status=stage.slice(stage.indexOf('function nativeDispatchReceiptUrl('),stage.indexOf('const readinessReasonKeys='));
 const choices=stage.slice(stage.indexOf(' const nativeDispatchFinalized='),stage.indexOf(' const deadlineStage=deadlineState(item,execution)'));
 const panel=stage.slice(stage.indexOf(' const progressPanel='),stage.indexOf(' const words=byLang',stage.indexOf(' const progressPanel=')));
 const url='https://github.com/hakaru4i-afk/freight-quotes-web/actions/runs/47201';
 const accepted={step:'native_dispatch_finalized',dispatchStatus:'dispatched',decision:'in_progress',codexStatus:'not_started',progress:0,
  githubRunId:47201,githubRunUrl:url};
 const view=(byLang,execution)=>{
  const ctx={byLang,execution,archived:false,alreadyPublished:false,publishedProof:null,data:{owner:true},esc:String,
   validBackendEvidence:()=>false,backendEvidenceMarkup:()=>'',verifiedCountsMarkup:()=>'',classificationText:()=>[]};
  runInNewContext(labels+status+choices+panel+'globalThis.view={handoff,githubHandoffReady,progressText,progressPanel};',ctx);
  return ctx.view;
 };
 for(const [lang,status,receipt] of [['ru','Отправка подтверждена. Разработка ещё не началась.','Квитанция GitHub'],
  ['en','Dispatch verified. Development has yet to start.','GitHub receipt'],['zh','发送已验证。开发尚未开始。','GitHub 回执']]){
  const confirmed=view(lang,accepted);
  assert.equal(confirmed.progressText,status);
  assert.ok(confirmed.progressPanel.includes(`href="${url}"`));
  assert.ok(confirmed.progressPanel.includes(receipt));
  assert.equal(confirmed.handoff,false);
  assert.equal(confirmed.githubHandoffReady,false);
 }
 for(const tamper of [{githubRunUrl:url+'1'},{githubRunId:'47201'},{codexStatus:'codex_writing'},{progress:10},{dispatchStatus:'pending'}]){
  const rejected=view('en',{...accepted,...tamper});
  assert.equal(rejected.progressText,'Waiting for GitHub confirmation');
  assert.doesNotMatch(rejected.progressPanel,/href=/);
  assert.equal(rejected.handoff,false);
  assert.equal(rejected.githubHandoffReady,false);
 }
 assert.equal(view('en',{...accepted,step:'task_queued',dispatchStatus:'pending'}).handoff,true);
});
