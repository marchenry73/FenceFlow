// a754's quote page tells quote-view the language it is read in, and the last
// one read is the language of the automatic follow-ups before any approval.
// But the office's own "Open" buttons load the same page: an owner checking a
// Spanish customer's quote in his English browser was recorded as the reader,
// and her next nudges went out in English. Now an office open carries
// &office=1 and the page sends no language for it; a customer's link, copied
// or sent, has no such mark and is recorded as before.
//
// Reads the page and the dashboard as text; no network, no browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const PAGE = read("website/quote.html");
const DASH = read("website/dashboard.html");

/** The page's own lines that decide the language it sends, run in a fake location. */
function readerLangFor(search, LANG) {
  const m = /\/\* READER LANG \*\/([\s\S]*?)\/\* END READER LANG \*\//.exec(PAGE);
  assert.ok(m, "the page's reader-language block is marked");
  return new Function("location", "LANG", `${m[1]}; return READER_LANG;`)({ search }, LANG);
}

test("a customer's link sends the language the page is shown in", () => {
  assert.equal(readerLangFor("?t=abc", "es"), "&lang=es");
  assert.equal(readerLangFor("?t=abc&lang=fr", "fr"), "&lang=fr");
});

test("the office opening the quote sends no language, so hers stays", () => {
  assert.equal(readerLangFor("?t=abc&office=1", "en"), "");
  assert.equal(readerLangFor("?office=1&t=abc", "es"), "");
});

test("the page's fetch uses that answer", () => {
  // (+OFFICE_MARK since a784, which checks that mark.)
  assert.match(PAGE, /fetch\(API\+'\/quote-view\?t='\+encodeURIComponent\(token\)\+READER_LANG\+OFFICE_MARK\)/);
});

test("the office's two Open buttons mark their link; the copy and the letters do not", () => {
  assert.match(DASH, /function officeQuoteLinkFor\(j\)\{\s*return quoteLinkFor\(j\) \+ '&office=1';/);
  assert.match(DASH, /\$\('q_open'\)\.addEventListener\('click',\(\)=>\{ if\(openJob\) window\.open\(officeQuoteLinkFor\(openJob\),'_blank'\); \}\);/);
  assert.match(DASH, /tab\.location\.href = officeQuoteLinkFor\(wiz\.job\); else window\.open\(officeQuoteLinkFor\(wiz\.job\), '_blank'\);/);
  // What reaches the customer is the plain link.
  assert.match(DASH, /copyLinkOrSay\(quoteLinkFor\(openJob\), 'jobMsg'\)/);
  assert.match(DASH, /const quoteUrl = j\.quote_token \? quoteLinkFor\(j\) : '';/);
  assert.doesNotMatch(DASH, /function quoteLinkFor\(j\)\{[^}]*office/);
});
