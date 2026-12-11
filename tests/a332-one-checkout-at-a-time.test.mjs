// ONE CHECKOUT AT A TIME.
//
// The office's startCheckout (Billing tab and the trial-over screen) and the
// welcome page's choosePlan both POST to create-checkout-session. Neither had
// an in-flight guard, so a double tap sent two requests at once. For a company
// with no Stripe customer yet, each request created its own customer
// (create-checkout-session/index.ts makes one when none is stored), and a
// quick Crew-then-Pro raced two plan changes.
//
// This lifts the REAL functions out of both pages and runs them against a fake
// DOM and a fetch that only answers when the test says so.
//
// Run:  node --test tests/a332-one-checkout-at-a-time.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const grabFn = (src, name) => {
  const start = src.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  const head = src.lastIndexOf("async ", start) === start - 6 ? start - 6 : start;
  let i = src.indexOf("{", start), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}") { depth--; if (!depth) return src.slice(head, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};

const PAGES = [
  { file: "website/dashboard.html", fn: "startCheckout", msgFn: "msg" },
  { file: "website/welcome.html", fn: "choosePlan", msgFn: "say" },
];

// A harness: three plan buttons, the third already disabled (a plan with no
// price id on the office's Billing tab), and a fetch whose answers the test
// releases one at a time.
function harness(page) {
  const src = readFileSync(page.file, "utf8");
  const buttons = [0, 1, 2].map(i => ({ disabled: i === 2, dataset: {} }));
  const calls = [];
  const messages = [];
  const location = { href: "about:blank", reload() { location.reloaded = true; } };
  const env = {
    document: { querySelectorAll: sel => (sel === "button[data-plan]" ? buttons : []) },
    window: { addEventListener() {} },
    fetch: () => new Promise((resolve, reject) => calls.push({ resolve, reject })),
    db: { auth: { getSession: async () => ({ data: { session: { access_token: "t" } } }) } },
    tr: k => k,
    location,
    setTimeout: () => {},
    state: {},
    render: () => {},
    SUPA_URL: "https://example.invalid",
    [page.msgFn]: (id, text, kind) => messages.push({ text, kind }),
  };
  const names = Object.keys(env);
  const make = new Function(
    ...names,
    [
      "let checkoutBusy = false;",
      grabFn(src, "setCheckoutBusy"),
      grabFn(src, page.fn),
      `return { run: ${page.fn}, busy: () => checkoutBusy, setCheckoutBusy };`,
    ].join("\n"),
  );
  const api = make(...names.map(n => env[n]));
  const answer = body => calls.shift().resolve({ json: async () => body });
  const tick = () => new Promise(r => setImmediate(r));
  return { api, buttons, calls, messages, location, answer, tick, src };
}

for (const page of PAGES) {
  test(`${page.file}: a second tap while the first is out sends nothing`, async () => {
    const h = harness(page);
    const first = h.api.run({ id: "price_crew", name: "Crew" });
    await h.tick();
    h.api.run({ id: "price_pro", name: "Pro" });
    h.api.run({ id: "price_pro", name: "Pro" });
    await h.tick();
    assert.equal(h.calls.length, 1, "only one request may be in flight");
    assert.deepEqual(h.buttons.map(b => b.disabled), [true, true, true]);
    h.answer({ error: "nope" });
    await first;
  });

  test(`${page.file}: a failure gives the buttons back, but not one that was already off`, async () => {
    const h = harness(page);
    const p = h.api.run({ id: "price_crew", name: "Crew" });
    await h.tick();
    h.answer({ error: "Card declined" });
    await p;
    assert.equal(h.api.busy(), false);
    assert.deepEqual(h.buttons.map(b => b.disabled), [false, false, true],
      "the plan with no price id must stay disabled");
    assert.ok(h.buttons.every(b => !b.dataset.busy));
    assert.equal(h.messages.at(-1).kind, "err");
    // And a fresh tap works again.
    h.api.run({ id: "price_crew", name: "Crew" });
    await h.tick();
    assert.equal(h.calls.length, 1);
  });

  test(`${page.file}: a network error gives the buttons back`, async () => {
    const h = harness(page);
    const p = h.api.run({ id: "price_crew", name: "Crew" });
    await h.tick();
    h.calls.shift().reject(new Error("Failed to fetch"));
    await p;
    assert.equal(h.api.busy(), false);
    assert.deepEqual(h.buttons.map(b => b.disabled), [false, false, true]);
  });

  test(`${page.file}: going to Stripe stays busy, and Back from Stripe frees it`, async () => {
    const h = harness(page);
    const p = h.api.run({ id: "price_crew", name: "Crew" });
    await h.tick();
    h.answer({ url: "https://checkout.example/s" });
    await p;
    assert.equal(h.location.href, "https://checkout.example/s");
    assert.equal(h.api.busy(), true, "no second tap while the page navigates away");
    // The page's pageshow handler: a restore from the back/forward cache
    // would otherwise leave every plan button dead.
    assert.match(h.src,
      /addEventListener\('pageshow',\s*e\s*=>\s*\{\s*if \(e\.persisted\) setCheckoutBusy\(false\);\s*\}\)/);
    h.api.setCheckoutBusy(false);
    assert.deepEqual(h.buttons.map(b => b.disabled), [false, false, true]);
  });
}

test("welcome.html: an in-place upgrade frees the buttons", async () => {
  const h = harness(PAGES[1]);
  const p = h.api.run({ id: "price_pro", name: "Pro" });
  await h.tick();
  h.answer({ upgraded: true, plan: "Pro" });
  await p;
  assert.equal(h.api.busy(), false);
});

test("dashboard.html: an in-place upgrade stays busy until the page reloads", async () => {
  const h = harness(PAGES[0]);
  const p = h.api.run({ id: "price_pro", name: "Pro" });
  await h.tick();
  h.answer({ upgraded: true, plan: "Pro" });
  await p;
  assert.equal(h.api.busy(), true);
  assert.equal(h.messages.at(-1).kind, "ok");
});

test("CANARY: without the guard, two taps send two requests", async () => {
  // The function as it was before a332: no checkoutBusy check.
  const src = readFileSync("website/dashboard.html", "utf8");
  const unguarded = grabFn(src, "startCheckout")
    .replace("if (checkoutBusy) return;", "")
    .replace(/setCheckoutBusy\((true|false)\);/g, "");
  let n = 0;
  const run = new Function("fetch", "db", "msg", "tr", "SUPA_URL", "location", "setTimeout",
    unguarded + "\nreturn startCheckout;")(
    () => { n++; return new Promise(() => {}); },
    { auth: { getSession: async () => ({ data: {} }) } }, () => {}, k => k, "", {}, () => {});
  run({ id: "a" }); run({ id: "a" });
  await new Promise(r => setImmediate(r));
  assert.equal(n, 2);
});
