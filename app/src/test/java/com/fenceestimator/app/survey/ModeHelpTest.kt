package com.fenceestimator.app.survey

import com.fenceestimator.app.ui.survey.SurveyMode
import com.fenceestimator.app.ui.survey.modeHelpRes
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Every draw tool says what it does, and no two of them say the same thing.
 *
 * COVERAGE IS NOT CHECKED HERE, on purpose: `modeHelpRes` is an exhaustive
 * `when` over [SurveyMode] with no `else`, so a mode added to the enum does not
 * COMPILE until somebody writes its sentence. A test asserting the same thing
 * would be weaker than the compiler and would go stale beside it.
 *
 * What the compiler cannot see is a DUPLICATED branch -- two modes pointing at
 * one string, which is the natural outcome of writing ten branches by
 * copy-paste. That shows up as one tool explaining a different tool, and
 * tests/a253 cannot see it either: a253 asks whether each mode is named in the
 * function, not whether its answer is its own. Hence this file.
 *
 * Three modes deliberately reuse a string that already existed rather than
 * getting a new one (ADJUST, MOVE_ALL, ERASE). Reuse of a string by ONE mode is
 * the point; two modes sharing one is the bug.
 */
class ModeHelpTest {

    @Test
    fun `every mode has a real string`() {
        for (mode in SurveyMode.entries) {
            assertNotEquals("$mode has no help resource", 0, modeHelpRes(mode))
        }
        // Control: the enum really was iterated. A loop over an empty list
        // passes every assertion inside it.
        assertTrue("SurveyMode has no entries -- the loop above checked nothing",
            SurveyMode.entries.size >= 10)
    }

    @Test
    fun `no two modes share a sentence`() {
        val byRes = SurveyMode.entries.groupBy { modeHelpRes(it) }
        val shared = byRes.filterValues { it.size > 1 }
        assertEquals(
            "these modes point at the same help string, so one tool explains another: " +
                shared.values.joinToString("; ") { group -> group.joinToString(" = ") },
            emptyMap<Int, List<SurveyMode>>(),
            shared
        )
    }

    @Test
    fun `MOVE_ALL and PAN do not share, because that pair is the dangerous one`() {
        // Move Fence and Move View are one word apart in the same scrolling
        // row and one of them moves a priced drawing. The labels were left
        // alone deliberately, so these two sentences are the only thing
        // between them -- and the generic check above would still pass if
        // every OTHER pair were distinct and only these two collided.
        assertNotEquals(
            "Move Fence and Move View give the same sentence",
            modeHelpRes(SurveyMode.MOVE_ALL),
            modeHelpRes(SurveyMode.PAN)
        )
    }
}
