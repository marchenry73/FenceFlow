package com.fenceestimator.app.cloud

import com.fenceestimator.app.cloud.AdminRepository.AuditEntry
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

/** The staff screens' activity log, read fifty lines at a time. */
class ActivityLogPagesTest {
    private fun rows(ids: IntProgression) = ids.map { AuditEntry(id = it.toLong(), at = "2026-12-13T15:00:00Z") }

    @Test fun `a line pushed onto the next page is not shown twice`() {
        // Two lines were written after the first page was read.
        val all = AdminRepository.withOlder(rows(100 downTo 51), rows(52 downTo 3))
        assertEquals((100L downTo 3L).toList(), all.map { it.id })
    }

    @Test fun `pages are not cut by a time many lines share`() {
        val src = listOf("src/main/java", "app/src/main/java").map { File(it, "com/fenceestimator/app/cloud/AdminRepository.kt") }
            .first { it.exists() }.readText()
        assertFalse(src.contains("order(\"at\""))
        assertEquals(2, Regex("from\\(\"audit_log\"\\)").findAll(src).count())
        assertEquals(2, Regex("order\\(\"id\"").findAll(src).count())
    }
}
