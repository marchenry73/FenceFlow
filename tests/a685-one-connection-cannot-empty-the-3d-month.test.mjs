// a685 -- ONE CONNECTION CANNOT USE UP EVERYBODY'S 3D MONTH.
//
//   node --test tests/a685-one-connection-cannot-empty-the-3d-month.test.mjs
//
// WHY THIS EXISTS. Security review, 16 Dec 2026: map3d_start() is open to the
// public key and had only one shared monthly stop, so a loop from one machine
// could pause 3D for every company until the 1st.
// supabase_r117_map3d_start_per_connection.sql adds a per-connection limit.
//
// WHAT IT CHECKS.
//   1. The monthly stop is unchanged and still checked first.
//   2. A per-connection limit exists, keyed by the same hashed network address
//      the sign-in failure log uses, and no raw address is stored.
//   3. An unknown address never causes a refusal (no new outage).
//   4. The pages still need an explicit yes, and say "busy" apart from "cap".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(resolve(ROOT, p), "utf8").split("\r\n").join("\n");
const sql = read("supabase_r117_map3d_start_per_connection.sql");
const fn = sql.slice(sql.indexOf("create or replace function public.map3d_start()"), sql.indexOf("$$;"));

test("the monthly stop is unchanged and comes first", () => {
  assert.match(fn, /MAP3D_MONTHLY_CAP\s+constant int := 800;/);
  assert.match(fn, /America\/Los_Angeles/);
  assert.match(fn, /pg_advisory_xact_lock\(hashtext\('map3d_start'\)\)/);
  const cap = fn.indexOf("if used >= MAP3D_MONTHLY_CAP then");
  const src = fn.indexOf("src := public.auth_events_request_source();");
  assert.ok(cap > 0 && src > cap, "month checked before the connection");
});

test("one connection has a daily limit, by hashed address only", () => {
  const n = Number(fn.match(/MAP3D_PER_SOURCE_DAILY constant int := (\d+);/)[1]);
  assert.ok(n >= 20 && n <= 100, `per-connection limit ${n} is sane for a busy office`);
  assert.match(fn, /where source_key = src\s+and at > now\(\) - interval '24 hours';/);
  assert.match(fn, /if mine >= MAP3D_PER_SOURCE_DAILY then\s+return jsonb_build_object\('allowed', false, 'reason', 'busy'/);
  assert.match(fn, /insert into map3d_starts \(source_key\) values \(src\);/);
  assert.ok(!/request\.headers|x-forwarded-for|cf-connecting-ip/.test(fn), "no raw address handled here");
});

test("an unknown address never refuses a start", () => {
  assert.match(fn, /exception when others then\s+src := null;/);
  assert.match(fn, /if src is not null then/);
});

test("the table stays closed and the pages can still ask", () => {
  assert.match(sql, /grant execute on function public\.map3d_start\(\) to anon, authenticated;/);
  assert.ok(!/grant [^;]*on (table )?public\.map3d_starts/i.test(sql), "no grant on the table");
});

test("the pages tell busy apart from the monthly stop", () => {
  for (const p of ["website/fence3d.html", "website/jobs3d.html"]) {
    const page = read(p);
    assert.match(page, /d && d\.allowed === true \? \{ allowed: true \} : \{ allowed: false, why: d && d\.reason === 'busy' \? 'busy' : 'cap' \}/, p);
    assert.match(page, /why === 'busy'\s+\? '<h1>3D view resting on this connection<\/h1>'/, p);
  }
});
