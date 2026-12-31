package com.fenceestimator.app.data

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The job screen saves on every letter. Each save used to copy the job the
 * screen last heard about, which is a moment behind, and write all of it: the
 * first letter in the phone box brought the customer's half typed name back.
 *
 * Read from the source: Room does not run in these tests.
 */
class QuickEditsAllStickTest {

    private fun src(path: String) = File("src/main/java/com/fenceestimator/app/$path").readText().replace("\r\n", "\n")

    private fun body(path: String, start: String): String {
        val text = src(path)
        assertTrue("$start is gone from $path", start in text)
        return text.substringAfter(start).substringBefore("\n    }\n")
    }

    @Test
    fun `an edit goes onto the stored row, read in the transaction that writes it`() {
        val edit = body("data/Repository.kt", "suspend fun editJob(")
        assertTrue("updateJobAtomically(jobId) { now -> change(now)" in edit)
        assertTrue("the edit clock follows the stored row", "updatedAt = editClock(now)" in edit)
        assertTrue("the guest demo stays read only", "guardWrite(\"updateJob\")" in edit)
        val atomically = src("data/Repository.kt").substringAfter("suspend fun updateJobAtomically(")
        assertTrue(atomically.indexOf("db.withTransaction") in 0 until atomically.indexOf("jobDao.getById(jobId)"))
    }

    @Test
    fun `no edit that waits or follows another writes back a copy from before`() {
        listOf(
            "ui/jobs/JobDetailViewModel.kt" to "fun update(transform: (Job) -> Job)",
            "ui/jobs/JobDetailViewModel.kt" to "suspend fun followComputedDuration(",
            "ui/jobs/JobDetailViewModel.kt" to "fun reconcilePaymentStatus(",
            "ui/jobs/JobDetailViewModel.kt" to "fun recordRefund(",
            "ui/crew/CrewJobViewModel.kt" to "fun captureFinalSignOff(",
            "ui/crew/CrewJobViewModel.kt" to "fun markJobComplete(",
            "ui/estimate/EstimateViewModel.kt" to "fun applySupplierPrices(",
            // The teardown window types money on the drawing: the hours follow
            // each digit, and wrote the row from before that digit back.
            "ui/survey/SurveyViewModel.kt" to "suspend fun followComputedDuration(",
            "ui/survey/SurveyViewModel.kt" to "fun setTeardownCharge(",
            "ui/survey/SurveyViewModel.kt" to "fun editTeardown(",
            "ui/survey/SurveyViewModel.kt" to "suspend fun ensureSiteLocation(",
            "ui/survey/SurveyViewModel.kt" to "fun applyCalibration(",
            "ui/survey/SurveyViewModel.kt" to "fun ensureGridCalibration(",
            "ui/survey/SurveyViewModel.kt" to "fun setGridExtent(",
            "ui/survey/SurveyViewModel.kt" to "fun setGridLineSpacingFt("
        ).forEach { (path, start) ->
            val code = body(path, start)
            assertTrue(start, "repository.editJob(jobId" in code)
            assertFalse(start, "repository.updateJob(" in code)
        }
        // Not an edit of this phone's: the server has it already, so the clock stays.
        val stage = body("ui/crew/CrewJobViewModel.kt", "fun moveStage(")
        assertTrue("repository.updateJobAtomically(jobId) { now -> now.copy(productionStage = nextStage) }" in stage)
        assertFalse("updateJobFromCloud(" in stage)
    }

    @Test
    fun `a payment settles the status from the money just written`() {
        val record = body("ui/jobs/JobDetailViewModel.kt", "fun recordPayment(")
        assertTrue("reconcilePaymentStatus(repository.getJob(jobId))" in record)
        val settle = body("ui/jobs/JobDetailViewModel.kt", "fun reconcilePaymentStatus(")
        assertTrue("it.amountPaid == current.amountPaid" in settle && "it.refundedAmount == current.refundedAmount" in settle)
    }

    @Test
    fun `the sync merges each job onto the row as it is when its turn comes`() {
        val pull = src("cloud/JobSync.kt").substringAfter("for (cloudJob in cloudJobs) {").substringBefore("pulledKeepingEdits(")
        assertTrue("known?.let { repository.getJob(it.id) }" in pull)
        assertTrue("a job deleted meanwhile is not made again", "if (known != null && local == null) continue" in pull)
    }
}
