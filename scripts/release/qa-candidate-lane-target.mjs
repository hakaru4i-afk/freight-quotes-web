// Candidate-lane verification only. The existing main release gate remains
// unchanged. This module cannot deploy, issue release evidence or publish.
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {request} from './locked-qa-runtime.mjs';
const project='ibclzdkxiozbzmniiygv',repository='hakaru4i-afk/freight-quotes-web';
const workflow=repository+'/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main';
const sha=/^[a-f0-9]{40}$/,hash=/^[a-f0-9]{64}$/,uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const digest=value=>createHash('sha256').update(value).digest('hex');
export function laneIdentity(input){
 const {frontendSha,backendSha,workflowSha,runId,attempt}=input??{};
 assert.ok([frontendSha,backendSha,workflowSha].every(v=>typeof v==='string'&&sha.test(v)),'QA_LANE_INVALID_SOURCE');
 assert.ok(typeof runId==='string'&&/^[1-9][0-9]{0,17}$/.test(runId)&&Number.isSafeInteger(attempt)&&attempt>=1&&attempt<=99999,'QA_LANE_INVALID_RUN');
 const identity={frontendSha,backendSha,workflowSha,runId,attempt};
 const lane='rc'+digest(JSON.stringify(identity)).slice(0,20);
 return {...identity,lane,project,schema:'freight_qa_'+lane,runnerRole:'freight_qa_'+lane+'_runner',
  bucket:'freight-documents-qa-'+lane,apiFunction:'freight-api-qa-'+lane,brokerFunction:'freight-qa-credential-broker-'+lane,actorPrefix:lane+'-'};
}
export function checkLaneManifest(manifest,expected){
 const lane=laneIdentity(expected);
 for(const [key,value] of Object.entries(lane))assert.equal(manifest?.[key],value,'QA_LANE_MANIFEST_MISMATCH:'+key);
 assert.equal(manifest.releaseAuthorized,false);assert.equal(manifest.provisioningRequired,true);
 const files=manifest.files;
 assert.ok(files&&typeof files==='object'&&!Array.isArray(files));
 for(const [path,value] of Object.entries(files))assert.ok(/^(api|broker)\/[A-Za-z0-9_.-]+\.(?:mjs|ts|json)$/.test(path)&&!path.includes('..')&&typeof value==='string'&&hash.test(value),'QA_LANE_INVALID_PACKAGE_FILE');
 for(const path of ['api/index.ts','api/deno.json','broker/index.ts','broker/policy.mjs'])assert.ok(Object.hasOwn(files,path),'QA_LANE_PACKAGE_INCOMPLETE:'+path);
 return lane;
}
export function requireProtectedLaneJob(lane,env=process.env){
 assert.ok(env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===repository&&env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_WORKFLOW_REF===workflow&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_ACTOR==='hakaru4i-afk'&&env.GITHUB_ACTOR_ID==='349383214'&&env.GITHUB_TRIGGERING_ACTOR==='hakaru4i-afk','QA_LANE_PROTECTED_MAIN_REQUIRED');
 assert.equal(env.GITHUB_SHA,lane.workflowSha,'QA_LANE_WORKFLOW_SHA_MISMATCH');
 assert.equal(env.GITHUB_RUN_ID,lane.runId,'QA_LANE_RUN_MISMATCH');
 assert.equal(env.GITHUB_RUN_ATTEMPT,String(lane.attempt),'QA_LANE_ATTEMPT_MISMATCH');
}
function deployment(meta,slug){
 assert.ok(meta?.slug===slug&&meta.status==='ACTIVE'&&meta.verify_jwt===false&&uuid.test(meta.id)&&Number.isSafeInteger(meta.version)&&meta.version>0&&hash.test(meta.ezbr_sha256),'QA_LANE_PROVIDER_METADATA_MISMATCH');
 return {id:meta.id,version:meta.version,bundle:meta.ezbr_sha256,function:slug};
}
// Verify the actual uploaded sources, rather than trusting a deployment
// response or a caller-provided digest. All files must match the exact
// reviewed package; a provider format change blocks the diagnostic.
export async function verifyLaneDownload(form,meta,files,part){
 const expected=Object.fromEntries(Object.entries(files).filter(([k])=>k.startsWith(part+'/')).map(([k,v])=>[k.slice(part.length+1),v]));
 const prefix='/tmp/user_fn_'+[project,meta.id,meta.version].join('_')+'/';
 const seen=new Set();
 for(const [key,value] of form){
  if(key==='metadata'&&typeof value==='string')continue;
  assert.ok(value instanceof File,'QA_LANE_DOWNLOAD_UNEXPECTED_PART');
  let name=value.name;
  if(name.startsWith(prefix))name=name.slice(prefix.length);
  if(name.startsWith('source/'))name=name.slice(7);
  assert.ok(Object.hasOwn(expected,name)&&!seen.has(name),'QA_LANE_DOWNLOAD_UNEXPECTED_FILE:'+name);
  assert.equal(digest(Buffer.from(await value.arrayBuffer())),expected[name],'QA_LANE_DOWNLOAD_HASH_MISMATCH:'+name);
  seen.add(name);
 }
 assert.equal(seen.size,Object.keys(expected).length,'QA_LANE_DOWNLOAD_INCOMPLETE');
}
export async function attestCandidateLane(manifest,expected,token,{env=process.env,read=request}={}){
 const lane=checkLaneManifest(manifest,expected);
 requireProtectedLaneJob(lane,env);
 assert.ok(typeof token==='string'&&token.length>0,'QA_LANE_PROVIDER_READBACK_REQUIRED');
 const headers={Authorization:'Bearer '+token};
 const apiOrigin='https://'+project+'.supabase.co/functions/v1/';
 const management='https://api.supabase.com/v1/projects/'+project+'/functions/';
 const verify=async (slug,part)=>{
  const url=management+slug;
  const meta=await (await read(url,headers)).json();
  const identity=deployment(meta,slug);
  const response=await read(url+'/body',{...headers,Accept:'multipart/form-data'});
  assert.ok(response.headers.get('content-type')?.startsWith('multipart/form-data;'),'QA_LANE_DOWNLOAD_FORMAT');
  await verifyLaneDownload(await response.formData(),meta,manifest.files,part);
  const confirm=deployment(await (await read(url,headers)).json(),slug);
  assert.deepEqual(confirm,identity,'QA_LANE_DEPLOYMENT_CHANGED');
  return identity;
 };
 const [api,broker]=await Promise.all([verify(lane.apiFunction,'api'),verify(lane.brokerFunction,'broker')]);
 const health=await (await read(apiOrigin+lane.apiFunction+'/health')).json();
 assert.deepEqual([health.ok,health.environment,health.projectRef,health.qaRun,health.backendSha,health.deploymentId],
  [true,'staging',project,lane.lane,lane.backendSha,[project,api.id,api.version].join('_')],'QA_LANE_HEALTH_MISMATCH');
 return {...lane,api,broker,apiBase:apiOrigin+lane.apiFunction,brokerEndpoint:apiOrigin+lane.brokerFunction,packageManifestSha256:digest(JSON.stringify(manifest)),scope:'CANDIDATE_LANE_PROVIDER_READBACK',releaseAuthorized:false};
}
