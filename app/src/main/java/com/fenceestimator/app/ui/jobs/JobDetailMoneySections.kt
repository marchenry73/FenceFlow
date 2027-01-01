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
import com.fenceestimator.app.data.wordsAreSigned
import com.fenceestimator.app.data.PhotoKind
import com.fenceestimator.app.data.PricingTier
import com.fenceestimator.app.ui.components.AddressAutocompleteField
import com.fenceestimator.app.ui.components.DraftNumberField
import com.fenceestimator.app.ui.components.DraftTextField
import com.fenceestimator.app.ui.components.EmptyState
import com.fenceestimator.app.ui.components.GenericViewModelFactory
import com.fenceestimator.app.ui.components.IntentHelpers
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
 * The sections on the job screen's Money tab.
 *
 * Moved out of JobDetailScreen.kt whole, unedited.
 *
 * EVERY SECTION IN HERE IS BEHIND SEE_MONEY, and the gates that put it there
 * are at the emitters in JobDetailScreen.kt, not in this file. Nothing here
 * decides who may see a figure; JobTabAssignmentTest holds that the money
 * sections are all gated and that a crew account is therefore offered no Money
 * tab at all.
 */

/** One label-and-figure line in the cancellation card. */
@Composable
internal fun CancelRow(label: String, value: String, strong: Boolean = false) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Text(
            label,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = if (strong) FontWeight.Bold else FontWeight.Normal
        )
        Text(
            value,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = if (strong) FontWeight.Bold else FontWeight.Normal
        )
    }
}


@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PaymentFields(job: Job, profile: BusinessProfile, viewModel: JobDetailViewModel) {
    // Read up front: every money-writing control in this section needs it,
    // starting with the payment status dropdown right below. Re-read locally
    // rather than threaded in, the same way HoaFields and CrewFields already
    // do further up this file.
    val paymentApp = currentApp()
    val session by paymentApp.session.state.collectAsState()
    // None of the fields below asked about a permission at all before this --
    // they sat here unconditionally under canSeeMoney, so the guest demo's
    // SEE_MONEY was enough to rewrite every one of them. There is no
    // permission for "what the customer is asked for up front" that a real
    // company role should also lose, so this asks the guest question
    // directly, the same way RunEditScreen's fields do.
    val editable = !session.isGuestDemo

    /* THE PAYMENT STATUS IS NARROWER, as of 20 Nov 2026.

       Declaring a job paid is not the same act as setting its deposit, and
       SEE_MONEY -- a READ -- was gating both. A manager or a salesperson
       could set the payment status directly, with no payment anywhere and no
       ledger row, and the job then dropped out of accounts receivable. The
       server refuses that write now (record_money_trusted(), in
       supabase_a4_record_money_is_a_write_permission.sql) and this hides the
       control, because a dropdown whose choice is quietly put back on the
       next sync is worse than no dropdown.

       Deliberately NOT gated on REQUEST_PAYMENT: recording a cash or check
       payment in the Payments list is a different act that leaves a row
       saying who took the money, and a manager may still do it. The deposit
       field and the suggested-deposit button below stay on `editable` for
       the same reason -- a deposit is a price, not money received. */
    val canSetPaymentStatus = editable && session.canRecordMoney
    var expanded by remember { mutableStateOf(false) }
    if (canSetPaymentStatus) {
        ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
            OutlinedTextField(
                value = job.paymentStatus.label(), onValueChange = {}, readOnly = true,
                label = { Text(stringResource(R.string.jd_payment_status)) },
                trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
                modifier = Modifier.fillMaxWidth().menuAnchor()
            )
            DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                PaymentStatus.values().forEach { status ->
                    DropdownMenuItem(
                        text = { Text(status.label()) },
                        onClick = { viewModel.update { j -> j.copy(paymentStatus = status) }; expanded = false }
                    )
                }
            }
        }
    } else {
        ReadOnlyField(stringResource(R.string.jd_payment_status), job.paymentStatus.label())
    }
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        if (editable) {
            // ROUNDED AT THE BOUNDARY, not in the field. DraftNumberField is
            // Float-backed and shared with the run, settings and survey
            // screens, so a deposit typed with cents came back as float32:
            // 1234.56 arrives as 1234.5599365234375, and that is what got
            // stored, synced, capped, subtracted and printed. The field is not
            // changed (its Float surface belongs to four other screens);
            // instead the one write that stores money takes it to cents, which
            // is exact for any deposit this trade will ever see -- float32
            // carries about seven significant digits, so the error at
            // $100,000.00 is well under half a cent.
            DraftNumberField(
                stableKey = job.id,
                label = stringResource(R.string.jd_deposit_amount), initialValue = job.depositAmount.toFloat(),
                modifier = Modifier.weight(1f)
            ) { typed ->
                viewModel.update { j ->
                    // Typed by hand, so it stops being the app's figure and
                    // stops following the price. There is no way back to
                    // automatic by design: a number somebody chose is theirs.
                    j.copy(
                        depositAmount = EstimateEngine.roundToCents(typed.toDouble()),
                        depositIsAuto = false
                    )
                }
            }
        } else {
            Box(Modifier.weight(1f)) {
                ReadOnlyField(stringResource(R.string.jd_deposit_amount), Money.format(job.depositAmount))
            }
        }

        // Once a card has actually been charged, this stops being a field you
        // fill in and becomes a record of what happened. Typing over it would
        // not correct anything -- Stripe would still hold the real figure --
        // it would just create a disagreement that surfaces when the customer
        // queries the bill.
        // netPaid, so this agrees with "Paid so far" further down the same
        // screen. Showing the gross figure here meant a refunded job displayed
        // two different "paid" numbers a few inches apart.
        OutlinedTextField(
            value = Money.format(JobMoney.netPaid(job)),
            onValueChange = {},
            readOnly = true,
            enabled = false,
            label = { Text(stringResource(R.string.jd_total_paid)) },
            supportingText = {
                Text(
                    stringResource(if (job.paymentsFromProcessor) R.string.jd_paid_auto_updates else R.string.jd_paid_use_record)
                )
            },
            modifier = Modifier.weight(1f)
        )
    }

    if (job.refundedAmount > 0.0) {
        Text(
            stringResource(R.string.jd_refunded_amount, Money.format(job.refundedAmount).removePrefix("$")) +
                if (job.refundReason.isNotBlank()) " -- ${job.refundReason}" else "",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.error,
            modifier = Modifier.padding(top = 4.dp)
        )
    }

    // A deposit that doesn't cover materials means buying the customer's fence
    // with your own money, so offer the covering figure in one tap.
    val materialCost by viewModel.materialCost.collectAsState()
    // Read here so the figures below recompose when a change order is signed:
    // billableTotal adds extra work signed since acceptance.
    val orders by viewModel.changeOrders.collectAsState()

    // Offered, never filled in by itself. This used to write the materials
    // figure into the deposit on its own the first time there was one
    // (autoFillDepositFromMaterials) -- whatever snapshot the takeoff showed
    // at that moment became the customer's deposit, for good, tied to no
    // agreed price. See JobDetailViewModel.suggestedDeposit.
    //
    // suggestedDeposit() is already net of what has been paid, and returns zero
    // once payments cover materials -- so this disappears rather than asking for
    // money that has already changed hands. It is also capped at what is still
    // owed on the price that stands, so it can never ask for more than that.
    // The suggestion's OWN capped flag, not a second derivation of it. This
    // line used to re-derive the uncapped figure as ceil((materials - paid)/10)
    // * 10 -- the rounding rule as it stood a month ago -- so under the
    // next-$100-plus-$100 rule the "all that is still owed" label could never
    // win: the rule's figure is always at least $100 above a next-$10 round,
    // so the comparison was false even when the cap had bitten.
    val suggestion = viewModel.depositSuggestion()
    val suggested = suggestion.amount
    val paidSoFar = JobMoney.netPaid(job)
    val suggestionIsCapped = suggestion.capped
    // SHOWN WHENEVER THERE IS A DIFFERENT FIGURE TO OFFER, part paid or not.
    //
    // There used to be a third condition -- job.depositAmount < materialCost --
    // which took the button away as soon as the stored deposit reached the
    // material cost. After a part payment that is exactly when it is wanted:
    // the suggestion is CUMULATIVE (what has been collected plus what still
    // has to be), so once anything is paid the figure to store climbs past the
    // materials and the button that would set it vanished. "Set deposit should
    // show regardless if it is part paid" is that condition, in his words.
    //
    // Nothing is written by showing it. It is a button he presses; the stored
    // figure stays the cumulative one every reader subtracts netPaid from, and
    // pressing it marks the deposit as HIS -- depositIsAuto goes false -- so it
    // stops following the price from then on.
    if (suggested > 0.0 && kotlin.math.abs(job.depositAmount - suggested) > 0.005) {
        // An action, not a value -- nothing to show read-only, so it comes
        // off entirely for the guest demo. The note underneath stays: it is
        // the materials figure, not a control.
        if (editable) {
            OutlinedButton(
                onClick = { viewModel.applySuggestedDeposit() },
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    // Exact to the cent in BOTH branches. Capped, it is the
                    // price; uncapped, it is money already paid plus the
                    // rule's whole-dollar figure -- and money already paid can
                    // carry cents, so "%.0f" would have shown a button that
                    // stores a different number from the one it names.
                    if (suggestionIsCapped) stringResource(R.string.jd_set_deposit_capped, Money.format(suggested).removePrefix("$"))
                    // Part paid: name BOTH figures. What gets stored is still
                    // the cumulative one -- every reader works out what is
                    // outstanding as asked minus paid, so storing "the rest"
                    // would quietly ask for it twice -- but the figure he cares
                    // about is what is left to collect, and a button naming
                    // only the larger number reads as asking for the whole
                    // deposit over again.
                    else if (paidSoFar > 0.005) stringResource(
                        R.string.jd_set_deposit_rest,
                        Money.format(suggested).removePrefix("$"),
                        Money.format(suggested - paidSoFar).removePrefix("$")
                    )
                    else stringResource(R.string.jd_set_deposit_covers, Money.format(suggested).removePrefix("$"))
                )
            }
        }
        Text(
            if (paidSoFar > 0.005)
                stringResource(
                    R.string.jd_materials_partly_paid,
                    Money.format(materialCost).removePrefix("$"),
                    Money.format(paidSoFar).removePrefix("$"),
                    Money.format(materialCost - paidSoFar).removePrefix("$")
                )
            else
                stringResource(R.string.jd_materials_come_to, Money.format(materialCost).removePrefix("$")),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
    val context = LocalContext.current
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    var creatingLink by remember { mutableStateOf(false) }
    var linkError by remember { mutableStateOf<String?>(null) }
    // Null until a link is made this session: test and live links look identical,
    // and the difference is whether a real card gets charged.
    var liveLink by remember { mutableStateOf<Boolean?>(null) }

    // Everything billable is now derived from the estimate net of refunds, in
    // JobMoney, so the screen, the PDF and the payment link cannot disagree.

    // ---- One contract figure, derived from the estimate ----
    //
    // The deposit used to be a number typed by hand with nothing checking it
    // against the estimate, and the payment link billed that. So the customer
    // could be charged a figure the estimate never said. Everything below hangs
    // off the estimate total instead, and anything that disagrees with it is
    // called out rather than quietly billed.
    val totals by viewModel.contractTotal.collectAsState()
    // The figure the customer is billed against (JobMoney.billableTotal): the
    // price they accepted, plus extra work they have signed since, once they
    // have accepted -- the live estimate only until then. Everything below
    // used to take the live estimate, which kept moving after acceptance
    // (a catalog price, a regenerated takeoff, a reverted quantity), so the
    // balance, the payment request and the "deposit is more than the job"
    // check all moved with it. The quote page and the payment link read the
    // same figure now, through the contract_total JobSync pushes.
    val liveTotal = totals.grandTotal
    val anchored = JobMoney.anchoredTotal(job, orders)
    val billable = anchored ?: liveTotal
    // A cancelled job is measured against what was kept, so the balance below
    // is the refund or the rest of the fee, never the price of a fence nobody
    // is building. With no figure from the office yet, the price is shown as
    // before and nothing is asked for (requestAmount).
    val keptOnCancel = if (job.cancelledAt != null && job.cancellationRetained != null)
        JobMoney.owedAgainst(job, billable) else null
    // Cancelled, and nobody has said what was kept: no balance to show or collect.
    val balanceUnknown = job.cancelledAt != null && keptOnCancel == null
    val contractTotal = keptOnCancel ?: billable
    val netPaid = JobMoney.netPaid(job)
    val stillOwed = JobMoney.stillOwed(job, contractTotal)

    // The backend books the money; this decides whether that finishes the job.
    // It has the contract total and the server does not.
    LaunchedEffect(job.amountPaid, job.refundedAmount, contractTotal) {
        viewModel.reconcilePaymentStatus()
    }

    // Pull the moment this screen is looked at.
    //
    // Opening the job and finding a stale figure sent people to Settings to
    // press Sync and then back again -- at which point the app has taught them
    // it cannot be trusted without being nursed. The screen that shows money is
    // the one screen that should never be showing yesterday's answer.
    LaunchedEffect(job.id) { paymentApp.autoSync.requestSync() }

    // While a payment link is out and unpaid, check often.
    //
    // The push notification is the fast path, but it only fires if notifications
    // are allowed and Firebase can reach the phone. Someone watching this screen
    // waiting for a customer to pay is the one moment where a fifteen-minute
    // heartbeat is plainly too slow, so poll while they are actually looking --
    // and stop the moment they leave, which is what makes this affordable.
    val awaitingPayment = job.paymentLinkUrl.isNotBlank() && stillOwed > 0.005
    if (awaitingPayment) {
        LaunchedEffect(job.id) {
            while (true) {
                kotlinx.coroutines.delay(20_000)
                paymentApp.autoSync.requestSync()
            }
        }
    }
    // Neither is a mistake on a cancelled job: the balance line says what goes back.
    val depositOverContract = keptOnCancel == null && contractTotal > 0.0 && job.depositAmount > contractTotal + 0.005
    val paidOverContract = keptOnCancel == null && JobMoney.overpaid(job, contractTotal)

    if (contractTotal > 0.0 || keptOnCancel != null) {
        Card(
            Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer)
        ) {
            Column(Modifier.padding(12.dp)) {
                MoneyLine(
                    stringResource(
                        when {
                            keptOnCancel != null -> R.string.jd_cancel_kept
                            anchored != null -> R.string.jd_accepted_price
                            else -> R.string.jd_contract_total
                        }
                    ),
                    contractTotal
                )
                // Both figures when they part company, so nobody wonders which
                // one is real: the accepted price is what is billed, and the
                // estimate moving since changes nothing until the customer
                // agrees to it (a signed change order, or a new approval).
                if (keptOnCancel == null && anchored != null && kotlin.math.abs(liveTotal - anchored) > 0.005) {
                    Text(
                        stringResource(
                            R.string.jd_accepted_vs_estimate,
                            Money.format(liveTotal).removePrefix("$")
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSecondaryContainer
                    )
                }
                // With a refund in play the lines have to SUM: paid gross,
                // minus refunded, equals kept. The old box put the net figure
                // on the "Paid so far" line and then listed the refund under
                // it anyway -- so reading top to bottom subtracted the refund
                // twice and arrived at a number that matched nothing below.
                if (job.refundedAmount > 0.005) {
                    MoneyLine(stringResource(R.string.jd_paid_in_total), job.amountPaid)
                    MoneyLine(stringResource(R.string.jd_refunded), -job.refundedAmount)
                    MoneyLine(stringResource(R.string.jd_kept_after_refunds), netPaid)
                } else {
                    MoneyLine(stringResource(R.string.jd_paid_so_far), netPaid)
                }
                // Signed, not floored. An overpaid customer used to read as
                // "Still owed $0.00", which hides the fact that money is owed
                // the other way -- and that is a thing to act on before they
                // ask for it.
                val balance = JobMoney.balance(job, contractTotal)
                if (balance < -0.005) {
                    MoneyLine(stringResource(R.string.jd_you_owe_customer), -balance, bold = true)
                } else if (!balanceUnknown) {
                    MoneyLine(stringResource(R.string.jd_still_owed), balance.coerceAtLeast(0.0), bold = true)
                }

                // COLLECT IN CASH APP, with the balance already in the link.
                //
                // March, 6 Nov 2026: "I want for it to automatically pull up
                // the Cash App with the amount already on there", then "Yes add
                // it to my phone too" -- the customer's side of this has been
                // live on the quote page for a while (quote.html's cashAppLink,
                // built from dueNow()). This is the same URL, built by the same
                // rule, for the person standing in the garden.
                //
                // Shown only when Cash App is switched ON, the tag is one a URL
                // can be built from, and there is actually money owed. A button
                // that opened Cash App asking for nothing, or opened a stranger's
                // Cash App, is worse than no button -- see CashApp.link.
                //
                // It does NOT mark anything paid. Cash App tells us nothing
                // about whether the money moved, so the payment is still
                // recorded by hand; a tap that settled the job would read as
                // paid while nothing arrived.
                run {
                    val cashAppContext = LocalContext.current
                    val cache by paymentApp.settingsStore.paymentMethods
                        .collectAsState(initial = com.fenceestimator.app.data.PaymentMethodsCache())
                    val methods = remember(cache.methodsJson) {
                        com.fenceestimator.app.data.PaymentMethodRules.canon(
                            com.fenceestimator.app.data.PaymentMethodRules.parseOrNull(cache.methodsJson)
                        )
                    }
                    val owed = if (balanceUnknown) 0.0 else balance.coerceAtLeast(0.0)
                    val link = remember(methods.cashAppOn, methods.cashAppTag, owed) {
                        if (methods.cashAppOn) com.fenceestimator.app.data.CashApp.link(methods.cashAppTag, owed)
                        else null
                    }
                    if (link != null && owed > 0.005) {
                        OutlinedButton(
                            onClick = {
                                cashAppContext.startActivity(
                                    android.content.Intent(
                                        android.content.Intent.ACTION_VIEW,
                                        android.net.Uri.parse(link)
                                    )
                                )
                            },
                            modifier = Modifier.fillMaxWidth().padding(top = 8.dp)
                        ) {
                            Text(stringResource(R.string.jd_collect_in_cash_app, Money.format(owed)))
                        }
                    }
                }
                if (job.amountPaid > 0.0) {
                    Text(
                        when {
                            balance < -0.005 ->
                                stringResource(R.string.jd_overpaid_by, Money.format(-balance))
                            balance <= 0.005 -> stringResource(R.string.jd_paid_in_full)
                            else -> stringResource(R.string.jd_card_payments_auto)
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSecondaryContainer
                    )
                }
                // Against an accepted price, the extra work in it is what was
                // signed since acceptance; anything before is already inside
                // the figure the customer accepted.
                val extraWork = if (anchored != null) JobMoney.extraWorkSinceAcceptance(job, orders)
                    else totals.changeOrderCost
                if (keptOnCancel == null && extraWork > 0.0) {
                    Text(
                        stringResource(R.string.jd_includes_extra_work, Money.format(extraWork).removePrefix("$")),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSecondaryContainer
                    )
                }
            }
        }
        if (depositOverContract || paidOverContract) {
            Card(
                Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)
            ) {
                Column(Modifier.padding(12.dp)) {
                    Text(
                        if (paidOverContract)
                            stringResource(
                                R.string.jd_paid_over_contract,
                                Money.format(netPaid).removePrefix("$"),
                                Money.format(contractTotal).removePrefix("$")
                            )
                        else
                            stringResource(
                                R.string.jd_deposit_over_contract,
                                Money.format(job.depositAmount).removePrefix("$"),
                                Money.format(contractTotal).removePrefix("$")
                            ),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onErrorContainer
                    )
                    if (paidOverContract) {
                        Text(
                            stringResource(R.string.jd_give_back, Money.format(JobMoney.refundable(job, contractTotal)).removePrefix("$")),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onErrorContainer,
                            modifier = Modifier.padding(top = 6.dp)
                        )
                    }
                }
            }
        }

        // Neither control asked about a permission at all before a previous
        // wave gated them on REQUEST_PAYMENT and RECORD_REFUNDS -- a mistake,
        // because those permissions were meant to answer a role question
        // (who may do this) and got pressed into answering a different one
        // (is this a guest) too, which narrowed both: a manager lost
        // RefundControl (REQUEST_PAYMENT was never the same permission as
        // RECORD_REFUNDS) and sales lost RecordPaymentControl outright,
        // neither one asked for. The fix after that wave deleted the
        // permission check outright instead of restoring the RIGHT one, which
        // went too far the other way: every role holding SEE_MONEY -- Sales
        // and Manager included, neither of which holds RECORD_REFUNDS -- could
        // then issue a refund from inside this same canSeeMoney section.
        //
        // A later call left RecordPaymentControl with no permission check of
        // its own, on the reasoning that Sales recording a payment it already
        // priced is ordinary. That reasoning was wrong: the server's
        // payment_records_write_needs_request_payment policy requires
        // REQUEST_PAYMENT ("ask customers for money") to insert a payment
        // row, and Sales does not hold REQUEST_PAYMENT by default -- so the
        // app was showing Sales a button the server would refuse, a fake
        // feature with extra steps. RecordPaymentControl now asks
        // session.canRequestPayment, the same permission the server checks.
        //
        // RefundControl checked RECORD_REFUNDS alone -- the permission whose
        // own description is literally "give money back on a job" -- but a
        // refund is written as a NEGATIVE payment_records row, and the live
        // payment_records_write_needs_request_payment policy (read from the
        // linked project on 2026-09-28, not just from the patch file that
        // introduced it) requires BOTH permissions for that row:
        //
        //   with_check: has_permission('REQUEST_PAYMENT')
        //       and (amount >= 0 or has_permission('RECORD_REFUNDS'))
        //
        // By default nobody holds RECORD_REFUNDS without also holding
        // REQUEST_PAYMENT -- Owner holds both (Permission.ALL), Accountant
        // holds both, Manager/Sales/Foreman/Crew hold neither -- so an
        // unmodified company never hit this. But RECORD_REFUNDS can be
        // granted to a specific person by override independently of
        // REQUEST_PAYMENT (SessionManager's per-person adjustment on top of
        // the role default), and doing that recreates exactly the bug just
        // fixed above on RecordPaymentControl: a control the server refuses.
        // So RefundControl is now gated on both permissions, matching the
        // server exactly. After this change: Owner and Accountant (both
        // permissions by default) can press both Record Payment and Refund;
        // Manager holds REQUEST_PAYMENT but not RECORD_REFUNDS, so it can
        // press Record Payment but not Refund; Sales, Foreman and Crew hold
        // neither by default and see neither button. Nobody in the guest
        // demo sees either button, same as before.
        if (editable) {
            if (session.canRequestPayment) {
                RecordPaymentControl(job = job, contractTotal = contractTotal, viewModel = viewModel)
            }
            if (session.canRecordRefunds && session.canRequestPayment) {
                RefundControl(job = job, contractTotal = contractTotal, viewModel = viewModel)
            }
        }
        Spacer(Modifier.height(8.dp))
    }

    // Stripe runs through the backend, so there is no key on this phone to set
    // up and nothing to leak if the phone is lost.
    //
    // What to charge, in the order a job actually goes: the unpaid part of the
    // deposit first, then whatever the estimate says is still owed. Falling
    // back to the deposit alone was how a final payment could be billed at the
    // deposit figure instead of the balance.
    // The old fallback was "the deposit", which is how a fully paid job still
    // offered to charge $5,730 -- the original deposit, for money already
    // collected. There is no case where the right answer is a figure from
    // earlier in the job: it is always what is left.
    // Card payments are sold with the Crew plan. The server refuses the link
    // call for Solo companies, so showing these controls would only ever show
    // an error message. Cash and check recording above is every plan's. A
    // Solo owner sees a locked note explaining that, rather than the section
    // simply not being here.
    PlanGate(
        allowed = com.fenceestimator.app.ui.components.LocalEntitlements.current.cardPayments,
        feature = stringResource(R.string.jobpolish_feature_card_payments),
        plan = stringResource(R.string.plan_crew)
    ) {
    val paymentDescription = stringResource(R.string.jd_payment_description, job.address.ifBlank { job.customerName })
    val askAgainst = JobMoney.owedAgainst(job, billable)
    val requestAmount = JobMoney.nextRequestAmount(job, askAgainst)
    val requestLabel = JobMoney.nextRequestLabel(job, askAgainst)

    // The button below calls create-payment-link, which mints a live Stripe
    // (or Square) checkout link -- money moving, not money merely displayed.
    // Its "office, signed in" door checks the signed-in profile's ROLE
    // directly (supabase/functions/create-payment-link/index.ts):
    //
    //   if (!["OWNER", "MANAGER"].includes(profile.role))
    //     return json({ error: "Only an owner or manager can request payment" }, 403)
    //
    // Read live from the Postgres catalog on 2026-09-29 (pg_get_functiondef
    // against has_permission() and company_allowed(), the two functions that
    // sit beside this check) to confirm neither is consulted here at all --
    // this is a bare role test, not the permission system has_permission()
    // implements for everything else. Before this, this screen showed the
    // button to anyone holding canSeeMoney -- Sales, Accountant, the guest
    // demo -- with nothing stopping a tap from reaching the server and being
    // refused: a fake feature with extra steps, the same class this file
    // already fixed once below for RecordPaymentControl and RefundControl.
    //
    // REQUEST_PAYMENT alone is NOT the fix: has_permission(), read the same
    // way, grants REQUEST_PAYMENT to ACCOUNTANT by default, and the edge
    // function would still 403 an Accountant who holds it -- gating on the
    // permission alone is the same class of mismatch one step over, just
    // moved from a role name to a permission name. So this asks about BOTH:
    // the literal role the server tests (because that is what actually
    // decides), AND the permission (because the server never looks at a
    // per-person override at all here -- role alone decides -- so an owner
    // who has deliberately revoked REQUEST_PAYMENT from one specific Owner-
    // or Manager-role account, via AccessScreen's per-person adjustment,
    // still has that revocation respected on this phone even though the
    // server itself would still accept the request). Both conditions can
    // only narrow this further than the server's own rule, never reopen the
    // fake-feature gap being closed.
    //
    // Nothing here hides the MONEY: the contract total / paid / still-owed
    // card above, the existing payment-link field and stale-link warning,
    // and the text/email share buttons for a link already made are all
    // outside this check and stay visible to Sales and Accountant exactly as
    // before -- only the control that mints a NEW link is gated. Seeing a
    // balance is not the same thing as being able to bill it.
    // The entitlement is already enforced by the wrapper this sits inside;
    // naming it here too keeps the whole condition in one expression, and in
    // the one place the quote email asks the same question.
    val canMintPaymentLink = PaymentLinkGate.mayMint(
        cardPaymentsAllowed = com.fenceestimator.app.ui.components.LocalEntitlements.current.cardPayments,
        canRequestPayment = session.canRequestPayment,
        role = session.role,
    )
    if (canMintPaymentLink) {
        Button(
            onClick = {
                scope.launch {
                    creatingLink = true
                    linkError = null
                    val result = PaymentsApi.createPaymentLink(
                        jobSyncId = job.syncId,
                        amountDollars = requestAmount,
                        kind = if (requestLabel == "balance") PaymentsApi.Kind.FINAL
                        else PaymentsApi.Kind.DEPOSIT,
                        description = paymentDescription
                    )
                    creatingLink = false
                    when (result) {
                        is PaymentsApi.Result.Ok -> {
                            liveLink = result.liveMode
                            viewModel.update { j ->
                                j.copy(paymentLinkUrl = result.url, paymentLinkAmount = requestAmount)
                            }
                        }
                        is PaymentsApi.Result.Failed -> linkError = result.reason
                    }
                }
            },
            // No payment is asked for before the customer has accepted the quote
            // -- a drawn signature or an online approval, either one. Money
            // requested against an unaccepted estimate is money argued about later.
            enabled = !creatingLink && requestAmount >= 0.50 &&
                com.fenceestimator.app.estimate.JobMoney.isAccepted(job),
            modifier = Modifier.fillMaxWidth()
        ) {
            Text(
                when {
                    creatingLink -> stringResource(R.string.jd_creating_link)
                    requestAmount >= 0.50 -> stringResource(R.string.jd_request_by_card, Money.format(requestAmount).removePrefix("$"), requestLabel)
                    else -> stringResource(R.string.jd_request_payment_by_card)
                }
            )
        }
        // A grey button with no reason reads as the app being broken.
        if (!com.fenceestimator.app.estimate.JobMoney.isAccepted(job)) {
            Text(
                stringResource(R.string.jd_payment_after_signature),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    } else {
        // No button offered rather than one that would only ever come back
        // refused -- same reasoning as jd_only_owner_deletes further down
        // this file. The track that added this gate left the sentence as a
        // plain English literal because it did not own the strings files and
        // an R.string id with no entry in values/values-es/values-fr breaks
        // the whole build. The gate closed that handover instead of carrying
        // it: jd_paylink_owner_manager_only now exists in all three locales
        // (values, values-es, values-fr strings_jobs_polish.xml), so a
        // Spanish- or French-speaking manager is told why the button is gone
        // in their own language rather than in English. The wording matches
        // the server's own refusal message word for word, so nothing shown
        // here is new information, only shown sooner and without a tap.
        Text(
            stringResource(R.string.jd_paylink_owner_manager_only),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
    // This has to sit right under the button, outside the Square block below.
    // It used to live inside it, so with Square unconfigured a failed request
    // printed nothing at all and the button looked simply dead.
    linkError?.let { problem ->
        Text(
            problem,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.error
        )
    }
    liveLink?.let { isLive ->
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(
                containerColor = if (isLive) MaterialTheme.colorScheme.errorContainer
                else MaterialTheme.colorScheme.secondaryContainer
            )
        ) {
            Text(
                stringResource(if (isLive) R.string.jd_live_mode else R.string.jd_test_mode),
                modifier = Modifier.padding(12.dp),
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = FontWeight.Medium,
                color = if (isLive) MaterialTheme.colorScheme.onErrorContainer
                else MaterialTheme.colorScheme.onSecondaryContainer
            )
        }
        Spacer(Modifier.height(8.dp))
    }
    Text(
        stringResource(R.string.jd_stripe_explain),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant
    )
    if (requestAmount < 0.50) {
        Text(
            stringResource(R.string.jd_set_deposit_hint),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }

    if (editable) {
        DraftTextField(
            stableKey = job.id, initialValue = job.paymentLinkUrl,
            label = stringResource(R.string.jd_payment_link),
            modifier = Modifier.fillMaxWidth()
        ) { viewModel.update { j -> j.copy(paymentLinkUrl = it) } }
    } else {
        ReadOnlyField(stringResource(R.string.jd_payment_link), job.paymentLinkUrl)
    }
    Text(
        stringResource(R.string.jd_payment_link_hint),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant
    )
    // A Stripe link is locked to the amount it was made for. Once the price
    // moves, sending the old one charges the customer the wrong total, so say
    // so loudly rather than letting it go out quietly.
    val linkIsStale = job.paymentLinkUrl.isNotBlank() &&
        job.paymentLinkAmount > 0.0 &&
        kotlin.math.abs(job.paymentLinkAmount - requestAmount) > 0.005
    if (linkIsStale) {
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)
        ) {
            Column(Modifier.padding(12.dp)) {
                Text(
                    stringResource(
                        R.string.jd_link_stale,
                        Money.format(job.paymentLinkAmount).removePrefix("$"),
                        Money.format(requestAmount).removePrefix("$")
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onErrorContainer
                )
                Text(
                    stringResource(R.string.jd_link_stale_hint),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onErrorContainer
                )
            }
        }
        Spacer(Modifier.height(8.dp))
    }

    // WHERE THE PAYMENT LINK GOES NOW.
    //
    // There were two buttons here -- Text Link and Email Link -- that sent the
    // link to the customer on its own, in a message of its own, which had to be
    // remembered and sent separately from the quote every time. They are gone:
    // "you can remove the sms link and email link in the app."
    //
    // The link reaches her on the QUOTE instead. quote-view reads
    // payment_link_url for the job and the quote page draws it as the first row
    // of "How to pay", so Send quote sends the way to pay with it.
    //
    // THAT IS ALSO SAFER, not just fewer buttons. A payment link bills the
    // figure it was created for and goes on billing it after the price moves --
    // which is why these buttons had to be disabled whenever linkIsStale, and
    // why an email already in her inbox could still carry a link asking for
    // last week's money. The page is re-read every time she opens it, so
    // quote-view can refuse to show a link whose amount no longer matches what
    // is due, every time, instead of only at the moment somebody pressed send.
    //
    // The link, the field above and the stale warning all stay exactly as they
    // were. Nothing about the money moved.
    }

    androidx.compose.foundation.layout.Spacer(Modifier.height(4.dp))
    if (editable) {
        DraftNumberField(
            stableKey = job.id, label = stringResource(R.string.jd_tip_label),
            initialValue = job.tipAmount.toFloat(),
            modifier = Modifier.fillMaxWidth()
        ) { viewModel.update { j -> j.copy(tipAmount = it.toDouble()) } }
    } else {
        ReadOnlyField(stringResource(R.string.jd_tip_label), Money.format(job.tipAmount))
    }
    if (job.tipAmount > 0.0) {
        Text(
            stringResource(R.string.jd_tip_recorded, Money.format(job.tipAmount).removePrefix("$")),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }

    if (job.isInvoiced) {
        Text(
            stringResource(R.string.jd_invoice_generated),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    } else {
        Text(
            stringResource(R.string.jd_invoice_hint),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}


@Composable
internal fun ExpensesSection(expenses: List<Expense>, canDelete: Boolean, editable: Boolean, viewModel: JobDetailViewModel) {
    var showAdd by remember { mutableStateOf(false) }
    // One tap of the X used to remove an expense outright -- no confirmation
    // -- even though it is a real cost feeding this job's profit. Asked
    // first now, and told it can be brought back from Deleted Items.
    var deletingExpense by remember { mutableStateOf<Expense?>(null) }
    val total = expenses.sumOf { it.amount }

    if (expenses.isEmpty()) {
        Text(
            stringResource(R.string.jd_no_expenses),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    } else {
        expenses.forEach { expense ->
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(Modifier.weight(1f)) {
                    Text(expense.description.ifBlank { expense.category.label() }, fontWeight = FontWeight.Medium)
                    Text(
                        expense.category.label(),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Text(Money.format(expense.amount))
                if (canDelete) {
                    IconButton(onClick = { deletingExpense = expense }) {
                        Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.jd_remove_expense))
                    }
                }
            }
        }
        Text(stringResource(R.string.jd_total_expenses, Money.format(total).removePrefix("$")), fontWeight = FontWeight.Medium)
    }
    // An action, not a value -- nothing to show read-only, so it comes off
    // entirely for the guest demo rather than sitting there disabled, the
    // same convention the delete button above already follows.
    if (editable) {
        OutlinedButton(onClick = { showAdd = true }, modifier = Modifier.fillMaxWidth()) {
            Icon(Icons.Filled.Add, contentDescription = null)
            Text("  " + stringResource(R.string.jd_add_expense))
        }
    }

    if (showAdd) {
        AddExpenseDialog(
            onConfirm = { category, description, amount ->
                viewModel.addExpense(category, description, amount)
                showAdd = false
            },
            onDismiss = { showAdd = false }
        )
    }

    deletingExpense?.let { expense ->
        AlertDialog(
            onDismissRequest = { deletingExpense = null },
            title = { Text(stringResource(R.string.jd_delete_expense_title)) },
            text = {
                Text(
                    stringResource(
                        R.string.jd_delete_expense_body,
                        Money.format(expense.amount),
                        expense.description.ifBlank { expense.category.label() }
                    )
                )
            },
            confirmButton = {
                Button(onClick = { viewModel.deleteExpense(expense); deletingExpense = null }) {
                    Text(stringResource(R.string.action_delete))
                }
            },
            dismissButton = {
                OutlinedButton(onClick = { deletingExpense = null }) { Text(stringResource(R.string.action_cancel)) }
            }
        )
    }
}


@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun AddExpenseDialog(onConfirm: (ExpenseCategory, String, Double) -> Unit, onDismiss: () -> Unit) {
    var category by remember { mutableStateOf(ExpenseCategory.OTHER) }
    var description by remember { mutableStateOf("") }
    var amountText by remember { mutableStateOf("") }
    var expanded by remember { mutableStateOf(false) }
    val amount = com.fenceestimator.app.ui.components.typedAmount(amountText) ?: 0.0

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.jd_add_expense)) },
        text = {
            Column {
                ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
                    OutlinedTextField(
                        value = category.label(), onValueChange = {}, readOnly = true,
                        label = { Text(stringResource(R.string.jd_category)) },
                        trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
                        modifier = Modifier.fillMaxWidth().menuAnchor()
                    )
                    DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                        ExpenseCategory.values().forEach { c ->
                            DropdownMenuItem(text = { Text(c.label()) }, onClick = { category = c; expanded = false })
                        }
                    }
                }
                androidx.compose.foundation.layout.Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = description, onValueChange = { description = it },
                    label = { Text(stringResource(R.string.est_description)) }, modifier = Modifier.fillMaxWidth()
                )
                androidx.compose.foundation.layout.Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = amountText, onValueChange = { amountText = it },
                    label = { Text(stringResource(R.string.jd_amount)) },
                    keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            // Gated on a positive amount, the same way RefundControl below is
            // (`enabled = amount > 0.0 && !tooMuch`). This button had no gate
            // and a `?: 0.0` behind it, so a blank box, a half-typed "." or a
            // stray letter all recorded a $0 expense -- a row on the job's
            // costs that says a cost was entered and names no money.
            Button(
                enabled = amount > 0.0,
                onClick = { onConfirm(category, description, amount) }
            ) { Text(stringResource(R.string.action_add)) }
        },
        dismissButton = { OutlinedButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) } }
    )
}


@Composable
internal fun ChangeOrdersSection(orders: List<ChangeOrder>, canDelete: Boolean, editable: Boolean, viewModel: JobDetailViewModel) {
    var showAdd by remember { mutableStateOf(false) }
    var editingOrder by remember { mutableStateOf<ChangeOrder?>(null) }
    var signingOrder by remember { mutableStateOf<ChangeOrder?>(null) }
    // This used to delete on one tap of the close icon -- no confirmation --
    // even though a signed change order can carry a customer's signature and
    // the extra money that signature authorised. Asked first now, and told
    // it can be brought back from Deleted Items, because it can.
    var deletingOrder by remember { mutableStateOf<ChangeOrder?>(null) }
    val dateFormat = com.fenceestimator.app.ui.components.rememberDayText(com.fenceestimator.app.ui.components.DayText.DATE)
    val totals by viewModel.contractTotal.collectAsState()

    // The running total sits here on purpose. The quote lives on the Estimate
    // screen, so approving extra work here appeared to change nothing at all.
    if (orders.isNotEmpty()) {
        Card(
            modifier = Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer)
        ) {
            Column(Modifier.padding(12.dp)) {
                val jobNow by viewModel.job.collectAsState()
                // Once a price is accepted, the "+" line is what moves that
                // price -- extra work signed since -- so it adds up to the new
                // total under it. It showed every order's cost (unsigned ones,
                // and ones already inside the accepted price) above a total
                // that had not moved: "+$900" over the same figure as before.
                val j = jobNow
                val anchored = j?.let { JobMoney.anchoredTotal(it, orders) }
                val extra = if (j != null && anchored != null) JobMoney.extraWorkSinceAcceptance(j, orders) else totals.changeOrderCost
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(stringResource(R.string.jd_extra_work_approved), color = MaterialTheme.colorScheme.onSecondaryContainer)
                    Text(
                        "+" + Money.format(extra) +
                            if (anchored == null && totals.changeOrderFeet > 0) "  " + stringResource(R.string.jd_plus_feet_paren, "%.0f".format(totals.changeOrderFeet)) else "",
                        fontWeight = FontWeight.Medium,
                        color = MaterialTheme.colorScheme.onSecondaryContainer
                    )
                }
                // The same figure the payment section bills against: once the
                // customer has accepted a price, the new total is that price
                // plus extra work signed since, not the live recompute.
                val newTotal = anchored ?: totals.grandTotal
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(stringResource(R.string.jd_new_contract_total), fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onSecondaryContainer)
                    Text(
                        Money.format(newTotal),
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onSecondaryContainer
                    )
                }
                Text(
                    stringResource(R.string.jd_extra_feet_note),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSecondaryContainer
                )
            }
        }
        Spacer(Modifier.height(8.dp))
    }

    if (orders.isEmpty()) {
        Text(
            stringResource(R.string.jd_no_change_orders),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    } else {
        orders.forEach { order ->
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(order.description.ifBlank { stringResource(R.string.jd_extra_work) }, fontWeight = FontWeight.Medium)
                            val plusFeet = if (order.additionalFeet > 0) stringResource(R.string.jd_plus_feet, "%.0f".format(order.additionalFeet)) + "  ·  " else ""
                            Text(
                                buildString {
                                    append(plusFeet)
                                    append(Money.format(order.additionalCost))
                                    append("  ·  ${dateFormat.format(Date(order.createdAt))}")
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        // An action with nothing to show read-only, so it
                        // comes off entirely for the guest demo -- the
                        // description and cost above stay visible either way.
                        if (editable) {
                            IconButton(onClick = { editingOrder = order }) {
                                Icon(Icons.Filled.Edit, contentDescription = stringResource(R.string.jd_edit_change_order))
                            }
                        }
                        if (canDelete) {
                            IconButton(onClick = { deletingOrder = order }) {
                                Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.jd_remove_change_order))
                            }
                        }
                    }
                    if (order.materialCost > 0) {
                        Text(
                            stringResource(R.string.jd_includes_materials, Money.format(order.materialCost).removePrefix("$")),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    // Signed on another phone or on the quote page: the drawing comes
                    // down after the row, and may not have arrived. Signed all the same.
                    if (order.wordsAreSigned) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            if (order.signatureImagePath != null) AsyncImage(
                                model = order.signatureImagePath,
                                contentDescription = null,
                                modifier = Modifier.height(36.dp).weight(1f)
                            )
                            Text(
                                order.signedAt?.let { stringResource(R.string.jd_signed_on, dateFormat.format(Date(it))) }.orEmpty(),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    } else if (editable) {
                        Button(onClick = { signingOrder = order }, modifier = Modifier.fillMaxWidth()) {
                            Text(stringResource(R.string.jd_get_signature))
                        }
                    }
                }
            }
        }
        val signedTotal = orders.filter { it.wordsAreSigned }.sumOf { it.additionalCost }
        Text(stringResource(R.string.jd_approved_extra_work, Money.format(signedTotal).removePrefix("$")), fontWeight = FontWeight.Medium)
    }

    if (editable) {
        OutlinedButton(onClick = { showAdd = true }, modifier = Modifier.fillMaxWidth()) {
            Icon(Icons.Filled.Add, contentDescription = null)
            Text("  " + stringResource(R.string.jd_add_change_order))
        }
    }

    editingOrder?.let { order ->
        val context = androidx.compose.ui.platform.LocalContext.current
        val wordsKept = stringResource(R.string.jd_words_are_signed)
        AddChangeOrderDialog(
            existing = order,
            onConfirm = { description, feet, cost, materials ->
                viewModel.updateChangeOrder(order, description, feet, cost, materials) {
                    android.widget.Toast.makeText(context, wordsKept, android.widget.Toast.LENGTH_LONG).show()
                }
                editingOrder = null
            },
            onDismiss = { editingOrder = null }
        )
    }

    deletingOrder?.let { order ->
        AlertDialog(
            onDismissRequest = { deletingOrder = null },
            title = { Text(stringResource(R.string.jd_delete_change_order_title)) },
            text = {
                Text(
                    if (order.wordsAreSigned) stringResource(R.string.jd_delete_change_order_signed_body, Money.format(order.additionalCost))
                    else stringResource(R.string.jd_delete_change_order_body, Money.format(order.additionalCost))
                )
            },
            confirmButton = {
                Button(onClick = { viewModel.deleteChangeOrder(order); deletingOrder = null }) {
                    Text(stringResource(R.string.action_delete))
                }
            },
            dismissButton = {
                OutlinedButton(onClick = { deletingOrder = null }) { Text(stringResource(R.string.action_cancel)) }
            }
        )
    }

    if (showAdd) {
        AddChangeOrderDialog(
            onConfirm = { description, feet, cost, materials ->
                viewModel.addChangeOrder(description, feet, cost, materials)
                showAdd = false
            },
            onDismiss = { showAdd = false }
        )
    }

    signingOrder?.let { order ->
        com.fenceestimator.app.ui.components.SignaturePadDialog(
            onSave = { path -> viewModel.signChangeOrder(order, path); signingOrder = null },
            onDismiss = { signingOrder = null }
        )
    }
}


@Composable
internal fun AddChangeOrderDialog(
    existing: ChangeOrder? = null,
    onConfirm: (String, Double, Double, Double) -> Unit,
    onDismiss: () -> Unit
) {
    var description by remember { mutableStateOf(existing?.description ?: "") }
    var feetText by remember { mutableStateOf(existing?.additionalFeet?.takeIf { it > 0 }?.toString() ?: "") }
    var costText by remember { mutableStateOf(existing?.additionalCost?.takeIf { it > 0 }?.toString() ?: "") }
    var materialText by remember { mutableStateOf(existing?.materialCost?.takeIf { it > 0 }?.toString() ?: "") }

    val cost = com.fenceestimator.app.ui.components.typedAmount(costText) ?: 0.0
    // Refused, not read as zero: "1,250" of materials used to be recorded as none.
    val typedMaterials = com.fenceestimator.app.ui.components.typedAmount(materialText)
    val typedFeet = com.fenceestimator.app.ui.components.typedAmount(feetText)
    val materials = typedMaterials ?: 0.0
    val materialsTooHigh = materials > cost && cost > 0.0
    // The words the customer signed for stand as long as the signature does
    // (ChangeOrder.withTerms, and r121 on the server).
    val wordsSigned = existing != null && existing.wordsAreSigned && existing.additionalFeet == (typedFeet ?: 0.0) &&
        existing.additionalCost == cost && existing.materialCost == materials

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(if (existing == null) R.string.jd_additional_work_auth else R.string.jd_edit_change_order_title)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                OutlinedTextField(
                    value = if (wordsSigned) existing?.description.orEmpty() else description,
                    onValueChange = { description = it },
                    enabled = !wordsSigned,
                    supportingText = if (wordsSigned) { { Text(stringResource(R.string.jd_words_are_signed)) } } else null,
                    label = { Text(stringResource(R.string.jd_whats_added)) }, minLines = 2, modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = feetText, onValueChange = { feetText = it },
                    label = { Text(stringResource(R.string.jd_additional_feet)) },
                    isError = typedFeet == null,
                    supportingText = if (typedFeet == null) { { Text(stringResource(R.string.num_amount_refused)) } } else null,
                    keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = costText, onValueChange = { costText = it },
                    label = { Text(stringResource(R.string.jd_total_charged)) },
                    keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = materialText, onValueChange = { materialText = it },
                    label = { Text(stringResource(R.string.jd_of_that_materials)) },
                    isError = materialsTooHigh || typedMaterials == null,
                    supportingText = if (typedMaterials == null) { { Text(stringResource(R.string.num_amount_refused)) } } else null,
                    keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth()
                )
                Text(
                    stringResource(if (materialsTooHigh) R.string.jd_materials_too_high else R.string.jd_materials_note),
                    style = MaterialTheme.typography.bodySmall,
                    color = if (materialsTooHigh) MaterialTheme.colorScheme.error
                    else MaterialTheme.colorScheme.onSurfaceVariant
                )
                if (existing?.wordsAreSigned == true) {
                    Spacer(Modifier.height(8.dp))
                    Text(
                        stringResource(R.string.jd_signature_clears),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error
                    )
                }
            }
        },
        confirmButton = {
            Button(
                onClick = {
                    onConfirm(
                        description,
                        typedFeet ?: 0.0,
                        cost,
                        materials
                    )
                },
                // A description AND money. Gated on the description alone,
                // this accepted a signed change order charging nothing: extra
                // work authorised on the job, counted into the contract total
                // at $0, and billed for nothing. Same gate as RefundControl.
                enabled = description.isNotBlank() && cost > 0.0 && !materialsTooHigh &&
                    typedMaterials != null && typedFeet != null
            ) { Text(stringResource(if (existing == null) R.string.action_add else R.string.action_save)) }
        },
        dismissButton = { OutlinedButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) } }
    )
}


/**
 * Recording money handed back.
 *
 * Deliberately an explicit action rather than letting the paid figure be edited
 * down. Sync keeps the larger payment figure so a race can never erase money,
 * which means "just type a smaller number" cannot work -- and should not: a
 * refund is a thing that happened, with a date and a reason, not a correction
 * to a number. The customer may ask about it a year from now.
 */
@Composable
internal fun RefundControl(job: Job, contractTotal: Double, viewModel: JobDetailViewModel) {
    val netPaid = JobMoney.netPaid(job)
    if (netPaid <= 0.005) return

    var showDialog by remember { mutableStateOf(false) }
    val overpaid = JobMoney.refundable(job, contractTotal)

    OutlinedButton(
        onClick = { showDialog = true },
        modifier = Modifier.fillMaxWidth()
    ) { Text(stringResource(R.string.jd_record_refund)) }

    if (showDialog) {
        // Pre-filled with the overpayment when there is one, because that is
        // the figure being given back in the overwhelmingly common case.
        var amountText by remember {
            // Locale.US, because this string is PARSED back by toDoubleOrNull.
            // On a Spanish or French phone the default locale writes "39916,85",
            // the parse fails, and the prefilled refund silently became zero.
            mutableStateOf(if (overpaid > 0.005) "%.2f".format(java.util.Locale.US, overpaid) else "")
        }
        var reason by remember { mutableStateOf("") }
        val amount = com.fenceestimator.app.ui.components.typedAmount(amountText) ?: 0.0
        val tooMuch = amount > netPaid + 0.005
        // Stripe and Square book their own refunds: typed here as well, the
        // customer is asked for the money a second time. Only a warning, a
        // second refund of the same amount is possible.
        val ledger by viewModel.payments.collectAsState()
        val alreadyBooked = com.fenceestimator.app.estimate.refundAlreadyBooked(ledger, amount)

        AlertDialog(
            onDismissRequest = { showDialog = false },
            title = { Text(stringResource(R.string.jd_record_refund)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        stringResource(R.string.jd_collected_so_far, Money.format(netPaid).removePrefix("$")),
                        style = MaterialTheme.typography.bodyMedium
                    )
                    OutlinedTextField(
                        value = amountText,
                        onValueChange = { amountText = com.fenceestimator.app.ui.components.amountKeys(it) },
                        label = { Text(stringResource(R.string.jd_refund_amount)) },
                        isError = tooMuch,
                        supportingText = if (tooMuch) {
                            { Text(stringResource(R.string.jd_refund_too_much)) }
                        } else null,
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = reason,
                        onValueChange = { reason = it },
                        label = { Text(stringResource(R.string.jd_reason)) },
                        placeholder = { Text(stringResource(R.string.jd_reason_placeholder)) },
                        modifier = Modifier.fillMaxWidth()
                    )
                    // Said plainly, because it is the part people get wrong: the
                    // app records the refund, it does not move the money.
                    Text(
                        stringResource(R.string.jd_refund_note),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    if (alreadyBooked) {
                        Text(
                            stringResource(R.string.jd_refund_already, Money.format(amount).removePrefix("$")),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.error
                        )
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = amount > 0.0 && !tooMuch,
                    onClick = {
                        viewModel.recordRefund(amount, reason.trim())
                        showDialog = false
                    }
                ) { Text(stringResource(if (alreadyBooked) R.string.jd_add_anyway else R.string.jd_record)) }
            },
            dismissButton = {
                OutlinedButton(onClick = { showDialog = false }) { Text(stringResource(R.string.action_cancel)) }
            }
        )
    }
}


/**
 * Tells you when the customer's signature no longer covers the job.
 *
 * The failure this prevents is quiet and expensive: the layout gets redrawn
 * after the customer signs, and the signature on file stays attached to a price
 * and a length that no longer exist. Nobody notices until the bill is queried,
 * and by then the signed document actively contradicts the invoice.
 */
@Composable
internal fun StaleSignatureBanner(
    job: Job,
    contractTotal: Double,
    linearFeet: Float,
    // False for the guest demo -- see the call site (SECTION_PAYMENT, above)
    // for why canSeeMoney alone is not enough here. Gates only the action:
    // the reason the signature is stale is read-only information and stays
    // visible either way.
    canReSign: Boolean,
    onGetNewSignature: () -> Unit
) {
    if (!JobMoney.signatureIsStale(job, contractTotal, linearFeet)) return

    Card(
        Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)
    ) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                stringResource(R.string.jd_stale_sig_title),
                style = MaterialTheme.typography.titleSmall,
                color = MaterialTheme.colorScheme.onErrorContainer
            )
            val reason = JobMoney.staleSignatureReasonParts(job, contractTotal, linearFeet)
                .map { (res, args) -> stringResource(res, *args.toTypedArray()) }
                .joinToString(" " + stringResource(R.string.eng2_reason_joiner) + " ")
            Text(
                stringResource(
                    R.string.jd_stale_sig_body,
                    job.customerName.ifBlank { stringResource(R.string.jd_the_customer) },
                    reason
                ),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onErrorContainer
            )
            if (canReSign) {
                Button(onClick = onGetNewSignature, modifier = Modifier.fillMaxWidth()) {
                    Text(stringResource(R.string.jd_get_new_signature))
                }
            }
        }
    }
}


/**
 * Logging money taken in person.
 *
 * Deliberately an "add" rather than an editable total. A typed total is a number
 * anyone can overwrite: type 500 on a job that already had a 500 deposit banked
 * and the second replaces the first instead of adding to it, and the job now
 * says the customer owes 500 they have already paid. Card payments post
 * themselves through the change feed, so every route into this figure is an
 * addition and none of them is a keystroke over the top of another.
 */
@Composable
internal fun RecordPaymentControl(job: Job, contractTotal: Double, viewModel: JobDetailViewModel) {
    var showDialog by remember { mutableStateOf(false) }
    val owed = JobMoney.stillOwed(job, contractTotal)

    OutlinedButton(onClick = { showDialog = true }, modifier = Modifier.fillMaxWidth()) {
        Text(stringResource(R.string.jd_record_payment_button))
    }

    if (showDialog) {
        // Pre-filled with what is outstanding, since paying off the balance is
        // the common case and retyping a figure the app already knows is how
        // typos get in.
        // Locale.US for the same reason as the refund prefill: it is parsed back.
        var amountText by remember { mutableStateOf(if (owed > 0.005) "%.2f".format(java.util.Locale.US, owed) else "") }
        var method by remember { mutableStateOf(com.fenceestimator.app.data.PaymentMethod.CASH) }
        var reference by remember { mutableStateOf("") }
        var dateText by remember { mutableStateOf(PaymentDay.today()) }
        val amount = com.fenceestimator.app.ui.components.typedAmount(amountText) ?: 0.0
        // MORE THAN THE BALANCE.
        //
        // Pre-filling the outstanding figure is right -- retyping a number the
        // app already knows is how typos get in -- but it also leaves the box
        // as the only thing between a slipped keystroke and a job that reads
        // as overpaid. $39,916.85 typed over a $3,991.68 balance posts, the
        // job then shows $35,925 overpaid, and JobMoney.refundable offers that
        // $35,925 back as money to hand over. It never arrived.
        //
        // NOT BLOCKED, deliberately: a customer paying ahead of the schedule
        // is ordinary, and what was asked for was to stop a typo, not to
        // refuse the payment. It asks once, in its own dialog, with the
        // balance and the amount side by side so the person can see WHICH of
        // the two is wrong -- the duplicate warning below only colours a
        // sentence red, which is not enough for a figure nobody chose.
        //
        // Keyed on amountText, so editing the amount withdraws the answer:
        // otherwise the second tap would authorise a figure that is no longer
        // on screen.
        val isOverpayment = amount > owed + 0.005
        var overpayAcknowledged by remember(amountText) { mutableStateOf(false) }
        // Read for the screen when the box changes, and again at the press:
        // "today" is filed at the moment of the press, not when the box was
        // opened, and a box left open over midnight is judged by the new day.
        val readDate = { PaymentDay.parse(dateText) }
        val parsedDate = remember(dateText) { readDate() }
        val dateNotYet = remember(dateText) { PaymentDay.notYet(dateText) }

        // The same money, twice. A card payment posts itself through the
        // webhook, and the natural next move is to also write it down by hand
        // -- the ledger shows $10,930 arriving twice a minute apart that way.
        // The job then reads as overpaid by exactly one payment, refunds get
        // measured against money that never existed, and the books are wrong
        // in the worst direction. Warned rather than blocked: two genuinely
        // equal payments can happen, but never silently.
        val ledger by viewModel.payments.collectAsState()
        val looksDuplicate = amount > 0.0 && ledger.any { p ->
            p.amount > 0 && kotlin.math.abs(p.amount - amount) < 0.005 &&
                kotlin.math.abs(p.receivedAt - (parsedDate ?: 0L)) < 3L * 24 * 60 * 60 * 1000
        }

        AlertDialog(
            onDismissRequest = { showDialog = false },
            title = { Text(stringResource(R.string.jd_record_payment)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        stringResource(R.string.jd_already_recorded, Money.format(JobMoney.netPaid(job)).removePrefix("$")) +
                            if (owed > 0.005) "\n" + stringResource(R.string.jd_still_owed_amount, Money.format(owed).removePrefix("$")) else "",
                        style = MaterialTheme.typography.bodyMedium
                    )
                    OutlinedTextField(
                        value = amountText,
                        onValueChange = { amountText = com.fenceestimator.app.ui.components.amountKeys(it) },
                        label = { Text(stringResource(R.string.jd_amount_received)) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )

                    // How it arrived, and when. Both go on the ledger row: the
                    // method is what reconciles against a bank statement, and
                    // the date is what decides which month the money counts in.
                    // Defaulting the date to today is right most of the time and
                    // wrong exactly when someone is catching up on paperwork,
                    // which is when it matters.
                    Text(stringResource(R.string.jd_how_arrived), style = MaterialTheme.typography.labelLarge)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf(
                            com.fenceestimator.app.data.PaymentMethod.CASH,
                            com.fenceestimator.app.data.PaymentMethod.CHECK,
                            com.fenceestimator.app.data.PaymentMethod.BANK_TRANSFER
                        ).forEach { option ->
                            FilterChip(
                                selected = method == option,
                                onClick = { method = option },
                                label = { Text(option.label()) }
                            )
                        }
                    }
                    if (method == com.fenceestimator.app.data.PaymentMethod.CHECK) {
                        OutlinedTextField(
                            value = reference,
                            onValueChange = { reference = it },
                            label = { Text(stringResource(R.string.jd_check_number)) },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    OutlinedTextField(
                        value = dateText,
                        onValueChange = { dateText = it },
                        label = { Text(stringResource(R.string.jd_date_received)) },
                        isError = parsedDate == null,
                        // A day still to come is a real date, so it gets its own
                        // words rather than "use YYYY-MM-DD" (the office's rule).
                        supportingText = if (parsedDate == null) {
                            { Text(stringResource(if (dateNotYet) R.string.jd_date_not_yet else R.string.jd_date_format_hint)) }
                        } else null,
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    if (looksDuplicate) {
                        Text(
                            stringResource(R.string.jd_duplicate_payment, Money.format(amount)),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.error
                        )
                    }
                    Text(
                        stringResource(R.string.jd_payment_adds_note),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            },
            confirmButton = {
                Button(
                    // Still live for an overpayment -- it is confirmed, not
                    // refused. The only two things that make this button dead
                    // are a non-positive amount and an unreadable date, and
                    // neither of those records anything meaningful at all.
                    enabled = amount > 0.0 && parsedDate != null,
                    onClick = {
                        if (isOverpayment && !overpayAcknowledged) {
                            overpayAcknowledged = true
                            return@Button
                        }
                        viewModel.recordPayment(
                            amount = amount,
                            method = method,
                            receivedAt = readDate() ?: parsedDate ?: System.currentTimeMillis(),
                            reference = reference.trim(),
                            note = ""
                        )
                        showDialog = false
                    }
                ) { Text(if (looksDuplicate) stringResource(R.string.jd_add_anyway) else stringResource(R.string.jd_add_amount, Money.format(amount))) }
            },
            dismissButton = { OutlinedButton(onClick = { showDialog = false }) { Text(stringResource(R.string.action_cancel)) } }
        )

        // Asked over the top of the payment dialog, so the amount and the
        // balance are both still on screen behind it, and Cancel goes back to
        // the box rather than throwing the whole entry away.
        if (isOverpayment && overpayAcknowledged) {
            AlertDialog(
                onDismissRequest = { overpayAcknowledged = false },
                title = { Text(stringResource(R.string.jd_overpay_title)) },
                text = {
                    Text(
                        stringResource(
                            R.string.jd_overpay_confirm,
                            Money.format(owed).removePrefix("$"),
                            Money.format(amount).removePrefix("$")
                        ),
                        style = MaterialTheme.typography.bodyMedium
                    )
                },
                confirmButton = {
                    Button(
                        onClick = {
                            viewModel.recordPayment(
                                amount = amount,
                                method = method,
                                receivedAt = readDate() ?: parsedDate ?: System.currentTimeMillis(),
                                reference = reference.trim(),
                                note = ""
                            )
                            overpayAcknowledged = false
                            showDialog = false
                        }
                    ) { Text(stringResource(R.string.jd_overpay_anyway, Money.format(amount))) }
                },
                dismissButton = {
                    OutlinedButton(onClick = { overpayAcknowledged = false }) {
                        Text(stringResource(R.string.action_cancel))
                    }
                }
            )
        }
    }
}
