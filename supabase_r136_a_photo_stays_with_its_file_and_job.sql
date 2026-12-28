-- ============================================================
-- FenceFlow -- R136: a photo row keeps its file and its job
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Written 28 December 2026, from reading the SQL files, the
-- phone's photo sync and the office's photo writes; the live database was
-- not seen. Try it on the copy first.
--
-- THE HOLE
--   job_photos_update (r51) is company-only, with no column guard. Any login
--   of the company, crew included, can with one REST PATCH point a photo row
--   at another job (job_sync_id) or at another file (storage_path), or blank
--   the path, so the before/after pictures a dispute rests on can be moved or
--   made to vanish from every phone.
--
-- AND A HONEST WAY TO LOSE ONE (read in the phone's code, not seen happen):
--   the phone sends storage_path "" for a photo whose file it never had
--   (JobPhoto.toCloud: storagePath ?: ""). A second phone that pulled the row
--   before the file was up, and then removes the photo, sends the removal
--   with "" and blanks the cloud's path; putting it back in the office then
--   gives a row with no file, on every device but the one that took it.
--
-- THE RULE
--   For every caller but the backend (no request claims, or the service
--   role), on UPDATE:
--     * job_sync_id and sync_id stay as stored: a photo never changes job;
--     * storage_path is write-once: blank -> a path is allowed (the upload
--       arriving), and once a path is stored it stays, whatever is sent.
--   Held, not refused: a phone pushes the whole row, and refusing would throw
--   away the caption or the removal it was sending.
--   Nothing honest moves these: the phone sets a path only from blank
--   (JobFileUploader), the office inserts its rows with ignoreDuplicates and
--   its Remove / Put back writes deleted_at and deleted_by only.
--
-- NOT CLOSED, written down: any login can still soft-delete a photo (it can
--   be put back in the office; who may remove photos is a phone-screen
--   question first), and change its kind or caption.
--
-- TO UNDO:
--   drop trigger if exists job_photos_keep_file_and_job on public.job_photos;
--   drop function if exists public.hold_photo_file_and_job();
-- ============================================================

begin;

create or replace function public.hold_photo_file_and_job()
returns trigger language plpgsql security definer set search_path to 'public' as $fn$
declare
    claims text := nullif(current_setting('request.jwt.claims', true), '');
begin
    if claims is null or public.is_service_role() then
        return new;
    end if;
    new.job_sync_id := old.job_sync_id;
    new.sync_id     := old.sync_id;
    if coalesce(old.storage_path, '') <> '' then
        new.storage_path := old.storage_path;
    end if;
    return new;
end;
$fn$;

comment on function public.hold_photo_file_and_job() is
  'R136: for any caller but the backend, a job_photos row keeps its job and sync id, and its storage_path once set (write-once), so a photo cannot be moved to another job or file, or blanked by a phone that never had the file.';

drop trigger if exists job_photos_keep_file_and_job on public.job_photos;
create trigger job_photos_keep_file_and_job
    before update on public.job_photos
    for each row execute function public.hold_photo_file_and_job();

commit;

notify pgrst, 'reload schema';

select 'a photo keeps its file and its job' as done;
