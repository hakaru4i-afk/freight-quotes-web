import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync,mkdtempSync,writeFileSync,mkdirSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {withOwnerCandidateWeb} from '../scripts/release/owner-task-worktree.mjs';

function fixture(fn){
  const root=mkdtempSync(join(tmpdir(),'fq-p0-worktree-'));
  const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  try{
    git('init','-q');git('config','user.name','QA');git('config','user.email','qa@example.invalid');
    writeFileSync(join(root,'asset.txt'),'baseline');git('add','asset.txt');git('commit','-qm','baseline');const base=git('rev-parse','HEAD');
    writeFileSync(join(root,'asset.txt'),'p0');git('commit','-qam','p0');const p0=git('rev-parse','HEAD');
    writeFileSync(join(root,'asset.txt'),'new');git('commit','-qam','new');
    return fn({root,git,base,p0,dir:join(root,'candidate-web')});
  }finally{rmSync(root,{recursive:true,force:true});}
}
test('creates the exact detached historical worktree and removes only its own checkout',()=>fixture(({root,git,base,p0,dir})=>{
  const head=git('rev-parse','HEAD');
  assert.equal(withOwnerCandidateWeb(root,p0,base,()=>{assert.equal(git('-C',dir,'rev-parse','HEAD'),p0);assert.equal(git('-C',dir,'rev-parse','--abbrev-ref','HEAD'),'HEAD');return 7;}),7);
  assert.equal(existsSync(dir),false);assert.equal(git('rev-parse','HEAD'),head);
}));
test('cleans up after test failure without changing the failure',()=>fixture(({root,base,p0,dir})=>{
  assert.throws(()=>withOwnerCandidateWeb(root,p0,base,()=>{throw Error('test failed');}),/test failed/);assert.equal(existsSync(dir),false);
}));
test('reuses an exact clean registered worktree without deleting it',()=>fixture(({root,git,base,p0,dir})=>{
  git('worktree','add','--detach',dir,p0);withOwnerCandidateWeb(root,p0,base,()=>{});assert.equal(existsSync(dir),true);git('worktree','remove',dir);
}));
test('refuses stale, dirty, ordinary and symlink paths without deleting them',()=>fixture(({root,git,base,p0,dir})=>{
  const reject=()=>assert.throws(()=>withOwnerCandidateWeb(root,p0,base,()=>assert.fail('must not run')));
  git('worktree','add','--detach',dir,base);reject();assert.equal(existsSync(dir),true);git('worktree','remove',dir);
  git('worktree','add','--detach',dir,p0);writeFileSync(join(dir,'untracked.txt'),'keep');reject();assert.equal(existsSync(join(dir,'untracked.txt')),true);rmSync(join(dir,'untracked.txt'));git('worktree','remove',dir);
  mkdirSync(dir);writeFileSync(join(dir,'keep.txt'),'keep');reject();assert.equal(existsSync(join(dir,'keep.txt')),true);rmSync(dir,{recursive:true});
  symlinkSync(join(root,'missing'),dir);reject();assert.equal(existsSync(dir),false);rmSync(dir);
}));
test('missing historical commit fails before creating a worktree',()=>fixture(({root,base,dir})=>{
  assert.throws(()=>withOwnerCandidateWeb(root,'a'.repeat(40),base,()=>assert.fail('must not run')));assert.equal(existsSync(dir),false);
}));
