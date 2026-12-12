package com.fenceestimator.app.cloud

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** What the phone remembers of the chats, and what it does with a message that did not go. */
class CrewChatTest {

    private val job = "00000000-0000-4000-8000-000000000501"
    private fun said(id: String, at: String, chat: String? = job) =
        ChatMessage(id = id, jobSyncId = chat, senderId = "cal", senderName = "Cal", body = "b-$id", sentAt = at)
    private fun waiting(id: String, refused: Boolean = false) =
        OutgoingMessage(id, job, "b-$id", writtenAt = 1L, refused = refused)

    @Test
    fun `a message the server has stops waiting and is shown once`() {
        val first = said("a", "2026-12-12T10:00:00.000001+00:00")
        val c = ChatCache(outbox = listOf(waiting("a"), waiting("b"))).withSent(first)
        assertEquals(listOf("b"), c.outbox.map { it.id })
        assertEquals(listOf("a"), c.withSent(first).messages[job]!!.map { it.id })
    }

    @Test
    fun `a message whose answer was lost stops waiting when the chat is read`() {
        val c = ChatCache(outbox = listOf(waiting("a")))
            .withChat(job, listOf(said("a", "2026-12-12T10:00:00+00:00")))
        assertTrue(c.outbox.isEmpty())
    }

    @Test
    fun `the server's newest-first page is kept oldest first`() {
        val c = ChatCache().withChat(
            job, listOf(said("new", "2026-12-12T11:00:00.5+00:00"), said("old", "2026-12-12T10:00:00+00:00")))
        assertEquals(listOf("old", "new"), c.messages[job]!!.map { it.id })
    }

    @Test
    fun `being taken off a job takes its messages off the phone and keeps the rest`() {
        val c = ChatCache()
            .withChat(job, listOf(said("a", "2026-12-12T10:00:00+00:00")))
            .withChat(CrewChat.TEAM, listOf(said("t", "2026-12-12T10:00:00+00:00", chat = null)))
            .withList(listOf(ChatSummary()))
        assertEquals(setOf(CrewChat.TEAM), c.messages.keys)
        assertTrue(c.available)
    }

    @Test
    fun `reading one chat clears only that one's count`() {
        val c = ChatCache(chats = listOf(ChatSummary(unread = 2), ChatSummary(jobSyncId = job, unread = 3)))
        assertEquals(5, c.unread)
        assertEquals(2, c.withRead(job).unread)
    }

    @Test
    fun `only a plain no from the server stops a message being tried again`() {
        assertEquals(SendFailure.REFUSED, sendFailureForStatus(400))
        assertEquals(SendFailure.REFUSED, sendFailureForStatus(403))
        // No signal, an expired sign-in, "too many at once", a server having a bad minute.
        for (status in listOf(null, 401, 404, 429, 500, 503)) {
            assertEquals("$status", SendFailure.KEEP_TRYING, sendFailureForStatus(status))
        }
    }

    @Test
    fun `a message that was waiting survives the app being closed`() {
        val before = ChatCache(available = true, outbox = listOf(waiting("a"), waiting("b", refused = true)))
        val text = Json.encodeToString(ChatCache.serializer(), before)
        assertEquals(before, Json.decodeFromString(ChatCache.serializer(), text))
    }

    @Test
    fun `an alert can only open a chat`() {
        assertEquals("team", CrewChat.keyOrNull("team"))
        assertEquals(job, CrewChat.keyOrNull(job))
        for (bad in listOf(null, "", "../settings", "$job/x", "job/1")) assertNull(CrewChat.keyOrNull(bad))
    }

    @Test
    fun `the phone and the database agree on the longest message, and a changed account wipes the chats`() {
        assertTrue(source("supabase_r90_crew_chat.sql").contains("between 1 and ${CrewChat.MAX_LENGTH}"))
        assertTrue(source("app/src/main/java/com/fenceestimator/app/cloud/DataOwnership.kt").contains("CrewChat.DIR"))
    }

    @Test
    fun `an at sign starts a tag only at the start of a word`() {
        assertEquals("", tagBeingTyped("@", 1))
        assertEquals("Ca", tagBeingTyped("hey @Ca", 7))
        assertEquals("Cal C", tagBeingTyped("@Cal C", 6))
        assertNull(tagBeingTyped("bob@shop", 8))
        assertNull(tagBeingTyped("hello", 5))
        assertNull(tagBeingTyped("@Cal\nnext", 9))
    }

    @Test
    fun `a message tags the people it names and nobody whose name is inside another's`() {
        val people = listOf(ChatPerson("1", "Cal"), ChatPerson("2", "Cal Crew"), ChatPerson("3", "Dee"), ChatPerson("4", ""))
        assertEquals(listOf("2"), tagsIn("@Cal Crew bring the auger", people))
        assertEquals(setOf("1", "2"), tagsIn("@Cal Crew and @Cal", people).toSet())
        assertTrue(tagsIn("Dee is here", people).isEmpty())
        assertEquals(listOf("5", "6"), tagsIn("@Sam", listOf(ChatPerson("5", "Sam"), ChatPerson("6", "Sam"))))
    }

    @Test
    fun `what an older version of the app wrote down still opens`() {
        val old = """{"available":true,"outbox":[{"id":"a","chat":"team","body":"x","writtenAt":1}]}"""
        val c = Json.decodeFromString(ChatCache.serializer(), old)
        assertEquals(1, c.outbox.size)
        assertTrue(c.people.isEmpty() && c.outbox[0].tagged.isEmpty())
    }

    private fun source(path: String): String =
        listOf(File(path), File("../$path")).first { it.exists() }.readText()
}
