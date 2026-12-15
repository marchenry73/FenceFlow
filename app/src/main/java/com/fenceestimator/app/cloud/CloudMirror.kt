package com.fenceestimator.app.cloud

import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonObject

/**
 * What the cloud held at the last pull, for the tables that carry no "changed
 * here" mark of their own: employees, expenses, punch list, checklist steps
 * and field changes.
 *
 * Those tables used to go up WHOLE on every pass. The server counts that as an
 * update of every row and the change feed reports each one straight back to the
 * phone that sent it. field_changes is an urgent table (RealtimeWatcher), so
 * its echo asks for a sync at once; AutoSync's echo window starts only when a
 * pass ENDS, and the echo lands in the middle of one, so it was remembered and
 * another pass ran the moment this one finished -- which sent the table again.
 * An open phone with one old crew request on it synced every ten seconds for as
 * long as it was open, about 300 requests a minute (measured 2026-12-12).
 *
 * So a row goes up only when it differs from the cloud's copy.
 *
 * Compared with what the CLOUD holds, never with what this phone last sent. A
 * tick another phone's stale copy has wiped in the cloud is a row this phone
 * has already sent and must send again; "already sent" would lose it.
 *
 * And at most [MAX_SENDS] times while neither side changes. A value the server
 * takes but stores differently would never match, and would keep the loop
 * above going for ever. Only sends the server accepted are counted: a refusal
 * or a dead spot is tried again every pass, and still reported, as before.
 *
 * In memory only, so the first pass after the app starts sends everything, as
 * every pass used to.
 */
internal class CloudMirror {
    private class Sends(val row: JsonObject, val cloud: JsonObject?, val count: Int)

    private var account: String? = null
    private val held = HashMap<String, Map<String, JsonObject>>()
    private val sends = HashMap<String, Sends>()

    /** Rows sent since the last pull: the cloud may hold either copy, so [held] is not believed for them. */
    private val unconfirmed = HashSet<String>()

    /** Another company or another login sees other rows: start again from nothing. */
    @Synchronized
    fun beginPass(account: String) {
        if (this.account == account) return
        this.account = account
        held.clear()
        sends.clear()
        unconfirmed.clear()
    }

    /** [rows] is the whole table as the cloud just answered it. */
    @Synchronized
    fun pulled(table: String, rows: List<JsonObject>) {
        held[table] = rows.associateBy { it.syncId() }
        unconfirmed.removeAll { it.startsWith("$table/") }
    }

    fun <T> pulled(table: String, serializer: KSerializer<T>, rows: List<T>) =
        pulled(table, rows.map { SyncJson.encodeToJsonElement(serializer, it).jsonObject })

    /** Which of [rows] the cloud still needs. */
    @Synchronized
    fun owed(table: String, rows: List<JsonObject>): List<JsonObject> {
        val cloud = held[table] ?: return rows
        return rows.filter { row ->
            val theirs = cloud[row.syncId()]
            if (theirs != null && key(table, row) !in unconfirmed && saysNothingNew(row, theirs)) return@filter false
            val before = sends[key(table, row)] ?: return@filter true
            before.row != row || before.cloud != theirs || before.count < MAX_SENDS
        }
    }

    /**
     * [rows] are about to go up. Said before, not after: a request that timed
     * out may still have landed, and an edit undone before the next pull would
     * then match the old copy here and never be sent.
     */
    @Synchronized
    fun sending(table: String, rows: List<JsonObject>) {
        rows.forEach { unconfirmed += key(table, it) }
    }

    /** The server accepted [rows]. */
    @Synchronized
    fun sent(table: String, rows: List<JsonObject>) {
        val cloud = held[table] ?: return
        rows.forEach { row ->
            val theirs = cloud[row.syncId()]
            val before = sends[key(table, row)]
            val again = before != null && before.row == row && before.cloud == theirs
            sends[key(table, row)] = Sends(row, theirs, if (again) before!!.count + 1 else 1)
        }
    }

    private fun key(table: String, row: JsonObject) = "$table/${row.syncId()}"

    private fun JsonObject.syncId(): String = (this["sync_id"] as? JsonPrimitive)?.contentOrNull.orEmpty()

    companion object {
        const val MAX_SENDS = 3
    }
}

/**
 * Whether writing [row] over [cloud] would change nothing. Only the columns
 * [row] names are asked about: one it leaves out is one it does not write.
 */
internal fun saysNothingNew(row: JsonObject, cloud: JsonObject): Boolean =
    row.all { (column, mine) -> sameValue(column, mine, cloud[column] ?: JsonNull) }

private fun sameValue(column: String, mine: JsonElement, theirs: JsonElement): Boolean {
    if (mine == theirs) return true
    val a = mine as? JsonPrimitive ?: return false
    val b = theirs as? JsonPrimitive ?: return false
    if (a is JsonNull || b is JsonNull) return false
    // The phone writes "...Z" and Postgres answers "...+00:00": one moment.
    if (column == "at" || column.endsWith("_at")) {
        val at = CloudTime.parseMillis(a.contentOrNull)
        return at != null && at == CloudTime.parseMillis(b.contentOrNull)
    }
    if (a.isString || b.isString || a.booleanOrNull != null || b.booleanOrNull != null) return false
    return a.doubleOrNull != null && a.doubleOrNull == b.doubleOrNull
}

/**
 * Employees, with "no longer deactivated" said out loud.
 *
 * A null is left out of a request, and a batch writes NULL into a column only
 * when another row in it names that column. Re-hiring somebody therefore
 * cleared the date only because the whole crew went up together; sent alone it
 * would leave an active employee with a leaving date.
 */
internal fun employeePushRows(rows: List<CloudEmployee>): List<JsonObject> = rows.map { employee ->
    naming(
        SyncJson.encodeToJsonElement(CloudEmployee.serializer(), employee).jsonObject,
        if (employee.isActive) listOf("deactivated_at") else emptyList()
    )
}

/**
 * Field changes. A decided one names both halves of the decision, so an
 * approval never leaves an older refusal standing beside it; an undecided one
 * names none of it, so it cannot blank an answer the office has given. That
 * includes who answered and what they wrote: an old undecided copy used to send
 * those two as empty text, which wiped the reason off a refusal.
 */
internal fun fieldChangePushRows(rows: List<CloudFieldChange>): List<JsonObject> = rows.map { change ->
    val row = SyncJson.encodeToJsonElement(CloudFieldChange.serializer(), change).jsonObject
    if (change.approvedAt != null || change.rejectedAt != null) naming(row, listOf("approved_at", "rejected_at"))
    else JsonObject(row - "decided_by" - "decision_note")
}

private fun naming(row: JsonObject, columns: List<String>): JsonObject = buildJsonObject {
    row.forEach { (key, value) -> put(key, value) }
    columns.forEach { if (it !in row) put(it, JsonNull) }
}

/** One batch per set of columns: a batch writes NULL for any column only some of its rows name. */
internal fun inSameColumnBatches(rows: List<JsonObject>): List<List<JsonObject>> =
    rows.groupBy { it.keys }.values.toList()
