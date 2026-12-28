import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {attestCurrentManualPublication,captureManualPublication,manualAssetDigests,
 verifyManualPackage,verifyManualPublication} from '../scripts/release/locked-qa-manual-staging.mjs';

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
