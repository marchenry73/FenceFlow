/**
 * THE PROOF MUST BE ON THE FIRST SCREEN OF A PHONE.
 *
 * Found by opening the site at 375x812 in a browser and MEASURING, not by
 * reading the source. Before the fix:
 *
 *     header        0 -   65
 *     eyebrow     151
 *     h1          182 - 310   (3 lines)
 *     lede        332 - 493   (6 lines at 19.5px)
 *     buttons     522 - 652   (two, stacked)
 *     note        672 - 744   (3 lines of small grey text)
 *     the drawing 784 ...     <- the fold is at 812
 *     "Line posts 31"        1007
 *
 * So a phone visitor -- most visitors -- met an eyebrow, a headline, a
 * six-line paragraph, two buttons and three lines of note before a single
 * piece of evidence that the product does anything. The one thing that sells
 * it, a traced line turning into a counted parts list, was 195px past the
 * bottom of the screen.
 *
 * After, measured the same way: the drawing starts at 644 and 79% of it is
 * above the fold -- the whole fence outline and the house -- with the tally
 * immediately under it. The tally itself went from 250px stacked to 144px
 * two-up, so its total no longer falls off the panel.
 *
 * WHAT THE FIX WAS NOT. Not a word of copy changed, no button changed, the
 * headline size is untouched, and every rule lives inside the phone-only
 * media query, so the desktop hero is byte-for-byte what it was. This file
 * asserts all three of those, because "we tightened the mobile hero" is the
 * kind of change that quietly becomes "we cut the paragraph" or "we shrank
 * the h1 everywhere".
 *
 * WHY THIS IS A STATIC TEST AND WHAT THAT COSTS
 * ---------------------------------------------
 * Same limit as a234: it reads the stylesheet, it cannot see the page. It
 * cannot tell you the drawing is 79% visible -- only that the rules which
 * made it so are still here, still phone-only, and that the desktop values
 * they were derived from have not moved underneath them. A number in a
 * comment is not a test; the rules are what this guards.
 *
 *   node tests/a240-the-proof-is-on-the-first-screen.test.mjs
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(ROOT, 'website', 'index.html'), 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};

/** Every phone-width media block, brace-matched. index.html has more than
 *  one `@media (max-width:620px)`, so an extractor that finds the first and
 *  stops reports an absence it never looked for -- the same mistake a234
 *  records making. */
function phoneBlocks(src, maxWidth = 700) {
  const out = [];
  for (const hit of src.matchAll(/@media\s*\(max-width:\s*(\d+)px\s*\)\s*\{/g)) {
    if (Number(hit[1]) > maxWidth) continue;
    let i = hit.index + hit[0].length, depth = 1;
    while (i < src.length && depth > 0) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}') depth--;
      i++;
    }
    out.push(src.slice(hit.index + hit[0].length, i - 1));
  }
  return out;
}

const PHONE = phoneBlocks(html).join('\n');

// The stylesheet with every phone block cut out of it: what a desktop
// browser is left with. A rule found in here is a rule that reaches desktop.
let DESKTOP = html;
for (const b of phoneBlocks(html)) DESKTOP = DESKTOP.replace(b, '');

// Comments are not rules. A must-not-contain check that reads prose is a
// mistake this project has made before, in both directions.
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const PHONE_CSS = strip(PHONE);
const DESKTOP_CSS = strip(DESKTOP);

ok('there is a phone-width block to read at all', PHONE_CSS.length > 200,
   `found ${PHONE_CSS.length} characters of phone-only CSS`);

// ------------------------------------------------- the tightening is there

const RULES = [
  ['the hero loses its tall top padding on a phone', /\.hero\s*\{[^}]*padding:\s*(\d+)px/,
   (m) => Number(m[1]) <= 40, 'padding-top is ${1}px; it must be 40 or less, or the drawing goes back below the fold'],
  ['the hero column gap is tightened', /\.hero\s+\.wrap\s*\{[^}]*gap:\s*(\d+)px/,
   (m) => Number(m[1]) <= 28, 'gap is ${1}px'],
  ['the lede is set smaller on a phone', /\.hero\s+\.lede\s*\{[^}]*font-size:\s*([\d.]+)px/,
   (m) => Number(m[1]) <= 18, 'lede is ${1}px'],
  ['the note is set smaller on a phone', /\.hero-note\s*\{[^}]*font-size:\s*([\d.]+)px/,
   (m) => Number(m[1]) <= 14, 'note is ${1}px'],
  ['the drawing panel loses padding', /\.draw\s*\{[^}]*padding:\s*(\d+)px/,
   (m) => Number(m[1]) <= 16, 'draw padding is ${1}px'],
];

for (const [name, re, test, msg] of RULES) {
  const m = PHONE_CSS.match(re);
  ok(name, Boolean(m) && test(m),
     m ? msg.replace('${1}', m[1]) : 'no such rule in any phone-width block');
}

// The tally stacking to one column is what made it 250px tall. Two columns
// is the fix, and "1fr" alone is what it must NOT be.
const tallyPhone = PHONE_CSS.match(/\.tally\s*\{[^}]*grid-template-columns:\s*([^;}]+)/);
ok('the tally stays two columns on a phone', Boolean(tallyPhone) &&
   /1fr\s+1fr/.test(tallyPhone[1]),
   tallyPhone ? `phone tally columns are "${tallyPhone[1].trim()}" -- stacked, it stands 250px tall and carries its own total off the panel`
              : 'no .tally grid-template-columns rule in any phone block');

// ------------------------------------------------------ desktop is untouched

ok('the desktop hero keeps its full padding',
   /\.hero\s*\{[^}]*padding:\s*86px 0 96px/.test(DESKTOP_CSS),
   'the desktop hero padding is not 86px 0 96px any more -- the phone fix leaked out of its media query');

ok('the desktop hero keeps its 56px column gap',
   /\.hero\s+\.wrap\s*\{[^}]*gap:\s*56px/.test(DESKTOP_CSS),
   'the desktop .hero .wrap gap changed');

ok('the desktop lede keeps its size',
   /\.hero\s+\.lede\s*\{[^}]*font-size:\s*19\.5px/.test(DESKTOP_CSS),
   'the desktop lede is no longer 19.5px');

ok('the headline size is not touched by the phone block',
   !/\.hero\s+h1\s*\{[^}]*font-size/.test(PHONE_CSS),
   'a phone-width block now sets .hero h1 font-size. The headline is the one ' +
   'thing the brand recommendation singles out as working at phone width; ' +
   'buy the space somewhere else.');

// ------------------------------------------------------------ copy is untouched

const lede = html.match(/<p class="lede" data-t="heroLede">([\s\S]*?)<\/p>/);
const ledeText = lede ? lede[1].replace(/\s+/g, ' ').trim() : '';
const ledeHash = createHash('sha256').update(ledeText).digest('hex').slice(0, 8);
ok('the hero paragraph is the same words', ledeHash === 'dbd9e9e5',
   `the lede now hashes ${ledeHash}, not dbd9e9e5. Shortening the copy is a ` +
   `legitimate change and it is NOT what this fix was; if the words moved, ` +
   `re-measure the fold and update this hash deliberately.`);

const ctaBlock = html.match(/<div class="hero-cta">([\s\S]*?)<\/div>/);
const ctaHash = createHash('sha256')
  .update(ctaBlock ? ctaBlock[1].replace(/\s+/g, ' ').trim() : '')
  .digest('hex').slice(0, 8);
ok('both hero buttons are the same two buttons', ctaHash === '1f9af974',
   `the hero CTA block now hashes ${ctaHash}, not 1f9af974`);

// ---------------------------------------------------------- probe has teeth
//
// Every check above is a "the rule is present" check, and those pass happily
// against a file they never found the rule in if the extractor is broken.
// Two controls: the phone block must contain something only it has, and the
// desktop slice must NOT contain it.
ok('the phone/desktop split works (a phone-only rule is in the phone slice)',
   /nav a:not\(\.btn-line\)/.test(PHONE_CSS),
   'the known phone-only rule from a234 is missing from the phone slice, so ' +
   'the extractor is broken and every check above proved nothing');
ok('the phone/desktop split works (that rule is NOT in the desktop slice)',
   !/nav a:not\(\.btn-line\)/.test(DESKTOP_CSS),
   'the phone-only rule appears in the desktop slice too, so "desktop is ' +
   'untouched" above was never actually asked');

console.log(`\n  ${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
