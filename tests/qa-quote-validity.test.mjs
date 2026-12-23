import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {qaQuoteValidity} from './helpers/qa-quote-validity.mjs';

test('positive quote stays valid after the former hardcoded expiry', () => {
  assert.deepEqual(qaQuoteValidity(Date.parse('2026-12-23T02:40:00Z')), {iso:'2027-01-22',csv:'22.01.2027'});
});
test('Minsk date boundary, leap year, and CSV/ISO round trip', () => {
  assert.deepEqual(qaQuoteValidity(Date.parse('2028-01-30T21:00:00Z')), {iso:'2028-03-01',csv:'01.03.2028'});
  assert.deepEqual(qaQuoteValidity(Date.parse('2028-01-30T20:59:59Z')), {iso:'2028-02-29',csv:'29.02.2028'});
  assert.throws(()=>qaQuoteValidity(NaN), TypeError);
});
test('both real browser suites use the same dynamic valid-through date for submit, import, and assertion', () => {
  for (const file of ['task12-isolated-browser.e2e.mjs','task12-published-qa20.e2e.mjs']) {
    const source=readFileSync(new URL(file,import.meta.url),'utf8');
    assert.match(source,/const quoteValidity=qaQuoteValidity\(\)/);
    assert.match(source,/\.fill\(quoteValidity\.iso\)/);
    assert.match(source,/quoteValidity\.csv/);
    assert.match(source,/inputValue\(\),quoteValidity\.iso/);
    assert.doesNotMatch(source,/2026-12-20|20\.12\.2026/);
  }
});
