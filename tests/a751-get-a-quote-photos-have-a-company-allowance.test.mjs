/**
 * a751 -- GET-A-QUOTE PHOTOS HAVE A PER-COMPANY ALLOWANCE (ideas 2026-12-24:
 * the owner's storage bill).
 *
 *     node --test --import ./scripts/sandbox/register.mjs tests/a751-get-a-quote-photos-have-a-company-allowance.test.mjs
 *
 * The sender and company limits allow 20 leads an hour, so a script holding the
 * form's link could store about 2 GB of photos a day in one company's folder.
 * lead-intake now keeps at most 30 of the customers' photos a day and 150 in 30
 * days per company, counted from the job_photos rows it wrote itself. Over the
 * allowance (or when it cannot be counted) the lead still goes in, the photos
 * that were not kept are named in the notes, and the page's thank-you already
 * says they could not be attached (a749).
 *
 * lead-intake runs for real against a fake database and storage. No network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const TS = readFileSync(new URL("../supabase/functions/lead-intake/index.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const TOKEN = "a7510000-0000-4000-8000-00000000000a";
const DAY = 86_400_000;

const jpeg = (n = 400) =>
  "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array.from({ length: n }, (_, i) => i % 251)]).toString("base64");

// `stored(days)`: how many customer photos the company already has in the last
// `days` days; a number, or { error } for a failed count.
function server({ stored = () => 0 } = {}) {
  const inserted = { jobs: [], job_photos: [] }, uploads = [], counts = [];
  const storage = {
    from: (bucket) => ({
      upload: async (path) => { uploads.push({ bucket, path }); return { data: { path }, error: null }; },
      remove: async () => ({ error: null }),
    }),
  };
  const db = {
    rpc: async () => ({ data: true, error: null }),
    storage,
    from: (table) => {
      const eqs = {};
      const q = {
        select: () => q,
        eq: (k, v) => { eqs[k] = v; return q; },
        gte: async (k, v) => {
          if (table !== "job_photos") return { count: 0, error: null };
          const days = Math.round((Date.now() - Date.parse(v)) / DAY);
          counts.push({ ...eqs, [k]: days });
          const n = stored(days);
          return typeof n === "number" ? { count: n, error: null } : { count: null, error: n.error };
        },
        maybeSingle: async () => table === "companies"
          ? { data: { id: "c1", name: "TESTONLY Fence Co", suspended: false }, error: null }
          : { data: null, error: null },
        insert: async (row) => { inserted[table].push(...[row].flat()); return { error: null }; },
      };
      return q;
    },
  };
  let handler;
  new Function("Deno", "createClient", "console", stripTypeScriptTypes(TS).replace(/^import .*$/gm, ""))(
    { env: { get: () => "x" }, serve: (h) => { handler = h; } }, () => db, { error() {} });
  return {
    inserted, uploads, counts,
    send: async (extra) => {
      const r = await handler(new Request(`https://fn.test/lead-intake?c=${TOKEN}`, {
        method: "POST", body: JSON.stringify({ name: "Pat TESTONLY", phone: "555-010-1234", ...extra }),
      }));
      return { status: r.status, body: await r.json() };
    },
  };
}

test("under the allowance every photo is kept, and the count is of this company's customer photos", async () => {
  const s = server({ stored: (d) => (d === 1 ? 10 : 40) });
  const r = await s.send({ notes: "Back yard", photos: [jpeg(), jpeg(), jpeg()] });
  assert.deepEqual([r.status, r.body.photos], [200, 3]);
  assert.equal(s.inserted.jobs[0].notes,
    "From the website: Back yard\n3 photos of the yard came with the request (in the job's photos).");
  assert.deepEqual(s.counts.map((c) => [c.company_id, c.caption, c.taken_at]), [
    ["c1", "Sent by the customer with the request", 1],
    ["c1", "Sent by the customer with the request", 30],
  ]);
  assert.equal(s.inserted.job_photos[0].caption, "Sent by the customer with the request", "the rows it counts are the rows it writes");
});

test("near the day's 30 only what fits is kept; the lead goes in and the notes name the rest", async () => {
  const s = server({ stored: (d) => (d === 1 ? 29 : 29) });
  const r = await s.send({ photos: [jpeg(), jpeg(), jpeg()] });
  assert.deepEqual([r.status, r.body.ok, r.body.photos], [200, true, 1]);
  assert.equal(s.uploads.length, 1);
  assert.equal(s.inserted.job_photos.length, 1);
  assert.equal(s.inserted.jobs[0].notes,
    "From the website: 1 photo of the yard came with the request (in the job's photos).\n" +
    "2 more photos came with the request but could not be kept (over the website's photo allowance, or it could not be checked); ask the customer to send them.");
});

test("the 30 days' 150 holds even on a quiet day", async () => {
  const s = server({ stored: (d) => (d === 1 ? 0 : 149) });
  assert.equal((await s.send({ photos: [jpeg(), jpeg()] })).body.photos, 1);
  const full = server({ stored: (d) => (d === 1 ? 0 : 150) });
  const r = await full.send({ photos: [jpeg()] });
  assert.deepEqual([r.status, r.body.photos], [200, 0]);
  assert.equal(full.uploads.length, 0);
  assert.equal(full.inserted.jobs[0].notes,
    "From the website: 1 more photo came with the request but could not be kept (over the website's photo allowance, or it could not be checked); ask the customer to send them.");
});

test("a count over the allowance, or one that failed, stores none and still saves the lead", async () => {
  for (const stored of [() => 31, () => ({ error: { message: "statement timeout" } }), (d) => (d === 30 ? { error: { message: "x" } } : 0)]) {
    const s = server({ stored });
    const r = await s.send({ photos: [jpeg(), jpeg()] });
    assert.deepEqual([r.status, r.body.ok, r.body.photos], [200, true, 0]);
    assert.equal(s.uploads.length, 0);
    assert.equal(s.inserted.job_photos.length, 0);
    assert.match(s.inserted.jobs[0].notes, /^From the website: 2 more photos came with the request but could not be kept/);
  }
});

test("a request with no photos (or none that are JPEGs) never counts and gets no line", async () => {
  const s = server({ stored: () => 1000 });
  for (const photos of [undefined, [], ["data:image/png;base64,AAAA"]]) {
    const r = await s.send({ notes: "Hi", photos });
    assert.deepEqual([r.status, r.body.photos], [200, 0]);
  }
  assert.equal(s.counts.length, 0);
  assert.ok(s.inserted.jobs.every((j) => j.notes === "From the website: Hi"));
});

test("the allowance is checked before anything is uploaded", () => {
  const at = (x) => TS.indexOf(x);
  assert.ok(at("await photoRoom(") > 0 && at("await photoRoom(") < at("await storePhotos("));
  assert.match(TS, /storePhotos\(admin, co\.id, jobSyncId, wanted\.slice\(0, room\)\)/);
});
