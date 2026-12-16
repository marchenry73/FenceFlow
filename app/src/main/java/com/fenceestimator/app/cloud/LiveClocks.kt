package com.fenceestimator.app.cloud

import android.content.Context
import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.Repository
import com.fenceestimator.app.data.TimeEntry
import io.github.jan.supabase.postgrest.postgrest
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/**
 * Tells the cloud which clocks run on this phone, and asks which run on others
 * (supabase_r117_who_is_on_the_clock.sql).
 *
 * A shift goes up when it ends, so two phones could have the same person on
 * the clock without either knowing. This is a notice board beside the shifts:
 * nothing here is pay, nothing here may stop anybody from clocking in, and a
 * server without r117 changes nothing at all.
 */
object LiveClocks {

    /** A clock running on another phone. */
    @Serializable
    data class Remote(
        @SerialName("shift_sync_id") val shiftSyncId: String = "",
        @SerialName("employee_sync_id") val employeeSyncId: String = "",
        @SerialName("job_name") val jobName: String? = null,
        @SerialName("started_at") val startedAt: String = "",
        @SerialName("employee_name") val employeeName: String? = null,
        @SerialName("seen_at") val seenAt: String? = null
    ) {
        val since: Long? get() = CloudTime.parseMillis(startedAt)
    }

    /** What the server said about the other phones. Not knowing is never "nobody". */
    sealed interface Others {
        data class Known(val clocks: List<Remote>) : Others

        /** No signal, or no answer in time. */
        data object NoAnswer : Others

        /** Signed out, or a server without r117: there is nothing to ask. */
        data object CannotTell : Others
    }

    /** Said again this often while nothing changes: the server forgets a phone that stays silent for days. */
    internal const val REPEAT_AFTER_MS = 30 * 60 * 1000L

    /** Somebody is standing there with a thumb on the button. */
    private const val ASK_TIMEOUT_MS = 2_500L

    /** Nobody is held up by the list of who is working. */
    private const val LIST_TIMEOUT_MS = 10_000L

    private data class Said(val uid: String?, val companyId: String, val clocks: JsonArray, val at: Long)

    @Volatile private var lastSaid: Said? = null
    @Volatile private var notThere = false

    /** This phone's running clocks, as the server takes them. One without a person or a job it knows is left out. */
    internal fun rows(entries: List<TimeEntry>, jobs: List<Job>, employees: List<Employee>): JsonArray {
        val jobIds = jobs.associate { it.id to it.syncId }
        val people = employees.associate { it.id to it.syncId }
        return buildJsonArray {
            entries.filter { it.isRunning }.sortedBy { it.startedAt }.forEach { shift ->
                val job = jobIds[shift.jobId].orEmpty()
                val who = shift.employeeId?.let { people[it] }.orEmpty()
                if (job.isBlank() || who.isBlank() || shift.syncId.isBlank()) return@forEach
                add(buildJsonObject {
                    put("shift_sync_id", shift.syncId)
                    put("employee_sync_id", who)
                    put("job_sync_id", job)
                    put("started_at", CloudTime.format(shift.startedAt))
                })
            }
        }
    }

    /** Whether the same list, said at [saidAt], has to be said again. */
    internal fun isDue(same: Boolean, saidAt: Long, now: Long): Boolean =
        !same || now - saidAt >= REPEAT_AFTER_MS || now < saidAt

    /**
     * Which of [answer] is [employeeSyncId]'s clock on ANOTHER phone, the
     * oldest first. A shift this phone holds itself is never one: the app put
     * back from a backup has a new phone id and the same shifts.
     */
    internal fun onAnotherPhone(answer: List<Remote>, employeeSyncId: String, heldHere: Set<String>): Remote? =
        answer.filter { it.employeeSyncId == employeeSyncId && it.shiftSyncId !in heldHere && it.since != null }
            .minByOrNull { it.since!! }

    /** Says what runs here. Called on every sync pass; never fails one. */
    suspend fun report(context: Context, repository: Repository, companyId: String) {
        if (notThere) return
        try {
            val clocks = rows(repository.getAllTimeEntries(), repository.getAllJobs(), repository.getAllEmployees())
            val uid = SupabaseModule.currentUserId()
            val now = System.currentTimeMillis()
            val before = lastSaid
            val same = before != null && before.uid == uid && before.companyId == companyId && before.clocks == clocks
            if (!isDue(same, before?.at ?: 0L, now)) return
            SupabaseModule.client.postgrest.rpc(
                "report_open_clocks",
                buildJsonObject {
                    put("p_device", JsonPrimitive(ServiceGate.deviceId(context)))
                    put("p_clocks", clocks)
                }
            )
            lastSaid = Said(uid, companyId, clocks, now)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (isNotDeployedYet(e)) notThere = true
            else android.util.Log.w("LiveClocks", "clocks not shared this time", e)
        }
    }

    /**
     * [employeeSyncId]'s clock on another phone, or null: none, no signal, no
     * answer in time, or a server that cannot say. Null must let them clock in.
     */
    suspend fun elsewhere(context: Context, repository: Repository, employeeSyncId: String): Remote? {
        if (notThere || employeeSyncId.isBlank()) return null
        return withTimeoutOrNull(ASK_TIMEOUT_MS) {
            try {
                onAnotherPhone(ask(context), employeeSyncId, heldHere(repository))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (isNotDeployedYet(e)) notThere = true
                null
            }
        }
    }

    /** Every clock running on another phone that this login may see. */
    suspend fun others(context: Context, repository: Repository): Others {
        if (notThere || SupabaseModule.currentUserId() == null) return Others.CannotTell
        return withTimeoutOrNull(LIST_TIMEOUT_MS) {
            try {
                val held = heldHere(repository)
                Others.Known(ask(context).filter { it.shiftSyncId !in held })
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (isNotDeployedYet(e)) { notThere = true; Others.CannotTell } else Others.NoAnswer
            }
        } ?: Others.NoAnswer
    }

    private suspend fun ask(context: Context): List<Remote> = SupabaseModule.client.postgrest.rpc(
        "who_is_on_the_clock",
        buildJsonObject { put("p_device", JsonPrimitive(ServiceGate.deviceId(context))) }
    ).decodeList()

    private suspend fun heldHere(repository: Repository): Set<String> =
        repository.getAllTimeEntries().map { it.syncId }.toSet()
}
