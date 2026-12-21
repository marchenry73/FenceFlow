package com.fenceestimator.app.ui.crew

import com.fenceestimator.app.cloud.CLOCK_LOCATION_COLUMNS_LIVE
import com.fenceestimator.app.cloud.CloudTimeEntry
import com.fenceestimator.app.cloud.CloudTimeEntryPush
import com.fenceestimator.app.cloud.CloudSettings
import com.fenceestimator.app.cloud.UserRole
import com.fenceestimator.app.cloud.companySnapshot
import com.fenceestimator.app.cloud.mergedWith
import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.cloud.cloudJson
import com.fenceestimator.app.cloud.toInsertRow
import com.fenceestimator.app.cloud.withCloudLocation
import com.fenceestimator.app.data.SchemaV64
import com.fenceestimator.app.data.TimeEntry
import com.fenceestimator.app.ui.crew.ClockLocation.Verdict
import com.fenceestimator.app.ui.crew.ClockLocation.withClockIn
import com.fenceestimator.app.ui.crew.ClockLocation.withClockOut
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Location clock-in, the rules (owner, 20 Dec): one fix per punch, the
 * distance from the job's own map point, the company's radius, a refused or
 * missing fix still saves the punch, and nothing is asked while the company
 * has it off or the cloud cannot take it.
 */
class ClockLocationTest {

    // A job in Columbus, Ohio, and points measured from it.
    private val siteLat = 39.9612
    private val siteLng = -82.9988

    // One thousandth of a degree of latitude is about 364.8 ft anywhere.
    private val oneThousandthLatFt = 364.8

    @Test
    fun `distance is the great-circle distance in feet`() {
        assertEquals(0.0, ClockLocation.distanceFt(siteLat, siteLng, siteLat, siteLng), 1e-6)
        assertEquals(oneThousandthLatFt, ClockLocation.distanceFt(siteLat, siteLng, siteLat + 0.001, siteLng), 0.5)
        // A degree of longitude shrinks with cos(latitude).
        val east = ClockLocation.distanceFt(siteLat, siteLng, siteLat, siteLng + 0.001)
        assertEquals(oneThousandthLatFt * Math.cos(Math.toRadians(siteLat)), east, 0.5)
        // Symmetric, and sane over a long way (Columbus to Cleveland, ~127 mi).
        val far = ClockLocation.distanceFt(siteLat, siteLng, 41.4993, -81.6944)
        assertEquals(far, ClockLocation.distanceFt(41.4993, -81.6944, siteLat, siteLng), 1e-6)
        assertEquals(127.0, far / 5280.0, 3.0)
    }

    @Test
    fun `the radius flag is at the job inside 500 ft and away beyond it`() {
        val r = ClockLocation.radiusFt(null)
        assertEquals(500, r)
        val near = ClockLocation.stamp(ClockLocation.Fix(siteLat + 0.001, siteLng, 8.0), false, siteLat, siteLng)
        assertEquals(ClockLocation.FIX_OK, near.fix)
        assertEquals(365, near.distanceFt)
        val nearRead = ClockLocation.read(near.fix, near.lat, near.lng, near.accuracyM, near.distanceFt, siteLat, siteLng, r)
        assertEquals(Verdict.AT_JOB, nearRead.verdict)
        assertFalse(nearRead.rough)

        val far = ClockLocation.stamp(ClockLocation.Fix(siteLat + 0.00225, siteLng, 8.0), false, siteLat, siteLng)
        assertEquals(821.0, far.distanceFt!!.toDouble(), 2.0)
        val farRead = ClockLocation.read(far.fix, far.lat, far.lng, far.accuracyM, far.distanceFt, siteLat, siteLng, r)
        assertEquals(Verdict.AWAY, farRead.verdict)
        assertEquals(far.distanceFt, farRead.distanceFt)

        // Exactly on the radius still counts as at the job.
        assertEquals(Verdict.AT_JOB, ClockLocation.read("ok", siteLat, siteLng, null, 500, null, null, 500).verdict)
        assertEquals(Verdict.AWAY, ClockLocation.read("ok", siteLat, siteLng, null, 501, null, null, 500).verdict)
    }

    @Test
    fun `the company radius is held to 100 ft to a mile`() {
        assertEquals(100, ClockLocation.radiusFt(10))
        assertEquals(5280, ClockLocation.radiusFt(99_999))
        assertEquals(800, ClockLocation.radiusFt(800))
    }

    @Test
    fun `a fix coarser than the radius is said to be rough`() {
        val read = ClockLocation.read("ok", siteLat, siteLng, 400.0, 900, null, null, 500)
        assertEquals(Verdict.AWAY, read.verdict)
        assertTrue("400 m is 1312 ft, wider than a 500 ft radius", read.rough)
    }

    @Test
    fun `refused or unavailable saves the punch with no place`() {
        val refused = ClockLocation.stamp(null, refused = true, siteLat = siteLat, siteLng = siteLng)
        assertEquals(ClockLocation.Stamp(null, null, null, null, "refused"), refused)
        val none = ClockLocation.stamp(null, refused = false, siteLat = siteLat, siteLng = siteLng)
        assertEquals("unavailable", none.fix)
        // A 0/0 fix is the "nothing" a broken provider hands back, not a place.
        assertEquals("unavailable", ClockLocation.stamp(ClockLocation.Fix(0.0, 0.0, 5.0), false, siteLat, siteLng).fix)
        assertEquals(Verdict.NO_LOCATION, ClockLocation.read("refused", null, null, null, null, siteLat, siteLng, 500).verdict)

        val shift = TimeEntry(jobId = 1, startedAt = 1_000L).withClockIn(refused)
        assertEquals("refused", shift.clockInFix)
        assertNull(shift.clockInLat)
        assertNull("clock out is its own punch", shift.clockOutFix)
    }

    @Test
    fun `a job with no map point gives a place but no distance`() {
        val s = ClockLocation.stamp(ClockLocation.Fix(siteLat, siteLng, 5.0), false, null, null)
        assertEquals("ok", s.fix)
        assertNull(s.distanceFt)
        assertEquals(Verdict.NO_JOB_POINT, ClockLocation.read(s.fix, s.lat, s.lng, s.accuracyM, s.distanceFt, null, null, 500).verdict)
        // 0/0 on a job is the office's "address not found" mark: no point.
        assertNull(ClockLocation.stamp(ClockLocation.Fix(siteLat, siteLng, 5.0), false, 0.0, 0.0).distanceFt)
        // The job found its point later: measured from it now.
        val later = ClockLocation.read(s.fix, s.lat, s.lng, s.accuracyM, null, siteLat + 0.001, siteLng, 500)
        assertEquals(Verdict.AT_JOB, later.verdict)
        assertEquals(365, later.distanceFt)
    }

    @Test
    fun `a shift from before the setting reads as not recorded`() {
        val old = TimeEntry(jobId = 1, startedAt = 1_000L, endedAt = 2_000L)
        assertEquals(Verdict.NOT_RECORDED, ClockLocation.readClockIn(old, siteLat, siteLng, 500).verdict)
        assertEquals(Verdict.NOT_RECORDED, ClockLocation.readClockOut(old, siteLat, siteLng, 500).verdict)
    }

    @Test
    fun `the setting off or the cloud not ready means no request at all`() {
        assertFalse(ClockLocation.shouldAsk(companyRecords = null, columnsLive = true))
        assertFalse(ClockLocation.shouldAsk(companyRecords = false, columnsLive = true))
        assertFalse(ClockLocation.shouldAsk(companyRecords = true, columnsLive = false))
        assertTrue(ClockLocation.shouldAsk(companyRecords = true, columnsLive = true))
        // This build: r122 is not applied, so nobody is asked.
        assertFalse(ClockLocation.shouldAsk(true, CLOCK_LOCATION_COLUMNS_LIVE))
    }

    private fun stamped(): TimeEntry = TimeEntry(syncId = "s-1", jobId = 1, startedAt = 1_000L, endedAt = 2_000L)
        .withClockIn(ClockLocation.stamp(ClockLocation.Fix(siteLat + 0.001, siteLng, 6.5), false, siteLat, siteLng))
        .withClockOut(ClockLocation.stamp(null, refused = true, siteLat = siteLat, siteLng = siteLng))

    private fun pushed(entry: TimeEntry, live: Boolean) = cloudJson.encodeToJsonElement(
        CloudTimeEntryPush.serializer(),
        entry.toInsertRow("co-1", "job-1", "emp-1", locationColumnsLive = live)
    ).jsonObject

    @Test
    fun `the stamps go up with the shift once the columns exist`() {
        val json = pushed(stamped(), live = true)
        assertEquals("ok", json["clock_in_fix"]?.jsonPrimitive?.content)
        assertEquals(siteLat + 0.001, json["clock_in_lat"]!!.jsonPrimitive.content.toDouble(), 1e-9)
        assertEquals("365", json["clock_in_distance_ft"]?.jsonPrimitive?.content)
        assertEquals("6.5", json["clock_in_accuracy_m"]?.jsonPrimitive?.content)
        assertEquals("refused", json["clock_out_fix"]?.jsonPrimitive?.content)
        assertFalse("no place, no key", json.containsKey("clock_out_lat"))
    }

    @Test
    fun `no location key is sent while the columns do not exist`() {
        val json = pushed(stamped(), live = false)
        assertTrue(json.keys.none { it.startsWith("clock_") })
        // And an unstamped shift never sends one either way.
        val plain = TimeEntry(syncId = "s-2", jobId = 1, startedAt = 1_000L, endedAt = 2_000L)
        assertTrue(pushed(plain, live = true).keys.none { it.startsWith("clock_") })
    }

    @Test
    fun `a pull keeps this phone's stamps when the cloud says nothing`() {
        val local = stamped()
        val silent = CloudTimeEntry(companyId = "co-1", syncId = "s-1", jobSyncId = "job-1", startedAt = "1970-01-01T00:00:01Z")
        assertEquals(local, local.withCloudLocation(silent))

        val fromCloud = silent.copy(clockOutFix = "ok", clockOutLat = 40.0, clockOutLng = -83.0, clockOutDistanceFt = 7000)
        val merged = TimeEntry(syncId = "s-1", jobId = 1, startedAt = 1_000L).withCloudLocation(fromCloud)
        assertEquals("ok", merged.clockOutFix)
        assertEquals(7000, merged.clockOutDistanceFt)
        assertNull("the clock-in punch the cloud did not carry stays unknown", merged.clockInFix)
    }

    @Test
    fun `the cloud row decodes with and without the columns`() {
        val bare = cloudJson.decodeFromString(
            CloudTimeEntry.serializer(),
            """{"company_id":"c","sync_id":"s","job_sync_id":"j","started_at":"2026-12-21T10:00:00Z"}"""
        )
        assertNull(bare.clockInFix)
        val full = cloudJson.decodeFromString(
            CloudTimeEntry.serializer(),
            """{"company_id":"c","sync_id":"s","job_sync_id":"j","started_at":"2026-12-21T10:00:00Z",
               "clock_in_fix":"ok","clock_in_lat":39.9,"clock_in_lng":-83.0,"clock_in_accuracy_m":12.0,
               "clock_in_distance_ft":40,"clock_out_fix":null}"""
        )
        assertEquals("ok", full.clockInFix)
        assertEquals(40, full.clockInDistanceFt)
        assertNull(full.clockOutFix)
    }

    @Test
    fun `the 63 to 64 move adds exactly the ten nullable columns`() {
        val names = SchemaV64.MIGRATION_63_64_STATEMENTS.map { it.substringAfter("ADD COLUMN `").substringBefore('`') }
        assertEquals(
            listOf(
                "clockInLat", "clockInLng", "clockInAccuracyM", "clockInDistanceFt", "clockInFix",
                "clockOutLat", "clockOutLng", "clockOutAccuracyM", "clockOutDistanceFt", "clockOutFix"
            ),
            names
        )
        assertTrue(SchemaV64.MIGRATION_63_64_STATEMENTS.all { it.startsWith("ALTER TABLE `time_entries`") && "NOT NULL" !in it })
    }

    @Test
    fun `only the owner and a manager may change the setting`() {
        UserRole.values().forEach { role ->
            val may = ClockLocation.mayChangeSetting(role, guestDemo = false)
            assertEquals(role.name, role == UserRole.OWNER || role == UserRole.MANAGER, may)
        }
        assertFalse("a crew login cannot change it", ClockLocation.mayChangeSetting(UserRole.CREW, false))
        assertFalse("nor the demo, even as owner", ClockLocation.mayChangeSetting(UserRole.OWNER, true))
        assertFalse("nor a phone with no role", ClockLocation.mayChangeSetting(null, false))
    }

    @Test
    fun `the notice comes once, before the first punch that would ask`() {
        assertEquals(ClockLocation.BeforePunch.EXPLAIN_THEN_ASK, ClockLocation.beforePunch(asks = true, granted = false, askedBefore = false))
        assertEquals(ClockLocation.BeforePunch.PUNCH, ClockLocation.beforePunch(asks = true, granted = false, askedBefore = true))
        assertEquals(ClockLocation.BeforePunch.PUNCH, ClockLocation.beforePunch(asks = true, granted = true, askedBefore = false))
        assertEquals("setting off: never a prompt", ClockLocation.BeforePunch.PUNCH, ClockLocation.beforePunch(asks = false, granted = false, askedBefore = false))
    }

    @Test
    fun `one reading measured against each job it closes or opens`() {
        val p = ClockLocation.Punch(at = 5_000L, fix = ClockLocation.Fix(siteLat, siteLng, 4.0), refused = false)
        assertEquals(0, p.stampFor(siteLat, siteLng).distanceFt)
        assertEquals(365, p.stampFor(siteLat + 0.001, siteLng).distanceFt)
        assertEquals("refused", ClockLocation.Punch(5_000L, null, refused = true).stampFor(siteLat, siteLng).fix)
    }

    @Test
    fun `the setting travels with the company settings and only when chosen`() {
        val unchosen = companySnapshot(BusinessProfile())
        assertFalse(unchosen.containsKey("clock_location_enabled"))
        assertFalse(unchosen.containsKey("clock_location_radius_ft"))

        val on = companySnapshot(BusinessProfile(clockLocationEnabled = true, clockLocationRadiusFt = 800))
        assertEquals("true", on["clock_location_enabled"]?.jsonPrimitive?.content)
        assertEquals("800", on["clock_location_radius_ft"]?.jsonPrimitive?.content)
        // A radius the server would refuse (and the whole save with it) stays home.
        assertFalse(companySnapshot(BusinessProfile(clockLocationRadiusFt = 50)).containsKey("clock_location_radius_ft"))

        val pulled = BusinessProfile().mergedWith(CloudSettings(clockLocationEnabled = true, clockLocationRadiusFt = 300))
        assertEquals(true, pulled.clockLocationEnabled)
        assertEquals(300, pulled.clockLocationRadiusFt)
        // The cloud saying nothing keeps this phone's answer.
        assertEquals(true, pulled.mergedWith(CloudSettings()).clockLocationEnabled)
    }

    @Test
    fun `the map link names the place and nothing else`() {
        assertEquals(
            "https://www.google.com/maps/search/?api=1&query=39.961200,-82.998800",
            ClockLocation.mapLink(siteLat, siteLng)
        )
    }
}
