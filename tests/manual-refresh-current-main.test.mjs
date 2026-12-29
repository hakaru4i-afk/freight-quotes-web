import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import vm from 'node:vm';
const root=fileURLToPath(new URL('../',import.meta.url));
for(const dir of ['test']){
 test(dir+': carrier refresh is initial/explicit only, stale responses cannot reach a new identity',async()=>{
  const source=readFileSync(resolve(root,dir,'app.js'),'utf8');
  const start=source.indexOf('const issue124ReadInFlight=(0,Nt.useRef)(new Set),issue124LoadEpoch');
  const end=source.indexOf('async function G(',start);
  assert.ok(start>=0&&end>start);
  const responses=[],requests=[],listeners=new Map(),dashboard=[],bids=[],notifications=[];
  let cleanup;
  const window={freightAccess:{login:'carrier-a',role:'carrier'},addEventListener:(k,fn)=>listeners.set(k,fn),removeEventListener:(k,fn)=>{assert.equal(listeners.get(k),fn);listeners.delete(k)}};
  let timer=0,cleared=0;
  const ctx={window,Nt:{useRef:current=>({current}),useEffect:fn=>{cleanup=fn()}},fetch:(path)=>{requests.push(path);return new Promise(resolve=>responses.push(resolve))},setDashboard:x=>dashboard.push(x),A:x=>bids.push(x),R:x=>notifications.push(x),M(){},y(){},c(){},w(){},E(){},T(){},K(){},setInterval:(_fn,ms)=>{assert.equal(ms,1000);timer++;return timer},clearInterval:id=>{assert.equal(id,1);cleared++}};
  vm.runInNewContext(source.slice(start,end),ctx);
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
  responses[0]({ok:true,json:async()=>({dashboard:'stale',bids:['stale'],notifications:['stale']})});
  await flush();
  assert.equal(dashboard.includes('stale'),false);
  responses[1]({ok:true,json:async()=>({dashboard:'fresh',bids:['fresh'],notifications:['fresh']})});
  await flush();
  assert.equal(dashboard.at(-1),'fresh');
  assert.equal(bids.at(-1)[0],'fresh');
  // A change away from carrier clears the snapshot and performs no network read.
  window.freightAccess={login:'owner',role:'owner'};listeners.get('freight-access-updated')();
  assert.equal(dashboard.at(-1),null);assert.equal(requests.length,2);
  cleanup();assert.equal(cleared,1);assert.equal(listeners.size,0);
 });
 test(dir+': startup is bounded and storage events only check local identity',()=>{
  const source=readFileSync(resolve(root,dir,'app.js'),'utf8');
  const start=source.indexOf('function fqAccessMonitor(');
  const end=source.indexOf('m?o("main"',start);
  assert.ok(start>=0&&end>start);
  const access=source.slice(start,end);
  assert.match(access,/read\(\{signal:controller\.signal,maxAttempts:2\}\)/);
  assert.match(access,/fqStartupRead\("\/api\/access"/);
  assert.match(access,/window\.freightAccess=null/);
  assert.match(access,/controller\.abort\(\)/);
  assert.match(access,/monitor\.checkIdentity\(\)/);
  assert.doesNotMatch(access,/setInterval|setTimeout|addEventListener\(["'](?:focus|online|visibilitychange)["']/);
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
 ctx.ee.useState=(()=>{let n=0;return ()=>[n++%2===0?access:'',()=>{}]})();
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
