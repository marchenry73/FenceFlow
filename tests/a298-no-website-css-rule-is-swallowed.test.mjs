// a298 -- NO CSS RULE ON ANY WEBSITE PAGE IS SWALLOWED BY ANOTHER.
//
//   node --test tests/a298-no-website-css-rule-is-swallowed.test.mjs
//
// WHY THIS EXISTS. a257 caught a rule on quote.html (.totals div.depnote)
// that sat inside another rule's declarations. Every brace balanced, so the
// page rendered, but the rule never applied as written: a browser with CSS
// nesting reads it as a descendant selector that matches nothing, and one
// without nesting drops it along with the declaration after it. a257 only
// read quote.html. This test reads every stylesheet the site ships: each
// page's <style> blocks (outside <script>, so the download builder's
// template strings aren't parsed as CSS) and every .css file under website/.
//
// WHAT IT CHECKS. A brace walker that skips comments and quoted strings fails
// on any rule opened while it's inside an ordinary style rule. At-rules
// (@media, @supports, @container, @layer) may hold rules. The site uses no
// intentional nesting, so a nested rule is allowed only when its selector
// starts with "&", which is unambiguous nesting syntax. It also fails on an
// unmatched or unclosed brace. Then it proves the walker goes red on the
// shape a257 was written for, and stays quiet on braces inside strings.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve, relative, join } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = resolve(ROOT, "website");

function listFiles(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    // The dev copy is generated from these same files at build time.
    if (e.isDirectory()) { if (e.name !== "dev" && e.name !== "node_modules") out.push(...listFiles(p)); }
    else if (/\.(html|css)$/.test(e.name) && !e.name.startsWith("zz-")) out.push(p);
  }
  return out.sort();
}

// Every stylesheet in an HTML page that the browser parses as CSS: <style>
// elements outside <script> and outside HTML comments.
export function pageStyles(src) {
  const bare = src
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "");
  return [...bare.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]);
}

// Blanks out comments and quoted strings (keeping offsets), so braces inside
// them are never read as structure.
function blank(css) {
  let out = "";
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      const stop = end < 0 ? css.length : end + 2;
      out += " ".repeat(stop - i);
      i = stop - 1;
    } else if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== ch && css[j] !== "\n") j += css[j] === "\\" ? 2 : 1;
      out += ch + " ".repeat(Math.max(0, Math.min(j, css.length) - i - 1)) + (j < css.length ? ch : "");
      i = j;
    } else {
      out += ch;
    }
  }
  return out;
}

export function walk(css) {
  const src = blank(css);
  const problems = [];
  const stack = []; // { at, selector }
  let preludeStart = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === ";") {
      preludeStart = i + 1;
    } else if (ch === "{") {
      const selector = src.slice(preludeStart, i).trim().replace(/\s+/g, " ");
      const parent = stack[stack.length - 1];
      if (parent && !parent.at && !selector.startsWith("&")) {
        problems.push(`"${selector}" is opened inside the declarations of "${parent.selector}"`);
      }
      stack.push({ at: selector.startsWith("@"), selector });
      preludeStart = i + 1;
    } else if (ch === "}") {
      if (!stack.pop()) problems.push(`an unmatched "}" at offset ${i}`);
      preludeStart = i + 1;
    }
  }
  for (const f of stack) problems.push(`"${f.selector}" is never closed`);
  return problems;
}

const files = listFiles(SITE);

test("the walk finds the site's stylesheets", () => {
  const names = files.map((f) => relative(SITE, f).replace(/\\/g, "/"));
  for (const must of ["quote.html", "dashboard.html", "index.html", "fence3d.html"]) {
    assert.ok(names.includes(must), `${must} was not found under website/`);
  }
  const sheets = files.flatMap((f) => (f.endsWith(".css") ? [1] : pageStyles(readFileSync(f, "utf8"))));
  assert.ok(sheets.length >= 8, `only ${sheets.length} stylesheets found -- the extractor is reading the wrong thing`);
});

for (const file of files) {
  const name = relative(SITE, file).replace(/\\/g, "/");
  test(`website/${name}: no style rule is opened inside another style rule`, () => {
    const src = readFileSync(file, "utf8");
    const sheets = file.endsWith(".css") ? [src] : pageStyles(src);
    const problems = sheets.flatMap((css, n) => walk(css).map((p) => `<style> #${n + 1}: ${p}`));
    assert.deepEqual(problems, [],
      "a rule inside another rule's declarations never applies as written:\n  " + problems.join("\n  "));
  });
}

// Stylesheets that scripts build as a chain of plain string literals, e.g.
// quote.html's buildQuoteDocument ('<style>' + ':root{...}' + ... +
// '</style>') or mail-render's mail frame. That's where a257's rule lived
// "flat and correct" in the saved copy, so it's held to the same check.
// Only literals joined by "+" are evaluated, never code; a chain holding
// anything else is reported, not guessed at.
const LIT = String.raw`(?:'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*")`;
const CHAIN = new RegExp(String.raw`(['"])<style>[\s\S]*?<\/style>\1`, "g");
const LITERALS_ONLY = new RegExp(String.raw`^\s*${LIT}(?:\s*\+\s*${LIT})*\s*$`);
export function builtStyles(js) {
  return [...js.matchAll(CHAIN)].map((m) => {
    const expr = m[0];
    if (!LITERALS_ONLY.test(expr)) return { error: expr.slice(0, 80) };
    const css = Function(`"use strict";return (${expr});`)();
    return { css: css.replace(/^<style>/, "").replace(/<\/style>$/, "") };
  });
}

const jsFiles = [
  ...files.filter((f) => f.endsWith(".html")),
  ...(function js(dir) {
    const out = [];
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) out.push(...js(p));
      else if (/\.m?js$/.test(e.name)) out.push(p);
    }
    return out;
  })(resolve(SITE, "js")),
];

test("script-built stylesheets: found, readable, and no rule swallowed", () => {
  const found = [];
  const problems = [];
  for (const file of jsFiles) {
    const name = relative(SITE, file).replace(/\\/g, "/");
    for (const s of builtStyles(readFileSync(file, "utf8"))) {
      found.push(name);
      if (s.error) problems.push(`${name}: a <style> chain holds more than string literals: ${s.error}`);
      else problems.push(...walk(s.css).map((p) => `${name}: ${p}`));
    }
  }
  for (const must of ["quote.html", "js/lib/mail-render.mjs"]) {
    assert.ok(found.includes(must), `no script-built <style> found in ${must} -- the extractor is reading the wrong thing`);
  }
  assert.deepEqual(problems, [],
    "a script-built stylesheet has a rule that never applies as written:\n  " + problems.join("\n  "));
});

test("the built-stylesheet reader evaluates literals only", () => {
  const ok = builtStyles(`const s='<style>'\n  +'.a{b:c}'\n  +".d{e:f}"\n  +'</style>';`);
  assert.deepEqual(ok, [{ css: ".a{b:c}.d{e:f}" }]);
  const code = builtStyles(`const s='<style>'+x()+'</style>';`);
  assert.equal(code.length, 1);
  assert.ok(code[0].error, "a chain with code in it must be reported, not evaluated");
});

test("the real pages go red when a rule is planted inside another (both paths)", () => {
  const quote = readFileSync(resolve(SITE, "quote.html"), "utf8");
  const plantedBuilt = quote.replace("+'.sub{", "+'.sub{.planted{color:red}");
  assert.notEqual(plantedBuilt, quote, "quote.html's built .sub rule moved -- update this plant");
  const built = builtStyles(plantedBuilt).flatMap((s) => walk(s.css));
  assert.ok(built.some((p) => p.includes(".planted")), "the script-built path missed a planted rule");

  const dash = readFileSync(resolve(SITE, "dashboard.html"), "utf8");
  const plantedPage = dash.replace(".biz-head h2{margin:0}", ".biz-head h2{margin:0;.planted{color:red}}");
  assert.notEqual(plantedPage, dash, "dashboard.html's .biz-head h2 rule moved -- update this plant");
  const page = pageStyles(plantedPage).flatMap((c) => walk(c));
  assert.ok(page.some((p) => p.includes(".planted")), "the in-body <style> path missed a planted rule");
});

test("the check goes red on the shape a257 was written for", () => {
  const broken =
    ".totals div{display:flex;font-size:16px;\n" +
    "  /* a comment with a { brace } in it */\n" +
    "  .totals div.depnote{display:block;font-size:13px}\n" +
    "            color:var(--muted)}\n";
  const problems = walk(broken);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /\.totals div\.depnote/);
});

test("at-rules, & nesting and braces in strings stay quiet; imbalance does not", () => {
  assert.deepEqual(walk("@media (max-width:560px){.wrap{padding:0}.a{b:c}}"), []);
  assert.deepEqual(walk("@supports (display:grid){@media print{.a{b:c}}}"), []);
  assert.deepEqual(walk(".a{color:red;&:hover{color:blue}}"), []);
  assert.deepEqual(walk('.a::before{content:"{"}.b{content:\'}\'}'), []);
  assert.equal(walk(".a{color:red").length, 1);
  assert.equal(walk(".a{color:red}}").length, 1);
});

test("<style> inside <script> or an HTML comment is not read as page CSS", () => {
  const page =
    "<head><style>.a{b:c}</style><!-- <style>.x{.y{}}</style> --></head>" +
    "<script>const doc = `<style>.z{${v}}</style>`;</script>";
  assert.deepEqual(pageStyles(page), [".a{b:c}"]);
});
