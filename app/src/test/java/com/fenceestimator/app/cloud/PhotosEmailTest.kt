package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.JobPhoto
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.PhotoKind
import java.io.File
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The job's photos to the customer from the phone, by the office's rules (jobPhotosMailCompose). */
class PhotosEmailTest {

    private fun photo(id: String, kind: PhotoKind, at: Long, path: String = "/p/$id.jpg", removed: Long? = null) =
        JobPhoto(jobId = 1, syncId = id, kind = kind, filePath = path, takenAt = at, deletedAt = removed)

    private val words = PhotosEmail.Words(
        subject = "Photos of your fence from %1\$s",
        hello = "Hi %1\$s,",
        helloBlank = "Hello,",
        intro = "Here are the photos of your fence at %1\$s. They are attached to this email, so you can keep them.",
        introNoAddress = "Here are the photos of your fence. They are attached to this email, so you can keep them.",
        thanks = "Thank you for choosing %1\$s.",
        questions = "Questions? Just reply to this email, or call %1\$s at %2\$s.",
        questionsNoPhone = "Questions? Just reply to this email."
    )

    @Test fun `after photos start ticked, newest first, removed ones never offered, five at most`() {
        val photos = listOf(
            photo("b1", PhotoKind.BEFORE, 10),
            photo("gone", PhotoKind.AFTER, 99, removed = 5),
        ) + (1..7).map { photo("a$it", PhotoKind.AFTER, 20L + it) }
        val offered = PhotosEmail.offered(photos)
        assertFalse(offered.any { it.syncId == "gone" })
        assertEquals("a7", offered.first().syncId)
        assertEquals(listOf("a7", "a6", "a5", "a4", "a3"), PhotosEmail.firstTicked(offered))
    }

    @Test fun `a sixth tick is refused, unticking and re-ticking work`() {
        val five = listOf("1", "2", "3", "4", "5")
        assertNull(PhotosEmail.tick(five, "6", true))
        assertEquals(five, PhotosEmail.tick(five, "3", true))
        assertEquals(listOf("1", "2", "4", "5"), PhotosEmail.tick(five, "3", false))
        assertEquals(listOf("1", "6"), PhotosEmail.tick(listOf("1"), "6", true))
    }

    @Test fun `finishing the job reminds once, only on a real move into completed`() {
        assertTrue(PhotosEmail.remindsOnFinish(JobStatus.ACCEPTED, JobStatus.COMPLETED))
        assertTrue(PhotosEmail.remindsOnFinish(JobStatus.SENT, JobStatus.COMPLETED))
        assertFalse(PhotosEmail.remindsOnFinish(JobStatus.COMPLETED, JobStatus.COMPLETED))
        assertFalse(PhotosEmail.remindsOnFinish(null, JobStatus.COMPLETED))
        JobStatus.values().filter { it != JobStatus.COMPLETED }.forEach {
            assertFalse(PhotosEmail.remindsOnFinish(JobStatus.ACCEPTED, it))
        }
    }

    @Test fun `the reminder says when no after photo was taken`() {
        assertTrue(PhotosEmail.noAfterYet(listOf(photo("b", PhotoKind.BEFORE, 1))))
        assertTrue(PhotosEmail.firstTicked(listOf(photo("b", PhotoKind.BEFORE, 1))).isEmpty())
        assertFalse(PhotosEmail.noAfterYet(listOf(photo("b", PhotoKind.BEFORE, 1), photo("a", PhotoKind.AFTER, 2))))
    }

    @Test fun `only ids travel through the route`() {
        val ids = listOf("0b6c1c9e-1111-4a4a-9c9c-123456789abc", "a2")
        assertEquals(ids, PhotosEmail.decode(PhotosEmail.encode(ids)))
        assertEquals(listOf("ok-1"), PhotosEmail.decode("ok-1,,../etc,ok-1,a b"))
        assertEquals(5, PhotosEmail.decode("1,2,3,4,5,6,7").size)
        assertTrue(PhotosEmail.decode("").isEmpty())
    }

    @Test fun `the button needs mail, the customer's contact, a real login and a photo`() {
        assertTrue(PhotosEmail.offer(true, true, false, 1))
        assertFalse(PhotosEmail.offer(false, true, false, 1))
        assertFalse(PhotosEmail.offer(true, false, false, 1))
        assertFalse(PhotosEmail.offer(true, true, true, 1))
        assertFalse(PhotosEmail.offer(true, true, false, 0))
    }

    @Test fun `one good address or nothing`() {
        assertEquals(PhotosEmail.To.Ok("ann@example.com"), PhotosEmail.to(" Ann@Example.com "))
        assertEquals(PhotosEmail.To.None, PhotosEmail.to("  "))
        assertEquals(PhotosEmail.To.Bad, PhotosEmail.to("ann@"))
        assertEquals(PhotosEmail.To.Bad, PhotosEmail.to("a@example.com, b@example.com"))
    }

    @Test fun `the letter is the office's, and a stranger's link never reaches it`() {
        val l = PhotosEmail.letter(words, PhotosEmail.Facts("Acme Fence", "555-0100", "Ann http://evil.example/x", "12 Oak St www.bad.example"))
        assertEquals("Photos of your fence from Acme Fence", l.subject)
        assertEquals(
            listOf(
                "Hi Ann,", "",
                "Here are the photos of your fence at 12 Oak St. They are attached to this email, so you can keep them.", "",
                "Thank you for choosing Acme Fence.", "",
                "Questions? Just reply to this email, or call Acme Fence at 555-0100."
            ).joinToString("\n"),
            l.body
        )
        val blank = PhotosEmail.letter(words, PhotosEmail.Facts("Acme\nFence", "", "", ""))
        assertEquals("Photos of your fence from Acme Fence", blank.subject)
        assertTrue(blank.body.startsWith("Hello,\n\nHere are the photos of your fence. They"))
        assertTrue(blank.body.endsWith("Questions? Just reply to this email."))
    }

    private val bytes = ByteArray(10) { 1 }

    @Test fun `all ticked photos, in tick order, named as the office names them`() = runBlocking {
        val onJob = listOf(photo("a", PhotoKind.AFTER, 1), photo("b", PhotoKind.AFTER, 2, path = "/p/b.PNG"))
        val r = PhotosEmail.gather(listOf("b", "a"), onJob, "Acme") { PhotosEmail.Picture(bytes, it.filePath) }
        r as PhotosEmail.Ready.Ok
        assertEquals(listOf("photo-1.png", "photo-2.jpg"), r.files.map { it.name })
        assertEquals(listOf("image/png", "image/jpeg"), r.files.map { it.type })
    }

    @Test fun `never a letter with one photo fewer than was ticked`() = runBlocking {
        val onJob = listOf(photo("a", PhotoKind.AFTER, 1), photo("r", PhotoKind.AFTER, 2, removed = 3))
        val read: suspend (JobPhoto) -> PhotosEmail.Picture? = { PhotosEmail.Picture(bytes, it.filePath) }
        assertEquals(PhotosEmail.Ready.Gone, PhotosEmail.gather(listOf("a", "r"), onJob, "Acme", read))
        assertEquals(PhotosEmail.Ready.Gone, PhotosEmail.gather(listOf("a", "x"), onJob, "Acme", read))
        assertEquals(PhotosEmail.Ready.Gone, PhotosEmail.gather(emptyList(), onJob, "Acme", read))
        assertEquals(PhotosEmail.Ready.Unreadable, PhotosEmail.gather(listOf("a"), onJob, "Acme") { null })
        assertEquals(PhotosEmail.Ready.Unreadable, PhotosEmail.gather(listOf("a"), onJob, "Acme") { PhotosEmail.Picture(ByteArray(0), "x.jpg") })
        assertEquals(PhotosEmail.Ready.NoCompany, PhotosEmail.gather(listOf("a"), onJob, " ", read))
    }

    @Test fun `more than one email carries is refused`() = runBlocking {
        val onJob = (1..6).map { photo("p$it", PhotoKind.AFTER, it.toLong()) }
        val small: suspend (JobPhoto) -> PhotosEmail.Picture? = { PhotosEmail.Picture(bytes, it.filePath) }
        assertEquals(PhotosEmail.Ready.TooBig, PhotosEmail.gather(onJob.map { it.syncId }, onJob, "Acme", small))
        val big = ByteArray((MailText.MAX_FILES_BYTES / 2 + 1).toInt())
        assertEquals(
            PhotosEmail.Ready.TooBig,
            PhotosEmail.gather(listOf("p1", "p2"), onJob, "Acme") { PhotosEmail.Picture(big, it.filePath) }
        )
    }

    /** The phone's words are the office's (photos-email.mjs), in every language both have. */
    @Test fun `the strings match the office's letter`() {
        val js = listOf(File("../website"), File("website")).first { it.isDirectory }
            .resolve("js/lib/photos-email.mjs").readText()
        val res = listOf(File("src/main/res"), File("app/src/main/res")).first { it.isDirectory }
        for ((lang, dir) in listOf("en" to "values", "es" to "values-es", "fr" to "values-fr")) {
            val xml = File(res, "$dir/strings_photos_mail.xml").readText()
            fun str(name: String) = Regex("<string name=\"$name\">(.*?)</string>").find(xml)!!.groupValues[1].replace("\\'", "'")
            val block = js.substringAfter("  $lang: {").substringBefore("\n  },")
            fun office(key: String, arg: String) =
                Regex("$key: \\([ca]\\) => \\(?(?:a \\? )?`([^`]*)`").find(block)!!.groupValues[1].replace("\${$arg}", "%1\$s")
            assertEquals(lang, office("subject", "c"), str("photos_mail_subject"))
            assertEquals(lang, office("intro", "a"), str("photos_mail_intro"))
            assertEquals(lang, office("thanks", "c"), str("photos_mail_thanks"))
            val noAddress = Regex(": '([^']*)'\\)").find(block.substringAfter("intro:"))!!.groupValues[1]
            assertEquals(lang, noAddress, str("photos_mail_intro_no_address"))
        }
    }
}
