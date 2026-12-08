/**
 * THE CUSTOMER WAS TOLD HER APPROVAL WAS WITHDRAWN -- AND THE OFFICE CAN SEE IT.
 *
 * When a drawing changes after the customer approved it, the database
 * triggers withdraw the approval, stamp jobs.reapproval_required_at and write
 * a quote_reapprovals row. All of that worked. Two things did not:
 *
 *   - nothing told the customer, and
 *   - nothing recorded that anyone had.
 *
 * Measured on the live database, 8 December 2026: five jobs sitting withdrawn,
 * the oldest since 19 September, told_at never set on any row, and the payment
 * link refusing money on all of them the whole time.
 *
 * The letter itself already existed (the 'reapproval_needed' template and the
 * amber banner's button). r81 added the three columns it had to write into.
 * This file pins the join between them, because the failure modes here are
 * both quiet and both worse than doing nothing:
 *
 * 1. A RECORD THAT IS NOT TRUE. "Told" written when the send failed, was
 *    refused, or came back unconfirmed means the office stops chasing a
 *    customer who never heard a word. So the write lives in composeSent() --
 *    reached on state === 'sent' and nowhere else -- and in no other path.
 *
 * 2. "NOT TOLD" SHOWN WHEN WE DO NOT KNOW. The Action Centre read can fail.
 *    Printing the worse of the two answers on no evidence is the same shape as
 *    an empty answer reading as good news, in the other direction: it sends
 *    the office to write a second letter about a change already covered.
 *
 * 3. REACHING PAST THE THREE COLUMNS. quote_reapprovals also carries
 *    prior_contract_total, prior_signed_at and prior_signature_path -- the
 *    money and signature captured when the approval was withdrawn, which are
 *    evidence of what the customer agreed to. r81's grant is column-scoped so
 *    the database refuses anything else; this file keeps the page honest too,
 *    so a patch that reached for a fourth column is caught here rather than
 *    as a 42501 in front of the office.
 *
 * Source-read, like its neighbours: the write path needs a signed-in session
 * and a mail account, so what can be proved offline is the wiring. Every
 * check that could pass vacuously has a control, and section 7 breaks the
 * page each way and requires the matching check to go red.
 */
import { readFileSync } from "node:fs";
import { pageWithTable, loadTL, I18N_LANGS } from "./a27-pricelist-lib.mjs";

const PAGE = process.env.A255_PAGE || "website/dashboard.html";
const bare = readFileSync(PAGE, "utf8");
const page = pageWithTable(bare);
const TL = loadTL(bare);

let passed = 0, failed = 0;
const ok = (id, what, cond, detail = "") => {
  if (cond) { passed++; console.log(`  ok    ${id} ${what}`); }
  else { failed++; console.log(`  FAIL  ${id} ${what}${detail ? " -- " + detail : ""}`); }
};

/* The region that actually writes the marker, sliced out by name so the
   checks below are asking about THAT function and not about a sentence in a
   comment somewhere else on a 1.7 MB page (MEMORY.md, "Grep the region, not
   the body"). */
const stampStart = bare.indexOf("async function markReapprovalToldAfterEmail(");
const stampEnd = bare.indexOf("\nfunction jobMailSent(", stampStart);
const stamp = stampStart >= 0 && stampEnd > stampStart ? bare.slice(stampStart, stampEnd) : "";

console.log("\n1. THE MARKER IS WRITTEN, AND ONLY ON A CONFIRMED SEND");
ok("1a", "there is a function whose whole job is recording that she was told",
  stamp.length > 0);
ok("1b", "it updates quote_reapprovals",
  /db\.from\('quote_reapprovals'\)\.update\(/.test(stamp.split("\n").join(" ")) ||
  /from\('quote_reapprovals'\)[\s\S]{0,40}\.update\(/.test(stamp));
/* The whole safety argument. composeSent() is reached on state === 'sent';
   'failed', 'sending' and a refusal all return earlier in sendCompose(). */
const callers = bare.split("markReapprovalToldAfterEmail").length - 1;
ok("1c", "it is named exactly twice on the page: its definition and its one caller",
  callers === 2, String(callers));
const composeSentStart = bare.indexOf("function composeSent(c, body){");
const composeSentEnd = bare.indexOf("\n}", bare.indexOf("if (mailTabOpen())", composeSentStart));
const composeSentBody = composeSentStart >= 0 ? bare.slice(composeSentStart, composeSentEnd) : "";
ok("1d", "and that one caller is inside composeSent(), which only a confirmed send reaches",
  composeSentBody.includes("markReapprovalToldAfterEmail("));
ok("1e", "CONTROL: composeSent() really was sliced, not read as an empty string",
  composeSentBody.includes("mailSentOk"), String(composeSentBody.length));

console.log("\n2. IT WRITES THE THREE COLUMNS r81 GRANTED, AND NO OTHERS");
const TOLD = ["told_at", "told_to", "told_message_id"];
TOLD.forEach((c) => ok("2a", `it sets ${c}`, new RegExp(c + ":").test(stamp)));
/* The columns the office must never rewrite from a browser. The database
   refuses them; the page must not try, or the office meets a permission
   error instead of a sent letter. */
const FORBIDDEN = ["prior_contract_total", "prior_signed_at", "prior_signature_path",
  "prior_approved_at", "prior_approved_name", "resolved_at:", "run_snapshot_before"];
FORBIDDEN.forEach((c) => ok("2b", `it does not write ${c.replace(":", "")}`,
  !stamp.includes(c + ":") && !stamp.includes(c + " :")));
ok("2c", "CONTROL: the forbidden list is checked against a region that does mention columns",
  TOLD.every((c) => stamp.includes(c)));

console.log("\n3. ONE LETTER COVERS EVERY OUTSTANDING CHANGE, AND NO SETTLED ONE");
ok("3a", "the update is confined to rows that are still outstanding",
  stamp.includes(".is('resolved_at', null)"));
ok("3b", "and to the job the letter was about",
  stamp.includes(".eq('job_id', jobId)"));
ok("3c", "the job travels as an id, so a job opened mid-compose cannot be marked instead",
  /reapprovalTellFor: j\.id/.test(bare));

console.log("\n4. A FAILED WRITE IS SAID OUT LOUD");
ok("4a", "the error is reported rather than swallowed",
  /if \(error\) \{ msg\('reapprovalHistoryMsg', tr\('reapprovalToldStampFailed'/.test(stamp));
ok("4b", "and it returns rather than carrying on as if the marker landed",
  /tr\('reapprovalToldStampFailed'[^;]*\); return; \}/.test(stamp));
ok("4c", "the panel is re-read afterwards, so what is on screen is what the table says",
  stamp.includes("loadReapprovalHistory(openJob)"));

console.log("\n5. THE PANEL SAYS WHETHER SHE WAS TOLD");
ok("5a", "the three columns are selected, or the panel could never know",
  TOLD.every((c) => bare.includes("'told_at,told_to,told_message_id'")) ||
  TOLD.every((c) => new RegExp("told_at[\\s\\S]{0,60}told_message_id").test(bare)));
ok("5b", "a row that is still outstanding says told, or says not told",
  /row\.resolved_at \? ''[\s\S]{0,400}tr\('reapprovalTold'[\s\S]{0,300}tr\('reapprovalNotTold'\)/.test(bare));
ok("5c", "a settled row says neither -- she approved again, which says it better",
  /const told = row\.resolved_at \? ''/.test(bare));

console.log("\n6. THE ACTION CENTRE DISTINGUISHES TOLD FROM NOT TOLD FROM UNKNOWN");
ok("6a", "the alert carries a told state",
  bare.includes("alertTxtReapprovalNotTold") && bare.includes("alertTxtReapprovalTold"));
ok("6b", "a failed read says nothing either way, rather than 'not told'",
  /const toldState = !rows \|\| !rows\.length \? ''/.test(bare));
ok("6c", "one told row is enough -- a single letter covers every outstanding change",
  /rows\.some\(r => r\.told_at\) \? 'told' : 'nottold'/.test(bare));
ok("6d", "the fingerprint moves with the told state, so telling her clears a dismissed alert",
  /fp: j\.reapproval_required_at \+ '\|' \+ toldState/.test(bare));
ok("6e", "the read is narrowed to the waiting jobs",
  /\.in\('job_id', reapprovalWaitingIds\)/.test(bare) &&
  /reapprovalWaitingIds = \(jobs \|\| \[\]\)\.filter/.test(bare));
/* `.in()` is many parents, so narrowing is not a bound. The limit has to be
   written out, and it has to sit under PostgREST's thousand-row cut, which
   arrives as a short list rather than an error. */
ok("6g", "and it carries an explicit limit below the thousand-row cut",
  /\.limit\((\d+)\)/.test(bare.slice(bare.indexOf("reapprovalWaitingIds = "),
    bare.indexOf("reapprovalWaitingIds = ") + 1200)) &&
  Number(/\.limit\((\d+)\)/.exec(bare.slice(bare.indexOf("reapprovalWaitingIds = "),
    bare.indexOf("reapprovalWaitingIds = ") + 1200))[1]) < 1000);
ok("6h", "a read that came back at the cap is recorded as unknown, not published as fact",
  /\(told\.error \|\| \(told\.data \|\| \[\]\)\.length >= 500\)[\s\S]{0,40}\? null/.test(bare));
ok("6f", "no waiting job means no query at all",
  /if \(reapprovalWaitingIds\.length\) \{/.test(bare));

console.log("\n7. EVERY LANGUAGE CAN SAY IT");
const KEYS = ["reapprovalTold", "reapprovalNotTold", "reapprovalToldNoAddress",
  "reapprovalToldStampFailed", "alertTxtReapprovalTold", "alertTxtReapprovalNotTold"];
KEYS.forEach((k) => {
  const have = I18N_LANGS.filter((l) => TL[l] && typeof TL[l][k] === "string" && TL[l][k].trim());
  ok("7a", `${k} is written in all ${I18N_LANGS.length} languages`,
    have.length === I18N_LANGS.length, have.join(",") || "none");
});
/* A %s that is missing prints the sentence with a gap where the date was. */
ok("7b", "the told line takes both the date and the address in every language",
  I18N_LANGS.every((l) => (TL[l].reapprovalTold.match(/%s/g) || []).length === 2));
ok("7c", "the failure line passes the reason through in every language",
  I18N_LANGS.every((l) => (TL[l].reapprovalToldStampFailed.match(/%s/g) || []).length === 1));
ok("7d", "CONTROL: the table really was loaded, not an empty object",
  I18N_LANGS.every((l) => Object.keys(TL[l] || {}).length > 500));

/* -------------------------------------------------------------------------
   8. CANARIES -- the checks above are RUN against a broken page.

   Asserting that a mutated string no longer contains the thing it used to is
   not a canary: it tests the mutation, not the check. a86's 4a survived for a
   whole deploy under exactly that illusion. So each of these writes a copy of
   the page with one regression in it, runs THIS FILE against that copy, and
   requires the named check -- not merely some check -- to come back red.

   Skipped in the child run (A255_CHILD), or it would recurse forever.
   ------------------------------------------------------------------------- */
if (!process.env.A255_CHILD) {
  const { writeFileSync, mkdtempSync } = await import("node:fs");
  const { execFileSync } = await import("node:child_process");
  const { join } = await import("node:path");
  const { tmpdir } = await import("node:os");
  const dir = mkdtempSync(join(tmpdir(), "a255-mutants-"));

  const MUTATIONS = [
    // The one that matters: the write moved out of the confirmed-send path,
    // so a failed send would tell the office she had been written to.
    ["1d", "the marker is written somewhere a failed send also reaches",
      "  if (c.reapprovalTellFor) markReapprovalToldAfterEmail(c.reapprovalTellFor, c.sentTo, body.message_id);",
      ""],
    ["2b", "the write reaches past the three columns, into the signature-era evidence",
      "told_message_id: messageId ? String(messageId) : '',",
      "told_message_id: messageId ? String(messageId) : '', prior_contract_total: 0,"],
    ["3a", "the update forgets the outstanding filter and stamps settled rows too",
      ".eq('job_id', jobId).is('resolved_at', null)", ".eq('job_id', jobId)"],
    ["4a", "a failed write is swallowed",
      "if (error) { msg('reapprovalHistoryMsg', tr('reapprovalToldStampFailed', error.message), 'err'); return; }",
      "if (error) { return; }"],
    ["6b", "an unknown told state is printed as 'not told'",
      "const toldState = !rows || !rows.length ? ''",
      "const toldState = !rows || !rows.length ? 'nottold'"],
    ["6h", "a truncated read is published as fact instead of recorded as unknown",
      "reapprovalsOutstanding = (told.error || (told.data || []).length >= 500)\n      ? null : (told.data || []);",
      "reapprovalsOutstanding = told.error ? null : (told.data || []);"],
  ];

  for (const [id, what, from, to] of MUTATIONS) {
    const n = bare.split(from).length - 1;
    if (n !== 1) {
      ok("8-" + id, `CANARY: ${what}`, false,
        `anchor found ${n} times, expected 1 -- the canary is stale and proves nothing`);
      continue;
    }
    const p = join(dir, `mutant-${id}.html`);
    writeFileSync(p, bare.split(from).join(to), "utf8");
    let out = "", red = false;
    try {
      out = execFileSync(process.execPath, [process.argv[1]],
        { env: { ...process.env, A255_PAGE: p, A255_CHILD: "1" }, encoding: "utf8" });
    } catch (e) { red = true; out = String(e.stdout || ""); }
    // Red is not enough: it must be red on the check that claims to watch
    // this (MEMORY.md, "Red is not always your check").
    const named = out.split("\n")
      .filter((l) => l.startsWith("  FAIL")).some((l) => l.includes(`  ${id} `));
    ok("8-" + id, `CANARY: ${what} -- ${id} goes red`, red && named,
      red ? "it failed, but not on " + id : "the file still passed");
  }
}

console.log(`\n${failed === 0 ? "PASS" : "FAIL"}  ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
