// Compose only independently reviewed source deltas on a stable baseline.
// Does not approve changes, update release-lock, write refs, or publish.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const sha=/^[a-f0-9]{40}$/;
const identity=/^100(?:644|755):[a-f0-9]{40}$/;
const validPath=p=>typeof p==='string'&&p.length>0&&!/[\x00-\x1f\x7f\\]/.test(p)&&p.split('/').every(x=>x&&x!=='.'&&x!=='..'&&x.toLowerCase()!=='.git');
const eq=(a,b)=>assert.deepEqual(a,b);

export function composeReleaseTree(repo,plan){
  const {baselineSha,mainSha,selections}=plan;
  const git=(args,options={})=>execFileSync('git',['-C',repo,...args],{encoding:'utf8',maxBuffer:64*1024*1024,...options});
  const commit=id=>{
    assert.match(id,sha,'INVALID_COMMIT_SHA');
    assert.equal(git(['rev-parse','--verify',id+'^{commit}']).trim(),id,'NOT_EXACT_COMMIT');
  };
  const ancestor=(a,b)=>git(['merge-base','--is-ancestor',a,b]);
  const tree=id=>new Map(git(['ls-tree','-r','-z',id]).split('\0').filter(Boolean).map(row=>{
    const m=/^([0-9]+) (?:blob|commit) ([a-f0-9]{40})\t([\s\S]+)$/.exec(row);
    assert.ok(m,'INVALID_TREE_ENTRY');
    return [m[3],m[1]+':'+m[2]];
  }));
  commit(baselineSha);commit(mainSha);ancestor(baselineSha,mainSha);
  assert.ok(Array.isArray(selections)&&selections.length,'EMPTY_SELECTION');
  const before=tree(baselineSha),expected=new Map(before),changed=new Set();
  for(const {baseSha,headSha,entries} of selections){
    commit(baseSha);commit(headSha);ancestor(baseSha,headSha);ancestor(headSha,mainSha);
    assert.ok(Array.isArray(entries)&&entries.length,'EMPTY_SOURCE_DELTA');
    const old=tree(baseSha),next=tree(headSha),seen=new Set();
    for(const {path,before:from,after:to} of entries){
      assert.ok(validPath(path),'UNSAFE_PATH');
      assert.ok(!seen.has(path),'DUPLICATE_PATH_IN_SELECTION:'+path);
      seen.add(path);
      assert.ok(from===null||identity.test(from),'INVALID_BEFORE_IDENTITY:'+path);
      assert.ok(to===null||identity.test(to),'INVALID_AFTER_IDENTITY:'+path);
      assert.notEqual(from,to,'EMPTY_DELTA:'+path);
      assert.equal(old.get(path)??null,from,'SOURCE_BASE_MISMATCH:'+path);
      assert.equal(next.get(path)??null,to,'SOURCE_HEAD_MISMATCH:'+path);
      assert.equal(expected.get(path)??null,from,'BASELINE_CONFLICT:'+path);
      if(to===null)expected.delete(path);else expected.set(path,to);
      changed.add(path);
    }
  }
  // Prevent implicit removal of paths through file/directory replacement.
  for(const p of expected.keys()){
    const parts=p.split('/');
    for(let i=1;i<parts.length;i++)assert.ok(!expected.has(parts.slice(0,i).join('/')),'PATH_COLLISION:'+p);
  }
  const dir=mkdtempSync(join(tmpdir(),'freight-release-index-'));
  try{
    const env={...process.env,GIT_INDEX_FILE:join(dir,'index')};
    const index=(args,options={})=>git(args,{env,...options});
    index(['read-tree',baselineSha]);
    const paths=[...changed].filter(p=>(before.get(p)??null)!==(expected.get(p)??null)).sort();
    assert.ok(paths.length,'NO_EFFECTIVE_DELTA');
    // Delete first; then insert exactly approved mode and blob.
    const removed=paths.filter(p=>!expected.has(p)).map(p=>'0 '+ '0'.repeat(40)+'\t'+p+'\0');
    const added=paths.filter(p=>expected.has(p)).map(p=>expected.get(p).replace(':',' ')+'\t'+p+'\0');
    index(['update-index','-z','--index-info'],{input:removed.concat(added).join('')});
    const candidateTree=index(['write-tree']).trim();
    assert.match(candidateTree,sha);
    const actual=tree(candidateTree);
    eq([...actual].sort(),[...expected].sort());
    return {baselineSha,mainSha,candidateTree,changedPaths:paths,productionAuthorized:false};
  }finally{rmSync(dir,{recursive:true,force:true});}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [planPath,repo='.']=process.argv.slice(2);
  assert.ok(planPath,'USAGE: compose-release-tree.mjs reviewed-selection.json [repo]');
  console.log(JSON.stringify(composeReleaseTree(repo,JSON.parse(readFileSync(planPath,'utf8'))),null,2));
}
