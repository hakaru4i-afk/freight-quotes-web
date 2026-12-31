import {createCipheriv,createDecipheriv,createHmac,randomBytes} from 'node:crypto';
import {digest,qaFunction,qaProject,qaRun,requireCheck,sha40,sha64} from './locked-release.mjs';
import {matchesTask25Pair,task25,task25FunctionUrl} from './locked-qa-task25.mjs';
import {requireGuardedStorageRollback} from './locked-qa-protected-storage-rollback.mjs';
import {assertCandidateRuntimeScope} from './locked-candidate-source-scope.mjs';

// Every exact shared Staging pair needs an authenticated rollback before a change.
// This predicate does not grant access to the historical dedicated task 2.5 lane.
export function requiresQaStagingRollback(lock){
 return typeof lock?.frontendSha==='string'&&typeof lock?.backendSha==='string'&&
  sha40.test(lock.frontendSha)&&sha40.test(lock.backendSha);
}

// Preserve the historical region selection independently of rollback coverage.
export function requiresHistoricalQaRegion(lock){
 return matchesTask25Pair(lock)||(lock?.frontendSha===task25.frontendSha&&
  lock?.backendSha==='e0d4292a9a530631e4686fc0b168601935a7ab2c');
}

const names=['index.ts','deno.json'];
const path='https://api.supabase.com/v1/projects/'+qaProject+'/functions/';
const providerIdentity=m=>m?.slug===qaFunction&&m.status==='ACTIVE'&&m.verify_jwt===false&&
 /^[a-f0-9-]{36}$/.test(m.id)&&Number.isSafeInteger(m.version)&&m.version>0&&sha64.test(m.ezbr_sha256);
const sameDeployment=(a,b)=>a.id===b.id&&a.version===b.version&&a.ezbr_sha256===b.ezbr_sha256;

function packageName(path,metadata){
 const prefix='/tmp/user_fn_'+qaProject+'_'+metadata.id+'_';
 // Accept the exact file URI emitted in provider metadata, without URL decoding.
 if(path.startsWith('file:')){
  const uriPrefix='file://'+prefix;
  requireCheck(path.startsWith(uriPrefix),'QA_ROLLBACK_UNREVIEWED_PACKAGE_PATH');
  const suffix=path.slice(uriPrefix.length);
  const exact=suffix.match(/^[1-9][0-9]*\/source\/(index\.ts|deno\.json)$/);
  requireCheck(exact&&exact[0]===suffix,'QA_ROLLBACK_UNREVIEWED_PACKAGE_PATH');
  return exact[1];
 }
 const relative=path.startsWith(prefix)?path.slice(prefix.length).replace(/^[1-9][0-9]*\//,''):path;
 const name=relative.replace(/^source\//,'');
 requireCheck(names.includes(name),'QA_ROLLBACK_UNREVIEWED_PACKAGE_PATH');
 return name;
}

function snapshotCipher(token,receipt,iv,tag){
 requireCheck(token,'QA_PROVIDER_CREDENTIAL_REQUIRED');
 const key=createHmac('sha256',token).update('freight:staging-api-rollback:v1').digest();
 const cipher=tag?createDecipheriv('aes-256-gcm',key,iv):createCipheriv('aes-256-gcm',key,iv);
 cipher.setAAD(Buffer.from(JSON.stringify(receipt)));
 if(tag)cipher.setAuthTag(tag);
 return cipher;
}

export function sealRollback(snapshot,receipt,token){
 const iv=randomBytes(12),cipher=snapshotCipher(token,receipt,iv);
 const bytes=Buffer.concat([cipher.update(JSON.stringify(snapshot)),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),bytes]);
}

export function openRollback(bytes,receipt,token){
 requireCheck(bytes.length>28,'QA_ROLLBACK_SNAPSHOT_MISSING');
 const cipher=snapshotCipher(token,receipt,bytes.subarray(0,12),bytes.subarray(12,28));
 return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]));
}

export function qaRollbackProvider(provider,token,read=fetch){
 const url=task25FunctionUrl(qaFunction);
 url.pathname+='/health';
 return {
  metadata:async()=> (await provider(path+qaFunction,token)).json(),
  files:async metadata=>{
   const body=await provider(path+qaFunction+'/body',token,{headers:{Accept:'multipart/form-data'}});
   requireCheck(body.headers.get('content-type')?.startsWith('multipart/form-data;'),'QA_ROLLBACK_BODY_INVALID');
   const files=new Map();
   for(const [key,value] of await body.formData()){
    if(key==='metadata'&&typeof value==='string')continue;
    requireCheck(value instanceof File,'QA_ROLLBACK_BODY_INVALID');
    const name=packageName(value.name,metadata);
    requireCheck(!files.has(name)&&value.size>0,'QA_ROLLBACK_BODY_INVALID');
    files.set(name,Buffer.from(await value.arrayBuffer()));
   }
   requireCheck(names.every(name=>files.has(name)),'QA_ROLLBACK_BODY_INCOMPLETE');
   return files;
  },
  health:async()=>{
   const r=await read(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
   requireCheck(r.ok,'QA_ROLLBACK_HEALTH_HTTP_'+r.status);
   return r.json();
  },
  deploy:async (files,settings)=>{
   const form=new FormData();
   form.set('metadata',JSON.stringify(settings));
   for(const [name,bytes] of files)form.append('file',new Blob([bytes],{type:'application/octet-stream'}),name);
   await provider(path+'deploy?slug='+encodeURIComponent(qaFunction),token,{method:'POST',body:form});
  }
 };
}

function healthIdentity(h,m){
 requireCheck(h?.ok===true&&h.projectRef===qaProject&&h.qaRun===qaRun&&h.environment==='staging'&&
  h.deploymentId===[qaProject,m.id,m.version].join('_')&&sha40.test(h.backendSha),'QA_ROLLBACK_HEALTH_IDENTITY');
 const {backendSha,qaDataSchema,qaStorageBucket,legacyQaSchemaReady,fqR01SchemaReady,rfqSchemaReady}=h;
 return {backendSha,qaDataSchema:qaDataSchema??null,qaStorageBucket:qaStorageBucket??null,
  legacyQaSchemaReady:legacyQaSchemaReady??null,fqR01SchemaReady:fqR01SchemaReady??null,rfqSchemaReady:rfqSchemaReady??null};
}

export async function captureQaRollback(client,planned){
 const previous=await client.metadata();
 requireCheck(providerIdentity(previous)&&typeof previous.name==='string'&&
  packageName(previous.entrypoint_path,previous)==='index.ts'&&
  packageName(previous.import_map_path,previous)==='deno.json','QA_ROLLBACK_UNSUPPORTED_PACKAGE');
 const files=await client.files(previous);
 const health=healthIdentity(await client.health(),previous);
 requireCheck(sameDeployment(previous,await client.metadata()),'QA_ROLLBACK_CAPTURE_DRIFT');
 return {previous,health,planned,
  files:Object.fromEntries([...files].map(([name,bytes])=>[name,bytes.toString('base64')]))};
}

export async function assertQaBeforeDeploy(client,snapshot){
 requireCheck(sameDeployment(snapshot.previous,await client.metadata()),'QA_DEPLOYMENT_CHANGED_SINCE_BACKUP');
}

export async function restoreQaApi(client,snapshot,{pause=ms=>new Promise(done=>setTimeout(done,ms)),origin}={}){
 requireGuardedStorageRollback(snapshot.planned,snapshot,{origin});
 const files=new Map(names.map(name=>[name,Buffer.from(snapshot.files[name],'base64')]));
 assertCandidateRuntimeScope(files.get('index.ts'));
 const previous=snapshot.previous,current=await client.metadata();
 requireCheck(providerIdentity(current)&&current.id===previous.id,'QA_ROLLBACK_PROVIDER_DRIFT');
 const matches=(a,b)=>names.every(name=>a.get(name)?.equals(b.get(name)));
 const currentFiles=await client.files(current);
 if(!matches(currentFiles,files)){
  requireCheck(digest(currentFiles.get('index.ts'))===snapshot.planned.entrySha256&&
   digest(currentFiles.get('deno.json'))===snapshot.planned.configSha256,'QA_ROLLBACK_REFUSES_UNKNOWN_PACKAGE');
  await client.deploy(files,{name:previous.name,entrypoint_path:'index.ts',
   import_map_path:'deno.json',verify_jwt:previous.verify_jwt});
 }
 for(let attempt=0;attempt<12;attempt++){
  try{
   const restored=await client.metadata();
   requireCheck(providerIdentity(restored)&&restored.id===previous.id,'QA_ROLLBACK_PROVIDER_DRIFT');
   requireCheck(restored.name===previous.name&&packageName(restored.entrypoint_path,restored)==='index.ts'&&
    packageName(restored.import_map_path,restored)==='deno.json'&&matches(await client.files(restored),files),'QA_ROLLBACK_PACKAGE_MISMATCH');
   requireCheck(JSON.stringify(healthIdentity(await client.health(),restored))===JSON.stringify(snapshot.health)&&
    sameDeployment(restored,await client.metadata()),'QA_ROLLBACK_PREVIOUS_SCHEMA_MISMATCH');
   return restored;
  }catch(error){if(attempt===11||/\b[A-Z_]+HTTP_402\b/.test(error.message))throw error;await pause(5000);}
 }
}
