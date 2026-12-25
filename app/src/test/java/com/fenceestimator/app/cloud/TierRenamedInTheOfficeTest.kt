package com.fenceestimator.app.cloud

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * A price tier renamed in the office stays renamed. A phone holding the tier
 * with no mark (CatalogBase.kt) looked for it by its old name, found none, and
 * sent its whole stale row back over the office's name and rates.
 */
class TierRenamedInTheOfficeTest {

    @Test
    fun `renamed in the office, an older phone copy is not sent`() {
        // The cloud holds this id under the new name; nothing holds the old one.
        assertFalse(tierRowIsOwed(updatedAt = 1_000L, cloudHoldsThisId = true, cloudUpdatedAt = 2_000L, nameHeldUnderAnotherId = false))
        assertFalse(tierRowIsOwed(updatedAt = 2_000L, cloudHoldsThisId = true, cloudUpdatedAt = 2_000L, nameHeldUnderAnotherId = false))
    }

    @Test
    fun `a newer phone copy still goes up, renamed here or there`() {
        assertTrue(tierRowIsOwed(updatedAt = 3_000L, cloudHoldsThisId = true, cloudUpdatedAt = 2_000L, nameHeldUnderAnotherId = false))
    }

    @Test
    fun `a tier the cloud has never seen goes up`() {
        assertTrue(tierRowIsOwed(updatedAt = 1L, cloudHoldsThisId = false, cloudUpdatedAt = 0L, nameHeldUnderAnotherId = false))
    }

    @Test
    fun `a name another tier holds is never sent again`() {
        // Every phone seeds its own Residential: one name is one tier.
        assertFalse(tierRowIsOwed(updatedAt = 9_000L, cloudHoldsThisId = false, cloudUpdatedAt = 0L, nameHeldUnderAnotherId = true))
        assertFalse(tierRowIsOwed(updatedAt = 9_000L, cloudHoldsThisId = true, cloudUpdatedAt = 2_000L, nameHeldUnderAnotherId = true))
    }

    @Test
    fun `the push asks by the tier's own id before its name`() {
        val sync = File("src/main/java/com/fenceestimator/app/cloud/EntitySync.kt").readText()
        val push = sync.substringAfter("private suspend fun pushPricingTiers(").substringBefore("\n    }\n")
        val filter = push.substringAfter("unmarked.filter").substringBefore(".map")
        assertTrue(filter.contains("tierRowIsOwed("))
        assertTrue(filter.contains("cloudById[tier.syncId]"))
        assertFalse("the old by-name-only test is gone", filter.contains("claimed == null ||"))
    }
}
