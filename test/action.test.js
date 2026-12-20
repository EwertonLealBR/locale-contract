import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, readFileSync, writeFileSync, symlinkSync, rmSync } from 'node:fs';

const runner = fileURLToPath(new URL('../action.mjs', import.meta.url));

function invoke(t, left, right, options = {}, setup) {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-check-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, 'outputs');
  writeFileSync(output, '');
  writeFileSync(join(dir, 'source en.json'), left);
  writeFileSync(join(dir, 'target.json'), right);
  if (setup) setup(dir);
  const run = spawnSync(process.execPath, [runner], {
    encoding: 'utf8',
    env: {
      GITHUB_WORKSPACE: dir, GITHUB_OUTPUT: output, INPUT_SOURCE: 'source en.json',
      INPUT_TARGET: 'target.json', ...options
    }
  });
  const log = run.stdout + run.stderr;
  assert.doesNotMatch(log, /PRIVATE|catalog-check-|::notice::/);
  return { exit: run.status, log, output: readFileSync(output, 'utf8') };
}

const a = '{"PRIVATE":"Welcome {{name}}"}';
const b = '{"PRIVATE":"Olá {{name}}"}';

test('pipe forms require explicit opt-in and never expose a key or variable', t => {
  const left = '{"PRIVATE":"one|{count} files"}';
  const right = '{"PRIVATE":"{count} arquivo|arquivos"}';
  assert.equal(invoke(t, left, right).exit, 0);
  const result = invoke(t, left, right, { 'INPUT_PIPE-FORMS': 'true' });
  assert.equal(result.exit, 1);
  assert.equal(result.output, 'checked=1\nfindings=2\n');
  assert.doesNotMatch(result.log, /arquivo|count|PRIVATE/);
  assert.equal(invoke(t, left, right, { 'INPUT_PIPE-FORMS': 'yes' }).exit, 2);
});

test('passes a valid pair with spaces in file names', t => {
  const run = invoke(t, a, b);
  assert.equal(run.exit, 0);
  assert.equal(run.output, 'checked=1\nfindings=0\n');
});

test('reports only totals for a broken translation and a log-like key', t => {
  const run = invoke(t, a, '{"PRIVATE":"Olá {{- name}}","::notice::":"PRIVATE"}');
  assert.equal(run.exit, 1);
  assert.match(run.log, /escaping-changed 1/);
  assert.match(run.log, /extra-key 1/);
  assert.equal(run.output, 'checked=1\nfindings=2\n');
});

test('rejects empty comparisons without claiming a passing result', t => {
  const run = invoke(t, '{}', '{}');
  assert.equal(run.exit, 1);
  assert.match(run.log, /No string pairs/);
});

test('accepts explicit boolean settings and rejects ambiguous settings', t => {
  const changed = '{"PRIVATE":"Olá {{name}}","extra":"value"}';
  assert.equal(invoke(t, a, changed, { 'INPUT_ALLOW-EXTRA': 'true' }).exit, 0);
  assert.equal(invoke(t, a, changed, { 'INPUT_ALLOW-EXTRA': 'yes' }).exit, 2);
  assert.equal(invoke(t, '{"x":"%s"}', '{"x":"%1$s"}', { 'INPUT_ALLOW-NUMBERED': 'true' }).exit, 0);
  assert.equal(invoke(t, '{"x":"%s"}', '{"x":"x"}', { 'INPUT_NO-PRINTF': 'true' }).exit, 0);
});

test('rejects invalid input without returning a finding count', t => {
  for (const value of ['PRIVATE', '{"PRIVATE":1,"PRIVATE":2}', Buffer.from([255])]) {
    const run = invoke(t, value, b);
    assert.equal(run.exit, 2);
    assert.equal(run.output, '');
  }
});

test('rejects absolute paths, parent segments and unreadable locations', t => {
  for (const path of ['../target.json', 'sub/../target.json', '/PRIVATE', 'X:\\PRIVATE', '.', 'missing']) {
    assert.equal(invoke(t, a, b, { INPUT_TARGET: path }).exit, 2);
  }
});

test('rejects symlinks inside the checkout', { skip: process.platform === 'win32' }, t => {
  const run = invoke(t, a, b, { INPUT_TARGET: 'alias.json' }, dir => {
    symlinkSync('target.json', join(dir, 'alias.json'));
  });
  assert.equal(run.exit, 2);
});
