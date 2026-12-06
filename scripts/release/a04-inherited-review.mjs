// Read-only engineering evidence for inherited environment differences.
// This does not issue a production contract, authorize or build a release.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const sha64=/^[a-f0-9]{64}$/;
const blobPattern=/^100644:([a-f0-9]{40})$/;
const hash=b=>createHash('sha256').update(b).digest('hex');
const blob=b=>'100644:'+createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const get=(tree,p)=>tree.get(p)??null;
export const archivedPath=p=>/^(?:process-history|qa-20261101a|qa-issue43)\//.test(p);
function verifiedBytes(readBlob,id){
 assert.match(id??'',blobPattern,'A04_INHERITED_UNSAFE_BLOB');
 const bytes=readBlob(id.slice(7));
 assert.ok(Buffer.isBuffer(bytes)&&blob(bytes)===id,'A04_INHERITED_BLOB_MISMATCH');
 return bytes;
}
export async function inspectInherited({draft,before,after,manifest,manifestSha256,readBlob,readLive,concurrency=4}){
 assert.equal(draft.status,'REVIEW_ONLY');
 assert.equal(draft.releaseAuthorized,false);
 assert.equal(draft.productionAuthorized,false);
 assert.deepEqual(draft.baseline,{frontendSha:manifest.frontendSourceCommit,backendSha:manifest.backendSourceCommit,manifestSha256});
 assert.equal(manifest.environment,'production');
 assert.equal(manifest.publicationState,'PUBLISHED');
 assert.ok(manifest.assets&&typeof manifest.assets==='object');
 const inherited=draft.pairs.filter(x=>x.reviewState==='INHERITED_REVIEW_PENDING');
 assert.equal(inherited.length,draft.counts.inheritedPairs);
 assert.equal(new Set(inherited.map(x=>x.path)).size,inherited.length);
 assert.ok(Number.isInteger(concurrency)&&concurrency>=1&&concurrency<=6);
 const out=[];let cursor=0;
 await Promise.all(Array.from({length:concurrency},async()=>{while(cursor<inherited.length){
  const row=inherited[cursor++],p=row.path;
  const result={path:p,category:row.category,scope:archivedPath(p)?'ARCHIVE':'ACTIVE_OR_SUPPORT',root:null,stage:null,problems:[]};
  try{
   assert.ok(p&&!p.startsWith('test/')&&p.split('/').every(x=>x&&x!=='.'&&x!=='..'&&/^[A-Za-z0-9_.-]+$/.test(x)),'A04_INHERITED_INVALID_PATH');
   assert.notEqual(row.root,row.stage);
   assert.equal(row.oldRoot,row.root);assert.equal(row.oldStage,row.stage);
   for(const [path,id] of [[p,row.root],['test/'+p,row.stage]]){
    assert.equal(get(before,path),id,'A04_INHERITED_BASELINE_SOURCE_CHANGED');
    assert.equal(get(after,path),id,'A04_INHERITED_CANDIDATE_SOURCE_CHANGED');
   }
   const root=row.root===null?null:verifiedBytes(readBlob,row.root);
   const stage=row.stage===null?null:verifiedBytes(readBlob,row.stage);
   const rootHash=manifest.assets[p],stageHash=manifest.assets['test/'+p];
   if(root===null){
    result.root='ABSENT_IN_SOURCE';
    if(rootHash!==undefined)result.problems.push('ROOT_EXISTS_IN_PUBLISHED_MANIFEST');
    else result.root='ABSENT_IN_SOURCE_AND_PUBLISHED_MANIFEST';
   }else if(p==='.nojekyll'){
    result.root='EMPTY_DEPLOYMENT_MARKER';
    if(root.length!==0||rootHash!==undefined)result.problems.push('ROOT_DEPLOYMENT_MARKER_DRIFT');
   }else{
    assert.match(rootHash??'',sha64,'A04_INHERITED_ROOT_MANIFEST_HASH_MISSING');
    const live=await readLive(p);
    if(!Buffer.isBuffer(live)||hash(live)!==rootHash)result.problems.push('LIVE_ROOT_MANIFEST_MISMATCH');
    else if(p==='portal-feedback-center-20261107.js'){
     // Existing builder intentionally binds this one root script to exact staging bytes.
     if(stage!==null&&hash(stage)===rootHash)result.root='EXISTING_FEEDBACK_TRANSFORMATION_MATCHES_PUBLISHED_ROOT';
     else result.problems.push('FEEDBACK_TRANSFORMATION_WOULD_CHANGE_PUBLISHED_ROOT');
    }else if(p==='release-status.json'){
     const value=JSON.parse(live.toString('utf8'));
     if(value.version===manifest.businessVersion&&value.status==='released')result.root='GENERATED_RELEASE_STATUS_MATCHES_PUBLISHED_VERSION';
     else result.problems.push('LIVE_RELEASE_STATUS_INVALID');
    }else if(hash(root)===rootHash)result.root='EXACT_SOURCE_MATCHES_PUBLISHED_ROOT';
    else result.problems.push('ROOT_SOURCE_DIFFERS_FROM_PUBLISHED_BYTES');
   }
   if(stage===null){
    result.stage='ABSENT_IN_SOURCE';
    if(stageHash!==undefined)result.problems.push('STAGING_EXISTS_IN_PUBLISHED_MANIFEST');
    else result.stage='ABSENT_IN_SOURCE_AND_PUBLISHED_MANIFEST';
   }else{
    const digest=hash(stage);
    if(result.scope==='ARCHIVE'&&stageHash===digest){
     // Archived file byte identity is independently bound to the served receipt.
     // Do not call this an individual HTTP readback.
     result.stage='EXACT_ARCHIVE_SOURCE_MATCHES_PUBLISHED_MANIFEST';
    }else{
     const live=await readLive('test/'+p);
     if(Buffer.isBuffer(live)&&hash(live)===digest)result.stage='EXACT_SOURCE_MATCHES_SERVED_STAGING';
     else result.problems.push('STAGING_SOURCE_DIFFERS_FROM_SERVED_BYTES');
    }
   }
  }catch(e){result.problems.push(String(e.message));}
  out.push(result);
 }}));
 out.sort((a,b)=>a.path.localeCompare(b.path));
 const failures=out.filter(x=>x.problems.length);
 return {status:failures.length?'REVIEW_BLOCKED':'INHERITED_BYTE_EVIDENCE_COMPLETE',checked:out.length,passed:out.length-failures.length,failed:failures.length,rows:out,releaseAuthorized:false,productionAuthorized:false};
}
