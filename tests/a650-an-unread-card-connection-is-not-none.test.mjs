// A failed read of the card connection was drawn as "none connected", with both
// processors offered. The question that guards a connected account asks only
// when one is known, so a single tap then disconnected a working one.
//
//   node --test --import ./scripts/sandbox/register.mjs tests/a650-an-unread-card-connection-is-not-none.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, grab } from "./a27-pricelist-lib.mjs";

const whole = grab("loadAll");
const at = whole.indexOf("const connRes = await db.rpc('my_payment_connection');");
const step = whole.slice(at, whole.indexOf("paymentConnUnread =", at)) + whole.slice(whole.indexOf("paymentConnUnread =", at)).split("\n")[0];

async function read(answer, held = null) {
  assert.ok(at > 0, "control: the read was found");
  return new Function("db", "held", `let paymentConn = held, paymentConnUnread = false;
    return (async () => { ${step}\n return { paymentConn, paymentConnUnread }; })();`)({ rpc: async () => answer }, held);
}
const STRIPE = { processor: "stripe", connected: true, display_name: "Sample" };
const DOWN = { data: null, error: { message: "timeout" } };

test("a failed read is 'not known', and keeps the answer it had", async () => {
  assert.deepEqual(await read(DOWN), { paymentConn: null, paymentConnUnread: true });
  assert.deepEqual(await read(DOWN, STRIPE), { paymentConn: STRIPE, paymentConnUnread: false });
  assert.deepEqual(await read({ data: [], error: null }, STRIPE), { paymentConn: null, paymentConnUnread: false }, "really none");
});

function panel(paymentConn, paymentConnUnread, role = "OWNER") {
  const els = {}, said = [];
  const el = () => ({ innerHTML: "", insertAdjacentHTML() {}, addEventListener() {}, querySelectorAll: () => [] });
  load(["renderProcessor"], { $: (id) => (els[id] ||= el()), profile: { role }, paymentConn, paymentConnUnread, esc: String, tr: (k) => k,
    msg: (_id, t, k) => said.push([t, k]), PROCESSORS: [{ id: "stripe", name: "Stripe", blurbKey: "b" }, { id: "square", name: "Square", blurbKey: "b" }] })
    .renderProcessor();
  return { html: els.processorChoices.innerHTML, said };
}

test("nothing can be pressed while it is not known", () => {
  for (const role of ["OWNER", "MANAGER"]) {
    const p = panel(null, true, role);
    assert.doesNotMatch(p.html, /data-proc|billProcNotSetUpMsg/);
    assert.deepEqual(p.said, [["billProcUnread", "err"]]);
  }
  assert.match(panel(null, false).html, /data-proc="stripe"/, "control: none chosen yet offers both");
  assert.match(panel(STRIPE, false).html, /billProcConnectedWord/);
});

test("the red line goes once it can be read, whatever language it was said in", () => {
  let text = "", lang = "en", unread = true;
  const el = () => ({ innerHTML: "", insertAdjacentHTML() {}, addEventListener() {}, querySelectorAll: () => [] }), els = {};
  const draw = () => load(["renderProcessor"], { $: (id) => (els[id] ||= el()), profile: { role: "MANAGER" }, paymentConn: null, paymentConnUnread: unread,
    esc: String, tr: (k) => lang + k, msg: (_i, t) => { text = t; }, PROCESSORS: [] }).renderProcessor();
  draw(); assert.equal(text, "enbillProcUnread");
  lang = "fr"; unread = false; draw();
  assert.equal(text, "");
});

test("said in every language", async () => {
  for (const l of ["en", "es", "fr"]) assert.ok((await import(`../website/js/i18n/${l}.mjs`)).default.billProcUnread, l);
});
