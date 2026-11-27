/**
 * BUILDS website/media/share-card.jpg -- the 1200x630 image every unfurl shows.
 *
 * WHY THIS EXISTS AND WHY IT IS A SCRIPT RATHER THAN A FILE SOMEBODY DREW.
 *
 * Until 27 Nov 2026 no page on the site carried an og:image, so every share of
 * fenceflowapp.com -- the outreach emails, a text message to a contractor, a
 * paste into Slack -- rendered as a bare line of text with no card at all.
 *
 * The obvious candidate for the card was already in the repo:
 * website/media/fenceflow-demo.jpg, 1280x720, the poster of the homepage's
 * hero video. It cannot be used. Its wordmark reads FENCEFLOW, not
 * FenceFlowApp, and commit 58df9f9 ("FenceFlowApp, everywhere it is the name")
 * settled that question for a reason that is legal rather than cosmetic: there
 * is a live USPTO application colliding on the shorter name. tests/a217 pins
 * that rule across the site and is blind to it here, because the words are
 * pixels. Putting that file in og:image would have published the retired name
 * to every share of the product -- the largest, most-copied place it appears.
 *
 * So the card is generated, and generated from things that already exist:
 *
 *   - the typeface is app/src/main/res/font/barlow_condensed_bold.ttf, which
 *     SHIPS IN THE ANDROID APP. Nothing was downloaded and no licence changed.
 *   - the colours are website/index.html's own tokens, read out of the file at
 *     build time rather than copied here, so a palette change reaches the card.
 *   - every word on it is index.html's own og:title and og:description, read
 *     out of the file at build time. The card cannot drift from the page and
 *     cannot say something the page does not.
 *
 * A generated asset with no generator rots the moment anything around it
 * changes, and nobody can tell what it was made from. This script is the
 * answer to "where did that image come from".
 *
 * REQUIRES ffmpeg on PATH (libfreetype build, for drawtext). It is not a
 * dependency of the site, the tests or the app -- only of regenerating this
 * one file, which is committed.
 *
 *   node scripts/build-share-card.mjs
 *   node scripts/build-share-card.mjs --check   (verify, write nothing)
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

const W = 1200, H = 630;
const FONT_BOLD = "app/src/main/res/font/barlow_condensed_bold.ttf";
const FONT_SEMI = "app/src/main/res/font/barlow_condensed_semibold.ttf";
const PAGE = "website/index.html";
const OUT = "website/media/share-card.jpg";

const CHECK = process.argv.includes("--check");

// ---------------------------------------------------------------- inputs ---
// Read, never restate. If index.html changes its pitch, the card follows.

const page = readFileSync(PAGE, "utf8");

const meta = (prop) => {
  const m = page.match(
    new RegExp(`<meta property="${prop}" content="([^"]*)"`));
  if (!m) throw new Error(`${PAGE} has no ${prop} -- the card is built from it`);
  return m[1].replace(/&amp;/g, "&").replace(/&mdash;/g, "\u2014");
};

const token = (name) => {
  const m = page.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{3,8})`));
  if (!m) throw new Error(`${PAGE} has no --${name} token -- the card reads its colours from the page`);
  return m[1];
};

const INK = token("ink");
const ORANGE = token("orange");
const PAPER = token("paper");
// There is no dark-surface secondary token on the page -- index.html is a
// light page, and its --muted (#5C6672) is near-unreadable on --ink. So the
// card's secondary ink is the paper token at 72%, which is a shade OF the
// palette rather than a colour invented beside it.
const SECOND = PAPER + "@0.72";

// og:title is "FenceFlowApp \u2014 <the claim>". The wordmark on the card already
// says the name, so the claim is what the headline shows -- the page's own
// words, with nothing added and nothing rewritten.
const ogTitle = meta("og:title");
const dash = ogTitle.indexOf("\u2014");
if (dash < 0) throw new Error(`og:title has no em dash to split on: ${ogTitle}`);
let headline = ogTitle.slice(dash + 1).trim();
headline = headline.charAt(0).toUpperCase() + headline.slice(1);

const sub = meta("og:description");

// The strap under the domain is the page's own description sentence, pulled
// out rather than retyped -- the whole point of this script is that nothing
// on the card can say something index.html does not. If that sentence is
// rewritten away, the card simply loses the strap; it does not go stale.
const descM = page.match(/<meta name="description" content="([^"]*)"/);
const desc = descM ? descM[1].replace(/&amp;/g, "&") : "";
const strap = (desc.match(/Estimating[^.]*\./) || [""])[0].trim();

// ------------------------------------------------------------- measuring ---
// drawtext cannot report how wide its text came out, and three coloured runs
// of one wordmark have to sit flush against each other. So each run is first
// rendered white on black onto a wide canvas and read back as raw grayscale --
// one byte per pixel, no decoding -- and the rightmost lit column is its width.
// Exact, deterministic, and it needs nothing that is not already here.

const ffmpeg = (args, opts = {}) =>
  spawnSync("ffmpeg", ["-hide_banner", "-v", "error", ...args],
    { maxBuffer: 1 << 28, ...opts });

/* The scratch directory is RELATIVE, and deliberately so.
   drawtext's text can be handed over in a file, which means none of its
   escaping rules (`:` `'` `%` `\` `,` all mean something inside a filtergraph)
   can be got wrong. But the PATH to that file goes through the same parser,
   and on Windows `C:/Users/...` is read as a new filter option at the colon:
   `No option name near '/Users/...'`. Backslashing it is not enough -- the
   description is unescaped twice and `C\:` fails identically. A path with no
   colon in it has no such problem, so the files are written next to the repo
   and removed in the `finally` below. */
const tmp = mkdtempSync(".sharecard-");
process.on("exit", () => { try { rmSync(tmp, { recursive: true, force: true }); } catch {} });
let textFileN = 0;
const textFile = (s) => {
  const p = join(tmp, `t${textFileN++}.txt`);
  writeFileSync(p, s, "utf8");
  return p.split("\\").join("/");
};

const MW = 3000, MH = 300, PAD = 20;
function measure(text, size, font) {
  const r = ffmpeg([
    "-f", "lavfi", "-i", `color=black:s=${MW}x${MH}`,
    "-vf", `drawtext=fontfile=${font}:textfile=${textFile(text)}:` +
           `fontsize=${size}:fontcolor=white:x=${PAD}:y=${PAD}`,
    "-frames:v", "1", "-pix_fmt", "gray", "-f", "rawvideo", "-",
  ]);
  if (r.status !== 0) throw new Error(`measure failed: ${r.stderr}`);
  const buf = r.stdout;
  if (buf.length !== MW * MH) throw new Error(`measure returned ${buf.length} bytes, expected ${MW * MH}`);
  let right = -1;
  for (let y = 0; y < MH; y++) {
    const row = y * MW;
    for (let x = MW - 1; x > right; x--) if (buf[row + x] > 40) { right = x; break; }
  }
  if (right < 0) throw new Error(`nothing rendered for ${JSON.stringify(text)} -- is the font readable?`);
  return right - PAD + 1;
}

// Word-wrap by measurement, not by counting characters: a condensed face puts
// far more on a line than a character count predicts.
//
// And when a line has to break, break it where the sentence already does.
// Greedy wrapping gave "Built for fence work, not / adapted to it", which
// splits a clause across the fold and reads as a stumble. If the line that
// just filled up contains a comma, and ending it at that comma still leaves a
// line of reasonable length, end it there instead.
const MIN_PULLBACK = 0.55;
function wrap(text, size, font, maxWidth) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = [];
  const flush = () => {
    let cut = line.length;
    for (let i = line.length - 1; i > 0; i--) {
      if (!/[,;:]$/.test(line[i - 1])) continue;
      if (measure(line.slice(0, i).join(" "), size, font) < maxWidth * MIN_PULLBACK) break;
      cut = i;
      break;
    }
    lines.push(line.slice(0, cut).join(" "));
    line = line.slice(cut);
  };
  for (const w of words) {
    const next = [...line, w];
    if (line.length && measure(next.join(" "), size, font) > maxWidth) {
      flush();
      // A pull-back carries words forward; they plus the new word may already
      // be too wide, and a second break is bounded because `line` shrinks.
      if (line.length && measure([...line, w].join(" "), size, font) > maxWidth) {
        lines.push(line.join(" ")); line = [];
      }
      line.push(w);
    }
    else line = next;
  }
  if (line.length) lines.push(line.join(" "));
  return lines;
}

// ---------------------------------------------------------------- layout ---

const M = 76;                       // page margin
const filters = [];
const draw = (text, { x, y, size, color, font = FONT_BOLD }) =>
  filters.push(`drawtext=fontfile=${font}:textfile=${textFile(text)}:` +
               `fontsize=${size}:fontcolor=${color}:x=${x}:y=${y}`);

// The orange rule and the band under it, the same device the demo frames use.
const BAND = 96;
filters.push(`drawbox=x=0:y=${H - BAND}:w=${W}:h=${BAND}:color=${INK}@1:t=fill`);
filters.push(`drawbox=x=0:y=${H - BAND - 5}:w=${W}:h=5:color=${ORANGE}@1:t=fill`);

// The wordmark: FENCE white, FLOW orange, APP white -- index.html's own
// treatment (`Fence<span>Flow</span>App`, .logo span { color: var(--orange) },
// text-transform: uppercase). The .02em letter-spacing has no drawtext
// equivalent and is dropped; at this size it is under a pixel per glyph.
const WM = 58;
const wFence = measure("FENCE", WM, FONT_BOLD);
const wFlow = measure("FLOW", WM, FONT_BOLD);
let x = M;
draw("FENCE", { x, y: 60, size: WM, color: PAPER });
x += wFence;
draw("FLOW", { x, y: 60, size: WM, color: ORANGE });
x += wFlow;
draw("APP", { x, y: 60, size: WM, color: PAPER });

// The claim, in the page's own words, wrapped to the margin.
const HS = 92, HL = 86;
const headLines = wrap(headline, HS, FONT_BOLD, W - 2 * M);
headLines.forEach((l, i) => draw(l, { x: M, y: 196 + i * HL, size: HS, color: PAPER }));

const SS = 34, SL = 44;
const subTop = 196 + headLines.length * HL + 26;
const subLines = wrap(sub, SS, FONT_SEMI, W - 2 * M);
subLines.forEach((l, i) =>
  draw(l, { x: M, y: subTop + i * SL, size: SS, color: SECOND, font: FONT_SEMI }));

const foot = measure("fenceflowapp.com", 34, FONT_SEMI);
draw("fenceflowapp.com", { x: M, y: H - BAND + 30, size: 34, color: PAPER, font: FONT_SEMI });
if (strap) {
  draw(strap, { x: M + foot + 28, y: H - BAND + 34, size: 28, color: SECOND, font: FONT_SEMI });
}

// The text must not run off the bottom of the band or into it.
const subBottom = subTop + subLines.length * SL;
if (subBottom > H - BAND - 24) {
  throw new Error(
    `the copy no longer fits: it ends at y=${subBottom}, the band starts at ` +
    `${H - BAND}. index.html's og:description grew; shorten it or change the ` +
    `layout -- do not ship a card with the words cut off.`);
}

// ----------------------------------------------------------------- build ---

for (const f of [FONT_BOLD, FONT_SEMI, PAGE]) {
  if (!existsSync(f)) throw new Error(`missing input: ${f}`);
}

const target = CHECK ? join(tmp, "card.jpg") : OUT;
const r = ffmpeg([
  "-f", "lavfi", "-i", `color=${INK}:s=${W}x${H}`,
  "-vf", filters.join(","),
  "-frames:v", "1", "-q:v", "3", "-y", target,
]);
if (r.status !== 0) throw new Error(`ffmpeg failed:\n${r.stderr}`);

const size = statSync(target).size;
console.log(`${CHECK ? "checked" : "wrote"} ${target}  ${W}x${H}  ${(size / 1024).toFixed(0)} KB`);
console.log(`  headline: ${headLines.join(" / ")}`);
console.log(`  sub:      ${subLines.join(" / ")}`);
console.log(`  strap:    ${strap || "(none -- the description no longer has that sentence)"}`);
console.log(`  colours:  ink ${INK}  orange ${ORANGE}  paper ${PAPER}  second ${SECOND}`);
if (size > 300 * 1024) {
  console.log("  NOTE: over 300 KB. Some unfurlers skip large images; lower -q:v.");
}
