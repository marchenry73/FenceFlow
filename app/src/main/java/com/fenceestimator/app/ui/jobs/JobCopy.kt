package com.fenceestimator.app.ui.jobs

import com.fenceestimator.app.data.EstimateLineItem
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.NO_MONEY_HERE
import com.fenceestimator.app.estimate.DrawingScale
import com.fenceestimator.app.geometry.FenceCodec
import kotlin.math.abs

/**
 * Copying a job on the phone: a new draft with the same fence, for a
 * neighbour who wants what they saw next door, or the same customer again.
 * The office's "Copy this job" (website/js/lib/job-copy.mjs) by the same rules.
 *
 * What comes along is what decides the price of the work: the sides with
 * their gates, the rates, and the lines somebody typed or changed by hand.
 * What does not is whatever belongs to that one sale or that one yard: the
 * customer (unless asked for), the discount, the deposit, dates, crew, 811
 * ticket, permit, notes, photos, payments, signatures, and the marks on the
 * drawing (a gas line next door is not a gas line here).
 *
 * Pure: rows in, rows out. The view model reads and writes.
 */
internal object JobCopy {

    /** A hand-typed line, and the copied side it belongs to (an index into [Plan.runs]), or null for the whole job. */
    data class Line(val item: EstimateLineItem, val runIndex: Int?)

    /**
     * @property unmeasured sides drawn only on a photo nobody calibrated, left
     *   out: copied, they would be priced as nothing, or as a guess.
     */
    data class Plan(val job: Job, val runs: List<FenceRun>, val lines: List<Line>, val unmeasured: Int)

    /** What the question before the copy has to say: sides that stay behind, and an old fence that comes along. */
    data class Preview(val unmeasured: Int, val oldFence: Boolean)

    fun preview(source: Job, runs: List<FenceRun>): Preview {
        val scale = DrawingScale.of(source)
        return Preview(
            unmeasured = if (scale == null) runs.count { !it.usesManualFeet } else 0,
            oldFence = source.teardownEnabled
        )
    }

    /**
     * The rows to write for the copy.
     *
     * @param fresh a new job at the company's prices ([newPricedJob]): what
     *   the copy starts from where the source has nothing to give.
     * @param sameCustomer bring the name, phone, email and address.
     * @param withMoney this phone may see the source's money. When it may not,
     *   the source's rates are defaults the phone was never sent and its lines
     *   carry no prices, so neither comes along: the copy is priced like any
     *   new job made on this phone.
     */
    fun plan(
        source: Job,
        runs: List<FenceRun>,
        lines: List<EstimateLineItem>,
        fresh: Job,
        sameCustomer: Boolean,
        withMoney: Boolean,
        now: Long,
        newId: () -> String,
    ): Plan {
        val money = withMoney && source.moneyBase != NO_MONEY_HERE
        val photo = DrawingScale.isPhotoJob(source)
        // The copy is always drawn on the grid: the photo is of the other yard.
        // A grid job keeps its grid; a photo job's sides go onto the default one.
        val extentFt = if (photo) Job().gridExtentFt else source.gridExtentFt
        val target = DrawingScale.unitsPerFoot(extentFt).toDouble()
        val scale = DrawingScale.of(source)?.toDouble()

        var job = fresh.copy(
            createdAt = now,
            updatedAt = now,
            gridFeetPerSquare = source.gridFeetPerSquare,
            gridExtentFt = extentFt,
            teardownEnabled = source.teardownEnabled,
            teardownFeet = source.teardownFeet,
            jobType = source.jobType,
            estimatedDurationHours = source.estimatedDurationHours,
            durationManuallySet = source.durationManuallySet,
            preferredManufacturerId = source.preferredManufacturerId ?: fresh.preferredManufacturerId,
            buildTemplateSyncId = source.buildTemplateSyncId,
        )
        if (money) job = job.copy(
            taxRatePercent = source.taxRatePercent,
            markupPercent = source.markupPercent,
            laborRatePerFt = source.laborRatePerFt,
            laborFlatFee = source.laborFlatFee,
            pricingTierName = source.pricingTierName,
            minimumJobCharge = source.minimumJobCharge,
            minimumLaborCharge = source.minimumLaborCharge,
            wastePercent = source.wastePercent,
            gateRatePerFt = source.gateRatePerFt,
            trashHaulFee = source.trashHaulFee,
            teardownFlatFee = source.teardownFlatFee,
            teardownRatePerFt = source.teardownRatePerFt,
        )
        if (sameCustomer) job = job.copy(
            customerName = source.customerName,
            phone = source.phone,
            email = source.email,
            address = source.address,
            siteLat = source.siteLat,
            siteLon = source.siteLon,
            // Null stays null: that is a server that does not keep them (Job.siteAccess).
            secondPhone = fresh.secondPhone?.let { source.secondPhone.orEmpty() },
            siteAccess = fresh.siteAccess?.let { source.siteAccess.orEmpty() },
        )

        // Two sides joined at a corner share one post because they carry the
        // same joint id, so equal ids must stay equal after the change.
        val joints = HashMap<String, String>()
        fun joint(id: String): String = if (id.isBlank()) "" else joints.getOrPut(id, newId)

        val factor = scale?.let { target / it }
        val runIndex = HashMap<Long, Int>()
        val newRuns = ArrayList<FenceRun>()
        var unmeasured = 0
        for (run in runs.sortedBy { it.sortOrder }) {
            if (factor == null && !run.usesManualFeet) { unmeasured++; continue }
            runIndex[run.id] = newRuns.size
            newRuns += run.copy(
                id = 0,
                syncId = newId(),
                jobId = 0,
                // Typed feet count; a drawing with no size does not. Its gates
                // keep their widths and go where those of every side without a
                // drawing are.
                pointsEncoded = if (factor == null) "" else rescalePoints(run.pointsEncoded, factor),
                gatesEncoded = rescaleGates(run.gatesEncoded, factor ?: 0.0),
                startJoint = joint(run.startJoint),
                endJoint = joint(run.endJoint),
                updatedAt = now,
            )
        }

        // The worked-out lines are made again from today's catalog. Only what a
        // person wrote is brought, and not for a side that stayed behind.
        val newLines = if (!money) emptyList() else lines
            .filter { !it.isAutoGenerated && (it.fenceRunId == null || it.fenceRunId in runIndex) }
            .sortedBy { it.sortOrder }
            .map { line ->
                Line(
                    line.copy(id = 0, syncId = newId(), jobId = 0, fenceRunId = null, pendingPush = true),
                    line.fenceRunId?.let { runIndex[it] }
                )
            }
        return Plan(job, newRuns, newLines, unmeasured)
    }

    private fun same(factor: Double) = abs(factor - 1.0) < 1e-9

    /** Worked in double and rounded to a float once, as DrawingFit does. */
    private fun scaled(v: Float, factor: Double): Float = (v.toDouble() * factor).toFloat()

    private fun rescalePoints(raw: String, factor: Double): String =
        if (same(factor)) raw
        else FenceCodec.encodePoints(FenceCodec.decodePoints(raw).map { it.copy(x = scaled(it.x, factor), y = scaled(it.y, factor)) })

    private fun rescaleGates(raw: String, factor: Double): String =
        if (same(factor)) raw
        else FenceCodec.encodeGates(FenceCodec.decodeGates(raw).map { it.copy(x = scaled(it.x, factor), y = scaled(it.y, factor)) })
}
