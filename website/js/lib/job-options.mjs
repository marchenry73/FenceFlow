/* GOOD / BETTER / BEST FROM THE OFFICE (plan item A4, piece 2).

   An option is a real job: "Offer another option" on a job sheet copies the
   job through the New client wizard (job-copy.mjs, as "Copy this job" does)
   and the copy joins the job's group, jobs.option_group
   (supabase_r123_quote_options.sql, NOT APPLIED). quote-view then lists the
   group's priced options on the customer's quote page.

   These columns are read and written ONLY here, by their own requests, never
   added to the office's JOB_COLUMNS: until r123 is applied a select naming
   them fails, and the jobs list must not fail with it. A failed read means
   "not available", and the sheet then shows neither the button nor the box.

   No label is the default: the quote page then says "Option 1", "Option 2"
   in the customer's own language. A typed label ("Good", "6 ft vinyl") is
   shown as typed, at most 40 characters (r123's CHECK). */

export const OPTION_LABEL_MAX = 40;

const NOT_LIVE = Object.freeze({ live: false, group: null, label: '' });

/** This job's place in a group: { live, group, label }. live is false when
    the columns are not there (r123 not applied) or the read failed. */
export async function readJobOption(db, jobId) {
  try {
    const { data, error } = await db.from('jobs').select('option_group, option_label').eq('id', jobId).maybeSingle();
    if (error || !data) return NOT_LIVE;
    return { live: true, group: data.option_group || null, label: String(data.option_label ?? '') };
  } catch (e) {
    return NOT_LIVE;
  }
}

/** A label as stored: one line, trimmed, at most 40 characters. */
export function cleanOptionLabel(raw) {
  return String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, OPTION_LABEL_MAX);
}

/** The group a new option of this job joins: the job's own, or a new one
    written onto the job first (only while it still has none, so two offices
    pressing at once end up in one group). { group } or { error }. */
export async function groupForNewOption(db, jobId, state, newId) {
  if (state && state.group) return { group: state.group };
  try {
    const group = newId();
    const { data, error } = await db.from('jobs').update({ option_group: group })
      .eq('id', jobId).is('option_group', null).select('id');
    if (error) return { error };
    if (Array.isArray(data) && data.length) return { group };
    // Nothing changed: grouped by somebody else meanwhile, or not ours to
    // write. Read back rather than assume.
    const again = await readJobOption(db, jobId);
    return again.group ? { group: again.group } : { error: { message: '' } };
  } catch (e) {
    return { error: e };
  }
}

/** Saves this job's label. { label } or { error }; a row the write did not
    reach is an error, not "saved". */
export async function saveOptionLabel(db, jobId, raw) {
  const label = cleanOptionLabel(raw);
  try {
    const { data, error } = await db.from('jobs').update({ option_label: label }).eq('id', jobId).select('id');
    if (error) return { error };
    if (!Array.isArray(data) || !data.length) return { error: { message: '' } };
    return { label };
  } catch (e) {
    return { error: e };
  }
}
