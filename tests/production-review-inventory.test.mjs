import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {manifestIdentity} from '../scripts/release/a04-release-contract.mjs';
import {inspectProductionSources} from '../scripts/release/production-review-inventory.mjs';

function fixture(t){
 const source=mkdtempSync(join(tmpdir(),'production-review-inventory-'));
 t.after(()=>rmSync(source,{recursive:true,force:true}));
 const git=(...args)=>execFileSync('git',['-C',source,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 const write=(path,data)=>writeFileSync(join(source,path),data);
 const commit=message=>{git('add','.');git('commit','-qm',message);return git('rev-parse','HEAD');};
 git('init','-q');
 git('config','user.name','Inventory fixture');
 git('config','user.email','fixture@example.invalid');
 mkdirSync(join(source,'test'));
 write('style.css','baseline');write('test/style.css','baseline');
 const baselineSha=commit('baseline');
 write('test/style.css','staging change');write('test/design.drawio','diagram source');
 const nextSha=commit('candidate');
 const manifest={environment:'production',publicationState:'PUBLISHED',businessVersion:'SH-01.30.91 v',
  frontendSourceCommit:baselineSha,backendSourceCommit:'a'.repeat(40),assets:{'style.css':'b'.repeat(64)}};
 return {source,manifest,lock:{frontendSha:nextSha,backendSha:'c'.repeat(40)}};
}

test('source inventory reports exact differences from the published baseline without granting release authority',async t=>{
 const {source,manifest,lock}=fixture(t);
 let reads=0;
 const report=await inspectProductionSources({source,lock,readSite:async()=>{reads++;return manifest;}});
 assert.equal(reads,2);
 assert.equal(report.status,'SOURCE_INVENTORY_ONLY');
 assert.equal(report.productionAuthorized,false);
 assert.equal(report.baseline.manifestSha256,manifestIdentity(manifest));
 assert.deepEqual(report.candidate,lock);
 assert.deepEqual(report.findings.map(({reason})=>reason).sort(),[
  'UNCLASSIFIED_PUBLIC_RESOURCE','UNREVIEWED_ENVIRONMENT_DIFFERENCE','UNREVIEWED_SOURCE_DELTA',
 ]);
 const pair=report.findings.find(row=>row.reason==='UNREVIEWED_ENVIRONMENT_DIFFERENCE');
 assert.equal(pair.oldRoot,pair.oldStage);
 assert.equal(pair.root,pair.oldRoot);
 assert.notEqual(pair.stage,pair.oldStage);
 assert.deepEqual(report.promotion.failures,[{path:'test/style.css',root:'style.css',reason:'STALE_PRODUCTION_RUNTIME'}]);
});

test('source inventory rejects a moving baseline or a retired release pair',async t=>{
 const {source,manifest,lock}=fixture(t);
 const observations=[manifest,{...manifest,assets:{'style.css':'d'.repeat(64)}}];
 await assert.rejects(inspectProductionSources({source,lock,readSite:async()=>observations.shift()}),/LIVE_BASELINE_CHANGED_DURING_SOURCE_REVIEW/);
 await assert.rejects(inspectProductionSources({source,lock:{...lock,frontendSha:'7216364ccf34c9e79f6e1d0ad4cb02bcd52d08eb'},
  readSite:async()=>assert.fail('the retired pair must be rejected before remote reads')}),/RETIRED_PROMOTION_CANDIDATE/);
});
