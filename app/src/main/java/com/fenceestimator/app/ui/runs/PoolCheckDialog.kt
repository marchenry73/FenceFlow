package com.fenceestimator.app.ui.runs

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import com.fenceestimator.app.R
import com.fenceestimator.app.data.FenceRun
import com.fenceestimator.app.ui.runs.PoolBarrierCheck.Finding
import com.fenceestimator.app.ui.runs.PoolBarrierCheck.Kind
import com.fenceestimator.app.ui.theme.Space

/**
 * The pool fence check ([PoolBarrierCheck]) for the sides on screen. Reads
 * only: nothing here changes the drawing or the price.
 */
@Composable
internal fun PoolCheckDialog(runs: List<FenceRun>, onDismiss: () -> Unit) {
    val result = PoolBarrierCheck.check(runs, stringResource(R.string.misc_survey_untitled))
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(R.string.pool_title)) },
        text = {
            Column(
                Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(Space.xs)
            ) {
                Text(
                    stringResource(R.string.pool_intro),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                if (result.sides == 0) {
                    Text(stringResource(R.string.pool_nothing_drawn))
                    return@Column
                }
                Text(stringResource(R.string.pool_problems_head), style = MaterialTheme.typography.labelLarge)
                if (result.problems.isEmpty()) {
                    Text(stringResource(R.string.pool_ok), color = MaterialTheme.colorScheme.primary)
                }
                for (finding in result.problems) {
                    Text("• " + findingText(finding), color = MaterialTheme.colorScheme.error)
                }
                if (result.toCheck.isNotEmpty()) {
                    Text(stringResource(R.string.pool_to_check_head), style = MaterialTheme.typography.labelLarge)
                    for (finding in result.toCheck) Text("• " + findingText(finding))
                }
                Text(stringResource(R.string.pool_always_head), style = MaterialTheme.typography.labelLarge)
                for (res in ALWAYS) {
                    Text(
                        "• " + stringResource(res),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text(stringResource(R.string.action_close)) }
        }
    )
}

private val ALWAYS = listOf(
    R.string.pool_always_gates,
    R.string.pool_always_latch,
    R.string.pool_always_ground,
    R.string.pool_always_climb,
    R.string.pool_always_house
)

@Composable
private fun findingText(f: Finding): String {
    val sides = f.sides.joinToString(", ")
    return when (f.kind) {
        Kind.TOO_LOW -> stringResource(R.string.pool_too_low, sides, trimNumber(f.value ?: 0f))
        Kind.OPEN_RAILS -> stringResource(R.string.pool_open_rails, sides)
        Kind.GAP_TOO_WIDE -> stringResource(
            R.string.pool_gap_too_wide, sides, trimNumber(f.value ?: 0f), trimNumber(f.limit ?: 0f)
        )
        Kind.GATE_OPENS_IN -> pluralStringResource(R.plurals.pool_gate_opens_in, f.count, sides, f.count)
        Kind.GATE_OPENS_BOTH -> pluralStringResource(R.plurals.pool_gate_opens_both, f.count, sides, f.count)
        Kind.HEIGHT_UNKNOWN -> stringResource(R.string.pool_height_unknown, sides)
        Kind.CHAIN_LINK_MESH -> stringResource(R.string.pool_mesh, sides)
        Kind.PANEL_GAPS -> stringResource(R.string.pool_panel_gaps, sides)
        Kind.RAILS_POOL_SIDE -> stringResource(R.string.pool_rails, sides)
    }
}

/** 4 not 4.0, 3.5 as typed, 1.75 kept; the phone's own decimal mark. */
private fun trimNumber(v: Float): String =
    java.text.NumberFormat.getNumberInstance().apply { maximumFractionDigits = 2 }.format(v.toDouble())
