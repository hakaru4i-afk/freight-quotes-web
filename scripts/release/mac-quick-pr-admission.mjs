import {execFileSync} from 'node:child_process';
import {appendFileSync,readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {assertCandidateSourceScope} from './locked-candidate-source-scope.mjs';
import {digest,sha40,sha64,web} from './locked-release.mjs';
import {macBootstrapRulesAreExact,macBootstrapRulesDigest,macBootstrapRulesRevision} from './mac-bootstrap-ref.mjs';
import {matchesIssuerMac} from './mac-prehost-admission.mjs';
import {readMacBackendSelectionReceipt} from './mac-be-selection-receipt.mjs';
import {macPrSourceInvocation,macQuickPrRuntimePair} from './mac-pr-source-witness.mjs';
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
const {frontendSha,frontendTree,backendSha,backendTree}=macQuickPrRuntimePair;
const expectedRules=['deletion','non_fast_forward','update'];
const issuerTitle='Mac admission evidence / quick-pr / ';
const freshMs=60*60*1000;
const requiredIssuerSources=['locked-candidate-source-scope','mac-be-selection-receipt','mac-bootstrap-ref',
  'mac-pr-source-witness','owner-467-external-authorizer'].map(name=>'scripts/release/'+name+'.mjs');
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

export function quickPrInvocationSha(context,rulesetId,rulesRevision,receipt){
  const selectionBinding=[receipt.passportCommit,receipt.passportDigest,receipt.backendMainSha].join(':');
  return macPrSourceInvocation({...context,rulesetId,rulesRevision,selectionBinding,
    selectionRunId:receipt.runId,selectionArtifactId:receipt.artifactId});
}

export function validateQuickPrWitness(witness,context,{rulesetId,rulesRevision,executionTree,run,now}){
  const ref=witness?.ref, source=witness?.source;
  const receipt=witness?.backendSelection;
  check(witness?.schemaVersion===1&&witness.kind===sourceKind&&witness.surface==='quick-pr'&&
    witness.productionAuthorized===false&&witness.issuerRunId===run.id,'WITNESS');
  check(ref?.repositoryId===repositoryId&&ref.ref==='refs/heads/'+bootstrapBranch&&ref.headSha===context.headSha&&
    ref.baseSha===context.baseSha&&ref.pullRequest===prNumber&&ref.rulesetId===rulesetId&&
    ref.rulesRevision===rulesRevision&&
    ref.rulesSha256===macBootstrapRulesDigest(
      {repositoryId,ref:'refs/heads/'+bootstrapBranch,headSha:context.headSha,baseSha:context.baseSha,pullRequest:prNumber,rulesetId}
    ),'WITNESS_REF');
  check(source?.frontendSha===frontendSha&&source.frontendTree===frontendTree&&
    source.backendSha===backendSha&&source.backendTree===backendTree&&
    source.executionSha===context.executionSha&&source.executionTree===executionTree&&
    sha40.test(source.backendProtectedMainSha??'')&&source.backendProtectedMainSha===receipt?.backendMainSha,'WITNESS_TREE');
  check(sha40.test(receipt?.passportCommit??'')&&sha64.test(receipt.passportDigest??'')&&
    positive(receipt.runId)&&receipt.runId!==run.id&&receipt.runId!==context.runId&&positive(receipt.artifactId)&&
    sha64.test(receipt.archiveSha256??'')&&
    witness.invocationSha256===quickPrInvocationSha(context,rulesetId,rulesRevision,receipt)&&
    run.display_title===issuerTitle+witness.invocationSha256,'SELECTION_RECEIPT');
  const observed=Date.parse(witness.observedAt), expires=Date.parse(witness.expiresAt);
  const receiptCompleted=Date.parse(receipt.completedAt);
  check(observed>=Date.parse(run.run_started_at)&&observed<=Date.parse(run.updated_at)&&receiptCompleted<=observed&&
    observed<=now&&witness.expiresAt===receipt.expiresAt&&expires>now&&expires-receiptCompleted<=freshMs,'WITNESS_FRESHNESS');
  return receipt;
}

function registeredPolicy(control,context){
  const raw=JSON.parse(readFileSync(control+'/'+authorityPath,'utf8'));
  const policy=raw?.surfaces?.['quick-pr-source'];
  check(raw?.schemaVersion===1&&policy?.workflowId===419092833&&policy.workflowPath===issuerPath&&
    sha40.test(policy.workflowBlob??'')&&policy.jobName==='Verify exact PR 624 source on Mac'&&
    policy.runner?.id===21&&policy.runner.name==='freight-mac-web-qa'&&Array.isArray(policy.sourceFiles)&&
    policy.sourceFiles.length>0&&policy.sourceFiles.every(entry=>typeof entry.path==='string'&&
      /^scripts\/release\/[A-Za-z0-9_.-]+\.mjs$/.test(entry.path)&&sha40.test(entry.blob??'')),'POLICY');
  const backendSelection=policy.backendSelection;
  check(backendSelection?.backendSha===backendSha&&backendSelection.backendTree===backendTree&&
    Object.keys(backendSelection).length===2,'PASSPORT_POLICY');
  const pinnedPaths=new Set(policy.sourceFiles.map(entry=>entry.path));
  check(pinnedPaths.size===policy.sourceFiles.length&&requiredIssuerSources.every(path=>pinnedPaths.has(path)),'ISSUER_PINS');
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

function isFreshIssuer(run,{context,policy,now}){
  const title=run?.display_title;
  const started=Date.parse(run?.run_started_at), completed=Date.parse(run?.updated_at);
  return positive(run?.id)&&run.id!==context.runId&&run.workflow_id===policy.workflowId&&run.path===policy.workflowPath&&
    run.head_sha===context.headSha&&run.head_branch===bootstrapBranch&&run.event==='workflow_dispatch'&&
    typeof title==='string'&&title.startsWith(issuerTitle)&&sha64.test(title.slice(issuerTitle.length))&&
    run.status==='completed'&&run.run_attempt===1&&run.conclusion==='success'&&isOwner(run.actor)&&isOwner(run.triggering_actor)&&
    started>=now-freshMs&&started<=completed&&completed<=now;
}

export function selectQuickPrIssuer(listing,options){
  check(Array.isArray(listing?.workflow_runs)&&listing.workflow_runs.length===listing.total_count&&listing.total_count<=20,
  'ISSUER_LIST');
  const matches=listing.workflow_runs.filter(run=>isFreshIssuer(run,options));
  check(matches.length===1,'ISSUER_MISSING_OR_AMBIGUOUS');
  return matches[0];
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
  const listedAt=Date.now();
  const filter=new URLSearchParams({branch:bootstrapBranch,event:'workflow_dispatch',status:'success',head_sha:context.headSha,
    created:'>='+new Date(listedAt-freshMs).toISOString().replace(/\.\d{3}Z$/,'Z'),per_page:'20'});
  const issuerListing='/actions/workflows/'+policy.workflowId+'/runs?'+filter;
  const selected=selectQuickPrIssuer(await read(issuerListing),{context,policy,now:listedAt});
  const runPath='/actions/runs/'+selected.id;
  const run=await read(runPath);
  check(run.id===selected.id&&run.display_title===selected.display_title&&
    isFreshIssuer(run,{context,policy,now:Date.now()})&&run.repository?.id===repositoryId&&
    run.head_repository?.id===repositoryId,'ISSUER');
  const [jobInventory,artifactInventory]=await Promise.all([read(runPath+'/attempts/1/jobs?per_page=2'),read(runPath+'/artifacts?per_page=2')]);
  const jobs=jobInventory.jobs;
  check(Array.isArray(jobs)&&jobInventory.total_count===jobs.length&&[1,2].includes(jobs.length)&&
    artifactInventory.total_count===1&&artifactInventory.artifacts?.length===1,'ISSUER_INVENTORY');
  const job=jobs.find(entry=>entry.name===policy.jobName);
  check(jobs.every(entry=>entry===job||
    (entry.name==='diagnostics'&&entry.status==='completed'&&entry.conclusion==='skipped')),'ISSUER_INVENTORY');
  const [artifact]=artifactInventory.artifacts;
  check(positive(job?.id)&&job.run_id===run.id&&job.run_attempt===1&&job.head_sha===run.head_sha&&
    job.name===policy.jobName&&job.status==='completed'&&job.conclusion==='success'&&matchesIssuerMac(job,policy.runner)&&
    ['Verify and seal the source-only Mac witness','Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f']
      .every(name=>job.steps?.filter(step=>step.name===name&&step.status==='completed'&&step.conclusion==='success').length===1),'MAC_JOB');
  const now=Date.now();
  check(positive(artifact.id)&&artifact.name===artifactName&&artifact.expired===false&&Date.parse(artifact.expires_at)>now&&
    positive(artifact.size_in_bytes)&&artifact.size_in_bytes<=65536&&artifact.workflow_run?.id===run.id&&
    artifact.workflow_run.head_sha===run.head_sha&&artifact.workflow_run.head_branch===bootstrapBranch&&artifact.workflow_run.repository_id===repositoryId&&
    artifact.workflow_run.head_repository_id===repositoryId&&/^sha256:[a-f0-9]{64}$/.test(artifact.digest??'')&&
    Date.parse(artifact.created_at)>=Date.parse(run.run_started_at)&&Date.parse(artifact.created_at)<=Date.parse(run.updated_at),'ARTIFACT');
  const zip=await downloadOwner467VerifiedArchive(artifact,env.GITHUB_TOKEN,fetcher);
  const witness=decodeOwner467Archive(zip,artifactName+'.json');
  const receipt=validateQuickPrWitness(witness,context,{rulesetId,rulesRevision,executionTree,run,now:Date.now()});
  const approved=await readMacBackendSelectionReceipt({runId:receipt.runId,artifactId:receipt.artifactId,
    passportCommit:receipt.passportCommit,passportDigest:receipt.passportDigest,backendMainSha:receipt.backendMainSha,
    read:path=>readOwner467AuthenticatedJson('https://api.github.com'+path,env.GITHUB_TOKEN,fetcher),token:env.GITHUB_TOKEN,fetcher});
  check(approved.selectionArchiveSha256===receipt.archiveSha256&&approved.selectionCompletedAt===receipt.completedAt&&
    approved.selectionExpiresAt===receipt.expiresAt&&approved.backendProtectedMainSha===receipt.backendMainSha,'SELECTION_RECEIPT');
  const [unchangedRules,again]=await Promise.all([read('/rulesets/'+rulesetId),read(issuerListing)]);
  check(verifyVisibleRules(unchangedRules,rulesetId)===rulesRevision,'RULES_CHANGED');
  check(selectQuickPrIssuer(again,{context,policy,now:Date.now()}).id===run.id,'ISSUER_CHANGED');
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
