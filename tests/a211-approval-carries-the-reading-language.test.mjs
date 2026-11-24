/* THE APPROVAL MUST TELL THE SERVER WHICH LANGUAGE SHE WAS READING.
   (website/quote.html -> supabase/functions/quote-view -> quote-approval-email)

   A Spanish-reading homeowner approves her quote and the contract email that
   lands in her inbox is in English. Not because anything failed: because the
   POST never said what she was reading, so the server fell back to the
   browser's accept-language header -- and on a phone bought in the United
   States that header says en-US no matter which language she is reading the
   page in. The page's own picker (?lang=es, or the stored ff_lang) moves the
   PAGE and used to move nothing else.

   The three sides of the contract, each read from its own source here rather
   than assumed:
     - quote.html holds the reader's language in LANG and must put it in the
       approve body;
     - quote-view reads it as body?.lang and passes it on, with the header as
       the FALLBACK, not the source;
     - quote-approval-email's pickLang accepts exactly "en" | "es" | "fr".

   The key name and the accepted values are asserted against the real server
   files, so renaming the field on either side fails here instead of quietly
   going back to English. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const page = read('website/quote.html');
const server = read('supabase/functions/quote-view/index.ts');
const mailer = read('supabase/functions/quote-approval-email/email.ts');

/** The approve POST body, lifted from the live source. From the JSON.stringify
 *  of the approve action to the end of that call. */
function approveBody() {
  const a = page.indexOf("body:JSON.stringify({action:'approve'");
  assert.ok(a >= 0, "could not find the approve POST body in quote.html");
  const b = page.indexOf('})});', a);
  assert.ok(b > a, 'could not find the end of the approve POST body');
  return page.slice(a, b + 5);
}

/* ---- the page's side ----------------------------------------------------- */

test('the approve POST sends the language the page is being read in', () => {
  const body = approveBody();
  assert.match(body, /\blang:\s*LANG\b/,
    'the approve body does not send lang: LANG — the reader\'s language never '
    + 'reaches the server, so quote-view falls back to accept-language and the '
    + 'contract email comes back in the browser\'s language, not hers.\n'
    + 'body was: ' + body.replace(/\s+/g, ' '));
});

test('LANG is the page\'s own picked language, not a hardcoded code', () => {
  // If LANG were ever assigned a literal, sending it would be theatre.
  assert.match(page, /let LANG = 'en';/, "LANG's declaration moved");
  assert.match(page, /if \(pick\) LANG = pick;/,
    'LANG is no longer set from the ?lang / ff_lang / navigator.language pick');
});

/* ---- agreement with the server ------------------------------------------- */

test('CONTRACT: quote-view reads the field under the name the page sends', () => {
  assert.match(server, /body\?\.lang/,
    'quote-view no longer reads body?.lang — the page is sending a field nobody reads');
  // And the header is the fallback, which is exactly why the page must send it.
  assert.match(server, /emailTheContract\(admin, job, body\?\.lang, req\.headers\.get\("accept-language"\)/,
    'the order of emailTheContract\'s language arguments changed: re-check which '
    + 'one wins before trusting this test');
});

test('CONTRACT: every language this page offers is one the mailer accepts', () => {
  const m = mailer.match(/const isLang = [^;]*;/);
  assert.ok(m, 'could not find isLang in quote-approval-email/email.ts');
  const accepted = [...new Set(m[0].match(/"([a-z]{2})"/g).map(s => s.replace(/"/g, '')))].sort();
  assert.deepEqual(accepted, ['en', 'es', 'fr'], 'the mailer\'s accepted languages changed');

  // The page's own tables are the list of codes LANG can hold.
  const start = page.indexOf('const L = {');
  let i = page.indexOf('{', start), depth = 0, end = -1;
  for (let j = i; j < page.length; j++) {
    if (page[j] === '{') depth++;
    else if (page[j] === '}') { depth--; if (!depth) { end = j + 1; break; } }
  }
  const L = new Function(page.slice(start, end) + ';\nreturn L;')();
  const offered = Object.keys(L).sort();
  assert.deepEqual(offered, accepted,
    'the page offers ' + offered.join('/') + ' but the contract email only knows '
    + accepted.join('/') + ' — a reader of the odd one out would get English mail');
});
