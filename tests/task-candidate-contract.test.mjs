import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveTaskCandidate} from '../scripts/release/task-candidate-contract.mjs';
const repos=["hakaru4i-afk/freight-quotes-web","hakaru4i-afk/freight-quotes"];
async function runContractTests(){
 const sha=n=>n.repeat(40);
 const leaf=(n,mode="100644")=>({sha:sha(n),mode});
 const a={pr:429,baseSha:sha("a"),headSha:sha("b"),baseTree:sha("c"),headTree:sha("d")},b={pr:null,baseSha:sha("e"),headSha:sha("e"),baseTree:sha("f"),headTree:sha("f")};
 const approval={id:"A-04",revision:"owner-revision-1",repositories:{[repos[0]]:{candidate:a,changes:[{path:"app.js",before:leaf("1"),after:leaf("2")}]},[repos[1]]:{candidate:b,changes:[]}}};
 const request={id:approval.id,revision:approval.revision,repositories:{[repos[0]]:a,[repos[1]]:b}};
 const make=(ref,value)=>({sha:ref,truncated:false,tree:[{path:"app.js",type:"blob",...leaf(value)}]});
 const data={
  [repos[0]]:{"pulls/429":{number:429,state:"open",merged:false,base:{ref:"main",repo:{full_name:repos[0]},sha:a.baseSha},head:{repo:{full_name:repos[0]},sha:a.headSha}},["compare/"+a.baseSha+"..."+a.headSha]:{status:"ahead",merge_base_commit:{sha:a.baseSha}},["git/commits/"+a.baseSha]:{sha:a.baseSha,tree:{sha:a.baseTree}},["git/commits/"+a.headSha]:{sha:a.headSha,tree:{sha:a.headTree}},["git/trees/"+a.baseTree]:make(a.baseTree,"1"),["git/trees/"+a.headTree]:make(a.headTree,"2")},
  [repos[1]]:{["git/commits/"+b.baseSha]:{sha:b.baseSha,tree:{sha:b.baseTree}},["git/trees/"+b.baseTree]:make(b.baseTree,"3")}
 };
 const tests=[
 ["valid",()=>{},null],
 ["wrong ID",x=>x.request.id="FQ-R01","TASK_IDENTITY_MISMATCH"],
 ["wrong revision",x=>x.request.revision="other","TASK_IDENTITY_MISMATCH"],
 ["wrong head",x=>x.request.repositories[repos[0]].headSha=sha("9"),"TASK_CANDIDATE_MISMATCH"],
 ["wrong untouched backend",x=>x.request.repositories[repos[1]].headSha=sha("9"),"TASK_CANDIDATE_MISMATCH"],
 ["wrong PR",x=>x.request.repositories[repos[0]].pr=430,"TASK_CANDIDATE_MISMATCH"],
 ["PR moved",x=>x.data[repos[0]]["pulls/429"].head.sha=sha("9"),"TASK_PR_SOURCE_MISMATCH"],
 ["wrong repository",x=>x.data[repos[0]]["pulls/429"].head.repo.full_name="foreign/repo","TASK_PR_SOURCE_MISMATCH"],
 ["base moved",x=>x.data[repos[0]]["pulls/429"].base.sha=sha("9"),"TASK_PR_SOURCE_MISMATCH"],
 ["not ancestor",x=>x.data[repos[0]]["compare/"+a.baseSha+"..."+a.headSha].status="diverged","TASK_BASE_NOT_ANCESTOR"],
 ["wrong commit tree",x=>x.data[repos[0]]["git/commits/"+a.headSha].tree.sha=sha("9"),"TASK_COMMIT_TREE_MISMATCH"],
 ["truncated tree",x=>x.data[repos[0]]["git/trees/"+a.headTree].truncated=true,"TASK_TREE_INCOMPLETE"],
 ["unapproved file",x=>x.data[repos[0]]["git/trees/"+a.headTree].tree.push({path:"fq-r01.js",type:"blob",...leaf("8")}),"TASK_UNAPPROVED_DIFF"],
 ["wrong blob same path",x=>x.data[repos[0]]["git/trees/"+a.headTree].tree[0].sha=sha("8"),"TASK_UNAPPROVED_DIFF"],
 ["wrong mode",x=>x.data[repos[0]]["git/trees/"+a.headTree].tree[0].mode="100755","TASK_UNAPPROVED_DIFF"],
 ["unapproved removal",x=>x.data[repos[0]]["git/trees/"+a.headTree].tree=[],"TASK_UNAPPROVED_DIFF"],
 ["duplicate tree path",x=>x.data[repos[0]]["git/trees/"+a.headTree].tree.push({path:"app.js",type:"blob",...leaf("8")}),"TASK_TREE_INVALID_ENTRY"],
 ["gitlink",x=>x.data[repos[0]]["git/trees/"+a.headTree].tree.push({path:"submodule",type:"commit",mode:"160000",sha:sha("8")}),"TASK_TREE_UNSUPPORTED_MODE"],
 ["invalid nested path",x=>x.data[repos[0]]["git/trees/"+a.headTree].tree.push({path:"absent/file",type:"blob",...leaf("8")}),"TASK_TREE_INVALID_PARENT"],
 ["duplicated approval",x=>x.approval.repositories[repos[0]].changes.push(x.approval.repositories[repos[0]].changes[0]),"TASK_APPROVED_DIFF_DUPLICATE"],
 ["missing approval",x=>x.approval=null,"TASK_APPROVAL_INVALID"],
 ["closed PR",x=>x.data[repos[0]]["pulls/429"].state="closed","TASK_PR_SOURCE_MISMATCH"]
 ];
 const results=[];
 for(const [name,mutate,error] of tests){
  const x={approval:JSON.parse(JSON.stringify(approval)),request:JSON.parse(JSON.stringify(request)),data:JSON.parse(JSON.stringify(data))};mutate(x);
  let actual=null,result;try{result=await resolveTaskCandidate({approved:x.approval,requested:x.request,read:async(repo,kind,ref)=>x.data[repo]?.[kind+"/"+ref]});}catch(e){actual=e.message;}
  if(actual!==error||error===null&&(!result?.scopeVerified||result.qaAccepted!==false||result.mergeAuthorized!==false||result.releaseAuthorized!==false||result.frontendSha!==a.headSha||result.backendSha!==b.headSha))throw Error("TEST_FAILED:"+name+":"+actual);
  results.push(name);
 }
 return results;
}
test('individual scope contract rejects cross-task candidates, unapproved content and incomplete GitHub trees',async()=>{assert.equal((await runContractTests()).length,22);});
