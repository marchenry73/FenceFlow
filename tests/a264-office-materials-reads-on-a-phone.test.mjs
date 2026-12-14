// a264 -- THE OFFICE'S MATERIALS TAB READS ON A PHONE.
//
//   node --test tests/a264-office-materials-reads-on-a-phone.test.mjs
//
// WHY THIS EXISTS. website/dashboard.html's Materials tab is two tables:
// "What to buy" (item, unit, total quantity, needed by, jobs) and "By job"
// (job, scheduled, materials status, line items). Inside
// `.scroll{overflow-x:auto}` at 390px both scrolled sideways, so the item
// name showed while how many to buy, and for which jobs, sat off screen.
// Below 640px (screen only) each row is now a card on a CSS grid, the
// headers (which sort nothing) are hidden, and the two values that need a
// word in front of them get it from data-label.
//
// WHAT IT CHECKS.
//   1. The phone block un-tables #tab-materials and places every cell
//      renderProcurement writes, id-scoped so later bare th/td rules lose.
//   2. renderProcurement's templates tag every cell, and no Materials rule
//      leaks outside the phone block (print and desktop keep the tables).
//   3. Run in a vm sandbox, renderProcurement labels a date only when there
//      is one: the phone never reads "Needed by Not scheduled".
//   4. An overdue needed-by date is red (inline, so at every width) as well
//      as suffixed "(overdue)"; on-time and unscheduled rows are not.
//      Late means a calendar day before today: a job booked for today reads
//      "(today)" in amber all day, in en/es/fr. "By job"'s Scheduled date
//      reads the same way (one shared helper), so the lists agree, and
//      "By job" sorts soonest first with unscheduled jobs last.
//   5. Both date cells are written raw now, so every text in them goes
//      through esc().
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
// Every phone-block declaration for a selector, across all the rules that
// name it (the two lists share some rules and add their own).
const bodyOf = (sel) => {
  const rs = phone.filter((x) => x.selector === sel);
  assert.ok(rs.length, `phone block has no rule for ${sel}`);
  return rs.map((r) => r.body).join(";");
};

const renderSrc = (() => {
  const i = html.indexOf("async function renderProcurement(){");
  assert.ok(i > 0, "renderProcurement not found");
  return html.slice(i, html.indexOf("\n}\n", i) + 2);
})();

const TEMPLATES = {
  materialsBuyRows: renderSrc.slice(renderSrc.indexOf("$('materialsBuyRows').innerHTML = rows.map")),
  materialsJobRows: renderSrc.slice(renderSrc.indexOf("$('materialsJobRows').innerHTML = candidates.map")),
};

test("the phone block un-tables both Materials lists", () => {
  assert.match(bodyOf("#tab-materials .scroll"), /overflow-x:visible/);
  assert.match(bodyOf("#tab-materials table"), /display:block/);
  assert.match(bodyOf("#tab-materials tbody"), /display:block/);
  assert.match(bodyOf("#tab-materials thead"), /display:none/);
  for (const id of Object.keys(TEMPLATES)) {
    assert.match(bodyOf(`#${id} tr`), /display:grid/);
    assert.match(bodyOf(`#${id} tr`), /grid-template-columns:minmax\(0,1fr\)/,
      `#${id}: the name column must be able to shrink, or a long name pushes the numbers off`);
    assert.match(bodyOf(`#${id} td`), /display:block/);
  }
});

test("every cell renderProcurement writes has a class with a grid place", () => {
  const counts = { materialsBuyRows: 5, materialsJobRows: 4 };
  for (const [id, tpl] of Object.entries(TEMPLATES)) {
    const row = tpl.slice(0, tpl.indexOf("}).join('')"));
    const cells = [...row.matchAll(/<td\b([^>]*)>/g)].map((m) => m[1]);
    assert.equal(cells.length, counts[id], `#${id}: a new column needs a place in the phone card`);
    for (const attrs of cells) {
      const cls = attrs.match(/class="([\w-]+)"/);
      assert.ok(cls, `#${id}: a <td> has no class: <td${attrs}>`);
      assert.match(bodyOf(`#${id} td.${cls[1]}`), /grid-column:/, `#${id} td.${cls[1]} has no grid place`);
    }
  }
  assert.match(bodyOf("#materialsBuyRows td[data-label]::before"), /content:attr\(data-label\)/);
  assert.match(bodyOf("#materialsJobRows td[data-label]::before"), /content:attr\(data-label\)/);
});

test("no Materials layout rule leaks outside the phone block", () => {
  const leaks = all.filter((r) => r.media !== PHONE
    && /#tab-materials|#materialsBuyRows|#materialsJobRows/.test(r.selector));
  assert.deepEqual(leaks.map((r) => `${r.media || "(top level)"} ${r.selector}`), []);
});

async function render(jobs, items, asked = [], money = true) {
  const els = {};
  const el = () => ({ innerHTML: "", style: {} });
  const T = { matColNeededBy: "Needed by", matColJobs: "Jobs", matColScheduled: "Scheduled",
    matNotScheduled: "Not scheduled", matOverdueSuffix: " (overdue)", matTodaySuffix: " (today)",
    matUntitledJob: "Untitled",
    matItemsSing: "1 item", matItemsPlur: "{0} items", matStatusNotOrdered: "Not ordered",
    matStatusOrderedNotReceived: "Ordered, not received" };
  const ctx = {
    jobs, items, Date,
    askedToCancel: (j) => asked.includes(j.sync_id), hasPerm: (p) => p === "SEE_MONEY" && money,
    $: (id) => (els[id] ||= el()),
    tr: (k, n) => (T[k] ?? k).replace("{0}", n),
    msg: (id, text, kind) => { els[id] = { text, kind }; },
    esc: (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`),
    d: (s) => (s ? new Date(s) : null),
    dateLocale: () => "en-US",
    materialsStatusLabel: (s) => (s === "ORDERED" ? T.matStatusOrderedNotReceived : T.matStatusNotOrdered),
    ensureItemsForJobs: async () => ({ failedIds: new Set() }),
  };
  vm.createContext(ctx);
  vm.runInContext(`${renderSrc}\nthis.run = renderProcurement;`, ctx);
  await ctx.run();
  return els;
}

test("a date is labelled only when there is one", async () => {
  const jobs = [
    { sync_id: "a", status: "ACCEPTED", customer_name: "Smith", scheduled_date: "2030-01-15" },
    { sync_id: "b", status: "ACCEPTED", customer_name: "Jones", scheduled_date: null },
  ];
  const items = [
    { job_sync_id: "a", description: "Post", unit: "ea", quantity: 4 },
    { job_sync_id: "b", description: "Gate", unit: "ea", quantity: 1 },
  ];
  const els = await render(jobs, items);
  const buy = els.materialsBuyRows.innerHTML.split("</tr>").filter(Boolean);
  const post = buy.find((r) => r.includes(">Post<"));
  const gate = buy.find((r) => r.includes(">Gate<"));
  assert.match(post, /<td class="mb-need" data-label="Needed by">/);
  assert.match(post, /<td class="mb-qty">4<\/td>/);
  assert.match(gate, /<td class="mb-need">Not scheduled<\/td>/);
  assert.match(gate, /<td class="mb-jobs" data-label="Jobs">Jones<\/td>/);

  const byJob = els.materialsJobRows.innerHTML.split("</tr>").filter(Boolean);
  assert.match(byJob.find((r) => r.includes("Smith")), /<td class="mj-date" data-label="Scheduled">/);
  assert.match(byJob.find((r) => r.includes("Jones")), /<td class="mj-date">Not scheduled<\/td>/);
});

// Panels were on the list for a customer who had already asked to cancel.
test("nothing is bought for a customer who asked to cancel, and the screen says so", async () => {
  const jobs = [
    { sync_id: "a", status: "ACCEPTED", customer_name: "Going", scheduled_date: null },
    { sync_id: "b", status: "ACCEPTED", customer_name: "Asked", scheduled_date: null },
  ];
  const items = [
    { job_sync_id: "a", description: "Panel", unit: "ea", quantity: 13 },
    { job_sync_id: "b", description: "Panel", unit: "ea", quantity: 13 },
  ];
  const els = await render(jobs, items, ["b"]);
  assert.match(els.materialsBuyRows.innerHTML, /<td class="mb-qty">13<\/td>/);
  assert.doesNotMatch(els.materialsBuyRows.innerHTML, /Asked/);
  assert.deepEqual(els.materialsMsg, { text: "matOnHold", kind: "info" });
  assert.match(els.materialsJobRows.innerHTML, /Asked.*alertCancelRequested/s, "still listed by job");
  assert.equal((await render(jobs, items)).materialsMsg.text, "", "nobody asked: no note");
});

// "Nothing to buy right now" was the whole answer for a sold job nobody had
// worked out the materials for.
test("a sold job with no materials list is named, not passed over", async () => {
  const job = (sync_id, customer_name, materials_status) => ({ sync_id, customer_name, materials_status, status: "ACCEPTED" });
  const items = [{ job_sync_id: "a", description: "Panel", unit: "ea", quantity: 13 }];
  const none = await render([job("b", "Bare")], []);
  assert.equal(none.materialsMsg.text, "matNoList");
  assert.notEqual(none.materialsBuyEmpty.style.display, "block", "not 'nothing to buy'");
  assert.equal((await render([job("a", "Listed"), job("b", "Bare")], items)).materialsMsg.text, "matNoList");
  assert.equal((await render([job("a", "Listed")], items)).materialsMsg.text, "");
  assert.equal((await render([job("b", "Bare", "ORDERED")], [])).materialsMsg.text, "", "ordered already");
  assert.equal((await render([job("b", "Bare")], [], ["b"])).materialsMsg.text, "matOnHold", "asked to cancel comes first");
  assert.equal((await render([job("b", "Bare")], [], [], false)).materialsMsg.text, "", "may not see prices: not given the lines");
});

// 4. A late order stands out by colour as well as by the "(overdue)" word,
//    at every width (the span carries its own style, so no media query can
//    drop it). An on-time or unscheduled row is never coloured.
test("an overdue needed-by date is red; a future or missing one is not", async () => {
  const jobs = [
    { sync_id: "a", status: "ACCEPTED", customer_name: "Late", scheduled_date: "2001-03-04T12:00:00Z" },
    { sync_id: "b", status: "ACCEPTED", customer_name: "Soon", scheduled_date: "2099-03-04T12:00:00Z" },
    { sync_id: "c", status: "ACCEPTED", customer_name: "None", scheduled_date: null },
  ];
  const items = [
    { job_sync_id: "a", description: "Rail", unit: "ea", quantity: 2 },
    { job_sync_id: "b", description: "Picket", unit: "ea", quantity: 9 },
    { job_sync_id: "c", description: "Cap", unit: "ea", quantity: 1 },
  ];
  const els = await render(jobs, items);
  const buy = els.materialsBuyRows.innerHTML.split("</tr>").filter(Boolean);
  const need = (name) => buy.find((r) => r.includes(`>${name}<`)).match(/<td class="mb-need"[^>]*>(.*?)<\/td>/)[1];
  assert.match(need("Rail"),
    /^<span class="mat-late" style="color:var\(--bad,#b3261e\);font-weight:600">[^<]+ \(overdue\)<\/span>$/);
  assert.doesNotMatch(need("Picket"), /<span|overdue|--bad/);
  assert.equal(need("Cap"), "Not scheduled");
});

// 4b. Late is counted in local calendar days, not instants. A job booked for
//     08:00 today reads "(today)" in amber all day, not "(overdue)" from 08:01;
//     only a date before today is late, and tomorrow is plain.
test("a job booked for today reads 'today', not overdue; yesterday is overdue", async () => {
  const now = new Date();
  const at = (dayOffset, h, m = 0) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, h, m).getTime();
  const jobs = [
    { sync_id: "a", status: "ACCEPTED", customer_name: "Morning", scheduled_date: at(0, 0, 0) },
    { sync_id: "b", status: "ACCEPTED", customer_name: "Night", scheduled_date: at(0, 23, 59) },
    { sync_id: "c", status: "ACCEPTED", customer_name: "Yesterday", scheduled_date: at(-1, 23, 59) },
    { sync_id: "d", status: "ACCEPTED", customer_name: "Tomorrow", scheduled_date: at(1, 0, 0) },
  ];
  const items = [
    { job_sync_id: "a", description: "Rail", unit: "ea", quantity: 2 },
    { job_sync_id: "b", description: "Post", unit: "ea", quantity: 3 },
    { job_sync_id: "c", description: "Cap", unit: "ea", quantity: 1 },
    { job_sync_id: "d", description: "Picket", unit: "ea", quantity: 9 },
  ];
  const els = await render(jobs, items);
  const buy = els.materialsBuyRows.innerHTML.split("</tr>").filter(Boolean);
  const need = (name) => buy.find((r) => r.includes(`>${name}<`)).match(/<td class="mb-need"[^>]*>(.*?)<\/td>/)[1];
  const TODAY = /^<span class="mat-today" style="color:var\(--warn,#8A5200\);font-weight:600">[^<]+ \(today\)<\/span>$/;
  assert.match(need("Rail"), TODAY);
  assert.match(need("Post"), TODAY);
  assert.match(need("Cap"), /^<span class="mat-late"[^>]*>[^<]+ \(overdue\)<\/span>$/);
  assert.doesNotMatch(need("Picket"), /<span|overdue|today/);
  // Soonest first is unchanged: yesterday, then today, then tomorrow.
  assert.deepEqual(buy.map((r) => r.match(/class="mb-item">([^<]+)</)[1]), ["Cap", "Rail", "Post", "Picket"]);

  // 4c. "By job" reads the same jobs' Scheduled dates the same way, so the
  //     two lists can never disagree about one job. It lists soonest first,
  //     like What to buy (test 4d covers unscheduled and ties).
  const byJob = els.materialsJobRows.innerHTML.split("</tr>").filter(Boolean);
  const sched = (name) => byJob.find((r) => r.includes(`>${name}<`)).match(/<td class="mj-date"[^>]*>(.*?)<\/td>/)[1];
  assert.match(sched("Morning"), TODAY);
  assert.match(sched("Night"), TODAY);
  assert.match(sched("Yesterday"), /^<span class="mat-late" style="color:var\(--bad,#b3261e\);font-weight:600">[^<]+ \(overdue\)<\/span>$/);
  assert.doesNotMatch(sched("Tomorrow"), /<span|overdue|today/);
  assert.deepEqual(byJob.map((r) => r.match(/class="mj-name">([^<]+)</)[1]), ["Yesterday", "Morning", "Night", "Tomorrow"]);
});

// 4d. "By job" is in date order, not load order, so an overdue job never sits
//     below next month's. Unscheduled jobs go last; an unreadable date counts
//     as unscheduled (in both lists, never "Invalid Date"); equal dates and
//     the unscheduled tail keep load order.
test("'By job' lists soonest first, unscheduled and unreadable dates last", async () => {
  const jobs = [
    { sync_id: "a", status: "ACCEPTED", customer_name: "NoDate1", scheduled_date: null },
    { sync_id: "b", status: "ACCEPTED", customer_name: "NextYear", scheduled_date: "2099-06-01T12:00:00Z" },
    { sync_id: "c", status: "ACCEPTED", customer_name: "Garbage", scheduled_date: "not a date" },
    { sync_id: "d", status: "ACCEPTED", customer_name: "Past", scheduled_date: "2001-03-04T12:00:00Z" },
    { sync_id: "e", status: "ACCEPTED", customer_name: "TieA", scheduled_date: "2098-01-01T12:00:00Z" },
    { sync_id: "f", status: "ACCEPTED", customer_name: "TieB", scheduled_date: "2098-01-01T12:00:00Z" },
    { sync_id: "g", status: "ACCEPTED", customer_name: "NoDate2", scheduled_date: "" },
    { sync_id: "h", status: "QUOTED", customer_name: "NotSold", scheduled_date: "2000-01-01T12:00:00Z" },
  ];
  const items = [
    { job_sync_id: "c", description: "Board", unit: "ea", quantity: 5 },
    { job_sync_id: "d", description: "Rail", unit: "ea", quantity: 2 },
  ];
  const els = await render(jobs, items);
  const byJob = els.materialsJobRows.innerHTML.split("</tr>").filter(Boolean);
  assert.deepEqual(byJob.map((r) => r.match(/class="mj-name">([^<]+)</)[1]),
    ["Past", "TieA", "TieB", "NextYear", "NoDate1", "Garbage", "NoDate2"]);
  const garbage = byJob.find((r) => r.includes(">Garbage<"));
  assert.match(garbage, /<td class="mj-date">Not scheduled<\/td>/, "an unreadable date reads as not scheduled, unlabelled");
  assert.doesNotMatch(els.materialsBuyRows.innerHTML + els.materialsJobRows.innerHTML, /Invalid Date/);
  const buy = els.materialsBuyRows.innerHTML.split("</tr>").filter(Boolean);
  assert.deepEqual(buy.map((r) => r.match(/class="mb-item">([^<]+)</)[1]), ["Rail", "Board"]);
  assert.match(buy.find((r) => r.includes(">Board<")), /<td class="mb-need">Not scheduled<\/td>/);
});

test("every office language has the 'today' word beside 'overdue'", () => {
  for (const lang of ["en", "es", "fr"]) {
    const src = readFileSync(resolve(ROOT, `website/js/i18n/${lang}.mjs`), "utf8");
    assert.match(src, /matOverdueSuffix:' \([^']+\)', matTodaySuffix:' \([^']+\)'/, `${lang} lacks matTodaySuffix`);
  }
});

// 5. Both date cells are written raw (they may hold the span), so every text
//    that reaches them must go through esc(): in the shared matDateHtml, and
//    in each cell's own "not scheduled" branch.
test("every interpolation in both date cells is escaped", () => {
  assert.match(TEMPLATES.materialsBuyRows, /<td class="mb-need"\$\{needLabel\}>\$\{neededByHtml\}<\/td>/);
  assert.match(TEMPLATES.materialsJobRows, /<td class="mj-date"\$\{dateLabel\}>\$\{scheduledHtml\}<\/td>/);
  const holesOf = (block) => [...block.matchAll(/\$\{/g)].map((m) => block.slice(m.index, m.index + 6));

  const from = renderSrc.indexOf("const matDateHtml");
  assert.ok(from > 0, "matDateHtml not found");
  const helper = renderSrc.slice(from, renderSrc.indexOf("\n  };", from));
  assert.equal(holesOf(helper).length, 2, "expected the late and today spans' text holes");
  assert.deepEqual(holesOf(helper).filter((h) => h !== "${esc("), [], "an unescaped ${...} in matDateHtml");
  // Three branches (late span, today span, later date), each one esc().
  assert.equal((helper.match(/\besc\(/g) || []).length, 3, "each date branch must escape its text");

  // Each cell is the helper or an escaped "not scheduled", nothing else.
  for (const name of ["neededByHtml", "scheduledHtml"]) {
    const line = renderSrc.slice(renderSrc.indexOf(`const ${name} =`)).split("\n")[0];
    assert.match(line, /= \S+ \? matDateHtml\([^;]+\) : esc\(tr\('matNotScheduled'\)\);$/, `${name}: ${line}`);
  }
});
