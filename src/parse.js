// JSON.parse accepts repeated keys, silently keeping only the last. Run a
// narrow lexical pass *after* native validation. Only object nesting and
// strings immediately followed by a colon matter, even inside arrays.
export function parseCatalog(text) {
  if (typeof text !== 'string') throw new TypeError('Expected JSON text');
  if (text.startsWith('\uFEFF')) text = text.slice(1);
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    // V8 parse errors can contain a slice of private catalog text.
    throw new SyntaxError('Invalid JSON');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Expected a JSON object');
  }

  const stack = [];
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '{' || char === '[') {
      if (++depth > 128) throw new RangeError('Catalog depth exceeds 128');
      if (char === '{') stack.push(new Set());
    } else if (char === '}' || char === ']') {
      depth--;
      if (char === '}') stack.pop();
    } else if (char === '"') {
      const start = i;
      while (text[++i] !== '"') {
        if (text[i] === '\\') i++;
      }
      let after = i + 1;
      while (/\s/.test(text[after])) after++;
      if (text[after] === ':') {
        const key = JSON.parse(text.slice(start, i + 1));
        const keys = stack.at(-1);
        if (keys.has(key)) throw new SyntaxError('Duplicate JSON key at offset ' + start);
        keys.add(key);
      }
    }
  }
  return value;
}
