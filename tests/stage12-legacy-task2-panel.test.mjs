import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';

const acceptedPanelBlob = 'ac771cfa54fde0eca85cf9fd47a569396cbb32a2';
const acceptedTranslationsBlob = '784d55894f6bf6cb475cf6cc7e79b939c231db6c';
const staging = new URL('../test/', import.meta.url);
const load = file => readFileSync(new URL(file, staging));
const gitBlob = bytes => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');

test('Stage 12 serves the accepted legacy Task2 panel under both asset paths', () => {
  const panel = load('task2-panel.js');
  const served = 'task2-panel-sidebar-only-20261107.js';

  assert.equal(gitBlob(panel), acceptedPanelBlob);
  assert.deepEqual(load(served), panel);
  assert.equal(gitBlob(load('task2-i18n.js')), acceptedTranslationsBlob);
  assert.ok(load('index.html').includes(`src="./${served}?v=${acceptedPanelBlob.slice(0, 12)}"`));
});
