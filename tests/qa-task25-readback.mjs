import {requireCheck} from '../scripts/release/locked-release.mjs';
import {task25} from '../scripts/release/locked-qa-task25.mjs';

export function cleanupReadbackSql(intent,fixture) {
 requireCheck(/^[1-9][0-9]{0,17}$/.test(intent.runId)&&/^[a-f0-9]{40}$/.test(intent.workflowSha)&&
  intent.attempt==='1'&&fixture.order==='QA-CI-'+intent.runId+'-TASK25-PROBE'&&
  /^documents\/[a-f0-9-]{36}$/.test(fixture.objectKey),'TASK25_PROBE_READBACK_SCOPE_REJECTED');
 const schema=task25.schema;
 return `SELECT
  (SELECT count(*)::int FROM "${schema}".order_documents WHERE order_code='${fixture.order}' OR object_key='${fixture.objectKey}') documents,
  (SELECT count(*)::int FROM "${schema}".order_access WHERE order_code='${fixture.order}') access,
  (SELECT count(*)::int FROM "${schema}".order_access WHERE order_code ~ '^QA-CI-[1-9][0-9]{0,17}-TASK25-PROBE$') "pendingProbe",
  (SELECT count(*)::int FROM storage.objects WHERE bucket_id='${task25.bucket}' AND name='${fixture.objectKey}') storage,
  (SELECT CASE WHEN count(DISTINCT a.user_id)=1 THEN count(s.user_id)::int ELSE -1 END
   FROM "${schema}".accounts a LEFT JOIN "${schema}".sessions s ON s.user_id=a.user_id WHERE a.login='rc20261110-owner' AND a.enabled=1) sessions,
  (SELECT count(*)::int FROM "${schema}".ci_credential_leases WHERE actor='owner' AND run_id='${intent.runId}'
   AND attempt=1 AND workflow_sha='${intent.workflowSha}' AND closed AND expires_at<=clock_timestamp()) lease`;
}

const endpoint='https://api.supabase.com/v1/projects/'+task25.project+'/database/query/read-only';
const requestIdPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const providerCodePattern=/^(?:[0-9A-Z]{5}|PGRST[0-9]{3})$/;

export function task25CleanupIsExact(counts,lease) {
 return Boolean(counts&&Object.keys(counts).sort().join(',')==='access,documents,lease,pendingProbe,sessions,storage'&&
  counts.lease===lease&&['access','documents','pendingProbe','sessions','storage'].every(k=>counts[k]===0));
}

// One constrained Management API call; only fixed status and validated identifiers may leave this module.
export async function inspectTask25Readback(intent,fixture,{token,fetcher=fetch}={}) {
 requireCheck(typeof token==='string'&&token.length>0,'TASK25_PROBE_READBACK_TOKEN_REQUIRED');
 const query=cleanupReadbackSql(intent,fixture);
 let response;
 try {
  response=await fetcher(endpoint,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
   headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({query})});
 } catch(error) {
  return {error:'TASK25_PROBE_READBACK_FAILED',
   diagnostic:{transport:error?.name==='TimeoutError'?'timeout':'network_error'}};
 }
 const diagnostic={httpStatus:response.status};
 for(const name of ['sb-request-id','x-request-id']){
  const value=response.headers.get(name);
  if(value&&requestIdPattern.test(value)){diagnostic.requestId=value;break;}
 }
 const body=await response.json().catch(()=>null);
 if(!response.ok){
  const code=body?.code??body?.error?.code;
  if(typeof code==='string'&&providerCodePattern.test(code))diagnostic.providerCode=code;
  return {error:'TASK25_PROBE_READBACK_FAILED',diagnostic};
 }
 if(!Array.isArray(body)||body.length!==1||!body[0]||typeof body[0]!=='object'||Array.isArray(body[0]))
  return {error:'TASK25_PROBE_READBACK_INVALID',diagnostic};
 return {error:null,diagnostic,counts:body[0]};
}

export async function requireTask25Readback(intent,fixture,{onDiagnostic,...options}={}) {
 const result=await inspectTask25Readback(intent,fixture,options);
 if(result.error){
  onDiagnostic?.(result.diagnostic);
  throw Error(result.error);
 }
 return result.counts;
}

export async function task25ReadbackBeforeMint(intent,fixture,readCleanup) {
 const counts=await readCleanup(intent,fixture,'preflight');
 requireCheck(task25CleanupIsExact(counts,0),'TASK25_PROBE_READBACK_PREFLIGHT_NOT_CLEAN');
}
