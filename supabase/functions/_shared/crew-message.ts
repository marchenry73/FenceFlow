/**
 * Who a chat message rings, and what the alert says. No Deno and no
 * supabase-js, so tests/crew-chat.test.mjs runs it under plain Node.
 *
 * The audience is the database's own rule (supabase_r90_crew_chat.sql):
 *   job chat   whoever can open the job; on a cancelled job, only the office.
 *   team chat  everyone in the company but a login whose crew record has been
 *              switched off and who does not see every job.
 *   private    its members, less anyone who would not hear the team chat.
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
  /** The people it names (supabase_r91_chat_people.sql). */
  tagged?: string[] | null;
  /** Pictures, documents, recordings (supabase_r110_chat_like_texting.sql). */
  files?: { type?: string; name?: string }[] | null;
}

/**
 * What stands for a message with no words, in every language at once. The same
 * as crew_files_label() in supabase_r110_chat_like_texting.sql.
 */
export function filesLabel(files: CrewMessage["files"]): string {
  const list = files ?? [];
  if (!list.length) return "";
  const kinds = new Set(list.map((f) => String(f.type ?? "").split("/")[0]));
  const only = kinds.size === 1 ? [...kinds][0] : "";
  const many = list.length > 1 ? ` ${list.length}` : "";
  if (only === "image") return "📷" + many;
  if (only === "video") return "🎬" + many;
  if (only === "audio") return "🎤";
  return `📎 ${list[0].name ?? ""}${list.length > 1 ? ` +${list.length - 1}` : ""}`;
}

/** FCM refuses a data payload over 4096 bytes; the chat itself has the rest. */
const MAX_ALERT_CHARS = 300;

/** Kept the same in notify/FenceFlowMessagingService.kt. */
export const KIND = "crew_message";

/** Where a message was said, when that is not the team chat. */
export interface ChatPlace {
  jobName?: string | null;
  /** A private chat's members; its message has no job. */
  members?: string[] | null;
}

/**
 * The alert for one person. `tagged` and `private` let the phone say so in its
 * own language; a phone from before them shows the title as it is.
 */
export function crewMessageData(m: CrewMessage, place: ChatPlace, to?: string): Record<string, string> {
  const who = m.sender_name.trim() || "Someone";
  const jobName = place.jobName;
  const said = m.body || filesLabel(m.files);
  const chars = [...said];
  return {
    kind: KIND,
    // "Cal - Smith". The team chat has no name of its own here: the phone
    // writes that word in its own language when `chat` is "team".
    title: m.job_sync_id && !place.members ? `${who} - ${jobName?.trim() || "Job"}` : who,
    body: chars.length > MAX_ALERT_CHARS ? chars.slice(0, MAX_ALERT_CHARS - 1).join("") + "…" : said,
    chat: m.job_sync_id ?? "team",
    sender: who,
    jobName: jobName?.trim() ?? "",
    ...(place.members ? { private: "1" } : {}),
    ...(to && m.tagged?.includes(to) ? { tagged: "1" } : {}),
  };
}

// deno-lint-ignore no-explicit-any
export async function crewMessageRecipients(db: any, m: CrewMessage, job: Record<string, unknown> | null, members: string[] | null = null): Promise<string[]> {
  let ids: string[];
  if (m.job_sync_id && !members) {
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
      .map((p) => p.id)
      .filter((id) => !members || members.includes(id));
  }
  return ids.filter((id) => id && id !== m.sender_id);
}
