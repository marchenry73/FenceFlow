package com.fenceestimator.app.ui.jobs

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The old fence is charged where it is drawn: the job page has one line for it,
 * and the job page and the drawing open the same window.
 */
class TeardownWindowTest {

    private fun src(path: String) =
        File("src/main/java/com/fenceestimator/app/$path").readText().replace("\r\n", "\n")

    private fun body(text: String, head: String): String {
        assertTrue(head, head in text)
        return text.substringAfter(head).substringBefore("\n}\n")
    }

    private val sections = src("ui/jobs/JobDetailQuoteSections.kt")
    private val drawing = src("ui/survey/SurveyDrawScreen.kt")

    @Test
    fun `the job page has a line under Pricing instead of a section`() {
        val screen = src("ui/jobs/JobDetailScreen.kt")
        assertFalse("teardown" in SECTION_TABS)
        assertFalse("TeardownFields(" in screen)
        val pricing = screen.substringAfter("item(key = \"pricing\")").substringBefore("item(key = \"tier\")")
        assertTrue("TeardownLine(currentJob, runs, viewModel) { teardownOpen = true }" in pricing)
        // The window hangs off the screen, not the card: a card that scrolls off takes its window along.
        assertFalse("TeardownDialog(" in body(sections, "fun TeardownLine("))
        val window = screen.substringAfter("if (teardownOpen && session.canSeeMoney) {").substringBefore("\n    }\n")
        assertTrue("TeardownDialog(currentJob, runs, totals, session.canEditJobs, viewModel::update)" in window)
    }

    @Test
    fun `the job page and the drawing open the same window, with every field in it`() {
        assertTrue("TeardownFields(job, runs, totals, editable, update)" in body(sections, "fun TeardownDialog("))
        val call = drawing.substringAfter("ui.jobs.TeardownDialog(").substringBefore("teardownOpen = false")
        assertTrue("session.canEditJobs, viewModel::editTeardown" in call)
        // Only inside the block that asks whether this person may see money.
        val before = drawing.substringBefore("ui.jobs.TeardownDialog(")
        assertTrue(before.lastIndexOf("if (session.canSeeMoney && teardownJob != null") > before.lastIndexOf("val teardownJob = job"))
        // Switched off in its own window on a job with nothing drawn, it stays open.
        assertTrue("teardownJob.teardownEnabled || teardownOpen)" in before)
    }

    @Test
    fun `the drawing's save asks about money, after the guest refusal`() {
        val edit = src("ui/survey/SurveyViewModel.kt").substringAfter("fun editTeardown(").substringBefore("\n    }\n")
        val guest = edit.indexOf("if (viewerIsGuestDemo()) return")
        val money = edit.indexOf("if (!viewerMaySeeMoney()) return")
        assertTrue(guest in 0 until money)
        // The boxes are greyed without EDIT_JOBS; the save refuses by itself as well.
        val edits = edit.indexOf("if (!viewerMayEditJobs()) return")
        assertTrue(edits in money until edit.indexOf("repository.editJob(jobId, change)"))
    }

    @Test
    fun `the drawing's switch follows the same lock as the window's`() {
        val charge = src("ui/survey/SurveyViewModel.kt").substringAfter("fun setTeardownCharge(").substringBefore("\n    }\n")
        val money = charge.indexOf("if (!viewerMaySeeMoney()) return")
        val edits = charge.indexOf("if (!viewerMayEditJobs()) return")
        assertTrue(money >= 0 && edits in money until charge.indexOf("repository.editJob(jobId)"))
        // Greyed too, not a live switch whose tap is swallowed.
        val row = drawing.substringAfter("val teardownTotals by").substringBefore("onChargeChange =")
        assertTrue("enabled = editable && session.canEditJobs," in row)
    }

    @Test
    fun `switched on with nothing to charge, the job page says so in red as the drawing does`() {
        val line = body(sections, "fun TeardownLine(")
        val nothing = line.indexOf("chargesNothing -> stringResource(R.string.draw_teardown_charge_nothing)")
        assertTrue(nothing in 0 until line.indexOf("job.teardownEnabled -> stringResource(R.string.jd_teardown_line_on"))
        assertTrue("val chargesNothing = job.teardownEnabled && totals.teardownCost <= 0.0" in line)
        assertTrue("if (drawnForFree || chargesNothing) MaterialTheme.colorScheme.error" in line)
    }

    @Test
    fun `the words are in every language, with the figure in them`() {
        for (folder in listOf("values", "values-es", "values-fr")) {
            val xml = File("src/main/res/$folder/strings.xml").readText()
            fun say(name: String) = Regex("name=\"$name\">([^<]+)<").find(xml)?.groupValues?.get(1).orEmpty()
            for (figure in listOf("draw_teardown_charge_on", "jd_teardown_line_on")) assertTrue("$folder $figure", "%1\$s" in say(figure))
            for (plain in listOf("draw_teardown_charge_nothing", "jd_teardown_line_off", "jd_teardown_amounts")) {
                assertTrue("$folder $plain", say(plain).isNotBlank() && "%" !in say(plain))
            }
            // The estimate's warning sends people to the switch by the name it has on the drawing.
            assertEquals(folder, true, say("draw_teardown_charge") in say("warn_teardown_drawn_not_billed"))
        }
    }
}
