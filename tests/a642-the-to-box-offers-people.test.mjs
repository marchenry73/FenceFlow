// a642 -- clicking To offers the people already written to, and the customers.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addressBook, suggestAddresses, pickAddress, parseAddressList } from "../website/js/lib/mail-render.mjs";

const sent = [
  { sent_at: "2026-12-01T10:00:00Z", send_state: "sent", to_list: [{ address: "Bob@Example.org", name: "" }], cc_list: null },
  { sent_at: "2026-12-10T10:00:00Z", send_state: "sent", to_list: [{ address: "ann@example.org", name: "Ann Lee" }], cc_list: [{ address: "office@acme.test", name: "Us" }] },
  { sent_at: "2026-12-12T10:00:00Z", send_state: "failed", to_list: [{ address: "typo@example.org", name: "" }], cc_list: [] },
];
const jobs = [{ customer_name: "Bob Stone", email: "bob@example.org" }, { customer_name: "Cara", email: "cara@example.org; not an address" }, { customer_name: "No mail", email: null }];
const book = addressBook({ sent, jobs, own: ["office@acme.test"], domains: ["reply.test"] });

test("the latest person first, one line each, named from the job, then customers", () => {
  assert.deepEqual(book.map((e) => [e.address, e.name]), [["ann@example.org", "Ann Lee"], ["bob@example.org", "Bob Stone"], ["cara@example.org", "Cara"]]);
});
test("our own addresses, reply addresses and failed sends are not offered", () => {
  const b = addressBook({ sent: [{ sent_at: "x", to_list: [{ address: "t1@reply.test" }, { address: "" }, null] }], own: [], domains: ["reply.test"] });
  assert.deepEqual(b, []);
  assert.ok(!book.some((e) => /office@|typo@/.test(e.address)));
});
test("typing narrows by name or address, and a word that starts with it comes first", () => {
  assert.deepEqual(suggestAddresses(book, "").map((e) => e.name), ["Ann Lee", "Bob Stone", "Cara"]);
  assert.deepEqual(suggestAddresses(book, "sto").map((e) => e.name), ["Bob Stone"]);
  assert.deepEqual(suggestAddresses(book, "bob@").map((e) => e.name), ["Bob Stone"]);
  assert.deepEqual(suggestAddresses(book, "zz"), []);
  assert.deepEqual(suggestAddresses([{ name: "", address: "barn@x.test" }, { name: "Arnold", address: "z@x.test" }], "arn").map((e) => e.address), ["z@x.test", "barn@x.test"]);
});
test("somebody already in the box is not offered again, and picking keeps the others", () => {
  assert.deepEqual(suggestAddresses(book, "ann@example.org, ").map((e) => e.name), ["Bob Stone", "Cara"]);
  assert.equal(pickAddress("bo", "bob@example.org"), "bob@example.org, ");
  const two = pickAddress("ann@example.org, ca", "cara@example.org");
  assert.deepEqual(parseAddressList(two), { ok: ["ann@example.org", "cara@example.org"], bad: [] });
});
test("the page reads sent mail only, escapes names, and keeps Escape to the list", () => {
  const page = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
  const load = page.slice(page.indexOf("async function loadMailPeople"), page.indexOf("function hideMailPeople"));
  assert.match(load, /\.eq\('folder_role', 'sent'\)/);
  const show = page.slice(page.indexOf("function showMailPeople"), page.indexOf("function pickMailPerson"));
  assert.match(show, /esc\(cleanLine\(r\.name \|\| r\.address\)\)/);
  assert.match(show, /esc\(r\.address\)/);
  assert.match(page, /if \(e\.key === 'Escape'\) \{ e\.preventDefault\(\); hideMailPeople\(\)/);
  for (const id of ["mc_to", "mc_cc", "mc_bcc"]) assert.ok(page.includes(`id="${id}_list"`), id);
  for (const l of ["en", "es", "fr"]) assert.match(readFileSync(new URL(`../website/js/i18n/${l}.mjs`, import.meta.url), "utf8"), /mailPeopleAria:'/);
});
