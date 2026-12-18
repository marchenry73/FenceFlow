// supabase_r111 (crew open only their own jobs' files) and supabase_r112 (a ceiling on crash reports, one
// job per quote link) are APPLIED (2026-12-15). This reads their text for the promises a later edit breaks most
// easily, and feeds the same checks bad copies. The behaviour itself is in scripts/test-job-files-sql.mjs,
// which needs an in-memory Postgres.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const code = sql => sql.replace(/--.*$/gm, "");
const r111 = code(read("supabase_r111_crew_open_only_their_jobs_files.sql"));
const r112 = code(read("supabase_r112_crash_report_cap_and_one_job_per_quote_link.sql"));

function filesProblems(sql) {
  const out = [], policies = [...sql.matchAll(/create policy[\s\S]*?;/g)].map(m => m[0]);
  if (policies.length !== 1) out.push("not exactly one policy");
  const p = policies[0] || "";
  if (!/as restrictive/.test(p)) out.push("widens instead of narrowing");
  if (!/for select/.test(p)) out.push("touches uploads");
  if (!/bucket_id <> 'job-files'/.test(p)) out.push("touches other buckets");
  if (!/owner = \(select auth\.uid\(\)\)/.test(p) || !/owner_id = \(select auth\.uid\(\)\)::text/.test(p)) out.push("a lost job's photo could not be uploaded");
  if (!/sees_all_jobs\(\)/.test(p)) out.push("shuts the office out");
  if (!/split_part\(name, '\/', 2\)\) in \(select s::text from public\.my_visible_job_sync_ids\(\) s\)/.test(p)) out.push("not tied to the job");
  if (/::uuid/.test(p)) out.push("a path that is no id raises an error");
  return out;
}

test("r111 narrows reading, and only reading, to the jobs a person is on", () => {
  assert.deepEqual(filesProblems(r111), []);
});

test("r111: each bad edit is caught", () => {
  for (const [from, to, want] of [
    ["as restrictive ", "", "widens instead of narrowing"],
    ["for select", "for all", "touches uploads"],
    ["bucket_id <> 'job-files'\n        or ", "", "touches other buckets"],
    ["or owner = (select auth.uid())\n", "", "a lost job's photo could not be uploaded"],
    ["or (select public.sees_all_jobs())", "", "shuts the office out"],
    ["split_part(name, '/', 2)", "split_part(name, '/', 1)", "not tied to the job"],
  ]) {
    const bad = r111.replace(from, to);
    assert.notEqual(bad, r111, `nothing to change for: ${want}`);
    assert.ok(filesProblems(bad).includes(want), want);
  }
});

test("the path still has the job in the second place, on the phone and in the office", () => {
  assert.match(read("app/src/main/java/com/fenceestimator/app/cloud/FileSync.kt"), /"\$companyId\/\$jobSyncId\/\$kind\/\$\{file\.name\}"/);
  assert.match(read("website/dashboard.html"), /root=profile\.company_id\+'\/'\+sid/);
});

function capProblems(sql) {
  const body = sql.match(/function public\.cap_app_errors\(\)[\s\S]*?\$\$([\s\S]*?)\$\$/)?.[1] || "";
  const out = [];
  if (/raise exception/.test(body)) out.push("refuses, so a phone would resend its queue for ever");
  if (!/>= 60 then\s+return null;/.test(body)) out.push("no ceiling");
  if (!/new\.at := now\(\);/.test(body) || !/new\.reported_by := auth\.uid\(\);/.test(body)) out.push("the sender can get round the count");
  if (!/auth\.uid\(\) is null then\s+return new;/.test(body)) out.push("caps the server");
  if (!/revoke all on function public\.cap_app_errors\(\) from public, anon, authenticated;/.test(sql)) out.push("callable by anybody");
  return out;
}

test("r112 drops crash reports over the ceiling and never refuses them", () => {
  assert.deepEqual(capProblems(r112), []);
  for (const [from, to] of [["return null;", "raise exception 'too many';"], ["new.at := now();", ""],
    ["new.reported_by := auth.uid();", ""], [/revoke all on function[^;]*;/, ""]]) {
    const bad = r112.replace(from, to);
    assert.notEqual(bad, r112);
    assert.notDeepEqual(capProblems(bad), [], String(from));
  }
});

test("r112 looks for shared quote links before it forbids them, all or nothing", () => {
  const at = s => { const i = r112.indexOf(s); assert.ok(i >= 0, s); return i; };
  assert.ok(at("begin;") < at("having count(*) > 1"));
  assert.ok(at("having count(*) > 1") < at("create unique index if not exists jobs_quote_token_one_job"));
  assert.ok(at("create unique index if not exists jobs_quote_token_one_job") < at("\ncommit;"));
});

test("both files say when they were applied", () => {
  for (const f of ["supabase_r111_crew_open_only_their_jobs_files.sql", "supabase_r112_crash_report_cap_and_one_job_per_quote_link.sql"])
    assert.match(read(f), /^-- APPLIED live 2026-12-15\./m);
});
