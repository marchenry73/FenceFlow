package com.fenceestimator.app.cloud

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async

/**
 * One call per key at a time, shared by everybody who asks while it runs.
 *
 * The call belongs to [scope], not to whoever asked: an asker who stops
 * waiting (a finger still moving cancels its tile requests at every step)
 * leaves it running, and the next one to ask joins it. Forgetting it when the
 * asker left started the same download again at every step of a slow drag,
 * each one counted against the map's limit and, with a metered provider, paid for.
 */
internal class SharedCalls<K, V>(private val scope: CoroutineScope) {
    private val running = HashMap<K, Deferred<V>>()

    /** How many calls are under way. */
    val size: Int get() = synchronized(running) { running.size }

    suspend fun await(key: K, call: suspend () -> V): V {
        val shared = synchronized(running) {
            // A finished one still listed was cancelled before it began; it has no answer to give.
            running[key]?.takeUnless { it.isCompleted } ?: scope.async { call() }.also { started ->
                running[key] = started
                started.invokeOnCompletion {
                    synchronized(running) { if (running[key] === started) running.remove(key) }
                }
            }
        }
        return shared.await()
    }
}
