// a300 -- THE OFFICE JOB SHEET SHOWS THE PUNCH LIST AND THE CHANGE ORDERS ONCE.
//
//   node --test tests/a300-job-sheet-shows-each-list-once.test.mjs
//
// WHY THIS EXISTS. Since 22 Oct 2026 the job sheet has had #panelPunch (add,
// tick off, reopen) and #panelChangeOrders (feet, signed, "not in the total",
// hidden from people who can't see money, "could not be read" on a failed
// read), both drawn by renderJobExtras() from a per-job read. The older
// read-only copies below Expenses (#jobPunch, #jobOrders, drawn from the
// page-wide arrays) were never taken out, so every job showed both lists
// twice, under "Punch List" and "Change orders" and again under "Punch List"
// and "Change Orders". The old change-order copy also skipped the money check
// and the failed-read note.
//
// WHAT IT CHECKS.
//   1. The sheet has exactly one Punch List heading and one Change orders
//      heading, and no #jobPunch / #jobOrders (markup or code), with a planted
//      duplicate caught.
//   2. The keys only the old copies used are gone from en/es/fr, and nothing
//      still asks for them.
//   3. renderJobExtras, run for real: a resolved item says "Resolved" in the
//      office's language as a chip (no bare tick), for an editor and for a
//      read-only viewer; an open item carries no chip; outstanding items come
//      first; the description is escaped.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8").split("\r\n").join("\n");
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/<!--[\s\S]*?-->/g, "");

const lang = {};
for (const c of ["en", "es", "fr"]) {
  lang[c] = (await import(pathToFileURL(resolve(ROOT, `website/js/i18n/${c}.mjs`)).href)).default;
}

const headings = (src, key) => (code(src).match(new RegExp(`<h2[^>]*data-t="${key}"`, "g")) || []).length;

test("the job sheet has one Punch List and one Change orders panel", () => {
  assert.equal(headings(html, "jobSecPunch"), 1, "one Punch List heading");
  assert.equal(headings(html, "jobSecChangeOrders"), 1, "one Change orders heading");
  assert.equal(headings(html, "jobSecOrders"), 0, "the old 'Change Orders' heading is gone");
  for (const id of ["jobPunch", "jobOrders"]) {
    assert.doesNotMatch(code(html), new RegExp(`id="${id}"`), `#${id} is gone from the markup`);
    assert.doesNotMatch(code(html), new RegExp(`\\$\\('${id}'\\)`), `nothing draws into #${id}`);
  }
  // Positive control: putting the old copy back is caught.
  const planted = html.replace('<div class="panel" id="panelReady">',
    '<div class="panel"><h2 data-t="jobSecPunch">Punch List</h2><div id="jobPunch"></div></div>\n<div class="panel" id="panelReady">');
  assert.equal(headings(planted, "jobSecPunch"), 2, "sanity: a planted duplicate is counted");
});

test("the keys only the old copies used are gone, and nothing asks for them", () => {
  for (const key of ["jobSecOrders", "jobPunchOpen", "jobPunchEmpty", "jobCoEmpty"]) {
    for (const c of ["en", "es", "fr"]) assert.equal(lang[c][key], undefined, `${c} still has ${key}`);
    assert.doesNotMatch(html, new RegExp(`\\b${key}\\b`), `dashboard.html still names ${key}`);
  }
  for (const key of ["jobSecPunch", "jobSecChangeOrders", "jobPunchResolved", "jobPunchNone", "jobCoNone", "jobCoUnread"]) {
    for (const c of ["en", "es", "fr"]) assert.ok(lang[c][key], `${c} is missing ${key}`);
  }
});

const head = "function renderJobExtras(){";
const at = html.indexOf(head);
assert.ok(at >= 0, `missing: ${head}`);
const fnSrc = html.slice(at, html.indexOf("\n}\n", at)) + "\n}";

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const stateChip = (state, label) => `<span class="pill st st-${state}">${esc(label)}</span>`;

function render(c, editor) {
  const els = {};
  const $ = (id) => (els[id] ||= { innerHTML: "", style: {}, querySelectorAll: () => [] });
  const tr = (key, ...args) => {
    let n = 0;
    return (lang[c][key] || "").replace(/%s/g, (m) => (n < args.length ? String(args[n++]) : m));
  };
  const jobExtras = {
    punch: [
      { sync_id: "p1", description: "Rehang <gate>", resolved: true },
      { sync_id: "p2", description: "Pick up offcuts", resolved: false },
    ],
    orders: [],
    ordersUnread: false,
  };
  new Function("$", "jobExtras", "tr", "esc", "stateChip", "canEdit", "canSeeMoney", "money",
    `${fnSrc}\nrenderJobExtras();`)($, jobExtras, tr, esc, stateChip, () => editor, () => true, (v) => `$${v}`);
  return els.punchRows.innerHTML;
}

test("a resolved punch item says so in words, for editors and read-only viewers", () => {
  for (const c of ["en", "es", "fr"]) {
    for (const editor of [true, false]) {
      const out = render(c, editor);
      const rows = out.split('<div class="li-row"').slice(1);
      assert.equal(rows.length, 2, `${c}: two rows`);
      assert.match(rows[0], /Pick up offcuts/, `${c}: the open item comes first`);
      assert.doesNotMatch(rows[0], /class="pill/, `${c}: an open item carries no chip`);
      assert.match(rows[1], /Rehang &lt;gate&gt;/, `${c}: the description is escaped`);
      assert.ok(rows[1].includes(`<span class="pill st st-ready">${esc(lang[c].jobPunchResolved)}</span>`),
        `${c} (editor=${editor}): the done item has a "${lang[c].jobPunchResolved}" chip`);
      assert.doesNotMatch(out, /✓/, `${c}: no bare tick`);
      assert.equal(/data-punch=/.test(out), editor, `${c}: Done/Reopen buttons only for an editor`);
    }
  }
});
