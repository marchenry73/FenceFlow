/* THE AMBER FIGURE AND THE WARNING HAVE TO MEAN THE SAME THING.
 *
 * The estimate screen shows three headline figures -- Customer Price,
 * Materials, Kept Profit -- and turns the kept figure amber when the margin is
 * thin. Separately, EstimateEngine raises warn_low_kept ("Only 12% of this
 * price stays with you after materials") when the margin is thin.
 *
 * "Thin" was written down TWICE, as two independent literals:
 *
 *   EstimateEngine.kt     private const val LOW_KEPT_THRESHOLD_PERCENT = 35.0
 *   EstimateScreen.kt     val thin = keptPct < 35.0
 *
 * and the arithmetic behind each -- price less tax, less materials, as a
 * percentage -- was transcribed twice with them. They agreed by coincidence,
 * and nothing compared them. Move either and the two halves of one judgement
 * disagree: the figure goes amber with no warning to explain it, or the
 * warning appears beside a figure printed in the ordinary colour as though
 * nothing were wrong. On a screen whose whole job is telling somebody whether
 * a job is worth taking, that is the readout contradicting itself.
 *
 * It mattered now because the sticky money strip needed the same judgement and
 * would have made it a THIRD copy.
 *
 * Both now live in JobMoney, which is where this project keeps the money rules
 * it holds to tests, and the engine's warning asks it as well.
 *
 * WHY THIS IS NOT A == A. Unifying two transcriptions can turn the test that
 * compared them into a tautology -- this project has that lesson written down
 * in a226 ("agreement is not correctness") and in a61's corner post figures.
 * So this file does two separate things: it checks the number is written in
 * only ONE place, AND it pins that number as an absolute figure against the
 * owner's own rule. Breaking the constant fails the second check even though
 * the first still passes.
 *
 * THE OWNER'S RULE: under 35% of the price left after materials is thin, and
 * he is told so. That figure is his, not the code's, which is why it is
 * restated here rather than read out of the source.
 *
 *   node --test tests/a241-one-thin-margin-threshold.test.mjs
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve, join } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const APP = join(ROOT, "app/src/main/java/com/fenceestimator/app");
const read = (p) => readFileSync(join(APP, p), "utf8").split("\r\n").join("\n");

/** Comments stripped: a rule named only in prose must not satisfy a check. */
const code = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const ENGINE = "estimate/EstimateEngine.kt";
const SCREEN = "ui/estimate/EstimateScreen.kt";
const MONEY = "estimate/JobMoney.kt";

test("the thin-margin threshold is written down exactly once", () => {
  // EVERY side of the judgement must reach the one constant -- the engine that
  // raises the warning as much as the screen that colours the figure. The
  // engine is included deliberately: leaving the number there and reading it
  // from the screen would still be one number, but the arithmetic around it
  // would stay duplicated, and it was the arithmetic that drifted.
  const offenders = [];
  for (const rel of [SCREEN, ENGINE]) {
    const src = code(read(rel));
    // A bare 35 used as a percentage comparison. Narrow on purpose: this looks
    // for the literal that was duplicated, not for every 35 in the file.
    const bare = src.match(/[<>]\s*35(\.0)?\b/g);
    if (bare) offenders.push(rel + ": " + bare.join(", "));
  }
  assert.deepEqual(
    offenders,
    [],
    "these carry their own thin-margin number instead of reading the one " +
      "constant, so the amber figure and warn_low_kept can disagree: " +
      offenders.join("; "),
  );
});

test("and the one place it is written says 35, which is the owner's figure", () => {
  // Pinned as an ABSOLUTE number against his stated rule, so routing every
  // side through one definition cannot make this file vacuous. If the rule
  // itself ever changes, this line is the one to change, deliberately.
  const src = code(read(MONEY));
  assert.match(
    src,
    /LOW_KEPT_THRESHOLD_PERCENT\s*=\s*35\.0/,
    "the thin-margin threshold is no longer 35% in JobMoney -- if that is " +
      "deliberate, the owner's rule changed and this test should change with it",
  );
});

test("the thinness judgement itself is in one place too", () => {
  const money = code(read(MONEY));
  assert.match(
    money,
    /percent\s*<\s*LOW_KEPT_THRESHOLD_PERCENT/,
    "JobMoney no longer decides thinness against the shared threshold",
  );
});

test("the warning and the colour both ask that one rule", () => {
  // The engine raises warn_low_kept; the screen colours the figure. Two halves
  // of one judgement, so they ask the same function rather than agreeing by
  // coincidence.
  const engine = code(read(ENGINE));
  assert.match(
    engine,
    /JobMoney\.keptMargin\s*\(/,
    "the low-margin warning works the figure out itself again",
  );
  const screen = code(read(SCREEN));
  assert.match(
    screen,
    /JobMoney\.keptMargin\s*\(/,
    "the estimate screen works the kept figure out itself again",
  );
});

test("POSITIVE CONTROL: the scan can fail", () => {
  const pattern = /[<>]\s*35(\.0)?\b/;
  // A file that does carry its own number is caught.
  assert.ok(
    pattern.test("val thin = keptPct < 35.0"),
    "the pattern no longer matches the literal it was written for",
  );
  // And a file that reaches the constant is not.
  assert.ok(
    !pattern.test("val thin = percent < LOW_KEPT_THRESHOLD_PERCENT"),
    "the pattern flags a file that correctly reads the constant",
  );
});
