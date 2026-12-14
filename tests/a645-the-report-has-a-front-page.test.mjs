/* The Reports front page (website/js/lib/report-face.mjs): the sentences and the
   statement are made from the figures handed in, and no amount reaches a login
   that may not see money. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { soldCosts, profitStatement, keyPoints, statementHtml, mastheadHtml, pageRule } from '../website/js/lib/report-face.mjs';

const fx = { tr: (k, ...a) => [k, ...a].join('|'), esc: s => String(s).replace(/</g, '&lt;'), money: v => '$' + Number(v).toFixed(2) };
const row = (q, m, l, o) => ({ quoted: q, material_cost: m, labour_cost: l, other_cost: o, projected_profit: q - m - l - o });

test('the statement adds up, line by line', () => {
  const s = profitStatement([row(1000, 400, 200, 50), row('500', '100', '50', null)]);
  assert.deepEqual(s, { contract: 1500, material: 500, labour: 250, other: 50, profit: 700, jobs: 2 });
  const html = statementHtml(s, fx);
  assert.ok(html.includes('($500.00)') && html.includes('47%') && html.includes('class="total"'));
});

test('no statement rather than a wrong one', () => {
  assert.equal(profitStatement([]), null);
  assert.equal(profitStatement([row(0, 10, 0, 0)]), null);
  assert.equal(profitStatement([{ ...row(1000, 400, 0, 0), projected_profit: 900 }]), null, 'the lines do not add up to the profit');
  assert.equal(statementHtml(null, fx), '');
});

test('a loss is said as one', () => {
  const s = profitStatement([row(1000, 900, 300, 0)]);
  assert.ok(keyPoints({ seeMoney: true, collected: 0, statement: s }, fx).some(p => p.tone === 'bad' && p.head === 'rfProfitLoss|$200.00'));
  assert.ok(statementHtml(s, fx).includes('total loss'));
});

test('the sentences compare only when there is something to compare with', () => {
  const head = v => keyPoints({ seeMoney: true, ...v }, fx)[0];
  assert.deepEqual([head({ collected: 120, prevCollected: 100 }).head, head({ collected: 80, prevCollected: 100 }).tone], ['rfCollectedUp|20%', 'bad']);
  assert.equal(head({ collected: 120, prevCollected: 0 }).body, 'rfCollectedNoPrev');
  assert.equal(head({ collected: 120, prevCollected: null }).head, 'rfCollectedOnly|$120.00');
  assert.equal(head({ collected: 0, prevCollected: null }).body, 'rfCollectedNone');
});

test('a login that may not see money is given no amount', () => {
  const pts = keyPoints({ seeMoney: false, collected: 99, prevCollected: 10, delivered: 4, wonOfDelivered: 1,
    statement: profitStatement([row(1000, 1, 1, 1)]) }, fx);
  assert.deepEqual(pts.map(p => p.head), ['rfWon|1|4']);
});

test('the heading and the printed foot cannot carry markup', () => {
  assert.ok(!mastheadHtml({ company: '<b>Acme', period: 'x' }, fx).includes('<b>'));
  const rule = pageRule('A "B" </style><script>', 'Report', 'Page');
  assert.ok(!rule.includes('<') && rule.includes('\\"B\\"') && rule.includes('counter(pages)'));
});

test('the page builds the statement only for money on the plan that has it, and every word has three languages', () => {
  const page = readFileSync('website/dashboard.html', 'utf8');
  assert.ok(page.includes('statement: hasAdvancedReports() && heroMoney ? profitStatement(costingIn) : null'));
  const used = new Set([...(readFileSync('website/js/lib/report-face.mjs', 'utf8') + page).matchAll(/'(rf[A-Z]\w+)'|data-t="(rf[A-Z]\w+)"/g)].map(m => m[1] || m[2]));
  assert.ok(used.size > 25);
  for (const l of ['en', 'es', 'fr']) {
    const text = readFileSync(`website/js/i18n/${l}.mjs`, 'utf8');
    for (const k of used) assert.ok(text.includes(`    ${k}:'`), `${l} ${k}`);
  }
});

test('a month on the chart is named after itself, not the one before', () => {
  const page = readFileSync('website/dashboard.html', 'utf8');
  assert.ok(!page.includes("new Date(k+'-01')"), 'a bare date is midnight UTC: still last month in America');
  assert.equal(page.split("new Date(k+'-01T12:00')").length - 1, 2);
  assert.equal(new Date('2026-09-01T12:00').getMonth(), 8);
});

test('only sales are profit: not an unsigned quote, not a cancelled job at full price', () => {
  const row = id => ({ job_sync_id: id, quoted: 1000, material_cost: 300, labour_cost: 100, other_cost: 0, projected_profit: 600 });
  const jobs = [{ sync_id: 'won', status: 'ACCEPTED' }, { sync_id: 'quote', status: 'SENT' },
    { sync_id: 'off', status: 'ACCEPTED', cancelled_at: 'x' },
    { sync_id: 'kept', status: 'ACCEPTED', cancelled_at: 'x', materials_ordered_at: 'y', kept: 250 }];
  const out = soldCosts(['won', 'quote', 'off', 'kept', 'elsewhere'].map(row), jobs,
    { isWonJob: j => !!j && !j.cancelled_at && j.status === 'ACCEPTED', keptOf: j => j.kept });
  assert.deepEqual(out.map(r => [r.job_sync_id, r.quoted, r.projected_profit]), [['won', 1000, 600], ['kept', 250, -150]]);
  assert.equal(profitStatement(out).profit, 450, 'and the statement still adds up');
});
