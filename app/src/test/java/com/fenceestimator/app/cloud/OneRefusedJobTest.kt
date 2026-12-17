package com.fenceestimator.app.cloud

import io.ktor.client.plugins.HttpRequestTimeoutException
import kotlinx.coroutines.CancellationException
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter

/**
 * One job the server refuses must not stop the others. On 14 and 15 December
 * 2026 every new job a manager made was refused (supabase_r116), and that one
 * answer ended the manager's whole job sync on each pass.
 */
class OneRefusedJobTest {

    private val server = RealRestErrors()

    @After
    fun close() = server.close()

    private val notNull = "null value in column \"refund_reason\" of relation \"jobs\" violates not-null constraint"
    private val row = "Failing row contains (1, Jane Example, 555-0100, 12 Sample St)."

    /** The push loop's shape: each job goes up, or is held, or ends the pass. */
    private fun push(refusals: JobRefusals, answers: Map<String, Throwable?>): List<String> {
        val landed = mutableListOf<String>()
        for ((job, answer) in answers) {
            landed += refusals.sendOrHold { answer?.let { throw it }; job } ?: continue
        }
        return landed
    }

    @Test
    fun `the jobs after a refused one still go up`() {
        val refusals = JobRefusals()
        val landed = push(refusals, linkedMapOf("a" to null, "b" to server.of(400, notNull, row, "jobs"), "c" to null))
        assertEquals(listOf("a", "c"), landed)
        assertEquals(1, refusals.count)
    }

    @Test
    fun `a conflict, a bad value and a missing permission each hold one job`() {
        for (status in listOf(400, 403, 409, 422)) {
            assertTrue("$status ended the pass", JobRefusals.isAboutOneJob(server.of(status, "no", rpc = "jobs")))
        }
    }

    @Test
    fun `what is not about the job still ends the pass`() {
        val passWide = listOf(401, 404, 408, 429, 500, 503).map { server.of(it, "not now", rpc = "jobs") } +
            listOf(HttpRequestTimeoutException("jobs", 10_000), java.io.IOException("connection reset"), CancellationException("stop"))
        for (error in passWide) {
            val refusals = JobRefusals()
            try {
                push(refusals, linkedMapOf("a" to error, "b" to null))
                fail("$error was taken for a refused job")
            } catch (thrown: Throwable) {
                assertSame(error, thrown)
            }
            assertEquals(0, refusals.count)
            assertNull(refusals.first)
        }
    }

    @Test
    fun `the report gives the reason and never the customer`() {
        val raw = server.of(400, notNull, row, "jobs")
        assertTrue("the fixture no longer carries the row, so this proves nothing", "Jane Example" in raw.message.orEmpty())

        val refusals = JobRefusals().apply { hold(RuntimeException("wrapped", raw)) }
        val sent = StringWriter().also { refusals.first!!.printStackTrace(PrintWriter(it)) }.toString()
        assertTrue(sent, notNull in sent && "400" in sent)
        for (private in listOf("Jane", "555-0100", "Sample St")) assertFalse("$private left the phone", private in sent)
    }

    @Test
    fun `an error the server did not send is reported as it is`() {
        val error = IllegalStateException("decoding")
        assertSame(error, JobRefusals.withoutRowDetails(error))
    }

    // The pass now goes on to fetch after a refusal, so the fetch must leave the refused job's own edits alone.
    @Test
    fun `a price signed on a refused job is not put back to the old one`() {
        val cloud = CloudJob(syncId = "j", companyId = "c", acceptedTotal = 3620.0, updatedAt = "2026-12-15T10:00:00+00:00")
        val inStep = cloud.toLocalJob().copy(acceptedTotal = null)
        assertEquals("a job in step still takes the cloud's figure", 3620.0, acceptedTotalToAdopt(inStep, cloud)!!, 0.001)

        val signedHere = inStep.copy(acceptedTotal = 9710.0, updatedAt = inStep.updatedAt + 60_000)
        assertNull(acceptedTotalToAdopt(signedHere, cloud))

        val sync = File("src/main/java/com/fenceestimator/app/cloud/JobSync.kt").readText()
        assertFalse("the fetch asks without looking for unsent edits", "acceptedTotalToAdopt(local.acceptedTotal, cloudJob" in sync)
    }

    // JobSync.sync has no seam for a pretend server, so these two are read from its source.

    @Test
    fun `every whole-row write to jobs goes through the holder`() {
        val sync = File("src/main/java/com/fenceestimator/app/cloud/JobSync.kt").readText()
        val loop = sync.substring(sync.indexOf("for (job in localJobs) {"), sync.indexOf("val incoming = mutableListOf<IncomingChange>()"))
        val writes = Regex("""from\("jobs"\)\.(insert|update|upsert)\(""").findAll(loop).toList()
        assertEquals(2, writes.size)
        for (write in writes) {
            val before = loop.substring(0, write.range.first)
            assertTrue(write.value, Regex("""refusals\.sendOrHold \{\s+SupabaseModule\.client\.postgrest\.$""").containsMatchIn(before))
        }
        assertTrue("held jobs are not counted", "heldBack + refusals.count" in sync && "refusal = refusals.first" in sync)
    }

    @Test
    fun `a refused job and a failed job sync are both reported, without the row`() {
        val auto = File("src/main/java/com/fenceestimator/app/cloud/AutoSync.kt").readText()
        assertTrue("result.getOrNull()?.refusal ?: result.exceptionOrNull()" in auto)
        assertTrue("""CrashReporter.report(context, "job-sync", JobRefusals.withoutRowDetails(it))""" in auto)
    }
}
