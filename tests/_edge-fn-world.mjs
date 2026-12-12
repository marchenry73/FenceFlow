// One real edge function on a fake database and a fake network, for tests of
// what a homeowner or the office is answered. The TypeScript is stripped and
// run as it is; nothing here reaches Supabase, Stripe or Square.
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";
import * as squareToken from "../supabase/functions/_shared/square-token.ts";

export const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
export const CO = "c0000000-0000-4000-8000-000000000001";
export const JOB = "a0000000-0000-4000-8000-00000000000a";
export const TOKEN = "b0000000-0000-4000-8000-00000000000b";
export const APPROVED = "2026-12-01T12:00:00Z";

/** `fetchImpl` is the processor. `crash` names a table whose reads throw;
 *  `readErrors` maps a table to the error its reads answer. */
export function world(fn, { job = {}, conn = null, fetchImpl = async () => new Response("{}"), getUser, crash, readErrors = {}, asks = [], env = {} } = {}) {
  const tables = {
    companies: [{ id: CO, name: "Test Fence Co", subscription_plan: "crew" }],
    profiles: [{ id: "user-1", company_id: CO, role: "OWNER" }],
    jobs: [{ id: "job-1", sync_id: JOB, company_id: CO, customer_name: "Pat", phone: "(555) 010-4321", status: "SENT",
      deleted_at: null, cancelled_at: null, quote_token: TOKEN, quote_approved_at: APPROVED, reapproval_required_at: null,
      contract_total: 1000, amount_paid: 0, refunded_amount: 0, deposit_amount: 400, ...job }],
    payment_connections: conn ? [conn] : [],
    job_cancel_requests: asks,
  };
  class Query {
    constructor(name) { this.name = name; this.filters = []; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    insert(p) { (tables[this.name] ??= []).push({ ...p }); return Promise.resolve({ data: null, error: null }); }
    like(k, v) { this.filters.push((r) => String(r[k]).startsWith(v.replace(/%$/, ""))); return this; }
    upsert(p, { onConflict }) {
      const old = (tables[this.name] ??= []).find((r) => r[onConflict] === p[onConflict]);
      if (old) Object.assign(old, p); else tables[this.name].push({ ...p });
      return Promise.resolve({ data: null, error: null });
    }
    update(p) { this.payload = p; return this; }
    maybeSingle() { this.one = true; return this.run(); }
    single() { return this.maybeSingle(); }
    then(a, b) { return this.run().then(a, b); }
    async run() {
      if (crash === this.name) throw new Error("planted crash");
      if (readErrors[this.name]) return { data: null, error: readErrors[this.name] };
      const hit = (tables[this.name] ??= []).filter((r) => this.filters.every((f) => f(r)));
      if (this.payload) hit.forEach((r) => Object.assign(r, this.payload));
      return { data: this.one ? hit[0] ?? null : structuredClone(hit), error: null };
    }
  }
  for (const m of ["select", "or", "order", "limit", "in", "not"]) Query.prototype[m] = function () { return this; };
  const db = {
    from: (n) => new Query(n),
    rpc: async (name) => readErrors[name] ? { data: null, error: readErrors[name] } : ({ data: name === "quote_phone_try" ? "OK" : true, error: null }),
    auth: { getUser: getUser ?? (async () => ({ data: { user: { id: "user-1" } }, error: null })) },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) },
  };
  const shared = { ...quoteDeposit, ...jobPush, ...paymentsReady, ...squareToken, moneyDevices: async () => [], jobDevices: async () => [] };
  const names = [];
  const js = stripTypeScriptTypes(read(`supabase/functions/${fn}/index.ts`))
    .replace(/^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm, (_, list, from) => {
      if (!/supabase-js/.test(from)) names.push(...list.split(",").map((s) => s.trim()).filter(Boolean));
      return "";
    }).replace(/^export /gm, "");
  let handler;
  const said = [];
  const Deno = { env: { get: (k) => (k === "STRIPE_SECRET_KEY" ? "sk_test_placeholder" : env[k]) }, serve: (h) => { handler = h; } };
  new Function("Deno", "createClient", "fetch", "console", ...names, js)(Deno, () => db, fetchImpl,
    { ...console, log() {}, error: (...a) => said.push(a.join(" ")) }, ...names.map((n) => shared[n]));
  const call = (init, query = `t=${TOKEN}`) => handler(new Request(`https://fn.test/${fn}?${query}`, init));
  return {
    tables, said, call,
    post: async (body, headers = {}) => {
      const r = await call({ method: "POST", headers, body: JSON.stringify(body) });
      return { status: r.status, body: await r.json() };
    },
  };
}
