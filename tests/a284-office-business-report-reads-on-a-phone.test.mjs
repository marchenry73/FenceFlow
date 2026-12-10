// a284 -- THE OFFICE'S BUSINESS REPORT TABLES READ ON A PHONE.
//
//   node --test tests/a284-office-business-report-reads-on-a-phone.test.mjs
//
// WHY THIS EXISTS. Reports > Business report draws four tables through one
// function, bizDrawTable: Lead sources (up to 9 columns), Fence types sold (up
// to 8), Labour by worker (up to 10) and Job profitability (14). Inside
// `.scroll{overflow-x:auto}` at 390px each showed a name and hid the figure it
// was there for. Below 640px (screen only) each row is now a card: the first
// column is its title, the table's `key` figure sits beside it, and every
// other cell carries its column word in data-label. The header row stays as a
// wrapping strip of sort labels, so sorting still works.
//
// Also guards the small fix beside it: "Did each job make money?" printed the
// stored status (ACCEPTED) under the job name; it now uses jobStatusLabel().
//
// WHAT IT CHECKS.
//   1. The phone block beside #bizSection un-tables the tables, keeps the
//      header as a sort strip, grids rows with shrinkable columns, places the
//      title and key cells, and labels the rest. Nothing leaks outside it.
//   2. Run in a vm, bizDrawTable writes bt-title / bt-key / data-label as
//      promised, escapes the labels, keeps the num class on headers (no inline
//      text-align any more), and falls back to a full-width title without a key.
//   3. All four tables name a key that is one of their own columns.
//   4. The costing table's status goes through jobStatusLabel().
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");

function fnSrc(header) {
  const i = html.indexOf(header);
  assert.ok(i > 0, `${header} not found`);
  return html.slice(i, html.indexOf("\n}\n", i) + 2);
}

// The <style> block that lives inside #bizSection.
function bizCss() {
  const sec = html.indexOf('id="bizSection"');
  assert.ok(sec > 0, "#bizSection not found");
  const a = html.indexOf("<style>", sec), b = html.indexOf("</style>", a);
  assert.ok(a > sec && b > a, "#bizSection's <style> block not found");
  return html.slice(a + 7, b);
}

// Every style rule, with the at-rule preludes it sits inside joined by " & ".
function rules(css) {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, (c) => " ".repeat(c.length));
  const out = [];
  const stack = [];
  let pre = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === ";") pre = i + 1;
    else if (ch === "{") {
      stack.push({ prelude: src.slice(pre, i).trim().replace(/\s+/g, " "), start: i + 1 });
      pre = i + 1;
    } else if (ch === "}") {
      const f = stack.pop();
      if (f && !f.prelude.startsWith("@")) {
        const media = stack.map((s) => s.prelude).filter((p) => p.startsWith("@")).join(" & ");
        for (const sel of f.prelude.split(",").map((s) => s.trim())) {
          out.push({ media, selector: sel, body: src.slice(f.start, i).replace(/\s+/g, "") });
        }
      }
      pre = i + 1;
    }
  }
  return out;
}

const all = rules(bizCss());
const PHONE = "@media screen and (max-width:640px)";
const phone = all.filter((r) => r.media === PHONE);
const T = "#bizSection table.biz-table";
const bodyOf = (sel) => {
  const rs = phone.filter((x) => x.selector === sel);
  assert.ok(rs.length, `phone block has no rule for ${sel}`);
  return rs.map((r) => r.body).join(";");
};

test("the phone block turns the business report tables into cards", () => {
  assert.match(bodyOf("#bizSection .scroll"), /overflow-x:visible/);
  for (const s of [T, `${T} thead`, `${T} tbody`]) assert.match(bodyOf(s), /display:block/, s);
  // The header stays (it is how you sort), as a wrapping strip.
  assert.match(bodyOf(`${T} thead tr`), /display:flex/);
  assert.match(bodyOf(`${T} thead tr`), /flex-wrap:wrap/);
  assert.ok(!phone.some((r) => r.selector.startsWith(`${T} thead`) && /display:none/.test(r.body)),
    "the header row must not be hidden: it is the only way to sort on a phone");
  const row = bodyOf(`${T} tbody tr`);
  assert.match(row, /display:grid/);
  assert.match(row, /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/,
    "columns must be able to shrink, or a long figure pushes the rest off");
  const td = bodyOf(`${T} td`);
  for (const p of [/display:block/, /min-width:0/, /white-space:normal/, /text-align:left/]) assert.match(td, p);
  assert.match(bodyOf(`${T} td.bt-title`), /grid-column:1\/3;grid-row:1/);
  assert.match(bodyOf(`${T} td.bt-solo`), /grid-column:1\/-1/);
  assert.match(bodyOf(`${T} td.bt-key`), /grid-column:3;grid-row:1/);
  assert.match(bodyOf(`${T} td.bt-key`), /text-align:right/);
  assert.match(bodyOf(`${T} td[data-label]::before`), /content:attr\(data-label\)/);
});

test("no business card rule leaks outside the phone block (print keeps the tables)", () => {
  const leaks = all.filter((r) => r.media !== PHONE && /bt-title|bt-key|bt-solo|data-label/.test(r.selector));
  assert.deepEqual(leaks.map((r) => `${r.media || "(top level)"} ${r.selector}`), []);
  // Specific enough to beat `.biz-table td.num{text-align:right;white-space:nowrap}`.
  assert.ok(all.some((r) => r.media === "" && r.selector === ".biz-table td.num"), "base num rule moved?");
});

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function draw(spec) {
  const el = { innerHTML: "", querySelectorAll: () => [] };
  const ctx = { $: () => el, esc, tr: (k) => k, bizTableState: {} };
  vm.createContext(ctx);
  vm.runInContext(`${fnSrc("function bizDrawTable(")}\nthis.run = bizDrawTable;`, ctx);
  ctx.run("t", spec);
  return el.innerHTML;
}

const COLS = [
  { k: "who", label: "Worker", html: (r) => esc(r.name), sort: (r) => r.name },
  { k: "jobs", label: "Jobs", num: true, html: (r) => String(r.jobs), sort: (r) => r.jobs },
  { k: "hours", label: 'Paid "hours"', num: true, html: (r) => String(r.hours), sort: (r) => r.hours },
  { k: "note", label: "Note", html: () => "-" },
];
const ROWS = [{ name: "Ann", jobs: 2, hours: 9 }, { name: "Bo", jobs: 1, hours: 12 }];

test("bizDrawTable writes a title, a key figure and labelled cells", () => {
  const out = draw({ cols: COLS, rows: ROWS, sort: "hours", dir: -1, key: "hours", onRow: () => {} });
  const rows = out.slice(out.indexOf("<tbody>") + 7).split("</tr>").filter((r) => r.includes("<td"));
  assert.equal(rows.length, 2);
  // Sorted by hours, descending: Bo first.
  assert.match(rows[0], /^<tr class="click" data-br="0"><td class="bt-title">Bo<\/td>/);
  assert.match(rows[0], /<td class="num" data-label="Jobs">1<\/td>/);
  assert.match(rows[0], /<td class="num bt-key" data-label="Paid &quot;hours&quot;">12<\/td>/,
    "the key cell is labelled too, and its label is escaped");
  assert.match(rows[0], /<td data-label="Note">-<\/td>/);
  assert.ok(!/<td[^>]*bt-title[^>]*data-label/.test(out), "the title carries no label");
  // Headers: num is a class now, never an inline style the phone rule can't beat.
  assert.ok(!/<th[^>]*style=/.test(out), "a header carries an inline style");
  assert.match(out, /<th class="sortable num" tabindex="0" data-bs="jobs" aria-sort="none">Jobs/);
  assert.match(out, /<th class="sortable num" tabindex="0" data-bs="hours" aria-sort="descending">/);
  assert.match(out, /<th>Note<\/th>/, "a plain header gets no empty class");
});

test("without a key (or a key on the first column) the title spans the card", () => {
  for (const key of [undefined, "nope", "who"]) {
    const out = draw({ cols: COLS, rows: ROWS, sort: "who", key });
    assert.match(out, /<td class="bt-title bt-solo">Ann<\/td>/, `key=${key}`);
    assert.ok(!out.includes("bt-key"), `key=${key}`);
  }
});

test("all four business tables name one of their own columns as the key", () => {
  const src = fnSrc("async function bizRender(");
  const want = { bizSourceTable: "won", bizTypeTable: "feet", bizLabourTable: "hours", bizProfitTable: "profit" };
  for (const [id, key] of Object.entries(want)) {
    const call = src.match(new RegExp(`bizDrawTable\\('${id}', \\{[^\\n]*`));
    assert.ok(call, `${id} is not drawn by bizDrawTable`);
    assert.ok(call[0].includes(`key: '${key}'`), `${id} should key on ${key}`);
    // The key column is defined in that section, always (not only with money/pay).
    const sec = src.slice(src.lastIndexOf("const cols = [", call.index), call.index);
    const base = sec.slice(0, sec.indexOf("];"));
    assert.ok(base.includes(`k: '${key}'`), `${id}: column '${key}' must be in the always-present columns`);
  }
});

test("'Did each job make money?' shows the status in words", () => {
  const src = fnSrc("function renderCosting(");
  assert.ok(src.includes("jobStatusLabel(r.status)"), "the costing card must name the status");
  assert.ok(!src.includes("esc(r.status||'')"), "the raw stored status is back");
});
