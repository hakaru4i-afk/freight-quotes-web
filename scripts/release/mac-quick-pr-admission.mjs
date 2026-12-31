import {execFileSync} from 'node:child_process';
import {appendFileSync,readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {assertCandidateSourceScope} from './locked-candidate-source-scope.mjs';
import {digest,sha40,sha64,web} from './locked-release.mjs';
import {macBootstrapRulesAreExact,macBootstrapRulesDigest,macBootstrapRulesRevision} from './mac-bootstrap-ref.mjs';
import {matchesIssuerMac} from './mac-prehost-admission.mjs';
import {macPrSourceInvocation} from './mac-pr-source-witness.mjs';
import {decodeOwner467Archive,downloadOwner467VerifiedArchive,readOwner467AuthenticatedJson} from './owner-467-external-authorizer.mjs';

const repositoryId=1437417858;
const prNumber=624;
const owner='hakaru4i-afk';
const ownerId=349383214;
const bootstrapBranch='draft/owner-intake-existing-broker-v2';
const mainRef='refs/heads/main';
const issuerPath='.github/workflows/inspect-qa-evidence.yml';
const authorityPath='release/reviewed-mac-prehost-admission.v1.json';
const artifactName='mac-prehost-evidence';
const sourceKind='protected-quick-pr-source';
const frontendSha='aaf0eed352ab0bca87d48015a05daf9e5ac09547';
const frontendTree='1870da59b7523a847edddaf034e2b9c6bd61956d';
const backendSha='844a01df65c6cac37f1410e1a74e492b94cf12ca';
const backendTree='398dfe0737411a71a521be33cf46376c32231b96';
const expectedRules=['deletion','non_fast_forward','update'];
const check=(value,code)=>{if(!value) throw Error('MAC_QUICK_PR_'+code);};
const positive=value=>Number.isSafeInteger(value)&&value>0;
const isOwner=value=>value?.login===owner&&value.id===ownerId;

function git(directory,...args){
  return execFileSync('git',['-C',directory,...args],{encoding:'utf8',timeout:30000,maxBuffer:8*1024*1024}).trim();
}

export function reviewContext(env,event){
  const pr=event.pull_request;
  check(env.GITHUB_ACTIONS==='true'&&env.GITHUB_REPOSITORY===web&&env.GITHUB_REPOSITORY_ID===String(repositoryId)&&
    env.GITHUB_ACTOR===owner&&env.GITHUB_ACTOR_ID===String(ownerId)&&env.GITHUB_TRIGGERING_ACTOR===owner&&
    env.GITHUB_EVENT_NAME==='pull_request'&&event.action==='ready_for_review'&&env.GITHUB_RUN_ATTEMPT==='1'&&
    env.GITHUB_REF==='refs/pull/624/merge'&&positive(Number(env.GITHUB_RUN_ID))&&sha40.test(env.GITHUB_SHA??'')&&
    event.number===prNumber&&pr?.number===prNumber&&pr.state==='open'&&pr.draft===false&&isOwner(pr.user)&&
    pr.head?.ref===bootstrapBranch&&pr.head.repo?.id===repositoryId&&pr.base?.ref==='main'&&
    pr.base.repo?.id===repositoryId&&sha40.test(pr.head.sha??'')&&sha40.test(pr.base.sha??''),'INVOCATION');
  return {headSha:pr.head.sha,baseSha:pr.base.sha,executionSha:env.GITHUB_SHA,runId:Number(env.GITHUB_RUN_ID)};
}

export function quickPrInvocationSha(context,rulesetId,rulesRevision,passportDigest){
  return macPrSourceInvocation({...context,rulesetId,rulesRevision,passportDigest});
}

export function validateQuickPrWitness(witness,context,{rulesetId,rulesRevision,executionTree,run,now,passport}){
  const ref=witness?.ref, source=witness?.source;
  const receipt=witness?.backendSelection;
  check(witness?.schemaVersion===1&&witness.kind===sourceKind&&witness.surface==='quick-pr'&&
    witness.productionAuthorized===false&&witness.invocationSha256===quickPrInvocationSha(context,rulesetId,rulesRevision,passport.digest)&&
    witness.issuerRunId===run.id,'WITNESS');
  check(ref?.repositoryId===repositoryId&&ref.ref==='refs/heads/'+bootstrapBranch&&ref.headSha===context.headSha&&
    ref.baseSha===context.baseSha&&ref.pullRequest===prNumber&&ref.rulesetId===rulesetId&&
    ref.rulesRevision===rulesRevision&&
    ref.rulesSha256===macBootstrapRulesDigest(
      {repositoryId,ref:'refs/heads/'+bootstrapBranch,headSha:context.headSha,baseSha:context.baseSha,pullRequest:prNumber,rulesetId}
    ),'WITNESS_REF');
  check(source?.frontendSha===frontendSha&&source.frontendTree===frontendTree&&
    source.backendSha===backendSha&&source.backendTree===backendTree&&
    source.executionSha===context.executionSha&&source.executionTree===executionTree&&
    source.backendProtectedMainSha===passport.backendMainSha,'WITNESS_TREE');
  check(receipt?.passportCommit===passport.commit&&receipt.passportDigest===passport.digest&&
    positive(receipt.runId)&&receipt.runId!==run.id&&positive(receipt.artifactId)&&
    sha64.test(receipt.archiveSha256??''),'SELECTION_RECEIPT');
  const observed=Date.parse(witness.observedAt), expires=Date.parse(witness.expiresAt);
  const receiptCompleted=Date.parse(receipt.completedAt);
  check(observed>=Date.parse(run.run_started_at)&&observed<=Date.parse(run.updated_at)&&receiptCompleted<=observed&&
    observed<=now&&witness.expiresAt===receipt.expiresAt&&expires>now&&expires-receiptCompleted<=60*60*1000,'WITNESS_FRESHNESS');
}

function registeredPolicy(control,context){
  const raw=JSON.parse(readFileSync(control+'/'+authorityPath,'utf8'));
  const policy=raw?.surfaces?.['quick-pr-source'];
  check(raw?.schemaVersion===1&&policy?.workflowId===419092833&&policy.workflowPath===issuerPath&&
    sha40.test(policy.workflowBlob??'')&&policy.jobName==='Verify exact PR 624 source on Mac'&&
    policy.runner?.id===21&&policy.runner.name==='freight-mac-web-qa'&&Array.isArray(policy.sourceFiles)&&
    policy.sourceFiles.length>0&&policy.sourceFiles.every(entry=>typeof entry.path==='string'&&
      /^scripts\/release\/[A-Za-z0-9_.-]+\.mjs$/.test(entry.path)&&sha40.test(entry.blob??'')),'POLICY');
  const passport=policy.backendSelection;
  check(sha40.test(passport?.commit??'')&&sha64.test(passport?.digest??'')&&
    passport.backendSha===backendSha&&passport.backendTree===backendTree&&sha40.test(passport.backendMainSha??''),'PASSPORT_POLICY');
  const dependencies=[{path:issuerPath,blob:policy.workflowBlob},...policy.sourceFiles];
  for(const entry of dependencies){
    check(git(control,'rev-parse',context.headSha+':'+entry.path)===entry.blob,'ISSUER_SOURCE');
  }
  return policy;
}

function verifyFrozenHead(context,branch,rules,pr){
  check(Array.isArray(rules),'BRANCH_RULES');
  const frozen=rules.filter(rule=>expectedRules.includes(rule.type)&&positive(rule.ruleset_id));
  const ids=new Set(frozen.map(rule=>rule.ruleset_id));
  check(branch?.protected===true&&branch.commit?.sha===context.headSha&&ids.size===1&&frozen.length===expectedRules.length&&
    expectedRules.every(type=>frozen.some(rule=>rule.type===type)),'BRANCH_RULES');
  check(pr?.number===prNumber&&pr.state==='open'&&pr.draft===false&&isOwner(pr.user)&&
    pr.head?.sha===context.headSha&&pr.head.ref===bootstrapBranch&&pr.head.repo?.id===repositoryId&&
    pr.base?.sha===context.baseSha&&pr.base.ref==='main'&&pr.base.repo?.id===repositoryId&&
    pr.merge_commit_sha===context.executionSha,'PR_CHANGED');
  return ids.values().next().value;
}

function verifyVisibleRules(ruleset,rulesetId){
  const condition=ruleset?.conditions?.ref_name;
  check(ruleset?.id===rulesetId&&ruleset.enforcement==='active'&&ruleset.target==='branch'&&
    ruleset.source===web&&ruleset.source_type==='Repository'&&
    JSON.stringify(condition?.include)===JSON.stringify(['refs/heads/'+bootstrapBranch])&&
    Array.isArray(condition?.exclude)&&condition.exclude.length===0&&macBootstrapRulesAreExact(ruleset.rules),'RULES_CHANGED');
  // A read-only credential can omit bypass_actors. The Owner dispatch digest
  // binds the same independently inspected rules revision to the source witness.
  check(!Object.hasOwn(ruleset,'bypass_actors')||
    (Array.isArray(ruleset.bypass_actors)&&ruleset.bypass_actors.length===0),'RULES_BYPASS');
  return macBootstrapRulesRevision(ruleset);
}

export async function readQuickPrEvidence({control,env,event,fetcher=fetch}){
  const context=reviewContext(env,event);
  check(env.RUNNER_ENVIRONMENT==='self-hosted'&&env.RUNNER_OS==='macOS'&&env.RUNNER_ARCH==='ARM64'&&
    env.GITHUB_TOKEN,'NATIVE_RUNNER');
  const read=path=>readOwner467AuthenticatedJson('https://api.github.com/repos/'+web+path,env.GITHUB_TOKEN,fetcher);
  const refPath=encodeURIComponent(bootstrapBranch);
  const [branch,rules,pr]=await Promise.all([read('/branches/'+refPath),read('/rules/branches/'+refPath),read('/pulls/'+prNumber)]);
  const rulesetId=verifyFrozenHead(context,branch,rules,pr);
  const rulesRevision=verifyVisibleRules(await read('/rulesets/'+rulesetId),rulesetId);
  const parents=git(control,'show','-s','--format=%P',context.executionSha);
  check(parents===context.baseSha+' '+context.headSha,'PR_MERGE');
  git(control,'merge-base','--is-ancestor',frontendSha,context.headSha);
  check(assertCandidateSourceScope(control,frontendSha,'frontend')===frontendTree,'RUNTIME_SOURCE');
  const executionTree=assertCandidateSourceScope(control,context.executionSha,'frontend');
  const policy=registeredPolicy(control,context);
  const title='Mac admission evidence / quick-pr / '+quickPrInvocationSha(context,rulesetId,rulesRevision,policy.backendSelection.digest);
  const filter=new URLSearchParams({branch:bootstrapBranch,event:'workflow_dispatch',status:'success',head_sha:context.headSha,per_page:'20'});
  const listing=await read('/actions/workflows/'+policy.workflowId+'/runs?'+filter);
  const matches=listing.workflow_runs?.filter(run=>run.display_title===title);
  const selected=matches?.length===1?matches[0]:null;
  check(positive(selected?.id)&&selected.id!==context.runId,'ISSUER_MISSING');
  const runPath='/actions/runs/'+selected.id;
  const run=await read(runPath);
  check(run.id===selected.id&&run.workflow_id===policy.workflowId&&run.path===policy.workflowPath&&
    run.head_sha===context.headSha&&run.head_branch===bootstrapBranch&&run.event==='workflow_dispatch'&&run.display_title===title&&
    run.status==='completed'&&run.run_attempt===1&&run.conclusion==='success'&&run.repository?.id===repositoryId&&
    run.head_repository?.id===repositoryId&&isOwner(run.actor)&&isOwner(run.triggering_actor),'ISSUER');
  const [jobInventory,artifactInventory]=await Promise.all([read(runPath+'/attempts/1/jobs?per_page=2'),read(runPath+'/artifacts?per_page=2')]);
  const jobs=jobInventory.jobs;
  check(Array.isArray(jobs)&&jobInventory.total_count===jobs.length&&[1,2].includes(jobs.length)&&
    artifactInventory.total_count===1&&artifactInventory.artifacts?.length===1,'ISSUER_INVENTORY');
  const job=jobs.find(entry=>entry.name===policy.jobName);
  check(jobs.every(entry=>entry===job||
    (entry.name==='diagnostics'&&entry.status==='completed'&&entry.conclusion==='skipped')),'ISSUER_INVENTORY');
  const [artifact]=artifactInventory.artifacts;
  check(positive(job?.id)&&job.run_id===run.id&&job.run_attempt===1&&job.head_sha===run.head_sha&&
    job.name===policy.jobName&&job.status==='completed'&&job.conclusion==='success'&&matchesIssuerMac(job,policy.runner),'MAC_JOB');
  const now=Date.now();
  check(positive(artifact.id)&&artifact.name===artifactName&&artifact.expired===false&&Date.parse(artifact.expires_at)>now&&
    positive(artifact.size_in_bytes)&&artifact.size_in_bytes<=65536&&artifact.workflow_run?.id===run.id&&
    artifact.workflow_run.head_sha===run.head_sha&&artifact.workflow_run.repository_id===repositoryId&&
    artifact.workflow_run.head_repository_id===repositoryId&&/^sha256:[a-f0-9]{64}$/.test(artifact.digest??'')&&
    Date.parse(artifact.created_at)>=Date.parse(run.run_started_at)&&Date.parse(artifact.created_at)<=Date.parse(run.updated_at),'ARTIFACT');
  const zip=await downloadOwner467VerifiedArchive(artifact,env.GITHUB_TOKEN,fetcher);
  const witness=decodeOwner467Archive(zip,artifactName+'.json');
  validateQuickPrWitness(witness,context,{rulesetId,rulesRevision,executionTree,run,now:Date.now(),passport:policy.backendSelection});
  check(verifyVisibleRules(await read('/rulesets/'+rulesetId),rulesetId)===rulesRevision,'RULES_CHANGED');
  return {context, digest:digest(JSON.stringify({context,issuerRunId:run.id,artifactSha:digest(zip)}))};
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const env=process.env, control=process.argv[2];
  try {
    const event=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8'));
    const {context,digest:result}=await readQuickPrEvidence({control,env,event});
    appendFileSync(env.GITHUB_OUTPUT,`admission-digest=${result}\nmerge-sha=${context.executionSha}\n`);
  } catch(error) {
    console.error(/^MAC_QUICK_PR_[A-Z_]+$/.test(error?.message??'')?error.message:'MAC_QUICK_PR_UNAVAILABLE');
    process.exitCode=1;
  }
}
