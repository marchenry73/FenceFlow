// Plan item S3 piece 1 (2026-12-21): the office's New client wizard had a
// Pricing step (rates) and an Estimate step (the price worked out from them).
// They are one "Price" screen now: six steps shown instead of seven. The
// stored jobs.wizard_step keeps counting seven (live jobs are paused at every
// value, and the live page reads them), so 4 and 5 both open the Price screen.
// The one rule that matters: the price "Looks right" keeps is always worked out
// from the rates on screen. Pure: the page's own functions against stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../website/dashboard.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const take = (name) => {
  const i = src.search(new RegExp(`^(async )?function ${name}\\(`, 'm'));
  assert.ok(i >= 0, `${name} is on the page`);
  return src.slice(i, src.indexOf('\n}\n', i) + 3);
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
const trFor = (c) => (key, ...args) => {
  let i = 0;
  return (lang[c][key] ?? `?${key}?`).replace(/%s/g, (m) => (i < args.length ? String(args[i++]) : m));
};
const esc = (s) => String(s);

// Since a722 (S3 piece 2) Who and Build are one screen too: five steps shown.
const NAMES = line('const WIZ_STEP_NAMES = ') + line('const WIZ_STEP_STARTS = ') + take('wizShownStep');
const RATES = line('const WIZ_RATE_BOXES = ') + line('const wizBoxValue = ');
const RATE_IDS = ['wz_tax', 'wz_markup', 'wz_discount', 'wz_labor_ft', 'wz_labor_flat', 'wz_min_charge',
  'wz_min_labor_charge', 'wz_waste', 'wz_gate_rate', 'wz_teardown_on', 'wz_teardown_feet', 'wz_teardown_flat',
  'wz_teardown_ft', 'wz_trash_haul'];

/** A box as wizRenderStep leaves it: filled, and noted as filled. */
const box = (value, type = 'number') => ({ value, type, checked: false, filledWith: value, disabled: false,
  textContent: '', className: '', listeners: {}, addEventListener(ev, f) { (this.listeners[ev] ||= []).push(f); } });

function screen({ saveOk = true, outOfRange = false, priced = { status: 200, body: { output: { total: 1 } } } } = {}) {
  const els = Object.fromEntries(RATE_IDS.map((id) => [id, box(id === 'wz_tax' ? '7' : '0')]));
  els.wz_teardown_on = { ...box(false, 'checkbox'), checked: false, filledWith: false };
  els.wizEstMsg = box('');
  els.wizLooksRight = box('');
  const calls = [], said = [];
  const wiz = { step: 4, job: { sync_id: 'j', updated_at: 'u1' }, officePricing: { expectedUpdatedAt: 'u0', output: {} } };
  const env = {
    $: (id) => els[id] ?? null, tr: trFor('en'), wiz,
    msg: (el, text, kind) => { said.push([el, text, kind]); if (els[el]) { els[el].textContent = text; els[el].className = 'msg ' + kind; } },
    outOfRange: () => { calls.push('range'); return outOfRange; },
    wizSavePricing: async () => { calls.push('save:' + els.wz_tax.value); if (saveOk) wiz.job.updated_at = 'u2'; return saveOk; },
    callPriceJob: async (_id, mode, expected) => { calls.push(mode + ':' + (expected ?? wiz.job.updated_at)); return priced; },
    officePricingErrorMessage: () => 'could not price',
    wizRenderEstimateResult: () => { calls.push('render'); els.wizLooksRight.disabled = false; },
    loadAll: async () => {}, wizRefreshJob() {}, wizPatchJob: async (p) => { calls.push('patch:' + JSON.stringify(p)); return {}; },
    wizRenderStep: async () => {},
  };
  // a712 (review, 21 Dec) split the buttons' state out of the stale line and added a retry and a lock.
  const names = ['wizRatesEdited', 'wizSaveEditedRates', 'wizPaintPriceButtons', 'wizPaintRatesStale', 'wizOfferRetry',
    'wizWatchRates', 'wizRunDryRun', 'wizLockRates', 'wizCommitEstimate'];
  const fns = new Function(...Object.keys(env), `${RATES}\n${names.map(take).join('\n')}\nreturn { ${names.join(', ')} };`)(...Object.values(env));
  return { ...fns, els, calls, said, wiz };
}
const type = (s, id, v) => { s.els[id].value = v; (s.els[id].listeners.input || []).forEach((f) => f()); };

// Since a728 (S3 piece 3) Schedule and Send are one screen: four steps shown.
test('the frame counts four steps, and rates and estimate are both "Price"', () => {
  const paint = take('wizPaintFrame');
  const label = (c, step) => {
    const els = { wizStepTitle: {}, wizStepLabel: {}, wizNext: {} };
    new Function('wiz', 'tr', '$', `${NAMES}\n${paint}\nwizPaintFrame();`)({ step, job: {} }, trFor(c), (id) => els[id]);
    return els.wizStepLabel.textContent;
  };
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((s) => label('en', s)), ['Step 1 of 4 — Who & build', 'Step 1 of 4 — Who & build',
    'Step 2 of 4 — Fence line & gates', 'Step 3 of 4 — Price', 'Step 3 of 4 — Price', 'Step 4 of 4 — Schedule & send',
    'Step 4 of 4 — Schedule & send']);
  assert.equal(label('es', 5), 'Paso 3 de 4 — Precio');
  assert.equal(label('fr', 4), 'Étape 3 sur 4 — Prix');
  for (const c of ['en', 'es', 'fr']) for (let s = 1; s <= 7; s++) assert.ok(!/\?|undefined/.test(label(c, s)), `${c} ${s}: ${label(c, s)}`);
});

test('the rail has four marks with the Price mark lit on both stored steps', () => {
  const rail = (step) => new Function('wiz', `${NAMES}\n${take('wizRailHtml')}\nreturn wizRailHtml();`)({ step });
  for (const [step, at] of [[1, 0], [2, 0], [3, 1], [4, 2], [5, 2], [6, 3], [7, 3]]) {
    const segs = rail(step).match(/class="seg [a-z]*"/g);
    assert.equal(segs.length, 4);
    assert.equal(segs.findIndex((s) => s.includes('now')), at, `step ${step}`);
    assert.equal(segs.filter((s) => s.includes('done')).length, at, `step ${step}`);
  }
});

test('the Schedule & send step offers three "Change" buttons, each opening the stored step it names', () => {
  const html = new Function('wiz', 'zeroQuoteBlockedOn', 'runs', 'esc', 'tr', 'quoteLinkFor', 'd', 'dateLocale',
    `${NAMES}\n${take('wizStepSendHtml')}\nreturn wizStepSendHtml();`)(
    { job: {} }, () => false, [], esc, trFor('en'), () => 'https://example.invalid/q', (v) => new Date(v), () => 'en-US');
  const buttons = [...html.matchAll(/data-wiz-goto="(\d)">([^<]*)</g)].map((m) => [+m[1], m[2]]);
  const tr = trFor('en');
  assert.deepEqual(buttons, [[1, 'wizStepWhoBuild'], [3, 'wizStepRuns'], [4, 'wizStepPrice']]
    .map(([n, key]) => [n, tr('wizChangeStepBtn', tr(key))]));
  assert.ok(buttons[2][1].includes('Price'));
});

test('one Price screen: stored 5 opens it too, Next is hidden, and pricing starts after the boxes are noted', () => {
  const render = take('wizRenderStep');
  assert.match(render, /if\(wiz\.step === 5\) wiz\.step = 4;[\s\S]*wizRailHtml\(\)/, '5 is folded into 4 before anything is painted');
  assert.doesNotMatch(render, /case 5:/);
  assert.match(render, /case 4: body\.innerHTML = wizStepPricingHtml\(\); wizWirePricing\(\);\s*body\.insertAdjacentHTML\('beforeend', wizStepEstimateHtml\(\)\); wizWatchRates\(\);/);
  assert.match(render, /\$\('wizNext'\)\.style\.display = wiz\.step===4 \? 'none' : '';/);
  // (Not awaited since a712: Next stayed dead until the price came back.)
  assert.ok(render.indexOf('wizRunDryRun()') > render.indexOf('el.filledWith ='), 'priced before the boxes were noted');
  // The stored resume points are what they were, so live jobs reopen where they stopped.
  assert.match(take('wizSavePricing'), /wiz\.revisit \? 0 : 5\)\) return false;/);
  assert.match(take('wizCommitEstimate'), /wizPatchJob\(\{ wizard_step: 6 \}\)/);
  assert.match(take('wizSaveRunsStep'), /wizPatchJob\(\{ wizard_step: 4 \}\)/);
});

test('untouched rates: priced straight away, nothing saved', async () => {
  const s = screen();
  await s.wizRunDryRun();
  // 'range': since a712 the stored rates are judged too, as the old Pricing step's Next judged them.
  assert.deepEqual(s.calls, ['range', 'dry_run:u1', 'render']);
  assert.equal(s.els.wizLooksRight.disabled, false);
});

test('a rate typed after the price dims Looks right and says so; typing it back undoes that', async () => {
  const s = screen();
  s.wizWatchRates();
  await s.wizRunDryRun();
  type(s, 'wz_tax', '8.25');
  assert.equal(s.els.wizLooksRight.disabled, true);
  assert.equal(s.els.wizEstMsg.textContent, lang.en.wizPriceRatesChanged);
  type(s, 'wz_tax', '7');
  assert.equal(s.els.wizLooksRight.disabled, false);
  assert.equal(s.els.wizEstMsg.textContent, '');
  // Every rate box is watched, the teardown switch included.
  for (const id of RATE_IDS) assert.ok((s.els[id].listeners.input || []).length && (s.els[id].listeners.change || []).length, id);
});

test('Re-run pricing saves the typed rates first, then prices from the row it saved', async () => {
  const s = screen();
  await s.wizRunDryRun();
  s.els.wz_tax.value = '8.25';
  await s.wizRunDryRun();
  assert.deepEqual(s.calls.slice(3), ['range', 'save:8.25', 'dry_run:u2', 'render']);
  assert.equal(s.els.wz_tax.filledWith, '8.25', 'the saved rate is now what the box holds');
  assert.equal(s.wiz.shown.updated_at, 'u2');
  assert.equal(s.els.wizLooksRight.disabled, false);
  // And it is not saved a second time.
  await s.wizRunDryRun();
  assert.deepEqual(s.calls.slice(7), ['range', 'dry_run:u2', 'render']);
});

test('a refused save or a rate out of range prices nothing', async () => {
  for (const opts of [{ saveOk: false }, { outOfRange: true }]) {
    const s = screen(opts);
    s.els.wz_markup.value = '12';
    await s.wizRunDryRun();
    assert.ok(!s.calls.some((c) => c.startsWith('dry_run')), JSON.stringify(opts));
    assert.equal(s.els.wz_markup.filledWith, '0', 'still an edit, so it is still waiting');
  }
});

test('Looks right with a rate typed since: priced again and shown, never kept', async () => {
  const s = screen();
  s.els.wz_waste.value = '10';
  await s.wizCommitEstimate();
  assert.ok(!s.calls.some((c) => c.startsWith('commit')), 'kept a price the rates on screen do not make');
  assert.deepEqual(s.calls, ['range', 'save:7', 'dry_run:u2', 'render']);
  // Untouched: kept, as before.
  const t = screen();
  await t.wizCommitEstimate();
  assert.deepEqual(t.calls.slice(0, 2), ['commit:u0', 'patch:{"wizard_step":6}']);
});

test('CANARY: the old Estimate step priced the saved row whatever the boxes said', async () => {
  const old = take('wizRunDryRun').replace('    if(!await wizSaveEditedRates()){ if(current()) wizOfferRetry(); return; }\n', '');
  assert.notEqual(old, take('wizRunDryRun'));
  const s = screen();
  s.els.wz_tax.value = '8.25';
  const env = { $: (id) => s.els[id] ?? null, tr: trFor('en'), wiz: s.wiz, msg() {}, officePricingErrorMessage: () => '',
    callPriceJob: async (_i, mode) => { s.calls.push(mode + ':' + s.wiz.job.updated_at); return { status: 200, body: { output: {} } }; },
    wizRenderEstimateResult() {}, wizPaintRatesStale() {}, wizPaintPriceButtons() {}, wizOfferRetry() {} };
  await new Function(...Object.keys(env), `${old}\nreturn wizRunDryRun;`)(...Object.values(env))();
  assert.deepEqual(s.calls, ['dry_run:u1'], 'the typed 8.25 never reached the price');
});

test('the new words exist in en, es and fr, and are not English in es/fr', () => {
  for (const key of ['wizStepPrice', 'wizPriceRatesChanged']) {
    for (const c of ['en', 'es', 'fr']) assert.ok(typeof lang[c][key] === 'string' && lang[c][key].trim(), `${c}.${key}`);
    assert.notEqual(lang.es[key], lang.en[key]);
    assert.notEqual(lang.fr[key], lang.en[key]);
  }
  // The stale line names the two buttons by their own words in each language.
  for (const c of ['en', 'es', 'fr']) {
    assert.ok(lang[c].wizPriceRatesChanged.includes(lang[c].wizEstRerunBtn), c);
    assert.ok(lang[c].wizPriceRatesChanged.includes(lang[c].wizEstLooksRightBtn), c);
  }
});
