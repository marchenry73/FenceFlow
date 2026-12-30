package com.fenceestimator.app.ui.account

import com.fenceestimator.app.R
import com.fenceestimator.app.ui.components.UiMessage
import com.fenceestimator.app.ui.components.UiMessageException
import io.github.jan.supabase.exceptions.RestException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The phone's sign-up and business-setup rules: a new account's password as
 * long as the office asks, "check your email" instead of "Account created"
 * when nobody was signed in, a mistyped team code in words, and never the
 * request dump (access token included) under the setup buttons.
 */
class SignUpRulesTest {

    @Test
    fun `a new account needs 8 characters, signing in still takes 6`() {
        assertFalse(SignUpRules.canSubmit(false, "a@b.co", "123456", isSignUp = true))
        assertFalse(SignUpRules.canSubmit(false, "a@b.co", "1234567", isSignUp = true))
        assertTrue(SignUpRules.canSubmit(false, "a@b.co", "12345678", isSignUp = true))
        assertTrue(SignUpRules.canSubmit(false, "a@b.co", "123456", isSignUp = false))
        assertFalse(SignUpRules.canSubmit(true, "a@b.co", "12345678", isSignUp = true))
        assertFalse(SignUpRules.canSubmit(false, " ", "12345678", isSignUp = true))
    }

    @Test
    fun `the short-password line shows only while signing up with something typed`() {
        assertFalse(SignUpRules.passwordTooShort("", isSignUp = true))
        assertTrue(SignUpRules.passwordTooShort("abc", isSignUp = true))
        assertFalse(SignUpRules.passwordTooShort("abcdefgh", isSignUp = true))
        assertFalse(SignUpRules.passwordTooShort("abc", isSignUp = false))
    }

    @Test
    fun `a sign-up that did not sign in says to open the email, with the address`() {
        assertNull(SignUpRules.signUpNotice(signedIn = true, email = "a@b.co"))
        assertEquals(
            UiMessage(R.string.vm_account_check_email, listOf("a@b.co")),
            SignUpRules.signUpNotice(signedIn = false, email = "  a@b.co ")
        )
    }

    @Test
    fun `a team code must be uuid-shaped, spaces around it forgiven`() {
        val code = "3f2b8c1e-7a4d-4e2f-9b6a-1c2d3e4f5a6b"
        assertEquals(code, SignUpRules.teamCodeIn(code))
        assertEquals(code, SignUpRules.teamCodeIn(" 3F2B8C1E-7A4D-4E2F-9B6A-1C2D3E4F5A6B\n"))
        assertNull(SignUpRules.teamCodeIn("NORTHWIND"))
        assertNull(SignUpRules.teamCodeIn("3f2b8c1e-7a4d-4e2f-9b6a-1c2d3e4f5a6"))
        assertNull(SignUpRules.teamCodeIn(code + "7"))
        assertNull(SignUpRules.teamCodeIn("3f2b8c1e7a4d4e2f9b6a1c2d3e4f5a6b"))
    }

    @Test
    fun `the whole invitation pasted in still joins, unless it names two teams`() {
        val code = "3f2b8c1e-7a4d-4e2f-9b6a-1c2d3e4f5a6b"
        assertEquals(code, SignUpRules.teamCodeIn("Join us! Your team code: $code.\nSee you Monday"))
        assertEquals("said twice is still one", code, SignUpRules.teamCodeIn("$code\n(${code.uppercase()})"))
        assertNull(SignUpRules.teamCodeIn("$code or 11111111-7a4d-4e2f-9b6a-1c2d3e4f5a6b"))
        val vm = java.io.File("src/main/java/com/fenceestimator/app/ui/account/AccountViewModel.kt").readText()
        assertTrue("SupabaseModule.joinCompany(code, " in vm)
    }

    @Test
    fun `what was typed into the setup card outlives turning the phone`() {
        val card = java.io.File("src/main/java/com/fenceestimator/app/ui/account/AccountScreen.kt").readText()
            .substringAfter("private fun CompanySetupSection(").substringBefore("Card(")
        assertEquals(7, Regex("by rememberSaveable \\{").findAll(card).count())
        assertFalse("by remember {" in card)
    }

    @Test
    fun `the database's uuid refusal is read as a mistyped team code`() {
        val wrapped = RuntimeException(
            "outer",
            RestException("invalid input syntax for type uuid: \"abc\"", null, 400, "x")
        )
        assertTrue(SignUpRules.isMistypedTeamCode(wrapped))
        assertFalse(SignUpRules.isMistypedTeamCode(RuntimeException("Your plan is full")))
    }

    @Test
    fun `a server refusal shows its own sentence and never the request or the token`() {
        val token = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJl"
        // As postgrest-kt builds it for a plpgsql `raise exception`: the
        // sentence in `error`, no detail, the request dump in the message.
        val error = RestException(
            "That business code is not valid.",
            null,
            400,
            "That business code is not valid.\nURL: https://example.supabase.co/rest/v1/rpc/join_company\n" +
                "Headers: [Authorization=[Bearer $token]]"
        )
        // What the screen used to print.
        assertTrue(error.message!!.contains(token))
        val shown = SignUpRules.failureMessage(error)
        assertEquals(R.string.vm_failed_with, shown.textRes)
        val text = shown.args.single() as String
        assertEquals("That business code is not valid.", text)
        assertFalse(text.contains(token))
        assertFalse(text.contains("URL:"))
    }

    @Test
    fun `a sign-up the auth server refuses is one plain sentence, never its machine code`() {
        // The auth client's shape: a code where a database has a sentence.
        val refused = RestException(
            "over_email_send_rate_limit", "Auth API error: over_email_send_rate_limit", 429,
            "email rate limit exceeded\nURL: https://example.supabase.co/auth/v1/signup"
        )
        // What the form printed before: the code, twice.
        assertTrue((SignUpRules.failureMessage(refused).args.single() as String).contains("over_email_send_rate_limit"))
        assertEquals(UiMessage(R.string.vm_sign_up_failed), SignUpRules.signUpFailure(refused).ui)
        assertEquals(
            UiMessage(R.string.vm_no_signal_try_again),
            SignUpRules.signUpFailure(java.net.UnknownHostException("Unable to resolve host")).ui
        )
        val ours = UiMessageException(UiMessage(R.string.acct_password_min_sign_up))
        assertEquals(ours.ui, SignUpRules.signUpFailure(ours).ui)
    }

    @Test
    fun `a setup call waits for the one before it, whatever else frees the buttons`() {
        val vm = java.io.File("src/main/java/com/fenceestimator/app/ui/account/AccountViewModel.kt").readText()
        for (call in listOf("createCompany", "claimCompanySetup", "joinCompany")) {
            assertTrue(call, Regex("fun $call\\([^=]*\\) = setUp\\(").containsMatchIn(vm))
        }
        assertTrue("if (setupCallOut) return" in vm)
        assertTrue("whenDone = { setupCallOut = false }" in vm)
    }

    @Test
    fun `our own message passes through, no signal says so, nothing to say falls back`() {
        val ours = UiMessage(R.string.vm_team_code_not_valid)
        assertEquals(ours, SignUpRules.failureMessage(UiMessageException(ours)))
        assertEquals(
            UiMessage(R.string.vm_no_signal_try_again),
            SignUpRules.failureMessage(java.net.UnknownHostException("Unable to resolve host"))
        )
        assertEquals(
            UiMessage(R.string.vm_something_went_wrong),
            SignUpRules.failureMessage(IllegalStateException())
        )
    }
}
