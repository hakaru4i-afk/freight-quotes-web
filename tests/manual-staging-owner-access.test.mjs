import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=new URL('../test/manual-transport.js',import.meta.url);
const script=readFileSync(source,'utf8');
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
 const html=readFileSync(new URL('../test/manual/index.html',import.meta.url),'utf8');
 assert.doesNotMatch(html,/<base\b/i);assert.match(html,/src="\.\.\/manual-transport\.js/);assert.match(html,/href="\.\.\/style\.css/);assert.match(html,/manual-transport\.js/);assert.match(html,/manual-app\.js/);assert.match(html,/manual-chat\.js/);
 assert.doesNotMatch(html,/staging-transport-20261111\.js|portal-release-status-20261117\.js/);
 const app=readFileSync(new URL('../test/manual-app.js',import.meta.url),'utf8');
 for(const key of ['session','preview','bootstrap'])assert.ok(app.includes('freight-manual-staging-ibclzdkxiozbzmniiygv-'+key));
 assert.ok(!app.includes('freight-staging-ibclzdkxiozbzmniiygv-'));
 const chat=readFileSync(new URL('../test/manual-chat.js',import.meta.url),'utf8');
 assert.ok(!chat.includes('freight-production-ooclsrndeygojtofuyte-preview'));assert.ok(chat.includes('freight-manual-staging-ibclzdkxiozbzmniiygv-preview'));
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
