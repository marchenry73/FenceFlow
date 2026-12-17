package com.fenceestimator.app.data

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The fetch compared each row with a copy read before its loop and then wrote
 * the whole merged row. A line retyped, a marker dragged, a shift signed off or
 * a plan change answered in that moment was gone.
 */
class CloudWritesTest {

    private class Row<T : Any>(var stored: T?) {
        suspend fun fetchWrites(was: T, next: T) = writeUnlessChanged(was, next, { stored }, { stored = it })
    }

    @Test
    fun `a row nobody touched takes the cloud's copy`() = runBlocking {
        val was = EstimateLineItem(id = 1, syncId = "l", jobId = 9, description = "Post", quantity = 10.0, unitPrice = 9.0)
        val row = Row(was)
        assertTrue(row.fetchWrites(was, was.copy(quantity = 12.0)))
        assertEquals(12.0, row.stored!!.quantity, 0.0)
    }

    @Test
    fun `a shift signed off with corrected hours meanwhile keeps both`() = runBlocking {
        val was = TimeEntry(id = 1, syncId = "t", jobId = 9, startedAt = 1_000, endedAt = 90_000)
        val signedOff = was.copy(startedAt = 5_000, approvedAt = 100_000, approvedBy = "Boss")
        val row = Row(signedOff)
        assertFalse(row.fetchWrites(was, was.copy(notes = "from the cloud")))
        assertEquals(signedOff, row.stored)
    }

    @Test
    fun `a row deleted meanwhile is not written`() = runBlocking {
        val was = SiteMarker(id = 1, syncId = "m", jobId = 9, kind = SiteMarkerKind.OBSTACLE, x = 1f, y = 1f)
        val row = Row<SiteMarker>(null)
        assertFalse(row.fetchWrites(was, was.copy(x = 2f)))
        assertEquals(null, row.stored)
    }

    /** Read from the source: Room does not run in these tests. */
    @Test
    fun `every fetch that writes a whole row asks first, inside the transaction`() {
        fun src(path: String) = File("src/main/java/com/fenceestimator/app/$path").readText().replace("\r\n", "\n")
        val repo = src("data/Repository.kt")
        listOf("LineItem", "SiteMarker", "TimeEntry", "FieldChange", "Photo").forEach {
            val body = repo.substringAfter("suspend fun update${it}FromCloud(was: ", "").substringBefore("\n    }\n")
            assertTrue(it, body.indexOf("db.withTransaction") in 0 until body.indexOf("writeUnlessChanged(was, "))
        }
        val line = repo.substringAfter("suspend fun insertLineItemFromCloud(", "").substringBefore("\n    }\n")
        assertTrue(line.indexOf("db.withTransaction") in 0 until line.indexOf("getBySyncId(item.syncId) == null"))

        val sync = src("cloud/EntitySync.kt")
        assertFalse("a shift is never written back whole from a list read earlier", "repository.updateTimeEntry(" in sync)
        listOf("updateLineItemFromCloud", "updateSiteMarkerFromCloud", "updateTimeEntryFromCloud").forEach {
            assertTrue(it, "repository.$it(existing, merged)" in sync)
        }
    }
}
