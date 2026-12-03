import {randomBytes} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const STEP = 'ibclzdkxiozbzmniiygv'; // Existing isolated QA project; never configurable.
const API = 'https://api.supabase.com/v1/projects/' + STEP + '/functions';
const hash = /^[a-f0-9]{64}$/;
const probeSlug = /^fq-maintenance-probe-[a-f0-9]{16}-(?:0[1-9]|1[0-7])$/;
function requireThat(value, code) { if (!value) throw new Error(code); }
export async function rehearse({token, fetcher = fetch, wait = delay, suffix = randomBytes(8).toString('hex'), count = 2}) {
  requireThat(typeof token === 'string' && token.length > 0, 'QA_PROVIDER_TOKEN_MISSING');
  requireThat(count === 2 || count === 17, 'QA_PROVIDER_PROBE_COUNT_INVALID');
  const slugs = Array.from({length:count}, (_,i) => 'fq-maintenance-probe-' + suffix + '-' + String(i+1).padStart(2,'0'));
  requireThat(slugs.every(s => probeSlug.test(s)), 'QA_PROVIDER_BAD_PROBE_NAME');
  async function request(url, method, phase, body, allow404 = false) {
    const headers = {Authorization: 'Bearer ' + token, Accept: 'application/json'};
    if (typeof body === 'string') headers['Content-Type'] = 'application/json';
    let r;
    try {
      r = await fetcher(url, {method, headers, body, signal: AbortSignal.timeout(20000), redirect: 'error'});
    } catch { throw new Error('QA_PROVIDER_' + phase + '_TRANSPORT'); }
    if (allow404 && r.status === 404) return null;
    requireThat(r.ok, 'QA_PROVIDER_' + phase + '_HTTP_' + r.status);
    if (method === 'DELETE') return null;
    const raw = await r.text();
    requireThat(raw.length <= 1024 * 1024, 'QA_PROVIDER_RESPONSE_TOO_LARGE');
    try { return JSON.parse(raw); } catch { throw new Error('QA_PROVIDER_' + phase + '_JSON'); }
  }
  async function list() {
    const x = await request(API, 'GET', 'LIST');
    const result = Array.isArray(x) ? x : x?.functions;
    requireThat(Array.isArray(result), 'QA_PROVIDER_LIST_INVALID');
    return result;
  }
  const tuple = x => [x.slug,x.id,x.version,x.ezbr_sha256,x.status,x.verify_jwt,x.import_map];
  const rest = rows => JSON.stringify(rows.filter(x => !slugs.includes(x.slug))
    .sort((a,b) => a.slug.localeCompare(b.slug)).map(tuple));
  function rowsOf(rows, expected) {
    return expected.every(x => rows.some(y => JSON.stringify(tuple(x)) === JSON.stringify(tuple(y))));
  }
  function validate(x, slug) {
    requireThat(x?.slug === slug && x.name === slug && x.status === 'ACTIVE' &&
      typeof x.id === 'string' && x.id.length > 0 && Number.isSafeInteger(x.version) &&
      x.version > 0 && hash.test(x.ezbr_sha256) && x.verify_jwt === false && x.import_map === false &&
      typeof x.entrypoint_path === 'string' && /(?:^|\/)index.ts$/.test(x.entrypoint_path) &&
      (x.import_map_path == null || x.import_map_path === ''), 'QA_PROVIDER_BUNDLE_RESPONSE');
    return x;
  }
  async function compile(slug, value, only = true) {
    const body = new FormData();
    body.append('metadata', JSON.stringify({name:slug, entrypoint_path:'index.ts', verify_jwt:false}));
    body.append('file', new Blob(['Deno.serve(() => new Response(' + JSON.stringify(value) +
      ', {headers: {"Cache-Control":"no-store"}}));\n']), 'index.ts');
    const received = await request(API+'/deploy?slug='+slug+(only?'&bundleOnly=1':''), 'POST', only?'BUNDLE':'CREATE', body);
    if (!only && received?.slug===slug && typeof received.id==='string' && received.id) owned.set(slug,received.id);
    return validate(received,slug);
  }
  const original = 'fq-probe-original-' + suffix;
  const protectedValue = 'fq-probe-candidate-' + suffix;
  const before = await list();
  requireThat(!before.some(x => slugs.includes(x.slug)), 'QA_PROVIDER_PROBE_COLLISION');
  const owned = new Map(), attempted = [];
  async function readRuntime(expected) {
    for (let attempt=0;attempt<7;attempt++) {
      const match = await Promise.all(slugs.map(async slug => {
        try {
          const r = await fetcher('https://'+STEP+'.supabase.co/functions/v1/'+slug,
            {redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4000)});
          return r.status === 200 && (await r.text()) === expected;
        } catch { return false; }
      }));
      if(match.every(Boolean))return;
      if(attempt<6)await wait(2500);
    }
    throw new Error('QA_PROVIDER_RUNTIME_NOT_PROPAGATED');
  }
  async function swap(current, value) {
    const bundled = [];
    for (let i=0;i<current.length;i+=4) {
      // Drain all in-flight compiles before any readback or cleanup.
      const group = await Promise.allSettled(current.slice(i,i+4).map(async x => {
        const p = await compile(x.slug,value);
        requireThat(p.id === x.id && p.version > x.version, 'QA_PROVIDER_NEXT_VERSION_INVALID');
        return p;
      }));
      const failed=group.find(x => x.status==='rejected');
      if(failed)throw failed.reason;
      bundled.push(...group.map(x => x.value));
    }
    const pre = await list();
    requireThat(rowsOf(pre,current) && rest(pre)===rest(before), 'QA_PROVIDER_PRE_APPLY_DRIFT');
    const payload = bundled.map(x => Object.fromEntries(
      ['id','slug','name','status','version','created_at','verify_jwt','import_map','entrypoint_path','import_map_path','ezbr_sha256']
        .filter(k => x[k] != null && (k!=='import_map_path'||x[k]!=='')).map(k => [k,x[k]])));
    let writeError;
    try { await request(API,'PUT','BULK_APPLY',JSON.stringify(payload)); }
    catch (e) { writeError = e; }
    const after=await list();
    requireThat(rest(after)===rest(before),'QA_PROVIDER_SCOPE_DRIFT');
    if (!rowsOf(after,bundled)) {
      if (rowsOf(after,current)) throw writeError ?? new Error('QA_PROVIDER_BULK_NOT_APPLIED');
      throw new Error('QA_PROVIDER_PARTIAL_OR_UNKNOWN_APPLY');
    }
    await readRuntime(value);
    return bundled;
  }
  let failure;
  try {
    const baseline = [];
    for (const slug of slugs) {
      attempted.push(slug);
      const row = await compile(slug,original,false);
      owned.set(slug,row.id);
      baseline.push(row);
    }
    await readRuntime(original);
    const changed = await swap(baseline,protectedValue);
    requireThat(changed.every((x,i) => x.ezbr_sha256 !== baseline[i].ezbr_sha256),'QA_PROVIDER_CANDIDATE_DIGEST_UNCHANGED');
    await swap(changed,original);
  } catch (e) { failure = e; }
  // With an unconfirmed create never delete an unknown ID or pre-existing function.
  // A readback of leftovers fails the rehearsal instead of quietly masking them.
  let cleanupError=false;
  for (const slug of attempted) {
    try {
      const row = await request(API+'/'+slug,'GET','CLEANUP_READ',undefined,true);
      if (row && row.status !== 'REMOVED') {
        requireThat(owned.get(slug) && owned.get(slug) === row.id, 'QA_PROVIDER_CLEANUP_IDENTITY');
        await request(API+'/'+slug,'DELETE','CLEANUP',undefined,true);
      }
    } catch { cleanupError=true; }
  }
  const final = await list();
  requireThat(!cleanupError && !final.some(x=>slugs.includes(x.slug) && x.status!=='REMOVED'),'QA_PROVIDER_CLEANUP_FAILED');
  requireThat(rest(final)===rest(before),'QA_PROVIDER_FINAL_SCOPE_DRIFT');
  if (failure) throw failure;
  return {status:'QA_PROVIDER_BULK_INSTALL_ROLLBACK_PASS',probes:count,verifiedCleanup:true,productionAuthorized:false, existingFunctionsUnchanged:before.length};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try { console.log(JSON.stringify(await rehearse({token:process.env.SUPABASE_ACCESS_TOKEN,count:Number(process.env.QA_PROVIDER_PROBE_COUNT ?? '2')}))); }
  catch(e) { console.error(/^QA_PROVIDER_[A-Z0-9_]+$/.test(e?.message) ? e.message : 'QA_PROVIDER_UNEXPECTED'); process.exitCode=1; }
}
