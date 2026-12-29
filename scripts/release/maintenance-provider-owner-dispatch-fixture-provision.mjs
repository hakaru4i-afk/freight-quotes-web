import {appendFile,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {digest,requireCheck,sha40,web} from './locked-release.mjs';

const workflow='.github/workflows/maintenance-provider-bundle-only.yml';
const mode='owner-receiver-fixture-provision';
const readbackMode='owner-receiver-fixture-migration-readback';
const job='provider-owner-receiver-fixture-provision';
const repoId=1437417858;
const issuer='https://token.actions.githubusercontent.com';
const audience='freight-owner-dispatch-fixture-provision';
const gh='https://api.github.com/repos/'+web;
const project='ibclzdkxiozbzmniiygv';
const schema='freight_qa_ownerdispatch20261229';
const catalogueUrl='https://api.supabase.com/v1/projects/'+project+'/database/query/read-only';
const title='Maintenance provider '+mode+' ';
const artifactPrefix='owner-receiver-fixture-migration-plan-';
const migrationName='qa_owner_dispatch_receiver_fixture_20261229';
const proofFields=['owner','isolated_policies','restricted_runner','restricted_seed','narrow_grants','private_schema','single_table'];
const oidFields=['schema_oid','table_oid','runner_oid','seed_oid'];
const num=value=>typeof value==='string'&&/^[1-9][0-9]{0,15}$/.test(value)&&Number.isSafeInteger(Number(value));
const oid=value=>num(value)&&Number(value)<=4294967295;
const check=(valid,code)=>requireCheck(valid,'OWNER_RECEIVER_FIXTURE_PROVISION_'+code);

function protectedScope(phase,env,event){
  check(phase==='prepare'||phase==='readback','PHASE_DENIED');
  const expectedMode=phase==='prepare'?mode:readbackMode;
  check(env?.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===web&&env.GITHUB_REPOSITORY_ID===String(repoId)&&
    env.GITHUB_WORKFLOW_REF===web+'/'+workflow+'@refs/heads/main'&&env.GITHUB_JOB===job&&
    env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_REF_PROTECTED==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
    env.GITHUB_ACTOR==='hakaru4i-afk'&&env.GITHUB_ACTOR_ID==='349383214'&&env.GITHUB_TRIGGERING_ACTOR===env.GITHUB_ACTOR&&
    env.RUNNER_ENVIRONMENT==='github-hosted'&&env.GITHUB_RUN_ATTEMPT==='1'&&num(env.GITHUB_RUN_ID)&&
    sha40.test(env.GITHUB_SHA??'')&&['main','refs/heads/main'].includes(event?.ref)&&event.inputs?.mode===expectedMode&&
    Object.keys(event.inputs).length===1&&env.GH_TOKEN&&env.FQ_TASK25_DB_READ_TOKEN,'CONTEXT_DENIED');
  return {runId:Number(env.GITHUB_RUN_ID),workflowSha:env.GITHUB_SHA,expectedMode};
}

function api(fetcher,bearer,headers={}){
  return async (label,url,{method='GET',body}={},success=[200])=>{
    const response=await fetcher(url,{method,headers:{Authorization:'Bearer '+bearer,Accept:'application/json',
      ...(body&&{'Content-Type':'application/json'}),...headers},body:body&&JSON.stringify(body),
      redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
    check(success.includes(response.status),label+'_HTTP_'+response.status);
    const buffer=[];
    let size=0;
    for await(const chunk of response.body){
      size+=chunk.length;
      check(size<=1024*1024,'RESPONSE_TOO_LARGE');
      buffer.push(chunk);
    }
    return {status:response.status,payload:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(buffer)))};
  };
}

async function verifiedClaims(env,fetcher,jose){
  let tokenUrl;
  try { tokenUrl=new URL(env.ACTIONS_ID_TOKEN_REQUEST_URL); } catch { check(false,'OIDC_URL'); }
  check(tokenUrl.protocol==='https:'&&tokenUrl.hostname.endsWith('.actions.githubusercontent.com')&&
    !tokenUrl.username&&!tokenUrl.password&&!tokenUrl.port&&!tokenUrl.hash&&env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,'OIDC_URL');
  tokenUrl.searchParams.set('audience',audience);
  try{
    const {payload:token}=await api(fetcher,env.ACTIONS_ID_TOKEN_REQUEST_TOKEN)('OIDC',tokenUrl.href);
    check(typeof token?.value==='string'&&token.value.length<=16000&&/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token.value),'OIDC_RESPONSE');
    const jwks=jose.createRemoteJWKSet(new URL(issuer+'/.well-known/jwks'),{timeoutDuration:5000});
    const {payload}=await jose.jwtVerify(token.value,jwks,{issuer,audience,algorithms:['RS256'],clockTolerance:5,
      maxTokenAge:'90s',requiredClaims:['exp','iat','nbf']});
    return payload;
  }catch(error){
    if(/^OWNER_RECEIVER_FIXTURE_PROVISION_OIDC_HTTP_[0-9]{3}$/.test(error?.message??''))throw error;
    throw Error('OWNER_RECEIVER_FIXTURE_PROVISION_OIDC_DENIED');
  }
}

async function workflowDispatchHistory(github,run,expectedMode){
  const prefix=gh+'/actions/workflows/maintenance-provider-bundle-only.yml/runs?event=workflow_dispatch&per_page=100&page=';
  const runs=[];
  let total;
  for(let page=1;page<=10;page++){
    const result=await github('GITHUB_HISTORY',prefix+page);
    total??=result.total_count;
    check(Number.isSafeInteger(total)&&total>0&&total<1000&&result.total_count===total&&
      Array.isArray(result.workflow_runs)&&result.workflow_runs.length<=100,'RUN_HISTORY_INCOMPLETE');
    runs.push(...result.workflow_runs);
    if(result.workflow_runs.length<100)break;
  }
  check(runs.length===total&&new Set(runs.map(candidate=>candidate?.id)).size===total&&
    Number.isSafeInteger(run.run_number)&&runs.every(candidate=>Number.isSafeInteger(candidate?.id)&&candidate.id>0&&
      Number.isSafeInteger(candidate.run_number)&&candidate.run_number>0),'RUN_HISTORY_INCOMPLETE');
  const current=runs.find(candidate=>candidate.id===run.id);
  check(current?.run_number===run.run_number&&current.display_title==='Maintenance provider '+expectedMode+' '+run.id&&
    current.head_sha===run.head_sha,
    'RUN_HISTORY_INCOMPLETE');
  return runs.filter(candidate=>candidate.id!==run.id&&candidate.run_number<run.run_number&&candidate.display_title===title+candidate.id);
}

const owner=user=>user?.login==='hakaru4i-afk'&&user.id===349383214;
const repository=value=>value?.full_name===web&&value.id===repoId;
function trustedRun(run,scope,expectedMode){
  return run?.path===workflow&&run.head_sha===scope.workflowSha&&run.head_branch==='main'&&
    run.run_attempt===1&&run.event==='workflow_dispatch'&&run.display_title==='Maintenance provider '+expectedMode+' '+run.id&&
    owner(run.actor)&&owner(run.triggering_actor)&&repository(run.repository)&&repository(run.head_repository);
}

function verifiedJob(inventory,run,status,conclusion){
  const jobs=inventory?.jobs;
  check(Array.isArray(jobs)&&inventory.total_count===jobs.length&&new Set(jobs.map(entry=>entry.id)).size===jobs.length&&
    jobs.every(entry=>Number.isSafeInteger(entry.id)&&entry.id>0&&entry.run_id===run.id&&entry.run_attempt===1&&entry.head_sha===run.head_sha),
  'JOB_INVENTORY_INVALID');
  const matches=jobs.filter(entry=>entry.name===job);
  check(matches.length===1&&matches[0].status===status&&matches[0].conclusion===conclusion&&
    jobs.every(entry=>entry===matches[0]||(entry.status==='completed'&&entry.conclusion==='skipped')),'JOB_UNVERIFIED');
  return matches[0];
}

async function collectContext(env,scope,fetcher){
  const request=api(fetcher,env.GH_TOKEN,{'X-GitHub-Api-Version':'2022-11-28'});
  const github=async (label,url)=>(await request(label,url)).payload;
  const runUrl=gh+'/actions/runs/'+scope.runId;
  const [main,observedRun,observedJobs]=await Promise.all([
    github('GITHUB_MAIN',gh+'/branches/main'),github('GITHUB_RUN',runUrl),github('GITHUB_JOBS',runUrl+'/attempts/1/jobs?per_page=100')
  ]);
  check(main?.name==='main'&&main.protected===true&&main.commit?.sha===scope.workflowSha&&observedRun?.id===scope.runId,
    'CHECKED_OUT_MAIN_CHANGED');
  check(trustedRun(observedRun,scope,scope.expectedMode)&&observedRun.status==='in_progress'&&observedRun.conclusion===null,
    'RUN_UNVERIFIED');
  const activeJob=verifiedJob(observedJobs,observedRun,'in_progress',null);
  const priorRuns=await workflowDispatchHistory(github,observedRun,scope.expectedMode);
  const plans=[];
  for(const candidate of priorRuns){
    if(candidate.status!=='completed'||!['failure','cancelled','timed_out'].includes(candidate.conclusion)){
      plans.push(candidate);
      continue;
    }
    const url=gh+'/actions/runs/'+candidate.id;
    const [closed,inventory]=await Promise.all([github('GITHUB_PRIOR_RUN',url),github('GITHUB_PRIOR_ARTIFACTS',url+'/artifacts?per_page=100')]);
    if(closed.id!==candidate.id||closed.status!=='completed'||closed.conclusion!==candidate.conclusion||
      inventory?.total_count!==0||!Array.isArray(inventory.artifacts)||inventory.artifacts.length!==0)plans.push(candidate);
  }
  return {github,observedRun,observedJobs,activeJob,plans};
}

async function readCatalogue(provider,query){
  check(typeof query==='string'&&query.length>0&&query.length<28000,'CATALOGUE_SOURCE_INVALID');
  const {status,payload:rows}=await provider('DATABASE_CATALOGUE',catalogueUrl,
    {method:'POST',body:{query,disable_statement_timeout:false}},[200,201]);
  return {rows,providerQuery:{method:'POST',url:catalogueUrl,status}};
}

async function sourcePlan(github,plans,scope){
  check(plans.length===1,'PLAN_RUN_AMBIGUOUS');
  const [{id}]=plans;
  const runUrl=gh+'/actions/runs/'+id;
  const [run,jobs,inventory]=await Promise.all([github('GITHUB_PLAN_RUN',runUrl),
    github('GITHUB_PLAN_JOBS',runUrl+'/attempts/1/jobs?per_page=100'),github('GITHUB_PLAN_ARTIFACTS',runUrl+'/artifacts?per_page=100')]);
  check(run.id===id&&trustedRun(run,scope,mode)&&run.status==='completed'&&run.conclusion==='success','PLAN_RUN_UNVERIFIED');
  const planJob=verifiedJob(jobs,run,'completed','success');
  const [artifact]=inventory?.artifacts??[];
  const source=artifact?.workflow_run;
  const name=artifact?.name??'';
  const match=/^([a-f0-9]{64})-([1-9][0-9]{0,9})$/.exec(name.slice(artifactPrefix.length));
  check(inventory?.total_count===1&&inventory.artifacts.length===1&&name.startsWith(artifactPrefix)&&match&&oid(match[2])&&
    Number.isSafeInteger(artifact.id)&&artifact.id>0&&artifact.expired===false&&/^sha256:[a-f0-9]{64}$/.test(artifact.digest??'')&&
    source?.id===id&&source.repository_id===repoId&&source.head_repository_id===repoId&&source.head_branch==='main'&&
    source.head_sha===scope.workflowSha,'PLAN_ARTIFACT_UNVERIFIED');
  return {runId:id,jobId:planJob.id,workflowSha:scope.workflowSha,artifactId:artifact.id,artifactDigest:artifact.digest,
    databaseOid:match[2],migrationSqlSha256:match[1]};
}

function confirmRows(rows,plan,now){
  const row=rows?.[0];
  const observedMs=Number(row?.observed_ms);
  check(Array.isArray(rows)&&rows.length===1&&row?.database_name==='postgres'&&row.database_oid===plan.databaseOid&&
    typeof row.observed_ms==='string'&&/^[1-9][0-9]{12}$/.test(row.observed_ms)&&Number.isSafeInteger(now)&&
    observedMs<=now+5000&&now-observedMs<=60000&&oidFields.every(key=>oid(row[key]))&&
    Object.keys(row.ownership_proof??{}).length===proofFields.length&&proofFields.every(key=>row.ownership_proof[key]===true)&&
    row.initial_markers===true&&row.migration_count===1&&typeof row.migration_version==='string'&&
    /^[0-9]{14}$/.test(row.migration_version)&&row.migration_sql_matches===true,'MIGRATION_READBACK_UNVERIFIED');
  return {observedMs,oids:Object.fromEntries(oidFields.map(key=>[key,row[key]])),migrationVersion:row.migration_version};
}

function migrationReadbackQuery(catalogue,plan){
  return `WITH migration AS (
 SELECT version, statements[1] AS supplied_sql
 FROM supabase_migrations.schema_migrations WHERE name='${migrationName}' AND pg_catalog.cardinality(statements)=1
), normalized AS (
 SELECT version,supplied_sql,pg_catalog.btrim(supplied_sql,E' \\t\\n\\r') AS trimmed FROM migration
)
SELECT confirmed.*,
 (SELECT pg_catalog.count(*)::int FROM supabase_migrations.schema_migrations WHERE name='${migrationName}') AS migration_count,
 (SELECT version::text FROM migration LIMIT 1) AS migration_version,
 EXISTS (SELECT 1 FROM normalized n CROSS JOIN LATERAL (VALUES (n.supplied_sql),(n.trimmed),
  (CASE WHEN pg_catalog.right(n.trimmed,1)=';' THEN pg_catalog.left(n.trimmed,-1) ELSE n.trimmed||';' END)) candidate(sql)
  WHERE pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(candidate.sql,'UTF8')),'hex')='${plan.migrationSqlSha256}') AS migration_sql_matches
FROM (${catalogue}) AS confirmed`;
}

export async function provisionOwnerReceiverFixture({phase,env,event,files,planner,jose,fetcher=fetch,now=Date.now}){
  const scope=protectedScope(phase,env,event);
  const {github,observedRun,observedJobs,activeJob,plans}=await collectContext(env,scope,fetcher);
  const provider=api(fetcher,env.FQ_TASK25_DB_READ_TOKEN);
  if(phase==='prepare'){
    check(plans.length===0,'EARLIER_ATTEMPT_REQUIRES_RECONCILIATION');
    const verifiedCallerClaims=await verifiedClaims(env,fetcher,jose);
    const context={event,verifiedCallerClaims,observedRun,observedJobs};
    const intent=planner.ownerDispatchFixtureProvisionIntent(context,scope.workflowSha);
    check(intent?.project===project&&intent.schema===schema&&intent.runId===scope.runId&&
      intent.workflowSha===scope.workflowSha&&intent.mode===mode&&intent.runAttempt===1,'INTENT_SCOPE');
    const {rows,providerQuery}=await readCatalogue(provider,`SELECT observed.*,
 (SELECT pg_catalog.count(*)::int FROM supabase_migrations.schema_migrations WHERE name='${migrationName}') AS migration_count
FROM (${planner.fixtureHostedMigrationCatalogueQuery}) AS observed`);
    check(Array.isArray(rows)&&rows.length===1&&rows[0].migration_count===0,'MIGRATION_HISTORY_PRESENT');
    const catalogue={scope:'isolated-qa-fixture',schema,rows,providerQuery};
    const plan=planner.prepareOwnerDispatchQaFixtureMigration(context,{reviewedWorkflowSha:scope.workflowSha,
      approvedIntent:intent,catalogue,previousAttempt:'not-attempted',nowMs:now()});
    check(plan.status==='OWNER_DISPATCH_FIXTURE_MIGRATION_PREPARED'&&plan.migrationName===migrationName&&
      oid(plan.databaseOid)&&plan.databaseOid===rows[0]?.database_oid&&typeof plan.migrationSql==='string'&&
      plan.migrationSql.length<24000&&digest(plan.migrationSql)===plan.migrationSqlSha256,'PLAN_NOT_PREPARED');
    const {databaseOid,migrationSqlSha256,observedMs,expiresMs}=plan;
    await files.write('migration.sql',plan.migrationSql);
    await files.write('plan.json',JSON.stringify({status:'OWNER_RECEIVER_FIXTURE_MIGRATION_PLANNED',intent,
      databaseOid,migrationName,migrationSqlSha256,observedMs,expiresMs,edgeInstalled:false,productionAuthorized:false})+'\n');
    return {artifactName:artifactPrefix+migrationSqlSha256+'-'+databaseOid};
  }
  const plan=await sourcePlan(github,plans,scope);
  const {rows}=await readCatalogue(provider,migrationReadbackQuery(planner.fixtureHostedMigrationConfirmationQuery,plan));
  const receipt={status:'OWNER_DISPATCH_FIXTURE_PROVISION_CONFIRMED',project,schema,migrationName,plan,
    runId:scope.runId,jobId:activeJob.id,workflowSha:scope.workflowSha,databaseOid:plan.databaseOid,...confirmRows(rows,plan,now()),
    initialMarkers:true,edgeInstalled:false,productionAuthorized:false};
  await files.write('proof.json',JSON.stringify(receipt)+'\n');
  return {status:receipt.status};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const [phase,backend,josePath,dir]=process.argv.slice(2);
    const env=process.env;
    const event=JSON.parse(await readFile(env.GITHUB_EVENT_PATH,'utf8'));
    protectedScope(phase,env,event);
    const [planner,jose]=await Promise.all([
      import(pathToFileURL(resolve(backend,'scripts/qa/owner-dispatch-receiver-fixture-provision.mjs')).href),
      phase==='prepare'?import(pathToFileURL(resolve(josePath)).href):undefined
    ]);
    const files={write:(name,data)=>writeFile(join(dir,name),data,{flag:'wx',mode:0o600})};
    const result=await provisionOwnerReceiverFixture({phase,env,event,files,planner,jose});
    if(phase==='prepare')await appendFile(env.GITHUB_OUTPUT,'artifact_name='+result.artifactName+'\n');
    else console.log(result.status);
  }catch(error){
    console.error(/^(?:OWNER_RECEIVER|OWNER_DISPATCH)_FIXTURE_PROVISION_[A-Z0-9_]+$/.test(error?.message??'')?
      error.message:'OWNER_RECEIVER_FIXTURE_PROVISION_FAILED');
    process.exitCode=1;
  }
}
