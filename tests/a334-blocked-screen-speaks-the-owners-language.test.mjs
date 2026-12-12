// a334 -- the office's blocked / pick-a-plan screen speaks the owner's language.
//
// WHY. showBlocked() is the screen a company lands on when its free month has
// run out, when a payment state can't be read, or when it is on hold. It is
// the one screen that asks the owner to pay. Until 11 Dec 2026 only its plan
// line went through tr(): the title ("FenceFlowApp is paused", "Almost
// there"...), the reassurance paragraph, the "no longer has access" fallback,
// "Restart your subscription:" and both buttons were English literals, so a
// Spanish or French owner met English exactly where it costs the most.
//
// Every string now comes from a blk* key (plus the shared signOut) and carries
// a data-t, so the header's language switch repaints it. status.reason is the
// server's own sentence and is shown as sent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");
const load = async (l) => (await import(pathToFileURL(resolve(ROOT, `website/js/i18n/${l}.mjs`)).href)).default;
const [en, es, fr] = await Promise.all(["en", "es", "fr"].map(load));

const start = html.indexOf("function showBlocked(status){");
assert.ok(start > 0, "showBlocked found");
const body = html.slice(start, html.indexOf("\n}\n", start));
// Comments describe the old wording; only code counts.
const code = body.replace(/^\s*\/\/.*$/gm, "");

const KEYS = ["blkMonthEnded", "blkPickPlan", "blkRestartPlan", "blkTitleUnknown", "blkTitleOnHold",
  "blkTitleFresh", "blkTitlePaused", "blkNoAccess", "blkUnknownBody", "blkStillHere", "blkCheckAgain", "signOut"];

test("no English sentence is left as a literal on the blocked screen", () => {
  for (const s of ["Couldn't check your subscription", "Your account is on hold", "Almost there",
    "FenceFlowApp is paused", "This company no longer has access", "Restart your subscription",
    "almost always the connection", "still here in your account", ">Check again<", ">Sign out<"]) {
    assert.ok(!code.includes(s), `literal "${s}" is gone from showBlocked`);
  }
});

test("every key the screen uses is read through tr() and repainted by data-t", () => {
  for (const k of ["blkTitleUnknown", "blkTitleOnHold", "blkTitleFresh", "blkTitlePaused",
    "blkMonthEnded", "blkPickPlan", "blkRestartPlan"]) {
    assert.ok(code.includes(`'${k}'`), `${k} is chosen in showBlocked`);
  }
  for (const k of ["blkNoAccess", "blkUnknownBody", "blkStillHere", "blkCheckAgain", "signOut"]) {
    assert.ok(code.includes(`data-t="${k}">\${esc(tr('${k}'))}`), `${k} rendered with tr() and data-t`);
  }
  assert.match(code, /data-t="\$\{titleKey\}">\$\{esc\(tr\(titleKey\)\)\}/, "the title repaints");
  assert.match(code, /data-t="\$\{planLineKey\}">\$\{esc\(tr\(planLineKey\)\)\}/, "the plan line repaints");
});

test("the server's reason is shown as sent, without a data-t that would overwrite it", () => {
  assert.match(code, /<p style="color:var\(--muted\)">\$\{esc\(status\.reason\)\}<\/p>/);
});

test("the DOM ids the screen's handlers use are unchanged", () => {
  assert.match(code, /id="blockedRetry"/);
  assert.match(code, /id="blockedOut"/);
  assert.match(code, /id="billMsg"/);
  assert.match(code, /data-plan="\$\{i\}"/);
});

test("each key exists in en, es and fr, and es/fr are really translated", () => {
  for (const k of KEYS) {
    for (const [name, d] of [["en", en], ["es", es], ["fr", fr]]) {
      assert.equal(typeof d[k], "string", `${name}.${k} exists`);
      assert.ok(d[k].trim().length > 0, `${name}.${k} is not blank`);
    }
    assert.notEqual(es[k], en[k], `es.${k} is not the English`);
    assert.notEqual(fr[k], en[k], `fr.${k} is not the English`);
  }
});

test("no translation reintroduces a trial length (the free month is the only trial)", () => {
  for (const d of [en, es, fr]) {
    for (const k of KEYS) assert.doesNotMatch(d[k], /\b14\b/, `${k}: "${d[k]}"`);
  }
});
