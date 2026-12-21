package com.fenceestimator.app.ui.nav

object Routes {
    const val JOBS = "jobs"
    const val CATALOG = "catalog"
    const val CATALOG_IMPORT = "catalog/import"
    const val SETTINGS = "settings"
    const val MANUFACTURERS = "manufacturers"
    const val EMPLOYEES = "employees"
    const val CUSTOMERS = "customers"
    const val SCHEDULE = "schedule"
    const val ACCOUNT = "account"
    const val ACCESS = "access"
    const val TRASH = "trash"
    const val SUPPLIER_PRICES = "supplier_prices/{jobId}"
    fun supplierPrices(jobId: Long) = "supplier_prices/$jobId"
    const val TIME_APPROVAL = "time_approval"
    const val REPORTS = "reports"
    const val PIPELINE = "pipeline"

    /**
     * The platform console. Hidden from every account that is not a
     * FenceFlowApp platform admin, and refused by the database to any session
     * that has not done the authenticator -- see AdminGate.
     */
    const val ADMIN = "admin"
    const val HELP = "help"
    const val FEEDBACK = "feedback"

    /** A scoped crew member asking to see a job they are not on. */
    const val REQUEST_ACCESS = "request_access"

    /** The crew's waiting access requests, for whoever answers them. */
    const val ACCESS_REQUESTS = "access_requests"
    const val JOB_DETAIL = "job/{jobId}"
    /**
     * The drawing screen, optionally opened on a particular fence run.
     *
     * `runId` is an OPTIONAL query parameter, not a second path segment, and
     * that is the whole point of the shape. "job/7/survey" still matches this
     * pattern exactly as it always did, so the caller that has only a job id
     * (JobDetailScreen's Survey button) needs no change and keeps the old
     * "first run" behaviour. "job/7/survey?runId=12" additionally says which
     * side to open on -- which is what RunEditScreen's "Next: Draw This
     * Fence" could not say before, so it opened the drawing on the job's
     * first run and quietly appended the user's corners to the wrong side.
     *
     * The argument is declared with `defaultValue = 0L` in MainActivity: a
     * NavType.LongType query parameter with no default makes the parameter
     * REQUIRED, which would stop the job-only route from matching at all.
     * Zero means "not asked", and SurveyViewModel.requestRun treats anything
     * <= 0 as no request (a Room id is always >= 1).
     */
    const val SURVEY = "job/{jobId}/survey?runId={runId}"
    const val ESTIMATE = "job/{jobId}/estimate"
    const val INVENTORY = "job/{jobId}/inventory"
    const val RUN_EDIT = "run/{runId}"
    const val CREW_JOB = "job/{jobId}/crew"

    /** Read-only plan for the crew. Deliberately not the editable survey screen. */
    const val CREW_PLAN = "job/{jobId}/crew/plan"

    /**
     * The pull sheet: what goes on the truck for this job, checked off at the
     * supply counter. Quantities, types and sizes only, no money anywhere
     * ([com.fenceestimator.app.ui.crew.PullSheetScreen]).
     *
     * Under the job rather than under `crew`, because it is not a crew-only
     * page: the owner works alone or with a small crew and is usually the
     * person standing at the counter, and there is only ONE version of this
     * page because there is nothing on it to withhold from anybody.
     *
     * NOT YET REGISTERED. Nothing navigates here until the composable is added
     * to MainActivity, which another wave holds today.
     */
    const val PULL_SHEET = "job/{jobId}/pull-sheet"

    /** The job's property in Google's 3D Earth (the website's studio in a WebView). */
    const val EARTH_3D = "job/{jobId}/3d"

    /** Company email. */
    const val MAIL = "mail"
    const val MAIL_THREAD = "mail/thread/{threadId}"
    /** Every part is optional: none is a blank letter. Ids and an address only, never the words. */
    const val MAIL_WRITE = "mail/write?draft={draft}&message={message}&kind={kind}&to={to}&job={job}&photos={photos}"
    fun mailThread(threadId: String) = "mail/thread/$threadId"
    fun mailWrite(
        draft: String = "", message: String = "", kind: String = "", to: String = "", job: String = "", photos: String = ""
    ): String {
        fun safe(s: String) = java.net.URLEncoder.encode(s, "UTF-8").replace("+", "%20")
        return "mail/write?draft=${safe(draft)}&message=${safe(message)}&kind=${safe(kind)}&to=${safe(to)}&job=${safe(job)}" +
            "&photos=${safe(photos)}"
    }

    /** The team chat and the job chats. */
    const val CHATS = "chats"

    /** One chat: "team", or a job's sync id (CrewChat.TEAM). */
    const val CHAT = "chat/{chatKey}"
    fun chat(chatKey: String) = "chat/$chatKey"

    fun jobDetail(jobId: Long) = "job/$jobId"
    /**
     * [SURVEY] for [jobId], opened on [runId] when one is given.
     *
     * The query parameter is omitted entirely rather than sent as 0 when
     * there is no run to ask for, so the URL a job-only caller produces is
     * byte-for-byte what it was before this parameter existed -- which is
     * what keeps popBackStack / launchSingleTop comparisons and anything
     * matching on the route string behaving the same.
     */
    fun survey(jobId: Long, runId: Long? = null): String {
        val base = "job/$jobId/survey"
        return if (runId != null && runId > 0L) "$base?runId=$runId" else base
    }
    fun estimate(jobId: Long) = "job/$jobId/estimate"
    fun inventory(jobId: Long) = "job/$jobId/inventory"
    fun runEdit(runId: Long) = "run/$runId"
    fun crewJob(jobId: Long) = "job/$jobId/crew"
    fun crewPlan(jobId: Long) = "job/$jobId/crew/plan"
    fun pullSheet(jobId: Long) = "job/$jobId/pull-sheet"
    fun earth3d(jobId: Long) = "job/$jobId/3d"
}

/**
 * The four labelled destinations of the jobs screen's bottom bar.
 *
 * The screen it replaces carried FIVE unlabelled icons in its TopAppBar:
 * Schedule, Customers, Pipeline, Reports and a "More" overflow. Four of those
 * five were destinations (a whole screen each) and one -- More -- was never a
 * destination at all: it opened a menu in place. So the five do not become
 * four tabs by arithmetic, and two of the four tabs were not icons:
 *
 *  - [HOME] and [JOBS] are the two halves this one screen has always drawn
 *    one above the other -- the dashboard, and the searchable job list. They
 *    stay inside [Routes.JOBS]; a tab here picks which half is on screen,
 *    which is why their [route] is null.
 *  - [SCHEDULE] is the one icon that was a destination AND earns a tab: it is
 *    opened many times a day. It navigates away, so it carries a [route].
 *  - [MORE] keeps the overflow's job, promoted from an icon to a labelled
 *    tab. It is not a destination either: it draws a section of this screen
 *    listing the occasional screens, which is where the other three
 *    destination icons went (see [JobsMoreEntry]).
 *
 * Nothing the five icons could reach is unreachable now -- [JobsBottomNav]
 * states that set, and JobsBottomNavTest holds it to an independently written
 * copy of what the old top bar reached under every combination of gates.
 */
enum class JobsTab(val route: String?) {
    /** The dashboard half of [Routes.JOBS]. */
    HOME(null),

    /** The searchable job list half of [Routes.JOBS]. */
    JOBS(null),

    /** Navigates away, to the schedule. */
    SCHEDULE(Routes.SCHEDULE),

    /** The "everything else" section of [Routes.JOBS]. */
    MORE(null),
}

/**
 * Exactly the conditions the five-icon top bar gated its entries on.
 *
 * Carried as plain booleans rather than a SessionState so the gating is
 * reachable from a unit test: the old gates lived inside a composable, where
 * nothing could call them.
 *
 * `trashWired` is JobsListScreen's `onOpenTrash != null` -- the callback is
 * optional, and an unwired caller shows no entry rather than a dead one.
 */
data class JobsNavGates(
    val canSeeCustomerContact: Boolean,
    val canSeeMoney: Boolean,
    val pipelineEntitled: Boolean,
    val canEditCatalogAndSettings: Boolean,
    val canDelete: Boolean,
    val trashWired: Boolean,
    /** Company email, which the server decides. Never true for crew. */
    val canUseMail: Boolean = false,
    /** May sign off hours, on a plan that has them. */
    val canApproveHours: Boolean = false,
    /**
     * May see pay (the crew roster is pay), on a plan with crew -- the same
     * two things Settings asks before its "Manage Crew & Employees" button.
     */
    val canOpenCrew: Boolean = false,
    /**
     * May change who can do what, while signed in. Signed out there is no
     * team to list (a solo phone holds every permission), which is why
     * Account offers the screen only in its signed-in card.
     */
    val canManageAccess: Boolean = false,
)

/**
 * The occasional destinations, listed under the [JobsTab.MORE] tab.
 *
 * The first three were top-bar ICONS before this change (Customers, Pipeline,
 * Reports); the last three were already in the overflow menu behind the
 * fifth icon. Both groups are destinations, so both belong here -- the point
 * of the bar was to label four frequent destinations, not to lose five.
 */
enum class JobsMoreEntry(val route: String) {
    MAIL(Routes.MAIL),
    CUSTOMERS(Routes.CUSTOMERS),
    HOURS(Routes.TIME_APPROVAL),
    /** The crew roster, also behind Settings. Beside [ACCESS]: the team in one place. */
    CREW(Routes.EMPLOYEES),
    /** Logins and permissions, also behind Account. */
    ACCESS(Routes.ACCESS),
    PIPELINE(Routes.PIPELINE),
    REPORTS(Routes.REPORTS),
    CATALOG(Routes.CATALOG),
    SETTINGS(Routes.SETTINGS),
    TRASH(Routes.TRASH),
}

/**
 * When each of the two team screens is offered: Crew & Employees (the roster,
 * which is pay) and Who Can Do What (logins and permissions). One rule for the
 * More rows and for the link each screen carries to the other, so the team
 * is in one place without either screen offering one that refuses you.
 */
object TeamScreens {
    /** Settings' own test before its crew button: pay, on a plan with crew. */
    fun mayOpenCrew(canSeePay: Boolean, timeAndCrew: Boolean): Boolean = canSeePay && timeAndCrew

    /** Account's own test: only its signed-in card offers the screen. */
    fun mayOpenAccess(canManageAccess: Boolean, signedIn: Boolean): Boolean = canManageAccess && signedIn
}

/** The More section's two groups: drawn at once, and folded under "Less used". */
data class JobsMoreGroups(val top: List<JobsMoreEntry>, val lessUsed: List<JobsMoreEntry>)

/** The jobs screen's bottom bar, as data, so a unit test can read it. */
object JobsBottomNav {

    /** In bar order, left to right. Four, labelled, always all four. */
    val tabs: List<JobsTab> = listOf(JobsTab.HOME, JobsTab.JOBS, JobsTab.SCHEDULE, JobsTab.MORE)

    /** The section a tab draws in place, or null when the tab navigates away. */
    val sections: List<JobsTab> = tabs.filter { it.route == null }

    /**
     * What the More section lists for these gates.
     *
     * Each condition is the one the icon or menu entry it replaces carried,
     * unchanged -- Pipeline and Reports share `canSeeMoney && pipelineEntitled`
     * because they shared one `if` on the old bar.
     */
    fun moreEntries(gates: JobsNavGates): List<JobsMoreEntry> = buildList {
        if (gates.canUseMail) add(JobsMoreEntry.MAIL)
        if (gates.canSeeCustomerContact) add(JobsMoreEntry.CUSTOMERS)
        // Also the way to who is working now, so not only while hours wait.
        if (gates.canApproveHours) add(JobsMoreEntry.HOURS)
        // The team in one place (owner's ideas list, phone business 11): the
        // roster lived only in Settings and the permissions only in Account.
        if (gates.canOpenCrew) add(JobsMoreEntry.CREW)
        if (gates.canManageAccess) add(JobsMoreEntry.ACCESS)
        if (gates.canSeeMoney && gates.pipelineEntitled) {
            add(JobsMoreEntry.PIPELINE)
            add(JobsMoreEntry.REPORTS)
        }
        if (gates.canEditCatalogAndSettings) add(JobsMoreEntry.CATALOG)
        // Ungated on purpose, as it was: theme, language, auto-lock, Help and
        // sign-out are behind Settings, and a crew phone needs all five.
        add(JobsMoreEntry.SETTINGS)
        if (gates.canDelete && gates.trashWired) add(JobsMoreEntry.TRASH)
    }

    /**
     * The five an office opens week in, week out (product plan R2, 20 Dec):
     * shown first, in this order. Everything else [moreEntries] offers folds
     * under one "Less used" row -- folded, never removed.
     */
    val moreTop: List<JobsMoreEntry> = listOf(
        JobsMoreEntry.CUSTOMERS,
        JobsMoreEntry.HOURS,
        JobsMoreEntry.CREW,
        JobsMoreEntry.REPORTS,
        JobsMoreEntry.SETTINGS,
    )

    /**
     * [entries] (from [moreEntries]) split into the rows always drawn and the
     * rows behind "Less used". Nothing is added or dropped: top + lessUsed
     * holds exactly [entries]. A fold that would hide a single row is not
     * worth the extra tap, so then everything is drawn and [JobsMoreGroups.lessUsed]
     * is empty (no "Less used" row at all).
     */
    fun moreGroups(entries: List<JobsMoreEntry>): JobsMoreGroups {
        val top = moreTop.filter { it in entries }
        val rest = entries.filter { it !in moreTop }
        return if (rest.size < 2) JobsMoreGroups(top + rest, emptyList()) else JobsMoreGroups(top, rest)
    }

    /**
     * Every route the bottom bar can reach for these gates -- the tabs that
     * navigate away, plus the More section's entries.
     *
     * [JobsTab.HOME], [JobsTab.JOBS] and [JobsTab.MORE] contribute nothing:
     * they are sections of [Routes.JOBS], which is the screen you are already
     * on.
     */
    fun reachableRoutes(gates: JobsNavGates): Set<String> =
        tabs.mapNotNull { it.route }.toSet() + moreEntries(gates).map { it.route }
}
