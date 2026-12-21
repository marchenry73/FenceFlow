// "Record location at clock in and out", switched from the office (owner,
// 20 Dec: the owner and the manager turn it on or off, on the phone AND in
// the office's Settings; nobody else).
//
// The phone's switch is Settings > Crew view (ui/settings/SettingsScreen.kt);
// both write the same two company_settings keys, clock_location_enabled and
// clock_location_radius_ft, which supabase_r122's trigger holds to OWNER and
// MANAGER and to a radius of 100 ft to one mile.
//
// Until r122 is applied the columns the phones would fill do not exist, so
// the switch would promise something no phone can do: the panel stays hidden
// until a read of one of those columns answers (clockLocationLive). Read and
// written by their own requests, never through the Settings form's Save.

import { clockRadiusFt, DEFAULT_RADIUS_FT, MIN_RADIUS_FT, MAX_RADIUS_FT } from './clock-place.mjs';

export const CLOCK_KEYS = Object.freeze({ on: 'clock_location_enabled', radius: 'clock_location_radius_ft' });

/** Who may change it: the owner and a manager (the phone's ClockLocation.mayChangeSetting). */
export function mayChangeClockLocation(role) {
  return role === 'OWNER' || role === 'MANAGER';
}

/** Is r122 there? True only when a shift's place column can be read. Never throws. */
export async function clockLocationLive(db) {
  try {
    const { error } = await db.from('time_entries').select('clock_in_fix').limit(1);
    return !error;
  } catch (e) {
    return false;
  }
}

/** What is stored: { on, radiusFt }. Never chosen is off, at 500 ft. Throws when the read fails. */
export async function readClockLocation(db, companyId) {
  const { data, error } = await db.from('company_settings')
    .select(`on:settings->${CLOCK_KEYS.on}, radius:settings->${CLOCK_KEYS.radius}`)
    .eq('company_id', companyId).maybeSingle();
  if (error) throw error;
  return { on: data?.on === true, radiusFt: clockRadiusFt(data?.radius ?? null) };
}

/** A typed radius as the number to store, or null when it cannot be one
    (a whole number of feet from 100 to 5280, as r122 checks). */
export function radiusTyped(raw) {
  const s = String(raw ?? '').trim();
  if (!/^\d{1,5}$/.test(s)) return null;
  const n = Number(s);
  return n >= MIN_RADIUS_FT && n <= MAX_RADIUS_FT ? n : null;
}

/** Writes one of the two keys (merged by save_company_settings). '' or the reason it failed. */
export async function writeClockLocation(db, patch) {
  const out = {};
  if (typeof patch?.on === 'boolean') out[CLOCK_KEYS.on] = patch.on;
  if (Number.isInteger(patch?.radiusFt)) out[CLOCK_KEYS.radius] = patch.radiusFt;
  if (!Object.keys(out).length) return '';
  try {
    const { error } = await db.rpc('save_company_settings', { new_settings: out });
    return error ? (error.message || 'error') : '';
  } catch (e) {
    return String(e?.message || e);
  }
}

export { DEFAULT_RADIUS_FT, MIN_RADIUS_FT, MAX_RADIUS_FT };
