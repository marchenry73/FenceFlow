// "Mark seen" reported success having changed nothing.
//
// admin_mark_errors_seen(msg, wh) as DEPLOYED puts its platform-admin check
// inside the UPDATE's WHERE clause and returns void, so a caller who fails
// is_platform_admin() -- most concretely an admin whose second factor has gone
// stale server-side -- gets { error: null } with zero rows changed. Identical
// to a real success. adminAction() and markCrashGroupSeen() both treat `error`
// as the one failure signal, so the button cleared, loadAll() ran, and the
// crash row came back still unhandled with no explanation.
//
// tests/a14-admin-mark-errors-seen-honest.test.mjs already proves that once a
// refusal IS returned it survives the reload. This file covers the half that
// no error can cover: verify the effect instead of trusting silence.
//
// The verification has to be written so it cannot fall into the same trap. A
// re-read that merely fails to find an unseen row would be satisfied by a
// read that was itself filtered to zero rows by the same is_platform_admin()
// predicate -- an empty answer reading as good news, one layer down. So the
// re-read demands rows back and inspects them: no rows at all is "could not
// tell", never "marked".
//
// The server-side half is NOT applied and is deliberately not applied by this
// wave: supabase_admin_mark_errors_seen_fix.sql.
//
// Run:
//   node tests/a208-mark-seen-is-verified-not-trusted.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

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

const GROUP = {
  members: [{ message: "Cannot read properties of undefined", where_at: "JobDetail", any_unseen: true }],
};

// Builds the real markCrashGroupSeenVerified() with markCrashGroupSeen() and
// the app_errors re-read stubbed, so this file tests exactly the one thing a14
// cannot: what happens when the RPC reports nothing wrong.
// Absent entirely before this wave, and a module-level grab() for a missing
// function throws before node:test can report anything -- a crashing harness
// reads as a broken run rather than as a failing check. So both sources are
// fetched tolerantly and every test asserts they are there.
const lazy = (n) => { try { return grab(n); } catch (e) { return null; } };
const verifiedSrc = lazy("markCrashGroupSeenVerified");
const confirmSrc = lazy("markSeenConfirmed");
const haveBoth = () => {
  assert.ok(verifiedSrc, "markCrashGroupSeenVerified() is not in website/admin.html at all");
  assert.ok(confirmSrc, "markSeenConfirmed() is not in website/admin.html at all");
};

function run(fnSrc, { ran = true, reread }) {
  const bag = {};
  const $ = (id) => bag[id] || (bag[id] = { textContent: "", innerHTML: "", style: {}, disabled: false });
  const tr = (key, ...args) => key + (args.length ? "|" + args.join("|") : "");
  const calls = { marked: 0, reads: 0 };
  const db = {
    from: () => {
      const q = {
        select: () => q, eq: () => q,
        limit: async () => { calls.reads++; return reread; },
      };
      return q;
    },
  };
  const fn = new Function("$", "tr", "db", "markCrashGroupSeen", "markSeenConfirmed",
    fnSrc + "\nreturn markCrashGroupSeenVerified;")(
    $, tr, db, async () => { calls.marked++; return ran; },
    // markSeenConfirmed is the page's own helper; lifted in alongside so the
    // real one is what runs, against the stubbed db above.
    new Function("db", grab("markSeenConfirmed") + "\nreturn markSeenConfirmed;")(db));
  return { fn, bag, calls, said: () => (bag.msg || {}).textContent || "" };
}

test("the Mark seen button is wired to the VERIFYING wrapper", () => {
  assert.match(code, /markCrashGroupSeenVerified\(shown\[/,
    "renderCrashes() must call the wrapper that checks the effect, not the bare call that trusts silence");
});

test("a real success: the row comes back marked, and nothing is said", async () => {
  haveBoth();
  const h = run(verifiedSrc, { reread: { data: [{ id: 1, seen: true }], error: null } });
  assert.equal(await h.fn(GROUP, null), true);
  assert.equal(h.calls.marked, 1);
  assert.ok(h.calls.reads > 0, "the effect must be re-read, not assumed");
  assert.equal(h.said(), "", "a confirmed success leaves no message behind");
});

test("DEFECT: zero rows changed must not be reported as success", async () => {
  haveBoth();
  const h = run(verifiedSrc, { reread: { data: [{ id: 1, seen: false }], error: null } });
  assert.equal(await h.fn(GROUP, null), false,
    "the row is still unhandled, so the button must not report that it worked");
  assert.match(h.said(), /crashMarkSeenDidNothing/,
    "it must say plainly that nothing changed");
});

test("DEFECT: a re-read filtered to zero rows is 'could not tell', NEVER 'marked'", async () => {
  haveBoth();
  // The same is_platform_admin() predicate that silently matched no rows in
  // the UPDATE also governs the SELECT policy on app_errors. A verification
  // that read "no unseen rows found, so it worked" would be the identical bug
  // one layer down.
  const h = run(verifiedSrc, { reread: { data: [], error: null } });
  assert.equal(await h.fn(GROUP, null), false,
    "an empty answer is not a confirmation -- this is the trap the verification itself had to avoid");
  assert.match(h.said(), /crashMarkSeenUnconfirmed/);
});

test("a re-read that errored says so rather than claiming either way", async () => {
  haveBoth();
  const h = run(verifiedSrc, { reread: { data: null, error: { message: "network down" } } });
  assert.equal(await h.fn(GROUP, null), false);
  assert.match(h.said(), /crashMarkSeenUnconfirmed/);
});

test("a refusal that DID come back as an error is left to the inner call", async () => {
  haveBoth();
  const h = run(verifiedSrc, { ran: false, reread: { data: [{ id: 1, seen: false }], error: null } });
  assert.equal(await h.fn(GROUP, null), false);
  assert.equal(h.calls.reads, 0,
    "markCrashGroupSeen() already reported it -- re-reading would only overwrite that message");
});

test("PLANTED FAILURE: a wrapper that trusts the absence of an error reports success", async () => {
  haveBoth();
  const planted = verifiedSrc.replace("const confirmed = await markSeenConfirmed",
    "const confirmed = true || await markSeenConfirmed");
  assert.notEqual(planted, verifiedSrc, "the plant must actually differ from the shipped function");
  const h = run(planted, { reread: { data: [], error: null } });
  assert.equal(await h.fn(GROUP, null), true,
    "the plant must report success for a call that changed nothing -- otherwise the checks above prove nothing");
  assert.equal(h.said(), "");
});

// ---------------------------------------------------------------------------
// markSeenConfirmed() on its own, including the pair it cannot even ask about.
// ---------------------------------------------------------------------------

function confirmer(reread) {
  const db = { from: () => { const q = { select: () => q, eq: () => q, limit: async () => reread }; return q; } };
  return new Function("db", grab("markSeenConfirmed") + "\nreturn markSeenConfirmed;")(db);
}

test("markSeenConfirmed: every row marked -> true", async () => {
  haveBoth();
  assert.equal(await confirmer({ data: [{ seen: true }, { seen: true }], error: null })(GROUP.members), true);
});

test("markSeenConfirmed: one row still unseen -> false", async () => {
  haveBoth();
  assert.equal(await confirmer({ data: [{ seen: true }, { seen: false }], error: null })(GROUP.members), false);
});

test("markSeenConfirmed: no rows -> null, because the row we just wrote must still be there", async () => {
  haveBoth();
  assert.equal(await confirmer({ data: [], error: null })(GROUP.members), null);
});

test("markSeenConfirmed: a null message or screen cannot be asked about -> null", async () => {
  haveBoth();
  const fn = confirmer({ data: [{ seen: true }], error: null });
  assert.equal(await fn([{ message: null, where_at: "JobDetail" }]), null);
  assert.equal(await fn([]), null);
});

// ---------------------------------------------------------------------------
// The server-side half the owner still has to apply.
// ---------------------------------------------------------------------------

test("the unapplied SQL fix is still named in the page and still on disk", () => {
  assert.match(src, /supabase_admin_mark_errors_seen_fix\.sql/,
    "the real fix is server-side and the page must keep pointing at it");
  assert.ok(existsSync("supabase_admin_mark_errors_seen_fix.sql"));
  assert.match(readFileSync("supabase_admin_mark_errors_seen_fix.sql", "utf8"), /raise exception/,
    "that file is what makes the function raise instead of matching zero rows silently");
});
