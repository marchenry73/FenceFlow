package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.MADE_HERE
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject

/*
 * Which columns of a crew record this phone changed since it last had the
 * cloud's copy (Employee.cloudBase).
 *
 * The phone used to send its whole crew list on the first pass after the app
 * started, before it fetched the new one: a pay rate changed in the office, or
 * somebody let go there, while the app was closed was put back. And a change on
 * the phone that could not be sent was undone by the next fetch. Now only the
 * changed columns go up, and the fetch leaves exactly those alone.
 */

/** Leaving the crew and the day of it are one decision. */
private val LEAVING = setOf("is_active", "deactivated_at")

/** The columns a person can change, as they are sent. A missing date is said out loud, so clearing it counts. */
internal fun crewSnapshot(employee: Employee): JsonObject {
    val row = SyncJson.encodeToJsonElement(CloudEmployee.serializer(), employee.toCloud("")).jsonObject
    return JsonObject(
        mapOf("deactivated_at" to JsonNull) +
            row.filterKeys { it != "company_id" && it != "sync_id" && it != "profile_id" }
    )
}

/** Null when this phone cannot tell; empty for somebody added here. */
private fun Employee.base(): JsonObject? = decodeSnapshot(cloudBase)

/** Whether the row goes up as a new one, which never touches a row the cloud already holds. */
internal fun goesUpAsNew(employee: Employee): Boolean = employee.base().isNullOrEmpty()

/** The columns changed here and not yet taken by the cloud. None when this phone cannot tell. */
internal fun crewColumnsChangedHere(employee: Employee): Set<String> {
    val base = employee.base() ?: return emptySet()
    val now = crewSnapshot(employee)
    if (base.isEmpty()) return now.keys
    // Only columns the snapshot knew: one added by a later version is not an edit.
    val changed = now.keys.filterTo(HashSet()) { it in base && now[it] != base[it] }
    if (changed.any { it in LEAVING }) changed += LEAVING
    return changed
}

/** What to send for somebody the cloud knows. Null when nothing was changed here. */
internal fun crewPatch(employee: Employee): JsonObject? {
    if (goesUpAsNew(employee)) return null
    val changed = crewColumnsChangedHere(employee)
    return if (changed.isEmpty()) null else JsonObject(crewSnapshot(employee).filterKeys { it in changed })
}

/**
 * The snapshot once the cloud took [sent]. Typed over meanwhile, the newer
 * value still differs from it and goes up next. Unknown stays unknown: the
 * figures may have been wiped while the answer was on its way.
 */
internal fun crewBaseAfterSending(employee: Employee, sent: JsonObject): String? {
    val base = employee.base()
    return if (base.isNullOrEmpty()) employee.cloudBase else encodeSnapshot(JsonObject(base + sent))
}

/**
 * The row to keep when the cloud's copy arrives. [cloud] is [mine] with the
 * cloud's values written over it; what was changed here and not yet sent stays.
 */
internal fun crewKeepingEdits(mine: Employee, cloud: Employee): Employee {
    val kept = crewColumnsChangedHere(mine)
    fun <T> pick(column: String, of: (Employee) -> T): T = of(if (column in kept) mine else cloud)
    return cloud.copy(
        name = pick("name") { it.name },
        role = pick("role") { it.role },
        phone = pick("phone") { it.phone },
        email = pick("email") { it.email },
        notes = pick("notes") { it.notes },
        payType = pick("pay_type") { it.payType },
        hourlyRate = pick("hourly_rate") { it.hourlyRate },
        perFootRate = pick("per_foot_rate") { it.perFootRate },
        canClockIn = pick("can_clock_in") { it.canClockIn },
        isActive = pick("is_active") { it.isActive },
        deactivatedAt = pick("deactivated_at") { it.deactivatedAt },
        cloudBase = encodeSnapshot(crewSnapshot(cloud))
    )
}

/**
 * A row about to be saved by a person, with the snapshot its edit is measured
 * against. A row without one (from before this column existed) is measured
 * against [before], the copy the person was looking at: the first edit after
 * the update would otherwise be lost to the fetch that follows it.
 */
internal fun Employee.editedFrom(before: Employee?): Employee = when {
    id == 0L -> copy(cloudBase = MADE_HERE)
    cloudBase != null || before == null -> this
    else -> copy(cloudBase = before.cloudBase ?: encodeSnapshot(crewSnapshot(before)))
}

/** What became of one sent change. */
internal enum class CrewSend {
    /** The cloud has it. */
    TAKEN,

    /** No answer, a fault, or the sign-in lapsed. Still owed. */
    OWED,

    /** Refused, or the cloud has no such row. The next fetch decides. */
    NOT_OURS
}

/** [rowsChanged] is null when the request failed with [error]. */
internal fun crewSendOutcome(rowsChanged: Int?, error: Throwable?, signedIn: Boolean): CrewSend = when {
    rowsChanged != null && rowsChanged > 0 -> CrewSend.TAKEN
    // Asked as nobody, every row is refused or invisible. That says nothing about this one.
    !signedIn -> CrewSend.OWED
    rowsChanged != null -> CrewSend.NOT_OURS
    error != null && isNotOursToSync(error) -> CrewSend.NOT_OURS
    else -> CrewSend.OWED
}
