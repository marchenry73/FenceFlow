/**
 * THE JOB DETAIL SCREEN, WHICH IS NO LONGER ONE FILE.
 *
 * ## What happened
 *
 * Until 5 Dec 2026 `JobDetailScreen.kt` was ~6,100 lines and nine tests in
 * this suite read it by path and sliced it by symbol name. The app branch
 * split it -- correctly -- into `JobDetailBuildSections.kt`,
 * `JobDetailCards.kt`, `JobDetailMoneySections.kt`, `JobDetailMoreSections.kt`,
 * `JobDetailQuoteSections.kt` and `JobDetailTabs.kt`, leaving 2,024 lines
 * behind. Its own Gradle gates stayed green, because Kotlin does not care
 * which file a composable lives in.
 *
 * Every one of those nine tests went red, and not with a useful message:
 * "the deposit field is gone, so this test proves nothing". The code was
 * fine. The guards were pinned to a filename.
 *
 * The dangerous half is the one that did NOT happen here but easily could.
 * A guard whose check is "this region must NOT contain X" passes
 * TRIUMPHANTLY once its anchor stops matching, because the region it slices
 * is then empty. A refactor that moves code and a fix that deletes it look
 * identical to such a check, and only one of them is safe.
 *
 * ## What this gives back
 *
 * `screenSource()` is what `readFileSync(JobDetailScreen.kt)` used to mean:
 * the whole screen, as one string. Two deliberate choices in it --
 *
 *  1. THE FILE LIST IS DISCOVERED, NOT WRITTEN DOWN. It is every
 *     `JobDetail*.kt` in the jobs package except the ViewModel (which is not
 *     the screen, and which tests read separately). A list spelled out here
 *     would be exactly the thing that just broke, one split later.
 *
 *  2. THE PARTS ARE SEPARATED BY A SYNTHETIC TOP-LEVEL `fun`. Several of
 *     these tests slice "from this composable to the next top-level fun".
 *     Joined with a bare newline, such a slice would run off the end of one
 *     file and swallow the start of the next, and a check scoped to a region
 *     would quietly be reading a region twice its size. The boundary marker
 *     terminates those slices at the file edge, where they used to end at the
 *     end of the file.
 *
 * `fileDefining()` is for a test that genuinely means one file -- it throws
 * if a symbol is defined nowhere or in two places, so an ambiguous split is
 * loud rather than arbitrary.
 */
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/* Resolved against THIS file, never the working directory: every test that
   used to read the screen did the same, and the runner is not the only thing
   that runs them. */
export const JOBS_DIR = fileURLToPath(
  new URL("../app/src/main/java/com/fenceestimator/app/ui/jobs", import.meta.url)
);

/** Every file the job-detail screen is currently split across. */
export function screenFiles() {
  const found = readdirSync(JOBS_DIR)
    .filter((f) => /^JobDetail.*\.kt$/.test(f) && f !== "JobDetailViewModel.kt")
    .sort();
  if (found.length === 0) {
    throw new Error(
      `no JobDetail*.kt under ${JOBS_DIR} -- the screen was renamed, and every ` +
      `check that reads it is now reading nothing`
    );
  }
  return found;
}

/**
 * The whole screen as one string, with file boundaries that read as the end
 * of a top-level declaration. Prefixed with the file name in a comment so a
 * failure message can say where it was looking.
 */
export function screenSource() {
  return screenFiles()
    .map((f) =>
      `// ===== ${f} =====\n` +
      readFileSync(`${JOBS_DIR}/${f}`, "utf8").replace(/\r\n/g, "\n") +
      `\n\nfun __endOf_${f.replace(/\W/g, "_")}__() {}\n`
    )
    .join("\n");
}

/** One named file of the jobs package, line endings normalised. */
export function jobsFile(name) {
  return readFileSync(`${JOBS_DIR}/${name}`, "utf8").replace(/\r\n/g, "\n");
}

/**
 * The source of the single file defining `fun <symbol>(`, for a check that is
 * genuinely about one file. Throws on none and on more than one: a symbol
 * that has become ambiguous is a question for a person, not something to
 * resolve by picking the first match.
 */
export function fileDefining(symbol) {
  const hits = screenFiles().filter((f) => jobsFile(f).includes(`fun ${symbol}(`));
  if (hits.length !== 1) {
    throw new Error(
      `expected exactly one file defining ${symbol}, found ${hits.length}` +
      (hits.length ? `: ${hits.join(", ")}` : ` among ${screenFiles().join(", ")}`)
    );
  }
  return { file: hits[0], src: jobsFile(hits[0]) };
}

/* ------------------------------------------------------------------------
   DECLARATIONS, WHATEVER THEIR VISIBILITY.

   The same split that moved these composables also had to widen them: a
   `private fun` cannot be called from the file next door, so the six new
   files are full of `internal fun`. Every check anchored on the literal
   "private fun X(" therefore matched nothing -- the quiet half of this
   failure, per the warning at the top of this file.

   These three take the modifier out of the anchor, so the next visibility
   change is not a test failure either.
   --------------------------------------------------------------------- */

const DECL_HEAD = "(?:^|\\n)(?:private |internal |public )?fun ";

/** Index of the top-level declaration of `name`, or -1. */
export function declIndex(src, name, from = 0) {
  const re = new RegExp(DECL_HEAD + name + "\\(", "g");
  re.lastIndex = from;
  const m = re.exec(src);
  if (!m) return -1;
  return m.index + (m[0][0] === "\n" ? 1 : 0);
}

/** How many times `name` is declared at top level. */
export function declCount(src, name) {
  return (src.match(new RegExp(DECL_HEAD + name + "\\(", "g")) || []).length;
}

/** Index of the next top-level `fun` at or after `from`, or -1. */
export function nextDeclIndex(src, from = 0) {
  const re = /\n(?:private |internal |public )?fun /g;
  re.lastIndex = from;
  const m = re.exec(src);
  return m ? m.index : -1;
}
