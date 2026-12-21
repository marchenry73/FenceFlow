// Independent review, 2026-12-21, of the office wizard's one Price screen
// (a711) and the quote page's folding turn panel (a709).
//
// WHAT WAS WRONG, each seen by reading the code and held here:
//  1. Two pricings could be out at once (the screen prices by itself on
//     arrival, and again on every Re-run). The older answer landing last showed
//     the price of rates no longer in the boxes, with "Looks right" lit.
//  2. Back (or Close) while the price was out: the answer came home to a
//     screen that had gone and threw; Next on the step gone back to stayed dead
//     until then, because drawing the Price step waited for the price.
//  3. "Looks right" was un-dimmed by comparing the WORDS in the message line.
//     Another message there, or a change of language, left it dimmed for good.
//  4. A rate typed while "Looks right" was saving was neither in the kept
//     price nor saved, and the wizard moved on without a word.
//  5. A stored rate outside its range was priced and kept unless a box was
//     typed in; the old Pricing step's Next refused it every time.
//  6. Quote page: folding "Adjust the view" with "Slide into place" pressed
//     hid the pressed button and left every drag moving the fence.
//
//   node --test tests/a712-the-price-screen-keeps-up-with-the-office.test.mjs   (no network, no writes)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const src = read('website/dashboard.html');
const take = (name, from = src) => {
  const i = from.search(new RegExp(`^(async )?function ${name}\\(`, 'm'));
  assert.ok(i >= 0, `${name} is on the page`);
  return from.slice(i, from.indexOf('\n}\n', i) + 3);
};
const line = (head) => {
  const i = src.indexOf(head);
  assert.ok(i >= 0, `${head} is on the page`);
  return src.slice(i, src.indexOf(';\n', i) + 2);
};
const lang = {};
for (const c of ['en', 'es', 'fr']) {
  lang[c] = (await import(new URL(`../website/js/i18n/${c}.mjs`, import.meta.url).href)).default;
}
const RATES = line('const WIZ_RATE_BOXES = ') + line('const wizBoxValue = ');
const RATE_IDS = ['wz_tax', 'wz_markup', 'wz_discount', 'wz_labor_ft', 'wz_labor_flat', 'wz_min_charge',
  'wz_min_labor_charge', 'wz_waste', 'wz_gate_rate', 'wz_teardown_on', 'wz_teardown_feet', 'wz_teardown_flat',
  'wz_teardown_ft', 'wz_trash_haul'];

const box = (value, type = 'number') => ({ value, type, checked: false, filledWith: value, disabled: false,
  textContent: '', className: '', innerHTML: '', listeners: {},
  addEventListener(ev, f) { (this.listeners[ev] ||= []).push(f); } });

/** The Price screen with a price-job whose answers the test hands out by hand. */
function screen({ outOfRange = false } = {}) {
  const els = Object.fromEntries(RATE_IDS.map((id) => [id, box(id === 'wz_tax' ? '7' : '0')]));
  els.wz_teardown_on = { ...box(false, 'checkbox'), checked: false, filledWith: false };
  Object.assign(els, { wizEstMsg: box(''), wizEstResult: box(''), wizEstRetry: box('') });
  const calls = [], waiting = [];
  const state = { lang: 'en', range: outOfRange };
  const wiz = { step: 4, job: { sync_id: 'j', updated_at: 'u1' } };
  const tr = (key) => lang[state.lang][key] ?? `?${key}?`;
  const env = {
    $: (id) => els[id] ?? null, tr, wiz, esc: (s) => String(s),
    msg: (el, text, kind) => { if (els[el]) { els[el].textContent = text; els[el].className = 'msg ' + kind; } },
    outOfRange: () => state.range,
    wizSavePricing: async () => { calls.push('save:' + els.wz_tax.value); wiz.job.updated_at += '+'; return true; },
    // Each call waits until the test answers it: answer(n, total) or answer(n, null) for a failure.
    callPriceJob: (_id, mode) => new Promise((done) => { calls.push(mode); waiting.push(done); }),
    officePricingErrorMessage: () => 'could not price',
    // As the page's own: a fresh pair of buttons each time a price is drawn.
    wizRenderEstimateResult: () => { els.wizLooksRight = box(''); els.wizReprice = box('');
      els.wizEstResult.innerHTML = 'total ' + wiz.officePricing.output.total; },
    loadAll: async () => {}, wizRefreshJob() {}, wizPatchJob: async (p) => { calls.push('patch:' + JSON.stringify(p)); return {}; },
    wizRenderStep: async () => { calls.push('next step'); },
  };
  const names = ['wizRatesEdited', 'wizSaveEditedRates', 'wizPaintPriceButtons', 'wizPaintRatesStale', 'wizOfferRetry',
    'wizWatchRates', 'wizRunDryRun', 'wizLockRates', 'wizCommitEstimate'];
  const fns = new Function(...Object.keys(env),
    `${RATES}\n${names.map((n) => take(n)).join('\n')}\nreturn { ${names.join(', ')}, close: () => { wiz = null; } };`)(...Object.values(env));
  const answer = (n, total) => waiting[n](total == null ? { status: 500, body: null } : { status: 200, body: { output: { total } } });
  const type = (id, v) => { els[id].value = v; (els[id].listeners.input || []).forEach((f) => f()); };
  fns.wizWatchRates();
  return { ...fns, els, calls, wiz, state, answer, type };
}
const settle = () => new Promise((r) => setImmediate(r));
/** A screen with a first price of 100 already shown. */
async function priced(opts) {
  const s = screen(opts);
  const p = s.wizRunDryRun();
  await settle();
  s.answer(0, 100);
  await p;
  assert.equal(s.els.wizEstResult.innerHTML, 'total 100');
  return s;
}

test('1. an older answer landing last never paints over the newer price', async () => {
  const s = await priced();
  s.type('wz_tax', '8');
  const first = s.wizRunDryRun();          // saves 8, asks
  await settle();
  s.type('wz_tax', '9');
  const second = s.wizRunDryRun();         // saves 9, asks
  await settle();
  assert.deepEqual(s.calls, ['dry_run', 'save:8', 'dry_run', 'save:9', 'dry_run']);
  s.answer(2, 109);                        // the newer answer first
  await second;
  s.answer(1, 108);                        // the tax-8 answer last
  await first;
  assert.equal(s.els.wizEstResult.innerHTML, 'total 109', 'the price of a rate no longer in the box was shown');
  assert.equal(s.wiz.officePricing.output.total, 109);
  assert.equal(s.els.wizLooksRight.disabled, false);
  assert.equal(s.wiz.pricing, false);
});

test('1b. while a price is out, Looks right and Re-run are both dim; they come back with the price', async () => {
  const s = await priced();
  const p = s.wizRunDryRun();
  await settle();
  assert.equal(s.els.wizLooksRight.disabled, true);
  assert.equal(s.els.wizReprice.disabled, true);
  // Looks right pressed anyway (a click already on its way) keeps nothing.
  await s.wizCommitEstimate();
  assert.ok(!s.calls.includes('commit'));
  s.answer(1, 101);
  await p;
  assert.equal(s.els.wizLooksRight.disabled, false);
  assert.equal(s.els.wizReprice.disabled, false);
  // A failed re-price: its own message stays, the buttons are not left dead.
  const again = s.wizRunDryRun();
  await settle();
  s.answer(2, null);
  await again;
  assert.equal(s.els.wizEstMsg.textContent, 'could not price');
  assert.equal(s.wiz.pricing, false);
});

test('2. Back or Close while the price is out: the answer is dropped without a throw', async () => {
  // Back: the Price panel is gone, the wizard is the same.
  const back = screen();
  const p = back.wizRunDryRun();
  await settle();
  delete back.els.wizEstMsg; delete back.els.wizEstResult;
  back.answer(0, 100);
  await assert.doesNotReject(p);
  assert.equal(back.wiz.officePricing, undefined, 'a price was noted for a screen that had gone');
  assert.equal(back.wiz.pricing, false, 'the wizard was left "pricing" for good');
  // Close: there is no wizard at all.
  const closed = screen();
  const q = closed.wizRunDryRun();
  await settle();
  closed.close();
  closed.answer(0, 100);
  await assert.doesNotReject(q);
  // And drawing the Price step does not wait for the price (Next stayed dead until it came).
  const render = take('wizRenderStep');
  assert.doesNotMatch(render, /await wizRunDryRun\(\)/);
  assert.match(render, /if\(wiz\.step===4\) wizRunDryRun\(\)\.catch\(/);
});

test('3. Looks right follows the rates, not the words in the message line', async () => {
  // Another message written over the stale line (the catalog form's "name the item").
  const s = await priced();
  s.type('wz_tax', '8');
  assert.equal(s.els.wizLooksRight.disabled, true);
  assert.equal(s.els.wizEstMsg.textContent, lang.en.wizPriceRatesChanged);
  s.els.wizEstMsg.textContent = 'Name the item first.';
  s.type('wz_tax', '7');
  assert.equal(s.els.wizLooksRight.disabled, false, 'dimmed for good once another message had been shown');
  assert.equal(s.els.wizEstMsg.textContent, 'Name the item first.', 'somebody else\'s message is not wiped');
  // The office's language changed between typing the rate and typing it back.
  const t = await priced();
  t.type('wz_tax', '8');
  t.state.lang = 'fr';
  t.type('wz_tax', '7');
  assert.equal(t.els.wizLooksRight.disabled, false);
  assert.equal(t.els.wizEstMsg.textContent, '', 'the old language\'s line stayed up');
  // Typed while "Pricing…" is up: that line stays, and the stale line follows the answer.
  const u = await priced();
  const p = u.wizRunDryRun();
  await settle();
  u.type('wz_tax', '8');
  assert.equal(u.els.wizEstMsg.textContent, lang.en.wizEstPricing);
  u.type('wz_tax', '7');
  assert.equal(u.els.wizLooksRight.disabled, true, 'lit again on the old price while the new one was out');
  u.type('wz_tax', '8');
  u.answer(1, 100);
  await p;
  assert.equal(u.els.wizLooksRight.disabled, true);
  assert.equal(u.els.wizEstMsg.textContent, lang.en.wizPriceRatesChanged);
});

test('4. the rate boxes are shut while the price is being kept, and one press keeps it once', async () => {
  const s = await priced();
  const keep = s.wizCommitEstimate();
  await settle();
  for (const id of RATE_IDS) assert.equal(s.els[id].disabled, true, `${id} could be typed in while the price was saved`);
  await s.wizCommitEstimate();             // a second press
  assert.equal(s.calls.filter((c) => c === 'commit').length, 1);
  s.answer(1, 100);
  await keep;
  assert.deepEqual(s.calls.slice(-2), ['patch:{"wizard_step":6}', 'next step']);
  // A refused keep opens the boxes again and leaves Looks right to the facts.
  const f = await priced();
  const failed = f.wizCommitEstimate();
  await settle();
  f.answer(1, null);
  await failed;
  for (const id of RATE_IDS) assert.equal(f.els[id].disabled, false, id);
  assert.equal(f.els.wizLooksRight.disabled, false);
  assert.equal(f.wiz.committing, false);
  assert.ok(!f.calls.some((c) => c.startsWith('patch')));
  // Closed while it was being kept: nothing more is touched.
  const c = await priced();
  const gone = c.wizCommitEstimate();
  await settle();
  c.close();
  c.answer(1, 100);
  await assert.doesNotReject(gone);
  assert.ok(!c.calls.some((x) => x.startsWith('patch')));
});

test('5. a stored rate outside its range is not priced, and can be tried again once put right', async () => {
  const s = screen({ outOfRange: true });
  await s.wizRunDryRun();
  assert.deepEqual(s.calls, [], 'priced on a rate the old Pricing step refused');
  assert.match(s.els.wizEstResult.innerHTML, /id="wizEstRetry"/, 'nothing to press once the rate is put right');
  assert.equal(s.wiz.pricing, false);
  s.state.range = false;
  const p = s.wizRunDryRun();
  await settle();
  s.answer(0, 100);
  await p;
  assert.equal(s.els.wizEstResult.innerHTML, 'total 100');
  // With a price already on screen, a refused re-price leaves it there (no second button).
  s.state.range = true;
  await s.wizRunDryRun();
  assert.equal(s.els.wizEstResult.innerHTML, 'total 100');
});

test('6. quote page: folding the turn panel takes Slide into place off with it', () => {
  const q = read('website/quote.html');
  const dom = (hidden, pressed) => {
    const slide = { clicks: 0, getAttribute: () => String(pressed), click() { this.clicks++; } };
    const body = { hidden };
    return { slide, document: { getElementById: (id) => (id === 'rotBody' ? body : id === 'slideBtn' ? slide : null) } };
  };
  const run = (d) => new Function('document', take('slideOffBeforeFold', q) + '\nslideOffBeforeFold();')(d.document);
  const open = dom(false, true);
  run(open);
  assert.equal(open.slide.clicks, 1, 'folded with slide mode still on');
  for (const d of [dom(false, false), dom(true, true), dom(true, false)]) { run(d); assert.equal(d.slide.clicks, 0); }
  assert.doesNotThrow(() => new Function('document', take('slideOffBeforeFold', q) + '\nslideOffBeforeFold();')({ getElementById: () => null }));
  // Wired before the fold, on the one button that folds.
  const click = q.slice(q.indexOf("getElementById('adjustViewBtn').addEventListener('click'"));
  assert.match(click.slice(0, 120), /slideOffBeforeFold\(\);\s*setTurnPanel\(/);
});
