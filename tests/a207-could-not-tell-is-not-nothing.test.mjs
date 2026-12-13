// "We could not tell" must look different from "there is nothing".
//
// Five panels in website/admin.html threw a failed or forbidden read away and
// then rendered the resulting emptiness as reassurance. This is the project's
// signature bug class: a list with no rows, a query that failed and a
// permission refusal all render identically to the reader.
//
//   pricing_drift          error ? [] -> "Nothing visible to this account."
//                          printed directly under a note that EXPLICITLY
//                          promises an empty table "means no disagreement has
//                          ever been recorded, NOT that one is being hidden
//                          from you."
//   admin_release_audience error ? [] -> "no companies named", i.e. a live
//                          staged rollout reading as reaching nobody.
//   admin_error_summary    error ? [] -> bold 0 under "Crashes, 7 days" and
//                          "No crashes in the last 14 days".
//   auth_events_suppressed error ? 0  -> "the flood guard dropped nothing", on
//                          the one panel whose own text calls a flood "a sign
//                          of an attack".
//   app_errors (crashRows) crashSummaryNoRows was appended only inside
//                          `if (cur)`, so with no published release a failed
//                          read was never mentioned anywhere.
//
// Every one of these has a sibling that already does it right -- releaseError,
// signIns.eventsError, signIns.groupsError, mfaListError are all captured --
// so each fix follows that established shape rather than inventing one.
//
// The functions below are the REAL ones lifted out of the page; `peek` is
// appended to the same closure so the module-level variables they assign can
// be read back. Each section ends with a PLANTED FAILURE.
//
// Run:
//   node tests/a207-could-not-tell-is-not-nothing.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync("website/admin.html", "utf8");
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

const els = () => {
  const bag = {};
  return [bag, (id) => bag[id] || (bag[id] = { textContent: "", innerHTML: "", value: "", style: {} })];
};
const TR = (key, ...args) => key + (args.length ? "|" + args.join("|") : "");
const ESC = (s) => String(s ?? "");

// ===========================================================================
// 1. pricing_drift -- a failed read is not "no disagreement has ever happened"
// ===========================================================================

function runDrift(fnSrc, result) {
  const db = { from: () => { const q = { select: () => q, is: () => q, order: async () => result }; return q; } };
  // drift.loadError, not a separate variable: the rows and whether the read
  // answered travel together, so no caller can hold one without the other.
  const built = new Function("db", "drift",
    fnSrc + "\nreturn { loadDrift, peek: () => drift };")(db, []);
  return built;
}

test("loadDrift captures the read error instead of swallowing it", async () => {
  const b = runDrift(grab("loadDrift"), { data: null, error: { message: "permission denied for table pricing_drift" } });
  await b.loadDrift();
  assert.equal(b.peek().loadError, "permission denied for table pricing_drift",
    "the sibling panels capture releaseError and signIns.eventsError this way; this one threw the error away");
});

test("loadDrift leaves no stale error behind on a good read", async () => {
  const b = runDrift(grab("loadDrift"), { data: [{ id: "d1" }], error: null });
  await b.loadDrift();
  assert.equal(b.peek().loadError, "");
  assert.equal(b.peek().length, 1);
});

function runRenderDrift(fnSrc, { drift, driftError }) {
  const [bag, $] = els();
  const rows = drift.slice();
  rows.loadError = driftError;
  const fn = new Function("$", "tr", "esc", "drift", "driftGap", "day",
    "document", "loadDrift", "renderDrift", "secondFactorFresh", "db", "msg",
    fnSrc + "\nreturn renderDrift;")(
    $, TR, ESC, rows, () => "gap", () => "day",
    { querySelectorAll: () => [] }, async () => {}, () => {}, async () => true, {}, () => {});
  fn();
  return bag;
}

test("DEFECT: with the drift read refused, the panel must not say nothing was recorded", () => {
  const bag = runRenderDrift(grab("renderDrift"), { drift: [], driftError: "permission denied for table pricing_drift" });
  const shown = bag.driftRows.innerHTML + " " + bag.driftNote.innerHTML;
  assert.doesNotMatch(shown, /driftNoneVisible/,
    "'Nothing visible to this account.' under a note promising that means nothing was ever recorded is the lie");
  assert.match(shown, /driftLoadError/, "it must say the table could not be read, and why");
  assert.match(shown, /permission denied for table pricing_drift/);
});

test("a genuinely empty drift table still reads as empty", () => {
  const bag = runRenderDrift(grab("renderDrift"), { drift: [], driftError: "" });
  assert.match(bag.driftRows.innerHTML, /driftNoneVisible/);
});

test("PLANTED FAILURE: a renderDrift that ignores driftError says nothing was recorded", () => {
  const real = grab("renderDrift");
  const planted = real.replace("if (drift.loadError)", "if (false)");
  assert.notEqual(planted, real, "the plant must actually differ from the shipped function");
  const bag = runRenderDrift(planted, { drift: [], driftError: "permission denied" });
  assert.match(bag.driftRows.innerHTML, /driftNoneVisible/,
    "the plant must reach the reassuring sentence -- otherwise the check above proves nothing");
});

// ===========================================================================
// 2. the release audience -- "visible to nobody" vs "we could not read it"
// ===========================================================================

function runRenderReleases(fnSrc, { releases, releaseError, releaseAudience, releaseAudienceError }) {
  const [bag, $] = els();
  const fn = new Function("$", "tr", "esc", "day", "releases", "releaseError",
    "releaseAudience", "releaseAudienceError", "document", "adminAction", "ask",
    fnSrc + "\nreturn renderReleases;")(
    $, TR, ESC, () => "2026-11-24", releases, releaseError, releaseAudience, releaseAudienceError,
    { querySelectorAll: () => [] }, async () => true, async () => true);
  fn();
  return bag;
}

const LIMITED = [{
  id: "r-1", version_name: "1.915", version_code: 915, audience: "limited",
  is_mandatory: false, notes: "", released_at: "2026-11-20T00:00:00Z", download_url: null,
}];

test("DEFECT: an unread audience must not read as a rollout that reaches nobody", () => {
  const bag = runRenderReleases(grab("renderReleases"), {
    releases: LIMITED, releaseError: "", releaseAudience: [],
    releaseAudienceError: "permission denied for view admin_release_audience",
  });
  assert.doesNotMatch(bag.releaseRows.innerHTML, /releaseNoCompaniesNamed/,
    "a staged rollout that is live for somebody must not be drawn as 'visible to nobody'");
  assert.match(bag.releaseRows.innerHTML, /releaseAudienceUnread/,
    "it must say the list of companies could not be read");
});

test("a limited release with a genuinely empty audience still says so", () => {
  const bag = runRenderReleases(grab("renderReleases"), {
    releases: LIMITED, releaseError: "", releaseAudience: [], releaseAudienceError: "",
  });
  assert.match(bag.releaseRows.innerHTML, /releaseNoCompaniesNamed/);
});

test("names are still drawn when the audience read worked", () => {
  const bag = runRenderReleases(grab("renderReleases"), {
    releases: LIMITED, releaseError: "", releaseAudienceError: "",
    releaseAudience: [{ release_id: "r-1", company_name: "Hillsborough Fence" }],
  });
  assert.match(bag.releaseRows.innerHTML, /Hillsborough Fence/);
});

test("PLANTED FAILURE: ignoring releaseAudienceError brings back 'no companies named'", () => {
  const real = grab("renderReleases");
  const planted = real.replace(/releaseAudienceError/g, "''");
  assert.notEqual(planted, real, "the plant must actually differ from the shipped function");
  const [bag, $] = els();
  const fn = new Function("$", "tr", "esc", "day", "releases", "releaseError",
    "releaseAudience", "document", "adminAction", "ask",
    planted + "\nreturn renderReleases;")(
    $, TR, ESC, () => "d", LIMITED, "", [], { querySelectorAll: () => [] },
    async () => true, async () => true);
  fn();
  assert.match(bag.releaseRows.innerHTML, /releaseNoCompaniesNamed/,
    "the plant must print the misleading cell -- otherwise the check above proves nothing");
});

// ===========================================================================
// 3. crashes -- a bold 0 and "No crashes in the last 14 days" for a read that
//    never answered. The neighbouring tiles were deliberately made honest
//    about not-knowing (healthKnown ? usingIt : '—', versions.size || '—');
//    this is the one with no such guard.
// ===========================================================================

function runRenderCrashes(fnSrc, { crashesError, crashRows, cur, groups }) {
  const [bag, $] = els();
  const fn = new Function("$", "tr", "esc", "day", "currentBuild", "crashGroups",
    "crashCurrentOnly", "crashRows", "crashesError", "document",
    "markCrashGroupSeenVerified", "markCrashGroupSeen",
    fnSrc + "\nreturn renderCrashes;")(
    $, TR, ESC, () => "d", () => cur, () => groups, false, crashRows, crashesError,
    { querySelectorAll: () => [] }, async () => true, async () => true);
  fn();
  return bag;
}

test("DEFECT: a refused crash read must not print 'No crashes in the last 14 days'", () => {
  const bag = runRenderCrashes(grab("renderCrashes"), {
    crashesError: "permission denied for function admin_error_summary",
    crashRows: [], cur: null, groups: [],
  });
  assert.doesNotMatch(bag.errNote.textContent, /crashNoneLast14/,
    "nobody reports a crash -- they stop using the app -- so this panel saying 'none' when it could not ask is the worst of the five");
  assert.match(bag.errNote.textContent, /crashLoadError/);
  assert.match(bag.errNote.textContent, /permission denied for function admin_error_summary/);
});

test("a genuinely quiet fortnight still reads as quiet", () => {
  const bag = runRenderCrashes(grab("renderCrashes"), {
    crashesError: "", crashRows: [], cur: null, groups: [],
  });
  assert.match(bag.errNote.textContent, /crashNoneLast14/);
});

test("DEFECT: with no release published, an unreadable app_errors is still mentioned", () => {
  // crashRows === null is loadCrashRows() having failed. The note about it
  // used to live only inside `if (cur)`, and cur is null until a release is
  // published -- so this said nothing at all.
  const bag = runRenderCrashes(grab("renderCrashes"), {
    crashesError: "", crashRows: null, cur: null,
    groups: [{ members: [{}], message: "boom", where_at: "JobDetail", occurrences: 1, devices: 1, any_unseen: true }],
  });
  const text = (id) => (bag[id] || {}).textContent || "";
  const shown = text("errNote") + " " + text("crashSummary");
  assert.match(shown, /crashSummaryNoRows/,
    "which builds each problem came from could not be read, and that has to be said with or without a release");
});

test("with a release published, the summary still carries the note", () => {
  const bag = runRenderCrashes(grab("renderCrashes"), {
    crashesError: "", crashRows: null, cur: { code: 915, name: "1.915" },
    groups: [{ members: [{}], message: "boom", where_at: "JobDetail", occurrences: 1, devices: 1, any_unseen: true, onCurrent: true }],
  });
  assert.match(bag.crashSummary.textContent, /crashSummaryNoRows/);
});

test("PLANTED FAILURE: ignoring crashesError brings back the reassuring sentence", () => {
  const real = grab("renderCrashes");
  const planted = real.replace("if (crashesError)", "if (false)");
  assert.notEqual(planted, real, "the plant must actually differ from the shipped function");
  const bag = runRenderCrashes(planted, { crashesError: "permission denied", crashRows: [], cur: null, groups: [] });
  assert.match(bag.errNote.textContent, /crashNoneLast14/,
    "the plant must print 'No crashes in the last 14 days' -- otherwise the check above proves nothing");
});

test("DEFECT: the 'Crashes, 7 days' tile reads — when the read failed, not a bold 0", () => {
  const [bag, $] = els();
  const fn = new Function("$", "tr", "esc", "money", "clients", "crashes7d", "crashes7dError",
    "platformBlind", "healthOf", "companiesTruncated",
    grab("renderKpis") + "\nreturn renderKpis;")(
    $, TR, ESC, (n) => "$" + n, [], [], "admin_error_summary refused", "",
    () => ({ state: "absent" }), null);
  fn();
  assert.doesNotMatch(bag.stats.innerHTML, /<b>0<\/b><span>kpiCrashes7d/,
    "a bold 0 for a count nobody could read is the same lie as the sentence below it");
  assert.match(bag.stats.innerHTML, /<b>—<\/b><span>kpiCrashes7d/);
});

test("the crash tile still prints a real count", () => {
  const [bag, $] = els();
  const fn = new Function("$", "tr", "esc", "money", "clients", "crashes7d", "crashes7dError",
    "platformBlind", "healthOf", "companiesTruncated",
    grab("renderKpis") + "\nreturn renderKpis;")(
    $, TR, ESC, (n) => "$" + n, [], [{ occurrences: 4 }], "", "",
    () => ({ state: "absent" }), null);
  fn();
  assert.match(bag.stats.innerHTML, /<b>4<\/b><span>kpiCrashes7d/);
});

// ===========================================================================
// 4. the flood guard -- "dropped nothing" vs "we could not read what it threw
//    away", on the panel whose own text calls a flood a sign of an attack.
// ===========================================================================

function runLoadSignIns(result) {
  const signIns = { myId: null, events: [], eventsError: "", groups: [], groupsError: "", dropped: 0, droppedError: "" };
  const db = {
    auth: { getSession: async () => ({ data: { session: { user: { id: "u1" } } } }) },
    from: () => {
      const q = {
        select: () => q, eq: () => q, order: () => q, gte: () => q,
        limit: async () => result.suppressed ?? { data: [], error: null },
      };
      return q;
    },
    rpc: async () => ({ data: [], error: null }),
  };
  const fn = new Function("db", "signIns", "renderRecentSignIns", "UNVERIFIED_DAYS", "UNVERIFIED_GROUPS",
    grab("loadRecentSignIns") + "\nreturn loadRecentSignIns;")(
    db, signIns, () => {}, 7, 10);
  return { fn, signIns };
}

test("loadRecentSignIns captures the suppressed-rows read error", async () => {
  const h = runLoadSignIns({ suppressed: { data: null, error: { message: "permission denied for table auth_events_suppressed" } } });
  await h.fn();
  assert.equal(h.signIns.droppedError, "permission denied for table auth_events_suppressed",
    "signIns.eventsError and signIns.groupsError beside it are captured; this one was discarded as a 0");
});

function runRenderSignIns(fnSrc, signIns) {
  const [bag, $] = els();
  const fn = new Function("$", "tr", "esc", "signIns", "LANG", "AUTH_EVENT_LABELS",
    fnSrc + "\nreturn renderRecentSignIns;")($, TR, ESC, signIns, "en", {});
  fn();
  return bag;
}

test("DEFECT: an unread flood guard must not read as 'it dropped nothing'", () => {
  const bag = runRenderSignIns(grab("renderRecentSignIns"), {
    myId: null, events: [], eventsError: "", groups: [], groupsError: "",
    dropped: 0, droppedError: "permission denied for table auth_events_suppressed",
  });
  assert.match(bag.unverifiedMsg.textContent, /unverifiedDroppedUnread/,
    "this panel's own text calls a flood a sign of an attack, so silence about what the guard discarded is not acceptable");
});

test("a guard that really dropped nothing adds no note", () => {
  const bag = runRenderSignIns(grab("renderRecentSignIns"), {
    myId: null, events: [], eventsError: "", groups: [], groupsError: "", dropped: 0, droppedError: "",
  });
  assert.doesNotMatch(bag.unverifiedMsg.textContent, /unverifiedDropped/);
});

test("a guard that dropped reports still says how many", () => {
  const bag = runRenderSignIns(grab("renderRecentSignIns"), {
    myId: null, events: [], eventsError: "", groups: [], groupsError: "", dropped: 42, droppedError: "",
  });
  assert.match(bag.unverifiedMsg.textContent, /unverifiedDropped\|42/);
});

test("PLANTED FAILURE: dropping droppedError makes the attack signal silent again", () => {
  const real = grab("renderRecentSignIns");
  const planted = real.replace(/signIns\.droppedError/g, "''");
  assert.notEqual(planted, real, "the plant must actually differ from the shipped function");
  const bag = runRenderSignIns(planted, {
    myId: null, events: [], eventsError: "", groups: [], groupsError: "",
    dropped: 0, droppedError: "permission denied",
  });
  assert.equal(bag.unverifiedMsg.textContent, "",
    "the plant must say nothing at all -- otherwise the check above proves nothing");
});

// ===========================================================================
// 5. loadAll captures the two errors the renderers above now need.
// ===========================================================================

test("loadAll captures crashesError, crashes7dError and releaseAudienceError", async () => {
  const refused = { data: null, error: { message: "refused" } };
  const db = {
    rpc: async (fn) => {
      if (fn === "admin_companies") return { data: [{ id: "c1" }], error: null };
      if (fn === "admin_error_summary") return refused;
      return { data: null, error: { message: "refused" } };
    },
    from: () => {
      const q = {
        select: async () => refused, eq: () => q, in: async () => ({ data: [], error: null }),
        maybeSingle: async () => ({ data: null, error: null }),
      };
      return q;
    },
    auth: { getSession: async () => ({ data: { session: null } }) },
  };
  const built = new Function(
    "db", "$", "tr", "console", "esc",
    "myCompanyId", "clients", "companiesTruncated", "platformBlind", "paintPlatformBlind",
    "crashes", "crashesError", "crashes7d", "crashes7dError", "crashRows", "loadCrashRows",
    "releases", "releaseError", "releaseAudience", "releaseAudienceError",
    "loadDrift", "loadMfaStatus", "loadRecentSignIns",
    "renderKpis", "renderCompaniesTable", "renderCrashes", "renderReleases", "renderDrift", "renderAttention",
    grab("loadAll") + "\nreturn { loadAll, peek: () => ({ crashesError, crashes7dError, releaseAudienceError }) };")(
    db, (id) => ({ textContent: "", innerHTML: "", value: "", style: {} }), TR,
    { warn() {}, error() {} }, ESC,
    null, [], null, "", () => {},
    [], "", [], "", null, async () => null,
    [], "", [], "",
    async () => {}, async () => {}, async () => {},
    () => {}, () => {}, () => {}, () => {}, () => {}, () => {});
  await built.loadAll();
  const p = built.peek();
  assert.equal(p.crashesError, "refused", "the 14-day summary's error must survive to the panel that renders it");
  assert.equal(p.crashes7dError, "refused", "and the 7-day one, which feeds the KPI tile");
  assert.equal(p.releaseAudienceError, "refused", "releaseError on the line above is captured; this was not");
});
