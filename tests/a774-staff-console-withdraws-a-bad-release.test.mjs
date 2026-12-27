// The staff console can take a bad app release back.
//
// supabase_p2_release_rollback.sql installed admin_demote_release (live: it is
// in supabase/dev/fingerprint-prod.txt), the inverse of admin_promote_release:
// audience back to 'limited' with nobody on the list, so no further phone is
// offered the build. Nothing on the console called it, so withdrawing a build
// that crashes on every phone still meant the SQL editor at 2am. The Releases
// table now has a Withdraw button on every row that still reaches somebody; it
// asks first (second factor, then a red confirm that says it does not
// uninstall, and which release phones fall back to) and calls the RPC through
// adminAction, the same door as Promote.
//
// The REAL renderReleases is lifted out of the page and run with stand-ins.
//
// Run:
//   node tests/a774-staff-console-withdraws-a-bad-release.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("website/admin.html", "utf8");
const code = src
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^[ \t]*\/\/.*$/gm, "");

function grab(name) {
  let start = code.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  let i = code.indexOf("{", code.indexOf(")", start)), depth = 0;
  for (let j = i; j < code.length; j++) {
    if (code[j] === "{") depth++;
    else if (code[j] === "}") { depth--; if (!depth) return code.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
}

const TR = (key, ...args) => key + (args.length ? "|" + args.join("|") : "");
const ESC = (s) => String(s ?? "");

function run({ releases, releaseAudience = [], releaseAudienceError = "" }) {
  const bag = {};
  const $ = (id) => bag[id] || (bag[id] = { textContent: "", innerHTML: "", style: {} });
  const calls = [];
  const buttons = {};
  const document = {
    querySelectorAll(sel) {
      const m = /^\[data-(\w+)\]$/.exec(sel);
      if (!m) return [];
      const attr = m[1];
      const ids = [...bag.releaseRows.innerHTML.matchAll(new RegExp(`data-${attr}="([^"]*)"`, "g"))].map(x => x[1]);
      return ids.map(id => {
        const b = { dataset: { [attr]: id }, listeners: [], addEventListener(_t, f) { this.listeners.push(f); } };
        (buttons[attr] ||= {})[id] = b;
        return b;
      });
    },
  };
  const adminAction = async (fn, args, confirmOpts, btn) => { calls.push({ fn, args, confirmOpts, btn }); return true; };
  const fn = new Function("$", "tr", "esc", "day", "releases", "releaseError",
    "releaseAudience", "releaseAudienceError", "document", "adminAction", "ask",
    grab("renderReleases") + "\nreturn renderReleases;")(
    $, TR, ESC, () => "2026-12-27", releases, "", releaseAudience, releaseAudienceError,
    document, adminAction, async () => true);
  fn();
  return { html: bag.releaseRows.innerHTML, calls, buttons };
}

const rel = (id, code, audience, extra = {}) => ({
  id, version_name: "1." + code, version_code: code, audience, is_mandatory: false,
  notes: "", released_at: "2026-12-20T00:00:00Z", download_url: null, ...extra,
});

test("a release out to everyone has a Withdraw button; one already withdrawn has none", () => {
  const { html } = run({ releases: [rel("new", 1660, "everyone"), rel("gone", 1650, "limited")] });
  assert.match(html, /data-withdraw="new"/);
  assert.doesNotMatch(html, /data-withdraw="gone"/, "limited with nobody named reaches nobody already");
  assert.match(html, /class="danger" data-withdraw="new"/, "drawn as the dangerous action it is");
});

test("a staged rollout to named companies can be withdrawn too, and so can one whose list was not read", () => {
  const named = run({
    releases: [rel("staged", 1660, "limited")],
    releaseAudience: [{ release_id: "staged", company_name: "Hillsborough Fence" }],
  });
  assert.match(named.html, /data-withdraw="staged"/);
  const unread = run({ releases: [rel("staged", 1660, "limited")], releaseAudienceError: "permission denied" });
  assert.match(unread.html, /data-withdraw="staged"/, "not knowing who has it is not 'nobody has it'");
});

test("Withdraw asks first, in red, says what phones fall back to, and calls admin_demote_release", async () => {
  const future = new Date(Date.now() + 86400000).toISOString();
  const { calls, buttons } = run({ releases: [
    rel("bad", 1660, "everyone"),
    rel("prev", 1656, "everyone"),
    rel("older", 1573, "everyone"),
    rel("early", 1658, "limited"),
    rel("later", 1670, "everyone", { available_from: future }),
  ] });
  await buttons.withdraw.bad.listeners[0]();
  assert.equal(calls.length, 1);
  const c = calls[0];
  assert.equal(c.fn, "admin_demote_release");
  assert.deepEqual(c.args, { target_id: "bad" });
  assert.equal(c.btn, buttons.withdraw.bad, "the button is held down for the round trip");
  assert.ok(c.confirmOpts, "never without a question first");
  assert.equal(c.confirmOpts.danger, true);
  assert.equal(c.confirmOpts.title, "confirmWithdrawTitle");
  assert.equal(c.confirmOpts.body, "confirmWithdrawBody|1.1660|withdrawFallsBackTo|1.1656",
    "the newest OTHER release out to everyone now, not a limited or not-yet-visible one");
});

test("with nothing else out to everyone, the dialog says phones are offered no update", async () => {
  const { calls, buttons } = run({ releases: [rel("only", 1660, "everyone"), rel("early", 1650, "limited")] });
  await buttons.withdraw.only.listeners[0]();
  assert.equal(calls[0].confirmOpts.body, "confirmWithdrawBody|1.1660|withdrawFallsBackToNothing");
});

test("the words exist in English, Spanish and French, and the function is live", () => {
  for (const key of ["releaseWithdrawBtn", "confirmWithdrawTitle", "confirmWithdrawBody",
    "withdrawFallsBackTo", "withdrawFallsBackToNothing"]) {
    const n = (src.match(new RegExp("\\b" + key + ":'", "g")) || []).length;
    assert.equal(n, 3, key + " in en/es/fr");
  }
  for (const body of src.match(/confirmWithdrawBody:'(?:\\'|[^'])*'/g)) {
    assert.equal((body.match(/%s/g) || []).length, 2, "both blanks in every language: " + body);
  }
  const prod = readFileSync("supabase/dev/fingerprint-prod.txt", "utf8");
  assert.match(prod, /FUNC admin_demote_release\(target_id uuid\) returns=void secdef=t/);
});

test("PLANTED: a page whose Withdraw skips the question is caught", async () => {
  const planted = grab("renderReleases").replace(/\{\s*title: tr\('confirmWithdrawTitle'\)[\s\S]*?\}, b\);/, "null, b);");
  assert.notEqual(planted, grab("renderReleases"), "the plant must change the code");
  const calls = [];
  const bag = {};
  const $ = (id) => bag[id] || (bag[id] = { textContent: "", innerHTML: "", style: {} });
  let btn;
  const document = { querySelectorAll: (sel) => sel === "[data-withdraw]"
    ? [btn = { dataset: { withdraw: "bad" }, addEventListener(_t, f) { this.f = f; } }] : [] };
  new Function("$", "tr", "esc", "day", "releases", "releaseError", "releaseAudience",
    "releaseAudienceError", "document", "adminAction", "ask", planted + "\nreturn renderReleases;")(
    $, TR, ESC, () => "", [rel("bad", 1660, "everyone")], "", [], "", document,
    async (fn, args, confirmOpts) => { calls.push(confirmOpts); }, async () => true)();
  await btn.f();
  assert.equal(calls[0], null, "the planted page asks nothing, which the test above would refuse");
});
