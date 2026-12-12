// One failed database read must not tell a homeowner that the company "is not
// taking requests, contact them directly". She leaves, and the lead is lost.
//
// THE DEFECT. lead-intake dropped the error of its company read, so a timeout
// looked like an unknown link; and a standing that could not be checked was
// answered with the same words as a company that has lapsed. Both now say to
// try again. Nothing is written either way.
//
// The real function runs on a fake database, the page's own words are read
// from lead.html. No network.
//
// (The space in this file's name is a slip; nothing depends on it.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const TOKEN = "b5340000-0000-4000-8000-00000000000b";
const DOWN = { code: "57014", message: "statement timeout" };

async function post({ company = { id: "c1", name: "TESTONLY Fence Co" }, companyError = null, allowed = true, allowedError = null, count = 0, countError = null } = {}) {
  const saved = [], said = [];
  const db = {
    rpc: async () => ({ data: allowed, error: allowedError }),
    from: () => {
      const q = { select: () => q, eq: () => q, gte: async () => ({ count, error: countError }),
        maybeSingle: async () => ({ data: companyError ? null : company, error: companyError }),
        insert: async (row) => { saved.push(row); return { error: null }; } };
      return q;
    },
  };
  let handler;
  new Function("Deno", "createClient", "console", stripTypeScriptTypes(read("supabase/functions/lead-intake/index.ts")).replace(/^import .*$/gm, ""))(
    { env: { get: () => "x" }, serve: (h) => { handler = h; } }, () => db, { error: (...a) => said.push(a.join(" ")) });
  const r = await handler(new Request(`https://fn.test/?c=${TOKEN}`, { method: "POST", body: JSON.stringify({ name: "Pat TESTONLY", phone: "555-010-1234" }) }));
  return { status: r.status, code: (await r.json()).code, saved: saved.length, said: said.join("\n") };
}

test("a company that could not be read: try again, not 'not taking requests'", async () => {
  const r = await post({ companyError: DOWN });
  assert.deepEqual([r.status, r.code, r.saved], [503, "not_saved", 0]);
  assert.match(r.said, /statement timeout/);
});

test("a standing that could not be checked: the same", async () => {
  const r = await post({ allowed: null, allowedError: DOWN });
  assert.deepEqual([r.status, r.code, r.saved], [503, "not_saved", 0]);
});

test("a link that matches nobody, or is no id at all, and a lapsed company are still turned away", async () => {
  for (const world of [{ company: null }, { companyError: { code: "22P02", message: "invalid input syntax for type uuid" } }, { allowed: false }, { allowed: null }]) {
    const r = await post(world);
    assert.deepEqual([r.status, r.code, r.saved], [404, "closed", 0], JSON.stringify(world));
  }
});

test("a flood count that failed keeps the lead, and is written down", async () => {
  const r = await post({ count: null, countError: DOWN });
  assert.deepEqual([r.status, r.saved], [200, 1]);
  assert.match(r.said, /flood.*statement timeout/);
});

test("the page has words for that code in all three languages, and they say to try again", () => {
  const words = [...read("website/lead.html").matchAll(/no_not_saved: '([^']+)'/g)].map((m) => m[1]);
  assert.equal(words.length, 3);
  assert.match(words[0], /try again/i);
  assert.match(words[1], /Inténtelo de nuevo/);
  assert.match(words[2], /Réessayez/);
});
