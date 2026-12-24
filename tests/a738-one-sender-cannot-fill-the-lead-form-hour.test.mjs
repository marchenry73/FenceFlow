// One sender cannot keep a company's get-a-quote form on "busy".
//
// lead-intake's only flood check was 20 website leads an hour per company.
// A script holding the form's link filled those 20 every hour, so real
// homeowners read "Too many requests just now" and the pipeline took up to
// 480 junk leads a day. Now one sender (the caller's address, as the platform
// passes it) gets 3 saved requests an hour per company, ahead of that cap.
//
// Best effort, written down: the count lives in the function's memory, so a
// second copy of the function counts afresh, and a request whose address is
// not passed is not counted by sender at all (never "everybody is one sender").
//
// The real function runs on a fake database. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const TS = readFileSync(new URL("../supabase/functions/lead-intake/index.ts", import.meta.url), "utf8");
const TOKEN = "b7380000-0000-4000-8000-00000000000b";

function server({ companyCount = () => 0, insertFails = () => false } = {}) {
  const inserted = [];
  const db = {
    rpc: async () => ({ data: true, error: null }),
    from: () => {
      const q = {
        select: () => q, eq: () => q,
        gte: async () => ({ count: companyCount(inserted), error: null }),
        maybeSingle: async () => ({ data: { id: "c1", name: "TESTONLY Fence Co" }, error: null }),
        insert: async (row) => {
          await new Promise((r) => setTimeout(r, 5));
          if (insertFails()) return { error: { message: "statement timeout" } };
          inserted.push(row); return { error: null };
        },
      };
      return q;
    },
  };
  let handler;
  new Function("Deno", "createClient", "console", stripTypeScriptTypes(TS).replace(/^import .*$/gm, ""))(
    { env: { get: () => "x" }, serve: (h) => { handler = h; } }, () => db, { error() {} });
  const send = async (headers = {}, extra = {}) => {
    const r = await handler(new Request(`https://fn.test/lead-intake?c=${TOKEN}`, {
      method: "POST", headers, body: JSON.stringify({ name: "Pat TESTONLY", phone: "555-010-1234", ...extra }),
    }));
    return { status: r.status, code: (await r.json()).code };
  };
  return { inserted, send };
}
const from = (ip) => ({ "x-forwarded-for": `${ip}, 10.0.0.1` });

test("the fourth request in an hour from one address is 'busy' and nothing is saved", async () => {
  const s = server();
  for (let i = 0; i < 3; i++) assert.equal((await s.send(from("203.0.113.9"))).status, 200, `request ${i + 1}`);
  const r = await s.send(from("203.0.113.9"));
  assert.deepEqual([r.status, r.code], [429, "busy"]);
  assert.equal(s.inserted.length, 3);
});

test("ten requests sent at once from one address: three are saved", async () => {
  const s = server();
  const rs = await Promise.all(Array.from({ length: 10 }, () => s.send(from("203.0.113.9"))));
  assert.equal(rs.filter((r) => r.status === 200).length, 3);
  assert.equal(rs.filter((r) => r.code === "busy").length, 7);
  assert.equal(s.inserted.length, 3);
});

test("a save that failed, or the company's own cap, does not use up her three", async () => {
  let fail = true;
  const s = server({ insertFails: () => fail });
  for (let i = 0; i < 3; i++) assert.equal((await s.send(from("203.0.113.9"))).code, "not_saved");
  fail = false;
  for (let i = 0; i < 3; i++) assert.equal((await s.send(from("203.0.113.9"))).status, 200, `request ${i + 1}`);

  let full = true;
  const c = server({ companyCount: () => (full ? 20 : 0) });
  for (let i = 0; i < 3; i++) assert.equal((await c.send(from("203.0.113.9"))).code, "busy");
  full = false;
  assert.equal((await c.send(from("203.0.113.9"))).status, 200, "the company's busy hour took none of her three");
});

test("a real homeowner from another address still gets through", async () => {
  const s = server();
  for (let i = 0; i < 6; i++) await s.send(from("203.0.113.9"));
  const r = await s.send(from("198.51.100.4"));
  assert.equal(r.status, 200);
  assert.equal(s.inserted.length, 4, "3 from the script, 1 from her");
});

test("the platform's own address header wins over a forwarded one the caller typed", async () => {
  const s = server();
  for (let i = 0; i < 3; i++) await s.send({ "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": `192.0.2.${i}` });
  const r = await s.send({ "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "192.0.2.77" });
  assert.equal(r.status, 429);
});

test("a refused request (no name, the hidden box) does not use up her three", async () => {
  const s = server();
  await s.send(from("203.0.113.9"), { name: "P" });
  await s.send(from("203.0.113.9"), { extra: "bot" });
  await s.send(from("203.0.113.9"), { phone: "", email: "" });
  for (let i = 0; i < 3; i++) assert.equal((await s.send(from("203.0.113.9"))).status, 200, `request ${i + 1}`);
});

test("one address counts per company: the same sender on another company's form is counted afresh", () => {
  // The key carries the company id; checked by reading, as the fake database answers one company.
  const fn = TS.slice(TS.indexOf("function senderKey"), TS.indexOf("\n}\n", TS.indexOf("function senderKey")));
  assert.match(fn, /companyId/);
});

test("review 24 Dec: one IPv6 line is one sender, whichever of its addresses each request comes from", async () => {
  // A home or phone line is given a whole /64; a script rotating inside it had a new key every time.
  const s = server();
  const codes = [];
  for (const tail of ["::1", ":0:0:0:2", ":aaaa:bbbb:cccc:dddd", ":1:2:3:4", ":ffff:ffff:ffff:ffff"]) {
    codes.push((await s.send(from("2001:db8:12:3400" + tail))).status);
  }
  assert.deepEqual(codes, [200, 200, 200, 429, 429]);
  assert.equal(s.inserted.length, 3);
  // The same line written another way, and with a port, is still that line.
  assert.equal((await s.send(from("[2001:0DB8:0012:3400::9]:4711"))).status, 429);
  // The neighbour's line (another /64) and a short-form address get through.
  assert.equal((await s.send(from("2001:db8:12:3401::1"))).status, 200);
  assert.equal((await s.send(from("2001:db8::7"))).status, 200);
  assert.equal(s.inserted.length, 5);
});

test("review 24 Dec: IPv4 written inside IPv6, or with a port, is that IPv4 sender and not 'everybody'", async () => {
  const s = server();
  for (const ip of ["203.0.113.9", "::ffff:203.0.113.9", "203.0.113.9:4711"]) assert.equal((await s.send(from(ip))).status, 200, ip);
  assert.equal((await s.send(from("::ffff:203.0.113.9"))).status, 429);
  assert.equal((await s.send(from("::ffff:198.51.100.4"))).status, 200, "another IPv4 inside IPv6 is another sender");
});

test("review 24 Dec: a request that throws after its slot was taken gives the slot back", async () => {
  let down = true;
  const s = server({ insertFails: () => { if (down) throw new Error("fetch failed"); return false; } });
  for (let i = 0; i < 3; i++) {
    const r = await s.send(from("203.0.113.9"));
    assert.deepEqual([r.status, r.code], [500, "not_saved"]);
  }
  down = false;
  for (let i = 0; i < 3; i++) assert.equal((await s.send(from("203.0.113.9"))).status, 200, `request ${i + 1}`);
});

test("no address passed: not counted by sender, the company's cap still stands", async () => {
  const s = server({ companyCount: (rows) => rows.length });
  for (let i = 0; i < 20; i++) assert.equal((await s.send()).status, 200, `request ${i + 1}`);
  assert.equal((await s.send()).code, "busy", "the 20-an-hour company cap");
});

test("control: an hour later the same address is taken again", async () => {
  const realNow = Date.now;
  try {
    let now = realNow();
    Date.now = () => now;
    const s = server();
    for (let i = 0; i < 3; i++) await s.send(from("203.0.113.9"));
    assert.equal((await s.send(from("203.0.113.9"))).status, 429);
    now += 3600_000 + 1;
    assert.equal((await s.send(from("203.0.113.9"))).status, 200);
  } finally {
    Date.now = realNow;
  }
});
