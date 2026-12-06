package com.fenceestimator.app.estimate

import com.fenceestimator.app.cloud.SessionState
import com.fenceestimator.app.cloud.UserRole
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * A SPEC CHANGE RE-PRICES AT ONCE, AND ONLY FOR SOMEONE WHO MAY RE-PRICE.
 *
 * Two halves, and they are not the same kind of check.
 *
 * **The timing half was already true when this file was written.** Post
 * spacing, panel width, panel height, the waste allowance, a typed length and
 * "make the drawing match N ft" all re-price the moment they change -- they
 * were wired up in four earlier waves, each for its own reported bug, and the
 * comments on those functions tell the story. Nothing here was watched going
 * red against code that lacked it, and that is said plainly rather than
 * counted as a catch: these checks are a fence around work already done, so
 * the next person to touch one of those functions cannot quietly drop the
 * re-pricing and leave the readout and the price disagreeing again. Their
 * teeth are shown from the other direction instead, by the test named
 * `the re-pricing call is what these checks are reading`, which deletes the
 * call out of the real extracted function body and re-runs the same predicate
 * against it.
 *
 * **The permission half was not true, and was watched failing.** The estimate
 * route is guarded by `session.canSeeMoney` alone (MainActivity, Routes.ESTIMATE)
 * and the screen's own `editable` is `!session.isGuestDemo`, while
 * [TakeoffRefresher.mayReprice] is `canSeeMoney && canEditJobs`. An ACCOUNTANT
 * holds SEE_MONEY and not EDIT_JOBS -- "Invoices, payments, expenses and
 * reports. Can't change jobs." -- so they walked through both gates and could
 * tap a waste chip, type a length over a side, or press "match drawing to
 * N ft", which rewrites the SCALE OF THE WHOLE PLAN and re-prices every side
 * of the job.
 *
 * That is the first rule in [TakeoffRefresher]'s own documentation, with its
 * own recorded incident (161 quantity flips, 2026-09-17..21) and the
 * accountant named in it. Two functions in EstimateViewModel already asked it
 * -- `seedDepositIfUnset` and `followPriceAgain` -- and the five that actually
 * re-price never did, which is what makes this an oversight rather than a
 * decision.
 *
 * WHY SOURCE TEXT AND NOT A VIEW MODEL. `GuestReadOnlyTest` sets out at
 * length why none of these view models can be constructed in this module:
 * `Repository` wraps a Room database with no off-device `_Impl`, every one of
 * them opens with an eager `stateIn(viewModelScope, ...)` in the class body,
 * and the module's test dependencies are `junit:junit:4.13.2` and nothing
 * else -- no coroutines-test, no Robolectric. So the guard is pinned as
 * source text, the same idiom `GuestReadOnlyTest` and `CrewAccessUiGatesTest`
 * use, each with its own copy of the helpers. [SessionState] itself is a plain
 * data class and IS constructible, so the boolean the guards read is checked
 * for real.
 *
 * COMMENTS ARE STRIPPED BEFORE ANY MATCH. These functions carry long comments
 * that name the very functions being looked for, so a check reading the whole
 * body would pass on a sentence about the code instead of the code. This repo
 * has already shipped one check that did exactly that (commit 2e15a325, "A
 * money check that was reading a sentence instead of the code"), so [codeOf]
 * removes comments first and every assertion below reads only code.
 */
class RepriceOnSpecChangeTest {

    // =====================================================================
    // Reading source off disk, and reading only the CODE of it.
    // =====================================================================

    private fun src(rel: String): String {
        val bases = listOf(
            File("src/main/java/com/fenceestimator/app"),
            File("app/src/main/java/com/fenceestimator/app")
        )
        val base = bases.firstOrNull { it.isDirectory }
            ?: error("could not locate sources from ${File(".").absolutePath}")
        val f = File(base, rel)
        check(f.isFile) { "no such source: ${f.absolutePath}" }
        // This worktree is CRLF and the committed blobs are LF. A text check
        // must not depend on which one it got.
        return f.readText().replace("\r\n", "\n")
    }

    /**
     * [text] with comments removed, so a match means code and not prose.
     *
     * Line comments and block comments both, and a `"` string is stepped over
     * so a `//` inside one is not mistaken for the start of a comment.
     */
    private fun codeOf(text: String): String {
        val out = StringBuilder()
        var i = 0
        while (i < text.length) {
            val c = text[i]
            when {
                c == '/' && i + 1 < text.length && text[i + 1] == '/' -> {
                    while (i < text.length && text[i] != '\n') i++
                }
                c == '/' && i + 1 < text.length && text[i + 1] == '*' -> {
                    i += 2
                    while (i + 1 < text.length && !(text[i] == '*' && text[i + 1] == '/')) i++
                    i += 2
                }
                c == '"' -> {
                    out.append(c); i++
                    while (i < text.length && text[i] != '"') {
                        if (text[i] == '\\') { out.append(text[i]); i++ }
                        if (i < text.length) { out.append(text[i]); i++ }
                    }
                    if (i < text.length) { out.append(text[i]); i++ }
                }
                else -> { out.append(c); i++ }
            }
        }
        return out.toString()
    }

    /** Where the [openChar] at [openIndex] is closed, tracking depth. -1 if unbalanced. */
    private fun matchingClose(text: String, openIndex: Int, openChar: Char, closeChar: Char): Int {
        var depth = 0
        var i = openIndex
        while (i < text.length) {
            when (text[i]) {
                openChar -> depth++
                closeChar -> { depth--; if (depth == 0) return i }
            }
            i++
        }
        return -1
    }

    /**
     * A named function's own text, `fun` keyword to closing brace.
     *
     * The parameter list's matching `)` is found first and the body's `{` only
     * looked for after it -- a default-value lambda in the parameter list puts
     * a `{}` well short of the real body, which is the trap
     * `GuestReadOnlyTest.functionBody` documents having hit.
     *
     * Raises, naming what it could not find, rather than returning a guess: a
     * probe that cannot read the code must say so instead of reporting a
     * verdict that happens to be wrong.
     */
    private fun functionBody(text: String, name: String): String {
        val sig = Regex("""(private |internal |protected )?(suspend )?fun\s+${Regex.escape(name)}\s*\(""")
        val m = sig.find(text)
            ?: error("the function I was checking is gone or was renamed: $name")
        val parenOpen = m.range.last
        val parenClose = matchingClose(text, parenOpen, '(', ')')
        if (parenClose < 0) error("unbalanced parens in the signature of $name")
        val braceOpen = text.indexOf('{', parenClose)
        if (braceOpen < 0) error("no body follows the signature of $name")
        val braceClose = matchingClose(text, braceOpen, '{', '}')
        if (braceClose < 0) error("unbalanced braces in the body of $name")
        return text.substring(m.range.first, braceClose + 1)
    }

    /**
     * A call's own argument list, `Name(` to its matching `)`.
     *
     * Used for the two composable call sites, so "what is this control handed"
     * is read off the arguments rather than off a line number.
     */
    private fun callArgs(text: String, callee: String): String {
        val at = text.indexOf("$callee(")
        if (at < 0) error("the call I was checking is gone or was renamed: $callee(")
        val parenOpen = at + callee.length
        val parenClose = matchingClose(text, parenOpen, '(', ')')
        if (parenClose < 0) error("unbalanced parens in the call to $callee")
        return text.substring(parenOpen, parenClose + 1)
    }

    private fun count(text: String, needle: String): Int {
        var c = 0
        var i = 0
        while (true) {
            i = text.indexOf(needle, i)
            if (i < 0) return c
            c++
            i += needle.length
        }
    }

    // =====================================================================
    // Half one: the change re-prices at once.
    // =====================================================================

    /**
     * One thing a contractor can change, where the change is written, and the
     * re-pricing it has to reach.
     *
     * `mustCall` is deliberately the CALL and not a comment or a name: see the
     * class doc on [codeOf].
     */
    private data class Wiring(
        val what: String,
        val file: String,
        val function: String,
        val mustCall: String,
    )

    private val wirings = listOf(
        // Post spacing, panel width and panel height are all written through
        // this one function, and TakeoffRefresher.pricingSignature -- the
        // whole row minus identity, clock, label and sort order -- is what
        // decides whether the change was a priced one. So this single check
        // covers all three of the brief's spec fields, and any future one.
        Wiring(
            "post spacing, panel width and panel height, on the side editor",
            "ui/runs/RunEditViewModel.kt", "update", "TakeoffRefresher.refreshRun("
        ),
        Wiring(
            "the waste allowance, which lives on the job and so moves every side",
            "ui/estimate/EstimateViewModel.kt", "setWastePercent", "regenerateAll()"
        ),
        Wiring(
            "make the drawing match a measured length, which is the whole plan's scale",
            "ui/estimate/EstimateViewModel.kt", "recalibrateFromRun", "regenerateAll()"
        ),
        Wiring(
            "a typed length on one side",
            "ui/estimate/EstimateViewModel.kt", "setManualFeet", "regenerateSuggested("
        ),
        Wiring(
            "calibrating by two taps on the drawing screen",
            "ui/survey/SurveyViewModel.kt", "applyCalibration", "repriceAfterScaleChange()"
        ),
    )

    /** The predicate both the check below and its teeth check run. */
    private fun reprices(body: String, mustCall: String): Boolean =
        codeOf(body).contains(mustCall)

    @Test
    fun `changing what a fence is made of re-prices it there and then`() {
        wirings.forEach { w ->
            val body = functionBody(src(w.file), w.function)
            assertTrue(
                "${w.what}: ${w.function} in ${w.file} no longer reaches ${w.mustCall} -- " +
                    "the readout moves and the price does not, which is the bug this was fixed for",
                reprices(body, w.mustCall)
            )
        }
    }

    /**
     * THE TEETH for the check above, which could not be watched failing
     * because the wiring was already there.
     *
     * The call is deleted out of the REAL extracted body and the same
     * predicate re-run, which proves two things the check alone does not: the
     * call is genuinely present as code rather than matched out of a comment,
     * and the predicate keys on it rather than passing for some other reason.
     */
    @Test
    fun `the re-pricing call is what these checks are reading`() {
        wirings.forEach { w ->
            val body = functionBody(src(w.file), w.function)
            val code = codeOf(body)
            assertEquals(
                "${w.what}: ${w.mustCall} should appear exactly once in ${w.function}'s code",
                1, count(code, w.mustCall)
            )
            val withoutIt = body.replace(w.mustCall, "/* deleted by the teeth check */")
            assertFalse(
                "${w.what}: the check still passes with ${w.mustCall} deleted, so it is not reading it",
                reprices(withoutIt, w.mustCall)
            )
        }
    }

    // =====================================================================
    // Half two: and only someone who may re-price may fire it.
    // =====================================================================

    /**
     * Every way the estimate screen re-prices a side. All six write to the
     * job or its runs and then rebuild priced lines, so all six are job
     * edits whatever else they are.
     *
     * `useSuggested` is here for a second reason as well. It marks the line
     * auto-generated and THEN rebuilds, so a refusal that stopped only the
     * rebuild would leave the line rewritten and the price not -- half
     * applied, which is worse than either whole answer.
     *
     * `regenerateAll` is not listed: its whole body is a loop over
     * `regenerateSuggested`, which is listed, so it is refused through that
     * one rather than twice.
     */
    private val repricingEntryPoints = listOf(
        "regenerateSuggested",
        "restoreRemovedItems",
        "setManualFeet",
        "recalibrateFromRun",
        "setWastePercent",
        "useSuggested",
    )

    private val mayRepriceGuard = "if (!TakeoffRefresher.mayReprice("

    /**
     * True when [body] refuses on [guard] BEFORE it writes anything.
     *
     * Not "contains the guard", and not "opens with it" either: these
     * functions already open with the guest-demo refusal, so the permission
     * refusal is legitimately the second statement. What matters is that it
     * comes before the first `viewModelScope.launch` and before the first
     * `repository.` -- a guard bolted on after the write it is meant to stop
     * is not a guard.
     */
    private fun refusesBeforeWriting(body: String, guard: String): Boolean {
        val code = codeOf(body)
        val at = code.indexOf(guard)
        if (at < 0) return false
        listOf("viewModelScope.launch", "repository.").forEach { write ->
            val w = code.indexOf(write)
            if (w in 0 until at) return false
        }
        return true
    }

    @Test
    fun `every way the estimate screen re-prices refuses someone who may not re-price`() {
        val text = src("ui/estimate/EstimateViewModel.kt")
        // Collected rather than asserted inside the loop: an assertion in a
        // forEach stops at the first offender and says nothing about the
        // rest, so five of these six would never have been shown to be
        // missing the refusal. Same idiom as a144's `offenders` list.
        val unguarded = repricingEntryPoints.filterNot { name ->
            refusesBeforeWriting(functionBody(text, name), mayRepriceGuard)
        }
        assertEquals(
            "these re-price without asking TakeoffRefresher.mayReprice. An ACCOUNTANT holds " +
                "SEE_MONEY and not EDIT_JOBS, passes the route's canSeeMoney guard, and so " +
                "re-prices a job they may not change: " + unguarded.joinToString(", "),
            emptyList<String>(), unguarded
        )
    }

    /**
     * The two functions that already asked, kept honest.
     *
     * They are the reason the five above read as an oversight rather than a
     * decision, so if somebody ever takes the question out of these, the
     * sentence this file argues from stops being true.
     */
    @Test
    fun `the two money functions that always asked still ask`() {
        val text = src("ui/estimate/EstimateViewModel.kt")
        listOf("seedDepositIfUnset", "followPriceAgain").forEach { name ->
            assertTrue(
                "$name used to ask TakeoffRefresher.mayReprice and no longer does",
                refusesBeforeWriting(functionBody(text, name), mayRepriceGuard)
            )
        }
    }

    /**
     * A control that silently does nothing is its own bug.
     *
     * Guarding the view model alone would leave the waste chips, the typed
     * length, the "match drawing to N ft" button and Suggest Quantities on
     * screen and live for an accountant, doing nothing when tapped -- which
     * this codebase keeps recording as the worse failure, because it looks
     * like it worked.
     *
     * Both composables' gate is therefore named for the question it actually
     * asks. Inside `RunSection` the old `editable` flag gated five controls
     * and every one of them re-prices (the two typed-length fields, the
     * match-drawing button, Suggest Quantities and Restore removed items), and
     * inside `WasteCard` it gated only the waste chips -- so renaming it to
     * `mayReprice` moves nothing else. `editable` not appearing in either body
     * is the assertion that says so.
     */
    @Test
    fun `the controls that re-price are not offered to someone who may not`() {
        val screen = src("ui/estimate/EstimateScreen.kt")
        val code = codeOf(screen)

        assertTrue(
            "EstimateScreen no longer works its re-pricing flag out from TakeoffRefresher.mayReprice, " +
                "so the screen and the view model can now disagree about who may re-price",
            code.contains("TakeoffRefresher.mayReprice(session)")
        )

        assertTrue(
            "the Use-suggested gate is back on `editable`. Putting a hand-edited takeoff " +
                "line back to the engine's number re-prices the run, so it has to follow " +
                "the same answer the view model gives",
            code.contains("onUseSuggested = if (mayReprice &&")
        )

        listOf("RunSection", "WasteCard").forEach { callee ->
            val args = callArgs(code, callee)
            assertTrue(
                "the $callee call no longer passes mayReprice, so its controls are back on " +
                    "whether the viewer is merely not the guest demo",
                args.contains("mayReprice = mayReprice")
            )
            val body = functionBody(code, callee)
            assertEquals(
                "$callee still gates a control on `editable`. Every control it gates re-prices, " +
                    "so each one has to follow mayReprice or it is offered to someone the view " +
                    "model will refuse",
                0, count(body, "editable")
            )
        }
    }

    /**
     * THE PREMISE, checked rather than asserted in prose: the screen really
     * does admit somebody who may not re-price.
     *
     * [TakeoffRefresherRulesTest] owns the rule itself and already pins the
     * accountant's answer. What is pinned here is the GAP -- that the
     * condition the estimate route is guarded by (`canSeeMoney`) says yes to a
     * role [TakeoffRefresher.mayReprice] says no to. If that ever stops being
     * true, the guards above are belt and braces instead of a fix, and
     * whoever reads this file should know which it is.
     */
    @Test
    fun `the estimate screen admits a role that may not re-price`() {
        val accountant = SessionState(
            signedIn = true, role = UserRole.ACCOUNTANT, accessKnown = true, resolved = true
        )
        assertTrue(
            "an accountant reaches the estimate screen: the route is guarded by canSeeMoney alone",
            accountant.canSeeMoney
        )
        assertFalse(
            "and may not re-price it, which is the whole reason this file exists",
            TakeoffRefresher.mayReprice(accountant)
        )

        // Positive control: the roles that SHOULD be able to go on doing this
        // are unaffected, so the guards are not simply switching re-pricing off.
        listOf(UserRole.OWNER, UserRole.MANAGER, UserRole.SALES).forEach { role ->
            assertTrue(
                "$role must still re-price",
                TakeoffRefresher.mayReprice(
                    SessionState(signedIn = true, role = role, accessKnown = true, resolved = true)
                )
            )
        }
    }
}
