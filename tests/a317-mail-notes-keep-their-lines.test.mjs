// a317 -- the Email reader's internal notes keep their line breaks, the
// add-a-note row is laid out, and a note is saved once.
//
// WHY. Pass 71 put the internal notes panel on screen for the first time
// (it had been built and never shown since 3 Oct 2026). Reading it as a
// user would found three things:
//   * a note's body went through cleanLine, which folds every line break
//     into a space, so "Gate code 4412 / dog in yard / call first" typed on
//     three lines read as one run-on line -- though .mr-note-b has always
//     been white-space:pre-wrap, i.e. meant to keep them;
//   * the add row's .mc-row had no CSS anywhere: the 100%-wide textarea
//     pushed Add onto its own line, and the box stood 70px tall;
//   * addThreadNote had no in-flight guard (a double-click stored the note
//     twice), and after saving it cleared the textarea it read *before* the
//     insert. Any redraw while the insert was out (labels arriving, an
//     expand) rebuilt the box and carried the note over, so the cleared box
//     was a detached one and the saved note sat there to be added again.
//
// WHAT IT CHECKS:
//   1. cleanBlock keeps lines, cleans each one like cleanLine, folds CR/CRLF
//      and runs of blank lines; the reader draws a note through it;
//   2. the notes CSS: the row is a flex row, a long word wraps;
//   3. addThreadNote, run in a vm: one insert for a double tap; the box on
//      screen now is cleared, but not if more was typed or the thread
//      changed; a failed insert says so and frees the guard.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";
import { cleanBlock, cleanLine } from "../website/js/lib/mail-render.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");

function region(from, to) {
  const i = html.indexOf(from);
  assert.ok(i >= 0, `missing: ${from}`);
  const j = html.indexOf(to, i + from.length);
  assert.ok(j > i, `missing end: ${to}`);
  return html.slice(i, j);
}
const fn = (name, prefix = "function") => region(`\n${prefix} ${name}(`, "\n}\n") + "\n}\n";

test("cleanBlock keeps a note's lines and cleans each one", () => {
  assert.equal(cleanBlock("Gate code 4412\ndog in yard\ncall first"), "Gate code 4412\ndog in yard\ncall first");
  assert.equal(cleanBlock("a\r\nb\rc"), "a\nb\nc");
  assert.equal(cleanBlock("a\n\n\n\n\nb"), "a\n\nb", "runs of blank lines fold to one");
  assert.equal(cleanBlock("  \n a \t b \n\n"), "a b", "edges trimmed, tabs and spaces folded");
  assert.equal(cleanBlock("x‮ y\u0007\nz​"), "x y\nz", "direction overrides and controls go, per line");
  assert.equal(cleanBlock(null), "");
  assert.equal(cleanBlock(undefined), "");
  // A single line reads exactly as cleanLine would.
  for (const s of ["Invoice  Bcc: x@y‮", " plain ", "a\u0000b"]) assert.equal(cleanBlock(s), cleanLine(s));
});

test("the reader draws a note through cleanBlock, and imports it", () => {
  const reader = fn("renderMailReader");
  assert.match(reader, /class="mr-note-b">\$\{esc\(cleanBlock\(n\.body\)\)\}/);
  assert.doesNotMatch(reader, /mr-note-b">\$\{esc\(cleanLine/);
  assert.match(html, /import \{[^}]*\bcleanBlock\b[^}]*\} from '\.\/js\/lib\/mail-render\.mjs'/);
});

test("the add-a-note row is a flex row and a note's long word wraps", () => {
  const css = html.slice(0, html.indexOf("</style>"));
  const rule = sel => {
    const m = css.match(new RegExp(`(?:^|\\n)\\s*${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\{([^}]*)\\}`));
    assert.ok(m, `no rule for ${sel}`);
    return m[1];
  };
  assert.match(rule(".mr-note-b"), /white-space:pre-wrap/);
  assert.match(rule(".mr-note-b"), /overflow-wrap:anywhere/);
  assert.match(rule(".mr-notes .mc-row"), /display:flex/);
  assert.match(rule(".mr-notes .mc-row"), /flex-wrap:wrap/);
  const ta = rule(".mr-notes .mc-row textarea");
  assert.match(ta, /flex:1 1 \d+px/);
  assert.match(ta, /min-width:0/);
  // The markup still uses the class the rule targets.
  assert.match(fn("renderMailReader"), /<div class="mc-row"[^>]*>` \+\s*`<textarea id="mnt_text"/);
});

function harness() {
  const inserts = [], pending = [], notes = [], extras = [];
  const boxes = { current: { value: "" } };
  const ctx = {
    mailThread: { id: "A" }, mailView: { selected: "A" },
    profile: { id: "u1", company_id: "c1" }, crypto: { randomUUID: () => "note-id" },
    $: id => (id === "mnt_text" ? boxes.current : null),
    plainError: s => `plain:${s}`,
    mailSyncNote: (m, bad) => notes.push([m, bad]),
    loadThreadExtras: id => extras.push(id),
    db: { from: table => ({ insert: row => { inserts.push([table, row]); return new Promise(r => pending.push(r)); } }) },
  };
  vm.createContext(ctx);
  vm.runInContext(
    region("\nlet mailNoteSaving = null;", "\n") + "\n" + fn("mailThreadIsOpen") + fn("addThreadNote", "async function") +
    "this.add = addThreadNote; this.saving = () => mailNoteSaving;", ctx);
  return { ctx, inserts, pending, notes, extras, boxes };
}

test("a double tap on Add stores the note once, and the box on screen now is cleared", async () => {
  const h = harness();
  h.boxes.current.value = "  Gate code 4412\ncall first  ";
  const p1 = h.ctx.add(), p2 = h.ctx.add();
  assert.equal(h.inserts.length, 1, "second tap ignored while the first is out");
  assert.deepEqual(JSON.parse(JSON.stringify(h.inserts[0])), ["mail_thread_notes",
    { id: "note-id", thread_id: "A", company_id: "c1", body: "Gate code 4412\ncall first", author_id: "u1" }]);
  // A redraw while the insert is out: a fresh box carrying the note over.
  const old = h.boxes.current;
  h.boxes.current = { value: old.value };
  h.pending.shift()({ error: null });
  await Promise.all([p1, p2]);
  assert.equal(h.boxes.current.value, "", "the rebuilt box is cleared");
  assert.deepEqual(h.extras, ["A"]);
  assert.equal(h.ctx.saving(), null);
  // And Add works again afterwards.
  h.boxes.current.value = "second";
  const p3 = h.ctx.add();
  assert.equal(h.inserts.length, 2);
  h.pending.shift()({ error: null });
  await p3;
});

test("more typed while saving stays; another thread's box is never touched", async () => {
  const h = harness();
  h.boxes.current.value = "first";
  const p = h.ctx.add();
  h.boxes.current.value = "first and more";
  h.pending.shift()({ error: null });
  await p;
  assert.equal(h.boxes.current.value, "first and more");

  const g = harness();
  g.boxes.current.value = "for A";
  const q = g.ctx.add();
  g.ctx.mailThread = { id: "B" }; g.ctx.mailView.selected = "B";
  g.boxes.current = { value: "for A" }; // B kept nothing, but be strict: same text, other thread
  g.pending.shift()({ error: null });
  await q;
  assert.equal(g.boxes.current.value, "for A", "B's box left alone");
  assert.deepEqual(g.extras, [], "no reload for a thread no longer open");
});

test("a failed or thrown insert says so, keeps the note, and frees Add", async () => {
  const h = harness();
  h.boxes.current.value = "note";
  const p = h.ctx.add();
  h.pending.shift()({ error: { message: "denied" } });
  await p;
  assert.deepEqual(h.notes, [["plain:denied", true]]);
  assert.equal(h.boxes.current.value, "note");
  assert.equal(h.ctx.saving(), null);

  h.ctx.db = { from: () => ({ insert: () => Promise.reject(new Error("offline")) }) };
  await h.ctx.add();
  assert.deepEqual(h.notes[1], ["plain:offline", true]);
  assert.equal(h.ctx.saving(), null, "a thrown insert frees the guard too");
  assert.deepEqual(h.extras, []);
});

test("blank notes and a missing box do nothing", async () => {
  const h = harness();
  h.boxes.current.value = "   \n ";
  await h.ctx.add();
  h.boxes.current = null;
  await h.ctx.add();
  assert.equal(h.inserts.length, 0);
});
