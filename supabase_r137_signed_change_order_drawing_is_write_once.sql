-- ============================================================
-- FenceFlow -- R137: a signed change order's drawing cannot be replaced
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Written 28 December 2026, from reading the SQL files and the
-- phone's uploader; the live database was not seen.
--
-- DO NOT RUN THIS UNTIL EVERY COMPANY'S PHONES HAVE THE APP BUILD WITH
-- "change-order" IN FileSync.WRITE_ONCE_KINDS (written 28 Dec, on branch
-- night-shift-2026-12-28; NOT in 1.1656 or 1.1573). Older builds upload
-- change-order drawings with upsert, and an upsert into a write-once folder is
-- refused even for a brand-new file (the 17 Sep 2026 fault in
-- supabase_sec_sync_fix_signature_upsert.sql): every change order signed on
-- such a phone would then never upload.
--
-- THE HOLE
--   job_files_signatures_are_write_once (supabase_sec_signature_objects.sql,
--   re-made by supabase_sec_sync_fix_signature_upsert.sql) keeps the
--   signature/ and final-sign-off/ folders of job-files from being
--   overwritten by any signed-in caller. The change-order/ folder, where the
--   customer's signature for extra work is kept, was left out: any login of
--   the company can overwrite that drawing in storage, and the row still
--   points at it.
--
-- THE RULE
--   The same policy, word for word, with 'change-order' added to the
--   folders it holds. Nothing honest overwrites one: every capture gets a new
--   file name (SignaturePad), the customer's quote page writes its own new
--   file through the service role (quote-view), which this policy does not
--   reach.
--
-- TO UNDO (puts back the policy as supabase_sec_sync_fix_signature_upsert.sql
-- left it): run that file again.
-- ============================================================

drop policy if exists job_files_signatures_are_write_once on storage.objects;
create policy job_files_signatures_are_write_once on storage.objects
    as restrictive for update to authenticated
    using (
        bucket_id <> 'job-files'
        or coalesce((storage.foldername(name))[3], '') not in ('signature', 'final-sign-off', 'change-order')
        or (owner = auth.uid()
            and coalesce(nullif(metadata ->> 'size', '')::bigint, 0) = 0)
    )
    with check (
        bucket_id <> 'job-files'
        or coalesce((storage.foldername(name))[3], '') not in ('signature', 'final-sign-off', 'change-order')
        or owner = auth.uid()
    );

select 'a signed change order''s drawing is write-once' as done;
