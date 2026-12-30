// The choices a person makes about Home: which alerts, which setup reminders,
// and (new) what the daily briefing shows.
//
// Two bugs. The database client answers a refused write with { error } and does
// not throw, so "Not saved" never showed. And a failed read emptied the list in
// memory, so the next press saved that empty list over every choice made before.
// The page's own code runs here on a fake database. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const TL = { en, es, fr };
const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const between = (from, to) => {
  const a = html.indexOf(from), b = html.indexOf(to, a + from.length);
  assert.ok(a > 0 && b > a, `${from} ... ${to}`);
  return html.slice(a, b);
};
const line = (from) => between(from, "\n");
const PREFS = between("let notifPrefsRead = false;", "function renderAlertPrefs(){");
const SORT = between("const SEV_RANK = ", "/* ---------- desktop notifications");
const BRIEFING = between("const BRIEFING_SECTION_BY_KEY = {", "/* ---------- materials tab: the buyer's view");
const SAVED = { muted_alerts: ["stale_quote", "unpaid"], dismissed_setup_steps: ["tiers"], seen_alerts: { "punch:1": "@1|x" } };

/** Reads the attributes of every tag in `markup` that carries `attr`. */
const tags = (markup, attr) => [...markup.matchAll(new RegExp(`<[^>]*\\b${attr}="([^"]*)"[^>]*>`, "g"))]
  .map((m) => ({ value: m[1], tag: m[0] }));

function office({ row = SAVED, money = true, lang = "en", items = [], jobs = [] } = {}) {
  const els = {}, writes = [], toasts = [];
  const net = { row, readError: null, writeError: null, throws: false, hold: null };
  // An element that hands back clickable stand-ins for the tags it was given.
  const make = () => ({
    style: {}, textContent: "", innerHTML: "", open: false, focused: [],
    querySelectorAll(sel) {
      const attr = /\[([\w-]+)/.exec(sel)?.[1];
      if (!attr) return [];
      const camel = attr.replace(/^data-/, "").replace(/-(\w)/g, (_, c) => c.toUpperCase());
      return this.live[attr] = tags(this.innerHTML, attr).map(({ value, tag }) => ({
        tag, dataset: { [camel]: value }, checked: / checked/.test(tag), closest: () => null,
        addEventListener(_, f) { this.fire = f; },
      }));
    },
    querySelector(sel) { return { focus: () => this.focused.push(sel) }; },
    live: {},
  });
  const $ = (id) => (els[id] ??= make());
  const db = { from: (t) => {
    assert.equal(t, "notification_prefs");
    return {
      // `hold` delays the page's own read ('*') only; a save reads the stored
      // list first (a808), and that read is not the one these tests hold back.
      select: (cols) => ({ eq: (k, v) => ({ maybeSingle: async () => {
        assert.equal(k, "user_id");
        if (net.hold && cols === "*") await net.hold;
        return net.readError ? { data: null, error: net.readError } : { data: net.row, error: null };
      } }) }),
      upsert: async (r) => {
        await null;
        if (net.throws) throw new Error("offline");
        if (net.writeError) return { error: net.writeError };
        writes.push(r); net.row = { ...net.row, ...r };
        return { error: null };
      },
    };
  } };
  const scope = { $, db, msg: (id, t, k) => toasts.push([id, t, k]), canSeeMoney: () => money,
    console: { warn() {} }, esc: String, money: (n) => "$" + n, dateLocale: () => "en-US", d: (v) => new Date(v),
    ALERT_DEFS: [{ key: "stale_quote" }, { key: "unpaid" }, { key: "punch" }],
    tr: (k, ...a) => { assert.ok(k in TL[lang], k); return a.reduce((s, v) => s.replace("%s", v), TL[lang][k]); },
    attentionItems: items, jobs, payments: [], stageEvents: [], dashSnapshot: null, isAlertSeen: () => false,
    jobBySync: () => null, showJob() {}, switchTab() {}, showExplain() {}, allClearKey: () => "alertAllClearMsg" };
  const api = new Function(...Object.keys(scope), `
    let profile = { id: 'U1' }, mutedAlerts = new Set(), dismissedSetupSteps = new Set(), seenAlerts = new Map();
    const renderSetup = () => {}, renderAlertPrefs = () => {};
    const renderDash = () => renderBriefing();
    ${SORT}\n${BRIEFING}\n${PREFS}
    return { loadNotifPrefs, setAlertMuted, setAllAlerts, setSetupStepsDismissed, setBriefPref, renderBriefPrefs, renderBriefing,
      be: (id) => { profile = id && { id }; },
      muted: () => [...mutedAlerts].sort(), dismissed: () => [...dismissedSetupSteps], seen: () => seenAlerts.size };`)(...Object.values(scope));
  return { ...api, els, $, net, writes, toasts, body: () => $("briefingBody").innerHTML,
    shown: () => [...$("briefingBody").innerHTML.matchAll(/brief-text">([^<]*)</g)].map((m) => m[1]) };
}
const alert = (key, severity, text = key) => ({ key: key + ":1", severity, text, urgent: severity !== "info", fp: "" });

test("a refused write, and an offline one, say so; the next good one clears it", async () => {
  const o = office();
  await o.loadNotifPrefs();
  o.net.writeError = { message: "refused" };
  await o.setAlertMuted("punch", true);
  assert.equal(o.$("alertPrefSaveNote").textContent, en.alertPrefSaveFailed);
  o.net.writeError = null;
  await o.setAlertMuted("punch", true);
  assert.equal(o.$("alertPrefSaveNote").textContent, "");
  o.net.throws = true;
  await o.setAllAlerts(false);
  assert.equal(o.$("alertPrefSaveNote").textContent, en.alertPrefSaveFailed);
  await o.setSetupStepsDismissed(["crew"], true);
  assert.deepEqual(o.toasts, [["setupHiddenMsg", en.setupDismissSaveFailed, "err"]]);
  assert.match(html, /<div class="msg" id="setupHiddenMsg">/);
});

test("a press made before the first read has answered never replaces what was stored", async () => {
  const o = office();
  let answer; o.net.hold = new Promise((r) => { answer = r; });
  const read = o.loadNotifPrefs();
  await o.setAlertMuted("punch", true);
  assert.equal(o.$("alertPrefSaveNote").textContent, en.alertPrefSaveFailed);
  answer(); await read;
  assert.deepEqual(o.muted(), ["stale_quote", "unpaid"]);
  await o.setAlertMuted("punch", true);
  assert.deepEqual([...o.net.row.muted_alerts].sort(), ["punch", "stale_quote", "unpaid"]);
});

test("when the choices could not be read, a press never writes over them", async () => {
  const o = office();
  o.net.readError = { message: "down" };
  await o.loadNotifPrefs();
  await o.setAlertMuted("punch", true);
  await o.setSetupStepsDismissed(["crew"], true);
  assert.deepEqual(o.writes, []);
  assert.equal(o.$("alertPrefSaveNote").textContent, en.alertPrefSaveFailed);
  assert.deepEqual(o.net.row, SAVED, "what was stored is untouched");
});

test("a reload that fails keeps what is on screen, and saving still works", async () => {
  const o = office();
  await o.loadNotifPrefs();
  o.net.readError = { message: "down" };
  await o.loadNotifPrefs();
  assert.deepEqual([o.muted(), o.dismissed(), o.seen()], [["stale_quote", "unpaid"], ["tiers"], 1]);
  await o.setAlertMuted("punch", true);
  assert.deepEqual([...o.writes[0].muted_alerts].sort(), ["punch", "stale_quote", "unpaid"]);
});

test("a first choice with no row yet is saved, touching only its own column", async () => {
  const o = office({ row: null });
  await o.loadNotifPrefs();
  await o.setAlertMuted("punch", true);
  assert.deepEqual(o.writes.map(({ updated_at, ...r }) => r), [{ user_id: "U1", muted_alerts: ["punch"] }]);
});

test("another person signing in never inherits the last one's choices, nor writes to them", async () => {
  const o = office();
  await o.loadNotifPrefs();
  o.be("U2");
  o.net.readError = { message: "down" };
  await o.loadNotifPrefs();
  assert.deepEqual([o.muted(), o.dismissed(), o.seen()], [[], [], 0]);
  await o.setAlertMuted("punch", true);
  assert.deepEqual(o.writes, []);
});

test("quick presses end with the last one stored, and a read already on its way does not undo one", async () => {
  const o = office();
  await o.loadNotifPrefs();
  await Promise.all([o.setAlertMuted("punch", true), o.setAlertMuted("punch", false), o.setAlertMuted("unpaid", false)]);
  assert.deepEqual(o.net.row.muted_alerts, ["stale_quote"]);
  let answer; o.net.hold = new Promise((r) => { answer = r; });
  const old = o.net.row, read = o.loadNotifPrefs();
  await o.setAlertMuted("punch", true);
  o.net.row = old; answer(); await read;
  assert.deepEqual(o.muted(), ["punch", "stale_quote"]);
});

test("All on and All off leave the briefing's own choices alone", async () => {
  const o = office({ row: { muted_alerts: ["brief_sec_sales", "unpaid"] } });
  await o.loadNotifPrefs();
  await o.setAllAlerts(true);
  assert.deepEqual(o.muted(), ["brief_sec_sales"]);
  await o.setAllAlerts(false);
  assert.deepEqual(o.muted(), ["brief_sec_sales", "punch", "stale_quote", "unpaid"]);
});

test("with nothing chosen the briefing is shown, folded shut, with every section", async () => {
  const o = office({ row: null, items: [alert("stale_quote", "info"), alert("unpaid", "info"), alert("punch", "info")] });
  await o.loadNotifPrefs();
  o.renderBriefing(); o.renderBriefPrefs();
  assert.equal(o.$("briefingPanel").style.display, "");
  assert.equal(o.$("briefingPanel").open, false);
  assert.deepEqual(o.shown(), ["stale_quote", "punch", "unpaid"]);
  const boxes = o.$("briefPrefsRows").live["data-brief-key"];
  assert.deepEqual(boxes.map((b) => [b.dataset.briefKey, b.checked]), [["brief_hide", true], ["brief_open", false],
    ...["sales", "production", "crews", "materials", "money", "risks"].map((k) => ["brief_sec_" + k, true])]);
});

test("the most serious lines come first, three to a section, the rest one press away", async () => {
  const calm = ["hoa_missing", "permit_missing", "dispute_open", "needs_reapproval"].map((k) => alert(k, "info"));
  const o = office({ items: [...calm, alert("locate_expired", "critical")] });
  await o.loadNotifPrefs();
  o.renderBriefing();
  assert.deepEqual(o.shown(), ["locate_expired", "hoa_missing", "permit_missing"]);
  assert.match(o.body(), /Risks \(5\)/, "the heading counts every line, not the three shown");
  const press = () => o.$("briefingBody").live["data-brief-more"][0].fire();
  assert.match(o.body(), /aria-expanded="false">Show all \(5\)/);
  press();
  assert.equal(o.shown().length, 5);
  assert.match(o.body(), /aria-expanded="true">Show fewer/);
  assert.equal(o.$("briefingBody").focused.length, 1, "a keyboard stays on the button");
  press();
  assert.equal(o.shown().length, 3);
});

test("a critical line is never folded away", async () => {
  const keys = ["hoa_missing", "permit_missing", "dispute_open", "locate_expired"];
  const o = office({ items: [alert("needs_reapproval", "warn"), ...keys.map((k) => alert(k, "critical"))] });
  await o.loadNotifPrefs();
  o.renderBriefing();
  assert.deepEqual(o.shown(), keys);
});

test("a section switched off goes, is remembered, and is never reported as all clear", async () => {
  for (const lang of ["en", "es", "fr"]) {
    const o = office({ row: null, lang, items: [alert("unpaid", "info")] });
    await o.loadNotifPrefs();
    o.renderBriefPrefs();
    const box = o.$("briefPrefsRows").live["data-brief-key"].find((b) => b.dataset.briefKey === "brief_sec_money");
    box.checked = false;
    await box.fire();
    await o.loadNotifPrefs();
    o.renderBriefing();
    assert.deepEqual([o.net.row.muted_alerts, o.shown()], [["brief_sec_money"], []]);
    assert.ok(o.body().includes(TL[lang].briefNoneShownMsg));
    assert.ok(!o.body().includes(TL[lang].alertAllClearMsg));
    await o.setBriefPref("brief_sec_money", true);
    assert.deepEqual([o.net.row.muted_alerts, o.shown()], [[], ["unpaid"]]);
  }
});

test("hidden, and opened from the start; a redraw never closes one opened by hand", async () => {
  const o = office({ row: null });
  await o.loadNotifPrefs();
  const panel = o.$("briefingPanel");
  o.renderBriefing();
  panel.open = true;
  o.renderBriefing();
  assert.equal(panel.open, true);
  panel.open = false;
  await o.setBriefPref("brief_open", true);
  assert.equal(panel.open, true);
  panel.open = false;
  o.renderBriefing();
  assert.equal(panel.open, false, "nor opens one closed by hand");
  await o.setBriefPref("brief_hide", false);
  assert.deepEqual([panel.style.display, o.net.row.muted_alerts], ["none", ["brief_open", "brief_hide"]]);
  await o.setBriefPref("brief_hide", true);
  assert.equal(panel.style.display, "");
});

test("somebody who may not see money is offered no money switch, and is told nothing about it", async () => {
  const o = office({ row: { muted_alerts: ["brief_sec_money"] }, money: false, items: [alert("unpaid", "info")] });
  await o.loadNotifPrefs();
  o.renderBriefing(); o.renderBriefPrefs();
  assert.ok(!o.$("briefPrefsRows").innerHTML.includes("brief_sec_money"));
  assert.ok(o.body().includes(en.alertAllClearMsg));
});

test("a failed briefing choice says so beside its own switches, and the panel is wired", async () => {
  const o = office();
  await o.loadNotifPrefs();
  o.net.writeError = { message: "refused" };
  await o.setBriefPref("brief_open", true);
  assert.equal(o.$("briefPrefSaveNote").textContent, en.alertPrefSaveFailed);
  assert.equal(o.$("alertPrefSaveNote").textContent, "");
  assert.match(html, /<div id="briefPrefsRows"><\/div>/);
  assert.match(between("  langStaleTabs.clear();\n  renderAlertPrefs();", "await loadAutomationState"), /renderBriefPrefs\(\);/);
  assert.match(between("function repaintSettingsForLang(){", "\n}"), /renderBriefPrefs\(\);/);
  assert.match(line("const alertOn = "), /mutedAlerts\.has\(key\)/);
});
