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
 const doc=Object.assign(events(),{hidden:true}),window=Object.assign(events(),{freightAccess:{login:'a',role:'carrier'},freightPreviewKey:'preview'}),timers=new Map(),requests=[],updates=[],bag=new Map();
 let sequence=0;
 const fetchCall=()=>{const p=deferred();requests.push(p);return p.promise};
 const sandbox={window,document:doc,sessionStorage:{getItem:k=>bag.get(k)||null},Date,fetch:fetchCall,issue124ReadCarrierSnapshot:fetchCall,Ze:fetchCall,setInterval(fn,ms){const id=++sequence;timers.set(id,{fn,ms});return id},clearInterval(id){timers.delete(id)}};
 const tick=(ms)=>{for(const timer of [...timers.values()])if(timer.ms===ms)timer.fn()};
 const cleanupCheck=()=>assert.deepEqual([window.count(),doc.count(),timers.size],[0,0,0]);
 return {doc,window,bag,timers,requests,updates,sandbox,tick,cleanupCheck}
}
const turn=()=>setImmediate();
const result=(n)=>({notifications:[{id:n}],bids:[n],dashboard:{version:1,items:[],counts:{}},token:'synthetic-test'});
const wrap=(n,variant)=>variant==='locked'?result(n):{ok:true,json:async()=>result(n)};
const paths=['app.js','test/app.js'];
for(const variant of ['main'])for(const path of paths){
 const source=readFileSync(new URL('../'+path,import.meta.url),'utf8');
 test(variant+' '+path+' carrier background / visible / overlap / epoch / cleanup',async()=>{
  const s=fixture();let cleanup;
  Object.assign(s.sandbox,{Nt:{useRef:current=>({current}),useEffect(fn){cleanup=fn()}},setDashboard:v=>s.updates.push(['dashboard',v]),A:v=>s.updates.push(['bids',v]),R:v=>s.updates.push(['notifications',v]),M:v=>s.updates.push(['token',v]),y:v=>s.updates.push(['time',v]),c:v=>s.updates.push(['selection',v]),w:v=>s.updates.push(['policy',v]),E:v=>s.updates.push(['error',v]),T:v=>s.updates.push(['loading',v]),K:()=>{}});
  const a=source.indexOf('const issue124ReadInFlight=(0,Nt.useRef)(new Set)'),b=source.indexOf('async function G(x,re=!1)',a);
  assert.ok(a>0&&b>a);
  vm.runInNewContext(source.slice(a,b),s.sandbox);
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
  s.doc.hidden=false;s.window.emit('focus');assert.equal(s.requests.length,5);cleanup();s.cleanupCheck();
  s.requests[4].resolve(items(11));await turn();assert.deepEqual(counts,[2,0,3]);s.tick(30000);assert.equal(s.requests.length,5);
 });
 test(variant+' '+path+' exact source scope not repeatable',()=>{
  for(const {before,after} of variants[variant]){assert.equal(source.split(after).length,2);assert.equal(source.includes(before),false);}
  assert.throws(()=>patchSource(source,variant,path),/QUOTA_SOURCE_BLOB_MISMATCH/);
 });
}

