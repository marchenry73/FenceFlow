package com.fenceestimator.app.estimate

import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.TimeEntry

/**
 * What has to be looked at before a shift is signed off. The same rules as the
 * office's Time tab (`overlapsAmong` and `cleanShiftsToSign` in
 * website/dashboard.html).
 */
object ShiftReview {

    /** Longer than a legitimate day on a fence line; almost always a clock left running. */
    const val LONG_SHIFT_HOURS = 14.0

    /**
     * Shifts of one person that cover the same time, which are hours paid
     * twice: the shift's sync id, and one shift it overlaps.
     *
     * It happens without anybody cheating: two phones can each have the same
     * person on the clock, and neither knows about the other. Each shift is
     * compared with whichever earlier one ran longest, not only the one before
     * it, or the second short shift inside a long one is missed. A shift sent
     * back pays nothing, so it overlaps nothing.
     */
    fun overlaps(shifts: List<TimeEntry>): Map<String, TimeEntry> {
        val found = LinkedHashMap<String, TimeEntry>()
        shifts.filter { it.employeeId != null && it.endedAt != null && !it.isRejected }
            .groupBy { it.employeeId }
            .values.forEach { own ->
                val inOrder = own.sortedBy { it.startedAt }
                var longest = inOrder.first()
                for (shift in inOrder.drop(1)) {
                    if (shift.startedAt < longest.endedAt!!) {
                        found.putIfAbsent(longest.syncId, shift)
                        found.putIfAbsent(shift.syncId, longest)
                    }
                    if (shift.endedAt!! > longest.endedAt!!) longest = shift
                }
            }
        return found
    }

    /**
     * The waiting shifts that can be signed off together: nothing about them
     * needs a person to look. Own shifts are left out, as nobody signs off the
     * hours that pay them.
     */
    fun clean(
        pending: List<TimeEntry>,
        overlaps: Map<String, TimeEntry>,
        employees: List<Employee>,
        jobs: List<Job>,
        isOwn: (TimeEntry) -> Boolean,
    ): List<TimeEntry> {
        val people = employees.mapTo(HashSet()) { it.id }
        val known = jobs.mapTo(HashSet()) { it.id }
        return pending.filter {
            it.isAwaitingApproval && it.employeeId in people && it.jobId in known &&
                it.hours <= LONG_SHIFT_HOURS && it.syncId !in overlaps && !it.isSyncBlocked &&
                it.correctedAt == null && !it.hasOpenDispute && !isOwn(it)
        }
    }
}
