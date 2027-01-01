import {spawnSync} from 'node:child_process';
import {requireCheck,sha40} from './locked-release.mjs';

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
  return spawnSync('git',['-C',directory,...args],{encoding:'utf8',maxBuffer:8*1024*1024});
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
