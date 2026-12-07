// Bounded parallelism for independent read-only cabinet actors. Every actor
// gets its own browser context; a worker failure never drops a queued actor.
import assert from 'node:assert/strict';
export async function runActors(actors,run,{concurrency=1,diagnostic=false}={}){
 assert.ok(Array.isArray(actors)&&actors.length>0&&new Set(actors).size===actors.length,'INVALID_ACTOR_SET');
 assert.ok(Number.isInteger(concurrency)&&concurrency>=1&&concurrency<=(diagnostic===true?4:3),'INVALID_ACTOR_CONCURRENCY');
 const results=new Array(actors.length);let next=0;
 await Promise.all(Array.from({length:Math.min(actors.length,concurrency)},async()=>{
  while(next<actors.length){
   const i=next++;
   try{results[i]={status:'fulfilled',value:await run(actors[i])};}
   catch(reason){results[i]={status:'rejected',reason};}
  }
 }));
 const failures=results.filter(r=>r.status==='rejected');
 if(failures.length)throw new AggregateError(failures.map(r=>r.reason),'QA_ACTOR_EXECUTION_FAILED');
 return results.map(r=>r.value);
}

// Parallelize only reviewed, published, complete cabinet smoke or matrix
// modes. Unknown flags or a partial actor set never gain concurrency.
export function cabinetParallelism(env,phase,actors){
 const all=['owner','carrierA','carrierB','ved','logistic','supplier','supplierB','designer','content','purchasing','certification'];
 const matrix=env.QA_BROWSER_MATRIX==='true'&&phase==='cabinet-read'&&env.QA_BROWSER_SMOKE!=='true';
 const smoke=env.QA_BROWSER_SMOKE==='true'&&phase==='cabinet-smoke'&&env.QA_BROWSER_MATRIX!=='true';
 const denials=env.QA_BROWSER_PRIVATE_DENIALS==='true'&&env.QA_BROWSER_ALIGNMENT==='true'&&phase==='alignment'&&env.QA_BROWSER_MATRIX!=='true'&&env.QA_BROWSER_SMOKE!=='true'&&env.QA_BROWSER_ACTORS===all.slice(1).join(',')&&JSON.stringify(actors)===JSON.stringify(all.slice(1));
 const safe=new Set(['QA_BROWSER_MATRIX','QA_BROWSER_SMOKE','QA_BROWSER_PUBLISHED','QA_BROWSER_BACKEND_PROOF_FILE','QA_BROWSER_EVIDENCE_DIR','QA_BROWSER_ACTORS',...(denials?['QA_BROWSER_ALIGNMENT','QA_BROWSER_PRIVATE_DENIALS']:[])]);
 const complete=(matrix||smoke)&&!env.QA_BROWSER_ACTORS&&JSON.stringify(actors)===JSON.stringify(all);
 if((!complete&&!denials)||env.QA_BROWSER_PUBLISHED!=='true')return 1;
 if(Object.entries(env).some(([key,value])=>value&&((key.startsWith('QA_BROWSER_')&&!safe.has(key))||key.startsWith('QA_NOV14_')||key.startsWith('QA_MAP')||['QA_OWNER_REGISTERS','QA_EXPECT_TASK_FEED','QA_EXPECT_TASK_EXPANSION','QA_FQ_R01_BROWSER'].includes(key))))return 1;
 return 2;
}

 // Strict receipt for the ten non-Owner contexts. A successful child exit is
 // insufficient: prove the same run, exact actors, overlap and real denials.
export function verifyPrivateDenials(report,{runId,attempt,runtime}){
 const actors=['carrierA','carrierB','ved','logistic','supplier','supplierB','designer','content','purchasing','certification'];
 assert.equal(report.runId,runId);assert.equal(report.runAttempt,attempt);
 assert.equal(report.frontendSha,runtime.frontendSha);assert.equal(report.backendSourceCommit,runtime.sourceCommit);
 assert.equal(report.backendFunction,runtime.function);assert.equal(report.backendVersion,runtime.version);assert.equal(report.backendBundle,runtime.bundle);
 assert.equal(report.scenario,'alignment');assert.equal(report.actorConcurrency,2);
 assert.equal(report.mocks,false);assert.equal(report.transport,'TLS_VERIFIED_REAL_HTTP');assert.equal(report.sourceTreeDirty,false);assert.equal(report.immutableSource,true);
 assert.deepEqual(report.roles.map(r=>r.actor),actors);
 const events=[];
 for(const role of report.roles){
  assert.equal(role.status,'PASS');
  assert.deepEqual(role.alignment,{privateArchivesDenied:true,cooperationDenied:true,attachmentDenied:true,editorDenied:true});
  assert.ok(Number.isFinite(role.contextOpenedMs)&&Number.isFinite(role.contextClosedMs)&&role.contextOpenedMs>=0&&role.contextClosedMs>role.contextOpenedMs);
  events.push([role.contextOpenedMs,1],[role.contextClosedMs,-1]);
  const calls=report.calls.filter(c=>c.actor===role.actor);
  for(const [method,path] of [['GET','/api/engineering-registers?name=updates'],['GET','/api/partner-inquiries'],['GET','/api/process-models'],['POST','/api/process-models']])
   assert.ok(calls.some(c=>c.method===method&&c.path===path&&c.status===403),'MISSING_PRIVATE_DENIAL:'+role.actor+':'+method+':'+path);
  assert.ok(calls.some(c=>c.method==='GET'&&c.path.startsWith('/api/partner-inquiries/attachments/')&&c.status===403),'MISSING_ATTACHMENT_DENIAL:'+role.actor);
  assert.ok(calls.every(c=>!c.error&&!c.transportError),'PRIVATE_DENIAL_TRANSPORT_FAILURE');
 }
 events.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 let active=0,peak=0;for(const [,delta] of events){active+=delta;assert.ok(active>=0);peak=Math.max(peak,active);}
 assert.equal(active,0);assert.equal(peak,2,'PRIVATE_DENIAL_OVERLAP_REQUIRED');
 return {actors:actors.length,peakConcurrentContexts:peak,releaseAuthorized:false};
}
