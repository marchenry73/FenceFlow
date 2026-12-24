// a740: the office's "customer told" after an email (dashboard.html,
// markCrewHoldToldAfterEmail; a729 / a731).
//
// Two faults, both on this branch only:
//  - "Email the customer" sent a second time moved "customer told" to the later
//    day, on the strip and (at its next pull) on the phone. The first day the
//    customer heard of this hold now stands.
//  - The email path stamped "told" for any login that can send mail; the hand
//    button needs EDIT_JOBS. Now both do. The send itself is not touched.
//
// The page's function is cut out of dashboard.html and run with stubs; the
// library runs as it is. Nothing touches a network.
//   node --test --import ./scripts/sandbox/register.mjs tests/a740-crew-hold-told-stamp-keeps-the-first-day.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./a27-pricelist-lib.mjs";
import { crewHoldShown, toldStampIso, mayMarkCrewHoldTold, readCrewHold } from "../website/js/lib/crew-hold.mjs";

const HELD = "2026-12-20T15:00:00.000Z";
const FIRST = "2026-12-21T09:00:00.000Z";

function page({ row, perms = ["EDIT_JOBS"], readFails = false, open = true } = {}) {
  const writes = [], notes = [], painted = [], homed = [];
  const job = { id: "j1", status: "ACCEPTED" };
  const db = {
    from: () => {
      const q = {
        select: () => q, eq: () => q, neq: () => q,
        update: (p) => { q.p = p; return q; },
        maybeSingle: async () => (readFails ? { data: null, error: { message: "offline" } } : { data: row ? { ...row } : null, error: null }),
        then: (ok) => { if (q.p) { writes.push(q.p); if (row) Object.assign(row, q.p); } return ok({ data: row ? [{ id: "j1" }] : [], error: null }); },
      };
      return q;
    },
  };
  const markCrewHoldTold = async (d, id, at) => {
    const { error } = await d.from("jobs").update({ customer_notified_at: at }).eq("id", id).neq("blocked_reason", "").select("id");
    return !error && !!row;
  };
  const fns = load(["markCrewHoldToldAfterEmail"], {
    db, markCrewHoldTold, readCrewHold, crewHoldShown, toldStampIso, mayMarkCrewHoldTold,
    hasPerm: (p) => perms.includes(p), tr: (k) => k, plainError: (e) => e,
    msg: (box, text, kind) => notes.push([box, text, kind]),
    paintCrewHold: async (j, fresh) => painted.push([j.id, fresh]),
    noteCrewHoldRow: (id, r) => homed.push([id, r.customer_notified_at]),
  }, `let openJob = ${open ? "{ id: 'j1', status: 'ACCEPTED' }" : "null"};
     let crewHoldOn = ${open ? `{ jobId: 'j1', hold: { since: new Date('${HELD}') } }` : "null"};
     let crewHolds = [{ id: 'j1', blocked_reason: 'dog', blocked_at: '${HELD}', customer_notified_at: ${row?.customer_notified_at ? `'${row.customer_notified_at}'` : "null"} }];`);
  return { ...fns, job, writes, notes, painted, homed, row };
}

test("a second email about the same hold keeps the first day the customer was told", async () => {
  const p = page({ row: { blocked_reason: "dog", blocked_at: HELD, customer_notified_at: FIRST } });
  await p.markCrewHoldToldAfterEmail("j1");
  assert.deepEqual(p.writes, [], "nothing written over the first stamp");
  assert.equal(p.row.customer_notified_at, FIRST);
  assert.deepEqual(p.painted, [["j1", true]], "the strip is read back");
  assert.deepEqual(p.notes.at(-1), ["jhCrewHoldMsg", "crewHoldMarked", "ok"]);
});

test("the first email about a hold stamps it, and so does one about a NEW hold after an old stamp", async () => {
  const fresh = page({ row: { blocked_reason: "dog", blocked_at: HELD, customer_notified_at: null } });
  await fresh.markCrewHoldToldAfterEmail("j1");
  assert.equal(fresh.writes.length, 1);
  assert.ok(Date.parse(fresh.row.customer_notified_at) >= Date.parse(HELD));
  // An earlier stop's stamp, from before this hold: not told about this one.
  const older = page({ row: { blocked_reason: "dog", blocked_at: HELD, customer_notified_at: "2026-12-01T00:00:00.000Z" } });
  await older.markCrewHoldToldAfterEmail("j1");
  assert.equal(older.writes.length, 1);
  assert.notEqual(older.row.customer_notified_at, "2026-12-01T00:00:00.000Z");
});

test("a failed read does not stop the stamp (as before), and a closed sheet still tells Home", async () => {
  const p = page({ row: { blocked_reason: "dog", blocked_at: HELD, customer_notified_at: null }, readFails: true });
  await p.markCrewHoldToldAfterEmail("j1");
  assert.equal(p.writes.length, 1);
  const shut = page({ row: { blocked_reason: "dog", blocked_at: HELD, customer_notified_at: null }, open: false });
  await shut.markCrewHoldToldAfterEmail("j1");
  assert.equal(shut.writes.length, 1);
  assert.equal(shut.homed.length, 1);
});

test("a login without EDIT_JOBS sends the email but stamps nothing, and is told so", async () => {
  const p = page({ row: { blocked_reason: "dog", blocked_at: HELD, customer_notified_at: null }, perms: ["SEND_EMAIL"] });
  await p.markCrewHoldToldAfterEmail("j1");
  assert.deepEqual(p.writes, []);
  assert.equal(p.row.customer_notified_at, null);
  assert.deepEqual(p.notes, [["jhCrewHoldMsg", "crewHoldStampNone", "err"]]);
});
