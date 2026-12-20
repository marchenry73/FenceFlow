package com.fenceestimator.app.ui.onboarding

import com.fenceestimator.app.R
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The home screen's setup list (owner's ideas list, phone business 10). */
class SetupChecklistTest {

    private val brandNew = SetupFacts(
        businessName = "", phone = "", email = "", pricesReviewed = false,
        catalogItems = 0, activeCrew = 0, justMe = false, jobs = 0,
    )
    private val finished = brandNew.copy(
        businessName = "Oak Fence Co", phone = "555 0100", pricesReviewed = true,
        catalogItems = 40, activeCrew = 2, jobs = 3,
    )

    @Test
    fun `nothing is drawn until every count has been read`() {
        assertNull(SetupChecklist.state(brandNew.copy(catalogItems = null)))
        assertNull(SetupChecklist.state(brandNew.copy(activeCrew = null)))
        assertNull(SetupChecklist.state(brandNew.copy(jobs = null)))
        assertFalse(SetupChecklist.shows(null, mayEditSettings = true, guestDemo = false, hidden = false))
    }

    @Test
    fun `a brand new company has six steps in order, none done`() {
        val s = SetupChecklist.state(brandNew)!!
        assertEquals(SetupStep.values().toList(), s.steps.map { it.first })
        assertEquals(0, s.doneCount)
        assertFalse(s.mayHide)
    }

    @Test
    fun `each step is ticked by its own fact`() {
        fun done(f: SetupFacts, step: SetupStep) = SetupChecklist.state(f)!!.done(step)
        assertTrue(done(brandNew.copy(businessName = "Oak"), SetupStep.BUSINESS_NAME))
        assertFalse(done(brandNew.copy(businessName = "   "), SetupStep.BUSINESS_NAME))
        assertTrue(done(brandNew.copy(phone = "555"), SetupStep.CONTACT))
        assertTrue(done(brandNew.copy(email = "a@b.co"), SetupStep.CONTACT))
        assertFalse(done(brandNew.copy(phone = " ", email = " "), SetupStep.CONTACT))
        assertTrue(done(brandNew.copy(catalogItems = 1), SetupStep.CATALOG))
        assertTrue(done(brandNew.copy(pricesReviewed = true), SetupStep.PRICES))
        assertTrue(done(brandNew.copy(activeCrew = 1), SetupStep.CREW))
        assertTrue(done(brandNew.copy(justMe = true), SetupStep.CREW))
        assertTrue(done(brandNew.copy(jobs = 1), SetupStep.FIRST_JOB))
        assertTrue(SetupChecklist.state(finished)!!.allDone)
    }

    @Test
    fun `a login that cannot read the crew list is not asked to add crew`() {
        val s = SetupChecklist.state(brandNew.copy(activeCrew = null, seesCrew = false))!!
        assertFalse(s.steps.any { it.first == SetupStep.CREW })
        assertEquals(5, s.steps.size)
    }

    @Test
    fun `the name and prices steps can never be hidden away unanswered`() {
        val onlyNameAndPrices = brandNew.copy(businessName = "Oak", pricesReviewed = true)
        assertTrue(SetupChecklist.state(onlyNameAndPrices)!!.mayHide)
        assertFalse(SetupChecklist.state(brandNew.copy(businessName = "Oak"))!!.mayHide)
        assertFalse(SetupChecklist.state(brandNew.copy(pricesReviewed = true))!!.mayHide)

        val noName = SetupChecklist.state(brandNew.copy(pricesReviewed = true))
        assertTrue("hidden earlier, still shown while the name is missing",
            SetupChecklist.shows(noName, mayEditSettings = true, guestDemo = false, hidden = true))
        val answered = SetupChecklist.state(onlyNameAndPrices)
        assertFalse(SetupChecklist.shows(answered, mayEditSettings = true, guestDemo = false, hidden = true))
        assertTrue(SetupChecklist.shows(answered, mayEditSettings = true, guestDemo = false, hidden = false))
    }

    @Test
    fun `shown only to somebody who sets the company up, never in the demo, gone when done`() {
        val s = SetupChecklist.state(brandNew)
        assertTrue(SetupChecklist.shows(s, mayEditSettings = true, guestDemo = false, hidden = false))
        assertFalse(SetupChecklist.shows(s, mayEditSettings = false, guestDemo = false, hidden = false))
        assertFalse(SetupChecklist.shows(s, mayEditSettings = true, guestDemo = true, hidden = false))
        assertFalse(SetupChecklist.shows(SetupChecklist.state(finished), mayEditSettings = true, guestDemo = false, hidden = false))
    }

    @Test
    fun `a company with no jobs yet still gets the list, not the bare empty message`() {
        // Review 20 Dec: the card lived only inside the list that Home skips
        // when there are no jobs, so the brand-new owner it is for never saw it.
        assertFalse(SetupChecklist.plainEmpty(noJobs = true, nothingToSay = true, setupShows = true))
        assertTrue(SetupChecklist.plainEmpty(noJobs = true, nothingToSay = true, setupShows = false))
        assertFalse(SetupChecklist.plainEmpty(noJobs = false, nothingToSay = true, setupShows = false))
        assertFalse(SetupChecklist.plainEmpty(noJobs = true, nothingToSay = false, setupShows = false))
    }

    @Test
    fun `Home decides the list above the empty branch and draws No jobs yet under it`() {
        val src = file("app/src/main/java/com/fenceestimator/app/ui/jobs/JobsListScreen.kt").readText()
        val decided = src.indexOf("val setupShows = ")
        val branch = src.indexOf("SetupChecklist.plainEmpty(")
        val list = src.indexOf("LazyColumn(", branch)
        val card = src.indexOf("SetupChecklistCard(", list)
        assertTrue("setup decided before the empty branch", decided in 0 until branch)
        assertTrue("the card is inside the list after the branch", card > list)
        assertTrue("the empty message is drawn in the list too",
            src.indexOf("EmptyJobsMessage(kind = emptyKind", card) > card)
        assertTrue("the demo flag read is the signed-out one",
            src.substring(decided, branch).contains("session.isGuestDemo"))
    }

    // ---- words ----

    private fun file(p: String) = listOf(File(p), File("../$p")).first { it.exists() }

    private fun strings(lang: String): Map<String, String> {
        val dir = file(if (lang == "en") "app/src/main/res/values" else "app/src/main/res/values-$lang")
        val one = Regex("""<string name="([a-zA-Z0-9_]+)"[^>]*>([^<]*)</string>""")
        val out = HashMap<String, String>()
        dir.listFiles { f -> f.name.endsWith(".xml") }!!.forEach { f ->
            one.findAll(f.readText()).forEach { m -> out[m.groupValues[1]] = m.groupValues[2] }
        }
        return out
    }

    private fun resName(id: Int): String =
        R.string::class.java.fields.first { it.getInt(null) == id }.name

    @Test
    fun `every step has its title and body in English, Spanish and French`() {
        val ids = SetupStep.values().flatMap { listOf(titleRes(it), bodyRes(it)) } + listOf(
            R.string.setup_title, R.string.setup_done, R.string.setup_todo, R.string.setup_hide,
            R.string.setup_contact_action, R.string.setup_catalog_action,
            R.string.setup_crew_action, R.string.setup_crew_just_me,
        )
        for (lang in listOf("en", "es", "fr")) {
            val s = strings(lang)
            ids.forEach { id ->
                val name = resName(id)
                assertTrue("$lang has no $name", !s[name].isNullOrBlank())
            }
            val title = s.getValue("setup_title")
            assertTrue("$lang setup_title keeps both counts", title.contains("%1\$d") && title.contains("%2\$d"))
        }
    }

    @Test
    fun `Spanish speaks as the rest of the app does, with tu and presupuesto`() {
        val es = strings("es").filterKeys { it.startsWith("setup_") }.values.joinToString(" ")
        assertFalse(es, Regex("""\b(usted|su|sus|cotizaci)""", RegexOption.IGNORE_CASE).containsMatchIn(es))
    }
}
