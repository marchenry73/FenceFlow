import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/**
 * EVERY SETTINGS SECTION SAYS WHETHER IT LIVES ON THIS PHONE OR IN THE
 * COMPANY ACCOUNT -- AND THE ANSWER AGREES WITH WHAT ACTUALLY SYNCS.
 *
 * Settings is two kinds of thing wearing one coat. Business name, tax rate,
 * labour rate, the tools list and the order template follow the COMPANY: save
 * them and a second phone or a reinstall gets them. Theme, language,
 * auto-lock, biometric unlock and which cards the home screen shows belong to
 * the HANDSET and are deliberately never pushed -- SettingsSync's own header
 * says so of theme and language, and the sync has no field for the other
 * three at all.
 *
 * Nothing on screen said which was which. So changing the theme on the
 * owner's phone and finding the foreman's unchanged looks like broken sync,
 * and setting a tax rate on one phone and expecting it to stay put is the
 * same confusion in the other direction -- on the figures that price work.
 *
 * WHAT THIS GUARDS, and the second check is the one with the teeth:
 *
 *   1. Every SectionCard in either settings screen either declares a scope or
 *      is named in EXEMPT with a reason. A new section cannot be added
 *      silently without saying where its contents go.
 *
 *   2. The declared scope AGREES WITH SettingsSync. A section marked
 *      THIS_PHONE must not have its fields in CloudSettings, and a section
 *      marked COMPANY must. This is what stops the badge becoming decoration:
 *      add themeMode to CloudSettings and check 2 goes red, because the
 *      screen would now be promising something the sync no longer does.
 *
 * Check 2 is NOT a comparison of two copies of one list. CloudSettings is the
 * serialized shape that goes over the wire and the badges are a claim made to
 * a person; pinning the names on both sides is the only thing that makes the
 * claim falsifiable.
 *
 * WHAT WAS WATCHED FAILING, AND WHAT WAS NOT. Check 1 went red against the
 * code as it stood and named all thirteen sections that hold a setting and
 * said nothing about where it goes. That is the fix.
 *
 * The scope-versus-sync checks (3, 4, 7) were GREEN before the badges
 * existed, because they describe what the sync already does -- so they are
 * not evidence for this change and are not counted as such. They were instead
 * shown to be falsifiable by mutating the sync and watching them break:
 *
 *   - adding `@SerialName("theme_mode") val themeMode` to CloudSettings
 *       -> check 3 red, naming themeMode, and check 7 red alongside it
 *   - deleting `toolsList` from CloudSettings (and from CloudSettings only --
 *     CrewSettings declares a byte-identical line, so the mutation had to be
 *     made inside the sliced block rather than by matching the text)
 *       -> check 4 red, naming toolsList
 *
 * SettingsSync.kt was restored byte-identical afterwards.
 *
 * A NOTE ON THE SCAN ITSELF, which nearly made all of this worthless: see
 * `code()` below. The first draft of this file silently missed a section.
 */

const ROOT = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), "utf8");

const SETTINGS = "app/src/main/java/com/fenceestimator/app/ui/settings/SettingsScreen.kt";
const PERSONAL = "app/src/main/java/com/fenceestimator/app/ui/settings/PersonalSettingsScreen.kt";
const SYNC = "app/src/main/java/com/fenceestimator/app/cloud/SettingsSync.kt";

/**
 * Kotlin with comments taken out, so prose cannot satisfy a match.
 *
 * STRING LITERALS ARE BLANKED FIRST, and that is not tidiness. This file's
 * first draft stripped comments straight away, and SettingsScreen.kt contains
 * `arrayOf("*" + "/" + "*")` -- the MIME wildcard for the restore picker. The
 * slash-star inside that literal opens a comment as far as the stripper is
 * concerned, so everything from there to the next star-slash vanished, taking
 * the Help section with it. The scan reported 15 sections instead of 16, and
 * only the staleness check below noticed the missing one.
 *
 * A scan that silently stops early is the worst kind of green, so the
 * literals go first. Any guard in this directory that stems from the same
 * `code()` idiom reads a file with a MIME wildcard in it at the same risk.
 */
function code(src) {
  return src
    .replace(/"(?:\\.|[^"\\\n])*"/g, '""')
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");
}

/**
 * Sections that carry no setting at all, and so have nothing to place.
 * A reason each, because "no badge" is otherwise indistinguishable from
 * "nobody got round to it".
 */
const EXEMPT = {
  "SettingsScreen.kt#settings_account_team":
    "navigation, not a setting -- buttons through to Account, Admin and Crew, " +
    "each of which is a screen of its own with its own scope",
  "SettingsScreen.kt#set_crew_view":
    "holds no control at all any more: one line of text saying who may clock " +
    "in is now decided per person in Crew. A scope badge would imply there " +
    "is something here to save",
  "SettingsScreen.kt#set_export_title":
    "an action, not a setting -- it writes a file from data that already " +
    "exists and stores no preference",
  "SettingsScreen.kt#settings_backup":
    "an action, not a setting",
  "SettingsScreen.kt#settings_help_feedback":
    "links out to help; stores nothing",
  "PersonalSettingsScreen.kt#pset_account_title":
    "sign in and out. Not a preference, and its scope is the account itself",
  "PersonalSettingsScreen.kt#settings_help_feedback":
    "links out to help; stores nothing",
};

/** Every `SectionCard(stringResource(R.string.NAME)` in a file. */
function sectionsOf(path) {
  const src = code(read(path));
  const out = [];
  const re = /SectionCard\(\s*(?:title\s*=\s*)?stringResource\(R\.string\.([A-Za-z0-9_]+)\)/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    // The call's arguments run to the lambda that opens its content.
    const tail = src.slice(m.index, src.indexOf(") {", m.index) + 3);
    out.push({ name: m[1], args: tail });
  }
  return out;
}

const FILES = [
  [SETTINGS, "SettingsScreen.kt"],
  [PERSONAL, "PersonalSettingsScreen.kt"],
];

// =================================================================== 1 ======

test("every settings section declares a scope, or is exempt with a reason", () => {
  const silent = [];
  for (const [path, label] of FILES) {
    for (const s of sectionsOf(path)) {
      const key = `${label}#${s.name}`;
      if (EXEMPT[key]) continue;
      if (!/scope\s*=\s*SettingScope\./.test(s.args)) silent.push(key);
    }
  }
  assert.deepEqual(
    silent,
    [],
    "these settings sections do not say whether they live on this phone or " +
      "in the company account. Pass scope =, or add the section to EXEMPT " +
      "with a reason: " +
      silent.join(", "),
  );
});

test("both screens were actually scanned", () => {
  // A regex that quietly stops matching turns check 1 into a test of nothing.
  for (const [path, label] of FILES) {
    const found = sectionsOf(path).length;
    assert.ok(
      found >= 4,
      `${label}: found only ${found} SectionCard calls, so the scan is broken`,
    );
  }
  assert.equal(sectionsOf(SETTINGS).length, 16, "SettingsScreen's section count");
  assert.equal(sectionsOf(PERSONAL).length, 4, "PersonalSettingsScreen's section count");
});

// =================================================================== 2 ======

/**
 * The fields behind each scoped section, by the name they carry in
 * BusinessProfile -- which is also the name CloudSettings uses when it
 * carries them. Written out rather than derived: the point is to state
 * independently what each badge is promising.
 */
const THIS_PHONE_FIELDS = [
  "themeMode",
  "language",
  "autoLockMinutes",
  "biometricUnlockEnabled",
  "homeCardsCsv",
  // The costliest one to get wrong. company_settings carries the business
  // name and the money numbers but has no contract-terms field, so the words
  // typed into that box stay on the handset. Badge it Company and somebody
  // types their terms on the office phone, assumes every phone has them, and
  // a contract goes out from the second phone with the shipped placeholder
  // wording still in it.
  "contractTerms",
];

const COMPANY_FIELDS = [
  "businessName",
  "ownerName",
  "licenseNumber",
  "taxRate",
  "markup",
  "laborRate",
  "minJobCharge",
  "postSpacing",
  "panelWidth",
  "panelHeight",
  "toolsList",
  "orderTemplate",
  "reviewTemplate",
  "feetPerDay",
];

/** The field names CloudSettings declares -- what actually crosses the wire. */
function cloudFields() {
  const src = read(SYNC);
  const at = src.indexOf("data class CloudSettings(");
  assert.ok(at > 0, "CloudSettings moved; this guard cannot read the sync");
  const body = src.slice(at, src.indexOf("\n)", at));
  return new Set([...body.matchAll(/val\s+([A-Za-z0-9_]+)/g)].map((m) => m[1]));
}

test("nothing a section calls This Phone is secretly synced", () => {
  const cloud = cloudFields();
  const leaked = THIS_PHONE_FIELDS.filter((f) => cloud.has(f));
  assert.deepEqual(
    leaked,
    [],
    "these are badged as living on this phone but CloudSettings carries them, " +
      "so the badge now lies to the owner: " + leaked.join(", "),
  );
});

test("everything a section calls Company really does sync", () => {
  const cloud = cloudFields();
  const missing = COMPANY_FIELDS.filter((f) => !cloud.has(f));
  assert.deepEqual(
    missing,
    [],
    "these are badged as following the company but CloudSettings does not " +
      "carry them, so saving them on one phone leaves every other phone " +
      "behind while the badge says otherwise: " + missing.join(", "),
  );
});

test("the sync still says in words that theme and language are not company settings", () => {
  // The prose and the field list have to agree too: a future edit that adds
  // theme to CloudSettings while leaving this paragraph in place would leave
  // the file arguing with itself.
  const src = read(SYNC);
  assert.match(
    src,
    /Theme, language, and the Square access token are deliberately NOT here/,
    "SettingsSync's statement about what it does not carry has moved or gone",
  );
});

// ============================================================== controls =====

test("POSITIVE CONTROL: the scope scan can fail", () => {
  // The same matcher against a section that deliberately has no scope: if
  // this finds one, the regex is matching something other than what it says.
  const fake = 'SectionCard(stringResource(R.string.made_up_section), icon = X) {';
  assert.equal(/scope\s*=\s*SettingScope\./.test(fake), false);
  const real = 'SectionCard(stringResource(R.string.x), scope = SettingScope.COMPANY) {';
  assert.equal(/scope\s*=\s*SettingScope\./.test(real), true);
});

test("POSITIVE CONTROL: the CloudSettings reader finds real fields", () => {
  const cloud = cloudFields();
  assert.ok(cloud.has("taxRate"), "taxRate should be in the synced set");
  assert.ok(cloud.size >= 15, `only ${cloud.size} synced fields found`);
  assert.equal(cloud.has("themeMode"), false, "themeMode must not sync");
});

test("no exemption has gone stale", () => {
  const live = new Set();
  for (const [path, label] of FILES) {
    for (const s of sectionsOf(path)) live.add(`${label}#${s.name}`);
  }
  const gone = Object.keys(EXEMPT).filter((k) => !live.has(k));
  assert.deepEqual(
    gone,
    [],
    "these are exempt from saying where they live but no longer exist, so " +
      "the exemption is covering nothing: " + gone.join(", "),
  );
});
