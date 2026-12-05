package com.fenceestimator.app.ui.jobs

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.fenceestimator.app.R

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
 * The tab strip.
 *
 * Scrollable rather than fixed: four labels fit a handset in English and do
 * not survive translation -- "Chantier" and "Presupuesto" are wider than the
 * quarter-screen a fixed TabRow would give them, and a clipped tab label is
 * worse than one you scroll to.
 */
@Composable
internal fun JobDetailTabRow(
    tabs: List<JobTab>,
    selected: JobTab,
    onSelect: (JobTab) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (tabs.size < 2) return
    ScrollableTabRow(
        selectedTabIndex = tabs.indexOf(selected).coerceAtLeast(0),
        modifier = modifier,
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
