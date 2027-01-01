/* The team code in the office (website/js/lib/team-code.mjs), against a fake page
   and a fake server. Since r18 (live) the company's id lets nobody in; the code is
   crew_join_code()'s, and rotate_join_code() replaces it. Before this the office
   showed the code nowhere. What the server itself allows is supabase_r18's own
   dry run and tests/a26-join-door.test.mjs. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTeamCode, teamCodeIn } from '../website/js/lib/team-code.mjs';

const CODE = '0b6f9c1e-5d2a-4c7e-9f10-3a2b1c4d5e6f';
const NEW = '7e1d2c3b-4a59-4687-b6c5-d4e3f2a1b0c9';
const COMPANY = 'a2600000-0000-4000-8000-000000000001';

function office({ owner = true, may = true, answers = {}, sure = true, clip = 'ok' } = {}) {
  const els = {}, calls = [], said = [], copied = [], plained = [];
  const $ = id => els[id] ??= { style: {}, textContent: '', className: '', disabled: false };
  const db = {
    rpc: async name => {
      calls.push(name);
      const a = answers[name];
      const next = Array.isArray(a) ? a.shift() : a;
      if (typeof next === 'function') return next();
      return next ?? { data: null, error: { message: 'no answer for ' + name } };
    },
  };
  const clipboard = clip === 'none' ? () => undefined : () => ({
    writeText: async t => { if (clip === 'refused') throw new Error('denied'); copied.push(t); },
  });
  const tc = createTeamCode({
    db, $, tr: (k, ...a) => [k, ...a].join('|'), ask: async q => { said.push(['ask', q.title]); return sure; },
    msg: (id, text, kind) => { said.push([id, text, kind]); $(id).textContent = text; $(id).className = 'msg ' + kind; },
    // As the page's plainError: the library's wording becomes plain words, a person's sentence stays.
    plainError: t => { plained.push(t); return /failed to fetch/i.test(t) ? 'offline words' : t; }, clipboard,
    mayShow: () => may, isOwner: () => owner,
  });
  const shows = id => $(id).style.display !== 'none';
  return { $, tc, calls, said, copied, shows, plained };
}
const ok = data => ({ data, error: null });

test('the owner is shown the code the server holds, with Copy and Replace', async () => {
  const o = office({ answers: { crew_join_code: ok(CODE) } });
  await o.tc.load();
  assert.deepEqual(o.calls, ['crew_join_code']);
  assert.ok(o.shows('teamCodePanel'));
  assert.equal(o.$('tcCode').textContent, CODE);
  assert.ok(o.shows('tcCopyBtn') && o.shows('tcOwnerRow') && !o.shows('tcRetryBtn'));
});

test('never the company id: what the panel shows comes only from crew_join_code', () => {
  const lib = readFileSync(new URL('../website/js/lib/team-code.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(lib, /company_id|companyId/);
});

test('a manager granted the code sees it, but is not offered Replace', async () => {
  const o = office({ owner: false, answers: { crew_join_code: ok(CODE) } });
  await o.tc.load();
  assert.equal(o.$('tcCode').textContent, CODE);
  assert.ok(!o.shows('tcOwnerRow'));
  await o.tc.replace();
  assert.deepEqual(o.calls, ['crew_join_code']);
});

test('somebody without SHARE_INVITE_CODE is asked nothing and shown nothing', async () => {
  const o = office({ may: false, answers: { crew_join_code: ok(CODE) } });
  await o.tc.load();
  assert.deepEqual(o.calls, []);
  assert.ok(!o.shows('teamCodePanel'));
});

test('a database without the functions hides the panel rather than show only an error', async () => {
  const o = office({ answers: { crew_join_code: { data: null, error: { message: 'Could not find the function public.crew_join_code', code: 'PGRST202' } } } });
  await o.tc.load();
  assert.ok(!o.shows('teamCodePanel'));
});

test('a refusal is said in the server\'s words, with Try again, and no code', async () => {
  const o = office({ answers: { crew_join_code: [{ data: null, error: { message: 'You are not allowed to see the team code. Ask the owner.' } }, ok(CODE)] } });
  await o.tc.load();
  assert.ok(o.shows('teamCodePanel'));
  assert.equal(o.$('tcMsg').textContent, 'You are not allowed to see the team code. Ask the owner.');
  assert.ok(o.shows('tcRetryBtn') && !o.shows('tcCopyBtn') && !o.shows('tcOwnerRow'));
  assert.equal(o.tc.shown(), null);
  await o.tc.load();
  assert.equal(o.$('tcCode').textContent, CODE);
  assert.ok(!o.shows('tcRetryBtn'));
  assert.equal(o.$('tcMsg').textContent, '');
});

test('no signal reads as plain words, not a crash', async () => {
  const o = office({ answers: { crew_join_code: () => { throw new TypeError('Failed to fetch'); } } });
  await o.tc.load();
  assert.equal(o.$('tcMsg').textContent, 'offline words');
  assert.ok(o.shows('tcRetryBtn'));
});

// supabase-js does not throw when the network is down: it ANSWERS
// { error: { message: 'TypeError: Failed to fetch' } } (vendor/supabase-js.bundle.js,
// the catch beside shouldThrowOnError). The test above throws, which the real
// client never does, so the panel showed that sentence raw, in English, in every language.
const OFFLINE = { data: null, error: { message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' } };

test('no signal as the real client reports it (an answer, not a throw) reads as plain words', async () => {
  const o = office({ answers: { crew_join_code: OFFLINE } });
  await o.tc.load();
  assert.equal(o.$('tcMsg').textContent, 'offline words');
  assert.ok(o.shows('teamCodePanel') && o.shows('tcRetryBtn') && !o.shows('tcCopyBtn'));
});

test('a replacement with no signal says so in plain words, and shows the code that works', async () => {
  const o = office({ answers: { crew_join_code: [ok(CODE), ok(CODE)], rotate_join_code: OFFLINE } });
  await o.tc.load(); await o.tc.replace();
  assert.equal(o.$('tcCode').textContent, CODE);
  assert.equal(o.$('tcMsg').textContent, 'tcNotReplaced|offline words');
});

test('a replacement and the read after it both with no signal: plain words, no code', async () => {
  const o = office({ answers: { crew_join_code: [ok(CODE), OFFLINE], rotate_join_code: OFFLINE } });
  await o.tc.load(); await o.tc.replace();
  assert.equal(o.tc.shown(), null);
  assert.equal(o.$('tcMsg').textContent, 'offline words');
});

test('a database without the functions is not put into plain words (the page files those as errors)', async () => {
  const o = office({ answers: { crew_join_code: { data: null, error: { message: 'Could not find the function public.crew_join_code', code: 'PGRST202' } } } });
  await o.tc.load();
  assert.ok(!o.shows('teamCodePanel'));
  assert.deepEqual(o.plained, []);
});

test('an answer that is not a code is not shown', async () => {
  for (const bad of [null, '', 'hello', COMPANY.slice(0, 20), { code: CODE }]) {
    const o = office({ answers: { crew_join_code: ok(bad) } });
    await o.tc.load();
    assert.equal(o.tc.shown(), null, String(bad));
    assert.equal(o.$('tcMsg').textContent, 'tcUnreadable');
  }
  assert.equal(teamCodeIn(` ${CODE.toUpperCase()} `), CODE);
});

test('Replace asks first; no is no call', async () => {
  const o = office({ sure: false, answers: { crew_join_code: ok(CODE) } });
  await o.tc.load(); await o.tc.replace();
  assert.deepEqual(o.calls, ['crew_join_code']);
  assert.deepEqual(o.said[0], ['ask', 'tcReplaceQ']);
  assert.equal(o.$('tcCode').textContent, CODE);
});

test('Replace shows the new code and says the old one is dead', async () => {
  const o = office({ answers: { crew_join_code: ok(CODE), rotate_join_code: ok(NEW) } });
  await o.tc.load(); await o.tc.replace();
  assert.deepEqual(o.calls, ['crew_join_code', 'rotate_join_code']);
  assert.equal(o.$('tcCode').textContent, NEW);
  assert.equal(o.$('tcMsg').textContent, 'tcReplacedOk');
});

test('a replacement whose answer never came reads the code again, never leaves the old one up', async () => {
  // The server did replace it; the answer was lost on the way back.
  const o = office({ answers: { crew_join_code: [ok(CODE), ok(NEW)], rotate_join_code: () => { throw new TypeError('Failed to fetch'); } } });
  await o.tc.load(); await o.tc.replace();
  assert.deepEqual(o.calls, ['crew_join_code', 'rotate_join_code', 'crew_join_code']);
  assert.equal(o.$('tcCode').textContent, NEW);
  assert.equal(o.$('tcMsg').textContent, 'tcNotReplaced|offline words');
});

test('a replacement refused, and the read after it failed too: no code at all is shown', async () => {
  const o = office({ answers: { crew_join_code: [ok(CODE), { data: null, error: { message: 'down' } }], rotate_join_code: { data: null, error: { message: 'Only the owner can replace the team code.' } } } });
  await o.tc.load(); await o.tc.replace();
  assert.equal(o.tc.shown(), null);
  assert.ok(!o.shows('tcCopyBtn') && o.shows('tcRetryBtn'));
  assert.equal(o.$('tcMsg').textContent, 'down');
});

test('one call at a time: the page reloading during a replacement reads after it, never the dying code', async () => {
  let release;
  const slow = new Promise(r => { release = r; });
  const order = [];
  const o = office({ answers: {
    crew_join_code: [ok(CODE), async () => { order.push('read'); return ok(NEW); }],
    rotate_join_code: async () => { order.push('replace starts'); await slow; order.push('replace ends'); return ok(NEW); },
  } });
  await o.tc.load();
  const replacing = o.tc.replace();
  await new Promise(r => setTimeout(r, 0));
  const reading = o.tc.load();            // the tab loads again while the replacement is out
  await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(order, ['replace starts']);
  assert.ok(!o.shows('tcOwnerRow'), 'Replace is not offered while a call is out');
  release(); await replacing; await reading;
  assert.deepEqual(order, ['replace starts', 'replace ends', 'read']);
  assert.equal(o.$('tcCode').textContent, NEW);
});

test('Copy copies the code and says so; a refused clipboard says to copy by hand', async () => {
  const o = office({ answers: { crew_join_code: ok(CODE) } });
  await o.tc.load();
  assert.equal(await o.tc.copy(), true);
  assert.deepEqual(o.copied, [CODE]);
  assert.equal(o.$('tcMsg').textContent, 'tcCopied');
  for (const clip of ['refused', 'none']) {
    const p = office({ clip, answers: { crew_join_code: ok(CODE) } });
    await p.tc.load();
    assert.equal(await p.tc.copy(), false);
    assert.equal(p.$('tcMsg').textContent, 'tcCopyFailed');
  }
});

test('the office page wires it: panel, buttons, the grant, loaded with the seats', () => {
  const page = readFileSync(new URL('../website/dashboard.html', import.meta.url), 'utf8');
  assert.match(page, /import \{ createTeamCode \} from '\.\/js\/lib\/team-code\.mjs';/);
  for (const id of ['teamCodePanel', 'tcCode', 'tcCopyBtn', 'tcRetryBtn', 'tcOwnerRow', 'tcReplaceBtn', 'tcMsg']) {
    assert.equal(page.split(`id="${id}"`).length, 2, id);
  }
  assert.match(page, /mayShow: \(\) => hasPerm\('SHARE_INVITE_CODE'\)/);
  assert.match(page, /isOwner: \(\) => profile\?\.role === 'OWNER'/);
  for (const [btn, fn] of [['tcCopyBtn', 'copy'], ['tcRetryBtn', 'load'], ['tcReplaceBtn', 'replace']]) {
    assert.match(page, new RegExp(`\\$\\('${btn}'\\)\\.addEventListener\\('click', \\(\\) => teamCode\\.${fn}\\(\\)\\)`));
  }
  assert.match(page, /async function loadBilling\(\)\{[^}]*?loadPlanEnd\(\)[^\n]*\n(\s*\/\/.*\n)*\s*teamCode\.load\(\);\s*\n\s*await loadJobPayments\(\);/);
  // The server gives a manager the code only when granted by name; the page must not offer more.
  assert.doesNotMatch(page.match(/MANAGER: \[[^\]]*\]/)[0], /SHARE_INVITE_CODE/);
});

test('every word it uses is there in English, Spanish and French', async () => {
  const lib = readFileSync(new URL('../website/js/lib/team-code.mjs', import.meta.url), 'utf8');
  const page = readFileSync(new URL('../website/dashboard.html', import.meta.url), 'utf8');
  const panel = page.slice(page.indexOf('id="teamCodePanel"'), page.indexOf('id="tcMsg"'));
  const keys = new Set([...lib.matchAll(/tr\('(\w+)'/g), ...panel.matchAll(/data-t="(\w+)"/g)].map(m => m[1]));
  assert.ok(keys.size >= 12, [...keys].join());
  for (const lang of ['en', 'es', 'fr']) {
    const table = (await import(`../website/js/i18n/${lang}.mjs`)).default;
    for (const k of keys) assert.ok(typeof table[k] === 'string' && table[k].length, `${lang}.${k}`);
    assert.equal((table.tcNotReplaced.match(/%s/g) || []).length, 1, lang);
  }
});
