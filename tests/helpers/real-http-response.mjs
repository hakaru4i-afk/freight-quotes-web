// Shared pacing of the actual isolated QA transport, never production.
export function createQaRequestBudget({maxInFlight=2,minStartGapMs=250}={}){
 if(!Number.isInteger(maxInFlight)||maxInFlight<1||!Number.isFinite(minStartGapMs)||minStartGapMs<0)throw new Error('INVALID_QA_REQUEST_BUDGET');
 const queue=[];let active=0,nextStart=0,timer=null,starting=false;
 function pump(){
  if(starting||timer!==null||active>=maxInFlight||!queue.length)return;
  const wait=nextStart-performance.now();
  if(wait>0){timer=setTimeout(()=>{timer=null;pump();},Math.ceil(wait));return;}
  const {task,signal,resolve,reject}=queue.shift();
  if(signal?.aborted){reject(signal.reason);pump();return;}
  starting=true;
  active++;
  Promise.resolve().then(()=>{
   starting=false;
   try {
    signal?.throwIfAborted();
    nextStart=performance.now()+minStartGapMs;
    return task();
   } finally {
    pump();
   }
  }).then(resolve,reject).finally(()=>{active--;pump();});
 }
 return (task,signal)=>new Promise((resolve,reject)=>{if(signal?.aborted){reject(signal.reason);return;}queue.push({task,signal,resolve,reject});pump();});
}
const isolatedBudget=createQaRequestBudget();
export function isIsolatedQaRequest(url){
 try{const u=new URL(url);return u.origin==='https://ibclzdkxiozbzmniiygv.supabase.co'&&/^\/functions\/v1\/freight-api-qa-(?:rc20261110|carrier124nov18)(?:\/|$)/.test(u.pathname);}catch{return false;}
}
export function withQaRequestBudget(url,task,signal){return isIsolatedQaRequest(url)?isolatedBudget(task,signal):task();}
// Consume the real network body before returning, including status-only denial
// checks. No response fixtures, retries, status rewriting or timeout changes.
export async function fetchComplete(url,options,onHeaders){
 return withQaRequestBudget(url,async()=>{
  const response=await fetch(url,options);onHeaders?.(response);
  const bytes=await response.arrayBuffer();
  return new Response([204,205,304].includes(response.status)?null:bytes,{
   status:response.status,statusText:response.statusText,headers:response.headers
  });
 },options?.signal);
}
