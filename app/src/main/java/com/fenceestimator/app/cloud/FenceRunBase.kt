package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.FenceRun
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject

/*
 * Which columns of a fence side this phone changed since it and the cloud last
 * both held the same copy (FenceRun.cloudBase), as CatalogBase.kt does for the
 * catalog.
 *
 * The phone used to send the whole side whenever its clock said its copy was
 * the newer one, and to take the whole cloud side whenever the cloud's clock
 * said so. So the office ticking "old fence to tear down" and a phone changing
 * the height of the same side could not both survive: whichever was later by
 * the clock put the other's column back, and the price with it. Now only the
 * columns changed here go up, as a PATCH, and the fetch leaves exactly those
 * alone. The same column changed on both sides: the phone's goes up last and
 * stands, as for the catalog.
 *
 * Two groups move as one, because their columns only make sense together:
 *  - the drawing (points, gates, closed loop, the joints at its ends): gates
 *    sit at distances along the points, so one person's gates on another
 *    person's line would put a gate in the wrong place;
 *  - a new fence type brings its own spec (heights, spacing, styles), so an
 *    office height for the old type is not kept beside a type changed here.
 *
 * A side with no mark (from before the column, or never sent) is handled
 * exactly as before, by the clock, until a fetch finds the two copies equal
 * and writes the mark.
 */

/** Not content: who it belongs to, which row and job it is, and the server's clock. */
private val NOT_CONTENT = setOf("company_id", "sync_id", "job_sync_id", "updated_at")

/** Said out loud when empty, so clearing typed feet counts as a change and travels. */
private val RUN_NULLABLE = listOf("manual_linear_feet")

internal val RUN_DRAWING = setOf("points_encoded", "gates_encoded", "closed_loop", "start_joint", "end_joint")

internal val RUN_SPEC = setOf(
    "fence_type", "panel_width_ft", "panel_height_ft", "post_spacing_ft", "concrete_bags_per_post",
    "aluminum_style", "wood_style", "wood_rail_count", "picket_width_in", "picket_gap_in",
    "fabric_height_ft", "include_top_rail", "include_tension_wire", "include_barbed_wire_arms",
    "include_privacy_slats", "split_rail_count"
)

/** The columns of a side as they are sent. */
internal fun runSnapshot(row: CloudFenceRun): JsonObject {
    val encoded = SyncJson.encodeToJsonElement(CloudFenceRun.serializer(), row).jsonObject
    return JsonObject(RUN_NULLABLE.associateWith { JsonNull } + encoded.filterKeys { it !in NOT_CONTENT })
}

/** Null for no mark, an empty one, or one that does not parse: all mean "cannot tell". */
private fun runBaseOf(stored: String?): JsonObject? = decodeSnapshot(stored)?.takeIf { it.isNotEmpty() }

/**
 * The columns of [run] changed here and not yet taken by the cloud, with the
 * rest of their group. Null when this phone cannot tell, and then the clock
 * decides as it always did. Only columns the mark knew: one added by a later
 * version is not an edit.
 */
internal fun runChangedHere(run: FenceRun): Set<String>? {
    val base = runBaseOf(run.cloudBase) ?: return null
    val now = runSnapshot(run)
    val changed = now.keys.filterTo(HashSet()) { it in base && now[it] != base[it] }
    if (changed.any { it in RUN_DRAWING }) changed += RUN_DRAWING.filter { it in base }
    if ("fence_type" in changed) changed += RUN_SPEC.filter { it in base }
    return changed
}

/** What to send for a side the cloud holds: the columns changed here, or null for none. */
internal fun runPatch(run: FenceRun): JsonObject? {
    val changed = runChangedHere(run)
    if (changed.isNullOrEmpty()) return null
    return JsonObject(runSnapshot(run).filterKeys { it in changed })
}

/**
 * The mark once the cloud took [sent]. Changed again meanwhile, the newer value
 * still differs from it and goes up next. No mark stays no mark.
 */
internal fun runBaseAfterSending(stored: String?, sent: JsonObject): String? =
    runBaseOf(stored)?.let { encodeSnapshot(JsonObject(it + sent)) } ?: stored

/** The mark for a side the cloud has just taken whole: what was sent is what it holds. */
internal fun runBaseAfterUpsert(run: FenceRun, sent: CloudFenceRun): FenceRun? {
    val snapshot = runSnapshot(sent)
    // Changed again while it was on its way: keep what this phone knew, the
    // clock still sends the newer copy next.
    if (runSnapshot(run) != snapshot) return null
    val base = encodeSnapshot(snapshot)
    return if (run.cloudBase == base) null else run.copy(cloudBase = base)
}

/** This side with the [columns] named taken from [from]. */
internal fun FenceRun.takeColumns(from: FenceRun, columns: Set<String>): FenceRun {
    fun <T> pick(column: String, of: (FenceRun) -> T): T = of(if (column in columns) from else this)
    return copy(
        label = pick("label") { it.label },
        fenceType = pick("fence_type") { it.fenceType },
        colorOrFinish = pick("color_or_finish") { it.colorOrFinish },
        pointsEncoded = pick("points_encoded") { it.pointsEncoded },
        gatesEncoded = pick("gates_encoded") { it.gatesEncoded },
        closedLoop = pick("closed_loop") { it.closedLoop },
        isTeardown = pick("is_teardown") { it.isTeardown },
        panelWidthFt = pick("panel_width_ft") { it.panelWidthFt },
        panelHeightFt = pick("panel_height_ft") { it.panelHeightFt },
        postSpacingFt = pick("post_spacing_ft") { it.postSpacingFt },
        concreteBagsPerPost = pick("concrete_bags_per_post") { it.concreteBagsPerPost },
        manualLinearFeet = pick("manual_linear_feet") { it.manualLinearFeet },
        manualCornerCount = pick("manual_corner_count") { it.manualCornerCount },
        suppressedRolesCsv = pick("suppressed_roles") { it.suppressedRolesCsv },
        sortOrder = pick("sort_order") { it.sortOrder },
        aluminumStyle = pick("aluminum_style") { it.aluminumStyle },
        woodStyle = pick("wood_style") { it.woodStyle },
        woodRailCount = pick("wood_rail_count") { it.woodRailCount },
        picketWidthIn = pick("picket_width_in") { it.picketWidthIn },
        picketGapIn = pick("picket_gap_in") { it.picketGapIn },
        fabricHeightFt = pick("fabric_height_ft") { it.fabricHeightFt },
        includeTopRail = pick("include_top_rail") { it.includeTopRail },
        includeTensionWire = pick("include_tension_wire") { it.includeTensionWire },
        includeBarbedWireArms = pick("include_barbed_wire_arms") { it.includeBarbedWireArms },
        includePrivacySlats = pick("include_privacy_slats") { it.includePrivacySlats },
        splitRailCount = pick("split_rail_count") { it.splitRailCount },
        startJoint = pick("start_joint") { it.startJoint },
        endJoint = pick("end_joint") { it.endJoint }
    )
}

/**
 * The side to keep when the cloud's copy arrives and this phone holds a mark.
 * [theirs] is [mine] with every cloud value written over it; what was changed
 * here and not sent yet stays, whatever the clocks say. The clock moves to the
 * cloud's only when nothing is left to send, so the old rule, should the mark
 * ever be lost, still sees an edit here as newer. Null when nothing changes.
 *
 * The mark is the cloud's side AS THIS PHONE CAN HOLD IT: a fence type only a
 * newer version knows is vinyl here, and measured against the raw row it would
 * read as a change made here and be sent over the office's.
 */
internal fun runKeepingEdits(mine: FenceRun, theirs: FenceRun, cloudClock: Long): FenceRun? {
    val kept = runChangedHere(mine).orEmpty()
    val next = theirs.takeColumns(mine, kept).copy(
        updatedAt = if (kept.isEmpty()) cloudClock else mine.updatedAt,
        cloudBase = encodeSnapshot(runSnapshot(theirs))
    )
    return next.takeIf { it != mine }
}
