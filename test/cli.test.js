import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = 'examples/en.json';
const ok = 'examples/pt-BR.json';
const broken = 'examples/pt-BR.broken.json';

function run(...args) {
  const result = spawnSync(process.execPath, ['bin/locale-contract.js', ...args], {
    cwd: root, encoding: 'utf8', timeout: 10000
  });
  assert.ifError(result.error);
  return result;
}

// Only remove files created by this test.
function fixture(t, data) {
  const dir = mkdtempSync(join(tmpdir(), 'locale-contract-'));
  const file = join(dir, 'private-catalog.json');
  writeFileSync(file, data);
  t.after(() => {
    unlinkSync(file);
    rmdirSync(dir);
  });
  return file;
}

test('pipe forms work with comparison, preflight and redacted JSON', t => {
  const a = fixture(t, '{"PRIVATE":"one|{items} files"}');
  const b = fixture(t, '{"PRIVATE":"{items} arquivo|arquivos"}');
  assert.equal(run(a, b).status, 0);
  const result = run('--pipe-forms', '--json', a, b);
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).issues.map(i => i.form), [1, 2]);
  const redacted = run('--pipe-forms', '--json', '--redact', a, b);
  assert.equal(redacted.status, 1);
  assert.doesNotMatch(redacted.stdout + redacted.stderr, /PRIVATE|items|arquivo|form|offset/i);
  const empty = fixture(t, '{"PRIVATE":"one| "}');
  const checked = run('--pipe-forms', '--preflight', '--json', empty);
  assert.equal(checked.status, 1);
  assert.equal(JSON.parse(checked.stdout).issues[0].reason, 'empty-form');
});

test('clean example succeeds and documents the number of compared strings', () => {
  const result = run('--json', '--', source, ok);
  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), { checked: 7, total: 0, counts: {}, issues: [] });
});

test('preflight checks one catalog once, including unsupported nested syntax', t => {
  const path = fixture(t, JSON.stringify({ 'a/b~': ['Hello {city}', '{n, plural, one {A} other {B}}'], n: 5 }));
  const result = run('--preflight', '--json', path);
  assert.equal(result.status, 1);
  const report = JSON.parse(result.stdout);
  assert.equal(report.checked, 2);
  assert.equal(report.total, 1);
  assert.equal(report.issues[0].path, '/a~1b~0/1');
  assert.equal(report.issues[0].code, 'invalid-source');
  const safe = run('--preflight', '--json', '--redact', path);
  assert.deepEqual(JSON.parse(safe.stdout), { checked: 2, total: 1, counts: { 'invalid-source': 1 } });
  assert.equal(safe.stderr, '');
});

test('preflight rejects empty input, duplicate keys and pair-only options', t => {
  const empty = run('--preflight', '--json', fixture(t, '{"n":3}'));
  assert.equal(empty.status, 1);
  assert.deepEqual(JSON.parse(empty.stdout).counts, { 'no-strings': 1 });
  assert.equal(run('--preflight', fixture(t, '{"x":1,"x":2}')).status, 2);
  for (const args of [[], [source, ok], ['--allow-extra', ok], ['--allow-numbered', ok]]) {
    assert.equal(run('--preflight', ...args).status, 2);
  }
});

test('preflight separates grammar coverage from translation accuracy', t => {
  assert.equal(run('--preflight', broken).status, 0);
  const url = fixture(t, '{"link":"%2$s"}');
  assert.equal(run('--preflight', url).status, 1);
  assert.equal(run('--preflight', '--no-printf', url).status, 0);
  assert.match(run('--preflight', source).stdout, /7 strings checked, 0 findings/);
});

test('one report contains seven independent findings from the broken fixture', () => {
  const result = run('--json', source, broken);
  assert.equal(result.status, 1);
  assert.equal(result.stderr, '');
  const report = JSON.parse(result.stdout);
  assert.equal(report.checked, 7);
  assert.equal(report.total, 7);
  assert.equal(report.issues.length, 7);
  assert.equal(report.counts['format-changed'], 2);
  assert.equal(report.counts['escaping-changed'], 1);
  assert.doesNotMatch(result.stdout, /Boas-vindas|Enviar|Welcome|currency/);
});

test('redaction omits key names, slots and offsets in either mode', () => {
  for (const flags of [[], ['--json']]) {
    const result = run(...flags, '--redact', source, broken);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /syntax-changed/);
    assert.doesNotMatch(result.stdout, /checkout|city|Offset|user\.name|sku|issues/);
  }
});

test('input errors do not include private file contents or filenames', t => {
  const invalid = fixture(t, '{"private-key":"private-text",}');
  const binary = fixture(t, new Uint8Array([255, 252]));
  for (const path of [invalid, binary, 'private-missing.json', 'examples']) {
    const result = run('--json', source, path);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /target:/);
    assert.doesNotMatch(result.stderr, /private|examples|Error:|node_modules/);
  }
});

test('usage errors and help have distinct exit statuses', () => {
  assert.equal(run('--bogus', source, ok).status, 2);
  assert.equal(run(source).status, 2);
  const result = run('--help');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /--allow-numbered/);
});

test('profiles pass through to the library', t => {
  const a = fixture(t, '{"title":"%s %d"}');
  const b = fixture(t, '{"title":"%2$d %1$s", "new":"value"}');
  assert.equal(run('--allow-extra', a, b).status, 1);
  assert.equal(run('--allow-extra', '--allow-numbered', a, b).status, 0);
  assert.equal(run('--allow-extra', '--no-printf', a, b).status, 0);
});

test('control characters in keys stay escaped and JSON output round-trips', t => {
  const key = '\n::warning::\u001b[31m\u202e##vso[task]';
  const a = fixture(t, JSON.stringify({ [key]: '{n}' }));
  const b = fixture(t, '{}');
  for (const flags of [[], ['--json']]) {
    const result = run(...flags, a, b);
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.stdout, /\n::|\u001b|\u202e|##vso/);
    if (flags.length) assert.equal(JSON.parse(result.stdout).issues[0].path, '/' + key);
  }
});
