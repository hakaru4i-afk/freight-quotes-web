// P0: keep authorized carrier notifications visible if the optional dashboard projection is missing.
// Apply to the isolated candidate only; the protected release flow owns Production.
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const path='test/app.js';
const source=readFileSync(path,'utf8');
const start=source.indexOf('function issue124CarrierMatches(');
const end=source.indexOf('const issue124Stages',start);
assert.ok(start>=0&&end>start,'CARRIER_MATCH_HELPER_NOT_FOUND');
const old=source.slice(start,end);
const expectedOld='function issue124CarrierMatches(n,dashboard,key,bids=[]){\n if(dashboard?.version!==1)return key==="all"||issue47Stage(n,bids)===key;\n const item=dashboard.items.find(x=>x.id===n.id);\n return !!item&&(item.stage===key||item.filters.includes(key));\n}\n';
const replacement=`function issue124CarrierMatches(n,dashboard,key,bids=[]){
 // All already-authorized notifications remain visible even if optional dashboard metadata is incomplete.
 if(key==="all")return true;
 const item=dashboard?.version===1&&Array.isArray(dashboard.items)?dashboard.items.find(x=>x&&String(x.id)===String(n.id)):null;
 if(item&&typeof item.stage==="string"&&Array.isArray(item.filters))return item.stage===key||item.filters.includes(key);
 let stage=n.dashboard_stage||issue47Stage(n,bids);
 if(!n.dashboard_stage){
  if(n.lifecycle_state==="annulled")stage="archive";
  else if(n.round_result==="lost")stage="lost";
  else if(n.round_result==="declined"||n.decline_reason)stage="declined";
  else if(stage==="new"&&n.read_at)stage="viewed";
 }
 return stage===key||(key==="archive"&&["declined","lost","archive"].includes(stage))||(key==="requires_response"&&["new","viewed","preparing"].includes(stage));
}
`;
assert.ok(old===expectedOld||old===replacement,'SOURCE_CHANGED_REVIEW_REQUIRED');
const candidate=source.slice(0,start)+replacement+source.slice(end);
const stageStart=candidate.indexOf('function issue47Stage(n,b)'),stageEnd=candidate.indexOf('function issue47StageLabel',stageStart);
assert.ok(stageStart>=0&&stageEnd>stageStart);
const match=vm.runInNewContext(candidate.slice(stageStart,stageEnd)+replacement+';issue124CarrierMatches');
const n={id:'42',is_current:1,workflow_status:'new'};
const cases=[
 [n,{version:1,items:[]},'all',true],
 [n,{version:1,items:null},'all',true],
 [{...n,read_at:'2026-12-04'},null,'viewed',true],
 [{...n,round_result:'lost'},null,'lost',true],
 [n,null,'requires_response',true],
 [n,{version:1,items:[{id:42,stage:'review',filters:['all']}]},'review',true],
 [{...n,round_result:'declined'},null,'archive',true],
 [n,{version:1,items:[{id:'42',stage:'review',filters:['all']}]},'new',false]
];
for(const [note,dashboard,key,expected] of cases)assert.equal(match(note,dashboard,key,[]),expected,key);
if(process.argv.includes('--apply'))writeFileSync(path,candidate);
else assert.equal(source,candidate,'PATCH_NOT_APPLIED');
console.log('P0_CARRIER_MATCH_REGRESSION_PASS',cases.length+'/'+cases.length);
