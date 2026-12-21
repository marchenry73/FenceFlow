package com.fenceestimator.app.data

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.TypeConverters
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Database(
    entities = [
        Job::class, FenceRun::class, MaterialItem::class, EstimateLineItem::class,
        Manufacturer::class, PricingTier::class, JobPhoto::class, InventoryChecklistItem::class,
        Employee::class, Expense::class, PunchListItem::class, JobStep::class, ChangeOrder::class,
        SiteMarker::class, TimeEntry::class, PendingDeletion::class, FieldChange::class,
        PaymentRecord::class, BuildTemplate::class, JobPayShare::class, PendingResurrection::class,
        EnquiryCapture::class, EnquiryCapturePhoto::class, RunJoin::class
    ],
    version = 64,
    /* true since 24 Nov 2026. This flag is the reason no migration in this
     * file has ever been executed by a test: a migration test needs a database
     * built at the OLD version to migrate from, Room's MigrationTestHelper
     * reads those from the exported JSON, and with the flag off there were
     * none to read. The prerequisite was missing, so the test was never
     * writable -- which is a better explanation than "nobody got round to it"
     * and a worse position to be in, at version 59 with 55 migrations.
     *
     * It cannot recover v4..v58; those schemas were never emitted. From here
     * on each version is recorded under app/schemas (set by the ksp block in
     * app/build.gradle.kts) and every later step can be tested properly.
     * tests/a229 covers what is checkable without them. */
    exportSchema = true
)
@TypeConverters(Converters::class)
abstract class AppDatabase : RoomDatabase() {
    abstract fun jobDao(): JobDao
    abstract fun fenceRunDao(): FenceRunDao
    abstract fun materialItemDao(): MaterialItemDao
    abstract fun estimateLineItemDao(): EstimateLineItemDao
    abstract fun manufacturerDao(): ManufacturerDao
    abstract fun pricingTierDao(): PricingTierDao
    abstract fun jobPhotoDao(): JobPhotoDao
    abstract fun inventoryItemDao(): InventoryItemDao
    abstract fun employeeDao(): EmployeeDao
    abstract fun expenseDao(): ExpenseDao
    abstract fun punchListDao(): PunchListDao
    abstract fun jobStepDao(): JobStepDao
    abstract fun changeOrderDao(): ChangeOrderDao
    abstract fun siteMarkerDao(): SiteMarkerDao
    abstract fun timeEntryDao(): TimeEntryDao
    abstract fun pendingDeletionDao(): PendingDeletionDao
    abstract fun fieldChangeDao(): FieldChangeDao
    abstract fun syncMaintenanceDao(): SyncMaintenanceDao
    abstract fun paymentRecordDao(): PaymentRecordDao
    abstract fun buildTemplateDao(): BuildTemplateDao
    abstract fun jobPayShareDao(): JobPayShareDao
    abstract fun pendingResurrectionDao(): PendingResurrectionDao
    abstract fun enquiryCaptureDao(): EnquiryCaptureDao
    abstract fun runJoinDao(): RunJoinDao

    /** Flushes the write-ahead log into the main .db file so a raw file copy is complete and consistent. */
    suspend fun checkpoint() = withContext(Dispatchers.IO) {
        openHelper.writableDatabase.query("PRAGMA wal_checkpoint(FULL)").close()
    }

    companion object {
        const val DB_NAME = "fence_estimator.db"

        /**
         * Real migration rather than a destructive one -- by v5 there is live job
         * data on people's phones, and wiping it on every schema change is not
         * acceptable any more. Adds the site_markers table only.
         */
        private val MIGRATION_4_5 = object : Migration(4, 5) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `site_markers` (" +
                        "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
                        "`jobId` INTEGER NOT NULL, " +
                        "`kind` TEXT NOT NULL, " +
                        "`x` REAL NOT NULL, " +
                        "`y` REAL NOT NULL, " +
                        "`label` TEXT NOT NULL, " +
                        "FOREIGN KEY(`jobId`) REFERENCES `jobs`(`id`) ON UPDATE NO ACTION ON DELETE CASCADE )"
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_site_markers_jobId` ON `site_markers` (`jobId`)")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `paymentLinkUrl` TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `tipAmount` REAL NOT NULL DEFAULT 0")
            }
        }

        /**
         * Adds the cloud sync identity. Existing rows get a random UUID via
         * SQLite's randomblob(), so jobs already on the phone keep syncing
         * correctly instead of being treated as brand new.
         */
        private val MIGRATION_5_6 = object : Migration(5, 6) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `syncId` TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `lastSyncedAt` INTEGER")
                db.execSQL(
                    "UPDATE `jobs` SET `syncId` = " +
                        "lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || " +
                        "substr(lower(hex(randomblob(2))),2) || '-a' || substr(lower(hex(randomblob(2))),2) || " +
                        "'-' || lower(hex(randomblob(6))) " +
                        "WHERE `syncId` = ''"
                )
            }
        }

        @Volatile private var INSTANCE: AppDatabase? = null

        /** Closes and drops the cached instance so a restored file is picked up fresh on next access. */
        fun closeForRestore() {
            synchronized(this) {
                INSTANCE?.close()
                INSTANCE = null
            }
        }

        /** Adds crew time tracking and the hourly rate that turns it into real labor cost. */
        private val MIGRATION_6_7 = object : Migration(6, 7) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `time_entries` (" +
                        "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
                        "`jobId` INTEGER NOT NULL, " +
                        "`employeeId` INTEGER, " +
                        "`startedAt` INTEGER NOT NULL, " +
                        "`endedAt` INTEGER, " +
                        "`hourlyRate` REAL NOT NULL DEFAULT 0, " +
                        "`notes` TEXT NOT NULL DEFAULT '', " +
                        "FOREIGN KEY(`jobId`) REFERENCES `jobs`(`id`) ON UPDATE NO ACTION ON DELETE CASCADE )"
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_time_entries_jobId` ON `time_entries` (`jobId`)")
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_time_entries_employeeId` ON `time_entries` (`employeeId`)")
                db.execSQL("ALTER TABLE `employees` ADD COLUMN `hourlyRate` REAL NOT NULL DEFAULT 0")
            }
        }

        /**
         * Gives every syncable record a device-generated id so it can be matched
         * across phones. Existing rows are backfilled with UUIDs built from
         * randomblob(), since SQLite has no uuid function of its own.
         */
        private val MIGRATION_7_8 = object : Migration(7, 8) {
            override fun migrate(db: SupportSQLiteDatabase) {
                val tables = listOf(
                    "fence_runs", "estimate_line_items", "employees", "manufacturers",
                    "pricing_tiers", "material_items", "expenses", "punch_list_items",
                    "change_orders", "time_entries", "job_steps", "site_markers"
                )
                db.execSQL("ALTER TABLE `employees` ADD COLUMN `payType` TEXT NOT NULL DEFAULT 'HOURLY'")
                db.execSQL("ALTER TABLE `employees` ADD COLUMN `perFootRate` REAL NOT NULL DEFAULT 0")

                tables.forEach { table ->
                    db.execSQL("ALTER TABLE `$table` ADD COLUMN `syncId` TEXT NOT NULL DEFAULT ''")
                    db.execSQL(
                        "UPDATE `$table` SET `syncId` = " +
                            "lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || " +
                            "substr(lower(hex(randomblob(2))),2) || '-a' || substr(lower(hex(randomblob(2))),2) || " +
                            "'-' || lower(hex(randomblob(6))) " +
                            "WHERE `syncId` = ''"
                    )
                }
            }
        }

        /** Queue of records deleted locally that still need deleting in the cloud. */
        private val MIGRATION_8_9 = object : Migration(8, 9) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `pending_deletions` (" +
                        "`syncId` TEXT PRIMARY KEY NOT NULL, " +
                        "`tableName` TEXT NOT NULL, " +
                        "`queuedAt` INTEGER NOT NULL )"
                )
            }
        }

        /**
         * Lets a run be quoted from typed-in footage instead of a drawing, lets
         * the user permanently remove auto-added items, and adds the job-level
         * waste allowance.
         */
        private val MIGRATION_9_10 = object : Migration(9, 10) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `fence_runs` ADD COLUMN `manualLinearFeet` REAL")
                db.execSQL("ALTER TABLE `fence_runs` ADD COLUMN `manualCornerCount` INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE `fence_runs` ADD COLUMN `suppressedRolesCsv` TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `wastePercent` REAL NOT NULL DEFAULT 0")
            }
        }

        /** Remembers what a payment link bills, so a price change can flag it as stale. */
        private val MIGRATION_10_11 = object : Migration(10, 11) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `paymentLinkAmount` REAL NOT NULL DEFAULT 0")
            }
        }

        /** Splits out the material half of a change order so deposits can cover it. */
        private val MIGRATION_11_12 = object : Migration(11, 12) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `change_orders` ADD COLUMN `materialCost` REAL NOT NULL DEFAULT 0")
            }
        }

        /** Lets the estimated duration follow the footage until someone overrides it. */
        private val MIGRATION_12_13 = object : Migration(12, 13) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `durationManuallySet` INTEGER NOT NULL DEFAULT 0")
            }
        }

        /** Records why a job stalled and what the customer has to clear. */
        private val MIGRATION_13_14 = object : Migration(13, 14) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `blockedReason` TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `customerMustClear` TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `blockedAt` INTEGER")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `customerNotifiedAt` INTEGER")
            }
        }

        /** Records changes the crew makes on site so a manager can see them. */
        private val MIGRATION_14_15 = object : Migration(14, 15) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `field_changes` (" +
                        "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
                        "`syncId` TEXT NOT NULL, " +
                        "`jobId` INTEGER NOT NULL, " +
                        "`summary` TEXT NOT NULL, " +
                        "`detail` TEXT NOT NULL, " +
                        "`changedBy` TEXT NOT NULL, " +
                        "`changedByRole` TEXT NOT NULL, " +
                        "`at` INTEGER NOT NULL, " +
                        "`acknowledgedAt` INTEGER, " +
                        "FOREIGN KEY(`jobId`) REFERENCES `jobs`(`id`) ON UPDATE NO ACTION ON DELETE CASCADE )"
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_field_changes_jobId` ON `field_changes` (`jobId`)")
            }
        }

        /** Gate pricing by the foot, and a haul-away fee for the old fence. */
        private val MIGRATION_15_16 = object : Migration(15, 16) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `gateRatePerFt` REAL NOT NULL DEFAULT 20")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `trashHaulFee` REAL NOT NULL DEFAULT 0")
            }
        }

        /** Cloud storage paths for signatures, survey images and job photos. */
        private val MIGRATION_16_17 = object : Migration(16, 17) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `surveyStoragePath` TEXT")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `signatureStoragePath` TEXT")
                db.execSQL("ALTER TABLE `change_orders` ADD COLUMN `signatureStoragePath` TEXT")
                db.execSQL("ALTER TABLE `job_photos` ADD COLUMN `storagePath` TEXT")
                db.execSQL("ALTER TABLE `job_photos` ADD COLUMN `syncId` TEXT NOT NULL DEFAULT ''")
                db.execSQL(
                    "UPDATE `job_photos` SET `syncId` = " +
                        "lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || " +
                        "substr(lower(hex(randomblob(2))),2) || '-a' || substr(lower(hex(randomblob(2))),2) || " +
                        "'-' || lower(hex(randomblob(6))) " +
                        "WHERE `syncId` = ''"
                )
            }
        }

        /**
         * Refunds, processor-locked payment figures, and the terms a signature
         * was actually given for.
         *
         * All additive with defaults that match the old behaviour: existing
         * jobs have refunded nothing, have no processor payments recorded, and
         * carry signed terms of zero -- which the staleness check reads as
         * "signed before we tracked this" and leaves alone rather than
         * pestering about every historical job.
         */
        private val MIGRATION_17_18 = object : Migration(17, 18) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `refundedAmount` REAL NOT NULL DEFAULT 0.0")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `refundedAt` INTEGER")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `refundReason` TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `paymentsFromProcessor` INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `signedContractTotal` REAL NOT NULL DEFAULT 0.0")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `signedLinearFeet` REAL NOT NULL DEFAULT 0.0")
            }
        }

        /** The customer's sign-off on the finished work, kept apart from estimate acceptance. */
        private val MIGRATION_18_19 = object : Migration(18, 19) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `finalSignOffImagePath` TEXT")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `finalSignOffStoragePath` TEXT")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `finalSignOffAt` INTEGER")
            }
        }

        /**
         * Clock-outs wait for approval before they count.
         *
         * Existing entries are approved in place. Retroactively marking every
         * shift already worked as "pending" would bury a manager under months
         * of history and make the queue useless on the day it appears.
         */
        private val MIGRATION_19_20 = object : Migration(19, 20) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `time_entries` ADD COLUMN `approvedAt` INTEGER")
                db.execSQL("ALTER TABLE `time_entries` ADD COLUMN `approvedBy` TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE `time_entries` ADD COLUMN `rejectedAt` INTEGER")
                db.execSQL("ALTER TABLE `time_entries` ADD COLUMN `reviewNote` TEXT NOT NULL DEFAULT ''")
                db.execSQL(
                    "UPDATE `time_entries` SET `approvedAt` = `endedAt`, " +
                        "`approvedBy` = 'Recorded before approval existed' WHERE `endedAt` IS NOT NULL"
                )
            }
        }

        /** Records who deleted something, so the trash can say who to ask about it. */
        private val MIGRATION_20_21 = object : Migration(20, 21) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `pending_deletions` ADD COLUMN `deletedBy` TEXT NOT NULL DEFAULT ''")
            }
        }

        /**
         * The payments ledger, plus a row for every payment already recorded.
         *
         * The backfill matters as much as the table. Without it the ledger
         * starts empty while jobs still carry an amountPaid, so every report
         * built on the ledger would read zero against jobs that are visibly
         * paid -- which looks exactly like the app having lost the money.
         *
         * Backfilled rows are dated to the job's scheduled date where there is
         * one, falling back to when the job was created. Neither is certain to
         * be the day the money arrived, but both are stable and identical on
         * every device, which is the property that was missing before.
         */
        private val MIGRATION_21_22 = object : Migration(21, 22) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `payment_records` (" +
                        "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
                        "`syncId` TEXT NOT NULL, " +
                        "`jobId` INTEGER NOT NULL, " +
                        "`amount` REAL NOT NULL, " +
                        "`method` TEXT NOT NULL, " +
                        "`receivedAt` INTEGER NOT NULL, " +
                        "`reference` TEXT NOT NULL DEFAULT '', " +
                        "`note` TEXT NOT NULL DEFAULT '', " +
                        "`recordedBy` TEXT NOT NULL DEFAULT '', " +
                        "FOREIGN KEY(`jobId`) REFERENCES `jobs`(`id`) ON UPDATE NO ACTION ON DELETE CASCADE )"
                )
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_payment_records_jobId` ON `payment_records` (`jobId`)")
                db.execSQL("CREATE INDEX IF NOT EXISTS `index_payment_records_receivedAt` ON `payment_records` (`receivedAt`)")

                // One opening row per job that has taken money. The syncId is
                // derived from the job's own syncId rather than random, so two
                // devices running this migration produce the SAME id and the
                // cloud upsert merges them instead of double-counting every
                // historical payment.
                db.execSQL(
                    "INSERT INTO `payment_records` " +
                        "(`syncId`, `jobId`, `amount`, `method`, `receivedAt`, `reference`, `note`, `recordedBy`) " +
                        "SELECT 'opening-' || `syncId`, `id`, `amountPaid`, 'OTHER', " +
                        "COALESCE(`scheduledDate`, `createdAt`), '', " +
                        "'Recorded before the payments ledger existed', '' " +
                        "FROM `jobs` WHERE `amountPaid` > 0 " +
                        // Only for jobs with nothing in the ledger yet.
                        //
                        // A Stripe payment that arrived before this migration
                        // already has its own row, and amountPaid was built
                        // from it -- so writing the whole figure again as an
                        // opening balance counted that money twice, and the
                        // job then read as paid double what it had taken.
                        "AND NOT EXISTS (SELECT 1 FROM `payment_records` `pr` " +
                        "WHERE `pr`.`jobId` = `jobs`.`id`)"
                )
                // Refunds already recorded become their own negative row.
                db.execSQL(
                    "INSERT INTO `payment_records` " +
                        "(`syncId`, `jobId`, `amount`, `method`, `receivedAt`, `reference`, `note`, `recordedBy`) " +
                        "SELECT 'opening-refund-' || `syncId`, `id`, -`refundedAmount`, 'OTHER', " +
                        "COALESCE(`refundedAt`, `scheduledDate`, `createdAt`), '', " +
                        "`refundReason`, '' " +
                        "FROM `jobs` WHERE `refundedAmount` > 0 " +
                        // Same reasoning: a refund already in the ledger must
                        // not be written a second time as an opening row.
                        "AND NOT EXISTS (SELECT 1 FROM `payment_records` `pr` " +
                        "WHERE `pr`.`jobId` = `jobs`.`id` AND `pr`.`amount` < 0)"
                )
            }
        }

        /**
         * Supplier prices, kept apart from the catalog guess they replace.
         *
         * supplierUnitPrice is nullable on purpose: null means nobody has
         * quoted it yet, which is different from a quote of zero, and the
         * estimate needs to be able to say which it is.
         */
        private val MIGRATION_22_23 = object : Migration(22, 23) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `estimate_line_items` ADD COLUMN `supplierUnitPrice` REAL")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `materialPricesConfirmedAt` INTEGER")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `supplierQuoteReference` TEXT NOT NULL DEFAULT ''")
            }
        }

        /**
         * Crew change REQUESTS, told apart from changes they simply made.
         *
         * Existing rows default to isRequest = 0, which is right: everything
         * recorded before this was a report of something already done, not a
         * question waiting on an answer.
         */
        private val MIGRATION_23_24 = object : Migration(23, 24) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `field_changes` ADD COLUMN `isRequest` INTEGER NOT NULL DEFAULT 0")
                db.execSQL("ALTER TABLE `field_changes` ADD COLUMN `approvedAt` INTEGER")
                db.execSQL("ALTER TABLE `field_changes` ADD COLUMN `rejectedAt` INTEGER")
                db.execSQL("ALTER TABLE `field_changes` ADD COLUMN `decidedBy` TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE `field_changes` ADD COLUMN `decisionNote` TEXT NOT NULL DEFAULT ''")
            }
        }

        /**
         * Leaving the crew without leaving the books.
         *
         * Everyone existing stays active with no linked account, which is what
         * they already are today -- so nothing changes for anybody until
         * somebody is actually deactivated.
         */
        private val MIGRATION_24_25 = object : Migration(24, 25) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `employees` ADD COLUMN `isActive` INTEGER NOT NULL DEFAULT 1")
                db.execSQL("ALTER TABLE `employees` ADD COLUMN `deactivatedAt` INTEGER")
                db.execSQL("ALTER TABLE `employees` ADD COLUMN `profileId` TEXT NOT NULL DEFAULT ''")
            }
        }

        /** How much ground the no-photo grid covers. Everything existing keeps 400ft. */
        private val MIGRATION_25_26 = object : Migration(25, 26) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `gridExtentFt` REAL NOT NULL DEFAULT 400")
            }
        }

        /** Utility locate tickets and their clock. */
        private val MIGRATION_26_27 = object : Migration(26, 27) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `locateTicketNo` TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `locateCalledAt` INTEGER")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `locateDigAfter` INTEGER")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `locateExpiresAt` INTEGER")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `locateNotes` TEXT NOT NULL DEFAULT ''")
            }
        }

        /** Why it ran late, separated from why it is stuck. */
        private val MIGRATION_27_28 = object : Migration(27, 28) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `overrunReason` TEXT NOT NULL DEFAULT ''")
            }
        }

        /** A run can be the old fence coming out, priced by its own length. */
        private val MIGRATION_28_29 = object : Migration(28, 29) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `fence_runs` ADD COLUMN `isTeardown` INTEGER NOT NULL DEFAULT 0")
            }
        }

        /** Teardown footage typed on the job; 0 follows the new fence. */
        private val MIGRATION_29_30 = object : Migration(29, 30) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `teardownFeet` REAL NOT NULL DEFAULT 0")
            }
        }

        private val MIGRATION_30_31 = object : Migration(30, 31) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `quoteApprovedAt` INTEGER")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `quoteApprovedName` TEXT NOT NULL DEFAULT ''")
            }
        }

        /**
         * Gives pricing tiers their own last-edit-wins clock, the same idea
         * `jobs.updatedAt` already uses. Without one, catalog/tier sync could
         * only overwrite unconditionally in both directions -- whichever side
         * happened to sync last won, even if it was the stale copy.
         *
         * Backfilled to *now*, not 0. A phone mid-upgrade may be holding tier
         * edits it made offline and never got to push; stamping them 0 would
         * make every one of them read as older than whatever the cloud
         * happens to hold, so the very first sync after the upgrade would
         * silently discard them. Stamping *now* instead means this phone's
         * copy wins that first race, which is the same bias the app already
         * has everywhere else: local edits are assumed real until something
         * provably newer shows up.
         *
         * material_items needs no equivalent column -- it already has
         * `lastUpdated`, just never wired into sync until now.
         */
        private val MIGRATION_31_32 = object : Migration(31, 32) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `pricing_tiers` ADD COLUMN `updatedAt` INTEGER NOT NULL DEFAULT 0")
                db.execSQL("UPDATE `pricing_tiers` SET `updatedAt` = ${System.currentTimeMillis()}")
            }
        }

        /**
         * Office pricing parity: build templates, and the four columns that
         * say who priced a job last and how it got there.
         *
         * All additive with defaults matching current behaviour -- an
         * existing job has priced_by = '' (neither side has claimed it yet,
         * so JobSync's decision table falls through to "push as before"),
         * and an existing run has no template, which is exactly true.
         *
         * build_templates is pull-only, so the migration only has to create
         * somewhere for the pull to land -- there is no local data to
         * backfill, unlike pricing_tiers' updatedAt above.
         */
        private val MIGRATION_32_33 = object : Migration(32, 33) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `buildTemplateSyncId` TEXT")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `pricedBy` TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `pricedAt` INTEGER")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `pricingEngineVersion` TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `quoteSentAt` INTEGER")
                db.execSQL("ALTER TABLE `fence_runs` ADD COLUMN `buildTemplateSyncId` TEXT")
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `build_templates` (" +
                        "`syncId` TEXT PRIMARY KEY NOT NULL, " +
                        "`companyId` TEXT, " +
                        "`name` TEXT NOT NULL DEFAULT '', " +
                        "`description` TEXT NOT NULL DEFAULT '', " +
                        "`isDefault` INTEGER NOT NULL DEFAULT 0, " +
                        "`derivedFromSyncId` TEXT, " +
                        "`sortOrder` INTEGER NOT NULL DEFAULT 0, " +
                        "`fenceType` TEXT NOT NULL DEFAULT 'VINYL', " +
                        "`colorOrFinish` TEXT NOT NULL DEFAULT '', " +
                        "`panelWidthFt` REAL NOT NULL DEFAULT 6, " +
                        "`panelHeightFt` REAL NOT NULL DEFAULT 6, " +
                        "`postSpacingFt` REAL NOT NULL DEFAULT 6, " +
                        "`concreteBagsPerPost` REAL NOT NULL DEFAULT 1, " +
                        "`aluminumStyle` TEXT NOT NULL DEFAULT 'RACKABLE', " +
                        "`woodStyle` TEXT NOT NULL DEFAULT 'PRIVACY', " +
                        "`woodRailCount` INTEGER NOT NULL DEFAULT 3, " +
                        "`picketWidthIn` REAL NOT NULL DEFAULT 5.5, " +
                        "`picketGapIn` REAL NOT NULL DEFAULT 0, " +
                        "`fabricHeightFt` REAL NOT NULL DEFAULT 4, " +
                        "`includeTopRail` INTEGER NOT NULL DEFAULT 1, " +
                        "`includeTensionWire` INTEGER NOT NULL DEFAULT 0, " +
                        "`includeBarbedWireArms` INTEGER NOT NULL DEFAULT 0, " +
                        "`includePrivacySlats` INTEGER NOT NULL DEFAULT 0, " +
                        "`splitRailCount` INTEGER NOT NULL DEFAULT 2, " +
                        "`gateWidthFt` REAL NOT NULL DEFAULT 4, " +
                        "`gateMounting` TEXT NOT NULL DEFAULT 'LINE', " +
                        "`updatedAt` INTEGER NOT NULL DEFAULT 0, " +
                        "`deletedAt` INTEGER)"
                )
            }
        }

        /**
         * Satellite tracing needs somewhere to keep the property's coordinates
         * once they're known, so it doesn't ask the geocoder again on every
         * open (see quote-map's `action=geocode`, and Job.siteLat/siteLon).
         * Additive with a null default, so an existing job simply hasn't been
         * placed yet -- exactly true, and exactly what triggers the one-time
         * geocode the first time satellite mode opens on it.
         */
        private val MIGRATION_33_34 = object : Migration(33, 34) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `siteLat` REAL")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `siteLon` REAL")
            }
        }

        /**
         * fence_runs gets its own last-edit-wins clock, same shape as
         * pricing_tiers' updatedAt above -- without it, whichever phone
         * synced last silently overwrote another phone's edited run
         * (points, post spacing, panel height) with no timestamp to
         * arbitrate. Backfilled to now rather than 0 so an existing local
         * run isn't mistaken for older-than-everything on the first push.
         */
        private val MIGRATION_34_35 = object : Migration(34, 35) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `fence_runs` ADD COLUMN `updatedAt` INTEGER NOT NULL DEFAULT 0")
                db.execSQL("UPDATE `fence_runs` SET `updatedAt` = ${System.currentTimeMillis()}")
            }
        }

        /**
         * The crew screen's job-stage control needs somewhere on the phone to
         * hold what the server last confirmed -- see Job.productionStage. Null
         * default so every existing job reads as "not started" until the next
         * pull actually brings a stage down, rather than guessing MATERIALS
         * for jobs that are still quotes.
         */
        private val MIGRATION_35_36 = object : Migration(35, 36) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `productionStage` TEXT")
            }
        }

        /**
         * The office can correct a shift, and until now the phone could not
         * see that it had happened -- it showed the corrected hours as if
         * they were what the clock recorded. The dispute feature assumes the
         * person knows there is something to dispute.
         *
         * Nullable with no default: a shift nobody has corrected has no
         * original, and writing one would make every shift look corrected.
         */
        private val MIGRATION_36_37 = object : Migration(36, 37) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `time_entries` ADD COLUMN `originalStartedAt` INTEGER")
                db.execSQL("ALTER TABLE `time_entries` ADD COLUMN `originalEndedAt` INTEGER")
                db.execSQL("ALTER TABLE `time_entries` ADD COLUMN `correctedAt` INTEGER")
                db.execSQL("ALTER TABLE `time_entries` ADD COLUMN `correctionReason` TEXT NOT NULL DEFAULT ''")
            }
        }

        /**
         * Adds a key alongside each job step's text so a shipped step can be
         * shown translated -- see the KDoc on [JobStep.stepKey].
         *
         * Nullable, no default: every step already on a live job is a hand-typed
         * or previously-seeded row with no key, and it must keep showing its own
         * text exactly as before. A default of anything else would look like a
         * real key that happens to resolve to nothing, which is indistinguishable
         * from a translation bug. Not backfilled here on purpose -- matching an
         * existing description back to a shipped key is a judgment call, not a
         * mechanical one, and belongs in its own pass, not a schema migration.
         */
        private val MIGRATION_37_38 = object : Migration(37, 38) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `job_steps` ADD COLUMN `stepKey` TEXT")
            }
        }

        /**
         * Lets a crew member record their own unpaid break from the clock-in
         * screen, in the three columns the office side already reads (and
         * already subtracts from pay): `break_minutes`, `break_started_at`,
         * `break_ended_at` on Supabase's `time_entries`.
         *
         * Three plain ALTER TABLE ADD COLUMNs, each nullable with no default --
         * additive only, same shape as every migration in this chain since the
         * destructive fallback was removed. No default is the point, not an
         * oversight: a default of 0 (or of "now") would make every shift
         * already on a phone in the field, mid-shift or already synced, assert
         * a break that was never taken. Null keeps meaning exactly what it
         * means on the server -- nobody has recorded a break -- for every row
         * that exists before this migration runs.
         *
         * What could go wrong mid-upgrade: nothing destructive. Each ALTER TABLE
         * ADD COLUMN is independent and idempotent-safe within one migration
         * (SQLite adds the column, existing rows get NULL); a phone killed
         * between the three statements reopens with a partially-migrated table
         * and Room simply re-runs this migration from where the version number
         * says it left off, since none of the three statements depends on
         * another having already run. A shift with unsynced local edits is
         * untouched -- this only adds columns, never rewrites startedAt,
         * endedAt or any existing row's data.
         */
        private val MIGRATION_38_39 = object : Migration(38, 39) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `time_entries` ADD COLUMN `breakMinutes` INTEGER")
                db.execSQL("ALTER TABLE `time_entries` ADD COLUMN `breakStartedAt` INTEGER")
                db.execSQL("ALTER TABLE `time_entries` ADD COLUMN `breakEndedAt` INTEGER")
            }
        }

        /**
         * Pay by the foot: caches how many PER_FOOT workers split a job's
         * footage (per_foot_crew_count on the server). A new table only --
         * no existing row is read or rewritten. IF NOT EXISTS so a phone
         * killed mid-migration reopens cleanly.
         */
        private val MIGRATION_39_40 = object : Migration(39, 40) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `job_pay_shares` (" +
                        "`jobSyncId` TEXT NOT NULL, " +
                        "`perFootCrewCount` INTEGER NOT NULL, " +
                        "`fetchedAt` INTEGER NOT NULL, " +
                        "PRIMARY KEY(`jobSyncId`))"
                )
            }
        }

        /**
         * Pull-only re-approval columns (docs/REAPPROVAL_RULE.md). The server
         * clears quoteApprovedAt and stamps these three when a material
         * drawing change invalidates an existing approval. The phone reads
         * them; it never pushes them. Additive only -- no existing row is
         * rewritten.
         */
        private val MIGRATION_40_41 = object : Migration(40, 41) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `reapprovalRequiredAt` INTEGER")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `reapprovalReason` TEXT NOT NULL DEFAULT ''")
                db.execSQL("ALTER TABLE `jobs` ADD COLUMN `reapprovalCount` INTEGER NOT NULL DEFAULT 0")
            }
        }

        /**
         * Marks a shift the cloud will never accept as it stands -- no
         * employee, or some other permanent 4xx -- so [EntitySync.pushTimeEntries]
         * can stop retrying it every sync and the Time screen can offer a fix.
         * Additive only, default null, so every existing row reads as
         * "nothing wrong" until the next push actually finds something.
         */
        private val MIGRATION_41_42 = object : Migration(41, 42) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `time_entries` ADD COLUMN `syncBlockedReason` TEXT")
                db.execSQL("ALTER TABLE `time_entries` ADD COLUMN `syncBlockedAt` INTEGER")
                db.execSQL("ALTER TABLE `time_entries` ADD COLUMN `syncBlockedDetail` TEXT")
            }
        }

        /**
         * TimeEntry.workerChangedAt: a worker change made on this phone that
         * the cloud has not confirmed yet. The time_entries push used to
         * rewrite EVERY shift on every sync as an upsert without started_at,
         * which Postgres refused (23502) on every row since 1.470; it now
         * writes a shift again only when this column says there is something
         * to send. Additive only, default null: no existing row claims a
         * pending change it does not have.
         */
        private val MIGRATION_42_43 = object : Migration(42, 43) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("ALTER TABLE `time_entries` ADD COLUMN `workerChangedAt` INTEGER")
            }
        }

        /** See [SchemaV44] for what each statement is for. */
        private val MIGRATION_43_44 = object : Migration(43, 44) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV44.MIGRATION_43_44_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        /** See [SchemaV45] for what each statement is for. */
        private val MIGRATION_44_45 = object : Migration(44, 45) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV45.MIGRATION_44_45_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        /** See [SchemaV46] for what each statement is for. */
        private val MIGRATION_45_46 = object : Migration(45, 46) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV46.MIGRATION_45_46_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        /** See [SchemaV47] for what each statement is for. */
        private val MIGRATION_46_47 = object : Migration(46, 47) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV47.MIGRATION_46_47_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        /** See [SchemaV48] for what each statement is for. */
        private val MIGRATION_47_48 = object : Migration(47, 48) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV48.MIGRATION_47_48_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        /** See [SchemaV49] for what each statement is for. */
        private val MIGRATION_48_49 = object : Migration(48, 49) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV49.MIGRATION_48_49_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        /** See [SchemaV50] for what each statement is for. */
        private val MIGRATION_49_50 = object : Migration(49, 50) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV50.MIGRATION_49_50_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        private val MIGRATION_50_51 = object : Migration(50, 51) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV51.MIGRATION_50_51_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        private val MIGRATION_51_52 = object : Migration(51, 52) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV52.MIGRATION_51_52_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        private val MIGRATION_52_53 = object : Migration(52, 53) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV53.MIGRATION_52_53_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        private val MIGRATION_53_54 = object : Migration(53, 54) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV54.MIGRATION_53_54_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        private val MIGRATION_54_55 = object : Migration(54, 55) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV55.MIGRATION_54_55_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        private val MIGRATION_55_56 = object : Migration(55, 56) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV56.MIGRATION_55_56_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        private val MIGRATION_56_57 = object : Migration(56, 57) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV57.MIGRATION_56_57_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        private val MIGRATION_57_58 = object : Migration(57, 58) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV58.MIGRATION_57_58_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        private val MIGRATION_58_59 = object : Migration(58, 59) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV59.MIGRATION_58_59_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        private val MIGRATION_59_60 = object : Migration(59, 60) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV60.MIGRATION_59_60_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        private val MIGRATION_60_61 = object : Migration(60, 61) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV61.MIGRATION_60_61_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        private val MIGRATION_61_62 = object : Migration(61, 62) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV62.MIGRATION_61_62_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        private val MIGRATION_62_63 = object : Migration(62, 63) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV63.MIGRATION_62_63_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        private val MIGRATION_63_64 = object : Migration(63, 64) {
            override fun migrate(db: SupportSQLiteDatabase) {
                SchemaV64.MIGRATION_63_64_STATEMENTS.forEach { db.execSQL(it) }
            }
        }

        fun getInstance(context: Context, scope: CoroutineScope): AppDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    AppDatabase::class.java,
                    DB_NAME
                ).addMigrations(MIGRATION_4_5, MIGRATION_5_6, MIGRATION_6_7, MIGRATION_7_8, MIGRATION_8_9, MIGRATION_9_10, MIGRATION_10_11, MIGRATION_11_12, MIGRATION_12_13, MIGRATION_13_14, MIGRATION_14_15, MIGRATION_15_16, MIGRATION_16_17, MIGRATION_17_18, MIGRATION_18_19, MIGRATION_19_20, MIGRATION_20_21, MIGRATION_21_22, MIGRATION_22_23, MIGRATION_23_24, MIGRATION_24_25, MIGRATION_25_26, MIGRATION_26_27, MIGRATION_27_28, MIGRATION_28_29, MIGRATION_29_30, MIGRATION_30_31, MIGRATION_31_32, MIGRATION_32_33, MIGRATION_33_34, MIGRATION_34_35, MIGRATION_35_36, MIGRATION_36_37, MIGRATION_37_38, MIGRATION_38_39, MIGRATION_39_40, MIGRATION_40_41, MIGRATION_41_42, MIGRATION_42_43, MIGRATION_43_44, MIGRATION_44_45, MIGRATION_45_46, MIGRATION_46_47, MIGRATION_47_48, MIGRATION_48_49, MIGRATION_49_50, MIGRATION_50_51, MIGRATION_51_52, MIGRATION_52_53, MIGRATION_53_54, MIGRATION_54_55, MIGRATION_55_56, MIGRATION_56_57, MIGRATION_57_58, MIGRATION_58_59, MIGRATION_59_60, MIGRATION_60_61, MIGRATION_61_62, MIGRATION_62_63, MIGRATION_63_64)
                // Destructive ONLY from the pre-release versions that predate the
                // migration chain (it starts at 4). Blanket
                // fallbackToDestructiveMigration() was a standing offer to wipe a
                // customer's entire business -- jobs, estimates, signed change
                // orders, photos -- silently, on an ordinary update, if anyone
                // ever forgot a migration. It never bit here only because this
                // phone gets uninstalled and reinstalled; a paying customer
                // updating from the Play Store would have found it first.
                //
                // Now a missing migration throws instead, which is loud in
                // testing and impossible to ship past.
                .fallbackToDestructiveMigrationFrom(1, 2, 3)
                // Seeding deliberately lives ONLY in Repository.ensureSeedDataPresent().
                // There used to also be an onCreate callback doing the same inserts;
                // on a fresh install both ran concurrently and neither saw the other's
                // rows yet, so every catalog item and pricing tier was created twice.
                .build().also { INSTANCE = it }
            }
        }
    }
}

/**
 * The 43 -> 44 upgrade, as data, so a JVM test (SchemaV44Test) can hold it to
 * the entities without a device. Kept outside [AppDatabase] so reading it
 * loads nothing of Room. Every statement is additive -- no row is deleted, and
 * the one UPDATE only marks rows, it changes no value anybody sees. Room runs
 * a migration inside the upgrade transaction, so a phone killed half way
 * through comes back at 43 and runs the whole list again.
 */
internal object SchemaV44 {
    val MIGRATION_43_44_STATEMENTS: List<String> = listOf(
        // Job.acceptedTotal: the price the customer accepted, pulled from
        // jobs.accepted_total or frozen by a drawn signature. NULL for every
        // existing row on purpose -- null means "nothing anchors this price",
        // which is exactly how every job behaved before, so no accepted job
        // starts billing a different figure because the app updated. A
        // backfill from signed_contract_total is the owner's decision (a
        // server-side update the phones then pull), not a migration's.
        "ALTER TABLE `jobs` ADD COLUMN `acceptedTotal` REAL",
        // Job.crewBase: what the row serialized to when this phone last took
        // the cloud's copy. Null for every existing job, which the crew push
        // reads as "cannot tell what changed here" and so sends what it always
        // sent -- the first push after the upgrade loses nothing.
        "ALTER TABLE `jobs` ADD COLUMN `crewBase` TEXT",
        // Job.accessEndedAt: when this phone stopped receiving the job
        // because its person was taken off it. Null for every existing job --
        // each one is on this phone because the cloud handed it over, so
        // every one starts visible, and the first crew-scoped sync hides only
        // the ones that no longer arrive. Hidden, never deleted: see the field.
        "ALTER TABLE `jobs` ADD COLUMN `accessEndedAt` INTEGER",
        // EstimateLineItem.pendingPush: a line changed here that the cloud has
        // not taken yet. Only these go up now (they all went up on every pass,
        // which is how two phones overwrote each other's quantities for ever).
        "ALTER TABLE `estimate_line_items` ADD COLUMN `pendingPush` INTEGER NOT NULL DEFAULT 0",
        // ...and every line already on the phone counts as waiting, once. An
        // edit typed offline before this update has no other record that it
        // never went up; pushing a line the cloud already has is harmless, and
        // is exactly what every pass did until now.
        "UPDATE `estimate_line_items` SET `pendingPush` = 1",
        // PendingResurrection: takeoff lines regenerated under a sync id the
        // cloud may hold tombstoned, which the next sync must revive rather
        // than reap. Was a list in memory; lost with the process.
        "CREATE TABLE IF NOT EXISTS `pending_resurrections` (" +
            "`syncId` TEXT PRIMARY KEY NOT NULL, " +
            "`queuedAt` INTEGER NOT NULL )",
        // ChangeOrder.inAcceptedTotal: the order was part of a price the
        // customer accepted, so it is never added on top of that price again.
        // False for every existing order: nothing on this phone recorded which
        // orders an acceptance covered, and the server marks the ones it can.
        "ALTER TABLE `change_orders` ADD COLUMN `inAcceptedTotal` INTEGER NOT NULL DEFAULT 0"
    )
}

/**
 * The one unshipped migration, 44 -> 45. Version 44 shipped in app 1.514 and is
 * frozen: a column added to an entity from here on belongs in THIS list, not in
 * [SchemaV44]. Room refuses to open a database whose tables do not match its
 * entities, so a field added without its statement here is a crash on the first
 * launch after the update -- [SchemaV45Test] holds the two to each other
 * without needing a device.
 */
internal object SchemaV45 {
    val MIGRATION_44_45_STATEMENTS: List<String> = listOf(
        // ChangeOrder.pendingPush: this phone changed the order and the cloud
        // has not taken it yet. Only these go up now (every order went up on
        // every pass, which is how two phones would have overwritten each
        // other's prices for ever, and why a cleared signature came back).
        "ALTER TABLE `change_orders` ADD COLUMN `pendingPush` INTEGER NOT NULL DEFAULT 0",
        // ...and every order already on the phone counts as waiting, once --
        // the same reasoning as estimate_line_items in SchemaV44. An edit made
        // offline before this update has no other record that it never went
        // up, and re-pushing an order the cloud already has is exactly what
        // every pass did until now, so it costs nothing.
        "UPDATE `change_orders` SET `pendingPush` = 1",
        // ChangeOrder.signatureClearedAt: when this phone cleared the
        // customer's signature because the terms were edited. Nullable, and
        // NULL for every existing order -- no phone has ever recorded this, and
        // null is "claiming nothing", which is how every order behaved before.
        // Room expects a nullable Long as a nullable INTEGER with no default.
        "ALTER TABLE `change_orders` ADD COLUMN `signatureClearedAt` INTEGER"
    )
}

/**
 * The one unshipped migration, 45 -> 46. Version 45 shipped in app 1.519 and is
 * frozen: a column added to an entity from here on belongs in THIS list, not in
 * [SchemaV45]. Room refuses to open a database whose tables do not match its
 * entities, so a field added without its statement here is a crash on the first
 * launch after the update -- [SchemaV46Test] holds the two to each other
 * without needing a device.
 */
internal object SchemaV46 {
    val MIGRATION_45_46_STATEMENTS: List<String> = listOf(
        // Job.minimumLaborCharge: floor under the labour figure alone, applied
        // before markup/tax/discount. 0 for every existing job -- with 0 the
        // arithmetic is byte-for-byte what it was before this column existed,
        // so no company on this database is repriced by the update.
        "ALTER TABLE `jobs` ADD COLUMN `minimumLaborCharge` REAL NOT NULL DEFAULT 0",
        // TimeEntry.correctionSeenAt / correctionDisputedAt / disputeNote: the
        // crew member's answer to a correction of their own hours, written on
        // the server by acknowledge_my_shift and dispute_my_shift. Null and ''
        // for every existing row, which reads as "they have not answered" --
        // exactly what every shift on every phone meant before these columns
        // existed, so no shift starts out looking disputed because the app
        // updated. disputeNote is a non-null Kotlin String, which Room expects
        // as TEXT NOT NULL with a default; the two timestamps are nullable
        // Longs, which Room expects as INTEGER with no default.
        "ALTER TABLE `time_entries` ADD COLUMN `correctionSeenAt` INTEGER",
        "ALTER TABLE `time_entries` ADD COLUMN `correctionDisputedAt` INTEGER",
        "ALTER TABLE `time_entries` ADD COLUMN `disputeNote` TEXT NOT NULL DEFAULT ''"
    )
}

/**
 * The 46 -> 47 upgrade: the two tables behind crew enquiry capture
 * ([EnquiryCapture], [EnquiryCapturePhoto]). Purely additive -- two new tables
 * and their indexes, no existing row read or changed -- so a phone on 46 loses
 * nothing and a phone coming from older runs it after the earlier steps.
 *
 * A new version rather than more statements in [SchemaV46]: that list was the
 * unshipped one when this was written, but a release APK had already been built
 * at schema 46 (2026-09-29), and a phone that ran that 46 and then met a
 * changed 46 would refuse to open its own database.
 *
 * Written to match what Room itself generates for these entities (the same
 * shape as job_photos, whose foreign key and CASCADE this copies). Room
 * refuses to open a database whose tables differ from its entities, so
 * tests/a28-capture.test.mjs builds these statements in SQLite and holds them
 * to the entities field by field.
 */
internal object SchemaV47 {
    val MIGRATION_46_47_STATEMENTS: List<String> = listOf(
        "CREATE TABLE IF NOT EXISTS `enquiry_captures` (" +
            "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
            "`syncId` TEXT NOT NULL, " +
            "`companyId` TEXT NOT NULL, " +
            "`customerName` TEXT NOT NULL, " +
            "`phone` TEXT NOT NULL, " +
            "`email` TEXT NOT NULL, " +
            "`address` TEXT NOT NULL, " +
            "`fenceType` TEXT NOT NULL, " +
            "`approxFeet` INTEGER, " +
            "`notes` TEXT NOT NULL, " +
            "`capturedAt` INTEGER NOT NULL, " +
            "`sentAt` INTEGER, " +
            "`sendingSince` INTEGER, " +
            "`rejectedAt` INTEGER, " +
            "`rejectedWhy` TEXT NOT NULL)",
        "CREATE UNIQUE INDEX IF NOT EXISTS `index_enquiry_captures_syncId` ON `enquiry_captures` (`syncId`)",
        "CREATE TABLE IF NOT EXISTS `enquiry_capture_photos` (" +
            "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
            "`captureId` INTEGER NOT NULL, " +
            "`syncId` TEXT NOT NULL, " +
            "`filePath` TEXT NOT NULL, " +
            "`storagePath` TEXT, " +
            "FOREIGN KEY(`captureId`) REFERENCES `enquiry_captures`(`id`) ON UPDATE NO ACTION ON DELETE CASCADE )",
        "CREATE INDEX IF NOT EXISTS `index_enquiry_capture_photos_captureId` ON `enquiry_capture_photos` (`captureId`)",
        "CREATE UNIQUE INDEX IF NOT EXISTS `index_enquiry_capture_photos_syncId` ON `enquiry_capture_photos` (`syncId`)"
    )
}

/**
 * The 47 -> 48 upgrade: the one table behind joined run ends ([RunJoin]). Purely
 * additive -- one new table and its three unique indexes, no existing row read or
 * changed, and fence_runs itself is not touched -- so a phone on 47 loses nothing
 * and a phone coming from older runs it after the earlier steps. A job with no
 * joins has no rows here, which is every job on every phone the day this lands.
 *
 * A new version rather than more statements in [SchemaV47]: a build at schema 47
 * already exists (the link APK of 2026-10-01 carries enquiry_captures), and a phone
 * that ran that 47 and then met a changed 47 would refuse to open its own database.
 * Once a build at 48 exists, a change to the schema belongs in a version 49, not
 * here -- and one did (see the note on [SchemaV49] below).
 *
 * Written to match what Room itself generates for the entity, and held to it by
 * tests/a33-join-model-storage.test.mjs, which builds these statements in SQLite
 * and compares them with the entity field by field and index by index. The three
 * unique indexes are the rules the table enforces (see the header of RunJoin.kt)
 * and they are declared on the entity, not only here, so a fresh install gets
 * them as well as an upgraded phone. There is deliberately no CHECK constraint:
 * Room cannot declare one, so it would exist only after an upgrade.
 *
 * FROZEN as of the 49 migration below: a link build at schema 48 was being built
 * when [SchemaV49] was written (1 Oct 2026), so a phone may already hold a 48
 * database, and a column added to this list would meet it as a table that no
 * longer matches its entities. The change went into a version 49 instead.
 */
internal object SchemaV48 {
    val MIGRATION_47_48_STATEMENTS: List<String> = listOf(
        "CREATE TABLE IF NOT EXISTS `run_joins` (" +
            "`id` INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, " +
            "`syncId` TEXT NOT NULL, " +
            "`runId` INTEGER NOT NULL, " +
            "`atEnd` INTEGER NOT NULL, " +
            "`jointId` TEXT, " +
            "`updatedAt` INTEGER NOT NULL, " +
            "FOREIGN KEY(`runId`) REFERENCES `fence_runs`(`id`) ON UPDATE NO ACTION ON DELETE CASCADE )",
        "CREATE UNIQUE INDEX IF NOT EXISTS `index_run_joins_runId_atEnd` ON `run_joins` (`runId`, `atEnd`)",
        "CREATE UNIQUE INDEX IF NOT EXISTS `index_run_joins_jointId_runId` ON `run_joins` (`jointId`, `runId`)",
        "CREATE UNIQUE INDEX IF NOT EXISTS `index_run_joins_syncId` ON `run_joins` (`syncId`)"
    )
}

/**
 * The 48 -> 49 upgrade: one nullable column, [MaterialItem.heightFt], how tall a
 * catalog panel or gate panel is. Purely additive -- no row is read, changed or
 * deleted -- and NULL for every row already on the phone, which is "the row does
 * not say": the engine then prices exactly as it did before the column existed.
 * It is how a 6 ft high iron run stops being priced with the 4 ft high panel
 * (see EstimateEngine.PRICING_ENGINE_VERSION, 2026.10.2).
 *
 * A new version rather than a statement in [SchemaV48]: a link build at schema 48
 * was being built when this was written (1 Oct 2026), so a phone may already hold a
 * 48 database, and one that ran that 48 and then met a changed 48 would refuse to
 * open its own database. This list is now the unshipped one; once a build at 49
 * exists, a change to the schema belongs in a version 50, not here.
 *
 * Room expects a nullable Float as REAL with no NOT NULL and no default, the same
 * as fence_runs.manualLinearFeet. Heights arrive from the cloud
 * (material_items.height_ft, supabase_a40_material_height.sql) by EntitySync's
 * catalog pull; the phone's catalog editor has no field for one yet.
 */
internal object SchemaV49 {
    val MIGRATION_48_49_STATEMENTS: List<String> = listOf(
        "ALTER TABLE `material_items` ADD COLUMN `heightFt` REAL"
    )
}

/**
 * The 49 -> 50 upgrade: [FenceRun.startJoint] and [FenceRun.endJoint], the
 * shared post two run ends stand at. Purely additive -- no row is read,
 * changed or deleted -- and `''` for every run already on the phone, which is
 * "this end is free". That is today's behaviour exactly, so NOTHING a 49
 * database already holds is joined by this upgrade and no quote already sent
 * can move because the migration ran.
 *
 * NO BACKFILL, deliberately, and none may be added here: runs whose ends
 * already sit on one another are NOT joined for the owner. A join takes a post
 * out of a price, and inferring one from coordinates is the single thing he
 * said not to do ("it would not be a corner post if I drew it on the other
 * side until I connect it to that one").
 *
 * A new version rather than a statement appended to [SchemaV49]: a build at
 * schema 49 exists, so a phone may already have run that 49, and a phone that
 * ran one 49 and then met a changed 49 would refuse to open its own database.
 * Room validates the whole schema against the entity list on open, which is
 * why the two entity fields and these two statements have to land together --
 * a field with no migration, or a migration with no field, is an app that
 * cannot open its database on upgrade.
 *
 * `TEXT NOT NULL DEFAULT ''` matches a non-null Kotlin `String = ""` field with
 * no `@ColumnInfo` of its own, the same shape as jobs.reapprovalReason in
 * MIGRATION_40_41 (which shipped and opens). SQLite requires a non-null
 * DEFAULT when a NOT NULL column is added to a table that already has rows,
 * and `''` is it.
 *
 * The cloud half is supabase_a32_join_runs.sql, which is UNAPPLIED -- see
 * EntitySync.JOIN_COLUMNS_LIVE. This migration does not depend on it: a join
 * made on the phone is kept locally either way. It only travels once that file
 * is applied.
 */
internal object SchemaV50 {
    val MIGRATION_49_50_STATEMENTS: List<String> = listOf(
        "ALTER TABLE `fence_runs` ADD COLUMN `startJoint` TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE `fence_runs` ADD COLUMN `endJoint` TEXT NOT NULL DEFAULT ''"
    )
}

internal object SchemaV64 {
    /**
     * TimeEntry.clockIn* / clockOut*: where the phone was at each punch, when
     * the company records it (location clock-in). Null for every shift already
     * here: not asked, which is the truth.
     */
    val MIGRATION_63_64_STATEMENTS: List<String> = listOf(
        "ALTER TABLE `time_entries` ADD COLUMN `clockInLat` REAL",
        "ALTER TABLE `time_entries` ADD COLUMN `clockInLng` REAL",
        "ALTER TABLE `time_entries` ADD COLUMN `clockInAccuracyM` REAL",
        "ALTER TABLE `time_entries` ADD COLUMN `clockInDistanceFt` INTEGER",
        "ALTER TABLE `time_entries` ADD COLUMN `clockInFix` TEXT",
        "ALTER TABLE `time_entries` ADD COLUMN `clockOutLat` REAL",
        "ALTER TABLE `time_entries` ADD COLUMN `clockOutLng` REAL",
        "ALTER TABLE `time_entries` ADD COLUMN `clockOutAccuracyM` REAL",
        "ALTER TABLE `time_entries` ADD COLUMN `clockOutDistanceFt` INTEGER",
        "ALTER TABLE `time_entries` ADD COLUMN `clockOutFix` TEXT"
    )
}

internal object SchemaV63 {
    /**
     * FenceRun.cloudBase: the side as the phone and the cloud last both had
     * it, so only the columns changed here go up and the fetch keeps them.
     * Null for every side already here: "cannot tell", the clock decides as
     * before until the next fetch finds the two copies equal.
     */
    val MIGRATION_62_63_STATEMENTS: List<String> = listOf(
        "ALTER TABLE `fence_runs` ADD COLUMN `cloudBase` TEXT"
    )
}

internal object SchemaV62 {
    /**
     * Job.siteAccess / secondPhone: how to get in, and another number (r118).
     * Job.lostReason: why a declined quote was lost (r119).
     * Null for every job already here: not heard from the server yet. The next
     * sync fills them in (JobSync's officeFactsToAdopt, mergeOnto).
     */
    val MIGRATION_61_62_STATEMENTS: List<String> = listOf(
        "ALTER TABLE `jobs` ADD COLUMN `siteAccess` TEXT",
        "ALTER TABLE `jobs` ADD COLUMN `secondPhone` TEXT",
        "ALTER TABLE `jobs` ADD COLUMN `lostReason` TEXT"
    )
}

internal object SchemaV61 {
    /**
     * Employee.cloudBase: the crew record as the cloud last had it, so the sync
     * sends only what was changed here. Null for everybody already on the
     * phone: "cannot tell", and then the cloud's copy wins.
     *
     * tickOwed on the checklists and the punch list: a tick set here that the
     * cloud has not taken. Null for the rows already there: not known, and the
     * first fetch settles it.
     *
     * Manufacturer.cloudBase: the supplier as the phone and the cloud last both
     * had it. Null for the ones already there, until the next sync.
     *
     * MaterialItem.cloudBase / PricingTier.cloudBase: the catalog item and the
     * tier as the phone and the cloud last both had them, so only the columns
     * changed here go up. Null for the ones already there, until the next sync.
     *
     * TimeEntry.uploadOwed: a shift clocked here that the cloud does not have.
     * Null for the ones already there: not known.
     */
    val MIGRATION_60_61_STATEMENTS: List<String> = listOf(
        "ALTER TABLE `time_entries` ADD COLUMN `uploadOwed` INTEGER",
        "ALTER TABLE `employees` ADD COLUMN `cloudBase` TEXT",
        "ALTER TABLE `job_steps` ADD COLUMN `tickOwed` INTEGER",
        "ALTER TABLE `punch_list_items` ADD COLUMN `tickOwed` INTEGER",
        "ALTER TABLE `manufacturers` ADD COLUMN `cloudBase` TEXT",
        "ALTER TABLE `material_items` ADD COLUMN `cloudBase` TEXT",
        "ALTER TABLE `pricing_tiers` ADD COLUMN `cloudBase` TEXT"
    )
}

internal object SchemaV60 {
    /**
     * Job.moneyBase: the rates as this phone last took them from the cloud, so
     * it can tell which ones were changed here. Null for every existing job,
     * which the sync reads as "cannot tell" and treats as it always did.
     *
     * Job.cancellationRetained / materialsOrderedAt: what a cancellation kept,
     * and when the materials were ordered. Both the server's to write. Null
     * until the next sync brings them (JobSync's officeFactsToAdopt).
     */
    val MIGRATION_59_60_STATEMENTS: List<String> = listOf(
        "ALTER TABLE `jobs` ADD COLUMN `moneyBase` TEXT",
        "ALTER TABLE `jobs` ADD COLUMN `cancellationRetained` REAL",
        "ALTER TABLE `jobs` ADD COLUMN `materialsOrderedAt` INTEGER"
    )
}

internal object SchemaV59 {
    /**
     * Employee.canClockIn: who may clock in, decided per person rather than by
     * role or by a per-phone switch.
     *
     * DEFAULT 1 -- everyone can -- which is the state March asked for and also
     * the only safe direction: defaulting to 0 would silently take the clock
     * away from every crew member already using it, on the release that was
     * meant to widen access.
     */
    val MIGRATION_58_59_STATEMENTS: List<String> = listOf(
        "ALTER TABLE `employees` ADD COLUMN `canClockIn` INTEGER NOT NULL DEFAULT 1"
    )
}

internal object SchemaV58 {
    /**
     * Job.locateNotRequired: somebody saying this job needs no locate.
     *
     * Defaults to 0 -- "nobody has said" -- for every job that already
     * exists. The other way round would quietly mark the whole back
     * catalogue as needing no locate, which is the one direction that
     * matters: see r57.
     */
    val MIGRATION_57_58_STATEMENTS: List<String> = listOf(
        "ALTER TABLE `jobs` ADD COLUMN `locateNotRequired` INTEGER NOT NULL DEFAULT 0"
    )
}

internal object SchemaV57 {
    /**
     * JobPhoto.deletedAt / JobPhoto.updatedAt: photos sync as rows now (r51),
     * which needs a tombstone and a clock.
     *
     * updatedAt is seeded from takenAt rather than left at 0. A photo taken
     * before this build is not "changed in 1970": the pull compares the two
     * clocks, and a zero would let any cloud copy overwrite a local caption
     * that nobody has touched since.
     */
    val MIGRATION_56_57_STATEMENTS: List<String> = listOf(
        "ALTER TABLE `job_photos` ADD COLUMN `deletedAt` INTEGER",
        "ALTER TABLE `job_photos` ADD COLUMN `updatedAt` INTEGER NOT NULL DEFAULT 0",
        "UPDATE `job_photos` SET `updatedAt` = `takenAt` WHERE `updatedAt` = 0"
    )
}

internal object SchemaV56 {
    /**
     * Job.completedAt / Job.reviewEmailSentAt: when the job was finished and
     * when the review request went out. Both server-written and pull-only.
     *
     * Nullable with no default: null is the honest answer for every job that
     * already exists, and r47 did not backfill the cloud side either.
     */
    val MIGRATION_55_56_STATEMENTS: List<String> = listOf(
        "ALTER TABLE `jobs` ADD COLUMN `completedAt` INTEGER",
        "ALTER TABLE `jobs` ADD COLUMN `reviewEmailSentAt` INTEGER"
    )
}

internal object SchemaV55 {
    /**
     * Job.jobType: residential, commercial or other, blank for not said.
     *
     * Blank is the default on purpose -- see the field's own comment. No
     * backfill: nobody was asked about the jobs that already exist.
     */
    val MIGRATION_54_55_STATEMENTS: List<String> = listOf(
        "ALTER TABLE `jobs` ADD COLUMN `jobType` TEXT NOT NULL DEFAULT ''"
    )
}

internal object SchemaV54 {
    /**
     * A job can be cancelled, and the phone has to know.
     *
     * No backfill and no default beyond "not cancelled": every job that
     * exists is live until somebody says otherwise, and guessing otherwise
     * would take a job off a crew's phone that nobody cancelled.
     */
    val MIGRATION_53_54_STATEMENTS: List<String> = listOf(
        "ALTER TABLE `jobs` ADD COLUMN `cancelledAt` INTEGER",
        "ALTER TABLE `jobs` ADD COLUMN `cancelledBy` TEXT NOT NULL DEFAULT ''",
        "ALTER TABLE `jobs` ADD COLUMN `cancellationReason` TEXT NOT NULL DEFAULT ''"
    )
}

internal object SchemaV53 {
    /**
     * Job.depositIsAuto: the stored deposit is the app's own suggestion, so it
     * may follow the price. See the field's own comment for why one bit makes
     * the difference between "follows precisely" and "never moves".
     */
    val MIGRATION_52_53_STATEMENTS: List<String> = listOf(
        "ALTER TABLE `jobs` ADD COLUMN `depositIsAuto` INTEGER NOT NULL DEFAULT 0",
        // BACKFILL, and it is a judgement rather than a formality. A job
        // nobody has approved, signed or paid anything on is still a draft:
        // its deposit came from the app the first time the job was priced, and
        // following the price is what the owner is asking for. A job the
        // customer IS in keeps 0 -- not because the bit would matter there
        // (customerIsInIt freezes it regardless) but because claiming the app
        // owns a figure somebody agreed to would be false.
        //
        // The honest limit: a deposit the owner typed by hand on a job that is
        // not yet approved is swept in here and will start following. There is
        // no record anywhere that distinguishes it -- that absence is the bug
        // being fixed -- and of the two wrong answers, a draft deposit that
        // tracks the price beats a draft deposit frozen at a price that no
        // longer exists. Every job from here on carries the truth.
        "UPDATE `jobs` SET `depositIsAuto` = 1 " +
            "WHERE `depositAmount` > 0 AND `quoteApprovedAt` IS NULL AND `signedAt` IS NULL " +
            "AND IFNULL(`amountPaid`, 0) = 0"
    )
}

internal object SchemaV52 {
    /**
     * SiteMarker.pendingPush: this phone changed the marker and the cloud has
     * not taken it yet. Only these go up now -- every marker of every job went
     * up on every pass from every device, which is how two phones overwrote
     * each other's house position for ever, and the pull had no guard at all
     * so it wrote the cloud's copy straight over a drag.
     */
    val MIGRATION_51_52_STATEMENTS: List<String> = listOf(
        "ALTER TABLE `site_markers` ADD COLUMN `pendingPush` INTEGER NOT NULL DEFAULT 0",
        // ...and every marker already on the phone counts as waiting, once --
        // the same reasoning as estimate_line_items in SchemaV44 and
        // change_orders in SchemaV45. A marker dragged before this update has
        // no other record that it never went up, and pushing one the cloud
        // already has is exactly what every pass did until now, so it costs
        // nothing. Leaving them unmarked would instead have the next pull
        // overwrite any position that never made it up -- the very loss being
        // fixed, made permanent.
        "UPDATE `site_markers` SET `pendingPush` = 1"
    )
}

internal object SchemaV51 {
    /**
     * A site marker can be a box. Three columns, all defaulted to zero, so
     * every marker already on a phone stays the point it was.
     */
    val MIGRATION_50_51_STATEMENTS: List<String> = listOf(
        "ALTER TABLE `site_markers` ADD COLUMN `widthFt` REAL NOT NULL DEFAULT 0",
        "ALTER TABLE `site_markers` ADD COLUMN `heightFt` REAL NOT NULL DEFAULT 0",
        "ALTER TABLE `site_markers` ADD COLUMN `rotationDeg` REAL NOT NULL DEFAULT 0"
    )
}
