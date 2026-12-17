/* Copying a job: a new draft with the same fence, for a neighbour who wants
   what they saw next door, or the same customer again.

   What comes along is what decides the price of the work: the sides with their
   gates, the rates, and the lines somebody typed or changed by hand. What does
   not is whatever belongs to that one sale or that one yard: the customer, the
   discount, the deposit, dates, crew, 811 ticket, permit, notes, photos,
   payments, and the marks on the drawing (a gas line next door is not a gas
   line here).

   Pure: rows in, rows out. The page does the reading and the writing. */

/** The columns of `jobs` a copy starts with. Shown again on the wizard's
    Pricing and Schedule steps, so an old rate is seen before it is quoted. */
export const COPIED_JOB_COLUMNS = [
  'tax_rate_percent', 'markup_percent', 'labor_rate_per_ft', 'labor_flat_fee',
  'minimum_job_charge', 'minimum_labor_charge', 'gate_rate_per_ft', 'waste_percent',
  'teardown_enabled', 'teardown_feet', 'teardown_flat_fee', 'teardown_rate_per_ft', 'trash_haul_fee',
  'preferred_manufacturer_sync_id', 'build_template_sync_id', 'job_type', 'estimated_duration_hours',
];

export function copiedJobColumns(job){
  return Object.fromEntries(COPIED_JOB_COLUMNS
    .filter(k => job[k] !== undefined && job[k] !== null).map(k => [k, job[k]]));
}

/** What a side is built of: the columns buildRunOverrides() sends for a new one. */
export const BUILD_COLUMNS = [
  'fence_type', 'color_or_finish', 'panel_width_ft', 'panel_height_ft', 'post_spacing_ft',
  'concrete_bags_per_post', 'aluminum_style', 'wood_style', 'wood_rail_count', 'picket_width_in', 'picket_gap_in',
  'fabric_height_ft', 'include_top_rail', 'include_tension_wire', 'include_barbed_wire_arms',
  'include_privacy_slats', 'split_rail_count',
];

/**
 * The build a side added to the copy starts with: that of the job's first new
 * side, or {} when it has none. Most jobs made on a phone name no template, and
 * a side added to a copied wood fence came out as the company's default vinyl.
 */
export function copiedBuild(runs){
  const first = runs.filter(r => !r.is_teardown)
    .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0))[0];
  return Object.fromEntries(BUILD_COLUMNS
    .filter(k => first && first[k] !== undefined && first[k] !== null).map(k => [k, first[k]]));
}

/** "x:y,..." or "x:y:width:MOUNTING:SWING,...": the place is rescaled, the
    rest of each mark is left as it is written. Six decimals: a side of exactly
    eight panels that came out a hair longer would be sold nine. */
function rescale(marks, by){
  if (!marks || by === 1) return marks || '';
  return marks.split(',').map(mark => {
    const [x, y, ...rest] = mark.split(':');
    const at = [x, y].map(v => Math.round(parseFloat(v) * by * 1e6) / 1e6);
    return [...at, ...rest].join(':');
  }).join(',');
}

/** A job made in the office is drawn at 20 units to the foot. */
export const OFFICE_SCALE = 20;

/**
 * The rows to write for the copy.
 *
 * `scale` is the source drawing's units per foot, or null when it is a photo
 * nobody has calibrated. A side that is only drawn on such a photo has no
 * length at all, so it is left out and counted in `unmeasured`: copied, it
 * would be priced as nothing, or as a guess.
 *
 * Every id is new. Two sides joined at a corner share one post because they
 * carry the same joint id, so equal ids must stay equal after the change.
 */
export function copyRows({ runs, lines, scale, jobSyncId, companyId, newId }){
  const runIds = new Map(), joints = new Map();
  const joint = id => {
    if (!id) return id;
    if (!joints.has(id)) joints.set(id, newId());
    return joints.get(id);
  };
  // The database fills in its own id and clock; a deleted mark has no place here.
  const bare = ({ id, updated_at, edit_version, deleted_at, deleted_by, ...row }) =>
    ({ ...row, sync_id: newId(), job_sync_id: jobSyncId, company_id: companyId });

  let unmeasured = 0;
  const newRuns = [];
  for (const run of runs) {
    const typed = Number(run.manual_linear_feet) > 0;
    if (scale === null && !typed) { unmeasured++; continue; }
    const row = bare(run);
    runIds.set(run.sync_id, row.sync_id);
    if (scale === null) {
      // Typed feet count; the drawing has no size. Its gates keep their widths
      // and go where those of every side without a drawing are.
      row.points_encoded = '';
      row.gates_encoded = rescale(run.gates_encoded, 0);
    } else {
      row.points_encoded = rescale(run.points_encoded, OFFICE_SCALE / scale);
      row.gates_encoded = rescale(run.gates_encoded, OFFICE_SCALE / scale);
    }
    if ('start_joint' in run) row.start_joint = joint(run.start_joint);
    if ('end_joint' in run) row.end_joint = joint(run.end_joint);
    newRuns.push(row);
  }

  // The worked-out lines are made again from today's catalog. Only what a
  // person wrote is brought, and not for a side that stayed behind.
  const newLines = lines
    .filter(l => l.auto_generated === false && (!l.fence_run_sync_id || runIds.has(l.fence_run_sync_id)))
    .map(l => {
      const { run_sync_id, ...row } = bare(l);
      return { ...row, fence_run_sync_id: l.fence_run_sync_id ? runIds.get(l.fence_run_sync_id) : null };
    });
  return { runs: newRuns, lines: newLines, unmeasured };
}
