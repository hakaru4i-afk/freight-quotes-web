import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {runInNewContext} from 'node:vm';
const app = readFileSync(new URL('../test/app.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../test/index.html', import.meta.url), 'utf8');
const info = JSON.parse(readFileSync(new URL('../test/build-info.json', import.meta.url), 'utf8'));
const state = JSON.parse(readFileSync(new URL('../test/site-status.json', import.meta.url), 'utf8'));
test('Issue49 production is not modified by staging build', () => {
  assert.equal(info.environment, 'staging');
  assert.equal(info.projectRef, 'ibclzdkxiozbzmniiygv');
  assert.ok(state.stagingVerification.ownerAcceptance === 'PENDING');
  assert.equal(state.stagingVerification.production, 'NOT UPDATED');
  assert.match(info.servedAppBlobSha, /^[a-f0-9]{40}$/);
  const bytes=Buffer.from(app,'utf8');
  assert.equal(info.servedAppBlobSha,createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'));
  assert.equal(info.task2.frontendCandidateComponents['app.js'].sha256,createHash('sha256').update(bytes).digest('hex'));
  assert.ok(html.includes('./app.js?v=' + info.servedAppBlobSha.slice(0,12)), 'staging HTML must refer to the exact declared bundle');
});
test('bounded session request and cleanup are present', () => {
  const idx=app.indexOf('function ny({accessDenied=false}'),end=app.indexOf('var ry=',idx);
  assert.ok(idx>0&&end>idx);
  const s=app.slice(idx,end);
  assert.match(s,/fqStartupRead\("\/api\/session",\{signal:/);
  assert.match(s,/new AbortController/);
  assert.match(s,/\.abort\(\)/);
  assert.match(s,/i&&accessDenied\?/);
  const begin=app.indexOf('async function fqStartupRead('),finish=app.indexOf('function fqStartupMessage(',begin);
  assert.ok(begin>0&&finish>begin);
  const reader=app.slice(begin,finish);
  assert.match(reader,/timeoutMs=8000/);
  assert.match(reader,/maxAttempts=maxAttempts===1\?1:2/);
  assert.match(reader,/attempt<=maxAttempts/);
  assert.match(reader,/method:"GET"/);
  assert.match(reader,/finally\{clearTimeout\(timer\)/);
  assert.match(reader,/removeEventListener\("abort",cancel\)/);
  assert.match(reader,/path!=="\/api\/access"&&path!=="\/api\/session"/);
});

test('only bounded access monitor revalidates while visible; denial, identity and cleanup fail closed',async()=>{
 const idx=app.indexOf('function Dy({children:i})'),end=app.indexOf('function bf()',idx);
 assert.ok(idx>0&&end>idx);
 const s=app.slice(idx,end);
 assert.match(s,/read:options=>fqStartupRead\("\/api\/access"/);
 assert.match(s,/window\.freightAccess=null/);
 assert.match(s,/window\.addEventListener\("focus",revalidate\)/);
 assert.match(s,/window\.addEventListener\("storage",storage\)/);
 assert.match(s,/monitor\.stop\(\)/);
 assert.match(s,/window\.removeEventListener\("focus",revalidate\)/);
 assert.match(s,/window\.removeEventListener\("storage",storage\)/);
 assert.match(s,/accessDenied:c===null/);
 assert.doesNotMatch(s,/setInterval/);
 assert.match(app,/path==="\/api\/access"&&response.status===403\)return \{denied:true\}/);
 const start=app.indexOf("function fqAccessMonitor("),finish=app.indexOf("function Dy(",start);
 assert.ok(start>0&&finish>start);
 const monitor=runInNewContext(app.slice(start,finish)+";fqAccessMonitor",{AbortController});
 let now=0,visible=true,who="one",id=0;
 const timers=new Map(),calls=[],pending=[],events=[];
 const run=monitor({identity:()=>who,hidden:()=>!visible,now:()=>now,
  schedule:(fn,ms)=>{timers.set(++id,{fn,at:now+ms});return id;},cancel:key=>timers.delete(key),
  read:opts=>{calls.push(opts.maxAttempts);return new Promise(resolve=>pending.push({resolve,signal:opts.signal}));},
  verified:access=>events.push(["verified",access]),denied:(code,had)=>events.push(["denied",code,had])});
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const advance=async ms=>{now+=ms;for(const [key,t] of [...timers])if(t.at<=now){timers.delete(key);t.fn();}await flush();};
 const policy={role:"owner",permissions:["workspace.read"]};
 assert.deepEqual(calls,[2]);run.focus();assert.deepEqual(calls,[2]);pending[0].resolve({access:policy});await flush();
 assert.deepEqual(events,[["verified",policy]]);
 await advance(59999);run.focus();assert.deepEqual(calls,[2]);
 await advance(1);run.focus();assert.deepEqual(calls,[2,1]);
 pending[1].resolve({access:{...policy}});await flush();assert.equal(events.length,1,"unchanged permissions do not remount");
 visible=false;await advance(60000);assert.deepEqual(calls,[2,1]);
 visible=true;run.focus();assert.deepEqual(calls,[2,1,1]);
 pending[2].resolve({denied:true});await flush();assert.deepEqual(events.at(-1),["denied","DENIED",true]);
 run.focus();await advance(120000);assert.deepEqual(calls,[2,1,1]);assert.equal(timers.size,0);run.stop();
});
