package com.fenceestimator.app.ui.jobs

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Every section belongs to a tab, and the Money tab cannot exist for a crew
 * account.
 *
 * SectionOrderMatchesEmissionTest holds the screen's sections and
 * `sectionOrder` to one inventory. This holds that same inventory to
 * [SECTION_TABS]: a section missing from the map would vanish from every tab,
 * and a key in the map that nothing emits is a tab routing to nowhere. Neither
 * fails the compiler and neither is visible until somebody opens the job and
 * finds a card gone.
 *
 * Most of this calls the real functions rather than reading them. [SECTION_TABS],
 * [sectionsOnTab] and [tabsWorthShowing] are `internal`, which the test source
 * set can see, so the behaviour is exercised instead of transcribed. Only the
 * money-gate check reads source text, because the gates live inside a
 * composable where no unit test can reach them.
 */
class JobTabAssignmentTest {

    private fun src(rel: String): String {
        val bases = listOf(
            File("src/main/java/com/fenceestimator/app"),
            File("app/src/main/java/com/fenceestimator/app"),
        )
        val base = bases.firstOrNull { it.isDirectory }
            ?: error("could not locate sources from ${File(".").absolutePath}")
        // Normalised: this worktree's checkout is CRLF, because its base
        // predates the .gitattributes that pins eol=lf, and a check that
        // reads source as text must not depend on which it got.
        return File(base, rel).readText().replace("\r\n", "\n")
    }

    /**
     * The sections shown on every tab rather than one.
     *
     * Named here rather than inferred from "absent from SECTION_TABS", so that
     * a section accidentally left out of the map fails this test instead of
     * silently joining the banners and appearing four times.
     */
    private val everyTab = setOf("cancelled-banner", "cancel-asked-banner", "reapproval-banner")

    /**
     * The keys `sectionOrder` adds, each with the verbatim opening lines of the
     * blocks it sits inside.
     *
     * The chain rather than a window of nearby characters. The first version of
     * the money-gate check below looked back 900 characters from the emitter
     * for `session.canSeeMoney` and failed on `overrun`, whose gate opens above
     * the whole change-orders item and a long comment -- the gate was there and
     * the ruler was too short. Widening the window would have made the test
     * pass without making it correct, since a wide enough window finds a gate
     * belonging to some other section.
     */
    private fun sectionOrderEntries(): List<Pair<String, List<String>>> {
        val text = src("ui/jobs/JobDetailScreen.kt")
        val constants = Regex("""private const val (SECTION_[A-Z_]+) = "([^"]+)"""")
            .findAll(text).associate { it.groupValues[1] to it.groupValues[2] }
        val start = text.indexOf("val sectionOrder = remember(")
        require(start >= 0) { "sectionOrder not found" }
        val open = text.indexOf("buildList {", start)
        var depth = 0
        var end = open
        for (i in text.indexOf('{', open) until text.length) {
            when (text[i]) {
                '{' -> depth++
                '}' -> if (--depth == 0) { end = i; break }
            }
        }
        val add = Regex("""add\((SECTION_[A-Z_]+|"[^"]+")\)""")
        val stack = ArrayDeque<String>()
        val out = mutableListOf<Pair<String, List<String>>>()
        for (line in text.substring(open, end + 1).split("\n")) {
            val raw = line.trim()
            val bare = raw.substringBefore("//")
            for (m in add.findAll(bare)) {
                val k = m.groupValues[1]
                val key = if (k.startsWith("\"")) k.trim('"') else constants[k] ?: error("unknown: $k")
                // The add()'s own line counts: a gate can be written inline, as
                // `if (!session.isGuestDemo) add("overrun")`.
                out += key to (stack.toList() + raw)
            }
            for (c in bare) {
                if (c == '{') stack.addLast(raw) else if (c == '}' && stack.isNotEmpty()) stack.removeLast()
            }
        }
        return out
    }

    /** The keys `sectionOrder` adds, in source order. */
    private fun sectionOrderKeys(): List<String> {
        val text = src("ui/jobs/JobDetailScreen.kt")
        val constants = Regex("""private const val (SECTION_[A-Z_]+) = "([^"]+)"""")
            .findAll(text).associate { it.groupValues[1] to it.groupValues[2] }
        val start = text.indexOf("val sectionOrder = remember(")
        require(start >= 0) { "sectionOrder not found" }
        val open = text.indexOf("buildList {", start)
        var depth = 0
        var end = open
        for (i in text.indexOf('{', open) until text.length) {
            when (text[i]) {
                '{' -> depth++
                '}' -> if (--depth == 0) { end = i; break }
            }
        }
        return Regex("""add\((SECTION_[A-Z_]+|"[^"]+")\)""")
            .findAll(text.substring(open, end + 1))
            .map { m ->
                val k = m.groupValues[1]
                if (k.startsWith("\"")) k.trim('"') else constants[k] ?: error("unknown: $k")
            }
            .toList()
    }

    // ---- coverage ---------------------------------------------------------

    @Test
    fun `every section is on exactly one tab, or is a banner on all of them`() {
        val keys = sectionOrderKeys()
        val unplaced = keys.filter { it !in SECTION_TABS && it !in everyTab }
        assertEquals(
            "these sections are on no tab, so they would never be drawn: $unplaced",
            emptyList<String>(), unplaced,
        )
        val bothWays = keys.filter { it in SECTION_TABS && it in everyTab }
        assertEquals(
            "a banner must not also be mapped to one tab: $bothWays",
            emptyList<String>(), bothWays,
        )
    }

    @Test
    fun `no tab routes to a section that is never emitted`() {
        val keys = sectionOrderKeys().toSet()
        val ghosts = SECTION_TABS.keys.filterNot { it in keys }
        assertEquals(
            "SECTION_TABS names sections the screen does not emit: $ghosts",
            emptyList<String>(), ghosts,
        )
    }

    @Test
    fun `all four tabs have something on them for an owner`() {
        val shown = tabsWorthShowing(sectionOrderKeys())
        assertEquals(
            "an owner sees every tab; one missing means its sections lost their mapping",
            JobTab.values().toList(), shown,
        )
    }

    // ---- the crew money shield -------------------------------------------

    @Test
    fun `every section on the Money tab is behind SEE_MONEY in sectionOrder`() {
        // sectionOrder IS THE RIGHT PLACE TO ASSERT THIS, and the emitters are
        // not. tabsWorthShowing reads sectionOrder, so whether a crew account
        // is offered a Money tab is decided there and nowhere else. The gates
        // at the emitters matter too, and they are not unchecked: the sibling
        // SectionOrderMatchesEmissionTest holds each section's emitter gate and
        // its sectionOrder gate to the same inventory, so the two cannot say
        // different things about who sees what.
        val entries = sectionOrderEntries()
        val money = SECTION_TABS.filterValues { it == JobTab.MONEY }.keys
        assertTrue("the Money tab is empty, which cannot be right", money.isNotEmpty())
        for (key in money) {
            val chains = entries.filter { it.first == key }
            assertTrue("sectionOrder never adds the money section $key", chains.isNotEmpty())
            for ((_, chain) in chains) {
                assertTrue(
                    "sectionOrder adds the money section $key outside any canSeeMoney gate, " +
                        "so a crew account would be offered a Money tab. Enclosing blocks: $chain",
                    chain.any { "session.canSeeMoney" in it },
                )
            }
        }
    }

    @Test
    fun `a crew account gets no Money tab at all`() {
        // sectionOrder with SEE_MONEY withheld: the money sections are simply
        // not in it, which is what the screen does. The tab must then be gone,
        // not empty -- an empty Money tab tells a crew member exactly what the
        // screen is keeping from them.
        val crewOrder = sectionOrderKeys().filterNot { SECTION_TABS[it] == JobTab.MONEY }
        val shown = tabsWorthShowing(crewOrder)
        assertFalse("a crew account must not be offered a Money tab", JobTab.MONEY in shown)
        assertTrue("and must still have the other three", shown.size == 3)
    }

    // ---- the filter itself -----------------------------------------------

    @Test
    fun `a tab keeps emission order and carries the banners`() {
        val order = listOf(
            "cancelled-banner", "progress", "runs", "payment", "photos", "status",
        )
        assertEquals(
            listOf("cancelled-banner", "progress"),
            sectionsOnTab(order, JobTab.QUOTE),
        )
        assertEquals(
            listOf("cancelled-banner", "runs", "photos"),
            sectionsOnTab(order, JobTab.BUILD),
        )
        assertEquals(
            listOf("cancelled-banner", "payment"),
            sectionsOnTab(order, JobTab.MONEY),
        )
        // Relative order is the screen's, not the map's: photos is emitted
        // after payment and stays after it on its own tab.
        val build = sectionsOnTab(order, JobTab.BUILD)
        assertTrue(build.indexOf("runs") < build.indexOf("photos"))
    }

    @Test
    fun `the coverage check catches a section with no tab -- planted failure`() {
        val planted = sectionOrderKeys() + "a-section-nobody-mapped"
        val unplaced = planted.filter { it !in SECTION_TABS && it !in everyTab }
        assertEquals(listOf("a-section-nobody-mapped"), unplaced)
    }

    @Test
    fun `the money-gate check catches an ungated money section -- planted failure`() {
        // The real chains, with payment's canSeeMoney gate taken away. The
        // check must reject that, or it is pinning nothing: a test that reads
        // chains out of a file and never sees a bad one proves only that the
        // file parsed.
        val planted = sectionOrderEntries().map { (key, chain) ->
            if (key == "payment") key to chain.filterNot { "session.canSeeMoney" in it } else key to chain
        }
        val ungated = planted.filter { (key, chain) ->
            SECTION_TABS[key] == JobTab.MONEY && chain.none { "session.canSeeMoney" in it }
        }
        assertEquals(
            "with payment's gate removed the checker must name payment and nothing else",
            listOf("payment"), ungated.map { it.first },
        )
        // And it passes on the file as it stands, which is the same predicate.
        val real = sectionOrderEntries().filter { (key, chain) ->
            SECTION_TABS[key] == JobTab.MONEY && chain.none { "session.canSeeMoney" in it }
        }
        assertEquals(emptyList<String>(), real.map { it.first })
    }

    @Test
    fun `the empty-tab check catches a tab with nothing on it -- planted failure`() {
        assertEquals(emptyList<JobTab>(), tabsWorthShowing(emptyList()))
        assertEquals(
            listOf(JobTab.QUOTE),
            tabsWorthShowing(listOf("progress", "cancelled-banner")),
        )
    }
}
