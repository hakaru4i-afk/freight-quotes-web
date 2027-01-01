import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {delimiter, join} from 'node:path';
import {tmpdir} from 'node:os';
import test from 'node:test';
import {ordinaryControlFixture} from './helpers/ordinary-control-fixture.mjs';
import {fileURLToPath} from 'node:url';

const frontendSha='a'.repeat(40), backendSha='b'.repeat(40);
const script=fileURLToPath(new URL('../scripts/release/locked-release.mjs',import.meta.url));
function runCase(t, mode){
 const dir=mkdtempSync(join(tmpdir(),'freight-backup-inventory-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const trace=join(dir,'trace.txt');
 const controlSha=ordinaryControlFixture(dir,{frontendSha,backendSha});
 writeFileSync(join(dir,'gh'),`#!/usr/bin/env node
const fs=require('node:fs');
const p=process.argv[3]; const mode=process.env.FIXTURE_MODE;
fs.appendFileSync(process.env.FIXTURE_TRACE,p+'\\n');
const sha='${backendSha}';
let result;
const found={id:909,display_title:'Production backup 700',head_sha:sha,repository:{full_name:'hakaru4i-afk/freight-quotes'},
 path:'.github/workflows/issue29-production-backup-gate.yml',head_branch:'main',event:'workflow_dispatch',
 actor:{login:'hakaru4i-afk'},status:'completed',conclusion:'failure'};
if(p.endsWith('/git/ref/heads/main')) result={object:{sha}};
else if(p.includes('/runs?')){
 const page=new URL('https://example.invalid/'+p).searchParams.get('page');
 if(mode==='absent') result={total_count:0,workflow_runs:[]};
 else if(page==='1') result={total_count:101,workflow_runs:Array.from({length:100},(_,i)=>({id:i+1}))};
 else if(page==='2') result={total_count:101,workflow_runs:mode==='incomplete'?[]:[found]};
 else process.exit(99);
}else if(p.endsWith('/dispatches')) result={workflow_run_id:910};
else if(p.endsWith('/runs/909')) result=found;
else if(p.endsWith('/runs/910')) result={...found,id:910};
else process.exit(98);
console.log(JSON.stringify(result));
`,{mode:0o700});
 const r=spawnSync(process.execPath,[script,'backup'],{cwd:dir,encoding:'utf8',timeout:5000,
 env:{...process.env,PATH:dir+delimiter+process.env.PATH,GITHUB_RUN_ID:'700',GITHUB_SHA:controlSha,BACKEND_RELEASE_TOKEN:'SYNTHETIC_TEST_VALUE',
 RELEASE_BACKUP_RUNNER:'github',FIXTURE_MODE:mode,FIXTURE_TRACE:trace}});
 assert.equal(r.status,1,r.stderr||r.error?.message);
 return {stderr:r.stderr,requests:readFileSync(trace,'utf8').split('\n').filter(Boolean)};
}

test('existing backup on page two read back by exact run ID without dispatch',t=>{
 const r=runCase(t,'existing');
 assert.match(r.stderr,/FRESH_AUTOMATIC_BACKUP_FAILED_OR_TIMED_OUT/);
 assert.ok(r.requests.some(p=>p.endsWith('/runs/909')));
 assert.ok(!r.requests.some(p=>p.endsWith('/dispatches')));
});
test('incomplete GitHub inventory fails closed before dispatch',t=>{
 const r=runCase(t,'incomplete');
 assert.match(r.stderr,/BACKUP_RUN_INVENTORY_INCOMPLETE/);
 assert.ok(!r.requests.some(p=>p.endsWith('/dispatches')));
});
test('complete and empty inventory dispatches exactly one synthetic backup',t=>{
 const r=runCase(t,'absent');
 assert.match(r.stderr,/FRESH_AUTOMATIC_BACKUP_FAILED_OR_TIMED_OUT/);
 assert.equal(r.requests.filter(p=>p.endsWith('/dispatches')).length,1);
 assert.ok(r.requests.some(p=>p.endsWith('/runs/910')));
});
