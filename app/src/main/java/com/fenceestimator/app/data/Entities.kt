package com.fenceestimator.app.data

import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.PrimaryKey

/**
 * COMPLETED is distinct from ACCEPTED: accepted means the customer said yes,
 * completed means the fence is in the ground. Without it, "Mark Job Complete"
 * had nowhere to move a job that was already accepted, so the button appeared
 * to do nothing.
 */
enum class JobStatus { DRAFT, SENT, ACCEPTED, COMPLETED, DECLINED }

/** Work the customer agreed to -- accepted and completed both count as won. */
val JobStatus.isWon: Boolean
    get() = this == JobStatus.ACCEPTED || this == JobStatus.COMPLETED

/**
 * A sale that still stands: won, and not cancelled since.
 *
 * Cancelling leaves the status alone and stamps [Job.cancelledAt], so asking
 * the status by itself counted a cancelled job as a sale, as money owed at its
 * full price, and as work running late. The office's isWonJob() is the same rule.
 */
val Job.isWon: Boolean
    get() = status.isWon && cancelledAt == null

/**
 * Cancelled after its materials were ordered, so they still cost money. Never
 * true together with [isWon], so the two can be added up side by side.
 */
val Job.cancelledAfterOrdering: Boolean
    get() = cancelledAt != null && materialsOrderedAt != null

/**
 * The status once a quote has just gone out: Draft, or a no from before it,
 * becomes Quote Sent. A customer who has agreed stays agreed, and a finished or
 * cancelled job stays what it is. The office's markSentUnlessAgreed() is the
 * same rule.
 */
val Job.statusOnceQuoteSent: JobStatus
    get() = if ((status == JobStatus.DRAFT || status == JobStatus.DECLINED) &&
        quoteApprovedAt == null && signedAt == null && cancelledAt == null
    ) JobStatus.SENT else status

enum class FenceType {
    VINYL, WOOD, CHAIN_LINK, ALUMINUM, ORNAMENTAL_IRON, SPLIT_RAIL, COMPOSITE, UNIVERSAL
}

enum class WoodStyle { PRIVACY, SPACED_PICKET }

enum class AluminumStyle { RACKABLE, FLAT_TOP }

enum class MaterialCategory { PANEL, POST, CAP, CONCRETE, HARDWARE, GATE, TRIM, FABRIC, RAIL, PICKET, MISC }

enum class MaterialRole {
    PANEL, GATE_PANEL,
    LINE_POST, END_POST, CORNER_POST, GATE_POST,
    POST_CAP, CONCRETE_BAG, HOLE_PLUG,
    /** Undrilled post a wall-hung gate bolts through; it is not set in concrete. */
    BLANK_POST,
    HINGE_SET, LATCH, HANDLE, BRACE, STIFFENER, TRIM,
    WOOD_PICKET, WOOD_RAIL, GATE_FRAME_KIT,
    CHAIN_FABRIC, TOP_RAIL, TENSION_WIRE, TENSION_BAND, BRACE_BAND, RAIL_END,
    BARBED_WIRE_ARM, PRIVACY_SLAT,
    NONE
}

enum class PhotoKind { BEFORE, AFTER, JOBSITE }

enum class InventoryKind { TOOL, MATERIAL }

enum class PaymentStatus { UNPAID, DEPOSIT_PAID, PAID_IN_FULL }

enum class HoaApprovalStatus { NOT_REQUIRED, PENDING, APPROVED, DENIED }

enum class PermitStatus { NOT_REQUIRED, PENDING, APPROVED }

enum class ExpenseCategory { FUEL, EQUIPMENT_RENTAL, PERMIT_FEE, OTHER }

/**
 * How a crew member is paid. Per-foot crews are paid on what they install
 * regardless of hours, so their clock is a record of time worked rather than
 * the basis for their pay.
 */
enum class PayType { HOURLY, PER_FOOT }

/**
 * A record of something deleted locally that still needs deleting in the cloud.
 *
 * Without this, deleting was local-only: the row stayed in Supabase, and the
 * next sync saw a record "this phone is missing" and recreated it. Queuing the
 * deletion means it still works when the delete happens with no signal --
 * the next successful sync clears the queue.
 */
/**
 * Something the field changed after the office planned it.
 *
 * The crew standing at the fence line usually knows better than the drawing --
 * the yard is longer, a gate has to move, there's a tree nobody saw. Stopping
 * them from correcting it just means they build something the plan doesn't
 * match. So they can change it, and this records what moved, who moved it and
 * when, and stays unacknowledged until a manager has actually looked.
 *
 * That matters for money: footage drives the estimate, the post count and the
 * material order, so a change the office never sees is a job that quietly
 * stops matching what the customer agreed to pay.
 */
@Entity(
    tableName = "field_changes",
    foreignKeys = [
        ForeignKey(entity = Job::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)
    ],
    indices = [Index("jobId")]
)
data class FieldChange(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val syncId: String = java.util.UUID.randomUUID().toString(),
    val jobId: Long,
    /** Short line a manager can read at a glance: "Fence line: 120 ft -> 138 ft". */
    val summary: String = "",
    /** Anything extra worth keeping, e.g. which run, or a note the crew typed. */
    val detail: String = "",
    val changedBy: String = "",
    val changedByRole: String = "",
    val at: Long = System.currentTimeMillis(),
    val acknowledgedAt: Long? = null,
    /**
     * True when the crew are ASKING rather than reporting.
     *
     * The two need telling apart. A report says the fence line already moved
     * and the office needs to know; a request says the crew think it should
     * move and are waiting to be told. Treating a request as a report means
     * work stops while nobody realises a decision is owed.
     */
    val isRequest: Boolean = false,
    val approvedAt: Long? = null,
    val rejectedAt: Long? = null,
    val decidedBy: String = "",
    /** The reason given when a request is turned down, so the crew know why. */
    val decisionNote: String = ""
) {
    val isAcknowledged: Boolean get() = acknowledgedAt != null

    /** A request nobody has answered yet. */
    val isAwaitingDecision: Boolean
        get() = isRequest && approvedAt == null && rejectedAt == null

    val isApproved: Boolean get() = approvedAt != null
    val isRejected: Boolean get() = rejectedAt != null && approvedAt == null
}

@Entity(tableName = "pending_deletions")
data class PendingDeletion(
    @PrimaryKey val syncId: String,
    val tableName: String,
    val queuedAt: Long = System.currentTimeMillis(),
    /** Who deleted it, so the trash can say who to ask about it. */
    val deletedBy: String = ""
)

/**
 * A takeoff line this phone has just written under a sync id the cloud may
 * hold tombstoned, which the next sync must bring back to life there rather
 * than reap here. See [LineItemResurrections] for the bug.
 *
 * A table, not a list in memory, because the gap it covers is exactly when
 * the process is most likely to die: a Suggest pressed at a job site with no
 * signal, then the phone swiped away or left overnight. With the list gone,
 * the reaper on reconnect saw the ids tombstoned, deleted the regenerated
 * lines -- and any quantity typed on them since -- and nothing said so.
 */
@Entity(tableName = "pending_resurrections")
data class PendingResurrection(
    @PrimaryKey val syncId: String,
    val queuedAt: Long = System.currentTimeMillis()
)

/** [Job.moneyBase] on a phone that may not see money: an empty snapshot. */
const val NO_MONEY_HERE = "{}"

/**
 * A customer/property. Holds the shared survey image + calibration (one
 * scale for the whole property) plus job-level pricing. The actual fence
 * line(s) live in [FenceRun] rows so one job can mix fence types.
 */
@Entity(tableName = "jobs")
data class Job(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val customerName: String = "",
    val address: String = "",
    val phone: String = "",
    val email: String = "",
    val notes: String = "",
    val status: JobStatus = JobStatus.DRAFT,
    val createdAt: Long = System.currentTimeMillis(),
    val updatedAt: Long = System.currentTimeMillis(),
    /**
     * Where a SOLD job sits between approval and invoice, in the owner's own
     * words: "Materials, dig, set, build, punch, done." One of MATERIALS,
     * DIG, SET, BUILD, PUNCH, DONE, or null before production has started --
     * a quote is not "waiting on materials".
     *
     * The phone never writes this column itself. `set_production_stage` on
     * the server is the only door; this field only ever holds what that RPC
     * just confirmed, or what a later pull brought down. See
     * [com.fenceestimator.app.estimate.ProductionStage] and
     * CrewJobViewModel.moveStage.
     */
    val productionStage: String? = null,

    // Survey + calibration (shared across all fence runs on this property)
    val surveyImagePath: String? = null,
    /** Where the survey image lives in cloud storage, so another phone can fetch it. */
    val surveyStoragePath: String? = null,
    val calibrationPixelsPerFoot: Float? = null,
    val calibrationKnownFeet: Float? = null,
    /** Feet represented by one grid square when drawing with no survey photo. */
    val gridFeetPerSquare: Float = 5f,
    /**
     * How much ground the no-photo grid covers, corner to corner.
     *
     * The grid used to be a fixed 400ft square fitted to the screen, so on a
     * phone one foot was about two and a half pixels: a 20ft gate section was a
     * 50-pixel line nobody could draw accurately, and a small drag measured
     * forty feet. Right for a property boundary, useless for a side gate.
     *
     * Changing this rescales anything already drawn, so the fence stays the
     * length it was and simply fills more or less of the screen.
     */
    val gridExtentFt: Float = 400f,
    /**
     * Where this property actually is, so the satellite tool (and anything
     * else that needs a map) doesn't have to ask the geocoder again every
     * time it opens -- an address doesn't move, so this is looked up once
     * and kept. Null until either the office (website/dashboard.html) or
     * this phone has geocoded the job's address at least once.
     */
    val siteLat: Double? = null,
    val siteLon: Double? = null,

    // Pricing
    val taxRatePercent: Double = 7.0,
    val markupPercent: Double = 0.0,
    val laborRatePerFt: Double = 0.0,
    val laborFlatFee: Double = 0.0,
    val pricingTierName: String = "",
    val discountPercent: Double = 0.0,
    val minimumJobCharge: Double = 0.0,
    /**
     * Floor under the labour figure alone, applied before markup/tax/discount
     * so markup earns on the floored labour exactly as it would on real labour.
     * 0 is off -- with 0 the arithmetic is byte-for-byte what it was before this
     * field existed, which is what keeps every other company on this database
     * priced exactly as they are now.
     */
    val minimumLaborCharge: Double = 0.0,
    /**
     * Extra cut-and-waste allowance on materials you buy by length or count --
     * panels, pickets, rails, fabric, concrete. Never applied to posts, caps, or
     * hardware, because you can't buy 10% of a hinge.
     */
    val wastePercent: Double = 0.0,
    /**
     * Charged per foot of gate opening, not per gate. A 5 ft gate at $20/ft is
     * $100. Gates are the slowest part of a fence per foot -- hanging, squaring,
     * hardware -- so pricing them at the fence rate loses money on every one.
     */
    val gateRatePerFt: Double = 20.0,
    /** Hauling the old fence away, on top of the per-foot teardown labour. */
    val trashHaulFee: Double = 0.0,

    // Teardown of an existing fence
    val teardownEnabled: Boolean = false,
    val teardownFlatFee: Double = 0.0,
    val teardownRatePerFt: Double = 0.0,
    /**
     * How many feet of old fence come out. Zero means "the same as the new
     * fence", which is the common case and what every existing job assumed.
     * Typed, not drawn: an owner knows the old fence is 80 ft without
     * tracing it, and a second drawing layer was more ceremony than the
     * answer deserves.
     */
    val teardownFeet: Double = 0.0,

    // Ordering & approvals
    val preferredManufacturerId: Long? = null,
    val hoaName: String = "",
    val hoaEmail: String = "",

    // Scheduling
    val scheduledDate: Long? = null,
    val estimatedDurationHours: Double = 4.0,
    /**
     * True once someone types their own duration. Until then the estimate
     * tracks the footage automatically -- changing the length and watching the
     * hours stay put is indistinguishable from the calculation being broken.
     */
    val durationManuallySet: Boolean = false,

    /**
     * Why the crew couldn't finish, and what the customer has to do about it.
     * Recorded on the job rather than left in someone's head, because the
     * common causes -- a locked gate, a bush nobody cleared, an unmarked
     * sprinkler line -- all need the customer told and all get disputed later.
     */
    val blockedReason: String = "",
    /**
     * Why the job ran past its finish date -- weather, extra rock, a short
     * crew. Separate from [blockedReason] on purpose: blocked means the
     * customer must act and starts the tell-the-customer flow, while an
     * overrun is the business's own record for the day the customer asks
     * why it took longer. Sharing one field made typing an overrun reason
     * announce "customer has NOT been told yet" about nothing.
     */
    val overrunReason: String = "",
    /** What the customer must move or clear before the crew can come back. */
    val customerMustClear: String = "",
    val blockedAt: Long? = null,
    /** Set once the customer has actually been told, so nobody assumes someone else called. */
    val customerNotifiedAt: Long? = null,

    // Payment / invoice
    val depositAmount: Double = 0.0,
    /**
     * [depositAmount] is the app's own suggestion, not a figure a person chose.
     *
     * THE ONE BIT THAT LETS THE DEPOSIT FOLLOW THE PRICE SAFELY. Without it a
     * stored deposit has no provenance: "$1,400" looks identical whether the
     * app worked it out or the owner typed it, so the code had to pick one
     * rule for both. It picked "never move it", which is why the deposit on
     * the estimate stopped updating when the price changed -- the thing the
     * owner has now asked for twice.
     *
     * TRUE: written by [JobMoney.depositToStore], and rewritten by it every
     * time the price moves, precisely.
     * FALSE: a person typed it or tapped a figure. It never moves again. That
     * is the protection the old blanket refusal was standing in for, and it is
     * the one that stopped an auto-fill rewriting a signed deposit ten seconds
     * after the signature.
     *
     * Either way, [JobMoney.customerIsInIt] still freezes it once the customer
     * has approved, signed or paid. This bit decides what happens BEFORE that,
     * not whether the freeze applies.
     *
     * Defaults false so a row written by an older build, or by any code that
     * does not know about it, is treated as somebody's own figure -- the
     * cautious direction. The 52 -> 53 migration and
     * supabase_r28_deposit_follows_price_again.sql backfill TRUE for jobs
     * nobody has agreed to yet, which is where it belongs.
     */
    val depositIsAuto: Boolean = false,
    val amountPaid: Double = 0.0,
    val paymentStatus: PaymentStatus = PaymentStatus.UNPAID,
    val isInvoiced: Boolean = false,
    /**
     * Stable identity for cloud sync, generated on the device that created the job.
     * Room's auto-increment id is only unique per phone -- two crew phones would
     * both call their first job id 1 and overwrite each other in the shared cloud.
     */
    val syncId: String = java.util.UUID.randomUUID().toString(),
    /**
     * When this phone and the cloud last agreed on this job: stamped after a
     * push succeeds (device clock), and by a pull that writes the cloud's copy
     * onto the phone (the cloud's updated_at, which is then also [updatedAt]).
     * Null means this phone has never been in step with a cloud copy -- a job
     * made here and not yet pushed. See [jobHoldsUnpushedEdit], which is the
     * only reader, and why the pull half exists.
     */
    val lastSyncedAt: Long? = null,
    /**
     * This row as it serialized the last time this phone took the cloud's copy
     * of it -- a pull that merged the cloud row on, or the row a push handed
     * back (JobSync.jobSyncSnapshot, JSON, money keys left out). Null until
     * the first such moment on a build that records it.
     *
     * What it is for: telling which columns THIS phone changed since then. A
     * crew phone sends crew_save_job only those (JobSync.crewChangedKeys).
     * Sending every allowlisted column instead meant a crew phone holding an
     * older copy -- it pushes before it pulls -- put its stale calibration,
     * grid size, teardown feet and locate ticket back over what the office
     * had just set, and the first three move the footage price-job bills.
     * It also names the columns a crew phone changed that the server will not
     * take from crew, so they go to the office as a note instead of vanishing.
     * An owner's phone uses it to leave alone what the office changed since
     * (JobSync.ownerRowToPush), and every phone to keep its unsent edits when
     * a newer copy comes down (JobSync.pulledKeepingEdits).
     *
     * Bookkeeping, never sent: not on CloudJob, and writing it never touches
     * [updatedAt].
     */
    val crewBase: String? = null,
    /**
     * The money half of [crewBase]: the rates, deposit and discount as they
     * were when this phone last took the cloud's copy (JobSync.jobMoneySnapshot).
     * Apart from it because it is money, and is wiped with the rest of it
     * (JobDao.scrubMoney) while the field work's snapshot has to stay.
     *
     * Null: not known, as on every job from before this column.
     * [NO_MONEY_HERE]: this phone was not allowed to see money, so the figures
     * on this row are defaults and must never be sent or priced from.
     *
     * Bookkeeping, never sent, and writing it never touches [updatedAt].
     */
    val moneyBase: String? = null,
    /**
     * When this phone stopped receiving the job because its person is no
     * longer on it -- a crew member taken off, or an access that ended
     * (supabase_crew_job_scope.sql). Null for every job this phone may see.
     *
     * A job that stops arriving is HIDDEN, never deleted. Deleting it here
     * would take its shifts with it (TimeEntry cascades on the job row) and
     * any walkthrough tick or marker that has not gone up yet, and nothing
     * on a job's children says which of them the cloud already has. So the
     * row stays, with everything hanging off it: out of the job list and the
     * schedule (JobDao.observeAll, getScheduledBetween), listed as kept on
     * this phone (JobDao.observeHeld), still openable by id so a running
     * shift can be clocked out, and its shifts still upload. The moment the
     * job arrives again -- access granted, put back on the crew -- it comes
     * back, and anything held back goes up with it.
     *
     * Set and cleared only by JobSync (planJobHolds), from what the crew door
     * actually returned. Local bookkeeping: not on CloudJob, never sent, and
     * writing it never touches [updatedAt].
     */
    val accessEndedAt: Long? = null,
    /**
     * Your own payment link (Square, Stripe, PayPal, Venmo -- whatever you already use).
     * Pasted in per job or defaulted from Settings, then sent to the customer. The app
     * never touches the money itself, so there's no processor account or fee here.
     */
    val paymentLinkUrl: String = "",
    /**
     * The figure [paymentLinkUrl] actually bills. A link is fixed at the amount
     * it was created for, so once the price moves the old link would quietly
     * charge the customer the wrong total -- this is what lets the app notice
     * and say so instead.
     */
    val paymentLinkAmount: Double = 0.0,
    /** Tips are tracked separately from the contract so they can go 100% to the installer. */
    val tipAmount: Double = 0.0,
    /**
     * Money given back, and the reason.
     *
     * Kept as its own running total rather than by subtracting from
     * [amountPaid], because a cleared payment is a fact that sync refuses to
     * let go backwards -- the merge rule keeps the larger figure precisely so a
     * race can't erase money. A refund is a second fact rather than an edit to
     * the first, so it can be recorded without fighting that rule. Both totals
     * only ever grow, and what the customer actually owes is the difference.
     */
    val refundedAmount: Double = 0.0,
    val refundedAt: Long? = null,
    val refundReason: String = "",
    /**
     * True once money has arrived through a processor rather than being typed
     * in. What Stripe says was paid is the record, so the app stops letting the
     * figure be edited by hand -- an accidental keystroke over a real payment
     * is not a correction, it is a discrepancy nobody will spot until the
     * customer disputes the bill.
     */
    val paymentsFromProcessor: Boolean = false,
    val signatureImagePath: String? = null,
    /** The acceptance signature in cloud storage. Local files do not survive a new phone. */
    val signatureStoragePath: String? = null,
    val signedAt: Long? = null,
    /**
     * When this job was cancelled, who did it, and why. Null means live.
     *
     * A DATE AND NOT A STATUS, which is supabase_r45_job_cancellation.sql's
     * decision and this is the code that would have broken it: [JobStatus] has
     * no CANCELLED, and adding one would be read by any older build as DRAFT
     * (JobSync's getOrDefault) and then pushed back, undoing the cancellation.
     * Three columns instead; an older build's cloudJson has ignoreUnknownKeys
     * and simply does not know yet.
     *
     * READ-ONLY ON THE PHONE. `toCloud` leaves all three out, the same way it
     * leaves out production_stage and for the same reason: the office and
     * job_cancellation_terms' own door are the writers, so a handset that has
     * only ever read these cannot send a stale copy back over a cancellation
     * made somewhere else.
     *
     * What it is KEPT for is in r45: $1 a foot on every cancellation, plus the
     * material when it was ordered. Nothing in the app computes that -- the
     * figures come from the database so the two halves cannot drift.
     */
    val cancelledAt: Long? = null,
    val cancelledBy: String = "",
    val cancellationReason: String = "",
    /**
     * What the company keeps on a cancelled job, as the server froze it when
     * the job was cancelled (r71). Null on a live job, or when no figure was
     * ever written: "not known", never zero. See JobMoney.owedAgainst.
     * Read and never sent, like the three above.
     */
    val cancellationRetained: Double? = null,
    /** When the office marked the materials ordered. Null is "not ordered". Read and never sent. */
    val materialsOrderedAt: Long? = null,
    /**
     * When this job was first marked COMPLETED, and when the automatic review
     * request went out.
     *
     * BOTH ARE THE SERVER'S TO WRITE (r47, r48). The phone shows them and
     * never sends them: completed_at is stamped by a trigger wherever the
     * status changes, so all three surfaces agree without any of them
     * remembering to, and review_email_sent_at is written by send-follow-ups
     * at the moment the email leaves. A job finished on this phone holds the
     * phone's own time here (finishStamp) until a pull brings the server's.
     *
     * Null in completedAt does NOT mean "not finished" for a job completed
     * before 2026-10-29 -- r47 deliberately did not backfill, because
     * inventing a completion date would have asked every past customer for a
     * review at once. It means nobody recorded when.
     */
    val completedAt: Long? = null,
    val reviewEmailSentAt: Long? = null,
    /** When the customer approved the quote page, and who typed their name. */
    val quoteApprovedAt: Long? = null,
    val quoteApprovedName: String = "",
    /**
     * Set by the server when a material drawing change invalidates an
     * existing approval (see docs/REAPPROVAL_RULE.md). Pull-only: the phone
     * must never write these three columns back up. Non-null
     * [reapprovalRequiredAt] means the job needs the customer to approve
     * again before more money can be asked for.
     */
    val reapprovalRequiredAt: Long? = null,
    val reapprovalReason: String = "",
    val reapprovalCount: Int = 0,
    /**
     * What the customer was actually looking at when they signed.
     *
     * A signature means "I agree to this", and "this" was a price and a length
     * of fence. Redraw the layout afterwards and the old signature silently
     * becomes a customer's agreement to a job that no longer exists. Recording
     * the terms at signing is what lets the app notice and ask for a new one,
     * rather than everyone forgetting until it is disputed.
     */
    val signedContractTotal: Double = 0.0,
    val signedLinearFeet: Float = 0f,
    /**
     * The price the customer accepted, frozen at the moment they accepted it.
     * Two writers, one per way of accepting:
     *  - a drawn signature ([signedAt]): EstimateViewModel.captureSignature
     *    freezes it here, and the server's `stamp_accepted_total` trigger
     *    copies signed_contract_total into jobs.accepted_total when the
     *    signature reaches it;
     *  - an online approval ([quoteApprovedAt]): quote-view writes the total
     *    the quote page showed, in the same UPDATE as quote_approved_at.
     * The trigger never stamps an approval -- an approval through a quote-view
     * older than that change leaves it null, on purpose (see
     * supabase_r6_price_stability.sql PART 4 for why a fallback from
     * contract_total would have anchored job 4598 at the wrong figure).
     * Null means nothing anchors the price yet, so the live estimate stands.
     *
     * Why it exists: after acceptance the phone kept pushing its fresh recompute
     * as contract_total, so the figure the quote page, the payment link and
     * the deposit cap all read moved on its own. Woody was signed at $3,620 and
     * showed $200; job 4598 was signed at $9,710 and showed $13,410. Once set,
     * the only price a phone may assert is this plus signed extra work since
     * (see JobMoney.anchoredTotal); anything else goes through re-approval.
     *
     * Pull-only on the wire, like the re-approval columns: Job.toCloud never
     * sends it (it is in MONEY_KEYS, and the server is its only writer). Null
     * by default and with no backfill here, so a job accepted before this
     * existed keeps behaving exactly as it did -- rewriting a customer-facing
     * figure on those is the owner's call, not an upgrade's.
     */
    val acceptedTotal: Double? = null,
    /**
     * The customer signing off the finished work at the closing walkthrough.
     *
     * Separate from the acceptance signature on purpose: one says "I agree to
     * this price", the other says "this was built right". Three months later
     * when someone says a gate never latched, this is the record that answers
     * it, and it is worthless if it is the same field as the estimate.
     */
    val finalSignOffImagePath: String? = null,
    val finalSignOffStoragePath: String? = null,
    val finalSignOffAt: Long? = null,
    /**
     * When the supplier prices were entered and the estimate stopped being a
     * guess.
     *
     * Until this is set the totals are built on catalog prices -- close enough
     * to quote from, not close enough to bank on. The customer-facing documents
     * say so, because a contractor who signs a customer to a figure and then
     * discovers the material costs more has no way back.
     */
    val materialPricesConfirmedAt: Long? = null,
    /** Who quoted it, so the figures can be chased back to a supplier. */
    val supplierQuoteReference: String = "",

    // Referral & compliance
    val referralSource: String = "",
    val hoaApprovalStatus: HoaApprovalStatus = HoaApprovalStatus.NOT_REQUIRED,
    val permitNumber: String = "",

    /**
     * RESIDENTIAL, COMMERCIAL, OTHER -- or blank, which means nobody said.
     *
     * A LABEL ONLY. No pricing rule reads it, by the owner's own choice when
     * asked whether it should drive different rates: it shows on the pricing
     * screen, in the office and on the quote, and changes no figure. The day
     * it does drive a rate, that is a formula change in both engines with a
     * version bump and the fixtures behind it.
     *
     * Blank rather than a default, because every job that existed before
     * 2026-10-29 was quoted without the question being asked, and writing
     * RESIDENTIAL across all of them would be the app inventing a fact about
     * real jobs. A string rather than an enum for the reason r45 gives: an
     * older build reads an unknown enum value as its fallback and pushes it
     * back, while an unknown string is simply shown as it is.
     */
    val jobType: String = "",

    // ---- Utility locate ----------------------------------------------------
    //
    // A locate has a ticket number, a legally required wait before anyone may
    // dig, and an expiry after which it is void. Digging outside that window is
    // the most expensive mistake available in fencing -- a struck gas line is
    // an evacuation, a struck fibre is a five-figure invoice, and both land on
    // the contractor.
    val locateTicketNo: String = "",
    val locateCalledAt: Long? = null,
    /**
     * The earliest anyone may dig.
     *
     * Recorded rather than calculated: the wait differs by state and by
     * utility, and a number this app invented would be worse than none.
     */
    val locateDigAfter: Long? = null,
    /** After this the ticket is void and has to be called again. */
    val locateExpiresAt: Long? = null,
    val locateNotes: String = "",
    /**
     * Somebody has decided this job needs no utility locate.
     *
     * FALSE means "nobody has said", NOT "no locate needed" -- that is the
     * whole point of the column. Without it, a job waiting on an 811 call and
     * a job that needs no digging at all are the same state, so neither can
     * be chased and the office alert can never be satisfied for the second
     * kind. The reason goes in [locateNotes].
     *
     * A ticket number still wins: if one is recorded, the real dates decide,
     * whatever this says.
     */
    val locateNotRequired: Boolean = false,
    val permitStatus: PermitStatus = PermitStatus.NOT_REQUIRED,

    // Crew
    val assignedEmployeeId: Long? = null,

    // ---- Office pricing parity ----------------------------------------------
    //
    // The office can now price a job too (price-job, the New Client wizard).
    // These four columns say whose number is on the job and how it got there,
    // so the phone knows when to defer instead of quietly overwriting a
    // number a customer has already been quoted. See JobSync's contract_total
    // push block for the decision table. All four are on touch_updated_at's
    // quiet list server-side -- writing them must never bump updatedAt, or
    // the office pricing a job would look like an edit and steal every
    // phone's offline work on the next sync (offline-sync-edit-clock).
    /** Which template (if any) the job's build came from. Provenance only. */
    val buildTemplateSyncId: String? = null,
    /** Which engine wrote [Job.signedContractTotal]'s sibling, contractTotal, last: '' | 'APP' | 'OFFICE'. */
    val pricedBy: String = "",
    val pricedAt: Long? = null,
    val pricingEngineVersion: String = "",
    /**
     * When the office sent this quote to the customer via the quote link.
     *
     * Once this is set, the office's number is what the customer saw and
     * agreed to price against -- the phone stops overwriting contractTotal
     * from here and only ever records a pricing_drift row if its own
     * recompute disagrees. Before this is set, the phone still wins as it
     * always has: nobody has been shown a number yet to contradict.
     */
    val quoteSentAt: Long? = null,

    /**
     * How to get in (gate code, dogs, call first), and another number for this
     * customer. Null means the server has not said it keeps these (r118 not
     * run there): they are not shown, not editable and never sent, because an
     * unknown column gets the whole job refused. Blank is an answer.
     */
    val siteAccess: String? = null,
    val secondPhone: String? = null,

    /**
     * Why the customer did not take the quote (LostReasons), or blank. Counts
     * only while the job is DECLINED. Null as above: the server has not said it
     * keeps this (r119), so it is neither shown nor sent.
     */
    val lostReason: String? = null
)

/**
 * One drawn fence line on the job's survey, with its own type and spec.
 * A job can have several runs (e.g. "Back Yard - Vinyl", "Front - Aluminum").
 */
@Entity(
    tableName = "fence_runs",
    foreignKeys = [
        ForeignKey(
            entity = Job::class,
            parentColumns = ["id"],
            childColumns = ["jobId"],
            onDelete = ForeignKey.CASCADE
        )
    ],
    indices = [Index("jobId")]
)
data class FenceRun(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    /** Device-generated identity for cloud sync; Room ids are only unique per phone. */
    val syncId: String = java.util.UUID.randomUUID().toString(),
    val jobId: Long,
    val label: String = "",
    val fenceType: FenceType = FenceType.VINYL,
    val sortOrder: Int = 0,

    // Geometry, drawn on the job's shared survey image (or grid, if no photo)
    val pointsEncoded: String = "",
    val gatesEncoded: String = "",
    val closedLoop: Boolean = false,
    /**
     * This run IS the old fence coming out, not the new one going in.
     *
     * Read in four places: EstimateEngine.linearFeet excludes a teardown run
     * from the billable and labour footage (you don't pay to install a fence
     * that is leaving), EstimateEngine.teardownLinearFeet sums it for the
     * teardown charge instead, TakeoffRefresher clears any auto-generated
     * material lines on it (nobody buys panels for a fence coming out), and
     * SurveyDrawScreen draws it in PlanColors.teardownLine rather than
     * PlanColors.fenceLine so it reads differently on the plan.
     *
     * [Job.teardownFeet] is the typed alternative and wins over this run's own
     * drawn footage whenever it is greater than zero -- an owner who already
     * knows the old fence is 80 ft can skip drawing it. Either way, none of
     * this charges anything by itself: [Job.teardownEnabled] is the one
     * switch that turns the teardown charge on at all.
     */
    val isTeardown: Boolean = false,

    /** Preferred color/finish, matched against the catalog when picking priced items. Blank = no preference. */
    val colorOrFinish: String = "",

    // Panel-based spec (vinyl / aluminum / ornamental iron)
    val panelWidthFt: Float = 6f,
    val panelHeightFt: Float = 6f,
    val aluminumStyle: AluminumStyle = AluminumStyle.RACKABLE,

    // Wood / composite spec
    val woodStyle: WoodStyle = WoodStyle.PRIVACY,
    val woodRailCount: Int = 3,
    val picketWidthIn: Float = 5.5f,
    val picketGapIn: Float = 0f,

    // Chain link spec
    val fabricHeightFt: Float = 4f,
    val includeTopRail: Boolean = true,
    val includeTensionWire: Boolean = false,
    val includeBarbedWireArms: Boolean = false,
    val includePrivacySlats: Boolean = false,

    // Split-rail spec
    val splitRailCount: Int = 2,

    // Post spacing / concrete. For VINYL, ALUMINUM and ORNAMENTAL_IRON this is
    // kept equal to panelWidthFt by the UI (a post at every panel edge); the
    // other types carry their own independent spacing default.
    val postSpacingFt: Float = 6f,
    val concreteBagsPerPost: Float = 1f,

    /**
     * Typed-in footage. When set, this is the truth and the drawing is ignored,
     * so a contractor who already knows the length can quote without drawing or
     * calibrating anything. Null means "measure it from the drawing".
     */
    val manualLinearFeet: Float? = null,
    /** Corners to assume when working from [manualLinearFeet] -- there's no drawing to count them from. */
    val manualCornerCount: Int = 0,
    /**
     * Roles the user deleted off this run's estimate, comma-separated. Suggest
     * Quantities skips them, so removing the auto-added handle (or anything
     * else) sticks instead of coming back on the next regenerate.
     */
    val suppressedRolesCsv: String = "",

    /**
     * Which build template this run's spec was copied from, if any.
     *
     * Provenance only -- a run COPIES the template's columns at creation and
     * keeps them from then on, so editing the template later never moves a
     * quote somebody has already signed. Null means the run was started from
     * [com.fenceestimator.app.ui.runs.FenceRunListViewModel.defaultSpacingFor]'s
     * hardcoded defaults instead, which stays the fallback for a fence type
     * with no template chosen or none synced down yet.
     */
    val buildTemplateSyncId: String? = null,

    /**
     * The joint this run's FIRST point stands at, or blank for a free end.
     *
     * A joint is a shared post: two or more run ends the OWNER has said are
     * one post. Runs whose ends carry the same id share one post. There is no
     * joints table and no joint row -- a joint has no attributes, only
     * members -- so a T is three ends carrying one id. Written by
     * SurveyViewModel's attach gesture through [Repository.setRunJointIds];
     * read back through SurveyViewModel.jointIdsOf into
     * [com.fenceestimator.app.geometry.JoinCandidateRun]. Spec:
     * docs/JOINING_RUNS.md sections 1, 4 and 11.
     *
     * TEXT WITH A BLANK DEFAULT, NEVER A NULLABLE ID, and the reason is the
     * sync rather than the schema. The phone's cloud JSON has
     * `explicitNulls = false` (SupabaseModule.cloudJson, SyncScope.SyncJson),
     * so a Kotlin null is LEFT OUT of the upsert body and the column keeps
     * whatever it held before. A nullable "joined to" column could therefore
     * be SET from this phone and never CLEARED: pulling two sides apart would
     * not travel, and the office would go on pricing them as one post. The
     * same Json has `encodeDefaults = true`, so a blank string -- a value
     * equal to this declared default -- IS written into the body as
     * `"start_joint": ""`, which is how un-joining reaches Postgres and the
     * other phone. Exactly the reason pointsEncoded and suppressedRolesCsv
     * are blank-defaulted strings too.
     *
     * ANY TEXT IS ACCEPTED HERE, and the READER decides what is usable:
     * SurveyViewModel.jointIdsOf blanks anything that is not a uuid, and
     * RunJoinGesture.liveJointOf treats an id no OTHER run of the job holds
     * as a free end. That is deliberate -- fence_runs upserts are batched, and
     * one row a constraint refuses fails the whole batch, so no run for the
     * company syncs at all. Bad data has to fall back to a free end, which is
     * the HIGHER post count and today's price, rather than block the sync.
     */
    val startJoint: String = "",

    /** The joint this run's LAST point stands at, or blank. See [startJoint]. */
    val endJoint: String = "",

    /**
     * This phone's last-edit-wins clock for sync, same idea as [Job.updatedAt].
     * Bumped on every user edit (see Repository.saveFenceRun); a pull
     * stores the cloud's own clock here instead of bumping it, so the next
     * push doesn't mistake a just-downloaded row for a fresh local edit.
     */
    val updatedAt: Long = System.currentTimeMillis(),

    /**
     * The side as this phone and the cloud last both held it (JSON of the
     * cloud columns), so the sync sends and keeps only the columns changed
     * here: cloud/FenceRunBase.kt. Null: cannot tell, and the clock decides as
     * before. Kept by every save on the phone; only the sync writes it.
     */
    val cloudBase: String? = null
) {
    val suppressedRoles: Set<MaterialRole>
        get() = suppressedRolesCsv.split(",")
            .mapNotNull { name -> runCatching { MaterialRole.valueOf(name.trim()) }.getOrNull() }
            .toSet()

    /** True when this run is quoted from typed-in footage rather than a drawing. */
    val usesManualFeet: Boolean get() = (manualLinearFeet ?: 0f) > 0f

    /**
     * How tall this fence is, for anybody who READS it: customer, association,
     * supplier, crew. Chain link keeps its height in [fabricHeightFt]; every
     * other type in [panelHeightFt], which is never empty (it starts at 6), so
     * printing that one called a 4 ft chain link fence 6 ft.
     *
     * Words only: which catalog row fits a height is EstimateEngine's question.
     * The server's copy is shownHeightFt in functions/_shared/fence-height.ts.
     */
    val shownHeightFt: Float
        get() {
            fun usable(v: Float) = if (v.isFinite() && v > 0f) v else 0f
            val panel = usable(panelHeightFt)
            val fabric = usable(fabricHeightFt)
            return if (fenceType == FenceType.CHAIN_LINK) { if (fabric > 0f) fabric else panel }
            else { if (panel > 0f) panel else fabric }
        }

    companion object {
        /**
         * Starts a run from a saved build template: fence type and every
         * spec column, copied by name so the run prices exactly like a fresh
         * run of the template's own type. Only jobId, label and sortOrder
         * come from the caller -- everything else here is either the
         * template's spec or this run's own drawing/gate state, which a
         * template never carries (a template is a spec, not a drawing).
         *
         * The columns copied here have to be exactly the spec columns on
         * [BuildTemplate] -- see FenceRunFromTemplateTest, which fails on
         * its own if one is ever added to only one side.
         */
        fun fromTemplate(
            template: BuildTemplate,
            jobId: Long,
            label: String,
            sortOrder: Int = 0
        ): FenceRun = FenceRun(
            jobId = jobId,
            label = label,
            sortOrder = sortOrder,
            fenceType = template.fenceType,
            colorOrFinish = template.colorOrFinish,
            panelWidthFt = template.panelWidthFt,
            panelHeightFt = template.panelHeightFt,
            postSpacingFt = template.postSpacingFt,
            concreteBagsPerPost = template.concreteBagsPerPost,
            aluminumStyle = template.aluminumStyle,
            woodStyle = template.woodStyle,
            woodRailCount = template.woodRailCount,
            picketWidthIn = template.picketWidthIn,
            picketGapIn = template.picketGapIn,
            fabricHeightFt = template.fabricHeightFt,
            includeTopRail = template.includeTopRail,
            includeTensionWire = template.includeTensionWire,
            includeBarbedWireArms = template.includeBarbedWireArms,
            includePrivacySlats = template.includePrivacySlats,
            splitRailCount = template.splitRailCount,
            buildTemplateSyncId = template.syncId
        )
    }
}

/**
 * The fence a company usually builds, as data -- post spacing, panel height,
 * bags of concrete per post, rail count, picket width, all of it, instead of
 * the constants [com.fenceestimator.app.ui.runs.FenceRunListViewModel] used
 * to bury in [com.fenceestimator.app.ui.runs.FenceRunListViewModel.defaultSpacingFor].
 *
 * A template is a SPEC, not a link: [FenceRun.fromTemplate] copies these
 * columns onto a run at creation, and the run keeps them from then on, so
 * editing a template later never moves a quote somebody has already signed.
 *
 * [companyId] null means this row is one of the ten FenceFlowApp ships --
 * readable by every company, editable by none (the office RPCs that write
 * these enforce that; nothing on the phone ever writes to this table at all,
 * it only pulls). The spec columns carry the exact names and types of the
 * matching [FenceRun] columns on purpose, so copying is by column name and
 * nobody ever retypes a literal 6 or 8. See supabase_build_templates_patch.sql
 * for the authoritative column list.
 */
@Entity(tableName = "build_templates")
data class BuildTemplate(
    /** The cloud row's own identity. Used as the Room primary key too: this
     *  table is pull-only, so there is no device-local id to keep separate
     *  from it, and every place a run refers back to a template already
     *  does so by this string (see [FenceRun.buildTemplateSyncId]). */
    @PrimaryKey val syncId: String,
    /** Null = shipped by FenceFlowApp, visible to every company, editable by none. */
    val companyId: String? = null,
    val name: String = "",
    val description: String = "",
    val isDefault: Boolean = false,
    val derivedFromSyncId: String? = null,
    val sortOrder: Int = 0,

    // Spec columns: same names and types as FenceRun, copied by FenceRun.fromTemplate.
    val fenceType: FenceType = FenceType.VINYL,
    val colorOrFinish: String = "",
    val panelWidthFt: Float = 6f,
    val panelHeightFt: Float = 6f,
    val postSpacingFt: Float = 6f,
    val concreteBagsPerPost: Float = 1f,
    val aluminumStyle: AluminumStyle = AluminumStyle.RACKABLE,
    val woodStyle: WoodStyle = WoodStyle.PRIVACY,
    val woodRailCount: Int = 3,
    val picketWidthIn: Float = 5.5f,
    val picketGapIn: Float = 0f,
    val fabricHeightFt: Float = 4f,
    val includeTopRail: Boolean = true,
    val includeTensionWire: Boolean = false,
    val includeBarbedWireArms: Boolean = false,
    val includePrivacySlats: Boolean = false,
    val splitRailCount: Int = 2,

    // Gate defaults the wizard offers on a new run -- not FenceRun columns,
    // since a run's actual gates live in gatesEncoded once drawn or typed.
    val gateWidthFt: Float = 4f,
    val gateMounting: String = "LINE",

    /** The cloud's own last-edit-wins clock; never bumped locally, since this table is pull-only. */
    val updatedAt: Long = 0L,
    /** Set once a template is retired. Filtered out before it ever reaches this table by the pull. */
    val deletedAt: Long? = null
)

@Entity(tableName = "manufacturers")
data class Manufacturer(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    /** Device-generated identity for cloud sync; Room ids are only unique per phone. */
    val syncId: String = java.util.UUID.randomUUID().toString(),
    val name: String = "",
    val email: String = "",
    val phone: String = "",
    val address: String = "",
    /** Free text, e.g. "Mon-Fri 7am-4pm, Sat 8am-12pm". Manually kept up to date -- no live data source. */
    val hours: String = "",
    val notes: String = "",
    /**
     * What this phone and the cloud last both held for this supplier (JSON,
     * SupplierContent), so a restart does not forget what was changed here.
     * Null: never seen to agree. A bookkeeping mark, never sent.
     */
    val cloudBase: String? = null
)

/**
 * The row to write when a supplier's window is saved: [now], as it is at that
 * moment, with only what was changed since it was [opened]. The office's new
 * number may have arrived while the window was open.
 */
internal fun Manufacturer.editsOver(opened: Manufacturer, now: Manufacturer): Manufacturer {
    fun pick(of: (Manufacturer) -> String) = if (of(this) != of(opened)) of(this) else of(now)
    return now.copy(
        name = pick { it.name }, email = pick { it.email }, phone = pick { it.phone },
        address = pick { it.address }, hours = pick { it.hours }, notes = pick { it.notes }
    )
}

@Entity(tableName = "pricing_tiers")
data class PricingTier(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    /** Device-generated identity for cloud sync; Room ids are only unique per phone. */
    val syncId: String = java.util.UUID.randomUUID().toString(),
    val name: String = "",
    val laborRatePerFt: Double = 0.0,
    val laborFlatFee: Double = 0.0,
    val markupPercent: Double = 0.0,
    val discountPercent: Double = 0.0,
    val sortOrder: Int = 0,
    /**
     * This phone's last-edit-wins clock for sync, same idea as [Job.updatedAt].
     * Bumped on every user edit (see Repository.savePricingTier); a pull
     * stores the cloud's own clock here instead of bumping it, so the next
     * push doesn't mistake a just-downloaded row for a fresh local edit.
     */
    val updatedAt: Long = System.currentTimeMillis(),
    /** As [MaterialItem.cloudBase], for a tier. */
    val cloudBase: String? = null
)

@Entity(tableName = "material_items")
data class MaterialItem(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    /** Device-generated identity for cloud sync; Room ids are only unique per phone. */
    val syncId: String = java.util.UUID.randomUUID().toString(),
    val category: MaterialCategory,
    val role: MaterialRole = MaterialRole.NONE,
    /** Which fence type this price applies to, or UNIVERSAL if shared (e.g. concrete). */
    val fenceType: FenceType = FenceType.UNIVERSAL,
    val name: String,
    val unit: String = "EA",
    val unitPrice: Double,
    val taxable: Boolean = true,
    /**
     * For PANEL/GATE_PANEL: width in feet this unit covers.
     * For CHAIN_FABRIC: the fabric height in feet this row represents.
     */
    val coversFt: Float? = null,
    val colorOrFinish: String = "",
    /** Null = generic/no specific manufacturer. */
    val manufacturerId: Long? = null,
    val isActive: Boolean = true,
    val lastUpdated: Long = System.currentTimeMillis(),
    val sourceDoc: String = "",
    /**
     * What this phone and the cloud last both held for this item (JSON, the
     * columns as they are sent; see CatalogBase.kt), so the sync sends only the
     * columns changed here and the fetch leaves exactly those alone. Null:
     * cannot tell, and the clock decides as before. A bookkeeping mark, never
     * sent. Added by the 60 -> 61 migration ([SchemaV61]).
     */
    val cloudBase: String? = null,
    /**
     * How tall this item is, in feet, when the catalog says so. Null = the row
     * does not say, which is every row until somebody fills it in.
     *
     * NOT [coversFt]. coversFt is the WIDTH of a PANEL or GATE_PANEL and the
     * HEIGHT of CHAIN_FABRIC; this is the height of a PANEL or GATE_PANEL, and
     * is not read for any other role (chain-link fabric keeps its height in
     * coversFt, and a post's number is a length, not a fence height). That
     * existing double meaning is exactly why a panel's height has a field of its
     * own instead of a third reading of coversFt.
     *
     * EstimateEngine.buildLineItems uses it to choose between PANEL and GATE_PANEL
     * rows of ONE width: a row is set aside when another row of its own width has
     * a heightFt equal to the run's [FenceRun.panelHeightFt] and it does not (a
     * row with no height included). Rows of other widths are never set aside by
     * it, and when no row has the run's height nothing is set aside at all, so a
     * catalog in which nothing declares a height prices exactly as it always did.
     * Never worked out from the product's NAME -- renaming an item must not move
     * a price.
     *
     * Last in the constructor with a default so no positional call moves; added
     * by the 48 -> 49 migration ([SchemaV49]).
     */
    val heightFt: Float? = null
)

@Entity(
    tableName = "estimate_line_items",
    foreignKeys = [
        ForeignKey(
            entity = Job::class,
            parentColumns = ["id"],
            childColumns = ["jobId"],
            onDelete = ForeignKey.CASCADE
        ),
        ForeignKey(
            entity = FenceRun::class,
            parentColumns = ["id"],
            childColumns = ["fenceRunId"],
            onDelete = ForeignKey.CASCADE
        )
    ],
    indices = [Index("jobId"), Index("fenceRunId")]
)
data class EstimateLineItem(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    /** Device-generated identity for cloud sync; Room ids are only unique per phone. */
    val syncId: String = java.util.UUID.randomUUID().toString(),
    val jobId: Long,
    /** Null for job-level items not tied to a specific fence run. */
    val fenceRunId: Long? = null,
    val sortOrder: Int = 0,
    val description: String,
    val quantity: Double,
    val unit: String = "EA",
    val unitPrice: Double,
    val taxable: Boolean = true,
    val role: MaterialRole = MaterialRole.NONE,
    val isAutoGenerated: Boolean = true,
    /**
     * What the supplier actually quoted, once they have come back.
     *
     * Null until then, and that distinction is the point. [unitPrice] is the
     * catalog figure -- a good guess from what these things usually cost, which
     * is all you have when the customer is standing in the yard wanting a
     * number. It is not what you will pay. Keeping the two apart means the
     * estimate can say plainly that it is provisional, and the moment real
     * prices arrive the job re-prices off them without anyone retyping a
     * catalog.
     */
    val supplierUnitPrice: Double? = null,
    /**
     * True when this phone changed the line and the cloud has not taken the
     * change yet. Set by every local write (Repository.saveLineItem,
     * updateLineItem, a takeoff regenerate); left false by a pull; cleared
     * once an upsert has carried exactly these values up.
     *
     * Line items carry no clock of their own, so the push used to send every
     * line of every job on every pass and the pull then wrote the cloud's copy
     * back unconditionally: two phones allowed to see prices re-asserted their
     * own copies at each other for ever, the price moving with every sync
     * (the owner's phone and a crew login flipped Woody's concrete 3 <-> 85
     * twenty-odd times in four days). Only a line somebody changed goes up
     * now, and the pull never writes over one still waiting to.
     */
    val pendingPush: Boolean = false
) {
    /** What this line actually costs: the supplier quote if it exists, the catalog guess if not. */
    val effectiveUnitPrice: Double get() = supplierUnitPrice ?: unitPrice

    val lineTotal: Double get() = quantity * effectiveUnitPrice

    /** True once a real price has replaced the estimate. */
    val isSupplierPriced: Boolean get() = supplierUnitPrice != null
}

@Entity(
    tableName = "job_photos",
    foreignKeys = [
        ForeignKey(entity = Job::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)
    ],
    indices = [Index("jobId")]
)
data class JobPhoto(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val jobId: Long,
    val syncId: String = java.util.UUID.randomUUID().toString(),
    val kind: PhotoKind,
    val filePath: String,
    /** Where this photo lives in cloud storage. */
    val storagePath: String? = null,
    val caption: String = "",
    val takenAt: Long = System.currentTimeMillis(),
    /**
     * Removed from the job -- a STAMP, never a removed row.
     *
     * Photos sync as rows (r51), so a hard delete here would be undone by the
     * next pull: the cloud row would still exist, this phone would have
     * nothing to match it to, and the photo would reappear on the job. The
     * stamp is what travels, and the other devices hide it when they see it.
     *
     * The file and the storage path are deliberately LEFT ALONE. "Removed"
     * means off the job, not shredded: the picture is still in any email
     * already sent, and keeping the path means it can be put back.
     */
    val deletedAt: Long? = null,
    /**
     * Last local change, for the push to compare against the cloud's copy.
     *
     * Without it the push cannot tell a caption edited on this phone from one
     * edited on another and sent down here already -- it would write the
     * stale one back over the new one, which is the same last-write-wins
     * mistake fence_runs carries a clock to avoid.
     */
    val updatedAt: Long = System.currentTimeMillis()
)

@Entity(
    tableName = "inventory_items",
    foreignKeys = [
        ForeignKey(entity = Job::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)
    ],
    indices = [Index("jobId")]
)
data class InventoryChecklistItem(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val jobId: Long,
    val kind: InventoryKind,
    val description: String,
    val checked: Boolean = false,
    val photoPath: String? = null,
    val sortOrder: Int = 0
)

/**
 * Things on the property that aren't fence but change how the job runs:
 * the house, a pool, an easement you can't build in, a tree in the way.
 */
enum class SiteMarkerKind {
    EXISTING_FENCE, HOUSE, POOL, DRIVEWAY, EASEMENT, UTILITY, TREE, SLOPE, OBSTACLE
}

@Entity(
    tableName = "site_markers",
    foreignKeys = [
        ForeignKey(entity = Job::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)
    ],
    indices = [Index("jobId")]
)
data class SiteMarker(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    /** Device-generated identity for cloud sync; Room ids are only unique per phone. */
    val syncId: String = java.util.UUID.randomUUID().toString(),
    val jobId: Long,
    val kind: SiteMarkerKind = SiteMarkerKind.OBSTACLE,
    val x: Float = 0f,
    val y: Float = 0f,
    val label: String = "",
    /**
     * A marker with a size is a BOX; one without is a point.
     *
     * Zero means point, deliberately, rather than a nullable size beside an
     * is_box flag -- two fields that can disagree about whether something is a
     * box is one more thing to keep in step, and a width of zero is not a box.
     * Every marker that existed before this column did has zero and goes on
     * drawing exactly as it did.
     *
     * In FEET, like everything else a person types about a fence, converted to
     * drawing units at paint time by the same scale the runs use. Storing
     * drawing units would make a house change size when the grid was
     * recalibrated.
     */
    val widthFt: Float = 0f,
    val heightFt: Float = 0f,
    /** Degrees clockwise. A house is almost never square to the road. */
    val rotationDeg: Float = 0f,
    /**
     * This phone changed this marker and the cloud has not taken it yet.
     *
     * The same mark [EstimateLineItem.pendingPush] and
     * [ChangeOrder.pendingPush] carry, for the same two reasons, both of which
     * were live on markers until now:
     *
     *  - THE PULL OVERWROTE A DRAG. Markers were pulled with no guard of any
     *    kind -- no mark, no clock -- so the cloud's copy went straight over a
     *    position dragged moments earlier. A pull runs right after a push in
     *    the same pass, and the push's payload is snapshotted before any of it
     *    goes up, so a drag landing in that window was pushed as its OLD
     *    position and then pulled back down.
     *  - TWO PHONES OVERWROTE EACH OTHER FOR EVER. Every marker of every job
     *    went up on every pass from every device, so a phone that had never
     *    touched the house re-sent its stale copy. That is the exact loop line
     *    items and change orders were taken out of.
     *
     * Set by the writes a PERSON makes ([Repository.updateSiteMarker],
     * [Repository.addSiteMarker]) and never by the pull, which has its own
     * unmarked door -- marking in one shared write path would have the pull
     * mark everything it wrote and the ping-pong would simply continue under a
     * new name.
     */
    val pendingPush: Boolean = false
)

/**
 * Extra work agreed after the original estimate ("add another 30 ft").
 * Kept as its own dated, separately-signed record rather than just editing
 * the estimate, so there's proof of what changed and when the customer
 * agreed to it.
 */
@Entity(
    tableName = "change_orders",
    foreignKeys = [
        ForeignKey(entity = Job::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)
    ],
    indices = [Index("jobId")]
)
data class ChangeOrder(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    /** Device-generated identity for cloud sync; Room ids are only unique per phone. */
    val syncId: String = java.util.UUID.randomUUID().toString(),
    val jobId: Long,
    val description: String = "",
    val additionalFeet: Double = 0.0,
    /** What the customer is charged for this change, materials included. */
    val additionalCost: Double = 0.0,
    /**
     * How much of [additionalCost] is materials you have to buy up front.
     * Tracked separately so the suggested deposit covers extra work too --
     * otherwise agreeing to another 40 ft means fronting its material yourself.
     */
    val materialCost: Double = 0.0,
    val signatureImagePath: String? = null,
    /** The signature in cloud storage. Without it a signed order loses its proof on a new phone. */
    val signatureStoragePath: String? = null,
    val signedAt: Long? = null,
    val createdAt: Long = System.currentTimeMillis(),
    /**
     * True once this order was part of a price the customer accepted: it
     * existed when they signed on this phone (EstimateViewModel.captureSignature
     * marks every order then) or when the quote page approval landed (the
     * server marks every order it holds then, change_orders.in_accepted_total).
     * Latches: once true it never goes back, on either side.
     *
     * Why: the engine counts every change order in the grand total, signed or
     * not, so the accepted figure already contains an order that was unsigned
     * at acceptance. JobMoney.extraWorkSinceAcceptance adds orders signed AFTER
     * acceptance on top of that figure -- so an order added while the quote was
     * out and signed the day after the contract was billed twice ($9,710
     * accepted with a $900 order inside it became $10,610). An order carrying
     * this flag is never added again.
     */
    val inAcceptedTotal: Boolean = false,
    /**
     * This phone changed the order and the cloud has not taken the change yet.
     * The same mark [EstimateLineItem.pendingPush] carries, for the same
     * reason and with the same two rules: only a marked order goes up, and the
     * pull writes the cloud's copy over an order that is NOT marked.
     *
     * Without it every order went up on every pass and the pull applied
     * whatever the cloud held, so two writers each re-sent their own copy for
     * ever -- the 198 quantity flip-flops in the audit log are what that looks
     * like on line items. No change order has ever been edited on this
     * company's data (0 rows in audit_log, checked 2026-09-22), so it never
     * bit here; the order sheet is the money evidence for extra work and it
     * should not be waiting to.
     *
     * It is also what makes "editing the terms clears the signature" hold.
     * Clearing is a write of NULL, and a push leaves a null field out of the
     * body entirely (explicitNulls = false), so the server kept the old
     * signed_at and the next pull put it straight back on the edited terms --
     * a signature for $1,200 shown against $3,400. See
     * [signatureClearedAt], which is the half that says so out loud.
     */
    val pendingPush: Boolean = false,
    /**
     * When THIS phone cleared the customer's signature off this order, because
     * its terms were edited (JobDetailViewModel.updateChangeOrder). Null means
     * "this phone is not claiming anything about the signature".
     *
     * Its own field rather than an inference, because the inference is wrong.
     * Clearing has to be sent as an explicit null -- a push leaves a null field
     * out of the body (explicitNulls = false) and the server keeps what it has
     * -- and "send explicit nulls for any marked order that reads unsigned
     * here" would erase a real signature: [pendingPush] is also set by
     * ChangeOrderDao.markAllInAcceptedTotal at an acceptance, which marks every
     * order on the job including one a crew phone signed and this phone has not
     * pulled yet. That is the same erasure that
     * [changeOrdersInSameColumnBatches] was written to stop, and it must not
     * come back through this door.
     *
     * Set only where the signature is actually cleared; cleared only once the
     * server has taken the nulls.
     */
    val signatureClearedAt: Long? = null
) {
    val isSigned: Boolean get() = signatureImagePath != null
}

/**
 * Three checklists per job: the walkthrough done with the customer before
 * anything is dug, the install steps the crew works through, and the closing
 * walkthrough the customer signs off.
 *
 * Two walkthroughs and no more. Ticking an item and then separately marking it
 * "confirmed" was two confirmations for one fact, so people did one or the
 * other and the record meant nothing either way. One tick per item now, and the
 * customer signature at the end is what makes the whole thing binding.
 */
enum class JobStepKind { WALKTHROUGH, INSTALL, FINAL_WALKTHROUGH }

@Entity(
    tableName = "job_steps",
    foreignKeys = [
        ForeignKey(entity = Job::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)
    ],
    indices = [Index("jobId")]
)
data class JobStep(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    /** Device-generated identity for cloud sync; Room ids are only unique per phone. */
    val syncId: String = java.util.UUID.randomUUID().toString(),
    val jobId: Long,
    val kind: JobStepKind,
    val description: String,
    val checked: Boolean = false,
    val sortOrder: Int = 0,
    val completedAt: Long? = null,
    /** Set when the customer confirms this item during the walkthrough. */
    val verifiedWithCustomer: Boolean = false,
    /**
     * Which shipped step this is, so the UI can show it translated.
     *
     * [description] stays the source of truth -- it is what a live job already
     * has recorded, in whatever language it was seeded in, and it is what a
     * hand-typed step will ever have. Null here means exactly that: this row
     * came from a crew member typing their own words (or from a phone that
     * seeded before this column existed), and there is no key to look up, so
     * it is never translated -- only shown as written. Set only at seed time
     * from [DefaultJobSteps], never edited afterward, so a foreman's own wording
     * for a shipped step never quietly gets replaced by the canned text.
     */
    val stepKey: String? = null,
    /**
     * The tick was set here and the cloud has not taken it yet (TickSync.kt).
     * Null on a step from before this column, and on one nobody has touched since
     * the checklist was started here: not known, the next fetch settles it.
     * A bookkeeping mark, never sent.
     */
    val tickOwed: Boolean? = true
)

/**
 * One clock-in/clock-out span on a job.
 *
 * [endedAt] is null while the clock is still running, which is also how the
 * app finds an open shift after the phone has been closed and reopened.
 */
@Entity(
    tableName = "time_entries",
    foreignKeys = [
        ForeignKey(entity = Job::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)
    ],
    indices = [Index("jobId"), Index("employeeId")]
)
data class TimeEntry(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    /** Device-generated identity for cloud sync; Room ids are only unique per phone. */
    val syncId: String = java.util.UUID.randomUUID().toString(),
    val jobId: Long,
    val employeeId: Long? = null,
    val startedAt: Long = System.currentTimeMillis(),
    val endedAt: Long? = null,
    /** Snapshot of the rate when worked, so later raises don't rewrite past job costs. */
    val hourlyRate: Double = 0.0,
    val notes: String = "",
    /**
     * A finished shift is a claim until somebody signs off on it.
     *
     * Hours become pay and become job cost, and both are wrong if the clock ran
     * through a two-hour lunch or somebody forgot to clock out until the next
     * morning. Neither of those is dishonesty -- they are what happens on a
     * site -- but they are why a shift is reviewed before it counts.
     */
    val approvedAt: Long? = null,
    val approvedBy: String = "",
    /** Set when a shift is sent back, with the reason the crew needs to see. */
    val rejectedAt: Long? = null,
    val reviewNote: String = "",
    /**
     * What the clock actually recorded, before the office corrected it.
     *
     * Written by the server, never by this phone. A correction is an
     * addition rather than a replacement: startedAt and endedAt hold the
     * corrected times that pay is computed from, and these hold what the
     * clock said, so a pay dispute has something to be settled from.
     *
     * Null on every shift nobody has corrected, which is almost all of them.
     */
    val originalStartedAt: Long? = null,
    val originalEndedAt: Long? = null,
    /** When the office changed it, and the reason they gave. */
    val correctedAt: Long? = null,
    val correctionReason: String = "",
    /**
     * The unpaid break the office already subtracts from pay and job cost.
     *
     * Null means nobody has recorded a break on this shift -- not the same
     * claim as a recorded break of zero minutes, which is why this has no
     * default. A default of 0 would make every shift ever worked, including
     * every one already sitting in the database before this column existed,
     * assert that no break was taken; only a crew member actually starting
     * and stopping one may set this.
     *
     * [breakStartedAt] and [breakEndedAt] are the record of when; this is the
     * number the office's timesheet and pay math actually read, computed once
     * from the two clocks when the break ends and never touched again.
     */
    val breakMinutes: Int? = null,
    /** Set when the crew member taps Start Break on a running shift. */
    val breakStartedAt: Long? = null,
    /** Set when the crew member taps End Break; this is what freezes [breakMinutes]. */
    val breakEndedAt: Long? = null,
    /**
     * Set when [com.fenceestimator.app.cloud.EntitySync.pushTimeEntries] learns
     * this shift can never go up as it stands -- "NEEDS_WORKER" (see
     * [com.fenceestimator.app.cloud.needsWorkerAssignment], known without ever
     * asking the server) or "SERVER_REJECTED" (a permanent 4xx the server sent
     * back for some other reason). Null means nothing is wrong; retried every
     * sync like any other row. A row marked here is left OUT of the next push
     * -- retrying a rejection the row itself cannot fix, on every sync, is the
     * trap this column exists to close.
     *
     * But a SERVER_REJECTED mark is not for ever. The phone cannot always tell
     * a refusal of the ROW from a server that was briefly unable to take it
     * (see [com.fenceestimator.app.cloud.isDueForPush]), and a mark nobody but
     * a person could clear once tattooed good shifts as broken. So it expires:
     * after [com.fenceestimator.app.cloud.SERVER_REJECTED_RETRY_AFTER_MS] the
     * row is tried once more, and either goes up (mark cleared) or is refused
     * again (mark re-stamped, and the clock starts over). NEEDS_WORKER does not
     * expire -- it is known locally and clears itself the moment the worker
     * resolves.
     */
    val syncBlockedReason: String? = null,
    /**
     * When the server last refused this row, for a SERVER_REJECTED mark -- the
     * clock [com.fenceestimator.app.cloud.isDueForPush] measures the retry
     * window from, so it is re-stamped each time a retry is refused again. For
     * NEEDS_WORKER, when the mark was first set. Also the Time screen's sort
     * order (newest first).
     */
    val syncBlockedAt: Long? = null,
    /**
     * What the server actually said, in its own words, for the Time screen's
     * Fix flow to show verbatim rather than a re-derived guess.
     */
    val syncBlockedDetail: String? = null,
    /**
     * When a person on THIS phone changed who worked the shift (the Time
     * screen's Fix), and the cloud has not yet confirmed holding that change.
     *
     * The only edit a phone can make to a shift after clocking out, and the
     * only reason a shift the cloud already holds is ever written again by
     * [com.fenceestimator.app.cloud.EntitySync.pushTimeEntries]: a non-null
     * value is what earns the row its one PATCH of employee_sync_id, and the
     * PATCH clears it only if it still holds the same value (a second Fix made
     * while the first was in flight is not lost). Null on every other shift,
     * which is why the push no longer rewrites every shift on every sync.
     */
    val workerChangedAt: Long? = null,
    /**
     * The crew member's own answer to a correction of their hours.
     *
     * Written on the server by `acknowledge_my_shift` and `dispute_my_shift`
     * (supabase_shift_dispute.sql), which both check that the caller IS the
     * person the shift belongs to. Never written by this phone: they arrive on
     * the pull and nothing pushes them back.
     *
     * [correctionSeenAt] is only that they looked at it. [correctionDisputedAt]
     * and [disputeNote] are them saying the corrected hours are wrong -- which
     * changes no time and no pay, by design, because rewriting the record on a
     * disagreement is how it stops being a record. All three were reaching the
     * database and being read by nothing here, so a crew member could object
     * and be told by the owner that nothing had arrived.
     *
     * [disputeNote] is non-null for the same reason [correctionReason] is: the
     * column is nullable and null on most rows, "" and null both mean nothing
     * was said, and one shape for both keeps a `?: ""` out of every reader.
     */
    val correctionSeenAt: Long? = null,
    val correctionDisputedAt: Long? = null,
    val disputeNote: String = "",
    /**
     * Clocked on this phone and not in the cloud yet, so this is the only copy
     * of somebody's hours. Set by clocking in; cleared when the cloud takes the
     * shift or sends it back. Null on a shift from before this column, and on
     * one that came from the cloud. A bookkeeping mark, never sent.
     */
    val uploadOwed: Boolean? = null,
    /**
     * Where the phone was at Clock In and at Clock Out, when the company
     * records it ([com.fenceestimator.app.ui.crew.ClockLocation]). One fix per
     * punch, nothing between them.
     *
     * The `...Fix` column says what happened: null = not asked (the company
     * does not record it, or the shift is older than this column), "ok" = a
     * fix is in the four columns beside it, "refused" / "unavailable" = asked
     * and none was had, the punch saved anyway. Distance is from the job's own
     * map point at the time of the punch, null when the job had none.
     *
     * Written once, by the phone that ran the shift, and sent only on the
     * shift's insert (supabase_r122 refuses a later change).
     */
    val clockInLat: Double? = null,
    val clockInLng: Double? = null,
    val clockInAccuracyM: Double? = null,
    val clockInDistanceFt: Int? = null,
    val clockInFix: String? = null,
    val clockOutLat: Double? = null,
    val clockOutLng: Double? = null,
    val clockOutAccuracyM: Double? = null,
    val clockOutDistanceFt: Int? = null,
    val clockOutFix: String? = null
) {
    val isRunning: Boolean get() = endedAt == null

    /**
     * Signing out now would lose these hours. A running shift always counts: no
     * running shift is ever sent. One the server refuses as it stands does not,
     * or nobody could sign out until somebody fixed it (see [UnsyncedSummary]).
     */
    val isOnlyOnThisPhone: Boolean get() = !isSyncBlocked && (isRunning || uploadOwed == true)

    /** True once a permanent rejection has been recorded and not yet cleared. */
    val isSyncBlocked: Boolean get() = syncBlockedReason != null

    /** A break has been started on this shift and not yet ended. */
    val isOnBreak: Boolean get() = breakStartedAt != null && breakEndedAt == null

    /** A break was taken (started and stopped) on this shift, whatever its length. */
    val hasRecordedBreak: Boolean get() = breakMinutes != null

    /** Finished, and neither approved nor sent back yet. */
    val isAwaitingApproval: Boolean
        get() = endedAt != null && approvedAt == null && rejectedAt == null

    val isApproved: Boolean get() = approvedAt != null
    val isRejected: Boolean get() = rejectedAt != null && approvedAt == null

    /**
     * The crew member has objected to the hours as they stand NOW.
     *
     * An objection is measured against the correction it answers, which is the
     * same test the server's own read-back applies (`my_shift_answer`, in
     * supabase_shift_answer_readback.sql): one raised before the most recent
     * correction was about times that have since changed, so it no longer
     * stands. Without that comparison the two would disagree -- the phone
     * would keep showing an objection the server already treats as answered --
     * and correcting a shift a second time to settle a disagreement would
     * leave the old objection open for ever with nothing able to clear it.
     *
     * A dispute with no correction recorded still counts. That is what the
     * server does too, and a shift whose correction columns never arrived is
     * not a reason to hide the person's words.
     */
    val hasOpenDispute: Boolean
        get() {
            val objectedAt = correctionDisputedAt ?: return false
            val changedAt = correctedAt ?: return true
            return objectedAt >= changedAt
        }

    val hours: Double
        get() = ((endedAt ?: System.currentTimeMillis()) - startedAt)
            .coerceAtLeast(0L) / 3_600_000.0

    /**
     * The recorded unpaid break, in hours -- the office's `breakHoursOf(t)`
     * (website/dashboard.html).
     *
     * Zero when nobody recorded a break, which is NOT the same claim as a
     * recorded break of zero minutes. [hasRecordedBreak] is where that
     * distinction lives and it is asked HERE, once, so that no pay path ever
     * writes `breakMinutes ?: 0` -- that `?: 0` is the Kotlin spelling of the
     * `||0` the office keeps out of its own call sites for exactly this
     * reason: it would make every shift worked before the column existed
     * assert that no break was taken.
     */
    val breakHours: Double get() = if (hasRecordedBreak) (breakMinutes ?: 0) / 60.0 else 0.0

    /**
     * Clock hours minus a recorded unpaid break -- the office's
     * `paidHoursOf(t) = Math.max(0, hoursOf(t) - breakHoursOf(t))`.
     *
     * The one door both money figures below go through, rather than each
     * spelling the subtraction out again: two copies of this arithmetic is two
     * places for the floor or the null check to be dropped from.
     *
     * Floored at zero, as the office's `Math.max(0, ...)` is. A break typed in
     * by hand that is longer than the shift -- or a shift whose end time was
     * later corrected downwards past it -- must not produce NEGATIVE hours,
     * which in a summed figure would quietly subtract from somebody else's pay.
     */
    val paidHours: Double get() = (hours - breakHours).coerceAtLeast(0.0)

    /**
     * Hours that actually count -- towards pay and towards what this job cost.
     *
     * Unapproved time is deliberately zero rather than provisional. A job cost
     * built on hours nobody has checked reads as fact on the reports screen,
     * and the whole point of the review is that it might be wrong.
     *
     * Approved time is [paidHours], not [hours]. This read the raw clock, so a
     * crew member who recorded a thirty-minute break saw 8.0 h x rate on their
     * phone and was paid 7.5 h by the office -- one shift, two figures, and the
     * phone's was the one the crew believed. The column was always arriving:
     * [breakMinutes] and [hasRecordedBreak] were declared, synced and read by
     * the office's pay math, and read by nothing on any pay path here. Raised
     * five separate times before it was found.
     */
    val payableHours: Double get() = if (isApproved) paidHours else 0.0

    val laborCost: Double get() = payableHours * hourlyRate

    /**
     * What the shift is worth if approved as it stands -- shown to the reviewer.
     *
     * Break-subtracted, deliberately, for one reason: this is a PREDICTION of
     * [laborCost], and the person reading it is deciding whether to make that
     * prediction true. A claimed figure higher than what approving actually
     * pays would mislead the only person in a position to catch a wrong shift.
     * The office shows the same thing -- its time table prices every shift,
     * approved or not, at `paidHoursOf(t) * rate`.
     *
     * The HOURS shown beside this on the review screen stay [hours], the raw
     * clock, exactly as the office's own hours column does. The break is then
     * visible as the gap between the two figures rather than hidden inside
     * both of them.
     *
     * ZERO ON A SHIFT THAT HAS BEEN SENT BACK. The sentence above is the
     * whole reason: this is a prediction of what approving it would pay, and
     * a rejected shift is not awaiting that decision -- it has had one. It
     * went on pricing a sent-back shift at full value, so the one figure on
     * the review screen that is supposed to say "this is what it costs you
     * to say yes" said it about a shift nobody was being asked to say yes
     * to. [payableHours] has always gated on approval, so [laborCost] and
     * CrewPay were never wrong; this figure was the gap.
     */
    val claimedCost: Double get() = if (isRejected) 0.0 else paidHours * hourlyRate
}

@Entity(tableName = "employees")
data class Employee(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    /** Device-generated identity for cloud sync; Room ids are only unique per phone. */
    val syncId: String = java.util.UUID.randomUUID().toString(),
    val name: String = "",
    val role: String = "",
    val payType: PayType = PayType.HOURLY,
    val hourlyRate: Double = 0.0,
    /** Paid per linear foot installed, used when [payType] is PER_FOOT. */
    val perFootRate: Double = 0.0,
    /**
     * Whether this person may clock in.
     *
     * TRUE BY DEFAULT, and that is the answer to what March asked for on
     * 6 Nov 2026: "everyone should be able to clock in". The few who should not
     * are switched off one at a time, rather than the many who should being
     * switched on.
     *
     * It replaces two things that both decided this badly: a crew/not-crew
     * ROLE split, and SettingsStore.ownerClockInEnabled -- a DataStore switch,
     * so per PHONE rather than per person, which says nothing about who may
     * clock in on a shared handset.
     *
     * A real edit by a real person, so it moves the row's clock like any other
     * field (see supabase_r68_can_clock_in_per_person.sql).
     */
    val canClockIn: Boolean = true,
    val phone: String = "",
    val email: String = "",
    val notes: String = "",
    /**
     * Still on the crew.
     *
     * Somebody who leaves is marked inactive rather than deleted: they vanish
     * from crew lists and assignment pickers and can no longer sign in, but
     * every hour they worked and every job they cost stays intact and still
     * counts in reports. Deleting them would take the payroll record with them,
     * which is the one thing you cannot afford to lose about a former employee.
     */
    val isActive: Boolean = true,
    val deactivatedAt: Long? = null,
    /**
     * The account that signs in as this person, when there is one.
     *
     * Without it the app cannot tell whose shift it is looking at: clocking in
     * records against the job's ASSIGNED employee rather than whoever is
     * holding the phone. That is why "nobody approves their own hours" has to
     * fall back to matching email addresses, and why it cannot be enforced in
     * the database. With this filled in, it is a fact instead of a guess.
     */
    val profileId: String = "",
    /**
     * This row as last taken from, or given to, the cloud (JSON, CrewListSync.kt),
     * so the sync can tell what was changed here. Null: cannot tell, and then
     * the cloud's copy wins. [MADE_HERE]: added on this phone, not seen in the
     * cloud yet.
     *
     * Holds pay, so it is wiped with it (EmployeeDao.scrubMoneyExcept). Never sent.
     */
    val cloudBase: String? = null
)

/** [Employee.cloudBase] of somebody added on this phone: an empty snapshot. */
const val MADE_HERE = "{}"

@Entity(
    tableName = "expenses",
    foreignKeys = [
        ForeignKey(entity = Job::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)
    ],
    indices = [Index("jobId")]
)
data class Expense(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    /** Device-generated identity for cloud sync; Room ids are only unique per phone. */
    val syncId: String = java.util.UUID.randomUUID().toString(),
    val jobId: Long,
    val category: ExpenseCategory = ExpenseCategory.OTHER,
    val description: String = "",
    val amount: Double = 0.0,
    val date: Long = System.currentTimeMillis()
)

@Entity(
    tableName = "punch_list_items",
    foreignKeys = [
        ForeignKey(entity = Job::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)
    ],
    indices = [Index("jobId")]
)
data class PunchListItem(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    /** Device-generated identity for cloud sync; Room ids are only unique per phone. */
    val syncId: String = java.util.UUID.randomUUID().toString(),
    val jobId: Long,
    val description: String = "",
    val resolved: Boolean = false,
    val createdAt: Long = System.currentTimeMillis(),
    val resolvedAt: Long? = null,
    val photoPath: String? = null,
    /** See [JobStep.tickOwed]. */
    val tickOwed: Boolean? = true
)

/** How money arrived. Card payments post themselves; the rest are recorded by hand. */
enum class PaymentMethod(val label: String) {
    CARD("Card"),
    CASH("Cash"),
    CHECK("Check"),
    BANK_TRANSFER("Bank transfer"),
    OTHER("Other")
}

/**
 * One movement of money on a job, with the date it actually happened.
 *
 * Built because "Collected this month" could not be answered without it. The
 * report used to sum each job's lifetime `amountPaid` and attribute the whole
 * figure to a single job timestamp -- so a job edited today dragged every
 * payment it had ever taken into this month, and because that timestamp is a
 * sync artifact it differed between devices. Two phones showed two numbers for
 * the same company and both were wrong.
 *
 * A payment is an event with a date. Totals are sums of events, and a period
 * total is the events inside it. That is the only arrangement where every
 * device agrees and the figure means what it says.
 *
 * Refunds are rows too, with a negative [amount], so the ledger reads as a
 * statement rather than needing a second table to reconcile against.
 */
@Entity(
    tableName = "payment_records",
    foreignKeys = [
        ForeignKey(entity = Job::class, parentColumns = ["id"], childColumns = ["jobId"], onDelete = ForeignKey.CASCADE)
    ],
    indices = [Index("jobId"), Index("receivedAt")]
)
data class PaymentRecord(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val syncId: String = java.util.UUID.randomUUID().toString(),
    val jobId: Long,
    /** Negative for a refund. */
    val amount: Double,
    val method: PaymentMethod = PaymentMethod.OTHER,
    /** When the money moved -- not when the row was written. This is what reports bucket on. */
    val receivedAt: Long = System.currentTimeMillis(),
    /** Check number, Stripe payment id, whatever identifies it on a statement. */
    val reference: String = "",
    val note: String = "",
    val recordedBy: String = ""
) {
    val isRefund: Boolean get() = amount < 0.0
}

/**
 * How many PER_FOOT workers share a job's footage, as last answered by the
 * server's per_foot_crew_count(). Cached so a crew phone out of signal still
 * splits per-foot pay the way it did the last time it could ask.
 *
 * A head count, not money: no rate or amount is ever stored here. Keyed by the
 * job's syncId so it survives a local id change on re-download.
 */
@Entity(tableName = "job_pay_shares")
data class JobPayShare(
    @PrimaryKey val jobSyncId: String,
    val perFootCrewCount: Int,
    val fetchedAt: Long = System.currentTimeMillis()
)

/**
 * A neighbour's enquiry taken down on a job site by a crew member who has been
 * given CAPTURE_ENQUIRY -- the owner's "capture only" answer (a crew member
 * records it, the OFFICE prices it).
 *
 * Its own table, and nothing else: not a [Job], not a fence run. A crew phone
 * has no insert path for jobs (JobSync leaves a job it has never seen from the
 * cloud alone), and a local Job row would carry every pricing column with its
 * default on a phone that must never hold a price. This row has no money field
 * of ANY kind -- no price, rate, total, deposit or tax -- and EnquiryCaptureTest
 * holds the entity, the payload and the screen to that. It reaches the office
 * through one RPC (crew_capture_enquiry) as an ordinary DRAFT lead.
 *
 * Written here first, sent afterwards: a garden is exactly where there is no
 * signal, and a capture lost for want of bars is worse than no feature, because
 * somebody has been promised a call. [sentAt] is stamped only when the server
 * has taken it; until then it is on this phone, whole.
 *
 * A crew member can correct a capture until the office has it ([sentAt] null
 * and nothing mid-send) and can never delete one: there is no delete query for
 * this table anywhere (the wipe on an account change is clearAllTables, which
 * is the system's, not the person's).
 *
 * The server's copy is never read back. The phone does not ask what the office
 * did with it -- so nothing the office later attaches to that lead, a price
 * above all, has any way to reach the person who captured it.
 */
@Entity(
    tableName = "enquiry_captures",
    indices = [Index(value = ["syncId"], unique = true)]
)
data class EnquiryCapture(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    /**
     * Generated here, once, and sent as the lead's own sync id. It is what
     * makes a retry harmless: the server answers a second send of the same id
     * with "already have it" instead of a second lead.
     */
    val syncId: String = java.util.UUID.randomUUID().toString(),
    /**
     * The company this phone was signed in to when it was captured. A capture
     * is only ever sent, listed or counted as waiting under THAT company: a
     * phone that changes hands between two businesses must never deliver one
     * company's neighbour to the other (the wipe on an account change is
     * withheld while anything is unsent, so it can still be here).
     */
    val companyId: String = "",
    val customerName: String = "",
    val phone: String = "",
    val email: String = "",
    val address: String = "",
    /** A [FenceType] name, or "" for "not sure". Text so an unknown future value survives. */
    val fenceType: String = "",
    /** A rough length in feet, or null for "not sure". A guess, never a measurement. */
    val approxFeet: Int? = null,
    val notes: String = "",
    /** When the enquiry was taken -- the moment that starts the office's call-back clock. */
    val capturedAt: Long = System.currentTimeMillis(),
    /** When the server took it. Null until then; stamped once, never cleared. */
    val sentAt: Long? = null,
    /**
     * Set while a send is in flight, so two passes cannot send it twice and an
     * edit cannot slip in between the read and the send. Stale after
     * [CLAIM_LIFETIME_MS], so a process that died mid-send does not hold it.
     */
    val sendingSince: Long? = null,
    /**
     * Set when the server refused this capture for good (not allowed, or a
     * field it will not take). It stays on the phone, whole, and shows why --
     * never deleted, never retried on its own.
     */
    val rejectedAt: Long? = null,
    val rejectedWhy: String = ""
) {
    val isSent: Boolean get() = sentAt != null

    companion object {
        /** How long a send may hold a capture before it counts as abandoned. */
        const val CLAIM_LIFETIME_MS: Long = 2 * 60 * 1000L

        /** Photos on one capture. They are uploaded over the crew's own data, in a yard. */
        const val MAX_PHOTOS = 8
    }
}

/**
 * One photo on an [EnquiryCapture]. A file on this phone until it is uploaded
 * to the office's job folder (`{company}/{lead}/photo/` -- the folder the
 * office's job sheet already lists), after which [storagePath] says where.
 *
 * Added, never removed: a crew member can attach more photos to a capture
 * they have not sent yet, and cannot take one off.
 */
@Entity(
    tableName = "enquiry_capture_photos",
    foreignKeys = [
        ForeignKey(
            entity = EnquiryCapture::class,
            parentColumns = ["id"],
            childColumns = ["captureId"],
            onDelete = ForeignKey.CASCADE
        )
    ],
    indices = [Index("captureId"), Index(value = ["syncId"], unique = true)]
)
data class EnquiryCapturePhoto(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val captureId: Long,
    val syncId: String = java.util.UUID.randomUUID().toString(),
    val filePath: String,
    /** Where it lives in cloud storage. Null until uploaded; [FILE_GONE] if the file was lost first. */
    val storagePath: String? = null
) {
    companion object {
        /**
         * Stored in place of a path when the photo's file no longer exists on
         * this phone before it was uploaded (storage cleared). It cannot ever
         * go up, and leaving it null would show "photos still uploading" for
         * ever.
         */
        const val FILE_GONE = "gone"
    }
}
