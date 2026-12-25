import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {checkoutSha} from './locked-evidence-run.mjs';
import {digest,qaProject,requireCheck} from './locked-release.mjs';
import {pathToFileURL} from 'node:url';
import {bindTask25ProbeUpload} from './task25-probe-upload.mjs';
import {wireTask25PartnerSeed,wireTask25SupportSeed} from './task25-support-seed.mjs';
import {matchesTask25Pair,task25} from './locked-qa-task25.mjs';

import {requiresRfqSchema} from './locked-rfq-schema.mjs';

import {requiresFqR01Schema} from './locked-qa-fq-r01-schema.mjs';
import {attachIsolatedLegacyQaHealth} from './locked-qa-legacy-schema.mjs';

const esbuildVersion = '0.25.12';
const buildFlags = [
  '--bundle', '--minify', '--charset=utf8', '--format=esm', '--target=es2022',
  '--external:npm:*', '--external:https:*', '--external:jsr:*', '--external:node:*'
];
const startupCheck = new URL('./verify-task25-api-startup.mjs',import.meta.url);
const recipeSha256 = digest(Buffer.concat([readFileSync(new URL(import.meta.url)), ...[
  './locked-rfq-schema.mjs','./locked-qa-fq-r01-schema.mjs','./locked-qa-legacy-schema.mjs',
  './locked-qa-task25.mjs','./task25-public-geo.mjs','./task25-probe-upload.mjs','./verify-task25-api-startup.mjs',
  './task25-support-seed.mjs','./task25-support-seed-reader.mjs'
].map(name=>readFileSync(new URL(name,import.meta.url)))]));

function apiSourceFiles(directory) {
  return readdirSync(directory, {withFileTypes: true})
    .filter(file => /\.(ts|mjs|json)$/.test(file.name))
    .map(file => {
      requireCheck(file.isFile(), 'UNSAFE_QA_SOURCE_FILE');
      return file.name;
    })
    .sort();
}

export function qaTask25InputSha256(source,lock) {
  requireCheck(matchesTask25Pair(lock), 'TASK25_QA_PAIR_REQUIRED');
  checkoutSha(source,lock.backendSha,{ancestor:true,cleanPath:'src/transport-application'});
  requireCheck(!requiresFqR01Schema(source)&&!requiresRfqSchema(source),'TASK25_ISOLATED_SOURCE_SCHEMA_MISMATCH');
  const directory=join(source,'src/transport-application');
  const files=apiSourceFiles(directory).map(name=>[name,digest(readFileSync(join(directory,name)))]);
  const {schema,bucket,api,role,runtimeRun,gatewayRun}=task25;
  return digest(JSON.stringify({schema,bucket,role,gatewayRun,sourceCommit:lock.backendSha,
    esbuildVersion,buildFlags,recipeSha256,target:[qaProject,api,runtimeRun],files}));
}

// Both the business transaction and every detached audit transaction must run
// with the isolated role before any database access. Only the reviewed layouts
// are supported; a new transaction or misplaced search path fails closed.
function isolateQaTransactions(code) {
  const search = 'await tx.unsafe(searchPathStatement(DATA_SCHEMA));';
  const role = 'await tx.unsafe("SET LOCAL ROLE ' + task25.role + '");';
  const normal = 'await sql.begin(async (tx) => {\n      ' + search;
  const pending = 'await sql.begin(async tx=>{\n        ' + search + '\n        await auditDetachedResponse(tx,req,pending,requestId,';
  const rollback = 'await sql.begin(async tx=>{\n        ' + search + '\n        await auditDetachedResponse(tx,req,errorResponse,requestId,';
  const legacy = 'await sql.begin(async (tx) => {\n        const token';
  const count = (source, needle) => source.split(needle).length - 1;
  const modern = [normal,pending,rollback];
  const old = [normal,legacy];
  const valid = anchors => anchors.every(a => count(code,a) === 1) &&
    (code.match(/\bsql\s*\.\s*begin\s*\(/g) || []).length === anchors.length;
  const isModern = valid(modern) && count(code,search) === 3 && count(code,legacy) === 0;
  const isLegacy = valid(old) && count(code,search) === 1;
  requireCheck(!code.includes('SET LOCAL ROLE') && (isModern || isLegacy), 'UNREVIEWED_ISOLATED_API_TRANSFORMATION');
  code = code.replaceAll(search, role + '\n      ' + search);
  if (isLegacy) code = code.replace(legacy, 'await sql.begin(async (tx) => {\n        ' + role + '\n        const token');
  requireCheck(count(code,role) === (isModern ? 3 : 2), 'ISOLATED_QA_ROLE_INJECTION_MISMATCH');
  return code;
}

export function prepareTask25QaApi(source,out,lock) {
  requireCheck(matchesTask25Pair(lock),'TASK25_QA_PAIR_REQUIRED');
  const directory = join(source, 'src/transport-application');
  mkdirSync(out);
  for (const name of apiSourceFiles(directory)) {
    copyFileSync(join(directory, name), join(out, name));
  }
  // The exact QA package does not call the shared catalogue with any credential.
  // Lookup is local, using reviewed public objects, then the existing public
  // geocoder contract for other places. Neither the Backend checkout nor the
  // ordinary QA bundle is modified.
  const geo=join(out,'shipment-geopoints.mjs');
  let geoSource=readFileSync(geo,'utf8');
  const geoReplace=(before,after)=>{
    requireCheck(geoSource.split(before).length===2,'TASK25_UNREVIEWED_GEO_TRANSFORMATION');
    geoSource=geoSource.replace(before,after);
  };
  geoReplace('catalogLookup=stagingCatalogLookup()', 'catalogLookup=null');
  geoReplace('  const query=catalogPointQuery(label);', `  const publicFacility=lookupTask25PublicFacility(parseShipmentLocation(label));
  if(publicFacility)return {...publicFacility,geocodedAt:new Date().toISOString()};
  const query=catalogPointQuery(label);`);
  writeFileSync(geo,"import {lookupTask25PublicFacility} from './task25-public-geo.mjs';\n"+geoSource);
  copyFileSync(new URL('./task25-public-geo.mjs',import.meta.url),join(out,'task25-public-geo.mjs'));
  const entry = join(out, 'index.ts');
  let code = readFileSync(entry, 'utf8');
  const replace = (before, after) => {
    requireCheck(code.split(before).length === 2, 'UNREVIEWED_ISOLATED_API_TRANSFORMATION');
    code = code.replace(before, after);
  };
  requireCheck(code.includes('var EXPECTED_PROJECT = "' + qaProject + '";') &&
    code.includes('var DEPLOYMENT_ENV = "staging";'), 'ISOLATED_QA_PROJECT_REQUIRED');
  const {schema,bucket,runtimeRun,api,role,gatewayRun}=task25;
  requireCheck(qaProject===task25.project&&runtimeRun!==gatewayRun&&/^[a-z0-9]{8,24}$/.test(runtimeRun)&&
    schema==='freight_qa_'+runtimeRun&&bucket==='freight-documents-qa-'+runtimeRun&&
    api==='freight-api-qa-'+runtimeRun&&role===schema+'_runner','TASK25_ISOLATED_RUNTIME_TUPLE_MISMATCH');
  replace('var DATA_SCHEMA = "freight";', 'var DATA_SCHEMA = "' + schema + '";');
  replace('var STORAGE_BUCKET = "freight-documents";', 'var STORAGE_BUCKET = "' + bucket + '";');
  replace('var API_FUNCTION = "freight-api";', 'var API_FUNCTION = "' + api + '";');
  replace('var QA_RUN = "";', 'var QA_RUN = "' + runtimeRun + '";');
  code = code.replaceAll('freight.', schema + '.');
  code=isolateQaTransactions(code);
  // Reuse the read-only standard readiness query, but only in the new package.
  // Apply the legacy health transformation before inserting exact runtime identifiers.
  const beforeProbe='async function qaLegacySchemaReady(){';
  requireCheck(!code.includes(beforeProbe),'TASK25_QA_HEALTH_ALREADY_PRESENT');
  code=attachIsolatedLegacyQaHealth(code);
  const prefixEnd=code.indexOf(beforeProbe);
  const probeEnd=code.indexOf('Deno.serve(async (incoming) => {',prefixEnd);
  requireCheck(prefixEnd>=0&&probeEnd>prefixEnd,'TASK25_QA_HEALTH_LAYOUT_INVALID');
  const sharedSchema='freight_qa_'+gatewayRun;
  const probe=code.slice(prefixEnd,probeEnd);
  requireCheck(probe.split(sharedSchema).length===4,'TASK25_QA_HEALTH_TARGET_MISMATCH');
  code=code.slice(0,prefixEnd)+probe.replaceAll(sharedSchema,schema)+code.slice(probeEnd);
  replace('Deno.serve(async (incoming) => {', `Deno.serve(async (incoming) => {
    const task25RequestPath = new URL(incoming.url).pathname;
    const health = incoming.method === 'GET' && task25RequestPath.endsWith('/health');
    if (!health && incoming.method !== 'OPTIONS' &&
        (!Deno.env.get("DENO_DEPLOYMENT_ID") ||
         incoming.headers.get("x-freight-qa-deployment") !== Deno.env.get("DENO_DEPLOYMENT_ID"))) {
      return Response.json({error:"QA_DEPLOYMENT_MISMATCH"}, {status:412});
    }`);

  replace('service: "freight-quotes", release: SOURCE_BUILD,', 'service: "freight-quotes", release: SOURCE_BUILD,' +
    ' backendSha: ' + JSON.stringify(lock.backendSha) + ', deploymentId: Deno.env.get("DENO_DEPLOYMENT_ID"),' +
    ' qaGatewayRun: ' + JSON.stringify(gatewayRun) + ', qaDataSchema: DATA_SCHEMA, qaStorageBucket: STORAGE_BUCKET,');
  code=bindTask25ProbeUpload(code);
  const support=join(out,'support-requests.ts');
  const isolated=wireTask25SupportSeed(code,readFileSync(support,'utf8'));
  writeFileSync(support,isolated.handler);
  copyFileSync(new URL('./task25-support-seed-reader.mjs',import.meta.url),join(out,'task25-support-seed-reader.mjs'));
  const partner=join(out,'partner-inquiry-attachments.ts');
  const isolatedPartner=wireTask25PartnerSeed(isolated.entry,readFileSync(partner,'utf8'));
  writeFileSync(partner,isolatedPartner.handler);
  writeFileSync(entry,isolatedPartner.entry);
}

export function buildTask25QaApi(source,out,lock) {
  const inputSha256=qaTask25InputSha256(source,lock);
  const input = out + '-source';
  prepareTask25QaApi(source,input,lock);
  mkdirSync(out);
  const env = {...process.env};
  delete env.GH_TOKEN;
  delete env.GITHUB_TOKEN;
  delete env.SUPABASE_ACCESS_TOKEN;
  execFileSync('npm', ['exec', '--yes', '--package=esbuild@' + esbuildVersion, '--', 'esbuild',
    join(input, 'index.ts'), ...buildFlags, '--outfile=' + join(out, 'index.ts')], {env, stdio: 'inherit'});
  copyFileSync(join(input, 'deno.json'), join(out, 'deno.json'));
  const entry=resolve(out,'index.ts');
  execFileSync(process.execPath,['--permission','--allow-fs-read='+new URL('.',startupCheck).pathname,
    '--allow-fs-read='+entry,startupCheck.pathname,pathToFileURL(entry).href],{env:{PATH:process.env.PATH},timeout:15000,stdio:'inherit'});
  const proof = {sourceCommit: lock.backendSha, qaInputSha256: inputSha256, rfqSchemaRequired:false, fqR01SchemaRequired:false,
    entrySha256: digest(readFileSync(join(out, 'index.ts'))),
    configSha256: digest(readFileSync(join(out, 'deno.json')))};
  return proof;
}
