package com.fenceestimator.app.ui.jobs

import com.fenceestimator.app.cloud.SessionState
import com.fenceestimator.app.cloud.UserRole
import com.fenceestimator.app.ui.nav.JobsBottomNav
import com.fenceestimator.app.ui.nav.JobsMoreEntry
import com.fenceestimator.app.ui.nav.JobsNavGates
import com.fenceestimator.app.ui.nav.TeamScreens
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * THE TEAM IN ONE PLACE (owner's ideas list, phone business 11).
 *
 * The crew roster (Crew & Employees: names, pay, payroll) was reachable only
 * from Settings, and logins and permissions (Who Can Do What) only from the
 * Account screen's signed-in card. Both are now rows of More, side by side,
 * and each screen links to the other -- each offered only to a login it will
 * open for, by one rule ([TeamScreens]) used in all four places.
 */
class TeamInOnePlaceTest {

    private fun srcRoot(): File =
        listOf(File("src/main/java/com/fenceestimator/app"), File("app/src/main/java/com/fenceestimator/app"))
            .firstOrNull { it.isDirectory }
            ?: error("could not locate sources from ${File(".").absolutePath}")

    private fun src(path: String): String = File(srcRoot(), path).readText().replace("\r\n", "\n")

    private fun code(text: String): String =
        text.replace(Regex("(?s)/\\*.*?\\*/"), "").replace(Regex("(?m)//.*$"), "")

    private val none = JobsNavGates(false, false, false, false, false, false)

    // ---- More ------------------------------------------------------------

    @Test
    fun `crew and access are More rows only for a login that may open them`() {
        assertFalse(JobsMoreEntry.CREW in JobsBottomNav.moreEntries(none))
        assertFalse(JobsMoreEntry.ACCESS in JobsBottomNav.moreEntries(none))
        // Every other permission at once still does not bring either row.
        val allButTeam = JobsNavGates(true, true, true, true, true, true, canUseMail = true, canApproveHours = true)
        assertFalse(JobsMoreEntry.CREW in JobsBottomNav.moreEntries(allButTeam))
        assertFalse(JobsMoreEntry.ACCESS in JobsBottomNav.moreEntries(allButTeam))

        assertEquals(
            listOf(JobsMoreEntry.CREW, JobsMoreEntry.SETTINGS),
            JobsBottomNav.moreEntries(none.copy(canOpenCrew = true))
        )
        assertEquals(
            listOf(JobsMoreEntry.ACCESS, JobsMoreEntry.SETTINGS),
            JobsBottomNav.moreEntries(none.copy(canManageAccess = true))
        )
        assertEquals("employees", JobsMoreEntry.CREW.route)
        assertEquals("access", JobsMoreEntry.ACCESS.route)
    }

    @Test
    fun `the two team rows sit side by side, after hours`() {
        val all = JobsNavGates(
            true, true, true, true, true, true,
            canUseMail = true, canApproveHours = true, canOpenCrew = true, canManageAccess = true
        )
        val entries = JobsBottomNav.moreEntries(all)
        val crew = entries.indexOf(JobsMoreEntry.CREW)
        assertEquals(crew + 1, entries.indexOf(JobsMoreEntry.ACCESS))
        assertEquals(entries.indexOf(JobsMoreEntry.HOURS) + 1, crew)
    }

    // ---- the rule --------------------------------------------------------

    @Test
    fun `crew needs pay and a plan with crew, as Settings asks`() {
        assertTrue(TeamScreens.mayOpenCrew(canSeePay = true, timeAndCrew = true))
        assertFalse(TeamScreens.mayOpenCrew(canSeePay = true, timeAndCrew = false))
        assertFalse(TeamScreens.mayOpenCrew(canSeePay = false, timeAndCrew = true))
    }

    @Test
    fun `access needs the permission and a signed-in login`() {
        assertTrue(TeamScreens.mayOpenAccess(canManageAccess = true, signedIn = true))
        assertFalse(TeamScreens.mayOpenAccess(canManageAccess = true, signedIn = false))
        assertFalse(TeamScreens.mayOpenAccess(canManageAccess = false, signedIn = true))
    }

    @Test
    fun `real sessions -- owner both, crew neither, demo neither, solo signed out only crew`() {
        val owner = SessionState(signedIn = true, role = UserRole.OWNER, accessKnown = true, guestKnown = true)
        assertTrue(TeamScreens.mayOpenCrew(owner.canSeePay, timeAndCrew = true))
        assertTrue(TeamScreens.mayOpenAccess(owner.canManageAccess, owner.signedIn))

        val crew = owner.copy(role = UserRole.CREW)
        assertFalse(TeamScreens.mayOpenCrew(crew.canSeePay, timeAndCrew = true))
        assertFalse(TeamScreens.mayOpenAccess(crew.canManageAccess, crew.signedIn))

        // Signed in, profile not read yet: nothing.
        val unread = owner.copy(accessKnown = false)
        assertFalse(TeamScreens.mayOpenCrew(unread.canSeePay, timeAndCrew = true))
        assertFalse(TeamScreens.mayOpenAccess(unread.canManageAccess, unread.signedIn))

        val demo = SessionState(signedIn = false, guestDemo = true, guestKnown = true)
        assertTrue(demo.isGuestDemo)
        assertFalse(TeamScreens.mayOpenCrew(demo.canSeePay, timeAndCrew = true))
        assertFalse(TeamScreens.mayOpenAccess(demo.canManageAccess, demo.signedIn))

        // Working alone before an account: every permission, but no team to
        // list -- the roster opens (as from Settings), Who Can Do What does not.
        val solo = SessionState(signedIn = false, guestDemo = false, guestKnown = true)
        assertTrue(solo.canManageAccess)
        assertTrue(TeamScreens.mayOpenCrew(solo.canSeePay, timeAndCrew = true))
        assertFalse(TeamScreens.mayOpenAccess(solo.canManageAccess, solo.signedIn))
    }

    // ---- the screens use the rule ----------------------------------------

    @Test
    fun `the jobs screen builds the two gates from the rule and the wired callbacks`() {
        val body = code(src("ui/jobs/JobsListScreen.kt")).replace(Regex("\\s+"), " ")
        assertTrue(
            "canOpenCrew = com.fenceestimator.app.ui.nav.TeamScreens.mayOpenCrew(session.canSeePay, ent.timeAndCrew) && onOpenCrew != null" in body
        )
        assertTrue(
            "canManageAccess = com.fenceestimator.app.ui.nav.TeamScreens.mayOpenAccess(session.canManageAccess, session.signedIn) && onOpenAccess != null" in body
        )
        assertTrue("JobsMoreEntry.CREW -> onOpenCrew ?: {}" in body)
        assertTrue("JobsMoreEntry.ACCESS -> onOpenAccess ?: {}" in body)
    }

    @Test
    fun `the app wires More and the two links, each link replacing its screen`() {
        val main = code(src("MainActivity.kt")).replace(Regex("\\s+"), " ")
        assertTrue("onOpenAccess = { navController.navigate(Routes.ACCESS) }" in main)
        assertTrue(
            "navController.navigate(Routes.EMPLOYEES) { popUpTo(Routes.ACCESS) { inclusive = true } }" in main
        )
        assertTrue(
            "navController.navigate(Routes.ACCESS) { popUpTo(Routes.EMPLOYEES) { inclusive = true } }" in main
        )
    }

    @Test
    fun `each team screen offers the other only by the rule`() {
        val employees = code(src("ui/employees/EmployeesScreen.kt"))
        assertTrue("TeamScreens.mayOpenAccess(session.canManageAccess, session.signedIn)" in employees)
        assertTrue("R.string.acct_who_can_do_what" in employees)
        val access = code(src("ui/account/AccessScreen.kt"))
        assertTrue("TeamScreens.mayOpenCrew(session.canSeePay, ent.timeAndCrew)" in access)
        assertTrue("R.string.emp_title" in access)
    }
}
