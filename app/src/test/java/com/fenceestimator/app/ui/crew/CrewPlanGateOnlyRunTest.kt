package com.fenceestimator.app.ui.crew

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * A run that is a gate and nothing else (no fence line, no typed length) is
 * drawn on the crew's plan, but its card said "nothing measured, check with
 * the office" and stopped before the gate rows (review, 24 Dec 2026). The card
 * lives in a composable, so the rule is read out of the source.
 */
class CrewPlanGateOnlyRunTest {

    private fun card(): String {
        val file = listOf(
            File("src/main/java/com/fenceestimator/app/ui/crew/CrewFencePlanScreen.kt"),
            File("app/src/main/java/com/fenceestimator/app/ui/crew/CrewFencePlanScreen.kt"),
        ).first { it.exists() }
        val src = file.readText().replace("\r\n", "\n")
        return src.substring(src.indexOf("private fun RunCard("), src.indexOf("private fun SpecRow("))
    }

    @Test
    fun `nothing measured is said only for a run with no length and no gate`() {
        val card = card()
        assertTrue(card.contains("if (feet <= 0.0 && gates.isEmpty()) {"))
        assertTrue("the old rule is gone", !card.contains("if (feet <= 0.0) {"))
    }

    @Test
    fun `a gate-only run shows its gates and no length of zero`() {
        val card = card()
        val stop = card.indexOf("return@Column")
        val length = card.indexOf("if (feet > 0.0) SpecRow(")
        val gates = card.indexOf("R.string.crew_plan_spec_gates")
        val widths = card.indexOf("R.string.crew_plan_gate_widths")
        assertTrue("the length row is only for a run that has one", length > stop)
        assertTrue("the gate rows come after the only early return", gates > stop && widths > gates)
        assertTrue("one early return", card.indexOf("return@Column", stop + 1) < 0)
    }
}
