// a262 -- THE OFFICE'S JOBS LIST FITS A PHONE.
//
//   node --test tests/a262-office-jobs-list-fits-a-phone.test.mjs
//
// WHY THIS EXISTS. website/dashboard.html's Jobs tab was an eight-column
// table inside `.scroll{overflow-x:auto}`. At 390px that is a table about
// 850px wide in a ~320px box: the customer's name scrolled off the left
// before Total or Paid came into view, so a phone user could not tell whose
// money they were reading. Below 640px (screen only) each row is now a card
// placed on a CSS grid, and the header row is a wrapping strip of sort
// labels, so sorting and select-all still work.
//
// WHAT IT CHECKS.
//   1. The head stylesheet has a `screen and (max-width:640px)` block that
//      un-tables #tab-jobs and gives every cell renderJobs writes a grid
//      place, and the selectors are id-scoped so the later bare th/td
//      rules cannot win.
//   2. renderJobs tags each cell with the class the CSS places, and the
//      paid cell carries its translated label (the header is no longer
//      above it on a phone).
//   3. Print is untouched: the card block is screen-only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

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
          out.push({ media, selector: sel, body: src.slice(f.start, i) });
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
  const r = phone.find((x) => x.selector === sel);
  assert.ok(r, `phone block has no rule for ${sel}`);
  return r.body.replace(/\s+/g, "");
};

// The renderJobs template, comments and all, from its function to its end.
const renderSrc = (() => {
  const i = html.indexOf("function renderJobs(){");
  assert.ok(i > 0, "renderJobs not found");
  return html.slice(i, html.indexOf("\nfunction ", i + 10));
})();
const rowTemplate = renderSrc.slice(renderSrc.indexOf("$('jobRows').innerHTML"));

test("the phone block un-tables the Jobs list", () => {
  assert.ok(phone.length > 0, `no ${PHONE} block in the head stylesheet`);
  for (const sel of ["#tab-jobs table", "#tab-jobs thead", "#tab-jobs tbody"]) {
    assert.match(bodyOf(sel), /display:block/, `${sel} must be display:block`);
  }
  assert.match(bodyOf("#tab-jobs .scroll"), /overflow-x:visible/);
  assert.match(bodyOf("#jobRows tr"), /display:grid/);
  assert.match(bodyOf("#jobRows td"), /border:none/);
  const head = bodyOf("#tab-jobs thead tr");
  assert.match(head, /display:flex/);
  assert.match(head, /flex-wrap:wrap/, "the sort strip must wrap at 320px");
});

test("every cell renderJobs writes has a place on the card grid", () => {
  const cellClasses = ["selcol", "jc-cust", "jc-addr", "jc-status", "jc-stage", "jc-date", "jobTotalCell", "jc-paid"];
  for (const c of cellClasses) {
    assert.match(rowTemplate, new RegExp(`<td class="[^"]*\\b${c}\\b`), `renderJobs writes no td.${c}`);
    assert.match(bodyOf(`#jobRows td.${c}`), /grid-column:/, `td.${c} has no grid column`);
  }
  // Exactly eight cells, so no new column slips in without a place.
  assert.equal((rowTemplate.match(/<td\b/g) || []).length, cellClasses.length);
  // Long names and addresses wrap rather than widening the card.
  assert.match(bodyOf("#jobRows td.jc-cust"), /min-width:0/);
  assert.match(bodyOf("#jobRows td.jc-addr"), /overflow-wrap:anywhere/);
});

test("the paid sum keeps its label once the header is not above it", () => {
  assert.match(bodyOf("#jobRows td.jc-paid::before"), /content:attr\(data-label\)/);
  assert.match(rowTemplate, /class="jc-paid num" data-label="\$\{esc\(paidLabel\)\}"/);
  assert.match(renderSrc, /const paidLabel = tr\('jobColPaid'\)/);
  for (const lang of ["en", "es", "fr"]) {
    const dict = readFileSync(resolve(ROOT, `website/js/i18n/${lang}.mjs`), "utf8");
    assert.match(dict, /jobColPaid:'[^']+'/, `${lang} has no jobColPaid`);
  }
});

test("print keeps the table", () => {
  for (const r of all) {
    if (/#jobRows|#tab-jobs/.test(r.selector) && /display:(grid|block)/.test(r.body)) {
      assert.match(r.media, /screen/, `${r.selector} changes layout outside a screen-only block`);
    }
  }
});

// 13 Dec 2026: the "finish setup" badge was kept on one line by its own style,
// so one unfinished client pushed every price off a 360px phone in Spanish.
test("no badge in a jobs row is forced onto one line", () => {
  const page = readFileSync("website/dashboard.html", "utf8");
  const at = page.indexOf("$('jobRows').innerHTML=shown.map");
  const row = page.slice(at, page.indexOf(".join('')", at));
  assert.ok(row.includes("jobWizardBadge"));
  assert.doesNotMatch(row, /nowrap/);
});
