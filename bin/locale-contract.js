#!/usr/bin/env node
import { readFileSync, statSync } from 'node:fs';
import { compareLocales, parseCatalog, preflightCatalog } from '../src/index.js';

const usage = 'Usage: locale-contract [options] SOURCE.json TARGET.json\n' +
  '       locale-contract --preflight [--json] [--redact] [--no-printf] [--pipe-forms] CATALOG.json';
const help = [
  usage,
  '',
  '  --json            Write one JSON report',
  '  --preflight       Check syntax coverage of a single catalog',
  '  --redact          Only print totals and counts by code',
  '  --allow-extra     Ignore extra object keys (arrays remain strict)',
  '  --allow-numbered  Accept conversions between sequential and indexed printf',
  '  --no-printf       Ignore printf and %% (still checks %{name})',
  '  --pipe-forms      Compare each | separated form independently',
  '  --                Treat all following arguments as paths',
  '  --help            Show this help',
  '',
  'Exits 0 for a match, 1 for findings, 2 for usage or input errors.'
].join('\n');

function read(path, side) {
  let bytes;
  try {
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024) {
      throw new Error();
    }
    bytes = readFileSync(path);
  } catch {
    throw new Error(side + ': expected a readable regular file up to 8 MiB');
  }
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error(side + ': invalid UTF-8');
  }
  try {
    return parseCatalog(text);
  } catch (error) {
    throw new Error(side + ': ' + error.message);
  }
}

// Keep control characters, bidirectional overrides and log-command markers
// out of terminal output while preserving the original values in decoded JSON.
function encode(value) {
  return JSON.stringify(value).replace(/[#\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g,
    char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
}

function main(args) {
  const paths = [];
  const flags = new Set();
  let positional = false;
  for (const arg of args) {
    if (positional || !arg.startsWith('-')) paths.push(arg);
    else if (arg === '--') positional = true;
    else if (arg === '--help') {
      console.log(help);
      return 0;
    } else if (['--json', '--redact', '--allow-extra', '--allow-numbered', '--no-printf', '--preflight', '--pipe-forms'].includes(arg)) {
      flags.add(arg);
    } else throw new Error(usage);
  }
  const single = flags.has('--preflight');
  if (paths.length !== (single ? 1 : 2)) throw new Error(usage);
  if (single && (flags.has('--allow-extra') || flags.has('--allow-numbered'))) throw new Error(usage);
  const source = read(paths[0], 'source');
  const options = {
    allowExtra: flags.has('--allow-extra'),
    allowNumbered: flags.has('--allow-numbered'),
    noPrintf: flags.has('--no-printf'),
    pipeForms: flags.has('--pipe-forms')
  };
  const { checked, issues } = single
    ? preflightCatalog(source, options)
    : compareLocales(source, read(paths[1], 'target'), options);
  const counts = {};
  for (const { code } of issues) counts[code] = (counts[code] ?? 0) + 1;
  const summary = { checked, total: issues.length, counts };
  const redact = flags.has('--redact');
  if (flags.has('--json')) {
    console.log(encode(redact ? summary : { ...summary, issues }));
  } else {
    if (redact) {
      for (const [code, count] of Object.entries(counts)) console.log(code + ' ' + count);
    } else {
      for (const { path, code, ...details } of issues) {
        console.log(code + ' ' + encode(path) + (Object.keys(details).length ? ' ' + encode(details) : ''));
      }
    }
    console.log(checked + (single ? ' strings' : ' string pairs') + ' checked, ' + issues.length + ' findings');
  }
  return issues.length ? 1 : 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  console.error('locale-contract: ' + error.message);
  process.exitCode = 2;
}
