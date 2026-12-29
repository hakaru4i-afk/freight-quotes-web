import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {crc32} from 'node:zlib';
import test from 'node:test';
import {inspectOwner467Authority} from './owner-467-external-authorizer.mjs';

const repo='hakaru4i-afk/freight-quotes-web',api='https://api.github.com/repos/'+repo;
const head='a'.repeat(40),workflow='.github/workflows/owner-467-external-dispatch.yml';
const owner={id:349383214,login:'hakaru4i-afk'},repository={id:1437417858,full_name:repo};
const issueId=6864729242,issueUrl='https://github.com/'+repo+'/issues/467';
const dispatchKey='00000000-0000-4000-8000-000000000057',branch='owner-task/'+dispatchKey;
const now=Date.parse('2027-01-03T22:30:00Z'),time=delta=>new Date(now+delta).toISOString().replace('.000Z','Z');
const list=(key,values)=>({total_count:values.length,[key]:values});
function zip(proof,name){
  const data=Buffer.from(JSON.stringify(proof)),member=Buffer.from(name),checksum=crc32(data);
  const local=Buffer.alloc(30),directory=Buffer.alloc(46),end=Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50);local.writeUInt32LE(checksum,14);local.writeUInt32LE(data.length,18);
  local.writeUInt32LE(data.length,22);local.writeUInt16LE(member.length,26);
  directory.writeUInt32LE(0x02014b50);directory.writeUInt32LE(checksum,16);directory.writeUInt32LE(data.length,20);
  directory.writeUInt32LE(data.length,24);directory.writeUInt16LE(member.length,28);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);
  end.writeUInt32LE(directory.length+member.length,12);end.writeUInt32LE(local.length+member.length+data.length,16);
  return Buffer.concat([local,member,data,directory,member,end]);
}
function run(id,path,display_title,overrides={}){
  return {id,path,display_title,head_sha:head,head_branch:'main',event:'workflow_dispatch',run_attempt:1,actor:owner,
    triggering_actor:owner,repository,head_repository:repository,status:'completed',conclusion:'success',
    run_started_at:time(-10000),updated_at:time(-2500),...overrides};
}
const job=(id,run_id,name,steps=[],overrides={})=>({id,run_id,name,steps,head_sha:head,run_attempt:1,status:'completed',conclusion:'success',...overrides});
const step=name=>({name,status:'completed',conclusion:'success'});
const skip={status:'completed',conclusion:'skipped'};

function fixture(action,{envPatch={},inputPatch={},metaPatch={},proofPatch={},sourcePatch={},drift=false,badRedirect=false,wrongMember=false}={}){
  const reserve=action==='reserve',jobName=reserve?'authorize-reservation':'authorize-finalization';
  const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repo,GITHUB_REPOSITORY_ID:String(repository.id),
    GITHUB_WORKFLOW_REF:repo+'/'+workflow+'@refs/heads/main',GITHUB_SHA:head,GITHUB_JOB:jobName,GITHUB_RUN_ID:'45',
    GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:owner.login,
    GITHUB_ACTOR_ID:String(owner.id),GITHUB_TRIGGERING_ACTOR:owner.login,GITHUB_RUN_ATTEMPT:'1',RUNNER_ENVIRONMENT:'github-hosted',
    QA_BROKER_WINDOW:'',GITHUB_TOKEN:'synthetic-read-token',ACTIONS_ID_TOKEN_REQUEST_URL:'https://token.actions.githubusercontent.com/test/request',
    ACTIONS_ID_TOKEN_REQUEST_TOKEN:'synthetic-request-token',OWNER_467_CALLBACK_URL:'https://would-be-unsafe.invalid',...envPatch};
  const event={ref:'main',inputs:{action,source_run_id:'46',artifact_id:'61',confirmation:'VERIFY OWNER 467 AUTHORITY',...inputPatch}};
  const control=run(45,workflow,'Owner 467 external dispatch / '+action+' / 45',{workflow_id:999,status:'in_progress',conclusion:null});
  const source=reserve?run(46,'.github/workflows/owner-467-resume.yml','Protected existing Owner 467 branch restoration',sourcePatch)
    :run(46,'.github/workflows/owner-register-task-dispatch.yml','Owner task '+dispatchKey,{workflow_id:426365717,...sourcePatch});
  const member=reserve?'owner-467-branch-proof.json':'native-owner-handoff.json';
  const proof=reserve?{status:'OWNER_467_BRANCH_RECONCILED',runId:46,workflowSha:head,baseSha:head,branch,issueId,issueNumber:467,issueUrl,
    nativeIdentityDigest:'b'.repeat(64),branchVerified:true,crmDispatchVerified:false,productionAuthorized:false}
    :{kind:'existing_native_owner_handoff',schemaVersion:1,verifiedExisting:true,githubWrites:0,productionAuthorized:false,
      actualAdoptionVerified:false,workflowRunId:'46',workflowHead:head,attempt:1,baseSha:head,branchHead:head,branch,issueId,issueNumber:467,
      sourceKey:'github:freight-quotes-web:issue:'+issueId,recordId:'GH-FE-467',dispatchRequestDigest:'c'.repeat(64),issueUpdatedAt:time(-90000)};
  const bytes=zip({...proof,...proofPatch},wrongMember?'unexpected.json':member);
  const archive={id:61,name:reserve?'owner-467-branch-proof-attempt-1':'owner-existing-native-handoff-attempt-1',
    expired:false,expires_at:time(60000),created_at:time(-5000),size_in_bytes:bytes.length,digest:'sha256:'+createHash('sha256').update(bytes).digest('hex'),
    workflow_run:{id:46,repository_id:repository.id,head_repository_id:repository.id,head_branch:'main',head_sha:head},...metaPatch};
  const jobs=reserve?[job(62,46,'restore-owner-467-branch',[step('Reconcile the original intake and restore the missing exact ref')])]:[
    job(61,46,'classify-owner-source',[step('Classify canonical Owner source')]),job(62,46,'register-existing-native-task',[
      step('Verify native task branch base on protected main'),step('Verify existing native Owner issue and branch without creation'),
      step('Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f')]),
    job(63,46,'reject-untrusted-ref',[],skip),job(64,46,'register-task',[],skip)];
  const responses={
    '/actions/runs/45':control,
    '/actions/runs/45/attempts/1/jobs?per_page=100':list('jobs',[job(50,45,action+'-owner-467 / '+jobName,[],{status:'in_progress',conclusion:null})]),
    '/actions/runs/46':source,
    '/actions/runs/46/attempts/1/jobs?per_page=100':list('jobs',jobs),
    '/actions/runs/46/artifacts?per_page=100':list('artifacts',[archive]),
    '/branches/main':{protected:true,commit:{sha:drift?'d'.repeat(40):head}},
    '/issues/467':{id:issueId,number:467,state:'open',user:owner,repository_url:api,html_url:issueUrl,updated_at:time(-90000)},
    ['/git/ref/heads/'+branch]:{ref:'refs/heads/'+branch,object:{type:'commit',sha:head}},
  };
  const reads=[];
  const fetcher=async(url,request)=>{
    const target=new URL(url),headers=new Headers(request.headers);
    reads.push(target.href);
    if(target.origin==='https://token.actions.githubusercontent.com'){
      assert.equal(headers.get('Authorization'),'Bearer synthetic-request-token');
      assert.equal(target.searchParams.get('audience'),'freight-owner-467-'+action);
      return Response.json({value:'synthetic.signed.identity'});
    }
    if(target.origin==='https://productionresultssa0.blob.core.windows.net'){
      assert.equal(headers.has('Authorization'),false);
      return new Response(bytes);
    }
    assert.ok(target.href.startsWith(api+'/'),target.href);
    assert.equal(headers.get('Authorization'),'Bearer synthetic-read-token');
    const path=target.href.slice(api.length);
    if(path==='/actions/artifacts/61/zip')return new Response(null,{status:302,headers:{Location:badRedirect?
      'https://unsafe.invalid/archive.zip':'https://productionresultssa0.blob.core.windows.net/archive.zip?signature=synthetic'}});
    assert.ok(Object.hasOwn(responses,path),path);
    return Response.json(responses[path]);
  };
  return {reads,bytes,invoke:invokeVerifiedCallback=>inspectOwner467Authority({action,env,event,fetcher,now:()=>now,invokeVerifiedCallback})};
}

test('both read-only modes verify exact archive with no bearer issuance or callback selection from env',async()=>{
  for(const action of ['reserve','finalize']){
    const {invoke,reads}=fixture(action);
    const result=await invoke();
    assert.equal(result.status,'OWNER_467_AUTHORITY_EVIDENCE_CHECKED');
    assert.equal(result.action,action);
    assert.equal(result.callbackInvoked,false);
    assert.equal(result.productionAuthorized,false);
    assert.equal(result.adapterSlug,'freight-owner-467-external-dispatch-qa');
    assert.equal(reads.filter(read=>read===api+'/actions/runs/45').length,2);
    assert.ok(!reads.some(read=>read.includes('token.actions.githubusercontent.com')||read.includes('would-be-unsafe.invalid')));
  }
});

test('explicitly injected callback receives only the phase-bound bearer, exact source IDs and raw verified ZIP',async()=>{
  for(const action of ['reserve','finalize']){
    const source=fixture(action);
    let called=0;
    const result=await source.invoke(async (kind,request,runtime)=>{
      called++;
      assert.equal(kind,action);
      assert.equal(request.oidcToken,'synthetic.signed.identity');
      assert.equal(request.sourceRunId,46);
      assert.equal(request.artifactId,61);
      assert.deepEqual(Buffer.from(request.archiveBytes),source.bytes);
      assert.deepEqual(Object.keys(request).sort(),['archiveBytes','artifactId','oidcToken','sourceRunId']);
      assert.deepEqual(runtime,{project:'ibclzdkxiozbzmniiygv',schema:'freight_qa_rc20261110',runtime:'freight-api-qa-rc20261110',
        adapterSlug:'freight-owner-467-external-dispatch-qa',issueId});
    });
    assert.equal(called,1);
    assert.equal(result.callbackInvoked,true);
    assert.doesNotMatch(JSON.stringify(result),/synthetic\.signed\.identity/);
  }
});

test('invalid principal, wrong source archive, digest or branch never reaches OIDC or a callback',async()=>{
  for(const envPatch of [{GITHUB_ACTOR_ID:'1'},{GITHUB_RUN_ATTEMPT:'2'},{GITHUB_REF_PROTECTED:'false'},
    {GITHUB_JOB:'register-existing-native-task'},{QA_BROKER_WINDOW:'open'}]){
    const {invoke,reads}=fixture('reserve',{envPatch});
    await assert.rejects(invoke(),/AUTHORIZER_CONTEXT/);
    assert.deepEqual(reads,[]);
  }
  for(const [changes,expected] of [[{inputPatch:{source_run_id:'45'}},/CONTEXT/],[{drift:true},/CURRENT_HANDOFF/],
    [{badRedirect:true},/ARCHIVE_REDIRECT/],[{wrongMember:true},/ARCHIVE_MEMBER/],[{metaPatch:{digest:'sha256:'+'d'.repeat(64)}},/SOURCE_ARTIFACT_DIGEST_MISMATCH/],
    [{proofPatch:{issueId:552}},/TASK_SCOPE/],[{sourcePatch:{triggering_actor:{...owner,id:1}}},/SOURCE_RUN/]]){
    const {invoke,reads}=fixture('reserve',changes);
    await assert.rejects(invoke(async()=>assert.fail('wrong evidence should never invoke callback')),expected);
    assert.ok(!reads.some(read=>read.includes('token.actions.githubusercontent.com')||read.includes('unsafe.invalid')));
  }
});
