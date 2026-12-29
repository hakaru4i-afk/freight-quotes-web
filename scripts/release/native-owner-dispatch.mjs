import {createHash} from 'node:crypto';
// Native Owner sources are not synthetic Engineering task issues. This helper
// is read-only; callers must retain the existing authenticated dispatch journal.
const repo = 'hakaru4i-afk/freight-quotes-web';
const api = 'https://api.github.com/repos/' + repo;
const ownerId = 349383214;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sha = /^[a-f0-9]{40}$/;
const fail = code => { throw new Error('NATIVE_OWNER_DISPATCH_' + code); };
const insist = (truth,code) => {if (!truth) fail(code);};

// Preserve the existing canonical legacy numeric source-key namespace (which
// can have a historical register alias). The typed native issue namespace, GH-
// records, and any malformed/case-varied GitHub-shaped source remain reserved.
function isCanonicalLegacySource(source){
  const match=/^github:(?:freight-quotes-web|freight-quotes):([1-9][0-9]{0,15})$/.exec(source);
  return Boolean(match && match[0]===source && Number.isSafeInteger(Number(match[1])));
}
export const isNativeOwnerSource = ({source_key,record_id}) => {
  const source=String(source_key ?? '');
  return /^\s*GH\s*-/i.test(String(record_id ?? '')) || (/^\s*github\s*:/i.test(source) && !isCanonicalLegacySource(source));
};
export function nativeIdentity(row) {
  insist(isNativeOwnerSource(row),'NOT_NATIVE');
  const id = /^github:freight-quotes-web:issue:([1-9][0-9]{0,15})$/.exec(row.source_key ?? '');
  const number = /^GH-FE-([1-9][0-9]{0,8})$/.exec(row.record_id ?? '');
  insist(id && number && id[0]===row.source_key && number[0]===row.record_id && Number.isSafeInteger(Number(id[1])) && Number.isSafeInteger(Number(number[1])) &&
    row.register_name === 'developments' && uuid.test(row.dispatch_key ?? '') && uuid.test(row.feedback_id ?? '') &&
    row.github_branch === 'owner-task/' + row.dispatch_key, 'IDENTITY_INVALID');
  return {issueId: Number(id[1]), issueNumber: Number(number[1]), source: row.source_key, record: row.record_id,
    branch: row.github_branch, dispatch:row.dispatch_key, feedback:row.feedback_id};
}
function validIssue(i, x) {
  return i && !i.error && !i.pull_request && i.id === x.issueId && i.number === x.issueNumber &&
    i.state === 'open' && i.user?.id === ownerId && i.user?.login === 'hakaru4i-afk' &&
    i.repository_url === api && i.html_url === `https://github.com/${repo}/issues/${x.issueNumber}` &&
    typeof i.title === 'string' && i.title.length >= 3 && i.title.length <= 180 &&
    typeof i.body === 'string' && i.body.length <= 5500 &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(i.updated_at ?? '');
}
function sameIssue(i,j) {
  return i.id===j.id && i.number===j.number && i.updated_at===j.updated_at && i.title===j.title && i.body===j.body;
}
function refHead(ref, x) {
  return ref && !ref.error && ref.ref === 'refs/heads/'+x.branch && ref.object?.type === 'commit' &&
    sha.test(ref.object?.sha ?? '') ? ref.object.sha : null;
}
function conflict(i,x) {
  const lines=typeof i.body==='string'?i.body.split(/\r?\n/):[];
  return i.title.includes(x.dispatch) || lines.some(l=>[
    'Номер: '+x.record,'Источник: '+x.source,'Внутренний ID: '+x.feedback,'Рабочая ветка: '+x.branch
  ].includes(l));
}

export async function verifyExistingNativeOwnerHandoff(row,{gh,baseSha}) {
  const x = nativeIdentity(row);
  insist(typeof gh==='function' && sha.test(baseSha ?? ''),'BASE_INVALID');
  // Fetch first, prove the complete bounded inventory, then reread. Never
  // attempt to heal a missing branch/issue or reuse an ambiguous registration.
  const issue=await gh('issues/'+x.issueNumber);
  insist(validIssue(issue,x),'ISSUE_NOT_ELIGIBLE');
  const refPath='git/ref/heads/'+x.branch;
  const head=refHead(await gh(refPath),x);
  insist(head,'EXISTING_BRANCH_REQUIRED');
  const compared=await gh('compare/'+baseSha+'...'+head);
  insist(compared && !compared.error && ['ahead','identical'].includes(compared.status) &&
    compared.base_commit?.sha===baseSha && compared.merge_base_commit?.sha===baseSha &&
    Number.isSafeInteger(compared.behind_by) && compared.behind_by===0,'BRANCH_BASE_MISMATCH');
  const seen=new Set();let matched=false, complete=false;
  for(let page=1; page<=20; page++) {
    const rows=await gh('issues?state=all&per_page=100&sort=created&direction=asc&page='+page);
    insist(Array.isArray(rows) && rows.length<=100,'ISSUE_INVENTORY_UNAVAILABLE');
    for(const i of rows) {
      insist(i && Number.isSafeInteger(i.number) && i.number>0 && Number.isSafeInteger(i.id) && i.id>0 &&
        typeof i.title==='string' && !seen.has(i.number),'ISSUE_INVENTORY_AMBIGUOUS');
      seen.add(i.number);
      if(i.number===x.issueNumber){
        insist(validIssue(i,x)&&sameIssue(issue,i),'ISSUE_CHANGED'); matched=true;
      } else if(!i.pull_request) insist(!conflict(i,x),'CONFLICTING_REGISTRATION');
    }
    if(rows.length<100) {complete=true;break;}
  }
  insist(complete&&matched,'ISSUE_INVENTORY_INCOMPLETE');
  const last=await gh('issues/'+x.issueNumber);
  insist(validIssue(last,x)&&sameIssue(issue,last),'ISSUE_CHANGED');
  insist(refHead(await gh(refPath),x)===head,'BRANCH_CHANGED');
  return Object.freeze({schemaVersion:1,kind:'existing_native_owner_handoff',issueNumber:x.issueNumber,issueId:x.issueId,
    sourceKey:x.source,recordId:x.record,branch:x.branch,branchHead:head,baseSha,verifiedExisting:true,
    identityDigest:createHash('sha256').update(JSON.stringify([x.record,x.source,x.feedback,x.branch])).digest('hex'),
    issueUpdatedAt:last.updated_at,githubWrites:0,productionAuthorized:false,actualAdoptionVerified:false});
}
