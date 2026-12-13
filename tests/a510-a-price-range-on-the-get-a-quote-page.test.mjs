/**
 * a510 -- A ROUGH PRICE RANGE ON THE GET-A-QUOTE PAGE.
 *
 *     node --test --import ./scripts/sandbox/register.mjs tests/a510-a-price-range-on-the-get-a-quote-page.test.mjs
 *
 * The owner's rules (11 Dec 2026): a range, never one price; called an estimate;
 * off until a company switches it on; the server sends only the range, never a
 * cost, margin or rate; with no usable price the form still works.
 *
 * lead-intake, lead.html's script and the office's functions all run for real
 * here, against a fake database and a fake page.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const TS = read("supabase/functions/lead-intake/index.ts");
const LEAD = read("website/lead.html");
const DASH = read("website/dashboard.html");
const TOKEN = "b5100000-0000-4000-8000-00000000000b";
const ON = { on: true, rates: { WOOD: { low: 31.5, high: 48 }, VINYL: { low: 40, high: 65 } } };

// ============================================================== the server ====

function server({ range = ON, minimum = 200, allowed = true, settingsError = null } = {}) {
  const inserted = [];
  const db = {
    rpc: async () => ({ data: allowed, error: null }),
    from: (table) => {
      const q = {
        select: () => q, eq: () => q, gte: async () => ({ count: 0, error: null }),
        maybeSingle: async () => table === "companies"
          ? { data: { id: "c1", name: "TESTONLY Fence Co", suspended: false }, error: null }
          : { data: settingsError ? null : { range, minimum }, error: settingsError },
        insert: async (row) => { inserted.push(row); return { error: null }; },
      };
      return q;
    },
  };
  let handler;
  new Function("Deno", "createClient", "console", stripTypeScriptTypes(TS).replace(/^import .*$/gm, ""))(
    { env: { get: () => "x" }, serve: (h) => { handler = h; } }, () => db, { error() {} });
  const url = `https://fn.test/lead-intake?c=${TOKEN}`;
  const out = async (r) => ({ status: r.status, text: await r.text() });
  return {
    inserted,
    raw: async (query = "") => out(await handler(new Request(url + query))),
    ask: async (query = "") => JSON.parse((await out(await handler(new Request(url + query)))).text),
    send: async (extra) => out(await handler(new Request(url, {
      method: "POST", body: JSON.stringify({ name: "Pat TESTONLY", phone: "555-010-1234", ...extra }),
    }))),
  };
}

test("a company with the switch on: a rounded range, and never its per-foot prices", async () => {
  const s = server();
  // 120 ft: 3,780 to 5,760, rounded outward.
  const { status, text } = await s.raw("&type=WOOD&feet=120");
  assert.equal(status, 200);
  assert.deepEqual(JSON.parse(text), { types: ["VINYL", "WOOD"], estimate: { low: 3700, high: 5800 } });
  assert.doesNotMatch(text, /31\.5|48|rate|minimum/i);
  assert.equal((await s.ask()).estimate, null, "no fence picked yet");
  for (const feet of [20, 21, 33, 100, 999, 2000]) {
    const { estimate: e } = await s.ask(`&type=WOOD&feet=${feet}`);
    assert.ok(e.low < e.high && e.low <= 31.5 * feet && e.high >= 48 * feet, `${feet} ft: ${JSON.stringify(e)}`);
  }
});

test("off, never set, or unusable: nothing is offered", async () => {
  const w = (r) => ({ on: true, rates: { WOOD: r } });
  for (const range of [null, {}, "x", [], { ...ON, on: false }, { ...ON, on: "true" }, { on: true }, w({ low: 30, high: 30 }),
    w({ low: 50, high: 30 }), w({ low: 0, high: 30 }), w({ low: -5, high: 30 }), w({ low: "a", high: 30 }), w({ high: 30 }), w(null)])
    assert.deepEqual(await server({ range }).ask("&type=WOOD&feet=100"), { types: [], estimate: null }, JSON.stringify(range));
  assert.deepEqual(await server({ settingsError: { message: "down" } }).ask(), { types: [], estimate: null });
});

test("no range for a length out of reach, an unknown fence, or under the minimum job charge", async () => {
  const s = server();
  for (const q of ["&type=WOOD", "&type=WOOD&feet=", "&type=WOOD&feet=19", "&type=WOOD&feet=2001", "&type=WOOD&feet=-50",
    "&type=WOOD&feet=1e99", "&type=WOOD&feet=abc", "&type=COMPOSITE&feet=100", "&type=constructor&feet=100", "&feet=100"])
    assert.equal((await s.ask(q)).estimate, null, q);
  const min = server({ minimum: 1500 });
  assert.equal((await min.ask("&type=WOOD&feet=30")).estimate, null, "945 dollars quoted by a company that charges 1,500 at least");
  assert.ok((await min.ask("&type=WOOD&feet=60")).estimate);
});

test("a company that is not taking requests gives no range either", async () => {
  for (const allowed of [false, null]) {
    const r = await server({ allowed }).raw("&type=WOOD&feet=120");
    assert.equal(r.status, 404);
    assert.doesNotMatch(r.text, /types|estimate/);
  }
});

test("the lead carries what she picked and the server's own range", async () => {
  const s = server();
  await s.send({ notes: "One gate", fenceType: "WOOD", feet: "120", estimate: { low: 1, high: 2 } });
  await s.send({ notes: "One gate" });
  await s.send({ fenceType: "<b>", feet: "120" });
  await s.send({ fenceType: "", feet: "" });
  assert.deepEqual(s.inserted.map((r) => r.notes), [
    "From the website: One gate\nWood, about 120 ft.\nRough range on your quote page: $3,700 to $5,800.",
    "From the website: One gate", "From the website: About 120 ft.", ""]);
  const down = server({ settingsError: { message: "down" } });
  assert.equal((await down.send({ fenceType: "WOOD", feet: 120 })).status, 200, "a lead is never lost over a range");
  assert.equal(down.inserted[0].notes, "From the website: Wood, about 120 ft.");
});

// ================================================================ the page ====

function page(answer, { lang = "en", token = TOKEN } = {}) {
  const els = {}, asked = [], posts = [], timers = [];
  const el = () => ({
    value: "", textContent: "", hidden: true, disabled: false, style: {}, kids: [], on: {},
    classList: { add() {}, remove() {} }, appendChild(k) { this.kids.push(k); },
    addEventListener(t, f) { this.on[t] = f; },
  });
  const $ = (id) => (els[id] ??= el());
  const scripts = [...LEAD.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join("\n");
  const fetchFake = async (url, init) => {
    if (init) { posts.push(JSON.parse(init.body)); return { ok: true, json: async () => ({ ok: true }) }; }
    asked.push(url);
    const a = await answer(new URL(url).searchParams);
    return { ok: a !== null, status: a === null ? 405 : 200, json: async () => a };
  };
  new Function("window", "document", "location", "navigator", "fetch", "setTimeout", "clearTimeout", scripts)(
    { FENCEFLOW_CONFIG: { SUPABASE_URL: "https://fn.test" } },
    { getElementById: $, createElement: el, addEventListener() {}, documentElement: {}, querySelectorAll: () => [] },
    { search: `?c=${token}&lang=${lang}` }, { language: "en" }, fetchFake,
    (f) => timers.push(f), (n) => { if (n) timers[n - 1] = null; });
  const settle = () => new Promise((r) => setImmediate(r));
  return {
    els, $, asked, posts, settle,
    type: async (t, feet) => { $("f_type").value = t; $("f_feet").value = feet; $("f_feet").on.input(); },
    fire: async () => { const run = timers.splice(0).filter(Boolean).map((f) => f()); await settle(); return run; },
    submit: async () => { await $("form").on.submit({ preventDefault() {} }); },
  };
}
const yes = async (q) => ({ types: ["WOOD", "NEW_KIND"], estimate: q.get("feet") ? { low: 3700, high: 5800 } : null });

test("the page: hidden unless offered, then a range called an estimate, in each language", async () => {
  for (const off of [async () => null, async () => ({ types: [] }), async () => { throw new TypeError("offline"); }]) {
    const p = page(off);
    await p.settle();
    assert.equal(p.$("fenceBox").hidden, true);
    await p.submit();
    assert.equal(p.posts.length, 1, "the form works without a range");
  }
  const heads = new Set();
  for (const lang of ["en", "es", "fr"]) {
    const p = page(yes, { lang });
    await p.settle();
    assert.equal(p.$("fenceBox").hidden, false);
    assert.deepEqual(p.$("f_type").kids.map((o) => o.value), ["", "WOOD"], "a type this page has no word for is left out");
    await p.type("WOOD", "120");
    assert.equal(p.$("range").hidden, true);
    await p.fire();
    assert.equal(p.$("range").hidden, false);
    assert.equal(p.$("rangeFigures").textContent, "$3,700 – $5,800");
    assert.match(p.$("rangeHead").textContent, /not a quote|no es un presupuesto|pas un devis/);
    assert.ok(p.$("rangeNote").textContent.length > 20);
    heads.add(p.$("rangeHead").textContent);
    await p.submit();
    assert.deepEqual([p.posts[0].fenceType, p.posts[0].feet], ["WOOD", "120"]);
  }
  assert.equal(heads.size, 3);
});

test("a late answer for another length is thrown away, and an old range never stays up", async () => {
  const waiting = [];
  const p = page((q) => q.get("feet") ? new Promise((r) => waiting.push(r)) : yes(q));
  await p.settle();
  await p.type("WOOD", "100"); await p.fire();
  await p.type("WOOD", "200"); await p.fire();
  waiting[1]({ estimate: { low: 6300, high: 9600 } }); await p.settle();
  waiting[0]({ estimate: { low: 3100, high: 4800 } }); await p.settle();
  assert.equal(p.$("rangeFigures").textContent, "$6,300 – $9,600");
  await p.type("WOOD", "");
  assert.equal(p.$("range").hidden, true);
});

test("no range for this fence says so without a figure, and a bad link asks nothing", async () => {
  const p = page(async () => ({ types: ["WOOD"], estimate: null }));
  await p.settle();
  await p.type("WOOD", "5"); await p.fire();
  assert.equal(p.$("rangeFigures").hidden, true);
  assert.equal(p.$("rangeHead").textContent, "");
  assert.match(p.$("rangeNote").textContent, /real price/);
  const bad = page(yes, { token: "nope" });
  await bad.settle();
  assert.equal(bad.asked.length, 0);
});

// ============================================================== the office ====

const cut = (a, b) => {
  const i = DASH.indexOf(a), j = DASH.indexOf(b, i);
  assert.ok(i > 0 && j > i, `not found: ${a}`);
  return DASH.slice(i, j);
};
const TYPES = cut("const WIZ_FENCE_TYPES = ", "\n");
const CODE = cut("let leadRangeLoaded = false;", "/* ---------- plan shape");

function office({ stored = null, readError = null, edit = true, drop = false } = {}) {
  const els = {}, saves = [], said = [];
  const mk = () => ({ value: "", checked: false, disabled: true, style: {}, className: "", childElementCount: 1 });
  const $ = (id) => (els[id] ??= mk());
  const st = { stored, readError };
  const chain = {
    select: () => chain, eq: () => chain,
    maybeSingle: async () => st.readError ? { data: null, error: st.readError } : { data: { lead_price_range: st.stored }, error: null },
  };
  const db = {
    from: () => chain,
    rpc: async (name, a) => { saves.push([name, a]); if (!drop) st.stored = a.new_settings.lead_price_range; return { error: null }; },
  };
  const fns = new Function("$", "db", "document", "profile", "canEdit", "msg", "tr", "esc", "wizFenceTypeLabel", "console",
    `${TYPES}\n${CODE}\nreturn { WIZ_FENCE_TYPES, loadLeadRange, saveLeadRange, leadRangeFromForm };`)(
    $, db, { querySelectorAll: () => Object.entries(els).filter(([k]) => k.startsWith("lr_")).map(([, e]) => e) },
    { company_id: "c1" }, () => edit, (_el, text) => said.push(text), (k, ...a) => [k, ...a].filter(Boolean).join(" "),
    String, (t) => t, { error() {} });
  return { $, els, saves, said, st, ...fns };
}

test("the office: saved whole, read back, and shown again", async () => {
  const o = office();
  await o.loadLeadRange();
  assert.equal(o.$("lr_on").checked, false, "off until the company switches it on");
  o.$("lr_on").checked = true;
  o.$("lr_WOOD_low").value = "31.5"; o.$("lr_WOOD_high").value = "48";
  await o.saveLeadRange();
  assert.deepEqual(o.saves, [["save_company_settings",
    { new_settings: { lead_price_range: { on: true, rates: { WOOD: { low: 31.5, high: 48 } } } } }]]);
  assert.deepEqual(o.said, ["leadRangeSavedOn"]);
  assert.deepEqual((await server({ range: o.st.stored }).ask()).types, ["WOOD"], "the server reads what the office wrote");

  const again = office({ stored: o.st.stored });
  await again.loadLeadRange();
  assert.deepEqual([again.$("lr_on").checked, again.$("lr_WOOD_low").value, again.$("lr_VINYL_low").value], [true, 31.5, ""]);

  const lost = office({ stored: ON, drop: true });
  await lost.loadLeadRange();
  lost.$("lr_on").checked = false;
  await lost.saveLeadRange();
  assert.deepEqual(lost.said, ["leadRangeVerifyFailed"], "a write that did not land is not called saved");
});

test("a failed read locks the form, and crew never see it", async () => {
  const o = office({ readError: { message: "offline" } });
  await o.loadLeadRange();
  assert.equal(o.$("saveLeadRange").disabled, true);
  assert.equal(o.$("lr_on").disabled, true);
  await o.saveLeadRange();
  const crew = office({ edit: false });
  await crew.loadLeadRange();
  assert.equal(crew.$("leadRangePanel").style.display, "none");
  await crew.saveLeadRange();
  assert.deepEqual([o.saves, crew.saves], [[], []]);
});

test("bad prices are refused by name and nothing is saved", () => {
  const { leadRangeFromForm: f } = office();
  const row = (low, high, bad) => [{ type: "WOOD", low, high, bad }];
  for (const r of [row("30", ""), row("", "40"), row("0", "40"), row("-1", "40"), row("30", "1001"), row("", "", true)])
    assert.deepEqual(f(true, r), { error: "leadRangeBad", which: "WOOD" }, JSON.stringify(r));
  for (const r of [row("40", "40"), row("41", "40")]) assert.equal(f(true, r).error, "leadRangeOrder");
  assert.equal(f(true, row("", "")).error, "leadRangeEmpty");
  assert.deepEqual(f(false, row("", "")).value, { on: false, rates: {} }, "switching off needs no prices");
  for (const r of [row("40", ""), row("41", "40"), row("x", "50")])
    assert.deepEqual(f(false, r).value, { on: false, rates: {} }, "a hidden box must not stop it being switched off");
});

test("the office, the server and the page offer the same fences, in every language", () => {
  const types = [...office().WIZ_FENCE_TYPES].sort();
  const words = new Function(`${cut2(TS, "const FENCE_WORDS", "const MIN_FEET").replace(/: Record<string, string>/, "")}; return FENCE_WORDS;`)();
  assert.deepEqual(Object.keys(words).sort(), types);
  const L = new Function(`${cut2(LEAD, "const L = {", "let LANG")}; return L;`)();
  for (const lang of ["en", "es", "fr"]) {
    assert.deepEqual(Object.keys(L[lang]).filter((k) => k.startsWith("type_")).map((k) => k.slice(5)).sort(), types, lang);
    assert.deepEqual(Object.keys(L[lang]).sort(), Object.keys(L.en).sort(), `${lang} has every string`);
  }
});
function cut2(src, a, b) { return src.slice(src.indexOf(a), src.indexOf(b, src.indexOf(a))); }
