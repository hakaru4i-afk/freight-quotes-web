import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../test/portal-feedback-center-20261107.js',import.meta.url),'utf8');
const segment=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b));
const code=segment('const packageWords=','const releaseStageKeys=')+segment('async function approveExactPackage(item){','async function runAction(payload){');
const item={id:'11111111-1111-1111-1111-111111111111'},requestId='22222222-2222-2222-2222-222222222222',origin='https://fixture.workers.dev',protocol='FREIGHT_OWNER_PACKAGE_WEBAUTHN_V1';
function fixture({owner=true,enabled=true,spoof=false,wrongRun=false,wrongOrigin=false,unknown=false,cancel=false}={}){
 let renderer=0;const listeners=new Map();const posts=[],requests=[],messages=[];
 const run={taskId:item.id,requestId,runId:123,runAttempt:1,stage:'awaiting-package-approval',status:'in_progress',deviceApprovalEnabled:enabled};
 const send=(type,from=popup,fromOrigin=origin,extra={})=>listeners.get('message')?.({source:from,origin:fromOrigin,data:{type,protocol,...extra}});
 const popup={closed:false,close(){this.closed=true;},location:{replace(url){messages.push(url);queueMicrotask(()=>{
  if(cancel){vm.runInContext('cancelPackageApproval.cancel()',ctx);send('freight-package-approval-ready-v1');return;}
  if(spoof)send('freight-package-approval-ready-v1',{},origin);
  send('freight-package-approval-ready-v1');
 });}},postMessage(data,destination){messages.push({data,destination});queueMicrotask(()=>{
  if(spoof){send('freight-package-approval-signature-v1',{},origin,{assertion:{fake:true}});send('freight-package-approval-signature-v1',popup,'https://evil.workers.dev',{assertion:{fake:true}});}
  send('freight-package-approval-signature-v1',popup,origin,{assertion:{signature:'fixture'}});
 });}};
 const ctx=vm.createContext({URL,Date,Set,Promise,Number,Object,AbortController,encodeURIComponent,setTimeout,clearTimeout,
  window:{open:()=>popup,addEventListener:(event,fn)=>{listeners.set(event,fn);},removeEventListener:event=>{listeners.delete(event);}},
  data:{owner},releaseRun:run,selected:item.id,busy:false,error:'',message:'',byLang:'ru',api:'/api/portal-feedback',
  submittedPackages:new Set(),cancelPackageApproval:null,releaseRequestId:/^[0-9a-f-]{36}$/,
  fetch:async url=>{requests.push(url);return {ok:true,json:async()=>({ok:true,taskId:item.id,requestId,runId:wrongRun?99:123,attempt:1,
   approvalUrl:(wrongOrigin?'https://evil.example.test':origin)+'/owner/approve-package',pin:{origin},pending:{request:{expiresAt:Date.now()+3000}}})};},
  apiCall:async(action,body)=>{posts.push({action,body});return {transportStatus:unknown?'submission_unknown':'signature_submitted',releaseAuthorized:false};},
  render:()=>{renderer++;},refreshReleaseProgress:async()=>{},item});
 vm.runInContext(code,ctx);return {ctx,posts,requests,messages,popup,listeners,call:()=>vm.runInContext('approveExactPackage(item)',ctx)};
}
test('approval button belongs to exact owner and enabled waiting run only',async()=>{
 for(const opts of [{owner:false},{enabled:false}]){const f=fixture(opts);await f.call();assert.equal(f.requests.length,0);assert.equal(f.posts.length,0);}
});
test('popup ignores wrong source and origin; only exact signed response is transported',async()=>{
 const f=fixture({spoof:true});await f.call();
 assert.equal(f.requests.length,1);assert.equal(f.posts.length,1);assert.equal(f.posts[0].body.assertion.signature,'fixture');
 assert.equal(f.posts[0].body.action,'signed_package_approval');assert.equal(f.posts[0].body.requestId,requestId);assert.equal(f.popup.closed,true);
 await f.call();assert.equal(f.posts.length,1);
});
for(const opt of ['wrongRun','wrongOrigin'])test(opt+' never opens signer origin or submits',async()=>{const f=fixture({[opt]:true});await f.call();assert.equal(f.posts.length,0);assert.equal(f.messages.length,0);});
test('unconfirmed transmission cannot automatically repeat',async()=>{const f=fixture({unknown:true});await f.call();await f.call();assert.equal(f.posts.length,1);assert.match(f.ctx.message,/не подтверждена/);});

test('explicit cancellation stops popup without polling or sending',async()=>{const f=fixture({cancel:true});await f.call();assert.equal(f.posts.length,0);assert.equal(f.listeners.size,0);assert.doesNotMatch(code,/\bsetInterval\s*\(/);assert.doesNotMatch(code,/addEventListener\(["'](?:focus|visibilitychange|online)["']/);});
