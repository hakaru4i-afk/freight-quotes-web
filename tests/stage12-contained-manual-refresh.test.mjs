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
    // The sole focus listener belongs to the bounded access security monitor,
    // not to a business-data refresh or a general status poll.
    assert.deepEqual([...source.matchAll(/addEventListener\(["'](?:visibilitychange|focus|online)["'][^)]*\)/g)].map(m=>m[0]),['addEventListener("focus",revalidate)']);
    assert.match(source,/function fqAccessMonitor\(/);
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

