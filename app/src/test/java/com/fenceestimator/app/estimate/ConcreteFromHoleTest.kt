package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.estimate.ConcreteFromHole.Post
import com.fenceestimator.app.estimate.ConcreteFromHole.PostShape
import com.fenceestimator.app.estimate.ConcreteFromHole.Result
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Bags per post from the hole a crew digs (owner's ideas list, phone drawing 5). */
class ConcreteFromHoleTest {

    private val fourByFour = Post(PostShape.SQUARE, 3.5)

    private fun bags(r: Result): Float {
        assertTrue("expected bags, got $r", r is Result.Bags)
        return (r as Result.Bags).perPost
    }

    @Test
    fun `a 10 inch hole 30 inches deep around a 4x4 takes three and a quarter 50 lb bags`() {
        // (pi*25 - 12.25) * 30 = 1988.7 cu in = 1.151 cu ft; / 0.375 = 3.07 bags.
        val r = ConcreteFromHole.bagsPerPost(10.0, 30.0, fourByFour, 50) as Result.Bags
        assertEquals(1.151, r.concreteCuFt, 0.001)
        assertEquals(3.25f, r.perPost, 0f)
    }

    @Test
    fun `a box holding text that is not a number proposes nothing, not its last good value`() {
        val good = ConcreteFromHole.bagsPerPost(10.0, 30.0, fourByFour, 50)
        assertEquals(good, ConcreteFromHole.proposal(good, boxesReadable = true))
        assertEquals(Result.BadSize, ConcreteFromHole.proposal(good, boxesReadable = false))
        // Each of the window's three boxes reports itself, and the field tells on every keystroke.
        val src = listOf("app/src/main/java", "../app/src/main/java").map { java.io.File(it) }.first { it.exists() }
        val dialog = java.io.File(src, "com/fenceestimator/app/ui/runs/ConcreteFromHoleDialog.kt").readText()
        for (key in listOf("ch_hole_width", "ch_hole_depth", "ch_post_width")) {
            assertTrue(key, dialog.contains("onReadable = readable(\"$key\")"))
        }
        assertTrue(dialog.contains("boxesReadable = unreadable.values.none { it }"))
        val field = java.io.File(src, "com/fenceestimator/app/ui/components/DraftFields.kt").readText()
        assertTrue(field.contains("onReadable?.invoke(draftNumber(raw) != null)"))
    }

    @Test
    fun `the bag weight changes the count by its yield`() {
        assertEquals(4.0f, bags(ConcreteFromHole.bagsPerPost(10.0, 30.0, fourByFour, 40)), 0f) // 3.84
        assertEquals(2.75f, bags(ConcreteFromHole.bagsPerPost(10.0, 30.0, fourByFour, 60)), 0f) // 2.56
        assertEquals(2.0f, bags(ConcreteFromHole.bagsPerPost(10.0, 30.0, fourByFour, 80)), 0f) // 1.92
    }

    @Test
    fun `the post's own volume is taken off, round as a circle and square as a square`() {
        val empty = ConcreteFromHole.bagsPerPost(8.0, 24.0, Post(PostShape.ROUND, 0.001), 80) as Result.Bags
        val round = ConcreteFromHole.bagsPerPost(8.0, 24.0, Post(PostShape.ROUND, 2.375), 80) as Result.Bags
        val square = ConcreteFromHole.bagsPerPost(8.0, 24.0, Post(PostShape.SQUARE, 2.375), 80) as Result.Bags
        assertEquals(Math.PI * 1.1875 * 1.1875 * 24 / 1728, empty.concreteCuFt - round.concreteCuFt, 1e-6)
        assertEquals(2.375 * 2.375 * 24 / 1728, empty.concreteCuFt - square.concreteCuFt, 1e-6)
    }

    @Test
    fun `always rounded up to a quarter, and an exact quarter stays where it is`() {
        // 0.6 cu ft with an 80 lb bag is exactly one bag.
        val oneBagDepth = 0.6 * 1728 / (Math.PI * 36 - 12.25)
        assertEquals(1.0f, bags(ConcreteFromHole.bagsPerPost(12.0, oneBagDepth, fourByFour, 80)), 0f)
        // A touch more is the next quarter, never down.
        assertEquals(1.25f, bags(ConcreteFromHole.bagsPerPost(12.0, oneBagDepth + 0.5, fourByFour, 80)), 0f)
    }

    @Test
    fun `missing, zero, negative or impossible sizes are refused, not turned into zero bags`() {
        listOf(0.0, -10.0, Double.NaN, Double.POSITIVE_INFINITY).forEach { bad ->
            assertEquals(Result.BadSize, ConcreteFromHole.bagsPerPost(bad, 30.0, fourByFour, 50))
            assertEquals(Result.BadSize, ConcreteFromHole.bagsPerPost(10.0, bad, fourByFour, 50))
            assertEquals(Result.BadSize, ConcreteFromHole.bagsPerPost(10.0, 30.0, Post(PostShape.SQUARE, bad), 50))
        }
    }

    @Test
    fun `sizes so large the answer is no longer a number are refused, never handed to the side`() {
        // 20 digits typed in each box: finite as a size, but the bags overflow
        // a Float to Infinity, which the field itself would refuse and which
        // neither the estimate nor the sync's JSON can carry.
        val huge = 1e20f.toDouble()
        assertEquals(Result.TooBig, ConcreteFromHole.bagsPerPost(huge, huge, fourByFour, 50))
        // Large but real still works: a 4 ft wide, 10 ft deep pier.
        assertTrue(ConcreteFromHole.bagsPerPost(48.0, 120.0, fourByFour, 80) is Result.Bags)
    }

    @Test
    fun `a hole bigger than any post hole is refused, not turned into hundreds of bags`() {
        // Feet typed as inches, or an extra zero: 100" wide proposed ~360 bags a post.
        assertEquals(Result.TooBig, ConcreteFromHole.bagsPerPost(100.0, 30.0, fourByFour, 50))
        assertEquals(Result.TooBig, ConcreteFromHole.bagsPerPost(10.0, 300.0, fourByFour, 50))
        assertEquals(Result.TooBig, ConcreteFromHole.bagsPerPost(1e6, 1e6, fourByFour, 50))
        // The limits themselves are allowed.
        val w = ConcreteFromHole.MAX_HOLE_WIDTH_IN
        val d = ConcreteFromHole.MAX_HOLE_DEPTH_IN
        assertTrue(ConcreteFromHole.bagsPerPost(w, d, fourByFour, 80) is Result.Bags)
        assertEquals(Result.TooBig, ConcreteFromHole.bagsPerPost(w + 0.01, d, fourByFour, 80))
        assertEquals(Result.TooBig, ConcreteFromHole.bagsPerPost(w, d + 0.01, fourByFour, 80))
    }

    @Test
    fun `a hole that takes any concrete is never proposed as zero bags`() {
        // A hole a trillionth of an inch deep rounded to 0, which reads as "no
        // concrete"; the epsilon that keeps exact quarters put pulled it under.
        assertEquals(0.25f, bags(ConcreteFromHole.bagsPerPost(10.0, 0.001, fourByFour, 80)), 0f)
        assertEquals(0.25f, bags(ConcreteFromHole.bagsPerPost(10.0, 1e-12, fourByFour, 80)), 0f)
    }

    @Test
    fun `a post that does not fit the hole is said so`() {
        assertEquals(Result.PostFillsHole, ConcreteFromHole.bagsPerPost(4.0, 30.0, fourByFour, 50))
        // A 4.5 inch square post's corners do not fit a 6 inch hole (diagonal 6.36),
        // although its area (20.25) is less than the hole's (28.3).
        assertEquals(Result.PostFillsHole, ConcreteFromHole.bagsPerPost(6.0, 30.0, Post(PostShape.SQUARE, 4.5), 50))
        assertEquals(Result.PostFillsHole, ConcreteFromHole.bagsPerPost(5.0, 30.0, Post(PostShape.ROUND, 5.0), 50))
    }

    @Test
    fun `an unknown bag size is refused`() {
        assertEquals(Result.UnknownBag, ConcreteFromHole.bagsPerPost(10.0, 30.0, fourByFour, 70))
    }

    @Test
    fun `every fence type starts from a post that fits a usual hole`() {
        FenceType.values().forEach { type ->
            val post = ConcreteFromHole.typicalPost(type)
            val r = ConcreteFromHole.bagsPerPost(10.0, 30.0, post, 50)
            assertTrue("$type: $r", r is Result.Bags && r.perPost > 0f)
        }
    }
}
