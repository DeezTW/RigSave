// Every translation must match the English dictionary: same keys, list lengths and {placeholders}.
import test from 'node:test';
import assert from 'node:assert/strict';
import es from '../src/locales/es.js';
import en from '../src/locales/en.js';
import pt from '../src/locales/pt.js';
import fr from '../src/locales/fr.js';
import de from '../src/locales/de.js';
import it from '../src/locales/it.js';
import pl from '../src/locales/pl.js';

const vars = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');

function compare(name, dict, ref, path = '') {
  const problems = [];
  for (const [k, v] of Object.entries(dict)) {
    const p = path + k, r = ref[k];
    if (r === undefined) { problems.push(`${name}: ${p} does not exist in English`); continue; }
    if (typeof v === 'string') {
      if (typeof r !== 'string') problems.push(`${name}: ${p} should be ${Array.isArray(r) ? 'a list' : 'an object'}`);
      else if (vars(v) !== vars(r)) problems.push(`${name}: ${p} placeholders {${vars(v)}} ≠ {${vars(r)}}`);
    } else if (Array.isArray(v)) {
      if (!Array.isArray(r) || r.length !== v.length) problems.push(`${name}: ${p} list length differs`);
      else v.forEach((x, i) => { if (typeof x === 'object') problems.push(...compare(name, x, r[i], `${p}[${i}].`)); });
    } else problems.push(...compare(name, v, r, p + '.'));
  }
  return problems;
}

test('Spanish and English have the same keys', () => {
  assert.deepEqual(compare('es', es, en), []);
  assert.deepEqual(compare('en', en, es), []);
});

for (const [name, dict] of Object.entries({ pt, fr, de, it, pl })) {
  test(`${name} translation matches English`, () => {
    assert.deepEqual(compare(name, dict, en), []);
    assert.ok(Object.keys(dict).length > 300, 'translation covers the interface');
  });
}
