// a817: a company outside New York gets its own clock.
//
// The settings default to America/New_York and nothing asked. A Los Angeles
// owner who switched follow-ups on without looking at the box had his
// customers' quiet hours end at 5 in the morning, his alerts kept a New York
// clock no screen could change, and a company that never opened Automation got
// receipts dated the next day. Runs the page's own functions with a stand-in
// database; r146 itself is read, not run (no Postgres here).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load, makeTr, src } from "./a27-pricelist-lib.mjs";
import { browserZone, companyZone, clocksDiffer } from "../website/js/lib/company-clock.mjs";
import { DEFAULT_SETTINGS, approximateUtcOffsetHours, isQuietHour } from "../website/js/lib/follow-ups.mjs";

const LA = "America/Los_Angeles", NY = "America/New_York";
globalThis.Option = function (label, value) { return { label, value }; };

/** The page's clock functions over one stored row per table (null: no row). */
function office({ row = null, alerts = null, here = LA, edit = true, readError = null, rpcError = null } = {}) {
  const tables = { follow_up_settings: row, attention_sweep_settings: alerts };
  const calls = [], said = [], els = {};
  const list = [NY, "America/Chicago", LA].map((z) => ({ value: z }));
  const el = (id) => (els[id] ||= {
    id, value: "", textContent: "", style: { display: "none" }, options: id === "fu_timezone" ? list : [],
    appendChild(o) { this.options.push(o); }, setAttribute() {}, removeAttribute() {},
  });
  const query = (name) => {
    const q = { select: () => q, is: () => q, order: () => q, limit: async () => ({ data: [], error: null }),
      maybeSingle: async () => (readError ? { data: null, error: readError } : { data: tables[name], error: null }) };
    return q;
  };
  const P = load(
    ["loadFollowUpSettings", "loadAttentionState", "noteCompanyZone", "renderCompanyClock", "saveFollowUpsAndClock",
      "saveFollowUpSettings", "setAttentionEnabled", "attentionSwitchArgs", "setT"],
    {
      $: el, canEdit: () => edit, tr: makeTr(), msg: (_e, text, kind) => said.push([kind, text]),
      db: {
        from: query,
        rpc: async (name, args) => {
          calls.push([name, args]);
          if (rpcError) return { error: rpcError };
          if (name === "set_follow_up_settings") tables.follow_up_settings = { company_id: "co", ...args.p };
          if (name === "set_attention_sweep_enabled") {
            const old = tables.attention_sweep_settings;
            tables.attention_sweep_settings = { enabled: args.p_enabled, timezone: args.p_timezone ?? old?.timezone ?? NY };
          }
          return { data: true, error: null };
        },
      },
      browserZone: () => here,
      companyZone: (r, failed) => companyZone(r, failed, here), clocksDiffer,
      FOLLOW_UP_DEFAULT_SETTINGS: DEFAULT_SETTINGS, FOLLOW_UP_KIND_DEFS: [],
      document: { querySelector: () => null }, renderFollowUps() {}, renderAttention() {},
    },
    "let followUpSettings = null, followUpSettingsReadFailed = false, attentionSettings = null, attentionFindings = [], attentionReadFailed = false;",
    { settings: "() => followUpSettings" });
  return { P, els, el, calls, said, tables };
}
const named = (calls, name) => calls.filter(([n]) => n === name).map(([, a]) => a);

test("never saved: the box starts on this computer's zone, and that is what Save sends", async () => {
  const o = office();
  await o.P.loadFollowUpSettings();
  o.P.renderCompanyClock();
  assert.equal(o.el("fu_timezone").value, LA);
  assert.equal(o.el("fuClockNote").style.display, "none", "nothing stored, nothing to correct");
  await o.P.saveFollowUpsAndClock();
  assert.equal(named(o.calls, "set_follow_up_settings")[0].p.timezone, LA);
  // What it is for: 5:30 in the morning in Los Angeles is not a time to email.
  const early = new Date("2026-12-30T13:30:00Z");
  assert.equal(isQuietHour(early, 21, 8, approximateUtcOffsetHours(LA, early)), true);
  assert.equal(isQuietHour(early, 21, 8, approximateUtcOffsetHours(NY, early)), false, "the old default sent it");
});

test("a stored zone is kept, and said when it is not this computer's", async () => {
  const o = office({ row: { company_id: "co", timezone: NY } });
  await o.P.loadFollowUpSettings();
  o.P.renderCompanyClock();
  assert.equal(o.el("fu_timezone").value, NY);
  assert.equal(o.el("fuClockNote").style.display, "");
  assert.match(o.el("fuClockNote").textContent, /go by America\/New_York, but this computer is on America\/Los_Angeles/);

  const same = office({ row: { company_id: "co", timezone: LA } });
  await same.P.loadFollowUpSettings();
  same.P.renderCompanyClock();
  assert.equal(same.el("fuClockNote").style.display, "none");
  // Not said to somebody who cannot change it.
  const crew = office({ row: { company_id: "co", timezone: NY }, edit: false });
  await crew.P.loadFollowUpSettings();
  crew.P.renderCompanyClock();
  assert.equal(crew.el("fuClockNote").style.display, "none");
});

test("a zone the list does not have is added once, not shown as an empty box", async () => {
  const o = office({ row: { company_id: "co", timezone: "America/Boise" }, here: "America/Detroit" });
  await o.P.loadFollowUpSettings();
  o.P.renderCompanyClock();
  o.P.renderCompanyClock();
  assert.equal(o.el("fu_timezone").value, "America/Boise");
  const values = o.el("fu_timezone").options.map((x) => x.value);
  for (const z of ["America/Boise", "America/Detroit"]) assert.equal(values.filter((v) => v === z).length, 1, z);
});

test("the alerts switch takes the company's zone along", async () => {
  const fresh = office();
  await fresh.P.loadFollowUpSettings();
  await fresh.P.setAttentionEnabled(true);
  assert.deepEqual(named(fresh.calls, "set_attention_sweep_enabled"), [{ p_enabled: true, p_timezone: LA }]);

  const chosen = office({ row: { company_id: "co", timezone: "America/Chicago" } });
  await chosen.P.loadFollowUpSettings();
  await chosen.P.setAttentionEnabled(true);
  assert.equal(chosen.tables.attention_sweep_settings.timezone, "America/Chicago", "the one he chose beats the computer's");

  // Could not read: say no zone, so the stored one stays.
  const blind = office({ readError: { message: "down" } });
  await blind.P.loadFollowUpSettings();
  await blind.P.setAttentionEnabled(false);
  assert.deepEqual(named(blind.calls, "set_attention_sweep_enabled"), [{ p_enabled: false }]);
});

test("saving another zone moves the alerts' own clock, and leaves their switch as it is", async () => {
  for (const enabled of [true, false]) {
    const o = office({ row: { company_id: "co", timezone: NY }, alerts: { enabled, timezone: NY } });
    await o.P.loadFollowUpSettings();
    o.P.renderCompanyClock();
    o.el("fu_timezone").value = LA;
    await o.P.saveFollowUpsAndClock();
    assert.deepEqual(o.tables.attention_sweep_settings, { enabled, timezone: LA });
    assert.equal(o.el("fuClockNote").style.display, "none", "the note goes with the save");
  }
  // Same zone, or alerts never switched on: nothing is written there.
  for (const alerts of [{ enabled: true, timezone: NY }, null]) {
    const o = office({ row: { company_id: "co", timezone: NY }, alerts });
    await o.P.loadFollowUpSettings();
    o.P.renderCompanyClock();
    await o.P.saveFollowUpsAndClock();
    assert.equal(named(o.calls, "set_attention_sweep_enabled").length, 0);
  }
});

test("a refused save keeps what he picked in the box and leaves the alerts alone", async () => {
  const o = office({ row: { company_id: "co", timezone: NY }, alerts: { enabled: true, timezone: "America/Chicago" },
    rpcError: { message: "no" } });
  await o.P.loadFollowUpSettings();
  o.P.renderCompanyClock();
  o.el("fu_timezone").value = LA;
  await o.P.saveFollowUpsAndClock();
  assert.equal(o.el("fu_timezone").value, LA);
  assert.deepEqual(o.calls.map(([n]) => n), ["set_follow_up_settings"]);
  assert.deepEqual(o.said, [["err", "no"]]);
});

test("settings that could not be read are not saved over with the defaults", async () => {
  const o = office({ row: { company_id: "co", enabled: true, timezone: LA }, readError: { message: "down" } });
  await o.P.loadFollowUpSettings();
  await o.P.saveFollowUpsAndClock();
  assert.equal(o.calls.length, 0, "nothing written");
  assert.equal(o.said[0][0], "err");
  assert.match(o.said[0][1], /Could not read/);
});

test("the zone is noted once, only when there is no row, only by who may, and a refusal is quiet", async () => {
  const noted = async (opts) => {
    const o = office(opts);
    await o.P.loadFollowUpSettings();
    await o.P.noteCompanyZone();
    return named(o.calls, "note_company_time_zone");
  };
  assert.deepEqual(await noted({}), [{ p_timezone: LA }]);
  assert.deepEqual(await noted({ row: { company_id: "co", timezone: NY } }), []);
  assert.deepEqual(await noted({ edit: false }), []);
  assert.deepEqual(await noted({ readError: { message: "down" } }), []);
  assert.deepEqual(await noted({ here: null }), []);
  assert.equal((await noted({ rpcError: { message: "no such function" } })).length, 1);
  assert.match(src, /renderFollowUps\(\);\s*renderCompanyClock\(\);\s*noteCompanyZone\(\);/, "called at the end of the load");
  assert.match(src, /\$\('fuSaveBtn'\)\?\.addEventListener\('click', saveFollowUpsAndClock\)/);
});

test("a browser that hides its zone is not believed", () => {
  assert.equal(browserZone(() => LA), LA);
  assert.equal(browserZone(() => "America/Indiana/Indianapolis"), "America/Indiana/Indianapolis");
  for (const z of ["UTC", "Etc/UTC", "Etc/GMT+5", "Atlantic/Reykjavik", "", undefined, null, "America/X<b>"]) {
    assert.equal(browserZone(() => z), null, String(z));
  }
  assert.equal(browserZone(() => { throw new Error("no Intl"); }), null);
});

test("two names for one clock are not a difference; Phoenix and Denver are, in winter too", () => {
  const winter = new Date("2026-12-30T12:00:00Z");
  assert.equal(clocksDiffer(NY, "America/Detroit", winter), false);
  assert.equal(clocksDiffer("America/Phoenix", "America/Denver", winter), true);
  assert.equal(clocksDiffer(NY, null, winter), false);
});

test("r146 only ever adds a row, checks who asks and which zone, and is not marked applied", () => {
  const sql = readFileSync("supabase_r146_a_company_keeps_its_own_clock.sql", "utf8");
  const code = sql.replace(/--[^\n]*/g, "");
  assert.match(sql, /NOT APPLIED/);
  assert.match(code, /on conflict \(company_id\) do nothing/);
  assert.doesNotMatch(code, /do update|\bupdate public|\bdelete from/i);
  const asks = code.indexOf("has_permission('EDIT_CATALOG_AND_SETTINGS')"), writes = code.indexOf("insert into");
  assert.ok(asks > 0 && asks < writes);
  assert.ok(code.indexOf("pg_timezone_names") < writes);
  assert.match(code, /revoke all\s+on function public\.note_company_time_zone\(text\) from public, anon;/);
  assert.match(code, /security definer set search_path to ''/);
});
