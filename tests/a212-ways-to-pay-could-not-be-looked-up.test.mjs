/* "WE COULD NOT LOOK UP HOW ELSE TO PAY" IS NOT "HE SET NOTHING UP".
   (website/quote.html, the How to pay panel.)

   quote-view goes to deliberate trouble to keep these two apart on the wire:

       ...(paymentMethods ? { paymentMethods } : {}),

   The key is ABSENT when the read of company_settings FAILED, and
   present-but-all-empty when the contractor genuinely configured nothing --
   readPaymentMethods returns null for the first and an empty shape for the
   second, and its own comment says why.

   The page threw that away. payHowModel answered show:false for both, so the
   panel was simply not drawn, and a homeowner who had been told on the phone
   to pay by Zelle found no panel and nothing to tell her anything was
   missing. A failed lookup looked exactly like a contractor who takes card
   only -- which is the "empty answer reads as good news" shape this repo has
   been bitten by before.

   So: ABSENT now draws one plain line pointing her at her contractor, and
   PRESENT-BUT-EMPTY keeps today's silence. The tests below assert both, and
   assert that the two render DIFFERENTLY -- because a fix that made them
   identical the other way round would pass a one-sided check.

   The page code is lifted out of quote.html and run standalone, the same
   grab()/new Function() idiom as tests/a38-quote-pay-section.test.mjs, so what
   is tested is the shipped source and not a copy of it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const src = read('website/quote.html');
const server = read('supabase/functions/quote-view/index.ts');

/* ---- lifting code out of the page --------------------------------------- */

const grabFn = (name) => {
  const m = src.match(new RegExp('(?:async )?function ' + name + '\\('));
  if (!m) throw new Error('not found: ' + name);
  const start = m.index;
  let i = src.indexOf('{', src.indexOf(')', start)), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return src.slice(start, j + 1); }
  }
  throw new Error('unbalanced: ' + name);
};
const grabLine = (prefix) => {
  const start = src.indexOf(prefix);
  if (start < 0) throw new Error('not found: ' + prefix);
  return src.slice(start, src.indexOf('\n', start)).replace(/\r$/, '');
};
const grabL = () => {
  const start = src.indexOf('const L = {');
  if (start < 0) throw new Error('not found: const L');
  let i = src.indexOf('{', start), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return src.slice(start, j + 1) + ';'; }
  }
  throw new Error('unbalanced L');
};
const L = new Function(grabL() + '\nreturn L;')();

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const PIECES = [
  grabL(),
  grabFn('tr'),
  grabLine('const PAY_ORDER='), grabLine('const PAY_NAME_KEY='),
  grabLine('const PAY_IN_KEY='), grabLine('const PAY_FIELD='),
  grabFn('cashAppLink'),
  grabFn('payMethodsFrom'), grabFn('payHowModel'), grabFn('payNameList'),
  'let payList=[];', grabFn('renderHowToPay'),
].join('\n');

function page({ lang = 'en', dueNow = 0 } = {}) {
  const els = {};
  const el = (id) => (els[id] ||= { id, innerHTML: '', textContent: '', style: {} });
  const factory = new Function('LANG', '$', 'esc', 'dueNow',
    PIECES + '\nreturn { L, tr, payMethodsFrom, payHowModel, renderHowToPay,'
    + ' getList: () => payList };');
  return { ...factory(lang, el, esc, () => dueNow), els };
}

/* ---- the three answers the wire can give --------------------------------- */

/** The read FAILED: quote-view sent no paymentMethods key at all. */
const LOOKUP_FAILED = { total: 12400, deposit: 3100 };
/** He configured NOTHING: the key is there and every method is off. */
const NOTHING_SET_UP = {
  total: 12400, deposit: 3100,
  paymentMethods: { cashApp: '', zelle: '', wire: '', cash: false, other: [] },
};
/** He takes Zelle. */
const HAS_ZELLE = {
  total: 12400, deposit: 3100,
  paymentMethods: { cashApp: '', zelle: 'pay@testfence.example', wire: '', cash: false, other: [] },
};
const OWED = 9300;

/** The new line, in one language -- fetched through here so that a MISSING key
 *  fails the test instead of turning every `includes(esc(undefined))` into
 *  `includes('')`, which is true of every string there is. A check that cannot
 *  fail is not a check. */
function askLine(lang) {
  const v = L[lang] && L[lang].pmAskOther;
  assert.equal(typeof v, 'string', 'L.' + lang + '.pmAskOther is missing');
  assert.ok(v.trim(), 'L.' + lang + '.pmAskOther is empty');
  return v;
}

test('SERVER: quote-view really does keep the two cases apart on the wire', () => {
  // If this stops being true the page has nothing to distinguish and these
  // tests are measuring a difference that no longer arrives.
  assert.match(server, /\.\.\.\(paymentMethods \? \{ paymentMethods \} : \{\}\),/,
    'quote-view no longer omits the key on a failed read');
  assert.match(server, /return null;[\s\S]{0,80}\}\s*\n\s*const row = data as/,
    'readPaymentMethods no longer returns null when the read errors');
  assert.match(server, /Promise<PublicPaymentMethods \| null>/,
    'readPaymentMethods no longer has null in its return type');
});

test('MODEL: a failed lookup shows the panel with the ask-your-contractor line', () => {
  const p = page();
  const m = p.payHowModel(LOOKUP_FAILED, OWED, false);
  assert.equal(m.show, true,
    'a failed lookup still hides the panel: a homeowner told to pay by Zelle '
    + 'sees nothing at all and is not told anything is missing');
  assert.equal(m.askOther, true, 'the model does not flag the failed lookup');
  assert.deepEqual(m.methods, [], 'nothing was read, so there is nothing to list');
});

test('MODEL: a contractor who set nothing up keeps today\'s silence', () => {
  const p = page();
  const m = p.payHowModel(NOTHING_SET_UP, OWED, false);
  assert.equal(m.show, false, 'the panel appeared for a contractor who configured nothing');
  assert.equal(m.askOther, false, 'an empty-but-present answer is not a failed lookup');
});

test('MODEL: a failed lookup says nothing when nothing is left to pay', () => {
  const p = page();
  for (const balance of [0, -5]) {
    const m = p.payHowModel(LOOKUP_FAILED, balance, false);
    assert.equal(m.show, false, 'ways to pay offered under a nothing-left-to-pay quote');
    assert.equal(m.askOther, false);
  }
});

test('MODEL: a failed lookup does not suppress the methods that DID arrive', () => {
  // The payment link comes from the job, not from company_settings, so it can
  // be there while the settings read failed. Both must show.
  const p = page();
  const m = p.payHowModel({ ...LOOKUP_FAILED, payLink: 'https://pay.example/abc' }, OWED, false);
  assert.equal(m.show, true);
  assert.equal(m.askOther, true);
  assert.deepEqual(m.methods.map(x => x.key), ['link']);
});

test('MODEL: the flag is not set by an unreadable value in the key\'s place', () => {
  // Present-but-rubbish is still PRESENT. We looked; we got an answer we
  // cannot use. Claiming we could not look would be a different lie.
  const p = page();
  for (const junk of [null, '', 0, 'nope', []]) {
    const m = p.payHowModel({ total: 1, deposit: 0, paymentMethods: junk }, OWED, false);
    assert.equal(m.askOther, false, 'treated paymentMethods=' + JSON.stringify(junk) + ' as a failed lookup');
  }
});

/* ---- what reaches the screen -------------------------------------------- */

const panelOf = (p) => ({
  shown: p.els.payHow.style.display !== 'none',
  methods: p.els.payMethods.innerHTML,
  notes: p.els.payNotes.innerHTML,
});

test('SCREEN: the two cases do not render identically', () => {
  const a = page(); a.renderHowToPay(LOOKUP_FAILED, OWED);
  const b = page(); b.renderHowToPay(NOTHING_SET_UP, OWED);
  const A = panelOf(a), B = panelOf(b);
  assert.notDeepEqual(A, B,
    'a failed lookup and a contractor who set nothing up still look the same '
    + 'on the page, which is the whole bug');
  assert.equal(B.shown, false, 'the nothing-set-up case must stay silent');
  assert.equal(A.shown, true, 'the failed-lookup case must say something');
});

test('SCREEN: the line is the page\'s own translated sentence, in each language', () => {
  for (const lang of ['en', 'es', 'fr']) {
    const p = page({ lang });
    p.renderHowToPay(LOOKUP_FAILED, OWED);
    const { notes, methods } = panelOf(p);
    assert.ok(notes.includes(esc(askLine(lang))),
      lang + ': the ask-your-contractor line is not on the page');
    assert.equal(methods, '', lang + ': a method row was invented out of a failed read');
  }
});

test('SCREEN: with nothing read, the panel does not promise "any of these works"', () => {
  // howToPayLead is static markup ("Any of these works. Use the amounts shown
  // above."). Over an empty list it would be a sentence about nothing.
  const p = page();
  p.renderHowToPay(LOOKUP_FAILED, OWED);
  assert.equal(p.els.payLead.style.display, 'none',
    'the "any of these works" lead is still shown over an empty method list');
  // ...and it comes back for a real list.
  const q = page();
  q.renderHowToPay(HAS_ZELLE, OWED);
  assert.notEqual(q.els.payLead.style.display, 'none',
    'the lead stayed hidden for a quote that does list ways to pay');
});

test('SCREEN: a real method list still renders exactly as it did', () => {
  const p = page({ dueNow: 3100 });
  p.renderHowToPay(HAS_ZELLE, OWED);
  const { shown, methods, notes } = panelOf(p);
  assert.equal(shown, true);
  assert.ok(methods.includes('pay@testfence.example'), 'the Zelle address vanished');
  assert.ok(!notes.includes(esc(askLine('en'))),
    'the ask-your-contractor line was added to a quote whose lookup succeeded');
});

/* ---- the wording -------------------------------------------------------- */

test('WORDING: pmAskOther exists in all three languages and says something', () => {
  const seen = new Set();
  for (const lang of ['en', 'es', 'fr']) {
    const v = askLine(lang);
    assert.ok(v.trim().length > 20, lang + ': pmAskOther is too short to be a sentence');
    assert.ok(!seen.has(v), 'pmAskOther is the same string in two languages: ' + v);
    seen.add(v);
  }
});

test('WORDING: the line restates no figure and promises no method', () => {
  // The panel's own standing rule: no amount is ever restated here, and the
  // page must not tell her a way to pay exists when it does not know of one.
  for (const lang of ['en', 'es', 'fr']) {
    const v = askLine(lang);
    assert.ok(!/[0-9]/.test(v), lang + ': pmAskOther contains a figure');
    assert.ok(!/%s/.test(v), lang + ': pmAskOther takes a value it should not');
    for (const named of ['Zelle', 'Cash App', 'cash', 'wire', 'card']) {
      assert.ok(!new RegExp('\\b' + named + '\\b', 'i').test(v),
        lang + ': pmAskOther names "' + named + '" — it cannot know that is offered');
    }
  }
});
