// /dev/admin.html was a fully armed platform console pointed at the LIVE
// database, under a banner promising the opposite -- and the name over the
// door was still the one with a trademark collision on it.
//
// 1. THE DEV COPY.
//    scripts/build-dev-site.mjs copies EVERY file in website/ into dist/dev/
//    and generates a config with ENV 'dev', REQUIRE_SANDBOX true, and the LIVE
//    url and key, because there is one Supabase project and a second is not
//    free. REQUIRE_SANDBOX is enforced in exactly ONE place on the whole site:
//    website/dashboard.html, which refuses any company that is not a sandbox
//    and fails closed when it cannot tell (tests/a155-dev-office-opens-only-
//    for-a-sandbox.test.mjs). admin.html never read it -- only SUPABASE_URL
//    and SUPABASE_KEY. So the owner could open /dev/admin.html, read "nothing
//    here reaches a real customer", and from there suspend a real company,
//    remove one into the recycle bin, grant open access, apply a special and
//    send a real invitation to a real inbox.
//
//    There is no sandbox version of this page: the platform itself is its
//    subject, so it refuses outright rather than filtering. Both halves are
//    checked here -- the page refuses, AND the build no longer ships it into
//    /dev/ at all. Defence in depth: the page can be opened from anywhere.
//
// 2. THE NAME.
//    The wordmark was `Fence<span>Flow</span>`, a name split by a tag, which
//    is why a rename sweep could not see it. There is a live USPTO application
//    on the shorter name (MEMORY.md, "FenceFlow name collision"), so the
//    product is FenceFlowApp.
//
// Run:
//   node tests/a209-dev-admin-refuses-and-says-its-name.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ADMIN = join(ROOT, "website", "admin.html");
const src = readFileSync(ADMIN, "utf8");
const code = src
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^[ \t]*\/\/.*$/gm, "");

function makeGrab(text) {
  return (name) => {
    let start = text.indexOf("function " + name + "(");
    if (start < 0) throw new Error("not found: " + name);
    if (text.slice(start - 6, start) === "async ") start -= 6;
    let i = text.indexOf("{", text.indexOf(")", start)), depth = 0;
    for (let j = i; j < text.length; j++) {
      if (text[j] === "{") depth++;
      else if (text[j] === "}") { depth--; if (!depth) return text.slice(start, j + 1); }
    }
    throw new Error("unbalanced: " + name);
  };
}
const grab = makeGrab(code);

// ===========================================================================
// 1. The page refuses to open under REQUIRE_SANDBOX.
// ===========================================================================

function runGate(fnSrc, config) {
  const bag = {};
  const $ = (id) => bag[id] || (bag[id] = { textContent: "", innerHTML: "", style: {} });
  const tr = (key, ...args) => key + (args.length ? "|" + args.join("|") : "");
  const calls = { gate: [], loadAll: 0, signOut: 0, rpc: [] };
  const db = {
    rpc: async (fn) => { calls.rpc.push(fn); return { data: true, error: null }; },
    from: () => { const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: { is_platform_admin: true }, error: null }) }; return q; },
    auth: { signOut: async () => { calls.signOut++; return {}; } },
  };
  const fn = new Function("db", "$", "tr", "showGate", "loadAll", "window",
    "document", "switchView", "storeGet", "dataReady",
    fnSrc + "\nreturn afterSignedIn;")(
    db, $, tr, (w) => calls.gate.push(w), async () => { calls.loadAll++; },
    { FENCEFLOW_CONFIG: config },
    { body: { classList: { add() {} } } }, () => {}, () => null, false);
  return { fn, bag, calls };
}

const SESSION = { user: { id: "u-1", email: "marchenry73@gmail.com" } };
const gateSrc = grab("afterSignedIn");

test("DEFECT: under REQUIRE_SANDBOX the platform console refuses to open", async () => {
  const h = runGate(gateSrc, { ENV: "dev", REQUIRE_SANDBOX: true, SUPABASE_URL: "https://live", SUPABASE_KEY: "k" });
  await h.fn(SESSION);
  assert.equal(h.calls.loadAll, 0,
    "the dev copy must not load a console that can suspend a real company and mail a real inbox");
  assert.ok(h.calls.gate.includes("signInPanel"), "the gate must stay up");
  assert.match(h.bag.gateMsg.textContent, /adminNoDevCopy/,
    "and it must say clearly WHY, not just fail to open");
});

test("the live console is untouched: no REQUIRE_SANDBOX, and it opens", async () => {
  const h = runGate(gateSrc, { ENV: "prod", SUPABASE_URL: "https://live", SUPABASE_KEY: "k" });
  await h.fn(SESSION);
  assert.equal(h.calls.loadAll, 1, "POSITIVE CONTROL: the refusal above must be the config, not a broken gate");
});

test("a missing config object does not accidentally refuse", async () => {
  const h = runGate(gateSrc, undefined);
  await h.fn(SESSION);
  assert.equal(h.calls.loadAll, 1);
});

test("PLANTED FAILURE: without the guard the dev copy opens on the live database", async () => {
  const planted = gateSrc.replace(/REQUIRE_SANDBOX/g, "NOTHING_AT_ALL");
  assert.notEqual(planted, gateSrc, "the plant must actually differ from the shipped function");
  const h = runGate(planted, { ENV: "dev", REQUIRE_SANDBOX: true });
  await h.fn(SESSION);
  assert.equal(h.calls.loadAll, 1,
    "the plant must open the armed console -- otherwise the check above proves nothing");
});

test("the live config still carries no REQUIRE_SANDBOX, so the real console is never refused", () => {
  assert.doesNotMatch(readFileSync(join(ROOT, "website", "config.js"), "utf8"), /REQUIRE_SANDBOX/);
});

// ===========================================================================
// 2. The build no longer ships admin.html into /dev/.
//    Built into the OS temp directory, never inside the repo: a generated page
//    in the tree is counted by every repo-wide scan (see a155's own note).
// ===========================================================================

const BUILD = join(tmpdir(), `ff-a209-${process.pid}`);

test("the generator leaves admin.html out of /dev/ and still differs by config.js alone", () => {
  rmSync(BUILD, { recursive: true, force: true });
  let out = "";
  try {
    out = execFileSync(process.execPath,
      [join(ROOT, "scripts", "build-dev-site.mjs"), "--out", BUILD], { encoding: "utf8" });
  } catch (e) {
    out = `FAILED: ${e.stdout ?? ""}${e.stderr ?? ""}`;
  }
  try {
    assert.match(out, /differing in config\.js alone/,
      "the one-difference guarantee a155 asserts must survive the exclusion");
    assert.ok(existsSync(join(BUILD, "admin.html")),
      "POSITIVE CONTROL: the LIVE console is still published");
    assert.ok(!existsSync(join(BUILD, "dev", "admin.html")),
      "a fully armed platform console pointed at the live database must not be published under /dev/");
    assert.ok(existsSync(join(BUILD, "dev", "dashboard.html")),
      "the dev OFFICE is the point of /dev/ and must still be there");
    assert.ok(existsSync(join(BUILD, "dev", "config.js")));
    assert.match(out, /admin\.html/,
      "the build must SAY it left the console out, so nobody wonders where it went");
  } finally {
    rmSync(BUILD, { recursive: true, force: true });
  }
});

// ===========================================================================
// 3. The name over the door.
// ===========================================================================

const logo = (text) => (text.match(/<a class="logo"[\s\S]*?<\/a>/) || [""])[0];

test("DEFECT: the wordmark reads FenceFlowApp, the name without the collision", () => {
  const mark = logo(src);
  assert.ok(mark.length > 20, "the header wordmark must still be findable");
  const words = mark.replace(/<[^>]*>/g, "");
  assert.match(words, /FenceFlowApp/,
    "a name split across a tag is why the rename sweep could not see this one");
  assert.doesNotMatch(words, /FenceFlow(?!App)/,
    "there is a live USPTO application on the shorter name");
});

test("PLANTED FAILURE: the check catches the split wordmark it replaced", () => {
  const planted = src.replaceAll("Fence<span>FlowApp</span>", "Fence<span>Flow</span>");
  assert.notEqual(planted, src, "the plant must actually differ from the shipped page");
  const words = logo(planted).replace(/<[^>]*>/g, "");
  assert.doesNotMatch(words, /FenceFlowApp/);
  assert.match(words, /FenceFlow(?!App)/,
    "the plant must read FenceFlow -- otherwise the check above proves nothing");
});
