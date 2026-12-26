// Once her fence is booked, the quote page lets her put the day in her own
// calendar (Ideas 2026-12-26): a .ics file and Google Calendar's "add an
// event" link, under the "where the job stands" strip. An all-day event on the
// day the strip shows (the stored hour is the office's 08:00 default, not a
// promise); nothing for a day already gone, a finished job, or anything the
// strip itself does not show (not agreed, cancelled, a cancel asked). The
// quote link never goes into the event.
//
// The page's real functions run on stub elements. Nothing touches a network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const PAGE = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");
const grabFn = (name) => {
  const start = PAGE.indexOf("function " + name + "(");
  assert.ok(start > 0, "not found: " + name);
  let depth = 0;
  for (let j = PAGE.indexOf("{", start); j < PAGE.length; j++) {
    if (PAGE[j] === "{") depth++;
    else if (PAGE[j] === "}" && --depth === 0) return PAGE.slice(start, j + 1);
  }
  throw new Error("unbalanced: " + name);
};
const TABLE = PAGE.slice(PAGE.indexOf("const L = {"), PAGE.indexOf("\n};", PAGE.indexOf("const L = {")) + 3);
const L = new Function(TABLE + "; return L;")();
const FNS = ["tr", "progressSteps", "calendarDay", "calYmd", "calendarEvent", "icsEscape", "icsFold", "calUid",
  "icsFor", "googleCalendarUrl", "renderCalendarAdd"];
const lift = (lang, extra = "") => new Function("LANG", "$", "quote", "token", "URL", "Blob", "document", "location",
  `${TABLE}\n${FNS.map(grabFn).join("\n")}\n${extra}
  return { calendarDay, calendarEvent, icsFor, icsFold, icsEscape, calUid, googleCalendarUrl, renderCalendarAdd };`);
const fns = (lang = "en") => lift(lang)(lang);

// Local times, so the rule (her browser's day) is tested in whatever zone runs it.
const NOW = new Date(2027, 0, 4, 12, 0).getTime();
const BOOKED = new Date(2027, 0, 5, 8, 0).toISOString();
const APPROVED = { approvedAt: "2026-12-01T12:00:00Z", total: 5000, deposit: 0, scheduledDate: BOOKED,
  address: "1 Test Lane, Springfield", company: { name: "TESTONLY Fence Co", phone: "555-010-0000" } };
const TOKEN = "b7580000-0000-4000-8000-00000000000b";
const unfold = (s) => s.replace(/\r\n /g, "");

// ------------------------------------------------------------------ the rule --

test("offered for a booked day from today on, as the strip shows it", () => {
  const { calendarDay } = fns();
  const day = calendarDay(APPROVED, NOW);
  assert.equal(day.getFullYear(), 2027); assert.equal(day.getMonth(), 0); assert.equal(day.getDate(), 5);
  assert.equal(day.getHours(), 0, "the day, not the hour");
  // The install day itself still counts; the day after it does not.
  assert.ok(calendarDay(APPROVED, new Date(2027, 0, 5, 23, 0).getTime()));
  assert.equal(calendarDay(APPROVED, new Date(2027, 0, 6, 0, 1).getTime()), null);
  // A deposit still owed does not stop it: the day is booked.
  assert.ok(calendarDay({ ...APPROVED, deposit: 500, depositDue: 500 }, NOW));
  // Signed in person, not finished: the strip shows nothing, so neither does this.
  assert.equal(calendarDay({ signedAt: "2026-12-01T12:00:00Z", scheduledDate: BOOKED }, NOW), null);
});

test("nothing where there is no day to add", () => {
  const { calendarDay } = fns();
  assert.equal(calendarDay(null, NOW), null);
  assert.equal(calendarDay({ ...APPROVED, scheduledDate: undefined }, NOW), null, "no date");
  assert.equal(calendarDay({ ...APPROVED, scheduledDate: "not a date" }, NOW), null, "unreadable date");
  assert.equal(calendarDay({ ...APPROVED, workFinished: true }, NOW), null, "finished");
  assert.equal(calendarDay({ ...APPROVED, approvedAt: null }, NOW), null, "not agreed");
  assert.equal(calendarDay({ ...APPROVED, cancelledAt: "2026-12-10T00:00:00Z" }, NOW), null, "cancelled");
  assert.equal(calendarDay({ ...APPROVED, paymentsStopped: true }, NOW), null, "declined after the yes");
  assert.equal(calendarDay({ ...APPROVED, cancelRequest: { askedAt: "2026-12-11T00:00:00Z" } }, NOW), null, "cancel asked");
});

// ------------------------------------------------------------------ the file --

test("an all-day event on that day, ending the next, in her language, with the address and the company's phone", () => {
  for (const lang of ["en", "es", "fr"]) {
    const f = fns(lang);
    const ev = f.calendarEvent(APPROVED, f.calendarDay(APPROVED, NOW));
    assert.equal(ev.start, "20270105"); assert.equal(ev.end, "20270106");
    assert.equal(ev.title, L[lang].calTitle.replace("%s", "TESTONLY Fence Co"));
    assert.ok(ev.note.startsWith(L[lang].calNote.replace("%s", "TESTONLY Fence Co")), lang);
    assert.ok(ev.note.includes(L[lang].calCall.replace("%s", "555-010-0000")), lang);
    const raw = f.icsFor(ev, f.calUid(TOKEN), Date.UTC(2027, 0, 4, 17, 0, 0));
    assert.ok(!/[^\r]\n/.test(raw), "only CRLF line ends");
    const ics = unfold(raw);
    assert.match(ics, /^BEGIN:VCALENDAR\r\nVERSION:2\.0\r\n/);
    assert.match(ics, /\r\nDTSTART;VALUE=DATE:20270105\r\n/);
    assert.match(ics, /\r\nDTEND;VALUE=DATE:20270106\r\n/);
    assert.match(ics, /\r\nDTSTAMP:20270104T170000Z\r\n/);
    assert.match(ics, /\r\nLOCATION:1 Test Lane\\, Springfield\r\n/);
    assert.match(ics, /\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n$/);
  }
});

test("the end rolls over a month and a year", () => {
  const f = fns();
  assert.equal(f.calendarEvent(APPROVED, new Date(2026, 11, 31)).end, "20270101");
  assert.equal(f.calendarEvent(APPROVED, new Date(2028, 1, 28)).end, "20280229");
});

test("no company phone, no address: those lines are left out, never empty", () => {
  const f = fns();
  const q = { ...APPROVED, address: "  ", company: { name: "" } };
  const ev = f.calendarEvent(q, f.calendarDay(q, NOW));
  assert.equal(ev.where, "");
  assert.ok(!ev.note.includes("\n"));
  assert.ok(ev.title.includes(L.en.yourContractor));
  const ics = f.icsFor(ev, f.calUid(TOKEN), NOW);
  assert.ok(!/LOCATION:/.test(ics));
  assert.ok(!/location=/.test(f.googleCalendarUrl(ev)));
});

test("typed names cannot break the file: escaped, folded at 75 octets, a character never split", () => {
  const f = fns("fr");
  const q = { ...APPROVED, address: "12, rue de l’Église; bâtiment B\nporte 3 \\ arrière",
    company: { name: "Clôtures Ébène & Fils, «TESTONLY»; très très très très très longue raison sociale" } };
  const ics = f.icsFor(f.calendarEvent(q, f.calendarDay(q, NOW)), f.calUid(TOKEN), NOW);
  for (const line of ics.split("\r\n")) assert.ok(Buffer.byteLength(line, "utf8") <= 75, line);
  const flat = unfold(ics);
  assert.ok(flat.includes("LOCATION:12\\, rue de l’Église\\; bâtiment B\\nporte 3 \\\\ arrière"), flat);
  assert.ok(!Buffer.from(ics, "utf8").toString("utf8").includes("�"));
  assert.equal(f.icsFold("x".repeat(75)), "x".repeat(75));
  assert.equal(f.icsFold("x".repeat(76)), "x".repeat(75) + "\r\n x");
  assert.equal(unfold(f.icsFold("é".repeat(100))), "é".repeat(100));
});

test("the quote link and its token never go into the event", () => {
  const f = fns();
  const ev = f.calendarEvent(APPROVED, f.calendarDay(APPROVED, NOW));
  const uid = f.calUid(TOKEN);
  const ics = f.icsFor(ev, uid, NOW) + f.googleCalendarUrl(ev);
  assert.ok(!ics.includes(TOKEN) && !ics.includes("b7580000") && !/quote\.html|[?&]t=/.test(ics));
  assert.match(uid, /^install-[0-9a-f]{8}@fenceflowapp\.com$/);
  assert.equal(uid, f.calUid(TOKEN), "the same quote, the same event");
  assert.notEqual(uid, f.calUid(TOKEN.replace(/b$/, "c")));
});

test("the Google link adds the same all-day event", () => {
  const f = fns("es");
  const ev = f.calendarEvent(APPROVED, f.calendarDay(APPROVED, NOW));
  const u = new URL(f.googleCalendarUrl(ev));
  assert.equal(u.origin + u.pathname, "https://calendar.google.com/calendar/render");
  assert.equal(u.searchParams.get("action"), "TEMPLATE");
  assert.equal(u.searchParams.get("dates"), "20270105/20270106");
  assert.equal(u.searchParams.get("text"), ev.title);
  assert.equal(u.searchParams.get("location"), "1 Test Lane, Springfield");
  assert.equal(u.searchParams.get("details"), ev.note);
});

// ------------------------------------------------------------------ the page --

function draw(q, lang = "en") {
  const els = {};
  const $ = (id) => (els[id] ??= { id, style: { display: "none" }, textContent: "", href: "", onclick: null });
  const made = [];
  const doc = { createElement: () => { const a = { click() { a.clicked = true; } }; made.push(a); return a; },
    body: { appendChild() {}, removeChild() {} } };
  const blobs = [];
  class FakeBlob { constructor(parts, opts) { this.text = parts.join(""); this.type = opts.type; blobs.push(this); } }
  const url = { createObjectURL: (b) => "blob:fake/" + blobs.indexOf(b), revokeObjectURL() {} };
  const f = lift(lang)(lang, $, q, TOKEN, url, FakeBlob, doc, {});
  f.renderCalendarAdd();
  return { els, made, blobs };
}

test("drawn under the strip in her language, and its button hands over a calendar file", () => {
  // renderCalendarAdd reads the real clock, so the booked day is far off.
  const FAR = new Date(2099, 0, 5, 8, 0).toISOString();
  for (const lang of ["en", "es", "fr"]) {
    const { els, made, blobs } = draw({ ...APPROVED, scheduledDate: FAR }, lang);
    assert.equal(els.calendarAdd.style.display, "", lang);
    assert.equal(els.calHint.textContent, L[lang].calHint.replace("%s", "TESTONLY Fence Co"));
    assert.match(els.calGoogleLink.href, /^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE&/);
    els.calIcsBtn.onclick();
    assert.equal(made.length, 1); assert.ok(made[0].clicked);
    assert.equal(made[0].download, "fence-installation.ics");
    assert.equal(blobs[0].type, "text/calendar;charset=utf-8");
    assert.match(blobs[0].text, /DTSTART;VALUE=DATE:20990105/);
  }
  assert.equal(draw({ ...APPROVED, scheduledDate: undefined }).els.calendarAdd.style.display, "none");
  assert.equal(draw({ ...APPROVED, workFinished: true }).els.calendarAdd.style.display, "none");
});

test("every word is there in en, es and fr, and each sentence keeps its one name", () => {
  for (const lang of ["en", "es", "fr"]) {
    for (const k of ["calAdd", "calGoogle", "calHint", "calTitle", "calNote", "calCall"]) {
      assert.ok(L[lang][k], `${lang}.${k} missing`);
      if (k !== "calAdd" && k !== "calGoogle") assert.equal(L[lang][k].split("%s").length, 2, `${lang}.${k}`);
    }
  }
});

test("the page draws it on load and on approving, takes it down when a cancel is asked, inside the thank-you strip", () => {
  const load = grabFn("load");
  assert.ok(load.indexOf("renderCalendarAdd()") > load.indexOf("renderProgress()"), "load draws it after the strip");
  const approved = grabFn("markApproved");
  assert.ok(approved.indexOf("renderCalendarAdd()") > approved.indexOf("renderProgress()"));
  assert.match(grabFn("renderCancelAsk"), /\$\('calendarAdd'\)\.style\.display='none'/);
  const box = PAGE.slice(PAGE.indexOf('<div id="approvedBox"'), PAGE.indexOf('<div class="panel">', PAGE.indexOf('<div id="approvedBox"')));
  assert.ok(box.indexOf('id="calendarAdd"') > box.indexOf('id="progressSteps"'), "under the strip");
  for (const id of ["calIcsBtn", "calGoogleLink", "calHint"]) assert.ok(box.includes(`id="${id}"`), id);
  assert.match(box, /<a class="cal-btn" id="calGoogleLink" target="_blank" rel="noopener noreferrer"/);
});

test("44px buttons on the page's tokens, so dark mode follows", () => {
  const css = PAGE.slice(PAGE.indexOf("#calendarAdd{"), PAGE.indexOf("#calendarAdd .cal-hint{"));
  assert.match(css, /\.cal-btn\{[^}]*min-height:44px/);
  assert.ok(!/#[0-9a-fA-F]{3,6}\b/.test(css), "no raw colours");
  assert.match(css, /flex-wrap:wrap/, "they wrap one under the other on a narrow phone");
});
