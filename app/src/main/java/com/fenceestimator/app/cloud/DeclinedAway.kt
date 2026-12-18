package com.fenceestimator.app.cloud

import com.fenceestimator.app.data.Job
import io.github.jan.supabase.postgrest.query.filter.FilterOperator
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Declined quotes that were put away, read from the cloud for Reports.
 *
 * The owner asked that a declined job could be hidden and kept. The phone
 * (JobDetailViewModel.hideDeclinedJob) and the office do it with the trash,
 * and a job in the trash is gone from this phone: Repository.deleteJob removes
 * the row, and so does a deletion fetched from the cloud. So every quote put
 * away like that also left the phone's sales figures -- one quote fewer, its
 * lost reason uncounted, and the close rate rose with every "hide it". The
 * office reads the same rows for its Reports (website/js/lib/declined-away.mjs).
 *
 * Only DECLINED rows: a job trashed without being declined was a mistake or a
 * duplicate, and stays out.
 */
object DeclinedAway {

    /**
     * @param moneyAllowed which door to read, as the sync does: the jobs table,
     *   or the view without money on it. Status, lead source and lost reason
     *   are on both.
     * @return the rows as phone jobs (id 0, never stored); throws when the read fails.
     */
    suspend fun read(companyId: String, moneyAllowed: Boolean): List<Job> = withContext(Dispatchers.IO) {
        val rows = if (moneyAllowed)
            pagedList<CloudJob>("jobs") {
                // sees-tombstones: the trash is what this reads.
                eq("company_id", companyId)
                eq("status", "DECLINED")
                filterNot("deleted_at", FilterOperator.IS, "null")
            }
        else
            pagedList<CloudJob>("jobs_crew") {
                // sees-tombstones: the trash is what this reads.
                eq("company_id", companyId)
                eq("status", "DECLINED")
                filterNot("deleted_at", FilterOperator.IS, "null")
            }
        rows.filter { it.deletedAt != null }.map { it.toLocalJob() }
    }
}
