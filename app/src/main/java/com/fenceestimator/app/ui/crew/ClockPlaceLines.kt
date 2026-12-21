package com.fenceestimator.app.ui.crew

import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.fenceestimator.app.R
import com.fenceestimator.app.data.TimeEntry
import com.fenceestimator.app.ui.crew.ClockLocation.Verdict

/**
 * Where a shift's Clock In and Clock Out happened, one line each: "In: at the
 * job", "Out: 820 ft away", "In: no location", with a Map button when there is
 * a place. Nothing at all for a shift nobody stamped (the company does not
 * record it, or it is older than the setting).
 */
@Composable
fun ClockPlaceLines(entry: TimeEntry, siteLat: Double?, siteLng: Double?, radiusFt: Int) {
    val readings = listOf(
        R.string.clock_loc_in to ClockLocation.readClockIn(entry, siteLat, siteLng, radiusFt),
        R.string.clock_loc_out to ClockLocation.readClockOut(entry, siteLat, siteLng, radiusFt)
    ).filter { it.second.verdict != Verdict.NOT_RECORDED }
    if (readings.isEmpty()) return
    val uri = LocalUriHandler.current
    readings.forEach { (label, reading) ->
        val said = when (reading.verdict) {
            Verdict.AT_JOB -> stringResource(R.string.clock_loc_at_job)
            Verdict.AWAY -> stringResource(
                R.string.clock_loc_away,
                java.text.NumberFormat.getIntegerInstance().format(reading.distanceFt ?: 0)
            )
            Verdict.NO_JOB_POINT -> stringResource(R.string.clock_loc_no_point)
            else -> stringResource(R.string.clock_loc_none)
        } + if (reading.rough) " (" + stringResource(R.string.clock_loc_rough) + ")" else ""
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                stringResource(label, said),
                style = MaterialTheme.typography.bodySmall,
                color = if (reading.verdict == Verdict.AWAY || reading.verdict == Verdict.NO_LOCATION) {
                    MaterialTheme.colorScheme.error
                } else MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.weight(1f)
            )
            val lat = reading.lat
            val lng = reading.lng
            if (lat != null && lng != null) {
                TextButton(
                    onClick = { runCatching { uri.openUri(ClockLocation.mapLink(lat, lng)) } },
                    modifier = Modifier.heightIn(min = 48.dp)
                ) { Text(stringResource(R.string.clock_loc_map)) }
            }
        }
    }
}
