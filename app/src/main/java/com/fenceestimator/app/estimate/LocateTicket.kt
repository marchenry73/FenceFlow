package com.fenceestimator.app.estimate

import com.fenceestimator.app.R
import com.fenceestimator.app.data.Job

/**
 * Whether it is safe, and legal, to put a post hole in the ground.
 *
 * A utility locate has three dates that matter: when it was called in, the
 * earliest anyone may dig, and when it stops being valid. Digging outside that
 * window is the most expensive mistake available in fencing -- a struck gas
 * line is an evacuation, a struck fibre is a five-figure invoice, and both
 * land on the contractor rather than the utility.
 *
 * Every contractor knows this. What they lose track of is the date, on the
 * third job of a busy fortnight, when the ticket was called two weeks ago and
 * nobody remembers whether it is still good.
 *
 * The wait and the validity period differ by state and by utility, so both are
 * recorded from what the locate service actually said rather than calculated
 * from a rule this app invented. A confidently wrong "clear to dig" would be
 * worse than no feature at all.
 */
object LocateTicket {

    enum class State {
        /**
         * No ticket, and nobody has said whether one is needed.
         *
         * This used to carry BOTH meanings -- not called yet, and not needed
         * at all -- which is why neither could be chased. It is now only the
         * first: something to answer.
         */
        NONE,

        /**
         * Somebody has decided this job needs no locate, and said why.
         *
         * A gate rehung on existing posts, panels swapped, nothing going in
         * the ground. Not an alert, because it is an answer.
         */
        NOT_REQUIRED,

        /** Called in, but the wait has not elapsed. Nobody may dig yet. */
        WAITING,

        /** Within the window. Marks are good and digging is allowed. */
        CLEAR,

        /** Past its expiry. It has to be called again before any digging. */
        EXPIRED
    }

    fun stateOf(job: Job, now: Long = System.currentTimeMillis()): State = when {
        // A TICKET ALWAYS WINS. If one was called in, the real dates decide
        // whatever the no-locate box says -- somebody ringing 811 anyway is
        // not a reason to stop reading the expiry.
        job.locateTicketNo.isNotBlank() -> when {
            job.locateExpiresAt?.let { it <= now } == true -> State.EXPIRED
            job.locateDigAfter?.let { it > now } == true -> State.WAITING
            else -> State.CLEAR
        }
        job.locateNotRequired -> State.NOT_REQUIRED
        job.locateTicketNo.isBlank() -> State.NONE
        job.locateExpiresAt?.let { it <= now } == true -> State.EXPIRED
        job.locateDigAfter?.let { it > now } == true -> State.WAITING
        else -> State.CLEAR
    }

    /**
     * Days on the calendar until the expiry date; negative once past. Null when
     * there is no expiry. The date is kept as its midnight, so counting 24 hours
     * at a time said "expires today" all through the day before.
     */
    fun daysUntilExpiry(job: Job, now: Long = System.currentTimeMillis()): Int? =
        job.locateExpiresAt?.let { JobSchedule.daysBetween(JobSchedule.startOfDay(now), JobSchedule.startOfDay(it)) }

    /**
     * True when the ticket is still valid but not for much longer.
     *
     * Worth saying before the crew is standing in the yard rather than after.
     */
    fun expiringSoon(job: Job, now: Long = System.currentTimeMillis()): Boolean {
        if (stateOf(job, now) != State.CLEAR) return false
        val expires = job.locateExpiresAt ?: return false
        // Less than one day more than the limit, so the morning four days
        // before already warns. Never a shorter warning than it has been.
        return expires - now < (EXPIRY_WARNING_DAYS + 1) * 86_400_000L
    }

    /** One localizable message: a string resource and its positional arguments. */
    data class Message(val textRes: Int, val args: List<Any> = emptyList())

    /**
     * What to tell somebody, in the words that matter to them.
     *
     * Written for whoever is about to dig, not for whoever filed the ticket.
     * Render with `stringResource(textRes, *args.toTypedArray())` in a
     * composable, or `context.getString(...)` elsewhere.
     */
    fun messageRes(job: Job, now: Long = System.currentTimeMillis()): Message =
        when (stateOf(job, now)) {
            State.NONE -> Message(R.string.eng2_locate_msg_none)
            State.NOT_REQUIRED -> Message(R.string.eng2_locate_msg_not_required)
            State.WAITING -> Message(R.string.eng2_locate_msg_waiting)
            State.EXPIRED -> Message(R.string.eng2_locate_msg_expired)
            State.CLEAR -> {
                val days = daysUntilExpiry(job, now)
                when {
                    days == null || !expiringSoon(job, now) -> Message(R.string.eng2_locate_msg_clear)
                    days <= 0 -> Message(R.string.eng2_locate_msg_expires_today)
                    days == 1 -> Message(R.string.eng2_locate_msg_expires_in_one)
                    else -> Message(R.string.eng2_locate_msg_expires_in_many, listOf(days))
                }
            }
        }

    /**
     * English-only join of [messageRes], kept because the crew job screen still
     * renders this as a plain string. New code should render [messageRes] with
     * resources instead.
     */
    fun message(job: Job, now: Long = System.currentTimeMillis()): String {
        val m = messageRes(job, now)
        return when (m.textRes) {
            R.string.eng2_locate_msg_none ->
                "No utility locate on this job. Call 811 before anyone digs."
            R.string.eng2_locate_msg_not_required ->
                "Marked as needing no digging on this job, so no 811 call."
            R.string.eng2_locate_msg_waiting ->
                "Locate called in, but the wait is not up yet. Nobody digs before the " +
                    "date below -- that wait is the law, not a guideline."
            R.string.eng2_locate_msg_expired ->
                "This locate has expired. It has to be called in again before any " +
                    "digging. Marks on the ground may no longer be accurate."
            R.string.eng2_locate_msg_expires_today ->
                "Clear to dig -- but this ticket expires today."
            R.string.eng2_locate_msg_expires_in_one ->
                "Clear to dig. Expires in 1 day -- call it in again if the job runs past that."
            R.string.eng2_locate_msg_expires_in_many ->
                "Clear to dig. Expires in ${m.args[0]} days -- call it in again if the job runs past that."
            else -> "Clear to dig."
        }
    }

    /**
     * Whether a job should be held back from being scheduled or started.
     *
     * Deliberately not a hard block anywhere in the app. Some jobs genuinely
     * need no digging -- a gate rehung on existing posts, a panel replaced --
     * and an app that refuses to let a contractor work is an app they stop
     * using. It warns loudly and lets them decide.
     */
    fun shouldWarnBeforeDigging(job: Job, now: Long = System.currentTimeMillis()): Boolean =
        // NOT_REQUIRED is an answer, not a gap: somebody has said nothing goes
        // in the ground here. Warning anyway would make the box pointless --
        // tick it and get warned regardless -- and a warning that cannot be
        // satisfied is one people learn to ignore.
        when (stateOf(job, now)) {
            State.CLEAR, State.NOT_REQUIRED -> false
            State.NONE, State.WAITING, State.EXPIRED -> true
        }

    /** Below this many days remaining, say so before somebody is on site. */
    const val EXPIRY_WARNING_DAYS = 3
}
