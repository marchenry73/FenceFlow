-- ============================================================
-- FenceFlow -- crew open the photos and signatures of their own jobs only
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Written 2026-12-15 on the night branch. It has not been run
-- against any database, not even a throwaway one: see "NOT PROVEN" below.
-- Needs supabase_storage_patch.sql and supabase_crew_job_scope.sql, both live.
--
-- THE FAULT. supabase_crew_job_scope.sql hides a job from crew who are not on
-- it, but left the file bucket alone on purpose ("Not done here"). So any
-- login in the company can still list and open every customer's signature,
-- survey and photos, for jobs the app and the database otherwise keep from it.
--
-- WHY ONLY READING IS NARROWED. That file held this back because "a refused
-- upload there is a photo that never leaves the handset". Uploading is
-- therefore not touched: no insert or update policy is made here.
--
-- WHY ONE'S OWN FILES STAY OPEN. Storage reads a row back while it writes it,
-- so an upload nobody could read would be refused. Two real cases need it:
--   * a photo taken on a job the person has since been taken off, and
--   * a photo with a crew enquiry, filed under the enquiry's id, which is no
--     job at all (EnquiryCaptureSender.kt).
--
-- WHO IS NOT AFFECTED: anybody who sees every job (sees_all_jobs: the office,
-- and a foreman), the server's own functions, and every other bucket.
--
-- ON A PHONE: files already downloaded stay. A download that is refused shows
-- as "not here yet", like one with no signal (FileSync.ensureLocal).
--
-- LEFT OPEN, on purpose: the rows of job_photos (a caption and a path, no
-- picture). Narrowing them would make a phone's unsent photo row for a job it
-- has lost fail on every sync, and that row does not say who made it.
--
-- NOT PROVEN: scripts/test-job-files-sql.mjs tries every case in an in-memory
-- Postgres, but the package it needs was not available when this was written.
-- Run it first. tests/a667 checks the text only.
--
-- ROLLBACK: drop policy job_files_only_visible_jobs_read on storage.objects;
-- ============================================================

begin;

-- RESTRICTIVE: it only takes away. The company check in job_files_read stands.
-- Compared as text, so a path whose second part is no id matches no job
-- instead of raising an error. Both owner columns, because Storage is moving
-- from the first to the second.
drop policy if exists job_files_only_visible_jobs_read on storage.objects;
create policy job_files_only_visible_jobs_read on storage.objects
    as restrictive for select to authenticated
    using (
        bucket_id <> 'job-files'
        or (select public.sees_all_jobs())
        or owner = (select auth.uid())
        or owner_id = (select auth.uid())::text
        or lower(split_part(name, '/', 2)) in (select s::text from public.my_visible_job_sync_ids() s)
    );

do $check$
begin
    if not exists (select 1 from pg_policies
                    where schemaname = 'storage' and tablename = 'objects'
                      and policyname = 'job_files_only_visible_jobs_read'
                      and permissive = 'RESTRICTIVE' and cmd = 'SELECT') then
        raise exception 'r111: the reading rule is not in place; nothing committed';
    end if;
    -- Without the company rule there would be nothing to narrow.
    if not exists (select 1 from pg_policies
                    where schemaname = 'storage' and tablename = 'objects'
                      and policyname = 'job_files_read' and permissive = 'PERMISSIVE') then
        raise exception 'r111: job_files_read is missing; nothing committed';
    end if;
end $check$;

commit;

select 'crew open only the files of jobs they are on' as check, true as ok;
