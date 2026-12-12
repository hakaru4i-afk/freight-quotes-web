import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {readLock,requireCheck} from '../scripts/release/locked-release.mjs';
import {attestDedicated} from '../scripts/release/locked-qa-runtime.mjs';
import {assertTask25Health,matchesTask25Pair,task25,task25DeploymentFromReceipt} from '../scripts/release/locked-qa-task25.mjs';
import {task25Transport} from '../scripts/release/task25-qa-transport.mjs';
import {qaAuthRequest} from './helpers/qa-auth-request.mjs';
import {verifyProbeReceipt} from './qa-task25-probe-evidence.mjs';
import {verifyMalformedQaLogin} from './helpers/qa-malformed-login.mjs';

const repo='hakaru4i-afk/freight-quotes-web';
const owner='hakaru4i-afk';
const mode='task25_auth_diagnostic';
const schema='"'+task25.schema+'"';
const query=`SELECT
 (SELECT count(*)::int FROM ${schema}.sessions) AS sessions,
 (SELECT count(*)::int FROM ${schema}.ci_credential_leases
   WHERE NOT closed OR expires_at>clock_timestamp()) AS leases,
 (SELECT count(*)::int FROM storage.objects WHERE bucket_id='${task25.bucket}') AS objects,
 (SELECT count(*)::int FROM storage.buckets WHERE id='${task25.bucket}' AND NOT public) AS private_bucket,
 (SELECT count(*)::int FROM ${schema}.order_access WHERE order_code ~ '^QA-CI-[1-9][0-9]{0,17}-TASK25-PROBE$') AS pending_probe`;

async function requireZeroResidue(phase) {
 const token=process.env.FQ_TASK25_DB_READ_TOKEN;
 requireCheck(token,'TASK25_AUTH_READBACK_TOKEN_MISSING');
 const response=await fetch('https://api.supabase.com/v1/projects/'+task25.project+'/database/query/read-only',{
  method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({query}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)
 });
 requireCheck(response.ok,'TASK25_AUTH_READBACK_HTTP_FAILED');
 const rows=await response.json();
 const counts=rows?.[0];
 requireCheck(Array.isArray(rows)&&rows.length===1&&counts?.sessions===0&&counts.leases===0&&counts.objects===0&&
  counts.private_bucket===1&&counts.pending_probe===0,'TASK25_AUTH_RESIDUE_OR_STORAGE_UNVERIFIED');
 console.log('TASK25_AUTH_ZERO_RESIDUE',phase);
}

async function main() {
 const env=process.env;
 const lock=readLock();
 requireCheck(matchesTask25Pair(lock)&&env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===repo&&
  env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_WORKFLOW_REF===repo+'/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main'&&
  env.GITHUB_JOB==='task25-auth-diagnostic'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_RUN_ATTEMPT==='1'&&
  env.GITHUB_ACTOR===owner&&env.GITHUB_TRIGGERING_ACTOR===owner&&env.GITHUB_ACTOR_ID==='349383214'&&
  env.FREIGHT_QA_BROKER_WINDOW==='task25-full','TASK25_AUTH_PROTECTED_DISPATCH_REQUIRED');
 const {inputs}=JSON.parse(await readFile(env.GITHUB_EVENT_PATH,'utf8'));
 requireCheck(inputs?.diagnostic_mode===mode&&Object.entries(inputs).every(([key,value])=>
  key==='diagnostic_mode'||(['qa_request','source_run_id','second_run_id','broker_proof'].includes(key)&&value==='')),
  'TASK25_AUTH_UNEXPECTED_INPUT');
 const dir=await mkdtemp(join(tmpdir(),'task25-auth-diagnostic-'));
 const receipt=join(dir,'receipt.json'), pkg=join(dir,'package.json');
 const attest=(command,file)=>attestDedicated(command,'candidate-web','candidate-backend',pkg,file,lock);
 try {
  await attest('select-and-attest',receipt);
  const proof=JSON.parse(await readFile(receipt,'utf8'));
  const deployment=task25DeploymentFromReceipt(proof);
  const original=JSON.parse(await readFile(join(env.RUNNER_TEMP,'task25-auth-original-probe','task25-probe-result.json'),'utf8'));
  await verifyProbeReceipt(original,proof,'48977508228','b3c67b466beed06e8c974b718916db3cf23affc9');
  const send=task25Transport(proof,()=>null);
  const request=qaAuthRequest({dedicated:true,diagnostic:true,send});
  const health=await request('/health',null,undefined,{redirect:'error'});
  requireCheck(health.status===200,'TASK25_QA_HEALTH_UNAVAILABLE');
  assertTask25Health(health.data,deployment);
  await requireZeroResidue('before');
  try {
   const result=await verifyMalformedQaLogin(async (...args)=>{
    const observed=await request(...args);
    console.log('TASK25_AUTH_RESPONSE_SHAPE',JSON.stringify({
     status:observed.status,cookiePresent:observed.setCookiePresent,jsonParsed:observed.jsonParsed!==false
    }));
    return observed;
   },flags=>console.log('QA_MALFORMED_LOGIN_CONTRACT_FLAGS',JSON.stringify(flags)));
   console.log('TASK25_AUTH_CONTRACT',result.result);
  } finally {
   // Keep the readback independent of the HTTP result and of post-request attestation failures.
   try { await requireZeroResidue('after'); }
   finally { await attest('attest',join(dir,'after.json')); }
  }
 } finally { await rm(dir,{recursive:true,force:true}); }
}

// Avoid errors that could expose provider response bodies or headers.
main().catch(error=>{
 const code=typeof error?.message==='string'&&/^(?:TASK25_AUTH_[A-Z_]+|QA_MALFORMED_LOGIN_NOT_DENIED)$/.test(error.message)?
  error.message:'TASK25_AUTH_DIAGNOSTIC_FAILED';
 console.error(code);
 process.exitCode=1;
});
