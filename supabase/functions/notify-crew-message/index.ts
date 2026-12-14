// Rings the phones of the people in a chat when somebody writes in it.
//
// WHO CALLS IT: the crew_messages_push trigger (supabase_r90_crew_chat.sql),
// through pg_net, with a secret it reads from Vault. verify_jwt is off in
// config.toml because a trigger has no user session; crew_message_push_ok(),
// which only the service role may call, is the door instead, and it is asked
// before the body is read.
//
// The body is a message id and nothing else. What was said and who may hear
// it are read here from the database, so holding the secret does not let
// anybody put words on a phone.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import { type CrewMessage, crewMessageData, crewMessageRecipients } from "../_shared/crew-message.ts";
import { devicesOf } from "../_shared/push-recipients.ts";
import { accessToken, sendData } from "../notify-device-displaced/fcm.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SECRET_RE = /^[0-9a-f]{64}$/;
/** An alert about something said longer ago than this is a replay, not news. */
const MAX_AGE_MS = 10 * 60_000;

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  // Never what was said, and never who said it.
  const log = (outcome: string, extra: Record<string, unknown> = {}) =>
    console.log(JSON.stringify({ fn: "notify-crew-message", outcome, ...extra }));
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const supplied = (req.headers.get("x-fenceflow-crew-message") ?? "").trim();
    if (!SECRET_RE.test(supplied)) return json({ error: "unauthorized" }, 401);
    const { data: allowed, error: doorErr } = await admin.rpc("crew_message_push_ok", { p_secret: supplied });
    if (doorErr) {
      log("error", { stage: "door", reason: doorErr.message });
      return json({ error: "could not check the caller" }, 500);
    }
    if (allowed !== true) return json({ error: "unauthorized" }, 401);

    const id = String((await req.json().catch(() => ({})))?.message_id ?? "");
    if (!UUID_RE.test(id)) return json({ error: "bad request" }, 400);

    const { data: m, error: mErr } = await admin.from("crew_messages").select("*").eq("id", id).maybeSingle();
    if (mErr) throw new Error(`crew_messages: ${mErr.message}`);
    if (!m) return json({ skipped: "no such message" });
    if (m.deleted_at) return json({ skipped: "deleted" });
    if (Date.now() - Date.parse(m.sent_at) > MAX_AGE_MS) return json({ skipped: "old" });

    // A private chat's id sits where a job's would, and is asked about first:
    // it must never be mistaken for a job and rung to everybody who sees jobs.
    let members: string[] | null = null;
    if (m.job_sync_id) {
      const { data: group, error } = await admin.from("crew_groups")
        .select("id, crew_group_members(user_id)")
        .eq("company_id", m.company_id).eq("id", m.job_sync_id).maybeSingle();
      if (error) throw new Error(`crew_groups: ${error.message}`);
      if (group) members = (group.crew_group_members ?? []).map((x: { user_id: string }) => x.user_id);
    }

    let job: Record<string, unknown> | null = null;
    if (m.job_sync_id && !members) {
      const { data, error } = await admin.from("jobs")
        .select("sync_id, customer_name, assigned_employee_sync_id, cancelled_at, deleted_at")
        .eq("company_id", m.company_id).eq("sync_id", m.job_sync_id).maybeSingle();
      if (error) throw new Error(`jobs: ${error.message}`);
      job = data;
    }

    // Whoever muted this chat hears it only when it names them. A failed read
    // rings as before: a missed message is worse than one ring too many.
    const { data: mutes } = await admin.from("crew_chat_mutes").select("user_id")
      .eq("company_id", m.company_id).eq("chat", m.job_sync_id ?? "team");
    const muted = new Set((mutes ?? []).map((x: { user_id: string }) => x.user_id));
    const ring = (await crewMessageRecipients(admin, m as CrewMessage, job, members))
      .filter((id) => !muted.has(id) || (m.tagged ?? []).includes(id));
    const devices = ring.length ? await devicesOf(admin, m.company_id, ring) : [];
    if (!devices.length) { log("nobody"); return json({ sent: 0 }); }

    const raw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT");
    if (!raw) { log("not_configured"); return json({ error: "push not configured" }, 503); }
    const sa = JSON.parse(raw);
    const bearer = await accessToken(sa);
    const place = { jobName: typeof job?.customer_name === "string" ? job.customer_name : null, members };

    const stale: string[] = [];
    let sent = 0, failed = 0;
    for (const d of devices) {
      const outcome = await sendData(
        d.token, sa.project_id, bearer, crewMessageData(m as CrewMessage, place, d.user_id));
      if (outcome.ok) sent++;
      else {
        failed++;
        if (outcome.stale) stale.push(d.token);
        else log("send_failed", { status: outcome.status });
      }
    }
    if (stale.length) await admin.from("device_tokens").delete().in("token", stale);
    log("done", { sent, failed, removed: stale.length });
    return json({ sent, failed, removed: stale.length });
  } catch (e) {
    console.error(JSON.stringify({ fn: "notify-crew-message", outcome: "error", reason: String(e) }));
    return json({ error: "failed" }, 500);
  }
});
