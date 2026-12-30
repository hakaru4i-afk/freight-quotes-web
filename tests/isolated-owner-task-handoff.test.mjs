import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createTaskBranch, parseTaskSpecs, startIsolatedOwnerTasks} from '../scripts/release/isolated-owner-task-handoff.mjs';
import {readLock} from '../scripts/release/locked-release.mjs';
import {readQaStagingLock} from '../scripts/release/locked-qa-owner-staging-lock.mjs';

const repo = 'hakaru4i-afk/freight-quotes-web';
const github = 'https://api.github.com/repos/' + repo;
const project = 'ibclzdkxiozbzmniiygv';
const functionName = 'freight-api-qa-rc20261110';
const edge = `https://${project}.supabase.co/functions/v1/${functionName}`;
const id = '11111111-2222-4333-8444-555555555555';
const apiDeploymentId = `${project}_${id}_96`;
const lock = {frontendSha: 'a'.repeat(40), backendSha: 'b'.repeat(40)};
const proof = {...lock, deployment: {project, function: functionName, id, version: 96, bundle: 'c'.repeat(64)},
  activeRuntimePair: {environment: 'staging', productionAuthorized: false, apiDeploymentId}};
const healthy = {projectRef: project, environment: 'staging', qaRun: 'rc20261110', apiDeploymentId, deploymentId: apiDeploymentId,
  backendSha: lock.backendSha};
const env = {GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REPOSITORY: repo,
  GITHUB_WORKFLOW_REF: `${repo}/.github/workflows/isolated-qa-oidc-browser.yml@refs/heads/main`,
  GITHUB_REF: 'refs/heads/main', GITHUB_REF_PROTECTED: 'true', GITHUB_ACTOR: 'hakaru4i-afk', GITHUB_ACTOR_ID: '349383214',
  GITHUB_TRIGGERING_ACTOR: 'hakaru4i-afk', GITHUB_RUN_ATTEMPT: '1', GITHUB_RUN_ID: '42', GITHUB_SHA: 'd'.repeat(40)};
const ownerToken = 'e'.repeat(64), githubToken = 'synthetic-github-token';
const specs = '552:F:P0,467:B:P1', deadline = '2099-01-06';
const run = {env, specs, deadline, lock, proof, ownerToken, githubToken};
const singleEnv = {...env, OWNER_TASK_CONFIRMATION:'ONE NEW OWNER TASK'};
const singleRun = {...run, env:singleEnv, specs:'731:B:P1'};

test('only protected isolated workflows may select the separate Owner task lock', () => {
  const scoped = {...env, FREIGHT_OWNER_TASK_STAGING_LOCK: 'true'};
  const target = readQaStagingLock(scoped);
  assert.deepEqual(target, readLock('owner-task-staging-lock.json'));
  assert.notEqual(target.backendSha, readLock().backendSha);
  assert.deepEqual(readQaStagingLock({}), readLock());
  assert.deepEqual(readQaStagingLock({...scoped, GITHUB_WORKFLOW_REF: `${repo}/.github/workflows/locked-qa-staging.yml@refs/heads/main`}), target);
  assert.throws(() => readQaStagingLock({...scoped, GITHUB_WORKFLOW_REF: `${repo}/.github/workflows/owner-portal-release.yml@refs/heads/main`}),
    /OWNER_TASK_STAGING_LOCK_REQUIRES_PROTECTED_WORKFLOW/);
});
const issue = number => ({number, id: number + 1000, state: 'open', repository_url: github,
  user: {id: 349383214, login: 'hakaru4i-afk'}, html_url: `https://github.com/${repo}/issues/${number}`,
  title: 'Existing issue ' + number, body: 'Original public implementation criteria.', created_at: '2026-12-28T06:00:00Z'});
const native = recordId => {
  const number = Number(recordId.split('-').at(-1));
  const suffix = String(number).padStart(12, '0');
  return {recordId, register: 'developments', sourceKey: `github:freight-quotes-web:issue:${number + 1000}`,
    feedbackId: `00000000-0000-4000-8000-${suffix}`, branch: `owner-task/00000000-0000-4001-8000-${suffix}`,
    decision: 'in_progress', dispatchStatus: 'pending', deadline,
    taskClassification: {category:number === 552 ? 'F' : 'B', effectiveCategory:'F',
      priority:number === 552 ? 'P0' : 'P1', technicalMinimum:'full_protected_acceptance'}};
};
function mockIntake(runOptions = {}) {
  const calls = [];
  let confirmed = 0;
  async function fetcher(url, options) {
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({url: String(url), body});
    assert.equal(options.redirect, 'error');
    if (String(url).startsWith(github + '/issues/')) {
      assert.equal(options.headers.authorization, 'Bearer ' + githubToken);
      const row = issue(Number(String(url).split('/').at(-1)));
      return Response.json(runOptions.closed === row.number ? {...row, state: 'closed'} : row);
    }
    assert.ok(String(url).startsWith(edge + '/'));
    const path = String(url).slice(edge.length).split('?')[0];
    if (path === '/health') return Response.json(++confirmed === 2 && runOptions.drift ? {...healthy, deploymentId:'unexpected'} : healthy);
    assert.equal(options.headers.authorization, 'Bearer ' + ownerToken);
    if (path === '/api/engineering-registers') {
      assert.equal(body.action, 'create');
      assert.equal(body.record.status, 'new');
      if (runOptions.createUncertain) throw Error('unconfirmed create');
      if (runOptions.existing) return Response.json({ok:true,id:body.record.id,register:'developments',existing:true});
      return Response.json({ok: true, id: body.record.id, register: 'developments', created: true}, {status: 201});
    }
    assert.equal(path, '/api/owner-register-execution');
    if (String(url).includes('intakeCapability=single-new-native-owner-v1')) {
      return Response.json({ok:true,capability:runOptions.noCapability ? undefined : 'single-new-native-owner-v1'});
    }
    if (body) {
      assert.equal(body.action, runOptions.single ? 'start_new_native_owner_task' : 'start');
      assert.deepEqual(body.taskClassification, body.recordId.endsWith('552') ? {category:'F', priority:'P0'} : {category:'B', priority:'P1'});
      const startedNew = runOptions.single && !runOptions.startUncertain;
      return Response.json({ok:true,startedNew,item:native(body.recordId)}, {status:runOptions.startUncertain ? 200 : 202});
    }
    if (runOptions.single) {
      assert.equal(new URL(url).searchParams.get('singleIntakeRecord'),'GH-FE-731');
      return Response.json({ok:true,items:[native('GH-FE-731')]});
    }
    const items = [native('GH-FE-552'),native('GH-FE-467')];
    return Response.json({ok:true,items:runOptions.missingReadback ? items.slice(0,1) : items});
  }
  return {calls,fetcher};
}

test('two real issue records start independently and have native readback before the receipt', async () => {
  const m = mockIntake();
  const receipt = await startIsolatedOwnerTasks({...run,fetcher:m.fetcher});
  assert.equal(receipt.state, 'ISOLATED_OWNER_TASKS_STARTED');
  assert.equal(receipt.productionAuthorized, false);
  assert.deepEqual(receipt.tasks.map(t => t.issue), [552,467]);
  assert.deepEqual(receipt.tasks.map(t => t.classification.effectiveCategory), ['F','F']);
  assert.deepEqual(m.calls.filter(c => !!c.body).map(c => c.body.action), ['create','create','start','start']);
  const json = JSON.stringify(receipt);
  assert.ok(!json.includes(ownerToken) && !json.includes(githubToken) && !json.includes(native('GH-FE-552').feedbackId));
});

test('noncanonical input cannot start, and closure, incomplete readback or deployment drift cannot produce a receipt', async () => {
  assert.throws(() => parseTaskSpecs('552:F:P0,552:B:P1'), /TWO_DISTINCT_ISSUES_REQUIRED/);
  await assert.rejects(startIsolatedOwnerTasks({...run,env:{...env,GITHUB_REF_PROTECTED:'false'},fetcher:()=>assert.fail('unexpected network')}),
    /PROTECTED_CONTEXT_REQUIRED/);
  const closed = mockIntake({closed:467});
  await assert.rejects(startIsolatedOwnerTasks({...run,fetcher:closed.fetcher}), /SOURCE_ISSUE_NOT_ELIGIBLE/);
  assert.equal(closed.calls.some(c=>c.body),false);
  await assert.rejects(startIsolatedOwnerTasks({...run,fetcher:mockIntake({missingReadback:true}).fetcher}), /NATIVE_READBACK_MISMATCH/);
  await assert.rejects(startIsolatedOwnerTasks({...run,fetcher:mockIntake({drift:true}).fetcher}), /STAGING_RUNTIME_CHANGED/);
});

test('branch handoff creates only a native exact ref and reconciles an uncertain write without a second POST', async () => {
  const data = await startIsolatedOwnerTasks({...run,fetcher:mockIntake().fetcher});
  const receipt = Buffer.from(JSON.stringify(data));
  const approvedReceiptSha = createHash('sha256').update(receipt).digest('hex');
  const ref = 'refs/heads/' + data.tasks[0].branch;
  let posts = 0;
  const fetcher = async (url, options) => {
    if (url === github + '/issues/552') return Response.json(issue(552));
    if (url === github + '/git/refs') {
      assert.equal(options.method,'POST');
      assert.deepEqual(JSON.parse(options.body),{ref,sha:env.GITHUB_SHA});
      posts++;
      throw Error('lost acknowledgement');
    }
    assert.equal(url,github+'/git/ref/heads/'+data.tasks[0].branch);
    return posts ? Response.json({ref, object:{type:'commit',sha:env.GITHUB_SHA}}) : new Response(null,{status:404});
  };
  const result = await createTaskBranch({env,receipt,approvedReceiptSha,lock,issue:552,githubToken,fetcher});
  assert.equal(result.issue,552);
  assert.equal(result.state,'ISOLATED_OWNER_TASK_GITHUB_HANDOFF');
  assert.equal(posts,1);
});

test('one explicitly confirmed fresh issue produces only its own intake and branch proof', async () => {
  const mock = mockIntake({single:true});
  const result = await startIsolatedOwnerTasks({...singleRun,fetcher:mock.fetcher});
  assert.equal(result.state,'ISOLATED_OWNER_SINGLE_TASK_STARTED');
  assert.equal(result.productionAuthorized,false);
  assert.deepEqual(result.tasks.map(task=>task.issue),[731]);
  assert.deepEqual(mock.calls.filter(call=>call.body).map(call=>call.body.action),['create','start_new_native_owner_task']);
  assert.ok(mock.calls.every(call=>!JSON.stringify(call).includes('GH-FE-467') && !call.url.includes('/issues/467')));
  const receipt = Buffer.from(JSON.stringify(result));
  const approvedReceiptSha = createHash('sha256').update(receipt).digest('hex');
  const ref = 'refs/heads/' + result.tasks[0].branch;
  const request = {env:singleEnv,receipt,approvedReceiptSha,lock,issue:731,githubToken};
  await assert.rejects(createTaskBranch({...request,env,fetcher:()=>assert.fail('wrong receipt mode')}), /INTAKE_ARTIFACT_OUT_OF_SCOPE/);
  let posts = 0;
  const handoff = await createTaskBranch({...request,fetcher:async (url,options)=>{
    if (url === github + '/issues/731') return Response.json(issue(731));
    if (url === github + '/git/refs') {
      assert.deepEqual(JSON.parse(options.body),{ref,sha:env.GITHUB_SHA});
      posts++;
      return new Response(null,{status:201});
    }
    assert.equal(url,github+'/git/ref/heads/'+result.tasks[0].branch);
    return posts ? Response.json({ref,object:{type:'commit',sha:env.GITHUB_SHA}}) : new Response(null,{status:404});
  }});
  assert.equal(posts,1);
  assert.equal(handoff.state,'ISOLATED_OWNER_SINGLE_TASK_GITHUB_HANDOFF');
});

test('single intake rejects historical, existing and unconfirmed work before any later action', async () => {
  const avoidNetwork=()=>assert.fail('unexpected network');
  for (const spec of ['467:F:P1','552:F:P1','731:B:P1,732:B:P1']) {
    await assert.rejects(startIsolatedOwnerTasks({...singleRun,specs:spec,fetcher:avoidNetwork}),/ONE_NEW_ISSUE_REQUIRED/);
  }
  await assert.rejects(startIsolatedOwnerTasks({...singleRun,env,fetcher:avoidNetwork}),/TWO_DISTINCT_ISSUES_REQUIRED/);
  for (const [options, error, actions] of [
    [{noCapability:true},/SINGLE_INTAKE_CAPABILITY_REQUIRED/,[]],
    [{existing:true},/SINGLE_NATIVE_INTAKE_UNCONFIRMED/,['create']],
    [{createUncertain:true},/SINGLE_NATIVE_INTAKE_UNCONFIRMED/,['create']],
    [{startUncertain:true},/SINGLE_NATIVE_START_UNCONFIRMED/,['create','start_new_native_owner_task']],
  ]) {
    const mock=mockIntake({single:true,...options});
    await assert.rejects(startIsolatedOwnerTasks({...singleRun,fetcher:mock.fetcher}),error);
    assert.deepEqual(mock.calls.filter(call=>call.body).map(call=>call.body.action),actions);
  }
});

test('isolated workflow separates native Owner credentials from branch writes and skips general E2E', () => {
  const source = readFileSync('.github/workflows/isolated-qa-oidc-browser.yml','utf8');
  const [intake,handoff] = source.split('\n  isolated-owner-task-intake:\n')[1].split('\n  isolated-owner-task-handoff:\n');
  assert.match(source,/inputs\.diagnostic_mode != 'owner_task_intake'/);
  assert.match(intake,/environment: isolated-qa/);
  assert.match(intake,/id-token: write/);
  assert.doesNotMatch(intake,/contents: write/);
  assert.match(intake,/--owner-only --verify-revoked/);
  assert.match(handoff,/contents: write/);
  assert.doesNotMatch(handoff,/id-token: write|SUPABASE|environment: isolated-qa|issues: write/);
});
