import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import vm from 'node:vm';
const root=fileURLToPath(new URL('../',import.meta.url));
for(const dir of ['.','test']){
 test(dir+': carrier refresh is initial/explicit only, stale responses cannot reach a new identity',async()=>{
  const source=readFileSync(resolve(root,dir,'app.js'),'utf8');
  const start=source.indexOf('const issue124ReadInFlight=(0,Nt.useRef)(new Set),issue124LoadEpoch');
  const end=source.indexOf('async function G(',start);
  assert.ok(start>=0&&end>start);
  const responses=[],requests=[],listeners=new Map(),dashboard=[],bids=[],notifications=[];
  let cleanup;
  const window={freightAccess:{login:'carrier-a',role:'carrier'},addEventListener:(k,fn)=>listeners.set(k,fn),removeEventListener:(k,fn)=>{assert.equal(listeners.get(k),fn);listeners.delete(k)}};
  let timer=0,cleared=0;
  const ctx={window,fqCarrierScope:()=>JSON.stringify(window.freightAccess),AbortController,setTimeout,clearTimeout,Nt:{useRef:current=>({current}),useEffect:fn=>{cleanup=fn()}},fetch:(path)=>{requests.push(path);return new Promise(resolve=>responses.push(resolve))},setDashboard:x=>dashboard.push(x),A:x=>bids.push(x),R:x=>notifications.push(x),M(){},y(){},c(){},w(){},E(){},T(){},K(){},setInterval:(_fn,ms)=>{assert.equal(ms,1000);timer++;return timer},clearInterval:id=>{assert.equal(id,1);cleared++}};
  const helper=source.slice(source.indexOf("async function issue124ReadCarrierSnapshot"),source.indexOf("function issue124CarrierMatches"));
  vm.runInNewContext(helper+source.slice(start,end),ctx);
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(requests,['/api/carrier']);
  assert.deepEqual([...listeners.keys()],['freight-access-updated']);
  listeners.get('freight-access-updated')();
  assert.equal(requests.length,1);
  // A genuinely different explicitly authorized identity clears the old view.
  window.freightAccess={login:'carrier-b',role:'carrier'};
  listeners.get('freight-access-updated')();
  assert.equal(requests.length,2);
  assert.equal(dashboard.at(-1),null);
  responses[0]({ok:true,json:async()=>({dashboard:{version:1,items:[],counts:{},marker:'stale'},bids:['stale'],notifications:['stale']})});
  await flush();
  assert.equal(dashboard.some(x=>x?.marker==='stale'),false);
  responses[1]({ok:true,json:async()=>({dashboard:{version:1,items:[],counts:{},marker:'fresh'},bids:['fresh'],notifications:['fresh']})});
  await flush();
  assert.equal(dashboard.at(-1).marker,'fresh');
  assert.equal(bids.at(-1)[0],'fresh');
  // Same login with changed permissions invalidates already rendered data and
  // any in-flight response. A remount event must not start a duplicate read.
  window.freightAccess={login:'carrier-b',role:'carrier',permissions:['workspace.read']};
  listeners.get('freight-access-updated')({detail:{remount:true}});
  assert.equal(dashboard.at(-1),null);assert.equal(requests.length,2);
  // A change away from carrier clears the snapshot and performs no network read.
  window.freightAccess={login:'owner',role:'owner'};listeners.get('freight-access-updated')();
  assert.equal(dashboard.at(-1),null);assert.equal(requests.length,2);
  cleanup();assert.equal(cleared,1);assert.equal(listeners.size,0);
 });
 test(dir+': startup retains bounded helper with only isolated access revalidation',()=>{
  const source=readFileSync(resolve(root,dir,'app.js'),'utf8');
  const start=source.indexOf('function Dy({children:i})');
  const end=source.indexOf('m?o("main"',start);
  assert.ok(start>=0&&end>start);
  const access=source.slice(start,end);
  assert.ok(access.includes('fqStartupRead("/api/access"'));
  assert.ok(access.includes('window.freightAccess=null'));
  assert.ok(access.includes('monitor.stop()'));
  assert.ok(access.includes('window.addEventListener("focus",revalidate)'));
  assert.ok(access.includes('window.addEventListener("storage",storage)'));
  assert.doesNotMatch(access,/setInterval/);
  assert.ok(access.includes('setRevision(n=>n+1)'));
 });
}

// The actual JSX translation wrapper passes only its `original` props to the
// component. A denial must travel through that wrapper, not merely its outer props.
test('Staging initial 403 reaches wrapped session gate; preview only after verified Owner access',()=>{
 const source=readFileSync(resolve(root,'test','app.js'),'utf8');
 const dy=source.slice(source.indexOf('function Dy('),source.indexOf('function bf('));
 const wrapped=source.slice(source.indexOf('function u0('),source.indexOf('var o=r;'));
 const ny=source.slice(source.indexOf('function ny('),source.indexOf('var ry=',source.indexOf('function ny(')));
 const jsx=(type,props,key)=>({type,props,key});
 let access=null;const ctx={we:{jsx,Fragment:'Fragment'},Lm:'Translated',bd:()=>{},ee:{useState:()=>[],useEffect:()=>{},cloneElement:(node,p)=>({...node,props:{...node.props,...p}})},qi:{useState:()=>[],useEffect:()=>{}},location:{search:''},URLSearchParams,ke:x=>x,dn:'ru',fqStartupMessage:e=>e.code,No:()=>{},X0:()=>{},wd:()=>{},Ur:'/',kD:()=>{}};
 const api=vm.runInNewContext(wrapped+';var o=r;'+dy+ny+';({r,Dy,ny,u0})',ctx);
 const child=api.r(api.ny,{});
 ctx.ee.useState=(()=>{let n=0;return ()=>[n++%3===0?access:n%3===0?0:'',()=>{}]})();
 const denied=api.Dy({children:child}).props.original.children;
 assert.equal(denied[0],null,'unverified access cannot mount Owner preview');
 const sessionProps=api.u0(denied[1].props).props;
 assert.equal(sessionProps.accessDenied,true,'wrapped session gate must receive initial denial');
 ctx.qi.useState=(()=>{let n=0;return ()=>[n++%2===0?'owner':'',()=>{}]})();
 const alert=api.ny(sessionProps).props.original.children[0];
 assert.equal(alert.props.original.role,'alert');assert.equal(alert.props.original.children,'DENIED');
 access={role:'owner',owner:true,permissions:[]};
 const verified=api.Dy({children:child}).props.original.children;
 assert.ok(verified[0],'verified Owner can access preview');
 assert.equal(api.u0(verified[1].props).props.accessDenied,false);
});


for (const dir of ['.','test']) {
 test(dir+': accepted carrier retry refuses incomplete data and permanent denial, then retries only transient errors', async()=>{
  const source=readFileSync(resolve(root,dir,'app.js'),'utf8');
  const helper=source.slice(source.indexOf('async function issue124ReadCarrierSnapshot'),source.indexOf('function issue124CarrierMatches'));
  const read=vm.runInNewContext(helper+';issue124ReadCarrierSnapshot',{AbortController,setTimeout,clearTimeout});
  let calls=0;const delays=[];
  const response=(status,payload)=>({ok:status>=200&&status<300,status,json:async()=>payload});
  const payload=await read(async()=>{calls++;return calls===1?response(503,{error:'temporary'}):calls===2?response(200,{}):response(200,{bids:[],notifications:[]})},async ms=>delays.push(ms));
  assert.equal(calls,3);assert.deepEqual(delays,[250,500]);assert.deepEqual(payload.bids,[]);
  calls=0;delays.length=0;
  await assert.rejects(read(async()=>{calls++;return response(403,{error:'denied'})},async ms=>delays.push(ms)),e=>e.status===403);
  assert.equal(calls,1);assert.deepEqual(delays,[]);
 });
}

// A security monitor is distinct from business-data polling. It must stop on
// terminal startup/revalidation errors and on identity changes, not replay.
for (const dir of ['.','test']) {
 test(dir+': bounded access monitor revokes private view, detects identity changes, never overlaps or replays denial',async()=>{
  const source=readFileSync(resolve(root,dir,'app.js'),'utf8');
  const start=source.indexOf('function fqAccessMonitor('),end=source.indexOf('function Dy(',start);
  assert.ok(start>=0&&end>start,'missing bounded access monitor');
  const monitor=vm.runInNewContext(source.slice(start,end)+';fqAccessMonitor',{AbortController});
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  function harness(){
   let now=0,identity='session-A:preview-A',hidden=false,nextId=0;
   const timers=new Map(),calls=[],events=[],pending=[];
   const run=monitor({identity:()=>identity,hidden:()=>hidden,now:()=>now,
    schedule:(fn,ms)=>{const id=++nextId;timers.set(id,{fn,at:now+ms});return id},cancel:id=>timers.delete(id),
    read:options=>{calls.push(options.maxAttempts);return new Promise((resolve,reject)=>pending.push({resolve,reject,signal:options.signal}))},
    verified:(access,changed)=>events.push(['verified',access,changed]),denied:(code,hadAccess)=>events.push(['denied',code,hadAccess])});
   return {run,calls,events,pending,timers,identity:x=>identity=x,hidden:x=>hidden=x,advance:async ms=>{now+=ms;for(const [id,t] of [...timers])if(t.at<=now){timers.delete(id);t.fn()}await flush()}};
  }
  const h=harness();const owner={role:'owner',login:'owner',permissions:['workspace.read']};
  assert.deepEqual(h.calls,[2]);h.run.focus();assert.deepEqual(h.calls,[2]);h.pending[0].resolve({access:owner});await flush();
  assert.deepEqual(h.events,[['verified',owner,true]]);assert.equal(h.timers.size,1);
  h.run.focus();await h.advance(59999);assert.deepEqual(h.calls,[2]);
  await h.advance(1);assert.deepEqual(h.calls,[2,1]);h.run.focus();assert.deepEqual(h.calls,[2,1]);
  h.pending[1].resolve({access:{...owner}});await flush();assert.equal(h.events.length,1);
  h.hidden(true);await h.advance(60000);assert.deepEqual(h.calls,[2,1]);
  h.hidden(false);h.run.focus();assert.deepEqual(h.calls,[2,1,1]);
  h.pending[2].resolve({access:{...owner,permissions:['workspace.read','reports.read']}});await flush();assert.deepEqual(h.events.at(-1),['denied','ACCESS_CHANGED',true]);
  h.run.focus();await h.advance(600000);assert.deepEqual(h.calls,[2,1,1]);assert.equal(h.timers.size,0);
  const e=harness();e.pending[0].resolve({access:owner});await flush();await e.advance(60000);e.pending[1].resolve({denied:true});await flush();assert.deepEqual(e.events.at(-1),['denied','DENIED',true]);e.run.focus();await e.advance(600000);assert.deepEqual(e.calls,[2,1]);assert.equal(e.timers.size,0);
  const a=harness();a.pending[0].resolve({denied:true});await flush();a.run.focus();await a.advance(600000);assert.deepEqual(a.calls,[2]);assert.deepEqual(a.events,[['denied','DENIED',false]]);
  const b=harness();b.pending[0].resolve({access:owner});await flush();await b.advance(60000);b.identity('session-B:preview-A');b.run.focus();assert.equal(b.pending[1].signal.aborted,true);b.pending[1].resolve({access:owner});await flush();assert.deepEqual(b.events.at(-1),['denied','DENIED',true]);assert.equal(b.timers.size,0);
  const c=harness();c.pending[0].resolve({access:owner});await flush();await c.advance(60000);c.pending[1].reject(Object.assign(Error('offline'),{code:'NETWORK'}));await flush();assert.deepEqual(c.events.at(-1),['denied','NETWORK',true]);c.run.focus();assert.deepEqual(c.calls,[2,1]);assert.equal(c.timers.size,0);
  const d=harness();d.run.stop();assert.equal(d.pending[0].signal.aborted,true);d.pending[0].resolve({access:owner});await flush();assert.equal(d.events.length,0);assert.equal(d.timers.size,0);
 });
}

for(const dir of ['.','test']){
 test(dir+': startup retry policy permits one revalidation attempt and at most two startup attempts',async()=>{
  const source=readFileSync(resolve(root,dir,'app.js'),'utf8');
  const a=source.indexOf('async function fqStartupRead('),b=source.indexOf('function fqStartupMessage(',a);
  const read=vm.runInNewContext(source.slice(a,b)+';fqStartupRead',{AbortController,setTimeout,clearTimeout});
  let calls=0;const fetcher=async()=>{calls++;return {ok:false,status:503}};
  await assert.rejects(read('/api/access',{fetcher,pauseMs:0,maxAttempts:1}),e=>e.code==='HTTP_503');assert.equal(calls,1);
  calls=0;await assert.rejects(read('/api/access',{fetcher,pauseMs:0,maxAttempts:200}),e=>e.code==='HTTP_503');assert.equal(calls,2);
 });
}
