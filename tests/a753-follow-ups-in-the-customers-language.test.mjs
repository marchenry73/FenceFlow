// The five older automatic follow-ups (new lead, quote not opened, still
// thinking, deposit, review) went out in English to every customer, though the
// balance, install and drawing letters were already written in the language she
// answered the quote page in. And the two that ask for a yes never said how long
// the price holds, which the page itself says (30 days, r83).
//
// The real letter and the real sender run here on fakes. No network, no mail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as server from "../supabase/functions/_shared/follow-up-logic.ts";
import * as sandbox from "../supabase/functions/_shared/sandbox.ts";
import * as customerReply from "../supabase/functions/_shared/mail/customer-reply.ts";

const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const SRC = stripTypeScriptTypes(read("supabase/functions/send-follow-ups/index.ts"));
const { buildEmail } = new Function("Deno", SRC.replace(/^import[\s\S]*?from\s*"[^"]+";?[ \t]*$/gm, "") +
  "\nreturn { buildEmail };")({ serve() {}, env: { get() {} } });
const KINDS = ["new_lead_not_contacted", "quote_sent_no_view", "quote_viewed_not_approved", "approved_no_deposit", "job_done_review"];
const letter = (kind, lang, extra = {}, status = "SENT") => buildEmail(kind, { customer_name: "Pat Example", status },
  "TESTONLY Fence Co", "https://site.test/q", "https://reviews.test/r", null, { lang, ...extra });

test("each letter in Spanish and French, with its own subject, button and footer", () => {
  const seen = new Set();
  for (const lang of ["es", "fr"]) {
    for (const kind of KINDS) {
      for (const status of kind === "approved_no_deposit" ? ["ACCEPTED", "COMPLETED"] : ["SENT"]) {
        const m = letter(kind, lang, {}, status), en = letter(kind, "en", {}, status);
        assert.notEqual(m.subject, en.subject, `${lang} ${kind} ${status} subject`);
        assert.ok(!seen.has(m.text), `${lang} ${kind} ${status}: a letter of its own`);
        seen.add(m.text);
        assert.match(m.text, lang === "es" ? /^Hola Pat, / : /^Bonjour Pat, /);
        assert.match(m.text, /TESTONLY Fence Co/);
        assert.doesNotMatch(m.text, /\b(Hi|thanks|the link below|View your quote|rather not receive)\b/, `${lang} ${kind}: no English left`);
        assert.match(m.text, lang === "es" ? /Si prefiere no recibir estos mensajes/ : /Si vous préférez ne plus recevoir/);
        const button = kind === "job_done_review"
          ? (lang === "es" ? "Dejar una reseña: https://reviews.test/r" : "Laisser un avis: https://reviews.test/r")
          : (lang === "es" ? "Ver su presupuesto: https://site.test/q" : "Voir votre devis: https://site.test/q");
        assert.ok(m.text.includes(button), `${lang} ${kind}: ${button}`);
        assert.ok(m.html.includes(lang === "es" ? "O pegue esto en su navegador:" : "Ou collez ceci dans votre navigateur :"));
      }
    }
  }
  // A finished fence is not asked for a deposit to get on the schedule, in any language (a541).
  assert.doesNotMatch(letter("approved_no_deposit", "es", {}, "COMPLETED").text, /calendario/);
  assert.doesNotMatch(letter("approved_no_deposit", "fr", {}, "COMPLETED").text, /calendrier/);
  // No name: no "there" in another language.
  const nameless = buildEmail("quote_sent_no_view", { customer_name: "" }, "", null, null, null, { lang: "es" });
  assert.match(nameless.text, /^Hola, su contratista de cercas le envió/);
});

test("English is word for word what it was, with or without the new options", () => {
  const before = buildEmail("quote_viewed_not_approved", { customer_name: "Pat Example" }, "TESTONLY Fence Co", "https://site.test/q", null);
  assert.deepEqual(letter("quote_viewed_not_approved", "en"), { ...before });
  assert.equal(before.subject, "Still thinking it over?");
  assert.equal(before.text, "Hi Pat, thanks for taking a look at the fence quote from TESTONLY Fence Co. Let us know if you have any " +
    "questions -- we're happy to walk through it with you. You can review and approve it any time below.\n" +
    "View your quote: https://site.test/q\n\n\nIf you'd rather not receive these, just reply and let us know.");
  assert.equal(letter("quote_sent_no_view", "de").subject, "Your fence quote is ready", "an unknown language is English");
  assert.match(letter("quote_sent_no_view", "de", { validUntil: "2027-01-08" }).text, /holds until January 8, 2027\./, "and so is its date");
});

test("the two letters that ask for a yes say the day the price holds until, as the quote page prints it", () => {
  const until = { validUntil: "2027-01-08" };
  assert.match(letter("quote_viewed_not_approved", "en", until).text, /any time below\. This price holds until January 8, 2027\.\n/);
  assert.match(letter("quote_sent_no_view", "es", until).text, / Este precio es válido hasta el 8 de enero de 2027\.\n/);
  assert.match(letter("quote_sent_no_view", "fr", until).html, /Ce prix est valable jusqu’au 8 janvier 2027\./);
  // The 1st of a month is the 1st everywhere: the date is read as a calendar date, not a moment.
  assert.match(letter("quote_sent_no_view", "en", { validUntil: "2027-02-01" }).text, /until February 1, 2027\./);
  for (const kind of ["new_lead_not_contacted", "approved_no_deposit", "job_done_review"]) {
    assert.doesNotMatch(letter(kind, "en", until).text, /holds until/, `${kind}: no expiry on a letter that is not asking for a yes`);
  }
  for (const validUntil of [null, "", "soon"]) {
    assert.doesNotMatch(letter("quote_sent_no_view", "en", { validUntil }).text, /holds until/, `no date for ${validUntil}`);
  }
});

// ---- the sender, end to end on fakes (a532's harness) ----
const CO = "c7530000-0000-4000-8000-000000000001";
const ago = (days) => new Date(Date.now() - days * 86400_000).toISOString();
const SETTINGS = { ...server.DEFAULT_SETTINGS, company_id: CO, enabled: true, quote_viewed_not_approved_enabled: true,
  approved_no_deposit_enabled: true, quiet_hours_start: 0, quiet_hours_end: 0 };
const job = (id, over = {}) => ({ id, sync_id: id, company_id: CO, status: "SENT", customer_name: "Pat", email: `${id}@example.test`,
  created_at: ago(41), first_contact_at: null, quote_sent_at: ago(40), quote_last_sent_at: ago(5), quote_viewed_at: ago(39),
  quote_approved_at: null, signed_at: null, reapproval_required_at: null, accepted_total: null, signed_contract_total: null,
  deposit_amount: 500, amount_paid: 0, opted_out_at: null, is_test_fixture: false, deleted_at: null, cancelled_at: null,
  completed_at: null, review_email_sent_at: null, quote_token: id, ...over });

async function send(jobs, langs) {
  const t = { follow_up_settings: [SETTINGS], follow_up_log: [], jobs, job_cancel_requests: [],
    quote_approval_emails: langs.map(([job_sync_id, lang]) => ({ company_id: CO, job_sync_id, lang })),
    companies: [{ id: CO, name: "TESTONLY Fence Co", email: "office@example.test", logo_path: null, is_sandbox: false }] };
  class Query {
    constructor(n) { this.n = n; this.f = []; }
    select(c) { this.cols ??= c; return this; }
    eq(k, v) { this.f.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.f.push((r) => (r[k] ?? null) === v); return this; }
    insert(p) { this.add = p; return this; }
    update(p) { this.patch = p; return this; }
    maybeSingle() { this.one = true; return this.run(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      if (this.add) { const row = { id: "log-" + t[this.n].length, ...this.add }; t[this.n].push(row); return { data: row, error: null }; }
      let hit = (t[this.n] ?? []).filter((r) => this.f.every((f) => f(r)));
      if (this.patch) hit.forEach((r) => Object.assign(r, this.patch));
      else if (this.n === "jobs") hit = hit.map((r) => Object.fromEntries(this.cols.split(",").map((c) => [c.trim(), r[c.trim()]])));
      return { data: this.one ? hit[0] ?? null : hit, count: hit.length, error: null };
    }
  }
  for (const m of ["not", "gte", "order", "range", "limit"]) Query.prototype[m] = function () { return this; };
  const db = { from: (n) => new Query(n), rpc: async () => ({ data: true, error: null }) };
  const shared = { ...server, ...sandbox, ...customerReply }, names = [];
  const js = SRC.replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
    if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter((n) => n in shared));
    return "";
  }).replace(/^export /gm, "");
  const env = { FOLLOWUPS_TRIGGER_SECRET: "placeholder", MAIL_API_KEY: "placeholder", MAIL_FROM: "a@example.test", MAIL_API_URL: "https://mail.test/" };
  const mail = {};
  let handler;
  new Function("Deno", "createClient", "fetch", "setTimeout", "console", ...names, js)(
    { env: { get: (k) => env[k] }, serve: (h) => { handler = h; } }, () => db,
    async (_url, init) => { const b = JSON.parse(init.body); mail[b.to[0].split("@")[0]] = b; return new Response('{"id":"m"}'); },
    (fn) => setImmediate(fn), { ...console, error() {}, log() {} }, ...names.map((n) => shared[n]));
  await handler(new Request("https://fn.test/", { method: "POST", headers: { "x-fenceflow-trigger": "placeholder" } }));
  return mail;
}

test("the sender writes in the customer's language and names the quote's last day", async () => {
  const mail = await send([job("plain"), job("spanish"), job("owes", { status: "ACCEPTED", quote_approved_at: ago(9) })],
    [["spanish", "es"], ["owes", "fr"], ["plain", null]]);
  assert.deepEqual(Object.keys(mail).sort(), ["owes", "plain", "spanish"]);
  // Sent again 5 days ago: good for 30 days from then (quoteExpiryOf).
  const last = new Date(Date.parse(ago(5)) + 30 * 86400_000).toISOString().slice(0, 10);
  const day = (lang) => new Intl.DateTimeFormat(lang, { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" })
    .format(new Date(last + "T12:00:00Z"));
  assert.equal(mail.plain.subject, "Still thinking it over?");
  assert.ok(mail.plain.text.includes(`This price holds until ${day("en")}.`), mail.plain.text);
  assert.equal(mail.spanish.subject, "¿Todavía lo está pensando?");
  assert.ok(mail.spanish.text.includes(`Este precio es válido hasta el ${day("es")}.`), mail.spanish.text);
  // Approved: no expiry, and in French.
  assert.equal(mail.owes.subject, "Plus qu’une étape pour planifier votre clôture");
  assert.doesNotMatch(mail.owes.text, /valable jusqu/);
});
