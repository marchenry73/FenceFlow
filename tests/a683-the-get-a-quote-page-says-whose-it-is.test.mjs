// THE GET-A-QUOTE PAGE SAYS WHOSE IT IS, AND A SCRIPT THAT FILLS EVERY BOX IS
// REFUSED.
//
// The real lead-intake answers the real lead.html here, against a fake
// database and a fake page. No network.
//   node --test --import ./scripts/sandbox/register.mjs tests/a683-the-get-a-quote-page-says-whose-it-is.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const TS = read("supabase/functions/lead-intake/index.ts");
const LEAD = read("website/lead.html");
const TOKEN = "b6830000-0000-4000-8000-00000000000b";
const LOGO = "https://files.test/logo.png?token=1";

function server({ name = "TESTONLY Fence & Co", logo = "c1/logo.png", allowed = true, sign = async () => ({ data: { signedUrl: LOGO } }) } = {}) {
  const inserted = [], signed = [];
  const db = {
    rpc: async () => ({ data: allowed, error: null }),
    storage: { from: (bucket) => ({ createSignedUrl: (path, secs) => { signed.push([bucket, path, secs]); return sign(); } }) },
    from: (table) => {
      const q = {
        select: () => q, eq: () => q, gte: async () => ({ count: 0, error: null }),
        maybeSingle: async () => ({ data: table === "companies" ? { id: "c1", name, suspended: false, logo_path: logo } : null, error: null }),
        insert: async (row) => { inserted.push(row); return { error: null }; },
      };
      return q;
    },
  };
  let handler;
  new Function("Deno", "createClient", "console", stripTypeScriptTypes(TS).replace(/^import .*$/gm, ""))(
    { env: { get: () => "x" }, serve: (h) => { handler = h; } }, () => db, { error() {} });
  return { handler, inserted, signed };
}

async function page(answer, { lang = "en", fields = {} } = {}) {
  const els = {}, doc = { title: "" };
  const $ = (id) => (els[id] ??= {
    value: { f_name: "Pat TESTONLY", f_phone: "555-010-1234", ...fields }[id] ?? "", textContent: "", src: "", hidden: true, disabled: false, style: {}, on: {}, cls: new Set(),
    classList: { add: (c) => els[id].cls.add(c), remove: (c) => els[id].cls.delete(c) }, appendChild() {}, addEventListener(t, f) { this.on[t] = f; },
  });
  Object.assign(doc, { getElementById: $, createElement: () => ({}), addEventListener() {}, documentElement: {}, querySelectorAll: () => [] });
  const scripts = [...LEAD.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join("\n");
  new Function("window", "document", "location", "navigator", "fetch", scripts)(
    { FENCEFLOW_CONFIG: { SUPABASE_URL: "https://fn.test" } }, doc,
    { search: `?c=${TOKEN}&lang=${lang}` }, { language: "en" }, async (url, init) => answer(new Request(url, init)));
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
  return { $, doc, press: () => $("form").on.submit({ preventDefault() {} }) };
}

test("her screen carries the company's name and logo before she types anything", async () => {
  const s = server(), p = await page(s.handler);
  assert.equal(p.$("coName").textContent, "TESTONLY Fence & Co");
  assert.equal(p.doc.title, "Get a fence quote — TESTONLY Fence & Co");
  assert.equal(p.$("coLogo").src, LOGO);
  assert.equal(p.$("coLogo").cls.has("on"), false, "no empty white tile while it loads");
  p.$("coLogo").onload();
  assert.equal(p.$("coLogo").cls.has("on"), true);
  assert.deepEqual(s.signed, [["company-logos", "c1/logo.png", 3600]]);
});

test("no logo, a logo that cannot be signed, an older function or no signal: the form still works", async () => {
  for (const s of [server({ logo: "" }), server({ sign: async () => { throw new Error("down"); } }), server({ sign: async () => ({ data: null }) })]) {
    const p = await page(s.handler);
    assert.equal(p.$("coName").textContent, "TESTONLY Fence & Co");
    assert.equal(p.$("coLogo").src, "");
    await p.press();
    assert.equal(s.inserted.length, 1);
  }
  const old = await page(async () => new Response(JSON.stringify({ types: [], estimate: null })));
  assert.equal(old.$("coName").textContent, "", "left to the page's own heading");
  const dead = await page(async () => { throw new TypeError("Failed to fetch"); });
  assert.equal(dead.$("coName").textContent, "");
  const odd = await page(async () => new Response(JSON.stringify({ types: [], company: { name: "X", logoUrl: "javascript:alert(1)" } })));
  assert.equal(odd.$("coLogo").src, "");
});

test("a company that is not taking requests is not named, and the price question carries no name", async () => {
  const ask = async (s, q) => (await s.handler(new Request(`https://fn.test/lead-intake?c=${TOKEN}${q}`))).text();
  assert.doesNotMatch(await ask(server({ allowed: false }), "&who=1"), /TESTONLY/);
  assert.doesNotMatch(await ask(server(), "&type=WOOD&feet=100"), /TESTONLY|company/);
});

test("a filled trap saves nothing; a person whose browser filled it gets through on the second press", async () => {
  const said = new Set();
  for (const lang of ["en", "es", "fr"]) {
    const s = server(), p = await page(s.handler, { lang, fields: { f_extra: "http://spam.test" } });
    await p.press();
    assert.equal(s.inserted.length, 0);
    assert.ok(p.$("err").textContent.length > 15);
    assert.equal(p.$("go").disabled, false);
    said.add(p.$("err").textContent);
    await p.press();
    assert.equal(s.inserted.length, 1);
    assert.equal(p.$("done").style.display, "block");
  }
  assert.equal(said.size, 3);
});

test("a form without the box, such as a company's own site, is taken as before", async () => {
  const s = server();
  const r = await s.handler(new Request(`https://fn.test/lead-intake?c=${TOKEN}`, { method: "POST", body: JSON.stringify({ name: "Pat TESTONLY", phone: "555-010-1234" }) }));
  assert.equal(r.status, 200);
  assert.equal(s.inserted.length, 1);
});

test("nobody sees, tabs into or hears the trap", () => {
  assert.match(LEAD, /<div class="extra" aria-hidden="true">/);
  assert.match(LEAD, /id="f_extra" tabindex="-1" autocomplete="off"/);
  assert.match(LEAD, /\.extra\{position:absolute;left:-9999px/);
});
