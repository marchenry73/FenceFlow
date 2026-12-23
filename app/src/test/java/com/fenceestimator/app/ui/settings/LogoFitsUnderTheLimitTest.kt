package com.fenceestimator.app.ui.settings

import com.fenceestimator.app.cloud.CompanyLogo
import com.fenceestimator.app.ui.settings.LogoCrop.Encoding
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A logo picked on the phone always reaches the bucket under its 2 MB.
 *
 * The crop dialog made a 1024-pixel PNG and the upload refused anything over
 * 2 MB with "save it smaller", about a file the phone had made itself. A
 * photographed sign at 1024 pixels is about 3 MB as PNG. These pin the steps
 * tried instead, with a fake encoder standing in for Android's.
 */
class LogoFitsUnderTheLimitTest {

    private val limit = CompanyLogo.MAX_BYTES

    @Test
    fun `a transparent logo is only ever PNG, getting smaller`() {
        val steps = LogoCrop.encodings(sourceLongSide = 2048, opaque = false)
        assertEquals(
            listOf(
                Encoding(1024, false), Encoding(768, false), Encoding(512, false),
                Encoding(384, false), Encoding(256, false),
            ),
            steps,
        )
    }

    @Test
    fun `a solid logo tries PNG at full size, then JPEG at full size before shrinking`() {
        val steps = LogoCrop.encodings(sourceLongSide = 2048, opaque = true)
        assertEquals(Encoding(1024, false), steps[0])
        assertEquals(Encoding(1024, true), steps[1])
        assertEquals(listOf(768, 512, 384, 256), steps.drop(2).map { it.longSide })
        assertTrue(steps.drop(1).all { it.jpeg })
    }

    @Test
    fun `the first step is the one used before, so a logo that fitted is saved exactly as before`() {
        for (opaque in listOf(true, false)) {
            assertEquals(Encoding(1024, false), LogoCrop.encodings(1500, opaque).first())
        }
    }

    @Test
    fun `nothing is enlarged and no size is tried twice`() {
        val steps = LogoCrop.encodings(sourceLongSide = 600, opaque = false)
        assertEquals(listOf(600, 512, 384, 256), steps.map { it.longSide })
        val tiny = LogoCrop.encodings(sourceLongSide = 90, opaque = true)
        assertEquals(listOf(Encoding(90, false), Encoding(90, true)), tiny)
        // A nonsense size is never a zero-pixel image.
        assertTrue(LogoCrop.encodings(0, opaque = false).all { it.longSide >= 1 })
    }

    @Test
    fun `a photographed logo too big as PNG is saved as JPEG at full size`() {
        val steps = LogoCrop.encodings(2048, opaque = true)
        val tried = mutableListOf<Encoding>()
        val got = LogoCrop.firstThatFits(steps, limit) { step ->
            tried += step
            // PNG of a photo at 1024: 3 MB. JPEG at 1024: 400 KB.
            ByteArray(if (step.jpeg) 400_000 else 3_000_000)
        }!!
        assertEquals(Encoding(1024, true), got.first)
        assertEquals("image/jpeg", got.first.mimeType)
        assertEquals(2, tried.size)
    }

    @Test
    fun `a transparent logo too big at 1024 is saved smaller, still PNG`() {
        val steps = LogoCrop.encodings(2048, opaque = false)
        val got = LogoCrop.firstThatFits(steps, limit) { step ->
            // Bytes roughly with the area: 3 MB at 1024, 1.7 MB at 768.
            ByteArray((3_000_000L * step.longSide * step.longSide / (1024L * 1024L)).toInt())
        }!!
        assertEquals(Encoding(768, false), got.first)
        assertEquals("image/png", got.first.mimeType)
        assertTrue(got.second.size <= limit)
    }

    @Test
    fun `exactly the limit fits, one byte over does not`() {
        val steps = listOf(Encoding(1024, false), Encoding(768, false))
        assertEquals(Encoding(1024, false), LogoCrop.firstThatFits(steps, limit) { ByteArray(limit) }!!.first)
        val got = LogoCrop.firstThatFits(steps, limit) { s ->
            ByteArray(if (s.longSide == 1024) limit + 1 else 10)
        }!!
        assertEquals(Encoding(768, false), got.first)
    }

    @Test
    fun `a step that fails to encode is skipped`() {
        val steps = LogoCrop.encodings(2048, opaque = false)
        val got = LogoCrop.firstThatFits(steps, limit) { s ->
            when (s.longSide) {
                1024 -> null
                768 -> ByteArray(0)
                else -> ByteArray(5_000)
            }
        }!!
        assertEquals(Encoding(512, false), got.first)
    }

    @Test
    fun `when nothing fits the smallest is answered, so the upload can say why`() {
        val steps = LogoCrop.encodings(2048, opaque = false)
        val got = LogoCrop.firstThatFits(steps, limit) { s -> ByteArray(limit + 1_000 + s.longSide) }!!
        assertEquals(256, got.first.longSide)
    }

    @Test
    fun `nothing at all when every step fails`() {
        assertNull(LogoCrop.firstThatFits(LogoCrop.encodings(2048, false), limit) { null })
    }
}
