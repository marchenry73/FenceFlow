// The contract said "There is no fixed cancellation fee" while the office kept
// $1 a foot. The owner decided the contract was the mistake (2026-12-12). The
// wording itself is pinned in a42. This covers who must NOT get the new words:
// contracts already signed, and what the office is told about them.
//
// The Kotlin is read and modelled, not run: the app cannot be built here.
//   node --test tests/a545-the-contract-says-the-dollar-a-foot.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { load, loadTL } from "./a27-pricelist-lib.mjs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const KT = read("app/src/main/java/com/fenceestimator/app/data/ContractTemplate.kt");
const constant = (name) => {
  const m = new RegExp(`const val ${name}: String = """([\\s\\S]*?)"""`).exec(KT);
  assert.ok(m, name);
  return m[1];
};
const LANGS = [["EN", "DEFAULT_CONTRACT_TERMS"], ["ES", "DEFAULT_CONTRACT_TERMS_ES"], ["FR", "DEFAULT_CONTRACT_TERMS_FR"]];

test("a contract signed before the change is reprinted with the words it was signed under, to the letter", () => {
  const listed = KT.slice(KT.indexOf("SUPERSEDED_DEFAULT_TERMS_SHA256: Set<String>"));
  for (const [lang, name] of LANGS) {
    const now = constant(name);
    // The two markers, read out of the Kotlin call for this language.
    const call = new RegExp(`swapped\\(now, "([^"]+)", "([^"]+)", TERMS_BEFORE_FEE_${lang}\\)`).exec(KT);
    assert.ok(call, lang);
    const [, from, until] = call;
    for (const mark of [from, until]) assert.equal(now.split(mark).length, 2, `${lang}: "${mark}" must be there exactly once`);
    const old = now.slice(0, now.indexOf(from)) + constant("TERMS_BEFORE_FEE_" + lang) + now.slice(now.indexOf(until));
    const hash = createHash("sha256").update(old.trim(), "utf8").digest("hex");
    assert.ok(listed.includes(hash), lang + ": not the text that shipped");
    assert.doesNotMatch(old, /\$/, lang + ": the fee is on a contract signed without it");
  }
});

test("the PDF asks with the signing date, and the cutoff is the day the wording changed", () => {
  assert.match(read("app/src/main/java/com/fenceestimator/app/estimate/PdfExporter.kt"),
    /defaultContractTermsFor\(business\.language, job\.signedAt\)/);
  assert.match(KT, /if \(signedAt == null \|\| signedAt >= PER_FOOT_FEE_TERMS_SINCE\) return now/);
  const ms = Number(/PER_FOOT_FEE_TERMS_SINCE: Long = ([\d_]+)L/.exec(KT)[1].replaceAll("_", ""));
  assert.equal(new Date(ms).toISOString(), "2026-12-13T00:00:00.000Z");
});

async function figures(terms) {
  const els = {};
  const $ = (id) => (els[id] ??= { innerHTML: "", textContent: "", className: "", style: {} });
  const page = load(["sheetStillOn", "loadCancellationTerms"], {
    $, tr: (k, ...a) => [k, ...a].join("|"), esc: String, money: (v) => "$" + v, fmtFeet: String,
    plainError: String, msg() {}, db: { rpc: async () => ({ data: [terms], error: null }) },
  }, "let openJob = { sync_id: 'A' };");
  await page.loadCancellationTerms();
  return els;
}

test("the office is warned before it keeps the fee, and only when there is one", async () => {
  const fee = await figures({ feet: 120, inconvenience: 120, retained: 120, paid: 500, refund_due: 380 });
  assert.equal(fee.cancelFeeOld.textContent, "cancelFeeOldContract|$120");
  assert.equal(fee.cancelFeeOld.className, "msg info");
  assert.match(fee.cancelLines.innerHTML, /\$380/, "the figure itself is the database's, unchanged");
  for (const none of [{ feet: 120, inconvenience: 0, within_cooling_off: true }, { feet: 0, inconvenience: 0 }]) {
    const free = await figures({ retained: 0, paid: 500, refund_due: 500, ...none });
    assert.equal(free.cancelFeeOld.textContent + free.cancelFeeOld.className, "");
  }
  const html = read("website/dashboard.html");
  const at = html.indexOf('id="cancelFeeOld"');
  assert.ok(at > html.indexOf('id="cancelFigures"') && at < html.indexOf('id="confirmCancel"'), "above the button that keeps it");
  const TL = loadTL();
  for (const lang of ["en", "es", "fr"]) assert.equal(TL[lang].cancelFeeOldContract.split("%s").length, 2, lang);
});
