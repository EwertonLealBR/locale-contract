import test from 'node:test';
import assert from 'node:assert/strict';
import { compareLocales, parseCatalog, preflightCatalog } from 'locale-contract';

test('preflight checks each unsupported string once and leaves pair mode alone', () => {
  const obj = Object.freeze({ hello: 'Olá {{name}}', invalid: '{', url: '%*s' });
  const report = preflightCatalog(obj);
  assert.equal(report.checked, 3);
  assert.equal(report.issues.length, 2);
  assert.equal(preflightCatalog(obj, { noPrintf: true }).issues.length, 1);
  assert.equal(compareLocales(obj, obj).issues.length, 4);
  assert.throws(() => preflightCatalog([]), TypeError);
  const circular = {};
  circular.self = circular;
  assert.throws(() => preflightCatalog(circular), RangeError);
});

function findings(a, b, options) {
  return compareLocales({ message: a }, { message: b }, options).issues;
}

function codes(a, b, options) {
  return findings(a, b, options).map(issue => issue.code);
}

test('same keys and names can hide a switch in either direction', () => {
  assert.deepEqual(findings('🚐 {city}', '🚐 {{city}}'), [{
    path: '/message', code: 'syntax-changed', slot: 'city',
    sourceOffset: 3, targetOffset: 3, from: 'brace', to: 'i18next'
  }]);
  assert.deepEqual(codes('{{city}}', '{city}'), ['syntax-changed']);
});

test('keeps percent-braces, template literals and single braces distinct', () => {
  for (const text of ['%{actor}', '$' + '{actor}', '{{actor}}', '%(actor)s']) {
    assert.deepEqual(codes(text, '{actor}'), ['syntax-changed']);
  }
});

test('exact matches take priority across repeated names and different syntaxes', () => {
  const a = '{{price, currency(BRL)}} {price} {{price, number}} {price}';
  const b = '{price} {{price, number}} {{price, currency(BRL)}}';
  assert.deepEqual(codes(a, b), ['placeholder-missing']);
  assert.deepEqual(codes(b, a), ['placeholder-added']);
  assert.deepEqual(codes(a, b + ' {price}'), []);
});

test('unicode identifiers, dotted paths, numeric names and mixed syntaxes', () => {
  const a = '{{usuário.ação}} {品名} {0} %(user-id)s';
  const b = '{0} %(user-id)s {{ usuário.ação }} {品名}';
  assert.deepEqual(codes(a, b), []);
  assert.deepEqual(codes('{0}', '%d'), ['placeholder-missing', 'placeholder-added']);
});

test('reordered format changes within dialects are never mislabeled as syntax changes', () => {
  const a = '%(total)d {{total, number}}';
  const b = '{{total, currency(BRL)}} %(total)s';
  assert.deepEqual(codes(a, b), ['format-changed', 'format-changed']);
});

test('detects both directions of i18next escaping changes', () => {
  const [disabled] = findings('{{ user.name }}', '{{- user.name}}');
  assert.equal(disabled.code, 'escaping-changed');
  assert.equal(disabled.unescaped, true);
  const [enabled] = findings('{{-name}}', '{{ name }}');
  assert.equal(enabled.unescaped, false);
});

test('formatter check preserves names and does not expose option contents', () => {
  const list = findings('{{amount, currency(PRIVATE)}}', '{{-amount, number}}');
  assert.deepEqual(list.map(x => x.code), ['escaping-changed', 'format-changed']);
  assert.doesNotMatch(JSON.stringify(list), /PRIVATE/);
  assert.deepEqual(codes('{{n, upper, lower}}', '{{ n , upper, lower }}'), []);
});

test('named printf reorders, but a translated variable is a different slot', () => {
  assert.deepEqual(codes('%(label)s: %(number)05d', '%(number)05d %(label)s'), []);
  assert.deepEqual(codes('Item %(id)s', 'Item %(nome)s'),
    ['placeholder-missing', 'placeholder-added']);
});

test('unnumbered printf uses argument order, precision, width and conversion', () => {
  assert.deepEqual(codes('%d: %s', '%s: %d'), ['format-changed', 'format-changed']);
  assert.deepEqual(codes('%03d %.2f %lld', '%d %.1f %ld'),
    ['format-changed', 'format-changed', 'format-changed']);
});

test('indexed printf reorders and can reuse an argument', () => {
  assert.deepEqual(codes('%1$s %2$d %1$s', '%2$d %1$s %1$s'), []);
  assert.deepEqual(codes('%1$s %2$d %1$s', '%2$d %1$s'), ['placeholder-missing']);
});

test('numbered rewrites require opt-in and must preserve the argument signature', () => {
  const options = { allowNumbered: true };
  assert.deepEqual(codes('%s %d', '%2$d %1$s'), ['syntax-changed', 'syntax-changed']);
  assert.deepEqual(codes('%s %d', '%2$d %1$s', options), []);
  assert.deepEqual(codes('%2$d %1$s', '%s %d', options), []);
  assert.deepEqual(codes('%s %d', '%2$s %1$d', options), ['format-changed', 'format-changed']);
});

test('escaped percent counts and numbers with a percentage in Portuguese', () => {
  assert.deepEqual(codes('20% off', '20% de desconto'), []);
  assert.deepEqual(codes('R$ 50,00', '€ 30,00'), []);
  assert.deepEqual(codes('%d%%', '%d%'), ['placeholder-missing']);
  assert.deepEqual(codes('%%s', '%s'), ['placeholder-missing', 'placeholder-added']);
  assert.deepEqual(codes('%% %s %{key}', '%{key}', { noPrintf: true }), []);
  assert.deepEqual(codes('%{key}', 'texto', { noPrintf: true }), ['placeholder-missing']);
});

for (const [sample, reason] of [
  ['{broken', 'unbalanced-braces'], ['{{value}', 'unbalanced-braces'],
  ['stray }', 'unbalanced-braces'], ['{wrong}}', 'unbalanced-braces'],
  ['{{value, }}', 'unsupported-braces'], ['{n, plural, one {a} other {b}}', 'unsupported-braces'],
  ['%0$s', 'invalid-index'], ['%99999999999999999999$s', 'invalid-index'],
  ['%2$s', 'index-gap'], ['%1$s %s', 'mixed-printf-addressing'],
  ['%(user)s %d', 'mixed-printf-addressing'], ['%()s', 'invalid-printf-name'],
  ['%*d', 'dynamic-width-or-precision'], ['%1$.*2$f', 'dynamic-width-or-precision']
]) {
  test('rejects ' + sample, () => {
    const [issue] = findings('valid', sample);
    assert.equal(issue.code, 'invalid-target');
    assert.equal(issue.reason, reason);
    assert.deepEqual(codes(sample, sample), ['invalid-source', 'invalid-target']);
  });
}

test('JSON Pointer paths distinguish separators, arrays and prototype-like keys', () => {
  const source = parseCatalog('{"a/b":[{"x~1":"{index}"}],"__proto__":"text","toString":"text"}');
  const target = parseCatalog('{"a/b":[{"x~1":"other"}],"constructor":"novo"}');
  const result = compareLocales(source, target);
  assert.equal(result.checked, 1);
  assert.deepEqual(result.issues.map(i => [i.path, i.code]), [
    ['/__proto__', 'missing-key'], ['/a~1b/0/x~01', 'placeholder-missing'],
    ['/toString', 'missing-key'], ['/constructor', 'extra-key']
  ]);
});

test('only one structural finding per missing subtree and type change', () => {
  const result = compareLocales({ a: { b: 'x' }, c: [1], d: null }, { c: {}, d: true });
  assert.deepEqual(result.issues, [
    { path: '/a', code: 'missing-key' },
    { path: '/c', code: 'type-changed', from: 'array', to: 'object' },
    { path: '/d', code: 'type-changed', from: 'null', to: 'boolean' }
  ]);
});

test('optional extra keys never mask missing fields or array growth', () => {
  const result = compareLocales({ a: ['x'], b: '' }, { a: ['y', 'z'], c: true }, { allowExtra: true });
  assert.deepEqual(result.issues.map(i => i.code), ['extra-key', 'missing-key']);
});

test('empty translations and unequal non-text metadata', () => {
  const result = compareLocales({ a: 'yes', b: true, c: null }, { a: ' \t ', b: false, c: null });
  assert.deepEqual(result.issues, [
    { path: '/a', code: 'empty-translation' },
    { path: '/b', code: 'metadata-changed' }
  ]);
});

test('duplicate keys, including escapes, cannot silently replace contracts', () => {
  assert.throws(() => parseCatalog('{"a":[{"key":1,"ke\\u0079":2}]}'), /Duplicate JSON key/);
  const obj = { key: [{ key: '{ "inner": "x" }' }, { key: '": \\\\' }], '"': '"' };
  assert.deepEqual(parseCatalog('\uFEFF' + JSON.stringify(obj)), obj);
  assert.throws(() => parseCatalog('{"a": "ok",}'), /Invalid JSON/);
  assert.throws(() => parseCatalog('[]'), /object/);
  assert.throws(() => compareLocales({}, null), /object/);
});

test('depth checks also cover arrays and in-memory cycles', () => {
  assert.throws(() => parseCatalog('{"a":' + '['.repeat(128) + ']'.repeat(128) + '}'), /depth/);
  const obj = {};
  obj.key = obj;
  assert.throws(() => compareLocales(obj, obj), /depth/);
});

test('many repeated placeholders and long prose compare without recursion', () => {
  const a = '{count} '.repeat(10000) + 'x'.repeat(100000);
  assert.deepEqual(codes(a, a + '{count}'), ['placeholder-added']);
});
