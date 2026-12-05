package com.fenceestimator.app.reapproval

/**
 * Pure predicates behind the job-screen re-approval banner and the
 * survey-screen warning dialog (docs/REAPPROVAL_RULE.md). No SQLite, no
 * Compose, no clock -- callers pass in the fields already read off the job,
 * which is what keeps this testable off device.
 */

/**
 * True once the server has withdrawn the customer's approval because the
 * drawing changed materially. This is the single switch behind: the amber
 * job-screen banner, counting the job in "waiting on the customer" rather
 * than "approved" on the dashboard, and the crew "do not build yet" wording.
 */
fun needsReapproval(reapprovalRequiredAt: Long?): Boolean = reapprovalRequiredAt != null

/**
 * Whether editing the drawing should warn before the edit lands.
 *
 * Only meaningful while there is an approval to lose: a job that was never
 * approved has nothing to withdraw, and a job that already needs
 * re-approval has already had its one warning -- editing it further does
 * not throw away a second approval.
 *
 * EITHER WAY OF ACCEPTING COUNTS. There are two, and the rest of the app
 * has always said so: [com.fenceestimator.app.estimate.JobMoney.isAccepted]
 * is `job.signedAt != null || job.quoteApprovedAt != null`, and
 * `Job.acceptedTotal` documents "Two writers, one per way of accepting" --
 * a drawn signature ([signedAt]) and an online approval
 * ([quoteApprovedAt]). This read only the second, so the customer who
 * signed on the installer's phone -- the ordinary way a job is closed in
 * the field -- had their drawing redrawn with nobody warned, while the
 * customer who clicked approve in an email was protected.
 *
 * `Job.signedLinearFeet` exists for exactly this: redraw the layout after
 * a signature and "the old signature silently becomes a customer's
 * agreement to a job that no longer exists". The warning is the one place
 * somebody can be told that before it happens.
 *
 * THE SERVER HALF IS NOT THIS. The withdrawal trigger
 * (supabase_reapproval_on_drawing_change.sql) returns early unless
 * `quote_approved_at` is set, so a wet-signed job still has no approval
 * withdrawn and no quote_reapprovals row written. That is a migration and
 * a format change to a stored fingerprint, which is the owner's call --
 * written up rather than changed here. Until it lands, this warning is
 * the whole of the protection a signed job gets, which is a reason to
 * show it, not a reason to wait.
 */
fun shouldWarnBeforeEditingDrawing(
    quoteApprovedAt: Long?,
    signedAt: Long?,
    reapprovalRequiredAt: Long?
): Boolean =
    (quoteApprovedAt != null || signedAt != null) && !needsReapproval(reapprovalRequiredAt)
