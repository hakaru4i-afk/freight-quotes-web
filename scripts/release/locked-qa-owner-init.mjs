// One-shot initialization of EMPTY isolated staging classification storage.
// No production endpoint/SQL, no new credentials, no direct branch/role changes.
// The exact reviewed rollback rehearsal is retained byte-for-byte. Apply is
// allowed only after an independent administrative lock conflict is observed,
// on the pinned protected run with real synthetic Owner authentication.
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {setTimeout as sleep} from 'node:timers/promises';
import {resolve} from 'node:path';

export const target=Object.freeze({
  repo:'hakaru4i-afk/freight-quotes-web',
  project:'ibclzdkxiozbzmniiygv', schema:'freight_qa_rc20261110',
  role:'freight_qa_rc20261110_runner', api:'freight-api-qa-rc20261110',
  frontend:'57fd98d54f3962551cfa94e00d4089b8187a9ce5',
  backend:'27bad52b90d6da2c1ccda94db2416bbb84588501',
  deployment:'0d4cedaf-3bcd-487b-b820-7b6a0b8d5a82',
  version:87, bundle:'0c9bbdd77d308900e103fa4d77f83e9c7910612f9b947a4c015935d0ad124ded',
});
const table=target.schema+'.settings';
const marker='task-classification-storage-version';
const advisory="hashtextextended('freight:backup:maintenance:v1:freight_qa_rc20261110',0)";
const base='https://'+target.project+'.supabase.co/functions/v1/'+target.api;
const provider='https://api.supabase.com/v1/projects/'+target.project;
const check=(ok,code)=>{if(!ok)throw Error(code)};
const digest=x=>createHash('sha256').update(x).digest('hex');
const posInt=x=>Number.isSafeInteger(x)&&x>0;
const sqlSha='048d5ba6269fc594f746d7b1ce51a4106a6ff193fcb3ca720e4cb90fb05aaf58';

export function authorize(env,inputs,lock){
  check(env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===target.repo&&
    env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_REF_PROTECTED==='true'&&
    env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_ACTOR==='hakaru4i-afk'&&
    env.GITHUB_ACTOR_ID==='349383214'&&env.GITHUB_TRIGGERING_ACTOR===env.GITHUB_ACTOR&&
    env.GITHUB_WORKFLOW_REF===target.repo+'/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main'&&
    env.RUNNER_ENVIRONMENT==='github-hosted'&&env.GITHUB_RUN_ATTEMPT==='1'&&
    /^[1-9][0-9]{0,17}$/.test(env.GITHUB_RUN_ID||'')&&
    /^[a-f0-9]{40}$/.test(env.GITHUB_SHA||'')&&env.FREIGHT_QA_BROKER_WINDOW===''&&
    env.QA_STANDARD_OWNER_INIT==='true','OWNER_INIT_CONTEXT_DENIED');
  check(inputs&&(inputs.initialize_standard_owner==='true'||inputs.initialize_standard_owner===true)&&
    inputs.diagnostic_mode==='none'&&
    Object.entries(inputs).every(([k,v])=>k==='initialize_standard_owner'||k==='diagnostic_mode'||
      (['qa_request','source_run_id','second_run_id','broker_proof'].includes(k)&&v==='')),
    'OWNER_INIT_INPUT_DENIED');
  check(lock?.frontendSha===target.frontend&&lock?.backendSha===target.backend,'OWNER_INIT_LOCK_CHANGED');
  return 'fq-owner-init:'+env.GITHUB_RUN_ID;
}
export function validateRuntime(r,now=Date.now()){
  const d=r?.deployment,p=r?.activeRuntimePair;
  const observed=Date.parse(r?.observedAt||'');
  check(r?.frontendSha===target.frontend&&r?.backendSha===target.backend&&
    r?.function===target.api&&r?.version===target.version&&r?.bundle===target.bundle&&
    d?.id===target.deployment&&d?.project===target.project&&d?.function===target.api&&
    d?.version===target.version&&d?.bundle===target.bundle&&p?.environment==='staging'&&
    p?.productionAuthorized===false&&p?.frontendSha===target.frontend&&p?.backendSha===target.backend&&
    p?.apiProject===target.project&&p?.apiFunction===target.api&&p?.apiVersion===target.version&&
    p?.apiDeploymentId===[target.project,target.deployment,target.version].join('_')&&p?.apiBundleSha256===target.bundle&&
    Number.isFinite(observed)&&now-observed>=0&&now-observed<10*60*1000,
    'OWNER_INIT_RUNTIME_ATTESTATION_MISMATCH');
}
export function permanentSql(rehearsal){
  check(digest(rehearsal)===sqlSha&&rehearsal.endsWith('ROLLBACK;\n'),'OWNER_INIT_REHEARSAL_DIGEST_MISMATCH');
  return rehearsal.replace('-- Empty, unreleased QA namespace only. Rehearsal always rolls back.',
      '-- Empty isolated QA only; guarded one-time permanent mode.')
    .replace("SELECT 'FQ_STAGE_OWNER_ROLLBACK_REHEARSAL' AS proof,",
      "SELECT 'FQ_STAGE_OWNER_PERMANENT_APPLY' AS proof,")
    .replace(/ROLLBACK;\n$/,'COMMIT;\n');
}
export function probeSql(tag){
  check(/^fq-owner-init:[1-9][0-9]{0,17}$/.test(tag),'OWNER_INIT_INVALID_RUN_TAG');
  const common=`BEGIN;
SET LOCAL statement_timeout='5s';
SET LOCAL lock_timeout='150ms';
SET LOCAL idle_in_transaction_session_timeout='5s';
SET LOCAL ROLE ${target.role};
SET LOCAL search_path=pg_catalog;
`;
  const holder=`BEGIN;
SET LOCAL statement_timeout='22s';
SET LOCAL lock_timeout='150ms';
SET LOCAL idle_in_transaction_session_timeout='5s';
SET LOCAL ROLE ${target.role};
SET LOCAL search_path=pg_catalog;
SET LOCAL application_name='${tag}';
DO $lock$ BEGIN
  IF current_user<>'${target.role}' OR NOT pg_try_advisory_xact_lock(${advisory}) THEN
    RAISE EXCEPTION 'OWNER_INIT_HOLDER_UNAVAILABLE';
  END IF;
END $lock$;
LOCK TABLE ${table} IN SHARE ROW EXCLUSIVE MODE NOWAIT;
SELECT pg_sleep(15);
SELECT pg_backend_pid() AS holder_pid, current_setting('application_name') AS tag;
ROLLBACK;`;
  // Read locks from a DIFFERENT request, and refuse to accept a stale or
  // serialized observation. The probe performs no DML even if lock succeeds.
  const observe=`SELECT l.pid AS holder_pid
FROM pg_catalog.pg_locks l JOIN pg_catalog.pg_stat_activity a ON a.pid=l.pid
WHERE l.relation='${table}'::regclass AND l.granted
AND l.mode='ShareRowExclusiveLock' AND a.application_name='${tag}'
AND l.pid<>pg_catalog.pg_backend_pid();`;
  const challenger=common+`DO $probe$
DECLARE holder_pid integer; n integer;
BEGIN
 IF current_user<>'${target.role}' THEN RAISE EXCEPTION 'OWNER_INIT_CHALLENGER_SCOPE'; END IF;
 SELECT count(*), min(l.pid) INTO n, holder_pid
 FROM pg_catalog.pg_locks l JOIN pg_catalog.pg_stat_activity a ON a.pid=l.pid
 WHERE l.relation='${table}'::regclass AND l.granted
 AND l.mode='ShareRowExclusiveLock' AND a.application_name='${tag}';
 IF n<>1 OR holder_pid=pg_backend_pid() THEN RAISE EXCEPTION 'OWNER_INIT_HOLDER_NOT_CONCURRENT'; END IF;
 BEGIN
  LOCK TABLE ${table} IN ROW EXCLUSIVE MODE NOWAIT;
  RAISE EXCEPTION 'OWNER_INIT_CHALLENGER_UNEXPECTEDLY_ADMITTED';
 EXCEPTION WHEN lock_not_available THEN
  PERFORM set_config('fq.owner_init_holder',holder_pid::text,true);
 END;
END $probe$;
SELECT current_setting('fq.owner_init_holder')::integer AS holder_pid,
       pg_backend_pid() AS challenger_pid, '55P03' AS lock_conflict;
ROLLBACK;`;
  return {holder,observe,challenger};
}
const stateSql=`SELECT count(*) FILTER (WHERE key='${marker}')::int AS markers,
 count(*) FILTER (WHERE key='${marker}' AND value='1')::int AS standard,
 count(*) FILTER (WHERE key LIKE 'fast-release-policy:%' OR key LIKE 'task-classification:%'
   OR key LIKE 'owner-dispatch-journal:v1:%')::int AS namespace_rows
 FROM ${table};`;
function one(rows,code){check(Array.isArray(rows)&&rows.length===1,code);return rows[0];}
export function managementQueryRequest(query,readonly){
  // Supabase's ordinary Management query endpoint accepts an explicit read_only
  // flag (same contract used by the provider's SQL tooling). Never fall back
  // to a writable request for read-only observation or on a denied response.
  check(typeof query==='string'&&typeof readonly==='boolean','OWNER_INIT_QUERY_MODE_INVALID');
  return {url:provider+'/database/query',body:JSON.stringify({query,read_only:readonly})};
}
function queryPhase(sql,readonly){
  if(readonly)return sql===stateSql?'STATE':'OBSERVE';
  if(sql.includes('pg_sleep(15)'))return 'HOLDER';
  if(sql.includes('$probe$'))return 'CHALLENGER';
  if(sql.includes('FQ_STAGE_OWNER_PERMANENT_APPLY'))return 'APPLY';
  throw Error('OWNER_INIT_QUERY_PHASE_UNKNOWN');
}
export async function proveConcurrency(tag,query,wait=sleep){
  const s=probeSql(tag);
  // Attach a rejection handler immediately; never retry or cancel a holder.
  const holderPromise=query(s.holder,false,25_000).then(value=>({value}),error=>({failed:true,error}));
  let observed,challenge;
  try {
    for(let i=0;i<4;i++){
      await wait(800);
      let rows;
      try{rows=await query(s.observe,true,2_000);}catch{continue}
      if(Array.isArray(rows)&&rows.length===1&&posInt(rows[0].holder_pid)){
        observed=rows[0].holder_pid;break;
      }
    }
    check(posInt(observed),'OWNER_INIT_WINDOW_NOT_OBSERVED');
    challenge=one(await query(s.challenger,false,6_000),'OWNER_INIT_CHALLENGE_RESULT_INVALID');
    check(challenge.lock_conflict==='55P03'&&challenge.holder_pid===observed&&
      posInt(challenge.challenger_pid)&&challenge.challenger_pid!==observed,'OWNER_INIT_ADMIN_CONFLICT_NOT_PROVED');
  } finally {
    const result=await holderPromise;
    if(result.failed)throw Error(/^OWNER_INIT_SQL_HOLDER_HTTP_[1-5][0-9]{2}$/.test(result.error?.message||'')?result.error.message:'OWNER_INIT_HOLDER_FAILED');
    const row=one(result.value,'OWNER_INIT_HOLDER_RESULT_INVALID');
    check(row.tag===tag&&posInt(row.holder_pid)&&(observed===undefined||row.holder_pid===observed),
      'OWNER_INIT_HOLDER_IDENTITY_MISMATCH');
  }
  return {holderPid:observed,challengerPid:challenge.challenger_pid,lockConflict:'55P03'};
}
export async function initialize({tag,rehearsal,runtime,ownerToken,query,metadata,health,ownerRead,wait=sleep}){
  validateRuntime(runtime);
  const sql=permanentSql(rehearsal);
  check(/^[a-f0-9]{64}$/.test(ownerToken||''),'OWNER_INIT_SYNTHETIC_SESSION_MISSING');
  const identity=async()=>{
    const m=await metadata(),h=await health();
    check(m?.id===target.deployment&&m?.slug===target.api&&m?.status==='ACTIVE'&&
      m?.version===target.version&&m?.ezbr_sha256===target.bundle&&m?.verify_jwt===false&&
      h?.ok===true&&h?.environment==='staging'&&h?.projectRef===target.project&&
      h?.qaRun==='rc20261110'&&h?.legacyQaSchemaReady===true&&
      (h.qaDataSchema===undefined||h.qaDataSchema===target.schema)&&h?.backendSha===target.backend&&
      h?.deploymentId===[target.project,target.deployment,target.version].join('_'),
      'OWNER_INIT_LIVE_IDENTITY_CHANGED');
  };
  const current=async()=>one(await query(stateSql,true,10_000),'OWNER_INIT_STATE_INVALID');
  await identity();
  let state=await current();
  check(state.markers===0&&state.standard===0&&state.namespace_rows===0,'OWNER_INIT_NOT_EMPTY');
  // Exact authenticated GET on the same synthetic Owner, before mutation:
  // the pinned backend's fail-closed marker guard must return this exact error.
  const pre=await ownerRead(ownerToken);
  check(pre.status===503&&pre.data?.error==='TASK_CLASSIFICATION_STORAGE_NOT_READY','OWNER_INIT_EXPECTED_PRECONDITION_MISSING');
  const proof=await proveConcurrency(tag,query,wait);
  await identity();
  state=await current();
  check(state.markers===0&&state.standard===0&&state.namespace_rows===0,'OWNER_INIT_STATE_CHANGED_DURING_PROBE');
  // The already-reviewed SQL itself acquires both locks on ONE transaction,
  // revalidates every scope/visibility/trigger/empty guard, hashes non-marker
  // rows before/after, changes only the marker, and commits exactly once.
  // A transport error is ambiguous: do NOT retry or auto-delete anything.
  let apply;
  try{apply=one(await query(sql,false,15_000),'OWNER_INIT_APPLY_RECEIPT_INVALID');}
  catch{throw Error('OWNER_INIT_APPLY_OUTCOME_UNKNOWN_READBACK_REQUIRED');}
  const after=await current();
  check(apply.proof==='FQ_STAGE_OWNER_PERMANENT_APPLY'&&Number(apply.exact_marker_inside_transaction)===1&&
    after.markers===1&&after.standard===1&&after.namespace_rows===0,'OWNER_INIT_COMMIT_NOT_VERIFIED');
  await identity();
  const post=await ownerRead(ownerToken);
  check(post.status===200&&post.data?.ok===true&&post.data?.register==='updates'&&
    Array.isArray(post.data.items),'OWNER_INIT_OWNER_HTTP_NOT_VERIFIED');
  return {result:'PASS_STANDARD_OWNER_INIT',productionAuthorized:false,
    project:target.project,schema:target.schema,apiVersion:target.version,
    frontendSha:target.frontend,backendSha:target.backend,marker:'1',
    holderPid:proof.holderPid,challengerPid:proof.challengerPid,lockConflict:proof.lockConflict,
    ownerBefore:503,ownerAfter:200};
}
async function main(){
  const e=process.env, event=JSON.parse(await readFile(e.GITHUB_EVENT_PATH,'utf8'));
  const lock=JSON.parse(await readFile('release-lock.json','utf8'));
  const tag=authorize(e,event.inputs,lock);
  check(e.SUPABASE_ACCESS_TOKEN&&e.LOCKED_QA_DIR&&e.QA_BROWSER_BACKEND_PROOF_FILE===
    e.LOCKED_QA_DIR+'/before.json','OWNER_INIT_PROTECTED_CREDENTIAL_OR_PROOF_MISSING');
  const runtime=JSON.parse(await readFile(e.QA_BROWSER_BACKEND_PROOF_FILE,'utf8'));
  const sessions=JSON.parse(await readFile('/tmp/freight-ci-qa/sessions.json','utf8'));
  const rehearsal=await readFile(new URL('./locked-qa-owner-init-rehearsal.sql',import.meta.url),'utf8');
  const managementHeaders={Authorization:'Bearer '+e.SUPABASE_ACCESS_TOKEN,'Content-Type':'application/json'};
  const readJson=async(url,options,code)=>{
    const r=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(options.timeout||10_000)});
    check(r.ok,code+'_HTTP_'+r.status);return r.json();
  };
  const query=(sql,readonly,timeout)=>{
    const req=managementQueryRequest(sql,readonly),phase=queryPhase(sql,readonly);
    return readJson(req.url,{method:'POST',headers:managementHeaders,body:req.body,timeout},'OWNER_INIT_SQL_'+phase);
  };
  const result=await initialize({tag,rehearsal,runtime,ownerToken:sessions.owner,query,
    metadata:()=>readJson(provider+'/functions/'+target.api,{headers:managementHeaders},'OWNER_INIT_PROVIDER_READ_FAILED'),
    health:()=>readJson(base+'/health',{},'OWNER_INIT_HEALTH_FAILED'),
    ownerRead:async token=>{
      const r=await fetch(base+'/api/owner-register-execution?register=updates',{
        headers:{Authorization:'Bearer '+token,Origin:'https://hakaru4i-afk.github.io'},redirect:'error',
        signal:AbortSignal.timeout(45_000)});
      return {status:r.status,data:await r.json()};
    }});
  const receipt={...result,runId:e.GITHUB_RUN_ID,workflowSha:e.GITHUB_SHA,attempt:1};
  await writeFile(e.LOCKED_QA_DIR+'/owner-init-proof.json',JSON.stringify(receipt)+'\n',{flag:'wx',mode:0o600});
  console.log(JSON.stringify(receipt));
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)){
  main().catch(err=>{console.error(/^OWNER_INIT_[A-Z0-9_]+$/.test(err?.message||'')?err.message:'OWNER_INIT_FAILED');process.exitCode=1;});
}
