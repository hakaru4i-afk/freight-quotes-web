import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';

// Read the actual immutable request deadline once, wait locally, then verify
// the server closed the intake. Never infer closure from the runner clock.
export async function awaitClosedIntake({read,round,limitMs,now=Date.now,wait=sleep}){
 const limit=now()+limitMs;
 assert.ok(Number.isFinite(limitMs)&&limitMs>0);
 const check=payload=>{
  assert.equal(payload?.request?.round_id,round,'QA_INTAKE_ROUND_CHANGED');
  assert.equal(payload.request.lifecycle_state,'active','QA_INTAKE_STATE_CHANGED');
  return payload;
 };
 let current=check(await read());
 if(current.closed===true)return current;
 const deadlineText=current.request.deadline;
 assert.match(deadlineText,/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/,'QA_INTAKE_DEADLINE_INVALID');
 const deadline=Date.parse(deadlineText.replace(' ','T')+'+03:00');
 assert.ok(Number.isFinite(deadline)&&deadline<=limit,'QA_INTAKE_DEADLINE_OUTSIDE_WINDOW');
 // At most two more authorized reads, including a 3s bounded clock-skew check.
 for(const at of [deadline+500,deadline+3500]){
  if(now()>=limit)break;
  const delay=Math.max(0,Math.min(at,limit)-now());
  if(delay)await wait(delay);
  current=check(await read());
  assert.equal(current.request.deadline,deadlineText,'QA_INTAKE_DEADLINE_CHANGED');
  if(current.closed===true)return current;
 }
 throw Error('QA_INTAKE_NOT_CLOSED');
}
