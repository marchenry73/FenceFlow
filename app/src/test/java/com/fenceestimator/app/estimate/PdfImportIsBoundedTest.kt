package com.fenceestimator.app.estimate

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.File

/**
 * THE ONE PLACE UNTRUSTED BYTES MEET PDFBOX HAS TO BE BOUNDED.
 *
 * Found 26 Nov 2026 doing launch item 56, the dependency review.
 * `InvoiceParser.extractText` parses a supplier's invoice chosen from the
 * phone's file picker -- a file from outside the company, whose contents
 * nobody here chose -- through `pdfbox-android` 2.0.27.0 and, for anything
 * signed or encrypted, Bouncy Castle 1.72 underneath it. Both carry known
 * allocation and infinite-loop bugs at those versions.
 *
 * It had **no size cap, no page cap and no timeout**, and `CatalogViewModel`
 * caught `Exception` -- which an `OutOfMemoryError` is not. So an allocation
 * bomb in a malformed PDF took the app down rather than being refused.
 *
 * The limits are the office's own, for the same kind of file from the same
 * kind of source: `PP_MAX_BYTES` (5 MB) and `PP_PDF_MAX_PAGES` (40) in
 * `website/dashboard.html`, where they have been since the price-list import
 * shipped. This test holds them EQUAL on both sides, because two halves of
 * one product bounding the same file at different numbers is its own drift
 * (the pattern `a88` holds for the overtime rule).
 */
class PdfImportIsBoundedTest {

    private fun repoFile(rel: String): File =
        listOf(File(rel), File("../$rel")).firstOrNull { it.isFile }
            ?: throw AssertionError("$rel not found from ${File(".").absolutePath}")

    private val office: String by lazy { repoFile("website/dashboard.html").readText() }

    private fun viewModelSource(): String =
        repoFile("app/src/main/java/com/fenceestimator/app/ui/catalog/CatalogViewModel.kt").readText()

    private fun parserSource(): String =
        repoFile("app/src/main/java/com/fenceestimator/app/estimate/InvoiceParser.kt").readText()

    /** Comments stripped, so no check can be satisfied by the prose above it. */
    private fun code(text: String): String {
        val noBlocks = Regex("""/\*[\s\S]*?\*/""").replace(text, "")
        return noBlocks.lines().filterNot { it.trimStart().startsWith("//") }.joinToString("\n")
    }

    // ---- the cap itself, run for real ------------------------------------

    @Test
    fun `a stream under the cap reads to the end`() {
        val bytes = ByteArray(1000) { 7 }
        val out = InvoiceParser.CappedStream(ByteArrayInputStream(bytes), 5000).readBytes()
        assertEquals(1000, out.size)
        assertTrue("the bytes themselves must come through unchanged", out.all { it == 7.toByte() })
    }

    @Test
    fun `a stream exactly at the cap is allowed`() {
        // The limit is a limit, not a budget to stay under: a 5 MB price list
        // is a legitimate file and refusing it would be a bug of its own.
        val bytes = ByteArray(2048) { 1 }
        val out = InvoiceParser.CappedStream(ByteArrayInputStream(bytes), 2048).readBytes()
        assertEquals(2048, out.size)
    }

    @Test
    fun `one byte over the cap refuses, and says how far it got`() {
        val bytes = ByteArray(2049) { 1 }
        val e = assertThrows(InvoiceParser.TooBig::class.java) {
            InvoiceParser.CappedStream(ByteArrayInputStream(bytes), 2048).readBytes()
        }
        assertTrue("the refusal must carry the size seen: ${e.bytesSeen}", e.bytesSeen > 2048)
    }

    @Test
    fun `the cap holds for single-byte reads too`() {
        // PDFBox does not only read in blocks, and a cap that only counted the
        // array overload would be bypassed by a parser that reads a byte at a
        // time.
        val s = InvoiceParser.CappedStream(ByteArrayInputStream(ByteArray(10)), 4)
        var read = 0
        val e = assertThrows(InvoiceParser.TooBig::class.java) {
            while (s.read() >= 0) read++
        }
        assertEquals("it must stop at the limit, not after the whole stream", 4, read)
        assertEquals(5L, e.bytesSeen)
    }

    @Test
    fun `end of stream is not counted as a byte`() {
        // read() returning -1 must not be added to the total, or a stream
        // ending exactly on the limit would refuse itself.
        val s = InvoiceParser.CappedStream(ByteArrayInputStream(ByteArray(0)), 1)
        assertEquals(-1, s.read())
        assertEquals(-1, s.read(ByteArray(8), 0, 8))
    }

    // ---- the two sides agree on the numbers ------------------------------

    @Test
    fun `the byte cap is the same number the office uses`() {
        assertEquals(5L * 1024 * 1024, InvoiceParser.MAX_BYTES)
        assertTrue(
            "website/dashboard.html no longer sets PP_MAX_BYTES to 5 MB, so the phone and the " +
                "office now bound the same supplier file differently. Change both or neither.",
            office.contains("const PP_MAX_BYTES = 5 * 1024 * 1024"),
        )
    }

    @Test
    fun `the page cap is the same number the office uses`() {
        assertEquals(40, InvoiceParser.MAX_PAGES)
        assertTrue(
            "website/dashboard.html no longer sets PP_PDF_MAX_PAGES to 40.",
            office.contains("const PP_PDF_MAX_PAGES = 40"),
        )
    }

    @Test
    fun `CANARY -- the office file really was read`() {
        // Both checks above pass trivially if `office` is empty or the wrong
        // file: a missing constant and an unread file look identical to
        // `contains`. MEMORY.md "Positive control in every probe".
        assertTrue("website/dashboard.html read as ${office.length} characters", office.length > 100_000)
        assertTrue(
            "THE CANARY DID NOT FIRE: a string that must be in that file was not found, " +
                "so the two checks above prove nothing",
            office.contains("PP_PDF_MAX_PAGES"),
        )
    }

    // ---- the parse applies them in the right order -----------------------

    @Test
    fun `extractText caps the bytes before PDFBox sees them`() {
        val src = code(parserSource())
        assertTrue(
            "PDDocument.load no longer reads through CappedStream, so the byte cap is not " +
                "applied to the parse at all",
            src.contains("PDDocument.load(CappedStream(input, MAX_BYTES))"),
        )
    }

    @Test
    fun `the page count is checked before the text is stripped`() {
        val src = code(parserSource())
        val pageCheck = src.indexOf("numberOfPages > MAX_PAGES")
        val strip = src.indexOf("PDFTextStripper()")
        assertTrue("the page check is gone", pageCheck > 0)
        assertTrue("PDFTextStripper is gone", strip > 0)
        assertTrue(
            "the page cap must be checked BEFORE the text is stripped, or a 20,000-page " +
                "document is fully parsed and then refused",
            pageCheck < strip,
        )
    }

    // ---- and the caller tells the three refusals apart -------------------

    @Test
    fun `the import catches OutOfMemoryError, which is not an Exception`() {
        val vm = code(viewModelSource())
        assertTrue(
            "CatalogViewModel no longer catches OutOfMemoryError. `catch (e: Exception)` does " +
                "NOT catch it -- an Error is not an Exception -- and the known bugs in " +
                "pdfbox-android 2.0.27.0 and Bouncy Castle 1.72 at this parse are allocation " +
                "bombs, which arrive as exactly that. Without this the app dies holding a " +
                "supplier's invoice.",
            vm.contains("catch (e: OutOfMemoryError)"),
        )
    }

    /**
     * The body of one `catch` arm, up to the next `catch` or the `finally`.
     *
     * NOT a search of the whole function. The first version of the check below
     * asked whether `cat_import_too_big` appeared anywhere in
     * `CatalogViewModel`, and a mutation that replaced it *inside the TooBig
     * arm* with the generic `cat_import_failed` stayed GREEN -- because the
     * same string is used (correctly) by the `OutOfMemoryError` arm further
     * down, and `contains` found that one. Eight of nine mutations bit; this
     * is the ninth, and it was a hole in the test rather than in the code.
     * MEMORY.md "Grep the region, not the body".
     */
    private fun catchArm(src: String, header: String): String {
        val at = src.indexOf(header)
        assertTrue("`$header` is gone from CatalogViewModel", at > 0)
        val rest = src.substring(at + header.length)
        val end = listOf(rest.indexOf("} catch"), rest.indexOf("} finally"))
            .filter { it >= 0 }.minOrNull() ?: rest.length
        return rest.substring(0, end)
    }

    @Test
    fun `a size refusal and a broken file get different sentences`() {
        val vm = code(viewModelSource())
        val tooBig = catchArm(vm, "catch (e: InvoiceParser.TooBig)")
        assertTrue(
            "the size refusal must not be reported as cat_import_failed (\"That PDF could not " +
                "be read\") -- somebody who picked a 200 MB scan needs to know it was the size, " +
                "or they pick the same file again. The TooBig arm sets: $tooBig",
            tooBig.contains("R.string.cat_import_too_big"),
        )
        assertFalse(
            "the TooBig arm now reports the generic 'could not be read' sentence",
            tooBig.contains("R.string.cat_import_failed"),
        )
        val tooLong = catchArm(vm, "catch (e: InvoiceParser.TooLong)")
        assertTrue(
            "the page refusal needs its own sentence, with the real page count in it",
            tooLong.contains("R.string.cat_import_too_long, e.pages"),
        )
        assertFalse(tooLong.contains("R.string.cat_import_failed"))
        // And the generic arm must still exist for a genuinely broken file --
        // three refusals, three sentences.
        val generic = catchArm(vm, "catch (e: Exception)")
        assertTrue(
            "a broken or scanned PDF must still get cat_import_failed",
            generic.contains("R.string.cat_import_failed"),
        )
    }

    @Test
    fun `the two new strings exist in all three languages`() {
        for (dir in listOf("values", "values-es", "values-fr")) {
            val xml = repoFile("app/src/main/res/$dir/strings.xml").readText()
            for (key in listOf("cat_import_too_big", "cat_import_too_long")) {
                assertTrue("$key missing from $dir/strings.xml", xml.contains("name=\"$key\""))
            }
            assertTrue(
                "cat_import_too_long in $dir must carry the page count placeholder",
                // A raw string would read `$d` as a template reference, so this
                // one is a normal string: \\ is a backslash, \$ is a dollar.
                Regex("name=\"cat_import_too_long\">[^<]*%1\\\$d").containsMatchIn(xml),
            )
        }
    }
}
