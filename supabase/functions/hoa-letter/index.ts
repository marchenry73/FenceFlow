/**
 * Emails the HOA details to the CUSTOMER, for them to forward.
 *
 * "I also want to send the verbiage to the HOA to the customer's email so the
 *  customer can send it to the HOA with every information needed."
 *
 * TO THE CUSTOMER, not to the association, and that is not a shortcut: an
 * architectural-review request has to come from the homeowner who owns the
 * lot. The contractor has no standing with the HOA, and a packet arriving
 * from a fence company reads as a sales letter. So this sends the homeowner
 * everything a board asks for, formatted to forward or paste into the
 * association's own form.
 *
 * IT MEASURES NOTHING OF ITS OWN, AND IT DOES NOT BUNDLE THE ENGINE.
 *
 * The figures come from price-job itself, called in dry_run mode with the
 * caller's own token, and read off output.runs: gross_feet, gate_count and
 * gate_feet per run. dry_run writes nothing.
 *
 * The first version of this function imported the shared pricing module
 * directly to reach linearFeet(). tests/a94 refused the deploy, and it was
 * right to: exactly ONE function may bundle the engine, because two copies
 * can be deployed at different versions and then the office quotes a
 * different number from the phone -- the precise bug this project keeps
 * fighting. The figures still come from the one engine; they now arrive over
 * HTTP from the one function that owns it.
 *
 * (That check is a substring scan of this file, so even naming the import
 * path in a comment fails it, which is why this paragraph talks around it.)
 *
 * The wording lives in _shared/job-spec.ts, which is pure, imports nothing
 * from the engine, and is tested under Node (tests/job-spec.test.mjs). This
 * file is only the impure half: read, ask, send, stamp.
 */
import { corsHeaders, json, mailCaller } from "../_shared/mail/caller.ts";
import type { MailCaller } from "../_shared/mail/caller.ts";
import { MESSAGES, toMailError } from "../_shared/mail/errors.ts";
import { RESEND_SENDS_PER_DAY, RESEND_SENDS_PER_HOUR } from "../_shared/mail/limits.ts";
import { bareAddressOf } from "../_shared/mail/mime-build.ts";
import { describeJob, hoaLetter, RunMeasurement, scopeOfWorkLines } from "../_shared/job-spec.ts";
import { pdfFromText, toBase64 } from "../_shared/pdf-text.ts";
import { isSandbox, sandboxMessage } from "../_shared/sandbox.ts";

const FN = "hoa-letter";

/**
 * Only what the WORDS need. The measuring is price-job's job, so none of the
 * geometry columns are read here -- no points, no gate encoding, no
 * calibration. If this list and price-job's ever had to agree, that would be
 * a sign the measuring had crept back in.
 */
const RUN_COLUMNS =
  "sync_id, label, fence_type, color_or_finish, panel_height_ft, fabric_height_ft, " +
  "post_spacing_ft, concrete_bags_per_post, is_teardown, sort_order";

function senderWithName(name: string, address: string): string {
  const clean = String(name ?? "").replace(/[\r\n<>"]/g, "").trim().slice(0, 70);
  if (!clean || address.includes("<")) return address;
  return `"${clean}" <${address}>`;
}

/**
 * THE COMPANY'S SENDING ALLOWANCE, the same one every other letter through
 * the platform's mail key is counted in (mail-send's "fenceflow" sender,
 * quote-approval-email): 60 an hour and 300 a day per company, kind
 * send_resend. Until 27 Dec 2026 this function counted nothing, so a pressed
 * (or scripted) button could send through FenceFlowApp's key without end, on
 * an address the caller may set on the job itself.
 *
 * The hour is recorded and counted, the day counted without recording, as
 * mail-send does. Called just before the provider, so a letter refused for a
 * missing address or drawing costs nothing; a provider refusal still counts.
 * Anything but a number refuses: an empty answer read as "under the limit" is
 * how limits vanish. Held by tests/a772.
 */
async function sendingAllowed(caller: MailCaller): Promise<"ok" | "limit" | "error"> {
  const { data: hour, error } = await caller.admin.rpc("note_mail_event", {
    p_company: caller.companyId, p_actor: caller.uid, p_kind: "send_resend", p_window: "1 hour",
  });
  if (error || typeof hour !== "number") return "error";
  if (hour > RESEND_SENDS_PER_HOUR) return "limit";
  const { data: day, error: dayError } = await caller.admin.rpc("mail_event_count", {
    p_company: caller.companyId, p_kind: "send_resend", p_window: "1 day",
  });
  if (dayError || typeof day !== "number") return "error";
  return day > RESEND_SENDS_PER_DAY ? "limit" : "ok";
}

Deno.serve(async (req) => {
  // The office calls this from a web page, so the browser asks permission first
  // with an OPTIONS request that carries no token. It must be answered before
  // the method check, and every reply needs the CORS headers (the shared json() adds
  // them). Without this the button said "Nothing was emailed" every time, from
  // the day it shipped until 12 Dec 2026. Held by tests/a600.
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST only." }, 405);

  // The gate first, and nothing is read before it passes.
  let caller;
  try {
    caller = await mailCaller(req);
  } catch (e) {
    const err = toMailError(e);
    return json({ error: MESSAGES[err.code] ?? err.code, code: err.code }, err.status);
  }

  try {
    const body = await req.json().catch(() => ({}));
    const jobSyncId = String((body as Record<string, unknown>)?.job_sync_id ?? "").trim();
    if (!jobSyncId) return json({ error: "Which job? job_sync_id is required." }, 400);

    // Read as the CALLER, so their own row security decides what they may
    // see. The service-role client exists on `caller` but is used only for
    // the bookkeeping stamp at the end.
    const { data: job, error: jobError } = await caller.userClient
      .from("jobs").select("*")
      .eq("company_id", caller.companyId)
      .eq("sync_id", jobSyncId)
      .is("deleted_at", null)
      .maybeSingle();
    if (jobError) {
      console.error(`${FN}: read job`, jobError.message ?? String(jobError));
      return json({ error: "Could not read that job." }, 500);
    }
    if (!job) return json({ error: "That job is not in this company." }, 404);

    // WHO THE PACKET GOES TO. Default unchanged: the CUSTOMER, for them to
    // forward, which is the whole reason this function exists -- an
    // architectural-review request has to come from the homeowner who owns the
    // lot, and a board will not act on one sent by the contractor.
    //
    // "hoa" is the second option March asked for on 6 Nov 2026: "The HOA
    // should be sent as an email and they should be able to reply and I
    // receive it on the device." Some associations do accept the specification
    // direct from the installer, and when they do, this sends the SAME packet
    // to the address on the job instead of to the customer. Nothing else about
    // the letter changes -- same body, same PDF, same letterhead -- so there is
    // no second version of it to drift.
    //
    // Anything that is not exactly "hoa" is the customer. A typo must not
    // silently redirect a customer's letter to an association, or the other way
    // about.
    const recipient = String((body as Record<string, unknown>)?.recipient ?? "customer").trim();
    const toHoa = recipient === "hoa";
    const to = String((toHoa ? job.hoa_email : job.email) ?? "").trim();
    if (!to) {
      // Said plainly, because the fix is on the job and nowhere else -- and it
      // names WHICH address is missing, because the two live in different
      // places on the job sheet.
      return json({
        error: toHoa
          ? "This job has no HOA email address to send to. Add it under HOA & Permits."
          : "This job has no customer email address to send to.",
      }, 400);
    }

    const { data: runRows, error: runError } = await caller.userClient
      .from("fence_runs").select(RUN_COLUMNS)
      .eq("company_id", caller.companyId)
      .eq("job_sync_id", jobSyncId)
      .is("deleted_at", null)
      .order("sort_order");
    if (runError) {
      console.error(`${FN}: read runs`, runError.message ?? String(runError));
      return json({ error: "Could not read this job's fence runs." }, 500);
    }
    const runs = runRows ?? [];
    if (runs.length === 0) {
      // An HOA packet for a job with nothing drawn would be a letter with no
      // fence in it. Refused rather than sent empty.
      return json({ error: "Nothing is drawn on this job yet, so there is nothing to describe." }, 400);
    }

    // license_no and phone are not on mailCaller's company read, and
    // companies carries PER-COLUMN grants -- these four were confirmed
    // readable by authenticated before this line was written.
    const { data: company, error: companyError } = await caller.userClient
      .from("companies").select("name, license_no, phone, email, is_sandbox")
      .eq("id", caller.companyId).maybeSingle();
    if (companyError) {
      console.error(`${FN}: read company`, companyError.message ?? String(companyError));
      return json({ error: "Could not read your company details." }, 500);
    }
    // An HOA letter goes to a real association on the company's letterhead.
    if (isSandbox(company, "the HOA letter")) {
      return json({ error: sandboxMessage("the HOA letter") }, 403);
    }

    // The engine's own footage, one run at a time. The empty manufacturer set
    // is safe here because it only affects which MATERIALS a run would use,
    // and nothing below prices anything.
    /* THE FIGURES COME FROM price-job, in dry_run, with the caller's own
       token forwarded. dry_run writes nothing (see price-job's header).

       The caller's token and not a service key: price-job then applies the
       same pricing permission it always does, so somebody who may not see
       pricing cannot get a specification out through this door instead. */
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!supabaseUrl) return json({ error: "Server is not configured." }, 503);

    let measured: Record<string, RunMeasurement> = {};
    try {
      const priced = await fetch(`${supabaseUrl}/functions/v1/price-job`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: req.headers.get("Authorization") ?? "",
          apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
        },
        body: JSON.stringify({ job_sync_id: jobSyncId, mode: "dry_run" }),
        signal: AbortSignal.timeout(25_000),
      });
      const pricedBody = await priced.json().catch(() => ({}));
      if (!priced.ok) {
        // price-job's own sentence, passed through: it distinguishes "no
        // permission to see pricing" from "this job's fence data is invalid",
        // and both are things the owner can act on. A generic failure here
        // would send them looking in the wrong place.
        console.error(`${FN}: price-job refused`, priced.status, JSON.stringify(pricedBody).slice(0, 200));
        return json({
          error: pricedBody?.error ??
            "The job could not be measured, so the letter was not sent.",
          priced_status: priced.status,
        }, priced.status === 403 ? 403 : 400);
      }
      const runsOut = Array.isArray(pricedBody?.output?.runs) ? pricedBody.output.runs : [];
      if (runsOut.length === 0) {
        // Measured nothing, so every length would print as 0 ft. Refused
        // rather than sent as a specification full of zeroes.
        return json({ error: "This job measured as nothing, so there is no specification to send." }, 400);
      }
      for (const r of runsOut) {
        measured[String(r.run_sync_id)] = {
          feet: Number(r.gross_feet) || 0,
          gateCount: Number(r.gate_count) || 0,
          gateFeet: Number(r.gate_feet) || 0,
        };
      }
    } catch (e) {
      console.error(`${FN}: could not reach price-job`, String(e));
      return json({ error: "Could not measure the job just now. Nothing was sent." }, 502);
    }

    const spec = describeJob(job as never, runs as never, measured);
    const { subject, text, html } = hoaLetter(spec, (company ?? {}) as never);

    /* THE SAME SPECIFICATION AGAIN, AS A PDF.
       An association keeps a file, not an email body -- and a board member
       forwarding "the fence details" to the next person forwards an
       attachment. Built from scopeOfWorkLines(), the identical lines the
       body above uses, so the sheet they keep cannot say something the
       email did not.
       No library: _shared/pdf-text.ts writes the few hundred bytes of PDF
       structure itself, because an edge function cannot pull a PDF package
       at runtime and bundling one into the path of every outgoing email to
       lay out a page of text is not a trade worth making. */
    let attachments: Array<{ filename: string; content: string }> = [];
    try {
      const pdf = pdfFromText({
        title: "Scope of Work",
        lines: scopeOfWorkLines(spec, (company ?? {}) as never),
        footer: String((company as Record<string, unknown>)?.name ?? ""),
      });
      // A filename the customer can find again in six months, and one that
      // cannot carry a path or a quote into a mail header.
      const safeAddr = (spec.address || "fence").replace(/[^A-Za-z0-9 ]+/g, " ")
        .trim().replace(/\s+/g, "-").slice(0, 40) || "fence";
      attachments = [{ filename: `Scope-of-Work-${safeAddr}.pdf`, content: toBase64(pdf) }];
    } catch (e) {
      // The letter is worth sending without the sheet. Logged, not raised:
      // refusing the whole email because an attachment failed to build would
      // leave the customer with nothing at all.
      console.error(`${FN}: could not build the PDF; sending the letter without it`, String(e));
    }

    const mailKey = (Deno.env.get("MAIL_API_KEY") ?? "").trim();
    const mailFrom = (Deno.env.get("MAIL_FROM") ?? "").trim();
    const mailUrl = (Deno.env.get("MAIL_API_URL") ?? "").trim() || "https://api.resend.com/emails";
    if (!mailKey || !mailFrom) {
      return json({ error: "Email is not configured on the server." }, 503);
    }

    // Replies go to the company's own address when it has one. Deliberately
    // NOT the inbound-threading address customerReplyTo() builds: this letter
    // is for the homeowner to forward, and a reply address that routes into
    // the office mail thread would put the association's questions somewhere
    // nobody is watching for them. A reply here should land in the inbox the
    // owner already reads. Only an address: the provider refuses the whole
    // letter over a Reply-To that is not one.
    const replyTo = bareAddressOf(company?.email);

    const allowance = await sendingAllowed(caller);
    if (allowance === "limit") {
      return json({
        error: `Company email sends at most ${RESEND_SENDS_PER_HOUR} emails an hour and ${RESEND_SENDS_PER_DAY} a day this way. Nothing was sent; try again later.`,
        code: "rate_limited",
      }, 429);
    }
    if (allowance === "error") {
      console.error(`${FN}: the sending allowance could not be read; nothing sent`);
      return json({ error: "Could not check the company's email allowance just now. Nothing was sent." }, 500);
    }

    const res = await fetch(mailUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${mailKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: senderWithName(String(company?.name ?? ""), mailFrom),
        to: [to],
        subject,
        html,
        text,
        ...(attachments.length ? { attachments } : {}),
        ...(replyTo ? { reply_to: replyTo } : {}),
      }),
      signal: AbortSignal.timeout(20_000),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(`${FN}: mail provider refused`, res.status, detail.slice(0, 300));
      // The status is reported rather than flattened to a 500: a 422 from the
      // provider is usually a bad recipient address, which the owner can fix,
      // and "something went wrong" would send them looking in the wrong place.
      return json({
        error: res.status === 422
          ? "The mail provider refused that recipient address."
          : "The mail provider would not accept the message.",
        provider_status: res.status,
      }, 502);
    }

    const sent = await res.json().catch(() => ({}));

    // The marker (r54). Quiet in touch_updated_at, so stamping it cannot beat
    // a phone's offline edit of the same job. A failure here is logged, not
    // raised: the email HAS gone, and turning a sent letter into an error
    // would have the owner send it again.
    const { error: stampError } = await caller.admin
      .from("jobs")
      .update({ hoa_letter_sent_at: new Date().toISOString() })
      .eq("company_id", caller.companyId)
      .eq("sync_id", jobSyncId);
    if (stampError) {
      console.error(`${FN}: sent but not stamped`, jobSyncId, stampError.message ?? String(stampError));
    }

    return json({
      sent: true,
      to,
      // WHICH of the two it was, said back explicitly rather than left for the
      // caller to infer from the address. The phone shows "Sent to <address>"
      // on the strength of this, and a caller that guessed would eventually
      // tell somebody their letter went to the association when it went to the
      // customer.
      recipient: toHoa ? "hoa" : "customer",
      message_id: sent?.id ? String(sent.id) : null,
      // Handy for the caller to show without a second round trip.
      total_feet: spec.totalFeet,
      sections: spec.sides.length,
      gates: spec.gates.count,
      pdf_attached: attachments.length > 0,
      stamped: !stampError,
    });
  } catch (e) {
    const err = toMailError(e);
    console.error(`${FN}: unexpected`, err.code, err.detail);
    return json({ error: MESSAGES[err.code] ?? err.code, code: err.code }, err.status);
  }
});
