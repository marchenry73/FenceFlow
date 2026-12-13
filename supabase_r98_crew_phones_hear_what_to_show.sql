-- r98: crew phones hear what their job screen should show
-- Additive: crew_settings() gains three on/off keys and keeps every other line.
-- A crew phone may not read company_settings (it holds prices), so this
-- allowlist is the only way the owner's choice reaches it.
-- TO UNDO: run the crew_settings() in supabase_sec_company_reads.sql again.

create or replace function public.crew_settings()
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $function$
    select coalesce(
        (select jsonb_object_agg(k, s.settings -> k)
           from company_settings s,
                unnest(array[
                    'business_name', 'owner_name', 'phone', 'email', 'license_number',
                    'post_spacing', 'concrete_bags', 'panel_width', 'panel_height',
                    'waste', 'tools_list', 'order_template', 'hoa_template',
                    'review_template', 'default_build_template',
                    'crew_show_phone', 'crew_show_notes', 'crew_show_walkthrough'
                ]) k
          where s.company_id = public.current_company_id()
            and s.settings ? k),
        '{}'::jsonb)
    where public.current_company_id() is not null;
$function$;
