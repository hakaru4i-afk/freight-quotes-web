import test from 'node:test';import assert from 'node:assert/strict';import {fqStartupRead,fqStartupMessage,patchStartup,patchStartupHtml} from '../release/p0-443-startup-fix.mjs';
const ok=(path)=>Response.json(path==='/api/access'?{access:{role:'owner',permissions:['workspace.read'],owner:true}}:{role:'owner',authenticated:true});
const make=(statuses)=>{let calls=[];return {calls,fetcher:async(path,opts)=>{calls.push({path,opts});const value=statuses.shift();if(value==='network')throw new TypeError('network');if(value==='timeout')return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(new Error('abort')),{once:true}));if(value==='malformed')return new Response('not json');if(value==='invalid')return Response.json({});if(value===200)return ok(path);return new Response('',{status:value})}}};
const run=(path,f,extra={})=>fqStartupRead(path,{fetcher:f.fetcher,timeoutMs:15,pauseMs:1,...extra});
for(const path of ['/api/access','/api/session']){
 test(path+' success',async()=>{const f=make([200]);await run(path,f);assert.equal(f.calls.length,1);assert.equal(f.calls[0].opts.method,'GET');});
 for(const first of ['network','timeout',408,500,502,503,504,546])test(path+' recovers '+first,async()=>{const f=make([first,200]),logs=[];await run(path,f,{report:x=>logs.push(x)});assert.equal(f.calls.length,2);assert.equal(logs.length,2);});
 for(const first of [401,429,'malformed','invalid'])test(path+' does not retry '+first,async()=>{const f=make([first,200]);await assert.rejects(run(path,f));assert.equal(f.calls.length,1);});
 test(path+' bounded failures',async()=>{const f=make(['timeout','timeout',200]);await assert.rejects(run(path,f),{code:'TIMEOUT'});assert.equal(f.calls.length,2);});
}
test('access denial is never retried or converted into owner permission',async()=>{const f=make([403,200]);assert.deepEqual(await run('/api/access',f),{denied:true});assert.equal(f.calls.length,1);});
test('session denial fails closed',async()=>{const f=make([403,200]);await assert.rejects(run('/api/session',f),{code:'HTTP_403'});assert.equal(f.calls.length,1);});
test('parent cancellation prevents any retry',async()=>{const c=new AbortController(),f=make(['timeout',200]);const p=run('/api/session',f,{signal:c.signal,timeoutMs:100});c.abort();await assert.rejects(p,{code:'CANCELLED'});assert.equal(f.calls.length,1);});
test('write route rejected before fetch',async()=>{const f=make([200]);await assert.rejects(run('/api/auth',f),/NOT_ALLOWED/);assert.equal(f.calls.length,0);});
test('anonymous session is valid',async()=>{const body=await fqStartupRead('/api/session',{fetcher:async()=>Response.json({role:null,authenticated:false})});assert.equal(body.role,null)});
test('diagnostic messages distinguish errors and localize',()=>{assert.notEqual(fqStartupMessage({code:'NETWORK'}),fqStartupMessage({code:'TIMEOUT'}));assert.match(fqStartupMessage({code:'HTTP_503'},'en'),/503/);assert.match(fqStartupMessage({code:'DENIED'},'zh'),/权限/);});
test('static loading shell and duplicate patch rejection',()=>{const h=patchStartupHtml('<div id="root"></div>');assert.match(h,/role="status"/);assert.throws(()=>patchStartupHtml(h));});
test('bundle recipe refuses unknown or already changed source',()=>{assert.throws(()=>patchStartup('function Dy({children:i}){}function bf(){}'));});
test('recipe integrates guarded startup, retry control and denied state without editing unrelated code',()=>{
 const fixture='function ny(){let[i,c]=(0,qi.useState)(void 0);return(0,qi.useEffect)(()=>{let u=new AbortController;fetch("/api/session",{signal:u.signal});return()=>{}},[]),i===void 0?null:i}var ry="old";function Dy({children:i}){let[c,h]=ee.useState(void 0),[m,d]=ee.useState("");return ee.useEffect(()=>{let y=new AbortController;fetch("/api/access",{signal:y.signal});return()=>{}},[]),m?o("main",{children:[r("p",{children:ke(m)}),r(No,{})]}):c===void 0?null:i}function bf(){return "untouched"}';
 const patched=patchStartup(fixture);
 assert.ok(patched.includes(fqStartupRead.toString()));assert.ok(patched.includes(fqStartupMessage.toString()));assert.match(patched,/visibilitychange/);assert.match(patched,/accessDenied:c===null/);assert.match(patched,/i&&accessDenied\?/);assert.match(patched,/function bf\(\)\{return "untouched"\}$/);assert.doesNotThrow(()=>new Function(patched));assert.throws(()=>patchStartup(patched));
});
