// The office page and the phone write the same per-person mute list
// (notification_prefs.muted_alerts). The office read it once, at page load, and
// wrote its whole copy back at every press: an alert switched back on from the
// phone since was muted again by any tick in the office tab. A press now writes
// only what was pressed, onto the list as it is stored at that moment.
// The page's own code runs here on a fake database. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const between = (from, to) => {
  const a = html.indexOf(from), b = html.indexOf(to, a + from.length);
  assert.ok(a > 0 && b > a, `${from} ... ${to}`);
  return html.slice(a, b);
};
const PREFS = between("let notifPrefsRead = false;", "function renderAlertPrefs(){");
// What saveMutedAlerts was before a808: the copy in memory, whole.
const OLD_SAVE = `async function saveMutedAlerts(noteId = 'alertPrefSaveNote'){
  const failed = await saveNotifPrefs(() => ({ muted_alerts: Array.from(mutedAlerts) }));
  const note = $(noteId);
  if (note) note.textContent = failed ? 'failed' : '';
}`;

function office({ row, old = false } = {}) {
  const net = { row, readError: null }, draws = [];
  let prefs = PREFS;
  if (old) {
    const a = prefs.indexOf("let mutedChangesWaiting"), b = prefs.indexOf("/* WHAT EACH PERSON WANTS");
    prefs = prefs.slice(0, a) + OLD_SAVE + "\n" + prefs.slice(b);
  }
  const db = { from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => {
      await null;
      return net.readError ? { data: null, error: net.readError } : { data: net.row, error: null };
    } }) }),
    upsert: async (r) => { await null; net.row = { ...net.row, ...r }; return { error: null }; },
  }) };
  const els = {};
  const scope = { db, $: (id) => (els[id] ??= { textContent: "", innerHTML: "", querySelectorAll: () => [] }),
    msg() {}, canSeeMoney: () => true, console: { warn() {} }, esc: String, tr: (k) => k,
    ALERT_DEFS: [{ key: "stale_quote" }, { key: "unpaid" }, { key: "payment_failed" }],
    BRIEFING_SECTIONS: [["sales", "s"]] };
  return { net, draws, ...new Function(...Object.keys(scope), `
    let profile = { id: 'U1' }, mutedAlerts = new Set(), dismissedSetupSteps = new Set(), seenAlerts = new Map();
    const renderSetup = () => {}, renderAlertPrefs = () => {}, renderDash = () => {};
    ${prefs}
    return { loadNotifPrefs, setAlertMuted, setAllAlerts, setBriefPref, muted: () => [...mutedAlerts].sort() };`)(...Object.values(scope)) };
}
const stored = (o) => [...o.net.row.muted_alerts].sort();

test("CANARY: the old whole-list save mutes again what the phone switched back on", async () => {
  const o = office({ row: { muted_alerts: ["payment_failed"] }, old: true });
  await o.loadNotifPrefs();
  o.net.row = { muted_alerts: [] }; // "Payment failed" switched back on from the phone
  await o.setAlertMuted("stale_quote", true);
  assert.deepEqual(stored(o), ["payment_failed", "stale_quote"], "the canary did not reproduce the fault");
});

test("a tick in the office keeps an alert the phone switched back on, and shows it", async () => {
  const o = office({ row: { muted_alerts: ["payment_failed"] } });
  await o.loadNotifPrefs();
  o.net.row = { muted_alerts: [] };
  await o.setAlertMuted("stale_quote", true);
  assert.deepEqual(stored(o), ["stale_quote"]);
  assert.deepEqual(o.muted(), ["stale_quote"], "the screen follows the stored list");
});

test("an alert muted from the phone since the page loaded stays muted", async () => {
  const o = office({ row: { muted_alerts: [] } });
  await o.loadNotifPrefs();
  o.net.row = { muted_alerts: ["unpaid"] };
  await o.setAlertMuted("stale_quote", true);
  await o.setAlertMuted("stale_quote", false);
  assert.deepEqual(stored(o), ["unpaid"]);
});

test("All on / All off touch only the alert switches, over the stored list", async () => {
  const o = office({ row: { muted_alerts: [] } });
  await o.loadNotifPrefs();
  o.net.row = { muted_alerts: ["brief_sec_sales", "late_job_phone_only"] };
  await o.setAllAlerts(false);
  assert.deepEqual(stored(o), ["brief_sec_sales", "late_job_phone_only", "payment_failed", "stale_quote", "unpaid"]);
  await o.setAllAlerts(true);
  assert.deepEqual(stored(o), ["brief_sec_sales", "late_job_phone_only"]);
});

test("quick presses each land, and the screen keeps the ones still waiting", async () => {
  const o = office({ row: { muted_alerts: [] } });
  await o.loadNotifPrefs();
  o.net.row = { muted_alerts: ["payment_failed"] };
  const presses = [o.setAlertMuted("stale_quote", true), o.setAlertMuted("unpaid", true)];
  await presses[0];
  assert.deepEqual(o.muted(), ["payment_failed", "stale_quote", "unpaid"], "the second press is not taken off the screen");
  await presses[1];
  assert.deepEqual(stored(o), ["payment_failed", "stale_quote", "unpaid"]);
});

test("a briefing choice is written the same way", async () => {
  const o = office({ row: { muted_alerts: ["payment_failed"] } });
  await o.loadNotifPrefs();
  o.net.row = { muted_alerts: [] };
  await o.setBriefPref("brief_open", true);
  assert.deepEqual(stored(o), ["brief_open"]);
});

test("when the stored list cannot be read at the press, the copy in memory is written as before", async () => {
  const o = office({ row: { muted_alerts: ["payment_failed"] } });
  await o.loadNotifPrefs();
  o.net.readError = { message: "down" };
  await o.setAlertMuted("stale_quote", true);
  assert.deepEqual(stored(o), ["payment_failed", "stale_quote"]);
});
