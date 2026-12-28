import {createHash} from 'node:crypto';
import {Buffer} from 'node:buffer';

// Exact, one-off read-only completion of the already independently pinned catalog.
export const PROJECT='ibclzdkxiozbzmniiygv';
export const BUCKETS=['freight-documents','freight-documents-qa-rc20261110'];
export const EXPECTED={objects:2298,bytes:107966,portable:'7faa5a1521652eeb618d4ce02b6eaa2df09f4dbb029f8e8d90837869ebeb0d27',full:'324b7a255d2aa1322da943b02df8bdc19e77d9e0c20117a86f1259158180919a'};
export const REPO='hakaru4i-afk/freight-quotes-web';
export const WORKFLOW=REPO+'/.github/workflows/carrier124-v6-full-oidc-acceptance.yml@refs/heads/main';
export const ISSUER='https://token.actions.githubusercontent.com';
export const BATCH_SIZE=96, MAX_FILE=16*1024;
const MAX_TOTAL=256*1024, MAX_OBJECTS=2500, MAX_PAGES=4, PAGE_LIMIT=1000;
const SHA=/^[0-9a-f]{64}$/, SHA40=/^[0-9a-f]{40}$/, UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SLUG=/^fq-storage-proof-[0-9a-f]{32}$/;
const pathOK=s=>typeof s==='string'&&s.length>0&&s.length<=2048&&!/[\x00-\x1f\x7f\\]/.test(s)&&s.split('/').every(p=>p&&p!=='.'&&p!=='..');
export const fail=code=>Object.assign(Error(code),{safeCode:code});
export const need=(x,code)=>{if(!x)throw fail(code)};
export const hash=(bytes,algorithm='sha256')=>createHash(algorithm).update(bytes).digest('hex');
export const ascii=(a,b)=>a<b?-1:a>b?1:0;
const utf8cmp=(a,b)=>Buffer.compare(Buffer.from(a),Buffer.from(b));
const framed=fields=>fields.map(v=>Buffer.byteLength(v,'utf8')+':'+v).join('');
export const pathHash=(bucket,name)=>hash(framed([bucket,name]));
export const aggregate=entries=>hash(JSON.stringify(entries.slice().sort((a,b)=>ascii(a[0],b[0]))));

// Strictly the prior reviewed list-v2 schema and portable catalog encoding;
// path hashes are sorted separately in ASCII for the private resume bitmap.
export function normalizeInventory(rows) {
  need(Array.isArray(rows)&&rows.length>0&&rows.length<=MAX_OBJECTS,'INVENTORY_COUNT');
  const keys=new Set(),ids=new Set(),paths=new Set(),counts=Object.fromEntries(BUCKETS.map(b=>[b,0]));
  let total=0;
  const normalized=rows.map(r=>{
    need(r&&BUCKETS.includes(r.bucket_id)&&pathOK(r.name),'INVENTORY_PATH');
    need(typeof r.id==='string'&&UUID.test(r.id),'INVENTORY_IDENTITY');
    need((typeof r.size==='string'&&/^(0|[1-9][0-9]*)$/.test(r.size))||Number.isSafeInteger(r.size),'INVENTORY_SIZE');
    const size=Number(r.size);
    need(Number.isSafeInteger(size)&&size>=0&&size<=MAX_FILE,'INVENTORY_SIZE');
    need(typeof r.etag==='string'&&/^[0-9a-f]{32}$/i.test(r.etag),'INVENTORY_ETAG');
    const key=JSON.stringify([r.bucket_id,r.name]), path=pathHash(r.bucket_id,r.name);
    need(!keys.has(key)&&!ids.has(r.id)&&!paths.has(path),'INVENTORY_DUPLICATE');
    keys.add(key);ids.add(r.id);paths.add(path);total+=size;counts[r.bucket_id]++;
    return {bucket_id:r.bucket_id,name:r.name,id:r.id,size,etag:r.etag.toLowerCase(),path};
  });
  need(total<=MAX_TOTAL&&BUCKETS.every(b=>counts[b]>0),'INVENTORY_BOUND');
  normalized.sort((a,b)=>utf8cmp(a.bucket_id,b.bucket_id)||utf8cmp(a.name,b.name));
  const digest=hash(normalized.map(r=>framed([r.bucket_id,r.name,r.id,String(r.size),r.etag])).join('\n'));
  return {rows:normalized.sort((a,b)=>ascii(a.path,b.path)),digest,total};
}
export function requireExactInventory(rows) {
  const v=normalizeInventory(rows);
  need(v.digest===EXPECTED.portable&&v.total===EXPECTED.bytes&&v.rows.length===EXPECTED.objects,'INVENTORY_EXACT_MISMATCH');
  return v;
}
export function validateBitmap(text,count=EXPECTED.objects) {
  need(typeof text==='string'&&/^[A-Za-z0-9_-]+$/.test(text),'BITMAP_FORMAT');
  const bytes=Buffer.from(text,'base64url');
  need(bytes.toString('base64url')===text&&bytes.length===Math.ceil(count/8),'BITMAP_LENGTH');
  if(count%8)need((bytes[bytes.length-1]>>>(count%8))===0,'BITMAP_PADDING');
  return bytes;
}
export const bit=(bytes,i)=>Boolean(bytes[i>>3]&(1<<(i&7)));
export function batchPlan(bitmap,count=EXPECTED.objects) {
  const bytes=validateBitmap(bitmap,count), missing=[], accepted=[];
  for(let i=0;i<count;i++) (bit(bytes,i)?accepted:missing).push(i);
  need(accepted.length>0&&missing.length>0,'BITMAP_SCOPE');
  return {accepted,missing,batches:Array.from({length:Math.ceil(missing.length/BATCH_SIZE)},(_,i)=>missing.slice(i*BATCH_SIZE,(i+1)*BATCH_SIZE))};
}
export function validateConfig(c) {
  need(c&&typeof c.slug==='string'&&SLUG.test(c.slug)&&/^[1-9][0-9]{0,17}$/.test(c.runId)&&SHA40.test(c.sha),'CONFIG_IDENTITY');
  need(Number.isSafeInteger(c.issuedAt)&&Number.isSafeInteger(c.deadline)&&c.deadline-c.issuedAt===540&&SHA.test(c.acceptedSha)&&Number.isSafeInteger(c.acceptedCount),'CONFIG_BOUND');
  const plan=batchPlan(c.bitmap);
  need(plan.accepted.length===c.acceptedCount&&c.acceptedCount>=280,'CONFIG_ACCEPTED_MISMATCH');
  return plan;
}
export const audience=(c,batch)=>'freight-storage-proof:'+c.slug+':'+c.runId+':'+String(batch);

// Signature MUST already have been verified by pinned jose against GitHub JWKS.
// Validate claims again to avoid permissive issuer/audience/clock semantics.
export function verifyClaims(c,claims,batch,now) {
  need(claims&&claims.iss===ISSUER&&claims.aud===audience(c,batch),'IDENTITY_ISSUER_AUDIENCE');
  need(claims.repository===REPO&&String(claims.repository_id)==='1437417858'&&
    String(claims.repository_owner_id)==='349383214'&&claims.repository_visibility==='public','IDENTITY_REPOSITORY');
  need(claims.ref==='refs/heads/main'&&claims.ref_type==='branch'&&claims.environment==='isolated-qa'&&
    claims.sub==='repo:hakaru4i-afk@349383214/freight-quotes-web@1437417858:environment:isolated-qa','IDENTITY_REF_ENV');
  need(claims.workflow_ref===WORKFLOW&&claims.workflow_sha===c.sha&&claims.sha===c.sha&&
    (!claims.job_workflow_ref||claims.job_workflow_ref===WORKFLOW)&&(!claims.job_workflow_sha||claims.job_workflow_sha===c.sha),'IDENTITY_WORKFLOW');
  need(claims.event_name==='workflow_dispatch'&&claims.actor==='hakaru4i-afk'&&String(claims.actor_id)==='349383214'&&
    claims.run_id===c.runId&&String(claims.run_attempt)==='1'&&claims.runner_environment==='github-hosted','IDENTITY_RUN');
  need(Number.isSafeInteger(claims.iat)&&Number.isSafeInteger(claims.exp)&&Number.isSafeInteger(claims.nbf)&&
    claims.iat<=now+5&&claims.nbf<=now+5&&claims.exp>now&&claims.exp>claims.iat&&
    now-claims.iat<=90&&claims.exp-claims.iat<=600&&now<c.deadline&&
    typeof claims.jti==='string'&&claims.jti.length>0&&claims.jti.length<=256,'IDENTITY_TIME');
}
export async function boundedBody(response,max,code) {
  const len=response.headers.get('content-length');
  need(len===null||(/^\d+$/.test(len)&&Number(len)<=max),code);
  const chunks=[];let length=0;
  if(!response.body)return Buffer.alloc(0);
  const reader=response.body.getReader();
  try {
    while(true){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;need(length<=max,code);chunks.push(Buffer.from(value));}
  } catch(e){await reader.cancel().catch(()=>{});throw e;} finally{reader.releaseLock();}
  return Buffer.concat(chunks,length);
}
// Accept only the exact existing runtime opaque secret configuration. Never
// reveal a legacy key, call Management key APIs, or accept caller credentials.
export function runtimeStorageHeaders(readEnv) {
  need(readEnv('SUPABASE_URL')==='https://'+PROJECT+'.supabase.co','RUNTIME_PROJECT');
  let keys;try{keys=JSON.parse(readEnv('SUPABASE_SECRET_KEYS'))}catch{throw fail('RUNTIME_KEY_UNAVAILABLE')}
  const key=keys&&typeof keys==='object'&&!Array.isArray(keys)&&Object.hasOwn(keys,'default')?keys.default:null;
  need(typeof key==='string'&&/^sb_secret_[A-Za-z0-9_-]+$/.test(key),'RUNTIME_KEY_UNAVAILABLE');
  return {apikey:key,'Accept-Encoding':'identity'};
}
export async function readBatch({config,batch,headers,fetcher=fetch,signal=AbortSignal.timeout(75000),catalog=requireExactInventory}) {
  const plan=validateConfig(config);
  need(Number.isSafeInteger(batch)&&batch>=0&&batch<plan.batches.length,'BATCH_INDEX');
  const abort=new AbortController();
  const base='https://'+PROJECT+'.supabase.co/storage/v1/object';
  async function request(url,options,step,max,timeout){
    let response;try{response=await fetcher(url,{...options,redirect:'error',cache:'no-store',signal:AbortSignal.any([signal,abort.signal,AbortSignal.timeout(timeout)])})}
    catch{throw fail(step+'_TRANSPORT')}
    if(!response.ok){await response.body?.cancel().catch(()=>{});throw fail(step+'_HTTP_'+response.status)}
    return boundedBody(response,max,step+'_SIZE');
  }
  async function inventory(){
    const rows=[];
    for(const bucket of BUCKETS){
      let cursor;const seen=new Set();
      for(let page=0;;page++){
        need(page<MAX_PAGES,'LIST_PAGE_BOUND');
        const query={prefix:'',limit:PAGE_LIMIT,with_delimiter:false,sortBy:{column:'name',order:'asc'}};
        if(cursor!==undefined)query.cursor=cursor;
        const body=await request(base+'/list-v2/'+bucket,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(query)},'LIST',2*1024*1024,20000);
        let res;try{res=JSON.parse(body.toString('utf8'))}catch{throw fail('LIST_JSON')}
        need(res&&Array.isArray(res.objects)&&res.objects.length<=PAGE_LIMIT&&Array.isArray(res.folders)&&res.folders.length===0&&typeof res.hasNext==='boolean','LIST_SHAPE');
        for(const r of res.objects){
          need(r&&r.metadata&&typeof r.metadata==='object'&&typeof r.metadata.eTag==='string','LIST_OBJECT_METADATA');
          rows.push({bucket_id:bucket,name:r.name,id:r.id,size:r.metadata.size,etag:r.metadata.eTag.replace(/^"+|"+$/g,'')});
          need(rows.length<=MAX_OBJECTS,'INVENTORY_COUNT');
        }
        if(!res.hasNext)break;
        need(res.objects.length>0&&typeof res.nextCursor==='string'&&res.nextCursor.length>0&&res.nextCursor.length<=8192&&!seen.has(res.nextCursor),'LIST_CURSOR');
        seen.add(res.nextCursor);cursor=res.nextCursor;
      }
    }
    return catalog(rows);
  }
  const before=await inventory(), indexes=plan.batches[batch], entries=new Map();
  async function one(i){
    const r=before.rows[i];need(r,'BATCH_INDEX');
    const url=base+'/authenticated/'+r.bucket_id+'/'+r.name.split('/').map(encodeURIComponent).join('/');
    const data=await request(url,{method:'GET',headers},'OBJECT',r.size,12000);
    need(data.length===r.size,'OBJECT_LENGTH');need(hash(data,'md5')===r.etag,'OBJECT_MD5');
    entries.set(i,[i,r.path,hash(data),r.size]);
  }
  // One baseline only, within the same batch; no retry or repeat.
  await one(indexes[0]);
  let at=1,first=null;
  async function worker(){
    while(!first&&at<indexes.length){const i=indexes[at++];try{await one(i)}catch(e){if(!first){first=e;abort.abort()}}}
  }
  await Promise.all(Array.from({length:8},worker));
  if(first)throw first;
  need(entries.size===indexes.length,'BATCH_INCOMPLETE');
  const after=await inventory();
  need(after.digest===before.digest,'INVENTORY_CHANGED');
  return {status:'STORAGE_BATCH_VERIFIED',runId:config.runId,project:PROJECT,batch,catalogSha256:before.digest,
    acceptedSha256:config.acceptedSha,entries:indexes.map(i=>entries.get(i)),matchedMd5:indexes.length};
}

// A gateway may represent a POST with no payload as a non-null, empty
// stream. Never parse a payload, even if Content-Length claims zero. Read
// only after identity verification; deny the first byte, excessive empty
// frames, or a stalled stream without waiting on an untrusted cancel hook.
async function requireEmptyRequestBody(req) {
  if(req.body===null)return;
  let reader;
  try{reader=req.body.getReader()}catch{throw fail('METHOD_OR_BODY_DENIED')}
  let timer;
  const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(fail('PROBE_BODY_TIMEOUT')),1500)});
  try{
    for(let reads=0;reads<16;reads++){
      const {done,value}=await Promise.race([reader.read(),timeout]);
      if(done)return;
      need(value instanceof Uint8Array&&value.byteLength===0,'METHOD_OR_BODY_DENIED');
    }
    throw fail('METHOD_OR_BODY_DENIED');
  }catch(e){
    // Cancel best-effort only; a malicious stream's cancel promise must not
    // hold the request open after the bounded read deadline.
    try{void reader.cancel().catch(()=>{})}catch{}
    throw e?.safeCode==='PROBE_BODY_TIMEOUT'?e:fail('METHOD_OR_BODY_DENIED');
  }finally{
    clearTimeout(timer);
    try{reader.releaseLock()}catch{}
  }
}

export function makeEdgeHandler({config,verifyJwt,readEnv,now=()=>Math.floor(Date.now()/1000),verifyBatch=readBatch}) {
  const plan=validateConfig(config), seen=new Set();
  const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  return async req=>{
    const length=req.headers.get('content-length');
    if(req.method!=='POST'||(length!==null&&length!=='0'))return reply({error:'METHOD_OR_BODY_DENIED'},405);
    if(now()>=config.deadline||now()<config.issuedAt-5)return reply({error:'PROBE_EXPIRED'},410);
    const query=new URL(req.url).searchParams,batchText=query.get('batch'),deployment=query.get('deployment');
    if([...query.keys()].length!==2||!/^(0|[1-9][0-9]*)$/.test(batchText||'')||typeof deployment!=='string')return reply({error:'PROBE_REQUEST_INVALID'},400);
    const batch=Number(batchText);
    if(batch>=plan.batches.length)return reply({error:'PROBE_REQUEST_INVALID'},400);
    const bearer=req.headers.get('authorization')||'';
    if(!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(bearer)||bearer.length>16000)return reply({error:'PROBE_IDENTITY_REQUIRED'},401);
    const jwt=bearer.slice(7);
    try{
      // Only a cheap deny filter before network/signature verification. Never
      // treat this unverified payload as authentication or access runtime keys.
      const raw=JSON.parse(Buffer.from(jwt.split('.')[1],'base64url').toString('utf8'));
      verifyClaims(config,raw,batch,now());
      const {payload}=await verifyJwt(jwt,{issuer:ISSUER,audience:audience(config,batch),algorithms:['RS256'],clockTolerance:5,maxTokenAge:'90s'});
      verifyClaims(config,payload,batch,now());
    }catch{return reply({error:'PROBE_IDENTITY_DENIED'},403)}
    // Verify the body is truly empty only after the exact signed OIDC
    // identity is admitted, and before accessing any runtime env or data.
    try{await requireEmptyRequestBody(req)}catch(e){
      const timeout=e?.safeCode==='PROBE_BODY_TIMEOUT';
      return reply({error:timeout?'PROBE_BODY_TIMEOUT':'METHOD_OR_BODY_DENIED'},timeout?408:405);
    }
    try{
      // Best-effort per-isolate replay denial; no DB writes or cross-isolate
      // nonce ledger. Driver never retries; JWT claims bind the batch/run and
      // expire. Never claim provider-wide exactly-once invocation.
      need(!seen.has(batch),'PROBE_BATCH_REPLAY');
      need(now()+75<config.deadline,'PROBE_TIME_BOUND');
      const actual=readEnv('DENO_DEPLOYMENT_ID');
      need(typeof actual==='string'&&/^ibclzdkxiozbzmniiygv_[0-9a-f-]{36}_1$/.test(actual)&&deployment===actual,'PROBE_DEPLOYMENT_MISMATCH');
      const headers=runtimeStorageHeaders(readEnv);
      seen.add(batch);
      const result=await verifyBatch({config,batch,headers,signal:AbortSignal.timeout(Math.min(75000,(config.deadline-now())*1000))});
      need(now()<config.deadline,'PROBE_EXPIRED');
      return reply({...result,deploymentId:actual});
    }catch(e){
      const code=typeof e?.safeCode==='string'&&/^[A-Z0-9_]{1,80}$/.test(e.safeCode)?e.safeCode:'PROBE_FAILED';
      return reply({error:code},409);
    }
  };
}
