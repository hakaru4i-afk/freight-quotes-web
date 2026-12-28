import {exactBrokerAction,brokerRuntimeId} from './helpers/task25-broker-binding.mjs';
import {attestCleanupBroker} from '../scripts/release/locked-qa-task25-broker-deploy.mjs';
import {protectedQaEvent} from './helpers/protected-qa-event.mjs';
import {appendFileSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {weeklyDiagnosticIdentity} from '../scripts/release/locked-evidence-run.mjs';
import {readQaStagingLock} from '../scripts/release/locked-qa-owner-staging-lock.mjs';
import {requireIntakeJob} from '../scripts/release/isolated-owner-task-handoff.mjs';
import {task25FullRequested} from '../scripts/release/locked-qa-task25-mode.mjs';
import {assertTask25Health,task25DeploymentFromReceipt,task25FunctionUrl,task25} from '../scripts/release/locked-qa-task25.mjs';

// GitHub-hosted, protected main-only job. Persist only actor names and public deployment identity.
const actors={owner:'OWNER',carrierA:'CARRIER_A',carrierB:'CARRIER_B',ved:'VED',logistic:'LOGISTIC',
  supplier:'SUPPLIER',supplierB:'SUPPLIER_B',designer:'DESIGNER',content:'CONTENT',
  purchasing:'PURCHASING',certification:'CERTIFICATION'};
const legacyEndpoint='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-qa-credential-broker';
const state='/tmp/freight-oidc-issued-actors.json';
const finish=process.argv.includes('--finish');
const ownerOnly=process.argv.includes('--owner-only');
function loadState() {
  try {return JSON.parse(readFileSync(state,'utf8'));}
  catch(error){if(error.code==='ENOENT')return null;throw error;}
}
function saveState(value) {
  writeFileSync(state+'.next',JSON.stringify(value),{mode:0o600,flag:'wx'});
  renameSync(state+'.next',state);
}

try {
  if(ownerOnly)requireIntakeJob(process.env);
  if(process.env.GITHUB_ACTIONS!=='true'||process.env.GITHUB_REPOSITORY!=='hakaru4i-afk/freight-quotes-web'||
    process.env.GITHUB_REF!=='refs/heads/main'||!protectedQaEvent(process.env))throw Error('PROTECTED_MAIN_JOB_REQUIRED');
  const lock=readQaStagingLock();
  const dedicated=task25FullRequested(lock);
  if(ownerOnly&&dedicated)throw Error('OWNER_INTAKE_REQUIRES_STANDARD_QA');
  const saved=loadState();
  if(finish&&!saved){
    console.log('QA_OIDC_CLEANUP_NOT_NEEDED');
    process.exit(0);
  }
  let deploymentId,brokerProof,brokerDeploymentId;
  if(dedicated){
    if(!['workflow_dispatch','schedule'].includes(process.env.GITHUB_EVENT_NAME)||
      process.env.GITHUB_ACTOR!=='hakaru4i-afk'||process.env.GITHUB_ACTOR_ID!=='349383214'||
      process.env.GITHUB_TRIGGERING_ACTOR!=='hakaru4i-afk')throw Error('TASK25_PROTECTED_QA_REQUIRED');
    if(process.env.GITHUB_EVENT_NAME==='schedule')weeklyDiagnosticIdentity(lock);
    const proofFile=process.env.QA_BROWSER_BACKEND_PROOF_FILE;
    if(!proofFile)throw Error('TASK25_QA_RECEIPT_REQUIRED');
    const proof=JSON.parse(readFileSync(proofFile,'utf8'));
    deploymentId=task25DeploymentFromReceipt(proof);
    brokerProof=proof.broker;
    brokerDeploymentId=brokerRuntimeId(brokerProof);
    if(!finish){
      const url=task25FunctionUrl(task25.api);
      url.pathname+='/health';
      const response=await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw Error('TASK25_QA_HEALTH_UNAVAILABLE');
      assertTask25Health(await response.json(),deploymentId);
    }
    if(saved&&(saved.deploymentId!==deploymentId||saved.brokerDeploymentId!==brokerDeploymentId||saved.workflowSha!==process.env.GITHUB_SHA||saved.runId!==process.env.GITHUB_RUN_ID||
      saved.attempt!==process.env.GITHUB_RUN_ATTEMPT||!Array.isArray(saved.actors)))throw Error('TASK25_QA_INTENT_MISMATCH');
  }else if(saved&&!Array.isArray(saved))throw Error('QA_OIDC_INTENT_MISMATCH');
  const issued=dedicated?saved?.actors??[]:saved??[];
  if(issued.some(actor=>!Object.hasOwn(actors,actor)))throw Error('QA_OIDC_INTENT_INVALID');
  if(ownerOnly&&issued.some(actor=>actor!=='owner'))throw Error('OWNER_INTAKE_ACTOR_SCOPE_MISMATCH');
  const target=finish?[...issued]:ownerOnly?['owner']:Object.keys(actors);
  const endpoint=dedicated?task25FunctionUrl(task25.broker):legacyEndpoint;
  const persist=()=>saveState(dedicated?{deploymentId,brokerDeploymentId,workflowSha:process.env.GITHUB_SHA,runId:process.env.GITHUB_RUN_ID,
    attempt:process.env.GITHUB_RUN_ATTEMPT,actors:issued}:issued);
  if(!process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN||!process.env.ACTIONS_ID_TOKEN_REQUEST_URL)
    throw Error('GITHUB_OIDC_PERMISSION_REQUIRED');
  let failure,drifted=false,recoveryReadback;
  for(const actor of target){
    try {
      if((dedicated||ownerOnly)&&!finish&&!issued.includes(actor)){
        issued.push(actor);
        persist();
      }
      const action=finish?'finish':'issue';
      const invoke=async expectedBrokerId=>{
        const url=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
        if(url.protocol!=='https:')throw Error('HTTPS_IDENTITY_REQUIRED');
        url.searchParams.set('audience','freight-isolated-qa-credentials');
        const identityResponse=await fetch(url,{headers:{Authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN},
          redirect:'error',signal:AbortSignal.timeout(30000)});
        if(!identityResponse.ok)throw Error('GITHUB_IDENTITY_UNAVAILABLE');
        const {value:identity}=await identityResponse.json();
        if(!identity)throw Error('GITHUB_IDENTITY_EMPTY');
        const r=await fetch(endpoint,{method:'POST',headers:{Authorization:'Bearer '+identity,'Content-Type':'application/json'},
          body:JSON.stringify({action,actor,...(dedicated?{deploymentId,brokerDeploymentId:expectedBrokerId}:{})}),
          redirect:'error',signal:AbortSignal.timeout(45000)});
        return {ok:r.ok,status:r.status,region:r.headers.get('x-sb-edge-region'),data:await r.json()};
      };
      const result=dedicated?await exactBrokerAction({action,expected:brokerProof,invoke,readback:()=>
        recoveryReadback??=attestCleanupBroker(lock,process.env.SUPABASE_ACCESS_TOKEN)}):await invoke();
      const {data,status,ok,changed}=result;
      if(!ok||!data.ok)throw Error('QA_BROKER_'+status+'_'+String(data.error||'UNAVAILABLE').replace(/[^A-Z_]/g,'').slice(0,60));
      drifted ||= changed===true;
      if(finish){
        if(data.closed!==true)throw Error('QA_BROKER_CLOSURE_REQUIRED');
        issued.splice(issued.indexOf(actor),1);
        persist();
      }else{
        if(!/^[a-f0-9]{64}$/.test(data.password||'')||data.login!=='rc20261110-'+actor.toLowerCase()||
            data.prefix!==actors[actor])throw Error('QA_BROKER_RESPONSE_INVALID');
        console.log('::add-mask::'+data.password);
        appendFileSync(process.env.GITHUB_ENV,'QA_'+data.prefix+'_LOGIN='+data.login+'\nQA_'+data.prefix+'_PASSWORD='+data.password+'\n');
        if(!dedicated&&!issued.includes(actor)){issued.push(actor);persist();}
      }
      console.log(finish?'QA_OIDC_FIXTURE_CLOSED':'QA_OIDC_FIXTURE_READY',actor);
    } catch(error) {
      if(!finish)throw error;
      failure ??= error;
      console.log('QA_OIDC_FIXTURE_CLOSURE_FAILED',actor);
    }
  }
  if(failure)throw failure;
  if(finish)rmSync(state,{force:true});
  if(drifted)throw Error('TASK25_QA_BROKER_DRIFT_CLEANED_NOT_ACCEPTED');
}catch(error){
  console.log('QA_OIDC_BLOCKED',String(error.message).replace(/[^A-Z0-9_:]/g,'').slice(0,180));
  process.exitCode=1;
}
