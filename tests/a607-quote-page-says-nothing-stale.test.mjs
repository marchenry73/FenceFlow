// Two sentences that had stopped being true, seen on 2026-12-12: a customer
// waiting on a cancellation was told their deposit came next, and a finished
// job said the deposit "reserves your place on the schedule".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../website/quote.html', import.meta.url), 'utf8');

test('a waiting cancellation takes the next step away', () => {
  const at = html.indexOf('function renderCancelAsk(){');
  const body = html.slice(at, html.indexOf('\n}', at));
  const stop = body.indexOf('if(!asked) return;');
  assert.ok(stop > 0 && body.indexOf("$('nextSteps').textContent=''") > stop, 'cleared once asked, and only then');
});

test('a finished job does not explain what the deposit is for', () => {
  assert.match(html, /if\(!q\.workFinished\) rows\.push\([^\n]*tr\('depositPurpose'\)/);
});
