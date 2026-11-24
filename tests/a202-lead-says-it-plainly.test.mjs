/**
 * A202 -- A HOMEOWNER MUST NEVER BE SHOWN A RAW BROWSER ERROR.
 *
 * Run with:  node tests/a202-lead-says-it-plainly.test.mjs
 *
 * website/lead.html ended its submit handler with
 *
 *     catch(ex){ err.textContent = ex.message; ... }
 *
 * A dropped connection, a phone that loses signal mid-tap, a blocked request
 * -- all of those reach that line as a TypeError whose message is literally
 * "Failed to fetch". So the last thing a homeowner saw, on the one page
 * strangers actually use, was those three words. Nothing in them says to try
 * again, and nothing in them is in his language: they are the same in
 * Spanish and French.
 *
 * website/quote.html already solved this with a friendly(e) helper that maps
 * a TypeError to a translated sentence and passes a real server message
 * through untouched, because a message the server wrote is usually the one
 * thing worth reading. lead.html already had the sendError string for it --
 * it was simply unreachable unless the server answered.
 *
 * THE HELPER IS RUN, NOT GREPPED. It is sliced out of the page and evaluated
 * with a stub tr(), so what is tested is what it returns for each kind of
 * failure. A regex asserting that the word "friendly" appears would pass over
 * a helper that returns the wrong thing.
 */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok    ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? " -- " + detail : ""}`); }
};

const src = readFileSync(new URL("../website/lead.html", import.meta.url), "utf8");

/* ------------------------------------------------------------------
 * 1. THE HELPER EXISTS AND BEHAVES.
 * ---------------------------------------------------------------- */
const decl = src.match(/const friendly\s*=[^;]*;/);
ok("control: a friendly() helper was found in lead.html", !!decl,
   "no `const friendly = ...;` in the page");

if (decl) {
  const tr = (k) => "TR:" + k;
  // eslint-disable-next-line no-unused-vars -- tr is used by the evaluated text
  const friendly = eval(decl[0] + " friendly");

  ok("a dropped connection becomes a translated sentence, not 'Failed to fetch'",
     friendly(new TypeError("Failed to fetch")) === "TR:sendError",
     JSON.stringify(friendly(new TypeError("Failed to fetch"))));

  ok("a message the server actually wrote is kept word for word",
     friendly(new Error("That link is not valid.")) === "That link is not valid.",
     JSON.stringify(friendly(new Error("That link is not valid."))));

  ok("an error with no message still says something",
     friendly(new Error("")) === "TR:sendError",
     JSON.stringify(friendly(new Error(""))));

  ok("a thrown non-error does not blank the box",
     friendly(undefined) === "TR:sendError" && friendly(null) === "TR:sendError",
     `${JSON.stringify(friendly(undefined))} / ${JSON.stringify(friendly(null))}`);

  // CANARY: the shipped behaviour was ex.message straight through. A helper
  // that did that would fail the first assertion -- prove it.
  const naive = (e) => (e && e.message) || tr("sendError");
  ok("CANARY: a helper that passes ex.message through is rejected by check 1",
     naive(new TypeError("Failed to fetch")) !== "TR:sendError");
}

/* ------------------------------------------------------------------
 * 2. THE CATCH BLOCK USES IT.
 *
 * Scoped to the submit handler's own catch, so neither a comment nor the
 * helper's own definition can satisfy this.
 * ---------------------------------------------------------------- */
{
  const at = src.indexOf("$('form').addEventListener('submit'");
  ok("control: the submit handler was found", at > 0);
  const handler = at > 0 ? src.slice(at) : "";
  const catchBlock = handler.match(/\}\s*catch\s*\(\s*(\w+)\s*\)\s*\{([\s\S]*?)\}\s*\)\s*;/);
  ok("control: the handler's catch block was found", !!catchBlock,
     handler.split("\n").find((l) => l.includes("catch")) || "(no catch line)");
  if (catchBlock) {
    const [, binding, body] = catchBlock;
    ok("the catch sets the message through friendly()",
       new RegExp(`textContent\\s*=\\s*friendly\\(\\s*${binding}\\s*\\)`).test(body),
       body.trim());
    ok("the catch no longer assigns the raw exception message",
       !new RegExp(`textContent\\s*=\\s*${binding}\\.message`).test(body),
       body.trim());

    // CANARY: put the shipped line back in a copy; both checks must flip.
    const sabotaged = body.replace(/friendly\(\s*\w+\s*\)/, `${binding}.message`);
    ok("CANARY: restoring `err.textContent = ex.message` is detected",
       !new RegExp(`textContent\\s*=\\s*friendly\\(\\s*${binding}\\s*\\)`).test(sabotaged) &&
       new RegExp(`textContent\\s*=\\s*${binding}\\.message`).test(sabotaged));
  }
}

/* ------------------------------------------------------------------
 * 3. THE SENTENCE EXISTS IN EVERY LANGUAGE.
 *
 * tr() falls back to English rather than throwing, so a missing key is a
 * silent reversion, not a crash -- and the whole point here is that a
 * Spanish-speaking homeowner reads something he can act on.
 * ---------------------------------------------------------------- */
{
  const at = src.indexOf("const L = {");
  const open = src.indexOf("{", at);
  let depth = 0, end = -1;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  const L = eval("(" + src.slice(open, end) + ")");
  for (const lang of ["en", "es", "fr"]) {
    ok(`control: ${lang} table has real keys`, Object.keys(L[lang] || {}).length > 8);
    ok(`${lang}.sendError says something`,
       typeof L[lang]?.sendError === "string" && L[lang].sendError.length > 8,
       JSON.stringify(L[lang]?.sendError));
    ok(`${lang}.sendError is not the English one copied over`,
       lang === "en" || L[lang].sendError !== L.en.sendError,
       JSON.stringify(L[lang]?.sendError));
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
