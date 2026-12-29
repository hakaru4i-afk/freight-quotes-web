import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {auditFullSource} from './a04-inventory.mjs';
import {manifestIdentity} from './a04-release-contract.mjs';
import {readCurrentSite,readLock,validateLock} from './locked-release.mjs';
import {auditPromotion,auditRootOnlyChanges,rejectRetiredPromotion,tree} from './production-promotion-audit.mjs';

export async function inspectProductionSources({source,lock,readSite=readCurrentSite}){
 const candidate=validateLock(lock);
 rejectRetiredPromotion(candidate);
 const live=await readSite();
 const baselinePair=validateLock({frontendSha:live.frontendSourceCommit,backendSha:live.backendSourceCommit});
 const baseline={...baselinePair,manifestSha256:manifestIdentity(live)};
 const before=tree(source,baseline.frontendSha),after=tree(source,candidate.frontendSha);
 const inventory=auditFullSource(before,after,{});
 const readBlob=id=>execFileSync('git',['-C',source,'cat-file','blob',id],{maxBuffer:32*1024*1024});
 const promotion=auditPromotion(before,after,{readBlob});
 const findings=inventory.failures.map(({path,reason})=>{
  if(reason==='UNREVIEWED_ENVIRONMENT_DIFFERENCE'){
   return {path,reason,root:after.get(path)??null,stage:after.get(`test/${path}`)??null,
    oldRoot:before.get(path)??null,oldStage:before.get(`test/${path}`)??null};
  }
  return {path,reason,before:before.get(path)??null,after:after.get(path)??null};
 });
 assert.equal(manifestIdentity(await readSite()),baseline.manifestSha256,'LIVE_BASELINE_CHANGED_DURING_SOURCE_REVIEW');
 return {status:'SOURCE_INVENTORY_ONLY',productionAuthorized:false,liveVersion:live.businessVersion,
  baseline,candidate,checked:inventory.checked,findings,
  promotion,rootOnly:auditRootOnlyChanges(before,after)};
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 const args=process.argv.slice(2);
 assert.ok(args.length===0||args.length===2,'USAGE: production-review-inventory.mjs [frontend-sha backend-sha]');
 const lock=args.length?{frontendSha:args[0],backendSha:args[1]}:readLock();
 console.log(JSON.stringify(await inspectProductionSources({source:'.',lock}),null,2));
}
