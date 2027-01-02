// Only the protected P-001 dispatch uses these checkouts. Credentials are
// passed to Git in its child environment, never in arguments or on disk.
import {execFileSync} from 'node:child_process';
import {existsSync, lstatSync, mkdirSync, readFileSync, readdirSync} from 'node:fs';
import {resolve, join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {assertUnchangedSh92Review} from './locked-candidate-source-scope.mjs';
import {frontendPlan, readLock, requireCheck, sha40, web} from './locked-release.mjs';

const backend = 'hakaru4i-afk/freight-quotes';
const main = 'refs/remotes/origin/main';
const refspec = '+refs/heads/main:' + main;
const check = (ok, reason) => requireCheck(ok, 'UI_CHECKOUT_' + reason);

const sparsePatterns='/*\n!/docs/releases/\n';
const archive='docs/releases/';
const announce=phase=>console.log('UI_CHECKOUT_PHASE_'+phase);
function failure(phase,error){
  if(/^UI_CHECKOUT_[A-Z_]+$/.test(error?.message??''))throw error;
  throw Error('UI_CHECKOUT_'+phase+(error?.code==='ETIMEDOUT'||error?.name==='TimeoutError'?'_TIMEOUT':'_FAILED'));
}

export function verifySparseCheckout(path,id,git) {
  check(git('rev-parse','HEAD')===id && git('--no-lazy-fetch','write-tree')===git('rev-parse',id+'^{tree}'),
    'TREE_MISMATCH');
  const entries=git('ls-files','-t','-z').split('\0').filter(Boolean);
  check(entries.length>0 && entries.every(row=>{
    const name=row.slice(2);
    const file=join(path,name);
    if(name.startsWith(archive))return row.startsWith('S ') && !existsSync(file);
    if(!row.startsWith('H ') || !existsSync(file))return false;
    const stat=lstatSync(file);
    return stat.isFile() || stat.isSymbolicLink();
  }),'SPARSE_FILES');
  check(!git('--no-lazy-fetch','status','--porcelain','--untracked-files=all'),'DIRTY');
}

async function protectedMain(repo, token) {
  const response = await fetch('https://api.github.com/repos/' + repo + '/branches/main', {
    method:'GET', headers:{Authorization:'Bearer '+token, Accept:'application/vnd.github+json'},
    redirect:'error', cache:'no-store', signal:AbortSignal.timeout(20000)
  });
  check(response.ok, 'MAIN_READ');
  const branch=await response.json();
  check(branch.name==='main' && branch.protected===true && sha40.test(branch.commit?.sha), 'MAIN_PROTECTION');
  return branch.commit.sha;
}

// Test fixtures inject only a local upload-pack and a local branch reader.
// Production fixes the repository URL and requires the live protected head.
export async function fetchMain({directory,repository,token,expected,existing=false,readMain=protectedMain,
  origin='https://github.com/'+repository+'.git',transport='https'}) {
  check(token?.trim() && sha40.test(expected),'INPUT');
  const readProtectedHead=async phase=>{
    announce(phase);
    try{return await readMain(repository,token);}catch(error){failure(phase,error);}
  };
  const head=await readProtectedHead('MAIN_BEFORE');
  check(sha40.test(head),'MAIN_SHA');
  const env={
    PATH:process.env.PATH, HOME:process.env.HOME, GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',
    GIT_TERMINAL_PROMPT:'0',GIT_ALLOW_PROTOCOL:transport,GIT_LFS_SKIP_SMUDGE:'1',
    GIT_CONFIG_COUNT:'3',
    GIT_CONFIG_KEY_0:'http.https://github.com/.extraheader',
    GIT_CONFIG_VALUE_0:'Authorization: basic '+Buffer.from('x-access-token:'+token).toString('base64'),
    GIT_CONFIG_KEY_1:'http.followRedirects',GIT_CONFIG_VALUE_1:'false',
    GIT_CONFIG_KEY_2:'http.sslVerify',GIT_CONFIG_VALUE_2:'true'
  };
  let phase='SETUP';
  const execute=(args,input)=>{
    try {
      return execFileSync('git',['--no-replace-objects','-C',directory,...args],{
        env,input,encoding:'utf8',stdio:[input?'pipe':'ignore','pipe','pipe'],maxBuffer:16*1024*1024,timeout:180000
      }).trim();
    } catch(error) { failure(phase,error); }
  };
  const git=(...args)=>execute(args);
  const start=name=>{phase=name;announce(name);};
  const sparse=!existing && repository===backend;
  if(!existing){
    check(!existsSync(directory) || readdirSync(directory).length===0,'TARGET_NOT_EMPTY');
    mkdirSync(directory,{recursive:true});
    git('init','--quiet');
    git('remote','add','origin',origin);
  }else{
    check(git('rev-parse','HEAD')===expected && head===expected,'CONTROL_HEAD');
    check(git('remote','get-url','origin').replace(/\.git$/,'')===origin.replace(/\.git$/,''),'CONTROL_ORIGIN');
  }
  git('config','--local','--replace-all','remote.origin.fetch',refspec);
  git('config','--local','remote.origin.tagOpt','--no-tags');
  git('config','--local','remote.origin.promisor','true');
  git('config','--local','remote.origin.partialclonefilter','blob:none');
  start('MAIN_HISTORY');
  const shallow=git('rev-parse','--is-shallow-repository')==='true';
  git('-c','protocol.version=2','fetch','--no-tags','--no-recurse-submodules','--filter=blob:none',
    ...(shallow?['--unshallow']:[]),'origin',refspec);
  check(git('rev-parse','--is-shallow-repository')==='false','SHALLOW');
  check(git('rev-parse','--verify',main)===head && await readProtectedHead('MAIN_AFTER')===head,'MAIN_CHANGED');
  start('ANCESTRY');
  git('--no-lazy-fetch','merge-base','--is-ancestor',expected,main);
  const sparseCheckout=(path,id,label)=>{
    start(label+'_SPARSE');
    const at=(...args)=>git('-C',path,...args);
    execute(['-C',path,'sparse-checkout','set','--no-cone','--stdin'],sparsePatterns);
    start(label+'_FILES');
    at('checkout','--detach','--quiet',id);
    start(label+'_VERIFY');
    verifySparseCheckout(path,id,at);
  };
  if(sparse)sparseCheckout(directory,expected,'BACKEND');
  else if(!existing)git('checkout','--detach','--quiet',expected);
  check(git('rev-parse','HEAD')===expected && !git('status','--porcelain','--untracked-files=no'),'CHECKOUT');
  git.backupWorktree=(path,id)=>{
    check(sparse && sha40.test(id),'BACKUP_INPUT');
    start('BACKUP_ANCESTRY');
    git('--no-lazy-fetch','merge-base','--is-ancestor',id,main);
    git('worktree','add','--no-checkout','--quiet','--detach',path,id);
    sparseCheckout(path,id,'BACKUP');
  };
  git.materialize=(...trees)=>{
    start('FRONTEND_OBJECTS');
    const missing=()=>git('--no-lazy-fetch','rev-list','--objects','--missing=print',...trees)
      .split('\n').filter(row=>row.startsWith('?')).map(row=>row.slice(1));
    const objects=missing();
    if(objects.length){
      check(objects.every(id=>sha40.test(id)),'MISSING_OBJECT');
      execute(['-c','protocol.version=2','fetch','--no-tags','--no-write-fetch-head','--no-recurse-submodules',
        '--filter=blob:none','--stdin','origin'],objects.join('\n')+'\n');
      check(missing().length===0,'INCOMPLETE_TREE');
    }
  };
  return git;
}

async function run() {
  const env=process.env;
  const inputs=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8')).inputs;
  check(env.GITHUB_ACTIONS==='true' && env.GITHUB_REPOSITORY===web && env.GITHUB_REPOSITORY_ID==='1437417858' &&
    env.GITHUB_REF==='refs/heads/main' && env.GITHUB_REF_PROTECTED==='true' && env.GITHUB_EVENT_NAME==='workflow_dispatch' &&
    env.GITHUB_ACTOR==='hakaru4i-afk' && env.GITHUB_ACTOR_ID==='349383214' && env.GITHUB_TRIGGERING_ACTOR===env.GITHUB_ACTOR &&
    env.GITHUB_RUN_ATTEMPT==='1' && inputs?.ordinary_ui_mode==='INTERFACE ONLY' &&
    ['locked-qa-staging','locked-backend-regression','owner-portal-release'].some(
      name=>env.GITHUB_WORKFLOW_REF===web+'/.github/workflows/'+name+'.yml@refs/heads/main'),'CONTEXT');
  const lock=readLock();
  const plan=frontendPlan(lock);
  const pinned=assertUnchangedSh92Review(lock,plan);
  const [role,target]=process.argv.slice(2);
  const directory=process.cwd();
  const token=env.SOURCE_READ_TOKEN;
  if(role==='control'){
    const git=await fetchMain({directory,repository:web,token,expected:env.GITHUB_SHA,existing:true});
    for(const id of [lock.frontendSha,pinned.baselineFrontend])git('--no-lazy-fetch','merge-base','--is-ancestor',id,main);
    // Materialize the two reviewed trees once while the read credential is
    // available. Subsequent comparisons and worktrees run without credentials.
    git.materialize(lock.frontendSha+'^{tree}',pinned.baselineFrontend+'^{tree}');
    return;
  }
  check(role==='backend' && ['candidate','candidate-backend','mac-admission-backend'].includes(target) &&
    env.EXPECTED_BACKEND===lock.backendSha,'BACKEND_TARGET');
  const destination=target==='mac-admission-backend' ? resolve(env.RUNNER_TEMP,target) : resolve(target);
  const git=await fetchMain({directory:destination,repository:backend,token,expected:lock.backendSha});
  check(git('--no-lazy-fetch','rev-parse','HEAD^{tree}')===pinned.tree,'BACKEND_TREE');
  if(target==='candidate'){
    check(env.BACKUP_CONTROL_SHA===plan.backupControlSha,'BACKUP_CONTROL');
    git.backupWorktree(resolve('backup-control'),plan.backupControlSha);
  }
}
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url) {
  run().catch(error=>{
    console.error(/^UI_CHECKOUT_[A-Z_]+$/.test(error.message)?error.message:'UI_CHECKOUT_FAILED');
    process.exitCode=1;
  });
}
