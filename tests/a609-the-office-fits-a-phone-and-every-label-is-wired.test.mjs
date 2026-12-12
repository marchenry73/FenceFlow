// Found by opening the office on a made-up company at 360px, 2026-12-12: the
// account button pushed every tab sideways, the Jobs list cut its prices off,
// and the search box stayed English because nothing reads data-t-ph. Pure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../website/dashboard.html', import.meta.url), 'utf8');

test('every data-t-* attribute in the page is one the page reads', () => {
  const used = new Set([...html.matchAll(/<[a-z][^>]*?\s(data-t-[a-z-]+)=/g)].map((m) => m[1]));
  for (const a of used) assert.match(html, new RegExp(`\\[${a}[\\]=]|(get|has)Attribute\\('${a}'\\)`), `${a} is read by nothing`);
});

test('the account button gives way on a phone', () => {
  assert.match(html, /#acctBox\{flex:0 1 auto;min-width:0\}/);
  assert.match(html, /header>div:has\(>#acctBox\)\{min-width:0/);
});

test('on a phone the date has its own line, so the prices keep theirs', () => {
  assert.match(html, /#jobRows td\.jc-date\{grid-column:2 \/ span 4;grid-row:4/);
  assert.match(html, /#jobRows td\.jc-stage\{grid-column:3 \/ span 3/);
});
