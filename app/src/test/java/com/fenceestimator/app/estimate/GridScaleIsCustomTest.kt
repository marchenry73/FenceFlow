package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.Job
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * WHEN IS A GRID JOB ON A SCALE THAT IS NOT ITS GRID'S?
 *
 * [DrawingScale.gridScaleIsCustom] decides whether the drawing screen shows
 * "using the standard scale" or warns and offers Reset scale. It exists
 * because the screen used to ask a different question and got it wrong for
 * most jobs: `calibrationPixelsPerFoot != PIXELS_PER_FOOT_GRID`, against the
 * flat 20, which is the correct scale for a 400 ft grid and nothing else.
 *
 * The cases below are the grid sizes a contractor actually picks, not invented
 * numbers: 400 ft is the default, and 25 ft is the extent of the one job in
 * this project's history known to carry a stale calibration (20 units per
 * foot where its grid's own scale is 320 -- a 16x error, and the reason
 * resetGridCalibration() was written).
 */
class GridScaleIsCustomTest {

    private fun job(extentFt: Float, calibration: Float?) =
        Job(customerName = "Test", gridExtentFt = extentFt, calibrationPixelsPerFoot = calibration)

    @Test
    fun `no calibration at all is not a custom scale`() {
        // The ordinary grid job. It measures by the grid, which is the point of
        // the grid -- warning about it would be warning about every job.
        for (extent in listOf(25f, 100f, 400f, 800f)) {
            assertFalse(
                "a job with no stored calibration read as custom at $extent ft",
                DrawingScale.gridScaleIsCustom(job(extent, null))
            )
        }
    }

    @Test
    fun `the grid's own scale is not custom, at every size`() {
        for (extent in listOf(25f, 50f, 100f, 200f, 300f, 400f, 800f)) {
            val own = DrawingScale.unitsPerFoot(extent)
            assertFalse(
                "a job seeded at its own grid scale ($own units/ft on a $extent ft grid) read as custom",
                DrawingScale.gridScaleIsCustom(job(extent, own))
            )
        }
    }

    @Test
    fun `the stale 20-on-a-25-foot-grid job is custom`() {
        // The case this is for. 8000 / 25 = 320, so 20 is 1/16th of the scale
        // the drawing is at: every length reads a sixteenth of its real size.
        assertEquals(320f, DrawingScale.unitsPerFoot(25f), 0.001f)
        assertTrue(
            "the 16x-wrong job did not read as custom",
            DrawingScale.gridScaleIsCustom(job(25f, 20f))
        )
    }

    @Test
    fun `a scale off by a rounding error is not custom`() {
        // 8000 / 300 is 26.666..., which does not round-trip through a Float
        // column exactly. A job re-seeded at the same extent must not start
        // warning about itself on the last bit.
        val own = DrawingScale.unitsPerFoot(300f)
        assertTrue("this case is only meaningful on a non-exact scale", own != own.toInt().toFloat())
        assertFalse(
            "a scale within a rounding error of the grid's own read as custom",
            DrawingScale.gridScaleIsCustom(job(300f, own * 1.0001f))
        )
        assertFalse(DrawingScale.gridScaleIsCustom(job(300f, own * 0.9999f)))
    }

    @Test
    fun `a scale off by more than one percent is custom`() {
        // The tolerance has to bite somewhere, and 1% of a scale is far below
        // anything a person would set deliberately.
        val own = DrawingScale.unitsPerFoot(100f)
        assertTrue(DrawingScale.gridScaleIsCustom(job(100f, own * 1.05f)))
        assertTrue(DrawingScale.gridScaleIsCustom(job(100f, own * 0.95f)))
    }

    @Test
    fun `a nonsense extent does not make every job look custom`() {
        // gridExtentFt is a Float column; 0 or negative is not reachable from
        // the picker but is reachable from a bad sync row, and the answer there
        // must be "say nothing", not "warn on a figure we cannot compute".
        for (extent in listOf(0f, -1f, -400f)) {
            assertFalse(
                "a job with extent $extent read as custom",
                DrawingScale.gridScaleIsCustom(job(extent, 20f))
            )
        }
    }

    @Test
    fun `CANARY -- the predicate the screen used to ask was wrong for most jobs`() {
        // This is the bug, written out so the old comparison cannot come back
        // as a "simplification". On a 400 ft grid the two agree, which is
        // exactly why it survived: the default job looks fine.
        val old = { j: Job -> j.calibrationPixelsPerFoot != null &&
            j.calibrationPixelsPerFoot != DrawingScale.PIXELS_PER_FOOT_GRID }

        val default = job(400f, DrawingScale.unitsPerFoot(400f))
        assertEquals(
            "the two predicates must agree on the DEFAULT grid, or this canary is " +
                "about something else",
            DrawingScale.gridScaleIsCustom(default), old(default)
        )

        // ...and disagree on every other grid size, where the old one cried
        // "your own scale" at a job sitting on the standard one.
        for (extent in listOf(25f, 50f, 100f, 200f, 800f)) {
            val onItsOwnScale = job(extent, DrawingScale.unitsPerFoot(extent))
            assertFalse(
                "a $extent ft grid on its own scale is not custom",
                DrawingScale.gridScaleIsCustom(onItsOwnScale)
            )
            assertTrue(
                "THE CANARY DID NOT FIRE at $extent ft: the old predicate no longer " +
                    "disagrees, so either PIXELS_PER_FOOT_GRID or unitsPerFoot has " +
                    "changed and this test is no longer about the bug it names",
                old(onItsOwnScale)
            )
        }
    }

    @Test
    fun `CANARY -- 20 is the grid's own scale at exactly one size`() {
        // The fact the old predicate rested on, pinned: if this stops being
        // true, the comment in gridScaleIsCustom needs rewriting.
        assertEquals(
            "PIXELS_PER_FOOT_GRID should be unitsPerFoot of the canvas size / 20",
            DrawingScale.PIXELS_PER_FOOT_GRID,
            DrawingScale.unitsPerFoot(DrawingScale.GRID_CANVAS_SIZE / DrawingScale.PIXELS_PER_FOOT_GRID),
            0.001f
        )
        assertEquals(400f, DrawingScale.GRID_CANVAS_SIZE / DrawingScale.PIXELS_PER_FOOT_GRID, 0.001f)
    }
}
