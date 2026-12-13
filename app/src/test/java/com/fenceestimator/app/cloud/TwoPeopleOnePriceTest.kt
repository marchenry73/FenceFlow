package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.NO_MONEY_HERE
import com.fenceestimator.app.data.SchemaV60
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The money half of [TwoPeopleOneJobTest]: the phone and the office each
 * changing a different rate on one job, and a phone whose rates are not real
 * because its person was not allowed to see them.
 */
class TwoPeopleOnePriceTest {

    private val t0 = "2026-12-13T08:00:00+00:00"
    private val t1 = "2026-12-13T09:00:00+00:00"
    private fun ms(t: String) = CloudTime.parseMillis(t)!!

    private val refs: (CloudJob, Job) -> Job = { _, job -> job }
    private val work: (Job) -> JsonObject = { jobSyncSnapshot(it, "co-1", null, null) }
    private val snap: (Job) -> JsonObject = { JsonObject(work(it) + jobMoneySnapshot(it)) }

    private val before = CloudJob(
        syncId = "job-1", companyId = "co-1", customerName = "Ann", notes = "gate code 1",
        markupPercent = 10.0, laborRatePerFt = 12.0, discountPercent = 0.0, taxRatePercent = 7.0,
        depositAmount = 500.0, depositIsAuto = true, pricingTierName = "Standard", gateRatePerFt = 20.0,
        wastePercent = 5.0, contractTotal = 5000.0, createdAt = t0, updatedAt = t0
    )

    /** An owner's phone, in step with [before]. */
    private val inStep = before.toLocalJob().let { it.copy(id = 7).withSnapshot(snap(it), keepMoney = false) }

    /** The same job on a phone that may not see money. */
    private val moneyless = inStep.copy(markupPercent = 0.0, laborRatePerFt = 0.0, depositAmount = 0.0, pricingTierName = "")
        .withSnapshot(work(inStep), keepMoney = true)

    private fun Job.edited(change: Job.() -> Job) = change().copy(updatedAt = ms("2026-12-13T08:30:00+00:00"))

    /** This phone's whole row over the cloud's, which is what used to go up. */
    private fun payload(job: Job, cloud: CloudJob): CloudJob = SyncJson.decodeFromJsonElement(
        CloudJob.serializer(),
        JsonObject(
            SyncJson.encodeToJsonElement(CloudJob.serializer(), cloud) as JsonObject +
                work(job) + jobMoneySnapshot(job)
        )
    )

    private fun push(job: Job, cloud: CloudJob): JsonObject =
        ownerRowToPush(payload(job, cloud), job, snap(job), snapshotBase(job), snap(cloud.mergeOnto(job)))

    private fun pull(cloud: CloudJob, local: Job) = pulledKeepingEdits(cloud, local, false, snap, refs)

    // ---- the phone's copy is the newer one ----

    @Test
    fun `a note typed on the phone leaves the office's new rates alone`() {
        val office = before.copy(markupPercent = 25.0, depositAmount = 900.0, depositIsAuto = false)
        val sent = push(inStep.edited { copy(notes = "dog bites") }, office)
        assertEquals(JsonPrimitive("dog bites"), sent["notes"])
        listOf("markup_percent", "deposit_amount", "deposit_is_auto").forEach { assertFalse(it, it in sent) }
        // A rate nobody changed still goes, as before.
        assertTrue("labor_rate_per_ft" in sent)
        // Planted failure: without the money snapshot the old 10% goes back up.
        val old = push(inStep.copy(moneyBase = null).edited { copy(notes = "dog bites") }, office)
        assertEquals(JsonPrimitive(10.0), old["markup_percent"])
    }

    @Test
    fun `each side's own rate stands`() {
        val sent = push(inStep.edited { copy(discountPercent = 5.0) }, before.copy(markupPercent = 25.0))
        assertEquals(JsonPrimitive(5.0), sent["discount_percent"])
        assertFalse("markup_percent" in sent)
    }

    @Test
    fun `a price list chosen on the phone brings all its figures`() {
        // Premium happens to have the 10% markup the job already had.
        val phone = inStep.edited { copy(pricingTierName = "Premium", laborRatePerFt = 18.0) }
        val sent = push(phone, before.copy(markupPercent = 25.0))
        assertEquals(JsonPrimitive(10.0), sent["markup_percent"])
        assertEquals(JsonPrimitive("Premium"), sent["pricing_tier_name"])
    }

    @Test
    fun `a signature from another phone keeps its price`() {
        val signed = before.copy(signedAt = t1, signedContractTotal = 5000.0)
        val sent = push(inStep.edited { copy(notes = "dog bites") }, signed)
        assertFalse("signed_contract_total" in sent)
    }

    // ---- the office's copy is the newer one ----

    @Test
    fun `a discount typed with no signal survives a newer office copy`() {
        val office = before.copy(markupPercent = 25.0, updatedAt = t1)
        val local = inStep.edited { copy(discountPercent = 5.0) }
        val held = pull(office, local)
        assertEquals(5.0, held.discountPercent, 0.001)
        assertEquals(25.0, held.markupPercent, 0.001)
        // Planted failure: the plain merge loses it.
        assertEquals(0.0, office.mergeOnto(local).discountPercent, 0.001)
        // It goes up with the next push, and nothing else counts as changed here.
        assertEquals(setOf("discount_percent"), crewChangedKeys(snap(held), snapshotBase(held)))
        assertEquals(JsonPrimitive(5.0), push(held, office)["discount_percent"])
    }

    @Test
    fun `both changed the markup, the office's newer one stands`() {
        val held = pull(before.copy(markupPercent = 25.0, updatedAt = t1), inStep.edited { copy(markupPercent = 15.0) })
        assertEquals(25.0, held.markupPercent, 0.001)
    }

    @Test
    fun `a job from before the money snapshot takes the office's rates, as it did`() {
        val held = pull(
            before.copy(markupPercent = 25.0, updatedAt = t1),
            inStep.copy(moneyBase = null).edited { copy(discountPercent = 5.0, notes = "dog bites") }
        )
        assertEquals(25.0, held.markupPercent, 0.001)
        assertEquals(0.0, held.discountPercent, 0.001)
        assertEquals("dog bites", held.notes)
        assertEquals(JsonPrimitive(25.0), decodeSnapshot(held.moneyBase)!!["markup_percent"])
    }

    // ---- the price is worked out from the merged row ----

    @Test
    fun `the total is priced from what the job will hold, not from the old copy`() {
        val office = before.copy(markupPercent = 25.0, wastePercent = 12.0, teardownFeet = 80.0)
        val phone = inStep.edited { copy(discountPercent = 5.0) }
        val priced = jobOncePushed(push(phone, office), phone, office)
        assertEquals(7L, priced.id)
        assertEquals(25.0, priced.markupPercent, 0.001)
        assertEquals(12.0, priced.wastePercent, 0.001)
        assertEquals(80.0, priced.teardownFeet, 0.001)
        assertEquals(5.0, priced.discountPercent, 0.001)
    }

    @Test
    fun `a new signature is billed at its own price, not the one before it`() {
        val cloud = before.copy(signedAt = t0, signedContractTotal = 5000.0, acceptedTotal = 5000.0)
        val again = cloud.toLocalJob().let { it.withSnapshot(snap(it), keepMoney = false) }
            .edited { copy(signedAt = ms(t1), signedContractTotal = 6200.0, acceptedTotal = 6200.0) }
        assertEquals(6200.0, jobOncePushed(push(again, cloud), again, cloud).acceptedTotal!!, 0.001)
        // Nothing signed here: an online yes this phone has not heard of brings its price.
        val approved = before.copy(quoteApprovedAt = t1, acceptedTotal = 5400.0)
        val note = inStep.edited { copy(notes = "dog bites") }
        assertEquals(5400.0, jobOncePushed(push(note, approved), note, approved).acceptedTotal!!, 0.001)
    }

    // ---- a phone that was not allowed to see money ----

    @Test
    fun `its zeros are never sent the day it may see money`() {
        val sent = push(moneyless.edited { copy(locateNotes = "gas east") }, before)
        assertEquals(JsonPrimitive("gas east"), sent["locate_notes"])
        MONEY_KEYS.forEach { assertFalse(it, it in sent) }
        // Planted failure: unmarked, the zero rate went over the real one.
        val unmarked = moneyless.copy(moneyBase = null).edited { copy(locateNotes = "gas east") }
        assertEquals(JsonPrimitive(0.0), push(unmarked, before)["labor_rate_per_ft"])
    }

    @Test
    fun `the real rates come back, and its field work stays`() {
        val held = pull(before, moneyless)
        assertEquals(10.0, held.markupPercent, 0.001)
        assertEquals(12.0, held.laborRatePerFt, 0.001)
        assertFalse(held.moneyBase == NO_MONEY_HERE)
        val edited = pull(before.copy(updatedAt = t1), moneyless.edited { copy(locateNotes = "gas east") })
        assertEquals("gas east", edited.locateNotes)
        assertEquals(12.0, edited.laborRatePerFt, 0.001)
    }

    @Test
    fun `a crew phone stores no rate, not even in the snapshot`() {
        val held = pulledKeepingEdits(before.copy(updatedAt = t1), moneyless, true, work, refs)
        assertEquals(NO_MONEY_HERE, held.moneyBase)
        MONEY_KEYS.forEach { assertFalse(it, it in decodeSnapshot(held.crewBase)!!) }
    }

    // ---- and the app uses them ----

    @Test
    fun `every shared money column is a money column`() {
        assertEquals(emptySet<String>(), SHARED_MONEY_KEYS - MONEY_KEYS)
        assertEquals(SHARED_MONEY_KEYS - "refunded_at", jobMoneySnapshot(inStep).keys)
    }

    @Test
    fun `the sync prices the merged row, marks crew phones and wipes the snapshot`() {
        val sync = File("src/main/java/com/fenceestimator/app/cloud/JobSync.kt").readText()
        assertTrue(sync.contains("val freshTotal = totalFor(priced)"))
        assertTrue(sync.contains("JobMoney.anchoredTotal(priced,"))
        assertTrue(sync.contains("if (scope == MoneyScope.DENIED) repository.markJobsMoneyless()"))
        // The rates come back before the payment branch, which takes only the payment.
        val back = sync.indexOf("local.moneyBase == NO_MONEY_HERE")
        assertTrue(back > 0 && back < sync.indexOf("cloudJob.amountPaid > local.amountPaid + 0.005"))
        val daos = File("src/main/java/com/fenceestimator/app/data/Daos.kt").readText()
        val scrub = daos.substring(daos.indexOf("\"UPDATE jobs SET \""), daos.indexOf("suspend fun scrubMoney(): Int"))
        assertTrue(scrub.contains("moneyBase = '{}'"))
        assertTrue("ALTER TABLE `jobs` ADD COLUMN `moneyBase` TEXT" in SchemaV60.MIGRATION_59_60_STATEMENTS)
        assertEquals("{}", NO_MONEY_HERE)
    }

    @Test
    fun `a payment that arrives is not taken for a status picked here`() {
        val paid = before.copy(amountPaid = 500.0, paymentStatus = "DEPOSIT_PAID")
        val here = inStep.withPaymentFrom(paid)
        assertEquals("DEPOSIT_PAID", here.paymentStatus.name)
        // The office moves it on; a note typed here leaves that alone.
        val sent = push(here.edited { copy(notes = "dog bites") }, paid.copy(paymentStatus = "PAID_IN_FULL"))
        assertFalse("payment_status" in sent)
        // Put back to Unpaid by hand here: that goes up.
        val back = push(here.edited { copy(paymentStatus = com.fenceestimator.app.data.PaymentStatus.UNPAID) }, paid)
        assertEquals(JsonPrimitive("UNPAID"), back["payment_status"])
        // Planted failure: the snapshot left as it was.
        val old = here.copy(moneyBase = inStep.moneyBase)
        assertTrue("payment_status" in push(old.edited { copy(notes = "x") }, paid.copy(paymentStatus = "PAID_IN_FULL")))
        assertEquals(NO_MONEY_HERE, moneyless.withPaymentFrom(paid).moneyBase)
    }
}
