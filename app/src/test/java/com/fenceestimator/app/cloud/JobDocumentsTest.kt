package com.fenceestimator.app.cloud

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/** Where the office's documents are kept on a phone, and what is listed when there is no signal. */
class JobDocumentsTest {

    @get:Rule val folder = TemporaryFolder()

    private val id = "0123456789abcdef0123456789abcdef"
    private val path = "company/job/document/$id-Town_permit.pdf"

    private fun put(path: String, text: String = "x") =
        JobDocuments.placeOf(folder.root, path)!!.apply { parentFile!!.mkdirs(); writeText(text) }

    @Test
    fun `the name is the one it had in the office, also for the app that opens it`() {
        assertEquals("Town_permit.pdf", JobDocuments.nameOf(path))
        assertEquals("Town_permit.pdf", JobDocuments.placeOf(folder.root, path)!!.name)
        // Not ours to cut: no id in front.
        assertEquals("2026-plan.pdf", JobDocuments.nameOf("company/job/document/2026-plan.pdf"))
    }

    @Test
    fun `two documents with one name are two files`() {
        val other = path.replace(id, id.reversed())
        put(path, "one"); put(other, "two")
        assertEquals("one", JobDocuments.placeOf(folder.root, path)!!.readText())
        assertEquals(setOf(path, other), JobDocuments.here(folder.root, "company", "job").map { it.path }.toSet())
    }

    @Test
    fun `without a signal the phone lists what it has, this job's only`() {
        put(path, "four")
        put("company/job/document/plan.pdf")
        put("company/other/document/$id-secret.pdf")
        // A download that was cut off is not a document.
        File(JobDocuments.placeOf(folder.root, path)!!.path.replace("Town_permit", "Half") + ".part").writeText("ha")

        val here = JobDocuments.here(folder.root, "company", "job")
        assertEquals(listOf("company/job/document/plan.pdf", path), here.map { it.path })
        assertEquals(4L, here.last().size)
        assertEquals(emptyList<ChatFile>(), JobDocuments.here(folder.root, "company", "nothing"))
    }

    @Test
    fun `nothing is kept outside its folder`() {
        listOf(
            "company/job/photo/$id.jpg", "company/job/document", "company/job/document/", "company/job/document/a/b.pdf",
            "../../document/x.pdf", "company/../document/..", "company/job/document/.."
        ).forEach { assertNull(it, JobDocuments.placeOf(File(folder.root, "job_documents"), it)) }
    }

    @Test
    fun `an unanswered question is said, an empty job is not`() {
        assertFalse(JobDocuments.Listing(emptyList(), complete = true).worthShowing)
        assertTrue(JobDocuments.Listing(emptyList(), complete = false).worthShowing)
        assertTrue(JobDocuments.Listing(listOf(ChatFile(path)), complete = true).worthShowing)
    }

    @Test
    fun `it is the folder the office writes to, it may be opened, and it goes when the phone changes hands`() {
        fun source(p: String) = listOf(File(p), File("../$p")).first { it.exists() }.readText()
        assertTrue(source("website/js/lib/job-files.mjs").contains("\${root}document/\${pathName(item.id.replace(/-/g, ''), item.name)}"))
        assertTrue(source("app/src/main/res/xml/file_paths.xml").contains("path=\"${JobDocuments.DIR}/\""))
        assertTrue(source("app/src/main/java/com/fenceestimator/app/cloud/DataOwnership.kt").contains("JobDocuments.DIR"))
    }
}
