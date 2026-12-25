import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {webcrypto,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const source=read('test/owner-registers-20261111.js');
test('exact dual-source and cache keys, zero scheduled network refresh',()=>{
 assert.equal(read('owner-registers-20261111.js'),source);
 const b=Buffer.from(source),sha=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex').slice(0,12);
 for(const p of ['index.html','test/index.html'])assert.ok(read(p).includes('owner-registers-20261111.js?v='+sha));
 assert.doesNotMatch(source,/\bsetInterval\(|pollLiveRegisters|meta=1|addEventListener\(['"](?:visibilitychange|focus|online)/);
 const handlers={},observers=[],win={},calls=[];
 win.addEventListener=(event,fn)=>handlers[event]=fn;
 const doc={documentElement:{},body:{},getElementById:()=>null,querySelector:()=>null,addEventListener:(event,fn)=>handlers[event]=fn};
 const ctx={document:doc,window:win,requestAnimationFrame:fn=>fn(),MutationObserver:class {constructor(fn){observers.push(fn)}observe(){}},fetch:(...a)=>{calls.push(a);throw Error('UNEXPECTED_NETWORK')},setInterval:()=>{throw Error('UNEXPECTED_INTERVAL')}};
 vm.runInNewContext(source,ctx);
 assert.equal(handlers.visibilitychange,undefined);
 assert.equal(handlers.focus,undefined);
 for(const f of observers)f();
 assert.deepEqual(calls,[]);
});
const block=(a,b)=>{const i=source.indexOf(a), j=source.indexOf(b,i);assert.ok(i>=0&&j>i);return source.slice(i,j)};
test('explicit register refresh checks digest and refreshes the normal work/execution data once',async()=>{
 const markdown='fixture',sha256=createHash('sha256').update(markdown).digest('hex'),calls=[];
 const c={loading:false,request:0,source:null,selected:()=> 'updates',paintArchive:()=>{},crypto:webcrypto,TextEncoder,
  fetch:async(path,init)=>{calls.push([path,init.cache]);return {ok:true,status:200,json:async()=>({ok:true,markdown,sha256})}},
  refreshWork:async()=>calls.push('work'),refreshExecution:async id=>calls.push('execution:'+id),locale:()=>0,words:[{}],el:()=>({})};
 const f=vm.runInNewContext(block('async function load(','let acceptanceRows=')+';load',c);
 await f('updates',{append(){throw Error('unexpected error')}});
 assert.deepEqual(calls,[['/api/engineering-registers?name=updates','no-store'],'work','execution:updates']);
 assert.equal(c.source.markdown,markdown);
});
test('explicit action sends one POST and follows up with reads; failure never replays mutation',async()=>{
 for(const success of [true,false]){
  const calls=[];
  const c={workBusy:'',workNotice:'',executionError:'',selected:()=> 'updates',document:{getElementById:()=>null},paintArchive(){},
   refreshWork:async()=>calls.push('work'),refreshExecution:async id=>calls.push('execution:'+id),
   fetch:async(u,init)=>{calls.push([u,init.method,JSON.parse(init.body)]);return {ok:success,status:success?200:409,json:async()=>success?{ok:true,transferred:true}:{ok:false,error:'CONFLICT'}}}};
  const run=vm.runInNewContext(block('async function executeRecordAction(','function drawWork(')+';executeRecordAction',c);
  const payload={action:'transfer',register:'updates',recordId:'SYNTHETIC'};
  if(success)await run(payload);else await assert.rejects(run(payload),/CONFLICT/);
  assert.deepEqual(calls,[['/api/owner-register-execution','POST',payload],'work','execution:updates']);assert.equal(c.workBusy,'');
 }
});

