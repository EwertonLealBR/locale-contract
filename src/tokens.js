// Use sticky expressions so a damaged opening delimiter cannot silently
// match a smaller, well-formed placeholder inside it.
const name = /^[\p{L}\p{N}_][\p{L}\p{M}\p{N}_.-]*$/u;
const printf = /%(?:\(([^()]*)\)|(\d+)\$)?([-+#]*\d*(?:\.\d+)?(?:hh|ll|[hljztL])?[diuoxXfFeEgGcs])/y;
const dynamic = /%(?:\d+\$|\([^()]*\))?[-+#]*(?:\*|\d*\.\*)/y;

function braceToken(text, start, prefix) {
  const double = prefix === '{{';
  const end = text.indexOf('}', start + prefix.length);
  const next = end + (double ? 2 : 1);
  if (end < 0 || (double && text[end + 1] !== '}') || text[next] === '}') {
    return { reason: 'unbalanced-braces' };
  }
  let body = text.slice(start + prefix.length, end);
  const unescaped = double && body.startsWith('-');
  if (unescaped) body = body.slice(1);
  const comma = double ? body.indexOf(',') : -1;
  const slot = (comma < 0 ? body : body.slice(0, comma)).trim();
  const format = comma < 0 ? '' : body.slice(comma + 1).trim();
  if (!name.test(slot) || format.includes('{') || (comma >= 0 && !format)) {
    return { reason: 'unsupported-braces' };
  }
  const syntax = {
    '{': 'brace',
    '{{': 'i18next',
    '%{': 'percent-brace',
    '${': 'template'
  }[prefix];
  return { token: { slot, syntax, format, unescaped, offset: start }, next };
}

// Only one addressing mode per printf message. A mixed i18next + printf
// message is fine because i18next slots never consume printf arguments.
export function scan(text, { noPrintf = false } = {}) {
  const tokens = [];
  let position = 0;
  const numbered = new Set();
  let maxPosition = 0;
  let mode;
  for (let i = 0; i < text.length;) {
    const char = text[i];
    if (char === '}') return { reason: 'unbalanced-braces', offset: i };
    if (char === '{' || ((char === '$' || char === '%') && text[i + 1] === '{')) {
      const prefix = char === '{' && text[i + 1] !== '{' ? '{' : text.slice(i, i + 2);
      const result = braceToken(text, i, prefix);
      if (result.reason) return { reason: result.reason, offset: i };
      tokens.push(result.token);
      i = result.next;
      continue;
    }
    if (char !== '%' || noPrintf) {
      i++;
      continue;
    }
    if (text[i + 1] === '%') {
      tokens.push({ slot: null, syntax: 'literal-percent', format: '', unescaped: false, offset: i });
      i += 2;
      continue;
    }
    printf.lastIndex = dynamic.lastIndex = i;
    const match = printf.exec(text);
    if (!match) {
      if (dynamic.test(text)) return { reason: 'dynamic-width-or-precision', offset: i };
      i++;
      continue;
    }
    const [, key, index, format] = match;
    const syntax = key !== undefined ? 'printf-named' : index ? 'printf-indexed' : 'printf';
    if (mode && mode !== syntax) return { reason: 'mixed-printf-addressing', offset: i };
    mode = syntax;
    let slot;
    if (key !== undefined) {
      if (!name.test(key)) return { reason: 'invalid-printf-name', offset: i };
      slot = key;
    } else if (index) {
      slot = Number(index);
      if (slot < 1 || !Number.isSafeInteger(slot)) return { reason: 'invalid-index', offset: i };
      numbered.add(slot);
      maxPosition = Math.max(maxPosition, slot);
    } else {
      slot = ++position;
    }
    tokens.push({ slot, syntax, format, unescaped: false, offset: i });
    i = printf.lastIndex;
  }
  if (numbered.size !== maxPosition) {
    const first = tokens.find(token => token.syntax === 'printf-indexed');
    return { reason: 'index-gap', offset: first.offset };
  }
  return { tokens };
}
