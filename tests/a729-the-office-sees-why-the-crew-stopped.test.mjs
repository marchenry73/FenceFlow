// a729: the office sees why a crew stopped a job, and can tell the customer
// (asked in August; found open by the 23 Dec inventory: blocked_reason and
// customer_must_clear were synced by the phone and read nowhere in website/).
//
// js/lib/crew-hold.mjs runs against a fake database; the job sheet's wiring
// is read as text, as a724 reads the quote lock's. Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  crewText, crewHoldShown, mayMarkCrewHoldTold, readCrewHold, markCrewHoldTold, crewHoldLetter, CREW_HOLD_COLUMNS,
} from "../website/js/lib/crew-hold.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const DASH = read("website/dashboard.html");
const phoneString = (lang, name) => {
  const xml = read(`app/src/main/res/values${lang === "en" ? "" : "-" + lang}/strings.xml`);
  const m = xml.match(new RegExp(`<string name="${name}">([^<]*)</string>`));
  assert.ok(m, `${lang} ${name}`);
  return m[1].replace(/\\'/g, "'");
};

test("crewText keeps the crew's lines and drops control characters", () => {
  assert.equal(crewText("  locked gate \r\n\r\n\r\n dog\u0007 in yard  "), "locked gate\n\ndog in yard");
  assert.equal(crewText(null), "");
  assert.equal(crewText("x".repeat(5000)).length, 1000);
  assert.equal(crewText("a‮b"), "a b", "no bidi override reaches the office or the letter");
});

test("crewHoldShown: only while a reason is written, and a 'told' from before the hold is not about it", () => {
  assert.equal(crewHoldShown(null), null);
  assert.equal(crewHoldShown({ blocked_reason: "" }), null);
  assert.equal(crewHoldShown({ blocked_reason: "   \n " }), null);
  assert.equal(crewHoldShown({ blocked_reason: "gate locked", cancelled_at: "2026-12-20T10:00:00Z" }), null, "a cancelled job is over");

  const h = crewHoldShown({ blocked_reason: " gate locked ", customer_must_clear: "shed on the line",
    blocked_at: "2026-12-20T15:00:00Z", customer_notified_at: null });
  assert.equal(h.reason, "gate locked");
  assert.equal(h.mustClear, "shed on the line");
  assert.equal(h.since.toISOString(), "2026-12-20T15:00:00.000Z");
  assert.equal(h.toldAt, null);

  const told = crewHoldShown({ blocked_reason: "dog", blocked_at: "2026-12-20T15:00:00Z", customer_notified_at: "2026-12-20T16:00:00Z" });
  assert.equal(told.toldAt.toISOString(), "2026-12-20T16:00:00.000Z");
  // The phone keeps the stamp when a reason is edited rather than emptied.
  const earlier = crewHoldShown({ blocked_reason: "dog", blocked_at: "2026-12-21T15:00:00Z", customer_notified_at: "2026-12-20T16:00:00Z" });
  assert.equal(earlier.toldAt, null);
  // An old phone that wrote a reason with no stamp: shown, with no day.
  const bare = crewHoldShown({ blocked_reason: "dog", blocked_at: "garbage", customer_notified_at: "2026-12-20T16:00:00Z" });
  assert.equal(bare.since, null);
  assert.ok(bare.toldAt, "with no day to compare, a stamp counts");
  assert.equal(bare.mustClear, "");
});

test("who may stamp 'told': whoever may edit jobs", () => {
  assert.equal(mayMarkCrewHoldTold((p) => p === "EDIT_JOBS"), true);
  assert.equal(mayMarkCrewHoldTold(() => false), false);
  assert.equal(mayMarkCrewHoldTold((p) => (p === "EDIT_JOBS" ? "yes" : false)), false, "only a real true");
  assert.equal(mayMarkCrewHoldTold(undefined), false);
});

function fakeDb(rows, opts = {}) {
  const calls = [];
  return {
    calls,
    from(tb) {
      const q = { tb, filters: [], op: "select" };
      const run = async () => {
        if (opts.throws) throw new Error(opts.throws);
        if (opts.error) return { data: null, error: { message: opts.error } };
        const hit = rows.filter((r) => q.filters.every((f) => f(r)));
        if (q.op === "update") hit.forEach((r) => Object.assign(r, q.payload));
        return { data: q.one ? hit[0] ?? null : hit.map((r) => ({ id: r.id })), error: null };
      };
      const api = {
        select(c) { calls.push(["select", tb, c]); return api; },
        update(p) { q.op = "update"; q.payload = p; calls.push(["update", tb, p]); return api; },
        eq(k, v) { q.filters.push((r) => r[k] === v); calls.push(["eq", k, v]); return api; },
        neq(k, v) { q.filters.push((r) => r[k] !== v); calls.push(["neq", k, v]); return api; },
        maybeSingle() { q.one = true; return run(); },
        then(a, b) { return run().then(a, b); },
      };
      return api;
    },
  };
}

test("readCrewHold reads the five columns of one job; a failed read throws", async () => {
  const db = fakeDb([{ id: "j1", blocked_reason: "dog" }]);
  assert.deepEqual(await readCrewHold(db, "j1"), { id: "j1", blocked_reason: "dog" });
  assert.deepEqual(db.calls.slice(0, 2), [["select", "jobs", CREW_HOLD_COLUMNS], ["eq", "id", "j1"]]);
  assert.equal(CREW_HOLD_COLUMNS, "blocked_reason, blocked_at, customer_must_clear, customer_notified_at, cancelled_at");
  await assert.rejects(readCrewHold(fakeDb([], { error: "x" }), "j1"));
});

test("markCrewHoldTold writes one column, only while the hold stands, and says when nothing took it", async () => {
  const rows = [{ id: "j1", blocked_reason: "dog", customer_notified_at: null }, { id: "j2", blocked_reason: "", customer_notified_at: null }];
  const db = fakeDb(rows);
  assert.equal(await markCrewHoldTold(db, "j1", "2026-12-23T10:00:00.000Z"), true);
  assert.equal(rows[0].customer_notified_at, "2026-12-23T10:00:00.000Z");
  assert.deepEqual(db.calls.find((c) => c[0] === "update"), ["update", "jobs", { customer_notified_at: "2026-12-23T10:00:00.000Z" }]);
  assert.ok(db.calls.some((c) => c[0] === "neq" && c[1] === "blocked_reason" && c[2] === ""));
  // The crew cleared the hold meanwhile: nothing is written, and it is said.
  assert.equal(await markCrewHoldTold(db, "j2", "2026-12-23T10:00:00.000Z"), false);
  assert.equal(rows[1].customer_notified_at, null);
  assert.deepEqual(await markCrewHoldTold(fakeDb(rows, { error: "denied" }), "j1", "x"), { error: "denied" });
  assert.deepEqual(await markCrewHoldTold(fakeDb(rows, { throws: "offline" }), "j1", "x"), { error: "offline" });
});

test("the letter: the phone's own words, a day instead of 'today', nothing empty printed", () => {
  const facts = { customerName: "Pat TESTONLY", address: "1 Test Lane", heldOn: "December 20, 2026",
    reason: "Gate was locked", mustClear: "Old shed\nwood pile", companyName: "TESTONLY Fence Co", companyPhone: "555-0100" };
  const en = crewHoldLetter(facts, "en");
  assert.equal(en.subject, phoneString("en", "jsec_blocked_email_subject"));
  assert.equal(en.text, [
    "Hi Pat TESTONLY,", "",
    "We weren't able to finish the fence at 1 Test Lane on December 20, 2026.", "",
    "What happened: Gate was locked", "",
    "Before we come back, we need this cleared:", "Old shed\nwood pile", "",
    phoneString("en", "jsec_blocked_msg_debris"), "",
    phoneString("en", "jsec_blocked_msg_call_us"), "",
    "TESTONLY Fence Co", "555-0100",
  ].join("\n"));
  assert.doesNotMatch(en.text, /today/i, "the office may write days later");

  for (const lang of ["es", "fr"]) {
    const l = crewHoldLetter(facts, lang);
    assert.equal(l.subject, phoneString(lang, "jsec_blocked_email_subject"), lang);
    for (const k of ["jsec_blocked_msg_need_cleared", "jsec_blocked_msg_debris", "jsec_blocked_msg_call_us"])
      assert.ok(l.text.includes(phoneString(lang, k)), `${lang} ${k}`);
    assert.ok(l.text.includes(phoneString(lang, "jsec_blocked_msg_what_happened").replace("%1$s", "Gate was locked")), lang);
    assert.ok(l.text.includes("December 20, 2026"), lang);
  }

  const lean = crewHoldLetter({ reason: "dog" }, "en").text;
  assert.equal(lean, ["Hello,", "", "We weren't able to finish the fence at your property.", "", "What happened: dog", "",
    phoneString("en", "jsec_blocked_msg_call_us"), "", "Thank you"].join("\n"));
  assert.doesNotMatch(lean, /cleared:/, "no list heading with nothing under it");
  assert.equal(crewHoldLetter({ reason: "dog" }, "de").subject, phoneString("en", "jsec_blocked_email_subject"), "an unknown language is English");
  assert.doesNotMatch(crewHoldLetter({ reason: "dog", customerName: "A\u0000B" }, "en").text, /\u0000/);
});

// ------------------------------------------------------------ the office --

const fnBody = (start, end) => {
  const a = DASH.indexOf(start);
  assert.ok(a >= 0, start);
  const b = DASH.indexOf(end, a + start.length);
  assert.ok(b > a, end);
  return DASH.slice(a, b);
};

test("the job sheet: a strip at the top, hidden until this job's read says there is a hold, theme tokens, 44px buttons", () => {
  const strip = fnBody('<div id="jhCrewHold"', '<div class="jh-label" data-t="jobHdrPathLabel">');
  assert.ok(DASH.indexOf('<div id="jhCrewHold"') > DASH.indexOf('<div class="panel" id="jobHeaderPanel">'));
  assert.match(strip, /role="status" style="display:none;[^"]*background:var\(--warn-bg\);color:var\(--warn-fg\)"/);
  for (const id of ["jhCrewHoldEmail", "jhCrewHoldCopy", "jhCrewHoldMark"])
    assert.match(strip, new RegExp(`id="${id}" type="button" style="[^"]*min-height:44px"`), id);
  assert.match(strip, /white-space:pre-line/, "the crew's own line breaks are kept");

  const paint = fnBody("async function paintCrewHold(", "async function crewHoldLetterFor(");
  const hide = paint.indexOf("box.style.display = 'none'");
  assert.ok(hide > 0 && hide < paint.indexOf("await readCrewHold("), "the previous job's strip is hidden before the read");
  assert.ok(paint.indexOf("if (openJob !== j) return;") > paint.indexOf("await readCrewHold("), "a sheet switched meanwhile is left alone");
  assert.match(paint, /crewHoldShown\(row\)/);
  assert.doesNotMatch(paint, /innerHTML/, "the crew's words are text, never markup");
  assert.match(paint, /\$\('jhCrewHoldEmail'\)\.style\.display = canUseMail \? '' : 'none';/);
  assert.match(paint, /!hold\.toldAt && mayMarkCrewHoldTold\(hasPerm\)/);
  // Once per opening, cancelled jobs too (the read hides it); never from
  // renderJobHeader, which a language change re-runs and which must not fetch (a310).
  assert.match(DASH, /\n  renderJobHeader\(\);\n[^\n]*\n  paintCrewHold\(openJob\);/);
  const header = fnBody("function renderJobHeader(){", "\n}\n");
  assert.doesNotMatch(header, /paintCrewHold/);
});

test("Copy writes the clipboard inside the click when the letter is ready (Safari's rule)", () => {
  const copy = fnBody("async function copyCrewHoldLetter(", "async function emailCrewHold(");
  assert.match(copy, /const letter = on\.letter \|\| await crewHoldLetterFor\(/, "no wait at all when the letter was built at paint");
  assert.match(copy, /navigator\.clipboard\.writeText\(letter\.text\)/);
  assert.match(copy, /tr\('crewHoldCopyFailed'\)/);
});

test("'customer told' is stamped only after a confirmed send, or by the button after a confirm", () => {
  const email = fnBody("async function emailCrewHold(", "async function markCrewHoldToldAfterEmail(");
  assert.match(email, /openCompose\(\{[^}]*crewHoldToldFor: j\.id/);
  assert.doesNotMatch(email, /markCrewHoldTold\(/, "opening the letter tells nobody anything");
  assert.match(DASH, /crewHoldToldFor: o\.crewHoldToldFor \|\| null,/);
  const sent = fnBody("function composeSent(c, body){", "\n}\n");
  // With what the letter said (a743): a hold the crew rewrote meanwhile is not stamped.
  assert.match(sent, /if \(c\.crewHoldToldFor\) markCrewHoldToldAfterEmail\(c\.crewHoldToldFor, c\.crewHoldAbout\);/);
  assert.equal((DASH.match(/markCrewHoldToldAfterEmail\(/g) ?? []).length, 2, "defined once, called once: from composeSent");

  const after = fnBody("async function markCrewHoldToldAfterEmail(", "async function markCrewHoldToldByHand(");
  assert.match(after, /if \(got !== true\)/, "a refused or failed stamp is said, never swallowed");
  assert.match(after, /'crewHoldStampFailed'/);
  assert.match(after, /'crewHoldStampNone'/);

  const hand = fnBody("async function markCrewHoldToldByHand(", "\n}\n");
  assert.match(hand, /if \(!on \|\| !mayMarkCrewHoldTold\(hasPerm\)\) return;/);
  assert.ok(hand.indexOf("confirm(tr('crewHoldMarkAsk'))") < hand.indexOf("markCrewHoldTold(db"), "asked first");
  // (lastIndexOf: since a743 the strip is also read again, earlier, when the crew changed the hold and nothing is written.)
  assert.ok(hand.lastIndexOf("paintCrewHold(j, true)") > hand.indexOf("markCrewHoldTold(db"), "read back after the write");
  assert.equal((DASH.match(/markCrewHoldTold\(db/g) ?? []).length, 2, "two writers: after a send, and by hand");
  for (const [id, fn] of [["jhCrewHoldCopy", "copyCrewHoldLetter"], ["jhCrewHoldEmail", "emailCrewHold"], ["jhCrewHoldMark", "markCrewHoldToldByHand"]])
    assert.match(DASH, new RegExp(`\\$\\('${id}'\\)\\.addEventListener\\('click', ${fn}\\);`), id);
  assert.doesNotMatch(DASH, /update\(\{\s*blocked_reason/, "the office never writes the crew's reason");
});

test("every new office text in en, es and fr", () => {
  const keys = ["crewHoldHead", "crewHoldHeadOn", "crewHoldWhat", "crewHoldMustClear", "crewHoldNotTold", "crewHoldToldOn",
    "crewHoldEmailBtn", "crewHoldCopyBtn", "crewHoldMarkBtn", "crewHoldCopied", "crewHoldCopyFailed", "crewHoldMarkAsk",
    "crewHoldMarked", "crewHoldMarkFailed", "crewHoldMarkNone", "crewHoldStampFailed", "crewHoldStampNone", "crewHoldChanged", "crewHoldChangedHand"];
  const used = [...DASH.matchAll(/(?:tr\(|data-t=")'?(crewHold\w+)/g)].map((m) => m[1]);
  for (const k of used) assert.ok(keys.includes(k), `${k} is listed here`);
  for (const lang of ["en", "es", "fr"]) {
    const src = read(`website/js/i18n/${lang}.mjs`);
    for (const k of keys) assert.match(src, new RegExp(`\\b${k}:'[^']+'`), `${lang} ${k}`);
    for (const k of ["crewHoldHeadOn", "crewHoldWhat", "crewHoldMustClear", "crewHoldToldOn", "crewHoldMarkFailed", "crewHoldStampFailed"])
      assert.equal((src.match(new RegExp(`\\b${k}:'[^']*%s`, "g")) ?? []).length, 1, `${lang} ${k} has its %s`);
  }
});
