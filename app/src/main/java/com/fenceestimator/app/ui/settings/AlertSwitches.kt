package com.fenceestimator.app.ui.settings

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import com.fenceestimator.app.R
import com.fenceestimator.app.cloud.Entitlements
import com.fenceestimator.app.cloud.ServiceGate
import com.fenceestimator.app.cloud.SessionState
import com.fenceestimator.app.notify.AlertChoices
import com.fenceestimator.app.notify.PhoneAlert
import com.fenceestimator.app.ui.components.currentApp
import kotlinx.coroutines.launch

/**
 * Which alerts ring this person's phone: the office's "Your alerts" boxes that
 * reach a phone, kept in the same list. Folded, and nothing is fetched until
 * it is opened.
 */
@Composable
internal fun AlertSwitches(session: SessionState) {
    val context = LocalContext.current
    val app = currentApp()
    // As WeeklySummary judges it: a phone never told a plan gets no Monday summary.
    val digest by produceState(false) {
        value = ServiceGate.remembered(context)?.let { Entitlements.of(it.plan).digest } ?: false
    }
    val alerts = PhoneAlert.forPerson(session, digest)
    if (alerts.isEmpty()) return

    var open by rememberSaveable { mutableStateOf(false) }
    OutlinedButton(
        onClick = { open = !open },
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
    ) { Text(stringResource(if (open) R.string.alerts_hide else R.string.alerts_show)) }
    if (!open) return

    // Another login on this phone has its own list.
    val choices = remember(session.email) { AlertChoices() }
    val state by choices.state.collectAsState()
    LaunchedEffect(choices) { choices.load() }

    val quiet = MaterialTheme.colorScheme.onSurfaceVariant
    if (state.muted == null) {
        if (!state.unread) {
            Text(stringResource(R.string.alerts_loading), style = MaterialTheme.typography.bodySmall, color = quiet)
        } else {
            Text(
                stringResource(R.string.alerts_unread),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error
            )
            OutlinedButton(
                onClick = { app.applicationScope.launch { choices.load() } },
                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
            ) { Text(stringResource(R.string.action_retry)) }
        }
        return
    }

    // Above the list, where it is seen from the switch that went back.
    if (state.notSaved) Text(
        stringResource(R.string.alerts_not_saved),
        style = MaterialTheme.typography.bodySmall,
        color = MaterialTheme.colorScheme.error
    )
    val (own, office) = alerts.partition { !it.fromOffice }
    // The app's scope: leaving the screen right after a tap must not lose it.
    val tap: (PhoneAlert, Boolean) -> Unit = { alert, on -> app.applicationScope.launch { choices.set(alert.key, on) } }
    // Said because the card around this may be marked "this phone".
    Text(stringResource(R.string.alerts_follow_you), style = MaterialTheme.typography.bodySmall, color = quiet)
    own.forEach { AlertRow(it, state.isOn(it.key), tap) }
    if (office.isNotEmpty()) {
        Text(stringResource(R.string.alerts_office_title), style = MaterialTheme.typography.titleSmall)
        Text(stringResource(R.string.alerts_office_note), style = MaterialTheme.typography.bodySmall, color = quiet)
        office.forEach { AlertRow(it, state.isOn(it.key), tap) }
    }
}

@Composable
private fun AlertRow(alert: PhoneAlert, on: Boolean, tap: (PhoneAlert, Boolean) -> Unit) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .toggleable(value = on, role = Role.Switch) { tap(alert, it) }
    ) {
        Text(stringResource(alert.label), style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
        Switch(checked = on, onCheckedChange = null)
    }
}
