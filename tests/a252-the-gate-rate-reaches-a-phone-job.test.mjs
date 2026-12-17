// a252-the-gate-rate-reaches-a-phone-job -- a company's gate rate must reach a job started in the field.
//
// WHY THIS EXISTS. `gateRatePerFt` is a field on the Job entity (Entities.kt:240, default 20.0), not on
// BusinessProfile, so there was no company-level gate rate for a phone to carry. A job created in the OFFICE got
// the company figure (`settingOr(stored,'gate_rate',20)`); a job started on a PHONE got 20.0, always.
// EstimateEngine.kt:2099 charges `gateFeet * job.gateRatePerFt`, so for a company charging $450/ft a 5 ft gate was
// $2,250 from the office and $100 from the field -- on the same gate, decided by which device opened the job.
//
// WHAT IS PROVEN HERE. The four-point plumbing a company setting needs on this phone (a declared cloud key, a
// BusinessProfile field, DataStore persistence, a line in mergedWith), that createJob actually carries it, and the
// two REFUSALS that keep it safe: it is not pushed back from a phone, and it cannot reach a crew phone.
//
// WHAT IS NOT PROVEN. That the office writes the key -- that is dashboard.html's side and a245 holds it. And this
// reads source text rather than running createJob, because JobsViewModel needs Android; the executed behaviour of
// the merge itself is in SettingsMergeTest.kt, which runs the real mergedWith.
//
//   node --test tests/a252-the-gate-rate-reaches-a-phone-job.test.mjs

import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const KT = "app/src/main/java/com/fenceestimator/app/";
const F = {
  sync: KT + "cloud/SettingsSync.kt",
  store: KT + "data/SettingsStore.kt",
  entities: KT + "data/Entities.kt",
  jobsVm: KT + "ui/jobs/JobsViewModel.kt",
  engine: KT + "estimate/EstimateEngine.kt",
};

/**
 * Comments are blanked before every check below, and that is not housekeeping.
 * This change is documented in long KDoc blocks that name `gate_rate` and
 * `defaultGateRatePerFt` repeatedly. Without this, a check would be satisfied
 * by a sentence ABOUT the wiring instead of the wiring, which is the exact
 * failure these source-reading tests exist to avoid.
 */
const stripKt = (s) => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:"'])\/\/.*$/gm, "$1");

const read = (p) => stripKt(readFileSync(p, "utf8"));
const raw = (p) => readFileSync(p, "utf8");

/**
 * The text from `header` to the paren closing the group `header` ENDS on.
 *
 * `header` must end with the "(" whose contents are wanted. That is not
 * fussiness: `toCloud()` and `mergedWith(cloud: CloudSettings)` both have an
 * argument list before the call whose arguments are the thing being checked,
 * so taking the first "(" after the anchor returns the signature and every
 * assertion then searches an empty slice -- passing a refusal and failing a
 * requirement, both for the wrong reason. Caught by a control assertion that
 * failed when it should not have.
 */
function blockOf(src, header) {
  assert.ok(header.endsWith("("), `blockOf needs a header ending in "(": ${header}`);
  const at = src.indexOf(header);
  assert.notEqual(at, -1, `anchor not found: ${header}`);
  const open = at + header.length - 1;
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "(") depth++;
    else if (src[i] === ")" && --depth === 0) return src.slice(at, i + 1);
  }
  assert.fail(`unbalanced parens after ${header}`);
}

/** The `{ ... }` body of a function, for the ones that are statements rather than expressions. */
function braceBody(src, header) {
  const at = src.indexOf(header);
  assert.notEqual(at, -1, `anchor not found: ${header}`);
  const open = src.indexOf("{", src.indexOf(")", at));
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(at, i + 1);
  }
  assert.fail(`unbalanced braces after ${header}`);
}

const TO_CLOUD = "private fun BusinessProfile.toCloud() = CloudSettings(";
const MERGE_CLOUD = "internal fun BusinessProfile.mergedWith(cloud: CloudSettings) = copy(";
const MERGE_CREW = "private fun BusinessProfile.mergedWith(crew: CrewSettings) = copy(";

// --------------------------------------------------------------- the plumbing

test("gate_rate is a declared cloud key, on the money struct", () => {
  const cloud = blockOf(read(F.sync), "data class CloudSettings(");
  assert.match(cloud, /@SerialName\("gate_rate"\)\s*val\s+gateRate:\s*Double\?\s*=\s*null/,
    "CloudSettings does not declare gate_rate, so the office box writes a key the phone never reads");
});

test("BusinessProfile carries a company gate rate, defaulting to the same 20.0 the Job does", () => {
  const profile = blockOf(read(F.store), "data class BusinessProfile(");
  assert.match(profile, /val\s+defaultGateRatePerFt:\s*Double\s*=\s*20\.0/,
    "no company-level gate rate on BusinessProfile, so createJob has nothing to carry");
  // The default MATTERS: 20.0 is what Job already defaults to, so a company
  // that has never set a gate rate prices exactly as it does today. A
  // different literal here would silently reprice every new job at the
  // moment this shipped.
  const job = blockOf(read(F.entities), "data class Job(");
  const profileDefault = profile.match(/val\s+defaultGateRatePerFt:\s*Double\s*=\s*([0-9.]+)/)[1];
  const jobDefault = job.match(/val\s+gateRatePerFt:\s*Double\s*=\s*([0-9.]+)/)[1];
  assert.equal(profileDefault, jobDefault,
    "the company default and the Job default disagree, so shipping this repriced every new phone job");
});

test("it survives a restart: a DataStore key, written and read back", () => {
  const store = read(F.store);
  assert.match(store, /val\s+GATE_RATE\s*=\s*doublePreferencesKey\("gate_rate"\)/,
    "no DataStore key, so a pulled gate rate is forgotten when the app closes");
  assert.match(store, /prefs\[Keys\.GATE_RATE\]\s*=\s*profile\.defaultGateRatePerFt/,
    "the gate rate is never written to DataStore");
  assert.match(store, /defaultGateRatePerFt\s*=\s*prefs\[Keys\.GATE_RATE\]\s*\?:\s*20\.0/,
    "the gate rate is never read back out of DataStore");
});

test("the office figure reaches the phone's profile through mergedWith", () => {
  const sync = read(F.sync);
  const merge = blockOf(sync, MERGE_CLOUD);
  assert.match(merge, /defaultGateRatePerFt\s*=\s*cloud\.gateRate\s*\?:\s*defaultGateRatePerFt/,
    "mergedWith does not carry gate_rate, so the declared key decodes and is thrown away");
  // The right-hand side is this phone's own value and never a literal -- the
  // rule mergedWith states about itself. A literal there would invent a
  // number for a company that never chose one.
  assert.doesNotMatch(merge, /defaultGateRatePerFt\s*=\s*cloud\.gateRate\s*\?:\s*[0-9]/,
    "the fallback is a literal, not the local value");
});

test("createJob carries it, so a field-started job gets the company figure", () => {
  const vm = read(F.jobsVm);
  const create = braceBody(vm, "fun newPricedJob(");
  assert.match(create, /gateRatePerFt\s*=\s*defaults\.defaultGateRatePerFt/,
    "createJob still carries no gate rate, so a phone job is priced at the entity default");
  // Control: this really is the function that builds a job out of the
  // company defaults, so the assertion above is anchored in the right place.
  assert.match(create, /laborRatePerFt\s*=\s*defaults\.defaultLaborRatePerFt/,
    "control: createJob no longer carries the labour rate either -- wrong anchor");
});

// ---------------------------------------------------------------- the refusals

test("REFUSAL: a phone does not push the gate rate back, so it cannot overwrite the office", () => {
  const push = blockOf(read(F.sync), TO_CLOUD);
  assert.doesNotMatch(push, /gateRate\s*=/,
    "toCloud pushes the gate rate. The phone has NO screen for a company gate rate, so the only " +
    "value it can ever push is its own default. The Json here sets encodeDefaults = true and " +
    "save_company_settings merges by presence, so one owner phone that pushes before it has pulled " +
    "would overwrite a $450 company figure with 20.0 for every future job.");
  // Control: toCloud really is the push, and it really does carry the other
  // money keys -- so the absence above is a decision about this key and not
  // an empty function or a mis-aimed anchor.
  assert.match(push, /laborRate\s*=\s*defaultLaborRatePerFt/,
    "control: toCloud does not push the labour rate either -- wrong anchor");
});

test("REFUSAL: the crew door has no gate rate, by type and not by a remembered line", () => {
  const sync = read(F.sync);
  const crew = blockOf(sync, "private data class CrewSettings(");
  assert.doesNotMatch(crew, /gate|waste/i,
    "CrewSettings declares a gate field. It is the no-money struct: a crew phone must not learn " +
    "what the company charges for a gate, and keeping that a property of the TYPE is what makes it " +
    "true even if crew_settings() starts returning the key tomorrow.");
  const crewMerge = blockOf(sync, MERGE_CREW);
  assert.doesNotMatch(crewMerge, /GateRate/i,
    "the crew merge carries a gate rate");
  // Control: the crew struct is populated, so "no gate field" is a fact
  // about this struct rather than about an empty one.
  assert.match(crew, /@SerialName\("post_spacing"\)/,
    "control: CrewSettings looks empty -- wrong anchor");
});

// ----------------------------------------------------------- why this is money
// Kept as assertions rather than prose: if the engine stops charging gate feet
// at the job's own rate, the whole reason for the plumbing above is gone and
// somebody should have to come and read this.

test("the engine charges gate feet at the job's own rate -- this is why it is money", () => {
  assert.match(read(F.engine), /gateFeet\s*\*\s*job\.gateRatePerFt/,
    "the engine no longer prices gates off the job's rate, so this test is measuring nothing");
});

test("no stored job is repriced: nothing reads the company default onto an existing job", () => {
  // The peer session asked whether this touches jobs already quoted. It does
  // not, and this is that claim as a check rather than as a sentence: the
  // ONLY place the company default reaches a Job is createJob. JobSync's two
  // merge paths take the cloud's stored value or the local one
  // (JobSync.kt:1857), never the profile, and its nullable fallback is a
  // literal (:2043) -- so no sync, migration or merge can pull today's
  // company figure onto a job that was priced under a different one.
  const writers = [F.sync, KT + "cloud/JobSync.kt", KT + "data/Daos.kt", F.jobsVm]
    .flatMap((p) => read(p).split("\n").map((l, i) => ({ p, i: i + 1, l })))
    .filter(({ l }) => /defaultGateRatePerFt/.test(l));
  const outsideCreateJob = writers.filter(({ p, l }) =>
    !(p === F.jobsVm && /gateRatePerFt\s*=\s*defaults\.defaultGateRatePerFt/.test(l)) &&
    !(p === F.store) &&
    !(p === F.sync && /defaultGateRatePerFt\s*=\s*cloud\.gateRate/.test(l)) &&
    // The settings screen's save: the stored company figure back onto the profile, no job.
    !(p === F.sync && /\.copy\(defaultGateRatePerFt = stored\.defaultGateRatePerFt\)/.test(l)));
  assert.deepEqual(outsideCreateJob.map(({ p, i }) => `${p}:${i}`), [],
    "the company gate rate is read somewhere other than createJob and the merge -- an existing job may be repriced");
});

// -------------------------------------------------------------------- canaries
// Every check above is a regex over source. A regex that cannot fail proves
// nothing, so each one is re-run against a copy of the real source with the
// thing it looks for taken back out, and must fail there.

test("CANARY: each check fails when its line is removed from the real source", () => {
  const cases = [
    ["cloud key", F.sync, /@SerialName\("gate_rate"\) val gateRate: Double\? = null,?/, /@SerialName\("gate_rate"\)/],
    ["profile field", F.store, /val defaultGateRatePerFt: Double = 20\.0,?/, /val\s+defaultGateRatePerFt/],
    ["datastore key", F.store, /val GATE_RATE = doublePreferencesKey\("gate_rate"\)/, /GATE_RATE\s*=\s*doublePreferencesKey/],
    ["merge line", F.sync, /defaultGateRatePerFt = cloud\.gateRate \?: defaultGateRatePerFt,?/, /defaultGateRatePerFt\s*=\s*cloud\.gateRate/],
    ["createJob line", F.jobsVm, /gateRatePerFt = defaults\.defaultGateRatePerFt,?/, /gateRatePerFt\s*=\s*defaults\.defaultGateRatePerFt/],
  ];
  for (const [name, file, remove, look] of cases) {
    const src = read(file);
    assert.match(src, look, `${name}: not present in the real source to begin with`);
    const without = src.replace(remove, "");
    assert.notEqual(without, src, `${name}: the removal matched nothing, so this canary is vacuous`);
    assert.doesNotMatch(without, look, `${name}: the check still passes with the line removed`);
  }
});

test("CANARY: the two refusals fail when the forbidden line is planted", () => {
  const sync = read(F.sync);
  // toCloud: plant the push.
  const pushed = sync.replace(/(private fun BusinessProfile\.toCloud\(\) = CloudSettings\()/,
    "$1\n    gateRate = defaultGateRatePerFt,");
  assert.notEqual(pushed, sync, "the toCloud plant matched nothing");
  assert.match(blockOf(pushed, TO_CLOUD), /gateRate\s*=/,
    "a planted push is not seen, so the refusal above proves nothing");
  // CrewSettings: plant the money field on the no-money struct.
  const crewed = sync.replace(/(private data class CrewSettings\()/,
    "$1\n    @SerialName(\"gate_rate\") val gateRate: Double? = null,");
  assert.notEqual(crewed, sync, "the CrewSettings plant matched nothing");
  assert.match(blockOf(crewed, "private data class CrewSettings("), /gate/i,
    "a planted crew gate field is not seen, so that refusal proves nothing");
});

test("CANARY: comments alone do not satisfy any check", () => {
  // The whole file is comment-stripped before every assertion above. Prove
  // the stripper really removes a line that would otherwise satisfy one.
  const planted = "// @SerialName(\"gate_rate\") val gateRate: Double? = null\n" +
    "/* val defaultGateRatePerFt: Double = 20.0 */\n";
  const stripped = stripKt(planted);
  assert.doesNotMatch(stripped, /@SerialName\("gate_rate"\)/, "a // comment survived stripping");
  assert.doesNotMatch(stripped, /val\s+defaultGateRatePerFt/, "a /* */ comment survived stripping");
  // And the real files do contain prose naming these, so the stripping above
  // is load-bearing rather than theoretical.
  assert.match(raw(F.sync), /gate_rate/,
    "control: SettingsSync names gate_rate nowhere, not even in a comment");
});
