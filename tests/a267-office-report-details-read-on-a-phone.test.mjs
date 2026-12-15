// a267 -- THE OFFICE'S REPORTS "DETAILED TABLES" READ ON A PHONE, IN ANY LANGUAGE.
//
//   node --test tests/a267-office-report-details-read-on-a-phone.test.mjs
//
// WHY THIS EXISTS. website/dashboard.html's Reports tab ends with a Detailed
// tables group: Crew detail (5 columns), Money owed (6) and Clock in / out
// (6). After a266 carded the Money group, these three still scrolled sideways
// at 390px, so the labor cost, the amount outstanding and each shift's cost
// sat off screen. They also wrote English into es/fr offices ("Untitled",
// "No clocked time in this period.", "Nothing outstanding.") and printed the
// stored status (ACCEPTED) where "Who owes you" says the status in words.
// renderDetailTables now writes a class on every cell and a data-label on
// every figure, and the phone block lays each row out as a card.
//
// WHAT IT CHECKS.
//   1. Exactly the six Reports tables (Money + Detailed) are phone cards.
//   2. The phone block grids every detail row with shrinkable columns.
//   3. Every <td> renderDetailTables writes has a class with a grid place.
//   4. Every figure is labelled with a real header key.
//   5. No detail-card rule leaks outside the phone block.
//   6. Run in a vm sandbox: labelled cells, translated empty states and
//      untitled name, status in words, and the CSV rows returned.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");
const i18n = Object.fromEntries(["en", "es", "fr"].map((l) =>
  [l, readFileSync(resolve(ROOT, `website/js/i18n/${l}.mjs`), "utf8")]));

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

const SRC = fnSrc("function renderDetailTables(");
function template(start) {
  const i = SRC.indexOf(start);
  assert.ok(i >= 0, `${start} not found`);
  const rest = SRC.slice(i);
  return rest.slice(0, rest.indexOf(": empty("));
}

const TEMPLATES = {
  repCrew: { tpl: template("$('repCrew').innerHTML"), cells: 5,
    labels: ["crewColJobs", "repColHours", "timeColLabor", "repColAvgPerHr"] },
  repOwed: { tpl: template("$('repOwed').innerHTML"), cells: 6,
    labels: ["repColContract", "repColPaid", "repColOutstanding", "repColDays"] },
  repTimeRows: { tpl: template("$('repTimeRows').innerHTML"), cells: 6,
    labels: ["repColIn", "repColOut", "repColHours", "repColCost"] },
};

test("exactly the six Reports tables are marked as phone cards", () => {
  const start = html.indexOf('<div id="tab-reports"');
  const tab = html.slice(start, html.indexOf("<!-- Company email.", start));
  assert.ok(tab.length > 1000, "the Reports tab markup was not found");
  const tables = [...tab.matchAll(/<table\b([^>]*)>[\s\S]*?<tbody id="(\w+)">/g)]
    .map((m) => ({ id: m[2], cards: /class="rep-cards"/.test(m[1]) }));
  assert.deepEqual(tables.filter((t) => t.cards).map((t) => t.id).sort(),
    ["arRows", "auditRows", "costingRows", ...Object.keys(TEMPLATES)].sort());
});

test("the phone block grids every detail row with shrinkable columns", () => {
  for (const id of Object.keys(TEMPLATES)) {
    const tr = bodyOf(`#${id} tr`);
    assert.match(tr, /display:grid/);
    assert.match(tr, /grid-template-columns:(minmax\(0,1fr\)|repeat\([23],minmax\(0,1fr\)\))/,
      `#${id}: the first column must be able to shrink, or a long name pushes the rest off`);
    const td = bodyOf(`#${id} td`);
    assert.match(td, /display:block/);
    assert.match(td, /min-width:0/);
    assert.match(bodyOf(`#${id} td.dt-empty`), /grid-column:1\/-1/, `#${id}: the empty message must span the card`);
  }
});

test("every cell renderDetailTables writes has a class with a grid place", () => {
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

test("every figure is labelled with a real header key", () => {
  for (const [id, { tpl, labels }] of Object.entries(TEMPLATES)) {
    for (const k of labels) {
      assert.ok(tpl.includes(`lab('${k}')`), `#${id}: ${k} is not written as a data-label`);
      assert.ok(html.includes(`data-t="${k}"`), `${k} is not a header key`);
    }
    assert.match(bodyOf(`#${id} td[data-label]::before`), /content:attr\(data-label\)/);
  }
});

test("no detail-card rule leaks outside the phone block", () => {
  const leaks = all.filter((r) => r.media !== PHONE && /#repCrew|#repOwed|#repTimeRows|\.dt-/.test(r.selector));
  assert.deepEqual(leaks.map((r) => `${r.media || "(top level)"} ${r.selector}`), []);
});

test("no English is hard-coded in the detail tables; the new keys exist in en, es and fr", () => {
  for (const s of ["'Untitled'", "No clocked time", "Nothing outstanding"]) {
    assert.ok(!SRC.includes(s), `renderDetailTables still hard-codes ${s}`);
  }
  for (const k of ["repNoClockedTimeMsg", "repNothingOwedMsg"]) {
    for (const [l, src] of Object.entries(i18n)) {
      assert.match(src, new RegExp(`\\b${k}:'`), `${k} is missing from ${l}.mjs`);
    }
  }
});

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const rowsOf = (s) => s.split("</tr>").filter((r) => r.includes("<td"));

function sandbox(over) {
  const els = {};
  const ctx = {
    $: (id) => (els[id] ||= { innerHTML: "" }),
    tr: (k) => `[${k}]`,
    esc,
    money: (n) => `$${Number(n || 0)}`,
    fmtHrs: (v, digits = 1) => (Number(v) || 0).toFixed(digits),
    jobStatusLabel: (s) => `label:${s}`,
    d: (s) => (s ? new Date(s) : null),
    dateLocale: () => "en-US",
    hoursOf: (t) => (new Date(t.ended_at) - new Date(t.started_at)) / 3600000,
    jobBySync: (sid) => (sid === "j1" ? { customer_name: "Smith" } : undefined),
    arAging: [],
    ...over,
  };
  vm.createContext(ctx);
  // The page's own rules for what a shift counts and costs (a656).
  ctx.employees = [];
  const from = html.indexOf("function breakRecorded("), to = html.indexOf("function jobBySync(");
  assert.ok(from > 0 && to > from, "the shift rules moved");
  vm.runInContext([html.slice(from, to), fnSrc("function shiftState("), fnSrc("function isPerFootShift(")].join("\n"), ctx);
  vm.runInContext(`${SRC}\nthis.run = renderDetailTables;`, ctx);
  return { ctx, els };
}

test("renderDetailTables writes labelled cards, words for status, and translated blanks", () => {
  const { ctx, els } = sandbox({
    arAging: [
      { customer_name: "", status: "ACCEPTED", contract_total: 1000, paid: 250, owed: 750, days_out: 70 },
      { customer_name: "Big", status: "", contract_total: 5000, paid: 0, owed: 5000, days_out: 3 },
    ],
  });
  const times = [
    { job_sync_id: "j1", started_at: "2026-12-01T08:00:00Z", ended_at: "2026-12-01T12:00:00Z", hourly_rate: 30 },
    { job_sync_id: "gone", started_at: "2026-12-02T08:00:00Z", ended_at: "2026-12-02T10:00:00Z", hourly_rate: 20 },
  ];
  const out = ctx.run({ Ana: { jobs: new Set(["a", "b"]), hours: 6, cost: 180 } }, times);

  const crew = rowsOf(els.repCrew.innerHTML);
  assert.equal(crew.length, 1);
  assert.match(crew[0], /<td class="dt-name">Ana<\/td>/);
  assert.match(crew[0], /<td class="num dt-cost" data-label="\[timeColLabor\]">\$180<\/td>/);
  assert.match(crew[0], /<td class="num dt-rate" data-label="\[repColAvgPerHr\]">\$30<\/td>/);

  const owed = rowsOf(els.repOwed.innerHTML);
  assert.equal(owed.length, 2);
  assert.match(owed[0], /dt-cust">Big</, "largest amount owed first");
  assert.match(owed[1], /dt-cust">\[jobUntitled\]</, "a nameless customer reads in the office's language");
  assert.match(owed[1], /dt-status"[^>]*>label:ACCEPTED</, "status in words, not ACCEPTED");
  assert.match(owed[0], /dt-status"[^>]*><\/td>/);
  assert.match(owed[1], /<td class="num dt-owed" data-label="\[repColOutstanding\]"><strong>\$750<\/strong><\/td>/);

  const clock = rowsOf(els.repTimeRows.innerHTML);
  assert.equal(clock.length, 2);
  assert.match(clock[0], /dt-job">—</, "newest shift first; a job that's gone shows a dash");
  assert.match(clock[1], /dt-job">Smith</);
  assert.match(clock[1], /<td class="num dt-hours" data-label="\[repColHours\]">4\.00<\/td>/);
  assert.match(clock[1], /<td class="num dt-cost" data-label="\[repColCost\]">\$120<\/td>/);

  assert.equal(out.crew.length, 1);
  assert.equal(out.owed.length, 2);
  assert.equal(out.times.length, 2);
});

test("empty tables show one translated message that spans the card", () => {
  const { ctx, els } = sandbox({});
  ctx.run({}, []);
  assert.match(els.repCrew.innerHTML, /<td class="dt-empty" colspan="5"[^>]*>\[repNoClockedTimeMsg\]<\/td>/);
  assert.match(els.repOwed.innerHTML, /<td class="dt-empty" colspan="6"[^>]*>\[repNothingOwedMsg\]<\/td>/);
  assert.match(els.repTimeRows.innerHTML, /<td class="dt-empty" colspan="6"[^>]*>\[repNoClockedTimeMsg\]<\/td>/);
});
