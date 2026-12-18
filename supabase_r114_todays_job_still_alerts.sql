-- r114: a job that is today still alerts, and "no locate needed" is believed.
--
-- APPLIED live 2026-12-15. Written on the night shift of 2026-12-14 and tested on 2026-12-15
-- on a throwaway copy of the live structure. Run in: Supabase -> SQL Editor -> New query -> Run (safe to re-run)
-- Run supabase_r82_cancelled_jobs_are_over.sql first; this file refuses if it
-- has not been.
--
-- WHAT WAS WRONG, in attention_sweep_candidates(), which sends alerts to phones
--   * A job's date is kept as its midnight, and three alerts (materials not
--     here, nobody booked, 811 never called) asked for a date later than now.
--     They stopped at midnight, so a job booked for today never raised one.
--     The office page had the same fault and is corrected in the same change.
--   * The 811 alert never read jobs.locate_not_required (r57), so it went to
--     phones for a job somebody had already marked as needing no digging.
--   * Work finished today would now qualify, so a completed job is left out.
--
-- "Less than 24 hours ago" is today's midnight in every time zone, so nobody's
-- time zone has to be known here.
--
-- KIND: FUNCTION-REPLACING, in place, the way r82 does it. If a line is not
-- where it is expected, the block raises and nothing changes. No row is
-- written, and no signature, column or grant changes.
--
-- To undo: run supabase_r114_undo.sql. Do NOT undo it with
-- supabase_p4_attention_candidates_fn.sql and r82: that also loses the rule from
-- supabase_crew_job_scope.sql that extra crew count as somebody booked.
--
-- NOT CHANGED: run_automation_rule() (supabase_automation.sql) has its own
-- copy of the materials rule and still ends at midnight. The office page
-- offers it the same jobs, so the two agree.

do $sweep$
declare
    d text;
    n int;
    i int;
    find text[] := array[
        'j.scheduled_date >= now()',
        'j.status is distinct from ''DECLINED''',
        'and coalesce(j.materials_status, ''NOT_ORDERED'') not in (''RECEIVED'', ''NOT_NEEDED'')',
        'and j.locate_called_at is null'
    ];
    put text[] := array[
        'j.scheduled_date > now() - interval ''24 hours''',
        'coalesce(j.status, '''') not in (''COMPLETED'', ''DECLINED'')',
        'and coalesce(j.materials_status, ''NOT_ORDERED'') not in (''RECEIVED'', ''NOT_NEEDED'') and coalesce(j.status, '''') not in (''COMPLETED'', ''DECLINED'')',
        'and j.locate_called_at is null and not coalesce(j.locate_not_required, false)'
    ];
    times int[] := array[3, 2, 1, 1];
begin
    d := pg_get_functiondef('public.attention_sweep_candidates()'::regprocedure);
    if position('locate_not_required' in d) > 0 then
        raise notice 'attention_sweep_candidates already has r114; left alone';
        return;
    end if;
    if position('cancelled_at' in d) = 0 then
        raise exception 'Run supabase_r82_cancelled_jobs_are_over.sql first. Not touched.';
    end if;
    for i in 1 .. array_length(find, 1) loop
        n := (length(d) - length(replace(d, find[i], ''))) / length(find[i]);
        if n <> times[i] then
            raise exception 'attention_sweep_candidates: "%" appears % times, not %. Not touched.', find[i], n, times[i];
        end if;
        d := replace(d, find[i], put[i]);
    end loop;
    execute d;
end $sweep$;

-- Every row must read true.
select 'the sweep keeps a job that is today' as check,
       position('24 hours' in pg_get_functiondef('public.attention_sweep_candidates()'::regprocedure)) > 0 as ok
union all
select 'the sweep reads "no locate needed"',
       position('locate_not_required' in pg_get_functiondef('public.attention_sweep_candidates()'::regprocedure)) > 0
union all
select 'the sweep is still closed to signed-in and anonymous users',
       not has_function_privilege('authenticated', 'public.attention_sweep_candidates()', 'execute')
   and not has_function_privilege('anon', 'public.attention_sweep_candidates()', 'execute');
