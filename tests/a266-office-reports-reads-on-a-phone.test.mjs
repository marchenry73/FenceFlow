// a266 -- THE OFFICE'S REPORTS MONEY TABLES READ ON A PHONE.
//
//   node --test tests/a266-office-reports-reads-on-a-phone.test.mjs
//
// WHY THIS EXISTS. website/dashboard.html's Reports tab (#tab-reports) opens
// on its Money group, which holds three wide tables: "Did each job make
// money?" (9 columns), "Changes to money" (6) and "Who owes you" (7). Inside
// `.scroll{overflow-x:auto}` at 390px each scrolled sideways: the costing
// table showed a job name and hid its profit, and "Who owes you" hid the
// amount owed and the reminder button. Below 640px (screen only) each row of
// a `table.rep-cards` is now a card on a CSS grid, the header row is hidden,
// and each figure gets its column word from data-label. The filter panel,
// about 280px tall on a phone, also stops being sticky there.
//
// WHAT IT CHECKS.
//   1. The three Money tables are marked as cards (a267 owns the full list).
//   2. The phone block un-tables them, grids every row with shrinkable
//      columns, and un-sticks the filters.
//   3. Every <td> each renderer writes has a class with a grid place.
//   4. Every figure is labelled, and an empty reminder cell is hidden.
//   5. No Reports card rule leaks outside the phone block.
//   6. Run in a vm sandbox, renderAging and renderAudit write the cells.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");

function headCss(src) {
  const head = src.slice(0, src.indexOf("</head>"));
  const m = head.match(/<style>([\s\S]*?)<\/style>/);
  return m ? m[1] : "";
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

const all = rules(headCss(html));
const PHONE = "@media screen and (max-width:640px)";
const phone = all.filter((r) => r.media === PHONE);
const bodyOf = (sel) => {
  const rs = phone.filter((x) => x.selector === sel);
  assert.ok(rs.length, `phone block has no rule for ${sel}`);
  return rs.map((r) => r.body).join(";");
};

function fnSrc(header) {
  const i = html.indexOf(header);
  assert.ok(i > 0, `${header} not found`);
  return html.slice(i, html.indexOf("\n}\n", i) + 2);
}

function template(src, start) {
  const i = src.indexOf(start);
  assert.ok(i >= 0, `${start} not found`);
  const rest = src.slice(i);
  return rest.slice(0, rest.indexOf("}).join('')"));
}

const TEMPLATES = {
  costingRows: { tpl: template(fnSrc("function renderCosting("), "$('costingRows').innerHTML = jobCosting.map"), cells: 9 },
  auditRows: { tpl: template(fnSrc("function renderAudit("), "$('auditRows').innerHTML = auditTrail.map"), cells: 6 },
  arRows: { tpl: template(fnSrc("function renderAging("), "$('arRows').innerHTML = arAging.map"), cells: 7 },
};

// a267 owns the full list (it added the Detailed tables group); this test
// only insists the three Money tables stay among them.
test("the three Money tables are marked as phone cards", () => {
  const start = html.indexOf('<div id="tab-reports"');
  const tab = html.slice(start, html.indexOf("<!-- Company email.", start));
  assert.ok(tab.length > 1000, "the Reports tab markup was not found");
  const tables = [...tab.matchAll(/<table\b([^>]*)>[\s\S]*?<tbody id="(\w+)">/g)]
    .map((m) => ({ id: m[2], cards: /class="rep-cards"/.test(m[1]) }));
  const cards = tables.filter((t) => t.cards).map((t) => t.id);
  for (const id of Object.keys(TEMPLATES)) assert.ok(cards.includes(id), `#${id} is not a phone card`);
});

test("the phone block un-tables the cards, grids every row and un-sticks the filters", () => {
  assert.match(bodyOf("#tab-reports .filters"), /position:static/);
  assert.match(bodyOf("#tab-reports table.rep-cards"), /display:block/);
  assert.match(bodyOf("#tab-reports table.rep-cards tbody"), /display:block/);
  assert.match(bodyOf("#tab-reports table.rep-cards thead"), /display:none/);
  for (const id of Object.keys(TEMPLATES)) {
    const tr = bodyOf(`#${id} tr`);
    assert.match(tr, /display:grid/);
    assert.match(tr, /grid-template-columns:(minmax\(0,1fr\)|repeat\([23],minmax\(0,1fr\)\))/,
      `#${id}: the first column must be able to shrink, or a long name pushes the rest off`);
    const td = bodyOf(`#${id} td`);
    assert.match(td, /display:block/);
    assert.match(td, /min-width:0/);
  }
});

test("every cell each renderer writes has a class with a grid place", () => {
  for (const [id, { tpl, cells }] of Object.entries(TEMPLATES)) {
    const tds = [...tpl.matchAll(/<td\b([^>]*)>/g)].map((m) => m[1]);
    assert.equal(tds.length, cells, `#${id}: a new column needs a place in the phone card`);
    for (const attrs of tds) {
      const cls = attrs.match(/class="(?:num )?([\w-]+)/);
      assert.ok(cls, `#${id}: a <td> has no class: <td${attrs}>`);
      assert.match(bodyOf(`#${id} td.${cls[1]}`), /grid-column:/, `#${id} td.${cls[1]} has no grid place`);
    }
  }
});

test("every figure on a phone card is labelled; an empty reminder cell is hidden", () => {
  const want = {
    costingRows: ["repColQuoted", "repColCollected", "repColCosts", "repColProfit", "repColMargin",
      "repColCash", "repColHours", "repColLaborVsPriced"],
    auditRows: ["repColFrom", "repColTo"],
    arRows: ["repColContract", "repColPaid", "repColOwed", "repColDays"],
  };
  for (const [id, keys] of Object.entries(want)) {
    for (const k of keys) {
      assert.ok(TEMPLATES[id].tpl.includes(`lab('${k}')`), `#${id}: ${k} is not written as a data-label`);
    }
    assert.match(bodyOf(`#${id} td[data-label]::before`), /content:attr\(data-label\)/);
  }
  // Each label key is a real translation key (the headers use the same ones).
  for (const k of Object.values(want).flat()) {
    assert.ok(html.includes(`data-t="${k}"`), `${k} is not a header key`);
  }
  assert.match(bodyOf("#arRows td.ar-act:empty"), /display:none/);
});

test("no Reports card rule leaks outside the phone block", () => {
  const leaks = all.filter((r) => r.media !== PHONE
    && /\.rep-cards|#costingRows|#auditRows|#arRows/.test(r.selector));
  assert.deepEqual(leaks.map((r) => `${r.media || "(top level)"} ${r.selector}`), []);
});

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const rowsOf = (s) => s.split("</tr>").filter((r) => r.includes("<td"));

test("renderAging writes labelled cells and an empty reminder cell when there is no contact", () => {
  const els = {};
  const ctx = {
    $: (id) => (els[id] ||= { innerHTML: "", textContent: "", style: {} }),
    tr: (k) => ({ repColContract: "Contract", repColPaid: "Paid", repColOwed: "Owed", repColDays: "Days",
      repChaseTextBtn: "Text" }[k] ?? k),
    esc,
    money: (n) => `$${Number(n || 0)}`,
    hasAdvancedReports: () => true,
    onlyVisibleRows: (rows) => rows,
    jobs: [],
    canUseMail: false,
    parseAddressList: () => ({ ok: [] }),
    jobStatusLabel: (s) => s,
    document: { querySelectorAll: () => [] },
    arAging: [
      { customer_name: "Smith", status: "ACCEPTED", contract_total: 1000, paid: 250, owed: 750, days_out: 70,
        bucket: "60", phone: "555" },
      { customer_name: "Jones", status: "", contract_total: 500, paid: 0, owed: 500, days_out: 3, bucket: "current" },
    ],
  };
  vm.createContext(ctx);
  vm.runInContext(`${fnSrc("function renderAging(")}\nthis.run = renderAging;`, ctx);
  ctx.run();
  const rows = rowsOf(els.arRows.innerHTML);
  assert.equal(rows.length, 2);
  assert.match(rows[0], /<td class="num ar-owed" data-label="Owed" style="[^"]*"\>\$750<\/td>/);
  assert.match(rows[0], /<td class="ar-days" data-label="Days"/);
  assert.match(rows[0], /data-arsms="555"/);
  assert.match(rows[1], /<td class="ar-act"><\/td>/, "no phone or email: the cell must be empty so :empty hides it");
});

test("renderAudit writes labelled From and To cells", () => {
  const els = {};
  const ctx = {
    $: (id) => (els[id] ||= { innerHTML: "", textContent: "" }),
    tr: (k) => ({ repColFrom: "From", repColTo: "To" }[k] ?? k),
    esc,
    day: () => "Jan 9",
    auditTableLabel: () => "Payment",
    auditFieldLabel: () => "Amount",
    auditTrail: [{ at: "x", actor_email: "a@b.c", table_name: "payments", field: "amount", old_value: null, new_value: 50 }],
  };
  vm.createContext(ctx);
  vm.runInContext(`${fnSrc("function renderAudit(")}\nthis.run = renderAudit;`, ctx);
  ctx.run();
  const rows = rowsOf(els.auditRows.innerHTML);
  assert.equal(rows.length, 1);
  assert.match(rows[0], /<td class="au-from" data-label="From" style="color:var\(--muted\)">—<\/td>/);
  assert.match(rows[0], /<td class="au-to" data-label="To"><b>50<\/b><\/td>/);
});
