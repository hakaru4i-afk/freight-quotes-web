// Individual task scope validation. No release-lock, credential, deployment or approval side effects.
const repos=["hakaru4i-afk/freight-quotes-web","hakaru4i-afk/freight-quotes"];
function requireTask(ok,code){if(!ok)throw Error(code);}

function isSha(value){return typeof value==="string"&&/^[0-9a-f]{40}$/.test(value)&&value!=="0".repeat(40);}

function keysAre(o,keys){return !!o&&typeof o==="object"&&!Array.isArray(o)&&Object.keys(o).sort().join(",")===[...keys].sort().join(",");}

function stable(value){if(Array.isArray(value))return "["+value.map(stable).join(",")+"]";if(value!==null&&typeof value==="object")return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+stable(value[k])).join(",")+"}";return JSON.stringify(value);}

function validPath(path){return typeof path==="string"&&path.length>0&& !/[\u0000-\u001f\u007f\\]/.test(path)&&path.split("/").every(p=>p&&p!=="."&&p!==".."&&p.toLowerCase()!==".git");}

function validLeaf(value){return keysAre(value,["mode","sha"])&&["100644","100755","120000"].includes(value.mode)&&isSha(value.sha);}

function validCandidateSide(side){return keysAre(side,["pr","baseSha","headSha","baseTree","headTree"])&&[side.baseSha,side.headSha,side.baseTree,side.headTree].every(isSha)&&(side.pr===null||Number.isSafeInteger(side.pr)&&side.pr>0);}

function checkedTree(tree,expectedSha){
 requireTask(tree?.sha===expectedSha&&tree.truncated===false&&Array.isArray(tree.tree),"TASK_TREE_INCOMPLETE");
 const all=new Map(),leaves=new Map();
 for(const row of tree.tree){
  requireTask(validPath(row.path)&&!all.has(row.path)&&isSha(row.sha),"TASK_TREE_INVALID_ENTRY");
  requireTask(row.type==="tree"&&row.mode==="040000"||row.type==="blob"&&["100644","100755","120000"].includes(row.mode),"TASK_TREE_UNSUPPORTED_MODE");
  all.set(row.path,row.type);
  if(row.type==="blob")leaves.set(row.path,{mode:row.mode,sha:row.sha});
 }
 for(const path of all.keys()){const parts=path.split("/");for(let i=1;i<parts.length;i++)requireTask(all.get(parts.slice(0,i).join("/"))==="tree","TASK_TREE_INVALID_PARENT");}
 return leaves;
}

function exactDiff(before,after){
 const paths=[...new Set([...before.keys(),...after.keys()])].sort();
 return paths.flatMap(path=>{const a=before.get(path)??null,b=after.get(path)??null;return stable(a)===stable(b)?[]:[{path,before:a,after:b}];});
}

async function resolveTaskCandidate({approved,requested,read}){
 // `approved` must come from an independently authenticated owner decision;
 // `read` must be a trusted canonical GitHub reader. Neither may be loaded
 // from the candidate PR. This module verifies scope, not owner authentication
 // or runtime QA; it MUST NOT be used as a standalone merge/release gate.
 requireTask(keysAre(approved,["id","revision","repositories"])&&typeof approved.id==="string"&&/^[A-Z][A-Z0-9-]{0,63}$/.test(approved.id)&&typeof approved.revision==="string"&&approved.revision.length>0&&keysAre(approved.repositories,repos),"TASK_APPROVAL_INVALID");
 requireTask(keysAre(requested,["id","revision","repositories"])&&requested.id===approved.id&&requested.revision===approved.revision&&keysAre(requested.repositories,repos)&&typeof read==="function","TASK_IDENTITY_MISMATCH");
 const pair={},changes={};
 for(const repository of repos){
  const approval=approved.repositories[repository],side=requested.repositories[repository];
  requireTask(keysAre(approval,["candidate","changes"])&&validCandidateSide(approval.candidate)&&validCandidateSide(side)&&stable(approval.candidate)===stable(side)&&Array.isArray(approval.changes),"TASK_CANDIDATE_MISMATCH");
  for(const row of approval.changes)requireTask(keysAre(row,["path","before","after"])&&validPath(row.path)&&(row.before===null||validLeaf(row.before))&&(row.after===null||validLeaf(row.after))&&stable(row.before)!==stable(row.after),"TASK_APPROVED_DIFF_INVALID");
  requireTask(new Set(approval.changes.map(x=>x.path)).size===approval.changes.length,"TASK_APPROVED_DIFF_DUPLICATE");
  if(side.pr===null)requireTask(side.baseSha===side.headSha&&side.baseTree===side.headTree&&approval.changes.length===0,"TASK_UNCHANGED_REPO_MISMATCH");
  else{
   requireTask(side.baseSha!==side.headSha&&approval.changes.length>0,"TASK_EMPTY_PR");
   const pr=await read(repository,"pulls",String(side.pr));
   requireTask(pr?.number===side.pr&&pr.state==="open"&&pr.merged===false&&pr.base?.ref==="main"&&pr.base?.repo?.full_name===repository&&pr.head?.repo?.full_name===repository&&pr.base?.sha===side.baseSha&&pr.head?.sha===side.headSha,"TASK_PR_SOURCE_MISMATCH");
   const compare=await read(repository,"compare",side.baseSha+"..."+side.headSha);
   requireTask(compare?.status==="ahead"&&compare.merge_base_commit?.sha===side.baseSha,"TASK_BASE_NOT_ANCESTOR");
  }
  const b=await read(repository,"git/commits",side.baseSha),h=side.baseSha===side.headSha?b:await read(repository,"git/commits",side.headSha);
  requireTask(b?.sha===side.baseSha&&h?.sha===side.headSha&&b.tree?.sha===side.baseTree&&h.tree?.sha===side.headTree,"TASK_COMMIT_TREE_MISMATCH");
  const bt=checkedTree(await read(repository,"git/trees",side.baseTree),side.baseTree);
  const ht=side.baseTree===side.headTree?bt:checkedTree(await read(repository,"git/trees",side.headTree),side.headTree);
  const diff=exactDiff(bt,ht);
  requireTask(stable(diff)===stable([...approval.changes].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0)),"TASK_UNAPPROVED_DIFF");
  pair[repository]=side.headSha;changes[repository]=diff;
 }
 requireTask(repos.some(r=>requested.repositories[r].pr!==null),"TASK_NO_CHANGED_REPOSITORY");
 return {kind:"individual-task-scope-v1",id:approved.id,revision:approved.revision,frontendSha:pair[repos[0]],backendSha:pair[repos[1]],changes,scopeVerified:true,qaAccepted:false,mergeAuthorized:false,releaseAuthorized:false};
}
export {resolveTaskCandidate,checkedTree,exactDiff};
