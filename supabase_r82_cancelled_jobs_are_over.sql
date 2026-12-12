-- r82: the server's alerts and money reports know a job is cancelled.
--
-- Run in: Supabase -> SQL Editor -> New query -> Run  (safe to re-run)
--
-- NOT APPLIED. Nothing depends on it: the office page works the same before
-- and after, because it already corrects the rows it shows.
--
-- WHAT WAS WRONG
--   Cancelling a job sets jobs.cancelled_at and leaves its status alone (r45).
--   Two server functions only looked at the status:
--     * attention_sweep_candidates() went on pushing "no deposit", "permit",
--       "HOA", "811", "materials" and "nobody assigned" to phones for a job
--       that is over.
--     * ar_aging() billed a cancelled job at its full contract. business_report()
--       adds up ar_aging(), so its aging tiles were wrong too and are put right
--       by the same edit. Its own body does not change.
--
-- THE RULES, the same as website/dashboard.html
--   * Alerts about selling, scheduling or building a cancelled job stop.
--   * A chargeback still alerts. A failed payment alerts only if the attempt
--     was made after the cancellation.
--   * New: paid_then_cancelled, when the customer has paid more than is kept.
--     It replaces paid_then_declined when the kept amount is known.
--   * A cancelled job owes only what is kept (cancellation_retained). If no
--     kept amount was recorded it owes nothing.
--
-- KIND: FUNCTION-REPLACING. Each live body is read back and edited in place, so
-- later changes survive (the plan gate, the crew check in
-- supabase_crew_job_scope.sql). If any line is not where it is expected, the
-- block raises and that function is left as it was. No row is written, and no
-- signature, column or grant changes.
--
-- Re-running supabase_p4_attention_candidates_fn.sql or
-- supabase_r7_reports_accepted_price.sql puts the old bodies back. Run this
-- file again after either of them.
--
-- NOT CHANGED: job_costing() still reports a cancelled job at its full price.
-- Whether Reports should count it is the owner's decision.

-- ---------------------------------------------------------------------------
-- PART 1  attention_sweep_candidates()
-- ---------------------------------------------------------------------------
do $sweep$
declare
    d text;
    n int;
    i int;
    live text := E'\n     and j.cancelled_at is null';
    -- One line from each detector that appears nowhere else in the function.
    anchors text[] := array[
        'and j.quote_approved_at is not null',
        'and coalesce(j.materials_status, ''NOT_ORDERED'') not in (''RECEIVED'', ''NOT_NEEDED'')',
        'and j.scheduled_date is not null and j.scheduled_date >= now()',
        'and j.hoa_approval_status is not null',
        'and j.permit_status is not null',
        'and j.locate_called_at is null',
        'and j.status = ''DECLINED''',
        'and jp.created_at >= now() - interval ''30 days'''
    ];
    added text[];
begin
    d := pg_get_functiondef('public.attention_sweep_candidates()'::regprocedure);
    if position('cancelled_at' in d) > 0 then
        raise notice 'attention_sweep_candidates already reads cancelled_at; left alone';
        return;
    end if;

    added := array[
        live, live, live, live, live, live,
        E'\n     and (j.cancelled_at is null or j.cancellation_retained is null)',
        $add$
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
         - greatest(j.cancellation_retained, 0) > 0.005$add$
    ];

    for i in 1 .. array_length(anchors, 1) loop
        n := (length(d) - length(replace(d, anchors[i], ''))) / length(anchors[i]);
        if n <> 1 then
            raise exception 'attention_sweep_candidates: "%" appears % times, not once. Not touched.', anchors[i], n;
        end if;
        d := replace(d, anchors[i], anchors[i] || added[i]);
    end loop;
    execute d;
end $sweep$;

-- ---------------------------------------------------------------------------
-- PART 2  ar_aging()
--
-- The contract figure is written out twice in the live body (once as
-- contract_total, once inside owed), so both copies have to change.
-- ---------------------------------------------------------------------------
do $aging$
declare
    d text;
    n int;
    billed text := 'coalesce(j.ff_anchored_total, j.contract_total, coalesce(m.total,0) + coalesce(x.total,0))';
    kept   text := 'case when j.cancelled_at is not null then greatest(coalesce(j.cancellation_retained, 0), 0) else ';
begin
    d := pg_get_functiondef('public.ar_aging()'::regprocedure);
    if position('cancelled_at' in d) > 0 then
        raise notice 'ar_aging already reads cancelled_at; left alone';
        return;
    end if;
    n := (length(d) - length(replace(d, billed, ''))) / length(billed);
    if n <> 2 then
        raise exception 'ar_aging: the contract figure appears % times, not twice. Not touched.', n;
    end if;
    d := replace(d, billed, '(' || kept || billed || ' end)');
    execute d;
end $aging$;

-- ---------------------------------------------------------------------------
-- PART 3  prove what landed. Every row must read true.
-- ---------------------------------------------------------------------------
select 'the sweep reads cancelled_at' as check,
       position('cancelled_at' in pg_get_functiondef('public.attention_sweep_candidates()'::regprocedure)) > 0 as ok
union all
select 'the sweep can report a refund that is due',
       position('paid_then_cancelled' in pg_get_functiondef('public.attention_sweep_candidates()'::regprocedure)) > 0
union all
select 'ar_aging bills a cancelled job at what is kept',
       position('cancellation_retained' in pg_get_functiondef('public.ar_aging()'::regprocedure)) > 0
union all
select 'ar_aging kept its plan gate and money scope',
       position('advanced_reports_company_id' in pg_get_functiondef('public.ar_aging()'::regprocedure)) > 0
   and position('money_scope_company_id' in pg_get_functiondef('public.ar_aging()'::regprocedure)) > 0
union all
select 'the sweep is still closed to signed-in and anonymous users',
       not has_function_privilege('authenticated', 'public.attention_sweep_candidates()', 'execute')
   and not has_function_privilege('anon', 'public.attention_sweep_candidates()', 'execute')
union all
select 'ar_aging is still closed to anonymous users',
       not has_function_privilege('anon', 'public.ar_aging()', 'execute');
