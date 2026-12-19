# Contributing to locale-contract

A useful bug report is a pair of tiny JSON objects, the expected result and the runtime that interprets the placeholders. Replace real translations, paths, names and identifiers with synthetic data. Please keep customer catalogs and production logs out of public issues.

## Reproduce a change

Use Node.js 20 or later. There is no dependency installation step.

```sh
node --test
node bin/locale-contract.js examples/en.json examples/pt-BR.json
```

Check the failure path separately. This command should print seven findings and exit 1.

```sh
node bin/locale-contract.js --json examples/en.json examples/pt-BR.broken.json
```

1. Start in `test/contracts.test.js` for API behavior or `test/cli.test.js` for process output and statuses.
2. Include a failing case and a valid near-neighbor. For example, a reordered numbered argument should pass while an altered conversion should fail.
3. Keep parsing in `src/parse.js`, recognition in `src/tokens.js` and comparisons in `src/index.js`. Keep paths and variable names out of redacted output.
4. Explain the grammar change, its runtime source, false positives and compatibility trade-offs. Update both READMEs when behavior changes. Run the suite again.

## Specific contributions that would help

* **Portuguese, Spanish and French percentages.** Build synthetic pairs that distinguish literal percentages next to words, non-breaking spaces and genuine conversions. Include two legitimate placeholders that an overbroad percentage heuristic would hide.
* **Indexed printf width and precision.** Design tests for `%3$*1$.*2$f`. It consumes width, precision and value from three slots. Cover gaps and invalid mixed addressing before proposing parser support.
* **Review comments for translators.** Prototype an opt-in formatter showing a short repair hint for each finding code. Keep stable JSON codes and verify that redaction hides paths, slots, message text and formatter options.
* **Community fixtures.** Add a minimal pair from a language with right-to-left text or combining characters. Document whether a visual change also changes the exact placeholder identifier.

A focused test or a reproducible report is welcome on its own. If the change needs a new dependency, network request, or syntax profile, describe the use case before implementation.
