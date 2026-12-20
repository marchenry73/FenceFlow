// A705 -- staff admin: the company list can be narrowed to one group, and the
// email view can tick one group (owner's ideas list, staff admin 6).
//
// Run with:  node --test tests/a705-staff-admin-company-groups.test.mjs
//
// One rule, inClientGroup(), serves both, and it is read from the same stored
// values the row's Status and "Using it" pills read, so a group never says
// something its rows contradict. The rule is executed here, not grepped.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ADMIN = readFileSync(new URL("../website/admin.html", import.meta.url), "utf8");

function region(src, from, to) {
  const i = src.indexOf(from);
  assert.ok(i !== -1, `landmark gone: ${from}`);
  const j = src.indexOf(to, i + from.length);
  assert.ok(j !== -1, `landmark gone: ${to}`);
  return src.slice(i, j);
}

const HEALTH = region(ADMIN, "function healthOf(c) {", "function healthRank(c) {");
const GROUP = region(ADMIN, "function inClientGroup(c, key, now) {", "/* The new end date is named");
const TICKS = region(ADMIN, "function emGroupTicks(all, mailable, key, now, shown) {", "/* Replaces the ticks");

// eslint-disable-next-line no-new-func
const { inClientGroup, emGroupTicks } = new Function(`
  ${HEALTH}
  ${GROUP}
  ${TICKS}
  return { inClientGroup, emGroupTicks };
`)();

const NOW = Date.parse("2026-12-20T12:00:00Z");
const DAY = 86400000;
const row = (over) => Object.assign({
  id: "c1", name: "Co", joined_at: "2026-01-01T00:00:00Z", suspended: false,
  subscription_status: "active", trial_ends_at: null,
  active_people_30d: 1, jobs_30d: 2, quotes_30d: 1
}, over);

test("status groups follow the stored status, as the Status pill does", () => {
  assert.equal(inClientGroup(row({ subscription_status: "active" }), "paying", NOW), true);
  assert.equal(inClientGroup(row({ subscription_status: "trialing" }), "trial", NOW), true);
  assert.equal(inClientGroup(row({ subscription_status: "trialing" }), "paying", NOW), false);
  assert.equal(inClientGroup(row({ subscription_status: "past_due" }), "past_due", NOW), true);
  assert.equal(inClientGroup(row({ subscription_status: "canceled" }), "cancelled", NOW), true);
  assert.equal(inClientGroup(row({ subscription_status: "pending" }), "paying", NOW), false);
});

test("a suspended company is only in Suspended: its pill says nothing else", () => {
  const held = row({ suspended: true, subscription_status: "past_due" });
  assert.equal(inClientGroup(held, "suspended", NOW), true);
  for (const k of ["paying", "trial", "trial_ending", "past_due", "cancelled"]) {
    assert.equal(inClientGroup(held, k, NOW), false, k);
  }
  assert.equal(inClientGroup(row(), "suspended", NOW), false);
});

test("trial ending: within 7 days, or already past while still marked trialing", () => {
  const t = (ms) => row({ subscription_status: "trialing", trial_ends_at: new Date(NOW + ms).toISOString() });
  assert.equal(inClientGroup(t(3 * DAY), "trial_ending", NOW), true);
  assert.equal(inClientGroup(t(7 * DAY), "trial_ending", NOW), true, "7 days is in");
  assert.equal(inClientGroup(t(7 * DAY + 60000), "trial_ending", NOW), false);
  assert.equal(inClientGroup(t(-2 * DAY), "trial_ending", NOW), true);
  assert.equal(inClientGroup(row({ subscription_status: "trialing" }), "trial_ending", NOW), false, "no end date");
  assert.equal(inClientGroup(row({ subscription_status: "trialing", trial_ends_at: "not a date" }), "trial_ending", NOW), false);
  assert.equal(inClientGroup(row({ subscription_status: "active", trial_ends_at: new Date(NOW).toISOString() }), "trial_ending", NOW), false);
});

test("never signed in, and quiet or dormant, read the same fields as their pills", () => {
  assert.equal(inClientGroup(row({ joined_at: null }), "not_started", NOW), true);
  assert.equal(inClientGroup(row(), "not_started", NOW), false);
  assert.equal(inClientGroup(row({ jobs_30d: 0, quotes_30d: 0 }), "not_using", NOW), true, "quiet");
  assert.equal(inClientGroup(row({ active_people_30d: 0, jobs_30d: 0, quotes_30d: 0 }), "not_using", NOW), true, "dormant");
  assert.equal(inClientGroup(row(), "not_using", NOW), false, "active");
  assert.equal(inClientGroup(row({ joined_at: null, jobs_30d: 0, quotes_30d: 0, active_people_30d: 0 }), "not_using", NOW), false,
    "never started is not a verdict on usage");
  const absent = { id: "x", subscription_status: "active", joined_at: "2026-01-01" };
  assert.equal(inClientGroup(absent, "not_using", NOW), false, "no counts from the database: not called dormant");
});

test("a company that left or is on hold is never in a 'come and use it' group (review 20 Dec)", () => {
  // These two groups are ticked to nudge companies into using the app; a
  // cancelled company drifts to dormant on its own, and a held one is on hold.
  const idle = { joined_at: null, active_people_30d: 0, jobs_30d: 0, quotes_30d: 0 };
  const quiet = { jobs_30d: 0, quotes_30d: 0 };
  for (const gone of [{ subscription_status: "canceled" }, { suspended: true }, { suspended: true, subscription_status: "trialing" }]) {
    assert.equal(inClientGroup(row({ ...idle, ...gone }), "not_started", NOW), false, JSON.stringify(gone));
    assert.equal(inClientGroup(row({ ...quiet, ...gone }), "not_using", NOW), false, JSON.stringify(gone));
  }
  assert.equal(inClientGroup(row({ ...idle, subscription_status: "trialing" }), "not_started", NOW), true);
  assert.equal(inClientGroup(row({ ...quiet, subscription_status: "past_due" }), "not_using", NOW), true);
  const all = [row({ id: "a", ...quiet }), row({ id: "b", ...quiet, subscription_status: "canceled" })];
  assert.deepEqual(emGroupTicks(all, new Set(["a", "b"]), "not_using", NOW), { ticked: ["a"], left: 0 });
});

test("Every company and an unknown key hide nothing; a missing row is in nothing", () => {
  assert.equal(inClientGroup(row({ suspended: true }), "all", NOW), true);
  assert.equal(inClientGroup(row(), "some-future-key", NOW), true);
  assert.equal(inClientGroup(undefined, "all", NOW), false);
});

test("ticking a group ticks only its mailable companies and counts the rest", () => {
  const all = [
    row({ id: "a", subscription_status: "trialing" }),
    row({ id: "b", subscription_status: "trialing" }),
    row({ id: "c", subscription_status: "active" }),
    row({ id: "d", subscription_status: "trialing", suspended: true }),
  ];
  const r = emGroupTicks(all, new Set(["a", "c", "d"]), "trial", NOW);
  assert.deepEqual(r.ticked, ["a"]);
  assert.equal(r.left, 1, "b is in the group but has no address");
  assert.deepEqual(emGroupTicks(all, new Set(), "paying", NOW), { ticked: [], left: 1 });
});

test("the page wires both boxes, in all three languages", () => {
  assert.match(ADMIN, /<select id="groupPick">/);
  assert.match(ADMIN, /<select id="emGroup">/);
  assert.match(ADMIN, /inClientGroup\(c, group, now\)/, "the list filters through the rule");
  assert.match(ADMIN, /\$\('emGroup'\)\.addEventListener\('change'/);
  assert.match(ADMIN, /\$\('groupPick'\)\.addEventListener\('change', renderCompaniesTable\)/);
  const keys = ["groupShow", "grpAll", "grpTrial", "grpTrialEnding", "grpPaying", "grpPastDue",
    "grpSuspended", "grpCancelled", "grpNotStarted", "grpNotUsing", "companiesEmptyGroup",
    "emGroupLabel", "emGroupNone", "emGroupTicked", "emGroupSomeLeft", "emGroupEmpty"];
  for (const k of keys) {
    const n = ADMIN.split(`${k}:'`).length - 1;
    assert.equal(n, 3, `${k} must be in en, es and fr (found ${n})`);
  }
  // Each option's value in the list box has its twin in the email box.
  const opts = (id) => [...region(ADMIN, `<select id="${id}">`, "</select>").matchAll(/value="([a-z_]+)"/g)].map(m => m[1]);
  assert.deepEqual(opts("emGroup"), opts("groupPick"));
});
