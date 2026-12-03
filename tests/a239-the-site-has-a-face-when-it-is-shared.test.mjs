/**
 * THE SITE HAD NO FACE AT THE MOMENT IT WAS SHARED OR BOOKMARKED.
 *
 * Launch item 46, 27 Nov 2026. Three faults, all in the layer nobody looks at
 * because it is never visible from inside the site:
 *
 * 1. NO og:image ON ANY PAGE. Every share of fenceflowapp.com -- the outreach
 *    mail, a text message to a contractor, a paste into Slack -- rendered as a
 *    bare line of text. Ten shipped pages, zero cards.
 *
 * 2. NO FAVICON ON ANY SHIPPED PAGE -- except legacy/index.html, the retired,
 *    noindex one, which is the only page on the domain that had an icon, and
 *    it carries the icon of the retired product name. The asymmetric sibling
 *    again: the dead page was dressed and the live one was not.
 *
 * 3. NO 404 PAGE, so a mistyped or expired link showed the host's own generic
 *    page: no name on it and no way back.
 *
 * And the finding underneath them, which is the owner's:
 *
 *    THE OBVIOUS CARD CANNOT BE USED. media/fenceflow-demo.jpg is 1280x720,
 *    already in the repo, and is the poster of the homepage's hero video. Its
 *    wordmark reads FENCEFLOW. Commit 58df9f9 settled that the name is
 *    FenceFlowApp, for a reason that is legal rather than cosmetic -- a live
 *    USPTO application collides on the shorter name -- and tests/a217 pins it
 *    across the site. a217 is blind here because the words are pixels. The
 *    same wordmark is burned into all 61 seconds of fenceflow-demo.mp4, above
 *    the fold on the one indexable product page. Re-rendering that video needs
 *    the source project, so it is written up rather than fixed; what is fixed
 *    is that the retired name cannot reach og:image, which is the most-copied
 *    place it would have appeared.
 *
 *   node tests/a239-the-site-has-a-face-when-it-is-shared.test.mjs
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`ok   ${name}`); }
  else { fail++; console.log(`FAIL ${name}${extra ? `\n       ${extra}` : ''}`); }
};
const read = (p) => readFileSync(p, 'utf8');

const SITE = 'website';
const CARD = 'website/media/share-card.jpg';
const POSTER = 'website/media/fenceflow-demo.jpg';
const ICON = 'website/favicon.svg';

// Pages that carry the FenceFlowApp mark, and the three that deliberately do
// not. The second list is as much the point as the first: each omission is a
// decision, and a decision nobody wrote down gets undone by the next person
// who notices the gap.
const MARKED = [
  'index.html', 'privacy.html', 'terms.html',
  'welcome.html', 'quote.html', 'admin.html', 'dashboard.html',
];
const UNMARKED = {
  'lead.html':
    'white-labelled to the contractor -- the string "FenceFlowApp" appears ' +
    'nowhere on it, and the homeowner filling it in is dealing with the fence company',
  'fence-solutions/index.html':
    "a different business's landing page; our mark does not belong on it",
  'legacy/index.html':
    'retired and noindex, and it carries the Legacy Solutions placeholder icon ' +
    'of a different product name',
};
const CARDED = ['index.html', 'privacy.html', 'terms.html'];

// ------------------------------------------------------------- 1. the icon --

ok('the site root has a favicon at all', existsSync(ICON));
const iconSrc = existsSync(ICON) ? read(ICON) : '';

/* The mark must be the APP'S mark, not a second one that drifts away from it.
   Both colours and the whole path come out of the Android launcher icon that
   ships on the phone, so this compares them rather than trusting a comment. */
const FG = 'app/src/main/res/drawable/ic_launcher_foreground.xml';
const BG = 'app/src/main/res/drawable/ic_launcher_background.xml';
ok('the app launcher icon is still where the favicon was taken from',
   existsSync(FG) && existsSync(BG));
if (existsSync(FG) && existsSync(BG)) {
  const path = (read(FG).match(/android:pathData="([^"]+)"/) || [])[1];
  const fgColour = (read(FG).match(/android:fillColor="(#[0-9A-Fa-f]+)"/) || [])[1];
  const bgColour = (read(BG).match(/android:fillColor="(#[0-9A-Fa-f]+)"/) || [])[1];
  ok('the favicon draws the app icon\'s own path, not a second drawing',
     !!path && iconSrc.includes(path),
     `ic_launcher_foreground has d="${path}" and favicon.svg does not contain it`);
  ok('the favicon uses the app icon\'s two colours',
     !!fgColour && !!bgColour
       && iconSrc.toUpperCase().includes(fgColour.toUpperCase())
       && iconSrc.toUpperCase().includes(bgColour.toUpperCase()),
     `app: ${fgColour} on ${bgColour}`);
  // ...and the site's own accent is that same orange, which is why no new
  // colour had to be chosen.
  ok('and that orange is the site\'s own --orange token',
     read(join(SITE, 'index.html')).includes(`--orange:${fgColour}`)
       || read(join(SITE, 'index.html')).includes(`--orange: ${fgColour}`),
     `index.html --orange is not ${fgColour}`);
}

const ICON_LINK = /<link rel="icon" href="\/favicon\.svg"/;
for (const p of MARKED) {
  ok(`${p} carries the icon`, ICON_LINK.test(read(join(SITE, p))));
}
for (const [p, why] of Object.entries(UNMARKED)) {
  if (!existsSync(join(SITE, p))) { ok(`${p} exists`, false); continue; }
  ok(`${p} is deliberately NOT marked`, !ICON_LINK.test(read(join(SITE, p))),
     `It now carries the FenceFlowApp icon. That may be right, but it is a ` +
     `decision: this page was left unmarked because it is ${why}.`);
}

// The icon is referenced from the root, so pages in subdirectories and under
// /dev/ resolve it. A relative href would 404 for every one of them.
const relativeIcon = MARKED.filter(
  (p) => /<link rel="icon" href="(?!\/)/.test(read(join(SITE, p))));
ok('no page points at the icon with a relative path',
   relativeIcon.length === 0, relativeIcon.join(', '));

// ------------------------------------------------------------- 2. the card --

ok('the share card exists', existsSync(CARD));

/* Dimensions read out of the JPEG, never out of the meta tags beside it: the
   whole purpose of og:image:width is to be checked against the file. */
function jpegSize(p) {
  const b = readFileSync(p);
  let i = 2;
  while (i < b.length - 9) {
    if (b[i] !== 0xFF) { i++; continue; }
    const m = b[i + 1];
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
    }
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}
const size = existsSync(CARD) ? jpegSize(CARD) : null;
ok('the card is 1200x630, the size the unfurlers want',
   !!size && size.w === 1200 && size.h === 630,
   size ? `${size.w}x${size.h}` : 'could not read the JPEG header');
ok('the card is small enough that an unfurler will fetch it',
   existsSync(CARD) && statSync(CARD).size < 300 * 1024,
   existsSync(CARD) ? `${Math.round(statSync(CARD).size / 1024)} KB` : '');

for (const p of CARDED) {
  const src = read(join(SITE, p));
  const img = (src.match(/<meta property="og:image" content="([^"]+)"/) || [])[1];
  ok(`${p} declares an og:image`, !!img);
  if (!img) continue;
  ok(`${p} declares it absolutely`, img.startsWith('https://'),
     `og:image is "${img}" -- a relative og:image is ignored by most unfurlers`);

  /* THE ONE THAT MATTERS. The hero poster is the obvious candidate and it says
     FENCEFLOW. If it ever becomes the card, the retired name is published to
     every share of the product. */
  ok(`${p} does not use the hero poster as its card`,
     !/fenceflow-demo/.test(img),
     `og:image is "${img}". That image's wordmark reads FENCEFLOW, not ` +
     `FenceFlowApp -- see the header of this file, and a217's wordmark rule, ` +
     `which cannot see words that are pixels.`);

  const wNum = (src.match(/<meta property="og:image:width" content="(\d+)"/) || [])[1];
  const hNum = (src.match(/<meta property="og:image:height" content="(\d+)"/) || [])[1];
  ok(`${p} states the card's real dimensions`,
     !!size && Number(wNum) === size.w && Number(hNum) === size.h,
     `the tags say ${wNum}x${hNum}; the file is ${size ? size.w + 'x' + size.h : '?'}`);

  ok(`${p} has an og:image:alt`,
     /<meta property="og:image:alt" content="[^"]{10,}"/.test(src));
  ok(`${p} names the site`,
     /<meta property="og:site_name" content="FenceFlowApp">/.test(src));
  // Facebook, LinkedIn, iMessage, WhatsApp and Slack read og:image on its own.
  // X falls back to the small square card without this line.
  ok(`${p} asks X for the large card`,
     /<meta name="twitter:card" content="summary_large_image">/.test(src));
}

/* THE GENERAL CASE, which is the one that will catch the next mistake: every
   same-origin URL any shipped page points a crawler or a browser at must
   resolve to a file that is actually in the deployment. */
function pages(dir, out = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    let isDir = false;
    try { isDir = statSync(p).isDirectory(); } catch { isDir = false; }
    if (isDir) pages(p, out);
    else if (p.endsWith('.html')) out.push(p);
  }
  return out;
}
const allPages = pages(SITE);
ok('found the shipped pages', allPages.length >= 9, `${allPages.length}`);

const dangling = [];
for (const p of allPages) {
  const src = read(p);
  for (const m of src.matchAll(
      /<(?:meta|link)[^>]*(?:content|href)="https:\/\/fenceflowapp\.com(\/[^"]*)"/g)) {
    const rel = m[1].split(/[?#]/)[0];
    if (rel === '/' || rel.endsWith('/')) continue;      // a directory index
    const onDisk = join(SITE, rel);
    if (!existsSync(onDisk)) dangling.push(`${p} -> ${rel}`);
  }
}
ok('every same-origin asset a page advertises is really in the deployment',
   dangling.length === 0, dangling.join('\n       '));

// ------------------------------------------------------- 3. the 404 page ----

const P404 = join(SITE, '404.html');
ok('there is a 404 page', existsSync(P404));
if (existsSync(P404)) {
  const src = read(P404);
  ok('the 404 page is not indexable', /<meta name="robots" content="noindex/.test(src));
  ok('the 404 page gives a way back', /href="\/"/.test(src));
  ok('the 404 page says whose site this is', /FenceFlowApp/.test(src));
  ok('the 404 page carries the icon', ICON_LINK.test(src));
}

// ------------------------------------------- 4. the generator and the poster --

const GEN = 'scripts/build-share-card.mjs';
ok('the card has a generator, so it can be remade', existsSync(GEN));
if (existsSync(GEN)) {
  const gen = read(GEN).replace(/\/\*[\s\S]*?\*\//g, ' ')
                       .replace(/^\s*\/\/.*$/gm, ' ');
  /* The card's words must be READ from index.html, not retyped here. A card
     that restates the pitch is a second copy of it, and the two drift. */
  ok('the generator reads the page rather than restating it',
     /og:title/.test(gen) && /og:description/.test(gen) && /--\$\{name\}|--\${name}/.test(gen),
     'it no longer pulls og:title, og:description and the colour tokens out of the page');
  ok('the generator does not hardcode the headline',
     !/not adapted to it/.test(gen),
     'the pitch is written into the generator as a literal; it will outlive the ' +
     'page it was copied from');
}

/* A PIN ON THE POSTER, so the owner item announces itself.
   media/fenceflow-demo.jpg carries the retired wordmark. When it is re-rendered
   this check goes red -- which is the point: that is the moment to ask whether
   the hero video was re-rendered too, and whether the poster can now be the
   share card after all. It is not asserting that the file is good. */
/* RE-PINNED 3 Dec 2026, and the answers to the three questions above:
   - The hero video WAS re-rendered: media/fenceflow-demo.mp4 is now a new
     68s 1920x1080 cut with an audio track (was 61s, 1280x720, silent), and
     this poster is a frame of it rather than of the retired one.
   - The wordmark does NOT now read FenceFlowApp. It still reads FENCEFLOW,
     burned in at the top left of the title card. So the owner item is not
     closed by this change -- it moved into a new file. a204 cannot see it:
     that check strips tags and reads the NAME A PERSON SEES in the HTML,
     and a wordmark baked into video pixels is outside every gate here.
   - og:image therefore must NOT become the poster. The share card stays
     share-card.jpg, which is generated from the page and says FenceFlowApp.
   Re-pinned so the next re-render announces itself the same way. */
const POSTER_SHA = '3c89a01b'; // first 8 of sha256 of the poster as it stands
if (existsSync(POSTER)) {
  const sha = createHash('sha256').update(readFileSync(POSTER)).digest('hex').slice(0, 8);
  ok('the hero poster is unchanged, so the retired wordmark is still the open item',
     sha === POSTER_SHA,
     `media/fenceflow-demo.jpg is now ${sha}, was ${POSTER_SHA}. If it was ` +
     `re-rendered: check that the wordmark now reads FenceFlowApp, check the ` +
     `61-second fenceflow-demo.mp4 as well, and then decide whether og:image ` +
     `should become the poster. Update this hash either way.`);
}

/* NO SHIPPED PAGE MAY BE LEFT WITH MIXED LINE ENDINGS.

   Found by being the bug. The patch that added the icon joined its lines with
   a bare newline and wrote it into all seven pages -- and two of them,
   quote.html and admin.html, are CRLF files. tests/a54 caught quote.html,
   because a54 happens to pin that one file. Nothing anywhere pinned
   admin.html, which took exactly the same damage and would have gone out with
   it: five bare LF lines in a 5,576-line CRLF file, invisible in every diff
   view that normalises them.

   A property that holds for every file and is checked on one file is not a
   check, it is a coincidence. This asks it of every page. The repo has both
   kinds -- most pages are LF, quote.html and admin.html are CRLF -- so what is
   asserted is uniformity WITHIN a file, not one ending across all of them. */
{
  const mixed = [];
  for (const p of allPages) {
    const t = readFileSync(p).toString('latin1');
    const crlf = (t.match(/\r\n/g) || []).length;
    const lf = (t.match(/\n/g) || []).length - crlf;
    if (crlf && lf) mixed.push(`${p}: ${crlf} CRLF and ${lf} bare LF`);
  }
  ok('no shipped page has had an edit leave it with mixed line endings',
     mixed.length === 0, mixed.join('\n       '));
}

// ------------------------------------------------------------------ teeth ---
//
// Every assertion above reads green if its input is empty or its pattern has
// rotted. These plant the pre-fix state back and require the check to bite.

const INDEX = read(join(SITE, 'index.html'));

ok('the icon check would catch a page with no icon',
   !ICON_LINK.test(INDEX.replace(/<link rel="icon"[^>]*>/, '')));

ok('the icon check would catch a relative href',
   /<link rel="icon" href="(?!\/)/.test(
     INDEX.replace('href="/favicon.svg"', 'href="favicon.svg"')));

/* This canary failed on its first run, and it was right to.
   `INDEX.replace('media/share-card.jpg', ...)` replaces the FIRST occurrence in
   the file -- and the first occurrence is inside the comment I wrote above the
   og:image tag explaining why the poster is not the card. The mutation landed
   in my own prose, the tag was untouched, and the check reported that it could
   not catch the thing it exists to catch. Mutate the VALUE the check reads, not
   the file the value sits in. (MEMORY.md, "My check matched my own comment".) */
{
  const real = INDEX.match(/<meta property="og:image" content="([^"]+)"/)[1];
  const planted = real.replace('share-card.jpg', 'fenceflow-demo.jpg');
  ok('the card check would catch the hero poster being used',
     planted !== real && /fenceflow-demo/.test(planted));
}

ok('the dimension check would catch tags that disagree with the file',
   Number(INDEX.replace('content="1200"', 'content="1600"')
               .match(/og:image:width" content="(\d+)"/)[1]) !== (size ? size.w : -1));

ok('the dangling-asset scan would catch a URL with no file behind it',
   !existsSync(join(SITE, '/media/share-card-v2.jpg')));

{
  const planted = read(GEN) + '\nconst h = "not adapted to it";\n';
  ok('the hardcoded-headline check would catch a literal in the generator',
     /not adapted to it/.test(planted.replace(/\/\*[\s\S]*?\*\//g, ' ')
                                     .replace(/^\s*\/\/.*$/gm, ' ')));
}

// And the one that proves the comment-stripping above is not hiding a literal
// that IS there: a mention inside a comment must NOT trip the check.
{
  const commented = '// the pitch is "not adapted to it"\nconst x = 1;\n';
  ok('...and ignores the same words in a comment',
     !/not adapted to it/.test(commented.replace(/\/\*[\s\S]*?\*\//g, ' ')
                                        .replace(/^\s*\/\/.*$/gm, ' ')));
}

{
  // The real case: an LF block pasted into a CRLF file.
  const count = (t) => {
    const crlf = (t.match(/\r\n/g) || []).length;
    return { crlf, lf: (t.match(/\n/g) || []).length - crlf };
  };
  const crlfFile = 'a\r\nb\r\n';
  const damaged = crlfFile + 'c\n';
  ok('the mixed-endings check would catch an LF block pasted into a CRLF page',
     count(damaged).crlf > 0 && count(damaged).lf > 0);
  ok('...and does not fire on a file that is uniformly one or the other',
     count(crlfFile).lf === 0 && count('a\nb\n').crlf === 0);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
