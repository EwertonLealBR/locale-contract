import test from 'node:test';
import assert from 'node:assert/strict';
import { compareLocales, preflightCatalog } from '../src/index.js';

const options = { pipeForms: true };
const pair = (a, b, opts = options) => compareLocales({ label: a }, { label: b }, opts);

test('moving a slot between forms is invisible in the default whole-string mode', () => {
  const a = '{n} file|{n} files';
  const b = 'arquivo|{n} + {n} arquivos';
  assert.deepEqual(pair(a, b, {}), { checked: 1, issues: [] });
  assert.deepEqual(pair(a, b), { checked: 1, issues: [
    { path: '/label', code: 'placeholder-missing', form: 1, slot: 'n', syntax: 'brace', sourceOffset: 0 },
    { path: '/label', code: 'placeholder-added', form: 2, slot: 'n', syntax: 'brace', targetOffset: 14 }
  ] });
});

test('compare form counts before matching slots and keep literal pipes by default', () => {
  for (const [source, target] of [['one|many', 'um ou mais'], ['one', 'um|muitos']]) {
    assert.deepEqual(pair(source, target, {}).issues, []);
    assert.deepEqual(pair(source, target).issues, [{
      path: '/label', code: 'form-count-changed',
      from: source.split('|').length, to: target.split('|').length
    }]);
  }
});

test('form numbers start at one and offsets count UTF-16 units across the full message', () => {
  const a = '🧁|{n} items';
  const b = 'um|🍥 {{n}} itens';
  const [issue] = pair(a, b).issues;
  assert.deepEqual(issue, {
    path: '/label', code: 'syntax-changed', form: 2, sourceOffset: 3, targetOffset: 6,
    slot: 'n', from: 'brace', to: 'i18next'
  });
});

test('blank or malformed forms identify the offending side in preflight and comparison', () => {
  for (const [text, form, offset, reason] of [
    [' |many', 1, 0, 'empty-form'], ['one|  |many', 2, 4, 'empty-form'],
    ['one|', 2, 4, 'empty-form'], ['one|🧁 {oops', 2, 7, 'unbalanced-braces']
  ]) {
    const info = { path: '/label', reason, offset, form };
    const preflight = preflightCatalog({ label: text }, options);
    assert.deepEqual(preflight, { checked: 1, issues: [{ ...info, code: 'invalid-source' }] });
    assert.deepEqual(pair('one|many', text).issues, [{ ...info, code: 'invalid-target' }]);
  }
});

test('each independent form starts its own printf argument list', () => {
  const a = '%d file|%1$d files';
  const b = '%d arquivo|%d arquivos';
  assert.equal(preflightCatalog({ count: a }).issues[0].reason, 'mixed-printf-addressing');
  assert.deepEqual(preflightCatalog({ count: a }, options).issues, []);
  assert.deepEqual(pair(a, b, { ...options, allowNumbered: true }).issues, []);
  assert.equal(pair(a, b).issues[0].form, 2);
  assert.deepEqual(pair('%s|%d', '%d|%s', { ...options, noPrintf: true }).issues, []);
});

test('ordinary strings retain their reporting format, with a path per string', () => {
  for (const b of ['ok', '{other}', '', '{oops']) {
    assert.deepEqual(pair('{n}', b), pair('{n}', b, {}));
  }
  const result = compareLocales({ 'a/b': ['x|{n}'] }, { 'a/b': ['x|y'] }, options);
  assert.equal(result.checked, 1);
  assert.equal(result.issues[0].path, '/a~1b/0');
  assert.equal(result.issues[0].form, 2);
});

test('bounded split rejects excess forms without expanding a long delimiter run', () => {
  const max = Array(128).fill('x').join('|');
  assert.deepEqual(pair(max, max).issues, []);
  const text = 'x|'.repeat(200000) + 'y';
  const result = preflightCatalog({ label: text }, options);
  assert.deepEqual(result.issues, [
    { path: '/label', code: 'invalid-source', reason: 'too-many-forms', offset: 255 }
  ]);
});
