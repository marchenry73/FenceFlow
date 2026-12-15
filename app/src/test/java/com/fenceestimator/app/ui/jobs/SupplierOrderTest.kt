package com.fenceestimator.app.ui.jobs

import com.fenceestimator.app.data.EstimateLineItem
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.MaterialRole
import com.fenceestimator.app.ui.crew.pullSheetOf
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The email to the supplier named the fences, promised an attachment and attached nothing. */
class SupplierOrderTest {

    private val job = Job(id = 1, customerName = "Smith")
    private fun run(id: Long, label: String, height: Float = 6f, teardown: Boolean = false) =
        FenceRun(id = id, jobId = 1, label = label, panelHeightFt = height, isTeardown = teardown, manualLinearFeet = 100f)
    private fun line(run: Long?, what: String, quantity: Double, role: MaterialRole = MaterialRole.LINE_POST) =
        EstimateLineItem(jobId = 1, fenceRunId = run, description = what, quantity = quantity, unit = "ea", role = role,
            unitPrice = 77.77, supplierUnitPrice = 55.55)

    private fun order(runs: List<FenceRun>, lines: List<EstimateLineItem>) =
        supplierOrder(pullSheetOf(job, runs, lines, emptyList()))

    @Test
    fun `each material is asked for once, with how many`() {
        val o = order(
            listOf(run(1, "Back"), run(2, "Side", height = 4f)),
            listOf(line(1, "5x5 post", 12.0), line(2, "5x5 post", 10.0), line(1, "Concrete", 2.5, MaterialRole.CONCRETE_BAG))
        )
        assertEquals(listOf("- 5x5 post: 22 ea", "- Concrete: 2.5 ea"), o.lines)
        assertTrue(o.missing.isEmpty())
    }

    @Test
    fun `no price of any kind reaches the supplier`() {
        val text = order(listOf(run(1, "Back")), listOf(line(1, "5x5 post", 3.0))).lines.joinToString()
        for (price in listOf("77", "55", "$")) assertFalse(price, text.contains(price))
    }

    @Test
    fun `the old fence coming out is not ordered`() {
        val o = order(listOf(run(1, "Back"), run(2, "Old", teardown = true)), listOf(line(1, "Post", 3.0), line(2, "Old post", 9.0)))
        assertEquals(listOf("- Post: 3 ea"), o.lines)
    }

    @Test
    fun `a fence with no materials yet is named before the email goes`() {
        val o = order(listOf(run(1, "Back"), run(2, "Side")), listOf(line(1, "Post", 3.0)))
        assertEquals(listOf("Side"), o.missing)
        assertTrue(order(listOf(run(1, "Back")), emptyList()).lines.isEmpty())
    }

    @Test
    fun `quantities read the way people write them`() {
        assertEquals(listOf("22", "2.5", "100", "0.33"), listOf(22.0, 2.5, 100.0, 1.0 / 3).map(::quantityWord))
    }
}
