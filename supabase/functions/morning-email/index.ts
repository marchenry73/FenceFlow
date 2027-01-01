// THE MORNING EMAIL, SENT. Called by the database's clock (supabase_r143) when
// somebody who switched it on is due. What it says is _shared/morning-email.ts.
//
// It takes nothing from the request: who gets one is claim_morning_emails(),
// which marks the day as it hands a person over, so two runs never write to the
// same person twice. A person whose letter certainly did not go (nothing could
// be read, or the provider refused before taking it) is handed back and tried
// ten minutes later, for up to three hours; one that may have gone is not.
//
// Everything about the person is read again here: still in that company, still
// its owner or a manager, the company still allowed, and money only for who may
// see money. It goes to their own login address and nowhere else.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import {
  buildMorningEmail,
  type Lang,
  MORNING_JOB_COLUMNS,
  MORNING_MONEY_COLUMNS,
  type MorningJob,
  morningFacts,
  nothingToSay,
} from "../_shared/morning-email.ts";
import {
  CHANGE_ORDER_COLUMNS,
  CHANGE_ORDER_COLUMNS_BEFORE_ACCEPTANCE_FLAG,
  missingAcceptanceFlag,
} from "../_shared/quote-deposit.ts";
import { permissionFor, SEES_ALL_JOBS_PERMISSIONS } from "../_shared/job-push.ts";
import { isSandbox } from "../_shared/sandbox.ts";

const FN = "morning-email";
/** People claimed at a time, and how long a run may go on claiming. Supabase
 *  gives a function 150 s to answer; whoever is left is due at the next tick. */
const BATCH = 5;
const RUN_BUDGET_MS = 90_000;
const SEND_TIMEOUT_MS = 15_000;
/** Resend takes two requests a second. */
const MIN_SEND_GAP_MS = 550;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

type Due = { profile_id: string; company_id: string; timezone: string; lang: string; day: string; was: string | null };

/** The day is handed back: nothing went. */
class NotSent extends Error {}

/** Every row, a thousand at a time (PostgREST cuts a read there and does not say so). */
// deno-lint-ignore no-explicit-any
async function pagedRows<T>(build: () => any): Promise<T[]> {
  const PAGE = 1000, all: T[] = [];
  for (let from = 0; from < PAGE * 50; from += PAGE) {
    const { data, error } = await build().order("id", { ascending: true }).range(from, from + PAGE - 1);
    if (error) throw error;
    all.push(...((data ?? []) as T[]));
    if ((data ?? []).length < PAGE) break;
  }
  return all;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!url || !serviceKey) return json({ error: "not configured" }, 503);
  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: open, error: doorError } = await db
    .rpc("morning_email_door_ok", { p_secret: (req.headers.get("x-fenceflow-morning") ?? "").trim() });
  if (doorError) console.error(`${FN}: door`, doorError.message);
  if (doorError || open !== true) return json({ error: "unauthorized" }, 401);

  const mailKey = (Deno.env.get("MAIL_API_KEY") ?? "").trim();
  const mailFrom = (Deno.env.get("MAIL_FROM") ?? "").trim();
  const mailUrl = (Deno.env.get("MAIL_API_URL") ?? "").trim() || "https://api.resend.com/emails";
  const officeUrl = `${(Deno.env.get("SITE_URL") ?? "").trim() || "https://fenceflowapp.com"}/dashboard.html`;
  if (!mailKey || !mailFrom) {
    console.error(`${FN}: MAIL_API_KEY/MAIL_FROM not set; refusing to run.`);
    return json({ error: "mail not configured" }, 503);
  }

  const startedAt = Date.now();
  let lastSendAt = 0;
  // Anything the next letter would meet too ends the run, and is said.
  let stop = "";
  const done = { sent: 0, nothing: 0, skipped: 0, handed_back: 0 };

  /** One person. Says what became of it; throws NotSent when the day is to be handed back. */
  const writeTo = async (due: Due): Promise<"sent" | "nothing" | "skipped"> => {
    // deno-lint-ignore no-explicit-any
    const read = async (what: string, q: PromiseLike<{ data: any; error: { message: string } | null }>) => {
      const { data, error } = await q;
      if (error) throw new NotSent(`${what}: ${error.message}`);
      return data;
    };
    const person = await read("profile", db.from("profiles")
      .select("company_id, role, permission_overrides").eq("id", due.profile_id).maybeSingle());
    if (!person || String(person.company_id ?? "") !== due.company_id) return "skipped";
    if (person.role !== "OWNER" && person.role !== "MANAGER") return "skipped";
    // The letter names every job of the company. A manager whose overrides
    // leave them only the jobs they are on (sees_all_jobs() false) gets none.
    if (!SEES_ALL_JOBS_PERMISSIONS.some((p) => permissionFor(person.role, person.permission_overrides, p))) return "skipped";
    // Only a literal yes: a suspended or lapsed company gets no email.
    const { data: allowed, error: allowedError } = await db.rpc("company_allowed", { cid: due.company_id });
    if (allowedError) throw new NotSent(`company_allowed: ${allowedError.message}`);
    if (allowed !== true) return "skipped";
    const company = await read("company", db.from("companies")
      .select("name, is_sandbox").eq("id", due.company_id).maybeSingle());
    if (!company || isSandbox(company, "the morning email")) return "skipped";
    const account = await read("account", db.auth.admin.getUserById(due.profile_id));
    const to = String(account?.user?.email ?? "").trim();
    if (!to) return "skipped";

    const seesMoney = permissionFor(person.role, person.permission_overrides, "SEE_MONEY");
    const now = new Date();
    let facts;
    try {
      const jobs = await pagedRows<MorningJob>(() => db.from("jobs")
        .select(MORNING_JOB_COLUMNS + (seesMoney ? MORNING_MONEY_COLUMNS : ""))
        .eq("company_id", due.company_id).eq("is_test_fixture", false).is("deleted_at", null));
      const readOrders = (columns: string) => pagedRows<{ job_sync_id: string }>(() => db.from("change_orders")
        .select("job_sync_id, " + columns).eq("company_id", due.company_id));
      const orders = !seesMoney ? [] : await readOrders(CHANGE_ORDER_COLUMNS).catch((e) => {
        if (missingAcceptanceFlag(e)) return readOrders(CHANGE_ORDER_COLUMNS_BEFORE_ACCEPTANCE_FLAG);
        throw e;
      });
      const crew = await pagedRows<{ sync_id: string; name: string }>(() => db.from("employees")
        .select("sync_id, name").eq("company_id", due.company_id));
      facts = morningFacts(jobs, {
        now, timeZone: due.timezone, seesMoney, orders,
        crewNames: new Map(crew.map((e) => [String(e.sync_id ?? "").toLowerCase(), String(e.name ?? "")])),
      });
    } catch (e) {
      throw new NotSent(`the company's jobs: ${String((e as Error)?.message ?? e)}`);
    }
    if (nothingToSay(facts)) return "nothing";

    const letter = buildMorningEmail(facts, {
      lang: due.lang as Lang, companyName: String(company.name ?? ""), now, timeZone: due.timezone, officeUrl,
    });
    const wait = MIN_SEND_GAP_MS - (Date.now() - lastSendAt);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastSendAt = Date.now();
    let res: Response;
    try {
      res = await fetch(mailUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${mailKey}`, "Content-Type": "application/json",
          "Idempotency-Key": `morning-${due.profile_id}-${due.day}`,
        },
        body: JSON.stringify({
          from: mailFrom.includes("<") ? mailFrom : `"FenceFlowApp" <${mailFrom}>`,
          to: [to], subject: letter.subject, text: letter.text, html: letter.html,
        }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
    } catch (e) {
      // It may have gone: the day stands, and the provider is not answering.
      stop = "could not reach the mail provider";
      console.error(`${FN}: send`, String((e as Error)?.message ?? e));
      return "skipped";
    }
    if (res.ok) return "sent";
    console.error(`${FN}: the mail provider answered`, res.status, (await res.text().catch(() => "")).slice(0, 200));
    if (res.status === 401 || res.status === 403 || res.status === 429) {
      stop = `mail provider answered ${res.status}`;
      throw new NotSent(stop);
    }
    if (res.status >= 500) stop = `mail provider answered ${res.status} (may or may not have sent)`;
    return "skipped";
  };

  const handBack = async (due: Due) => {
    done.handed_back++;
    const { error } = await db.from("morning_emails").update({ last_day: due.was })
      .eq("profile_id", due.profile_id).eq("last_day", due.day);
    if (error) console.error(`${FN}: could not hand the day back`, due.profile_id, error.message);
  };

  // Handed back when the run is over, not at once: a person handed back is due
  // again straight away, ahead of the others, and a few who cannot be written
  // to would be claimed round and round while nobody behind them got theirs.
  const back: Due[] = [];
  while (!stop && Date.now() - startedAt < RUN_BUDGET_MS) {
    const { data, error } = await db.rpc("claim_morning_emails", { p_limit: BATCH });
    if (error) {
      console.error(`${FN}: claim`, error.message);
      stop = "could not read who is due";
      break;
    }
    const batch = (data ?? []) as Due[];
    if (!batch.length) break;
    for (const due of batch) {
      // Out of time is asked before each person, not each batch: a run cut off
      // by the platform hands nobody back, and those people lose the day.
      if (stop || Date.now() - startedAt >= RUN_BUDGET_MS) { back.push(due); continue; }
      try {
        done[await writeTo(due)]++;
      } catch (e) {
        console.error(`${FN}: not sent`, due.profile_id, String((e as Error)?.message ?? e));
        back.push(due);
      }
    }
  }
  for (const due of back) await handBack(due);
  return stop ? json({ error: stop, ...done }, 502) : json({ ok: true, ...done });
});
