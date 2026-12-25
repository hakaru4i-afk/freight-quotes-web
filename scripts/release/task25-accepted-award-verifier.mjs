import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

export const acceptedRun=Object.freeze({
 runId:'49088664975',attempt:'1',workflowSha:'fb3734854bc8088a7b6f607a5550b87db0005ac9',
 deployment:'ibclzdkxiozbzmniiygv_38fc05a6-19ab-4326-9738-e851fdd8a856_2',
 startedAt:Date.parse('2026-12-13T08:44:00Z'),endedAt:Date.parse('2026-12-13T08:51:35Z')
});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const paths={
 'isolated-rc':['510a19f2e59b9566dd7ae3af39e6f922468f41b40379317b93ad42288b1bfe03','b4378c1f294425dafac35c0c732e12cd8ddcd842817ee04acb5475957a4132be'],
 'nov14-published':['dd8471bf4f0b9b973a2553637ac5289183d82fb0e232484b4fc84f7d557fc2d6','3d52b901dd2713e3d8287ea7bb927dbaaa47676fae66f31fd89143ea87dcec09'],
 'map50-published':['97a41b8c741985ef2c80672803072b5e0ce36288750ff6183a24f9b59eb2beca','001aff38e2a7d77a42da1876e8b8298e4e57d98ff9280c382678f0095d116b7b']
};
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const orderRe=/^QA-(?:UI-\d+|NOV14-49020144603-1)$/;
const actorLogin='rc20261110-carrierb';

export function verifyAcceptedRun(run,jobs){
 assert.deepEqual([String(run.id),run.run_attempt,run.head_sha,run.head_branch,run.event,run.status,run.conclusion,run.repository?.full_name,run.head_repository?.full_name,run.path,run.actor?.id,run.triggering_actor?.id,Date.parse(run.run_started_at),Date.parse(run.updated_at)],
  [acceptedRun.runId,1,acceptedRun.workflowSha,'main','workflow_dispatch','completed','failure','hakaru4i-afk/freight-quotes-web','hakaru4i-afk/freight-quotes-web','.github/workflows/isolated-qa-oidc-browser.yml',349383214,349383214,acceptedRun.startedAt,acceptedRun.endedAt]);
 const real=jobs.filter(j=>j.name==='real-qa');assert.equal(real.length,1);
 for(const name of ['Verify real QA sessions and role identities','Close issued synthetic QA credentials and revoke their sessions','Verify revocation and remove private runner files']){
  assert.ok(real[0].steps.some(s=>s.name===name&&s.conclusion==='success'),'TASK25_AWARD_SOURCE_STEP_NOT_PASSED:'+name);
 }
}

export function verifyAcceptedReports(manifest,outcomes,readBytes,historicalRuntime,expectedOriginal,seeds) {
 const {startedAt,endedAt,...current}=acceptedRun;
 assert.deepEqual(manifest.current,current,'TASK25_AWARD_SOURCE_IDENTITY');
 assert.deepEqual(outcomes.current,current);
 assert.deepEqual(manifest.original,expectedOriginal);
 assert.deepEqual(outcomes.original,expectedOriginal);
 assert.deepEqual(outcomes.carried,manifest.carry);
 assert.equal(manifest.carry.length,11);
 assert.deepEqual([outcomes.cleanup?.sessions,outcomes.cleanup?.leases,outcomes.releaseAuthorized,outcomes.productionAuthorized],[0,0,false,false]);
 assert.deepEqual(['SELECTION','CARRIER_ACCEPT'].map(g=>outcomes.outcomes[g]),['success','success']);
 assert.deepEqual([historicalRuntime.frontendSha,historicalRuntime.backendSha,historicalRuntime.function,historicalRuntime.version,historicalRuntime.bundle],
 ['57fd98d54f3962551cfa94e00d4089b8187a9ce5','b6832573a74429cf3db7e40a269744cebf2e05dd','freight-api-qa-task25dec10',2,'5e4becb57031bd24d4b09a9e22caf1929b73e3181f77b3ea1219c58eec158dfe']);
 assert.equal(seeds.length,3);
 const files={};
 const awards=Object.entries(paths).map(([prefix,digests],index)=>{
  const checked=(suffix,hash,actor,scenario)=>{
   const file=prefix+'/browser-results-'+suffix+'.json', bytes=readBytes(file);
   assert.equal(sha(bytes),hash,'TASK25_AWARD_REPORT_CHANGED:'+file);
   const report=JSON.parse(bytes);
   assert.deepEqual([report.runId,report.runAttempt,report.frontendSha,report.backendSourceCommit,report.backendFunction,report.backendBundle,report.backendVersion,report.apiDeploymentId,report.scenario],
    [acceptedRun.runId,'1',historicalRuntime.frontendSha,historicalRuntime.backendSha,historicalRuntime.function,historicalRuntime.bundle,2,acceptedRun.deployment,scenario]);
   assert.deepEqual([report.frontendTransport,report.transport,report.mocks,report.immutableSource,report.sourceTreeDirty],['RUNNER_FROZEN_GIT','TLS_VERIFIED_REAL_HTTP',false,true,false]);
   const start=Date.parse(report.startedAt),end=Date.parse(report.completedAt);
   assert.ok(start>=startedAt&&end>=start&&end<=endedAt,'TASK25_AWARD_REPORT_TIME:'+file);
   assert.equal(report.roles.length,1);
   const [role]=report.roles;assert.deepEqual([role.actor,role.status],[actor,'PASS']);
   files[file]=hash;
   return {role,start,end};
  };
  const sel=checked('owner-select',digests[0],'owner','select');
  const accept=checked('carrierB-accept',digests[1],'carrierB','accept');
  assert.ok(accept.start>=sel.end,'TASK25_AWARD_PHASE_ORDER');
  const s=sel.role.selection,a=accept.role.acceptance;
  const {order,round}=seeds[index];
  assert.ok(orderRe.test(order)&&uuid.test(round)&&uuid.test(s.bidId)&&uuid.test(s.notificationId));
  assert.deepEqual([sel.role.createdOrder,s.round,accept.role.bidOrder,s.http,s.comparedBids,s.winnerActor,s.uniqueWinnerReadback,s.preselectionReadback,s.noAwardBeforeConfirmation,s.realIntakeClosed],
   [order,round,order,200,2,'carrierB',true,true,true,true]);
  assert.deepEqual([a.http,a.winner,a.loserDenied,a.vedDeniedBefore,a.vedAvailableAfter,a.state],[200,'carrierB',true,true,true,'in_progress']);
  return {prefix,order,round,bid:s.bidId,notification:s.notificationId,winner:'carrierB'};
 });
 for(const key of ['order','round','bid','notification'])assert.equal(new Set(awards.map(x=>x[key])).size,3);
 return {original:acceptedRun,files,awards,winner:'carrierB'};
}

export function acceptedFixtureSql(awards,progress=null){
 assert.equal(awards.length,3);
 for(const a of awards)assert.ok(orderRe.test(a.order)&&[a.round,a.bid,a.notification].every(x=>uuid.test(x))&&a.winner==='carrierB');
 const rows=awards.map(a=>`('${a.order}','${a.round}','${a.bid}','${a.notification}')`).join(',');
 const s='"freight_qa_task25dec10"';
 let state="st.status='in_progress'";
 let history=`NOT EXISTS(SELECT 1 FROM ${s}.shipment_departure_history h WHERE h.order_code=w.order_code AND NOT h.is_baseline)`;
 if(progress){
  assert.deepEqual([progress.runId,progress.attempt,progress.workflowSha],['49160711296','1','19ce9bba24cf2e0f51061255d46afecc2ef300b6'],'TASK25_AWARD_PROGRESS_SOURCE');
  assert.deepEqual(awards.map(x=>[x.prefix,x.order]),[
   ['isolated-rc','QA-UI-1797106183182'],['nov14-published','QA-NOV14-49020144603-1'],['map50-published','QA-UI-1797106660859'],
  ],'TASK25_AWARD_PROGRESS_FIXTURES');
  assert.ok(Number.isSafeInteger(progress.startedAt)&&Number.isSafeInteger(progress.endedAt)&&progress.startedAt<progress.endedAt,'TASK25_AWARD_PROGRESS_WINDOW');
  const bound=(column)=>`${column} BETWEEN '${new Date(progress.startedAt).toISOString()}'::timestamptz AND '${new Date(progress.endedAt).toISOString()}'::timestamptz`;
  state=`st.status=CASE WHEN w.order_code='${awards[1].order}' THEN 'completed' ELSE 'in_progress' END AND ${bound('st.changed_at')}`;
  history=`(SELECT count(*) FROM ${s}.shipment_departure_history h WHERE h.order_code=w.order_code AND NOT h.is_baseline)=CASE WHEN w.order_code='${awards[2].order}' THEN 0 ELSE 4 END
 AND NOT EXISTS(SELECT 1 FROM ${s}.shipment_departure_history h WHERE h.order_code=w.order_code AND NOT h.is_baseline AND
   ((h.award_id=w.award_id AND lower(h.created_by)='${actorLogin}' AND ${bound('h.recorded_at')}) IS NOT TRUE))`;
 }
 return `WITH wanted(order_code,round_id,bid_id,award_id) AS (VALUES ${rows})
 SELECT (SELECT count(*)::int FROM wanted w JOIN ${s}.requests r ON r.order_code=w.order_code AND r.round_id::text=w.round_id
 JOIN ${s}.offer_selections sel ON sel.order_code=w.order_code AND sel.round_id::text=w.round_id AND sel.bid_id::text=w.bid_id AND sel.notification_id::text=w.award_id
 JOIN ${s}.notifications n ON n.id=sel.notification_id AND n.round_id=sel.round_id AND lower(n.recipient)='${actorLogin}'
 JOIN ${s}.shipment_task2_state st ON st.order_code=r.order_code AND st.award_id=sel.notification_id AND ${state} AND lower(st.carrier_login)='${actorLogin}'
 WHERE (SELECT count(*) FROM ${s}.offer_selections x WHERE x.order_code=w.order_code OR x.round_id::text=w.round_id)=1
 AND ${history}) AS accepted`;
}
