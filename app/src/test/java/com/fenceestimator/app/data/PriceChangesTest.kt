package com.fenceestimator.app.data

import com.fenceestimator.app.cloud.catalogChangedHere
import com.fenceestimator.app.cloud.catalogSnapshot
import com.fenceestimator.app.cloud.encodeSnapshot
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Raise or lower many catalog prices at once, by the office's rules. */
class PriceChangesTest {

    private fun item(id: Long, price: Double, name: String = "Post $id") = MaterialItem(
        id = id, syncId = "i$id", category = MaterialCategory.MISC, name = name, unitPrice = price,
        sourceDoc = IMPORTED_UNVERIFIED, lastUpdated = 1_000
    )

    @Test
    fun `up, down, to the cent and to the dollar`() {
        assertEquals(10.8, priceAfter(10.0, 8.0, PriceRounding.CENT), 0.0)
        assertEquals(9.5, priceAfter(10.0, -5.0, PriceRounding.CENT), 0.0)
        assertEquals(10.75, priceAfter(9.99, 7.6, PriceRounding.CENT), 0.0)
        assertEquals(11.0, priceAfter(10.0, 8.0, PriceRounding.DOLLAR), 0.0)
        assertEquals("half a dollar goes up, as in the office", 13.0, priceAfter(12.5, 0.0, PriceRounding.DOLLAR), 0.0)
    }

    @Test
    fun `an item without a price is not made to look priced, and nothing becomes free`() {
        val items = listOf(item(1, 10.0), item(2, 0.0), item(3, 0.40))
        assertEquals(listOf(1L, 3L), planPriceChange(items, 10.0, PriceRounding.CENT).map { it.item.id })
        assertEquals("0.40 would round to nothing", listOf(1L), planPriceChange(items, 10.0, PriceRounding.DOLLAR).map { it.item.id })
        assertTrue(planPriceChange(items, -100.0, PriceRounding.CENT).isEmpty())
        assertTrue("a cent that rounds back is no change", planPriceChange(listOf(item(4, 0.05)), 1.0, PriceRounding.CENT).isEmpty())
    }

    @Test
    fun `only the price moves, it goes up to the cloud, and an unchecked price stays unchecked`() {
        val stored = item(1, 10.0).let { it.copy(cloudBase = encodeSnapshot(catalogSnapshot(it, emptyMap()))) }
        val change = planPriceChange(listOf(stored), 8.0, PriceRounding.CENT).single()
        val next = stored.repriced(change, now = 5_000)!!
        assertEquals(stored.copy(unitPrice = 10.8, lastUpdated = 5_000), next)
        assertTrue(isPlaceholderPrice(next.sourceDoc))
        assertEquals(setOf("unit_price"), catalogChangedHere(next, emptyMap()))
    }

    @Test
    fun `undo gives the exact old price back, but not over a newer one`() {
        val before = item(1, 54.99875)
        val change = planPriceChange(listOf(before), 8.0, PriceRounding.CENT).single()
        val raised = before.repriced(change, now = 5_000)!!
        assertEquals(54.99875, raised.repriced(change.reversed(), now = 6_000)!!.unitPrice, 0.0)
        assertNull(raised.copy(unitPrice = 61.0).repriced(change.reversed()))
        assertNull("a second tap changes nothing twice", raised.repriced(change))
    }

    /** The office's own sums, read from the page: changed there, they must change here. */
    @Test
    fun `the office still rounds and skips the same way`() {
        val page = listOf(File("../website/dashboard.html"), File("website/dashboard.html")).first { it.isFile }.readText()
        assertTrue("const raw = Number(old) * (1 + pct / 100);" in page)
        assertTrue("return round === 'dollar' ? Math.round(raw) : Math.round(raw * 100) / 100;" in page)
        assertTrue(".filter(r => r.to !== r.from && r.to > 0);" in page)
    }

    /** Read from the source: Room does not run in these tests. */
    @Test
    fun `all prices are written in one transaction, each from the row as it is`() {
        val repo = File("src/main/java/com/fenceestimator/app/data/Repository.kt").readText().replace("\r\n", "\n")
        val body = repo.substringAfter("suspend fun changePrices(", "").substringBefore("\n    }\n")
        assertTrue(body.indexOf("db.withTransaction") in 0 until body.indexOf("getById(change.item.id)?.repriced(change)"))
    }
}
