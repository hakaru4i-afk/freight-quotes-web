import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

// Deliberately fixed to the existing Staging project. No caller-provided URLs,
// SQL, bucket names, credentials, filenames, uploads, writes or deployment.
const PROJECT='ibclzdkxiozbzmniiygv';
const MANAGEMENT=`https://api.supabase.com/v1/projects/${PROJECT}`;
const STORAGE=`https://${PROJECT}.supabase.co/storage/v1/object`;
const BUCKETS=['freight-documents','freight-documents-qa-rc20261110'];
const MAX_OBJECTS=2500, MAX_TOTAL=256*1024, MAX_FILE=16*1024;
const PAGE_LIMIT=1000, MAX_PAGES=4;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const sha64=/^[0-9a-f]{64}$/;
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
    need(typeof r.id==='string'&&uuid.test(r.id),'INVENTORY_IDENTITY');
    need((typeof r.size==='string'&&/^(0|[1-9][0-9]*)$/.test(r.size))||Number.isSafeInteger(r.size),'INVENTORY_SIZE');
    const size=Number(r.size);
    need(Number.isSafeInteger(size)&&size>=0&&size<=MAX_FILE,'INVENTORY_SIZE');
    need(typeof r.etag==='string'&&/^[0-9a-f]{32}$/i.test(r.etag),'INVENTORY_ETAG');
    const key=JSON.stringify([r.bucket_id,r.name]);
    need(!seen.has(key)&&!ids.has(r.id),'INVENTORY_DUPLICATE');
    seen.add(key);ids.add(r.id);total+=size;
    counts[r.bucket_id].objects++;counts[r.bucket_id].bytes+=size;
    return {id:r.id,bucket_id:r.bucket_id,name:r.name,size,etag:r.etag.toLowerCase()};
  });
  need(total<=MAX_TOTAL&&BUCKETS.every(b=>counts[b].objects>0),'INVENTORY_BOUND');
  normalized.sort((a,b)=>compare(a.bucket_id,b.bucket_id)||compare(a.name,b.name));
  // The expected digest is independently computed by read-only SQL. Length-prefix
  // every UTF-8 field to avoid delimiter ambiguity; use the same byte order.
  const canonical=normalized.map(r=>[r.bucket_id,r.name,r.id,String(r.size),r.etag]
    .map(v=>Buffer.byteLength(v,'utf8')+':'+v).join('')).join('\n');
  return {rows:normalized,counts,total,digest:sha(canonical)};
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

export async function verifyStorage({token,expectedCatalogSha256,fetcher=fetch,signal=AbortSignal.timeout(7*60*1000)}={}){
  need(typeof token==='string'&&token.length>0,'MANAGEMENT_TOKEN_MISSING');
  // No runner SQL access. The owner-only manual job receives only the separately
  // obtained native catalog digest. Names and database credentials never enter inputs.
  need(typeof expectedCatalogSha256==='string'&&sha64.test(expectedCatalogSha256),'INDEPENDENT_CATALOG_DIGEST_REQUIRED');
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
  // Existing Management credential has an independent documented API-key read
  // permission boundary. No fallback, scope changes, new key, or guessed key ID.
  const keyList=await json(`${MANAGEMENT}/api-keys?reveal=false`,{method:'GET',headers},'KEY_METADATA');
  need(Array.isArray(keyList),'KEY_METADATA_SHAPE');
  const candidates=keyList.filter(k=>k?.name==='default'&&k.type==='secret');
  need(candidates.length===1&&typeof candidates[0].id==='string'&&/^[a-z0-9_-]{1,100}$/i.test(candidates[0].id),'KEY_IDENTITY');
  const id=candidates[0].id;
  const item=await json(`${MANAGEMENT}/api-keys/${encodeURIComponent(id)}?reveal=true`,{method:'GET',headers},'KEY_READ');
  need(item?.id===id&&item.name==='default'&&item.type==='secret'&&typeof item.api_key==='string'&&/^sb_secret_[A-Za-z0-9_-]+$/.test(item.api_key),'KEY_RESPONSE');
  // Opaque server-side API key, for this fixed provider project only; never
  // output/persist or send it to a browser, as JWT, or to Management.
  const dataHeaders={apikey:item.api_key,'Accept-Encoding':'identity'};
  const getInventory=async()=>{
    const rows=[];
    for(const bucket of BUCKETS){
      let cursor;const cursors=new Set();
      for(let page=0;;page++){
        need(page<MAX_PAGES,'LIST_PAGE_BOUND');
        const query={prefix:'',limit:PAGE_LIMIT,with_delimiter:false,sortBy:{column:'name',order:'asc'}};
        if(cursor!==undefined)query.cursor=cursor;
        const res=await json(`${STORAGE}/list-v2/${bucket}`,{
          method:'POST',headers:{...dataHeaders,'Content-Type':'application/json'},
          body:JSON.stringify(query)},'LIST');
        need(res&&Array.isArray(res.objects)&&res.objects.length<=PAGE_LIMIT&&Array.isArray(res.folders)&&res.folders.length===0&&typeof res.hasNext==='boolean','LIST_SHAPE');
        for(const r of res.objects){
          need(r&&r.metadata&&typeof r.metadata==='object'&&typeof r.metadata.eTag==='string','LIST_OBJECT_METADATA');
          rows.push({bucket_id:bucket,name:r.name,id:r.id,size:r.metadata.size,etag:r.metadata.eTag.replace(/^"+|"+$/g,'')});
          need(rows.length<=MAX_OBJECTS,'INVENTORY_COUNT');
        }
        if(!res.hasNext)break;
        need(res.objects.length>0&&typeof res.nextCursor==='string'&&res.nextCursor.length>0&&res.nextCursor.length<=8192&&!cursors.has(res.nextCursor),'LIST_CURSOR');
        cursors.add(res.nextCursor);cursor=res.nextCursor;
      }
    }
    return validateInventory(rows);
  };
  const before=await getInventory();
  need(before.digest===expectedCatalogSha256,'INDEPENDENT_CATALOG_MISMATCH');
  const digests=new Array(before.rows.length);
  const verifyOne=async i=>{
    const row=before.rows[i];
    const url=`${STORAGE}/authenticated/${row.bucket_id}/${row.name.split('/').map(encodeURIComponent).join('/')}`;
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
    catalogSha256:before.digest,independentCatalogMatched:true,physicalSha256:sha(JSON.stringify(digests)),sameCatalogBeforeAfter:true,matchedMd5:before.rows.length,
    writes:0,continuousAckVerified:false,productionAuthorized:false};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{const result=await verifyStorage({token:process.env.SUPABASE_ACCESS_TOKEN,expectedCatalogSha256:process.env.FQ_STORAGE_INVENTORY_SHA256});console.log('STAGING_STORAGE_PHYSICAL_READBACK_PASS',JSON.stringify(result));}
  catch(error){const code=typeof error?.safeCode==='string'&&/^[A-Z0-9_]{1,80}$/.test(error.safeCode)?error.safeCode:'UNEXPECTED_FAILURE';console.error('STAGING_STORAGE_PHYSICAL_READBACK_BLOCKED',code);process.exitCode=1;}
}
