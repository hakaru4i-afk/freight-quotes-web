import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const workflow = name => readFileSync(new URL(
  '../.github/workflows/' + name + '.yml', import.meta.url), 'utf8');
const job = (yaml, name) => {
  const start = yaml.indexOf('\n  ' + name + ':\n');
  assert.ok(start >= 0, name);
  const remaining = yaml.slice(start + 1);
  const next = remaining.slice(1).search(/\n  [\w-]+:\n/);
  return next === -1 ? remaining : remaining.slice(0, next + 1);
};
const qa = workflow('isolated-qa-oidc-browser');
const staging = workflow('locked-qa-staging');

test('dedicated FULL requires a nonempty reserved window and cannot enter through ordinary or scheduled QA', () => {
  const real = job(qa, 'real-qa');
  const gate = real.split('    environment: isolated-qa')[0];
  const [dedicated, ordinary] = gate.split("||\n       (vars.FREIGHT_QA_BROKER_WINDOW == ''");
  assert.ok(ordinary, 'normal and dedicated clauses need separate windows');
  assert.match(dedicated, /vars\.FREIGHT_QA_BROKER_WINDOW == 'task25-full'/);
  assert.match(dedicated, /github\.event_name == 'workflow_dispatch' && inputs\.diagnostic_mode == 'task25_full'/);
  assert.match(dedicated, /github\.actor_id == '349383214'/);
  assert.doesNotMatch(dedicated, /github\.event_name == 'schedule'/);
  assert.match(ordinary, /github\.event_name == 'schedule'/);
  for (const mode of ['maintenance', 'broker_probe', 'task25_probe', 'task25_full', 'task25_cleanup']) {
    assert.ok(ordinary.includes("inputs.diagnostic_mode != '" + mode + "'"), mode);
  }
  assert.match(real, /FREIGHT_QA_BROKER_WINDOW: \$\{\{ vars\.FREIGHT_QA_BROKER_WINDOW \}\}/);
});

test('shared staging and maintenance writers are barred without suppressing existing automatic rollback', () => {
  const maintenance = job(qa, 'maintenance-rehearsal');
  assert.match(maintenance, /^    needs: mac-prehost-admission$/m);
  assert.match(maintenance, /^    if: needs\.mac-prehost-admission\.result == 'success' && needs\.mac-prehost-admission\.outputs\.admission-digest != '' && \(vars\.FREIGHT_QA_BROKER_WINDOW == '' &&/m);
  assert.match(job(qa, 'broker-probe'), /!startsWith\(vars\.FREIGHT_QA_BROKER_WINDOW, 'task25-'\)/);
  assert.match(job(staging, 'prepare'), /inputs\.confirmation == 'STAGING ONLY' && vars\.FREIGHT_QA_BROKER_WINDOW == ''/);
  const rollback = job(staging, 'rollback-api');
  assert.match(rollback, /needs\.prepare\.outputs\.rollback_artifact != ''/);
  assert.match(rollback, /\|\| \(inputs\.confirmation == 'RECOVER STAGING' && vars\.FREIGHT_QA_BROKER_WINDOW == ''\)/);
  assert.match(job(staging, 'task25-route'), /vars\.FREIGHT_QA_BROKER_WINDOW == 'task25-prepare'/);
  assert.match(job(workflow('maintenance-provider-bundle-only'), 'provider-staging-only'),
    /vars\.FREIGHT_QA_BROKER_WINDOW == ''/);
  assert.match(job(workflow('isolated-qa-published-browser'), 'real-qa'),
    /startsWith\(vars\.FREIGHT_QA_BROKER_WINDOW, 'task25-'\) == false/);
});

test('legacy authenticated QA and shared Pages redeployment remain outside the dedicated window', () => {
  const observer = workflow('task12-observer');
  for (const name of ['all-robots', 'authenticated-qa-preflight', 'real-business-journey']) {
    assert.match(job(observer, name), /if: startsWith\(vars\.FREIGHT_QA_BROKER_WINDOW, 'task25-'\) == false/);
  }
  for (const [name, writer] of [
    ['carrier124-main-oidc-smoke', 'qa'],
    ['carrier124-v6-full-oidc-acceptance', 'real-carrier124-full'],
    ['sh59-staging-only-pages', 'deploy'],
  ]) {
    assert.match(job(workflow(name), writer), /if: (?:>-\n\s*)?startsWith\(vars\.FREIGHT_QA_BROKER_WINDOW, 'task25-'\) == false/);
  }
});
