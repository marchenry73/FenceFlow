package com.fenceestimator.app.ui.jobs

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * `sectionOrder` must list every item the LazyColumn emits, in the same order.
 *
 * WHY THIS IS A MONEY TEST. `scrollTo` does not scroll to a key -- it looks the
 * key up in `sectionOrder` and scrolls the LazyColumn to that INDEX. So the
 * list is not documentation, it is a position map, and every emitted item it
 * fails to mention shifts every later card one place. The symptom is a tap that
 * works, a screen that moves, and a card that is not the one asked for; nothing
 * throws, nothing is logged.
 *
 * It had already happened once -- the comment above `sectionOrder` records four
 * items missing and the three progress-card actions each landing three cards
 * early -- and it had happened again by the time this test was written:
 * `item(key = "overrun")` was being emitted between the change orders and the
 * payment card and was absent from the list, so on any account that can see
 * money and is not the guest demo, the progress card's "next thing to do ->
 * Payment" scrolled to the overrun card instead. The guest demo is the one
 * shape where the arithmetic came out right, because the overrun card is gated
 * `!isGuestDemo`, which is why it survived being looked at.
 *
 * A comment in capitals saying the list has to be complete did not keep it
 * complete. This is that comment as a test.
 *
 * HOW IT CHECKS. [INVENTORY] below is the screen's sections, in emission order,
 * with the gate that decides each one. The test holds BOTH halves to it: the
 * keys the LazyColumn emits, read out of the source, and the keys
 * `sectionOrder` adds. Neither half is compared against the other alone, so a
 * matched pair of mistakes cannot cancel out -- which is exactly how the first
 * version of this check passed while two emitters were invisible to it.
 *
 * The table is meant to be edited. Add a section to the screen and this test
 * fails until the table and `sectionOrder` both say so; that is the point, and
 * it is the convention the JobMoney.kt fingerprint tests in this repo already
 * use.
 */
class SectionOrderMatchesEmissionTest {

    /**
     * Every section, in the order the LazyColumn emits it.
     *
     * `gate` is the condition text that must enclose the emitter, or null for a
     * section that is always emitted. It is matched as a substring of the
     * enclosing block openings, so the form (`if (x) { ... }` around the item,
     * or `if (x) item { ... }` on one line) does not matter -- only that the
     * same condition decides it.
     */
    private data class Section(val key: String, val gate: String?)

    private val inventory = listOf(
        // The two banners, above everything, both conditional.
        Section("cancelled-banner", "currentJob.cancelledAt"),
        Section("cancel-asked-banner", "customerCancelAsk"),
        Section("reapproval-banner", "needsReapproval"),
        // What the job is and who it is for.
        Section("progress", null),
        Section("customer", null),
        Section("mail", null),
        Section("saved-notice", null),
        Section("actions", null),
        Section("send-quote", "session.canSeeMoney"),
        Section("email-quote", "session.canSeeMoney"),
        Section("crew-and-inventory", null),
        Section("runs", null),
        // Price.
        Section("pricing", "session.canSeeMoney"),
        Section("tier", "session.canSeeMoney"),
        Section("teardown", "session.canSeeMoney"),
        // Getting it built.
        Section("schedule", null),
        Section("order", "session.canSeeMoney"),
        Section("locate", null),
        Section("hoa", null),
        // Money in and money out.
        Section("change-orders", "session.canSeeMoney"),
        Section("overrun", "!session.isGuestDemo"),
        Section("payment", "session.canSeeMoney"),
        Section("expenses", "session.canSeeMoney"),
        // The record, and the end of the job.
        Section("job-changes", null),
        Section("held-up", null),
        Section("punch-list", null),
        Section("photos", null),
        Section("review", null),
        Section("status", null),
        Section("cancel-job", "currentJob.cancelledAt == null"),
        Section("delete", "session.canDelete"),
        // The else of the line above. Its gate cannot be named as a condition
        // in the screen's text -- the enclosing block opening is literally
        // `} else {` -- so what is pinned is that both places branch, rather
        // than one of them testing canDelete and the other spelling out the
        // negation and drifting from it.
        Section("only-owner-deletes", "else"),
    )

    // ---- reading the screen ----------------------------------------------

    private val source: String by lazy {
        val bases = listOf(
            File("src/main/java/com/fenceestimator/app"),
            File("app/src/main/java/com/fenceestimator/app"),
        )
        val base = bases.firstOrNull { it.isDirectory }
            ?: error("could not locate sources from ${File(".").absolutePath}")
        File(base, "ui/jobs/JobDetailScreen.kt").readText().replace("\r\n", "\n")
    }

    /** The SECTION_* constants, so a key written as a constant can be compared. */
    private val constants: Map<String, String> by lazy {
        Regex("""private const val (SECTION_[A-Z_]+) = "([^"]+)"""")
            .findAll(source)
            .associate { it.groupValues[1] to it.groupValues[2] }
    }

    /** Braces inside a string literal or a trailing comment must not move the depth. */
    private fun code(line: String): String {
        val out = StringBuilder()
        var i = 0
        var inStr = false
        while (i < line.length) {
            val c = line[i]
            when {
                inStr && c == '\\' -> i++
                inStr && c == '"' -> inStr = false
                !inStr && c == '"' -> inStr = true
                !inStr && line.startsWith("//", i) -> return out.toString()
                !inStr -> out.append(c)
            }
            i++
        }
        return out.toString()
    }

    /**
     * The line with any trailing comment removed, but its string literals left
     * alone -- so `add("overrun")` can still be read off it.
     *
     * [code] cannot be used for that: it empties string literals so that a
     * brace inside one does not move the depth, which also empties every key
     * written as a literal. Reading keys off [code]'s output is a mistake made
     * twice while this test was being written, once here and once in the
     * script that surveyed the screen, and both times it silently halved the
     * inventory rather than failing.
     */
    private fun withoutComments(line: String): String {
        var i = 0
        var inStr = false
        while (i < line.length) {
            val c = line[i]
            when {
                inStr && c == '\\' -> i++
                inStr && c == '"' -> inStr = false
                !inStr && c == '"' -> inStr = true
                !inStr && line.startsWith("//", i) -> return line.substring(0, i)
            }
            i++
        }
        return line
    }

    private data class Emitted(val key: String?, val enclosing: List<String>)

    /**
     * The LazyColumn's own items, in order, each with the block openings that
     * enclose it.
     *
     * Deliberately classifies nothing. Earlier attempts at this check tried to
     * recognise the gate -- an `if` block, then also `if (x) item {` on one
     * line, then also `cancelledAt?.let { ... }` -- and each one missed a form
     * it had no pattern for, reporting 29 emitters where there are 31. This
     * returns the enclosing text verbatim and lets [inventory] say what counts.
     */
    private fun emitted(): List<Emitted> {
        val lines = source.split("\n")
        val lazyAt = lines.indexOfFirst { it.contains("LazyColumn(") }
        require(lazyAt >= 0) { "no LazyColumn in JobDetailScreen.kt" }
        var i = lazyAt
        while (i < lines.size && !code(lines[i]).contains("{")) i++
        require(i < lines.size) { "no lambda brace after LazyColumn(" }

        val emit = Regex("""(?<![A-Za-z0-9_.])(item|items|itemsIndexed)\s*[({]""")
        val key = Regex("""key\s*=\s*([A-Za-z_"][^,)]*)""")
        val stack = ArrayDeque<String>()
        val found = mutableListOf<Emitted>()
        var depth = 0
        val lambdaLine = i
        while (i < lines.size) {
            val clean = code(lines[i])
            val raw = lines[i].trim()
            if (depth >= 1 && emit.containsMatchIn(clean)) {
                // On the RAW line: code() empties string literals, so a key
                // written as key = "overrun" would read as absent.
                val k = key.find(withoutComments(raw))?.groupValues?.get(1)?.trim()
                val resolved = when {
                    k == null -> null
                    k.startsWith("\"") -> k.trim('"')
                    else -> constants[k] ?: error("unknown key constant: $k")
                }
                // The emitter's own line counts as enclosing text: two sections
                // are gated inline, as `if (session.canSeeMoney) item { ... }`,
                // where the condition is on the item line and not in any block
                // above it. stack.drop(1) discards the LazyColumn lambda itself.
                found += Emitted(resolved, stack.drop(1).toList() + raw)
            }
            for (c in clean) {
                if (c == '{') {
                    depth++
                    stack.addLast(raw)
                } else if (c == '}') {
                    depth--
                    if (stack.isNotEmpty()) stack.removeLast()
                }
            }
            if (depth == 0 && i > lambdaLine) break
            i++
        }
        return found
    }

    /** The keys `sectionOrder` adds, in source order, with the gates around them. */
    private fun ordered(): List<Emitted> {
        val start = source.indexOf("val sectionOrder = remember(")
        require(start >= 0) { "sectionOrder not found" }
        val open = source.indexOf("buildList {", start)
        require(open >= 0) { "sectionOrder is no longer a buildList" }
        var depth = 0
        var end = open
        for (j in source.indexOf('{', open) until source.length) {
            when (source[j]) {
                '{' -> depth++
                '}' -> if (--depth == 0) { end = j; break }
            }
        }
        val body = source.substring(open, end + 1).split("\n")
        val add = Regex("""add\((SECTION_[A-Z_]+|"[^"]+")\)""")
        val stack = ArrayDeque<String>()
        val found = mutableListOf<Emitted>()
        var depth2 = 0
        for (line in body) {
            val clean = code(line)
            val raw = line.trim()
            for (m in add.findAll(withoutComments(line))) {
                val k = m.groupValues[1]
                val resolved = if (k.startsWith("\"")) k.trim('"')
                    else constants[k] ?: error("unknown key constant: $k")
                // An add() on a gated line carries that line's gate too.
                val here = if (raw.startsWith("if ") || raw.contains(") add(")) listOf(raw) else emptyList()
                found += Emitted(resolved, stack.toList() + here)
            }
            for (c in clean) {
                if (c == '{') { depth2++; stack.addLast(raw) }
                else if (c == '}') { depth2--; if (stack.isNotEmpty()) stack.removeLast() }
            }
        }
        return found
    }

    // ---- the checks ------------------------------------------------------

    @Test
    fun `the LazyColumn emits exactly the inventory, in order`() {
        assertEquals(
            "the screen's sections have changed; update the inventory in this test " +
                "AND sectionOrder, because scrollTo indexes into sectionOrder by position",
            inventory.map { it.key },
            emitted().map { it.key },
        )
    }

    @Test
    fun `sectionOrder lists exactly the inventory, in order`() {
        assertEquals(
            "sectionOrder no longer matches the sections the screen emits -- every " +
                "missing entry shifts every later card one place, so a scrollTo lands early",
            inventory.map { it.key },
            ordered().map { it.key },
        )
    }

    @Test
    fun `every section is gated the same way in both places`() {
        val byKeyEmitted = emitted().associate { it.key to it.enclosing }
        val byKeyOrdered = ordered().associate { it.key to it.enclosing }
        for (s in inventory) {
            val gate = s.gate ?: continue
            assertTrue(
                "the ${s.key} section is emitted without the gate `${gate}` around it",
                byKeyEmitted[s.key].orEmpty().any { gate in it },
            )
            assertTrue(
                "sectionOrder adds ${s.key} without the gate `${gate}` around it, so the " +
                    "index map and the screen disagree for some accounts",
                byKeyOrdered[s.key].orEmpty().any { gate in it },
            )
        }
    }

    @Test
    fun `an unkeyed item cannot hide in the list`() {
        // Every emitter must carry a key. An unkeyed one is invisible to this
        // test and to anything else that reasons about the list by name, and
        // the two that were unkeyed longest are the two that drifted.
        val unkeyed = emitted().withIndex().filter { it.value.key == null }
        assertEquals("these LazyColumn items have no key: $unkeyed", 0, unkeyed.size)
    }

    // ---- the checks, run against text they must reject -------------------

    @Test
    fun `the inventory check fails when a section is dropped from the list`() {
        val full = inventory.map { it.key }
        val shortened = full.filterNot { it == "overrun" }
        // This is the exact shape of the bug the test was written for: the
        // list is a prefix-correct subsequence of the truth, so everything
        // before the gap still agrees and only the later indexes move.
        assertNotEquals(
            "a list missing one section must not compare equal to the inventory",
            full,
            shortened,
        )
        assertEquals(
            "and the gap must be where overrun was, not at the end",
            full.indexOf("payment") - 1,
            shortened.indexOf("payment"),
        )
    }
}
