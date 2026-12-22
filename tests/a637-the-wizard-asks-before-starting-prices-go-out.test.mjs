// The job sheet refuses a quote priced off catalog rows nobody has checked and
// the phone asks first. The new client wizard said nothing, and it is where a
// new company sends its first one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "./a27-pricelist-lib.mjs";

const DICT = {};
for (const l of ["en", "es", "fr"]) DICT[l] = (await import(`../website/js/i18n/${l}.mjs`)).default;
const tr = (l) => (k, ...a) => { let i = 0; return String(DICT[l][k] ?? k).replace(/%s/g, () => a[i++]); };

const gate = (wiz, answers, lang = "en") => {
  const asked = [];
  const f = load(["wizUncheckedWords", "wizSendAnyway"], {
    wiz, tr: tr(lang), ask: async (o) => { asked.push(o); return answers.shift(); },
  }).wizSendAnyway;
  return { f, asked };
};
const fresh = (unchecked, o = {}) => ({ job: { sync_id: "J", ...o }, unchecked });

test("unchecked prices are asked about, once", async () => {
  const g = gate(fresh(["Panel"]), [false, true]);
  assert.equal(await g.f(), false, "no: nothing is copied or stamped");
  assert.equal(await g.f(), true);
  assert.equal(await g.f(), true);
  assert.equal(g.asked.length, 2, "not again after a yes");
  assert.match(g.asked[0].body, /Panel/);
});

test("checked prices, a failed read and a quote already sent go straight through", async () => {
  for (const w of [fresh([]), fresh(undefined), fresh(["Panel"], { quote_sent_at: "2026-12-01" })]) {
    const g = gate(w, []);
    assert.equal(await g.f(), true);
    assert.equal(g.asked.length, 0);
  }
});

test("it is said in all three languages, with the names and no loose marks", async () => {
  for (const l of ["en", "es", "fr"]) {
    const g = gate(fresh(["a", "b", "c", "d", "e", "f"]), [true], l);
    await g.f();
    assert.match(g.asked[0].body, /^6 .*a, b, c, d, e/);
    assert.doesNotMatch(g.asked[0].body + g.asked[0].title + g.asked[0].confirmLabel, /%s|wizUnchecked/);
  }
});

test("both ways out of the wizard ask", () => {
  const page = readFileSync("website/dashboard.html", "utf8");
  const at = page.indexOf("function wizWireSend(){");
  const body = page.slice(at, page.indexOf("/** A quote that has just gone out", at));
  const copy = body.indexOf("'wz_q_copy').addEventListener"), gateAt = body.indexOf("wizSendAnyway()", copy);
  assert.ok(gateAt > copy && gateAt < body.indexOf("copyLinkOrSay", copy));
  // Since a728 the schedule half on the same screen is saved first, then asked.
  assert.match(body, /'wz_q_sent'\)\.addEventListener\('click', async \(\)=>\{\s*if \(await wizSaveScheduleFirst\(\) && await wizSendAnyway\(\)\) wizMarkSent\(true\)/);
});
