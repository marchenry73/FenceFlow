// Found by walking the New client wizard on a made-up company, 2026-12-12:
// a typed run vanished on Next, "Change Fence line" went back to Send at the
// old price, and a template list that failed to load was a dead end. Pure:
// the page's own functions, run against stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../website/dashboard.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const take = (name) => {
  const i = src.search(new RegExp(`^(async )?function ${name}\\(`, 'm'));
  assert.ok(i >= 0, `${name} is on the page`);
  return src.slice(i, src.indexOf('\n}\n', i) + 3);
};

function wizard(wiz, { templates = [], templatesError = null } = {}) {
  const said = [], patches = [], saved = [];
  const els = { wz_save_tpl: { checked: false }, wz_make_default: { checked: false }, wizNext: { disabled: false } };
  const env = {
    $: (id) => els[id] ?? null, num: (x) => Number(x) || 0, tr: (k) => k,
    msg: (_el, text, kind) => said.push([text, kind]), runs: [{ job_sync_id: 'j' }],
    wizSyncRunFieldsFromDom() {}, wizSyncSpecFromDom() {}, wizRenderStep: async () => {}, wizFenceTypeLabel: (x) => x,
    wizClose() {}, loadAll: async () => {}, wizSaveWho: async () => true, wizSaveSchedule: async () => true,
    wizSavePricing: async () => true, wizFinish: async () => true,
    wizPatchJob: async (p) => { patches.push(p); Object.assign(wiz.job, p); return {}; },
    db: { rpc: async (n, a) => n === 'my_build_templates'
      ? { data: templates, error: templatesError } : (saved.push(a.p), { data: 'new-template', error: null }) },
  };
  const names = ['wizNext', 'wizSaveRunsStep', 'wizRunPending', 'wizPriceIsStale', 'wizSaveBuild'];
  const fns = new Function('wiz', ...Object.keys(env), `${names.map(take).join('\n')}\nreturn { ${names.join(', ')} };`)(wiz, ...Object.values(env));
  return { ...fns, said, patches, saved };
}
const onRuns = (cr, more = {}) => ({ step: 3, job: { sync_id: 'j', wizard_step: 3 }, currentRun: { gates: [], ...cr }, templates: [], spec: {}, ...more });

test('a run that was typed but not added stops Next', async () => {
  for (const cr of [{ manual_linear_feet: '60' }, { points: [1, 2] }, { gates: [{ width: 4 }] }]) {
    const wiz = onRuns(cr), w = wizard(wiz);
    await w.wizNext();
    assert.equal(wiz.step, 3);
    assert.deepEqual(w.said, [['wizMsgRunNotAdded', 'err']]);
  }
});

test('an empty form, or only a name in it, does not', async () => {
  const wiz = onRuns({ label: 'Back', manual_linear_feet: '' }), w = wizard(wiz);
  await w.wizNext();
  assert.equal(wiz.step, 4);
});

test('a change that moves the price goes through the estimate, not straight to Send', async () => {
  const wiz = onRuns({}, { revisit: true, job: { sync_id: 'j', wizard_step: 7 } }), w = wizard(wiz);
  await w.wizPriceIsStale();
  assert.equal(wiz.job.wizard_step, 5, 'and a wizard closed here reopens on the estimate');
  await w.wizNext();
  assert.equal(wiz.step, 5);
  assert.equal(wiz.revisit, true, 'so the estimate still returns to Send');
});

test('a change that does not move the price still goes straight back', async () => {
  const wiz = onRuns({}, { revisit: true }), w = wizard(wiz);
  await w.wizNext();
  assert.equal(wiz.step, 7);
});

test('adding, removing and re-rating all count as moving the price, and saving it clears that', () => {
  for (const f of ['wizAddRun', 'wizRemoveRun', 'wizSavePricing']) assert.match(take(f), /await wizPriceIsStale\(\)/, f);
  assert.match(take('wizCommitEstimate'), /wiz\.priceStale = false/);
});

test('no templates at all: what was typed becomes the first one', async () => {
  const wiz = { step: 2, job: { wizard_step: 2 }, templateSyncId: null, templates: [], spec: { fence_type: 'VINYL' } };
  const w = wizard(wiz);
  assert.equal(await w.wizSaveBuild(), true);
  assert.equal(w.saved.length, 1);
  assert.equal(wiz.templateSyncId, 'new-template');
});

test('a list that had only failed to load comes back, and nothing is saved by guess', async () => {
  const blank = () => ({ step: 2, job: { wizard_step: 2 }, templateSyncId: null, templates: [], spec: {} });
  const back = wizard(blank(), { templates: [{ sync_id: 't' }] });
  assert.equal(await back.wizSaveBuild(), false);
  assert.deepEqual(back.said, [['wizMsgPickTemplate', 'err']]);
  assert.equal(back.saved.length, 0);
  const down = wizard(blank(), { templatesError: { message: 'offline' } });
  assert.equal(await down.wizSaveBuild(), false);
  assert.deepEqual(down.said, [['wizMsgTemplatesLoadFailed', 'err']]);
  assert.equal(down.saved.length, 0);
});
