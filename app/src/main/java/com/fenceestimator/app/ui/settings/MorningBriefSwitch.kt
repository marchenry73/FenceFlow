package com.fenceestimator.app.ui.settings

import android.Manifest
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.SessionState
import com.fenceestimator.app.notify.MorningBrief
import com.fenceestimator.app.notify.Notifications
import com.fenceestimator.app.notify.overrunAlertsFor

/** Whether [session] is somebody the morning summary is for: whoever plans the work, never the demo. */
internal fun mayHaveMorningBrief(session: SessionState): Boolean = !session.isGuestDemo && overrunAlertsFor(session)

/**
 * Turns [MorningBrief] on for this login on this phone, saved at the tap. Asks for
 * Android's permission then, not before: a switch that is on and can never
 * ring reads as the app being broken, so it also says when that is so.
 */
@Composable
internal fun MorningBriefSwitch(session: SessionState) {
    if (!mayHaveMorningBrief(session)) return
    val context = LocalContext.current
    var on by remember(session.email) { mutableStateOf(MorningBrief.isOn(context, session.email)) }
    var allowed by remember { mutableStateOf(Notifications.hasPermission(context)) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed = it }
    // Back from the phone's own settings, where the line below sends people.
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) { allowed = Notifications.hasPermission(context) }

    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .toggleable(value = on, role = Role.Switch) { next ->
                on = next
                MorningBrief.setOn(context, session.email, next)
                if (next && !allowed && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    ask.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
            }
    ) {
        Column(Modifier.weight(1f)) {
            Text(stringResource(R.string.brief_switch), style = MaterialTheme.typography.bodyMedium)
            Text(
                stringResource(R.string.brief_switch_explain),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
        Switch(checked = on, onCheckedChange = null)
    }
    if (on && !allowed) {
        Text(
            stringResource(R.string.brief_not_allowed),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.error
        )
    }
}
