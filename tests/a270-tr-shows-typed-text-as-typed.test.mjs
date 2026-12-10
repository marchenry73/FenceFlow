/* a270: tr() shows a typed name exactly as it was typed.
 *
 * Every page carries its own small tr(key, ...args) that fills each %s in a
 * translated sentence. It used to do args.forEach(a => out = out.replace('%s', a)),
 * which has two faults with text a person typed (a customer, run or company name):
 *
 *   1. A string replacement expands patterns: a name holding "$&" came back as
 *      "%s", and "$'" / "$`" pulled in the rest of the sentence.
 *   2. Each argument was substituted into the sentence the previous one had
 *      already changed, so a name holding "%s" swallowed the NEXT argument
 *      and left a bare %s where that one belonged.
 *
 * Now each copy fills the holes in one pass with a replacer function. This
 * test pulls every copy out of its page and runs it (no DOM, no network),
 * and a positive control runs the same cases against the old body to prove
 * they catch it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const PAGES = [
  'website/js/i18n.mjs',
  'website/admin.html',
  'website/index.html',
  'website/lead.html',
  'website/privacy.html',
  'website/quote.html',
  'website/terms.html',
  'website/welcome.html',
];

function grabTr(src, file) {
  const start = src.search(/(?:^|\n)\s*(?:export\s+)?function tr\(key\)\s*\{/);
  assert.ok(start >= 0, file + ': no function tr(key) found');
  const open = src.indexOf('{', src.indexOf('function tr(key)', start));
  let depth = 0;
  for (let j = open; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) {
      return src.slice(src.indexOf('function tr(key)', start), j + 1);
    }
  }
  throw new Error(file + ': unbalanced tr()');
}

const TABLE = {
  en: {
    hi: 'Hi %s!',
    two: 'Send %s to %s',
    onlyEn: 'English only: %s',
    none: 'No holes here',
  },
  es: { hi: '¡Hola %s!', two: 'Enviar %s a %s' },
};

/* Builds a callable tr from a function body. The pages name their table
   either L or TL, so both are bound to the same object. */
function build(fnSrc, lang = 'en') {
  return new Function('L', 'TL', 'LANG', fnSrc + '\nreturn tr;')(TABLE, TABLE, lang);
}

function checkCases(tr, trEs) {
  assert.equal(tr('hi', 'Ann'), 'Hi Ann!');
  assert.equal(tr('hi', 'A $& B'), 'Hi A $& B!', '"$&" in a name must not expand');
  assert.equal(tr('hi', "O$'Neil"), "Hi O$'Neil!", '"$\'" in a name must not expand');
  assert.equal(tr('hi', 'x$`y'), 'Hi x$`y!', '"$`" in a name must not expand');
  assert.equal(tr('hi', 'Cash $$'), 'Hi Cash $$!', '"$$" must not collapse to "$"');
  assert.equal(tr('two', '50%s off', 'Bob'), 'Send 50%s off to Bob',
    'a name holding %s must not swallow the next argument');
  assert.equal(tr('two', 'quote'), 'Send quote to %s', 'a hole with no argument stays');
  assert.equal(tr('hi', 'Ann', 'extra'), 'Hi Ann!', 'extra arguments are ignored');
  assert.equal(tr('hi', 3), 'Hi 3!', 'numbers are written as text');
  assert.equal(tr('none', 'x'), 'No holes here');
  assert.equal(tr('missing'), '', 'an unknown key reads as empty');
  assert.equal(trEs('two', 'A $& B', 'Bob'), 'Enviar A $& B a Bob');
  assert.equal(trEs('onlyEn', '$&'), 'English only: $&', 'falls back to English, still literal');
}

for (const file of PAGES) {
  test(file + ': tr() fills each %s with the argument exactly as given', () => {
    const fnSrc = grabTr(readFileSync(file, 'utf8'), file);
    checkCases(build(fnSrc, 'en'), build(fnSrc, 'es'));
  });
}

test('no page still substitutes with a one-at-a-time string replace', () => {
  for (const file of PAGES) {
    const fnSrc = grabTr(readFileSync(file, 'utf8'), file);
    assert.ok(!/\.replace\(\s*['"]%s['"]/.test(fnSrc), file + ' still uses replace(\'%s\', a)');
  }
});

test('positive control: the old body fails these cases', () => {
  const OLD = "function tr(key) {\n  const args = [].slice.call(arguments, 1);\n"
    + "  let out = (L[LANG] && L[LANG][key]) || L.en[key] || '';\n"
    + "  args.forEach(a => { out = out.replace('%s', a); });\n  return out;\n}";
  assert.throws(() => checkCases(build(OLD, 'en'), build(OLD, 'es')));
  const old = build(OLD, 'en');
  assert.equal(old('hi', 'A $& B'), 'Hi A %s B!', 'the old body expanded "$&"');
  assert.equal(old('two', '50%s off', 'Bob'), 'Send 50Bob off to %s', 'the old body let %s swallow');
});
