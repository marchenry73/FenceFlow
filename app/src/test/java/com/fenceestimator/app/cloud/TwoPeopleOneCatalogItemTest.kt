package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.CONFIRMED
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.MaterialCategory
import com.fenceestimator.app.data.MaterialItem
import com.fenceestimator.app.data.MaterialRole
import com.fenceestimator.app.data.PricingTier
import com.fenceestimator.app.data.SchemaV61
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * A price changed on the phone and a name changed in the office, on the same
 * catalog item or tier: both stand. The phone used to send, or take, the whole
 * row by the clock. See CatalogBase.kt.
 */
class TwoPeopleOneCatalogItemTest {

    private val suppliers = mapOf(7L to "sup-a", 8L to "sup-b")

    private val panel = MaterialItem(
        id = 3, syncId = "m1", category = MaterialCategory.entries.first(), role = MaterialRole.PANEL,
        name = "6ft panel", unitPrice = 10.0, coversFt = 6f, manufacturerId = 7L, lastUpdated = 1_000L
    )
    private val cloudPanel = panel.toCloudItem("c", "sup-a").copy(updatedAt = "2026-12-14T10:00:00Z")

    /** The phone straight after a fetch that found the two equal. */
    private val inStep = panel.copy(cloudBase = catalogBaseIfEqual(panel, cloudPanel, suppliers))

    private fun patch(item: MaterialItem, known: Map<Long, String> = suppliers) =
        patchOf(catalogSnapshot(item, known), catalogChangedHere(item, known))

    /** What the pull does: the cloud's values over the phone's row, then the rule. */
    private fun fetch(mine: MaterialItem, row: CloudMaterialItem, known: Map<Long, String> = suppliers): MaterialItem {
        val idBySync = known.entries.associate { it.value to it.key }
        val over = mine.copy(
            name = row.name, unitPrice = row.unitPrice, coversFt = row.coversFt, heightFt = row.heightFt,
            sourceDoc = row.sourceDoc, category = runCatching { MaterialCategory.valueOf(row.category) }.getOrDefault(MaterialCategory.MISC),
            manufacturerId = supplierFromCloud(row.manufacturerSyncId, idBySync, mine.manufacturerId),
            lastUpdated = row.updatedAtMillis()
        )
        return catalogKeepingEdits(mine, over, row, known)
    }

    @Test
    fun `an untouched item sends nothing, whatever the clock says`() {
        assertNotNull(inStep.cloudBase)
        assertNull(patch(inStep.copy(lastUpdated = Long.MAX_VALUE)))
    }

    @Test
    fun `a price from the phone and a name from the office both stand`() {
        val edited = inStep.copy(unitPrice = 12.0, lastUpdated = 9_000L)
        val sent = patch(edited)!!
        assertEquals(mapOf("unit_price" to JsonPrimitive(12.0)), sent.toMap())

        // The send failed and the fetch got through: the price waits, the name arrives.
        val office = cloudPanel.copy(name = "6ft panel, white")
        val waiting = fetch(edited, office)
        assertEquals("6ft panel, white" to 12.0, waiting.name to waiting.unitPrice)
        assertEquals(setOf("unit_price"), patch(waiting)!!.keys)
        assertEquals("the clock must still say there is an edit", 9_000L, waiting.lastUpdated)

        // The send got through: nothing is owed, and the office's next price arrives.
        val done = waiting.copy(cloudBase = baseAfterSending(waiting.cloudBase, sent))
        assertNull(patch(done))
        assertEquals(15.0, fetch(done, office.copy(unitPrice = 15.0)).unitPrice, 0.0)
    }

    @Test
    fun `typed over while the first value was on its way, the second still goes up`() {
        val sent = patch(inStep.copy(unitPrice = 12.0))!!
        val second = inStep.copy(unitPrice = 13.0)
        val after = second.copy(cloudBase = baseAfterSending(second.cloudBase, sent))
        assertEquals(JsonPrimitive(13.0), patch(after)!!["unit_price"])
    }

    @Test
    fun `a supplier cleared in the office is cleared here and not sent back`() {
        val after = fetch(inStep, cloudPanel.copy(manufacturerSyncId = null))
        assertNull(after.manufacturerId)
        assertNull(patch(after))
    }

    @Test
    fun `a supplier chosen or cleared here goes up, and survives a fetch`() {
        val chosen = inStep.copy(manufacturerId = 8L)
        assertEquals(mapOf("manufacturer_sync_id" to JsonPrimitive("sup-b")), patch(chosen)!!.toMap())
        assertEquals(8L, fetch(chosen, cloudPanel).manufacturerId)
        assertEquals(8L, fetch(chosen, cloudPanel.copy(manufacturerSyncId = null)).manufacturerId)
        assertEquals(JsonNull, patch(inStep.copy(manufacturerId = null))!!["manufacturer_sync_id"])
    }

    @Test
    fun `a supplier this phone has not got yet is left alone, then taken`() {
        val office = cloudPanel.copy(manufacturerSyncId = "sup-new")
        val before = fetch(inStep, office)
        assertEquals(7L, before.manufacturerId)
        assertNull("the old supplier is sent over the office's", patch(before))
        val known = suppliers + (9L to "sup-new")
        assertNull(patch(before, known))
        assertEquals(9L, fetch(before, office, known).manufacturerId)
    }

    @Test
    fun `a category this version does not know is not sent back as another one`() {
        val after = fetch(inStep, cloudPanel.copy(category = "FROM_NEXT_YEAR"))
        assertNull(patch(after))
    }

    @Test
    fun `no mark means the clock decides, and wiped prices are never an edit`() {
        assertNull(catalogChangedHere(panel, suppliers))
        assertNull(catalogChangedHere(panel.copy(cloudBase = "not json"), suppliers))
        assertNull(baseAfterSending(null, JsonObject(mapOf("name" to JsonPrimitive("x")))))
        assertNull("a mark on rows that differ", catalogBaseIfEqual(panel.copy(unitPrice = 0.0), cloudPanel, suppliers))
        val dao = File("src/main/java/com/fenceestimator/app/data/Daos.kt").readText()
        assertTrue(dao.contains("UPDATE material_items SET unitPrice = 0.0, cloudBase = NULL"))
    }

    @Test
    fun `a save keeps what was typed and leaves what moved under the window`() {
        val now = inStep.copy(unitPrice = 15.0, sourceDoc = "invoice 9", syncId = "m2", lastUpdated = 50_000L, cloudBase = "{\"a\":1}")
        val saved = inStep.copy(name = "Panel").savedOver(now, inStep, suppliers)
        assertEquals(now.copy(name = "Panel"), saved)
        // Typed back to the old price on purpose, from a window that showed 12.
        val shown = inStep.copy(unitPrice = 12.0)
        assertEquals(10.0, shown.copy(unitPrice = 10.0).savedOver(now, shown, suppliers).unitPrice, 0.0)
        // Confirming the price that was on screen does not confirm the one that replaced it.
        assertEquals("invoice 9", inStep.copy(sourceDoc = CONFIRMED).savedOver(now, inStep, suppliers).sourceDoc)
        assertEquals(CONFIRMED, inStep.copy(sourceDoc = CONFIRMED).savedOver(inStep, inStep, suppliers).sourceDoc)
        assertEquals(panel, panel.savedOver(null, panel, suppliers))
    }

    @Test
    fun `every column of an item and a tier is carried`() {
        val other = MaterialItem(
            id = 3, syncId = "m1", category = MaterialCategory.entries.last(), role = MaterialRole.GATE_PANEL,
            fenceType = FenceType.entries.first { it != panel.fenceType }, name = "n", unit = "FT", unitPrice = 1.0,
            taxable = false, coversFt = 4f, colorOrFinish = "Tan", manufacturerId = 8L, isActive = false,
            sourceDoc = "s", heightFt = 5f, lastUpdated = panel.lastUpdated
        )
        val a = catalogSnapshot(panel, suppliers)
        val b = catalogSnapshot(other, suppliers)
        val names = { d: kotlinx.serialization.descriptors.SerialDescriptor -> (0 until d.elementsCount).map { d.getElementName(it) }.toSet() }
        assertEquals(names(CloudMaterialItem.serializer().descriptor) - setOf("company_id", "sync_id", "updated_at"), a.keys)
        assertEquals("a column is not read from the phone's row", a.keys, a.keys.filter { a[it] != b[it] }.toSet())
        assertEquals(other, panel.takeColumns(other, a.keys))

        val old = PricingTier(id = 1, syncId = "t1", name = "Good", updatedAt = 1L)
        val new = PricingTier(1, "t1", "Best", 1.0, 2.0, 3.0, 4.0, 5, 1L)
        val t = tierSnapshot(old)
        assertEquals(names(CloudPricingTier.serializer().descriptor) - setOf("company_id", "sync_id", "updated_at"), t.keys)
        assertEquals(t.keys, t.keys.filter { t[it] != tierSnapshot(new)[it] }.toSet())
        assertEquals(new, old.takeColumns(new, t.keys))
    }

    @Test
    fun `a tier keeps both sides too`() {
        val tier = PricingTier(id = 1, syncId = "t1", name = "Good", laborRatePerFt = 20.0, updatedAt = 1L)
        val cloud = tier.toCloudTier("c")
        val marked = tier.copy(cloudBase = tierBaseIfEqual(tier, cloud))
        assertEquals(emptySet<String>(), tierChangedHere(marked))
        val edited = marked.copy(laborRatePerFt = 25.0)
        assertEquals(setOf("labor_rate_per_ft"), tierChangedHere(edited))
        val kept = tierKeepingEdits(edited, edited.copy(markupPercent = 30.0, laborRatePerFt = 20.0), cloud.copy(markupPercent = 30.0))
        assertEquals(25.0 to 30.0, kept.laborRatePerFt to kept.markupPercent)
        assertEquals(setOf("labor_rate_per_ft"), tierChangedHere(kept))
        val saved = tier.copy(name = "Better").savedOver(marked.copy(laborRatePerFt = 31.0), tier)
        assertEquals("Better" to 31.0, saved.name to saved.laborRatePerFt)
    }

    @Test
    fun `the sync and the database use it`() {
        val sync = File("src/main/java/com/fenceestimator/app/cloud/EntitySync.kt").readText()
        fun body(name: String) = sync.substringAfter("private suspend fun $name(").substringBefore("\n    }\n")
        assertTrue(body("pushCatalog").contains("sendColumns(\"material_items\""))
        assertTrue(body("pushPricingTiers").contains("sendColumns(\"pricing_tiers\""))
        assertTrue(body("pullCatalog").contains("catalogKeepingEdits(now, theirsOver(now), row, supplierSyncById)"))
        assertTrue(body("pullPricingTiers").contains("tierKeepingEdits(now, theirs, row)"))
        // Adopted under another id, the old mark says nothing about the new row.
        assertTrue(body("pullPricingTiers").substringAfter("if (sameTier != null)").substringBefore("return@forEach").contains("cloudBase = null"))
        for (table in listOf("material_items", "pricing_tiers")) {
            assertTrue("ALTER TABLE `$table` ADD COLUMN `cloudBase` TEXT" in SchemaV61.MIGRATION_60_61_STATEMENTS)
        }
    }
}
