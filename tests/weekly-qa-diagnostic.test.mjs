import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runReceipt,weeklyDiagnosticIdentity} from '../scripts/release/locked-evidence-run.mjs';
const web='hakaru4i-afk/freight-quotes-web';
const lock={frontendSha:'a'.repeat(40),backendSha:'b'.repeat(40)};
const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:web,GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'schedule',GITHUB_ACTOR:'hakaru4i-afk',GITHUB_ACTOR_ID:'349383214',GITHUB_TRIGGERING_ACTOR:'hakaru4i-afk',GITHUB_WORKFLOW_REF:web+'/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main',RUNNER_ENVIRONMENT:'github-hosted',WEEKLY_REGRESSION:'true',GITHUB_RUN_ID:'123',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:'e'.repeat(40)};
const event={schedule:'0 6 1,15 * *'};
test('scheduled diagnostic has exact identity but no release authority',()=>{
 const result=weeklyDiagnosticIdentity(lock,env,event);
 assert.equal(result.kind,'weekly-diagnostic');assert.equal(result.releaseAuthorized,false);assert.equal(result.productionAuthorized,false);
 assert.throws(()=>runReceipt(lock,'e2e',env),/PROTECTED_MAIN_EVIDENCE_REQUIRED/);
 assert.equal(runReceipt(lock,'e2e',{...env,GITHUB_EVENT_NAME:'workflow_dispatch'}).kind,'e2e');
});
test('weekly identity rejects different schedule, workflow, owner, branch and runner',()=>{
 for(const bad of [{GITHUB_ACTOR:'other'},{GITHUB_ACTOR_ID:'0'},{GITHUB_TRIGGERING_ACTOR:'other'},{GITHUB_REF:'refs/heads/dev'},{GITHUB_WORKFLOW_REF:web+'/other.yml@refs/heads/main'},{RUNNER_ENVIRONMENT:'self-hosted'},{WEEKLY_REGRESSION:'false'},{GITHUB_EVENT_NAME:'workflow_dispatch'},{GITHUB_RUN_ID:'bad'}])assert.throws(()=>weeklyDiagnosticIdentity(lock,{...env,...bad},event),/PROTECTED_WEEKLY_DIAGNOSTIC_REQUIRED/);
 assert.throws(()=>weeklyDiagnosticIdentity(lock,env,{schedule:'0 0 * * *'}),/PROTECTED_WEEKLY_DIAGNOSTIC_REQUIRED/);
 assert.throws(()=>weeklyDiagnosticIdentity(lock,env,{schedule:'35 5 * * 1'}),/PROTECTED_WEEKLY_DIAGNOSTIC_REQUIRED/);
});
test('weekly output cannot be mistaken for protected release evidence',()=>{
 const workflow=readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8');
 const compiler=readFileSync('scripts/release/locked-e2e-evidence.mjs','utf8');
 const at=workflow.indexOf('name: weekly-regression-diagnostic-attempt-');
 assert.ok(at>0);assert.match(workflow.slice(at,at+220),/evidence\/weekly-diagnostic\.json/);
 assert.match(workflow,/if: env\.WEEKLY_REGRESSION != 'true'[^\n]*\n\s*with:\n\s*name: locked-release-evidence-attempt-/);
 assert.match(compiler,/if \(weekly\) \{[\s\S]*?authorized:false[\s\S]*?weekly-diagnostic\.json[\s\S]*?\} else \{\s*writeFileSync\(join\(output, 'private-authenticated-e2e\.json'/);
});
