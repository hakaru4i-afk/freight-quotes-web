import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const root = fileURLToPath(new URL('../', import.meta.url));
const modules = [
  'lw-ved-shared-chat-20261109.js',
  'owner-command-center-20261108.js',
  'portal-release-status-20261117.js',
  'portal-feedback-center-20261107.js',
  'late-bid-staging-3ff2c9ab03f5.js',
  'lw-pending-tasks-all-roles-20261109.js'
];
const read = (dir, file) => readFileSync(resolve(root, dir, file), 'utf8');
for (const dir of ['.', 'test']) {
  test(dir + ': app timers remain local, not network polling', () => {
    const source = read(dir, 'app.js');
    assert.deepEqual([...source.matchAll(/\bsetInterval\(([^;]+)/g)].map(m => m[1].split('return')[0].split(';')[0]), [
      '()=>setClockNow(Date.now()),1000)',
      '()=>_(b=>b+1),1e4)',
      '()=>B(Date.now()),1e3)',
      '()=>K(C=>C+1),1e3)'
    ]);
    assert.doesNotMatch(source, /addEventListener\(["'](?:visibilitychange|focus|online)["']/);
  });
  for (const file of modules) {
    test(dir + ': no automatic polling or focus refresh: ' + file, () => {
      const source = read(dir, file);
      assert.doesNotMatch(source, /\bsetInterval\(/);
      assert.doesNotMatch(source, /addEventListener\(["'](?:visibilitychange|focus|online)["']/);
    });
  }
  test(dir + ': transport badge loads once, ignores focus, refreshes on explicit action, and cleans up', async () => {
    const source = read(dir, 'app.js');
    const start = source.indexOf('function Xy({role:i})');
    const end = source.indexOf('function fd(', start);
    assert.ok(start >= 0 && end > start);
    const listeners = new Map(), requests = [], counts = [];
    let cleanup;
    const window = {
      addEventListener(event, handler) { listeners.set(event, handler); },
      removeEventListener(event, handler) { assert.equal(listeners.get(event), handler); listeners.delete(event); }
    };
    const ee = {
      useState: () => [0, value => counts.push(value)],
      useEffect: effect => { cleanup = effect(); }
    };
    const Ze = async path => { requests.push(path); return { items: [{ execution: { stage: 'claim' } }] }; };
    const component = vm.runInNewContext('(' + source.slice(start, end) + ')', { ee, window, Ze });
    component({ role: 'carrier' });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(requests, ['/api/transport-applications?view=compact']);
    assert.deepEqual(counts, [1]);
    for (const event of ['focus', 'visibilitychange', 'online']) await listeners.get(event)?.();
    assert.equal(requests.length, 1);
    await listeners.get('transport-updated')();
    assert.equal(requests.length, 2);
    cleanup();
    assert.equal(listeners.size, 0);
    await listeners.get('transport-updated')?.();
    assert.equal(requests.length, 2);
  });
}

// The protected final dual-environment promotion removes the remaining polling
// while preserving exact root/staging bytes. This is not a live publication receipt.
test('Owner register copies stay identical and never poll the server', () => {
  const published = read('.', 'owner-registers-20261111.js');
  assert.equal(read('test', 'owner-registers-20261111.js'), published);
  assert.doesNotMatch(published, /setInterval\(|pollLiveRegisters|addEventListener\(['"]visibilitychange/);
  assert.match(published, /refresh\.onclick=\(\)=>void load\(id,host\)/);
  assert.match(published, /refresh\.onclick=\(\)=>void refreshAcceptance\(\)/);
});

// Legacy smoke tests retain their real denials, but cannot spend Staging quota on push.
for (const [file, probe] of [['issue47-late-staging.yml','/api/late-bid-drafts'],['lw-permanent-delete-staging.yml','/api/registry'],['owner-permanent-delete.yml','/api/registry']]) {
  test(file + ': source checks stay automatic; live checks are explicitly gated', () => {
    const yaml=read('.github/workflows',file);
    assert.match(yaml,/push:/); assert.match(yaml,/node --test/);
    assert.match(yaml,/workflow_dispatch:/); assert.match(yaml,/default: 'CANCEL'/);
    assert.ok(yaml.includes("github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main' && github.actor == 'hakaru4i-afk' && github.triggering_actor == 'hakaru4i-afk' && inputs.confirmation == 'STAGING API CHECK'"));
    assert.ok(yaml.includes("owner-portal-production-release"));
    assert.ok(yaml.includes(probe)); assert.match(yaml,/403/);
  });
}
test('QA observer: no background polling; initial load and explicit refresh only; concurrent clicks coalesce', async () => {
  const html=read('test','qa-observer.html');
  assert.doesNotMatch(html,/\bsetInterval\(/);
  const start=html.indexOf('let refreshing=false;'),end=html.indexOf('</script>',start);
  assert.ok(start>=0&&end>start);
  let release,handler,count=0;
  const wait=new Promise(resolve=>{release=resolve});
  const load=()=>{count++;return wait};
  const context={load,live:load,loadRobots:load,loadRelease:load,document:{getElementById(id){assert.equal(id,'refresh-qa');return {addEventListener(name,fn){assert.equal(name,'click');handler=fn}}}}};
  vm.runInNewContext(html.slice(start,end),context);
  assert.equal(count,4); await handler(); assert.equal(count,4);
  release(); await new Promise(resolve=>setImmediate(resolve));
  await handler(); assert.equal(count,8);
});

// These two one-off historical jobs have no local source test to retain.
for (const [file, probe] of [['issue47-api-smoke.yml','/api/task2'],['issue43-qa-smoke.yml','/api/requests?order=ISSUE43-NOT-A-REAL-ORDER']]) {
  test(file + ': historical live diagnostics require a protected explicit window', () => {
    const yaml=read('.github/workflows',file);
    assert.doesNotMatch(yaml,/^  (?:push|pull_request|schedule|workflow_run):/m);
    assert.match(yaml,/workflow_dispatch:/);
    assert.match(yaml,/default: 'CANCEL'/);
    const match=yaml.match(/^    if: >-\n((?:      [^\n]+\n)+)/m);
    assert.ok(match);
    assert.deepEqual(match[1].trim().split(/\s+&&\s+/).map(s=>s.trim()).sort(),[
      "github.event_name == 'workflow_dispatch'",
      "github.ref == 'refs/heads/main'",
      "github.ref_protected",
      "github.actor == 'hakaru4i-afk'",
      "github.actor_id == '349383214'",
      "github.triggering_actor == 'hakaru4i-afk'",
      "github.run_attempt == '1'",
      "inputs.confirmation == 'STAGING API CHECK'"
    ].sort());
    assert.match(yaml,/group: owner-portal-production-release/);
    assert.match(yaml,/cancel-in-progress: false/);
    assert.ok(yaml.includes(probe));
    assert.match(yaml,/401/); assert.match(yaml,/403/);
    for(const line of yaml.split('\n').filter(line=>line.includes('"$api/'))) assert.doesNotMatch(line,/--retry/);
  });
}
