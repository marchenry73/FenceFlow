// The office can email a job's photos to the customer.
//
// What can go wrong is sending the wrong picture: one removed on a phone (its
// file stays in the folder), one from another job, or a letter that says the
// photos are attached with one missing. The page's own code runs here on a
// fake database, a fake file store and a fake compose window. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAIL_LIMITS, parseAddressList, safeFilename } from "../website/js/lib/mail-render.mjs";
import { buildPhotosEmail } from "../website/js/lib/photos-email.mjs";
import en from "../website/js/i18n/en.mjs";
import es from "../website/js/i18n/es.mjs";
import fr from "../website/js/i18n/fr.mjs";

const TL = { en, es, fr };
const html = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const between = (from, to) => {
  const a = html.indexOf(from), b = html.indexOf(to, a);
  assert.ok(a > 0 && b > a, from);
  return html.slice(a, b);
};
const STRIP = between("\nlet jobPhotos = null;", "/* ===================== Measuring a fence off a satellite photo");
const fn = (name) => between(`function ${name}(`, "\n}") + "\n}";

const path = (name, job = "A") => `C/${job}/photo/${name}`;
const after = (n) => ({ storage_path: path(`a${n}.jpg`), kind: "AFTER", deleted_at: null });
const listed = (rows) => rows.map((r) => r.storage_path.split("/").pop());

function office({ rows = [], files = listed(rows), rowsError = null, download, email = "pat@example.test", company = "Test Fence Co", lang = "en", canUseMail = true } = {}) {
  const els = {}, composed = [], asked = [], downloaded = [];
  const $ = (id) => (els[id] ??= { style: {}, className: "", textContent: "", innerHTML: "", value: "" });
  $("j_email").value = email;
  const query = { select: () => query, order: () => query, limit: async () => ({ data: rowsError ? null : rows, error: rowsError }),
    eq: (k, v) => { asked.push([k, v]); return query; } };
  const db = {
    from: (t) => { asked.push(t); return query; },
    storage: { from: () => ({
      list: async (p) => ({ data: p.endsWith("/photo") ? files.map((name) => ({ name, created_at: "" })) : p.endsWith("/signature") ? [{ name: "s.png" }] : [], error: null }),
      createSignedUrls: async (ps) => ({ data: ps.map((p) => ({ signedUrl: "https://files.test/" + p })), error: null }),
      download: async (p) => { downloaded.push(p); return download ? download(p) : { data: new Blob(["picture"]), error: null }; },
    }) },
  };
  const scope = { $, db, canUseMail, hasPerm: () => false, profile: { company_id: "C" }, LANG: lang, MAIL_LIMITS, buildPhotosEmail,
    tr: (k, ...a) => { assert.ok(k in TL[lang], k); return a.reduce((s, v) => s.replace("%s", v), TL[lang][k]); },
    esc: (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"), dateLocale: () => "en-US",
    msg: (id, text, kind) => Object.assign($(id), { textContent: text, className: "msg " + kind }),
    jobMailTo: () => parseAddressList($("j_email").value).ok,
    quoteSendCompanyFacts: async () => ({ companyName: company, companyPhone: "555-0100" }),
    openCompose: async (o) => { composed.push(o); } };
  const api = new Function(...Object.keys(scope), `let openJob = { sync_id: 'A', customer_name: 'Pat', address: '1 Test St' };
    ${STRIP}
    return { loadJobPhotos, loadJobPhotoPick, tickJobPhoto, jobPhotosMailCompose, paintJobPhotos, openOther: () => { openJob = { sync_id: 'B' }; }, refresh: () => { openJob = { ...openJob }; },
      pick: () => jobPhotoPick };`)(...Object.values(scope));
  return { ...api, els, composed, asked, downloaded,
    open: async () => { await Promise.all([api.loadJobPhotos("A"), api.loadJobPhotoPick("A")]); },
    boxes: () => [...els.jobPhotos.innerHTML.matchAll(/data-photopick="([^"]+)"[^>]*?( checked)?>/g)].map((m) => [m[1], !!m[2]]),
    tick: (p, checked) => { const b = { checked, dataset: { photopick: p } }; api.tickJobPhoto(b); return b.checked; } };
}

test("finished photos start ticked; the others, and the signature, do not", async () => {
  const before = { storage_path: path("b.jpg"), kind: "BEFORE", deleted_at: null };
  const o = office({ rows: [after(1), before], files: ["a1.jpg", "b.jpg", "old-app.jpg"] });
  await o.open();
  assert.deepEqual(o.boxes(), [[path("a1.jpg"), true], [path("b.jpg"), false], [path("old-app.jpg"), false]]);
  assert.equal(o.els.jobPhotosMailBtn.textContent, "Email ticked photos to the customer (1)");
  assert.equal(o.els.jobPhotosMailBtn.disabled, false);
  assert.ok(o.asked.some((a) => a[0] === "job_sync_id" && a[1] === "A"), "only this job's rows");
});

test("a photo removed on a phone is never offered, and the strip says it was removed", async () => {
  const o = office({ rows: [after(1), { ...after(2), deleted_at: "2026-12-01" }] });
  await o.open();
  assert.deepEqual(o.boxes().map((b) => b[0]), [path("a1.jpg")]);
  assert.match(o.els.jobPhotos.innerHTML, /Removed on a phone/);
  o.pick().ticked.add(path("a2.jpg"));
  await o.jobPhotosMailCompose();
  assert.deepEqual(o.downloaded, [path("a1.jpg")]);
});

test("if it cannot be known which were removed, nothing is offered and the page says why", async () => {
  const o = office({ rows: [after(1)], rowsError: { code: "57014" } });
  await o.open();
  assert.deepEqual([o.boxes().length, o.els.jobPhotosMailBtn.style.display], [0, "none"]);
  assert.equal(o.els.jobPhotosMsg.textContent, en.jobPhotosPickErr);
  const old = office({ files: ["x.jpg"], rowsError: { code: "PGRST205" } });
  await old.open();
  assert.deepEqual(old.boxes(), [[path("x.jpg"), false]], "a database without the table has only the files");
});

test("somebody who cannot send mail sees the strip as before", async () => {
  const o = office({ rows: [after(1)], canUseMail: false });
  await o.open();
  assert.match(o.els.jobPhotos.innerHTML, /files\.test/);
  assert.deepEqual([o.boxes().length, o.els.jobPhotosMailBtn.style.display], [0, "none"]);
});

test("the letter opens with the ticked photos attached, in each language, with no link a stranger typed", async () => {
  for (const [lang, subject] of [["en", "Photos of your fence from Test Fence Co"], ["es", "Fotos de su cerca, de Test Fence Co"], ["fr", "Photos de votre clôture, par Test Fence Co"]]) {
    const o = office({ rows: [after(1), { ...after(2), storage_path: path("a2.PNG") }], lang });
    await o.open();
    await o.jobPhotosMailCompose();
    const [c] = o.composed;
    assert.equal(c.subject, subject);
    assert.match(c.body, /Pat,\n/);
    assert.match(c.body, /1 Test St/);
    assert.deepEqual([c.to, c.jobSyncId], ["pat@example.test", "A"]);
    assert.deepEqual(c.files.map((f) => [f.name, f.file.name, f.file.type, f.file.size]),
      [["photo-1.jpg", "photo-1.jpg", "image/jpeg", 7], ["photo-2.png", "photo-2.png", "image/png", 7]]);
    assert.doesNotMatch(buildPhotosEmail({ companyName: "Co", customerName: "Pat https://bad.example/x", address: "www.bad.example" }, lang).text, /bad\.example/);
  }
});

test("no more than one email can carry: the sixth tick is refused, and so are photos over the size limit", async () => {
  const six = [1, 2, 3, 4, 5, 6].map(after);
  const o = office({ rows: six });
  await o.open();
  assert.equal(o.boxes().filter((b) => b[1]).length, 5);
  assert.equal(o.tick(path("a6.jpg"), true), false);
  assert.equal(o.els.jobPhotosMsg.textContent, en.mailAttachLimit);
  o.tick(path("a1.jpg"), false);
  assert.equal(o.tick(path("a6.jpg"), true), true, "one off, one on");
  const big = office({ rows: six.slice(0, 2), download: () => ({ data: new Blob([new Uint8Array(6 * 1024 * 1024)]), error: null }) });
  await big.open();
  await big.jobPhotosMailCompose();
  assert.deepEqual([big.composed.length, big.els.jobPhotosMsg.textContent], [0, en.mailAttachLimit]);
});

test("no letter when a photo is missing, there is no address or no business name; and it can be tried again", async () => {
  const fails = (p) => (p.endsWith("a2.jpg") ? { data: null, error: { message: "gone" } } : { data: new Blob(["x"]), error: null });
  for (const [opts, said] of [[{ download: fails }, "jobPhotosDownloadErr"], [{ download: () => { throw new TypeError("offline"); } }, "jobPhotosDownloadErr"],
    [{ email: "" }, "jobMailNoEmail"], [{ email: "pat" }, "jobMailBadEmail"], [{ company: "" }, "jobPhotosNoCompany"]]) {
    const o = office({ rows: [after(1), after(2)], ...opts });
    await o.open();
    await o.jobPhotosMailCompose();
    assert.deepEqual([o.composed.length, o.els.jobPhotosMsg.textContent], [0, en[said]]);
    assert.equal(o.els.jobPhotosMailBtn.disabled, false);
  }
});

test("another job opened while the photos load: no letter, and nothing painted under it", async () => {
  let o = office({ rows: [after(1)], download: () => { o.openOther(); return { data: new Blob(["x"]), error: null }; } });
  await o.open();
  await o.jobPhotosMailCompose();
  assert.equal(o.composed.length, 0);
  o = office({ rows: [after(1)], download: () => { o.refresh(); return { data: new Blob(["x"]), error: null }; } });
  await o.open();
  await o.jobPhotosMailCompose();
  assert.equal(o.composed.length, 1, "the same job read again is still this job");
  o = office({ rows: [after(1)] });
  const late = o.loadJobPhotoPick("A");
  o.openOther();
  await late;
  assert.equal(o.pick(), null);
});

test("compose keeps the files it is handed, and closing that letter untouched leaves no draft", () => {
  const line = html.match(/\n    files: \(Array\.isArray[^\n]*\n/)[0].replace(/,\s*$/, "").replace("files:", "return ");
  const files = new Function("o", "safeFilename", line)({ files: [{ name: "photo-1.jpg", file: new Blob(["x"]) }] }, safeFilename);
  assert.deepEqual([files[0].name, files[0].path, files[0].file.size], ["photo-1.jpg", null, 1]);
  const dirty = (c, now) => new Function("mailCompose", "composeSnapshot", fn("composeDirty") + "\nreturn composeDirty();")(c, () => now);
  assert.equal(dirty({ files, initial: "same" }, "same"), false);
  assert.equal(dirty({ files, initial: "same" }, "typed"), true);
  assert.equal(dirty({ files: [...files, { name: "his own.pdf" }], initial: "same" }, "same"), true);
});

test("the button and the tick boxes are wired, and the sheet loads them", () => {
  assert.match(html, /\$\('jobPhotosMailBtn'\)\.addEventListener\('click', jobPhotosMailCompose\)/);
  assert.match(html, /\$\('jobPhotos'\)\.addEventListener\('change'/);
  assert.match(html, /loadJobPhotos\(sid\);\s*loadJobPhotoPick\(sid\);/);
});
