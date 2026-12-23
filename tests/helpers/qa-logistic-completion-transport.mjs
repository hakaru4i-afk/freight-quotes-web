// Test transport only: ordinary exact-pair isolated LOGISTIC_DOCUMENT.
// The pinned Backend's POST wraps db.begin; the command locks the order row
// FOR UPDATE, checks actor/task/file, and returns {ok:true,already:true}
// before writing a second completion event. Do not generalize to other POSTs.
import assert from 'node:assert/strict';
import {withQaRequestBudget} from './real-http-response.mjs';

export const RECOVERY_BACKEND='c013b4110fcb73cf3b351763e53ced872722018f';
export const RECOVERY_FRONTEND='57fd98d54f3962551cfa94e00d4089b8187a9ce5';
const endpoint='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110/api/task2';
const region='eu-central-1';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const isTransport=e=>e instanceof TypeError||['TimeoutError','AbortError'].includes(e?.name);
const safeName=e=>['TypeError','TimeoutError','AbortError','Error'].includes(e?.name)?e.name:'other';

export function exactLogisticCompletion(url,options,context){
 if(!context||context.backend!==RECOVERY_BACKEND||context.frontend!==RECOVERY_FRONTEND||context.actor!=='rc20261110-logistic'||!context.order?.startsWith('QA-UI-')||
    !uuid.test(context.taskId)||!uuid.test(context.fileId)||!context.awardId||!context.sourceId||!context.token)return false;
 try{
  const target=new URL(url),expected=new URL(endpoint);
  if(target.origin!==expected.origin||target.pathname!==expected.pathname||target.username||target.password||target.hash||
     target.searchParams.size!==1||target.searchParams.get('forceFunctionRegion')!==region||options.method!=='POST')return false;
  const h=new Headers(options.headers);
  if(!h.get('content-type')?.includes('application/json')||h.get('authorization')!=='Bearer '+context.token)return false;
  const b=JSON.parse(Buffer.from(options.body).toString('utf8'));
  return Object.keys(b).sort().join(',')==='action,order,taskId'&&b.action==='complete_task'&&b.order===context.order&&b.taskId===context.taskId;
 }catch{return false;}
}

// No extra calls in the successful path. Each attempt is capped from
// admission, including queue time. The total 20+8+20 seconds is below the
// existing 60-second browser wait; no timeout increase or generic write retry.
async function once(url,options,ms,{fetchImpl,timeoutSignal},state){
 const deadline=timeoutSignal(ms);
 const signal=options.signal?AbortSignal.any([options.signal,deadline]):deadline;
 let onAbort;
 const abort=new Promise((_,reject)=>{
  onAbort=()=>reject(signal.reason);
  if(signal.aborted)onAbort();else signal.addEventListener('abort',onAbort,{once:true});
 });
 const work=withQaRequestBudget(url,async()=>{
  signal.throwIfAborted();state.phase='await-headers';
  const response=await fetchImpl(url,{...options,signal,redirect:'manual'});
  state.httpStatus=response.status;state.phase='drain-body';
  if(response.status>=300&&response.status<400){await response.body?.cancel();throw Error('QA_LOGISTIC_RECOVERY_REDIRECT_FORBIDDEN');}
  if(response.body)await response.clone().arrayBuffer();
  return response;
 },signal);
 try{return await Promise.race([work,abort]);}
 finally{signal.removeEventListener('abort',onAbort);}
}

function exactReadback(s,c){
 assert.equal(s.ok,true,'QA_LOGISTIC_RECOVERY_READBACK_NOT_OK');
 assert.equal(s.addressedOnly,true,'QA_LOGISTIC_RECOVERY_NOT_ADDRESSED');
 assert.equal(s.role,'logistic');assert.equal(s.viewer,c.actor);
 assert.equal(s.shipment?.order_code,c.order);assert.equal(s.shipment?.award_id,c.awardId);assert.equal(s.shipment?.source_id,c.sourceId);
 const matching=s.tasks?.filter(t=>t.id===c.taskId)||[];
 assert.equal(matching.length,1,'QA_LOGISTIC_RECOVERY_TASK_IDENTITY');
 const t=matching[0];
 assert.equal(t.order_code,c.order);assert.equal(t.source_kind,'request');assert.equal(t.source_id,c.sourceId);assert.equal(t.award_id,c.awardId);
 assert.equal(t.task_type,'ved_request_logistic');assert.equal(t.assigned_role,'logistic');assert.equal(t.assigned_login,c.actor);
 assert.ok(['open','in_progress','completed'].includes(t.status),'QA_LOGISTIC_RECOVERY_TASK_STATUS');
 const fileIds=(t.payload?.files||[]).map(f=>typeof f==='string'?f:f.id);
 assert.deepEqual(fileIds,[c.fileId],'QA_LOGISTIC_RECOVERY_LINKED_FILE_MISMATCH');
 assert.equal(s.docs?.filter(f=>f.id===c.fileId&&f.actor===c.actor).length,1,'QA_LOGISTIC_RECOVERY_FILE_MISSING');
 return t.status;
}

export async function fetchLogisticCompletion(url,options,context,{fetchImpl=globalThis.fetch,timeoutSignal=ms=>AbortSignal.timeout(ms),onRecovery=()=>{}}={}){
 assert.ok(exactLogisticCompletion(url,options,context),'QA_LOGISTIC_RECOVERY_SCOPE');
 const deps={fetchImpl,timeoutSignal};
 const first={phase:'queue',httpStatus:null};
 try{return await once(url,options,20000,deps,first);}
 catch(error){
  if(!isTransport(error)||options.signal?.aborted||(first.httpStatus!==null&&first.httpStatus!==200))throw error;
  onRecovery({stage:'first-transport-failure',phase:first.phase,httpStatus:first.httpStatus,errorName:safeName(error)});
 }
 // Same authenticated actor, same order/award/task/file. Read only once.
 // A completed task remains eligible for an exact idempotent no-op receipt;
 // an open task is safe even if the previous transaction is still pending,
 // because the pinned backend serializes and checks completed under the lock.
 const check=new URL(endpoint);
 check.searchParams.set('order',context.order);check.searchParams.set('forceFunctionRegion',region);
 const auth=new Headers(options.headers);
 const inspect={phase:'queue',httpStatus:null};
 const response=await once(check.href,{method:'GET',headers:{Authorization:auth.get('authorization'),Origin:auth.get('origin')||'https://hakaru4i-afk.github.io'},signal:options.signal},8000,deps,inspect);
 assert.equal(response.status,200,'QA_LOGISTIC_RECOVERY_READBACK_HTTP');
 const taskStatus=exactReadback(await response.json(),context);
 onRecovery({stage:'verified-readback',httpStatus:response.status,taskStatus});
 // Same original bytes, URL, authorization; at most one recovery POST.
 const repeated={phase:'queue',httpStatus:null};
 const final=await once(url,options,20000,deps,repeated);
 onRecovery({stage:'recovery-response',httpStatus:final.status});
 // No synthetic HTTP success. The caller still requires actual HTTP 200,
 // exact task completion, unique audit event, and reads the real uploaded bytes.
 if(final.status===200){
  const body=await final.clone().json();
  assert.equal(body.ok,true,'QA_LOGISTIC_RECOVERY_FINAL_BODY');
  if(taskStatus==='completed')assert.equal(body.already,true,'QA_LOGISTIC_RECOVERY_EXPECTED_NOOP');
 }
 return final;
}
