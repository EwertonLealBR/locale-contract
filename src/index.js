import { scan } from './tokens.js';
export { parseCatalog } from './parse.js';

function groupBy(tokens, key) {
  const groups = new Map();
  for (const token of tokens) {
    const id = key(token);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(token);
  }
  return groups;
}

// A form is selected before interpolation. Scan each one independently and
// keep all diagnostics relative to the original, unsplit UTF-16 message.
function scanMessage(text, options) {
  if (!options.pipeForms || !text.includes('|')) {
    const result = scan(text, options);
    return result.reason ? result : { forms: [result] };
  }
  const parts = text.split('|', 129);
  if (parts.length > 128) {
    return { reason: 'too-many-forms', offset: parts.slice(0, 128).join('|').length };
  }
  const forms = [];
  let start = 0;
  for (const part of parts) {
    const form = forms.length + 1;
    if (!part.trim()) return { reason: 'empty-form', form, offset: start };
    const result = scan(part, options);
    if (result.reason) return { ...result, form, offset: start + result.offset };
    for (const token of result.tokens) token.offset += start;
    forms.push(result);
    start += part.length + 1;
  }
  return { forms };
}

function compareText(source, target, options, report) {
  const left = scanMessage(source, options);
  const right = scanMessage(target, options);
  if (left.reason) report('invalid-source', left);
  if (right.reason) report('invalid-target', right);
  if (left.reason || right.reason) return;
  if (left.forms.length !== right.forms.length) {
    report('form-count-changed', { from: left.forms.length, to: right.forms.length });
    return;
  }
  left.forms.forEach((form, i) => {
    const emit = left.forms.length === 1 ? report :
      (code, info) => report(code, { form: i + 1, ...info });
    compareTokens(form, right.forms[i], options, emit);
  });
}

function compareTokens(left, right, options, report) {
  // A name can occur in several dialects in the same string. Reserve
  // exact matches first, then same-dialect pairs, then changes of dialect.
  // Each pass uses per-signature stacks, avoiding a search per occurrence.
  function dialect({ syntax }) {
    return options.allowNumbered && syntax === 'printf-indexed' ? 'printf' : syntax;
  }
  const unmatched = new Set(right.tokens);
  const pairs = new Map();
  function matchBy(key) {
    const candidates = groupBy([...unmatched].reverse(), key);
    for (const token of left.tokens) {
      if (pairs.has(token)) continue;
      const found = candidates.get(key(token))?.pop();
      if (found) {
        pairs.set(token, found);
        unmatched.delete(found);
      }
    }
  }
  matchBy(t => JSON.stringify([t.slot, dialect(t), t.format, t.unescaped]));
  if (unmatched.size) matchBy(t => JSON.stringify([t.slot, dialect(t)]));
  if (unmatched.size) matchBy(t => t.slot);

  for (const token of left.tokens) {
    const { slot, syntax, offset } = token;
    const found = pairs.get(token);
    if (!found) {
      report('placeholder-missing', { slot, syntax, sourceOffset: offset });
      continue;
    }
    const info = { slot, sourceOffset: offset, targetOffset: found.offset };
    const compatible = dialect(token) === dialect(found);
    if (!compatible) {
      report('syntax-changed', { ...info, from: syntax, to: found.syntax });
    }
    if (token.unescaped !== found.unescaped) {
      report('escaping-changed', { ...info, unescaped: found.unescaped });
    }
    if (compatible && token.format !== found.format) {
      report('format-changed', { ...info, syntax: found.syntax });
    }
  }
  for (const { slot, syntax, offset } of unmatched) {
    report('placeholder-added', { slot, syntax, targetOffset: offset });
  }
}

function kind(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function pointer(path, key) {
  return path + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1');
}

/** Check grammar coverage once per string before enabling pair comparisons. */
export function preflightCatalog(source, options = {}) {
  if (kind(source) !== 'object') throw new TypeError('Expected a JSON object');
  const issues = [];
  let checked = 0;
  function visit(value, path, depth) {
    if (depth > 128) throw new RangeError('Catalog depth exceeds 128');
    if (typeof value === 'string') {
      checked++;
      const result = scanMessage(value, options);
      if (result.reason) issues.push({ path, code: 'invalid-source', ...result });
    } else if (value !== null && typeof value === 'object') {
      const keys = Object.keys(value);
      if (!Array.isArray(value)) keys.sort();
      for (const key of keys) visit(value[key], pointer(path, key), depth + 1);
    }
  }
  visit(source, '', 0);
  if (!checked) issues.push({ path: '', code: 'no-strings' });
  return { checked, issues };
}

/**
 * Compare JSON objects with string leaves and optional scalar metadata.
 * Each structural mismatch stops comparison at the affected subtree.
 * @param {object} source
 * @param {object} target
 * @param {{allowNumbered?: boolean, allowExtra?: boolean, noPrintf?: boolean, pipeForms?: boolean}} [options]
 * @returns {{checked: number, issues: Array<object>}}
 */
export function compareLocales(source, target, options = {}) {
  if (kind(source) !== 'object' || kind(target) !== 'object') {
    throw new TypeError('Expected two JSON objects');
  }
  const issues = [];
  let checked = 0;

  function visit(a, b, path, depth) {
    if (depth > 128) throw new RangeError('Catalog depth exceeds 128');
    const report = (code, info) => issues.push({ path, code, ...info });
    const type = kind(a);
    if (type !== kind(b)) {
      report('type-changed', { from: type, to: kind(b) });
    } else if (type === 'string') {
      checked++;
      if (a.trim() && !b.trim()) report('empty-translation');
      compareText(a, b, options, report);
    } else if (type === 'object' || type === 'array') {
      const keys = type === 'array' ? Object.keys(a) : Object.keys(a).sort();
      for (const key of keys) {
        const child = pointer(path, key);
        if (!Object.hasOwn(b, key)) issues.push({ path: child, code: 'missing-key' });
        else visit(a[key], b[key], child, depth + 1);
      }
      if (!options.allowExtra || type === 'array') {
        const others = type === 'array' ? Object.keys(b) : Object.keys(b).sort();
        for (const key of others) {
          if (!Object.hasOwn(a, key)) issues.push({ path: pointer(path, key), code: 'extra-key' });
        }
      }
    } else if (a !== b) {
      report('metadata-changed');
    }
  }

  visit(source, target, '', 0);
  return { checked, issues };
}
