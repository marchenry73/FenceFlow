package com.fenceestimator.app.ui.jobs

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Construction
import androidx.compose.material.icons.filled.Directions
import androidx.compose.material.icons.filled.Map
import androidx.compose.material.icons.filled.Receipt
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.filled.Sms
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.fenceestimator.app.R
import com.fenceestimator.app.data.Job
import com.fenceestimator.app.ui.components.IntentHelpers
import com.fenceestimator.app.ui.theme.Space

/**
 * Call, text and navigate, one tap each, at the top of the job.
 *
 * The three things anybody does with a job standing outside it. All three were
 * reachable before -- the number is in the customer card and the address is
 * two taps further on -- and all three cost more taps than the job was worth.
 *
 * ABSENT, NOT DISABLED. A greyed-out Call button on a job with no phone number
 * is a control that looks broken; no button is a job with no phone number.
 * Same for the address, and same for [showContact], which is the crew money
 * shield's sibling: an account that may not see the customer's contact details
 * does not get a row of buttons that would use them.
 *
 * The handler-app case is the one that cannot be decided in advance. A phone
 * with no dialler, no texting app or no maps app is unusual but real (a tablet
 * on the truck is the normal way to meet it), and [IntentHelpers] already
 * reports it rather than throwing: dial and openSmsDraft and navigateTo all
 * return whether anything opened, so the tap says so instead of appearing to
 * do nothing.
 */
@Composable
fun CustomerActionRow(job: Job, showContact: Boolean, modifier: Modifier = Modifier) {
    if (!showContact) return
    val hasPhone = job.phone.isNotBlank()
    val hasAddress = job.address.isNotBlank()
    if (!hasPhone && !hasAddress) return

    val context = LocalContext.current
    val noApp = stringResource(R.string.jd_action_no_app)
    fun report(opened: Boolean) {
        if (!opened) {
            android.widget.Toast.makeText(context, noApp, android.widget.Toast.LENGTH_LONG).show()
        }
    }

    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(Space.sm),
    ) {
        if (hasPhone) {
            ActionChip(R.string.jd_action_call, Icons.Filled.Call) {
                report(IntentHelpers.dial(context, job.phone))
            }
            ActionChip(R.string.jd_text, Icons.Filled.Sms) {
                report(IntentHelpers.openSmsDraft(context, job.phone, ""))
            }
        }
        if (hasAddress) {
            ActionChip(R.string.jd_action_navigate, Icons.Filled.Directions) {
                report(IntentHelpers.navigateTo(context, job.address))
            }
        }
    }
}

/**
 * Draw, Estimate, Send quote, Pull sheet -- above the list and staying there.
 *
 * These four are what the job is FOR, and before this they were scattered
 * between card four and card twenty-two of a screen that is six thousand lines
 * long. A foreman who has scrolled to the punch list to tick something off and
 * then wants the pull sheet should not have to scroll back up past the money.
 *
 * GATED THE SAME WAY THE SECTIONS ARE, and absent rather than disabled, for
 * the reason above: Estimate and Send quote show sell prices, so
 * [canSeeMoney] decides whether they exist at all, exactly as it does for the
 * cards they lead to. The crew's two -- Draw and Pull sheet -- carry no money
 * and stay.
 *
 * [onSendQuote] SCROLLS rather than sends. The quote flow mints a payment
 * link, drafts the message and watches the share sheet for an answer; it lives
 * in the job's own section and it is not something to start from a strip
 * whose whole point is that it is always under your thumb. The strip takes you
 * to it.
 *
 * Horizontally scrollable so that four chips, in three languages, on the
 * narrowest phone this app supports, cannot push each other off the edge.
 */
@Composable
fun JobQuickActions(
    canSeeMoney: Boolean,
    onDraw: () -> Unit,
    onEstimate: () -> Unit,
    onSendQuote: () -> Unit,
    onPullSheet: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        color = MaterialTheme.colorScheme.surfaceVariant,
        tonalElevation = 2.dp,
    ) {
        Row(
            modifier = Modifier
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = Space.screen, vertical = Space.sm),
            horizontalArrangement = Arrangement.spacedBy(Space.sm),
        ) {
            ActionChip(R.string.mode_draw, Icons.Filled.Map, onDraw)
            if (canSeeMoney) {
                ActionChip(R.string.est_title, Icons.Filled.Receipt, onEstimate)
                ActionChip(R.string.jd_send_quote_short, Icons.Filled.Send, onSendQuote)
            }
            ActionChip(R.string.pull_sheet_open_button, Icons.Filled.Construction, onPullSheet)
        }
    }
}

/** One chip, so the two rows above cannot drift apart in size or spacing. */
@Composable
private fun ActionChip(labelRes: Int, icon: ImageVector, onClick: () -> Unit) {
    AssistChip(
        onClick = onClick,
        label = { Text(stringResource(labelRes)) },
        leadingIcon = {
            Icon(icon, contentDescription = null, modifier = Modifier.size(AssistChipDefaults.IconSize))
        },
    )
}
