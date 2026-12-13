// THE DOOR AND THE DATA MUST ASK ONE QUESTION.
//
// website/admin.html's gate read the COLUMN profiles.is_platform_admin. Every
// read behind that gate is authorised by the FUNCTION is_platform_admin(),
// which demands strictly more: the flag, AND lower(email) = the one address
// the function names, AND admin_second_factor_ok().
//
// Those are not the same question, and this is the project's signature bug
// class -- an empty answer reads as good news. admin_companies() FILTERS
// rather than raises (`where is_platform_admin() and c.deleted_at is null`
// inside the query), so a caller who passes the column and fails the function
// gets zero rows with error: null. The console then opened in full and read
//
//     Companies 0   On trial 0   Paying 0   MRR $0
//     "No crashes in the last 14 days"   empty recycle bin   empty audit log
//
// which is indistinguishable from a platform with no customers. The most
// concrete way in: a SECOND profile carrying is_platform_admin on another
// address (marc@fenceflowapp.com).
//
// admin_companies_count() is not a usable control -- it is
// `where is_platform_admin()` too and answers 0 for the same caller. But
// db.rpc('is_platform_admin') is callable by `authenticated` and hands back
// the boolean itself, so that is what the door asks now.
//
// The page's one existing mitigation for this hazard (the is_sandbox batch
// read, whose own comment names "an empty array with NO error") derives its
// ids from `clients`, so when clients is empty it never runs at all.
//
// Section 1 runs the REAL afterSignedIn() lifted out of the page, section 2
// the REAL loadAll(), and each has a PLANTED FAILURE that puts the pre-fix
// shape back and proves these checks can fail.
//
// Run:
//   node tests/a205-admin-door-and-data-ask-one-question.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("website/admin.html", "utf8");

// Full-line comments only, same shape as
// tests/a155-dev-office-opens-only-for-a-sandbox.test.mjs: a "must not
// contain" assertion that matches the explanatory comment written beside the
// fix proves nothing, and this repo has been bitten by exactly that.
const code = src
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^[ \t]*\/\/.*$/gm, "");

// Brace-counted extraction, identical to tests/a14-admin-mark-errors-seen-honest
// .test.mjs's makeGrab(): the REAL shipped function, never a paraphrase.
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
// Section 1 -- afterSignedIn(): the door asks the FUNCTION.
// ===========================================================================

const SESSION = { user: { id: "u-1", email: "marc@fenceflowapp.com" } };

function runGate(fnSrc, { probe, profile, config = {} }) {
  const els = {};
  const $ = (id) => els[id] || (els[id] = { textContent: "", innerHTML: "", style: {} });
  const tr = (key, ...args) => key + (args.length ? "|" + args.join("|") : "");
  const calls = { rpc: [], gate: [], signOut: 0, loadAll: 0, from: [] };
  const db = {
    rpc: async (fn) => { calls.rpc.push(fn); return probe; },
    from: (t) => {
      calls.from.push(t);
      const q = {
        select: () => q, eq: () => q,
        maybeSingle: async () => profile || { data: null, error: null },
        in: async () => ({ data: [], error: null }),
      };
      return q;
    },
    auth: { signOut: async () => { calls.signOut++; return {}; } },
  };
  const showGate = (which) => { calls.gate.push(which); };
  const loadAll = async () => { calls.loadAll++; };
  const win = { FENCEFLOW_CONFIG: config };
  const fn = new Function("db", "$", "tr", "showGate", "loadAll", "window",
    "document", "switchView", "storeGet", "dataReady",
    fnSrc + "\nreturn afterSignedIn;")(db, $, tr, showGate, loadAll, win,
    { body: { classList: { add() {} } } }, () => {}, () => null, false);
  return { fn, els, calls, $ };
}

const gateSrc = grab("afterSignedIn");

test("the gate asks db.rpc('is_platform_admin') -- the same question the data asks", () => {
  assert.match(gateSrc, /db\.rpc\('is_platform_admin'\)/,
    "the door must ask the FUNCTION, not the profiles column, because the function is what authorises every read behind it");
});

test("a real platform admin is let in", async () => {
  const h = runGate(gateSrc, { probe: { data: true, error: null } });
  await h.fn(SESSION);
  assert.equal(h.calls.loadAll, 1, "the console must load for the account the server says is a platform admin");
  assert.equal(h.els.app.style.display, "", "#app must be shown");
  assert.equal(h.calls.signOut, 0);
});

test("DEFECT: the column says staff and the FUNCTION refuses -- the console must NOT open", async () => {
  const h = runGate(gateSrc, {
    probe: { data: false, error: null },
    profile: { data: { is_platform_admin: true }, error: null },
  });
  await h.fn(SESSION);
  assert.equal(h.calls.loadAll, 0,
    "this is the whole defect: loading the console here paints Companies 0 / MRR $0 / 'No crashes', which reads as a platform with no customers");
  assert.ok(h.calls.gate.includes("signInPanel"), "the door must stay shut");
  const said = h.els.gateMsg.textContent + " " + h.els.gateMsg.innerHTML;
  assert.match(said, /adminFlagButNoAccess/,
    "it must say that the account is flagged as staff but the server still refuses the platform data");
  assert.equal(h.calls.signOut, 0,
    "a staff account must NOT be signed out over this -- the likely cause is a second factor that went stale server-side");
});

test("an ordinary company owner is still shown the door, and this page's own session ends", async () => {
  const h = runGate(gateSrc, {
    probe: { data: false, error: null },
    profile: { data: { is_platform_admin: false }, error: null },
  });
  await h.fn(SESSION);
  assert.equal(h.calls.loadAll, 0);
  assert.equal(h.calls.signOut, 1, "unchanged behaviour for a non-staff account");
  assert.match(h.els.gateMsg.innerHTML, /notAdminNotice/);
});

test("a probe that FAILED is not an answer: say so and leave the session alone", async () => {
  const h = runGate(gateSrc, { probe: { data: null, error: { message: "network down" } } });
  await h.fn(SESSION);
  assert.equal(h.calls.loadAll, 0, "a failed check must not open the console");
  assert.equal(h.calls.signOut, 0, "nor sign the real admin out -- password and code again over a network blip");
  assert.match(h.els.gateMsg.textContent, /staffCheckFailed\|network down/);
});

test("PLANTED FAILURE: a door that trusts the column opens the all-zeros console", async () => {
  // The pre-fix shape, derived from the shipped source rather than retyped:
  // the probe is replaced by an unconditional yes, which is exactly what
  // reading only profiles.is_platform_admin amounted to for an account whose
  // flag is set.
  const planted = gateSrc.replace(
    "await db.rpc('is_platform_admin')",
    "{ data: true, error: null }");
  assert.notEqual(planted, gateSrc, "the plant must actually differ from the shipped function");
  const h = runGate(planted, {
    probe: { data: false, error: null },
    profile: { data: { is_platform_admin: true }, error: null },
  });
  await h.fn(SESSION);
  assert.equal(h.calls.loadAll, 1,
    "the plant must open the console -- if it does not, the test above cannot fail and proves nothing");
});

// ===========================================================================
// Section 2 -- loadAll(): belt as well as braces.
//
// Zero companies with no error is the reading that must never be painted as
// a fact unless the probe says this account really can see the platform.
// ===========================================================================

function runLoadAll(fnSrc, { companies, probe }) {
  const els = {};
  const $ = (id) => els[id] || (els[id] = { textContent: "", innerHTML: "", style: {} });
  const tr = (key, ...args) => key + (args.length ? "|" + args.join("|") : "");
  const calls = { rpc: [], blind: [], render: [], load: [] };
  const spy = (name, bag) => (...a) => { bag.push(name); return a; };
  const db = {
    rpc: async (fn) => {
      calls.rpc.push(fn);
      if (fn === "admin_companies") return companies;
      if (fn === "is_platform_admin") return probe;
      return { data: null, error: { message: "not stubbed: " + fn } };
    },
    from: () => {
      const q = {
        select: () => q, eq: () => q, is: () => q, gte: () => q, order: () => q,
        limit: async () => ({ data: [], error: null }),
        in: async () => ({ data: [], error: null }),
        maybeSingle: async () => ({ data: null, error: null }),
        range: async () => ({ data: [], error: null }),
        then: undefined,
      };
      return q;
    },
    auth: { getSession: async () => ({ data: { session: null } }) },
  };
  const fn = new Function(
    "db", "$", "tr", "console", "esc",
    "myCompanyId", "clients", "companiesTruncated", "platformBlind", "paintPlatformBlind",
    "crashes", "crashesError", "crashes7d", "crashes7dError", "crashRows", "loadCrashRows",
    "releases", "releaseError", "releaseAudience", "releaseAudienceError",
    "loadDrift", "loadMfaStatus", "loadRecentSignIns",
    "renderKpis", "renderCompaniesTable", "renderCrashes", "renderReleases", "renderDrift", "renderAttention",
    fnSrc + "\nreturn loadAll;")(
    db, $, tr, { warn() {}, error() {} }, (s) => String(s),
    null, [], null, "", (t) => { calls.blind.push(t); },
    [], "", [], "", null, async () => [],
    [], "", [], "",
    spy("loadDrift", calls.load), spy("loadMfa", calls.load), spy("loadSignIns", calls.load),
    spy("kpis", calls.render), spy("companies", calls.render),
    spy("crashes", calls.render), spy("releases", calls.render), spy("drift", calls.render),
    spy("attention", calls.render));
  return { fn, els, calls, $ };
}

const loadAllSrc = grab("loadAll");

test("zero companies AND a probe that says no -> say the account cannot see the platform", async () => {
  const h = runLoadAll(loadAllSrc, {
    companies: { data: [], error: null },
    probe: { data: false, error: null },
  });
  await h.fn();
  assert.ok(h.calls.rpc.includes("is_platform_admin"),
    "an empty list with no error must be checked against the probe before it is believed");
  assert.equal(h.calls.blind.length, 1, "the console must paint the 'cannot see' sentence");
  assert.match(h.calls.blind[0], /platformBlindNotVisible/);
  assert.ok(!h.calls.load.length,
    "it must not go on to load crashes, releases, drift and sign-ins as if zero were the answer");
});

test("paintPlatformBlind puts the sentence in every panel that would read zero", () => {
  const bag = {};
  const $ = (id) => bag[id] || (bag[id] = { textContent: "", innerHTML: "", style: {} });
  const fn = new Function("$", "esc",
    grab("paintPlatformBlind") + "\nreturn paintPlatformBlind;")($, (x) => String(x));
  fn("this account cannot see the platform data");
  for (const id of ["msg", "errNote", "releaseNote"]) {
    assert.match(bag[id].textContent, /cannot see the platform data/, id + " must carry it");
  }
  assert.match(bag.driftRows.innerHTML, /cannot see the platform data/);
  assert.equal(bag.errRows.innerHTML, "", "and the panels themselves are emptied, not left with stale rows");
  assert.equal(bag.releaseRows.innerHTML, "");
});

test("zero companies and a probe that FAILED is also not 'no customers'", async () => {
  const h = runLoadAll(loadAllSrc, {
    companies: { data: [], error: null },
    probe: { data: null, error: { message: "jwt expired" } },
  });
  await h.fn();
  assert.equal(h.calls.blind.length, 1);
  assert.match(h.calls.blind[0], /platformBlindProbeFailed\|jwt expired/);
});

test("zero companies and a probe that says YES really is an empty platform, and paints", async () => {
  const h = runLoadAll(loadAllSrc, {
    companies: { data: [], error: null },
    probe: { data: true, error: null },
  });
  await h.fn();
  assert.equal(h.calls.blind.length, 0, "a genuinely empty platform must still render normally");
  assert.ok(h.calls.load.includes("loadDrift"), "the rest of the console must load");
  assert.ok(h.calls.render.includes("kpis"));
});

test("with companies to show, the probe is not asked for -- no extra round trip", async () => {
  const h = runLoadAll(loadAllSrc, {
    companies: { data: [{ id: "c1", name: "A" }], error: null },
    probe: { data: false, error: null },
  });
  await h.fn();
  assert.ok(!h.calls.rpc.includes("is_platform_admin"),
    "rows came back, so the question is already answered");
  assert.equal(h.calls.blind.length, 0);
});

test("PLANTED FAILURE: without the zero-row check, all-zeros is painted as a fact", async () => {
  const planted = loadAllSrc.replace("if (!clients.length) {", "if (false) {");
  assert.notEqual(planted, loadAllSrc, "the plant must actually differ from the shipped function");
  const h = runLoadAll(planted, {
    companies: { data: [], error: null },
    probe: { data: false, error: null },
  });
  await h.fn();
  assert.equal(h.calls.blind.length, 0,
    "the plant must paint zeros silently -- otherwise the checks above could not fail");
  assert.ok(h.calls.render.includes("kpis"), "and it goes right on to paint the KPI tiles");
});

// ===========================================================================
// Section 3 -- the tiles themselves say '—', not 0, while the page is blind.
// ===========================================================================

test("renderKpis prints — for every tile while platformBlind is set", () => {
  const kpiSrc = grab("renderKpis");
  const els = {};
  const $ = (id) => els[id] || (els[id] = { textContent: "", innerHTML: "", style: {} });
  const fn = new Function("$", "tr", "esc", "money", "clients", "crashes7d", "crashes7dError",
    "platformBlind", "healthOf", "companiesTruncated",
    kpiSrc + "\nreturn renderKpis;")(
    $, (k) => k, (s) => String(s), (n) => "$" + n, [], [], "", "blind-sentence",
    () => ({ state: "absent" }), null);
  fn();
  const html = els.stats.innerHTML;
  assert.ok(!/<b>0/.test(html), "a bold 0 while the page cannot see the platform is the lie this fixes");
  assert.ok((html.match(/—/g) || []).length >= 6, "every count tile reads — instead");
});

test("PLANTED FAILURE: the tile check catches a renderKpis that ignores platformBlind", () => {
  const kpiSrc = grab("renderKpis");
  const planted = kpiSrc.replace(/platformBlind/g, "false");
  assert.notEqual(planted, kpiSrc, "the plant must differ");
  const els = {};
  const $ = (id) => els[id] || (els[id] = { textContent: "", innerHTML: "", style: {} });
  const fn = new Function("$", "tr", "esc", "money", "clients", "crashes7d", "crashes7dError",
    "healthOf", "companiesTruncated",
    planted + "\nreturn renderKpis;")(
    $, (k) => k, (s) => String(s), (n) => "$" + n, [], [], "",
    () => ({ state: "absent" }), null);
  fn();
  assert.match(els.stats.innerHTML, /<b>0/,
    "the plant must print a bold 0 -- otherwise the check above proves nothing");
});
