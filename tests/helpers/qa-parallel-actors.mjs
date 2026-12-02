// Bounded parallelism for independent read-only cabinet actors. Every actor
// gets its own browser context; a worker failure never drops a queued actor.
import assert from 'node:assert/strict';
export async function runActors(actors,run,{concurrency=1}={}){
 assert.ok(Array.isArray(actors)&&actors.length>0&&new Set(actors).size===actors.length,'INVALID_ACTOR_SET');
 assert.ok(Number.isInteger(concurrency)&&concurrency>=1&&concurrency<=3,'INVALID_ACTOR_CONCURRENCY');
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

// Do not parallelize a mixed-mode or partial-actor run. Unknown browser flags
// default to serial execution, and no non-published test gains concurrency.
export function cabinetParallelism(env,phase,actors){
 const safe=new Set(['QA_BROWSER_MATRIX','QA_BROWSER_PUBLISHED','QA_BROWSER_BACKEND_PROOF_FILE','QA_BROWSER_EVIDENCE_DIR','QA_BROWSER_ACTORS']);
 if(env.QA_BROWSER_MATRIX!=='true'||env.QA_BROWSER_PUBLISHED!=='true'||phase!=='cabinet-read'||actors.length<2||env.QA_BROWSER_ACTORS)return 1;
 if(Object.entries(env).some(([key,value])=>value&&((key.startsWith('QA_BROWSER_')&&!safe.has(key))||key.startsWith('QA_NOV14_')||key.startsWith('QA_MAP')||['QA_OWNER_REGISTERS','QA_EXPECT_TASK_FEED','QA_EXPECT_TASK_EXPANSION'].includes(key))))return 1;
 return 2;
}
