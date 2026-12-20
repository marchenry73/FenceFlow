// a700: the customer's copy by email of a change order signed from the link.
//
// The letter itself (quote-approval-email/email.ts, buildChangeOrderEmail),
// pure: facts in, words out, in en/es/fr. The send, the ledger and quote-view's
// call run end to end in a55-approval-email-send (section 10), against models.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_ORDER_WORDS, buildChangeOrderEmail, changeOrderKey, contractKey, LANGS,
} from "../supabase/functions/quote-approval-email/email.ts";

const facts = (over = {}) => ({
  companyName: "Test Fence Co", companyPhone: "555-0100", customerName: "Pat Buyer",
  address: "1 Test Street, Testville", description: "Extra gate by the shed", feet: 12, cost: 450,
  signedAt: "2026-12-09T15:00:00.000Z", timeZone: "America/New_York", total: 10160, balance: 8360,
  quoteUrl: "https://site.example.test/quote.html?t=abc", ...over,
});

test("the copy names the work, the charge, the date and the price now, in each language", () => {
  const want = {
    en: ["Your signed change order from Test Fence Co", "Work: Extra gate by the shed", "Extra length: about 12 ft",
      "Charge for this change: $450.00", "Signed on December 9, 2026.", "Total price, with the changes you signed: $10,160.00",
      "Left to pay: $8,360.00", "Your quote, any time: https://site.example.test/quote.html?t=abc"],
    es: ["Su orden de cambio firmada con Test Fence Co", "Trabajo: Extra gate by the shed", "Cargo por este cambio: $450.00",
      "Firmado el 9 de diciembre de 2026.", "Queda por pagar: $8,360.00"],
    fr: ["Votre avenant signé avec Test Fence Co", "Travaux : Extra gate by the shed", "Prix de cette modification : $450.00",
      "Signé le 9 décembre 2026.", "Reste à payer : $8,360.00"],
  };
  for (const lang of LANGS) {
    const e = buildChangeOrderEmail(facts(), lang);
    const all = `${e.subject}\n${e.text}`;
    for (const s of want[lang]) assert.ok(all.includes(s), `${lang}: missing ${s}\n${all}`);
    assert.ok(e.text.includes("Pat Buyer") && e.text.includes("1 Test Street, Testville"), lang);
    assert.ok(e.text.includes("555-0100"), `${lang}: how to reach the company`);
  }
});

test("only the charge and the totals are figures: no material cost, no deposit, no other amount", () => {
  for (const lang of LANGS) {
    const text = buildChangeOrderEmail({ ...facts(), material_cost: 120, materialCost: 120, deposit: 1800 }, lang).text;
    const amounts = [...text.matchAll(/\$[\d,]+\.\d\d/g)].map((m) => m[0]).sort();
    assert.deepEqual(amounts, ["$10,160.00", "$450.00", "$8,360.00"], lang);
    assert.ok(!/deposit|dep[oó]sito|acompte|material/i.test(text), `${lang}: ${text}`);
  }
  // Nothing left to pay is not printed as $0.00; no feet added is not "about 0 ft".
  const paid = buildChangeOrderEmail(facts({ balance: 0, feet: 0 }), "en").text;
  assert.ok(!paid.includes("Left to pay") && !paid.includes("Extra length"), paid);
});

test("what people typed stays plain one-line text; a long description keeps its own lines", () => {
  const e = buildChangeOrderEmail(facts({
    customerName: "Pat‮ Buyer", description: "Line one <b>bold</b>\r\nLine two\n\n\u0007Line three",
  }), "en");
  assert.ok(e.text.includes("Work:\n  Line one <b>bold</b>\n  Line two\n  Line three"), e.text);
  assert.ok(!/[‮\u0007\r]/.test(e.text));
  // A link we did not build is no link at all.
  assert.ok(!buildChangeOrderEmail(facts({ quoteUrl: "javascript:alert(1)" }), "en").text.includes("javascript"));
  // An unknown language is English.
  assert.equal(buildChangeOrderEmail(facts(), "de").subject, "Your signed change order from Test Fence Co");
});

test("every sentence exists in each language, with the same set of keys", () => {
  const keys = Object.keys(ALL_ORDER_WORDS.en).sort();
  for (const lang of LANGS) assert.deepEqual(Object.keys(ALL_ORDER_WORDS[lang]).sort(), keys, lang);
});

test("one copy per signature: the same order and moment is one key, a new signature another, never a contract's", async () => {
  const a = await changeOrderKey("C0000000-0000-4000-8000-000000000001", "2026-12-09T15:00:00Z");
  assert.match(a, /^[0-9a-f]{64}$/, "the ledger's check");
  assert.equal(a, await changeOrderKey("c0000000-0000-4000-8000-000000000001", "2026-12-09T15:00:00Z"));
  assert.notEqual(a, await changeOrderKey("c0000000-0000-4000-8000-000000000001", "2026-12-10T09:00:00Z"));
  assert.notEqual(a, await changeOrderKey("c0000000-0000-4000-8000-000000000002", "2026-12-09T15:00:00Z"));
  const contract = await contractKey({ address: "", total: 0, deposit: 0, runs: [], pxPerFoot: 20 });
  assert.notEqual(a, contract);
});
