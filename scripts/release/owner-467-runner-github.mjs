import {decodeOwner467Archive,downloadOwner467VerifiedArchive,readOwner467AuthenticatedJson} from './owner-467-external-authorizer.mjs';
import {requireCheck,sha40,web} from './locked-release.mjs';

export const workflowPaths=Object.freeze({
  launch:'.github/workflows/owner-467-runner-dispatch.yml',
  sink:'.github/workflows/owner-467-bot-sink.yml',
  finalize:'.github/workflows/owner-467-runner-finalize.yml',
  restore:'.github/workflows/owner-467-resume.yml'
});
export const branch='owner-task/17ae1c47-371f-409a-8fea-3b97b21f3a8b';
export const owner=value=>value?.id===349383214&&value.login==='hakaru4i-afk';
export const bot=value=>value?.id===41898282&&value.login==='github-actions[bot]'&&value.type==='Bot';
export const matchingRepository=value=>value?.id===1437417858&&value.full_name===web;
export const positive=value=>Number.isSafeInteger(value)&&value>0;
export const check=(condition,code)=>requireCheck(condition,'OWNER_467_RUNNER_ENTRY_'+code);
export const githubApi='https://api.github.com/repos/'+web;
export const invalidWorkflowPush=(run,workflowId,path)=>positive(run?.id)&&positive(run.run_number)&&
  run.workflow_id===workflowId&&run.path===path&&run.name===path&&run.event==='push'&&run.run_attempt===1&&
  run.status==='completed'&&run.conclusion==='failure'&&[run.repository,run.head_repository].every(matchingRepository);
const actionsIssuerOrigins=new Set(['https://pipelines.actions.githubusercontent.com','https://token.actions.githubusercontent.com']);
const regionalActionsIssuerOrigin=/^https:\/\/run-actions-[1-9][0-9]*-azure-[a-z][a-z0-9]*\.actions\.githubusercontent\.com$/;
const audiences=new Set(['freight-owner-467-runner-reserve','freight-owner-467-runner-ack',
  'freight-owner-467-bot-sink','freight-owner-467-runner-finalize']);
const trustedWorkflowRoutes=Object.values(workflowPaths).map(path=>'/actions/workflows/'+path.split('/').at(-1));
const runRoute=/^\/actions\/runs\/[1-9][0-9]{0,15}(?:\/(?:attempts\/1\/jobs|artifacts)\?per_page=100)?$/;
const rawMime='application/vnd.github.raw+json';

export function githubUtc(value){
  return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value)?Date.parse(value):NaN;
}

// Actions installation tokens are opaque. Validate their bounded Bearer header
// syntax without assuming a particular prefix, length, or number of segments.
export function isOwner467RunnerGithubToken(value){
  return typeof value==='string'&&value.length>=8&&value.length<=8192&&
    /^[A-Za-z0-9._~+\/-]+=*$/.test(value)&&!/\s/.test(value);
}

function exactReusablePin(source,path,outer){
  const prefix='    uses: '+web+'/'+path+'@';
  const lines=source.split(/\r?\n/);
  const starts=lines.map((line,index)=>line==='  '+outer+':'?index:-1).filter(index=>index>=0);
  const references=lines.map((line,index)=>line.startsWith(prefix)?index:-1).filter(index=>index>=0);
  check(starts.length===1&&references.length===1&&references[0]>starts[0]&&
    !lines.slice(starts[0]+1,references[0]).some(line=>/^ {0,2}\S/.test(line)),'REUSABLE_PIN_UNVERIFIED');
  const pin=lines[references[0]].slice(prefix.length);
  check(sha40.test(pin)&&!/^0+$/.test(pin),'REUSABLE_PIN_UNVERIFIED');
  return pin;
}

async function boundedSource(response){
  check(response?.status===200&&response.body,'GITHUB_SOURCE_UNVERIFIED');
  const chunks=[];
  let total=0;
  for await(const part of response.body){
    total+=part.byteLength;
    check(total<=65536,'GITHUB_SOURCE_LIMIT');
    chunks.push(part);
  }
  return new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,total));
}

export function createOwner467RunnerGitHub({env,fetcher}){
  const token=env.GITHUB_TOKEN;
  check(isOwner467RunnerGithubToken(token)&&typeof fetcher==='function','GITHUB_CONFIGURATION');
  const read=async path=>{
    check(typeof path==='string'&&(runRoute.test(path)||trustedWorkflowRoutes.includes(path)||
      ['/branches/main','/issues/467','/git/ref/heads/'+branch].includes(path)),'GITHUB_ROUTE_DENIED');
    try{return await readOwner467AuthenticatedJson(githubApi+path,token,fetcher);}
    catch{throw Error('OWNER_467_RUNNER_ENTRY_GITHUB_READ_FAILED');}
  };
  const main=async head=>{
    const metadata=await read('/branches/main');
    check(metadata?.name==='main'&&metadata.protected===true&&metadata.commit?.sha===head,'GITHUB_MAIN_CHANGED');
  };

  const immutableCaller=async (action,head)=>{
    check((action==='launch'||action==='finalize')&&sha40.test(head),'GITHUB_SOURCE_UNVERIFIED');
    try{
      const response=await fetcher(githubApi+'/contents/'+workflowPaths[action]+'?ref='+head,{method:'GET',
        redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+token,
          Accept:rawMime,'X-GitHub-Api-Version':'2022-11-28'}});
      return await boundedSource(response);
    }catch{throw Error('OWNER_467_RUNNER_ENTRY_GITHUB_SOURCE_UNVERIFIED');}
  };

  const registered=async (action,route)=>{
    const data=await read(route);
    check(positive(data?.id)&&data.path===workflowPaths[action]&&data.state==='active','GITHUB_WORKFLOW_UNVERIFIED');
    return data.id;
  };

  const reviewPins=async head=>{
    check(typeof head==='string'&&sha40.test(head)&&!/^0+$/.test(head),'PROTECTED_SHA_UNVERIFIED');
    const [runnerWorkflowId,sinkWorkflowId,finalizerWorkflowId,restoreWorkflowId,launcherYaml,finalizerYaml]=await Promise.all([
      ...Object.keys(workflowPaths).map((action,index)=>registered(action,trustedWorkflowRoutes[index])),
      immutableCaller('launch',head),immutableCaller('finalize',head),main(head)
    ]);
    check(new Set([runnerWorkflowId,sinkWorkflowId,finalizerWorkflowId,restoreWorkflowId]).size===4,'GITHUB_WORKFLOW_UNVERIFIED');
    return Object.freeze({workflowSha:head,runnerWorkflowId,sinkWorkflowId,finalizerWorkflowId,restoreWorkflowId,
      launcherJobSha:exactReusablePin(launcherYaml,'.github/workflows/owner-467-runner-authority.yml','launch-owner-467'),
      finalizerJobSha:exactReusablePin(finalizerYaml,'.github/workflows/owner-467-runner-finalize-authority.yml','finalize-owner-467')});
  };

  const requestOidc=async audience=>{
    check(audiences.has(audience),'OIDC_PURPOSE_UNVERIFIED');
    let url;
    try{url=new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);}
    catch{throw Error('OWNER_467_RUNNER_ENTRY_OIDC_URL_UNVERIFIED');}
    check((actionsIssuerOrigins.has(url.origin)||regionalActionsIssuerOrigin.test(url.origin))&&!url.username&&!url.password&&!url.hash&&
      typeof env.ACTIONS_ID_TOKEN_REQUEST_TOKEN==='string'&&env.ACTIONS_ID_TOKEN_REQUEST_TOKEN.length>0,'OIDC_URL_UNVERIFIED');
    url.searchParams.set('audience',audience);
    try{
      const response=await readOwner467AuthenticatedJson(url.href,env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,fetcher);
      check(typeof response?.value==='string'&&response.value.length<=16000&&
        /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(response.value),'OIDC_UNVERIFIED');
      return response.value;
    }catch{throw Error('OWNER_467_RUNNER_ENTRY_OIDC_UNVERIFIED');}
  };

  const archive=async (metadata,member)=>{
    try{
      const bytes=await downloadOwner467VerifiedArchive(metadata,token,fetcher);
      return {bytes:new Uint8Array(bytes),proof:decodeOwner467Archive(bytes,member)};
    }catch{throw Error('OWNER_467_RUNNER_ENTRY_ARCHIVE_UNVERIFIED');}
  };

  return Object.freeze({read,main,reviewPins,requestOidc,archive});
}
