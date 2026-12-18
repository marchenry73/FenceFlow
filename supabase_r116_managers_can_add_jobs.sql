-- r116: a manager or a salesperson can add a job again.
--
-- APPLIED live 2026-12-15. Written and tested that day on a throwaway copy of the live
-- structure. Run in: Supabase -> SQL Editor -> New query -> Run (safe to re-run)
--
-- WHAT WAS WRONG. hold_money_columns() empties the received-money columns of a
-- new job from somebody who sees money but may not record it. It set
-- refund_reason to null, and jobs.refund_reason is NOT NULL, so every such job
-- was refused. The phone kept the job and tried again at each sync.
--
-- WHAT CHANGES. That one value is '' , the column's own default. Who may write
-- money does not change. No row is written. Jobs waiting on a phone go up at
-- its next sync.
--
-- TO UNDO: run it with the two texts below the other way round.

do $fix$
declare
    d text := pg_get_functiondef('public.hold_money_columns()'::regprocedure);
    was text := 'new.refund_reason := null;';
    now_ text := 'new.refund_reason := '''';';
    n int;
begin
    if position(now_ in d) > 0 then
        raise notice 'hold_money_columns already has r116; left alone';
        return;
    end if;
    n := (length(d) - length(replace(d, was, ''))) / length(was);
    if n <> 1 then
        raise exception 'hold_money_columns: "%" appears % times, not 1. Not touched.', was, n;
    end if;
    execute replace(d, was, now_);
end $fix$;

select 'a new job from a manager is not refused for its refund reason' as check,
       position('new.refund_reason := '''';' in pg_get_functiondef('public.hold_money_columns()'::regprocedure)) > 0 as ok;
