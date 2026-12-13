// An internal note on an email, saved while the connection dropped: the office
// saw an error, pressed Add again, and the note was there twice.
// Runs the office's own addThreadNote against a table with a primary key.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const at = html.indexOf("\nasync function addThreadNote(");
const SRC = html.slice(at, html.indexOf("\n}\n", at) + 3);

function office(src = SRC) {
  const rows = [], said = [], box = { value: "" };
  let n = 0, lose = null;
  const ctx = {
    mailNoteSaving: null, mailThread: { id: "A" }, profile: { id: "u1", company_id: "c1" },
    crypto: { randomUUID: () => `id-${++n}` }, $: () => box, plainError: (s) => s,
    mailSyncNote: (m) => said.push(m), mailThreadIsOpen: () => true, loadThreadExtras: () => {},
    db: { from: () => ({ insert: async (row) => {
      const how = lose; lose = null;
      if (how === "refused") return { error: { code: "42501", message: "denied" } };
      if (row.id && rows.some((r) => r.id === row.id)) return { error: { code: "23505", message: 'duplicate key value violates unique constraint "mail_thread_notes_pkey"' } };
      if (how !== "never arrived") rows.push(row);
      if (how === "thrown") throw new Error("Failed to fetch");
      return { error: how ? { message: "Failed to fetch", code: "" } : null };
    } }) },
  };
  vm.createContext(ctx);
  vm.runInContext(src + "this.add = addThreadNote;", ctx);
  return { ctx, rows, said, box, press: async (text, how = null) => { box.value = text; lose = how; await ctx.add(); } };
}

for (const how of ["answered empty", "thrown", "never arrived"]) {
  test(`reply lost (${how}), pressed again: one note, and the box empties`, async () => {
    const o = office();
    await o.press("call first", how);
    assert.equal(o.box.value, "call first", "kept after the error");
    assert.equal(o.said.length, 1);
    await o.press("call first");
    assert.equal(o.rows.length, 1);
    assert.equal(o.box.value, "");
    assert.equal(o.said.length, 1, "no second error");
  });
}

test("the same words again later, other words, or another email are new notes", async () => {
  const o = office();
  await o.press("called", "thrown");
  await o.press("called");
  await o.press("called");
  assert.equal(o.rows.length, 2, "said twice on purpose");
  await o.press("one", "thrown");
  await o.press("two");
  assert.equal(o.rows.length, 4);
  await o.press("three", "thrown");
  o.ctx.mailThread = { id: "B" };
  await o.press("three");
  assert.deepEqual(o.rows.slice(-2).map((r) => r.thread_id), ["A", "B"]);
});

test("a real refusal is still shown, and nothing is saved", async () => {
  const o = office();
  await o.press("x", "refused");
  assert.deepEqual([o.said, o.rows.length, o.box.value], [["denied"], 0, "x"]);
});

test("CANARY: with a new id on every press, the note doubles", async () => {
  const planted = SRC.replace(/const id = lost[^;]*;/, "const id = crypto.randomUUID();");
  assert.notEqual(planted, SRC);
  const o = office(planted);
  await o.press("call first", "thrown");
  await o.press("call first");
  assert.equal(o.rows.length, 2);
});
