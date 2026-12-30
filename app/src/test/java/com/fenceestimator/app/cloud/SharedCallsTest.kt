package com.fenceestimator.app.cloud

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.cancelChildren
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.concurrent.atomic.AtomicInteger

/** One download per satellite tile, however often the moving finger asks again. */
class SharedCallsTest {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val calls = SharedCalls<String, String?>(scope)
    private val started = AtomicInteger()

    @Test
    fun `an asker who stops waiting leaves the call running for the next one`() = runBlocking {
        val gate = CompletableDeferred<Unit>()
        suspend fun ask() = calls.await("15/1/2") { started.incrementAndGet(); gate.await(); "tile" }
        // A slow drag: each step cancels the last ask and asks again.
        repeat(5) {
            val step = launch(Dispatchers.Unconfined) { ask() }
            step.cancelAndJoin()
        }
        val last = async(Dispatchers.Unconfined) { ask() }
        gate.complete(Unit)
        assertEquals("tile", withTimeout(5_000) { last.await() })
        assertEquals("one download, not one per step", 1, started.get())
        assertEquals(0, calls.size)
    }

    @Test
    fun `two who ask together share one call, and a finished call is not kept`() = runBlocking {
        val gate = CompletableDeferred<Unit>()
        val both = List(2) { async(Dispatchers.Unconfined) { calls.await("k") { started.incrementAndGet(); gate.await(); "a" } } }
        gate.complete(Unit)
        assertEquals(listOf("a", "a"), withTimeout(5_000) { both.map { it.await() } })
        assertEquals(1, started.get())
        // Nothing is remembered here: what to keep is the caller's business (the tile cache).
        assertEquals("b", calls.await("k") { started.incrementAndGet(); "b" })
        assertEquals(2, started.get())
        assertEquals(0, calls.size)
    }

    @Test
    fun `calls stopped from outside are not waited on for ever, and the next ask starts again`() = runBlocking {
        val never = CompletableDeferred<Unit>()
        val waiting = async(Dispatchers.Unconfined) {
            try { calls.await("k") { never.await(); "old" } } catch (e: CancellationException) { "stopped" }
        }
        // Satellite.forget at sign-out.
        scope.coroutineContext.cancelChildren()
        assertEquals("stopped", withTimeout(5_000) { waiting.await() })
        assertEquals("new", withTimeout(5_000) { calls.await("k") { "new" } })
        assertEquals(0, calls.size)
    }

    @Test
    fun `a failed call fails for who waited and is gone`() = runBlocking {
        val failed = runCatching { calls.await("k") { error("no signal") } }
        assertTrue(failed.exceptionOrNull() is IllegalStateException)
        assertEquals(0, calls.size)
        assertEquals("again", calls.await("k") { "again" })
    }

    @Test
    fun `the tile fetch goes through it and no longer forgets a download when its asker leaves`() {
        val fetch = File("src/main/java/com/fenceestimator/app/cloud/Satellite.kt").let { if (it.isFile) it else File("app/" + it.path) }
            .readText().substringAfter("suspend fun fetchTile(").substringBefore("private fun decode(")
        assertTrue("inFlight.await(key) { downloadTile(z, x, y, key, cacheDir) }" in fetch)
        assertTrue("finally" !in fetch)
        // A tile read from the phone while sign-out wiped it does not go back into memory.
        assertTrue("if (asked == forgotten) tileCache.put(key, it)" in fetch)
    }
}
