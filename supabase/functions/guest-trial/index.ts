// ONE GUEST DEMO PER DEVICE.
//
// Owner's decision, 7 Nov 2026: somebody who installs the app gets ONE
// 15-minute look, and after it they buy or sign in. Before this, the clock was
// GuestSession.DURATION_MS (1 hour) kept in the handset's own DataStore --
// "Device-local only, never synced: guest mode never talks to the cloud" -- so
// deleting the app and reinstalling started a fresh hour, for ever.
//
// This is the only thing in the product that remembers a device with no
// account attached to it, so it is deliberately the smallest record that can
// answer one question: has this device already had its free demo?
//
// WHAT IT STORES. sha256(pepper || ANDROID_ID), hex. Never the identifier.
// The pepper is a server secret this function reads and the table never sees,
// so the stored value cannot be turned back into a device id by anyone who
// gets the table. The row carries no account, no company, no name and no
// location: it cannot be joined to a person.
//
// WHY ANDROID_ID AND NOT SOMETHING STRONGER. It survives deleting the app,
// clearing its data and reinstalling, because it is keyed to the app's signing
// key and the device. It does NOT survive a factory reset. The only sanctioned
// way to survive a reset is Play Integrity's device recall, which requires the
// app to be distributed through Google Play -- FenceFlowApp is a direct APK
// download served by apk-proxy -- and is in any case still beta behind an
// interest form. Checked and parked by the owner on 7 Nov 2026: a factory
// reset wipes the whole phone to save the price of one month.
//
// THE OFFLINE RULE. A phone with no signal cannot ask us anything, so the app
// runs a SHORTER demo on its own (OFFLINE_MS) and tells us how much of it it
// used the first time it can reach us. We then grant the remainder of the full
// demo, not a fresh one -- otherwise airplane mode is worth an extra five
// minutes to anybody who notices. A device that never comes online keeps
// getting the short demo on each reinstall, which is the cost the owner
// accepted when choosing a shorter offline demo over no offline demo at all.
//
// NO LOGIN: a guest has no session, so config.toml sets verify_jwt = false for
// this function. What stands in for the gateway's check is that the endpoint
// can do exactly one thing -- claim or read one device's demo -- writes
// nothing an attacker would want, and returns nothing about anybody else.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

const env = (k: string) => Deno.env.get(k) ?? "";

/** The full demo, and the most the app may award itself with no signal. */
const FULL_MS = 15 * 60 * 1000;
const OFFLINE_MS = 5 * 60 * 1000;

/**
 * ANDROID_ID is 16 hex characters. Accepting a wider range because a handful
 * of devices return something longer, and because refusing a real device is a
 * worse failure here than accepting a made-up one: a made-up id only ever
 * buys the person who made it up one demo under a name nobody else will use.
 */
const DEVICE_RE = /^[0-9a-f]{16,64}$/i;

async function sha256Hex(s: string): Promise<string> {
  const bytes = new TextEncoder().encode(s);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------------------
// A SCRIPT CANNOT FILL THE TABLE.
//
// Any made-up id is a new device, so a loop could write rows for ever. Two
// limits, both on NEW devices only (a known device is always answered):
//   - SENDER_LIMIT an hour from one connection. Generous, because a phone
//     network puts many handsets behind one address. Best effort, as
//     lead-intake's: the count is this copy of the function's memory.
//   - TOTAL_LIMIT an hour over everybody, counted in the table itself, which
//     holds however many addresses or copies of the function are in play.
// The refusal carries no `allowed`, and a phone reads that as "could not ask":
// the visitor gets the short offline demo and the full one once we answer.
// ---------------------------------------------------------------------------
const SENDER_LIMIT = 20;
const TOTAL_LIMIT = 300;
const LIMIT_WINDOW_MS = 3600_000;
const MAX_TRACKED_SENDERS = 5000;
const claimed = new Map<string, number[]>();

/** Who an address counts as: lead-intake's senderOf, word for word (a798 holds them equal). */
function senderOf(ip: string): string {
  // Without a port, if a proxy wrote one: 203.0.113.9:4711, [2001:db8::1]:4711.
  const s = ip.toLowerCase().replace(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/, "$1").replace(/^\[(.*)\](?::\d+)?$/, "$1").split("%")[0];
  if (!s.includes(":")) return s;
  const v4 = s.match(/(?:^|:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4) return v4[1];
  const [head, tail = ""] = s.split("::");
  const h = head ? head.split(":") : [], t = tail ? tail.split(":") : [];
  const groups = s.includes("::") ? [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t] : h;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

/** The connection asking, or null when no address was passed (then it is not counted by sender). */
function senderKey(req: Request): string | null {
  const ip = (req.headers.get("cf-connecting-ip") ?? "").trim() ||
    (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() ||
    (req.headers.get("x-real-ip") ?? "").trim();
  return ip ? senderOf(ip) : null;
}

/** Takes one of the connection's places for this hour; false when it has none left. */
function takePlace(key: string, now: number): boolean {
  const recent = (k: string) => (claimed.get(k) ?? []).filter((t) => now - t < LIMIT_WINDOW_MS);
  const kept = recent(key);
  if (kept.length >= SENDER_LIMIT) return false;
  if (!claimed.has(key) && claimed.size >= MAX_TRACKED_SENDERS) {
    for (const k of [...claimed.keys()]) if (!recent(k).length) claimed.delete(k);
    if (claimed.size >= MAX_TRACKED_SENDERS) claimed.clear();
  }
  claimed.set(key, [...kept, now]);
  return true;
}

/** Gives a place back: no new row came of it. */
function givePlaceBack(key: string, now: number): void {
  const times = claimed.get(key) ?? [];
  const i = times.indexOf(now);
  if (i >= 0) claimed.set(key, [...times.slice(0, i), ...times.slice(i + 1)]);
}

Deno.serve(async (req) => {
  // Before the method check, or the preflight collects the 405 instead.
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error_code: "method", message: "POST only" }, 405);

  const url = env("SUPABASE_URL");
  const service = env("SUPABASE_SERVICE_ROLE_KEY");
  const pepper = env("GUEST_TRIAL_PEPPER");
  // FAILS CLOSED. Hashing with an empty pepper would produce a plain sha256 of
  // the device id -- reversible by anyone with a rainbow table of 16-hex
  // strings -- and it would be stable, so the table would quietly fill with
  // weak hashes that a later fix could not undo. Refusing is the safe
  // direction: no pepper, no demo. Blank is no pepper either; it is only asked,
  // never trimmed, because another pepper would forget every device on file.
  if (!url || !service || !pepper.trim()) {
    return json({ error_code: "not_configured", message: "the server is not configured" }, 503);
  }

  let body: { device_id?: unknown; offline_ms_used?: unknown; app_version?: unknown };
  try { body = await req.json(); } catch { return json({ error_code: "bad_json" }, 400); }

  const deviceId = String(body.device_id ?? "").trim();
  if (!DEVICE_RE.test(deviceId)) {
    return json({ error_code: "bad_device", message: "device_id is not a device identifier" }, 400);
  }

  // Clamped, not trusted. The app reports how long it ran with no signal; a
  // value larger than the offline demo would be a phone claiming it had
  // already used more than we ever grant offline.
  const offlineRaw = Number(body.offline_ms_used ?? 0);
  const offlineUsed = Number.isFinite(offlineRaw)
    ? Math.min(Math.max(offlineRaw, 0), OFFLINE_MS) : 0;
  const appVersion = String(body.app_version ?? "").slice(0, 40);

  const deviceHash = await sha256Hex(pepper + deviceId);
  const admin = createClient(url, service, { auth: { persistSession: false } });

  const { data: existing, error: readErr } = await admin
    .from("guest_device_trials")
    .select("device_hash, expires_at, started_online, first_seen_at")
    .eq("device_hash", deviceHash)
    .maybeSingle();

  // A read that FAILED must not look like a device with no row: that would
  // hand out a fresh demo every time the database hiccuped, which is the
  // opposite of what this endpoint is for.
  if (readErr) {
    return json({ error_code: "read_failed", message: "could not check this device" }, 503);
  }

  const now = Date.now();

  if (existing) {
    const remaining = Math.max(0, new Date(existing.expires_at).getTime() - now);
    // Bookkeeping only, and deliberately not awaited into the answer: a failed
    // last_seen write must never cost somebody their demo.
    admin.from("guest_device_trials")
      .update({ last_seen_at: new Date(now).toISOString(), app_version: appVersion })
      .eq("device_hash", deviceHash).then(() => {}, () => {});
    return json({
      allowed: remaining > 0,
      remainingMs: remaining,
      expiresAt: existing.expires_at,
      fullMs: FULL_MS,
      offlineMs: OFFLINE_MS,
      reason: remaining > 0 ? "running" : "used",
    });
  }

  // First time we have ever heard of this device: the two limits above. The
  // place is taken before anything is awaited, so a burst cannot pass it.
  const busy = () => json({ error_code: "busy", message: "too many new demos just now" }, 429);
  const sender = senderKey(req);
  if (sender && !takePlace(sender, now)) return busy();
  const { count: lastHour, error: countErr } = await admin
    .from("guest_device_trials")
    .select("device_hash", { count: "exact", head: true })
    .gte("first_seen_at", new Date(now - LIMIT_WINDOW_MS).toISOString());
  // A count that failed refuses nobody; the insert below has its own answer.
  if (countErr) console.error("guest-trial: count", countErr.message);
  else if ((lastHour ?? 0) >= TOTAL_LIMIT) {
    if (sender) givePlaceBack(sender, now);
    return busy();
  }

  // Grant the REMAINDER of the full demo, so five minutes taken offline is
  // five minutes off the fifteen.
  const grantMs = Math.max(0, FULL_MS - offlineUsed);
  const expiresAt = new Date(now + grantMs).toISOString();

  const { error: writeErr } = await admin.from("guest_device_trials").insert({
    device_hash: deviceHash,
    expires_at: expiresAt,
    started_online: offlineUsed === 0,
    app_version: appVersion,
  });

  if (writeErr) {
    if (sender) givePlaceBack(sender, now);
    // A race: two requests from the same handset at once, the second losing on
    // the primary key. Read what the winner wrote rather than refusing -- the
    // row exists, which is all this endpoint actually cares about.
    const { data: raced } = await admin
      .from("guest_device_trials")
      .select("expires_at")
      .eq("device_hash", deviceHash).maybeSingle();
    if (!raced) {
      return json({ error_code: "write_failed", message: "could not start the demo" }, 503);
    }
    const remaining = Math.max(0, new Date(raced.expires_at).getTime() - now);
    return json({
      allowed: remaining > 0, remainingMs: remaining, expiresAt: raced.expires_at,
      fullMs: FULL_MS, offlineMs: OFFLINE_MS, reason: remaining > 0 ? "running" : "used",
    });
  }

  return json({
    allowed: grantMs > 0,
    remainingMs: grantMs,
    expiresAt,
    fullMs: FULL_MS,
    offlineMs: OFFLINE_MS,
    reason: "granted",
  });
});
