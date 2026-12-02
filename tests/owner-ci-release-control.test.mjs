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
