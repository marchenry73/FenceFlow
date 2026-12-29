/*
 * a794: A SCHEDULED EMAIL DOES NOT OUTLIVE ITS AUTHOR'S COMPANY EMAIL.
 *
 * THE DEFECT. The office's "Company email" switch (mail_access) and the
 * SEE_MONEY permission decide who may send company mail. By hand both are
 * asked; the scheduled door asked neither, and said so in its own notes. So a
 * letter queued by somebody whose mail the owner then switched off still went
 * out, and a draft is readable by its author alone, so nobody could stop it.
 *
 * The rule here is can_use_company_mail()'s, from supabase_mail.sql, and the
 * last test reads that file so the two cannot part unnoticed.
 *
 * The real mail-send through its scheduled door (a502's harness). No network.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { randomUUID } from "node:crypto";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("https://esm.sh/@supabase/supabase-js")) {
      return { url: "data:text/javascript," + encodeURIComponent(
        "export const createClient = (...a) => globalThis.__a794Client(...a);"), shortCircuit: true };
    }
    return next(specifier, context);
  },
});

const ENV = {
  SUPABASE_URL: "https://project.example.supabase.co", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service",
  MAIL_SCHEDULED_TRIGGER_SECRET: "made-up-trigger", MAIL_API_KEY: "re_made_up_key_for_this_test", MAIL_FROM: "noreply@send.example.com",
};
globalThis.Deno = { env: { get: (k) => ENV[k] } };

const NOW = Date.parse("2026-12-29T18:00:00.000Z");
const at = (hours) => new Date(NOW + hours * 36e5).toISOString();
const COMPANY = randomUUID(), AUTHOR = randomUUID();
let db;

globalThis.__a794Client = () => ({
  from(table) {
    const st = { tests: [], patch: null, one: false };
    const run = () => {
      if (db.broken === table) return { data: null, error: { message: "down" } };
      const rows = (db[table] ?? []).filter((r) => st.tests.every((t) => t(r)));
      if (st.patch) rows.forEach((r) => Object.assign(r, st.patch));
      const out = rows.map((r) => ({ ...r }));
      return { data: st.one ? out[0] ?? null : out, error: null };
    };
    const q = {
      select: () => q, order: () => q, limit: () => q,
      update: (p) => { st.patch = p; return q; },
      eq: (c, v) => { st.tests.push((r) => r[c] === v); return q; },
      is: (c, v) => { st.tests.push((r) => (r[c] ?? null) === v); return q; },
      not: (c, _op, v) => { st.tests.push((r) => (r[c] ?? null) !== v); return q; },
      lte: (c, v) => { st.tests.push((r) => r[c] <= v); return q; },
      maybeSingle: async () => { st.one = true; return run(); },
      then: (ok, no) => Promise.resolve().then(run).then(ok, no),
    };
    return q;
  },
  async rpc(name, args) {
    if (name === "company_allowed") return { data: true, error: null };
    if (name === "mail_fenceflow_account") return { data: db.mail_accounts[0].id, error: null };
    if (name === "mail_ingest") {
      const row = { ...args.p_rows[0], id: randomUUID(), thread_id: randomUUID(), company_id: COMPANY };
      db.mail_messages.push(row);
      return { data: [{ message_id: row.id, thread_id: row.thread_id, inserted: true }], error: null };
    }
    return { data: 1, error: null };
  },
  storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
});

const { handleRequest } = await import("../supabase/functions/mail-send/index.ts");

/** One due letter by somebody with this role, these overrides and this switch. */
async function sweep({ role, overrides = "", access, accessRow = {}, broken = null, sendAt = -0.1 }) {
  let posted = 0;
  db = {
    broken,
    mail_drafts: [{ id: randomUUID(), company_id: COMPANY, author_id: AUTHOR, account_id: null, kind: "new",
      to_text: "jane@example.org", cc_text: "", bcc_text: "", subject: "Your fence", body: "Hello Jane",
      job_sync_id: null, quote_send_for: null, hide_cta_url: false, client_send_id: randomUUID(),
      send_at: at(sendAt), send_state: null, send_error: null, updated_at: at(-48) }],
    profiles: [{ id: AUTHOR, company_id: COMPANY, role, permission_overrides: overrides }],
    mail_access: access === undefined ? [] : [{ company_id: COMPANY, profile_id: AUTHOR, allowed: access, ...accessRow }],
    companies: [{ id: COMPANY, name: "Acme Fence", email: "office@example.com", logo_path: null, is_sandbox: false }],
    mail_accounts: [{ id: randomUUID(), company_id: COMPANY, kind: "fenceflow", inbound_token: null }],
    mail_messages: [], mail_threads: [], mail_platform_settings: [], company_settings: [], jobs: [],
  };
  const res = await handleRequest(new Request("https://project.example.supabase.co/functions/v1/mail-send", {
    method: "POST", headers: { "x-fenceflow-trigger": ENV.MAIL_SCHEDULED_TRIGGER_SECRET }, body: "{}",
  }), {
    connect: async () => { throw new Error("nothing may be dialed"); }, resolver: null,
    fetch: async () => { posted++; return new Response(JSON.stringify({ id: randomUUID() }), { status: 200 }); },
    now: () => NOW, sleep: async () => {}, env: (k) => ENV[k], uuid: () => randomUUID(), background: () => null,
  });
  assert.equal(res.status, 200);
  return { posted, state: db.mail_drafts[0].send_state, why: db.mail_drafts[0].send_error };
}

test("whoever may use company email today still has their letter sent", async () => {
  for (const who of [{ role: "OWNER" }, { role: "MANAGER" }, { role: "MANAGER", access: true }, { role: "SALES", access: true },
    { role: "ACCOUNTANT", access: true }, { role: "FOREMAN", overrides: "+SEE_MONEY", access: true }]) {
    const r = await sweep(who);
    assert.deepEqual([r.posted, r.state, r.why], [1, "sent", null], JSON.stringify(who));
  }
});

test("the owner switched it off, or the role never had it: nothing goes, and the draft says why", async () => {
  for (const who of [{ role: "MANAGER", access: false }, { role: "SALES", access: false }, { role: "SALES" }, { role: "ACCOUNTANT" }]) {
    const r = await sweep(who);
    assert.deepEqual([r.posted, r.state], [0, "failed"], JSON.stringify(who));
    assert.match(r.why, /no longer has company email/);
  }
});

test("SEE_MONEY taken away since stops it, whatever the switch says", async () => {
  for (const who of [{ role: "MANAGER", overrides: "-SEE_MONEY" }, { role: "SALES", overrides: "-SEE_MONEY", access: true },
    { role: "FOREMAN", access: true }]) {
    assert.deepEqual([(await sweep(who)).posted, db.mail_drafts[0].send_state], [0, "failed"], JSON.stringify(who));
  }
});

test("an owner is never locked out by a row, and another company's row decides nothing", async () => {
  assert.equal((await sweep({ role: "OWNER", access: false })).posted, 1);
  assert.equal((await sweep({ role: "MANAGER", access: false, accessRow: { company_id: randomUUID() } })).posted, 1);
  assert.equal((await sweep({ role: "SALES", access: true, accessRow: { company_id: randomUUID() } })).posted, 0);
});

test("a switch that cannot be read is not a yes: the letter waits for the next sweep, and gives up when it is too late", async () => {
  const soon = await sweep({ role: "MANAGER", broken: "mail_access" });
  assert.deepEqual([soon.posted, soon.state], [0, null], "put back");
  const late = await sweep({ role: "MANAGER", broken: "mail_access", sendAt: -4 });
  assert.deepEqual([late.posted, late.state], [0, "failed"]);
});

test("the database's own gate still reads the way this copy does", () => {
  const sql = readFileSync(new URL("../supabase_mail.sql", import.meta.url), "utf8").replace(/\s+/g, " ");
  assert.ok(sql.includes("and public.has_permission('SEE_MONEY')"), "SEE_MONEY");
  assert.ok(sql.includes("and (p.role::text = 'OWNER' or coalesce((select a.allowed from public.mail_access a " +
    "where a.company_id = p.company_id and a.profile_id = p.id), p.role::text = 'MANAGER'))"), "OWNER, then the row, then MANAGER");
});
