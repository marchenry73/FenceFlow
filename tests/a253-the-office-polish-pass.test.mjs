/**
 * THE 7 DEC 2026 POLISH PASS: three additions, each with a way to look
 * finished while doing nothing.
 *
 *  1. THE TRUCK TOOLS LIST. tools_list is one of the few settings a CREW
 *     phone is allowed to read, so an office editor for it is worth having.
 *     But both readers in SettingsSync.kt are
 *         cloud.toolsList?.ifBlank { defaultToolsListCsv }
 *     which DISCARDS a blank. saveSettings writes text keys even when empty,
 *     so without s_tools_list in SET_BLANK_KEEPS the box would store '', the
 *     page would say Saved, and the list on every phone would be unchanged.
 *     That is the shape this repo keeps meeting: a control that looks like it
 *     works. So the test checks the key is mapped, that blank is skipped, AND
 *     that the key it writes is one the phone actually reads -- across the
 *     file boundary, with a positive control, because a correctly wired box
 *     writing a key nothing consumes is the same bug one level along.
 *
 *  2. THE MAIL FRAME. It renders the sender's own HTML, which assumes a light
 *     ground and puts black text on it. The existing comment says tokenising
 *     it "would put a dark ground behind black text and make half the mail
 *     unreadable" -- so the danger here is the OPPOSITE of the usual one: the
 *     fix must NOT make it theme-aware. The paper is checked to still be light
 *     in the dark blocks, and the mat that softens it is checked to be
 *     actually used, since a CSS class nobody applies is decoration.
 *
 *  3. THE JSON BACKUP. The ZIP export already existed and was already
 *     drift-proof. The risk in adding a second format is a second copy of the
 *     reading loop, where a fix lands on one export and not the other -- and
 *     the one that missed it still produces a file called a backup. So the
 *     loop is asserted to exist ONCE, while each export is asserted to stop on
 *     its own failed discovery, because that is the behaviour that must not be
 *     buried.
 *
 *  4. AND THE PLACEHOLDER. tr() substitutes '%s' and nothing else. Writing
 *     '$1' in a string is silent: the number simply never appears and the
 *     owner reads a literal $1. It happened while writing this pass. Nothing
 *     in the suite checked for it, so the check is here and it covers every
 *     key in the table, not only the new ones.
 */
import { readFileSync } from "node:fs";
import { tlRegionText, pageWithTable } from "./a27-pricelist-lib.mjs";

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok    ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? " -- " + detail : ""}`); }
};

const ROOT = process.env.A253_ROOT || "";
const read = (rel) => {
  if (ROOT) {
    try { return readFileSync(`${ROOT}/${rel}`, "utf8"); } catch { /* fall through */ }
  }
  return readFileSync(rel, "utf8");
};

const page = pageWithTable(read("website/dashboard.html"), ROOT ? `${ROOT}/website/js/i18n` : undefined);
/* The translation table as source text, from wherever it lives: a literal on
   the page before the i18n split, website/js/i18n/<lang>.mjs after it.  The
   %s checks below read the VALUES, so a scan of this page alone would come
   back empty once the table moves -- and an empty scan finds no bad key. */
const tlText = tlRegionText(page, ROOT ? `${ROOT}/website/js/i18n` : undefined);
const sync = read("app/src/main/java/com/fenceestimator/app/cloud/SettingsSync.kt");
const count = t => page.split(t).length - 1;

/* The stylesheet alone, comments stripped: a colour named in a comment must
   not be able to answer a question about a rule. */
const styleStart = page.indexOf("<style>");
const styleEnd = page.indexOf("</style>", styleStart);
const css = page.slice(styleStart, styleEnd).replace(/\/\*[\s\S]*?\*\//g, "");

/* The script with its comments stripped, for the same reason: every "is this
   wired" question below is about code, and this file is full of prose that
   quotes the code it describes. */
const code = page
  .replace(/<!--[\s\S]*?-->/g, " ")          // HTML comments quote code too
  .replace(/\/\*[\s\S]*?\*\//g, " ")
  .replace(/^[ 	]*\/\/.*$/gm, " ");

console.log("\n0. THE FILES WERE REALLY READ");
ok("0a the office page and the stylesheet were found",
   page.length > 1_000_000 && styleStart > 0 && styleEnd > styleStart,
   `${page.length} bytes, style ${styleStart}..${styleEnd}`);
ok("0b stripping comments left the rules and the code behind",
   css.includes(".mail-frame{") && css.length > 20_000 &&
   code.includes("async function runJsonBackup(){") &&
   !code.includes("a second place for a fix to be applied"),
   `${css.length} bytes of rules, ${code.length} bytes of code`);
ok("0c the phone's settings sync was found",
   sync.includes("data class CloudSettings(") && sync.length > 2000,
   `${sync.length} bytes`);

console.log("\n1. THE TRUCK TOOLS LIST");
ok("1a the box is on the Settings tab",
   /<textarea id="s_tools_list"/.test(page),
   "no editor was added");
ok("1b it is in SET, so it loads, saves and the unsaved-changes bar sees it",
   /s_tools_list:'tools_list'/.test(code),
   "a box outside SET is filled by nothing and saved by nothing");
ok("1c a BLANK box is left out of the payload rather than stored as ''",
   /const SET_BLANK_KEEPS=\[[^\]]*'s_tools_list'/.test(code),
   "both phone readers discard '', so writing one says Saved and changes " +
   "nothing on any phone");
ok("1d and saveSettings actually consults that list, in the text branch",
   /if\(SET_BLANK_KEEPS\.includes\(el\) && String\(raw\)\.trim\(\)===''\) return;/.test(code),
   "the list exists but nothing reads it -- a safety flag with no reader");
/* ACROSS THE FILE BOUNDARY. The office writing a key the phone never reads is
   the same bug as a blank being discarded, one step further along. */
/* PAREN-MATCHED, NOT A FIXED WINDOW. The first draft of this read the first
   2000 characters after `data class CloudSettings(` -- and tools_list sits
   past that, so it reported the key missing when the key was there. A fixed
   window that falls short of its target is the same dark check a245 carried
   until this morning, in the other direction. */
const cloudBlock = (() => {
  const at = sync.indexOf("data class CloudSettings(");
  if (at < 0) return "";
  let i = sync.indexOf("(", at), d = 0;
  for (; i < sync.length; i++) {
    if (sync[i] === "(") d++;
    else if (sync[i] === ")") { d--; if (d === 0) { i++; break; } }
  }
  return sync.slice(at, i);
})();
ok("1e the phone reads tools_list on the owner/manager path",
   /@SerialName\("tools_list"\)/.test(cloudBlock),
   "the office would be writing a key CloudSettings does not carry");
ok("1f control: that same search finds labor_rate, so 1e proves something",
   /@SerialName\("labor_rate"\)/.test(cloudBlock) && cloudBlock.length > 400,
   `the block searched by 1e is ${cloudBlock.length} chars; if it is empty ` +
   `or short, 1e measured nothing`);
ok("1g and tools_list reaches a CREW phone too -- it appears twice in the sync",
   (sync.split('@SerialName("tools_list")').length - 1) >= 2,
   "only one path carries it; the note promises every phone");
ok("1h the note and the two labels are in all three languages",
   ["settingsToolsHead", "settingsToolsNote", "settingsPhToolsList"]
     .every(k => count(`${k}:'`) === 3),
   ["settingsToolsHead", "settingsToolsNote", "settingsPhToolsList"]
     .filter(k => count(`${k}:'`) !== 3)
     .map(k => `${k}=${count(`${k}:'`)}`).join(", "));
ok("1i the note tells the owner that emptying the box clears nothing",
   /does not clear anybody's list/.test(page),
   "an owner who empties it will believe he cleared every phone's list");

console.log("\n2. THE MAIL FRAME IS SOFTENED, NOT THEMED");
ok("2a the paper is a token now",
   /\.mail-frame\{[^}]*background:var\(--mail-paper\)/.test(css),
   "still a hardcoded colour");
ok("2b the token is defined three times -- light, and both dark selectors",
   count("--mail-paper:") === 3 && count("--mail-mat:") === 3,
   `paper=${count("--mail-paper:")}, mat=${count("--mail-mat:")}`);
/* THE POINT OF THE WHOLE BLOCK. Making this theme-aware is the regression. */
ok("2c the paper is STILL LIGHT in dark mode",
   (css.match(/--mail-paper:#f8fafc/g) || []).length === 2 &&
   /--mail-paper:#ffffff/.test(css),
   "a dark paper puts the page's ground behind the sender's black text and " +
   "makes half the mail unreadable -- the thing the existing comment warns of");
ok("2d and the frame does not borrow a page surface token",
   !/\.mail-frame\{[^}]*background:var\(--(bg|surface|surface-2|paper|card)\)/.test(css),
   "that is the same regression by another route");
ok("2e the sheet has a margin of its own paper, and keeps its outer height",
   /\.mail-frame\{[^}]*padding:10px;box-sizing:border-box/.test(css),
   "padding without border-box grows the reader by 20px");
ok("2f the mat is actually applied to something",
   /mat\.className = 'mail-mat';/.test(code) && /\.mail-mat\{/.test(css),
   "a class defined in CSS and applied nowhere is decoration");
ok("2g and it is applied at the call site, not inside mailFrame()",
   /function mailFrame\(doc\)\{[\s\S]{0,600}?return f;/.test(code) &&
   !/function mailFrame\(doc\)\{[\s\S]{0,600}?mail-mat/.test(code),
   "mailFrame() is the one place a sandboxed frame is built; it should keep " +
   "returning the frame itself");

console.log("\n3. THE JSON BACKUP");
ok("3a the button is there and wired",
   /id="expRunJson"/.test(page) &&
   /\$\('expRunJson'\)\?\.addEventListener\('click', runJsonBackup\);/.test(code),
   "a button with no listener");
ok("3b ONE reading loop, shared by both exports",
   count("async function fetchTablesRows(") === 1 &&
   (code.match(/await fetchAllRows\(t\)/g) || []).length === 1,
   "a second copy of the loop is a second place for a fix to miss, and the " +
   "export that missed it still produces a file called a backup");
ok("3c both exports go through it",
   (code.match(/await fetchTablesRows\(tables, say\)/g) || []).length === 2,
   "one of them is reading rows some other way");
ok("3d the JSON export stops on a failed discovery rather than guessing",
   /runJsonBackup\(\)\{[\s\S]*?tables = await discoverTables\(\);\n\s*\} catch \(e\) \{[\s\S]*?expNoList/.test(code),
   "a partial file filed as a backup is worse than none, because nobody " +
   "knows to take another one");
ok("3e refused tables are carried INTO the file, not dropped",
   /tables_refused: refused,/.test(code),
   "a table missing from the backup is indistinguishable from a company " +
   "that never had one");
ok("3f and a capped read is named too",
   /tables_capped: capped,/.test(code),
   "a truncation that survived the paging would be invisible");
ok("3g the rows keep their types -- it is JSON, not CSV text",
   /JSON\.stringify\(doc, null, 2\)/.test(code) &&
   /type: 'application\/json'/.test(code) &&
   !/runJsonBackup\(\)\{[\s\S]*?exportRowsToCsv/.test(code),
   "stringifying through CSV is what this format exists to avoid");
ok("3h neither export can be started while the other is reading",
   /runJsonBackup\(\)\{\s*if \(exportRunning\) return;/.test(code) &&
   /runJsonBackup[\s\S]*?zipBtn\.disabled = true/.test(code),
   "two overlapping exports would double every read");
ok("3i it uses the signed-in session and no other credential",
   !/SERVICE_ROLE|service_role|SUPABASE_SERVICE/.test(page),
   "a service key here would hand every company's data to whoever opened " +
   "the file");
ok("3j the six new keys are in all three languages",
   ["expJsonBtn", "expJsonNote", "expBuildingJson", "expJsonDone",
    "expJsonDoneRefused"].every(k => count(`${k}:'`) === 3),
   ["expJsonBtn", "expJsonNote", "expBuildingJson", "expJsonDone",
    "expJsonDoneRefused"]
     .filter(k => count(`${k}:'`) !== 3)
     .map(k => `${k}=${count(`${k}:'`)}`).join(", "));

console.log("\n4. THE PLACEHOLDER tr() CANNOT SEE");
/* tr() does out.replace(/%s/g, replacer) (one pass since a270). A '$1' is
   never substituted and is shown to the owner verbatim. */
ok("4a tr() still substitutes %s and only %s",
   /function tr\(key\) \{[\s\S]*?out\.replace\(\/%s\/g, /.test(page),
   "if the substituter changed, the sweep below is asking the wrong question");
/* THE BLANKET BAN THIS REPLACED WAS WRONG, and the way it was wrong is worth
   keeping: it flagged 24 strings, every one of them a DOLLAR AMOUNT -- "at
   $1" is one dollar a foot, "totals $0" is no money. Banning $N would have
   had somebody "fix" real money text.

   A placeholder bug is not a shape, it is a MISMATCH: tr() is handed values
   the string has no %s for. So the call sites are read, their arguments
   counted, and each language's string must carry that many. 'Backup saved:
   $1 tables, $2 KB' with two arguments and no %s -- the actual bug in this
   pass -- fails here and no price does. */
const BS = String.fromCharCode(92);          // the escape char
const SQ = String.fromCharCode(39);          // '
const DQ = String.fromCharCode(34);          // "
const BT = String.fromCharCode(96);          // backtick
const QUOTES = SQ + DQ + BT;

/* Skip a string literal starting at `i` (which is its opening quote) and
   return the index just past its close, honouring backslash escapes.
   WITHOUT THIS the comma inside a literal like ", " is counted as an
   argument separator and a paren inside " (" as a nesting level. Both
   happened: the first draft read tr('alertTxtDisputeOpen', ...) as taking
   four values when it takes three, and reported a working alert as broken. */
function skipString(src, i) {
  const q = src[i];
  for (i++; i < src.length; i++) {
    if (src[i] === BS) { i++; continue; }
    if (src[i] === q) return i + 1;
  }
  return i;
}

/* How many values each tr() key is handed, taken from the call sites. */
const argCounts = new Map();
for (const m of code.matchAll(/(?<![A-Za-z])tr\('([A-Za-z0-9_]+)'/g)) {
  const key = m[1];
  let i = m.index + m[0].length, depth = 1, args = 0, seen = false;
  while (i < code.length && depth > 0) {
    const c = code[i];
    if (QUOTES.includes(c)) { i = skipString(code, i); seen = true; continue; }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { depth--; if (depth === 0) break; }
    else if (c === ',' && depth === 1) { args++; i++; continue; }
    else if (depth === 1 && !/\s/.test(c)) seen = true;
    i++;
  }
  if (!seen) args = 0;
  argCounts.set(key, Math.max(argCounts.get(key) ?? 0, args));
}
ok("4b the call sites were read, and read correctly",
   argCounts.size > 20 &&
   argCounts.get("expReading") === 3 &&
   argCounts.get("expJsonDone") === 2 &&
   // THE CONTROL FOR skipString: this one's arguments contain a literal ", "
   // and a literal " (". Counted naively it reads as four.
   argCounts.get("alertTxtDisputeOpen") === 3,
   `${argCounts.size} keys; expReading=${argCounts.get("expReading")} ` +
   `expJsonDone=${argCounts.get("expJsonDone")} ` +
   `alertTxtDisputeOpen=${argCounts.get("alertTxtDisputeOpen")} (want 3, 3, 2, 3)`);

/* Every language's text for a key. A value may be CONCATENATED -- the French
   quiet-hours line is 'Rien n' + "'" + 'est enregistre...' because of the
   apostrophe -- so all the joined literals are collected, not just the first.
   Reading only the first stopped at "Rien n", found no %s, and reported a
   correct string as one that drops its number. */
function trValues(key) {
  const out = [];
  const needle = key + ':';
  for (let at = tlText.indexOf(needle); at >= 0; at = tlText.indexOf(needle, at + 1)) {
    const before = tlText[at - 1];
    if (before && /[A-Za-z0-9_]/.test(before)) continue;   // a longer key ending in this one
    let i = at + needle.length, val = '', got = false;
    for (;;) {
      while (i < tlText.length && /[\s+]/.test(tlText[i])) i++;
      if (i >= tlText.length || !QUOTES.includes(tlText[i])) break;
      const q = tlText[i], endQ = skipString(tlText, i);
      let body = tlText.slice(i + 1, endQ - 1);
      // unescape just enough to count %s honestly
      val += body.split(BS + q).join(q);
      got = true;
      i = endQ;
    }
    if (got) out.push(val);
  }
  return out;
}
const pcs = v => (v.match(/%s/g) || []).length;

ok("4c the value reader handles a plain string AND a concatenated one",
   trValues("expReading").length === 3 &&
   trValues("expReading").every(v => pcs(v) === 3) &&
   // THE CONTROL FOR CONCATENATION: the French value of this key is built
   // from three joined literals. If only the first is read, pcs is 0.
   trValues("attnQuietHours").length === 3 &&
   trValues("attnQuietHours").every(v => pcs(v) === 1),
   `expReading=[${trValues("expReading").map(pcs)}] ` +
   `attnQuietHours=[${trValues("attnQuietHours").map(pcs)}]`);

const starved = [];
for (const [key, args] of argCounts) {
  if (args === 0) continue;
  const vals = trValues(key);
  if (!vals.length) continue;              // not in the table; another test owns that
  if (vals.some(v => pcs(v) < args)) {
    starved.push(`${key}: handed ${args}, takes [${vals.map(pcs).join(",")}]`);
  }
}
ok("4d no string is handed more values than it has %s for",
   starved.length === 0,
   `these drop a value in silence -- the owner reads a sentence with the ` +
   `number missing: ${starved.slice(0, 6).join(" | ")}`);

const mismatched = [];
for (const [key, args] of argCounts) {
  if (args === 0) continue;
  const counts = trValues(key).map(pcs);
  if (counts.length === 3 && new Set(counts).size !== 1) {
    mismatched.push(`${key}=[${counts.join(",")}]`);
  }
}
ok("4e and the three languages of a key agree on how many it takes",
   mismatched.length === 0,
   `one language drops or invents a value: ${mismatched.join(", ")}`);

console.log(`\n${fail === 0 ? "PASS" : "FAIL"}  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
