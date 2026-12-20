# locale-contract

[Português do Brasil](README.pt-BR.md)

A translation can keep every JSON key and still break interpolation. Check a pull request locally before an AI translation changes `{city}` into `{{city}}`, drops a second `{count}` or disables escaping in `{{user.name}}`.

| Source | Translation | Result |
| --- | --- | --- |
| `Ship to {city}` | `Enviar para {{city}}` | `syntax-changed` |
| `Hello {{name}}` | `Olá {{- name}}` | `escaping-changed` |
| `Use %1$s for %2$d%% off` | `Ganhe %2$d%% de desconto com %1$s` | Pass |
| `%s sent %d items` | `%d itens enviados por %s` | Two `format-changed` findings |

## Try it from a checkout

Node.js 20 or newer. No install, network connection, model or API key required.

```sh
node bin/locale-contract.js examples/en.json examples/pt-BR.json
# 7 string pairs checked, 0 findings
```

Run this second command separately. The intentionally broken file exits with status 1.

```sh
node bin/locale-contract.js --redact examples/en.json examples/pt-BR.broken.json
```

```text
syntax-changed 1
format-changed 2
placeholder-missing 2
placeholder-added 1
escaping-changed 1
7 string pairs checked, 7 findings
```

Omit `--redact` to locate each problem. One line from that report looks like this.

```text
syntax-changed "/checkout/delivery" {"slot":"city","sourceOffset":8,"targetOffset":23,"from":"brace","to":"i18next"}
```

In this example, restore `{city}` in the translated message. Keep the Portuguese word order. Recheck the file after editing. The checker never writes translations or sends them to a provider.

## Catch a placeholder moved between plural forms

With `{n} file|{n} files` and `arquivo|{n} + {n} arquivos`, the total number of slots matches. The singular lost its number. If your application splits on every literal `|` and both languages require the same forms in the same order, enable `--pipe-forms`.

```sh
node bin/locale-contract.js --pipe-forms en.json pt.json
node bin/locale-contract.js --pipe-forms --preflight en.json
```

Use `{ pipeForms: true }` in either JavaScript API or `pipe-forms: 'true'` in the action's `with` block on v0.4.0 or later. By default a pipe is ordinary text. A count mismatch produces `form-count-changed`. Each form gets its own printf argument list. Reports count the string once, number forms from 1 and keep offsets relative to the entire string. Empty forms and more than 128 forms are invalid.

This is a positional check. Leave it off for translated messages with different plural categories, literal or escaped pipes, or expressions containing pipes. It does not evaluate plural rules or detect unchanged English prose.

## Check coverage before blocking pull requests

```sh
node bin/locale-contract.js --preflight --json --redact examples/en.json
# {"checked":7,"total":0,"counts":{}}
```

Run once per catalog. `preflightCatalog(catalog)` scans each string once and reports at most one syntax finding per path. `invalid-source` means the scanner cannot interpret that string, for example a nested ICU plural. Check the grammar before treating it as a translation error. `no-strings` means there was nothing to test. Both exit 1. File or flag errors exit 2. Use `--no-printf` for catalogs that do not interpret printf. The pair-only options `--allow-extra` and `--allow-numbered` are rejected here.

A clean preflight only establishes grammar coverage. Even `pt-BR.broken.json` passes on its own. The two-file command is still needed to catch the seven translation differences.

## Check a pull request with GitHub Actions

Save this as `.github/workflows/locales.yml` and change the two file paths. The action runs on the hosted runner without installing the CLI. It prints aggregate counts and returns `checked` and `findings` outputs. Keep workflow permissions read-only and avoid passing secrets.

```yaml
name: Translation check
on: [pull_request]
permissions:
  contents: read
jobs:
  locales:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          persist-credentials: false
      - uses: EwertonLealBR/locale-contract@01f951fc8b2df97b6c0a45eeb1d8e890863cc443
        with:
          source: locales/en.json
          target: locales/pt-BR.json
```

Supply regular files inside the workspace. Absolute paths, parent traversal and symbolic links are refused. The action fails on differences, invalid input or a comparison with zero string pairs. Optional inputs `allow-extra`, `allow-numbered`, `no-printf` and `pipe-forms` take the strings `'true'` and `'false'`. Use the CLI locally to inspect individual keys.

### Verify against i18next

The [optional runtime check](examples/i18next.mjs) tests what i18next actually renders for escaped, unescaped and malformed interpolation. From a clean checkout on Node 22+:

```sh
npm install --ignore-scripts --no-save --no-package-lock i18next@27.2.15
node examples/i18next.mjs
```

Expect three lines showing the matching case, `escaping-changed` and `syntax-changed`. The action and CLI work without i18next.

## Use in CI

```text
locale-contract [--json] [--redact] [--allow-extra] [--allow-numbered] [--no-printf] [--pipe-forms] SOURCE.json TARGET.json
```

From the project directory, invoke the command as `node bin/locale-contract.js`. Use `--` before paths beginning with a hyphen.

| Exit | Meaning | Suggested action |
| --- | --- | --- |
| 0 | No findings for the checks performed | Verify `checked` is the number of string pairs you expected |
| 1 | Contract differences or unsupported message syntax | Review the paths and rerun |
| 2 | Bad arguments or unreadable, oversized or invalid input | Check stderr and fix the input |

`--json` writes one object to stdout with `checked`, `total`, `counts` and `issues`. Errors with exit 2 go to stderr. Paths use [JSON Pointer](https://www.rfc-editor.org/rfc/rfc6901), including array indices. Offsets count UTF-16 code units from zero inside each decoded message. The report omits full message bodies and formatter options. Paths and variable names may themselves contain private text. Use `--redact` in shared logs to keep only counts.

```sh
node bin/locale-contract.js --json --redact examples/en.json examples/pt-BR.json
# {"checked":7,"total":0,"counts":{}}
```

## Library

```js
import { compareLocales, parseCatalog } from './src/index.js';

const source = parseCatalog('{"notice":"%s has %d files"}');
const target = { notice: '%2$d arquivos de %1$s' };
const report = compareLocales(source, target, { allowNumbered: true });
console.log(report); // { checked: 1, issues: [] }
```

`parseCatalog(text)` rejects malformed JSON, duplicate keys (even escaped ones) and non-object roots. Use it before ordinary JSON parsing discards duplicate keys. `compareLocales` accepts parsed JSON objects, leaves them unchanged and returns findings instead of throwing for translation differences.

| CLI | API option | Effect when enabled |
| --- | --- | --- |
| `--allow-extra` | `allowExtra` | Ignore extra object keys. Array lengths remain strict. |
| `--allow-numbered` | `allowNumbered` | Allow conversion between implicit and numbered printf arguments when their slots and formats agree. Check support in your runtime first. |
| `--no-printf` | `noPrintf` | Skip printf and `%%` checks. `%{name}` remains a brace token. Useful for strings containing URL escapes or literal percentages. |
| `--pipe-forms` | `pipeForms` | Check corresponding forms separately when every pipe is a separator. |

## What gets compared

* Nested objects, arrays by index, empty translations, value types and changed scalar metadata. A missing subtree produces one finding. Only matched string pairs count towards `checked`.
* Exact occurrence counts for `{name}`, `${name}`, `%{name}` and `{{name}}`. Dotted, numeric and Unicode names are supported. Matching prioritizes exact tokens, then same-dialect tokens, then matching names across dialects.
* [i18next interpolation](https://www.i18next.com/translation-function/interpolation) with default delimiters, the `{{- name}}` unescape marker and [formatter suffixes](https://www.i18next.com/translation-function/formatting). Formatter text after the comma is compared literally after trimming outer whitespace.
* A [printf](https://man7.org/linux/man-pages/man3/printf.3.html) subset including `%s`, `%02d`, `%.2f`, `%1$s`, named `%(user)s` and `%%`. Numbered slots start at 1 with no gaps. Named and explicitly indexed tokens can move. Sequential tokens consume arguments in order. Switching two identical `%s` tokens cannot be detected.

### Boundaries

Use UTF-8 JSON objects with up to 128 container levels, at most 8 MiB per CLI file. Processing is in memory. JSON numbers follow JavaScript precision. Empty catalogs can match with zero checked strings.

Literal braces, nested ICU plurals and custom delimiters are outside this grammar. Unsupported braces, mixed printf addressing and dynamic printf width or precision can produce `invalid-source` or `invalid-target`. A malformed message stops token comparison for that pair. Unrecognized percent sequences can pass as text or resemble tokens. This tool checks a contract, leaving language quality, plural rules and runtime-specific format validity to other tests.

## Why this check exists

[Kestra #17790](https://github.com/kestra-io/kestra/issues/17790) reported generated single-brace placeholders turning into double braces. [Open Notebook #1159](https://github.com/lfnovo/open-notebook/issues/1159) described the reverse migration escaping key checks. [Superset #44551](https://github.com/apache/superset/issues/44551) documented broken printf placeholders, including Brazilian Portuguese cases. These historical reports inspired synthetic JSON fixtures. Superset's gettext files would need conversion first.

For broader file-format and plural validation, see [i18n-validate](https://github.com/i18n-agent/i18n-validate). This project focuses on mixed placeholder contracts in JSON and a small API you can embed in Node tests.

Run `node --test` to verify the examples and regression suite. [Contributing](CONTRIBUTING.md) includes specific ways to extend coverage.
