package com.fenceestimator.app.ui.jobs

import com.fenceestimator.app.cloud.QuoteOptionsApi.OptionRow
import com.fenceestimator.app.data.Job

/**
 * What the phone says about a job that is one option of a quote (plan item A4,
 * piece 3). The rules are quote-view's (readOptions / optionAgreed), so the
 * phone and the customer's page agree on which option was chosen:
 *
 *  - chosen = approved online, signed in person, or waiting for a new yes
 *    after a drawing change, and not declined;
 *  - another option chosen: this one can no longer be approved, and the phone
 *    says which one was, so nobody books or builds the wrong fence;
 *  - this one chosen: said too, with the others named;
 *  - none chosen: this option's name and the others'.
 *
 * Nothing when the job is in no group, or is the only one left in it.
 */
object QuoteOptions {

    /** r123's CHECK and the office's cleanOptionLabel: one line, trimmed, 40 characters. */
    const val LABEL_MAX = 40

    sealed interface View {
        /** This option's name, null when the office has not named it. */
        val mine: String?

        data class Offered(override val mine: String?, val others: List<String?>) : View
        data class ChosenHere(override val mine: String?, val others: List<String?>) : View
        data class ChosenElsewhere(override val mine: String?, val chosen: String?) : View
    }

    fun cleanLabel(raw: String?): String? =
        raw.orEmpty().replace(Regex("\\s+"), " ").trim().take(LABEL_MAX).ifEmpty { null }

    fun agreed(r: OptionRow): Boolean =
        (!r.approvedAt.isNullOrBlank() || !r.signedAt.isNullOrBlank() || !r.reapprovalRequiredAt.isNullOrBlank()) &&
            r.status != "DECLINED"

    /** Some option the card names has no name yet: the card then says where options are named. */
    fun anyUnnamed(v: View): Boolean = v.mine == null || when (v) {
        is View.Offered -> v.others.any { it == null }
        is View.ChosenHere -> v.others.any { it == null }
        is View.ChosenElsewhere -> v.chosen == null
    }

    /** Another option to open from the card; [number] is its place in the group, for one with no name. */
    data class Jump(val syncId: String, val label: String?, val number: Int)

    /** The chosen option when it is another one, else every other option, oldest first. */
    fun jumps(mySyncId: String, rows: List<OptionRow>?): List<Jump> {
        if (view(mySyncId, rows) == null) return emptyList()
        val all = inOrder(rows.orEmpty())
        val chosen = all.firstOrNull { it.syncId != mySyncId && agreed(it) }
        return all.mapIndexedNotNull { i, row ->
            if (row.syncId == mySyncId || (chosen != null && row !== chosen)) null
            else Jump(row.syncId, cleanLabel(row.label), i + 1)
        }
    }

    /**
     * The jumps this phone holds a live copy of, by local id: only those get a
     * button. Worked out from the phone's job list as it changes, so an option
     * the next sync brings in gets its button without the job being reopened.
     */
    fun onThisPhone(jumps: List<Jump>, jobs: List<Job>): Map<String, Long> {
        if (jumps.isEmpty()) return emptyMap()
        val wanted = jumps.mapTo(HashSet()) { it.syncId }
        return jobs.filter { it.syncId in wanted && it.cancelledAt == null && it.accessEndedAt == null }
            .associate { it.syncId to it.id }
    }

    private fun inOrder(rows: List<OptionRow>): List<OptionRow> =
        rows.distinctBy { it.syncId }.sortedWith(compareBy<OptionRow>({ it.createdAt.orEmpty() }, { it.syncId }))

    fun view(mySyncId: String, rows: List<OptionRow>?): View? {
        if (rows == null) return null
        val distinct = inOrder(rows)
        val me = distinct.firstOrNull { it.syncId == mySyncId } ?: return null
        val others = distinct.filter { it.syncId != mySyncId }
        if (others.isEmpty()) return null
        val mine = cleanLabel(me.label)
        // quote-view looks at the others first: one of them chosen wins.
        others.firstOrNull(::agreed)?.let { return View.ChosenElsewhere(mine, cleanLabel(it.label)) }
        val names = others.map { cleanLabel(it.label) }
        return if (agreed(me)) View.ChosenHere(mine, names) else View.Offered(mine, names)
    }
}
