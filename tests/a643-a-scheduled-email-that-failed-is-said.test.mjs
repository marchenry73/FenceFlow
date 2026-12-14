// a643 -- a scheduled email that could not be sent is said in the bell and on
// the dashboard, not only in Drafts, and pressing it opens the letter.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const page = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const cut = (from, to) => { const a = page.indexOf(from), b = page.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return page.slice(a, b); };

test("each failed letter makes one critical warning naming who and why, unless switched off", () => {
  const block = cut("if (alertOn('mail_failed'))", "  // Open punch-list items");
  const run = (on) => { const items = [];
    new Function("alertOn", "failedMail", "items", "tr", "cleanLine", block)(() => on,
      [{ id: "d1", to_text: "ann@example.org", subject: "Quote", send_at: "t1", send_error: "No key." }, { id: "d2", to_text: "", subject: "Hi", send_at: "t2", send_error: null }],
      items, (k, ...a) => [k, ...a].join("|"), (s) => String(s ?? "").trim());
    return items; };
  assert.deepEqual(run(true).map((i) => [i.severity, i.mailDraft, i.key, i.text]), [
    ["critical", "d1", "mail_failed:d1", "alertTxtMailFailed|ann@example.org|No key."],
    ["critical", "d2", "mail_failed:d2", "alertTxtMailFailed|Hi|—"]]);
  assert.deepEqual(run(false), []);
});

const load = async (answer, before, snap) => {
  let painted = 0;
  const q = { select: () => q, eq: () => q, order: () => q, limit: async () => { if (answer instanceof Error) throw answer; return answer; } };
  const f = new Function("db", "canUseMail", "failedMail", "dashSnapshot", "renderDash",
    cut("async function refreshFailedMail()", "async function openFailedMail") + "\nreturn refreshFailedMail().then(() => failedMail);");
  const now = await f({ from: () => q }, true, before, snap, () => { painted++; });
  return { now, painted };
};
test("it repaints only when the list changed, and a failed read forgets nothing", async () => {
  const one = [{ id: "d1", send_at: "t1" }];
  assert.deepEqual(await load({ data: one }, [], {}), { now: one, painted: 1 });
  assert.deepEqual(await load({ data: one }, one, {}), { now: one, painted: 0 });
  assert.deepEqual(await load({ data: [] }, one, {}), { now: [], painted: 1 });
  assert.deepEqual(await load({ data: one }, [], null), { now: one, painted: 0 });
  assert.deepEqual(await load({ error: {} }, one, {}), { now: one, painted: 0 });
  assert.deepEqual(await load(new Error("offline"), one, {}), { now: one, painted: 0 });
});
test("pressing it opens the letter from the bell and the dashboard, and it is read again after a send", () => {
  assert.match(cut("function renderBell()", "function bellClose()"), /it\.mailDraft\) row\.addEventListener\('click', \(\) => \{ bellClose\(\); openFailedMail\(it\.mailDraft\)/);
  assert.match(page, /if \(it && it\.mailDraft\) openFailedMail\(it\.mailDraft\)/);
  assert.match(cut("async function refreshMailBadge()", "\n}"), /refreshFailedMail\(\)/);
  assert.match(cut("async function dropComposeDraft()", "\n}"), /refreshFailedMail\(\)/);
  for (const l of ["en", "es", "fr"]) {
    const t = readFileSync(new URL(`../website/js/i18n/${l}.mjs`, import.meta.url), "utf8");
    assert.equal((t.match(/alertTxtMailFailed:'([^']*)'/)[1].match(/%s/g) || []).length, 2, l);
  }
});
