// guest-trial needs no login and wrote a row for every made-up device id, so a
// loop could fill the table for ever. New devices are now limited per
// connection (20 an hour) and over everybody (300 an hour, counted in the
// table). A refusal says nothing about `allowed`, which the phone reads as
// "could not ask" (GuestTrialApi.claim): the short offline demo, never "used".
//
// The real function runs on a fake database. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const TS = read("../supabase/functions/guest-trial/index.ts");
const LEAD = read("../supabase/functions/lead-intake/index.ts");

function server({ already = 0, countFails = false, insertFails = () => false } = {}) {
  const rows = new Map();
  const db = {
    from: () => {
      let hash = null, counting = false;
      const q = {
        select: (_c, o) => { counting = !!o?.count; return q; },
        eq: (_c, v) => { hash = v; return q; },
        gte: async () => {
          assert.ok(counting);
          return countFails ? { count: null, error: { message: "timeout" } } : { count: already + rows.size, error: null };
        },
        maybeSingle: async () => ({ data: rows.get(hash) ?? null, error: null }),
        update: () => ({ eq: async () => ({ error: null }) }),
        insert: async (row) => {
          if (insertFails()) return { error: { message: "down" } };
          if (rows.has(row.device_hash)) return { error: { code: "23505", message: "duplicate" } };
          rows.set(row.device_hash, row);
          return { error: null };
        },
      };
      return q;
    },
  };
  let handler;
  new Function("Deno", "createClient", "console", stripTypeScriptTypes(TS).replace(/^import .*$/gm, ""))(
    { env: { get: () => "x" }, serve: (h) => { handler = h; } }, () => db, { error() {} });
  const claim = async (n, ip) => {
    const r = await handler(new Request("https://fn.test/guest-trial", {
      method: "POST",
      headers: ip ? { "x-forwarded-for": `${ip}, 10.0.0.1` } : {},
      body: JSON.stringify({ device_id: n.toString(16).padStart(16, "0") }),
    }));
    return { status: r.status, body: await r.json() };
  };
  return { rows, claim };
}

const A = "203.0.113.9", B = "198.51.100.4";

test("the 21st new device in an hour from one connection writes nothing, and is not told its demo is used", async () => {
  const s = server();
  for (let i = 0; i < 20; i++) assert.equal((await s.claim(i, A)).body.reason, "granted", `device ${i}`);
  const r = await s.claim(20, A);
  assert.equal(r.status, 429);
  assert.equal(r.body.error_code, "busy");
  assert.ok(!("allowed" in r.body), "an `allowed` here would end the visitor's demo on the phone");
  assert.equal(s.rows.size, 20);
  assert.equal((await s.claim(21, B)).status, 200, "another connection is not affected");
});

test("fifty at once from one connection: twenty rows", async () => {
  const s = server();
  await Promise.all(Array.from({ length: 50 }, (_, i) => s.claim(i, A)));
  assert.equal(s.rows.size, 20);
});

test("a device already known is answered however busy it is", async () => {
  const s = server();
  for (let i = 0; i < 25; i++) await s.claim(i, A);
  const r = await s.claim(3, A);
  assert.equal(r.status, 200);
  assert.equal(r.body.reason, "running");
});

test("three hundred new devices in the hour over all connections is the end of it, also with no address", async () => {
  const s = server({ already: 299 });
  assert.equal((await s.claim(1)).status, 200);
  assert.equal((await s.claim(2)).status, 429);
  assert.equal((await s.claim(3, B)).status, 429);
  assert.equal(s.rows.size, 1);
});

test("a count that cannot be read refuses nobody", async () => {
  assert.equal((await server({ countFails: true }).claim(1, A)).body.reason, "granted");
});

test("a write that failed gives the place back", async () => {
  let down = true;
  const s = server({ insertFails: () => down });
  for (let i = 0; i < 25; i++) assert.equal((await s.claim(i, A)).status, 503);
  down = false;
  for (let i = 0; i < 20; i++) assert.equal((await s.claim(i, A)).status, 200, `device ${i}`);
});

test("control: an hour later the connection has its places again", async () => {
  const realNow = Date.now;
  try {
    let now = realNow();
    Date.now = () => now;
    const s = server();
    for (let i = 0; i < 21; i++) await s.claim(i, A);
    now += 3600_001;
    assert.equal((await s.claim(99, A)).status, 200);
  } finally {
    Date.now = realNow;
  }
});

test("the two copies of senderOf are one rule", () => {
  const body = (src) => {
    const at = src.indexOf("function senderOf(");
    assert.ok(at > 0);
    return src.slice(at, src.indexOf("\n}\n", at));
  };
  assert.equal(body(TS), body(LEAD));
});
