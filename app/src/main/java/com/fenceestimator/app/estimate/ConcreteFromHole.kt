package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.FenceType
import kotlin.math.PI
import kotlin.math.ceil

/**
 * Bags of concrete per post, worked out from the hole (owner's ideas list,
 * phone drawing 5).
 *
 * The run's "Concrete bags/post" was a number somebody had to know. This turns
 * the hole they actually dig into that number: the hole's volume, less the part
 * of it the post fills, divided by what one bag makes. It only ever proposes a
 * value for that one field; the estimate reads the field exactly as before.
 *
 * The hole is a cylinder filled to its full depth (no gravel base taken off:
 * a crew that puts gravel in gets a little over, which is the safe side). The
 * answer is rounded UP to a quarter bag, so a hole is never short of concrete
 * on paper; the job's total is rounded up to whole bags later
 * ([EstimateEngine] wholeBags), as it always was.
 */
object ConcreteFromHole {

    /** Cubic feet one bag of pre-mixed concrete makes, by its weight in pounds. */
    val BAG_YIELD_CU_FT: Map<Int, Double> = linkedMapOf(
        40 to 0.30,
        50 to 0.375,
        60 to 0.45,
        80 to 0.60
    )

    enum class PostShape { ROUND, SQUARE }

    data class Post(val shape: PostShape, val widthIn: Double)

    /**
     * The post a fence type is usually built on, to start the form from. Every
     * value can be changed in the form; these only save typing.
     */
    fun typicalPost(type: FenceType): Post = when (type) {
        FenceType.CHAIN_LINK -> Post(PostShape.ROUND, 2.375)
        FenceType.SPLIT_RAIL -> Post(PostShape.ROUND, 5.0)
        FenceType.VINYL -> Post(PostShape.SQUARE, 5.0)
        FenceType.ALUMINUM, FenceType.ORNAMENTAL_IRON -> Post(PostShape.SQUARE, 2.0)
        FenceType.WOOD, FenceType.COMPOSITE, FenceType.UNIVERSAL -> Post(PostShape.SQUARE, 3.5)
    }

    sealed interface Result {
        data class Bags(val perPost: Float, val concreteCuFt: Double) : Result
        /** A size is missing, zero, negative or not a number. */
        object BadSize : Result
        /** The post is as wide as the hole or wider: no room for concrete. */
        object PostFillsHole : Result
        object UnknownBag : Result
        /**
         * Wider than [MAX_HOLE_WIDTH_IN] or deeper than [MAX_HOLE_DEPTH_IN]: not
         * a post hole, almost always a slip (feet typed as inches, an extra 0).
         * Refused rather than proposing hundreds of bags for every post.
         */
        object TooBig : Result
    }

    /** A 4 ft pier. Wider than this is a footing, not a post hole. */
    const val MAX_HOLE_WIDTH_IN = 48.0

    /** 12 ft, deeper than any frost line in the US. */
    const val MAX_HOLE_DEPTH_IN = 144.0

    /**
     * What the window proposes. A box holding text that is not a number (red)
     * keeps its last good value underneath; proposing from that would hand
     * "Use" a figure the screen no longer shows, so it is a bad size instead.
     */
    fun proposal(result: Result, boxesReadable: Boolean): Result =
        if (boxesReadable) result else Result.BadSize

    fun bagsPerPost(
        holeWidthIn: Double,
        holeDepthIn: Double,
        post: Post,
        bagLbs: Int
    ): Result {
        val yieldCuFt = BAG_YIELD_CU_FT[bagLbs] ?: return Result.UnknownBag
        if (!holeWidthIn.isUsable() || !holeDepthIn.isUsable() || !post.widthIn.isUsable()) {
            return Result.BadSize
        }
        if (holeWidthIn > MAX_HOLE_WIDTH_IN || holeDepthIn > MAX_HOLE_DEPTH_IN) return Result.TooBig
        val holeArea = PI * (holeWidthIn / 2) * (holeWidthIn / 2)
        val postArea = when (post.shape) {
            PostShape.ROUND -> PI * (post.widthIn / 2) * (post.widthIn / 2)
            PostShape.SQUARE -> post.widthIn * post.widthIn
        }
        // A square post fits a round hole only if its diagonal does; the area
        // test alone would let a 4.5" square post "fit" a 5" hole.
        val postReach = when (post.shape) {
            PostShape.ROUND -> post.widthIn
            PostShape.SQUARE -> post.widthIn * kotlin.math.sqrt(2.0)
        }
        if (postReach >= holeWidthIn) return Result.PostFillsHole
        val cuFt = (holeArea - postArea) * holeDepthIn / CU_IN_PER_CU_FT
        val bags = cuFt / yieldCuFt
        // Up to the next quarter. The small epsilon keeps a value that is a
        // quarter already (a float a hair over it) from jumping a whole step.
        // At least one quarter: a hole that takes any concrete at all is never
        // proposed as 0 bags, which would read as "no concrete on this side".
        val quarters = maxOf(ceil(bags * 4 - 1e-9), 1.0)
        val perPost = (quarters / 4).toFloat()
        // Twenty-digit sizes overflow the Float the side keeps. The field
        // refuses a value that is not finite; "Use" must not get one past it.
        if (!perPost.isFinite() || !cuFt.isFinite()) return Result.BadSize
        return Result.Bags(perPost, cuFt)
    }

    private fun Double.isUsable() = isFinite() && this > 0.0

    private const val CU_IN_PER_CU_FT = 1728.0
}
