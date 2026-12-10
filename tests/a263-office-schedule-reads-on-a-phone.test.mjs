// a263 -- THE OFFICE'S SCHEDULE READS ON A PHONE.
//
//   node --test tests/a263-office-schedule-reads-on-a-phone.test.mjs
//
// WHY THIS EXISTS. website/dashboard.html's Schedule tab draws seven
// columns. At 390px each is about 42px, which left 28px for a job chip:
// "Sm" of "Smith", or only the crew initials (flex:none, so they took the
// whole chip). Neither month nor week could say whose job was on which day.
// Below 640px (screen only):
//   - the month's chips are stage-coloured bars, and tapping a day with work
//     opens that day's week (calDayToWeek), not whichever job was under the
//     thumb;
//   - the week is an agenda, one full-width row per day, weekday named in
//     the row, chips big enough to tap.
//
// WHAT IT CHECKS.
//   1. The phone block exists, is screen-only and id-scoped, and does the
//      above to both views.
//   2. renderCal tags days with work (has-ev) and names the weekday in each
//      cell, and the chip / "+N more" handlers stand aside in the phone month.
//   3. calDayToWeek, run for real: lands the week on that day, refuses junk,
//      and doesn't save "week" as the preferred view.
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
  const r = phone.find((x) => x.selector === sel);
  assert.ok(r, `phone block has no rule for ${sel}`);
  return r.body;
};

const fnSrc = (name) => {
  const i = html.indexOf(`function ${name}(`);
  assert.ok(i > 0, `${name} not found`);
  return html.slice(i, html.indexOf("\n}\n", i) + 2);
};
const renderSrc = fnSrc("renderCal").replace(/^\s*\/\/.*$/gm, "");

test("the phone month draws chips as colour bars", () => {
  const ev = bodyOf("#cal:not(.week) .ev");
  assert.match(ev, /height:6px/);
  assert.match(ev, /font-size:0/, "the bar must not show a clipped name");
  assert.match(bodyOf("#cal:not(.week) .ev .who"), /display:none/);
  assert.match(bodyOf("#cal:not(.week) .day.has-ev"), /cursor:pointer/);
  assert.match(bodyOf("#cal:not(.week) .dnum .hrs"), /display:none/);
});

test("the phone week is an agenda, one day per row", () => {
  assert.match(bodyOf("#cal.week"), /grid-template-columns:minmax\(0,1fr\)/);
  assert.match(bodyOf("#cal.week .dow"), /display:none/);
  assert.match(bodyOf("#cal.week .day"), /min-height:0/, "the 190px desktop week height must go");
  assert.match(bodyOf("#cal.week .dnum .dname"), /display:inline/);
  assert.match(bodyOf("#cal.week .ev"), /font-size:13px/);
  // Hidden everywhere else, so the desktop cells don't say "Mon" twice.
  const base = all.find((r) => r.selector === ".cal .dnum .dname" && r.media === "");
  assert.ok(base && /display:none/.test(base.body), ".dname must be hidden outside the phone week");
});

test("the three summary figures sit side by side on a phone", () => {
  assert.match(bodyOf("#tab-cal .cal-sum"), /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(bodyOf("#tab-cal .cal-sum div"), /min-width:0/);
});

test("no Schedule layout change leaks into print or a desktop", () => {
  for (const r of all) {
    if (/#cal\b|#tab-cal/.test(r.selector)) {
      assert.equal(r.media, PHONE, `${r.selector} sits outside the screen-only phone block`);
    }
  }
});

test("renderCal tags days with work and names the weekday in the cell", () => {
  assert.match(renderSrc, /\(evs\.length\?' has-ev':''\)/);
  assert.match(renderSrc, /<span class="dname">'\+DOW\[cur\.getDay\(\)\]\+'<\/span>/);
  assert.match(renderSrc, /let html=DOW\.map\(/, "header row and cells must share one weekday list");
});

test("in the phone month a tap opens the day's week, not a job", () => {
  assert.match(renderSrc,
    /const phoneMonth = \(\) => !week && window\.matchMedia\('screen and \(max-width:640px\)'\)\.matches;/,
    "the JS breakpoint must match the stylesheet's");
  assert.match(renderSrc,
    /querySelectorAll\('\.cal \.day\.has-ev'\)\.forEach\(dayEl=>\s*dayEl\.addEventListener\('click',\(\)=>\{ if\(phoneMonth\(\)\) calDayToWeek\(dayEl\.dataset\.date\); \}\)\);/);
  assert.match(renderSrc, /addEventListener\('click',\(\)=>\{ if\(!phoneMonth\(\)\) showJob\(el\.dataset\.id\); \}\)/);
  assert.match(renderSrc, /\.cal \.more'\)\.forEach\(el=>\s*el\.addEventListener\('click',\(\)=>\{\s*if\(phoneMonth\(\)\) return;/);
});

test("calDayToWeek lands on that day's week without saving the view", () => {
  const src = fnSrc("calDayToWeek");
  assert.doesNotMatch(src, /localStorage/, "a tap-through must not change the saved view");
  const ctx = { calView: "month", calMonth: null, renders: 0 };
  vm.createContext(ctx);
  vm.runInContext(`${src}\nfunction renderCal(){ renders++; }`, ctx);

  ctx.calDayToWeek("2026-12-09");
  assert.equal(ctx.calView, "week");
  assert.equal(ctx.calMonth.getFullYear(), 2026);
  assert.equal(ctx.calMonth.getMonth(), 11);
  assert.equal(ctx.calMonth.getDate(), 9);
  assert.equal(ctx.renders, 1);

  for (const junk of [undefined, "", "2026-12", "x-y-z", "0-0-0"]) {
    ctx.calView = "month";
    ctx.calDayToWeek(junk);
    assert.equal(ctx.calView, "month", `junk ${JSON.stringify(junk)} must be ignored`);
  }
  assert.equal(ctx.renders, 1);
});
