package com.fenceestimator.app.ui.schedule

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fenceestimator.app.R
import com.fenceestimator.app.ui.components.DayText
import com.fenceestimator.app.ui.components.EmptyState
import com.fenceestimator.app.ui.components.GenericViewModelFactory
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.components.rememberDayText
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ScheduleScreen(onOpenJob: (Long) -> Unit, onBack: () -> Unit) {
    val app = currentApp()
    val viewModel: ScheduleViewModel = viewModel(factory = GenericViewModelFactory { ScheduleViewModel(app.repository, app.session, app.connectivity.online) })
    val jobs by viewModel.scheduledJobs.collectAsState()
    val dateFormat = rememberDayText(DayText.SHORT_YEAR)
    // Compact date for a row's trailing slot -- the day header above a
    // selected day already carries the full date, so a row only needs the
    // time; the flat list below has no such header, so it needs a short date.
    val timeFormat = remember { SimpleDateFormat("h:mm a", Locale.US) }
    val shortDateFormat = rememberDayText(DayText.SHORT)
    val profile by app.settingsStore.profile.collectAsState(
        initial = com.fenceestimator.app.data.BusinessProfile()
    )

    val employees by viewModel.employees.collectAsState()
    val extraCrew by viewModel.extraCrew.collectAsState()

    // All three stay. The list answers "what is next"; the week "who is where
    // tomorrow"; the month "is the week of the twelfth free", which is the
    // question every time somebody rings wanting a date.
    var view by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(ScheduleView.LIST) }
    var weekStart by androidx.compose.runtime.saveable.rememberSaveable {
        mutableStateOf(WeekPlan.startOfWeek(System.currentTimeMillis()))
    }
    var monthStart by androidx.compose.runtime.saveable.rememberSaveable {
        mutableStateOf(
            java.util.Calendar.getInstance().apply {
                set(java.util.Calendar.DAY_OF_MONTH, 1)
                set(java.util.Calendar.HOUR_OF_DAY, 0)
                set(java.util.Calendar.MINUTE, 0)
                set(java.util.Calendar.SECOND, 0)
                set(java.util.Calendar.MILLISECOND, 0)
            }.timeInMillis
        )
    }
    var selectedDay by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf<Long?>(null) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.misc_schedule_title)) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, contentDescription = stringResource(R.string.action_back)) } }
            )
        }
    ) { padding ->
        val workday = (profile.workdayHours - profile.breakHoursPerDay).coerceAtLeast(1.0)
        Column(Modifier.fillMaxSize().padding(padding)) {
        SingleChoiceSegmentedButtonRow(
            Modifier.fillMaxWidth().padding(
                horizontal = com.fenceestimator.app.ui.theme.Space.screen,
                vertical = com.fenceestimator.app.ui.theme.Space.xs
            )
        ) {
            ScheduleView.entries.forEachIndexed { index, v ->
                SegmentedButton(
                    modifier = Modifier.heightIn(min = 48.dp),
                    selected = view == v,
                    onClick = { view = v },
                    shape = SegmentedButtonDefaults.itemShape(index, ScheduleView.entries.size)
                ) { Text(stringResource(v.label), maxLines = 1) }
            }
        }
        if (view == ScheduleView.WEEK) {
            WeekView(
                weekStart = weekStart,
                onWeek = { weekStart = it },
                jobs = jobs,
                employees = employees,
                extraCrew = extraCrew,
                workdayHours = workday,
                onOpenJob = onOpenJob,
                modifier = Modifier.fillMaxSize()
            )
        } else if (view == ScheduleView.MONTH) {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(com.fenceestimator.app.ui.theme.Space.screen),
                verticalArrangement = Arrangement.spacedBy(com.fenceestimator.app.ui.theme.Space.section)
            ) {
                item {
                    MonthCalendar(
                        monthStart = monthStart,
                        jobs = jobs,
                        workdayHours = workday,
                        selectedDay = selectedDay,
                        onSelectDay = { selectedDay = it },
                        onPreviousMonth = {
                            monthStart = java.util.Calendar.getInstance().apply {
                                timeInMillis = monthStart
                                add(java.util.Calendar.MONTH, -1)
                            }.timeInMillis
                        },
                        onNextMonth = {
                            monthStart = java.util.Calendar.getInstance().apply {
                                timeInMillis = monthStart
                                add(java.util.Calendar.MONTH, 1)
                            }.timeInMillis
                        }
                    )
                }

                // What is actually on the chosen day. A grid of dots tells you
                // a day is busy; it does not tell you whose fence it is, which
                // is the next thing anybody asks.
                val day = selectedDay
                if (day != null) {
                    val onDay = jobs.filter { job ->
                        val start = job.scheduledDate ?: return@filter false
                        val days = com.fenceestimator.app.estimate.JobSchedule
                            .plan(job, workday).totalDays
                        (0 until days).any { offset ->
                            com.fenceestimator.app.estimate.JobSchedule.startOfDay(
                                com.fenceestimator.app.estimate.JobSchedule.addDays(start, offset)
                            ) == day
                        }
                    }
                    item {
                        Text(
                            dateFormat.format(java.util.Date(day)),
                            style = MaterialTheme.typography.titleSmall
                        )
                    }
                    if (onDay.isEmpty()) {
                        item {
                            Text(
                                stringResource(R.string.misc_schedule_day_free),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                    items(onDay, key = { it.id }) { job ->
                        com.fenceestimator.app.ui.jobs.JobRow(
                            customerName = job.customerName.ifBlank { stringResource(R.string.jobs_untitled) },
                            address = job.address,
                            status = job.status,
                            trailingText = job.scheduledDate?.takeIf { com.fenceestimator.app.estimate.JobSchedule.hasStartTime(it) }
                                ?.let { timeFormat.format(java.util.Date(it)) }.orEmpty(),
                            caption = com.fenceestimator.app.estimate.JobSchedule
                                .plan(job, workday, day).calendarMessage()
                                .let { stringResource(it.textRes, *it.args.toTypedArray()) },
                            onClick = { onOpenJob(job.id) }
                        )
                    }
                }
            }
        } else if (jobs.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                EmptyState(stringResource(R.string.misc_schedule_empty), modifier = Modifier.padding(24.dp))
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(com.fenceestimator.app.ui.theme.Space.screen),
                verticalArrangement = Arrangement.spacedBy(com.fenceestimator.app.ui.theme.Space.sm)
            ) {
                item {
                    val context = androidx.compose.ui.platform.LocalContext.current
                    // Today's stops, in scheduled order, as one multi-stop route.
                    val todaysAddresses = remember(jobs) {
                        val start = java.util.Calendar.getInstance().apply {
                            set(java.util.Calendar.HOUR_OF_DAY, 0); set(java.util.Calendar.MINUTE, 0)
                            set(java.util.Calendar.SECOND, 0); set(java.util.Calendar.MILLISECOND, 0)
                        }.timeInMillis
                        val end = com.fenceestimator.app.estimate.JobSchedule.addDays(start, 1)
                        jobs.filter { it.scheduledDate != null && it.scheduledDate in start until end }
                            .sortedBy { it.scheduledDate }
                            .map { it.address }
                            .filter { it.isNotBlank() }
                    }
                    if (todaysAddresses.isNotEmpty()) {
                        androidx.compose.material3.Button(
                            onClick = { com.fenceestimator.app.ui.components.IntentHelpers.routeThrough(context, todaysAddresses) },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                if (todaysAddresses.size == 1) stringResource(R.string.misc_schedule_navigate_today)
                                else stringResource(R.string.misc_schedule_route_stops, todaysAddresses.size)
                            )
                        }
                    }
                }
                items(jobs, key = { it.id }) { job ->
                    com.fenceestimator.app.ui.jobs.JobRow(
                        customerName = job.customerName.ifBlank { stringResource(R.string.jobs_untitled) },
                        address = job.address,
                        status = job.status,
                        trailingText = job.scheduledDate?.let { shortDateFormat.format(Date(it)) }.orEmpty(),
                        onClick = { onOpenJob(job.id) }
                    )
                }
            }
        }
        }
    }
}

private enum class ScheduleView(@androidx.annotation.StringRes val label: Int) {
    LIST(R.string.misc_schedule_view_list),
    WEEK(R.string.sched_view_week),
    MONTH(R.string.misc_schedule_view_month)
}
