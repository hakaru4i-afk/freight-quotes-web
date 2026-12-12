import {task25} from '../../scripts/release/locked-qa-task25.mjs';
const hash=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const packageNames=['deno.json','index.ts','locked-qa-task25.mjs','policy.mjs'];

export function brokerRuntimeId(broker){
 if(broker?.project!==task25.project||broker.slug!==task25.broker||!uuid.test(broker.id)||
  !Number.isSafeInteger(broker.version)||broker.version<1||!hash.test(broker.bundle)||
  !broker.hashes||JSON.stringify(Object.keys(broker.hashes).sort())!==JSON.stringify(packageNames)||
  !packageNames.every(k=>hash.test(broker.hashes[k])))throw Error('TASK25_QA_BROKER_RECEIPT_INVALID');
 return [task25.project,broker.id,broker.version].join('_');
}

export async function exactBrokerAction({action,expected,invoke,readback}){
 if(!['issue','finish','expire_fixture_deadline'].includes(action))throw Error('TASK25_QA_BROKER_ACTION_INVALID');
 const original=brokerRuntimeId(expected);
 let id=original, changed=false, result=await invoke(original);
 if(action==='finish'&&result.status===409&&result.data?.error==='QA_BROKER_REVISION_MISMATCH'){
  // An already-issued run can revoke only via independently re-attested identical
  // source bytes. It can never issue on a replacement or turn a drifted run green.
  const active=await readback();
  id=brokerRuntimeId(active);
  if(id===original||!packageNames.every(k=>active.hashes[k]===expected.hashes[k]))
   throw Error('TASK25_QA_BROKER_CLEANUP_BYTES_MISMATCH');
  changed=true;
  result=await invoke(id);
 }
 if(result.region!==task25.region)throw Error('TASK25_QA_BROKER_REGION_MISMATCH');
 if(result.ok&&result.data?.ok&&(result.data.qaDataSchema!==task25.schema||result.data.brokerDeploymentId!==id))
  throw Error('TASK25_QA_BROKER_IDENTITY_MISMATCH');
 return {...result,changed};
}
