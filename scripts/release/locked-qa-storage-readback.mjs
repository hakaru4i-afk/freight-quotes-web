import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

// Deliberately fixed to the existing Staging project. No caller-provided URLs,
// SQL, bucket names, credentials, filenames, uploads, writes or deployment.
const PROJECT='ibclzdkxiozbzmniiygv';
const MANAGEMENT=`https://api.supabase.com/v1/projects/${PROJECT}`;
const STORAGE=`https://${PROJECT}.supabase.co/storage/v1/object/authenticated`;
const BUCKETS=['freight-documents','freight-documents-qa-rc20261110'];
const MAX_OBJECTS=2500, MAX_TOTAL=256*1024, MAX_FILE=16*1024;
const READ_SQL=`SELECT id::text, bucket_id, name, version::text, updated_at::text,
  (metadata->>'size') AS size, trim(both '"' from metadata->>'eTag') AS etag
  FROM storage.objects
  WHERE bucket_id IN ('freight-documents','freight-documents-qa-rc20261110')
  ORDER BY bucket_id COLLATE "C", name COLLATE "C" LIMIT 2501`;
const sha=(v,algorithm='sha256')=>createHash(algorithm).update(v).digest('hex');
const failure=code=>Object.assign(new Error(code),{safeCode:code});
const need=(valid,code)=>{if(!valid)throw failure(code);};
const compare=(a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b));
const pathOK=name=>typeof name==='string'&&name.length>0&&name.length<=2048&&
  !/[\x00-\x1f\x7f\\]/.test(name)&&name.split('/').every(p=>p&&p!=='.'&&p!=='..');

export function validateInventory(rows){
  need(Array.isArray(rows)&&rows.length>0&&rows.length<=MAX_OBJECTS,'INVENTORY_COUNT');
  const seen=new Set(), ids=new Set(), counts=Object.fromEntries(BUCKETS.map(b=>[b,{objects:0,bytes:0}]));
  let total=0;
  const normalized=rows.map(r=>{
    need(r&&BUCKETS.includes(r.bucket_id)&&pathOK(r.name),'INVENTORY_PATH');
    need(typeof r.id==='string'&&/^[0-9a-f-]{36}$/i.test(r.id)&&typeof r.version==='string'&&r.version.length>0&&r.version.length<=128,'INVENTORY_IDENTITY');
    need(typeof r.updated_at==='string'&&r.updated_at.length>0&&r.updated_at.length<=128,'INVENTORY_TIMESTAMP');
    need((typeof r.size==='string'&&/^(0|[1-9][0-9]*)$/.test(r.size))||Number.isSafeInteger(r.size),'INVENTORY_SIZE');
    const size=Number(r.size);
    need(Number.isSafeInteger(size)&&size>=0&&size<=MAX_FILE,'INVENTORY_SIZE');
    need(typeof r.etag==='string'&&/^[0-9a-f]{32}$/i.test(r.etag),'INVENTORY_ETAG');
    const key=JSON.stringify([r.bucket_id,r.name]);
    need(!seen.has(key)&&!ids.has(r.id),'INVENTORY_DUPLICATE');
    seen.add(key);ids.add(r.id);total+=size;
    counts[r.bucket_id].objects++;counts[r.bucket_id].bytes+=size;
    return {id:r.id,bucket_id:r.bucket_id,name:r.name,version:r.version,updated_at:r.updated_at,size,etag:r.etag.toLowerCase()};
  });
  need(total<=MAX_TOTAL&&BUCKETS.every(b=>counts[b].objects>0),'INVENTORY_BOUND');
  normalized.sort((a,b)=>compare(a.bucket_id,b.bucket_id)||compare(a.name,b.name));
  return {rows:normalized,counts,total,digest:sha(JSON.stringify(normalized))};
}

async function boundedBody(response,max,code){
  const len=response.headers.get('content-length');
  need(len===null||(/^\d+$/.test(len)&&Number(len)<=max),code);
  const chunks=[];let length=0;
  if(!response.body)return Buffer.alloc(0);
  const reader=response.body.getReader();
  try{
    while(true){const {done,value}=await reader.read();if(done)break;
      length+=value.byteLength;need(length<=max,code);chunks.push(Buffer.from(value));}
  }catch(e){await reader.cancel().catch(()=>{});throw e;}
  finally{reader.releaseLock();}
  return Buffer.concat(chunks,length);
}

export async function verifyStorage({token,catalogToken,fetcher=fetch,signal=AbortSignal.timeout(7*60*1000)}={}){
  need(typeof token==='string'&&token.length>0,'MANAGEMENT_TOKEN_MISSING');
  // Existing Staging database-read credential: never reuse the deployment credential for SQL.
  need(typeof catalogToken==='string'&&catalogToken.length>0&&catalogToken!==token,'CATALOG_READ_TOKEN_REQUIRED');
  const abort=new AbortController();
  const request=async(url,options,step,max,timeout)=>{
    let response;
    try{response=await fetcher(url,{...options,redirect:'error',signal:AbortSignal.any([signal,abort.signal,AbortSignal.timeout(timeout)])});}
    catch{throw failure(`${step}_TRANSPORT`);}
    if(!response.ok){await response.body?.cancel().catch(()=>{});throw failure(`${step}_HTTP_${response.status}`);}
    try{return await boundedBody(response,max,`${step}_SIZE`);}
    catch(e){throw e.safeCode?e:failure(`${step}_BODY`);}
  };
  const headers={Authorization:`Bearer ${token}`};
  const json=async(url,options,step)=>{
    const body=await request(url,options,step,2*1024*1024,30000);
    try{return JSON.parse(body.toString('utf8'));}catch{throw failure(`${step}_JSON`);}
  };
  const getInventory=async()=>validateInventory(await json(`${MANAGEMENT}/database/query/read-only`,{
    method:'POST',headers:{Authorization:`Bearer ${catalogToken}`,'Content-Type':'application/json'},body:JSON.stringify({query:READ_SQL})},'CATALOG'));
  const before=await getInventory(); // Fail before requesting any credential or object if catalog access is denied.
  const keyList=await json(`${MANAGEMENT}/api-keys?reveal=false`,{method:'GET',headers},'KEY_METADATA');
  need(Array.isArray(keyList),'KEY_METADATA_SHAPE');
  const candidates=keyList.filter(k=>k?.name==='service_role'&&k.type==='legacy');
  need(candidates.length===1&&typeof candidates[0].id==='string'&&/^[a-z0-9_-]{1,100}$/i.test(candidates[0].id),'KEY_IDENTITY');
  const id=candidates[0].id;
  const item=await json(`${MANAGEMENT}/api-keys/${encodeURIComponent(id)}?reveal=true`,{method:'GET',headers},'KEY_READ');
  need(item?.id===id&&item.name==='service_role'&&item.type==='legacy'&&typeof item.api_key==='string','KEY_RESPONSE');
  const key=item.api_key;
  let claims;
  try{const parts=key.split('.');need(parts.length===3&&parts.every(p=>/^[A-Za-z0-9_-]+$/.test(p)),'KEY_JWT');claims=JSON.parse(Buffer.from(parts[1],'base64url').toString());}
  catch{throw failure('KEY_JWT');}
  need(claims.role==='service_role'&&claims.ref===PROJECT&&Number.isFinite(claims.exp)&&claims.exp>Date.now()/1000,'KEY_SCOPE');
  const dataHeaders={apikey:key,Authorization:`Bearer ${key}`,'Accept-Encoding':'identity'};
  const digests=new Array(before.rows.length);
  const verifyOne=async i=>{
    const row=before.rows[i];
    const url=`${STORAGE}/${row.bucket_id}/${row.name.split('/').map(encodeURIComponent).join('/')}`;
    const body=await request(url,{method:'GET',headers:dataHeaders},'OBJECT',row.size,12000);
    need(body.length===row.size,'OBJECT_LENGTH');
    need(sha(body,'md5')===row.etag,'OBJECT_MD5');
    digests[i]=sha(body);
  };
  // Exactly one early baseline per bucket. Stop on first failure; no retries.
  const baseline=BUCKETS.map(b=>before.rows.findIndex(r=>r.bucket_id===b));
  for(const i of baseline)await verifyOne(i);
  const work=before.rows.map((_,i)=>i).filter(i=>!baseline.includes(i));
  let cursor=0, firstFailure=null;
  const worker=async()=>{
    while(!firstFailure&&cursor<work.length){const i=work[cursor++];
      try{await verifyOne(i);}catch(e){if(!firstFailure){firstFailure=e;abort.abort();}}}
  };
  await Promise.all(Array.from({length:4},worker));
  if(firstFailure)throw firstFailure;
  need(digests.filter(Boolean).length===before.rows.length,'OBJECT_INCOMPLETE');
  const after=await getInventory();
  need(after.digest===before.digest,'INVENTORY_CHANGED');
  return {scope:'STAGING_PHYSICAL_BYTES_SNAPSHOT_ONLY',project:PROJECT,objects:before.rows.length,bytes:before.total,buckets:before.counts,
    catalogSha256:before.digest,physicalSha256:sha(JSON.stringify(digests)),sameCatalogBeforeAfter:true,matchedMd5:before.rows.length,
    writes:0,continuousAckVerified:false,productionAuthorized:false};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{const result=await verifyStorage({token:process.env.SUPABASE_ACCESS_TOKEN,catalogToken:process.env.FQ_TASK25_DB_READ_TOKEN});console.log('STAGING_STORAGE_PHYSICAL_READBACK_PASS',JSON.stringify(result));}
  catch(error){const code=typeof error?.safeCode==='string'&&/^[A-Z0-9_]{1,80}$/.test(error.safeCode)?error.safeCode:'UNEXPECTED_FAILURE';console.error('STAGING_STORAGE_PHYSICAL_READBACK_BLOCKED',code);process.exitCode=1;}
}
