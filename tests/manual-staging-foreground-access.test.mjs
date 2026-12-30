import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('../test/manual-app.js', import.meta.url), 'utf8');
const monitorStart = source.indexOf('function fqAccessMonitor(');
const gateStart = source.indexOf('function Dy(', monitorStart);
const gateEnd = source.indexOf('const auditFilterRoles', gateStart);

test('Manual Staging keeps a single entry check and revokes a changed session locally', async () => {
  assert.ok(monitorStart > 0 && gateStart > monitorStart && gateEnd > gateStart);
  const monitor = runInNewContext(source.slice(monitorStart, gateStart) + '\nfqAccessMonitor', {AbortController});
  const requests = [], verified = [], denied = [];
  let identity = 'owner', finish;
  const access = monitor({
    identity: () => identity,
    read: options => {
      requests.push(options);
      return new Promise(resolve => { finish = resolve; });
    },
    verified: value => verified.push(value),
    denied: (...values) => denied.push(values)
  });
  for (let check = 0; check < 20; check++) access.checkIdentity();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].maxAttempts, 2);
  finish({access: {role: 'owner'}});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(verified[0].role, 'owner');

  identity = 'other session';
  access.checkIdentity();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].signal.aborted, true);
  assert.deepEqual(denied, [['DENIED', true]]);

  const wiring = source.slice(gateStart, gateEnd);
  assert.match(wiring, /fqStartupRead\("\/api\/access"/);
  assert.match(wiring, /monitor\.checkIdentity\(\)/);
  assert.match(wiring, /location\.reload\(\)/);
  assert.doesNotMatch(wiring, /setInterval|setTimeout|"focus"|"visibilitychange"|"online"/);
  assert.doesNotMatch(source, /\/api\/site-events/);
});

test('Manual Staging does not open a cabinet after a denied entry check', async () => {
  const monitor = runInNewContext(source.slice(monitorStart, gateStart) + '\nfqAccessMonitor', {AbortController});
  const denied = [];
  monitor({
    identity: () => 'manual session',
    read: async () => ({denied: true}),
    verified: () => assert.fail('denied access must not open a cabinet'),
    denied: (...values) => denied.push(values)
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(denied, [['DENIED', false]]);
});
