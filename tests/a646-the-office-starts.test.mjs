/* 13 December 2026: the live office would not start for 43 minutes. A helper
   built at the top level of the page was handed `notSavedWhy`, a const declared
   7,000 lines further down; reading it there throws, and one throw stops the
   whole module. Every test was green, because tests load pieces of the page.

   So: nothing handed straight to a top-level create...({ }) may be declared
   below it. A function that asks later (x => later(x)) is fine. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

function readTooEarly(src) {
  const lines = src.split(/\r?\n/), at = new Map();
  lines.forEach((l, i) => { const m = l.match(/^(?:const|let|class) (\w+)/); if (m && !at.has(m[1])) at.set(m[1], i); });
  const bad = [];
  let calls = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!/^(?:const|let) .*= ?create[A-Z]\w*\(\{/.test(lines[i])) continue;
    calls++;
    let j = i, text = lines[i].slice(lines[i].indexOf('({') + 2);
    while (!/\}\);?\s*$/.test(lines[j]) && j < i + 60) text += '\n' + lines[++j];
    // Names read on the spot: `name,` and `key: name,` -- not those inside a function.
    for (const raw of text.replace(/\/\/[^\n]*/g, '').replace(/\}\);?\s*$/, '').split(/[,\n]/)) {
      const m = raw.trim().match(/^(?:\w+\s*:\s*)?([A-Za-z_$][\w$]*)$/);
      if (m && at.has(m[1]) && at.get(m[1]) > i) bad.push(`line ${i + 1} reads ${m[1]}, declared on line ${at.get(m[1]) + 1}`);
    }
  }
  return { bad, calls };
}

test('nothing is handed over before it exists', () => {
  const { bad, calls } = readTooEarly(readFileSync('website/dashboard.html', 'utf8'));
  assert.ok(calls >= 2, 'the page still builds its helpers this way');
  assert.deepEqual(bad, []);
});

test('CANARY: the mistake that took the office down is caught, and the fix is not', () => {
  const page = arg => `const go = createLettingGo({\n  db, $, ${arg},\n  words: e => later(e),\n});\nconst notSavedWhy = 1;\nconst later = 2;`;
  assert.equal(readTooEarly(page('notSavedWhy')).bad.length, 1);
  assert.equal(readTooEarly(page('why: notSavedWhy')).bad.length, 1);
  assert.deepEqual(readTooEarly(page('notSavedWhy: wr => notSavedWhy(wr)')).bad, []);
});
