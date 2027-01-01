// a825: the team code on the office's Team tab.
//
// Since r18 a person joins with a team code of the company's own, and the
// company id is refused. No screen of the office showed that code or let the
// owner replace it (crew_join_code() and rotate_join_code() had no caller).
//
// The real functions are lifted out of the office and run on a small fake page
// and a database that answers as r18 does. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const SRC = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const start = SRC.indexOf("let teamCode = ''"), end = SRC.indexOf("/* Product keys. mint_device_key", start);
assert.ok(start > 0 && end > start, "the team code's functions are in the office");

const OLD = "11111111-0000-4000-8000-000000000825", NEW = "22222222-0000-4000-8000-000000000825";
const offline = () => { throw new TypeError("Failed to fetch"); };

function page({ role = "OWNER", may = true, read, rotate, yes = true, copy = async () => {} } = {}) {
  const els = {}, msgs = [], calls = [], copied = [], server = { code: OLD };
  const $ = (id) => (els[id] ??= { style: { display: id === "teamCodePanel" ? "none" : "" }, textContent: "", className: "msg", disabled: false });
  const answers = {
    crew_join_code: read ?? (() => ({ data: server.code, error: null })),
    rotate_join_code: rotate ?? (() => { server.code = NEW; return { data: NEW, error: null }; }),
  };
  const given = {
    $, profile: { role }, hasPerm: (p) => p === "SHARE_INVITE_CODE" && may,
    db: { rpc: async (name) => { calls.push(name); return answers[name](server); } },
    navigator: { clipboard: { writeText: async (t) => { await copy(); copied.push(t); } } },
    msg: (el, text, kind) => { msgs.push([text, kind]); $(el).className = "msg " + kind; },
    ask: async () => yes, tr: (k) => k, plainError: (t) => t, console: { error() {} },
  };
  const api = new Function(...Object.keys(given), SRC.slice(start, end) + "\nreturn { loadTeamCode, copyTeamCode, replaceTeamCode };")(...Object.values(given));
  return { ...api, els, msgs, calls, copied, server, $ };
}

test("the owner sees the code, copies it and may replace it", async () => {
  const p = page();
  await p.loadTeamCode();
  assert.equal(p.$("teamCodePanel").style.display, "");
  assert.equal(p.$("teamCodeValue").textContent, OLD);
  assert.equal(p.$("teamCodeReplace").style.display, "");
  await p.copyTeamCode();
  assert.deepEqual([p.copied, p.msgs], [[OLD], [["teamCodeCopied", "ok"]]]);
  await p.replaceTeamCode();
  assert.equal(p.$("teamCodeValue").textContent, NEW);
  assert.deepEqual(p.msgs.at(-1), ["teamCodeReplaced", "ok"]);
  assert.equal(p.$("teamCodeCopy").disabled, false);
  await p.copyTeamCode();
  assert.equal(p.copied.at(-1), NEW);
});

test("who may not see it is not asked about it; a manager given it sees no Replace", async () => {
  const none = page({ role: "MANAGER", may: false });
  await none.loadTeamCode();
  assert.deepEqual([none.$("teamCodePanel").style.display, none.calls], ["none", []]);
  const given = page({ role: "MANAGER" });
  await given.loadTeamCode();
  assert.deepEqual([given.$("teamCodeValue").textContent, given.$("teamCodeReplace").style.display], [OLD, "none"]);
});

test("a No replaces nothing", async () => {
  const p = page({ yes: false });
  await p.loadTeamCode();
  await p.replaceTeamCode();
  assert.deepEqual([p.calls, p.server.code], [["crew_join_code"], OLD]);
});

test("replaced, and the answer lost: the new code is shown, not the dead one", async () => {
  const p = page({ rotate: (server) => { server.code = NEW; offline(); } });
  await p.loadTeamCode();
  await p.replaceTeamCode();
  assert.equal(p.$("teamCodeValue").textContent, NEW);
  assert.deepEqual(p.msgs, [["teamCodeReplaced", "ok"]]);
});

test("replaced, the answer lost, and a page refresh overtakes the look: never 'the old one still works'", async () => {
  let api, reads = 0;
  const p = page({ rotate: (server) => { server.code = NEW; offline(); },
    read: (server) => { if (++reads === 2) api.loadTeamCode(); return { data: server.code, error: null }; } });
  api = p;
  await p.loadTeamCode();
  await p.replaceTeamCode();
  assert.deepEqual(p.msgs, [["teamCodeReplaced", "ok"]]);
  assert.equal(p.$("teamCodeValue").textContent, NEW);
});

test("not replaced says so and keeps the code; refused or offline", async () => {
  for (const rotate of [offline, () => ({ data: null, error: { message: "Only the owner can replace the team code." } })]) {
    const p = page({ rotate });
    await p.loadTeamCode();
    await p.replaceTeamCode();
    assert.equal(p.$("teamCodeValue").textContent, OLD);
    assert.deepEqual(p.msgs, [["teamCodeReplaceFailed", "err"]]);
    assert.equal(p.$("teamCodeReplace").disabled, false, "may try again");
  }
});

test("a code that could not be read is said, never shown as an old one", async () => {
  let down = false;
  const p = page({ read: () => (down ? offline() : { data: OLD, error: null }), rotate: offline });
  await p.loadTeamCode();
  down = true;
  await p.replaceTeamCode();
  assert.equal(p.$("teamCodeValue").textContent, "", "it may have been replaced, so the old one is not shown");
  assert.equal(p.$("teamCodeMsg").textContent, "teamCodeUnread");
  assert.deepEqual([p.$("teamCodeCopy").disabled, p.msgs], [true, []]);
  await p.copyTeamCode();
  assert.deepEqual(p.copied, []);
});

test("a database without r18 shows no panel; a slow old read does not undo a replacement", async () => {
  const none = page({ read: () => ({ error: { message: "Could not find the function public.crew_join_code without parameters in the schema cache", code: "PGRST202" } }) });
  await none.loadTeamCode();
  assert.equal(none.$("teamCodePanel").style.display, "none");

  let release, reads = 0;
  const p = page({ read: () => (++reads === 1 ? { data: OLD, error: null } : new Promise((r) => { release = () => r({ data: OLD, error: null }); })) });
  await p.loadTeamCode();
  const slow = p.loadTeamCode();
  await p.replaceTeamCode();
  release();
  await slow;
  assert.equal(p.$("teamCodeValue").textContent, NEW);
});

test("a clipboard that refuses is said", async () => {
  const p = page({ copy: async () => { throw new Error("NotAllowedError"); } });
  await p.loadTeamCode();
  await p.copyTeamCode();
  assert.deepEqual(p.msgs, [["teamCodeCopyFailed", "err"]]);
});

test("the page asks for it, its buttons are wired, and the invitation's comment tells the truth", () => {
  assert.match(SRC, /async function loadBilling\(\)\{[\s\S]{0,400}?loadTeamCode\(\)\.catch/);
  assert.match(SRC, /\$\('teamCodeCopy'\)\.addEventListener\('click', copyTeamCode\)/);
  assert.match(SRC, /\$\('teamCodeReplace'\)\.addEventListener\('click', replaceTeamCode\)/);
  const email = readFileSync(new URL("../supabase/functions/_shared/invite-crew-email.ts", import.meta.url), "utf8");
  assert.doesNotMatch(email, /the id IS the code|The company id, exactly/);
});
