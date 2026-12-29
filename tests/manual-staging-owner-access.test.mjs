import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {attestCurrentManualPublication,attestSelectedManualPublication,captureManualPublication,manualAssetDigests,
 reviewManualStagingPromotion,verifyManualPackage,verifyManualPublication,verifyManualReleaseAssets,
 verifyServedAttestedManualAssets} from '../scripts/release/locked-qa-manual-staging.mjs';
import {auditPromotion} from '../scripts/release/production-promotion-audit.mjs';

const pages=process.env.FREIGHT_MANUAL_PAGES_DIR||fileURLToPath(new URL('..',import.meta.url));
const asset=name=>readFileSync(join(pages,'test',name));
const script=asset('manual-transport.js').toString('utf8');
function install(path='/freight-quotes-web/test/manual/'){
 const calls=[],origin='https://hakaru4i-afk.github.io',location={pathname:path,origin},document={baseURI:origin+path};
 const window={fetch:async(url,options)=>{calls.push({url,options});return {ok:true};}};
 vm.runInNewContext(script,{URL,Request,Headers,Promise,Error,window,location,document});
 return {window,calls};
}
const manual='https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api';
test('manual path only, never automatic QA or production root',()=>{
 assert.throws(()=>install('/freight-quotes-web/test/'),/MANUAL_STAGE_WRONG_PATH/);
 assert.throws(()=>install('/freight-quotes-web/'),/MANUAL_STAGE_WRONG_PATH/);
 assert.doesNotThrow(()=>install());
});
test('login forwards only to existing shared Staging; preserves method/body and blocks redirects',async()=>{
 const {window,calls}=install();
 const body=JSON.stringify({action:'login',login:'local-test-only',password:'synthetic-test-only'});
 await window.fetch('/api/auth',{method:'POST',body,headers:{'content-type':'application/json'}});
 assert.equal(calls.length,1);assert.equal(calls[0].url,manual+'/api/auth?forceFunctionRegion=eu-central-1');
 assert.equal(calls[0].options.body,body);assert.equal(calls[0].options.method,'POST');assert.equal(calls[0].options.redirect,'error');
 await window.fetch(manual+'/api/session?owner-check=1',{headers:{Authorization:'Bearer local-mock-token'}});
 assert.match(calls[1].url,/\/api\/session\?owner-check=1&forceFunctionRegion=eu-central-1$/);
});
test('preserve Request method and payload when region is attached',async()=>{
 const {window,calls}=install();const r=new Request(manual+'/api/auth',{method:'POST',body:'mock-body'});
 await window.fetch(r);assert.equal(calls[0].url.method,'POST');assert.equal(await calls[0].url.text(),'mock-body');
});
test('never send credentials to automated QA, Production, or untrusted hosts',async()=>{
 const {window,calls}=install();
 const authorization={headers:{Authorization:'Bearer mock'}};
 await assert.rejects(window.fetch('https://ibclzdkxiozbzmniiygv.supabase.co/functions/v1/freight-api-qa-rc20261110/api/auth',authorization),/NON_MANUAL_STAGING_API_BLOCKED/);
 await assert.rejects(window.fetch('https://ooclsrndeygojtofuyte.supabase.co/functions/v1/freight-api/api/auth',authorization),/PRODUCTION_API_BLOCKED/);
 await assert.rejects(window.fetch('https://example.invalid/leak',authorization),/MANUAL_STAGE_AUTH_DESTINATION_BLOCKED/);
 assert.equal(calls.length,0);
 await window.fetch('./style.css');assert.equal(calls.length,1);
});
test('manual HTML references separate scripts, never the QA transport; personal token namespace differs',()=>{
 const html=asset('manual/index.html').toString('utf8');
 assert.doesNotMatch(html,/<base\b/i);assert.match(html,/src="\.\.\/manual-transport\.js/);assert.match(html,/href="\.\.\/style\.css/);assert.match(html,/manual-transport\.js/);assert.match(html,/manual-app\.js/);assert.match(html,/manual-chat\.js/);
 assert.doesNotMatch(html,/staging-transport-20261111\.js|portal-release-status-20261117\.js/);
 const app=asset('manual-app.js').toString('utf8');
 for(const key of ['session','preview','bootstrap'])assert.ok(app.includes('freight-manual-staging-ibclzdkxiozbzmniiygv-'+key));
 assert.ok(!app.includes('freight-staging-ibclzdkxiozbzmniiygv-'));
 const chat=asset('manual-chat.js').toString('utf8');
 assert.ok(!chat.includes('freight-production-ooclsrndeygojtofuyte-preview'));assert.ok(chat.includes('freight-manual-staging-ibclzdkxiozbzmniiygv-preview'));
});

const canonicalApi='https://api.supabase.com/v1/projects/ibclzdkxiozbzmniiygv/functions/freight-api';
const publishedRoute='https://hakaru4i-afk.github.io/freight-quotes-web/test/manual/';
const providerMetadata={slug:'freight-api',status:'ACTIVE',id:'700d132a-6387-45fe-973a-3da077a2b65b',
 version:121,ezbr_sha256:'a'.repeat(64),verify_jwt:false,import_map:true};
const health={ok:true,environment:'staging',projectRef:'ibclzdkxiozbzmniiygv'};
const provider=(requests,metadata=providerMetadata,runtime=health)=>async(url,options)=>{
 requests.push(url);
 assert.equal(options.method,'GET');
 assert.equal(options.redirect,'error');
 if(url===canonicalApi){
  assert.equal(options.headers.Authorization,'Bearer synthetic-read-token');
  return Response.json(metadata);
 }
 assert.equal(url,manual+'/health?forceFunctionRegion=eu-central-1');
 assert.equal(options.headers.Authorization,undefined);
 return Response.json(runtime);
};
const readServed=async path=>asset(path==='test/manual/'?'manual/index.html':path.slice('test/'.length));

test('protected Manual publication binds packaged bytes, a recoverable prior page and unchanged canonical API',async()=>{
 const requests=[],servedPaths=[];
 const before=await captureManualPublication(pages,manualAssetDigests(pages),'synthetic-read-token',
  {fetcher:provider(requests)});
 verifyManualPackage(pages,pages,before);
 const after=await verifyManualPublication(pages,before,'synthetic-read-token',{
  fetcher:provider(requests),read:path=>{servedPaths.push(path);return readServed(path);}
 });
 assert.equal(after.url,publishedRoute);
 assert.equal(after.productionAuthorized,false);
 assert.equal(after.verifiedAssets,4);
 assert.equal(after.api.function,'freight-api');
 assert.equal(after.api.version,121);
 assert.deepEqual(servedPaths,['test/manual/','test/manual-transport.js','test/manual-app.js','test/manual-chat.js']);
 assert.equal(requests.length,4);
 assert.doesNotMatch(JSON.stringify(after),/synthetic-read-token|sessionToken|ownerAuthorized/);
});

test('Manual Staging attestation refuses missing rollback bytes, served drift and canonical API drift',async()=>{
 const fail=()=>assert.fail('unexpected provider read');
 await assert.rejects(captureManualPublication(pages,{},'synthetic-read-token',{fetcher:fail}),/ROLLBACK_ASSETS_REQUIRED/);
 const baseline=await captureManualPublication(pages,manualAssetDigests(pages),'synthetic-read-token',
  {fetcher:provider([])});
 assert.throws(()=>verifyManualPackage(pages,pages,{assets:{...baseline.assets,'test/manual-app.js':'b'.repeat(64)}}),/PACKAGE_PROOF_MISSING/);
 await assert.rejects(verifyManualPublication(pages,baseline,'synthetic-read-token',{
  fetcher:fail,read:async path=>path==='test/manual/'?Buffer.from('wrong'):readServed(path)
 }),/SERVED_ASSET_DRIFT:test\/manual\/index\.html/);
 await assert.rejects(verifyManualPublication(pages,baseline,'synthetic-read-token',{
  fetcher:provider([],{...providerMetadata,version:122}),read:readServed
 }),/API_CHANGED_DURING_PUBLICATION/);
 await assert.rejects(captureManualPublication(pages,manualAssetDigests(pages),'synthetic-read-token',{
  fetcher:provider([],providerMetadata,{...health,qaRun:'rc20261110'})
 }),/API_HEALTH_SCOPE_INVALID/);
});

test('standard re-attestation uses the protected Manual proof and requires complete source and API evidence',async t=>{
 const absent=mkdtempSync(join(tmpdir(),'manual-attestation-'));
 t.after(()=>rmSync(absent,{recursive:true,force:true}));
 const fail=()=>assert.fail('unexpected network read');
 assert.equal(await attestSelectedManualPublication(absent,undefined,undefined,{fetcher:fail,read:fail}),undefined);
 await assert.rejects(attestSelectedManualPublication(pages,undefined,undefined,{fetcher:fail,read:fail}),/PUBLICATION_PROOF_MISSING/);

 const original=await attestCurrentManualPublication(pages,'synthetic-read-token',{fetcher:provider([]),read:readServed});
 const requests=[];
 const observed=await attestSelectedManualPublication(pages,original,'synthetic-read-token',{fetcher:provider(requests),read:readServed});
 assert.deepEqual(observed,original);
 assert.equal(requests.length,2);
 await assert.rejects(attestSelectedManualPublication(pages,{...original,verifiedAssets:3},null,{fetcher:fail,read:fail}),/ATTESTATION_INVALID/);
 await assert.rejects(attestSelectedManualPublication(pages,{...original,assets:{'test/manual-app.js':original.assets['test/manual-app.js']}},null,{fetcher:fail,read:fail}),/SOURCE_DRIFT/);
 await assert.rejects(attestSelectedManualPublication(pages,original,'synthetic-read-token',{
  fetcher:provider([],{...providerMetadata,version:122}),read:readServed
 }),/API_CHANGED_DURING_PUBLICATION/);
 await assert.rejects(attestSelectedManualPublication(absent,original,null,{fetcher:fail,read:fail}),/PROOF_WITHOUT_SOURCE/);
 mkdirSync(join(absent,'test'));
 writeFileSync(join(absent,'test','manual-app.js'),'partial');
 await assert.rejects(attestSelectedManualPublication(absent,original,null,{fetcher:fail,read:fail}),/SOURCE_INCOMPLETE/);
});

test('release Manual assets require all attested bytes in the Staging namespace and recheck live readback',async()=>{
 const receipt=await attestCurrentManualPublication(pages,'synthetic-read-token',{fetcher:provider([]),read:readServed});
 const files=new Map(Object.keys(receipt.assets).map(name=>[name,readFileSync(join(pages,name))]));
 assert.doesNotThrow(()=>verifyManualReleaseAssets(files,receipt));
 assert.doesNotThrow(()=>verifyManualReleaseAssets(new Map(),undefined));
 for(const [path,bytes] of files){
  const root=path.slice('test/'.length);
  assert.throws(()=>verifyManualReleaseAssets(new Map([[root,bytes]]),undefined),
   {message:'MANUAL_STAGING_ASSET_AT_PRODUCTION_ROOT:'+root});
 }
 assert.throws(()=>verifyManualReleaseAssets(files,undefined),/PUBLICATION_PROOF_MISSING/);
 const incomplete=new Map(files);incomplete.delete('test/manual-chat.js');
 assert.throws(()=>verifyManualReleaseAssets(incomplete,receipt),/SOURCE_INCOMPLETE/);
 assert.throws(()=>verifyManualReleaseAssets(new Map([...files,['test/manual-chat.js',Buffer.from('drift')]]),receipt),/RELEASE_ASSET_DRIFT/);
 assert.throws(()=>verifyManualReleaseAssets(new Map([...files,['manual-app.js',files.get('test/manual-app.js')]]),receipt),/ASSET_AT_PRODUCTION_ROOT/);
 assert.throws(()=>verifyManualReleaseAssets(new Map([...files,['test/manual/new.html',Buffer.from('extra')]]),receipt),/RELEASE_PATH_UNREVIEWED/);
 assert.throws(()=>verifyManualReleaseAssets(files,{...receipt,api:{...receipt.api,function:'other'}}),/ATTESTATION_INVALID/);
 await verifyServedAttestedManualAssets(receipt,readServed);
 await assert.rejects(verifyServedAttestedManualAssets(receipt,async path=>path==='test/manual-chat.js'?Buffer.from('drift'):readServed(path)),/SERVED_ASSET_DRIFT/);
});

test('only the exact source-bound Manual scripts qualify as Staging-only',()=>{
 const html='test/manual/index.html';
 const files=new Map(Object.keys(manualAssetDigests(pages)).map(name=>[name,readFileSync(join(pages,name))]));
 files.set('test/other.js',Buffer.from('export const other = true;'));
 const ordinary=auditPromotion(new Map(),files);
 const scoped=reviewManualStagingPromotion(files,files,ordinary);
 assert.deepEqual(scoped.failures,[{path:'test/other.js',root:'other.js',reason:'MISSING_PRODUCTION_RUNTIME'}]);
 assert.equal(scoped.promoted.filter(finding=>finding.mode==='verified-manual-staging-only-source').length,3);
 assert.equal(scoped.status,'FAIL');
 const builtinIssue={path:'test/other.js',root:'other.js',reason:'DIVERGENT_ENVIRONMENT_RUNTIME_REQUIRES_FUNCTIONAL_REVIEW'};
 const withReview={...ordinary,failures:ordinary.failures.filter(finding=>finding.path!=='test/other.js'),review:[builtinIssue]};
 assert.equal(reviewManualStagingPromotion(files,files,withReview).status,'BLOCKED_DIVERGENT_RUNTIME');

 const rootCopy=new Map([...files,['manual-app.js',files.get('test/manual-app.js')]]);
 assert.equal(reviewManualStagingPromotion(rootCopy,rootCopy,ordinary),ordinary);
 const partial=new Map(files);partial.delete(html);
 assert.equal(reviewManualStagingPromotion(partial,partial,ordinary),ordinary);
 for(const [name,replacement] of [
  ['wrong location',text=>text.replace('../manual-app.js','../../manual-app.js')],
  ['wrong cache key',text=>text.replace(/manual-app\.js\?v=[a-f0-9]{12}/,'manual-app.js?v=000000000000')],
  ['inactive script',text=>text.replace(/<script type="module" src="\.\.\/manual-app\.js[^"]+"><\/script>/,'<!-- $& -->')],
  ['base override',text=>text.replace('</head>','<base href="https://example.invalid/"></head>')],
  ['unreviewed style markup',text=>text.replace('</style>','</style><style>body{display:none}</style>')],
 ]){
  const changed=new Map([...files,[html,Buffer.from(replacement(files.get(html).toString('utf8')))]]);
  assert.equal(reviewManualStagingPromotion(changed,changed,ordinary),ordinary,name);
 }
 for(const [path,source] of [
  ['global-view/view.mjs','import "../test/manual-chat.js";'],
  ['app.js','import "./test/manual\\u002dapp.js";'],
  ['test/portal-feedback-center-20261107.js','import "./manual-transport.js";'],
 ]){
  const dependency=new Map([...files,[path,Buffer.from(source)]]);
  assert.equal(reviewManualStagingPromotion(dependency,dependency,ordinary),ordinary,path);
 }
});

test('current Manual Staging verifier reads the live assets without a publication or rollback',async()=>{
 const requests=[];
 const receipt=await attestCurrentManualPublication(pages,'synthetic-read-token',{
  fetcher:provider(requests),read:readServed
 });
 assert.equal(receipt.verifiedAssets,4);
 assert.equal(requests.length,4);
 const workflow=readFileSync(new URL('../.github/workflows/locked-qa-staging.yml',import.meta.url),'utf8');
 const job=workflow.split('\n  qa-verify-manual-staging:\n')[1].split('\n  qa-prepare-owner-task-handoff:\n')[0];
 assert.match(job,/github\.ref_protected[\s\S]+github\.actor_id == '349383214'/);
 assert.match(job,/node scripts\/release\/locked-staging\.mjs verify-manual/);
 assert.doesNotMatch(job,/deploy-pages|:\s*write\b|rollback/);
});

test('manual navigation stays manual; only explicit GET/HEAD assets resolve from parent',async()=>{
 const {window,calls}=install();
 const origin='https://hakaru4i-afk.github.io',page=origin+'/freight-quotes-web/test/manual/';
 for(const fragment of ['#request-registry','?page=help','?ownerView=tasks#overview']){
  assert.equal(new URL(fragment,page).pathname,'/freight-quotes-web/test/manual/');
 }
 await window.fetch('./alignment-role-help.json?x=1');
 await window.fetch(page+'site-status.json',{cache:'no-store'});
 await window.fetch(new URL('protocol-font.ttf',page));
 assert.deepEqual(calls.map(c=>c.url),[origin+'/freight-quotes-web/test/alignment-role-help.json?x=1',origin+'/freight-quotes-web/test/site-status.json',origin+'/freight-quotes-web/test/protocol-font.ttf']);
 await assert.rejects(window.fetch('./site-status.json',{method:'POST'}),/MANUAL_STAGE_STATIC_METHOD_BLOCKED/);
 await assert.rejects(window.fetch('./site-status.json',{headers:{Authorization:'Bearer mock'}}),/MANUAL_STAGE_AUTH_DESTINATION_BLOCKED/);
 await window.fetch('./unknown.json');
 assert.equal(calls.at(-1).url,'./unknown.json');
});
