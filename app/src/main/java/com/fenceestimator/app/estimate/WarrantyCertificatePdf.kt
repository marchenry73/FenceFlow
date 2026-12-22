package com.fenceestimator.app.estimate

import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import java.io.ByteArrayOutputStream

/**
 * Puts a [WarrantyCertificate.Sheet] on one letter-size page, in the contract's
 * colours, and hands back the PDF's bytes (it goes straight onto a letter, so
 * no file is left behind). Not seen on a phone yet: the words are tested in
 * WarrantyCertificateTest, the drawing needs a look by eye.
 */
object WarrantyCertificatePdf {
    private const val PAGE_WIDTH = 612
    private const val PAGE_HEIGHT = 792
    private const val MARGIN = 64f

    fun render(sheet: WarrantyCertificate.Sheet): ByteArray {
        val document = PdfDocument()
        try {
            val page = document.startPage(PdfDocument.PageInfo.Builder(PAGE_WIDTH, PAGE_HEIGHT, 1).create())
            val canvas = page.canvas
            val navy = 0xFF1E2A3D.toInt()

            val frame = Paint().apply { style = Paint.Style.STROKE; strokeWidth = 2f; color = navy }
            canvas.drawRect(32f, 32f, PAGE_WIDTH - 32f, PAGE_HEIGHT - 32f, frame)
            canvas.drawRect(38f, 38f, PAGE_WIDTH - 38f, PAGE_HEIGHT - 38f, Paint(frame).apply { strokeWidth = 0.75f })

            val title = Paint().apply {
                textSize = 26f; typeface = Typeface.DEFAULT_BOLD; color = navy; textAlign = Paint.Align.CENTER; isAntiAlias = true
            }
            val label = Paint().apply { textSize = 10f; color = 0xFF666666.toInt(); isAntiAlias = true }
            val value = Paint().apply { textSize = 13f; typeface = Typeface.DEFAULT_BOLD; color = 0xFF000000.toInt(); isAntiAlias = true }
            val body = Paint().apply { textSize = 11.5f; color = 0xFF222222.toInt(); isAntiAlias = true }
            val rule = Paint().apply { color = 0xFFCCCCCC.toInt(); strokeWidth = 1f }

            val width = PAGE_WIDTH - 2 * MARGIN
            var y = MARGIN + 40f
            canvas.drawText(sheet.title, PAGE_WIDTH / 2f, y, title)
            y += 18f
            canvas.drawLine(MARGIN, y, PAGE_WIDTH - MARGIN, y, rule)
            y += 30f

            for ((name, text) in sheet.rows) {
                canvas.drawText(name.uppercase(), MARGIN, y, label)
                y += 17f
                for (line in wrap(text, value, width)) {
                    canvas.drawText(line, MARGIN, y, value)
                    y += 17f
                }
                y += 10f
            }
            y += 6f
            canvas.drawLine(MARGIN, y, PAGE_WIDTH - MARGIN, y, rule)
            y += 26f
            for (paragraph in sheet.paragraphs) {
                for (line in wrap(paragraph, body, width)) {
                    canvas.drawText(line, MARGIN, y, body)
                    y += 16f
                }
                y += 10f
            }
            document.finishPage(page)
            return ByteArrayOutputStream().also { document.writeTo(it) }.toByteArray()
        } finally {
            document.close()
        }
    }

    /** Whole words to a line; a word longer than the line is cut where the line ends. */
    private fun wrap(text: String, paint: Paint, width: Float): List<String> {
        val lines = mutableListOf<String>()
        var line = ""
        for (whole in text.split(' ').filter { it.isNotEmpty() }) {
            var word = whole
            while (paint.measureText(word) > width) {
                if (line.isNotEmpty()) { lines += line; line = "" }
                val fits = paint.breakText(word, true, width, null).coerceAtLeast(1)
                lines += word.substring(0, fits)
                word = word.substring(fits)
            }
            if (word.isEmpty()) continue
            val next = if (line.isEmpty()) word else "$line $word"
            if (paint.measureText(next) <= width) line = next
            else { lines += line; line = word }
        }
        if (line.isNotEmpty()) lines += line
        return lines
    }
}
