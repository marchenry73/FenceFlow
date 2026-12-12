/**
 * a511 -- THE GET-A-QUOTE FORM SAYS WHAT IS WRONG IN THE READER'S LANGUAGE.
 *
 *     node --test --import ./scripts/sandbox/register.mjs tests/a511-the-lead-form-refuses-in-her-language.test.mjs
 *
 * lead.html printed lead-intake's refusals as they came, so a Spanish or French
 * homeowner who left out the phone number was told so in English. Each refusal
 * now carries a `code` beside the same English `error`, and the page prints its
 * own sentence for a code it knows.
 *
 * The real function produces each refusal and the real page script prints it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const TS = read("supabase/functions/lead-intake/index.ts");
const LEAD = read("website/lead.html");
const TOKEN = "b5110000-0000-4000-8000-00000000000b";
const GOOD = { f_name: "Pat TESTONLY", f_phone: "555-010-1234", f_email: "", f_addr: "", f_notes: "" };

function server({ company = true, allowed = true, allowedError = null, recent = 0, insertError = null } = {}) {
  const db = {
    rpc: async () => ({ data: allowed, error: allowedError }),
    from: (table) => {
      const q = {
        select: () => q, eq: () => q, gte: async () => ({ count: recent, error: null }),
        maybeSingle: async () => ({ data: table === "companies" && company ? { id: "c1", name: "TESTONLY Fence Co" } : null, error: null }),
        insert: async () => ({ error: insertError }),
      };
      return q;
    },
  };
  let handler;
  new Function("Deno", "createClient", "console", stripTypeScriptTypes(TS).replace(/^import .*$/gm, ""))(
    { env: { get: () => "x" }, serve: (h) => { handler = h; } }, () => db, { error() {} });
  return handler;
}

/** Presses Send on the real page. Returns what it printed, and the answer it got. */
async function press(lang, answer, fields = {}) {
  const els = {};
  const $ = (id) => (els[id] ??= {
    value: { ...GOOD, ...fields }[id] ?? "", textContent: "", hidden: true, disabled: false, style: {}, on: {},
    classList: { add() {}, remove() {} }, appendChild() {}, addEventListener(t, f) { this.on[t] = f; },
  });
  let reply = null;
  const fetchFake = async (url, init) => {
    const r = await answer(new Request(url, init));
    if (init) reply = { status: r.status, ...await r.clone().json() };
    return r;
  };
  const scripts = [...LEAD.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join("\n");
  new Function("window", "document", "location", "navigator", "fetch", scripts)(
    { FENCEFLOW_CONFIG: { SUPABASE_URL: "https://fn.test" } },
    { getElementById: $, createElement: () => ({}), addEventListener() {}, documentElement: {}, querySelectorAll: () => [] },
    { search: `?c=${TOKEN}&lang=${lang}` }, { language: "en" }, fetchFake);
  await $("form").on.submit({ preventDefault() {} });
  return { said: $("err").textContent, reply, again: !$("go").disabled };
}

const CASES = {
  "a name is missing": [{}, { f_name: "P" }, 400],
  "two email addresses": [{}, { f_email: "a@example.com, b@example.com" }, 400],
  "no way to reach her": [{}, { f_phone: "" }, 400],
  "the company is unknown": [{ company: false }, {}, 404],
  "the company has lapsed": [{ allowed: false }, {}, 404],
  "the standing could not be checked": [{ allowed: null, allowedError: { message: "down" } }, {}, 503],
  "too many requests": [{ recent: 20 }, {}, 429],
  "the save failed": [{ insertError: { message: "down" } }, {}, 500],
};

for (const [why, [world, fields, status]] of Object.entries(CASES)) {
  test(`refused because ${why}: said in her language, and she can try again`, async () => {
    const said = {};
    for (const lang of ["en", "es", "fr"]) {
      const r = await press(lang, server(world), fields);
      assert.equal(r.reply.status, status);
      assert.ok(r.reply.error && r.reply.code, "the English sentence stays for an older page, with a code beside it");
      assert.ok(r.said.length > 15 && !/%s|undefined/.test(r.said), r.said);
      assert.ok(r.again, "the button came back");
      said[lang] = r.said;
      if (lang !== "en") assert.notEqual(r.said, r.reply.error, `${lang} was told in English`);
    }
    assert.equal(new Set(Object.values(said)).size, 3, JSON.stringify(said));
  });
}

test("an answer with no code, or one this page does not know, is still printed", async () => {
  const say = (body) => async () => new Response(JSON.stringify(body), { status: 400 });
  assert.equal((await press("es", say({ error: "From an older function." }))).said, "From an older function.");
  assert.equal((await press("es", say({ error: "Something new.", code: "brand_new" }))).said, "Something new.");
  assert.match((await press("es", say({}))).said, /No se pudo enviar/);
});

test("control: a good request goes through and nothing is printed", async () => {
  const r = await press("fr", server());
  assert.equal(r.reply.ok, true);
  assert.equal(r.said, "");
});
