package com.fenceestimator.app.data

/**
 * The moment to write for a punch on this running shift: the [tap] when it is
 * known, else [clock]; never later than the clock, and never before what the
 * shift already holds. A phone whose clock was set back since Clock In used to
 * end the shift before it started.
 */
internal fun TimeEntry.punchAt(clock: Long, tap: Long? = null): Long =
    (tap ?: clock).coerceAtMost(clock)
        .coerceAtLeast(maxOf(startedAt, breakStartedAt ?: 0L, breakEndedAt ?: 0L))
