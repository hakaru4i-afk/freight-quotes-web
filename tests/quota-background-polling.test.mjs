import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {setImmediate} from 'node:timers/promises';
import vm from 'node:vm';
import {variants,patchSource} from '../scripts/release/quota-background-polling.mjs';

function deferred(){let resolve,reject;const promise=new Promise((res,rej)=>{resolve=res;reject=rej});return {promise,resolve,reject}}
function events(){
 const map=new Map();return {addEventListener(type,fn){const list=map.get(type)||new Set();list.add(fn);map.set(type,list)},removeEventListener(type,fn){map.get(type)?.delete(fn)},emit(type){for(const fn of [...(map.get(type)||[])])fn({type})},count(){return [...map.values()].reduce((s,x)=>s+x.size,0)}}
}
function fixture(){
 const doc=Object.assign(events(),{hidden:true}),window=Object.assign(events(),{freightAccess:{login:'a',role:'carrier'},freightPreviewKey:'preview'}),timers=new Map(),requests=[],posts=[],updates=[],bag=new Map();
 let sequence=0,session='synthetic-session-a';
 const fetchCall=(path,init)=>{const p=deferred();if(init?.method==='POST')posts.push({...p,path});else requests.push(p);return p.promise};
 const sandbox={window,document:doc,sessionStorage:{getItem:k=>bag.get(k)||null},qm:{get:()=>session},Date,fetch:fetchCall,issue124ReadCarrierSnapshot:fetchCall,Ze:fetchCall,setInterval(fn,ms){const id=++sequence;timers.set(id,{fn,ms});return id},clearInterval(id){timers.delete(id)}};
 const tick=(ms)=>{for(const timer of [...timers.values()])if(timer.ms===ms)timer.fn()};
 const cleanupCheck=()=>assert.deepEqual([window.count(),doc.count(),timers.size],[0,0,0]);
 return {doc,window,bag,timers,requests,posts,updates,sandbox,tick,cleanupCheck,setSession:v=>{session=v}}
}
const turn=()=>setImmediate();
const result=(n)=>({notifications:[{id:n}],bids:[n],dashboard:{version:1,items:[],counts:{}},token:'synthetic-test'});
const wrap=(n,variant)=>variant==='locked'?result(n):{ok:true,json:async()=>result(n)};
function mountCarrier(s,source,mutations=false){
 let cleanup;
 Object.assign(s.sandbox,{Nt:{useRef:current=>({current}),useEffect(fn){cleanup=fn()}},setDashboard:v=>s.updates.push(['dashboard',v]),A:v=>s.updates.push(['bids',v]),R:v=>s.updates.push(['notifications',v]),M:v=>s.updates.push(['token',v]),y:v=>s.updates.push(['time',v]),c:v=>s.updates.push(['selection',v]),w:v=>s.updates.push(['policy',v]),E:v=>s.updates.push(['error',v]),T:v=>s.updates.push(['loading',v]),K:()=>{},X:v=>s.updates.push(['mutationBusy',v]),W:v=>s.updates.push(['mutationField',v]),I:v=>s.updates.push(['mutationReason',v]),V:'synthetic reason'});
 const a=source.indexOf('const issue124ReadInFlight=(0,Nt.useRef)(new Set)'),b=source.indexOf(mutations?'function ne(){Mr("carrier-requests-and-quotes.xlsx"':'async function G(x,re=!1)',a);
 assert.ok(a>0&&b>a);vm.runInNewContext(source.slice(a,b),s.sandbox);return cleanup;
}
const paths=['app.js','test/app.js'];
for(const variant of ['main'])for(const path of paths){
 const source=readFileSync(new URL('../'+path,import.meta.url),'utf8');
 test(variant+' '+path+' carrier background / visible / overlap / epoch / cleanup',async()=>{
  const s=fixture(),cleanup=mountCarrier(s,source);
  assert.deepEqual([...s.timers.values()].map(t=>t.ms).sort((a,b)=>a-b),[1000,30000]);
  s.tick(30000);s.tick(30000);s.window.emit('focus');s.doc.emit('visibilitychange');assert.equal(s.requests.length,0);
  s.doc.hidden=false;s.doc.emit('visibilitychange');assert.equal(s.requests.length,1);
  s.window.emit('focus');s.tick(30000);assert.equal(s.requests.length,1);
  s.requests[0].resolve(wrap('a',variant));await turn();
  assert.ok(s.updates.some(([key,v])=>key==='bids'&&v.includes('a')));
  s.tick(30000);assert.equal(s.requests.length,2);
  s.window.freightAccess={login:'b',role:'carrier'};s.window.emit('freight-access-updated');assert.equal(s.requests.length,3);
  s.requests[1].resolve(wrap('stale',variant));await turn();
  assert.ok(!s.updates.some(([key,v])=>key==='bids'&&v.includes('stale')));
  s.requests[2].resolve(wrap('b',variant));await turn();assert.ok(s.updates.some(([key,v])=>key==='bids'&&v.includes('b')));
  s.doc.hidden=true;s.tick(30000);assert.equal(s.requests.length,3);
  s.doc.hidden=false;s.window.emit('focus');assert.equal(s.requests.length,4);
  const n=s.updates.length;cleanup();s.cleanupCheck();s.requests[3].resolve(wrap('after-cleanup',variant));await turn();
  assert.equal(s.updates.length,n);
  s.tick(30000);s.window.emit('focus');assert.equal(s.requests.length,4);
 });
 test(variant+' '+path+' carrier real successful G/ce/he coalesce one fresh post-mutation GET even if hidden',async()=>{
  const s=fixture(),cleanup=mountCarrier(s,source,true);
  s.doc.hidden=false;s.doc.emit('visibilitychange');assert.equal(s.requests.length,1);
  const finished=[];
  const actions=['G','ce','he'].map(name=>s.sandbox[name]('synthetic-order').then(()=>finished.push(name)));
  assert.deepEqual(s.posts.map(p=>p.path),['/api/decline','/api/carrier','/api/request-status']);
  s.doc.hidden=true;
  for(const p of s.posts)p.resolve({ok:true,json:async()=>({ok:true})});
  await turn();assert.equal(s.requests.length,1);assert.equal(finished.length,0);
  s.tick(30000);assert.equal(s.requests.length,1);
  s.requests[0].resolve(wrap('pre-mutation',variant));await turn();
  assert.equal(s.requests.length,2);assert.equal(finished.length,0);
  assert.ok(!s.updates.some(([key,v])=>key==='bids'&&v.includes('pre-mutation')));
  s.requests[1].resolve(wrap('after-mutations',variant));await Promise.all(actions);
  assert.deepEqual(finished.sort(),['G','ce','he']);
  assert.ok(s.updates.some(([key,v])=>key==='bids'&&v.includes('after-mutations')));
  s.tick(30000);assert.equal(s.requests.length,2);cleanup();s.cleanupCheck();
 });
 test(variant+' '+path+' carrier rejects stale session or preview and cancels queued old scope refresh',async()=>{
  const s=fixture(),cleanup=mountCarrier(s,source);
  s.doc.hidden=false;s.doc.emit('visibilitychange');assert.equal(s.requests.length,1);
  let queued=s.sandbox.de(true);
  s.setSession('synthetic-session-b');s.requests[0].resolve(wrap('old-session',variant));await queued;await turn();
  assert.equal(s.requests.length,1);assert.ok(!s.updates.some(([key,v])=>key==='bids'&&v.includes('old-session')));
  s.window.emit('focus');assert.equal(s.requests.length,2);
  s.bag.set('preview','synthetic-preview-b');s.requests[1].resolve(wrap('old-preview',variant));await turn();
  assert.ok(!s.updates.some(([key,v])=>key==='bids'&&v.includes('old-preview')));
  s.window.emit('focus');assert.equal(s.requests.length,3);
  queued=s.sandbox.de(true);cleanup();s.cleanupCheck();s.requests[2].resolve(wrap('old-unmounted',variant));await queued;await turn();
  assert.equal(s.requests.length,3);assert.ok(!s.updates.some(([key,v])=>key==='bids'&&v.includes('old-unmounted')));
 });
 test(variant+' '+path+' carrier old successful or failed POST cannot refresh or set UI after session switch / unmount',async()=>{
  const s=fixture(),cleanup=mountCarrier(s,source,true);
  const old=Promise.all(['G','ce','he'].map(name=>s.sandbox[name]('old-order')));
  assert.equal(s.posts.length,3);s.setSession('synthetic-session-b');s.bag.set('preview','synthetic-preview-b');
  let n=s.updates.length;
  s.posts[0].resolve({ok:true,json:async()=>({ok:true})});
  s.posts[1].resolve({ok:true,json:async()=>({ok:true})});
  s.posts[2].resolve({ok:false,json:async()=>({error:'synthetic failure'})});
  await old;assert.equal(s.requests.length,0);assert.equal(s.updates.length,n);
  const later=Promise.all(['G','ce','he'].map(name=>s.sandbox[name]('new-order')));
  assert.equal(s.posts.length,6);
  cleanup();s.cleanupCheck();n=s.updates.length;
  for(const p of s.posts.slice(3))p.resolve({ok:true,json:async()=>({ok:true})});
  await later;assert.equal(s.requests.length,0);assert.equal(s.updates.length,n);
 });
 test(variant+' '+path+' badge background / visible / coalesced update / epoch / preview / cleanup',async()=>{
  const s=fixture();let a=source.indexOf('function Xy({role:i})'),b=source.indexOf('function fd({role:i,claims:c=!1})',a),snippet=source.slice(a,b);
  assert.ok(snippet.includes(variants[variant][1].after));
  const counts=[];Object.assign(s.sandbox,{i:'carrier',h:n=>counts.push(n)});
  const setup=vm.runInNewContext('('+variants[variant][1].after+')',s.sandbox);
  const cleanup=setup();
  assert.deepEqual([...s.timers.values()].map(t=>t.ms),[30000]);
  s.tick(30000);s.window.emit('transport-updated');s.window.emit('focus');s.doc.emit('visibilitychange');assert.equal(s.requests.length,0);
  s.doc.hidden=false;s.doc.emit('visibilitychange');assert.equal(s.requests.length,1);
  s.window.emit('focus');s.tick(30000);assert.equal(s.requests.length,1);
  s.window.emit('transport-updated');s.window.emit('transport-updated');assert.equal(s.requests.length,1);
  const items=(n)=>({items:Array.from({length:n},()=>({execution:{stage:'claim'}}))});
  s.requests[0].resolve(items(2));await turn();assert.equal(s.requests.length,2);assert.deepEqual(counts,[2]);
  s.window.freightAccess={login:'b',role:'carrier'};s.window.emit('freight-access-updated');assert.deepEqual(counts,[2,0]);assert.equal(s.requests.length,2);
  s.requests[1].resolve(items(9));await turn();assert.deepEqual(counts,[2,0]);assert.equal(s.requests.length,3);
  s.requests[2].resolve(items(3));await turn();assert.deepEqual(counts,[2,0,3]);
  s.tick(30000);assert.equal(s.requests.length,4);s.bag.set('preview','other-synthetic');s.requests[3].resolve(items(10));await turn();
  assert.deepEqual(counts,[2,0,3]);s.doc.hidden=true;s.tick(30000);assert.equal(s.requests.length,4);
  s.doc.hidden=false;s.window.emit('focus');assert.equal(s.requests.length,5);
  assert.deepEqual(counts,[2,0,3,0]);s.setSession('synthetic-session-new');s.window.emit('focus');
  s.requests[4].resolve(items(11));await turn();assert.equal(s.requests.length,6);assert.deepEqual(counts,[2,0,3,0,0]);cleanup();s.cleanupCheck();
  s.requests[5].resolve(items(12));await turn();assert.deepEqual(counts,[2,0,3,0,0]);s.tick(30000);assert.equal(s.requests.length,6);
 });
 test(variant+' '+path+' exact source scope not repeatable',()=>{
  for(const {before,after} of variants[variant]){assert.equal(source.split(after).length,2);assert.equal(source.includes(before),false);}
  assert.throws(()=>patchSource(source,variant,path),/QUOTA_SOURCE_BLOB_MISMATCH/);
 });
}

