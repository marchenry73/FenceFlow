-- r96: the export can read a table that keeps some of its fields private
-- APPLIED live 13 December 2026. Written 13 December 2026. Additive: one new read-only function.
--
-- BEFORE: companies has five fields its own people may not read (payment ids, staff
-- notes, the leads token), so "select *" was refused whole and every backup went
-- without the company's own record.
--
-- AFTER: export_columns() names, for such a table only, the fields the signed-in
-- person may already read. It grants nothing and returns nobody's data.
-- TO UNDO: drop function public.export_columns();

begin;

create or replace function public.export_columns()
returns table(name text, cols text[])
language sql
stable
security invoker
set search_path to ''
as $function$
    select c.relname::text, array_agg(a.attname::text order by a.attnum)
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
     where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f')
       and not pg_catalog.has_table_privilege(c.oid, 'SELECT')
       and pg_catalog.has_column_privilege(c.oid, a.attnum, 'SELECT')
     group by c.oid, c.relname
     order by 1;
$function$;

revoke all on function public.export_columns() from public, anon;
grant execute on function public.export_columns() to authenticated;

do $$
begin
    if has_function_privilege('anon', 'public.export_columns()', 'execute') then
        raise exception 'r96: signed-out callers could still ask';
    end if;
end $$;

commit;
