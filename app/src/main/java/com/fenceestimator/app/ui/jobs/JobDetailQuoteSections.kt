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
import com.fenceestimator.app.ui.components.LeadSourceField
import com.fenceestimator.app.ui.components.MailReviewDialog
import com.fenceestimator.app.ui.components.Money
import com.fenceestimator.app.ui.components.NewPhotoTarget
import com.fenceestimator.app.ui.components.PhotoFiles
import com.fenceestimator.app.ui.components.PlanGate
import com.fenceestimator.app.ui.components.ProjectStatus
import com.fenceestimator.app.ui.components.TemplateFiller
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.components.describes
import com.fenceestimator.app.ui.components.firstPhone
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
 * The sections on the job screen's Quote tab.
 *
 * Moved out of JobDetailScreen.kt whole, unedited. Which tab a section appears
 * on is decided by SECTION_TABS in JobDetailTabs.kt, not by which file it
 * lives in -- this split is for reading the code, and moving a section between
 * tabs does not require moving it between files.
 */



/**
 * The emails sent and received about this job.
 *
 * Each opens in the app's own email screens, and a new one starts with the
 * customer's address in it and stays with the job.
 *
 * ONLY FOR A LOGIN WITH COMPANY EMAIL. mail_for_job runs under the caller's own
 * rights, so anybody else gets an empty list, and an empty "Email" card would
 * imply a feature that login does not have. A failure is silent for the same reason: this is history
 * beside the job, not the job, and it must never be the reason a job sheet
 * shows an error.
 */
@Composable
internal fun JobMailSection(
    jobSyncId: String,
    customerEmail: String,
    onOpenThread: (String) -> Unit,
    onWrite: (String, String) -> Unit
) {
    var threads by remember(jobSyncId) { mutableStateOf<List<JobMail.Thread>>(emptyList()) }
    LaunchedEffect(jobSyncId) {
        threads = JobMail.forJob(jobSyncId).getOrDefault(emptyList())
    }
    val mayWrite = com.fenceestimator.app.ui.mail.rememberMayUseMail()
    if (threads.isEmpty() && !mayWrite) return

    val dateFormat = remember { SimpleDateFormat("MMM d, h:mm a", Locale.US) }
    JobSectionCard(
        title = stringResource(R.string.jd_section_email),
        icon = Icons.Filled.Email,
        summary = if (threads.isEmpty()) "" else stringResource(R.string.jd_email_count, threads.size)
    ) {
        for (t in threads) {
            Column(Modifier.fillMaxWidth().clickable { onOpenThread(t.id) }.padding(vertical = 8.dp)) {
                Text(t.title, fontWeight = FontWeight.Medium, style = MaterialTheme.typography.bodyMedium)
                if (t.snippet.isNotBlank()) {
                    Text(
                        t.snippet,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 2
                    )
                }
                Text(
                    listOfNotNull(
                        t.participants.firstOrNull()?.takeIf { it.isNotBlank() },
                        // The server sends an ISO instant; a date that cannot
                        // be parsed prints nothing rather than "null" or the
                        // epoch.
                        CloudTime.parseMillis(t.lastMessageAt)?.let { dateFormat.format(Date(it)) },
                        if (t.messageCount > 1) stringResource(R.string.jd_email_messages, t.messageCount) else null,
                    ).joinToString("  ·  "),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
        if (mayWrite) OutlinedButton(
            onClick = { onWrite(customerEmail, jobSyncId) }, modifier = Modifier.fillMaxWidth()
        ) { Text(stringResource(R.string.mail_compose_btn)) }
    }
}


/**
 * The customer's details.
 *
 * Editable only with EDIT_JOBS. Crew used to get the same editable card as
 * the office, marked "Saved automatically", and whatever they typed went up
 * with their whole copy of the job; protect_customer_identity put the name
 * back on the server but still moved updated_at, so the pull then wrote the
 * server's value over the phone while the job was open -- "I opened a job and
 * it erased the name" (4598150b). A phone that cannot change these gets them
 * as plain text, and without SEE_CUSTOMER_CONTACT the phone number and email
 * are not shown at all, as the crew role describes. The server holds the same
 * line (crew_save_job's allowlist, CREW_WRITABLE_JOB_KEYS).
 */
@Composable
internal fun CustomerFields(job: Job, editable: Boolean, showContact: Boolean, showNotes: Boolean, viewModel: JobDetailViewModel) {
    if (!editable) {
        ReadOnlyField(stringResource(R.string.field_customer_name), job.customerName)
        ReadOnlyField(stringResource(R.string.field_address), job.address)
        if (showContact) {
            ReadOnlyField(stringResource(R.string.field_phone), job.phone)
            if (!job.secondPhone.isNullOrBlank()) {
                ReadOnlyField(stringResource(R.string.field_second_phone), job.secondPhone)
                CallSecondPhone(job.secondPhone)
            }
            ReadOnlyField(stringResource(R.string.field_email), job.email)
        }
        // Not behind the notes setting: whoever may open the job may have to get in.
        if (!job.siteAccess.isNullOrBlank()) ReadOnlyField(stringResource(R.string.field_site_access), job.siteAccess)
        if (showNotes && job.notes.isNotBlank()) ReadOnlyField(stringResource(R.string.field_notes), job.notes)
        return
    }
    DraftTextField(
        stableKey = job.id, initialValue = job.customerName, label = stringResource(R.string.field_customer_name),
        modifier = Modifier.fillMaxWidth()
    ) { viewModel.update { j -> j.copy(customerName = it) } }
    AddressAutocompleteField(
        stableKey = job.id, initialValue = job.address, label = stringResource(R.string.field_address),
        modifier = Modifier.fillMaxWidth()
    ) { viewModel.updateAddress(it) }
    DraftTextField(
        stableKey = job.id, initialValue = job.phone, label = stringResource(R.string.field_phone),
        keyboardType = KeyboardType.Phone, modifier = Modifier.fillMaxWidth()
    ) { viewModel.update { j -> j.copy(phone = it) } }
    // Text, not the number pad: "Anna (wife) 555-0100" says whose it is.
    if (job.secondPhone != null) {
        DraftTextField(
            stableKey = job.id, initialValue = job.secondPhone, label = stringResource(R.string.field_second_phone),
            modifier = Modifier.fillMaxWidth()
        ) { viewModel.update { j -> j.copy(secondPhone = it) } }
        if (showContact) CallSecondPhone(job.secondPhone)
    }
    DraftTextField(
        stableKey = job.id, initialValue = job.email, label = stringResource(R.string.field_email),
        keyboardType = KeyboardType.Email, modifier = Modifier.fillMaxWidth()
    ) { viewModel.update { j -> j.copy(email = it) } }
    if (job.siteAccess != null) {
        DraftTextField(
            stableKey = job.id, initialValue = job.siteAccess, label = stringResource(R.string.field_site_access),
            modifier = Modifier.fillMaxWidth()
        ) { viewModel.update { j -> j.copy(siteAccess = it) } }
        Text(
            stringResource(R.string.field_site_access_hint),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
    DraftTextField(
        stableKey = job.id, initialValue = job.notes, label = stringResource(R.string.field_notes),
        minLines = 2, modifier = Modifier.fillMaxWidth()
    ) { viewModel.update { j -> j.copy(notes = it) } }
    LeadSourceField(stableKey = job.id, value = job.referralSource) {
        viewModel.update { j -> j.copy(referralSource = it) }
    }
}

/** Only when there is a number in the text: "ask for Anna" cannot be dialled. */
@Composable
private fun CallSecondPhone(text: String) {
    if (firstPhone(text).isEmpty()) return
    val context = LocalContext.current
    val noApp = stringResource(R.string.jd_action_no_app)
    TextButton(onClick = {
        if (!IntentHelpers.dial(context, text)) {
            android.widget.Toast.makeText(context, noApp, android.widget.Toast.LENGTH_LONG).show()
        }
    }) { Text(stringResource(R.string.field_second_phone_call)) }
}


/**
 * Tax, markup and labor rate.
 *
 * Read-only without EDIT_JOBS, for the same reason as [CustomerFields]: this
 * section is gated on canSeeMoney alone, and the guest demo deliberately
 * carries SEE_MONEY without EDIT_JOBS -- so a visitor could rewrite every
 * figure here with nothing else in the app noticing. The numbers stay on
 * screen either way; only the boxes stop taking a keystroke.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PricingFields(job: Job, editable: Boolean, viewModel: JobDetailViewModel) {
    // Markup and labor are rewritten when a pricing tier is applied, so these
    // must re-seed on a tier change or they'd display stale numbers.
    val tierKey = "${job.id}-${job.pricingTierName}"

    /* WHAT KIND OF JOB THIS IS, first in the card, because it is the question
       you answer before the numbers under it mean anything.

       A label and nothing else: no rule reads it, by his own choice when asked
       whether it should drive different rates. Blank is a real option and the
       starting one -- "Not set" is the truth about every job quoted before the
       question existed, and picking Residential for them would be the app
       inventing a fact. */
    var typeExpanded by remember { mutableStateOf(false) }
    val typeLabels = listOf(
        "" to stringResource(R.string.jd_type_unset),
        "RESIDENTIAL" to stringResource(R.string.jd_type_residential),
        "COMMERCIAL" to stringResource(R.string.jd_type_commercial),
        "OTHER" to stringResource(R.string.jd_type_other),
    )
    ExposedDropdownMenuBox(
        expanded = typeExpanded && editable,
        onExpandedChange = { if (editable) typeExpanded = it },
    ) {
        OutlinedTextField(
            // An unrecognised value is SHOWN, not swallowed: a row written by
            // some future build should read as itself here rather than as
            // "Not set", which would look like data loss.
            value = typeLabels.firstOrNull { it.first == job.jobType }?.second ?: job.jobType,
            onValueChange = {}, readOnly = true, enabled = editable,
            label = { Text(stringResource(R.string.jd_job_type)) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = typeExpanded) },
            modifier = Modifier.fillMaxWidth().menuAnchor()
        )
        DropdownMenu(expanded = typeExpanded && editable, onDismissRequest = { typeExpanded = false }) {
            typeLabels.forEach { (value, label) ->
                DropdownMenuItem(
                    text = { Text(label) },
                    onClick = {
                        typeExpanded = false
                        viewModel.update { j -> j.copy(jobType = value) }
                    }
                )
            }
        }
    }
    Spacer(Modifier.height(Space.sm))
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        DraftNumberField(
            stableKey = job.id, label = stringResource(R.string.jd_tax_rate), initialValue = job.taxRatePercent.toFloat(),
            enabled = editable, modifier = Modifier.weight(1f)
        ) { viewModel.update { j -> j.copy(taxRatePercent = it.toDouble()) } }
        DraftNumberField(
            stableKey = tierKey, label = stringResource(R.string.jd_markup_pct), initialValue = job.markupPercent.toFloat(),
            enabled = editable, modifier = Modifier.weight(1f)
        ) { viewModel.update { j -> j.copy(markupPercent = it.toDouble()) } }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        DraftNumberField(
            stableKey = tierKey, label = stringResource(R.string.jd_labor_per_ft), initialValue = job.laborRatePerFt.toFloat(),
            enabled = editable, modifier = Modifier.weight(1f)
        ) { viewModel.update { j -> j.copy(laborRatePerFt = it.toDouble()) } }
        DraftNumberField(
            stableKey = tierKey, label = stringResource(R.string.jd_labor_flat_fee), initialValue = job.laborFlatFee.toFloat(),
            enabled = editable, modifier = Modifier.weight(1f)
        ) { viewModel.update { j -> j.copy(laborFlatFee = it.toDouble()) } }
    }
    GateRateField(job, editable, viewModel)
}

/** The job's gate rate. It used to sit at the bottom of the teardown section, where nobody looked for it. */
@Composable
private fun GateRateField(job: Job, editable: Boolean, viewModel: JobDetailViewModel) {
    DraftNumberField(
        stableKey = job.id, label = stringResource(R.string.jd_gate_rate),
        initialValue = job.gateRatePerFt.toFloat(),
        enabled = editable, modifier = Modifier.fillMaxWidth()
    ) { viewModel.update { j -> j.copy(gateRatePerFt = it.toDouble()) } }
    Text(
        stringResource(
            R.string.jd_gate_note,
            "%.0f".format(job.gateRatePerFt),
            "%.0f".format(job.gateRatePerFt * 5)
        ),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant
    )
}

/**
 * What taking the old fence out adds to this job, in one line under Pricing.
 *
 * The section this replaces took a card of its own on the job page, for
 * something that is drawn on the drawing. Its fields are all in
 * [TeardownDialog], which the drawing opens too; this line stays because an old
 * fence can be charged by a typed length with nothing drawn, and because a
 * charge nobody can see here is one nobody remembers to take off.
 */
@Composable
internal fun TeardownLine(job: Job, runs: List<FenceRun>, viewModel: JobDetailViewModel, onOpen: () -> Unit) {
    val totals by viewModel.contractTotal.collectAsState()
    val drawnForFree = !job.teardownEnabled && runs.any { it.isTeardown }
    // On with no fee, rate or length is the same free teardown as off.
    val chargesNothing = job.teardownEnabled && totals.teardownCost <= 0.0
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(
            when {
                chargesNothing -> stringResource(R.string.draw_teardown_charge_nothing)
                job.teardownEnabled -> stringResource(R.string.jd_teardown_line_on, Money.format(totals.teardownCost))
                drawnForFree -> stringResource(R.string.draw_teardown_charge_off)
                else -> stringResource(R.string.jd_teardown_line_off)
            },
            style = MaterialTheme.typography.bodyMedium,
            color = if (drawnForFree || chargesNothing) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.weight(1f)
        )
        TextButton(onClick = onOpen) { Text(stringResource(R.string.jd_teardown_amounts)) }
    }
}

/**
 * Every teardown field in one window, opened from the job's Pricing card and
 * from the drawing. Each box saves as it is typed, so the only button closes it.
 */
@Composable
internal fun TeardownDialog(
    job: Job, runs: List<FenceRun>, totals: EstimateEngine.Totals, editable: Boolean,
    update: ((Job) -> Job) -> Unit, onDismiss: () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.jd_section_teardown)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                TeardownFields(job, runs, totals, editable, update)
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_done)) } }
    )
}


/**
 * Read-only without EDIT_JOBS, same reason as [PricingFields] -- this section
 * lives behind canSeeMoney alone, which the guest demo has without EDIT_JOBS.
 *
 * Applying a tier is an action, not a value -- it rewrites the rate fields
 * below on the spot -- so without [editable] the dropdown comes off entirely
 * rather than sitting there disabled, the same as the job screen already
 * hides its delete button. The tier actually in force still shows, as plain
 * text, so nothing about the job's current pricing is hidden.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun TierFields(job: Job, tiers: List<PricingTier>, editable: Boolean, viewModel: JobDetailViewModel) {
    if (!editable) {
        ReadOnlyField(
            stringResource(R.string.jd_apply_tier),
            job.pricingTierName.ifBlank { stringResource(R.string.jd_tier_custom) }
        )
    } else {
        var expanded by remember { mutableStateOf(false) }
        ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
            OutlinedTextField(
                value = job.pricingTierName.ifBlank { stringResource(R.string.jd_tier_custom) }, onValueChange = {}, readOnly = true,
                label = { Text(stringResource(R.string.jd_apply_tier)) },
                trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
                modifier = Modifier.fillMaxWidth().menuAnchor()
            )
            DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                tiers.forEach { tier ->
                    DropdownMenuItem(text = { Text(tier.name) }, onClick = { viewModel.applyTier(tier); expanded = false })
                }
            }
        }
    }
    // Keyed on the tier name as well as the job: applying a tier rewrites these
    // values, and a field keyed only on job.id would keep showing the old
    // numbers because the draft is seeded once and never re-read.
    val tierKey = "${job.id}-${job.pricingTierName}"
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        DraftNumberField(
            stableKey = tierKey, label = stringResource(R.string.jd_discount_pct), initialValue = job.discountPercent.toFloat(),
            enabled = editable, modifier = Modifier.weight(1f)
        ) { viewModel.update { j -> j.copy(discountPercent = it.toDouble()) } }
        // The job minimum is deliberately not offered. One floor is enough:
        // the labour minimum beside this does the work, and the job floor only
        // ever fires on a discounted small job -- where it silently puts the
        // total back and the discount does nothing. The field and the engine
        // rule both remain for companies that have set one.
        DraftNumberField(
            stableKey = job.id, label = stringResource(R.string.jd_min_labor_charge), initialValue = job.minimumLaborCharge.toFloat(),
            enabled = editable, modifier = Modifier.weight(1f)
        ) { viewModel.update { j -> j.copy(minimumLaborCharge = it.toDouble()) } }
    }
    if (job.pricingTierName.isNotBlank()) {
        Text(
            stringResource(
                R.string.jd_tier_summary,
                job.pricingTierName,
                // The string already carries its own "$" -- Money.format is
                // still the one place that decides the number after it, so a
                // four-figure rate reads "1,250.00" here too, not "1250.00".
                Money.format(job.laborRatePerFt).removePrefix("$"),
                "%.0f".format(job.markupPercent)
            ) +
                if (job.discountPercent > 0) " · " + stringResource(R.string.jd_tier_summary_discount, "%.0f".format(job.discountPercent)) else "",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.primary
        )
    }
}


/**
 * Read-only without EDIT_JOBS, same reason as [PricingFields].
 *
 * [totals] are the live ones, for the one figure this section could never show:
 * the footage the teardown charge is actually being applied to. Taken from the
 * same computation the estimate is summed from, so a number named here cannot
 * drift away from the number being charged.
 */
@Composable
internal fun TeardownFields(
    job: Job, runs: List<FenceRun>, totals: EstimateEngine.Totals, editable: Boolean, update: ((Job) -> Job) -> Unit
) {
    // A run drawn and flagged as the old fence coming out bills nothing on
    // its own -- Include teardown below is a second, separate switch. Without
    // this warning a perfectly drawn teardown run just sits there excluded
    // from the new fence's footage, quietly billing zero for removing the
    // old one, until whoever quoted the job notices the switch is off.
    if (runs.any { it.isTeardown } && !job.teardownEnabled) {
        Card(
            Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)
        ) {
            Text(
                stringResource(R.string.jd_teardown_run_not_billed),
                modifier = Modifier.padding(12.dp),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onErrorContainer
            )
        }
        Spacer(Modifier.height(8.dp))
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(stringResource(R.string.jd_include_teardown), modifier = Modifier.weight(1f))
        Switch(
            checked = job.teardownEnabled,
            enabled = editable,
            onCheckedChange = { update { j -> j.copy(teardownEnabled = it) } }
        )
    }
    // What this switch does to the money, which is the whole of its effect:
    // with it off the engine forces the teardown charge to zero, and every
    // figure below stops reaching the price. The four fee fields are hidden
    // while it is off, so an owner who filled them in on a previous visit had
    // nothing on the screen telling him whether they were still being
    // charged -- and a charge you cannot see is a charge you forget to
    // collect. Named in money rather than in words about the switch, because
    // the question being asked here is what the job is billing.
    if (!job.teardownEnabled) {
        Text(
            // Money.format decides the figure, not a literal in the string --
            // same reason as jd_tier_summary: the three translations must not
            // each get their own opinion about how a dollar amount is written.
            stringResource(R.string.jd_teardown_off_note, Money.format(0.0)),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
    if (job.teardownEnabled) {
        // Which footage the charge below is being applied to, named in the
        // same order of preference the charge itself uses. Nothing here ever
        // said where the number came from, so an owner who had already drawn
        // the old fence arrived at an empty length box and typed the figure a
        // second time -- which is how one section came to read as two places
        // to answer the same question. A charge that shows its own basis
        // stops looking like a duplicate of the drawing.
        //
        // The drawn figure is the engine's own teardown footage rather than a
        // length worked out again here, so the figure named cannot disagree
        // with the figure charged.
        val drawnTeardownFt = EstimateEngine.teardownLinearFeet(job, runs)
        val teardownRunCount = runs.count { it.isTeardown }
        val teardownRunsPhrase = androidx.compose.ui.res.pluralStringResource(
            R.plurals.jd_teardown_runs, teardownRunCount, teardownRunCount
        )
        val newFenceFt = "%.0f".format(totals.billableLinearFeet)
        val basis = when {
            job.teardownFeet > 0.0 && drawnTeardownFt > 0f -> stringResource(
                R.string.jd_teardown_basis_typed_over_drawn,
                "%.0f".format(job.teardownFeet), teardownRunsPhrase, "%.0f".format(drawnTeardownFt)
            )
            job.teardownFeet > 0.0 ->
                stringResource(R.string.jd_teardown_basis_typed, "%.0f".format(job.teardownFeet))
            drawnTeardownFt > 0f -> stringResource(
                R.string.jd_teardown_basis_drawn, teardownRunsPhrase, "%.0f".format(drawnTeardownFt)
            )
            // Nothing typed and nothing drawn: the charge falls back to the
            // new fence's own footage, which is what every job meant before
            // the typed field existed. With no footage anywhere on the job it
            // is the flat fee and the haul fee alone -- worth saying, because
            // a rate per foot standing against nothing reads as a bug.
            totals.billableLinearFeet <= 0f ->
                stringResource(R.string.jd_teardown_basis_no_length_at_all)
            // A teardown run that exists but carries no length yet resolves to
            // zero and lands here, exactly as if it had never been drawn. Left
            // unsaid, that zero reads as a real measurement of the old fence.
            teardownRunCount > 0 -> stringResource(
                R.string.jd_teardown_basis_run_no_length, teardownRunsPhrase, newFenceFt
            )
            else -> stringResource(R.string.jd_teardown_basis_new_fence, newFenceFt)
        }
        Card(
            Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)
        ) {
            Text(
                basis,
                modifier = Modifier.padding(12.dp),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            DraftNumberField(
                stableKey = job.id, label = stringResource(R.string.jd_teardown_flat_fee), initialValue = job.teardownFlatFee.toFloat(),
                enabled = editable, modifier = Modifier.weight(1f)
            ) { update { j -> j.copy(teardownFlatFee = it.toDouble()) } }
            DraftNumberField(
                stableKey = job.id, label = stringResource(R.string.jd_teardown_per_ft), initialValue = job.teardownRatePerFt.toFloat(),
                enabled = editable, modifier = Modifier.weight(1f)
            ) { update { j -> j.copy(teardownRatePerFt = it.toDouble()) } }
        }
        DraftNumberField(
            stableKey = job.id, label = stringResource(R.string.jd_haul_fee), initialValue = job.trashHaulFee.toFloat(),
            enabled = editable, modifier = Modifier.fillMaxWidth()
        ) { update { j -> j.copy(trashHaulFee = it.toDouble()) } }
        // The old fence is not always the new fence. Typed rather than drawn:
        // the owner knows it is 80 ft without tracing it, and a separate
        // drawing layer was more ceremony than the answer deserves.
        //
        // Labelled as an override rather than as a length, because the length
        // is already answered above whenever the old fence was drawn, and an
        // empty box under an answered question reads as a second question.
        // Any figure greater than zero here is taken in preference to the
        // drawn footage, so "override" is what this field does, not a hint.
        DraftNumberField(
            stableKey = job.id, label = stringResource(R.string.jd_teardown_length_override),
            initialValue = job.teardownFeet.toFloat(),
            enabled = editable, modifier = Modifier.fillMaxWidth()
        ) { update { j -> j.copy(teardownFeet = it.toDouble()) } }
        Text(
            stringResource(R.string.jd_teardown_override_note),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        // What the four fee fields above come to, line by line, in the order
        // they are read: the flat fee, the rate standing against the footage
        // it is actually multiplied by, the haul fee, and the charge they add
        // up to. Until this box every one of those was arithmetic the owner
        // had to do in his head from a rate and a length that was never shown
        // -- which is how a section that is the ONLY way to charge for taking
        // an old fence out came to read as five boxes with no visible effect
        // on the price, and nearly got deleted for it.
        //
        // Display only. The three component lines mirror the engine's own
        // three terms off the same job row and the same resolved footage, and
        // the bottom line is the engine's own teardownCost rather than their
        // sum -- so the figure named here as the charge cannot drift away
        // from the figure the estimate is summed from. No price is decided in
        // this file.
        val resolvedTeardownFt = when {
            job.teardownFeet > 0.0 -> job.teardownFeet
            drawnTeardownFt > 0f -> drawnTeardownFt.toDouble()
            else -> totals.billableLinearFeet.toDouble()
        }
        // Which of the three fallbacks is in play, said again in four words
        // beside the money. The long version sits in the basis card at the
        // top of the section, but the money box has to answer it on its own:
        // this is the line the owner reads when he is checking a price, and
        // "180 ft" with no source is exactly the figure he retyped by hand
        // because he could not tell where it came from.
        val feetSource = when {
            job.teardownFeet > 0.0 -> stringResource(R.string.jd_teardown_feet_from_typed)
            drawnTeardownFt > 0f -> stringResource(R.string.jd_teardown_feet_from_drawn)
            else -> stringResource(R.string.jd_teardown_feet_from_new_fence)
        }
        Spacer(Modifier.height(8.dp))
        Card(
            Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer)
        ) {
            Column(Modifier.padding(12.dp)) {
                MoneyLine(stringResource(R.string.jd_teardown_line_flat), job.teardownFlatFee)
                MoneyLine(
                    stringResource(
                        R.string.jd_teardown_line_per_ft,
                        // The string carries its own "$" -- Money.format still
                        // decides the number after it, so a four-figure rate
                        // reads "1,250.00" here and not "1250.00".
                        Money.format(job.teardownRatePerFt).removePrefix("$"),
                        "%.0f".format(resolvedTeardownFt)
                    ),
                    job.teardownRatePerFt * resolvedTeardownFt
                )
                MoneyLine(stringResource(R.string.jd_teardown_line_haul), job.trashHaulFee)
                MoneyLine(
                    stringResource(R.string.jd_teardown_line_total),
                    totals.teardownCost,
                    bold = true
                )
                Text(
                    // A rate per foot standing against nothing reads as a bug,
                    // so say that is what is happening instead of printing
                    // "x 0 ft" and leaving it to be interpreted.
                    if (resolvedTeardownFt <= 0.0) stringResource(R.string.jd_teardown_no_feet_note)
                    else stringResource(
                        R.string.jd_teardown_feet_from,
                        "%.0f".format(resolvedTeardownFt),
                        feetSource
                    ),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSecondaryContainer
                )
            }
        }
    }
}


@Composable
/** Button wording for where a step gets finished, or null if it's finished right here. */
internal fun stageDestination(action: StageAction): String? = when (action) {
    StageAction.DRAW -> stringResource(R.string.jd_go_to_draw)
    StageAction.ESTIMATE -> stringResource(R.string.jd_go_to_estimate)
    StageAction.CREW_VIEW -> stringResource(R.string.jd_go_to_crew_view)
    StageAction.PAYMENT -> stringResource(R.string.jd_go_to_payment)
    StageAction.HOA -> stringResource(R.string.jd_go_to_hoa)
    StageAction.SCHEDULE -> stringResource(R.string.jd_go_to_scheduling)
    StageAction.NONE -> null
}


@Composable
internal fun ProjectProgressSection(
    job: Job,
    punchListClear: Boolean,
    profile: BusinessProfile,
    billableTotal: Double,
    onGoToStage: (StageAction) -> Unit
) {
    val context = LocalContext.current
    val jobComplete = job.status == JobStatus.COMPLETED && punchListClear
    val stages = remember(job, punchListClear, billableTotal) {
        ProjectStatus.stages(job, jobComplete, billableTotal)
    }

    var openStage by remember { mutableStateOf<com.fenceestimator.app.ui.components.ProjectStage?>(null) }

    val doneCount = stages.count { it.done }
    Text(
        stringResource(R.string.jd_steps_done, doneCount, stages.size),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant
    )
    androidx.compose.material3.LinearProgressIndicator(
        progress = { doneCount.toFloat() / stages.size },
        modifier = Modifier.fillMaxWidth()
    )

    stages.forEach { stage ->
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier
                .fillMaxWidth()
                .clickable { openStage = stage }
                .padding(vertical = 2.dp)
        ) {
            Icon(
                if (stage.done) Icons.Filled.CheckCircle else Icons.Filled.RadioButtonUnchecked,
                contentDescription = null,
                tint = when {
                    stage.done -> MaterialTheme.colorScheme.primary
                    stage.current -> MaterialTheme.colorScheme.secondary
                    else -> MaterialTheme.colorScheme.onSurfaceVariant
                }
            )
            Text(
                "  " + stringResource(stage.labelRes),
                modifier = Modifier.weight(1f),
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = if (stage.current) FontWeight.SemiBold else FontWeight.Normal,
                color = if (stage.done || stage.current) MaterialTheme.colorScheme.onSurface
                    else MaterialTheme.colorScheme.onSurfaceVariant
            )
            if (stage.current) {
                Text(
                    stringResource(R.string.jd_next),
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.secondary
                )
            }
        }
    }

    openStage?.let { stage ->
        AlertDialog(
            onDismissRequest = { openStage = null },
            title = { Text(stringResource(stage.labelRes)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        stringResource(if (stage.done) R.string.jd_stage_done else if (stage.current) R.string.jd_stage_next else R.string.jd_stage_not_done),
                        fontWeight = FontWeight.Medium,
                        color = if (stage.done) MaterialTheme.colorScheme.primary
                            else MaterialTheme.colorScheme.onSurface
                    )
                    Text(stringResource(stage.guidanceRes), style = MaterialTheme.typography.bodyMedium)
                }
            },
            // Every step knows where it gets done; taking you there beats
            // describing it and leaving you to find the screen yourself.
            confirmButton = {
                val destination = stageDestination(stage.action)
                if (destination != null && !stage.done) {
                    Button(onClick = { openStage = null; onGoToStage(stage.action) }) {
                        Text(destination)
                    }
                } else {
                    Button(onClick = { openStage = null }) { Text(stringResource(R.string.jd_got_it)) }
                }
            },
            dismissButton = {
                if (stageDestination(stage.action) != null && !stage.done) {
                    OutlinedButton(onClick = { openStage = null }) { Text(stringResource(R.string.jd_close)) }
                }
            }
        )
    }
    Text(
        stringResource(R.string.jd_send_update_hint),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant
    )
    val updateSubject = stringResource(R.string.jd_update_subject)
    // The update, composed and waiting to be read over. Null until the email
    // button is pressed; the press itself sends nothing.
    var updateLetter by remember { mutableStateOf<String?>(null) }
    // The update goes out as plain SMS/email text, so the resources are
    // resolved right here, through the context, at the moment it is built.
    val resolve: (Int, List<Any>) -> String =
        { res, args -> context.getString(res, *args.toTypedArray()) }
    val words = context.resources.configuration.locales[0]
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        OutlinedButton(
            onClick = {
                IntentHelpers.openSmsDraft(context, job.phone, ProjectStatus.asMessage(job, jobComplete, profile.businessName, billableTotal, words, resolve))
            },
            enabled = job.phone.isNotBlank(),
            modifier = Modifier.weight(1f)
        ) { Text(stringResource(R.string.jd_text_update)) }
        // EMAILED BY FENCEFLOW, under the company's name. The text button
        // beside it still hands its words to the phone's texting app, which
        // is all that can be done for a text.
        OutlinedButton(
            onClick = {
                updateLetter = ProjectStatus.asMessage(job, jobComplete, profile.businessName, billableTotal, words, resolve)
            },
            enabled = job.email.isNotBlank(),
            modifier = Modifier.weight(1f)
        ) { Text(stringResource(R.string.jd_email_update)) }
    }
    updateLetter?.let { composed ->
        MailReviewDialog(
            title = stringResource(R.string.mail_send_title_update),
            to = job.email,
            subject = updateSubject,
            initialBody = composed,
            jobSyncId = job.syncId,
            onDismiss = { updateLetter = null },
            // The update records nothing on the job, so there is nothing to
            // stamp; the dialog closes back onto the job screen it opened
            // from, which is the page he was on.
            onSent = { updateLetter = null }
        )
    }
}


/**
 * The quote link's key, fetched at the moment of sharing rather than synced.
 *
 * The token is a live credential -- whoever holds it can read the quote and
 * approve it. Keeping it out of the phone's database means a lost handset's
 * local data cannot leak every customer's quote link; the phone asks for one
 * token, for one job, when its owner presses Send.
 */
@kotlinx.serialization.Serializable
internal data class QuoteTokenRow(
    @kotlinx.serialization.SerialName("quote_token") val quoteToken: String? = null,
)


@kotlinx.serialization.Serializable
internal data class QuoteSentPatch(
    @kotlinx.serialization.SerialName("quote_sent_at") val quoteSentAt: String,
)

/** EncodeDefault, or a serializer told to drop defaults would send an empty update. */
@OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)
@kotlinx.serialization.Serializable
internal data class QuoteStatusPatch(
    @kotlinx.serialization.EncodeDefault
    @kotlinx.serialization.SerialName("status") val status: String = "SENT",
)
