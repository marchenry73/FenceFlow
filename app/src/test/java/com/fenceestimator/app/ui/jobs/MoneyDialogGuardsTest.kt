package com.fenceestimator.app.ui.jobs

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * The money a dialog is allowed to write down.
 *
 * Three separate ways a figure got onto the books without anybody deciding
 * it, all of them silent:
 *
 *  - **$0 expenses and $0 change orders.** `amountText.toDoubleOrNull() ?: 0.0`
 *    with no gate on the confirm button: a blank box, a half-typed "." or a
 *    stray letter all became a recorded zero. A $0 change order is worse than
 *    a missing one, because it is signed-for extra work that bills nothing.
 *    RefundControl in the same file already had the gate -- `enabled = amount
 *    > 0.0 && !tooMuch` -- so this is that gate, not a second invention.
 *
 *  - **Overpayments by typo.** Record Payment pre-fills the outstanding
 *    balance, which is right, and then accepted any figure typed over it with
 *    nothing said. A fat-fingered $39,916.85 against a $3,991.68 balance
 *    posts, and the job reads as overpaid by $35,925 -- which is then
 *    refundable. NOT BLOCKED, deliberately: a customer paying ahead is real.
 *    It now takes a second, explicit tap that states both figures.
 *
 *  - **NaN and Infinity in a line item.** The estimate's own dialog parsed
 *    with `toDoubleOrNull()`, whose grammar accepts "NaN", "Infinity" and
 *    "1e999" (which overflows to Infinity). [SurveyViewModel.NumberRefusal
 *    .NOT_FINITE] was written for exactly this hole in the gate-width dialog
 *    and says so; the estimate line item still had it.
 *
 * These gates live inside composables, where no unit test can call them, so
 * they are read out of the source -- the idiom CrewAccessUiGatesTest
 * established. Every checker is also run once on the text it replaced, which
 * it must fail: a check that cannot fail proves nothing.
 */
class MoneyDialogGuardsTest {

    // ---- $0 expenses and change orders ---------------------------------

    @Test
    fun `Add Expense cannot confirm a non-positive amount`() {
        val confirm = confirmButton(block(jobsSrc(), "fun AddExpenseDialog("))
        assertTrue(
            "AddExpenseDialog's confirm button must be gated on a positive amount: $confirm",
            gatesOnPositiveAmount(confirm)
        )
    }

    @Test
    fun `Add Change Order cannot confirm a non-positive amount`() {
        val confirm = confirmButton(block(jobsSrc(), "fun AddChangeOrderDialog("))
        assertTrue(
            "AddChangeOrderDialog's confirm button must be gated on a positive amount: $confirm",
            gatesOnPositiveAmount(confirm)
        )
    }

    @Test
    fun `the amount checker catches both buttons it replaced -- planted failure`() {
        // AddExpenseDialog, exactly as it stood: no `enabled` at all.
        val expenseBefore = """
            confirmButton = {
                Button(onClick = { onConfirm(category, description, amountText.toDoubleOrNull() ?: 0.0) }) { Text("Add") }
            },
        """.trimIndent()
        assertFalse(gatesOnPositiveAmount(confirmButton(expenseBefore)))

        // AddChangeOrderDialog, exactly as it stood: gated on the DESCRIPTION
        // only, so a signed change order charging nothing went straight in.
        val orderBefore = """
            confirmButton = {
                Button(
                    onClick = { onConfirm(description, 0.0, cost, materials) },
                    enabled = description.isNotBlank()
                ) { Text("Add") }
            },
        """.trimIndent()
        assertFalse(gatesOnPositiveAmount(confirmButton(orderBefore)))
    }

    @Test
    fun `a comment quoting the gate does not satisfy the amount checker -- planted failure`() {
        // THE SHAPE THAT MADE THE ADD-EXPENSE CHECK UNABLE TO FAIL. The real
        // AddExpenseDialog has a comment above its confirm button explaining
        // which gate it gained, and the comment quotes the gate. The checker
        // took the FIRST `enabled = ...` in the button region, found the one
        // inside the comment, and answered yes about code it had not read --
        // so removing the real gate left the check green. Found by breaking
        // the gate on purpose and watching nothing go red.
        //
        // The planted failures above did not catch it because they feed the
        // checker synthetic snippets with no comments in them. A checker only
        // ever shown clean input looks like it has teeth.
        val gateInACommentOnly = """
            confirmButton = {
                // this button had no gate; the refund one has
                // (`enabled = amount > 0.0 && !tooMuch`)
                Button(
                    enabled = true,
                    onClick = { onConfirm(category, description, amount) }
                ) { Text("Add") }
            },
        """.trimIndent()
        assertFalse(
            "a comment naming the gate must not count as the gate -- this is a $0 expense " +
                "going in because a check read a sentence instead of the code",
            gatesOnPositiveAmount(confirmButton(gateInACommentOnly))
        )

        // ...and the same region WITH a real gate must still pass, so the fix
        // is not just "always answer no", which would pass the line above and
        // silently stop defending all three dialogs.
        val realGate = gateInACommentOnly.replace("enabled = true,", "enabled = amount > 0.0,")
        assertTrue(
            "a real gate must still be recognised once comments are ignored",
            gatesOnPositiveAmount(confirmButton(realGate))
        )
    }

    @Test
    fun `the refund dialog this pattern came from still has the gate`() {
        // The gate above is copied from here. If this one ever loses it, the
        // other two are copies of nothing.
        val confirm = confirmButton(block(jobsSrc(), "fun RefundControl("))
        assertTrue(gatesOnPositiveAmount(confirm))
    }

    // ---- overpayment by typo -------------------------------------------

    @Test
    fun `Record Payment asks again before recording more than is owed`() {
        val control = block(jobsSrc(), "fun RecordPaymentControl(")
        // It must notice at all...
        assertTrue(
            "RecordPaymentControl must compare the typed amount against what is owed",
            Regex("amount\\s*>\\s*owed").containsMatchIn(control)
        )
        // ...it must take a SECOND, separate acknowledgement rather than just
        // colouring something red, which is what the duplicate-payment warning
        // does and is not enough for a figure nobody chose...
        assertTrue(
            "overpaying must require its own acknowledgement before Record is live",
            "overpayAcknowledged" in control
        )
        // ...the dialog must say both figures, so the person can see WHICH is
        // wrong -- the balance or what they typed...
        assertTrue("jd_overpay_confirm" in control)
        // ...and it must still be possible. Paying ahead is real; this is a
        // confirmation, not a block.
        assertFalse(
            "an overpayment must not be made impossible",
            Regex("enabled\\s*=[^\\n]*!isOverpayment").containsMatchIn(control)
        )
        // Editing the amount has to clear the acknowledgement, or the second
        // tap would authorise a figure that is no longer on screen.
        assertTrue(
            "changing the amount must withdraw the acknowledgement",
            Regex("overpayAcknowledged\\s*=\\s*false").containsMatchIn(control)
        )
    }

    @Test
    fun `the overpayment checker catches the dialog it replaced -- planted failure`() {
        // What stood here: a $0 gate and a duplicate warning, and nothing at
        // all about the balance.
        val before = """
            val amount = amountText.toDoubleOrNull() ?: 0.0
            confirmButton = {
                Button(
                    enabled = amount > 0.0 && parsedDate != null,
                    onClick = { viewModel.recordPayment(amount = amount) }
                ) { Text("Add") }
            },
        """.trimIndent()
        assertFalse(Regex("amount\\s*>\\s*owed").containsMatchIn(before))
        assertFalse("overpayAcknowledged" in before)
    }

    // ---- NaN and Infinity in a line item -------------------------------

    @Test
    fun `the estimate line item refuses a quantity or price that is not finite`() {
        val dialog = block(src("ui/estimate/EstimateScreen.kt"), "private fun EditLineItemDialog(")
        // Both fields, not one: the hole was in the parse they share.
        assertTrue(
            "quantity must go through the finite-checked read",
            Regex("readFiniteAmount\\(\\s*qtyText\\s*\\)").containsMatchIn(dialog)
        )
        assertTrue(
            "price must go through the finite-checked read",
            Regex("readFiniteAmount\\(\\s*priceText\\s*\\)").containsMatchIn(dialog)
        )
        // The raw parse that let "NaN" and "1e999" through must be gone, not
        // merely sitting beside the new one.
        assertFalse(
            "the unchecked toDoubleOrNull parse must not survive",
            Regex("(qtyText|priceText)[^\\n]*toDoubleOrNull").containsMatchIn(dialog)
        )
        // Save must read the CHECKED value. Parsing again inside the button
        // would reintroduce the hole one line below the guard.
        val confirm = confirmButton(dialog)
        assertTrue(
            "Save must take the checked figures: $confirm",
            "qtyRead.value" in confirm && "priceRead.value" in confirm
        )
        // And it must not be pressable while either figure is refused. The old
        // code parsed inside onClick and returned silently, which to the person
        // holding the phone is a Save button that has stopped working.
        assertTrue(
            "Save must be gated on both reads: $confirm",
            Regex("enabled\\s*=\\s*qtyRead\\.refusal == null && priceRead\\.refusal == null")
                .containsMatchIn(confirm)
        )
    }

    @Test
    fun `the line-item checker catches the parse it replaced -- planted failure`() {
        // The dialog as it stood, which accepted "NaN" and "1e999".
        val before = """
            private fun EditLineItemDialog() {
                var qtyText by remember { mutableStateOf(item.quantity.toString()) }
                confirmButton = {
                    Button(onClick = {
                        val qty = qtyText.replace(',', '.').toDoubleOrNull() ?: return@Button
                        val price = priceText.replace(',', '.').toDoubleOrNull() ?: return@Button
                    }) { Text("Save") }
                },
            }
        """.trimIndent()
        assertFalse(Regex("readFiniteAmount\\(\\s*qtyText\\s*\\)").containsMatchIn(before))
        assertTrue(Regex("(qtyText|priceText)[^\\n]*toDoubleOrNull").containsMatchIn(before))
        assertFalse("qtyRead.value" in confirmButton(before))
    }

    // ---- reading the source --------------------------------------------

    /**
     * Every Kotlin source of the job screen, concatenated.
     *
     * Reading one named file was right while the job screen WAS one file. The
     * tab split moved these declarations into sibling files and made them
     * `internal`, and every check here that lifted one by name broke -- each
     * as a missing-marker error, which looks like a broken test rather than a
     * missing gate. The package is the unit that actually matters: a gate is
     * a gate wherever in the job screen it sits.
     *
     * This is not a loosening. The names looked up through it are declarations
     * that exist exactly once in the package, so the question is the same one;
     * and [functionBody] and [block] still raise when the marker is gone, so a
     * gate that is genuinely deleted still fails, and fails loudly.
     */
    private fun jobsSrc(): String {
        val bases = listOf(
            File("src/main/java/com/fenceestimator/app"),
            File("app/src/main/java/com/fenceestimator/app"),
        )
        val base = bases.firstOrNull { it.isDirectory }
            ?: error("could not locate sources from ${File(".").absolutePath}")
        val dir = File(base, "ui/jobs")
        val files = (dir.listFiles() ?: emptyArray())
            .filter { it.isFile && it.name.endsWith(".kt") }
            .sortedBy { it.name }
        check(files.isNotEmpty()) { "no Kotlin sources under ${dir.absolutePath}" }
        // Normalised, for the reason the single-file reader normalises: this
        // worktree is CRLF and a text check must not depend on which it got.
        return files.joinToString("\n") { it.readText().replace("\r\n", "\n") }
    }

    private fun src(rel: String): String {
        val bases = listOf(
            File("src/main/java/com/fenceestimator/app"),
            File("app/src/main/java/com/fenceestimator/app")
        )
        val base = bases.firstOrNull { it.isDirectory }
            ?: error("could not locate sources from ${File(".").absolutePath}")
        // Line endings follow the checkout (core.autocrlf), not the code.
        return File(base, rel).readText().replace("\r\n", "\n")
    }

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

    /** The `confirmButton = { ... }` slot of a dialog, or "" when it has none. */
    private fun confirmButton(dialog: String): String {
        val at = dialog.indexOf("confirmButton = {")
        if (at < 0) return ""
        return block(dialog, "confirmButton = {", at)
    }

    /**
     * True when the button cannot be pressed unless a parsed amount is above
     * zero -- the shape RefundControl uses: `enabled = amount > 0.0 && ...`.
     *
     * Deliberately looks for the comparison against a PARSED value rather
     * than for the word "enabled": `enabled = description.isNotBlank()` is
     * what AddChangeOrderDialog already had, and it is the thing being fixed.
     */
    private fun gatesOnPositiveAmount(confirm: String): Boolean {
        // COMMENTS OFF FIRST, and this line is the whole check. Without it the
        // first `enabled = ...` in the real AddExpenseDialog is the one inside
        // the comment above the button -- which quotes the very gate this looks
        // for -- so the answer came from a sentence rather than from the code,
        // and deleting the real gate did not turn this red.
        val code = confirm.split("\n").joinToString("\n") { withoutComments(it) }
        val enabled = Regex("enabled\\s*=\\s*([^\\n]*)").find(code)?.groupValues?.get(1) ?: return false
        return Regex("\\b(amount|cost)\\b\\s*>\\s*0(\\.0)?").containsMatchIn(enabled)
    }

    /**
     * [line] with any `//` comment removed, string literals left alone.
     *
     * The same helper SectionOrderMatchesEmissionTest uses, and deliberately
     * the same one: a second, subtly different comment stripper in the same
     * package is how the two drift apart. String-aware because a `//` inside a
     * string literal is not a comment.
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
