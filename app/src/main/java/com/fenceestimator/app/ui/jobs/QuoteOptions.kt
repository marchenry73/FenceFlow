package com.fenceestimator.app.ui.jobs

import com.fenceestimator.app.cloud.QuoteOptionsApi.OptionRow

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

    fun view(mySyncId: String, rows: List<OptionRow>?): View? {
        if (rows == null) return null
        val distinct = rows.distinctBy { it.syncId }
        val me = distinct.firstOrNull { it.syncId == mySyncId } ?: return null
        val others = distinct.filter { it.syncId != mySyncId }
            .sortedWith(compareBy<OptionRow>({ it.createdAt.orEmpty() }, { it.syncId }))
        if (others.isEmpty()) return null
        val mine = cleanLabel(me.label)
        // quote-view looks at the others first: one of them chosen wins.
        others.firstOrNull(::agreed)?.let { return View.ChosenElsewhere(mine, cleanLabel(it.label)) }
        val names = others.map { cleanLabel(it.label) }
        return if (agreed(me)) View.ChosenHere(mine, names) else View.Offered(mine, names)
    }
}
