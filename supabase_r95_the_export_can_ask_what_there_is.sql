-- r95: the office's data export can ask which tables there are
-- APPLIED live 13 December 2026. Written 13 December 2026. Additive: one new read-only function.
--
-- BEFORE: "Export everything" and the JSON backup read the list of tables from the
-- REST root. Supabase stopped answering that to anything but a secret key in 2026
-- ("Secret API key required"), so both buttons stopped before the first row.
--
-- AFTER: export_tables() answers with the names the signed-in person may already
-- read, and the columns that put each one's rows in a fixed order, so that pages of
-- a thousand neither repeat a row nor miss one. It runs as the caller and returns
-- no rows of anybody's data: which rows each table gives up is still decided by
-- its own row security. Signed-out callers may not ask. Safe to run twice.
-- TO UNDO: drop function public.export_tables();

begin;

create or replace function public.export_tables()
returns table(name text, order_by text[])
language sql
stable
security invoker
set search_path to ''
as $function$
    select c.relname::text,
           coalesce(
               -- The key, in its own order.
               (select array_agg(a.attname::text order by k.ord)
                  from pg_catalog.pg_index i
                  cross join lateral unnest(i.indkey) with ordinality k(attnum, ord)
                  join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
                 where i.indrelid = c.oid and i.indisprimary),
               -- A view has none: its id, else its sync_id.
               (select array[min(a.attname::text)]
                  from pg_catalog.pg_attribute a
                 where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                   and a.attname in ('id', 'sync_id')
                having count(*) > 0),
               -- Else everything that can be sorted.
               (select array_agg(a.attname::text order by a.attnum)
                  from pg_catalog.pg_attribute a join pg_catalog.pg_type t on t.oid = a.atttypid
                 where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                   and (t.typcategory in ('B', 'D', 'E', 'N', 'S') or t.typname = 'uuid')),
               '{}')
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
       and pg_catalog.has_any_column_privilege(c.oid, 'SELECT')
     order by 1;
$function$;

revoke all on function public.export_tables() from public, anon;
grant execute on function public.export_tables() to authenticated;

do $$
begin
    if has_function_privilege('anon', 'public.export_tables()', 'execute') then
        raise exception 'r95: signed-out callers could still ask';
    end if;
    if not exists (select 1 from public.export_tables() where name = 'jobs' and order_by = array['id']) then
        raise exception 'r95: jobs is missing or has no order';
    end if;
end $$;

commit;
