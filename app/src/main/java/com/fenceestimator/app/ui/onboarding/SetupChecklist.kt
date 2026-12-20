package com.fenceestimator.app.ui.onboarding

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.fenceestimator.app.R

/**
 * The home screen's setup list (owner's ideas list, phone business 10).
 *
 * Read from what is on this phone, so it works with no signal and cannot
 * disagree with the screens it sends people to. It is not the office's
 * my_setup_progress(): that one asks about labour rate, markup, tax and
 * minimum charge being SET, and on the phone every one of those has a
 * starting value, so "set" can never be told from "never looked at". The
 * phone's "Make these prices yours" answer stands for them, as it did.
 *
 * It took over the two cards that were there (business name, make these
 * prices yours): same words, same buttons, same people. Those two can only
 * be answered, never hidden -- "Hide this list" appears once both are done,
 * so a quote still never goes out headed "FenceFlowApp" because somebody
 * tidied the home screen.
 */
enum class SetupStep { BUSINESS_NAME, CONTACT, CATALOG, PRICES, CREW, FIRST_JOB }

/** What the list is worked out from. Counts are null until they have been read. */
data class SetupFacts(
    val businessName: String,
    val phone: String,
    val email: String,
    val pricesReviewed: Boolean,
    val catalogItems: Int?,
    val activeCrew: Int?,
    val justMe: Boolean,
    val jobs: Int?,
    /**
     * Whether this login reads the crew list at all. The server hands
     * employee rows only to SEE_PAY, so without it the phone holds none and
     * the step could never be ticked by adding somebody: left out instead.
     */
    val seesCrew: Boolean = true,
)

data class SetupState(val steps: List<Pair<SetupStep, Boolean>>) {
    val doneCount: Int get() = steps.count { it.second }
    val allDone: Boolean get() = steps.all { it.second }
    fun done(step: SetupStep): Boolean = steps.first { it.first == step }.second
    /** The two that were never dismissible before this list existed. */
    val mayHide: Boolean get() = done(SetupStep.BUSINESS_NAME) && done(SetupStep.PRICES)
}

object SetupChecklist {
    /** Null while a count is still being read: drawing then would flash "0 of 6". */
    fun state(f: SetupFacts): SetupState? {
        val catalog = f.catalogItems ?: return null
        val crew = if (f.seesCrew) f.activeCrew ?: return null else 0
        val jobs = f.jobs ?: return null
        return SetupState(
            listOfNotNull(
                SetupStep.BUSINESS_NAME to f.businessName.isNotBlank(),
                SetupStep.CONTACT to (f.phone.isNotBlank() || f.email.isNotBlank()),
                SetupStep.CATALOG to (catalog > 0),
                SetupStep.PRICES to f.pricesReviewed,
                // On Solo the owner IS the crew (as the office's list says);
                // the phone does not read the plan, so it asks instead.
                if (f.seesCrew) SetupStep.CREW to (crew > 0 || f.justMe) else null,
                SetupStep.FIRST_JOB to (jobs > 0),
            )
        )
    }

    /** Whether the card is drawn at all. */
    fun shows(state: SetupState?, mayEditSettings: Boolean, guestDemo: Boolean, hidden: Boolean): Boolean =
        state != null && mayEditSettings && !guestDemo && !state.allDone && !(hidden && state.mayHide)

    /**
     * Whether Home draws its centred "No jobs yet" alone, with no list. Never
     * while the setup list shows: a new company has no jobs, and that is the
     * owner the list is for.
     */
    fun plainEmpty(noJobs: Boolean, nothingToSay: Boolean, setupShows: Boolean): Boolean =
        noJobs && nothingToSay && !setupShows
}

/** The buttons each step can offer; a null one is not drawn. */
class SetupActions(
    val openSettings: () -> Unit,
    val openCatalog: () -> Unit,
    /** Both "Review catalog" and "They're right" mark the prices as answered; the screen does that. */
    val reviewPrices: () -> Unit,
    val pricesAreRight: () -> Unit,
    /** Null for somebody who may not open the crew list (it shows pay). */
    val openCrew: (() -> Unit)?,
    val justMe: () -> Unit,
    /** Null for somebody who may not make a job. */
    val newJob: (() -> Unit)?,
    val hide: () -> Unit,
)

@Composable
fun SetupChecklistCard(state: SetupState, actions: SetupActions, modifier: Modifier = Modifier) {
    val onCard = MaterialTheme.colorScheme.onTertiaryContainer
    Card(
        modifier = modifier.fillMaxWidth(),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.tertiaryContainer)
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(
                stringResource(R.string.setup_title, state.doneCount, state.steps.size),
                style = MaterialTheme.typography.titleMedium,
                color = onCard
            )
            state.steps.forEach { (step, done) -> StepRow(step, done, actions) }
            if (state.mayHide) {
                TextButton(onClick = actions.hide, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text(stringResource(R.string.setup_hide))
                }
            }
        }
    }
}

@Composable
private fun StepRow(step: SetupStep, done: Boolean, actions: SetupActions) {
    val onCard = MaterialTheme.colorScheme.onTertiaryContainer
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Top) {
        Icon(
            if (done) Icons.Filled.CheckCircle else Icons.Filled.RadioButtonUnchecked,
            contentDescription = stringResource(if (done) R.string.setup_done else R.string.setup_todo),
            tint = onCard,
            modifier = Modifier.padding(top = 2.dp).size(20.dp)
        )
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(stringResource(titleRes(step)), style = MaterialTheme.typography.titleSmall, color = onCard)
            if (!done) {
                Text(stringResource(bodyRes(step)), style = MaterialTheme.typography.bodySmall, color = onCard)
                StepButtons(step, actions)
            }
        }
    }
}

@Composable
private fun StepButtons(step: SetupStep, actions: SetupActions) {
    val tall = Modifier.heightIn(min = 48.dp)
    when (step) {
        SetupStep.BUSINESS_NAME -> Button(onClick = actions.openSettings, modifier = tall) {
            Text(stringResource(R.string.jobs_add_business_name_action))
        }
        SetupStep.CONTACT -> Button(onClick = actions.openSettings, modifier = tall) {
            Text(stringResource(R.string.setup_contact_action))
        }
        SetupStep.CATALOG -> Button(onClick = actions.openCatalog, modifier = tall) {
            Text(stringResource(R.string.setup_catalog_action))
        }
        SetupStep.PRICES -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = actions.reviewPrices, modifier = tall.weight(1f)) {
                Text(stringResource(R.string.jobs_review_catalog))
            }
            OutlinedButton(onClick = actions.pricesAreRight, modifier = tall.weight(1f)) {
                Text(stringResource(R.string.jobs_prices_right))
            }
        }
        SetupStep.CREW -> Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val open = actions.openCrew
            if (open != null) {
                Button(onClick = open, modifier = tall.weight(1f)) { Text(stringResource(R.string.setup_crew_action)) }
            }
            OutlinedButton(onClick = actions.justMe, modifier = tall.weight(1f)) {
                Text(stringResource(R.string.setup_crew_just_me))
            }
        }
        SetupStep.FIRST_JOB -> {
            val make = actions.newJob
            if (make != null) {
                Button(onClick = make, modifier = tall) { Text(stringResource(R.string.jobs_new_job)) }
            }
        }
    }
}

internal fun titleRes(step: SetupStep): Int = when (step) {
    SetupStep.BUSINESS_NAME -> R.string.jobs_add_business_name
    SetupStep.CONTACT -> R.string.setup_contact_title
    SetupStep.CATALOG -> R.string.setup_catalog_title
    SetupStep.PRICES -> R.string.jobs_make_prices_yours
    SetupStep.CREW -> R.string.setup_crew_title
    SetupStep.FIRST_JOB -> R.string.setup_first_job_title
}

internal fun bodyRes(step: SetupStep): Int = when (step) {
    SetupStep.BUSINESS_NAME -> R.string.jobs_add_business_name_body
    SetupStep.CONTACT -> R.string.setup_contact_body
    SetupStep.CATALOG -> R.string.setup_catalog_body
    SetupStep.PRICES -> R.string.jobs_make_prices_yours_body
    SetupStep.CREW -> R.string.setup_crew_body
    SetupStep.FIRST_JOB -> R.string.setup_first_job_body
}
