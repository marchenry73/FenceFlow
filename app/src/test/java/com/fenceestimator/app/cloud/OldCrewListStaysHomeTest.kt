package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.MADE_HERE
import com.fenceestimator.app.data.PayType
import com.fenceestimator.app.data.SchemaV61
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The phone that put an old pay rate back, and a leaver back on the crew, every
 * time it was opened. See CrewListSync.kt.
 */
class OldCrewListStaysHomeTest {

    private val sam = Employee(
        id = 1, syncId = "p1", name = "Sam", role = "Installer", hourlyRate = 25.0,
        phone = "555", email = "sam@example.com", profileId = "login-1"
    )

    /** [sam] as a phone holds them straight after a fetch. */
    private val inStep = crewKeepingEdits(sam, sam)

    private fun Employee.edit(change: Employee.() -> Employee) = change().editedFrom(this)

    /** One pass, push then pull, against what the office holds. Returns the phone's row and the office's. */
    private fun pass(phone: Employee, office: Employee, arrives: Boolean = true): Pair<Employee, Employee> {
        if (!arrives) return phone to office
        val patch = crewPatch(phone) ?: JsonObject(emptyMap())
        val taken = office.copy(
            name = if ("name" in patch) phone.name else office.name,
            notes = if ("notes" in patch) phone.notes else office.notes,
            payType = if ("pay_type" in patch) phone.payType else office.payType,
            hourlyRate = if ("hourly_rate" in patch) phone.hourlyRate else office.hourlyRate,
            isActive = if ("is_active" in patch) phone.isActive else office.isActive,
            deactivatedAt = if ("deactivated_at" in patch) phone.deactivatedAt else office.deactivatedAt
        )
        val after = if (patch.isEmpty()) phone else phone.copy(cloudBase = crewBaseAfterSending(phone, patch))
        return crewKeepingEdits(after, taken.copy(id = phone.id, cloudBase = null)) to taken
    }

    @Test
    fun `a raise and a leaver from the office survive the phone being opened`() {
        val office = sam.copy(hourlyRate = 31.0, isActive = false, deactivatedAt = 1_000L)
        assertNull("the old copy is sent", crewPatch(inStep))
        val (phone, cloud) = pass(inStep, office)
        assertEquals(31.0, cloud.hourlyRate, 0.0)
        assertFalse(cloud.isActive)
        assertEquals(31.0, phone.hourlyRate, 0.0)
        assertFalse(phone.isActive)
        // The old rule sent the row whole, and this is what it would have sent.
        assertEquals(JsonPrimitive(25.0), employeePushRows(listOf(inStep.toCloud("c"))).single()["hourly_rate"])
    }

    @Test
    fun `an edit on the phone sends only itself, and both sides keep theirs`() {
        val edited = inStep.edit { copy(notes = "Left-handed") }
        assertEquals(mapOf("notes" to JsonPrimitive("Left-handed")), crewPatch(edited)!!.toMap())
        val (phone, cloud) = pass(edited, sam.copy(hourlyRate = 31.0))
        assertEquals("Left-handed" to 31.0, cloud.notes to cloud.hourlyRate)
        assertEquals("Left-handed" to 31.0, phone.notes to phone.hourlyRate)
        assertNull("sent again although the cloud has it", crewPatch(phone))
    }

    @Test
    fun `an edit that could not be sent is not undone by the fetch`() {
        val edited = inStep.edit { copy(hourlyRate = 28.0) }
        // The push failed, the pull after it got through.
        val held = crewKeepingEdits(edited, sam.copy(notes = "Office note"))
        assertEquals(28.0, held.hourlyRate, 0.0)
        assertEquals("Office note", held.notes)
        assertEquals(setOf("hourly_rate"), crewPatch(held)!!.keys)
        // And after a lost reply, when the cloud has it already, nothing is owed.
        assertNull(crewPatch(crewKeepingEdits(edited, sam.copy(hourlyRate = 28.0))))
    }

    @Test
    fun `typed over while the first value was on its way, the second still goes up`() {
        val first = inStep.edit { copy(hourlyRate = 28.0) }
        val sent = crewPatch(first)!!
        val second = first.edit { copy(hourlyRate = 29.0) }
        val after = second.copy(cloudBase = crewBaseAfterSending(second, sent))
        assertEquals(JsonPrimitive(29.0), crewPatch(after)!!["hourly_rate"])
        assertEquals(29.0, crewKeepingEdits(after, sam.copy(hourlyRate = 28.0)).hourlyRate, 0.0)
    }

    @Test
    fun `letting go and taking back travel with their date`() {
        val gone = inStep.edit { copy(isActive = false, deactivatedAt = 5_000L) }
        assertEquals(setOf("is_active", "deactivated_at"), crewPatch(gone)!!.keys)
        val (phone, cloud) = pass(gone, sam)
        assertFalse(cloud.isActive)
        val back = phone.edit { copy(isActive = true, deactivatedAt = null) }
        assertEquals(JsonNull, crewPatch(back)!!["deactivated_at"])
        assertNull(pass(back, cloud).second.deactivatedAt)
    }

    @Test
    fun `somebody added here goes up whole, and edits made before the fetch stay`() {
        val new = Employee(syncId = "p2", name = "Ana", hourlyRate = 20.0).editedFrom(null)
        assertEquals(MADE_HERE, new.cloudBase)
        assertTrue(goesUpAsNew(new))
        assertNull(crewPatch(new))
        val saved = new.copy(id = 2)
        val edited = saved.edit { copy(hourlyRate = 22.0) }
        assertEquals(MADE_HERE, edited.cloudBase)
        val fetched = crewKeepingEdits(edited, saved)
        assertEquals(22.0, fetched.hourlyRate, 0.0)
        assertEquals(setOf("hourly_rate"), crewPatch(fetched)!!.keys)
    }

    @Test
    fun `after the update a row nobody touched takes the cloud's copy, and an edited one keeps the edit`() {
        val old = sam.copy(cloudBase = null)
        assertTrue(goesUpAsNew(old)) // Insert-only: it cannot change a row the cloud holds.
        assertNull(crewPatch(old))
        assertEquals(31.0, crewKeepingEdits(old, sam.copy(hourlyRate = 31.0)).hourlyRate, 0.0)
        // The dialog was open while the first fetch came in: measured against what it showed.
        val edited = old.copy(notes = "x").editedFrom(old)
        assertEquals(setOf("notes"), crewPatch(edited)!!.keys)
    }

    @Test
    fun `wiped pay is never an edit, and a snapshot without a newer column is not one either`() {
        val wiped = inStep.copy(hourlyRate = 0.0, perFootRate = 0.0, cloudBase = null)
        assertNull(crewPatch(wiped))
        assertEquals(25.0, crewKeepingEdits(wiped, sam).hourlyRate, 0.0)
        assertNull(crewBaseAfterSending(wiped, JsonObject(mapOf("notes" to JsonPrimitive("x")))))
        val older = inStep.copy(cloudBase = encodeSnapshot(JsonObject(crewSnapshot(sam) - "can_clock_in")))
        assertNull(crewPatch(older.copy(canClockIn = false)))
    }

    @Test
    fun `pay type, login link and the rest of the row arrive, and the link is never sent`() {
        val office = sam.copy(payType = PayType.PER_FOOT, perFootRate = 4.0, profileId = "login-2", canClockIn = false)
        val phone = crewKeepingEdits(inStep, office)
        assertEquals(office, phone.copy(cloudBase = null))
        assertFalse("profile_id" in crewSnapshot(sam))
        assertFalse("company_id" in crewSnapshot(sam) || "sync_id" in crewSnapshot(sam))
    }

    @Test
    fun `only a real answer gives a change up`() {
        val refused = RuntimeException("new row violates row-level security policy")
        assertEquals(CrewSend.TAKEN, crewSendOutcome(1, null, signedIn = true))
        assertEquals(CrewSend.NOT_OURS, crewSendOutcome(0, null, signedIn = true))
        assertEquals(CrewSend.NOT_OURS, crewSendOutcome(null, refused, signedIn = true))
        assertEquals(CrewSend.OWED, crewSendOutcome(null, RuntimeException("timeout"), signedIn = true))
        // The sign-in lapsed on the way: everything is refused or invisible then.
        assertEquals(CrewSend.OWED, crewSendOutcome(0, null, signedIn = false))
        assertEquals(CrewSend.OWED, crewSendOutcome(null, refused, signedIn = false))
    }

    @Test
    fun `the sync and the database use it`() {
        val sync = File("src/main/java/com/fenceestimator/app/cloud/EntitySync.kt").readText()
        val push = sync.substringAfter("private suspend fun pushEmployees").substringBefore("private suspend fun pushManufacturers")
        assertTrue(push.contains("insertOnly = true"))
        assertTrue(push.contains("crewPatch(employee)"))
        val pull = sync.substringAfter("private suspend fun pullEmployees").substringBefore("private suspend fun pullManufacturers")
        assertTrue(pull.contains("if (maySeePay) crewKeepingEdits(existing, merged) else merged"))
        // A fetched person must not be marked as added here.
        assertFalse(pull.contains("saveEmployee("))
        val dao = File("src/main/java/com/fenceestimator/app/data/Daos.kt").readText()
        assertTrue(dao.contains("perFootRate = 0.0, cloudBase = NULL WHERE profileId"))
        assertEquals(listOf("ALTER TABLE `employees` ADD COLUMN `cloudBase` TEXT"), SchemaV61.MIGRATION_60_61_STATEMENTS)
    }
}
