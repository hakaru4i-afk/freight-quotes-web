// A-04: read-only, deterministic inventory audit. The caller must supply
// independently verified evidence, bound to the exact baseline and candidate.
// This module cannot authorize a release or create its own evidence.
const names=(...maps)=>[...new Set(maps.flatMap(m=>[...m.keys()]))].sort();
const get=(m,p)=>m.has(p)?m.get(p):null;
const hash=/^[a-f0-9]{64}$/;
const blob=/^100644:[a-f0-9]{40}$/;
const validPath=p=>typeof p==='string'&&p.split('/').every(x=>x&&x!=='.'&&x!=='..'&&/^[A-Za-z0-9_.-]+$/.test(x))&&(!p.split('/').some(x=>x.startsWith('.'))||p==='.nojekyll');
export const isPublishedSource=p=>validPath(p)&&(p==='.nojekyll'||(/\.(?:js|mjs|css|html|json|svg|webp|png|jpe?g|gif|ico|wasm|gz|woff2?|ttf|otf|txt)$/i.test(p)&&!/(?:^|\/)(?:node_modules|reports|scripts|tests|docs|config|release|verified)(?:\/|$)|(?:^|[-_.])(?:secret|private-key|credential|session-token|password|database-url)(?:[-_.]|$)/i.test(p)&&(p.split('/').length===1||['test','global-view','processes','process-history'].includes(p.split('/')[0]))&&!['release-lock.json','production-release-manifest.json'].includes(p)));
// A file in a public namespace must not silently disappear because its extension
// is not currently supported by the packager. Only explicitly named engineering
// metadata is outside this review; all other unsupported paths need exact evidence.
const engineeringOnly=new Set(['AGENTS.md','README.md','test/global-view/ASSETS.md','test/processes/README.md','release-lock.json','production-release-manifest.json']);
const publicNamespace=p=>typeof p==='string'&&p.split('/').every(x=>x&&x!=='.'&&x!=='..'&&!x.startsWith('.'))&&!/(?:^|\/)(?:node_modules|reports|scripts|tests|docs|config|release|verified)(?:\/|$)|(?:^|[-_.])(?:secret|private-key|credential|session-token|password|database-url)(?:[-_.]|$)/i.test(p)&&(p.split('/').length===1||['test','global-view','processes','process-history'].includes(p.split('/')[0]));
export const isUnclassifiedSource=p=>publicNamespace(p)&&!isPublishedSource(p)&&!engineeringOnly.has(p);
export function sourceInventory(tree){return new Map([...tree].filter(([p])=>isPublishedSource(p)));}
export function auditFullSource(beforeTree,afterTree,contract){
 const before=sourceInventory(beforeTree),after=sourceInventory(afterTree),failures=[];
 const changes=contract?.changes??new Map(),pairs=contract?.pairs??new Map();
 const record=(path,reason)=>failures.push({path,reason});
 const excluded=contract?.excluded??new Map();
 for(const path of names(beforeTree,afterTree,excluded)){
  const rule=excluded.get(path);
  if(!isUnclassifiedSource(path)){if(rule)record(path,'INVALID_EXCLUDED_SOURCE_RULE');continue;}
  const old=get(beforeTree,path),next=get(afterTree,path);
  if(old===null&&next===null){if(rule)record(path,'STALE_EXCLUDED_SOURCE_RULE');continue;}
  if((old!==null&&!blob.test(old))||(next!==null&&!blob.test(next)))record(path,'UNSAFE_SOURCE_MODE_OR_IDENTITY');
  if(!rule||rule.before!==old||rule.after!==next||typeof rule.evidence!=='string'||!rule.evidence.trim())record(path,'UNCLASSIFIED_PUBLIC_RESOURCE');
 }
 for(const path of names(before,after,changes)){
  const old=get(before,path),next=get(after,path),rule=changes.get(path);
  if((old!==null&&!blob.test(old))||(next!==null&&!blob.test(next)))record(path,'UNSAFE_SOURCE_MODE_OR_IDENTITY');
  if(old!==next){if(!rule||rule.before!==old||rule.after!==next)record(path,'UNREVIEWED_SOURCE_DELTA');}
  else if(rule)record(path,'STALE_CHANGE_CONTRACT');
 }
 const logical=new Set([...after.keys()].map(p=>p.startsWith('test/')?p.slice(5):p));
 for(const p of pairs.keys())logical.add(p);
 for(const path of [...logical].sort()){
  const root=get(after,path),stage=get(after,'test/'+path),rule=pairs.get(path);
  if(root===stage){if(rule)record(path,'STALE_ENVIRONMENT_CONTRACT');continue;}
  if(!rule||rule.root!==root||rule.stage!==stage||typeof rule.evidence!=='string'||!rule.evidence.trim())record(path,'UNREVIEWED_ENVIRONMENT_DIFFERENCE');
 }
 return {status:failures.length?'BLOCKED':'PASS_INVENTORY_ONLY',checked: names(before,after).length,failures};
}
// expected must be independently attested, not generated from actual.
export function auditPackage(expected,actual){
 const failures=[];
 for(const path of names(expected,actual)){
  if(!validPath(path)||(!isPublishedSource(path)&&path!=='production-release-manifest.json'))failures.push({path,reason:'UNSAFE_PACKAGE_PATH'});
  if(!expected.has(path))failures.push({path,reason:'UNEXPECTED_PACKAGE_FILE'});
  else if(!actual.has(path))failures.push({path,reason:'MISSING_PACKAGE_FILE'});
  else if(!hash.test(expected.get(path))||!hash.test(actual.get(path))||expected.get(path)!==actual.get(path))failures.push({path,reason:'PACKAGE_IDENTITY_MISMATCH'});
 }
 return {status:failures.length?'BLOCKED':'PASS_INVENTORY_ONLY',checked:names(expected,actual).length,failures};
}
