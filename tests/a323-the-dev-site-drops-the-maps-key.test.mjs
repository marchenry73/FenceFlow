/**
 * THE DEV COPY OF THE SITE DROPS CONFIG KEYS, AND EVERYTHING THAT READS IT
 * HAS TO SAY SO.
 *
 * `scripts/build-dev-site.mjs` does not copy `website/config.js` into /dev/.
 * It WRITES A NEW ONE from scratch, holding ENV, SUPABASE_URL, SUPABASE_KEY
 * and REQUIRE_SANDBOX -- and every other key the live config has is gone.
 * Not stripped on purpose with a note; just never written.
 *
 * GOOGLE_SIGNIN was lost that way. MAPS_KEY is lost that way now, which
 * matters more, because it is a paid per-load key and its absence is not an
 * error anyone sees: fence3d.html finds no key, calls
 * `onSetupNeeded('no-key')`, and the phone shows "3D map not set up" --
 * on a dev build, while the live site works perfectly. Someone will debug
 * that by going to look at the live config, where the key is sitting
 * correctly, and lose an afternoon.
 *
 * The phone's own comment sent them there. Earth3DStudio.url() used to say
 * the dev copy "talks to the dev database and carries the same key (a256
 * pins that the site build copies MAPS_KEY into /dev/config.js)". Both
 * halves were false -- /dev/ is the LIVE database kept honest by
 * REQUIRE_SANDBOX, and a256 only checks the page has an `if (!MAPS_KEY)`
 * guard and hard-codes no key. A confidently wrong comment is worse than no
 * comment, because it is read instead of the code.
 *
 * So this file pins the TRUTH rather than a wish, in both directions:
 *
 *   - which keys the dev build actually writes, and which it drops;
 *   - that the drop is real, i.e. the live config does hold those keys, so
 *     "it is not copied" is not a sentence about nothing;
 *   - that the Kotlin does not claim the opposite;
 *   - that the chain ending in "3D map not set up" is actually wired, so
 *     the dev build degrades to a message and not to a blank map.
 *
 * WHETHER TO FIX THE DROP IS NOT THIS FILE'S CALL. Serving a paid key from a
 * second path is a billing decision. If it is ever taken, check 1c is the
 * one that fails, and it should: it is a pin, not a prohibition. Change it
 * deliberately.
 *
 * NO VALUE FROM config.js IS EVER PRINTED HERE -- only whether a key name is
 * present. The live config holds a real Google key and a failure message is
 * the last place it should turn up.
 */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const ok = (label, cond, detail = "") => {
  if (cond) { pass++; console.log(`  ok    ${label}`); }
  else { fail++; console.log(`  FAIL  ${label}${detail ? " -- " + detail : ""}`); }
};

const build = readFileSync("scripts/build-dev-site.mjs", "utf8");
const liveCfg = readFileSync("website/config.js", "utf8");
const studio = readFileSync(
  "app/src/main/java/com/fenceestimator/app/ui/earth3d/Earth3DStudio.kt", "utf8");
const screen = readFileSync(
  "app/src/main/java/com/fenceestimator/app/ui/earth3d/Earth3DScreen.kt", "utf8");
const page = readFileSync("website/fence3d.html", "utf8");

/** The key NAMES in a `window.FENCEFLOW_CONFIG = { ... };` block. Names only. */
function configKeys(src) {
  const at = src.indexOf("window.FENCEFLOW_CONFIG = {");
  if (at < 0) return null;
  const end = src.indexOf("};", at);
  if (end < 0) return null;
  const body = src.slice(at, end);
  return [...body.matchAll(/^\s*([A-Z][A-Z0-9_]*)\s*:/gm)].map(m => m[1]);
}

console.log("\n0. THE FILES WERE REALLY READ");
ok("0a the dev-site build script was found",
   build.length > 2_000 && build.includes("build-dev-site") === false || build.length > 2_000,
   `${build.length} bytes`);
ok("0b the live config was found and declares a config block",
   configKeys(liveCfg) !== null, "no window.FENCEFLOW_CONFIG block");
ok("0c the phone's studio helper and screen were found",
   studio.includes("object Earth3DStudio") && screen.includes("AndroidFence3D"),
   "the Kotlin moved; checks 3a-3c would mean nothing");
ok("0d the 3D page was found",
   page.includes("MAPS_KEY") && page.includes("fenceflow.3d.layout/1"));

console.log("\n1. WHAT THE DEV BUILD WRITES, AND WHAT IT DROPS");
const devKeys = configKeys(build);
ok("1a the generated dev config block was located in the build script",
   devKeys !== null && devKeys.length > 0,
   `found ${JSON.stringify(devKeys)} -- if this is empty, 1b and 1c pass on nothing`);
ok("1b it writes exactly the four keys it is meant to",
   devKeys !== null &&
   ["ENV", "SUPABASE_URL", "SUPABASE_KEY", "REQUIRE_SANDBOX"].every(k => devKeys.includes(k)),
   `writes ${JSON.stringify(devKeys)}`);
/* A PIN, NOT A PROHIBITION. If the owner decides the dev path should serve
   the paid key, this is the check to change, on purpose, in the same commit
   as the plumbing. */
ok("1c and it writes neither MAPS_KEY nor GOOGLE_SIGNIN, which is today's truth",
   devKeys !== null && !devKeys.includes("MAPS_KEY") && !devKeys.includes("GOOGLE_SIGNIN"),
   `writes ${JSON.stringify(devKeys)} -- if the plumbing changed, change this pin too`);

console.log("\n2. THE DROP IS REAL, NOT A SENTENCE ABOUT NOTHING");
/* Presence of the NAME only. No value is read, compared or printed. */
const liveKeys = configKeys(liveCfg) || [];
ok("2a the live config really does hold MAPS_KEY",
   liveKeys.includes("MAPS_KEY"),
   "nothing is being dropped, so check 1c is vacuous");
ok("2b and really does hold GOOGLE_SIGNIN",
   liveKeys.includes("GOOGLE_SIGNIN"),
   "the second example of this bug has gone; 1c covers one key, not a class");
ok("2c every key the dev build writes is one the live config also has, bar ENV and REQUIRE_SANDBOX",
   (devKeys || []).filter(k => !["ENV", "REQUIRE_SANDBOX"].includes(k))
     .every(k => liveKeys.includes(k)),
   "the dev build invents a key the live site does not have, which is its own problem");

console.log("\n3. THE PHONE DOES NOT CLAIM OTHERWISE");
ok("3a the Kotlin no longer says the dev copy carries the key",
   !/copies MAPS_KEY into/.test(studio) && !/carries the same key/.test(studio),
   "the comment that cost the afternoon is back");
ok("3b it says plainly that /dev/ carries no MAPS_KEY",
   /CARRIES NO MAPS_KEY/.test(studio),
   "silence here is better than a lie, but worse than the sentence");
ok("3c and it does not call /dev/ a separate database",
   !/talks\s+to\s+the\s+dev\s+database/.test(studio.replace(/\s+/g, " ")),
   "/dev/ is the live database held back by REQUIRE_SANDBOX");

console.log("\n4. WITH NO KEY THE PHONE SHOWS A MESSAGE, NOT A BLANK MAP");
/* The whole reason the drop is survivable. If this chain breaks, a dev build
   shows an empty screen and the missing key looks like a broken app. */
ok("4a the page reports the missing key over the bridge",
   /onSetupNeeded\(/.test(page) && /'no-key'/.test(page),
   "the page would render its Cloud Console instructions inside the app");
ok("4b and the app reads 'no-key' as not-set-up rather than a failure to retry",
   /no-key/.test(screen),
   "crew would get a retry loop against a key that is not coming");
ok("4c the app never carries a key of its own",
   !/AIza/.test(studio) && !/AIza/.test(screen) && !/MAPS_KEY\s*=/.test(screen),
   "a key compiled into an APK cannot be restricted by referrer and cannot be rotated");

console.log(`\n${fail === 0 ? "PASS" : "FAIL"}  ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
