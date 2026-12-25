/**
 * a749 -- THE GET-A-QUOTE PAGE TAKES PHOTOS OF THE YARD (ideas file,
 * "suggested before": customer photos on get-a-quote).
 *
 *     node --test --import ./scripts/sandbox/register.mjs tests/a749-get-a-quote-takes-photos-of-the-yard.test.mjs
 *
 * Up to 3, made small and re-drawn as JPEG on her phone (which also leaves the
 * photo's location behind), stored by lead-intake in the job's own folder
 * (job-files/<company>/<job>/photo/<photo>.jpg) with a job_photos row as a
 * "Before" photo, so the office's job sheet and the phones show them as their
 * own. Anything that is not a JPEG of a sensible size is dropped; a photo that
 * could not be stored costs only itself, never the lead.
 *
 * lead-intake and lead.html's script run for real, against a fake database and
 * storage and a fake page (the harness of a701, with a canvas). No network.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const TS = read("supabase/functions/lead-intake/index.ts");
const LEAD = read("website/lead.html");
const TOKEN = "a7490000-0000-4000-8000-00000000000a";

const jpeg = (n = 400, head = [0xff, 0xd8, 0xff, 0xe0]) =>
  "data:image/jpeg;base64," + Buffer.from([...head, ...Array.from({ length: n }, (_, i) => i % 251)]).toString("base64");

function server({ uploadFails = () => false, insertFails = () => false, noStorage = false } = {}) {
  const inserted = { jobs: [], job_photos: [] }, uploads = [], removed = [];
  const storage = {
    from: (bucket) => ({
      upload: async (path, bytes, opts) => {
        if (uploadFails(uploads.length)) { uploads.push(null); return { error: { message: "storage down" } }; }
        uploads.push({ bucket, path, bytes, opts }); return { data: { path }, error: null };
      },
      remove: async (paths) => { removed.push(...paths); return { error: null }; },
    }),
  };
  const db = {
    rpc: async () => ({ data: true, error: null }),
    ...(noStorage ? {} : { storage }),
    from: (table) => {
      const q = {
        select: () => q, eq: () => q, gte: async () => ({ count: 0, error: null }),
        maybeSingle: async () => table === "companies"
          ? { data: { id: "c1", name: "TESTONLY Fence Co", suspended: false }, error: null }
          : { data: null, error: null },
        insert: async (row) => {
          if (table === "jobs" && insertFails()) return { error: { message: "statement timeout" } };
          inserted[table].push(...[row].flat()); return { error: null };
        },
      };
      return q;
    },
  };
  let handler;
  new Function("Deno", "createClient", "console", stripTypeScriptTypes(TS).replace(/^import .*$/gm, ""))(
    { env: { get: () => "x" }, serve: (h) => { handler = h; } }, () => db, { error() {} });
  return {
    inserted, uploads, removed,
    send: async (extra) => {
      const r = await handler(new Request(`https://fn.test/lead-intake?c=${TOKEN}`, {
        method: "POST", body: JSON.stringify({ name: "Pat TESTONLY", phone: "555-010-1234", ...extra }),
      }));
      return { status: r.status, body: await r.json() };
    },
  };
}

test("two photos go into the new job's own folder, with Before rows and a line in the notes", async () => {
  const s = server();
  const r = await s.send({ notes: "Back yard", photos: [jpeg(), jpeg(900)] });
  assert.deepEqual([r.status, r.body.ok, r.body.photos], [200, true, 2]);
  const job = s.inserted.jobs[0];
  assert.match(job.sync_id, /^[0-9a-f-]{36}$/);
  assert.equal(s.uploads.length, 2);
  for (const [i, u] of s.uploads.entries()) {
    assert.equal(u.bucket, "job-files");
    assert.match(u.path, new RegExp(`^c1/${job.sync_id}/photo/[0-9a-f-]{36}\\.jpg$`));
    assert.deepEqual(u.opts, { contentType: "image/jpeg", upsert: false });
    assert.deepEqual([u.bytes[0], u.bytes[1], u.bytes[2]], [0xff, 0xd8, 0xff]);
    assert.equal(u.bytes.length, [404, 904][i], "the bytes she sent, decoded");
  }
  assert.equal(job.notes, "From the website: Back yard\n2 photos of the yard came with the request (in the job's photos).");
  assert.deepEqual(s.inserted.job_photos.map((p) => [p.company_id, p.job_sync_id, p.kind, p.storage_path]),
    s.uploads.map((u) => ["c1", job.sync_id, "BEFORE", u.path]));
  for (const p of s.inserted.job_photos) {
    assert.equal(p.storage_path, `c1/${job.sync_id}/photo/${p.sync_id}.jpg`, "the row's id names the file");
    assert.ok(p.caption && !Number.isNaN(Date.parse(p.taken_at)));
  }
});

test("anything that is not a JPEG of a sensible size is dropped, and the lead still goes in", async () => {
  const s = server();
  const bad = [
    "data:image/png;base64," + Buffer.from([0x89, 0x50, 0x4e, 0x47, ...Array(300).fill(1)]).toString("base64"),
    jpeg(400, [0x3c, 0x73, 0x76, 0x67]),     // "<svg" labelled as a JPEG
    jpeg(20),                                // too small to be a photo
    jpeg(1_500_100),                         // over the size
    "data:image/jpeg;base64,!!!not base64!!!",
    "https://example.com/x.jpg", 42, null, { src: jpeg() }, ["x"],
  ];
  for (const b of bad) {
    const r = await s.send({ notes: "Hi", photos: [b] });
    assert.deepEqual([r.status, r.body.photos], [200, 0], String(b).slice(0, 40));
  }
  for (const photos of [jpeg(), "x", { 0: jpeg() }, null]) assert.equal((await s.send({ photos })).status, 200);
  assert.equal(s.uploads.length, 0);
  assert.equal(s.inserted.job_photos.length, 0);
  assert.ok(s.inserted.jobs.every((j) => !/photo/.test(j.notes)), "no photo line when none was stored");
});

test("at most three are taken, the first three", async () => {
  const s = server();
  const r = await s.send({ photos: [jpeg(300), jpeg(301), jpeg(302), jpeg(303), jpeg(304)] });
  assert.equal(r.body.photos, 3);
  assert.deepEqual(s.uploads.map((u) => u.bytes.length), [304, 305, 306]);
});

test("a photo that could not be stored costs only itself; the notes count what was stored", async () => {
  const s = server({ uploadFails: (n) => n === 0 });
  const r = await s.send({ photos: [jpeg(), jpeg()] });
  assert.deepEqual([r.status, r.body.photos], [200, 1]);
  assert.match(s.inserted.jobs[0].notes, /\n?1 photo of the yard came with the request/);
  assert.equal(s.inserted.job_photos.length, 1);

  const all = server({ uploadFails: () => true });
  const r2 = await all.send({ notes: "Gate", photos: [jpeg()] });
  assert.deepEqual([r2.status, r2.body.photos], [200, 0]);
  assert.equal(all.inserted.jobs[0].notes, "From the website: Gate");
  assert.equal(all.inserted.job_photos.length, 0);
});

test("a lead that could not be saved takes its photos back out of storage", async () => {
  const s = server({ insertFails: () => true });
  const r = await s.send({ photos: [jpeg(), jpeg()] });
  assert.deepEqual([r.status, r.body.code], [500, "not_saved"]);
  assert.deepEqual(s.removed.sort(), s.uploads.map((u) => u.path).sort());
  assert.equal(s.inserted.job_photos.length, 0);
});

test("with no photos the storage is never touched (as before)", async () => {
  const s = server({ noStorage: true });
  const r = await s.send({ notes: "Hi" });
  assert.deepEqual([r.status, r.body.photos], [200, 0]);
  assert.equal(s.inserted.job_photos.length, 0);
  assert.equal(s.inserted.jobs[0].notes, "From the website: Hi");
});

test("photos are taken only after the sender's and the company's limits (no upload for a refused request)", () => {
  const at = (s) => TS.indexOf(s);
  assert.ok(at("photosFrom(body.photos)") > at("sentWithinHour(sender, takenAt)"));
  assert.ok(at("photosFrom(body.photos)") > at(">= 20"));
  assert.ok(at("photosFrom(body.photos)") < at('from("jobs").insert'));
});

// ================================================================ the page ====

// `replies`, when given, answers the posts in turn: [status, body or null for
// a body that is not JSON], or "throw" for a fetch that fails with no answer
// (what the browser shows for a reply without CORS headers, or no network);
// after the list, `answer`.
function page({ lang = "en", answer = { ok: true }, tooBig = false, replies = [], onLine } = {}) {
  const els = {}, posts = [], canvases = [], open = { now: 0, most: 0 };
  const el = (tag) => {
    const e = {
      value: "", textContent: "", hidden: true, disabled: false, style: {}, kids: [], on: {}, files: undefined,
      classList: { add() {}, remove() {} }, appendChild(k) { this.kids.push(k); },
      addEventListener(t, f) { this.on[t] = f; },
    };
    if (tag === "canvas") {
      e.getContext = () => ({ fillRect() {}, drawImage() {}, set fillStyle(v) {} });
      // Over the page's limit at every quality when tooBig.
      e.toDataURL = (type, q) => `data:${type};base64,` + "A".repeat(tooBig ? 2_000_000 : q > 0.8 ? 4000 : 100);
      canvases.push(e);
    }
    return e;
  };
  const $ = (id) => (els[id] ??= el());
  const scripts = [...LEAD.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join("\n");
  const fetchFake = async (url, init) => {
    if (init) {
      posts.push(JSON.parse(init.body));
      const next = replies[posts.length - 1];
      if (!next) return { ok: true, status: 200, json: async () => answer };
      if (next === "throw") throw new TypeError("Failed to fetch");
      const [status, body] = next;
      return { ok: status < 300, status, json: async () => { if (body === null) throw new SyntaxError("html"); return body; } };
    }
    return { ok: true, status: 200, json: async () => ({ types: [], estimate: null }) };
  };
  // A file "bad" cannot be read; any other is a 4000 x 3000 photo.
  class Image {
    set src(u) {
      open.most = Math.max(open.most, ++open.now);
      setTimeout(() => {
        if (u === "blob:bad") return this.onerror();
        this.naturalWidth = 4000; this.naturalHeight = 3000; this.onload();
      }, 1);
    }
  }
  // A photo counts as open from its loading until the page lets its file go.
  const URL_ = { createObjectURL: (f) => "blob:" + f.name, revokeObjectURL() { open.now--; } };
  new Function("window", "document", "location", "navigator", "fetch", "setTimeout", "clearTimeout", "Image", "URL", scripts)(
    { FENCEFLOW_CONFIG: { SUPABASE_URL: "https://fn.test" } },
    { getElementById: $, createElement: el, addEventListener() {}, documentElement: {}, querySelectorAll: () => [] },
    { search: `?c=${TOKEN}&lang=${lang}` }, { language: "en", onLine }, fetchFake, () => 0, () => {}, Image, URL_);
  return {
    $, posts, canvases, open,
    pick: (names) => { $("f_photos").files = names.map((name) => ({ name })); $("f_photos").on.change(); },
    submit: async () => { await $("form").on.submit({ preventDefault() {} }); },
  };
}
const fill = (p) => { p.$("f_name").value = "Pat TESTONLY"; p.$("f_phone").value = "555-010-1234"; };

test("the page sends the photos she picked, made small, and says what is ready", async () => {
  const p = page();
  fill(p);
  p.pick(["a.jpg", "bad", "c.heic", "d.jpg"]);
  await p.submit();
  assert.equal(p.posts[0].photos.length, 2, "the first three, less the one it could not read");
  for (const d of p.posts[0].photos) assert.match(d, /^data:image\/jpeg;base64,/);
  assert.deepEqual(p.canvases.map((c) => [c.width, c.height]), [[1600, 1200], [1600, 1200]], "long side 1600");
  assert.equal(p.$("photosMsg").textContent,
    "Photos ready to send: 2. Only the first 3 are sent. Could not read 1 of them; those are not sent.");
});

test("a photo too big at every quality is left out; none picked sends an empty list", async () => {
  const p = page({ tooBig: true });
  fill(p);
  p.pick(["a.jpg", "b.jpg"]);
  await p.submit();
  assert.deepEqual(p.posts[0].photos, []);
  assert.equal(p.$("photosMsg").textContent, "Photos ready to send: 0. Could not read 2 of them; those are not sent.");

  const q = page();
  fill(q);
  await q.submit();
  assert.deepEqual(q.posts[0].photos, []);
});

test("the thank-you says so when the photos did not all arrive; an older function's answer says nothing", async () => {
  for (const [answer, says] of [[{ ok: true, photos: 1 }, true], [{ ok: true, photos: 2 }, false], [{ ok: true }, false]]) {
    const p = page({ answer });
    fill(p);
    p.pick(["a.jpg", "b.jpg"]);
    await p.submit();
    assert.equal(p.$("done").textContent.includes("could not be attached"), says, JSON.stringify(answer));
  }
});

test("the photos are opened one at a time, not all at once (a small phone's tab)", async () => {
  const p = page();
  fill(p);
  p.pick(["a.jpg", "bad", "c.jpg"]);
  await p.submit();
  assert.equal(p.open.most, 1);
  assert.equal(p.posts[0].photos.length, 2, "the order and the count are as before");
});

test("a body the platform refused (no code of ours) is sent once more without the photos, and she is told", async () => {
  for (const first of [[413, null], [546, { message: "WORKER_LIMIT" }], [500, null]]) {
    const p = page({ replies: [first], answer: { ok: true, company: "TESTONLY Fence Co", photos: 0 } });
    fill(p);
    p.pick(["a.jpg", "b.jpg"]);
    await p.submit();
    assert.deepEqual(p.posts.map((x) => x.photos.length), [2, 0], String(first[0]));
    assert.equal(p.posts[1].name, "Pat TESTONLY", "the same request otherwise");
    assert.equal(p.$("done").style.display, "block");
    assert.ok(p.$("done").textContent.includes("could not be attached"));
  }
  // Told even by a function too old to count them.
  const old = page({ replies: [[413, null]], answer: { ok: true } });
  fill(old);
  old.pick(["a.jpg"]);
  await old.submit();
  assert.ok(old.$("done").textContent.includes("could not be attached"));
});

test("a worker that died with the photos (the browser sees no answer, no CORS) is sent once more without them", async () => {
  for (const onLine of [true, undefined]) {
    const p = page({ replies: ["throw"], answer: { ok: true, company: "TESTONLY Fence Co", photos: 0 }, onLine });
    fill(p);
    p.pick(["a.jpg", "b.jpg"]);
    await p.submit();
    assert.deepEqual(p.posts.map((x) => x.photos.length), [2, 0], String(onLine));
    assert.equal(p.$("done").style.display, "block");
    assert.ok(p.$("done").textContent.includes("could not be attached"));
  }
  // The second try failing too, offline, or with no photos to leave out: one
  // error, the button back, nothing sent twice that need not be.
  const both = page({ replies: ["throw", "throw"] });
  fill(both);
  both.pick(["a.jpg"]);
  await both.submit();
  assert.equal(both.posts.length, 2);
  assert.notEqual(both.$("done").style.display, "block");
  assert.equal(both.$("go").disabled, false);
  for (const [files, onLine] of [[["a.jpg"], false], [[], true]]) {
    const p = page({ replies: ["throw"], onLine });
    fill(p);
    if (files.length) p.pick(files);
    await p.submit();
    assert.equal(p.posts.length, 1, `${files.length} photos, online ${onLine}`);
    assert.notEqual(p.$("done").style.display, "block");
    assert.equal(p.$("go").disabled, false, "she can press again");
    assert.ok(p.$("err").textContent, "and is told why");
  }
});

test("lead-intake's own refusals, a gateway timeout and a request with no photos are never sent twice", async () => {
  const cases = [
    [[429, { code: "busy", error: "Try again in a little while." }], ["a.jpg"]],
    [[500, { code: "not_saved", error: "Could not save the request just now." }], ["a.jpg"]],
    [[400, { code: "again", error: "Please press the button once more." }], ["a.jpg"]],
    [[504, null], ["a.jpg"]],     // may come after the request was saved
    [[413, null], []],
  ];
  for (const [first, files] of cases) {
    const p = page({ replies: [first] });
    fill(p);
    if (files.length) p.pick(files);
    await p.submit();
    assert.equal(p.posts.length, 1, String(first[0]) + " " + (first[1] && first[1].code));
    assert.notEqual(p.$("done").style.display, "block");
    assert.equal(p.$("go").disabled, false, "she can press again");
  }
});

test("what the page sends, the server stores", async () => {
  const p = page();
  fill(p);
  p.pick(["a.jpg"]);
  await p.submit();
  // The fake canvas draws "AAAA", which is no JPEG: the server drops it, the lead goes in.
  const s = server();
  const r = await s.send(p.posts[0]);
  assert.deepEqual([r.status, r.body.photos], [200, 0]);
  const real = { ...p.posts[0], photos: [jpeg()] };
  assert.equal((await s.send(real)).body.photos, 1);
});

test("every new word is there in en, es and fr, and the field has a label", () => {
  const cut = (a, b) => LEAD.slice(LEAD.indexOf(a), LEAD.indexOf(b, LEAD.indexOf(a)));
  const L = new Function(`${cut("const L = {", "let LANG")}; return L;`)();
  const keys = ["photos", "photosHint", "photosReady", "photosTooMany", "photosUnread", "photosNotSaved"];
  for (const lang of ["en", "es", "fr"]) for (const k of keys) assert.ok(L[lang][k], `${lang}.${k}`);
  for (const k of keys) assert.notEqual(L.es[k], L.en[k], `es.${k} is translated`);
  for (const k of keys) assert.notEqual(L.fr[k], L.en[k], `fr.${k} is translated`);
  for (const lang of ["en", "es", "fr"]) for (const k of ["photosReady", "photosUnread"]) {
    assert.equal(L[lang][k].split("%s").length, 2, `${lang}.${k} has one number`);
  }
  assert.match(LEAD, /<label for="f_photos" data-t="photos">/);
  assert.match(LEAD, /<input id="f_photos" type="file" accept="image\/\*" multiple>/);
  assert.match(LEAD, /id="photosMsg" role="status" aria-live="polite"/);
});
