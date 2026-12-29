import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {digest,requireCheck,sha40,web} from './locked-release.mjs';
import {downloadVerifiedArtifact,extractVerifiedReports} from './locked-cumulative-evidence.mjs';

const workflow='.github/workflows/owner-register-task-dispatch.yml',job='prepare-isolated-receiver-fixture';
const backend='0e701b3263e501c7c723fa416f855f3592d73935';
const outerJob='reject-untrusted-ref';
const claimant='4c7512690ca14c9d992a12a60a8c2afb6890f86b';
const entry='3344920d86a424addc3262edd666b0427d2d65e5d9fdabb865c803dccb5486ff';
const project='ibclzdkxiozbzmniiygv',schema='freight_qa_ownerdispatch20261229',repoId=1437417858,ownerId=349383214;
const install={sha:'91e6c4cfc0a296a416222bcf52be17fbe498672e',runId:52597527794,jobId:162754651076,artifactId:18175344930,
  digest:'sha256:8e1b2db10a224434d726dc9097906e3d4e754c9300f82626f04ed488a1c27929'};
const gh='https://api.github.com/repos/'+web,db='https://api.supabase.com/v1/projects/'+project+'/database/query/read-only';
const issuer='https://token.actions.githubusercontent.com';
const oidFields=['schema_oid','table_oid','runner_oid','seed_oid'];
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const positive=value=>Number.isSafeInteger(value)&&value>0;
const oid=value=>typeof value==='string'&&/^[1-9][0-9]{0,9}$/.test(value)&&Number(value)<=4294967295;
const owner=user=>user?.id===ownerId&&user.login==='hakaru4i-afk';
const repo=record=>record?.id===repoId&&record.full_name===web;
const check=(condition,code)=>requireCheck(condition,'OWNER_RECEIVER_FIXTURE_PROBE_'+code);
const git=(cwd,...args)=>execFileSync('git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();

export function reviewedProbeWrapper(workflowSource){
  const outer=workflowSource.split('\n  '+outerJob+':\n')[1]?.split(/\n  [a-z][a-z0-9-]*:\n/,1)[0];
  const lines=outer?.split('\n').filter(line=>line.startsWith('    uses: '))??[];
  const pin=/^    uses: hakaru4i-afk\/freight-quotes-web\/\.github\/workflows\/owner-receiver-fixture-probe\.yml@([a-f0-9]{40})$/.exec(lines[0]);
  check(lines.length===1&&pin&&outer.startsWith('    name: '+outerJob+'\n'),'WRAPPER_UNREVIEWED');
  return pin[1];
}

function authorize(env,event){
  const runId=Number(env.GITHUB_RUN_ID), inputs=event?.inputs;
  check(env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===web&&env.GITHUB_REPOSITORY_ID===String(repoId)&&
    env.GITHUB_WORKFLOW_REF===web+'/'+workflow+'@refs/heads/main'&&env.GITHUB_JOB===job&&
    env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
    env.GITHUB_ACTOR==='hakaru4i-afk'&&env.GITHUB_TRIGGERING_ACTOR===env.GITHUB_ACTOR&&env.GITHUB_ACTOR_ID===String(ownerId)&&
    env.GITHUB_RUN_ATTEMPT==='1'&&env.RUNNER_ENVIRONMENT==='github-hosted'&&positive(runId)&&sha40.test(env.GITHUB_SHA??'')&&
    ['main','refs/heads/main'].includes(event?.ref)&&inputs?.base_sha===env.GITHUB_SHA&&uuid.test(inputs.dispatch_key??'')&&
    inputs.source_key==='qa:owner-dispatch-receiver:v1'&&inputs.record_id==='OWNER-DISPATCH-QA-PROBE'&&
    env.GH_TOKEN&&env.FQ_TASK25_DB_READ_TOKEN,'CONTEXT_DENIED');
  return {runId,sha:env.GITHUB_SHA,dispatchKey:inputs.dispatch_key,dispatch:{ref:'main',inputs}};
}

async function json(fetcher,url,bearer,body){
  const response=await fetcher(url,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+bearer,Accept:'application/json',
    ...(body?{'Content-Type':'application/json'}:{})},body:body&&JSON.stringify(body),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)});
  check(response.status===200||(url===db&&response.status===201),'READ_HTTP_'+response.status);
  const chunks=[];
  let length=0;
  for await(const part of response.body){
    length+=part.length;
    check(length<2*1024*1024,'READ_TOO_LARGE');
    chunks.push(part);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function inventory(value,key){
  const rows=value?.[key];
  check(Array.isArray(rows)&&value.total_count===rows.length&&rows.length<=100&&rows.every(row=>positive(row?.id))&&
    new Set(rows.map(row=>row.id)).size===rows.length,'INVENTORY_INCOMPLETE');
  return rows;
}

function requireScope(run,path,sha){
  check(run?.path===path&&run.head_sha===sha&&run.head_branch==='main'&&run.run_attempt===1&&run.event==='workflow_dispatch'&&
    [run.actor,run.triggering_actor].every(owner)&&[run.repository,run.head_repository].every(repo),'RUN_SCOPE');
}

async function jobsFor(read,run){
  const rows=inventory(await read('/actions/runs/'+run.id+'/attempts/1/jobs?per_page=100'),'jobs');
  check(rows.every(entry=>entry.run_id===run.id&&entry.run_attempt===1&&entry.head_sha===run.head_sha),'JOB_SCOPE');
  return rows;
}

async function activeRun(read,scope){
  const run=await read('/actions/runs/'+scope.runId);
  requireScope(run,workflow,scope.sha);
  check(run.id===scope.runId&&run.status==='in_progress'&&run.conclusion===null&&run.display_title==='Owner task '+scope.dispatchKey,'RUN_NOT_ACTIVE');
  const jobs=await jobsFor(read,run);
  const active=jobs.filter(item=>item.name===outerJob+' / '+job&&item.status==='in_progress'&&item.conclusion===null);
  const classifier=jobs.filter(item=>item.name==='classify-owner-source'&&item.status==='completed'&&item.conclusion==='success');
  check(active.length===1&&classifier.length===1&&jobs.every(item=>item===active[0]||item===classifier[0]||
    (item.status==='completed'&&item.conclusion==='skipped')||
    (['claim-isolated-receiver','claim-isolated-receiver / claim'].some(name=>item.name===outerJob+' / '+name)&&
      ['queued','waiting','pending'].includes(item.status))),'JOB_NOT_ISOLATED');
  return {run,jobId:active[0].id};
}

export async function installedFixture(read,loadArtifact){
  const run=await read('/actions/runs/'+install.runId);
  requireScope(run,'.github/workflows/isolated-owner-receiver-fixture.yml',install.sha);
  check(run.id===install.runId&&run.status==='completed'&&run.conclusion==='success','INSTALL_RUN');
  const jobs=await jobsFor(read,run);
  check(jobs.length===1&&jobs[0].id===install.jobId&&jobs[0].name==='provider-owner-receiver-fixture-install'&&
    jobs[0].status==='completed'&&jobs[0].conclusion==='success','INSTALL_JOB');
  const artifacts=inventory(await read('/actions/runs/'+install.runId+'/artifacts?per_page=100'),'artifacts');
  const artifact=artifacts.find(item=>item.id===install.artifactId);
  const origin=artifact?.workflow_run;
  check(artifact?.id===install.artifactId&&artifact.name==='owner-receiver-fixture-install-receipt-attempt-1'&&
    artifact.expired===false&&artifact.digest===install.digest&&positive(artifact.size_in_bytes)&&artifact.size_in_bytes<64000&&
    origin?.id===install.runId&&origin.repository_id===repoId&&origin.head_repository_id===repoId&&
    origin.head_branch==='main'&&origin.head_sha===install.sha,'INSTALL_ARTIFACT');
  const receipt=await loadArtifact(artifact);
  const [databaseOid,...oids]=(receipt?.provisionedOids??'').split('/');
  check(receipt?.status==='OWNER_RECEIVER_FIXTURE_INSTALLED'&&receipt.project===project&&receipt.schema===schema&&
    receipt.slug==='freight-owner-dispatch-receiver-fixture-qa'&&receipt.sourceReadbackSha256===entry&&
    receipt.claimWorkflowSha===claimant&&receipt.workflowSha===install.sha&&receipt.runId===install.runId&&receipt.attempt===1&&
    receipt.productionAuthorized===false&&uuid.test(receipt.id??'')&&Number.isSafeInteger(receipt.version)&&receipt.version>=0&&
    receipt.provisioning?.databaseOid===databaseOid&&oid(databaseOid)&&oids.length===4&&oids.every(oid),'INSTALL_RECEIPT');
  return {project,schema,databaseOid,oids:Object.fromEntries(oidFields.map((key,index)=>[key,oids[index]])),
    functionId:receipt.id,functionVersion:receipt.version};
}

async function signedClaims(env,fetcher,jose,audience){
  const url=new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL);
  check(url.protocol==='https:'&&url.hostname.endsWith('.actions.githubusercontent.com')&&
    !url.username&&!url.password&&!url.port&&!url.hash&&env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,'OIDC_REQUEST');
  url.searchParams.set('audience',audience);
  const token=await json(fetcher,url.href,env.ACTIONS_ID_TOKEN_REQUEST_TOKEN);
  check(typeof token?.value==='string'&&token.value.length<=16000&&/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token.value),'OIDC_TOKEN');
  const keys=jose.createRemoteJWKSet(new URL(issuer+'/.well-known/jwks'),{timeoutDuration:5000});
  const verified=await jose.jwtVerify(token.value,keys,{issuer,audience,algorithms:['RS256'],clockTolerance:5,
    maxTokenAge:'90s',requiredClaims:['exp','iat','nbf']});
  return verified.payload;
}

export async function awaitFixtureProbeSeed({state,readActive,readCatalogue,now=Date.now,pause=delay}){
  const pattern=/^[a-f0-9]{64}$/;
  check(positive(state?.expiresMs)&&positive(state.jobId)&&pattern.test(state.querySha256??''),'PLAN_STATE');
  // Read only. An absent pair remains pending until timeout; drift or a read error ends the attempt.
  for(let poll=0;poll<48&&now()<state.expiresMs;poll++){
    const active=await readActive();
    check(active.jobId===state.jobId,'PLAN_JOB_DRIFT');
    const rows=await readCatalogue(state.readbackQuery);
    const row=rows?.[0], observed=Number(row?.observed_ms), current=now();
    check(Array.isArray(rows)&&rows.length===1&&/^\d{13}$/.test(row?.observed_ms??'')&&
      observed>=state.expiresMs-240000&&observed<=current+5000&&current-observed<=30000&&
      ['pending','accepted'].includes(row.state),'SEED_READBACK_DRIFT');
    check(current<state.expiresMs,'SEED_READBACK_TIMEOUT');
    if(row.state==='accepted')return {status:'OWNER_RECEIVER_FIXTURE_PROBE_SEED_CONFIRMED',observedMs:observed};
    await pause(5000);
  }
  throw Error('OWNER_RECEIVER_FIXTURE_PROBE_SEED_READBACK_TIMEOUT');
}

const write=(path,data)=>writeFileSync(path,data,{flag:'wx',mode:0o600});
const readJson=path=>JSON.parse(readFileSync(path,'utf8'));

async function runCli(mode,backendPath,josePath,dir){
  const env=process.env,scope=authorize(env,readJson(env.GITHUB_EVENT_PATH));
  check(git(process.cwd(),'rev-parse','HEAD')===scope.sha,'SOURCE_MISMATCH');
  const wrapperSha=reviewedProbeWrapper(git(process.cwd(),'show',scope.sha+':'+workflow));
  const read=path=>json(fetch,gh+path,env.GH_TOKEN);
  const readActive=()=>activeRun(read,scope);
  const readCatalogue=query=>json(fetch,db,env.FQ_TASK25_DB_READ_TOKEN,{query,disable_statement_timeout:false});
  const statePath=join(dir,'private-state.json');
  if(mode==='await'){
    const state=readJson(statePath);
    check(state.runId===scope.runId&&state.workflowSha===scope.sha&&state.wrapperSha===wrapperSha&&state.dispatchKey===scope.dispatchKey&&
      digest(readFileSync(join(dir,'seed.sql')))===state.querySha256,'PLAN_IDENTITY');
    const proof=await awaitFixtureProbeSeed({state,readActive,readCatalogue});
    write(join(dir,'seed-readback.json'),JSON.stringify({...proof,runId:state.runId,jobId:state.jobId,workflowSha:scope.sha,
      scope:'isolated-qa-fixture',project,schema,requestDigest:state.requestDigest,querySha256:state.querySha256,
      productionAuthorized:false})+'\n');
    console.log(proof.status);
    return;
  }
  check(mode==='prepare'&&git(resolve(backendPath),'rev-parse','HEAD')===backend,'BACKEND_SOURCE');
  const [planner,jose]=await Promise.all([
    import(pathToFileURL(resolve(backendPath,'scripts/qa/owner-dispatch-receiver-fixture-seed.mjs')).href),
    import(pathToFileURL(resolve(josePath)).href),
  ]);
  const {run,jobId}=await readActive();
  const installed=await installedFixture(read,async artifact=>{
    const bytes=await downloadVerifiedArtifact(artifact,env.GH_TOKEN);
    const scratch=mkdtempSync(join(dir,'verified-install-'));
    try{
      extractVerifiedReports(bytes,scratch);
      check(JSON.stringify(readdirSync(scratch))==='["install-receipt.json"]','INSTALL_ARTIFACT_LAYOUT');
      return readJson(join(scratch,'install-receipt.json'));
    }finally{rmSync(scratch,{recursive:true,force:true});}
  });
  const [claims,rows]=await Promise.all([signedClaims(env,fetch,jose,planner.fixtureSeedAudience),
    readCatalogue(planner.fixtureManagedSeedCatalogueQuery)]);
  const plan=planner.prepareOwnerDispatchManagedFixtureSeed({dispatch:scope.dispatch,verifiedCallerClaims:claims,observedRun:run,
    catalogueProof:{project,schema,scope:'isolated-qa-fixture',rows}},installed,Date.now(),wrapperSha);
  check(plan.runId===scope.runId&&plan.dispatchKey===scope.dispatchKey&&plan.scope==='isolated-qa-fixture'&&plan.project===project&&
    plan.schema===schema&&plan.databaseOid===installed.databaseOid&&digest(plan.query)===plan.querySha256,'PLAN_IDENTITY');
  const manifest={status:'OWNER_RECEIVER_FIXTURE_PROBE_SEED_PREPARED',scope:plan.scope,project,schema,runId:plan.runId,
    jobId,workflowSha:scope.sha,wrapperSha,dispatchKey:plan.dispatchKey,requestDigest:plan.requestDigest,querySha256:plan.querySha256,
    expiresMs:plan.expiresMs,install,installed,productionAuthorized:false};
  write(join(dir,'seed.sql'),plan.query);
  write(join(dir,'plan.json'),JSON.stringify(manifest)+'\n');
  write(statePath,JSON.stringify({...manifest,readbackQuery:plan.readbackQuery})+'\n');
  console.log(manifest.status);
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{await runCli(...process.argv.slice(2));}
  catch(error){
    console.error(/^OWNER_(?:RECEIVER|DISPATCH)_FIXTURE_[A-Z0-9_]+$/.test(error?.message??'')?error.message:'OWNER_RECEIVER_FIXTURE_PROBE_FAILED');
    process.exitCode=1;
  }
}
