package com.fenceestimator.app.ui.customers

import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.PricingTier
import com.fenceestimator.app.ui.components.dialable
import com.fenceestimator.app.ui.components.firstPhone
import com.fenceestimator.app.ui.components.phoneKey
import com.fenceestimator.app.ui.jobs.newPricedJob
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The phone's customer list: whose job is whose, who is dialled, and what the
 * next job starts with. The cases about names and numbers are the office's
 * (tests/a676, a677), so the two lists agree.
 */
class CustomerBookTest {

    private var n = 0L
    private fun job(name: String, phone: String = "", email: String = "", address: String = "") =
        (++n).let { Job(id = it, customerName = name, phone = phone, email = email, address = address, createdAt = it) }

    private fun groups(vararg jobs: Job) = customerBook(jobs.toList()).map { c -> c.jobs.map { it.id } }

    // ---- who is dialled

    @Test
    fun `the first number in the box is dialled, without its extension`() {
        assertEquals("5550104567", firstPhone("555-010-4567 ext 12"))
        assertEquals("5550104567", firstPhone("555.010.4567 / 555-010-9999"))
        assertEquals("+15550104567", firstPhone("Cell: +1 (555) 010-4567"))
        assertEquals("5550104567", firstPhone("555-010-4567 555-010-9999"))
        assertEquals("+15550104567", firstPhone("+1 555 010 4567 555 010 9999"))
        assertEquals("5550104", firstPhone("555-0104 555-0105"))
        assertEquals("+442079460958", firstPhone("+44 20 7946 0958"))
        listOf("", "ask wife", "12345", "12345678901234567890").forEach { assertEquals(it, "", firstPhone(it)) }
        assertEquals("a short number still rings", "811", dialable("811"))
    }

    @Test
    fun `numbers are compared by their digits, and a made-up one is nobody's`() {
        assertEquals("5550104567", phoneKey("+1 (555) 010-4567"))
        assertEquals("", phoneKey("000-000-0000"))
    }

    // ---- whose job is whose

    @Test
    fun `one customer typed two ways is one row, and a second number leads on to more`() {
        val a = job("Ann Smith", "555-010-4567")
        val b = job("SMITH, Ann", "1 555 010 4567", "ann@example.test")
        val c = job("Ann Smith", "555-010-8888", "Ann@example.test")
        val other = job("Carl Jones", "555-010-1111")
        assertEquals(listOf(listOf(c.id, b.id, a.id), listOf(other.id)), groups(a, other, b, c))
    }

    @Test
    fun `strangers under one shared email stay apart and are only named`() {
        val ann = job("Ann Smith", email = "office@example.test")
        val bob = job("Bob Jones", email = "office@example.test")
        assertEquals(listOf(listOf(ann.id), listOf(bob.id)), groups(ann, bob))
        val entry = customerBook(listOf(ann, bob)).first()
        assertEquals(listOf(bob), maybeSameCustomer(entry, listOf(ann, bob)))
        assertEquals(2, groups(job("Oak Homes LLC", email = "x@example.test"), job("Elm Yards LLC", email = "x@example.test")).size)
        assertEquals(2, groups(job("John Smith", email = "x@example.test"), job("John Jones", email = "x@example.test")).size)
    }

    @Test
    fun `the same name with another number is a maybe, also with accents`() {
        val a = job("José Díaz", "555-010-4567")
        val b = job("Jose Diaz", "555-010-0001")
        assertEquals(2, groups(a, b).size)
        assertEquals(listOf(a), maybeSameCustomer(customerBook(listOf(a, b)).first { it.newest == b }, listOf(a, b)))
    }

    @Test
    fun `a job without a name joins only when its number leads to one customer`() {
        val ann = job("Ann Smith", "555-010-4567", "office@example.test")
        val bob = job("Bob Jones", email = "office@example.test")
        val annsToo = job("", "555-010-4567")
        val whose = job("", email = "office@example.test")
        val nobody = job("")
        assertEquals(listOf(listOf(annsToo.id, ann.id), listOf(bob.id), listOf(whose.id)), groups(ann, bob, annsToo, whose, nobody))
    }

    @Test
    fun `names written down without a number are one customer only at one address`() {
        val a = job("Ann Smith", address = "1 Elm St")
        val b = job("ann smith", address = "1 elm st ")
        val c = job("Ann Smith", address = "2 Oak St")
        assertEquals(listOf(listOf(c.id), listOf(b.id, a.id)), groups(a, b, c))
    }

    @Test
    fun `every job is in one row, and no two rows share a key`() {
        val names = listOf("Ann Smith", "John", "John Smith", "John Jones", "", "Bob")
        val jobs = (0 until 300).map { job(names[it % 6], if (it % 4 == 0) "" else "555-010-00%02d".format(it % 23), if (it % 5 == 0) "o@example.test" else "") }
        val book = customerBook(jobs)
        val placed = book.flatMap { it.jobs }
        assertEquals(placed.size, placed.toSet().size)
        assertEquals(jobs.filter { it.customerName.isNotEmpty() || it.phone.isNotEmpty() || it.email.isNotEmpty() }.toSet(), placed.toSet())
        assertEquals(book.size, book.map { it.id }.toSet().size)
    }

    // ---- search and money

    @Test
    fun `the search looks in every job, not only the newest`() {
        val old = job("Ann Smith", "555-010-4567", address = "1 Elm St").copy(notes = "Dog in the yard")
        val new = job("Ann Smith", "555-010-4567", address = "2 Oak St")
        val ann = customerBook(listOf(old, new)).single()
        listOf("elm", "oak", "dog", "0104567", "ann", "").forEach { assertTrue(it, customerMatches(ann, it)) }
        assertTrue(!customerMatches(ann, "maple"))
    }

    @Test
    fun `a quote is not owed, a cancelled job owes what was kept, and half a sum is no answer`() {
        val phone = "555-010-4567"
        val sold = job("Ann", phone).copy(status = JobStatus.ACCEPTED, amountPaid = 400.0)
        val quote = job("Ann", phone).copy(status = JobStatus.SENT)
        val off = job("Ann", phone).copy(status = JobStatus.ACCEPTED, cancelledAt = 9L, cancellationRetained = 100.0)
        val ann = customerBook(listOf(sold, quote, off)).single()
        assertEquals(700.0, customerOwes(ann, mapOf(sold.id to 1000.0, quote.id to 5000.0, off.id to 2000.0))!!, 0.001)
        assertNull(customerOwes(ann, mapOf(sold.id to 1000.0)))
    }

    // ---- the next job

    @Test
    fun `the next job for a customer is priced like any other new job`() {
        val profile = BusinessProfile(
            defaultTaxRatePercent = 6.0, defaultMarkupPercent = 35.0, defaultLaborRatePerFt = 12.0,
            defaultMinimumJobCharge = 900.0, defaultMinimumLaborCharge = 450.0, defaultGateRatePerFt = 90.0
        )
        val ann = customerBook(listOf(job("Ann", "555-010-4567", "ann@example.test", "1 Elm St"))).single()
        val next = nextJobFor(ann, newPricedJob(profile, emptyList()))
        assertEquals(listOf("Ann", "555-010-4567", "ann@example.test", "1 Elm St"), listOf(next.customerName, next.phone, next.email, next.address))
        assertEquals(
            listOf(6.0, 35.0, 12.0, 900.0, 450.0, 90.0),
            listOf(next.taxRatePercent, next.markupPercent, next.laborRatePerFt, next.minimumJobCharge, next.minimumLaborCharge, next.gateRatePerFt)
        )
        val tier = PricingTier(name = "residential", laborRatePerFt = 15.0, laborFlatFee = 50.0, markupPercent = 40.0, discountPercent = 5.0)
        val tiered = nextJobFor(ann, newPricedJob(profile, listOf(PricingTier(name = "Commercial"), tier)))
        assertEquals(listOf(15.0, 50.0, 40.0, 5.0), listOf(tiered.laborRatePerFt, tiered.laborFlatFee, tiered.markupPercent, tiered.discountPercent))
        assertEquals("residential", tiered.pricingTierName)
    }

    @Test
    fun `the address is filled in only when there has been just one`() {
        val a = job("Ann", "555-010-4567", address = "1 Elm St")
        val b = job("Ann", "555-010-4567", address = "1 elm st ")
        assertEquals("1 elm st", customerBook(listOf(a, b)).single().onlyAddress)
        assertEquals("", customerBook(listOf(a, b, job("Ann", "555-010-4567", address = "2 Oak St"))).single().onlyAddress)
    }

    @Test
    fun `both buttons that start a job use the company's prices`() {
        fun src(path: String) = File("src/main/java/com/fenceestimator/app/ui/$path").readText()
        assertTrue("nextJobFor(customer, newPricedJob(" in src("customers/CustomersViewModel.kt"))
        assertTrue("repository.createJob(newPricedJob(" in src("jobs/JobsViewModel.kt"))
    }
}
