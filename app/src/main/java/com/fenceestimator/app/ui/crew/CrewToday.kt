package com.fenceestimator.app.ui.crew

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Directions
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.Timer
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.ClockInIdentity
import com.fenceestimator.app.data.Employee
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.data.TimeEntry
import com.fenceestimator.app.ui.components.IntentHelpers
import com.fenceestimator.app.ui.nav.AppShortcuts
import kotlinx.coroutines.flow.MutableStateFlow

/**
 * CREW "TODAY" CARD (product plan A5, 20 Dec): the top of a crew member's
 * Home is today's job, with the three things done from the truck -- the way
 * there, the clock, and the text to the customer -- as big buttons.
 *
 * Nothing here starts a shift on Home. "Clock in" opens the job's crew screen
 * and asks it to clock in on arrival ([clockInRequested]); that screen runs the
 * one clock-in it has always had (who the shift is for, a clock still running
 * on another job, a person whose record says no clock), so the card adds no
 * second set of rules and the person sees the running shift where it is ended.
 */
object CrewToday {

    enum class Clock {
        /** No clock button: no crew plan, a record that says no clock, or the demo. */
        NONE,
        CLOCK_IN,
        /** This person's shift already runs on this job: the button only opens it. */
        ON_THE_CLOCK
    }

    data class Card(
        val job: Job,
        /** Every job booked today, this one included; above 1 the card says so. */
        val jobsToday: Int,
        val directions: Boolean,
        val onMyWay: Boolean,
        val clock: Clock
    )

    /**
     * The card for today, or null when nothing is booked today. Today's rule
     * is the shortcut's and the schedule's ([AppShortcuts.todaysJobs]); a job
     * this person was taken off ([Job.accessEndedAt]) is not their work today.
     * The earliest booking is shown first.
     *
     * @param jobs this person's own jobs ([CrewAttention.mine]), never every
     *   job on the phone: a crew phone can hold the whole company's, and the
     *   card offers a clock and the customer's number.
     * @param workdayHours the company's working day, less breaks: which days
     *   a job of several days runs.
     * @param running every running shift on the phone (any job, anybody).
     * @param mayClockIn the person's own crew record allows a clock
     *   ([ClockInIdentity.canClockIn]), the crew screen's rule.
     */
    fun card(
        jobs: List<Job>,
        now: Long,
        workdayHours: Double,
        guestDemo: Boolean,
        timeAndCrew: Boolean,
        mayClockIn: Boolean,
        crewSeesPhone: Boolean,
        running: List<TimeEntry>,
        employees: List<Employee>,
        signedInProfileId: String?,
        signedInEmail: String?
    ): Card? {
        val today = AppShortcuts.todaysJobs(jobs, now, workdayHours)
            .filter { it.accessEndedAt == null }
            .sortedWith(compareBy<Job> { it.scheduledDate }.thenBy { it.id })
        val job = today.firstOrNull() ?: return null
        val clockedFor = ClockInIdentity.resolve(employees, job.assignedEmployeeId, signedInProfileId, signedInEmail)
            as? ClockInIdentity.Result.Resolved
        val onTheClock = ClockInIdentity.myClock(running.filter { it.jobId == job.id }, clockedFor) != null
        val clock = when {
            onTheClock -> Clock.ON_THE_CLOCK
            guestDemo || !timeAndCrew || !mayClockIn -> Clock.NONE
            else -> Clock.CLOCK_IN
        }
        return Card(
            job = job,
            jobsToday = today.size,
            directions = job.address.isNotBlank(),
            // The crew screen's rule for the same text, and never from the demo.
            onMyWay = !guestDemo && crewSeesPhone && job.phone.isNotBlank(),
            clock = clock
        )
    }

    /**
     * The attention list without its "On today's schedule" row for the job
     * the card already shows: the same fact twice, one above the other.
     */
    fun withoutCardRow(
        items: List<Pair<CrewAttentionItem, Job?>>,
        card: Card?
    ): List<Pair<CrewAttentionItem, Job?>> {
        if (card == null) return items
        return items.filterNot { (item, _) ->
            item.kind == CrewAttentionItem.Kind.JOB_TODAY && item.jobId == card.job.id
        }
    }

    /** The job id whose crew screen should clock in once it opens; cleared there. */
    val clockInRequested = MutableStateFlow<Long?>(null)

    enum class Arrival { CLOCK_IN, NO_IDENTITY, NOTHING }

    /**
     * What the crew screen does with a [clockInRequested] for it, decided on
     * the database's own lists (never a screen's first, still-empty frame).
     * Nothing for a job this person was taken off, for a record that says no
     * clock, or when their shift here already runs -- a second press must not
     * open a second shift.
     */
    fun arrival(
        kept: Boolean,
        mayClockIn: Boolean,
        identity: ClockInIdentity.Result,
        entries: List<TimeEntry>
    ): Arrival = when {
        kept || !mayClockIn -> Arrival.NOTHING
        identity !is ClockInIdentity.Result.Resolved -> Arrival.NO_IDENTITY
        ClockInIdentity.myClock(entries, identity) != null -> Arrival.NOTHING
        else -> Arrival.CLOCK_IN
    }
}

/**
 * The card itself. Buttons are at least 56dp tall, side by side, icon above
 * the word so a long Spanish or French label wraps instead of being cut.
 */
@Composable
fun CrewTodayCard(
    card: CrewToday.Card,
    /** The name and address: opens the job as every other Home row does. */
    onOpenJob: (Long) -> Unit,
    /** "On the clock": the crew screen, where the shift is ended. */
    onOpenCrewJob: (Long) -> Unit,
    onClockIn: (Long) -> Unit,
    onOpenSchedule: () -> Unit
) {
    val context = LocalContext.current
    val job = card.job
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = MaterialTheme.colorScheme.primaryContainer,
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .clickable { onOpenJob(job.id) }
            ) {
                Text(
                    stringResource(R.string.crew_today_title),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onPrimaryContainer
                )
                Text(
                    job.customerName.ifBlank { job.address }.ifBlank { stringResource(R.string.home_untitled_job) },
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onPrimaryContainer,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
                if (job.address.isNotBlank() && job.customerName.isNotBlank()) {
                    Text(
                        job.address,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onPrimaryContainer
                    )
                }
            }
            if (card.jobsToday > 1) {
                Text(
                    stringResource(R.string.crew_today_more, card.jobsToday),
                    style = MaterialTheme.typography.bodyMedium,
                    fontWeight = FontWeight.Medium,
                    color = MaterialTheme.colorScheme.onPrimaryContainer,
                    modifier = Modifier
                        .heightIn(min = 48.dp)
                        .clickable(onClick = onOpenSchedule)
                        .padding(vertical = 12.dp)
                )
            }
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = 4.dp)
            ) {
                if (card.directions) {
                    TodayButton(
                        icon = Icons.Filled.Directions,
                        label = stringResource(R.string.crew_directions),
                        filled = false,
                        modifier = Modifier.weight(1f)
                    ) { IntentHelpers.searchNearby(context, job.address) }
                }
                when (card.clock) {
                    CrewToday.Clock.CLOCK_IN -> TodayButton(
                        icon = Icons.Filled.Timer,
                        label = stringResource(R.string.crew_today_clock_in),
                        filled = true,
                        modifier = Modifier.weight(1f)
                    ) { onClockIn(job.id) }
                    CrewToday.Clock.ON_THE_CLOCK -> TodayButton(
                        icon = Icons.Filled.Schedule,
                        label = stringResource(R.string.crew_today_on_the_clock),
                        filled = false,
                        modifier = Modifier.weight(1f)
                    ) { onOpenCrewJob(job.id) }
                    CrewToday.Clock.NONE -> Unit
                }
                if (card.onMyWay) {
                    TodayButton(
                        icon = Icons.Filled.Send,
                        label = stringResource(R.string.crew_today_on_my_way),
                        filled = false,
                        modifier = Modifier.weight(1f)
                    ) {
                        IntentHelpers.openSmsDraft(
                            context,
                            job.phone,
                            context.getString(
                                R.string.misc_crew_on_my_way_sms,
                                job.customerName.ifBlank { context.getString(R.string.misc_crew_fallback_there) },
                                job.address.ifBlank { context.getString(R.string.misc_crew_fallback_your_property) }
                            )
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun TodayButton(
    icon: ImageVector,
    label: String,
    filled: Boolean,
    modifier: Modifier,
    onClick: () -> Unit
) {
    val content: @Composable () -> Unit = {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Icon(icon, contentDescription = null)
            Text(label, textAlign = TextAlign.Center, maxLines = 2, style = MaterialTheme.typography.labelLarge)
        }
    }
    val tall = modifier.heightIn(min = 56.dp)
    // Three in a row on a 360dp phone leave each about 93dp: the stock 24dp
    // side padding would break "Directions" in the middle of the word.
    val snug = PaddingValues(horizontal = 8.dp, vertical = 8.dp)
    if (filled) {
        Button(onClick = onClick, modifier = tall, contentPadding = snug) { content() }
    } else {
        OutlinedButton(onClick = onClick, modifier = tall, contentPadding = snug) { content() }
    }
}
