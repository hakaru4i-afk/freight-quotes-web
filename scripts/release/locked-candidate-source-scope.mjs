import {spawnSync} from 'node:child_process';
import {requireCheck,sha40,frontendPlan,digest} from './locked-release.mjs';

// Only candidate execution surfaces are inspected. Old documents, tests,
// reviewed migration records and Git history are retained as evidence.
const sourcePaths={
  frontend:[
    ':(top,glob)*.js',':(top,glob)*.mjs',':(top,glob)*.html',
    ':(top,glob)test/**/*.js',':(top,glob)test/**/*.mjs',':(top,glob)test/**/*.html',
    ':(top,glob)global-view/**/*.js',':(top,glob)global-view/**/*.mjs',':(top,glob)global-view/**/*.html',
    ':(top,glob)processes/**/*.js',':(top,glob)processes/**/*.mjs',':(top,glob)processes/**/*.html',
    ':(top,glob)process-history/**/*.js',':(top,glob)process-history/**/*.mjs',':(top,glob)process-history/**/*.html',
    '.github/workflows',
  ],
  backend:[
    ':(top,glob)src/transport-application/**/*.js',':(top,glob)src/transport-application/**/*.mjs',
    ':(top,glob)src/transport-application/**/*.ts',':(top,glob)staging/**/*.sql',
    '.github/workflows',
  ],
};
const retiredName=/(?:fast[-_]?release|fq[-_]?r01)/i;
const slaName=/sla[-_ ]2027/i;
const retiredWorkflow=/^\.github\/workflows\/[^/]+\.ya?ml$/i;
const retiredSchema=/^staging\/fq[-_]?r01\//i;
const retiredExecutionMarkers=[
  'assignmentArchive','assignmentHistory','renderAssignmentHistory','data-t2-assignment-history',
  'fq-r01-legacy-fence','fqR01SchemaReady',
  'fast-release-policy[.:]','(recommend|normalize|parse)FastRelease[ \t]*\\(',
  'configure_fast_release','FAST_RELEASE_CLASS_AND_PRIORITY_REQUIRED',
  '/api/fast[-_]release([^a-z0-9_]|$)',
];
const retiredSourceMarkers=[
  ...retiredExecutionMarkers,
  'guard_booking_registration_scope',
  'shipment_(container_award_number_unique|task2_(event|act)_award|bookings_registration_round_uidx)',
  '\\.github/workflows/[a-z0-9_.-]*(fast[-_]?release|fq[-_]?r01)[a-z0-9_.-]*\\.ya?ml',
];
// The compiled legacy health probe names the retired schema objects to assert
// their absence. Only execution markers are grounds to reject deployed bytes.
const retiredRuntime=new RegExp([...retiredExecutionMarkers,slaName.source].join('|'),'i');

function git(directory,args) {
  return spawnSync('git',['--no-replace-objects','-C',directory,...args],{encoding:'utf8',maxBuffer:8*1024*1024});
}

export function assertCandidateSourceScope(directory,commit,side,{excludeSla2027=true}={}) {
  requireCheck(sha40.test(commit??'')&&(side==='frontend'||side==='backend'),'CANDIDATE_SCOPE_SOURCE_REQUIRED');
  const tree=git(directory,['rev-parse','--verify',commit+'^{tree}']);
  requireCheck(!tree.error&&tree.status===0&&sha40.test(tree.stdout.trim()),'CANDIDATE_SCOPE_TREE_UNAVAILABLE');
  const paths=git(directory,['ls-tree','-r','--name-only','-z',tree.stdout.trim(),'--','.github/workflows','staging']);
  requireCheck(!paths.error&&paths.status===0,'CANDIDATE_SCOPE_TREE_UNAVAILABLE');
  requireCheck(!paths.stdout.split('\0').some(path=>retiredSchema.test(path)||
    (retiredWorkflow.test(path)&&(retiredName.test(path)||(excludeSla2027&&slaName.test(path))))),
    'CANDIDATE_RETIRED_SOURCE');
  const markers=excludeSla2027?[...retiredSourceMarkers,slaName.source]:retiredSourceMarkers;
  const scan=git(directory,['grep','--no-textconv','-l','-I','-i','-E','-e',markers.join('|'),tree.stdout.trim(),'--',...sourcePaths[side]]);
  requireCheck(!scan.error&&(scan.status===0||scan.status===1),'CANDIDATE_SCOPE_SCAN_UNAVAILABLE');
  requireCheck(scan.status===1,'CANDIDATE_RETIRED_SOURCE');
  return tree.stdout.trim();
}

export function assertCandidateRuntimeScope(bytes) {
  requireCheck(Buffer.isBuffer(bytes)&&bytes.length>0,'CANDIDATE_SCOPE_RUNTIME_UNAVAILABLE');
  requireCheck(!retiredRuntime.test(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),'CANDIDATE_RETIRED_SOURCE');
}

// Owner-approved P001 retains the already published SH92 API byte-for-byte.
// This is not candidate admission: it is read-only evidence of the existing
// API identity. It cannot authorize backend build, migration, deploy or restore.
// Existing classification reads/writes remain unchanged and still require
// full_protected_acceptance; no old release workflow/endpoint is admitted.
const unchangedSh92=Object.freeze({
  frontend:'e30df3503b8ec6d5c80009e3351059d057d12ca9',
  baselineFrontend:'fca0c22ea9fa4f630dc72c3e4997a1cba9304e9a',
  backend:'6cddebe066eebe6d1c07876d7349eae9acf023d2',
  tree:'8886fa3969e4a919bad739bc717c0e15456a7755',
  manifest:'80392ab1afb04f770eadfdeeb02d069ffec2c949bb1324ec3c4be1019fbaa3e7',
  productionBundle:'468e0420bc6d3d02a872b4a98c4b130af16933a03782d4d77eb96232a933d631',
  qaBundle:'7d0d8c5c6bc5a6937a2242f055c8c1d06420e8230000f15f2a790ea7f040c06a',
  qaEntry:'0fc866f11eb12bfd5d5716d24aa7cc37d626a6eb0a4855591a70ab39684f140c',
  qaConfig:'c763bbdc70830ca35a00587d5a4d6486f5b137445812d4e349ce3f5604d1729c',
  qaId:'0d4cedaf-3bcd-487b-b820-7b6a0b8d5a82',
  classifier:Object.freeze({
    'src/transport-application/owner-register-execution.ts':'053c048344bc6d8f7e5e92fdbcd836ac41eeba46',
    'src/transport-application/fast-release-policy.mjs':'9badc9073df9ae8c8e5a366666d0148b6cf2e78f',
  }),
});
export function assertUnchangedSh92Review(lock,plan) {
  const p=unchangedSh92;
  requireCheck(lock?.frontendSha===p.frontend&&lock.backendSha===p.backend&&
    plan?.baseline?.frontendSha===p.baselineFrontend&&plan.baseline.backendSha===p.backend&&
    plan.baseline.manifestSha256===p.manifest&&
    plan.api?.frontendSha===p.baselineFrontend&&plan.api.backendSha===p.backend&&
    plan.api.backendApiBundleSha256===p.productionBundle&&plan.api.backendApiVersion===1&&
    plan.qa?.id===p.qaId&&plan.qa.version===99&&plan.qa.bundle===p.qaBundle&&
    plan.qa.entrySha256===p.qaEntry&&plan.qa.configSha256===p.qaConfig,
    'UNCHANGED_SH92_REVIEW_REQUIRED');
  return p;
}
export function assertUnchangedSh92Backend(directory,lock,reviewedPlan=frontendPlan(lock)) {
  const p=assertUnchangedSh92Review(lock,reviewedPlan);
  const tree=git(directory,['rev-parse','--verify',lock.backendSha+'^{tree}']);
  requireCheck(!tree.error&&tree.status===0&&tree.stdout.trim()===p.tree,'UNCHANGED_SH92_TREE');
  const paths=git(directory,['ls-tree','-r','--name-only','-z',p.tree,'--','.github/workflows','staging']);
  requireCheck(!paths.error&&paths.status===0&&!paths.stdout.split('\0').some(path=>retiredSchema.test(path)||
    (retiredWorkflow.test(path)&&(retiredName.test(path)||slaName.test(path)))),'CANDIDATE_RETIRED_SOURCE');
  // Full strict scan first. Every match must be one of the two reviewed,
  // immutable classifier blobs; no additional reference is permitted.
  const scan=git(directory,['grep','--no-textconv','-l','-I','-i','-E','-e',
    [...retiredSourceMarkers,slaName.source].join('|'),p.tree,'--',...sourcePaths.backend]);
  const expected=Object.keys(p.classifier).map(path=>p.tree+':'+path).sort();
  requireCheck(!scan.error&&scan.status===0&&JSON.stringify(scan.stdout.trim().split('\n').sort())===JSON.stringify(expected),
    'UNCHANGED_SH92_CLASSIFIER_SCOPE');
  for(const [path,blob] of Object.entries(p.classifier)){
    const actual=git(directory,['rev-parse',p.tree+':'+path]);
    requireCheck(!actual.error&&actual.status===0&&actual.stdout.trim()===blob,'UNCHANGED_SH92_CLASSIFIER_BLOB');
  }
  // The four existing classifier markers may be present ONLY in the pinned
  // objects above. All other execution, schema, workflow and SLA markers
  // remain forbidden everywhere, including those objects.
  const markers=retiredSourceMarkers.filter(marker=>!['fast-release-policy[.:]',
    '(recommend|normalize|parse)FastRelease[ \t]*\\(','configure_fast_release','FAST_RELEASE_CLASS_AND_PRIORITY_REQUIRED'].includes(marker));
  const forbidden=git(directory,['grep','--no-textconv','-l','-I','-i','-E','-e',
    [...markers,slaName.source].join('|'),p.tree,'--',...sourcePaths.backend]);
  requireCheck(!forbidden.error&&forbidden.status===1,'CANDIDATE_RETIRED_SOURCE');
  return p.tree;
}
export function assertUnchangedSh92QaReadback(snapshot,lock) {
  const p=assertUnchangedSh92Review(lock,frontendPlan(lock));
  requireCheck(snapshot?.health?.backendSha===p.backend&&snapshot.previous?.id===p.qaId&&
    snapshot.previous.version===99&&snapshot.previous.ezbr_sha256===p.qaBundle&&
    typeof snapshot.files?.['index.ts']==='string'&&typeof snapshot.files?.['deno.json']==='string'&&
    digest(Buffer.from(snapshot.files['index.ts'],'base64'))===p.qaEntry&&
    digest(Buffer.from(snapshot.files['deno.json'],'base64'))===p.qaConfig,'UNCHANGED_SH92_RUNTIME_READBACK');
  return true;
}
