import { appendFileSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, sep, win32 } from 'node:path';
import { compareLocales, parseCatalog } from './src/index.js';

// Keep input names out of shell commands and all user data out of log lines.
function load(root, input) {
  if (!input || win32.isAbsolute(input) || /^[A-Za-z]:/.test(input)) throw Error();
  const parts = input.split(/[\\/]/);
  if (parts.includes('..')) throw Error();
  let path = root;
  for (const part of parts) {
    path = join(path, part);
    if (lstatSync(path).isSymbolicLink()) throw Error();
  }
  const actual = realpathSync(path);
  const rel = relative(root, actual);
  if (!rel || isAbsolute(rel) || rel.split(sep)[0] === '..') throw Error();
  const stat = lstatSync(actual);
  if (!stat.isFile() || stat.size > 8 * 1024 * 1024) throw Error();
  const bytes = readFileSync(actual);
  return parseCatalog(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
}

function flag(key) {
  const value = process.env['INPUT_' + key] ?? 'false';
  if (value !== 'true' && value !== 'false') throw Error();
  return value === 'true';
}

function run() {
  const root = realpathSync(process.env.GITHUB_WORKSPACE);
  const { checked, issues } = compareLocales(
    load(root, process.env.INPUT_SOURCE),
    load(root, process.env.INPUT_TARGET),
    {
      allowExtra: flag('ALLOW-EXTRA'),
      allowNumbered: flag('ALLOW-NUMBERED'),
      noPrintf: flag('NO-PRINTF'),
      pipeForms: flag('PIPE-FORMS')
    }
  );

  appendFileSync(process.env.GITHUB_OUTPUT, 'checked=' + checked + '\nfindings=' + issues.length + '\n');
  console.log(checked + ' string pairs checked, ' + issues.length + ' findings');
  const counts = new Map();
  for (const { code } of issues) counts.set(code, (counts.get(code) ?? 0) + 1);
  for (const [code, count] of counts) console.log(code, count);
  if (issues.length) {
    console.error('::error::Translation contracts differ. Use the local CLI to inspect keys.');
    return 1;
  }
  if (!checked) {
    console.error('::error::No string pairs to compare. Check the selected catalogs.');
    return 1;
  }
  return 0;
}

try {
  process.exitCode = run();
} catch {
  console.error('::error::Check workspace paths, UTF-8 JSON, file size and boolean inputs.');
  process.exitCode = 2;
}
