// Staff console, Special: what they should pay a month is checked before it
// goes to Stripe. A blank box, a word or "1e5" used to be read as a number
// ("" -> 0, "fifty" -> 0, "1e5" -> 15) and sent: a blank box gave a free month.
// The phone's console checks the same way (AdminSpecialTest).
//
// The page's own openSpecial runs here on fakes. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("../website/admin.html", import.meta.url), "utf8");
const grab = (src, head) => { const at = src.indexOf(head); assert.ok(at > 0, head); return src.slice(at, src.indexOf("\n}", at) + 2); };
const tr = (k, ...a) => [k, ...a].join("|");
const CO = "c0000000-0000-4000-8000-000000000001";

async function press(typed) {
  const said = [], sent = [];
  const scope = {
    clients: [{ id: CO, name: "Test Fence Co" }], tr, money: String,
    ask: async () => ({ sp_price: typed, sp_months: "1" }),
    msg: (_el, text, kind) => said.push([text, kind]), loadAll() {},
    refusalSaid: async () => "",
    db: { functions: { invoke: async (_name, { body }) => { sent.push(body); return { data: { now: body.special_price, months: 1, reverts_to: 199 }, error: null }; } } },
  };
  const src = grab(page, "async function openSpecial(");
  await new Function(...Object.keys(scope), src + "\nreturn openSpecial;")(...Object.values(scope))(CO);
  return { said: said[0], sent };
}

test("a blank, a word or an exponent is not an amount, and nothing goes to Stripe", async () => {
  for (const typed of ["", "   ", "fifty", "1e5", "-5", "5-0", "1.2.3", "$"]) {
    const { said, sent } = await press(typed);
    assert.deepEqual(sent, [], `"${typed}" was sent`);
    assert.deepEqual(said, ["specialBadPrice", "err"], `"${typed}"`);
  }
});

test("a real amount still goes, as typed", async () => {
  for (const [typed, price] of [["50", 50], ["$99.50", 99.5], [" 1,250 ", 1250], ["0", 0], [".5", 0.5], ["40.", 40]]) {
    const { sent } = await press(typed);
    assert.deepEqual(sent, [{ company_id: CO, special_price: price, months: 1 }], `"${typed}"`);
  }
});
