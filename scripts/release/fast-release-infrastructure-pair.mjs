// The approved infrastructure task is a paired PR, not the current business
// release-lock. Only merged, Owner-authored changes in the canonical repos
// are eligible for the protected main-only infrastructure integration.
import {execFileSync} from 'node:child_process';
import {appendFileSync} from 'node:fs';
const web='hakaru4i-afk/freight-quotes-web',backend='hakaru4i-afk/freight-quotes';
const branch='refactor/qa-unified-testing-20261205',sha=/^[a-f0-9]{40}$/;
export function validateInfrastructurePr(pr,repo,number){
 if(pr?.number!==number||pr.state!=='closed'||pr.merged!==true||pr.draft!==false||
  pr.user?.login!=='hakaru4i-afk'||pr.base?.ref!=='main'||pr.base?.repo?.full_name!==repo||
  pr.head?.ref!==branch||pr.head?.repo?.full_name!==repo||
  !sha.test(pr.head?.sha||'')||!sha.test(pr.merge_commit_sha||''))
   throw Error('FAST_RELEASE_REVIEWED_PR_REQUIRED:'+repo+'#'+number);
 return {source:pr.head.sha,merge:pr.merge_commit_sha};
}
const api=(path,token)=>{
 if(!token)throw Error('FAST_RELEASE_EXISTING_READ_CREDENTIAL_REQUIRED');
 return JSON.parse(execFileSync('gh',['api',path],{encoding:'utf8',env:{...process.env,GH_TOKEN:token},stdio:['ignore','pipe','ignore'],timeout:30000}));
};
function ancestry(repo,source,merge,token){
 const compare=api('repos/'+repo+'/compare/'+source+'...'+merge,token);
 if(!['ahead','identical'].includes(compare.status)||compare.merge_base_commit?.sha!==source)throw Error('FAST_RELEASE_MERGED_HEAD_NOT_ANCESTOR:'+repo);
 const main=api('repos/'+repo+'/commits/main',token).sha;
 if(!sha.test(main||''))throw Error('FAST_RELEASE_MAIN_UNAVAILABLE');
 const current=api('repos/'+repo+'/compare/'+merge+'...'+main,token);
 if(!['ahead','identical'].includes(current.status)||current.merge_base_commit?.sha!==merge)throw Error('FAST_RELEASE_MERGE_NOT_ON_MAIN:'+repo);
}
const e=process.env;
if(process.argv[1]===import.meta.filename){
 if(e.GITHUB_ACTIONS!=='true'||e.GITHUB_REPOSITORY!==web||e.GITHUB_REF!=='refs/heads/main'||e.GITHUB_WORKFLOW_REF!==web+'/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main'||e.GITHUB_EVENT_NAME!=='workflow_dispatch'||e.GITHUB_ACTOR!=='hakaru4i-afk'||e.GITHUB_TRIGGERING_ACTOR!=='hakaru4i-afk')throw Error('FAST_RELEASE_PROTECTED_OWNER_REQUIRED');
 const f=validateInfrastructurePr(api('repos/'+web+'/pulls/421',e.GH_TOKEN),web,421);
 const b=validateInfrastructurePr(api('repos/'+backend+'/pulls/217',e.BACKEND_QA_READ_TOKEN),backend,217);
 ancestry(web,f.source,f.merge,e.GH_TOKEN);
 ancestry(backend,b.source,b.merge,e.BACKEND_QA_READ_TOKEN);
 execFileSync('git',['merge-base','--is-ancestor',f.merge,e.GITHUB_SHA],{stdio:'ignore'});
 appendFileSync(e.GITHUB_OUTPUT,'frontend='+f.source+'\nbackend='+b.source+'\n');
 console.log('FAST_RELEASE_INFRASTRUCTURE_PAIR',JSON.stringify({frontendSha:f.source,backendSha:b.source,releaseAuthorized:false}));
}
