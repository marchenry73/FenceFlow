package com.fenceestimator.app.ui.employees

import com.fenceestimator.app.cloud.AssignmentKind
import com.fenceestimator.app.cloud.CompanyLogin
import com.fenceestimator.app.cloud.Departure
import com.fenceestimator.app.cloud.Departures
import com.fenceestimator.app.cloud.LEAVE_REASONS
import com.fenceestimator.app.cloud.LEAVE_STEPS
import com.fenceestimator.app.cloud.JobAssignment
import com.fenceestimator.app.cloud.cloudJson
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import java.io.File
import kotlinx.serialization.encodeToString
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LettingSomebodyGoTest {
    private val me = CompanyLogin("me", "Olive", "MANAGER", isMe = true)
    private val boss = CompanyLogin("boss", "Bo", "OWNER")
    private val cal = CompanyLogin("cal", "Cal", "CREW")
    private val dee = CompanyLogin("dee", "Dee", "CREW")
    private val all = listOf(me, boss, cal, dee)

    @Test
    fun `the linked login is the one offered`() {
        assertEquals(cal, Departures.loginFor("e1", mapOf("e1" to "cal", "e2" to "dee"), all))
        assertNull(Departures.loginFor("e3", mapOf("e1" to "cal"), all))
    }

    @Test
    fun `nobody is offered their own login or an owner's`() {
        assertNull(Departures.loginFor("e1", mapOf("e1" to "me"), all))
        assertNull(Departures.loginFor("e1", mapOf("e1" to "boss"), all))
        assertEquals(listOf(cal, dee), Departures.choices(all))
    }

    @Test
    fun `an unknown login is asked about, without anybody else's in the list`() {
        assertEquals(listOf(dee), Departures.unlinked("e2", mapOf("e1" to "cal"), all))
        assertTrue("linked already: never a list of other people", Departures.unlinked("e1", mapOf("e1" to "gone"), all).isEmpty())
    }

    @Test
    fun `the record is sent whole, so a cleared tick is cleared on the server`() {
        val sent = cloudJson.encodeToString(Departure(companyId = "c", employeeSyncId = "e"))
        assertTrue(sent, "\"done\":[]" in sent && "\"note\":\"\"" in sent)
    }

    @Test
    fun `the server accepts every reason the phone offers`() {
        val sql = listOf(File("../supabase_r99_letting_somebody_go.sql"), File("supabase_r99_letting_somebody_go.sql"))
            .first { it.exists() }.readText()
        LEAVE_REASONS.forEach { assertTrue(it, "'$it'" in sql) }
        assertEquals(LEAVE_REASONS.size, LEAVE_REASONS.map(::leaveReason).toSet().size)
        assertEquals(LEAVE_STEPS.size, LEAVE_STEPS.map(::leaveStep).toSet().size)
    }

    private fun code(path: String) =
        listOf(File("src/main/java/com/fenceestimator/app"), File("app/src/main/java/com/fenceestimator/app"))
            .first { it.isDirectory }.resolve(path).readText()

    @Test
    fun `only unfinished jobs where they are extra crew are given up`() {
        fun at(id: String, job: String, kind: AssignmentKind = AssignmentKind.CREW, who: String = "e-cal", ended: Long? = null) =
            JobAssignment(id, job, who, kind, null, null, ended)
        val jobs = listOf(Job(syncId = "open", customerName = "A", status = JobStatus.ACCEPTED), Job(syncId = "done", customerName = "B", status = JobStatus.COMPLETED))
        val all = listOf(at("1", "open"), at("2", "done"), at("3", "open", AssignmentKind.ACCESS), at("4", "open", who = "e-dee"), at("5", "open", ended = 1L), at("6", "gone"))
        assertEquals(listOf("1"), extraPlacesOf("e-cal", all, jobs).map { it.id })
    }

    @Test
    fun `the login ends before anything else is changed`() {
        val finish = code("ui/employees/LeavingScreen.kt").substringAfter("fun finish(")
        val at = listOf("Departures.endLogin(", "repository.deactivateEmployee(", "JobAccess.endAssignment(", "Departures.save(").map { finish.indexOf(it) }
        assertTrue(at.toString(), at.all { it >= 0 } && at == at.sorted())
    }

    @Test
    fun `a profile with no company is a removed person, not a question to retry`() {
        // It used to match no branch, and the phone kept the company it remembered.
        val s = code("cloud/SessionManager.kt")
        assertTrue("} else if (read == ProfileRead.NO_COMPANY || read == ProfileRead.FOUND) {" in s && "removal = removal" in s)
        assertTrue("LoginEndedScreen(" in code("MainActivity.kt"))
    }
}
