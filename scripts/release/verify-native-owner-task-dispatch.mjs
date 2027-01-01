import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {verifyExistingNativeOwnerHandoff} from './native-owner-dispatch.mjs';
import {nativeDispatchRequestDigest} from './native-owner-dispatch-request.mjs';
const repo='hakaru4i-afk/freight-quotes-web';
const workflow=repo+'/.github/workflows/owner-register-task-dispatch.yml@refs/heads/main';
const sha=/^[a-f0-9]{40}$/;
const restored467=Object.freeze({
  source:'github:freight-quotes-web:issue:6864729242',record:'GH-FE-467',
  base:'2bcceae020f6d3fdf61dfeb4ee2559dc0b2c3dc0',dispatch:'17ae1c47-371f-409a-8fea-3b97b21f3a8b',
});
export function requireNativeDispatchJob(env){
  if(env.GITHUB_ACTIONS!=='true'||env.GITHUB_EVENT_NAME!=='workflow_dispatch'||
    env.GITHUB_REPOSITORY!==repo||env.GITHUB_REPOSITORY_ID!=='1437417858'||env.GITHUB_WORKFLOW_REF!==workflow||
    env.GITHUB_REF!=='refs/heads/main'||env.GITHUB_REF_PROTECTED!=='true'||
    env.GITHUB_ACTOR!=='hakaru4i-afk'||env.GITHUB_ACTOR_ID!=='349383214'||env.GITHUB_TRIGGERING_ACTOR!=='hakaru4i-afk'||
    env.GITHUB_RUN_ATTEMPT!=='1'||!sha.test(env.GITHUB_SHA??'')||!/^[1-9][0-9]{0,15}$/.test(env.GITHUB_RUN_ID??''))
    throw Error('NATIVE_OWNER_DISPATCH_UNTRUSTED_CONTEXT');
}
export async function verifyNativeDispatchJob(env,fetcher=fetch){
  requireNativeDispatchJob(env);
  const token=env.GH_TOKEN;
  if(!token) throw Error('NATIVE_OWNER_DISPATCH_READ_CREDENTIAL_REQUIRED');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(env.TASK_DEADLINE??'')||!Number.isFinite(Date.parse(env.TASK_DEADLINE))||new Date(env.TASK_DEADLINE).toISOString().slice(0,10)!==env.TASK_DEADLINE||
    !env.TASK_TITLE||env.TASK_TITLE.length>180||!env.TASK_DESCRIPTION||env.TASK_DESCRIPTION.length>3000)
    throw Error('NATIVE_OWNER_DISPATCH_INPUT_INVALID');
  const recovery467=env.TASK_SOURCE===restored467.source||env.TASK_RECORD_ID===restored467.record;
  if(recovery467&&(env.TASK_SOURCE!==restored467.source||env.TASK_RECORD_ID!==restored467.record||
    env.TASK_BASE_SHA!==restored467.base||env.TASK_UUID!==restored467.dispatch||env.TASK_DEADLINE!=='2027-01-04'))
    throw Error('NATIVE_OWNER_DISPATCH_467_RECOVERY_SCOPE');
  const gh=async path=>{
    const r=await fetcher('https://api.github.com/repos/'+repo+'/'+path,{method:'GET',redirect:'error',cache:'no-store',
      headers:{authorization:'Bearer '+token,accept:'application/vnd.github+json','x-github-api-version':'2022-11-28'},signal:AbortSignal.timeout(15000)});
    if(!r.ok)return {error:'GITHUB_HTTP_'+r.status};
    return r.json();
  };
  const proof=await verifyExistingNativeOwnerHandoff({register_name:env.TASK_REGISTER,record_id:env.TASK_RECORD_ID,
    source_key:env.TASK_SOURCE,feedback_id:env.TASK_FEEDBACK_ID,dispatch_key:env.TASK_UUID,github_branch:'owner-task/'+env.TASK_UUID},
    {gh,baseSha:env.TASK_BASE_SHA});
  if(recovery467&&proof.branchHead!==restored467.base)throw Error('NATIVE_OWNER_DISPATCH_467_BRANCH_CHANGED');
  const dispatchRequestDigest=nativeDispatchRequestDigest({ref:'main',inputs:{base_sha:env.TASK_BASE_SHA,
    deadline:env.TASK_DEADLINE,dispatch_key:env.TASK_UUID,feedback_id:env.TASK_FEEDBACK_ID,record_id:env.TASK_RECORD_ID,
    register:env.TASK_REGISTER,source_key:env.TASK_SOURCE,task_description:env.TASK_DESCRIPTION,task_title:env.TASK_TITLE}});
  return {...proof,workflowRunId:env.GITHUB_RUN_ID,workflowHead:env.GITHUB_SHA,attempt:1,dispatchRequestDigest};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{const receipt=await verifyNativeDispatchJob(process.env);writeFileSync(process.argv[2],JSON.stringify(receipt)+'\n',{flag:'wx',mode:0o600});
    console.log('NATIVE_OWNER_EXISTING_HANDOFF_VERIFIED');
  }catch(error){console.error(/^NATIVE_OWNER_DISPATCH_[A-Z_]+$/.test(error?.message??'')?error.message:'NATIVE_OWNER_DISPATCH_FAILED');process.exitCode=1;}
}
