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
