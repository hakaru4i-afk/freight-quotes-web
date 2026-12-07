// Full real workflow; callable from protected CI or the existing local QA session.
import{spawn,spawnSync}from'node:child_process';import{readFileSync}from'node:fs';
import {verifyFullScaleIdentity,validateBrowserEndpoint} from './helpers/qa-full-scale-policy.mjs';
const reuse=process.env.QA_NOV14_REUSE_BROWSER==='true';
let sharedBrowser;let sharedLaunches=0;let phases=0;
if(reuse)verifyFullScaleIdentity();
async function openShared(){if(!sharedBrowser){const {chromium}=await import('playwright');sharedBrowser=await chromium.launchServer({host:'127.0.0.1',headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});validateBrowserEndpoint(sharedBrowser.wsEndpoint());sharedLaunches++;}return sharedBrowser.wsEndpoint();}
async function closeShared(){if(sharedBrowser){const current=sharedBrowser;sharedBrowser=undefined;await current.close();}}
async function child(args,env,timeout){if(!reuse)return spawnSync(process.execPath,args,{env,stdio:'inherit',timeout});return await new Promise(resolve=>{const p=spawn(process.execPath,args,{env,stdio:'inherit',timeout,killSignal:'SIGKILL'});p.once('error',error=>resolve({error}));p.once('close',(status,signal)=>resolve({status,signal}));});}
process.env.QA_MAP_ORDER||='QA-NOV14-'+Date.now();
const ordinary=process.env.QA_NOV14_ORDINARY==='true';
const evidence=process.env.QA_NOV14_EVIDENCE_DIR||(ordinary?'reports/nov14-ordinary':'reports/nov14-published');
async function run(actors,flag,value='true'){
 const env={...process.env,QA_MAP50:'true',QA_NOV14_RAIL:'true',QA_BROWSER_EVIDENCE_DIR:evidence,QA_BROWSER_ACTORS:actors};
 for(const key of ['QA_BROWSER_CREATE','QA_BROWSER_BID','QA_BROWSER_SELECT','QA_BROWSER_ACCEPT','QA_MAP_GEOCODES','QA_NOV14_PHASE','QA_BROWSER_VED_WORK','QA_BROWSER_LOGISTIC_DOCUMENT','QA_BROWSER_VED_VERIFY','QA_OWNER_REGISTERS'])delete env[key];
 env[flag]=value;
 const MAX_RETRIES=3;
 let lastError;
 for(let attempt=1;attempt<=MAX_RETRIES;attempt++){
  if(reuse)env.QA_NOV14_BROWSER_ENDPOINT=await openShared();
  const r=await child(['tests/task12-isolated-browser.e2e.mjs'],env,600000);
  if(!r.error&&r.status===0){
   phases++;
   console.log(`[PASS] ${flag} ${value} ${actors} (attempt ${attempt})`);
   return;
  }
  if(reuse)await closeShared();
  lastError=r.error||Error('NOV14 phase failed: '+flag+' '+value+' '+actors+' (status '+r.status+', signal '+r.signal+')');
  console.warn(`[RETRY ${attempt}/${MAX_RETRIES}] ${lastError.message}`);
  if(attempt<MAX_RETRIES)await new Promise(resolve=>setTimeout(resolve,2000*attempt));
 }
 throw lastError;
}
const chainStart=performance.now();
try {
await run('owner','QA_BROWSER_CREATE');await run('carrierA,carrierB','QA_BROWSER_BID');await run('owner','QA_BROWSER_SELECT');
const winner=JSON.parse(readFileSync(evidence+'/browser-results-owner.json')).roles[0].selection.winnerActor;
if(!['carrierA','carrierB'].includes(winner))throw Error('Invalid winner');
await run(winner,'QA_BROWSER_ACCEPT');await run('owner','QA_MAP_GEOCODES');await run(winner,'QA_NOV14_PHASE','carrier');
await run('ved','QA_BROWSER_VED_WORK');await run('logistic','QA_BROWSER_LOGISTIC_DOCUMENT');await run('ved','QA_BROWSER_VED_VERIFY');
await run('owner','QA_NOV14_PHASE','start-review');await run('ved','QA_NOV14_PHASE','remarks');await run(winner,'QA_NOV14_PHASE','correct-documents');await run('ved','QA_NOV14_PHASE','approve');await run(winner,'QA_NOV14_PHASE','stages');await run(winner,'QA_NOV14_PHASE','final-cost');await run('owner','QA_NOV14_PHASE','approve-cost');await run(winner,'QA_NOV14_PHASE','revise-cost');await run('owner','QA_NOV14_PHASE','approve-cost-revision');if(!ordinary){await run('owner','QA_NOV14_PHASE','claim-open');await run(winner,'QA_NOV14_PHASE','claim-propose');await run('owner','QA_NOV14_PHASE','claim-approve');await run(winner,'QA_NOV14_PHASE','claim-fulfill');await run('owner','QA_NOV14_PHASE','claim-resolve');}await run('owner','QA_NOV14_PHASE','finish');
await run('owner','QA_OWNER_REGISTERS');
console.log(ordinary?'NOV14_REAL_ORDINARY_NO_CONTAINER_CHAIN_PASS':'NOV14_REAL_FULL_CHAIN_PASS');
if(reuse){await closeShared();console.log('NOV14_BROWSER_REUSE_METRICS',JSON.stringify({ordinary,phases,sharedLaunches,durationMs:Math.round(performance.now()-chainStart)}));}
if(!ordinary&&process.env.QA_NOV14_INCLUDE_ORDINARY==='true'){
 const r=await child(['tests/nov14-published-chain.e2e.mjs'],{...process.env,QA_NOV14_ORDINARY:'true',QA_MAP_ORDER:'QA-NOV14-ORDINARY-'+process.env.GITHUB_RUN_ID+(process.env.GITHUB_RUN_ATTEMPT?'-'+process.env.GITHUB_RUN_ATTEMPT:''),QA_NOV14_EVIDENCE_DIR:'reports/nov14-ordinary'},900000);
 if(r.error)throw r.error;if(r.status!==0)throw Error('Ordinary no-claim no-container lifecycle failed');
}

} finally {if(reuse)await closeShared();}
