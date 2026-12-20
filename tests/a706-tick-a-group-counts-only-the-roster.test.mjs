// A706 -- staff admin, Email clients, "Tick a group": a company that joined
// after the roster was drawn has no box yet. It must not be counted among the
// group's companies that "cannot be mailed" (a705 left this open).
//
// Run with:  node --test tests/a706-tick-a-group-counts-only-the-roster.test.mjs
//
// emGroupTicks() is executed here, not grepped; the wiring check below makes
// sure the page passes the boxes it actually shows.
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
const TICKS = region(ADMIN, "function emGroupTicks(", "/* Replaces the ticks");
const TICK_GROUP = region(ADMIN, "function emTickGroup(key) {", "function emUpdateCount() {");

// eslint-disable-next-line no-new-func
const { emGroupTicks } = new Function(`
  ${HEALTH}
  ${GROUP}
  ${TICKS}
  return { emGroupTicks };
`)();

const NOW = Date.parse("2026-12-20T12:00:00Z");
const row = (over) => Object.assign({
  id: "c1", name: "Co", joined_at: "2026-01-01T00:00:00Z", suspended: false,
  subscription_status: "active", trial_ends_at: null,
  active_people_30d: 1, jobs_30d: 2, quotes_30d: 1
}, over);

test("a company with no box on the roster is neither ticked nor counted as unmailable", () => {
  const all = [
    row({ id: "a" }),             // on the roster, mailable
    row({ id: "b" }),             // on the roster, no address
    row({ id: "late" }),          // joined after the roster was drawn
  ];
  const shown = new Set(["a", "b"]);
  const r = emGroupTicks(all, new Set(["a"]), "paying", NOW, shown);
  assert.deepEqual(r, { ticked: ["a"], left: 1 }, "only b cannot be mailed");
});

test("a newcomer is not ticked even if it somehow reads as mailable", () => {
  const all = [row({ id: "a" }), row({ id: "late" })];
  const r = emGroupTicks(all, new Set(["a", "late"]), "paying", NOW, new Set(["a"]));
  assert.deepEqual(r, { ticked: ["a"], left: 0 });
});

test("without a roster set the count is as before (every company in the group)", () => {
  const all = [row({ id: "a" }), row({ id: "late" })];
  assert.deepEqual(emGroupTicks(all, new Set(["a"]), "paying", NOW), { ticked: ["a"], left: 1 });
});

test("the page passes the ids of the boxes it shows", () => {
  assert.match(TICK_GROUP, /const shown = new Set\(boxes\.map\(b => b\.value\)\);/);
  assert.match(TICK_GROUP, /emGroupTicks\(clients \|\| \[\], mailable, key, Date\.now\(\), shown\)/);
});
