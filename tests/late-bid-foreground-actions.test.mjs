import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const asset = 'late-bid-staging-3ff2c9ab03f5.js';
const order = 'QA-LATE-1';
const notificationId = 'fixture-notice';
const reason = 'Причина ручного снятия';
const endpoint = '/api/late-bid-drafts';
const serverError = 'Не удалось сохранить подготовку';
const entries = [
  ['Production', 'index.html', '/', asset],
  ['Staging', 'test/index.html', '/test/', 'test/' + asset],
  ['Manual', 'test/manual/index.html', '/test/manual/', 'test/' + asset],
];

function events() {
  const handlers = new Map();
  return {
    addEventListener(type, handler) {
      const current = handlers.get(type) ?? [];
      current.push(handler);
      handlers.set(type, current);
    },
    emit(type, event) {
      return Promise.all((handlers.get(type) ?? []).map(handler => handler(event)));
    },
  };
}

// A redraw creates new controls, so unlocking a detached button cannot pass.
function element() {
  return {
    children: [], dataset: {}, style: {}, disabled: false, title: '', textContent: '',
    set innerHTML(html) {
      this.children = [];
      for (const [, attributes] of html.matchAll(/<(?:button|p)\b([^>]*)>/g)) {
        const node = element();
        if (attributes.includes('data-late-status')) node.dataset.lateStatus = '';
        else if (attributes.includes('data-late-refresh')) node.dataset.lateRefresh = '';
        else if (attributes.includes('data-late-action')) {
          for (const [, name, value] of attributes.matchAll(/data-(late-action|order|notification)="([^"]*)"/g)) {
            node.dataset[name === 'late-action' ? 'lateAction' : name] = value;
          }
          node.disabled = /\bdisabled\b/.test(attributes);
        } else continue;
        this.children.push(node);
      }
    },
    contains(node) { return this.children.some(child => child === node || child.contains(node)); },
    querySelector(selector) {
      if (selector.startsWith('#')) return this.children.find(node => '#' + node.id === selector) ?? null;
      const key = { '[data-late-refresh]': 'lateRefresh', '[data-late-status]': 'lateStatus' }[selector];
      return this.children.find(node => key in node.dataset) ?? null;
    },
    closest() { return null; },
    append(node) { this.children.push(node); },
    prepend(node) { this.children.unshift(node); },
    insertAdjacentElement(_where, node) { this.prepend(node); },
    insertAdjacentHTML(_where, html) {
      const fragment = element();
      fragment.innerHTML = html;
      this.children.push(...fragment.children);
    },
    setAttribute() {},
  };
}

async function fixture(entry, { owner = false, winnerSelected = false } = {}) {
  const [, htmlPath, path, jsPath] = entry;
  const entryUrl = new URL('../' + htmlPath, import.meta.url);
  const html = await readFile(entryUrl, 'utf8');
  const urls = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)]
    .map(([, src]) => new URL(src, entryUrl)).filter(url => url.pathname.endsWith('/' + asset));
  assert.equal(urls.length, 1);
  assert.equal(urls[0].pathname, new URL('../' + jsPath, import.meta.url).pathname);
  const source = await readFile(urls[0], 'utf8');

  const role = owner ? 'owner' : 'carrier';
  let host;
  const winner = { ...element(), textContent: 'Выбрать этот вариант', title: 'Выбор доступен' };
  const otherWinner = { ...winner, disabled: true, title: 'Ограничение другой заявки' };
  winner.closest = () => ({ textContent: order });
  otherWinner.closest = () => ({ textContent: 'OTHER-ORDER' });
  function buildHost() {
    host = element();
    host.querySelectorAll = selector => selector === '.offer-selection-control button' ? [winner, otherWinner] : [];
  }
  buildHost();
  let attached = true;
  const panel = () => host.querySelector(owner ? '#late-bid-controls-owner' : '#late-bid-controls');
  const actions = () => (panel()?.children ?? []).filter(node => 'lateAction' in node.dataset);
  const location = {
    pathname: '/freight-quotes-web' + path,
    hash: owner ? '#offers' : '',
    search: owner ? '' : '?page=quote&order=' + order,
  };
  const document = {
    ...events(), documentElement: element(), createElement: element,
    querySelector(selector) {
      const hostSelector = owner ? '.cabinet-app[data-cabinet-role="owner"] .cabinet-panel[data-section="offers"]' : 'main .form-shell';
      return attached && selector === hostSelector ? host : null;
    },
    querySelectorAll: selector => selector.includes('[data-late-action]') ? actions() : [],
  };
  let promptValue = reason;
  const window = {
    ...events(), freightAccess: { login: 'fixture', role },
    dispatchEvent() {}, prompt: () => promptValue, confirm: () => true,
  };
  const calls = [];
  const timers = [];
  const readDeadlines = [];
  let active = owner;
  let failNextPost = false;
  let obscureNextPost = false;
  let pendingRead;
  let pendingWrite;
  let observe;
  async function fetch(url, options) {
    const body = options.body ? JSON.parse(options.body) : null;
    assert.equal(url, body || owner ? endpoint : endpoint + '?order=' + order);
    assert.equal(options.method ?? 'GET', body ? 'POST' : 'GET');
    calls.push({ request: body ? body.action : 'get', body, signal: options.signal });
    if (body && failNextPost) {
      failNextPost = false;
      return { ok: false, status: 409, json: async () => ({ error: serverError }) };
    }
    if (body) {
      if (pendingWrite) {
        const write = pendingWrite;
        pendingWrite = null;
        await write;
      }
      active = body.action === 'start';
      if (obscureNextPost) {
        obscureNextPost = false;
        return { ok: true, status: 200, json: async () => { throw Error('Body truncated'); } };
      }
    }
    const snapshot = {
      ok: true,
      role,
      items: active ? [{
        order_code: order, status: 'active', winner_count: Number(winnerSelected),
        notification_id: notificationId, started_at: '2026-01-01T10:00:00Z', carrier_login: 'fixture',
      }] : [],
      assigned: [{ order_code: order, notification_id: notificationId, deadline: '2000-01-01T00:00:00Z', has_winner: winnerSelected }],
    };
    let json = async () => snapshot;
    if (!body && pendingRead) {
      const { promise, respectAbort, afterHeaders } = pendingRead;
      pendingRead = null;
      const waitForRead = async () => {
        if (!respectAbort) return promise;
        const aborted = new Promise((_, reject) => {
          options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
        });
        return Promise.race([promise, aborted]);
      };
      if (afterHeaders) {
        json = async () => {
          await waitForRead();
          return snapshot;
        };
      } else {
        await waitForRead();
      }
    }
    return { ok: true, status: 200, json };
  }
  vm.runInNewContext(source, {
    document, window, location, fetch, URLSearchParams, Event, AbortController,
    AbortSignal: {
      any: signals => AbortSignal.any(signals),
      timeout(ms) {
        assert.equal(ms, 15000);
        const deadline = new AbortController();
        readDeadlines.push(deadline);
        return deadline.signal;
      },
    },
    MutationObserver: class { constructor(handler) { observe = handler; } observe() {} },
    setInterval: () => timers.push('interval'), setTimeout: () => timers.push('timeout'),
  }, { filename: jsPath });
  function click(node, selector) {
    assert.ok(node, 'Control exists in the current render');
    return document.emit('click', {
      target: { closest: query => query.includes(selector) ? node : null },
      preventDefault() {}, stopImmediatePropagation() {},
    });
  }
  const action = name => actions().find(node => node.dataset.lateAction === name);
  await settle();
  return {
    calls, timers, action, window, winner, otherWinner,
    interact(name) {
      const node = action(name);
      assert.equal(node?.disabled, false, name + ' is enabled in the current render');
      return click(node, '[data-late-action]');
    },
    refresh: () => click(panel()?.querySelector('[data-late-refresh]'), '[data-late-refresh]'),
    status: () => panel()?.querySelector('[data-late-status]')?.textContent,
    rejectNextPost() { failNextPost = true; },
    obscureNextPost() { obscureNextPost = true; },
    prompt(value) { promptValue = value; },
    holdNextWrite() {
      let release;
      pendingWrite = new Promise(resolve => { release = resolve; });
      return release;
    },
    async detach() {
      attached = false;
      observe();
      await settle();
    },
    async remount() {
      buildHost();
      attached = true;
      observe();
      await settle();
    },
    holdNextRead({ respectAbort = false, afterHeaders = false } = {}) {
      let release;
      pendingRead = { respectAbort, afterHeaders, promise: new Promise(resolve => { release = resolve; }) };
      return release;
    },
    expireLatestRead() { readDeadlines.at(-1).abort(new Error('Read timed out')); },
    async redraw() {
      observe();
      await window.emit('hashchange');
      await document.emit('visibilitychange');
      await window.emit('focus');
      await settle();
    },
  };
}

const settle = () => new Promise(resolve => setImmediate(resolve));
const requests = page => page.calls.map(({ request }) => request);
const bodies = page => page.calls.filter(call => call.body).map(call => call.body);
const payload = (action, reason = '') => ({ action, order, notificationId, reason });

test('the canonical late-bid implementation has one staging entry guard', async () => {
  const assetUrl = path => new URL('../' + path, import.meta.url);
  const [production, staging, canonical] = await Promise.all([
    readFile(assetUrl(asset), 'utf8'),
    readFile(assetUrl('test/' + asset), 'utf8'),
    readFile(assetUrl('test/late-bid-staging.js'), 'utf8'),
  ]);
  const guard = 'if(!location.pathname.includes("/test/"))return;';
  assert.equal(staging, canonical);
  assert.equal(staging.split(guard).length, 2);
  assert.equal(staging.replace(guard, ''), production);
});

for (const entry of entries) {
  const [name] = entry;
  test(name + ': carrier starts and cancels without a timer or manual refresh', async () => {
    const page = await fixture(entry);
    await page.interact('start');
    assert.equal(page.window.freightLateDraftActive, true);
    await page.interact('cancel');
    assert.equal(page.window.freightLateDraftActive, false);
    assert.equal(page.action('start')?.disabled, false);
    await page.redraw();
    assert.deepEqual(requests(page), ['get', 'start', 'get', 'cancel', 'get']);
    assert.deepEqual(bodies(page), [payload('start'), payload('cancel')]);
    assert.deepEqual(page.timers, []);
  });

  test(name + ': a same-view form replacement reuses the verified snapshot', async () => {
    const page = await fixture(entry);
    await page.detach();
    await page.remount();
    assert.deepEqual(requests(page), ['get']);
    assert.equal(page.action('start')?.disabled, false);
  });

  test(name + ': a write and readback can settle across form replacements', async () => {
    const page = await fixture(entry);
    const releaseWrite = page.holdNextWrite();
    const write = page.interact('start');
    await settle();
    assert.deepEqual(requests(page), ['get', 'start']);
    await page.detach();
    const releaseRead = page.holdNextRead();
    try {
      releaseWrite();
      await settle();
      assert.deepEqual(requests(page), ['get', 'start', 'get']);
      await page.remount();
      assert.equal(page.action('start')?.disabled, true, 'An unresolved readback cannot enable the old action');
      await page.detach();
    } finally {
      releaseRead();
      await write;
    }
    await page.remount();
    assert.equal(page.action('start'), undefined);
    assert.equal(page.action('cancel')?.disabled, false);
    assert.deepEqual(requests(page), ['get', 'start', 'get']);
    assert.deepEqual(bodies(page), [payload('start')]);
  });

  test(name + ': an unknown write acknowledgment survives a detached form and requires explicit refresh', async () => {
    const page = await fixture(entry);
    const releaseWrite = page.holdNextWrite();
    page.obscureNextPost();
    const write = page.interact('start');
    try {
      await settle();
      await page.detach();
    } finally {
      releaseWrite();
      await write;
    }
    await page.remount();
    assert.match(page.status(), /Результат действия не подтверждён/);
    assert.notEqual(page.action('start')?.disabled, false);
    assert.deepEqual(requests(page), ['get', 'start']);
    await page.refresh();
    await settle();
    assert.equal(page.action('cancel')?.disabled, false);
    assert.deepEqual(requests(page), ['get', 'start', 'get']);
    assert.deepEqual(bodies(page), [payload('start')]);
  });

  test(name + ': rejected writes report the error and allow an explicit retry', async () => {
    const page = await fixture(entry);
    page.rejectNextPost();
    await page.interact('start');
    assert.equal(page.status(), serverError);
    await page.redraw();
    assert.deepEqual(requests(page), ['get', 'start']);
    await page.interact('start');
    assert.equal(page.action('cancel')?.disabled, false);
    assert.deepEqual(requests(page), ['get', 'start', 'start', 'get']);
  });

  test(name + ': a pre-write GET cannot replace the fresh post-write read', async () => {
    const page = await fixture(entry);
    const release = page.holdNextRead();
    await page.refresh();
    const write = page.interact('start');
    try {
      await settle();
      assert.equal(page.calls[1].signal.aborted, true);
      assert.deepEqual(requests(page), ['get', 'get', 'start', 'get']);
      assert.equal(page.action('cancel')?.disabled, false);
    } finally {
      release();
      await write;
    }
    assert.equal(page.action('start'), undefined);
    assert.equal(page.action('cancel')?.disabled, false);
    assert.deepEqual(requests(page), ['get', 'get', 'start', 'get']);
  });

  test(name + ': controls rendered for a previous role cannot send a write', async () => {
    const page = await fixture(entry);
    page.window.freightAccess.role = 'owner';
    await page.interact('start');
    assert.deepEqual(requests(page), ['get']);
  });

  for (const afterHeaders of [false, true]) {
    const phase = afterHeaders ? 'while reading the response body' : 'before response headers';
    test(name + ': a readback timeout ' + phase + ' requires an explicit refresh', async () => {
      const page = await fixture(entry);
      const release = page.holdNextRead({ respectAbort: true, afterHeaders });
      const write = page.interact('start');
      try {
        await settle();
        assert.deepEqual(requests(page), ['get', 'start', 'get']);
        page.expireLatestRead();
        await write;
        assert.match(page.status(), /Read timed out/);
        assert.equal(page.action('start')?.disabled, true);
      } finally {
        release();
      }
      await page.refresh();
      await settle();
      assert.equal(page.action('cancel')?.disabled, false);
      assert.deepEqual(requests(page), ['get', 'start', 'get', 'get']);
    });
  }

  test(name + ': an unreadable write acknowledgment cannot permit a replay', async () => {
    const page = await fixture(entry);
    const release = page.holdNextRead();
    await page.refresh();
    page.obscureNextPost();
    try {
      await page.interact('start');
      assert.equal(page.calls[1].signal.aborted, true);
      assert.match(page.status(), /Результат действия не подтверждён/);
      assert.equal(page.action('start')?.disabled, true);
    } finally {
      release();
    }
    await page.redraw();
    assert.equal(page.action('start')?.disabled, true);
    assert.deepEqual(requests(page), ['get', 'get', 'start']);
    await page.refresh();
    await settle();
    assert.equal(page.action('cancel')?.disabled, false);
    assert.deepEqual(requests(page), ['get', 'get', 'start', 'get']);
  });

  test(name + ': Owner resolves eligible drafts and releases the matching winner guard', async () => {
    const page = await fixture(entry, { owner: true });
    assert.equal(page.winner.disabled, true);
    page.prompt('коротко');
    await page.interact('resolve');
    assert.deepEqual(requests(page), ['get']);
    page.prompt(reason);
    page.rejectNextPost();
    await page.interact('resolve');
    assert.equal(page.status(), serverError);
    assert.equal(page.winner.disabled, true);
    await page.interact('resolve');
    assert.equal(page.action('resolve'), undefined);
    assert.equal(page.winner.disabled, false);
    assert.equal(page.winner.title, 'Выбор доступен');
    assert.equal(page.otherWinner.disabled, true);
    assert.equal(page.otherWinner.title, 'Ограничение другой заявки');
    assert.deepEqual(requests(page), ['get', 'resolve', 'resolve', 'get']);
    assert.deepEqual(bodies(page), [payload('resolve', reason), payload('resolve', reason)]);
    const decided = await fixture(entry, { owner: true, winnerSelected: true });
    assert.equal(decided.action('resolve'), undefined);
    assert.deepEqual(requests(decided), ['get']);
  });
}
