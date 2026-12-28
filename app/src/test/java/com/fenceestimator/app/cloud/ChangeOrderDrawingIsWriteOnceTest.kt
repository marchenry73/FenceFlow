package com.fenceestimator.app.cloud

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * A signed change order's drawing is uploaded as a plain create, like the
 * quote signature and the final sign-off, so the server can hold it write-once
 * (r137) without refusing this phone's first upload of it.
 */
class ChangeOrderDrawingIsWriteOnceTest {

    @Test
    fun `the change-order folder is uploaded without upsert`() {
        assertTrue("change-order" in FileSync.WRITE_ONCE_KINDS)
        assertTrue("signature" in FileSync.WRITE_ONCE_KINDS)
        assertTrue("final-sign-off" in FileSync.WRITE_ONCE_KINDS)
    }

    @Test
    fun `the server's write-once folders are exactly the ones this phone never upserts`() {
        // The test task runs in the app module; the SQL sits at the repo root.
        val sql = listOf(File("../supabase_r137_signed_change_order_drawing_is_write_once.sql"),
            File("supabase_r137_signed_change_order_drawing_is_write_once.sql")).first { it.exists() }.readText()
        val using = sql.substringAfter("using (").substringBefore("with check")
        val folders = Regex("not in \\(([^)]*)\\)").find(using)!!.groupValues[1]
            .split(",").map { it.trim().trim('\'') }.toSet()
        assertEquals(FileSync.WRITE_ONCE_KINDS, folders)
    }

    @Test
    fun `every captured signature gets its own file name, so a plain create never meets an old one`() {
        val pad = listOf(File("src/main/java/com/fenceestimator/app/ui/components/SignaturePad.kt"),
            File("app/src/main/java/com/fenceestimator/app/ui/components/SignaturePad.kt")).first { it.exists() }.readText()
        assertTrue(pad.contains("\"signature_\${System.currentTimeMillis()}_\${UUID.randomUUID()}.png\""))
    }
}
