package com.fenceestimator.app.estimate

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * ONE LENGTH OF FENCE, ONE NUMBER, WHEREVER THE CUSTOMER READS IT.
 *
 * The same job's footage was printed three ways:
 *
 *  - the quote link the customer approves (`website/quote.html`) rounds to
 *    whole feet, both the total chip (`Math.round(totalFt)`, ~line 969) and
 *    each run's line (`Math.round(ft)`, ~line 1005);
 *  - the contract and invoice PDF printed each RUN in whole feet
 *    (`"%.0f".format(feet)`) and then the billed TOTAL to one decimal
 *    (`"%.1f"`), so the document disagreed with itself as well as with the
 *    quote.
 *
 * So a 200.5 ft job was approved as "201 ft" and then signed as "200.5 ft",
 * with the runs above the total adding up to 201. Nobody is defrauded by half
 * a foot, but this is the one page the customer reads carefully, and a figure
 * that changes between the link they approved and the contract they sign is a
 * question the contractor has to answer standing in somebody's garden. The
 * price did not change; the only thing wrong was the number next to it.
 *
 * WHOLE FEET IS THE RULE, because that is what the customer already approved
 * and what the PDF's own per-run lines already said. Java's `%.0f` and
 * JavaScript's `Math.round` both round a half up, so 200.5 reads 201 on the
 * link and 201 on the contract.
 *
 * WHAT WAS WATCHED FAILING, honestly: the two source checks were red against
 * the old code -- the billed total was printing `%.1f` and neither print went
 * through a named rule. [displayFeet]'s own cases could not be watched
 * failing, because the function did not exist to be called and a compile error
 * is not a failing test; they are pinned at absolute strings instead, and one
 * of them asserts outright that the new rule DISAGREES with the old `%.1f` on
 * a half-foot, so they are not merely restating whatever the code does.
 *
 * Absolute strings, not agreement between the two call sites. Routing two
 * copies of a rule through one definition makes any comparison between them
 * true whether or not the rule itself is right.
 */
class FootageReadsTheSameEverywhereTest {

    // ------------------------------------------------------------------
    // The rule.
    // ------------------------------------------------------------------

    @Test
    fun `footage reads as whole feet, rounded the way the quote link rounds`() {
        assertEquals("a half foot rounds up, as Math.round does", "201", displayFeet(200.5f))
        assertEquals("202", displayFeet(201.5f))
        assertEquals("200", displayFeet(200.4f))
        assertEquals("200", displayFeet(200.0f))
        assertEquals("a job with no fence on it yet", "0", displayFeet(0f))
        assertEquals("rounds up to the first foot, not down to none", "1", displayFeet(0.6f))
    }

    /**
     * TEETH, since this rule could not be watched failing: assert it is
     * actually different from what the contract used to print. Without this,
     * every case above would still pass if `displayFeet` were `"%.1f"`.
     */
    @Test
    fun `the new rule is not the old one`() {
        assertEquals("what the contract used to print", "200.5",
            String.format(java.util.Locale.US, "%.1f", 200.5f))
        assertFalse(
            "displayFeet is still printing a decimal, which is the thing that disagreed " +
                "with the quote link",
            displayFeet(200.5f).contains(".")
        )
    }

    @Test
    fun `thousands are printed without a separator, as the quote link does`() {
        // Math.round(1234.5) is 1235 and carries no grouping comma; %.0f does
        // not insert one either. A contract reading "1,235" against a quote
        // reading "1235" would be the same bug in a different coat.
        assertEquals("1235", displayFeet(1234.5f))
    }

    // ------------------------------------------------------------------
    // Both prints on the document go through it.
    // ------------------------------------------------------------------

    @Test
    fun `the billed total on the contract is printed by that rule`() {
        val line = statementContaining(codeOf(src("estimate/PdfExporter.kt")), "labels.totalLinearFeet")

        assertTrue(
            "the billed footage on the contract and the invoice is not printed by displayFeet: " +
                line.trim(),
            line.contains("displayFeet(")
        )
        assertFalse(
            "the billed footage is still formatted inline, so it can drift from the quote " +
                "link again: " + line.trim(),
            line.contains("%.1f") || line.contains("%.0f")
        )
    }

    @Test
    fun `each run's footage on the contract is printed by the same rule`() {
        val line = statementContaining(codeOf(src("estimate/PdfExporter.kt")), "linear ft")

        assertTrue(
            "a run's footage is not printed by displayFeet, so the runs can drift from the " +
                "total above them: " + line.trim(),
            line.contains("displayFeet(")
        )
    }

    @Test
    fun `the contract prints no half feet at all`() {
        // The exporter's other number formats are deliberately left alone and
        // are not this rule: `%.2f` on a line item's QUANTITY (two and a half
        // posts is a real quantity), and `%.0f` on a panel HEIGHT and a gate
        // WIDTH, which are different measurements that already print whole.
        // Money goes through NumberFormat.getCurrencyInstance and never a
        // format string. So `%.1f` had exactly one use in this file -- the
        // billed footage -- and none is the right number of them.
        val code = codeOf(src("estimate/PdfExporter.kt"))
        assertEquals(
            "a one-decimal format is back in the contract. If this is a new figure and " +
                "not the footage, say so here; if it is a length the customer reads, it " +
                "belongs in displayFeet with the rest",
            0, Regex("""%\.1f""").findAll(code).count()
        )
    }

    // ------------------------------------------------------------------
    // Reading the source.
    // ------------------------------------------------------------------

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

    /**
     * The one line of code holding [needle].
     *
     * Raises, naming what it could not find, rather than returning a guess: a
     * probe that cannot read the code must say so instead of reporting a
     * verdict that happens to be wrong.
     */
    private fun statementContaining(code: String, needle: String): String {
        val at = code.indexOf(needle)
        if (at < 0) error("the line I was checking is gone or was reworded: $needle")
        if (code.indexOf(needle, at + needle.length) >= 0) {
            error("more than one line holds $needle, so this check cannot say which it read")
        }
        val start = code.lastIndexOf('\n', at) + 1
        val end = code.indexOf('\n', at).let { if (it < 0) code.length else it }
        return code.substring(start, end)
    }
}
