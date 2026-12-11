import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildQaApi} from '../scripts/release/locked-qa-package.mjs';
import {checkoutSha} from '../scripts/release/locked-evidence-run.mjs';
import {attestTask25Route} from '../scripts/release/locked-qa-task25-route.mjs';
import {prepareTask25Broker} from '../scripts/release/locked-qa-task25-broker-deploy.mjs';
import {readLock,requireCheck,digest} from '../scripts/release/locked-release.mjs';
import {matchesTask25Pair,task25,task25FunctionUrl} from '../scripts/release/locked-qa-task25.mjs';

const repository='hakaru4i-afk/freight-quotes-web', owner='hakaru4i-afk', origin='https://hakaru4i-afk.github.io';
const filename='task25-storage-probe.txt', secret=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);

export function probeIdentity(lock,env,event) {
 const inputs=event?.inputs||{};
 requireCheck(matchesTask25Pair(lock)&&env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===repository&&
  env.GITHUB_WORKFLOW_REF===repository+'/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main'&&
  env.GITHUB_JOB==='task25-probe'&&env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
  env.GITHUB_ACTOR===owner&&env.GITHUB_TRIGGERING_ACTOR===owner&&env.GITHUB_ACTOR_ID==='349383214'&&
  env.FREIGHT_QA_BROKER_WINDOW==='task25-probe'&&env.GITHUB_RUN_ATTEMPT==='1'&&
  /^[1-9][0-9]{0,18}$/.test(env.GITHUB_RUN_ID??'')&&inputs.diagnostic_mode==='task25_probe'&&
  Object.entries(inputs).every(([key,value])=>key==='diagnostic_mode'||value===''),
  'TASK25_PROBE_CONTEXT_REJECTED');
 return {runId:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,order:'QA-CI-'+env.GITHUB_RUN_ID+'-TASK25-PROBE',filename,project:task25.project,
  frontendSha:lock.frontendSha,backendSha:lock.backendSha,productionAuthorized:false};
}

export async function probeLifecycle(intent,route,{broker,api}) {
 const payload=Buffer.from('Synthetic QA Storage probe '+intent.runId+'\n','utf8');
 const order={order:intent.order};
 const listPath='/api/documents?'+new URLSearchParams(order);
 const good=async response=>{
  requireCheck(response.status===200,'TASK25_PROBE_API_HTTP_'+response.status);
  return response.json();
 };
 const invalid=await api('/api/session',{deploymentId:route.deploymentId+'_invalid'});
 requireCheck(invalid.status===412&&(await invalid.json()).error==='QA_DEPLOYMENT_MISMATCH','TASK25_PROBE_STALE_DEPLOYMENT_NOT_REJECTED');
 let session, uploadIntent=false, fileId, access, initialFailure;
 const list=()=>api(listPath,{session}).then(good);
 const filePath=()=>'/api/documents/file?'+new URLSearchParams({id:fileId,access});
 try{
  const issued=await broker('issue');
  requireCheck(issued.status===200&&issued.data.ok&&issued.data.qaDataSchema===task25.schema&&issued.data.prefix==='OWNER'&&
   issued.data.login==='rc20261110-owner'&&secret(issued.data.password),'TASK25_PROBE_ISSUE_REJECTED');
  const login=await good(await api('/api/auth',{json:{action:'login',login:issued.data.login,password:issued.data.password}}));
  requireCheck(secret(login.sessionToken),'TASK25_PROBE_LOGIN_REJECTED');
  session=login.sessionToken;
  const profile=await good(await api('/api/session',{session}));
  requireCheck(profile.role==='owner','TASK25_PROBE_ROLE_REJECTED');
  const before=await list();
  requireCheck(Array.isArray(before.files)&&before.files.length===0,'TASK25_PROBE_ORDER_NOT_EMPTY');
  const form=new FormData();
  form.set('order',intent.order);
  form.append('files',new Blob([payload],{type:'text/plain'}),filename);
  uploadIntent=true;
  await good(await api('/api/documents',{form,session}));
  const after=await list();
  requireCheck(after.files?.length===1&&after.files[0].name===filename&&typeof after.files[0].id==='string'&&after.files[0].id&&
   typeof after.access==='string'&&after.access,'TASK25_PROBE_UPLOAD_NOT_OBSERVED');
  fileId=after.files[0].id;
  access=after.access;
  const download=await api(filePath(),{session});
  requireCheck(download.status===200&&digest(Buffer.from(await download.arrayBuffer()))===digest(payload),'TASK25_PROBE_STORAGE_BYTES_MISMATCH');
 }catch(error){initialFailure=error;}
 let cleanupFailure;
 try{
  if(uploadIntent){
   const observed=await list();
   requireCheck(Array.isArray(observed.files)&&observed.files.every(x=>x.name===filename)&&observed.files.length<=1,'TASK25_PROBE_UNEXPECTED_FILES');
   if(observed.files.length){
    fileId??=observed.files[0].id;
    access??=observed.access;
    requireCheck(fileId===observed.files[0].id&&typeof fileId==='string'&&fileId&&typeof access==='string'&&access,
     'TASK25_PROBE_CLEANUP_IDENTITY_MISMATCH');
    const removed=await good(await api('/api/documents',{session,json:{action:'remove',order:intent.order,id:fileId}}));
    requireCheck(removed.removed===true,'TASK25_PROBE_STORAGE_DELETE_NOT_CONFIRMED');
   }else requireCheck(Boolean(initialFailure),'TASK25_PROBE_STORAGE_DELETE_NOT_CONFIRMED');
   requireCheck((await list()).files?.length===0,'TASK25_PROBE_STORAGE_LIST_NOT_EMPTY');
   if(fileId)requireCheck([403,404,410].includes((await api(filePath(),{session})).status),'TASK25_PROBE_STORAGE_STILL_READABLE');
  }
 }catch(error){cleanupFailure=error;}
 let closed=false;
 for(let n=0;n<3&&!closed;n++){
  try{
   const done=await broker('finish');
   closed=done.status===200&&done.data.ok===true&&done.data.closed===true&&done.data.qaDataSchema===task25.schema;
  }catch{}
 }
 requireCheck(closed,'TASK25_PROBE_LEASE_CLOSURE_UNVERIFIED');
 if(session){
  const revoked=await good(await api('/api/session',{session}));
  requireCheck(revoked.authenticated===false&&revoked.role===null,'TASK25_PROBE_SESSION_REVOCATION_UNVERIFIED');
 }
 if(cleanupFailure)throw cleanupFailure;
 if(initialFailure)throw initialFailure;
 return {upload:true,download:true,deletedAndUnreadable:true,sessionRevoked:true,leaseClosed:true,staleDeploymentRejected:true,contentSha256:digest(payload)};
}

async function main(){
 const env=process.env, lock=readLock(), event=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8'));
 const intent=probeIdentity(lock,env,event), intentPath=join(env.RUNNER_TEMP,'task25-probe-intent.json');
 if(process.argv[2]==='--intent'){
  writeFileSync(intentPath,JSON.stringify(intent),{flag:'wx',mode:0o600});
  return;
 }
 requireCheck(readFileSync(intentPath,'utf8')===JSON.stringify(intent),'TASK25_PROBE_INTENT_MISMATCH');
 const source=process.argv[2];
 checkoutSha(source,lock.backendSha,{cleanPath:'src'});
 const tmp=mkdtempSync(join(tmpdir(),'task25-probe-api-'));
 let proof;
 try{proof=buildQaApi(source,join(tmp,'api'),lock,{dedicated:true});}
 finally{rmSync(tmp,{recursive:true,force:true});}
 const token=env.SUPABASE_ACCESS_TOKEN;
 const attest=async()=>{
  const route=await attestTask25Route(lock,proof,token);
  const broker=await (await prepareTask25Broker(lock,token))(route,{attestOnly:true});
  return {route,broker};
 };
 const before=await attest();
 requireCheck(env.ACTIONS_ID_TOKEN_REQUEST_URL&&env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,'TASK25_PROBE_OIDC_REQUIRED');
 const oidc=new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
 requireCheck(oidc.protocol==='https:'&&!oidc.port&&!oidc.username&&!oidc.password&&
  oidc.hostname.endsWith('.actions.githubusercontent.com'),'TASK25_PROBE_OIDC_DESTINATION_REJECTED');
 oidc.searchParams.set('audience','freight-isolated-qa-credentials');
 const request=(url,opts={})=>fetch(url,{...opts,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
 const broker=async action=>{
  const r=await request(oidc,{headers:{Authorization:'Bearer '+env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}});
  requireCheck(r.ok,'TASK25_PROBE_OIDC_UNAVAILABLE');
  const {value}=await r.json();
  requireCheck(typeof value==='string'&&value,'TASK25_PROBE_OIDC_EMPTY');
  const response=await request(task25FunctionUrl(task25.broker),{method:'POST',
   headers:{Authorization:'Bearer '+value,'Content-Type':'application/json'},
   body:JSON.stringify({action,actor:'owner',deploymentId:before.route.deploymentId})});
  requireCheck(response.headers.get('x-sb-edge-region')===task25.region,'TASK25_PROBE_BROKER_REGION_MISMATCH');
  return {status:response.status,data:await response.json()};
 };
 const api=(path,{session,json,form,deploymentId=before.route.deploymentId}={})=>{
  const endpoint=task25FunctionUrl(task25.api);
  const resource=new URL(path,origin);
  endpoint.pathname+=resource.pathname;
  for(const [key,value] of resource.searchParams)endpoint.searchParams.set(key,value);
  return request(endpoint,{method:json||form?'POST':'GET',headers:{Origin:origin,'x-freight-qa-deployment':deploymentId,
   ...(session?{Authorization:'Bearer '+session}:{}),...(json?{'Content-Type':'application/json'}:{})},
   body:json?JSON.stringify(json):form});
 };
 const result=await probeLifecycle(intent,before.route,{broker,api});
 const after=await attest();
 requireCheck(JSON.stringify(before)===JSON.stringify(after),'TASK25_PROBE_DEPLOYMENT_CHANGED');
 writeFileSync(join(env.RUNNER_TEMP,'task25-probe-result.json'),JSON.stringify({...intent,...result,
  apiDeploymentId:before.route.deploymentId,brokerVersion:before.broker.version,brokerBundle:before.broker.bundle})+'\n',
 {flag:'wx',mode:0o600});
 console.log('TASK25_OIDC_STORAGE_PROBE_PASS');
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{await main();}
 catch(e){console.error(/^TASK25_[A-Z0-9_]+$/.test(e?.message)?e.message:'TASK25_PROBE_UNVERIFIED');process.exitCode=1;}
}

