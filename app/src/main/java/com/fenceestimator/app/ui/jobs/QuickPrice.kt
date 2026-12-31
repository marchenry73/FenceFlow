package com.fenceestimator.app.ui.jobs

import com.fenceestimator.app.data.BuildTemplate
import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.data.EstimateLineItem
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.MaterialItem
import com.fenceestimator.app.estimate.DrawingScale
import com.fenceestimator.app.estimate.EstimateEngine
import com.fenceestimator.app.geometry.FenceCodec
import com.fenceestimator.app.geometry.FencePoint
import com.fenceestimator.app.geometry.GateMarker
import com.fenceestimator.app.ui.runs.FenceRunListViewModel
import com.fenceestimator.app.ui.survey.SurveyViewModel
import kotlin.math.floor

/**
 * Quick price: feet, fence type, height and gates in, a price out, from Home
 * (long-press the + button).
 *
 * NOT A SECOND PRICING FORMULA. The answer is one straight side DRAWN on the
 * grid -- a real line, at the grid's own scale -- priced by the same three
 * EstimateEngine calls the drawing screen's re-pricer makes
 * ([com.fenceestimator.app.estimate.TakeoffRefresher.refreshRun]):
 * suggestQuantities, buildLineItems, computeTotals. Saving keeps exactly that
 * side and those lines, so the job opens at the figure the sheet showed, and
 * the office (which prices a grid side off the stored calibration) reaches it
 * too.
 *
 * Drawn rather than typed footage, on purpose: a gate needs a place on a line
 * (a typed-footage side has no line, and gates are only ever placed on the
 * drawing), and "Draw it properly" then opens a drawing that already holds
 * the side, ready to be bent into the yard's real shape.
 *
 * Pure: no database, no Android, so QuickPriceTest holds it.
 */
object QuickPrice {

    const val MAX_FEET = 5000f
    const val MAX_GATES = 10
    const val MIN_HEIGHT_FT = 2f
    const val MAX_HEIGHT_FT = 12f
    const val MIN_GATE_WIDTH_FT = 2f
    const val MAX_GATE_WIDTH_FT = 20f
    const val DEFAULT_GATE_WIDTH_FT = 4f

    /** What was typed. Feet and widths already read as numbers ([number]). */
    data class Input(
        val feet: Float?,
        val fenceType: FenceType,
        /** Ignored for split rail, which has no height on its spec. */
        val heightFt: Float?,
        val gates: Int,
        val gateWidthFt: Float?,
    )

    enum class Problem { FEET, HEIGHT, GATE_WIDTH, GATES_TOO_WIDE }

    /** What the sheet prices against, read once when it opens. */
    data class Basis(
        /** A new job at the company's prices: [newPricedJob], the + button's own. */
        val job: Job,
        val catalog: List<MaterialItem>,
        val templates: List<BuildTemplate>,
        val defaults: BusinessProfile,
    )

    /** A priced side, ready to save as it stands. */
    data class Draft(
        val job: Job,
        val run: FenceRun,
        val lines: List<EstimateLineItem>,
        val total: Double,
        /**
         * Nothing in the catalog priced this side (no priced row, or none for
         * this fence type): [total] is labour and charges only, so the sheet
         * says so instead of showing it as the price of a fence.
         */
        val noMaterials: Boolean,
        /**
         * Some of the fence is priced and some is not: a part the side needs
         * has no catalog row for this fence type, or its row is still at $0
         * (BuiltItems.unmatchedRoles, zeroPricedNames -- what Suggest reports
         * as "priced at $0"). [total] leaves those parts out, so the sheet
         * says so before the figure becomes a quote.
         */
        val partsLeftOut: Boolean = false,
    )

    /**
     * A typed measure, read as every other footage box reads one
     * ([SurveyViewModel.readPositiveMeasure]: "8,5" is eight and a half,
     * "1,250" is a thousand two hundred and fifty). Null when it is not a
     * positive number.
     */
    fun number(text: String): Float? = SurveyViewModel.readPositiveMeasure(text).value

    fun problems(input: Input): Set<Problem> {
        val out = mutableSetOf<Problem>()
        val feet = input.feet
        if (feet == null || feet < 1f || feet > MAX_FEET) out += Problem.FEET
        if (input.fenceType != FenceType.SPLIT_RAIL) {
            val h = input.heightFt
            if (h == null || h < MIN_HEIGHT_FT || h > MAX_HEIGHT_FT) out += Problem.HEIGHT
        }
        if (input.gates > 0) {
            val w = input.gateWidthFt
            if (w == null || w < MIN_GATE_WIDTH_FT || w > MAX_GATE_WIDTH_FT) out += Problem.GATE_WIDTH
            else if (feet != null && Problem.FEET !in out && input.gates * w >= feet) out += Problem.GATES_TOO_WIDE
        }
        return out
    }

    /**
     * The company's own default build template for [type] -- "the fence we
     * usually build" -- when it has one; the shipped ones are examples, not a
     * choice the company made, so they are not taken unasked.
     */
    fun templateFor(type: FenceType, templates: List<BuildTemplate>): BuildTemplate? =
        templates.firstOrNull { it.fenceType == type && it.companyId != null && it.isDefault }

    /** The height the sheet starts at for [type]: the spec a new side of it would get. */
    fun startingHeight(type: FenceType, basis: Basis): Float =
        blankSide(0L, type, basis).shownHeightFt

    /**
     * The smallest standard grid ([SurveyViewModel.GRID_SIZES_FT]) with a
     * quarter to spare around the side, so the drawing opens with the whole
     * line in view and room to bend it.
     */
    fun gridExtentFor(feet: Float): Float =
        SurveyViewModel.GRID_SIZES_FT.firstOrNull { it >= feet * 1.25f } ?: SurveyViewModel.GRID_SIZES_FT.last()

    /** Null while [problems] has anything to say. */
    fun draft(input: Input, basis: Basis): Draft? {
        if (problems(input).isNotEmpty()) return null
        val feet = input.feet ?: return null

        val extent = gridExtentFor(feet)
        val unitsPerFoot = DrawingScale.unitsPerFoot(extent)
        // The grid's own scale stored on the job, as Suggest does
        // (DrawingScale.calibrationToSeed): the pricing reads the stored
        // calibration, or a flat 20 units a foot that is only right for the
        // 400 ft grid.
        val job = basis.job.copy(gridExtentFt = extent, calibrationPixelsPerFoot = unitsPerFoot)

        // Across the middle of the grid, left to right.
        val length = feet * unitsPerFoot
        val mid = DrawingScale.GRID_CANVAS_SIZE / 2f
        val startX = mid - length / 2f
        val endX = mid + length / 2f
        // Gates spread so the pieces of fence before, between and after them
        // are about equal: never two gates over each other, never one past an end,
        // as long as they fit at all (problems() refuses the rest). A gate is
        // stored by its centre, where a tap on the drawing would put it.
        //
        // Nobody has said where the gates go, so each piece before a gate is
        // brought down to a whole number of sections when it holds one: a spot
        // made up here must not cost a post (EstimateEngine.postSpansFor), and
        // the price stays that of the same feet typed in.
        val side = withHeight(blankSide(0L, input.fenceType, basis), input.heightFt)
        val gateWidth = input.gateWidthFt ?: DEFAULT_GATE_WIDTH_FT
        val equal = (feet - input.gates * gateWidth) / (input.gates + 1)
        val spacing = side.postSpacingFt
        val piece = if (spacing > 0f && equal >= spacing) floor(equal / spacing) * spacing else equal
        val gates = (1..input.gates).map { i ->
            GateMarker(
                x = startX + (i * piece + (i - 0.5f) * gateWidth) * unitsPerFoot,
                y = mid,
                widthFt = gateWidth
            )
        }

        val run = side.copy(
            label = "",
            pointsEncoded = FenceCodec.encodePoints(listOf(FencePoint(startX, mid), FencePoint(endX, mid))),
            gatesEncoded = FenceCodec.encodeGates(gates),
        )

        val built = linesFor(job, run, basis.catalog)
        val lines = built?.items.orEmpty()
        val total = EstimateEngine.computeTotals(
            job, lines, EstimateEngine.linearFeet(job, listOf(run)), emptyList(), listOf(run)
        ).grandTotal
        val noMaterials = lines.none { it.lineTotal > 0.005 }
        return Draft(
            job, run, lines, total,
            noMaterials = noMaterials,
            partsLeftOut = !noMaterials && built != null &&
                (built.unmatchedRoles.isNotEmpty() || built.zeroPricedNames.isNotEmpty())
        )
    }

    /**
     * The job as it is saved: stamped at the moment of saving, not when the
     * sheet was opened (a sheet left open over a phone call made a job twenty
     * minutes old, sorted under the ones made since).
     */
    fun stamped(draft: Draft, now: Long): Draft =
        draft.copy(job = draft.job.copy(createdAt = now, updatedAt = now))

    /**
     * ONE SHEET SAVES ONE JOB. A sheet's draft carries fixed identities (the
     * job's, the side's, and the lines' made from the side's), so the same
     * draft saved twice is two jobs on the phone sharing one cloud identity,
     * each overwriting the other. The view model's own guard reopens the
     * moment the save ends, a frame before the sheet has left the screen;
     * this one stays shut until the save is known to have failed.
     */
    class SaveOnce {
        var taken: Boolean = false
            private set

        /** True for the first caller only, until [release]. */
        fun claim(): Boolean = if (taken) false else { taken = true; true }

        /** The save failed: nothing was written, so the sheet may try again. */
        fun release() { taken = false }
    }

    /**
     * TakeoffRefresher.refreshRun's pricing, for a side not saved yet: the
     * same refusals (no active row, no priced row) and the same calls.
     */
    private fun linesFor(job: Job, run: FenceRun, catalog: List<MaterialItem>): EstimateEngine.BuiltItems? {
        val active = catalog.filter { it.isActive }
        if (active.isEmpty() || active.none { it.unitPrice > 0.0 }) return null
        val pixelsPerFoot = job.calibrationPixelsPerFoot ?: DrawingScale.PIXELS_PER_FOOT_GRID
        val joins = EstimateEngine.joinAdjustments(listOf(run), pixelsPerFoot)
        val suggestions = EstimateEngine.suggestQuantities(
            run = run,
            pixelsPerFoot = pixelsPerFoot,
            wastePercent = job.wastePercent,
            joinAdjustment = joins.forRun(run.syncId)
        )
        return EstimateEngine.buildLineItems(
            jobId = job.id,
            fenceRunId = run.id,
            run = run,
            suggestions = suggestions,
            catalog = active,
            preferredManufacturerId = job.preferredManufacturerId
        )
    }

    /**
     * A new side of [type], as Add Fence Run makes one: the company's default
     * template for the type, else the business defaults with the type's own
     * post spacing ([FenceRunListViewModel.addRun]).
     */
    private fun blankSide(jobId: Long, type: FenceType, basis: Basis): FenceRun {
        val template = templateFor(type, basis.templates)
        if (template != null) return FenceRun.fromTemplate(template, jobId = jobId, label = "")
        val d = basis.defaults
        return FenceRun(
            jobId = jobId,
            fenceType = type,
            panelWidthFt = d.defaultPanelWidthFt,
            panelHeightFt = d.defaultPanelHeightFt,
            postSpacingFt = FenceRunListViewModel.defaultSpacingFor(type, d.defaultPanelWidthFt, d.defaultPostSpacingFt),
            concreteBagsPerPost = d.defaultConcreteBagsPerPost
        )
    }

    /** Chain link keeps its height in the fabric; split rail has none. */
    private fun withHeight(run: FenceRun, heightFt: Float?): FenceRun = when {
        heightFt == null || run.fenceType == FenceType.SPLIT_RAIL -> run
        run.fenceType == FenceType.CHAIN_LINK -> run.copy(fabricHeightFt = heightFt)
        else -> run.copy(panelHeightFt = heightFt)
    }
}
