package com.fenceestimator.app.data

import androidx.room.withTransaction
import com.fenceestimator.app.cloud.editedFrom
import com.fenceestimator.app.cloud.savedOver
import com.fenceestimator.app.guest.GuestMarker
import com.fenceestimator.app.guest.GuestWriteGuard
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.firstOrNull
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext

/**
 * What is on this phone that the cloud has never seen, in numbers a person
 * can read rather than a boolean.
 *
 * Exists for exactly one moment: telling someone whose data is about to be
 * wiped, or who is about to sign out, what that would actually cost them.
 */
data class UnsyncedSummary(
    val jobs: Int,
    val files: Int,
    /**
     * Shifts the server has permanently refused (see [TimeEntry.isSyncBlocked]).
     * Deliberately NOT part of [isEmpty]: these can never go up as they
     * stand, so counting them the same as real unsynced work would make
     * signing out impossible forever over a row a retry cannot fix. They are
     * still carried here so a caller that wants to DISCLOSE them (the
     * sign-out dialog) can, without conflating "waiting to upload" with
     * "will never upload."
     */
    val blockedTimeEntries: Int = 0,
    /** Shifts only this phone holds, a running clock included (see [TimeEntry.isOnlyOnThisPhone]). */
    val shifts: Int = 0
) {
    val isEmpty: Boolean get() = jobs == 0 && files == 0 && shifts == 0
}

/**
 * Whether this phone holds an edit to [job] that the cloud has not got.
 *
 * Never stamped (a job made here and never pushed), or edited since the
 * stamp. A local edit moves [Job.updatedAt] to the device clock
 * (Repository.updateJob); a push stamps [Job.lastSyncedAt] after it; and a
 * pull that writes the cloud's copy sets both to the cloud's own updated_at
 * (JobSync's toLocalJob and mergeOnto), so a pulled job nobody touched reads
 * as synced -- which it is.
 *
 * It did not, before: only a push stamped, and a job the office made was
 * never pushed from here, so every one of them counted as unsynced work on
 * every phone for ever. The sign-out warning that protects a signature taken
 * in a yard with no signal cried wolf on every handset, and the button people
 * learned to tap was the one that signs out anyway.
 *
 * Top level and pure so a test can hold the pull's stamp to it.
 */
internal fun jobHoldsUnpushedEdit(job: Job): Boolean =
    job.lastSyncedAt == null || job.updatedAt > job.lastSyncedAt

/**
 * The time to stamp on an edit made here to [job]: [now], but always past the
 * clock the job already carries.
 *
 * That clock is the server's after a sync. On a phone running even a little
 * behind it, the device's own time was older than the copy just taken, so the
 * edit did not count as one ([jobHoldsUnpushedEdit]), was never sent, and the
 * next copy from the cloud replaced it without a word.
 */
internal fun editClock(job: Job, now: Long = System.currentTimeMillis()): Long =
    clockAfter(maxOf(job.updatedAt, job.lastSyncedAt ?: 0L), now)

/**
 * When the job was finished, for an edit made here: the stamp [next] carries,
 * else the one the stored row ([before]) holds, else [now] if this edit is the
 * one that marks it COMPLETED.
 *
 * The server stamps completed_at itself (r47) and the phone never sends it,
 * so a job finished on this phone had no stamp until some later pull brought
 * one. In between, the review card could not tell it from a job finished
 * before stamps existed and offered the hand-written request, while the
 * office's automatic one was on its way: the customer was asked twice. The
 * pull still takes the server's stamp over this one whenever it has one.
 *
 * A stamp already stored is never dropped: a screen's copy of the job can be
 * older than the row, and the cloud never clears one either.
 */
internal fun finishStamp(next: Job, before: Job?, now: Long = System.currentTimeMillis()): Long? =
    next.completedAt ?: before?.completedAt
        ?: now.takeIf { next.status == JobStatus.COMPLETED && before != null && before.status != JobStatus.COMPLETED }

/** [editClock]'s rule for anything else compared with the cloud by its clock: a fence, a tier, a price. */
internal fun clockAfter(carried: Long, now: Long = System.currentTimeMillis()): Long = maxOf(now, carried + 1)

/**
 * What happened when a crew member tapped End Break, spelled out so the
 * screen can say why nothing was saved instead of guessing from a null.
 */
sealed class BreakResult {
    /** No shift is running on this job right now. */
    object NoRunningShift : BreakResult()
    /** No break was started on the running shift, so there is nothing to end. */
    object NoBreakRunning : BreakResult()
    /** Refused: ending it now would record more break minutes than the shift has run. */
    object TooLong : BreakResult()
    /** Saved. Carries the entry with breakMinutes now frozen. */
    data class Ended(val entry: TimeEntry) : BreakResult()
}

/**
 * What happened when a crew member tried to correct a capture they had taken.
 * Spelled out so the screen can say which of the three it was instead of
 * guessing from a zero.
 */
enum class EnquiryEditResult {
    /** The correction landed. */
    SAVED,
    /** No such capture on this phone. */
    NOT_FOUND,
    /** The office already has it. A correction made here would only be a lie about what they hold. */
    LOCKED_SENT,
    /** It is being sent this moment; trying again in a few seconds will work. */
    BUSY_SENDING
}

class Repository(private val db: AppDatabase) {

    /**
     * Fires whenever any synced table changes on this phone.
     *
     * The pusher used to watch jobs alone, so a payment, a drawing, a line
     * item, a walkthrough tick or a clocked shift sat on the phone until the
     * next heartbeat -- up to a minute in the foreground -- and the other
     * phone did not hear about it until then. This is the "needs a refresh"
     * feeling, and it was real.
     */
    fun observeAnyChange(): kotlinx.coroutines.flow.Flow<Unit> = kotlinx.coroutines.flow.callbackFlow {
        val observer = object : androidx.room.InvalidationTracker.Observer(SyncTables.ALL.toTypedArray() + "payment_records" + "jobs") {
            override fun onInvalidated(tables: Set<String>) { trySend(Unit) }
        }
        db.invalidationTracker.addObserver(observer)
        awaitClose { db.invalidationTracker.removeObserver(observer) }
    }

    /**
     * Who is deleting things on this device, recorded on the tombstone so the
     * trash can say who to ask about a record before restoring it. Set by the
     * app when the session resolves; blank when working signed-out alone.
     */
    var deletingUser: String = ""

    /**
     * Whether the CURRENT session is an ephemeral guest demo, right now --
     * the single fact [guardWrite] refuses every gated write on. See
     * [com.fenceestimator.app.guest.GuestWriteGuard] for the question this
     * answers and does not answer (never the real permission system), and
     * for that file's STATUS section on what follows from the paragraph
     * below.
     *
     * NOT CURRENTLY SET BY ANYTHING. It is a plain settable flag, same shape
     * as [deletingUser] just above -- but unlike [deletingUser], which
     * FenceEstimatorApp does keep current (it reacts to `session.state` and
     * assigns `repository.deletingUser = it.email.orEmpty()`), nothing in
     * this app ever writes to this property. It is declared here, read by
     * [guardWrite] on every call, and initialized to `false`; that is the
     * whole list of places it appears as an lvalue. The design intent, for
     * when that changes, is the same shape: the app shell would assign it
     * reactively off `session.state.isGuestDemo` (itself following
     * GuestSession's persisted flag -- SettingsStore.profile via
     * com.fenceestimator.app.guest.GuestSession.isActive -- through
     * SessionManager.watchGuestFlag), the same way and in the same collector
     * that already assigns [deletingUser]. Repository holds only an
     * AppDatabase; it has no SettingsStore (a Context-backed DataStore) of
     * its own to read, and re-deriving this with a suspend read before every
     * single write in the file would make every write -- most of which are
     * for a signed-in real user and will answer "no" -- pay for a disk read
     * to find that out. Checking a field costs nothing; the field just never
     * gets set to anything but its initial value today.
     *
     * Defaults to false: a build that never sets this behaves exactly as
     * Repository did before this guard existed, rather than refusing every
     * write for every real user, which is the one failure mode this can never
     * be allowed to have. THE DEFAULT BEING SAFE DOES NOT MEAN THE WIRING IS
     * OPTIONAL -- until something sets this to true when a guest demo is
     * actually running, every write below still succeeds for a guest exactly
     * as it does today, and this whole file is inert. That is deliberate, not
     * merely unfinished -- see [com.fenceestimator.app.guest.GuestWriteGuard]'s
     * STATUS section for why arming it needs the silent-swallow-or-crash
     * question answered in the view models first, and is the owner's call.
     */
    @Volatile
    var isGuestSession: Boolean = false

    /**
     * The one gate a write in this file passes through to run -- see
     * [com.fenceestimator.app.guest.GuestWriteGuard] for why a throw is the
     * contract, what [bypass] may and may not be used for, and what "one
     * gate" is actually able to guarantee given this file's own shape (a
     * private function every write CAN call, not one Room or the Kotlin
     * compiler forces a write to call -- see the wave report's honesty note
     * about what would close that remaining gap).
     *
     * `suspend inline` so [action] -- almost always a single suspend DAO call
     * -- is spliced directly into the caller with no extra suspension point
     * or allocation, the same shape `androidx.room.withTransaction` (already
     * used throughout this file) already uses for the same reason.
     */
    private suspend inline fun <T> guardWrite(operation: String, bypass: Boolean = false, action: suspend () -> T): T {
        GuestWriteGuard.check(operation, isGuestSession, bypass)
        return action()
    }

    /** Flushes pending writes to disk so a raw copy of the DB file for backup is complete. */
    suspend fun checkpointForBackup() = db.checkpoint()

    private val jobDao = db.jobDao()
    private val fenceRunDao = db.fenceRunDao()
    private val materialDao = db.materialItemDao()
    private val lineItemDao = db.estimateLineItemDao()
    private val manufacturerDao = db.manufacturerDao()
    private val pricingTierDao = db.pricingTierDao()
    private val jobPhotoDao = db.jobPhotoDao()
    private val inventoryItemDao = db.inventoryItemDao()
    private val employeeDao = db.employeeDao()
    private val expenseDao = db.expenseDao()
    private val punchListDao = db.punchListDao()
    private val jobStepDao = db.jobStepDao()
    private val fieldChangeDao = db.fieldChangeDao()
    private val changeOrderDao = db.changeOrderDao()
    private val siteMarkerDao = db.siteMarkerDao()
    private val timeEntryDao = db.timeEntryDao()
    private val pendingDeletionDao = db.pendingDeletionDao()
    private val syncMaintenanceDao = db.syncMaintenanceDao()
    private val paymentRecordDao = db.paymentRecordDao()
    private val buildTemplateDao = db.buildTemplateDao()
    private val jobPayShareDao = db.jobPayShareDao()
    private val enquiryCaptureDao = db.enquiryCaptureDao()
    private val runJoinDao = db.runJoinDao()

    /** The job list. Leaves out jobs kept after their person was taken off them -- see [observeHeldJobs]. */
    fun observeJobs(): Flow<List<Job>> = jobDao.observeAll()
    fun observeJob(id: Long): Flow<Job?> = jobDao.observeById(id)
    suspend fun getJob(id: Long): Job? = jobDao.getById(id)
    suspend fun getJobsScheduledBetween(startMillis: Long, endMillis: Long): List<Job> = jobDao.getScheduledBetween(startMillis, endMillis)
    /** Every job on the phone, held ones included -- what sync and the sign-out guard must see. */
    suspend fun getAllJobs(): List<Job> = jobDao.getAll()

    /** Whether a job made on this phone may carry [Job.siteAccess] and [Job.secondPhone]. */
    suspend fun serverKeepsSiteAccess(): Boolean = jobDao.anySiteAccess()

    /**
     * Jobs this phone keeps after its person was taken off them
     * ([Job.accessEndedAt]), most recently lost first. Not work any more, so
     * not in [observeJobs] -- but never deleted: a shift running on one can
     * still be clocked out (it opens by id), its shifts still upload, and
     * anything not sent yet goes up the moment access comes back.
     */
    fun observeHeldJobs(): Flow<List<Job>> = jobDao.observeHeld()

    /** Every job this phone may still see -- for readers that act on work: alerts, summaries. */
    suspend fun getVisibleJobs(): List<Job> = jobDao.getVisible()

    /**
     * Hides and brings back jobs as JobSync's crew-scoped pull decided
     * (planJobHolds), in one transaction so the list never shows half a
     * decision. Bookkeeping: no job's updatedAt moves, so nothing here reads
     * as an edit owed to the cloud. Chunked below SQLite's bound-variable
     * limit, which a phone holding a company's whole history could reach.
     *
     * @return how many rows actually changed; zero when the plan was already
     *   in force, so a pass that decides the same thing again writes nothing
     *   and wakes nothing (observeAnyChange watches this table).
     */
    suspend fun applyJobHolds(
        hide: Collection<String>,
        unhide: Collection<String>,
        unhideAll: Boolean,
        at: Long
    ): Int = db.withTransaction {
        var changed = 0
        if (unhideAll) {
            changed += jobDao.clearAllAccessEnded()
        } else {
            unhide.distinct().chunked(HOLD_CHUNK).forEach { changed += jobDao.clearAccessEnded(it) }
        }
        hide.distinct().chunked(HOLD_CHUNK).forEach { changed += jobDao.markAccessEnded(it, at) }
        changed
    }

    private companion object {
        /** Sync ids bound per statement -- well under SQLite's 999 variable limit. */
        const val HOLD_CHUNK = 500
    }
    /**
     * [bypass] is granted whenever [job] already carries BOTH of
     * [GuestMarker]'s markers -- i.e. this insert came from GuestSeeder. Not
     * strictly needed: the app starts a guest session by seeding FIRST and
     * only then stamping SettingsStore's guest flag (see
     * MainActivity.onTryGuest), so [isGuestSession] is still false for the
     * whole seed pass and every one of these inserts would sail through with
     * no bypass at all. Granted anyway, keyed on the same pair of markers
     * [GuestWipe] already trusts to find these exact rows again, because a
     * guard whose only defense is "nothing has reordered two lines in
     * MainActivity" is not a guard -- it is a hope. This one holds even if
     * that ordering ever changes, and it cannot be reused by accident: no
     * other caller in this app constructs a Job with both markers set.
     */
    suspend fun createJob(job: Job): Long =
        guardWrite("createJob", bypass = GuestMarker.isGuestSeeded(job)) { jobDao.insert(job) }

    /**
     * A copy of a job (ui/jobs/JobCopy): the job, its sides and the lines
     * somebody typed, all or none, so a failure leaves no half-copied draft.
     * [lines] pairs each line with the index in [runs] of its side, or null.
     * Returns the new job's id.
     */
    suspend fun createJobCopy(job: Job, runs: List<FenceRun>, lines: List<Pair<EstimateLineItem, Int?>>): Long =
        guardWrite("createJobCopy") {
            db.withTransaction {
                val jobId = jobDao.insert(job)
                val runIds = runs.map { fenceRunDao.insert(it.copy(jobId = jobId, cloudBase = null)) }
                lines.forEach { (item, at) ->
                    lineItemDao.insert(item.copy(jobId = jobId, fenceRunId = at?.let(runIds::get), pendingPush = true))
                }
                jobId
            }
        }
    suspend fun updateJob(job: Job) =
        guardWrite("updateJob") {
            val before = if (job.completedAt == null) jobDao.getById(job.id) else null
            jobDao.update(job.copy(updatedAt = editClock(job), completedAt = finishStamp(job, before)))
        }

    /**
     * An edit made here, put on the job as it is at that moment, in one
     * transaction. [updateJob] writes the whole row it is handed, and a screen's
     * copy is always a little behind: a box is saved on every letter, so the
     * first letter in the next box, or a switch tapped right after, brought the
     * old text of the last one back. [change] may return null to leave the job.
     */
    suspend fun editJob(jobId: Long, change: (Job) -> Job?): Job? = guardWrite("updateJob") {
        updateJobAtomically(jobId) { now -> change(now)?.let { it.copy(updatedAt = editClock(now)) }
            ?.let { it.copy(completedAt = finishStamp(it, now)) } }
    }

    /**
     * Writes a job pulled from the cloud WITHOUT touching updatedAt -- the
     * cloud's timestamp has to survive, otherwise every download would look
     * locally-newer on the next pass and ping-pong back up forever.
     */
    suspend fun updateJobFromCloud(job: Job) = jobDao.update(job)

    /** See [JobDao.markMoneyless]. */
    suspend fun markJobsMoneyless(): Int = jobDao.markMoneyless()

    suspend fun updateJobSyncStamp(jobId: Long, syncedAt: Long) {
        jobDao.getById(jobId)?.let { jobDao.update(it.copy(lastSyncedAt = syncedAt)) }
    }
    /**
     * Deletes locally and records that the cloud copy must go too.
     *
     * Deleting used to be local-only, so the row survived in Supabase and the
     * next sync pulled it straight back as "a job this phone is missing" --
     * which is why deleted jobs kept reappearing.
     */
    suspend fun deleteJob(job: Job) = guardWrite("deleteJob") {
        jobDao.delete(job)
        pendingDeletionDao.insert(PendingDeletion(syncId = job.syncId, tableName = "jobs", deletedBy = deletingUser))
    }

    /**
     * Hours clocked on this job, in decimal hours, for the delete confirmation
     * to name honestly instead of the confirmation just saying "time entries"
     * with no idea how much work that actually is.
     *
     * Returns null on a read failure rather than 0.0 -- a wiped-out count that
     * silently reads as "no hours at risk" is exactly the failure this exists
     * to prevent, so a failure to count must never be mistaken for a real zero.
     *
     * A running (not yet clocked out) entry counts its elapsed time so far,
     * since that work has genuinely happened even though the shift is not
     * closed out yet.
     *
     * [TimeEntry] carries no per-row synced flag -- unlike [Job.lastSyncedAt],
     * [com.fenceestimator.app.cloud.EntitySync] pushes this whole table on
     * every pass rather than tracking which rows already reached the cloud --
     * so this can only report how many hours exist, never how many of them
     * are still only on this phone. `TimeEntry.CASCADE` from `jobs` means every
     * one of these is destroyed the instant the job row is, together with
     * whichever of them the office has never seen.
     */
    suspend fun recordedHoursForJob(jobId: Long): Double? = try {
        val now = System.currentTimeMillis()
        timeEntryDao.getForJob(jobId).sumOf { entry ->
            ((entry.endedAt ?: now) - entry.startedAt).coerceAtLeast(0L) / 3_600_000.0
        }
    } catch (e: kotlinx.coroutines.CancellationException) {
        throw e
    } catch (e: Exception) {
        null
    }

    /**
     * Wipes every table on this phone.
     *
     * Used when the phone changes hands between accounts. The cloud copy is
     * untouched, so this removes the local view, not the data -- signing back in
     * downloads it again. Deliberately does NOT write tombstones: this is "these
     * records are not mine to see", not "delete these records".
     */
    // Room refuses clearAllTables() on the main thread, and sign-out calls this
    // from viewModelScope (Main) -- which is why Sign out failed for everyone.
    // clearAllTables() takes pending_resurrections with everything else, so
    // no revival outlives the lines it names.
    suspend fun clearAllLocalData() = withContext(Dispatchers.IO) {
        db.clearAllTables()
    }

    /**
     * Takeoff lines just written under a sync id the cloud may hold
     * tombstoned, which the next sync must revive rather than reap. See
     * [LineItemResurrections] for the bug; kept in its own table.
     */
    val lineItemResurrections = LineItemResurrections(db.pendingResurrectionDao())

    /** Queues a cloud row for deletion on the next sync. */
    suspend fun queueDeletion(syncId: String, tableName: String) =
        pendingDeletionDao.insert(PendingDeletion(syncId = syncId, tableName = tableName, deletedBy = deletingUser))

    /**
     * Deletes locally and records that the cloud copy must go too.
     *
     * Only jobs and employees used to do this. Everything else deleted locally
     * and left its cloud row alone, so the next pull saw a record this phone
     * was "missing" and put it straight back -- which is why deleted change
     * orders, expenses and punch list items kept returning, and why they
     * multiplied across devices.
     *
     * The tombstone is written first: if the sync runs between the two steps,
     * a delete that is queued but not yet applied locally is harmless, whereas
     * the reverse loses the instruction entirely.
     *
     * Also the shared choke point behind deleteFenceRun, deleteMaterialItem,
     * deleteManufacturer, deletePricingTier, deleteEmployee, deleteExpense,
     * deleteTimeEntry, deleteSiteMarker, deleteChangeOrder,
     * deletePunchListItem and deleteLineItem -- gating it here gates all
     * eleven in one place rather than eleven times. No bypass: nothing a
     * guest demo seeds or wipes is ever deleted through this function (the
     * seeder never deletes anything, and the wipe deletes jobs specifically,
     * through [deleteJobLocallyOnly], never through here).
     */
    private suspend fun deleteSynced(syncId: String, tableName: String, deleteLocal: suspend () -> Unit) =
        guardWrite("delete $tableName") {
            pendingDeletionDao.insert(PendingDeletion(syncId = syncId, tableName = tableName, deletedBy = deletingUser))
            deleteLocal()
        }

    /**
     * Removes a job because the cloud says it was deleted somewhere else.
     *
     * Deliberately does NOT queue a deletion of its own: the tombstone already
     * exists in the cloud, and queueing another would have this device stamp a
     * row that is already stamped. The cloud copy is what keeps it restorable.
     *
     * [bypass] is granted only when [job] carries BOTH of [GuestMarker]'s
     * markers -- i.e. this delete came from [com.fenceestimator.app.guest.
     * GuestWipe], the one caller that -- once [isGuestSession] is actually
     * wired (it is not; see that property's doc) -- would run this WHILE
     * [isGuestSession] is still true (the wipe deletes the rows first and
     * clears the guest flag only afterward, on purpose -- see GuestWipe's own
     * doc for why that order is the one that keeps a crash mid-wipe safe to
     * retry). This method's only other caller is JobSync, reconciling a real
     * signed-in account against the cloud, for which [isGuestSession] is
     * always false regardless of wiring. Today, with [isGuestSession] wired
     * to nothing, it is always false for BOTH callers and this bypass is
     * never consulted by either -- but it is also never wrong to have: it
     * costs nothing while inert and is exactly what GuestWipe's delete will
     * need the day [isGuestSession] is armed.
     */
    suspend fun deleteJobLocallyOnly(job: Job) =
        guardWrite("deleteJobLocallyOnly", bypass = GuestMarker.isGuestSeeded(job)) { jobDao.delete(job) }

    /**
     * Removes rows another device deleted, without queueing a deletion of our
     * own -- the cloud tombstone already exists and is what keeps them
     * restorable.
     *
     * [table] is interpolated into the statement, which would be an injection
     * risk if it came from anywhere but [SyncTables.ALL]. It does not: those are
     * compile-time constants. The sync ids are bound as parameters.
     */
    suspend fun deleteLocalRowsBySyncId(table: String, syncIds: List<String>): Int {
        if (syncIds.isEmpty()) return 0
        require(table in SyncTables.ALL) { "refusing to delete from an unknown table: $table" }
        var removed = 0
        // Chunked because SQLite caps how many bind variables one statement takes.
        syncIds.chunked(400).forEach { chunk ->
            val placeholders = chunk.joinToString(",") { "?" }
            removed += syncMaintenanceDao.execute(
                androidx.sqlite.db.SimpleSQLiteQuery(
                    "DELETE FROM `$table` WHERE syncId IN ($placeholders)",
                    chunk.toTypedArray()
                )
            )
        }
        return removed
    }

    // ---- Payments ledger ---------------------------------------------------
    //
    // Every figure about money is a sum of these rows. Reports bucket on
    // receivedAt -- when the money actually moved -- so the same period gives
    // the same answer on every device. The previous arrangement attributed a
    // job's whole lifetime payment total to a single job timestamp, and that
    // timestamp was a sync artifact that differed per device.

    fun observePaymentsForJob(jobId: Long): Flow<List<PaymentRecord>> =
        paymentRecordDao.observeForJob(jobId)

    fun observeAllPayments(): Flow<List<PaymentRecord>> = paymentRecordDao.observeAll()

    suspend fun getPaymentsBetween(fromMillis: Long, toMillis: Long): List<PaymentRecord> =
        paymentRecordDao.getBetween(fromMillis, toMillis)

    suspend fun getAllPayments(): List<PaymentRecord> = paymentRecordDao.getAll()

    /** Replaces a ledger row with the cloud's version of it. */
    suspend fun updatePaymentFromCloud(record: PaymentRecord) = paymentRecordDao.insert(record)

    /** Inserts ledger rows pulled from the cloud, ignoring ones already held. */
    /**
     * Removes payments whose cloud copy was deleted on another phone.
     *
     * The job totals are a cache of these rows, so they are rebuilt for every
     * job that lost one -- otherwise the job goes on claiming money its own
     * ledger no longer shows.
     */
    suspend fun removePaymentsTombstonedInCloud(records: List<PaymentRecord>) {
        if (records.isEmpty()) return
        paymentRecordDao.deleteBySyncIds(records.map { it.syncId })
        records.map { it.jobId }.distinct().forEach { syncJobTotalsFromLedger(it) }
    }

    suspend fun insertPaymentsFromCloud(records: List<PaymentRecord>) =
        paymentRecordDao.insertAll(records)

    /**
     * Records money moving, and brings the job's cached total in step.
     *
     * The job still carries amountPaid because the payment link, the invoice
     * and the sync merge all read it, and it is what the webhook writes. It is
     * a cache of the ledger rather than a second source of truth: recomputed
     * from the rows every time one is added, so the two cannot drift.
     */
    suspend fun recordPayment(record: PaymentRecord) = guardWrite("recordPayment") {
        paymentRecordDao.insert(record.copy(recordedBy = record.recordedBy.ifBlank { deletingUser }))
        syncJobTotalsFromLedger(record.jobId)
    }

    /** Recomputes the job's paid and refunded figures from the ledger. */
    suspend fun syncJobTotalsFromLedger(jobId: Long) {
        val rows = paymentRecordDao.observeForJob(jobId).firstOrNull().orEmpty()
        val paid = rows.filter { !it.isRefund }.sumOf { it.amount }
        val refunded = rows.filter { it.isRefund }.sumOf { -it.amount }
        val job = jobDao.getById(jobId) ?: return
        if (kotlin.math.abs(job.amountPaid - paid) < 0.005 &&
            kotlin.math.abs(job.refundedAmount - refunded) < 0.005
        ) return
        // Bookkeeping, not an edit -- must not move the edit clock. Bumping
        // updatedAt here made every job with a ledger row look "newer
        // locally" than the cloud on the very next sync pass, which pushed
        // this phone's stale copy of the whole row over office edits that
        // had happened in between (offline-sync-edit-clock).
        jobDao.update(
            job.copy(
                amountPaid = paid,
                refundedAmount = refunded
            )
        )
    }

    suspend fun pendingDeletions(): List<PendingDeletion> = pendingDeletionDao.getAll()
    suspend fun clearPendingDeletion(syncId: String) = pendingDeletionDao.clear(syncId)

    /**
     * The deletes the sync should send and honour, after cancelling every
     * queued line-item delete whose line is alive here again
     * ([PendingDeletionDao.clearStaleLineItemDeletes] for why those exist and
     * what landing one does). Both sync readers go through this -- the
     * tombstone push in JobSync and the pull's "don't put back what I
     * deleted" filter -- so a stale entry can neither delete a live line in
     * the cloud nor stop this phone taking the office's changes to it.
     */
    suspend fun pendingDeletionsForSync(): List<PendingDeletion> {
        pendingDeletionDao.clearStaleLineItemDeletes()
        return pendingDeletionDao.getAll()
    }

    /**
     * Writes what a push handed back onto the job, deciding against the row
     * as it is at that moment, inside one transaction: [decide] gets the
     * current row and returns the row to write, or null to leave it. Exists
     * for JobSync's adoption of a pushed row, which must never land on top of
     * an edit typed while the push was in flight -- a read-then-update
     * outside a transaction is exactly that race.
     *
     * @return whatever [decide] returned, after it was written.
     */
    suspend fun updateJobAtomically(jobId: Long, decide: (Job) -> Job?): Job? =
        db.withTransaction {
            val current = jobDao.getById(jobId) ?: return@withTransaction null
            val next = decide(current) ?: return@withTransaction null
            jobDao.update(next)
            next
        }

    /**
     * The customer signed: [signed] (carrying the signature, its terms and the
     * accepted price) is saved as a user edit, and every change order on the
     * job is marked as inside that price, in one transaction. Apart, a phone
     * killed between the two kept the price and lost the record of which
     * orders it covered -- and an order that was unsigned at the signature
     * would then be billed again the day it was signed.
     */
    suspend fun recordSignedAcceptance(signed: Job) = guardWrite("recordSignedAcceptance") {
        db.withTransaction {
            jobDao.update(signed.copy(updatedAt = editClock(signed)))
            changeOrderDao.markAllInAcceptedTotal(signed.id)
        }
    }

    /**
     * Scrubs every money-shaped field this phone is holding, the moment a
     * DENIED answer says this account may not see them any more.
     *
     * One Room transaction, and every write goes through a DAO update that
     * does NOT touch a row's own edit clock (`updatedAt` / `lastUpdated`) --
     * this is the phone doing bookkeeping to itself, not a user edit, and
     * bumping a clock here would make every job and catalog item look
     * "newer locally" on the very next sync pass and push the bare scrub
     * straight over real office data (offline-sync-edit-clock).
     *
     * `pricing_tiers` and `payment_records` are deleted outright rather than
     * zeroed: both are local caches of a company-wide, still-money-shaped
     * list this phone has no business holding at all once DENIED. Nothing is
     * lost -- the cloud keeps every row, and the next pass this phone is
     * ALLOWED again pulls them straight back.
     *
     * @param keepPayForProfileId the current signed-in user's own profile id.
     *   If an employee row is linked to it, that one row's own pay fields are
     *   left alone -- `is_my_shift()` is already prepared server-side for a
     *   future "your own rate" screen that would need this even without
     *   SEE_MONEY. Pass null (or leave it out) to scrub every employee,
     *   including ones with no linked profile at all.
     */
    suspend fun forgetMoney(keepPayForProfileId: String? = null) {
        val protectedProfileId = keepPayForProfileId?.takeIf { it.isNotBlank() }
            // Matches no real employee row, so passing nothing here scrubs
            // every employee -- blank-profileId ones included -- rather than
            // accidentally exempting every unlinked row via profileId == "".
            ?: "\u0000-no-employee-profile-\u0000"
        db.withTransaction {
            jobDao.scrubMoney()
            lineItemDao.scrubMoney()
            materialDao.scrubMoney()
            changeOrderDao.scrubMoney()
            expenseDao.scrubMoney()
            pricingTierDao.deleteAll()
            paymentRecordDao.deleteAll()
            employeeDao.scrubMoneyExcept(protectedProfileId)
            timeEntryDao.scrubMoney()
        }
    }

    /**
     * Counts what a wipe would actually destroy, using the same signals the
     * pushers themselves act on rather than inventing new ones.
     *
     * A job counts as unsynced by [jobHoldsUnpushedEdit]: never stamped, or
     * edited since the stamp. [Job.lastSyncedAt] is stamped when a push for
     * that row succeeds AND when a pull writes the cloud's own copy onto the
     * phone -- see that field's doc for why the second half matters (without
     * it every job pulled from the office counted here for ever).
     * Files are counted the same way [JobFileUploader] decides whether to
     * upload one: a local path with no storage path yet, on a signature, a
     * survey, a final sign-off, a change-order signature, or a photo.
     *
     * Shifts are counted by [TimeEntry.isOnlyOnThisPhone]. They used to be left
     * out for want of a mark, so signing out with the clock running, or after a
     * day with no signal, deleted the hours without a word.
     *
     * Fence runs, employees and the rest carry no per-row sync flag, so there
     * is no local signal to check them against and they are deliberately left
     * out rather than guessed at.
     */
    suspend fun unsyncedSummary(): UnsyncedSummary {
        val jobs = jobDao.getAll()
        val unsyncedJobIds = mutableSetOf<Long>()
        var files = 0

        jobs.forEach { job ->
            if (jobHoldsUnpushedEdit(job)) {
                unsyncedJobIds += job.id
            }
            if (job.signatureImagePath != null && job.signatureStoragePath == null) {
                files++; unsyncedJobIds += job.id
            }
            if (job.surveyImagePath != null && job.surveyStoragePath == null) {
                files++; unsyncedJobIds += job.id
            }
            if (job.finalSignOffImagePath != null && job.finalSignOffStoragePath == null) {
                files++; unsyncedJobIds += job.id
            }
        }
        jobPhotoDao.getAll().forEach { photo ->
            // A photo that has been removed from the job is not work waiting
            // to go up: nothing will ever upload it, so counting it would
            // leave "1 file not synced" on the sign-out dialog for ever.
            if (photo.deletedAt == null && photo.storagePath == null) {
                files++; unsyncedJobIds += photo.jobId
            }
        }
        changeOrderDao.getAll().forEach { order ->
            if (order.signatureImagePath != null && order.signatureStoragePath == null) {
                files++; unsyncedJobIds += order.jobId
            }
        }

        // A crew member's captured enquiry the office does not have yet is work
        // only this phone holds, exactly as an unsent job edit is -- and a wipe
        // or a sign-out onto another account would destroy it, with a neighbour
        // waiting on a call. Counted as a job (it will be one) and its photos as
        // files, so the sign-out dialog needs no new sentence to say so.
        return UnsyncedSummary(
            jobs = unsyncedJobIds.size + enquiryCaptureDao.countUnsent(),
            files = files + enquiryCaptureDao.countPhotosNotUploaded(),
            blockedTimeEntries = timeEntryDao.getSyncBlocked().size,
            shifts = timeEntryDao.getAll().count { it.isOnlyOnThisPhone }
        )
    }

    /**
     * True if wiping the local database right now would throw away work the
     * cloud does not have a copy of yet.
     *
     * A pending deletion counts too, even though it is not a job or a file:
     * it is a delete this phone owes the cloud, and a wipe would forget that
     * the record was ever supposed to go away, same as it would forget an
     * un-pushed edit.
     */
    suspend fun hasUnsyncedWork(): Boolean =
        !unsyncedSummary().isEmpty || pendingDeletions().isNotEmpty()


    fun observeFenceRuns(jobId: Long): Flow<List<FenceRun>> = fenceRunDao.observeForJob(jobId)
    suspend fun getFenceRuns(jobId: Long): List<FenceRun> = fenceRunDao.getForJob(jobId)

    /**
     * Everything for every job, grouped by job id.
     *
     * A figure that spans all jobs -- what the whole business is still owed --
     * needs the same three tables for each one. Asking per job is three round
     * trips times the job count, which is what made the home screen slow to
     * settle once a company had real history in it. These are three queries
     * total no matter how many jobs there are.
     */
    suspend fun getAllFenceRunsByJob(): Map<Long, List<FenceRun>> =
        fenceRunDao.getAll().groupBy { it.jobId }
    fun observeFenceRun(id: Long): Flow<FenceRun?> = fenceRunDao.observeById(id)
    suspend fun getFenceRun(id: Long): FenceRun? = fenceRunDao.getById(id)
    /**
     * A user edit (including the initial creation of a new run), so this phone's
     * clock moves. A new side has no cloud copy to agree with, also when it was
     * copied from one that has.
     */
    suspend fun createFenceRun(run: FenceRun): Long = guardWrite("createFenceRun") {
        fenceRunDao.insert(run.copy(updatedAt = System.currentTimeMillis(), cloudBase = null))
    }
    /**
     * A user edit, so this phone's clock moves. The mark of what the cloud holds
     * is the stored one: a screen's copy may be older than a fetch since, and
     * its mark would make the cloud's newer columns look changed here.
     */
    suspend fun updateFenceRun(run: FenceRun) = guardWrite("updateFenceRun") {
        // Undo hands back an older copy, so the clock on disk counts too.
        val stored = fenceRunDao.getById(run.id)
        fenceRunDao.update(run.copy(
            updatedAt = clockAfter(maxOf(run.updatedAt, stored?.updatedAt ?: 0L)),
            cloudBase = if (stored != null) stored.cloudBase else run.cloudBase
        ))
    }
    /**
     * The pull half of fence-run sync. Stores the row exactly as handed in --
     * including its `updatedAt`, which the caller has already set to the
     * cloud's own clock -- rather than bumping it to now. Bumping here would
     * make a run this phone just downloaded look like a fresh local edit, and
     * the very next push would send it straight back up as though someone had
     * just redrawn it.
     */
    suspend fun createFenceRunFromCloud(run: FenceRun): Long = fenceRunDao.insert(run)
    /**
     * The same for a run this phone already has, from the row as it is at that
     * moment. [merge] answers null for "leave it". True when something was written.
     */
    suspend fun updateFenceRunFromCloud(id: Long, merge: (FenceRun) -> FenceRun?): Boolean = db.withTransaction {
        val next = fenceRunDao.getById(id)?.let(merge)
        if (next != null) fenceRunDao.update(next)
        next != null
    }
    /**
     * Deletes a run, and tombstones the line items that go with it.
     *
     * The Room foreign key on EstimateLineItem.fenceRunId is ON DELETE CASCADE,
     * so SQLite takes the run's lines out in the same transaction -- with no
     * PendingDeletion for any of them. Their CLOUD rows therefore survived,
     * with their run tombstoned out from under them, and nothing in the app was
     * ever going to collect them. The orphan reaper looked like it was doing
     * that job and was not: it judged on a null run in the LOCAL table, which
     * on a sync client mostly means "not pulled yet", and on 2026-10-01 it
     * destroyed 66 live priced rows on that reasoning (see
     * [deleteOrphanedGeneratedLineItems]).
     *
     * This is where the job actually belongs. The device whose user just
     * deleted the run is the one party that positively knows those lines are
     * gone; everyone else is guessing from an absence. Read first, delete, then
     * queue -- in that order:
     *
     *  - read first because the cascade is about to destroy the rows and their
     *    sync ids with them;
     *  - queue AFTER the local delete so a failure part-way through leaves a
     *    live line with no queued delete (recoverable, and
     *    pendingDeletionsForSync cancels a stale entry anyway) rather than a
     *    queued delete sitting on a line that is still alive. That order is
     *    also what keeps the guest guard honest: [deleteSynced] goes through
     *    guardWrite, which THROWS on a guest session, so a refused delete
     *    never reaches these queue entries.
     *
     * A crew phone reaching here queues deletions the cloud's own policies may
     * refuse; that is not new (the legacy-orphan path in
     * EntitySync.pullJobChildren already queues estimate_line_items deletions
     * from a DENIED-scope pull) and it fails safe -- the queue entry is
     * retried, the cloud row stays, and nothing is lost. The better long-term
     * home for this is a cloud-side cascade on the fence_runs tombstone, which
     * no device could get wrong; that is a migration and is not in this change.
     *
     * Not called by any wipe path -- the three callers are all a person
     * deleting one run on screen (FenceRunListViewModel, RunEditViewModel,
     * SurveyViewModel). The pull-side removal of a run another device deleted
     * goes through deleteLocalRowsBySyncId instead and must NOT come here: that
     * device is not the one deciding, and the deleter has already queued these.
     */
    suspend fun deleteFenceRun(run: FenceRun) {
        val goingWithIt = lineItemDao.allForRun(run.id).map { it.syncId }

        // FREE THE OTHER SIDE FIRST.
        //
        // If this run shared a post with another, the partner's end still names
        // the joint after this row is gone -- an id pointing at a side that no
        // longer exists. Added 2026-10-02 after he reported "I deleted a side and
        // it was not completely deleted"; before this, nothing anywhere cleared
        // a joint when its partner was deleted.
        //
        // It degrades safely for the PRICE: adjustJoins groups ends by id, and an
        // id only one run holds is read as a free end (the dearer answer, a post
        // too many rather than too few). So this is not a wrong bill. It is
        // residue -- a drawing that still shows a shared post where there is only
        // one side left, and a stale id sitting on an end he may later attach to
        // something else.
        //
        // Done BEFORE the delete, while the row is still readable, and through
        // updateFenceRun so each partner rides its own row up to the cloud the
        // way any other edit does. A partner on another job cannot hold this
        // joint -- joinRunEnds refuses an end that is not on the same job -- so
        // the job's own runs are the whole search.
        val orphaned = setOf(run.startJoint, run.endJoint).filter { it.isNotBlank() }.toSet()
        if (orphaned.isNotEmpty()) {
            for (other in fenceRunDao.getForJob(run.jobId)) {
                if (other.id == run.id) continue
                var freed = other
                if (freed.startJoint.isNotBlank() && freed.startJoint in orphaned) freed = freed.copy(startJoint = "")
                if (freed.endJoint.isNotBlank() && freed.endJoint in orphaned) freed = freed.copy(endJoint = "")
                if (freed != other) updateFenceRun(freed)
            }
        }

        deleteSynced(run.syncId, "fence_runs") { fenceRunDao.delete(run) }
        goingWithIt.forEach { syncId -> queueDeletion(syncId, "estimate_line_items") }
    }

    /**
     * Puts run ends at a shared post, or takes them off one, as ONE change.
     *
     * [writes] is one triple per end: the run's SYNC id, whether it is the
     * run's LAST point (false = its first), and what to stamp there -- a joint
     * id to attach, `""` to detach. Named by sync id because that is the
     * identity the joint columns are read beside and the one two phones agree
     * on; three plain values rather than the gesture's own JoinEnd so this
     * layer keeps no dependency on geometry, the same way [joinRunEnds] takes
     * [RunEnd]. Decided by RunJoinGesture.decide; this only writes.
     *
     * ONE TRANSACTION OVER EVERY END, and nothing is written until every end
     * has resolved. A half-written attachment is an id alone on one end, which
     * reads as a free end everywhere (RunJoinGesture.liveJointOf), so the
     * failure would be a post too many rather than a post too few -- but the
     * plan would still be drawing something the estimate does not believe, and
     * nothing would say why. An end naming a run that is not on this job
     * writes NOTHING and answers false.
     *
     * Goes through [fenceRunDao] and bumps `updatedAt` exactly as
     * [updateFenceRun] does, so a join is an ordinary run edit as far as sync
     * is concerned and rides the run's own row up. There is no second write
     * path and no joint table: the one that existed ([RunJoin], schema 48) is
     * inert and is not touched here -- docs/JOINING_RUNS.md 11.1.
     *
     * @return true only when a row actually changed. False means nothing was
     *   stored -- an empty list, an end whose run has gone, or every end
     *   already carrying the value asked for -- and the caller must say so
     *   rather than report an attachment it does not have.
     */
    suspend fun setRunJointIds(jobId: Long, writes: List<Triple<String, Boolean, String>>): Boolean {
        if (writes.isEmpty()) return false
        return guardWrite("setRunJointIds") {
            // Explicit <Boolean> so the early `return@withTransaction` below
            // cannot be read as anything else.
            db.withTransaction<Boolean> {
                val current = fenceRunDao.getForJob(jobId).associateBy { it.syncId }
                // Build every row first, then write. An end that cannot be
                // resolved has to stop the whole thing BEFORE anything lands,
                // or a rerun would be working from a half-joined drawing.
                val staged = LinkedHashMap<String, FenceRun>()
                for ((runSyncId, atEnd, jointId) in writes) {
                    val run = staged[runSyncId] ?: current[runSyncId] ?: return@withTransaction false
                    staged[runSyncId] =
                        if (atEnd) run.copy(endJoint = jointId) else run.copy(startJoint = jointId)
                }
                val now = System.currentTimeMillis()
                var changed = 0
                for (run in staged.values) {
                    // An end already carrying this value keeps its row
                    // untouched, so its clock does not move for nothing and a
                    // just-pulled office edit is not made to look older.
                    if (current[run.syncId] == run) continue
                    fenceRunDao.update(run.copy(updatedAt = clockAfter(run.updatedAt, now)))
                    changed++
                }
                changed > 0
            }
        }
    }

    // ---- Joined run ends (see RunJoin: storage only, not yet read by the price or any screen) ----

    /**
     * The joins of one job as live rows: every row of every point that two or more
     * ends are at. An end with no row here is free. Group by jointId to get the
     * points.
     */
    fun observeRunJoins(jobId: Long): Flow<List<RunJoin>> = runJoinDao.observeLiveForJob(jobId)
    suspend fun getRunJoins(jobId: Long): List<RunJoin> = runJoinDao.getLiveForJob(jobId)

    /**
     * Says that this end of run A and this end of run B are the same post, as one
     * fact the owner has stated, never inferred from where the points are. Decided
     * by [planJoin]; only [JoinResult.JOINED] writes. A third run joining a point two
     * are already at takes that point's label, and so does a fourth.
     *
     * Both rows are written in one transaction with one stamp, so a phone killed
     * halfway has joined both ends or neither. Throws IllegalStateException, with
     * the whole join rolled back, only if the table refuses a write the plan had
     * allowed, which would mean the rows changed under the transaction.
     */
    suspend fun joinRunEnds(runIdA: Long, endA: RunEnd, runIdB: Long, endB: RunEnd): JoinResult =
        guardWrite("joinRunEnds") {
            db.withTransaction {
                val runA = fenceRunDao.getById(runIdA)
                val runB = fenceRunDao.getById(runIdB)
                val jointA = runJoinDao.liveJointOf(runIdA, endA.atEnd)
                val jointB = runJoinDao.liveJointOf(runIdB, endB.atEnd)
                val plan = planJoin(
                    runA = runA,
                    runB = runB,
                    jointA = jointA,
                    jointB = jointB,
                    runBAlreadyAtA = jointA != null && runJoinDao.countRunAtJoint(jointA, runIdB) > 0,
                    runAAlreadyAtB = jointB != null && runJoinDao.countRunAtJoint(jointB, runIdA) > 0,
                    newJointId = java.util.UUID.randomUUID().toString()
                )
                val target = plan.jointId
                if (plan.result == JoinResult.JOINED && target != null && runA != null && runB != null) {
                    val now = System.currentTimeMillis()
                    // An end already at the target keeps its row untouched, so its clock does not move for nothing.
                    if (jointA != target) writeJoinEnd(runA, endA, target, now)
                    if (jointB != target) writeJoinEnd(runB, endB, target, now)
                }
                plan.result
            }
        }

    /**
     * Takes this end off its point. The other ends stay where they are; if that
     * leaves one end alone at the point it simply reads as free. Nothing is removed
     * from the table. False if the end was not at a point, and nothing was written.
     */
    suspend fun unjoinRunEnd(runId: Long, end: RunEnd): Boolean = guardWrite("unjoinRunEnd") {
        db.withTransaction {
            val joined = runJoinDao.liveJointOf(runId, end.atEnd) != null
            joined && runJoinDao.setJoint(runId, end.atEnd, null, System.currentTimeMillis()) == 1
        }
    }

    /**
     * Gives one end of a run its row if it has none, then puts it at [jointId]. The
     * plan has already ruled out the one thing setJoint refuses (both ends of a run
     * at one point), so a 0 here means something moved underneath the transaction,
     * and the whole join is rolled back by the exception rather than half kept.
     */
    private suspend fun writeJoinEnd(run: FenceRun, end: RunEnd, jointId: String, at: Long) {
        runJoinDao.insertEndIfAbsent(
            RunJoin(
                syncId = RunJoin.syncIdFor(run.syncId, end.atEnd),
                runId = run.id,
                atEnd = end.atEnd,
                jointId = null,
                updatedAt = at
            )
        )
        check(runJoinDao.setJoint(run.id, end.atEnd, jointId, at) == 1) {
            "run end could not be put at its point: the other end of that run is already there, or the run is gone"
        }
    }

    // ---- Per-foot pay split (head count only; see supabase_per_foot_pay.sql) ----

    fun observePerFootCrewCount(jobSyncId: String): Flow<Int?> =
        jobPayShareDao.observe(jobSyncId).map { it?.perFootCrewCount }
    suspend fun savePerFootCrewCount(jobSyncId: String, count: Int) = guardWrite("savePerFootCrewCount") {
        jobPayShareDao.upsert(JobPayShare(jobSyncId = jobSyncId, perFootCrewCount = count))
    }

    // ---- Enquiry capture (crew, capture-only; see EnquiryCapture) ----
    //
    // No delete anywhere in this block, and none may be added: a crew member
    // captures and corrects, never destroys. The first three are user writes and
    // pass the guest gate first; the rest are the sender's bookkeeping, which
    // must run for a send that is already on its way (the same split as
    // updateJobFromCloud against updateJob).

    fun observeEnquiryCaptures(): Flow<List<EnquiryCapture>> = enquiryCaptureDao.observeAll()
    fun observeEnquiryPhotos(): Flow<List<EnquiryCapturePhoto>> = enquiryCaptureDao.observeAllPhotos()
    /** This company's captures the office has not taken and has not refused, for the badge on the crew home. */
    fun observeEnquiriesWaiting(companyId: String): Flow<Int> = enquiryCaptureDao.observeWaitingCount(companyId)

    /**
     * Whether any captured enquiry, or any photo of one, is still only on this
     * phone -- refused ones included, because they are not at the office either.
     * For the sync card: a pass that moved nothing must not say "everything is
     * backed up" while a neighbour is waiting on a call.
     */
    suspend fun hasEnquiriesWaiting(): Boolean =
        enquiryCaptureDao.countUnsent() > 0 || enquiryCaptureDao.countPhotosNotUploaded() > 0

    /**
     * Saves a new capture and its photos together, or neither. Always written
     * unsent: whatever send state the caller's copy carried is dropped, so a
     * capture can never be saved already marked as delivered.
     */
    suspend fun saveEnquiryCapture(capture: EnquiryCapture, photoPaths: List<String>): Long =
        guardWrite("saveEnquiryCapture") {
            db.withTransaction {
                val id = enquiryCaptureDao.insert(
                    capture.copy(id = 0, sentAt = null, sendingSince = null, rejectedAt = null, rejectedWhy = "")
                )
                photoPaths.distinct().take(EnquiryCapture.MAX_PHOTOS).forEach { path ->
                    enquiryCaptureDao.insertPhoto(EnquiryCapturePhoto(captureId = id, filePath = path))
                }
                id
            }
        }

    /**
     * A correction to a capture the office does not have yet. New photos are
     * added; none is ever taken off. Refused (and says which way) once the
     * office has it or while it is being sent.
     */
    suspend fun editEnquiryCapture(
        id: Long,
        name: String, phone: String, email: String, address: String,
        fenceType: String, approxFeet: Int?, notes: String,
        newPhotoPaths: List<String>
    ): EnquiryEditResult = guardWrite("editEnquiryCapture") {
        db.withTransaction {
            val now = System.currentTimeMillis()
            val changed = enquiryCaptureDao.editUnsent(
                id, name, phone, email, address, fenceType, approxFeet, notes,
                now - EnquiryCapture.CLAIM_LIFETIME_MS
            )
            if (changed == 0) {
                val row = enquiryCaptureDao.get(id)
                return@withTransaction when {
                    row == null -> EnquiryEditResult.NOT_FOUND
                    row.sentAt != null -> EnquiryEditResult.LOCKED_SENT
                    else -> EnquiryEditResult.BUSY_SENDING
                }
            }
            val room = (EnquiryCapture.MAX_PHOTOS - enquiryCaptureDao.photosFor(id).size).coerceAtLeast(0)
            newPhotoPaths.distinct().take(room).forEach { path ->
                enquiryCaptureDao.insertPhoto(EnquiryCapturePhoto(captureId = id, filePath = path))
            }
            EnquiryEditResult.SAVED
        }
    }

    /** "Send again" on a capture the server refused: back in the queue, content untouched. */
    suspend fun retryEnquiryCapture(id: Long): Boolean =
        guardWrite("retryEnquiryCapture") { enquiryCaptureDao.clearRejection(id) > 0 }

    suspend fun getEnquiryCapture(id: Long): EnquiryCapture? = enquiryCaptureDao.get(id)
    suspend fun enquiriesToSend(): List<EnquiryCapture> = enquiryCaptureDao.getUnsent()
    suspend fun enquiriesOwingPhotos(): List<EnquiryCapture> = enquiryCaptureDao.getSentOwingPhotos()
    suspend fun enquiryPhotos(captureId: Long): List<EnquiryCapturePhoto> = enquiryCaptureDao.photosFor(captureId)
    suspend fun claimEnquiry(id: Long, now: Long): Boolean =
        enquiryCaptureDao.claim(id, now, now - EnquiryCapture.CLAIM_LIFETIME_MS) > 0
    suspend fun releaseEnquiry(id: Long) { enquiryCaptureDao.release(id) }
    suspend fun markEnquirySent(id: Long, at: Long): Boolean = enquiryCaptureDao.markSent(id, at) > 0
    suspend fun markEnquiryRejected(id: Long, at: Long, why: String) { enquiryCaptureDao.markRejected(id, at, why) }
    suspend fun setEnquiryPhotoStoragePath(photoId: Long, path: String) { enquiryCaptureDao.setPhotoStoragePath(photoId, path) }

    // ---- Build templates (pull-only; see EntitySync.pullBuildTemplates) ----

    /** Shipped rows plus this company's own, for the Add Fence Run template picker. */
    fun observeBuildTemplates(): Flow<List<BuildTemplate>> = buildTemplateDao.observeAllLive()
    suspend fun getAllBuildTemplates(): List<BuildTemplate> = buildTemplateDao.getAllLive()
    suspend fun getBuildTemplate(syncId: String): BuildTemplate? = buildTemplateDao.getBySyncId(syncId)
    /** Lands a page of the cloud pull. Replace, not merge -- the cloud row is always the whole template. */
    suspend fun saveBuildTemplatesFromCloud(templates: List<BuildTemplate>) = buildTemplateDao.upsertAll(templates)

    fun observeCatalog(): Flow<List<MaterialItem>> = materialDao.observeAllActive()
    fun observeFullCatalog(): Flow<List<MaterialItem>> = materialDao.observeAll()
    suspend fun getByRole(role: MaterialRole): List<MaterialItem> = materialDao.getByRole(role)
    /** A new item: it has no copy in the cloud to be measured against, so no mark (a copy of another item keeps none). */
    suspend fun saveMaterialItem(item: MaterialItem): Long = guardWrite("saveMaterialItem") {
        materialDao.insert(item.copy(lastUpdated = System.currentTimeMillis(), cloudBase = null))
    }
    /**
     * A person's save. Written over the row as it is now ([savedOver]): a price
     * the office changed while the window was open, and that the person did not
     * touch, is not put back by the old copy the window held. [opened] is the
     * item as the person was shown it.
     */
    suspend fun updateMaterialItem(typed: MaterialItem, opened: MaterialItem) = guardWrite("updateMaterialItem") {
        db.withTransaction {
            val suppliers = manufacturerDao.getAll().associate { it.id to it.syncId }
            val item = typed.savedOver(materialDao.getById(typed.id), opened, suppliers)
            materialDao.update(item.copy(lastUpdated = clockAfter(item.lastUpdated)))
        }
    }
    /** All of them or, when something fails, none. Returns those that were written; see [repriced] for the others. */
    suspend fun changePrices(changes: List<PriceChange>): List<PriceChange> = guardWrite("changePrices") {
        db.withTransaction {
            changes.filter { change ->
                val next = materialDao.getById(change.item.id)?.repriced(change)
                if (next != null) materialDao.update(next)
                next != null
            }
        }
    }
    /**
     * What the sync decides about one catalog item, from the row as it is at
     * that moment: the list the sync read may be older than a save made while
     * it waited for the cloud. [decide] returns null to leave things alone.
     */
    suspend fun updateMaterialItemFromCloud(syncId: String, decide: (MaterialItem) -> MaterialItem?): Boolean =
        db.withTransaction {
            val now = materialDao.getBySyncId(syncId) ?: return@withTransaction false
            val next = decide(now)
            if (next == null || next == now) false else { materialDao.update(next); true }
        }
    /** For the sync: what this phone and the cloud both hold now, by sync id, where nothing was written down yet. */
    suspend fun rememberCatalogBases(bases: Map<String, String>) {
        if (bases.isNotEmpty()) db.withTransaction { bases.forEach { (id, base) -> materialDao.rememberBase(id, base) } }
    }
    /**
     * The pull half of catalog sync. Stores the row exactly as handed in --
     * including its `lastUpdated`, which the caller has already set to the
     * cloud's own clock -- rather than bumping it to now. Bumping here would
     * make a row this phone just downloaded look like a fresh local edit, and
     * the very next push would send it straight back up as though someone had
     * just typed it.
     */
    suspend fun saveMaterialItemFromCloud(item: MaterialItem): Long = materialDao.insert(item)
    suspend fun updateMaterialItemFromCloud(item: MaterialItem) = materialDao.update(item)
    suspend fun deleteMaterialItem(item: MaterialItem) = deleteSynced(item.syncId, "material_items") { materialDao.delete(item) }
    suspend fun addMaterialItems(items: List<MaterialItem>) = guardWrite("addMaterialItems") { materialDao.insertAll(items) }

    fun observeLineItems(jobId: Long): Flow<List<EstimateLineItem>> = lineItemDao.observeForJob(jobId)
    suspend fun getLineItems(jobId: Long): List<EstimateLineItem> = lineItemDao.getForJob(jobId)

    /** See [getAllFenceRunsByJob]. */
    suspend fun getAllLineItemsByJob(): Map<Long, List<EstimateLineItem>> =
        lineItemDao.getAll().groupBy { it.jobId }
    /**
     * Swaps this run's takeoff for a freshly generated one, by the rules in
     * [TakeoffLineMerge]: lines somebody edited stay exactly as they are,
     * the auto-generated ones give way to [built], and a rebuild that lands
     * on what is already there writes nothing.
     *
     * @param built what EstimateEngine.buildLineItems produced for the run,
     *   as it came out -- the merge does the carry-over itself.
     * @return the plan that was applied, so a caller can tell whether
     *   anything moved and how many edited lines were kept.
     *
     * Anything dropped is tombstoned so the cloud copy goes too. Without that,
     * a delete was local-only: the old rows stayed in the cloud, and the very
     * next sync pulled them back down beside the new ones. That is why pressing
     * Suggest Quantities twice still ended up with everything listed twice even
     * after the local duplicate was fixed.
     *
     * And anything alive afterwards cancels a delete still queued for it.
     * Line sync ids are deterministic, so a role that left and came back is
     * the same id; its old tombstone used to go out anyway and take the live
     * line with it. The ids coming back are also noted in
     * [lineItemResurrections] in case that tombstone has already landed in the
     * cloud.
     *
     * One Room transaction, so two quick taps on Suggest, or Suggest racing
     * the automatic refresh, each see the other's finished result -- and the
     * reaper's filter-and-delete ([reapLineItems]) runs in one too, so it
     * lands wholly before or wholly after this: never between noting a line
     * and writing it. If the write fails, the notes roll back with it.
     */
    suspend fun replaceAutoGeneratedLineItemsForRun(runId: Long, built: List<EstimateLineItem>): TakeoffLineMerge.Plan =
        guardWrite("replaceAutoGeneratedLineItemsForRun") { db.withTransaction {
            // bagsPerPost comes from the run so a hand-edited post count can
            // carry its hole with it; 0 when the run has gone, which simply
            // leaves the concrete where the engine put it.
            val bagsPerPost = fenceRunDao.getById(runId)?.concreteBagsPerPost ?: 0f
            val merged = TakeoffLineMerge.plan(lineItemDao.getGeneratedForRun(runId), built, bagsPerPost)
            if (!merged.unchanged) {
                lineItemResurrections.noteWritten(merged.revive)
                merged.tombstone.forEach { syncId ->
                    pendingDeletionDao.insert(
                        PendingDeletion(syncId = syncId, tableName = "estimate_line_items", deletedBy = deletingUser)
                    )
                }
                // Leaving for good: nothing left here to revive.
                lineItemResurrections.forget(merged.tombstone)
                lineItemDao.replaceAutoGeneratedForRun(runId, merged.insert)
            }
            // Even when nothing is rewritten: a queued delete for a line
            // that is alive here is exactly the stale tombstone above.
            // Chunked because SQLite caps bind variables per statement.
            merged.liveAfter.toList().chunked(400).forEach { chunk ->
                pendingDeletionDao.clearFor("estimate_line_items", chunk)
            }
            merged
        } }

    /**
     * Deletes the takeoff lines another device tombstoned -- all of
     * [tombstoned] except the ones a regenerate here has just written again
     * and not yet revived ([LineItemResurrections]).
     *
     * One transaction for the read and the delete. The reaper used to read
     * the waiting ids, then delete, as two steps: a regenerate could note and
     * insert a returning line in between, and the delete -- queued behind it
     * on the writer -- then removed the line just written. It stayed in the
     * revival list for good without ever going up (the row no longer
     * existed), and the price dropped.
     */
    suspend fun reapLineItems(tombstoned: List<String>): Int {
        if (tombstoned.isEmpty()) return 0
        return db.withTransaction {
            deleteLocalRowsBySyncId(
                "estimate_line_items",
                LineItemResurrections.reapable(tombstoned, lineItemResurrections.pending())
            )
        }
    }
    /**
     * Removes takeoff lines THIS PHONE holds with no fence run. Locally, and
     * locally only.
     *
     * IT NO LONGER TOMBSTONES THE CLOUD COPY, and that removal is the fix for
     * the worst data loss this project has had. Read the whole of this before
     * putting it back.
     *
     * What it used to do: read every local line matching
     * `fenceRunId IS NULL AND role != 'NONE'`, queue a PendingDeletion for
     * each, then delete them. The queued deletion tombstones the row in
     * Supabase -- so it is gone for every device and for the office, not just
     * for the phone that could not place it.
     *
     * MEASURED AGAINST THE LIVE TABLE ON 2026-10-02, and larger than the first
     * count said: 100 rows across 10 jobs, not 66 across 7. The fingerprint is
     * deleted_by = '' -- only the phone writes an empty deleter, his own deletes
     * carry his email -- and it runs from 2026-08-18 to 2026-10-01, in ones and
     * twos for six weeks and then 64 of them inside one
     * 18.7-second burst, on signed jobs, leaving one customer able to approve at
     * a fraction of her quoted price. Measured against the live table afterwards:
     * ALL 100 named a fence run that is STILL LIVE in the cloud today. Not one
     * of them was an orphan. 77 of the 100 are on the 7 jobs that still exist,
     * and every one of those 7 jobs now has NO live line items at all -- not
     * some of the takeoff, all of it. $34,502.18 of priced work on live jobs,
     * $32,316.70 of it on 5 jobs already signed or approved; the largest is a
     * signed contract of $35,240 whose line items now total $0.
     *
     * EntitySync.pullJobChildren's insert had written them
     * with a null run because the concurrent fence-runs pull had not landed yet
     * (fixed there, and the two pulls are ordered now) -- and this method read
     * that null as proof the run was gone.
     *
     * THE RULE THAT FOLLOWS FROM IT: a local absence is never sufficient grounds
     * to tombstone a cloud row. "I cannot find the run" and "the run does not
     * exist" are different statements, and on a sync client the first one is
     * usually just "not yet".
     *
     * Could it be made evidence-based instead of being narrowed? No -- not here.
     * An orphaned row carries fenceRunId = null and nothing else: the SYNC ID of
     * the run it lost is not stored on the line locally (only the cloud row has
     * fence_run_sync_id). So this method cannot even name the run it would be
     * accusing, let alone establish that the cloud no longer has it. A judgement
     * it is structurally incapable of making is one it must not make.
     *
     * Who cleans up the cloud, then? The device that actually deletes the run,
     * which positively knows -- see [deleteFenceRun], where the tombstones for a
     * deleted run's lines are now queued. That is the owner of the run deciding,
     * which is the only party entitled to.
     *
     * Is a local-only delete still worth doing? Yes, and it is self-healing now.
     * The old objection -- "deleting locally did nothing lasting, the next pull
     * put them straight back" -- was an objection to the OLD pull, which
     * re-inserted the row with a null run and recreated the stray item. The pull
     * now SKIPS a role-bearing line whose run it cannot resolve, so clearing the
     * local row removes a line that was in the wrong group, and the line returns
     * correctly attached on the pass after the run arrives. The chase is over
     * because the other end of it stopped running.
     *
     * Hand-typed extras have role NONE and are never touched.
     *
     * @return how many local rows were cleared. Nothing is sent to the cloud.
     */
    suspend fun deleteOrphanedGeneratedLineItems(): Int {
        val orphans = lineItemDao.orphanedGenerated()
        lineItemDao.deleteOrphanedGenerated()
        // Still forgotten, for a different reason than before. It used to be
        // "we tombstoned these, and a revival still waiting would undo it".
        // Nothing is tombstoned now; but the local row is gone, so there is no
        // row left for a revival to carry up, and an entry nobody can satisfy
        // would sit in the list making the reaper spare a sync id for ever.
        lineItemResurrections.forget(orphans.map { it.syncId })
        return orphans.size
    }

    /**
     * Insert or update, by id. See [saveChangeOrder] for what a bare insert
     * costs. A change made on this phone, so it is marked to go up
     * ([EstimateLineItem.pendingPush]); a pull writes through
     * [updateLineItemFromCloud] instead.
     *
     * No bypass parameter, unlike [createJob] -- and none is needed. Every
     * call GuestSeeder makes to this happens in the same seed pass as its
     * createJob calls, before SettingsStore's guest flag is set (see
     * createJob's doc), so [isGuestSession] already reads false for it. A
     * marker-based bypass like createJob's would not even be safe here: an
     * EstimateLineItem carries no marker of its own, only a jobId, and a
     * guest tapping "add line item" on one of the three seeded jobs LATER in
     * the live demo would produce the exact same shape (id == 0L, jobId
     * pointing at a guest-marked job) as the seeder's own insert -- so
     * anything keyed on the job being guest-marked would let that guest edit
     * through too, which is precisely the write this guard exists to refuse.
     */
    suspend fun saveLineItem(item: EstimateLineItem): Long = guardWrite("saveLineItem") {
        val marked = item.copy(pendingPush = true)
        if (marked.id == 0L) lineItemDao.insert(marked) else { lineItemDao.update(marked); marked.id }
    }
    suspend fun updateLineItem(item: EstimateLineItem) = guardWrite("updateLineItem") {
        lineItemDao.update(item.copy(pendingPush = true))
    }

    /**
     * A line as the cloud holds it. Not marked to push -- sending the cloud
     * its own copy back is how two phones kept overwriting each other.
     */
    suspend fun updateLineItemFromCloud(was: EstimateLineItem, next: EstimateLineItem): Boolean = db.withTransaction {
        writeUnlessChanged(was, next.copy(pendingPush = false), { lineItemDao.getById(was.id) }, { lineItemDao.update(it) })
    }

    /**
     * A line this phone did not have when the fetch began. Suggest Quantities
     * may have made it here since, under the same id (a line's id is its run
     * and role); a second copy would be billed twice.
     */
    suspend fun insertLineItemFromCloud(item: EstimateLineItem): Boolean = db.withTransaction {
        val isNew = lineItemDao.getBySyncId(item.syncId) == null
        if (isNew) lineItemDao.insert(item.copy(pendingPush = false))
        isNew
    }

    /**
     * Unmarks every line (see [EstimateLineItemDao.clearAllPendingPush]).
     * AutoSync calls it on every pass that is not allowed to push line items
     * at all (a crew phone), and before the pull on the pass that promotes
     * one, so the pull replaces the zero-priced copies before anything could
     * send them.
     */
    suspend fun clearLineItemPushFlags(): Int = lineItemDao.clearAllPendingPush()

    /**
     * The cloud took these lines: clear their [EstimateLineItem.pendingPush],
     * but only where the row still holds exactly what was sent. A quantity
     * typed while the upsert was in flight has not gone up, and must stay
     * marked, or the next pass would leave it behind and the pull would put
     * the cloud's older value over it.
     *
     * @param sent the rows as they were read for the push (pendingPush true).
     */
    suspend fun markLineItemsPushed(sent: List<EstimateLineItem>) {
        if (sent.isEmpty()) return
        db.withTransaction {
            sent.forEach { was ->
                val now = lineItemDao.getBySyncId(was.syncId) ?: return@forEach
                if (lineItemStillAsSent(was, now)) lineItemDao.update(now.copy(pendingPush = false))
            }
        }
    }

    suspend fun deleteLineItem(item: EstimateLineItem) {
        // Deleted on purpose: a revival still waiting for this line would
        // push it back up with deleted_at cleared, undoing the delete.
        lineItemResurrections.forget(listOf(item.syncId))
        deleteSynced(item.syncId, "estimate_line_items") { lineItemDao.delete(item) }
    }

    fun observeManufacturers(): Flow<List<Manufacturer>> = manufacturerDao.observeAll()
    suspend fun getAllManufacturers(): List<Manufacturer> = manufacturerDao.getAll()
    suspend fun getEmployee(id: Long): Employee? = employeeDao.getById(id)
    suspend fun getManufacturer(id: Long): Manufacturer? = manufacturerDao.getById(id)
    /** @param opened the copy the person was looking at when they began. See [editsOver]. */
    suspend fun saveManufacturer(m: Manufacturer, opened: Manufacturer? = null): Long = guardWrite("saveManufacturer") {
        if (m.id == 0L) manufacturerDao.insert(m) else db.withTransaction {
            val now = opened?.let { manufacturerDao.getById(m.id) }
            manufacturerDao.update(if (opened == null || now == null) m else m.editsOver(opened, now))
            m.id
        }
    }
    /** For the sync: what this phone and the cloud both hold now, by sync id ([Manufacturer.cloudBase]). */
    suspend fun rememberSupplierBases(bases: Map<String, String>) {
        if (bases.isNotEmpty()) db.withTransaction { bases.forEach { (id, base) -> manufacturerDao.rememberBase(id, base) } }
    }
    suspend fun deleteManufacturer(m: Manufacturer) = deleteSynced(m.syncId, "manufacturers") { manufacturerDao.delete(m) }

    fun observePricingTiers(): Flow<List<PricingTier>> = pricingTierDao.observeAll()
    /**
     * A user edit (including the initial creation of a new tier), so this phone's clock moves.
     * [opened] is the tier as the person was shown it; see [updateMaterialItem].
     */
    suspend fun savePricingTier(typed: PricingTier, opened: PricingTier): Long = guardWrite("savePricingTier") {
        db.withTransaction {
            val tier = if (typed.id == 0L) typed.copy(cloudBase = null) else typed.savedOver(pricingTierDao.getById(typed.id), opened)
            val stamped = tier.copy(updatedAt = clockAfter(tier.updatedAt))
            if (stamped.id == 0L) pricingTierDao.insert(stamped) else { pricingTierDao.update(stamped); stamped.id }
        }
    }
    /** As [updateMaterialItemFromCloud], for a tier. */
    suspend fun updatePricingTierFromCloud(syncId: String, decide: (PricingTier) -> PricingTier?): Boolean =
        db.withTransaction {
            val now = pricingTierDao.getBySyncId(syncId) ?: return@withTransaction false
            val next = decide(now)
            if (next == null || next == now) false else { pricingTierDao.update(next); true }
        }
    /** As [rememberCatalogBases], for tiers. */
    suspend fun rememberTierBases(bases: Map<String, String>) {
        if (bases.isNotEmpty()) db.withTransaction { bases.forEach { (id, base) -> pricingTierDao.rememberBase(id, base) } }
    }
    /**
     * The pull half of pricing-tier sync. Stores the row exactly as handed in
     * -- including its `updatedAt`, which the caller has already set to the
     * cloud's own clock -- rather than bumping it to now. Bumping here would
     * make a tier this phone just downloaded look like a fresh local edit, and
     * the very next push would send it straight back up as though someone had
     * just typed it.
     */
    suspend fun savePricingTierFromCloud(tier: PricingTier): Long =
        if (tier.id == 0L) pricingTierDao.insert(tier) else { pricingTierDao.update(tier); tier.id }
    suspend fun deletePricingTier(tier: PricingTier) = deleteSynced(tier.syncId, "pricing_tiers") { pricingTierDao.delete(tier) }

    fun observePhotos(jobId: Long): Flow<List<JobPhoto>> = jobPhotoDao.observeForJob(jobId)
    suspend fun getPhotos(jobId: Long): List<JobPhoto> = jobPhotoDao.getForJob(jobId)
    suspend fun updatePhoto(photo: JobPhoto) = guardWrite("updatePhoto") { jobPhotoDao.update(photo) }
    /**
     * As [updateJobAtomically], for a photo: [decide] gets the row as it is now.
     * A file takes a while to travel, and the photo may have been removed since.
     */
    suspend fun updatePhotoAtomically(photo: JobPhoto, decide: (JobPhoto) -> JobPhoto?) = guardWrite("updatePhoto") {
        db.withTransaction {
            jobPhotoDao.getById(photo.id)?.let(decide)?.let { jobPhotoDao.update(it) }
        }
    }
    suspend fun addPhoto(photo: JobPhoto): Long = guardWrite("addPhoto") { jobPhotoDao.insert(photo) }
    /**
     * Takes a photo off the job, on every device.
     *
     * A STAMP, not a delete. See [JobPhoto.deletedAt]: the row has to survive
     * so the removal can travel, and so a pull cannot mistake it for a photo
     * this phone simply has not seen yet and put it back.
     *
     * The file on disk and the storage path are left alone on purpose.
     */
    suspend fun deletePhoto(photo: JobPhoto) = guardWrite("deletePhoto") {
        val now = System.currentTimeMillis()
        jobPhotoDao.update(photo.copy(deletedAt = now, updatedAt = clockAfter(photo.updatedAt, now)))
    }

    /** Every photo, tombstones included -- for the sync only. */
    suspend fun photosForSync(): List<JobPhoto> = jobPhotoDao.getAllForSync()
    suspend fun photosBySyncIds(syncIds: List<String>): List<JobPhoto> =
        if (syncIds.isEmpty()) emptyList() else jobPhotoDao.bySyncIds(syncIds)

    /** Written by the pull; never queues a push of its own. */
    suspend fun createPhotoFromCloud(photo: JobPhoto): Long = jobPhotoDao.insert(photo)
    suspend fun updatePhotoFromCloud(was: JobPhoto, next: JobPhoto): Boolean = db.withTransaction {
        writeUnlessChanged(was, next, { jobPhotoDao.getById(was.id) }, { jobPhotoDao.update(it) })
    }

    fun observeInventory(jobId: Long): Flow<List<InventoryChecklistItem>> = inventoryItemDao.observeForJob(jobId)
    suspend fun getInventory(jobId: Long): List<InventoryChecklistItem> = inventoryItemDao.getForJob(jobId)
    suspend fun addInventoryItems(items: List<InventoryChecklistItem>) = guardWrite("addInventoryItems") { inventoryItemDao.insertAll(items) }
    suspend fun addInventoryItem(item: InventoryChecklistItem): Long = guardWrite("addInventoryItem") { inventoryItemDao.insert(item) }
    suspend fun updateInventoryItem(item: InventoryChecklistItem) = guardWrite("updateInventoryItem") { inventoryItemDao.update(item) }
    suspend fun deleteInventoryItem(item: InventoryChecklistItem) = guardWrite("deleteInventoryItem") { inventoryItemDao.delete(item) }
    suspend fun clearInventoryMaterials(jobId: Long) = guardWrite("clearInventoryMaterials") { inventoryItemDao.deleteByKind(jobId, InventoryKind.MATERIAL) }

    /**
     * Everyone, including people who have left.
     *
     * Reports and timesheets use this: a former crew member's hours still
     * happened and still cost what they cost, and a report that quietly drops
     * them stops reconciling with the payroll it is meant to explain.
     */
    fun observeEmployees(): Flow<List<Employee>> = employeeDao.observeAll()
    suspend fun getAllEmployees(): List<Employee> = employeeDao.getAll()

    /** Just the people still on the crew, for anywhere you pick somebody. */
    fun observeActiveEmployees(): Flow<List<Employee>> =
        employeeDao.observeAll().map { list -> list.filter { it.isActive } }

    suspend fun getActiveEmployees(): List<Employee> =
        employeeDao.getAll().filter { it.isActive }

    /**
     * Takes somebody off the crew without taking their history with them.
     *
     * They disappear from crew lists and assignment pickers and can no longer
     * sign in, while every hour they worked and every job they costed stays
     * exactly where it was. Deleting them would destroy the payroll record,
     * which is the one thing you cannot afford to lose about a former employee
     * -- it is what answers a wage dispute or a tax question a year later.
     *
     * @param reassignTo who picks up their unfinished jobs. Finished jobs keep
     *   their name, because they did that work and the record should say so.
     *   Unfinished ones need a live person against them or they quietly become
     *   nobody's responsibility, which is how a job gets missed.
     */
    suspend fun deactivateEmployee(employee: Employee, reassignTo: Long?) = guardWrite("deactivateEmployee") {
        val openJobs = jobDao.getAll().filter {
            it.assignedEmployeeId == employee.id && it.status != JobStatus.COMPLETED
        }
        openJobs.forEach { job ->
            jobDao.update(
                job.copy(assignedEmployeeId = reassignTo, updatedAt = editClock(job))
            )
        }
        employeeDao.update(
            employee.copy(isActive = false, deactivatedAt = System.currentTimeMillis()).editedFrom(employee)
        )
    }

    /** Puts somebody back on the crew. */
    suspend fun reactivateEmployee(employee: Employee) = guardWrite("reactivateEmployee") {
        employeeDao.update(employee.copy(isActive = true, deactivatedAt = null).editedFrom(employee))
    }

    /** Their unfinished jobs, so you can be told what is about to move. */
    suspend fun openJobsFor(employeeId: Long): List<Job> =
        jobDao.getAll().filter {
            it.assignedEmployeeId == employeeId && it.status != JobStatus.COMPLETED
        }
    /**
     * A person's save, never the sync's: somebody new is marked as made here.
     *
     * @param opened the copy the person was looking at when they began. See [editedFrom].
     */
    suspend fun saveEmployee(e: Employee, opened: Employee? = null): Long = guardWrite("saveEmployee") {
        db.withTransaction {
            val row = e.editedFrom(opened ?: employeeDao.getById(e.id))
            if (row.id == 0L) employeeDao.insert(row) else { employeeDao.update(row); row.id }
        }
    }

    /**
     * Writes what the sync decides about one crew record, from the row as it is
     * at that moment: the list the sync read may be older than a save made
     * while it waited for the cloud. [decide] gets null when there is no such
     * row, and returns null to leave things alone.
     *
     * @return whether anything changed.
     */
    suspend fun updateEmployeeFromCloud(syncId: String, decide: (Employee?) -> Employee?): Boolean =
        guardWrite("updateEmployeeFromCloud") {
            db.withTransaction {
                val now = employeeDao.getBySyncId(syncId)
                val next = decide(now)
                when {
                    next == null || next == now -> false
                    now == null -> { employeeDao.insert(next); true }
                    else -> { employeeDao.update(next); true }
                }
            }
        }
    /**
     * Removes a crew member everywhere, not just here.
     *
     * There used to be two of these: this one, which the screen called and which
     * deleted only the local row, and a "Synced" variant that wrote the
     * tombstone and which nothing called. So a crew member deleted on one phone
     * stayed on every other phone, and came back here on the next sync.
     */
    suspend fun deleteEmployee(e: Employee) =
        deleteSynced(e.syncId, "employees") { employeeDao.delete(e) }

    fun observeExpenses(jobId: Long): Flow<List<Expense>> = expenseDao.observeForJob(jobId)
    suspend fun getExpenses(jobId: Long): List<Expense> = expenseDao.getForJob(jobId)
    suspend fun getAllExpenses(): List<Expense> = expenseDao.getAll()
    /** Insert or update, by id. See [saveChangeOrder] for what a bare insert costs. */
    suspend fun saveExpense(expense: Expense): Long = guardWrite("saveExpense") {
        if (expense.id == 0L) expenseDao.insert(expense) else { expenseDao.update(expense); expense.id }
    }
    suspend fun updateExpense(expense: Expense) = guardWrite("updateExpense") { expenseDao.update(expense) }
    suspend fun deleteExpense(expense: Expense) = deleteSynced(expense.syncId, "expenses") { expenseDao.delete(expense) }

    /**
     * Repairs catalogs left duplicated by an old double-seeding bug, and --
     * for companies old enough to have been auto-seeded before that policy
     * was reversed -- leaves their rows exactly as they are.
     *
     * A brand-new company no longer gets FenceFlowApp's ninety-one items or its
     * five pricing tiers inserted here. Those were market-rate guesses and a
     * stranger's labor rate wearing a real-looking price tag, not this
     * company's numbers, and a fresh install now starts with an empty
     * catalog instead. See [shouldAutoSeedMaterialItems] and
     * [shouldAutoSeedPricingTiers] for the (always-false) policy, and
     * [copyFenceFlowStartingCatalog] / [copyFenceFlowStartingPricingTiers]
     * for the opt-in replacement reachable from the Catalog and Settings
     * screens.
     *
     * This still runs on every app start rather than only in the database's
     * onCreate callback, so it keeps repairing installs left duplicated by
     * that old bug.
     */
    suspend fun ensureSeedDataPresent() {
        // Clean up first: an earlier build seeded from two places at once and
        // left a second copy of every catalog item and pricing tier.
        materialDao.deleteDuplicates()
        pricingTierDao.deleteDuplicates()

        if (shouldAutoSeedMaterialItems(materialDao.count())) materialDao.insertAll(SeedData.materialItems())
        if (shouldAutoSeedPricingTiers(pricingTierDao.count())) pricingTierDao.insertAll(SeedData.pricingTiers())
    }

    /**
     * Opt-in "Copy FenceFlowApp's starting list" action for the Catalog screen.
     * Inserts the same ninety-one items [ensureSeedDataPresent] used to seed
     * automatically, still labelled with the same unverified starting-price
     * `sourceDoc` -- choosing to copy them does not make them this company's
     * checked prices. Safe to call more than once: [deleteDuplicates] on the
     * next app start collapses any repeat copy back down.
     */
    suspend fun copyFenceFlowStartingCatalog() = guardWrite("copyFenceFlowStartingCatalog") { materialDao.insertAll(SeedData.materialItems()) }

    /**
     * Opt-in "Copy FenceFlowApp's starting tiers" action for the Settings
     * screen. See [copyFenceFlowStartingCatalog] -- same reasoning, for the
     * five pricing tiers instead of the catalog.
     */
    suspend fun copyFenceFlowStartingPricingTiers() = guardWrite("copyFenceFlowStartingPricingTiers") { pricingTierDao.insertAll(SeedData.pricingTiers()) }

    suspend fun catalogCount(): Int = materialDao.count()

    // Suspend readers used by cloud sync, which needs a one-shot snapshot
    // rather than a Flow it would have to collect and cancel.
    suspend fun getAllMaterialItems(): List<MaterialItem> = materialDao.getAll()
    suspend fun getAllPricingTiers(): List<PricingTier> = pricingTierDao.getAll()
    suspend fun getPunchList(jobId: Long): List<PunchListItem> = punchListDao.getForJob(jobId)
    suspend fun getChangeOrders(jobId: Long): List<ChangeOrder> = changeOrderDao.getForJob(jobId)

    /** See [getAllFenceRunsByJob]. */
    suspend fun getAllChangeOrdersByJob(): Map<Long, List<ChangeOrder>> =
        changeOrderDao.getAll().groupBy { it.jobId }
    suspend fun getJobSteps(jobId: Long): List<JobStep> = jobStepDao.getForJob(jobId)
    suspend fun getSiteMarkers(jobId: Long): List<SiteMarker> = siteMarkerDao.getForJob(jobId)

    fun observeTimeEntries(jobId: Long): Flow<List<TimeEntry>> = timeEntryDao.observeForJob(jobId)
    fun observeRunningTimers(): Flow<List<TimeEntry>> = timeEntryDao.observeRunning()

    /** [employeeId]'s shifts the office sent back or corrected, on any job -- see TimeEntryDao.observeReviewedForEmployee. */
    fun observeReviewedShifts(employeeId: Long): Flow<List<TimeEntry>> =
        timeEntryDao.observeReviewedForEmployee(employeeId)

    /** [employeeId]'s approved shifts on every job: a week's overtime spans jobs (CrewPay.forJob). */
    fun observeApprovedShifts(employeeId: Long): Flow<List<TimeEntry>> =
        timeEntryDao.observeApprovedForEmployee(employeeId)
    suspend fun getTimeEntries(jobId: Long): List<TimeEntry> = timeEntryDao.getForJob(jobId)
    suspend fun getAllTimeEntries(): List<TimeEntry> = timeEntryDao.getAll()
    suspend fun deleteTimeEntry(entry: TimeEntry) = deleteSynced(entry.syncId, "time_entries") { timeEntryDao.delete(entry) }
    suspend fun updateTimeEntry(entry: TimeEntry) = guardWrite("updateTimeEntry") { timeEntryDao.update(entry) }

    /** The fetch's write. A shift signed off or given another worker since it was read waits for the next sync. */
    suspend fun updateTimeEntryFromCloud(was: TimeEntry, next: TimeEntry): Boolean =
        guardWrite("updateTimeEntryFromCloud") {
            db.withTransaction {
                writeUnlessChanged(was, next, { timeEntryDao.getById(was.id) }, { timeEntryDao.update(it) })
            }
        }

    /** Shifts the cloud has permanently refused -- see [TimeEntry.isSyncBlocked]. */
    fun observeSyncBlockedTimeEntries(): Flow<List<TimeEntry>> = timeEntryDao.observeSyncBlocked()
    suspend fun getSyncBlockedTimeEntries(): List<TimeEntry> = timeEntryDao.getSyncBlocked()

    /**
     * The Time screen's Fix action: attach an employee to a shift the cloud
     * refused for having none, and clear the block so the next sync actually
     * tries it again. Works for any blocked shift, not only NEEDS_WORKER --
     * a person picking who worked it is also the right response to some
     * other permanent rejection tied to the employee link.
     *
     * Stamps [TimeEntry.workerChangedAt] as well. A shift the cloud has never
     * held goes up whole on the insert-only pass, new worker and all -- but a
     * shift it ALREADY holds is untouched by that pass, and the push writes a
     * held shift again only when this stamp says there is a change to send.
     * Without it the Fix would read "will upload on the next sync" and the
     * cloud would keep the old worker for ever.
     */
    suspend fun assignEmployeeAndRetry(entry: TimeEntry, employeeId: Long) {
        // The cloud refuses a shift whose employee_sync_id is blank, so a
        // worker with no sync id would clear the block only to earn it back
        // on the next sync. The Time screen filters these out of its picker;
        // this is the last line, for any other caller.
        val worker = employeeDao.getById(employeeId)
        require(worker != null && worker.syncId.isNotBlank()) {
            "employee $employeeId has no sync id, so the shift would be refused again"
        }
        timeEntryDao.update(
            entry.copy(
                employeeId = employeeId,
                syncBlockedReason = null,
                syncBlockedAt = null,
                syncBlockedDetail = null,
                workerChangedAt = System.currentTimeMillis()
            )
        )
    }

    /** The push's bookkeeping -- see the notes on [TimeEntryDao.markSyncBlocked]. */
    suspend fun markTimeEntrySyncBlocked(entryId: Long, reason: String, at: Long, detail: String?) =
        timeEntryDao.markSyncBlocked(entryId, reason, at, detail)

    suspend fun clearTimeEntrySyncBlock(entryId: Long) = timeEntryDao.clearSyncBlock(entryId)

    /** The cloud holds these shifts: they are no longer only on this phone. */
    suspend fun markShiftsInCloud(entries: List<TimeEntry>) {
        entries.filter { it.uploadOwed == true }.map { it.id }.chunked(500).forEach { timeEntryDao.markInCloud(it) }
    }

    /**
     * The cloud confirmed [entry]'s worker change. Returns 0, and clears
     * nothing, when [entry]'s stamp is stale -- a newer Fix is still owed.
     */
    suspend fun confirmWorkerChangeSynced(entry: TimeEntry): Int =
        entry.workerChangedAt?.let { timeEntryDao.confirmWorkerChange(entry.id, it) } ?: 0

    /**
     * Starts the clock for [employeeId] on this job. Returns the existing entry
     * untouched if THEIR shift is already running -- double-tapping Clock In
     * must never create two overlapping spans and double-bill the labor.
     *
     * Somebody else's running shift is no reason not to start this one. It used
     * to be: one clock per job, so on a phone passed round the crew the second
     * person got no shift at all, and their Clock Out ended the first one's.
     */
    suspend fun clockIn(
        jobId: Long,
        employeeId: Long?,
        hourlyRate: Double,
        /** What the phone saw at the tap; null = not asked (location clock-in off). */
        place: com.fenceestimator.app.ui.crew.ClockLocation.Punch? = null
    ): TimeEntry = guardWrite("clockIn") {
        db.withTransaction {
            timeEntryDao.runningForJob(jobId).firstOrNull { it.employeeId == employeeId }?.let { return@withTransaction it }
            val now = System.currentTimeMillis()
            val plain = TimeEntry(
                jobId = jobId, employeeId = employeeId, hourlyRate = hourlyRate, uploadOwed = true,
                // The tap, not the moment the fix came back.
                startedAt = place?.at?.coerceAtMost(now) ?: now
            )
            val entry = place?.let { p ->
                val job = jobDao.getById(jobId)
                with(com.fenceestimator.app.ui.crew.ClockLocation) { plain.withClockIn(p.stampFor(job?.siteLat, job?.siteLon)) }
            } ?: plain
            entry.copy(id = timeEntryDao.insert(entry))
        }
    }

    /** [employeeId]'s shifts still running on another job than [jobId]. */
    suspend fun runningElsewhere(employeeId: Long, jobId: Long): List<TimeEntry> =
        com.fenceestimator.app.cloud.ClockInIdentity.runningElsewhere(
            timeEntryDao.runningForEmployee(employeeId), employeeId, jobId
        )

    /**
     * Moves [employeeId]'s clock to this job: ends what they have running on
     * other jobs and starts here, both or neither.
     */
    suspend fun switchClock(
        jobId: Long,
        employeeId: Long,
        hourlyRate: Double,
        place: com.fenceestimator.app.ui.crew.ClockLocation.Punch? = null
    ): TimeEntry = guardWrite("switchClock") {
        db.withTransaction {
            // One reading, two punches: each measured from its own job's point.
            runningElsewhere(employeeId, jobId).forEach { clockOut(it.id, place) }
            clockIn(jobId, employeeId, hourlyRate, place)
        }
    }

    /** Ends every shift still running on a job: the fence is built, so nobody is on the clock there. */
    suspend fun clockOutEveryone(jobId: Long) = guardWrite("clockOutEveryone") {
        timeEntryDao.runningForJob(jobId).forEach { clockOut(it.id) }
    }

    /**
     * Ends shift [entryId] and puts it in the queue rather than straight onto the
     * books. Clocking out is a claim about hours worked; approving it is what
     * turns that into pay and into job cost.
     *
     * Also closes a break left running -- forgetting to tap End Break before
     * Clock Out must not leave breakStartedAt set with breakEndedAt and
     * breakMinutes forever null, because null there reads as "no break was
     * taken" and would silently give the break back as paid time. Freezing it
     * at the clock-out instant is the same rule [markJobComplete] already
     * applies to a shift left running.
     */
    suspend fun clockOut(
        entryId: Long,
        /** What the phone saw at the tap; null = not asked (location clock-in off). */
        place: com.fenceestimator.app.ui.crew.ClockLocation.Punch? = null
    ) = guardWrite("clockOut") {
        val running = timeEntryDao.getRunning(entryId) ?: return@guardWrite
        val clock = System.currentTimeMillis()
        // The tap, not the moment the fix came back; never before the start
        // or the break.
        val now = place?.at
            ?.let { it.coerceAtMost(clock).coerceAtLeast(maxOf(running.startedAt, running.breakStartedAt ?: 0L)) }
            ?: clock
        val withBreakClosed = if (running.isOnBreak) {
            val minutes = ((now - running.breakStartedAt!!) / 60_000L).coerceAtLeast(0L)
            running.copy(breakEndedAt = now, breakMinutes = minutes.toInt())
        } else {
            running
        }
        val ended = withBreakClosed.copy(endedAt = now)
        val stamped = place?.let { p ->
            val job = jobDao.getById(running.jobId)
            with(com.fenceestimator.app.ui.crew.ClockLocation) { ended.withClockOut(p.stampFor(job?.siteLat, job?.siteLon)) }
        } ?: ended
        timeEntryDao.update(stamped)
    }

    /**
     * Starts the unpaid break on the running shift [entryId].
     *
     * Idempotent like [clockIn]: double-tapping Start Break must not restart
     * the clock and quietly shrink the break already in progress. Returns
     * null when there is no running shift to attach a break to, so the caller
     * can say why nothing happened instead of the button silently doing
     * nothing.
     */
    suspend fun startBreak(entryId: Long): TimeEntry? = guardWrite("startBreak") {
        val running = timeEntryDao.getRunning(entryId) ?: return@guardWrite null
        if (running.isOnBreak) return@guardWrite running
        val updated = running.copy(breakStartedAt = System.currentTimeMillis())
        timeEntryDao.update(updated)
        updated
    }

    /**
     * Ends the break and freezes [TimeEntry.breakMinutes] -- the number the
     * office's timesheet and pay math actually read. Computed here, once,
     * from the two clocks, rather than asked of the crew member as a typed
     * number that could be wrong.
     *
     * Refuses rather than writes when the break would come out longer than
     * the shift has been running, which the database also enforces with a
     * constraint -- this is the phone finding out first, in the field,
     * instead of a sync failing days later with a SQLSTATE nobody on site can
     * read. Returns [BreakResult.TooLong] rather than clamping the value:
     * clamping would silently record a number the crew member never agreed
     * to.
     */
    suspend fun endBreak(entryId: Long): BreakResult = guardWrite("endBreak") {
        val running = timeEntryDao.getRunning(entryId) ?: return@guardWrite BreakResult.NoRunningShift
        val start = running.breakStartedAt ?: return@guardWrite BreakResult.NoBreakRunning
        if (running.breakEndedAt != null) return@guardWrite BreakResult.Ended(running)
        val now = System.currentTimeMillis()
        val minutes = ((now - start) / 60_000L).coerceAtLeast(0L)
        val shiftMinutesSoFar = ((now - running.startedAt) / 60_000L).coerceAtLeast(0L)
        if (minutes > shiftMinutesSoFar) return@guardWrite BreakResult.TooLong
        val updated = running.copy(breakEndedAt = now, breakMinutes = minutes.toInt())
        timeEntryDao.update(updated)
        BreakResult.Ended(updated)
    }

    /** Shifts waiting on a manager or the owner. */
    fun observeTimeAwaitingApproval(): Flow<List<TimeEntry>> = timeEntryDao.observeAwaitingApproval()

    fun observeFinishedTimeEntries(): Flow<List<TimeEntry>> = timeEntryDao.observeFinished()

    /** Shifts the crew have said are wrong -- see TimeEntryDao.observeDisputed. */
    fun observeDisputedTimeEntries(): Flow<List<TimeEntry>> = timeEntryDao.observeDisputed()

    /**
     * Signs off a shift so its hours count.
     *
     * Optionally with corrected times: the two things that actually go wrong
     * are a clock left running overnight and a lunch nobody clocked out for,
     * and both need the figure adjusted rather than the shift thrown away.
     *
     * **Nothing calls this any more, and a new caller would be a bug.** A
     * sign-off is now sent FIRST, through `approve_time_entry`
     * (com.fenceestimator.app.cloud.TimeApproval), and Room is written from
     * what the server said it stored. Writing the decision here and hoping the
     * push carries it is exactly what failed: the update push no longer sends
     * approved_at/rejected_at at all, and for a FOREMAN -- APPROVE_TIME, no
     * SEE_PAY -- it never could, because a colleague's row is invisible to
     * them and Postgres applies SELECT policies to the row an UPDATE reads. A
     * decision written straight into Room would sit on the handset for ever,
     * shown as settled, while the office still saw the shift pending. Kept
     * only because it is the shape the offline paths write; go through
     * TimeApprovalViewModel.sendDecision instead.
     */
    suspend fun approveTimeEntry(
        entry: TimeEntry,
        approvedBy: String,
        correctedStart: Long? = null,
        correctedEnd: Long? = null,
        note: String = ""
    ) = guardWrite("approveTimeEntry") {
        timeEntryDao.update(
            entry.copy(
                startedAt = correctedStart ?: entry.startedAt,
                endedAt = correctedEnd ?: entry.endedAt,
                approvedAt = System.currentTimeMillis(),
                approvedBy = approvedBy,
                rejectedAt = null,
                reviewNote = note
            )
        )
    }

    /**
     * Sends a shift back with a reason.
     *
     * Kept rather than deleted. The crew member needs to see why, and a
     * disputed shift that has been quietly removed is exactly the record you
     * want when someone says they were not paid for a day they worked.
     *
     * Same warning as [approveTimeEntry]: nothing calls this any more, because
     * a rejection is a decision and a decision goes through
     * `approve_time_entry` first.
     */
    suspend fun rejectTimeEntry(entry: TimeEntry, note: String) = guardWrite("rejectTimeEntry") {
        timeEntryDao.update(
            entry.copy(rejectedAt = System.currentTimeMillis(), approvedAt = null, reviewNote = note)
        )
    }

    fun observeSiteMarkers(jobId: Long): Flow<List<SiteMarker>> = siteMarkerDao.observeForJob(jobId)
    /**
     * A marker a PERSON placed or moved, marked to go up.
     *
     * Separate from [addSiteMarkerFromCloud] / [updateSiteMarkerFromCloud] on
     * purpose, and that split is the whole reason this works: markers had ONE
     * write path, used by the drawing screen AND by the pull. Marking there
     * would have the pull mark every row it wrote, so every marker would be
     * waiting to go up for ever and the two phones would carry on overwriting
     * each other with the mark along for the ride.
     */
    suspend fun addSiteMarker(marker: SiteMarker): Long = guardWrite("addSiteMarker") {
        siteMarkerDao.insert(marker.copy(pendingPush = true))
    }
    suspend fun updateSiteMarker(marker: SiteMarker) = guardWrite("updateSiteMarker") {
        siteMarkerDao.update(marker.copy(pendingPush = true))
    }

    /** The pull's door: takes the cloud's copy without marking it to go back up. */
    suspend fun addSiteMarkerFromCloud(marker: SiteMarker): Long = guardWrite("addSiteMarkerFromCloud") {
        siteMarkerDao.insert(marker.copy(pendingPush = false))
    }
    suspend fun updateSiteMarkerFromCloud(was: SiteMarker, next: SiteMarker): Boolean =
        guardWrite("updateSiteMarkerFromCloud") {
            db.withTransaction {
                writeUnlessChanged(was, next.copy(pendingPush = false), { siteMarkerDao.getById(was.id) }, { siteMarkerDao.update(it) })
            }
        }

    suspend fun getAllSiteMarkers(): List<SiteMarker> = siteMarkerDao.getAll()

    /**
     * The cloud took these markers: clear their [SiteMarker.pendingPush], but
     * ONLY where the row still holds exactly what was sent. A marker dragged
     * while the upsert was in flight has not gone up, and must stay marked --
     * clearing it would drop it from the next pass and let the pull put the
     * cloud's older position over it, which is the bug being fixed.
     *
     * Not a bare UPDATE ... SET pendingPush = 0 WHERE syncId IN (...): that is
     * what [ChangeOrderDao.clearPendingPush] does, it is dead code, and it is
     * exactly the wrong thing to copy.
     *
     * @param sent the rows as they were read for the push.
     */
    suspend fun markSiteMarkersPushed(sent: List<SiteMarker>) {
        if (sent.isEmpty()) return
        db.withTransaction {
            sent.forEach { was ->
                val now = siteMarkerDao.getBySyncId(was.syncId) ?: return@forEach
                if (siteMarkerStillAsSent(was, now)) siteMarkerDao.update(now.copy(pendingPush = false))
            }
        }
    }
    suspend fun deleteSiteMarker(marker: SiteMarker) = deleteSynced(marker.syncId, "site_markers") { siteMarkerDao.delete(marker) }

    fun observeChangeOrders(jobId: Long): Flow<List<ChangeOrder>> = changeOrderDao.observeForJob(jobId)
    /**
     * Saves a change order, new or edited.
     *
     * A bare insert of a row that already has an id raises a UNIQUE constraint
     * inside a viewModelScope launch, which nothing catches -- so repricing
     * approved extra work killed the app and the new figure never landed. The
     * job then went on billing the superseded amount: renegotiate $900 down to
     * $400 and the contract, the invoice and the payment link all stayed $500
     * too high, with nothing to show anything had gone wrong.
     */
    suspend fun saveChangeOrder(order: ChangeOrder): Long = guardWrite("saveChangeOrder") {
        saveChangeOrderRow(order.copy(pendingPush = true))
    }

    /**
     * An edit made HERE, so it is owed an upload ([ChangeOrder.pendingPush]).
     * Everything on this phone that changes an order goes through here or
     * [saveChangeOrder] -- and JobFileUploader storing the path of a signature
     * it has just uploaded through [updateChangeOrderStoredFile].
     */
    suspend fun editChangeOrder(id: Long, edit: (ChangeOrder) -> ChangeOrder) = guardWrite("editChangeOrder") {
        db.withTransaction {
            changeOrderDao.getById(id)?.let { changeOrderDao.update(edit(it).copy(pendingPush = true)) }
        }
    }

    /**
     * The cloud's copy, taken as it arrived: NOT owed an upload. A pull that
     * marked what it wrote would send it straight back on the next pass, and
     * two phones would trade the same order for ever -- which is exactly the
     * loop [ChangeOrder.pendingPush] exists to break.
     */
    suspend fun saveChangeOrderFromCloud(order: ChangeOrder): Long =
        saveChangeOrderRow(order.copy(pendingPush = false))

    /**
     * See [saveChangeOrderFromCloud]. Onto the order as it is at that moment;
     * [merge] answers null for "leave it". True when something was written.
     */
    suspend fun updateChangeOrderFromCloud(id: Long, merge: (ChangeOrder) -> ChangeOrder?): Boolean =
        db.withTransaction {
            val next = changeOrderDao.getById(id)?.let(merge)
            if (next != null) changeOrderDao.update(next.copy(pendingPush = false))
            next != null
        }

    /**
     * A file this phone has just DOWNLOADED, recorded on the order
     * (JobFileUploader.downloadMissing). The local file path never travels, so
     * this is neither a local edit nor the cloud's copy: the push queue is left
     * exactly as it was. Marking it would send the order back up for nothing;
     * unmarking it would drop a real edit still waiting to go.
     */
    suspend fun updateChangeOrderLocalFile(order: ChangeOrder, decide: (ChangeOrder) -> ChangeOrder?) {
        db.withTransaction {
            changeOrderDao.getById(order.id)?.let(decide)?.let { changeOrderDao.update(it) }
        }
    }

    /**
     * Where the signature of [order] was stored, on the order as it is now
     * ([decide]) and owed an upload, as any change made here. The order may have
     * been repriced while the picture was going up, and the copy it was read
     * from would bring the old signed price back.
     */
    suspend fun updateChangeOrderStoredFile(order: ChangeOrder, decide: (ChangeOrder) -> ChangeOrder?) =
        guardWrite("updateChangeOrder") {
            db.withTransaction {
                changeOrderDao.getById(order.id)?.let(decide)?.let { changeOrderDao.update(it.copy(pendingPush = true)) }
            }
        }

    private suspend fun saveChangeOrderRow(order: ChangeOrder): Long =
        if (order.id == 0L) {
            changeOrderDao.insert(order)
        } else {
            changeOrderDao.update(order)
            order.id
        }

    /** The orders waiting to go up, and the ways that queue is cleared. */
    suspend fun changeOrdersPendingPush(): List<ChangeOrder> = changeOrderDao.pendingPush()
    suspend fun clearChangeOrderPendingPush(syncIds: List<String>): Int =
        if (syncIds.isEmpty()) 0 else changeOrderDao.clearPendingPush(syncIds)
    suspend fun clearAllChangeOrderPendingPush(): Int = changeOrderDao.clearAllPendingPush()

    /** See [ChangeOrderDao.clearSignatureClearedMark]. */
    suspend fun clearChangeOrderSignatureClearedMark(syncIds: List<String>): Int =
        if (syncIds.isEmpty()) 0 else changeOrderDao.clearSignatureClearedMark(syncIds)

    /** See [ChangeOrderDao.forgetSignatureClearedMark]. */
    suspend fun forgetChangeOrderSignatureClear(syncIds: List<String>): Int =
        if (syncIds.isEmpty()) 0 else changeOrderDao.forgetSignatureClearedMark(syncIds)

    /**
     * The cloud took these orders: clear their [ChangeOrder.pendingPush], but
     * only where the row still holds exactly what was sent. The same guard as
     * [markLineItemsPushed], for the same reason -- an amount typed while the
     * upsert was in flight has not gone up, and must stay marked, or the next
     * pass leaves it behind and the pull puts the cloud's older value over it.
     *
     * @param sent the rows as they were read for the push (pendingPush true).
     */
    suspend fun markChangeOrdersPushed(sent: List<ChangeOrder>) {
        if (sent.isEmpty()) return
        db.withTransaction {
            sent.forEach { was ->
                val now = changeOrderDao.getBySyncId(was.syncId) ?: return@forEach
                if (changeOrderStillAsSent(was, now)) changeOrderDao.update(now.copy(pendingPush = false))
            }
        }
    }
    suspend fun deleteChangeOrder(order: ChangeOrder) = deleteSynced(order.syncId, "change_orders") { changeOrderDao.delete(order) }

    fun observeJobSteps(jobId: Long): Flow<List<JobStep>> = jobStepDao.observeForJob(jobId)
    /** A person's tick: owed to the cloud until it says it has it. */
    suspend fun updateJobStep(step: JobStep) =
        guardWrite("updateJobStep") { jobStepDao.update(step.copy(tickOwed = true)) }

    /** The sync's write, from the row as it is at that moment: somebody may have just ticked it. */
    suspend fun updateJobStepFromCloud(syncId: String, merge: (JobStep) -> JobStep) =
        guardWrite("updateJobStepFromCloud") {
            db.withTransaction {
                val now = jobStepDao.getBySyncId(syncId)
                val next = now?.let(merge)
                if (next != null && next != now) jobStepDao.update(next)
            }
        }

    /** The cloud holds the ticks of [sent], as they were read for the push. */
    suspend fun markStepTicksTaken(sent: List<JobStep>) = db.withTransaction {
        sent.forEach { jobStepDao.tickTaken(it.syncId, it.checked, it.completedAt) }
    }

    suspend fun markPunchTicksTaken(sent: List<PunchListItem>) = db.withTransaction {
        sent.forEach { punchListDao.tickTaken(it.syncId, it.resolved) }
    }

    /**
     * A step from the cloud this phone did not have when the fetch began. The
     * checklist may have been started here since, with the same ids
     * ([DefaultJobSteps.missingRows]); that row stays and the next fetch settles it.
     */
    suspend fun insertJobStepFromCloud(step: JobStep) = db.withTransaction {
        if (jobStepDao.getBySyncId(step.syncId) == null) jobStepDao.insert(step)
    }
    suspend fun insertTimeEntry(entry: TimeEntry): Long = timeEntryDao.insert(entry)

    // ---- Changes the crew made on site ----
    fun observeFieldChanges(jobId: Long): Flow<List<FieldChange>> = fieldChangeDao.observeForJob(jobId)
    /** Every field change nobody has looked at yet, across all jobs -- for the home screen. */
    fun observeUnacknowledgedFieldChanges(): Flow<List<FieldChange>> = fieldChangeDao.observeUnacknowledged()
    fun observeUnacknowledgedChanges(): Flow<List<FieldChange>> = fieldChangeDao.observeUnacknowledged()
    suspend fun getFieldChanges(jobId: Long): List<FieldChange> = fieldChangeDao.getForJob(jobId)
    suspend fun recordFieldChange(change: FieldChange): Long = guardWrite("recordFieldChange") { fieldChangeDao.insert(change) }
    /** For the sync: a cloud copy applied over the local row. */
    suspend fun updateFieldChangeFromCloud(was: FieldChange, next: FieldChange): Boolean = db.withTransaction {
        writeUnlessChanged(was, next, { fieldChangeDao.getById(was.id) }, { fieldChangeDao.update(it) })
    }
    /**
     * Records the crew asking for a change rather than making one.
     *
     * Kept apart from a report of work already done. A report says the line
     * moved and the office needs to know; a request says the crew think it
     * should move and are standing there waiting. Filing the second as the
     * first means nobody realises a decision is owed and the crew wait all
     * afternoon.
     */
    suspend fun requestPlanChange(jobId: Long, summary: String, detail: String, by: String, role: String) =
        guardWrite("requestPlanChange") {
            fieldChangeDao.insert(
                FieldChange(
                    jobId = jobId,
                    summary = summary,
                    detail = detail,
                    changedBy = by,
                    changedByRole = role,
                    isRequest = true
                )
            )
        }

    suspend fun decidePlanChange(change: FieldChange, approved: Boolean, by: String, note: String) =
        guardWrite("decidePlanChange") {
            fieldChangeDao.update(
                change.copy(
                    approvedAt = if (approved) System.currentTimeMillis() else null,
                    rejectedAt = if (approved) null else System.currentTimeMillis(),
                    decidedBy = by,
                    decisionNote = note,
                    acknowledgedAt = System.currentTimeMillis()
                )
            )
        }

    suspend fun acknowledgeFieldChanges(jobId: Long) = guardWrite("acknowledgeFieldChanges") {
        fieldChangeDao.acknowledgeAllForJob(jobId, System.currentTimeMillis())
    }

    /**
     * Seeds the three checklists the first time a job's crew view is opened.
     *
     * Checked per kind rather than "has any steps at all", so a job seeded
     * before the closing walkthrough existed gains it on next open instead of
     * being stuck without one forever.
     */
    suspend fun ensureJobStepsSeeded(jobId: Long) = guardWrite("ensureJobStepsSeeded") {
        // One transaction: the screen opened twice, or a sync landing in
        // between, must not add the same list again.
        db.withTransaction {
            val job = jobDao.getById(jobId)
            if (job != null) {
                val present = jobStepDao.getForJob(jobId).map { it.kind }.toSet()
                val toAdd = DefaultJobSteps.missingRows(job, present)
                if (toAdd.isNotEmpty()) jobStepDao.insertAll(toAdd)
            }
        }
    }

    fun observePunchList(jobId: Long): Flow<List<PunchListItem>> = punchListDao.observeForJob(jobId)
    suspend fun addPunchListItem(item: PunchListItem): Long = guardWrite("addPunchListItem") { punchListDao.insert(item) }
    suspend fun updatePunchListItem(item: PunchListItem) =
        guardWrite("updatePunchListItem") { punchListDao.update(item.copy(tickOwed = true)) }

    /** See [updateJobStepFromCloud]. */
    suspend fun updatePunchListItemFromCloud(syncId: String, merge: (PunchListItem) -> PunchListItem) =
        guardWrite("updatePunchListItemFromCloud") {
            db.withTransaction {
                val now = punchListDao.getBySyncId(syncId)
                val next = now?.let(merge)
                if (next != null && next != now) punchListDao.update(next)
            }
        }
    suspend fun deletePunchListItem(item: PunchListItem) = deleteSynced(item.syncId, "punch_list_items") { punchListDao.delete(item) }
}

/**
 * Whether a change order still holds what the push sent: only the columns that
 * actually travel ([com.fenceestimator.app.cloud.CloudChangeOrder]).
 * [ChangeOrder.signatureClearedAt] is deliberately not one of them -- it never
 * travels, and it has its own two guarded clears, so treating a change to it as
 * "not what was sent" would stop a row ever being unmarked.
 *
 * File scope, not a member, for the same reason [lineItemStillAsSent] is: this
 * is the rule, and a test has to be able to state it without building a
 * Repository and a database.
 */
/**
 * Everything about a site marker that the push carries. Two copies that agree
 * on all of it need nothing sent between them.
 *
 * jobId is deliberately absent: the push sends the job's SYNC id, and a
 * marker never moves between jobs. pendingPush is absent because it is the
 * mark itself, not content.
 */
internal fun siteMarkerPushContent(m: SiteMarker): List<Any?> = listOf(
    m.syncId, m.kind, m.x, m.y, m.label, m.widthFt, m.heightFt, m.rotationDeg
)

/**
 * Whether [now] -- the row as it is after the upsert came back -- still holds
 * exactly what [sent] carried up, so its [SiteMarker.pendingPush] may be
 * cleared ([Repository.markSiteMarkersPushed]). A drag that happened while the
 * request was in flight has not gone up, and the marker must stay marked.
 *
 * File scope, not a member, for the same reason [changeOrderStillAsSent] is:
 * this is the rule, and a test has to be able to state it without building a
 * Repository and a database.
 */
internal fun siteMarkerStillAsSent(sent: SiteMarker, now: SiteMarker): Boolean =
    siteMarkerPushContent(sent) == siteMarkerPushContent(now)

internal fun changeOrderStillAsSent(sent: ChangeOrder, now: ChangeOrder): Boolean =
    sent.syncId == now.syncId &&
        sent.description == now.description &&
        sent.additionalFeet == now.additionalFeet &&
        sent.additionalCost == now.additionalCost &&
        sent.materialCost == now.materialCost &&
        sent.signedAt == now.signedAt &&
        sent.signatureStoragePath == now.signatureStoragePath &&
        sent.inAcceptedTotal == now.inAcceptedTotal
