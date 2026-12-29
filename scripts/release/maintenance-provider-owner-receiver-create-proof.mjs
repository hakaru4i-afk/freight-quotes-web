import {randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {requireCheck} from './locked-release.mjs';

const project='ibclzdkxiozbzmniiygv';
const management='https://api.supabase.com/v1/projects/'+project+'/functions';
const identity=row=>[row.slug,row.name,row.id,row.version,row.status,row.source_sha256,row.ezbr_sha256,
  row.verify_jwt,row.import_map,row.entrypoint_path,row.import_map_path,row.created_at,row.updated_at];

function check(condition,code) {
  requireCheck(condition,'OWNER_RECEIVER_CREATE_PROOF_'+code);
}

export async function rehearseOwnerReceiverCreate({token,fetcher=fetch,wait=delay,nonce=randomBytes(12).toString('hex')}) {
  check(typeof token==='string'&&token.length>0,'TOKEN_MISSING');
  check(/^[0-9a-f]{24}$/.test(nonce),'NONCE_INVALID');
  const slug='fq-owner-create-proof-'+nonce;
  const runtime='https://'+project+'.supabase.co/functions/v1/'+slug;
  const url=management+'/'+slug;
  const marker='owner-receiver-create-'+nonce;

  async function provider(target,method,body) {
    try {
      return await fetcher(target,{method,headers:{Authorization:'Bearer '+token,Accept:'application/json',
        ...(body?{'Content-Type':'application/json'}:{})},body,redirect:'error',signal:AbortSignal.timeout(20000)});
    } catch { throw Error('OWNER_RECEIVER_CREATE_PROOF_PROVIDER_TRANSPORT'); }
  }
  async function json(response,code) {
    check(response.ok,code+'_HTTP_'+response.status);
    const raw=await response.text();
    check(raw.length<=1024*1024,code+'_TOO_LARGE');
    try { return JSON.parse(raw); } catch { throw Error('OWNER_RECEIVER_CREATE_PROOF_'+code+'_INVALID_JSON'); }
  }
  async function list() {
    const body=await json(await provider(management,'GET'),'CATALOGUE');
    const rows=Array.isArray(body)?body:body?.functions;
    check(Array.isArray(rows)&&rows.every(row=>typeof row?.slug==='string'&&typeof row.id==='string')&&
      new Set(rows.map(row=>row.slug)).size===rows.length,'CATALOGUE_INVALID');
    return rows;
  }
  const unrelated=rows=>JSON.stringify(rows.filter(row=>row.slug!==slug).sort((a,b)=>a.slug.localeCompare(b.slug)).map(identity));
  async function current() {
    const response=await provider(url,'GET');
    if(response.status===404){await response.body?.cancel();return null;}
    const row=await json(response,'PROBE_READBACK');
    check(row.slug===slug&&row.name===slug&&typeof row.id==='string'&&row.id.length>0,'PROBE_IDENTITY');
    return row.status==='REMOVED'?null:row;
  }
  async function observe(expected) {
    for(let i=0;i<8;i++){
      const response=await fetcher(runtime,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4000)}).catch(()=>null);
      if(response?.status===200&&(await response.text())===expected)return;
      if(response?.body&&!response.bodyUsed)await response.body.cancel();
      if(i<7)await wait(1000);
    }
    throw Error('OWNER_RECEIVER_CREATE_PROOF_RUNTIME_MISMATCH');
  }
  async function observeCreated(created) {
    for(let i=0;i<8;i++){
      const row=await current();
      if(row){
        check(row.id===created.id&&row.version===created.version,'FIRST_READBACK_IDENTITY');
        if(row.status==='ACTIVE'){
          // Legacy API responses may omit digest/JWT metadata. The independent
          // unauthenticated runtime read checks the exact harmless source marker.
          check(row.verify_jwt==null||row.verify_jwt===false,'FIRST_READBACK_JWT');
          check([row.ezbr_sha256,row.source_sha256].every(value=>value==null||/^[a-f0-9]{64}$/.test(value)),
            'FIRST_READBACK_DIGEST');
          return row;
        }
      }
      if(i<7)await wait(1000);
    }
    throw Error('OWNER_RECEIVER_CREATE_PROOF_FIRST_READBACK_TIMEOUT');
  }
  function create(value) {
    const body='Deno.serve(() => new Response('+JSON.stringify(value)+
      ', {headers: {"Cache-Control":"no-store"}}));\n';
    return provider(management,'POST',JSON.stringify({name:slug,slug,body,verify_jwt:false}));
  }
  async function requireCollision(response) {
    // The deprecated endpoint does not document a collision status. Accept an
    // explicit duplicate-slug rejection, never an unrelated provider conflict.
    const raw=await response.text();
    check([400,409,422,500].includes(response.status)&&raw.length<=8192,'COLLISION_HTTP_'+response.status);
    let message=raw;
    if(raw.trim().startsWith('{')){
      let payload;
      try { payload=JSON.parse(raw); } catch { throw Error('OWNER_RECEIVER_CREATE_PROOF_COLLISION_RESPONSE_INVALID'); }
      message=payload?.message??payload?.error?.message??payload?.error;
    }
    check(typeof message==='string','COLLISION_RESPONSE_INVALID');
    const text=message.trim().toLowerCase().replace(/["'`]/g,'').replace(/[.!]$/,'');
    const namedProbe=new Set(['function '+slug+' already exists','function with slug '+slug+' already exists',
      'function with slug '+slug+' already exists in this project','duplicated function slug: '+slug]);
    // The pinned Supabase CLI also recognizes this exact legacy create message.
    const duplicateSlug=/^(?:a |an )?(?:edge )?function (?:with (?:this|the same) slug )?already exists(?: in this project)?$|^function slug already exists$|^duplicated? function slug$/;
    const duplicateConstraint=/^duplicate key value violates unique constraint (?=[a-z0-9_]*function)(?=[a-z0-9_]*slug)[a-z0-9_]+$/;
    check(namedProbe.has(text)||duplicateSlug.test(text)||duplicateConstraint.test(text),'COLLISION_HTTP_'+response.status);
  }

  const before=await list();
  check(!before.some(row=>row.slug===slug)&&!await current(),'PROBE_ALREADY_EXISTS');
  let ownedId,collisionStatus;
  try {
    const created=await json(await create(marker),'CREATE');
    check(created.slug===slug&&created.name===slug&&typeof created.id==='string'&&created.id.length>0,'CREATE_IDENTITY');
    ownedId=created.id;
    check(Number.isSafeInteger(created.version)&&created.version>=0,'CREATE_VERSION_INVALID');
    const first=await observeCreated(created);
    await observe(marker);
    const collision=await create(marker+'-replacement');
    collisionStatus=collision.status;
    await requireCollision(collision);
    const after=await current();
    check(after&&JSON.stringify(identity(after))===JSON.stringify(identity(first)),'COLLISION_CHANGED_PROBE');
    await observe(marker);
  } finally {
    const remaining=await current();
    if(remaining){
      check(ownedId&&remaining.id===ownedId,'CLEANUP_IDENTITY');
      const removed=await provider(url,'DELETE');
      check(removed.ok,'CLEANUP_HTTP_'+removed.status);
      await removed.body?.cancel();
    }
    const final=await list();
    check(!final.some(row=>row.slug===slug&&row.status!=='REMOVED'),'CLEANUP_NOT_VERIFIED');
    check(unrelated(before)===unrelated(final),'UNRELATED_FUNCTIONS_CHANGED');
  }
  return {status:'OWNER_RECEIVER_CREATE_ONLY_CONFIRMED',project,collisionStatus,existingFunctions:before.length,
    probeSlug:slug,probeId:ownedId,probeRemoved:true,productionAuthorized:false};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const nonce=randomBytes(12).toString('hex');
  console.log(JSON.stringify({status:'OWNER_RECEIVER_CREATE_PROOF_TARGET',project,probeSlug:'fq-owner-create-proof-'+nonce}));
  try { console.log(JSON.stringify(await rehearseOwnerReceiverCreate({token:process.env.SUPABASE_ACCESS_TOKEN,nonce}))); }
  catch(error) {
    console.error(/^OWNER_RECEIVER_CREATE_PROOF_[A-Z0-9_]+$/.test(error?.message)?error.message:'OWNER_RECEIVER_CREATE_PROOF_UNEXPECTED');
    process.exitCode=1;
  }
}
