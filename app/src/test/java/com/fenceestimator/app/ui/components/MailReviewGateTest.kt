package com.fenceestimator.app.ui.components

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * NO BUTTON SENDS ON THE TAP, AND NOTHING SAYS "SENT" BUT A SEND.
 *
 * March, 13 Dec 2026: "I do not want it to close the app after sends an
 * email. I want it to say sent and then go to the previous page." Five
 * buttons that used to hand a draft to the phone's mail app now send from
 * FenceFlow itself, which creates two ways to be worse than before:
 *
 *  - SENDING ON THE TAP. The Gmail draft WAS the review step -- he saw the
 *    address, could change the wording, and pressed send himself. A converted
 *    button that fires the letter on the press would mean one mistap emails a
 *    customer, a supplier or an association with nothing to take back. So
 *    every send goes through [MailReviewDialog] and its Send button.
 *
 *  - SAYING SENT FOR A REQUEST. mail-send answers "sending" for a letter that
 *    MAY have gone, and refuses before sending at all. "Sent" is allowed in
 *    exactly one branch: the one where the provider took it.
 *
 * Both live inside composables, where no unit test can call them, so they are
 * read out of the source -- the idiom CrewAccessUiGatesTest established and
 * MoneyDialogGuardsTest extended. Every checker here is also run on the text
 * it replaced, or on a shape that would break it, which it must fail: a check
 * that cannot fail proves nothing.
 */
class MailReviewGateTest {

    /**
     * The five buttons that were converted, by the file each lives in.
     *
     * An exact list, pinned in both directions: a file dropped from the list
     * stops being defended, and a file that loses its dialog fails. The HOA
     * button in JobDetailBuildSections is deliberately NOT one of them -- see
     * the test that pins the one surviving mail-app handoff.
     */
    private val convertedFiles = listOf(
        "ui/feedback/FeedbackScreen.kt",
        "ui/jobs/JobBlockedSection.kt",
        "ui/jobs/JobDetailBuildSections.kt",
        "ui/jobs/JobDetailMoreSections.kt",
        "ui/jobs/JobDetailQuoteSections.kt",
    )

    // ---- nothing sends outside the review step -------------------------

    @Test
    fun `the only place that sends is the review dialog`() {
        // THE WHOLE GATE, in one assertion. If a screen could call
        // AppMailApi.send itself, every other check here is beside the point:
        // that screen's button would send on the tap.
        val senders = mainSources()
            .filter { (_, text) -> callsSend(text) }
            .map { (path, _) -> path }
            .sorted()
        assertEquals(
            "AppMailApi.send may only be called from the review dialog, so that " +
                "no button can send on the tap. Called from: $senders",
            listOf("ui/components/MailReviewDialog.kt"),
            senders
        )
    }

    @Test
    fun `the sender checker sees a screen that sends on the tap -- planted failure`() {
        // A converted button, written the obvious wrong way.
        val onTap = """
            OutlinedButton(
                onClick = {
                    scope.launch {
                        AppMailApi.send(to = job.email, subject = s, body = b)
                    }
                },
            ) { Text("Email") }
        """.trimIndent()
        assertTrue("a direct send must be seen", callsSend(onTap))

        // ...and a comment that merely names it must not count, or deleting
        // the real call would leave this green. The mistake MoneyDialogGuards
        // found the hard way.
        val commentOnly = """
            // the review dialog is what calls AppMailApi.send(...)
            OutlinedButton(onClick = { reviewing = true }) { Text("Email") }
        """.trimIndent()
        assertFalse("a comment naming the send is not a send", callsSend(commentOnly))
    }

    @Test
    fun `the review dialog sends only from its Send button`() {
        val dialog = src("ui/components/MailReviewDialog.kt")
        val confirm = block(dialog, "confirmButton = {")
        assertTrue(
            "the send must sit inside confirmButton, so a press is what sends it",
            callsSend(confirm)
        )
        // And nowhere else in the file: a LaunchedEffect or an init that sent
        // would send without the press while the button still looked like the
        // gate.
        assertEquals(
            "AppMailApi.send must be called exactly once, from the Send button",
            1,
            Regex("AppMailApi\\.send\\(").findAll(codeOf(dialog)).count()
        )
        assertFalse(
            "nothing may send from a LaunchedEffect",
            Regex("LaunchedEffect").containsMatchIn(codeOf(dialog))
        )
    }

    @Test
    fun `the Send-button checker fails a dialog that sends as it opens -- planted failure`() {
        val sendsOnOpen = """
            LaunchedEffect(Unit) { AppMailApi.send(to = to, subject = subject, body = body) }
            confirmButton = { Button(onClick = onDismiss) { Text("Close") } },
        """.trimIndent()
        assertFalse(
            "a dialog whose Send button does not send must not pass",
            callsSend(block(sendsOnOpen, "confirmButton = {"))
        )
        assertTrue(Regex("LaunchedEffect").containsMatchIn(codeOf(sendsOnOpen)))
    }

    // ---- "sent" is said in one branch only ------------------------------

    @Test
    fun `onSent runs only where the provider took the message`() {
        val dialog = codeOf(src("ui/components/MailReviewDialog.kt"))
        val sentBranch = branchFor(dialog, "is AppMailApi.Result.Sent ->")
        assertTrue(
            "the Sent branch must be the one that reports it: $sentBranch",
            "onSent(" in sentBranch
        )
        // Everything after the Sent branch -- Refused, Failed, and anything
        // added later -- must not report a send.
        val afterSent = dialog.substring(dialog.indexOf("is AppMailApi.Result.Refused ->"))
        assertFalse(
            "nothing but a confirmed send may call onSent: $afterSent",
            "onSent(" in afterSent
        )
        // Exactly one call in the whole file, so there is no second one
        // sitting outside the when at all.
        assertEquals(1, Regex("onSent\\(").findAll(dialog).count())
    }

    @Test
    fun `a failure must not close the dialog or move the screen`() {
        // He has to be able to press Send again without retyping the message,
        // which means the dialog stays, with the words still in it.
        val dialog = codeOf(src("ui/components/MailReviewDialog.kt"))
        val afterSent = dialog.substring(dialog.indexOf("is AppMailApi.Result.Refused ->"))
        assertFalse(
            "a refusal or failure must not dismiss the dialog: $afterSent",
            "onDismiss(" in afterSent
        )
        // It must say something, rather than failing in silence.
        assertTrue("a failure must set the shown problem", "problem = " in afterSent)
    }

    @Test
    fun `the onSent checker catches a dialog that reports every answer -- planted failure`() {
        // THE SHAPE BEING FORBIDDEN: a when whose branches all end the same
        // way, which is how "say sent and go back" turns into "go back and
        // say sent whatever happened".
        val reportsEverything = """
            when (result) {
                is AppMailApi.Result.Sent -> { onSent(body) }
                is AppMailApi.Result.Refused -> { onSent(body) }
                is AppMailApi.Result.Failed -> { onDismiss() }
            }
        """.trimIndent()
        val after = reportsEverything.substring(reportsEverything.indexOf("is AppMailApi.Result.Refused ->"))
        assertTrue("the planted dialog reports a refusal as sent", "onSent(" in after)
        assertTrue("the planted dialog closes on a failure", "onDismiss(" in after)
        // The real file must not look like that -- asserted above; here only
        // that the checker's own reading of the planted text is the one that
        // would turn it red.
        assertEquals(2, Regex("onSent\\(").findAll(reportsEverything).count())
    }

    // ---- the address refusal survived the move --------------------------

    @Test
    fun `a letter is refused before anything is sent when the address is not one address`() {
        // openEmailDraft refused, WITHOUT opening anything, anything that was
        // not one plausible address -- because lead-intake runs with
        // verify_jwt false and a stranger can write "her@example.com,
        // attacker@example.com" into jobs.email. The mail app's To line was
        // the last thing a person read before a quote reached the stranger.
        // Sending from the server removes that To line, so the same predicate
        // has to be asked at the funnel instead.
        val api = codeOf(src("cloud/AppMailApi.kt"))
        assertTrue(
            "AppMailApi must ask the same address question openEmailDraft asked",
            Regex("IntentHelpers\\.looksLikeOneAddress\\(\\s*to\\s*\\)").containsMatchIn(api)
        )
        // Before the post, not after it: a check that runs once the request
        // has gone refuses nothing.
        val gateAt = api.indexOf("looksLikeOneAddress")
        val postAt = api.indexOf("client.post(")
        assertTrue("the gate must come before the request", gateAt in 0 until postAt)
        // And a refusal must be its own answer, which no screen can confuse
        // with a send.
        assertTrue("NOT_ONE_ADDRESS must be a refusal, not a message", "NOT_ONE_ADDRESS" in api)
    }

    @Test
    fun `the address checker fails an api that does not ask -- planted failure`() {
        // AppMailApi without its gate: exactly what QuoteEmailApi's send
        // looks like, which could rely on the office having typed the address
        // itself.
        val ungated = """
            suspend fun send(to: String, subject: String, body: String): Result {
                if (to.isBlank()) return Result.Failed("No address.")
                val response = client.post("mail-send") { setBody(payload) }
            }
        """.trimIndent()
        assertFalse(
            Regex("IntentHelpers\\.looksLikeOneAddress\\(\\s*to\\s*\\)").containsMatchIn(ungated)
        )
        // ...and one that asks only AFTER sending must fail the ordering too.
        val tooLate = """
            val response = client.post("mail-send") { setBody(payload) }
            if (!IntentHelpers.looksLikeOneAddress(to)) return Result.Refused(Refusal.NOT_ONE_ADDRESS)
        """.trimIndent()
        val gateAt = tooLate.indexOf("looksLikeOneAddress")
        val postAt = tooLate.indexOf("client.post(")
        assertFalse("a gate after the request must not pass", gateAt in 0 until postAt)
    }

    // ---- every converted site has the step ------------------------------

    @Test
    fun `each converted screen opens the review dialog`() {
        val without = convertedFiles.filterNot { "MailReviewDialog(" in codeOf(src(it)) }
        assertTrue(
            "these converted screens have no review step left: $without",
            without.isEmpty()
        )
    }

    @Test
    fun `the mail-app handoff survives only on the HOA button`() {
        // ONE IS LEFT ON PURPOSE, and exactly one. March asked for it by name
        // on 6 Nov: "I want to have the choice to either open the app or send
        // the email, just incase customer already have their own email they
        // want to send it with." Its label says what it does
        // (jd_open_hoa_in_email_app), and the FenceFlow send for the same
        // letter sits directly beneath it. If a second one ever comes back,
        // this goes red and somebody reads this comment.
        val stillHandingOff = mainSources()
            .filter { (path, text) -> path != "ui/components/IntentHelpers.kt" && "openEmailDraft(" in codeOf(text) }
            .map { (path, _) -> path }
            .sorted()
        assertEquals(
            "the mail-app email handoff survives in exactly two places: the HOA " +
                "button, and the review dialog's after-a-refusal choice. Found: $stillHandingOff",
            listOf("ui/components/MailReviewDialog.kt", "ui/jobs/JobDetailBuildSections.kt"),
            stillHandingOff
        )
        val hoa = block(src("ui/jobs/JobDetailBuildSections.kt"), "internal fun HoaFields(")
        assertEquals(
            "and it is inside HoaFields, once",
            1,
            Regex("openEmailDraft\\(").findAll(codeOf(hoa)).count()
        )
    }

    @Test
    fun `the HOA packet is not sent on the tap either`() {
        // The from-FenceFlow HOA button predates this work and sent on the
        // press. There is no body to edit -- hoa-letter composes the packet
        // and attaches the drawing -- but the press must still be asked for.
        // The send itself runs in JobDetailViewModel (HoaLetterSender: the card
        // is a LazyColumn item and its own scope died with it); HoaFields
        // starts it through viewModel.sendHoaLetter, and only from there.
        val hoa = codeOf(block(src("ui/jobs/JobDetailBuildSections.kt"), "internal fun HoaFields("))
        val sendAt = hoa.indexOf("viewModel.sendHoaLetter(")
        assertTrue("HoaFields must still send the packet", sendAt > 0)
        // Two buttons since the customer's copy (HoaLetterSendTest): each one
        // opens the confirmation for its own address, neither sends.
        for (who in listOf("HOA", "CUSTOMER")) {
            val confirmAt = hoa.indexOf("hoaConfirming = HoaLetterApi.Recipient.$who")
            assertTrue("the $who button must open a confirmation rather than send", confirmAt > 0)
        }
        assertEquals("the packet is sent from one place only", 1, Regex("sendHoaLetter\\(").findAll(hoa).count())
        assertEquals("HoaFields never calls hoa-letter itself", 0, Regex("HoaLetterApi\\.send\\(").findAll(hoa).count())
        // The send must sit inside the confirmation's own button, not in the
        // one on the screen.
        val confirm = block(hoa, "confirmButton = {")
        assertTrue(
            "the HOA send must be behind the confirmation's Send: $confirm",
            "viewModel.sendHoaLetter(" in codeOf(confirm)
        )
        // And nothing else in the app reaches hoa-letter or starts a send.
        val callers = mainSources()
            .filter { (_, text) -> "HoaLetterApi.send(" in codeOf(text) || "sendHoaLetter(" in codeOf(text) }
            .map { (path, _) -> path }
            .sorted()
        assertEquals(listOf("ui/jobs/JobDetailBuildSections.kt", "ui/jobs/JobDetailViewModel.kt"), callers)
        assertEquals(
            "the view model calls hoa-letter once",
            1,
            Regex("HoaLetterApi\\.send\\(").findAll(codeOf(src("ui/jobs/JobDetailViewModel.kt"))).count()
        )
    }


    @Test
    fun `the after-a-refusal mail app choice cannot claim a send`() {
        // mail-send refuses a CREW account outright, and anyone without
        // SEE_MONEY with it. Four of the five converted letters are on
        // screens crew see, so the handoff is kept -- offered only once
        // something has already failed, and named so that leaving FenceFlow
        // is the thing being chosen.
        //
        // What it must never do is stamp or report. A draft tells this app
        // nothing, which is the whole reason these buttons could not say
        // "sent" before.
        val dialog = codeOf(src("ui/components/MailReviewDialog.kt"))
        // Everything the dialog draws once something has failed.
        val afterAFailure = block(dialog, "problem?.let {")
        assertTrue(
            "the handoff must be offered only after a failure",
            "IntentHelpers.openEmailDraft(" in afterAFailure
        )
        assertFalse(
            "nothing in the failure path may report a send: $afterAFailure",
            "onSent(" in afterAFailure
        )
        // Exactly once in the file, so a second, unconditional handoff cannot
        // appear somewhere a failure never happened.
        assertEquals(1, Regex("openEmailDraft\\(").findAll(dialog).count())
    }

    @Test
    fun `the handoff checker sees one that reports a send -- planted failure`() {
        // The shape being forbidden: a mail app opening and the screen
        // recording it as sent. That is the exact claim the old intent path
        // deliberately refused to make, and the reason these buttons never
        // stamped anything.
        val reportsTheDraft = """
            problem?.let {
                Text(it)
                OutlinedButton(onClick = {
                    if (IntentHelpers.openEmailDraft(context, to, subject, body)) onSent()
                }) { Text("Open in my email app") }
            }
        """.trimIndent()
        val afterAFailure = block(reportsTheDraft, "problem?.let {")
        assertTrue("a draft reported as a send must be seen", "onSent(" in afterAFailure)
    }

    // ---- reading the source ---------------------------------------------

    private fun mainBase(): File =
        listOf(
            File("src/main/java/com/fenceestimator/app"),
            File("app/src/main/java/com/fenceestimator/app"),
        ).firstOrNull { it.isDirectory }
            ?: error("could not locate sources from ${File(".").absolutePath}")

    /** Every Kotlin source of the app, by its path under the package root. */
    private fun mainSources(): List<Pair<String, String>> {
        val base = mainBase()
        val files = base.walkTopDown().filter { it.isFile && it.name.endsWith(".kt") }.toList()
        check(files.size > 50) { "only ${files.size} sources found under ${base.absolutePath}" }
        return files.map {
            base.toPath().relativize(it.toPath()).toString().replace('\\', '/') to
                it.readText().replace("\r\n", "\n")
        }
    }

    private fun src(rel: String): String =
        // Line endings follow the checkout (core.autocrlf), not the code.
        File(mainBase(), rel).readText().replace("\r\n", "\n")

    /** True when this text really calls the sender, comments not counting. */
    private fun callsSend(text: String): Boolean =
        Regex("AppMailApi\\.send\\(").containsMatchIn(codeOf(text))

    /** From [marker] to the brace that closes the one it opens. */
    private fun block(text: String, marker: String, from: Int = 0): String {
        val start = text.indexOf(marker, from)
        require(start >= 0) { "marker not found: $marker" }
        val open = text.indexOf('{', start)
        var depth = 0
        for (i in open until text.length) {
            when (text[i]) {
                '{' -> depth++
                '}' -> if (--depth == 0) return text.substring(start, i + 1)
            }
        }
        error("unbalanced after $marker")
    }

    /** One `is X -> { ... }` arm of a when, from its marker to its closing brace. */
    private fun branchFor(text: String, marker: String): String = block(text, marker)

    /** [text] with every `//` comment removed, string literals left alone. */
    private fun codeOf(text: String): String =
        text.split("\n").joinToString("\n") { withoutComments(it) }

    /**
     * [line] with any `//` comment removed, string literals left alone.
     *
     * The same helper MoneyDialogGuardsTest and SectionOrderMatchesEmission
     * Test use, and deliberately the same one: a second, subtly different
     * comment stripper is how the copies drift apart. String-aware because a
     * `//` inside a string literal is not a comment.
     */
    private fun withoutComments(line: String): String {
        var i = 0
        var inStr = false
        while (i < line.length) {
            val c = line[i]
            when {
                inStr && c == '\\' -> i++
                inStr && c == '"' -> inStr = false
                !inStr && c == '"' -> inStr = true
                !inStr && line.startsWith("//", i) -> return line.substring(0, i)
            }
            i++
        }
        return line
    }
}
