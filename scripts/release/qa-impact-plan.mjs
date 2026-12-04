import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {planChecks} from './qa-dependency-planner.mjs';

// Planning only: never a substitute for the protected release gate.
export const ROLES=['owner','logistic','carrier','supplier','designer','content','purchasing','certification'];
const graph={
 'ved-chat': ['chat-access','notifications','audit','shipment-read'],
 'chat-access': ['tenant-isolation'],
 'notifications': ['audit'],
 'shipment-read': ['tenant-isolation'],
 'geo': ['tracking','shipment-read','audit'],
 'tracking': ['tenant-isolation','notifications'],
 'reports': ['report-export','tenant-isolation','audit'],
 'report-export': ['tenant-isolation'],
 'carrier-import': ['offer-validation','tenant-isolation','audit'],
 'offer-validation': ['selection','notifications'],
 'selection': ['shipment-read','tenant-isolation'],
 'documents': ['document-access','shipment-read','audit'],
 'document-access': ['tenant-isolation','notifications'],
 'tenant-isolation': [],audit: []
};
const roles={
 'ved-chat':['logistic','owner','carrier'], 'chat-access':['logistic','owner','carrier'],
 notifications:['logistic','owner','carrier'],audit:['owner'], 'shipment-read':['logistic','owner','carrier'],
 geo:['owner','logistic','carrier'],tracking:['owner','logistic','carrier'],
 reports:ROLES,'report-export':ROLES,'carrier-import':['carrier'],'offer-validation':['carrier','owner'],
 selection:['owner','carrier','logistic'],documents:['owner','logistic','carrier','supplier'],
 'document-access':['owner','logistic','carrier','supplier'],'tenant-isolation':ROLES
};
// Reviewed exact module paths only. Shared/monolithic code, new files, tests
// without a mapped source, configuration, migration, auth or CI default to FULL.
const modules={
 frontend:{
 'lw-ved-shared-chat-20261109.js':'ved-chat',
 'test/lw-ved-shared-chat-20261109.js':'ved-chat',
 'carrier-csv-wps-hotfix.js':'carrier-import',
 'test/carrier-csv-wps-hotfix.js':'carrier-import',
 'issue28-document-navigation-20261107.js':'documents',
 'test/issue28-document-navigation-20261107.js':'documents'
 },
 backend:{
 'src/transport-application/geocoding.mjs':'geo',
 'src/transport-application/shipment-geocoding.mjs':'geo',
 'src/transport-application/shipment-geopoints.mjs':'geo',
 'src/transport-application/shipment-list-read.mjs':'shipment-read'
 }
};
const sha=/^[a-f0-9]{40}$/;
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const validPair=p=>p&&['frontend','backend'].every(k=>typeof p[k]==='string'&&sha.test(p[k]));
const sorted=s=>[...s].sort();
export function parseRaw(raw){
 if(raw==='')return [];
 if(typeof raw!=='string'||!raw.endsWith('\0'))throw Error('INVALID_RAW_DIFF');
 const parts=raw.slice(0,-1).split('\0');
 if(parts.length%2)throw Error('INVALID_RAW_DIFF');
 const result=[];
 for(let i=0;i<parts.length;i+=2){
  const m=/^:(\d{6}) (\d{6}) [0-9a-f]+ [0-9a-f]+ ([AMD])$/.exec(parts[i]);
  if(!m||!parts[i+1]||/[\r\n]/.test(parts[i+1]))throw Error('INVALID_RAW_DIFF');
  result.push({path:parts[i+1],status:m[3],oldMode:m[1],newMode:m[2]});
 }
 return result;
}
export function planImpact({base,head,frontend,backend,weekly=false,forceFull=false}){
 if(!validPair(base)||!validPair(head))throw Error('INVALID_EXACT_PAIR');
 const reasons=[],seeds=new Set(),paths=[];
 if(weekly)reasons.push('weekly-full');
 if(forceFull)reasons.push('explicit-full');
 for(const repo of ['frontend','backend']){
  const rows=repo==='frontend'?frontend:backend;
  if(!Array.isArray(rows)||(base[repo]!==head[repo]&&rows.length===0)||(base[repo]===head[repo]&&rows.length>0))throw Error('DIFF_PAIR_MISMATCH:'+repo);
  for(const entry of rows){
   const {path,status,oldMode,newMode}=entry;
   paths.push(repo+':'+path);
   if(status!=='M'||oldMode!=='100644'||newMode!=='100644'){reasons.push('unreviewed-change:'+repo+':'+path);continue;}
   if(/(^|\/)(owner[-_]|owner\/)/i.test(path)){reasons.push('owner-direct:'+repo+':'+path);continue;}
   if(repo==='frontend'&&/^(README\.md|docs\/[^\n]+\.md)$/.test(path))continue;
   // Global stylesheet is not a proven local UI change.
   const node=Object.hasOwn(modules[repo],path)?modules[repo][path]:null;
   if(!node){reasons.push('unmapped:'+repo+':'+path);continue;}
   seeds.add(node);
  }
 }
 const nodes=new Set(seeds);
 const queue=[...nodes];
 while(queue.length){const n=queue.shift();for(const d of graph[n]||[])if(!nodes.has(d)){nodes.add(d);queue.push(d);}}
 const mode=reasons.length?'FULL':seeds.size?'TARGETED':'QUICK';
 const impacted=new Set(mode==='FULL'?ROLES:[]);
 for(const node of nodes)for(const role of roles[node]||[])impacted.add(role);
 const required=new Set(['smoke:all-roles','source-integrity']);
 if(mode==='FULL')required.add('full:37');
 if(mode==='TARGETED')for(const node of nodes)required.add('scenario:'+node);
 const plan={version:1,base,head,mode,paths:paths.sort(),reasons:reasons.sort(),components:sorted(nodes),roles:sorted(impacted),required:sorted(required)};
 return {...plan,id:digest(plan)};
}
function readDiff(dir,base,head){
 const git=args=>execFileSync('git',args,{cwd:dir,encoding:'utf8',maxBuffer:32*1024*1024});
 git(['merge-base','--is-ancestor',base,head]);
 return parseRaw(git(['diff','--raw','-z','--no-renames','--no-ext-diff','--ignore-submodules=none',base,head,'--']));
}
// This validates planning receipts only; deployment/evidence trust remains with
// the protected release system. A missing, stale or skipped receipt never passes.
export function checkImpactReceipts(plan,receipts,runtime){
 if(!plan||!Array.isArray(plan.required)||!Array.isArray(receipts)||typeof runtime!=='string'||!runtime)return 'BLOCKED';
 const {id,...body}=plan;
 if(id!==digest(body))return 'BLOCKED';
 for(const key of plan.required){
  const found=receipts.filter(r=>r?.scenario===key&&r.planId===id&&r.runtime===runtime&&r.frontendSha===plan.head.frontend&&r.backendSha===plan.head.backend);
  if(found.length!==1||found[0].result!=='PASS')return 'BLOCKED';
 }
 return 'PLAN_RECEIPTS_PASS_NOT_RELEASE_APPROVAL';
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [fd,bd,fb,fh,bb,bh,flag,...extra]=process.argv.slice(2);
 if(extra.length||!fd||!bd||![fb,fh,bb,bh].every(x=>sha.test(x||''))||(flag&& !['--weekly','--full'].includes(flag)))throw Error('INVALID_ARGUMENTS');
 console.log(JSON.stringify(planImpact({base:{frontend:fb,backend:bb},head:{frontend:fh,backend:bh},frontend:readDiff(fd,fb,fh),backend:readDiff(bd,bb,bh),weekly:flag==='--weekly',forceFull:flag==='--full'}),null,2));
}


// Actual protected QA group names (isolated-qa-oidc-browser.yml).
// A new run has fresh fixtures: replay the necessary producers rather than
// assuming an old runner's scratch files or mutable business state survived.
// This is a planning result, never a receipt or approval to release.
export const qaGroupDependencies=Object.freeze({
 CARRIER_PREFLIGHT:[], CABINET_READ:[], NOV14:[], API_PERFORMANCE:['NOV14'],
 REQUEST_CREATE:['CARRIER_PREFLIGHT'], BID_CSV:['REQUEST_CREATE'], BID_XLSX:['REQUEST_CREATE'],
 SELECTION:['BID_CSV','BID_XLSX'], CARRIER_ACCEPT:['SELECTION'], CARRIER_TRACK:['CARRIER_ACCEPT'],
 VED_WORK:['CARRIER_TRACK'], LOGISTIC_DOCUMENT:['VED_WORK'], VED_VERIFY:['LOGISTIC_DOCUMENT'],
 LOGISTIC_SECURITY:['VED_VERIFY'], SECURITY:['CARRIER_PREFLIGHT'], OWNER_ALIGNMENT:[],
 PRIVATE_DENIALS:['OWNER_ALIGNMENT'], CABINET_MATRIX:[], MAP50:['CARRIER_PREFLIGHT'], BUSINESS_API:['CARRIER_PREFLIGHT'],
 MODE_MATRIX:['BUSINESS_API'], PREVIOUS_UI_COMPATIBILITY:[], TENDER_PDF:['BUSINESS_API'],
 SITE_AUDIT:['REQUEST_CREATE','BID_CSV','BID_XLSX','SELECTION','CARRIER_ACCEPT','CARRIER_TRACK','VED_WORK','LOGISTIC_DOCUMENT','VED_VERIFY','LOGISTIC_SECURITY','SECURITY','MAP50','BUSINESS_API','MODE_MATRIX','TENDER_PDF']
});
// Execution prerequisites and evidence joins are different. Re-running a
// successful setup check must not invalidate previously verified consumers.
// SECURITY constructs its own synthetic fixtures and SITE_AUDIT consumes
// business-api and browser receipts, not security-gate-real.json.
export const qaReceiptDependencies=Object.freeze(Object.fromEntries(
 Object.entries(qaGroupDependencies).map(([name,deps])=>[name,Object.freeze(deps.filter(d=>d!=='CARRIER_PREFLIGHT'&&!(name==='SITE_AUDIT'&&d==='SECURITY')))])));
export function planGroupRetry(outcomes,{sameRuntime=false,samePair=false,sameHarness=false,validationProbe=false,invalidatedGroups=[]}={}){
 const names=Object.keys(qaGroupDependencies),valid=new Set(['success','failure','skipped','blocked','invalidated','missing','cancelled']);
 const full=reason=>({mode:'FULL',retry:names,carry:[],reason,releaseAuthorized:false});
 if(!sameRuntime||!samePair||!sameHarness)return full('identity-changed-or-unverified');
 if(!outcomes||Object.keys(outcomes).length!==names.length||names.some(n=>!valid.has(outcomes[n])))return full('outcomes-incomplete-or-unknown');
 if(!Array.isArray(invalidatedGroups)||invalidatedGroups.some(n=>!names.includes(n))||new Set(invalidatedGroups).size!==invalidatedGroups.length)return full('invalid-impact-groups');
 const failed=names.filter(n=>outcomes[n]!=='success'),retry=new Set([...failed,...invalidatedGroups]);
 // Explicitly selecting an already successful full run is a live acceptance
 // probe, not a fabricated failure. Recheck just one independent read-only group.
 if(!retry.size&&validationProbe)retry.add('PREVIOUS_UI_COMPATIBILITY');
 // A genuinely failed or changed setup invalidates all its consumers.
 // A setup replay required solely to prepare a new run does not do so.
 if(retry.has('CARRIER_PREFLIGHT')){
  for(const n of names)if(qaGroupDependencies[n].includes('CARRIER_PREFLIGHT'))retry.add(n);
 }
 // Preserve joins of business IDs / same-run audit evidence in both directions.
 let previous=-1;
 while(previous!==retry.size){
  previous=retry.size;
  for(const n of names)if(qaReceiptDependencies[n].some(d=>retry.has(d)))retry.add(n);
  for(const n of [...retry])for(const d of qaReceiptDependencies[n])retry.add(d);
 }
 // Recreate eligibility independently, without pulling unrelated chains into
 // the new execution. Any unsuccessful replay still blocks acceptance.
 if([...retry].some(n=>qaGroupDependencies[n].includes('CARRIER_PREFLIGHT')))retry.add('CARRIER_PREFLIGHT');
 return {mode:retry.size===names.length?'FULL':retry.size?'TARGETED':'NONE',retry:names.filter(n=>retry.has(n)),carry:names.filter(n=>!retry.has(n)),reason:retry.size?(failed.length||invalidatedGroups.length?'failed-or-invalidated-with-fixture-closure':'explicit-read-only-validation-probe'):'all-passed',releaseAuthorized:false};
}

// v1.9 migration: use the existing protected QA graph as the single source.
// The current E2E harness shares a staging deployment, sessions and scratch
// state. Until isolation is established, schedule its groups conservatively.
// An explicitly supplied resource inventory is planning input only; it is
// NOT a runtime isolation proof or release evidence.
export function planLiveQaGroups({resourcesByGroup,maxParallel=4}={}){
 const names=Object.keys(qaGroupDependencies);
 if(resourcesByGroup!==undefined){
  if(!resourcesByGroup||typeof resourcesByGroup!=='object'||Array.isArray(resourcesByGroup)||
     Object.keys(resourcesByGroup).sort().join(',')!==names.slice().sort().join(','))throw Error('QA_GROUP_RESOURCE_COVERAGE_MISMATCH');
 }
 const checks=names.map(id=>({id,needs:qaGroupDependencies[id],
  resources:resourcesByGroup===undefined?['shared-live-qa-state']:resourcesByGroup[id]}));
 const schedule=planChecks(checks,{maxParallel});
 return {version:1,mode:resourcesByGroup===undefined?'TRANSITION_SHARED_STATE':'PROPOSED_ISOLATED_PLAN',
  total:names.length,checks,schedule,releaseAuthorized:false,executionAuthorized:false};
}

// Determine scope automatically from the currently served production receipt
// and the exact immutable candidate pair. Missing history never reduces QA.
export function planProtectedScope({manifest,lock,frontendDir,backendDir,weekly=false,read=readDiff}){
 const head={frontend:lock?.frontendSha,backend:lock?.backendSha};
 if(!validPair(head))throw Error('INVALID_EXACT_PAIR');
 const base={frontend:manifest?.frontendSourceCommit,backend:manifest?.backendSourceCommit};
 const full=(reason)=>({version:1,base:validPair(base)?base:null,head,mode:'FULL',reasons:[reason],roles:[...ROLES].sort(),required:['full:37','smoke:all-roles','source-integrity'],effectiveMode:'FULL',releaseAuthorized:false});
 if(manifest?.environment!=='production'||manifest?.publicationState!=='PUBLISHED'||!validPair(base))return full('unverified-production-baseline');
 try{
  const scope=planImpact({base,head,frontend:read(frontendDir,base.frontend,head.frontend),backend:read(backendDir,base.backend,head.backend),weekly});
  // During migration, even an exact targeted recommendation never reduces
  // the existing protected 37-scenario acceptance requirement.
  return {...scope,effectiveMode:'FULL',releaseAuthorized:false};
 }catch{return full('unverified-exact-diff');}
}
