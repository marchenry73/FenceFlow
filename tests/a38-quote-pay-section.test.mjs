/* The "How to pay" section of the homeowner quote page (website/quote.html).

   The owner asked for exactly this: a place he types his own payment details
   in the office, and a place the customer reads them on her quote link --
   Cash App, Zelle, wire, cash. This file pins the half the customer sees.

   The page code is pulled straight out of quote.html and run standalone, the
   same grab()/new Function() idiom as tests/quote-summary.test.mjs, so what is
   tested is the shipped source and not a copy of it.

   What each group of tests exists to catch:
     - a method he has NOT filled in must not produce a row (an empty Cash App
       line on a customer's quote looks broken and invites a question he cannot
       answer);
     - nothing may restate a total, deposit or balance (a second copy of a
       figure in a second place is how the two come to disagree);
     - the section vanishes when nothing is left to pay;
     - a customer must always be able to get the value out: it is selectable
       text, there is a Copy button, and a REFUSED clipboard write is never
       reported as a successful copy;
     - a value typed by the contractor is escaped, never interpreted as HTML;
     - at phone width the value may wrap anywhere and the button never shrinks;
     - THE PAGE MUST NOT SAY A CARD FEE WILL BE ADDED, because none is (see the
       FEE TRUTH tests, which read the real create-payment-link source);
     - three languages, compared by KEY and never by looking for a particular
       word (a cancellation test once assumed every language contains the word
       CANCEL and failed on the ones that do not). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const src = read('website/quote.html');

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
  // The working copy of quote.html is CRLF (git converts), so strip the CR.
  return src.slice(start, src.indexOf('\n', start)).replace(/\r$/, '');
};
// The L = { en:{...}, es:{...}, fr:{...} } table, by brace depth. No string in
// it contains a brace; if one ever does, the throw says so instead of this
// quietly lifting half a table.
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
const LTABLE = new Function(grabL() + '\nreturn L;')();

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// The page's own esc is a one-liner; assert it is still the one this helper
// copies, so a change there is noticed here instead of silently diverging.
assert.ok(src.includes("const esc=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;');"),
  'esc() in quote.html changed: update this test helper to match');

const PIECES = [
  grabL(),
  grabFn('tr'),
  grabLine('const PAY_ORDER='), grabLine('const PAY_NAME_KEY='), grabLine('const PAY_IN_KEY='), grabLine('const PAY_FIELD='),
  grabFn('cashAppLink'),
  grabFn('payMethodsFrom'), grabFn('payHowModel'), grabFn('payNameList'),
  grabFn('payCopyOutcome'), grabFn('selectNodeContents'),
  'let payList=[];', grabFn('renderHowToPay'), grabFn('copyPayRow'),
  grabFn('payDocModel'),
].join('\n');

/* A fresh page "instance": its own language, fake DOM and fake clipboard. */
function page({ lang = 'en', dueNow = 0, clipboard, execCopy = () => false, select = true } = {}) {
  const els = {};
  const el = (id) => (els[id] ||= { id, innerHTML: '', textContent: '', style: {}, _t: null });
  const doc = { execCommand: () => execCopy(), createRange: () => ({ selectNodeContents() {} }) };
  const selection = { removeAllRanges() {}, addRange() { selection.added = true; }, added: false };
  const win = { getSelection: () => (select ? selection : null) };
  const factory = new Function('LANG', '$', 'esc', 'dueNow', 'navigator', 'document', 'window', 'setTimeout', 'clearTimeout',
    PIECES + '\nreturn { L, tr, payMethodsFrom, payHowModel, payNameList, payCopyOutcome, renderHowToPay, copyPayRow,'
    + ' payDocModel,'
    + ' getList: () => payList };');
  return { ...factory(lang, el, esc, () => dueNow, { clipboard }, doc, win, () => 0, () => {}), els, selection };
}

/* ---- the response shape, spelled out once -------------------------------- */
// supabase_a38_company_payment_methods.sql PART 1 is the contract. quote-view
// sends `paymentMethods` with exactly these four fields, "" / false when the
// owner has a method off or empty. Every test goes through quoteWith, so the
// day a name changes there is one function to fix -- and the CONTRACT test
// below fails first, against the migration file itself.
function quoteWith(m) {
  const pm = { cashApp: '', zelle: '', wire: '', cash: false };
  for (const [k, v] of Object.entries(m)) pm[k === 'cashapp' ? 'cashApp' : k] = v;
  return { total: 12400, deposit: 3100, paymentMethods: pm };
}
const FULL = {
  cashapp: '$TestFenceCo',
  zelle: 'pay@testfence.example',
  wire: 'Test Bank\nRouting 000000000\nAccount 0000000000',
  cash: true,
};

test('CONTRACT: the field names this page reads are the ones the migration says quote-view sends', () => {
  const mig = read('supabase_a38_company_payment_methods.sql');
  const block = mig.slice(mig.indexOf('paymentMethods: {'), mig.indexOf('RULES THE PAGE CAN RELY ON'));
  assert.ok(block.length > 100, 'could not find the contract block in the migration');
  for (const field of ['cashApp', 'zelle', 'wire', 'cash']) {
    assert.match(block, new RegExp('\\n--\\s+' + field + ':'), 'the migration no longer names ' + field);
  }
  // And this page reads exactly those, under exactly the key `paymentMethods`.
  assert.match(grabFn('payMethodsFrom'), /q\.paymentMethods/);
  assert.equal(grabLine('const PAY_FIELD='), "const PAY_FIELD={cashapp:'cashApp',zelle:'zelle',wire:'wire',cash:'cash'};");
});

/* ---- which methods appear ------------------------------------------------ */

test('every method he turned on gets a row, in a fixed order', () => {
  const got = page().payMethodsFrom(quoteWith(FULL));
  assert.deepEqual(got.map((m) => m.key), ['cashapp', 'zelle', 'wire', 'cash']);
  assert.equal(got[0].value, '$TestFenceCo');
  assert.equal(got[2].value, FULL.wire, 'multi-line wire instructions keep their line breaks');
  assert.equal(got[3].value, null, 'cash is a fact with nothing to copy');
});

test('a method with no details has no row (blank, whitespace, null, wrong type)', () => {
  const p = page();
  for (const empty of ['', '   ', '\n\t', null, undefined, 0, false, true, {}, []]) {
    for (const key of ['cashapp', 'zelle', 'wire']) {
      const got = p.payMethodsFrom(quoteWith({ [key]: empty }));
      assert.deepEqual(got, [], key + ' = ' + JSON.stringify(empty) + ' must not make a row');
    }
  }
});

test('cash shows only when it is exactly true -- never for a string, a number or false', () => {
  const p = page();
  for (const notOn of [false, '', null, undefined, 0, 1, 'true', 'yes', {}, []]) {
    assert.deepEqual(p.payMethodsFrom(quoteWith({ cash: notOn })), [], 'cash = ' + JSON.stringify(notOn));
  }
  assert.deepEqual(p.payMethodsFrom(quoteWith({ cash: true })).map((m) => m.key), ['cash']);
});

test('only his own text is shown: surrounding whitespace is trimmed, the middle is not touched', () => {
  const got = page().payMethodsFrom(quoteWith({ zelle: '   pay@testfence.example  \n' }));
  assert.equal(got[0].value, 'pay@testfence.example');
  const wire = page().payMethodsFrom(quoteWith({ wire: 'Bank A\n\nAccount   123' }));
  assert.equal(wire[0].value, 'Bank A\n\nAccount   123');
});

/* REWRITTEN 24 Nov 2026. This test used to be called "an old quote-view (no
   payment field at all) leaves the page exactly as it was", and it asserted
   that an ANSWER WITH NO `paymentMethods` KEY hid the panel.

   That assertion encoded the defect, and it was the reason the defect lasted:
   quote-view goes to deliberate trouble to make the two cases different on the
   wire -- `...(paymentMethods ? { paymentMethods } : {})`, with a comment
   saying why -- and the page threw the distinction away, so "we could not look
   up how else to pay" and "he set nothing up" rendered identically. A homeowner
   told on the phone to pay by Zelle found no panel and nothing saying anything
   was missing.

   The old title's premise was checked rather than assumed before this was
   touched: the DEPLOYED quote-view was downloaded on 24 Nov 2026 and carries
   that same line at :1718, so there is no live server that omits the key for
   the innocent reason the old name supposed. Absent means the lookup failed.

   What stays: `payMethodsFrom` must still return [] for every one of these
   shapes. That half was always right and is asserted below unchanged. */
test('a failed lookup is not a contractor who set nothing up', () => {
  const p = page({ dueNow: 100 });
  for (const old of [{ total: 1000, deposit: 100 }, { paymentMethods: null }, { paymentMethods: 'oops' }, {}, null, undefined]) {
    assert.deepEqual(p.payMethodsFrom(old), []);
  }

  // Key ABSENT -- the lookup failed. The panel appears carrying one line and
  // no methods, so the homeowner is told something is missing.
  p.renderHowToPay({ total: 1000, deposit: 100 }, 900);
  assert.notEqual(p.els.payHow.style.display, 'none',
    'a failed lookup still hides the panel: the homeowner is told nothing');
  assert.equal(p.els.payMethods.innerHTML, '',
    'no method may be invented when none was read');

  // Key PRESENT and empty -- he genuinely set nothing up. Silence is correct.
  const q = page({ dueNow: 100 });
  q.renderHowToPay({ total: 1000, deposit: 100, paymentMethods: {} }, 900);
  assert.equal(q.els.payHow.style.display, 'none',
    'an empty-but-present answer must stay silent');

  // And the two must not look the same, which is the whole bug.
  assert.notEqual(p.els.payHow.style.display, q.els.payHow.style.display,
    'absent and empty render identically again');
});

test('PLANTED FAILURE: a field nobody listed is ignored, never rendered', () => {
  // If payMethodsFrom ever walked every key of the object instead of its own
  // list, an unexpected field (a secret, an internal flag) would reach the
  // customer's screen.
  const got = page().payMethodsFrom(quoteWith({ zelle: 'pay@testfence.example', internalNote: 'do not show', routing_secret: '123' }));
  assert.deepEqual(got.map((m) => m.key), ['zelle']);
});

/* ---- when the section shows --------------------------------------------- */

test('nothing typed: section hidden', () => {
  const p = page({ dueNow: 100 });
  p.renderHowToPay(quoteWith({}), 900);
  assert.equal(p.els.payHow.style.display, 'none');
  assert.equal(p.els.payMethods.innerHTML, '');
});

test('something typed and money still owed: section shown', () => {
  const p = page();
  p.renderHowToPay(quoteWith({ zelle: 'pay@testfence.example' }), 900);
  assert.equal(p.els.payHow.style.display, '');
});

test('nothing left to pay: section hidden even though methods exist', () => {
  const p = page();
  for (const balance of [0, 0.004, -5, NaN, undefined, null]) {
    p.renderHowToPay(quoteWith(FULL), balance);
    assert.equal(p.els.payHow.style.display, 'none', 'balance ' + balance);
    assert.equal(p.els.payMethods.innerHTML, '', 'rows cleared for balance ' + balance);
  }
});

test('re-rendering after a payment clears the old rows rather than leaving them behind', () => {
  const p = page();
  p.renderHowToPay(quoteWith(FULL), 900);
  assert.ok(p.els.payMethods.innerHTML.includes('pm-val'));
  p.renderHowToPay(quoteWith(FULL), 0);
  assert.equal(p.els.payMethods.innerHTML, '');
  assert.equal(p.els.payNotes.innerHTML, '');
  assert.equal(p.getList().length, 0);
});

/* ---- the card row and the sentence about the others -------------------- */

test('the card row is there exactly when the card button is', () => {
  const withCard = page({ dueNow: 250 });
  withCard.renderHowToPay(quoteWith({ zelle: 'pay@testfence.example' }), 900);
  assert.ok(withCard.els.payMethods.innerHTML.includes(withCard.L.en.pmCard));

  const noCard = page({ dueNow: 0 });
  noCard.renderHowToPay(quoteWith({ zelle: 'pay@testfence.example' }), 900);
  assert.ok(!noCard.els.payMethods.innerHTML.includes(noCard.L.en.pmCard), 'no button, so no row pointing at one');
});

test('"skips the card checkout" is only said when there is a card option to contrast with, and names only what is listed', () => {
  const withCard = page({ dueNow: 250 });
  withCard.renderHowToPay(quoteWith({ zelle: 'pay@testfence.example', cash: true }), 900);
  const notes = withCard.els.payNotes.innerHTML;
  assert.ok(/Zelle,? or cash/.test(notes), notes);
  assert.ok(!notes.includes('Cash App'), 'must not name a method he did not turn on');
  assert.ok(!notes.includes('wire'), 'must not name a method he did not turn on');

  const noCard = page({ dueNow: 0 });
  noCard.renderHowToPay(quoteWith({ zelle: 'pay@testfence.example', cash: true }), 900);
  assert.ok(!noCard.els.payNotes.innerHTML.includes('skips the card'), 'nothing to skip when there is no card option');
});

test('"put your name in the note" is not said when the only method is cash', () => {
  const cashOnly = page();
  cashOnly.renderHowToPay(quoteWith({ cash: true }), 900);
  assert.ok(!cashOnly.els.payNotes.innerHTML.includes(cashOnly.L.en.pmNameNote));
  const zelle = page();
  zelle.renderHowToPay(quoteWith({ zelle: 'pay@testfence.example' }), 900);
  assert.ok(zelle.els.payNotes.innerHTML.includes(zelle.L.en.pmNameNote));
});

test('the list of names reads naturally in each language', () => {
  // payNameList takes the METHODS now, not their keys: a custom method is
  // named by the owner's own label and has no translation key to look up.
  const methods = [{ key: 'cashapp' }, { key: 'zelle' }, { key: 'cash' }];
  assert.match(page({ lang: 'en' }).payNameList(methods), /^Cash App, Zelle,? or cash$/);
  assert.match(page({ lang: 'es' }).payNameList(methods), /^Cash App, Zelle o efectivo$/);
  assert.match(page({ lang: 'fr' }).payNameList(methods), /^Cash App, Zelle ou espèces$/);
});

test('a custom method is named by what the owner typed, in every language', () => {
  const methods = [{ key: 'cashapp' }, { key: 'other', label: 'Venmo' }];
  // The label is NOT translated, for the same reason a company's own name is
  // not. Each language still supplies its own "or".
  assert.match(page({ lang: 'en' }).payNameList(methods), /^Cash App or Venmo$/);
  assert.match(page({ lang: 'fr' }).payNameList(methods), /^Cash App ou Venmo$/);
});

test('custom methods reach the page, and a name with no detail has nothing to copy', () => {
  const p = page({ lang: 'en' });
  const q = quoteWith({});
  q.paymentMethods.other = [
    { name: 'Venmo', detail: '@test-only' },
    { name: 'Check', detail: '' },
    { name: '', detail: 'orphan detail' },
  ];
  const list = p.payMethodsFrom(q);
  assert.deepEqual(
    list.filter((m) => m.key === 'other').map((m) => [m.label, m.value]),
    [['Venmo', '@test-only'], ['Check', null]],
    'a row with no name must not reach the customer, and a row with no detail must still be named'
  );
});

/* ---- no figure is restated ---------------------------------------------- */

test('the section never prints a dollar amount or a figure of its own', () => {
  const p = page({ dueNow: 250 });
  // The balance passed in is 913.37. If it ever leaked into the markup, it
  // would show here.
  p.renderHowToPay(quoteWith({ zelle: 'pay@testfence.example', cash: true }), 913.37);
  const all = p.els.payMethods.innerHTML + p.els.payNotes.innerHTML;
  const withoutValue = all.replace(/<div class="pm-val"[^>]*>[^<]*<\/div>/g, '');
  assert.ok(!/\$/.test(withoutValue), 'a currency sign appeared: ' + withoutValue);
  assert.ok(!/913/.test(all), 'the balance leaked into the section');
  for (const lang of ['en', 'es', 'fr']) {
    for (const k of ['howToPayHead', 'howToPayLead', 'pmCard', 'pmCardHow', 'pmCashHow', 'pmSkipCard', 'pmNameNote', 'pmSelected']) {
      const text = LTABLE[lang][k].replace(/%s/g, '');
      assert.ok(!/\d/.test(text), lang + '.' + k + ' contains a digit: ' + text);
      assert.ok(!/\$/.test(text), lang + '.' + k + ' contains a currency sign');
    }
  }
});

/* ---- she can get the value out ------------------------------------------ */

test('the value is real text in the page: selectable, copyable, never an image', () => {
  const p = page();
  p.renderHowToPay(quoteWith(FULL), 900);
  const html = p.els.payMethods.innerHTML;
  assert.ok(!/<img|<canvas|<svg|background-image|data:image/i.test(html), 'a payment destination must not be a picture');
  for (const k of ['$TestFenceCo', 'pay@testfence.example']) assert.ok(html.includes('>' + k + '<'), k + ' is a plain text node');
  // One real, non-submitting Copy button per method that HAS a value; cash has none.
  assert.equal((html.match(/<button type="button" class="pm-copy"/g) || []).length, 3);
  assert.ok(html.includes('data-method="cash"') && !/data-method="cash"[^]*?pm-copy[^]*?data-method=/.test(html.slice(html.indexOf('data-method="cash"'))), 'cash row has no copy button');
  // The page's CSS must say text is selectable on the value, explicitly.
  const css = src.slice(src.indexOf('.paym{'), src.indexOf('/* ------- saying yes'));
  assert.match(css.match(/\.pm-val\{[^}]*\}/)[0], /user-select:text/);
  assert.ok(!/user-select:none/.test(css), 'nothing in the pay CSS may stop selection');
});

test('at phone width the value wraps anywhere and the Copy button is never squeezed', () => {
  const css = src.slice(src.indexOf('.paym{'), src.indexOf('/* ------- saying yes'));
  assert.match(css, /\.pm-val\{[^}]*min-width:0/, 'a flex child holding one long word must be allowed to shrink');
  assert.match(css, /\.pm-val\{[^}]*overflow-wrap:anywhere/);
  assert.match(css, /\.pm-val\{[^}]*white-space:pre-wrap/, 'wire instructions keep the line breaks he typed');
  assert.match(css, /\.pm-copy\{[^}]*flex:0 0 auto/, 'the button must not shrink');
  assert.match(css, /\.pm-copy\{[^}]*min-height:40px/, 'a thumb-sized target');
  // The name sits ABOVE the value, not beside it: the layout bug on this page
  // was two labels side by side with no room.
  assert.match(css, /\.pm-name\{[^}]*margin-bottom/);
});

test('a value he typed is escaped, never run as HTML', () => {
  const p = page();
  p.renderHowToPay(quoteWith({ zelle: '<img src=x onerror=alert(1)>"&' }), 900);
  const html = p.els.payMethods.innerHTML;
  assert.ok(!html.includes('<img'), html);
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;&quot;&amp;'), html);
});

test('Copy: a clipboard that works reads "Copied"', async () => {
  let written = null;
  const p = page({ clipboard: { writeText: async (t) => { written = t; } } });
  p.renderHowToPay(quoteWith({ cashapp: '$TestFenceCo' }), 900);
  await p.copyPayRow(0);
  assert.equal(written, '$TestFenceCo');
  assert.equal(p.els.pmb0.textContent, p.L.en.pmCopied);
  assert.equal(p.els.pms0.textContent, '');
});

test('Copy: a REFUSED clipboard write is never reported as copied; the text is selected instead', async () => {
  const p = page({ clipboard: { writeText: async () => { throw new Error('NotAllowedError'); } }, execCopy: () => false });
  p.renderHowToPay(quoteWith({ cashapp: '$TestFenceCo' }), 900);
  await p.copyPayRow(0);
  assert.notEqual(p.els.pmb0.textContent, p.L.en.pmCopied, 'claimed it copied when the browser refused');
  assert.equal(p.els.pms0.textContent, p.L.en.pmSelected, 'tells her what to do next');
  assert.ok(p.selection.added, 'the value must be left selected so she can press and hold it');
});

test('Copy: no clipboard API at all (an older or in-app browser) falls back to selecting', async () => {
  const p = page({ clipboard: undefined, execCopy: () => false });
  p.renderHowToPay(quoteWith({ zelle: 'pay@testfence.example' }), 900);
  await p.copyPayRow(0);
  assert.equal(p.els.pms0.textContent, p.L.en.pmSelected);
  assert.ok(p.selection.added);
});

test('Copy: the selection fallback may say "Copied" only when the browser said it copied', async () => {
  const yes = page({ clipboard: undefined, execCopy: () => true });
  yes.renderHowToPay(quoteWith({ zelle: 'pay@testfence.example' }), 900);
  await yes.copyPayRow(0);
  assert.equal(yes.els.pmb0.textContent, yes.L.en.pmCopied);

  const cannotSelect = page({ clipboard: undefined, execCopy: () => true, select: false });
  cannotSelect.renderHowToPay(quoteWith({ zelle: 'pay@testfence.example' }), 900);
  await cannotSelect.copyPayRow(0);
  assert.equal(cannotSelect.els.pms0.textContent, cannotSelect.L.en.pmSelected, 'no selection means nothing was copied');
});

test('PLANTED FAILURE: the naive copy handler (await writeText, then say Copied) lies on a refused write', async () => {
  // What the obvious one-liner does. This proves the shape of the bug is real
  // and that payCopyOutcome answers differently where it matters.
  const refuse = { writeText: async () => { throw new Error('NotAllowedError'); } };
  const naive = async (text) => { try { await refuse.writeText(text); } catch (e) { /* swallowed */ } return 'copied'; };
  assert.equal(await naive('x'), 'copied');
  assert.equal(await page().payCopyOutcome('x', { writeText: refuse.writeText, select: () => true, execCopy: () => false }), 'selected');
});

/* ---- the page is wired -------------------------------------------------- */

test('render() calls the section with the same balance that decides "Nothing left to pay"', () => {
  const at = src.indexOf("$('totals').innerHTML=rows.join('');");
  assert.ok(at > 0);
  assert.match(src.slice(at, at + 400), /renderHowToPay\(q, balance\);/);
});

test('the section sits between the pricing panel and the approve box, hidden until render() shows it', () => {
  const totals = src.indexOf('<div class="totals" id="totals">');
  const how = src.indexOf('<div class="panel" id="payHow" style="display:none">');
  const approve = src.indexOf('<div class="approve" id="approveBox"');
  assert.ok(totals > 0 && how > totals && approve > how);
});

test('the downloaded copy of the quote does not carry payment details', () => {
  // downloadQuoteCopy builds from the page's own totals/scope markup. A file the
  // customer saves and forwards must not become a place the contractor's bank
  // details live. If someone adds #payMethods to it, that is a decision to make
  // on purpose, so it fails here first.
  // LINE ENDINGS NORMALISED FIRST. git stores this file with LF and checks it
  // out with CRLF on some machines, and the end marker below is written with
  // LF -- so on such a checkout indexOf returned -1, slice ran to the END OF
  // THE FILE, and this check reported that the downloaded copy carries the
  // contractor's bank details when it carries none of them. The sources in
  // this repo are already mixed, so normalising is the only answer that works
  // both ways.
  const lf = src.split('\r\n').join('\n');
  const start = lf.indexOf('function downloadQuoteCopy');
  assert.ok(start > 0, 'downloadQuoteCopy is gone');
  const end = lf.indexOf('\n}\n', start);
  // A slice that runs off the end of the file is what made this look like a
  // real finding. Say so rather than widening silently.
  assert.ok(end > start, 'could not find the end of downloadQuoteCopy -- the slice would be the rest of the file');
  const body = lf.slice(start, end);
  assert.ok(body.length < 6000, `the downloadQuoteCopy slice is ${body.length} chars -- that is not one function`);
  assert.ok(!/payMethods|payHow|payNotes|paymentMethods/.test(body));
});

test('the 3D stage, the approval and the signature code are not touched by this feature', () => {
  const mine = src.slice(src.indexOf('/* ===================== how to pay'), src.indexOf('/* ================== drawn signature'));
  assert.ok(mine.length > 1000, 'could not find the section');
  assert.ok(!/build3D|doApprove|signatureCanvasDataUrl|THREE\./.test(mine));
});

/* =========================================================================
   Honest copy, and three languages.
   ========================================================================= */

const cpl = read('supabase/functions/create-payment-link/index.ts');

// Words that say "a fee is added", per language. A list per language rather
// than one English word: a check that only knew "fee" would pass a Spanish page
// promising a "comision".
const FEE_WORDS = {
  en: /\bfees?\b|surcharge|processing charge|service charge/i,
  es: /comisi[oó]n|recargo|cargo (adicional|extra)|tarifa/i,
  fr: /\bfrais\b|supplément|supplement|commission|majoration/i,
};
const sayFee = (lang, s) => FEE_WORDS[lang].test(s);

test('FEE TRUTH: the card checkout adds no fee today, so the page must not say it does', () => {
  // The owner asked for the customer to be told "stripe has a fee". The code
  // says otherwise: create-payment-link hardcodes stripeFee to 0 for every
  // customer link, and cardFeeCents (the 3%-capped formula) has no caller.
  // companies.pass_card_fee is FenceFlow's own subscription setting, read by
  // create-checkout-session, not a surcharge on a homeowner's payment.
  assert.match(cpl, /const stripeFee = 0;/,
    'create-payment-link no longer hardcodes stripeFee = 0. A card fee may now be charged: ' +
    'quote.html must then state the REAL amount or percentage from that code, never a guess ' +
    'and never "a fee may apply". Update the copy and this test together.');
  assert.equal([...cpl.matchAll(/\bcardFeeCents\s*\(/g)].length, 1, 'cardFeeCents gained a caller: a fee may now be charged');
  // The Stripe line item for a fee is only built when stripeFee > 0.
  assert.match(cpl, /stripeFee > 0 \? await stripe\("\/prices"/);

  for (const lang of ['en', 'es', 'fr']) {
    for (const [k, v] of Object.entries(LTABLE[lang])) {
      assert.ok(!sayFee(lang, v), lang + '.' + k + ' mentions a fee although none is charged: ' + v);
    }
  }
});

test('FEE TRUTH has teeth: the detector fires on a sentence that would be a lie, and passes the true one', () => {
  assert.ok(sayFee('en', 'A 3% card fee will be added at checkout.'));
  assert.ok(sayFee('es', 'Se añadirá una comisión del 3 % al pagar con tarjeta.'));
  assert.ok(sayFee('fr', 'Des frais de 3 % s’appliquent au paiement par carte.'));
  for (const lang of ['en', 'es', 'fr']) assert.ok(!sayFee(lang, LTABLE[lang].pmSkipCard));
});

test('FEE TRUTH: no percentage or surcharge figure appears in the new copy', () => {
  for (const lang of ['en', 'es', 'fr']) for (const k of Object.keys(LTABLE[lang])) {
    if (!/^pm|^howToPay/.test(k)) continue;
    const text = LTABLE[lang][k].replace(/%s/g, '');
    assert.ok(!/\d\s*%|percent|por ciento|pour cent/i.test(text), lang + '.' + k + ': ' + text);
  }
});

const NEW_KEYS = ['howToPayHead', 'howToPayLead', 'pmCard', 'pmCardHow', 'pmCashApp', 'pmZelle', 'pmWire', 'pmCash', 'pmCashHow',
  'pmCashAppIn', 'pmZelleIn', 'pmWireIn', 'pmCashIn', 'pmCopy', 'pmCopied', 'pmCopyAria', 'pmSelected', 'pmSkipCard', 'pmNameNote',
  'pmZelleHow',
  // His own payment link for the job, added when it stopped travelling on its
  // own: 'I still need the link, but i need to be able to sent it with the quote'.
  'pmPayLink', 'pmPayLinkHow', 'pmPayLinkIn',
  // The one line shown when the OTHER ways to pay could not be read at all --
  // see the absent-vs-empty test below for why that is a different thing from
  // a contractor who filled nothing in.
  'pmAskOther'];
// Proper nouns that are legitimately identical in every language. Everything
// else must actually be translated -- compared by KEY, never by looking for a
// particular word inside the text.
const SAME_EVERYWHERE = new Set(['pmCashApp', 'pmZelle', 'pmCashAppIn', 'pmZelleIn']);

test('three languages: every new string exists in English, Spanish and French', () => {
  for (const lang of ['en', 'es', 'fr']) for (const k of NEW_KEYS) {
    assert.equal(typeof LTABLE[lang][k], 'string', lang + '.' + k + ' is missing');
    assert.ok(LTABLE[lang][k].trim().length > 0, lang + '.' + k + ' is empty');
  }
});

test('three languages: no new key exists in only some of them, and none is unlisted here', () => {
  const mine = (lang) => Object.keys(LTABLE[lang]).filter((k) => /^pm|^howToPay/.test(k)).sort();
  assert.deepEqual(mine('es'), mine('en'));
  assert.deepEqual(mine('fr'), mine('en'));
  assert.deepEqual(mine('en'), [...NEW_KEYS].sort(), 'a key was added without being listed in this test');
});

test('three languages: each string has the same number of %s holes in every language', () => {
  const holes = (s) => (s.match(/%s/g) || []).length;
  for (const k of NEW_KEYS) {
    assert.equal(holes(LTABLE.es[k]), holes(LTABLE.en[k]), 'es.' + k);
    assert.equal(holes(LTABLE.fr[k]), holes(LTABLE.en[k]), 'fr.' + k);
  }
  assert.equal(holes(LTABLE.en.pmSkipCard), 1);
  assert.equal(holes(LTABLE.en.pmCopyAria), 1);
});

test('three languages: translated strings are not the English ones left in place', () => {
  for (const k of NEW_KEYS) {
    if (SAME_EVERYWHERE.has(k)) continue;
    assert.notEqual(LTABLE.es[k], LTABLE.en[k], 'es.' + k + ' is still English');
    assert.notEqual(LTABLE.fr[k], LTABLE.en[k], 'fr.' + k + ' is still English');
  }
});

test('three languages: rendering in Spanish and French shows none of the English sentences', () => {
  for (const lang of ['es', 'fr']) {
    const p = page({ lang, dueNow: 250 });
    p.renderHowToPay(quoteWith(FULL), 900);
    const html = p.els.payMethods.innerHTML + p.els.payNotes.innerHTML;
    // Short labels are compared as whole element text: 'Cash' is a substring of
    // 'Cash App', which is correct in every language.
    for (const k of ['pmCard', 'pmWire', 'pmCash', 'pmCopy']) {
      assert.ok(!html.includes('>' + esc(LTABLE.en[k]) + '<'), lang + ' page still shows English ' + k + ': ' + LTABLE.en[k]);
    }
    for (const k of ['pmCardHow', 'pmCashHow', 'pmSkipCard', 'pmNameNote']) {
      const english = LTABLE.en[k].replace('%s', '');
      assert.ok(!html.includes(esc(english)), lang + ' page still shows English ' + k + ': ' + english);
    }
    for (const k of ['pmCard', 'pmCardHow', 'pmCashHow', 'pmNameNote', 'pmWireIn', 'pmCashIn']) {
      assert.ok(html.includes(esc(LTABLE[lang][k])), lang + ' page is missing its own ' + k);
    }
  }
});

test('three languages: the static heading and lead go through the page\'s own data-t pass', () => {
  assert.match(src, /<h2 data-t="howToPayHead">/);
  assert.match(src, /<p class="sub" data-t="howToPayLead">/);
  assert.match(grabFn('applyStaticText'), /querySelectorAll\('\[data-t\]'\)/);
});

/* ---- the tappable Cash App link ------------------------------------------

   "I want the customer to be able to click and for it to automatically open
   the cash app app to pay, and also the same thing with Zelle if Available,
   if not don't worry about it."

   Cash App can: https://cash.app/$tag/12.34 opens the app with the amount in
   it. Zelle cannot -- it runs inside each bank's own app and publishes no URL
   scheme -- so Zelle gets a sentence instead of a button, and these tests pin
   that the sentence appears only when Zelle is actually offered.

   The thing most worth catching is a link carrying the WRONG figure. The
   panel shows whenever a balance remains, but dueNow() is the DEPOSIT, so on
   a quote whose deposit is already paid the link must carry no amount at all
   rather than naming the deposit as if it were the bill. */

const LINK_WITH_DEPOSIT = /href="https:\/\/cash\.app\/\$TestFenceCo\/3100\.00"/;

test('the Cash App value is a link that opens the app at his tag', () => {
  const p = page({ dueNow: 3100 });
  p.renderHowToPay(quoteWith({ cashapp: '$TestFenceCo' }), 12400);
  const html = p.els.payMethods.innerHTML;
  assert.match(html, LINK_WITH_DEPOSIT, 'no Cash App link with the deposit in it: ' + html);
  // Still readable and still copyable: a link that does not open must leave
  // her exactly where she was.
  assert.match(html, />\$TestFenceCo</, 'the tag is no longer shown as text');
  assert.match(html, /id="pmb0"/, 'the Copy button went missing');
  assert.match(html, /target="_blank"/);
  assert.match(html, /rel="noopener"/);
});

test('THE FIGURE: with the deposit already paid the link carries NO amount, never the deposit', () => {
  // dueNow() is 0 here -- the card button is not offered -- but the panel is
  // still shown because a balance remains. Naming the deposit in the link
  // would state the smaller of two figures as the amount owed.
  const p = page({ dueNow: 0 });
  p.renderHowToPay(quoteWith({ cashapp: '$TestFenceCo' }), 9300);
  const html = p.els.payMethods.innerHTML;
  assert.match(html, /href="https:\/\/cash\.app\/\$TestFenceCo"/,
    'the link should be the bare profile when nothing specific is due: ' + html);
  assert.ok(!/cash\.app\/\$TestFenceCo\//.test(html),
    'an amount appeared in the link when dueNow() was 0: ' + html);
  // And the panel still restates no figure of its own.
  assert.ok(!/9,?300/.test(html) && !/3,?100/.test(html), 'a figure was restated: ' + html);
});

test('CONTROL: the amount in the link is dueNow(), not a constant this test cannot move', () => {
  const a = page({ dueNow: 3100 });
  a.renderHowToPay(quoteWith({ cashapp: '$TestFenceCo' }), 12400);
  const b = page({ dueNow: 1250.5 });
  b.renderHowToPay(quoteWith({ cashapp: '$TestFenceCo' }), 12400);
  assert.match(a.els.payMethods.innerHTML, /\/3100\.00"/);
  assert.match(b.els.payMethods.innerHTML, /\/1250\.50"/);
  assert.notEqual(a.els.payMethods.innerHTML, b.els.payMethods.innerHTML);
});

test('a tag that is not a tag gets no link at all, rather than a link to nowhere', () => {
  // A link that opens Cash App on a 404 is worse than the plain text it
  // replaced: she believes she has paid, and she has paid nobody.
  const BAD = ['not a tag', '$has space', 'has/slash', '$way_too_long_a_tag_for_cashapp',
               '$', 'pay@example.com', '$tag?x=1', '<script>'];
  for (const bad of BAD) {
    const p = page({ dueNow: 3100 });
    p.renderHowToPay(quoteWith({ cashapp: bad }), 12400);
    const html = p.els.payMethods.innerHTML;
    assert.ok(!/<a /.test(html), JSON.stringify(bad) + ' produced a link: ' + html);
    // ...and the text he typed is still shown, escaped, so he can see it is wrong.
    assert.ok(html.includes(esc(bad.trim())), JSON.stringify(bad) + ': his own text vanished');
  }
});

test('the tag works with or without the leading dollar sign', () => {
  for (const spelling of ['$TestFenceCo', 'TestFenceCo']) {
    const p = page({ dueNow: 3100 });
    p.renderHowToPay(quoteWith({ cashapp: spelling }), 12400);
    assert.match(p.els.payMethods.innerHTML, LINK_WITH_DEPOSIT,
      spelling + ' did not produce the link: ' + p.els.payMethods.innerHTML);
  }
});

test('only Cash App gets a link: Zelle, wire and cash stay plain text', () => {
  const p = page({ dueNow: 3100 });
  p.renderHowToPay(quoteWith(FULL), 12400);
  const html = p.els.payMethods.innerHTML;
  assert.equal((html.match(/<a /g) || []).length, 1,
    'exactly one method can be opened by a link: ' + html);
  assert.match(html, /cash\.app/);
  // The Zelle row is shown and is NOT wrapped in an anchor.
  const zelleStart = html.indexOf('data-method="zelle"');
  assert.ok(zelleStart > 0, 'no Zelle row at all: ' + html);
  const zelleRow = html.slice(zelleStart, html.indexOf('data-method=', zelleStart + 1) + 1 || undefined);
  assert.ok(!/<a /.test(zelleRow), 'Zelle was given a link it cannot honour: ' + zelleRow);
});

test('Zelle gets a sentence saying to use her own banking app, and only when Zelle is offered', () => {
  const withZelle = page({ dueNow: 3100 });
  withZelle.renderHowToPay(quoteWith({ zelle: 'pay@testfence.example' }), 12400);
  assert.ok(withZelle.els.payNotes.innerHTML.includes(esc(LTABLE.en.pmZelleHow)),
    'no Zelle sentence: ' + withZelle.els.payNotes.innerHTML);

  const withoutZelle = page({ dueNow: 3100 });
  withoutZelle.renderHowToPay(quoteWith({ cashapp: '$TestFenceCo' }), 12400);
  assert.ok(!withoutZelle.els.payNotes.innerHTML.includes(esc(LTABLE.en.pmZelleHow)),
    'the Zelle sentence appeared on a quote that does not offer Zelle');
});

test('three languages: the Zelle sentence is translated, and the link is language-independent', () => {
  for (const lang of ['en', 'es', 'fr']) {
    const p = page({ lang, dueNow: 3100 });
    p.renderHowToPay(quoteWith(FULL), 12400);
    assert.ok(p.els.payNotes.innerHTML.includes(esc(LTABLE[lang].pmZelleHow)),
      lang + ': the Zelle sentence is not in that language');
    // A URL is not prose. The same link whatever she reads the page in.
    assert.match(p.els.payMethods.innerHTML, LINK_WITH_DEPOSIT, lang + ': the link changed with the language');
  }
  // CONTROL: the three sentences are genuinely different text, so the loop
  // above compared translations and not the same English three times.
  const seen = new Set(['en', 'es', 'fr'].map((l) => LTABLE[l].pmZelleHow));
  assert.equal(seen.size, 3, 'two languages share the same Zelle sentence');
});

test('the Copy button\'s accessible name says what it copies, in the reader\'s language', () => {
  const p = page({ lang: 'es' });
  p.renderHowToPay(quoteWith({ zelle: 'pay@testfence.example' }), 900);
  assert.ok(p.els.payMethods.innerHTML.includes('aria-label="Copiar Zelle"'), p.els.payMethods.innerHTML);
});


/* =========================================================================
   HIS OWN PAYMENT LINK, as the first row of this section.

   "I have 2 places where I can click send email link for the payment, and
    also on the quote, need to remove one. I still need the link, but i need to
    be able to sent it with the quote, you can remove the sms link and email
    link in the app."

   The two buttons on the phone that sent the link in a message of its own are
   gone (tests/a24-paylink-role-gate.test.mjs pins that they are), and the link
   arrives on the quote instead: quote-view sends `payLink` and this section
   draws it first.

   THE STALENESS RULE IS THE SERVER'S, deliberately -- a payment link bills the
   figure it was created for and goes on billing it after the price moves, and
   only a surface that is re-read on every open can refuse it every time. These
   tests cover the half that is this file's: given a link, draw it correctly and
   say nothing untrue beside it; given no link, draw nothing.
   ========================================================================= */

const PAY_URL = 'https://pay.example.invalid/x/TESTLINK1';

/** A quote with a payment link on it, and whatever methods are passed. */
function quoteWithLink(m, url = PAY_URL) {
  return { ...quoteWith(m), payLink: url };
}

test('the payment link is drawn, first, as a tappable link', () => {
  const p = page({ dueNow: 3100 });
  p.renderHowToPay(quoteWithLink(FULL), 12400);
  const html = p.els.payMethods.innerHTML;
  assert.ok(html.includes('data-method="link"'), 'no link row: ' + html);
  assert.ok(html.includes('href="' + PAY_URL + '"'), 'the row is not a link: ' + html);
  assert.ok(html.includes(esc(LTABLE.en.pmPayLink)), 'the row is not named');
  assert.ok(html.includes(esc(LTABLE.en.pmPayLinkHow)), 'the row has no explanation line');
  // FIRST. He said the hosted link is the priority.
  assert.ok(html.indexOf('data-method="link"') < html.indexOf('data-method="cashapp"'),
    'the payment link is not the first method');
});

test('no payLink means no row at all, and the rest of the section is untouched', () => {
  const withLink = page({ dueNow: 3100 });
  withLink.renderHowToPay(quoteWithLink(FULL), 12400);
  const without = page({ dueNow: 3100 });
  without.renderHowToPay(quoteWith(FULL), 12400);
  assert.ok(!without.els.payMethods.innerHTML.includes('data-method="link"'),
    'a link row appeared with no payLink on the quote');
  // CONTROL: the two renders really did differ, so "absent" is a fact about
  // the payLink and not about a render that produced nothing either way.
  assert.notEqual(without.els.payMethods.innerHTML, withLink.els.payMethods.innerHTML);
  assert.ok(without.els.payMethods.innerHTML.includes('data-method="cashapp"'),
    'the control render is empty -- the comparison above means nothing');
});

test('a payLink that is not a plain https URL is refused by the page too', () => {
  // quote-view tests the shape before sending it; this is the second test, at
  // the point where the string is about to become an href.
  for (const bad of [
    'http://pay.example.invalid/x',            // not https
    'javascript:alert(1)',                     // not a URL at all
    'https://pay.example.invalid/"onmouseover=x', // a quote that would break out
    'https://pay.example.invalid/<script>',    // angle brackets
    '',
    '   ',
  ]) {
    const p = page({ dueNow: 3100 });
    p.renderHowToPay(quoteWithLink({}, bad), 12400);
    assert.ok(!p.els.payMethods.innerHTML.includes('data-method="link"'),
      'drew a row for a refused payLink: ' + JSON.stringify(bad));
  }
  // CANARY: the loop must be capable of passing something, or it proves nothing.
  const good = page({ dueNow: 3100 });
  good.renderHowToPay(quoteWithLink({}, PAY_URL), 12400);
  assert.ok(good.els.payMethods.innerHTML.includes('data-method="link"'),
    'THE CANARY FAILED: a valid link was refused too, so the loop above is vacuous');
});

test('the link alone is enough to show the section', () => {
  // He may take card payments through his link and nothing else. Before this,
  // an empty paymentMethods meant no section at all.
  const p = page({ dueNow: 3100 });
  p.renderHowToPay(quoteWithLink({}), 12400);
  assert.equal(p.els.payHow.style.display, '', 'the section is hidden with a link on the quote');
  assert.ok(p.els.payMethods.innerHTML.includes('data-method="link"'));
});

test('nothing left to pay still hides the section, link or no link', () => {
  const p = page({ dueNow: 0 });
  p.renderHowToPay(quoteWithLink(FULL), 0);
  assert.equal(p.els.payHow.style.display, 'none');
});

test('no figure is attached to the payment link', () => {
  // The Cash App link carries dueNow() by design. This one must not: it was
  // CREATED for an amount, and quote-view only sends it when that amount still
  // matches. Appending another would be a second opinion about the bill.
  const p = page({ dueNow: 3100 });
  p.renderHowToPay(quoteWithLink({}), 12400);
  const html = p.els.payMethods.innerHTML;
  const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(hrefs, [PAY_URL], 'the href is not the link exactly as sent: ' + hrefs.join(', '));
  for (const figure of ['3100', '3,100', '3100.00', '12400', '12,400']) {
    assert.ok(!html.includes(figure), 'a figure reached the link row: ' + figure);
  }
});

test('the "skips the card checkout" sentence never names the payment link', () => {
  // It says paying this way goes straight to the contractor. His payment link
  // is very often a card checkout (Stripe, Square), so naming it there would
  // tell her the opposite of what happens when she taps it.
  const p = page({ dueNow: 3100 });
  p.renderHowToPay(quoteWithLink({ zelle: 'pay@testfence.example' }), 12400);
  const notes = p.els.payNotes.innerHTML;
  assert.ok(notes.includes(esc(LTABLE.en.pmZelleIn)), 'the sentence lost Zelle: ' + notes);
  assert.ok(!notes.includes(esc(LTABLE.en.pmPayLinkIn)),
    'the skip-card sentence names the payment link: ' + notes);

  // And with the link as the ONLY method there is no such sentence at all,
  // rather than one with an empty list in it.
  const alone = page({ dueNow: 3100 });
  alone.renderHowToPay(quoteWithLink({}), 12400);
  assert.ok(!alone.els.payNotes.innerHTML.includes('skips'),
    'a skip-card sentence was written about nothing: ' + alone.els.payNotes.innerHTML);
});

test('"put your name in the note" is not said about a hosted payment page', () => {
  const alone = page({ dueNow: 3100 });
  alone.renderHowToPay(quoteWithLink({}), 12400);
  assert.ok(!alone.els.payNotes.innerHTML.includes(esc(LTABLE.en.pmNameNote)),
    'asked her to put her name in the note of a checkout page');
  // CONTROL: it IS still said when a method that has a note is offered.
  const withZelle = page({ dueNow: 3100 });
  withZelle.renderHowToPay(quoteWithLink({ zelle: 'pay@testfence.example' }), 12400);
  assert.ok(withZelle.els.payNotes.innerHTML.includes(esc(LTABLE.en.pmNameNote)),
    'the note sentence is gone for Zelle too');
});

test('three languages: the link row is named and explained in each, and the URL is not', () => {
  for (const lang of ['en', 'es', 'fr']) {
    const p = page({ lang, dueNow: 3100 });
    p.renderHowToPay(quoteWithLink({}), 12400);
    const html = p.els.payMethods.innerHTML;
    assert.ok(html.includes(esc(LTABLE[lang].pmPayLink)), lang + ': the row is not named in that language');
    assert.ok(html.includes(esc(LTABLE[lang].pmPayLinkHow)), lang + ': no explanation in that language');
    assert.ok(html.includes('href="' + PAY_URL + '"'), lang + ': the URL changed with the language');
  }
  // CONTROL: the three names are genuinely different text.
  assert.equal(new Set(['en', 'es', 'fr'].map((l) => LTABLE[l].pmPayLink)).size, 3,
    'two languages share the same name for the payment link');
  assert.equal(new Set(['en', 'es', 'fr'].map((l) => LTABLE[l].pmPayLinkHow)).size, 3,
    'two languages share the same explanation');
});

/* =========================================================================
   THE DOWNLOADABLE COPY named his custom payment methods NOTHING.

   payDocModel read tr(PAY_NAME_KEY[p.key]), and PAY_NAME_KEY has no 'other'
   -- so every method he added himself ("Check", "Money order") appeared on the
   screen with its name and in the copy the customer downloads with none, and
   a nameless row was additionally told to hand it to the crew.
   ========================================================================= */

test('the downloaded copy names a custom payment method by his own words', () => {
  const p = page({ dueNow: 3100 });
  const methods = [
    { key: 'other', label: 'Money order', value: 'Payable to Example Fence LLC' },
    { key: 'other', label: 'Check', value: null },
    { key: 'cash', value: null },
  ];
  const doc = p.payDocModel(methods, null);
  assert.equal(doc.rows[0].name, 'Money order');
  assert.equal(doc.rows[1].name, 'Check');
  assert.equal(doc.rows[2].name, LTABLE.en.pmCash);
  // And only cash is told to hand it over.
  assert.equal(doc.rows[1].how, '', 'a custom method was given the cash sentence');
  assert.equal(doc.rows[2].how, LTABLE.en.pmCashHow);
});

test('the downloaded copy carries the payment link row too', () => {
  const p = page({ dueNow: 3100 });
  const doc = p.payDocModel([{ key: 'link', value: PAY_URL }], null);
  assert.equal(doc.rows[0].name, LTABLE.en.pmPayLink);
  assert.equal(doc.rows[0].value, PAY_URL);
  assert.equal(doc.rows[0].how, LTABLE.en.pmPayLinkHow);
  // Not asked to write her name in a note that does not exist.
  assert.ok(!doc.notes.includes(LTABLE.en.pmNameNote));
});
