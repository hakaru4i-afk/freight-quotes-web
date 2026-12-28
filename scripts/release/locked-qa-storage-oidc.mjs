import {readFileSync,writeFileSync,renameSync,mkdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomBytes,createPublicKey,createCipheriv,publicEncrypt,constants} from 'node:crypto';
import {PROJECT,EXPECTED,REPO,WORKFLOW,hash,need,fail,ascii,aggregate,batchPlan,validateConfig,audience,boundedBody,MAX_FILE} from './locked-qa-storage-oidc-core.mjs';

const API='https://api.supabase.com/v1/projects/'+PROJECT+'/functions';
const SHA=/^[0-9a-f]{64}$/,UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SLUG=/^fq-storage-proof-[0-9a-f]{32}$/;
const FILES=['config.mjs','core.mjs','index.ts'];
const json=x=>JSON.stringify(x);
const statusCode=e=>typeof e?.safeCode==='string'&&/^[A-Z0-9_]{1,80}$/.test(e.safeCode)?e.safeCode:'PROBE_FAILED';
const epoch=()=>Math.floor(Date.now()/1000);
function atomic(path,obj){const tmp=path+'.tmp';writeFileSync(tmp,json(obj)+'\n',{mode:0o600});renameSync(tmp,path)}
const read=p=>JSON.parse(readFileSync(p,'utf8'));
export function recipient(s){
  need(typeof s==='string'&&s.length<=1000&&/^[A-Za-z0-9_-]+$/.test(s),'RECIPIENT_FORMAT');
  const bytes=Buffer.from(s,'base64url');need(bytes.toString('base64url')===s,'RECIPIENT_FORMAT');
  let key;try{key=createPublicKey({key:bytes,format:'der',type:'spki'})}catch{throw fail('RECIPIENT_FORMAT')}
  need(key.asymmetricKeyType==='rsa'&&[3072,4096].includes(key.asymmetricKeyDetails?.modulusLength),'RECIPIENT_TYPE');
  return {key,sha256:hash(bytes)};
}
export function seal(value,recipientText){
  const {key,sha256}=recipient(recipientText),data=Buffer.from(json(value));
  const secret=randomBytes(32),iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',secret,iv);
  const aad=Buffer.from('freight-storage-proof-v1:'+sha256);cipher.setAAD(aad);
  const encrypted=Buffer.concat([cipher.update(data),cipher.final()]);
  const wrapped=publicEncrypt({key,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},secret);
  secret.fill(0);
  return {format:1,algorithm:'RSA-OAEP-SHA256+AES-256-GCM',recipientSha256:sha256,iv:iv.toString('base64url'),
    tag:cipher.getAuthTag().toString('base64url'),wrappedKey:wrapped.toString('base64url'),ciphertext:encrypted.toString('base64url')};
}
function guardEnv(c,env=process.env){
  need(env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===REPO&&env.GITHUB_REPOSITORY_ID==='1437417858'&&
    env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
    env.GITHUB_ACTOR==='hakaru4i-afk'&&env.GITHUB_ACTOR_ID==='349383214'&&env.GITHUB_TRIGGERING_ACTOR==='hakaru4i-afk'&&
    env.GITHUB_RUN_ATTEMPT==='1'&&env.GITHUB_WORKFLOW_REF===WORKFLOW&&env.GITHUB_JOB==='storage-byte-readback',
    'PROTECTED_RUN_REQUIRED');
  if(c)need(c.runId===env.GITHUB_RUN_ID&&c.sha===env.GITHUB_SHA&&c.sha===env.GITHUB_WORKFLOW_SHA,'PROTECTED_RUN_IDENTITY');
}
function packageFiles(c){
  return {'config.mjs':Buffer.from('export const config = Object.freeze('+json(c)+');\n'),
    'core.mjs':readFileSync(new URL('./locked-qa-storage-oidc-core.mjs',import.meta.url)),
    'index.ts':readFileSync(new URL('./locked-qa-storage-oidc-edge.ts',import.meta.url))};
}
const packageHashes=f=>Object.fromEntries(FILES.map(n=>[n,hash(f[n])]));
function same(a,b){return json(a)===json(b)}
function tuple(x){return [x.slug,x.id,x.version,x.ezbr_sha256,x.status,x.verify_jwt,x.import_map,x.name,x.entrypoint_path,x.import_map_path??null]}
function rowsOf(value){
  const rows=Array.isArray(value)?value:value?.functions;
  need(Array.isArray(rows)&&rows.length>0&&rows.length<=100,'PROVIDER_LIST_SHAPE');
  const names=new Set(),ids=new Set();
  for(const r of rows){
    need(r&&typeof r.slug==='string'&&/^[a-z0-9-]{1,100}$/.test(r.slug)&&typeof r.id==='string'&&UUID.test(r.id)&&
      Number.isSafeInteger(r.version)&&r.version>0&&SHA.test(r.ezbr_sha256)&&typeof r.status==='string'&&
      typeof r.verify_jwt==='boolean'&&typeof r.import_map==='boolean'&&!names.has(r.slug)&&!ids.has(r.id),'PROVIDER_LIST_IDENTITY');
    names.add(r.slug);ids.add(r.id);
  }
  return rows;
}
const rest=(rows,slug)=>rows.filter(x=>x.slug!==slug).sort((a,b)=>ascii(a.slug,b.slug)).map(tuple);
const identity=(r,slug)=>r&&r.slug===slug&&r.name===slug&&r.status==='ACTIVE'&&UUID.test(r.id)&&r.version===1&&SHA.test(r.ezbr_sha256)&&
  r.verify_jwt===false&&r.import_map===false&&typeof r.entrypoint_path==='string'&&/(?:^|\/)index.ts$/.test(r.entrypoint_path)&&!r.import_map_path;
export function provider(token,fetcher=fetch){
  need(typeof token==='string'&&token.length>0,'PROVIDER_TOKEN_REQUIRED');
  async function request(path,method,body,max=1024*1024,allow404=false){
    // Paths are derived only from fixed base plus validated per-run slug.
    let r;try{r=await fetcher(API+path,{method,headers:{Authorization:'Bearer '+token,Accept:method==='GET'&&path.endsWith('/body')?'multipart/form-data':'application/json'},
      body,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(method==='POST'?90000:20000)})}catch{throw fail('PROVIDER_TRANSPORT')}
    if(allow404&&r.status===404)return null;
    if(!r.ok){await r.body?.cancel().catch(()=>{});throw fail('PROVIDER_HTTP_'+r.status)}
    if(method==='DELETE'){await r.body?.cancel().catch(()=>{});return null}
    const data=await boundedBody(r,max,'PROVIDER_RESPONSE_BOUND');
    return {data,type:r.headers.get('content-type')||''};
  }
  function scope(slug){need(SLUG.test(slug),'PROVIDER_SLUG');return slug}
  async function j(path,method='GET',body,allow404=false){const r=await request(path,method,body,1024*1024,allow404);if(r===null)return null;try{return JSON.parse(r.data.toString('utf8'))}catch{throw fail('PROVIDER_JSON')}}
  return {
    list:async()=>rowsOf(await j('')),
    meta:async slug=>j('/'+scope(slug),'GET',undefined,true),
    create:async(slug,files)=>{
      const form=new FormData();form.set('metadata',json({name:scope(slug),entrypoint_path:'index.ts',verify_jwt:false}));
      for(const name of FILES)form.append('file',new Blob([files[name]]),name);
      return j('/deploy?slug='+slug,'POST',form);
    },
    body:async(row)=>{
      const slug=scope(row.slug);need(identity(row,slug),'PROVIDER_OWNED_IDENTITY');
      const r=await request('/'+slug+'/body','GET',undefined,2*1024*1024);
      need(r.type.startsWith('multipart/form-data;'),'PROVIDER_BODY_SHAPE');
      let form;try{form=await new Response(r.data,{headers:{'Content-Type':r.type}}).formData()}catch{throw fail('PROVIDER_BODY_SHAPE')}
      const files={},prefix='/tmp/user_fn_'+[PROJECT,row.id,row.version].join('_')+'/';
      for(const [key,value] of form){
        if(key==='metadata'&&typeof value==='string')continue;
        need(value instanceof File,'PROVIDER_BODY_PART');
        let name=value.name;if(name.startsWith(prefix))name=name.slice(prefix.length);if(name.startsWith('source/'))name=name.slice(7);
        need(FILES.includes(name)&&!Object.hasOwn(files,name),'PROVIDER_BODY_PART');files[name]=Buffer.from(await value.arrayBuffer());
      }
      need(Object.keys(files).length===FILES.length,'PROVIDER_BODY_PART');
      return packageHashes(files);
    },
    remove:slug=>request('/'+scope(slug),'DELETE',undefined,0,true)
  };
}
export async function attestOwned(api,state){
  const c=state.config,row=await api.meta(c.slug);
  need(identity(row,c.slug)&&same(tuple(row),state.owned),'PROVIDER_OWNED_DRIFT');
  need(same(await api.body(row),state.hashes),'PROVIDER_CODE_DRIFT');
  const again=await api.meta(c.slug);need(again&&same(tuple(again),state.owned),'PROVIDER_OWNED_DRIFT');
  return row;
}
// Independent cleanup step: no unknown-ID/changed-source deletion, no retry.
// Exact before/final tuple comparison is not provider CAS.
export async function cleanProvider(api,state){
  const c=state.config;
  if(!state.attempted)return {status:'NO_PROVIDER_WRITE_ATTEMPTED',cleanupVerified:true};
  const before=await api.list();
  const beforeUnchanged=same(rest(before,c.slug),state.original);
  const current=before.find(x=>x.slug===c.slug&&x.status!=='REMOVED');
  if(!state.owned){
    const native=await api.meta(c.slug);
    need(!current&&(native===null||native.status==='REMOVED'),'PROVIDER_CREATE_OUTCOME_UNKNOWN');
    return {status:'UNCONFIRMED_CREATE_ABSENT',cleanupVerified:true,originalFunctionsUnchanged:beforeUnchanged};
  }
  // Clean the independently attested owned resource despite unrelated drift;
  // peer drift still invalidates proof. Never remove a replaced/unknown slug.
  need(!current||same(tuple(current),state.owned),'PROVIDER_CLEANUP_IDENTITY');
  await attestOwned(api,state);
  let unknown=false;try{await api.remove(c.slug)}catch{unknown=true}
  const final=await api.list();
  need(!final.some(x=>x.slug===c.slug&&x.status!=='REMOVED'),'PROVIDER_CLEANUP_FAILED');
  const disclosed=await api.meta(c.slug);
  need(disclosed===null||disclosed.status==='REMOVED','PROVIDER_CLEANUP_FAILED');
  const unchanged=beforeUnchanged&&same(rest(final,c.slug),state.original);
  return {status:unchanged?'PROVIDER_CLEANUP_VERIFIED':'PROVIDER_CLEANUP_VERIFIED_OTHER_DRIFT',cleanupVerified:true,deleteAckUncertain:unknown,
    originalFunctionsUnchanged:unchanged,originalFunctions:state.original.length};
}

export function verifyBatchProof(value,state,batch,seenPaths){
  const c=state.config,plan=validateConfig(c),indexes=plan.batches[batch];
  need(value&&value.status==='STORAGE_BATCH_VERIFIED'&&value.project===PROJECT&&value.runId===c.runId&&value.batch===batch&&
    value.catalogSha256===EXPECTED.portable&&value.acceptedSha256===c.acceptedSha&&value.deploymentId===[PROJECT,state.owned[1],1].join('_')&&
    value.matchedMd5===indexes.length&&Array.isArray(value.entries)&&value.entries.length===indexes.length,'PROBE_BATCH_PROOF');
  for(let k=0;k<indexes.length;k++){
    const e=value.entries[k];
    need(Array.isArray(e)&&e.length===4&&e[0]===indexes[k]&&SHA.test(e[1])&&SHA.test(e[2])&&
      Number.isSafeInteger(e[3])&&e[3]>=0&&e[3]<=MAX_FILE&&!seenPaths.has(e[1]),'PROBE_BATCH_ENTRY');
    seenPaths.add(e[1]);
  }
  return value.entries;
}
async function getIdentity(c,batch,env=process.env,fetcher=fetch){
  const token=env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,source=env.ACTIONS_ID_TOKEN_REQUEST_URL;
  need(typeof token==='string'&&token.length>0&&typeof source==='string','GITHUB_OIDC_REQUIRED');
  let url;try{url=new URL(source)}catch{throw fail('GITHUB_OIDC_URL')}
  need(url.protocol==='https:'&&url.hostname.endsWith('.actions.githubusercontent.com')&&!url.username&&!url.password&&!url.port,'GITHUB_OIDC_URL');
  url.searchParams.set('audience',audience(c,batch));
  let r;try{r=await fetcher(url,{headers:{Authorization:'Bearer '+token},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})}catch{throw fail('GITHUB_OIDC_TRANSPORT')}
  need(r.ok,'GITHUB_OIDC_UNAVAILABLE');
  let body;try{body=JSON.parse((await boundedBody(r,32000,'GITHUB_OIDC_BOUND')).toString('utf8'))}catch{throw fail('GITHUB_OIDC_RESPONSE')}
  need(typeof body.value==='string'&&body.value.length<=16000&&/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(body.value),'GITHUB_OIDC_RESPONSE');
  return body.value;
}
export function canStartBatch(c,now){need(Number.isSafeInteger(now)&&now>=c.issuedAt&&now+100<c.deadline,'PROBE_TIME_BOUND');return true}
async function invoke(state,batch){
  const c=state.config;canStartBatch(c,epoch());
  const jwt=await getIdentity(c,batch);need(epoch()+80<c.deadline,'PROBE_TIME_BOUND');const u=new URL('https://'+PROJECT+'.supabase.co/functions/v1/'+c.slug);
  u.searchParams.set('batch',String(batch));u.searchParams.set('deployment',[PROJECT,state.owned[1],1].join('_'));
  let r;try{r=await fetch(u,{method:'POST',headers:{Authorization:'Bearer '+jwt},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(90000)})}catch{throw fail('PROBE_INVOKE_TRANSPORT')}
  let body;try{body=JSON.parse((await boundedBody(r,128*1024,'PROBE_RESULT_BOUND')).toString('utf8'))}catch{throw fail('PROBE_RESULT_JSON')}
  if(!r.ok)throw fail(typeof body.error==='string'&&/^[A-Z0-9_]{1,80}$/.test(body.error)?body.error:'PROBE_HTTP_'+r.status);
  return body;
}
function recordLeaves(dir,state,entries,completed){
  const c=state.config;const payload={format:1,project:PROJECT,runId:c.runId,sha:c.sha,catalogSha256:EXPECTED.portable,fullCatalogExpectedSha256:EXPECTED.full,
    acceptedSha256:c.acceptedSha,acceptedCount:c.acceptedCount,bitmap:c.bitmap,completed,entries};
  atomic(join(dir,'encrypted-leaves.json'),seal(payload,state.recipient));
  atomic(join(dir,'summary.json'),{status:completed?'NEW_SUBSET_VERIFIED_PENDING_CLEANUP_AND_NATIVE_CATALOG':'PARTIAL_ONLY',
    project:PROJECT,runId:c.runId,sha:c.sha,acceptedCount:c.acceptedCount,newVerified:entries.length,newBytes:entries.reduce((n,e)=>n+e[3],0),
    newAggregateSha256:aggregate(entries.map(e=>[e[1],e[2]])),catalogSha256:EXPECTED.portable,acceptedSha256:c.acceptedSha,
    productionAuthorized:false,storageBusinessWrites:0,continuousAckVerified:false});
}
async function main(command,dir){
  guardEnv();need(typeof dir==='string'&&dir.startsWith(process.env.RUNNER_TEMP+'/')&&!dir.includes('..'),'PROBE_STATE_SCOPE');
  const statePath=join(dir,'state.json');
  if(command==='prepare'){
    mkdirSync(dir,{mode:0o700});const issuedAt=epoch(),config={slug:'fq-storage-proof-'+randomBytes(16).toString('hex'),
      runId:process.env.GITHUB_RUN_ID,sha:process.env.GITHUB_SHA,issuedAt,deadline:issuedAt+540,bitmap:process.env.FQ_STORAGE_BITMAP,
      acceptedSha:process.env.FQ_STORAGE_ACCEPTED_SHA,acceptedCount:Number(process.env.FQ_STORAGE_ACCEPTED_COUNT)};
    guardEnv(config);const plan=validateConfig(config),pub=process.env.FQ_STORAGE_RECIPIENT,rec=recipient(pub);
    const hashes=packageHashes(packageFiles(config));
    atomic(statePath,{config,hashes,recipient:pub,attempted:false});
    // The repository is public. Never publish the unpredictable slug or live
    // deadline. Sealed intent permits only the local recipient to reconcile an
    // aborted job, without telling anonymous callers where to spend invocations.
    const intent={format:1,project:PROJECT,runId:config.runId,sha:config.sha,slug:config.slug,deadline:config.deadline,
      acceptedCount:config.acceptedCount,acceptedSha256:config.acceptedSha,bitmapSha256:hash(config.bitmap),plannedMissing:plan.missing.length,
      catalogSha256:EXPECTED.portable,nativeFullCatalogExpectedSha256:EXPECTED.full,sourceHashes:hashes,recipientSha256:rec.sha256};
    atomic(join(dir,'encrypted-intent.json'),seal(intent,pub));
    atomic(join(dir,'intent.json'),{format:1,project:PROJECT,runId:config.runId,sha:config.sha,acceptedCount:config.acceptedCount,
      acceptedSha256:config.acceptedSha,recipientSha256:rec.sha256,plannedMissing:plan.missing.length,catalogSha256:EXPECTED.portable,
      encryptedIntentSha256:hash(readFileSync(join(dir,'encrypted-intent.json')))});
    return;
  }
  need(existsSync(statePath),'PROBE_STATE_REQUIRED');
  const state=read(statePath),c=state.config;guardEnv(c);const plan=validateConfig(c);
  if(command==='execute'){
    need(!state.attempted&&epoch()<c.deadline-120,'PROBE_TIME_BOUND');
    const files=packageFiles(c);need(same(packageHashes(files),state.hashes),'PROBE_SOURCE_DRIFT');
    const api=provider(process.env.SUPABASE_ACCESS_TOKEN),before=await api.list();
    need(before.length<100&&!before.some(x=>x.slug===c.slug),'PROVIDER_SLUG_COLLISION');
    need(await api.meta(c.slug)===null,'PROVIDER_SLUG_COLLISION');
    state.original=rest(before,c.slug);state.attempted=true;atomic(statePath,state);
    const newRow=await api.create(c.slug,files);
    // Positive exact response before any further network I/O. Unknown response
    // is retained as unknown and cleanup refuses an active unowned ID.
    need(identity(newRow,c.slug),'PROVIDER_CREATE_IDENTITY');
    state.owned=tuple(newRow);atomic(statePath,state);
    const observed=await api.list();need(same(rest(observed,c.slug),state.original),'PROVIDER_OTHER_FUNCTION_DRIFT');
    await attestOwned(api,state);
    const entries=[],seen=new Set();recordLeaves(dir,state,entries,false);
    for(let b=0;b<plan.batches.length;b++){
      const value=await invoke(state,b);
      entries.push(...verifyBatchProof(value,state,b,seen));recordLeaves(dir,state,entries,false);
    }
    need(entries.length===plan.missing.length&&seen.size===entries.length,'PROBE_INCOMPLETE');
    await attestOwned(api,state);
    const after=await api.list();need(same(rest(after,c.slug),state.original),'PROVIDER_OTHER_FUNCTION_DRIFT');
    recordLeaves(dir,state,entries,true);state.completed=true;atomic(statePath,state);
    console.log('STORAGE_NEW_SUBSET_VERIFIED_PENDING_CLEANUP_AND_NATIVE_CATALOG');return;
  }
  if(command==='cleanup'){
    const result=state.attempted?await cleanProvider(provider(process.env.SUPABASE_ACCESS_TOKEN),state):{status:'NO_PROVIDER_WRITE_ATTEMPTED',cleanupVerified:true};
    atomic(join(dir,'cleanup.json'),{...result,project:PROJECT,runId:c.runId,providerTempResourceOnly:true,productionAuthorized:false});
    need(result.originalFunctionsUnchanged!==false,'PROVIDER_OTHER_FUNCTION_DRIFT');return;
  }
  throw fail('PROBE_COMMAND');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{await main(process.argv[2],process.argv[3])}catch(e){
    const dir=process.argv[3],code=statusCode(e);
    if(process.argv[2]==='cleanup'&&typeof dir==='string'&&dir.startsWith(process.env.RUNNER_TEMP+'/')&&!dir.includes('..')&&existsSync(dir)&&!existsSync(join(dir,'cleanup.json')))
      atomic(join(dir,'cleanup.json'),{status:'PROVIDER_CLEANUP_UNVERIFIED',cleanupVerified:false,code,productionAuthorized:false});
    console.error('STORAGE_PROBE_BLOCKED',code);process.exitCode=1
  }
}
