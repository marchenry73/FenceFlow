// The office can add photos and documents to a job, and take one off again.
//
// What can go wrong: a photo that only the office sees (a file without its
// row), the same photo twice after a lost answer, a file put on the job that
// happens to be open when it arrives, a failure nobody is told about, and an
// empty panel that really means "could not look". The page's own code runs
// here on a fake file store and a fake table. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { asItems, sendItem, documentName } from "../website/js/lib/job-files.mjs";
import { MAIL_LIMITS } from "../website/js/lib/mail-render.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const TL = { en, es, fr };
const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const a = html.indexOf("\nlet jobPhotos = null;"), b = html.indexOf("/* ===================== Measuring a fence off a satellite photo", a);
assert.ok(a > 0 && b > a);
const STRIP = html.slice(a, b);

const photo = (name = "yard.jpg", at = Date.UTC(2026, 10, 2)) => new File(["picture"], name, { type: "image/jpeg", lastModified: at });
const pdf = (name = "Permiso nº 7.pdf") => new File(["%PDF"], name, { type: "application/pdf" });
const draw = async (f) => /^image\/jpeg/.test(f.type) ? { blob: f, name: f.name, type: "image/jpeg", w: 10, h: 10 } : { blob: f, name: f.name, type: f.type };

/** A file store and a table. `fail` may answer for a step: 'upload' | 'row' | 'list'. */
function cloud({ files = {}, rows = [], fail = () => null } = {}) {
  const stored = new Map(Object.entries(files)), log = [];
  const table = () => {
    const where = {}; let patch = null;
    const hit = () => rows.filter((r) => Object.entries(where).every(([k, v]) => r[k] === v));
    const q = {
      select: () => q, order: () => q, update: (p) => { patch = p; return q; }, eq: (k, v) => { where[k] = v; return q; },
      limit: async () => ({ data: hit().map((r) => ({ ...r })), error: null }),
      upsert: async (row, opts) => {
        const bad = fail("row", row); if (bad) return bad;
        assert.deepEqual(opts, { onConflict: "company_id,sync_id", ignoreDuplicates: true });
        log.push("row"); if (!rows.some((r) => r.sync_id === row.sync_id)) rows.push({ ...row });
        return { error: null };
      },
      then: (ok, no) => { const found = hit(); found.forEach((r) => Object.assign(r, patch)); return Promise.resolve({ data: found.map((r) => ({ sync_id: r.sync_id })), error: null }).then(ok, no); },
    };
    return q;
  };
  return { rows, stored, log, db: { from: table, storage: { from: (bucket) => { assert.equal(bucket, "job-files"); return {
    upload: async (path, blob, opts) => {
      const bad = fail("upload", path, stored); if (bad) return bad;
      assert.equal(opts.upsert, false);
      if (stored.has(path)) return { error: { statusCode: "409", message: "The resource already exists" } };
      log.push("file"); stored.set(path, opts.contentType); return { error: null };
    },
    list: async (p) => fail("list", p) || { data: [...stored.keys()].filter((k) => k.startsWith(p + "/")).map((k) => ({ name: k.split("/").pop(), created_at: "" })), error: null },
    createSignedUrls: async (ps) => ({ data: ps.map((p) => ({ signedUrl: "https://files.test/" + p })), error: null }),
    remove: async ([p]) => { const bad = fail("remove", p); if (bad) return bad; const had = stored.delete(p); return { data: had ? [{ name: p }] : [], error: null }; },
  }; } } } };
}
const at = { companyId: "C", sid: "A" };

test("a photo is a file and then a row the phones can find; a document is a file alone", async () => {
  const c = cloud();
  const [p, d] = asItems([photo(), pdf()], "AFTER");
  await sendItem(c.db, at, p, { draw });
  await sendItem(c.db, at, d, { draw });
  assert.deepEqual([p.state, d.state, c.log.join()], ["done", "done", "file,row,file"]);
  assert.equal(c.rows.length, 1);
  assert.deepEqual([c.rows[0].company_id, c.rows[0].job_sync_id, c.rows[0].kind, c.rows[0].taken_at], ["C", "A", "AFTER", "2026-11-02T00:00:00.000Z"]);
  // The phone files every picture under its bare name in one folder, so names may never meet.
  assert.equal(c.rows[0].storage_path, `C/A/photo/${p.id}.jpg`);
  const doc = [...c.stored.keys()][1];
  assert.match(doc, /^C\/A\/document\/[\w.-]+$/, "a path the file store accepts");
  assert.match(documentName(doc), /^Permiso_n.*7\.pdf$/);
});

test("the kinds are the phone's, and a date that cannot be so is not kept", async () => {
  const kt = readFileSync(new URL("../app/src/main/java/com/fenceestimator/app/data/Entities.kt", import.meta.url), "utf8");
  const kinds = /enum class PhotoKind \{ ([^}]+) \}/.exec(kt)[1].split(", ").sort();
  const inPage = [...html.slice(html.indexOf('id="jobFilesKind"'), html.indexOf('id="jobFilesBtn"')).matchAll(/<option value="(\w+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(inPage, kinds);
  assert.equal(asItems([photo()], "nonsense")[0].kind, "JOBSITE");
  for (const when of [0, Date.UTC(2099, 0, 1)]) {
    const c = cloud(), [i] = asItems([photo("x.jpg", when)]);
    await sendItem(c.db, at, i, { draw, now: () => Date.UTC(2026, 11, 16) });
    assert.equal(c.rows[0].taken_at, "2026-12-16T00:00:00.000Z");
  }
});

test("a lost answer or a refused row is tried again without a second copy", async () => {
  let lost = true;
  const c = cloud({ fail: (step, path, stored) => { if (step === "upload" && lost) { lost = false; stored.set(path, "image/jpeg"); throw new TypeError("Failed to fetch"); } return null; } });
  const [i] = asItems([photo()]);
  await sendItem(c.db, at, i, { draw });
  assert.deepEqual([i.state, c.rows.length], ["failed", 0]);
  await sendItem(c.db, at, i, { draw });
  assert.deepEqual([i.state, c.rows.length, c.stored.size], ["done", 1, 1]);

  let no = true;
  const d = cloud({ fail: (step) => step === "row" && no ? { error: { message: "nope" } } : null });
  const [j] = asItems([photo()]);
  await sendItem(d.db, at, j, { draw });
  assert.deepEqual([j.state, j.why], ["failed", "nope"], "a file without its row is not called done");
  no = false;
  await sendItem(d.db, at, j, { draw });
  assert.deepEqual([j.state, d.rows.length, d.stored.size], ["done", 1, 1]);
});

test("what can run, is empty or is too big never leaves; a picture that cannot be drawn is kept as a document", async () => {
  const c = cloud();
  const big = { name: "plan.pdf", type: "application/pdf", size: 26 * 1024 * 1024 };
  const hugePhoto = { name: "big.jpg", type: "image/jpeg", size: 60 * 1024 * 1024 };
  const small = async (f) => f === hugePhoto ? { blob: photo(), name: "big.jpg", type: "image/jpeg", w: 9, h: 9 } : draw(f);
  const items = asItems([new File(["x"], "setup.exe"), new File([], "none.pdf"), big, hugePhoto, new File(["x"], "IMG_1.heic", { type: "image/heic" })]);
  for (const i of items) await sendItem(c.db, at, i, { draw: small });
  assert.deepEqual(items.map((i) => [i.state, i.why]), [["refused", "chatFileKind"], ["refused", "chatFileEmpty"], ["refused", "chatFileBig"], ["done", ""], ["done", ""]]);
  assert.equal(c.rows.length, 1, "only the drawn one is a photo");
});

/* ---------- the page ---------- */
function office(c, { lang = "en", role = "OWNER", may = true, canUseMail = true, yes = true } = {}) {
  const els = {}, asked = [];
  const $ = (id) => (els[id] ??= { style: {}, className: "", textContent: "", innerHTML: "", value: "" });
  const scope = { $, db: c.db, canUseMail, profile: { company_id: "C", role }, hasPerm: (p) => { assert.equal(p, "EDIT_JOBS"); return may; },
    LANG: lang, MAIL_LIMITS, documentName, sendItem: (db, where, item) => sendItem(db, where, item, { draw }),
    tr: (k, ...v) => { assert.ok(k in TL[lang], k); return v.reduce((s, x) => s.replace("%s", x), TL[lang][k]); },
    esc: (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"), dateLocale: () => "en-US",
    plainError: (s) => s, msg: (id, text, kind) => Object.assign($(id), { textContent: text, className: "msg " + kind }),
    ask: async (o) => { asked.push(o); return yes; } };
  const api = new Function(...Object.keys(scope), `let openJob = { sync_id: 'A' };
    ${STRIP}
    return { loadJobPhotos, loadJobPhotoPick, sendJobFiles, openJobFiles, setPhotoRemoved, deleteJobDocument, jobFilesSending,
      open: async (sid) => { openJob = { sync_id: sid }; openJobFiles(); await Promise.all([loadJobPhotos(sid), loadJobPhotoPick(sid)]); },
      work: () => jobFilesWork.get('A'), pick: () => jobPhotoPick };`)(...Object.values(scope));
  return { ...api, els, asked, strip: () => els.jobPhotos.className === "empty" ? els.jobPhotos.textContent : els.jobPhotos.innerHTML };
}

test("added files show at once, a finished photo starts ticked for the email, and the page says what it did", async () => {
  for (const lang of ["en", "es", "fr"]) {
    const c = cloud(), o = office(c, { lang });
    await o.open("A");
    assert.equal(o.strip(), TL[lang].jobPhotosEmpty);
    await o.sendJobFiles("A", asItems([photo(), pdf("permit.pdf"), new File(["x"], "bad.exe")], "AFTER"));
    const said = o.els.jobFilesMsg;
    for (const t of [TL[lang].jobFilesPhotosAdded.replace("%s", 1), TL[lang].jobFilesDocsAdded.replace("%s", 1), TL[lang].chatFileKind.replace("%s", "bad.exe")]) assert.ok(said.textContent.includes(t), t);
    assert.match(said.className, /err/);
    assert.equal(o.els.jobFilesRetry.style.display, "none", "a refused file is not worth another try");
    assert.match(o.strip(), /data-photopick="[^"]+"[^>]* checked/);
    assert.match(o.strip(), /permit\.pdf/);
    assert.doesNotMatch(o.strip(), /<img src="[^"]*document/, "a document is not drawn as a broken picture");
  }
});

test("a file goes to the job it was picked for, and one that failed is still there on coming back", async () => {
  let down = true;
  const c = cloud({ fail: (step) => { if (step === "upload" && down) throw new TypeError("Failed to fetch"); return null; } });
  const o = office(c);
  await o.open("A");
  const sending = o.sendJobFiles("A", asItems([photo("one.jpg")], "BEFORE"));
  assert.equal(o.jobFilesSending(), true, "closing the page now is asked about");
  await o.open("B");
  await sending;
  assert.equal(o.jobFilesSending(), false);
  assert.equal(o.els.jobFilesMsg.textContent, "", "nothing about job A under job B");
  await o.open("A");
  assert.match(o.els.jobFilesMsg.textContent, /one\.jpg/);
  assert.deepEqual([o.els.jobFilesRetry.style.display, o.els.jobFilesRetry.textContent], ["", "Try again (1)"]);
  down = false;
  // More picked while one still waits: the waiting one is not thrown away.
  await o.sendJobFiles("A", asItems([photo("two.jpg")]));
  assert.equal(o.els.jobFilesRetry.textContent, "Try again (1)");
  await o.sendJobFiles("A", o.work().items.filter((i) => i.state === "failed"));
  assert.deepEqual(c.rows.map((r) => [r.job_sync_id, r.kind]), [["A", "JOBSITE"], ["A", "BEFORE"]]);
  assert.match(o.els.jobFilesMsg.className, /ok/);
  await o.open("A");
  assert.equal(o.els.jobFilesMsg.textContent, "", "old good news is gone on the next opening");
});

test("a photo is removed by a stamp and can be put back; nothing changed is said", async () => {
  const row = { sync_id: "p1", job_sync_id: "A", storage_path: "C/A/photo/p1.jpg", kind: "AFTER", deleted_at: null, deleted_by: "" };
  const c = cloud({ files: { "C/A/photo/p1.jpg": "image/jpeg" }, rows: [row] }), o = office(c);
  await o.open("A");
  assert.match(o.strip(), /data-photoremove/);
  await o.setPhotoRemoved(row.storage_path, true);
  assert.ok(row.deleted_at && row.deleted_by === "office dashboard" && c.stored.size === 1);
  assert.match(o.strip(), /data-photoback/);
  assert.doesNotMatch(o.strip(), /data-photopick|data-photoremove/, "a removed photo cannot be emailed");
  await o.setPhotoRemoved(row.storage_path, false);
  assert.deepEqual([row.deleted_at, row.deleted_by], [null, ""]);
  c.rows.length = 0;
  await o.setPhotoRemoved(row.storage_path, true);
  assert.match(o.els.jobPhotosMsg.textContent, /^Nothing was changed\./);
  assert.match(o.strip(), /data-photoremove/);
});

test("a document is deleted by the owner only, after a question, and a refusal is not called done", async () => {
  const path = "C/A/document/" + "0".repeat(32) + "-permit.pdf";
  const files = { [path]: "application/pdf" };
  const manager = office(cloud({ files }), { role: "MANAGER" });
  await manager.open("A");
  assert.match(manager.strip(), /permit\.pdf/);
  assert.doesNotMatch(manager.strip(), /data-filedelete/);
  const kept = cloud({ files }), no = office(kept, { yes: false });
  await no.open("A");
  await no.deleteJobDocument(path);
  assert.deepEqual([no.asked[0].title, kept.stored.size], ["Delete permit.pdf?", 1]);
  const refused = office(cloud({ files, fail: (s) => s === "remove" ? { data: [], error: null } : null }));
  await refused.open("A");
  await refused.deleteJobDocument(path);
  assert.ok(refused.els.jobPhotosMsg.textContent.includes(en.jobFileNotDeleted));
  const c = cloud({ files }), o = office(c);
  await o.open("A");
  await o.deleteJobDocument("C/A/signature/s.png");
  assert.equal(o.asked.length, 0, "only documents");
  await o.deleteJobDocument(path);
  assert.deepEqual([c.stored.size, o.strip()], [0, en.jobPhotosEmpty]);
});

test("somebody who may not edit jobs sees the files and no way to change them", async () => {
  const row = { sync_id: "p1", job_sync_id: "A", storage_path: "C/A/photo/p1.jpg", kind: "AFTER", deleted_at: null, deleted_by: "" };
  const c = cloud({ files: { "C/A/photo/p1.jpg": "image/jpeg" }, rows: [row] }), o = office(c, { may: false, canUseMail: false });
  await o.open("A");
  assert.equal(o.els.jobFilesAdd.style.display, "none");
  assert.match(o.strip(), /files\.test/);
  assert.doesNotMatch(o.strip(), /<button|type="checkbox"/);
  await o.sendJobFiles("A", asItems([photo()]));
  await o.setPhotoRemoved(row.storage_path, true);
  assert.deepEqual([c.rows.length, row.deleted_at], [1, null]);
  // Without mail, but with jobs: buttons, no tick boxes.
  const s = office(c, { canUseMail: false });
  await s.open("A");
  assert.match(s.strip(), /data-photoremove/);
  assert.doesNotMatch(s.strip(), /type="checkbox"/);
});

test("the final sign-off is shown, and a folder that could not be read is not called empty", async () => {
  const c = cloud({ files: { "C/A/final-sign-off/s.png": "image/png" }, fail: (s, p) => s === "list" && p.endsWith("/photo") ? { data: null, error: { message: "down" } } : null });
  const o = office(c);
  await o.open("A");
  assert.match(o.strip(), /Final sign-off/);
  assert.ok(o.strip().includes(en.jobFilesSomeMissing));
  const none = office(cloud({ fail: (s) => s === "list" ? { data: null, error: { message: "down" } } : null }));
  await none.open("A");
  assert.equal(none.strip(), en.jobPhotosErr);
});

test("the buttons are wired, and a page that is still sending asks before it closes", () => {
  assert.match(html, /loadJobPhotoPick\(sid\);\s*openJobFiles\(\);/);
  assert.match(html, /\$\('jobFilesInput'\)\.addEventListener\('change'/);
  assert.match(html, /\$\('jobFilesRetry'\)\.addEventListener\('click'/);
  assert.match(html, /if \(jobFilesSending\(\)\) e\.preventDefault\(\);/);
  assert.match(html, /paintCancelLinks, paintJobFiles,/, "a language change repaints the line");
});
