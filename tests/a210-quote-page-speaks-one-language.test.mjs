/* THE HOMEOWNER QUOTE PAGE MUST NOT MIX ENGLISH INTO A TRANSLATED PAGE.
   (website/quote.html — the page a customer opens from the email link.)

   A Spanish-reading homeowner was reading this, on one line:

     "Remove old Wood fence, White — 6 ft tall · 1 portón"

   Three English fragments ('Remove old ', ' fence', ' ft tall', and the bare
   ' ft' on the length) sitting beside a correctly translated gate count, which
   is what gives the game away: the same line already knew how to translate.

   WHY NOTHING CAUGHT IT. Two reasons, and this file is aimed at both:

     1. tests/office-language-parity.test.mjs reads website/dashboard.html and
        NOTHING ELSE. It never opens quote.html, so no parity test has ever
        looked at the page the customer sees. The KEYS test below closes that
        specific gap for this file.

     2. A key-set comparison could not have caught this anyway. The en/es/fr
        tables in quote.html were already complete and already AGREED -- the
        defect was literals OUTSIDE the tables, in code that never called tr()
        at all. So the real check is the LITERALS test: it reads the live code
        of the regions that build customer-visible markup, lifts every string
        literal out of them, throws away the HTML/CSS scaffolding, and asserts
        that no English WORD is left over. A string added tomorrow is caught
        the same way, without this file having to list it.

   Written against the trap this repo keeps stepping in: a "must not contain"
   assertion that matches the explanatory comment beside the code instead of
   the code. Comments are stripped by a real scanner (stripComments) BEFORE
   anything is asserted, and the assertion runs on string literals only --
   so this very paragraph, and the comments in quote.html, cannot satisfy or
   break it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const src = read('website/quote.html');

/* ---- scanners ------------------------------------------------------------ */

/* A real tokenizer, not a regex: comments hold apostrophes ("contractor's")
   and quotes, and a regex that removes them by pattern eats half a string
   literal and then "finds" no English because it mangled the code. */
function scan(code) {
  const out = [];           // { kind: 'code'|'str', text, quote }
  let i = 0, buf = '';
  const flushCode = () => { if (buf) { out.push({ kind: 'code', text: buf }); buf = ''; } };
  while (i < code.length) {
    const c = code[i], d = code[i + 1];
    if (c === '/' && d === '/') { flushCode(); while (i < code.length && code[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') {
      flushCode(); i += 2;
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) i++;
      i += 2; continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      flushCode();
      const q = c; let s = ''; i++;
      while (i < code.length && code[i] !== q) {
        if (code[i] === '\\') { s += code[i + 1] ?? ''; i += 2; continue; }
        s += code[i]; i++;
      }
      i++;
      out.push({ kind: 'str', text: s, quote: q });
      continue;
    }
    buf += c; i++;
  }
  flushCode();
  return out;
}

const stripComments = (code) =>
  scan(code).map(t => t.kind === 'str' ? t.quote + t.text + t.quote : t.text).join('');

/* A literal that is an ARGUMENT to one of these is a key, an id, a selector or
   an attribute name -- code, not prose. Only the FIRST argument is skipped
   (the pattern ends in "("), so a visible second argument such as
   setAttribute('aria-label', 'Copy the Zelle address') is still checked. */
const CODE_ARG = new RegExp(
  '(?:tr|\\$|esc|getElementById|querySelector|querySelectorAll|getAttribute|setAttribute'
  + '|removeAttribute|hasAttribute|addEventListener|removeEventListener|createElement'
  + '|classList\\.(?:add|remove|toggle|contains)|indexOf|includes|closest|matches'
  + '|getItem|setItem|JSON\\.parse)\\($');

/* A literal being COMPARED against ('other', 'cashapp') is code as well:
   nothing about it is ever printed. Checked on the code immediately before
   the literal, so a literal in a + concatenation is still prose. */
const CODE_VALUE = /(?:===|!==|==|!=)\s*$/;

/* And a STATEMENT that assigns a style property prints nothing either, so its
   'none' / 'transparent' / '' are CSS, wherever in the statement they sit --
   including the two arms of `el.style.display = cond ? '' : 'none'`. Scoped to
   the statement, not the file: an innerHTML assignment two lines later is
   checked as normal. */
const STYLE_STMT = /\.style(?:\.[A-Za-z$_]+|\[[^\]]*\])\s*=/;
const statementTail = (code) => {
  const cut = Math.max(code.lastIndexOf(';'), code.lastIndexOf('{'), code.lastIndexOf('}'));
  return code.slice(cut + 1);
};

/* The region's markup, rendered: every string literal's text in order, with a
   single \u0001 standing in for each run of code between them. \u0001 never
   closes an HTML tag, so a tag split across two literals (as the row <div> is)
   is still a whole tag by the time the tags are stripped. */
const MARK = '\u0001';
function renderedText(region) {
  let outStr = '', codeSoFar = '';
  const toks = scan(region);
  toks.forEach((t) => {
    if (t.kind === 'code') { codeSoFar += t.text; outStr += MARK; return; }
    const before = codeSoFar.replace(/\s+$/, '');
    if (CODE_ARG.test(before) || CODE_VALUE.test(before)
        || STYLE_STMT.test(statementTail(before))) { outStr += MARK; return; } // code, not prose
    outStr += t.text;
  });
  return outStr
    .replace(/<[^>]*>/g, ' ')        // tags, with their class/style/attr payload
    .replace(/&[a-zA-Z]+;|&#\d+;/g, ' ');  // &middot; &hellip; are punctuation
}

const englishWordsIn = (region) => {
  const words = renderedText(region).match(/[A-Za-z]{2,}/g) || [];
  return [...new Set(words)];
};

/* ---- the regions that build what the customer reads ---------------------- */

/** From `from` up to and including `to`. Throws loudly rather than silently
 *  checking an empty string, which is how a region check quietly dies. */
function region(name, from, to) {
  const a = src.indexOf(from);
  assert.ok(a >= 0, 'region ' + name + ': could not find its start (' + from + ')');
  const b = src.indexOf(to, a);
  assert.ok(b > a, 'region ' + name + ': could not find its end (' + to + ')');
  return src.slice(a, b + to.length);
}

const REGIONS = () => ({
  /* The per-run scope rows: "<type> fence, <finish> — <h> ft tall · N gates". */
  'the scope rows': region('the scope rows',
    "$('scope').innerHTML=runs.length", "tr('scopeSoon')"),
  /* The summary strip above them. */
  'the summary chips': region('the summary chips',
    'const chips=[];', "$('summaryChips').innerHTML=chips.join('');"),
  /* The How to pay panel. */
  'the how-to-pay panel': region('the how-to-pay panel',
    'function renderHowToPay(q, balance){', "$('payHow').style.display='';"),
});

test('LITERALS: no English word is hardcoded into the markup the customer reads', () => {
  // Every region is checked and the failures are reported TOGETHER: throwing
  // on the first one hid the second region's English behind the first one's
  // for the whole of this fix.
  const found = [];
  for (const [name, code] of Object.entries(REGIONS())) {
    const words = englishWordsIn(code);
    if (words.length) found.push(name + ': ' + JSON.stringify(words));
  }
  assert.deepEqual(found, [],
    'hardcoded English in the customer\'s markup — '
    + 'route it through tr() with a key in all three locale tables:\n  ' + found.join('\n  '));
});

test('PLANTED FAILURE: the detector above actually bites', () => {
  // Every exemption in this file is a chance to make the check unable to fail
  // (this repo has voided whole audits that way), so the detector is run here
  // against snippets whose answer is known. If an exemption ever swallows real
  // prose, these fail instead of the real regions quietly going green.
  const mustFind = {
    'a bare sentence': "html+='Remove old fence';",
    'glued either side of a value': "html+='Remove old '+esc(t)+' fence';",
    'a unit after a figure': "html+=esc(n)+' ft tall';",
    'inside a tag\'s text, not its attributes': "html+='<p class=\"sub\" style=\"color:red\">Ask your contractor</p>';",
    'in the same statement as a style assignment': "el.style.display='none'; el.innerHTML='Ask your contractor';",
    'a second argument that is prose': "el.setAttribute('aria-label','Copy the address');",
    'hidden behind a comment that looks like the fix': "/* now via tr('pmAskOther') */ html+='Ask your contractor';",
  };
  for (const [why, snippet] of Object.entries(mustFind)) {
    assert.ok(englishWordsIn(snippet).length > 0, 'the detector missed English ' + why + ': ' + snippet);
  }
  const mustPass = {
    'translation keys': "html+=esc(tr('pmAskOther'))+tr('gate');",
    'tags, classes and inline CSS': "html+='<div class=\"pm-name\" style=\"white-space:nowrap\">'+esc(v)+'</div>';",
    'a tag split across two literals': "html+='<div style=\"display:flex;gap:14px;'+'padding:10px\">';",
    'element ids and comparisons': "if($('payLead') && p.key==='cashapp'){}",
    'a style assignment with a ternary': "lead.style.display = n ? '' : 'none';",
    'an HTML entity': "html+='&middot;';",
    'a comment, all of it': '// Remove old fence, 6 ft tall, ask your contractor\nhtml+=tr("x");',
  };
  for (const [why, snippet] of Object.entries(mustPass)) {
    assert.deepEqual(englishWordsIn(snippet), [],
      'the detector cried wolf over ' + why + ': ' + snippet);
  }
});

test('LITERALS: the 3D stage hint is never set to an English sentence', () => {
  const code = stripComments(src);
  const spots = [];
  let i = 0;
  for (;;) {
    const a = code.indexOf('hintEl.textContent=', i);
    if (a < 0) break;
    const b = code.indexOf(';', a);
    assert.ok(b > a, 'unterminated hintEl.textContent= assignment');
    spots.push(code.slice(a, b + 1));
    i = b;
  }
  assert.ok(spots.length >= 4, 'expected several stage-hint assignments, found ' + spots.length);
  for (const stmt of spots) {
    const words = englishWordsIn(stmt);
    assert.deepEqual(words, [],
      'the stage hint is set to hardcoded English: ' + JSON.stringify(words)
      + ' in `' + stmt.trim().replace(/\s+/g, ' ') + '`');
  }
});

/* ---- the gap office-language-parity.test.mjs leaves open ----------------- */

const grabL = () => {
  const start = src.indexOf('const L = {');
  assert.ok(start >= 0, 'not found: const L');
  let i = src.indexOf('{', start), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return src.slice(start, j + 1) + ';'; }
  }
  throw new Error('unbalanced L');
};
const L = new Function(grabL() + '\nreturn L;')();

test('GAP: office-language-parity does not read this file, so this test does', () => {
  // Stated as a fact about the other test, so that the day it DOES cover
  // quote.html this line says so rather than quietly duplicating it.
  const other = read('tests/office-language-parity.test.mjs');
  assert.ok(!other.includes('website/quote.html'),
    'office-language-parity now reads quote.html too — fold these key checks into it');
});

test('KEYS: en, es and fr carry exactly the same keys', () => {
  const en = Object.keys(L.en).sort();
  for (const code of ['es', 'fr']) {
    const got = Object.keys(L[code]).sort();
    assert.deepEqual(got.filter(k => !L.en[k] && L.en[k] !== ''), [],
      code + ' has keys English does not: ' + got.filter(k => !(k in L.en)).join(', '));
    assert.deepEqual(en.filter(k => !(k in L[code])), [],
      'missing from ' + code + ': ' + en.filter(k => !(k in L[code])).join(', '));
  }
});

test('KEYS: every %s hole is in all three languages, the same number of times', () => {
  for (const k of Object.keys(L.en)) {
    const holes = (s) => (String(s).match(/%s/g) || []).length;
    for (const code of ['es', 'fr']) {
      assert.equal(holes(L[code][k]), holes(L.en[k]),
        k + ': ' + code + ' has ' + holes(L[code][k]) + ' %s, en has ' + holes(L.en[k]));
    }
  }
});

test('KEYS: no locale string is left in English in es or fr', () => {
  // A copied-in English placeholder is the other half of this bug class: the
  // key exists, parity passes, and the customer still reads English. Compared
  // by VALUE EQUALITY only -- never by looking for a particular word.
  const same = [];
  for (const k of Object.keys(L.en)) {
    const v = String(L.en[k]);
    // Punctuation, bare holes and proper nouns are legitimately identical.
    if (!/[A-Za-z]{3,}/.test(v.replace(/%s/g, ''))) continue;
    // Words that are genuinely identical in the other language, listed one by
    // one so the list cannot quietly grow into "ignore everything":
    // "Signature" is the French word too.
    if (/^(?:Zelle|Cash App|Total|PDF|Signature)$/.test(v.trim())) continue;
    for (const code of ['es', 'fr']) {
      if (String(L[code][k]) === v) same.push(code + '.' + k + ' = ' + JSON.stringify(v));
    }
  }
  assert.deepEqual(same, [], 'still English in a translated table: ' + same.join('; '));
});
