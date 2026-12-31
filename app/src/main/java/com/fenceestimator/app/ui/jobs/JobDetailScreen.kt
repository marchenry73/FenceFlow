package com.fenceestimator.app.ui.jobs

import android.app.DatePickerDialog
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.heightIn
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
import androidx.compose.material.icons.filled.Public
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
import com.fenceestimator.app.data.statusOnceQuoteSent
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
import com.fenceestimator.app.ui.components.UiMessage
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.components.describes
import com.fenceestimator.app.ui.components.failureReason
import com.fenceestimator.app.ui.components.label
import com.fenceestimator.app.ui.components.labelRes
import com.fenceestimator.app.ui.components.resolve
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
    onOpenMailThread: (String) -> Unit,
    /** The customer's address and the job's sync id. */
    onWriteMail: (String, String) -> Unit,
    /** The customer's address, the job's sync id and the ticked photos (PhotosEmail.encode). */
    onMailPhotos: (String, String, String) -> Unit,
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
    /** The property in Google's 3D Earth ([com.fenceestimator.app.ui.earth3d.Earth3DScreen]). */
    onOpen3D: (Long) -> Unit,
    /** This job's chat, by the job's sync id. */
    onOpenChat: (String) -> Unit,
    /** Another job by id: the copy just made of this one. */
    onOpenJob: (Long) -> Unit,
    /** Another option of the same quote, taking this screen's place. */
    onOpenOption: (Long) -> Unit,
    onDeleted: () -> Unit
) {
    val app = currentApp()
    val context = LocalContext.current
    val viewModel: JobDetailViewModel = viewModel(
        key = "job_detail_$jobId",
        factory = GenericViewModelFactory { JobDetailViewModel(app.repository, jobId, app.session, app.settingsStore.profile, app.applicationScope) }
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
    // Settings, Crew view. Only ever hides them from the crew.
    val showNotes = profile.crewShowNotes != false || session.seesAllJobs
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
    // Up here and not in its card, which is thrown away each time it scrolls off.
    val documents = rememberJobDocuments(currentJob.syncId)

    val onlineNow by app.connectivity.online.collectAsState()
    // Again after each sync: a job whose own edit has not gone up is left alone until then.
    LaunchedEffect(jobId, onlineNow, session.canEditJobs, currentJob.lastSyncedAt) {
        if (onlineNow && session.canEditJobs) viewModel.placeIfLost()
    }

    var showAddRunDialog by remember { mutableStateOf(false) }
    // Here and not in the Pricing card, which forgets it is open when it scrolls off.
    var teardownOpen by rememberSaveable(jobId) { mutableStateOf(false) }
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

    // The same shape for the other thing worth saying before a price leaves:
    // a fence with no materials on it quotes labour alone and looks finished.
    // Asked, not refused, because some customers supply the materials. Once
    // the customer has agreed, the price is settled and there is nothing to ask.
    var noMaterialsAsk by remember {
        mutableStateOf<kotlinx.coroutines.CompletableDeferred<Boolean>?>(null)
    }
    suspend fun mayGoWithoutMaterials(job: Job): Boolean {
        if (JobMoney.isAccepted(job)) return true
        if (!EstimateEngine.hasFenceWithNoMaterials(job, runs, jobTotals)) return true
        val answer = kotlinx.coroutines.CompletableDeferred<Boolean>()
        noMaterialsAsk = answer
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
    // Read straight from the server: the phone keeps no copy of these requests.
    var customerCancelAsk by remember(currentJob.syncId) {
        mutableStateOf<com.fenceestimator.app.cloud.CancellationApi.CustomerRequest?>(null)
    }
    LaunchedEffect(currentJob.syncId, currentJob.cancelledAt, currentJob.updatedAt, session.canEditJobs) {
        customerCancelAsk =
            if (currentJob.cancelledAt != null || !session.canEditJobs || session.isGuestDemo) null
            else com.fenceestimator.app.cloud.CancellationApi.customerRequest(session.companyId ?: "", currentJob.syncId)
    }
    // Good / Better / Best (A4 piece 3): which option of a quote this job is,
    // and whether the customer chose another. Read from the server only; the
    // card sits inside the Send quote item, so the section order is unchanged.
    var quoteOptions by remember(currentJob.syncId) { mutableStateOf<QuoteOptions.View?>(null) }
    var optionJumps by remember(currentJob.syncId) { mutableStateOf<List<QuoteOptions.Jump>>(emptyList()) }
    // An option not synced to this phone yet has nothing to open; it gets its
    // button when a sync brings it, from the job list this screen already watches.
    val optionIds = remember(optionJumps, allJobs) { QuoteOptions.onThisPhone(optionJumps, allJobs) }
    LaunchedEffect(currentJob.syncId, currentJob.updatedAt, session.canSeeMoney, session.isGuestDemo) {
        if (!session.canSeeMoney || session.isGuestDemo) quoteOptions = null
        else com.fenceestimator.app.cloud.QuoteOptionsApi.group(session.companyId ?: "", currentJob.syncId)
            ?.also { optionJumps = QuoteOptions.jumps(currentJob.syncId, it) }
            // null = not read (no signal): keep what is on screen.
            ?.let { quoteOptions = QuoteOptions.view(currentJob.syncId, it) }
    }

    val sectionOrder = remember(
        session.canSeeMoney, session.isGuestDemo, session.canDelete,
        currentJob.cancelledAt, currentJob.reapprovalRequiredAt, customerCancelAsk,
    ) {
        buildList {
            if (currentJob.cancelledAt != null) add("cancelled-banner")
            if (customerCancelAsk != null) add("cancel-asked-banner")
            if (com.fenceestimator.app.reapproval.needsReapproval(currentJob.reapprovalRequiredAt)) {
                add("reapproval-banner")
            }
            add(SECTION_PROGRESS); add("customer"); add("mail"); add("saved-notice"); add("actions")
            if (session.canSeeMoney) { add(SECTION_SEND_QUOTE); add("email-quote") }
            add("crew-and-inventory"); add("runs")
            if (session.canSeeMoney) { add("pricing"); add("tier") }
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
    // per-job state, so opening another job starts on its own tab rather than
    // wherever the last one was left.
    // Saveable, so coming back from the drawing or the estimate lands on the
    // tab they were opened from.
    // Null until decided: the job opens on the tab its stage calls for
    // (startingTab), and that choice is then held, so recording the last
    // payment on a finished job does not move the screen off Money under the
    // person's thumb. Quote is shown while a finished job's balance is read.
    var selectedTab by rememberSaveable(currentJob.syncId) { mutableStateOf<JobTab?>(null) }
    val openingBalance by viewModel.openingBalance.collectAsState()
    val openingTab = startingTab(currentJob, openingBalance)
    LaunchedEffect(currentJob.syncId, openingTab) {
        if (selectedTab == null && openingTab != null) selectedTab = openingTab
    }
    val wantedTab = selectedTab ?: openingTab ?: JobTab.QUOTE
    // The send choices under the one "Send quote" button (product plan S1):
    // shut when a job opens, kept across a trip to the drawing and back.
    var sendOpen by rememberSaveable(currentJob.syncId) { mutableStateOf(false) }
    // True while the quote email is on its way. Up here, not in the list item:
    // an item scrolled off the screen forgets its state while the send goes on.
    var quoteEmailBusy by remember(currentJob.syncId) { mutableStateOf(false) }
    val tabs = remember(sectionOrder) { tabsWorthShowing(sectionOrder) }
    // A tab this account has nothing on is absent, so the remembered choice can
    // name a tab that is not there -- a crew account on a job whose Money tab
    // has gone. Fall back rather than show an empty list.
    val activeTab = if (wantedTab in tabs) wantedTab else tabs.firstOrNull() ?: JobTab.QUOTE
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
        // Set even when that tab is already showing: on a finished job the
        // tab is undecided until its balance is read, and a tap here must not
        // be followed by the screen moving to Money by itself.
        if (tab != null) selectedTab = tab
        // Brought to the send section, its choices are shown (showing them
        // sends nothing), so the bar's Send quote does not land on a shut
        // "Send quote" button that wants a second tap.
        if (key == SECTION_SEND_QUOTE) sendOpen = true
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
    var cancelNotDone by remember(currentJob.syncId) { mutableStateOf(false) }
    var cancelReason by remember(currentJob.syncId) { mutableStateOf("") }
    var cancelCode by remember(currentJob.syncId) { mutableStateOf("") }
    var cancelCodeOpen by remember(currentJob.syncId) { mutableStateOf(false) }
    var cancelTell by remember(currentJob.syncId) { mutableStateOf(false) }
    var cancelAsk by remember(currentJob.syncId) { mutableStateOf(false) }
    var uncancelAsk by remember(currentJob.syncId) { mutableStateOf(false) }
    var uncancelFailed by remember(currentJob.syncId) { mutableStateOf(false) }
    // "Copy this job" (JobCopy): the question, the wait, and a failure's reason.
    var copyAsk by remember(currentJob.syncId) { mutableStateOf(false) }
    var copyBusy by remember(currentJob.syncId) { mutableStateOf(false) }
    var copyFailed by remember(currentJob.syncId) { mutableStateOf<UiMessage?>(null) }
    val mayCopy = session.canEditJobs && !session.isGuestDemo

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

    if (copyAsk && mayCopy) {
        val preview = remember(currentJob, runs) { JobCopy.preview(currentJob, runs) }
        fun copy(same: Boolean) {
            copyBusy = true
            copyFailed = null
            viewModel.copyJob(
                sameCustomer = same,
                onCopied = { id -> copyBusy = false; copyAsk = false; onOpenJob(id) },
                onFailed = { why -> copyBusy = false; copyFailed = why },
            )
        }
        AlertDialog(
            onDismissRequest = { if (!copyBusy) { copyAsk = false; copyFailed = null } },
            title = { Text(stringResource(R.string.jc_title)) },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(Space.sm)
                ) {
                    Text(stringResource(R.string.jc_body))
                    if (!session.canSeeMoney) Text(stringResource(R.string.jc_no_money))
                    if (preview.unmeasured > 0) {
                        Text(stringResource(R.string.jc_unmeasured, preview.unmeasured), color = MaterialTheme.colorScheme.error)
                    }
                    if (preview.oldFence) Text(stringResource(R.string.jc_old_fence), color = MaterialTheme.colorScheme.error)
                    if (copyBusy) Text(stringResource(R.string.jc_copying))
                    copyFailed?.let { Text(it.resolve(), color = MaterialTheme.colorScheme.error) }
                }
            },
            confirmButton = {
                Column(horizontalAlignment = Alignment.End) {
                    TextButton(onClick = { copy(false) }, enabled = !copyBusy, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text(stringResource(R.string.jc_new_customer))
                    }
                    TextButton(onClick = { copy(true) }, enabled = !copyBusy, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text(stringResource(R.string.jc_same_customer))
                    }
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { copyAsk = false; copyFailed = null },
                    enabled = !copyBusy,
                    modifier = Modifier.heightIn(min = 48.dp)
                ) { Text(stringResource(R.string.action_cancel)) }
            }
        )
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(currentJob.customerName.ifBlank { stringResource(R.string.jd_new_job) }) },
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(Icons.Filled.ArrowBack, contentDescription = stringResource(R.string.action_back)) }
                },
                actions = {
                    if (mayCopy) {
                        IconButton(onClick = { copyAsk = true }) {
                            Icon(Icons.Filled.ContentCopy, contentDescription = stringResource(R.string.jc_button))
                        }
                    }
                    com.fenceestimator.app.ui.chat.ChatButton(currentJob.syncId) { onOpenChat(currentJob.syncId) }
                }
            )
        },
        // THE FOUR THINGS THE JOB IS FOR, UNDER THE THUMB.
        //
        // The same four actions, the same gates and the same handlers as when
        // this strip sat above the tab row; only the place is new, and the
        // place is the point. See JobQuickActions for why the bottom, and for
        // the list of what is deliberately kept out of a bar a resting thumb
        // can reach -- nothing here deletes, cancels, takes money or signs
        // anything, and Back undoes all four.
        //
        // Send quote SCROLLS to the quote section rather than sending: the
        // send flow mints a payment link and watches the share sheet for an
        // answer, and a second copy of that started from a bar is how one
        // balance comes to have two payment links. (scrollTo also shows the
        // send choices once there; showing them sends nothing.)
        bottomBar = {
            JobQuickActions(
                canSeeMoney = session.canSeeMoney,
                onDraw = { onOpenSurvey(jobId) },
                onEstimate = { onOpenEstimate(jobId) },
                onSendQuote = { scrollTo(SECTION_SEND_QUOTE) },
                onPullSheet = { onOpenPullSheet(jobId) },
            )
        }
    ) { padding ->
      // A Column so the tab row can sit OUTSIDE the LazyColumn. Inside it, it
      // would be item zero and would scroll away, which is the one thing it
      // must not do: its whole value is being reachable at the punch list as
      // much as at the top.
      //
      // `padding` is what keeps the last card off the bar. Scaffold reports
      // the bottom bar's height in it, this Column is inset by it, and the
      // list therefore ends where the bar begins rather than running under it.
      Column(modifier = Modifier.fillMaxWidth().padding(padding)) {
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
                    val dateFmt = com.fenceestimator.app.ui.components.rememberDayText(com.fenceestimator.app.ui.components.DayText.DATE)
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
                            // The two permissions uncancel_job asks for.
                            if (session.canEditJobs && session.canSeeMoney && !session.isGuestDemo) {
                                Spacer(Modifier.height(Space.sm))
                                OutlinedButton(
                                    onClick = { uncancelAsk = true },
                                    enabled = !cancelBusy,
                                    modifier = Modifier.fillMaxWidth(),
                                    colors = ButtonDefaults.outlinedButtonColors(
                                        contentColor = MaterialTheme.colorScheme.onErrorContainer
                                    )
                                ) { Text(stringResource(R.string.jd_uncancel)) }
                                if (uncancelFailed) {
                                    Text(
                                        stringResource(R.string.jd_uncancel_failed),
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = MaterialTheme.colorScheme.onErrorContainer
                                    )
                                }
                            }
                        }
                    }
                }
            }

            customerCancelAsk?.let { asked ->
                item(key = "cancel-asked-banner") {
                    val onCard = MaterialTheme.colorScheme.onErrorContainer
                    val dateFmt = com.fenceestimator.app.ui.components.rememberDayText(com.fenceestimator.app.ui.components.DayText.DATE)
                    val day = com.fenceestimator.app.cloud.CloudTime.parseMillis(asked.askedAt)?.let { dateFmt.format(java.util.Date(it)) }.orEmpty()
                    Card(
                        modifier = Modifier.fillMaxWidth(),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)
                    ) {
                        Column(
                            modifier = Modifier.padding(Space.md),
                            verticalArrangement = Arrangement.spacedBy(Space.sm)
                        ) {
                            Text(
                                stringResource(R.string.jd_cancel_asked_title),
                                style = MaterialTheme.typography.titleMedium,
                                color = onCard
                            )
                            Text(stringResource(R.string.jd_cancel_asked_body, day), color = onCard)
                            asked.reason?.takeIf { it.isNotBlank() }?.let {
                                Text(stringResource(R.string.jd_cancel_asked_why, it), color = onCard)
                            }
                            if (!asked.phoneChecked) {
                                Text(stringResource(R.string.jd_cancel_asked_unchecked), color = onCard)
                            }
                        }
                    }
                }
            }

            if (com.fenceestimator.app.reapproval.needsReapproval(currentJob.reapprovalRequiredAt)) {
                item(key = "reapproval-banner") {
                    val dateFmt = com.fenceestimator.app.ui.components.rememberDayText(com.fenceestimator.app.ui.components.DayText.DATE)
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
                JobSectionCard(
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
                JobSectionCard(
                    title = stringResource(R.string.section_customer),
                    icon = Icons.Filled.Person,
                    summary = listOf(currentJob.customerName, currentJob.phone.takeIf { session.canSeeCustomerContact }.orEmpty())
                        .filter { it.isNotBlank() }.joinToString("  ·  "),
                    startExpanded = true
                ) {
                    CustomerFields(
                        job = currentJob,
                        editable = session.canEditJobs,
                        showContact = session.canSeeCustomerContact,
                        showNotes = showNotes,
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
            if (shows("mail")) item(key = "mail") { JobMailSection(currentJob.syncId, currentJob.email, onOpenMailThread, onWriteMail) }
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
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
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
                    // Under Survey & Draw, as on the website's job sheet
                    // ("Measure from satellite" / "View in 3D").
                    OutlinedButton(
                        onClick = { onOpen3D(jobId) },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Filled.Public, contentDescription = null)
                        Text("  " + stringResource(R.string.earth3d_open))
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
                // ONE SEND BUTTON (product plan S1). Text the link, open the
                // quote page, email it and send it later were four buttons in
                // a row on the Quote tab; they are now one, which opens them
                // all here. The code under each is unchanged. What the quote
                // has done already -- "emailed on", "waiting for signal" --
                // stays on show with the choices folded away.
                quoteOptions?.let {
                    QuoteOptionsCard(
                        it, optionJumps.filter { jump -> jump.syncId in optionIds },
                        onOpen = { jump -> optionIds[jump.syncId]?.let(onOpenOption) }
                    )
                    Spacer(Modifier.height(Space.sm))
                }
                SendQuoteToggle(open = sendOpen, onToggle = { sendOpen = !sendOpen })
                if (sendOpen) {
                Spacer(Modifier.height(Space.sm))
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(
                    onClick = {
                        scope.launch {
                            if (!mayGoWithoutMaterials(j)) return@launch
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
                                                    status = current.statusOnceQuoteSent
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
                    // With no phone on the job it opens the share sheet, so
                    // it does not say "text".
                    Icon(Icons.Filled.Sms, contentDescription = null)
                    Text("  " + stringResource(
                        if (j.phone.isBlank()) R.string.jd_send_quote_share else R.string.jd_send_quote_text
                    ))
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
                                // The company looking, not her: no reader's language recorded.
                                runCatching {
                                    context.startActivity(
                                        android.content.Intent(
                                            android.content.Intent.ACTION_VIEW,
                                            android.net.Uri.parse(
                                                com.fenceestimator.app.cloud.QuoteOutboxRules.officeQuoteUrl(url)
                                            )
                                        )
                                    )
                                }
                            }
                        }
                    },
                    modifier = Modifier.weight(1f)
                ) {
                    // Named for what it opens. It said "See in 3D", two
                    // buttons away from "View in 3D", and opened the quote.
                    Icon(Icons.Filled.Receipt, contentDescription = null)
                    Text("  " + stringResource(R.string.jd_open_quote_page))
                }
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
                    // WAITING FOR SIGNAL. The yard has no bars more often
                    // than not: the letter waits on this phone and goes on
                    // the first sync that gets through (QuoteOutbox), said by
                    // a notification either way. Offered only where waiting
                    // is the answer -- no signal now, the job not up there
                    // yet, or a send that proved it never left.
                    val outboxWaiting by app.quoteOutbox.waiting.collectAsState()
                    val queuedHere = outboxWaiting.firstOrNull { it.jobId == j.id }
                    var offerQueue by remember(j.id) { mutableStateOf(false) }
                    val mayQueue = session.signedIn && session.companyId != null &&
                        !session.email.isNullOrBlank() && j.email.isNotBlank()
                    val online by app.connectivity.online.collectAsState()
                    val justWentMsg = stringResource(R.string.quote_outbox_just_went)
                    if (sendOpen) OutlinedButton(
                        // ONE PRESS, ONE LETTER. The send asks for the quote
                        // link, mints a payment link and then mails: seconds
                        // on a weak signal with nothing moving on screen. A
                        // second press in that time sent the customer two
                        // letters with two payment links for one balance.
                        enabled = !quoteEmailBusy,
                        onClick = {
                            if (quoteEmailBusy) return@OutlinedButton
                            quoteEmailBusy = true
                            // What was on screen when he pressed, not later.
                            val waitingAtPress = queuedHere
                            scope.launch {
                                if (!mayGoWithoutMaterials(j)) return@launch
                                if (!mayGoWithoutAPhone(j.phone)) return@launch
                                // No bars: do not make him wait ten seconds
                                // for the link to fail before offering.
                                if (!online && mayQueue) {
                                    offerQueue = true
                                    return@launch
                                }
                                // A letter waiting for signal: take it back
                                // first, so it and this press never both go.
                                if (waitingAtPress != null && app.quoteOutbox.handOver(waitingAtPress)) {
                                    android.widget.Toast.makeText(
                                        context, justWentMsg.format(waitingAtPress.to), android.widget.Toast.LENGTH_LONG
                                    ).show()
                                    return@launch
                                }
                                // The same three-way answer the share button
                                // gets, so "no signal" is never blamed for a
                                // job that simply has not reached the cloud.
                                val link = quoteLinkFor(context, app, session.signedIn, j.syncId)
                                val url = (link as? QuoteLink.Ready)?.url
                                if (url == null && mayQueue && (link is QuoteLink.NotSyncedYet ||
                                        (link is QuoteLink.Failed && !app.connectivity.online.value))
                                ) {
                                    offerQueue = true
                                } else if (url == null) {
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
                                            // Sent by hand: the one waiting for
                                            // signal must not go as well.
                                            app.quoteOutbox.remove(j.id)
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
                                                        status = current.statusOnceQuoteSent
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
                                            // having gone after all. Lost the
                                            // signal on the way (nothing left):
                                            // offer to wait for it instead.
                                            if (result.neverLeft && mayQueue) offerQueue = true
                                            else android.widget.Toast.makeText(
                                                context,
                                                quoteEmailFailed + " " + result.why.take(140),
                                                android.widget.Toast.LENGTH_LONG
                                            ).show()
                                        }
                                    }
                                }
                            }.invokeOnCompletion { quoteEmailBusy = false }
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Filled.Email, contentDescription = null)
                        Text("  " + if (quoteEmailBusy) stringResource(R.string.jd_sending)
                            else stringResource(R.string.jd_send_quote_short) + " · " + stringResource(R.string.field_email))
                    }
                    if (queuedHere != null) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                stringResource(
                                    R.string.quote_outbox_waiting,
                                    queuedHere.to,
                                    remember(queuedHere.queuedAt) {
                                        java.text.SimpleDateFormat("h:mm a", java.util.Locale.US)
                                            .format(java.util.Date(queuedHere.queuedAt))
                                    }
                                ),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.weight(1f)
                            )
                            TextButton(
                                onClick = { app.quoteOutbox.remove(j.id) },
                                modifier = Modifier.heightIn(min = 48.dp)
                            ) { Text(stringResource(R.string.quote_outbox_dont_send)) }
                        }
                    }
                    if (offerQueue) {
                        AlertDialog(
                            onDismissRequest = { offerQueue = false },
                            title = { Text(stringResource(R.string.quote_outbox_offer_title)) },
                            text = { Text(stringResource(R.string.quote_outbox_offer_body, j.email.trim())) },
                            confirmButton = {
                                Button(onClick = {
                                    offerQueue = false
                                    app.quoteOutbox.add(
                                        com.fenceestimator.app.cloud.QueuedQuote(
                                            jobId = j.id,
                                            jobSyncId = j.syncId,
                                            to = j.email.trim(),
                                            subject = qeSubject.format(company),
                                            // EMPTY ON PURPOSE, as "Send it later":
                                            // no payment link waits in a queue.
                                            body = quoteEmailBody(com.fenceestimator.app.cloud.QuoteOutboxRules.LINK, ""),
                                            queuedAt = System.currentTimeMillis(),
                                            queuedBy = session.email.orEmpty(),
                                            companyId = session.companyId.orEmpty(),
                                        )
                                    )
                                    // Back already? Then it goes now.
                                    app.autoSync.requestSync()
                                }) { Text(stringResource(R.string.quote_outbox_offer_yes)) }
                            },
                            dismissButton = {
                                OutlinedButton(onClick = { offerQueue = false }) {
                                    Text(stringResource(R.string.action_cancel))
                                }
                            }
                        )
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
                        val waitingAtPress = queuedHere
                        scope.launch {
                            if (!mayGoWithoutMaterials(j)) return@launch
                            if (!mayGoWithoutAPhone(j.phone)) return@launch
                            // As Send: the waiting letter is taken back first,
                            // and one that has just gone is not queued again.
                            if (waitingAtPress != null && app.quoteOutbox.handOver(waitingAtPress)) {
                                android.widget.Toast.makeText(
                                    context, justWentMsg.format(waitingAtPress.to), android.widget.Toast.LENGTH_LONG
                                ).show()
                                return@launch
                            }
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
                                            // Queued on the server for a set time instead.
                                            scheduledOkMsg.also { app.quoteOutbox.remove(j.id) }.format(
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
                    if (sendOpen) OutlinedButton(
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
                JobSectionCard(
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
                if (shows("pricing")) item(key = "pricing") { JobSectionCard(title = stringResource(R.string.section_pricing), icon = Icons.Filled.AttachMoney) {
                    PricingFields(currentJob, session.canEditJobs, viewModel)
                    TeardownLine(currentJob, runs, viewModel) { teardownOpen = true }
                } }
                if (shows("tier")) item(key = "tier") { JobSectionCard(title = stringResource(R.string.jd_section_tier), icon = Icons.Filled.Sell) { TierFields(currentJob, pricingTiers, session.canEditJobs, viewModel) } }
            }
            if (shows(SECTION_SCHEDULE)) item(key = SECTION_SCHEDULE) {
                JobSectionCard(title = stringResource(R.string.section_schedule_crew), icon = Icons.Filled.Event) {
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
                        showNotes = showNotes,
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
                    JobSectionCard(title = stringResource(R.string.section_order_materials), icon = Icons.Filled.LocalShipping) {
                        OrderFields(currentJob, manufacturers, profile, runs, session.canEditJobs, viewModel)
                    }
                }
            }
            // Directly above HOA and permits, because they are the same kind of
            // thing: the paperwork that has to be right before anyone starts.
            if (shows(SECTION_LOCATE)) item(key = SECTION_LOCATE) { LocateSection(currentJob, viewModel) }
            if (shows(SECTION_HOA)) item(key = SECTION_HOA) { JobSectionCard(title = stringResource(R.string.section_hoa_permits), icon = Icons.Filled.Gavel) { HoaFields(currentJob, runs, profile, editable = session.canEditJobs, viewModel = viewModel) } }
            if (session.canSeeMoney) {
                if (shows("change-orders")) item(key = "change-orders") { JobSectionCard(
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
                    JobSectionCard(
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
                if (shows("expenses")) item(key = "expenses") { JobSectionCard(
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
                JobSectionCard(title = stringResource(R.string.jd_section_held_up), icon = Icons.Filled.Block) {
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
            if (shows("punch-list")) item(key = "punch-list") { JobSectionCard(
                title = stringResource(R.string.section_punch_list), icon = Icons.Filled.Checklist,
                summary = if (punchList.isEmpty()) "" else punchList.size.toString()
            ) { PunchListSection(punchList, session.canDelete, !session.isGuestDemo, viewModel) } }
            if (shows("photos")) item(key = "photos") {
                JobSectionCard(title = stringResource(R.string.section_photos), icon = Icons.Filled.PhotoCamera) {
                    PhotosSection(photos, session.canDelete, !session.isGuestDemo, viewModel)
                    PhotosMailButton(
                        photos = photos,
                        customerEmail = currentJob.email,
                        jobSyncId = currentJob.syncId,
                        businessName = profile.businessName,
                        seesContact = session.canSeeCustomerContact,
                        guestDemo = session.isGuestDemo,
                        certificateOffered = com.fenceestimator.app.estimate.WarrantyCertificate.offered(currentJob, profile),
                        onWrite = onMailPhotos
                    )
                    if (documents.worthShowing) {
                        Text(stringResource(R.string.job_documents_title), style = MaterialTheme.typography.titleMedium)
                        JobDocumentsList(documents)
                    }
                }
            }
            if (shows("review")) item(key = "review") { JobSectionCard(title = stringResource(R.string.section_review), icon = Icons.Filled.StarRate) { ReviewRequestFields(currentJob, profile, viewModel) } }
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
                    JobSectionCard(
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
                                Box {
                                    OutlinedButton(
                                        onClick = { cancelCodeOpen = true },
                                        modifier = Modifier.fillMaxWidth(),
                                    ) {
                                        Text(stringResource(
                                            com.fenceestimator.app.cloud.CancellationApi.CODES
                                                .firstOrNull { it.first == cancelCode }?.second ?: R.string.jd_cancel_why_pick
                                        ))
                                    }
                                    DropdownMenu(expanded = cancelCodeOpen, onDismissRequest = { cancelCodeOpen = false }) {
                                        com.fenceestimator.app.cloud.CancellationApi.CODES.forEach { (code, words) ->
                                            DropdownMenuItem(
                                                text = { Text(stringResource(words)) },
                                                onClick = { cancelCode = code; cancelCodeOpen = false },
                                            )
                                        }
                                    }
                                }
                                OutlinedTextField(
                                    value = cancelReason,
                                    onValueChange = { cancelReason = it.take(300) },
                                    label = { Text(stringResource(R.string.jd_cancel_reason)) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth(),
                                )
                                if (currentJob.email.isNotBlank()) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Checkbox(checked = cancelTell, onCheckedChange = { cancelTell = it })
                                        Text(stringResource(R.string.jd_cancel_tell), style = MaterialTheme.typography.bodyMedium)
                                    }
                                }
                                Spacer(Modifier.height(Space.sm))
                                Button(
                                    onClick = { cancelAsk = true },
                                    // A reason first, as in the office: Reports counts them.
                                    enabled = !cancelBusy && cancelCode.isNotBlank(),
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
                                    stringResource(if (cancelNotDone) R.string.jd_cancel_not_done else R.string.jd_cancel_failed),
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

    if (uncancelAsk) {
        AlertDialog(
            onDismissRequest = { uncancelAsk = false },
            title = { Text(stringResource(R.string.jd_uncancel)) },
            text = {
                val booked = currentJob.scheduledDate?.let {
                    java.text.DateFormat.getDateInstance(java.text.DateFormat.MEDIUM).format(java.util.Date(it))
                }
                Text(
                    stringResource(R.string.jd_uncancel_ask_body) +
                        if (booked == null) "" else " " + stringResource(R.string.jd_uncancel_ask_day, booked)
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        uncancelAsk = false
                        scope.launch {
                            cancelBusy = true
                            uncancelFailed = false
                            val done = com.fenceestimator.app.cloud.CancellationApi.uncancel(currentJob.syncId)
                            cancelBusy = false
                            // The banner goes when the pull brings the answer home.
                            if (done is com.fenceestimator.app.cloud.CancellationApi.CancelResult.Ok) {
                                cancelTerms = null
                                app.autoSync.requestSync()
                            } else {
                                uncancelFailed = true
                            }
                        }
                    }
                ) { Text(stringResource(R.string.jd_uncancel)) }
            },
            dismissButton = {
                OutlinedButton(onClick = { uncancelAsk = false }) {
                    Text(stringResource(R.string.action_cancel))
                }
            }
        )
    }

    if (cancelAsk) {
        val cancelCompanyId = session.companyId
        val letter = cancelTerms.let { it as? com.fenceestimator.app.cloud.CancellationApi.TermsResult.Ok }
            ?.takeIf { cancelTell && currentJob.email.isNotBlank() }
            ?.let { cancelLetter(currentJob, profile.businessName, profile.phone, it.terms) }
        val letterFailed = stringResource(R.string.jd_cancel_tell_failed)
        val letterSent = stringResource(R.string.jd_cancel_tell_sent)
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
                                code = cancelCode,
                                reason = cancelReason,
                            )
                            // Only after the cancellation is on record, and once.
                            if (letter != null && done is com.fenceestimator.app.cloud.CancellationApi.CancelResult.Ok) {
                                val sent = com.fenceestimator.app.cloud.QuoteEmailApi.send(
                                    jobSyncId = currentJob.syncId,
                                    to = currentJob.email,
                                    subject = letter.first,
                                    body = letter.second,
                                )
                                android.widget.Toast.makeText(
                                    context,
                                    when (sent) {
                                        is com.fenceestimator.app.cloud.QuoteEmailApi.Result.Sent -> letterSent
                                        is com.fenceestimator.app.cloud.QuoteEmailApi.Result.Failed -> "$letterFailed ${sent.why}"
                                    },
                                    android.widget.Toast.LENGTH_LONG
                                ).show()
                            }
                            cancelBusy = false
                            /* The write went to the SERVER, because the phone
                               never pushes these columns. A sync is what
                               brings it home, so the banner appears from the
                               pull rather than from a local guess that would
                               be wrong if the write had been refused. */
                            if (done is com.fenceestimator.app.cloud.CancellationApi.CancelResult.Ok) {
                                app.autoSync.requestSync()
                            } else {
                                // Only the answer may be lost: the pull shows which.
                                app.autoSync.requestSync()
                                cancelNotDone = true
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

    if (teardownOpen && session.canSeeMoney) {
        val totals by viewModel.contractTotal.collectAsState()
        TeardownDialog(currentJob, runs, totals, session.canEditJobs, viewModel::update) { teardownOpen = false }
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

    // The reminder that follows finishing a job: the photos card's own picker,
    // opened once from here because that card may be scrolled out of the list.
    val remindPhotosMail by viewModel.remindPhotosMail.collectAsState()
    PhotosMailReminder(
        remind = remindPhotosMail,
        photos = photos,
        customerEmail = currentJob.email,
        jobSyncId = currentJob.syncId,
        businessName = profile.businessName,
        seesContact = session.canSeeCustomerContact,
        guestDemo = session.isGuestDemo,
        certificateOffered = com.fenceestimator.app.estimate.WarrantyCertificate.offered(currentJob, profile),
        onDone = { viewModel.photosMailReminded() },
        onWrite = onMailPhotos
    )

    // The question mayGoWithoutMaterials asks, in the words the estimate uses.
    noMaterialsAsk?.let { ask ->
        AlertDialog(
            onDismissRequest = { noMaterialsAsk = null; ask.complete(false) },
            title = { Text(stringResource(R.string.presend_title)) },
            text = { Text(stringResource(R.string.warn_no_materials)) },
            confirmButton = {
                Button(onClick = { noMaterialsAsk = null; ask.complete(true) }) {
                    Text(stringResource(R.string.contract_legal_gap_send))
                }
            },
            dismissButton = {
                OutlinedButton(onClick = { noMaterialsAsk = null; ask.complete(false) }) {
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
    if (first.isFailure) return QuoteLink.Failed(failureReason(first.exceptionOrNull()).resolve(context))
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
        if (again.isFailure) return QuoteLink.Failed(failureReason(again.exceptionOrNull()).resolve(context))
        again.getOrNull()?.takeIf { it.isNotBlank() }?.let {
            return QuoteLink.Ready("https://fenceflowapp.com/quote.html?t=" + it)
        }
    }
    return QuoteLink.NotSyncedYet
}

/**
 * Stamps quote_sent_at and status the way the office already does --
 * wizMarkSent() and markSentUnlessAgreed() in website/dashboard.html -- keeping
 * whatever send time is already on the job rather than pushing it forward on a
 * resend. The status is a second write with its conditions in the database:
 * sending the link again to a customer who has agreed used to put a sold job
 * back to Quote Sent, and this phone may not have heard about the yes yet. A direct write, not the ordinary row push: JobSync.kt's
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
internal suspend fun markQuoteSent(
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
        SupabaseModule.client.postgrest.from("jobs").update(QuoteStatusPatch()) {
            filter {
                eq("sync_id", syncId)
                isIn("status", listOf("DRAFT", "DECLINED"))
                exact("quote_approved_at", null)
                exact("signed_at", null)
                exact("cancelled_at", null)
            }
        }
    }.onFailure { e ->
        if (e is kotlinx.coroutines.CancellationException) throw e
        CrashReporter.report(context, "quote-sent-stamp", e)
    }.isSuccess
    return if (wrote) sentAt else null
}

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
 * The letter that tells the customer the job is cancelled: subject and body.
 * The same lines as the office's (website/js/lib/cancel-email.mjs), with the
 * server's own figures. A line with nothing in it is left out.
 */
@Composable
private fun cancelLetter(
    job: com.fenceestimator.app.data.Job,
    company: String,
    phone: String,
    terms: com.fenceestimator.app.cloud.CancellationApi.Terms,
): Pair<String, String> {
    val money = java.text.NumberFormat.getCurrencyInstance(java.util.Locale.US)
    val today = java.text.DateFormat.getDateInstance(java.text.DateFormat.MEDIUM).format(java.util.Date())
    val figures = listOf(
        R.string.cancel_email_paid to terms.paid,
        R.string.cancel_email_kept to terms.retained,
        R.string.cancel_email_refund to terms.refundDue,
        R.string.cancel_email_owed to (terms.retained - terms.paid),
    ).filter { it.second > 0.005 }.map { stringResource(it.first, money.format(it.second)) }
    val body = listOf(
        if (job.customerName.isBlank()) stringResource(R.string.quote_email_hello_blank)
        else stringResource(R.string.quote_email_hello, job.customerName),
        "",
        if (job.address.isBlank()) stringResource(R.string.cancel_email_intro_no_address, today)
        else stringResource(R.string.cancel_email_intro, job.address, today),
        "",
    ) + (if (figures.isEmpty()) emptyList() else figures + "") + listOf(
        stringResource(R.string.cancel_email_back),
        "",
        if (phone.isBlank()) stringResource(R.string.quote_email_questions_no_phone)
        else stringResource(R.string.quote_email_questions, company, phone),
        "",
        company,
    )
    return stringResource(R.string.cancel_email_subject, company) to body.joinToString("\n")
}
