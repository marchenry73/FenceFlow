// a312 -- THE JOB SHEET'S PHOTO STRIP AND THE RUN EDITOR FOLLOW A LANGUAGE
// CHANGE, AND A LATE PHOTO LISTING NO LONGER PAINTS ONE JOB'S PHOTOS UNDER
// ANOTHER.
//
//   node --test tests/a312-photo-strip-and-run-editor-follow-a-language-change.test.mjs
//
// WHY THIS EXISTS. Passes 65-66 (a310, a311) made an open job sheet repaint on
// a language change. Two things were left:
//
//   * The photo strip. #jobPhotos carried data-t="jobPhotosLoading" on the box
//     its loader fills, so a language change wrote "Loading…" over the photos
//     and they stayed gone until the job was reopened. a309's page-wide rule
//     missed it because it only looked for `$('id').innerHTML =`, and this
//     loader writes through a local (`const box=$('jobPhotos'); box.innerHTML=`).
//     The loader also had no guard: opening job A, then job B before A's folder
//     listing came back, painted A's photos (signed links included) under B.
//   * The run editor. Its total, side and gate rows, joint pickers and approval
//     warning are written by code, so they kept the old language; and the unit
//     beside every side and gate input was a hard-coded English "ft", with the
//     closing leg's figure printed by toFixed ("120.5 ft" in French).
//
// WHAT IT CHECKS.
//   1. Page-wide, wider than a309: no element with a data-t is written by code,
//      directly, through a local variable, or through msg().
//   2. The photo strip, run for real with a fake storage client: captions in
//      es; a language repaint from memory with no new listing; empty / error /
//      loading states in the new language; a late answer for a job no longer
//      open paints nothing and doesn't replace the open job's state; signed
//      URLs are escaped into the markup.
//   3. The run editor, run for real: the unit word and closing-leg figure in
//      es / fr; the repaint does nothing while closed and rebuilds from the
//      edited copy (not the stored run) while open.
//   4. The wiring: setLang calls the run editor repaint after the job sheet's
//      and before the data-tab step; the job sheet repaint includes the strip.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8");
const DICT = {};
for (const lang of ["en", "es", "fr"]) {
  DICT[lang] = (await import(new URL(`../website/js/i18n/${lang}.mjs`, import.meta.url))).default;
}

function region(from, to) {
  const i = html.indexOf(from);
  assert.ok(i >= 0, `missing: ${from}`);
  const j = html.indexOf(to, i + from.length);
  assert.ok(j > i, `missing end: ${to}`);
  return html.slice(i, j);
}
const fn = name => region(`\nfunction ${name}(`, "\n}\n") + "\n}\n";
const asyncFn = name => region(`\nasync function ${name}(`, "\n}\n") + "\n}\n";
const constLine = name => region(`\nconst ${name} =`, ";\n") + ";\n";
const trFor = lang => (k, ...a) => {
  let i = 0;
  return String(DICT[lang][k] ?? k).replace(/%s/g, () => (i < a.length ? String(a[i++]) : "%s"));
};
const ESC = constLine("esc");
const NUMBERS = constLine("HRS_LOCALE") + region("\nconst fmtHrs =", ";\n") + ";\n"
  + region("\nconst fmtFeetPart =", "\n};\n") + "\n};\n";

// innerHTML only: a box code FILLS is what a language change destroys. A
// button or title whose label code swaps for a moment ("Saving…") is a
// different, milder case (the static label wins back), left to the backlog.
test("no element with a data-t is also filled by code, directly or through a local", () => {
  const tagged = new Map();
  for (const m of html.matchAll(/<([a-z][\w-]*)\b[^>]*>/gi)) {
    if (/^(input|textarea)$/i.test(m[1])) continue;   // data-t there is a placeholder
    const id = m[0].match(/\sid="([\w-]+)"/), t = m[0].match(/\sdata-t="([\w-]+)"/);
    if (id && t) tagged.set(id[1], t[1]);
  }
  assert.ok(tagged.size > 50, "the markup scan found the page's tagged elements");
  const bad = [];
  for (const id of tagged.keys()) {
    const q = `\\$\\(\\s*['"]${id}['"]\\s*\\)`;
    const direct = new RegExp(`${q}\\.innerHTML\\s*=(?!=)`).test(html);
    // A local holding the element, filled within the same stretch of code.
    const viaLocal = [...html.matchAll(new RegExp(`\\b(?:const|let|var)\\s+(\\w+)\\s*=\\s*${q}\\s*[;,]`, "g"))]
      .some(m => new RegExp(`\\b${m[1]}\\.innerHTML\\s*=(?!=)`).test(html.slice(m.index, m.index + 6000)));
    if (direct || viaLocal) bad.push(`#${id} (data-t="${tagged.get(id)}")`);
  }
  assert.deepEqual(bad, [],
    "applyStaticText writes textContent over every [data-t], so a language change wipes what code drew there: "
    + bad.join(", "));
});

test("#jobPhotos keeps its placeholder inside, not on the box", () => {
  const tag = html.match(/<div id="jobPhotos"[^>]*>([\s\S]*?)<\/div>/);
  assert.ok(tag, "#jobPhotos is in the markup");
  assert.doesNotMatch(tag[0].slice(0, tag[0].indexOf(">") + 1), /data-t=/);
  assert.match(tag[1], /^<span data-t="jobPhotosLoading">Loading…<\/span>$/);
});

/* ---------- the photo strip, run for real ---------- */
function photoHarness() {
  const box = { className: "", textContent: "", innerHTML: "" };
  const pending = [];
  const storage = {
    from: () => ({
      list: path => new Promise(res => pending.push({ kind: "list", path, res })),
      createSignedUrls: paths => new Promise(res => pending.push({ kind: "sign", paths, res })),
    }),
  };
  const ctx = {
    console, LANG: "en", tr: trFor("en"), openJob: { sync_id: "A" }, profile: { company_id: "C" },
    db: { storage }, $: id => (id === "jobPhotos" ? box : null),
    canUseMail: false, hasPerm: () => false, documentName: p => p,
  };
  vm.createContext(ctx);
  vm.runInContext(ESC + region("\nlet jobPhotos = null;", "\nasync function loadJobPhotos(") + asyncFn("loadJobPhotos")
    + "\nthis.state = () => jobPhotos;", ctx);
  const setLang = l => { ctx.LANG = l; ctx.tr = trFor(l); };
  // Answers every listing still waiting (each kind folder), in order.
  const flush = () => new Promise(r => setImmediate(r));
  async function answerLists(byKind = {}) {
    for (let n = 0; n < 6; n++) {
      await flush();
      const p = pending.find(x => x.kind === "list");
      if (!p) return;
      pending.splice(pending.indexOf(p), 1);
      const kind = p.path.split("/").pop();
      p.res({ data: byKind[kind] || [], error: null });
    }
  }
  async function answerSign() {
    await flush();
    const p = pending.find(x => x.kind === "sign");
    pending.splice(pending.indexOf(p), 1);
    p.res({ data: p.paths.map(x => ({ signedUrl: "https://s.example/" + x + "?t=1&u=2" })), error: null });
    await flush();
  }
  return { ctx, box, pending, setLang, answerLists, answerSign, flush };
}

test("captions are drawn in the office's language, and repainted from memory without a new listing", async () => {
  const h = photoHarness();
  h.setLang("es");
  const done = h.ctx.loadJobPhotos("A");
  assert.equal(h.box.textContent, DICT.es.loadingSection, "loading reads in the office's language");
  await h.answerLists({ photo: [{ name: "p1.jpg", created_at: "" }], signature: [{ name: "s.png", created_at: "" }] });
  await h.answerSign();
  await done;
  assert.match(h.box.innerHTML, new RegExp(DICT.es.jobFilePhoto));
  assert.match(h.box.innerHTML, new RegExp(DICT.es.jobFileSignature));
  assert.match(h.box.innerHTML, /\?t=1&amp;u=2"/, "a signed URL is escaped into its attribute");
  h.setLang("fr");
  const before = h.pending.length;
  h.ctx.paintJobPhotos();
  assert.equal(h.pending.length, before, "the repaint asked storage for nothing");
  assert.match(h.box.innerHTML, new RegExp(DICT.fr.jobFileSignature));
  assert.doesNotMatch(h.box.innerHTML, new RegExp(DICT.es.jobFileSignature));
});

test("empty and error states repaint in the new language", async () => {
  let h = photoHarness();
  let p = h.ctx.loadJobPhotos("A");
  await h.answerLists({});
  await p;
  assert.equal(h.box.textContent, DICT.en.jobPhotosEmpty);
  h.setLang("fr"); h.ctx.paintJobPhotos();
  assert.equal(h.box.textContent, DICT.fr.jobPhotosEmpty);

  h = photoHarness();
  p = h.ctx.loadJobPhotos("A");
  await h.answerLists({ photo: [{ name: "p.jpg" }] });
  await h.flush();
  const sign = h.pending.find(x => x.kind === "sign");
  h.pending.splice(h.pending.indexOf(sign), 1);
  sign.res({ data: null, error: new Error("nope") });
  await p;
  assert.equal(h.box.textContent, DICT.en.jobPhotosErr);
  h.setLang("es"); h.ctx.paintJobPhotos();
  assert.equal(h.box.textContent, DICT.es.jobPhotosErr);
});

test("a late listing for a job no longer open paints nothing", async () => {
  const h = photoHarness();
  const a = h.ctx.loadJobPhotos("A");
  // Job B is opened before A's folders are listed.
  h.ctx.openJob = { sync_id: "B" };
  const b = h.ctx.loadJobPhotos("B");
  assert.equal(h.ctx.state().sid, "B");
  // A's first folder listing comes back late, with a photo.
  await h.flush();
  const late = h.pending.find(x => x.kind === "list" && x.path.startsWith("C/A/"));
  assert.ok(late, "A's load asked for its first folder");
  h.pending.splice(h.pending.indexOf(late), 1);
  late.res({ data: [{ name: "a0.jpg" }], error: null });
  await h.flush();
  assert.equal(h.pending.some(x => x.path && x.path.startsWith("C/A/")), false, "A's stale load kept listing");
  assert.equal(h.pending.some(x => x.kind === "sign"), false, "A's stale load went on to sign its URLs");
  assert.equal(h.ctx.state().sid, "B", "A's late answer replaced B's state");
  await h.answerLists({});
  await Promise.all([a, b]);
  assert.equal(h.ctx.state().sid, "B");
  assert.equal(h.ctx.state().state, "empty");
  assert.equal(h.box.textContent, DICT.en.jobPhotosEmpty);
  assert.doesNotMatch(h.box.innerHTML, /C\/A\//, "A's photos were painted under B");
});

test("paintJobPhotos leaves the box alone for another job's state", async () => {
  const h = photoHarness();
  const p = h.ctx.loadJobPhotos("A");
  await h.answerLists({});
  await p;
  h.ctx.openJob = { sync_id: "B" };
  h.box.textContent = "untouched";
  h.ctx.paintJobPhotos();
  assert.equal(h.box.textContent, "untouched");
});

/* ---------- the run editor, run for real ---------- */
function editorHarness({ open = true, sides = [40, 60.5, 20], closed = true, approved = true } = {}) {
  const el = () => ({ innerHTML: "", textContent: "", style: {}, disabled: false });
  const els = { re_canvas: el(), re_total: el(), re_sides: el(), re_gates: el(),
    re_startJoint: el(), re_endJoint: el(), re_warn: el() };
  els.runEditOverlay = { classList: { contains: c => c === "on" && open } };
  const drawn = [];
  const ctx = {
    LANG: "en", tr: trFor("en"), $: id => els[id] || null,
    openJob: { sync_id: "J", quote_approved_at: approved ? "2026-12-01" : null },
    runEdit: null,
    effectiveClosedLoop: () => closed,
    runSideFeet: () => sides,
    encodePointsList: p => "P" + p.length, encodeGateMarkers: g => "G" + g.length,
    drawRunCanvas: (_c, run) => drawn.push(run),
    nearestSideIndex: () => 0,
    runEditSiblings: () => [{ sync_id: "R2", label: "" }],
  };
  vm.createContext(ctx);
  vm.runInContext(ESC + NUMBERS + fn("runEditRender") + fn("runEditPaintWarn") + fn("runEditRepaintForLang")
    + "\nthis.setEdit = v => { runEdit = v; };", ctx);
  ctx.setEdit({ run: { sync_id: "R1", closed_loop: closed, points_encoded: "stored" },
    points: [{}, {}, {}], gates: [{ widthFt: 4.5, x: 0, y: 0 }], teardown: false,
    startJoint: "R2", endJoint: "", pxPerFoot: 20, dirty: true });
  const setLang = l => { ctx.LANG = l; ctx.tr = trFor(l); };
  return { ctx, els, drawn, setLang };
}

test("the run editor's unit word and closing leg read in the office's language", () => {
  for (const [lang, unit, leg] of [["en", "ft", "20 ft"], ["es", "pies", "20 pies"], ["fr", "pi", "20 pi"]]) {
    const h = editorHarness({ sides: [40, 60.5, 20] });
    h.setLang(lang);
    h.ctx.runEditRender();
    assert.match(h.els.re_sides.innerHTML, new RegExp(`<span class="sub">${unit}</span>`), `${lang} side unit`);
    assert.match(h.els.re_gates.innerHTML, new RegExp(`<span class="sub">${unit}</span>`), `${lang} gate unit`);
    assert.match(h.els.re_sides.innerHTML, new RegExp(`<span>${leg}</span>`), `${lang} closing leg`);
    assert.match(h.els.re_sides.innerHTML, /value="60\.5"/, "input values stay machine numbers");
  }
  const h = editorHarness({ sides: [40, 20, 120.5] });
  h.setLang("fr");
  h.ctx.runEditRender();
  assert.match(h.els.re_sides.innerHTML, /<span>120,5 pi<\/span>/, "a half-foot closing leg reads 120,5 pi");
  // Nothing in the render spells the unit itself any more.
  assert.doesNotMatch(fn("runEditRender"), /[ >]ft</, "a hard-coded English 'ft' is back in runEditRender");
});

test("the run editor repaint does nothing while closed", () => {
  const h = editorHarness({ open: false });
  h.ctx.runEditRepaintForLang();
  assert.equal(h.els.re_sides.innerHTML, "");
  assert.equal(h.drawn.length, 0);
});

test("the run editor repaint rebuilds from the edited copy, in the new language", () => {
  const h = editorHarness();
  h.ctx.runEditRender();
  h.setLang("es");
  h.ctx.runEditRepaintForLang();
  assert.equal(h.els.re_warn.textContent, DICT.es.reApprovedWarn);
  assert.match(h.els.re_sides.innerHTML, new RegExp(trFor("es")("reSideN", 1)));
  assert.match(h.els.re_total.textContent, new RegExp(trFor("es")("reTotalFt", "120.5").replace(/[.]/g, "\\.")));
  assert.match(h.els.re_startJoint.innerHTML, /value="R2" selected/, "the unsaved joint choice survives");
  assert.match(h.els.re_startJoint.innerHTML, new RegExp(DICT.es.opUntitledRun));
  assert.match(h.els.re_gates.innerHTML, /value="4\.5"/, "the edited gate width survives");
  assert.equal(h.drawn.at(-1).points_encoded, "P3", "the canvas draws the edited copy, not the stored run");
});

test("the run editor repaint doesn't touch the outcome line or the stored run", () => {
  const body = fn("runEditRepaintForLang").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(body, /re_msg|runEditOpen|decodeRun|\bdb\b|await/);
});

/* ---------- the wiring ---------- */
test("setLang repaints the run editor after the job sheet and before the data-tab step", () => {
  const setLang = region("async function setLang(code) {", "\n}\n");
  const sheet = setLang.indexOf("try { repaintJobSheetForLang(); }");
  const ed = setLang.indexOf("try { runEditRepaintForLang(); }");
  assert.ok(ed > 0, "setLang never repaints the run editor");
  assert.ok(sheet > 0 && ed > sheet, "the editor sits over the sheet: repaint it after");
  assert.ok(ed < setLang.indexOf("if (dataPainted) {"), "a309 needs the data-tab step to stay last");
});

test("the job sheet's repaint includes the photo strip, and runEditOpen shares the warning painter", () => {
  assert.match(fn("repaintJobSheetForLang"), /\bpaintJobPhotos\b/);
  assert.match(fn("runEditOpen"), /runEditPaintWarn\(\);\s*runEditRender\(\);/);
  assert.equal(DICT.en.reFtUnit, "ft");
  assert.equal(DICT.es.reFtUnit, "pies");
  assert.equal(DICT.fr.reFtUnit, "pi");
});
