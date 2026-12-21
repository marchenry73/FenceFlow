package com.fenceestimator.app.ui.crew

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Asking the other phones put up to 2.5 seconds between the tap and the clock.
 * Leaving the screen in that time dropped the shift without a word, and a
 * second question overwrote the first, so that person never started.
 */
class ClockInGateTest {

    private val screen = CoroutineScope(Job() + Dispatchers.Unconfined)
    private val gate = ClockInGate<String>(screen)
    private val started = mutableListOf<Long>()

    /** CrewJobViewModel.startOrAsk's shape: [answer] is the other phone's clock, or null. */
    private fun tap(who: Long, answer: CompletableDeferred<String?>) =
        screen.launch(start = CoroutineStart.UNDISPATCHED) {
            gate.enter(who) { someoneThere ->
                val remote = answer.await()
                if (remote != null && someoneThere()) return@enter remote
                started += who
                null
            }
        }

    @Test
    fun `leaving the screen while the phones are asked still starts the clock`() = runBlocking {
        for (answer in listOf(null, "on another phone")) {
            val left = CoroutineScope(Job() + Dispatchers.Unconfined)
            val gate = ClockInGate<String>(left)
            val asked = CompletableDeferred<String?>()
            var clocks = 0
            val tap = left.launch {
                gate.enter(1) { someoneThere ->
                    val remote = asked.await()
                    if (remote != null && someoneThere()) return@enter remote
                    clocks++
                    null
                }
            }
            left.cancel()
            asked.complete(answer)
            tap.join()
            assertEquals("answer: $answer", 1, clocks)
            assertTrue(gate.questions.value.isEmpty())
        }
    }

    @Test
    fun `two people with a question each are both asked about, one after the other`() = runBlocking {
        val sam = CompletableDeferred<String?>()
        val joe = CompletableDeferred<String?>()
        val taps = listOf(tap(1, sam), tap(2, joe))
        sam.complete("Sam")
        joe.complete("Joe")
        taps.forEach { it.join() }
        assertEquals(listOf("Sam", "Joe"), gate.questions.value)
        assertEquals("Sam", gate.answered())
        assertEquals("Joe", gate.answered())
        assertNull(gate.answered())
        assertTrue(started.isEmpty())
    }

    @Test
    fun `a second tap while the first is at work does nothing, a later one works`() = runBlocking {
        val first = CompletableDeferred<String?>()
        val tap = tap(1, first)
        assertEquals(setOf(1L), gate.busy.value)
        tap(1, CompletableDeferred("again")).join()
        first.complete(null)
        tap.join()
        assertEquals(listOf(1L), started)
        assertTrue(gate.questions.value.isEmpty())
        assertTrue("the button stays off", gate.busy.value.isEmpty())

        tap(1, CompletableDeferred("later")).join()
        assertEquals(listOf("later"), gate.questions.value)
    }

    @Test
    fun `the button works again after a start that failed`() = runBlocking {
        runCatching { gate.enter(1) { error("the disk is full") } }
        assertTrue(gate.busy.value.isEmpty())
    }

    @Test
    fun `the screen's one way to start a clock goes through the gate`() {
        val vm = File("src/main/java/com/fenceestimator/app/ui/crew/CrewJobViewModel.kt").readText()
        // The signature spans lines since it took the punch's place; still the gate, first thing.
        val signature = vm.substringAfter("private suspend fun startOrAsk(").substringBefore("someoneThere ->")
        assertTrue("= clockInGate.enter(employeeId) {" in signature)
        assertTrue("nothing runs before the gate", signature.trimEnd().endsWith("= clockInGate.enter(employeeId) {"))
        assertTrue("if (remote != null && someoneThere())" in vm)
    }
}
