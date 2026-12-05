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

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun JobDetailScreen(
    jobId: Long,
    onBack: () -> Unit,
    onOpenSurvey: (Long) -> Unit,
    onOpenEstimate: (Long) -> Unit,
    onOpenRun: (Long) -> Unit,
    onOpenInventory: (Long) -> Unit,
    onOpenCrewView: (Long) -> Unit,
    /**
     * The crew's pull sheet.
     *
     * PullSheetScreen, its view model, its logic file and its JavaScript
     * mirror test all existed and were finished; Routes.PULL_SHEET existed;
     * pull_sheet_open_button existed in all three languages. Nothing anywhere
     * navigated to it, and no NavHost registered the route, so none of it
     * could be reached from the running app. Wired here because 5(b) asks for
     * a Pull sheet quick action, which is the button that string was written
     * for.
     */
    onOpenPullSheet: (Long) -> Unit,
    onDeleted: () -> Unit
) {
    val app = currentApp()
    val context = LocalContext.current
    val viewModel: JobDetailViewModel = viewModel(
        key = "job_detail_$jobId",
        factory = GenericViewModelFactory { JobDetailViewModel(app.repository, jobId, app.session, app.settingsStore.profile) }
    )
    val runsViewModel: FenceRunListViewModel = viewModel(
        key = "job_runs_$jobId",
        factory = GenericViewModelFactory { FenceRunListViewModel(app.repository, jobId, app.session) }
    )
    val job by viewModel.job.collectAsState()
    /** The live contract figures, so the signature check compares against what the estimate says now. */
    val jobTotals by viewModel.contractTotal.collectAsState()
    val allJobs by viewModel.allJobs.collectAsState()
    val runs by runsViewModel.runs.collectAsState()
    val pricingTiers by viewModel.pricingTiers.collectAsState()
    val manufacturers by viewModel.manufacturers.collectAsState()
    val photos by viewModel.photos.collectAsState()
    val employees by viewModel.employees.collectAsState()
    val expenses by viewModel.expenses.collectAsState()
    val punchList by viewModel.punchList.collectAsState()
    val changeOrders by viewModel.changeOrders.collectAsState()
    val timeEntries by viewModel.timeEntries.collectAsState()
    val profile by app.settingsStore.profile.collectAsState(initial = BusinessProfile())
    val session by app.session.state.collectAsState()
    // Who answers plan-change requests. It was never set, so decisions were
    // recorded with a blank name and the cannot-approve-your-own check had
    // nothing to compare against.
    androidx.compose.runtime.LaunchedEffect(profile.ownerName, session.email) {
        viewModel.decidedByName = profile.ownerName.ifBlank { session.email.orEmpty() }
    }
    // Who to name if a drawing gets put back. Set separately from
    // decidedByName because it answers a different question -- who MADE the
    // change, not who approved somebody else's -- and a restore moves footage
    // the crew are working to, so the entry it writes in their feed has to say
    // whose change it was.
    androidx.compose.runtime.LaunchedEffect(profile.ownerName, session.email, session.role) {
        viewModel.restoredByName = profile.ownerName.ifBlank { session.email.orEmpty() }
        viewModel.restoredByRole = session.role.label
    }
    // `job ?: return` used to render a bare back arrow whether this job was
    // still loading from the local database or had genuinely never made it
    // to this phone -- indistinguishable to whoever is looking at it. This
    // waits out a slow cold start before calling it missing.
    if (job == null) {
        val loadTimedOut = com.fenceestimator.app.ui.components.rememberLoadTimedOut()
        Scaffold(
            topBar = {
                TopAppBar(
                    title = { Text(stringResource(R.string.jd_new_job)) },
                    navigationIcon = {
                        IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, contentDescription = stringResource(R.string.action_back)) }
                    }
                )
            }
        ) { padding ->
            com.fenceestimator.app.ui.components.LoadingOrMissing(
                stillLoading = !loadTimedOut,
                notFoundText = stringResource(R.string.misc_job_not_on_phone),
                modifier = Modifier.padding(padding)
            )
        }
        return
    }
    val currentJob = job!!

    var showAddRunDialog by remember { mutableStateOf(false) }
    // Two flags, not one, and neither is `signingOrder` (ChangeOrdersSection's
    // own state for signing a single change order). A change-order signature
    // and this main-job re-sign write to different places -- one change order,
    // the other the whole job's acceptedTotal -- so conflating them signs the
    // wrong document. `showSignatureConfirm` shows the total first and
    // `showSignaturePad` only opens once it has been seen, because the pad
    // itself shows no price and this button now goes straight to it.
    var showSignatureConfirm by remember { mutableStateOf(false) }
    var showSignaturePad by remember { mutableStateOf(false) }

    val listState = rememberLazyListState()
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    var confirmDeleteJob by remember { mutableStateOf(false) }

    /* WHO WILL WE CHECK, WHEN SHE SAYS YES?
     *
     * quote-view asks whoever opens a quote link for the last four digits of
     * the phone on the job before it records an approval. A job carrying no
     * phone has nothing to check against, so that function lets the approval
     * through on purpose -- refusing would strand a real customer over a field
     * nobody filled in -- and writes quote_approved_without_phone_check. The
     * office raises that afterwards (approved_unverified, 20 Nov 2026). This
     * is the same fact said BEFORE the link goes out, when a phone number is
     * still a thing somebody can type.
     *
     * MEASURED on the live database that day: four of the nine quotes ever
     * approved online were approved with no check at all, every one of them
     * because the job had no phone. The largest was $11,442.36.
     *
     * It warns and does not refuse -- some customers really are email only,
     * and a send button that will not send is the fake control this project
     * keeps writing rules against. Asked inside the coroutine the three send
     * paths already launch (text or share, email now, email on a timer), so
     * there is ONE copy of the question rather than one per button; the
     * Open-the-link button deliberately does not ask, because opening a link
     * sends nothing to anybody.
     */
    var noPhoneAsk by remember {
        mutableStateOf<kotlinx.coroutines.CompletableDeferred<Boolean>?>(null)
    }
    suspend fun mayGoWithoutAPhone(phone: String): Boolean {
        if (phone.isNotBlank()) return true
        val answer = kotlinx.coroutines.CompletableDeferred<Boolean>()
        noPhoneAsk = answer
        return answer.await()
    }

    // The order of the sections below, in one place. Some are hidden from crew
    // accounts, so a hardcoded index would land on the wrong card for them.
    //
    // IT RUNS TO THE END OF THE LIST, not as far as the last section anything
    // scrolls to, which is what it used to do. Stopping early is safe only
    // while nobody adds a scroll target, and it leaves the list looking
    // complete when it is not -- which is how the overrun card came to be
    // missing from the middle of it. SectionOrderMatchesEmissionTest holds
    // this list and the screen's own items to one table.
    //
    // IT HAS TO LIST EVERY EMITTED ITEM, not just the ones anything scrolls
    // to, because what scrollTo does with it is index into the LazyColumn by
    // POSITION. It had drifted: four items that are always emitted were
    // missing (the mail row, the saves-as-you-type notice, and the two quote
    // rows), and "crew-view" and "inventory" were two entries for what is now
    // a single item holding both buttons in one Row. Net three too few, so
    // every one of the three "next thing to do" taps on the progress card
    // landed three cards early -- Payment reached Locate, HOA reached
    // Schedule, Schedule reached Pricing. The tap worked, the screen moved,
    // and it moved to the wrong card, which is the shape of bug that survives
    // because it looks like a scroll that did not go far enough.
    //
    // The two banners are above all of this and are both conditional, so they
    // are the first thing the list has to agree with.
    val sectionOrder = remember(
        session.canSeeMoney, session.isGuestDemo, session.canDelete,
        currentJob.cancelledAt, currentJob.reapprovalRequiredAt,
    ) {
        buildList {
            if (currentJob.cancelledAt != null) add("cancelled-banner")
            if (com.fenceestimator.app.reapproval.needsReapproval(currentJob.reapprovalRequiredAt)) {
                add("reapproval-banner")
            }
            add(SECTION_PROGRESS); add("customer"); add("mail"); add("saved-notice"); add("actions")
            if (session.canSeeMoney) { add(SECTION_SEND_QUOTE); add("email-quote") }
            add("crew-and-inventory"); add("runs")
            if (session.canSeeMoney) { add("pricing"); add("tier"); add("teardown") }
            add(SECTION_SCHEDULE)
            if (session.canSeeMoney) add("order")
            add(SECTION_LOCATE)
            add(SECTION_HOA)
            if (session.canSeeMoney) {
                add("change-orders")
                // THE BUG THIS LINE FIXES. The overrun card is emitted here and
                // was not listed, so every later index was one too small and
                // scrollTo(SECTION_PAYMENT) stopped on the overrun card. It is
                // gated !isGuestDemo at its emitter, which is why the guest demo
                // -- the configuration anybody looking at this screen is most
                // likely to be in -- was the one that scrolled correctly.
                if (!session.isGuestDemo) add("overrun")
                add(SECTION_PAYMENT)
                add("expenses")
            }
            add("job-changes"); add("held-up"); add("punch-list"); add("photos")
            add("review"); add("status")
            if (session.canSeeMoney && currentJob.cancelledAt == null && !session.isGuestDemo) {
                add("cancel-job")
            }
            if (session.canDelete) add("delete") else add("only-owner-deletes")
        }
    }
    // WHICH TAB IS SHOWING. Keyed on the job, like the rest of this screen's
    // per-job state, so opening another job starts on Quote rather than
    // wherever the last one was left.
    var selectedTab by remember(currentJob.syncId) { mutableStateOf(JobTab.QUOTE) }
    val tabs = remember(sectionOrder) { tabsWorthShowing(sectionOrder) }
    // A tab this account has nothing on is absent, so the remembered choice can
    // name a tab that is not there -- a crew account on a job whose Money tab
    // has gone. Fall back rather than show an empty list.
    val activeTab = if (selectedTab in tabs) selectedTab else tabs.firstOrNull() ?: JobTab.QUOTE
    val shownKeys = remember(sectionOrder, activeTab) { sectionsOnTab(sectionOrder, activeTab) }

    // The one question each emitter below asks. It reads the same sectionOrder
    // that scrollTo indexes into, so the list the screen draws and the list it
    // counts positions in cannot be two different lists.
    fun shows(key: String): Boolean = key in shownKeys

    fun scrollTo(key: String) {
        // The section may be on a tab that is not showing, which is the whole
        // reason this cannot stay a plain indexOf: the index has to be taken
        // within the tab the section actually lives on, and that tab has to be
        // brought to the front first.
        val tab = SECTION_TABS[key]
        val target = tab ?: activeTab
        val index = sectionsOnTab(sectionOrder, target).indexOf(key)
        if (index < 0) return
        if (tab != null && tab != activeTab) selectedTab = tab
        scope.launch {
            // Wait a frame before scrolling. When the line above has just
            // changed tabs, the LazyColumn has not been rebuilt yet and still
            // holds the old tab's items, so an immediate scroll is measured
            // against the wrong list and clamps to its end.
            withFrameNanos { }
            listState.animateScrollToItem(index)
        }
    }

    // The withdrawal history behind the drawing-change half of the merged
    // changes section further down (JobChangesSection). Hoisted here, above
    // the LazyColumn, because a LaunchedEffect inside an `item {}` block only
    // runs while that item is actually composed -- a LazyColumn does not
    // compose items scrolled out of view -- and this fetch has to happen
    // regardless of scroll position, once per job, not be at the mercy of it.
    // Before the merge this was also how the card avoided reserving empty
    // LazyColumn spacing on the (most common) job with no withdrawal history
    // at all; that no longer applies now that the merged section is always
    // present for the field-changes half anyway, but the fetch still has to
    // be hoisted for the reason above.
    // Cancellation, keyed on the job so opening another one starts clean
    // rather than showing the previous job's figures.
    var cancelTerms by remember(currentJob.syncId) {
        mutableStateOf<com.fenceestimator.app.cloud.CancellationApi.TermsResult?>(null)
    }
    var cancelBusy by remember(currentJob.syncId) { mutableStateOf(false) }
    var cancelReason by remember(currentJob.syncId) { mutableStateOf("") }
    var cancelAsk by remember(currentJob.syncId) { mutableStateOf(false) }

    var drawingHistory by remember(currentJob.syncId) {
        mutableStateOf<DrawingHistory>(DrawingHistory.Loading)
    }
    // Read again when the job's own approval state moves. A withdrawal landing,
    // or one the customer has since settled, moves exactly these two columns on
    // the job row, and they arrive by ordinary sync -- so this is how the list
    // catches up after a restore has reached the server, with nothing polling
    // for it.
    LaunchedEffect(
        currentJob.syncId, session.signedIn,
        currentJob.reapprovalRequiredAt, currentJob.reapprovalCount
    ) {
        drawingHistory = fetchDrawingHistory(context, session.signedIn, currentJob.syncId)
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(currentJob.customerName.ifBlank { stringResource(R.string.jd_new_job) }) },
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, contentDescription = stringResource(R.string.action_back)) }
                }
            )
        }
    ) { padding ->
      // A Column so the strip can sit OUTSIDE the LazyColumn. Inside it, it
      // would be item zero and would scroll away, which is the one thing it
      // must not do: its whole value is being under the thumb at the punch
      // list as much as at the top.
      Column(modifier = Modifier.fillMaxWidth().padding(padding)) {
        JobQuickActions(
            canSeeMoney = session.canSeeMoney,
            onDraw = { onOpenSurvey(jobId) },
            onEstimate = { onOpenEstimate(jobId) },
            onSendQuote = { scrollTo(SECTION_SEND_QUOTE) },
            onPullSheet = { onOpenPullSheet(jobId) },
        )
        // Under the strip and outside the list, for the same reason the strip
        // is: a tab row that scrolls away is a tab row you cannot get back to
        // without scrolling up through the cards you were trying to skip.
        JobDetailTabRow(
            tabs = tabs,
            selected = activeTab,
            onSelect = { tab ->
                selectedTab = tab
                // Back to the top of the new tab. Carrying the old tab's scroll
                // offset over lands you halfway down a list you have not seen.
                scope.launch {
                    withFrameNanos { }
                    listState.scrollToItem(0)
                }
            },
        )
        LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxWidth(),
            contentPadding = PaddingValues(Space.screen),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            // CANCELLED COMES FIRST, above the reapproval banner: a job nobody
            // is paying for is the fact that decides what you do next, and it
            // used to be invisible on the handset entirely.
            currentJob.cancelledAt?.let { cancelledAt ->
                item(key = "cancelled-banner") {
                    val dateFmt = androidx.compose.runtime.remember {
                        java.text.SimpleDateFormat("MMM d, yyyy", java.util.Locale.US)
                    }
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(
                            containerColor = MaterialTheme.colorScheme.errorContainer
                        )
                    ) {
                        Column(modifier = Modifier.padding(Space.md)) {
                            Text(
                                stringResource(R.string.jd_cancel_banner_title),
                                style = MaterialTheme.typography.titleMedium,
                                color = MaterialTheme.colorScheme.onErrorContainer
                            )
                            Spacer(Modifier.height(Space.sm))
                            Text(
                                stringResource(
                                    R.string.jd_cancel_banner_body,
                                    dateFmt.format(java.util.Date(cancelledAt))
                                ),
                                color = MaterialTheme.colorScheme.onErrorContainer
                            )
                            // The reason, when somebody gave one. Shown to
                            // everyone who can see the job: a crew member
                            // arriving needs to know why as much as the owner.
                            if (currentJob.cancellationReason.isNotBlank()) {
                                Spacer(Modifier.height(Space.sm))
                                Text(
                                    currentJob.cancellationReason,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onErrorContainer
                                )
                            }
                        }
                    }
                }
            }

            if (com.fenceestimator.app.reapproval.needsReapproval(currentJob.reapprovalRequiredAt)) {
                item(key = "reapproval-banner") {
                    val dateFmt = androidx.compose.runtime.remember {
                        java.text.SimpleDateFormat("MMM d, yyyy", java.util.Locale.US)
                    }
                    val dateText = currentJob.reapprovalRequiredAt?.let { dateFmt.format(java.util.Date(it)) } ?: ""
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.tertiaryContainer)
                    ) {
                        Column(modifier = Modifier.padding(Space.md)) {
                            Text(
                                stringResource(R.string.reapproval_banner_title),
                                style = MaterialTheme.typography.titleMedium,
                                color = MaterialTheme.colorScheme.onTertiaryContainer
                            )
                            Spacer(Modifier.height(Space.sm))
                            Text(
                                stringResource(R.string.reapproval_banner_body, dateText),
                                color = MaterialTheme.colorScheme.onTertiaryContainer
                            )
                        }
                    }
                }
            }
            if (shows(SECTION_PROGRESS)) item(key = SECTION_PROGRESS) {
                SectionCard(
                    title = stringResource(R.string.section_progress),
                    icon = Icons.Filled.Timeline,
                    // One of the three the screen is opened FOR.
                    startExpanded = true
                ) {
                    ProjectProgressSection(
                        job = currentJob,
                        punchListClear = punchList.isEmpty(),
                        profile = profile,
                        // The price the job is billed against, so the deposit
                        // step caps the stored deposit the way every other
                        // surface caps it (JobMoney.depositAsked).
                        billableTotal = JobMoney.billableTotal(currentJob, jobTotals.grandTotal, changeOrders),
                        onGoToStage = { action ->
                            when (action) {
                                StageAction.DRAW -> onOpenSurvey(jobId)
                                StageAction.ESTIMATE -> onOpenEstimate(jobId)
                                StageAction.CREW_VIEW -> onOpenCrewView(jobId)
                                // These live further down this same screen, so
                                // take them there instead of naming a section
                                // and leaving them to hunt for it.
                                StageAction.PAYMENT -> scrollTo(SECTION_PAYMENT)
                                StageAction.HOA -> scrollTo(SECTION_HOA)
                                StageAction.SCHEDULE -> scrollTo(SECTION_SCHEDULE)
                                StageAction.NONE -> Unit
                            }
                        }
                    )
                }
            }
            if (shows("customer")) item(key = "customer") {
                SectionCard(
                    title = stringResource(R.string.section_customer),
                    icon = Icons.Filled.Person,
                    summary = listOf(currentJob.customerName, currentJob.phone)
                        .filter { it.isNotBlank() }.joinToString("  ·  "),
                    startExpanded = true
                ) {
                    CustomerFields(
                        job = currentJob,
                        editable = session.canEditJobs,
                        showContact = session.canSeeCustomerContact,
                        viewModel = viewModel
                    )
                    // Call, text, navigate -- the three things done with a job
                    // while standing outside it. Gated on the same
                    // canSeeCustomerContact as the fields above, because they
                    // use the same two values.
                    Spacer(Modifier.height(Space.sm))
                    CustomerActionRow(
                        job = currentJob,
                        showContact = session.canSeeCustomerContact,
                    )
                }
            }
            if (shows("mail")) item(key = "mail") { JobMailSection(currentJob.syncId) }
            if (shows("saved-notice")) item(key = "saved-notice") {
                // Everything already saves as you type -- this is here because
                // an app with no Save button leaves people unsure whether their
                // work is safe, and they leave the screen expecting to lose it.
                // On a read-only card it promised a save the server would then
                // refuse, so that phone is told who can change them instead.
                // Always one item either way: sectionOrder counts it.
                Text(
                    stringResource(
                        if (session.canEditJobs) R.string.jd_saved_automatically
                        else R.string.jd_customer_read_only
                    ),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            if (shows("actions")) item(key = "actions") {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedButton(
                        onClick = { onOpenSurvey(jobId) },
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(Icons.Filled.Map, contentDescription = null)
                        Text("  " + stringResource(R.string.survey_title))
                    }
                    if (session.canSeeMoney) {
                        Button(
                            onClick = { onOpenEstimate(jobId) },
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(Icons.Filled.Receipt, contentDescription = null)
                            Text("  " + stringResource(R.string.estimate_title))
                        }
                    }
                }
            }
            // KEYED, because the quick-action strip scrolls here. Everything
            // else in this list is keyed or counted by sectionOrder above; this
            // one is named so the strip's Send quote cannot be moved off it by
            // a later edit without the name moving too.
            // The sales moment happens in the driveway, not at the office desk.
            // This hands the customer their quote page -- the itemised quote,
            // their fence in 3D, and the Approve button -- through whatever
            // app they actually answer. Money-gated like the estimate: the
            // link shows sell prices, so crew do not get to send it.
            if (session.canSeeMoney && shows(SECTION_SEND_QUOTE)) item(key = SECTION_SEND_QUOTE) {
                // Snapshot the delegated property once; the coroutine below
                // outlives this composition and must not race a null.
                val j = job ?: return@item
                val shareFailed = stringResource(R.string.jd_quote_link_failed)
                val notSyncedYet = stringResource(R.string.jd_quote_link_unsynced)
                val signedOutMsg = stringResource(R.string.jd_quote_link_signed_out)
                val chooser = stringResource(R.string.jd_send_quote_chooser)
                val bodyTemplate = stringResource(R.string.jd_quote_link_body)
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(
                    onClick = {
                        scope.launch {
                            if (!mayGoWithoutAPhone(j.phone)) return@launch
                            val link = quoteLinkFor(context, app, session.signedIn, j.syncId)
                            val url = (link as? QuoteLink.Ready)?.url
                            if (url == null) {
                                android.widget.Toast.makeText(
                                    context,
                                    when (link) {
                                        is QuoteLink.SignedOut -> signedOutMsg
                                        is QuoteLink.NotSyncedYet -> notSyncedYet
                                        is QuoteLink.Failed ->
                                            if (link.why.isBlank()) shareFailed
                                            else shareFailed + " (" + link.why.take(90) + ")"
                                        else -> shareFailed
                                    },
                                    android.widget.Toast.LENGTH_LONG
                                ).show()
                            } else if (j.phone.isNotBlank() &&
                                com.fenceestimator.app.ui.components.IntentHelpers.openSmsDraft(
                                    context,
                                    j.phone,
                                    bodyTemplate.format(j.customerName.ifBlank { "there" }, url),
                                )
                            ) {
                                // STRAIGHT TO A TEXT, addressed to this customer.
                                //
                                // Most of these go out as a text. The share sheet
                                // put a list of apps in the way and then, in the
                                // messaging app, an empty To field to type the
                                // number into again -- a number this job already
                                // has. smsto: fills it in.
                                //
                                // IT DOES NOT STAMP quote_sent_at, and that is the
                                // same rule the whole screen keeps: opening a
                                // messaging app is not a message sent, and the
                                // share sheet below waits for a chosen component
                                // precisely because it cannot know either. Only
                                // the email path stamps, because mail-send answers
                                // for the provider having taken it. A text that
                                // really went out leaves the quote looking unsent
                                // here -- the honest version of not knowing.
                                //
                                // Falls through to the share sheet when the job has
                                // no phone number, or when nothing on this device
                                // handles smsto: (a tablet with no SIM).
                            } else {
                                // Not "the sheet opened" -- "they picked
                                // somewhere to send it".
                                //
                                // Recording a send off startActivity alone
                                // records one for a sheet backed straight out
                                // of, and that is not a cosmetic wrong: once a
                                // job carries quote_sent_at, JobSync stops
                                // pushing a fresh contract_total for it, so one
                                // stray tap would quietly end this phone's
                                // ability to re-price that job. The three-argument
                                // createChooser reports the chosen component,
                                // once; see IntentHelpers.shareTextAwaitingChoice.
                                //
                                // It still cannot know they pressed send inside
                                // whatever they picked. Nothing here claims that.
                                val opened = IntentHelpers.shareTextAwaitingChoice(
                                    context = context,
                                    subject = chooser,
                                    body = bodyTemplate.format(
                                        j.customerName.ifBlank { "there" }, url),
                                    chooserTitle = chooser
                                ) {
                                    scope.launch {

                                        val sentAt = markQuoteSent(context, j.syncId, j.quoteSentAt)
                                        if (sentAt != null) {
                                            // Through the same update() the rest of
                                            // this screen already saves through, so
                                            // this stamp bumps the local edit clock
                                            // the way any other field here does --
                                            // a write that moved jobs.updated_at on
                                            // the server without also moving it here
                                            // would leave this phone's copy looking
                                            // older than the cloud's, and the next
                                            // pull free to overwrite an edit made in
                                            // between.
                                            viewModel.update { current ->
                                                current.copy(
                                                    quoteSentAt = current.quoteSentAt ?: sentAt,
                                                    status = JobStatus.SENT
                                                )
                                            }
                                        }
                                
                                    }
                                }
                                if (!opened) {
                                    android.widget.Toast.makeText(
                                        context, shareFailed, android.widget.Toast.LENGTH_LONG
                                    ).show()
                                }
                            }
                        }
                    },
                    modifier = Modifier.weight(1f)
                ) {
                    // A TEXT SYMBOL, because this button texts.
                    //
                    // It was a star, which said nothing about what pressing it
                    // does. The button has gone straight to a text message --
                    // addressed to this customer, with the link in it --
                    // whenever the job has a phone number, and only falls back
                    // to the share sheet when it has none or the device cannot
                    // text. The icon now says so, and it sits directly above
                    // the email button so the two ways of sending a quote read
                    // as the pair they are.
                    Icon(Icons.Filled.Sms, contentDescription = null)
                    Text("  " + stringResource(R.string.jd_send_quote_short))
                }
                OutlinedButton(
                    onClick = {
                        scope.launch {
                            val link = quoteLinkFor(context, app, session.signedIn, j.syncId)
                            val url = (link as? QuoteLink.Ready)?.url
                            if (url == null) {
                                android.widget.Toast.makeText(
                                    context,
                                    when (link) {
                                        is QuoteLink.SignedOut -> signedOutMsg
                                        is QuoteLink.NotSyncedYet -> notSyncedYet
                                        is QuoteLink.Failed ->
                                            if (link.why.isBlank()) shareFailed
                                            else shareFailed + " (" + link.why.take(90) + ")"
                                        else -> shareFailed
                                    },
                                    android.widget.Toast.LENGTH_LONG
                                ).show()
                            } else {
                                runCatching {
                                    context.startActivity(
                                        android.content.Intent(
                                            android.content.Intent.ACTION_VIEW,
                                            android.net.Uri.parse(url)
                                        )
                                    )
                                }
                            }
                        }
                    },
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Filled.Map, contentDescription = null)
                    Text("  " + stringResource(R.string.jd_show_3d_short))
                }
                }
            }
            // Email the quote, as a letter rather than the one line above.
            //
            // Separate from the share sheet on purpose. That one sends a single
            // sentence, because half of these go out as a text or on WhatsApp
            // and nobody wants eight paragraphs in a message bubble. This one
            // is for the customer who reads email, and it is the same letter
            // the office sends and the same letter the server would send: the
            // sentences come out of strings_email.xml, which is GENERATED from
            // supabase/functions/_shared/email-templates.ts by
            // tests/a72-quote-email-strings.mjs, so the phone cannot come to
            // say something the office does not.
            //
            // THERE IS NO PRICE IN IT. It goes out before she has accepted
            // anything, and this job's total is still moving -- JobSync's
            // `else ->` branch keeps pushing a fresh contract_total for a
            // phone-priced job after quote_sent_at is set. A figure typed in
            // here would be wrong in her inbox while the page beside it was
            // right. The page owns every figure; see the template's header.
            //
            // IT SENDS, rather than opening a mail app with a draft in it.
            // This goes through mail-send with from_account_id "fenceflow" --
            // the office's own path -- so the letter leaves under this
            // company's name with replies coming back to them, and the phone
            // is told whether the provider took it.
            //
            // THAT is what lets it stamp quote_sent_at, where the old intent
            // could not: the share button beside it still has to wait for a
            // chosen component and even then cannot know send was pressed, and
            // its comment records why stamping on a mere launch would be a
            // claim the screen could not support. Here the send is answered
            // for, so the stamp is a fact. On a failure nothing is stamped and
            // no mail app is quietly opened instead.
            if (session.canSeeMoney && shows("email-quote")) item(key = "email-quote") {
                val j = job ?: return@item
                if (j.email.isNotBlank()) {
                    val shareFailed = stringResource(R.string.jd_quote_link_failed)
                    val notSyncedYet = stringResource(R.string.jd_quote_link_unsynced)
                    val signedOutMsg = stringResource(R.string.jd_quote_link_signed_out)
                    // stringResource is composable, so the words are read here
                    // and formatted inside the coroutine -- the same split the
                    // share button's bodyTemplate already makes.
                    val quoteEmailSent = stringResource(R.string.jd_quote_email_sent)
                    val quoteEmailFailed = stringResource(R.string.jd_quote_email_failed)
                    val qeSubject = stringResource(R.string.quote_email_subject)
                    val qeHello = stringResource(R.string.quote_email_hello)
                    val qeHelloBlank = stringResource(R.string.quote_email_hello_blank)
                    val qeIntro = stringResource(R.string.quote_email_intro)
                    val qeIntroNoAddress = stringResource(R.string.quote_email_intro_no_address)
                    val qeOpen = stringResource(R.string.quote_email_open)
                    val qePayHere = stringResource(R.string.quote_email_pay_here)
                    val qeWhatsOnIt = stringResource(R.string.quote_email_whats_on_it)
                    val qeApproving = stringResource(R.string.quote_email_approving)
                    val qePageIsLive = stringResource(R.string.quote_email_page_is_live)
                    val qeQuestions = stringResource(R.string.quote_email_questions)
                    val qeQuestionsNoPhone = stringResource(R.string.quote_email_questions_no_phone)
                    val company = profile.businessName
                    val companyPhone = profile.phone
                    // buildQuoteSendEmail(), sentence for sentence. A blank
                    // name, a blank address and a blank phone each drop their
                    // own clause rather than printing a gap or a placeholder.
                    // THE PAY LINE IS OPTIONAL, AND A STALE LINK MUST NEVER
                    // REACH IT. A Stripe link is locked to the amount it was
                    // made for, so sending an old one charges the customer the
                    // wrong total -- the rule the payment card below states in
                    // those words, and the reason several of his open links
                    // already disagree with their own deposit. So the link is
                    // minted AT SEND TIME, below, for the amount owed at that
                    // moment, and an empty url drops the line exactly as a
                    // missing quote link drops its own.
                    //
                    // Whether this phone may mint one at all is the payment
                    // card's question, asked of the same predicate so the two
                    // cannot drift apart: billing a customer is not something
                    // a second code path gets to decide for itself.
                    val mayMintPayLink = PaymentLinkGate.mayMint(
                        cardPaymentsAllowed = com.fenceestimator.app.ui.components.LocalEntitlements.current.cardPayments,
                        canRequestPayment = session.canRequestPayment,
                        role = session.role,
                    )
                    // Read here, not in the coroutine below: a string resource
                    // needs a composable to read it from.
                    val payLinkDescription = stringResource(
                        R.string.jd_payment_description,
                        j.address.ifBlank { j.customerName }
                    )
                    val quoteEmailBody: (String, String) -> String = { url, payUrl ->
                        // PARENTHESISED AS A WHOLE on purpose: joinToString has
                        // to apply to the entire letter. Bound to the last
                        // listOf alone it returns a String, and `List + String`
                        // appends an element rather than joining -- which hands
                        // back a List where this lambda promises a String, and
                        // does not compile.
                        (
                            listOf(
                                if (j.customerName.isBlank()) qeHelloBlank
                                else qeHello.format(j.customerName),
                                "",
                                if (j.address.isBlank()) qeIntroNoAddress.format(company)
                                else qeIntro.format(company, j.address),
                                "",
                                qeOpen.format(url),
                                "",
                            ) + (
                                if (payUrl.isBlank()) emptyList<String>()
                                else listOf(qePayHere.format(payUrl), "")
                            ) + listOf(
                                qeWhatsOnIt,
                                "",
                                qeApproving.format(company),
                                "",
                                qePageIsLive,
                                "",
                                if (companyPhone.isBlank()) qeQuestionsNoPhone
                                else qeQuestions.format(company, companyPhone)
                            )
                        ).joinToString("\n")
                    }
                    // WHEN IT WENT. quote_sent_at was being written and never
                    // shown, so the one thing the stamp exists to tell somebody --
                    // "this customer has had it, since Tuesday" -- was only
                    // visible by opening the office. Shown as a date and a time,
                    // because "did I send it this morning or last week" is the
                    // actual question.
                    //
                    // Absence says so out loud rather than leaving a blank, which
                    // on this screen would read as "sent, and nobody wrote it
                    // down". Note the asymmetry it is honest about: a quote sent
                    // by TEXT never sets this, because nothing can tell this phone
                    // the message left.
                    val sentAtMillis = j.quoteSentAt
                    Text(
                        text = if (sentAtMillis != null) {
                            stringResource(
                                R.string.jd_quote_emailed_at,
                                remember(sentAtMillis) {
                                    java.text.SimpleDateFormat("MMM d, yyyy 'at' h:mm a", java.util.Locale.US)
                                        .format(java.util.Date(sentAtMillis))
                                }
                            )
                        } else {
                            stringResource(R.string.jd_quote_not_emailed)
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(top = 6.dp, bottom = 2.dp)
                    )
                    OutlinedButton(
                        onClick = {
                            scope.launch {
                                if (!mayGoWithoutAPhone(j.phone)) return@launch
                                // The same three-way answer the share button
                                // gets, so "no signal" is never blamed for a
                                // job that simply has not reached the cloud.
                                val link = quoteLinkFor(context, app, session.signedIn, j.syncId)
                                val url = (link as? QuoteLink.Ready)?.url
                                if (url == null) {
                                    android.widget.Toast.makeText(
                                        context,
                                        when (link) {
                                            is QuoteLink.SignedOut -> signedOutMsg
                                            is QuoteLink.NotSyncedYet -> notSyncedYet
                                            is QuoteLink.Failed ->
                                                if (link.why.isBlank()) shareFailed
                                                else shareFailed + " (" + link.why.take(90) + ")"
                                            else -> shareFailed
                                        },
                                        android.widget.Toast.LENGTH_LONG
                                    ).show()
                                } else {
                                    // SENT BY FENCEFLOW, NOT HANDED TO A MAIL
                                    // APP. mail-send with from_account_id
                                    // "fenceflow" is the office's own path:
                                    // Resend, under this company's name, with
                                    // replies coming back to them. It answers
                                    // only once the provider has taken the
                                    // message, which is what makes the stamp
                                    // below honest -- the old intent could
                                    // only ever know that a mail app opened.
                                    // THE PAY LINK, MADE NOW rather than
                                    // reused. billableTotal is the one figure
                                    // every payment request on this screen
                                    // goes through, so the amount asked for
                                    // here cannot disagree with the payment
                                    // card's. Under the processor's 50-cent
                                    // floor, or on a job with nothing left to
                                    // collect, there is nothing to ask for.
                                    //
                                    // A REFUSAL IS NOT A FAILED SEND. If the
                                    // company has no payment connection, or
                                    // the link cannot be made, the quote still
                                    // goes out -- just without the button.
                                    // Refusing to send a quote because a
                                    // deposit link could not be minted would
                                    // trade the thing he asked for against the
                                    // thing the email is for.
                                    val payContractTotal = viewModel.billableTotal(j)
                                    val payAmount = JobMoney.nextRequestAmount(j, payContractTotal)
                                    val payUrl = if (mayMintPayLink && payAmount >= 0.50) {
                                        val minted = PaymentsApi.createPaymentLink(
                                            jobSyncId = j.syncId,
                                            amountDollars = payAmount,
                                            kind = if (JobMoney.nextRequestLabel(j, payContractTotal) == "balance")
                                                PaymentsApi.Kind.FINAL
                                            else PaymentsApi.Kind.DEPOSIT,
                                            description = payLinkDescription,
                                        )
                                        (minted as? PaymentsApi.Result.Ok)?.url.orEmpty()
                                    } else ""
                                    val result = com.fenceestimator.app.cloud.QuoteEmailApi.send(
                                        jobSyncId = j.syncId,
                                        to = j.email,
                                        subject = qeSubject.format(company),
                                        body = quoteEmailBody(url, payUrl),
                                    )
                                    when (result) {
                                        is com.fenceestimator.app.cloud.QuoteEmailApi.Result.Sent -> {
                                            // Only now, and only once: an
                                            // existing stamp is left alone so
                                            // re-sending does not rewrite when
                                            // the customer first got it, which
                                            // is what the follow-up and stale
                                            // quote rules count from.
                                            val sentAt = markQuoteSent(
                                                context, j.syncId, j.quoteSentAt
                                            )
                                            if (sentAt != null) {
                                                // Same reason as the share
                                                // button: the local row takes
                                                // the millis the cloud write
                                                // recorded, through the update
                                                // this screen saves everything
                                                // else through, so this phone's
                                                // edit clock moves with the
                                                // server's instead of lagging
                                                // it by a second.
                                                viewModel.update { current ->
                                                    current.copy(
                                                        quoteSentAt = current.quoteSentAt ?: sentAt,
                                                        status = JobStatus.SENT
                                                    )
                                                }
                                            }
                                            android.widget.Toast.makeText(
                                                context, quoteEmailSent, android.widget.Toast.LENGTH_LONG
                                            ).show()
                                        }
                                        is com.fenceestimator.app.cloud.QuoteEmailApi.Result.Failed -> {
                                            // Say why, and do NOT quietly open
                                            // a mail app instead: he has just
                                            // been told it did not send, and a
                                            // draft appearing would read as it
                                            // having gone after all.
                                            android.widget.Toast.makeText(
                                                context,
                                                quoteEmailFailed + " " + result.why.take(140),
                                                android.widget.Toast.LENGTH_LONG
                                            ).show()
                                        }
                                    }
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Filled.Email, contentDescription = null)
                        Text("  " + stringResource(R.string.jd_send_quote_short) + " · " + stringResource(R.string.field_email))
                    }

                    // SEND IT LATER. Three choices rather than a picker: see
                    // the note in ScheduledMailApi for why one tap beats six
                    // when the answer is almost always "not at this hour".
                    var scheduleOpen by remember(j.id) { mutableStateOf(false) }
                    val scheduledOkMsg = stringResource(R.string.jd_quote_scheduled_ok)
                    val scheduleFailedMsg = stringResource(R.string.jd_quote_schedule_failed)
                    val whenFmt = remember {
                        java.text.SimpleDateFormat("EEE, MMM d 'at' h:mm a", java.util.Locale.getDefault())
                    }

                    /* One body for the quick choices and the picker alike.
                       It resolves the quote link the same three ways the Send
                       button does -- so a job that has not reached the cloud
                       says so rather than queueing a letter with no quote in
                       it -- then queues and reports whatever came back.

                       Hoisted rather than copied: a second copy is a second
                       place for that link check to rot. */
                    val scheduleAt: (Long) -> Unit = { millis ->
                        scope.launch {
                            if (!mayGoWithoutAPhone(j.phone)) return@launch
                            val link = quoteLinkFor(context, app, session.signedIn, j.syncId)
                            val url = (link as? QuoteLink.Ready)?.url
                            if (url == null) {
                                android.widget.Toast.makeText(
                                    context,
                                    when (link) {
                                        is QuoteLink.SignedOut -> signedOutMsg
                                        is QuoteLink.NotSyncedYet -> notSyncedYet
                                        else -> shareFailed
                                    },
                                    android.widget.Toast.LENGTH_LONG
                                ).show()
                            } else {
                                val queued = com.fenceestimator.app.cloud.ScheduledMailApi.scheduleQuote(
                                    companyId = session.companyId,
                                    toAddress = j.email,
                                    subject = qeSubject.format(company),
                                    // EMPTY ON PURPOSE -- no payment link is queued.
                                    body = quoteEmailBody(url, ""),
                                    jobSyncId = j.syncId,
                                    sendAtMillis = millis,
                                    nowMillis = System.currentTimeMillis(),
                                )
                                android.widget.Toast.makeText(
                                    context,
                                    when (queued) {
                                        is com.fenceestimator.app.cloud.ScheduledMailApi.Result.Ok ->
                                            scheduledOkMsg.format(
                                                whenFmt.format(java.util.Date(queued.sendAtMillis))
                                            )
                                        is com.fenceestimator.app.cloud.ScheduledMailApi.Result.Failed ->
                                            scheduleFailedMsg + " " + queued.reason.take(140)
                                    },
                                    android.widget.Toast.LENGTH_LONG
                                ).show()
                            }
                        }
                    }

                    /* The picker, for the times the three choices do not
                       cover. Date first, then time, which is the order both
                       platform dialogs are built for.

                       minDate is today, so a day already gone cannot be
                       chosen at all -- but the API is still the thing that
                       decides: a time earlier TODAY passes the date picker
                       and is refused by scheduleQuote in its own words. One
                       set of rules, named once. */
                    val openWhenPicker: () -> Unit = {
                        val cal = java.util.Calendar.getInstance()
                        android.app.DatePickerDialog(
                            context,
                            { _, year, month, day ->
                                val chosen = java.util.Calendar.getInstance().apply {
                                    set(java.util.Calendar.YEAR, year)
                                    set(java.util.Calendar.MONTH, month)
                                    set(java.util.Calendar.DAY_OF_MONTH, day)
                                    set(java.util.Calendar.SECOND, 0)
                                    set(java.util.Calendar.MILLISECOND, 0)
                                }
                                android.app.TimePickerDialog(
                                    context,
                                    { _, hour, minute ->
                                        chosen.set(java.util.Calendar.HOUR_OF_DAY, hour)
                                        chosen.set(java.util.Calendar.MINUTE, minute)
                                        scheduleAt(chosen.timeInMillis)
                                    },
                                    cal.get(java.util.Calendar.HOUR_OF_DAY),
                                    cal.get(java.util.Calendar.MINUTE),
                                    android.text.format.DateFormat.is24HourFormat(context),
                                ).show()
                            },
                            cal.get(java.util.Calendar.YEAR),
                            cal.get(java.util.Calendar.MONTH),
                            cal.get(java.util.Calendar.DAY_OF_MONTH),
                        ).apply {
                            // Yesterday is never an answer. Today is, because
                            // a later hour today is a perfectly ordinary thing
                            // to want.
                            datePicker.minDate = System.currentTimeMillis() - 1000L
                        }.show()
                    }
                    OutlinedButton(
                        onClick = { scheduleOpen = true },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Filled.Event, contentDescription = null)
                        Text("  " + stringResource(R.string.jd_quote_send_later))
                    }
                    if (scheduleOpen) {
                        val zone = java.time.ZoneId.systemDefault()
                        val nowZ = java.time.ZonedDateTime.now(zone)
                        // Always strictly in the future: withHour on a day
                        // already past that hour would land behind us, so the
                        // day is advanced first and Monday is 1..7 days out,
                        // never 0.
                        val atHour = { daysAhead: Long, hour: Int ->
                            nowZ.plusDays(daysAhead).withHour(hour)
                                .withMinute(0).withSecond(0).withNano(0)
                                .toInstant().toEpochMilli()
                        }
                        val daysToMonday =
                            ((java.time.DayOfWeek.MONDAY.value - nowZ.dayOfWeek.value + 6) % 7) + 1L
                        // distinct(), because on a SUNDAY "tomorrow at 8" and
                        // "Monday at 8" are the same instant and the menu
                        // listed it twice -- two rows that did the same thing,
                        // which reads as a bug and leaves him guessing which
                        // one he tapped. distinct() keeps the first, so
                        // tomorrow stays ahead of Monday rather than the pair
                        // swapping places once a week.
                        val choices = listOf(
                            atHour(1L, 8),
                            atHour(1L, 13),
                            atHour(daysToMonday, 8),
                        ).distinct()
                        AlertDialog(
                            onDismissRequest = { scheduleOpen = false },
                            title = { Text(stringResource(R.string.jd_quote_schedule_title)) },
                            text = {
                                Column {
                                    choices.forEach { millis ->
                                        TextButton(onClick = {
                                            scheduleOpen = false
                                            scheduleAt(millis)
                                        }) {
                                            Text(whenFmt.format(java.util.Date(millis)))
                                        }
                                    }
                                    // Anything the three above do not cover.
                                    TextButton(onClick = {
                                        scheduleOpen = false
                                        openWhenPicker()
                                    }) {
                                        Text(stringResource(R.string.jd_quote_schedule_pick))
                                    }
                                }
                            },
                            confirmButton = {
                                TextButton(onClick = { scheduleOpen = false }) {
                                    Text(stringResource(R.string.action_cancel))
                                }
                            }
                        )
                    }
                }
            }
            if (shows("crew-and-inventory")) item(key = "crew-and-inventory") {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Button(onClick = { onOpenCrewView(jobId) }, modifier = Modifier.weight(1f)) {
                        Icon(Icons.Filled.Construction, contentDescription = null)
                        Text("  " + stringResource(R.string.jd_crew_view_short))
                    }
                    OutlinedButton(onClick = { onOpenInventory(jobId) }, modifier = Modifier.weight(1f)) {
                        Icon(Icons.Filled.Inventory, contentDescription = null)
                        Text("  " + stringResource(R.string.jd_inventory_short))
                    }
                }
            }
            if (shows("runs")) item(key = "runs") {
                SectionCard(
                    title = stringResource(R.string.section_fence_runs),
                    icon = Icons.Filled.Straighten,
                    // How many sides, without opening it. Not the footage:
                    // a run has no stored length -- it is measured from its
                    // points by the same analyze() the takeoff prices from --
                    // and a second way of working it out here is a second
                    // chance to disagree with the estimate.
                    summary = if (runs.isEmpty()) "" else runs.size.toString()
                ) {
                    if (runs.isEmpty()) {
                        Text(
                            stringResource(R.string.jd_no_runs),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    runs.forEach { run ->
                        FenceRunRow(
                            run = run,
                            onClick = { onOpenRun(run.id) },
                            // An action, not a value: duplicating writes a whole
                            // new run with nothing behind it today. Hidden for
                            // the guest demo specifically, not for canEditJobs --
                            // a real crew phone reaches this row too, and adding
                            // and duplicating runs is deliberately open to them
                            // the same way drawing one is.
                            showDuplicate = !session.isGuestDemo,
                            onDuplicate = { runsViewModel.duplicateRun(run) { id -> onOpenRun(id) } }
                        )
                    }
                    if (!session.isGuestDemo) {
                        OutlinedButton(onClick = { showAddRunDialog = true }, modifier = Modifier.fillMaxWidth()) {
                            Icon(Icons.Filled.Add, contentDescription = null)
                            Text("  " + stringResource(R.string.jd_add_fence_run))
                        }
                    }
                }
            }
            if (session.canSeeMoney) {
                // canSeeMoney alone used to be the whole gate here, so the guest
                // demo -- which deliberately gets SEE_MONEY -- could rewrite
                // every one of these figures. EDIT_JOBS is the same line
                // CustomerFields and HoaFields already draw, and it costs crew
                // nothing: crew lacks SEE_MONEY too, so they never reached this
                // section before and still don't.
                if (shows("pricing")) item(key = "pricing") { SectionCard(title = stringResource(R.string.section_pricing), icon = Icons.Filled.AttachMoney) { PricingFields(currentJob, session.canEditJobs, viewModel) } }
                if (shows("tier")) item(key = "tier") { SectionCard(title = stringResource(R.string.jd_section_tier), icon = Icons.Filled.Sell) { TierFields(currentJob, pricingTiers, session.canEditJobs, viewModel) } }
                if (shows("teardown")) item(key = "teardown") { SectionCard(title = stringResource(R.string.jd_section_teardown), icon = Icons.Filled.Construction) { TeardownFields(currentJob, runs, session.canEditJobs, viewModel) } }
            }
            if (shows(SECTION_SCHEDULE)) item(key = SECTION_SCHEDULE) {
                SectionCard(title = stringResource(R.string.section_schedule_crew), icon = Icons.Filled.Event) {
                    ScheduleFields(
                        job = currentJob,
                        runs = runs,
                        timeEntries = timeEntries,
                        profile = profile,
                        // The date is who-and-when: SCHEDULE_AND_ASSIGN only.
                        // EDIT_JOBS alone never moved it -- the jobs table's
                        // guard (guard_job_assignment) refuses the whole save,
                        // and crew_save_job strips it (crew_strip_assignment)
                        // -- so offering it there changed one phone.
                        canMoveDate = session.canScheduleAndAssign,
                        canSetDuration = session.canEditJobs || session.canScheduleAndAssign,
                        // WHY the date will not move, when it will not. A
                        // signed-in phone whose profile has not been read is
                        // given no permissions at all (SessionManager), so an
                        // OWNER sees this greyed out until it arrives -- and
                        // for as long as it cannot be fetched. Three very
                        // different situations that used to look identical.
                        scheduleLock = scheduleLockReason(
                            canSchedule = session.canScheduleAndAssign,
                            signedIn = session.signedIn,
                            accessKnown = session.accessKnown,
                            accessUnavailable = session.accessUnavailable,
                        ),
                        viewModel = viewModel
                    )
                    // Who leads it: SCHEDULE_AND_ASSIGN, the foreman's and the
                    // office's permission -- the same line crew_save_job draws
                    // (CREW_SCHEDULER_JOB_KEYS) and the jobs table's guard
                    // holds. Gating this on EDIT_JOBS alone took reassigning
                    // away from the one role that exists to do it; offering it
                    // on EDIT_JOBS without SCHEDULE_AND_ASSIGN offered a pick
                    // the server refuses.
                    CrewFields(
                        currentJob, employees,
                        editable = session.canScheduleAndAssign,
                        flagNoLogin = session.canSeePay &&
                            com.fenceestimator.app.cloud.JobAccess.scope.collectAsState().value.isDeployed,
                        viewModel = viewModel
                    )
                    // Everyone else on it: extra crew and people let in on a
                    // request. Absent until the server has the crew scope.
                    JobCrewSection(
                        job = currentJob,
                        employees = employees,
                        canAssign = session.canScheduleAndAssign,
                        canSeePay = session.canSeePay
                    )
                }
            }
            if (session.canSeeMoney) {
                if (shows("order")) item(key = "order") {
                    SectionCard(title = stringResource(R.string.section_order_materials), icon = Icons.Filled.LocalShipping) {
                        OrderFields(currentJob, manufacturers, profile, runs, session.canEditJobs, viewModel)
                    }
                }
            }
            // Directly above HOA and permits, because they are the same kind of
            // thing: the paperwork that has to be right before anyone starts.
            if (shows(SECTION_LOCATE)) item(key = SECTION_LOCATE) { LocateSection(currentJob, viewModel) }
            if (shows(SECTION_HOA)) item(key = SECTION_HOA) { SectionCard(title = stringResource(R.string.section_hoa_permits), icon = Icons.Filled.Gavel) { HoaFields(currentJob, runs, profile, editable = session.canEditJobs, viewModel = viewModel) } }
            if (session.canSeeMoney) {
                if (shows("change-orders")) item(key = "change-orders") { SectionCard(
                    title = stringResource(R.string.section_change_orders), icon = Icons.Filled.EditNote,
                    summary = if (changeOrders.isEmpty()) "" else changeOrders.size.toString()
                ) { ChangeOrdersSection(changeOrders, session.canDelete, !session.isGuestDemo, viewModel) } }
                // Above the money, because a job running over is the thing
                // that has to be dealt with today -- the invoice can wait.
                //
                // Hidden for the guest demo entirely, not just the reschedule
                // button inside it. This card's "push X days" control writes
                // ANOTHER job's scheduledDate through the same update() door as
                // every other write here, and canSeeMoney alone -- which the
                // guest deliberately holds -- used to be enough to reach it. It
                // was quiet only because none of the three seeded demo jobs has
                // actually run past its finish day; a job with a real overrun
                // would have handed a visitor a real customer's calendar to
                // move. OverrunSection.kt is a different file from this one and
                // is not owned by this change, so the button cannot be removed
                // at its source without touching a file outside this wave's
                // list -- gated here instead, at the one call site this file
                // does own. See [JobDetailViewModel.rescheduleOtherJob] for the
                // matching guard on the write itself.
                if (!session.isGuestDemo) {
                    if (shows("overrun")) item(key = "overrun") {
                        OverrunSection(
                            job = currentJob,
                            allJobs = allJobs,
                            workdayHours = (profile.workdayHours - profile.breakHoursPerDay)
                                .coerceAtLeast(1.0),
                            viewModel = viewModel
                        )
                    }
                }
                if (shows(SECTION_PAYMENT)) item(key = SECTION_PAYMENT) {
                    SectionCard(
                        title = stringResource(R.string.section_payment),
                        icon = Icons.Filled.Payments,
                        // The third of the three that open on arrival. No
                        // summary line: the balance is not in scope here and
                        // working it out a second way at the call site is how
                        // two figures for one job start disagreeing.
                        startExpanded = true
                    ) {
                        StaleSignatureBanner(
                            job = currentJob,
                            contractTotal = jobTotals.grandTotal,
                            linearFeet = jobTotals.billableLinearFeet,
                            // The reason a signature is stale is read-only
                            // information -- fine for the guest demo, which
                            // already sees every other figure on this card.
                            // Re-signing is not: it opens the pad and writes a
                            // new acceptedTotal onto the job, same as the
                            // original sign flow. Quiet today only because the
                            // sample data never sets a signature date at all
                            // (JobMoney.signatureIsStale needs one to fire), not
                            // because anything here refused it -- the seeder
                            // already writes a signed total and signed footage,
                            // so a later sample-data change that also stamps a
                            // signedAt would have opened this to guests
                            // instantly. There is no read-only version of
                            // "re-sign", so the button is absent rather than
                            // merely disabled.
                            canReSign = !session.isGuestDemo,
                            onGetNewSignature = { showSignatureConfirm = true }
                        )
                        PaymentFields(currentJob, profile, viewModel)
                    }
                }
                if (shows("expenses")) item(key = "expenses") { SectionCard(
                    title = stringResource(R.string.section_expenses), icon = Icons.Filled.ReceiptLong,
                    summary = if (expenses.isEmpty()) "" else expenses.size.toString()
                ) { ExpensesSection(expenses, session.canDelete, !session.isGuestDemo, viewModel) } }
            }
            // What an approved drawing cost this job, and what the crew
            // reported from the field, merged into one card -- see
            // [JobChangesSection] for why they are one section now and what
            // had to stay separate inside it (F2 on the owner's list). Past
            // the last section anything scrolls to, so it needs no entry in
            // sectionOrder above.
            val drawingRows = (drawingHistory as? DrawingHistory.Ready)?.rows.orEmpty()
            // Whether this job is actually waiting on a re-approval. Hoisted
            // because the card needs the same answer the banner above uses: a
            // restore is only offered while the approval is already withdrawn.
            // Written back onto a job whose approval is intact, an older
            // drawing WITHDRAWS that approval instead of reinstating anything.
            val jobNeedsReapproval =
                com.fenceestimator.app.reapproval.needsReapproval(currentJob.reapprovalRequiredAt)
            // Unconditional, same as the old field-changes item was: this
            // section now carries the field feed's "always present, empty
            // state if nothing" behaviour rather than the drawing feed's
            // "absent unless there's something to say" one, because the two
            // are now one item and cannot have two different presence rules.
            // The drawing half keeps ITS old silence rule internally -- see
            // [JobChangesSection]'s drawingNotice/hasDrawingRows -- so a job
            // with nothing to say about its drawing still says nothing about
            // it, just inside a card that is there anyway for field changes.
            if (shows("job-changes")) item(key = "job-changes") {
                val fieldChanges by viewModel.fieldChanges.collectAsState()
                JobChangesSection(
                    history = drawingHistory,
                    drawingRows = drawingRows,
                    runs = runs,
                    canEditDrawing = session.canEditJobs,
                    jobNeedsReapproval = jobNeedsReapproval,
                    fieldChanges = fieldChanges,
                    canApprovePlanChanges = session.canApprovePlanChanges,
                    viewModel = viewModel
                )
            }
            if (shows("held-up")) item(key = "held-up") {
                SectionCard(title = stringResource(R.string.jd_section_held_up), icon = Icons.Filled.Block) {
                    if (session.isGuestDemo) {
                        // JobBlockedSection's two free-text boxes look fully
                        // editable, but both write through update(), which the
                        // guest funnel already refuses -- so a visitor could
                        // type out why the job is blocked, tap away, and watch
                        // it vanish. Silently discarding what somebody typed
                        // is worse than never having offered the box, so this
                        // shows the same two values read-only instead, the
                        // way PaymentFields shows the deposit and tip: the
                        // text is visible, the editor is not offered.
                        //
                        // Kept out of JobBlockedSection.kt itself -- this
                        // wave's file list does not include it, so the
                        // notify-customer card and its Text/Email buttons
                        // (which stamp customerNotifiedAt through the same
                        // guarded update()) are left exactly as they are
                        // rather than partially rebuilt here.
                        ReadOnlyField(
                            stringResource(R.string.jsec_blocked_reason_label),
                            currentJob.blockedReason
                        )
                        ReadOnlyField(
                            stringResource(R.string.jsec_blocked_must_clear_label),
                            currentJob.customerMustClear
                        )
                    } else {
                        JobBlockedSection(currentJob, profile, viewModel)
                    }
                }
            }
            if (shows("punch-list")) item(key = "punch-list") { SectionCard(
                title = stringResource(R.string.section_punch_list), icon = Icons.Filled.Checklist,
                summary = if (punchList.isEmpty()) "" else punchList.size.toString()
            ) { PunchListSection(punchList, session.canDelete, !session.isGuestDemo, viewModel) } }
            if (shows("photos")) item(key = "photos") {
                SectionCard(title = stringResource(R.string.section_photos), icon = Icons.Filled.PhotoCamera) {
                    PhotosSection(photos, session.canDelete, !session.isGuestDemo, viewModel)
                }
            }
            if (shows("review")) item(key = "review") { SectionCard(title = stringResource(R.string.section_review), icon = Icons.Filled.StarRate) { ReviewRequestFields(currentJob, profile, viewModel) } }
            if (shows("status")) item(key = "status") { StatusSelector(currentJob, fullControl = session.canEditJobs, editable = !session.isGuestDemo, viewModel = viewModel) }

            /* CANCELLING, with the arithmetic read first. Behind canSeeMoney
               because the figures ARE money -- and the database says the same
               thing independently, since job_cancellation_terms is scoped by
               money_scope_company_id() and hands a crew account no row at
               all. Stated twice, neither relying on the other.

               Hidden once the job is cancelled: the banner at the top is then
               the whole story, and a second Cancel button under it would
               invite a second cancellation that keeps a second fee. */
            if (session.canSeeMoney && currentJob.cancelledAt == null && !session.isGuestDemo) {
                if (shows("cancel-job")) item(key = "cancel-job") {
                    SectionCard(
                        title = stringResource(R.string.jd_cancel_title),
                        icon = Icons.Filled.Delete,
                    ) {
                        when (val answer = cancelTerms) {
                            null -> OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        cancelBusy = true
                                        cancelTerms = com.fenceestimator.app.cloud.CancellationApi
                                            .terms(currentJob.syncId)
                                        cancelBusy = false
                                    }
                                },
                                enabled = !cancelBusy,
                                modifier = Modifier.fillMaxWidth(),
                            ) { Text(stringResource(R.string.jd_cancel_work_out)) }

                            is com.fenceestimator.app.cloud.CancellationApi.TermsResult.Ok -> {
                                val t = answer.terms
                                val fmt = androidx.compose.runtime.remember {
                                    java.text.NumberFormat.getCurrencyInstance(java.util.Locale.US)
                                }
                                CancelRow(
                                    stringResource(
                                        if (t.materialsOrdered) R.string.jd_cancel_mat_ordered
                                        else R.string.jd_cancel_mat_not_ordered
                                    ),
                                    fmt.format(if (t.materialsOrdered) t.materialQuoted else 0.0),
                                )
                                CancelRow(
                                    stringResource(R.string.jd_cancel_fee, Math.round(t.feet).toString()),
                                    fmt.format(t.inconvenience),
                                )
                                CancelRow(stringResource(R.string.jd_cancel_kept), fmt.format(t.retained), strong = true)
                                CancelRow(stringResource(R.string.jd_cancel_paid), fmt.format(t.paid))
                                CancelRow(stringResource(R.string.jd_cancel_refund), fmt.format(t.refundDue), strong = true)
                                // WHY IT IS ZERO. Inside the three business days
                                // the signed contract gives the customer, nothing
                                // is kept -- r61 does that server-side. Three rows
                                // of $0.00 with no reason beside them reads as a
                                // broken screen, and an owner who thinks the
                                // figure is broken charges the fee anyway.
                                if (t.withinCoolingOff) {
                                    Spacer(Modifier.height(Space.xs))
                                    Text(
                                        stringResource(R.string.jd_cancel_cooling_off),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                Spacer(Modifier.height(Space.sm))
                                OutlinedTextField(
                                    value = cancelReason,
                                    onValueChange = { cancelReason = it.take(300) },
                                    label = { Text(stringResource(R.string.jd_cancel_reason)) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth(),
                                )
                                Spacer(Modifier.height(Space.sm))
                                Button(
                                    onClick = { cancelAsk = true },
                                    enabled = !cancelBusy,
                                    modifier = Modifier.fillMaxWidth(),
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = MaterialTheme.colorScheme.error,
                                        contentColor = MaterialTheme.colorScheme.onError
                                    )
                                ) { Text(stringResource(R.string.jd_cancel_confirm)) }
                            }

                            /* NO ROW IS NOT ZERO. The SEE_MONEY gate answers
                               with nothing, and rendering that as "$0.00 kept"
                               would be a lie that costs him. */
                            com.fenceestimator.app.cloud.CancellationApi.TermsResult.NotVisible ->
                                Text(
                                    stringResource(R.string.jd_cancel_no_money),
                                    style = MaterialTheme.typography.bodyMedium
                                )

                            is com.fenceestimator.app.cloud.CancellationApi.TermsResult.Failed ->
                                Text(
                                    stringResource(R.string.jd_cancel_failed),
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.error
                                )
                        }
                    }
                }
            }

            // Owner only, and behind a typed confirmation. Deleting a job takes
            // its signed change orders, its payment record and its photos with
            // it -- exactly the evidence you would need in a dispute.
            if (session.canDelete) {
                if (shows("delete")) item(key = "delete") {
                    OutlinedButton(
                        onClick = { confirmDeleteJob = true },
                        modifier = Modifier.fillMaxWidth(),
                        colors = ButtonDefaults.outlinedButtonColors(
                            contentColor = MaterialTheme.colorScheme.error
                        )
                    ) {
                        Icon(Icons.Filled.Delete, contentDescription = null)
                        Text("  " + stringResource(R.string.jd_delete_job))
                    }
                }
            } else {
                if (shows("only-owner-deletes")) item(key = "only-owner-deletes") {
                    Text(
                        stringResource(R.string.jd_only_owner_deletes),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        }
      }
    }

    if (cancelAsk) {
        val cancelCompanyId = session.companyId
        AlertDialog(
            onDismissRequest = { cancelAsk = false },
            title = { Text(stringResource(R.string.jd_cancel_title)) },
            text = { Text(stringResource(R.string.jd_cancel_ask_body)) },
            confirmButton = {
                Button(
                    onClick = {
                        cancelAsk = false
                        scope.launch {
                            cancelBusy = true
                            val done = com.fenceestimator.app.cloud.CancellationApi.cancel(
                                companyId = cancelCompanyId ?: "",
                                jobSyncId = currentJob.syncId,
                                reason = cancelReason,
                            )
                            cancelBusy = false
                            /* The write went to the SERVER, because the phone
                               never pushes these columns. A sync is what
                               brings it home, so the banner appears from the
                               pull rather than from a local guess that would
                               be wrong if the write had been refused. */
                            if (done is com.fenceestimator.app.cloud.CancellationApi.CancelResult.Ok) {
                                app.autoSync.requestSync()
                            } else {
                                cancelTerms = com.fenceestimator.app.cloud.CancellationApi
                                    .TermsResult.Failed(null)
                            }
                        }
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.error,
                        contentColor = MaterialTheme.colorScheme.onError
                    )
                ) { Text(stringResource(R.string.jd_cancel_confirm)) }
            },
            dismissButton = {
                OutlinedButton(onClick = { cancelAsk = false }) {
                    Text(stringResource(R.string.action_cancel))
                }
            }
        )
    }

    if (showAddRunDialog) {
        val templates by runsViewModel.templates.collectAsState()
        // "Use the default" -- and the default is the fence already on this
        // job, not a constant. This dialog opened on a hardcoded
        // FenceType.VINYL, so on his one genuinely mixed job (live, read-only,
        // 2 Oct 2026: 13 jobs with sides, 12 single-type and 1 mixed) every
        // extra side started as vinyl and had to be corrected. Teardown sides
        // are excluded by RunTypeChange.defaultTypeFor, which matters most
        // here: on a "pull the wood out, put vinyl in" job the old fence's
        // type is the one answer that is guaranteed wrong.
        val existingRuns by runsViewModel.runs.collectAsState()
        AddRunDialog(
            templates = templates,
            initialType = com.fenceestimator.app.ui.runs.RunTypeChange.defaultTypeFor(existingRuns),
            onConfirm = { label, type, template, isTeardown ->
                runsViewModel.addRun(label, type, profile, template, isTeardown) { id -> onOpenRun(id) }
                showAddRunDialog = false
            },
            onDismiss = { showAddRunDialog = false }
        )
    }

    // A new stop, added here and nowhere else, so that going straight to the
    // pad does not mean signing with no price in view.
    //
    // This button used to navigate to the estimate screen, where a second
    // button had to be found and tapped before the pad opened. That was the
    // whole complaint. But the estimate screen was never a deliberate
    // confirmation either -- its own sign buttons open the pad in one tap
    // (EstimateScreen, showSignaturePad) -- it simply happened to have the
    // itemised total on screen behind them. Cutting the navigation cut that
    // incidental price, so it is replaced here explicitly: one line, the
    // grand total, and a Continue the customer has to press.
    //
    // One figure, not an itemisation: this is the number being signed for. It
    // is jobTotals.grandTotal, the same value already passed to
    // StaleSignatureBanner above, not a fresh computation. If the same stop is
    // ever wanted on the estimate screen, it needs adding there too -- it does
    // not have one.
    //
    // Both dialogs sit behind the same `if (session.canSeeMoney)` gate the
    // payment section itself is declared under (SECTION_PAYMENT, above), AND
    // behind StaleSignatureBanner's own `canReSign` -- canSeeMoney alone is
    // not enough since the guest demo holds it too. The button that sets
    // showSignatureConfirm = true only exists inside that gated, canReSign
    // button, so neither a session that cannot see money nor the guest demo
    // ever reaches either dialog. captureSignature (JobDetailViewModel) also
    // refuses a guest directly, the same belt-and-suspenders every other
    // write on this screen gets.
    if (showSignatureConfirm) {
        AlertDialog(
            onDismissRequest = { showSignatureConfirm = false },
            title = { Text(stringResource(R.string.jd_new_signature_confirm_title)) },
            text = { Text(stringResource(R.string.jd_new_signature_confirm_body, Money.format(jobTotals.grandTotal))) },
            confirmButton = {
                Button(onClick = { showSignatureConfirm = false; showSignaturePad = true }) {
                    Text(stringResource(R.string.jd_continue_to_signature))
                }
            },
            dismissButton = {
                OutlinedButton(onClick = { showSignatureConfirm = false }) { Text(stringResource(R.string.action_cancel)) }
            }
        )
    }

    if (showSignaturePad) {
        com.fenceestimator.app.ui.components.SignaturePadDialog(
            onSave = { path -> viewModel.captureSignature(path); showSignaturePad = false },
            onDismiss = { showSignaturePad = false }
        )
    }

    if (confirmDeleteJob) {
        ConfirmDeleteJobDialog(
            job = currentJob,
            countRecordedHours = { viewModel.countRecordedHours() },
            onConfirm = { confirmDeleteJob = false; viewModel.delete(onDeleted) },
            onDismiss = { confirmDeleteJob = false }
        )
    }

    // The one question a decline asks. The status itself is already saved by
    // the time this shows (JobDetailViewModel.setStatus); this only offers to
    // put the job away, and answering no -- or dismissing -- leaves it on the
    // list exactly as it was. The office half is offerToHideDeclined in
    // website/dashboard.html: the same question, the same wording, and the
    // same trash, so a job declined on the phone and a job declined at the
    // office end up in the same place.
    //
    // The flag comes from the view model rather than from a local flag set
    // beside the dropdown, because only setStatus() can tell a real move INTO
    // DECLINED from re-picking DECLINED on a job that was already declined --
    // and the second one must never ask.
    val offerHideDeclined by viewModel.offerToHideDeclined.collectAsState()
    if (offerHideDeclined) {
        AlertDialog(
            onDismissRequest = { viewModel.dismissHideDeclined() },
            title = {
                Text(
                    stringResource(
                        R.string.jd_declined_hide_title,
                        currentJob.customerName.ifBlank { stringResource(R.string.jd_declined_hide_no_name) }
                    )
                )
            },
            text = { Text(stringResource(R.string.jd_declined_hide_body)) },
            confirmButton = {
                Button(onClick = { viewModel.hideDeclinedJob(onDeleted) }) {
                    Text(stringResource(R.string.jd_declined_hide_confirm))
                }
            },
            dismissButton = {
                OutlinedButton(onClick = { viewModel.dismissHideDeclined() }) {
                    Text(stringResource(R.string.action_cancel))
                }
            }
        )
    }

    // The question mayGoWithoutAPhone asks. Dismissing it is a no, like every
    // other dialog here -- the send waits on the answer and a tap outside is
    // not an answer to "send it anyway".
    noPhoneAsk?.let { ask ->
        AlertDialog(
            onDismissRequest = { noPhoneAsk = null; ask.complete(false) },
            title = { Text(stringResource(R.string.jd_no_phone_title)) },
            text = { Text(stringResource(R.string.jd_no_phone_body)) },
            confirmButton = {
                Button(onClick = { noPhoneAsk = null; ask.complete(true) }) {
                    Text(stringResource(R.string.jd_no_phone_send))
                }
            },
            dismissButton = {
                OutlinedButton(onClick = { noPhoneAsk = null; ask.complete(false) }) {
                    Text(stringResource(R.string.jd_no_phone_cancel))
                }
            }
        )
    }
}

/**
 * Deleting a job takes its estimate, its signed change orders, its payment
 * record and its photos with it, and none of it comes back. So the confirmation
 * spells out what goes and makes you type the customer's name -- a dialog you
 * can dismiss with a reflex tap is not a safeguard.
 */
@Composable
private fun MoneyLine(label: String, amount: Double, bold: Boolean = false) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(
            label,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = if (bold) FontWeight.Bold else FontWeight.Normal,
            color = MaterialTheme.colorScheme.onSecondaryContainer
        )
        Text(
            Money.format(amount),
            fontWeight = if (bold) FontWeight.Bold else FontWeight.Medium,
            color = MaterialTheme.colorScheme.onSecondaryContainer
        )
    }
}

@Composable
private fun ConfirmDeleteJobDialog(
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

@Composable
private fun FenceRunRow(run: FenceRun, onClick: () -> Unit, showDuplicate: Boolean, onDuplicate: () -> Unit) {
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
private fun AddRunDialog(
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
private fun TemplateGroupLabel(text: String) {
    Text(
        text.uppercase(),
        style = MaterialTheme.typography.labelSmall,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp)
    )
}

@Composable
private fun TemplateMenuItem(template: com.fenceestimator.app.data.BuildTemplate, onClick: (com.fenceestimator.app.data.BuildTemplate) -> Unit) {
    DropdownMenuItem(
        text = { Text(template.name.ifBlank { stringResource(R.string.jd_template_untitled) }) },
        onClick = { onClick(template) }
    )
}


/**
 * The emails sent and received about this job.
 *
 * Read only. Replying needs the compose window, attachments, drafts and the
 * rate ledger; what was asked for is to SEE them, and a list that is honest
 * about being a list beats half a mail client.
 *
 * DRAWN ONLY WHEN THERE IS SOMETHING TO DRAW. mail_for_job runs under the
 * caller's own rights, so a login with no mail access gets an empty list --
 * and an empty "Email" card on every job would imply a feature that login
 * does not have. A failure is silent for the same reason: this is history
 * beside the job, not the job, and it must never be the reason a job sheet
 * shows an error.
 */
@Composable
private fun JobMailSection(jobSyncId: String) {
    var threads by remember(jobSyncId) { mutableStateOf<List<JobMail.Thread>>(emptyList()) }
    LaunchedEffect(jobSyncId) {
        threads = JobMail.forJob(jobSyncId).getOrDefault(emptyList())
    }
    if (threads.isEmpty()) return

    val dateFormat = remember { SimpleDateFormat("MMM d, h:mm a", Locale.US) }
    SectionCard(
        title = stringResource(R.string.jd_section_email),
        icon = Icons.Filled.Email,
        summary = stringResource(R.string.jd_email_count, threads.size)
    ) {
        for (t in threads) {
            Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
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
    }
}
/** One label-and-figure line in the cancellation card. */
@Composable
private fun CancelRow(label: String, value: String, strong: Boolean = false) {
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

@Composable
private fun SectionCard(
    title: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector? = null,
    /**
     * What this section says while it is SHUT.
     *
     * The whole reason a folded section is worth having. A closed card
     * reading only "Payment" has hidden the answer; one reading
     * "$3,000 still owed" has answered the question and saved the scroll.
     * Blank where there is nothing short and true to say.
     */
    summary: String = "",
    /**
     * Open on arrival. True for the three the screen is opened FOR -- where
     * the job is up to, who the customer is, and the money -- and false for
     * everything somebody goes to on purpose.
     */
    startExpanded: Boolean = false,
    content: @Composable () -> Unit
) {
    // Keyed on the title, like Settings: survives a rotation, resets when you
    // leave the job. A section opened on one job should not decide how the
    // next one looks.
    var expanded by rememberSaveable(title) { mutableStateOf(startExpanded) }
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        elevation = CardDefaults.cardElevation(defaultElevation = if (expanded) 2.dp else 1.dp)
    ) {
        Column(modifier = Modifier.padding(Space.card), verticalArrangement = Arrangement.spacedBy(Space.row)) {
            // A job is a long screen. The icon is what lets somebody scrolling
            // for the payment section find it by shape instead of reading every
            // heading on the way past.
            Row(
                modifier = Modifier.fillMaxWidth().clickable { expanded = !expanded },
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (icon != null) {
                    androidx.compose.foundation.layout.Box(
                        Modifier
                            .padding(end = 12.dp)
                            .size(34.dp)
                            .background(
                                MaterialTheme.colorScheme.secondaryContainer,
                                androidx.compose.foundation.shape.RoundedCornerShape(10.dp)
                            ),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            icon,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSecondaryContainer,
                            modifier = Modifier.size(19.dp)
                        )
                    }
                }
                Column(Modifier.weight(1f)) {
                    Text(
                        title,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )
                    if (!expanded && summary.isNotBlank()) {
                        Text(
                            summary,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                Icon(
                    if (expanded) Icons.Filled.KeyboardArrowUp else Icons.Filled.KeyboardArrowDown,
                    contentDescription = stringResource(
                        // The same two strings Settings' own folding cards use -- one
                        // wording for one gesture, already in all three languages.
                        if (expanded) R.string.set_collapse_section else R.string.set_expand_section,
                        title
                    ),
                    tint = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            if (expanded) {
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                content()
            }
        }
    }
}

/**
 * One line of a read-only card: what it is, and what it says. Nothing to tap,
 * so nothing a phone without the right to change it can send.
 */
@Composable
private fun ReadOnlyField(label: String, value: String) {
    Column(Modifier.fillMaxWidth()) {
        Text(
            label,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Text(
            value.ifBlank { stringResource(R.string.jd_not_given) },
            style = MaterialTheme.typography.bodyLarge,
            color = if (value.isBlank()) MaterialTheme.colorScheme.onSurfaceVariant
            else MaterialTheme.colorScheme.onSurface
        )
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
private fun CustomerFields(job: Job, editable: Boolean, showContact: Boolean, viewModel: JobDetailViewModel) {
    if (!editable) {
        ReadOnlyField(stringResource(R.string.field_customer_name), job.customerName)
        ReadOnlyField(stringResource(R.string.field_address), job.address)
        if (showContact) {
            ReadOnlyField(stringResource(R.string.field_phone), job.phone)
            ReadOnlyField(stringResource(R.string.field_email), job.email)
        }
        if (job.notes.isNotBlank()) ReadOnlyField(stringResource(R.string.field_notes), job.notes)
        return
    }
    DraftTextField(
        stableKey = job.id, initialValue = job.customerName, label = stringResource(R.string.field_customer_name),
        modifier = Modifier.fillMaxWidth()
    ) { viewModel.update { j -> j.copy(customerName = it) } }
    AddressAutocompleteField(
        stableKey = job.id, initialValue = job.address, label = stringResource(R.string.field_address),
        modifier = Modifier.fillMaxWidth()
    ) { viewModel.update { j -> j.copy(address = it) } }
    DraftTextField(
        stableKey = job.id, initialValue = job.phone, label = stringResource(R.string.field_phone),
        keyboardType = KeyboardType.Phone, modifier = Modifier.fillMaxWidth()
    ) { viewModel.update { j -> j.copy(phone = it) } }
    DraftTextField(
        stableKey = job.id, initialValue = job.email, label = stringResource(R.string.field_email),
        keyboardType = KeyboardType.Email, modifier = Modifier.fillMaxWidth()
    ) { viewModel.update { j -> j.copy(email = it) } }
    DraftTextField(
        stableKey = job.id, initialValue = job.notes, label = stringResource(R.string.field_notes),
        minLines = 2, modifier = Modifier.fillMaxWidth()
    ) { viewModel.update { j -> j.copy(notes = it) } }
    DraftTextField(
        stableKey = job.id, initialValue = job.referralSource, label = stringResource(R.string.field_referral),
        modifier = Modifier.fillMaxWidth()
    ) { viewModel.update { j -> j.copy(referralSource = it) } }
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
private fun PricingFields(job: Job, editable: Boolean, viewModel: JobDetailViewModel) {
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
private fun StatusSelector(job: Job, fullControl: Boolean, editable: Boolean, viewModel: JobDetailViewModel) {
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
private fun TierFields(job: Job, tiers: List<PricingTier>, editable: Boolean, viewModel: JobDetailViewModel) {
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

/** Read-only without EDIT_JOBS, same reason as [PricingFields]. */
@Composable
private fun TeardownFields(job: Job, runs: List<FenceRun>, editable: Boolean, viewModel: JobDetailViewModel) {
    // The live totals, for the one figure this section could never show: the
    // footage the teardown charge is actually being applied to. Taken from
    // the same computation the estimate is summed from, so a number named
    // here cannot drift away from the number being charged.
    val totals by viewModel.contractTotal.collectAsState()
    // A run drawn and flagged as the old fence coming out bills nothing on
    // its own -- Include teardown below is a second, separate switch, and
    // nothing else on the survey screen or this one points at it. Without
    // this warning a perfectly drawn teardown run just sits there excluded
    // from the new fence's footage, quietly billing zero for removing the
    // old one, until whoever quoted the job happens to scroll down here and
    // notice the switch is off.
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
            onCheckedChange = { viewModel.update { j -> j.copy(teardownEnabled = it) } }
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
            ) { viewModel.update { j -> j.copy(teardownFlatFee = it.toDouble()) } }
            DraftNumberField(
                stableKey = job.id, label = stringResource(R.string.jd_teardown_per_ft), initialValue = job.teardownRatePerFt.toFloat(),
                enabled = editable, modifier = Modifier.weight(1f)
            ) { viewModel.update { j -> j.copy(teardownRatePerFt = it.toDouble()) } }
        }
        DraftNumberField(
            stableKey = job.id, label = stringResource(R.string.jd_haul_fee), initialValue = job.trashHaulFee.toFloat(),
            enabled = editable, modifier = Modifier.fillMaxWidth()
        ) { viewModel.update { j -> j.copy(trashHaulFee = it.toDouble()) } }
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
        ) { viewModel.update { j -> j.copy(teardownFeet = it.toDouble()) } }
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

    Spacer(Modifier.height(12.dp))
    Text(stringResource(R.string.jd_gates), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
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
private fun ScheduleFields(
    job: Job,
    runs: List<FenceRun>,
    timeEntries: List<com.fenceestimator.app.data.TimeEntry>,
    profile: BusinessProfile,
    canMoveDate: Boolean,
    canSetDuration: Boolean,
    /** Why the schedule is locked, or null when it is not. See [ScheduleLock]. */
    scheduleLock: ScheduleLockReason?,
    viewModel: JobDetailViewModel
) {
    val context = LocalContext.current
    val dateFormat = remember { SimpleDateFormat("EEE, MMM d, yyyy", Locale.US) }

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
            stringResource(R.string.jd_calculated, estimate.summary()),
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
                    description = job.notes,
                    location = job.address,
                    startMillis = scheduledDate,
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
private fun CrewFields(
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
private fun OrderFields(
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
    val seeAttachedEstimate = stringResource(R.string.jd_see_attached_estimate)
    val orderSubject = stringResource(
        R.string.jd_order_subject,
        job.customerName.ifBlank { stringResource(R.string.jd_customer_fallback) },
        job.address
    )
    Button(
        onClick = {
            val to = selected?.email.orEmpty()
            val runSummary = runs.joinToString("\n") {
                val typeName = context.getString(it.fenceType.labelRes())
                "- ${it.label.ifBlank { typeName }}: $typeName"
            }
            val body = TemplateFiller.fillOrderTemplate(
                template = profile.orderEmailTemplate,
                customerName = job.customerName,
                address = job.address,
                lineItems = runSummary,
                total = seeAttachedEstimate,
                businessName = profile.businessName
            )
            IntentHelpers.openEmailDraft(context, to, orderSubject, body)
        },
        enabled = selected != null,
        modifier = Modifier.fillMaxWidth()
    ) {
        Text(if (selected == null) stringResource(R.string.jd_add_manufacturer_first) else stringResource(R.string.jd_email_order_to, selected.name))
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
private fun HoaFields(job: Job, runs: List<FenceRun>, profile: BusinessProfile, editable: Boolean, viewModel: JobDetailViewModel) {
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
                    building.map { it.panelHeightFt },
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
    var hoaSending by remember { mutableStateOf(false) }
    var hoaResult by remember { mutableStateOf<String?>(null) }
    // Fully qualified, as the other two scopes in this file are: the file does
    // not import androidx.compose.runtime.rememberCoroutineScope.
    val hoaScope = androidx.compose.runtime.rememberCoroutineScope()
    OutlinedButton(
        onClick = {
            hoaResult = null
            hoaSending = true
            hoaScope.launch {
                val r = com.fenceestimator.app.cloud.HoaLetterApi.send(
                    jobSyncId = job.syncId,
                    recipient = com.fenceestimator.app.cloud.HoaLetterApi.Recipient.HOA
                )
                hoaSending = false
                hoaResult = when (r) {
                    is com.fenceestimator.app.cloud.HoaLetterApi.Result.Sent -> {
                        viewModel.update { j ->
                            if (j.hoaApprovalStatus == HoaApprovalStatus.NOT_REQUIRED)
                                j.copy(hoaApprovalStatus = HoaApprovalStatus.PENDING) else j
                        }
                        context.getString(R.string.jd_hoa_sent_to, r.to)
                    }
                    is com.fenceestimator.app.cloud.HoaLetterApi.Result.Failed -> r.message
                }
            }
        },
        enabled = job.hoaEmail.isNotBlank() && !hoaSending,
        modifier = Modifier.fillMaxWidth()
    ) {
        Text(
            if (hoaSending) stringResource(R.string.jd_hoa_sending)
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

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PaymentFields(job: Job, profile: BusinessProfile, viewModel: JobDetailViewModel) {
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
    val contractTotal = anchored ?: liveTotal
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
    val depositOverContract = contractTotal > 0.0 && job.depositAmount > contractTotal + 0.005
    val paidOverContract = JobMoney.overpaid(job, contractTotal)

    if (contractTotal > 0.0) {
        Card(
            Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer)
        ) {
            Column(Modifier.padding(12.dp)) {
                MoneyLine(
                    stringResource(if (anchored != null) R.string.jd_accepted_price else R.string.jd_contract_total),
                    contractTotal
                )
                // Both figures when they part company, so nobody wonders which
                // one is real: the accepted price is what is billed, and the
                // estimate moving since changes nothing until the customer
                // agrees to it (a signed change order, or a new approval).
                if (anchored != null && kotlin.math.abs(liveTotal - anchored) > 0.005) {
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
                } else {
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
                    val owed = balance.coerceAtLeast(0.0)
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
                if (extraWork > 0.0) {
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
    val requestAmount = JobMoney.nextRequestAmount(job, contractTotal)
    val requestLabel = JobMoney.nextRequestLabel(job, contractTotal)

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
private fun ExpensesSection(expenses: List<Expense>, canDelete: Boolean, editable: Boolean, viewModel: JobDetailViewModel) {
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
private fun AddExpenseDialog(onConfirm: (ExpenseCategory, String, Double) -> Unit, onDismiss: () -> Unit) {
    var category by remember { mutableStateOf(ExpenseCategory.OTHER) }
    var description by remember { mutableStateOf("") }
    var amountText by remember { mutableStateOf("") }
    var expanded by remember { mutableStateOf(false) }
    val amount = amountText.toDoubleOrNull() ?: 0.0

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
/** Button wording for where a step gets finished, or null if it's finished right here. */
private fun stageDestination(action: StageAction): String? = when (action) {
    StageAction.DRAW -> stringResource(R.string.jd_go_to_draw)
    StageAction.ESTIMATE -> stringResource(R.string.jd_go_to_estimate)
    StageAction.CREW_VIEW -> stringResource(R.string.jd_go_to_crew_view)
    StageAction.PAYMENT -> stringResource(R.string.jd_go_to_payment)
    StageAction.HOA -> stringResource(R.string.jd_go_to_hoa)
    StageAction.SCHEDULE -> stringResource(R.string.jd_go_to_scheduling)
    StageAction.NONE -> null
}

@Composable
private fun ProjectProgressSection(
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
    // The update goes out as plain SMS/email text, so the resources are
    // resolved right here, through the context, at the moment it is built.
    val resolve: (Int, List<Any>) -> String =
        { res, args -> context.getString(res, *args.toTypedArray()) }
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        OutlinedButton(
            onClick = {
                IntentHelpers.openSmsDraft(context, job.phone, ProjectStatus.asMessage(job, jobComplete, profile.businessName, billableTotal, resolve))
            },
            enabled = job.phone.isNotBlank(),
            modifier = Modifier.weight(1f)
        ) { Text(stringResource(R.string.jd_text_update)) }
        OutlinedButton(
            onClick = {
                IntentHelpers.openEmailDraft(
                    context, job.email, updateSubject,
                    ProjectStatus.asMessage(job, jobComplete, profile.businessName, billableTotal, resolve)
                )
            },
            enabled = job.email.isNotBlank(),
            modifier = Modifier.weight(1f)
        ) { Text(stringResource(R.string.jd_email_update)) }
    }
}

@Composable
private fun ChangeOrdersSection(orders: List<ChangeOrder>, canDelete: Boolean, editable: Boolean, viewModel: JobDetailViewModel) {
    var showAdd by remember { mutableStateOf(false) }
    var editingOrder by remember { mutableStateOf<ChangeOrder?>(null) }
    var signingOrder by remember { mutableStateOf<ChangeOrder?>(null) }
    // This used to delete on one tap of the close icon -- no confirmation --
    // even though a signed change order can carry a customer's signature and
    // the extra money that signature authorised. Asked first now, and told
    // it can be brought back from Deleted Items, because it can.
    var deletingOrder by remember { mutableStateOf<ChangeOrder?>(null) }
    val dateFormat = remember { SimpleDateFormat("MMM d, yyyy", Locale.US) }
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
                    if (order.isSigned) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            AsyncImage(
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
        val signedTotal = orders.filter { it.isSigned }.sumOf { it.additionalCost }
        Text(stringResource(R.string.jd_approved_extra_work, Money.format(signedTotal).removePrefix("$")), fontWeight = FontWeight.Medium)
    }

    if (editable) {
        OutlinedButton(onClick = { showAdd = true }, modifier = Modifier.fillMaxWidth()) {
            Icon(Icons.Filled.Add, contentDescription = null)
            Text("  " + stringResource(R.string.jd_add_change_order))
        }
    }

    editingOrder?.let { order ->
        AddChangeOrderDialog(
            existing = order,
            onConfirm = { description, feet, cost, materials ->
                viewModel.updateChangeOrder(order, description, feet, cost, materials)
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
                    if (order.isSigned) stringResource(R.string.jd_delete_change_order_signed_body, Money.format(order.additionalCost))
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
private fun AddChangeOrderDialog(
    existing: ChangeOrder? = null,
    onConfirm: (String, Double, Double, Double) -> Unit,
    onDismiss: () -> Unit
) {
    var description by remember { mutableStateOf(existing?.description ?: "") }
    var feetText by remember { mutableStateOf(existing?.additionalFeet?.takeIf { it > 0 }?.toString() ?: "") }
    var costText by remember { mutableStateOf(existing?.additionalCost?.takeIf { it > 0 }?.toString() ?: "") }
    var materialText by remember { mutableStateOf(existing?.materialCost?.takeIf { it > 0 }?.toString() ?: "") }

    val cost = costText.toDoubleOrNull() ?: 0.0
    val materials = materialText.toDoubleOrNull() ?: 0.0
    val materialsTooHigh = materials > cost && cost > 0.0

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(if (existing == null) R.string.jd_additional_work_auth else R.string.jd_edit_change_order_title)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                OutlinedTextField(
                    value = description, onValueChange = { description = it },
                    label = { Text(stringResource(R.string.jd_whats_added)) }, minLines = 2, modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = feetText, onValueChange = { feetText = it },
                    label = { Text(stringResource(R.string.jd_additional_feet)) },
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
                    isError = materialsTooHigh,
                    keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth()
                )
                Text(
                    stringResource(if (materialsTooHigh) R.string.jd_materials_too_high else R.string.jd_materials_note),
                    style = MaterialTheme.typography.bodySmall,
                    color = if (materialsTooHigh) MaterialTheme.colorScheme.error
                    else MaterialTheme.colorScheme.onSurfaceVariant
                )
                if (existing?.signatureImagePath != null) {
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
                        feetText.toDoubleOrNull() ?: 0.0,
                        cost,
                        materials
                    )
                },
                // A description AND money. Gated on the description alone,
                // this accepted a signed change order charging nothing: extra
                // work authorised on the job, counted into the contract total
                // at $0, and billed for nothing. Same gate as RefundControl.
                enabled = description.isNotBlank() && cost > 0.0 && !materialsTooHigh
            ) { Text(stringResource(if (existing == null) R.string.action_add else R.string.action_save)) }
        },
        dismissButton = { OutlinedButton(onClick = onDismiss) { Text(stringResource(R.string.action_cancel)) } }
    )
}

@Composable
private fun PunchListSection(items: List<PunchListItem>, canDelete: Boolean, editable: Boolean, viewModel: JobDetailViewModel) {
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
private fun ReviewRequestFields(job: Job, profile: BusinessProfile, viewModel: JobDetailViewModel) {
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
    var body by remember(template, job.id) {
        mutableStateOf(
            TemplateFiller.fillReviewTemplate(
                template = template.body,
                customerName = job.customerName,
                businessName = profile.businessName
            ).replace("{reviewLink}", profile.reviewRequestTemplate.takeIf { it.startsWith("http") } ?: "")
                .trim()
        )
    }

    /* ALREADY ASKED. The server stamped review_email_sent_at when the
       automatic request left, so this is the marker he asked to be left
       behind -- and the whole composer below is skipped, because the one
       thing worse than not asking for a review is asking the same customer
       twice. */
    val reviewSentAt = job.reviewEmailSentAt
    if (reviewSentAt != null) {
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

    Text(
        stringResource(R.string.jd_review_send_when),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant
    )

    /* Deliberately does NOT promise the automatic one will fire. The app
       cannot see follow_up_settings, so it says where the switch lives
       instead of guessing which way it is set. */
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
        onValueChange = { body = it },
        label = { Text(stringResource(R.string.jd_message)) },
        modifier = Modifier.fillMaxWidth()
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
        OutlinedButton(
            onClick = {
                IntentHelpers.openEmailDraft(
                    context,
                    job.email,
                    thanksSubject,
                    body
                )
            },
            enabled = job.email.isNotBlank(),
            modifier = Modifier.weight(1f)
        ) { Text(stringResource(R.string.field_email)) }
    }
}

@Composable
private fun PhotosSection(photos: List<JobPhoto>, canDelete: Boolean, editable: Boolean, viewModel: JobDetailViewModel) {
    val context = LocalContext.current
    var pendingKind by remember { mutableStateOf(PhotoKind.BEFORE) }
    var pendingTarget by remember { mutableStateOf<NewPhotoTarget?>(null) }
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
        if (success) pendingTarget?.let { viewModel.addPhoto(pendingKind, it.absolutePath) }
        pendingTarget = null
    }
    val galleryLauncher = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) viewModel.addPhoto(pendingKind, PhotoFiles.copyFrom(context, uri, "photos"))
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
                    pendingTarget = target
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


/**
 * Stable ids for the sections that Project Progress can jump to. They are the
 * LazyColumn item keys and the entries in `sectionOrder`; both have to agree,
 * so they live here rather than as loose strings at either site.
 */
private const val SECTION_PROGRESS = "progress"
private const val SECTION_SCHEDULE = "schedule"
private const val SECTION_HOA = "hoa"
private const val SECTION_LOCATE = "locate"
private const val SECTION_PAYMENT = "payment"
/** The quote row, which the quick-action strip scrolls to rather than re-runs. */
private const val SECTION_SEND_QUOTE = "send-quote"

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
private fun RefundControl(job: Job, contractTotal: Double, viewModel: JobDetailViewModel) {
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
        val amount = amountText.toDoubleOrNull() ?: 0.0
        val tooMuch = amount > netPaid + 0.005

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
                        onValueChange = { amountText = it.replace(',', '.').filter { c -> c.isDigit() || c == '.' } },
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
                }
            },
            confirmButton = {
                Button(
                    enabled = amount > 0.0 && !tooMuch,
                    onClick = {
                        viewModel.recordRefund(amount, reason.trim())
                        showDialog = false
                    }
                ) { Text(stringResource(R.string.jd_record)) }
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
private fun StaleSignatureBanner(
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
private fun RecordPaymentControl(job: Job, contractTotal: Double, viewModel: JobDetailViewModel) {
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
        val dayFormat = remember { java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US) }
        var dateText by remember { mutableStateOf(dayFormat.format(java.util.Date())) }
        val amount = amountText.toDoubleOrNull() ?: 0.0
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
        val parsedDate = remember(dateText) {
            runCatching { dayFormat.parse(dateText)?.time }.getOrNull()
        }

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
                        onValueChange = { amountText = it.replace(',', '.').filter { c -> c.isDigit() || c == '.' } },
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
                        supportingText = if (parsedDate == null) {
                            { Text(stringResource(R.string.jd_date_format_hint)) }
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
                            receivedAt = parsedDate ?: System.currentTimeMillis(),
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
                                receivedAt = parsedDate ?: System.currentTimeMillis(),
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


/** Fetches this job's quote-page URL, or null when it cannot be reached. */
/**
 * Three different things can go wrong here and they want three different
 * sentences. Telling somebody to check their signal when the job simply has
 * not reached the cloud yet sends them to the top of the yard looking for
 * bars, which is the wrong place and the wrong problem.
 */
private sealed interface QuoteLink {
    data class Ready(val url: String) : QuoteLink
    /** This phone is not signed in to the cloud. Every query then returns
     *  nothing at all rather than failing, which looks exactly like a job
     *  that has not synced -- and is why this took three attempts to find. */
    object SignedOut : QuoteLink
    /** The job exists only on this phone so far; the token is issued by the
     *  server when the job lands there, so there is nothing to fetch yet. */
    object NotSyncedYet : QuoteLink
    /** Something actually failed. The reason travels with it, both to the
     *  error log and on to the screen, so nobody has to guess again. */
    data class Failed(val why: String) : QuoteLink
}

private suspend fun fetchQuoteToken(context: android.content.Context, syncId: String): Result<String?> =
    runCatching {
        SupabaseModule.client.postgrest.from("jobs")
            .select(io.github.jan.supabase.postgrest.query.Columns.list("quote_token")) {
                filter { eq("sync_id", syncId) }
            }
            .decodeSingleOrNull<QuoteTokenRow>()?.quoteToken
    }.onFailure { e ->
        // Leaving the job screen mid-fetch cancels this. That is not a
        // failure, and must stay a cancellation: runCatching caught it, and
        // it reached the admin page as "The coroutine scope left the
        // composition" (1.279). CrashReporter now drops cancellations and
        // lost connections itself; rethrown here so the caller stops too.
        if (e is kotlinx.coroutines.CancellationException) throw e
        // Swallowing this was why the app could only ever blame the signal.
        CrashReporter.report(context, "quote-link", e)
    }

/**
 * The link for a job, pushing the job up first if that is what it takes.
 *
 * A quote token is issued by the server when the job lands there, so a job
 * made five minutes ago in a yard has none yet. Telling its owner to go and
 * sync, and then come back and press the same button again, is asking them to
 * do the app's job. Pressing Send is a clear enough instruction on its own:
 * if the job is not up there, put it up there.
 */
private suspend fun quoteLinkFor(
    context: android.content.Context,
    app: com.fenceestimator.app.FenceEstimatorApp,
    signedIn: Boolean,
    syncId: String
): QuoteLink {
    // Asked first, because a phone with no session gets an empty answer to
    // every question rather than an error, and an empty answer is
    // indistinguishable from a job that has not been uploaded.
    if (!signedIn) return QuoteLink.SignedOut

    val first = fetchQuoteToken(context, syncId)
    if (first.isFailure) return QuoteLink.Failed(first.exceptionOrNull()?.message.orEmpty())
    first.getOrNull()?.takeIf { it.isNotBlank() }?.let {
        return QuoteLink.Ready("https://fenceflowapp.com/quote.html?t=" + it)
    }

    // Not up there yet. Send it, and wait a little for the row to appear --
    // the token is minted by the database as the row is written, so there is
    // nothing to poll for beyond the job's own arrival.
    app.autoSync.requestSync()
    repeat(10) {
        kotlinx.coroutines.delay(1_000)
        val again = fetchQuoteToken(context, syncId)
        if (again.isFailure) return QuoteLink.Failed(again.exceptionOrNull()?.message.orEmpty())
        again.getOrNull()?.takeIf { it.isNotBlank() }?.let {
            return QuoteLink.Ready("https://fenceflowapp.com/quote.html?t=" + it)
        }
    }
    return QuoteLink.NotSyncedYet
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
private data class QuoteTokenRow(
    @kotlinx.serialization.SerialName("quote_token") val quoteToken: String? = null,
)

/**
 * Stamps quote_sent_at and status the way the office already does --
 * wizMarkSent() in website/dashboard.html sends exactly these two columns,
 * keeping whatever send time is already on the job rather than pushing it
 * forward on a resend. A direct write, not the ordinary row push: JobSync.kt's
 * Job.toCloud() leaves quote_sent_at out on purpose, because until now nothing
 * on the phone ever set it, and this is one button, not a reason to give every
 * ordinary edit a new column to carry.
 *
 * Returns the millis actually recorded (what was already on the job, or the
 * moment this call ran), so the caller can put the identical value on the
 * local row instead of taking a second, slightly different clock reading --
 * or null when the write did not go through, so nothing local gets stamped
 * for a send the cloud never saw.
 */
private suspend fun markQuoteSent(
    context: android.content.Context,
    syncId: String,
    keepExisting: Long?
): Long? {
    val sentAt = keepExisting ?: System.currentTimeMillis()
    val wrote = runCatching {
        SupabaseModule.client.postgrest.from("jobs").update(
            QuoteSentPatch(quoteSentAt = CloudTime.format(sentAt))
        ) {
            filter { eq("sync_id", syncId) }
        }
    }.onFailure { e ->
        if (e is kotlinx.coroutines.CancellationException) throw e
        CrashReporter.report(context, "quote-sent-stamp", e)
    }.isSuccess
    return if (wrote) sentAt else null
}

@kotlinx.serialization.Serializable
private data class QuoteSentPatch(
    @kotlinx.serialization.SerialName("quote_sent_at") val quoteSentAt: String,
    @kotlinx.serialization.SerialName("status") val status: String = "SENT",
)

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
private data class ReapprovalRow(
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
private sealed interface DrawingHistory {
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
private const val MAX_DRAWING_CHANGES = 25L

/**
 * Reads this job's withdrawal history straight from the cloud.
 *
 * Not synced, and deliberately so: quote_reapprovals is history this phone
 * never writes -- the trigger writes it as the table owner, and insert, update
 * and delete are revoked from every API role -- and one job collects a handful
 * of rows. So this follows the same shape the quote link already uses on this
 * screen: one ad-hoc authenticated read, off the main thread, with the failure
 * reported rather than turned into an empty list.
 */
private suspend fun fetchDrawingHistory(
    context: android.content.Context,
    signedIn: Boolean,
    jobSyncId: String
): DrawingHistory {
    // Asked before the request, not after it. supabase-kt sends the anon key
    // when it holds no token, which is a request that succeeds and returns
    // nothing -- see SupabaseModule.hasLiveSession for the window where the app
    // still knows whose phone this is but cannot prove it.
    if (!signedIn || !SupabaseModule.hasLiveSession()) return DrawingHistory.NoSession
    // job_sync_id is a uuid column, so an empty filter value is a 400 rather
    // than an empty result -- and a job with no sync id of its own has never
    // been up there to have an approval withdrawn on it.
    if (jobSyncId.isBlank()) return DrawingHistory.Ready(emptyList())
    return runCatching {
        SupabaseModule.client.postgrest.from("quote_reapprovals")
            .select(
                io.github.jan.supabase.postgrest.query.Columns.list(
                    "id", "at", "run_sync_id", "run_label", "prior_approved_at",
                    "prior_approved_name", "resolved_at", "run_snapshot_before",
                    "takeoff_before"
                )
            ) {
                filter { eq("job_sync_id", jobSyncId) }
                order("at", io.github.jan.supabase.postgrest.query.Order.DESCENDING)
                range(0L, MAX_DRAWING_CHANGES - 1L)
            }
            .decodeList<ReapprovalRow>()
    }.fold(
        onSuccess = { DrawingHistory.Ready(it) },
        onFailure = { e ->
            // Leaving the job screen mid-read cancels this, which is not a
            // failure and must stay a cancellation -- runCatching has already
            // caught it, so it is rethrown for the caller to stop on.
            if (e is kotlinx.coroutines.CancellationException) throw e
            CrashReporter.report(context, "drawing-history", e)
            DrawingHistory.Failed
        }
    )
}

/**
 * Which withdrawals could actually bring the approval back. See
 * [restoreThatWouldWork].
 */
private data class ApprovalRestorePoints(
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
private fun restoreThatWouldWork(rows: List<ReapprovalRow>): ApprovalRestorePoints {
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
private fun JobChangesSection(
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

    SectionCard(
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
private fun DrawingChangeCard(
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
    val dateFmt = remember { SimpleDateFormat("MMM d, yyyy", Locale.US) }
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
