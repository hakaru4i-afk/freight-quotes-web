import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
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
  assert.match(reader,/attempt<=2/);
  assert.match(reader,/method:"GET"/);
  assert.match(reader,/finally\{clearTimeout\(timer\)/);
  assert.match(reader,/removeEventListener\("abort",cancel\)/);
  assert.match(reader,/path!=="\/api\/access"&&path!=="\/api\/session"/);
});
test('initial access read is non-overlapping, preserves 403 and never polls', () => {
  const idx=app.indexOf('function Dy({children:i})'),end=app.indexOf('function bf()',idx);
  assert.ok(idx>0&&end>idx);
  const s=app.slice(idx,end);
  assert.match(s,/if\(!g\|\|u\|\|\(document\.hidden&&N!==null&&event\?\.type!=="focus"\)\)return;/);
  // Preserve the actual mounted/in-flight guard; no focus or interval initiates another read.
  const predicate=s.match(/async function w\(event\)\{if\((.*?)\)return;/)?.[1];
  assert.ok(predicate);
  const blocked=new Function('g','u','document','N','event','return '+predicate);
  for(const [mounted,busy,hidden,prior,event,expected] of [
    [true,false,true,'verified',undefined,true],
    [true,false,true,'verified',{type:'visibilitychange'},true],
    [true,false,true,'verified',{type:'focus'},false],
    [true,true,true,'verified',{type:'focus'},true],
    [false,false,false,'verified',{type:'focus'},true],
    [true,false,false,'verified',undefined,false],
    [true,false,true,null,undefined,false],
  ])assert.equal(Boolean(blocked(mounted,busy,{hidden},prior,event)),expected);
  assert.match(s,/fqStartupRead\("\/api\/access",\{signal:/);
  assert.match(app,/path==="\/api\/access"&&response.status===403\)return \{denied:true\}/);
  assert.match(s,/R.denied/);
  assert.match(s,/let revoked=N==="REVOKED"\|\|\(N!==null&&N!=="DENIED"\)/);
  assert.match(s,/N=revoked\?"REVOKED":"DENIED",window\.freightAccess=null,h\(null\),d\(revoked\?fqStartupMessage\(\{code:"DENIED"\},dn\):""\)/);
  assert.match(s,/window.freightAccess=null/);
  assert.match(s,/T!==N/);
  assert.match(s,/w\(\);return\(\)=>\{g=!1,y&&y\.abort\(\)\}/);
  assert.doesNotMatch(s,/setInterval|addEventListener\("(?:visibilitychange|focus|online)"/);
  assert.match(s,/\.abort\(\)/);
  assert.match(s,/accessDenied:c===null,key:c===null\?"anonymous":"verified"/);
});
