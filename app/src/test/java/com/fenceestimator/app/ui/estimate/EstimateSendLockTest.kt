package com.fenceestimator.app.ui.estimate

import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.estimate.EstimateEngine
import com.fenceestimator.app.geometry.FenceCodec
import com.fenceestimator.app.geometry.FencePoint
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * THE ESTIMATE HAS TWO SEND BUTTONS NOW, AND THEY MUST NOT DISAGREE.
 *
 * Phase 6 item 1 put the customer's price on a sticky bar at the bottom of
 * the estimate, with Send beside it, because the figure the customer is
 * quoted was at the end of a long scroll. The bar is display and placement
 * only -- no figure on this screen is computed differently.
 *
 * The danger is not the price, it is the BUTTON. This screen already refuses
 * to send twice over: a job signed and then re-priced cannot go until it is
 * signed again, and a $0 total that is only $0 because nothing could be
 * measured cannot go at all. Both refusals used to be two local `val`s
 * inside ExportSection, which is exactly the shape where a second button
 * grows its own copy and the copy is the one with a check missing. This app
 * has shipped that bug before, in the other direction, on a paid meter.
 *
 * So the decision is [estimateSendLock], a pure function, and both buttons
 * read `lock.blocked`. This file pins the function's answers AND pins that
 * there is only one of it -- the second half is the one with teeth, because
 * the arithmetic was already right before tonight.
 *
 * WHAT WAS WATCHED FAILING, by breaking the shipped code and re-running:
 *
 *   - `enabled = !lock.blocked` on TotalSendBar's Button changed to
 *     `enabled = true`
 *       -> "the sticky bar's Send reads the shared lock" red
 *   - `storedScaleUnusable` dropped from estimateSendLock's zeroQuoteBlocked
 *       -> "a stored scale of zero ..." red, naming the three bad scales
 *   - a second `JobMoney.signatureIsStale(...)` added beside the one
 *     `sendLock` in EstimateScreen, which is what "a second answer in the
 *     building" looks like before anyone wires it to a button
 *       -> "the refusals are computed in exactly one place" red
 *
 * Each was restored afterwards and the whole suite re-run.
 */
class EstimateSendLockTest {

    // ---------------------------------------------------------------- fixtures

    /** A photo survey. Uncalibrated unless a scale is given. */
    private fun job(
        signedAt: Long? = null,
        signedTotal: Double = 0.0,
        signedFeet: Float = 0f,
        scale: Float? = null,
        photo: String? = "co-1/job-1/survey.jpg",
    ) = Job(
        customerName = "Test",
        surveyStoragePath = photo,
        calibrationPixelsPerFoot = scale,
        signedAt = signedAt,
        signedContractTotal = signedTotal,
        signedLinearFeet = signedFeet,
    )

    /** A run with a line drawn on it: work that wants a scale. */
    private fun drawnRun() = FenceRun(
        jobId = 1L,
        fenceType = FenceType.VINYL,
        pointsEncoded = FenceCodec.encodePoints(listOf(FencePoint(0f, 0f), FencePoint(2000f, 0f))),
        panelWidthFt = 6f,
        postSpacingFt = 6f,
        concreteBagsPerPost = 1f,
    )

    /** Nothing on it at all: a job's first moment, not a mistake. */
    private fun emptyRun() = FenceRun(jobId = 1L, fenceType = FenceType.VINYL)

    /**
     * Totals as the screen hands them to the lock.
     *
     * The lock takes the whole [EstimateEngine.Totals] and reads two fields of
     * it; the other components are zero here, which is a safe fixture ONLY
     * while that stays true, so `the lock reads two figures off the totals and
     * no others` below pins it. Were the lock to start reading, say,
     * `laborCost`, these zeros would quietly answer for it.
     */
    private fun totals(grandTotal: Double, billableLinearFeet: Float) =
        EstimateEngine.Totals(
            materialsSubtotal = 0.0,
            taxableSubtotal = 0.0,
            tax = 0.0,
            laborCost = 0.0,
            teardownCost = 0.0,
            markupAmount = 0.0,
            discountAmount = 0.0,
            grandTotal = grandTotal,
            billableLinearFeet = billableLinearFeet,
        )

    // ------------------------------------------------------------- the answers

    @Test
    fun `POSITIVE CONTROL -- an ordinary priced job may be sent`() {
        // Without this the rest proves only that something is always refused.
        val lock = estimateSendLock(
            job = job(scale = 20f),
            runs = listOf(drawnRun()),
            totals = totals(4280.0, 180f),
        )
        assertFalse("needsResign", lock.needsResign)
        assertFalse("zeroQuoteBlocked", lock.zeroQuoteBlocked)
        assertFalse("a priced, measurable, unsigned job must be sendable", lock.blocked)
    }

    @Test
    fun `signed at one price and now at another is blocked until it is signed again`() {
        val lock = estimateSendLock(
            // 3625 is deliberately NOT on the ten-dollar grid, so the
            // old-engine escape in priceMovedSinceSigning cannot apply.
            job = job(signedAt = 1_700_000_000_000L, signedTotal = 3625.0, signedFeet = 180f, scale = 20f),
            runs = listOf(drawnRun()),
            totals = totals(4280.0, 180f),
        )
        assertTrue("the price moved off the signed figure", lock.needsResign)
        assertTrue(lock.blocked)
    }

    @Test
    fun `signed and unchanged is sendable`() {
        val lock = estimateSendLock(
            job = job(signedAt = 1_700_000_000_000L, signedTotal = 4280.0, signedFeet = 180f, scale = 20f),
            runs = listOf(drawnRun()),
            totals = totals(4280.0, 180f),
        )
        assertFalse("nothing moved, so nothing is refused", lock.blocked)
    }

    @Test
    fun `a zero total on an uncalibrated photo with work drawn on it cannot be sent`() {
        val lock = estimateSendLock(
            job = job(scale = null),
            runs = listOf(drawnRun()),
            totals = totals(0.0, 0f),
        )
        assertTrue("a $0 contract is never the right document to send", lock.zeroQuoteBlocked)
        assertTrue(lock.blocked)
    }

    @Test
    fun `a stored scale of zero, a negative one or NaN reaches the same zero quote and is blocked too`() {
        // A65's road: the stored figure is not null, so the photo test says
        // "calibrated" while every side measures zero feet.
        for (bad in listOf(0f, -5f, Float.NaN, Float.POSITIVE_INFINITY)) {
            val lock = estimateSendLock(
                job = job(scale = bad),
                runs = listOf(drawnRun()),
                totals = totals(0.0, 0f),
            )
            assertTrue("a stored scale of $bad prices every side at zero", lock.zeroQuoteBlocked)
        }
        // And a usable scale with a real price is not caught by it.
        assertFalse(
            estimateSendLock(job(scale = 20f), listOf(drawnRun()), totals(4280.0, 180f))
                .zeroQuoteBlocked
        )
    }

    @Test
    fun `CANARY -- a brand new job with nothing drawn is not refused`() {
        // Every job starts at $0 with nothing on it. Refusing that would put
        // a red "cannot send" line under the price of every new estimate.
        val lock = estimateSendLock(
            job = job(scale = null),
            runs = listOf(emptyRun()),
            totals = totals(0.0, 0f),
        )
        assertFalse("a job's first moment is not a mistake", lock.blocked)
    }

    @Test
    fun `a grid job with no photo is not caught by the photo refusal`() {
        val lock = estimateSendLock(
            job = job(scale = null, photo = null),
            runs = listOf(drawnRun()),
            totals = totals(1200.0, 100f),
        )
        assertFalse(lock.blocked)
    }

    // ------------------------------------------------- one lock, every button

    private fun screenSource(): String {
        val rel = "src/main/java/com/fenceestimator/app/ui/estimate/EstimateScreen.kt"
        val f = listOf(File(rel), File("app/$rel")).firstOrNull { it.isFile }
            ?: error("could not locate EstimateScreen.kt from ${File(".").absolutePath}")
        return f.readText().replace("\r\n", "\n")
    }

    /** Kotlin with comments and string literals blanked, so prose cannot satisfy a match. */
    private fun code(src: String): String = src
        .replace(Regex("\"\"\"[\\s\\S]*?\"\"\""), "\"\"")
        .replace(Regex("\"(?:\\\\.|[^\"\\\\\n])*\""), "\"\"")
        .replace(Regex("/\\*[\\s\\S]*?\\*/"), " ")
        .replace(Regex("(?m)(^|[^:])//[^\n]*"), "$1 ")

    @Test
    fun `the refusals are computed in exactly one place`() {
        // The two predicates behind the lock. Called twice anywhere in this
        // screen and there are two answers in the building, which is how the
        // weaker of them ends up in front of a customer.
        val src = code(screenSource())
        assertEquals(
            "JobMoney.signatureIsStale must be called once, inside estimateSendLock",
            1,
            Regex("signatureIsStale\\(").findAll(src).count()
        )
        assertEquals(
            "hasUnmeasurablePhotoWork must be called once, inside estimateSendLock",
            1,
            Regex("hasUnmeasurablePhotoWork\\(").findAll(src).count()
        )
        // And the one call is inside the lock, not somewhere else entirely.
        val fn = src.indexOf("fun estimateSendLock(")
        assertTrue("estimateSendLock is gone -- move this guard with it", fn > 0)
        assertTrue(
            "signatureIsStale is called outside estimateSendLock",
            src.indexOf("signatureIsStale(") > fn
        )
    }

    @Test
    fun `the lock reads two figures off the totals and no others`() {
        // THE FIXTURE ABOVE DEPENDS ON THIS. estimateSendLock takes the whole
        // Totals (a26 pins the line that reads it), but `totals(...)` in this
        // file leaves every other component at zero. If the lock grows a read
        // of one of them, the zeros answer for the real figure and every case
        // above goes on passing. So: name the fields it may read.
        val src = code(screenSource())
        val fn = src.indexOf("fun estimateSendLock(")
        assertTrue("estimateSendLock is gone -- move this guard with it", fn > 0)
        val body = src.substring(fn, src.indexOf("\n}\n", fn).let { if (it < 0) src.length else it })
        val fields = Regex("totals\\.([A-Za-z]+)").findAll(body).map { it.groupValues[1] }.toSet()
        assertEquals(
            "estimateSendLock reads a totals field the test fixture leaves at zero; " +
                "give totals(...) a real value for it before adding the read",
            setOf("grandTotal", "billableLinearFeet"),
            fields
        )
    }

    @Test
    fun `the sticky bar's Send reads the shared lock`() {
        val src = code(screenSource())
        val bar = src.indexOf("fun TotalSendBar(")
        assertTrue("TotalSendBar is gone: the estimate has no sticky total bar", bar > 0)
        val body = src.substring(bar, src.indexOf("\n}\n", bar).let { if (it < 0) src.length else it })
        assertTrue(
            "the bar's Send button does not gate on the shared lock, so it is a " +
                "second route to a contract with a weaker check in front of it",
            body.contains("enabled = !lock.blocked")
        )
        assertTrue(
            "the bar's Send does not call the screen's one send action",
            body.contains("onClick = onSendContract")
        )
    }

    @Test
    fun `every send button on the screen gates on the lock`() {
        val src = code(screenSource())
        // The contract button, the invoice button and the bar's Send. The
        // site plan deliberately does NOT: there is no figure on it to be
        // wrong, which is why it is counted out rather than left unstated.
        assertEquals(
            "three buttons send a document carrying a figure, so there should be " +
                "three reads of lock.blocked",
            3,
            Regex("!lock\\.blocked").findAll(src).count()
        )
    }

    @Test
    fun `the bar is the Scaffold's bottomBar, so it does not scroll away`() {
        val src = code(screenSource())
        assertTrue(
            "TotalSendBar is somewhere other than the Scaffold's bottomBar, which " +
                "is the one place it cannot be scrolled off",
            Regex("bottomBar\\s*=\\s*\\{\\s*TotalSendBar\\(").containsMatchIn(src)
        )
    }

    @Test
    fun `POSITIVE CONTROL -- the source scan can fail`() {
        // A scan that silently stops matching turns the checks above into
        // tests of nothing.
        val raw = screenSource()
        val src = code(raw)
        assertTrue("the scan read an empty file", src.length > 10_000)
        assertEquals(0, Regex("ThisIdentifierDoesNotExist").findAll(src).count())
        // The stripper really strips: a sentence that is only ever in a
        // comment is in the raw file and gone from the scanned text. Without
        // this, prose about a check would satisfy the check.
        val onlyInAComment = "A refusal, not a warning"
        assertTrue("$onlyInAComment has been reworded; pick another comment", raw.contains(onlyInAComment))
        assertFalse(
            "comment stripping is not working, so prose can satisfy these checks",
            src.contains(onlyInAComment)
        )
    }
}
