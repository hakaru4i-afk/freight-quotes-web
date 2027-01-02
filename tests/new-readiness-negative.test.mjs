import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {join,resolve,dirname,delimiter} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {ordinaryControlFixture} from './helpers/ordinary-control-fixture.mjs';
import {digest,evidenceWorkflows,verifyEvidenceRun,web} from '../scripts/release/locked-release.mjs';
const cli=resolve(dirname(fileURLToPath(import.meta.url)),'../scripts/release/locked-release.mjs');
const lock={frontendSha:'d'.repeat(40),backendSha:'e'.repeat(40)};
const date=x=>new Date(x).toISOString();
function fixture(){
 const now=Date.now(),f={};
 for(const [i,[kind,workflow]] of Object.entries(Object.entries(evidenceWorkflows))){
  const id=80001+Number(i),run={id,repository:{full_name:web},head_repository:{full_name:web},path:'.github/workflows/'+workflow.path,head_branch:'main',head_sha:'c'.repeat(40),event:'workflow_dispatch',status:'completed',conclusion:'success',actor:{login:'hakaru4i-afk'},triggering_actor:{login:'hakaru4i-afk'},run_attempt:1,run_started_at:date(now-3600000),updated_at:date(now-1000)};
  const jobs={total_count:workflow.jobs.length,jobs:workflow.jobs.map((name,j)=>({id:id*10+j,name,run_attempt:1,status:'completed',conclusion:'success'}))};
  const artifacts={total_count:1,artifacts:[{id:id*20,name:workflow.artifact+'-attempt-1',expired:false,created_at:date(now-2000),expires_at:date(now+3600000)}]};
  const report=kind==='frontend'?{commit:lock.frontendSha,checks:{FAIL:0,BLOCKED:0},scenarios:[...Array.from({length:11},(_,i)=>({id:'T1-'+String(i+1).padStart(2,'0'),status:'PASS'})),...Array.from({length:26},(_,i)=>({id:'T2-'+String(i+1).padStart(2,'0'),status:'PASS'}))]}:{status:'PASS',checks:['private_tables_and_RLS','mutation_rolls_back_rows_and_schema'].map(id=>({status:'PASS',id}))};
  const reportBytes=JSON.stringify(report),receipt={kind,...lock,sourceSha:kind==='frontend'?lock.frontendSha:lock.backendSha,runId:String(id),attempt:'1',workflowSha:run.head_sha,generatedAt:date(now-2000),reportSha256:digest(reportBytes)};
  const files={'run-receipt.json':JSON.stringify(receipt),[kind==='frontend'?'task12-robot-matrix.json':'schema-transition-rehearsal.json']:reportBytes};
  f[kind]={run,jobs,artifacts,files};
 }
 return {f,now};
}
const mutate={
 fail:e=>{e.jobs.jobs[0].conclusion='failure'},
 missing:e=>{e.jobs.jobs=[];e.jobs.total_count=0},
 stale:e=>{e.run.run_started_at=date(Date.now()-25*3600000)},
 skipped:e=>{e.jobs.jobs[0].conclusion='skipped'},
 cancelled:e=>{e.jobs.jobs[0].conclusion='cancelled'},
 duplicatedFailure:e=>{e.jobs.jobs.push({...e.jobs.jobs[0],id:99999,conclusion:'failure'});e.jobs.total_count++},
 duplicateSuccess:e=>{e.jobs.jobs.push({...e.jobs.jobs[0],id:99999});e.jobs.total_count++},
 wrongAttempt:e=>{e.jobs.jobs[0].run_attempt=2}
};
for(const [name,code] of [['fail','REQUIRED_RELEASE_JOB_NOT_PASSED'],['missing','REQUIRED_RELEASE_JOB_NOT_PASSED'],['stale','RELEASE_EVIDENCE_TIME_MISMATCH'],['skipped','REQUIRED_RELEASE_JOB_NOT_PASSED'],['cancelled','REQUIRED_RELEASE_JOB_NOT_PASSED']]){
 test('exact readiness CLI independently blocks '+name+' E2E while FE/BE attest',t=>{
  const {f,now}=fixture();const e=f.e2e;
  assert.equal(verifyEvidenceRun('e2e',e.run,e.jobs,e.artifacts,e.run.id,now),'locked-release-evidence-attempt-1');
  mutate[name](e);
  const root=mkdtempSync(join(tmpdir(),'fq-neg-gate-'));t.after(()=>rmSync(root,{recursive:true,force:true}));
  const bin=join(root,'bin'),temp=join(root,'temp');mkdirSync(bin);mkdirSync(temp);
  const config=join(root,'fixture.json'),audit=join(root,'gh-audit.txt');
  writeFileSync(config,JSON.stringify(Object.fromEntries(Object.values(f).map(v=>[v.run.id,v]))));
  writeFileSync(audit,'');
  const shim=`#!${process.execPath}
const fs=require('node:fs'),p=require('node:path');const all=JSON.parse(fs.readFileSync(process.env.FIXTURE_CONFIG,'utf8')),a=process.argv.slice(2);
fs.appendFileSync(process.env.FIXTURE_AUDIT,JSON.stringify(a)+'\\n');
function die(){process.exit(33)}
if(a[0]==='api'&&a.length===2){
 const match=/^repos\\/hakaru4i-afk\\/freight-quotes-web\\/actions\\/runs\\/(\\d+)(.*)$/.exec(a[1]);
 if(!match||!all[match[1]])die();const v=all[match[1]],suffix=match[2];
 const obj=suffix===''?v.run:suffix==='/attempts/1/jobs?per_page=100'?v.jobs:suffix==='/artifacts?per_page=100'?v.artifacts:null;
 if(!obj)die();process.stdout.write(JSON.stringify(obj));process.exit(0)
}
if(a.length===9&&a[0]==='run'&&a[1]==='download'&&a[3]==='--repo'&&a[4]==='hakaru4i-afk/freight-quotes-web'&&a[5]==='--name'&&a[7]==='--dir'){
 const v=all[a[2]];if(!v||v.artifacts.artifacts[0].name!==a[6])die();
 fs.mkdirSync(a[8],{recursive:true});for(const [name,body] of Object.entries(v.files))fs.writeFileSync(p.join(a[8],name),body);process.exit(0)
}
die();`;
  writeFileSync(join(bin,'gh'),shim,{mode:0o700});
  const controlSha=ordinaryControlFixture(root,lock);
  const r=spawnSync(process.execPath,[cli,'readiness'],{cwd:root,env:{PATH:bin+delimiter+process.env.PATH,HOME:root,TMPDIR:temp,GITHUB_SHA:controlSha,WEB_TOKEN:'synthetic-no-credential',RUNNER_TEMP:temp,FRONTEND_RUN_ID:String(f.frontend.run.id),BACKEND_RUN_ID:String(f.backend.run.id),E2E_RUN_ID:String(e.run.id),FIXTURE_CONFIG:config,FIXTURE_AUDIT:audit},encoding:'utf8',timeout:20000});
  assert.equal(r.status,1,r.stderr);assert.equal(r.stdout,'');assert.match(r.stderr,new RegExp('"kind":"frontend","status":"VERIFIED_INDEPENDENT"'));assert.match(r.stderr,new RegExp('"kind":"backend","status":"VERIFIED_INDEPENDENT"'));assert.match(r.stderr,new RegExp('"kind":"e2e","status":"BLOCKED","code":"'+code+'"'));assert.match(r.stderr,/RELEASE_EVIDENCE_BLOCKED:E2E/);
  const calls=readFileSync(audit,'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(calls.every(a=>a[0]==='api'||a[0]==='run'&&a[1]==='download'));
  assert.equal(calls.filter(a=>a[0]==='run'&&a[2]===String(e.run.id)).length,0);
  assert.deepEqual(readdirSync(temp),[]);
 });
}
for(const name of ['duplicatedFailure','duplicateSuccess','wrongAttempt']){
 test('mandatory exact job list rejects '+name,()=>{
  const {f,now}=fixture(),e=f.e2e;mutate[name](e);
  assert.throws(()=>verifyEvidenceRun('e2e',e.run,e.jobs,e.artifacts,e.run.id,now),/REQUIRED_RELEASE_JOB_NOT_PASSED/);
 });
}

test('quick-check aggregate requires Mac admission before preflight, matrix, and browser on every PR',()=>{
 const workflow=readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'../.github/workflows/pr-quick-checks.yml'),'utf8');
 const on=workflow.slice(workflow.indexOf('on:\n'),workflow.indexOf('permissions:'));
 assert.doesNotMatch(on,/^\s+paths(?:-ignore)?:/m);
 const fast=workflow.slice(workflow.indexOf('\n  fast:\n'),workflow.indexOf('\n  browser-fixture-regression:\n'));
 assert.match(fast,/needs: \[mac-prehost-admission, qa-orchestrator-preflight, fast-parallel, browser-fixture-regression\]/);
 assert.match(fast,/if: always\(\) && needs\.mac-prehost-admission\.result == 'success'/);
 assert.doesNotMatch(fast,/uses:|continue-on-error:/);
 const shell=fast.split('        run: |\n')[1].trimEnd().split('\n').map(line=>line.replace(/^ {10}/,'')).join('\n');
 const legit={EVENT_NAME:'pull_request',TRUSTED_PR:'true',PREFLIGHT_RESULT:'success',MATRIX_RESULT:'success',BROWSER_RESULT:'success'};
 const run=env=>spawnSync('bash',['-c',shell],{env:{PATH:process.env.PATH,...legit,...env},encoding:'utf8'}).status;
 assert.equal(run({}),0);
 for(const key of ['PREFLIGHT_RESULT','MATRIX_RESULT','BROWSER_RESULT'])for(const status of ['failure','cancelled','skipped',''])assert.notEqual(run({[key]:status}),0,key+':'+status);
 assert.notEqual(run({TRUSTED_PR:'false'}),0);assert.notEqual(run({EVENT_NAME:'unknown'}),0);
 assert.equal(run({EVENT_NAME:'workflow_dispatch',TRUSTED_PR:'false',BROWSER_RESULT:'skipped'}),0);
 for(const status of ['failure','cancelled','success',''])assert.notEqual(run({EVENT_NAME:'workflow_dispatch',BROWSER_RESULT:status}),0);
});

