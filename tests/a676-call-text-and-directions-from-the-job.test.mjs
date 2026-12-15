// CALL, TEXT AND DIRECTIONS FROM THE OFFICE'S JOB SHEET.
//
// The number and the address were only text in a box. Runs the page's own
// functions on made-up values. No network.
//   node --test tests/a676-call-text-and-directions-from-the-job.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { load, src, loadTL } from "./a27-pricelist-lib.mjs";
import { firstPhone } from "../website/js/lib/customer-page.mjs";

function links(phone, address) {
  const els = { j_phone: { value: phone }, j_address: { value: address } };
  for (const id of ["j_call", "j_text", "j_directions"]) {
    els[id] = { href: "old", style: { display: "" }, removeAttribute(k) { delete this[k]; } };
  }
  load(["showContactLinks"], { $: (id) => els[id], firstPhone }).showContactLinks();
  return ["j_call", "j_text", "j_directions"].map((id) => (els[id].style.display === "none" ? null : els[id].href));
}

test("a job with both gets three links, and the address is written safely into its link", () => {
  assert.deepEqual(links("(555) 010-4567", " 12 Oak St #4 & Elm, Reno "), ["tel:5550104567", "sms:5550104567",
    "https://www.google.com/maps/dir/?api=1&destination=12%20Oak%20St%20%234%20%26%20Elm%2C%20Reno"]);
});

test("the number dialled is the first one in the box, without its extension", () => {
  const tel = (s) => links(s, "")[0];
  assert.equal(tel("555-010-4567 ext 12"), "tel:5550104567");
  assert.equal(tel("555.010.4567 / 555-010-9999"), "tel:5550104567");
  assert.equal(tel("Cell: +1 (555) 010-4567"), "tel:+15550104567");
  // Only a space between two numbers: both were dialled as one of twenty digits.
  assert.equal(tel("555-010-4567 555-010-9999"), "tel:5550104567");
  assert.equal(tel("+1 555 010 4567 555 010 9999"), "tel:+15550104567");
  assert.equal(tel("555-0104 555-0105"), "tel:5550104");
  assert.equal(tel("+44 20 7946 0958"), "tel:+442079460958", "a number from abroad stays whole");
  assert.equal(tel("12345678901234567890"), null, "that is no phone number");
});

test("nothing to call or drive to shows no link, and the last job's link is gone", () => {
  for (const phone of ["", "ask for Ana", "12345", null]) assert.deepEqual(links(phone, "  "), [null, null, null]);
});

test("the links follow the job that opens, typing, and a corrected address", () => {
  assert.match(src, /el\.value=openJob\[k\]\|\|'';\}\);\s*showContactLinks\(\);/);
  assert.match(src, /for \(const id of \['j_phone', 'j_address'\]\) \$\(id\)\.addEventListener\('input', showContactLinks\);/);
  assert.match(src, /\$\('j_address'\)\.value=j\.matched;\s*showContactLinks\(\);/);
  const TL = loadTL();
  for (const [id, key] of [["j_call", "chaseCall"], ["j_text", "chaseText"], ["j_directions", "jobDirectionsBtn"]]) {
    assert.match(src, new RegExp(`<a class="btn btn-sm btn-grey" id="${id}"[^>]*data-t="${key}"`));
    for (const lang of ["en", "es", "fr"]) assert.ok(TL[lang][key], lang + " " + key);
  }
  assert.match(src, /id="j_directions"[^>]*target="_blank" rel="noopener noreferrer"/);
});
