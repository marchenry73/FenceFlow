package com.fenceestimator.app.ui.crew

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.getAndUpdate
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext

/**
 * Between the thumb on Clock In and the clock: the other phones are asked
 * first, and that takes up to a few seconds.
 *
 * Nobody may lose a shift to that wait. Somebody who leaves the screen during
 * it still gets an answer, and one who starts a whole crew gets every question,
 * not only the last.
 */
internal class ClockInGate<Q : Any>(private val screen: CoroutineScope) {

    private val _busy = MutableStateFlow<Set<Long>>(emptySet())

    /** The people whose clock is being started right now. */
    val busy: StateFlow<Set<Long>> = _busy

    private val _questions = MutableStateFlow<List<Q>>(emptyList())

    /** What the screen must ask, the oldest first. */
    val questions: StateFlow<List<Q>> = _questions

    /**
     * Runs [startOrAsk] for [employeeId], to its end even when the screen
     * closes. It starts the clock and returns null, or returns what to ask;
     * its argument says whether anybody is still there to answer. A second tap
     * for the same person while the first is at work does nothing.
     */
    suspend fun enter(employeeId: Long, startOrAsk: suspend (someoneThere: () -> Boolean) -> Q?) {
        if (employeeId in _busy.getAndUpdate { it + employeeId }) return
        try {
            withContext(NonCancellable) {
                startOrAsk { screen.isActive }?.let { question -> _questions.update { it + question } }
            }
        } finally {
            _busy.update { it - employeeId }
        }
    }

    /** Takes the question on screen away, answered, and shows the next one. */
    fun answered(): Q? = _questions.getAndUpdate { it.drop(1) }.firstOrNull()
}
