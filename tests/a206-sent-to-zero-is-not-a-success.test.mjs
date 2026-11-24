// "Sent to 0." in green, and the owner's typed letter erased.
//
// sendClientEmail() in website/admin.html judged the send on `failed === 0`.
// Nothing sent at all is {sent: 0, failed: 0}, which satisfies that branch --
// so the page said "Sent to 0." in the OK colour, wiped the subject and the
// body, and minted a fresh client_send_id. The letter was gone and he had been
// told it went.
//
// It is reachable without anything going wrong. admin_email_recipients offers
// a company unless its NAME is like 'ZZ TEST%'; admin-mail-send separately
// refuses every company whose is_sandbox is true
// (supabase/functions/admin-mail-send/index.ts, sandboxSkipped). A sandbox
// company called anything other than "ZZ TEST…" is therefore offered as
// mailable and then not mailed -- and the answer carries sandbox_skipped and
// skipped counts that the page never read.
//
// This runs the REAL sendClientEmail() lifted out of the page, and ends with a
// PLANTED FAILURE that puts `failed === 0` back as the only test of success.
//
// Run:
//   node tests/a206-sent-to-zero-is-not-a-success.test.mjs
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
const sendSrc = grab("sendClientEmail");

const SUBJECT = "Your January invoice";
const BODY = "Hello -- the January invoice is attached. Marc";

function runSend(fnSrc, answer) {
  const els = {
    emSubject: { value: SUBJECT },
    emBody: { value: BODY },
    emSend: { disabled: false, textContent: "Send" },
  };
  const $ = (id) => els[id] || (els[id] = { value: "", textContent: "", innerHTML: "", style: {} });
  const tr = (key, ...args) => key + (args.length ? "|" + args.join("|") : "");
  const said = [];
  const msg = (el, text, kind) => { said.push({ el, text: String(text ?? ""), kind }); };
  const calls = { invoked: 0, newSendId: 0, rendered: [], reloaded: 0 };
  const db = {
    functions: {
      invoke: async () => { calls.invoked++; return answer; },
    },
  };
  const fn = new Function(
    "emPicked", "$", "tr", "msg", "emSendId", "emNewSendId", "confirm", "clients",
    "db", "emRenderResults", "loadEmailLog",
    fnSrc + "\nreturn sendClientEmail;")(
    () => ["c-1"], $, tr, msg, "send-id-1", () => { calls.newSendId++; },
    () => true, [{ id: "c-1", name: "Hillsborough Fence" }],
    db, (d) => calls.rendered.push(d), async () => { calls.reloaded++; });
  return { fn, els, calls, said, last: () => said[said.length - 1] };
}

// The exact shape admin-mail-send returns when every ticked company turned out
// to be a sandbox: ok true, nothing sent, nothing failed.
const ALL_SANDBOX = {
  data: {
    ok: true, sent: 0, failed: 0, skipped: 0, skipped_company_ids: [],
    sandbox_skipped: 1,
    sandbox_skipped_companies: [{ company_id: "c-1", name: "Hillsborough Fence" }],
    results: [{ company_id: "c-1", name: "Hillsborough Fence", state: "skipped", message: "this is a sandbox company, so nothing was sent to it" }],
  },
  error: null,
};

test("DEFECT: nothing sent must not be reported as a success", async () => {
  const h = runSend(sendSrc, ALL_SANDBOX);
  await h.fn();
  assert.equal(h.calls.invoked, 1);
  const last = h.last();
  assert.notEqual(last.kind, "ok",
    "{sent: 0, failed: 0} is nothing sent -- it must not be coloured as a success");
  assert.doesNotMatch(last.text, /emAllSent/,
    "'Sent to 0.' is the sentence this fixes");
  assert.match(last.text, /emNothingSent/, "it must say plainly that nothing was sent");
});

test("DEFECT: the letter he typed must still be there afterwards", async () => {
  const h = runSend(sendSrc, ALL_SANDBOX);
  await h.fn();
  assert.equal(h.els.emSubject.value, SUBJECT, "the subject must not be cleared when nothing was sent");
  assert.equal(h.els.emBody.value, BODY, "the body must not be cleared when nothing was sent");
  assert.equal(h.calls.newSendId, 0,
    "and the send id must be KEPT -- a new one would make a retry look like a different letter");
});

test("the sandbox skip is named, since the answer carries the count", async () => {
  const h = runSend(sendSrc, ALL_SANDBOX);
  await h.fn();
  assert.match(h.last().text, /emSandboxSkipped\|1/,
    "the response carries sandbox_skipped, so the reason nothing went out is knowable and must be said");
});

test("a real send still succeeds, clears the fields and mints a new id", async () => {
  const h = runSend(sendSrc, {
    data: { ok: true, sent: 1, failed: 0, skipped: 0, sandbox_skipped: 0, results: [{ company_id: "c-1", name: "X", state: "sent" }] },
    error: null,
  });
  await h.fn();
  assert.equal(h.last().kind, "ok");
  assert.match(h.last().text, /emAllSent\|1/);
  assert.equal(h.els.emSubject.value, "", "through cleanly: the next letter is a new letter");
  assert.equal(h.els.emBody.value, "");
  assert.equal(h.calls.newSendId, 1);
});

test("some sent, some skipped: a success that still names what was left out", async () => {
  const h = runSend(sendSrc, {
    data: {
      ok: true, sent: 2, failed: 0, skipped: 1, sandbox_skipped: 1,
      results: [{ company_id: "c-1", name: "X", state: "sent" }],
    },
    error: null,
  });
  await h.fn();
  assert.match(h.last().text, /emAllSent\|2/);
  assert.match(h.last().text, /emSandboxSkipped\|1/);
  assert.match(h.last().text, /emSkippedNote\|1/);
});

test("a failure is still a failure, and keeps the fields", async () => {
  const h = runSend(sendSrc, {
    data: { ok: false, sent: 1, failed: 1, skipped: 0, sandbox_skipped: 0, results: [] },
    error: null,
  });
  await h.fn();
  assert.equal(h.last().kind, "err");
  assert.match(h.last().text, /emSomeFailed\|1\|1/);
  assert.equal(h.els.emSubject.value, SUBJECT);
});

test("PLANTED FAILURE: judging the send on failed === 0 alone reports Sent to 0 and wipes the letter", async () => {
  // The pre-fix test of success, derived from the shipped source: a send is
  // "through cleanly" whenever nothing is known to have failed.
  const planted = sendSrc
    .replace("if (sent === 0)", "if (false)")
    .replace("why.length ? 'info' : 'ok'", "'ok'")
    .replace("line(tr('emAllSent', String(sent)))", "tr('emAllSent', String(sent))");
  assert.ok(!planted.includes("if (sent === 0)") && !planted.includes("why.length ? 'info' : 'ok'"),
    "the plant must actually replace the shipped branch, or it is testing the fix");
  const h = runSend(planted, ALL_SANDBOX);
  await h.fn();
  assert.equal(h.last().kind, "ok", "the plant must report success...");
  assert.match(h.last().text, /emAllSent\|0/, "...as 'Sent to 0.'");
  assert.equal(h.els.emBody.value, "", "...and must wipe the body, which is what makes the checks above matter");
});
