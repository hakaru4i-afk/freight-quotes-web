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
 test(dir+': startup retains bounded existing access helper with no interval or focus refresh',()=>{
  const source=readFileSync(resolve(root,dir,'app.js'),'utf8');
  const start=source.indexOf('function Dy({children:i})');
  const end=source.indexOf('m?o("main"',start);
  assert.ok(start>=0&&end>start);
  const access=source.slice(start,end);
  assert.ok(access.includes('await fqStartupRead("/api/access"'));
  assert.ok(access.includes('window.freightAccess=null'));
  assert.ok(access.includes('y&&y.abort()'));
  assert.doesNotMatch(access,/setInterval|addEventListener/);
 });
}
