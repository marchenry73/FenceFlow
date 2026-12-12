/**
 * Who a chat message rings, and what the alert says. No Deno and no
 * supabase-js, so tests/crew-chat.test.mjs runs it under plain Node.
 *
 * The audience is the database's own rule (supabase_r90_crew_chat.sql):
 *   job chat   whoever can open the job; on a cancelled job, only the office.
 *   team chat  everyone in the company but a login whose crew record has been
 *              switched off and who does not see every job.
 * Never the sender. A read that fails tells fewer people, never more.
 */
import { type PushProfile, seesAllJobs, standingJobEvent } from "./job-push.ts";
import { jobAudience } from "./push-recipients.ts";

export interface CrewMessage {
  id: string;
  company_id: string;
  job_sync_id: string | null;
  sender_id: string | null;
  sender_name: string;
  body: string;
  sent_at: string;
}

/** FCM refuses a data payload over 4096 bytes; the chat itself has the rest. */
const MAX_ALERT_CHARS = 300;

/** Kept the same in notify/FenceFlowMessagingService.kt. */
export const KIND = "crew_message";

export function crewMessageData(m: CrewMessage, jobName: string | null): Record<string, string> {
  const who = m.sender_name.trim() || "Someone";
  const chars = [...m.body];
  return {
    kind: KIND,
    // "Cal - Smith". The team chat has no name of its own here: the phone
    // writes that word in its own language when `chat` is "team".
    title: m.job_sync_id ? `${who} - ${jobName?.trim() || "Job"}` : who,
    body: chars.length > MAX_ALERT_CHARS ? chars.slice(0, MAX_ALERT_CHARS - 1).join("") + "…" : m.body,
    chat: m.job_sync_id ?? "team",
    sender: who,
    jobName: jobName?.trim() ?? "",
  };
}

// deno-lint-ignore no-explicit-any
export async function crewMessageRecipients(db: any, m: CrewMessage, job: Record<string, unknown> | null): Promise<string[]> {
  let ids: string[];
  if (m.job_sync_id) {
    if (!job || job.deleted_at) return [];
    // Naming no job and no lead leaves the people who see every job.
    const event = standingJobEvent(
      job.cancelled_at ? { customer_name: job.customer_name } : job, "ACCEPTED");
    ids = [...(await jobAudience(db, m.company_id, event)).keys()];
  } else {
    const { data: profiles, error } = await db
      .from("profiles").select("id, role, permission_overrides").eq("company_id", m.company_id);
    if (error) throw new Error(`profiles: ${error.message}`);
    const { data: emps, error: empsError } = await db
      .from("employees").select("profile_id, is_active, deleted_at")
      .eq("company_id", m.company_id).not("profile_id", "is", null);
    const live = new Set<string>();
    const off = new Set<string>();
    for (const e of emps ?? []) (e.is_active === true && !e.deleted_at ? live : off).add(e.profile_id);
    ids = ((profiles ?? []) as PushProfile[])
      .filter((p) => seesAllJobs(p) || (!empsError && (live.has(p.id) || !off.has(p.id))))
      .map((p) => p.id);
  }
  return ids.filter((id) => id && id !== m.sender_id);
}
