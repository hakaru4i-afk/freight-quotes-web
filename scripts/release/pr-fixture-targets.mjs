// PR-only selection of affected immutable browser fixtures. This never selects a release,
// requests credentials, changes the staging lock, or authorizes a protected workflow.
import {execFileSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const sha40=/^[a-f0-9]{40}$/,sha64=/^[a-f0-9]{64}$/;
const check=(ok,code)=>{if(!ok)throw Error(code);};
function pair(lock){
 check(lock&&Object.keys(lock).sort().join(',')==='backendSha,frontendSha'&&sha40.test(lock.frontendSha)&&sha40.test(lock.backendSha),'INVALID_PR_FIXTURE_PAIR');
 return lock;
}
function proof(profile){
 if(profile==null)return null;
 check(Object.keys(profile).sort().join(',')==='files,revision'&&sha40.test(profile.revision)&&profile.files&&typeof profile.files==='object'&&!Array.isArray(profile.files),'INVALID_PR_FIXTURE_PROFILE');
 const names=Object.keys(profile.files).sort();
 check(names.length>0&&names.every(name=>/^tests\/[A-Za-z0-9._-]+\.test\.mjs$/.test(name)&&sha40.test(profile.files[name])),'INVALID_PR_FIXTURE_PROFILE_FILES');
 return JSON.stringify({revision:profile.revision,files:Object.fromEntries(names.map(name=>[name,profile.files[name]]))});
}
export function selectFixtureTargets({canonical,isolated,isolatedUnchanged,current,previous,isAncestor}){
 check(isolatedUnchanged===true,'PR_ISOLATED_FIXTURE_LOCK_CHANGED');
 const frontend=pair(canonical).frontendSha;
 const targets=[];
 const canonicalRepair=proof(current(frontend,'complete-regression'));
 if(canonicalRepair){
  check(isAncestor(frontend,'HEAD'),'CANONICAL_PR_FIXTURE_NOT_ANCESTOR');
  targets.push(frontend);
 }
 if(isolated!=null){
  const {taskIdentity,dispatchDigest,...lock}=isolated;
  check(typeof taskIdentity==='string'&&/^GH-FE-[1-9][0-9]*$/.test(taskIdentity)&&typeof dispatchDigest==='string'&&sha64.test(dispatchDigest),'INVALID_PR_ISOLATED_IDENTITY');
  const exact=pair(lock).frontendSha;
  const candidateRepair=proof(current(exact,'complete-regression'));
  if(candidateRepair&&candidateRepair!==proof(previous(exact,'complete-regression'))){
   // A newly changed fixture profile may only use the exact pre-existing isolated lock.
   // Do not allow this PR to choose another candidate, even if it is an ancestor.
   check(isAncestor(exact,'BASE')&&isAncestor(exact,'HEAD'),'ISOLATED_PR_FIXTURE_NOT_ANCESTOR');
   if(!targets.includes(exact))targets.push(exact);
  }
 }
 check(targets.length>0,'NO_APPLICABLE_PR_FIXTURE_PROFILE');
 return targets;
}
export async function prFixtureTargets(baseSha){
 check(typeof baseSha==='string'&&sha40.test(baseSha),'INVALID_PR_FIXTURE_BASE');
 const git=(...args)=>execFileSync('git',args,{encoding:'utf8'});
 const ancestor=(source,target)=>{try{git('merge-base','--is-ancestor',source,target);return true;}catch{return false;}};
 check(ancestor(baseSha,'HEAD'),'PR_FIXTURE_BASE_NOT_ANCESTOR');
 const {readLock}=await import('./locked-release.mjs');
 const {expectedFixtureRepair:current}=await import('./locked-browser-fixtures.mjs');
 const lockPath='release/isolated-candidate-lock.json';
 // Reject any PR modification of the fixed lock, independently of profile presence.
 // Compare exact tree entries (including absence/mode) and checkout content.
 const baseEntry=git('ls-tree',baseSha,'--',lockPath),headEntry=git('ls-tree','HEAD','--',lockPath);
 check(baseEntry===headEntry,'PR_ISOLATED_FIXTURE_LOCK_CHANGED');
 const isolatedBytes=existsSync(lockPath)?readFileSync(lockPath,'utf8'):null;
 if(headEntry==='')check(isolatedBytes===null,'PR_ISOLATED_FIXTURE_LOCK_CHANGED');
 else check(/^100644 blob [a-f0-9]{40}\t/.test(headEntry)&&isolatedBytes!==null&&git('show','HEAD:'+lockPath)===isolatedBytes,'PR_ISOLATED_FIXTURE_LOCK_CHANGED');
 const temp=mkdtempSync(join(tmpdir(),'fq-pr-fixture-base-'));
 try{
  const baseModule=join(temp,'locked-browser-fixtures.mjs');
  // The previous profile is sourced only from the actual PR base commit, not a caller path.
  writeFileSync(baseModule,git('show',baseSha+':scripts/release/locked-browser-fixtures.mjs'));
  const {expectedFixtureRepair:previous}=await import(pathToFileURL(baseModule).href);
  return selectFixtureTargets({canonical:readLock(),isolated:isolatedBytes===null?null:JSON.parse(isolatedBytes),isolatedUnchanged:true,current,previous,isAncestor:(source,target)=>ancestor(source,target==='BASE'?baseSha:'HEAD')});
 }finally{rmSync(temp,{recursive:true,force:true});}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 check(process.argv.length===3,'INVALID_PR_FIXTURE_ARGUMENTS');
 console.log((await prFixtureTargets(process.argv[2])).join('\n'));
}
