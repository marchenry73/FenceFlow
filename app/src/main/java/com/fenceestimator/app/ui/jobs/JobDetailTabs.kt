package com.fenceestimator.app.ui.jobs

import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PrimaryScrollableTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.paneTitle
import androidx.compose.ui.semantics.semantics
import com.fenceestimator.app.R
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.JobStatus
import kotlin.math.abs

/**
 * The four groups the job screen's sections are shown in.
 *
 * The screen emits thirty-one sections and a phone shows about one and a half
 * of them, so everything past the third card was reached by scrolling past the
 * cards above it. Grouping them is the whole of item 5(c).
 *
 * THIS IS A GROUPING, NOT A REORDERING. Every section keeps its place in
 * emission order; a tab is a filter over that one order, so no card moves
 * relative to the cards it used to sit between. That is also what makes the
 * index arithmetic behind [scrollTo] survive the change -- see
 * SectionOrderMatchesEmissionTest, which holds `sectionOrder` and the screen's
 * own items to a single inventory.
 */
internal enum class JobTab(val label: Int) {
    QUOTE(R.string.jd_tab_quote),
    BUILD(R.string.jd_tab_build),
    MONEY(R.string.jd_tab_money),
    MORE(R.string.jd_tab_more),
}

/**
 * Which tab each section lives on.
 *
 * A section absent from this map is shown on EVERY tab. That is deliberate and
 * it is only the two banners: a cancelled job and a job needing reapproval are
 * facts that decide what you do next, and a banner you have to find the right
 * tab to see is a banner that has stopped working. They stay inside the list
 * rather than being pinned above it so they can still scroll away, which on a
 * handset is the difference between a banner and a permanent loss of a third
 * of the screen.
 *
 * NO GATES LIVE HERE. Whether a section is shown at all is still decided where
 * it is emitted, by the same `session.canSeeMoney` and friends as before this
 * change; this map only says which group it belongs to. Keeping the two apart
 * is why the tab split cannot quietly widen or narrow anybody's permissions --
 * a money section with no money gate would be a money section on a tab, which
 * is not an improvement.
 *
 * The keys are the LazyColumn's item keys. Every one of the screen's
 * thirty-one sections is keyed and the keys are unique;
 * SectionOrderMatchesEmissionTest fails if that stops being true, and
 * JobTabAssignmentTest fails if a section is missing from this map or named
 * here and not emitted.
 */
internal val SECTION_TABS: Map<String, JobTab> = mapOf(
    // Quote -- what the job is, who it is for, and getting a price to them.
    "progress" to JobTab.QUOTE,
    "customer" to JobTab.QUOTE,
    "mail" to JobTab.QUOTE,
    "saved-notice" to JobTab.QUOTE,
    "actions" to JobTab.QUOTE,
    "send-quote" to JobTab.QUOTE,
    "email-quote" to JobTab.QUOTE,
    "pricing" to JobTab.QUOTE,
    "tier" to JobTab.QUOTE,
    "teardown" to JobTab.QUOTE,

    // Build -- the fence itself and everything needed to put it up.
    "crew-and-inventory" to JobTab.BUILD,
    "runs" to JobTab.BUILD,
    "schedule" to JobTab.BUILD,
    "order" to JobTab.BUILD,
    "locate" to JobTab.BUILD,
    "hoa" to JobTab.BUILD,
    "held-up" to JobTab.BUILD,
    "punch-list" to JobTab.BUILD,
    "photos" to JobTab.BUILD,

    // Money -- what changed, what came in, what went out, and calling it off.
    // Every one of these is already behind SEE_MONEY at its emitter, so this
    // tab does not exist for a crew account; see [tabsWorthShowing].
    "change-orders" to JobTab.MONEY,
    "overrun" to JobTab.MONEY,
    "payment" to JobTab.MONEY,
    "expenses" to JobTab.MONEY,
    "cancel-job" to JobTab.MONEY,

    // More -- the record of the job, and the controls you reach for once.
    "job-changes" to JobTab.MORE,
    "review" to JobTab.MORE,
    "status" to JobTab.MORE,
    "delete" to JobTab.MORE,
    "only-owner-deletes" to JobTab.MORE,
)

/**
 * The sections [tab] would show, given the sections this account is shown at
 * all, in emission order.
 *
 * [order] is the screen's own `sectionOrder`, which already has the permission
 * gates applied, so a tab's contents narrow with the account without this
 * function knowing anything about permissions.
 */
internal fun sectionsOnTab(order: List<String>, tab: JobTab): List<String> =
    order.filter { SECTION_TABS[it] == null || SECTION_TABS[it] == tab }

/**
 * The tabs that have something on them for this account.
 *
 * A tab with nothing but the banners on it is ABSENT, not present and empty,
 * and not present and disabled -- the rule the quick-action strip already
 * follows. For a crew account that is the Money tab, every section of which is
 * behind SEE_MONEY: an empty Money tab would tell a crew member exactly what
 * the screen is keeping from them, which is the one thing the money shield is
 * for.
 */
internal fun tabsWorthShowing(order: List<String>): List<JobTab> =
    JobTab.values().toList().filter { tab -> order.any { SECTION_TABS[it] == tab } }

/**
 * The tab a job opens on, from where the job stands (product plan S2).
 *
 * A quote still being written or waiting on an answer opens on Quote; a job
 * the customer agreed to and that is still to be built opens on Build; a
 * finished or cancelled job with money still to settle either way (owed to
 * us, or owed back) opens on Money. A finished job that is square opens on
 * Quote, the job's overview, as every job did before this.
 *
 * A job needing reapproval opens on Quote whatever its status: the next thing
 * to do is send the new price.
 *
 * [balance] is [JobMoney.balance] against what the job is owed against, or
 * null while it is still being worked out. The answer is null only when the
 * balance is what decides it (finished or cancelled) and is not known yet, so
 * the screen can wait for it instead of opening on one tab and jumping to
 * another. Whether the tab exists for this account (Money is absent for a
 * crew login) is the screen's fallback, not this function's.
 */
internal fun startingTab(job: Job, balance: Double?): JobTab? {
    if (job.reapprovalRequiredAt != null) return JobTab.QUOTE
    val settled = job.cancelledAt != null || job.status == JobStatus.COMPLETED
    if (settled) {
        val b = balance ?: return null
        return if (abs(b) > 0.005) JobTab.MONEY else JobTab.QUOTE
    }
    return when (job.status) {
        JobStatus.ACCEPTED -> JobTab.BUILD
        JobStatus.DRAFT, JobStatus.SENT, JobStatus.DECLINED, JobStatus.COMPLETED -> JobTab.QUOTE
    }
}

/**
 * The tab strip, pinned above the cards.
 *
 * PRIMARY, because these four are the job screen's top-level navigation and
 * nothing above them does that job -- the app bar holds a back arrow and the
 * customer's name. The primary indicator is the wide one that sits under the
 * label it belongs to, which is the Material 3 shape for a row at this level;
 * a secondary row reads as a filter over something already chosen.
 *
 * SCROLLABLE rather than fixed, and this is the one place the brief's own
 * wording has to be departed from. A fixed PrimaryTabRow divides the width
 * into four equal shares: 90dp on the narrowest phone this app supports,
 * 58dp of it usable once Tab's own padding is taken. "Presupuesto" (Spanish,
 * Quote) and "Chantier" (French, Build) do not fit that, and the two ways of
 * making them fit are both worse than scrolling -- ellipsis turns Quote into
 * "Presup...", and letting the label wrap to two lines makes every tab in
 * every language taller to accommodate one word in one of them. So the row
 * scrolls, which costs a swipe only in the languages that need one, and
 * nothing is clipped in any of them. JobActionBarTest pins that: it measures
 * the longest translated label out of the resources and refuses the
 * single-line/ellipsis escape hatch.
 *
 * [paneTitle] rather than a contentDescription: this container holds nothing
 * but tabs, and a description on it would compete with their own labels
 * instead of naming the region they sit in.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun JobDetailTabRow(
    tabs: List<JobTab>,
    selected: JobTab,
    onSelect: (JobTab) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (tabs.size < 2) return
    val paneName = stringResource(R.string.jd_tabs_pane)
    PrimaryScrollableTabRow(
        selectedTabIndex = tabs.indexOf(selected).coerceAtLeast(0),
        modifier = modifier.semantics { paneTitle = paneName },
    ) {
        tabs.forEach { tab ->
            Tab(
                selected = tab == selected,
                onClick = { onSelect(tab) },
                text = {
                    Text(
                        stringResource(tab.label),
                        style = MaterialTheme.typography.labelLarge,
                    )
                },
            )
        }
    }
}
