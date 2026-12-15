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

    @Test
    fun `the phone, the office and the server refuse the same kinds of file`() {
        fun kinds(path: String) = Regex("""apk\|[a-z0-9|]+""").find(source(path))!!.value.split("|").toSet()
        val server = kinds("supabase_r110_chat_like_texting.sql")
        assertEquals(server, kinds("app/src/main/java/com/fenceestimator/app/cloud/ChatFiles.kt"))
        assertEquals(server, kinds("website/js/lib/chat-files.mjs"))
        assertEquals(ChatFiles.Problem.KIND, ChatFiles.problemWith("Setup.EXE", 10))
        assertEquals(ChatFiles.Problem.BIG, ChatFiles.problemWith("a.zip", ChatFiles.MAX_BYTES + 1))
        assertEquals(ChatFiles.Problem.EMPTY, ChatFiles.problemWith("a.txt", 0))
        assertNull(ChatFiles.problemWith("Plan.pdf", ChatFiles.MAX_BYTES))
    }

    @Test
    fun `the phone and the office offer the same emoji`() {
        val office = Regex("'([^'\\s]+)'").findAll(
            Regex("export const QUICK = [\\s\\S]*?\\];\\s*export const MORE = [\\s\\S]*?\\];")
                .find(source("website/js/lib/crew-chat.mjs"))!!.value
        ).map { it.groupValues[1] }.toList()
        val phone = Regex("\"([^\"]+)\"").findAll(
            source("app/src/main/java/com/fenceestimator/app/ui/chat/ChatMessageMenu.kt")
                .substringAfter("QUICK_EMOJI =").substringBefore("/** What can be done")
        ).map { it.groupValues[1] }.toList()
        assertEquals(office, phone)
    }

    @Test
    fun `a file's name cannot lead out of its place`() {
        assertEquals("2-etc_pass_wd", ChatFiles.pathName(2, "../../etc/pass wd"))
        assertEquals("0-file", ChatFiles.pathName(0, "///"))
        val folder = File("build/chat-got")
        assertNull(ChatFiles.inside(folder, "../other.txt"))
        assertNull(ChatFiles.inside(folder, "a/../../other.txt"))
        assertNull(ChatFiles.inside(folder, ""))
        assertEquals("b.jpg", ChatFiles.inside(folder, "co/team/b.jpg")!!.name)
    }

    @Test
    fun `a change lands on the one message it is for`() {
        val c = ChatCache().withChat(job, listOf(said("a", "2026-12-12T10:00:00+00:00"), said("b", "2026-12-12T11:00:00+00:00")))
        val next = c.withChanged(c.messages[job]!![0].copy(reactions = mapOf("me" to "👍")))
        assertEquals(listOf("👍", null), next.messages[job]!!.map { it.reactions["me"] })
        assertEquals(c, c.withChanged(said("elsewhere", "2026-12-12T10:00:00+00:00")))
    }

    @Test
    fun `a muted chat is left out of the total unless it names the reader`() {
        val c = ChatCache(chats = listOf(ChatSummary(unread = 2, muted = true), ChatSummary(jobSyncId = job, unread = 3, muted = true, tagged = true)))
        assertEquals(3, c.unread)
    }

    @Test
    fun `only my own message can be edited, and only for fifteen minutes`() {
        val sent = CloudTime.parseMillis("2026-12-12T10:00:00+00:00")!!
        val m = said("a", "2026-12-12T10:00:00+00:00")
        assertTrue(canEdit(m, "cal", sent + 14 * 60_000))
        assertTrue(!canEdit(m, "cal", sent + 15 * 60_000))
        assertTrue(!canEdit(m, "dee", sent))
        assertTrue(!canEdit(m, null, sent))
        assertTrue(!canEdit(m.copy(deletedAt = "x"), "cal", sent))
    }

    @Test
    fun `seen is who has read as far as my last message`() {
        val m = said("a", "2026-12-12T10:00:00.5+00:00")
        val seen = listOf(ChatSeen("dee", "2026-12-12T10:00:00.5+00:00"), ChatSeen("sam", "2026-12-12T10:00:00+00:00"))
        assertEquals(listOf("dee"), seenBy(m, "cal", seen))
        assertTrue(seenBy(m, "dee", seen).isEmpty())
        assertTrue(seenBy(null, "cal", seen).isEmpty())
    }

    @Test
    fun `a message from a server without files opens, and so does one with everything`() {
        val old = Json.decodeFromString<ChatMessage>("""{"id":"a","body":"x","sent_at":"t"}""")
        assertTrue(old.files.isEmpty() && old.reactions.isEmpty() && old.deletedAt == null)
        val all = Json.decodeFromString<ChatMessage>("""{"id":"a","body":"","sent_at":"t","files":[{"path":"p","name":"n.jpg",
            "type":"image/jpeg","size":5,"w":3,"h":4,"ms":null}],"reactions":{"dee":"👍"},"reply_to":"b","edited_at":null,"deleted_at":null}""")
        assertEquals(ChatFiles.Kind.IMAGE, all.files[0].kind)
        assertEquals("b", all.replyTo)
    }

    @Test
    fun `a missing file is not waited for`() {
        assertEquals(SendFailure.REFUSED, classifySendFailure(java.io.FileNotFoundException("gone")))
        assertEquals(SendFailure.KEEP_TRYING, classifySendFailure(java.io.IOException("no signal")))
        assertEquals("1:05", ChatFiles.lengthText(65_400))
    }

    @Test
    fun `a file the server finds too big is given back, not tried for ever`() {
        assertEquals(SendFailure.REFUSED, sendFailureForStatus(413))
        assertEquals(SendFailure.REFUSED, sendFailureForStatus(415))
    }

    @Test
    fun `a file that will not go lets the messages behind it past`() {
        val big = waiting("big").copy(files = listOf(OutgoingFile("/x/a.mp4", "a.mp4", "video/mp4")))
        val box = listOf(waiting("no", refused = true), big, waiting("words"))
        assertEquals("big", nextToSend(box, emptySet())!!.id)
        assertTrue(othersMayStillGo(big))
        assertEquals("words", nextToSend(box, setOf("big"))!!.id)
        assertTrue("no signal: the rest waits", !othersMayStillGo(waiting("words")))
        assertNull(nextToSend(box, setOf("big", "words")))
        val flush = source("app/src/main/java/com/fenceestimator/app/cloud/CrewChat.kt").substringAfter("private suspend fun flush()")
        assertTrue(flush.substringBefore("private suspend fun markRead").contains("if (!othersMayStillGo(next)) return@withLock"))
    }

    @Test
    fun `a full page keeps what was already loaded from further back`() {
        val c = ChatCache().withChat(job, listOf(
            said("far", "2026-12-12T08:00:00+00:00"), said("gone", "2026-12-12T10:30:00+00:00"), said("b", "2026-12-12T10:00:00+00:00")))
        val page = listOf(said("c", "2026-12-12T11:00:00+00:00"), said("b", "2026-12-12T10:00:00+00:00"))
        // Inside the page's reach the server's answer stands; before it, nothing was said.
        assertEquals(listOf("far", "b", "c"), c.withFullPage(job, page).messages[job]!!.map { it.id })
        assertEquals(c, c.withFullPage(job, emptyList()))
    }

    @Test
    fun `words being written are kept per chat, and the words of an edit are not`() {
        val screen = source("app/src/main/java/com/fenceestimator/app/ui/chat/ChatScreens.kt")
        assertTrue(screen.contains("{ mutableStateOf(kept()) }"))
        assertTrue(screen.contains("if (editing == null) chat.keepWords(chatKey, draft.text)"))
        val chat = source("app/src/main/java/com/fenceestimator/app/cloud/CrewChat.kt")
        assertTrue("another person signing in must not see them", chat.contains("drafts.value = emptyMap()\n                    words.clear()"))
    }

    @Test
    fun `a web address ends where the sentence does`() {
        val text = "see https://a.b/c?d=1. Or (http://x.y)"
        assertEquals(listOf("https://a.b/c?d=1", "http://x.y"), com.fenceestimator.app.ui.chat.linksIn(text).map { text.substring(it) })
    }

    private fun source(path: String): String =
        listOf(File(path), File("../$path")).first { it.exists() }.readText()
}
