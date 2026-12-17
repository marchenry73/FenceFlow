/**
 * THE OVERTIME RULE, AND FOUR OTHER KEYS THE OFFICE COULD NOT SET.
 *
 * Until 5 Dec 2026 the Estimated pay panel printed this sentence, in all three
 * languages, to anyone whose overtime rule was not the federal one:
 *
 *     "(set in company settings, not the federal default -- edit the
 *      ot_after_hours / ot_multiplier keys directly if this changes)."
 *
 * A reason with no remedy: the page named the problem and offered no screen
 * that fixed it. `gate_rate` and `waste` were almost as bad -- the setup
 * wizard could set them once, and after that an office that wanted to change
 * the price it charges for a gate had to run setup again.
 *
 * `feet_per_day` is the fifth box and it arrived a merge later, on the same
 * day. It was deliberately left out of the first four: at that commit the key
 * was in NEITHER company's settings row and `CloudSettings` had no field for
 * it, so a box would have written a key nothing read. The app branch added
 * both (SettingsSync.kt:79 and :293), and section 4c reads that reader out of
 * its own source -- so if anybody ever takes the field away again, this test
 * says to take the box away with it rather than leaving a control that looks
 * like it works.
 *
 * This holds the five boxes that replaced that sentence, and the refusals that
 * make them safe to have. Two things are being pinned, and they are different
 * kinds of claim:
 *
 * 1. THE WIRING. The boxes exist, they are in the SET map (which is what gives
 *    them a load, a blank-means-leave-it save, and the unsaved-changes bar),
 *    and every label and message resolves in all three languages. A box that
 *    saves to a key nothing reads, or a label that is blank in Spanish, is the
 *    fake control this panel was built to remove.
 *
 * 2. THE REFUSALS, BY RUNNING THE REAL saveSettings(). Lifted out of
 *    dashboard.html with new Function() over stand-ins, the same idiom a7,
 *    a10, a12, a24 and a92 already use -- so what is tested is the function
 *    the Save button calls, not a copy of its rules. `num` is passed in here
 *    and is not in those five harnesses: none of them has ever filled a
 *    numeric box, so none of them has ever run the SET_NUM branch.
 *
 * WHY THE BOUNDS ARE 1-168 AND 1-3. A zero is already ignored twice over --
 * getOtSettings() has `Number(x) || DEFAULT` and CrewPay.kt takes the
 * company's figure only `takeIf { it > 0.0 && it.isFinite() }` -- so a stored
 * 0 pays the federal rule while the box shows a number nothing obeys. The
 * figures NEITHER side catches are the positive ones: 0.5x is above zero and
 * finite, so both the office and the phone obey it, and an overtime hour gets
 * paid at half the regular rate. Section 4 reads both guards out of their own
 * sources to prove that gap is real rather than asserting it in a comment.
 *
 * Every checker that could pass vacuously is run once on the text it replaced,
 * which it must fail.
 */
import { readFileSync, existsSync } from "node:fs";
import { pageWithTable } from "./a27-pricelist-lib.mjs";

import { join } from "node:path";
/* EVERY READ IN THIS FILE GOES THROUGH read(), so the checks can be canaried
   without touching a tracked file -- above all the Kotlin, which belongs to
   the app half of this project and must not be edited from here to prove a
   test bites.

   A245_ROOT names an alternate root. A file that EXISTS under it is read from
   there; anything else falls back to the real path, so a canary only has to
   place the one file it is breaking rather than mirror the tree. Three guards
   in this repository were once impossible to make fail for exactly the want
   of this, and reported green while proving nothing. */
const A245_ROOT = process.env.A245_ROOT || "";
const read = (rel) => {
  if (A245_ROOT) {
    const alt = join(A245_ROOT, rel);
    if (existsSync(alt)) return readFileSync(alt, "utf8");
  }
  return readFileSync(rel, "utf8");
};

const page = pageWithTable(read("website/dashboard.html"));

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok    ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? " -- " + detail : ""}`); }
};

/* The same two lifters a7 uses, so this test reads the same source it does. */
const grab = (name) => {
  let start = page.indexOf("function " + name + "(");
  if (start < 0) throw new Error("not found: " + name);
  if (page.slice(start - 6, start) === "async ") start -= 6;
  let i = page.indexOf("{", page.indexOf(")", start)), depth = 0;
  for (let j = i; j < page.length; j++) {
    if (page[j] === "{") depth++;
    else if (page[j] === "}") { depth--; if (!depth) return page.slice(start, j + 1); }
  }
  throw new Error("unbalanced: " + name);
};
const grabConst = (name) => {
  let start = page.indexOf("const " + name + "=");
  if (start < 0) start = page.indexOf("const " + name + " =");
  if (start < 0) throw new Error("not found: " + name);
  const end = page.indexOf(";\n", start);
  return page.slice(start, end + 1);
};

console.log("\n1. THE FIVE BOXES EXIST AND ARE WIRED TO THE RIGHT KEYS");

const BOXES = [
  ["s_gate_rate", "gate_rate"],
  ["s_waste", "waste"],
  ["s_ot_after", "ot_after_hours"],
  ["s_ot_mult", "ot_multiplier"],
  ["s_feet_per_day", "feet_per_day"],
];
const setSrc = grabConst("SET");
const setNumSrc = grabConst("SET_NUM");
for (const [id, key] of BOXES) {
  ok(`#${id} is an input on the page`, new RegExp(`<input id="${id}"`).test(page));
  ok(`#${id} saves to ${key}`, new RegExp(`${id}\\s*:\\s*'${key}'`).test(setSrc));
  ok(`#${id} is numeric, so a blank box is left alone rather than saved as 0`,
     new RegExp(`'${id}'`).test(setNumSrc));
}
ok("the overtime pair is NOT in the per-job rates grid",
   /settingsOtHead/.test(page) && page.indexOf('data-t="settingsOtHead"') > page.indexOf('id="s_min_labor"'),
   "overtime is crew pay, not a starting value for a new job");

console.log("\n2. THE PAGE NO LONGER TELLS ANYBODY TO EDIT THE DATABASE");

{
  const sentences = [...page.matchAll(/payAssumption(?:Default|Custom)Suffix:'([^']*)'/g)].map((m) => m[1]);
  ok("both suffixes were found in all three languages", sentences.length === 6, `${sentences.length} found`);
  const namesAKey = (s) => /ot_after_hours|ot_multiplier/.test(s);
  ok("not one of them names a database key",
     sentences.filter(namesAKey).length === 0, sentences.filter(namesAKey).join(" | "));
  ok("and none of them still claims there is no screen for it",
     sentences.filter((s) => /no on-screen setting|pas encore de r|todav/.test(s)).length === 0);
  // PLANTED FAILURE: exactly what stood there before.
  ok("the checker catches the sentence it replaced -- planted failure",
     namesAKey("(set in company settings, not the federal default - edit the ot_after_hours / ot_multiplier keys directly if this changes)."));
}

console.log("\n3. EVERY LABEL AND REFUSAL EXISTS IN ALL THREE LANGUAGES");

{
  const keys = [
    "settingsLabelGateRate", "settingsPhGateRate", "settingsLabelWaste", "settingsPhWaste",
    "settingsOtHead", "settingsOtNote", "settingsLabelOtAfter", "settingsPhOtAfter",
    "settingsLabelOtMult", "settingsPhOtMult",
    "settingsOtHalfMsg", "settingsOtAfterMsg", "settingsOtMultMsg",
    "settingsGateRateMsg", "settingsWasteMsg",
    "settingsPaceHead", "settingsPaceNote", "settingsLabelFeetPerDay",
    "settingsPhFeetPerDay", "settingsFeetPerDayMsg",
  ];
  const counts = keys.map((k) => [k, (page.match(new RegExp("\\s" + k + ":", "g")) || []).length]);
  ok("all twenty keys are in all three tables",
     counts.every(([, n]) => n === 3), counts.filter(([, n]) => n !== 3).map(([k, n]) => `${k}=${n}`).join(", "));
  // The counter can see a missing key: a name nobody has defined scores 0.
  ok("the counter can tell a missing key from a present one -- positive control",
     (page.match(/\ssettingsLabelNoSuchKeyEver:/g) || []).length === 0);
}

console.log("\n4. THE GAP THE BOUNDS CLOSE IS REAL, READ OUT OF BOTH GUARDS");

{
  const crewPay = read("app/src/main/java/com/fenceestimator/app/estimate/CrewPay.kt");
  const phoneGuard = /takeIf\s*\{\s*it\s*>\s*0\.0\s*&&\s*it\.isFinite\(\)\s*\}/;
  ok("the phone obeys any company figure that is merely above zero",
     phoneGuard.test(crewPay),
     "if this guard changed, the 0.5x case below may no longer be the unguarded one");
  const office = grab("getOtSettings");
  ok("and so does the office", /Number\(otMult\)\s*\|\|\s*OT_MULTIPLIER/.test(office));
  // So the arithmetic in the comment: $25/h, 50 hours.
  const fed = 40 * 25 + 10 * 25 * 1.5;
  const half = 40 * 25 + 10 * 25 * 0.5;
  ok("a 0.5x rule both sides would obey costs a $25 crew member $250 of a 50-hour week",
     fed === 1375 && half === 1125 && fed - half === 250, `${fed} vs ${half}`);
  const tiny = 0.5 * 25 + 49.5 * 25 * 1.5;
  ok("and a half-hour threshold overpays the same week by $493.75",
     Math.abs(tiny - 1868.75) < 1e-9 && Math.abs(tiny - fed - 493.75) < 1e-9, String(tiny));
}

console.log("\n4b. THE GATE RATE REACHES OFFICE JOBS ONLY, AND THE PAGE SAYS SO");

{
  /* A note that is true today and silently false tomorrow is worse than no
     note, so this fails in BOTH directions: if the sentence goes, and if the
     phone starts carrying the two keys and the sentence becomes too
     pessimistic. Whoever makes the phone carry them has to come here. */
  ok("the page says which jobs the gate rate and waste reach",
     (page.match(/\ssettingsGateRateNote:/g) || []).length === 3);

  const entities = read("app/src/main/java/com/fenceestimator/app/data/Entities.kt");
  ok("a phone job's gate rate is a per-JOB field defaulting to 20",
     /val gateRatePerFt: Double = 20\.0/.test(entities));
  ok("and its waste percentage defaults to 0",
     /val wastePercent: Double = 0\.0/.test(entities));

  const jobsVm = read("app/src/main/java/com/fenceestimator/app/ui/jobs/JobsViewModel.kt");

  /* A FIXED-LENGTH SLICE IS A DARK CHECK, and this is where that was learnt.

     This read `jobsVm.slice(at, at + 1200)`. On 7 Dec 2026 the gate rate
     started reaching a phone job, by a line at offset 1278 -- 78 characters
     past the end of that window. So "it carries no gate rate" kept PASSING,
     not because the text was absent but because it was no longer inside the
     text being searched, and this file went on telling the page its note was
     still true. The positive control did not save it: that sits at offset
     483, inside the window, so it proved the slice found SOMETHING while
     covering none of the ground an absence was being claimed over.

     A control has to reach at least as far as the thing it vouches for. So
     the block is brace-matched to its real end now, and the last check in
     here pins that it extends past the window that used to hide line 246. */
  const jobCall = (() => {
    const at = jobsVm.indexOf("fun newPricedJob(");
    if (at < 0) return null;
    const open = jobsVm.indexOf("val job = Job(", at);
    if (open < 0) return null;
    let i = jobsVm.indexOf("(", open), depth = 0;
    for (; i < jobsVm.length; i++) {
      if (jobsVm[i] === "(") depth++;
      else if (jobsVm[i] === ")") { depth--; if (depth === 0) { i++; break; } }
    }
    return jobsVm.slice(open, i);
  })();
  ok("the Job(...) that createJob builds was found, and whole",
     !!jobCall && jobCall.startsWith("val job = Job(") && jobCall.endsWith(")"));
  ok("it carries the labour rate -- positive control, inside the same block",
     /laborRatePerFt = defaults\.defaultLaborRatePerFt/.test(jobCall),
     "if this fails the block is wrong and nothing below proves anything");
  ok("and the gate rate, so an office figure now DOES reach a field-started job",
     /gateRatePerFt = defaults\.defaultGateRatePerFt/.test(jobCall),
     "THE PHONE HAS STOPPED CARRYING IT: settingsGateRateNote must go back to " +
     "warning that a field-started job begins at $20/ft");
  ok("but still no waste percentage, which is the half the note still warns about",
     !/wastePercent\s*=/.test(jobCall),
     "the phone now carries waste too: update settingsGateRateNote in all three " +
     "languages, and the comment above it in dashboard.html");
  /* The control the old slice lacked, and the first version of THIS line got
     it wrong too: it compared jobCall.length against 1200, when the 1200 was
     measured from `fun createJob(` and this block starts well after it. What
     has to be true is that the block's END, in the same coordinates the old
     window used, lies past where that window stopped. */
  ok("and the block reaches past the 1200-char window that used to hide the gate rate",
     (() => {
       const at = jobsVm.indexOf("fun newPricedJob(");
       const open = jobsVm.indexOf("val job = Job(", at);
       return (open - at) + jobCall.length > 1200;
     })(),
     "the absence asserted above may be falling outside the text again");

  const engine = read("app/src/main/java/com/fenceestimator/app/estimate/EstimateEngine.kt");
  ok("and the figure is money: the engine charges gate feet at the job's own rate",
     /gateFeet \* job\.gateRatePerFt/.test(engine));
  // What the divergence is worth on one gate, as a figure rather than as
  // "could be large": a 5 ft gate for a company charging $450/ft.
  ok("a 5 ft gate is $2,250 from the office and $100 from the field",
     5 * 450 === 2250 && 5 * 20 === 100);
}

console.log("\n4c. THE PACE BOX HAS A READER, WHICH IS WHY IT EXISTS AT ALL");

{
  /* The rule this whole file is about: no box without a reader. A control
     that writes a key nothing reads is worse than a missing control, because
     the page says "Saved" and the owner believes the figure took effect.

     feet_per_day was held back for exactly that reason until the app branch
     merged. These checks are the licence for the box: if the cloud field or
     the merge goes, the box must go too, and whoever removes them lands here
     first. */
  const sync = read("app/src/main/java/com/fenceestimator/app/cloud/SettingsSync.kt");

  ok("CloudSettings carries the key the box writes",
     /@SerialName\("feet_per_day"\)\s+val feetPerDay: Double\? = null/.test(sync),
     "NO READER: remove #s_feet_per_day from the page and SET, or restore this field");
  ok("and the merge takes the company figure only when it is above zero",
     /feetPerDay = cloud\.feetPerDay\?\.takeIf \{ it > 0\.0 \} \?: feetPerDay/.test(sync),
     "the refusal in saveSettings() is justified by THIS line");
  /* Positive control on the same file: a key the class really does not carry
     must read as absent, or the two checks above could be passing on nothing.

     This control used to name gate_rate, and on 7 Dec 2026 it FIRED -- the
     phone started carrying that key, so a key chosen for being absent stopped
     being absent and the control went red. That is the control working, and it
     is the only reason the stale note on the Settings tab was found: the other
     guard watching the same change was dark (see 4b). Re-pointed at `waste`,
     which is in neither door -- CloudSettings has 21 keys without it, and
     CrewSettings 13. */
  ok("the same search says waste is NOT a cloud key -- positive control",
     !/@SerialName\("waste"\)/.test(sync),
     "if waste is a cloud key now, settingsGateRateNote is stale: it says waste " +
     "reaches no phone at all");
  ok("and gate_rate IS one, which is what the note now tells the owner",
     /@SerialName\("gate_rate"\)/.test(sync),
     "the phone has stopped carrying the gate rate: settingsGateRateNote must " +
     "warn about $20/ft again");

  const dur = read("app/src/main/java/com/fenceestimator/app/estimate/DurationEstimator.kt");
  ok("and something actually divides by it -- the schedule, not a price",
     /runFeet \/ rates\.feetPerDay\.coerceAtLeast\(1\.0\)/.test(dur));
  ok("the figure a blank box leaves in place is 125, as the placeholder says",
     /val feetPerDay: Double = 125\.0/.test(
       read("app/src/main/java/com/fenceestimator/app/data/SettingsStore.kt")));

  /* WHICH PHONES. A crew phone cannot read the company_settings row (hidden
     without SEE_MONEY) and falls back to crew_settings(), whose allowlist was
     read off the LIVE function on 5 Dec 2026 and does not include this key:
     business_name, owner_name, phone, email, license_number, post_spacing,
     concrete_bags, panel_width, panel_height, waste, tools_list,
     order_template, hoa_template, review_template, default_build_template.
     The live function is not a file this test can read, so what is pinned
     here is the Kotlin half of the same fact -- CrewSettings has no field for
     it, so even if that allowlist grew, a crew phone would still drop it --
     and the note on the page claims only what both halves support. */
  const at = sync.indexOf("private data class CrewSettings(");
  const crewCls = sync.slice(at, sync.indexOf(")\n", at));
  ok("the CrewSettings block was found", at > 0 && crewCls.includes("business_name"));
  ok("it carries the overtime pair -- positive control for the search below",
     /@SerialName\("ot_after_hours"\)/.test(crewCls));
  ok("but no feet_per_day, so a crew phone keeps 125 and the page says so",
     !/feet_per_day/.test(crewCls),
     "A CREW PHONE NOW GETS IT: update settingsPaceNote in all three languages");
}

console.log("\n5. THE REAL saveSettings(), REFUSING AND ACCEPTING");

const fakeEl = (props = {}) => ({ value: "", ...props });

function makeDb() {
  const state = { companiesUpdate: null, rpcCalls: [] };
  return {
    state,
    rpc: (name, args) => {
      state.rpcCalls.push({ name, args });
      if (name === "my_setup_progress") return Promise.resolve({ data: [], error: null });
      return Promise.resolve({ error: null, data: [] });
    },
    from: (table) => ({
      update: (patch) => ({
        eq: (col, val) => {
          if (table === "companies") state.companiesUpdate = { patch, col, val };
          const rows = { data: [{ id: val }], error: null };
          return { select: () => Promise.resolve(rows), then: (r, j) => Promise.resolve({ error: null }).then(r, j) };
        },
      }),
    }),
  };
}

/* A valid company email is deliberately present in every run below, so a
   refusal has something to fail to write: if the overtime check ever moved
   below the companies.email update, `companiesUpdate` would be non-null on a
   refused save and the "nothing at all was written" assertions would catch
   it. */
async function save(values) {
  const els = {};
  const $ = (id) => els[id] || (els[id] = fakeEl({ value: values[id] ?? "" }));
  $("s_email").value = values.s_email ?? "owner@fenceflow.com";
  const db = makeDb();
  const msgCalls = [];
  const msg = (el, text, kind) => { msgCalls.push({ el, text, kind }); };
  const tr = (key, ...args) => key + (args.length ? "|" + args.join("|") : "");
  const num = (v) => { const n = parseFloat(v); return isNaN(n) ? 0 : n; };
  const saveSettings = new Function(
    "canEdit", "$", "db", "profile", "msg", "tr", "num", "buildTemplates", "renderSetup",
    setSrc + "\n" + setNumSrc + "\n" + grab("saveSettings") + "\nreturn saveSettings;"
  )(() => true, $, db, { role: "OWNER", company_id: "co-1" }, msg, tr, num, [], () => {});
  await saveSettings();
  const rpc = db.state.rpcCalls.find((c) => c.name === "save_company_settings");
  return {
    saved: !!rpc,
    payload: rpc ? rpc.args.new_settings : null,
    companiesUpdate: db.state.companiesUpdate,
    lastMsg: msgCalls.length ? msgCalls[msgCalls.length - 1] : null,
  };
}

const refused = async (label, values, whyKey) => {
  const r = await save(values);
  ok(label, !r.saved && r.lastMsg && r.lastMsg.text === whyKey && r.lastMsg.kind === "err",
     r.saved ? "IT SAVED" : `msg was ${r.lastMsg ? r.lastMsg.text : "(none)"}`);
  ok(`  ...and nothing at all was written for it`, !r.saved && r.companiesUpdate === null);
};

{
  // Accepted: the ordinary cases.
  let r = await save({});
  ok("both boxes empty saves, and stores no overtime rule at all",
     r.saved && !("ot_after_hours" in r.payload) && !("ot_multiplier" in r.payload),
     JSON.stringify(r.payload));

  r = await save({ s_ot_after: "40", s_ot_mult: "1.5" });
  ok("the federal rule, typed in, is stored as 40 and 1.5",
     r.saved && r.payload.ot_after_hours === 40 && r.payload.ot_multiplier === 1.5,
     JSON.stringify(r.payload));

  r = await save({ s_ot_after: "8", s_ot_mult: "1.5" });
  ok("a daily-overtime state's rule is stored as 8, not rounded to a week",
     r.saved && r.payload.ot_after_hours === 8, JSON.stringify(r.payload));

  // Every edge of both bounds, tried on both sides. An on-edge test that only
  // tries one end passes by luck.
  for (const [after, mult, why] of [["1", "1", "the lowest legal pair"], ["168", "3", "the highest legal pair"]]) {
    r = await save({ s_ot_after: after, s_ot_mult: mult });
    ok(`${why} (${after}h at ${mult}x) is accepted`,
       r.saved && r.payload.ot_after_hours === Number(after) && r.payload.ot_multiplier === Number(mult));
  }

  await refused("0 hours is refused -- it would make every hour overtime",
                { s_ot_after: "0", s_ot_mult: "1.5" }, "settingsOtAfterMsg");
  await refused("0.5 hours is refused, which neither downstream guard catches",
                { s_ot_after: "0.5", s_ot_mult: "1.5" }, "settingsOtAfterMsg");
  await refused("169 hours is refused -- there are 168 in a week",
                { s_ot_after: "169", s_ot_mult: "1.5" }, "settingsOtAfterMsg");
  await refused("a negative threshold is refused",
                { s_ot_after: "-40", s_ot_mult: "1.5" }, "settingsOtAfterMsg");
  await refused("0x is refused -- an overtime hour paid nothing",
                { s_ot_after: "40", s_ot_mult: "0" }, "settingsOtMultMsg");
  await refused("0.5x is refused -- overtime at half the regular rate",
                { s_ot_after: "40", s_ot_mult: "0.5" }, "settingsOtMultMsg");
  await refused("3.5x is refused",
                { s_ot_after: "40", s_ot_mult: "3.5" }, "settingsOtMultMsg");
  await refused("letters in the threshold are refused rather than read as 0",
                { s_ot_after: "abc", s_ot_mult: "1.5" }, "settingsOtAfterMsg");
  await refused("the hours alone are refused -- half a rule nobody chose",
                { s_ot_after: "8" }, "settingsOtHalfMsg");
  await refused("the multiplier alone is refused the same way",
                { s_ot_mult: "2" }, "settingsOtHalfMsg");

  // The gate price and the waste percentage.
  r = await save({ s_gate_rate: "450", s_waste: "7.5" });
  ok("a real gate rate and waste percentage save",
     r.saved && r.payload.gate_rate === 450 && r.payload.waste === 7.5, JSON.stringify(r.payload));
  r = await save({ s_gate_rate: "0", s_waste: "0" });
  ok("zero is a legitimate answer for both -- gates included, no waste allowance",
     r.saved && r.payload.gate_rate === 0 && r.payload.waste === 0);
  r = await save({ s_waste: "100" });
  ok("100% waste is allowed at the edge", r.saved && r.payload.waste === 100);
  await refused("a negative gate rate is refused -- it is copied onto every new job",
                { s_gate_rate: "-5" }, "settingsGateRateMsg");
  await refused("negative waste is refused", { s_waste: "-1" }, "settingsWasteMsg");
  await refused("waste over 100% is refused", { s_waste: "101" }, "settingsWasteMsg");

  // A blank box must not be saved as a zero -- the rule the whole SET_NUM
  // branch exists for, and the first filled-numeric test in this repo.
  r = await save({ s_gate_rate: "20" });
  ok("a blank waste box is left out of the payload entirely while gate_rate is written",
     r.saved && r.payload.gate_rate === 20 && !("waste" in r.payload), JSON.stringify(r.payload));

  // The crew's pace. Its floor is 1 where the two above floor at 0, and that
  // difference is the point: a stored 0 is skipped by the phone, so the save
  // would succeed and change nothing.
  r = await save({ s_feet_per_day: "175" });
  ok("a real pace saves", r.saved && r.payload.feet_per_day === 175, JSON.stringify(r.payload));
  r = await save({});
  ok("a blank pace box writes no key, leaving every phone on what it had",
     r.saved && !("feet_per_day" in r.payload), JSON.stringify(r.payload));
  for (const edge of ["1", "5000"]) {
    r = await save({ s_feet_per_day: edge });
    ok(`${edge} ft/day is accepted at the edge`, r.saved && r.payload.feet_per_day === Number(edge));
  }
  await refused("0 ft/day is refused -- the phones ignore it, so saving it would change nothing",
                { s_feet_per_day: "0" }, "settingsFeetPerDayMsg");
  await refused("half a foot a day is refused too, and the box's own min says 1",
                { s_feet_per_day: "0.5" }, "settingsFeetPerDayMsg");
  await refused("a negative pace is refused", { s_feet_per_day: "-125" }, "settingsFeetPerDayMsg");
  await refused("5001 is refused -- past a mile of fence in a day it is a slipped decimal",
                { s_feet_per_day: "5001" }, "settingsFeetPerDayMsg");
  await refused("letters are refused rather than read as 0",
                { s_feet_per_day: "fast" }, "settingsFeetPerDayMsg");

  // One save with all five boxes filled, because each refusal above was
  // measured alone: a check that returns early can hide the one after it.
  r = await save({ s_gate_rate: "450", s_waste: "7.5", s_ot_after: "8",
                   s_ot_mult: "2", s_feet_per_day: "175" });
  ok("all five keys reach the payload together",
     r.saved && r.payload.gate_rate === 450 && r.payload.waste === 7.5 &&
     r.payload.ot_after_hours === 8 && r.payload.ot_multiplier === 2 &&
     r.payload.feet_per_day === 175, JSON.stringify(r.payload));
  // ...and one bad box refuses the whole save, so a legal pace is not written
  // beside an illegal rule.
  r = await save({ s_feet_per_day: "175", s_ot_after: "0", s_ot_mult: "1.5" });
  ok("a bad overtime rule refuses the save even though the pace was legal",
     !r.saved && r.lastMsg.text === "settingsOtAfterMsg");
}

console.log("\n6. THE VALIDATED PATH IS THE ONLY WAY THE PAIR CAN BE WRITTEN");

{
  /* Scoped to saveSettings() itself. dashboard.html is 36,000 lines and the
     two key names appear in several comments; a page-wide regex would pass on
     a comment. (a244 learned this the hard way: its `const patch = {` search
     found the shift-correction patch elsewhere on the page.) */
  const fn = grab("saveSettings");
  ok("the refusal returns before the save, not after it",
     fn.indexOf("otRule.ok") < fn.indexOf("db.rpc('save_company_settings'"));
  ok("a rule that is not set is deleted from the payload rather than left to chance",
     /delete payload\.ot_after_hours;\s*delete payload\.ot_multiplier;/.test(fn));
  ok("and the stored figures are the ones the validator returned",
     /payload\.ot_after_hours = otRule\.after/.test(fn) && /payload\.ot_multiplier = otRule\.mult/.test(fn));
  const code = fn.replace(/\/\*[\s\S]*?\*\//g, "");
  ok("the bounds are in the function, not only in its comment",
     /a < 1 \|\| a > 168/.test(code) && /m < 1 \|\| m > 3/.test(code),
     "comments are stripped before this check, so my own prose cannot satisfy it");
  ok("and so is the pace floor of 1, which is not the 0 the loop beside it uses",
     /n < 1 \|\| n > 5000/.test(code) && /n < 0 \|\| \(cap !== null/.test(code),
     "both floors must be present and different, or the pace joined the wrong loop");
  ok("the pace refusal also returns before the save",
     code.indexOf("settingsFeetPerDayMsg") < code.indexOf("db.rpc('save_company_settings'"));
}

console.log(`\n${fail === 0 ? "PASS" : "FAIL"}  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
