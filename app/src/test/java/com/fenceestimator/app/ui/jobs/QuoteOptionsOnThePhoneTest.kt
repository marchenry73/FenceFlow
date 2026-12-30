package com.fenceestimator.app.ui.jobs

import com.fenceestimator.app.cloud.QuoteOptionsApi
import com.fenceestimator.app.cloud.QuoteOptionsApi.OptionRow
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Plan item A4 piece 3: the phone shows which option of a quote a job is, and
 * which one the customer chose, by quote-view's own rule (optionAgreed: approved,
 * signed or waiting for a new yes, and not declined; another option first).
 */
class QuoteOptionsOnThePhoneTest {

    private fun row(id: String, label: String? = null, created: String = "2026-12-0${id.last()}T10:00:00Z",
                    approved: String? = null, signed: String? = null, reapproval: String? = null, status: String = "SENT") =
        OptionRow(id, label, status, approved, signed, reapproval, created)

    @Test
    fun `no group, a failed read or a group of one shows nothing`() {
        assertNull(QuoteOptions.view("a1", null))
        assertNull(QuoteOptions.view("a1", emptyList()))
        assertNull(QuoteOptions.view("a1", listOf(row("a1", "Good"))))
        assertNull("the job itself not among the rows (not readable, or deleted meanwhile)",
            QuoteOptions.view("a1", listOf(row("a2", "Better"), row("a3", "Best"))))
        assertNull("the same row read twice is still a group of one",
            QuoteOptions.view("a1", listOf(row("a1", "Good"), row("a1", "Good"))))
    }

    @Test
    fun `none chosen names this option and the others in the order they were made`() {
        val v = QuoteOptions.view("a2", listOf(row("a3", "Best"), row("a2", "Better"), row("a1", "Good")))
        assertEquals(QuoteOptions.View.Offered("Better", listOf("Good", "Best")), v)
        assertFalse(QuoteOptions.anyUnnamed(v!!))
    }

    @Test
    fun `labels are cleaned as the office stores them, and blank is no name`() {
        val long = "x".repeat(60)
        val v = QuoteOptions.view("a1", listOf(row("a1", "  6 ft \n vinyl  "), row("a2", "   "), row("a3", long)))
        assertEquals(QuoteOptions.View.Offered("6 ft vinyl", listOf(null, "x".repeat(40))), v)
        assertTrue(QuoteOptions.anyUnnamed(v!!))
        assertTrue(QuoteOptions.anyUnnamed(QuoteOptions.View.Offered(null, listOf("Good"))))
    }

    @Test
    fun `another option approved, signed or waiting for a new yes is the chosen one`() {
        val now = "2026-12-23T12:00:00Z"
        for (other in listOf(row("a2", "Better", approved = now), row("a2", "Better", signed = now), row("a2", "Better", reapproval = now))) {
            assertEquals(QuoteOptions.View.ChosenElsewhere("Good", "Better"),
                QuoteOptions.view("a1", listOf(row("a1", "Good"), other, row("a3", "Best"))))
        }
        assertEquals("an unnamed chosen option is still said",
            QuoteOptions.View.ChosenElsewhere("Good", null),
            QuoteOptions.view("a1", listOf(row("a1", "Good"), row("a2", null, approved = now))))
    }

    @Test
    fun `a declined approval is not a choice`() {
        val v = QuoteOptions.view("a1", listOf(row("a1", "Good"), row("a2", "Better", approved = "2026-12-20T10:00:00Z", status = "DECLINED")))
        assertEquals(QuoteOptions.View.Offered("Good", listOf("Better")), v)
    }

    @Test
    fun `this option chosen says so and names the others`() {
        val v = QuoteOptions.view("a1", listOf(row("a1", "Good", approved = "2026-12-22T09:00:00Z"), row("a2", "Better")))
        assertEquals(QuoteOptions.View.ChosenHere("Good", listOf("Better")), v)
    }

    @Test
    fun `two approvals (before r125) read as quote-view reads them, the other one wins`() {
        val t = "2026-12-22T09:00:00Z"
        val v = QuoteOptions.view("a1", listOf(row("a1", "Good", approved = t), row("a2", "Better", approved = t)))
        assertEquals(QuoteOptions.View.ChosenElsewhere("Good", "Better"), v)
    }

    // --- The cap of 25 can no longer leave this job out (24 Dec review). ---

    private fun own(id: String, deleted: String? = null, cancelled: String? = null, approved: String? = null) =
        QuoteOptionsApi.OwnRow(group = "g", syncId = id, label = "Mine", status = "SENT", approvedAt = approved,
            createdAt = "2026-12-20T10:00:00Z", deletedAt = deleted, cancelledAt = cancelled)

    @Test
    fun `this job is in the list even when the capped group read left it out`() {
        val group = (1..QuoteOptionsApi.MAX_OPTIONS).map { row("o" + it.toString().padStart(2, '0'), "Option $it") }
        val rows = QuoteOptionsApi.withOwnRow(own("me"), group)
        assertEquals(QuoteOptionsApi.MAX_OPTIONS + 1, rows.size)
        assertTrue(QuoteOptions.view("me", rows) is QuoteOptions.View.Offered)
        assertNull("without it, the card vanished", QuoteOptions.view("me", group))
    }

    @Test
    fun `the own row is read once, the fresher copy wins, and a deleted or cancelled job is left out as before`() {
        val t = "2026-12-23T09:00:00Z"
        val rows = QuoteOptionsApi.withOwnRow(own("a1", approved = t), listOf(row("a1", "Good"), row("a2", "Better")))
        assertEquals(listOf("a2", "a1"), rows.map { it.syncId })
        assertEquals(QuoteOptions.View.ChosenHere("Mine", listOf("Better")), QuoteOptions.view("a1", rows))
        assertNull(QuoteOptions.view("a1", QuoteOptionsApi.withOwnRow(own("a1", deleted = t), listOf(row("a1"), row("a2")))))
        assertNull(QuoteOptions.view("a1", QuoteOptionsApi.withOwnRow(own("a1", cancelled = t), listOf(row("a2"), row("a3")))))
    }

    @Test
    fun `the group is read oldest first so the same rows come back every time`() {
        val api = File(root, "cloud/QuoteOptionsApi.kt").readText()
        val read = api.substring(api.indexOf("eq(\"option_group\", group)"), api.indexOf("decodeList<OptionRow>()"))
        assertTrue(read.contains("order(\"created_at\", Order.ASCENDING)"))
        assertTrue(read.indexOf("order(") < read.indexOf("limit(MAX_OPTIONS.toLong())"))
        assertTrue(api.contains("withOwnRow(own, rows)"))
    }

    // --- A tap opens another option (29 Dec). ---

    @Test
    fun `none chosen, every other option can be opened, an unnamed one by its place`() {
        val rows = listOf(row("a3", null), row("a2", "Better"), row("a1", "Good"))
        assertEquals(
            listOf(QuoteOptions.Jump("a1", "Good", 1), QuoteOptions.Jump("a3", null, 3)),
            QuoteOptions.jumps("a2", rows)
        )
    }

    @Test
    fun `another one chosen, only that one is offered to open`() {
        val rows = listOf(row("a1", "Good"), row("a2", "Better", approved = "2026-12-22T09:00:00Z"), row("a3", "Best"))
        assertEquals(listOf(QuoteOptions.Jump("a2", "Better", 2)), QuoteOptions.jumps("a1", rows))
        assertEquals("from the chosen one, the others", listOf("a1", "a3"), QuoteOptions.jumps("a2", rows).map { it.syncId })
    }

    @Test
    fun `no card, nothing to open`() {
        assertTrue(QuoteOptions.jumps("a1", null).isEmpty())
        assertTrue(QuoteOptions.jumps("a1", listOf(row("a1", "Good"))).isEmpty())
        assertTrue(QuoteOptions.jumps("a9", listOf(row("a1", "Good"), row("a2", "Better"))).isEmpty())
        val screen = File(root, "ui/jobs/JobDetailScreen.kt").readText()
        assertTrue("only an option this phone holds", "optionJumps.filter { jump -> jump.syncId in optionIds }" in screen)
    }

    @Test
    fun `an option opens in place of the one on screen, so Back is one step`() {
        // Good, Better, Good, Better each stacked another job screen (review, 29 Dec).
        val screen = File(root, "ui/jobs/JobDetailScreen.kt").readText()
        assertTrue("optionIds[jump.syncId]?.let(onOpenOption)" in screen)
        val nav = File(root, "MainActivity.kt").readText().replace(Regex("\\s+"), " ")
        assertTrue(
            "onOpenOption = { id -> navController.navigate(Routes.jobDetail(id)) " +
                "{ popUpTo(Routes.JOB_DETAIL) { inclusive = true } } }" in nav
        )
    }

    // --- An option that reaches the phone later gets its button (30 Dec). ---

    @Test
    fun `an option synced in after the job was opened gets its button, a cancelled or taken-away one none`() {
        val jumps = listOf(QuoteOptions.Jump("a2", "Better", 2), QuoteOptions.Jump("a3", "Best", 3))
        val me = com.fenceestimator.app.data.Job(id = 1, syncId = "a1")
        assertEquals("at open only this job is here", emptyMap<String, Long>(), QuoteOptions.onThisPhone(jumps, listOf(me)))
        val synced = listOf(me, com.fenceestimator.app.data.Job(id = 7, syncId = "a2"),
            com.fenceestimator.app.data.Job(id = 8, syncId = "a3", cancelledAt = 5L),
            com.fenceestimator.app.data.Job(id = 9, syncId = "zz"))
        assertEquals(mapOf("a2" to 7L), QuoteOptions.onThisPhone(jumps, synced))
        assertEquals(emptyMap<String, Long>(), QuoteOptions.onThisPhone(jumps,
            listOf(com.fenceestimator.app.data.Job(id = 7, syncId = "a2", accessEndedAt = 5L))))
        assertEquals(emptyMap<String, Long>(), QuoteOptions.onThisPhone(emptyList(), synced))
    }

    @Test
    fun `the buttons follow the job list the screen watches, not one read at open`() {
        val screen = File(root, "ui/jobs/JobDetailScreen.kt").readText()
        assertTrue("remember(optionJumps, allJobs) { QuoteOptions.onThisPhone(optionJumps, allJobs) }" in screen)
        assertFalse("the one-off lookup is gone", "idsOnThisPhone" in screen)
        assertTrue("allJobs is the watched list", "val allJobs by viewModel.allJobs.collectAsState()" in screen)
    }

    // --- The read never becomes a write, and the screen keeps its order. ---

    private val root = listOf(File("src/main/java/com/fenceestimator/app"), File("app/src/main/java/com/fenceestimator/app"))
        .first { it.isDirectory }
    private val res = root.resolve("../../../../res").normalize()

    @Test
    fun `the two columns are never pushed or stored on the phone`() {
        val api = File(root, "cloud/QuoteOptionsApi.kt").readText()
        assertFalse("the phone only reads options", Regex("""\.(update|insert|upsert|delete)\(""").containsMatchIn(api))
        val sync = File(root, "cloud/JobSync.kt").readText()
        assertFalse("CloudJob has no option column, so no push sends one", "option_label" in sync || "option_group" in sync)
        val entities = root.resolve("data").walkTopDown().filter { it.isFile && it.extension == "kt" }
        assertTrue("no Room column (no migration)", entities.none { "option_label" in it.readText() || "optionGroup" in it.readText() })
    }

    @Test
    fun `the card sits inside the send item, read only for money logins and never in the demo`() {
        val screen = File(root, "ui/jobs/JobDetailScreen.kt").readText()
        val item = screen.substring(screen.indexOf("item(key = SECTION_SEND_QUOTE)"), screen.indexOf("item(key = \"email-quote\")"))
        assertTrue("above the one toggle", item.indexOf("QuoteOptionsCard(") in 1 until item.indexOf("SendQuoteToggle(open = sendOpen"))
        val start = screen.indexOf("var quoteOptions by remember")
        val read = screen.substring(start, screen.indexOf("val sectionOrder = remember(", start))
        assertTrue(read.contains("!session.canSeeMoney || session.isGuestDemo) quoteOptions = null"))
        assertTrue("a read that failed (null) leaves the card as it was",
            read.contains("QuoteOptionsApi.group(session.companyId ?: \"\", currentJob.syncId)") &&
                read.contains("?.let { quoteOptions = QuoteOptions.view(currentJob.syncId, it) }"))
        val api = File(root, "cloud/QuoteOptionsApi.kt").readText()
        assertTrue("no group is an empty list (shows nothing), not a failure",
            "if (group.isNullOrBlank()) return@withContext emptyList()" in api)
    }

    @Test
    fun `every line is in english, spanish and french with the same placeholders`() {
        fun strings(dir: String) = Regex("""<string name="(qo_[a-z_]+)">([^<]*)</string>""")
            .findAll(File(res, "$dir/strings_quote_options.xml").readText()).associate { it.groupValues[1] to it.groupValues[2] }
        val en = strings("values")
        assertEquals(10, en.size)
        for (dir in listOf("values-es", "values-fr")) {
            val other = strings(dir)
            assertEquals(dir, en.keys, other.keys)
            for ((k, v) in en) assertEquals("$dir $k", Regex("%1\\\$s").findAll(v).count(), Regex("%1\\\$s").findAll(other.getValue(k)).count())
        }
        val card = File(root, "ui/jobs/QuoteOptionsCard.kt").readText()
        for (k in en.keys) assertTrue("$k is used", "R.string.$k" in card)
    }
}
