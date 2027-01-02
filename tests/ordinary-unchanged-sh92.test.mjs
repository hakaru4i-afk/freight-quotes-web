import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assertUnchangedSh92Review,assertUnchangedSh92Backend,assertCandidateSourceScope,assertCandidateRuntimeScope} from '../scripts/release/locked-candidate-source-scope.mjs';
import {validateFrontendPlan} from '../scripts/release/locked-release.mjs';
const doc=JSON.parse(readFileSync(new URL('../release/production-reviews/e30df3503b8ec6d5c80009e3351059d057d12ca9/6cddebe066eebe6d1c07876d7349eae9acf023d2/draft.json',import.meta.url),'utf8'));
const lock=doc.candidate;
const plan=validateFrontendPlan(lock,doc);
test('exact previously reviewed P001 baseline identity is accepted only as unchanged',()=>{
 const reviewed=assertUnchangedSh92Review(lock,plan);
 assert.equal(reviewed.tree,'8886fa3969e4a919bad739bc717c0e15456a7755');
 assert.deepEqual(reviewed.classifier,{
  'src/transport-application/engineering-registers.ts':'7d98f94b495d8d27c67045bb2de39576712e33a4',
  'src/transport-application/owner-register-execution.ts':'053c048344bc6d8f7e5e92fdbcd836ac41eeba46',
  'src/transport-application/fast-release-policy.mjs':'9badc9073df9ae8c8e5a366666d0148b6cf2e78f'
 });
 for(const key of ['frontendSha','backendSha']) assert.throws(()=>assertUnchangedSh92Review({...lock,[key]:'a'.repeat(40)},plan),/UNCHANGED_SH92_REVIEW_REQUIRED/);
 assert.throws(()=>assertUnchangedSh92Review(lock,{...plan,qa:{...plan.qa,version:100}}),/UNCHANGED_SH92_REVIEW_REQUIRED/);
 assert.throws(()=>assertUnchangedSh92Review(lock,{...plan,api:{...plan.api,backendApiBundleSha256:'b'.repeat(64)}}),/UNCHANGED_SH92_REVIEW_REQUIRED/);
});
test('new retired source or runtime remains forbidden and alternate backend cannot claim baseline',()=>{
 const dir=mkdtempSync(join(tmpdir(),'strict-source-negative-'));
 const git=(...args)=>execFileSync('git',['-C',dir,...args],{encoding:'utf8'}).trim();
 git('init','-q');git('config','user.email','test@example.invalid');git('config','user.name','Test');
 mkdirSync(join(dir,'src/transport-application'),{recursive:true});
 writeFileSync(join(dir,'src/transport-application/entry.ts'),'configure_fast_release();\n');
 git('add','.');git('commit','-qm','forbidden source');
 const commit=git('rev-parse','HEAD');
 assert.throws(()=>assertCandidateSourceScope(dir,commit,'backend'),/CANDIDATE_RETIRED_SOURCE/);
 assert.throws(()=>assertCandidateRuntimeScope(Buffer.from('configure_fast_release()')),/CANDIDATE_RETIRED_SOURCE/);
 assert.throws(()=>assertUnchangedSh92Backend(dir,{...lock,backendSha:commit},plan),/UNCHANGED_SH92_REVIEW_REQUIRED/);
 assert.throws(()=>assertUnchangedSh92Backend(dir,lock,plan),/UNCHANGED_SH92_TREE/);
});
