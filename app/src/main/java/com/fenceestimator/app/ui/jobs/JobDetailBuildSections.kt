package com.fenceestimator.app.ui.jobs

import android.app.DatePickerDialog
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Timeline
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Sms
import androidx.compose.material.icons.filled.Straighten
import androidx.compose.material.icons.filled.AttachMoney
import androidx.compose.material.icons.filled.Sell
import androidx.compose.material.icons.filled.LocalShipping
import androidx.compose.material.icons.filled.Gavel
import androidx.compose.material.icons.filled.EditNote
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.ChangeCircle
import androidx.compose.material.icons.filled.Block
import androidx.compose.material.icons.filled.Checklist
import androidx.compose.material.icons.filled.PhotoCamera
import androidx.compose.material.icons.filled.StarRate
import androidx.compose.foundation.background
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Construction
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Event
import androidx.compose.material.icons.filled.Inventory
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.PhotoLibrary
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Receipt
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Undo
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Button
import androidx.compose.foundation.layout.Spacer
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.fenceestimator.app.R
import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.ui.schedule.FirstOpenDay
import com.fenceestimator.app.data.ChangeOrder
import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Expense
import com.fenceestimator.app.data.ExpenseCategory
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.FenceType
import com.fenceestimator.app.data.FieldChange
import com.fenceestimator.app.data.HoaApprovalStatus
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobPhoto
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.Manufacturer
import com.fenceestimator.app.data.isWon
import com.fenceestimator.app.cloud.PaymentsApi
import com.fenceestimator.app.cloud.HoaLetterApi
import com.fenceestimator.app.cloud.HoaLetterSend
import com.fenceestimator.app.cloud.UserRole
import com.fenceestimator.app.ui.components.StageAction
import com.fenceestimator.app.data.PaymentStatus
import com.fenceestimator.app.data.PermitStatus
import com.fenceestimator.app.data.PunchListItem
import com.fenceestimator.app.estimate.EstimateEngine
import com.fenceestimator.app.estimate.JobMoney
import com.fenceestimator.app.estimate.PaymentLinkGate
import com.fenceestimator.app.geometry.FenceCodec
import com.fenceestimator.app.geometry.FenceGeometryEngine
import com.fenceestimator.app.data.PhotoKind
import com.fenceestimator.app.data.PricingTier
import com.fenceestimator.app.ui.components.AddressAutocompleteField
import com.fenceestimator.app.ui.components.DraftNumberField
import com.fenceestimator.app.ui.components.DraftTextField
import com.fenceestimator.app.ui.components.EmptyState
import com.fenceestimator.app.ui.components.GenericViewModelFactory
import com.fenceestimator.app.ui.components.IntentHelpers
import com.fenceestimator.app.ui.components.MailReviewDialog
import com.fenceestimator.app.ui.components.Money
import com.fenceestimator.app.ui.components.NewPhotoTarget
import com.fenceestimator.app.ui.components.PhotoFiles
import com.fenceestimator.app.ui.components.PlanGate
import com.fenceestimator.app.ui.components.ProjectStatus
import com.fenceestimator.app.ui.components.TemplateFiller
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.components.describes
import com.fenceestimator.app.ui.components.label
import com.fenceestimator.app.ui.components.labelRes
import com.fenceestimator.app.ui.runs.FenceRunListViewModel
import com.fenceestimator.app.ui.theme.Space
import com.fenceestimator.app.cloud.CrashReporter
import com.fenceestimator.app.cloud.JobMail
import com.fenceestimator.app.cloud.CloudTime
import com.fenceestimator.app.cloud.SupabaseModule
import io.github.jan.supabase.postgrest.postgrest
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * The sections on the job screen's Build tab.
 *
 * Moved out of JobDetailScreen.kt whole, unedited. See JobDetailTabs.kt for
 * which tab each section is shown on.
 */


@Composable
internal fun FenceRunRow(run: FenceRun, onClick: () -> Unit, showDuplicate: Boolean, onDuplicate: () -> Unit) {
    Card(onClick = onClick, modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(Modifier.weight(1f)) {
                Text(run.label.ifBlank { stringResource(R.string.jd_untitled_run) }, fontWeight = FontWeight.Medium)
                Text(
                    run.fenceType.label(),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            if (showDuplicate) {
                IconButton(onClick = onDuplicate) {
                    Icon(Icons.Filled.ContentCopy, contentDescription = stringResource(R.string.jd_duplicate_run))
                }
            }
        }
    }
}


@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun AddRunDialog(
    templates: List<com.fenceestimator.app.data.BuildTemplate>,
    /**
     * What the type dropdown opens on: the fence already on this job, worked
     * out by [com.fenceestimator.app.ui.runs.RunTypeChange.defaultTypeFor].
     * Was a hardcoded [FenceType.VINYL].
     */
    initialType: FenceType,
    onConfirm: (String, FenceType, com.fenceestimator.app.data.BuildTemplate?, Boolean) -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    var label by remember { mutableStateOf("") }
    var type by remember { mutableStateOf(initialType) }
    var expanded by remember { mutableStateOf(false) }
    var selectedTemplate by remember { mutableStateOf<com.fenceestimator.app.data.BuildTemplate?>(null) }
    var templateExpanded by remember { mutableStateOf(false) }
    // Same flag SurveyDrawScreen's own "Add run" now offers, so a teardown
    // run started from this dialog behaves exactly like one drawn from the
    // survey screen -- two doors to the same thing must agree, or whichever
    // one somebody learns first makes the other look broken.
    var isTeardown by remember { mutableStateOf(false) }

    // Narrowed to the chosen fence type, and cleared when the type changes --
    // a Wood template offered under Chain Link would silently overwrite the
    // run's spec with the wrong fence's numbers the moment it was picked.
    val templatesForType = remember(templates, type) { templates.filter { it.fenceType == type } }
    androidx.compose.runtime.LaunchedEffect(type) { selectedTemplate = null }

    val yourDefault = templatesForType.firstOrNull { it.companyId != null && it.isDefault }
    val yourTemplates = templatesForType.filter { it.companyId != null && it.syncId != yourDefault?.syncId }
    val shippedTemplates = templatesForType.filter { it.companyId == null }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.jd_add_fence_run)) },
        text = {
            Column {
                OutlinedTextField(
                    value = label, onValueChange = { label = it },
                    label = { Text(stringResource(R.string.jd_run_label_hint)) },
                    modifier = Modifier.fillMaxWidth()
                )
                androidx.compose.foundation.layout.Spacer(Modifier.height(8.dp))
                ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
                    OutlinedTextField(
                        value = type.label(), onValueChange = {}, readOnly = true,
                        label = { Text(stringResource(R.string.jd_fence_type)) },
                        trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
                        modifier = Modifier.fillMaxWidth().menuAnchor()
                    )
                    DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                        FenceType.values().filter { it != FenceType.UNIVERSAL }.forEach { t ->
                            DropdownMenuItem(
                                text = { Text(t.label()) },
                                onClick = { type = t; expanded = false }
                            )
                        }
                    }
                }
                if (templatesForType.isNotEmpty()) {
                    androidx.compose.foundation.layout.Spacer(Modifier.height(8.dp))
                    ExposedDropdownMenuBox(expanded = templateExpanded, onExpandedChange = { templateExpanded = it }) {
                        OutlinedTextField(
                            value = selectedTemplate?.name?.ifBlank { stringResource(R.string.jd_template_untitled) }
                                ?: stringResource(R.string.jd_template_none),
                            onValueChange = {}, readOnly = true,
                            label = { Text(stringResource(R.string.jd_build_template)) },
                            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = templateExpanded) },
                            modifier = Modifier.fillMaxWidth().menuAnchor()
                        )
                        DropdownMenu(expanded = templateExpanded, onDismissRequest = { templateExpanded = false }) {
                            DropdownMenuItem(
                                text = { Text(stringResource(R.string.jd_template_none)) },
                                onClick = { selectedTemplate = null; templateExpanded = false }
                            )
                            if (yourDefault != null) {
                                TemplateGroupLabel(stringResource(R.string.jd_template_group_your_default))
                                TemplateMenuItem(yourDefault) { selectedTemplate = it; templateExpanded = false }
                            }
                            if (yourTemplates.isNotEmpty()) {
                                TemplateGroupLabel(stringResource(R.string.jd_template_group_yours))
                                yourTemplates.forEach { t -> TemplateMenuItem(t) { selectedTemplate = it; templateExpanded = false } }
                            }
                            if (shippedTemplates.isNotEmpty()) {
                                TemplateGroupLabel(stringResource(R.string.jd_template_group_shipped))
                                shippedTemplates.forEach { t -> TemplateMenuItem(t) { selectedTemplate = it; templateExpanded = false } }
                            }
                        }
                    }
                }
                androidx.compose.foundation.layout.Spacer(Modifier.height(8.dp))
                // Reuses the same copy RunEditScreen shows for this switch, so
                // it reads the same wherever it is offered rather than
                // inventing a second explanation of the same flag.
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(stringResource(R.string.est2_is_teardown))
                        Text(
                            stringResource(R.string.est2_is_teardown_hint),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Switch(checked = isTeardown, onCheckedChange = { isTeardown = it })
                }
            }
        },
        confirmButton = {
            Button(onClick = {
                // The template's own fence type wins over the dropdown above
                // when one is chosen -- the two are always the same value in
                // practice, since the picker only ever offers templates of
                // the currently selected type, but the template is the more
                // trustworthy source of the two once it exists.
                val effectiveType = selectedTemplate?.fenceType ?: type
                onConfirm(label.ifBlank { context.getString(effectiveType.labelRes()) }, effectiveType, selectedTemplate, isTeardown)
            }) { Text(stringResource(R.string.action_add)) }
        },
        dismissButton = { OutlinedButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) } }
    )
}


@Composable
internal fun TemplateGroupLabel(text: String) {
    Text(
        text.uppercase(),
        style = MaterialTheme.typography.labelSmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp)
    )
}


@Composable
internal fun TemplateMenuItem(template: com.fenceestimator.app.data.BuildTemplate, onClick: (com.fenceestimator.app.data.BuildTemplate) -> Unit) {
    DropdownMenuItem(
        text = { Text(template.name.ifBlank { stringResource(R.string.jd_template_untitled) }) },
        onClick = { onClick(template) }
    )
}


/**
 * "First open day for Ana: Tue, Dec 29." and "Use this date", under the date
 * button of a job with no date ([FirstOpenDay]: the phone's own calendar rule).
 * The tap writes what the date button writes (eight in the morning), and
 * makes the free person lead when nobody was on the job. Nothing shows while
 * the extra crew of every job is still being read, or cannot be.
 */
@Composable
internal fun FirstOpenDayOffer(job: Job, profile: BusinessProfile, detail: JobDetailViewModel) {
    val app = com.fenceestimator.app.ui.components.currentApp()
    val schedule: com.fenceestimator.app.ui.schedule.ScheduleViewModel = androidx.lifecycle.viewmodel.compose.viewModel(
        key = "first_open_day",
        factory = com.fenceestimator.app.ui.components.GenericViewModelFactory {
            com.fenceestimator.app.ui.schedule.ScheduleViewModel(app.repository, app.session, app.connectivity.online)
        }
    )
    val jobs by detail.allJobs.collectAsState()
    val employees by detail.employees.collectAsState()
    val extra by schedule.extraCrew.collectAsState()
    val workday = (profile.workdayHours - profile.breakHoursPerDay).coerceAtLeast(1.0)
    val answer = remember(job, jobs, employees, extra, workday) {
        FirstOpenDay.find(job, jobs, employees, extra, workday)
    } ?: return
    val day = com.fenceestimator.app.ui.components.rememberDayText(com.fenceestimator.app.ui.components.DayText.SHORT)
    val unnamed = stringResource(R.string.jd_open_day_unnamed)
    fun names(list: List<com.fenceestimator.app.data.Employee>) = list.joinToString(", ") { it.name.ifBlank { unnamed } }
    val line = when (answer) {
        is FirstOpenDay.Answer.Open -> (
            if (answer.newLead != null) stringResource(R.string.jd_open_day_any, day.format(Date(answer.start)), names(answer.who))
            else stringResource(R.string.jd_open_day_for, names(answer.who), day.format(Date(answer.start)))
            ) + if (answer.totalDays > 1) " " + stringResource(R.string.jd_open_day_span, answer.totalDays, day.format(Date(answer.lastDay))) else ""
        is FirstOpenDay.Answer.NoneFree -> stringResource(
            R.string.jd_open_day_none, FirstOpenDay.LOOK_AHEAD,
            if (answer.who.isEmpty()) stringResource(R.string.jd_open_day_anyone) else names(answer.who)
        )
    }
    Column(Modifier.fillMaxWidth().padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(line, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (answer is FirstOpenDay.Answer.Open) {
            OutlinedButton(
                onClick = {
                    detail.update { j ->
                        j.copy(
                            scheduledDate = FirstOpenDay.startAt(answer.start),
                            assignedEmployeeId = j.assignedEmployeeId ?: answer.newLead?.id
                        )
                    }
                },
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
            ) { Text(stringResource(R.string.jd_open_day_use)) }
        }
    }
}

/**
 * The date and the hours.
 *
 * [canMoveDate] (SCHEDULE_AND_ASSIGN) and [canSetDuration] (EDIT_JOBS or
 * SCHEDULE_AND_ASSIGN) are the same lines the server draws: the date and the
 * hours are not on the crew allowlist, and go through only for a scheduler
 * (CREW_SCHEDULER_JOB_KEYS); the date needs SCHEDULE_AND_ASSIGN everywhere
 * (guard_job_assignment on the jobs table, crew_strip_assignment in
 * crew_save_job). A control past that line changed this phone alone and was
 * quietly refused by the server, so it is not offered; a foreman, whose role
 * is scheduling, keeps both.
 */
@Composable
internal fun ScheduleFields(
    job: Job,
    runs: List<FenceRun>,
    timeEntries: List<com.fenceestimator.app.data.TimeEntry>,
    profile: BusinessProfile,
    showNotes: Boolean,
    canMoveDate: Boolean,
    canSetDuration: Boolean,
    /** Why the schedule is locked, or null when it is not. See [ScheduleLock]. */
    scheduleLock: ScheduleLockReason?,
    viewModel: JobDetailViewModel
) {
    val context = LocalContext.current
    val dateFormat = com.fenceestimator.app.ui.components.rememberDayText(com.fenceestimator.app.ui.components.DayText.SHORT_YEAR)

    val dateButtonLabel = job.scheduledDate?.let { stringResource(R.string.jd_scheduled_on, dateFormat.format(Date(it))) }
        ?: stringResource(R.string.jd_set_job_date)
    Button(
        enabled = canMoveDate,
        onClick = {
            val cal = Calendar.getInstance()
            job.scheduledDate?.let { cal.timeInMillis = it }
            DatePickerDialog(
                context,
                { _, year, month, day ->
                    val chosen = Calendar.getInstance()
                    chosen.set(year, month, day, 8, 0, 0)
                    viewModel.update { j -> j.copy(scheduledDate = chosen.timeInMillis) }
                },
                cal.get(Calendar.YEAR), cal.get(Calendar.MONTH), cal.get(Calendar.DAY_OF_MONTH)
            ).show()
        },
        modifier = Modifier.fillMaxWidth()
    ) {
        Icon(Icons.Filled.Event, contentDescription = null)
        Text("  " + dateButtonLabel)
    }

    // A grey button that explains nothing is what sent him looking for a date
    // limit that does not exist. Shown only when locked: a note that is always
    // there is a note nobody reads.
    scheduleLock?.let { why ->
        Text(
            stringResource(
                when (why) {
                    ScheduleLockReason.CHECKING -> R.string.jd_schedule_checking
                    ScheduleLockReason.NOT_CONNECTED -> R.string.jd_schedule_offline
                    ScheduleLockReason.NO_PERMISSION -> R.string.jd_schedule_no_permission
                }
            ),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(top = 4.dp)
        )
    }

    // The signed customer booked for the next available time: only where the
    // date button itself is live, and only while the job has no date.
    if (canMoveDate && FirstOpenDay.applies(job)) FirstOpenDayOffer(job, profile, viewModel)

    val pxPerFt = job.calibrationPixelsPerFoot
        ?: com.fenceestimator.app.ui.survey.SurveyViewModel.PIXELS_PER_FOOT_GRID
    val markers by viewModel.siteMarkers.collectAsState()
    val rates = remember(profile) { durationRatesOf(profile) }
    val estimate = remember(job, runs, rates, markers) {
        com.fenceestimator.app.estimate.DurationEstimator.estimate(job, runs, pxPerFt, rates, markers)
    }

    // Keep the stored duration in step with the footage until someone types
    // their own. Without this, changing the length left the hours frozen.
    //
    // But only a change made while this job is open, and only on a phone
    // that may reschedule -- see JobDetailViewModel.followComputedDuration.
    // This used to save whenever the computed hours differed from the stored
    // ones, the moment the screen opened, on every phone: a crew handset
    // pushed 93.33 hours over the office's 4 (4598150b) by opening the job.
    LaunchedEffect(canSetDuration) { viewModel.followComputedDuration(mayWrite = canSetDuration) }

    if (canSetDuration) {
        DraftNumberField(
            stableKey = job.id, label = stringResource(R.string.jd_est_duration), initialValue = job.estimatedDurationHours.toFloat(),
            modifier = Modifier.fillMaxWidth()
        ) { viewModel.update { j -> j.copy(estimatedDurationHours = it.toDouble(), durationManuallySet = true) } }
    } else {
        ReadOnlyField(stringResource(R.string.jd_est_duration), "%.1f".format(job.estimatedDurationHours))
    }
    if (canSetDuration && job.durationManuallySet) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                stringResource(R.string.jd_duration_manual),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.weight(1f)
            )
            TextButton(onClick = {
                viewModel.update { j ->
                    j.copy(durationManuallySet = false, estimatedDurationHours = estimate.totalHours)
                }
            }) { Text(stringResource(R.string.jd_recalculate)) }
        }
    }

    if (estimate.totalHours > 0.0) {
        Text(
            stringResource(R.string.jd_calculated, estimate.summary { res, args -> context.getString(res, *args.toTypedArray()) }),
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.Medium
        )
        // Say plainly when one day isn't enough. Booking a customer for a date
        // the work can't finish by is a promise broken before the crew arrives.
        if (estimate.days > 1.05) {
            Card(
                Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)
            ) {
                Text(
                    stringResource(
                        R.string.jd_multi_day,
                        "%.1f".format(estimate.days),
                        "%.1f".format(estimate.installHoursPerDay)
                    ),
                    modifier = Modifier.padding(12.dp),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onErrorContainer
                )
            }
        }
        Text(
            stringResource(R.string.jd_duration_basis),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        if (canSetDuration) {
            OutlinedButton(
                onClick = {
                    viewModel.update { j -> j.copy(estimatedDurationHours = estimate.totalHours) }
                },
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(stringResource(R.string.jd_use_calculated, "%.1f".format(estimate.totalHours)))
            }
        }
    } else {
        Text(
            stringResource(R.string.jd_draw_to_estimate_duration),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }

    // Once time has been clocked, show planned against actual so the estimate
    // improves with each job instead of staying a guess.
    val loggedHours = timeEntries.filter { !it.isRunning }.sumOf { it.hours }
    if (loggedHours > 0.0) {
        val planned = if (job.estimatedDurationHours > 0) job.estimatedDurationHours else estimate.totalHours
        val diff = loggedHours - planned
        Text(
            stringResource(R.string.jd_actually_took, "%.1f".format(loggedHours)) +
                if (planned > 0) " — " + (
                    if (diff > 0) stringResource(R.string.jd_over_estimate, "%.1f".format(diff))
                    else stringResource(R.string.jd_under_estimate, "%.1f".format(-diff))
                ) else "",
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.Medium,
            color = if (diff > 0) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary
        )
    }

    val scheduledDate = job.scheduledDate
    if (scheduledDate != null) {
        val calendarTitle = stringResource(
            R.string.jd_calendar_title,
            job.customerName.ifBlank { stringResource(R.string.jd_customer_fallback) }
        )
        OutlinedButton(
            onClick = {
                IntentHelpers.addToCalendar(
                    context = context,
                    title = calendarTitle,
                    description = if (showNotes) job.notes else "",
                    location = job.address,
                    startMillis = com.fenceestimator.app.estimate.JobSchedule.calendarStart(scheduledDate),
                    durationHours = job.estimatedDurationHours
                )
            },
            modifier = Modifier.fillMaxWidth()
        ) {
            Icon(Icons.Filled.CalendarMonth, contentDescription = null)
            Text("  " + stringResource(R.string.jd_add_to_calendar))
        }
    }
}


/**
 * Who leads the job. Shown to everyone, changeable only with
 * SCHEDULE_AND_ASSIGN ([editable]): the jobs table's guard refuses anyone
 * else a new assignee, and crew_save_job strips it, so a pick made on a phone
 * without it changed that phone alone. Everyone else gets the name as plain
 * text -- a greyed-out dropdown still reads as something to try.
 *
 * @param flagNoLogin say so when the lead's crew record has no app login.
 *   Only a SEE_PAY phone knows (Employee.profileId comes down with pay), and
 *   only once the server scopes crew to their jobs is it true that such a
 *   person cannot see the job on any phone.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun CrewFields(
    job: Job,
    employees: List<Employee>,
    editable: Boolean,
    flagNoLogin: Boolean,
    viewModel: JobDetailViewModel
) {
    var expanded by remember { mutableStateOf(false) }
    val selected = employees.firstOrNull { it.id == job.assignedEmployeeId }
    val noLoginNote: @Composable () -> Unit = {
        if (flagNoLogin && selected != null && selected.profileId.isBlank()) {
            Text(
                stringResource(R.string.job_crew_no_login, selected.name.ifBlank { stringResource(R.string.jd_unnamed) }),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error
            )
        }
    }

    if (!editable) {
        ReadOnlyField(stringResource(R.string.jd_assigned_crew), selected?.name ?: stringResource(R.string.jd_unassigned))
        noLoginNote()
        return
    }

    ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
        OutlinedTextField(
            value = selected?.name ?: stringResource(R.string.jd_unassigned), onValueChange = {}, readOnly = true,
            label = { Text(stringResource(R.string.jd_assigned_crew)) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
            modifier = Modifier.fillMaxWidth().menuAnchor()
        )
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            DropdownMenuItem(
                text = { Text(stringResource(R.string.jd_unassigned)) },
                onClick = { viewModel.update { j -> j.copy(assignedEmployeeId = null) }; expanded = false }
            )
            employees.forEach { e ->
                DropdownMenuItem(
                    text = { Text(e.name.ifBlank { stringResource(R.string.jd_unnamed) } + if (e.role.isNotBlank()) " · ${e.role}" else "") },
                    onClick = { viewModel.update { j -> j.copy(assignedEmployeeId = e.id) }; expanded = false }
                )
            }
            if (employees.isEmpty()) {
                DropdownMenuItem(text = { Text(stringResource(R.string.jd_no_crew_yet)) }, onClick = { expanded = false })
            }
        }
    }
    noLoginNote()
}


/** Read-only without EDIT_JOBS, same reason as [PricingFields]. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun OrderFields(
    job: Job,
    manufacturers: List<Manufacturer>,
    profile: BusinessProfile,
    runs: List<FenceRun>,
    editable: Boolean,
    viewModel: JobDetailViewModel
) {
    val context = LocalContext.current
    var expanded by remember { mutableStateOf(false) }
    val selected = manufacturers.firstOrNull { it.id == job.preferredManufacturerId }
        ?: manufacturers.firstOrNull { it.id == profile.preferredManufacturerId }

    if (!editable) {
        ReadOnlyField(stringResource(R.string.jd_order_from), selected?.name ?: stringResource(R.string.jd_no_manufacturer))
    } else {
        ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
            OutlinedTextField(
                value = selected?.name ?: stringResource(R.string.jd_no_manufacturer), onValueChange = {}, readOnly = true,
                label = { Text(stringResource(R.string.jd_order_from)) },
                trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
                modifier = Modifier.fillMaxWidth().menuAnchor()
            )
            DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                manufacturers.forEach { m ->
                    DropdownMenuItem(text = { Text(m.name) }, onClick = { viewModel.update { j -> j.copy(preferredManufacturerId = m.id) }; expanded = false })
                }
            }
        }
    }
    if (selected?.hours?.isNotBlank() == true || selected?.address?.isNotBlank() == true) {
        Text(
            listOfNotNull(selected.address.takeIf { it.isNotBlank() }, selected.hours.takeIf { it.isNotBlank() }).joinToString(" · "),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
    val order by viewModel.supplierOrder.collectAsState()
    val building = runs.filterNot { it.isTeardown }
    val note = when {
        building.isEmpty() && order.lines.isEmpty() -> null
        order.lines.isEmpty() -> stringResource(R.string.jd_order_no_materials)
        order.missing.isNotEmpty() -> stringResource(R.string.jd_order_missing, order.missing.joinToString(", ") { it.ifBlank { "?" } })
        else -> null
    }
    if (note != null) Text(note, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
    val askPrice = stringResource(R.string.jd_order_ask_price)
    val orderSubject = stringResource(
        R.string.jd_order_subject,
        job.customerName.ifBlank { stringResource(R.string.jd_customer_fallback) },
        job.address
    )
    // The order, composed and waiting to be read over. Null until the button
    // is pressed; the press itself sends nothing.
    var orderLetter by remember { mutableStateOf<String?>(null) }
    // One letter for both ways of sending it, written when a button is pressed.
    val composeOrder: () -> String = {
        // No materials worked out: the fences themselves, with their size.
        val what = order.lines.ifEmpty {
            building.map {
                val feet = TemplateFiller.feetWord(com.fenceestimator.app.estimate.EstimateEngine.linearFeet(job, listOf(it)))
                val ft = context.getString(R.string.word_ft)
                val high = TemplateFiller.feetWord(it.shownHeightFt)
                "- " + listOf(
                    it.label, context.getString(it.fenceType.labelRes()), it.colorOrFinish,
                    if (feet.isEmpty()) "" else "$feet $ft",
                    if (high.isEmpty()) "" else context.getString(R.string.jd_order_high, high)
                ).filter { part -> part.isNotBlank() }.distinct().joinToString(", ")
            }
        }
        TemplateFiller.fillOrderTemplate(
            template = BusinessProfile.orderTemplateFor(profile.orderEmailTemplate, job.isWon),
            customerName = job.customerName,
            address = job.address,
            lineItems = what.joinToString("\n"),
            total = askPrice,
            businessName = profile.businessName
        )
    }
    Button(
        onClick = { orderLetter = composeOrder() },
        enabled = selected != null,
        modifier = Modifier.fillMaxWidth()
    ) {
        Text(if (selected == null) stringResource(R.string.jd_add_manufacturer_first) else stringResource(R.string.jd_email_order_to, selected.name))
    }
    // BY TEXT TOO: many yards take orders on the counter's mobile. The same
    // letter opens as a draft in the phone's own texting app, to the number
    // saved for the supplier; the person reads it there and sends it, so
    // nothing leaves without a look. Only for a supplier with a number that
    // can be dialled: no button is better than a draft to nobody.
    if (selected != null && canTextOrderTo(selected.phone)) {
        val textFailed = stringResource(R.string.jd_text_order_failed)
        OutlinedButton(
            onClick = {
                if (!IntentHelpers.openSmsDraft(context, selected.phone, composeOrder())) {
                    android.widget.Toast.makeText(context, textFailed, android.widget.Toast.LENGTH_LONG).show()
                }
            },
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
        ) {
            Text(stringResource(R.string.jd_text_order_to, selected.name))
        }
    }
    // SENT BY FENCEFLOW, from the company's own address, so the supplier's
    // reply and their order confirmation come back to the business rather
    // than to whichever phone placed the order.
    orderLetter?.let { composed ->
        MailReviewDialog(
            title = stringResource(R.string.mail_send_title_order),
            to = selected?.email.orEmpty(),
            subject = orderSubject,
            initialBody = composed,
            jobSyncId = job.syncId,
            onDismiss = { orderLetter = null },
            // Nothing on the job records a material order, so there is
            // nothing to stamp -- only the dialog to close, back onto the
            // job screen it opened from.
            onSent = { orderLetter = null }
        )
    }
}


/**
 * HOA and permit paperwork. Read-only without EDIT_JOBS, for the same reason
 * as [CustomerFields]: none of these columns is on crew_save_job's allowlist,
 * and a crew phone's older copy used to blank the office's HOA name and permit
 * number whenever it pushed (10b0407f, rolled-back probe diag/c10.sql). The
 * HOA email is the customer's HOA contact, so it follows SEE_CUSTOMER_CONTACT.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun HoaFields(job: Job, runs: List<FenceRun>, profile: BusinessProfile, editable: Boolean, viewModel: JobDetailViewModel) {
    if (!editable) {
        val session by currentApp().session.state.collectAsState()
        ReadOnlyField(stringResource(R.string.jd_hoa_name), job.hoaName)
        if (session.canSeeCustomerContact) ReadOnlyField(stringResource(R.string.jd_hoa_email), job.hoaEmail)
        ReadOnlyField(stringResource(R.string.jd_hoa_status), job.hoaApprovalStatus.label())
        ReadOnlyField(stringResource(R.string.jd_permit_number), job.permitNumber)
        ReadOnlyField(stringResource(R.string.jd_permit_status), job.permitStatus.label())
        return
    }
    val context = LocalContext.current
    DraftTextField(stableKey = job.id, initialValue = job.hoaName, label = stringResource(R.string.jd_hoa_name), modifier = Modifier.fillMaxWidth()) {
        viewModel.update { j -> j.copy(hoaName = it) }
    }
    DraftTextField(stableKey = job.id, initialValue = job.hoaEmail, label = stringResource(R.string.jd_hoa_email), keyboardType = KeyboardType.Email, modifier = Modifier.fillMaxWidth()) {
        viewModel.update { j -> j.copy(hoaEmail = it) }
    }
    var hoaExpanded by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(expanded = hoaExpanded, onExpandedChange = { hoaExpanded = it }) {
        OutlinedTextField(
            value = job.hoaApprovalStatus.label(), onValueChange = {}, readOnly = true,
            label = { Text(stringResource(R.string.jd_hoa_status)) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = hoaExpanded) },
            modifier = Modifier.fillMaxWidth().menuAnchor()
        )
        DropdownMenu(expanded = hoaExpanded, onDismissRequest = { hoaExpanded = false }) {
            HoaApprovalStatus.values().forEach { status ->
                DropdownMenuItem(
                    text = { Text(status.label()) },
                    onClick = { viewModel.update { j -> j.copy(hoaApprovalStatus = status) }; hoaExpanded = false }
                )
            }
        }
    }
    val hoaSubject = stringResource(R.string.jd_hoa_subject, job.address)
    Button(
        onClick = {
            /* EVERY SIDE, not the first one.
               This read runs.firstOrNull() and named that side's height, type
               and colour. A job with a 6 ft back fence and a 4 ft side fence
               told the association 6 ft; three vinyl sides and one wood side
               told them vinyl. The letter is what the association approves
               against, so what it leaves out is what comes back as a
               violation. Already wrong for any multi-side job, and now the
               normal case: splitting a side for a different height is exactly
               how a job comes to have two.

               Teardown runs are left out -- the association approves the fence
               going in, and the old one coming out has no height to state. */
            val building = runs.filter { !it.isTeardown }.ifEmpty { runs }
            val body = TemplateFiller.fillHoaTemplate(
                template = profile.hoaEmailTemplate,
                address = job.address,
                fenceType = TemplateFiller.phrase(
                    building.map { context.getString(it.fenceType.labelRes()) },
                    context.getString(R.string.word_and),
                ),
                height = TemplateFiller.heightPhrase(
                    building.map { it.shownHeightFt },
                    context.getString(R.string.word_and),
                    context.getString(R.string.word_ft),
                ),
                material = TemplateFiller.phrase(
                    building.map { it.colorOrFinish },
                    context.getString(R.string.word_and),
                ),
                businessName = profile.businessName,
                phone = profile.phone
            )
            IntentHelpers.openEmailDraft(context, job.hoaEmail, hoaSubject, body)
            viewModel.update { j -> if (j.hoaApprovalStatus == HoaApprovalStatus.NOT_REQUIRED) j.copy(hoaApprovalStatus = HoaApprovalStatus.PENDING) else j }
        },
        enabled = job.hoaEmail.isNotBlank(),
        modifier = Modifier.fillMaxWidth()
    ) {
        Text(stringResource(R.string.jd_open_hoa_in_email_app))
    }

    // THE OTHER CHOICE: FenceFlowApp sends it.
    //
    // March, 6 Nov 2026: "when I do the HOA, it pulls up my gmail... Also I
    // want to have the choice to either open the app or send the email, just
    // incase customer already have their own email they want to send it with."
    //
    // The button above hands the letter to whatever mail app the phone has, so
    // it leaves a personal address and the association's reply lands there.
    // This one asks the server to send the same packet from the company's own
    // address with reply-to the company inbox, so the reply comes back
    // somewhere the business can see it. Both are kept, because a customer who
    // wants to send it themselves is the case he named.
    //
    // THE ADDRESS IS SHOWN BEFORE AND AFTER. Before, under the buttons, so
    // nobody sends a letter to an address they have not read; after, from what
    // the SERVER reports it used, never from what this screen assumed.
    //
    // THE CUSTOMER'S COPY goes through the same window and the same call
    // (recipient CUSTOMER, hoa-letter's default and the office's first button):
    // the owner asked for the association's wording to reach the customer's
    // email so they can send it on themselves. One letter at a time, whichever
    // address it is for; HoaLetterSend holds the rules.
    val hoaSession by currentApp().session.state.collectAsState()
    // The send itself lives in the view model (HoaLetterSender): this card is a
    // LazyColumn item, and a scope of its own died when it scrolled away.
    val hoaState by viewModel.hoaLetter.state.collectAsState()
    val hoaSendingTo = hoaState.sendingTo
    val hoaSending = hoaSendingTo != null
    val hoaResult: String? = hoaState.done?.let { d ->
        when (val r = d.result) {
            is HoaLetterApi.Result.Sent -> {
                val toCustomer = d.recipient == HoaLetterApi.Recipient.CUSTOMER
                val line = stringResource(
                    if (toCustomer) R.string.hoa_cust_sent else R.string.jd_hoa_sent_to,
                    HoaLetterSend.sentTo(d.shown, r.to)
                )
                if (HoaLetterSend.wentElsewhere(d.shown, r.to))
                    line + " " + stringResource(R.string.hoa_sent_elsewhere, d.shown)
                else line
            }
            is HoaLetterApi.Result.Failed -> r.message
        }
    }
    // IT ASKS FIRST, like every other letter FenceFlow sends from this app.
    // This button used to send on the tap -- which was the one shape the
    // mail-app handoff never had, because the draft was the review. There is
    // no body to edit here: hoa-letter composes the packet and attaches the
    // drawing, so what this step can honestly show is the address, what goes
    // with it, and a Send that has to be pressed.
    var hoaConfirming by remember { mutableStateOf<HoaLetterApi.Recipient?>(null) }
    hoaConfirming?.let { who ->
        val toCustomer = who == HoaLetterApi.Recipient.CUSTOMER
        val shown = (if (toCustomer) job.email else job.hoaEmail).trim()
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { hoaConfirming = null },
            title = { Text(stringResource(if (toCustomer) R.string.hoa_cust_title else R.string.mail_send_title_hoa)) },
            text = { Text(stringResource(if (toCustomer) R.string.hoa_cust_confirm else R.string.mail_send_hoa_confirm, shown)) },
            confirmButton = {
                Button(onClick = {
                    hoaConfirming = null
                    viewModel.sendHoaLetter(job.syncId, who, shown)
                }) { Text(stringResource(R.string.mail_send_send)) }
            },
            dismissButton = {
                OutlinedButton(onClick = { hoaConfirming = null }) {
                    Text(stringResource(R.string.mail_send_cancel))
                }
            }
        )
    }
    OutlinedButton(
        onClick = { hoaConfirming = HoaLetterApi.Recipient.HOA },
        enabled = job.hoaEmail.isNotBlank() && !hoaSending,
        modifier = Modifier.fillMaxWidth()
    ) {
        Text(
            if (hoaSendingTo == HoaLetterApi.Recipient.HOA) stringResource(R.string.jd_hoa_sending)
            else stringResource(R.string.jd_send_hoa_from_fenceflow)
        )
    }
    if (job.hoaEmail.isNotBlank()) {
        Text(
            stringResource(R.string.jd_hoa_goes_to, job.hoaEmail),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
    when (HoaLetterSend.customerButton(job.email, hoaSession.canSeeCustomerContact)) {
        HoaLetterSend.CustomerButton.HIDDEN -> Unit
        HoaLetterSend.CustomerButton.NO_ADDRESS -> Text(
            stringResource(R.string.hoa_cust_no_email),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        HoaLetterSend.CustomerButton.READY -> {
            OutlinedButton(
                onClick = { hoaConfirming = HoaLetterApi.Recipient.CUSTOMER },
                enabled = !hoaSending,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    if (hoaSendingTo == HoaLetterApi.Recipient.CUSTOMER) stringResource(R.string.jd_hoa_sending)
                    else stringResource(R.string.hoa_cust_button)
                )
            }
            Text(
                stringResource(R.string.hoa_cust_hint),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
    hoaResult?.let { said ->
        Text(said, style = MaterialTheme.typography.bodySmall)
    }

    androidx.compose.foundation.layout.Spacer(Modifier.height(4.dp))
    Text(stringResource(R.string.jd_permit), style = MaterialTheme.typography.titleSmall)
    DraftTextField(stableKey = job.id, initialValue = job.permitNumber, label = stringResource(R.string.jd_permit_number), modifier = Modifier.fillMaxWidth()) {
        viewModel.update { j -> j.copy(permitNumber = it) }
    }
    var permitExpanded by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(expanded = permitExpanded, onExpandedChange = { permitExpanded = it }) {
        OutlinedTextField(
            value = job.permitStatus.label(), onValueChange = {}, readOnly = true,
            label = { Text(stringResource(R.string.jd_permit_status)) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = permitExpanded) },
            modifier = Modifier.fillMaxWidth().menuAnchor()
        )
        DropdownMenu(expanded = permitExpanded, onDismissRequest = { permitExpanded = false }) {
            PermitStatus.values().forEach { status ->
                DropdownMenuItem(
                    text = { Text(status.label()) },
                    onClick = { viewModel.update { j -> j.copy(permitStatus = status) }; permitExpanded = false }
                )
            }
        }
    }
}


@Composable
internal fun PunchListSection(items: List<PunchListItem>, canDelete: Boolean, editable: Boolean, viewModel: JobDetailViewModel) {
    var newItemText by remember { mutableStateOf("") }
    // The X used to delete a punch list item with one tap. Asked first now,
    // like every other record in this job -- and it can be brought back from
    // Deleted Items, so said here rather than left to guess.
    var deletingItem by remember { mutableStateOf<PunchListItem?>(null) }

    if (items.isEmpty()) {
        Text(
            stringResource(R.string.jd_no_punch_items),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    } else {
        items.forEach { item ->
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                // Ticking one resolved is an action with nothing to show
                // read-only, so the box that would DO it comes off for the
                // guest demo -- the resolved/open state stays visible either
                // way, through the icon here and the text style below.
                if (editable) {
                    Checkbox(checked = item.resolved, onCheckedChange = { viewModel.togglePunchListItem(item) })
                } else {
                    Icon(
                        if (item.resolved) Icons.Filled.CheckCircle else Icons.Filled.RadioButtonUnchecked,
                        contentDescription = null,
                        modifier = Modifier.padding(12.dp),
                        tint = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Text(
                    item.description,
                    modifier = Modifier.weight(1f),
                    style = if (item.resolved) MaterialTheme.typography.bodyMedium.copy(color = MaterialTheme.colorScheme.onSurfaceVariant) else MaterialTheme.typography.bodyMedium
                )
                if (canDelete) {
                    IconButton(onClick = { deletingItem = item }) {
                        Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.jd_remove_item))
                    }
                }
            }
        }
    }
    if (editable) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = newItemText, onValueChange = { newItemText = it },
                label = { Text(stringResource(R.string.jd_new_callback_item)) }, modifier = Modifier.weight(1f)
            )
            Button(onClick = {
                if (newItemText.isNotBlank()) {
                    viewModel.addPunchListItem(newItemText)
                    newItemText = ""
                }
            }) { Text(stringResource(R.string.action_add)) }
        }
    }

    deletingItem?.let { item ->
        AlertDialog(
            onDismissRequest = { deletingItem = null },
            title = { Text(stringResource(R.string.jd_delete_punch_item_title)) },
            text = { Text(stringResource(R.string.jd_delete_punch_item_body, item.description)) },
            confirmButton = {
                Button(onClick = { viewModel.deletePunchListItem(item); deletingItem = null }) {
                    Text(stringResource(R.string.action_delete))
                }
            },
            dismissButton = {
                OutlinedButton(onClick = { deletingItem = null }) { Text(stringResource(R.string.action_cancel)) }
            }
        )
    }
}


@Composable
internal fun PhotosSection(photos: List<JobPhoto>, canDelete: Boolean, editable: Boolean, viewModel: JobDetailViewModel) {
    val context = LocalContext.current
    // Saveable: turning the phone in the camera rebuilds this screen, and the
    // photo came back to nowhere.
    var pendingKind by rememberSaveable { mutableStateOf(PhotoKind.BEFORE) }
    var pendingPath by rememberSaveable { mutableStateOf<String?>(null) }
    // Which photo is open full screen, or null. Held as the PHOTO and not an
    // index: an index into the grouped strips is not an index into the viewer's
    // own order, and PhotoViewerOrder.indexOf is what reconciles the two.
    var viewing by remember { mutableStateOf<JobPhoto?>(null) }

    // Declared here rather than at the end of the section: a Dialog renders in
    // its own window, so where it sits in the composition does not decide where
    // it appears, and keeping it beside the state it reads is easier to follow.
    viewing?.let { open ->
        val ordered = remember(photos) {
            com.fenceestimator.app.ui.components.PhotoViewerOrder.sorted(photos)
        }
        com.fenceestimator.app.ui.components.PhotoViewer(
            photos = ordered,
            startAt = com.fenceestimator.app.ui.components.PhotoViewerOrder.indexOf(photos, open),
            onClose = { viewing = null }
        )
    }
    // The remove target on a photo was just enlarged to 44dp for a gloved
    // hand, which makes it easier to hit BY ACCIDENT too, so it is still
    // asked first.
    //
    // What it does changed with the photo sync: Repository.deletePhoto now
    // STAMPS the row (JobPhoto.deletedAt) instead of removing it, because a
    // removed row would be put straight back by the next pull from the cloud
    // copy. So the photo comes off the job on every device, the file stays on
    // this phone, and any email already sent still has it. The dialog says
    // that rather than the old "gone for good", which stopped being true.
    var deletingPhoto by remember { mutableStateOf<JobPhoto?>(null) }

    val cameraLauncher = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { success ->
        if (success) pendingPath?.let { viewModel.addPhoto(pendingKind, it) }
        pendingPath = null
    }
    val unreadable = stringResource(R.string.survey_import_failed)
    val galleryLauncher = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) viewModel.addPhotoFrom(context.applicationContext, pendingKind, uri) {
            android.widget.Toast.makeText(context, unreadable, android.widget.Toast.LENGTH_LONG).show()
        }
    }

    PhotoKind.values().forEach { kind ->
        Text(kind.label(), style = MaterialTheme.typography.titleMedium)
        // Neither button asked about a permission at all before this, and
        // addPhoto() on the view model had no guard either -- the one place
        // in this whole wave where a guest's tap actually wrote a row against
        // a sample job rather than being refused behind a hidden control.
        // Hidden rather than disabled, the same convention the delete target
        // below and every other add control on this screen follows: existing
        // photos stay visible to look at, only the way to add more is gone.
        if (editable) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = {
                    pendingKind = kind
                    val target = PhotoFiles.newTarget(context, "photos")
                    pendingPath = target.absolutePath
                    cameraLauncher.launch(target.uri)
                }) {
                    Icon(Icons.Filled.CameraAlt, contentDescription = null)
                    Text(" " + stringResource(R.string.jd_camera))
                }
                OutlinedButton(onClick = {
                    pendingKind = kind
                    galleryLauncher.launch(androidx.activity.result.PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                }) {
                    Icon(Icons.Filled.PhotoLibrary, contentDescription = null)
                    Text(" " + stringResource(R.string.jd_gallery))
                }
            }
        }
        val kindPhotos = photos.filter { it.kind == kind }
        if (kindPhotos.isNotEmpty()) {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(kindPhotos, key = { it.id }) { photo ->
                    Box {
                        /* A ROW CAN ARRIVE BEFORE ITS FILE.
                           That is how the photo sync works: the row comes down
                           with the job, and JobFileUploader.downloadMissing()
                           fetches the picture on a later pass. Until it does,
                           filePath is blank -- and AsyncImage("") draws an
                           empty square, which reads as a photo that failed
                           rather than one still coming. Only the blank case is
                           checked, deliberately: stat()ing every path would be
                           disk I/O inside composition for a case that resolves
                           itself. */
                        if (photo.filePath.isBlank()) {
                            Box(
                                modifier = Modifier
                                    .size(90.dp)
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(MaterialTheme.colorScheme.surfaceVariant),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    stringResource(R.string.jd_photo_on_its_way),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.padding(horizontal = 6.dp)
                                )
                            }
                        } else {
                            AsyncImage(
                                model = photo.filePath,
                                contentDescription = null,
                                contentScale = ContentScale.Crop,
                                // TAP TO OPEN IT. A 90dp thumbnail is no use
                                // for the thing these are for -- standing with
                                // a customer and showing the before against the
                                // after.
                                modifier = Modifier
                                    .size(90.dp)
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable { viewing = photo }
                            )
                        }
                        if (canDelete) {
                            // Was a 24dp target sitting over the top-left of
                            // the photo: too small to hit reliably with a work
                            // glove, and placed where it covered the picture
                            // it was attached to. Now a full 44dp target in
                            // the corner where a remove control belongs, with
                            // the icon itself still small and a dark disc
                            // behind it so it stays visible on a bright photo
                            // of a driveway.
                            Box(
                                modifier = Modifier
                                    .align(Alignment.TopEnd)
                                    .size(44.dp)
                                    .clickable { deletingPhoto = photo },
                                contentAlignment = Alignment.Center
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(26.dp)
                                        .clip(CircleShape)
                                        .background(Color.Black.copy(alpha = 0.55f)),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(
                                        Icons.Filled.Close,
                                        contentDescription = stringResource(R.string.jd_remove_photo),
                                        tint = Color.White,
                                        modifier = Modifier.size(16.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    deletingPhoto?.let { photo ->
        AlertDialog(
            onDismissRequest = { deletingPhoto = null },
            title = { Text(stringResource(R.string.jd_delete_photo_title)) },
            text = { Text(stringResource(R.string.jd_delete_photo_body)) },
            confirmButton = {
                Button(onClick = { viewModel.deletePhoto(photo); deletingPhoto = null }) {
                    Text(stringResource(R.string.action_delete))
                }
            },
            dismissButton = {
                OutlinedButton(onClick = { deletingPhoto = null }) { Text(stringResource(R.string.action_cancel)) }
            }
        )
    }
}
