// Location at clock in and clock out (owner, 20 Dec): one reading per punch,
// "at the job" / "820 ft away" / "no location" for the office, write-once in
// the cloud, shown to the person and to whoever signs hours off, and switched
// only by the owner or a manager.
//
// Holds: the office's reading rule (js/lib/clock-place.mjs) to the phone's
// figures (ClockLocationTest uses the same points), the office time table's
// wiring, the SQL file r122's guards, the phone's migration and flag.
//
//   node --test tests/a713-location-at-clock-in.test.mjs   (no network, no writes)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  distanceFt, readPunch, clockRadiusFt as radiusFt, isPlace, clockPlaceHtml, mapLink, DEFAULT_RADIUS_FT,
} from '../website/js/lib/clock-place.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

// The job ClockLocationTest measures from.
const site = { site_lat: 39.9612, site_lon: -82.9988 };

test('distance agrees with the phone: 1/1000 degree of latitude is 365 ft', () => {
  assert.equal(Math.round(distanceFt(39.9612, -82.9988, 39.9622, -82.9988)), 365);
  assert.equal(Math.round(distanceFt(39.9612, -82.9988, 39.96345, -82.9988)), 821);
  assert.equal(distanceFt(1, 2, 1, 2), 0);
});

test('the radius: 500 by default, held to 100 ft..1 mile', () => {
  assert.equal(radiusFt(null), DEFAULT_RADIUS_FT);
  assert.equal(radiusFt(''), 500);
  assert.equal(radiusFt('abc'), 500);
  assert.equal(radiusFt(10), 100);
  assert.equal(radiusFt(99999), 5280);
  assert.equal(radiusFt(800), 800);
});

test('0/0 is not a place', () => {
  assert.equal(isPlace(0, 0), false);
  assert.equal(isPlace(null, 1), false);
  assert.equal(isPlace(39.9, -83), true);
  assert.equal(isPlace(91, 0), false);
});

test('each punch reads as the phone reads it', () => {
  const shift = {
    clock_in_fix: 'ok', clock_in_lat: 39.9622, clock_in_lng: -82.9988, clock_in_accuracy_m: 8, clock_in_distance_ft: 365,
    clock_out_fix: 'ok', clock_out_lat: 39.96345, clock_out_lng: -82.9988, clock_out_accuracy_m: 8, clock_out_distance_ft: 821,
  };
  assert.equal(readPunch(shift, 'in', site, 500).verdict, 'at-job');
  const out = readPunch(shift, 'out', site, 500);
  assert.equal(out.verdict, 'away');
  assert.equal(out.distanceFt, 821);
  assert.equal(readPunch({ ...shift, clock_in_distance_ft: 500 }, 'in', site, 500).verdict, 'at-job', 'on the radius is at the job');
  assert.equal(readPunch({}, 'in', site, 500).verdict, 'none-asked');
  assert.equal(readPunch({ clock_in_fix: 'refused' }, 'in', site, 500).verdict, 'no-location');
  assert.equal(readPunch({ clock_in_fix: 'unavailable' }, 'in', site, 500).verdict, 'no-location');
  // No distance stored (the job had no point then), measured from the point it has now.
  const later = readPunch({ clock_in_fix: 'ok', clock_in_lat: 39.9622, clock_in_lng: -82.9988 }, 'in', site, 500);
  assert.equal(later.verdict, 'at-job');
  assert.equal(later.distanceFt, 365);
  assert.equal(readPunch({ clock_in_fix: 'ok', clock_in_lat: 39.9622, clock_in_lng: -82.9988 }, 'in', { site_lat: 0, site_lon: 0 }, 500).verdict, 'no-point');
  assert.equal(readPunch({ ...shift, clock_out_accuracy_m: 400 }, 'out', site, 500).rough, true, '400 m is wider than 500 ft');
});

test('the line says it in words, flags away and none, and links only the place', () => {
  const words = { clockPlaceIn: 'In: %s', clockPlaceOut: 'Out: %s', clockPlaceAt: 'at the job', clockPlaceAway: '%s ft away',
    clockPlaceNone: 'no location', clockPlaceNoPoint: 'job not on the map', clockPlaceRough: 'rough reading', clockPlaceMap: 'Map' };
  const tr = (k, a) => words[k].replace('%s', a);
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const away = clockPlaceHtml({ clock_out_fix: 'ok', clock_out_lat: 39.97, clock_out_lng: -82.9988, clock_out_distance_ft: 3093 }, 'out', site, 500, tr, esc, 'en-US');
  assert.match(away, /Out: 3,093 ft away/);
  assert.match(away, /clock-place-flag/);
  assert.match(away, /href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=39\.970000,-82\.998800"/);
  assert.match(away, /rel="noopener noreferrer"/);
  const none = clockPlaceHtml({ clock_in_fix: 'refused' }, 'in', site, 500, tr, esc, 'en-US');
  assert.match(none, /In: no location/);
  assert.doesNotMatch(none, /href/);
  assert.equal(clockPlaceHtml({}, 'in', site, 500, tr, esc, 'en-US'), '', 'a shift nobody stamped says nothing');
  const at = clockPlaceHtml({ clock_in_fix: 'ok', clock_in_lat: 39.9612, clock_in_lng: -82.9988, clock_in_distance_ft: 0 }, 'in', site, 500, tr, esc, 'en-US');
  assert.doesNotMatch(at, /clock-place-flag/);
  assert.equal(mapLink(1, 2), 'https://www.google.com/maps/search/?api=1&query=1.000000,2.000000');
});

test('the office time table shows both punches, by the company radius', () => {
  const page = read('website/dashboard.html');
  assert.match(page, /import \{ clockPlaceHtml, clockRadiusFt \} from '\.\/js\/lib\/clock-place\.mjs';/);
  const fn = page.slice(page.indexOf('async function renderTime(){'), page.indexOf('const ot = await getOtSettings()'));
  assert.match(fn, /await loadClockPlaceRadius\(\)/);
  assert.match(fn, /clockPlaceHtml\(t, 'in', j, clockPlaceRadiusFt/);
  assert.match(fn, /clockPlaceHtml\(t, 'out', j, clockPlaceRadiusFt/);
  assert.match(fn, /\$\{wasStart\}\$\{placeIn\}/);
  assert.match(fn, /\$\{wasEnd\}\$\{placeOut\}/);
  assert.match(page, /settingOr\(row, 'clock_location_radius_ft', null\)/);
  assert.match(page, /#timeRows \.sub\.clock-place-flag\{color:var\(--bad\)\}/, 'flag colour is a theme token');
});

test('every office word is in all three languages', () => {
  const keys = ['clockPlaceIn', 'clockPlaceOut', 'clockPlaceAt', 'clockPlaceAway', 'clockPlaceNone', 'clockPlaceNoPoint', 'clockPlaceRough', 'clockPlaceMap'];
  for (const lang of ['en', 'es', 'fr']) {
    const f = read(`website/js/i18n/${lang}.mjs`);
    for (const k of keys) assert.ok(f.includes(k + ':'), `${k} missing in ${lang}`);
  }
});

test('every phone word is in all three languages', () => {
  const keys = ['clock_loc_line', 'clock_loc_notice_title', 'clock_loc_notice', 'clock_loc_notice_ok', 'clock_loc_notice_skip',
    'clock_loc_getting', 'clock_loc_at_job', 'clock_loc_away', 'clock_loc_none', 'clock_loc_no_point', 'clock_loc_rough',
    'clock_loc_in', 'clock_loc_out', 'clock_loc_map', 'set_clock_loc_title', 'set_clock_loc_note', 'set_clock_loc_radius',
    'set_clock_loc_owner_only'];
  for (const dir of ['values', 'values-es', 'values-fr']) {
    const f = read(`app/src/main/res/${dir}/strings.xml`);
    for (const k of keys) assert.ok(f.includes(`name="${k}"`), `${k} missing in ${dir}`);
  }
});

test('r122: the columns, write-once, the private crew view, the two keys, owner or manager only', () => {
  const sql = read('supabase_r122_clock_in_location.sql');
  assert.match(sql, /NOT APPLIED/);
  for (const c of ['clock_in_lat', 'clock_in_lng', 'clock_in_accuracy_m', 'clock_in_distance_ft', 'clock_in_fix',
                   'clock_out_lat', 'clock_out_lng', 'clock_out_accuracy_m', 'clock_out_distance_ft', 'clock_out_fix']) {
    assert.match(sql, new RegExp(`add column if not exists ${c}\\b`), `${c} is added`);
    assert.match(sql, new RegExp(`new\\.${c}\\s+is distinct from old\\.${c}`), `${c} is write-once`);
    assert.match(sql, new RegExp(`is_my_shift\\(employee_sync_id\\) or public\\.has_permission\\('APPROVE_TIME'\\) then ${c} end\\s+as ${c}`),
      `${c} on the crew view only for the person or a reviewer`);
  }
  assert.match(sql, /before update on public\.time_entries/);
  assert.match(sql, /'clock_location_enabled', 'clock_location_radius_ft'/, 'crew phones hear the switch');
  assert.match(sql, /not in \('OWNER', 'MANAGER'\) then\s+raise exception 'Only the owner or a manager can change location at clock in\.'/);
  assert.match(sql, /before insert or update of settings on public\.company_settings/);
  // The crew view keeps every column it had, in order, before the new ones.
  const view = sql.slice(sql.indexOf('create or replace view public.time_entries_crew'), sql.indexOf('FROM time_entries'));
  assert.doesNotMatch(view, /hourly_rate|pay_type|per_foot_rate/, 'no money reaches the crew view');
  assert.match(view, /SELECT id,\n    company_id,/, 'id is still first');
  const before = ['company_id', 'sync_id', 'job_sync_id', 'employee_id', 'started_at', 'ended_at', 'notes', 'updated_at',
    'approved_at', 'approved_by', 'rejected_at', 'review_note', 'deleted_at', 'deleted_by', 'employee_sync_id',
    'original_started_at', 'original_ended_at', 'corrected_at', 'correction_reason', 'break_minutes', 'break_started_at',
    'break_ended_at', 'correction_seen_at', 'correction_disputed_at', 'dispute_note'];
  let at = 0;
  for (const c of before) {
    const i = view.indexOf(`\n    ${c},`, at);
    assert.ok(i >= at, `${c} kept in its place`);
    at = i;
  }
});

// Review, 21 Dec 08:00. The live view ends in the row scope that
// supabase_crew_job_scope.sql part 5 appends (crew pull only their own
// shifts). r122 rebuilt the view without it, and that file's repair looks for
// the word is_my_shift, which r122's CASEs contain: applied as written, every
// crew phone would have read every colleague's shifts again, for good.
test('r122 keeps "crew pull only their own shifts": the rebuilt view ends in the live row scope', () => {
  const sql = read('supabase_r122_clock_in_location.sql');
  const scope = read('supabase_crew_job_scope.sql');
  const where = sql.slice(sql.indexOf('FROM time_entries\n'), sql.indexOf('grant select on public.time_entries_crew'))
    .replace(/--[^\n]*\n/g, '').replace(/\s+/g, ' ');
  assert.match(where, /WHERE company_id = current_company_id\(\) AND NOT company_is_suspended\(\) AND \(\(SELECT public\.sees_all_jobs\(\)\) OR \(SELECT coalesce\(public\.has_permission\('APPROVE_TIME'\), false\)\) OR public\.is_my_shift\(employee_sync_id\)\);/);
  // The same three doors, word for word, as the file that put them on the live view.
  for (const door of ["(SELECT public.sees_all_jobs())", "(SELECT coalesce(public.has_permission(''APPROVE_TIME''), false))",
    'public.is_my_shift(employee_sync_id))']) {
    assert.ok(scope.includes(door), door);
  }
  assert.match(sql, /position\('sees_all_jobs' in pg_get_viewdef\('public\.time_entries_crew'::regclass, true\)\) > 0/,
    'and the file checks it after running');
  // The settings guard reads OLD only on an UPDATE (save_company_settings inserts on every save).
  assert.match(sql, /if tg_op = 'UPDATE' then was := coalesce\(old\.settings, '\{\}'::jsonb\); end if;/);
  assert.doesNotMatch(sql, /was jsonb := case when/);
});

test('a place is written ONCE: an empty clock-out place can be filled at clock out, nothing already there changes', () => {
  const sql = read('supabase_r122_clock_in_location.sql');
  const cols = ['clock_in_lat', 'clock_in_lng', 'clock_in_accuracy_m', 'clock_in_distance_ft', 'clock_in_fix',
    'clock_out_lat', 'clock_out_lng', 'clock_out_accuracy_m', 'clock_out_distance_ft', 'clock_out_fix'];
  for (const c of cols) {
    assert.match(sql, new RegExp(`old\\.${c}\\s+is not null and new\\.${c}\\s+is distinct from old\\.${c}\\)`),
      `${c}: a guard without "old is not null" refuses every clock out on a shift already sent at clock in`);
  }
});

test('the phone: database 64, the flag on now r122 is live, nothing asked while the company setting is off', () => {
  const db = read('app/src/main/java/com/fenceestimator/app/data/AppDatabase.kt');
  assert.match(db, /version = 64,/);
  assert.match(db, /MIGRATION_62_63, MIGRATION_63_64\)/);
  const sync = read('app/src/main/java/com/fenceestimator/app/cloud/EntitySync.kt');
  assert.match(sync, /internal const val CLOCK_LOCATION_COLUMNS_LIVE = true/,
    'r122 is live: the columns exist, so the stamps travel');
  const manifest = read('app/src/main/AndroidManifest.xml').replace(/<!--[\s\S]*?-->/g, '');
  assert.match(manifest, /ACCESS_FINE_LOCATION/);
  assert.doesNotMatch(manifest, /ACCESS_BACKGROUND_LOCATION/, 'never background location');
  const loc = read('app/src/main/java/com/fenceestimator/app/ui/crew/PhoneLocation.kt');
  assert.match(loc, /if \(!ClockLocation\.shouldAsk\(companyRecords, CLOCK_LOCATION_COLUMNS_LIVE\)\) return null/);
  assert.doesNotMatch(loc, /requestLocationUpdates\(/, 'one reading, never a stream');
});
