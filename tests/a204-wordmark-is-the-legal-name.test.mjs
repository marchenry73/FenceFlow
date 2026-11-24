/**
 * A204 -- THE WORDMARK MUST READ FenceFlowApp, INCLUDING WHEN A TAG SPLITS IT.
 *
 * Run with:  node tests/a204-wordmark-is-the-legal-name.test.mjs
 *
 * The product is FenceFlowApp. The shorter name is not available: there is a
 * live USPTO application in the same classes, with a first use that predates
 * this project, so which name appears on the page a new owner signs up on is
 * not a style question.
 *
 * The rename sweep (commit 58df9f9) matched "FenceFlow not followed by a
 * letter" -- a sound rule for prose, and blind to the one place the name is
 * not prose:
 *
 *     Fence<span>Flow</span>
 *
 * There is no "FenceFlow" in that string to match. The sweep reported the
 * rename complete and the signup page's own masthead still said the wrong
 * name. So THIS check does what the sweep could not: it strips the tags and
 * reads the name a person actually sees. Asserting on the raw bytes would
 * repeat the original mistake.
 */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok    ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? " -- " + detail : ""}`); }
};

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

/** What a reader sees: tags removed, entities and whitespace collapsed. */
const rendered = (html) => html
  .replace(/<[^>]*>/g, "")
  .replace(/&nbsp;/g, " ")
  .replace(/\s+/g, " ")
  .trim();

/* The masthead of the signup page, and the credit line on the lead page --
   the two wordmarks in the files this check owns. Each is located by its own
   element so a match cannot come from somewhere else on the page. */
const MARKS = [
  { file: "website/welcome.html", label: "welcome.html masthead",
    re: /<a class="logo"[^>]*>([\s\S]*?)<\/a>/ },
  { file: "website/lead.html", label: "lead.html 'Powered by' credit",
    re: /Powered by\s*<b>([\s\S]*?)<\/b>/ },
];

for (const mark of MARKS) {
  const src = read(mark.file);
  const m = src.match(mark.re);
  ok(`control: ${mark.label} was found`, !!m, `regex ${mark.re} matched nothing`);
  if (!m) continue;

  const text = rendered(m[1]);
  ok(`${mark.label} reads FenceFlowApp`, text === "FenceFlowApp",
     `renders as ${JSON.stringify(text)} from ${JSON.stringify(m[1])}`);

  // The accent colour is the mark's whole design: .logo span { color: orange }
  // and .foot b span the same. Getting the name right by flattening the
  // markup would be a different regression, so both are asserted together.
  ok(`${mark.label} still carries the coloured span`, /<span>/.test(m[1]), m[1]);
}

/* CANARY. The shipped markup is the test case the old sweep could not see:
   the renderer must call it wrong, and a plain-text grep for the short name
   must miss it -- which is exactly why this file reads rendered text. */
{
  const shipped = "Fence<span>Flow</span>";
  ok("CANARY: the shipped tag-split wordmark renders as the wrong name",
     rendered(shipped) === "FenceFlow" && rendered(shipped) !== "FenceFlowApp");
  ok("CANARY: and a raw-text search for the short name misses it (the 58df9f9 blind spot)",
     !/FenceFlow(?![A-Za-z])/.test(shipped));
  ok("CANARY: the fixed form renders correctly",
     rendered("Fence<span>Flow</span>App") === "FenceFlowApp");
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
