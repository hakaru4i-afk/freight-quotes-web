import {isDeepStrictEqual} from 'node:util';
import {digest,qaProject,requireCheck,sha40,sha64} from './locked-release.mjs';
import {qaPackageFilename} from './locked-qa-runtime.mjs';

const project=qaProject;
const schema='freight_qa_rc20261110';
const slug='freight-owner-467-runner-dispatch-qa';
const management=`https://api.supabase.com/v1/projects/${project}/functions`;
const approvalFields=['status','project','slug','schema','sourceCommit','packageProofSha256','entrySha256',
  'reviewedWorkflowsSha256','productionAuthorized'];
const workflowIdFields=['runnerWorkflowId','sinkWorkflowId','finalizerWorkflowId'];
const workflowShaFields=['workflowSha','launcherJobSha','finalizerJobSha'];
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const providerLimit=1024*1024;
const check=(condition,code)=>requireCheck(condition,'OWNER_467_RUNNER_INSTALL_'+code);
const positive=value=>Number.isSafeInteger(value)&&value>0;
const commit=value=>typeof value==='string'&&sha40.test(value)&&!/^0{40}$/.test(value);
const exactFields=(value,fields)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===fields.length&&
  fields.every(key=>Object.hasOwn(value,key));

function verifyPackage(approval,packageBytes,entry,status='OWNER_467_RUNNER_INSTALL_APPROVED'){
  check(exactFields(approval,approvalFields)&&approval.status===status&&approval.project===project&&
    approval.slug===slug&&approval.schema===schema&&approval.productionAuthorized===false&&commit(approval.sourceCommit)&&
    [approval.packageProofSha256,approval.entrySha256,approval.reviewedWorkflowsSha256].every(value=>typeof value==='string'&&sha64.test(value)),
  'APPROVAL_UNVERIFIED');
  check(digest(packageBytes)===approval.packageProofSha256&&digest(entry)===approval.entrySha256,'PACKAGE_DIGEST_MISMATCH');
  let proof,source;
  try{
    proof=JSON.parse(decoder.decode(packageBytes));
    source=decoder.decode(entry);
  }catch{throw Error('OWNER_467_RUNNER_INSTALL_PACKAGE_FORMAT');}
  const workflows=proof?.reviewedWorkflows;
  check(proof?.environment==='isolated-qa-rc20261110'&&proof.project===project&&proof.function===slug&&proof.qaDataSchema===schema&&
    proof.sourceCommit===approval.sourceCommit&&proof.bundleSha256===approval.entrySha256&&proof.entrySha256===approval.entrySha256&&
    proof.uncompressedBytes===entry.length&&proof.verifyJwt===false&&proof.productionAuthorized===false&&proof.roundtrip==='PASS'&&
    proof.builder==='esbuild@0.25.12 direct ESM; lazy private archives'&&Buffer.from(source,'utf8').equals(entry)&&
    exactFields(workflows,[...workflowIdFields,...workflowShaFields])&&workflowIdFields.every(key=>positive(workflows[key]))&&
    new Set(workflowIdFields.map(key=>workflows[key])).size===workflowIdFields.length&&workflowShaFields.every(key=>commit(workflows[key]))&&
    proof.reviewedWorkflowsSha256===approval.reviewedWorkflowsSha256&&digest(JSON.stringify(workflows))===approval.reviewedWorkflowsSha256,
  'PACKAGE_UNVERIFIED');
  return source;
}

async function boundedBody(response,limit){
  check(response.body,'PROVIDER_BODY_REQUIRED');
  const reader=response.body.getReader(),chunks=[];
  let size=0;
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      check(size+value.length<=limit,'PROVIDER_BODY_TOO_LARGE');
      chunks.push(Buffer.from(value));
      size+=value.length;
    }
    return Buffer.concat(chunks,size);
  }finally{
    void reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}

async function providerJson(response){
  const raw=await boundedBody(response,providerLimit);
  try{return JSON.parse(decoder.decode(raw));}
  catch{throw Error('OWNER_467_RUNNER_INSTALL_PROVIDER_JSON_INVALID');}
}

function inventory(value){
  const rows=Array.isArray(value)?value:value?.functions;
  check(Array.isArray(rows)&&rows.every(row=>typeof row?.slug==='string'&&row.slug.length>0&&typeof row.id==='string'&&uuid.test(row.id))&&
    new Set(rows.map(row=>row.slug)).size===rows.length&&new Set(rows.map(row=>row.id)).size===rows.length,'CATALOGUE_INVALID');
  return [...rows].sort((a,b)=>a.slug.localeCompare(b.slug,'en'));
}

function identity(row,active){
  check(row?.slug===slug&&row.name===slug&&typeof row.id==='string'&&uuid.test(row.id)&&Number.isSafeInteger(row.version)&&
    row.version>=0&&(!active||row.status==='ACTIVE')&&(row.verify_jwt==null||row.verify_jwt===false)&&
    (row.import_map==null||row.import_map===false)&&(row.entrypoint_path==null||typeof row.entrypoint_path==='string'&&
      /(?:^|\/)index\.ts$/.test(row.entrypoint_path))&&(row.import_map_path==null||row.import_map_path===''),'TARGET_IDENTITY_UNPROVEN');
  return `${row.id}:${row.version}`;
}

async function readSource(response,metadata,maxBytes){
  const contentType=response.headers.get('content-type');
  check(contentType?.startsWith('multipart/form-data;'),'SOURCE_FORMAT_INVALID');
  const bytes=await boundedBody(response,maxBytes+16*1024);
  let form;
  try{form=await new Response(bytes,{headers:{'Content-Type':contentType}}).formData();}
  catch{throw Error('OWNER_467_RUNNER_INSTALL_SOURCE_FORMAT_INVALID');}
  let downloaded,hasMetadata=false;
  for(const [key,value] of form){
    if(key==='metadata'){
      check(!hasMetadata&&typeof value==='string','SOURCE_PART_INVALID');
      hasMetadata=true;
      continue;
    }
    check(!downloaded&&value instanceof File,'SOURCE_PART_INVALID');
    let filename;
    try{filename=qaPackageFilename(value.name,metadata,{legacyVersionZero:true});}
    catch{throw Error('OWNER_467_RUNNER_INSTALL_SOURCE_PART_INVALID');}
    check(filename==='index.ts','SOURCE_PART_INVALID');
    downloaded=Buffer.from(await value.arrayBuffer());
  }
  check(downloaded&&downloaded.length<=maxBytes,'SOURCE_BYTES_CHANGED');
  return downloaded;
}

async function verifySource(response,metadata,entry){
  check((await readSource(response,metadata,entry.length)).equals(entry),'SOURCE_BYTES_CHANGED');
}

function packageInputs(packageProofBytes,entry,token){
  check(Buffer.isBuffer(packageProofBytes)&&packageProofBytes.length>0&&packageProofBytes.length<=32*1024&&
    Buffer.isBuffer(entry)&&entry.length>0&&entry.length<=providerLimit,'PACKAGE_SIZE_INVALID');
  check(typeof token==='string'&&token.length>0&&token.length<=8192&&!/\s/.test(token),'TOKEN_REQUIRED');
  return [Buffer.from(packageProofBytes),Buffer.from(entry)];
}

function managementProvider(token,fetcher){
  return async(path,{body,sourceRead=false,allowAbsent=false}={})=>{
    const method=body===undefined?'GET':'POST';
    const headers={Authorization:'Bearer '+token,Accept:sourceRead?'multipart/form-data':'application/json'};
    if(typeof body==='string')headers['Content-Type']='application/json';
    let response;
    try{response=await fetcher(management+path,{method,headers,body,redirect:'error',cache:'no-store',
      signal:AbortSignal.timeout(method==='POST'?90000:15000)});}
    catch{throw Error('OWNER_467_RUNNER_INSTALL_PROVIDER_TRANSPORT');}
    if(allowAbsent&&response.status===404){void response.body?.cancel().catch(()=>{});return null;}
    if(response.status!==200&&!(method==='POST'&&response.status===201)){
      void response.body?.cancel().catch(()=>{});
      throw Error('OWNER_467_RUNNER_INSTALL_PROVIDER_HTTP_'+response.status);
    }
    return sourceRead?response:providerJson(response);
  };
}

function installReceipt(status,approval,current){
  return {status,project:approval.project,slug:approval.slug,schema:approval.schema,
    sourceCommit:approval.sourceCommit,packageProofSha256:approval.packageProofSha256,entrySha256:approval.entrySha256,
    reviewedWorkflowsSha256:approval.reviewedWorkflowsSha256,id:current.id,version:current.version,adapterReadbackVerified:true,
    productionAuthorized:false};
}

// The trusted caller verifies the exact installation approval and the native
// history of prior attempts. This single-process guard also prevents retrying
// a possible create if the same caller invokes the installer twice.
export function createOwner467RunnerAdapterInstaller({verifyInstallApproval,beforeCreate,fetcher=fetch}={}){
  check(typeof verifyInstallApproval==='function'&&typeof fetcher==='function'&&
    (beforeCreate===undefined||typeof beforeCreate==='function'),'TRUSTED_FACTORY_REQUIRED');
  let attempted=false;
  return async function install({evidence,packageProofBytes,entry,token}={}){
    check(!attempted,'CREATE_ALREADY_ATTEMPTED');
    const [packageCopy,entryCopy]=packageInputs(packageProofBytes,entry,token);
    const approval=Object.freeze({...await verifyInstallApproval(evidence)});
    const source=verifyPackage(approval,packageCopy,entryCopy);
    check(!attempted,'CREATE_ALREADY_ATTEMPTED');
    const provider=managementProvider(token,fetcher);
    const before=inventory(await provider(''));
    const target='/'+slug;
    check(!before.some(row=>row.slug===slug)&&await provider(target,{allowAbsent:true})===null,'SLUG_ALREADY_EXISTS');

    if(beforeCreate)await beforeCreate();
    check(!attempted,'CREATE_ALREADY_ATTEMPTED');
    attempted=true;
    let created;
    try{
      created=await provider('',{body:JSON.stringify({slug,name:slug,body:source,verify_jwt:false})});
    }catch{throw Error('OWNER_467_RUNNER_INSTALL_CREATE_OUTCOME_UNKNOWN');}
    const expected=identity(created,false);
    check(!before.some(row=>row.id===created.id),'TARGET_IDENTITY_UNPROVEN');
    const current=await provider(target);
    check(identity(current,true)===expected,'TARGET_CHANGED');
    await verifySource(await provider(target+'/body',{sourceRead:true}),current,entryCopy);
    check(identity(await provider(target),true)===expected,'TARGET_CHANGED');
    const after=inventory(await provider(''));
    check(isDeepStrictEqual(after.filter(row=>row.slug!==slug),before),'CATALOGUE_CHANGED');
    check(identity(after.find(row=>row.slug===slug),true)===expected,'TARGET_CHANGED');
    return installReceipt('OWNER_467_RUNNER_ADAPTER_INSTALLED',approval,current);
  };
}

const previousFields=['status','project','slug','schema','sourceCommit','packageProofSha256','entrySha256','reviewedWorkflowsSha256',
  'id','version','adapterReadbackVerified','productionAuthorized'];

function verifyPrevious(previous,approval){
  check(exactFields(previous,previousFields)&&previous.status==='OWNER_467_RUNNER_ADAPTER_INSTALLED'&&previous.project===project&&
    previous.slug===slug&&previous.schema===schema&&previous.adapterReadbackVerified===true&&previous.productionAuthorized===false&&
    commit(previous.sourceCommit)&&typeof previous.id==='string'&&uuid.test(previous.id)&&Number.isSafeInteger(previous.version)&&
    previous.version>=0&&previous.version<=Number.MAX_SAFE_INTEGER-2&&
    [previous.packageProofSha256,previous.entrySha256,previous.reviewedWorkflowsSha256].every(value=>typeof value==='string'&&sha64.test(value)),
  'PREVIOUS_RECEIPT_UNVERIFIED');
  check(previous.entrySha256!==approval.entrySha256&&previous.reviewedWorkflowsSha256!==approval.reviewedWorkflowsSha256,
    'REPLACEMENT_PIN_UNCHANGED');
}

function replacementBody(entry) {
  const form=new FormData();
  form.set('metadata',JSON.stringify({name:slug,entrypoint_path:'index.ts',verify_jwt:false}));
  form.append('file',new Blob([entry],{type:'application/octet-stream'}),'index.ts');
  return form;
}

function hasExactEntrypoint(metadata) {
  return typeof metadata.entrypoint_path==='string'&&
    qaPackageFilename(metadata.entrypoint_path.replace(/^file:\/\//,''),metadata)==='index.ts';
}

function requireExactGeneration(metadata,expected,bundle) {
  check(identity(metadata,true)===expected&&metadata.verify_jwt===false&&metadata.import_map===false&&
    hasExactEntrypoint(metadata)&&typeof metadata.ezbr_sha256==='string'&&sha64.test(metadata.ezbr_sha256)&&
    (bundle===undefined||metadata.ezbr_sha256===bundle),'ROLLBACK_GENERATION_UNVERIFIED');
}

// A provider list may omit package metadata. Exact package proof always comes
// from the dedicated target GET and body; any fields supplied by the list must agree.
function requireCataloguePackage(row,bundle) {
  check((row.ezbr_sha256==null||row.ezbr_sha256===bundle)&&
    (row.entrypoint_path==null||hasExactEntrypoint(row)),'ROLLBACK_CATALOGUE_PACKAGE_CHANGED');
}

function requireUnchangedCatalogue(before,observed,expected){
  check(isDeepStrictEqual(observed.filter(row=>row.slug!==slug),before.filter(row=>row.slug!==slug)),'CATALOGUE_CHANGED');
  const target=observed.find(row=>row.slug===slug);
  check(identity(target,true)===expected,'TARGET_CHANGED');
  return target;
}

export class Owner467VerifiedRollbackError extends Error {
  constructor(receipt,cause){
    super('OWNER_467_RUNNER_INSTALL_REBIND_FAILED_ROLLBACK_VERIFIED',{cause});
    this.receipt=Object.freeze(receipt);
  }
}

// One forward write and, only after an exact acknowledgement, one compensation
// in the same protected run. These provider reads are not a compare-and-swap.
export function createOwner467RunnerAdapterReplacer({verifyReplacementApproval,beforeReplace,beforeRollback,fetcher=fetch}={}){
  check(typeof verifyReplacementApproval==='function'&&typeof beforeReplace==='function'&&typeof fetcher==='function'&&
    (beforeRollback===undefined||typeof beforeRollback==='function'),'TRUSTED_REPLACEMENT_FACTORY_REQUIRED');
  let attempted=false;
  return async function replace({evidence,packageProofBytes,entry,token}={}){
    check(!attempted,'REPLACEMENT_ALREADY_ATTEMPTED');
    const [packageCopy,entryCopy]=packageInputs(packageProofBytes,entry,token);
    const verified=await verifyReplacementApproval(evidence);
    const approval=Object.freeze({...verified?.approval}),previous=Object.freeze({...verified?.previous});
    verifyPackage(approval,packageCopy,entryCopy,'OWNER_467_RUNNER_REPLACEMENT_APPROVED');
    verifyPrevious(previous,approval);
    check(!attempted,'REPLACEMENT_ALREADY_ATTEMPTED');

    const provider=managementProvider(token,fetcher),target='/'+slug;
    const oldIdentity=`${previous.id}:${previous.version}`;
    const priorSnapshot=inventory(await provider(''));
    check(identity(priorSnapshot.find(row=>row.slug===slug),true)===oldIdentity,'PREVIOUS_TARGET_CHANGED');
    const current=await provider(target);
    check(identity(current,true)===oldIdentity,'PREVIOUS_TARGET_CHANGED');
    if(beforeRollback){
      requireExactGeneration(current,oldIdentity);
      requireCataloguePackage(priorSnapshot.find(row=>row.slug===slug),current.ezbr_sha256);
    }
    await beforeReplace(current);
    const oldSource=await readSource(await provider(target+'/body',{sourceRead:true}),current,providerLimit);
    check(digest(oldSource)===previous.entrySha256,'PREVIOUS_SOURCE_CHANGED');
    const original=await provider(target);
    check(identity(original,true)===oldIdentity,'PREVIOUS_TARGET_CHANGED');
    if(beforeRollback)requireExactGeneration(original,oldIdentity,current.ezbr_sha256);
    check(!attempted,'REPLACEMENT_ALREADY_ATTEMPTED');
    attempted=true;
    let updated;
    try{updated=await provider('/deploy?slug='+slug,{body:replacementBody(entryCopy)});}
    catch{throw Error('OWNER_467_RUNNER_INSTALL_REPLACEMENT_OUTCOME_UNKNOWN');}
    const expected=`${previous.id}:${previous.version+1}`;
    check(identity(updated,true)===expected,'REPLACEMENT_IDENTITY_UNPROVEN');

    let active;
    try{
      active=await provider(target);
      check(identity(active,true)===expected,'TARGET_CHANGED');
      if(beforeRollback)requireExactGeneration(active,expected,updated.ezbr_sha256);
      await verifySource(await provider(target+'/body',{sourceRead:true}),active,entryCopy);
      const stable=await provider(target);
      check(identity(stable,true)===expected,'TARGET_CHANGED');
      if(beforeRollback)requireExactGeneration(stable,expected,active.ezbr_sha256);
      const catalogued=requireUnchangedCatalogue(priorSnapshot,inventory(await provider('')),expected);
      if(beforeRollback)requireCataloguePackage(catalogued,active.ezbr_sha256);
    }catch(error){
      const unavailable=/^OWNER_467_RUNNER_INSTALL_PROVIDER_(?:TRANSPORT|HTTP_5[0-9][0-9]|BODY_REQUIRED|JSON_INVALID)$/;
      if(!beforeRollback||!unavailable.test(error?.message??''))throw error;
      const confirmed=await provider(target);
      requireExactGeneration(confirmed,expected,active?.ezbr_sha256??updated.ezbr_sha256);
      await verifySource(await provider(target+'/body',{sourceRead:true}),confirmed,entryCopy);
      await beforeRollback();
      const stable=await provider(target);
      requireExactGeneration(stable,expected,confirmed.ezbr_sha256);
      const catalogued=requireUnchangedCatalogue(priorSnapshot,inventory(await provider('')),expected);
      requireCataloguePackage(catalogued,confirmed.ezbr_sha256);

      const restoredIdentity=`${previous.id}:${previous.version+2}`;
      let restored;
      try{
        const acknowledgement=await provider('/deploy?slug='+slug,{body:replacementBody(oldSource)});
        check(identity(acknowledgement,true)===restoredIdentity,'ROLLBACK_ACKNOWLEDGEMENT_UNVERIFIED');
        restored=await provider(target);
        requireExactGeneration(restored,restoredIdentity);
        await verifySource(await provider(target+'/body',{sourceRead:true}),restored,oldSource);
        requireExactGeneration(await provider(target),restoredIdentity,restored.ezbr_sha256);
        const restoredCatalogue=requireUnchangedCatalogue(priorSnapshot,inventory(await provider('')),restoredIdentity);
        requireCataloguePackage(restoredCatalogue,restored.ezbr_sha256);
      }catch(cause){throw Error('OWNER_467_RUNNER_INSTALL_ROLLBACK_OUTCOME_UNKNOWN',{cause});}
      throw new Owner467VerifiedRollbackError({
        ...installReceipt('OWNER_467_RUNNER_ADAPTER_ROLLBACK_VERIFIED',previous,restored),
        originalVersion:previous.version,rebindVersion:previous.version+1,
        originalProviderBundleSha256:current.ezbr_sha256,restoredProviderBundleSha256:restored.ezbr_sha256,
        providerBundleMatchesOriginal:restored.ezbr_sha256===current.ezbr_sha256
      },error);
    }
    return {...installReceipt('OWNER_467_RUNNER_ADAPTER_REPLACED',approval,active),
      previous:{id:previous.id,version:previous.version,entrySha256:previous.entrySha256,packageProofSha256:previous.packageProofSha256,
        reviewedWorkflowsSha256:previous.reviewedWorkflowsSha256}};
  };
}
