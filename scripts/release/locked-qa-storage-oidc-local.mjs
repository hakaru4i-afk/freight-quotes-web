// Run ONLY in the private local workspace, never in GitHub Actions. This
// file is source-only; input/output private manifest and private key remain
// outside the branch and are never uploaded.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {generateKeyPairSync,privateDecrypt,createDecipheriv,constants,createPublicKey,createPrivateKey} from 'node:crypto';
import {EXPECTED,hash,need,ascii,aggregate,validateBitmap,bit,batchPlan,MAX_FILE} from './locked-qa-storage-oidc-core.mjs';
const SHA=/^[0-9a-f]{64}$/, MD5=/^[0-9a-f]{32}$/;
const NATIVE_REDACTED_CATALOG='f4d1e042f1e9b0a0992e764e4a2121a9fe864aee4902c3ea344638d0fb514a71';
export function catalogRows(data){
  const rows=data.trimEnd().split('\n').map(line=>JSON.parse(line));
  const seen=new Set();
  for(const r of rows){need(Array.isArray(r)&&r.length===3&&typeof r[0]==='string'&&SHA.test(r[0])&&
    Number.isSafeInteger(r[1])&&r[1]>=0&&r[1]<=MAX_FILE&&typeof r[2]==='string'&&MD5.test(r[2])&&!seen.has(r[0]),'LOCAL_CATALOG_ROW');seen.add(r[0]);}
  need(rows.length===EXPECTED.objects&&rows.reduce((n,r)=>n+r[1],0)===EXPECTED.bytes,'LOCAL_CATALOG_BOUND');
  return rows.sort((a,b)=>ascii(a[0],b[0]));
}
export function parseAccepted(text){
  const value=JSON.parse(text);
  // Hash-only object encoding; rejects duplicate keys and escaped/altered keys
  // that JSON.parse would otherwise silently collapse.
  need(JSON.stringify(value)===text.replace(/\s/g,''),'LOCAL_ACCEPTED_ENCODING');return value;
}
export function resume(rows,accepted){
  need(accepted&&typeof accepted==='object'&&!Array.isArray(accepted),'LOCAL_ACCEPTED_SHAPE');
  const pairs=Object.entries(accepted), position=new Map(rows.map((r,i)=>[r[0],i])),bitmap=Buffer.alloc(Math.ceil(rows.length/8));
  need(position.size===rows.length&&pairs.length>=280&&pairs.length<rows.length,'LOCAL_ACCEPTED_COUNT');
  for(const [k,v] of pairs){need(SHA.test(k)&&typeof v==='string'&&SHA.test(v)&&position.has(k),'LOCAL_ACCEPTED_UNKNOWN');const i=position.get(k);need(!bit(bitmap,i),'LOCAL_ACCEPTED_DUPLICATE');bitmap[i>>3]|=1<<(i&7);}
  const encoded=bitmap.toString('base64url'),plan=batchPlan(encoded,rows.length);
  need(plan.accepted.length===pairs.length,'LOCAL_ACCEPTED_BITMAP');
  return {bitmap:encoded,acceptedSha:aggregate(pairs),acceptedCount:pairs.length};
}
export function openEnvelope(envelope,privateKey){
  const key=createPrivateKey(privateKey),pub=createPublicKey(key).export({type:'spki',format:'der'}),recipientSha256=hash(pub);
  need(envelope&&envelope.format===1&&envelope.algorithm==='RSA-OAEP-SHA256+AES-256-GCM'&&envelope.recipientSha256===recipientSha256,'LOCAL_ENVELOPE_IDENTITY');
  const decode=(k,max,min=1)=>{
    const t=envelope[k];need(typeof t==='string'&&t.length<=Math.ceil(max*4/3)+4&&/^[A-Za-z0-9_-]+$/.test(t),'LOCAL_ENVELOPE_BOUND');
    const bytes=Buffer.from(t,'base64url');need(bytes.toString('base64url')===t&&bytes.length>=min&&bytes.length<=max,'LOCAL_ENVELOPE_BOUND');return bytes;
  };
  const wrappedLength=key.asymmetricKeyDetails.modulusLength/8;
  const secret=privateDecrypt({key,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'},decode('wrappedKey',wrappedLength,wrappedLength));
  try{const dec=createDecipheriv('aes-256-gcm',secret,decode('iv',12,12));dec.setAAD(Buffer.from('freight-storage-proof-v1:'+recipientSha256));dec.setAuthTag(decode('tag',16,16));
    return JSON.parse(Buffer.concat([dec.update(decode('ciphertext',1024*1024)),dec.final()]).toString('utf8'));
  }finally{secret.fill(0)}
}
function verifyUnion(rows,accepted,payload,{partial=false,expected}={}){
  const prior=resume(rows,accepted);
  need(expected&&typeof expected.runId==='string'&&/^[1-9][0-9]{0,17}$/.test(expected.runId)&&typeof expected.sha==='string'&&/^[0-9a-f]{40}$/.test(expected.sha)&&expected.summary,'LOCAL_EXPECTED_NATIVE_RUN_REQUIRED');
  need(payload&&payload.runId===expected.runId&&payload.sha===expected.sha&&payload.format===1&&payload.completed===!partial&&payload.project==='ibclzdkxiozbzmniiygv'&&typeof payload.runId==='string'&&/^[1-9][0-9]{0,17}$/.test(payload.runId)&&/^[0-9a-f]{40}$/.test(payload.sha)&&payload.catalogSha256===EXPECTED.portable&&payload.fullCatalogExpectedSha256===EXPECTED.full&&
    payload.acceptedSha256===prior.acceptedSha&&payload.acceptedCount===prior.acceptedCount&&payload.bitmap===prior.bitmap&&Array.isArray(payload.entries),'LOCAL_PROOF_IDENTITY');
  const plan=batchPlan(prior.bitmap,rows.length),all=new Map(Object.entries(accepted)),seen=new Set();
  let count=0;const boundaries=new Set([0]);for(const b of plan.batches){count+=b.length;boundaries.add(count)}
  need(partial?boundaries.has(payload.entries.length):payload.entries.length===plan.missing.length,'LOCAL_PROOF_COUNT');
  for(let k=0;k<payload.entries.length;k++){
    const e=payload.entries[k],i=plan.missing[k],row=rows[i];
    need(Array.isArray(e)&&e.length===4&&e[0]===i&&e[1]===row[0]&&typeof e[2]==='string'&&SHA.test(e[2])&&e[3]===row[1]&&
      !all.has(e[1])&&!seen.has(i),'LOCAL_PROOF_OVERLAP_OR_MISMATCH');
    all.set(e[1],e[2]);seen.add(i);
  }
  need(all.size===prior.acceptedCount+payload.entries.length&&(!partial?rows.every(r=>all.has(r[0])):true),'LOCAL_PROOF_UNION');
  const bytes=rows.reduce((n,r)=>n+(all.has(r[0])?r[1]:0),0);
  const observed=expected.summary, newBytes=payload.entries.reduce((n,e)=>n+e[3],0);
  need(observed.project==='ibclzdkxiozbzmniiygv'&&observed.runId===expected.runId&&observed.sha===expected.sha&&
    observed.acceptedCount===prior.acceptedCount&&observed.acceptedSha256===prior.acceptedSha&&observed.catalogSha256===EXPECTED.portable&&
    observed.newVerified===payload.entries.length&&observed.newBytes===newBytes&&observed.newAggregateSha256===aggregate(payload.entries.map(e=>[e[1],e[2]]))&&
    observed.status===(partial?'PARTIAL_ONLY':'NEW_SUBSET_VERIFIED_PENDING_CLEANUP_AND_NATIVE_CATALOG'),'LOCAL_NATIVE_SUMMARY_MISMATCH');
  const summary={objects:all.size,bytes,newObjects:payload.entries.length,physicalSha256:aggregate([...all]),
    acceptedSha256:prior.acceptedSha,runId:payload.runId,scope:partial?'PARTIAL_COMPLETE_BATCHES_ONLY_PENDING_CLEANUP_AND_NATIVE_CATALOG':'PHYSICAL_UNION_ONLY_NATIVE_FINAL_CATALOG_AND_CLEANUP_REQUIRED'};
  return {summary,candidate:Object.fromEntries([...all].sort((a,b)=>ascii(a[0],b[0])))};
}
export function mergeProof(rows,accepted,payload,expected){return verifyUnion(rows,accepted,payload,{expected}).summary}
export function partialProof(rows,accepted,payload,expected){return verifyUnion(rows,accepted,payload,{partial:true,expected})}
async function main(){
  need(process.env.GITHUB_ACTIONS!=='true','LOCAL_ONLY');
  const [mode,catalogFile,acceptedFile,dir,encryptedFile,expectedRunId,expectedSha,summaryFile]=process.argv.slice(2);
  const raw=readFileSync(catalogFile,'utf8');need(hash(raw)===NATIVE_REDACTED_CATALOG,'LOCAL_PINNED_CATALOG_MISMATCH');
  const rows=catalogRows(raw),accepted=parseAccepted(readFileSync(acceptedFile,'utf8'));
  if(mode==='prepare'){
    const input=resume(rows,accepted);mkdirSync(dir,{mode:0o700});
    const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072,publicKeyEncoding:{type:'spki',format:'der'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
    writeFileSync(join(dir,'evidence-private.pem'),privateKey,{flag:'wx',mode:0o600});
    writeFileSync(join(dir,'manual-input.json'),JSON.stringify({mode:'storage-byte-readback',storage_bitmap:input.bitmap,
      storage_accepted_sha256:input.acceptedSha,storage_accepted_count:String(input.acceptedCount),storage_recipient:publicKey.toString('base64url')},null,2)+'\n',{flag:'wx',mode:0o600});
    return;
  }
  if(mode==='merge'||mode==='merge-partial'){
    const payload=openEnvelope(JSON.parse(readFileSync(encryptedFile,'utf8')),readFileSync(join(dir,'evidence-private.pem'),'utf8'));
    const expected={runId:expectedRunId,sha:expectedSha,summary:JSON.parse(readFileSync(summaryFile,'utf8'))};
    const merged=verifyUnion(rows,accepted,payload,{partial:mode==='merge-partial',expected});
    // Candidate leaves are private, not automatically accepted. Independently
    // match cleanup and exact native catalog before using as next resume set.
    writeFileSync(join(dir,'candidate-merged-content.json'),JSON.stringify(merged.candidate)+'\n',{flag:'wx',mode:0o600});
    writeFileSync(join(dir,'merged-summary.json'),JSON.stringify(merged.summary,null,2)+'\n',{flag:'wx',mode:0o600});return;
  }
  throw Error('LOCAL_MODE');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){try{await main()}catch(e){console.error('LOCAL_PROBE_BLOCKED',typeof e?.safeCode==='string'?e.safeCode:'LOCAL_PROBE_FAILED');process.exitCode=1}}
