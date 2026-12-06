import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {inspectInherited} from '../scripts/release/a04-inherited-review.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const fixture=()=>{
 const bodies=new Map(),add=s=>{const b=Buffer.from(s),id=createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');bodies.set(id,b);return '100644:'+id;};
 const before=new Map([['app.js',add('root')],['test/app.js',add('stage')],['.nojekyll',add('')],['test/process-history/old/P01.svg',add('archive')],['portal-feedback-center-20261107.js',add('old owner script')],['test/portal-feedback-center-20261107.js',add('served owner script')],['release-status.json',add('{}')]]);
 const stage=p=>before.get('test/'+p)??null,root=p=>before.get(p)??null;
 const bytes=id=>bodies.get(id.slice(7));
 const manifestSha256='f'.repeat(64),manifest={frontendSourceCommit:'a'.repeat(40),backendSourceCommit:'b'.repeat(40),environment:'production',publicationState:'PUBLISHED',businessVersion:'SH-01.30.88 v',assets:{}};
 const live=new Map([...before].filter(([p])=>p!=='.nojekyll').map(([p,id])=>[p,bytes(id)]));
 live.set('portal-feedback-center-20261107.js',bytes(stage('portal-feedback-center-20261107.js')));
 live.set('release-status.json',Buffer.from(JSON.stringify({version:manifest.businessVersion,status:'released'})));
 manifest.assets=Object.fromEntries([...live].map(([p,b])=>[p,sha(b)]));
 const pairs=['app.js','.nojekyll','process-history/old/P01.svg','portal-feedback-center-20261107.js','release-status.json'].map(path=>({path,category:'fixture',reviewState:'INHERITED_REVIEW_PENDING',root:root(path),stage:stage(path),oldRoot:root(path),oldStage:stage(path)}));
 const draft={status:'REVIEW_ONLY',releaseAuthorized:false,productionAuthorized:false,baseline:{frontendSha:manifest.frontendSourceCommit,backendSha:manifest.backendSourceCommit,manifestSha256},counts:{inheritedPairs:pairs.length},pairs};
 return {draft,before,after:new Map(before),manifest,manifestSha256,readBlob:id=>bodies.get(id),readLive:async p=>live.get(p),live};
};
test('exact inherited root, archive, generated status and feedback transformation are classified without approving release',async()=>{const f=fixture(),r=await inspectInherited(f);assert.equal(r.status,'INHERITED_BYTE_EVIDENCE_COMPLETE');assert.equal(r.checked,5);assert.equal(r.passed,5);assert.equal(r.productionAuthorized,false);assert.equal(r.rows.find(x=>x.path==='process-history/old/P01.svg').stage,'EXACT_ARCHIVE_SOURCE_MATCHES_PUBLISHED_MANIFEST');});
for(const [name,mutate,reason] of [
 ['changed root',f=>f.after.set('app.js',f.before.get('test/app.js')),'A04_INHERITED_CANDIDATE_SOURCE_CHANGED'],
 ['missing root',f=>delete f.manifest.assets['app.js'],'A04_INHERITED_ROOT_MANIFEST_HASH_MISSING'],
 ['changed root live bytes',f=>f.live.set('app.js',Buffer.from('tampered')),'LIVE_ROOT_MANIFEST_MISMATCH'],
 ['changed staging live bytes',f=>f.live.set('test/app.js',Buffer.from('tampered')),'STAGING_SOURCE_DIFFERS_FROM_SERVED_BYTES'],
 ['unexpected old production file',f=>f.manifest.assets['process-history/old/P01.svg']='c'.repeat(64),'ROOT_EXISTS_IN_PUBLISHED_MANIFEST'],
 ['changed feedback transformation',f=>{f.live.set('portal-feedback-center-20261107.js',Buffer.from('other'));f.manifest.assets['portal-feedback-center-20261107.js']=sha(Buffer.from('other'));},'FEEDBACK_TRANSFORMATION_WOULD_CHANGE_PUBLISHED_ROOT'],
 ['generated status mismatch',f=>{f.live.set('release-status.json',Buffer.from('{}'));f.manifest.assets['release-status.json']=sha(Buffer.from('{}'));},'LIVE_RELEASE_STATUS_INVALID'],
 ['archive receipt mismatch plus served mismatch',f=>{f.manifest.assets['test/process-history/old/P01.svg']='e'.repeat(64);f.live.set('test/process-history/old/P01.svg',Buffer.from('different'));},'STAGING_SOURCE_DIFFERS_FROM_SERVED_BYTES']
])test(name+' blocks engineering evidence',async()=>{const f=fixture();mutate(f);const r=await inspectInherited(f);assert.equal(r.status,'REVIEW_BLOCKED');assert.ok(r.rows.some(x=>x.problems.some(p=>p.includes(reason))));assert.equal(r.productionAuthorized,false);});
test('wrong baseline and incomplete rule inventory cannot be classified',async()=>{const f=fixture();f.manifestSha256='0'.repeat(64);await assert.rejects(inspectInherited(f));const g=fixture();g.draft.pairs.pop();await assert.rejects(inspectInherited(g));});
