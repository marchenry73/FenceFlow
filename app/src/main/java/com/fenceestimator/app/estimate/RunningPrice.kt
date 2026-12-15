package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.ChangeOrder
import com.fenceestimator.app.data.EstimateLineItem
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.geometry.FenceCodec

/**
 * The price of the job as it is drawn right now, for the drawing screen.
 *
 * A readout. The figure is [EstimateEngine.computeTotals]'s own, from the same
 * rows the Estimate screen reads, so the two cannot differ; nothing is stored.
 */
data class RunningPrice(
    val amount: Double,
    /** A side that will be built has no materials on it, so [amount] is probably too low. */
    val materialsMissing: Boolean,
    /** What the customer accepted, when that still stands and is another figure. */
    val agreed: Double?
) {
    companion object {
        /**
         * Null when there is no honest price to show: nothing drawn or typed,
         * a side on a photo without a scale (its feet count as zero, so any
         * total would leave it out), or a cancelled job.
         */
        fun of(
            job: Job,
            runs: List<FenceRun>,
            lineItems: List<EstimateLineItem>,
            changeOrders: List<ChangeOrder>
        ): RunningPrice? {
            if (job.cancelledAt != null) return null
            val worked = runs.filter { it.usesManualFeet || hasDrawnWork(it) }
            if (worked.isEmpty() || EstimateEngine.hasUnmeasurablePhotoWork(job, runs)) return null

            val amount = EstimateEngine.computeTotals(
                job, lineItems, EstimateEngine.linearFeet(job, runs), changeOrders, runs
            ).grandTotal
            if (!amount.isFinite() || amount <= 0.005) return null

            // A line that belongs to no side (a typed lump sum) may cover any
            // of them, the same benefit of the doubt hasFenceWithNoMaterials gives.
            val priced = lineItems.filter { it.lineTotal > 0.005 }
            val missing = priced.none { it.fenceRunId == null } &&
                worked.any { run -> !run.isTeardown && priced.none { it.fenceRunId == run.id } }

            val agreed = JobMoney.anchoredTotal(job, changeOrders)
                ?.takeIf { kotlin.math.abs(it - amount) >= 0.01 }
            return RunningPrice(amount, missing, agreed)
        }

        // EstimateEngine.runHasDrawnWork's rule, written out: opening that one up
        // would change the engine's file, whose version phones compare (a251).
        private fun hasDrawnWork(run: FenceRun): Boolean =
            FenceCodec.decodePoints(run.pointsEncoded).size >= 2 ||
                FenceCodec.decodeGates(run.gatesEncoded).isNotEmpty()
    }
}
