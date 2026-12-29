package com.fenceestimator.app.ui.crew

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.Directions
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.Send
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import coil.compose.AsyncImage
import com.fenceestimator.app.R
import com.fenceestimator.app.ui.components.EmptyState
import com.fenceestimator.app.data.DefaultJobSteps
import com.fenceestimator.app.data.JobStep
import com.fenceestimator.app.data.JobStepKind
import com.fenceestimator.app.data.PhotoKind
import com.fenceestimator.app.geometry.FenceCodec
import com.fenceestimator.app.geometry.FenceGeometryEngine
import com.fenceestimator.app.ui.components.GenericViewModelFactory
import com.fenceestimator.app.ui.components.IntentHelpers
import com.fenceestimator.app.ui.components.Money
import com.fenceestimator.app.data.crewSeesNotes
import com.fenceestimator.app.data.crewSeesPhone
import com.fenceestimator.app.data.crewSeesWalkthrough
import com.fenceestimator.app.ui.components.PhotoFiles
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.components.label
import com.fenceestimator.app.ui.components.resolve
import com.fenceestimator.app.ui.theme.Radius
import com.fenceestimator.app.ui.theme.Space
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CrewJobScreen(
    jobId: Long,
    onBack: () -> Unit,
    onOpenSurvey: (Long) -> Unit,
    /** "Request access", offered on a job this person was taken off (see [kept] below). */
    onOpenRequestAccess: () -> Unit = {},
    /** This job's chat, by the job's sync id. */
    onOpenChat: (String) -> Unit = {}
) {
    val app = currentApp()
    val context = LocalContext.current
    val viewModel: CrewJobViewModel = viewModel(
        key = "crew_$jobId",
        factory = GenericViewModelFactory {
            CrewJobViewModel(
                app.repository, jobId, app.session,
                seePlace = { PhoneLocation.punch(app, app.settingsStore.profile.first().clockLocationEnabled) }
            ) { who ->
                com.fenceestimator.app.cloud.LiveClocks.elsewhere(app, app.repository, who)
            }
        }
    )
    val snackbarHostState = remember { androidx.compose.material3.SnackbarHostState() }
    // Location at clock in (ClockLocation): with the company recording it, the
    // first punch on this phone says what is recorded, then Android asks.
    // Every punch after that goes straight through.
    var pendingPunch by remember { mutableStateOf<(() -> Unit)?>(null) }
    var explainPunch by remember { mutableStateOf(false) }
    val askLocation = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        pendingPunch?.invoke()
        pendingPunch = null
    }
    val companyRecordsPlace by remember { app.settingsStore.profile.map { it.clockLocationEnabled } }
        .collectAsState(initial = null)
    val locationAsks = ClockLocation.shouldAsk(companyRecordsPlace, com.fenceestimator.app.cloud.CLOCK_LOCATION_COLUMNS_LIVE)
    fun punch(asks: Boolean = locationAsks, action: () -> Unit) {
        when (ClockLocation.beforePunch(asks, PhoneLocation.granted(context), PhoneLocation.askedBefore(context))) {
            ClockLocation.BeforePunch.PUNCH -> action()
            ClockLocation.BeforePunch.EXPLAIN_THEN_ASK -> {
                pendingPunch = action
                explainPunch = true
            }
        }
    }
    if (explainPunch) {
        androidx.compose.material3.AlertDialog(
            onDismissRequest = {
                explainPunch = false
                PhoneLocation.markAsked(context)
                pendingPunch?.invoke()
                pendingPunch = null
            },
            title = { Text(stringResource(R.string.clock_loc_notice_title)) },
            text = { Text(stringResource(R.string.clock_loc_notice)) },
            confirmButton = {
                TextButton(onClick = {
                    explainPunch = false
                    PhoneLocation.markAsked(context)
                    askLocation.launch(PhoneLocation.PERMISSIONS)
                }) { Text(stringResource(R.string.clock_loc_notice_ok)) }
            },
            dismissButton = {
                TextButton(onClick = {
                    explainPunch = false
                    PhoneLocation.markAsked(context)
                    pendingPunch?.invoke()
                    pendingPunch = null
                }) { Text(stringResource(R.string.clock_loc_notice_skip)) }
            }
        )
    }
    // Home's Today card pressed Clock in for this job: followed once, here,
    // by the one clock-in this screen has (CrewToday.arrival decides).
    LaunchedEffect(jobId) {
        if (CrewToday.clockInRequested.value == jobId) {
            CrewToday.clockInRequested.value = null
            // Read, not the collected value, which is still its first null here.
            val asks = ClockLocation.shouldAsk(
                app.settingsStore.profile.first().clockLocationEnabled,
                com.fenceestimator.app.cloud.CLOCK_LOCATION_COLUMNS_LIVE
            )
            punch(asks) { viewModel.clockInOnArrival() }
        }
    }
    LaunchedEffect(Unit) {
        viewModel.message.collect {
            snackbarHostState.showSnackbar(it.resolve(context))
        }
    }
    /* Superseded 6 Nov 2026 -- see the block below, which now reads the
       person's own crew record. This comment described the crew/not-crew role
       split and the per-phone Settings switch, and is kept only so a reader of
       the git history can see what it replaced. */
    val sessionNow by app.session.state.collectAsState()
    /* WHO IS OFFERED THE CLOCK, as of 6 Nov 2026: whoever their own crew
       record says may, and everyone when there is no record to say otherwise.
       March: "The Clock in part should be for everyone, never mind just the
       owner", and then, asked whether the switch should be per person or
       company-wide: "person".
       What this replaces: `viewerIsCrew || ownerClockIn`. The first half split
       the crew from everybody else by ROLE -- the thing he said he did not
       want -- and the second was a DataStore switch, so per PHONE rather than
       per person, which says nothing about who may clock in on a shared
       handset.
       NO RECORD MEANS YES, not no. An owner with no crew record is the state
       every single-person business is in, and refusing them the clock on a
       missing row would take the feature away from exactly the people it was
       just opened for. The identity question is separate and already answered
       elsewhere: ClockInIdentity.resolve decides WHOSE shift it is, and says
       on screen when it had to fall back to the job's assigned employee. */
    /* COLLECTED, not read off the flow.
       `viewModel.employees.value` inside composition reads the flow once and
       never recomposes when it changes (lint: StateFlowValueCalledInComposition)
       -- and this one starts EMPTY and fills a moment later from Room. So the
       clock-in offer was decided on an empty list, which is the "no record
       means yes" case below, and then never revisited when the person's real
       crew record arrived to say otherwise. The rule above was right; the
       screen never got to apply it to anything but the first frame. */
    val employeesNow by viewModel.employees.collectAsState()
    val meClockIn = com.fenceestimator.app.cloud.ClockInIdentity.canClockIn(
        employees = employeesNow,
        signedInProfileId = com.fenceestimator.app.cloud.SupabaseModule.currentUserId(),
        signedInEmail = sessionNow.email
    )
    val offerClock = meClockIn

    val job by viewModel.job.collectAsState()
    val runs by viewModel.runs.collectAsState()
    val steps by viewModel.steps.collectAsState()
    val photos by viewModel.photos.collectAsState()
    val topBar: @Composable () -> Unit = {
        TopAppBar(
            title = { Text(stringResource(R.string.crew_job_number, jobId)) },
            navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, contentDescription = stringResource(R.string.action_back)) } },
            actions = {
                // Not on a job this person was taken off: the chat went with it.
                job?.takeIf { it.accessEndedAt == null }?.let { j ->
                    com.fenceestimator.app.ui.chat.ChatButton(j.syncId) { onOpenChat(j.syncId) }
                }
            }
        )
    }
    // Same job used to reach this screen (`job ?: return`) whether it was
    // still loading or genuinely not on this phone -- a bare back arrow
    // either way. Waits for the local database to answer before deciding.
    if (job == null) {
        val loadTimedOut = com.fenceestimator.app.ui.components.rememberLoadTimedOut()
        Scaffold(topBar = topBar) { padding ->
            com.fenceestimator.app.ui.components.LoadingOrMissing(
                stillLoading = !loadTimedOut,
                notFoundText = stringResource(R.string.misc_crew_job_not_on_phone),
                modifier = Modifier.padding(padding)
            )
        }
        return
    }
    val currentJob = job!!
    // The guest demo: look at a real crew screen, change nothing on it.
    // Gated on the demo predicate itself, never a permission -- crew's own
    // permission (RECORD_FIELD_WORK) is untouched by this, so a signed-in
    // crew member, who is never guestDemo, renders exactly as before.
    val session by app.session.state.collectAsState()
    val editable = !session.isGuestDemo
    // Kept on this phone after its person was taken off it (Job.accessEndedAt):
    // it opens here from "Kept on this phone" so a running shift can be
    // clocked out, and nothing on it may pretend the job can still be worked.
    // The server refuses a stage move on it (42501, "This job is not assigned
    // to you."), and ticks, photos, a sign-off or "complete" made here would
    // sit unsent until access came back -- so those are not offered, and the
    // way back in is: ask.
    val kept = currentJob.accessEndedAt != null
    val documents = com.fenceestimator.app.ui.jobs.rememberJobDocuments(currentJob.syncId)
    val scope by com.fenceestimator.app.cloud.JobAccess.scope.collectAsState()
    // Only a linked, scoped login can ask -- the same rule as the job list's
    // "Other jobs -- request access" row (scopedHome).
    val mayAskForAccess = (scope as? com.fenceestimator.app.cloud.JobScope.Scoped)?.linked == true

    // Saveable: turning the phone in the camera rebuilds this screen, and the
    // photo came back to nowhere.
    var pendingKind by rememberSaveable { mutableStateOf(PhotoKind.BEFORE) }
    var pendingPath by rememberSaveable { mutableStateOf<String?>(null) }
    val cameraLauncher = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { success ->
        if (success) pendingPath?.let { viewModel.addPhoto(pendingKind, it) }
        pendingPath = null
    }

    // The real steps flow stays empty for the whole demo -- init skips the
    // seed write for a guest entirely (CrewJobViewModel) -- so the guest
    // reads the same checklist off guestStepPreview instead: what would have
    // been seeded, computed live, never persisted.
    val effectiveSteps = if (editable) steps else viewModel.guestStepPreview
    val walkthrough = effectiveSteps.filter { it.kind == JobStepKind.WALKTHROUGH }
    val finalWalkthrough = effectiveSteps.filter { it.kind == JobStepKind.FINAL_WALKTHROUGH }
    val install = effectiveSteps.filter { it.kind == JobStepKind.INSTALL }

    // Whether they are finishing tonight or coming back.
    //
    // Estimated hours does not answer that, and it is the question that decides
    // whether the crew start hanging gates at four o clock or pack up clean for
    // tomorrow. Working day comes from the company settings, less breaks --
    // a schedule built on somebody else numbers is a schedule that slips.
    val crewProfile by app.settingsStore.profile.collectAsState(
        initial = com.fenceestimator.app.data.BusinessProfile()
    )
    val dayPlan = com.fenceestimator.app.estimate.JobSchedule.plan(
        job = currentJob,
        workdayHours = (crewProfile.workdayHours - crewProfile.breakHoursPerDay).coerceAtLeast(1.0)
    )

    val otherClocks by viewModel.otherClocks.collectAsState()
    otherClocks.firstOrNull()?.let { asked ->
        val day = com.fenceestimator.app.ui.components.rememberDayText(com.fenceestimator.app.ui.components.DayText.SHORT)
        val since = java.util.Date(asked.since)
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { viewModel.keepOtherClock() },
            title = { Text(stringResource(R.string.crew_other_clock_title)) },
            text = {
                Text(
                    stringResource(
                        if (asked.onAnotherPhone) R.string.crew_other_phone_body else R.string.crew_other_clock_body,
                        asked.name.ifBlank { stringResource(R.string.crew_clock_others_no_name) },
                        asked.jobName.ifBlank { stringResource(R.string.crew_other_clock_another_job) },
                        day.format(since) + "  " +
                            java.text.SimpleDateFormat("h:mm a", java.util.Locale.US).format(since)
                    ),
                    modifier = Modifier.verticalScroll(rememberScrollState())
                )
            },
            confirmButton = {
                Button(onClick = { viewModel.endOtherAndStart() }) {
                    Text(stringResource(
                        if (asked.onAnotherPhone) R.string.crew_other_phone_start else R.string.crew_other_clock_switch
                    ))
                }
            },
            dismissButton = {
                TextButton(onClick = { viewModel.keepOtherClock() }) {
                    Text(stringResource(R.string.action_cancel))
                }
            }
        )
    }

    Scaffold(
        topBar = topBar,
        snackbarHost = {androidx.compose.material3.SnackbarHost(snackbarHostState) }
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxWidth().padding(padding),
            contentPadding = PaddingValues(Space.screen),
            verticalArrangement = Arrangement.spacedBy(Space.section)
        ) {
            // First: this job is no longer theirs (see [kept]), which decides
            // how everything under it reads.
            if (kept) {
                item {
                    Card(
                        Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer)
                    ) {
                        Column(Modifier.padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
                            Text(
                                stringResource(R.string.crew_kept_title),
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onSecondaryContainer
                            )
                            Text(
                                stringResource(R.string.crew_kept_body),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSecondaryContainer
                            )
                            if (mayAskForAccess) {
                                Button(onClick = onOpenRequestAccess, modifier = Modifier.fillMaxWidth()) {
                                    Text(stringResource(R.string.access_request_button))
                                }
                            }
                        }
                    }
                }
            }

            // Above even the locate warning: the drawing changed after the
            // customer approved (docs/REAPPROVAL_RULE.md), so what the crew
            // would be building no longer matches what was agreed to. A crew
            // that builds off a since-changed drawing builds something the
            // customer never signed off on.
            if (com.fenceestimator.app.reapproval.needsReapproval(currentJob.reapprovalRequiredAt)) {
                item {
                    Card(
                        Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)
                    ) {
                        Column(Modifier.padding(Space.card)) {
                            Text(
                                stringResource(R.string.reapproval_do_not_build),
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onErrorContainer
                            )
                        }
                    }
                }
            }

            // First thing on the screen, because it changes how the day is
            // worked. Knowing at eight in the morning that this is day two of
            // three is the difference between pacing the work and finding out
            // at five that the gates are not going on today.
            // Before anything else on the crew's screen.
            //
            // This is the one thing on this page that can cost more than the
            // job is worth, and the crew are the people actually putting holes
            // in the ground -- so it goes above the day plan, not below it.
            // Silent when the ticket is fine: a warning that shows every day
            // is one nobody reads on the day it matters.
            if (com.fenceestimator.app.estimate.LocateTicket.shouldWarnBeforeDigging(currentJob) ||
                com.fenceestimator.app.estimate.LocateTicket.expiringSoon(currentJob)
            ) {
                item {
                    Card(
                        Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(
                            containerColor =
                                if (com.fenceestimator.app.estimate.LocateTicket.stateOf(currentJob) ==
                                    com.fenceestimator.app.estimate.LocateTicket.State.CLEAR
                                ) MaterialTheme.colorScheme.tertiaryContainer
                                else MaterialTheme.colorScheme.errorContainer
                        )
                    ) {
                        Column(Modifier.padding(Space.card)) {
                            Text(
                                stringResource(R.string.misc_crew_before_you_dig),
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold
                            )
                            val locate = com.fenceestimator.app.estimate.LocateTicket.messageRes(currentJob)
                            Text(
                                stringResource(locate.textRes, *locate.args.toTypedArray()),
                                style = MaterialTheme.typography.bodyMedium
                            )
                            if (currentJob.locateNotes.isNotBlank()) {
                                Text(
                                    stringResource(R.string.misc_crew_marked, currentJob.locateNotes),
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                        }
                    }
                }
            }

            item {
                Card(
                    Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(
                        containerColor = if (dayPlan.isFinalDay || dayPlan.totalDays <= 1)
                            MaterialTheme.colorScheme.secondaryContainer
                        else MaterialTheme.colorScheme.tertiaryContainer
                    )
                ) {
                    Column(Modifier.padding(Space.card)) {
                        val planned = dayPlan.crewMessage()
                        Text(
                            stringResource(planned.textRes, *planned.args.toTypedArray()),
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold
                        )
                        if (dayPlan.crewComesBack) {
                            Text(
                                stringResource(R.string.misc_crew_back_tomorrow),
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                    }
                }
            }

            item {
                Card(
                    Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)
                ) {
                    Column(Modifier.padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
                        Text(
                            currentJob.customerName.ifBlank { stringResource(R.string.section_customer) },
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onPrimaryContainer
                        )
                        Text(currentJob.address, color = MaterialTheme.colorScheme.onPrimaryContainer)
                        if (crewProfile.crewSeesPhone && currentJob.phone.isNotBlank()) {
                            Text(currentJob.phone, color = MaterialTheme.colorScheme.onPrimaryContainer)
                        }
                        if (crewProfile.crewSeesPhone && !currentJob.secondPhone.isNullOrBlank()) {
                            Text(
                                stringResource(R.string.field_second_phone) + ": " + currentJob.secondPhone,
                                color = MaterialTheme.colorScheme.onPrimaryContainer
                            )
                        }
                        // Whatever the company hides from its crew, not this: it
                        // is written for the person standing at the gate. Not for
                        // somebody taken off the job: it opens a customer's gate.
                        if (!kept && !currentJob.siteAccess.isNullOrBlank()) {
                            Text(
                                stringResource(R.string.field_site_access),
                                style = MaterialTheme.typography.labelLarge,
                                color = MaterialTheme.colorScheme.onPrimaryContainer,
                                modifier = Modifier.padding(top = Space.sm)
                            )
                            Text(
                                currentJob.siteAccess,
                                style = MaterialTheme.typography.bodyLarge,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onPrimaryContainer
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(Space.sm), modifier = Modifier.padding(top = Space.sm)) {
                            if (currentJob.address.isNotBlank()) {
                                OutlinedButton(onClick = { IntentHelpers.searchNearby(context, currentJob.address) }) {
                                    Icon(Icons.Filled.Directions, contentDescription = null)
                                    Text("  " + stringResource(R.string.crew_directions))
                                }
                            }
                            OutlinedButton(onClick = { onOpenSurvey(jobId) }) {
                                Icon(Icons.Filled.Map, contentDescription = null)
                                Text("  " + stringResource(R.string.crew_fence_plan))
                            }
                        }
                        if (crewProfile.crewSeesNotes && currentJob.notes.isNotBlank()) {
                            Text(
                                stringResource(R.string.field_notes),
                                style = MaterialTheme.typography.labelLarge,
                                color = MaterialTheme.colorScheme.onPrimaryContainer,
                                modifier = Modifier.padding(top = Space.sm)
                            )
                            Text(currentJob.notes, color = MaterialTheme.colorScheme.onPrimaryContainer)
                        }
                        if (crewProfile.crewSeesPhone && currentJob.phone.isNotBlank()) {
                            OutlinedButton(
                                onClick = {
                                    IntentHelpers.openSmsDraft(
                                        context,
                                        currentJob.phone,
                                        context.getString(
                                            R.string.misc_crew_on_my_way_sms,
                                            currentJob.customerName.ifBlank { context.getString(R.string.misc_crew_fallback_there) },
                                            currentJob.address.ifBlank { context.getString(R.string.misc_crew_fallback_your_property) }
                                        )
                                    )
                                },
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Icon(Icons.Filled.Send, contentDescription = null)
                                Text("  " + stringResource(R.string.crew_text_on_my_way))
                            }
                        }
                    }
                }
            }

            // The permit and the plan, from the office: read before the work, so above it.
            if (!kept && documents.worthShowing) {
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
                            Text(stringResource(R.string.job_documents_title), style = MaterialTheme.typography.titleMedium)
                            com.fenceestimator.app.ui.jobs.JobDocumentsList(documents)
                        }
                    }
                }
            }

            item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
                        Text(stringResource(R.string.crew_what_building), style = MaterialTheme.typography.titleMedium)
                        if (runs.isEmpty()) {
                            EmptyState(stringResource(R.string.misc_crew_no_runs))
                        }
                        runs.forEach { run ->
                            val points = FenceCodec.decodePoints(run.pointsEncoded)
                            // Fall back to the grid's fixed scale rather than showing 0 ft.
                            // A crew reading "0 ft of fence" has no idea whether that means
                            // nothing was drawn or the scale was simply never set.
                            val pxPerFt = currentJob.calibrationPixelsPerFoot
                                ?: com.fenceestimator.app.ui.survey.SurveyViewModel.PIXELS_PER_FOOT_GRID
                            val geometry = FenceGeometryEngine.analyze(points, pxPerFt, run.closedLoop)
                            val gates = FenceCodec.decodeGates(run.gatesEncoded)

                            // A run quoted by typing its length has no drawing.
                            // Reporting "nothing drawn" there tells the crew the
                            // job isn't ready when it is.
                            val manual = run.manualLinearFeet
                            val usingManual = manual != null && manual > 0f
                            val feet = if (usingManual) manual!!.toDouble()
                            else geometry.totalLinearFeet.toDouble()
                            val corners = if (usingManual) run.manualCornerCount else geometry.cornerCount

                            Text(run.label.ifBlank { stringResource(R.string.misc_crew_untitled_run) }, fontWeight = FontWeight.Medium)
                            if (feet <= 0.0) {
                                Text(
                                    stringResource(R.string.misc_crew_nothing_measured),
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.error
                                )
                            } else {
                                val feetText = stringResource(R.string.misc_feet_value, "%.0f".format(feet))
                                val tallText = stringResource(
                                    R.string.misc_crew_feet_tall,
                                    com.fenceestimator.app.estimate.displayMeasure(run.shownHeightFt)
                                )
                                val typeText = run.fenceType.label()
                                Text(
                                    buildString {
                                        append(typeText)
                                        append(" · $feetText")
                                        append(" · $tallText")
                                        if (run.colorOrFinish.isNotBlank()) append(" · ${run.colorOrFinish}")
                                    },
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                Text(
                                    stringResource(
                                        R.string.misc_crew_run_details,
                                        corners, gates.size,
                                        com.fenceestimator.app.estimate.displayMeasure(run.postSpacingFt)
                                    ),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }
                }
            }

            item {
                val entries by viewModel.timeEntries.collectAsState()
                val crew by viewModel.employees.collectAsState()
                // observeTimeEntries(jobId) is job-scoped with no employee
                // predicate (see Repository/Daos.kt and CrewPay.forJob's own
                // note on the same query) -- it hands back every shift ever
                // clocked on this job, whoever worked it. A plain crew phone
                // never notices because RLS only ever synced its own rows
                // down, but a foreman or owner phone legitimately holds every
                // colleague's shift, and the render loop below prints no
                // name. Filtering to the viewer's own employee id here, the
                // same way CrewAttentionViewModel resolves it for
                // CrewAttention.build() (self only, never the job's
                // assignment), is what keeps a colleague's unapproved hours
                // from reading as the viewer's own.
                val session by app.session.state.collectAsState()
                // The SAME four arguments CrewJobViewModel.clockIn passes,
                // job assignment included. Resolved with assignedEmployeeId
                // = null instead, this filter answered a different question
                // from the one that decided whose shift was written: on a
                // shared phone whose login has no crew record -- an owner or
                // foreman clocking the crew in, which clockIn still supports
                // through exactly that fallback -- nothing resolved, the list
                // came back empty, and the card showed no hours at all for a
                // shift clocked minutes earlier. The status chips this whole
                // change exists for were unreachable on those phones, and
                // nothing said so.
                val clockedFor = com.fenceestimator.app.cloud.ClockInIdentity.resolve(
                    employees = crew,
                    assignedEmployeeId = currentJob.assignedEmployeeId,
                    signedInProfileId = com.fenceestimator.app.cloud.SupabaseModule.currentUserId(),
                    signedInEmail = session.email
                ) as? com.fenceestimator.app.cloud.ClockInIdentity.Result.Resolved
                // Filtered to that person's shifts. When nobody resolves at
                // all, the whole job-scoped list is shown WITH a note saying
                // why -- an empty history reads as "you logged nothing", which
                // is a wrong answer that looks like an ordinary one.
                val myEntries = clockedFor
                    ?.let { r -> entries.filter { it.employeeId == r.employeeId } }
                    ?: entries
                // Never "your hours" over somebody else's: named when these
                // are the job's assignee rather than the person holding the
                // phone, and called out when they could not be attributed.
                val historyNote = when {
                    clockedFor == null ->
                        stringResource(R.string.misc_crew_shift_history_unattributed)
                    clockedFor.viaJobAssignment -> stringResource(
                        R.string.misc_crew_shift_history_for,
                        crew.firstOrNull { it.id == clockedFor.employeeId }?.name.orEmpty()
                    )
                    else -> null
                }
                // One clock per PERSON. It was one per job, so on a phone passed
                // round the crew the second person could not start, and their
                // Clock Out ended the first one's shift. Everybody else's
                // running shift is listed under the card, by name.
                val myClock = com.fenceestimator.app.cloud.ClockInIdentity.myClock(entries, clockedFor)
                val startingClock by viewModel.startingClock.collectAsState()
                val locating by viewModel.locating.collectAsState()
                if (locationAsks && editable) {
                    // The one plain line: what is recorded and when.
                    Text(
                        stringResource(if (locating) R.string.clock_loc_getting else R.string.clock_loc_line),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(horizontal = 4.dp, vertical = 2.dp)
                    )
                }
                TimeClockCard(
                    running = myClock,
                    starting = clockedFor != null && clockedFor.employeeId in startingClock,
                    myEntries = myEntries,
                    historyNote = historyNote,
                    // A running shift on a kept job still ends here; a new
                    // one does not start on a job this person is off.
                    allowClockIn = !kept,
                    // Separate, because being off a job and not wanting the
                    // button are different facts with different words.
                    offerClockIn = offerClock,
                    editable = editable,
                    onClockIn = { punch { viewModel.clockIn() } },
                    onClockOut = { myClock?.let { punch { viewModel.clockOut(it.id) } } },
                    onStartBreak = { myClock?.let { viewModel.startBreak(it.id) } },
                    onEndBreak = { myClock?.let { viewModel.endBreak(it.id) } },
                    siteLat = currentJob.siteLat,
                    siteLng = currentJob.siteLon,
                    radiusFt = ClockLocation.radiusFt(crewProfile.clockLocationRadiusFt)
                )
                CrewClockCard(
                    running = com.fenceestimator.app.cloud.ClockInIdentity.othersOnTheClock(entries, myClock),
                    nameOf = { id -> crew.firstOrNull { it.id == id }?.name.orEmpty() },
                    // Starting a clock for somebody is a foreman's job; ending
                    // one that runs on this phone is anybody's, as it was.
                    canStart = if (editable && !kept && session.canApproveTime) {
                        com.fenceestimator.app.cloud.ClockInIdentity.canBeClockedIn(crew, entries, clockedFor)
                            .filter { it.id !in startingClock }
                    } else emptyList(),
                    editable = editable,
                    onClockIn = { id -> punch { viewModel.clockInFor(id) } },
                    onClockOut = { id -> punch { viewModel.clockOut(id) } },
                    onStartBreak = { viewModel.startBreak(it) },
                    onEndBreak = { viewModel.endBreak(it) }
                )
                val perFootCrew by viewModel.perFootCrewCount.collectAsState()
                // The signed-in person's own record first: on a shared job the
                // assignee is only one of the people who built it. Falls back
                // to the assignee, as before, when this login has no record.
                // Deliberately still the whole, unfiltered `entries` below --
                // CrewPay.forJob needs every crew member's hours to split a
                // PER_FOOT job's footage, and does its own employeeId
                // filtering for the hourly figure it shows.
                val myProfileId = com.fenceestimator.app.cloud.SupabaseModule.currentUserId()
                val assigned = crew.firstOrNull { !myProfileId.isNullOrBlank() && it.profileId == myProfileId }
                    ?: crew.firstOrNull { it.id == currentJob.assignedEmployeeId }
                if (assigned != null) {
                    // DrawingScale.of, not `calibration ?: 20`. Per-foot pay is
                    // measured off this, and `?: 20` is right only on a 400ft
                    // grid -- on a job drawn at 100ft it would pay a quarter of
                    // the footage actually built. The same rule price-job, the
                    // PDFs and (now) the office all measure by.
                    val pxPerFt = com.fenceestimator.app.estimate.DrawingScale.of(currentJob)
                        ?: com.fenceestimator.app.ui.survey.SurveyViewModel.PIXELS_PER_FOOT_GRID
                    // Their approved shifts on every job: overtime is the
                    // week's, and the other jobs' hours count toward it.
                    val allMyShifts by remember(assigned.id) { viewModel.approvedShiftsOf(assigned.id) }
                        .collectAsState(initial = null)
                    val pay = com.fenceestimator.app.estimate.CrewPay.forJob(
                        assigned, entries, runs, pxPerFt,
                        perFootCrewCount = perFootCrew ?: 1,
                        jobCompleted = currentJob.status == com.fenceestimator.app.data.JobStatus.COMPLETED,
                        overtimeAfterHours = crewProfile.overtimeAfterHours,
                        overtimeMultiplier = crewProfile.overtimeMultiplier,
                        allMyShifts = allMyShifts,
                    )
                    // rateIsUnset is included here on purpose: without it, a
                    // crew member whose approved hours (or built feet) came
                    // to $0.00 only because nobody set their rate saw no card
                    // at all -- the same blank-reads-as-fine failure as
                    // showing a bare "$0.00" would have been, just moved one
                    // level up.
                    val perFootPending = pay.awaitingCompletion && pay.projectedAmount > 0.0
                    if (pay.amount > 0.0 || pay.hoursAwaitingApproval > 0.0 || pay.rateIsUnset || perFootPending) {
                        Card(
                            Modifier.fillMaxWidth().padding(top = Space.section),
                            colors = CardDefaults.cardColors(
                                containerColor = MaterialTheme.colorScheme.secondaryContainer
                            )
                        ) {
                            Column(Modifier.padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
                                Text(stringResource(R.string.crew_your_pay), style = MaterialTheme.typography.titleMedium)
                                if (pay.rateIsUnset) {
                                    // Never $0.00 here. A dollar figure of
                                    // nothing reads as "you earned nothing today,"
                                    // and that is not what a missing rate means.
                                    Text(
                                        stringResource(R.string.misc_crew_rate_not_set),
                                        style = MaterialTheme.typography.headlineSmall,
                                        fontWeight = FontWeight.Bold,
                                        color = MaterialTheme.colorScheme.error
                                    )
                                    Text(
                                        stringResource(R.string.misc_crew_rate_not_set_detail),
                                        style = MaterialTheme.typography.bodySmall
                                    )
                                } else {
                                    Text(
                                        Money.format(if (perFootPending) pay.projectedAmount else pay.amount),
                                        style = MaterialTheme.typography.headlineSmall,
                                        fontWeight = FontWeight.Bold
                                    )
                                    Text(pay.explain(), style = MaterialTheme.typography.bodySmall)
                                    if (perFootPending) {
                                        Text(
                                            stringResource(R.string.crew_per_foot_pending_completion),
                                            style = MaterialTheme.typography.bodySmall,
                                            fontWeight = FontWeight.Medium,
                                            color = MaterialTheme.colorScheme.onSecondaryContainer
                                        )
                                    }
                                    if (pay.payType == com.fenceestimator.app.data.PayType.PER_FOOT && pay.splitAmong > 1) {
                                        Text(
                                            stringResource(R.string.crew_per_foot_split_note, pay.splitAmong),
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSecondaryContainer
                                        )
                                    }
                                }
                                // Said plainly rather than left as a gap. Hours
                                // that are simply missing from the total read as
                                // the app having lost the day worked.
                                if (pay.hoursAwaitingApproval > 0.0) {
                                    Text(
                                        stringResource(
                                            R.string.misc_crew_hours_awaiting,
                                            "%.2f".format(pay.hoursAwaitingApproval)
                                        ),
                                        style = MaterialTheme.typography.bodySmall,
                                        fontWeight = FontWeight.Medium,
                                        color = MaterialTheme.colorScheme.onSecondaryContainer
                                    )
                                }
                                if (!pay.rateIsUnset && pay.payType == com.fenceestimator.app.data.PayType.PER_FOOT &&
                                    pay.effectiveHourly > 0.0
                                ) {
                                    Text(
                                        stringResource(R.string.misc_crew_works_out_hourly, "%.2f".format(pay.effectiveHourly)),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSecondaryContainer
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // Everything below works the job. None of it is offered on a kept
            // job (see [kept]): the stage move is refused by the server, and
            // the rest would only wait on this phone, unsent.
            if (!kept) {
                item {
                    val online by app.connectivity.online.collectAsState()
                    JobStageCard(
                        stage = currentJob.productionStage,
                        online = online,
                        editable = editable,
                        onAdvance = { next -> viewModel.moveStage(next, online) },
                        onRevert = { prev -> viewModel.moveStage(prev, online) }
                    )
                }

                // The only checklist that can be switched off: nothing waits on
                // it. Install steps open "Mark complete", and the final
                // walkthrough is what the customer signs.
                if (crewProfile.crewSeesWalkthrough) item {
                    StepSection(
                        title = stringResource(R.string.crew_walkthrough),
                        subtitle = stringResource(R.string.misc_crew_walkthrough_subtitle),
                        steps = walkthrough,
                        editable = editable,
                        onToggle = { viewModel.toggleStep(it) }
                    )
                }

                item {
                    StepSection(
                        title = stringResource(R.string.crew_install_steps),
                        subtitle = null,
                        steps = install,
                        editable = editable,
                        onToggle = { viewModel.toggleStep(it) }
                    )
                }

                item {
                    StepSection(
                        title = stringResource(R.string.misc_crew_final_walkthrough_title),
                        subtitle = stringResource(R.string.misc_crew_final_walkthrough_subtitle),
                        steps = finalWalkthrough,
                        editable = editable,
                        onToggle = { viewModel.toggleStep(it) }
                    )
                }

                item {
                    FinalSignOffCard(
                        job = currentJob,
                        steps = finalWalkthrough,
                        editable = editable,
                        onSign = { path -> viewModel.captureFinalSignOff(path) }
                    )
                }

                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.row)) {
                            Text(stringResource(R.string.crew_photos), style = MaterialTheme.typography.titleMedium)
                            if (editable) {
                                Row(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                                    listOf(PhotoKind.BEFORE, PhotoKind.AFTER).forEach { kind ->
                                        OutlinedButton(onClick = {
                                            pendingKind = kind
                                            val target = PhotoFiles.newTarget(context, "photos")
                                            pendingPath = target.absolutePath
                                            cameraLauncher.launch(target.uri)
                                        }) {
                                            Icon(Icons.Filled.CameraAlt, contentDescription = null)
                                            Text("  " + stringResource(if (kind == PhotoKind.BEFORE) R.string.misc_photo_before else R.string.misc_photo_after))
                                        }
                                    }
                                }
                            }
                            if (photos.isNotEmpty()) {
                                LazyRow(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                                    items(photos, key = { it.id }) { photo ->
                                        Box {
                                            AsyncImage(
                                                model = photo.filePath,
                                                contentDescription = null,
                                                contentScale = ContentScale.Crop,
                                                modifier = Modifier.size(90.dp).clip(RoundedCornerShape(Radius.sm))
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                // A pure action with nothing read-only to replace it with --
                // gone for the demo rather than a button that looks pressable
                // and silently does nothing.
                if (editable) {
                    item {
                        val allDone = install.isNotEmpty() && install.all { it.checked }
                        Button(
                            onClick = { viewModel.markJobComplete() },
                            enabled = allDone,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(stringResource(if (allDone) R.string.crew_mark_complete else R.string.crew_finish_steps_first))
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TimeClockCard(
    /** The shift these buttons act on ([com.fenceestimator.app.cloud.ClockInIdentity.myClock]), or null when they are off the clock. */
    running: com.fenceestimator.app.data.TimeEntry?,
    /** Clock In was tapped and the other phones are being asked; a few seconds at most. */
    starting: Boolean = false,
    /**
     * The shifts the finished-shift history and its total are built from: the
     * viewer's own, or -- on a shared phone with no crew record for this login
     * -- the assignee's, or every shift on the job. [historyNote] says which.
     */
    myEntries: List<com.fenceestimator.app.data.TimeEntry>,
    /**
     * One line above the history saying whose hours these are, when they are
     * not plainly the viewer's own. Null when they are.
     */
    historyNote: String? = null,
    /** False on a kept job: a running shift can still end, a new one cannot start. */
    allowClockIn: Boolean = true,
    /**
     * False when this viewer has asked not to be offered the clock at all: an
     * owner or manager with Settings -> Crew view -> Clock In switched off.
     *
     * A THIRD flag, and not one more condition on [allowClockIn], because that
     * flag's false branch prints "you are no longer on this job" -- the very
     * lie the comment below warns about. Folding the owner's choice into it
     * told him he had been taken off his own job, on every job, by default,
     * since the switch starts off. Nothing is shown instead, as in the demo:
     * he turned the feature off, so there is nothing to explain.
     *
     * Crew are never passed false. Clocking in is their screen's whole point.
     */
    offerClockIn: Boolean = true,
    /**
     * False in the guest demo: every button below is gone. Kept separate
     * from [allowClockIn], whose false branch prints a specific ("you're no
     * longer on this job") reason that would be a lie here -- the demo just
     * shows nothing where the action was, the same as every other screen.
     */
    editable: Boolean = true,
    onClockIn: () -> Unit,
    onClockOut: () -> Unit,
    onStartBreak: () -> Unit,
    onEndBreak: () -> Unit,
    /** The job's map point and the company radius, for where each shift was clocked. */
    siteLat: Double? = null,
    siteLng: Double? = null,
    radiusFt: Int = ClockLocation.DEFAULT_RADIUS_FT
) {
    val timeFormat = remember { java.text.SimpleDateFormat("h:mm a", java.util.Locale.US) }
    val totalHours = myEntries.filter { !it.isRunning }.sumOf { it.hours }

    // What this phone has already sent back about a correction, so an objection
    // outlives the notification that carried it. Dismissing the "the office
    // changed your hours" row used to be the end of it: nothing else on the
    // phone mentioned the dispute again, which is why this got reported to
    // March by text message rather than looked up in the app.
    //
    // A local store and not the shift row, because the row cannot answer it on
    // a crew phone: without SEE_PAY the pull reads time_entries_crew, and that
    // view carries none of the dispute columns, so the row reads null for them
    // on every sync (see supabase_crew_view_dispute_columns.sql, written and
    // NOT applied). The row is still preferred when it does carry an
    // objection -- the server is the record, and this cache is only this
    // device's memory of having sent one.
    val context = LocalContext.current
    val replyStore = remember(context) { CrewShiftReplyStore(context) }

    // Re-reads the clock every second so a running shift (or a running break)
    // visibly ticks up rather than looking frozen.
    var nowTick by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(running?.id, running?.isOnBreak) {
        while (running != null) {
            nowTick = System.currentTimeMillis()
            kotlinx.coroutines.delay(1000)
        }
    }

    Card(
        Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(
            containerColor = if (running != null) MaterialTheme.colorScheme.tertiaryContainer
            else MaterialTheme.colorScheme.surface
        )
    ) {
        Column(Modifier.padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.row)) {
            Text(stringResource(R.string.crew_time_clock), style = MaterialTheme.typography.titleMedium)

            if (running != null) {
                val elapsed = ((nowTick - running.startedAt).coerceAtLeast(0L)) / 1000
                val h = elapsed / 3600
                val m = (elapsed % 3600) / 60
                val s = elapsed % 60
                Text(
                    String.format(java.util.Locale.US, "%d:%02d:%02d", h, m, s),
                    style = MaterialTheme.typography.headlineMedium,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    stringResource(R.string.misc_crew_on_clock_since, timeFormat.format(java.util.Date(running.startedAt))),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                if (editable) {
                    Button(onClick = onClockOut, modifier = Modifier.fillMaxWidth()) { Text(stringResource(R.string.crew_clock_out)) }
                }

                // One break per shift, matching the two columns it is stored
                // in -- see TimeEntry.breakStartedAt/breakEndedAt. Once a
                // break has been taken this shift, it is shown as a fact
                // rather than offered again.
                when {
                    running.isOnBreak -> {
                        val breakElapsed = ((nowTick - running.breakStartedAt!!).coerceAtLeast(0L)) / 1000
                        val bm = breakElapsed / 60
                        val bs = breakElapsed % 60
                        Text(
                            stringResource(
                                R.string.crew_on_break_since,
                                timeFormat.format(java.util.Date(running.breakStartedAt))
                            ) + "  " + String.format(java.util.Locale.US, "%d:%02d", bm, bs),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        if (editable) {
                            OutlinedButton(onClick = onEndBreak, modifier = Modifier.fillMaxWidth()) {
                                Text(stringResource(R.string.crew_end_break))
                            }
                        }
                    }
                    running.hasRecordedBreak -> {
                        Text(
                            stringResource(R.string.crew_break_recorded, running.breakMinutes ?: 0),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    editable -> {
                        OutlinedButton(onClick = onStartBreak, modifier = Modifier.fillMaxWidth()) {
                            Text(stringResource(R.string.crew_start_break))
                        }
                    }
                }
            } else if (allowClockIn && editable && offerClockIn) {
                Button(onClick = onClockIn, enabled = !starting, modifier = Modifier.fillMaxWidth()) {
                    Text(stringResource(if (starting) R.string.crew_clock_in_starting else R.string.crew_clock_in))
                }
            } else if (!offerClockIn) {
                // SWITCHED OFF FOR THIS PERSON (Employee.canClockIn).
                //
                // Before this branch existed, offerClock=false drew NOTHING --
                // no button and no reason -- so somebody whose clock had been
                // turned off had no way to tell that from a broken app. It is
                // deliberately NOT allowClockIn's sentence: "you are no longer
                // on this job" is false about somebody who is on the job and
                // simply may not clock in, and keeping those two apart is what
                // a154 exists to enforce.
                Text(
                    stringResource(R.string.crew_clock_in_switched_off),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            } else if (!allowClockIn && offerClockIn) {
                Text(
                    stringResource(R.string.crew_kept_no_clock_in),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            // Before the total, not after: whose hours these are changes what
            // the number means, and a caption underneath is read second.
            historyNote?.let { note ->
                Text(
                    note,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            if (totalHours > 0.0) {
                Text(
                    stringResource(R.string.misc_crew_logged_hours, "%.2f".format(totalHours)),
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Medium
                )
            }
            myEntries.filter { !it.isRunning }.take(5).forEach { entry ->
                Column(modifier = Modifier.padding(bottom = Space.xs)) {
                    Text(
                        stringResource(
                            R.string.misc_crew_time_range,
                            timeFormat.format(java.util.Date(entry.startedAt)),
                            entry.endedAt?.let { timeFormat.format(java.util.Date(it)) } ?: ""
                        ) + "  " + stringResource(R.string.misc_crew_hours_paren, "%.2f".format(entry.hours)),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    // Their own stamps, as the office sees them.
                    ClockPlaceLines(entry, siteLat, siteLng, radiusFt)
                    // A finished shift used to say nothing about whether it had
                    // actually been signed off -- hours sent back and hours
                    // still waiting looked exactly like hours already approved.
                    // No dollar figure anywhere in this row, on purpose: a crew
                    // phone has no hourlyRate column at all (see CrewPay's own
                    // note on that), so a cost here would render as $0.00 and
                    // read as "you earned nothing" for hours that are simply
                    // unreviewed.
                    when {
                        entry.isRejected -> {
                            Box(
                                modifier = Modifier
                                    .padding(top = 2.dp)
                                    .clip(RoundedCornerShape(Radius.sm))
                                    .background(MaterialTheme.colorScheme.errorContainer)
                                    .padding(horizontal = Space.sm, vertical = 2.dp)
                            ) {
                                Text(
                                    stringResource(R.string.misc_crew_shift_sent_back),
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.Medium,
                                    color = MaterialTheme.colorScheme.onErrorContainer
                                )
                            }
                            if (entry.reviewNote.isNotBlank()) {
                                Text(
                                    entry.reviewNote,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                        entry.isApproved -> {
                            Text(
                                stringResource(R.string.misc_crew_shift_approved),
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        entry.isAwaitingApproval -> {
                            Text(
                                stringResource(R.string.misc_crew_shift_awaiting_approval),
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                    // Independent of the state above: a correction usually
                    // lands on a shift the same action also approved, so this
                    // is not just another branch of the same when.
                    if (entry.correctedAt != null && entry.correctionReason.isNotBlank()) {
                        Text(
                            stringResource(R.string.misc_crew_shift_corrected_note, entry.correctionReason),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    // ...and what they said back about it. Same two sentences
                    // the attention row shows at the moment of answering, so a
                    // crew member reads the same words here a week later
                    // instead of wondering whether it ever sent.
                    //
                    // Still no money on this row: the note above explains why a
                    // figure here would read as "you earned nothing".
                    val myAnswer = remember(entry.syncId, entry.correctedAt, entry.disputeNote) {
                        when {
                            entry.hasOpenDispute && entry.disputeNote.isNotBlank() ->
                                CrewShiftReplyStore.Reply.Disputed(entry.disputeNote)
                            entry.correctedAt != null ->
                                replyStore.answerFor(
                                    CrewAttention.correctionKey(entry.syncId, entry.correctedAt)
                                )
                            else -> null
                        }
                    }
                    when (myAnswer) {
                        is CrewShiftReplyStore.Reply.Disputed -> Text(
                            stringResource(R.string.crew_attn_hours_disputed_note, myAnswer.note),
                            style = MaterialTheme.typography.bodySmall,
                            fontWeight = FontWeight.Medium,
                            color = MaterialTheme.colorScheme.error
                        )
                        CrewShiftReplyStore.Reply.Accepted -> Text(
                            stringResource(R.string.crew_attn_hours_accepted_note),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        null -> Unit
                    }
                }
            }
        }
    }
}

/**
 * The rest of the crew's clocks on this phone: who is on the clock, each with
 * their own buttons, and "Clock in someone else" for whoever may start one
 * ([canStart] is empty for everybody else). Draws nothing when there is nothing
 * to say, which is every phone that is used by one person.
 */
@Composable
private fun CrewClockCard(
    running: List<com.fenceestimator.app.data.TimeEntry>,
    nameOf: (Long?) -> String,
    canStart: List<com.fenceestimator.app.data.Employee>,
    editable: Boolean,
    onClockIn: (Long) -> Unit,
    onClockOut: (Long) -> Unit,
    onStartBreak: (Long) -> Unit,
    onEndBreak: (Long) -> Unit
) {
    if (running.isEmpty() && canStart.isEmpty()) return
    val timeFormat = remember { java.text.SimpleDateFormat("h:mm a", java.util.Locale.US) }
    var picking by remember { mutableStateOf(false) }
    Card(Modifier.fillMaxWidth().padding(top = Space.section)) {
        Column(Modifier.padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.row)) {
            Text(stringResource(R.string.crew_clock_others_title), style = MaterialTheme.typography.titleMedium)
            running.forEach { shift ->
                val name = nameOf(shift.employeeId).ifBlank { stringResource(R.string.crew_clock_others_no_name) }
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Space.xs)) {
                    Text(name, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium)
                    Text(
                        stringResource(R.string.misc_crew_on_clock_since, timeFormat.format(java.util.Date(shift.startedAt))),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    if (shift.isOnBreak) {
                        Text(
                            stringResource(R.string.crew_on_break_since, timeFormat.format(java.util.Date(shift.breakStartedAt!!))),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    if (editable) {
                        // The name is on the button: this ends somebody else's day.
                        OutlinedButton(onClick = { onClockOut(shift.id) }, modifier = Modifier.fillMaxWidth()) {
                            Text(stringResource(R.string.crew_clock_out_person, name))
                        }
                        if (shift.isOnBreak) {
                            TextButton(onClick = { onEndBreak(shift.id) }, modifier = Modifier.fillMaxWidth()) {
                                Text(stringResource(R.string.crew_end_break))
                            }
                        } else if (!shift.hasRecordedBreak) {
                            TextButton(onClick = { onStartBreak(shift.id) }, modifier = Modifier.fillMaxWidth()) {
                                Text(stringResource(R.string.crew_start_break))
                            }
                        }
                    }
                }
            }
            if (canStart.isNotEmpty()) {
                OutlinedButton(onClick = { picking = true }, modifier = Modifier.fillMaxWidth()) {
                    Text(stringResource(R.string.crew_clock_in_other))
                }
            }
        }
    }
    if (picking) {
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { picking = false },
            title = { Text(stringResource(R.string.crew_clock_in_other)) },
            text = {
                LazyColumn {
                    items(canStart.size, key = { canStart[it].id }) { at ->
                        val person = canStart[at]
                        TextButton(
                            onClick = { picking = false; onClockIn(person.id) },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                person.name.ifBlank { stringResource(R.string.crew_clock_others_no_name) },
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { picking = false }) { Text(stringResource(R.string.action_cancel)) }
            }
        )
    }
}

/** The label a crew member reads for one server-side stage name, or "not started" for null. */
@Composable
private fun stageLabel(stage: String?): String = when (stage) {
    "MATERIALS" -> stringResource(R.string.crew_stage_materials)
    "DIG" -> stringResource(R.string.crew_stage_dig)
    "SET" -> stringResource(R.string.crew_stage_set)
    "BUILD" -> stringResource(R.string.crew_stage_build)
    "PUNCH" -> stringResource(R.string.crew_stage_punch)
    "DONE" -> stringResource(R.string.crew_stage_done)
    else -> stringResource(R.string.crew_stage_not_started)
}

/**
 * Where the job is in the yard-to-invoice pipeline, and the one obvious way
 * to move it on.
 *
 * Forward is a full-width [Button] -- the common case, meant to be hit
 * without looking twice. Back is a plain [TextButton], deliberately the
 * smaller target: work gets undone (a post fails inspection) so reversing a
 * stage has to stay possible, but nobody should manage it by accident with a
 * work glove on.
 */
@Composable
private fun JobStageCard(
    stage: String?,
    online: Boolean,
    /** False in the guest demo: the current stage still reads, Advance and Revert are gone. */
    editable: Boolean = true,
    onAdvance: (String) -> Unit,
    onRevert: (String) -> Unit
) {
    val next = com.fenceestimator.app.estimate.ProductionStage.next(stage)
    val previous = com.fenceestimator.app.estimate.ProductionStage.previous(stage)
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
            Text(stringResource(R.string.crew_stage_title), style = MaterialTheme.typography.titleMedium)
            Text(
                stringResource(R.string.crew_stage_current, stageLabel(stage)),
                style = MaterialTheme.typography.bodyLarge,
                fontWeight = FontWeight.Bold
            )
            if (!online) {
                Text(
                    stringResource(R.string.crew_stage_offline_notice),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error
                )
            }
            if (next != null && editable) {
                Button(onClick = { onAdvance(next) }, modifier = Modifier.fillMaxWidth()) {
                    Text(stringResource(R.string.crew_stage_advance_to, stageLabel(next)))
                }
            } else if (next == null) {
                Text(
                    stringResource(R.string.crew_stage_pipeline_done),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            if (previous != null && editable) {
                TextButton(onClick = { onRevert(previous) }, modifier = Modifier.align(Alignment.End)) {
                    Text(stringResource(R.string.crew_stage_revert_to, stageLabel(previous)))
                }
            }
        }
    }
}

/**
 * The words a crew member actually sees for one checklist item.
 *
 * [JobStep.description] is what the job has recorded and is never blanked --
 * a step whose key does not resolve (a hand-typed step, or one seeded before
 * [JobStep.stepKey] existed) falls straight back to it. Only a step the app
 * recognises, with a key found in [DefaultJobSteps.BY_KEY], is shown through
 * the translated resource instead. Never show a translated string unless it
 * actually resolved from a key -- a guess dressed as a translation is worse
 * than the customer's own language showing through.
 */
@Composable
private fun JobStep.displayText(): String {
    val key = stepKey ?: return description
    val shipped = DefaultJobSteps.BY_KEY[key] ?: return description
    return stringResource(shipped.res)
}

@Composable
private fun StepSection(
    title: String,
    subtitle: String?,
    steps: List<JobStep>,
    /** False in the guest demo: each checkbox still shows checked/unchecked, none of them flip. */
    editable: Boolean = true,
    onToggle: (JobStep) -> Unit
) {
    val done = steps.count { it.checked }
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            subtitle?.let {
                Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (steps.isNotEmpty()) {
                Text(stringResource(R.string.crew_progress, done, steps.size), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                LinearProgressIndicator(
                    progress = { done.toFloat() / steps.size },
                    modifier = Modifier.fillMaxWidth()
                )
            }
            steps.forEach { step ->
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                    Checkbox(checked = step.checked, enabled = editable, onCheckedChange = { onToggle(step) })
                    Column(Modifier.weight(1f)) {
                        Text(
                            step.displayText(),
                            style = MaterialTheme.typography.bodyMedium,
                            textDecoration = if (step.checked) TextDecoration.LineThrough else null,
                            color = if (step.checked) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface
                        )
                        // One tick per item, deliberately. Ticking a box and
                        // then separately marking it "confirmed" was two
                        // confirmations for one fact, so people did one or the
                        // other and neither meant anything. The customer
                        // signature at the end is what makes it binding.
                    }
                }
            }
        }
    }
}


/**
 * The customer's signature closing the job out.
 *
 * Held back until the closing checklist is actually done, because a signature
 * collected before anyone walked the fence records nothing except that someone
 * held out a phone.
 */
@Composable
private fun FinalSignOffCard(
    job: com.fenceestimator.app.data.Job,
    steps: List<JobStep>,
    /** False in the guest demo: an existing sign-off still shows, the button to take a new one is gone. */
    editable: Boolean = true,
    onSign: (String) -> Unit
) {
    var showPad by remember { mutableStateOf(false) }
    val remaining = steps.count { !it.checked }

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.row)) {
            Text(stringResource(R.string.crew_sign_off_title), style = MaterialTheme.typography.titleMedium)

            if (job.finalSignOffImagePath != null) {
                Text(
                    stringResource(R.string.misc_crew_signed_off),
                    style = MaterialTheme.typography.bodyMedium
                )
                coil.compose.AsyncImage(
                    model = job.finalSignOffImagePath,
                    contentDescription = stringResource(R.string.misc_crew_sign_off_signature_desc),
                    modifier = Modifier.height(60.dp)
                )
            } else {
                Text(
                    if (remaining > 0)
                        stringResource(R.string.misc_crew_finish_remaining, remaining)
                    else
                        stringResource(R.string.misc_crew_walkthrough_done),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                if (editable) {
                    Button(
                        onClick = { showPad = true },
                        enabled = remaining == 0,
                        modifier = Modifier.fillMaxWidth()
                    ) { Text(stringResource(R.string.crew_sign_off_button)) }
                }
            }
        }
    }

    if (showPad) {
        com.fenceestimator.app.ui.components.SignaturePadDialog(
            onSave = { path -> onSign(path); showPad = false },
            onDismiss = { showPad = false }
        )
    }
}
