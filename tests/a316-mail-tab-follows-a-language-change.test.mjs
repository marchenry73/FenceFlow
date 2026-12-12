// a316 -- the Email tab follows a language change, from memory, and a redraw
// of the reader keeps what was being typed.
//
// WHY. Pass 64 taught nine data tabs to repaint on a language change; Email
// was left out ("its own loader"). Its list does reload whenever the tab is
// opened, but nothing redrew it while it was on screen, and the open
// conversation in the reader was never redrawn at all, not even by reopening
// the tab: folder names, "No subject", Assigned / Notes / Link to a job and
// every Reply button kept the old language. Reading the reader on the way
// found four more things:
//   * the internal notes panel (notesHtml) was built on every redraw since
//     3 Oct 2026 but never put into the reader: no one could read or add a
//     note, though its reads, handler and CSS all existed;
//   * renderMailReader rebuilds the whole reader, and it runs when the
//     thread's labels and notes arrive a moment after it opens, on every
//     expand, label, link and unlink. Each one wiped a half-written internal
//     note and the job chosen in "Link to a job".
//   * opening thread A, then B before A's notes/labels read came back, stored
//     A's notes, assignee and labels anyway; B's next redraw showed them.
//   * Drafts, then Inbox, clicked quickly: the drafts read had no request
//     number, so it could land last and paint drafts under Inbox.
//
// WHAT IT CHECKS, with the page's own functions run in a vm:
//   0. the notes panel is in the reader, under the conversation;
//   1. the reader redraws in the new language with noFetch, and a typed note,
//      its cursor and the picked job survive; a note never moves to another
//      thread;
//   2. a noFetch redraw draws a message from its last answer (failed ones
//      too) and never opens it again, but still waits for one in flight;
//      an ordinary redraw still retries a failed one;
//   3. a failed answer keeps the server's status, not an English sentence;
//   4. late notes/labels for a thread no longer open are dropped;
//   5. a late drafts read never paints over a newer folder, and the drafts
//      list repaints from memory;
//   6. repaintMailForLang redraws only when the tab is open, redraws the
//      reader only for a loaded thread, and one failing panel stops none of
//      the others; it is wired into the tab repaint machinery.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");
const DICT = {};
for (const lang of ["en", "es", "fr"]) {
  DICT[lang] = (await import(new URL(`../website/js/i18n/${lang}.mjs`, import.meta.url))).default;
}

function region(from, to) {
  const i = html.indexOf(from);
  assert.ok(i >= 0, `missing: ${from}`);
  const j = html.indexOf(to, i + from.length);
  assert.ok(j > i, `missing end: ${to}`);
  return html.slice(i, j);
}
const fn = (name, prefix = "function") => region(`\n${prefix} ${name}(`, "\n}\n") + "\n}\n";
const trFor = lang => (k, ...a) => {
  let i = 0;
  return String(DICT[lang][k] ?? k).replace(/%s/g, () => (i < a.length ? String(a[i++]) : "%s"));
};
const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const flush = () => new Promise(r => setImmediate(r));

/* A reader box just DOM-like enough for renderMailReader: setting innerHTML
   makes a fresh #mnt_text (when the markup has one), a fresh job picker with
   the markup's options, and the open-message slots. Fresh each time, exactly
   like the browser, which is what wiped the note. */
function fakeDoc() {
  const doc = { activeElement: null };
  let markup = "", note = null, pick = null, opens = [];
  const textarea = () => ({
    value: "", selectionStart: 0, selectionEnd: 0,
    focus() { doc.activeElement = this; },
    setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; },
  });
  const box = {
    dataset: {},
    get innerHTML() { return markup; },
    set innerHTML(v) {
      markup = v;
      if (doc.activeElement === note) doc.activeElement = null;
      note = /id="mnt_text"/.test(v) ? textarea() : null;
      const sel = v.match(/<select data-role="jobpick"[^>]*>([\s\S]*?)<\/select>/);
      pick = sel ? { value: "", options: [...sel[1].matchAll(/<option value="([^"]*)"/g)].map(m => ({ value: m[1] })) } : null;
      opens = [...v.matchAll(/class="mm open"[^>]*data-msg="([^"]*)"/g)].map(m => ({ dataset: { msg: m[1] } }));
    },
    querySelector: s => (s === '[data-role="jobpick"]' ? pick : null),
    querySelectorAll: s => (s === ".mm.open" ? opens : []),
  };
  return { doc, box, note: () => note, pick: () => pick };
}

const READER_SRC = [
  fn("mailThreadIsOpen"), fn("renderMailReader"),
  fn("fillMailMessage", "async function"),
  fn("loadThreadExtras", "async function"), fn("loadThreadLabels", "async function"),
  "this.api = { render: renderMailReader, fill: fillMailMessage, extras: loadThreadExtras, labels: loadThreadLabels," +
  " get notes(){ return mailThreadNotes; }, get labelsOn(){ return mailThreadLabels; }, get meta(){ return mailThreadMeta; } };",
].join("\n");

function reader(lang = "en") {
  const f = fakeDoc();
  const fills = [], bodies = [], fnCalls = [], pending = [];
  const ctx = {
    LANG: lang, tr: trFor(lang), esc, document: f.doc, console,
    $: id => (id === "mailReaderBody" ? f.box : id === "mnt_text" ? f.note() : null),
    cleanLine: s => String(s ?? "").trim(), cleanBlock: s => String(s ?? "").trim(),
    mailView: { threads: [], selected: "A" },
    mailThread: { id: "A", msgs: [{ id: "m1", subject: "Gate" }], links: [], linking: false },
    jobs: [{ sync_id: "J1", customer_name: "Ann" }, { sync_id: "J2", customer_name: "Bo" }],
    mailJobNames: () => new Map([["J1", "Ann"], ["J2", "Bo"]]),
    mailChipLabels: () => [], mailLabels: [], companyMembers: [],
    mailThreadLabels: [], mailThreadNotes: [], mailThreadMeta: null,
    memberName: () => "Sam", mailTimeLabel: () => "9:00",
    mailExpanded: new Set(["m1"]), mailDir: () => "in", mailCollapsedHtml: () => "",
    mailHeaderHtml: () => "<div>head</div>",
    mailOpened: new Map(), mailOpening: new Map(), mailAnswered: new Map(),
    mailMessageEl: () => ({}), renderMailBody: (el, m, ans) => bodies.push(ans),
    mailAfterSeenChange: () => {},
    mailFn: (...a) => { fnCalls.push(a); return new Promise(res => pending.push(res)); },
    db: { from: () => { const q = { select: () => q, eq: () => q, order: () => q, maybeSingle: () => q,
      then: (res, rej) => new Promise(r => pending.push(r)).then(res, rej) }; return q; } },
  };
  vm.createContext(ctx);
  vm.runInContext(READER_SRC, ctx);
  return { ctx, f, api: ctx.api, fills, bodies, fnCalls, pending,
    setLang: l => { ctx.LANG = l; ctx.tr = trFor(l); } };
}

test("the reader redraws in the new language, and a typed note, its cursor and the picked job survive", () => {
  const r = reader("en");
  r.ctx.mailThread.linking = true;
  r.api.render();
  assert.ok(r.f.box.innerHTML.includes(esc(DICT.en.mailNotesHead)));
  const note = r.f.note();
  note.value = "Call the HOA first";
  note.focus();
  note.selectionStart = 4; note.selectionEnd = 8;
  r.f.pick().value = "J2";

  r.setLang("fr");
  r.api.render({ noFetch: true });
  const out = r.f.box.innerHTML;
  for (const k of ["mailNotesHead", "mailAssignLabel", "mailLinkPickPh", "mailNotesNone"]) {
    assert.ok(out.includes(esc(DICT.fr[k])), `fr: no ${k}`);
    if (DICT.fr[k] !== DICT.en[k]) assert.ok(!out.includes(esc(DICT.en[k])), `fr: English ${k} still drawn`);
  }
  const again = r.f.note();
  assert.notEqual(again, note, "the fake must build a fresh textarea, as the browser does");
  assert.equal(again.value, "Call the HOA first", "the typed note was wiped");
  assert.equal(r.f.doc.activeElement, again, "focus was lost");
  assert.deepEqual([again.selectionStart, again.selectionEnd], [4, 8], "the cursor moved");
  assert.equal(r.f.pick().value, "J2", "the job picked in Link to a job was reset");
});

test("the internal notes panel is in the reader, under the conversation, with its notes", () => {
  const r = reader("en");
  r.ctx.mailThreadNotes = [{ id: 1, author_id: "u", created_at: "2026-12-01T12:00:00Z", body: "Gate code 4411" }];
  r.api.render();
  const out = r.f.box.innerHTML;
  assert.match(out, /id="mnt_box"/, "the notes panel was built and never shown");
  assert.ok(out.includes("Gate code 4411"));
  assert.ok(out.includes('data-act="noteadd"'));
  assert.ok(out.indexOf('id="mnt_box"') > out.indexOf('data-msg="m1"'), "the notes belong under the conversation");
});

test("an ordinary redraw (labels arriving, an expand) keeps the note too, but not focus it never had", () => {
  const r = reader("en");
  r.api.render();
  r.f.note().value = "half a sentence";
  r.api.render();
  assert.equal(r.f.note().value, "half a sentence");
  assert.equal(r.f.doc.activeElement, null);
});

test("a note never moves to another conversation, and a picked job that is gone is not forced back", () => {
  const r = reader("en");
  r.ctx.mailThread.linking = true;
  r.api.render();
  r.f.note().value = "for thread A only";
  r.f.pick().value = "J2";
  r.ctx.mailThread = { id: "B", msgs: [], links: ["J2"], linking: true };
  r.ctx.mailView.selected = "B";
  r.api.render();
  assert.equal(r.f.note().value, "", "thread A's note turned up under thread B");
  assert.equal(r.f.pick().value, "", "thread A's pick turned up under thread B");
  // Same thread, but the picked job has just been linked, so it's no longer offered.
  const s = reader("en");
  s.ctx.mailThread.linking = true;
  s.api.render();
  s.f.pick().value = "J2";
  s.ctx.mailThread.links = ["J2"];
  s.api.render();
  assert.equal(s.f.pick().value, "");
});

test("noFetch draws a message from its last answer, failed ones too, and never opens it again", async () => {
  const r = reader("en");
  const failed = { state: "error", errStatus: 500, errBody: { error_code: "x" } };
  r.ctx.mailAnswered.set("m1", failed);
  await r.api.fill({}, r.ctx.mailThread.msgs[0], { noFetch: true });
  assert.equal(r.fnCalls.length, 0, "a language change asked the mailbox again");
  assert.equal(r.bodies.at(-1), failed);
  // An ordinary redraw still retries a failed message, as before.
  const p = r.api.fill({}, r.ctx.mailThread.msgs[0]);
  assert.equal(r.fnCalls.length, 1, "an ordinary redraw must retry a failed message");
  r.pending.shift()({ status: 200, body: { state: "ok", text: "hi" } });
  await p;
  assert.equal(r.bodies.at(-1).state, "ok");
  assert.equal(r.ctx.mailAnswered.get("m1").state, "ok", "the last answer is remembered");
});

test("noFetch waits for an open already in flight rather than drawing a stale answer or asking twice", async () => {
  const r = reader("en");
  r.ctx.mailAnswered.set("m1", { state: "error", errStatus: 0 });
  const first = r.api.fill({}, r.ctx.mailThread.msgs[0]);     // a retry, in flight
  const second = r.api.fill({}, r.ctx.mailThread.msgs[0], { noFetch: true });
  assert.equal(r.fnCalls.length, 1, "asked twice");
  r.pending.shift()({ status: 200, body: { state: "ok", text: "hi" } });
  await first; await second;
  assert.deepEqual(r.bodies.map(b => b.state), ["ok", "ok"], "the language redraw drew the stale failure");
});

test("a failed open keeps the server's status and body, and the sentence is written when drawn", async () => {
  const r = reader("en");
  const p = r.api.fill({}, r.ctx.mailThread.msgs[0]);
  r.pending.shift()({ status: 502, body: { error_code: "upstream" } });
  await p;
  const ans = r.bodies.at(-1);
  assert.equal(ans.state, "error");
  assert.equal(ans.errStatus, 502);
  assert.deepEqual(ans.errBody, { error_code: "upstream" });
  assert.ok(!("text" in ans), "an English sentence was frozen into the answer");
  const body = fn("renderMailBody");
  assert.match(body, /'errStatus' in ans \? mailErrorText\(ans\.errBody, ans\.errStatus\)/,
    "renderMailBody must write the failure in the language that is on now");
});

test("late notes, assignee and labels for a conversation no longer open are dropped", async () => {
  const r = reader("en");
  let renders = 0;
  r.ctx.renderMailReader = () => renders++;
  vm.runInContext("renderMailReader = this.renderMailReader;", r.ctx);
  const extras = r.api.extras("A");
  const labels = r.api.labels("A");
  await flush();   // an awaited query asks for its answer a microtask later
  // B is picked before A's reads come back (A is still drawn while B loads).
  r.ctx.mailView.selected = "B";
  r.pending[0]({ data: [{ id: 1, body: "A's private note" }], error: null });
  r.pending[1]({ data: { assigned_to: "u-a" }, error: null });
  r.pending[2]({ data: [{ label_id: "L-A" }], error: null });
  await extras; await labels; await flush();
  assert.deepEqual(r.api.notes, [], "thread A's note was kept for thread B");
  assert.equal(r.api.meta, null);
  assert.deepEqual(r.api.labelsOn, []);
  assert.equal(renders, 0);
  // The thread still open gets its answers.
  r.ctx.mailView.selected = "A";
  const again = r.api.extras("A");
  await flush();
  r.pending[3]({ data: [{ id: 2, body: "mine" }], error: null });
  r.pending[4]({ data: { assigned_to: "u-a" }, error: null });
  await again;
  assert.equal(r.api.notes.length, 1);
  assert.equal(renders, 1);
});

/* ---------- the thread list ---------- */

const LIST_SRC = [
  "let mailListRepaint = null;",
  fn("loadMailThreads", "async function"), fn("loadMailDrafts", "async function"),
  fn("paintMailDrafts"), fn("renderMailThreads"),
  "this.api = { load: loadMailThreads, get repaint(){ return mailListRepaint; } };",
].join("\n");

function list(lang = "en") {
  const boxes = { mailThreads: { innerHTML: "" }, mailMore: { style: {} } };
  const reads = [];
  const deferred = kind => { const q = { select: () => q, or: () => q, order: () => q, limit: () => q,
    then: (res, rej) => new Promise(r => reads.push({ kind, r })).then(res, rej) }; return q; };
  const ctx = {
    LANG: lang, tr: trFor(lang), esc, MAIL_PAGE: 50, canUseMail: true,
    $: id => boxes[id], cleanLine: s => String(s ?? "").trim(), plainError: s => s,
    mailTimeLabel: () => "9:00", dateLocale: () => "en-US", mailJobNames: () => new Map(),
    threadRowHtml: t => `<row ${t.id}>`,
    mailView: { folder: "inbox", account: "", query: "", threads: [], more: false, selected: null, seq: 0 },
    db: { from: () => deferred("drafts"), rpc: () => deferred("threads") },
  };
  vm.createContext(ctx);
  vm.runInContext(LIST_SRC, ctx);
  return { ctx, boxes, api: ctx.api, reads, setLang: l => { ctx.LANG = l; ctx.tr = trFor(l); } };
}

test("Drafts, then Inbox, clicked quickly: a late drafts read never paints over the inbox", async () => {
  const L = list("en");
  L.ctx.mailView.folder = "drafts";
  const d = L.api.load(true);
  L.ctx.mailView.folder = "inbox";
  const i = L.api.load(true);
  await flush();
  L.reads.find(x => x.kind === "threads").r({ data: [{ id: "T1" }], error: null });
  await i;
  L.reads.find(x => x.kind === "drafts").r({ data: [{ id: 9, to_text: "", subject: "", body: "" }], error: null });
  await d;
  assert.equal(L.boxes.mailThreads.innerHTML, "<row T1>", "drafts were painted under Inbox");
});

test("the drafts list and the empty list repaint from memory in the new language", async () => {
  const L = list("en");
  L.ctx.mailView.folder = "drafts";
  const d = L.api.load(true);
  assert.match(L.boxes.mailThreads.innerHTML, /data-t="loadingSection"/, "the placeholder must carry its key");
  assert.equal(L.api.repaint, null, "nothing to repaint while loading; applyStaticText handles it");
  await flush();
  L.reads.shift().r({ data: [{ id: 9, to_text: "", subject: "", body: "x" }], error: null });
  await d;
  assert.ok(L.boxes.mailThreads.innerHTML.includes(esc(DICT.en.mailDraftNoRecipient)));
  L.setLang("es");
  L.api.repaint();
  assert.equal(L.reads.length, 0, "the repaint read the drafts again");
  assert.ok(L.boxes.mailThreads.innerHTML.includes(esc(DICT.es.mailDraftNoRecipient)));
  assert.ok(L.boxes.mailThreads.innerHTML.includes(esc(DICT.es.mailNoSubject)));

  const E = list("en");
  const t = E.api.load(true);
  await flush();
  E.reads.shift().r({ data: [], error: null });
  await t;
  E.setLang("fr");
  E.api.repaint();
  assert.ok(E.boxes.mailThreads.innerHTML.includes(esc(DICT.fr.mailEmptyInbox)));
  assert.equal(E.reads.length, 0);
});

/* ---------- the tab repaint ---------- */

function repaint({ open = true, can = true, thread = "A", selected = "A", failing = null } = {}) {
  const calls = [], errors = [];
  const spy = name => (...a) => { calls.push([name, a]); if (name === failing) throw new Error("boom " + name); };
  const ctx = {
    canUseMail: can, mailTabOpen: () => open,
    mailThread: thread ? { id: thread } : null, mailView: { selected },
    renderMailNoAccount: spy("renderMailNoAccount"), renderMailFolders: spy("renderMailFolders"),
    mailListRepaint: spy("list"), renderMailReader: spy("renderMailReader"),
  };
  vm.createContext(ctx);
  vm.runInContext(fn("mailThreadIsOpen") + fn("repaintMailForLang"), ctx);
  // A failure is thrown after every panel has run, for repaintTabForLang
  // (outside the mail section, which may not log) to report.
  try { ctx.repaintMailForLang(); } catch (e) { errors.push(e.message); }
  return { calls, errors };
}

test("repaintMailForLang redraws only an open tab, and the reader only for a loaded conversation", () => {
  assert.deepEqual(repaint({ open: false }).calls, []);
  assert.deepEqual(repaint({ can: false }).calls, []);
  const all = repaint();
  assert.deepEqual(all.calls.map(c => c[0]), ["renderMailNoAccount", "renderMailFolders", "list", "renderMailReader"]);
  assert.equal(JSON.stringify(all.calls.at(-1)[1]), '[{"noFetch":true}]', "the reader must be redrawn without fetching");
  assert.ok(!repaint({ selected: "B" }).calls.some(c => c[0] === "renderMailReader"),
    "redrew the old thread over another's Loading…");
  assert.ok(!repaint({ thread: null, selected: null }).calls.some(c => c[0] === "renderMailReader"));
  const bad = repaint({ failing: "renderMailFolders" });
  assert.deepEqual(bad.calls.map(c => c[0]), ["renderMailNoAccount", "renderMailFolders", "list", "renderMailReader"],
    "one failing panel stopped the rest");
  assert.deepEqual(bad.errors, ["boom renderMailFolders"], "the failure must still be reported, not swallowed");
  assert.deepEqual(all.errors, []);
});

test("it is wired into the tab repaint machinery and fetches nothing itself", () => {
  assert.match(html, /case 'mail':\s*return \[repaintMailForLang\];/);
  assert.match(html, /const LANG_REPAINT_TABS = \[[^\]]*'mail'[^\]]*\];/);
  const body = fn("repaintMailForLang").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(body, /\bdb\.|\bmailFn\(|\bfetch\(|\bawait\b|loadMail|openMailThread|syncMail/);
  // The reader's "Loading…" and "Select an email" carry their key, so
  // applyStaticText rewrites them while nothing else can be drawn.
  assert.match(fn("openMailThread", "async function"), /<div class="empty" data-t="loadingSection">/);
  assert.match(fn("renderMailReader"), /<div class="empty" data-t="mailSelectThread">/);
});
