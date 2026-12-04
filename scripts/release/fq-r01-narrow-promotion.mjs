// Exact SH88 -> FQ-R01 source-promotion review. This is not browser QA,
// database cutover, backup evidence, release authorization or publication.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
export const fqFrontend='1ea6e81aa2557fe165af13d353891d4c124fdcdf';
export const fqBackend='fcde6f8915a788dc0548bcd013c6d0b120ec5b62';
const baselineFrontend='e39e3a0a710bee04a649e06932148426f3cc2a6a';
const baselineBackend='959a4e2878671add4c914c5838e5fc6f9c78cacc';
export const isFqNarrow=lock=>lock?.frontendSha===fqFrontend&&lock.backendSha===fqBackend;
const hashes={
 'app.js':['a3a2cb6315aca0215933529ed505d6d454ee9121','a3a2cb6315aca0215933529ed505d6d454ee9121'],
 'test/app.js':['a2dfb541d7823323f192ef4749c7f990e173887c','b690f87184710de14eeb7acfbb190369cb8f255f'],
 'index.html':['3e1dd47ccdaad903eab8465764bad072f0e4cc7a','b90a09cee655ec3a936d623baeb43cffd89242ac'],
 'test/index.html':['0c023aa74fc2e2f09b515d8bc6714a89be6ef6b0','971d51862e23e33036901c17508525c2d0c157e5'],
 'business-process-model.json':['6e48939e982ac0fdfdbe092981c20fdc6f493b25','8450881e6aed3809ba71606a209eed534c49d728'],
 'test/business-process-model.json':['8a2d722474deb2f1881130f1e3b67a8381eeee9d','a64a33b3bb06c598e087173d9f5eb381569f144a'],
 'process-map.html':['1396c4aff52d386247c6850825f0852bcb7c0f8f','74d507b28cd99ea6fc99d795f7a4d192874246b9'],
 'test/process-map.html':['3e77e1460a1273771812ab39fc44466b469e3bdc','34555a2c9c19e005a07771acc55e6e18eb1edd3f'],
 'processes/manifest.json':[null,'26b13431259f463c943f7eab0f79413241803c95'],
 'test/processes/manifest.json':['fba445ad7a1d6ad70f168ebecf4e9bcde9efd332','2344b75061e271914670ff451bc6549a977ebe74'],
 'task2-panel-sidebar-only-20261107.js':['73f989bb1c8fe548fea7926189b70c2c89485e76','0a989efbcfa6b4ec78b291208ced69df6b1e243a'],
 'test/task2-panel-sidebar-only-20261107.js':['ac771cfa54fde0eca85cf9fd47a569396cbb32a2','e27b3d0f22b436fd1ef9ecc0eb49932e08972007'],
 'task2-panel.js':[null,'0a989efbcfa6b4ec78b291208ced69df6b1e243a'],
 'test/task2-panel.js':['ac771cfa54fde0eca85cf9fd47a569396cbb32a2','e27b3d0f22b436fd1ef9ecc0eb49932e08972007'],
 'task2-i18n.js':['7fb40d45fee46447d4262f9b08f07f566bfbdb30','27b899ac821c537c661027f24bc083ecad55031a'],
 'test/task2-i18n.js':['784d55894f6bf6cb475cf6cc7e79b939c231db6c','66600f814448c651d916e9bfaacd6c3a6e674a64']
};
const rule='04.12, FQ-R01: при повторном выборе перевозчика текущее исполнение, трекинг, документы, акты и расчёты относятся только к текущему назначению; предыдущие назначения доступны Владельцу только для просмотра. Регистрационный номер сохраняется лишь в подтверждённой цепочке замены. История не переписывается. Защищённая приёмка и переход рабочей БД обязательны.';
const digest=s=>createHash('sha256').update(s).digest('hex');
const appNorm=s=>s.replace(/currentVersion:"[a-f0-9]{20}"/g,'currentVersion:"BUILD_ID"');
const htmlNorm=s=>s.replace(/(app\.js|task2-panel-sidebar-only-20261107\.js|task2-i18n\.js)\?v=[a-f0-9]+/g,'$1?v=HASH');
const mapNorm=s=>s.replace('<li>'+rule+'</li>','').replace(/SHA256 [a-f0-9]{16}/g,'SHA256 DIGEST');
export function reviewFqNarrowSource(source,lock,baseline,report){
 assert.ok(isFqNarrow(lock),'FQ_R01_NARROW_LOCK_MISMATCH');
 assert.equal(baseline.businessVersion,'SH-01.30.88 v');
 assert.equal(baseline.frontendSourceCommit,baselineFrontend);
 assert.equal(baseline.backendSourceCommit,baselineBackend);
 const git=(...args)=>execFileSync('git',['-C',source,...args],{encoding:'utf8',maxBuffer:32*1024*1024});
 assert.equal(git('rev-parse','HEAD').trim(),fqFrontend);
 assert.equal(git('status','--porcelain','--untracked-files=no').trim(),'');
 const paths=Object.keys(hashes);
 for(const p of paths){
  for(const [i,sha] of [baselineFrontend,fqFrontend].entries()){
   const row=git('ls-tree',sha,'--',p).trim();
   const expected=hashes[p][i];
   if(expected===null)assert.equal(row,'','FQ_R01_UNEXPECTED_BASE_ASSET:'+p);
   else assert.equal(row,'100644 blob '+expected+'\t'+p,'FQ_R01_ASSET_IDENTITY_CHANGED:'+p);
  }
 }
 const expected=paths.filter(p=>p.startsWith('test/')).sort();
 const actual=[...report.failures,...report.review].map(x=>x.path).sort();
 assert.deepEqual(actual,expected,'FQ_R01_UNKNOWN_PROMOTION_DIFFERENCE');
 assert.equal(report.changed,expected.length);
 assert.equal(report.promoted.length,0);
 const old=p=>git('show',baselineFrontend+':'+p),next=p=>git('show',fqFrontend+':'+p);
 const delta=p=>git('diff','--no-ext-diff','--unified=0',baselineFrontend,fqFrontend,'--',p).split('\n').filter(l=>/^[+-]/.test(l)&&!/^--- |^\+\+\+ /.test(l));
 for(const name of ['task2-panel-sidebar-only-20261107.js','task2-i18n.js']){
  assert.deepEqual(delta(name),delta('test/'+name),'FQ_R01_ENV_DELTA_MISMATCH:'+name);
 }
 assert.equal(next('app.js'),old('app.js'));
 assert.equal(appNorm(next('test/app.js')),appNorm(old('test/app.js')));
 for(const prefix of ['', 'test/']){
  assert.equal(next(prefix+'task2-panel.js'),next(prefix+'task2-panel-sidebar-only-20261107.js'));
  const html=next(prefix+'index.html');
  assert.equal(htmlNorm(html),htmlNorm(old(prefix+'index.html')));
  for(const name of ['app.js','task2-panel-sidebar-only-20261107.js','task2-i18n.js']){
   const matches=[...html.matchAll(new RegExp(name.replaceAll('.','\\.')+'\\?v=([a-f0-9]+)','g'))];
   assert.equal(matches.length,1);
   assert.ok(matches[0][1].length>=12&&hashes[prefix+name][1].startsWith(matches[0][1]),'FQ_R01_STALE_CACHE:'+prefix+name);
  }
  const model=JSON.parse(next(prefix+'business-process-model.json'));
  const previous=JSON.parse(old(prefix+'business-process-model.json'));
  assert.deepEqual(model.decisions,[...previous.decisions,rule]);
  assert.equal(model.fqR01Candidate.backendSourceCommit,fqBackend);
  assert.equal(model.fqR01Candidate.baseFrontendCommit,baselineFrontend);
  assert.equal(model.fqR01Candidate.sourceVerification,'PENDING_NEW_PAIR_ACCEPTANCE');
  assert.equal(mapNorm(next(prefix+'process-map.html')),mapNorm(old(prefix+'process-map.html')));
  assert.ok(next(prefix+'process-map.html').includes('<li>'+rule+'</li>'));
  const manifest=JSON.parse(next(prefix+'processes/manifest.json'));
  assert.deepEqual(manifest.modelSnapshot,model);
  assert.equal(manifest.modelSha256,digest(JSON.stringify(model)));
  assert.ok(next(prefix+'process-map.html').includes('SHA256 '+manifest.modelSha256.slice(0,16)));
  for(const path of manifest.files){
   assert.ok(!path.startsWith('/')&&!path.split('/').includes('..'));
   assert.ok(git('ls-tree',fqFrontend,'--',prefix+path).trim(),'FQ_R01_MISSING_MAP_ASSET:'+prefix+path);
  }
 }
 return {status:'PASS_EXACT_FQ_R01_SOURCE_CONTRACT',changed:report.changed,failures:[],review:[],promoted:expected.map(path=>({path,root:path.slice(5),mode:'reviewed-exact-environment-specific-delta'})),browserAcceptanceCertified:false,productionAuthorized:false};
}
