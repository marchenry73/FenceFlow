// A lost answer to the HOA letter was reported as "Nothing was emailed", so the
// same letter was sent twice. Runs the page's own code. No network, no browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./a27-pricelist-lib.mjs";

const TO = "pat@example.org";

async function last({ answer, session, reread } = {}) {
  const els = {}, msgs = [];
  const $ = (id) => (els[id] ??= { textContent: "", className: "", disabled: false, value: "" });
  const page = load(["sheetStillOn", "sendHoaLetter"], {
    $, tr: (k, ...a) => [k, ...a].join("|"), d: (v) => new Date(v), dateLocale: () => "en-US",
    canEdit: () => true, SUPA_URL: "https://fn.test", window: { FENCEFLOW_CONFIG: {} },
    ask: async () => true, msg: (id, text, kind) => msgs.push(`${kind} ${text}`),
    fetch: async () => answer(),
    db: {
      auth: { getSession: session ?? (async () => ({ data: {} })) },
      from: () => { const q = { select: () => q, eq: () => q, maybeSingle: reread ?? (async () => ({ data: {} })) }; return q; },
    },
  }, "let openJob = null;", { open: "(j) => { openJob = j; }" });
  page.open({ id: 1, sync_id: "A", email: TO });
  await page.sendHoaLetter();
  assert.deepEqual([$("hoaSendBtn").disabled, $("hoaSendDirectBtn").disabled], [false, false]);
  return msgs.at(-1);
}
const says = (status, body) => () => new Response(body, { status });
const boom = () => { throw new TypeError("Failed to fetch"); };

test("no clear answer: it may have gone, and it names the address", async () => {
  const maybe = `err hoaMaybeSentMsg|${TO}`;
  assert.equal(await last({ answer: boom }), maybe);
  assert.equal(await last({ answer: says(504, "<html>timeout</html>") }), maybe);
  // The function's own timeout while the mail provider was sending.
  assert.equal(await last({ answer: says(500, '{"error":"Try again in a moment.","code":"server_error"}') }), maybe);
});

test("a refusal with a reason still shows the reason", async () => {
  assert.equal(await last({ answer: says(400, '{"error":"Nothing is drawn."}') }), "err Nothing is drawn.");
  assert.equal(await last({ answer: says(502, '{"error":"The mail provider would not accept the message."}') }),
    "err The mail provider would not accept the message.");
  assert.equal(await last({ answer: says(404, "") }), "err hoaCouldNotSendMsg");
});

test("failing before anything was asked is still a plain no", async () => {
  assert.equal(await last({ answer: boom, session: async () => { throw new Error("storage"); } }), "err hoaCouldNotSendMsg");
});

test("a letter that was sent stays sent when the date cannot be read back", async () => {
  assert.equal(await last({ answer: says(200, `{"to":"${TO}"}`), reread: async () => boom() }), `ok hoaSentMsg|${TO}`);
});

test("the new sentence exists in all three languages and names the address", async () => {
  const words = new Set();
  for (const lang of ["en", "es", "fr"]) {
    const { default: w } = await import(`../website/js/i18n/${lang}.mjs`);
    assert.equal(w.hoaMaybeSentMsg.split("%s").length, 2, lang);
    words.add(w.hoaMaybeSentMsg);
  }
  assert.equal(words.size, 3);
});
