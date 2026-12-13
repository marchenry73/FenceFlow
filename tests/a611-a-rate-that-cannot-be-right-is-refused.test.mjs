// 700% tax, a markup of -10 and posts 0 ft apart all saved from Settings,
// 2026-12-12, and every new job was then priced with them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../website/dashboard.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const at = page.indexOf('function outOfRange(');
const fn = page.slice(at, page.indexOf('\n}\n', at) + 3);

/** The page's own box, with the browser's range rule applied to a typed value. */
function box(id, typed, focused) {
  const tag = page.match(new RegExp(`<input id="${id}" type="number"[^>]*>`))?.[0];
  assert.ok(tag, `${id} is a number box`);
  const lim = (k) => tag.match(new RegExp(` ${k}="(\\d+)"`))?.[1] ?? '';
  const [min, max] = [lim('min'), lim('max')];
  return { min, max, focus: () => focused.push(id), closest: () => ({ querySelector: () => ({ textContent: id }) }),
    validity: { rangeUnderflow: typed !== '' && min !== '' && +typed < +min, rangeOverflow: typed !== '' && max !== '' && +typed > +max } };
}
function check(values) {
  const said = [], focused = [], els = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, box(k, v, focused)]));
  const refused = new Function('$', 'msg', 'tr', `${fn}return outOfRange;`)((id) => els[id] ?? null, (w, t, k) => said.push([w, t, k]), (k, ...a) => [k, ...a].join(' '))(Object.keys(values), 'where');
  return { refused, said, focused };
}

test('figures that cannot be right are refused by name, and the box is shown', () => {
  for (const [id, v, why] of [['s_tax', '700', 'numRangeErr s_tax 0 30'], ['s_markup', '-10', 'numRangeErr s_markup 0 1000'],
    ['s_labor', '-3', 'numBelowZeroErr s_labor'], ['s_spacing', '0', 'numRangeErr s_spacing 1 20'], ['j_discount_percent', '150', 'numRangeErr j_discount_percent 0 100']]) {
    assert.deepEqual(check({ [id]: v }), { refused: true, said: [['where', why, 'err']], focused: [id] });
  }
});

test('ordinary figures, zeros and empty boxes pass', () => {
  assert.deepEqual(check({ s_tax: '7', s_markup: '0', s_labor: '12.5', s_spacing: '', s_bags: '2', s_pw: '8', s_ph: '6', s_min: '200' }), { refused: false, said: [], focused: [] });
});

test('all three places that set a price ask first, and a job only about what was changed', () => {
  assert.match(page, /\$\('saveSettings'\)\.addEventListener\('click',\(\)=>outOfRange\([^;]*\|\| saveSettings\(\)\)/);
  assert.match(page, /\$\('saveJob'\)\.addEventListener\('click',\(\)=>outOfRange\([^;]*value!==\$\(id\)\.filledWith\)[^;]*\|\| saveJob\(\)\)/);
  assert.match(page, /wiz\.step===4\) ok = !outOfRange\(\['wz_tax'/);
  for (const id of ['wz_tax', 'wz_markup', 'wz_discount', 'wz_labor_ft', 'wz_waste', 'wz_gate_rate'])
    assert.match(page, new RegExp(`<input id="${id}" type="number"[^>]* min="0"`), id);
});
