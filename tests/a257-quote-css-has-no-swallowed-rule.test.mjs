// a257 -- NO CSS RULE ON THE CUSTOMER'S QUOTE PAGE IS SWALLOWED BY ANOTHER.
//
//   node --test tests/a257-quote-css-has-no-swallowed-rule.test.mjs
//
// WHY THIS EXISTS. quote.html's .totals div.depnote rule -- the quieter,
// smaller style for the deposit's two sub-lines ("$250.00 paid, $750.00 due"
// and what the deposit is for) -- sat INSIDE the declaration block of
// .totals div, between font-size and color:
//
//   .totals div{display:flex;...;font-size:16px;
//     .totals div.depnote{display:block;font-size:13px;...}
//               color:var(--muted)}
//
// Every brace balanced, so nothing that counts braces objected, and the page
// still rendered. But it never did what it said:
//   * a browser with CSS nesting reads the inner rule as the descendant
//     selector ".totals div .totals div.depnote", which matches nothing;
//   * a browser without it drops the whole thing as one bad declaration, and
//     takes the muted colour after it down too.
// Either way the sentences explaining the deposit came out at full money-row
// size, laid out as a flex row. The downloaded copy (buildQuoteDocument)
// carried the rule flat and correct, so the file she kept looked better than
// the page she approved on.
//
// WHAT IT CHECKS. It walks the page's own <head> <style> block brace by brace
// and fails on any rule opened while the parser is inside an ordinary style
// rule. At-rules (@media, @supports) may hold rules; style rules may not. The
// page uses no intentional nesting, so there is no "&" exception to leave a
// door open. Then it checks the two rules this defect broke land where they
// should, and finally proves the walker goes red on the exact shape it was
// written for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/quote.html"), "utf8");

// The page's own stylesheet: the <style> in <head>. Later "<style>" strings
// belong to the download builder's JavaScript, after </head>.
function pageCss(src) {
  const head = src.slice(0, src.indexOf("</head>"));
  const m = head.match(/<style>([\s\S]*?)<\/style>/);
  return m ? m[1] : null;
}

// Returns { problems, topLevel } where problems lists every rule opened inside
// a style rule (plus any imbalance), and topLevel maps each top-level style
// rule's selector to its body.
function walk(css) {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, (c) => " ".repeat(c.length));
  const problems = [];
  const topLevel = new Map();
  const stack = []; // { at: boolean, selector: string, bodyStart: number }
  let preludeStart = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === ";") {
      preludeStart = i + 1;
    } else if (ch === "{") {
      const selector = src.slice(preludeStart, i).trim().replace(/\s+/g, " ");
      const parent = stack[stack.length - 1];
      if (parent && !parent.at) {
        problems.push(`"${selector}" is opened inside the declarations of "${parent.selector}"`);
      }
      stack.push({ at: selector.startsWith("@"), selector, bodyStart: i + 1 });
      preludeStart = i + 1;
    } else if (ch === "}") {
      const frame = stack.pop();
      if (!frame) {
        problems.push(`an unmatched "}" at offset ${i}`);
      } else if (stack.length === 0 && !frame.at) {
        topLevel.set(frame.selector, src.slice(frame.bodyStart, i));
      }
      preludeStart = i + 1;
    }
  }
  for (const f of stack) problems.push(`"${f.selector}" is never closed`);
  return { problems, topLevel };
}

const css = pageCss(html);

test("quote.html has its own <style> block in <head>", () => {
  assert.ok(css, "no <style> in quote.html's <head> -- this test is reading the wrong thing");
});

test("no style rule on the quote page is opened inside another style rule", () => {
  const { problems } = walk(css);
  assert.deepEqual(problems, [],
    "a rule inside another rule's declarations never applies as written:\n  " + problems.join("\n  "));
});

test("the deposit's sub-lines get their own quieter style, at the top level", () => {
  const { topLevel } = walk(css);
  const note = topLevel.get(".totals div.depnote");
  assert.ok(note, ".totals div.depnote is not a top-level rule -- the deposit notes render as full-size money rows");
  assert.match(note, /display:\s*block/);
  assert.match(note, /font-size:\s*13px/);
});

test("a money row keeps its muted colour (the declaration the swallowed rule took with it)", () => {
  const { topLevel } = walk(css);
  const row = topLevel.get(".totals div");
  assert.ok(row, ".totals div has no top-level rule");
  assert.match(row, /display:\s*flex/);
  assert.match(row, /justify-content:\s*space-between/);
  assert.match(row, /color:\s*var\(--muted\)/);
});

test("the check goes red on the exact shape it was written for", () => {
  const broken =
    ".totals div{display:flex;justify-content:space-between;gap:22px;font-size:16px;\n" +
    "  /* a comment with a { brace } in it */\n" +
    "  .totals div.depnote{display:block;font-size:13px;color:var(--muted);margin-top:-4px}\n" +
    "            color:var(--muted)}\n";
  const { problems, topLevel } = walk(broken);
  assert.equal(problems.length, 1, "the walker did not flag a rule nested inside declarations");
  assert.match(problems[0], /\.totals div\.depnote/);
  assert.ok(!topLevel.has(".totals div.depnote"));
  // And rules inside an at-rule are fine.
  assert.deepEqual(walk("@media (max-width:560px){.wrap{padding:0}.a{b:c}}").problems, []);
});
