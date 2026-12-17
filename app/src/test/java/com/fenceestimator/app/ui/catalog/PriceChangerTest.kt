package com.fenceestimator.app.ui.catalog

import com.fenceestimator.app.data.MaterialCategory
import com.fenceestimator.app.data.MaterialItem
import com.fenceestimator.app.data.PriceChange
import com.fenceestimator.app.data.PriceRounding
import com.fenceestimator.app.data.planPriceChange
import com.fenceestimator.app.data.repriced
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** A second tap on "Change prices" or "Undo" took the Undo away, or blamed somebody else. */
class PriceChangerTest {

    private val store = listOf(10.0, 20.0).mapIndexed { i, price ->
        MaterialItem(id = i + 1L, syncId = "i$i", category = MaterialCategory.MISC, name = "Post $i", unitPrice = price)
    }.associateBy { it.id }.toMutableMap()
    private var gate: CompletableDeferred<Unit>? = null
    private var fail = false

    private val changer = PriceChanger { changes ->
        gate?.await()
        if (fail) error("disk full")
        changes.filter { change -> store[change.item.id]?.repriced(change)?.also { store[it.id] = it } != null }
    }

    private fun plan(percent: Double): List<PriceChange> = planPriceChange(store.values.toList(), percent, PriceRounding.CENT)
    private fun prices() = store.values.map { it.unitPrice }

    @Test
    fun `a second tap while the first is still writing keeps the undo`() = runBlocking {
        val plan = plan(10.0)
        gate = CompletableDeferred()
        val taps = List(2) { launch { changer.change(plan) } }
        yield()
        gate!!.complete(Unit)
        taps.forEach { it.join() }
        assertEquals(2, changer.last.value!!.written.size)

        gate = CompletableDeferred()
        val undos = List(2) { launch { changer.undo() } }
        yield()
        gate!!.complete(Unit)
        undos.forEach { it.join() }
        assertEquals("both prices came back, and it says so", 2, changer.last.value!!.putBack)
        assertEquals(listOf(10.0, 20.0), prices())
    }

    @Test
    fun `a second tap after the first is done changes nothing either`() = runBlocking {
        val plan = plan(10.0)
        changer.change(plan)
        val done = changer.last.value
        changer.change(plan)
        assertEquals(done, changer.last.value)
        changer.undo()
        val undone = changer.last.value
        changer.undo()
        assertEquals(undone, changer.last.value)
    }

    @Test
    fun `the same percentage again on purpose does work`() = runBlocking {
        changer.change(plan(10.0))
        changer.close()
        assertNull(changer.last.value)
        changer.change(plan(10.0))
        assertEquals(listOf(12.1, 24.2), prices())
        changer.undo()
        changer.change(plan(10.0))
        assertEquals(listOf(12.1, 24.2), prices())
    }

    @Test
    fun `a write that failed can be tried again, both ways`() = runBlocking {
        val plan = plan(10.0)
        fail = true
        assertTrue(runCatching { changer.change(plan) }.isFailure)
        assertNull(changer.last.value)
        fail = false
        changer.change(plan)
        fail = true
        assertTrue(runCatching { changer.undo() }.isFailure)
        assertNull("still to be undone", changer.last.value!!.putBack)
        fail = false
        changer.undo()
        assertEquals(listOf(10.0, 20.0), prices())
    }
}
