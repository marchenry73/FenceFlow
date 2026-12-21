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
import com.fenceestimator.app.cloud.PaymentsApi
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
import kotlinx.coroutines.launch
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
 * The sections on the job screen's More tab.
 *
 * Moved out of JobDetailScreen.kt whole, unedited. See JobDetailTabs.kt for
 * which tab each section is shown on.
 */


@Composable
internal fun ConfirmDeleteJobDialog(
    job: Job,
    countRecordedHours: suspend () -> Double?,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit
) {
    val expected = job.customerName.trim().ifBlank { stringResource(R.string.jd_delete_word) }
    var typed by remember { mutableStateOf("") }

    // Counted fresh every time this dialog opens, not once at first compose --
    // a shift can still be running while it sits on screen. Failure is tracked
    // apart from the value itself so a failed count can never be displayed, or
    // read, as a real zero -- see Repository.recordedHoursForJob.
    var hours by remember(job.id) { mutableStateOf<Double?>(null) }
    var hoursFailed by remember(job.id) { mutableStateOf(false) }
    LaunchedEffect(job.id) {
        val result = countRecordedHours()
        hoursFailed = result == null
        hours = result
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.jd_delete_title)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(stringResource(R.string.jd_delete_also_deletes))
                Text(
                    stringResource(R.string.jd_delete_bullets),
                    style = MaterialTheme.typography.bodyMedium
                )
                // The bullets above cover what has a Deleted Items entry.
                // Clocked hours are the one line item that does not carry a
                // synced flag (TimeEntry, unlike Job, has no lastSyncedAt), so
                // this app cannot tell which of them the office has already
                // seen -- said plainly here rather than folded into a bullet
                // that would overstate what is known.
                Text(
                    when {
                        hoursFailed -> stringResource(R.string.delc_hours_failed)
                        hours == null -> stringResource(R.string.delc_hours_checking)
                        hours == 0.0 -> stringResource(R.string.delc_hours_zero)
                        else -> stringResource(
                            R.string.delc_hours_present,
                            stringResource(R.string.delc_hours_value, hours!!)
                        )
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error
                )
                Text(
                    stringResource(R.string.jd_delete_decline_hint),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                OutlinedTextField(
                    value = typed,
                    onValueChange = { typed = it },
                    label = { Text(stringResource(R.string.jd_type_to_confirm, expected)) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                onClick = onConfirm,
                enabled = typed.trim().equals(expected, ignoreCase = true),
                colors = ButtonDefaults.buttonColors(
                    containerColor = MaterialTheme.colorScheme.error,
                    contentColor = MaterialTheme.colorScheme.onError
                )
            ) { Text(stringResource(R.string.jd_delete_permanently)) }
        },
        dismissButton = { OutlinedButton(onClick = onDismiss) { Text(stringResource(R.string.jd_keep_it)) } }
    )
}


/**
 * The job's status. Without EDIT_JOBS ([fullControl] false) the only move on
 * offer is finishing the job: crew_save_job takes COMPLETED from crew and
 * nothing else (a stale crew copy must never roll a job back to DRAFT), so any
 * other choice here would have changed this phone alone and never reached the
 * office.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun StatusSelector(job: Job, fullControl: Boolean, editable: Boolean, viewModel: JobDetailViewModel) {
    var expanded by remember { mutableStateOf(false) }
    // A guest reaches this with fullControl already false -- canEditJobs is
    // one of the permissions the demo never holds -- which used to leave the
    // same single COMPLETED choice crew get, and crew_save_job accepts that
    // move from anyone. [editable] closes it off from the guest specifically,
    // without touching what crew or a foreman may still do here.
    val choices = when {
        !editable -> emptyList()
        fullControl -> JobStatus.values().toList()
        else -> listOf(JobStatus.COMPLETED).filter { it != job.status }
    }
    Column(verticalArrangement = Arrangement.spacedBy(Space.row)) {
        ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it && choices.isNotEmpty() }) {
            OutlinedTextField(
                value = statusLabel(job.status), onValueChange = {}, readOnly = true,
                label = { Text(stringResource(R.string.jd_status)) },
                trailingIcon = { if (choices.isNotEmpty()) ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
                modifier = Modifier.fillMaxWidth().menuAnchor()
            )
            DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                choices.forEach { status ->
                    DropdownMenuItem(
                        text = { Text(statusLabel(status)) },
                        onClick = { viewModel.setStatus(status); expanded = false }
                    )
                }
            }
        }
        if (asksWhyLost(job, mayEdit = fullControl && editable)) {
            com.fenceestimator.app.ui.components.LostReasonField(job.lostReason.orEmpty()) { picked ->
                viewModel.update { it.copy(lostReason = picked) }
            }
        }
    }
}

/**
 * Whether the choice of why a declined job was lost stands under its status.
 * Not while the server does not keep it ([Job.lostReason] is null), nor for
 * somebody who may not edit the job.
 */
internal fun asksWhyLost(job: Job, mayEdit: Boolean): Boolean =
    mayEdit && job.status == JobStatus.DECLINED && job.lostReason != null


@Composable
internal fun ReviewRequestFields(job: Job, profile: BusinessProfile, viewModel: JobDetailViewModel) {
    val context = LocalContext.current
    val allJobs by viewModel.allJobs.collectAsState()

    // A customer who has used you before is a different ask, so it is worked
    // out rather than remembered -- matched on name, since the same person
    // booking twice is two job records.
    val isRepeat = remember(allJobs, job.id) {
        allJobs.count {
            it.id != job.id &&
                it.customerName.isNotBlank() &&
                it.customerName.equals(job.customerName, ignoreCase = true)
        } > 0
    }

    var template by remember(job.id) {
        mutableStateOf(com.fenceestimator.app.data.ReviewTemplate.suggestFor(job, isRepeat))
    }
    // Editable before it goes out, because the person sending it knows things
    // the job record never will.
    var typed by remember(template, job.id) { mutableStateOf<String?>(null) }
    val session by currentApp().session.state.collectAsState()
    // The office's review settings: its link, and whether the automatic
    // request is on (product plan R1). Read from the row the link always came
    // from, which every member of the company may read.
    var reviewSettings by remember(session.companyId) {
        mutableStateOf(com.fenceestimator.app.cloud.ReviewLink.rememberedSettings(session.companyId))
    }
    val officeLink = reviewSettings?.link.orEmpty()
    var linkAsked by remember(session.companyId) { mutableStateOf(false) }
    LaunchedEffect(session.companyId) {
        reviewSettings = com.fenceestimator.app.cloud.ReviewLink.fetchSettings(session.companyId)
        linkAsked = true
    }
    // The link may arrive after the screen is drawn. It fills the suggested
    // words, and never replaces ones somebody has already changed.
    val body = typed ?: TemplateFiller.fillReviewTemplate(
        template = template.body,
        customerName = job.customerName,
        businessName = profile.businessName
    ).replace(
        "{reviewLink}",
        com.fenceestimator.app.cloud.reviewLinkFor(officeLink, profile.reviewRequestTemplate)
    ).trim()

    // The letter is read over before it leaves. False until the Email
    // button is pressed, and that press sends nothing by itself.
    var reviewing by remember(job.id) { mutableStateOf(false) }
    // "Ask by hand instead" pressed while the automatic request is still to go.
    var byHand by remember(job.id) { mutableStateOf(false) }

    val ask = com.fenceestimator.app.cloud.reviewAsk(job, reviewSettings, System.currentTimeMillis())

    /* ALREADY ASKED. The server stamped review_email_sent_at when the
       automatic request left, so this is the marker he asked to be left
       behind -- and the whole composer below is skipped, because the one
       thing worse than not asking for a review is asking the same customer
       twice. */
    if (ask is com.fenceestimator.app.cloud.ReviewAsk.Sent) {
        val reviewSentAt = ask.at
        val stamp = remember(reviewSentAt) {
            SimpleDateFormat("MMM d, yyyy 'at' h:mm a", Locale.US)
                .format(java.util.Date(reviewSentAt))
        }
        Text(
            stringResource(R.string.jd_review_auto_sent, stamp),
            style = MaterialTheme.typography.bodyMedium
        )
        Text(
            stringResource(R.string.jd_review_auto_sent_note),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        return
    }

    /* GOES BY ITSELF (product plan R1). The office's automatic request will
       ask this customer, so the composer below is folded away behind one
       line: two ways of asking side by side is how a customer gets asked
       twice. Folded, not removed: what the phone cannot see (the customer
       opted out, the daily cap) can still stop the automatic one, and the
       person may simply want to ask today. */
    if (!byHand && ask !is com.fenceestimator.app.cloud.ReviewAsk.ByHand) {
        val line = when (ask) {
            is com.fenceestimator.app.cloud.ReviewAsk.GoesOn ->
                if (ask.at > System.currentTimeMillis()) stringResource(
                    R.string.jd_review_auto_goes_on,
                    remember(ask.at) {
                        java.text.DateFormat.getDateInstance(java.text.DateFormat.MEDIUM).format(java.util.Date(ask.at))
                    }
                ) else stringResource(R.string.jd_review_auto_due)
            is com.fenceestimator.app.cloud.ReviewAsk.AfterFinish ->
                androidx.compose.ui.res.pluralStringResource(R.plurals.jd_review_auto_after_finish, ask.days, ask.days)
            else -> ""
        }
        Text(line, style = MaterialTheme.typography.bodyMedium)
        androidx.compose.material3.TextButton(
            onClick = { byHand = true },
            modifier = Modifier.heightIn(min = 48.dp)
        ) { Text(stringResource(R.string.jd_review_ask_by_hand)) }
        return
    }

    Text(
        stringResource(R.string.jd_review_send_when),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant
    )

    /* Deliberately does NOT promise the automatic one will fire. Reaching
       here means the phone could not read the settings (signed out, no
       signal on first open), they are off, or this job will not be asked
       automatically, so it says where the switch lives. */
    Text(
        stringResource(R.string.jd_review_auto_hint),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant
    )

    Text(stringResource(R.string.jd_which_message), style = MaterialTheme.typography.labelLarge)
    com.fenceestimator.app.data.ReviewTemplate.values().forEach { option ->
        Row(
            Modifier.fillMaxWidth().padding(vertical = 2.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            androidx.compose.material3.RadioButton(
                selected = template == option,
                onClick = { template = option }
            )
            Column(Modifier.padding(start = 4.dp)) {
                Text(option.label(), style = MaterialTheme.typography.bodyMedium)
                Text(
                    option.describes(),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }

    OutlinedTextField(
        value = body,
        onValueChange = { typed = it },
        label = { Text(stringResource(R.string.jd_message)) },
        modifier = Modifier.fillMaxWidth()
    )
    if (linkAsked && !com.fenceestimator.app.cloud.hasWebAddress(body)) Text(
        stringResource(R.string.jd_review_no_link),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.error
    )

    val thanksSubject = stringResource(R.string.jd_thanks_from, profile.businessName.ifBlank { stringResource(R.string.jd_us) })
    val reviewChooserTitle = stringResource(R.string.jd_send_review_request)
    // The share sheet first, because it is the one that always works. Email and
    // SMS both assume you know how this customer wants to be reached, and half
    // the time the number on file is a landline or they only answer WhatsApp.
    Button(
        onClick = {
            IntentHelpers.shareText(
                context = context,
                subject = thanksSubject,
                body = body,
                chooserTitle = reviewChooserTitle
            )
        },
        modifier = Modifier.fillMaxWidth()
    ) {
        Icon(Icons.Filled.Star, contentDescription = null)
        Text("  " + stringResource(R.string.crew_send_request))
    }

    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        OutlinedButton(
            onClick = { IntentHelpers.openSmsDraft(context, job.phone, body) },
            enabled = job.phone.isNotBlank(),
            modifier = Modifier.weight(1f)
        ) { Text(stringResource(R.string.jd_text)) }
        // EMAILED BY FENCEFLOW. The share sheet beside it still hands the
        // words to whatever the customer actually uses, which is why it keeps
        // the filled button; this one leaves under the company's name, and
        // says whether it went.
        OutlinedButton(
            onClick = { reviewing = true },
            enabled = job.email.isNotBlank(),
            modifier = Modifier.weight(1f)
        ) { Text(stringResource(R.string.field_email)) }
    }

    if (reviewing) {
        MailReviewDialog(
            title = stringResource(R.string.mail_send_title_review),
            to = job.email,
            subject = thanksSubject,
            // The wording picked above, carried in and still editable: the
            // mail app allowed a last change to it and this has to as well.
            initialBody = body,
            jobSyncId = job.syncId,
            onDismiss = { reviewing = false },
            // NOTHING IS STAMPED HERE, and deliberately. review_email_sent_at
            // is server bookkeeping -- JobSync's own header says the phone
            // reads it and never writes it, and r48 keeps it out of
            // jobs.updated_at so it cannot beat an offline edit. A stamp
            // written here would never reach the server, so it would read as
            // "already asked" on this phone alone while send-follow-ups,
            // which goes by that same column, carried on. Telling the server
            // a hand-sent request counts is its own change, not this one.
            // The dialog closes back onto the job.
            onSent = { reviewing = false }
        )
    }
}


/**
 * One withdrawal of a customer's approval, as the job screen needs to read it.
 *
 * NO MONEY IS ASKED FOR. Every row in this table also carries
 * prior_contract_total -- the price the customer had agreed to -- and it is
 * absent from the column list in [fetchDrawingHistory] on purpose, so it never
 * reaches this phone and there is nothing on this card for a crew account to
 * see. Nothing on the server helps with that: the table's one policy lets
 * every member of the company read every column of every row, so leaving the
 * money out of the request is the whole of the protection. Adding it back here
 * would put a price in front of crew, whatever the screen then did with it.
 *
 * takeoff_before is a fingerprint of the fence -- lengths, counts, gate widths
 * and mountings -- and carries no price, which is why it can be read while the
 * contract total cannot.
 */
@kotlinx.serialization.Serializable
internal data class ReapprovalRow(
    /**
     * The row's own id, so a restore can re-read THIS withdrawal's resolved_at
     * from the server at the moment it writes instead of trusting the copy this
     * read took, and so the cards can name which row the server would act on.
     */
    val id: String = "",
    val at: String? = null,
    @kotlinx.serialization.SerialName("run_sync_id") val runSyncId: String? = null,
    @kotlinx.serialization.SerialName("run_label") val runLabel: String = "",
    @kotlinx.serialization.SerialName("prior_approved_at") val priorApprovedAt: String? = null,
    @kotlinx.serialization.SerialName("prior_approved_name") val priorApprovedName: String = "",
    @kotlinx.serialization.SerialName("resolved_at") val resolvedAt: String? = null,
    @kotlinx.serialization.SerialName("run_snapshot_before") val runSnapshotBefore: String = "",
    /**
     * The takeoff the run had before this change. Read because the server will
     * only bring an approval back from a withdrawal that recorded one, so
     * without it this screen cannot tell which row would actually work -- a run
     * added or undeleted after the approval has no before-takeoff and is
     * skipped there.
     */
    @kotlinx.serialization.SerialName("takeoff_before") val takeoffBefore: String = "",
)

/**
 * Four answers, because a section showing nothing can mean four different
 * things, and only one of them is good news.
 *
 * The same distinction the quote link on this screen had to learn: a phone with
 * no live token sends the publishable key instead, every row is filtered out by
 * RLS, and the empty answer that comes back is indistinguishable from a job
 * whose approval has never been withdrawn. Reporting "nothing has changed" for
 * a question that could not be asked is the one failure this section cannot
 * afford, because the row it would be hiding is the one that says the crew must
 * not build yet.
 */
internal sealed interface DrawingHistory {
    /** The server answered. [rows] may legitimately be empty. */
    data class Ready(val rows: List<ReapprovalRow>) : DrawingHistory
    /** Still asking. */
    object Loading : DrawingHistory
    /** No token to ask with -- signed out, or mid token refresh. */
    object NoSession : DrawingHistory
    /** Asked and failed. Reported to the error log, not swallowed. */
    object Failed : DrawingHistory
}


/**
 * At most this many withdrawals, newest first.
 *
 * PostgREST answers at most a thousand rows and does not say that it stopped,
 * so an unbounded read is a lie waiting to happen. A bound here is honest
 * instead: a job with more than two dozen withdrawn approvals has a problem no
 * list on a phone is going to solve, and the recent ones are the only ones
 * anybody can still put back.
 */
internal const val MAX_DRAWING_CHANGES = 25L


/**
 * Which withdrawals could actually bring the approval back. See
 * [restoreThatWouldWork].
 */
internal data class ApprovalRestorePoints(
    /** The ids the server would take as a run's oldest unsettled withdrawal. */
    val ids: Set<String>,
    /**
     * False when that cannot be known from the rows in hand: the read is
     * capped, so an older withdrawal may sit off the end of the list and any
     * claim about which row is the oldest would be a guess.
     */
    val known: Boolean
)


/**
 * The one withdrawal per run that a restore could actually settle.
 *
 * The server takes the OLDEST unsettled withdrawal for the run and compares the
 * drawing written back against the takeoff that row recorded. That takeoff is
 * the one the customer approved, because every later withdrawal started from a
 * drawing they had never seen. So restoring a newer row puts back an in-between
 * drawing and cannot bring the approval back, however much it looks like it
 * should.
 *
 * Matched to the server's own conditions -- unsettled, an approval recorded,
 * and a before-takeoff recorded to compare against. A row with no
 * before-takeoff is skipped there and has to be skipped here too, or this marks
 * a row the server will never act on.
 *
 * Rows arrive newest first, so a run's oldest is the last of its rows. When the
 * read hit its cap the oldest may not be in the list at all, and then nothing
 * is marked: saying nothing is honest, while telling somebody that the row that
 * WOULD have worked goes back to an in-between drawing is not.
 */
internal fun restoreThatWouldWork(rows: List<ReapprovalRow>): ApprovalRestorePoints {
    if (rows.size.toLong() >= MAX_DRAWING_CHANGES) {
        return ApprovalRestorePoints(ids = emptySet(), known = false)
    }
    val ids = rows
        .filter {
            it.resolvedAt == null && it.priorApprovedAt != null &&
                it.takeoffBefore.isNotEmpty() &&
                !it.runSyncId.isNullOrBlank() && it.id.isNotBlank()
        }
        .groupBy { it.runSyncId }
        .values
        .mapNotNull { perRun -> perRun.lastOrNull()?.id }
        .toSet()
    return ApprovalRestorePoints(ids = ids, known = true)
}


/**
 * Everything that has moved on this job since the office last looked, in one
 * card: the drawing changing after the customer approved it, and what the
 * crew reported or asked about from the fence line. F2 on the owner's list --
 * "merge 'Drawing changes since approval' with 'Changes from the field' into
 * one section that looks good and saves space."
 *
 * THEY ARE NOT THE SAME THING, merged here only to save the screen a second
 * header and border. Read both halves before touching either:
 *
 *  - Drawing changes ([drawingRows]) are withdrawals of the customer's
 *    APPROVAL: a server trigger on `quote_reapprovals` writes one whenever an
 *    approved job's fence_runs change underneath it (see [ReapprovalRow],
 *    [DrawingHistory]). A restorable row can put the OLD drawing back
 *    ([DrawingChangeCard]) -- re-approval machinery, tied to
 *    [jobNeedsReapproval], and whether the approval actually returns is the
 *    server's own decision, never promised here. Every company member may
 *    READ every row (there is no money in one -- see [ReapprovalRow]'s own
 *    doc); [canEditDrawing] gates only the restore BUTTON, and is a DISPLAY
 *    gate exactly as it was before this merge -- fence_runs itself accepts a
 *    write from any company member, so nothing server-side backs this one up.
 *  - Field changes ([fieldChanges]) are what the crew reported or asked for
 *    on site -- footage, a gate moved, a request still waiting on an answer
 *    (see [FieldChange]). Any company member may WRITE one, report or
 *    request; only [canApprovePlanChanges] may approve or reject a REQUEST,
 *    or mark one seen, and both ARE enforced server-side by the identical
 *    `field_changes` UPDATE RLS policy: owner, manager or foreman only
 *    (confirmed against the live policy, not the migration file that defined
 *    it, 2026-09-29). Marking a change seen used to carry no permission check
 *    at all, in this card or before it -- any company member who could open
 *    the job could tap it, the write went into the local database, and
 *    EntitySync's field-changes push (a different file) quietly discovered
 *    the same server refusal and fell back to insert-only with nothing shown
 *    on screen. Gated on [canApprovePlanChanges] now, same as the
 *    approve/reject buttons just above, since it is the same write on the
 *    same table under the same policy.
 *
 * So the merge keeps two different permissions on two different actions,
 * never one shared gate: a foreman (APPROVE_PLAN_CHANGES, no EDIT_JOBS) still
 * gets no restore button; a salesperson (EDIT_JOBS, no APPROVE_PLAN_CHANGES)
 * still gets no approve/reject; crew, holding neither, still get neither --
 * exactly as before the merge, because both booleans still come from the same
 * two [SessionState] getters they always did. The guest demo stays read-only
 * on this card the same way it always was: [canEditDrawing] and
 * [canApprovePlanChanges] are both false for [SessionState.isGuestDemo], so
 * every action here was already hidden for a guest before this file changed,
 * with no isGuestDemo check of its own to disturb.
 *
 * Every row keeps the group it came from -- [R.string.jd_drawhist_title] and
 * [R.string.jd_section_field_changes], the two sections' own old titles,
 * reused verbatim as sub-headings here rather than invented fresh -- and the
 * one action it always had: a restorable drawing row still offers
 * [DrawingChangeCard]'s restore button, and a crew request still offers
 * [PlanRequestCard]'s approve/reject. Crew requests waiting on a decision
 * stay first, ahead of both settled halves, because nothing about merging the
 * cards should bury a crew member standing at the fence line waiting on an
 * answer.
 */
@Composable
internal fun JobChangesSection(
    history: DrawingHistory,
    drawingRows: List<ReapprovalRow>,
    runs: List<FenceRun>,
    canEditDrawing: Boolean,
    jobNeedsReapproval: Boolean,
    fieldChanges: List<FieldChange>,
    canApprovePlanChanges: Boolean,
    viewModel: JobDetailViewModel
) {
    // The drawing half's old silence rule, preserved: a read that could not
    // complete is only worth a line while this job is actually waiting on a
    // re-approval (see [DrawingHistory]) -- otherwise it says nothing, same
    // as before this was folded into an always-present card.
    val drawingNotice = history !is DrawingHistory.Ready && jobNeedsReapproval
    val hasDrawingRows = drawingRows.isNotEmpty()
    val hasFieldChanges = fieldChanges.isNotEmpty()

    JobSectionCard(
        title = stringResource(R.string.jd_section_changes) +
            if (fieldChanges.any { !it.isAcknowledged }) "  ●" else "",
        icon = Icons.Filled.ChangeCircle
    ) {
        if (!drawingNotice && !hasDrawingRows && !hasFieldChanges) {
            EmptyState(stringResource(R.string.jsec_fc_empty))
        } else {
            // Requests come first and stay first, whichever half of this card
            // they belong to. A crew standing at the fence line waiting on an
            // answer is a different thing from settled history, and burying
            // the first among the second is how they end up waiting all
            // afternoon. There is no drawing-side equivalent of "waiting": a
            // withdrawn approval has nobody standing by for a reply from this
            // screen.
            val waiting = fieldChanges.filter { it.isAwaitingDecision }
            if (waiting.isNotEmpty()) {
                Card(
                    Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.tertiaryContainer)
                ) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            stringResource(R.string.jsec_fc_waiting_title),
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onTertiaryContainer
                        )
                        Text(
                            stringResource(R.string.jsec_fc_waiting_body),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onTertiaryContainer
                        )
                    }
                }
                waiting.forEach { request -> PlanRequestCard(request, canApprovePlanChanges, viewModel) }
            }

            val unseen = fieldChanges.count { !it.isAcknowledged && !it.isAwaitingDecision }
            if (unseen > 0) {
                Card(
                    Modifier.fillMaxWidth(),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)
                ) {
                    Row(
                        Modifier.fillMaxWidth().padding(12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            if (unseen == 1) stringResource(R.string.jsec_fc_unseen_one, unseen)
                            else stringResource(R.string.jsec_fc_unseen_many, unseen),
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onErrorContainer
                        )
                        // Marking a change seen is an UPDATE on field_changes,
                        // the identical table and the identical policy that
                        // gates PlanRequestCard's approve/reject buttons above
                        // -- confirmed against the LIVE policy (not this repo's
                        // migration file), 2026-09-29:
                        //
                        //   field_changes_update: company matches AND
                        //   profiles.role = ANY ('OWNER','MANAGER','FOREMAN')
                        //
                        // This button used to carry no gate of its own at all
                        // (see the class doc above): every role that can open a
                        // job could tap it. The tap felt like it worked --
                        // acknowledgeFieldChanges() writes the local row first
                        // -- but EntitySync's pushFieldChanges (not owned by
                        // this file) detects exactly this refusal and silently
                        // drops to insert-only for the rest of the process, so
                        // a crew or sales phone's "seen" never reached the
                        // office and nothing on screen ever said so. Reusing
                        // canApprovePlanChanges rather than inventing a second
                        // check: it is already this screen's stand-in for this
                        // same policy (see the class doc), and under every
                        // role's DEFAULT permissions it is exactly the role
                        // list above -- Owner, Manager and Foreman, before this
                        // gate: everyone with an open job (owner, manager,
                        // foreman, sales, accountant, crew); after: only owner,
                        // manager and foreman, matching the server exactly. No
                        // read-only stand-in is offered in its place -- there
                        // is no value to show for a button that only ever
                        // performs an action.
                        if (canApprovePlanChanges) {
                            OutlinedButton(onClick = { viewModel.acknowledgeFieldChanges() }) {
                                Text(stringResource(R.string.jsec_fc_mark_seen))
                            }
                        }
                    }
                }
            }

            if (drawingNotice) {
                Text(
                    when (history) {
                        is DrawingHistory.NoSession -> stringResource(R.string.jd_drawhist_no_session)
                        is DrawingHistory.Failed -> stringResource(R.string.jd_drawhist_failed)
                        else -> stringResource(R.string.jd_drawhist_loading)
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            if (hasDrawingRows) {
                // The old drawing section's own title, kept word for word as
                // the group heading here -- naming where these rows came from
                // is the whole point of not just running the two feeds
                // together with no seam at all.
                Text(
                    stringResource(R.string.jd_drawhist_title),
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                val restorePoints = remember(drawingRows) { restoreThatWouldWork(drawingRows) }
                drawingRows.forEach { row ->
                    DrawingChangeCard(
                        row = row,
                        runs = runs,
                        canEdit = canEditDrawing,
                        jobNeedsReapproval = jobNeedsReapproval,
                        returnsApproval =
                            if (restorePoints.known) row.id in restorePoints.ids else null,
                        viewModel = viewModel
                    )
                }
            }

            val settled = fieldChanges.filter { !it.isAwaitingDecision }
            if (settled.isNotEmpty()) {
                // Same reasoning: the old field-changes section's own title,
                // unchanged, now labelling its half of the merged card.
                Text(
                    stringResource(R.string.jd_section_field_changes),
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                val timeFormat = remember { SimpleDateFormat("MMM d, h:mm a", Locale.US) }
                val someone = stringResource(R.string.jsec_fc_someone)
                settled.forEach { change -> FieldChangeCard(change, someone, timeFormat) }
            }
            // Tied to hasFieldChanges (any field change at all), not to
            // `settled`. Before the F2 merge (the standalone
            // FieldChangesSection this card replaced), this hint printed
            // unconditionally once the list wasn't empty -- it only ever
            // returned early on changes.isEmpty(). Folding it inside
            // `if (settled.isNotEmpty())` here was an accident of that merge,
            // not a decision anyone wrote down: nothing in this card's own
            // class doc discusses narrowing the hint, and the merge's stated
            // reasoning for the `settled` block is about the old
            // field-changes title and card list, never about this line. The
            // regression it caused: a job with ONLY an unanswered request
            // (settled empty, waiting non-empty) showed no reminder at all,
            // although a request that gets approved is exactly a case where
            // footage is about to move and the estimate is about to need
            // re-running. Restored to the wider, pre-merge condition.
            if (hasFieldChanges) {
                Text(
                    stringResource(R.string.jsec_fc_rerun_hint),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}


/**
 * One withdrawal, and a way back when there provably is one.
 *
 * Restorable means all six of: the withdrawal is still unsettled, what the run
 * looked like before the change was actually kept, the run is still on this
 * job, the run does not already carry it, this account may edit the job, and
 * the job is genuinely waiting on a re-approval. A row failing any of them is
 * shown with the reason instead of a button that would do nothing or the wrong
 * thing -- and because the run list comes from the database, the button
 * disappears by itself the moment the restore is written, rather than sitting
 * there inviting a second press.
 *
 * [canEdit] is a DISPLAY gate and nothing more. The fence_runs policy lets any
 * member of the company update any run on it, so nothing on the server refuses
 * this write; hiding the button is the whole of it. It is still worth hiding:
 * reinstating a customer's approval, under its original approval timestamp, is
 * not something to offer from a handset that may not edit the job, change its
 * status or see its price.
 *
 * [jobNeedsReapproval] is the other half, and it is not politeness. The
 * server's restore branch is only reached while the job's approval is already
 * gone. On a job whose approval is intact, writing an older drawing back
 * WITHDRAWS that approval instead -- so offering it there would destroy the
 * thing the button appears to restore.
 *
 * What none of it says is that the approval WILL come back. Nothing on this
 * phone decides that: the server compares the takeoff and the price against
 * what the customer agreed to and answers on its own, and the app has no route
 * that skips the comparison. The job's calibration is not in any run's snapshot
 * either, so a job re-measured since approval cannot have its approval brought
 * back by any restore here. Promising the approval would be promising something
 * this code cannot deliver.
 */
@Composable
internal fun DrawingChangeCard(
    row: ReapprovalRow,
    runs: List<FenceRun>,
    canEdit: Boolean,
    jobNeedsReapproval: Boolean,
    /**
     * True on the one row the server would accept for this run, false on a row
     * that only goes back to an in-between drawing, null when the history read
     * was capped and which is which cannot be told from here.
     */
    returnsApproval: Boolean?,
    viewModel: JobDetailViewModel
) {
    val context = LocalContext.current
    val dateFmt = com.fenceestimator.app.ui.components.rememberDayText(com.fenceestimator.app.ui.components.DayText.DATE)
    var confirming by remember { mutableStateOf(false) }

    val unknownDate = stringResource(R.string.jd_drawhist_unknown_date)
    fun day(millis: Long?): String = millis?.let { dateFmt.format(Date(it)) } ?: unknownDate

    val changedAt = CloudTime.parseMillis(row.at)
    val approvedAt = CloudTime.parseMillis(row.priorApprovedAt)
    val resolvedAt = CloudTime.parseMillis(row.resolvedAt)
    val snapshot = remember(row.runSnapshotBefore) { parseRunSnapshot(row.runSnapshotBefore) }
    val run = row.runSyncId?.let { id -> runs.firstOrNull { it.syncId == id } }

    val unnamedRun = stringResource(R.string.jd_drawhist_unnamed_run)
    val label = row.runLabel.ifBlank { run?.label.orEmpty() }.ifBlank { unnamedRun }

    // Asked of the whole snapshot, not of the outline alone. A six-part record
    // whose outline already matches but whose typed footage or teardown flag
    // does not is NOT already back, and treating it as though it were is how
    // the typed footage silently stays wrong.
    val alreadyBack = snapshot != null && run != null && snapshot.appliedTo(run) == run
    val restorable = resolvedAt == null && snapshot != null && run != null &&
        !alreadyBack && canEdit && jobNeedsReapproval

    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(
            containerColor = if (resolvedAt == null) MaterialTheme.colorScheme.secondaryContainer
            else MaterialTheme.colorScheme.surface
        )
    ) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(label, fontWeight = FontWeight.Medium)
            Text(
                stringResource(R.string.jd_drawhist_changed_at, day(changedAt)),
                style = MaterialTheme.typography.bodySmall
            )
            Text(
                if (row.priorApprovedName.isBlank())
                    stringResource(R.string.jd_drawhist_had_approved_unnamed, day(approvedAt))
                else
                    stringResource(
                        R.string.jd_drawhist_had_approved, row.priorApprovedName, day(approvedAt)
                    ),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Text(
                if (resolvedAt == null) stringResource(R.string.jd_drawhist_waiting)
                else stringResource(R.string.jd_drawhist_resolved, day(resolvedAt)),
                style = MaterialTheme.typography.bodySmall,
                fontWeight = FontWeight.Medium
            )
            // Said on the row itself, whether or not there is a button, because
            // it describes what was kept rather than what pressing would do. A
            // record from before the snapshot was widened holds the outline
            // only, and a restore from it leaves typed footage and the teardown
            // flag alone -- so the approval can stay away for a reason that has
            // nothing to do with the price.
            if (snapshot != null && snapshot.typed == null) {
                Text(
                    stringResource(R.string.jd_drawhist_geometry_only),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            when {
                restorable -> Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    // The button stays on an in-between row: putting that
                    // drawing back is a real thing somebody may want. What it
                    // will not do is bring the approval back, and that is worth
                    // knowing before the press rather than after it.
                    when (returnsApproval) {
                        true -> Text(
                            stringResource(R.string.jd_drawhist_is_the_approved_one),
                            style = MaterialTheme.typography.bodySmall,
                            fontWeight = FontWeight.Medium
                        )
                        false -> Text(
                            stringResource(R.string.jd_drawhist_in_between),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        null -> Unit
                    }
                    OutlinedButton(
                        onClick = { confirming = true },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Filled.Undo, contentDescription = null)
                        Text("  " + stringResource(R.string.jd_drawhist_restore))
                    }
                }
                resolvedAt != null -> Unit
                snapshot == null -> Text(
                    stringResource(R.string.jd_drawhist_no_snapshot),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                run == null -> Text(
                    stringResource(R.string.jd_drawhist_run_gone),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                alreadyBack -> Text(
                    stringResource(R.string.jd_drawhist_put_back_waiting),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                !canEdit -> Text(
                    stringResource(R.string.jd_drawhist_office_only),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                else -> Text(
                    stringResource(R.string.jd_drawhist_not_waiting),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }

    val runSyncId = row.runSyncId
    if (confirming && snapshot != null && runSyncId != null) {
        // Read through the app's own codec rather than counted off the encoded
        // string, so what the dialog promises is what the run will actually
        // carry -- including the old three-part gates FenceCodec still reads.
        val corners = remember(snapshot) {
            FenceCodec.decodePoints(snapshot.drawing.pointsEncoded).size
        }
        val gates = remember(snapshot) {
            FenceCodec.decodeGates(snapshot.drawing.gatesEncoded).size
        }
        val doneMsg = stringResource(R.string.jd_drawhist_done)
        val goneMsg = stringResource(R.string.jd_drawhist_run_gone)
        val alreadyMsg = stringResource(R.string.jd_drawhist_already)
        val resolvedMsg = stringResource(R.string.jd_drawhist_resolved_meanwhile)
        val cannotCheckMsg = stringResource(R.string.jd_drawhist_cannot_check)
        // Formatted here, where the date format for this screen lives, and
        // handed over as text so the feed entry can name the change it undid.
        val changedOn = day(changedAt)
        AlertDialog(
            onDismissRequest = { confirming = false },
            title = { Text(stringResource(R.string.jd_drawhist_confirm_title)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(Space.sm)) {
                    Text(stringResource(R.string.jd_drawhist_confirm_body, label, corners, gates))
                    Text(
                        if (snapshot.typed == null)
                            stringResource(R.string.jd_drawhist_geometry_only)
                        else
                            stringResource(R.string.jd_drawhist_confirm_typed_back)
                    )
                    if (returnsApproval == false) {
                        Text(stringResource(R.string.jd_drawhist_in_between))
                    }
                    Text(stringResource(R.string.jd_drawhist_confirm_approval))
                    Text(
                        stringResource(R.string.jd_drawhist_confirm_needs_online),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        confirming = false
                        viewModel.restoreRunDrawing(
                            row.id, runSyncId, snapshot, changedOn
                        ) { outcome ->
                            android.widget.Toast.makeText(
                                context,
                                when (outcome) {
                                    DrawingRestoreOutcome.DONE -> doneMsg
                                    DrawingRestoreOutcome.RUN_GONE -> goneMsg
                                    DrawingRestoreOutcome.ALREADY_THERE -> alreadyMsg
                                    DrawingRestoreOutcome.RESOLVED_MEANWHILE -> resolvedMsg
                                    DrawingRestoreOutcome.CANNOT_CHECK -> cannotCheckMsg
                                },
                                android.widget.Toast.LENGTH_LONG
                            ).show()
                        }
                    }
                ) { Text(stringResource(R.string.jd_drawhist_confirm_yes)) }
            },
            dismissButton = {
                OutlinedButton(onClick = { confirming = false }) {
                    Text(stringResource(R.string.action_cancel))
                }
            }
        )
    }
}
