import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const workflow=readFileSync(new URL('../../.github/workflows/owner-467-runner-adapter-install.yml',import.meta.url),'utf8');
const actionLock=JSON.parse(readFileSync(new URL('../../.github/actions-runtime-lock.json',import.meta.url),'utf8'));
const backend='26452864a2310982d33738302b7615aa372619a3';
const recoveryBackend='4bff33c231c82370c56ff9c18ecc79ce7e814c11';
const cli='node scripts/release/owner-467-runner-adapter-install-cli.mjs';
const install='Create and verify only the isolated Owner runner adapter';
const build='Build two isolated Owner runner adapter packages';
const tools='Prepare the pinned adapter build tool';
const approval='Bind approved pins and exact package bytes';
const pins='Resolve protected Owner runner adapter pins';
const checkout='Verify the exact protected source checkouts';

function step(name){
  const steps=workflow.split(/\n      - /);
  const exact=steps.filter(text=>text.split('\n')[0]==='name: '+name);
  assert.equal(exact.length,1,name);
  return exact[0];
}

test('the only manual mode defaults to CANCEL and only protected Owner main may access isolated QA',()=>{
  assert.match(workflow,/^name: Install isolated Owner 467 runner adapter$/m);
  assert.match(workflow,/^run-name: Owner 467 QA adapter install \/ \$\{\{ github\.run_id \}\}$/m);
  const event=workflow.split('\non:\n')[1].split('\npermissions:')[0];
  assert.match(event,/^  workflow_dispatch:\n    inputs:\n      mode:/);
  assert.deepEqual(Array.from(event.matchAll(/^ {2}(\w+):$/gm),entry=>entry[1]),['workflow_dispatch']);
  assert.deepEqual(Array.from(event.matchAll(/^ {6}(\w+):$/gm),entry=>entry[1]),['mode']);
  assert.match(event,/required: true\n        type: choice\n        default: CANCEL\n        options:\n          - CANCEL\n          - install\n          - rebind\n$/);
  const jobs=workflow.split('\njobs:\n')[1];
  assert.deepEqual(Array.from(jobs.matchAll(/^ {2}([a-z0-9-]+):$/gm),entry=>entry[1]),['install-owner-467-runner-adapter']);
  const guards=jobs.match(/^ {4}if: (.*)$/m)[1].split(' && ');
  assert.deepEqual(guards,["github.event_name == 'workflow_dispatch'","github.repository == 'hakaru4i-afk/freight-quotes-web'",
    "github.repository_id == '1437417858'","github.ref == 'refs/heads/main'",'github.ref_protected',
    "github.actor == 'hakaru4i-afk'","github.actor_id == '349383214'",'github.triggering_actor == github.actor',
    'github.run_attempt == 1',"vars.FREIGHT_QA_BROKER_WINDOW == ''","(inputs.mode == 'install' || inputs.mode == 'rebind')"]);
  assert.match(jobs,/^    environment:\n      name: isolated-qa\n      deployment: false\n    runs-on: ubuntu-24\.04$/m);
  assert.match(workflow,/^permissions:\n  actions: read\n  contents: read\n\nconcurrency:/m);
  assert.match(workflow,/^concurrency:\n  group: owner-portal-production-release\n  cancel-in-progress: false$/m);
  assert.ok(jobs.includes("    concurrency:\n      group: ${{ inputs.mode == 'rebind' && 'isolated-owner-467-external-authority' || format('owner-467-adapter-install-{0}', github.run_id) }}\n      cancel-in-progress: false"));
  assert.doesNotMatch(workflow,/id-token: write|(?:actions|contents|issues|pages): write|secrets: inherit|github-pages|repo-service-role|BACKEND_RELEASE_TOKEN/);
});

test('all Actions match existing immutable metadata and both checked-out source identities are guarded',()=>{
  const uses=Array.from(workflow.matchAll(/^      - uses: (\S+)/gm),entry=>entry[1]);
  assert.deepEqual(uses,[
    'actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09',
    'actions/checkout@fbc6f3992d24b796d5a048ff273f7fcc4a7b6c09',
    'actions/setup-node@a0853c24544627f65ddf259abe73b1d18a591444',
    'actions/upload-artifact@b7c566a772e6b6bfb58ed0dc250532a479d7789f',
  ]);
  for(const action of uses){
    assert.equal(actionLock[action].path,'action.yml');
    assert.match(actionLock[action].sha256,/^[a-f0-9]{64}$/);
  }
  assert.match(workflow,/ref: \$\{\{ github\.sha \}\}\n\s+fetch-depth: 0\n\s+persist-credentials: false/);
  assert.ok(workflow.includes("ADAPTER_BACKEND_SHA: ${{ inputs.mode == 'rebind' && '"+recoveryBackend+"' || '"+backend+"' }}"));
  assert.ok(workflow.includes('repository: hakaru4i-afk/freight-quotes\n          ref: ${{ env.ADAPTER_BACKEND_SHA }}'+
    '\n          path: owner-467-runner-backend\n          token: ${{ secrets.BACKEND_QA_READ_TOKEN }}\n          persist-credentials: false'));
  assert.ok(step(checkout).includes('test "$(git rev-parse HEAD)" = "$GITHUB_SHA"'));
  assert.ok(step(checkout).includes('test "$(git -C "$ADAPTER_BACKEND" rev-parse HEAD)" = "$ADAPTER_BACKEND_SHA"'));
  assert.ok(step(checkout).includes('git -C "$ADAPTER_BACKEND" status --porcelain --untracked-files=all'));
  assert.ok(step(pins).includes('node tests/task12-ci-environment-policy.mjs'));
  assert.match(workflow,/QA_BROKER_WINDOW: \$\{\{ vars\.FREIGHT_QA_BROKER_WINDOW \}\}/);
  assert.equal(workflow.match(/\bfreight-owner-467-runner-dispatch-qa\b/g).length,1);
});

test('immutable pins and two offline builds precede effects, and only verified rollback gets a failure receipt',()=>{
  assert.deepEqual(Array.from(workflow.matchAll(/^      - name: (.*)$/gm),entry=>entry[1]),
    [checkout,pins,tools,build,approval,install]);
  assert.ok(step(pins).includes(cli+' prepare "$ADAPTER_BACKEND" "$INSTALL_ROOT/pins.json"'));
  assert.ok(step(tools).includes('npm exec --yes --package=esbuild@0.25.12 -- esbuild --version'));
  for(const stage of [tools,build]){
    assert.match(step(stage),/npm_config_cache: \$\{\{ runner\.temp \}\}\/owner-467-runner-adapter\/npm-cache/);
    assert.doesNotMatch(step(stage),/GITHUB_TOKEN|SUPABASE_ACCESS_TOKEN|secrets\./);
  }
  assert.match(step(build),/npm_config_offline: 'true'/);
  for(const dir of ['package','rebuild']){
    assert.ok(step(build).includes('EDGE_PACKAGE_DIR="$INSTALL_ROOT/'+dir+'" node scripts/release/build-edge-package.mjs '+
      '--owner-467-runner-dispatch-qa "$INSTALL_ROOT/pins.json"'));
  }
  assert.ok(step(approval).includes(cli+' approve "$ADAPTER_BACKEND" "$INSTALL_ROOT/pins.json" "$INSTALL_ROOT/package" '+
    '"$INSTALL_ROOT/rebuild" "$INSTALL_ROOT/approved.json"'));
  assert.ok(step(install).includes(cli+' install "$ADAPTER_BACKEND" "$INSTALL_ROOT/pins.json" "$INSTALL_ROOT/package" '+
    '"$INSTALL_ROOT/approved.json" "$INSTALL_ROOT/install-receipt.json"'));
  assert.equal(workflow.split(cli+' install ').length,2);
  assert.equal(workflow.match(/SUPABASE_ACCESS_TOKEN/g).length,2);
  assert.match(step(install),/SUPABASE_ACCESS_TOKEN: \$\{\{ secrets\.SUPABASE_ACCESS_TOKEN \}\}/);
  assert.doesNotMatch(workflow,/FQ_TASK25_DB_READ_TOKEN|continue-on-error|if: always\(\)|--apply|supabase functions/);
  const upload=workflow.split('      - uses: actions/upload-artifact@')[1];
  assert.match(step(install),/id: adapter_write/);
  assert.match(upload,/^b7c566a772e6b6bfb58ed0dc250532a479d7789f .*\n        if: success\(\) \|\| \(failure\(\) && steps\.adapter_write\.outputs\.rollback_verified == 'true'\)/);
  assert.ok(upload.includes("format('owner-467-runner-adapter-{0}-receipt-attempt-{1}', steps.adapter_write.outputs.rollback_verified == 'true' && 'rollback' || 'install', github.run_attempt)"));
  assert.ok(upload.includes("steps.adapter_write.outputs.rollback_verified == 'true' && 'rollback-receipt.json' || 'install-receipt.json'"));
  assert.match(upload,/if-no-files-found: error/);
});
