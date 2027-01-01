import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {admissionInvocation, issuerRunName, matchesIssuerMac, verifyAdmissionEvidence} from '../scripts/release/mac-prehost-admission.mjs';

const github = 'hakaru4i-afk/freight-quotes-web';
const main = 'refs/heads/main';
const stamp = '2026-12-31T04:00:00Z';
const now = Date.parse(stamp);
const hex = 'a'.repeat(64);
const env = {
  GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:github,GITHUB_REPOSITORY_ID:'1437417858',
  GITHUB_WORKFLOW_REF:github+'/.github/workflows/locked-qa-staging.yml@'+main,
  GITHUB_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',
  GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_ID:'12',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:main,
  GITHUB_REF_PROTECTED:'true', GITHUB_SHA:'a'.repeat(40),
};

function fixture() {
  const invocation=admissionInvocation('staging',env,{inputs:{confirmation:'STAGING ONLY'}});
  const source={frontendSha:'a'.repeat(40),backendSha:'b'.repeat(40),workflowSha256:hex};
  const run={run_started_at:'2026-12-31T03:50:00Z',updated_at:stamp};
  const evidence={schemaVersion:1,surface:'staging',invocationSha256:invocation.invocationSha256,consumerRunId:12,source,
    observedAt:'2026-12-31T03:59:30Z',expiresAt:'2026-12-31T04:20:00Z',
    observations:Object.fromEntries(['baseline','graph','entryPoints','archivalScope','localChecks','providerIdentity','compatibility','access'].map(key=>[key,hex])),
    quota:{spendCapMicros:0,meters:['github-hosted-minutes','github-artifact-bytes','supabase-edge-invocations','supabase-egress','supabase-log-ingestion','supabase-storage']
      .map(name=>({name,observationSha256:hex,observedAt:'2026-12-31T03:59:00Z',periodEndsAt:'2027-01-01T00:00:00Z',includedRemaining:12,plannedUpperBound:8}))},
    writeWindow:{project:'ibclzdkxiozbzmniiygv',qaRun:'rc20261110',cutoffEvidenceSha256:hex,rollbackPackageSha256:hex,rollbackRestoreEvidenceSha256:hex,
      writers:['auth','background','edge_functions','external_effects','management_sql','pg_cron','pg_net','postgres_direct','postgres_pooler','postgrest','storage_http_rest','storage_http_signed_tus','storage_http_tus','storage_s3']
        .map(channel=>({channel,closed:true,drained:true,pending:0,unknown:0,evidenceSha256:hex}))},
  };
  return {evidence, source, invocation, run};
}

test('Mac preadmission binds current protected event and rejects native runs whose immutable validators reject the job',()=>{
  assert.doesNotThrow(()=>admissionInvocation('staging',env,{inputs:{confirmation:'STAGING ONLY'}}));
  assert.throws(()=>admissionInvocation('staging',env,{inputs:{confirmation:'RECOVER STAGING'}}),/MAC_PREHOST_MODE_EVIDENCE_CONTRACT/);
  assert.throws(()=>admissionInvocation('staging',{...env,GITHUB_REF_PROTECTED:'false'},{}),/MAC_PREHOST_UNPROTECTED_REF/);
  const browser={...env,GITHUB_WORKFLOW_REF:github+'/.github/workflows/isolated-qa-oidc-browser.yml@'+main};
  assert.throws(()=>admissionInvocation('isolated-e2e',browser,{inputs:{diagnostic_mode:'owner_task_intake',owner_task_confirmation:'ONE NEW OWNER TASK'}}),/MAC_PREHOST_OWNER_SINGLE_JOB_CONTRACT/);
  assert.throws(()=>admissionInvocation('isolated-e2e',browser,{inputs:{diagnostic_mode:'owner_472_native_ack_courier'}}),/MAC_PREHOST_OWNER_SINGLE_JOB_CONTRACT/);
  assert.doesNotThrow(()=>admissionInvocation('isolated-e2e',browser,{inputs:{diagnostic_mode:'owner_task_intake'}}));
  const push={...env,GITHUB_EVENT_NAME:'push',GITHUB_WORKFLOW_REF:github+'/.github/workflows/carrier-acceptance-singleton.yml@'+main};
  assert.equal(admissionInvocation('carrier-acceptance-singleton',push,{}).kind,'push');
});

test('Mac admission requires exact, fresh, budgeted and fully drained evidence',()=>{
  const {evidence,source,invocation,run}=fixture();
  const verify=value=>verifyAdmissionEvidence(value,source,invocation,now,run);
  assert.doesNotThrow(()=>verify(evidence));
  assert.match(issuerRunName(invocation),/^Mac admission evidence \/ staging \/ [a-f0-9]{64} \/ 12$/);
  assert.throws(()=>verify({...evidence,consumerRunId:13}),/MAC_PREHOST_WRITE_WINDOW_RUN/);
  assert.throws(()=>verify({...evidence,source:{...source,backendSha:'c'.repeat(40)}}),/MAC_PREHOST_EVIDENCE_SOURCE/);
  assert.throws(()=>verify({...evidence,expiresAt:stamp}),/MAC_PREHOST_EVIDENCE_EXPIRED/);
  const expensive=structuredClone(evidence);
  expensive.quota.meters[0].plannedUpperBound=13;
  assert.throws(()=>verify(expensive),/MAC_PREHOST_BUDGET_UNVERIFIED/);
  const directTus=structuredClone(evidence);
  directTus.writeWindow.writers.find(writer=>writer.channel==='storage_http_signed_tus').unknown=1;
  assert.throws(()=>verify(directTus),/MAC_PREHOST_WRITER_UNVERIFIED/);
});

test('the issuer must be the registered Mac, even when another runner has the same labels',()=>{
  const runner={id:21,name:'freight-mac-web-qa'};
  const job={runner_id:21,runner_name:'freight-mac-web-qa',labels:['self-hosted','macOS','ARM64','freight-mac-qa']};
  assert.equal(matchesIssuerMac(job,runner),true);
  assert.equal(matchesIssuerMac({...job,runner_id:22},runner),false);
  assert.equal(matchesIssuerMac({...job,runner_name:'freight-mac-qa'},runner),false);
  assert.equal(matchesIssuerMac({...job,labels:['ubuntu-latest']},runner),false);
  assert.equal(matchesIssuerMac(job,undefined),false);
});

test('targeted workflows put every hosted job behind the same-run Mac result',()=>{
  const names=['locked-qa-staging','isolated-qa-oidc-browser','pr-quick-checks','owner-portal-release','release-stabilization','locked-backend-regression',
    'carrier-acceptance-singleton','issue47-i18n','owner-acceptance-regression','portal-contrast-accessibility','staging-alignment',
    'locked-release-readiness','owner-release-preflight','actions-runtime-policy','controlled-sh59-publish',
    'issue47-staging-check','owner-three-registers-stage1','qa-publication-security'];
  const read=name=>readFileSync(new URL('../.github/workflows/'+name+'.yml',import.meta.url),'utf8');
  assert.match(read('mac-prehost-admission'),/runs-on: \[self-hosted, macOS, ARM64, freight-mac-qa\]/);
  for(const name of names){
    const jobs=read(name).split('\njobs:\n')[1].split(/\n (?= [\w-]+:\n)/);
    const gate=jobs.find(job=>job.includes('uses: '+github+'/.github/workflows/mac-prehost-admission.yml@'));
    assert.match(gate??'',/mac-prehost-admission\.yml@[a-f0-9]{40}(?:\s|$)/,name);
    assert.match(gate,/^      pull-requests: read$/m,name);
    for(const job of jobs.filter(job=>/^    runs-on:.*ubuntu/m.test(job))) {
      assert.match(job,/^    needs:.*mac-prehost-admission/m,`${name} ${job.trim().split('\n')[0]}`);
      assert.match(job,/needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != ''/,name);
    }
  }
});

test('the six PR 624 acceptance workflows use one pinned source-receipt controller',()=>{
  const callers=['actions-runtime-policy','controlled-sh59-publish','issue47-staging-check',
    'owner-three-registers-stage1','pr-quick-checks','qa-publication-security'];
  const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
  const controllers=new Set(callers.map(name=>{
    const content=read('.github/workflows/'+name+'.yml');
    const pin=content.match(/mac-prehost-admission\.yml@([a-f0-9]{40})\s/);
    assert.ok(pin,name);
    assert.match(content,/surface: quick-pr/);
    return pin[1];
  }));
  assert.equal(controllers.size,1);
  const key=github+'/.github/workflows/mac-prehost-admission.yml@'+[...controllers][0];
  const lock=JSON.parse(read('.github/actions-runtime-lock.json'));
  assert.equal(lock[key]?.path,'.github/workflows/mac-prehost-admission.yml');
  assert.match(lock[key]?.sha256??'',/^[a-f0-9]{64}$/);
});
