// a743: "customer told" is only stamped on the hold the letter was about.
//
// Review, 24 Dec (the office's crew-hold strip of 23 Dec, not live). The
// letter is written from the strip as it was read when the job was opened,
// and the compose window can sit open. If the crew rewrote the reason on the
// phone meanwhile ("dog in the yard" at 9:00, "hit a gas line" at 9:05), the
// 9:00 letter sent at 9:10 stamped "customer told" on the gas line: the strip,
// Home and the phone all said the customer knew. Now the send carries what the
// letter said, and a hold whose words differ is not stamped; the office is
// told, and the strip is read again.
//
// The page's functions are cut out of dashboard.html and run with stubs; the
// library runs as it is. Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { grab, load, tlLangText } from "./a27-pricelist-lib.mjs";
import { crewHoldShown, crewHoldSameAs, toldStampIso, mayMarkCrewHoldTold, readCrewHold } from "../website/js/lib/crew-hold.mjs";

const HELD = "2026-12-20T15:00:00.000Z";

function page({ row, open = true } = {}) {
  const writes = [], notes = [], painted = [];
  const db = { from: () => {
    const q = {
      select: () => q, eq: () => q, neq: () => q,
      update: (p) => { q.p = p; return q; },
      maybeSingle: async () => ({ data: row ? { ...row } : null, error: null }),
      then: (ok) => { if (q.p) { writes.push(q.p); Object.assign(row, q.p); } return ok({ data: [{ id: "j1" }], error: null }); },
    };
    return q;
  } };
  const markCrewHoldTold = async (d, id, at) => {
    await d.from("jobs").update({ customer_notified_at: at }).eq("id", id).neq("blocked_reason", "").select("id");
    return true;
  };
  const fns = load(["markCrewHoldToldAfterEmail"], {
    db, markCrewHoldTold, readCrewHold, crewHoldShown, crewHoldSameAs, toldStampIso, mayMarkCrewHoldTold,
    hasPerm: () => true, tr: (k) => k, plainError: (e) => e,
    msg: (box, text, kind) => notes.push([box, text, kind]),
    paintCrewHold: async (j, fresh) => painted.push([j.id, fresh]),
    noteCrewHoldRow() {},
  }, `let openJob = ${open ? "{ id: 'j1', status: 'ACCEPTED' }" : "null"}; let crewHoldOn = null; let crewHolds = [];`);
  return { ...fns, writes, notes, painted, row };
}

test("the crew rewrote the reason while the letter was open: the new hold is NOT marked as told", async () => {
  const p = page({ row: { blocked_reason: "hit a gas line", blocked_at: HELD, customer_must_clear: "", customer_notified_at: null } });
  await p.markCrewHoldToldAfterEmail("j1", { reason: "dog in the yard", mustClear: "" });
  assert.deepEqual(p.writes, []);
  assert.equal(p.row.customer_notified_at, null);
  assert.deepEqual(p.notes, [["jhCrewHoldMsg", "crewHoldChanged", "err"]]);
  assert.deepEqual(p.painted, [["j1", true]], "the strip is read again, so the office sees the new words");
});

test("a longer list of what to clear is a change too; the sheet closed: said on the Jobs page", async () => {
  const p = page({ row: { blocked_reason: "dog in the yard", blocked_at: HELD, customer_must_clear: "the shed\nthe old posts", customer_notified_at: null }, open: false });
  await p.markCrewHoldToldAfterEmail("j1", { reason: "dog in the yard", mustClear: "the shed" });
  assert.deepEqual(p.writes, []);
  assert.deepEqual(p.notes, [["jobsMsg", "crewHoldChanged", "err"]]);
  assert.deepEqual(p.painted, []);
});

test("the same words (saved again, spaced differently, a later blocked_at): stamped as before", async () => {
  const p = page({ row: { blocked_reason: "dog  in the yard ", blocked_at: "2026-12-21T08:00:00.000Z", customer_must_clear: "the shed", customer_notified_at: null } });
  await p.markCrewHoldToldAfterEmail("j1", { reason: "dog in the yard", mustClear: "the shed" });
  assert.equal(p.writes.length, 1);
  assert.ok(Date.parse(p.row.customer_notified_at) >= Date.parse("2026-12-21T08:00:00.000Z"));
  assert.deepEqual(p.notes.at(-1), ["jhCrewHoldMsg", "crewHoldMarked", "ok"]);
});

test("a caller that names no letter (none today) stamps as a740 pins it", async () => {
  const p = page({ row: { blocked_reason: "hit a gas line", blocked_at: HELD, customer_must_clear: "", customer_notified_at: null } });
  await p.markCrewHoldToldAfterEmail("j1");
  assert.equal(p.writes.length, 1);
});

/** The hand button ("I told the customer"), with the strip as it was read when the job was opened. */
function hand({ row, strip, say = true, readFails = false }) {
  const writes = [], notes = [], painted = [];
  const btn = { disabled: false };
  const db = { from: () => {
    const q = {
      select: () => q, eq: () => q, neq: () => q,
      update: (p) => { q.p = p; return q; },
      maybeSingle: async () => (readFails ? { data: null, error: { message: "offline" } } : { data: { ...row }, error: null }),
      then: (ok) => { if (q.p) { writes.push(q.p); Object.assign(row, q.p); } return ok({ data: [{ id: "j1" }], error: null }); },
    };
    return q;
  } };
  const markCrewHoldTold = async (d, id, at) => {
    await d.from("jobs").update({ customer_notified_at: at }).eq("id", id).neq("blocked_reason", "").select("id");
    return true;
  };
  const fns = load(["markCrewHoldToldByHand"], {
    db, markCrewHoldTold, readCrewHold, crewHoldShown, crewHoldSameAs, toldStampIso, mayMarkCrewHoldTold,
    hasPerm: () => true, tr: (k) => k, plainError: (e) => e, confirm: () => say, $: () => btn,
    msg: (box, text, kind) => notes.push([box, text, kind]),
    paintCrewHold: async (j, fresh) => { painted.push([j.id, fresh]); btn.disabled = false; },
    ON: { jobId: "j1", hold: crewHoldShown(strip) },
  }, "let openJob = { id: 'j1', status: 'ACCEPTED' }; const crewHoldOfOpenJob = () => ON;");
  return { ...fns, writes, notes, painted, row, btn };
}

test("the hand button: a hold the crew rewrote since the sheet was opened is shown, not marked", async () => {
  const strip = { blocked_reason: "dog in the yard", blocked_at: HELD, customer_must_clear: "" };
  const p = hand({ strip, row: { blocked_reason: "hit a gas line", blocked_at: "2026-12-21T08:00:00.000Z", customer_must_clear: "", customer_notified_at: null } });
  await p.markCrewHoldToldByHand();
  assert.deepEqual(p.writes, []);
  assert.deepEqual(p.painted, [["j1", true]]);
  assert.deepEqual(p.notes, [["jhCrewHoldMsg", "crewHoldChangedHand", "err"]]);
  assert.equal(p.btn.disabled, false, "the button works again on the new words");
});

test("the hand button: the same hold is marked as before, never before the hold's own stored time; a failed read still marks", async () => {
  const strip = { blocked_reason: "dog in the yard", blocked_at: HELD, customer_must_clear: "the shed" };
  const later = "2099-01-01T00:00:00.000Z";   // the phone's clock, ahead of this computer's
  const p = hand({ strip, row: { ...strip, blocked_at: later, customer_notified_at: null } });
  await p.markCrewHoldToldByHand();
  assert.equal(p.writes.length, 1);
  assert.equal(p.row.customer_notified_at, later, "stamped at the stored hold time, so it reads as told about THIS hold");
  assert.deepEqual(p.notes.at(-1), ["jhCrewHoldMsg", "crewHoldMarked", "ok"]);

  const off = hand({ strip, row: { ...strip, customer_notified_at: null }, readFails: true });
  await off.markCrewHoldToldByHand();
  assert.equal(off.writes.length, 1);
  const no = hand({ strip, row: { ...strip, customer_notified_at: null }, say: false });
  await no.markCrewHoldToldByHand();
  assert.deepEqual(no.writes, [], "No in the question writes nothing");
});

test("crewHoldSameAs compares the words the strip showed, cleaned the same way", () => {
  const shown = crewHoldShown({ blocked_reason: "dog in the yard", customer_must_clear: "the shed", blocked_at: HELD });
  assert.equal(crewHoldSameAs(shown, { reason: shown.reason, mustClear: shown.mustClear }), true);
  assert.equal(crewHoldSameAs(shown, { reason: "dog in the yard", mustClear: "" }), false);
  assert.equal(crewHoldSameAs(shown, { reason: "Dog in the yard", mustClear: "the shed" }), false);
  assert.equal(crewHoldSameAs(null, { reason: "x", mustClear: "" }), false);
  assert.equal(crewHoldSameAs(shown, null), false);
});

test("the send carries what the letter said, and the words exist in en, es and fr", () => {
  const send = grab("emailCrewHold");
  assert.match(send, /crewHoldToldFor: j\.id,[\s\S]*crewHoldAbout: \{ reason: on\.hold\.reason, mustClear: on\.hold\.mustClear \}/);
  const page = grab("composeSent");
  assert.match(page, /if \(c\.crewHoldToldFor\) markCrewHoldToldAfterEmail\(c\.crewHoldToldFor, c\.crewHoldAbout\);/);
  for (const lang of ["en", "es", "fr"]) {
    assert.equal(tlLangText(lang).split("crewHoldChanged:'").length, 2, lang);
    assert.equal(tlLangText(lang).split("crewHoldChangedHand:'").length, 2, lang);
  }
});
