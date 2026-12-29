import assert from 'node:assert/strict';
import {readFileSync, writeFileSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import test from 'node:test';

const workflow = readFileSync(new URL('../.github/workflows/owner-register-codex-exec.yml', import.meta.url), 'utf8');
const extract = /<<'PYHANDOFFENV'\n([\s\S]*?)\n {10}PYHANDOFFENV/.exec(workflow);
assert.ok(extract, 'trusted inline handoff writer must exist');
const writer = extract[1].split('\n').map(line => line.slice(10)).join('\n');
const issueLookup = /python3 -c '(import os,json,sys\n[\s\S]*?print\(number\))'\)"/.exec(workflow);
assert.ok(issueLookup, 'typed issue lookup must exist');
const uuid = '12345678-1234-1234-abcd-123456789abc';
const branch = 'owner-task/' + uuid;
const sha = 'a'.repeat(40);
function write(args) {
  const dir = mkdtempSync(join(tmpdir(), 'fq-handoff-env-'));
  try {
    const envFile = join(dir, 'env');
    writeFileSync(envFile,'EXISTING=safe\n');
    const result = spawnSync('python3', ['-c', writer, ...args], {env:{...process.env,GITHUB_ENV:envFile}, encoding:'utf8'});
    assert.ifError(result.error);
    return {status:result.status,bytes:readFileSync(envFile,'utf8')};
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
test('writes exactly three validated single-line handoff fields', () => {
  assert.deepEqual(write(['42',branch,sha]),{status:0,bytes:`EXISTING=safe\nTASK_ISSUE=42\nTASK_BRANCH=${branch}\nTASK_HEAD=${sha}\n`});
});
for (const [label,args] of [
  ['injected issue', ['42\nPATH=/tmp',branch,sha]],
  ['carriage return', ['42\r',branch,sha]],
  ['option-like issue', ['--repo',branch,sha]],
  ['zero issue', ['0',branch,sha]],
  ['branch injection', ['42',branch+'\nPATH=/tmp',sha]],
  ['unrelated branch',['42','main',sha]],
  ['head injection',['42',branch,sha+'\nPATH=/tmp']],
  ['non-hex head',['42',branch,'g'.repeat(40)]],
]) test(`rejects ${label} before any env-file mutation`,()=>{
  const result=write(args);
  assert.notEqual(result.status,0);
  assert.equal(result.bytes,'EXISTING=safe\n');
});
test('lookup accepts only positive integer JSON issue numbers, never strings or booleans',()=>{
  for(const number of [42,'42','42\nPATH=/tmp',0,-1,true]) {
    const code=issueLookup[1].split('\n').map((line,i)=>i===0?line:line.slice(10)).join('\n');
    const title=`Engineering task [${uuid}] · developments/D-42`;
    const result=spawnSync('python3',['-c',code],{input:JSON.stringify([[{title,number}]]),encoding:'utf8',env:{...process.env,TASK_UUID:uuid,ISSUE_TITLE:title}});
    assert.ifError(result.error);
    if(number===42){assert.equal(result.status,0);assert.equal(result.stdout,'42\n');}
    else assert.notEqual(result.status,0);
  }
});
