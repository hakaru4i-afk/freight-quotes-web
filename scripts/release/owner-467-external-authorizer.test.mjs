import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {crc32} from 'node:zlib';
import test from 'node:test';
import {inspectOwner467Authority,runOwner467Authority} from './owner-467-external-authorizer.mjs';

const repo='hakaru4i-afk/freight-quotes-web',api='https://api.github.com/repos/'+repo;
const restored='2bcceae020f6d3fdf61dfeb4ee2559dc0b2c3dc0';
const historical={sourceRunId:52694311396,artifactId:18216453688};
const head='a'.repeat(40),workflow='.github/workflows/owner-467-external-dispatch.yml';
const owner={id:349383214,login:'hakaru4i-afk'},repository={id:1437417858,full_name:repo};
const issueId=6864729242,issueUrl='https://github.com/'+repo+'/issues/467';
const dispatchKey='17ae1c47-371f-409a-8fea-3b97b21f3a8b',branch='owner-task/'+dispatchKey;
const identityDigest='429f22c30514a0a56e6ed30356102ac6b66a1c92927b6b649d812a3e7ac6bb32';
const callbackBase='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-owner-467-runner-dispatch-qa/';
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

function fixture(action,{envPatch={},inputPatch={},metaPatch={},proofPatch={},sourcePatch={},drift=false,badRedirect=false,wrongMember=false,refSha=restored,cbResult,receiptPatch={}}={}){
  const reserve=action==='reserve',jobName=reserve?'authorize-reservation':'authorize-finalization';
  const {sourceRunId,artifactId}=reserve?historical:{sourceRunId:46,artifactId:61};
  const sourceHead=reserve?restored:head;
  const env={GITHUB_ACTIONS:'true',GITHUB_REPOSITORY:repo,GITHUB_REPOSITORY_ID:String(repository.id),
    GITHUB_WORKFLOW_REF:repo+'/'+workflow+'@refs/heads/main',GITHUB_SHA:head,GITHUB_JOB:jobName,GITHUB_RUN_ID:'45',
    GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_ACTOR:owner.login,
    GITHUB_ACTOR_ID:String(owner.id),GITHUB_TRIGGERING_ACTOR:owner.login,GITHUB_RUN_ATTEMPT:'1',RUNNER_ENVIRONMENT:'github-hosted',
    QA_BROKER_WINDOW:'',GITHUB_TOKEN:'synthetic-read-token',ACTIONS_ID_TOKEN_REQUEST_URL:'https://token.actions.githubusercontent.com/test/request',
    ACTIONS_ID_TOKEN_REQUEST_TOKEN:'synthetic-request-token',OWNER_467_CALLBACK_URL:'https://would-be-unsafe.invalid',...envPatch};
  const event={ref:'main',inputs:{action,source_run_id:String(sourceRunId),artifact_id:String(artifactId),confirmation:reserve?'DISPATCH OWNER 467 IN QA':'FINALIZE OWNER 467 IN QA',...inputPatch}};
  const control=run(45,workflow,'Owner 467 external dispatch / '+action+' / 45',{workflow_id:473882175,status:'in_progress',conclusion:null});
  const source=reserve?run(sourceRunId,'.github/workflows/owner-467-resume.yml','Protected existing Owner 467 branch restoration',{head_sha:sourceHead,...sourcePatch})
    :run(sourceRunId,'.github/workflows/owner-register-task-dispatch.yml','Owner task '+dispatchKey,{workflow_id:426365717,...sourcePatch});
  const member=reserve?'owner-467-branch-proof.json':'native-owner-handoff.json';
  const proof=reserve?{status:'OWNER_467_BRANCH_RECONCILED',runId:sourceRunId,workflowSha:restored,baseSha:restored,branch,issueId,issueNumber:467,issueUrl,
    nativeIdentityDigest:identityDigest,branchVerified:true,crmDispatchVerified:false,productionAuthorized:false}
    :{kind:'existing_native_owner_handoff',schemaVersion:1,verifiedExisting:true,githubWrites:0,productionAuthorized:false,
      actualAdoptionVerified:false,workflowRunId:'46',workflowHead:head,attempt:1,baseSha:restored,branchHead:restored,branch,issueId,issueNumber:467,identityDigest,
      sourceKey:'github:freight-quotes-web:issue:'+issueId,recordId:'GH-FE-467',dispatchRequestDigest:'c'.repeat(64),issueUpdatedAt:time(-90000)};
  const bytes=zip({...proof,...proofPatch},wrongMember?'unexpected.json':member);
  const archive={id:artifactId,name:reserve?'owner-467-branch-proof-attempt-1':'owner-existing-native-handoff-attempt-1',
    expired:false,expires_at:time(60000),created_at:time(-5000),size_in_bytes:bytes.length,digest:'sha256:'+createHash('sha256').update(bytes).digest('hex'),
    workflow_run:{id:sourceRunId,repository_id:repository.id,head_repository_id:repository.id,head_branch:'main',head_sha:sourceHead},...metaPatch};
  const jobs=reserve?[job(62,sourceRunId,'restore-owner-467-branch',[step('Reconcile the original intake and restore the missing exact ref')],{head_sha:sourceHead})]:[
    job(61,46,'classify-owner-source',[step('Classify canonical Owner source')]),job(62,46,'register-existing-native-task',[
      step('Verify native task branch base on protected main'),step('Verify existing native Owner issue and branch without creation'),
      step('Run actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f')]),
    job(63,46,'reject-untrusted-ref',[],skip),job(64,46,'register-task',[],skip)];
  const responses={
    '/actions/runs/45':control,
    '/actions/runs/45/attempts/1/jobs?per_page=100':list('jobs',[job(50,45,action+'-owner-467 / '+jobName,[],{status:'in_progress',conclusion:null})]),
    ['/actions/runs/'+sourceRunId]:source,
    ['/actions/runs/'+sourceRunId+'/attempts/1/jobs?per_page=100']:list('jobs',jobs),
    ['/actions/runs/'+sourceRunId+'/artifacts?per_page=100']:list('artifacts',[archive]),
    '/branches/main':{protected:true,commit:{sha:drift?'d'.repeat(40):head}},
    '/issues/467':{id:issueId,number:467,state:'open',user:owner,repository_url:api,html_url:issueUrl,updated_at:time(-90000)},
    ['/git/ref/heads/'+branch]:{ref:'refs/heads/'+branch,object:{type:'commit',sha:refSha}},
  };
  const reads=[],posts=[];
  const fetcher=async(url,request)=>{
    const target=new URL(url),headers=new Headers(request.headers);
    reads.push(target.href);
    if(target.origin==='https://ibclzdkxiozbzmniiygv.supabase.co'){
      assert.equal(url,callbackBase+(reserve?'recover-reserve':'recover-finalize'));
      assert.equal(request.method,'POST');
      assert.equal(request.redirect,'error');
      assert.equal(request.cache,'no-store');
      assert.deepEqual(Object.fromEntries(headers),{
        authorization:'Bearer synthetic.signed.identity','content-type':'application/zip',
        'x-fq-artifact-id':String(artifactId),'x-fq-source-run-id':String(sourceRunId)
      });
      assert.deepEqual(Buffer.from(request.body),bytes);
      posts.push(target.href);
      if(cbResult==='transport')throw Error('provider failure with synthetic.signed.identity');
      if(cbResult==='too-large')return Response.json({text:'x'.repeat(4096)});
      if(cbResult==='non-json')return new Response('{}',{headers:{'Content-Type':'text/plain'}});
      if(cbResult==='bad-json')return new Response('synthetic.signed.identity',{headers:{'Content-Type':'application/json'}});
      if(cbResult==='rejected')return new Response('synthetic.signed.identity',{status:409});
      if(cbResult==='redirect')return new Response(null,{status:302,headers:{Location:'https://unsafe.invalid/'}});
      return Response.json({status:reserve?'OWNER_467_EXTERNAL_DISPATCH_ACK_RECORDED':'OWNER_467_EXTERNAL_DISPATCH_FINALIZED',
        runId:reserve?53:46,requestDigest:'c'.repeat(64),phase:'1',epoch:'1',dispatchFinalized:!reserve,productionAuthorized:false,
        ...receiptPatch});
    }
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
    if(path==='/actions/artifacts/'+artifactId+'/zip')return new Response(null,{status:302,headers:{Location:badRedirect?
      'https://unsafe.invalid/archive.zip':'https://productionresultssa0.blob.core.windows.net/archive.zip?signature=synthetic'}});
    assert.ok(Object.hasOwn(responses,path),path);
    return Response.json(responses[path]);
  };
  const args={action,env,event,fetcher,now:()=>now};
  return {reads,bytes,posts,sourceRunId,artifactId,invoke:invokeVerifiedCallback=>inspectOwner467Authority({...args,invokeVerifiedCallback}),
    execute:()=>runOwner467Authority(args)};
}

test('both read-only modes verify exact archive with no bearer issuance or callback selection from env',async()=>{
  for(const action of ['reserve','finalize']){
    const {invoke,reads}=fixture(action);
    const result=await invoke();
    assert.equal(result.status,'OWNER_467_AUTHORITY_EVIDENCE_CHECKED');
    assert.equal(result.action,action);
    assert.equal(result.callbackInvoked,false);
    assert.equal(result.productionAuthorized,false);
    assert.equal(result.adapterSlug,'freight-owner-467-runner-dispatch-qa');
    assert.equal(reads.filter(read=>read===api+'/actions/runs/45').length,2);
    assert.ok(!reads.some(url=>{
      const {hostname}=new URL(url);
      return hostname==='token.actions.githubusercontent.com'||hostname==='would-be-unsafe.invalid';
    }));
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
      assert.equal(request.sourceRunId,source.sourceRunId);
      assert.equal(request.artifactId,source.artifactId);
      assert.deepEqual(Buffer.from(request.archiveBytes),source.bytes);
      assert.deepEqual(Object.keys(request).sort(),['archiveBytes','artifactId','oidcToken','sourceRunId']);
      assert.deepEqual(runtime,{project:'ibclzdkxiozbzmniiygv',schema:'freight_qa_rc20261110',runtime:'freight-api-qa-rc20261110',
        adapterSlug:'freight-owner-467-runner-dispatch-qa',issueId});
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
    [{proofPatch:{branch:'owner-task/00000000-0000-4000-8000-000000000057'}},/TASK_SCOPE/],
    [{proofPatch:{nativeIdentityDigest:'0'.repeat(64)}},/RESTORE_PROOF/],
    [{badRedirect:true},/ARCHIVE_REDIRECT/],[{wrongMember:true},/ARCHIVE_MEMBER/],[{metaPatch:{digest:'sha256:'+'d'.repeat(64)}},/SOURCE_ARTIFACT_DIGEST_MISMATCH/],
    [{proofPatch:{issueId:552}},/TASK_SCOPE/],[{sourcePatch:{triggering_actor:{...owner,id:1}}},/SOURCE_RUN/]]){
    const {invoke,reads}=fixture('reserve',changes);
    await assert.rejects(invoke(async()=>assert.fail('wrong evidence should never invoke callback')),expected);
    assert.ok(!reads.some(url=>{
      const {hostname}=new URL(url);
      return hostname==='token.actions.githubusercontent.com'||hostname==='unsafe.invalid';
    }));
  }
});

test('both actions post the verified ZIP to one purpose-specific Staging route and return a bounded safe receipt',async()=>{
  for(const [action,status,runId] of [['reserve','OWNER_467_EXTERNAL_DISPATCH_ACK_RECORDED',53],
    ['finalize','OWNER_467_EXTERNAL_DISPATCH_FINALIZED',46]]){
    const {execute,reads,posts,sourceRunId,artifactId}=fixture(action);
    const result=await execute();
    assert.equal(result.status,status);
    assert.equal(result.receipt.runId,runId);
    assert.equal(result.receipt.dispatchFinalized,action==='finalize');
    assert.equal(result.sourceRunId,sourceRunId);
    assert.equal(result.artifactId,artifactId);
    assert.equal(result.callbackInvoked,true);
    assert.equal(result.productionAuthorized,false);
    assert.equal(posts.length,1);
    assert.equal(reads.filter(url=>new URL(url).hostname==='token.actions.githubusercontent.com').length,1);
    assert.doesNotMatch(JSON.stringify(result),/synthetic\.signed\.identity|synthetic-read-token|synthetic-request-token/);
  }
});

test('CANCEL, the former evidence label and the opposite phase confirmation cannot read or post',async()=>{
  for(const [action,confirmation] of [['reserve','CANCEL'],['reserve','VERIFY OWNER 467 AUTHORITY'],
    ['reserve','FINALIZE OWNER 467 IN QA'],['finalize','DISPATCH OWNER 467 IN QA']]){
    const {execute,reads,posts}=fixture(action,{inputPatch:{confirmation}});
    await assert.rejects(execute(),/AUTHORIZER_CONTEXT/);
    assert.deepEqual(reads,[]);
    assert.deepEqual(posts,[]);
  }
});

test('one send at most on uncertain, rejected, malformed, oversized or incorrectly bound responses',async()=>{
  for(const [action,variant,expected] of [
    ['reserve',{cbResult:'transport'},/CALLBACK_OUTCOME_UNVERIFIED/],
    ['reserve',{cbResult:'rejected'},/CALLBACK_HTTP_409/],
    ['reserve',{cbResult:'redirect'},/CALLBACK_HTTP_302/],
    ['reserve',{cbResult:'non-json'},/CALLBACK_CONTENT_TYPE/],
    ['reserve',{cbResult:'bad-json'},/CALLBACK_JSON/],
    ['reserve',{cbResult:'too-large'},/CALLBACK_LIMIT/],
    ['reserve',{receiptPatch:{runId:historical.sourceRunId}},/CALLBACK_RECEIPT/],
    ['reserve',{receiptPatch:{runId:45}},/CALLBACK_RECEIPT/],
    ['reserve',{receiptPatch:{dispatchFinalized:true}},/CALLBACK_RECEIPT/],
    ['reserve',{receiptPatch:{extra:'synthetic.signed.identity'}},/CALLBACK_RECEIPT/],
    ['reserve',{receiptPatch:{epoch:4}},/CALLBACK_RECEIPT/],
    ['reserve',{receiptPatch:{epoch:'4'}},/CALLBACK_RECEIPT/],
    ['finalize',{receiptPatch:{runId:53}},/CALLBACK_RECEIPT/],
    ['finalize',{receiptPatch:{requestDigest:'d'.repeat(64)}},/CALLBACK_RECEIPT/],
    ['finalize',{receiptPatch:{productionAuthorized:true}},/CALLBACK_RECEIPT/]
  ]){
    const {execute,reads,posts}=fixture(action,variant);
    await assert.rejects(execute(),error=>{
      assert.match(error.message,expected);
      assert.doesNotMatch(error.message,/synthetic\.signed\.identity/);
      return true;
    });
    assert.equal(posts.length,1);
    assert.ok(!reads.some(url=>new URL(url).hostname==='unsafe.invalid'));
  }
});

test('recovery separates historical base and archive from the current protected execution',async()=>{
  for(const [action,variant,expected] of [
    ['reserve',{inputPatch:{artifact_id:'61'}},/RESTORE_SOURCE/],
    ['reserve',{sourcePatch:{head_sha:head}},/SOURCE_RUN/],
    ['reserve',{proofPatch:{workflowSha:head}},/RESTORE_PROOF/],
    ['reserve',{refSha:head},/CURRENT_HANDOFF/],
    ['finalize',{proofPatch:{baseSha:head}},/TASK_SCOPE/],
    ['finalize',{proofPatch:{branchHead:head}},/NATIVE_PROOF/],
    ['finalize',{proofPatch:{workflowHead:restored}},/NATIVE_PROOF/],
    ['finalize',{proofPatch:{identityDigest:'a'.repeat(64)}},/NATIVE_PROOF/],
  ]){
    const {execute,posts}=fixture(action,variant);
    await assert.rejects(execute(),expected);
    assert.deepEqual(posts,[]);
  }
});
