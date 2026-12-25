import assert from 'node:assert/strict';

export const qaApiOrigin='https://hakaru4i-afk.github.io';

const identityFields=['runId','runAttempt','frontendSha','backendSourceCommit','backendBundle',
 'backendVersion','backendFunction','frontendTransport','environment','apiDeploymentId'];

// The selection phase must read a completed create receipt from this QA run.
export function ownerCreateFixture(create, current) {
 assert.equal(create?.scenario,'create','QA_OWNER_CREATE_PHASE_REQUIRED');
 for(const field of identityFields) {
  assert.equal(create[field],current[field],'QA_OWNER_CREATE_IDENTITY_MISMATCH:'+field);
 }
 const [owner]=create.roles??[];
 assert.equal(create.roles?.length,1,'QA_OWNER_CREATE_ACTOR_REQUIRED');
 assert.equal(owner?.actor,'owner','QA_OWNER_CREATE_ACTOR_REQUIRED');
 assert.equal(owner.status,'PASS','QA_OWNER_CREATE_MUST_PASS');
 assert.ok(typeof owner.createdOrder==='string'&&owner.createdOrder.trim(),'QA_OWNER_CREATE_ORDER_INVALID');
 assert.match(owner.publication?.round??'',/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,'QA_OWNER_CREATE_ROUND_INVALID');
 return {order:owner.createdOrder,round:owner.publication.round};
}

// Archived creation reports are checked against the runtime they observed.
export function continuedOwnerCreate(source) {
 const {original,runtime,report}=source;
 return ownerCreateFixture(report,{
  runId:original.runId,runAttempt:original.attempt,frontendSha:runtime.frontendSha,
  backendSourceCommit:runtime.backendSha,backendBundle:runtime.bundle,backendVersion:runtime.version,
  backendFunction:runtime.function,frontendTransport:runtime.frontendTransport,environment:'isolated-qa-rc20261110'
 });
}

export function publishSharedBrowserReport(actorName, report) {
 if(['matrix-retry','cabinet-smoke'].includes(report.scenario))return false;
 if(actorName!=='owner')return true;
 return ['create','select'].includes(report.scenario)&&report.roles.length===1&&report.roles[0].status==='PASS';
}
