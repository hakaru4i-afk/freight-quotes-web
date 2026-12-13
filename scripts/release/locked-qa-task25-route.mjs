import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {prepareTask25Broker} from './locked-qa-task25-broker-deploy.mjs';
import {buildTask25QaApi} from './locked-qa-task25-package.mjs';
import {verifyDownloadedHashes} from './locked-qa-runtime.mjs';
import {digest,readLock,requireCheck,sha64} from './locked-release.mjs';
import {runReceipt,checkoutSha} from './locked-evidence-run.mjs';
import {assertTask25Health,matchesTask25Pair,task25,task25FunctionUrl} from './locked-qa-task25.mjs';
import {task25UpgradeForProof,upgradeBaseline} from './task25-support-seed-transition.mjs';

const management='https://api.supabase.com/v1/projects/'+task25.project+'/functions/';
const pause=ms=>new Promise(done=>setTimeout(done,ms));

async function verifySeedProvisioned(token) {
 requireCheck(token,'TASK25_SEED_DB_READ_TOKEN_REQUIRED');
 const query=`SELECT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='freight_qa_task25dec10' AND c.relname='task25_support_fingerprint_seed'
   AND c.relrowsecurity AND c.relforcerowsecurity AND c.relowner='freight_qa_task25dec10_runner'::regrole)
  AND EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='freight_qa_task25dec10'
   AND tablename='task25_support_fingerprint_seed' AND policyname='task25_seed_runtime_read'
   AND cmd='SELECT' AND roles = ARRAY['freight_qa_task25dec10_runner'::name])
  AND (SELECT count(*) FROM pg_policies WHERE schemaname='freight_qa_task25dec10'
   AND tablename='task25_support_fingerprint_seed')=1
  AND NOT EXISTS (SELECT 1 FROM pg_roles WHERE
    rolname IN ('anon','authenticated','service_role','freight_qa_rc20261110_runner') AND
    (pg_has_role(oid,'freight_qa_task25dec10_runner'::regrole,'SET')
     OR pg_has_role(oid,'freight_qa_task25dec10_runner'::regrole,'USAGE')
     OR has_table_privilege(oid,to_regclass('freight_qa_task25dec10.task25_support_fingerprint_seed'),'SELECT,INSERT,UPDATE,DELETE'))) AS configured,
  (SELECT count(*)::int FROM freight_qa_task25dec10.settings WHERE key='task-classification-storage-version' AND value='1') AS classification,
  (SELECT count(*)::int FROM freight_qa_task25dec10.sessions) AS sessions,
  (SELECT count(*)::int FROM freight_qa_task25dec10.ci_credential_leases WHERE NOT closed OR expires_at>clock_timestamp()) AS leases`;
 const r=await fetch('https://api.supabase.com/v1/projects/'+task25.project+'/database/query/read-only',{
  method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
  body:JSON.stringify({query}),redirect:'error',signal:AbortSignal.timeout(20000)});
 requireCheck(r.ok,'TASK25_SEED_DB_READ_FAILED');
 const rows=await r.json();
 requireCheck(Array.isArray(rows)&&rows.length===1&&rows[0].configured===true&&
  rows[0].classification===1&&rows[0].sessions===0&&rows[0].leases===0,
  'TASK25_SEED_OR_CLASSIFICATION_NOT_READY');
}


export async function provisionTask25Route(lock,proof,files,token,{fetcher=fetch,sleep=pause,attestOnly=false}={}){
 requireCheck(matchesTask25Pair(lock)&&token&&proof.sourceCommit===lock.backendSha&&
  proof.rfqSchemaRequired===false&&proof.fqR01SchemaRequired===false,'TASK25_ROUTE_NOT_AUTHORIZED');
 requireCheck(attestOnly||(files?.size===2&&digest(files.get('index.ts'))===proof.entrySha256&&
  digest(files.get('deno.json'))===proof.configSha256),'TASK25_ROUTE_PACKAGE_MISMATCH');
 const readProvider=(url,options={})=>fetcher(url,{...options,
  headers:{Authorization:'Bearer '+token,...options.headers},redirect:'error',
  signal:AbortSignal.timeout(options.method==='POST'?180000:15000)});
 const getMetadata=async()=>{
  const r=await readProvider(management+task25.api);
  if(r.status===404)return null;
  requireCheck(r.ok,'TASK25_PROVIDER_METADATA_FAILED:'+r.status);
  const m=await r.json();
  requireCheck(m.slug===task25.api&&m.status==='ACTIVE'&&m.verify_jwt===false&&
   /^[a-f0-9-]{36}$/.test(m.id)&&Number.isSafeInteger(m.version)&&m.version>0&&sha64.test(m.ezbr_sha256),
   'TASK25_PROVIDER_DEPLOYMENT_INVALID');
  return m;
 };
 const previous=await getMetadata();
 let expected=previous;
 const transition=task25UpgradeForProof(proof);
 const isBaseline=m=>transition&&upgradeBaseline(m,transition);
 requireCheck(!transition||previous?.id===transition.id,'TASK25_SEED_DEPLOYMENT_HISTORY_REQUIRED');
 const upgrade=transition&&!attestOnly&&isBaseline(previous);
 const awaiting=!previous||upgrade;
 requireCheck(!attestOnly||previous,'TASK25_DEDICATED_API_NOT_DEPLOYED');
 if(awaiting){
  if(upgrade){
   const oldBody=await readProvider(management+task25.api+'/body',{headers:{Accept:'multipart/form-data'}});
   requireCheck(oldBody.ok&&oldBody.headers.get('content-type')?.startsWith('multipart/form-data;'),'TASK25_SEED_BASELINE_BODY_REQUIRED');
   await verifyDownloadedHashes(await oldBody.formData(),{entrySha256:transition.before.entry,configSha256:transition.config},previous);
   requireCheck(isBaseline(await getMetadata()),'TASK25_SEED_BASELINE_CHANGED');
  }
  const form=new FormData();
  form.set('metadata',JSON.stringify({name:task25.api,entrypoint_path:'index.ts',import_map_path:'deno.json',verify_jwt:false}));
  for(const name of ['index.ts','deno.json'])form.append('file',new Blob([files.get(name)]),name);
  requireCheck(upgrade?isBaseline(await getMetadata()):!(await getMetadata()),'TASK25_PROVIDER_CHANGED_BEFORE_DEPLOY');
  const response=await readProvider(management+'deploy?slug='+task25.api,{method:'POST',body:form});
  requireCheck(upgrade?response.ok:response.status===201,'TASK25_PROVIDER_DEPLOY_FAILED:'+response.status);
  const created=await response.json();
  requireCheck(created?.slug===task25.api&&created.status==='ACTIVE'&&(!Object.hasOwn(created,'verify_jwt')||created.verify_jwt===false)&&
   created.version===(upgrade?transition.after.version:1)&&/^[a-f0-9-]{36}$/.test(created.id)&&
   (!upgrade||created.id===transition.id)&&
   (!Object.hasOwn(created,'ezbr_sha256')||sha64.test(created.ezbr_sha256)),
   'TASK25_PROVIDER_CREATED_RECEIPT_INVALID');
  expected=created;
 }
 if(transition)requireCheck(expected.version===transition.after.version, 'TASK25_SEED_UPGRADE_NOT_ATTESTED');
 for(let attempt=0;attempt<(awaiting?12:1);attempt++){
  try{
   const metadata=await getMetadata();
   requireCheck(metadata,'TASK25_PROVIDER_DEPLOYMENT_MISSING');
   if(upgrade&&isBaseline(metadata))throw Error('TASK25_SEED_DEPLOYMENT_NOT_PROPAGATED');
   requireCheck(metadata.id===expected.id&&metadata.version===expected.version&&
    (!Object.hasOwn(expected,'ezbr_sha256')||metadata.ezbr_sha256===expected.ezbr_sha256),
    'TASK25_PROVIDER_CREATED_RECEIPT_MISMATCH');
   const r=await readProvider(management+task25.api+'/body',{headers:{Accept:'multipart/form-data'}});
   requireCheck(r.ok&&r.headers.get('content-type')?.startsWith('multipart/form-data;'),'TASK25_PROVIDER_BODY_UNAVAILABLE');
   await verifyDownloadedHashes(await r.formData(),proof,metadata);
   const endpoint=task25FunctionUrl(task25.api);
   endpoint.pathname+='/health';
   const health=await fetcher(endpoint,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
   requireCheck(health.ok,'TASK25_ROUTE_HEALTH_UNAVAILABLE');
   const deploymentId=[task25.project,metadata.id,metadata.version].join('_');
   assertTask25Health(await health.json(),deploymentId);
   endpoint.pathname=endpoint.pathname.replace(/\/health$/,'/api/owner-register-execution');
   endpoint.searchParams.set('register','remarks');
   const denial=await fetcher(endpoint,{headers:{'x-freight-qa-deployment':deploymentId},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
   requireCheck([401,403].includes(denial.status),'TASK25_ROUTE_ANONYMOUS_ACCESS_NOT_DENIED');
   const latest=await getMetadata();
   requireCheck(latest?.id===metadata.id&&latest.version===metadata.version&&
    latest.ezbr_sha256===metadata.ezbr_sha256,'TASK25_PROVIDER_DEPLOYMENT_DRIFT');
   return {function:task25.api,project:task25.project,qaDataSchema:task25.schema,qaStorageBucket:task25.bucket,
    deploymentId,id:metadata.id,version:metadata.version,bundle:metadata.ezbr_sha256,package:proof};
  }catch(error){if(!awaiting||attempt===11||error.message==='TASK25_PROVIDER_CREATED_RECEIPT_MISMATCH'||error.message==='TASK25_PROVIDER_DEPLOYMENT_DRIFT')throw error;await sleep(5000);}
 }
}

export async function attestTask25Route(lock,proof,token,fetcher=fetch){
 // Read-only attestation can verify package bytes from the pinned build receipt.
 return provisionTask25Route(lock,proof,null,token,{fetcher,attestOnly:true});
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [source,out,receipt]=process.argv.slice(2);
 const lock=readLock(),env=process.env,identity=runReceipt(lock,'qa-staging');
 requireCheck(env.GITHUB_JOB==='task25-route'&&env.GITHUB_ACTOR_ID==='349383214'&&env.FREIGHT_QA_BROKER_WINDOW==='task25-prepare'&&env.GITHUB_WORKFLOW_REF===
  'hakaru4i-afk/freight-quotes-web/.github/workflows/locked-qa-staging.yml@refs/heads/main'&&
  JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8')).inputs?.confirmation==='PREPARE ISOLATED 2.5',
  'TASK25_ROUTE_PROTECTED_WORKFLOW_REQUIRED');
 checkoutSha(source,lock.backendSha,{cleanPath:'src'});
 const proof=buildTask25QaApi(source,out,lock);
 const files=new Map(['index.ts','deno.json'].map(name=>[name,readFileSync(join(out,name))]));
 const deployBroker=await prepareTask25Broker(lock,env.SUPABASE_ACCESS_TOKEN);
 const transition=task25UpgradeForProof(proof);
 if(transition){
  await verifySeedProvisioned(env.FQ_TASK25_DB_READ_TOKEN);
  const old={project:task25.project,function:task25.api,id:transition.id,version:transition.before.version,
   bundle:transition.before.bundle,package:{sourceCommit:lock.backendSha},qaDataSchema:task25.schema,
   qaStorageBucket:task25.bucket,deploymentId:[task25.project,transition.id,transition.before.version].join('_')};
  await deployBroker(old,{attestOnly:true});
 }
 const route=await provisionTask25Route(lock,proof,files,env.SUPABASE_ACCESS_TOKEN);
 const broker=await deployBroker(route);
 writeFileSync(receipt,JSON.stringify({...identity,kind:'task25-route-prepare',productionAuthorized:false,...route,broker})+'\n',{flag:'wx'});
}
