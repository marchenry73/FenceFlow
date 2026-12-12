// G1: the contractor's licence number on the customer's quote (quote.html),
// only when one is set.
//
// Run with:  node --test tests/a403-quote-shows-licence.test.mjs
//
// The real quote-view handler runs here, TypeScript stripped by Node, with an
// in-memory service-role client (the harness of a38 / c2, cut down). Nothing
// touches the network or a database; every value is obviously fake.
//
// WHAT THIS GUARDS
//   1. companies.license_no reaches the page as company.license, trimmed, on
//      one line, at most 60 characters; "" when blank.
//   2. It is its OWN read. A failed or throwing licence read gives "" and never
//      blanks the company name (the name select is a .single()).
//   3. The name select did not grow license_no.
//   4. quote.html shows it through one contactLine() used by the header and
//      the downloaded copy, worded in en/es/fr, and shows nothing when blank.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import * as quoteDeposit from "../supabase/functions/_shared/quote-deposit.ts";
import * as jobPush from "../supabase/functions/_shared/job-push.ts";
import * as pushRecipients from "../supabase/functions/_shared/push-recipients.ts";
import * as paymentsReady from "../supabase/functions/_shared/payments-ready.ts";

const COMPANY = "c4030000-0000-4000-8000-000000000001";
const JOB = "a4030000-0000-4000-8000-00000000000a";
const JOB_ID = "14030000-0000-4000-8000-000000000001";
const TOKEN = "b4030000-0000-4000-8000-00000000000b";
const SHARED = {
  "../_shared/quote-deposit.ts": quoteDeposit,
  "../_shared/job-push.ts": jobPush,
  "../_shared/push-recipients.ts": pushRecipients,
  "../_shared/payments-ready.ts": paymentsReady,
};
const SRC = readFileSync(new URL("../supabase/functions/quote-view/index.ts", import.meta.url), "utf8");
const PAGE = readFileSync(new URL("../website/quote.html", import.meta.url), "utf8");

function load(db) {
  let js = stripTypeScriptTypes(SRC);
  const importRe = /^import\s*\{([\s\S]*?)\}\s*from\s*"([^"]+)";?[ \t]*$/gm;
  const provided = {};
  for (const [, list, from] of js.matchAll(importRe)) {
    const names = list.split(",").map((n) => n.trim()).filter(Boolean);
    if (/supabase-js/.test(from)) provided.createClient = () => db;
    else if (Object.hasOwn(SHARED, from)) for (const n of names) provided[n] = SHARED[from][n];
    else assert.fail(`an import the harness does not supply: ${from}`);
  }
  js = js.replace(importRe, "").replace(/^export /gm, "");
  let handler = null;
  const Deno = { env: { get: () => undefined }, serve: (h) => { handler = h; } };
  const names = Object.keys(provided);
  new Function("Deno", "fetch", ...names, js)(Deno, async () => new Response("{}", { status: 404 }), ...names.map((n) => provided[n]));
  return handler;
}

/** `licence` = { error } | { throws } makes ONLY the license_no read fail. */
function fakeDb(tables, licence = {}) {
  const t = structuredClone(tables);
  const log = [];
  class Query {
    constructor(table) { this.table = table; this.filters = []; this.cols = "*"; this.op = "select"; }
    select(cols) { this.cols = cols ?? "*"; return this; }
    eq(k, v) { this.filters.push((r) => String(r[k]) === String(v)); return this; }
    is(k, v) { this.filters.push((r) => (v === null ? r[k] == null : r[k] === v)); return this; }
    order() { return this; }
    limit() { return this; }
    update(p) { this.op = "update"; this.payload = p; return this; }
    maybeSingle() { this.mode = "maybe"; return this.run(); }
    single() { this.mode = "one"; return this.run(); }
    then(ok, bad) { return this.run().then(ok, bad); }
    async run() {
      log.push({ op: this.op, table: this.table, cols: String(this.cols) });
      if (this.table === "companies" && String(this.cols).trim() === "license_no") {
        if (licence.throws) throw new Error("planted: network down");
        if (licence.error) return { data: null, error: { message: "planted: no grant" } };
      }
      const rows = (t[this.table] ??= []);
      const hit = rows.filter((r) => this.filters.every((f) => f(r)));
      if (this.op === "update") { hit.forEach((r) => Object.assign(r, this.payload)); return { data: null, error: null }; }
      const cols = String(this.cols).split(",").map((c) => c.trim()).filter(Boolean);
      const out = hit.map((r) => (cols.includes("*") ? r : Object.fromEntries(cols.filter((c) => c in r).map((c) => [c, r[c]]))));
      if (this.mode === "maybe") return { data: out[0] ?? null, error: null };
      if (this.mode === "one") return out[0] ? { data: out[0], error: null } : { data: null, error: { message: "no row" } };
      return { data: out, error: null };
    }
  }
  return { log, from: (table) => new Query(table), rpc: async () => ({ data: true, error: null }) };
}

function world(license_no, licence) {
  const db = fakeDb({
    jobs: [{
      id: JOB_ID, sync_id: JOB, company_id: COMPANY, customer_name: "Test Buyer", address: "1 Test St",
      phone: "", status: "SENT", deleted_at: null, quote_token: TOKEN,
      contract_total: 5000, accepted_total: null, signed_at: null,
      quote_approved_at: null, quote_approved_name: "", quote_approved_signature_path: null,
      reapproval_required_at: null, reapproval_reason: "",
      amount_paid: 0, refunded_amount: 0, deposit_amount: 0, tax_rate_percent: 0, discount_percent: 0,
      quote_viewed_at: "2026-09-01T00:00:00Z", calibration_pixels_per_foot: 20,
      quote_phone_attempts: 0, quote_phone_locked_until: null,
    }],
    companies: [{ id: COMPANY, name: "TESTONLY Fence Co", phone: "555-0100", email: "office@example.invalid", license_no }],
    company_settings: [], estimate_line_items: [], change_orders: [], fence_runs: [], payment_connections: [],
  }, licence);
  return { db, handler: load(db) };
}
const view = async (w) => {
  const res = await w.handler(new Request(`https://fn.test/quote-view?t=${TOKEN}`));
  return { status: res.status, body: await res.json() };
};

test("a set licence reaches the page as company.license, trimmed", async () => {
  const { status, body } = await view(world("  C-TESTONLY-123  "));
  assert.equal(status, 200);
  assert.equal(body.company.license, "C-TESTONLY-123");
  assert.equal(body.company.name, "TESTONLY Fence Co");
});

test("blank, missing or null licence gives an empty string, not a made-up one", async () => {
  for (const v of ["", "   ", null, undefined]) {
    const { body } = await view(world(v));
    assert.equal(body.company.license, "", `license_no ${JSON.stringify(v)}`);
  }
});

test("a messy licence is put on one line and capped at 60 characters", async () => {
  const { body } = await view(world("LIC\n\tTESTONLY\u0000 9 " + "X".repeat(200)));
  assert.doesNotMatch(body.company.license, /[\u0000-\u001f\u007f]/);
  assert.ok(body.company.license.startsWith("LIC TESTONLY 9 X"));
  assert.ok(body.company.license.length <= 60);
});

test("a failed or throwing licence read gives '' and never blanks the header", async () => {
  for (const licence of [{ error: true }, { throws: true }]) {
    const { status, body } = await view(world("C-TESTONLY-123", licence));
    assert.equal(status, 200, JSON.stringify(licence));
    assert.equal(body.company.license, "");
    assert.equal(body.company.name, "TESTONLY Fence Co", "the licence read blanked the name");
    assert.equal(body.company.phone, "555-0100");
  }
});

test("the licence is its own one-column read; the name select did not grow it", async () => {
  const w = world("C-TESTONLY-123");
  await view(w);
  const reads = w.db.log.filter((l) => l.table === "companies" && l.op === "select");
  const nameSelect = reads.find((r) => /\bname\b/.test(r.cols));
  assert.ok(nameSelect);
  assert.doesNotMatch(nameSelect.cols, /license/);
  assert.ok(reads.some((r) => r.cols.trim() === "license_no"), "no one-column licence read");
});

// ------------------------------------------------------------- the page ---
function grab(name) {
  const start = PAGE.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} not found in quote.html`);
  let i = PAGE.indexOf("{", start), depth = 0;
  for (; i < PAGE.length; i++) {
    if (PAGE[i] === "{") depth++;
    else if (PAGE[i] === "}" && --depth === 0) break;
  }
  return PAGE.slice(start, i + 1);
}

test("contactLine: phone · email · licence, each only when set", () => {
  const tr = (k, v) => (k === "licenseNo" ? `License #${v}` : k);
  const contactLine = new Function("tr", `${grab("contactLine")}; return contactLine;`)(tr);
  assert.equal(contactLine({ phone: "555-0100", email: "a@example.invalid", license: "C-1" }),
    "555-0100 · a@example.invalid · License #C-1");
  assert.equal(contactLine({ phone: "555-0100", email: "", license: "" }), "555-0100");
  assert.equal(contactLine({ phone: "", email: "", license: "  " }), "");
  assert.equal(contactLine({ license: "C-1" }), "License #C-1");
  // An older quote-view with no license field at all.
  assert.equal(contactLine({ phone: "555-0100", email: "a@example.invalid", logoUrl: null }), "555-0100 · a@example.invalid");
  assert.equal(contactLine(undefined), "");
});

test("the header and the downloaded copy both use contactLine", () => {
  assert.match(PAGE, /\$\('coContact'\)\.textContent=contactLine\(q\.company\)/);
  assert.match(PAGE, /companyContact: contactLine\(quote\.company\)/);
  assert.doesNotMatch(PAGE, /\[q(uote)?\.company\.phone, ?q(uote)?\.company\.email\]/,
    "a second hand-built contact line would drop the licence");
});

test("the licence wording exists in en, es and fr, with one %s each", () => {
  const found = [...PAGE.matchAll(/licenseNo: '([^']*)'/g)].map((m) => m[1]);
  assert.deepEqual(found, ["License #%s", "Licencia n.º %s", "Licence n° %s"]);
  for (const s of found) assert.equal(s.split("%s").length, 2);
});

test("the header contact line wraps rather than running off a 360px screen", () => {
  assert.match(PAGE, /header \.sub\{[^}]*overflow-wrap:anywhere/);
});
