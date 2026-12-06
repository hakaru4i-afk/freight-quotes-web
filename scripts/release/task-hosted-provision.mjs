// Permanent main-only adapter for the trusted hosted schema provisioner.
// No candidate source, no release-lock, no OIDC/session or publication rights.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ghJson} from './locked-release.mjs';
const frontend='hakaru4i-afk/freight-quotes-web',backend='hakaru4i-afk/freight-quotes';
const project='ibclzdkxiozbzmniiygv',workflow='.github/workflows/isolated-qa-oidc-browser.yml';
const sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x)&&!/^0+$/.test(x);
const must=(ok,code)=>{if(!ok)throw Error(code);};
export function hostedSqlProvider(token,request=fetch){
 must(typeof token==='string'&&token.length>0&&typeof request==='function','TASK_PROVISION_EXISTING_PROVIDER_CREDENTIAL_REQUIRED');
 return async ({project:target,query,readOnly})=>{
  must(target===project&&typeof query==='string'&&query.length>0&&query.length<1000000&&typeof readOnly==='boolean','TASK_PROVISION_PROVIDER_TARGET_INVALID');
  // The trusted backend renderer controls SQL. An ambiguous write is never
  // retried. Never include SQL, provider response bodies or tokens in logs.
  let response;
  try{response=await request('https://api.supabase.com/v1/projects/'+project+'/database/query',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({query,read_only:readOnly}),redirect:'error',signal:AbortSignal.timeout(180000)});}
  catch{throw Error('TASK_PROVISION_PROVIDER_REQUEST_UNCERTAIN');}
  must(response?.status===201,'TASK_PROVISION_PROVIDER_HTTP_'+String(response?.status||0));
  try{return await response.json();}catch{throw Error('TASK_PROVISION_PROVIDER_RESPONSE_INVALID');}
 };
}
export async function runHostedSchemaProvision({env,event,scope,gitHead,gitClean,loadProvisioner,readGitHub,queryProvider}){
 must(env?.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===frontend&&env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_WORKFLOW_REF===frontend+'/'+workflow+'@refs/heads/main'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_ACTOR==='hakaru4i-afk'&&env.GITHUB_ACTOR_ID==='349383214'&&env.GITHUB_TRIGGERING_ACTOR==='hakaru4i-afk'&&env.GITHUB_JOB==='individual-task-provision','TASK_PROVISION_PROTECTED_JOB_REQUIRED');
 must(scope?.kind==='protected-individual-provision-scope-v1'&&scope.scopeVerified===true&&scope.qaAccepted===false&&scope.mergeAuthorized===false&&scope.releaseAuthorized===false&&scope.workflowSha===env.GITHUB_SHA&&scope.runId===Number(env.GITHUB_RUN_ID)&&scope.attempt===Number(env.GITHUB_RUN_ATTEMPT)&&[scope.frontendSha,scope.backendSha,scope.backendBaseSha,scope.workflowSha].every(sha)&&typeof scope.sourceDigest==='string'&&/^[a-f0-9]{64}$/.test(scope.sourceDigest),'TASK_PROVISION_SCOPE_INVALID');
 must(typeof gitHead==='function'&&typeof gitClean==='function'&&typeof loadProvisioner==='function'&&typeof readGitHub==='function'&&typeof queryProvider==='function','TASK_PROVISION_ADAPTER_INVALID');
 const branch=await readGitHub(backend,'branches/main');
 must(branch?.protected===true&&branch.protection?.enabled===true&&branch.commit?.sha===scope.backendBaseSha&&await gitHead()===scope.backendBaseSha&&await gitClean()===true,'TASK_PROVISION_TRUSTED_BACKEND_CHECKOUT_REQUIRED');
 const provisioner=await loadProvisioner();
 must(typeof provisioner==='function','TASK_PROVISION_TRUSTED_IMPLEMENTATION_NOT_INSTALLED');
 const receipt=await provisioner({env,event,scope,trustedBackendSha:scope.backendBaseSha,readGitHub,queryProvider});
 must(receipt?.kind==='hosted-individual-schema-v1'&&['id','revision','frontendSha','backendSha','workflowSha','sourceDigest'].every(k=>receipt[k]===scope[k])&&receipt.runId===String(scope.runId)&&receipt.attempt===scope.attempt&&receipt.schemaProvisioned===true&&receipt.storageProvisioned===false&&receipt.runtimeAccepted===false&&receipt.mergeAuthorized===false&&receipt.releaseAuthorized===false,'TASK_PROVISION_RECEIPT_INVALID');
 return receipt;
}
if(process.argv[1]===import.meta.filename){
 try{
  const env=process.env,root=resolve(env.GITHUB_WORKSPACE,'trusted-backend');
  const scope=JSON.parse(readFileSync(join(env.RUNNER_TEMP,'fq-task-provision-scope.json'),'utf8'));
  const event=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8'));
  const git=args=>execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:30000}).trim();
  const readGitHub=(repo,path)=>{
   must([frontend,backend].includes(repo),'TASK_PROVISION_REPOSITORY_INVALID');
   const token=repo===frontend?env.GH_TOKEN:env.BACKEND_QA_READ_TOKEN;
   must(typeof token==='string'&&token.length>0,'TASK_PROVISION_EXISTING_READ_CREDENTIAL_REQUIRED');
   return ghJson('repos/'+repo+'/'+path,token);
  };
  const result=await runHostedSchemaProvision({env,event,scope,gitHead:()=>git(['rev-parse','HEAD']),gitClean:()=>git(['status','--porcelain','--untracked-files=all'])==='',loadProvisioner:async()=>(await import(pathToFileURL(join(root,'scripts/qa/prepare-candidate-lane.mjs')).href)).provisionHostedCandidateLane,readGitHub,queryProvider:hostedSqlProvider(env.SUPABASE_ACCESS_TOKEN)});
  console.log('TASK_SCHEMA_PROVISIONED_NOT_RUNTIME_OR_MERGE_AUTHORIZATION',JSON.stringify({runId:result.runId,attempt:result.attempt,schemaProvisioned:result.schemaProvisioned,storageProvisioned:false,runtimeAccepted:false}));
 }catch(error){console.error(/^(TASK_PROVISION|QA_LANE)_[A-Z0-9_]+$/.test(error?.message||'')?error.message:'TASK_PROVISION_FAILED');process.exitCode=1;}
}
