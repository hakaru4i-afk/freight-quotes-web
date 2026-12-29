import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const list='/api/transport-applications';
function setup(file){
 const source=readFileSync(new URL('../'+file,import.meta.url),'utf8');
 const start=source.indexOf('const freightReadFlights=new Map();');
 const end=source.indexOf('window.fetch=async',start);
 assert.ok(start>=0&&end>start);
 const run=vm.runInNewContext(source.slice(start,end)+';freightReadRequest');
 const calls=[];
 const request=(url,init)=>new Promise((resolve,reject)=>calls.push({url,init,resolve,reject}));
 const read=(path=list,init={},token='test-A',preview='',url=path)=>run(path,init,new Headers({...token&&{authorization:'Bearer '+token},...preview&&{'x-freight-preview-login':preview}}),url,request);
 const respond=(idx,value={n:idx})=>calls[idx].resolve(Response.json(value));
 return {read,calls,respond};
}
for(const file of ['app.js','test/app.js']){
 test(file+' concurrent reads share only the in-flight response; subsequent reads always go to backend',async()=>{
  const {read,calls,respond}=setup(file); const a=read(),b=read();assert.equal(calls.length,1);respond(0);assert.deepEqual(await (await a).json(),{n:0});assert.deepEqual(await (await b).json(),{n:0});
  const c=read();assert.equal(calls.length,2);respond(1);await c;
 });
 test(file+' tokens, preview identities, regional URLs, and explicit options never mix',async()=>{
  const {read,calls,respond}=setup(file);const promises=[read(),read(list,{},'test-B'),read(list,{},'test-A','preview'),read(list,{},'test-A','','different-region'),read(list,{signal:new AbortController().signal}),read(list,{},''),read('/api/carrier')];assert.equal(calls.length,promises.length);calls.forEach((_,i)=>respond(i));await Promise.all(promises);
 });
 test(file+' reads overlapping a write do not share, and no mutations are merged',async()=>{
  const {read,calls,respond}=setup(file);const a=read(),w=read(list,{method:'POST'}),w2=read(list,{method:'POST'}),b=read(),c=read();assert.equal(calls.length,5);respond(1);respond(2);await Promise.all([w,w2]);const d=read();assert.equal(calls.length,6);[0,3,4,5].forEach(i=>respond(i));await Promise.all([a,b,c,d]);
 });
 test(file+' rejection clears in-flight state and does not retry',async()=>{
  const {read,calls,respond}=setup(file);const a=read(),b=read();const settled=Promise.allSettled([a,b]);calls[0].reject(new Error('offline'));assert.deepEqual((await settled).map(x=>x.status),['rejected','rejected']);assert.equal(calls.length,1);const c=read();respond(1);await c;assert.equal(calls.length,2);
 });
}

