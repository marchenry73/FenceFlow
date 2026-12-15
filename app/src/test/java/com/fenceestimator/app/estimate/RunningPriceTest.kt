package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.ChangeOrder
import com.fenceestimator.app.data.EstimateLineItem
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.geometry.FenceCodec
import com.fenceestimator.app.geometry.FencePoint
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The price on the drawing screen: the estimate's own figure, or nothing. */
class RunningPriceTest {

    private val job = Job(id = 1L, customerName = "Test", laborRatePerFt = 10.0, minimumJobCharge = 0.0,
        taxRatePercent = 0.0, markupPercent = 0.0)

    /** [feet] on the grid, at 20 px a foot. */
    private fun drawn(id: Long, feet: Float, teardown: Boolean = false) = FenceRun(
        id = id, jobId = 1L, isTeardown = teardown,
        pointsEncoded = FenceCodec.encodePoints(listOf(FencePoint(0f, 0f), FencePoint(feet * 20f, 0f)))
    )

    private fun line(runId: Long?, price: Double) =
        EstimateLineItem(jobId = 1L, fenceRunId = runId, description = "Panel", quantity = 1.0, unitPrice = price)

    private fun price(job: Job, runs: List<FenceRun>, lines: List<EstimateLineItem> = emptyList(),
                      orders: List<ChangeOrder> = emptyList()) = RunningPrice.of(job, runs, lines, orders)

    @Test
    fun `it is the estimate's total, and it follows the drawing`() {
        val lines = listOf(line(1L, 500.0))
        assertEquals(1500.0, price(job, listOf(drawn(1L, 100f)), lines)!!.amount, 0.001)
        val longer = listOf(drawn(1L, 130f))
        val estimate = EstimateEngine.computeTotals(job, lines, EstimateEngine.linearFeet(job, longer), emptyList(), longer)
        assertEquals(1800.0, price(job, longer, lines)!!.amount, 0.001)
        assertEquals(estimate.grandTotal, price(job, longer, lines)!!.amount, 0.0)
    }

    @Test
    fun `nothing drawn is no price, even with a minimum charge`() {
        assertNull(price(job.copy(minimumJobCharge = 200.0), listOf(FenceRun(id = 1L, jobId = 1L))))
        assertNull(price(job.copy(minimumJobCharge = 200.0), emptyList()))
    }

    @Test
    fun `typed feet have a price without a drawing`() {
        assertEquals(400.0, price(job, listOf(FenceRun(id = 1L, jobId = 1L, manualLinearFeet = 40f)))!!.amount, 0.001)
    }

    @Test
    fun `a photo without a scale has no price, not a partial one`() {
        val photo = job.copy(surveyImagePath = "/plan.jpg", calibrationPixelsPerFoot = null)
        val typed = FenceRun(id = 2L, jobId = 1L, manualLinearFeet = 40f)
        assertTrue("the fixture really is a photo job", DrawingScale.isPhotoJob(photo))
        assertNull(price(photo, listOf(drawn(1L, 100f), typed)))
        assertEquals(1400.0, price(photo.copy(calibrationPixelsPerFoot = 20f), listOf(drawn(1L, 100f), typed))!!.amount, 0.001)
    }

    @Test
    fun `it says when one of the sides has no materials`() {
        val two = listOf(drawn(1L, 10f), drawn(2L, 10f))
        assertTrue(price(job, two, listOf(line(1L, 50.0)))!!.materialsMissing)
        assertFalse(price(job, two, listOf(line(1L, 50.0), line(2L, 50.0)))!!.materialsMissing)
        assertFalse("a lump sum may cover both", price(job, two, listOf(line(null, 90.0)))!!.materialsMissing)
        assertFalse("the old fence needs none",
            price(job, listOf(drawn(1L, 10f), drawn(2L, 10f, teardown = true)), listOf(line(1L, 50.0)))!!.materialsMissing)
        assertFalse("nor does a side nobody has drawn yet",
            price(job, listOf(drawn(1L, 10f), FenceRun(id = 2L, jobId = 1L)), listOf(line(1L, 50.0)))!!.materialsMissing)
    }

    @Test
    fun `the agreed price stands beside it only while it stands and differs`() {
        val signed = job.copy(signedAt = 1_000L, acceptedTotal = 900.0)
        val runs = listOf(drawn(1L, 100f))
        assertEquals(900.0, price(signed, runs)!!.agreed!!, 0.001)
        assertNull("the same figure is not said twice", price(signed.copy(acceptedTotal = 1000.0), runs)!!.agreed)
        assertNull("the approval was withdrawn", price(signed.copy(reapprovalRequiredAt = 2_000L), runs)!!.agreed)
        assertNull("nobody agreed", price(job, runs)!!.agreed)
    }

    @Test
    fun `a cancelled job shows none`() {
        assertNull(price(job.copy(cancelledAt = 5L), listOf(drawn(1L, 100f))))
    }

    @Test
    fun `the screen hands it over only to somebody who may see money`() {
        val screen = File("src/main/java/com/fenceestimator/app/ui/survey/SurveyDrawScreen.kt").readText()
        assertTrue(screen.contains("price = runningPrice.takeIf { session.canSeeMoney }"))
        assertEquals("collected once, handed over once", 3, Regex("""\brunningPrice\b""").findAll(screen).count())
    }
}
