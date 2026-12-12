// Half the jobs have no saved scale. They are priced at 20 units a foot, but the
// check that asks for a new approval measured them at no scale: 0 ft, whatever
// was drawn. scripts/test-unscaled-reapproval-sql.mjs runs the SQL; this holds
// that r93 is r8's two functions with that one expression changed. Pure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const r8 = read('supabase_r8_restore_proof_whole_job.sql');
const r93 = read('supabase_r93_a_job_with_no_saved_scale_is_measured_too.sql');
const fn = (sql, name) => {
  const at = sql.indexOf(`create or replace function public.${name}(`);
  assert.ok(at >= 0, name);
  const tag = sql.slice(at).match(/\bas (\$\w*\$)/)[1];
  return sql.slice(at, sql.indexOf(tag, sql.indexOf(tag, at) + tag.length));
};

for (const name of ['reapp_on_run_change', 'reapp_restore_approval']) {
  test(`${name} changes only where the scale comes from`, () => {
    assert.equal(fn(r93, name).replace('public.drawing_scale(j)', 'j.calibration_pixels_per_foot'), fn(r8, name));
  });
}

test('20 is the scale the price uses too', () => {
  assert.match(fn(r93, 'drawing_scale'), /then 20 end/);
  assert.match(read('supabase/functions/_shared/pricing/load.ts'), /calibration_pixels_per_foot \?\? 20/);
});
