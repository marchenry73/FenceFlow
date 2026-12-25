/**
 * A homeowner asking for a fence, straight into the pipeline.
 *
 * The public get-a-quote page posts here with the company's leads token.
 * Every competitor sells this as "online booking"; the fence version is
 * simpler and better -- name, phone, address, what they want -- because
 * nobody schedules a fence install from a calendar widget, they schedule a
 * site visit after a human calls back.
 *
 *   POST ?c=<leads_token>   {name, phone, email, address, notes, fenceType?, feet?, visitDay?, visitTime?,
 *                            photos?: up to 3 "data:image/jpeg;base64,..."}  -> {ok, company, photos: <stored>}
 *   GET  ?c=<leads_token>[&type=WOOD&feet=120]   -> {types, estimate}
 *   GET  ?c=<leads_token>&who=1   -> the same, with company: {name, logoUrl}
 *
 * The token names exactly one company and authorises two things: creating a
 * DRAFT lead there, and asking for a rough price range when that company has
 * switched one on. Field lengths are capped and the per-company flood check
 * keeps a script from filling a pipeline with junk overnight.
 *
 * A refusal is {error, code}: lead.html prints its own sentence for the code, in
 * the reader's language. `error` is for a page that does not know the code.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

// ---------------------------------------------------------------------------
// THE ROUGH PRICE RANGE (owner decision, 11 Dec 2026).
//
// A range, never one price, from the low and high INSTALLED price per foot the
// company typed for this page (Settings, stored as settings.lead_price_range).
// Not from pricing_tiers: those hold labour only, so a range from them would be
// far too low and would publish what the company pays its crews.
//
// What leaves here is the fence types on offer and two rounded dollar figures.
// The per-foot prices themselves are never sent. Somebody asking for many
// lengths can still work out roughly what they are: any range gives that away.
// ---------------------------------------------------------------------------
const FENCE_WORDS: Record<string, string> = {
  VINYL: "Vinyl", WOOD: "Wood", CHAIN_LINK: "Chain link", ALUMINUM: "Aluminum",
  ORNAMENTAL_IRON: "Ornamental iron", SPLIT_RAIL: "Split rail", COMPOSITE: "Composite",
};
const MIN_FEET = 20;
const MAX_FEET = 2000;

type PriceRange = { low: number; high: number };
type LeadPricing = { rates: Record<string, PriceRange>; minimum: number };

/** The usable prices: none at all unless the company's own switch is on. */
function leadPricingFrom(stored: unknown, minimumCharge: unknown): LeadPricing {
  const out: LeadPricing = { rates: {}, minimum: Math.max(0, Number(minimumCharge) || 0) };
  // deno-lint-ignore no-explicit-any
  const s = stored as any;
  if (s?.on !== true) return out;
  for (const type of Object.keys(FENCE_WORDS)) {
    const low = Number(s.rates?.[type]?.low);
    const high = Number(s.rates?.[type]?.high);
    if (low > 0 && high > low && Number.isFinite(high)) out.rates[type] = { low, high };
  }
  return out;
}

/**
 * The range for one fence, rounded outward so it never reads as a quote. Null
 * when there is no honest range: no prices, a length out of reach, or a fence so
 * short that the company's minimum job charge, not the footage, sets the price.
 */
function estimateFor(p: LeadPricing, type: string, feet: number | null): PriceRange | null {
  const rate = Object.hasOwn(p.rates, type) ? p.rates[type] : null;
  if (!rate || feet === null || feet < MIN_FEET || feet > MAX_FEET) return null;
  const low = rate.low * feet, high = rate.high * feet;
  if (low < p.minimum) return null;
  const step = (v: number) => v < 1_000 ? 50 : v < 10_000 ? 100 : v < 100_000 ? 500 : 1_000;
  const out = { low: Math.floor(low / step(low)) * step(low), high: Math.ceil(high / step(high)) * step(high) };
  return out.low > 0 ? out : null;
}

// ---------------------------------------------------------------------------
// WHEN SHE COULD SHOW SOMEBODY THE YARD (owner's ideas list, quote page 7).
//
// A wish, not a booking: the company still calls back to set the visit, so it
// goes into the lead's notes as one line and books nothing. The page offers
// "any day" or one of the next 14 days (her own calendar), and a part of the
// day. Anything else is dropped without a word: a lead is never refused over
// a preference. The window is a little wider than the page's, for her clock
// against this one.
// ---------------------------------------------------------------------------
const VISIT_TIMES: Record<string, string> = { MORNING: "morning", AFTERNOON: "afternoon", EVENING: "evening" };
const VISIT_DAYS_AHEAD = 21;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
  "October", "November", "December"];

/** "Best time for a visit: ..." or null when she picked nothing usable. */
function visitLine(day: unknown, time: unknown, now: number): string | null {
  const t = Object.hasOwn(VISIT_TIMES, String(time ?? "")) ? VISIT_TIMES[String(time)] : null;
  let d: string | null = null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day ?? "").trim());
  if (m) {
    const at = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    const real = at.getUTCFullYear() === +m[1] && at.getUTCMonth() === +m[2] - 1 && at.getUTCDate() === +m[3];
    const today = Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), new Date(now).getUTCDate());
    const ahead = (at.getTime() - today) / 86_400_000;
    if (real && ahead >= -1 && ahead <= VISIT_DAYS_AHEAD) {
      d = `${WEEKDAYS[at.getUTCDay()]}, ${MONTHS[at.getUTCMonth()]} ${at.getUTCDate()}`;
    }
  }
  if (!d && !t) return null;
  return `Best time for a visit: ${d ?? "any day"}, ${t ? "in the " + t : "any time"}.`;
}

// ---------------------------------------------------------------------------
// PHOTOS OF THE YARD (ideas file, "suggested before": customer photos on
// get-a-quote). Up to MAX_PHOTOS, made small and re-drawn as JPEG on her phone
// by lead.html (which also drops the photo's location), sent as data URLs.
//
// Into the job's own folder, job-files/<company>/<job>/photo/<photo>.jpg, with
// a job_photos row (r51) as a "Before" photo, so the office's job sheet and
// the phones show them as they show their own. A photo that is not a JPEG of
// a sensible size is dropped without a word, and a photo that could not be
// stored costs only itself: a lead is never refused over a picture.
// ---------------------------------------------------------------------------
const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 1_500_000;
const PHOTO_CAPTION = "Sent by the customer with the request";

/** The photos she attached, as JPEG bytes; anything else is left out. */
function photosFrom(v: unknown): Uint8Array[] {
  if (!Array.isArray(v)) return [];
  const out: Uint8Array[] = [];
  for (const p of v.slice(0, MAX_PHOTOS)) {
    const m = typeof p === "string" ? /^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/.exec(p) : null;
    if (!m || m[1].length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4) continue;
    let bin: string;
    try { bin = atob(m[1]); } catch { continue; }
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    // A JPEG starts FF D8 FF; a page that is not ours may label anything "jpeg".
    if (bytes.length < 128 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) continue;
    out.push(bytes);
  }
  return out;
}

type StoredPhoto = { syncId: string; path: string };

/** Uploads what it can, one by one; the ones that went are returned. */
async function storePhotos(admin: ReturnType<typeof createClient>, companyId: string, jobSyncId: string,
                           photos: Uint8Array[]): Promise<StoredPhoto[]> {
  const stored: StoredPhoto[] = [];
  for (const bytes of photos) {
    const syncId = crypto.randomUUID();
    const path = `${companyId}/${jobSyncId}/photo/${syncId}.jpg`;
    try {
      const { error } = await admin.storage.from("job-files")
        .upload(path, bytes, { contentType: "image/jpeg", upsert: false });
      if (error) throw error;
      stored.push({ syncId, path });
    } catch (e) {
      console.error("lead-intake: photo", companyId, String((e as Error)?.message ?? e));
    }
  }
  return stored;
}

// A PER-COMPANY CAP ON THOSE PHOTOS (ideas 2026-12-24: the owner's storage
// bill). The sender and company limits allow 20 leads an hour, so a script
// holding the form's link could store 3 x 1.5 MB x 20 every hour, about
// 2 GB a day, in a company's folder. A real company gets a handful of web
// leads a day. Counted from the rows lead-intake itself wrote (its caption,
// its taken_at), so no SQL: a caption someone edited later counts no more,
// and two requests in the same moment can both pass (the company cap still
// bounds it). A failed count stores none: the lead matters, the photos can
// be asked for.
const PHOTO_DAY_LIMIT = 30;
const PHOTO_MONTH_LIMIT = 150;

/** How many more photos this company may take now; 0 when it cannot be told. */
async function photoRoom(admin: ReturnType<typeof createClient>, companyId: string): Promise<number> {
  const since = async (ms: number) => {
    const { count, error } = await admin.from("job_photos")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("caption", PHOTO_CAPTION)
      .gte("taken_at", new Date(Date.now() - ms).toISOString());
    if (error || typeof count !== "number") {
      console.error("lead-intake: photo count", companyId, error?.message ?? "no count");
      return null;
    }
    return count;
  };
  const day = await since(86_400_000);
  if (day === null) return 0;
  const month = await since(30 * 86_400_000);
  if (month === null) return 0;
  return Math.max(0, Math.min(PHOTO_DAY_LIMIT - day, PHOTO_MONTH_LIMIT - month));
}

const feetFrom = (v: unknown): number | null => {
  const n = Math.round(Number(String(v ?? "").trim() || NaN));
  return Number.isFinite(n) && n > 0 && n <= 100_000 ? n : null;
};

/** Nothing on offer when the read fails: the form must work without a range. */
async function readLeadPricing(admin: ReturnType<typeof createClient>, companyId: string): Promise<LeadPricing> {
  const { data, error } = await admin.from("company_settings")
    .select("range:settings->lead_price_range,minimum:settings->min_job_charge")
    .eq("company_id", companyId).maybeSingle();
  if (error) console.error("lead-intake: price range", companyId, error.message);
  // deno-lint-ignore no-explicit-any
  const row = (error ? null : data) as any;
  return leadPricingFrom(row?.range, row?.minimum);
}

/** The logo as a link that works for an hour (the bucket is private), as quote-view does it. */
async function logoUrlFor(admin: ReturnType<typeof createClient>, path: unknown): Promise<string | null> {
  const p = String(path ?? "").trim();
  if (!p) return null;
  try {
    const { data } = await admin.storage.from("company-logos").createSignedUrl(p, 3600);
    return data?.signedUrl ?? null;
  } catch (e) {
    console.error("lead-intake: logo", String((e as Error)?.message ?? e));
    return null;
  }
}

// ---------------------------------------------------------------------------
// ONE SENDER CANNOT FILL THE COMPANY'S HOUR.
//
// The company cap below (20 website leads an hour) was the only flood check,
// so a script holding the form's link used up all 20 every hour: real
// homeowners read "Too many requests" and the pipeline took the junk. One
// sender now gets SENDER_LIMIT saved requests an hour per company, ahead of
// that cap. A household or a shared office connection sends far fewer.
//
// Best effort, as quote-map's limiter: the count is this copy of the
// function's memory, so another copy counts afresh. The sender is the address
// the platform passes (cf-connecting-ip first, set by Cloudflare when it is in
// front; else the first x-forwarded-for hop, as quote-map reads it; whether
// the platform's proxy replaces a caller-typed one was not checked). With no address the
// request is not counted by sender at all: never "everybody is one sender".
// ---------------------------------------------------------------------------
const SENDER_LIMIT = 3;
const SENDER_WINDOW_MS = 3600_000;
const MAX_TRACKED_SENDERS = 5000;
const sent = new Map<string, number[]>();

/**
 * Who an address counts as. An IPv6 home or phone line is handed a whole /64
 * (2^64 addresses) and a script can use a new one for every request, so IPv6
 * counts by its first four groups. An IPv4 address, also one written inside
 * an IPv6 one (::ffff:203.0.113.9), counts as itself.
 */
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

/** "<company>|<sender>", or null when no address was passed. */
function senderKey(req: Request, companyId: string): string | null {
  const ip = (req.headers.get("cf-connecting-ip") ?? "").trim() ||
    (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() ||
    (req.headers.get("x-real-ip") ?? "").trim();
  return ip ? `${companyId}|${senderOf(ip)}` : null;
}

/** The times within the hour this sender took a slot (saved, or being saved). */
function sentWithinHour(key: string, now: number): number[] {
  const kept = (sent.get(key) ?? []).filter((t) => now - t < SENDER_WINDOW_MS);
  if (kept.length) sent.set(key, kept);
  else sent.delete(key);
  return kept;
}

function noteSent(key: string, now: number): void {
  if (!sent.has(key) && sent.size >= MAX_TRACKED_SENDERS) {
    // Sweep before growing; still full means the traffic is current. Forgetting
    // the counts is a smaller harm than a map that grows for ever.
    for (const k of [...sent.keys()]) sentWithinHour(k, now);
    if (sent.size >= MAX_TRACKED_SENDERS) sent.clear();
  }
  sent.set(key, [...sentWithinHour(key, now), now]);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST" && req.method !== "GET") return json({ error: "POST only." }, 405);

  const url = new URL(req.url);
  const token = (url.searchParams.get("c") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/.test(token)) return json({ error: "That link is not valid.", code: "bad_link" }, 400);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // A read that failed says nothing about the company. "Not taking requests,
  // contact them directly" sends her away for good; this asks her to try again.
  const tryAgain = () => json({ error: "Could not save the request just now.", code: "not_saved" }, 503);
  const { data: co, error: coError } = await admin
    .from("companies").select("id, name, suspended, logo_path")
    .eq("leads_token", token).maybeSingle();
  // 22P02: 36 characters of the right kind that are still no uuid. No such link.
  if (coError && coError.code !== "22P02") {
    console.error("lead-intake: company", coError.message);
    return tryAgain();
  }
  if (!co) return json({ error: "That company is not taking requests right now.", code: "closed" }, 404);
  // company_allowed, not the raw suspended flag. Nothing sets that flag when
  // a trial simply runs out -- the app and the office lock on the date, via
  // this function -- so a lapsed company's public form went on collecting
  // homeowners' requests into an account nobody could open.
  //
  // NOT `allowed === false`. Two answers are not `false` and are not a yes
  // either, and both used to walk straight past this gate:
  //
  //   - a FAILED rpc. supabase-js hands back data: null with the reason in
  //     `error` -- a revoked EXECUTE on the function (which has happened
  //     here), a schema-cache miss after a redeploy, a statement timeout.
  //     null !== false, so the form reopened the moment the check broke.
  //   - a NULL answer with no error at all. company_allowed is
  //     `select ... from companies c where c.id = cid` -- a scalar subquery,
  //     so a company id matching no row returns NULL, not false (checked
  //     against the live function on 2026-10-25: an unknown uuid answers
  //     NULL and a real company answers true).
  //
  // invite-crew, price-job and mail-send all read the error; mail-send also
  // demands a literal true. That is the shape used here, because the request
  // on the other side of this door was typed by a stranger with no session
  // and the only safe default for one is no.
  const { data: allowed, error: allowedError } = await admin.rpc("company_allowed", { cid: co.id });
  if (allowedError) {
    console.error("lead-intake: company_allowed", co.id, allowedError.message);
    // 503, not 404: the company may well be fine and this is worth retrying.
    return tryAgain();
  }
  if (allowed !== true) return json({ error: "That company is not taking requests right now.", code: "closed" }, 404);

  // Past the same gate as a request: a company that is not taking requests
  // quotes nobody a range either.
  if (req.method === "GET") {
    const pricing = await readLeadPricing(admin, co.id);
    return json({
      types: Object.keys(pricing.rates),
      estimate: estimateFor(pricing, url.searchParams.get("type") ?? "", feetFrom(url.searchParams.get("feet"))),
      // Once, when the page opens: whose form this is.
      ...(url.searchParams.get("who") === "1"
        ? { company: { name: co.name, logoUrl: await logoUrlFor(admin, co.logo_path) } }
        : {}),
    });
  }

  const body = (await req.json().catch(() => null)) ?? {};
  const f = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
  // A box nobody can see on lead.html: only a script fills it in. Refused, never
  // swallowed. A browser that filled it for a real person gets a sentence, and
  // the page empties the box, so her second press goes through.
  if (f(body.extra, 200) !== "") {
    return json({ error: "Please press the button once more.", code: "again" }, 400);
  }
  const name = f(body.name, 120);
  const phone = f(body.phone, 40);
  const rawEmail = f(body.email, 120);
  const address = f(body.address, 200);
  const notes = f(body.notes, 1000);

  // ONE address, or none. This function runs with verify_jwt = false, so
  // everything above was typed by a stranger with no session, and it writes
  // straight to jobs.email through the service-role client. The only check here
  // used to be `email.includes("@")`, which accepts
  // "her@example.com, attacker@example.com" -- and the contractor's phone then
  // puts that whole string into Android's EXTRA_EMAIL, which takes a LIST. The
  // quote email it carries holds the quote link, and that link is a bearer
  // token: whoever opens it can approve and sign on her behalf.
  //
  // Refusing at this door is the point. IntentHelpers.openEmailDraft refuses a
  // list too (and tests/a76 holds it to that), but that is the far end; this is
  // where the value gets in, and a bad row here also reaches send-follow-ups,
  // which emails automatically with figures in it and no further tap from
  // anyone. Gate the funnel, not each consumer.
  //
  // Not a full RFC 5322 validator on purpose: that accepts a quoted local part
  // containing a comma, which is exactly the shape being refused, and no fence
  // customer has one. A refused address costs the homeowner a retype. An
  // accepted list costs the quote.
  const emailLooksSingle = (() => {
    if (rawEmail === "") return false;
    for (const ch of rawEmail) {
      if (ch === "," || ch === ";" || /\s/.test(ch) || ch.charCodeAt(0) < 0x20) return false;
    }
    const at = rawEmail.indexOf("@");
    if (at <= 0 || at !== rawEmail.lastIndexOf("@") || at === rawEmail.length - 1) return false;
    const domain = rawEmail.slice(at + 1);
    const dot = domain.indexOf(".");
    return dot > 0 && dot < domain.length - 1 && !domain.includes("..");
  })();
  // An address that was given but is not usable is dropped rather than stored:
  // a half-valid string in jobs.email is worse than an empty column, because
  // send-follow-ups selects on `email <> ''` and would mail it.
  const email = emailLooksSingle ? rawEmail : "";

  if (name.length < 2) return json({ error: "Your name, so they know who to call.", code: "name" }, 400);
  if (rawEmail !== "" && !emailLooksSingle) {
    return json({ error: "That email address does not look right — please check it, or leave it blank and give a phone number.", code: "email" }, 400);
  }
  if (phone.length < 7 && email === "") {
    return json({ error: "A phone number or an email — they need a way to reach you.", code: "contact" }, 400);
  }

  // One sender first (see SENDER_LIMIT): only requests that are saved count.
  // The slot is taken here, before any wait, so twenty requests sent at once
  // cannot all pass; it is given back below if nothing is saved.
  const sender = senderKey(req, co.id);
  const takenAt = Date.now();
  if (sender) {
    if (sentWithinHour(sender, takenAt).length >= SENDER_LIMIT) {
      return json({ error: "Try again in a little while.", code: "busy" }, 429);
    }
    noteSent(sender, takenAt);
  }
  const giveBack = () => {
    if (!sender) return;
    const times = sent.get(sender) ?? [];
    const i = times.indexOf(takenAt);
    if (i >= 0) times.splice(i, 1);
  };
  // Anything that throws from here on saved nothing either.
  try {

  // Flood check: a real neighbourhood produces a handful of requests a day,
  // not a hundred an hour.
  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const { count, error: countError } = await admin.from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("company_id", co.id)
    .eq("referral_source", "Website")
    .gte("created_at", hourAgo);
  // Open on purpose: a real lead is worth more than one uncounted request.
  if (countError) console.error("lead-intake: flood count", co.id, countError.message);
  if ((count ?? 0) >= 20) {
    giveBack();
    return json({ error: "Try again in a little while.", code: "busy" }, 429);
  }

  // What she picked, and the range that goes with it, so whoever calls back
  // knows which figures she has in mind. Worked out again here: never a figure
  // the browser sent.
  const fenceType = f(body.fenceType, 30);
  const feet = feetFrom(body.feet);
  const picked: string[] = [];
  if (Object.hasOwn(FENCE_WORDS, fenceType)) {
    picked.push(FENCE_WORDS[fenceType] + (feet ? `, about ${feet} ft` : "") + ".");
    const range = feet ? estimateFor(await readLeadPricing(admin, co.id), fenceType, feet) : null;
    const usd = (n: number) => "$" + n.toLocaleString("en-US");
    if (range) picked.push(`Rough range on your quote page: ${usd(range.low)} to ${usd(range.high)}.`);
  } else if (feet) {
    picked.push(`About ${feet} ft.`);
  }
  // The job's id is chosen here, so her photos can go into its folder first
  // and the notes say only what was really stored.
  const jobSyncId = crypto.randomUUID();
  const wanted = photosFrom(body.photos);
  const room = wanted.length ? await photoRoom(admin, co.id) : 0;
  const photos = await storePhotos(admin, co.id, jobSyncId, wanted.slice(0, room));
  const photoLine = photos.length === 1 ? "1 photo of the yard came with the request (in the job's photos)."
    : photos.length ? `${photos.length} photos of the yard came with the request (in the job's photos).` : null;
  // So whoever calls back knows to ask for them.
  const leftLine = wanted.length > room
    ? (wanted.length - room === 1 ? "1 more photo" : `${wanted.length - room} more photos`) +
      " came with the request but could not be kept (over the website's photo allowance, or it could not be checked); ask the customer to send them."
    : null;
  const said = [notes, ...picked, visitLine(body.visitDay, body.visitTime, Date.now()), photoLine, leftLine]
    .filter(Boolean).join("\n");

  const { error } = await admin.from("jobs").insert({
    company_id: co.id,
    sync_id: jobSyncId,
    customer_name: name,
    phone, email, address,
    notes: said ? "From the website: " + said : "",
    referral_source: "Website",
  });
  if (error) {
    giveBack();
    // No job, so nobody would ever see them: best effort, the answer is the same.
    if (photos.length) {
      try { await admin.storage.from("job-files").remove(photos.map((p) => p.path)); } catch { /* see above */ }
    }
    return json({ error: "Could not save the request just now.", code: "not_saved" }, 500);
  }

  if (photos.length) {
    // Without the rows the office still lists the files (it reads the folder);
    // the phones need the rows.
    const takenAt = new Date().toISOString();
    const { error: rowsError } = await admin.from("job_photos").insert(photos.map((p) => ({
      company_id: co.id, job_sync_id: jobSyncId, sync_id: p.syncId, kind: "BEFORE",
      storage_path: p.path, caption: PHOTO_CAPTION, taken_at: takenAt,
    })));
    if (rowsError) console.error("lead-intake: photo rows", co.id, rowsError.message);
  }

  return json({ ok: true, company: co.name, photos: photos.length });

  } catch (e) {
    giveBack();
    console.error("lead-intake: not saved", co.id, String((e as Error)?.message ?? e));
    return json({ error: "Could not save the request just now.", code: "not_saved" }, 500);
  }
});
