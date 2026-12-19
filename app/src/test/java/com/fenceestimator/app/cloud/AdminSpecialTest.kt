package com.fenceestimator.app.cloud

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The phone's staff console: a special on a company's plan (admin-special) and
 * Remove (admin_remove_company), as the website's console has them.
 */
class AdminSpecialTest {

    @Test
    fun `what is typed is checked before anything is sent`() {
        assertEquals(AdminSpecial.Typed.Ok(AdminSpecial.Ask(50.0, 1)), AdminSpecial.typed("50", "1"))
        assertEquals(AdminSpecial.Typed.Ok(AdminSpecial.Ask(99.5, 3)), AdminSpecial.typed("$99.50", " 3 "))
        assertEquals(AdminSpecial.Typed.Ok(AdminSpecial.Ask(0.0, 1)), AdminSpecial.typed("0", "1"))
        // A blank box is not $0: that would be a free month nobody meant.
        assertEquals(AdminSpecial.Typed.BadPrice, AdminSpecial.typed("", "1"))
        assertEquals(AdminSpecial.Typed.BadPrice, AdminSpecial.typed("  ", "1"))
        assertEquals(AdminSpecial.Typed.BadPrice, AdminSpecial.typed("fifty", "1"))
        assertEquals(AdminSpecial.Typed.BadPrice, AdminSpecial.typed("-5", "1"))
        assertEquals(AdminSpecial.Typed.BadPrice, AdminSpecial.typed("1e5", "1"))
        assertEquals(AdminSpecial.Typed.BadMonths, AdminSpecial.typed("50", ""))
        assertEquals(AdminSpecial.Typed.BadMonths, AdminSpecial.typed("50", "0"))
        assertEquals(AdminSpecial.Typed.BadMonths, AdminSpecial.typed("50", "25"))
        assertEquals(AdminSpecial.Typed.Ok(AdminSpecial.Ask(50.0, 24)), AdminSpecial.typed("50", "24"))
    }

    @Test
    fun `an applied special is read with its figures and its note`() {
        val body = """{"state":"applied","noted":true,"was":199,"now":50,"months":1,"reverts_to":199}"""
        val a = AdminSpecial.read(200, body) as AdminSpecial.Outcome.Applied
        assertEquals(AdminSpecial.Outcome.Applied(50.0, 1, 199.0, true), a)
        assertEquals("Acme Fence pays $50.00 a month for 1 month, then back to $199.00.", AdminSpecial.doneLine("Acme Fence", a))

        val unnoted = AdminSpecial.read(200, """{"state":"applied","noted":false,"now":99,"months":3,"reverts_to":1299}""")
            as AdminSpecial.Outcome.Applied
        assertEquals(
            "Acme Fence pays $99.00 a month for 3 months, then back to $1,299.00. " +
                "The note about it could not be saved on the company, so write it down there.",
            AdminSpecial.doneLine("Acme Fence", unnoted)
        )
        // A function from before the note says nothing about it: not a warning.
        val older = AdminSpecial.read(200, """{"state":"applied","now":50,"months":1,"reverts_to":199}""")
            as AdminSpecial.Outcome.Applied
        assertNull(older.noted)
        assertTrue(!AdminSpecial.doneLine("", older).contains("note"))
        assertTrue(AdminSpecial.doneLine("", older).startsWith("This company pays"))
    }

    @Test
    fun `a refusal carries the function's own sentence, and nothing else reads as done`() {
        assertEquals(
            AdminSpecial.Outcome.Refused("They pay $40.00 a month now, so $50.00 is not a reduction."),
            AdminSpecial.read(409, """{"error":"not_a_discount","message":"They pay $40.00 a month now, so $50.00 is not a reduction."}""")
        )
        assertEquals(
            AdminSpecial.Outcome.Refused("Your card was declined."),
            AdminSpecial.read(502, """{"error":"stripe_refused","message":"Your card was declined."}""")
        )
        assertEquals(AdminSpecial.Outcome.Refused("no such company"), AdminSpecial.read(404, """{"error":"no such company"}"""))
        val unauth = AdminSpecial.read(401, """{"error":"unauthorized"}""") as AdminSpecial.Outcome.Refused
        assertTrue(unauth.said!!.contains("authenticator"))
        assertEquals(AdminSpecial.Outcome.Refused(null), AdminSpecial.read(400, """{"error":"bad request"}"""))
        assertEquals(AdminSpecial.Outcome.Refused(null), AdminSpecial.read(502, "<html>Bad gateway</html>"))
        assertEquals(AdminSpecial.Outcome.Refused(null), AdminSpecial.read(200, ""))
        // A 2xx that is not an applied special, or lacks its figures, is not done.
        assertEquals(AdminSpecial.Outcome.Refused(null), AdminSpecial.read(200, """{"state":"removed"}"""))
        assertEquals(AdminSpecial.Outcome.Refused(null), AdminSpecial.read(200, """{"state":"applied","now":50}"""))
        // An applied body under an error status is not taken as done either.
        assertTrue(AdminSpecial.read(500, """{"state":"applied","now":50,"months":1,"reverts_to":199}""") is AdminSpecial.Outcome.Refused)
    }

    private fun source(vararg candidates: String): String =
        candidates.map(::File).firstOrNull { it.isFile }?.readText()
            ?: error("none of ${candidates.toList()} found")

    @Test
    fun `the phone sends the fields the function reads, and calls the console's remove`() {
        val repo = source(
            "src/main/java/com/fenceestimator/app/cloud/AdminRepository.kt",
            "app/src/main/java/com/fenceestimator/app/cloud/AdminRepository.kt",
        )
        val fn = source("../supabase/functions/admin-special/index.ts", "supabase/functions/admin-special/index.ts")
        assertTrue(repo.contains("/functions/v1/admin-special"))
        for (field in listOf("company_id", "special_price", "months")) {
            assertTrue("function reads $field", fn.contains("body.$field"))
            assertTrue("phone sends $field", repo.contains("put(\"$field\""))
        }
        for (key in listOf("state: \"applied\"", "noted", "now: specialPrice", "months,", "reverts_to:")) {
            assertTrue("function answers $key", fn.contains(key))
        }
        assertTrue(repo.contains("\"admin_remove_company\""))
    }

    @Test
    fun `Remove is never offered on your own company, and asks first`() {
        val screen = source(
            "src/main/java/com/fenceestimator/app/ui/admin/AdminScreen.kt",
            "app/src/main/java/com/fenceestimator/app/ui/admin/AdminScreen.kt",
        )
        val offer = screen.indexOf("pending = c to AdminAction.Remove")
        assertTrue(offer > 0)
        val guard = screen.lastIndexOf("if (c.id != ownCompany) OutlinedButton(", offer)
        assertTrue("guarded by the own-company check", guard > 0 && offer - guard < 300)
        // Only from the confirm dialog's Remove, never straight from a button.
        assertEquals(1, Regex("""AdminRepository\.removeCompany\(""").findAll(screen).count())
        val call = screen.indexOf("AdminRepository.removeCompany(")
        assertTrue(screen.lastIndexOf("AdminAction.Remove ->", call) > screen.indexOf("pending?.let"))
    }
}
