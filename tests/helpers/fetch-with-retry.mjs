// Test-only retry of real transport; never replay an ambiguous write or change an HTTP status.
import {setTimeout as delay} from 'node:timers/promises';
import {isIsolatedQaRequest,withQaRequestBudget} from './real-http-response.mjs';
export async function fetchWithRetry(url,options={}, {fetchImpl=globalThis.fetch,sleep=delay}={}){
 const method=String(options.method||'GET').toUpperCase();
 const maxAttempts=['GET','HEAD','OPTIONS'].includes(method)?3:1;
 for(let attempt=1;attempt<=maxAttempts;attempt++){
  try{
   return await withQaRequestBudget(url,async()=>{
    const timeout=AbortSignal.timeout(60000);
    const signal=options.signal?AbortSignal.any([options.signal,timeout]):timeout;
    const response=await fetchImpl(url,{...options,signal});
    // Drain before releasing the shared QA slot, including writes. Never retry a write.
    if((maxAttempts>1||isIsolatedQaRequest(url))&&response.body)await response.clone().arrayBuffer();
    return response;
   },options.signal);
  }catch(error){
   const transient=error instanceof TypeError||['TimeoutError','AbortError'].includes(error?.name);
   if(!transient||options.signal?.aborted||attempt===maxAttempts)throw error;
   console.warn('[QA_HTTP_RETRY] '+method+' attempt '+attempt+'/'+maxAttempts+' '+error.name);
   await sleep(2000*attempt);
  }
 }
}
