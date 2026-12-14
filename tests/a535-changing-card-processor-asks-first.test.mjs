// Billing: pressing the other card processor must not drop a working
// connection without asking, and coming back from a connection that failed
// must say so.
//
// THE DEFECTS. choose_payment_processor empties the stored account when the
// processor changes, and the button called it on one tap. The company stopped
// taking cards, and a Square payment on a link already sent could no longer be
// matched to it (square-webhook finds the company by that account). And the
// "would not complete the connection" line was English only, and drawn before
// the page loaded, so the panel's ordinary line replaced it.
//
// The page's own functions run in a vm. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const cut = (from, to) => { const i = html.indexOf(from); assert.ok(i >= 0, from); return html.slice(i, html.indexOf(to, i) + to.length); };
const fn = (name) => cut(`\nfunction ${name}(`, "\n}\n");
const DICT = {};
for (const lang of ["en", "es", "fr"]) DICT[lang] = (await import(`../website/js/i18n/${lang}.mjs`)).default;
const say = (lang) => (key, ...args) => {
  assert.ok(DICT[lang][key], `${lang} ${key}`);
  return args.reduce((s, a) => s.replace("%s", a), DICT[lang][key]);
};

/** Draws the panel and hands back one button per processor. */
function panel({ lang = "en", conn, answer = false }) {
  const asked = [], calls = [], buttons = {};
  for (const id of ["stripe", "square"]) buttons[id] = { dataset: { proc: id }, addEventListener(_t, f) { this.press = f; } };
  const els = { processorBox: { querySelectorAll: () => Object.values(buttons) }, processorMsg: {},
    processorChoices: { insertAdjacentHTML() {} }, connectProc: { addEventListener() {} } };
  const ctx = vm.createContext({ $: (id) => els[id], esc: String, tr: say(lang), profile: { role: "OWNER" }, paymentConn: conn, paymentConnUnread: false, msg() {},
    ask: async (q) => { asked.push(q); return answer; },
    db: { rpc: async (name, args) => { calls.push([name, args?.which]); return { data: [], error: null }; } } });
  vm.runInContext(cut("\nconst PROCESSORS = [", "\n];") + fn("renderProcessor") + "renderProcessor();", ctx);
  return { asked, chosen: () => calls.filter(([n]) => n === "choose_payment_processor").map(([, w]) => w), press: (id) => buttons[id].press() };
}
const SQUARE = { processor: "square", connected: true, display_name: "Acme" };

test("a connected processor is not dropped on one tap: it asks, in every language, and No changes nothing", async () => {
  for (const lang of ["en", "es", "fr"]) {
    const p = panel({ lang, conn: SQUARE });
    await p.press("stripe");
    assert.equal(p.asked.length, 1);
    const { title, body, confirmLabel, danger } = p.asked[0];
    assert.match(title, /Square/);
    assert.match(body, /Square[\s\S]*Stripe|Stripe[\s\S]*Square/);
    assert.doesNotMatch(title + body + confirmLabel, /%s|undefined/);
    assert.equal(danger, true);
    assert.deepEqual(p.chosen(), []);
  }
});

test("Yes changes it", async () => {
  const p = panel({ conn: SQUARE, answer: true });
  await p.press("stripe");
  assert.deepEqual(p.chosen(), ["stripe"]);
});

test("with nothing to lose it does not ask", async () => {
  for (const [conn, id] of [[null, "square"], [{ processor: "square", connected: false }, "stripe"], [SQUARE, "square"]]) {
    const p = panel({ conn });
    await p.press(id);
    assert.equal(p.asked.length, 0);
    assert.deepEqual(p.chosen(), [id]);
  }
});

test("what happened at Square or Stripe is said after the page has loaded, in her language", () => {
  const load = cut("  // Same mistake as renderSetup had", "\n\n");
  for (const lang of ["en", "es", "fr"]) {
    const back = (search) => {
      const said = [], tabs = [];
      const ctx = vm.createContext({ URLSearchParams, location: { search, pathname: "/", hash: "" }, history: { replaceState() {} },
        tr: say(lang), switchTab: (t) => tabs.push(t), setSettingsSub: (t) => tabs.push(t), msg: (_el, text, kind) => said.push([text, kind]), renderProcessor: () => said.push(["panel", ""]) });
      vm.runInContext(cut("let processorReturn", "\n") + fn("settleAfterSquare") + "settleAfterSquare();" + load + load, ctx);
      return { said, tabs };
    };
    for (const [p, kind] of [["failed", "err"], ["expired", "err"], ["cancelled", "info"], ["who-knows", "err"]]) {
      const { said, tabs } = back("?square=" + p);
      assert.deepEqual(tabs, ["settings", "pay"]);
      assert.deepEqual(said.map(([, k]) => k), ["", kind, ""], `${p}: after the panel, and once`);
      if (p !== "expired") assert.match(said[1][0], /Square/);
      if (lang !== "en") assert.ok(!Object.values(DICT.en).includes(said[1][0]));
    }
    assert.match(back("?stripe=failed").said[1][0], /Stripe/);
    // Connected: the panel's own line says so, with the account's name.
    assert.deepEqual(back("?square=connected"), { said: [["panel", ""], ["panel", ""]], tabs: ["settings", "pay"] });
    assert.deepEqual(back(""), { said: [["panel", ""], ["panel", ""]], tabs: [] });
  }
});
