package com.fenceestimator.app

import kotlinx.coroutines.launch
import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.ui.unit.dp
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.input.pointer.pointerInput
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.fenceestimator.app.notify.Notifications
import com.fenceestimator.app.ui.lock.IdleTimer
import com.fenceestimator.app.ui.lock.LockScreen
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
// The banners already in this file are hardcoded English. The wipe notice is
// not: this app ships in three languages, and a message explaining why
// somebody's jobs vanished is the last place to fall back to one of them.
import androidx.compose.ui.res.stringResource
import com.fenceestimator.app.cloud.GraceNotice
import com.fenceestimator.app.data.BusinessProfile
import com.fenceestimator.app.data.ThemeMode
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import androidx.navigation.NavType
import com.fenceestimator.app.ui.account.AccountScreen
import com.fenceestimator.app.ui.catalog.CatalogScreen
import com.fenceestimator.app.ui.components.WithAppLanguage
import com.fenceestimator.app.ui.crew.CrewJobScreen
import com.fenceestimator.app.ui.customers.CustomersScreen
import com.fenceestimator.app.ui.employees.EmployeesScreen
import com.fenceestimator.app.ui.estimate.EstimateScreen
import com.fenceestimator.app.ui.inventory.InventoryScreen
import com.fenceestimator.app.ui.jobs.JobDetailScreen
import com.fenceestimator.app.ui.jobs.JobsListScreen
import com.fenceestimator.app.ui.manufacturers.ManufacturersScreen
import com.fenceestimator.app.ui.nav.Routes
import com.fenceestimator.app.ui.reports.ReportsScreen
import com.fenceestimator.app.ui.runs.RunEditScreen
import com.fenceestimator.app.ui.schedule.ScheduleScreen
import com.fenceestimator.app.ui.settings.SettingsScreen
import com.fenceestimator.app.ui.survey.SurveyDrawScreen
import com.fenceestimator.app.ui.components.devBackendBadge
import com.fenceestimator.app.ui.theme.FenceEstimatorTheme
import com.fenceestimator.app.guest.GuestBanner
import com.fenceestimator.app.guest.GuestSeeder
import com.fenceestimator.app.guest.GuestSession
import com.fenceestimator.app.guest.GuestWipe
import com.fenceestimator.app.guest.WelcomeScreen

// FragmentActivity rather than ComponentActivity: BiometricPrompt requires a
// FragmentActivity to host its dialog. FragmentActivity is itself a
// ComponentActivity, so Compose and the result APIs are unaffected.
class MainActivity : FragmentActivity() {

    /** True when this launch came up without its database -- see [FenceEstimatorApp.startIfPossible]. */
    private var settling = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        Notifications.ensureChannels(this)
        // Every screen below reads the database. A process started while the
        // app was being updated can be without it; rather than crash on the
        // first screen, say what is happening and let the next launch -- a
        // fresh process -- load it. A real fault never gets here: the guard
        // rethrows anything that is not a class failing to load.
        val app = application as FenceEstimatorApp
        if (!app.startIfPossible()) {
            settling = true
            setContent {
                val profile by app.settingsStore.profile.collectAsState(initial = BusinessProfile())
                WithAppLanguage(profile.language) {
                    FenceEstimatorTheme(darkTheme = isSystemInDarkTheme()) {
                        com.fenceestimator.app.ui.onboarding.UpdateSettlingScreen(onClose = { finishAndRemoveTask() })
                    }
                }
            }
            return
        }
        if (savedInstanceState == null) noteChatToOpen(intent)
        setContent {
            // Android 13+ won't post anything without this, and silently drops
            // notifications rather than telling you -- so ask once on launch.
            val notificationPermission = rememberLauncherForActivityResult(
                ActivityResultContracts.RequestPermission()
            ) { }
            LaunchedEffect(Unit) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                    !Notifications.hasPermission(this@MainActivity)
                ) {
                    notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
            }
            val app = LocalContext.current.applicationContext as FenceEstimatorApp
            val profile by app.settingsStore.profile.collectAsState(initial = BusinessProfile())
            val appSession by app.session.state.collectAsState()
            // SessionManager has raised this since the day it was written and
            // nothing collected it: the person whose jobs vanished off the home
            // screen was never told why. See the banner below.
            val wipedForNewAccount by app.session.wipedForNewAccount.collectAsState()
            val darkTheme = when (profile.themeMode) {
                ThemeMode.LIGHT -> false
                ThemeMode.DARK -> true
                ThemeMode.SYSTEM -> isSystemInDarkTheme()
            }
            WithAppLanguage(profile.language) {
                FenceEstimatorTheme(darkTheme = darkTheme) {
                    Surface(modifier = Modifier.fillMaxSize().devBackendBadge()) {
                        // Whether a guest session is currently running, straight
                        // off the one persisted flag -- see GuestSession/GuestWipe.
                        val guestActive = com.fenceestimator.app.guest.GuestSession.isActive(profile)
                        // Null until Room has answered once. Treated as "not
                        // empty" below on purpose: judging "no real data" off a
                        // list that hasn't loaded yet would flash the welcome
                        // screen at a contractor with months of jobs, for the
                        // one frame before the query returns.
                        val jobs by app.repository.observeJobs().collectAsState(initial = null)
                        // Set the instant a choice is made on the welcome screen,
                        // so the screen doesn't hang around for the frames it
                        // takes guestActive (a DataStore-backed flow) to catch up.
                        var welcomeDismissedThisLaunch by remember { mutableStateOf(false) }
                        var seedingGuest by remember { mutableStateOf(false) }
                        // Set only when the SERVER said this device has already
                        // had its demo. A failure to ask never sets it -- see
                        // GuestTrialApi.claim.
                        var guestRefused by remember { mutableStateOf(false) }
                        var postWelcomeStartRoute by remember { mutableStateOf(Routes.JOBS) }
                        // Recomposes the countdown text once a second. profile
                        // (a DataStore flow) only changes when the flag itself is
                        // written, which is once at the start and once at the end
                        // -- nothing between those two moments would otherwise
                        // ever redraw the clock.
                        var guestNowTick by remember { mutableStateOf(System.currentTimeMillis()) }

                        // Cleans up a guest session left behind by a killed
                        // process -- the countdown may have run out while
                        // nothing was around to act on it. GuestWipe re-checks
                        // every guard itself; this call is a no-op whenever the
                        // countdown is not actually up.
                        LaunchedEffect(Unit) {
                            GuestWipe.wipeIfDue(
                                app.repository, app.settingsStore, app.session, app.dataOwnership
                            )
                        }

                        // The visible countdown, ticking once a second for as
                        // long as a guest session is running. Keys on
                        // guestActive rather than a fixed duration so
                        // backgrounding and reopening the app resumes the same
                        // loop against the same persisted start time instead of
                        // starting a fresh timer.
                        LaunchedEffect(guestActive) {
                            while (guestActive) {
                                guestNowTick = System.currentTimeMillis()
                                if (GuestWipe.wipeIfDue(
                                        app.repository, app.settingsStore, app.session, app.dataOwnership
                                    )
                                ) {
                                    welcomeDismissedThisLaunch = false
                                    break
                                }
                                kotlinx.coroutines.delay(1000)
                            }
                        }

                        // Signing in for real while the demo is still running
                        // (reachable from Settings > Account inside the demo
                        // itself) clears the sample rows AND the countdown, in
                        // that order.
                        //
                        // This used to clear the countdown alone and leave the
                        // rows, reasoning that a signed-in phone's rows must
                        // never be deleted. The rows then stopped being marked
                        // as a demo in any way the rest of the app could act
                        // on, and the phone did what it is built to do with
                        // unclaimed local work: adopted it into the company
                        // that had just signed in and pushed it to their
                        // database. The demo is also refused at the push itself
                        // (see JobSync) and again by the phone's ownership
                        // stamp (see DataOwnership), because this effect lives
                        // in a composition that a sign-in may outlive.
                        LaunchedEffect(appSession.signedIn, guestActive) {
                            if (appSession.signedIn && guestActive) {
                                GuestWipe.wipeOnSignIn(
                                    app.repository, app.settingsStore, app.dataOwnership
                                )
                            }
                        }

                        // Shown only when ALL of: nobody is signed in, no guest
                        // session is running, and this phone looks like it has
                        // never held real work -- the same "no work here yet"
                        // test JobsListScreen already trusts to decide whether
                        // to show the first-run tour (hasSeenTour false AND
                        // updatedAt == 0L, meaning settings were never even
                        // saved once), with jobs.isEmpty() added on top. A
                        // contractor who deleted every job but has otherwise
                        // touched the app even once will not see this again.
                        val showWelcome = !appSession.signedIn && !guestActive &&
                            !welcomeDismissedThisLaunch && jobs != null && jobs!!.isEmpty() &&
                            !profile.hasSeenTour && profile.updatedAt == 0L

                        if (showWelcome) {
                            WelcomeScreen(
                                seeding = seedingGuest,
                                demoRefused = guestRefused,
                                onSignIn = {
                                    postWelcomeStartRoute = Routes.ACCOUNT
                                    welcomeDismissedThisLaunch = true
                                },
                                onTryGuest = {
                                    seedingGuest = true
                                    guestRefused = false
                                    app.applicationScope.launch {
                                        // ASK FIRST. Seeding writes sample rows
                                        // and marks the phone as holding demo
                                        // data; doing that before the server
                                        // agrees leaves a refused visitor with
                                        // a phone full of samples for a demo
                                        // that never ran.
                                        val grant = com.fenceestimator.app.cloud
                                            .GuestTrialApi.claim(this@MainActivity)
                                        if (!grant.allowed) {
                                            guestRefused = true
                                            seedingGuest = false
                                            return@launch
                                        }
                                        // Stamped as demo data BEFORE the first
                                        // sample row exists. A process that
                                        // dies mid-seed then leaves a phone
                                        // marked as a demo with little or
                                        // nothing on it, which the sign-in
                                        // check handles; the other order leaves
                                        // sample jobs with nothing saying they
                                        // are samples.
                                        app.dataOwnership.onGuestDemoStarted()
                                        runCatching { GuestSeeder.seed(app.repository) }
                                        // The window the server granted, not a
                                        // constant: an offline start gets the
                                        // short demo and must count down
                                        // against that, not against the full
                                        // fifteen.
                                        app.settingsStore.startGuestSession(
                                            System.currentTimeMillis(), grant.grantedMs
                                        )
                                        postWelcomeStartRoute = Routes.JOBS
                                        welcomeDismissedThisLaunch = true
                                        seedingGuest = false
                                    }
                                }
                            )
                        } else {
                        var locked by remember { mutableStateOf(false) }
                        // Keeps the open screen while the lock is up. The lock takes the
                        // app off the screen, and without this unlocking always came back
                        // to Home, whatever had been open.
                        val behindLock = androidx.compose.runtime.saveable.rememberSaveableStateHolder()

                        // Re-check on every return to the foreground; that's when a
                        // phone left on a truck seat would have gone idle.
                        val lifecycleOwner = LocalLifecycleOwner.current
                        DisposableEffect(lifecycleOwner, profile.autoLockMinutes) {
                            val observer = LifecycleEventObserver { _, event ->
                                when (event) {
                                    Lifecycle.Event.ON_RESUME ->
                                        if (IdleTimer.isExpired(profile.autoLockMinutes)) locked = true
                                    Lifecycle.Event.ON_PAUSE -> IdleTimer.touch()
                                    else -> {}
                                }
                            }
                            lifecycleOwner.lifecycle.addObserver(observer)
                            onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
                        }

                        if (locked) {
                            LockScreen(
                                useBiometric = profile.biometricUnlockEnabled,
                                onUnlocked = { locked = false }
                            )
                        } else behindLock.SaveableStateProvider("app") {
                            // Any touch anywhere counts as activity, so the timer
                            // only fires on genuine inactivity.
                            Box(
                                Modifier.fillMaxSize().pointerInput(Unit) {
                                    awaitPointerEventScope {
                                        while (true) {
                                            awaitPointerEvent()
                                            IdleTimer.touch()
                                        }
                                    }
                                }
                            ) {
                                // Whether this company is entitled to be here.
                                //
                                // The database has judged this from the start and
                                // nothing ever asked, so access control existed on
                                // paper only. It closes ONLY on a definite answer:
                                // never being able to ask keeps the app working,
                                // because a crew locked out in a dead zone is a
                                // real cost to a paying customer, and RLS refuses
                                // a suspended company's data server-side anyway.
                                var service by remember {
                                    mutableStateOf<com.fenceestimator.app.cloud.ServiceStatus?>(null)
                                }
                                var checkedService by remember { mutableStateOf(false) }
                                var recheck by remember { mutableStateOf(0) }
                                // Whether the last attempt actually reached the
                                // server. A button that reports nothing is
                                // indistinguishable from a button that is broken.
                                var checkingService by remember { mutableStateOf(false) }
                                var couldNotCheck by remember { mutableStateOf(false) }
                                var signingOut by remember { mutableStateOf(false) }
                                // Another phone holds this login (device_still_mine
                                // said no). Its own state, not folded into
                                // `service`: it used to be disguised as the
                                // company being blocked (allowed = false), so an
                                // active company's displaced crew phone read
                                // "FenceFlowApp is paused" and was sent to billing.
                                var displaced by remember { mutableStateOf(false) }
                                // The same fact, as the background learned it.
                                //
                                // notify-device-displaced nudges this handset
                                // the instant another one claims the login,
                                // and DeviceClaimPush asks the server itself
                                // and writes ServiceGate's displaced flag when
                                // the answer is a definite no. None of that
                                // reached this screen: `displaced` above is
                                // recomputed only inside the LaunchedEffect
                                // below, keyed on a counter bumped by
                                // ON_RESUME, so a crew member with the app
                                // open carried on working on a phone that had
                                // already stopped syncing and found out when
                                // they next came back to it. Watching the flag
                                // is what makes "use this phone" stop the
                                // other phone now rather than eventually.
                                val displacedInBackground by
                                    com.fenceestimator.app.cloud.ServiceGate
                                        .displacedNow.collectAsState()
                                var reclaiming by remember { mutableStateOf(false) }
                                var reclaimFailed by remember { mutableStateOf(false) }
                                // Work the phone is holding because a wipe was
                                // refused; see HeldWorkScreen for the two ways
                                // out. Checked before the service gate because
                                // a removed crew member is usually blocked too,
                                // and the block screen's answer -- sign out --
                                // is the wrong one while this is set.
                                val heldWork by app.dataOwnership.heldWork.collectAsState()
                                // Their login was ended and they have read so: the app opens
                                // with no company, where they can join another.
                                var lookingElsewhere by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(false) }
                                // Back in (or somewhere new): the next ending is said again.
                                LaunchedEffect(appSession.companyId) {
                                    if (appSession.companyId != null) lookingElsewhere = false
                                }

                                // Re-asked whenever the app comes back to the
                                // foreground, not only when somebody signs in.
                                // Checking once at sign-in meant an app already
                                // open never learned it had been switched off --
                                // which is what was seen when suspending a
                                // company changed nothing on a running phone.
                                DisposableEffect(lifecycleOwner) {
                                    val watcher = LifecycleEventObserver { _, event ->
                                        if (event == Lifecycle.Event.ON_RESUME) recheck++
                                    }
                                    lifecycleOwner.lifecycle.addObserver(watcher)
                                    onDispose { lifecycleOwner.lifecycle.removeObserver(watcher) }
                                }

                                LaunchedEffect(appSession.signedIn, recheck) {
                                    val ctx = applicationContext
                                    // The remembered answer first, so a phone
                                    // already told 'blocked' stays blocked without
                                    // waiting for the network.
                                    service = com.fenceestimator.app.cloud.ServiceGate.remembered(ctx)
                                    if (appSession.signedIn) {
                                        checkingService = true
                                        val fresh = com.fenceestimator.app.cloud.ServiceGate
                                            .refreshWhenPossible(ctx)
                                        checkingService = false
                                        couldNotCheck = fresh == null
                                        fresh?.let { service = it }

                                        // One login, one phone at a time.
                                        //
                                        // A shared login walks straight past
                                        // the seat limit: a Crew plan buys six
                                        // logins, and six shared two ways is
                                        // twelve people paying for six. The
                                        // newest sign-in wins, so losing a
                                        // handset is survivable -- sign in on
                                        // the new one and the old one lets go.
                                        //
                                        // Only ever acted on when the server
                                        // says so definitely. Offline leaves it
                                        // alone: nobody gets thrown out of the
                                        // app on a guess in a dead spot.
                                        //
                                        // Kept apart from `service` (see
                                        // `displaced`): the server said this
                                        // company is allowed, and the screen
                                        // must say what actually happened.
                                        // Not answered offline, and then
                                        // cleared -- the same fail-open the
                                        // disguised version had, since the
                                        // remembered answer above reopened
                                        // the app on a failed check too.
                                        displaced = fresh != null &&
                                            !com.fenceestimator.app.cloud.ServiceGate.holdsLogin(ctx)
                                        // After the gate, because by then the
                                        // token is known to be live.
                                        runCatching {
                                            com.fenceestimator.app.cloud.SupabaseModule
                                                .recordAppVersion()
                                        }
                                    } else {
                                        displaced = false
                                    }
                                    checkedService = true
                                }

                                // Either the check this screen ran, or the one
                                // the push caused behind it. Only while signed
                                // in: the flow is never set for a guest or a
                                // signed-out phone, and this keeps it that way
                                // by construction rather than by trust.
                                val displacedEither =
                                    displaced || (appSession.signedIn && displacedInBackground)
                                val blocked = service?.allowed == false || displacedEither
                                if (heldWork != null) {
                                    com.fenceestimator.app.ui.onboarding.HeldWorkScreen(
                                        held = heldWork!!,
                                        removal = appSession.removal,
                                        signingOut = signingOut,
                                        onSignOutKeeping = {
                                            signingOut = true
                                            app.applicationScope.launch {
                                                // Not through DataOwnership.onSignedOut:
                                                // that is the wipe this screen exists
                                                // to refuse. The session ends, the
                                                // data and its owner stamp stay.
                                                runCatching {
                                                    app.dataOwnership.releaseHold()
                                                    com.fenceestimator.app.cloud.ServiceGate
                                                        .clear(applicationContext)
                                                    com.fenceestimator.app.cloud.SupabaseModule.signOut()
                                                }
                                                com.fenceestimator.app.cloud.SupabaseModule
                                                    .justSignedOut = true
                                                app.session.refresh()
                                                signingOut = false
                                            }
                                        },
                                        onDiscard = {
                                            app.applicationScope.launch {
                                                runCatching { app.dataOwnership.discardHeldWork() }
                                                // Resolving again runs the ownership
                                                // hooks with a clean phone, which
                                                // adopts whatever is signed in.
                                                app.session.refresh()
                                            }
                                        }
                                    )
                                } else if (appSession.signedIn && appSession.removal != null && !lookingElsewhere) {
                                    com.fenceestimator.app.ui.onboarding.LoginEndedScreen(
                                        notice = appSession.removal!!,
                                        signingOut = signingOut,
                                        onSignOut = {
                                            signingOut = true
                                            app.applicationScope.launch {
                                                runCatching {
                                                    // Not forced: work that never went up raises
                                                    // the held-work screen instead of being lost.
                                                    if (app.dataOwnership.onSignedOut()) {
                                                        com.fenceestimator.app.cloud.ServiceGate.clear(applicationContext)
                                                        com.fenceestimator.app.cloud.SupabaseModule.signOut()
                                                        com.fenceestimator.app.cloud.SupabaseModule.justSignedOut = true
                                                    }
                                                }
                                                app.session.refresh()
                                                signingOut = false
                                            }
                                        },
                                        onCheckAgain = { app.session.refresh() },
                                        onUseAnotherCompany = { lookingElsewhere = true }
                                    )
                                } else if (checkedService && blocked) {
                                    com.fenceestimator.app.ui.onboarding.ServiceBlockedScreen(
                                        status = service ?: com.fenceestimator.app.cloud.ServiceStatus(),
                                        checking = checkingService,
                                        couldNotCheck = couldNotCheck,
                                        signingOut = signingOut,
                                        // A company the server itself has paused
                                        // gets the paused screen even if the login
                                        // also moved: taking the login back would
                                        // not open anything.
                                        displaced = displacedEither && service?.allowed != false,
                                        reclaiming = reclaiming,
                                        reclaimFailed = reclaimFailed,
                                        onUseThisPhone = {
                                            reclaiming = true
                                            reclaimFailed = false
                                            app.applicationScope.launch {
                                                val claimed = com.fenceestimator.app.cloud.ServiceGate
                                                    .reclaim(applicationContext)
                                                reclaiming = false
                                                if (claimed) {
                                                    displaced = false
                                                    // Re-asked rather than assumed, so
                                                    // the gate's own answer is what
                                                    // opens the app.
                                                    recheck++
                                                } else {
                                                    reclaimFailed = true
                                                }
                                            }
                                        },
                                        onRetry = { recheck++ },
                                        onSignOut = {
                                            signingOut = true
                                            app.applicationScope.launch {
                                                runCatching {
                                                    // This phone has been evicted -- another
                                                    // handset took the login. The ordinary
                                                    // sign-out wipes the phone through
                                                    // DataOwnership; this path called signOut()
                                                    // directly and left the company's books on
                                                    // a device that may be exactly the one that
                                                    // was lost or taken. Forced -- but only
                                                    // after the screen has shown what unsynced
                                                    // work the phone holds and taken a second
                                                    // tap to confirm losing it. The gate blocks
                                                    // syncing from here, so waiting for signal
                                                    // can never get that work up; saying so and
                                                    // asking is the most the app can do.
                                                    runCatching { app.dataOwnership.onSignedOut(force = true) }
                                                    com.fenceestimator.app.cloud.ServiceGate
                                                        .clear(applicationContext)
                                                    com.fenceestimator.app.cloud.SupabaseModule.signOut()
                                                }
                                                // Remembered so the sign-in screen
                                                // can confirm what just happened,
                                                // rather than simply appearing.
                                                com.fenceestimator.app.cloud.SupabaseModule
                                                    .justSignedOut = true
                                                app.session.refresh()
                                                signingOut = false
                                            }
                                        }
                                    )
                                } else {
                                    androidx.compose.foundation.layout.Column {
                                        // WHY THE JOBS WENT. First, because it is the one
                                        // thing on this screen the person did not choose
                                        // and cannot otherwise explain.
                                        //
                                        // SessionManager.wipedForNewAccount has been set
                                        // since it was written and collected by nothing,
                                        // and acknowledgeWipe() had no callers: a flag
                                        // written for no reader. Somebody signed in, the
                                        // home screen came up empty, and the app said
                                        // nothing at all.
                                        //
                                        // WHAT IT SAYS IS BOUNDED BY WHEN IT IS RAISED.
                                        // DataOwnership.onSignedIn returns true in exactly
                                        // two cases: the previous owner was the guest demo
                                        // (sample data, never real), or it was a different
                                        // company AND repository.hasUnsyncedWork() was
                                        // false -- so the work was already in that
                                        // company's cloud. When there IS unsynced work the
                                        // wipe is REFUSED and heldWork is raised instead,
                                        // which is a different screen. So "nothing was
                                        // lost" is true by construction here, and this
                                        // must not say the opposite to sound careful:
                                        // telling someone their unsynced work is gone when
                                        // it is not is its own kind of damage.
                                        if (wipedForNewAccount) {
                                            androidx.compose.material3.Surface(
                                                color = MaterialTheme.colorScheme.secondaryContainer,
                                                modifier = Modifier.fillMaxWidth()
                                            ) {
                                                androidx.compose.foundation.layout.Row(
                                                    verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
                                                    modifier = Modifier.padding(start = 16.dp, end = 8.dp, top = 8.dp, bottom = 8.dp)
                                                ) {
                                                    Text(
                                                        stringResource(R.string.wipe_notice_body),
                                                        style = MaterialTheme.typography.bodyMedium,
                                                        color = MaterialTheme.colorScheme.onSecondaryContainer,
                                                        modifier = Modifier.weight(1f)
                                                    )
                                                    androidx.compose.material3.TextButton(
                                                        onClick = { app.session.acknowledgeWipe() }
                                                    ) { Text(stringResource(R.string.wipe_notice_dismiss)) }
                                                }
                                            }
                                        }
                                        // Always on, never dismissible, for as long as
                                        // the session runs -- the owner asked for the
                                        // countdown to be visible and honest, not a
                                        // one-time toast someone could miss.
                                        if (guestActive) {
                                            GuestBanner(
                                                remainingMs = GuestSession.remainingMs(profile, guestNowTick)
                                            )
                                        }
                                        // The trial says it is ending instead of just
                                        // ending. Day 14 used to be a lock with no
                                        // warning -- the first sign was being unable to
                                        // open the app in front of a customer. Three
                                        // days is enough to decide like a customer
                                        // rather than react like a lockout.
                                        // Copied to a local val: `service` is a
                                        // delegated (collectAsState) property, so
                                        // the compiler can't smart-cast through
                                        // `service?.x` checks below to a plain
                                        // `service.plan` read afterwards.
                                        val svc = service
                                        val daysLeft = svc?.trialDaysLeft

                                        // A CARD THAT FAILED GIVES SEVEN DAYS, AND
                                        // NOBODY WAS TOLD. ServiceStatus.graceEndsAt
                                        // has been decoded off the wire since the
                                        // field existed and read by nothing: the
                                        // owner carried on working and then one
                                        // morning the app stopped. company_allowed
                                        // admits a past_due company only while
                                        // coalesce(grace_ends_at, subscription_ends_at,
                                        // -infinity) > now(), and stripe-webhook
                                        // writes a seven-day grace_ends_at the moment
                                        // it marks a card failed -- so there is a
                                        // date, the server sends it, and until now
                                        // the only place it appeared was the Billing
                                        // tab if somebody happened to open it.
                                        //
                                        // Above the trial banners because this one is
                                        // about losing access rather than starting to
                                        // pay for it, and it is styled as the warning
                                        // it is. The rule lives in GraceNotice so it
                                        // can be tested without a screen; what it
                                        // cannot see is written down there.
                                        val graceDays = GraceNotice
                                            .daysLeft(svc?.graceEndsAt, System.currentTimeMillis())
                                        if (GraceNotice.shouldWarn(svc, System.currentTimeMillis()) &&
                                            graceDays != null
                                        ) {
                                            androidx.compose.material3.Surface(
                                                color = MaterialTheme.colorScheme.errorContainer,
                                                modifier = Modifier.fillMaxWidth()
                                            ) {
                                                Text(
                                                    stringResource(R.string.grace_notice_days, graceDays),
                                                    style = MaterialTheme.typography.bodyMedium,
                                                    color = MaterialTheme.colorScheme.onErrorContainer,
                                                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                                                )
                                            }
                                        }
                                        val trialNotice = com.fenceestimator.app.cloud.TrialNotice.of(svc)
                                        if (svc != null && daysLeft != null &&
                                            trialNotice?.kind == com.fenceestimator.app.cloud.TrialNotice.Kind.PLAN_STARTS
                                        ) {
                                            // Somebody who has already picked a plan
                                            // during their trial is not deciding
                                            // anything any more -- a card is on file
                                            // and will be charged on the day their
                                            // trial ends. "Your trial ends in N days"
                                            // reads as a threat to someone who has
                                            // already committed; what they actually
                                            // want to know is when they start being
                                            // charged, so that is what this says
                                            // instead, and it is not styled as a
                                            // warning because nothing here needs
                                            // deciding.
                                            // Mirrors showServiceBanner() in website/dashboard.html
                                            // word for word, including the one detail easy to
                                            // miss: "today" is charged TODAY, not "then" -- the
                                            // card is charged the moment the trial ends, and on
                                            // day zero that moment is today, not some later "then".
                                            val planName = svc.plan.trim()
                                            val plan = if (planName.isBlank()) stringResource(R.string.trial_your_plan)
                                                else stringResource(R.string.trial_your_plan_named,
                                                    planName.lowercase().replaceFirstChar { c -> c.uppercase() })
                                            val bannerText = when {
                                                daysLeft <= 0 -> stringResource(R.string.trial_plan_starts_today, plan)
                                                daysLeft == 1 -> stringResource(R.string.trial_plan_starts_tomorrow, plan)
                                                else -> stringResource(R.string.trial_plan_starts_in, plan, daysLeft)
                                            }
                                            androidx.compose.material3.Surface(
                                                color = MaterialTheme.colorScheme.secondaryContainer,
                                                modifier = Modifier.fillMaxWidth()
                                            ) {
                                                Text(
                                                    bannerText,
                                                    style = MaterialTheme.typography.bodyMedium,
                                                    color = MaterialTheme.colorScheme.onSecondaryContainer,
                                                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                                                )
                                            }
                                        } else if (daysLeft != null &&
                                            trialNotice?.kind == com.fenceestimator.app.cloud.TrialNotice.Kind.FREE_TIME_ENDS
                                        ) {
                                            androidx.compose.material3.Surface(
                                                color = MaterialTheme.colorScheme.errorContainer,
                                                modifier = Modifier.fillMaxWidth()
                                            ) {
                                                Text(
                                                    when {
                                                        daysLeft <= 0 -> stringResource(R.string.trial_free_month_today)
                                                        daysLeft == 1 -> stringResource(R.string.trial_free_month_tomorrow)
                                                        else -> stringResource(R.string.trial_free_month_in, daysLeft)
                                                    } + " " + stringResource(R.string.trial_free_month_pick),
                                                    style = MaterialTheme.typography.bodyMedium,
                                                    color = MaterialTheme.colorScheme.onErrorContainer,
                                                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                                                )
                                            }
                                        }
                                        androidx.compose.runtime.CompositionLocalProvider(
                                            com.fenceestimator.app.ui.components.LocalEntitlements provides
                                                com.fenceestimator.app.cloud.Entitlements.of(
                                                    service?.plan.orEmpty()
                                                )
                                        ) {
                                            // Read once per NavHost: a live one handed a new
                                            // start destination throws its whole back stack
                                            // away. It is rebuilt after the held-work, paused
                                            // and lock screens, and by then somebody the
                                            // welcome screen sent to sign in who has signed in
                                            // belongs at home, not back on the sign-in screen.
                                            val startRoute = remember {
                                                if (appSession.signedIn && appSession.companyId != null) Routes.JOBS
                                                else postWelcomeStartRoute
                                            }
                                            FenceEstimatorNavHost(startDestination = startRoute)
                                        }
                                    }
                                }
                            }
                        }
                        }
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        if (!settling) noteChatToOpen(intent)
    }

    /**
     * A tapped chat alert, or a long-press shortcut on the app icon. The nav
     * host goes there once the app is past its lock screen.
     */
    private fun noteChatToOpen(intent: android.content.Intent?) {
        // Android putting the app back from the recent apps list hands over
        // the intent the task began with: an old tap, not a new one.
        if (intent == null || !com.fenceestimator.app.ui.nav.AppShortcuts.freshTap(intent.flags)) return
        com.fenceestimator.app.cloud.CrewChat.keyOrNull(intent.getStringExtra(Notifications.EXTRA_CHAT))
            ?.let { (application as FenceEstimatorApp).crewChat.requestedChat.value = it }
        com.fenceestimator.app.ui.nav.AppShortcuts.kindOrNull(
            intent.getStringExtra(com.fenceestimator.app.ui.nav.AppShortcuts.EXTRA)
        )?.let { com.fenceestimator.app.ui.nav.AppShortcuts.requested.value = it }
        // Followed once: the same intent read again (the activity made anew
        // with no saved state) asks for nothing.
        intent.removeExtra(Notifications.EXTRA_CHAT)
        intent.removeExtra(com.fenceestimator.app.ui.nav.AppShortcuts.EXTRA)
    }

    override fun onStop() {
        super.onStop()
        // A shortcut nobody got to (the app left at its lock or sign-in screen)
        // is forgotten: it must not make a job hours later for whoever unlocks
        // the phone next. A rotation keeps it.
        if (!isChangingConfigurations) com.fenceestimator.app.ui.nav.AppShortcuts.requested.value = null
    }

    override fun onRestart() {
        super.onRestart()
        // Back on Android 12 and later, and Home or the app switcher on any
        // version, leave the "finishing an update" screen without finishing
        // it: the task goes behind, the process lives on, and opening the app
        // again brings this very screen back -- with sync, pushes and the
        // widget all still off. So coming back asks again, and a database
        // that loads now gets the real app. One that still will not load
        // leaves the screen as it was; Close (or Back, see
        // UpdateSettlingScreen) is then what gives the next launch a new
        // process.
        if (settling && (application as FenceEstimatorApp).startIfPossible()) {
            // Cleared first so onDestroy, run by recreate, does not end the
            // process it just got working.
            settling = false
            recreate()
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        // Leaving the "finishing an update" screen ends this process too, so
        // the next launch gets a new one -- the class loader that could not
        // see the database belongs to this process, and Android would
        // otherwise hand it straight back. Nothing is running to lose: a
        // settling launch starts no sync and holds no data.
        if (settling && isFinishing) android.os.Process.killProcess(android.os.Process.myPid())
    }
}

@Composable
fun FenceEstimatorNavHost(startDestination: String = Routes.JOBS) {
    val navController: NavHostController = rememberNavController()

    // Watched for the whole graph, so a screen closes the moment the person
    // loses the right to be on it rather than when they next navigate. Access
    // used to be checked only on the way in, which meant taking somebody's
    // access away did not take away what they were already looking at.
    val session by com.fenceestimator.app.ui.components.currentApp()
        .session.state.collectAsState()

    // Notes which screen is open so a crash report names it. This is the
    // route pattern ("job/{jobId}"), never the filled-in route, so no job or
    // customer id rides along into an error record.
    val backStack by navController.currentBackStackEntryAsState()
    androidx.compose.runtime.LaunchedEffect(backStack) {
        com.fenceestimator.app.cloud.CrashReporter.currentScreen =
            backStack?.destination?.route.orEmpty()
    }

    val crewChat = com.fenceestimator.app.ui.components.currentApp().crewChat
    val requestedChat by crewChat.requestedChat.collectAsState()

    NavHost(navController = navController, startDestination = startDestination) {
        composable(Routes.MAIL) {
            com.fenceestimator.app.ui.mail.MailListScreen(
                onBack = { navController.popBackStack() },
                onOpenThread = { id -> navController.navigate(Routes.mailThread(id)) },
                onOpenDraft = { id -> navController.navigate(Routes.mailWrite(draft = id)) },
                onWrite = { navController.navigate(Routes.mailWrite()) }
            )
        }
        composable(
            Routes.MAIL_THREAD,
            arguments = listOf(navArgument("threadId") { type = NavType.StringType })
        ) { entry ->
            com.fenceestimator.app.ui.mail.MailThreadScreen(
                threadId = entry.arguments?.getString("threadId").orEmpty(),
                onBack = { navController.popBackStack() },
                onAnswer = { message, kind -> navController.navigate(Routes.mailWrite(message = message, kind = kind)) },
                onOpenJob = { id -> navController.navigate(Routes.jobDetail(id)) }
            )
        }
        composable(
            Routes.MAIL_WRITE,
            arguments = listOf("draft", "message", "kind", "to", "job", "photos").map {
                navArgument(it) { type = NavType.StringType; defaultValue = "" }
            }
        ) { entry ->
            fun part(name: String) = entry.arguments?.getString(name).orEmpty()
            com.fenceestimator.app.ui.mail.MailComposeScreen(
                start = com.fenceestimator.app.ui.mail.ComposeStart(
                    draftId = part("draft"), messageId = part("message"), kind = part("kind"),
                    to = part("to"), jobSyncId = part("job"), photos = part("photos")
                ),
                onBack = { navController.popBackStack() }
            )
        }
        composable(Routes.CHATS) {
            com.fenceestimator.app.ui.chat.ChatListScreen(
                onBack = { navController.popBackStack() },
                onOpenChat = { key -> navController.navigate(Routes.chat(key)) }
            )
        }
        composable(
            Routes.CHAT,
            arguments = listOf(navArgument("chatKey") { type = NavType.StringType })
        ) { entry ->
            com.fenceestimator.app.ui.chat.ChatScreen(
                chatKey = entry.arguments?.getString("chatKey").orEmpty(),
                onBack = { navController.popBackStack() }
            )
        }
        composable(Routes.JOBS) {
            JobsListScreen(
                onOpenJob = { id -> navController.navigate(Routes.jobDetail(id)) },
                onOpenCatalog = { navController.navigate(Routes.CATALOG) },
                onOpenSettings = { navController.navigate(Routes.SETTINGS) },
                onOpenCustomers = { navController.navigate(Routes.CUSTOMERS) },
                onOpenSchedule = { navController.navigate(Routes.SCHEDULE) },
                onOpenReports = { navController.navigate(Routes.REPORTS) },
                onOpenPipeline = { navController.navigate(Routes.PIPELINE) },
                onOpenTimeApproval = { navController.navigate(Routes.TIME_APPROVAL) },
                onOpenAccount = { navController.navigate(Routes.ACCOUNT) },
                onOpenRequestAccess = { navController.navigate(Routes.REQUEST_ACCESS) },
                onOpenAccessRequests = { navController.navigate(Routes.ACCESS_REQUESTS) },
                onOpenCrewJob = { id -> navController.navigate(Routes.crewJob(id)) },
                onOpenTrash = { navController.navigate(Routes.TRASH) },
                onOpenChats = { navController.navigate(Routes.CHATS) },
                onOpenMail = { navController.navigate(Routes.MAIL) },
                onOpenCrew = { navController.navigate(Routes.EMPLOYEES) },
                onOpenAccess = { navController.navigate(Routes.ACCESS) },
                // The job under the drawing, so Back from the drawing lands on it.
                onOpenDrawing = { id, runId ->
                    navController.navigate(Routes.jobDetail(id))
                    navController.navigate(Routes.survey(id, runId))
                }
            )
        }
        // A scoped crew member asking for a job they are not on. No guard:
        // the server decides who may ask (request_job_access), and the screen
        // says so in words for anyone it refuses.
        composable(Routes.REQUEST_ACCESS) {
            com.fenceestimator.app.ui.jobs.RequestAccessScreen(onBack = { navController.popBackStack() })
        }
        // Answering those requests: SCHEDULE_AND_ASSIGN, the one permission
        // decide_job_access accepts.
        composable(Routes.ACCESS_REQUESTS) {
            com.fenceestimator.app.ui.components.AccessGuard(
                allowed = session.canScheduleAndAssign,
                permissionName = "Schedule work and assign crew",
                onLeave = { navController.popBackStack() }
            ) {
                com.fenceestimator.app.ui.jobs.AccessRequestsScreen(
                    onBack = { navController.popBackStack() },
                    onOpenJob = { id -> navController.navigate(Routes.jobDetail(id)) }
                )
            }
        }
        composable(Routes.REPORTS) {
            com.fenceestimator.app.ui.components.AccessGuard(
                allowed = session.canSeeMoney,
                permissionName = "See money",
                onLeave = { navController.popBackStack() }
            ) {
                ReportsScreen(onBack = { navController.popBackStack() })
            }
        }
        composable(Routes.PIPELINE) {
          com.fenceestimator.app.ui.components.AccessGuard(
              allowed = session.canSeeMoney,
              permissionName = "See money",
              onLeave = { navController.popBackStack() }
          ) {
            com.fenceestimator.app.ui.pipeline.PipelineScreen(
                onOpenJob = { id -> navController.navigate(Routes.jobDetail(id)) },
                onBack = { navController.popBackStack() }
            )
          }
        }
        // No AccessGuard here, deliberately. Every other guarded route refuses
        // on a company PERMISSION this phone already knows. Being a FenceFlowApp
        // platform admin is not one of those -- it is a fact about the account
        // that only the server holds -- so the screen reads it itself and
        // shows nothing until it has. The database refuses the powers either
        // way; see AdminGate.
        composable(Routes.ADMIN) {
            com.fenceestimator.app.ui.admin.AdminScreen(
                onBack = { navController.popBackStack() }
            )
        }
        composable(Routes.HELP) {
            com.fenceestimator.app.ui.help.HelpScreen(onBack = { navController.popBackStack() })
        }
        composable(Routes.FEEDBACK) {
            com.fenceestimator.app.ui.feedback.FeedbackScreen(onBack = { navController.popBackStack() })
        }
        composable(
            Routes.JOB_DETAIL,
            arguments = listOf(navArgument("jobId") { type = NavType.LongType })
        ) { backStackEntry ->
            val jobId = backStackEntry.arguments?.getLong("jobId") ?: 0L
            JobDetailScreen(
                jobId = jobId,
                onBack = { navController.popBackStack() },
                onOpenSurvey = { id -> navController.navigate(Routes.survey(id)) },
                onOpenEstimate = { id -> navController.navigate(Routes.estimate(id)) },
                onOpenRun = { runId -> navController.navigate(Routes.runEdit(runId)) },
                onOpenInventory = { id -> navController.navigate(Routes.inventory(id)) },
                onOpenCrewView = { id -> navController.navigate(Routes.crewJob(id)) },
                onOpenPullSheet = { id -> navController.navigate(Routes.pullSheet(id)) },
                onOpen3D = { id -> navController.navigate(Routes.earth3d(id)) },
                onOpenChat = { key -> navController.navigate(Routes.chat(key)) },
                onOpenMailThread = { id -> navController.navigate(Routes.mailThread(id)) },
                onWriteMail = { to, job -> navController.navigate(Routes.mailWrite(to = to, job = job)) },
                onMailPhotos = { to, job, photos -> navController.navigate(Routes.mailWrite(to = to, job = job, photos = photos)) },
                onOpenJob = { id -> navController.navigate(Routes.jobDetail(id)) },
                // In place of this one: Good to Better and back again is not a pile to walk Back through.
                onOpenOption = { id ->
                    navController.navigate(Routes.jobDetail(id)) { popUpTo(Routes.JOB_DETAIL) { inclusive = true } }
                },
                onDeleted = { navController.popBackStack(Routes.JOBS, inclusive = false) }
            )
        }
        // Looking only: the studio's Save to Job is shown, never written
        // (Earth3DStudio.parseSaved), so this needs no edit permission.
        composable(
            Routes.EARTH_3D,
            arguments = listOf(navArgument("jobId") { type = NavType.LongType })
        ) { backStackEntry ->
            val jobId = backStackEntry.arguments?.getLong("jobId") ?: 0L
            com.fenceestimator.app.ui.earth3d.Earth3DScreen(
                jobId = jobId,
                onBack = { navController.popBackStack() }
            )
        }
        // The pull sheet. Built, tested and unreachable until now: the route
        // constant and the button's three translations were here, and no
        // NavHost had ever registered it.
        composable(
            Routes.PULL_SHEET,
            arguments = listOf(navArgument("jobId") { type = NavType.LongType })
        ) { backStackEntry ->
            val jobId = backStackEntry.arguments?.getLong("jobId") ?: 0L
            com.fenceestimator.app.ui.crew.PullSheetScreen(
                jobId = jobId,
                onBack = { navController.popBackStack() }
            )
        }
        composable(
            Routes.CREW_JOB,
            arguments = listOf(navArgument("jobId") { type = NavType.LongType })
        ) { backStackEntry ->
            val jobId = backStackEntry.arguments?.getLong("jobId") ?: 0L
            CrewJobScreen(
                jobId = jobId,
                onBack = { navController.popBackStack() },
                // Crew get the read-only plan. The editable drawing is what the
                // estimate, post count and material order were built from, so a
                // stray tap on it costs real money.
                onOpenSurvey = { id -> navController.navigate(Routes.crewPlan(id)) },
                // A job kept after its person was taken off it offers the way
                // back in (Routes.REQUEST_ACCESS decides who may ask).
                onOpenRequestAccess = { navController.navigate(Routes.REQUEST_ACCESS) },
                onOpenChat = { key -> navController.navigate(Routes.chat(key)) }
            )
        }
        composable(
            Routes.CREW_PLAN,
            arguments = listOf(navArgument("jobId") { type = NavType.LongType })
        ) { backStackEntry ->
            val jobId = backStackEntry.arguments?.getLong("jobId") ?: 0L
            com.fenceestimator.app.ui.crew.CrewFencePlanScreen(
                jobId = jobId,
                onBack = { navController.popBackStack() }
            )
        }
        composable(
            Routes.RUN_EDIT,
            arguments = listOf(navArgument("runId") { type = NavType.LongType })
        ) { backStackEntry ->
            val runId = backStackEntry.arguments?.getLong("runId") ?: 0L
            RunEditScreen(
                runId = runId,
                onBack = { navController.popBackStack() },
                onDeleted = { navController.popBackStack() },
                // Carries the RUN id as well as the job id. It used to pass
                // only `currentRun.jobId`, so the drawing opened on whatever
                // run came first and the next corners the user placed were
                // appended to a side they were not looking at. See
                // Routes.SURVEY and SurveyViewModel.resolveRunSelection.
                // Parameters named apart from the `runId` val above on
                // purpose: shadowing it here would compile, and would read as
                // though the route were being handed the run it was opened
                // with rather than the run the button is on. They are the same
                // id today; naming them the same is how they stop being.
                onDrawRun = { drawJobId, drawRunId ->
                    navController.navigate(Routes.survey(drawJobId, drawRunId))
                }
            )
        }
        composable(
            Routes.SURVEY,
            arguments = listOf(
                navArgument("jobId") { type = NavType.LongType },
                // Optional, and so it MUST carry a default -- a LongType query
                // argument without one is required, and "job/7/survey" (the
                // job-only route JobDetailScreen still navigates to) would
                // then match nothing. 0 means "no run asked for".
                navArgument("runId") { type = NavType.LongType; defaultValue = 0L }
            )
        ) { backStackEntry ->
            val jobId = backStackEntry.arguments?.getLong("jobId") ?: 0L
            val openRunId = backStackEntry.arguments?.getLong("runId")?.takeIf { it > 0L }
            // The drawing is the one screen with no permission to refuse it
            // with: it is deliberately open to everyone, because crew draw on
            // it, so nothing on it ever asks the session anything. That makes
            // it the one hole the read-only demo could not be closed through
            // permissions, and it is not a small one -- the drawing is what the
            // estimate, the post count and the material order are built from.
            //
            // So a visitor gets the same read-only plan crew get when they open
            // a job, which is a real screen built for exactly this and not a
            // disabled copy of the editor.
            if (session.isGuestDemo) {
                com.fenceestimator.app.ui.crew.CrewFencePlanScreen(
                    jobId = jobId,
                    onBack = { navController.popBackStack() }
                )
            } else {
                SurveyDrawScreen(
                    jobId = jobId,
                    openRunId = openRunId,
                    onBack = { navController.popBackStack() },
                    onGoToEstimate = { id -> navController.navigate(Routes.estimate(id)) }
                )
            }
        }
        // Guarded: the survey is for everyone (crew draw), but its "To
        // Estimate" button led straight into the full pricing screen, which
        // nothing checked. Same for supplier prices.
        composable(
            Routes.ESTIMATE,
            arguments = listOf(navArgument("jobId") { type = NavType.LongType })
        ) { backStackEntry ->
            val jobId = backStackEntry.arguments?.getLong("jobId") ?: 0L
            com.fenceestimator.app.ui.components.AccessGuard(
                allowed = session.canSeeMoney,
                permissionName = "See money",
                onLeave = { navController.popBackStack() }
            ) {
                EstimateScreen(
                    jobId = jobId,
                    onBack = { navController.popBackStack() },
                    onOpenSupplierPrices = { id -> navController.navigate(Routes.supplierPrices(id)) }
                )
            }
        }
        composable(
            Routes.INVENTORY,
            arguments = listOf(navArgument("jobId") { type = NavType.LongType })
        ) { backStackEntry ->
            val jobId = backStackEntry.arguments?.getLong("jobId") ?: 0L
            InventoryScreen(jobId = jobId, onBack = { navController.popBackStack() })
        }
        composable(Routes.CATALOG) {
            com.fenceestimator.app.ui.components.AccessGuard(
                allowed = session.canEditCatalogAndSettings,
                permissionName = "Edit catalog and settings",
                onLeave = { navController.popBackStack() }
            ) {
                CatalogScreen(onBack = { navController.popBackStack() })
            }
        }
        composable(Routes.SETTINGS) {
            // Everyone gets Settings; what is on it depends on who they are. The
            // full screen writes company settings and carries backups and an
            // export with every payment in it, so it stays behind "Change catalog
            // and settings". Everyone else gets only what belongs to their own
            // phone. No AccessGuard: nothing here is refused to anyone, and an
            // unread session (no permissions yet) gets the personal screen.
            if (session.canEditCatalogAndSettings) {
                SettingsScreen(
                    onBack = { navController.popBackStack() },
                    onOpenManufacturers = { navController.navigate(Routes.MANUFACTURERS) },
                    onOpenEmployees = { navController.navigate(Routes.EMPLOYEES) },
                    onOpenAccount = { navController.navigate(Routes.ACCOUNT) },
                    onOpenHelp = { navController.navigate(Routes.HELP) },
                    onOpenFeedback = { navController.navigate(Routes.FEEDBACK) },
                    onOpenAdmin = { navController.navigate(Routes.ADMIN) }
                )
            } else {
                // PersonalSettingsScreen is the CREW's settings. No admin
                // entry here on purpose: a platform admin signed in as crew
                // has the wrong session for it anyway, and a crew phone must
                // never show that the console exists.
                com.fenceestimator.app.ui.settings.PersonalSettingsScreen(
                    onBack = { navController.popBackStack() },
                    onOpenAccount = { navController.navigate(Routes.ACCOUNT) },
                    onOpenHelp = { navController.navigate(Routes.HELP) },
                    onOpenFeedback = { navController.navigate(Routes.FEEDBACK) }
                )
            }
        }
        composable(Routes.ACCOUNT) {
            // Home with nothing behind it, so Back from the dashboard leaves
            // the app instead of returning to a sign-in screen with nothing
            // more to say. JOBS is everyone's home -- crew included.
            val goHome = {
                navController.navigate(Routes.JOBS) {
                    popUpTo(navController.graph.id) { inclusive = true }
                }
            }
            AccountScreen(
                // Sent here by the welcome screen, Account is the only screen
                // on the stack, and popping it left an empty window.
                onBack = {
                    if (navController.previousBackStackEntry != null) navController.popBackStack()
                    else goHome()
                },
                onOpenAccess = { navController.navigate(Routes.ACCESS) },
                onOpenTrash = { navController.navigate(Routes.TRASH) },
                onSignedIn = goHome
            )
        }
        composable(Routes.TIME_APPROVAL) {
            com.fenceestimator.app.ui.crew.TimeApprovalScreen(onBack = { navController.popBackStack() })
        }
        composable(
            Routes.SUPPLIER_PRICES,
            arguments = listOf(navArgument("jobId") { type = NavType.LongType })
        ) { entry ->
            com.fenceestimator.app.ui.components.AccessGuard(
                allowed = session.canSeeMoney,
                permissionName = "See money",
                onLeave = { navController.popBackStack() }
            ) {
                com.fenceestimator.app.ui.estimate.SupplierPricesScreen(
                    jobId = entry.arguments?.getLong("jobId") ?: 0L,
                    onBack = { navController.popBackStack() }
                )
            }
        }
        composable(Routes.TRASH) {
            com.fenceestimator.app.ui.components.AccessGuard(
                allowed = session.canManageAccess,
                permissionName = androidx.compose.ui.res.stringResource(R.string.access_manage_access_permission_name),
                onLeave = { navController.popBackStack() }
            ) {
                com.fenceestimator.app.ui.account.TrashScreen(onBack = { navController.popBackStack() })
            }
        }
        composable(Routes.ACCESS) {
            // Each of the two team screens links to the other (ideas list,
            // phone business 11). The link replaces this screen rather than
            // stacking on it, so going back and forth never piles them up.
            com.fenceestimator.app.ui.account.AccessScreen(
                onBack = { navController.popBackStack() },
                onOpenCrew = {
                    navController.navigate(Routes.EMPLOYEES) { popUpTo(Routes.ACCESS) { inclusive = true } }
                }
            )
        }
        composable(Routes.MANUFACTURERS) {
            ManufacturersScreen(onBack = { navController.popBackStack() })
        }
        composable(Routes.EMPLOYEES) {
            // The whole screen is pay: hourly rate, pay type, per-foot rate.
            // It was the last list with no guard on it -- Customers next door
            // had one, this did not -- so a crew account could open it and
            // read what every colleague earns. Gated on SEE_PAY specifically,
            // not SEE_MONEY: a salesperson has SEE_MONEY to work a job's price
            // but must not see what a colleague is paid. The database now
            // refuses to hand these rows to anyone without SEE_PAY via
            // can_see_pay(), and this stops the screen being reachable in the
            // first place rather than showing an empty list with no explanation.
            com.fenceestimator.app.ui.components.AccessGuard(
                allowed = session.canSeePay,
                permissionName = "See what people are paid",
                onLeave = { navController.popBackStack() }
            ) {
                EmployeesScreen(
                    onBack = { navController.popBackStack() },
                    onOpenAccess = {
                        navController.navigate(Routes.ACCESS) { popUpTo(Routes.EMPLOYEES) { inclusive = true } }
                    }
                )
            }
        }
        composable(Routes.CUSTOMERS) {
            // The whole screen is customer contact -- names, addresses,
            // phones. It was the one list with no guard on it, so a crew
            // account could read every customer the business has while the
            // permission built for exactly this sat unused.
            //
            // Shut to the read-only demo as well, which otherwise passes on
            // seeing contact details: every row here carries a button that
            // creates a job, and nothing in that screen asks the session
            // anything, so no permission can refuse it. A job made that way
            // carries none of the demo's markers, so the end-of-demo cleanup
            // would not recognise it and it would be left behind as work this
            // phone appears to own. The list itself is no loss to a demo -- the
            // same three sample customers are already on the job list, which is
            // where a visitor lands.
            com.fenceestimator.app.ui.components.AccessGuard(
                allowed = session.canSeeCustomerContact && !session.isGuestDemo,
                permissionName = "See customer contact",
                onLeave = { navController.popBackStack() }
            ) {
                CustomersScreen(
                    onOpenJob = { id -> navController.navigate(Routes.jobDetail(id)) },
                    onBack = { navController.popBackStack() }
                )
            }
        }
        composable(Routes.SCHEDULE) {
            ScheduleScreen(
                onOpenJob = { id -> navController.navigate(Routes.jobDetail(id)) },
                onBack = { navController.popBackStack() }
            )
        }
    }

    // A shortcut on the app icon. Back to Home, which follows it once the
    // sign-in and the job list are read (AppShortcuts.resolve); a stack
    // without Home leaves it waiting for Home.
    val requestedShortcut by com.fenceestimator.app.ui.nav.AppShortcuts.requested.collectAsState()
    androidx.compose.runtime.LaunchedEffect(requestedShortcut) {
        if (requestedShortcut != null) navController.popBackStack(Routes.JOBS, inclusive = false)
    }

    // A tapped chat alert. Cleared first, so it is followed once.
    androidx.compose.runtime.LaunchedEffect(requestedChat) {
        requestedChat?.let { key ->
            crewChat.requestedChat.value = null
            navController.navigate(Routes.chat(key)) { launchSingleTop = true }
        }
    }
}
