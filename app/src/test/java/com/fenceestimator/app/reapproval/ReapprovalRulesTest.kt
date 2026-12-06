package com.fenceestimator.app.reapproval

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ReapprovalRulesTest {

    @Test
    fun `null reapprovalRequiredAt does not need reapproval`() {
        assertFalse(needsReapproval(null))
    }

    @Test
    fun `set reapprovalRequiredAt needs reapproval`() {
        assertTrue(needsReapproval(1_700_000_000_000L))
    }

    @Test
    fun `warn before editing an approved job with no outstanding reapproval`() {
        assertTrue(
            shouldWarnBeforeEditingDrawing(
                quoteApprovedAt = 1L, signedAt = null, reapprovalRequiredAt = null
            )
        )
    }

    @Test
    fun `never approved job needs no warning`() {
        assertFalse(
            shouldWarnBeforeEditingDrawing(
                quoteApprovedAt = null, signedAt = null, reapprovalRequiredAt = null
            )
        )
    }

    // Planted-failure case: a job that already needs reapproval must not warn
    // again -- there is no live approval left for a second edit to withdraw.
    // If shouldWarnBeforeEditingDrawing ever drops the reapprovalRequiredAt
    // check, this starts failing.
    @Test
    fun `job already needing reapproval does not warn again`() {
        assertFalse(
            shouldWarnBeforeEditingDrawing(
                quoteApprovedAt = 1L, signedAt = null, reapprovalRequiredAt = 2L
            )
        )
    }

    // ----------------------------------------------------------------
    // THE SECOND WAY A CUSTOMER ACCEPTS: a signature on the installer's
    // phone, which is how a job is ordinarily closed in the field.
    //
    // JobMoney.isAccepted has always counted both --
    // `job.signedAt != null || job.quoteApprovedAt != null` -- and the
    // documentation on Job.acceptedTotal lists them as "Two writers, one
    // per way of accepting". This predicate counted only the online one,
    // so a customer who signed in person got no warning before the
    // drawing their signature covers was redrawn, while a customer who
    // clicked approve in an email got one.
    // ----------------------------------------------------------------

    @Test
    fun `warn before editing a job the customer signed on the phone`() {
        assertTrue(
            shouldWarnBeforeEditingDrawing(
                quoteApprovedAt = null, signedAt = 1L, reapprovalRequiredAt = null
            )
        )
    }

    @Test
    fun `a signed job that already needs reapproval does not warn again`() {
        assertFalse(
            shouldWarnBeforeEditingDrawing(
                quoteApprovedAt = null, signedAt = 1L, reapprovalRequiredAt = 2L
            )
        )
    }

    @Test
    fun `a job both signed and approved online still warns`() {
        assertTrue(
            shouldWarnBeforeEditingDrawing(
                quoteApprovedAt = 1L, signedAt = 2L, reapprovalRequiredAt = null
            )
        )
    }

    @Test
    fun `a job neither signed nor approved needs no warning`() {
        assertFalse(
            shouldWarnBeforeEditingDrawing(
                quoteApprovedAt = null, signedAt = null, reapprovalRequiredAt = null
            )
        )
    }
}
