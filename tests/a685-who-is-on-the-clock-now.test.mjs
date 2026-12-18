// WHO IS ON THE CLOCK NOW.
//
// A shift reached the cloud only when it ended, so the office could not see who
// was working, and two phones could have the same person on the clock.
// supabase_r117 is READ here, not run on Postgres. The page's own functions run.
//   node --test tests/a685-who-is-on-the-clock-now.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load, src, loadTL } from "./a27-pricelist-lib.mjs";

const r117 = readFileSync(new URL("../supabase_r117_who_is_on_the_clock.sql", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const NOW = Date.parse("2026-12-16T15:00:00Z");
const row = (over) => ({ shift_sync_id: "s1", employee_sync_id: "ana", employee_name: "Ana", job_sync_id: "j1",
  job_name: "Smith", started_at: "2026-12-16T11:48:00Z", seen_at: "2026-12-16T14:55:00Z", ...over });

function office({ may = true, answer = { data: [], error: null } } = {}) {
  const els = {}, asked = [];
  const $ = (id) => (els[id] ??= { style: {}, innerHTML: "" });
  const page = load(["loadWorkingNow", "workingNowHtml"], {
    $, canCorrectTime: () => may, d: (v) => new Date(v), dateLocale: () => "en-US",
    esc: (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;"),
    tr: (k, ...a) => [k, ...a].join("|"),
    db: { rpc: async (name) => { asked.push(name); if (answer instanceof Error) throw answer; return answer; } },
  });
  return { page, $, els, asked };
}

test("each running clock shows the person, the job and how long", () => {
  const html = office().page.workingNowHtml([row()], NOW);
  assert.match(html, /Ana/);
  assert.match(html, /Smith/);
  assert.match(html, /workNowFor\|3\|12/);
  assert.doesNotMatch(html, /workNowTwice|workNowLong|workNowQuiet/);
});

test("the same person twice, a clock over 14 hours and a silent phone are marked", () => {
  const { page } = office();
  const twice = page.workingNowHtml([row(), row({ shift_sync_id: "s2" }), row({ shift_sync_id: "s3", employee_sync_id: "ben", employee_name: "Ben" })], NOW);
  assert.equal(twice.split("workNowTwice").length - 1, 2, "both of hers, not his");
  assert.match(page.workingNowHtml([row({ started_at: "2026-12-15T23:00:00Z" })], NOW), /workNowLong/);
  assert.match(page.workingNowHtml([row({ seen_at: "2026-12-16T12:00:00Z" })], NOW), /workNowQuiet\|/);
});

test("names are escaped, and a phone whose clock runs ahead never shows minus time", () => {
  const html = office().page.workingNowHtml([row({ employee_name: "<b>x", job_name: null, started_at: "2026-12-16T15:04:00Z" })], NOW);
  assert.match(html, /&lt;b>x/);
  assert.match(html, /workNowFor\|0\|0/);
});

test("the list hides when it may not or cannot be asked, and says so when nobody is on", async () => {
  const refused = office({ may: false });
  await refused.page.loadWorkingNow();
  assert.deepEqual([refused.els.workingNow.style.display, refused.asked], ["none", []]);
  for (const answer of [{ data: null, error: { code: "PGRST202" } }, new TypeError("Failed to fetch")]) {
    const o = office({ answer });
    await o.page.loadWorkingNow();
    assert.equal(o.els.workingNow.style.display, "none");
  }
  const none = office();
  await none.page.loadWorkingNow();
  assert.equal(none.els.workingNow.style.display, "");
  assert.match(none.els.workingNowRows.innerHTML, /workNowEmpty/);
  assert.deepEqual(none.asked, ["who_is_on_the_clock"]);
});

test("the database file: table closed, own clock only without APPROVE_TIME, no pay, no phone id handed out", () => {
  assert.match(r117, /APPLIED live 2026-12-17/);
  assert.match(r117, /alter table public\.open_clocks enable row level security;/);
  assert.match(r117, /revoke all on public\.open_clocks from public, anon, authenticated;/);
  for (const f of ["report_open_clocks(text, jsonb)", "who_is_on_the_clock(text)"])
    assert.ok(r117.includes(`revoke execute on function public.${f} from public, anon;`), f);
  const ask = r117.slice(r117.indexOf("function public.who_is_on_the_clock("), r117.indexOf("comment on function"));
  assert.match(ask, /o\.company_id = public\.current_company_id\(\)/);
  assert.match(ask, /has_permission\('APPROVE_TIME'\), false\)\s+or coalesce\(public\.is_my_shift\(o\.employee_sync_id\), false\)/);
  assert.doesNotMatch(ask.slice(0, ask.indexOf("language sql")), /device_id|rate/);
  assert.match(ask, /not exists \(select 1 from public\.time_entries t/, "a finished shift takes its clock off the board");
  assert.doesNotMatch(r117, /(insert into|update|delete from) public\.(time_entries|employees|jobs)\b/);
});

test("wired, and worded in all three languages", () => {
  assert.ok(src.includes("$('workingNowRefresh').addEventListener('click', loadWorkingNow);"));
  assert.match(src, /renderTime\(\); loadWorkingNow\(\);/);
  const TL = loadTL(), keys = Object.keys(TL.en).filter((k) => /^workNow/.test(k));
  assert.equal(keys.length, 8);
  for (const k of keys) for (const lang of ["es", "fr"]) {
    assert.ok(TL[lang][k] && TL[lang][k] !== TL.en[k], lang + " " + k);
    assert.equal((TL[lang][k].match(/%s/g) || []).length, (TL.en[k].match(/%s/g) || []).length, lang + " " + k);
  }
});
