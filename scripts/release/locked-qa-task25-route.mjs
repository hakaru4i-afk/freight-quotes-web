import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {prepareTask25Broker} from './locked-qa-task25-broker-deploy.mjs';
import {buildTask25QaApi} from './locked-qa-task25-package.mjs';
import {verifyDownloadedHashes} from './locked-qa-runtime.mjs';
import {digest,readLock,requireCheck,sha64} from './locked-release.mjs';
import {runReceipt,checkoutSha} from './locked-evidence-run.mjs';
import {assertTask25Health,matchesTask25Pair,task25,task25FunctionUrl} from './locked-qa-task25.mjs';

const management='https://api.supabase.com/v1/projects/'+task25.project+'/functions/';
const pause=ms=>new Promise(done=>setTimeout(done,ms));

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
 requireCheck(!attestOnly||previous,'TASK25_DEDICATED_API_NOT_DEPLOYED');
 if(!previous){
  const form=new FormData();
  form.set('metadata',JSON.stringify({name:task25.api,entrypoint_path:'index.ts',import_map_path:'deno.json',verify_jwt:false}));
  for(const name of ['index.ts','deno.json'])form.append('file',new Blob([files.get(name)]),name);
  requireCheck(!(await getMetadata()),'TASK25_PROVIDER_APPEARED_BEFORE_DEPLOY');
  const response=await readProvider(management+'deploy?slug='+task25.api,{method:'POST',body:form});
  requireCheck(response.status===201,'TASK25_PROVIDER_DEPLOY_FAILED:'+response.status);
  const created=await response.json();
  requireCheck(created?.slug===task25.api&&created.status==='ACTIVE'&&(!Object.hasOwn(created,'verify_jwt')||created.verify_jwt===false)&&
   created.version===1&&/^[a-f0-9-]{36}$/.test(created.id)&&
   (!Object.hasOwn(created,'ezbr_sha256')||sha64.test(created.ezbr_sha256)),
   'TASK25_PROVIDER_CREATED_RECEIPT_INVALID');
  expected=created;
 }
 for(let attempt=0;attempt<(previous?1:12);attempt++){
  try{
   const metadata=await getMetadata();
   requireCheck(metadata,'TASK25_PROVIDER_DEPLOYMENT_MISSING');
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
  }catch(error){if(previous||attempt===11||error.message==='TASK25_PROVIDER_CREATED_RECEIPT_MISMATCH'||error.message==='TASK25_PROVIDER_DEPLOYMENT_DRIFT')throw error;await sleep(5000);}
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
 const route=await provisionTask25Route(lock,proof,files,env.SUPABASE_ACCESS_TOKEN);
 const broker=await deployBroker(route);
 writeFileSync(receipt,JSON.stringify({...identity,kind:'task25-route-prepare',productionAuthorized:false,...route,broker})+'\n',{flag:'wx'});
}
