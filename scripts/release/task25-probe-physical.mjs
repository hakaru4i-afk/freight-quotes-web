// Matches pinned Backend 8e71a838 src/transport-application/database-target.mjs.
// Hosted opaque provider API keys go only in apikey; no legacy or bearer fallback.
export function task25StorageServiceHeaders(readEnv) {
  let keys;
  try { keys=JSON.parse(readEnv('SUPABASE_SECRET_KEYS')); } catch { keys=null; }
  const key=keys&&typeof keys==='object'&&!Array.isArray(keys)&&Object.hasOwn(keys,'default')?keys.default:null;
  if(typeof key!=='string'||!/^sb_secret_[A-Za-z0-9_-]+$/.test(key))throw Error('TASK25_STORAGE_SECRET_CONFIGURATION_INVALID');
  return {apikey:key};
}

// Embedded in the dedicated-only broker from reviewed source. All targets are
// constants or derived from the signed GitHub run, never taken from HTTP input.
export async function cleanupTask25Probe({tx,schema,bucket,project,fixture,runId,request=fetch,readEnv,requireVisible=false}) {
  if (schema !== 'freight_qa_task25dec10' || bucket !== 'freight-documents-qa-task25dec10' ||
      project !== 'ibclzdkxiozbzmniiygv' || typeof readEnv!=='function' ||
      !/^[1-9][0-9]{0,17}$/.test(runId) || fixture.order !== 'QA-CI-'+runId+'-TASK25-PROBE' ||
      !/^[a-f0-9-]{36}$/.test(fixture.id) || fixture.objectKey !== 'documents/'+fixture.id ||
      fixture.uploadKey !== fixture.id+':0' || fixture.filename !== 'task25-storage-probe.txt') {
    throw Error('TASK25_CLEANUP_SCOPE_REJECTED');
  }
  const docs = schema+'.order_documents', access = schema+'.order_access';
  const readRows = () => tx.unsafe('SELECT id,name,object_key,upload_key FROM '+docs+' WHERE order_code=$1 FOR UPDATE',[fixture.order]);
  const prior = await readRows();
  if (prior.length > 1 || prior.some(r=>r.id!==fixture.id || r.name!==fixture.filename ||
      r.object_key!==fixture.objectKey || r.upload_key!==fixture.uploadKey)) throw Error('TASK25_CLEANUP_UNEXPECTED_DOCUMENT');
  const base = 'https://'+project+'.supabase.co/storage/v1/object/';
  const object = base+'authenticated/'+bucket+'/'+fixture.objectKey;
  const headers = {...task25StorageServiceHeaders(readEnv),'Cache-Control':'no-cache'};
  const call = (url,options={}) => request(url,{...options,headers:{...headers,...options.headers},
    redirect:'error',cache:'no-store',signal:AbortSignal.timeout(7000)});
  const missing = async response => {
    if (![400,404].includes(response.status)) return false;
    const data=await response.json();
    // A missing bucket, permission denial, unknown or gateway response is never proof.
    return data?.code==='NoSuchKey' || data?.error==='NoSuchKey';
  };
  const before = await call(object);
  if (before.ok) {
    const expected = new TextEncoder().encode('Synthetic QA Storage probe '+runId+'\n');
    if (!before.body) throw Error('TASK25_CLEANUP_STORAGE_BYTES_UNKNOWN');
    const reader = before.body.getReader();
    let n=0, match=true;
    try {
      for (;;) {
        const part=await reader.read();
        if (part.done) break;
        for (const byte of part.value) if (byte!==expected[n++]) match=false;
        if (!match || n>expected.length) throw Error('TASK25_CLEANUP_STORAGE_BYTES_MISMATCH');
      }
      if (n!==expected.length) throw Error('TASK25_CLEANUP_STORAGE_BYTES_MISMATCH');
    } finally { await reader.cancel().catch(()=>{}); }
    const removed = await call(base+bucket,{method:'DELETE',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({prefixes:[fixture.objectKey]})});
    if (!removed.ok) throw Error('TASK25_CLEANUP_STORAGE_DELETE_FAILED');
  } else if (!await missing(before)) throw Error('TASK25_CLEANUP_STORAGE_READBACK_UNKNOWN');
  else if (requireVisible) throw Error('TASK25_CLEANUP_AMBIGUOUS_UPLOAD_KEEP_CLOSED');
  const after = await call(object);
  if (!await missing(after)) throw Error('TASK25_CLEANUP_STORAGE_STILL_PRESENT_OR_UNKNOWN');
  await tx.unsafe('DELETE FROM '+docs+' WHERE order_code=$1 AND id=$2 AND name=$3 AND object_key=$4 AND upload_key=$5',
    [fixture.order,fixture.id,fixture.filename,fixture.objectKey,fixture.uploadKey]);
  await tx.unsafe('DELETE FROM '+access+' WHERE order_code=$1',[fixture.order]);
  if ((await readRows()).length!==0 ||
      (await tx.unsafe('SELECT order_code FROM '+access+' WHERE order_code=$1',[fixture.order])).length!==0) {
    throw Error('TASK25_CLEANUP_METADATA_REMAINS');
  }
  return {objectKey:fixture.objectKey,storageMissing:true,metadataRemoved:true};
}
