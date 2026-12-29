import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {digest,requireCheck,sha64} from './locked-release.mjs';

const project='ibclzdkxiozbzmniiygv';
const slug='freight-owner-dispatch-receiver-fixture-qa';
const schema='freight_qa_ownerdispatch20261229';
const sourceCommit='1e35220558013c1ce7da702bdf89033aaa4cc850';
const claimWorkflowSha='4c7512690ca14c9d992a12a60a8c2afb6890f86b';
const entrySha256='3344920d86a424addc3262edd666b0427d2d65e5d9fdabb865c803dccb5486ff';
const management='https://api.supabase.com/v1/projects/'+project+'/functions';

function check(condition,code) {
  requireCheck(condition,'OWNER_RECEIVER_FIXTURE_'+code);
}

function functionRows(value) {
  const rows=Array.isArray(value)?value:value?.functions;
  check(Array.isArray(rows)&&rows.every(row=>typeof row?.slug==='string'&&typeof row.id==='string')&&
    new Set(rows.map(row=>row.slug)).size===rows.length,'CATALOGUE_INVALID');
  return rows;
}

function catalogue(rows) {
  return JSON.stringify([...rows].sort((a,b)=>a.slug.localeCompare(b.slug)).map(row=>[
    row.slug,row.name,row.id,row.version,row.status,row.ezbr_sha256,row.verify_jwt,row.import_map,
    row.entrypoint_path,row.import_map_path
  ]));
}

export async function compileOwnerDispatchFixture({proof,entry,token,fetcher=fetch}) {
  check(typeof token==='string'&&token.length>0,'TOKEN_MISSING');
  check(proof?.environment==='isolated-qa-fixture'&&proof.project===project&&proof.function===slug&&
    proof.qaDataSchema===schema&&proof.sourceCommit===sourceCommit&&proof.claimWorkflowSha===claimWorkflowSha&&
    proof.verifyJwt===false&&proof.roundtrip==='PASS'&&proof.bundleSha256===entrySha256&&
    proof.entrySha256===entrySha256&&Buffer.isBuffer(entry)&&
    proof.uncompressedBytes===entry.length&&digest(entry)===entrySha256,'PACKAGE_MISMATCH');

  async function request(url,method,phase,body) {
    let response;
    try {
      response=await fetcher(url,{method,headers:{Authorization:'Bearer '+token,Accept:'application/json'},body,
        redirect:'error',signal:AbortSignal.timeout(method==='POST'?90000:15000)});
    } catch { throw Error('OWNER_RECEIVER_FIXTURE_'+phase+'_TRANSPORT'); }
    check(response.ok,phase+'_HTTP_'+response.status);
    const raw=await response.text();
    check(raw.length<=1024*1024,phase+'_RESPONSE_TOO_LARGE');
    try { return JSON.parse(raw); } catch { throw Error('OWNER_RECEIVER_FIXTURE_'+phase+'_INVALID_JSON'); }
  }

  const before=functionRows(await request(management,'GET','BEFORE'));
  const original=catalogue(before);
  check(!before.some(row=>row.slug===slug),'SLUG_ALREADY_EXISTS');
  const form=new FormData();
  form.set('metadata',JSON.stringify({name:slug,entrypoint_path:'index.ts',verify_jwt:false}));
  form.append('file',new Blob([entry]),'index.ts');
  let compiled;
  try {
    compiled=await request(management+'/deploy?slug='+slug+'&bundleOnly=1','POST','COMPILE',form);
    check(compiled.slug===slug&&compiled.name===slug&&typeof compiled.id==='string'&&compiled.id.length>0&&
      Number.isSafeInteger(compiled.version)&&compiled.version>0&&compiled.verify_jwt===false&&
      compiled.import_map===false&&sha64.test(compiled.ezbr_sha256),'UNEXPECTED_COMPILE_RECEIPT');
  } finally {
    const after=functionRows(await request(management,'GET','AFTER'));
    check(catalogue(after)===original,'CATALOGUE_CHANGED');
  }
  return {status:'OWNER_RECEIVER_FIXTURE_COMPILE_ONLY',project,slug,schema,sourceCommit,claimWorkflowSha,
    entrySha256,bundle:compiled.ezbr_sha256,existingFunctions:before.length,productionAuthorized:false};
}

if (process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    const directory=process.argv[2];
    check(typeof directory==='string'&&directory.length>0,'PACKAGE_DIRECTORY_MISSING');
    const [proof,entry]=await Promise.all([
      readFile(join(directory,'package-proof.json'),'utf8').then(JSON.parse),
      readFile(join(directory,'index.ts'))
    ]);
    console.log(JSON.stringify(await compileOwnerDispatchFixture({proof,entry,token:process.env.SUPABASE_ACCESS_TOKEN})));
  } catch (error) {
    console.error(/^OWNER_RECEIVER_FIXTURE_[A-Z0-9_]+$/.test(error?.message)?error.message:'OWNER_RECEIVER_FIXTURE_UNEXPECTED');
    process.exitCode=1;
  }
}
