-- ============================================================
-- FenceFlow -- security hardening from the 16 Dec 2026 review.
-- Applied to live FenceFlow on 16 Dec 2026 with Marco's yes (Supabase migration r116_security_hardening).
-- Safe to re-run. No data changes.
-- ============================================================

-- 1. Admin and account RPCs that anon can call today.
--    Each already refuses a signed-out caller inside its body, so this is
--    defence in depth. None of them is called by an RLS policy (checked
--    16 Dec: 0 policy references), so this does NOT repeat the r26/r29
--    mistake. is_platform_admin(), current_company_id(), has_permission()
--    and the other policy helpers are deliberately left alone.
revoke execute on function public.admin_claim_client_email(uuid, uuid, text, text, text) from anon, public;
revoke execute on function public.admin_client_email_log(integer, integer)               from anon, public;
revoke execute on function public.admin_client_email_thread(uuid, integer, integer)       from anon, public;
revoke execute on function public.admin_client_email_threads(integer, integer)            from anon, public;
revoke execute on function public.admin_email_recipients(uuid[])                          from anon, public;
revoke execute on function public.admin_finish_client_email(bigint, text, text, text, text, boolean) from anon, public;
revoke execute on function public.admin_remove_company(uuid)                              from anon, public;
revoke execute on function public.admin_removed_companies()                               from anon, public;
revoke execute on function public.admin_restore_company(uuid)                             from anon, public;
revoke execute on function public.purge_job(uuid)                                         from anon, public;
revoke execute on function public.my_leads_token()                                        from anon, public;
-- Signed-in callers keep access exactly as before.
grant execute on function public.admin_claim_client_email(uuid, uuid, text, text, text) to authenticated;
grant execute on function public.admin_client_email_log(integer, integer)               to authenticated;
grant execute on function public.admin_client_email_thread(uuid, integer, integer)       to authenticated;
grant execute on function public.admin_client_email_threads(integer, integer)            to authenticated;
grant execute on function public.admin_email_recipients(uuid[])                          to authenticated;
grant execute on function public.admin_finish_client_email(bigint, text, text, text, text, boolean) to authenticated;
grant execute on function public.admin_remove_company(uuid)                              to authenticated;
grant execute on function public.admin_removed_companies()                               to authenticated;
grant execute on function public.admin_restore_company(uuid)                             to authenticated;
grant execute on function public.purge_job(uuid)                                         to authenticated;
grant execute on function public.my_leads_token()                                        to authenticated;

-- 2. Pin search_path on the 15 functions the advisor flags.
--    All 15 are SECURITY INVOKER, so this is hygiene, not an open hole.
alter function public.cancellation_retained_raw(numeric, boolean, numeric, boolean) set search_path = public, pg_temp;
alter function public.cooling_off_deadline(timestamptz, text)   set search_path = public, pg_temp;
alter function public.first_contact_is_first()                  set search_path = public, pg_temp;
alter function public.is_cooling_off_business_day(date)         set search_path = public, pg_temp;
alter function public.job_contract_columns()                    set search_path = public, pg_temp;
alter function public.job_money_columns()                       set search_path = public, pg_temp;
alter function public.job_received_money_columns()              set search_path = public, pg_temp;
alter function public.jobs_set_completed_at()                   set search_path = public, pg_temp;
alter function public.jobs_set_completed_at_insert()            set search_path = public, pg_temp;
alter function public.locate_state(public.jobs)                 set search_path = public, pg_temp;
alter function public.looks_like_email(text)                    set search_path = public, pg_temp;
alter function public.reapp_is_empty(text)                      set search_path = public, pg_temp;
alter function public.reapp_run_snapshot(public.fence_runs)     set search_path = public, pg_temp;
alter function public.stamp_materials_dates()                   set search_path = public, pg_temp;
alter function public.touch_updated_at()                        set search_path = public, pg_temp;

-- PROOF
select 'anon can no longer call admin_remove_company' as check,
       case when has_function_privilege('anon','public.admin_remove_company(uuid)','execute') then 'FAIL' else 'PASS' end
union all
select 'signed-in can still call it (it refuses non-admins itself)',
       case when has_function_privilege('authenticated','public.admin_remove_company(uuid)','execute') then 'PASS' else 'FAIL' end
union all
select 'anon still has is_platform_admin (policies need it, see r29)',
       case when has_function_privilege('anon','public.is_platform_admin()','execute') then 'PASS' else 'FAIL' end;
