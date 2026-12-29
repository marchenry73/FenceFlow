package com.fenceestimator.app.data

import com.fenceestimator.app.cloud.FileSync
import com.fenceestimator.app.cloud.RealRestErrors
import com.fenceestimator.app.estimate.PdfExporter
import com.fenceestimator.app.estimate.SurveyPicture
import com.fenceestimator.app.ui.components.PhotoFiles
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.nio.file.Files
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The 28 Dec list of small faults on a phone in the field. */
class SmallFieldFaultsTest {

    private val dir: File = Files.createTempDirectory("field").toFile().apply { deleteOnExit() }

    private val shift = TimeEntry(jobId = 1, startedAt = 10_000)

    @Test
    fun `a phone whose clock was set back never ends a shift before it started`() {
        assertEquals(10_000, shift.punchAt(clock = 4_000))
        assertEquals(10_000, shift.punchAt(clock = 4_000, tap = 3_000))
        // Nor inside a break it already holds.
        assertEquals(12_000, shift.copy(breakStartedAt = 12_000).punchAt(clock = 11_000))
        assertEquals(13_000, shift.copy(breakStartedAt = 12_000, breakEndedAt = 13_000).punchAt(clock = 12_500))
    }

    @Test
    fun `an ordinary punch is the tap, or now`() {
        assertEquals(20_000, shift.punchAt(clock = 20_000))
        assertEquals(19_000, shift.punchAt(clock = 20_000, tap = 19_000))
        assertEquals("a tap from the future", 20_000, shift.punchAt(clock = 20_000, tap = 25_000))
    }

    @Test
    fun `a gallery photo that cannot be read leaves nothing behind`() {
        val file = File(dir, "a.jpg")
        assertNull(PhotoFiles.copyInto(file) { null })
        assertNull(PhotoFiles.copyInto(file) { throw SecurityException("no longer allowed") })
        assertNull("an empty file", PhotoFiles.copyInto(file) { ByteArray(0).inputStream() })
        val cutOff = object : InputStream() {
            var sent = 0
            override fun read(): Int = if (sent++ < 9_000) 1 else throw IOException("connection lost")
        }
        assertNull(PhotoFiles.copyInto(file) { cutOff })
        assertFalse("half a photo was left", file.exists())
        assertEquals(file.absolutePath, PhotoFiles.copyInto(file) { byteArrayOf(1, 2, 3).inputStream() })
        assertEquals(3, file.length())
    }

    @Test
    fun `a very large survey photo is read smaller, an ordinary one whole`() {
        assertEquals(1, SurveyPicture.sampleFor(4000, 3000))
        assertEquals(2, SurveyPicture.sampleFor(8160, 6120))
        assertEquals(4, SurveyPicture.sampleFor(16320, 12240))
        assertEquals("past what an Int holds", 32, SurveyPicture.sampleFor(100_000, 100_000))
        for ((w, h) in listOf(8160 to 6120, 16320 to 12240, 40_000 to 900)) {
            val s = SurveyPicture.sampleFor(w, h)
            assertTrue("${w}x$h", (w / s).toLong() * (h / s) <= SurveyPicture.MAX_PIXELS)
        }
    }

    @Test
    fun `a signature drawn on a tall pad stays inside its box, in proportion`() {
        val (w, h) = PdfExporter.signatureSize(600, 1200)
        assertEquals(110f, h, 0.01f)
        assertEquals(55f, w, 0.01f)
        assertEquals("a wide one is as before", 200f to 50f, PdfExporter.signatureSize(800, 200))
        PdfExporter.signatureSize(0, 0) // never a division by zero
    }

    @Test
    fun `a download gets its name only once it is whole`() {
        val place = File(dir, "photo.jpg")
        assertTrue(FileSync.writeWhole(place, byteArrayOf(4, 5)))
        assertArrayEquals(byteArrayOf(4, 5), place.readBytes())
        assertFalse(File(place.path + ".part").exists())
        val nowhere = File(File(dir, "missing"), "x.jpg")
        assertTrue(runCatching { FileSync.writeWhole(nowhere, byteArrayOf(1)) }.isFailure)
        assertFalse(nowhere.exists())
    }

    @Test
    fun `409 in a file's name is not the server saying it is already there`() {
        RealRestErrors().use { errors ->
            val refused = errors.of(403, "new row violates row-level security policy", rpc = "signature_1734094090_ab409c.png")
            assertTrue("the fixture must carry the digits", refused.message!!.contains("409"))
            assertFalse(FileSync.looksLikeAlreadyThere(refused))
            assertTrue(FileSync.looksLikeAlreadyThere(errors.of(409, "conflict")))
            assertTrue(FileSync.looksLikeAlreadyThere(errors.of(400, "Duplicate", "The resource already exists")))
            assertTrue(FileSync.looksLikeAlreadyThere(RuntimeException("upload", errors.of(400, "The resource already exists"))))
        }
        assertFalse(
            FileSync.looksLikeAlreadyThere(
                IOException("HTTP request to https://x.co/duplicate_409.png (POST) failed with message: timeout")
            )
        )
    }

    /** Turning the phone in the camera rebuilds the screen behind it. */
    @Test
    fun `the photo being taken survives the screen being rebuilt`() {
        val ui = listOf(File("src/main/java"), File("app/src/main/java")).first { it.isDirectory }
            .resolve("com/fenceestimator/app/ui")
        for (name in listOf("crew/CrewJobScreen.kt", "jobs/JobDetailBuildSections.kt", "inventory/InventoryScreen.kt")) {
            val src = File(ui, name).readText()
            assertTrue(name, "var pendingPath by rememberSaveable" in src)
            assertFalse(name, "NewPhotoTarget?>(null)" in src)
        }
    }
}
