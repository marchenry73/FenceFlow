// a662 -- A QUOTE CAN BE SAVED AS A PDF.
//
// The plans promise PDF quotes; the quote page only ever saved a web file. The
// same document now also goes to the browser's print window. Pure: no network.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const page = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const grab = (name) => {
  const at = page.indexOf(`async function ${name}(`);
  assert.ok(at > 0, name);
  return page.slice(at, page.indexOf("\n}\n", at) + 2);
};

/** Runs the real printQuoteCopy. `ready` is the new tab's readyState after the document is written. */
const run = async ({ blocked = false, ready = "complete", noPrint = false } = {}) => {
  const log = [];
  let onLoad = null;
  const tab = {
    document: { readyState: ready, open() {}, write: (d) => log.push("wrote " + d), close() {} },
    focus() {}, print() { log.push("print"); if (noPrint) throw new Error("no printing here"); },
    addEventListener: (kind, f) => { assert.equal(kind, "load"); onLoad = f; },
  };
  const window = { open: () => { log.push("tab"); return blocked ? null : tab; } };
  const downloadQuoteCopy = async (deliver) => {
    log.push("build");
    await null;
    if (deliver) return deliver("DOC");
    log.push("file");
  };
  await new Function("window", "downloadQuoteCopy", grab("printQuoteCopy") + "\nreturn printQuoteCopy;")(window, downloadQuoteCopy)();
  return { log, load: () => onLoad() };
};

test("the tab opens inside the click, before anything is waited for, and is printed once written", async () => {
  assert.deepEqual((await run()).log, ["tab", "build", "wrote DOC", "print"]);
});

test("a document still drawing its logo is printed when it has loaded", async () => {
  const r = await run({ ready: "loading" });
  assert.deepEqual(r.log, ["tab", "build", "wrote DOC"]);
  r.load();
  assert.equal(r.log.at(-1), "print");
});

test("a blocked tab leaves the plain copy, and a browser that cannot print leaves the page", async () => {
  assert.deepEqual((await run({ blocked: true })).log, ["tab", "build", "file"]);
  assert.equal((await run({ noPrint: true })).log.at(-1), "print");
});

test("the finished document is handed over instead of saved, and a click on Download still saves", () => {
  const body = grab("downloadQuoteCopy");
  const hand = body.indexOf("if(typeof deliver==='function') return deliver(doc);");
  // A click passes an event, which is not a function.
  assert.ok(hand > body.indexOf("const doc=buildQuoteDocument(") && hand < body.indexOf("new Blob("));
});

test("the button is shown exactly when the download is, and in every language", () => {
  const shows = page.split("$('downloadBtn').style.display=canDownloadCopy(").length - 1;
  const follows = page.match(/\$\('downloadBtn'\)\.style\.display=canDownloadCopy\(\w+\)\?'':'none';\n\s+\$\('printBtn'\)\.style\.display=\$\('downloadBtn'\)\.style\.display;/g) || [];
  assert.equal(shows, 3);
  assert.equal(follows.length, shows);
  assert.match(page, /id="printBtn" class="keep-link" style="display:none"/);
  assert.equal((page.match(/^\s+printCopy: '/gm) || []).length, 3);
});
