package com.fenceestimator.app.ui.settings

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * SEVENTEEN CARDS IN ONE SCROLL, AND THE SAME SIX NAMES AS THE OFFICE.
 *
 * Phase 6 item 3. The office had this problem first and wrote the diagnosis
 * into dashboard.html in as many words: "SEVENTEEN HEADINGS IN ONE SCROLL was
 * the whole problem: everything was findable and nothing was found." It cut
 * Settings into six sub-tabs. The phone had five headings of its own, with
 * different names and a different division, so an owner who set the business
 * up at a desk and then changed one thing in the van was hunting twice.
 *
 * The phone now carries the office's six groups, by the office's own ids.
 *
 * WHAT THIS GUARDS, and the order matters:
 *
 *   1. The six groups ARE the office's six, read out of dashboard.html. Not
 *      two hand-written lists compared with each other -- one of them is the
 *      shipped office page. Rename a sub-tab there and this goes red, which
 *      is the only way "the two match" can stay true a month from now.
 *
 *   2. Every card lands in exactly ONE group, and that is enforced by the
 *      type: the group is a property of [SettingsCardId], so a card cannot
 *      be in two and cannot be in none without saying so out loud. A
 *      setting the owner cannot find is a setting he reports as missing.
 *
 *   3. No group is empty, because a heading with nothing under it is the
 *      same broken promise the office names in syncSettingsSubtabs().
 *
 *   4. The cards the screen RENDERS are the cards the enum declares. This is
 *      the check with teeth: the enum is load-bearing (the list is built by
 *      walking it, and the content is an exhaustive `when`), so this only
 *      has to catch a card added OUTSIDE that machinery.
 *
 * WHAT WAS WATCHED FAILING, by editing the shipped code and re-running:
 *
 *   - PAYMENT_METHODS moved out of PAY, which emptied a group
 *       -> "no group is left empty" red, naming PAY
 *   - a seventeenth SectionCard added to the list by hand, outside the enum
 *       -> "every card the screen draws is a card the enum knows about" red
 *   - webId of BRAND changed from "brand" to "business"
 *       -> "the phone's groups are the office's groups" red
 *
 * All three were restored and the suite re-run.
 *
 * DELIBERATELY NOT CAUGHT, and not claimed above: moving a card between two
 * groups that both still have cards in them. Nothing here reads placement,
 * because which group a setting belongs in is a judgement and a test that
 * pinned it would only pin tonight's opinion. What is pinned is that every
 * card is in SOME group, that no group is left empty, and that the six
 * groups are the office's six.
 */
class SettingsGroupsTest {

    private fun repoFile(rel: String): File =
        listOf(File(rel), File("../$rel"), File("app/$rel")).firstOrNull { it.isFile }
            ?: error("could not locate $rel from ${File(".").absolutePath}")

    private fun screenSource(): String =
        repoFile("app/src/main/java/com/fenceestimator/app/ui/settings/SettingsScreen.kt")
            .readText().replace("\r\n", "\n")

    /** Comments and string literals blanked, so prose cannot satisfy a match. */
    private fun code(src: String): String = src
        .replace(Regex("\"\"\"[\\s\\S]*?\"\"\""), "\"\"")
        .replace(Regex("\"(?:\\\\.|[^\"\\\\\n])*\""), "\"\"")
        .replace(Regex("/\\*[\\s\\S]*?\\*/"), " ")
        .replace(Regex("(?m)(^|[^:])//[^\n]*"), "$1 ")

    // =================================================================== 1 ===

    /**
     * The office's settings sub-tabs, in the order the page lists them.
     *
     * Read out of the `set-subs` tablist specifically, not from the whole
     * file: `data-set-go` also appears on the buttons that jump to a group
     * from elsewhere in the page, and counting those would pass whatever the
     * tablist said.
     */
    private fun officeGroups(): List<String> {
        val html = repoFile("website/dashboard.html").readText().replace("\r\n", "\n")
        val at = html.indexOf("id=\"setSubs\"")
        assertTrue("the office's settings sub-tab bar has moved or gone", at >= 0)
        val bar = html.substring(at, html.indexOf("</div>", at))
        return Regex("data-set-go=\"([a-z]+)\"").findAll(bar).map { it.groupValues[1] }.toList()
    }

    @Test
    fun `the phone's groups are the office's groups, in the office's order`() {
        assertEquals(
            "the phone and the office no longer offer the same six groups of " +
                "settings, so somebody who sets up at a desk and changes one thing " +
                "in the van is looking for two different sets of names",
            officeGroups(),
            SettingsGroup.values().map { it.webId }
        )
    }

    @Test
    fun `POSITIVE CONTROL -- the office page really was read`() {
        val groups = officeGroups()
        assertEquals("the sub-tab bar reader found the wrong number of tabs", 6, groups.size)
        assertTrue("the reader found no 'brand' tab, so it is matching something else", "brand" in groups)
        assertTrue(groups.all { it.isNotBlank() })
    }

    // =================================================================== 2 ===

    /**
     * The one card that belongs to no group, with its reason -- the a242
     * pattern, because "no group" is otherwise indistinguishable from
     * "nobody got round to it".
     */
    private val UNGROUPED = mapOf(
        SettingsCardId.HELP_FEEDBACK to
            "links out to Help and Feedback and stores no setting, so it sits in " +
                "the footer with Save and the version line. The office does the " +
                "same: help is in its header menu, outside the six sub-tabs.",
    )

    @Test
    fun `every card lands in exactly one group`() {
        // The group is a property of the id, so "exactly one" is a type
        // guarantee and cannot be restated here. What CAN rot is the set of
        // cards that claim no group at all.
        val homeless = SettingsCardId.values().filter { it.group == null && it !in UNGROUPED }
        assertEquals(
            "these settings cards are in no group, so they are drawn under whatever " +
                "heading happens to be above them -- or under none: " +
                homeless.joinToString { it.name },
            emptyList<SettingsCardId>(),
            homeless
        )
        val stale = UNGROUPED.keys.filter { it.group != null }
        assertEquals(
            "these are excused from having a group but now have one: " + stale.joinToString { it.name },
            emptyList<SettingsCardId>(),
            stale
        )
    }

    // =================================================================== 3 ===

    @Test
    fun `no group is left empty`() {
        val empty = SettingsGroup.values().filter { g -> SettingsCardId.values().none { it.group == g } }
        assertEquals(
            "a heading with nothing under it is a promise the screen does not keep: " +
                empty.joinToString { it.name },
            emptyList<SettingsGroup>(),
            empty
        )
    }

    @Test
    fun `the screen emits headings in one place only`() {
        // One GroupHeading call site, driven by the group loop. Two, and a
        // card can be drawn under a heading the enum knows nothing about,
        // which is how the five old groups drifted from the office's six.
        val src = code(screenSource())
        // The call form, not the bare name: GroupHeading is DECLARED in this
        // file too (PersonalSettingsScreen shares it), and counting the
        // declaration made this read 2 for a screen that was correct.
        assertEquals(
            "SettingsScreen draws a group heading somewhere other than the group loop",
            1,
            Regex("GroupHeading\\(stringResource").findAll(src).count()
        )
    }

    // =================================================================== 4 ===

    @Test
    fun `every card the screen draws is a card the enum knows about`() {
        val src = code(screenSource())
        val sectionCards = Regex("SectionCard\\(\\s*(?:title\\s*=\\s*)?stringResource")
            .findAll(src).count()
        val paymentCard = Regex("PaymentMethodsCard\\(").findAll(src).count()
        assertEquals(
            "the screen draws ${sectionCards + paymentCard} cards and the enum " +
                "declares ${SettingsCardId.values().size}. A card drawn outside the " +
                "enum is in no group, and a card in the enum that is drawn nowhere " +
                "is unreachable",
            SettingsCardId.values().size,
            sectionCards + paymentCard
        )
    }

    @Test
    fun `every declared card is dispatched exactly once`() {
        val src = code(screenSource())
        val wrong = SettingsCardId.values().filter { id ->
            Regex("SettingsCardId\\.${id.name}\\s*->").findAll(src).count() != 1
        }
        assertEquals(
            "these cards are not dispatched exactly once in the content `when`, so " +
                "one of them draws nothing or draws twice: " + wrong.joinToString { it.name },
            emptyList<SettingsCardId>(),
            wrong
        )
    }

    @Test
    fun `the group loop walks the enum rather than a hand-written list`() {
        val src = code(screenSource())
        assertTrue(
            "the screen no longer builds its groups by walking SettingsGroup, so the " +
                "enum has stopped being what decides the screen",
            Regex("SettingsGroup\\.values\\(\\)").containsMatchIn(src)
        )
    }

    @Test
    fun `POSITIVE CONTROL -- the source scan can fail`() {
        val raw = screenSource()
        val src = code(raw)
        assertTrue("the scan read an empty file", src.length > 20_000)
        assertEquals(0, Regex("ThisIdentifierDoesNotExist").findAll(src).count())
        val onlyInAComment = "Saving is the end of the job, so leave"
        assertTrue("$onlyInAComment has been reworded; pick another comment", raw.contains(onlyInAComment))
        assertFalse(
            "comment stripping is not working, so prose can satisfy these checks",
            src.contains(onlyInAComment)
        )
        // The MIME wildcard trap a242 records: a `/*` inside a string literal
        // must not swallow the rest of the file. The Help card is near the end
        // of the list, after that literal.
        assertTrue(
            "the scan stopped early, so everything after the restore picker's MIME " +
                "wildcard went unread",
            src.contains("SettingsCardId.HELP_FEEDBACK")
        )
    }
}
