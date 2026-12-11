import {readFileSync} from 'node:fs';
import {buildBroker} from './prepare-task25-qa-broker.mjs';
import {digest,requireCheck,sha64} from './locked-release.mjs';
import {matchesTask25Pair,task25} from './locked-qa-task25.mjs';

const legacy='freight-qa-credential-broker';
const management='https://api.supabase.com/v1/projects/'+task25.project+'/functions/';
const names=['deno.json','index.ts','policy.mjs'];
const expectedNames=[...names,'locked-qa-task25.mjs'].sort();
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const identity=m=>m&&[m.slug,m.id,m.version,m.ezbr_sha256,m.status,m.verify_jwt];

async function filesFrom(form, metadata, allow) {
 const result={};
 const prefix='/tmp/user_fn_'+[task25.project,metadata.id,metadata.version].join('_')+'/';
 for(const [key,value] of form){
  if(key==='metadata'&&typeof value==='string')continue;
  requireCheck(value instanceof File,'TASK25_BROKER_UNEXPECTED_PART');
  const path=value.name.startsWith(prefix)?value.name.slice(prefix.length):value.name;
  const name=path.startsWith('source/')?path.slice(7):path;
  requireCheck(allow.includes(name)&&!Object.hasOwn(result,name),'TASK25_BROKER_UNEXPECTED_PART');
  result[name]=Buffer.from(await value.arrayBuffer());
 }
 requireCheck(Object.keys(result).length===allow.length,'TASK25_BROKER_INCOMPLETE_PACKAGE');
 return result;
}

export async function prepareTask25Broker(lock,token,{fetcher=fetch,builder=buildBroker,wait=sleep}={}) {
 requireCheck(matchesTask25Pair(lock)&&token,'TASK25_BROKER_NOT_AUTHORIZED');
 const request=(url,{headers={},...opts}={})=>fetcher(url,{
  ...opts,headers:{...headers,Authorization:'Bearer '+token},redirect:'error',
  signal:AbortSignal.timeout(opts.method==='POST'?180000:15000)
 });
 async function metadata(slug) {
  const r=await request(management+slug);
  if(r.status===404)return null;
  requireCheck(r.ok,'TASK25_BROKER_READBACK_HTTP_'+r.status);
  const data=await r.json();
  requireCheck(data.slug===slug&&data.status==='ACTIVE'&&data.verify_jwt===false&&
   /^[a-f0-9-]{36}$/.test(data.id)&&Number.isSafeInteger(data.version)&&data.version>0&&sha64.test(data.ezbr_sha256),
   'TASK25_BROKER_PROVIDER_IDENTITY_INVALID');
  return data;
 }
 async function readFiles(meta,allow) {
  const r=await request(management+meta.slug+'/body',{headers:{Accept:'multipart/form-data'}});
  requireCheck(r.ok&&r.headers.get('content-type')?.startsWith('multipart/form-data;'),'TASK25_BROKER_BODY_UNAVAILABLE');
  const files=await filesFrom(await r.formData(),meta,allow);
  const after=await metadata(meta.slug);
  requireCheck(JSON.stringify(identity(after))===JSON.stringify(identity(meta)),'TASK25_BROKER_CHANGED_DURING_READBACK');
  return files;
 }
 const old=await metadata(legacy);
 requireCheck(old,'TASK25_BROKER_REVIEWED_SOURCE_ABSENT');
 const source=await readFiles(old,names);
 const built=builder({...old,files:Object.fromEntries(names.map(n=>[n,source[n].toString('utf8')]))});
 const expected={...built,'locked-qa-task25.mjs':readFileSync(new URL('./locked-qa-task25.mjs',import.meta.url))};
 requireCheck(JSON.stringify(Object.keys(expected).sort())===JSON.stringify(expectedNames),'TASK25_BROKER_BUILD_LAYOUT_INVALID');
 const hashes=Object.fromEntries(expectedNames.map(n=>[n,digest(expected[n])]));
 async function verify(target) {
  const bytes=await readFiles(target,expectedNames);
  requireCheck(expectedNames.every(n=>digest(bytes[n])===hashes[n]),'TASK25_BROKER_EXISTING_BYTES_DIFFER');
  return {project:task25.project,slug:task25.broker,id:target.id,version:target.version,bundle:target.ezbr_sha256,hashes};
 }
 return async function deploy(api,{attestOnly=false,cleanupReadbackOnly=false}={}) {
  if(cleanupReadbackOnly){
   requireCheck(attestOnly,'TASK25_CLEANUP_BROKER_READ_ONLY_REQUIRED');
   const target=await metadata(task25.broker);
   requireCheck(target,'TASK25_DEDICATED_BROKER_NOT_DEPLOYED');
   return verify(target);
  }
  requireCheck(api?.project===task25.project&&api.function===task25.api&&api.qaDataSchema===task25.schema&&
   api.qaStorageBucket===task25.bucket&&api.package?.sourceCommit===lock.backendSha&&
   api.deploymentId===[task25.project,api.id,api.version].join('_')&&
   /^[a-f0-9-]{36}$/.test(api.id)&&Number.isSafeInteger(api.version)&&api.version>0&&sha64.test(api.bundle),
   'TASK25_BROKER_API_ATTESTATION_REQUIRED');
  const existing=await metadata(task25.broker);
  if(existing)return verify(existing);
  requireCheck(!attestOnly,'TASK25_DEDICATED_BROKER_NOT_DEPLOYED');
  const form=new FormData();
  form.set('metadata',JSON.stringify({name:task25.broker,entrypoint_path:'index.ts',import_map_path:'deno.json',verify_jwt:false}));
  for(const name of expectedNames)form.append('file',new Blob([expected[name]]),name);
  // The protected workflow serializes publisher runs. Supabase deploy is an upsert;
  // the exclusive operations window must also fence out manual provider changes.
  const before=await metadata(task25.broker);
  if(before)return verify(before);
  const response=await request(management+'deploy?slug='+task25.broker,{method:'POST',body:form});
  requireCheck(response.ok,'TASK25_BROKER_DEPLOY_HTTP_'+response.status);
  const created=await response.json();
  requireCheck(created.slug===task25.broker&&created.version===1&&/^[a-f0-9-]{36}$/.test(created.id),
   'TASK25_BROKER_UNEXPECTED_DEPLOYMENT_KEEP_QA_CLOSED');
  for(let i=0;i<12;i++){
   const readback=await metadata(task25.broker);
   if(readback){
    requireCheck(readback.id===created.id&&readback.version===created.version&&readback.ezbr_sha256===created.ezbr_sha256,
     'TASK25_BROKER_DEPLOYMENT_DRIFT');
    return verify(readback);
   }
   if(i<11)await wait(5000);
  }
  throw Error('TASK25_BROKER_DEPLOYMENT_NOT_OBSERVED');
 };
}

export async function attestCleanupBroker(lock,token) {
 return (await prepareTask25Broker(lock,token))(null,{attestOnly:true,cleanupReadbackOnly:true});
}
