package com.fenceestimator.app.ui.estimate

import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Divider
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.TextButton
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.heightIn
import androidx.lifecycle.viewmodel.compose.viewModel
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.OfficePriceHold
import com.fenceestimator.app.cloud.officePriceHold
import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.data.EstimateLineItem
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.MaterialRole
import com.fenceestimator.app.ui.components.EmptyState
import com.fenceestimator.app.estimate.EstimateEngine
import com.fenceestimator.app.estimate.EstimateWarning
import com.fenceestimator.app.data.ChangeOrder
import com.fenceestimator.app.estimate.JobMoney
import com.fenceestimator.app.estimate.PdfExporter
import com.fenceestimator.app.estimate.TakeoffLine
import com.fenceestimator.app.estimate.TakeoffRefresher
import com.fenceestimator.app.ui.components.GateImpactBlock
import com.fenceestimator.app.ui.components.GenericViewModelFactory
import com.fenceestimator.app.ui.components.label
import com.fenceestimator.app.ui.components.Money
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.components.typedFeet
import com.fenceestimator.app.ui.survey.SurveyViewModel
import com.fenceestimator.app.ui.survey.numberRefusalMessage
import com.fenceestimator.app.ui.theme.Radius
import com.fenceestimator.app.ui.theme.semantic
import com.fenceestimator.app.ui.theme.Space

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EstimateScreen(jobId: Long, onBack: () -> Unit, onOpenSupplierPrices: (Long) -> Unit = {}) {
    val app = currentApp()
    val viewModel: EstimateViewModel = viewModel(
        key = "estimate_$jobId",
        factory = GenericViewModelFactory { EstimateViewModel(app.repository, jobId, app.session) }
    )
    val job by viewModel.job.collectAsState()
    // The deposit fills itself in once the job has a price. Keyed on the job's
    // own id and whether a total exists, so it is asked once per priced job
    // rather than on every recomposition; depositToSeed refuses the rest.
    val seedTotals by viewModel.totals.collectAsState()
    // Keyed on the TOTAL, not on whether there is one. It used to be
    // `seedTotals.grandTotal > 0.0` -- a key that stops changing the moment
    // the job has any price at all, so the deposit was written once and never
    // again however much the price moved afterwards. That, with the refusal
    // inside depositToSeed, is why the deposit on the estimate did not update.
    // KEYED ON THE MATERIALS FIGURE TOO, which is the one this needed and did
    // not have. depositSuggestion() answers NONE while materials are zero, and
    // materials come from the line items -- which can still be empty, or
    // priced at nothing, on the pass where grandTotal first goes above zero
    // (labour and fees alone put it there). The seed was refused on that pass
    // and never asked again, because grandTotal did not move again: "a brand
    // new job deposit is 0 until the price changes". With materials in the key
    // the refused attempt is retried the moment they land.
    //
    // Still idempotent: depositToSeed refuses a job that already has one and
    // depositToStore refuses a figure that already matches, so a key that
    // changes twice writes once.
    val seedOrders by viewModel.changeOrders.collectAsState()
    val seedMaterials = remember(seedTotals, seedOrders) {
        JobMoney.materialsToBuy(seedTotals, seedOrders)
    }
    LaunchedEffect(job?.id, seedTotals.grandTotal, seedMaterials) {
        if (job != null && seedTotals.grandTotal > 0.0) viewModel.seedDepositIfUnset()
    }
    val runs by viewModel.runs.collectAsState()
    val lineItems by viewModel.lineItems.collectAsState()
    val profile by app.settingsStore.profile.collectAsState(initial = BusinessProfile())
    val totals by viewModel.totals.collectAsState()
    val takeoff by viewModel.takeoff.collectAsState()
    val takeoffNotes by viewModel.takeoffNotes.collectAsState()
    val changeOrders by viewModel.changeOrders.collectAsState()
    val currentJob = job ?: return
    // The guest demo: look at everything on this estimate, change nothing.
    // Gated on the demo predicate itself, never on a permission -- the demo
    // deliberately holds SEE_MONEY so it can show pricing at all, and gating
    // on that would wave every write through with it.
    val session by app.session.state.collectAsState()
    val editable = !session.isGuestDemo
    // WHO MAY RE-PRICE, which is a narrower question than who may look.
    // Every control this gates rewrites priced lines, and the view model
    // now refuses all six of them for anyone TakeoffRefresher.mayReprice
    // says no to (an accountant: sees money, may not change jobs). Offering
    // a control that will be refused is the worse bug of the two, because
    // it looks like it worked -- so the same answer decides both.
    val mayReprice = editable && TakeoffRefresher.mayReprice(session)

    var editingItem by remember { mutableStateOf<EstimateLineItem?>(null) }
    var addingSiteExtra by remember { mutableStateOf(false) }
    /** The run whose post count is being explained, if somebody asked. */
    var explainingRun by remember { mutableStateOf<FenceRun?>(null) }
    val itemsByRun = remember(lineItems) { lineItems.groupBy { it.fenceRunId } }
    val warnings = remember(currentJob, runs, lineItems, totals, changeOrders) {
        EstimateEngine.estimateWarnings(currentJob, runs, lineItems, totals, changeOrders)
    }

    val snackbarHostState = remember { SnackbarHostState() }
    val context = androidx.compose.ui.platform.LocalContext.current
    LaunchedEffect(Unit) {
        viewModel.message.collect {
            snackbarHostState.showSnackbar(context.getString(it.textRes, *it.args.toTypedArray()))
        }
    }

    // Whether the full totals card is on screen decides whether the strip
    // above the list is needed; see MoneyStrip.
    val listState = rememberLazyListState()
    val totalsOnScreen by remember {
        derivedStateOf {
            listState.layoutInfo.visibleItemsInfo.any { it.key == TOTALS_ITEM_KEY }
        }
    }

    // ---------------------------------------------------------------------
    // SENDING, HOISTED OUT OF ExportSection -- because there are two buttons
    // that send the contract now and there must not be two answers about
    // whether it may be sent.
    //
    // The sticky bar below carries a Send beside the price, where the price
    // is read; the document list at the end of the scroll carries the one it
    // always had. Had the bar grown its own copy of the decision, the second
    // route would have been the one with no signature check and no $0-quote
    // refusal on it -- the shape of bug this screen has already had once.
    // So the refusals live in [estimateSendLock], a pure function with a test
    // on it, and the ACTION lives in one lambda here that both buttons call.
    // Neither button knows anything the other does not.
    // ---------------------------------------------------------------------
    val unverified by viewModel.unverifiedPriceNames.collectAsState()
    val legalGap = com.fenceestimator.app.data.contractTermsNeedLegalReview(profile.contractTerms)
    val sendBlockers = buildList {
        if (legalGap) add(SendBlocker.LEGAL)
        if (unverified.isNotEmpty()) add(SendBlocker.UNVERIFIED_PRICES)
        // Labour only, and it reads like a finished quote. Asked, not
        // refused: the customer may be supplying the materials.
        if (EstimateEngine.hasFenceWithNoMaterials(currentJob, runs, totals)) add(SendBlocker.NO_MATERIALS)
    }
    var showPreSendCheck by remember { mutableStateOf(false) }
    val sendLock = estimateSendLock(job = currentJob, runs = runs, totals = totals)

    fun shareDocument(document: com.fenceestimator.app.estimate.JobDocument) {
        viewModel.exportDocument(context, profile, document) { file ->
            val uri = PdfExporter.shareUri(context, file)
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = "application/pdf"
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            // The system share sheet, so it can go by text, WhatsApp or email
            // -- whatever that particular customer or supplier actually uses.
            context.startActivity(Intent.createChooser(intent, context.getString(R.string.est2_send_document, context.getString(document.titleRes))))
        }
    }

    fun shareSitePlan() {
        viewModel.exportSitePlan(context, profile) { file ->
            val uri = PdfExporter.shareUri(context, file)
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = "application/pdf"
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            context.startActivity(
                Intent.createChooser(intent, context.getString(R.string.est_send_site_plan))
            )
        }
    }

    // The contract is the one document that stops and asks before it goes.
    // Both Send buttons are this lambda; see the block above.
    val onSendContract: () -> Unit = {
        if (sendBlockers.isNotEmpty()) showPreSendCheck = true
        else shareDocument(com.fenceestimator.app.estimate.JobDocument.CUSTOMER_CONTRACT)
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.est_title)) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, contentDescription = stringResource(R.string.action_back)) } }
            )
        },
        bottomBar = {
            TotalSendBar(
                total = totals.grandTotal,
                // Behind the same permission as every other figure on this
                // screen. A crew login that may not see money gets the bar
                // with the actions on it and no price, rather than a bar
                // with a blank where the price goes.
                showTotal = session.canSeeMoney,
                lock = sendLock,
                onSendContract = onSendContract,
                onShareSitePlan = { shareSitePlan() },
            )
        },
        snackbarHost = { SnackbarHost(snackbarHostState) }
    ) { padding ->
      Column(Modifier.fillMaxSize().padding(padding)) {
        // THE TWO FIGURES BESIDE THE PRICE, KEPT ON SCREEN WHILE THE LINE
        // ITEMS SCROLL PAST. The price itself is on the sticky bar below,
        // which never leaves; these two are what it has no room for.
        //
        // The estimate is a long list -- every run with its takeoff, then the
        // other items -- and the price, the materials and what is kept are at
        // the bottom of it. So the figures somebody is editing TOWARDS are the
        // ones they cannot see while editing: change a line item halfway up
        // and the only way to find out what it did to the margin is to scroll
        // to the end and back. On a phone that is the whole screen twice.
        //
        // It yields to the totals card rather than sitting on top of it. Once
        // the card itself is on screen the same three figures are there in
        // full, with the footnote about wages still to come out of what is
        // kept, and two copies of one number a few inches apart invite the
        // reader to check whether they match. There is no flicker at the
        // boundary: hiding the strip gives the list MORE height, so a totals
        // card that has just come into view stays in view.
        //
        // Behind canSeeMoney like every other money figure on this screen, and
        // silent on a job with no price yet rather than reading "0%".
        if (session.canSeeMoney && !totalsOnScreen) {
            MoneyStrip(totals)
        }
        LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxWidth().weight(1f),
            contentPadding = PaddingValues(Space.screen),
            verticalArrangement = Arrangement.spacedBy(Space.row)
        ) {
            // Keys have to be unique across the WHOLE list, not just within one
            // items() block. Runs and line items both used their raw row id, so
            // a run with id 3 and a line item with id 3 produced the same key --
            // and Compose throws the moment the second one scrolls into view.
            // That is the crash on scrolling down the estimate.
            items(runs, key = { "run-${it.id}" }) { run ->
                RunSection(
                    run = run,
                    linearFeet = viewModel.linearFeetFor(run),
                    items = itemsByRun[run.id].orEmpty(),
                    takeoff = takeoff[run.id].orEmpty(),
                    gateImpacts = viewModel.gateImpactsFor(run),
                    takeoffNote = takeoffNotes[run.id] ?: EstimateViewModel.TakeoffNote.NONE,
                    mayReprice = mayReprice,
                    onRegenerate = { viewModel.regenerateSuggested(run) },
                    onManualFeet = { feet, corners -> viewModel.setManualFeet(run, feet, corners) },
                    wasDrawn = viewModel.canRecalibrateFrom(run),
                    onFixScaleFromFeet = { feet -> viewModel.recalibrateFromRun(run, feet) },
                    onRestoreRemoved = { viewModel.restoreRemovedItems(run) },
                    onExplainPosts = { explainingRun = run },
                    onItemClick = { editingItem = it }
                )
            }

            item {
                WasteCard(
                    wastePercent = currentJob.wastePercent,
                    mayReprice = mayReprice,
                    onChange = { viewModel.setWastePercent(it) }
                )
            }

            val unassigned = itemsByRun[null].orEmpty()
            item {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text(stringResource(R.string.est_other_items), style = MaterialTheme.typography.titleMedium)
                    // A guest gets no path to a form that only writes on
                    // Save -- an Add button behind that has nothing to show
                    // read-only, so it disappears rather than sitting there
                    // disabled.
                    if (editable) {
                        OutlinedButton(onClick = { viewModel.addManualLineItem() }) { Text(stringResource(R.string.est_add_item)) }
                    }
                }
            }
            // Rock, core drilling, surface-mount plates: a line counted from
            // the posts (SiteExtras). Only for somebody who may change the price.
            if (mayReprice) {
                item {
                    androidx.compose.material3.TextButton(
                        onClick = { addingSiteExtra = true },
                        modifier = Modifier.heightIn(min = 48.dp)
                    ) { Text(stringResource(R.string.sx_button)) }
                }
            }
            if (unassigned.isEmpty()) {
                // Header and Add item render regardless, so an empty list used
                // to leave nothing between them -- indistinguishable from a
                // list that failed to load its items.
                item { EmptyState(stringResource(R.string.est_no_other_items)) }
            }
            items(unassigned, key = { "item-${it.id}" }) { item ->
                LineItemRow(item, onClick = { editingItem = item })
            }

            item(key = TOTALS_ITEM_KEY) { TotalsCard(totals, currentJob, changeOrders, viewModel::followPriceAgain) }
            // An agreed price goes up from any version; only a live one waits.
            val held = if (JobMoney.anchoredTotal(currentJob, changeOrders) != null) OfficePriceHold.NONE
            else officePriceHold(currentJob.pricedBy, currentJob.pricingEngineVersion, currentJob.quoteSentAt != null)
            if (held != OfficePriceHold.NONE) {
                item {
                    Text(
                        stringResource(
                            if (held == OfficePriceHold.QUOTE_SENT) R.string.est_office_price_sent
                            else R.string.est_office_price_stands
                        ),
                        style = MaterialTheme.typography.bodyMedium,
                        // A sent quote is the ordinary case; an app behind the office's is not.
                        color = if (held == OfficePriceHold.QUOTE_SENT) MaterialTheme.colorScheme.onSurfaceVariant
                        else MaterialTheme.colorScheme.error
                    )
                }
            }
            // Directly under the total it divides, and collapsed until asked
            // for: most jobs are not shared with a neighbour, and a card that
            // offers to split the price is a question nobody wanted on them.
            item { SideSplitCard(runs, lineItems, totals) }
            if (warnings.isNotEmpty()) {
                item { WarningsCard(warnings) }
            }
            item {
                ExportSection(
                    viewModel = viewModel,
                    job = currentJob,
                    onOpenSupplierPrices = onOpenSupplierPrices,
                    editable = editable,
                    lock = sendLock,
                    unverified = unverified,
                    legalGap = legalGap,
                    onSendContract = onSendContract,
                    onShare = { shareDocument(it) },
                    onShareSitePlan = { shareSitePlan() },
                )
            }
        }
      }
    }

    // THE PRE-SEND CHECK, at screen level because both Send buttons raise it.
    // It was inside ExportSection while there was only one.
    if (showPreSendCheck) {
        AlertDialog(
            onDismissRequest = { showPreSendCheck = false },
            title = { Text(stringResource(R.string.presend_title)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(Space.md)) {
                    // One paragraph per problem, in the order they would hurt:
                    // a price the customer will hold you to, then paperwork
                    // that may not hold up.
                    if (SendBlocker.NO_MATERIALS in sendBlockers) {
                        Text(
                            stringResource(R.string.warn_no_materials),
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                    if (SendBlocker.UNVERIFIED_PRICES in sendBlockers) {
                        Text(
                            stringResource(R.string.presend_unverified_body, unverified.size),
                            fontWeight = FontWeight.SemiBold
                        )
                        // Named, not counted. "Three prices are guesses" is a
                        // number to dismiss; "6x6 white privacy panel" is a
                        // thing to go and check.
                        Text(
                            unverified.take(6).joinToString("\n") { "  •  " + it } +
                                if (unverified.size > 6)
                                    "\n  " + stringResource(R.string.presend_and_more, unverified.size - 6)
                                else "",
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                    if (SendBlocker.LEGAL in sendBlockers) {
                        Text(
                            stringResource(R.string.contract_legal_gap_title),
                            fontWeight = FontWeight.SemiBold
                        )
                        Text(
                            stringResource(R.string.contract_legal_gap_body),
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    showPreSendCheck = false
                    shareDocument(com.fenceestimator.app.estimate.JobDocument.CUSTOMER_CONTRACT)
                }) { Text(stringResource(R.string.contract_legal_gap_send)) }
            },
            dismissButton = {
                OutlinedButton(onClick = { showPreSendCheck = false }) {
                    Text(stringResource(R.string.action_cancel))
                }
            }
        )
    }

    explainingRun?.let { run ->
        val workings = viewModel.postWorkings(run)
        if (workings == null) explainingRun = null
        else PostWorkingsDialog(workings) { explainingRun = null }
    }

    if (addingSiteExtra) {
        SiteExtraDialog(
            postHoles = viewModel.postHoles(),
            lines = lineItems,
            onAdd = { extra, words, qty, price -> viewModel.addSiteExtra(extra, words, qty, price) },
            onDismiss = { addingSiteExtra = false }
        )
    }

    editingItem?.let { item ->
        EditLineItemDialog(
            item = item,
            // What the server lets this person tombstone: anything with
            // DELETE_RECORDS; without it, only a line the takeoff generated
            // on a run (supabase_r6_price_stability.sql's carve-out --
            // replacing takeoff lines is editing the estimate). Offering
            // Delete past that line removed the line on this phone alone:
            // the server refused the tombstone, and this phone then priced
            // the job without a line every other phone still counted.
            //
            // canDelete alone let a guest through anyway: an auto-generated
            // takeoff line satisfies lineIsTakeoffGenerated with no
            // permission at all, so this ORs in editable to close that for
            // the demo specifically without touching what a real, signed-in
            // no-delete-permission user is allowed to reach.
            canDelete = editable && (session.canDelete || lineIsTakeoffGenerated(item)),
            editable = editable,
            onSave = { viewModel.updateLineItem(it); editingItem = null },
            onDelete = { viewModel.deleteLineItem(item); editingItem = null },
            onUseSuggested = if (mayReprice && lineIsHandEditedTakeoff(item)) {
                { viewModel.useSuggested(item); editingItem = null }
            } else null,
            onDismiss = { editingItem = null }
        )
    }
}

/**
 * The key the totals card's row carries, so the sticky strip can ask whether
 * that card is on screen. A plain string rather than an index: the list above
 * it grows and shrinks with the runs on the job.
 */
private const val TOTALS_ITEM_KEY = "totals-card"

/**
 * MATERIALS / KEPT, COMPACT AND ALWAYS THERE.
 *
 * Deliberately the same labels, the same formatting and the same amber as the
 * totals card at the bottom of the list, and deliberately the same source for
 * the judgement -- [JobMoney.keptMargin] -- so it is the card's figures
 * brought up to where somebody is working rather than a second opinion about
 * them. The customer price left this strip for [TotalSendBar], which is on
 * screen whatever the list is doing.
 *
 * Reads only. Nothing here writes a line item, a price or a job.
 */
@Composable
private fun MoneyStrip(totals: EstimateEngine.Totals) {
    val margin = JobMoney.keptMargin(
        grandTotal = totals.grandTotal,
        tax = totals.tax,
        materialsSubtotal = totals.materialsSubtotal,
    )
    if (!margin.worthShowing) return

    Surface(tonalElevation = 3.dp, modifier = Modifier.fillMaxWidth()) {
        Column {
            Row(
                Modifier.fillMaxWidth().padding(
                    horizontal = Space.screen,
                    vertical = Space.sm,
                ),
                horizontalArrangement = Arrangement.spacedBy(Space.sm)
            ) {
                // THE CUSTOMER PRICE IS NOT HERE ANY MORE: it is on the
                // sticky bar at the bottom of the screen, which is on screen
                // whatever the list is doing. This strip keeps the two
                // figures the bar has no room for. Two copies of one number
                // a few inches apart invite the reader to check whether they
                // match, and the bar's copy is the one that is always there.
                StripFigure(
                    label = stringResource(R.string.est_headline_materials),
                    value = Money.format(totals.materialsSubtotal),
                    modifier = Modifier.weight(1f),
                )
                StripFigure(
                    label = stringResource(R.string.est_headline_kept),
                    value = Money.format(margin.kept),
                    // The percentage is what makes a thin margin legible --
                    // $900 kept is healthy on a $3k job and thin on a $30k
                    // one -- so it rides along with the figure here as it
                    // does on the card.
                    footnote = "%.0f%%".format(margin.percent),
                    tint = if (margin.thin) MaterialTheme.semantic.warning else null,
                    modifier = Modifier.weight(1f),
                )
            }
            Divider()
        }
    }
}

/**
 * One figure in the sticky strip: smaller than the totals card's
 * [HeadlineFigure], because this one has to leave the list the room to be
 * read.
 */
@Composable
private fun StripFigure(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    footnote: String? = null,
    tint: androidx.compose.ui.graphics.Color? = null,
) {
    Column(modifier) {
        Text(
            label,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1
        )
        Row(verticalAlignment = Alignment.Bottom) {
            Text(
                value,
                style = MaterialTheme.typography.titleSmall.copy(
                    fontFeatureSettings = "tnum"
                ),
                color = tint ?: MaterialTheme.colorScheme.onSurface,
                maxLines = 1
            )
            if (footnote != null) {
                Spacer(Modifier.width(Space.xs))
                Text(
                    footnote,
                    style = MaterialTheme.typography.bodySmall.copy(
                        fontFeatureSettings = "tnum"
                    ),
                    color = tint ?: MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1
                )
            }
        }
    }
}

/**
 * WHY THIS ESTIMATE MAY NOT BE SENT, as one answer for the whole screen.
 *
 * There are two Send buttons now: the one at the end of the document list and
 * the one on the sticky bar at the bottom of the screen, where the price is
 * actually read. A second route to a send is a second place for a refusal to
 * be forgotten, and this screen's refusals are the kind that cost money -- a
 * signature for a price the customer never agreed to, or a contract for $0.
 * So the decision is a pure function with [EstimateSendLockTest] on it, and
 * both buttons read `lock.blocked`. Neither computes anything of its own.
 *
 * Display only: nothing here changes a figure, and the two predicates it
 * calls are the ones that were already deciding this.
 */
internal data class EstimateSendLock(
    /** Signed, then changed: the signed document and the bill must describe one job. */
    val needsResign: Boolean,
    /** A $0 total that is only $0 because nothing could be measured. */
    val zeroQuoteBlocked: Boolean,
) {
    /** Any refusal at all. What a Send button's `enabled` is the negation of. */
    val blocked: Boolean get() = needsResign || zeroQuoteBlocked
}

/**
 * [EstimateSendLock] for a job, its runs and the totals the screen is showing.
 *
 * Takes the whole [EstimateEngine.Totals] rather than the two figures it
 * reads, for a reason outside this file: tests/a26-catalog-no-materials
 * records a decided-but-unwired send lock (a drawn fence with no materials
 * priced) and pins the line below, verbatim, as the control proving its
 * reader can still find the existing lock. Unpacking the two figures into
 * parameters turned that control red -- a guard failing for a reason that has
 * nothing to do with what it guards -- and the shape it pins is no worse.
 */
internal fun estimateSendLock(
    job: Job,
    runs: List<FenceRun>,
    totals: EstimateEngine.Totals,
): EstimateSendLock {
    // A job that was signed and then changed cannot go anywhere until it is
    // signed again. A warning above the button was not enough: the estimate and
    // the invoice both still went out, carrying a signature for a price the
    // customer never agreed to. Nothing downstream is reachable while this is
    // true -- the signed document and the bill have to describe the same job.
    val needsResign = JobMoney.signatureIsStale(job, totals.grandTotal, totals.billableLinearFeet)

    // A refusal, not a warning: unlike the legal-gap or unverified-price
    // cases (both real judgement calls an owner might knowingly send
    // past -- terms already reviewed elsewhere, a price they intend to
    // true up later), there is no reading of a $0 fence contract that is
    // ever right to send. The estimate warnings card already says WHY (it
    // reuses the same Survey screen prompt this refusal's caption points
    // at), but a card above the fold on a long estimate is easy to scroll
    // past entirely -- exactly how the bug this guards against went out
    // unnoticed. Locking the button the same way a stale signature already
    // does ([needsResign]) is the one answer that makes it impossible to
    // send by accident rather than merely easy to miss having been warned.
    // A65: a STORED calibration of zero, a negative number or NaN reaches the
    // same $0 quote by a different road, and that road was not blocked.
    // EstimateEngine.footageOf reads calibrationPixelsPerFoot raw
    // (`?: PIXELS_PER_FOOT_GRID` only replaces null), and
    // FenceGeometryEngine.analyze returns an empty result for
    // `pixelsPerFoot <= 0f` -- so every side measures zero feet and the total
    // is $0. Meanwhile hasUnmeasurablePhotoWork tests
    // `calibrationPixelsPerFoot == null`, which such a job is NOT, so this
    // refusal stayed false and both send buttons stayed live on a $0 contract.
    // It hits GRID jobs as well as photo jobs, which is why it cannot just be
    // folded into the photo test.
    //
    // Deliberately a UI REFUSAL and not a widening of
    // TakeoffRefresher.blockedByUncalibratedPhoto, which is where it
    // structurally belongs. That predicate is mirrored by the office in
    // supabase/functions/_shared/pricing/load.ts (isUncalibratedPhotoJob),
    // whose own comment says in as many words that `<= 0` or non-finite is
    // deliberately NOT treated as uncalibrated and that widening it is a
    // separate change. Widening it on the phone alone would make the two
    // engines disagree about the price of a real job and start writing
    // pricing_drift rows. This changes no price on either side: it only
    // refuses to SEND a total that is already $0 on both.
    //
    // Same rule as DrawingScale.of's own `it > 0f && it.isFinite()`.
    val storedScaleUnusable = job.calibrationPixelsPerFoot
        ?.let { it <= 0f || !it.isFinite() } == true
    val zeroQuoteBlocked = totals.grandTotal <= 0.005 &&
        (EstimateEngine.hasUnmeasurablePhotoWork(job, runs) || storedScaleUnusable)

    return EstimateSendLock(needsResign = needsResign, zeroQuoteBlocked = zeroQuoteBlocked)
}

/**
 * THE PRICE THE CUSTOMER IS QUOTED, AND THE WAY TO SEND IT, PINNED TO THE
 * BOTTOM OF THE SCREEN.
 *
 * The estimate is a long list and the figure everything on it adds up to was
 * at the end of that list. Somebody standing in a yard with the customer
 * beside them had to scroll to the bottom to answer "so what is it?", and
 * then scroll again to send the thing. Both now sit where the thumb already
 * is, on a bar that does not move.
 *
 * It computes NOTHING. The total is handed in, the refusals are handed in as
 * an [EstimateSendLock], and Send is the screen's one send lambda -- the same
 * one the button at the end of the list calls, so there is no second route to
 * a contract with a weaker check in front of it.
 *
 * Why the figure is here as well as in [MoneyStrip] and the totals card: the
 * card is the full working and the strip carries the two figures this bar has
 * no room for (materials, and what stays with you). The customer price itself
 * is now this bar's, and the strip no longer repeats it -- two copies of one
 * number a few inches apart invite the reader to check whether they match.
 */
@Composable
private fun TotalSendBar(
    total: Double,
    /** False for a login that may not see money: the actions stay, the figure goes. */
    showTotal: Boolean,
    lock: EstimateSendLock,
    onSendContract: () -> Unit,
    onShareSitePlan: () -> Unit,
) {
    Surface(tonalElevation = 3.dp, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth()) {
            Divider()
            Row(
                Modifier.fillMaxWidth().padding(
                    horizontal = Space.screen,
                    vertical = Space.sm,
                ),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(Space.sm),
            ) {
                Column(Modifier.weight(1f)) {
                    if (showTotal) {
                        Text(
                            stringResource(R.string.est_headline_price),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1
                        )
                        Text(
                            Money.format(total),
                            style = MaterialTheme.typography.titleLarge.copy(
                                fontFeatureSettings = "tnum"
                            ),
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1
                        )
                    }
                }
                // The drawing on its own: no figure on it, so behind none of
                // the refusals -- the same reasoning as the button in the
                // list, which this calls. Icon only, because the bar's width
                // belongs to the price, and a second word next to Send in
                // French or Spanish is what pushes the figure off the end.
                IconButton(onClick = onShareSitePlan) {
                    Icon(
                        Icons.Filled.Map,
                        contentDescription = stringResource(R.string.est_send_site_plan)
                    )
                }
                Button(onClick = onSendContract, enabled = !lock.blocked) {
                    Icon(
                        Icons.Filled.Share,
                        contentDescription = stringResource(R.string.est_send_contract)
                    )
                    Text("  " + stringResource(R.string.fsp_bar_send))
                }
            }
            // WHY SEND IS DEAD, on its own full-width line under it.
            //
            // A greyed button with no reason on it reads as the app being
            // broken, and the banner that says why is at the other end of
            // the scroll from this bar. The same two sentences the document
            // list uses, so one refusal is not described two ways.
            //
            // Full width rather than tucked beside the figure: the zero-quote
            // sentence is seventy characters, and in the column next to two
            // buttons it wraps to four lines and takes 60dp off the list it
            // is pinned under.
            val lockedReason = when {
                lock.needsResign -> R.string.est2_locked_price_changed
                lock.zeroQuoteBlocked -> R.string.est2_locked_zero_quote
                else -> null
            }
            if (lockedReason != null) {
                Text(
                    stringResource(lockedReason),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.fillMaxWidth().padding(
                        start = Space.screen,
                        end = Space.screen,
                        bottom = Space.sm,
                    )
                )
            }
        }
    }
}

/** A line the takeoff made and nobody has changed by hand, on a run. */
private fun lineIsTakeoffGenerated(item: EstimateLineItem): Boolean =
    item.isAutoGenerated && item.role != MaterialRole.NONE && item.fenceRunId != null

/** A takeoff line somebody changed by hand, which regenerates now leave alone. */
private fun lineIsHandEditedTakeoff(item: EstimateLineItem): Boolean =
    !item.isAutoGenerated && item.role != MaterialRole.NONE && item.fenceRunId != null

@Composable
private fun RunSection(
    run: FenceRun,
    linearFeet: Float,
    items: List<EstimateLineItem>,
    takeoff: List<TakeoffLine>,
    /** What each gate on this run added, from the engine's own per-gate rows. */
    gateImpacts: List<EstimateEngine.GateImpact>,
    takeoffNote: EstimateViewModel.TakeoffNote,
    /**
     * Whether this viewer may RE-PRICE, not merely whether they may look.
     * Every control below rewrites priced lines -- the two typed-length
     * fields, the match-drawing button, Suggest Quantities and Restore
     * removed items -- and the view model refuses each one for anybody
     * this is false for, so none of them is offered to them either.
     */
    mayReprice: Boolean,
    onRegenerate: () -> Unit,
    onManualFeet: (Float?, Int) -> Unit,
    /** True when this run has a drawn line the scale can be worked out from. */
    wasDrawn: Boolean,
    /** Sets the drawing scale so this run measures the length typed above. */
    onFixScaleFromFeet: (Float) -> Unit,
    onRestoreRemoved: () -> Unit,
    /** Asked when somebody taps the post count wanting to know where it came from. */
    onExplainPosts: () -> Unit,
    onItemClick: (EstimateLineItem) -> Unit
) {
    val subtotal = items.sumOf { it.lineTotal }
    // Keyed on run.id ONLY, not on the value being typed.
    //
    // Every keystroke here writes the new value to Room asynchronously
    // (onManualFeet -> setManualFeet -> a suspend DB update), and that write
    // comes back around as a new `run` a recomposition later. Keying remember
    // on run.manualLinearFeet/manualCornerCount meant that round trip could
    // arrive between two keystrokes and re-seed the field from whatever had
    // just been committed -- clobbering what the person had already typed
    // past that, mid-word, back to a shorter or empty value. Typing "125" ft
    // then pressing Suggest Quantities against a field that got snapped back
    // to "1" or "" is exactly how a suggestion came back computed off zero
    // feet. The field only needs to reset when it starts representing a
    // DIFFERENT run.
    var feetText by remember(run.id) {
        // THE DRAWN TOTAL SHOWS IN THE BOX. It used to be blank on a run that
        // was drawn rather than typed: the figure was on the summary line
        // above and nowhere a person would look for it, so a side he had just
        // drawn read as having no length at all in the one field labelled
        // "Total feet".
        //
        // Seeded, NOT written. Nothing about the run changes by showing it --
        // usesManualFeet still only flips when he actually edits the box, and
        // until he does the price still comes from the drawing. Typing over it
        // does exactly what typing over a blank box did.
        //
        // Keyed on run.id alone, deliberately. Re-keying on the drawn length
        // would reset the field in the middle of being typed in -- the first
        // keystroke moves the run's own length, which would move the key.
        val typed = run.manualLinearFeet?.let { if (it % 1f == 0f) it.toInt().toString() else it.toString() }
        val drawn = if (linearFeet > 0f) String.format("%.1f", linearFeet) else ""
        mutableStateOf(typed ?: drawn)
    }
    var cornerText by remember(run.id) {
        mutableStateOf(if (run.manualCornerCount > 0) run.manualCornerCount.toString() else "")
    }

    Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(Space.card)) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(run.label.ifBlank { stringResource(R.string.est2_untitled_run) }, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    Text(
                        // FenceType.label(), not the enum name. This printed "ORNAMENTAL IRON"
                        // -- shouting, and in English whatever the phone is set to --
                        // while EnumLabels has carried a translated label for every
                        // fence type all along.
                        stringResource(R.string.est2_run_summary, run.fenceType.label(), String.format("%.1f", linearFeet)) +
                            if (run.usesManualFeet) "  " + stringResource(R.string.est2_typed_in) else "",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Text(Money.format(subtotal), fontWeight = FontWeight.SemiBold)
            }

            Spacer(Modifier.height(Space.row))
            // Typing the length is the fastest path and needs no drawing, no
            // photo, and no calibration -- most quotes start from a wheel
            // measurement, not a survey.
            Text(stringResource(R.string.est_know_length), style = MaterialTheme.typography.labelLarge)
            Spacer(Modifier.height(Space.sm))
            // Not a number, so not saved, and the box says so. It used to drop
            // the typed length and quietly go back to the drawing's.
            val feetUnreadable = feetText.isNotBlank() && typedFeet(feetText) == null
            Row(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                OutlinedTextField(
                    value = feetText,
                    onValueChange = {
                        feetText = it
                        val feet = typedFeet(it)
                        if (feet != null || it.isBlank()) onManualFeet(feet, cornerText.toIntOrNull() ?: 0)
                    },
                    isError = feetUnreadable,
                    supportingText = if (feetUnreadable) {
                        { Text(stringResource(R.string.num_not_a_number)) }
                    } else null,
                    label = { Text(stringResource(R.string.est_total_feet)) },
                    singleLine = true,
                    readOnly = !mayReprice,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.weight(1f)
                )
                OutlinedTextField(
                    value = cornerText,
                    onValueChange = {
                        cornerText = it
                        val feet = if (feetUnreadable) run.manualLinearFeet else typedFeet(feetText)
                        onManualFeet(feet, it.toIntOrNull() ?: 0)
                    },
                    label = { Text(stringResource(R.string.est_corners)) },
                    singleLine = true,
                    readOnly = !mayReprice,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.weight(1f)
                )
            }
            Text(
                if (run.usesManualFeet) stringResource(R.string.est2_using_typed_length)
                else stringResource(R.string.est2_leave_blank_measure),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )

            // Typing a length fixes the quote for this run and leaves the
            // drawing at whatever scale it was -- so the plan the crew works
            // from, the gates marked on it and every other run stay wrong.
            // This goes the other way: it works the scale out from the line as
            // drawn, which corrects the whole plan at once.
            val measured = typedFeet(feetText)
            if (mayReprice && wasDrawn && measured != null && measured > 0f) {
                Spacer(Modifier.height(Space.sm))
                OutlinedButton(
                    onClick = { onFixScaleFromFeet(measured) },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(stringResource(R.string.est_match_drawing, "%.0f".format(measured)))
                }
                Text(
                    stringResource(R.string.est2_measured_on_site),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            // Suggest Quantities rewrites this run's auto-generated line
            // items for real (replaceAutoGeneratedLineItemsForRun) -- it is
            // not what fills in the takeoff block below, which is a pure
            // derived figure and is already shown unconditionally. Nothing
            // read-only is lost by dropping the button for the demo.
            if (mayReprice) {
                Spacer(Modifier.height(Space.row))
                Button(onClick = onRegenerate, modifier = Modifier.fillMaxWidth()) {
                    Icon(Icons.Filled.Refresh, contentDescription = null)
                    Text("  " + stringResource(R.string.est_suggest_quantities))
                }
            }

            if (takeoff.isNotEmpty()) {
                Spacer(Modifier.height(Space.md))
                TakeoffBlock(takeoff, takeoffNote, onExplainPosts)
                // What each gate on this side did to the figures above it.
                // Read-only, and read from the engine (see
                // EstimateEngine.gateImpacts): the takeoff says "33 posts" and
                // this says which of them the gate asked for.
                if (gateImpacts.isNotEmpty()) {
                    Spacer(Modifier.height(Space.sm))
                    GateImpactBlock(gateImpacts)
                }
            } else {
                val summary = quantitySummary(items)
                if (summary.isNotBlank()) {
                    Spacer(Modifier.height(Space.sm))
                    Text(summary, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }

            if (run.suppressedRoles.isNotEmpty()) {
                Spacer(Modifier.height(Space.sm))
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        if (run.suppressedRoles.size == 1) stringResource(R.string.est2_item_types_removed_one)
                        else stringResource(R.string.est2_item_types_removed_many, run.suppressedRoles.size),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.weight(1f)
                    )
                    if (mayReprice) {
                        OutlinedButton(onClick = onRestoreRemoved) { Text(stringResource(R.string.est_restore)) }
                    }
                }
            }

            Spacer(Modifier.height(Space.sm))
            items.forEach { item ->
                LineItemRow(item, onClick = { onItemClick(item) })
                Spacer(Modifier.height(Space.sm))
            }
        }
    }
}

/** The counts a contractor reads off before calling the supply house. */
@Composable
private fun TakeoffBlock(
    takeoff: List<TakeoffLine>,
    takeoffNote: EstimateViewModel.TakeoffNote,
    onExplainPosts: () -> Unit,
) {
    Column(
        Modifier.fillMaxWidth()
            .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(Radius.sm))
            .padding(Space.md),
        verticalArrangement = Arrangement.spacedBy(Space.xs)
    ) {
        Text(stringResource(R.string.est_what_job_needs), style = MaterialTheme.typography.labelLarge)

        /* WHY A SECTION IS MISSING, said once at the top rather than left to
           the reader. The readout drops every line that comes to zero, so a
           gate on its own loses the whole Panels section and a correct answer
           reads as a broken one -- which is exactly what was reported. */
        val noteText = when (takeoffNote) {
            EstimateViewModel.TakeoffNote.GATE_ON_ITS_OWN -> stringResource(R.string.est_note_gate_alone)
            EstimateViewModel.TakeoffNote.NO_LENGTH_YET -> stringResource(R.string.est_note_no_length)
            EstimateViewModel.TakeoffNote.GATES_TAKE_THE_WHOLE_SIDE -> stringResource(R.string.est_note_gates_fill_side)
            EstimateViewModel.TakeoffNote.NONE -> null
        }
        if (noteText != null) {
            Text(
                noteText,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        // Grouped under headings, in the order someone works through them.
        //
        // As one flat column, "total posts" sat several rows below the line,
        // end and corner posts it is the sum of, and whoever was loading the
        // truck had to hold that relationship in their head. Things counted
        // together are printed together.
        com.fenceestimator.app.estimate.TakeoffGroup.values().forEach { group ->
            val lines = takeoff.filter { it.group == group }
            if (lines.isEmpty()) return@forEach

            Spacer(Modifier.height(Space.sm))
            Text(
                group.heading,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.primary
            )
            lines.forEach { line ->
                val qty = if (line.quantity % 1.0 == 0.0) line.quantity.toInt().toString()
                else String.format("%.1f", line.quantity)
                // The total is the one line worth setting apart, since it is
                // what gets counted against the delivery.
                val isTotal = line.label.startsWith("Total")
                val isPostTotal = isTotal && group == com.fenceestimator.app.estimate.TakeoffGroup.POSTS
                Row(
                    Modifier
                        .fillMaxWidth()
                        .then(if (isPostTotal) Modifier.clickable { onExplainPosts() } else Modifier)
                        .padding(vertical = if (isPostTotal) Space.xs else 0.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                        Text(
                            line.label,
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = if (isTotal) FontWeight.Bold else FontWeight.Normal
                        )
                        // The question every contractor asks first, answered
                        // where they ask it. Without this the only way to check
                        // a post count was to count the drawing by hand.
                        if (isPostTotal) {
                            Spacer(Modifier.width(Space.sm))
                            Text(
                                stringResource(R.string.posts_why_link),
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.primary
                            )
                        }
                    }
                    Text(
                        "$qty ${line.unit}".trim(),
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = if (isTotal) FontWeight.Bold else FontWeight.Medium
                    )
                }
            }
        }
    }
}

/** Cut-and-waste allowance, applied only to materials bought by length or count. */
@Composable
private fun WasteCard(wastePercent: Double, mayReprice: Boolean, onChange: (Double) -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(Space.card)) {
            Text(stringResource(R.string.est_waste_allowance), style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(Space.xs))
            Text(
                stringResource(R.string.est2_waste_explain),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            if (wastePercent > 0.0) {
                Text(
                    stringResource(R.string.est2_waste_press_suggest),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.primary
                )
            }
            Spacer(Modifier.height(Space.sm))
            Row(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                listOf(0.0, 5.0, 10.0, 15.0).forEach { pct ->
                    androidx.compose.material3.FilterChip(
                        selected = wastePercent == pct,
                        enabled = mayReprice,
                        onClick = { onChange(pct) },
                        label = { Text(if (pct == 0.0) stringResource(R.string.est2_none) else stringResource(R.string.est2_percent, pct.toInt())) }
                    )
                }
            }
        }
    }
}

private val QUANTITY_SUMMARY_ROLES = listOf(
    Triple(MaterialRole.PANEL, R.string.est2_qty_panel, R.string.est2_qty_panels),
    Triple(MaterialRole.LINE_POST, R.string.est2_qty_line_post, R.string.est2_qty_line_posts),
    Triple(MaterialRole.CORNER_POST, R.string.est2_qty_corner_post, R.string.est2_qty_corner_posts),
    Triple(MaterialRole.END_POST, R.string.est2_qty_end_post, R.string.est2_qty_end_posts),
    Triple(MaterialRole.GATE_POST, R.string.est2_qty_gate_post, R.string.est2_qty_gate_posts),
    Triple(MaterialRole.POST_CAP, R.string.est2_qty_cap, R.string.est2_qty_caps),
    Triple(MaterialRole.CONCRETE_BAG, R.string.est2_qty_bag_of_concrete, R.string.est2_qty_bags_of_concrete),
    Triple(MaterialRole.WOOD_PICKET, R.string.est2_qty_picket, R.string.est2_qty_pickets),
    Triple(MaterialRole.WOOD_RAIL, R.string.est2_qty_rail, R.string.est2_qty_rails),
    Triple(MaterialRole.CHAIN_FABRIC, R.string.est2_qty_ft_of_fabric, R.string.est2_qty_ft_of_fabric)
)

/** A quick "6 line posts · 2 corner posts · ..." readout so the counts are visible without reading every line item. */
@Composable
private fun quantitySummary(items: List<EstimateLineItem>): String {
    val byRole = items.groupBy { it.role }
    return QUANTITY_SUMMARY_ROLES.mapNotNull { (role, singular, plural) ->
        val qty = byRole[role]?.sumOf { it.quantity } ?: 0.0
        if (qty <= 0.0) return@mapNotNull null
        val qtyStr = if (qty % 1.0 == 0.0) qty.toInt().toString() else String.format("%.1f", qty)
        "$qtyStr ${stringResource(if (qty == 1.0) singular else plural)}"
    }.joinToString("  ·  ")
}

@Composable
private fun LineItemRow(item: EstimateLineItem, onClick: () -> Unit) {
    Card(onClick = onClick, modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(Space.md),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(Modifier.weight(1f)) {
                Text(item.description, fontWeight = FontWeight.Medium)
                // A takeoff line somebody changed keeps its number through
                // every regenerate now, so it has to say so -- otherwise a
                // line that stops following the drawing looks like a bug.
                if (!item.isAutoGenerated && item.role != MaterialRole.NONE) {
                    Text(
                        stringResource(R.string.est_line_edited),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.primary
                    )
                }
                val qtyStr = if (item.quantity % 1.0 == 0.0) item.quantity.toInt().toString() else String.format("%.2f", item.quantity)
                Text(stringResource(R.string.est2_line_item_detail, qtyStr, item.unit, Money.format(item.unitPrice)), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Text(Money.format(item.quantity * item.unitPrice), fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable
private fun TotalsCard(
    totals: EstimateEngine.Totals,
    job: Job?,
    changeOrders: List<ChangeOrder>,
    /** Hand a hand-typed deposit back to the price. See the deposit line below. */
    onFollowPrice: () -> Unit = {}
) {
    val session by com.fenceestimator.app.ui.components.currentApp().session.state.collectAsState()
    Card(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(Space.card)) {
            // Tax is a passthrough and belongs to neither side, so it comes
            // out of both before anything is compared. Materials are what the
            // supply house charges; everything else on the price is the
            // contractor's own work, which is why what is left over still has
            // wages to pay out of it -- said plainly under the figure rather
            // than left for somebody to discover on payday.
            //
            // The threshold and the arithmetic are JobMoney's, not this
            // screen's. They used to be copied here -- a bare 35.0 and the
            // division written out again -- beside a second copy in
            // EstimateEngine that raises the matching warning, with nothing
            // comparing the two. See JobMoney.keptMargin.
            val margin = JobMoney.keptMargin(
                grandTotal = totals.grandTotal,
                tax = totals.tax,
                materialsSubtotal = totals.materialsSubtotal,
            )

            if (session.canSeeMoney && margin.worthShowing) {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(Space.sm)
                ) {
                    HeadlineFigure(
                        label = stringResource(R.string.est_headline_price),
                        value = Money.format(totals.grandTotal),
                        modifier = Modifier.weight(1f)
                    )
                    HeadlineFigure(
                        label = stringResource(R.string.est_headline_materials),
                        value = Money.format(totals.materialsSubtotal),
                        modifier = Modifier.weight(1f)
                    )
                    HeadlineFigure(
                        label = stringResource(R.string.est_headline_kept),
                        value = Money.format(margin.kept),
                        // The only colour on the strip, and only when it means
                        // something. A margin that is fine says so by being
                        // the same colour as everything else.
                        tint = if (margin.thin) MaterialTheme.semantic.warning else null,
                        footnote = "%.0f%%".format(margin.percent),
                        modifier = Modifier.weight(1f)
                    )
                }
                Text(
                    stringResource(R.string.est_headline_kept_note),
                    style = MaterialTheme.typography.bodySmall,
                    color = if (margin.thin) MaterialTheme.semantic.warning
                            else MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = Space.sm)
                )
                Spacer(Modifier.height(Space.md))
                Text(
                    stringResource(R.string.est_how_built),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(Modifier.height(Space.sm))
            }

            // The parts, in the order the job is actually built up: what gets
            // bought and done, before tax, markup or discount touch any of it.
            TotalRow(stringResource(R.string.est2_materials), Money.format(totals.materialsSubtotal))
            if (totals.laborCost > 0.0) TotalRow(stringResource(R.string.estimate_labor), Money.format(totals.laborCost))
            if (totals.gateCharge > 0.0) {
                TotalRow(
                    stringResource(R.string.est2_gates_line, "%.0f".format(totals.gateFeet), Money.format(job?.gateRatePerFt ?: 0.0)),
                    Money.format(totals.gateCharge)
                )
            }
            if (totals.teardownCost > 0.0) {
                TotalRow(stringResource(R.string.est2_teardown_existing), Money.format(totals.teardownCost - totals.trashHaulFee))
            }
            if (totals.trashHaulFee > 0.0) TotalRow(stringResource(R.string.est2_haul_away_fee), Money.format(totals.trashHaulFee))
            if (totals.changeOrderCost > 0.0 || totals.changeOrderFeet > 0.0) {
                TotalRow(
                    stringResource(R.string.est2_approved_extra_work) +
                        if (totals.changeOrderFeet > 0.0) " " + stringResource(R.string.est2_plus_feet, "%.0f".format(totals.changeOrderFeet)) else "",
                    Money.format(totals.changeOrderCost)
                )
            }

            // Tax belongs here, with the parts -- the markup is taken on a base
            // that already includes it. Shown below the subtotal instead, the
            // rows above the subtotal did not add up to it and a 20% markup
            // read as 21.4% of the figure printed next to it.
            TotalRow(stringResource(R.string.est2_tax_pct, "${job?.taxRatePercent ?: 0}"), Money.format(totals.tax))
            // WHAT the tax was taken on, whenever that is not all the materials.
            //
            // Nothing on this screen said so, and it hid a real fault for weeks:
            // four catalog items were flagged not-taxable -- the vinyl panels,
            // which are the most expensive thing on a vinyl fence -- so 7% was
            // being charged on 2,955.59 of a 9,475.34 takeoff and the only clue
            // was that the figure felt small. A rate and a total tell you nothing
            // about the base between them.
            //
            // Shown only when the two differ, so an ordinary job where everything
            // is taxed gains no extra line. Read straight off the engine's own
            // taxableSubtotal; nothing is recomputed here.
            if (totals.taxRateIsSet(job) &&
                kotlin.math.abs(totals.taxableSubtotal - totals.materialsSubtotal) > 0.005) {
                Text(
                    stringResource(
                        R.string.est2_tax_base_note,
                        Money.format(totals.taxableSubtotal),
                        Money.format(totals.materialsSubtotal)
                    ),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.semantic.warning
                )
            }

            // The subtotal is the engine's own markup base (Totals.preMarkup),
            // not a second sum added up in the screen. Adding it up here is
            // exactly how tax got left out of it, and a screen that does its
            // own arithmetic on money is what check-parity.mjs exists to stop.
            Divider(modifier = Modifier.padding(vertical = Space.sm))
            TotalRow(stringResource(R.string.est2_subtotal), Money.format(totals.preMarkup))

            if (totals.markupAmount > 0.0) TotalRow(stringResource(R.string.est2_markup_pct, "${job?.markupPercent ?: 0}"), Money.format(totals.markupAmount))
            if (totals.discountAmount > 0.0) {
                TotalRow(
                    if (job?.pricingTierName?.isNotBlank() == true)
                        stringResource(R.string.est2_discount_tier_pct, job?.pricingTierName ?: "", "${job?.discountPercent ?: 0}")
                    else stringResource(R.string.est2_discount_pct, "${job?.discountPercent ?: 0}"),
                    "-" + Money.format(totals.discountAmount)
                )
            }

            Divider(modifier = Modifier.padding(vertical = Space.sm))
            TotalRow(stringResource(R.string.estimate_total), Money.format(totals.grandTotal), bold = true)

            // The deposit is a plain job field, not a Totals figure, and the
            // balance comes from JobMoney -- the one place that already knows
            // what has been paid -- rather than grandTotal minus deposit here,
            // which would forget any payment recorded after the deposit.
            //
            // It is billed against billableTotal, not grandTotal: once the
            // customer has signed, what they owe is the price they accepted
            // plus signed extra work. Against the live estimate, a material
            // price moving after acceptance quietly changed the balance due
            // on a job already under contract.
            //
            // The deposit row prints what the customer may be ASKED for --
            // JobMoney.depositAsked, the stored figure capped at the price --
            // not the raw stored number. This card and the contract PDF were
            // the two surfaces that printed it uncapped while the quote page,
            // the approval email, the pay link and the office all capped it,
            // so a $3,963 deposit on a $3,620 job read $3,963 here and
            // $3,620 on the customer's own page. One decision now, in
            // JobMoney, which also says why it is capped and not refused.
            if (job != null) {
                val billable = JobMoney.billableTotal(job, totals.grandTotal, changeOrders)
                val depositAsked = JobMoney.depositAsked(job, billable)
                if (depositAsked > 0.0) {
                    TotalRow(stringResource(R.string.est2_deposit_asked), Money.format(depositAsked))
                    TotalRow(stringResource(R.string.est2_balance_due), Money.format(JobMoney.balance(job, billable)))
                }

                // WHY THE DEPOSIT IS NOT THE FIGURE THE PRICE SUGGESTS.
                //
                // Nothing said this before, so a deposit frozen on purpose and
                // a deposit that was not following looked the same here -- and
                // the second reading is the one that got reported, twice.
                //
                // Shown only when the two figures actually differ, so a job
                // whose deposit IS following says nothing at all. The one case
                // with no line is NOTHING_TO_SUGGEST: there is no figure to
                // name, and "we cannot suggest a deposit" on a job that is
                // still being priced is noise.
                val (follow, suggested) = JobMoney.depositFollow(
                    job, JobMoney.materialsToBuy(totals, changeOrders), billable
                )
                val differs = kotlin.math.abs(suggested - job.depositAmount) > 0.005
                if (differs && follow != JobMoney.DepositFollow.NOTHING_TO_SUGGEST &&
                    follow != JobMoney.DepositFollow.FOLLOWING
                ) {
                    Text(
                        stringResource(
                            when (follow) {
                                JobMoney.DepositFollow.CUSTOMER_AGREED -> R.string.est2_deposit_agreed
                                else -> R.string.est2_deposit_typed
                            },
                            Money.format(suggested)
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    // The way back, and ONLY where it is safe. On a job the
                    // customer has agreed to there is no button: changing that
                    // deposit is changing the deal, and the re-approval path is
                    // what that goes through.
                    if (follow == JobMoney.DepositFollow.TYPED_BY_HAND && !session.isGuestDemo) {
                        TextButton(onClick = onFollowPrice) {
                            Text(stringResource(R.string.est2_deposit_follow_again))
                        }
                    }
                }
            }

            if (job != null && totals.grandTotal <= job!!.minimumJobCharge && job!!.minimumJobCharge > 0.0) {
                Text(
                    stringResource(R.string.est2_minimum_charge_applied, Money.format(job!!.minimumJobCharge)),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            if (job != null && totals.laborCost <= job!!.minimumLaborCharge && job!!.minimumLaborCharge > 0.0) {
                Text(
                    stringResource(R.string.est2_minimum_labor_charge_applied, Money.format(job!!.minimumLaborCharge)),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

/**
 * The contract total, divided between the sides, for splitting with a
 * neighbour.
 *
 * A READOUT. Every figure is [EstimateEngine.splitByRun] dividing the total
 * the card above it already shows; nothing here is stored, signed or billed,
 * and the contract total does not move. SideSplitSumsTest holds the parts to
 * summing to the whole exactly, which is the only reason this is safe to put
 * in front of two neighbours at once.
 *
 * Collapsed by default, and absent entirely on a job with one side -- see
 * splitByRun, which returns nothing to split rather than one side carrying
 * all of it.
 */
@Composable
private fun SideSplitCard(
    runs: List<FenceRun>,
    lineItems: List<EstimateLineItem>,
    totals: EstimateEngine.Totals,
) {
    val shares = remember(runs, lineItems, totals.grandTotal) {
        EstimateEngine.splitByRun(runs, lineItems, totals)
    }
    if (shares.isEmpty()) return
    val byId = remember(runs) { runs.associateBy { it.id } }
    var expanded by remember { mutableStateOf(false) }

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().padding(Space.card)) {
            Row(
                modifier = Modifier.fillMaxWidth().clickable { expanded = !expanded },
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    stringResource(R.string.side_split_title),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.weight(1f),
                )
                Icon(
                    if (expanded) Icons.Filled.ExpandLess else Icons.Filled.ExpandMore,
                    contentDescription = null,
                )
            }
            if (expanded) {
                Spacer(Modifier.height(Space.sm))
                Text(
                    stringResource(R.string.side_split_subtitle),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(Space.sm))
                shares.forEach { side ->
                    val name = byId[side.runId]?.label?.ifBlank { null }
                        ?: stringResource(R.string.est2_untitled_run)
                    Text(
                        stringResource(R.string.side_split_row, name, Money.format(side.share)),
                        style = MaterialTheme.typography.bodyLarge,
                    )
                    Text(
                        stringResource(
                            R.string.side_split_detail,
                            Money.format(side.ownMaterials),
                            // Its share of everything that is not its own
                            // materials: labour, tax, markup, teardown, gates
                            // and the job-level lines. Shown as a figure
                            // rather than a percentage because the percentage
                            // is the thing nobody argues about and the dollars
                            // are the thing they do.
                            Money.format((side.share - side.ownMaterials).coerceAtLeast(0.0)),
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Spacer(Modifier.height(Space.xs))
                }
                Spacer(Modifier.height(Space.xs))
                Text(
                    stringResource(R.string.side_split_basis),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(
                    stringResource(R.string.side_split_sums),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

@Composable
private fun WarningsCard(warnings: List<EstimateWarning>) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)
    ) {
        Column(Modifier.fillMaxWidth().padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.sm)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.WarningAmber, contentDescription = null, tint = MaterialTheme.colorScheme.onErrorContainer)
                Text("  " + stringResource(R.string.est_before_you_send), fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onErrorContainer)
            }
            warnings.forEach { warning ->
                val text = if (warning.reasonParts != null) {
                    val joiner = stringResource(R.string.eng2_reason_joiner)
                    val resolved = warning.reasonParts.map { (res, a) -> stringResource(res, *a.toTypedArray()) }
                    stringResource(warning.textRes, resolved.joinToString(" " + joiner + " "))
                } else stringResource(warning.textRes, *warning.args.toTypedArray())
                Text("•  $text", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onErrorContainer)
            }
        }
    }
}

@Composable
private fun TotalRow(label: String, value: String, bold: Boolean = false) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal)
        Text(value, fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal)
    }
}

@Composable
private fun ExportSection(
    viewModel: EstimateViewModel,
    job: Job,
    onOpenSupplierPrices: (Long) -> Unit,
    /** False in the guest demo: no signature may be captured against sample data. */
    editable: Boolean,
    /**
     * Why the contract and the invoice may not go, decided once for the whole
     * screen. Shared with the sticky bar's Send, which is the whole point:
     * see the hoisting note in [EstimateScreen].
     */
    lock: EstimateSendLock,
    /** Prices on this job nobody has confirmed; named, not counted, in the pre-send dialog. */
    unverified: List<String>,
    /** The contract still carries the replace-me right-to-cancel block. */
    legalGap: Boolean,
    /** The one send action on this screen. Asks first where it has to. */
    onSendContract: () -> Unit,
    /** Hands any other document to the share sheet, unchanged. */
    onShare: (com.fenceestimator.app.estimate.JobDocument) -> Unit,
    /** The drawing on its own, behind none of the send blockers. */
    onShareSitePlan: () -> Unit,
) {
    val totals by viewModel.totals.collectAsState()
    var showSignaturePad by remember { mutableStateOf(false) }

    // Both refusals, computed once for the screen in [estimateSendLock] and
    // handed down. Read through the lock rather than recomputed here, so the
    // button in this list and the Send on the sticky bar cannot disagree.
    val needsResign = lock.needsResign
    val zeroQuoteBlocked = lock.zeroQuoteBlocked

    Column {
        if (needsResign) {
            Card(
                Modifier.fillMaxWidth().padding(bottom = Space.sm),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)
            ) {
                Column(Modifier.padding(Space.md)) {
                    Text(
                        stringResource(R.string.est2_changed_after_signed_title),
                        style = MaterialTheme.typography.titleSmall,
                        color = MaterialTheme.colorScheme.onErrorContainer
                    )
                    val reason = JobMoney
                        .staleSignatureReasonParts(job, totals.grandTotal, totals.billableLinearFeet)
                        .map { (res, args) -> stringResource(res, *args.toTypedArray()) }
                        .joinToString(" " + stringResource(R.string.eng2_reason_joiner) + " ")
                    Text(
                        stringResource(
                            R.string.est2_changed_after_signed_body,
                            reason,
                            job.customerName.ifBlank { stringResource(R.string.est2_the_customer) }
                        ),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onErrorContainer
                    )
                }
            }
        }

        // Two different mechanisms can record the same "I agree to this
        // price" event: a drawn signature captured here, or a typed name
        // approved on the emailed/texted quote page (Job.quoteApprovedAt).
        // Checking only the drawn signature meant a customer who had already
        // approved online was shown "Sign to Accept" again in person -- the
        // same document, asked for twice. If there is no drawn signature but
        // there IS an online approval, say so plainly instead of demanding a
        // signature the customer already gave.
        val approvedOnlineOnly = job.signatureImagePath == null && job.quoteApprovedAt != null
        if (job.signatureImagePath != null) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(bottom = Space.sm)) {
                coil.compose.AsyncImage(
                    model = job.signatureImagePath, contentDescription = null,
                    modifier = Modifier.height(40.dp).weight(1f)
                )
                // Send Contract below is the one filled, primary action on this
                // scroll -- re-signing is a secondary path back into it, and two
                // filled buttons in the same column reads as "pick either", when
                // only one of them is the actual next step for most estimates.
                //
                // Guarded here too, not just in captureSignature: this button
                // sits behind canSeeMoney, which the guest demo deliberately
                // holds, so the permission alone would wave it through.
                if (editable) {
                    OutlinedButton(onClick = { showSignaturePad = true }) {
                        Text(stringResource(if (needsResign) R.string.est2_get_new_signature else R.string.est2_re_sign))
                    }
                }
            }
        } else if (approvedOnlineOnly) {
            val approvedDateFormat = com.fenceestimator.app.ui.components.rememberDayText(com.fenceestimator.app.ui.components.DayText.DATE)
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(bottom = Space.sm)) {
                Text(
                    stringResource(
                        R.string.est2_approved_online,
                        job.quoteApprovedName.ifBlank { stringResource(R.string.est2_the_customer) },
                        approvedDateFormat.format(java.util.Date(job.quoteApprovedAt!!))
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.weight(1f)
                )
                // A wet signature is never required once the customer has
                // already approved online -- this is purely optional, for an
                // owner who wants one on file too.
                if (editable) {
                    OutlinedButton(onClick = { showSignaturePad = true }) {
                        Text(stringResource(R.string.est2_add_wet_signature))
                    }
                }
            }
        } else if (editable) {
            OutlinedButton(onClick = { showSignaturePad = true }, modifier = Modifier.fillMaxWidth()) {
                Text(stringResource(R.string.est_sign_to_accept))
            }
            Spacer(Modifier.height(Space.sm))
        }
        // Says plainly that the figures are a guess, because they are.
        //
        // A contractor who signs a customer to a number and then finds the
        // material costs more has no way back. The catalog is close enough to
        // quote from and not close enough to bank on, so the difference is
        // stated rather than left for someone to remember.
        if (job.materialPricesConfirmedAt == null) {
            Card(
                Modifier.fillMaxWidth().padding(bottom = Space.sm),
                colors = CardDefaults.cardColors(
                    containerColor = MaterialTheme.colorScheme.tertiaryContainer
                )
            ) {
                Column(Modifier.padding(Space.md)) {
                    Text(
                        stringResource(R.string.est2_provisional_pricing),
                        style = MaterialTheme.typography.titleSmall,
                        color = MaterialTheme.colorScheme.onTertiaryContainer
                    )
                    Text(
                        stringResource(R.string.est2_provisional_pricing_body),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onTertiaryContainer
                    )
                    Spacer(Modifier.height(Space.sm))
                    OutlinedButton(
                        onClick = { onOpenSupplierPrices(job.id) },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text(stringResource(R.string.est_enter_supplier_prices)) }
                }
            }
        }

        // Four documents, named for who reads them.
        //
        // There used to be two buttons that produced nearly the same page: the
        // customer got a full material breakdown with buying prices on it, and
        // the "invoice" was that same page again under another heading. Neither
        // reader was served -- the customer agreed a price for a finished
        // fence, and the supplier is the one who sends prices back.
        // The contract is the one document with legal weight, and the terms
        // it prints still carry a block the owner is meant to replace with
        // their state's right-to-cancel wording. Sending it without that can
        // make the whole agreement unenforceable, so this asks once instead
        // of letting it go quietly. It asks rather than refuses: an owner may
        // have had this reviewed, or be sending a copy to themselves, and
        // this app does not know which.
        Button(
            onClick = onSendContract,
            enabled = !lock.blocked,
            modifier = Modifier.fillMaxWidth()
        ) {
            Icon(Icons.Filled.Share, contentDescription = null)
            Text("  " + stringResource(R.string.est_send_contract))
        }
        // A greyed button with no reason on it reads as the app being broken.
        // The banner above says why, but it scrolls away on a long estimate and
        // the button is what the eye lands on.
        Text(
            when {
                needsResign -> stringResource(R.string.est2_locked_price_changed)
                zeroQuoteBlocked -> stringResource(R.string.est2_locked_zero_quote)
                unverified.isNotEmpty() ->
                    stringResource(R.string.est_unverified_banner, unverified.size)
                legalGap -> stringResource(R.string.contract_legal_gap_banner)
                else -> stringResource(R.string.est2_contract_hint)
            },
            style = MaterialTheme.typography.bodySmall,
            color = when {
                needsResign || zeroQuoteBlocked -> MaterialTheme.colorScheme.error
                unverified.isNotEmpty() || legalGap -> MaterialTheme.semantic.warning
                else -> MaterialTheme.colorScheme.onSurfaceVariant
            }
        )
        Spacer(Modifier.height(Space.sm))

        OutlinedButton(
            onClick = { onShare(com.fenceestimator.app.estimate.JobDocument.SUPPLIER_REQUEST) },
            modifier = Modifier.fillMaxWidth()
        ) {
            Icon(Icons.Filled.Share, contentDescription = null)
            Text("  " + stringResource(R.string.est_send_material_list))
        }
        Spacer(Modifier.height(Space.sm))

        // THE DRAWING ON ITS OWN, and the one document here with no figure on
        // it anywhere.
        //
        // The plan only ever existed inside the contract and the invoice, so
        // anybody who needed just the layout -- an HOA packet, a permit
        // counter, a crew member who wants the gate positions without the
        // customer's price on his phone -- had nothing to hand over but a
        // priced document. The workaround is a screenshot of the drawing
        // screen, which loses the scale, the gate widths and the heights.
        //
        // Behind none of the send blockers above, and that is not an
        // oversight: a signature gate and a pre-send price check exist to stop
        // a WRONG FIGURE reaching a customer, and there is no figure on this
        // sheet to be wrong.
        OutlinedButton(
            // The same lambda the sticky bar's share icon calls.
            onClick = onShareSitePlan,
            modifier = Modifier.fillMaxWidth()
        ) {
            Icon(Icons.Filled.Share, contentDescription = null)
            Text("  " + stringResource(R.string.est_send_site_plan))
        }
        Text(
            stringResource(R.string.est_site_plan_hint),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Text(
            stringResource(R.string.est2_material_list_hint),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Spacer(Modifier.height(Space.sm))

        // THE INVOICE IS NOT A STEP ANY MORE, it is a document you ask for.
        //
        // The quote page already shows the price, what is included, the
        // deposit and the balance; the approval email already sends the copy
        // she keeps; the payment link already bills the exact figure. What
        // the invoice still gives that none of those do is a PDF somebody can
        // print, file, or hand to an accountant or an HOA -- which is a thing
        // you go and get, not a stage in getting paid.
        //
        // Nothing is removed and nothing can be missed: it is one tap behind
        // a line that says what is under it. Its own locks are unchanged.
        var showInvoice by remember(job.id) { mutableStateOf(false) }
        if (!showInvoice) {
            TextButton(onClick = { showInvoice = true }, modifier = Modifier.fillMaxWidth()) {
                Text(stringResource(R.string.est_need_a_pdf))
            }
        } else {
        OutlinedButton(
            onClick = { onShare(com.fenceestimator.app.estimate.JobDocument.CUSTOMER_INVOICE) },
            // A bill for a job nobody agreed to is how disputes start. The
            // invoice waits for acceptance -- a drawn signature or an online
            // approval, either one -- the contract button stays live above
            // because it is the path TO that acceptance. Also locked on a $0
            // quote for the same reason the contract button is: a bill asking
            // a customer to pay nothing is never the right document to send,
            // and this closes the one door that could still reach one after
            // a $0 estimate was hand-signed in person rather than sent.
            enabled = !lock.blocked && com.fenceestimator.app.estimate.JobMoney.isAccepted(job),
            modifier = Modifier.fillMaxWidth()
        ) {
            Icon(Icons.Filled.Share, contentDescription = null)
            Text("  " + stringResource(R.string.est_send_invoice))
        }
        Text(
            when {
                needsResign -> stringResource(R.string.est2_locked_price_changed)
                zeroQuoteBlocked -> stringResource(R.string.est2_locked_zero_quote)
                !com.fenceestimator.app.estimate.JobMoney.isAccepted(job) -> stringResource(R.string.est2_locked_until_signed)
                else -> stringResource(R.string.est2_invoice_hint)
            },
            style = MaterialTheme.typography.bodySmall,
            color = if (needsResign || zeroQuoteBlocked || !com.fenceestimator.app.estimate.JobMoney.isAccepted(job)) MaterialTheme.colorScheme.error
            else MaterialTheme.colorScheme.onSurfaceVariant
        )
        }
        Spacer(Modifier.height(Space.sm))

        // The internal copy shows what the job costs YOU -- supplier prices,
        // margin, everything the customer documents exist to protect. It sits
        // one tap from those documents in the same column, so a mis-tap here
        // hands a customer your buying prices. One extra tap is cheap
        // insurance against the leak the whole document system was built to
        // prevent.
        var confirmInternalShare by remember { mutableStateOf(false) }
        OutlinedButton(
            onClick = { confirmInternalShare = true },
            modifier = Modifier.fillMaxWidth()
        ) {
            Icon(Icons.Filled.Share, contentDescription = null)
            Text("  " + stringResource(R.string.est_working_copy))
        }
        if (confirmInternalShare) {
            androidx.compose.material3.AlertDialog(
                onDismissRequest = { confirmInternalShare = false },
                title = { Text(stringResource(R.string.est_internal_share_title)) },
                text = { Text(stringResource(R.string.est_internal_share_body)) },
                confirmButton = {
                    Button(onClick = {
                        confirmInternalShare = false
                        onShare(com.fenceestimator.app.estimate.JobDocument.WORKING_ESTIMATE)
                    }) { Text(stringResource(R.string.est_internal_share_confirm)) }
                },
                dismissButton = {
                    OutlinedButton(onClick = { confirmInternalShare = false }) {
                        Text(stringResource(R.string.action_cancel))
                    }
                }
            )
        }
        Text(
            stringResource(R.string.est2_working_copy_hint),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }

    if (showSignaturePad) {
        com.fenceestimator.app.ui.components.SignaturePadDialog(
            onSave = { path -> viewModel.captureSignature(path); showSignaturePad = false },
            onDismiss = { showSignaturePad = false }
        )
    }
}

/** What a document can be carrying that a customer should not receive quietly. */
private enum class SendBlocker { LEGAL, UNVERIFIED_PRICES, NO_MATERIALS }

@Composable
private fun EditLineItemDialog(
    item: EstimateLineItem,
    /** False hides Delete; see the caller for which lines this person may delete. */
    canDelete: Boolean,
    /** False in the guest demo: the fields below read, Save and Delete are gone. */
    editable: Boolean,
    onSave: (EstimateLineItem) -> Unit,
    onDelete: () -> Unit,
    /** Non-null for a takeoff line somebody changed: offers the way back to the drawing's number. */
    onUseSuggested: (() -> Unit)?,
    onDismiss: () -> Unit
) {
    var description by remember { mutableStateOf(item.description) }
    var qtyText by remember { mutableStateOf(item.quantity.toString()) }
    // The price this line is actually charging, which is the supplier's figure
    // when there is one. Showing unitPrice meant the box opened with a number
    // the estimate was not using.
    var priceText by remember { mutableStateOf(item.effectiveUnitPrice.toString()) }
    var unit by remember { mutableStateOf(item.unit) }
    // Read through the one door that refuses NaN and Infinity -- see
    // SurveyViewModel.readFiniteAmount for what one of those reaching the
    // engine does to a quote. Read HERE rather than inside onClick, because
    // the refusal has to reach the fields and the Save button as well: the
    // old code parsed inside the button and silently did nothing on a figure
    // it could not use, which looks exactly like a dialog that has stopped
    // working.
    val qtyRead = SurveyViewModel.readFiniteAmount(qtyText)
    val priceRead = SurveyViewModel.readFiniteAmount(priceText)
    val qtyProblem = qtyRead.refusal?.takeIf { editable }
    val priceProblem = priceRead.refusal?.takeIf { editable }
    // Delete used to sit right next to Save with nothing between a tap and
    // the line being gone. This one has no path back through Deleted Items --
    // the tombstone is written but the trash screen never lists estimate
    // line items -- so the warning has to say that plainly rather than
    // imply a safety net that isn't there.
    var confirmingDelete by remember { mutableStateOf(false) }

    androidx.compose.material3.AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.est_edit_line_item)) },
        text = {
            Column {
                OutlinedTextField(value = description, onValueChange = { description = it }, readOnly = !editable, label = { Text(stringResource(R.string.est_description)) }, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(Space.sm))
                Row(horizontalArrangement = Arrangement.spacedBy(Space.sm)) {
                    OutlinedTextField(
                        value = qtyText, onValueChange = { qtyText = it }, readOnly = !editable,
                        label = { Text(stringResource(R.string.est_qty)) },
                        isError = qtyProblem != null,
                        supportingText = if (qtyProblem != null) {
                            { Text(stringResource(numberRefusalMessage(qtyProblem))) }
                        } else null,
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(value = unit, onValueChange = { unit = it }, readOnly = !editable, label = { Text(stringResource(R.string.est_unit)) }, modifier = Modifier.weight(1f))
                }
                Spacer(Modifier.height(Space.sm))
                OutlinedTextField(
                    value = priceText, onValueChange = { priceText = it }, readOnly = !editable,
                    label = { Text(stringResource(R.string.est_unit_price)) },
                    isError = priceProblem != null,
                    supportingText = if (priceProblem != null) {
                        { Text(stringResource(numberRefusalMessage(priceProblem))) }
                    } else null,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            // A guest gets Close, not Save -- there is nothing behind this
            // dialog for Save to write to that the demo is allowed to touch.
            if (!editable) {
                Button(onClick = onDismiss) { Text(stringResource(R.string.action_close)) }
            } else {
                Button(
                    enabled = qtyRead.refusal == null && priceRead.refusal == null,
                    onClick = {
                        val qty = qtyRead.value ?: return@Button
                        val price = priceRead.value ?: return@Button
                        // A price typed by hand is the newest decision on this line, so
                        // it has to win. The supplier figure outranks unitPrice
                        // everywhere the total is worked out, so leaving it in place
                        // made editing the price look like it did nothing at all.
                        val supplierNowStale = item.supplierUnitPrice != null &&
                            kotlin.math.abs(price - item.effectiveUnitPrice) > 0.005
                        // Save with nothing changed is not an edit. It used to mark
                        // the line hand-edited anyway -- and a hand-edited line no
                        // longer follows the drawing, so opening a line and tapping
                        // Save froze it for good.
                        val nothingChanged = description == item.description &&
                            qty == item.quantity && unit == item.unit &&
                            kotlin.math.abs(price - item.effectiveUnitPrice) <= 0.005
                        if (nothingChanged) {
                            onDismiss()
                            return@Button
                        }
                        onSave(
                            item.copy(
                                description = description, quantity = qty, unitPrice = price,
                                unit = unit, isAutoGenerated = false,
                                supplierUnitPrice = if (supplierNowStale) null else item.supplierUnitPrice
                            )
                        )
                    }
                ) { Text(stringResource(R.string.action_save)) }
            }
        },
        dismissButton = {
            // Nothing here at all for a guest: Close above is already the
            // whole story, and an empty slot is how AlertDialog is meant to
            // be told this dialog has no second button.
            if (editable) {
                Column(horizontalAlignment = Alignment.End) {
                    if (onUseSuggested != null) {
                        OutlinedButton(onClick = onUseSuggested) { Text(stringResource(R.string.est_use_suggested)) }
                        Spacer(Modifier.height(Space.xs))
                    }
                    Row {
                        if (canDelete) {
                            OutlinedButton(onClick = { confirmingDelete = true }) { Text(stringResource(R.string.action_delete)) }
                            Spacer(Modifier.width(Space.sm))
                        }
                        OutlinedButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) }
                    }
                    if (!canDelete) {
                        Text(
                            stringResource(R.string.est_delete_needs_permission),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }
    )

    if (editable && confirmingDelete) {
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { confirmingDelete = false },
            title = { Text(stringResource(R.string.est_delete_line_item_title)) },
            text = { Text(stringResource(R.string.est_delete_line_item_body, item.description.ifBlank { stringResource(R.string.est_this_line_item) })) },
            confirmButton = {
                Button(onClick = { confirmingDelete = false; onDelete() }) { Text(stringResource(R.string.action_delete)) }
            },
            dismissButton = {
                OutlinedButton(onClick = { confirmingDelete = false }) { Text(stringResource(R.string.action_cancel)) }
            }
        )
    }
}

/**
 * Where a post count came from, line by line.
 *
 * "Why does it say thirty-three posts?" is the first thing a contractor asks
 * of any estimating tool, and the answer decides whether they trust the rest
 * of the number. Shown as the arithmetic in the order it happens, with the
 * same words the takeoff uses, so it reads as a derivation rather than a
 * justification. The figures come from the engine that built the takeoff --
 * not from a second copy of the rules -- so the explanation cannot drift
 * away from the count it explains.
 */
@Composable
private fun PostWorkingsDialog(
    w: com.fenceestimator.app.estimate.PostWorkings,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.posts_why_title, w.totalPosts)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(Space.xs)) {
                WorkingRow(
                    stringResource(R.string.posts_why_fence),
                    stringResource(R.string.posts_why_feet, String.format("%.1f", w.fenceFeet))
                )
                if (w.gateFeet > 0.005f) {
                    WorkingRow(
                        stringResource(R.string.posts_why_gates_out),
                        "-" + stringResource(R.string.posts_why_feet, String.format("%.1f", w.gateFeet))
                    )
                    WorkingRow(
                        stringResource(R.string.posts_why_net),
                        stringResource(R.string.posts_why_feet, String.format("%.1f", w.netFeet))
                    )
                }
                Divider(Modifier.padding(vertical = Space.xs))
                WorkingRow(
                    stringResource(R.string.posts_why_spacing, String.format("%.1f", w.spacingFt)),
                    stringResource(R.string.posts_why_bays, w.bays)
                )
                // THE SPACING STARTS AGAIN at every corner and gate, so "70 ft
                // at 8 ft spacing" is nine on a calculator and ten here. Said
                // out loud whenever there was more than one piece; a run
                // counted as one length has nothing to explain and gets no row.
                if (w.stretchCount > 1) {
                    WorkingRow(stringResource(R.string.posts_why_sides), "${w.stretchCount}")
                }
                if (w.openRun) WorkingRow(stringResource(R.string.posts_why_open_end), "+1")
                if (w.gateCount > 0) {
                    WorkingRow(stringResource(R.string.posts_why_gate_split), "-${w.gateCount}")
                }
                WorkingRow(stringResource(R.string.posts_why_along_line), "${w.standardEstimate}", bold = true)
                Divider(Modifier.padding(vertical = Space.xs))
                // Corners and ends are not extra posts -- they are posts the
                // line already counted, standing in particular places. Saying
                // so stops the next question, which is always "then why are
                // corners listed separately?"
                if (w.cornerPosts > 0) WorkingRow(stringResource(R.string.posts_why_corners), "${w.cornerPosts}")
                if (w.endPosts > 0) WorkingRow(stringResource(R.string.posts_why_ends), "${w.endPosts}")
                WorkingRow(stringResource(R.string.posts_why_line), "${w.linePosts}")
                if (w.gatePosts > 0) WorkingRow(stringResource(R.string.posts_why_gate_posts), "+${w.gatePosts}")
                // Where two sides are attached they share ONE post instead of
                // ending in two, so the total comes down. Without this row the
                // sheet's own addition stops adding up on any joined run --
                // corners + ends + line + gate would not reach the bold total
                // below, and nothing would say why. He checks this sheet with a
                // pencil; a figure he cannot reconcile is worse than no sheet.
                if (w.postsSharedAtJoints > 0) {
                    WorkingRow(stringResource(R.string.posts_why_shared), "-${w.postsSharedAtJoints}")
                }
                Divider(Modifier.padding(vertical = Space.xs))
                WorkingRow(stringResource(R.string.posts_why_total), "${w.totalPosts}", bold = true)
                Text(
                    stringResource(R.string.posts_why_footer),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = Space.sm)
                )
            }
        },
        confirmButton = { Button(onClick = onDismiss) { Text(stringResource(R.string.action_close)) } }
    )
}

@Composable
private fun WorkingRow(label: String, value: String, bold: Boolean = false) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(
            label,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = if (bold) FontWeight.SemiBold else FontWeight.Normal,
            modifier = Modifier.weight(1f)
        )
        Text(
            value,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = if (bold) FontWeight.Bold else FontWeight.Medium
        )
    }
}

/**
 * One of the three figures a contractor has to be able to tell apart at a
 * glance: what the customer pays, what the materials cost, what is left.
 *
 * Big enough to read from arm's length in a truck, and set in tabular
 * figures so three of them side by side line up on the decimal instead of
 * dancing about as the numbers change. The label sits above the figure
 * rather than beside it: the eye should land on the money.
 */
@Composable
private fun HeadlineFigure(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    tint: androidx.compose.ui.graphics.Color? = null,
    footnote: String? = null,
) {
    Column(modifier) {
        Text(
            label,
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 2
        )
        Spacer(Modifier.height(2.dp))
        Text(
            value,
            style = MaterialTheme.typography.titleMedium.copy(
                fontFeatureSettings = "tnum"
            ),
            color = tint ?: MaterialTheme.colorScheme.onSurface,
            maxLines = 1
        )
        if (footnote != null) {
            Text(
                footnote,
                style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum"),
                color = tint ?: MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}
