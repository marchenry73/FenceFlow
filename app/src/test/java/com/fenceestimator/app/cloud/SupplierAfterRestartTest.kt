package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.Manufacturer
import com.fenceestimator.app.data.SchemaV61
import com.fenceestimator.app.data.editsOver
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * A supplier changed in the office while the app was closed was put back by the
 * phone's old copy when it opened: what the two last agreed on was only
 * remembered until the app closed. See [Manufacturer.cloudBase].
 */
class SupplierAfterRestartTest {

    private val old = Manufacturer(id = 1, syncId = "s1", name = "Yard One", phone = "555-0100")
    private val office = old.copy(phone = "555-0777").supplierContent()

    /** A process that has just started, with [row] on disk. */
    private fun startedWith(row: Manufacturer) = ManufacturerSyncLedger().apply { recall(listOf(row)) }

    private fun agreedRow(row: Manufacturer = old) = row.copy(cloudBase = row.supplierContent().encoded())

    @Test
    fun `the office's change is not put back, and arrives`() {
        val ledger = startedWith(agreedRow())
        val mine = old.supplierContent()
        assertFalse(supplierNeedsPush(mine, office, ledger.agreedFor("s1")))
        assertTrue(supplierPullMayOverwrite(mine, ledger.agreedFor("s1"), ledger.unsentFor("s1")))
    }

    @Test
    fun `a change made here with no signal still goes up, and is not undone first`() {
        val edited = agreedRow().copy(hours = "Mon-Fri 7-4")
        val ledger = startedWith(edited)
        val mine = edited.supplierContent()
        assertTrue(supplierNeedsPush(mine, old.supplierContent(), ledger.agreedFor("s1")))
        assertFalse(supplierPullMayOverwrite(mine, ledger.agreedFor("s1"), null))
    }

    @Test
    fun `what this process saw itself is newer than what is on disk`() {
        val ledger = ManufacturerSyncLedger()
        ledger.agree("s1", office)
        ledger.recall(listOf(agreedRow()))
        assertEquals(office, ledger.agreedFor("s1"))
    }

    @Test
    fun `nothing on disk, or something unreadable, is not an agreement`() {
        assertNull(startedWith(old).agreedFor("s1"))
        assertNull(startedWith(old.copy(cloudBase = "not json")).agreedFor("s1"))
    }

    @Test
    fun `a save in the app writes only what was changed there`() {
        // The office's new number, and a new base, landed while the window was open.
        val now = old.copy(phone = "555-0777", cloudBase = "{}")
        val saved = old.copy(hours = "Mon-Fri 7-4", notes = "").editsOver(opened = old, now = now)
        assertEquals(now.copy(hours = "Mon-Fri 7-4"), saved)
        // Emptying a box is a change too.
        assertEquals("", old.copy(phone = "").editsOver(opened = old, now = now).phone)
        val screen = File("src/main/java/com/fenceestimator/app/ui/manufacturers/ManufacturersScreen.kt").readText()
        assertTrue(screen.contains("viewModel.save(it, opened = m)"))
    }

    @Test
    fun `both halves of the sync read it and write it down`() {
        val sync = File("src/main/java/com/fenceestimator/app/cloud/EntitySync.kt").readText()
        listOf("pushManufacturers" to "pagedList", "pullManufacturers" to "cloud.forEach").forEach { (name, use) ->
            val body = sync.substringAfter("private suspend fun $name(").substringBefore("\n    }\n")
            assertTrue("$name decides before it remembers", body.indexOf("manufacturerLedger.recall(") in 0 until body.lastIndexOf(use))
            assertTrue("$name does not write it down", body.contains("rememberSuppliers(repository,"))
        }
        assertTrue("ALTER TABLE `manufacturers` ADD COLUMN `cloudBase` TEXT" in SchemaV61.MIGRATION_60_61_STATEMENTS)
    }
}
