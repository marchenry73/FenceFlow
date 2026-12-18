// A SHIFT KEEPS THE PAY RATE IT WAS WORKED AT.
//
// Signing off or correcting an old shift after a raise paid it at the new rate.
// supabase_r115 is read here, not run on Postgres: its edit is made to the body
// the repo holds (r59), and the branches of the result are walked with their
// conditions RUN in SQLite. That does not prove Postgres accepts the file, or
// what the live body is. The page's own functions are run as they are.
//   node --test tests/a682-a-shift-keeps-its-rate.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { load, src, loadTL } from "./a27-pricelist-lib.mjs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const r115 = read("supabase_r115_a_shift_keeps_its_rate.sql");
const r59 = read("supabase_r59_money_door_unknown.sql");
const bodyOf = (sql, name) => /as \$(?:fn)?\$([\s\S]*?)\$(?:fn)?\$;/.exec(sql.slice(sql.indexOf(`create or replace function public.${name}(`)))[1];
const before = bodyOf(r59, "stamp_time_entry_rate");
const anchor = /anchor text := '([^']+)'/.exec(r115)[1];
const added = /\$add\$([\s\S]*?)\$add\$/.exec(r115)[1];
const after = before.replace(anchor, () => anchor + added);

/** The rate an UPDATE of a shift ends with. Walks `begin .. end;` line by line:
    IFs are asked of SQLite, the two assignments and RETURN are done here, and
    any other statement is an error rather than a guess. */
function rateAfterUpdate(body, old, change, crew, door = "") {
  const s = new DatabaseSync(":memory:");
  s.function("current_setting", (_k, _missing) => door);
  const row = { ...old, ...change };
  const cond = (c) => s.prepare(`select (${c
    .replace(/tg_op/g, "'UPDATE'").replace(/real_rate/g, "?1")
    .replace(/new\.employee_sync_id/g, "?2").replace(/old\.employee_sync_id/g, "?3").replace(/old\.hourly_rate/g, "?4")}) as ok,
    ?1, ?2, ?3, ?4, ?1`).all(crew[row.employee_sync_id] ?? null, row.employee_sync_id, old.employee_sync_id, old.hourly_rate)[0].ok;
  const code = body.slice(body.indexOf("limit 1;") + 8).replace(/--.*$/gm, "");
  const tokens = code.split(/(?<=;)|(?<=\bthen\b)/).map((t) => t.trim().replace(/\s+/g, " ")).filter(Boolean);
  let skip = 0;
  for (const t of tokens) {
    if (/^if .* then$/.test(t)) { if (skip || !cond(t.slice(3, -5))) skip++; else open.push(1); continue; }
    if (t === "end if;") { if (skip) skip--; else open.pop(); continue; }
    if (skip) continue;
    if (t === "new.hourly_rate := old.hourly_rate;") row.hourly_rate = old.hourly_rate;
    else if (t === "new.hourly_rate := real_rate;") row.hourly_rate = crew[row.employee_sync_id];
    else if (t === "return new;") return row.hourly_rate;
    else throw new Error("not understood: " + t);
  }
  throw new Error("never returned");
}
const open = [];
const CREW = { ana: 30, ben: 22 };
const SHIFT = { employee_sync_id: "ana", hourly_rate: 17 };

test("the edit finds its one place in the function the repo holds", () => {
  assert.equal(before.split(anchor).length - 1, 1);
});

test("signing off an old shift after a raise: 30 before, 17 as worked now", () => {
  assert.equal(rateAfterUpdate(before, SHIFT, { approved_at: "now" }, CREW), 30, "the bug");
  assert.equal(rateAfterUpdate(after, SHIFT, { approved_at: "now" }, CREW), 17);
});

test("a rate sent by a phone or the page is still ignored", () => {
  assert.equal(rateAfterUpdate(after, SHIFT, { hourly_rate: 99 }, CREW), 17);
});

test("a shift without a rate takes the crew record's, and a moved shift the new person's", () => {
  assert.equal(rateAfterUpdate(after, { ...SHIFT, hourly_rate: 0 }, {}, CREW), 30);
  assert.equal(rateAfterUpdate(after, { ...SHIFT, hourly_rate: null }, {}, CREW), 30);
  assert.equal(rateAfterUpdate(after, SHIFT, { employee_sync_id: "ben" }, CREW), 22);
  assert.equal(rateAfterUpdate(after, { employee_sync_id: null, hourly_rate: 5 }, { employee_sync_id: "ben" }, CREW), 22);
});

test("set_shift_rate is the one way to put another rate on it", () => {
  assert.equal(rateAfterUpdate(after, SHIFT, { hourly_rate: 20 }, CREW, "on"), 20);
  assert.equal(rateAfterUpdate(after, SHIFT, { hourly_rate: 20 }, CREW, "off"), 17);
});

test("that function asks all three permissions, stays in the company, and closes behind itself", () => {
  const fn = bodyOf(r115, "set_shift_rate");
  for (const p of ["SEE_PAY", "APPROVE_TIME", "EDIT_CATALOG_AND_SETTINGS"])
    assert.ok(fn.includes(`not coalesce(public.has_permission('${p}'), false)`), p);
  assert.match(r115, /security invoker/);
  assert.match(fn, /t\.company_id = public\.current_company_id\(\)/);
  assert.ok(fn.indexOf("'on', true)") < fn.indexOf("update public.time_entries") && fn.indexOf("update public.time_entries") < fn.indexOf("'off', true)"));
  assert.match(r115, /revoke execute on function public\.set_shift_rate\(text\[\], numeric\) from public, anon;/);
  assert.match(r115, /APPLIED live 2026-12-15/);
});

// ---- the page ----------------------------------------------------------------
const NAMES = ["blankWorkerId", "shiftNeedsAWorker", "isPerFootShift", "canSetShiftRate", "setShiftRate", "showFixTimeRate", "saveFixTimeRate", "offerNewRate"];
function office({ shift, times = [], answer = () => ({ data: 1, error: null }), may = true, seesPay = true, has = true, yes = true, payType = "HOURLY" } = {}) {
  const els = {}, calls = [], msgs = [], asked = [], notices = [];
  let reloads = 0;
  const $ = (id) => (els[id] ??= { value: "", textContent: "", disabled: false, style: {} });
  const page = load(NAMES, {
    $, times, canCorrectTime: () => may, hasPerm: () => seesPay, employeesHavePay: seesPay,
    employees: [{ sync_id: "ana", hourly_rate: 30, pay_type: payType }],
    num: (v) => parseFloat(v) || 0, money: (n) => "$" + n, esc: (s) => s, plainError: (s) => s,
    tr: (k, ...a) => [k, ...a].join("|"), msg: (id, text, kind) => { if (text) msgs.push([id, text, kind]); },
    ask: async (q) => { asked.push(q.body); return yes; }, loadAll: async () => { reloads++; },
    showCrewInviteNotice: (text, kind) => notices.push([text, kind]),
    db: { rpc: async (name, args) => {
      assert.equal(name, "set_shift_rate");
      if (!args.shift_sync_ids.length) return has ? { data: 0, error: null } : { data: null, error: { code: "PGRST202" } };
      calls.push(args);
      return answer();
    } },
  }, "let fixingShift = start;".replace("start", JSON.stringify(shift ?? null)), { shift: "fixingShift", close: "(() => { fixingShift = null; })" });
  return { page, els, $, calls, msgs, asked, notices, reloads: () => reloads };
}
const S1 = { sync_id: "T1", employee_sync_id: "ana", hourly_rate: 17, approved_at: null, rejected_at: null };

test("the shift's window shows its own rate and says what the person's rate is now", async () => {
  const o = office({ shift: S1 });
  await o.page.showFixTimeRate(o.page.shift);
  assert.equal(o.els.fixTimeRateBox.style.display, "block");
  assert.equal(o.els.fixTimeRate.value, 17);
  assert.equal(o.els.fixTimeRateNote.textContent, "fixTimeRateNowNote|$30");
});

test("no box without r115, without permission, for per-foot pay, or once the window is shut", async () => {
  for (const over of [{ has: false }, { may: false }, { seesPay: false }, { payType: "PER_FOOT" }, { shift: { ...S1, employee_sync_id: "" } }]) {
    const o = office({ shift: S1, ...over });
    await o.page.showFixTimeRate(o.page.shift);
    assert.equal(o.els.fixTimeRateBox.style.display, "none", JSON.stringify(over));
  }
  const o = office({ shift: S1 }), opened = o.page.showFixTimeRate(o.page.shift);
  o.page.close();
  await opened;
  assert.equal(o.els.fixTimeRateBox.style.display, "none");
});

test("changing the rate sends that shift only; zero, a refusal and a lost line say so", async () => {
  const run = async (value, answer) => {
    const o = office({ shift: S1, answer });
    o.$("fixTimeRate").value = value;
    await o.page.saveFixTimeRate();
    assert.equal(o.els.fixTimeRateSave?.disabled ?? false, false);
    return o;
  };
  const good = await run("20");
  assert.deepEqual(good.calls, [{ shift_sync_ids: ["T1"], new_rate: 20 }]);
  assert.deepEqual(good.msgs, [["fixTimeRateMsg", "fixTimeRateSaved|$20", "ok"]]);
  assert.equal(good.reloads(), 1);
  const zero = await run("0");
  assert.deepEqual([zero.calls, zero.msgs[0][1]], [[], "fixTimeRateRequired"]);
  for (const [answer, words] of [[() => ({ data: null, error: { message: "no" } }), "no"],
    [() => ({ data: 0, error: null }), "fixTimeNothingChangedErr"], [() => { throw new TypeError("Failed to fetch"); }, "errNetwork"]]) {
    const o = await run("20", answer);
    assert.deepEqual(o.msgs, [["fixTimeRateMsg", words, "err"]]);
    assert.equal(o.reloads(), 0);
  }
});

const MANY = [S1, { ...S1, sync_id: "T2" }, { ...S1, sync_id: "signed", approved_at: "x" }, { ...S1, sync_id: "refused", rejected_at: "x" },
  { ...S1, sync_id: "right", hourly_rate: 20 }, { ...S1, sync_id: "none", hourly_rate: 0 }, { ...S1, sync_id: "bens", employee_sync_id: "ben" }];

test("after a rate change it asks about that person's waiting hours, and Cancel leaves them", async () => {
  const no = office({ times: MANY, yes: false });
  await no.page.offerNewRate({ sync_id: "ana" }, 20);
  assert.deepEqual([no.asked, no.calls], [["empRateOldShiftsBody|2|$20"], []]);
  const yes = office({ times: MANY, answer: () => ({ data: 2, error: null }) });
  await yes.page.offerNewRate({ sync_id: "ana" }, 20);
  assert.deepEqual(yes.calls, [{ shift_sync_ids: ["T1", "T2"], new_rate: 20 }]);
  assert.deepEqual(yes.notices, [["empRateOldShiftsDone|2|$20", "ok"]]);
});

test("nothing is asked when nothing waits, the rate is taken away, or the database has no r115", async () => {
  for (const [over, rate] of [[{ times: [] }, 20], [{ times: MANY }, 0], [{ times: MANY, has: false }, 20], [{ times: MANY, payType: "PER_FOOT" }, 20]]) {
    const o = office(over);
    await o.page.offerNewRate({ sync_id: "ana" }, rate);
    assert.deepEqual([o.asked, o.calls], [[], []]);
  }
});

test("wired, and worded in all three languages", () => {
  assert.ok(src.includes("$('fixTimeRateSave').addEventListener('click', saveFixTimeRate);"));
  assert.ok(src.includes("if (emp && 'hourly_rate' in change) await offerNewRate(emp, patch.hourly_rate);"));
  const TL = loadTL(), keys = Object.keys(TL.en).filter((k) => /^(fixTime(Label)?Rate|empRateOldShifts)/.test(k));
  assert.equal(keys.length, 10);
  for (const k of keys) for (const lang of ["es", "fr"]) {
    assert.ok(TL[lang][k] && TL[lang][k] !== TL.en[k], lang + " " + k);
    assert.equal((TL[lang][k].match(/%s/g) || []).length, (TL.en[k].match(/%s/g) || []).length, lang + " " + k);
  }
});
