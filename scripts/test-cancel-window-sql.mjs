// Proves what a cancelled job keeps, with and without a signature (r71, r84, then r92),
// in a throwaway in-memory Postgres with made-up jobs. Never touches the live project.
//   npm i --prefix <any temp folder> @electric-sql/pglite --ignore-scripts
//   node scripts/test-cancel-window-sql.mjs <that temp folder>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const dist = path.resolve(process.argv[2] ?? '.', 'node_modules/@electric-sql/pglite/dist');
const { PGlite } = await import(pathToFileURL(path.join(dist, 'index.js')));
const pg = await PGlite.create();
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const cut = (s, from, to) => { const a = s.indexOf(from); if (a < 0) throw new Error('not found: ' + from); return s.slice(a, s.indexOf(to, a) + to.length); };
let pass = 0, fail = 0;
const is = (name, got, want) => { const ok = String(got) === String(want); ok ? pass++ : fail++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` -- got ${got}, want ${want}`}`); };

await pg.exec(`
create role anon; create role authenticated; create role service_role bypassrls;
create table jobs(company_id uuid, sync_id uuid primary key, deleted_at timestamptz, signed_at timestamptz, quote_approved_at timestamptz,
  signed_linear_feet real default 0, materials_ordered_at timestamptz, materials_status text, calibration_pixels_per_foot double precision,
  survey_storage_path text, cancelled_at timestamptz, cancellation_retained numeric);
create table fence_runs(company_id uuid, job_sync_id uuid, points_encoded text, gates_encoded text default '', closed_loop boolean default false,
  manual_linear_feet double precision, manual_corner_count int, is_teardown boolean default false, deleted_at timestamptz);
create table company_settings(company_id uuid, settings jsonb);
create table estimate_line_items(company_id uuid, job_sync_id uuid, quantity numeric, unit_price numeric, supplier_unit_price numeric, deleted_at timestamptz);
create table payment_records(company_id uuid, job_sync_id uuid, amount numeric, deleted_at timestamptz);
create table quote_reapprovals(company_id uuid, job_sync_id uuid, prior_approved_at timestamptz, resolved_at timestamptz);
create table job_cancel_requests(company_id uuid, job_sync_id uuid, asked_at timestamptz, resolved_at timestamptz);
create function money_scope_company_id() returns uuid language sql stable as $$ select nullif(current_setting('t.co', true), '')::uuid $$;
`);
const r61 = read('supabase_r61_cooling_off_window.sql'), r71 = read('supabase_r71_cancellation_figure_is_frozen.sql');
const r84 = read('supabase_r84_customer_asks_to_cancel.sql'), draw = read('supabase_reapproval_on_drawing_change.sql');
await pg.exec(cut(r61, 'create or replace function public.is_cooling_off_business_day', '\n$$;'));
await pg.exec(cut(r61, 'create or replace function public.cooling_off_deadline', '\n$$;'));
await pg.exec(cut(draw, 'create or replace function public.reapp_run_takeoff', '\n$fn$;'));
await pg.exec(cut(draw, 'create or replace function public.reapp_row_takeoff', '\n$fn$;'));
await pg.exec(cut(r71, 'create or replace function public.cancellation_retained_raw', '\n$$;'));
await pg.exec(cut(r84, 'create or replace function public.cancellation_notice_at', '\n$$;'));
await pg.exec(cut(r84, 'create or replace function public.job_cancellation_terms', '\n$$;'));
await pg.exec('revoke all on function public.job_cancellation_terms(text) from public, anon');
await pg.exec(cut(r84, 'create or replace function public.freeze_cancellation_retained', '\nend $$;'));
await pg.exec(cut(r71, 'create trigger jobs_freeze_cancellation_retained', ';'));

const C = U(1), OTHER = U(2);
await pg.exec(`insert into company_settings values ('${C}', '{"cooling_off_timezone":"America/New_York"}');`);
// 100 ft drawn on a plain grid (2000 units at 20 a foot), 30 ft typed in, and an old fence coming out.
const runs = id => `insert into fence_runs(company_id, job_sync_id, points_encoded) values ('${C}','${id}','0:0,2000:0');
  insert into fence_runs(company_id, job_sync_id, manual_linear_feet) values ('${C}','${id}',30);
  insert into fence_runs(company_id, job_sync_id, manual_linear_feet, is_teardown) values ('${C}','${id}',80,true);
  insert into fence_runs(company_id, job_sync_id, manual_linear_feet, deleted_at) values ('${C}','${id}',500,now());`;
let n = 100;
async function job(cols = {}) {
  const id = U(++n), all = { company_id: `'${C}'`, sync_id: `'${id}'`, ...cols };
  await pg.exec(`insert into jobs(${Object.keys(all)}) values (${Object.values(all)});
    insert into estimate_line_items values ('${C}','${id}',10,50,40); insert into payment_records values ('${C}','${id}',1000);` + runs(id));
  return id;
}
const terms = async id => (await pg.query(`select * from (select set_config('t.co','${C}',false)) x, job_cancellation_terms('${id}')`)).rows[0];
const cancel = async id => (await pg.query(`update jobs set cancelled_at = now() where sync_id = '${id}' returning cancellation_retained r`)).rows[0].r;
const AGO = d => `now() - interval '${d} days'`, ORDERED = { materials_ordered_at: 'now()' };

// Before r92: the two faults, shown to exist.
let id = await job({ quote_approved_at: AGO(0), ...ORDERED });
is('before: approved today, materials ordered, is charged on day one', (await terms(id)).retained, '500.00');
id = await job({ quote_approved_at: AGO(30) });
is('before: the feet of an online approval come to nothing', (await terms(id)).feet, 0);
const signedCases = [
  { signed_at: AGO(0), signed_linear_feet: 77, ...ORDERED }, { signed_at: AGO(30), signed_linear_feet: 77, ...ORDERED },
  { signed_at: AGO(30), signed_linear_feet: 77, quote_approved_at: AGO(0) }, { signed_at: AGO(30), quote_approved_at: AGO(31) }, {},
];
const kept = [], ids = [];
for (const c of signedCases) { const j = await job(c); ids.push(j); kept.push(JSON.stringify(await terms(j))); }
const old = await job({ quote_approved_at: AGO(30), ...ORDERED });
await cancel(old);

const r92 = read('supabase_r92_online_approval_starts_the_right_to_cancel.sql');
await pg.exec(r92); await pg.exec(r92);

for (let i = 0; i < ids.length; i++) is(`a signed or never-agreed job is worked out as before (${i + 1})`, JSON.stringify(await terms(ids[i])), kept[i]);
is('a job cancelled before r92 keeps its figure', (await terms(old)).retained, '500.00');

id = await job({ quote_approved_at: AGO(0), ...ORDERED });
let t = await terms(id);
is('approved today: inside the window', t.within_cooling_off, true);
is('approved today: nothing is kept', t.retained, '0.00');
is('approved today: everything goes back', t.refund_due, '1000.00');
is('approved today: the same figure is written down on cancelling', await cancel(id), '0.00');
is('...and read back afterwards', (await terms(id)).retained, '0.00');

id = await job({ quote_approved_at: AGO(30) });
t = await terms(id);
is('approved a month ago: new fence only, drawn plus typed', t.feet, '130.0');
is('approved a month ago: $1 a foot', t.retained, '130.00');
is('approved a month ago: written down the same', await cancel(id), '130.00');
id = await job({ quote_approved_at: AGO(30), ...ORDERED });
is('approved a month ago, materials ordered', await cancel(id), '630.00');

id = await job({ quote_approved_at: AGO(30), signed_at: AGO(0), signed_linear_feet: 130 });
is('signing later starts a later window, never a shorter one', (await terms(id)).within_cooling_off, true);

id = await job({ quote_approved_at: AGO(30), calibration_pixels_per_foot: 10 });
is('the saved scale is used', (await terms(id)).feet, '230.0');
id = await job({ quote_approved_at: AGO(30), survey_storage_path: `'x'` });
is('a photo nobody calibrated counts typed feet only', (await terms(id)).feet, '30.0');

id = await job({ quote_approved_at: AGO(30) });
await pg.exec(`insert into job_cancel_requests values ('${C}','${id}', now() - interval '29 days 12 hours')`);
is('the day the customer asked is the day that counts', (await terms(id)).within_cooling_off, true);
id = await job({ quote_approved_at: AGO(30) });
await pg.exec(`insert into job_cancel_requests values ('${C}','${id}', now() - interval '40 days')`);
is('a request from before the approval does not count', (await terms(id)).within_cooling_off, false);

id = await job({ ...ORDERED });
await pg.exec(`insert into quote_reapprovals values ('${C}','${id}', now() - interval '1 hour', null)`);
t = await terms(id);
is('a drawing change does not take her days away', t.within_cooling_off, true);
is('...so nothing is kept', await cancel(id), '0.00');
id = await job({ ...ORDERED });
await pg.exec(`insert into quote_reapprovals values ('${C}','${id}', now() - interval '30 days', null)`);
is('...and gives none back once they have run out', (await terms(id)).within_cooling_off, false);

is('another company gets no row', (await pg.query(`select * from (select set_config('t.co','${OTHER}',false)) x, job_cancellation_terms('${id}')`)).rows.length, 0);
for (const role of ['anon', 'authenticated']) for (const f of ['agreed_feet', 'online_approval_at']) is(`${role} cannot call ${f}`,
  (await pg.query(`select has_function_privilege('${role}','public.${f}(public.jobs)','execute') p`)).rows[0].p, false);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
