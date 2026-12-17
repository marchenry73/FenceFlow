package com.fenceestimator.app.ui.schedule

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.KeyboardArrowLeft
import androidx.compose.material.icons.filled.KeyboardArrowRight
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import com.fenceestimator.app.R
import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.estimate.JobSchedule
import com.fenceestimator.app.ui.components.DayText
import com.fenceestimator.app.ui.components.rememberDayText
import com.fenceestimator.app.ui.jobs.JobRow
import com.fenceestimator.app.ui.theme.Space
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** One week, day by day: each job with the people on it, and who has nothing. */
@Composable
internal fun WeekView(
    weekStart: Long,
    onWeek: (Long) -> Unit,
    jobs: List<Job>,
    employees: List<Employee>,
    extraCrew: ExtraCrew,
    workdayHours: Double,
    onOpenJob: (Long) -> Unit,
    modifier: Modifier = Modifier
) {
    val today = JobSchedule.startOfDay(System.currentTimeMillis())
    val thisWeek = WeekPlan.startOfWeek(today)
    val days = remember(weekStart, jobs, employees, extraCrew, workdayHours, today) {
        WeekPlan.build(weekStart, jobs, employees, extraCrew, workdayHours)
    }
    val dayText = rememberDayText(DayText.SHORT)
    val longDay = rememberDayText(DayText.LONG)
    val timeFormat = remember { SimpleDateFormat("h:mm a", Locale.US) }

    // Opens on today rather than on a Sunday that is over. Once for each week
    // shown, so coming back from a job finds the list where it was left.
    val list = rememberLazyListState()
    var placedFor by rememberSaveable { mutableStateOf<Long?>(null) }
    LaunchedEffect(weekStart) {
        if (placedFor == weekStart) return@LaunchedEffect
        list.scrollToItem(days.indexOfFirst { it.start == today }.coerceAtLeast(0))
        placedFor = weekStart
    }

    Column(modifier) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = Space.xs),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = { onWeek(WeekPlan.startOfWeek(JobSchedule.addDays(weekStart, -7))) }) {
                Icon(Icons.Filled.KeyboardArrowLeft, contentDescription = stringResource(R.string.sched_week_previous))
            }
            Text(
                dayText.format(Date(weekStart)) + " – " + dayText.format(Date(JobSchedule.addDays(weekStart, 6))),
                modifier = Modifier.weight(1f),
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold,
                textAlign = TextAlign.Center
            )
            IconButton(onClick = { onWeek(WeekPlan.startOfWeek(JobSchedule.addDays(weekStart, 7))) }) {
                Icon(Icons.Filled.KeyboardArrowRight, contentDescription = stringResource(R.string.sched_week_next))
            }
        }
        if (weekStart != thisWeek) {
            TextButton(onClick = { onWeek(thisWeek) }, modifier = Modifier.align(Alignment.CenterHorizontally)) {
                Text(stringResource(R.string.sched_week_this))
            }
        }
        when (extraCrew.known) {
            ExtraCrew.Known.UNREADABLE -> R.string.sched_week_unreadable
            ExtraCrew.Known.OWN_ONLY -> R.string.sched_week_own_only
            else -> null
        }?.let {
            Text(
                stringResource(it),
                modifier = Modifier.padding(horizontal = Space.screen, vertical = Space.xs),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        LazyColumn(
            state = list,
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(Space.screen),
            verticalArrangement = Arrangement.spacedBy(Space.screen)
        ) {
            items(days, key = { it.start }) { day ->
                Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
                    val name = longDay.format(Date(day.start))
                    Text(
                        if (day.start == today) stringResource(R.string.sched_week_today, name)
                        else name.replaceFirstChar { it.uppercase() },
                        modifier = Modifier.semantics { heading() },
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                        color = if (day.start == today) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface
                    )
                    if (day.jobs.isEmpty()) DayLine(stringResource(R.string.sched_week_no_jobs))
                    day.jobs.forEach { on ->
                        val who = when {
                            on.crew.isNotEmpty() -> on.crew.joinToString(", ") { it.name }
                            on.nobody -> stringResource(R.string.sched_week_nobody)
                            else -> null
                        }
                        val which = if (on.totalDays > 1) stringResource(R.string.sched_plan_day_of, on.dayNumber, on.totalDays) else null
                        JobRow(
                            customerName = on.job.customerName.ifBlank { stringResource(R.string.jobs_untitled) },
                            address = on.job.address,
                            status = on.job.status,
                            // The hour is the first morning's; nobody set one for the days after.
                            trailingText = on.job.scheduledDate
                                ?.takeIf { on.dayNumber == 1 && JobSchedule.hasStartTime(it) }
                                ?.let { timeFormat.format(Date(it)) }.orEmpty(),
                            caption = listOfNotNull(who, which).joinToString(" · ").ifEmpty { null },
                            captionLines = 6,
                            onClick = { onOpenJob(on.job.id) }
                        )
                    }
                    if (day.tooMuch.isNotEmpty()) DayLine(
                        stringResource(R.string.sched_week_too_much, names(day.tooMuch)), MaterialTheme.colorScheme.error
                    )
                    if (day.onSeveral.isNotEmpty()) DayLine(stringResource(R.string.sched_week_several, names(day.onSeveral)))
                    if (day.notBooked.isNotEmpty()) DayLine(stringResource(R.string.sched_week_not_booked, names(day.notBooked)))
                }
            }
        }
    }
}

private fun names(people: List<Employee>) = people.joinToString(", ") { it.name }

@Composable
private fun DayLine(text: String, color: Color = MaterialTheme.colorScheme.onSurfaceVariant) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = color)
}
