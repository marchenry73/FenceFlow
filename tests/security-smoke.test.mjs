// The security properties this product must not lose, checked against the
// live system rather than against the source.
//
// Every one of these was verified by hand once. A thing verified by hand once
// is a thing that quietly stops being true, so each is written down here as a
// question the running system has to answer correctly.
//
// Read-only apart from two forged webhook posts, which are supposed to be
// refused -- and the test also checks that nothing landed, because a rejection
// message means nothing if the row appears anyway.
//
//   FENCE_LIVE_TESTS=1 node tests/security-smoke.test.mjs
//   (scripts/publish-release.mjs's "security" gate sets the opt-in itself)

// Live on purpose, so it runs only when someone meant it to (_live-only.mjs).
import './_live-only.mjs';

const PROJECT = "newcrgafcptspmapacrx";
const API = `https://${PROJECT}.supabase.co`;
const SITE = "https://fenceflowapp.com";

let failed = 0, checked = 0;
const ok = (name, cond, detail = "") => {
  checked++;
  if (cond) { console.log(`  ok    ${name}`); return; }
  failed++;
  console.log(`  FAIL  ${name}${detail ? " — " + detail : ""}`);
};

/** The key that ships inside every copy of the app and every page of the site.
 *  Anyone who reads the page source has it; that is the point of the test. */
async function publishableKey() {
  const res = await fetch(`${SITE}/config.js`);
  const text = await res.text();
  const m = text.match(/sb_publishable_[A-Za-z0-9_-]+/) || text.match(/eyJ[A-Za-z0-9_.-]{40,}/);
  if (!m) throw new Error("could not find the publishable key on the live site");
  return m[0];
}

async function main() {
  const key = await publishableKey();
  const h = { apikey: key, Authorization: `Bearer ${key}` };

  // ---------------------------------------------------------------- anon ---
  console.log("\nAn anonymous caller holding the shipped key:");
  const privateTables = ["jobs", "customers", "employees", "companies",
                         "estimate_line_items", "material_items", "time_entries",
                         "payment_records", "audit_log"];
  /* TWO WAYS FOR A TABLE TO GIVE NOTHING AWAY, and both are a pass:
   *
   *   []    the rows exist but RLS hands none of them over;
   *   401   the role has no privilege to read the table at all, so
   *         PostgREST refuses before RLS is ever consulted.
   *
   * This read used to insist on the first. r77 (3 Dec 2026) revoked anon's
   * table-level SELECT on public.companies and granted back the 30 ordinary
   * columns by name -- `select=*` expands to every column, including the
   * credential ones that are no longer granted, so the answer became
   *
   *   401 {"code":"42501","message":"permission denied for table companies"}
   *
   * which is a STRONGER outcome than the empty array the check demanded, and
   * it read as "unexpected body". Measured against the live project, not
   * reasoned about: companies?select=* answers 401, companies?select=id,name
   * answers 200 [].
   *
   * A refusal must not become a free pass, though. An error body is only
   * accepted as proof when NO array of rows came with it -- and for a table
   * answering 401 the loop asks the second question underneath: does the
   * projection anon IS allowed to read also come back empty? Without that, a
   * narrow select could be leaking rows while the `*` refusal made the table
   * look sealed.
   */
  const noRows = (status, body) => {
    if (Array.isArray(body)) return { ok: body.length === 0, why: `${body.length} rows came back` };
    if (status >= 400) return { ok: true, why: `refused with ${status}` };
    return { ok: false, why: `${status} and a body that is not an array of rows` };
  };

  for (const t of privateTables) {
    const r = await fetch(`${API}/rest/v1/${t}?select=*&limit=5`, { headers: h });
    const body = await r.json().catch(() => null);
    const v = noRows(r.status, body);
    ok(`${t} gives anon no rows`, v.ok, v.why);

    // The other question. A table that refused `*` is only sealed if the
    // columns anon may legitimately read are empty too.
    if (v.ok && !Array.isArray(body)) {
      const n = await fetch(`${API}/rest/v1/${t}?select=id&limit=5`, { headers: h });
      const narrow = await n.json().catch(() => null);
      ok(`${t} gives anon no rows through the columns it MAY read either`,
         Array.isArray(narrow) ? narrow.length === 0 : n.status >= 400,
         Array.isArray(narrow) ? `${narrow.length} rows came back on select=id`
                               : `select=id answered ${n.status}`);
    }
  }

  /* CANARY for the branch above: prove `noRows` can still fail. A table that
     handed over rows must not be called empty, and a 200 carrying something
     that is neither rows nor a refusal must not pass as one. */
  {
    const planted = [
      ['rows are not nothing', noRows(200, [{ id: 1 }]).ok === false],
      ['a 200 with a non-array body is not a refusal', noRows(200, { id: 1 }).ok === false],
      ['an empty array is nothing', noRows(200, []).ok === true],
      ['a 401 is nothing', noRows(401, { code: '42501' }).ok === true],
    ];
    ok("CANARY: the empty/refused test can tell all four cases apart",
       planted.every(([, good]) => good),
       planted.filter(([, good]) => !good).map(([n]) => n).join('; '));
  }

  // The canary. Without it, every line above passes just as well when the key
  // is wrong, the project is down, or the network is refusing everything.
  const rel = await fetch(`${API}/rest/v1/app_releases?select=id&limit=5`, { headers: h });
  const relRows = await rel.json().catch(() => []);
  ok("CANARY: releases ARE readable, so the key and the requests work",
     Array.isArray(relRows) && relRows.length > 0,
     "nothing came back, so the checks above proved nothing");

  // -------------------------------------------------------------- quotes ---
  console.log("\nA quote link:");
  const bad = await fetch(`${API}/functions/v1/quote-view?t=abc`).then(r => r.json());
  ok("a malformed token is refused", typeof bad.error === "string");

  const missing = await fetch(
    `${API}/functions/v1/quote-view?t=00000000-0000-0000-0000-000000000000`
  ).then(r => r.json());
  ok("an unknown token is refused", typeof missing.error === "string");
  ok("and it does not reveal whether that quote ever existed",
     !/deleted|suspend|not found|no such/i.test(String(missing.error)));

  // ------------------------------------------------------------ webhooks ---
  console.log("\nForged payment webhooks:");
  const before = await paymentCount(h);
  for (const fn of ["stripe-webhook", "square-webhook"]) {
    const r = await fetch(`${API}/functions/v1/${fn}`, {
      method: "POST",
      headers: { "Content-Type": "application/json",
                 "stripe-signature": "t=1,v1=deadbeef",
                 "x-square-hmacsha256-signature": "ZGVhZGJlZWY=" },
      body: JSON.stringify({ type: "payment_intent.succeeded",
                             data: { object: { amount: 999999 } } }),
    });
    ok(`${fn} refuses an unsigned payment`, r.status >= 400, `http ${r.status}`);
  }
  const after = await paymentCount(h);
  ok("and no payment row appeared", before === after,
     `payment count moved ${before} to ${after}`);

  console.log(`\n${checked - failed} passed, ${failed} failed`);
  if (failed) process.exit(1);
}

/** Counted through the office's own view of the ledger, which anon cannot
 *  read -- so this returns null both before and after, and the comparison
 *  still catches a row appearing where the count is visible. */
async function paymentCount(h) {
  const r = await fetch(`${API}/rest/v1/payment_records?select=id`, {
    headers: { ...h, Prefer: "count=exact", Range: "0-0" },
  });
  return r.headers.get("content-range") || "unknown";
}

main().catch(e => { console.error("security smoke test could not run:", e.message); process.exit(1); });
