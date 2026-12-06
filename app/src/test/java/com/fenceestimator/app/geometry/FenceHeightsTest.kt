package com.fenceestimator.app.geometry

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * THE HEIGHT ON THE DRAWING HAS TO READ THE WAY A FENCER SAYS IT, AND A JOINT
 * BETWEEN TWO HEIGHTS HAS TO BE THE ONLY THING MARKED AS ONE.
 *
 * [FenceHeights] is the whole of the height labelling decision, kept pure so
 * it can be tested without a drawing or a database. Two things can go wrong.
 *
 * THE LABEL. Fence heights are whole feet almost all of the time -- 4, 6, 8 --
 * and "6.0'" is not how anybody writes six foot fence. A label nobody writes
 * is a label people stop reading, and this one exists to be checked against a
 * spec before pricing.
 *
 * THE MARK. A joint where both sides are 6 ft must NOT be marked. The mark
 * means "the fence changes height here", and marking every joint would make
 * the one that matters invisible -- which is worse than not marking at all,
 * because the height at a joint decides which side is billed for the shared
 * post.
 *
 * WHAT WAS WATCHED FAILING. [FenceHeights.label] was written first always
 * formatting to one decimal, and [FenceHeights.splitAt] first returning every
 * height it found rather than the distinct ones. The FOUR cases marked CAUGHT
 * went red against that code; the CONTROL cases were green against it and are
 * not counted -- including the half-height label, which reads "4.5'" either
 * way and so proves nothing about the fix, only that it was not broken.
 *
 * No arithmetic here decides which run is billed for a shared post. That is
 * EstimateEngine's, it is deliberately not duplicated, and nothing in this
 * file reads or re-states it.
 */
class FenceHeightsTest {

    private fun ends(vararg runIds: String) = runIds.map { JoinEnd(it, atEnd = true) }

    private val heights = mapOf("a" to 6f, "b" to 6f, "c" to 4f, "d" to 4.5f)
    private val heightOf: (String) -> Float? = { heights[it] }

    // ------------------------------------------------------------------
    // CAUGHT
    // ------------------------------------------------------------------

    @Test
    fun `a six foot fence reads as six feet, not six point zero`() {
        assertEquals("6'", FenceHeights.label(6f))
        assertEquals("4'", FenceHeights.label(4f))
        assertEquals("8'", FenceHeights.label(8f))
    }

    @Test
    fun `a whole height stored with float noise still reads whole`() {
        // 6f through a scale and back can arrive as 5.9999995.
        assertEquals("6'", FenceHeights.label(5.9999995f))
        assertEquals("6'", FenceHeights.label(6.0000005f))
    }

    @Test
    fun `a joint where both sides are the same height is not a height split`() {
        // The mark means "the fence changes height here". Marking this one
        // would make the one that matters invisible.
        assertNull("both 6 ft", FenceHeights.splitAt(ends("a", "b"), heightOf))
    }

    @Test
    fun `a T where all three agree is not a height split either`() {
        val same = mapOf("a" to 6f, "b" to 6f, "e" to 6f)
        assertNull(
            "three ends, one height",
            FenceHeights.splitAt(ends("a", "b", "e")) { same[it] },
        )
    }

    // ------------------------------------------------------------------
    // CONTROLS
    // ------------------------------------------------------------------

    @Test
    fun `a half height keeps its half`() {
        // Green before the fix as well: one decimal is right for 4.5 ft. Here
        // because the fix must not round it away to "4'" or "5'", which is a
        // different fence and a different post length.
        assertEquals("4.5'", FenceHeights.label(4.5f))
    }

    @Test
    fun `a joint between four and six feet is a height split, lowest first`() {
        assertEquals(listOf(4f, 6f), FenceHeights.splitAt(ends("c", "a"), heightOf))
        // And the order does not depend on the order the ends arrived in.
        assertEquals(listOf(4f, 6f), FenceHeights.splitAt(ends("a", "c"), heightOf))
    }

    @Test
    fun `a T of three heights reports all three`() {
        assertEquals(listOf(4f, 4.5f, 6f), FenceHeights.splitAt(ends("c", "d", "a"), heightOf))
    }

    @Test
    fun `an end whose side cannot be found is skipped, not guessed at`() {
        // A joint half of whose members are missing is not evidence of a
        // height change.
        assertNull("one known height is not a split", FenceHeights.splitAt(ends("a", "gone"), heightOf))
        assertNull("none known", FenceHeights.splitAt(ends("gone", "also-gone"), heightOf))
    }

    @Test
    fun `a height that is not a measurement is not labelled`() {
        assertNull("zero", FenceHeights.label(0f))
        assertNull("negative", FenceHeights.label(-6f))
        assertNull("not a number", FenceHeights.label(Float.NaN))
        assertNull("infinite", FenceHeights.label(Float.POSITIVE_INFINITY))
    }

    @Test
    fun `a nonsense height does not become a split`() {
        val odd = mapOf("a" to 6f, "bad" to Float.NaN, "zero" to 0f)
        assertNull("NaN is not a second height", FenceHeights.splitAt(ends("a", "bad")) { odd[it] })
        assertNull("nor is zero", FenceHeights.splitAt(ends("a", "zero")) { odd[it] })
    }

    @Test
    fun `heights a hair apart are the same fence`() {
        assertTrue("4 and 6 differ", FenceHeights.differ(4f, 6f))
        assertTrue("float noise does not", !FenceHeights.differ(6f, 6.0000005f))
    }

    @Test
    fun `no ends at all is not a split`() {
        assertNull(FenceHeights.splitAt(emptyList(), heightOf))
    }
}
