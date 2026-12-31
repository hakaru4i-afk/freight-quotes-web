import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,sign} from 'node:crypto';
import {approvalText,repository,ownerId,ownerLogin} from '../scripts/release/package-owner-approval.mjs';
import {protocol,packagePasskeyChallenge,packagePasskeyRequest,pinnedCredentialDigest,
 verifyPackagePasskeyAssertion,verifyPasskeyTransportComment,selectPasskeyApproval,passkeyTransportBody}
 from '../scripts/release/package-owner-passkey.mjs';

const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const hash=x=>createHash('sha256').update(x).digest();
const b64=x=>Buffer.from(x).toString('base64url');
const now=Date.parse('2026-12-25T15:00:00Z');
const pin={protocol,ownerId,repository,origin:'https://release-approval.example.test',
 rpId:'release-approval.example.test',credentialId:b64('synthetic-device'),
 publicKeySpki:b64(publicKey.export({type:'spki',format:'der'})),backupEligible:false};
const c={repository,runId:'123',attempt:'1',issue:'339',workflowSha:'a'.repeat(40),
 frontendSha:'b'.repeat(40),backendSha:'c'.repeat(40),inventorySha256:'d'.repeat(64),
 baselineSha256:'e'.repeat(64),version:'SH-01.30.89 v',issuedAt:now-3000,deviceNonce:b64(Buffer.alloc(32,1))};
function asserted({client={},flags=5,rpId=pin.rpId,signingKey=privateKey}={}){
 const data=Buffer.from(JSON.stringify({type:'webauthn.get',origin:pin.origin,
  challenge:packagePasskeyChallenge(c,pin,now),crossOrigin:false,...client}));
 const auth=Buffer.concat([hash(rpId),Buffer.from([flags]),Buffer.alloc(4)]);
 return {credentialId:pin.credentialId,clientDataJSON:b64(data),authenticatorData:b64(auth),
  signature:b64(sign('sha256',Buffer.concat([auth,hash(data)]),signingKey))};
}
const t=new Date(now-1000).toISOString();
const comment={id:12,user:{id:ownerId,login:ownerLogin,type:'User'},author_association:'OWNER',
 issue_url:`https://api.github.com/repos/${repository}/issues/${c.issue}`,created_at:t,updated_at:t,
 performed_via_github_app:null,body:passkeyTransportBody(asserted())};
test('real P-256 signature for exactly pinned device and run accepts',()=>{
 assert.equal(verifyPackagePasskeyAssertion(c,pin,asserted(),now),true);
 assert.equal(verifyPasskeyTransportComment(c,pin,comment,now),true);
 assert.equal(selectPasskeyApproval(c,pin,[comment],now),comment);
 const request=packagePasskeyRequest(c,pin,now);
 assert.equal(request.challenge,packagePasskeyChallenge(c,pin,now));
 assert.equal(request.approvalText,approvalText(c));
 assert.equal(pinnedCredentialDigest(pin).length,64);
});
for(const [name,patch] of Object.entries({
 'different run':{runId:'124'},'different attempt':{attempt:'2'},'different issue':{issue:'340'},
 'different workflow':{workflowSha:'0'.repeat(40)},'different frontend':{frontendSha:'0'.repeat(40)},
 'different backend':{backendSha:'0'.repeat(40)},'different package':{inventorySha256:'0'.repeat(64)},
 'different baseline':{baselineSha256:'0'.repeat(64)},'different timestamp':{issuedAt:c.issuedAt-1},
 'different version':{version:'SH-01.30.90 v'},'different nonce':{deviceNonce:b64(Buffer.alloc(32,2))}}))test(name+' rejects signature replay',()=>{
 assert.equal(verifyPackagePasskeyAssertion({...c,...patch},pin,asserted(),now),false);
});
for(const [name,patch] of Object.entries({
 'wrong origin':{client:{origin:'https://evil.example.test'}},'wrong RP':{rpId:'evil.example.test'},
 'wrong challenge':{client:{challenge:b64('not-approved')}},'registration response':{client:{type:'webauthn.create'}},
 'cross origin':{client:{crossOrigin:true}},'top origin':{client:{topOrigin:pin.origin}},
 'no user presence':{flags:4},'no user verification':{flags:1},'unknown flag':{flags:7},
 'attestation flag':{flags:0x45},'extension flag':{flags:0x85},'wrong backup flag':{flags:0xd},
 'invalid backup state':{flags:0x15},'wrong signing key':{signingKey:generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey}
}))test(name+' rejects even signed malformed response',()=>{
 assert.equal(verifyPackagePasskeyAssertion(c,pin,asserted(patch),now),false);
});
test('shared PAT direct comment, arbitrary payload, and altered signature cannot approve in device mode',()=>{
 for(const body of [approvalText(c),protocol+' '+b64(JSON.stringify({approved:true})),
 passkeyTransportBody({...asserted(),signature:b64('forged')})])
  assert.equal(selectPasskeyApproval(c,pin,[{...comment,body}],now),null);
});
test('pin replacement and shared Pages origin rejected',()=>{
 const a=asserted();
 assert.equal(verifyPackagePasskeyAssertion(c,{...pin,publicKeySpki:b64(generateKeyPairSync('ec',{namedCurve:'prime256v1'}).publicKey.export({type:'spki',format:'der'}))},a,now),false);
 for(const p of [{...pin,origin:'https://hakaru4i-afk.github.io',rpId:'hakaru4i-afk.github.io'},
 {...pin,ownerId:1},{...pin,origin:pin.origin+'/anything'},{...pin,publicKeySpki:b64('not-key')}])
  assert.throws(()=>pinnedCredentialDigest(p));
});
test('recheck rejects edited, stale, wrong actor/issue, and duplicate decisions',()=>{
 for(const p of [{updated_at:new Date(now).toISOString()},{created_at:new Date(c.issuedAt).toISOString()},
 {user:{...comment.user,id:1}},{issue_url:comment.issue_url.replace('339','340')},{id:0}])
  assert.equal(verifyPasskeyTransportComment(c,pin,{...comment,...p},now),false);
 assert.throws(()=>selectPasskeyApproval(c,pin,[comment,{...comment,id:13}],now),/DUPLICATE/);
 assert.throws(()=>verifyPackagePasskeyAssertion(c,pin,asserted(),now+21*60000),/EXPIRED/);
});

import {readApprovedPasskeyPin,selectPackageApproval,pendingPackageApproval,checkPendingPackageApproval,waitForDecision}
 from '../scripts/release/await-package-approval.mjs';
import {verifyCurrentPasskeyWorkflow} from '../scripts/release/await-package-approval.mjs';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const env={GITHUB_REPOSITORY:repository,GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',
 GITHUB_ACTOR:ownerLogin,GITHUB_TRIGGERING_ACTOR:ownerLogin,GITHUB_ACTOR_ID:String(ownerId)};
test('pin read from reviewed commit, not mutable working file; absence is legacy, broken git fails closed',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fq-passkey-git-'));
 const git=(bin,args,opts={})=>execFileSync(bin,args,{...opts,cwd:dir,stdio:['ignore','pipe','pipe']});
 try{
  for(const args of [['init','-q'],['config','user.email','fixture@example.test'],['config','user.name','fixture']])git('git',args);
  mkdirSync(join(dir,'release'));writeFileSync(join(dir,'base.txt'),'fixture');git('git',['add','base.txt']);git('git',['commit','-qm','fixture no pin']);
  const sha=()=>git('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  const absent=sha();
  assert.equal(readApprovedPasskeyPin({...env,GITHUB_SHA:absent},git),null);
  const path=join(dir,'release','owner-package-passkey.json');
  writeFileSync(path,JSON.stringify(pin));git('git',['add','release/owner-package-passkey.json']);git('git',['commit','-qm','synthetic pin']);
  const pinned=sha();writeFileSync(path,'{"attacker":true}');
  assert.deepEqual(readApprovedPasskeyPin({...env,GITHUB_SHA:pinned},git),pin);
  assert.equal(readApprovedPasskeyPin({...env,GITHUB_SHA:absent},git),null);
  git('git',['add','release/owner-package-passkey.json']);git('git',['commit','-qm','invalid pin']);
  assert.throws(()=>readApprovedPasskeyPin({...env,GITHUB_SHA:sha()},git));
  assert.throws(()=>readApprovedPasskeyPin({...env,GITHUB_SHA:'f'.repeat(40)},git));
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('pending challenge tied to the exact run and reviewed pin, direct mode cannot use device receipt',()=>{
 const pending=pendingPackageApproval(c,pin,now);
 assert.doesNotThrow(()=>checkPendingPackageApproval(pending,c,pin,now));
 assert.throws(()=>checkPendingPackageApproval({...pending,request:{...pending.request,challenge:'bogus'}},c,pin,now));
 assert.throws(()=>checkPendingPackageApproval(pending,c,null,now));
 assert.equal(selectPackageApproval(c,[comment],now,null),null);
});
test('wait with device policy ignores direct Owner/PAT comments and accepts only signature',async()=>{
 let clock=now,calls=0;
 const direct={...comment,id:13,body:approvalText(c)};
 const result=await waitForDecision(c,async()=>++calls===1?[direct]:[direct,comment],
 {pin,clock:()=>clock,pause:async ms=>{clock+=ms;}});
 assert.equal(result.id,comment.id);assert.equal(calls,2);
 clock=now;
 await assert.rejects(waitForDecision(c,async()=>[direct],{pin,clock:()=>clock,pause:async ms=>{clock+=ms;},maxWaitMs:1000}),/WAIT_TIMEOUT/);
});

test('missing or noncanonical server nonce cannot create or verify a challenge',()=>{
 for(const deviceNonce of [undefined,'bad',b64(Buffer.alloc(31)),c.deviceNonce+'='])
  assert.throws(()=>packagePasskeyChallenge({...c,deviceNonce},pin,now),/ENCODING/);
});

test('active device gate checks current protected main and refuses a moved ref',async()=>{
 const current={...env,GITHUB_SHA:c.workflowSha};
 const fixture=sha=>async(url,opts)=>{assert.equal(url.origin,'https://api.github.com');assert.equal(url.pathname,`/repos/${repository}/git/ref/heads/main`);assert.equal(opts.redirect,'error');return {ok:true,json:async()=>({ref:'refs/heads/main',object:{type:'commit',sha}})};};
 await verifyCurrentPasskeyWorkflow(current,fixture(c.workflowSha),'test-token');
 await assert.rejects(verifyCurrentPasskeyWorkflow(current,fixture('0'.repeat(40)),'test-token'),/NOT_CURRENT_MAIN/);
 await assert.rejects(verifyCurrentPasskeyWorkflow(current,async()=>({ok:false}),'test-token'),/MAIN_READ_FAILED/);
});

test('legacy publication preflight allows only absent pin before side effects and rejects pin for every approval mode',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fq-legacy-route-'));
 const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 const cli=fileURLToPath(new URL('../scripts/release/await-package-approval.mjs',import.meta.url));
 const run=(sha,mode='preflight',args=[],overrides={})=>spawnSync(process.execPath,[cli,mode,...args],
  {cwd:dir,env:{...process.env,...env,GITHUB_SHA:sha,...overrides},encoding:'utf8',timeout:10000});
 try{
  git('init','-q');git('config','user.email','fixture@example.test');git('config','user.name','fixture');
  mkdirSync(join(dir,'release'));writeFileSync(join(dir,'base.txt'),'fixture');git('add','base.txt');git('commit','-qm','no pin');
  const absent=git('rev-parse','HEAD');
  const ok=run(absent);assert.equal(ok.status,0,ok.stderr);assert.match(ok.stdout,/OWNER_PACKAGE_LEGACY_ROUTE_ADMISSION_PASS/);
  const path=join(dir,'release','owner-package-passkey.json');
  writeFileSync(path,JSON.stringify(pin));git('add','.');git('commit','-qm','synthetic pin');
  const pinned=git('rev-parse','HEAD');
  for(const mode of ['preflight','prepare','wait','verify']){
   const result=run(pinned,mode,mode==='preflight'?[]:['not-used','not-used','not-used','not-used']);
   assert.equal(result.status,1);assert.match(result.stderr,/PACKAGE_PASSKEY_PROTECTED_ROUTE_MIGRATION_REQUIRED/);
  }
  writeFileSync(path,'{"invalid":true}');git('add','.');git('commit','-qm','invalid pin');
  assert.equal(run(git('rev-parse','HEAD')).status,1);
  assert.equal(run('f'.repeat(40)).status,1);
  assert.equal(run(absent,'preflight',[],{GITHUB_ACTOR:'other'}).status,1);
  assert.equal(run(absent,'preflight',['unexpected']).status,1);
  assert.equal(run(absent).status,0,'working tree pin cannot affect exact committed source');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('legacy publication workflow admits route before backup and again before API publication',()=>{
 const yaml=readFileSync(new URL('../.github/workflows/owner-portal-release.yml',import.meta.url),'utf8');
 const check='run: node scripts/release/await-package-approval.mjs preflight';
 assert.equal(yaml.split(check).length-1,2);
 const verify=yaml.slice(yaml.indexOf('  verify:\n'),yaml.indexOf('  backup:\n'));
 const deploy=yaml.slice(yaml.indexOf('  deploy-pages:\n'));
 assert.ok(verify.includes(check)&&verify.indexOf(check)<verify.indexOf('Resolve exact source and next version'));
 assert.ok(deploy.includes(check)&&deploy.indexOf(check)<deploy.indexOf('Publish and verify the immutable API'));
 assert.match(deploy,/needs: \[mac-prehost-admission, verify, backup, attest-staging\]/);
});
