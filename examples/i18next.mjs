// Optional integration with i18next 27.2.15. No real catalogs or credentials.
import assert from 'node:assert/strict';
import i18next from 'i18next';
import { compareLocales } from 'locale-contract';

const source = { city: 'City {{city}}' };
const examples = [
  ['same contract', 'Cidade {{city}}', [], 'Cidade &lt;local&gt;'],
  ['escaping disabled', 'Cidade {{- city}}', ['escaping-changed'], 'Cidade <local>'],
  ['wrong braces', 'Cidade {city}', ['syntax-changed'], 'Cidade {city}']
];

for (const [name, template, expectedCodes, expectedText] of examples) {
  const target = { city: template };
  const result = compareLocales(source, target);
  const codes = result.issues.map(issue => issue.code);
  assert.deepEqual(codes, expectedCodes, name);

  const instance = i18next.createInstance();
  await instance.init({
    lng: 'pt-BR',
    fallbackLng: false,
    showSupportNotice: false,
    interpolation: { escapeValue: true },
    resources: { 'pt-BR': { translation: target } }
  });
  const rendered = instance.t('city', { city: '<local>' });
  assert.equal(rendered, expectedText, name);
  console.log(name, codes.join(', ') || 'ok', rendered);
}
