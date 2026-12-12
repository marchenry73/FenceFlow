// The quote is read on a phone. On 2026-12-12 "Walk it" and "Top view" were
// 27px tall and "View full breakdown" 22px, where a thumb needs 44.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../website/quote.html', import.meta.url), 'utf8').match(/<style>([\s\S]*?)<\/style>/)[1];

for (const sel of ['.scope-toggle', '.sigModeBtn', '.keep-link', '#viewCtl button,#oldFenceBtn']) {
  test(`${sel} is at least 44px tall`, () => {
    const i = css.indexOf(`${sel}{`);
    assert.ok(i >= 0, `${sel} is styled`);
    assert.match(css.slice(i, css.indexOf('}', i)), /min-height:44px/);
  });
}
