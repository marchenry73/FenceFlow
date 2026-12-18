-- Undoes supabase_r114_todays_job_still_alerts.sql, and nothing else.
-- attention_sweep_candidates() exactly as it was live on 2026-12-15, before r114.
-- Only for that: a later change to this function would be lost.
-- Tested that day on a throwaway copy. Grants are kept.

CREATE OR REPLACE FUNCTION public.attention_sweep_candidates()
 RETURNS TABLE(company_id uuid, job_sync_id uuid, detector text, severity text, message text, fp text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with eligible_companies as (
    select s.company_id
      from public.attention_sweep_settings s
     where s.enabled = true
       and public.company_allowed(s.company_id) is true
  )

  -- dispute_open -- a chargeback: the money is already gone.
  select j.company_id, j.sync_id, 'dispute_open', 'critical',
         'Chargeback on ' || coalesce(j.customer_name, 'a job')
           || case when j.dispute_amount is not null then ' (' || to_char(j.dispute_amount, 'FM999,999,990.00') || ')' else '' end,
         j.updated_at::text
    from public.jobs j
    join eligible_companies ec on ec.company_id = j.company_id
   where j.deleted_at is null and j.is_test_fixture = false
     and j.dispute_opened_at is not null and j.dispute_closed_at is null

  union all
  -- no_deposit -- approved, deposit agreed, nothing collected.
  select j.company_id, j.sync_id, 'no_deposit', 'critical',
         'Approved with no deposit collected: ' || coalesce(j.customer_name, 'a job'),
         j.updated_at::text
    from public.jobs j
    join eligible_companies ec on ec.company_id = j.company_id
   where j.deleted_at is null and j.is_test_fixture = false
     and j.quote_approved_at is not null
     and j.cancelled_at is null
     and coalesce(j.deposit_amount, 0) > 0.005
     and greatest(coalesce(j.amount_paid, 0) - coalesce(j.refunded_amount, 0), 0) < 0.005

  union all
  -- paid_then_declined -- money came in, job still reads declined.
  select j.company_id, j.sync_id, 'paid_then_declined', 'critical',
         'Money collected on a declined job: ' || coalesce(j.customer_name, 'a job'),
         j.updated_at::text
    from public.jobs j
    join eligible_companies ec on ec.company_id = j.company_id
   where j.deleted_at is null and j.is_test_fixture = false
     and j.status = 'DECLINED'
     and (j.cancelled_at is null or j.cancellation_retained is null)
     and greatest(coalesce(j.amount_paid, 0) - coalesce(j.refunded_amount, 0), 0) > 0.005

  union all
  -- payment_failed -- a real charge attempt was declined or cancelled.
  -- Bounded to the last 30 days (the office page bounds this to its own
  -- "recent" load window; the sweep runs far more often than someone opens
  -- the tab, so a wider bound here costs nothing -- dedup on (job_payments
  -- row's status, created_at) is what actually stops repeat notifications,
  -- not the window).
  select j.company_id, j.sync_id, 'payment_failed', 'critical',
         'Payment attempt ' || jp.status || ' (' || to_char(jp.amount_cents / 100.0, 'FM999,999,990.00') || '): '
           || coalesce(j.customer_name, 'a job'),
         jp.status || '|' || jp.id::text
    from public.job_payments jp
    join public.jobs j on j.sync_id = jp.job_sync_id and j.company_id = jp.company_id
    join eligible_companies ec on ec.company_id = j.company_id
   where j.deleted_at is null and j.is_test_fixture = false
     and jp.status in ('failed', 'canceled')
     and jp.created_at >= now() - interval '30 days'
     and (j.cancelled_at is null or jp.created_at >= j.cancelled_at)

  union all
  -- paid_then_cancelled -- the customer paid more than is being kept.
  select j.company_id, j.sync_id, 'paid_then_cancelled', 'critical',
         'Refund due on a cancelled job ('
           || to_char(greatest(coalesce(j.amount_paid, 0) - coalesce(j.refunded_amount, 0), 0)
                      - greatest(j.cancellation_retained, 0), 'FM999,999,990.00') || '): '
           || coalesce(j.customer_name, 'a job'),
         j.cancelled_at::text
    from public.jobs j
    join eligible_companies ec on ec.company_id = j.company_id
   where j.deleted_at is null and j.is_test_fixture = false
     and j.cancelled_at is not null
     and j.cancellation_retained is not null
     and greatest(coalesce(j.amount_paid, 0) - coalesce(j.refunded_amount, 0), 0)
         - greatest(j.cancellation_retained, 0) > 0.005

  union all
  -- materials_missing -- scheduled within 7 days, materials not ready.
  select j.company_id, j.sync_id, 'materials_missing', 'critical',
         'Scheduled ' || to_char(j.scheduled_date, 'YYYY-MM-DD') || ' with materials not ready: '
           || coalesce(j.customer_name, 'a job'),
         coalesce(j.materials_status, 'NOT_ORDERED') || '|' || j.scheduled_date::text
    from public.jobs j
    join eligible_companies ec on ec.company_id = j.company_id
   where j.deleted_at is null and j.is_test_fixture = false
     and j.scheduled_date is not null
     and j.scheduled_date >= now() and j.scheduled_date < now() + interval '7 days'
     and coalesce(j.materials_status, 'NOT_ORDERED') not in ('RECEIVED', 'NOT_NEEDED')
     and j.cancelled_at is null

  union all
  -- unassigned_scheduled -- a date on the calendar, nobody assigned.
  select j.company_id, j.sync_id, 'unassigned_scheduled', 'critical',
         'Scheduled ' || to_char(j.scheduled_date, 'YYYY-MM-DD') || ' with nobody assigned: '
           || coalesce(j.customer_name, 'a job'),
         j.scheduled_date::text
    from public.jobs j
    join eligible_companies ec on ec.company_id = j.company_id
   where j.deleted_at is null and j.is_test_fixture = false
     and j.scheduled_date is not null and j.scheduled_date >= now()
     and j.cancelled_at is null
     and coalesce(j.assigned_employee_sync_id, '') = ''
     and not exists (select 1 from public.job_assignments a
                      where a.company_id = j.company_id and a.job_sync_id = j.sync_id
                        and a.ended_at is null and a.kind = 'CREW')
     and j.status is distinct from 'DECLINED'

  union all
  -- hoa_missing -- scheduled, HOA not NOT_REQUIRED/APPROVED.
  select j.company_id, j.sync_id, 'hoa_missing', 'critical',
         'HOA ' || lower(replace(j.hoa_approval_status, '_', ' ')) || ' for a job scheduled '
           || to_char(j.scheduled_date, 'YYYY-MM-DD') || ': ' || coalesce(j.customer_name, 'a job'),
         coalesce(j.hoa_approval_status, '') || '|' || j.scheduled_date::text
    from public.jobs j
    join eligible_companies ec on ec.company_id = j.company_id
   where j.deleted_at is null and j.is_test_fixture = false
     and j.scheduled_date is not null
     and j.status not in ('COMPLETED', 'DECLINED')
     and j.hoa_approval_status is not null
     and j.cancelled_at is null
     and j.hoa_approval_status not in ('NOT_REQUIRED', 'APPROVED')

  union all
  -- permit_missing -- same shape, for a permit.
  select j.company_id, j.sync_id, 'permit_missing', 'critical',
         'Permit ' || lower(replace(j.permit_status, '_', ' ')) || ' for a job scheduled '
           || to_char(j.scheduled_date, 'YYYY-MM-DD') || ': ' || coalesce(j.customer_name, 'a job'),
         coalesce(j.permit_status, '') || '|' || j.scheduled_date::text
    from public.jobs j
    join eligible_companies ec on ec.company_id = j.company_id
   where j.deleted_at is null and j.is_test_fixture = false
     and j.scheduled_date is not null
     and j.status not in ('COMPLETED', 'DECLINED')
     and j.permit_status is not null
     and j.cancelled_at is null
     and j.permit_status not in ('NOT_REQUIRED', 'APPROVED')

  union all
  -- locate_never_requested -- 811 never called, scheduled within 7 days.
  select j.company_id, j.sync_id, 'locate_never_requested', 'critical',
         '811 never called for a job scheduled ' || to_char(j.scheduled_date, 'YYYY-MM-DD') || ': '
           || coalesce(j.customer_name, 'a job'),
         j.scheduled_date::text
    from public.jobs j
    join eligible_companies ec on ec.company_id = j.company_id
   where j.deleted_at is null and j.is_test_fixture = false
     and j.scheduled_date is not null
     and j.scheduled_date >= now() and j.scheduled_date < now() + interval '7 days'
     and j.locate_called_at is null
     and j.cancelled_at is null
     and coalesce(trim(j.locate_ticket_no), '') = ''
     and j.status is distinct from 'DECLINED'
$function$;
