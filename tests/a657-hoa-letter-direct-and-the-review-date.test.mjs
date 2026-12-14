// Two things the phone had and the office did not: sending the HOA letter to the
// association itself, and saying that the review request has already gone.
//
// Runs the page's own code against a fake server. No network, no browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { load } from "./a27-pricelist-lib.mjs";

const PAGE = readFileSync(new URL("../website/dashboard.html", import.meta.url), "utf8");
const JOB = { id: 1, sync_id: "A", email: "pat@example.org", hoa_email: "board@example.org" };

function world({ job = JOB, typed = job.hoa_email, yes = true, reply = {} } = {}) {
  const els = {}, seen = { msgs: [], asked: [], sent: [], during: null };
  const $ = (id) => (els[id] ??= { textContent: "", className: "", disabled: false, value: "" });
  $("j_hoa_email").value = typed ?? "";
  const page = load(["sheetStillOn", "sendHoaLetter"], {
    $, tr: (k, ...a) => [k, ...a].join("|"), d: (v) => new Date(v), dateLocale: () => "en-US",
    canEdit: () => true, SUPA_URL: "https://fn.test", window: { FENCEFLOW_CONFIG: {} },
    ask: async (q) => { seen.asked.push(q.body); return yes; },
    msg: (id, text, kind) => seen.msgs.push([text, kind]),
    fetch: async (u, init) => {
      seen.sent.push(JSON.parse(init.body));
      seen.during = [$("hoaSendBtn").disabled, $("hoaSendDirectBtn").disabled];
      return new Response(JSON.stringify(reply), { status: 200 });
    },
    db: {
      auth: { getSession: async () => ({ data: {} }) },
      from: () => { const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: {} }) }; return q; },
    },
  }, "let openJob = null;", { open: "(j) => { openJob = j; }" });
  page.open({ ...job });
  return { page, $, seen };
}

test("each button writes to its own address, and the question names it", async () => {
  for (const [toHoa, who, body, to] of [
    [true, "hoa", "hoaAskDirectBody", "board@example.org"],
    [false, "customer", "hoaAskBody", "pat@example.org"],
  ]) {
    const { page, $, seen } = world();
    await page.sendHoaLetter(toHoa);
    assert.deepEqual(seen.sent, [{ job_sync_id: "A", recipient: who }]);
    assert.deepEqual(seen.asked, [`${body}|${to}`]);
    assert.deepEqual(seen.during, [true, true], "no second letter while the first is going");
    assert.deepEqual([$("hoaSendBtn").disabled, $("hoaSendDirectBtn").disabled], [false, false]);
  }
});

test("saying no sends nothing", async () => {
  const { page, seen } = world({ yes: false });
  await page.sendHoaLetter(true);
  assert.deepEqual(seen.sent, []);
});

test("no HOA address, or one typed and not saved: said, and nothing is sent", async () => {
  for (const [opts, why] of [
    [{ job: { ...JOB, hoa_email: "" } }, "hoaNoHoaEmailMsg"],
    [{ typed: "new@example.org" }, "hoaSaveFirstMsg"],
    [{ job: { ...JOB, hoa_email: null }, typed: "new@example.org" }, "hoaSaveFirstMsg"],
  ]) {
    const { page, seen } = world(opts);
    await page.sendHoaLetter(true);
    assert.deepEqual(seen.msgs, [[why, "err"]]);
    assert.deepEqual([seen.asked, seen.sent], [[], []]);
  }
});

test("the page reports the address the server wrote to", async () => {
  const { page, seen } = world({ reply: { to: "pat@example.org" } });
  await page.sendHoaLetter(true);
  assert.deepEqual(seen.msgs.at(-1), ["hoaSentMsg|pat@example.org", "ok"]);
});

test("a click never passes its event in as the recipient", () => {
  assert.match(PAGE, /\$\('hoaSendBtn'\)\?\.addEventListener\('click', \(\) => sendHoaLetter\(\)\)/);
  assert.match(PAGE, /\$\('hoaSendDirectBtn'\)\?\.addEventListener\('click', \(\) => sendHoaLetter\(true\)\)/);
});

test("the job sheet says when the review request went out, and is empty for the next job", () => {
  const at = PAGE.indexOf("  const reviewWhen = $('j_review_sent_when');");
  const paint = PAGE.slice(at, PAGE.indexOf("\n    : '';\n", at) + 10);
  const el = { textContent: "left over" };
  const run = (openJob) => {
    new Function("$", "openJob", "tr", "d", "dateLocale", paint)(
      (id) => (id === "j_review_sent_when" ? el : null), openJob,
      (k, a) => `${k}|${a}`, (s) => new Date(s), () => "en-US");
    return el.textContent;
  };
  assert.equal(run({ review_email_sent_at: "2026-12-10T15:00:00Z" }), "jobReviewSentOn|12/10/2026");
  assert.equal(run({ review_email_sent_at: null }), "");
  assert.match(PAGE, /id="j_review_sent_when"/);
});

test("the new words exist in all three languages, with their blanks", async () => {
  const want = { jobReviewSentOn: 1, hoaSendDirectBtn: 0, hoaAskDirectBody: 1, hoaNoHoaEmailMsg: 0, hoaSaveFirstMsg: 0 };
  const seen = new Set();
  for (const lang of ["en", "es", "fr"]) {
    const { default: words } = await import(`../website/js/i18n/${lang}.mjs`);
    for (const [k, blanks] of Object.entries(want)) {
      assert.equal((words[k] ?? "").split("%s").length - 1, words[k] ? blanks : -1, `${lang} ${k}`);
      seen.add(words[k]);
    }
  }
  assert.equal(seen.size, 15, "each language has words of its own");
});
