package com.fenceestimator.app.cloud

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File

/**
 * A read that failed was shown as an answer: the recycle bin said "Nothing has
 * been deleted" with no signal, and a crew member's own pay became zero.
 */
class UnreadIsNotEmptyTest {

    private val base = listOf(File("src/main/java"), File("app/src/main/java")).first { it.isDirectory }
    private fun source(path: String) = File(base, "com/fenceestimator/app/$path").readText()

    @Test
    fun `one list failing is named, and costs only itself`() = runBlocking {
        val (found, failed) = readEach(listOf("jobs", "expenses", "people")) { kind ->
            if (kind == "expenses") error("timeout") else listOf("$kind 1")
        }
        assertEquals(listOf("jobs 1", "people 1"), found)
        assertEquals(listOf("expenses"), failed)
    }

    @Test
    fun `with no signal every list is named`() = runBlocking {
        val (found, failed) = readEach<String, String>(listOf("jobs", "expenses")) { error("offline") }
        assertTrue(found.isEmpty())
        assertEquals(2, failed.size)
    }

    @Test
    fun `leaving the screen is not a failed read`() {
        try {
            runBlocking { readEach<String, String>(listOf("jobs")) { throw CancellationException("left") } }
            fail("the cancellation was swallowed")
        } catch (e: CancellationException) {
            assertEquals("left", e.message)
        }
    }

    @Test
    fun `nothing deleted is said only when everything was read`() {
        assertTrue(source("ui/account/TrashScreen.kt").contains("if (!busy && items.isEmpty() && unread.isEmpty())"))
    }

    @Test
    fun `a person's own pay is kept when the read of it failed, and only then`() {
        val sync = source("cloud/EntitySync.kt")
        assertTrue(sync.contains("rosterRow && ownRead.isFailure && existing.profileId == uid"))
        for (field in listOf("hourlyRate", "payType", "perFootRate"))
            assertTrue(field, sync.contains("$field = if (keepPay) existing.$field"))
        // A refused colleague's rate is still scrubbed: the roster's zero lands.
        assertTrue(sync.contains("else row.hourlyRate"))
    }
}
