import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync,unlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {prepareLockedPair,verifyAdoptedPair,parseReviewedSelection} from '../scripts/release/prepare-locked-pair.mjs';
import {composeReleaseTree,prepareCandidateCommit} from '../scripts/release/compose-release-tree.mjs';

function fixture(t){
 const dir=mkdtempSync(join(tmpdir(),'freight-release-test-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const git=(...a)=>execFileSync('git',['-C',dir,...a],{encoding:'utf8'}).trim();
 git('init','-q');git('config','user.name','Test');git('config','user.email','test@example.invalid');
 const put=(p,c)=>writeFileSync(join(dir,p),c);
 const commit=m=>{git('add','-A');git('commit','-qm',m);return git('rev-parse','HEAD');};
 const id=(rev,path)=>{try{const r=git('ls-tree',rev,'--',path);return r? r.split(' ')[0]+':'+r.split(' ')[2].split('\t')[0]:null;}catch{return null;}};
 const entry=(base,head,path)=>({path,before:id(base,path),after:id(head,path)});
 put('app.js','stable');put('old.js','remove me');put('unrelated.js','stable');
 const baseline=commit('stable');
 put('unrelated.js','unfinished');const wip=commit('unrelated');
 put('app.js','fixed');put('new.js','new');unlinkSync(join(dir,'old.js'));const patch=commit('approved patch');
 put('app.js','later unfinished edit');const main=commit('main later');
 const plan={baselineSha:baseline,mainSha:main,selections:[{baseSha:wip,headSha:patch,entries:['app.js','new.js','old.js'].map(p=>entry(wip,patch,p))}]};
 return {dir,git,plan,entry,baseline,wip,patch,main};
}

test('select reviewed blobs from historical patch, not current main; additions/deletions preserved',t=>{
 const {dir,git,plan,main}=fixture(t);
 const r=composeReleaseTree(dir,plan);
 assert.deepEqual(r.changedPaths,['app.js','new.js','old.js']);
 assert.equal(git('show',r.candidateTree+':app.js'),'fixed');
 assert.equal(git('show',r.candidateTree+':unrelated.js'),'stable');
 assert.equal(git('show',r.candidateTree+':new.js'),'new');
 assert.equal(git('ls-tree',r.candidateTree,'--','old.js'),'');
 assert.equal(git('rev-parse','HEAD'),main);
 assert.equal(git('status','--porcelain'),'');
 assert.equal(r.productionAuthorized,false);
});
test('reject selected file carrying incompatible earlier unapproved changes',t=>{
 const {dir,plan,entry,patch,main}=fixture(t);
 plan.selections=[{baseSha:patch,headSha:main,entries:[entry(patch,main,'app.js')]}];
 assert.throws(()=>composeReleaseTree(dir,plan),/BASELINE_CONFLICT/);
});
test('reject altered approval identity and duplicated or unsafe paths',t=>{
 const {dir,plan}=fixture(t);
 const bad=structuredClone(plan);bad.selections[0].entries[0].after='100644:'+'a'.repeat(40);
 assert.throws(()=>composeReleaseTree(dir,bad),/SOURCE_HEAD_MISMATCH/);
 const dup=structuredClone(plan);dup.selections[0].entries.push(dup.selections[0].entries[0]);
 assert.throws(()=>composeReleaseTree(dir,dup),/DUPLICATE_PATH/);
 const unsafe=structuredClone(plan);unsafe.selections[0].entries[0].path='../app.js';
 assert.throws(()=>composeReleaseTree(dir,unsafe),/UNSAFE_PATH/);
});
test('reject a source commit not in the exact approved main ancestry',t=>{
 const {dir,git,plan,baseline}=fixture(t);
 git('checkout','-q','--detach',baseline);writeFileSync(join(dir,'app.js'),'foreign');git('add','app.js');git('commit','-qm','foreign');
 plan.selections[0].headSha=git('rev-parse','HEAD');plan.selections[0].baseSha=baseline;
 assert.throws(()=>composeReleaseTree(dir,plan));
});
test('reject empty selections and unchanged source entries',t=>{
 const {dir,plan}=fixture(t);
 assert.throws(()=>composeReleaseTree(dir,{...plan,selections:[]}),/EMPTY_SELECTION/);
 const bad=structuredClone(plan);bad.selections[0].entries[0].after=bad.selections[0].entries[0].before;
 assert.throws(()=>composeReleaseTree(dir,bad),/EMPTY_DELTA/);
});

test('prepare immutable candidate and preserve every development byte in integration commit',t=>{
 const {dir,git,plan,main,baseline}=fixture(t);
 const result=prepareCandidateCommit(dir,plan);
 assert.equal(git('show',result.candidateSha+':app.js'),'fixed');
 assert.equal(git('show',result.candidateSha+':unrelated.js'),'stable');
 assert.equal(git('show','-s','--format=%P',result.candidateSha),baseline);
 assert.equal(git('show','-s','--format=%P',result.integrationSha),main+' '+result.candidateSha);
 assert.equal(git('rev-parse',result.integrationSha+'^{tree}'),git('rev-parse',main+'^{tree}'));
 git('merge-base','--is-ancestor',result.candidateSha,result.integrationSha);
 assert.equal(git('rev-parse','HEAD'),main);
 assert.equal(git('status','--porcelain'),'');
 assert.equal(result.productionAuthorized,false);
});
test('unchanged side of a pair stays on its stable exact SHA',t=>{
 const {dir,git,plan,baseline,main}=fixture(t);
 const result=prepareCandidateCommit(dir,{...plan,selections:[]});
 assert.equal(result.candidateSha,baseline);
 assert.equal(result.integrationSha,null);
 assert.equal(git('rev-parse','HEAD'),main);
});

test('prepare exact lock pair from the live stable baseline; unchanged backend stays pinned',async t=>{
 const web=fixture(t),api=fixture(t);
 for(const f of [web,api])f.git('update-ref','refs/remotes/origin/main',f.main);
 const live={businessVersion:'stable',frontendBuild:'build',frontendSourceCommit:web.baseline,backendSourceCommit:api.baseline};
 const args={plan:{frontend:web.plan,backend:{...api.plan,selections:[]}},frontendRepo:web.dir,backendRepo:api.dir,readSite:async()=>live};
 const result=await prepareLockedPair(args);
 assert.equal(result.releaseLock.frontendSha,result.frontend.candidateSha);
 assert.equal(result.releaseLock.backendSha,api.baseline);
 assert.equal(result.backend.integrationSha,null);
 assert.equal(web.git('show',result.releaseLock.frontendSha+':unrelated.js'),'stable');
 assert.equal(result.productionAuthorized,false);
 assert.equal(result.state,'PREPARED_NOT_ACCEPTED');
 const bad=structuredClone(args.plan);bad.frontend.baselineSha=web.wip;
 await assert.rejects(()=>prepareLockedPair({...args,plan:bad}),/FRONTEND_BASELINE_NOT_LIVE/);
 const stale=structuredClone(args.plan);stale.frontend.mainSha=web.patch;
 await assert.rejects(()=>prepareLockedPair({...args,plan:stale}),/MAIN_SNAPSHOT_CHANGED/);
 let reads=0;
 await assert.rejects(()=>prepareLockedPair({...args,readSite:async()=>({...live,frontendBuild:++reads===1?'a':'b'})}),/LIVE_BASELINE_CHANGED/);
});

test('independently verify actual adopted ancestry and exact candidate before generating lock',async t=>{
 const web=fixture(t),api=fixture(t);
 const live={businessVersion:'stable',frontendBuild:'build',frontendSourceCommit:web.baseline,backendSourceCommit:api.baseline};
 for(const f of [web,api])f.git('update-ref','refs/remotes/origin/main',f.main);
 const args={plan:{frontend:web.plan,backend:{...api.plan,selections:[]}},frontendRepo:web.dir,backendRepo:api.dir,readSite:async()=>live};
 const prepared=await prepareLockedPair(args);
 const request={...args,releaseLock:prepared.releaseLock};
 await assert.rejects(()=>verifyAdoptedPair(request)); // candidate not adopted
 web.git('update-ref','refs/remotes/origin/main',prepared.frontend.integrationSha);
 const result=await verifyAdoptedPair(request);
 assert.deepEqual(result.releaseLock,prepared.releaseLock);
 assert.equal(result.state,'ADOPTED_SOURCE_VERIFIED_NOT_ACCEPTED');
 assert.equal(result.productionAuthorized,false);
 await assert.rejects(()=>verifyAdoptedPair({...request,releaseLock:{...request.releaseLock,frontendSha:web.patch}}),/ADOPTED_TREE_MISMATCH/);
 await assert.rejects(()=>verifyAdoptedPair({...request,releaseLock:{...request.releaseLock,backendSha:api.main}}),/UNCHANGED_SIDE_MUST_USE_BASELINE/);
});
test('bind exact private selection bytes to an independently supplied approval digest',()=>{
 const bytes=Buffer.from('{"frontend":{},"backend":{}}');
 const hash=createHash('sha256').update(bytes).digest('hex');
 assert.deepEqual(parseReviewedSelection(bytes,hash),{frontend:{},backend:{}});
 assert.throws(()=>parseReviewedSelection(bytes,'0'.repeat(64)),/APPROVED_SELECTION_DIGEST_MISMATCH/);
 assert.throws(()=>parseReviewedSelection(bytes,''),/INVALID_APPROVED_SELECTION_DIGEST/);
 assert.throws(()=>parseReviewedSelection(Buffer.concat([bytes,Buffer.from('\n')]),hash),/APPROVED_SELECTION_DIGEST_MISMATCH/);
});


// Historical real-source rehearsal: SH89 is identified by successful protected
// publication run 47682105173 (not by an assumed main version).
test('P0 #443 recipe can be reapplied to the published SH89 source without copying main bundles',async t=>{
 const baseline='87ce8d30a635abd31fb03101f8496a7a141c11a8';
 const recipeSha='d1279f003558b9fb7e1766bb303faf30f85ce91a';
 const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:64*1024*1024});
 const dir=mkdtempSync(join(tmpdir(),'freight-real-patch-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const {pathToFileURL}=await import('node:url');
 const recipePath=join(dir,'recipe.mjs');
 writeFileSync(recipePath,git('show',recipeSha+':release/p0-443-startup-fix.mjs'));
 const {patchStartup,patchStartupHtml}=await import(pathToFileURL(recipePath).href);
 for(const prefix of ['', 'test/']){
   const app=git('show',baseline+':'+prefix+'app.js');
   const html=git('show',baseline+':'+prefix+'index.html');
   const fixed=patchStartup(app),fixedHtml=patchStartupHtml(html);
   assert.notEqual(fixed,app);assert.notEqual(fixedHtml,html);
   assert.match(fixed,/function fqStartupRead/);assert.match(fixedHtml,/role="status"/);
   assert.throws(()=>patchStartup(fixed),/P0_443/);
   writeFileSync(join(dir,'app.mjs'),fixed);
   execFileSync(process.execPath,['--check',join(dir,'app.mjs')]);
 }
});


// Retained historical evidence for the first real isolated source candidate.
// The candidate commit is a parent of the integration history, not the
// development checkout. Test its bytes using a disposable detached worktree.
test('isolated SH90 P0 #443 candidate has only the reviewed patch and internally consistent generated assets',{timeout:120000},async t=>{
 const baseline='87ce8d30a635abd31fb03101f8496a7a141c11a8';
 const candidate='f04b50b74b158707753e28d4e94c23cb560ed943';
 const expected=['app.js','index.html','release/p0-443-startup-fix.mjs','test/app.js','test/build-info.json','test/business-process-model.json','test/index.html','test/process-map.html','test/processes/manifest.json','test/site-status.json','tests/p0-443-startup-browser.test.mjs','tests/p0-443-startup-fix.test.mjs'].sort();
 const git=(...args)=>execFileSync('git',args,{encoding:'utf8',maxBuffer:64*1024*1024}).trim();
 assert.equal(git('show','-s','--format=%P',candidate),baseline);
 assert.equal(git('rev-parse',candidate+'^{tree}'),'e8897df036311f42eeac6b5d2cbed6d2fed78d8b');
 assert.deepEqual(git('diff','--name-only',baseline,candidate).split('\n').sort(),expected);
 const dir=mkdtempSync(join(tmpdir(),'freight-sh90-candidate-')),checkout=join(dir,'source');
 try{
   git('worktree','add','--detach',checkout,candidate);
   const node=(...args)=>execFileSync(process.execPath,args,{cwd:checkout,encoding:'utf8',maxBuffer:64*1024*1024});
   node('--check','app.js');node('--check','test/app.js');
   node('scripts/stamp-staging-rc.mjs','--check');
   node('scripts/build-process-maps.mjs','--check');
   node('--test','tests/p0-443-startup-fix.test.mjs');
   assert.equal(git('-C',checkout,'status','--porcelain'),'');
 }finally{
   if(git('worktree','list','--porcelain').includes('worktree '+checkout))git('worktree','remove',checkout);
   rmSync(dir,{recursive:true,force:true});
 }
});
