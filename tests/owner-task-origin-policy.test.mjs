import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';

const workflow=readFileSync(new URL('../.github/workflows/owner-engineering-task-validation.yml',import.meta.url),'utf8');
const repo='hakaru4i-afk/freight-quotes-web';
const step=workflow.match(/- name: Validate canonical Owner PR origin before checkout\n[\s\S]*?node --input-type=module <<'JS'\n([\s\S]*?)\n\s*JS\n/);
assert.ok(step,'TASK_ORIGIN_STEP_MISSING');
const source=step[1].split('\n').map(line=>line.replace(/^ {10}/,'')).join('\n');
const good={action:'opened',pull_request:{number:501,state:'open',base:{repo:{full_name:repo},ref:'main',sha:'a'.repeat(40)},head:{repo:{full_name:repo},ref:'any-approved-work',sha:'b'.repeat(40)},user:{login:'hakaru4i-afk',id:349383214}}};
const cases=[
 ['ordinary task',()=>{},true],
 ['different PR and arbitrary branch',e=>{e.pull_request.number=999;e.pull_request.head.ref='future-architecture';},true],
 ['legacy task branch',e=>{e.pull_request.head.ref='owner-task/a';e.action='synchronize';},true],
 ['reopened',e=>{e.action='reopened';},true],
 ['ready',e=>{e.action='ready_for_review';},true],
 ['fork',e=>{e.pull_request.head.repo.full_name='other/fork';},false],
 ['foreign base',e=>{e.pull_request.base.repo.full_name='other/repo';},false],
 ['wrong base',e=>{e.pull_request.base.ref='staging';},false],
 ['wrong author',e=>{e.pull_request.user.login='other';},false],
 ['wrong author id',e=>{e.pull_request.user.id=1;},false],
 ['closed PR',e=>{e.pull_request.state='closed';},false],
 ['wrong action',e=>{e.action='closed';},false],
 ['invalid SHA',e=>{e.pull_request.head.sha='main';},false],
 ['zero SHA',e=>{e.pull_request.head.sha='0'.repeat(40);},false],
 ['same base and head',e=>{e.pull_request.head.sha=e.pull_request.base.sha;},false],
 ['missing PR',e=>{delete e.pull_request;},false],
 ['wrong event',(e,env)=>{env.GITHUB_EVENT_NAME='pull_request_target';},false],
 ['wrong repo',(e,env)=>{env.GITHUB_REPOSITORY='other/repo';},false]
];
for(const [name,mutate,pass] of cases)test('canonical PR origin: '+name,()=>{
 const dir=mkdtempSync(join(tmpdir(),'fq-origin-'));
 try{
  const path=join(dir,'event.json'),event=structuredClone(good),env={...process.env,GITHUB_EVENT_NAME:'pull_request',GITHUB_REPOSITORY:repo,GITHUB_EVENT_PATH:path};
  mutate(event,env);writeFileSync(path,JSON.stringify(event));
  const result=spawnSync(process.execPath,['--input-type=module','-e',source],{env,encoding:'utf8'});
  assert.ifError(result.error);
  assert.equal(result.status===0,pass,result.stderr);
  assert.equal(result.stdout.includes('TASK_PR_ORIGIN_VERIFIED_NOT_QA_OR_MERGE_AUTHORIZATION'),pass);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('PR origin check is unconditional and runs before candidate checkout without secrets',()=>{
 const job=workflow.slice(workflow.indexOf('  task-e2e:'),workflow.indexOf('    steps:',workflow.indexOf('  task-e2e:')));
 assert.doesNotMatch(job,/\bif:/);
 assert.doesNotMatch(workflow,/github\.head_ref|github\.event\.pull_request\.number\s*==/);
 assert.ok(workflow.indexOf('Validate canonical Owner PR origin before checkout')<workflow.indexOf('actions/checkout@'));
 assert.doesNotMatch(workflow,/secrets\.|id-token:\s*write|contents:\s*write|pull-requests:\s*write/);
});
