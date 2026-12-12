import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {captureRoot,live,stagingFiles} from './locked-pages-assets.mjs';
import {task25FunctionUrl} from './locked-qa-task25.mjs';
import {digest,qaFunction,qaProject,qaRun,requireCheck,sha40,sha64} from './locked-release.mjs';
import {stagingPairFile,stagingPairBytes} from './locked-qa-runtime.mjs';

const receiptPath='test/'+stagingPairFile;
const marker='production-release-manifest.json';

export function verifyBaselinePair(pair,snapshot){
 const {previous,health}=snapshot;
 requireCheck(pair?.schemaVersion===1&&pair.environment==='staging'&&pair.productionAuthorized===false&&
  sha40.test(pair.frontendSha)&&pair.backendSha===health.backendSha&&pair.apiProject===qaProject&&
  pair.apiFunction===qaFunction&&pair.apiVersion===previous.version&&pair.apiBundleSha256===previous.ezbr_sha256&&
  pair.apiDeploymentId===[qaProject,previous.id,previous.version].join('_'),'QA_ROLLBACK_BASELINE_PAIR_DRIFT');
}

export function verifyRootFiles(files,root){
 requireCheck(digest(files.get(marker))===root.manifest&&files.size===Object.keys(root.files).length&&
  [...files].every(([name,bytes])=>digest(bytes)===root.files[name]),'QA_RECOVERY_PRODUCTION_ROOT_CHANGED');
}

async function verifyFiles(files,read){
 const rows=[...files];let position=0;
 await Promise.all(Array.from({length:6},async()=>{
  while(position<rows.length){
   const [name,hash]=rows[position++];
   requireCheck(digest(await read(name))===hash,'QA_RECOVERY_ASSET_MISMATCH:'+name);
  }
 }));
}

export async function captureQaPages(apiSnapshot,{read=live,collect=collectSource}={}){
 const raw=await read(receiptPath),pair=JSON.parse(raw);
 verifyBaselinePair(pair,apiSnapshot);
 const files=await collect(pair.frontendSha);
 requireCheck(!files.has(receiptPath)&&pair.assets&&Object.entries(pair.assets).every(([name,hash])=>
  sha64.test(hash)&&files.has('test/'+name)&&digest(files.get('test/'+name))===hash),'QA_ROLLBACK_BASELINE_ASSET_DRIFT');
 await verifyFiles(new Map([...files].map(([name,bytes])=>[name,digest(bytes)])),read);
 requireCheck((await read(receiptPath)).equals(raw),'QA_ROLLBACK_BASELINE_PAIR_CHANGED');
 const root=await captureRoot(read);
 return {pair,assets:Object.fromEntries([...files].map(([name,bytes])=>[name,digest(bytes)])),
  root:{manifest:digest(root.get(marker)),files:Object.fromEntries([...root].map(([name,bytes])=>[name,digest(bytes)]))}};
}

function git(args){
 return execFileSync('git',args,{stdio:['ignore','pipe','pipe']});
}

function collectSource(sha){
 requireCheck(sha40.test(sha),'QA_ROLLBACK_FRONTEND_SHA_REQUIRED');
 git(['merge-base','--is-ancestor',sha,process.env.GITHUB_SHA||'HEAD']);
 const temp=mkdtempSync(join(tmpdir(),'qa-pages-'));
 const path=join(temp,'source');
 try{
  git(['worktree','add','--detach',path,sha]);
  return stagingFiles(path);
 }finally{
  try{git(['worktree','remove','--force',path]);}finally{rmSync(temp,{recursive:true,force:true});}
 }
}

export function reboundPair(previous,restored){
 requireCheck(restored.id===previous.apiDeploymentId.split('_')[1]&&Number.isSafeInteger(restored.version)&&
  restored.version>=previous.apiVersion&&sha64.test(restored.ezbr_sha256),'QA_ROLLBACK_RESTORED_IDENTITY_INVALID');
 return {...previous,apiVersion:restored.version,apiDeploymentId:[qaProject,restored.id,restored.version].join('_'),
  apiBundleSha256:restored.ezbr_sha256};
}

export async function packageQaRecovery(snapshot,restored,out,{read=live,collect=collectSource}={}){
 const root=await captureRoot(read);
 verifyRootFiles(root,snapshot.root);
 const files=await collect(snapshot.pair.frontendSha);
 requireCheck(files.size===Object.keys(snapshot.assets).length&&[...files].every(([name,bytes])=>
  snapshot.assets[name]===digest(bytes)),'QA_ROLLBACK_SOURCE_BYTES_CHANGED');
 const pair=reboundPair(snapshot.pair,restored);
 mkdirSync(out);
 for(const [name,bytes] of [...root,...files,[receiptPath,stagingPairBytes(pair)],['.nojekyll',Buffer.alloc(0)]]){
  const dest=join(out,name);
  mkdirSync(dirname(dest),{recursive:true});
  writeFileSync(dest,bytes,{flag:'wx'});
 }
 return {pair,assets:snapshot.assets,root:snapshot.root};
}

export async function verifyQaRecoveredPages(proof,read=live,health=readQaHealth){
 const raw=stagingPairBytes(proof.pair);
 requireCheck((await read(receiptPath)).equals(raw),'QA_ROLLBACK_SERVED_PAIR_MISMATCH');
 await verifyFiles(new Map(Object.entries(proof.assets)),read);
 const h=await health();
 requireCheck(h?.ok===true&&h.projectRef===qaProject&&h.qaRun===qaRun&&h.environment==='staging'&&
  h.backendSha===proof.pair.backendSha&&h.deploymentId===proof.pair.apiDeploymentId,
  'QA_ROLLBACK_SERVED_API_MISMATCH');
 verifyRootFiles(await captureRoot(read),proof.root);
 requireCheck((await read(receiptPath)).equals(raw),'QA_ROLLBACK_SERVED_PAIR_CHANGED');
}

export async function assertRecoverablePages(snapshot,lock,read=live){
 const current=JSON.parse(await read(receiptPath));
 const matches=pair=>current.frontendSha===pair.frontendSha&&current.backendSha===pair.backendSha;
 requireCheck(current.environment==='staging'&&current.productionAuthorized===false&&
  current.apiProject===qaProject&&current.apiFunction===qaFunction&&
  (matches(snapshot.pair)||matches(lock)),'QA_RECOVERY_REFUSES_UNRELATED_PAGES');
}

async function readQaHealth(){
 const url=task25FunctionUrl(qaFunction);
 url.pathname+='/health';
 const response=await fetch(url,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
 requireCheck(response.ok,'QA_ROLLBACK_HEALTH_UNAVAILABLE');
 return response.json();
}
