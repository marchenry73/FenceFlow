package com.fenceestimator.app.ui.catalog

import com.fenceestimator.app.data.PriceChange
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** [written] of the [asked] prices were changed; once [putBack] is set, that many were put back. */
data class PricesChanged(val written: List<PriceChange>, val asked: Int, val putBack: Int? = null)

/**
 * One change of many prices, and the way back.
 *
 * A second tap on either button must do nothing. It finds every price already
 * moved and so writes none, and that answer in place of the first one took the
 * Undo away, or said that somebody else had changed all of them.
 *
 * Called from the main thread only. [write] answers with what it wrote.
 */
internal class PriceChanger(private val write: suspend (List<PriceChange>) -> List<PriceChange>) {
    private val _last = MutableStateFlow<PricesChanged?>(null)

    /** Kept until it is closed, so it can be put back. */
    val last: StateFlow<PricesChanged?> = _last

    private var taken: List<PriceChange>? = null
    private var undoing = false

    suspend fun change(changes: List<PriceChange>) {
        if (undoing || changes == taken) return
        taken = changes
        try {
            _last.value = PricesChanged(write(changes), changes.size)
        } catch (e: Throwable) {
            taken = null   // nothing was written, so the same change may be tried again
            throw e
        }
    }

    /** Puts the old prices back, except where somebody has changed one again since. */
    suspend fun undo() {
        val done = _last.value ?: return
        if (undoing || done.putBack != null) return
        undoing = true
        try {
            _last.value = done.copy(putBack = write(done.written.map { it.reversed() }).size)
        } finally {
            undoing = false
        }
    }

    fun close() {
        _last.value = null
    }
}
