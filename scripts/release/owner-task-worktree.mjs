import {execFileSync} from 'node:child_process';
import {lstatSync, realpathSync} from 'node:fs';
import {join, resolve} from 'node:path';

// Own only the worktree created by this invocation. Never force-remove or
// globally prune another checkout; a stale/dirty/external path blocks safely.
export function withOwnerCandidateWeb(root, frontendSha, baselineSha, run){
  root=realpathSync(root);
  const dir=join(root,'candidate-web');
  const git=(cwd,args)=>execFileSync('git',['-C',cwd,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  const common=cwd=>realpathSync(resolve(cwd,git(cwd,['rev-parse','--git-common-dir'])));
  const entry=()=>{try{return lstatSync(dir);}catch(e){if(e.code==='ENOENT')return null;throw e;}};
  for(const sha of [frontendSha,baselineSha]){
    if(!/^[a-f0-9]{40}$/.test(sha)||git(root,['cat-file','-t',sha])!=='commit')throw Error('P0_HISTORY_REQUIRED');
  }
  git(root,['merge-base','--is-ancestor',frontendSha,'HEAD']);
  git(root,['merge-base','--is-ancestor',baselineSha,frontendSha]);
  function verify(){
    const stat=entry();
    if(!stat?.isDirectory()||stat.isSymbolicLink()||realpathSync(dir)!==dir||
       realpathSync(git(dir,['rev-parse','--show-toplevel']))!==dir||common(dir)!==common(root)||
       git(dir,['rev-parse','HEAD'])!==frontendSha||git(dir,['rev-parse','--abbrev-ref','HEAD'])!=='HEAD'||
       git(dir,['status','--porcelain','--untracked-files=all'])!=='')throw Error('P0_WORKTREE_UNSAFE_OR_STALE');
    const records=git(root,['worktree','list','--porcelain','-z']).split('\0');
    if(!records.includes('worktree '+dir))throw Error('P0_WORKTREE_NOT_REGISTERED');
  }
  let owned=false;
  try{
    if(!entry()){
      git(root,['worktree','add','--detach',dir,frontendSha]);
      owned=true;
    }
    verify();
    return run();
  }finally{
    if(owned){
      // A test that dirties its checkout is a failure, not permission to
      // destroy unreviewed content. Verify ownership again before removing.
      verify();
      git(root,['worktree','remove',dir]);
      if(entry())throw Error('P0_WORKTREE_CLEANUP_INCOMPLETE');
    }
  }
}
