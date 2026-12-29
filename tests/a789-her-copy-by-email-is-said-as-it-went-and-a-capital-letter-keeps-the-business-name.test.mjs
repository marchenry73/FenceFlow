// Two small things the 29 Dec inventory's readers found, both confirmed in the
// code and both LIVE by main's code.
//
// 1. The approve box promises "You'll get a copy of everything". quote-view
//    answers the approval with what became of the contract email (sent, to a
//    masked address / pending / no address on the job / not sent), and the
//    page never read it: a customer with no email on the job was promised a
//    copy and told nothing. Now the thank-you says a copy was emailed (and
//    where), or that none could be and where to keep one herself.
//
// 2. Sign-up keeps the typed business name under the typed address until the
//    login exists, and only "the person who typed it" may use it. The sign-in
//    service stores addresses in lower case, so an address typed with a
//    capital letter (a phone's keyboard does that) was a stranger's: the name
//    was thrown away and asked for again.
//
// Reads the pages as text and runs their marked blocks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const PAGE = read("website/quote.html");
const DASH = read("website/dashboard.html");

const block = (src, name) => {
  const m = new RegExp(`/\\* ${name} \\*/([\\s\\S]*?)/\\* END ${name} \\*/`).exec(src);
  assert.ok(m, `the ${name} block is marked`);
  return m[1];
};

const copyNoteFor = new Function(`${block(PAGE, "COPY NOTE")}; return copyNoteFor;`)();

test("sent: she is told, and to which (masked) address when one came back", () => {
  assert.deepEqual(copyNoteFor({ state: "sent", to: "p***@example.test" }, true), ["copyEmailedTo", "p***@example.test"]);
  assert.deepEqual(copyNoteFor({ state: "sent", to: "  " }, true), ["copyEmailed"]);
  assert.deepEqual(copyNoteFor({ state: "sent" }, false), ["copyEmailed"]);
  assert.deepEqual(copyNoteFor({ state: "sent", to: "x".repeat(121) }, true), ["copyEmailed"], "nothing huge is printed");
  assert.deepEqual(copyNoteFor({ state: "sent", to: 7 }, true), ["copyEmailed"]);
});

test("no address on the job, or not sent: pointed at the copy she can keep, only when that button is there", () => {
  assert.deepEqual(copyNoteFor({ state: "no_address" }, true), ["copyNotEmailed"]);
  assert.deepEqual(copyNoteFor({ state: "not_sent" }, true), ["copyNotEmailed"]);
  assert.equal(copyNoteFor({ state: "no_address" }, false), null);
});

test("still going, unknown, or no answer about it: nothing is said either way", () => {
  for (const mail of [{ state: "pending" }, { state: "failed" }, {}, null, undefined, "sent", { state: "SENT" }]) {
    assert.equal(copyNoteFor(mail, true), null, JSON.stringify(mail));
  }
});

test("the approval's answer is read after the thank-you, and cannot turn it into an error", () => {
  assert.match(PAGE, /markApproved\(j\.approvedBy\|\|name\);\s*(\/\/[^\n]*\n\s*)*try\{\s*const copyNote=copyNoteFor\(j\.contractEmail, \$\('downloadBtn'\)\.style\.display!=='none'\);\s*\$\('copyNote'\)\.textContent=copyNote \? tr\.apply\(null, copyNote\) : '';\s*\}catch\(e\)\{[^}]*\}/);
  assert.match(PAGE, /<div id="nextSteps"><\/div>\s*<div id="copyNote"><\/div>/, "inside the thank-you strip");
  assert.match(PAGE, /#copyNote:not\(:empty\)\{[^}]*color:var\(--ok-dk\)[^}]*overflow-wrap:anywhere/, "theme token; a long address wraps at 360px");
});

test("the three sentences are in English, Spanish and French, and name the button as the page does", () => {
  for (const k of ["copyEmailedTo", "copyEmailed", "copyNotEmailed"]) {
    assert.equal((PAGE.match(new RegExp(`^\\s*${k}: '`, "gm")) || []).length, 3, k);
  }
  assert.equal((PAGE.match(/^\s*copyEmailedTo: '[^'\n]*%s[^'\n]*',$/gm) || []).length, 3, "each has the address");
  for (const label of ["Download a copy", "Descargar una copia", "Télécharger une copie"]) {
    assert.ok(new RegExp(`copyNotEmailed: '[^\\n]*${label}`).test(PAGE), label);
    assert.ok(PAGE.includes(`downloadCopy: '${label}'`), label);
  }
});

const sameAddress = new Function(`${block(DASH, "SAME ADDRESS")}; return sameAddress;`)();

test("the address as typed and as the sign-in service keeps it are one person", () => {
  assert.equal(sameAddress("Pat@Example.test", "pat@example.test"), true);
  assert.equal(sameAddress(" pat@example.test ", "PAT@EXAMPLE.TEST"), true);
  assert.equal(sameAddress("pat@example.test", "sam@example.test"), false);
});

test("nothing is never somebody", () => {
  for (const [a, b] of [["", ""], [null, undefined], ["pat@example.test", ""], ["", "pat@example.test"], [undefined, "pat@example.test"]]) {
    assert.equal(sameAddress(a, b), false, JSON.stringify([a, b]));
  }
});

test("the office compares the kept business name's address that way", () => {
  assert.match(DASH, /if \(pending && pending\.email && !sameAddress\(pending\.email, user\.email\)\) \{\s*localStorage\.removeItem\('ff_pending_company'\);\s*pending = null;/);
  assert.doesNotMatch(DASH, /pending\.email !== user\.email/);
});
