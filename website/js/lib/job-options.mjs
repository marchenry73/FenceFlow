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

/* THE JOBS LIST'S MARK ("Option: Better").
   Read apart from the list (its own request, as the columns note above says),
   only the jobs that are in a group. Display only: a failed read, or r123 not
   there, leaves the list as it was, with no marks. */
export const OPTION_GROUP_COLUMNS =
  'id, option_group, option_label, status, quote_approved_at, signed_at, reapproval_required_at, cancelled_at';

/** quote-view's optionAgreed: approved online, signed in person, or waiting
    for a re-approval of an approval, and not declined since. */
export function optionAgreed(r) {
  return !!(r && (r.quote_approved_at || r.signed_at || r.reapproval_required_at)) && r.status !== 'DECLINED';
}

/** Job id -> { label, size, chosen, otherChosen } for every job in a group
    that still has two or more jobs (deleted ones are not read; cancelled ones
    are not counted, as on the quote page). `chosen`: this one is agreed;
    `otherChosen`: another one in its group is. */
export function optionMarks(rows) {
  const groups = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || !r.option_group || r.cancelled_at) continue;
    const g = String(r.option_group);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(r);
  }
  const marks = new Map();
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    for (const r of members) {
      const chosen = optionAgreed(r);
      marks.set(String(r.id), {
        label: cleanOptionLabel(r.option_label),
        size: members.length,
        chosen,
        otherChosen: !chosen && members.some((o) => o !== r && optionAgreed(o)),
      });
    }
  }
  return marks;
}

/** The words for a mark: { key, arg, tone } (tone: 'ok' chosen, 'na' another
    was chosen, '' still open). null for no mark. */
export function optionMarkWords(mark) {
  if (!mark) return null;
  const named = mark.label !== '';
  const arg = named ? mark.label : String(mark.size);
  if (mark.chosen) return { key: named ? 'jobOptionChosenNamed' : 'jobOptionChosenOf', arg, tone: 'ok' };
  if (mark.otherChosen) return { key: named ? 'jobOptionOtherNamed' : 'jobOptionOtherOf', arg, tone: 'na' };
  return { key: named ? 'jobOptionNamed' : 'jobOptionOf', arg, tone: '' };
}

/** The jobs export's Option cell, in English like its headers: "Better",
    "Better (chosen)", "Better (not chosen)", or "One of 3 options" with no
    name. '' for a job in no group. Without it a Good/Better/Best quote read
    in a spreadsheet as three quotes, and its pipeline three times too big. */
export function optionCsvCell(mark) {
  if (!mark) return '';
  const name = mark.label !== '' ? mark.label : `One of ${mark.size} options`;
  return name + (mark.chosen ? ' (chosen)' : mark.otherChosen ? ' (not chosen)' : '');
}

/** The office's read of the grouped jobs: { rows } or { error }. Never throws;
    a missing column (r123 not applied) is { rows: [] }. */
export async function readOptionGroups(paged, db) {
  try {
    const res = await paged(() => db.from('jobs').select(OPTION_GROUP_COLUMNS)
      .not('option_group', 'is', null).is('deleted_at', null));
    if (res && !res.error) return { rows: res.data || [] };
    if (String(res?.error?.code) === '42703') return { rows: [] };
    return { error: res?.error || { message: '' } };
  } catch (e) {
    return { error: { message: String(e?.message || e) } };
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
