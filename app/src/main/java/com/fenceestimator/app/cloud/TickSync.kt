package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.JobStep
import com.fenceestimator.app.data.JobStepKind
import com.fenceestimator.app.data.PunchListItem
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/*
 * The punch list and the checklists. The one thing a phone changes on a row
 * that exists is its tick, so the tick is all it ever writes over the cloud's
 * copy, and only while it is owed (tickOwed on the row).
 *
 * Every row used to go up whole on the first pass after the app started, from
 * the phone's old copy: an item ticked off in the office, or on another phone,
 * while the app was closed was unticked again.
 */

internal val PUNCH_TICK = listOf("resolved")
internal val STEP_TICK = listOf("checked", "completed_at")

/** Sync ids per request: they travel in the address, which has a limit. */
private const val TICK_CHUNK = 100

/** One request of the push: the same tick for every one of [syncIds]. */
internal data class TickPatch(val values: JsonObject, val syncIds: List<String>)

/** The ticks among [rows] that are [owed], as few requests as they need. */
internal fun tickPatches(rows: List<JsonObject>, columns: List<String>, owed: Set<String>): List<TickPatch> =
    rows.mapNotNull { row ->
        val id = (row["sync_id"] as? JsonPrimitive)?.contentOrNull
        if (id.isNullOrBlank() || id !in owed) null
        // A missing date is said out loud: an untick has to clear it.
        else JsonObject(columns.associateWith { row[it] ?: JsonNull }) to id
    }.groupBy({ it.first }, { it.second })
        .flatMap { (values, ids) -> ids.chunked(TICK_CHUNK).map { TickPatch(values, it) } }

/**
 * A punch item with the cloud's copy taken in. An owed tick stays. On a row
 * from before the mark existed (null) the two are compared once: where they
 * differ the phone's goes up one last time, as it always did.
 */
internal fun punchFromCloud(mine: PunchListItem, cloud: CloudPunchItem): PunchListItem {
    val owed = when (mine.tickOwed) {
        true -> true
        null -> mine.resolved != cloud.resolved
        false -> false
    }
    return mine.copy(
        description = cloud.description,
        resolved = if (owed) mine.resolved else cloud.resolved,
        tickOwed = owed
    )
}

/** A checklist step with the cloud's copy taken in. See [punchFromCloud]. */
internal fun stepFromCloud(mine: JobStep, cloud: CloudJobStep): JobStep {
    val cloudCompleted = CloudTime.parseMillis(cloud.completedAt)
    val owed = when (mine.tickOwed) {
        true -> true
        // Whichever was ticked last, and a tick the cloud does not know of is one
        // it was never given. That cannot see an untick, which is what the mark is for.
        null -> mine.completedAt != null && (cloudCompleted == null || cloudCompleted < mine.completedAt)
        false -> false
    }
    return mine.copy(
        kind = runCatching { JobStepKind.valueOf(cloud.kind) }.getOrDefault(JobStepKind.INSTALL),
        description = cloud.description,
        checked = if (owed) mine.checked else cloud.checked,
        completedAt = if (owed) mine.completedAt else cloudCompleted,
        verifiedWithCustomer = if (owed) mine.verifiedWithCustomer else cloud.verifiedWithCustomer,
        sortOrder = cloud.sortOrder,
        // A cloud row without a key (from an older phone) must not blank one this phone has.
        stepKey = cloud.stepKey ?: mine.stepKey,
        tickOwed = owed
    )
}
