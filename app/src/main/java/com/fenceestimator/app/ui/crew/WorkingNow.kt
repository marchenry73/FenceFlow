package com.fenceestimator.app.ui.crew

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Card
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.CloudTime
import com.fenceestimator.app.cloud.LiveClocks
import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.TimeEntry
import com.fenceestimator.app.estimate.ShiftReview
import com.fenceestimator.app.ui.components.DayText
import com.fenceestimator.app.ui.components.rememberDayText
import com.fenceestimator.app.ui.theme.Space
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Who is on the clock right now: the clocks of this phone and, when the server
 * could say, those of every other one. The same list and the same flags as the
 * office's Time tab (`workingNowHtml` in website/dashboard.html). No pay in it.
 */
object WorkingNow {

    /** A phone says its clocks again every half hour; two hours is a silent one. */
    internal const val QUIET_AFTER_MS = 2 * 60 * 60 * 1000L

    data class Row(
        val key: String,
        val who: String,
        val job: String,
        val startedAt: Long,
        val minutes: Long,
        /** The same person has another clock running. */
        val twice: Boolean,
        /** Longer than a day's work: most likely forgotten. */
        val long: Boolean,
        /** When its phone was last heard from, if that is too long ago. */
        val quietSince: Long?
    )

    private class Clock(
        val key: String, val person: String, val who: String, val job: String, val startedAt: Long, val seenAt: Long?
    )

    /** The longest running first. */
    fun rows(
        here: List<TimeEntry>, others: List<LiveClocks.Remote>, employees: List<Employee>, jobs: List<Job>, now: Long
    ): List<Row> {
        val people = employees.associateBy { it.id }
        val work = jobs.associateBy { it.id }
        val running = here.filter { it.isRunning }
        val mine = running.map { shift ->
            val person = shift.employeeId?.let { people[it] }
            Clock(
                key = "here-${shift.id}",
                // Nobody named is not one person with two clocks.
                person = person?.let { it.syncId.ifBlank { "id-${it.id}" } }.orEmpty(),
                who = person?.name.orEmpty(),
                job = work[shift.jobId]?.customerName.orEmpty(),
                startedAt = shift.startedAt,
                seenAt = null
            )
        }
        val held = running.mapTo(HashSet()) { it.syncId }
        val theirs = others.filter { it.shiftSyncId !in held }.mapNotNull { clock ->
            Clock(
                key = "there-${clock.shiftSyncId}",
                person = clock.employeeSyncId,
                who = clock.employeeName.orEmpty(),
                job = clock.jobName.orEmpty(),
                startedAt = clock.since ?: return@mapNotNull null,
                seenAt = clock.seenAt?.let(CloudTime::parseMillis)
            )
        }.distinctBy { it.key }
        val all = mine + theirs
        val count = all.filter { it.person.isNotBlank() }.groupingBy { it.person }.eachCount()
        return all.sortedBy { it.startedAt }.map { clock ->
            val minutes = ((now - clock.startedAt) / 60_000L).coerceAtLeast(0)
            Row(
                key = clock.key, who = clock.who, job = clock.job, startedAt = clock.startedAt,
                minutes = minutes,
                twice = (count[clock.person] ?: 0) > 1,
                long = minutes > ShiftReview.LONG_SHIFT_HOURS * 60,
                quietSince = clock.seenAt?.takeIf { now - it > QUIET_AFTER_MS }
            )
        }
    }

    /**
     * Whether there is anything to say. Where the server cannot tell, "nobody"
     * would be a guess, so only clocks of this phone bring the list up.
     */
    fun isShown(others: LiveClocks.Others?, rows: List<Row>): Boolean = when (others) {
        is LiveClocks.Others.Known, LiveClocks.Others.NoAnswer -> true
        LiveClocks.Others.CannotTell, null -> rows.isNotEmpty()
    }
}

/** [others] is null until the first answer. */
@Composable
internal fun WorkingNowCard(rows: List<WorkingNow.Row>, others: LiveClocks.Others?) {
    val day = rememberDayText(DayText.SHORT)
    val time = remember { SimpleDateFormat("h:mm a", Locale.US) }
    fun at(millis: Long) = day.format(Date(millis)) + "  " + time.format(Date(millis))
    val quiet = MaterialTheme.colorScheme.onSurfaceVariant

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
            Text(stringResource(R.string.work_now_title), style = MaterialTheme.typography.titleMedium)
            if (rows.isEmpty() && others is LiveClocks.Others.Known) {
                Text(stringResource(R.string.work_now_empty), style = MaterialTheme.typography.bodyMedium, color = quiet)
            }
            rows.forEachIndexed { i, row ->
                if (i > 0) HorizontalDivider()
                Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
                    Text(
                        row.who.ifBlank { stringResource(R.string.crew_clock_others_no_name) },
                        style = MaterialTheme.typography.titleSmall
                    )
                    if (row.job.isNotBlank()) Text(row.job, style = MaterialTheme.typography.bodyMedium)
                    Text(
                        stringResource(R.string.work_now_since, at(row.startedAt), row.minutes / 60, row.minutes % 60),
                        style = MaterialTheme.typography.bodySmall,
                        color = quiet
                    )
                    val wrong = listOfNotNull(
                        if (row.twice) stringResource(R.string.work_now_twice) else null,
                        if (row.long) stringResource(R.string.work_now_long, ShiftReview.LONG_SHIFT_HOURS.toInt()) else null
                    )
                    if (wrong.isNotEmpty()) {
                        Text(
                            wrong.joinToString(" · "),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.error
                        )
                    }
                    row.quietSince?.let {
                        Text(
                            stringResource(R.string.work_now_quiet, at(it)),
                            style = MaterialTheme.typography.bodySmall,
                            color = quiet
                        )
                    }
                }
            }
            Text(
                stringResource(
                    when (others) {
                        is LiveClocks.Others.Known -> R.string.work_now_note
                        LiveClocks.Others.NoAnswer -> R.string.work_now_no_answer
                        LiveClocks.Others.CannotTell, null -> R.string.work_now_this_phone
                    }
                ),
                style = MaterialTheme.typography.bodySmall,
                color = quiet
            )
        }
    }
}
