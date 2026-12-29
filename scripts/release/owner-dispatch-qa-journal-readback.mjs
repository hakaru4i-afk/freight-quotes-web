const repository='hakaru4i-afk/freight-quotes-web';
const workflow=repository+'/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main';
const queryUrl='https://api.supabase.com/v1/projects/ibclzdkxiozbzmniiygv/database/query/read-only';
const phaseKey='task-classification-storage-version';
const epochKey='owner-dispatch-receiver-epoch:v1';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sha256=/^[a-f0-9]{64}$/;
const positive=value=>Number.isSafeInteger(value)&&value>0;
const insist=(valid,code)=>{if(!valid)throw Error('OWNER_DISPATCH_QA_JOURNAL_'+code);};
const exactFields=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===fields.length&&fields.every(field=>Object.hasOwn(value,field));

function authorize(env){
 insist(env?.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===repository&&env.GITHUB_REPOSITORY_ID==='1437417858'&&
  env.GITHUB_WORKFLOW_REF===workflow&&env.GITHUB_JOB==='isolated-owner-receiver-native-readback'&&
  env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
  env.GITHUB_ACTOR==='hakaru4i-afk'&&env.GITHUB_ACTOR_ID==='349383214'&&env.GITHUB_TRIGGERING_ACTOR===env.GITHUB_ACTOR&&
  env.RUNNER_ENVIRONMENT==='github-hosted'&&env.GITHUB_RUN_ATTEMPT==='1'&&/^[1-9][0-9]{0,15}$/.test(env.GITHUB_RUN_ID??'')&&
  positive(Number(env.GITHUB_RUN_ID))&&/^[a-f0-9]{40}$/.test(env.GITHUB_SHA??''),'CONTEXT_DENIED');
 const token=env.FQ_TASK25_DB_READ_TOKEN;
 insist(typeof token==='string'&&/^[A-Za-z0-9._~-]+$/.test(token)&&token.length<=4096,'CREDENTIAL_DENIED');
 return token;
}

async function boundedRows(response){
 insist(response.status===200||response.status===201,'READ_DENIED');
 const chunks=[];
 let bytes=0;
 try{
  for await(const chunk of response.body){
   bytes+=chunk.length;
   if(bytes>8192)throw Error('too large');
   chunks.push(chunk);
  }
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
 }catch{throw Error('OWNER_DISPATCH_QA_JOURNAL_RESPONSE_INVALID');}
}

function receiptFromRows(rows,key,{dispatchKey,runId,runAttempt,requestDigest}){
 const keys=new Set([phaseKey,epochKey,key]);
 insist(Array.isArray(rows)&&rows.length===keys.size&&rows.every(row=>exactFields(row,['key','value'])&&
  keys.has(row.key)&&typeof row.value==='string')&&new Set(rows.map(row=>row.key)).size===keys.size,'ROW_INVENTORY_MISMATCH');
 const values=new Map(rows.map(row=>[row.key,row.value]));
 const phase=values.get(phaseKey),epoch=values.get(epochKey);
 insist(['legacy','1'].includes(phase)&&/^[1-9][0-9]{0,15}$/.test(epoch),'GENERATION_NOT_ACTIVE');
 let journal;
 try{journal=JSON.parse(values.get(key));}catch{throw Error('OWNER_DISPATCH_QA_JOURNAL_ROW_INVALID');}
 insist(exactFields(journal,['state','nonce','digest','generation','runId','receiver'])&&journal.state==='accepted'&&
  typeof journal.nonce==='string'&&uuid.test(journal.nonce)&&journal.runId===runId&&journal.digest===requestDigest&&
  exactFields(journal.generation,['phase','epoch'])&&journal.generation.phase===phase&&journal.generation.epoch===epoch,
 'SENDER_ACK_MISMATCH');
 const receipt=journal.receiver;
 insist(exactFields(receipt,['kind','dispatchKey','runId','runAttempt','requestDigest','phase','epoch'])&&
  receipt.kind==='dispatch'&&receipt.dispatchKey===dispatchKey&&receipt.runId===runId&&receipt.runAttempt===runAttempt&&
  receipt.requestDigest===requestDigest&&receipt.phase===phase&&receipt.epoch===epoch,'RECEIVER_CLAIM_MISMATCH');
 return Object.freeze(receipt);
}

// Intended for the separately reviewed isolated-owner-receiver-native-readback
// job in isolated-qa-oidc-browser.yml, on the protected main ref and isolated-qa
// environment. The job would supply the existing isolated database read token.
// The signed receiver's accepted journal row is read independently of GH artifacts.
export function createQaOwnerDispatchReceiptReader(env,fetcher=fetch){
 const token=authorize(env);
 insist(typeof fetcher==='function','TRANSPORT_INVALID');
 return async selector=>{
  const {dispatchKey,runId,runAttempt,requestDigest}=selector??{};
  insist(exactFields(selector,['dispatchKey','runId','runAttempt','requestDigest'])&&
   typeof dispatchKey==='string'&&dispatchKey.length===36&&uuid.test(dispatchKey)&&positive(runId)&&runAttempt===1&&
   typeof requestDigest==='string'&&requestDigest.length===64&&sha256.test(requestDigest),'SELECTOR_INVALID');
  const key='owner-dispatch-journal:v1:dispatch:'+dispatchKey;
  const query=`SELECT key, CASE WHEN pg_catalog.octet_length(value) <= 4096 THEN value END AS value
FROM freight_qa_rc20261110.settings
WHERE key IN ('${phaseKey}', '${epochKey}', '${key}')
LIMIT 4`;
  let response;
  try{
   response=await fetcher(queryUrl,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({query,disable_statement_timeout:false}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
  }catch{throw Error('OWNER_DISPATCH_QA_JOURNAL_TRANSPORT');}
  return receiptFromRows(await boundedRows(response),key,{dispatchKey,runId,runAttempt,requestDigest});
 };
}
