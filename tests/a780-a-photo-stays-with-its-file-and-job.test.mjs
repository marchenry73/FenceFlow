// a780: a photo row keeps its file and its job (r136).
//
// job_photos_update (r51) had no column guard: any login could move a photo to
// another job or file, or blank its path. And the phone sends storage_path ""
// for a photo whose file it never had, so a second phone removing that photo
// blanked the cloud's path. r136 holds job_sync_id and sync_id, and makes the
// path write-once, for every caller but the backend. Postgres was not run here
// (PGlite is not on this PC): the rule is a JS twin checked against the SQL,
// and the clients are read to show no honest write moves these.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const SQL = read("supabase_r136_a_photo_stays_with_its_file_and_job.sql");
const fn = SQL.slice(SQL.indexOf("create or replace function public.hold_photo_file_and_job"), SQL.indexOf("comment on function"));

// The SQL's rule as a JS twin: what is written for a caller with claims.
function written(oldRow, sent, { backend = false } = {}) {
  if (backend) return sent;
  const out = { ...sent, job_sync_id: oldRow.job_sync_id, sync_id: oldRow.sync_id };
  if ((oldRow.storage_path ?? "") !== "") out.storage_path = oldRow.storage_path;
  return out;
}

const stored = { sync_id: "p1", job_sync_id: "job-A", storage_path: "co/job-A/photo/p1.jpg", deleted_at: null, caption: "" };

test("a photo cannot be moved to another job or file, or blanked", () => {
  assert.equal(written(stored, { ...stored, job_sync_id: "job-B" }).job_sync_id, "job-A");
  assert.equal(written(stored, { ...stored, storage_path: "co/job-B/photo/x.jpg" }).storage_path, stored.storage_path);
  assert.equal(written(stored, { ...stored, storage_path: "" }).storage_path, stored.storage_path);
});

test("a second phone that never had the file removes it: the removal lands, the path stays", () => {
  const out = written(stored, { ...stored, storage_path: "", deleted_at: "2026-12-28T08:00:00Z" });
  assert.equal(out.deleted_at, "2026-12-28T08:00:00Z");
  assert.equal(out.storage_path, stored.storage_path);
});

test("the upload arriving (blank -> a path) still lands; the backend is not held", () => {
  assert.equal(written({ ...stored, storage_path: "" }, { ...stored }).storage_path, stored.storage_path);
  assert.equal(written(stored, { ...stored, job_sync_id: "job-B" }, { backend: true }).job_sync_id, "job-B");
});

test("the SQL is that rule: NOT APPLIED, before update, backend exempt by its claims, write-once path", () => {
  assert.match(SQL, /NOT APPLIED/);
  assert.match(SQL, /drop trigger if exists job_photos_keep_file_and_job on public\.job_photos;\s+create trigger job_photos_keep_file_and_job\s+before update on public\.job_photos\s+for each row execute function public\.hold_photo_file_and_job\(\)/);
  assert.match(fn, /security definer/);
  assert.match(fn, /if claims is null or public\.is_service_role\(\) then\s+return new;/);
  assert.match(fn, /new\.job_sync_id := old\.job_sync_id;/);
  assert.match(fn, /new\.sync_id\s+:= old\.sync_id;/);
  assert.match(fn, /if coalesce\(old\.storage_path, ''\) <> '' then\s+new\.storage_path := old\.storage_path;\s+end if;/);
  assert.match(SQL, /TO UNDO:[\s\S]*drop function if exists public\.hold_photo_file_and_job\(\)/);
});

test("the phone sends a blank path for a file it never had, and uploads only from blank", () => {
  const sync = read("app/src/main/java/com/fenceestimator/app/cloud/EntitySync.kt");
  assert.match(sync, /storagePath = storagePath \?: "",/);
  const up = read("app/src/main/java/com/fenceestimator/app/cloud/JobFileUploader.kt");
  assert.match(up, /if \(photo\.storagePath == null && photo\.filePath\.isNotBlank\(\)\)/);
});

test("the office's photo writes are an insert that never overwrites, and Remove / Put back stamps only", () => {
  const files = read("website/js/lib/job-files.mjs");
  assert.match(files, /from\('job_photos'\)\s+\.upsert\(row, \{ onConflict: 'company_id,sync_id', ignoreDuplicates: true \}\)/);
  const page = read("website/dashboard.html");
  assert.match(page, /const stamp = removed \? \{ deleted_at: new Date\(\)\.toISOString\(\), deleted_by: 'office dashboard' \}\s+: \{ deleted_at: null, deleted_by: '' \};/);
  assert.equal((page.match(/from\('job_photos'\)\.update\(/g) || []).length, 1);
});
