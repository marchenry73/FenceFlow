package com.fenceestimator.app.data

import androidx.room.Dao
import androidx.room.Delete
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.RawQuery
import androidx.room.Transaction
import androidx.room.Update
import kotlinx.coroutines.flow.Flow

@Dao
interface JobDao {
    /**
     * The job list: every job this phone may still see. A job whose person
     * was taken off it ([Job.accessEndedAt]) is left out -- it is kept on
     * the phone, not shown as work, and [observeHeld] lists it instead.
     */
    @Query("SELECT * FROM jobs WHERE accessEndedAt IS NULL ORDER BY updatedAt DESC")
    fun observeAll(): Flow<List<Job>>

    /**
     * Jobs kept on this phone after their person was taken off them, most
     * recently lost first. Their unsent work waits here; a running shift on
     * one can still be clocked out (it is opened by id, which is unfiltered).
     */
    @Query("SELECT * FROM jobs WHERE accessEndedAt IS NOT NULL ORDER BY accessEndedAt DESC")
    fun observeHeld(): Flow<List<Job>>

    // By id is deliberately unfiltered: a held job must still open, or a
    // shift running on it could never be clocked out.
    @Query("SELECT * FROM jobs WHERE id = :jobId")
    fun observeById(jobId: Long): Flow<Job?>

    @Query("SELECT * FROM jobs WHERE id = :jobId")
    suspend fun getById(jobId: Long): Job?

    /** The schedule and the today widget: never a job this person is no longer on, nor a cancelled one. */
    @Query("SELECT * FROM jobs WHERE scheduledDate >= :startMillis AND scheduledDate < :endMillis AND accessEndedAt IS NULL AND cancelledAt IS NULL ORDER BY scheduledDate ASC")
    suspend fun getScheduledBetween(startMillis: Long, endMillis: Long): List<Job>

    /**
     * Every job on the phone, held ones included -- on purpose. Sync, the
     * sign-out guard and the uploaders read this: a held job's shifts must
     * still go up and its unsent edits must still count as unsent.
     */
    @Query("SELECT * FROM jobs")
    suspend fun getAll(): List<Job>

    /** The server keeps [Job.siteAccess]: it has sent it on at least one job. */
    @Query("SELECT EXISTS(SELECT 1 FROM jobs WHERE siteAccess IS NOT NULL)")
    suspend fun anySiteAccess(): Boolean

    /** Every live job this phone may still see, for readers that act on work (alerts, summaries). */
    @Query("SELECT * FROM jobs WHERE accessEndedAt IS NULL AND cancelledAt IS NULL")
    suspend fun getVisible(): List<Job>

    /**
     * Marks jobs as no longer this person's ([Job.accessEndedAt]). Keeps the
     * first time for a job already held, so "kept since" does not creep
     * forward on every pass. Bookkeeping: updatedAt is not touched, or every
     * hidden job would read as edited here and be owed a push it may not make.
     */
    @Query("UPDATE jobs SET accessEndedAt = :at WHERE syncId IN (:syncIds) AND accessEndedAt IS NULL")
    suspend fun markAccessEnded(syncIds: List<String>, at: Long): Int

    /** Brings held jobs back into the list. Bookkeeping, as [markAccessEnded]. */
    @Query("UPDATE jobs SET accessEndedAt = NULL WHERE syncId IN (:syncIds) AND accessEndedAt IS NOT NULL")
    suspend fun clearAccessEnded(syncIds: List<String>): Int

    /** Brings every held job back: this phone sees every job again. */
    @Query("UPDATE jobs SET accessEndedAt = NULL WHERE accessEndedAt IS NOT NULL")
    suspend fun clearAllAccessEnded(): Int

    @Insert
    suspend fun insert(job: Job): Long

    @Update
    suspend fun update(job: Job)

    @Delete
    suspend fun delete(job: Job)

    /**
     * Resets every MONEY_KEYS-mapped column to [Job]'s own default, for every
     * job on this phone, without touching updatedAt.
     *
     * This is bookkeeping the phone is doing to itself the moment a DENIED
     * answer says this account may not hold real money any more -- not a
     * user edit -- so bumping the clock here would make every job look
     * "newer locally" on the very next sync pass and push a bare scrub
     * straight over real office data (offline-sync-edit-clock). See
     * [com.fenceestimator.app.cloud.MONEY_KEYS] for the column list this
     * mirrors; the two lists are meant to be read side by side.
     */
    @Query(
        "UPDATE jobs SET " +
            "taxRatePercent = 7.0, markupPercent = 0.0, discountPercent = 0.0, " +
            "laborRatePerFt = 0.0, laborFlatFee = 0.0, minimumJobCharge = 0.0, minimumLaborCharge = 0.0, " +
            "teardownFlatFee = 0.0, teardownRatePerFt = 0.0, gateRatePerFt = 20.0, trashHaulFee = 0.0, " +
            "depositAmount = 0.0, amountPaid = 0.0, refundedAmount = 0.0, refundedAt = NULL, refundReason = '', " +
            // depositIsAuto with it: it is not an amount, but it decides
            // whether an amount moves on its own, and a demoted phone that
            // kept it true would carry a job whose deposit still followed
            // the price. Back to Job's own default, which is false --
            // somebody chose this figure -- the cautious direction.
            // (No double quotes in this comment: ScrubMoneyCoverageTest
            //  rebuilds the query from every quoted run between @Query and
            //  the function, so a quoted phrase here is spliced into the
            //  SQL and glues itself to the next column name.)
            "depositIsAuto = 0, " +
            "paymentStatus = 'UNPAID', isInvoiced = 0, paymentsFromProcessor = 0, " +
            // acceptedTotal joined MONEY_KEYS (accepted_total) with the price
            // stability change and was left off this list, so a phone demoted
            // to crew kept every customer's accepted price on disk -- and the
            // crew adoption merges with keepMoney, which then held it for good.
            // ScrubMoneyCoverageTest reads this query and fails if any
            // MONEY_KEYS column with a Job field is missing from it.
            "signedContractTotal = 0.0, acceptedTotal = NULL, tipAmount = 0.0, " +
            "paymentLinkUrl = '', paymentLinkAmount = 0.0, " +
            "pricingTierName = '', supplierQuoteReference = '', quoteSentAt = NULL, " +
            // The remembered rates go too, and the row says its figures are
            // not real ones (NO_MONEY_HERE).
            "moneyBase = '{}', cancellationRetained = NULL"
    )
    suspend fun scrubMoney(): Int

    /**
     * Marks every job on a phone that may not see money ([NO_MONEY_HERE]), so
     * that the day it may, its zeros are neither sent nor priced from. Writes
     * only rows not marked yet, so a pass that has nothing to do writes nothing.
     */
    @Query("UPDATE jobs SET moneyBase = '{}' WHERE moneyBase IS NULL OR moneyBase <> '{}'")
    suspend fun markMoneyless(): Int
}

@Dao
interface FenceRunDao {
    @Query("SELECT * FROM fence_runs WHERE jobId = :jobId ORDER BY sortOrder ASC, syncId ASC")
    fun observeForJob(jobId: Long): Flow<List<FenceRun>>

    @Query("SELECT * FROM fence_runs WHERE jobId = :jobId ORDER BY sortOrder ASC, syncId ASC")
    suspend fun getForJob(jobId: Long): List<FenceRun>

    /** Every run in one query, for figures that span all jobs. */
    @Query("SELECT * FROM fence_runs ORDER BY sortOrder ASC, syncId ASC")
    suspend fun getAll(): List<FenceRun>

    @Query("SELECT * FROM fence_runs WHERE id = :id")
    suspend fun getById(id: Long): FenceRun?

    @Query("SELECT * FROM fence_runs WHERE id = :id")
    fun observeById(id: Long): Flow<FenceRun?>

    @Insert
    suspend fun insert(run: FenceRun): Long

    @Update
    suspend fun update(run: FenceRun)

    @Delete
    suspend fun delete(run: FenceRun)
}

@Dao
interface MaterialItemDao {
    // ORDER BY is load-bearing here, not cosmetic. Without it SQLite returns
    // rows in whatever order the storage engine likes, and the estimate
    // engine breaks ties by list position -- so the same drawing repriced
    // twice could pick a DIFFERENT product for the same role, and the
    // customer watched their quote flip between the white panel at $52.35
    // and the gray one at $54.50 "by itself".
    @Query("SELECT * FROM material_items ORDER BY category, name, id")
    suspend fun getAll(): List<MaterialItem>
    @Query("SELECT * FROM material_items WHERE isActive = 1 ORDER BY category, name")
    fun observeAllActive(): Flow<List<MaterialItem>>

    @Query("SELECT * FROM material_items ORDER BY category, name")
    fun observeAll(): Flow<List<MaterialItem>>

    @Query("SELECT * FROM material_items WHERE id = :id")
    suspend fun getById(id: Long): MaterialItem?

    @Query("SELECT * FROM material_items WHERE syncId = :syncId LIMIT 1")
    suspend fun getBySyncId(syncId: String): MaterialItem?

    /** One column and nothing else, so an item being saved at this moment keeps what was typed. */
    @Query("UPDATE material_items SET cloudBase = :base WHERE syncId = :syncId AND cloudBase IS NULL")
    suspend fun rememberBase(syncId: String, base: String): Int

    @Query("SELECT * FROM material_items WHERE role = :role AND isActive = 1 ORDER BY coversFt ASC")
    suspend fun getByRole(role: MaterialRole): List<MaterialItem>

    @Query("SELECT COUNT(*) FROM material_items")
    suspend fun count(): Int

    /**
     * Removes catalog duplicates from the old double-seeding bug. Matches on
     * name+role+fenceType+colorOrFinish so genuinely different items (same
     * name, different manufacturer price) are left alone.
     */
    @Query(
        "DELETE FROM material_items WHERE id NOT IN (" +
            "SELECT MIN(id) FROM material_items " +
            "GROUP BY name, role, fenceType, colorOrFinish, IFNULL(manufacturerId, -1))"
    )
    suspend fun deleteDuplicates(): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(item: MaterialItem): Long

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertAll(items: List<MaterialItem>)

    @Update
    suspend fun update(item: MaterialItem)

    @Delete
    suspend fun delete(item: MaterialItem)

    /**
     * See [JobDao.scrubMoney] -- same reasoning, does not touch lastUpdated.
     *
     * cloudBase goes too: it holds the same prices, and beside it the zeros
     * would read as a change made here and be sent.
     */
    @Query("UPDATE material_items SET unitPrice = 0.0, cloudBase = NULL")
    suspend fun scrubMoney(): Int
}

@Dao
interface EstimateLineItemDao {
    @Query("SELECT * FROM estimate_line_items WHERE jobId = :jobId ORDER BY sortOrder ASC, syncId ASC")
    fun observeForJob(jobId: Long): Flow<List<EstimateLineItem>>

    @Query("SELECT * FROM estimate_line_items WHERE jobId = :jobId ORDER BY sortOrder ASC, syncId ASC")
    suspend fun getForJob(jobId: Long): List<EstimateLineItem>

    /** Every line item in one query, for figures that span all jobs. */
    @Query("SELECT * FROM estimate_line_items ORDER BY sortOrder ASC, syncId ASC")
    suspend fun getAll(): List<EstimateLineItem>

    @Insert
    suspend fun insert(item: EstimateLineItem): Long

    @Insert
    suspend fun insertAll(items: List<EstimateLineItem>)

    @Update
    suspend fun update(item: EstimateLineItem)

    @Delete
    suspend fun delete(item: EstimateLineItem)

    @Query("DELETE FROM estimate_line_items WHERE fenceRunId = :runId AND isAutoGenerated = 1")
    suspend fun deleteAutoGeneratedForRun(runId: Long)

    /**
     * Clears the lines the takeoff produced for this run that nobody has
     * changed by hand.
     *
     * This used to be keyed on role alone ("role != 'NONE'"), because the
     * delete before that skipped edited lines and the next Suggest then added
     * a second copy of each. Keying on role fixed the duplicates by deleting
     * the edited lines too -- which is how a quantity the owner typed was
     * thrown away on every regenerate and on every sync echo that looked like
     * a drawing change. The duplicates are now prevented where they came from
     * instead: TakeoffLineMerge never writes a built line beside the edited
     * line that stands for it (same sync id, or the one line of its role), so
     * deleting only auto rows leaves one line per thing. Hand-typed extras
     * have no role and are left alone.
     */
    // role != 'NONE', not "role is not null". The column is not nullable -- it
    // stores the enum name and defaults to NONE -- so a null check matches every
    // row, which would take hand-typed extras with it if one were ever attached
    // to a run. NONE is what "no material role" actually looks like here.
    @Query("DELETE FROM estimate_line_items WHERE fenceRunId = :runId AND role != 'NONE' AND isAutoGenerated = 1")
    suspend fun deleteAutoGeneratedTakeoffForRun(runId: Long)

    /**
     * Every takeoff line on the run, edited or not, in the estimate's own
     * order. Ordered because the supplier-quote carry-over keeps the last row
     * per role (TakeoffLineMerge.withQuotedPrices) and an edited line claims
     * the first matching built line (TakeoffLineMerge.claimedByEdits); an
     * unordered read would make both whatever SQLite felt like that day.
     */
    @Query("SELECT * FROM estimate_line_items WHERE fenceRunId = :runId AND role != 'NONE' ORDER BY sortOrder ASC, syncId ASC")
    suspend fun getGeneratedForRun(runId: Long): List<EstimateLineItem>

    /**
     * Delete and re-insert as one unit. Two quick taps on Suggest Quantities
     * used to interleave -- both deletes ran, then both inserts -- which is the
     * other way the estimate ended up with everything twice. Only ever called
     * with TakeoffLineMerge's `insert` (Repository.replaceAutoGeneratedLineItemsForRun),
     * which never carries a sync id an edited line on the run still holds.
     */
    @Transaction
    suspend fun replaceAutoGeneratedForRun(runId: Long, items: List<EstimateLineItem>) {
        deleteAutoGeneratedTakeoffForRun(runId)
        insertAll(items)
    }

    @Query("DELETE FROM estimate_line_items WHERE jobId = :jobId")
    suspend fun deleteAllForJob(jobId: Long)

    @Query("SELECT * FROM estimate_line_items WHERE id = :id")
    suspend fun getById(id: Long): EstimateLineItem?

    /** One line by its sync id -- Repository.markLineItemsPushed re-reads it inside a transaction. */
    @Query("SELECT * FROM estimate_line_items WHERE syncId = :syncId LIMIT 1")
    suspend fun getBySyncId(syncId: String): EstimateLineItem?

    /**
     * Takeoff lines that lost their fence run. Only the old cloud pull could
     * produce these.
     *
     * Matched on role != 'NONE', NOT on "role is not null". The column is not
     * nullable -- it stores the enum name and defaults to NONE -- so a null
     * check is always true and would delete the user's hand-typed extras along
     * with the orphans. A hand-typed item has no material role, which is what
     * NONE means, and that is what keeps it safe here.
     */
    @Query("DELETE FROM estimate_line_items WHERE fenceRunId IS NULL AND role != 'NONE'")
    suspend fun deleteOrphanedGenerated(): Int

    /**
     * The orphans, read before they are cleared.
     *
     * NOT so their cloud copies can be tombstoned -- that is exactly what
     * Repository.deleteOrphanedGeneratedLineItems stopped doing on 2026-10-02,
     * and the comment that used to sit here saying otherwise is the one that
     * made destroying 100 cloud rows look like the intended design (66 was the
     * first count; the live table says 100 across 10 jobs -- see that method). The rows are
     * read only so the pending-resurrection list can forget them; see that
     * method for the whole argument.
     */
    @Query("SELECT * FROM estimate_line_items WHERE fenceRunId IS NULL AND role != 'NONE'")
    suspend fun orphanedGenerated(): List<EstimateLineItem>

    /**
     * EVERY line on the run, whatever its role and whether or not it was
     * hand-typed, read BEFORE the run is deleted.
     *
     * Read, not deleted: the Room foreign key on fenceRunId is ON DELETE
     * CASCADE, so SQLite removes all of these in the same transaction as the
     * run and no code here has to. That cascade is also why this query has to
     * exist -- it takes the rows out with no PendingDeletion for any of them,
     * so the CLOUD copies were left alive for ever with their run tombstoned
     * out from under them. Repository.deleteFenceRun reads this list first and
     * queues their tombstones, which is the one place in the app that
     * positively knows those lines are gone.
     *
     * Role is deliberately not filtered. The cascade does not filter either: a
     * hand-typed extra that happens to hang off the run goes with it, so its
     * cloud copy must go too or it comes back as a stray on the next pull.
     */
    @Query("SELECT * FROM estimate_line_items WHERE fenceRunId = :runId")
    suspend fun allForRun(runId: Long): List<EstimateLineItem>

    /**
     * See [JobDao.scrubMoney] -- same reasoning. EstimateLineItem carries no
     * edit clock to protect. Also unmarks every line: a zero-priced copy must
     * never be the one waiting to go up (see [clearAllPendingPush]).
     */
    @Query("UPDATE estimate_line_items SET unitPrice = 0.0, supplierUnitPrice = NULL, pendingPush = 0")
    suspend fun scrubMoney(): Int

    /**
     * Nothing on this phone is owed an upload any more. For a phone whose
     * lines came through the money-free door: every one is priced at zero,
     * and a line still marked would go up the moment the phone was promoted
     * -- and the pull, which never writes over a marked line, would not have
     * replaced it first. The upgrade marks every existing line once
     * (SchemaV44), crew phones included.
     */
    @Query("UPDATE estimate_line_items SET pendingPush = 0 WHERE pendingPush = 1")
    suspend fun clearAllPendingPush(): Int
}

@Dao
interface ManufacturerDao {
    @Query("SELECT * FROM manufacturers ORDER BY name")
    fun observeAll(): Flow<List<Manufacturer>>

    @Query("SELECT * FROM manufacturers ORDER BY name")
    suspend fun getAll(): List<Manufacturer>

    @Query("SELECT * FROM manufacturers WHERE id = :id")
    suspend fun getById(id: Long): Manufacturer?

    /** One column and nothing else, so a supplier being saved at this moment keeps what was typed. */
    @Query("UPDATE manufacturers SET cloudBase = :base WHERE syncId = :syncId AND cloudBase IS NOT :base")
    suspend fun rememberBase(syncId: String, base: String): Int

    @Insert
    suspend fun insert(manufacturer: Manufacturer): Long

    @Update
    suspend fun update(manufacturer: Manufacturer)

    @Delete
    suspend fun delete(manufacturer: Manufacturer)
}

@Dao
interface PricingTierDao {
    @Query("SELECT * FROM pricing_tiers")
    suspend fun getAll(): List<PricingTier>
    @Query("SELECT * FROM pricing_tiers ORDER BY sortOrder ASC, syncId ASC")
    fun observeAll(): Flow<List<PricingTier>>

    @Query("SELECT COUNT(*) FROM pricing_tiers")
    suspend fun count(): Int

    @Query("SELECT * FROM pricing_tiers WHERE id = :id")
    suspend fun getById(id: Long): PricingTier?

    @Query("SELECT * FROM pricing_tiers WHERE syncId = :syncId LIMIT 1")
    suspend fun getBySyncId(syncId: String): PricingTier?

    /** As [MaterialItemDao.rememberBase]. */
    @Query("UPDATE pricing_tiers SET cloudBase = :base WHERE syncId = :syncId AND cloudBase IS NULL")
    suspend fun rememberBase(syncId: String, base: String): Int

    /** Removes duplicate tiers left behind by the old double-seeding bug, keeping the original of each name. */
    @Query("DELETE FROM pricing_tiers WHERE id NOT IN (SELECT MIN(id) FROM pricing_tiers GROUP BY name)")
    suspend fun deleteDuplicates(): Int

    @Insert
    suspend fun insert(tier: PricingTier): Long

    @Insert
    suspend fun insertAll(tiers: List<PricingTier>)

    @Update
    suspend fun update(tier: PricingTier)

    @Delete
    suspend fun delete(tier: PricingTier)

    /**
     * Wipes the local cache of every tier. Used only when this phone is
     * confirmed DENIED: pricing tiers are money end to end, so there is no
     * field to zero, only a company-wide list this phone has no business
     * holding -- the cloud keeps every row, and the next ALLOWED pass pulls
     * them straight back.
     */
    @Query("DELETE FROM pricing_tiers")
    suspend fun deleteAll(): Int
}

@Dao
interface JobPhotoDao {
    @Query("SELECT * FROM job_photos WHERE jobId = :jobId AND deletedAt IS NULL ORDER BY takenAt DESC")
    fun observeForJob(jobId: Long): Flow<List<JobPhoto>>

    @Query("SELECT * FROM job_photos WHERE jobId = :jobId AND deletedAt IS NULL")
    suspend fun getForJob(jobId: Long): List<JobPhoto>

    /** One photo as it is now, removed or not. */
    @Query("SELECT * FROM job_photos WHERE id = :id")
    suspend fun getById(id: Long): JobPhoto?

    /** Every photo on the phone, for the unsynced-work check -- one query beats one per job. */
    @Query("SELECT * FROM job_photos")
    suspend fun getAll(): List<JobPhoto>

    /**
     * Every photo INCLUDING the ones stamped deleted.
     *
     * The sync has to see a tombstone. If it read the filtered list above, a
     * photo this phone deleted would look like a photo this phone has never
     * heard of -- and the pull would helpfully put it back.
     */
    @Query("SELECT * FROM job_photos")
    suspend fun getAllForSync(): List<JobPhoto>

    /** By sync id, tombstones included, so the pull can match what it reads. */
    @Query("SELECT * FROM job_photos WHERE syncId IN (:syncIds)")
    suspend fun bySyncIds(syncIds: List<String>): List<JobPhoto>

    @Update
    suspend fun update(photo: JobPhoto)

    @Insert
    suspend fun insert(photo: JobPhoto): Long

    @Delete
    suspend fun delete(photo: JobPhoto)
}

@Dao
interface InventoryItemDao {
    @Query("SELECT * FROM inventory_items WHERE jobId = :jobId ORDER BY kind, sortOrder ASC, id ASC")
    fun observeForJob(jobId: Long): Flow<List<InventoryChecklistItem>>

    @Query("SELECT * FROM inventory_items WHERE jobId = :jobId")
    suspend fun getForJob(jobId: Long): List<InventoryChecklistItem>

    @Insert
    suspend fun insert(item: InventoryChecklistItem): Long

    @Insert
    suspend fun insertAll(items: List<InventoryChecklistItem>)

    @Update
    suspend fun update(item: InventoryChecklistItem)

    @Delete
    suspend fun delete(item: InventoryChecklistItem)

    @Query("DELETE FROM inventory_items WHERE jobId = :jobId AND kind = :kind")
    suspend fun deleteByKind(jobId: Long, kind: InventoryKind)
}

@Dao
interface PendingDeletionDao {
    @Query("SELECT * FROM pending_deletions")
    suspend fun getAll(): List<PendingDeletion>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(deletion: PendingDeletion)

    @Query("DELETE FROM pending_deletions WHERE syncId = :syncId")
    suspend fun clear(syncId: String)

    /**
     * Cancels queued deletes for rows that are alive again. Scoped to one
     * table so a sync id can never cancel another table's delete. Callers
     * chunk the list: SQLite caps bind variables per statement.
     */
    @Query("DELETE FROM pending_deletions WHERE tableName = :tableName AND syncId IN (:syncIds)")
    suspend fun clearFor(tableName: String, syncIds: List<String>): Int

    /**
     * Cancels every queued line-item delete whose line is alive on this phone.
     *
     * Every path that queues one removes the line in the same breath (a
     * regenerate, Delete, the orphan sweep), so a live line with a queued
     * delete can only mean its sync id came back -- line ids are deterministic
     * (run + role), and a role that left the takeoff and returned is the same
     * id. Builds before the price-stability change never cancelled those, so
     * phones carry them; on a MANAGER phone, whose line tombstones the server
     * refused, they piled up. Once the server accepts a manager's takeoff
     * tombstones, the first sync would land every one of them on a live line,
     * and the reaper would then delete it on every device -- the vanishing
     * lines, set off by the fix. One statement, so no line can come or go
     * between the check and the delete.
     */
    @Query(
        "DELETE FROM pending_deletions WHERE tableName = 'estimate_line_items' " +
            "AND syncId IN (SELECT syncId FROM estimate_line_items)"
    )
    suspend fun clearStaleLineItemDeletes(): Int
}

/** See [PendingResurrection]. */
@Dao
interface PendingResurrectionDao {
    @Query("SELECT syncId FROM pending_resurrections")
    suspend fun allSyncIds(): List<String>

    /** IGNORE, so a line already waiting keeps its original queuedAt. */
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insertAll(rows: List<PendingResurrection>)

    /** Callers chunk the list: SQLite caps bind variables per statement. */
    @Query("DELETE FROM pending_resurrections WHERE syncId IN (:syncIds)")
    suspend fun deleteAll(syncIds: List<String>): Int
}

@Dao
interface TimeEntryDao {
    @Query("SELECT * FROM time_entries WHERE jobId = :jobId ORDER BY startedAt DESC")
    fun observeForJob(jobId: Long): Flow<List<TimeEntry>>

    @Query("SELECT * FROM time_entries WHERE endedAt IS NULL ORDER BY startedAt DESC")
    fun observeRunning(): Flow<List<TimeEntry>>

    /**
     * One person's shifts the office has answered -- sent back, or its hours
     * corrected -- on any job on the phone, kept ones included. It is their
     * pay whichever job it was worked on (see CrewAttentionViewModel).
     */
    @Query(
        "SELECT * FROM time_entries WHERE employeeId = :employeeId " +
            "AND (rejectedAt IS NOT NULL OR correctedAt IS NOT NULL) ORDER BY startedAt DESC"
    )
    fun observeReviewedForEmployee(employeeId: Long): Flow<List<TimeEntry>>

    /**
     * One person's approved shifts on every job on the phone: a week's
     * overtime is counted over all of them (CrewPay.forJob's allMyShifts).
     */
    @Query("SELECT * FROM time_entries WHERE employeeId = :employeeId AND approvedAt IS NOT NULL")
    fun observeApprovedForEmployee(employeeId: Long): Flow<List<TimeEntry>>

    /** Finished shifts nobody has signed off yet, oldest first so the queue drains in order. */
    @Query(
        "SELECT * FROM time_entries WHERE endedAt IS NOT NULL " +
            "AND approvedAt IS NULL AND rejectedAt IS NULL ORDER BY endedAt ASC"
    )
    fun observeAwaitingApproval(): Flow<List<TimeEntry>>

    /** Every shift that has ended: what a waiting one is compared with. */
    @Query("SELECT * FROM time_entries WHERE endedAt IS NOT NULL")
    fun observeFinished(): Flow<List<TimeEntry>>

    /**
     * Shifts a crew member has objected to, whichever way they were decided.
     *
     * Deliberately NOT filtered to the approval queue. An objection can only
     * be raised after the hours were corrected, and on this screen correcting
     * is part of the same action as approving -- so by the time anyone
     * disputes, the shift has already left [observeAwaitingApproval]. The one
     * live example on 25 September was disputed thirty-seven seconds after it
     * was approved. A flag on the pending queue would have shown none of the
     * disputes that actually exist, which is the same "nothing to show reads
     * as nothing wrong" shape this whole item is about.
     *
     * Newest objection first. Whether one still stands against the times as
     * they are now is [TimeEntry.hasOpenDispute]'s question, not SQL's.
     */
    @Query(
        "SELECT * FROM time_entries WHERE correctionDisputedAt IS NOT NULL " +
            "ORDER BY correctionDisputedAt DESC"
    )
    fun observeDisputed(): Flow<List<TimeEntry>>

    /** One per person, not one per job: a phone can be passed round the crew. */
    @Query("SELECT * FROM time_entries WHERE jobId = :jobId AND endedAt IS NULL")
    suspend fun runningForJob(jobId: Long): List<TimeEntry>

    /** This person's open shifts, on whichever job. */
    @Query("SELECT * FROM time_entries WHERE employeeId = :employeeId AND endedAt IS NULL")
    suspend fun runningForEmployee(employeeId: Long): List<TimeEntry>

    @Query("SELECT * FROM time_entries WHERE id = :id AND endedAt IS NULL")
    suspend fun getRunning(id: Long): TimeEntry?

    @Query("SELECT * FROM time_entries WHERE id = :id")
    suspend fun getById(id: Long): TimeEntry?

    @Query("SELECT * FROM time_entries")
    suspend fun getAll(): List<TimeEntry>

    @Query("SELECT * FROM time_entries WHERE jobId = :jobId")
    suspend fun getForJob(jobId: Long): List<TimeEntry>

    /** Shifts a push has marked as permanently rejected -- see [TimeEntry.isSyncBlocked]. */
    @Query("SELECT * FROM time_entries WHERE syncBlockedReason IS NOT NULL ORDER BY syncBlockedAt DESC")
    fun observeSyncBlocked(): Flow<List<TimeEntry>>

    @Query("SELECT * FROM time_entries WHERE syncBlockedReason IS NOT NULL ORDER BY syncBlockedAt DESC")
    suspend fun getSyncBlocked(): List<TimeEntry>

    @Insert
    suspend fun insert(entry: TimeEntry): Long

    @Update
    suspend fun update(entry: TimeEntry)

    @Delete
    suspend fun delete(entry: TimeEntry)

    /** See [JobDao.scrubMoney] -- same reasoning. TimeEntry carries no edit clock to protect. */
    @Query("UPDATE time_entries SET hourlyRate = 0.0")
    suspend fun scrubMoney(): Int

    /*
     * The three below are the push's bookkeeping, written as column-level
     * updates rather than `update(entry.copy(...))` on purpose: the push works
     * from a snapshot read at the top of the pass, and writing that whole
     * snapshot back would undo anything a person did to the shift while the
     * requests were in flight -- a sign-off, or a second Fix.
     */

    /** The cloud holds these shifts now. Callers chunk the list: SQLite caps bind variables. */
    @Query("UPDATE time_entries SET uploadOwed = 0 WHERE uploadOwed = 1 AND endedAt IS NOT NULL AND id IN (:ids)")
    suspend fun markInCloud(ids: List<Long>): Int

    /** Records the server's refusal of one shift, and when (see [TimeEntry.syncBlockedAt]). */
    @Query(
        "UPDATE time_entries SET syncBlockedReason = :reason, syncBlockedAt = :at, " +
            "syncBlockedDetail = :detail WHERE id = :id"
    )
    suspend fun markSyncBlocked(id: Long, reason: String, at: Long, detail: String?): Int

    /** Clears a refusal the shift has since got past. */
    @Query(
        "UPDATE time_entries SET syncBlockedReason = NULL, syncBlockedAt = NULL, " +
            "syncBlockedDetail = NULL WHERE id = :id"
    )
    suspend fun clearSyncBlock(id: Long): Int

    /**
     * The cloud now holds the worker change stamped [changedAt]. A no-op when
     * the stamp has moved on -- somebody picked again while this one was in
     * flight, and that newer choice still has to go up.
     */
    @Query(
        "UPDATE time_entries SET workerChangedAt = NULL, syncBlockedReason = NULL, " +
            "syncBlockedAt = NULL, syncBlockedDetail = NULL " +
            "WHERE id = :id AND workerChangedAt = :changedAt"
    )
    suspend fun confirmWorkerChange(id: Long, changedAt: Long): Int
}

@Dao
interface SiteMarkerDao {
    @Query("SELECT * FROM site_markers WHERE jobId = :jobId")
    suspend fun getForJob(jobId: Long): List<SiteMarker>
    @Query("SELECT * FROM site_markers WHERE jobId = :jobId")
    fun observeForJob(jobId: Long): Flow<List<SiteMarker>>

    /** Every marker on the phone, for the push's own-mark selection. */
    @Query("SELECT * FROM site_markers")
    suspend fun getAll(): List<SiteMarker>

    /**
     * One marker by its cloud identity, to re-read it after an upsert and see
     * whether it still holds what went up. By sync id and not by Room id
     * because the push only ever knows the sync id.
     */
    @Query("SELECT * FROM site_markers WHERE syncId = :syncId LIMIT 1")
    suspend fun getBySyncId(syncId: String): SiteMarker?

    @Query("SELECT * FROM site_markers WHERE id = :id")
    suspend fun getById(id: Long): SiteMarker?

    @Insert
    suspend fun insert(marker: SiteMarker): Long

    @Update
    suspend fun update(marker: SiteMarker)

    @Delete
    suspend fun delete(marker: SiteMarker)
}

@Dao
interface ChangeOrderDao {
    @Query("SELECT * FROM change_orders WHERE id = :id")
    suspend fun getById(id: Long): ChangeOrder?

    @Query("SELECT * FROM change_orders WHERE jobId = :jobId")
    suspend fun getForJob(jobId: Long): List<ChangeOrder>

    @Query("SELECT * FROM change_orders")
    suspend fun getAll(): List<ChangeOrder>
    @Query("SELECT * FROM change_orders WHERE jobId = :jobId ORDER BY createdAt DESC")
    fun observeForJob(jobId: Long): Flow<List<ChangeOrder>>

    @Insert
    suspend fun insert(order: ChangeOrder): Long

    @Update
    suspend fun update(order: ChangeOrder)

    @Delete
    suspend fun delete(order: ChangeOrder)

    /**
     * See [JobDao.scrubMoney] -- same reasoning. ChangeOrder carries no edit
     * clock to protect. Also unmarks every order, exactly as
     * [EstimateLineItemDao.scrubMoney] does: a zero-priced copy must never be
     * the one waiting to go up.
     */
    @Query(
        "UPDATE change_orders SET additionalCost = 0.0, materialCost = 0.0, " +
            "pendingPush = 0, signatureClearedAt = NULL"
    )
    suspend fun scrubMoney(): Int

    /**
     * Every order on the job is now inside a price the customer accepted
     * (see [ChangeOrder.inAcceptedTotal]). Only ever sets the flag.
     *
     * Marked for push: the flag is the server's guard against billing the same
     * extra work twice, and an acceptance that never reaches the cloud is an
     * acceptance the quote page and the payment link do not know about.
     */
    @Query("UPDATE change_orders SET inAcceptedTotal = 1, pendingPush = 1 WHERE jobId = :jobId AND inAcceptedTotal = 0")
    suspend fun markAllInAcceptedTotal(jobId: Long): Int

    /** The orders waiting to go up ([ChangeOrder.pendingPush]). */
    @Query("SELECT * FROM change_orders WHERE pendingPush = 1")
    suspend fun pendingPush(): List<ChangeOrder>

    /**
     * One order, by sync id, so [Repository.markChangeOrdersPushed] can compare
     * what the row holds NOW against what actually went up.
     */
    @Query("SELECT * FROM change_orders WHERE syncId = :syncId")
    suspend fun getBySyncId(syncId: String): ChangeOrder?

    /**
     * The cloud has taken these.
     *
     * Naming sync ids is NOT enough on its own and this doc used to claim it
     * was: a sync id does not distinguish one version of a row from another, so
     * an amount typed while the upsert was in flight had its mark cleared
     * although the older amount was what went up -- and the next pull then wrote
     * the cloud's older copy over it, with nothing to show the edit had ever
     * existed. [Repository.markChangeOrdersPushed] does the comparison and is
     * what the push calls; this query is its last step.
     */
    @Query("UPDATE change_orders SET pendingPush = 0 WHERE syncId IN (:syncIds) AND pendingPush = 1")
    suspend fun clearPendingPush(syncIds: List<String>): Int

    /**
     * The server has taken the cleared signature ([ChangeOrder.signatureClearedAt]).
     * Separate from [clearPendingPush] because the clear goes up in its own
     * request: if that one fails while the ordinary batch succeeds, the order
     * must stay claiming the clear so the next pass sends it again.
     *
     * Only where the signature is still cleared here. A customer who re-signed
     * between the push and this call has a NEW signature waiting to go up, and
     * forgetting the clear would leave the server holding the old one.
     */
    @Query(
        "UPDATE change_orders SET signatureClearedAt = NULL " +
            "WHERE syncId IN (:syncIds) AND signedAt IS NULL AND signatureStoragePath IS NULL"
    )
    suspend fun clearSignatureClearedMark(syncIds: List<String>): Int

    /**
     * The other half of the same mark: an order that has been SIGNED AGAIN since
     * the terms edit is no longer claiming anything about a cleared signature,
     * and its claim has to go even though [clearSignatureClearedMark] will never
     * match it. Left set, the push kept nulling the new signature on the server
     * and the pull could never touch the order again.
     */
    @Query(
        "UPDATE change_orders SET signatureClearedAt = NULL " +
            "WHERE syncId IN (:syncIds) AND (signedAt IS NOT NULL OR signatureStoragePath IS NOT NULL)"
    )
    suspend fun forgetSignatureClearedMark(syncIds: List<String>): Int

    /**
     * Nothing on this phone is owed an upload any more. See
     * [EstimateLineItemDao.clearAllPendingPush] -- same reasoning, for a phone
     * whose orders came through the money-free door.
     */
    @Query("UPDATE change_orders SET pendingPush = 0 WHERE pendingPush = 1")
    suspend fun clearAllPendingPush(): Int
}

@Dao
interface JobStepDao {
    @Query("SELECT * FROM job_steps WHERE jobId = :jobId")
    suspend fun getForJob(jobId: Long): List<JobStep>
    @Query("SELECT * FROM job_steps WHERE jobId = :jobId ORDER BY kind, sortOrder")
    fun observeForJob(jobId: Long): Flow<List<JobStep>>

    @Query("SELECT COUNT(*) FROM job_steps WHERE jobId = :jobId")
    suspend fun countForJob(jobId: Long): Int

    @Query("SELECT * FROM job_steps WHERE syncId = :syncId LIMIT 1")
    suspend fun getBySyncId(syncId: String): JobStep?

    /** The cloud took this tick. Only while the row still holds it: a newer one is still owed. */
    @Query("UPDATE job_steps SET tickOwed = 0 WHERE syncId = :syncId AND checked = :checked AND completedAt IS :completedAt")
    suspend fun tickTaken(syncId: String, checked: Boolean, completedAt: Long?): Int

    @Insert
    suspend fun insertAll(steps: List<JobStep>)

    @Insert
    suspend fun insert(step: JobStep): Long

    @Update
    suspend fun update(step: JobStep)
}

@Dao
interface EmployeeDao {
    @Query("SELECT * FROM employees ORDER BY name")
    fun observeAll(): Flow<List<Employee>>

    @Query("SELECT * FROM employees ORDER BY name")
    suspend fun getAll(): List<Employee>

    @Query("SELECT * FROM employees WHERE id = :id")
    suspend fun getById(id: Long): Employee?

    @Query("SELECT * FROM employees WHERE syncId = :syncId LIMIT 1")
    suspend fun getBySyncId(syncId: String): Employee?

    @Insert
    suspend fun insert(employee: Employee): Long

    @Update
    suspend fun update(employee: Employee)

    @Delete
    suspend fun delete(employee: Employee)

    /**
     * See [JobDao.scrubMoney] -- same reasoning. Employee carries no edit
     * clock to protect.
     *
     * [keepProfileId] is excepted so a future "your own rate" screen
     * (is_my_shift() is already prepared server-side for exactly this) is
     * not scrubbed along with everyone else's pay. Callers with no employee
     * row to protect pass a value that matches no real profileId, so every
     * row -- including ones with a blank profileId -- is scrubbed.
     *
     * cloudBase goes too: it holds the same rates, and beside it the zeros
     * would read as an edit made here and be sent.
     */
    @Query("UPDATE employees SET hourlyRate = 0.0, perFootRate = 0.0, cloudBase = NULL WHERE profileId != :keepProfileId")
    suspend fun scrubMoneyExcept(keepProfileId: String): Int
}

@Dao
interface ExpenseDao {
    @Query("SELECT * FROM expenses WHERE jobId = :jobId ORDER BY date DESC")
    fun observeForJob(jobId: Long): Flow<List<Expense>>

    @Query("SELECT * FROM expenses WHERE jobId = :jobId ORDER BY date DESC")
    suspend fun getForJob(jobId: Long): List<Expense>

    @Query("SELECT * FROM expenses ORDER BY date DESC")
    suspend fun getAll(): List<Expense>

    @Insert
    suspend fun insert(expense: Expense): Long

    @Update
    suspend fun update(expense: Expense)

    @Delete
    suspend fun delete(expense: Expense)

    /** See [JobDao.scrubMoney] -- same reasoning. Expense carries no edit clock to protect. */
    @Query("UPDATE expenses SET amount = 0.0")
    suspend fun scrubMoney(): Int
}

@Dao
interface PunchListDao {
    @Query("SELECT * FROM punch_list_items WHERE jobId = :jobId")
    suspend fun getForJob(jobId: Long): List<PunchListItem>
    @Query("SELECT * FROM punch_list_items WHERE jobId = :jobId ORDER BY resolved ASC, createdAt DESC")
    fun observeForJob(jobId: Long): Flow<List<PunchListItem>>

    @Query("SELECT * FROM punch_list_items WHERE syncId = :syncId LIMIT 1")
    suspend fun getBySyncId(syncId: String): PunchListItem?

    /** See [JobStepDao.tickTaken]. */
    @Query("UPDATE punch_list_items SET tickOwed = 0 WHERE syncId = :syncId AND resolved = :resolved")
    suspend fun tickTaken(syncId: String, resolved: Boolean): Int

    @Insert
    suspend fun insert(item: PunchListItem): Long

    @Update
    suspend fun update(item: PunchListItem)

    @Delete
    suspend fun delete(item: PunchListItem)
}

@Dao
interface FieldChangeDao {
    @Query("SELECT * FROM field_changes WHERE jobId = :jobId ORDER BY at DESC")
    fun observeForJob(jobId: Long): Flow<List<FieldChange>>

    /** Everything a manager hasn't looked at yet, newest first, across all jobs. */
    @Query("SELECT * FROM field_changes WHERE acknowledgedAt IS NULL ORDER BY at DESC")
    fun observeUnacknowledged(): Flow<List<FieldChange>>

    @Query("SELECT * FROM field_changes WHERE jobId = :jobId")
    suspend fun getForJob(jobId: Long): List<FieldChange>

    @Query("SELECT * FROM field_changes WHERE id = :id")
    suspend fun getById(id: Long): FieldChange?

    @Insert
    suspend fun insert(change: FieldChange): Long

    @Update
    suspend fun update(change: FieldChange)

    @Query("UPDATE field_changes SET acknowledgedAt = :at WHERE jobId = :jobId AND acknowledgedAt IS NULL")
    suspend fun acknowledgeAllForJob(jobId: Long, at: Long)
}

/**
 * Removes local rows that another device deleted.
 *
 * One raw-query DAO rather than thirteen near-identical `DELETE ... WHERE
 * syncId IN (...)` methods, because the difference between them is only the
 * table name and thirteen copies is thirteen chances to miss one when a table
 * is added.
 *
 * The table name is interpolated, which would be an injection risk if it came
 * from anywhere but a fixed list in [SyncTables]. It never does -- the values
 * are compile-time constants, and the sync ids are bound as parameters.
 */
@Dao
interface SyncMaintenanceDao {
    @RawQuery
    suspend fun execute(query: androidx.sqlite.db.SupportSQLiteQuery): Int
}

/** Every table that syncs, so the reaper and the pusher cannot drift apart. */
object SyncTables {
    /** Local Room table name to the cloud table it maps to; they match today. */
    val ALL: List<String> = listOf(
        "fence_runs", "estimate_line_items", "change_orders", "job_steps",
        "site_markers", "time_entries", "expenses", "punch_list_items",
        "employees", "manufacturers", "material_items", "pricing_tiers",
        "field_changes",
        // Pull-only (see EntitySync.pullBuildTemplates), but the reaper still
        // needs it here so a template a company retires actually disappears
        // from this phone rather than sitting in Room forever. A shipped
        // row's rare superseding (company_id null) is not caught by this
        // sweep, which only asks for one company's own tombstones -- an
        // acceptable gap for a change FenceFlowApp makes, not a customer.
        "build_templates"
    )
}

/**
 * Pull-only: nothing on the phone ever writes a new template or edits one,
 * so there is no insert/update/delete here beyond the bulk upsert the pull
 * uses to land the cloud's rows. Retiring a template is a cloud tombstone,
 * cleared out by [SyncMaintenanceDao] via [SyncTables.ALL], not by anything
 * in this interface.
 */
@Dao
interface BuildTemplateDao {
    /**
     * Shipped rows before a company's own, matching the ordering
     * `my_build_templates()` uses server-side, so the Add Fence Run picker
     * shows "your templates" ahead of "FenceFlowApp templates" without having
     * to re-sort in Kotlin.
     */
    @Query("SELECT * FROM build_templates WHERE deletedAt IS NULL ORDER BY (companyId IS NULL), fenceType, sortOrder, name")
    fun observeAllLive(): Flow<List<BuildTemplate>>

    @Query("SELECT * FROM build_templates WHERE deletedAt IS NULL")
    suspend fun getAllLive(): List<BuildTemplate>

    @Query("SELECT * FROM build_templates WHERE syncId = :syncId LIMIT 1")
    suspend fun getBySyncId(syncId: String): BuildTemplate?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(templates: List<BuildTemplate>)
}

@Dao
interface PaymentRecordDao {
    @Query("SELECT * FROM payment_records WHERE jobId = :jobId ORDER BY receivedAt DESC")
    fun observeForJob(jobId: Long): Flow<List<PaymentRecord>>

    @Query("SELECT * FROM payment_records ORDER BY receivedAt DESC")
    fun observeAll(): Flow<List<PaymentRecord>>

    @Query("SELECT * FROM payment_records")
    suspend fun getAll(): List<PaymentRecord>

    /** The money that actually moved inside a period -- what a report should count. */
    @Query("SELECT * FROM payment_records WHERE receivedAt BETWEEN :fromMillis AND :toMillis ORDER BY receivedAt DESC")
    suspend fun getBetween(fromMillis: Long, toMillis: Long): List<PaymentRecord>

    @Query("SELECT COALESCE(SUM(amount), 0) FROM payment_records WHERE jobId = :jobId")
    suspend fun netForJob(jobId: Long): Double

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(record: PaymentRecord): Long

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insertAll(records: List<PaymentRecord>)

    @Query("SELECT * FROM payment_records WHERE syncId = :syncId LIMIT 1")
    suspend fun bySyncId(syncId: String): PaymentRecord?

    @Query("DELETE FROM payment_records WHERE syncId IN (:syncIds)")
    suspend fun deleteBySyncIds(syncIds: List<String>): Int

    /** See [PricingTierDao.deleteAll] -- same reasoning: a local cache this phone must not hold while DENIED. */
    @Query("DELETE FROM payment_records")
    suspend fun deleteAll(): Int
}

@Dao
interface JobPayShareDao {
    @Query("SELECT * FROM job_pay_shares WHERE jobSyncId = :jobSyncId")
    fun observe(jobSyncId: String): Flow<JobPayShare?>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(share: JobPayShare)
}

/**
 * Enquiries a crew member captured on site (see [EnquiryCapture]).
 *
 * THERE IS NO DELETE HERE, and none may be added: no @Delete, no
 * `DELETE FROM`. A crew member can capture and correct, never destroy, and the
 * wipe on an account change is `clearAllTables`, not a query in this file.
 * EnquiryCaptureTest reads this interface's source and fails on one.
 *
 * Every state change is a single guarded UPDATE, so the rules (a send claims a
 * capture and nothing else may; an edit only lands on an unsent one nobody is
 * sending) hold under two coroutines racing, not just under good manners.
 */
@Dao
interface EnquiryCaptureDao {
    @Insert
    suspend fun insert(capture: EnquiryCapture): Long

    @Insert
    suspend fun insertPhoto(photo: EnquiryCapturePhoto): Long

    @Query("SELECT * FROM enquiry_captures ORDER BY capturedAt DESC, id DESC")
    fun observeAll(): Flow<List<EnquiryCapture>>

    @Query("SELECT * FROM enquiry_capture_photos ORDER BY id")
    fun observeAllPhotos(): Flow<List<EnquiryCapturePhoto>>

    /** This company's captures the server has not taken and has not refused: what the badge counts. */
    @Query("SELECT COUNT(*) FROM enquiry_captures WHERE companyId = :companyId AND sentAt IS NULL AND rejectedAt IS NULL")
    fun observeWaitingCount(companyId: String): Flow<Int>

    @Query("SELECT * FROM enquiry_captures WHERE id = :id")
    suspend fun get(id: Long): EnquiryCapture?

    /** Oldest first: the neighbour who asked first is called first. */
    @Query("SELECT * FROM enquiry_captures WHERE sentAt IS NULL AND rejectedAt IS NULL ORDER BY capturedAt, id")
    suspend fun getUnsent(): List<EnquiryCapture>

    /** Sent captures that still owe the office a photo. */
    @Query(
        "SELECT * FROM enquiry_captures WHERE sentAt IS NOT NULL AND id IN " +
            "(SELECT captureId FROM enquiry_capture_photos WHERE storagePath IS NULL) " +
            "ORDER BY capturedAt, id"
    )
    suspend fun getSentOwingPhotos(): List<EnquiryCapture>

    @Query("SELECT * FROM enquiry_capture_photos WHERE captureId = :captureId ORDER BY id")
    suspend fun photosFor(captureId: Long): List<EnquiryCapturePhoto>

    /** Everything on the phone, for the sign-out guard's count. */
    @Query("SELECT COUNT(*) FROM enquiry_captures WHERE sentAt IS NULL")
    suspend fun countUnsent(): Int

    @Query("SELECT COUNT(*) FROM enquiry_capture_photos WHERE storagePath IS NULL")
    suspend fun countPhotosNotUploaded(): Int

    /**
     * Takes the capture to send it. 1 means it is yours; 0 means it is already
     * sent, refused, or somebody else's claim is still fresh.
     */
    @Query(
        "UPDATE enquiry_captures SET sendingSince = :now WHERE id = :id AND sentAt IS NULL " +
            "AND rejectedAt IS NULL AND (sendingSince IS NULL OR sendingSince < :staleBefore)"
    )
    suspend fun claim(id: Long, now: Long, staleBefore: Long): Int

    /** Gives a claim back after a send that did not land. */
    @Query("UPDATE enquiry_captures SET sendingSince = NULL WHERE id = :id")
    suspend fun release(id: Long): Int

    /** The server has it. Stamped once: a second call changes nothing. */
    @Query("UPDATE enquiry_captures SET sentAt = :at, sendingSince = NULL WHERE id = :id AND sentAt IS NULL")
    suspend fun markSent(id: Long, at: Long): Int

    /** The server refused it for good. It stays on the phone, whole. */
    @Query(
        "UPDATE enquiry_captures SET rejectedAt = :at, rejectedWhy = :why, sendingSince = NULL " +
            "WHERE id = :id AND sentAt IS NULL"
    )
    suspend fun markRejected(id: Long, at: Long, why: String): Int

    /** "Send again" after a refusal: back in the queue. */
    @Query("UPDATE enquiry_captures SET rejectedAt = NULL, rejectedWhy = '' WHERE id = :id AND sentAt IS NULL")
    suspend fun clearRejection(id: Long): Int

    /**
     * A correction. Lands only on a capture the office does not have yet and
     * nobody is sending right now; 0 says which of the two it was not (the
     * caller reads the row to tell). A corrected capture is also back in the
     * queue if it had been refused.
     */
    @Query(
        "UPDATE enquiry_captures SET customerName = :name, phone = :phone, email = :email, " +
            "address = :address, fenceType = :fenceType, approxFeet = :approxFeet, notes = :notes, " +
            "rejectedAt = NULL, rejectedWhy = '' " +
            "WHERE id = :id AND sentAt IS NULL AND (sendingSince IS NULL OR sendingSince < :staleBefore)"
    )
    suspend fun editUnsent(
        id: Long, name: String, phone: String, email: String, address: String,
        fenceType: String, approxFeet: Int?, notes: String, staleBefore: Long
    ): Int

    @Query("UPDATE enquiry_capture_photos SET storagePath = :path WHERE id = :id AND storagePath IS NULL")
    suspend fun setPhotoStoragePath(id: Long, path: String): Int
}
