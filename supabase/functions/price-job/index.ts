/**
 * Prices a job on the server, with the same engine and the same rules the
 * phone uses (supabase/functions/_shared/pricing). This is the ONLY thing
 * that may write a price from the office: dashboard.html never gains a
 * formula of its own -- two formulas is how the office and the phone once
 * disagreed about the same job.
 *
 *   POST { job_sync_id, mode: "dry_run" | "commit" | "sample",
 *          expected_updated_at?, template_sync_id?, feet? }
 *
 * There is exactly one door, the signed-in office, and it is checked HERE, in
 * this function, because nothing checks it earlier: `verify_jwt = false` for
 * price-job in config.toml, and the live function agrees (supabase functions
 * list, read 2 Oct 2026). It is off on purpose -- the browser's CORS preflight
 * carries no token, and with the gateway checking as well the office saw only
 * "Failed to fetch" -- so the getUser() call below is not a second opinion,
 * it is the ONLY thing standing between an unauthenticated POST and a job's
 * money. (An earlier version of this comment claimed verify_jwt was true. It
 * was not, and believing it would make every check below look redundant.)
 * The company/role/permission checks after it are what decide whether THIS
 * caller may see THIS job's money. Everything after the auth check
 * runs on a client built from the caller's own Authorization header --
 * never the service role -- so Postgres RLS enforces company isolation the
 * same way it does for every other read the app makes. A bug in this file
 * can leak at most what that person's own login already reaches.
 *
 * dry_run and sample never write. commit is the only mode that touches the
 * database: tombstone the lines being replaced, THEN write the new lines,
 * THEN stamp the job's total. Old before new on purpose -- a crash between
 * the first two steps leaves a job briefly without an estimate, which is
 * visible and fixed by pressing the button again; new before old would have
 * left both sets of lines counting, which is invisible and wrong.
 *
 * What a commit writes is the phone's own regenerate rule (load.ts
 * buildCommitPlan, pricing/line-items.ts mergeTakeoff): a line somebody
 * edited by hand is never written or tombstoned, only generated lines give
 * way, and a run whose rebuild matches what is there is not written at all.
 * The job sheet commits on its own whenever a rate is saved, so anything
 * less put a quantity typed on the phone back to the engine's number.
 */
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";
import { PRICING_ENGINE_VERSION, priceJob } from "../_shared/pricing/index.ts";
import type { PricingInput, PricingOutput } from "../_shared/pricing/index.ts";
import { buildCommitPlan, buildPricingInput, buildSampleRun, isStale } from "../_shared/pricing/load.ts";
import type {
  DbBuildTemplateRow,
  DbChangeOrderRow,
  DbFenceRunRow,
  DbJobRow,
  DbLineItemRow,
  DbManufacturerRow,
  DbMaterialItemRow,
} from "../_shared/pricing/load.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

// Column lists, one place each, so the shape price-job asks Postgres for and
// the shape load.ts's Db*Row types expect can never quietly drift apart.
// minimum_labor_charge is in this list because a column MISSING from it is the
// quietest bug this file can have: the row comes back without the key, the
// unchecked `as DbJobRow` cast below keeps `deno check` green, num() turns
// undefined into 0.0, and the server prices the job with the floor switched off
// while the phone prices it with the floor on. The owner's own example would
// have quoted $380 on the phone and $220 here -- and this is the figure that
// stamps contract_total, so whichever wrote last would win on the contract.
// check-parity.mjs cannot catch it: it runs the two ENGINES over a shared
// fixture and never exercises this select.
//
// survey_storage_path is in this list for the same reason: it is the one
// column that tells buildPricingInput (load.ts) whether an uncalibrated job
// is a GRID (known scale, keep guessing it) or a PHOTO (no scale exists --
// refuse rather than guess). Missing from this list, isUncalibratedPhotoJob
// reads it as undefined and treats that as "no photo" (see the comment
// there), so the quiet failure mode is the OLD bug -- a photo job's
// materials guessed at the grid scale -- not a new one that would also
// block every ordinary grid job.
const JOB_COLUMNS = "sync_id, updated_at, calibration_pixels_per_foot, tax_rate_percent, " +
  "markup_percent, discount_percent, labor_rate_per_ft, labor_flat_fee, minimum_job_charge, " +
  "minimum_labor_charge, " +
  "waste_percent, gate_rate_per_ft, trash_haul_fee, teardown_enabled, teardown_flat_fee, " +
  "teardown_rate_per_ft, teardown_feet, preferred_manufacturer_sync_id, survey_storage_path";
/**
 * Whether `fence_runs.start_joint` / `end_joint` exist in the database, and so
 * whether this select may name them.
 *
 * TRUE. PostgREST refuses a `.select()` naming a column that does not exist
 * and the refusal is the WHOLE request, so getting this wrong does not lose
 * the joins -- it stops price-job pricing any job for any company. So it is
 * not an opinion, it is a fact about production, and it was read there before
 * this was flipped (read-only SELECT, 2 Oct 2026, with a positive control
 * that there are rows to look at and a canary proving the test could fail):
 *
 *   start_joint, end_joint      exist, text NOT NULL DEFAULT ''   (a32 PART 1)
 *   is_transition               exists, boolean NOT NULL false     (a32 PART 2)
 *   reapp_row_takeoff           reads both columns                 (a56 PART A)
 *   rows carrying a joint id    0 of 19 fence_runs
 *
 * So supabase_a32_join_runs.sql IS applied, and its own header still says
 * "WRITTEN, NOT APPLIED" -- do not trust that line, trust the query.
 *
 * Nothing prices differently because of this flip: no run anywhere carries a
 * joint, so every run reads '' and `adjustJoins` returns NO_JOIN_ADJUSTMENT.
 * What it buys is that the office can SEE a joint the day the phone starts
 * sending one, instead of quoting two end posts where the phone quotes one
 * shared post.
 *
 * THE PHONE'S WRITE SIDE IS STILL OFF, and that is the remaining step, in a
 * file this change does not own: `EntitySync.JOIN_COLUMNS_LIVE` is false, so
 * the phone never sends a joint (a batched fence_runs upsert naming an unknown
 * column is refused whole, which was the right caution while the columns did
 * not exist). After that, `SurveyViewModel.JOIN_STORAGE_READY` and
 * `JOIN_PRICING_READY` are what put the Attach tool in front of him.
 *
 * ORDER STILL MATTERS: a join made while the phone's flag is false pushes the
 * run WITHOUT it, the cloud's clock then leads, and that run never pushes
 * again on its own -- the join is stranded on the handset for good. So the
 * tool must not be offered before EntitySync is sending.
 */
const JOIN_COLUMNS_LIVE = true;
const RUN_COLUMNS = "sync_id, label, fence_type, color_or_finish, points_encoded, gates_encoded, " +
  "closed_loop, manual_linear_feet, manual_corner_count, panel_width_ft, panel_height_ft, " +
  "post_spacing_ft, concrete_bags_per_post, aluminum_style, wood_style, wood_rail_count, " +
  "picket_width_in, picket_gap_in, fabric_height_ft, include_top_rail, include_tension_wire, " +
  "include_barbed_wire_arms, include_privacy_slats, split_rail_count, suppressed_roles, " +
  "is_teardown, sort_order" +
  (JOIN_COLUMNS_LIVE ? ", start_joint, end_joint" : "");
/**
 * height_ft is in this list because the engine READS it and this select is BY
 * NAME, which is the quiet-wrong-answer shape described on JOB_COLUMNS above:
 * PostgREST returns the row without the key, `materialItemRowToInput` (load.ts)
 * only copies height_ft when the row HAS it, `materialItemFromRow` (index.ts)
 * turns the absent key into `heightFt: null`, and the engine then prices the
 * job exactly as a catalog that declares no height at all. No error anywhere.
 *
 * So omitting it did not switch the height rule off for jobs whose catalog has
 * no heights -- it switched it off for EVERY job on EVERY catalog, from the
 * office only, while the phone (reading its own SQLite row, height and all)
 * kept applying it. That is the office/phone split this file exists to
 * prevent, and it is the same defect the phone had before engine 2026.10.2.
 *
 * Both rules the column feeds were being lost, not just the panel one:
 *   2026.10.2  between PANEL / GATE_PANEL rows of one width, the row whose
 *              height_ft equals the run's panel_height_ft wins. Office-only
 *              cost on the starting catalog: a 6 ft iron run priced with the
 *              4 ft high panel, $40 a panel UNDER before tax and markup.
 *   2026.10.3  the same preference on LINE_POST / END_POST / CORNER_POST /
 *              GATE_POST / BLANK_POST, where height_ft is the FENCE height the
 *              post is for. A post has no width, so without the height it is
 *              chosen by price alone -- the office quoted a six-foot fence the
 *              supplier's FOUR-foot post, which is a fence that falls over.
 * Whichever engine committed last won, and the office's number is what stamps
 * contract_total.
 *
 * Safe to name: `material_items.height_ft` exists on the live project, type
 * `real` (supabase_a40_material_height.sql; read-only SELECT of
 * information_schema, 2 Oct 2026, with a column that must be present and a
 * column that cannot exist as controls, both of which answered correctly).
 * That check matters because a `.select()` naming a column that does not exist
 * is refused WHOLE -- it would stop price-job pricing any job for any company,
 * exactly as noted on JOIN_COLUMNS_LIVE.
 *
 * Nullable, and deliberately left so: a row that declares no height reads null
 * and prices as it always did. Height only ever separates rows that already
 * tie, so adding the column cannot move a quote whose catalog is silent.
 *
 * NOT added, and not an oversight: `supplier_unit_price`. load.ts copies it
 * onto the contract row (so the recorded fixtures match), but no engine reads
 * it off a CATALOG row -- `materialItemFromRow` never puts it on MaterialItem,
 * which has no such field, and `withQuotedPrices` (line-items.ts) reads the
 * supplier price off the EXISTING ESTIMATE LINES, which LINE_ITEM_COLUMNS does
 * select. Selecting it here would cost a column and change no number.
 */
const CATALOG_COLUMNS = "sync_id, name, category, role, fence_type, color_or_finish, unit, " +
  "unit_price, taxable, covers_ft, height_ft, manufacturer_sync_id, is_active";
const MANUFACTURER_COLUMNS = "sync_id, name";
const CHANGE_ORDER_COLUMNS = "sync_id, additional_feet, additional_cost, material_cost";
const LINE_ITEM_COLUMNS = "sync_id, fence_run_sync_id, role, description, quantity, unit, " +
  "unit_price, supplier_unit_price, taxable, auto_generated, sort_order";

type SupabaseClient = ReturnType<typeof createClient>;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "No login sent with the request" }, 401);

    // The CALLER's own client, built with the anon key, never the service
    // role. Every query below runs as this specific person under RLS, so
    // "which company" and "which rows" are enforced by Postgres itself, the
    // same way they are for the app -- this function does not re-implement
    // company isolation, it inherits it.
    const supabase: SupabaseClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );

    // Validate the token explicitly rather than trusting a header handed to
    // a client and calling getUser() with no argument -- see the note in
    // create-payment-link: that does not reliably read a header set only via
    // `global.headers`, and a properly signed-in caller reads as logged out.
    const jwt = authHeader.replace(/^Bearer\s+/i, "").trim();
    const { data: userData, error: authError } = await supabase.auth.getUser(jwt);
    const uid = userData?.user?.id;
    if (!uid) return json({ error: `Login not accepted: ${authError?.message ?? "unknown"}` }, 401);

    const body = await req.json().catch(() => ({}));
    const jobSyncId = String(body?.job_sync_id ?? "").trim();
    const mode = body?.mode;
    if (!jobSyncId) return json({ error: "job_sync_id is required" }, 400);
    if (mode !== "dry_run" && mode !== "commit" && mode !== "sample") {
      return json({ error: "mode must be dry_run, commit, or sample" }, 400);
    }

    const { data: profile } = await supabase
      .from("profiles").select("company_id, role, permission_overrides").eq("id", uid).maybeSingle();
    if (!profile?.company_id) return json({ error: "No company" }, 403);

    // The gate the whole function exists to enforce: a crew session must
    // never receive a priced payload. Role first -- cheap, no RPC round
    // trip -- then the permission itself, which a MANAGER can have had taken
    // away and an OWNER cannot (has_permission's own resolve()). Both must
    // hold; neither alone is enough, so a SALES role that happens to default
    // to SEE_MONEY is still refused here.
    if (profile.role !== "OWNER" && profile.role !== "MANAGER") {
      return json({ error: "Pricing is restricted to owners and managers." }, 403);
    }
    const { data: seeMoney, error: permError } = await supabase.rpc("has_permission", { perm: "SEE_MONEY" });
    if (permError) {
      console.error("price-job: has_permission", permError.message);
      return json({ error: "Could not check your pricing permission." }, 500);
    }
    if (seeMoney !== true) {
      return json({ error: "You do not have permission to see pricing." }, 403);
    }
    const { data: allowed, error: allowedError } = await supabase.rpc("company_allowed", { cid: profile.company_id });
    if (allowedError) {
      console.error("price-job: company_allowed", allowedError.message);
      return json({ error: "Could not check your FenceFlowApp account." }, 500);
    }
    /* `!== true`, not `=== false`. The error above is handled; NULL was not.
       company_allowed is a bare scalar subquery, so an id matching no row
       answers NULL with no error, and NULL is not false -- a profile pointing
       at a company row that no longer exists went on getting jobs priced.
       Demand the yes. */
    if (allowed !== true) {
      return json({ error: "This FenceFlowApp account is not active. Check the Billing tab." }, 403);
    }

    const { data: jobData, error: jobError } = await supabase
      .from("jobs").select(JOB_COLUMNS)
      .eq("company_id", profile.company_id).eq("sync_id", jobSyncId).is("deleted_at", null)
      .maybeSingle();
    if (jobError) {
      console.error("price-job: load job", jobError.message);
      return json({ error: "Could not load the job." }, 500);
    }
    if (!jobData) return json({ error: "Job not found." }, 404);
    const job = jobData as DbJobRow;

    if (mode === "sample") return await handleSample(supabase, profile.company_id, job, body);

    // dry_run and commit both price the WHOLE job as it stands today -- the
    // office re-prices everything, never one run at a time, so a run's
    // material choices can still change the totals of the estimate as a
    // whole (minimum charge, waste, markup).
    const [
      { data: runsData, error: runsError },
      { data: catalogData, error: catalogError },
      { data: manufacturersData, error: mfrError },
      { data: changeOrdersData, error: coError },
      { data: existingItemsData, error: itemsError },
    ] = await Promise.all([
      supabase.from("fence_runs").select(RUN_COLUMNS)
        .eq("company_id", profile.company_id).eq("job_sync_id", job.sync_id)
        .is("deleted_at", null).order("sort_order"),
      supabase.from("material_items").select(CATALOG_COLUMNS)
        .eq("company_id", profile.company_id).is("deleted_at", null),
      supabase.from("manufacturers").select(MANUFACTURER_COLUMNS)
        .eq("company_id", profile.company_id).is("deleted_at", null),
      supabase.from("change_orders").select(CHANGE_ORDER_COLUMNS)
        .eq("company_id", profile.company_id).eq("job_sync_id", job.sync_id).is("deleted_at", null),
      supabase.from("estimate_line_items").select(LINE_ITEM_COLUMNS)
        .eq("company_id", profile.company_id).eq("job_sync_id", job.sync_id).is("deleted_at", null),
    ]);
    const loadError = runsError ?? catalogError ?? mfrError ?? coError ?? itemsError;
    if (loadError) {
      console.error("price-job: load takeoff inputs", loadError.message);
      return json({ error: "Could not load everything this job needs to be priced." }, 500);
    }
    const runs = (runsData ?? []) as DbFenceRunRow[];
    const existingItems = (existingItemsData ?? []) as DbLineItemRow[];

    const input: PricingInput = buildPricingInput({
      job,
      runs,
      catalog: (catalogData ?? []) as DbMaterialItemRow[],
      manufacturers: (manufacturersData ?? []) as DbManufacturerRow[],
      changeOrders: (changeOrdersData ?? []) as DbChangeOrderRow[],
      existingItems,
      engineVersion: PRICING_ENGINE_VERSION,
    });

    let output: PricingOutput;
    try {
      output = priceJob(input);
    } catch (e) {
      // Not a database error -- the engine refused this job's own data (an
      // unrecognised fence type, most likely a row a phone wrote with a
      // newer app version than this port knows about). Logged in full;
      // the caller gets enough to know it is a data problem, not a bug.
      console.error("price-job: engine", (e as Error).message);
      return json({ error: "Could not price this job -- its fence data looks invalid." }, 400);
    }

    const nowIso = new Date().toISOString();

    if (mode === "dry_run") {
      return json({ output, priced_by: "OFFICE", priced_at: nowIso, pricing_engine_version: PRICING_ENGINE_VERSION });
    }

    // ---------------------------------------------------------------- commit --
    if (isStale(job.updated_at, body?.expected_updated_at)) {
      return json({ error: "Somebody else changed this job. Reload it and try again." }, 409);
    }

    const plan = buildCommitPlan({
      output,
      companyId: profile.company_id,
      jobSyncId: job.sync_id,
      pricedRunSyncIds: runs.map((r) => r.sync_id),
      existingItems,
      nowIso,
    });

    // Replacing lines tombstones the generated ones that went away, and
    // tombstones are gated: the trash-bin trigger (enforce_delete_permission)
    // refuses one from anyone without DELETE_RECORDS -- except a generated
    // takeoff line on a run, tombstoned by someone with EDIT_JOBS, because
    // replacing generated lines is editing the estimate (the r6 carve-out,
    // live). Now that a commit never tombstones a line somebody edited, that
    // carve-out is exactly what it tombstones, so either permission will do;
    // asking for DELETE_RECORDS alone refused a MANAGER's re-price that the
    // database would have taken. Asked BEFORE anything is written -- the
    // first draft upserted the new lines first, so a refused re-price would
    // have landed the new estimate on top of the old one and failed only at
    // the tombstone, leaving both sets of lines counting.
    if (plan.tombstoneSyncIds.length > 0) {
      const [del, edit] = await Promise.all([
        supabase.rpc("has_permission", { perm: "DELETE_RECORDS" }),
        supabase.rpc("has_permission", { perm: "EDIT_JOBS" }),
      ]);
      const tombstonePermError = del.error ?? edit.error;
      if (tombstonePermError) {
        console.error("price-job: has_permission DELETE_RECORDS/EDIT_JOBS", tombstonePermError.message);
        return json({ error: "Could not check your permissions." }, 500);
      }
      if (del.data !== true && edit.data !== true) {
        return json({
          error: "Re-pricing replaces this job's generated estimate lines, which needs the Edit jobs or Delete records permission. Ask the owner to re-price it, or to grant you one of those.",
        }, 403);
      }
    }

    if (plan.tombstoneSyncIds.length > 0) {
      // Never delete -- update the same two columns every other table's
      // trash bin uses, so a mistaken re-price stays recoverable the same
      // way a mistaken delete anywhere else in FenceFlowApp is.
      //
      // Still generated and still live, asked of the row itself: the plan
      // chose these from the rows it read, and a phone can edit one of them
      // between that read and this write. By sync id alone an OWNER's
      // re-price tombstoned the freshly edited line (DELETE_RECORDS passes
      // the trash-bin trigger), and a MANAGER's failed whole on the trigger's
      // carve-out. Filtered, the edited line stays beside the rebuild -- an
      // extra line, which somebody sees, rather than a missing one.
      const { error } = await supabase
        .from("estimate_line_items")
        .update({ deleted_at: nowIso, deleted_by: uid })
        .eq("company_id", profile.company_id)
        .in("sync_id", plan.tombstoneSyncIds)
        .eq("auto_generated", true)
        .is("deleted_at", null);
      if (error) {
        console.error("price-job: tombstone items", error.message);
        return json({ error: "Could not clear the old estimate lines." }, 500);
      }
    }

    // Old lines first, new lines second, on purpose: if the second write
    // fails the job is briefly missing its estimate, which is visible and
    // fixed by pressing the button again -- the other order left the old
    // and the new lines counting together, which is invisible and wrong.
    if (plan.upsertItems.length > 0) {
      const { error } = await supabase
        .from("estimate_line_items")
        .upsert(plan.upsertItems, { onConflict: "company_id,sync_id" });
      if (error) {
        console.error("price-job: upsert items", error.message);
        return json({ error: "Could not save the estimate." }, 500);
      }
    }

    // NEVER updated_at, and never calibration_pixels_per_foot -- the four
    // columns in jobPatch (contract_total, priced_by, priced_at,
    // pricing_engine_version) are on touch_updated_at()'s quiet list
    // precisely so this write cannot make a phone's own unsynced offline
    // edits look older than it and lose them on the next merge.
    const { error: jobUpdateError } = await supabase
      .from("jobs")
      .update(plan.jobPatch)
      .eq("company_id", profile.company_id)
      .eq("sync_id", job.sync_id);
    if (jobUpdateError) {
      console.error("price-job: update job", jobUpdateError.message);
      return json({
        error: "The estimate saved, but the job total could not be updated. Reload and try again.",
      }, 500);
    }

    return json({
      output,
      written: {
        items_upserted: plan.upsertItems.length,
        items_tombstoned: plan.tombstoneSyncIds.length,
        contract_total: plan.jobPatch.contract_total,
        priced_by: plan.jobPatch.priced_by,
        priced_at: plan.jobPatch.priced_at,
        pricing_engine_version: plan.jobPatch.pricing_engine_version,
      },
    });
  } catch (e) {
    // Whatever this was, it never reached a specific, safer error above.
    // The real one goes to the log; the caller gets a sentence, never a
    // database message -- see the file header on why nothing here trusts
    // its errors to be safe to show.
    console.error("price-job", (e as Error).message);
    return json({ error: "Could not price this job right now. Try again in a moment." }, 500);
  }
});

/**
 * `sample`: a hypothetical -- a template's spec, typed footage, no drawing,
 * no gates -- priced against the company's own catalog and this job's rates.
 * Nothing is written; there is no run to write it to. Kept as its own
 * function only because the request needs a different pair of loads (a
 * template lookup instead of the job's actual runs); everything else about
 * pricing it is identical to dry_run.
 */
async function handleSample(
  supabase: SupabaseClient,
  companyId: string,
  job: DbJobRow,
  body: Record<string, unknown>,
): Promise<Response> {
  const templateSyncId = String(body?.template_sync_id ?? "").trim();
  const feet = Number(body?.feet);
  if (!templateSyncId) return json({ error: "template_sync_id is required for a sample" }, 400);
  if (!Number.isFinite(feet) || feet <= 0) return json({ error: "feet must be a number greater than zero" }, 400);

  // Shipped ∪ this company's own -- the same set the picker offers, read
  // through the one RPC that lists the spec columns so a template's shape
  // never has to be retyped here.
  const { data: templatesJson, error: templatesError } = await supabase.rpc("my_build_templates");
  if (templatesError) {
    console.error("price-job: my_build_templates", templatesError.message);
    return json({ error: "Could not load build templates." }, 500);
  }
  const template = ((templatesJson ?? []) as DbBuildTemplateRow[])
    .find((t) => t.sync_id === templateSyncId);
  if (!template) return json({ error: "That template was not found." }, 404);

  const [{ data: catalogData, error: catalogError }, { data: manufacturersData, error: mfrError }] =
    await Promise.all([
      supabase.from("material_items").select(CATALOG_COLUMNS)
        .eq("company_id", companyId).is("deleted_at", null),
      supabase.from("manufacturers").select(MANUFACTURER_COLUMNS)
        .eq("company_id", companyId).is("deleted_at", null),
    ]);
  const loadError = catalogError ?? mfrError;
  if (loadError) {
    console.error("price-job: load sample catalog", loadError.message);
    return json({ error: "Could not load the catalog to price this sample." }, 500);
  }

  const sampleRun = buildSampleRun(template, feet, crypto.randomUUID());
  const input: PricingInput = buildPricingInput({
    job,
    runs: [sampleRun],
    catalog: (catalogData ?? []) as DbMaterialItemRow[],
    manufacturers: (manufacturersData ?? []) as DbManufacturerRow[],
    changeOrders: [],
    existingItems: [],
    engineVersion: PRICING_ENGINE_VERSION,
  });

  try {
    const output = priceJob(input);
    return json({ output });
  } catch (e) {
    console.error("price-job: sample engine", (e as Error).message);
    return json({ error: "Could not price that sample -- the template's spec looks invalid." }, 400);
  }
}
