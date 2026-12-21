package com.fenceestimator.app.ui.jobs

import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.sp
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.FormatListBulleted
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Close
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.Handyman
import androidx.compose.material.icons.filled.ManageAccounts
import androidx.compose.material.icons.filled.LockOpen
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.ViewKanban
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.rememberCoroutineScope
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.fenceestimator.app.R
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import com.fenceestimator.app.data.PaymentStatus
import com.fenceestimator.app.data.crewSeesPhone
import com.fenceestimator.app.data.isWon
import com.fenceestimator.app.ui.components.GenericViewModelFactory
import com.fenceestimator.app.ui.components.Money
import com.fenceestimator.app.ui.theme.Space
import com.fenceestimator.app.ui.nav.JobsBottomNav
import com.fenceestimator.app.ui.nav.JobsMoreEntry
import com.fenceestimator.app.ui.nav.JobsTab
import com.fenceestimator.app.ui.components.currentApp
import com.fenceestimator.app.ui.components.label
import com.fenceestimator.app.cloud.UnsyncedReason
import com.fenceestimator.app.cloud.JobsEmpty
import com.fenceestimator.app.cloud.LOGIN_UNSURE_GRACE_MS
import com.fenceestimator.app.cloud.LoginHealth
import com.fenceestimator.app.cloud.LoginNotice
import com.fenceestimator.app.cloud.jobsEmptyKind
import com.fenceestimator.app.cloud.loginNotice
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.lifecycle.viewmodel.compose.viewModel
import java.text.NumberFormat
import java.util.Calendar

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun JobsListScreen(
    /** The team chat and the job chats, from the one button in the top bar. */
    onOpenChats: () -> Unit,
    onOpenMail: () -> Unit,
    onOpenJob: (Long) -> Unit,
    onOpenCatalog: () -> Unit,
    onOpenSettings: () -> Unit,
    onOpenCustomers: () -> Unit,
    onOpenSchedule: () -> Unit,
    onOpenReports: () -> Unit,
    onOpenPipeline: () -> Unit,
    onOpenTimeApproval: () -> Unit,
    /**
     * Straight to Account & Team, not via Settings. It is one tap from the
     * sync card, and a signed-out phone should not have to find its way
     * through a menu to the one screen that fixes its problem.
     */
    onOpenAccount: () -> Unit,
    /** "Other jobs -- request access", for a crew member the server shows only their own jobs. */
    onOpenRequestAccess: () -> Unit,
    /** The waiting access requests, for someone who answers them. */
    onOpenAccessRequests: () -> Unit,
    /**
     * A job kept on this phone after its person was taken off it opens on the
     * crew screen, not the office one: that is where a running shift is
     * clocked out, and nothing on it pretends the job can still be edited.
     */
    onOpenCrewJob: (Long) -> Unit,
    /**
     * Deleted items, from the jobs menu. It was reachable only as a button at
     * the foot of the Account card, and the owner could not find it -- a
     * deleted JOB is looked for on the jobs screen. Defaulted so a caller that
     * does not wire it simply shows no entry rather than failing to build.
     */
    onOpenTrash: (() -> Unit)? = null,
    /**
     * Crew & Employees, from the setup list's crew step and from More. Null:
     * that step offers only "It's just me", and More has no Crew row.
     */
    onOpenCrew: (() -> Unit)? = null,
    /** Who Can Do What, from More. Null: no row. */
    onOpenAccess: (() -> Unit)? = null,
    /**
     * A job's drawing, on one side (Quick price's "Draw it properly"). Null:
     * that button opens the job instead.
     */
    onOpenDrawing: ((jobId: Long, runId: Long?) -> Unit)? = null
) {
    val app = currentApp()
    val viewModel: JobsViewModel = viewModel(
        factory = GenericViewModelFactory { JobsViewModel(app.repository, app.session) }
    )
    val jobs by viewModel.jobs.collectAsState()
    val heldJobs by viewModel.heldJobs.collectAsState()
    val jobScope by viewModel.jobScope.collectAsState()
    val accessRequestsWaiting by viewModel.accessRequestsWaiting.collectAsState()
    val online by app.connectivity.online.collectAsState()
    val profile by app.settingsStore.profile.collectAsState(initial = com.fenceestimator.app.data.BusinessProfile())
    val session by app.session.state.collectAsState()
    // What the phone has to say about its own sign-in. Drawn above everything
    // else and, when there is no list, in place of "No jobs yet" -- an empty
    // list used to mean signed out, no signal and could not find out all at
    // once, and showed nothing about any of them.
    val notice = rememberLoginNotice()
    val ent = com.fenceestimator.app.ui.components.LocalEntitlements.current
    val pendingHours by viewModel.pendingHours.collectAsState()
    val allPayments by viewModel.allPayments.collectAsState()
    val jobTotals by viewModel.jobTotals.collectAsState()
    val pendingPlanChanges by viewModel.pendingPlanChanges.collectAsState()
    // Search and status filter for the job list below the dashboard.
    var query by rememberSaveable { mutableStateOf("") }
    var statusFilter by rememberSaveable { mutableStateOf<JobStatus?>(null) }
    val outstanding by viewModel.outstandingTotal.collectAsState()
    var pendingDelete by remember { mutableStateOf<Job?>(null) }
    var showQuickPrice by rememberSaveable { mutableStateOf(false) }
    // The setup list's facts (SetupChecklist.kt). Null until read, so the
    // list never flashes "0 of 6"; hidden starts true for the same reason.
    val catalogCount by remember { app.repository.observeCatalog().map { it.size } }
        .collectAsState(initial = null)
    val activeCrewCount by remember { app.repository.observeActiveEmployees().map { it.size } }
        .collectAsState(initial = null)
    // Not jobs.size: that list starts empty before the database answers, and
    // a company with work would see "Draw your first job" for a moment.
    val jobCount by remember { app.repository.observeJobs().map { it.size } }
        .collectAsState(initial = null)
    // `profile` above starts as the defaults (no name, prices not reviewed).
    val loadedProfile by remember {
        app.settingsStore.profile.map<com.fenceestimator.app.data.BusinessProfile, com.fenceestimator.app.data.BusinessProfile?> { it }
    }.collectAsState(initial = null)
    val setupJustMe by app.settingsStore.setupJustMe.collectAsState(initial = false)
    val setupHidden by app.settingsStore.setupListHidden.collectAsState(initial = true)

    // WHICH OF THE FOUR BOTTOM-BAR TABS IS ON SCREEN.
    //
    // Home and Jobs are the two halves this screen has always drawn one above
    // the other; More is the section that replaced the overflow menu. Schedule
    // is the one tab that navigates away, so it is never the selected tab --
    // tapping it leaves for Routes.SCHEDULE and the selection stays where it
    // was, which is what a back press returns to.
    //
    // Saveable, like the search and filter above: this screen is thrown away while
    // another one is open, and a plain remember put everybody who came back from
    // Settings on Home instead of on More, where they had been.
    var tab by rememberSaveable { mutableStateOf(JobsTab.HOME) }
    val moreGates = com.fenceestimator.app.ui.nav.JobsNavGates(
        canSeeCustomerContact = session.canSeeCustomerContact,
        canSeeMoney = session.canSeeMoney,
        pipelineEntitled = ent.pipeline,
        canEditCatalogAndSettings = session.canEditCatalogAndSettings,
        canDelete = session.canDelete,
        trashWired = onOpenTrash != null,
        canUseMail = com.fenceestimator.app.ui.mail.rememberMayUseMail(),
        canApproveHours = session.canApproveTime && ent.timeAndCrew,
        canOpenCrew = com.fenceestimator.app.ui.nav.TeamScreens.mayOpenCrew(session.canSeePay, ent.timeAndCrew) &&
            onOpenCrew != null,
        canManageAccess = com.fenceestimator.app.ui.nav.TeamScreens.mayOpenAccess(session.canManageAccess, session.signedIn) &&
            onOpenAccess != null,
    )

    // The crew's own card (see the list item below), read up here so the list
    // can ask whether it has anything to say even when no job is showing: a
    // shift sent back on a job this person has since been taken off is still
    // their pay, and with only kept jobs left the list itself is empty.
    val isCrewRole = session.role == com.fenceestimator.app.cloud.UserRole.CREW
    val crewAttentionViewModel: com.fenceestimator.app.ui.crew.CrewAttentionViewModel? =
        if (isCrewRole) viewModel(
            factory = GenericViewModelFactory {
                com.fenceestimator.app.ui.crew.CrewAttentionViewModel(
                    app.repository, app.session, com.fenceestimator.app.ui.crew.CrewAttentionAckStore(app)
                )
            }
        ) else null
    // Which jobs are this crew person's, null until read. A crew phone can
    // hold the whole company's jobs, so the Clock in shortcut and the Today
    // card ask this and never `jobs`. An `if`, not a `?.` chain, for the
    // reason spelled out above crewAttentionItems.
    val myCrewJobs: List<Job>? =
        if (crewAttentionViewModel != null) crewAttentionViewModel.mine.collectAsState().value
        else null
    // The working day less breaks, as the schedule counts a job's days.
    val todayWorkday = (loadedProfile ?: profile).let { (it.workdayHours - it.breakHoursPerDay).coerceAtLeast(1.0) }

    // LONG-PRESS SHORTCUTS ON THE APP ICON (AppShortcuts). Put on the
    // launcher for this login, in the app's language; a shortcut tapped there
    // is followed here once what it depends on is read.
    val shortcutContext = androidx.compose.ui.platform.LocalContext.current
    val shortcutKinds = com.fenceestimator.app.ui.nav.AppShortcuts.offered(
        resolved = session.resolved, guestDemo = session.isGuestDemo,
        canEditJobs = session.canEditJobs, timeAndCrew = ent.timeAndCrew
    )
    androidx.compose.runtime.LaunchedEffect(shortcutKinds, loadedProfile?.language) {
        val language = loadedProfile?.language ?: return@LaunchedEffect
        if (!session.resolved) return@LaunchedEffect
        com.fenceestimator.app.ui.nav.AppShortcuts.publish(shortcutContext.applicationContext, language, shortcutKinds)
    }
    val requestedShortcut by com.fenceestimator.app.ui.nav.AppShortcuts.requested.collectAsState()
    // Null until the database answers, unlike `jobs` (which starts empty).
    val shortcutJobs by remember { app.repository.observeJobs() }
        .collectAsState(initial = null)
    // A crew login's "today's job" is one of its own, not the company's.
    val shortcutTodayJobs = if (isCrewRole) myCrewJobs else shortcutJobs
    androidx.compose.runtime.LaunchedEffect(
        requestedShortcut, session.resolved, session.canEditJobs, ent.timeAndCrew, loadedProfile != null, shortcutTodayJobs
    ) {
        val kind = requestedShortcut ?: return@LaunchedEffect
        val step = com.fenceestimator.app.ui.nav.AppShortcuts.resolve(
            kind, resolved = session.resolved, guestDemo = session.isGuestDemo,
            canEditJobs = session.canEditJobs, timeAndCrew = ent.timeAndCrew,
            profileLoaded = loadedProfile != null, jobs = shortcutTodayJobs, now = System.currentTimeMillis(),
            workdayHours = todayWorkday
        )
        if (step == com.fenceestimator.app.ui.nav.AppShortcuts.Step.Wait) return@LaunchedEffect
        // Cleared before acting, so it is followed once.
        com.fenceestimator.app.ui.nav.AppShortcuts.requested.value = null
        when (step) {
            com.fenceestimator.app.ui.nav.AppShortcuts.Step.NewJob ->
                loadedProfile?.let { p -> viewModel.createJob(p) { id -> onOpenJob(id) } }
            is com.fenceestimator.app.ui.nav.AppShortcuts.Step.OpenCrewJob -> onOpenCrewJob(step.jobId)
            com.fenceestimator.app.ui.nav.AppShortcuts.Step.Schedule -> onOpenSchedule()
            com.fenceestimator.app.ui.nav.AppShortcuts.Step.Home,
            com.fenceestimator.app.ui.nav.AppShortcuts.Step.Wait -> tab = JobsTab.HOME
        }
    }

    // Shown once, on the first open. Covers only the things that are not
    // guessable and cost money when found out late.
    val tourScope = rememberCoroutineScope()

    // Only for somebody who has genuinely never used it.
    //
    // Keying on a flag alone made it reappear on every update: the settings
    // flow emits its defaults before DataStore has loaded, so hasSeenTour reads
    // false for a moment and the tour fires. Requiring an empty job list as
    // well means it cannot show to anybody with work in the app, whatever the
    // flag says -- and "no jobs at all" IS what a new company looks like.
    var showTour by remember(profile.hasSeenTour, jobs.isEmpty()) {
        mutableStateOf(!profile.hasSeenTour && jobs.isEmpty() && profile.updatedAt == 0L)
    }
    // Checked once per launch. Silence when this build is current, or when the
    // check simply could not run -- interrupting somebody mid-job to say the
    // update server was unreachable helps nobody.
    var pendingUpdate by remember {
        mutableStateOf<com.fenceestimator.app.cloud.AppRelease?>(null)
    }
    var updateDismissed by remember { mutableStateOf(false) }
    // Keyed on being signed in, not on Unit. Reading the release list needs a
    // session, and this screen composes before Supabase has restored one -- so
    // keying on Unit asked exactly once, too early, and got an empty answer
    // that looked identical to being up to date.
    androidx.compose.runtime.LaunchedEffect(session.signedIn, session.resolved) {
        if (session.signedIn) {
            pendingUpdate = com.fenceestimator.app.cloud.UpdateChecker.checkOnce()
        }
    }

    // Asked again whenever the app comes back to the front.
    //
    // The check ran once per launch, so the only way to find out about a new
    // version was to close the app completely and open it again -- which
    // nobody does, and which is a strange thing to have to explain to somebody
    // whose fix is sitting on the server. Coming back to the app is enough
    // now. It stays quiet once you have said Later: the dismissal holds, and
    // an update already on offer is not re-fetched.
    val updateLifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current
    androidx.compose.runtime.DisposableEffect(updateLifecycle, updateDismissed) {
        val watcher = androidx.lifecycle.LifecycleEventObserver { _, event ->
            if (event == androidx.lifecycle.Lifecycle.Event.ON_RESUME &&
                !updateDismissed && pendingUpdate == null
            ) {
                app.applicationScope.launch {
                    runCatching { com.fenceestimator.app.cloud.UpdateChecker.check() }
                        .getOrNull()?.let { pendingUpdate = it }
                }
            }
        }
        updateLifecycle.lifecycle.addObserver(watcher)
        onDispose { updateLifecycle.lifecycle.removeObserver(watcher) }
    }
    // Which jobs this person may see, asked again on the way back to the
    // front -- an assignment made while the phone was in a pocket should be
    // reflected when it comes out, not at the next sync pass. One small RPC;
    // offline it keeps the last answer (JobAccess.scope never flickers).
    androidx.compose.runtime.DisposableEffect(updateLifecycle) {
        val watcher = androidx.lifecycle.LifecycleEventObserver { _, event ->
            if (event == androidx.lifecycle.Lifecycle.Event.ON_RESUME) viewModel.refreshScope()
        }
        updateLifecycle.lifecycle.addObserver(watcher)
        onDispose { updateLifecycle.lifecycle.removeObserver(watcher) }
    }
    // Only a definite "scoped" answer changes the list; see scopedHome().
    val scoped = scopedHome(jobScope, visibleJobs = jobs.size, keptJobs = heldJobs.size)
    // THIS LINE WAS THE CRASH, and the shape of it is the lesson.
    //
    // It used to be `crewAttentionViewModel?.items?.collectAsState()?.value`.
    // collectAsState() is a composable, and a safe-call chain is NOT a
    // conditional the Compose compiler wraps in a group -- so the call simply
    // happened or did not, with nothing enclosing the slots it used. session
    // .role starts out unresolved and becomes the real role a moment after
    // this screen first composes, so isCrewRole flips, the call appears or
    // disappears, and every slot after it shifts by however many it used.
    // The next remembered composable lambda then read somebody else's slot:
    //
    //   java.lang.ClassCastException: r4.j cannot be cast to c0.a
    //   kotlin.coroutines.EmptyCoroutineContext cannot be cast to
    //   androidx.compose.runtime.internal.ComposableLambdaImpl
    //
    // EmptyCoroutineContext is collectAsState's own default argument, which it
    // stores as a remember key -- the fingerprint of this exact line. Fatal,
    // on the jobs list, seven times between 1.519 and 1.687, always within
    // seconds of opening the app.
    //
    // An `if` gets a keyed replaceable group, so the branch's slots are
    // enclosed and discarded cleanly when it flips. A composable call must
    // never hang off `?.`, `?:`, `takeIf` or any other inline chain.
    val crewAttentionItems =
        if (crewAttentionViewModel != null) crewAttentionViewModel.items.collectAsState().value
        else emptyList()
    val keptJobIds = heldJobs.map { it.id }.toSet()
    // The crew's Today card (CrewToday): today's job and its three buttons,
    // above the attention list, which then drops its own "today" row for it.
    val runningTimers by remember { app.repository.observeRunningTimers() }
        .collectAsState(initial = emptyList())
    val todayStaff by remember { app.repository.observeEmployees() }
        .collectAsState(initial = emptyList())
    val crewToday = if (isCrewRole && tab == JobsTab.HOME && myCrewJobs != null) {
        com.fenceestimator.app.ui.crew.CrewToday.card(
            // This person's jobs only, never every job on the phone.
            jobs = myCrewJobs,
            now = System.currentTimeMillis(),
            workdayHours = todayWorkday,
            guestDemo = session.isGuestDemo,
            timeAndCrew = ent.timeAndCrew,
            mayClockIn = com.fenceestimator.app.cloud.ClockInIdentity.canClockIn(
                todayStaff, com.fenceestimator.app.cloud.SupabaseModule.currentUserId(), session.email
            ),
            // Not `profile`: it starts as the defaults, which show the phone.
            crewSeesPhone = loadedProfile?.crewSeesPhone == true,
            running = runningTimers,
            employees = todayStaff,
            signedInProfileId = com.fenceestimator.app.cloud.SupabaseModule.currentUserId(),
            signedInEmail = session.email
        )
    } else null
    // An `if`, not `?.takeIf { }?.let { }`, for the reason spelled out above
    // crewAttentionItems: this block holds a rememberCoroutineScope, a
    // remember and a dialog with composable lambdas in it, so it is the
    // largest run of slots on the screen that appears and disappears -- and
    // pendingUpdate goes from null to a release a second or two after the
    // screen opens, which is exactly when the crash landed.
    val release = pendingUpdate
    if (release != null && !updateDismissed) {
        val ctx = androidx.compose.ui.platform.LocalContext.current
        val updateScope = androidx.compose.runtime.rememberCoroutineScope()
        var progress by remember {
            mutableStateOf<com.fenceestimator.app.cloud.ApkUpdater.Progress?>(null)
        }
        // Resolved here, in composable scope, because onOpenInBrowser below
        // is a plain click handler and cannot call stringResource itself.
        val noBrowserMessage = stringResource(R.string.jobpolish_no_browser)

        com.fenceestimator.app.ui.onboarding.UpdateAvailableDialog(
            release = release,
            progress = progress,
            onDownload = {
                // Downloaded here and handed to Android, rather than opening a
                // browser and leaving somebody to find the file, download it,
                // find it again and open it. Four steps, each of which people
                // give up at -- which matters most for the update that fixes
                // something about their money.
                updateScope.launch {
                    progress = com.fenceestimator.app.cloud.ApkUpdater.Progress.Downloading(0)
                    val apk = com.fenceestimator.app.cloud.ApkUpdater.download(
                        ctx, release.downloadUrl
                    ) { p -> progress = p }
                    if (apk != null) {
                        progress = com.fenceestimator.app.cloud.ApkUpdater.Progress.Installing
                        com.fenceestimator.app.cloud.ApkUpdater.install(ctx, apk)
                        // Left open on purpose. Android shows its own install
                        // prompt on top, and closing this underneath it would
                        // leave nothing to return to if they decline.
                    }
                }
            },
            onOpenInBrowser = {
                // The dialog only closes once the browser actually opened. A
                // phone with nothing registered for http(s) links used to
                // dismiss anyway, leaving no way back to the download except
                // waiting for the next app-resume check.
                val opened = runCatching {
                    ctx.startActivity(
                        android.content.Intent(
                            android.content.Intent.ACTION_VIEW,
                            android.net.Uri.parse(release.downloadUrl)
                        )
                    )
                }.isSuccess
                if (opened) {
                    updateDismissed = true
                } else {
                    android.widget.Toast.makeText(
                        ctx, noBrowserMessage, android.widget.Toast.LENGTH_LONG
                    ).show()
                }
            },
            onLater = { updateDismissed = true }
        )
    }

    if (showTour) {
        com.fenceestimator.app.ui.onboarding.FirstRunTour(
            onFinished = {
                showTour = false
                tourScope.launch { app.settingsStore.markTourSeen() }
            }
        )
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    // THE COMPANY'S LOGO, when this phone has one cached.
                    //
                    // Beside the name, not instead of it. A logo is often a
                    // mark with no words in it, and a bar that shows only that
                    // leaves a crew member with nothing to read -- and nothing
                    // at all for the many companies that have not uploaded one.
                    // The name stays; the logo is added in front of it, and
                    // takes its room out of the name's by shrinking it one more
                    // step, rather than out of the six action icons.
                    //
                    // Read from the cache, so this is a file check and never a
                    // network call on the screen the app opens on.
                    val logoContext = androidx.compose.ui.platform.LocalContext.current
                    // Keyed on the cache's own generation, not on the business
                    // name: a logo uploaded on this phone changes the folder
                    // and nothing else, and keying on the name meant the bar
                    // kept the old one until something renamed the company.
                    val logoGeneration by com.fenceestimator.app.cloud.CompanyLogo.generation
                        .collectAsState()
                    val logoFile = remember(logoGeneration) {
                        runCatching { com.fenceestimator.app.cloud.CompanyLogo.cachedFile(logoContext) }.getOrNull()
                    }
                    val logoBitmap = remember(logoFile?.absolutePath, logoFile?.length()) {
                        logoFile?.let { f ->
                            runCatching { android.graphics.BitmapFactory.decodeFile(f.absolutePath) }.getOrNull()
                        }
                    }
                    // A trading name is often longer than one word, and six
                    // action icons left almost no room for it. Two of those
                    // moved into the overflow menu below; the rest of the fix
                    // is letting a long name step down in size rather than
                    // being cut off mid-word.
                    val shownName =
                        if (profile.businessName.isBlank()) "FenceFlowApp" else profile.businessName
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (logoBitmap != null) {
                            // White behind it: a logo drawn for paper is dark
                            // on nothing, and this bar follows the phone's dark
                            // theme. Without the tile a black wordmark would be
                            // invisible here while printing perfectly.
                            androidx.compose.foundation.Image(
                                bitmap = logoBitmap.asImageBitmap(),
                                contentDescription = null,
                                contentScale = androidx.compose.ui.layout.ContentScale.Fit,
                                modifier = Modifier
                                    .heightIn(max = 28.dp)
                                    .widthIn(max = 86.dp)
                                    .background(
                                        androidx.compose.ui.graphics.Color.White,
                                        androidx.compose.foundation.shape.RoundedCornerShape(5.dp)
                                    )
                                    .padding(horizontal = 4.dp, vertical = 2.dp)
                            )
                            Spacer(Modifier.width(8.dp))
                        }
                        Text(
                            shownName,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                            fontSize = when {
                                // One step smaller throughout when a logo is
                                // sharing the bar, so a long name still fits
                                // beside it instead of being cut off.
                                shownName.length <= 16 -> if (logoBitmap != null) 19.sp else 22.sp
                                shownName.length <= 24 -> if (logoBitmap != null) 17.sp else 19.sp
                                shownName.length <= 32 -> if (logoBitmap != null) 15.sp else 17.sp
                                else -> if (logoBitmap != null) 14.sp else 15.sp
                            }
                        )
                    }
                },
                // Quiet on purpose: the dashboard's hero card is the one block
                // of colour on this screen, and a coloured bar above it made
                // two competing slabs. The name stays bold; the colour moved.
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background,
                    titleContentColor = MaterialTheme.colorScheme.onBackground,
                    actionIconContentColor = MaterialTheme.colorScheme.onBackground
                ),
                // Email and Messages, and nothing else. Both carry a count of
                // unread ones, which has to be seen from every section below.
                actions = {
                    com.fenceestimator.app.ui.mail.MailButton(onOpenMail)
                    com.fenceestimator.app.ui.chat.ChatButton(null, onOpenChats)
                },
                // NO OTHER ACTION ICONS. The five that stood here -- Schedule,
                // Customers, Pipeline, Reports and a More overflow -- are the
                // four-tab NavigationBar in `bottomBar` below, and the More
                // section it opens. They were unlabelled, five of them, and
                // every one took width off the business name this bar exists
                // to show; the comments above about a long name losing room
                // to "six action icons" describe a problem that is now gone.
            )
        },
        bottomBar = {
            // FOUR LABELLED DESTINATIONS, replacing five unlabelled icons.
            //
            // Labels, not icons alone: the five that stood in the top bar had
            // only a contentDescription, which a sighted owner never reads,
            // and "which of these means reports" was guesswork every time.
            //
            // The tab set is JobsBottomNav.tabs rather than a list written out
            // here, so JobsBottomNavTest can hold it -- and hold the More
            // section to reaching everything the old bar reached.
            NavigationBar {
                JobsBottomNav.tabs.forEach { t ->
                    val label = when (t) {
                        JobsTab.HOME -> stringResource(R.string.jobs_nav_home)
                        JobsTab.JOBS -> stringResource(R.string.jobs_nav_jobs)
                        JobsTab.SCHEDULE -> stringResource(R.string.jobs_nav_schedule)
                        JobsTab.MORE -> stringResource(R.string.jobs_nav_more)
                    }
                    NavigationBarItem(
                        selected = tab == t,
                        onClick = {
                            // A tab with a route leaves; a tab without one is
                            // a section of this screen.
                            if (t == JobsTab.SCHEDULE) onOpenSchedule() else tab = t
                        },
                        icon = {
                            Icon(
                                when (t) {
                                    JobsTab.HOME -> Icons.Filled.Home
                                    JobsTab.JOBS -> Icons.Filled.FormatListBulleted
                                    JobsTab.SCHEDULE -> Icons.Filled.CalendarMonth
                                    JobsTab.MORE -> Icons.Filled.MoreVert
                                },
                                // Null, not the label: the label is right
                                // there in the same item, and a screen reader
                                // announcing it twice is worse than once.
                                contentDescription = null
                            )
                        },
                        // One line, and the label is short enough in all three
                        // languages to need no truncating -- see
                        // strings_jobs_nav.xml and JobsBottomNavTest. No
                        // no-wrap and no shrinking font: a label that will not
                        // fit gets a shorter word instead.
                        label = { Text(label, maxLines = 1) },
                        alwaysShowLabel = true
                    )
                }
            }
        },
        floatingActionButton = {
            // Not on the More tab: nothing there makes a job.
            // Only for someone who can make a job. A crew phone's new job
            // could never reach the office -- the crew door takes updates to
            // jobs it already has, never a new one -- so the button made work
            // that lived and died on one handset.
            if (session.canEditJobs && tab != JobsTab.MORE) {
                // Long-press: Quick price, for whoever may price a job
                // (TakeoffRefresher.mayReprice's rule: sees money and edits
                // jobs). A tap is still a new job, exactly as before.
                val quick = com.fenceestimator.app.estimate.TakeoffRefresher.mayReprice(session) && loadedProfile != null
                val quickLabel = stringResource(R.string.qp_title)
                val fabPresses = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }
                val longPressMs = androidx.compose.ui.platform.LocalViewConfiguration.current.longPressTimeoutMillis
                val haptics = androidx.compose.ui.platform.LocalHapticFeedback.current
                // A press held past the long-press time opens Quick price; the
                // release that follows is then not also a new job.
                var heldForQuick by remember { mutableStateOf(false) }
                LaunchedEffect(fabPresses, quick, longPressMs) {
                    var timer: kotlinx.coroutines.Job? = null
                    fabPresses.interactions.collect { i ->
                        when (i) {
                            is androidx.compose.foundation.interaction.PressInteraction.Press -> {
                                heldForQuick = false
                                timer?.cancel()
                                if (quick) timer = launch {
                                    kotlinx.coroutines.delay(longPressMs)
                                    heldForQuick = true
                                    haptics.performHapticFeedback(androidx.compose.ui.hapticfeedback.HapticFeedbackType.LongPress)
                                    showQuickPrice = true
                                }
                            }
                            is androidx.compose.foundation.interaction.PressInteraction.Release -> timer?.cancel()
                            // No tap follows a cancelled press (the sheet took
                            // the touch): nothing left to swallow, so the next
                            // activation without a press of its own (TalkBack,
                            // a keyboard) is a new job again.
                            is androidx.compose.foundation.interaction.PressInteraction.Cancel -> {
                                timer?.cancel()
                                heldForQuick = false
                            }
                        }
                    }
                }
                FloatingActionButton(
                    onClick = {
                        if (heldForQuick) heldForQuick = false
                        else viewModel.createJob(profile) { id -> onOpenJob(id) }
                    },
                    interactionSource = fabPresses,
                    // TalkBack offers the long press as an action by name.
                    modifier = if (quick) Modifier.semantics {
                        onLongClick(label = quickLabel) { showQuickPrice = true; true }
                    } else Modifier,
                    containerColor = MaterialTheme.colorScheme.secondary,
                    contentColor = MaterialTheme.colorScheme.onSecondary
                ) {
                    Icon(Icons.Filled.Add, contentDescription = stringResource(R.string.jobs_new_job))
                }
            }
        }
    ) { padding ->
        // Pull to refresh.
        //
        // The app keeps itself current on its own -- change feed, sync passes,
        // and a re-check whenever it comes to the foreground. This is not the
        // mechanism, it is the reassurance: when a figure looks wrong, people
        // need something to pull, and being able to prove it is current is
        // worth as much as it being current.
        val scope = rememberCoroutineScope()
        var refreshing by remember { mutableStateOf(false) }
        val onRefresh: () -> Unit = {
            refreshing = true
            app.session.refresh()
            app.autoSync.requestSync()
            scope.launch {
                kotlinx.coroutines.delay(900)
                refreshing = false
            }
        }

        Column(Modifier.fillMaxSize().padding(padding)) {
        // Outside the scrolling list, so it cannot be scrolled past, and drawn
        // from state so it cannot be dismissed: see LoginNoticeBanner.
        LoginNoticeBanner(
            notice = notice,
            onSignIn = onOpenAccount,
            onTryAgain = { app.session.refresh(); app.autoSync.requestSync() },
            modifier = Modifier.padding(start = Space.screen, end = Space.screen, top = 8.dp)
        )
        if (tab == JobsTab.MORE) {
            // OUTSIDE the PullToRefreshBox and outside the empty-list branch
            // below. Inside either one, the whole section would vanish for a
            // company with no jobs yet -- and Settings is how that company
            // signs in, which is the one thing it needs most.
            JobsMoreSection(
                entries = JobsBottomNav.moreEntries(moreGates),
                onOpenCustomers = onOpenCustomers,
                onOpenHours = onOpenTimeApproval,
                onOpenCrew = onOpenCrew,
                onOpenAccess = onOpenAccess,
                onOpenPipeline = onOpenPipeline,
                onOpenReports = onOpenReports,
                onOpenCatalog = onOpenCatalog,
                onOpenSettings = onOpenSettings,
                onOpenTrash = onOpenTrash,
                onOpenMail = onOpenMail,
                modifier = Modifier.fillMaxWidth().weight(1f)
            )
        } else {
        PullToRefreshBox(
            isRefreshing = refreshing,
            onRefresh = onRefresh,
            modifier = Modifier.fillMaxWidth().weight(1f)
        ) {
        // The plain empty state only when the scope has nothing to add. A
        // scoped crew member with no jobs gets the list below instead, which
        // says why in words (not linked, none yet, on the way), keeps the
        // sync card in view so an empty list is never read as a failed sync,
        // and still offers "request access" and anything kept on the phone.
        val nothingToSay = scoped.notice == ScopedNotice.NONE && !scoped.offerRequestAccess && !scoped.showKept
        // "No jobs yet" only when nothing about the sign-in says otherwise.
        val emptyKind = jobsEmptyKind(jobs.isEmpty() && nothingToSay, notice)
        // The review-your-prices moment. The catalog and labor rates
        // arrive seeded so day one works, but seeded numbers are the
        // founding company's numbers -- and the one warning used to be
        // the last line of a skippable tour dialog. This sits where
        // the eye lands every morning and does not leave until someone
        // with the catalog permission answers it.
        // A quote with no business name on it goes out headed
        // "FenceFlowApp", because that is the PDF's fallback -- so the
        // first thing a new contractor sends a homeowner is branded
        // with the software instead of their own company. Asked for
        // here, where they already are, rather than left to be
        // discovered by a customer.
        //
        // Both now live in the setup list (SetupChecklist.kt), with the
        // same words and buttons; neither can be hidden until answered.
        // Decided HERE, above the empty branch: a new company has no jobs,
        // and the list used to sit only inside the LazyColumn that branch
        // skips, so the owner it is for never saw it (and its "first job"
        // step could never be drawn open).
        val setup = loadedProfile?.let { p ->
            com.fenceestimator.app.ui.onboarding.SetupChecklist.state(
                com.fenceestimator.app.ui.onboarding.SetupFacts(
                    businessName = p.businessName,
                    phone = p.phone,
                    email = p.email,
                    pricesReviewed = p.pricesReviewed,
                    catalogItems = catalogCount,
                    activeCrew = activeCrewCount,
                    justMe = setupJustMe,
                    jobs = jobCount,
                    seesCrew = session.canSeePay,
                )
            )
        }
        val setupShows = com.fenceestimator.app.ui.onboarding.SetupChecklist.shows(
            setup, session.canEditCatalogAndSettings, session.isGuestDemo, setupHidden
        )
        if (com.fenceestimator.app.ui.onboarding.SetupChecklist.plainEmpty(
                jobs.isEmpty(), nothingToSay, setupShows
            )
        ) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                EmptyJobsMessage(emptyKind, session.canEditJobs)
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = androidx.compose.foundation.layout.PaddingValues(Space.screen),
                verticalArrangement = Arrangement.spacedBy(Space.row)
            ) {
                // Only shown when there is something to say. A permanent "all
                // good" badge is wallpaper -- people stop seeing it, and then
                // miss the one time it says something different.
                item {
                    val sync by app.autoSync.state.collectAsState()
                    // OFFLINE_ONLY and FAILED are shown too. They were not, and
                    // that is how a phone sat disconnected from the company for
                    // hours showing stale money with nothing on screen to say
                    // so -- the one state where silence is actively misleading,
                    // because everything looks like it is working.
                    // The banner above already says a lost or unconfirmed sign-in, in
                    // bigger type; the card's "Signed out" and "this phone only" would
                    // be the same news twice.
                    val bannerCovers =
                        (notice == LoginNotice.SIGNED_OUT || notice == LoginNotice.COULD_NOT_TELL) &&
                            (sync.phase == com.fenceestimator.app.cloud.SyncPhase.SIGNED_OUT ||
                                sync.phase == com.fenceestimator.app.cloud.SyncPhase.OFFLINE_ONLY)
                    if (!bannerCovers && (sync.hasUnsyncedWork ||
                        sync.phase == com.fenceestimator.app.cloud.SyncPhase.WAITING_FOR_SIGNAL ||
                        sync.phase == com.fenceestimator.app.cloud.SyncPhase.SIGNED_OUT ||
                        (sync.phase == com.fenceestimator.app.cloud.SyncPhase.OFFLINE_ONLY &&
                            sync.sessionResolved) ||
                        sync.phase == com.fenceestimator.app.cloud.SyncPhase.FAILED)
                    ) {
                        // Tappable exactly when there is something to tap for.
                        val needsSigningIn =
                            sync.phase == com.fenceestimator.app.cloud.SyncPhase.SIGNED_OUT ||
                            sync.phase == com.fenceestimator.app.cloud.SyncPhase.OFFLINE_ONLY
                        Card(
                            Modifier
                                .fillMaxWidth()
                                .then(
                                    if (needsSigningIn) Modifier.clickable { onOpenAccount() }
                                    else Modifier
                                ),
                            colors = CardDefaults.cardColors(
                                containerColor = MaterialTheme.colorScheme.secondaryContainer
                            )
                        ) {
                            Column(Modifier.padding(12.dp)) {
                                Text(
                                    // sync.message used to be read directly here,
                                    // which is untranslated literal English for
                                    // every phase (see AutoSync.SyncState) -- it
                                    // has no Context to resolve a string resource
                                    // with, so it can only ever be English. OK
                                    // already mapped its enum to a localized
                                    // sentence below; every other phase now gets
                                    // the same treatment, reusing exactly the
                                    // resources AccountScreen's own sync card
                                    // shows for each phase so the two screens
                                    // never disagree in wording.
                                    when (sync.phase) {
                                        com.fenceestimator.app.cloud.SyncPhase.OK ->
                                            unsyncedReasonMessage(sync.unsyncedReason)
                                        com.fenceestimator.app.cloud.SyncPhase.SYNCING ->
                                            stringResource(R.string.sync_saving)
                                        com.fenceestimator.app.cloud.SyncPhase.WAITING_FOR_SIGNAL ->
                                            stringResource(R.string.acct_sync_waiting_for_signal)
                                        com.fenceestimator.app.cloud.SyncPhase.SIGNED_OUT ->
                                            stringResource(R.string.acct_sync_signed_out)
                                        com.fenceestimator.app.cloud.SyncPhase.FAILED ->
                                            stringResource(R.string.sync_failed)
                                        com.fenceestimator.app.cloud.SyncPhase.OFFLINE_ONLY ->
                                            stringResource(R.string.sync_local_only)
                                        com.fenceestimator.app.cloud.SyncPhase.IDLE ->
                                            stringResource(R.string.acct_sync_waiting)
                                    },
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSecondaryContainer
                                )
                                Text(
                                    // "It uploads on its own" is only true when
                                    // something is actually coming back. Said to
                                    // a phone whose sign-in has expired it is
                                    // simply false, and it is what kept a phone
                                    // sitting quietly for half a day having
                                    // uploaded nothing.
                                    when (sync.phase) {
                                        com.fenceestimator.app.cloud.SyncPhase.OFFLINE_ONLY ->
                                            stringResource(R.string.jobs_sync_offline_detail)
                                        com.fenceestimator.app.cloud.SyncPhase.SIGNED_OUT ->
                                            stringResource(R.string.jobs_sync_signed_out_detail)
                                        else ->
                                            stringResource(R.string.jobs_sync_reassurance)
                                    },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSecondaryContainer
                                )
                                sync.lastSyncedAt?.let { at ->
                                    // A figure with no time against it invites
                                    // the assumption that it is current. Reuses
                                    // AccountScreen's "Last saved %1$s" wording
                                    // rather than a near-duplicate "Last updated"
                                    // string of its own -- same fact, one sentence
                                    // to keep translated.
                                    Text(
                                        stringResource(
                                            R.string.acct_sync_last_saved,
                                            android.text.format.DateUtils.getRelativeTimeSpanString(at)
                                        ),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSecondaryContainer
                                    )
                                }
                            }
                        }
                    }
                }
                // A banner rather than a menu entry. Unapproved hours are money
                // standing still -- the crew are not paid and the job cost is
                // understated -- and a buried menu item is how a queue goes
                // unread for a fortnight.
                if (session.canApproveTime && ent.timeAndCrew && pendingHours.isNotEmpty()) {
                    item {
                        Card(
                            onClick = onOpenTimeApproval,
                            modifier = Modifier.fillMaxWidth(),
                            colors = CardDefaults.cardColors(
                                containerColor = MaterialTheme.colorScheme.tertiaryContainer
                            )
                        ) {
                            Column(Modifier.padding(14.dp)) {
                                Text(
                                    stringResource(R.string.time_waiting_card_title, pendingHours.size),
                                    style = MaterialTheme.typography.titleMedium,
                                    color = MaterialTheme.colorScheme.onTertiaryContainer
                                )
                                Text(
                                    stringResource(R.string.time_waiting_card_body),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onTertiaryContainer
                                )
                            }
                        }
                    }
                }
                // The setup list (decided above the empty branch).
                if (setup != null && setupShows) {
                    item {
                        // Pushed now rather than at the next settings save,
                        // or every other phone keeps asking a question the
                        // company already answered.
                        val pricesAnswered: () -> Unit = {
                            tourScope.launch {
                                app.settingsStore.markPricesReviewed()
                                runCatching {
                                    com.fenceestimator.app.cloud.SettingsSync.push(app.settingsStore)
                                }
                            }
                        }
                        com.fenceestimator.app.ui.onboarding.SetupChecklistCard(
                            state = setup,
                            actions = com.fenceestimator.app.ui.onboarding.SetupActions(
                                openSettings = onOpenSettings,
                                openCatalog = onOpenCatalog,
                                reviewPrices = { pricesAnswered(); onOpenCatalog() },
                                pricesAreRight = pricesAnswered,
                                openCrew = onOpenCrew,
                                justMe = { tourScope.launch { app.settingsStore.markSetupJustMe() } },
                                newJob = if (session.canEditJobs) {
                                    { viewModel.createJob(profile) { id -> onOpenJob(id) } }
                                } else null,
                                hide = { tourScope.launch { app.settingsStore.hideSetupList() } },
                            ),
                            modifier = Modifier.padding(horizontal = 16.dp)
                        )
                    }
                }
                // No jobs, and the list is drawn only for the setup card: the
                // same "No jobs yet" the empty branch says, under the card.
                if (jobs.isEmpty() && nothingToSay) {
                    item {
                        Box(
                            Modifier.fillMaxWidth().padding(top = 24.dp),
                            contentAlignment = Alignment.Center
                        ) {
                            EmptyJobsMessage(kind = emptyKind, canEditJobs = session.canEditJobs)
                        }
                    }
                }
                // Crew waiting on an answer, for whoever gives one. A banner
                // for the same reason as the hours above: a request sits in a
                // queue nobody opens, and the person who asked is stood in a
                // yard waiting. Zero -- no banner -- on a server without the
                // crew scope, or when the count could not be read.
                if (session.canScheduleAndAssign && accessRequestsWaiting > 0) {
                    item {
                        Card(
                            onClick = onOpenAccessRequests,
                            modifier = Modifier.fillMaxWidth(),
                            colors = CardDefaults.cardColors(
                                containerColor = MaterialTheme.colorScheme.tertiaryContainer
                            )
                        ) {
                            Column(Modifier.padding(14.dp)) {
                                Text(
                                    stringResource(R.string.jobs_access_requests_waiting, accessRequestsWaiting),
                                    style = MaterialTheme.typography.titleMedium,
                                    color = MaterialTheme.colorScheme.onTertiaryContainer
                                )
                                Text(
                                    stringResource(R.string.jobs_access_requests_waiting_body),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onTertiaryContainer
                                )
                            }
                        }
                    }
                }
                // Why a scoped crew member's list is short or empty, in words.
                // "Not linked" above all must never look like a sync that
                // failed: it is the office's to fix, and nothing on this phone
                // will change it.
                if (scoped.notice != ScopedNotice.NONE) {
                    item {
                        Card(
                            modifier = Modifier.fillMaxWidth(),
                            colors = CardDefaults.cardColors(
                                containerColor = MaterialTheme.colorScheme.secondaryContainer
                            )
                        ) {
                            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(
                                    stringResource(
                                        when (scoped.notice) {
                                            ScopedNotice.NOT_LINKED -> R.string.jobs_scope_not_linked
                                            ScopedNotice.ON_THE_WAY -> R.string.jobs_scope_on_the_way
                                            else -> R.string.jobs_scope_none_assigned
                                        }
                                    ),
                                    style = MaterialTheme.typography.titleSmall,
                                    color = MaterialTheme.colorScheme.onSecondaryContainer
                                )
                                Text(
                                    stringResource(
                                        when (scoped.notice) {
                                            ScopedNotice.NOT_LINKED -> R.string.jobs_scope_not_linked_body
                                            ScopedNotice.ON_THE_WAY -> R.string.jobs_scope_on_the_way_body
                                            else -> R.string.jobs_scope_none_assigned_body
                                        }
                                    ),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSecondaryContainer
                                )
                            }
                        }
                    }
                }
                // The crew's Today card (CrewToday), first of the crew's own cards.
                if (crewToday != null) {
                    item {
                        com.fenceestimator.app.ui.crew.CrewTodayCard(
                            card = crewToday,
                            onOpenJob = onOpenJob,
                            onOpenCrewJob = onOpenCrewJob,
                            // Asked of the crew screen, which clocks in on
                            // arrival with its own rules; nothing starts here.
                            onClockIn = { id ->
                                com.fenceestimator.app.ui.crew.CrewToday.clockInRequested.value = id
                                onOpenCrewJob(id)
                            },
                            onOpenSchedule = onOpenSchedule
                        )
                    }
                }
                // Crew's own view of "what is waiting on me" -- see
                // ui/crew/CrewAttention.kt for why this is a closed, separate
                // list rather than a filtered slice of the office dashboard
                // below. Gated on the base CREW role only: a foreman already
                // gets the fuller picture (schedule, approvals, customer
                // contact) below, and this narrower card would only bury the
                // things a foreman is actually meant to see first. Not shown
                // with no jobs and nothing to say: "all clear" under "no jobs
                // assigned to you" says nothing, and under "not linked" says
                // something false. Shown whenever it HAS something, though --
                // a shift sent back on a job this person was taken off is
                // theirs to answer, and it used to be hidden along with the
                // card whenever the list was empty.
                if (isCrewRole && (jobs.isNotEmpty() || crewAttentionItems.isNotEmpty())) {
                    item {
                        val sync by app.autoSync.state.collectAsState()
                        com.fenceestimator.app.ui.crew.CrewAttentionSection(
                            items = com.fenceestimator.app.ui.crew.CrewToday.withoutCardRow(crewAttentionItems, crewToday),
                            online = online,
                            lastSyncedAt = sync.lastSyncedAt,
                            // A kept job opens where a kept job opens (see
                            // onOpenCrewJob), not on the office screen.
                            onOpenJob = { id -> if (id in keptJobIds) onOpenCrewJob(id) else onOpenJob(id) },
                            onDismiss = { key -> crewAttentionViewModel?.dismiss(key) }
                        )
                    }
                }
                // THE HOME HALF. The dashboard is the Home tab's content; on
                // the Jobs tab the list gets the whole screen instead of
                // starting a scroll below it.
                if (tab == JobsTab.HOME && jobs.isNotEmpty()) item {
                    // Collected inside this item, not borrowed from the crew item
                    // above it -- that one is in a different scope.
                    val homeSync by app.autoSync.state.collectAsState()
                    // Asked ONCE, here, and used for both the figure and the
                    // note, so the two can never disagree about whether the
                    // local copy is complete.
                    val figuresIncomplete = com.fenceestimator.app.data.HomeFigures.incomplete(
                        signedIn = session.signedIn,
                        phase = homeSync.phase,
                        lastSyncedAt = homeSync.lastSyncedAt,
                        reason = homeSync.unsyncedReason
                    )
                    HomeDashboard(
                        ownerName = profile.ownerName,
                        allJobs = jobs,
                        jobTotals = jobTotals,
                        payments = allPayments,
                        // Only someone who can approve hours gets the count at
                        // all. It is every finished shift on the phone -- the
                        // crew member's own the moment they clock out, and every
                        // colleague's -- and it opened a queue that told crew
                        // they could not approve anything.
                        pendingHours = if (session.canApproveTime && ent.timeAndCrew) pendingHours.size else 0,
                        pendingPlanChanges = pendingPlanChanges,
                        // NULL, not the subtotal, whenever the local copy is
                        // known to be short -- the hero and the tile both draw
                        // "--" for a null. This used to pass the number AND the
                        // "not final yet" note together, so a second phone in
                        // the same company showed 8,000, then 35,000, then
                        // 80,000 against the owner's 105,000, every one of them
                        // looking like an answer. See HomeFigures.incomplete
                        // for the three states, and for why a phone working
                        // alone is deliberately not one of them.
                        // THE FIGURE IS SHOWN, WITH THE CAPTION. Blanking it
                        // was my over-correction and it made the app look
                        // broken: a full pass is long, so the phone is in
                        // SYNCING most of the time, and "--" was what the owner
                        // saw almost always. The caption below already says the
                        // figure is not final -- a warning you can read beats a
                        // blank you cannot, and the stale number is still the
                        // best answer available.
                        outstanding = outstanding,
                        figuresSettling = figuresIncomplete,
                        cards = com.fenceestimator.app.data.HomeCard.parse(profile.homeCardsCsv),
                        showMoney = session.canSeeMoney,
                        permissions = session.permissions,
                        isCrew = session.role == com.fenceestimator.app.cloud.UserRole.CREW,
                        workdayHours = (profile.workdayHours - profile.breakHoursPerDay)
                            .coerceAtLeast(1.0),
                        onOpenJob = onOpenJob,
                        onOpenSchedule = onOpenSchedule,
                        // Solo's cards still show the numbers -- they are Solo
                        // features. HomeDashboard reads the plan itself now and
                        // shows a lock instead of quietly swallowing the tap --
                        // a tile that rippled and did nothing used to read as
                        // the app being broken.
                        onOpenPipeline = onOpenPipeline,
                        onOpenReports = onOpenReports,
                        onOpenTimeApproval = onOpenTimeApproval
                    )
                }

                // The job list, searchable. A contractor with forty jobs was
                // scrolling for the one they wanted; a name, a street, a phone
                // number or a status narrows it in a keystroke.
                val filteredJobs = jobs.filter { j ->
                    (statusFilter == null || j.status == statusFilter) && jobMatchesQuery(j, query)
                }
                // THE JOBS HALF: search, status filters and the rows.
                if (tab == JobsTab.JOBS && jobs.isNotEmpty()) item {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 6.dp)) {
                        Text(
                            stringResource(R.string.home_jobs),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold
                        )
                        androidx.compose.material3.OutlinedTextField(
                            value = query,
                            onValueChange = { query = it },
                            singleLine = true,
                            placeholder = { Text(stringResource(R.string.home_search_all)) },
                            leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
                            trailingIcon = {
                                if (query.isNotBlank()) {
                                    IconButton(onClick = { query = "" }) {
                                        Icon(Icons.Filled.Close, contentDescription = null)
                                    }
                                }
                            },
                            shape = RoundedCornerShape(16.dp),
                            modifier = Modifier.fillMaxWidth()
                        )
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())
                        ) {
                            androidx.compose.material3.FilterChip(
                                selected = statusFilter == null,
                                onClick = { statusFilter = null },
                                label = { Text(stringResource(R.string.home_filter_all)) }
                            )
                            JobStatus.values().forEach { st ->
                                androidx.compose.material3.FilterChip(
                                    selected = statusFilter == st,
                                    onClick = { statusFilter = if (statusFilter == st) null else st },
                                    label = { Text(statusLabel(st)) }
                                )
                            }
                        }
                        if (filteredJobs.isEmpty()) {
                            Text(
                                stringResource(R.string.home_no_matches),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(vertical = 8.dp)
                            )
                        }
                    }
                }
                items(
                    if (tab == JobsTab.JOBS) filteredJobs else emptyList(),
                    key = { it.id }
                ) { job ->
                    JobRow(
                        customerName = job.customerName.ifBlank { stringResource(R.string.home_untitled_job) },
                        address = job.address,
                        status = job.status,
                        // No price without SEE_MONEY. A crew phone's copy of
                        // the job has had its money scrubbed to defaults, so
                        // this was a made-up figure as well as a forbidden one.
                        trailingText = if (session.canSeeMoney) Money.short(jobTotals[job.id] ?: 0.0) else "",
                        onClick = { onOpenJob(job.id) },
                        showStatusPill = true,
                        action = if (session.canDelete) {
                            {
                                IconButton(onClick = { pendingDelete = job }) {
                                    Icon(
                                        Icons.Filled.Delete,
                                        contentDescription = stringResource(R.string.jobpolish_delete_job),
                                        tint = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                            }
                        } else null
                    )
                }

                // The rest of the company's won work, which this person may
                // ask for. Offered only to a linked, scoped login (the only
                // one the server lets ask), and online only -- the list lives
                // on the server, so offline it says so instead of opening.
                if (scoped.offerRequestAccess) {
                    item {
                        Card(
                            onClick = onOpenRequestAccess,
                            enabled = online,
                            modifier = Modifier.fillMaxWidth().padding(top = 6.dp)
                        ) {
                            Row(
                                Modifier.padding(14.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                Icon(Icons.Filled.LockOpen, contentDescription = null)
                                Column(Modifier.weight(1f)) {
                                    Text(
                                        stringResource(R.string.jobs_other_jobs_request),
                                        style = MaterialTheme.typography.titleSmall
                                    )
                                    Text(
                                        stringResource(
                                            if (online) R.string.jobs_other_jobs_request_body
                                            else R.string.access_needs_connection
                                        ),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                Icon(
                                    Icons.Filled.ChevronRight,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }
                }

                // Jobs this phone keeps after its person was taken off them.
                // Hidden from the list, never deleted: a shift may still be
                // running on one, and anything not sent yet waits here until
                // access comes back. They open on the crew screen, where a
                // shift is clocked out.
                if (scoped.showKept) {
                    item {
                        Column(Modifier.padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                stringResource(R.string.jobs_kept_title),
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                stringResource(R.string.jobs_kept_body),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                    items(heldJobs, key = { "kept-${it.id}" }) { job ->
                        JobRow(
                            customerName = job.customerName.ifBlank { stringResource(R.string.home_untitled_job) },
                            address = job.address,
                            status = job.status,
                            trailingText = "",
                            onClick = { onOpenCrewJob(job.id) },
                            // Only the job row itself can say it holds an edit
                            // the office has not got; shifts and photos are
                            // covered by the explanation above.
                            caption = if (com.fenceestimator.app.data.jobHoldsUnpushedEdit(job))
                                stringResource(R.string.jobs_kept_unsent) else null
                        )
                    }
                }
            }
        }
        }
        } // the `if (tab == JobsTab.MORE)` above
        }
    }

    // Closed again if the right to price goes (signed out, role changed) while
    // open -- closed, not only hidden: it must not come back by itself, empty,
    // when the right returns.
    val mayQuickPrice = com.fenceestimator.app.estimate.TakeoffRefresher.mayReprice(session) && session.canEditJobs
    LaunchedEffect(mayQuickPrice) { if (!mayQuickPrice) showQuickPrice = false }
    if (showQuickPrice && mayQuickPrice) {
        loadedProfile?.let { p ->
            QuickPriceSheet(
                viewModel = viewModel,
                profile = p,
                onDismiss = { showQuickPrice = false },
                onMakeQuote = { id -> showQuickPrice = false; onOpenJob(id) },
                onDraw = { id, runId ->
                    showQuickPrice = false
                    onOpenDrawing?.invoke(id, runId) ?: onOpenJob(id)
                }
            )
        }
    }

    pendingDelete?.let { job ->
        // Counted fresh each time the dialog opens rather than once at compose
        // time -- a running clock-in is still adding hours while this sits on
        // screen. Null means the count failed and must read as "unknown", not
        // as zero: a wiped-out count reading as "nothing at risk" is exactly
        // the failure this dialog exists to prevent.
        var hoursState by remember(job.id) { mutableStateOf<Double?>(null) }
        var hoursFailed by remember(job.id) { mutableStateOf(false) }
        LaunchedEffect(job.id) {
            val result = viewModel.countRecordedHours(job.id)
            hoursFailed = result == null
            hoursState = result
        }
        AlertDialog(
            onDismissRequest = { pendingDelete = null },
            title = { Text(stringResource(R.string.jobs_delete_title)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        stringResource(
                            R.string.jl_delete_job_body,
                            job.customerName.ifBlank { stringResource(R.string.home_untitled_job) }
                        )
                    )
                    Text(
                        when {
                            hoursFailed -> stringResource(R.string.delc_hours_failed)
                            hoursState == null -> stringResource(R.string.delc_hours_checking)
                            hoursState == 0.0 -> stringResource(R.string.delc_hours_zero)
                            else -> stringResource(
                                R.string.delc_hours_present,
                                stringResource(R.string.delc_hours_value, hoursState!!)
                            )
                        },
                        style = MaterialTheme.typography.bodyMedium
                    )
                }
            },
            confirmButton = {
                // Error-tinted, matching the job's own Delete Job flow: red is
                // reserved for the one button on this screen that cannot be
                // undone, not spent on ordinary confirmations.
                Button(
                    onClick = { viewModel.deleteJob(job); pendingDelete = null },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.error,
                        contentColor = MaterialTheme.colorScheme.onError
                    )
                ) { Text(stringResource(R.string.action_delete)) }
            },
            dismissButton = {
                OutlinedButton(onClick = { pendingDelete = null }) { Text(stringResource(R.string.action_cancel)) }
            }
        )
    }
}

/**
 * The honest sentence for why work on this phone has not reached the cloud
 * yet, localized from [UnsyncedReason] directly. SyncState.message cannot do
 * this itself -- it has no Context to resolve a string resource with (see
 * AutoSync.kt) -- so the wording decision lives here, and in
 * AccountScreen's matching copy of this function.
 *
 * The combined reason reuses the two sentences it is made of, rather than
 * getting one of its own, so there is nothing new here to mistranslate.
 *
 * The null branch stays explicit rather than folding into an else, so a
 * future reason added without a sentence of its own lands on the vague-
 * but-safe catch-all instead of silently borrowing one that is wrong about
 * it -- the same shape AutoSync's own reason wording used to use.
 */
@Composable
private fun unsyncedReasonMessage(reason: UnsyncedReason?): String = when (reason) {
    UnsyncedReason.JOBS_HELD_BACK -> stringResource(R.string.sync_unsynced_jobs)
    UnsyncedReason.RECORDS_HELD_BACK -> stringResource(R.string.sync_unsynced_records)
    UnsyncedReason.RECORDS_HELD_BACK_AND_ACCESS_NOT_CONFIRMED ->
        stringResource(R.string.sync_unsynced_records) + " " + stringResource(R.string.sync_scope_not_confirmed)
    UnsyncedReason.ACCESS_NOT_CONFIRMED -> stringResource(R.string.sync_scope_not_confirmed)
    UnsyncedReason.DISPLACED_BY_ANOTHER_PHONE -> stringResource(R.string.sync_displaced_elsewhere)
    null -> stringResource(R.string.sync_unsynced_unspecified)
}

/** One wording for a job's status everywhere it is shown; see [JobStatus.label]. */
@Composable
internal fun statusLabel(status: JobStatus): String = status.label()

/**
 * What this phone is telling the person about its sign-in, ready to draw.
 *
 * Read by the jobs list and the Account screen alike, so the two can never
 * disagree about whether the phone is signed out. Everything that decides it
 * lives in the pure block of SessionManager.kt (see [loginNotice]); this only
 * gathers what it needs and keeps one clock for the one rule that depends on
 * time -- a question that got no answer is left alone for
 * [LOGIN_UNSURE_GRACE_MS] before anybody is told, so a hiccup the retry clears
 * in a few seconds does not flash a warning and vanish.
 */
@Composable
internal fun rememberLoginNotice(): LoginNotice {
    val app = currentApp()
    val session by app.session.state.collectAsState()
    val online by app.connectivity.online.collectAsState()
    val sync by app.autoSync.state.collectAsState()
    var clockMs by remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(session.login, session.loginSince) {
        val due = session.loginSince + LOGIN_UNSURE_GRACE_MS - System.currentTimeMillis()
        if (session.login == LoginHealth.COULD_NOT_TELL && due > 0) kotlinx.coroutines.delay(due + 50)
        clockMs = System.currentTimeMillis()
    }
    return loginNotice(
        health = session.login,
        // Its own word that it has no signal, or a sync pass that failed on the
        // network: either way the phone is offline, which is not a fault.
        offline = !online || sync.phase == com.fenceestimator.app.cloud.SyncPhase.WAITING_FOR_SIGNAL,
        hadAccount = session.hadAccount,
        guestDemo = session.guestDemo,
        unsureForMs = clockMs - session.loginSince
    )
}

/** The headline for each thing the phone can say about its sign-in. */
@Composable
internal fun loginNoticeTitle(notice: LoginNotice): String = when (notice) {
    LoginNotice.SIGNED_OUT -> stringResource(R.string.so_out_title)
    LoginNotice.COULD_NOT_TELL -> stringResource(R.string.so_unsure_title)
    LoginNotice.NO_SIGNAL -> stringResource(R.string.acct_sync_waiting_for_signal)
    LoginNotice.NONE -> ""
}

/** What it means and what to do, for each of them. */
@Composable
internal fun loginNoticeBody(notice: LoginNotice): String = when (notice) {
    LoginNotice.SIGNED_OUT -> stringResource(R.string.so_out_body)
    LoginNotice.COULD_NOT_TELL -> stringResource(R.string.so_unsure_body)
    LoginNotice.NO_SIGNAL -> stringResource(R.string.acct_sync_waiting_for_signal_detail)
    LoginNotice.NONE -> ""
}

/**
 * The sign-in warning, pinned above the job list where it cannot be scrolled
 * past and cannot be dismissed. It goes away only when the cause does.
 *
 * Sticky on purpose. This exists because somebody was about to drive to a job
 * believing the app was working, and a toast he scrolled past, or a card at
 * the foot of a settings screen, is exactly how he did not find out. It is
 * drawn from state rather than from an event, so reopening the app, rotating
 * the phone or coming back from another screen shows it again until it is true
 * no longer.
 *
 * Only two of the three notices are loud. [LoginNotice.NO_SIGNAL] draws nothing
 * here: this app is built to work with no signal, the work is safe, and a
 * banner that is up all day in a back yard is wallpaper -- where work is
 * waiting to upload the sync card already says so quietly, and an empty list
 * says it in its own words. [onSignIn] is for the signed-out banner and
 * [onTryAgain] for the could-not-tell one; either is null where the screen
 * already has its own way to do that.
 */
@Composable
internal fun LoginNoticeBanner(
    notice: LoginNotice,
    onSignIn: (() -> Unit)?,
    onTryAgain: (() -> Unit)?,
    modifier: Modifier = Modifier
) {
    when (notice) {
        LoginNotice.NONE, LoginNotice.NO_SIGNAL -> return
        LoginNotice.SIGNED_OUT, LoginNotice.COULD_NOT_TELL -> Unit
    }
    val signedOut = notice == LoginNotice.SIGNED_OUT
    val container =
        if (signedOut) MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.tertiaryContainer
    val content =
        if (signedOut) MaterialTheme.colorScheme.onErrorContainer else MaterialTheme.colorScheme.onTertiaryContainer
    Card(
        modifier = modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Assertive },
        colors = CardDefaults.cardColors(containerColor = container, contentColor = content)
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(
                loginNoticeTitle(notice),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = content
            )
            Text(loginNoticeBody(notice), style = MaterialTheme.typography.bodyMedium, color = content)
            if (signedOut && onSignIn != null) {
                Button(onClick = onSignIn) { Text(stringResource(R.string.action_sign_in)) }
            }
            if (!signedOut && onTryAgain != null) {
                OutlinedButton(onClick = onTryAgain) { Text(stringResource(R.string.action_retry)) }
            }
        }
    }
}

/**
 * The job list area when there is no list to show. An empty list is only ever
 * "No jobs yet" when nothing about the sign-in says otherwise: signed out, or
 * unable to find out, it means "not loaded" and says so (see [jobsEmptyKind]).
 */
@Composable
private fun EmptyJobsMessage(kind: JobsEmpty, canEditJobs: Boolean) {
    val (title, body) = when (kind) {
        JobsEmpty.SIGNED_OUT ->
            stringResource(R.string.so_empty_out_title) to stringResource(R.string.so_empty_out_body)
        JobsEmpty.COULD_NOT_LOAD ->
            stringResource(R.string.so_empty_unsure_title) to stringResource(R.string.so_empty_unsure_body)
        JobsEmpty.NO_SIGNAL ->
            stringResource(R.string.so_empty_nosignal_title) to stringResource(R.string.so_empty_nosignal_body)
        // "Tap +" only where there is a + to tap.
        JobsEmpty.ORDINARY, JobsEmpty.LIST ->
            stringResource(R.string.jobs_no_jobs) to stringResource(
                if (canEditJobs) R.string.jobs_tap_to_start else R.string.jobs_empty_office_adds
            )
    }
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier.padding(horizontal = 24.dp)
    ) {
        Text(
            title,
            style = MaterialTheme.typography.titleMedium,
            textAlign = androidx.compose.ui.text.style.TextAlign.Center
        )
        Spacer(Modifier.height(8.dp))
        Text(
            body,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = androidx.compose.ui.text.style.TextAlign.Center
        )
    }
}

/**
 * The More tab: every destination that is not one of the other three tabs.
 *
 * WHAT THIS IS REPLACING AND WHY IT IS A LIST RATHER THAN A TAB EACH.
 *
 * The jobs screen's TopAppBar carried five unlabelled icons. Four of them
 * were destinations -- Schedule, Customers, Pipeline, Reports -- and the
 * fifth, More, was not a destination at all: it opened a menu holding
 * Materials catalog, Settings and Deleted items. The brief asks for four
 * labelled tabs, and two of those four (Home and Jobs) are the halves of
 * this screen itself, so only ONE of the four destination icons could keep a
 * tab. Schedule keeps it: it is the one opened many times a day.
 *
 * The other three are not dropped, which is the failure this screen was most
 * at risk of -- the top bar is the ONLY route in the app to Customers and to
 * Deleted items, and the only unconditional route to the catalog and to
 * Settings. They are here instead, with the gate each one carried on the bar
 * unchanged, so no account gains a screen and none loses one.
 *
 * Rows with words on them, not icons: a nine-row grid of unlabelled glyphs
 * would be the same mistake one level down.
 */
@Composable
private fun JobsMoreSection(
    entries: List<JobsMoreEntry>,
    onOpenCustomers: () -> Unit,
    onOpenHours: () -> Unit,
    onOpenCrew: (() -> Unit)?,
    onOpenAccess: (() -> Unit)?,
    onOpenPipeline: () -> Unit,
    onOpenReports: () -> Unit,
    onOpenCatalog: () -> Unit,
    onOpenSettings: () -> Unit,
    onOpenTrash: (() -> Unit)?,
    onOpenMail: () -> Unit,
    modifier: Modifier = Modifier
) {
    // The five weekly screens first; the rest behind one "Less used" row
    // (product plan R2). Folded each time More opens, kept across rotation.
    val groups = JobsBottomNav.moreGroups(entries)
    var lessUsedOpen by rememberSaveable { mutableStateOf(false) }
    // Trash, Crew and Access are the optional callbacks. An entry only
    // reaches this list when it is wired (see the gates built for
    // JobsBottomNav.moreEntries), so the elvis is unreachable rather
    // than a silent no-op -- but it keeps the row from being a tap
    // that does nothing if that ever stops being true.
    fun onClickOf(entry: JobsMoreEntry): () -> Unit = when (entry) {
        JobsMoreEntry.MAIL -> onOpenMail
        JobsMoreEntry.CUSTOMERS -> onOpenCustomers
        JobsMoreEntry.HOURS -> onOpenHours
        JobsMoreEntry.CREW -> onOpenCrew ?: {}
        JobsMoreEntry.ACCESS -> onOpenAccess ?: {}
        JobsMoreEntry.PIPELINE -> onOpenPipeline
        JobsMoreEntry.REPORTS -> onOpenReports
        JobsMoreEntry.CATALOG -> onOpenCatalog
        JobsMoreEntry.SETTINGS -> onOpenSettings
        JobsMoreEntry.TRASH -> onOpenTrash ?: {}
    }
    LazyColumn(
        modifier = modifier,
        contentPadding = androidx.compose.foundation.layout.PaddingValues(Space.screen)
    ) {
        item {
            Text(
                stringResource(R.string.jobs_nav_more_heading),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.padding(bottom = 4.dp)
            )
        }
        items(groups.top, key = { it.name }) { JobsMoreRow(it, onClickOf(it)) }
        if (groups.lessUsed.isNotEmpty()) {
            // Keyed so the fold row stays put while the rows under it come and
            // go; it sits after the top five, above the less used rows.
            item(key = "less_used") {
                val state = stringResource(
                    if (lessUsedOpen) R.string.jobs_nav_less_used_shown else R.string.jobs_nav_less_used_hidden
                )
                Column {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = 48.dp)
                            .clickable { lessUsedOpen = !lessUsedOpen }
                            .semantics { stateDescription = state }
                            .padding(vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            stringResource(R.string.jobs_nav_less_used, groups.lessUsed.size),
                            style = MaterialTheme.typography.titleSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.weight(1f)
                        )
                        Icon(
                            if (lessUsedOpen) Icons.Filled.ExpandLess else Icons.Filled.ExpandMore,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    HorizontalDivider()
                }
            }
        }
        if (lessUsedOpen) items(groups.lessUsed, key = { it.name }) { JobsMoreRow(it, onClickOf(it)) }
    }
}

/** One More row: the entry's icon and words, a chevron, a divider. */
@Composable
private fun JobsMoreRow(entry: JobsMoreEntry, onClick: () -> Unit) {
    // Each row's words are the SAME resource the icon it replaces used
    // for its contentDescription, and the same one the screen it opens
    // titles itself with -- one word per thing, in one place.
    val label = when (entry) {
        JobsMoreEntry.MAIL -> stringResource(R.string.mail_title)
        JobsMoreEntry.CUSTOMERS -> stringResource(R.string.misc_customers_title)
        JobsMoreEntry.HOURS -> stringResource(R.string.time_hours_to_approve)
        JobsMoreEntry.CREW -> stringResource(R.string.emp_title)
        JobsMoreEntry.ACCESS -> stringResource(R.string.acct_who_can_do_what)
        JobsMoreEntry.PIPELINE -> stringResource(R.string.misc_pipeline_title)
        JobsMoreEntry.REPORTS -> stringResource(R.string.reports_title)
        JobsMoreEntry.CATALOG -> stringResource(R.string.jobs_materials_catalog)
        JobsMoreEntry.SETTINGS -> stringResource(R.string.jobs_settings)
        JobsMoreEntry.TRASH -> stringResource(R.string.acct_deleted_items)
    }
    val icon = when (entry) {
        JobsMoreEntry.MAIL -> Icons.Filled.Email
        JobsMoreEntry.CUSTOMERS -> Icons.Filled.People
        JobsMoreEntry.HOURS -> Icons.Filled.Schedule
        JobsMoreEntry.CREW -> Icons.Filled.Groups
        JobsMoreEntry.ACCESS -> Icons.Filled.ManageAccounts
        JobsMoreEntry.PIPELINE -> Icons.Filled.ViewKanban
        JobsMoreEntry.REPORTS -> Icons.Filled.BarChart
        JobsMoreEntry.CATALOG -> Icons.Filled.Handyman
        JobsMoreEntry.SETTINGS -> Icons.Filled.Settings
        JobsMoreEntry.TRASH -> Icons.Filled.Delete
    }
    Column {
        Row(
            Modifier
                .fillMaxWidth()
                .clickable(onClick = onClick)
                .padding(vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(icon, contentDescription = null)
            Spacer(Modifier.width(16.dp))
            Text(
                label,
                style = MaterialTheme.typography.bodyLarge,
                modifier = Modifier.weight(1f)
            )
            Icon(
                Icons.Filled.ChevronRight,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        HorizontalDivider()
    }
}
