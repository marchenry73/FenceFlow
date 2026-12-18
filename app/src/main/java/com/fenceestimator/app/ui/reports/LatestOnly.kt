package com.fenceestimator.app.ui.reports

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/**
 * Runs one piece of work at a time: starting a new one cancels the one still
 * running.
 *
 * The report is worked out with many reads in it, and each filter tap, each
 * sync and each read of the trash starts it again. Run side by side, the one
 * that finished LAST won, not the one started last: tap "Month" then "Year"
 * and the month's figures could land under the "Year" chip; the first load
 * could land after the one with the declined quotes in the trash and take
 * them out again, until something else moved. Only the newest may finish.
 *
 * The work should call ensureActive() just before it publishes, so a cancel
 * that arrives while it is between reads is never too late.
 */
class LatestOnly {
    private var running: kotlinx.coroutines.Job? = null

    fun launch(scope: CoroutineScope, block: suspend CoroutineScope.() -> Unit) {
        running?.cancel()
        running = scope.launch(block = block)
    }
}
