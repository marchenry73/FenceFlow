// Discard closed the window whatever the server answered. With "Send later" on
// the letter and the delete lost, the customer still got the email that had
// been thrown away. Runs the page's own code.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a651-a-discarded-letter-that-stayed-is-said.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, src } from "./a27-pricelist-lib.mjs";

const OK = async () => ({ error: null }), REFUSED = async () => ({ error: { message: "timeout" } });
const THROWN = async () => { throw new Error("Failed to fetch"); };

function desk(answer) {
  const said = [], deleted = [];
  let open = true;
  const p = load(["deleteMailDraft", "dropComposeDraft", "discardCompose"], {
    db: { from: () => ({ delete: () => ({ eq: (_k, id) => { deleted.push(id); return p.answer(); } }) }) },
    $: () => ({ classList: { remove() { open = false; } } }), tr: (k) => k, msg: (id, t, k) => said.push([id, t, k]),
    ask: async () => true, composeDirty: () => true, refreshFailedMail() {}, loadMailThreads() {}, mailView: { folder: "inbox" },
  }, `let mailDraftTimer = null, mailCompose = { draftId: "D1", newDraftId: null, armed: true, busy: false };`, { c: "() => mailCompose" });
  p.answer = answer;
  return Object.assign(p, { said, deleted, isOpen: () => open });
}

for (const [how, answer] of [["refused", REFUSED], ["lost", THROWN]]) {
  test(`a ${how} discard keeps the window, says so, and works the second time`, async () => {
    const p = desk(answer);
    await p.discardCompose();
    assert.equal(p.isOpen(), true);
    assert.deepEqual(p.said, [["mc_msg", "mailDiscardFailed", "err"]]);
    assert.deepEqual([p.c().draftId, p.c().busy], ["D1", false], "it still knows which letter, and can be pressed again");
    p.answer = OK;
    await p.discardCompose();
    assert.deepEqual(p.deleted, ["D1", "D1"]);
    assert.equal(p.isOpen(), false);
    assert.equal(p.c(), null);
  });
}

test("a discard that worked closes and says nothing", async () => {
  const p = desk(OK);
  await p.discardCompose();
  assert.deepEqual([p.isOpen(), p.said.length], [false, 0]);
});

test("the bin in the Drafts list says it too, in every language", async () => {
  assert.match(src, /deleteMailDraft\(del\.dataset\.draftDel\)\.then\(gone => \{ if \(!gone\) return msg\('mailMsg', tr\('mailDiscardFailed'\), 'err'\)/);
  for (const l of ["en", "es", "fr"]) assert.ok((await import(`../website/js/i18n/${l}.mjs`)).default.mailDiscardFailed, l);
});
