package com.fenceestimator.app.data

import com.fenceestimator.app.ui.survey.MAX_SATELLITE_TILES
import com.fenceestimator.app.ui.survey.satelliteTilesToDrop
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** The satellite picture is of the address on the job, and survives being used. */
class SitePlaceTest {

    private val placed = Job(id = 1, address = "12 Oak St, Sample City", siteLat = 39.9, siteLon = -83.0)

    @Test
    fun `a corrected address takes the old house off the map`() {
        val now = placed.withAddress("12 Oak Ave, Sample City", placed.placedAddress())
        assertEquals("12 Oak Ave, Sample City", now.address)
        assertFalse(now.hasPlace)
        // 0/0, not null: a null is not sent, and the old place came back with the next sync.
        assertEquals(0.0 to 0.0, now.siteLat to now.siteLon)
    }

    @Test
    fun `typed letter by letter and back again, the place is given back`() {
        var job = placed
        var last: PlacedAddress? = null
        fun type(text: String) { job.placedAddress()?.let { last = it }; job = job.withAddress(text, last) }
        listOf("12 Oak St, Sample Cit", "12 Oak St, Sample Ci").forEach(::type)
        assertFalse(job.hasPlace)
        listOf("12 Oak St, Sample Cit", "12 Oak St, Sample City").forEach(::type)
        assertEquals(placed, job)
    }

    @Test
    fun `capitals, commas and spaces do not move a house, a number does`() {
        assertEquals(placed.siteLat, placed.withAddress(" 12 OAK ST  Sample City ", null).siteLat)
        assertTrue(sameAddress("12 Oak St., City", "12 oak st city"))
        assertFalse(sameAddress("12 Oak St", "1 2 Oak St"))
        assertFalse(sameAddress("12 Oak St", "112 Oak St"))
    }

    @Test
    fun `a job never looked up stays that way, and one not found is not a place`() {
        val fresh = Job(id = 1, address = "12 Oak St").withAddress("12 Oak Ave", null)
        assertNull(fresh.siteLat)
        val notFound = placed.copy(siteLat = 0.0, siteLon = 0.0)
        assertNull(notFound.placedAddress())
        assertNull(Job(id = 1).placedAddress())
    }

    @Test
    fun `an address corrected with no signal is looked up at the next opening or when the signal is back`() {
        val lost = placed.withAddress("12 Oak Ave, Sample City", placed.placedAddress())
        assertTrue(lost.waitsForPlace("12 Oak Ave, Sample City"))
        assertFalse("typed on since", lost.waitsForPlace("12 Oak Av"))
        assertFalse("on the map", placed.waitsForPlace(placed.address))
        assertFalse("never looked up: placed when first needed", Job(id = 1, address = "x").waitsForPlace("x"))

        val screen = src("ui/jobs/JobDetailScreen.kt")
        assertTrue("LaunchedEffect(jobId, onlineNow, session.canEditJobs, currentJob.lastSyncedAt) {\n        if (onlineNow && session.canEditJobs) viewModel.placeIfLost()" in screen)
        // Only a real "not found" is remembered; a failed connection is asked again.
        assertTrue("if (answer.reason == R.string.sat_place_not_found) notOnTheMap += address" in src("ui/jobs/JobDetailViewModel.kt"))
    }

    @Test
    fun `merely opening a job does not stamp a finished one, nor one whose own edit has not gone up`() {
        val lost = placed.withAddress("12 Oak Ave, Sample City", placed.placedAddress())
        // Corrected with no signal at 9:00, last synced at 8:00: the office's 10:00 save must still win.
        val waiting = lost.copy(updatedAt = 9_000L, lastSyncedAt = 8_000L)
        assertFalse(waiting.mayBePlacedUnasked())
        assertFalse("never synced", lost.copy(lastSyncedAt = null).mayBePlacedUnasked())
        // Gone up: now the lookup's answer lands on what the server has.
        val synced = waiting.copy(lastSyncedAt = 9_000L)
        assertTrue(synced.mayBePlacedUnasked())
        // An old finished job is paid by the date of its last edit.
        assertFalse(synced.copy(status = JobStatus.COMPLETED).mayBePlacedUnasked())
        assertFalse("no address", synced.copy(address = " ").mayBePlacedUnasked())
        assertFalse("on the map", placed.copy(updatedAt = 9_000L, lastSyncedAt = 9_000L).mayBePlacedUnasked())
        assertTrue("if (!now.mayBePlacedUnasked() || now.address in notOnTheMap) return" in src("ui/jobs/JobDetailViewModel.kt"))
    }

    @Test
    fun `the address box, the lookup and the drawing all go by it`() {
        assertTrue("viewModel.updateAddress(it)" in src("ui/jobs/JobDetailQuoteSections.kt"))
        val lookup = src("ui/survey/SurveyViewModel.kt").substringAfter("suspend fun ensureSiteLocation(").substringBefore("\n    }\n")
        assertTrue("current.placedAddress()?.let { return" in lookup)
        assertTrue("val place = job2.placedAddress()" in src("ui/survey/SurveyDrawScreen.kt"))
    }

    @Test
    fun `the grid is resized from the job as stored, inside the lock, to the end`() {
        val body = src("ui/survey/SurveyViewModel.kt").substringAfter("fun setGridExtent(").substringBefore("\n    }\n")
        val lock = body.indexOf("drawingWrites.withLock")
        assertTrue(body.indexOf("withContext(NonCancellable)") in 0 until lock)
        assertTrue("two quick taps scaled the points twice", body.indexOf("repository.getJob(jobId)") > lock)
        assertFalse("job.value" in body)
    }

    @Test
    fun `a rotation does not pin the drawing to the satellite grid again`() {
        val screen = src("ui/survey/SurveyDrawScreen.kt")
        assertTrue("var satelliteSettled by rememberSaveable" in screen)
        val effect = screen.substringAfter("LaunchedEffect(satelliteOn) {").substringBefore("SiteLocationResult.Failed")
        assertTrue(effect.indexOf("if (satelliteSettled) return@LaunchedEffect") in 0 until effect.indexOf("ensureSiteLocation()"))
        assertTrue("SatelliteCalibration.Ready -> satelliteSettled = true" in effect)
    }

    @Test
    fun `the drawing screen lets pictures go, never one in view`() {
        val view = (1..MAX_SATELLITE_TILES).map { "20/0/$it" }.toSet()
        assertTrue(satelliteTilesToDrop(view, view).isEmpty())
        var held = emptySet<String>()
        repeat(50) { step ->
            val now = (1..MAX_SATELLITE_TILES).map { "20/$step/$it" }.toSet()
            held = held - satelliteTilesToDrop(held, now) + now
            assertTrue(held.containsAll(now))
            assertTrue("held ${held.size}", held.size <= 3 * MAX_SATELLITE_TILES)
        }
    }

    private fun src(path: String) = File("src/main/java/com/fenceestimator/app/$path").readText().replace("\r\n", "\n")
}
