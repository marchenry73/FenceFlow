/* THE PUBLIC HOMEPAGE MUST NAME THE THINGS WE ACTUALLY HAVE,
   AND MUST NOT NAME THE STAFF DOOR.
   (website/index.html — the page a contractor lands on.)

   Five capabilities shipped months ago and the marketing page said nothing
   about any of them: seven fence systems counted by their own rules, a crew
   money shield the DATABASE enforces, three complete languages, Cash App and
   Zelle beside the card readers, and supply-yard pull sheets. A product that
   does not say what it does loses to one that says less and shouts it.

   WHY THIS FILE EXISTS AND NOT JUST MORE a241.
   a241 reads dashboard.html — the signed-in office. This reads index.html,
   the page a stranger sees, and the two fail for different reasons.

   THE PART THAT IS NOT A COPY TEST. Sections 4 and 5 below close a hole that
   has been open the whole time: NOTHING anywhere compared index.html's three
   language tables to each other, and nothing checked that a data-t attribute
   in the markup resolves to a key at all.

     tests/office-language-parity.test.mjs reads website/dashboard.html and
     nothing else (line 22). a210 reads quote.html. index.html -- the page with
     the most traffic of the three -- had neither.

   That hole is not theoretical. tr() ends in `|| ''`:

     let out = (L[LANG] && L[LANG][key]) || L.en[key] || '';

   and applyStaticText() then does `el.textContent = tr(k)`. So a data-t whose
   key is missing from the English table does not fall back to the words typed
   in the HTML -- it ERASES them. The element goes blank on load, in every
   language, and the page still renders perfectly otherwise. An empty answer
   reads as good news. This file makes it read as a failure.

   HOW THE CLAIM CHECKS ARE WRITTEN. Each claim is tied to the code that makes
   it true, named in the failure message, so a claim that stops being true
   fails here rather than quietly becoming a lie on a public page:

     seven systems   app/.../data/Entities.kt      enum class FenceType
     money shield    the RLS policies + a11/a181   crew logins get $0
     three languages the L table's own three keys
     Cash App/Zelle  app/.../data/PaymentMethods.kt
     pull sheets     app/.../ui/crew/PullSheetLogic.kt

   Run: node tests/a242-the-homepage-names-what-we-have.test.mjs            */

import { readFileSync, existsSync } from "node:fs";

let pass = 0, fail = 0;
const ok = (name, cond, why) => {
  if (cond) { pass++; console.log(`ok    ${name}`); }
  else { fail++; console.log(`FAIL  ${name}${why ? `\n      ${why}` : ""}`); }
};

const PAGE = "website/index.html";
const page = readFileSync(PAGE, "utf8");

/* The region that holds the three tables, so a check for a word in the COPY
   cannot be satisfied by that same word sitting in a comment above it. */
const stripComments = (t) => t.replace(/<!--[\s\S]*?-->/g, " ")
                              .replace(/\/\*[\s\S]*?\*\//g, " ");
const visible = stripComments(page);

// ------------------------------------------------- 1. the demo video --------

/* `muted` is gone so a click plays the voice track. There is no autoplay on
   this page -- checked here, because removing `muted` WOULD be wrong if there
   were: a page that starts talking unasked is worse than a silent one. */
ok("1a the hero video is not muted",
   /<video controls playsinline/.test(visible) &&
   !/<video[^>]*\bmuted\b/.test(visible),
   "the video still carries muted, so a click plays the new cut's voice track silently");

ok("1b nothing on this page autoplays, which is what makes 1a safe",
   !/\bautoplay\b/.test(visible),
   "an autoplay attribute appeared; with muted removed the page would now " +
   "speak to a reader who did not ask. Put muted back or drop the autoplay.");

ok("1c the poster is the frame that belongs to this cut",
   /poster="media\/fenceflow-demo\.jpg"/.test(visible),
   "the poster was pointed at a file that does not exist in website/media/; " +
   "fenceflow-demo.jpg is a frame of the live 68s cut and its hash is pinned " +
   "in tests/a239");

ok("1d the poster file is actually there",
   existsSync("website/media/fenceflow-demo.jpg"),
   "the poster attribute names a file that is not in the repo");

/* 68 seconds in BOTH places. The static HTML is what a reader with JS off
   sees and what a crawler indexes; the table is what everyone else sees.
   They drifted once already in this very patch. */
ok("1e the running time agrees between the markup and the English table",
   /data-t="demoHead">See FenceFlowApp in 68 seconds</.test(visible) &&
   /demoHead: 'See FenceFlowApp in 68 seconds'/.test(page),
   "one of the two still says 60 seconds, which was the old silent cut");

ok("1f no table still advertises the old running time",
   !/in 60 seconds|en 60 segundos|en 60 secondes/.test(page),
   "a language table still says 60 seconds");

ok("1g the copy no longer tells the reader sound is unnecessary",
   !/no sound needed|sin necesidad de sonido|sans le son/.test(page),
   "the new cut has a voice track; that line was written for the silent one");

/* THE COPY MUST NOT OUTLIVE THE FILE. "68 seconds" and "Sound on" are claims
   about media/fenceflow-demo.mp4, and dropping `muted` only makes sense while
   there is something to hear. So read the file: the mvhd box carries the
   duration and an mp4a sample-entry means there is an AAC track. No ffprobe --
   the suite must run on a machine that has none. */
const MP4 = "website/media/fenceflow-demo.mp4";
if (existsSync(MP4)) {
  const buf = readFileSync(MP4);
  const at = buf.indexOf(Buffer.from("mvhd"));
  let secs = null;
  if (at > 0) {
    const v = buf[at + 4];                       // version
    if (v === 0) {
      const scale = buf.readUInt32BE(at + 4 + 4 + 4 + 4);
      secs = buf.readUInt32BE(at + 4 + 4 + 4 + 4 + 4) / scale;
    } else if (v === 1) {
      const scale = buf.readUInt32BE(at + 4 + 4 + 8 + 8);
      secs = Number(buf.readBigUInt64BE(at + 4 + 4 + 8 + 8 + 4)) / scale;
    }
  }
  ok("1h the mp4 header could be read at all",
     secs !== null && secs > 1,
     `mvhd not parsed (at=${at}, secs=${secs}); 1i and 1j below would pass over anything`);

  ok("1i the video really is the length the page advertises",
     secs !== null && Math.round(secs) === 68,
     `media/fenceflow-demo.mp4 is ${secs === null ? "?" : secs.toFixed(1)}s and ` +
     `the page says 68 seconds, in all three languages. Re-cut? Update the ` +
     `demoHead key in en/es/fr and the <h2> in the markup together.`);

  ok("1j the video really has a sound track, which is why muted was dropped",
     buf.includes(Buffer.from("mp4a")),
     "no AAC sample entry in the file. Without audio, 'Sound on' is a lie and " +
     "`muted` should go back on the <video> -- see 1a.");
}

// --------------------------------------- 2. the five things we have ---------

/* The markup ONLY -- everything above `const L = {`. Searching the whole page
   would let a claim be satisfied by the words sitting in a translation table
   for a tile that had been deleted, which is exactly what the canary caught:
   every claim string appears twice, once in the tile and once in the en table.
   Both must hold, and for different reasons: the tile is the markup a reader
   with JS off and a crawler see, the key is what everyone else gets. */
const markupEnd = page.indexOf("\nconst L = {");
ok("2a the markup and the tables can be told apart",
   markupEnd > 1000, `const L = { not found (at ${markupEnd})`);
const markup = stripComments(page.slice(0, markupEnd));

const claims = [
  ["seven fence systems", "h1Systems", "pSystems",
   /Vinyl, wood, chain link, aluminum, ornamental iron, split rail and composite/,
   "app/src/main/java/com/fenceestimator/app/data/Entities.kt declares " +
   "FenceType with exactly these seven (plus UNIVERSAL, which is not a system)"],
  ["the crew money shield, named as the database's doing", "h1MoneyShield", "pMoneyShield",
   /database itself refuses to hand those columns to a crew login/,
   "the shield is RLS, not UI -- a11 and a181 prove a crew login reads $0. " +
   "Saying only 'hidden on crew phones' undersells it to the one buyer who " +
   "cares, and saying the app hides it would be false"],
  ["three whole languages, not a translated menu", "h1Languages", "pLanguages",
   /not a translated menu over an\s+English app/,
   "the L table in this page and in dashboard.html both carry en/es/fr"],
  ["Cash App and Zelle beside the cards", "h1CardsDeposits", "pCardsDeposits",
   /Cash App tag, Zelle/,
   "app/src/main/java/com/fenceestimator/app/data/PaymentMethods.kt carries them"],
  ["supply-yard pull sheets", "h1PullSheet", "pPullSheet",
   /grouped the way the supply yard stacks it/,
   "app/src/main/java/com/fenceestimator/app/ui/crew/PullSheetLogic.kt"],
];
for (const [name, head, body, re, why] of claims) {
  ok(`2 there is a tile for: ${name}`,
     markup.includes(`data-t="${head}"`) && markup.includes(`data-t="${body}"`),
     `the tile is gone from the markup (wanted data-t="${head}" and ` +
     `data-t="${body}"). It is real: ${why}`);
  ok(`2 the English words say: ${name}`,
     re.test(page.slice(markupEnd)),
     `the en table no longer carries the claim, so the tile renders something ` +
     `else. It is real: ${why}`);
}

/* The claims must be true, so the code they point at must still be there.
   A marketing line outliving its feature is the failure this catches. */
const FENCE_TYPES = "app/src/main/java/com/fenceestimator/app/data/Entities.kt";
if (existsSync(FENCE_TYPES)) {
  const e = readFileSync(FENCE_TYPES, "utf8");
  const m = e.match(/enum class FenceType\s*\{([^}]*)\}/);
  const names = m ? m[1].split(",").map(s => s.trim()).filter(Boolean) : [];
  const real = names.filter(n => n !== "UNIVERSAL");
  ok("2f the seven the page lists are the seven the engine has",
     real.length === 7 &&
     ["VINYL", "WOOD", "CHAIN_LINK", "ALUMINUM", "ORNAMENTAL_IRON",
      "SPLIT_RAIL", "COMPOSITE"].every(n => real.includes(n)),
     `FenceType now holds [${real.join(", ")}]. The homepage says seven and ` +
     `names them; change the copy and this check together.`);
}
ok("2g the pull sheet the page promises exists",
   existsSync("app/src/main/java/com/fenceestimator/app/ui/crew/PullSheetLogic.kt"),
   "the page advertises a pull sheet and the logic for it is gone");
ok("2h the alternative payment methods the page promises exist",
   existsSync("app/src/main/java/com/fenceestimator/app/data/PaymentMethods.kt") &&
   /cash\s*app|cashapp/i.test(readFileSync(
     "app/src/main/java/com/fenceestimator/app/data/PaymentMethods.kt", "utf8")) &&
   /zelle/i.test(readFileSync(
     "app/src/main/java/com/fenceestimator/app/data/PaymentMethods.kt", "utf8")),
   "the page names Cash App and Zelle and PaymentMethods.kt no longer does");

/* The plan lists have to carry them too -- a buyer comparing tiers reads the
   list, not the tiles. These are NOT plan-gated features (payment methods are
   gated on canEdit(), languages and systems on nothing), so they belong in
   Solo; the two that are about having a crew belong in Crew. */
ok("2i the Solo list names the systems and the languages",
   /liSolo8">All seven fence systems/.test(visible) &&
   /liSolo9">English, Español and Français/.test(visible),
   "Solo gets both -- neither is plan-gated anywhere in the code");
ok("2j the Crew list names the shield and the pull sheet",
   /liCrew8">\$0 pricing on crew phones/.test(visible) &&
   /liCrew9">Supply-yard pull sheets/.test(visible),
   "these two need a crew, so they are the Crew tier's own lines");

// ------------------------------------------- 3. the staff door is unlisted --

ok("3a the public page no longer links the platform console",
   !/href="admin\.html"/.test(visible),
   "admin.html is where FenceFlowApp staff look at other people's companies. " +
   "A link to it on the marketing page is an invitation to try the handle.");

/* The page itself is untouched. Removing the SIGN is not removing the DOOR,
   and a check that confused the two would hide a real deletion. */
ok("3b the console page itself is still there and still a page",
   existsSync("website/admin.html") &&
   readFileSync("website/admin.html", "utf8").includes("<html"),
   "this change was supposed to remove one anchor, not the page");

// ------------------------- 4. THE HOLE: index.html key-set parity -----------

/* Lift the three tables out of `const L = { en: {...}, es: {...}, fr: {...} }`
   by brace-matching, because a regex cannot: the values contain braces and
   apostrophes, and the tables are 150 lines each. */
function tableKeys(src, lang) {
  const at = src.indexOf(`\n  ${lang}: {`);
  if (at < 0) return null;
  let i = src.indexOf("{", at), depth = 0, end = -1;
  for (let j = i; j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}") { depth--; if (depth === 0) { end = j; break; } }
  }
  if (end < 0) return null;
  const body = src.slice(i + 1, end);
  /* A key is `name:` at a position that is not inside a quoted value. Walk the
     body tracking the quote state rather than regexing, so an apostrophe in
     "l'acompte" or a colon in "Notifications : 3" cannot invent a key. */
  const keys = new Set();
  let q = null, tokStart = -1;
  for (let j = 0; j < body.length; j++) {
    const c = body[j];
    if (q) { if (c === "\\") j++; else if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === "`") { q = c; tokStart = -1; continue; }
    if (/[A-Za-z0-9_$]/.test(c)) { if (tokStart < 0) tokStart = j; continue; }
    if (c === ":" && tokStart >= 0) keys.add(body.slice(tokStart, j));
    tokStart = -1;
  }
  return keys;
}

const en = tableKeys(page, "en");
const es = tableKeys(page, "es");
const fr = tableKeys(page, "fr");

ok("4a all three language tables are found",
   en && es && fr && en.size > 100,
   `en=${en?.size} es=${es?.size} fr=${fr?.size} -- the extractor lost a table`);

/* THE EXTRACTOR MUST BE PROVED, or this whole section is an empty sweep that
   reads as clean. Two keys that are known to be in the tables, one of them
   added by this very change, and one word that is a VALUE and must not be
   mistaken for a key. */
if (en) {
  ok("4b the extractor actually finds keys (and not words inside values)",
     en.has("demoHead") && en.has("h1MoneyShield") && en.has("footPrivacy") &&
     !en.has("seconds") && !en.has("FenceFlowApp"),
     "the key walker is wrong, so 4c-4d would pass over anything");
}

if (en && es && fr) {
  const missing = (a, b, an, bn) =>
    [...a].filter(k => !b.has(k)).map(k => `${bn} lacks ${k}`);
  const gaps = [
    ...missing(en, es, "en", "es"), ...missing(en, fr, "en", "fr"),
    ...missing(es, en, "es", "en"), ...missing(fr, en, "fr", "en"),
  ];
  ok("4c the three tables carry the same keys",
     gaps.length === 0,
     gaps.slice(0, 12).join("; ") + (gaps.length > 12 ? ` (+${gaps.length - 12} more)` : ""));
}

// --------------------- 5. every data-t resolves, or it blanks the element ---

if (en) {
  const used = [...page.matchAll(/data-t="([^"]+)"/g)].map(m => m[1]);
  ok("5a there are data-t attributes to check",
     used.length > 50, `found ${used.length}`);

  const orphans = [...new Set(used)].filter(k => !en.has(k));
  ok("5b every data-t in the markup has an English key",
     orphans.length === 0,
     `tr() ends in || '' and applyStaticText() assigns textContent, so each of ` +
     `these ERASES its element's words on load, in every language: ` +
     orphans.join(", "));

  /* The other direction is not a failure -- tr('x') is called from script for
     keys with no data-t -- but a key used NOWHERE is dead weight, and the one
     this change deliberately kept needs saying out loud. */
  ok("5c footStaff is kept in the tables even though its link is gone",
     en.has("footStaff"),
     "the key was deleted along with the anchor. Deleting it is a separate " +
     "change in three tables; this one was about the link.");
}

// ------------- 7. THE MARKUP AND THE ENGLISH TABLE SAY THE SAME THING ------

/* THIS SECTION IS HERE BECAUSE IT CAUGHT ME TWICE IN ONE PATCH.

   The tiles' markup was rewritten for Cash App and Zelle, and for "Cash,
   check, Cash App and Zelle" in the Solo list -- and the en/es/fr values for
   h1CardsDeposits, pCardsDeposits and liSolo6 were left as they were. The page
   looked right in the file and in a diff. It would have looked right for about
   one frame in a browser, because applyStaticText() then assigns
   el.textContent = tr(k) to every data-t element and puts the OLD words back.

   So the new wording was real only until the page finished loading, and the
   only reader who would ever have seen it is one with JavaScript off. Neither
   reading the patch nor eyeballing the diff finds that; comparing the two
   sources does.

   The check is general: for every data-t element that has text typed between
   its tags, the markup text must equal the English value. One of them is what
   a crawler and a JS-off reader see and the other is what everyone else sees;
   when they differ the page has two different pitches and nobody chose which. */

if (en) {
  /* Values again, but as STRINGS this time, so pull them with one pass over
     the same brace-matched en body rather than re-finding it. */
  const at = page.indexOf("\n  en: {");
  let i = page.indexOf("{", at), depth = 0, end = -1;
  for (let j = i; j < page.length; j++) {
    if (page[j] === "{") depth++;
    else if (page[j] === "}") { depth--; if (depth === 0) { end = j; break; } }
  }
  const body = page.slice(i + 1, end);
  const vals = {};
  const vre = /([A-Za-z0-9_$]+):\s*'((?:[^'\\]|\\.)*)'/g;
  let v;
  while ((v = vre.exec(body))) vals[v[1]] = v[2].replace(/\\'/g, "'");

  const norm = (s) => s.replace(/&amp;/g, "&").replace(/&mdash;/g, "—")
                       .replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

  const elRe = /<(?:h1|h2|h3|h4|p|li|span|div|a|button)([^>]*)data-t="([^"]+)"([^>]*)>([^<]*)</g;
  const drift = [];
  let compared = 0, el;
  while ((el = elRe.exec(markup))) {
    const k = el[2], text = norm(el[4]);
    if (!text || !(k in vals)) continue;   // empty element: nothing to drift
    compared++;
    if (text !== norm(vals[k])) {
      drift.push(`${k}: markup "${text.slice(0, 55)}" vs en "${norm(vals[k]).slice(0, 55)}"`);
    }
  }

  /* The sweep must be seen to have swept. A value extractor that quietly
     matched nothing would report zero drift over zero elements, and zero
     reads exactly like clean. */
  ok("7a the comparison actually ran over the page's text",
     compared > 100 && Object.keys(vals).length > 100,
     `compared ${compared} elements against ${Object.keys(vals).length} keys ` +
     `-- the extractor is matching almost nothing, so 7b cannot fail`);

  ok("7b the words in the markup are the words in the English table",
     drift.length === 0,
     "applyStaticText() overwrites the markup with the table on load, so each " +
     "of these is a line only a JS-off reader ever sees:\n      " +
     drift.join("\n      "));
}

// ----------------------------------------- 8. the bento grid fills its rows --

/* FOUND BY MEASURING THE PAGE, NOT BY READING IT.

   .bento is a 6-column grid; .tile spans 2, .tile.wide spans 3, .tile.big
   spans 4, and the tiles auto-flow. Adding four tiles took the layout from
   two short rows to four -- rows of 5, 4, 5 and 4 columns out of 6, each with
   a visible hole at the end that the eye reads as a missing card.

   The totals happened to allow a perfect tiling (1 big + 4 wide + 10 plain =
   4 + 12 + 20 = 36 = six rows of six), so the fix was purely the ORDER: a
   wide can only share a row with another wide, and plains go three to a row.

   This replays the browser's own column flow from the classes in the markup,
   so the next tile added in the wrong place fails here instead of leaving a
   hole on the public page. It asserts the arithmetic, not a screenshot. */

const COLS = 6;
const span = (cls) => (/\bbig\b/.test(cls) ? 4 : /\bwide\b/.test(cls) ? 3 : 2);
const tiles = [...markup.matchAll(/<div class="(tile[^"]*)">/g)].map((m) => m[1]);

ok("8a the tiles were found",
   tiles.length >= 12, `found ${tiles.length} -- the matcher missed the grid`);

/* The flow: a tile that does not fit the remaining columns starts a new row
   and leaves the rest of the old one empty. This is what the browser does. */
const flow = [];
let row = [];
let left = COLS;
for (const cls of tiles) {
  const w = span(cls);
  if (w > left) { flow.push(row); row = []; left = COLS; }
  row.push(w); left -= w;
  if (left === 0) { flow.push(row); row = []; left = COLS; }
}
if (row.length) flow.push(row);

const short = flow
  .map((r, i) => [i, r.reduce((a, b) => a + b, 0), r])
  .filter(([, sum]) => sum !== COLS);

/* Prove the simulation can see a hole, using the arrangement this change
   replaced -- otherwise a flow that computed nothing would report no holes. */
const sim = (widths) => {
  const f = []; let r = [], l = COLS;
  for (const w of widths) {
    if (w > l) { f.push(r); r = []; l = COLS; }
    r.push(w); l -= w;
    if (l === 0) { f.push(r); r = []; l = COLS; }
  }
  if (r.length) f.push(r);
  return f.filter((x) => x.reduce((a, b) => a + b, 0) !== COLS).length;
};
ok("8b the flow simulation can detect a hole",
   sim([4, 2, 3, 3, 2, 2, 2, 2, 3, 2, 2, 3, 2, 2, 2]) === 4 &&
   sim([4, 2, 3, 3, 2, 2, 2, 3, 3, 2, 2, 2, 2, 2, 2]) === 0,
   "the simulation reports no holes for the arrangement that measurably had " +
   "four of them, so 8c cannot fail");

ok("8c every row of the bento grid fills all six columns",
   short.length === 0,
   short.map(([i, sum, r]) => `row ${i + 1} is ${sum}/6 (${r.join("+")})`).join("; ") +
   ". A wide tile can only share a row with another wide; plains go three to " +
   "a row. Reorder rather than restyle.");

// ---------------------------------------------------------------------------

/* No page may be left with mixed line endings -- index.html is an LF file and
   a patch script that joins lines with \r\n silently makes it a mixed one that
   git then reports as wholly rewritten. */
const raw = readFileSync(PAGE);
const crlf = (raw.toString("latin1").match(/\r\n/g) || []).length;
ok("6 index.html is still a pure-LF file",
   crlf === 0, `${crlf} CRLF line endings appeared`);

/* ---- 9. WHICH PHONE -------------------------------------------------------

   The page promises an app that "works with no signal" and offers no download
   link anywhere, so until 4 Dec 2026 a contractor could read the whole site,
   subscribe, and only then discover his crew's iPhones cannot run it. The
   pricing section now says so before anybody pays.

   Two directions, because a claim like this rots whichever way the product
   moves:

     - the sentence must be THERE, in all three languages, so a later edit
       cannot quietly drop the one awkward fact on the page;
     - and it must still be TRUE. The claim is pinned to the repository
       itself: an iOS target appearing is exactly when this should go red and
       the sentence be rewritten, rather than the site carrying a stale
       apology for a platform we support by then.

   It also refuses a store listing we do not have. "Download on the App Store"
   is the easiest sentence in the world to add to a marketing page and the
   hardest to notice is false. */

ok("9a the pricing section says which phone the app runs on",
   /data-t="pricingPlatform"/.test(markup) && /Android for now/.test(markup),
   "no platform line in the pricing markup");

ok("9b all three languages carry it, so it cannot be dropped in two of them",
   (page.match(/pricingPlatform:/g) || []).length === 3,
   (page.match(/pricingPlatform:/g) || []).length + " pricingPlatform keys, want 3");

ok("9c and all three say the office is a browser, not a second app",
   (page.match(/pricingPlatform: '[^']*'/g) || [])
     .filter((t) => /navegador|navigateur|browser/.test(t)).length === 3);

{
  /* The claim's own evidence: an Android project with no iOS counterpart.
     `ios/` is what Capacitor would create. PLANTED below, so this is not a
     check that cannot fail. */
  const androidApp = existsSync("app/src/main/java/com/fenceestimator/app");
  const iosDirs = ["ios", "app/ios", "App/ios"].filter((d) => existsSync(d));
  ok("9d the Android app the page names is really in this repository", androidApp);
  ok("9e and there is still no iOS app, so 'no iPhone app yet' is true today",
     iosDirs.length === 0,
     "found " + iosDirs.join(", ") + " -- rewrite the pricingPlatform line, do not delete this check");
  /* POSITIVE CONTROL for the probe itself, independent of 9e's answer: the
     same existsSync, asked about one directory that is certainly there and
     one name that certainly is not, must tell them apart. Without this, 9e
     passing could mean "no iOS app" OR "existsSync always says false". */
  ok("9f POSITIVE CONTROL: the probe can tell a real directory from a missing one",
     existsSync("app/src/main") && !existsSync("ios-which-has-never-existed"));
}

ok("9g the page claims no App Store listing",
   !/apps[.]apple[.]com|App Store/i.test(visible));

ok("9h and no Play Store listing either",
   !/play[.]google[.]com|Google Play/i.test(visible));

console.log(`\npass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
