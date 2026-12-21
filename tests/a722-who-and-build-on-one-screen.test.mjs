// Plan item S3 piece 2 (2026-12-21): the office's New client wizard asked for
// the customer on one screen and the build (template, fence type, height,
// gate) on the next. They are one "Who & build" screen now: five steps shown.
// The stored jobs.wizard_step keeps counting seven (live jobs are paused at 2),
// so 1 and 2 both open the one screen. What must hold:
//   - a redraw asked for by the build half (a template picked, the fence type
//     changed) leaves the customer boxes alone, also what they were filled
//     with, or wizSaveEdited would send none of what was typed;
//   - Next saves the customer, then the build, then goes to the fence line;
//     a build that is refused keeps the screen;
//   - a copy's first screen is Who only (its build comes from the job copied);
//   - a "Change" visit from Send does not save an untouched build again.
// Pure: the page's own functions against stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../website/dashboard.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const take = (name, from = src) => {
  const i = from.search(new RegExp(`^(async )?function ${name}\\(`, 'm'));
  assert.ok(i >= 0, `${name} is on the page`);
  return from.slice(i, from.indexOf('\n}\n', i) + 3);
};
const lang = {};
for (const c of ['en', 'es', 'fr']) {
  lang[c] = (await import(new URL(`../website/js/i18n/${c}.mjs`, import.meta.url).href)).default;
}

/** wizRenderStep on a made-up page: counts what it draws. */
function page(wiz, { renderSrc = take('wizRenderStep') } = {}) {
  const drew = { who: 0, build: 0, templates: 0, wiredBuild: 0 };
  const customer = { type: 'text', value: '', filledWith: undefined };
  const els = { wizRail: {}, wizMsg: {}, wizBack: { style: {} }, wizNext: { style: {} }, toasts: { children: [] } };
  els.wizBody = {
    _html: '',
    get innerHTML() { return this._html; },
    set innerHTML(v) {
      this._html = v;
      // What the browser would do: the box is new, and so is the build half.
      if (v.includes('id="wizBuildPart"')) els.wizBuildPart = { innerHTML: '', addEventListener() {} };
      else delete els.wizBuildPart;
      if (v.includes('WHO')) { customer.value = (wiz.job && wiz.job.customer_name) || ''; delete customer.filledWith; }
    },
    insertAdjacentHTML() {},
    querySelectorAll: () => (els.wizBody._html.includes('WHO') ? [customer] : []),
  };
  const env = {
    $: (id) => els[id] ?? null, wiz,
    wizRailHtml: () => '', wizPaintFrame() {},
    wizLoadTemplates: async () => { drew.templates++; wiz.templates = [{ sync_id: 't' }]; },
    wizStepWhoHtml: () => { drew.who++; return '<div>WHO</div>'; },
    wizWireWho() {},
    wizStepBuildHtml: () => { drew.build++; return 'BUILD'; },
    wizWireBuild() { drew.wiredBuild++; },
    wizStepRunsHtml: () => 'RUNS', wizWireRuns() {}, wizStepPricingHtml: () => '', wizWirePricing() {},
    wizStepEstimateHtml: () => '', wizWatchRates() {}, wizStepScheduleHtml: () => '', wizStepSendHtml: () => '',
    wizWireSend() {}, wizNoteNoMaterials() {}, wizRunDryRun: async () => {}, console,
  };
  const render = new Function(...Object.keys(env), `${renderSrc}\nreturn wizRenderStep;`)(...Object.values(env));
  return { render, drew, customer, els };
}
const fresh = (more = {}) => ({ step: 1, job: null, templates: [], spec: {}, copyOf: null, revisit: false, ...more });

test('a new client: one screen with the customer and the build, templates read for it', async () => {
  const wiz = fresh(), p = page(wiz);
  await p.render();
  assert.deepEqual([wiz.step, wiz.buildShown, p.drew.who, p.drew.build, p.drew.templates], [1, true, 1, 1, 1]);
  assert.ok(p.els.wizBuildPart, 'the build half has its own box');
  assert.equal(p.customer.filledWith, '');
});

test('a template picked after typing a name redraws the build half only; the typed name stays an edit', async () => {
  const wiz = fresh(), p = page(wiz);
  await p.render();
  p.customer.value = 'Ann Typed';
  await p.render();   // what wizPickTemplate and the fence-type box ask for
  assert.deepEqual([p.drew.who, p.drew.build, p.drew.wiredBuild], [1, 2, 2]);
  assert.equal(p.customer.value, 'Ann Typed');
  assert.equal(p.customer.filledWith, '', 'still seen as typed, so Next sends it');
});

test('CANARY: without the half redraw, picking a template throws away the typed name', async () => {
  const full = take('wizRenderStep').replace(/  if\(wiz\.step === 1 && wiz\.drawn === 1[\s\S]*?\n  \}\n/, '');
  assert.notEqual(full, take('wizRenderStep'));
  const wiz = fresh(), p = page(wiz, { renderSrc: full });
  await p.render();
  p.customer.value = 'Ann Typed';
  await p.render();
  assert.deepEqual([p.drew.who, p.customer.value], [2, ''], 'the whole screen was drawn again from the row');
});

test('a job paused at the build (stored 2), or Back from the fence line, opens the one screen', async () => {
  const wiz = fresh({ step: 2, job: { customer_name: 'Bo', wizard_step: 2 } }), p = page(wiz);
  await p.render();
  assert.deepEqual([wiz.step, wiz.buildShown, p.drew.who, p.drew.build], [1, true, 1, 1]);
  assert.equal(p.customer.filledWith, 'Bo');
});

test("a copy's first screen is Who only and reads no templates; once copied the build shows too", async () => {
  const wiz = fresh({ copyOf: { sync_id: 'src' } }), p = page(wiz);
  await p.render();
  assert.deepEqual([wiz.buildShown, p.drew.build, p.drew.templates], [false, 0, 0]);
  assert.ok(!p.els.wizBuildPart);
  // Back from the fence line, after the copy went in.
  wiz.copied = true; wiz.step = 2; wiz.drawn = 3;
  await p.render();
  assert.deepEqual([wiz.step, wiz.buildShown, p.drew.build, p.drew.templates], [1, true, 1, 1]);
});

test('"Change" from Send draws the whole screen, and starts untouched', async () => {
  const wiz = fresh({ job: { customer_name: 'Cy' } }), p = page(wiz);
  await p.render();
  wiz.step = 7; await p.render();
  wiz.buildTouched = true;
  wiz.step = 1; wiz.revisit = true; await p.render();
  assert.deepEqual([p.drew.who, wiz.buildTouched, wiz.drawn], [2, false, 1]);
});

/** wizNext on stand-ins: which savers ran and where it went. */
function next(wiz, { buildOk = true } = {}) {
  const ran = [];
  const env = {
    $: () => ({ disabled: false }), wiz,
    wizSaveWho: async () => (ran.push('who'), true),
    wizCopyFence: async () => (ran.push('copy'), true),
    wizSaveBuild: async () => (ran.push('build'), buildOk),
    wizSaveRunsStep: async () => true, wizSavePricing: async () => true, wizSaveSchedule: async () => true,
    wizFinish: async () => true, outOfRange: () => false, wizClose() {}, loadAll: async () => {},
    wizRenderStep: async () => ran.push('render ' + wiz.step),
  };
  return { press: new Function(...Object.keys(env), `${take('wizNext')}\nreturn wizNext;`)(...Object.values(env)), ran };
}

test('Next: customer, then build, then the fence line', async () => {
  const wiz = fresh({ buildShown: true }), n = next(wiz);
  await n.press();
  assert.deepEqual(n.ran, ['who', 'build', 'render 3']);
});

test('a refused build keeps the screen', async () => {
  const wiz = fresh({ buildShown: true }), n = next(wiz, { buildOk: false });
  await n.press();
  assert.deepEqual([n.ran, wiz.step], [['who', 'build'], 1]);
});

test('a copy saves the customer and its fence, no build', async () => {
  const wiz = fresh({ copyOf: { sync_id: 'src' }, buildShown: false }), n = next(wiz);
  await n.press();
  assert.deepEqual(n.ran, ['who', 'copy', 'render 3']);
});

test('a "Change" visit: an untouched build is not saved again; a touched one is', async () => {
  const quiet = fresh({ buildShown: true, revisit: true, job: {} }), a = next(quiet);
  await a.press();
  assert.deepEqual([a.ran, quiet.step], [['who', 'render 7'], 7]);
  const touched = fresh({ buildShown: true, revisit: true, buildTouched: true, job: {} }), b = next(touched);
  await b.press();
  assert.deepEqual(b.ran, ['who', 'build', 'render 7']);
});

test('a template picked counts as touching the build', () => {
  assert.match(take('wizPickTemplate'), /wiz\.buildTouched = true;\s*wizRenderStep\(\);/);
});

test('the new step name exists in en, es and fr, and is not English in es/fr', () => {
  for (const c of ['en', 'es', 'fr']) assert.ok(lang[c].wizStepWhoBuild?.trim(), c);
  assert.notEqual(lang.es.wizStepWhoBuild, lang.en.wizStepWhoBuild);
  assert.notEqual(lang.fr.wizStepWhoBuild, lang.en.wizStepWhoBuild);
});
