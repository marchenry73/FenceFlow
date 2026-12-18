package com.fenceestimator.app.ui.reports

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * The phone's Reports work out their figures again on every filter tap, sync
 * and read of the trash. Side by side, the LAST to finish was shown: an older
 * answer (the month's figures under the "Year" chip, or the first load without
 * the declined quotes in the trash) could replace the newer one and stay.
 */
class LatestOnlyTest {

    private fun interface Starter {
        fun start(scope: CoroutineScope, block: suspend CoroutineScope.() -> Unit)
    }

    /** Two runs of the report, as recompute() publishes: the first slow, the second quick. */
    private fun race(starter: Starter): List<String> = runBlocking {
        val shown = mutableListOf<String>()
        val slowRead = CompletableDeferred<Unit>()
        starter.start(this) {
            slowRead.await() // many jobs, many line items
            ensureActive()
            shown += "month"
        }
        yield()
        starter.start(this) {
            yield()
            ensureActive()
            shown += "year"
        }
        repeat(3) { yield() }
        slowRead.complete(Unit)
        repeat(3) { yield() }
        shown
    }

    @Test
    fun `each run launched on its own lets the older one land last`() {
        // What ReportsViewModel did before.
        val got = race { scope, block -> scope.launch(block = block) }
        assertEquals("the month's figures land last, under the Year chip", listOf("year", "month"), got)
    }

    @Test
    fun `only the newest run shows its figures`() {
        val latest = LatestOnly()
        assertEquals(listOf("year"), race { scope, block -> latest.launch(scope, block) })
    }

    @Test
    fun `one run alone finishes as before`() {
        val got = runBlocking {
            val latest = LatestOnly()
            val shown = mutableListOf<String>()
            latest.launch(this) { yield(); ensureActive(); shown += "quarter" }
            repeat(3) { yield() }
            shown
        }
        assertEquals(listOf("quarter"), got)
    }
}
